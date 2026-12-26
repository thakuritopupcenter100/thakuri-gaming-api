const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const express = require('express');

// Strictly isolated test environment — never touches Production DB or real Matrix API
const TEST_CRON_SECRET = 'isolated_unit_test_cron_secret_not_real';
process.env.CRON_SECRET = TEST_CRON_SECRET;
process.env.MATRIX_MODE = 'test';
process.env.MATRIX_ALLOW_LIVE = 'false';
process.env.MATRIX_AUTO_DISPATCH = 'false';
process.env.MATRIX_LIVE_API_KEY = '';
process.env.MATRIX_TEST_API_KEY = 'matrix_rsl_test_isolated_dummy';

const { Order, DistributedLock } = require('../database/db');
const supplierService = require('../services/supplier_service');
const cronRouter = require('../routes/cron');

function getJson(port, urlPath, headers = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request({
            hostname: '127.0.0.1',
            port,
            path: urlPath,
            method: 'GET',
            headers
        }, res => {
            let raw = '';
            res.on('data', c => raw += c);
            res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(raw) }));
        });
        req.on('error', reject);
        req.end();
    });
}

(async () => {
    const locks = new Map();
    const orders = new Map([
        ['TK-DELAYED-1', {
            id: 'TK-DELAYED-1',
            payment_verified: 'verified',
            status: 'processing',
            supplier_provider: 'matrix',
            supplier_order_id: 'MAT-DEL-1',
            supplier_status: 'PROCESSING',
            updated_at: new Date(Date.now() - 10 * 60 * 1000)
        }]
    ]);

    // Isolated atomic DistributedLock mock (simulates MongoDB unique key + lease expiry)
    DistributedLock.findOneAndUpdate = (filter, update, opts) => ({
        lean: async () => {
            const now = new Date();
            const cur = locks.get(filter.key);
            if (!cur) {
                if (!opts?.upsert) return null;
                const doc = { key: filter.key, ...update.$set };
                locks.set(filter.key, doc);
                return { ...doc };
            }
            const isExpired = !cur.locked_until || cur.locked_until <= now;
            if (!isExpired) return null;
            const doc = { ...cur, ...update.$set };
            locks.set(filter.key, doc);
            return { ...doc };
        }
    });
    DistributedLock.updateOne = async (filter, update) => {
        const cur = locks.get(filter.key);
        if (cur && cur.owner === filter.owner) {
            locks.set(filter.key, { ...cur, ...update.$set });
            return { modifiedCount: 1 };
        }
        return { modifiedCount: 0 };
    };

    Order.find = (q) => ({
        sort: () => ({
            limit: (lim) => ({
                lean: async () => {
                    const out = [];
                    for (const o of orders.values()) {
                        if (q.supplier_provider && o.supplier_provider !== q.supplier_provider) continue;
                        if (q.supplier_order_id && !(typeof o.supplier_order_id === 'string' && o.supplier_order_id.length > 0)) continue;
                        if (q.supplier_status?.$in && !q.supplier_status.$in.includes(o.supplier_status)) continue;
                        if (q.updated_at?.$lte && o.updated_at > q.updated_at.$lte) continue;
                        if (q.updated_at?.$gte && o.updated_at < q.updated_at.$gte) continue;
                        out.push({ ...o });
                    }
                    return out.slice(0, lim);
                }
            })
        })
    });
    Order.findOneAndUpdate = (q, u) => ({
        lean: async () => {
            const cur = orders.get(q.id);
            if (!cur) return null;
            const next = { ...cur, ...u.$set };
            orders.set(q.id, next);
            return { ...next };
        }
    });

    const httpCalls = [];
    supplierService._matrixRequest = async (method, urlPath) => {
        httpCalls.push({ method, urlPath });
        await new Promise(r => setTimeout(r, 40));
        return { ok: true, statusCode: 200, data: { data: { order_id: 'MAT-DEL-1', status: 'PROCESSING' } } };
    };

    const app = express();
    app.use('/api/cron', cronRouter);

    const server = app.listen(0, '127.0.0.1');
    await new Promise(res => server.once('listening', res));
    const port = server.address().port;

    const results = [];
    async function run(name, fn) {
        await fn();
        results.push({ test: name, status: 'PASS' });
    }

    try {
        // 1. vercel.json has no unsupported sub-daily cron config (Vercel Hobby compatible)
        await run('vercel.json is Hobby-compatible (no unsupported cron)', async () => {
            const vcfg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../vercel.json'), 'utf8'));
            assert.equal(vcfg.crons, undefined);
        });

        // 2. Missing CRON_SECRET fails closed (503)
        await run('Missing CRON_SECRET returns 503', async () => {
            process.env.CRON_SECRET = '';
            const res = await getJson(port, '/api/cron/poll-matrix-orders', { Authorization: `Bearer ${TEST_CRON_SECRET}` });
            process.env.CRON_SECRET = TEST_CRON_SECRET;
            assert.equal(res.status, 503);
            assert.equal(res.body.success, false);
        });

        // 3. Missing Authorization header rejected (401)
        await run('Missing Authorization header returns 401', async () => {
            const res = await getJson(port, '/api/cron/poll-matrix-orders');
            assert.equal(res.status, 401);
        });

        // 4. Invalid Bearer token rejected (401)
        await run('Invalid Bearer token returns 401', async () => {
            const res = await getJson(port, '/api/cron/poll-matrix-orders', { Authorization: 'Bearer wrong_secret' });
            assert.equal(res.status, 401);
        });

        // 5. Valid Bearer token invokes pollDelayedOrders() and uses GET-only supplier calls
        await run('Valid CRON_SECRET runs polling with GET-only supplier calls', async () => {
            httpCalls.length = 0;
            const res = await getJson(port, '/api/cron/poll-matrix-orders', { Authorization: `Bearer ${TEST_CRON_SECRET}` });
            assert.equal(res.status, 200);
            assert.equal(res.body.success, true);
            assert.equal(res.body.skipped, false);
            assert.equal(res.body.checked, 1);
            assert.ok(httpCalls.length === 1);
            assert.equal(httpCalls[0].method, 'GET');
            assert.equal(httpCalls[0].urlPath, '/orders/MAT-DEL-1');
        });

        // 6. Concurrent runs across simulated instances: only 1 acquires distributed lock
        await run('Concurrent runs blocked by distributed lock', async () => {
            orders.get('TK-DELAYED-1').updated_at = new Date(Date.now() - 10 * 60 * 1000);
            httpCalls.length = 0;
            const [r1, r2] = await Promise.all([
                supplierService.pollDelayedOrders(),
                supplierService.pollDelayedOrders()
            ]);
            const skipped = [r1, r2].filter(r => r.skipped).length;
            const ran = [r1, r2].filter(r => !r.skipped).length;
            assert.equal(ran, 1);
            assert.equal(skipped, 1);
            assert.equal(httpCalls.length, 1);
        });

        // 7. Expired lease allows recovery & new run acquires lock
        await run('Expired lock lease allows recovery', async () => {
            orders.get('TK-DELAYED-1').updated_at = new Date(Date.now() - 10 * 60 * 1000);
            locks.set('matrix_delayed_order_polling', {
                key: 'matrix_delayed_order_polling',
                owner: 'crashed-instance',
                locked_until: new Date(Date.now() - 1000)
            });
            httpCalls.length = 0;
            const res = await supplierService.pollDelayedOrders();
            assert.equal(res.skipped, false);
            assert.equal(res.checked, 1);
            assert.equal(httpCalls.length, 1);
            assert.equal(httpCalls[0].method, 'GET');
            // Lock released after run
            assert.equal(locks.get('matrix_delayed_order_polling').owner, null);
        });

        console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
    } finally {
        server.close();
    }
})().catch(err => {
    console.error('TEST_FAIL:', err);
    process.exit(1);
});
