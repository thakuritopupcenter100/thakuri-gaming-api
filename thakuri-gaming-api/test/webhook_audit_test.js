const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const express = require('express');

// Strictly isolated test environment — never loads .env secrets, never touches MongoDB or real Matrix API
const TEST_WEBHOOK_SECRET = 'isolated_unit_test_secret_not_real';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'isolated_webhook_audit_test_jwt_secret_32chars';
process.env.MATRIX_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
process.env.MATRIX_MODE = 'test';
process.env.MATRIX_ALLOW_LIVE = 'false';
process.env.MATRIX_AUTO_DISPATCH = 'false';
process.env.MATRIX_LIVE_API_KEY = '';
process.env.MATRIX_TEST_API_KEY = 'matrix_rsl_test_isolated_dummy';

const { Order, WebhookEvent, DistributedLock } = require('../database/db');
const supplierService = require('../services/supplier_service');
const webhookRouter = require('../routes/webhooks');

function sign(rawBody, ts, secret = TEST_WEBHOOK_SECRET) {
    return crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`, 'utf8').digest('hex');
}

function sendWebhook(port, rawBody, headers = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request({
            hostname: '127.0.0.1',
            port,
            path: '/api/webhooks/matrix',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(rawBody),
                ...headers
            }
        }, res => {
            let raw = '';
            res.on('data', c => raw += c);
            res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(raw) }));
        });
        req.on('error', reject);
        req.write(rawBody);
        req.end();
    });
}

(async () => {
    const orders = new Map([
        ['TK-1', {
            id: 'TK-1', payment_verified: 'verified', status: 'processing',
            supplier_provider: 'matrix', supplier_order_id: 'MAT-1',
            supplier_idempotency_key: 'thakuri-TK-1', supplier_status: 'PROCESSING',
            updated_at: new Date(Date.now() - 10 * 60 * 1000)
        }],
        ['TK-TIMEOUT', {
            id: 'TK-TIMEOUT', payment_verified: 'verified', status: 'processing',
            supplier_provider: 'matrix', supplier_order_id: null,
            supplier_idempotency_key: 'thakuri-TK-TIMEOUT', supplier_status: 'TIMEOUT_UNKNOWN',
            updated_at: new Date(Date.now() - 15 * 60 * 1000)
        }],
        ['TK-CONFLICT-A', {
            id: 'TK-CONFLICT-A', payment_verified: 'verified', status: 'processing',
            supplier_provider: 'matrix', supplier_order_id: 'MAT-A',
            supplier_idempotency_key: 'thakuri-TK-CONFLICT-A', supplier_status: 'PROCESSING',
            updated_at: new Date(Date.now() - 10 * 60 * 1000)
        }],
        ['TK-CONFLICT-B', {
            id: 'TK-CONFLICT-B', payment_verified: 'verified', status: 'processing',
            supplier_provider: 'matrix', supplier_order_id: 'MAT-B',
            supplier_idempotency_key: 'thakuri-TK-CONFLICT-B', supplier_status: 'PROCESSING',
            updated_at: new Date(Date.now() - 10 * 60 * 1000)
        }],
        ['TK-TOO-NEW', {
            id: 'TK-TOO-NEW', payment_verified: 'verified', status: 'processing',
            supplier_provider: 'matrix', supplier_order_id: 'MAT-NEW',
            supplier_idempotency_key: 'thakuri-TK-TOO-NEW', supplier_status: 'PROCESSING',
            updated_at: new Date(Date.now() - 10 * 1000)
        }],
        ['TK-TOO-OLD', {
            id: 'TK-TOO-OLD', payment_verified: 'verified', status: 'processing',
            supplier_provider: 'matrix', supplier_order_id: 'MAT-OLD',
            supplier_idempotency_key: 'thakuri-TK-TOO-OLD', supplier_status: 'PROCESSING',
            updated_at: new Date(Date.now() - 72 * 60 * 60 * 1000)
        }]
    ]);

    const seenEvents = new Map();
    const locks = new Map();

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
            if (cur.locked_until && cur.locked_until > now) return null;
            const doc = { ...cur, ...update.$set };
            locks.set(filter.key, doc);
            return { ...doc };
        }
    });
    DistributedLock.updateOne = async (filter, update) => {
        const cur = locks.get(filter.key);
        if (cur && cur.owner === filter.owner) {
            locks.set(filter.key, { ...cur, ...update.$set });
        }
        return { modifiedCount: 1 };
    };

    // Isolated in-memory mocks for WebhookEvent & Order
    WebhookEvent.create = async (doc) => {
        if (seenEvents.has(doc.event_id)) {
            const err = new Error('E11000 duplicate event_id');
            err.code = 11000;
            throw err;
        }
        seenEvents.set(doc.event_id, { ...doc });
        return doc;
    };
    WebhookEvent.updateOne = async (q, u) => {
        const cur = seenEvents.get(q.event_id);
        if (cur && u.$set) seenEvents.set(q.event_id, { ...cur, ...u.$set });
        return { modifiedCount: cur ? 1 : 0 };
    };

    Order.findOne = async (q) => {
        for (const o of orders.values()) {
            if (q.supplier_order_id && o.supplier_order_id === q.supplier_order_id) return { ...o };
            if (q.supplier_idempotency_key && o.supplier_idempotency_key === q.supplier_idempotency_key) return { ...o };
            if (q.id && o.id === q.id) return { ...o };
        }
        return null;
    };
    Order.findOneAndUpdate = (q, u) => ({
        lean: async () => {
            const cur = orders.get(q.id);
            if (!cur) return null;
            if (q.status?.$nin && q.status.$nin.includes(cur.status)) return null;
            if (q.supplier_status?.$nin && q.supplier_status.$nin.includes(cur.supplier_status)) return null;
            const next = { ...cur, ...u.$set };
            orders.set(q.id, next);
            return { ...next };
        }
    });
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

    const app = express();
    app.use(express.json({
        verify: (req, res, buf) => {
            if (buf && buf.length) req.rawBody = buf.toString('utf8');
        }
    }));
    app.use('/api/webhooks', webhookRouter);

    const server = app.listen(0, '127.0.0.1');
    await new Promise(res => server.once('listening', res));
    const port = server.address().port;

    const results = [];
    async function run(name, fn) {
        await fn();
        results.push({ test: name, status: 'PASS' });
    }

    try {
        const nowSec = String(Math.floor(Date.now() / 1000));

        // 1. Missing rawBody rejected directly in verifier
        await run('Missing rawBody rejected', async () => {
            const v = supplierService.verifyWebhookSignature('', nowSec, sign('{}', nowSec));
            assert.equal(v.valid, false);
            assert.match(v.reason, /raw request body/i);
        });

        // 2. Non-numeric / invalid timestamp rejected (HTTP 401)
        await run('Invalid non-numeric timestamp rejected (401)', async () => {
            const body = JSON.stringify({ id: 'evt_bad_ts', type: 'order.updated', data: { order_id: 'MAT-1', status: 'PROCESSING' } });
            const res = await sendWebhook(port, body, {
                'X-Matrix-Timestamp': 'not-a-timestamp',
                'X-Matrix-Signature': sign(body, 'not-a-timestamp'),
                'X-Matrix-Event-Id': 'evt_bad_ts'
            });
            assert.equal(res.status, 401);
            assert.match(res.body.error, /Invalid X-Matrix-Timestamp/i);
        });

        // 3. Expired (>5 min) timestamp rejected (HTTP 401)
        await run('Expired timestamp (>5m) rejected (401)', async () => {
            const oldTs = String(Math.floor(Date.now() / 1000) - 600);
            const body = JSON.stringify({ id: 'evt_old_ts', type: 'order.updated', data: { order_id: 'MAT-1', status: 'PROCESSING' } });
            const res = await sendWebhook(port, body, {
                'X-Matrix-Timestamp': oldTs,
                'X-Matrix-Signature': sign(body, oldTs),
                'X-Matrix-Event-Id': 'evt_old_ts'
            });
            assert.equal(res.status, 401);
            assert.match(res.body.error, /expired/i);
        });

        // 4. Invalid signature rejected (HTTP 401)
        await run('Invalid signature rejected (401)', async () => {
            const body = JSON.stringify({ id: 'evt_bad_sig', type: 'order.updated', data: { order_id: 'MAT-1', status: 'PROCESSING' } });
            const res = await sendWebhook(port, body, {
                'X-Matrix-Timestamp': nowSec,
                'X-Matrix-Signature': '0'.repeat(64),
                'X-Matrix-Event-Id': 'evt_bad_sig'
            });
            assert.equal(res.status, 401);
        });

        // 5. Missing secret rejected (401)
        await run('Missing MATRIX_WEBHOOK_SECRET rejected', async () => {
            process.env.MATRIX_WEBHOOK_SECRET = '';
            const v = supplierService.verifyWebhookSignature('{"a":1}', nowSec, sign('{"a":1}', nowSec));
            process.env.MATRIX_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
            assert.equal(v.valid, false);
            assert.match(v.reason, /not configured/i);
        });

        // 6. Full official payload parsed + valid signature updates order (test-mode does not complete real order)
        await run('Valid full payload parsed & test-mode isolated', async () => {
            const payloadObj = {
                id: 'evt_valid_1',
                type: 'order.completed',
                created_at: new Date().toISOString(),
                data: {
                    order_id: 'MAT-1',
                    client_order_id: 'thakuri-TK-1',
                    status: 'COMPLETED',
                    test: true
                }
            };
            const body = JSON.stringify(payloadObj);
            const res = await sendWebhook(port, body, {
                'X-Matrix-Timestamp': nowSec,
                'X-Matrix-Signature': sign(body, nowSec),
                'X-Matrix-Event-Id': 'evt_valid_1'
            });
            assert.equal(res.status, 200);
            assert.equal(res.body.updated, true);
            assert.equal(res.body.duplicate, false);
            assert.equal(orders.get('TK-1').supplier_status, 'SUCCESS');
            assert.equal(orders.get('TK-1').status, 'processing'); // test-mode must NOT mark order completed
            assert.equal(orders.get('TK-1').last_webhook_event_id, 'evt_valid_1');
            assert.equal(seenEvents.get('evt_valid_1').created_at_supplier, payloadObj.created_at);
            assert.equal(seenEvents.get('evt_valid_1').type, 'order.completed');
        });

        // 7. Duplicate X-Matrix-Event-Id ignored idempotently
        await run('Duplicate X-Matrix-Event-Id ignored idempotently', async () => {
            const body = JSON.stringify({
                id: 'evt_valid_1',
                type: 'order.completed',
                created_at: new Date().toISOString(),
                data: { order_id: 'MAT-1', client_order_id: 'thakuri-TK-1', status: 'COMPLETED', test: true }
            });
            const res = await sendWebhook(port, body, {
                'X-Matrix-Timestamp': nowSec,
                'X-Matrix-Signature': sign(body, nowSec),
                'X-Matrix-Event-Id': 'evt_valid_1'
            });
            assert.equal(res.status, 200);
            assert.equal(res.body.duplicate, true);
            assert.equal(res.body.updated, false);
        });

        // 8. Delayed webhook recovers TIMEOUT_UNKNOWN order via client_order_id & backfills supplier_order_id
        await run('Delayed webhook recovers TIMEOUT_UNKNOWN via client_order_id', async () => {
            const body = JSON.stringify({
                id: 'evt_recover_1',
                type: 'order.processing',
                created_at: new Date().toISOString(),
                data: { order_id: 'MAT-RECOVERED-9', client_order_id: 'thakuri-TK-TIMEOUT', status: 'PROCESSING' }
            });
            const res = await sendWebhook(port, body, {
                'X-Matrix-Timestamp': nowSec,
                'X-Matrix-Signature': sign(body, nowSec),
                'X-Matrix-Event-Id': 'evt_recover_1'
            });
            assert.equal(res.status, 200);
            assert.equal(res.body.updated, true);
            assert.equal(orders.get('TK-TIMEOUT').supplier_order_id, 'MAT-RECOVERED-9');
            assert.equal(orders.get('TK-TIMEOUT').supplier_status, 'PROCESSING');
        });

        // 9. Conflicting order_id vs client_order_id rejected (HTTP 409, neither order modified)
        await run('Conflicting order_id vs client_order_id rejected (409)', async () => {
            const body = JSON.stringify({
                id: 'evt_conflict_1',
                type: 'order.failed',
                created_at: new Date().toISOString(),
                data: { order_id: 'MAT-A', client_order_id: 'thakuri-TK-CONFLICT-B', status: 'FAILED' }
            });
            const res = await sendWebhook(port, body, {
                'X-Matrix-Timestamp': nowSec,
                'X-Matrix-Signature': sign(body, nowSec),
                'X-Matrix-Event-Id': 'evt_conflict_1'
            });
            assert.equal(res.status, 409);
            assert.equal(res.body.conflict, true);
            assert.equal(orders.get('TK-CONFLICT-A').supplier_status, 'PROCESSING');
            assert.equal(orders.get('TK-CONFLICT-B').supplier_status, 'PROCESSING');
        });

        // 10. Polling fallback respects age limits & concurrency guard
        await run('Polling fallback respects age limits & concurrency guard', async () => {
            // Simulate TK-TIMEOUT aging past minAgeMs after recovery webhook
            orders.get('TK-TIMEOUT').updated_at = new Date(Date.now() - 10 * 60 * 1000);
            const polledIds = [];
            supplierService.checkOrderStatus = async (order) => {
                polledIds.push(order.id);
                await new Promise(r => setTimeout(r, 40));
                return { success: true, status: 'PROCESSING' };
            };
            const [p1, p2] = await Promise.all([
                supplierService.pollDelayedOrders({ minAgeMs: 2 * 60 * 1000, maxAgeMs: 48 * 60 * 60 * 1000, limit: 20 }),
                supplierService.pollDelayedOrders({ minAgeMs: 2 * 60 * 1000, maxAgeMs: 48 * 60 * 60 * 1000, limit: 20 })
            ]);
            const skippedRuns = [p1, p2].filter(r => r.skipped).length;
            assert.equal(skippedRuns, 1);
            assert.ok(!polledIds.includes('TK-1')); // already SUCCESS
            assert.ok(!polledIds.includes('TK-TOO-NEW'));
            assert.ok(!polledIds.includes('TK-TOO-OLD'));
            assert.ok(polledIds.includes('TK-TIMEOUT'));
        });

        // 11. Valid endpoint.verification returns exact { challenge } and is not processed as an order event
        await run('Valid endpoint.verification returns exact challenge JSON', async () => {
            const seenBefore = seenEvents.size;
            const body = JSON.stringify({ type: 'endpoint.verification', challenge: 'matrix_challenge_abc123' });
            const res = await sendWebhook(port, body, {
                'X-Matrix-Timestamp': nowSec,
                'X-Matrix-Signature': sign(body, nowSec),
                'X-Matrix-Event-Id': 'evt_verify_1'
            });
            assert.equal(res.status, 200);
            assert.deepEqual(res.body, { challenge: 'matrix_challenge_abc123' });
            assert.equal(seenEvents.size, seenBefore);
        });

        // 12. Missing challenge value rejected (400)
        await run('Missing endpoint.verification challenge rejected (400)', async () => {
            const body = JSON.stringify({ type: 'endpoint.verification' });
            const res = await sendWebhook(port, body, {
                'X-Matrix-Timestamp': nowSec,
                'X-Matrix-Signature': sign(body, nowSec)
            });
            assert.equal(res.status, 400);
            assert.equal(res.body.success, false);
        });

        // 13. Invalid challenge value rejected (400)
        await run('Invalid endpoint.verification challenge rejected (400)', async () => {
            const body = JSON.stringify({ type: 'endpoint.verification', challenge: '   ' });
            const res = await sendWebhook(port, body, {
                'X-Matrix-Timestamp': nowSec,
                'X-Matrix-Signature': sign(body, nowSec)
            });
            assert.equal(res.status, 400);
            assert.equal(res.body.success, false);
        });

        // 14. Invalid signature on endpoint.verification rejected (401)
        await run('Invalid signature on endpoint.verification rejected (401)', async () => {
            const body = JSON.stringify({ type: 'endpoint.verification', challenge: 'matrix_challenge_abc123' });
            const res = await sendWebhook(port, body, {
                'X-Matrix-Timestamp': nowSec,
                'X-Matrix-Signature': 'f'.repeat(64)
            });
            assert.equal(res.status, 401);
        });

        // 15. Expired timestamp on endpoint.verification rejected (401)
        await run('Expired timestamp on endpoint.verification rejected (401)', async () => {
            const oldTs = String(Math.floor(Date.now() / 1000) - 600);
            const body = JSON.stringify({ type: 'endpoint.verification', challenge: 'matrix_challenge_abc123' });
            const res = await sendWebhook(port, body, {
                'X-Matrix-Timestamp': oldTs,
                'X-Matrix-Signature': sign(body, oldTs)
            });
            assert.equal(res.status, 401);
            assert.match(res.body.error, /expired/i);
        });

        // 16. X-Matrix-Event header preferred over payload.type for endpoint.verification
        await run('X-Matrix-Event header preferred over payload.type for endpoint.verification', async () => {
            const body = JSON.stringify({ type: 'ignored.type', challenge: 'hdr_challenge_999' });
            const res = await sendWebhook(port, body, {
                'X-Matrix-Timestamp': nowSec,
                'X-Matrix-Signature': sign(body, nowSec),
                'X-Matrix-Event': 'endpoint.verification'
            });
            assert.equal(res.status, 200);
            assert.deepEqual(res.body, { challenge: 'hdr_challenge_999' });
        });

        // 17. X-Matrix-Event fallback maps order.completed / order.processing / order.failed / order.rejected (with PUBG UID check)
        await run('X-Matrix-Event fallback maps order.completed, order.processing, order.failed, order.rejected', async () => {
            orders.set('TK-EVT-COMP', {
                id: 'TK-EVT-COMP', game_id: 1, game_name: 'Free Fire', payment_verified: 'verified', status: 'processing',
                supplier_provider: 'matrix', supplier_order_id: 'MAT-EVT-C', supplier_idempotency_key: 'thakuri-TK-EVT-COMP',
                supplier_status: 'PROCESSING'
            });
            orders.set('TK-EVT-PUBG', {
                id: 'TK-EVT-PUBG', game_id: 6, game_name: 'PUBG Mobile UC', payment_verified: 'verified', status: 'processing',
                supplier_provider: 'matrix', supplier_order_id: 'MAT-EVT-P', supplier_idempotency_key: 'thakuri-TK-EVT-PUBG',
                supplier_status: 'PROCESSING'
            });
            orders.set('TK-EVT-FAIL', {
                id: 'TK-EVT-FAIL', game_id: 1, game_name: 'Free Fire', payment_verified: 'verified', status: 'processing',
                supplier_provider: 'matrix', supplier_order_id: 'MAT-EVT-F', supplier_idempotency_key: 'thakuri-TK-EVT-FAIL',
                supplier_status: 'PROCESSING'
            });

            // data.status missing -> falls back to X-Matrix-Event: order.rejected (PUBG invalid UID -> cancelled)
            const pubgBody = JSON.stringify({
                id: 'evt_hdr_pubg',
                data: { order_id: 'MAT-EVT-P', client_order_id: 'thakuri-TK-EVT-PUBG', reason: 'Invalid Player UID' }
            });
            const pubgRes = await sendWebhook(port, pubgBody, {
                'X-Matrix-Timestamp': nowSec,
                'X-Matrix-Signature': sign(pubgBody, nowSec),
                'X-Matrix-Event-Id': 'evt_hdr_pubg',
                'X-Matrix-Event': 'order.rejected'
            });
            assert.equal(pubgRes.status, 200);
            assert.equal(orders.get('TK-EVT-PUBG').supplier_status, 'REJECTED');
            assert.equal(orders.get('TK-EVT-PUBG').status, 'cancelled');
            assert.equal(orders.get('TK-EVT-PUBG').supplier_failure_reason, 'Invalid Player UID');

            // data.status present takes precedence over X-Matrix-Event
            const compBody = JSON.stringify({
                id: 'evt_hdr_proc_first',
                data: { order_id: 'MAT-EVT-C', client_order_id: 'thakuri-TK-EVT-COMP', status: 'PROCESSING', test: true }
            });
            const compRes = await sendWebhook(port, compBody, {
                'X-Matrix-Timestamp': nowSec,
                'X-Matrix-Signature': sign(compBody, nowSec),
                'X-Matrix-Event-Id': 'evt_hdr_proc_first',
                'X-Matrix-Event': 'order.completed'
            });
            assert.equal(compRes.status, 200);
            assert.equal(orders.get('TK-EVT-COMP').supplier_status, 'PROCESSING');

            // X-Matrix-Event: order.failed fallback when data.status absent
            const failBody = JSON.stringify({
                id: 'evt_hdr_fail',
                data: { order_id: 'MAT-EVT-F', client_order_id: 'thakuri-TK-EVT-FAIL', message: 'Upstream timeout' }
            });
            const failRes = await sendWebhook(port, failBody, {
                'X-Matrix-Timestamp': nowSec,
                'X-Matrix-Signature': sign(failBody, nowSec),
                'X-Matrix-Event-Id': 'evt_hdr_fail',
                'X-Matrix-Event': 'order.failed'
            });
            assert.equal(failRes.status, 200);
            assert.equal(orders.get('TK-EVT-FAIL').supplier_status, 'FAILED');
            assert.equal(orders.get('TK-EVT-FAIL').status, 'failed');
        });

        // 18. Terminal status regression blocked on webhook (Completed/Cancelled/Failed -> stale Processing/Pending)
        await run('Terminal status regression blocked on webhook (completed/cancelled/failed)', async () => {
            orders.set('TK-TERM-COMP', {
                id: 'TK-TERM-COMP', game_id: 1, payment_verified: 'verified', status: 'completed',
                supplier_provider: 'matrix', supplier_order_id: 'MAT-TC-1', supplier_idempotency_key: 'thakuri-TK-TERM-COMP',
                supplier_status: 'SUCCESS'
            });
            orders.set('TK-TERM-CANC', {
                id: 'TK-TERM-CANC', game_id: 6, game_name: 'PUBG Mobile UC', payment_verified: 'verified', status: 'cancelled',
                supplier_provider: 'matrix', supplier_order_id: 'MAT-TC-2', supplier_idempotency_key: 'thakuri-TK-TERM-CANC',
                supplier_status: 'REJECTED', supplier_failure_reason: 'Invalid Player UID'
            });
            orders.set('TK-TERM-FAIL', {
                id: 'TK-TERM-FAIL', game_id: 1, payment_verified: 'verified', status: 'failed',
                supplier_provider: 'matrix', supplier_order_id: 'MAT-TC-3', supplier_idempotency_key: 'thakuri-TK-TERM-FAIL',
                supplier_status: 'FAILED', supplier_failure_reason: 'Out of stock'
            });

            const b1 = JSON.stringify({ id: 'evt_stale_1', data: { order_id: 'MAT-TC-1', status: 'PROCESSING' } });
            const r1 = await sendWebhook(port, b1, { 'X-Matrix-Timestamp': nowSec, 'X-Matrix-Signature': sign(b1, nowSec), 'X-Matrix-Event-Id': 'evt_stale_1' });
            assert.equal(r1.status, 200);
            assert.equal(r1.body.updated, false);
            assert.equal(orders.get('TK-TERM-COMP').status, 'completed');
            assert.equal(orders.get('TK-TERM-COMP').supplier_status, 'SUCCESS');

            const b2 = JSON.stringify({ id: 'evt_stale_2', data: { order_id: 'MAT-TC-2', status: 'PROCESSING' } });
            const r2 = await sendWebhook(port, b2, { 'X-Matrix-Timestamp': nowSec, 'X-Matrix-Signature': sign(b2, nowSec), 'X-Matrix-Event-Id': 'evt_stale_2' });
            assert.equal(r2.status, 200);
            assert.equal(r2.body.updated, false);
            assert.equal(orders.get('TK-TERM-CANC').status, 'cancelled');
            assert.equal(orders.get('TK-TERM-CANC').supplier_status, 'REJECTED');

            const b3 = JSON.stringify({ id: 'evt_stale_3', data: { order_id: 'MAT-TC-3', status: 'PENDING' } });
            const r3 = await sendWebhook(port, b3, { 'X-Matrix-Timestamp': nowSec, 'X-Matrix-Signature': sign(b3, nowSec), 'X-Matrix-Event-Id': 'evt_stale_3' });
            assert.equal(r3.status, 200);
            assert.equal(r3.body.updated, false);
            assert.equal(orders.get('TK-TERM-FAIL').status, 'failed');
            assert.equal(orders.get('TK-TERM-FAIL').supplier_status, 'FAILED');
        });

        console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
    } finally {
        server.close();
    }
})().catch(err => {
    console.error('TEST_FAIL:', err);
    process.exit(1);
});
