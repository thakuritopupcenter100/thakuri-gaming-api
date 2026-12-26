'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

process.env.JWT_SECRET = 'isolated_response_sync_test_secret_32_chars';
process.env.MATRIX_MODE = 'test';
process.env.MATRIX_ALLOW_LIVE = 'false';
process.env.MATRIX_AUTO_DISPATCH = 'false';
process.env.MATRIX_TEST_API_KEY = 'matrix_rsl_test_isolated_dummy';

const { Order, Package, WebhookEvent } = require('../database/db');
const { generateToken } = require('../services/auth_service');
const supplierService = require('../services/supplier_service');
const adminRouter = require('../routes/admin');
const ordersRouter = require('../routes/orders');

function reqJson(port, method, urlPath, headers = {}, body = null) {
    return new Promise((resolve, reject) => {
        const payload = body ? JSON.stringify(body) : null;
        const h = { ...headers };
        if (payload) {
            h['Content-Type'] = 'application/json';
            h['Content-Length'] = Buffer.byteLength(payload);
        }
        const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method, headers: h }, res => {
            let raw = '';
            res.on('data', c => raw += c);
            res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(raw) }));
        });
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

(async () => {
    const orders = new Map([
        ['TK-UNV', {
            id: 'TK-UNV', game_id: 1, game_name: 'Free Fire', package_id: 1, package_name: '115 Diamonds',
            price: 110, player_id: '123456', payment_method: 'esewa', payment_verified: 'unverified',
            status: 'pending', supplier_order_id: null, supplier_status: null, supplier_idempotency_key: null
        }],
        ['TK-SUCCESS', {
            id: 'TK-SUCCESS', game_id: 1, game_name: 'Free Fire', package_id: 1, package_name: '115 Diamonds',
            price: 110, player_id: '123456', payment_method: 'esewa', payment_verified: 'verified',
            status: 'processing', supplier_order_id: null, supplier_status: null, supplier_idempotency_key: null
        }],
        ['TK-PROC', {
            id: 'TK-PROC', game_id: 1, game_name: 'Free Fire', package_id: 1, package_name: '115 Diamonds',
            price: 110, player_id: '123456', payment_method: 'esewa', payment_verified: 'verified',
            status: 'processing', supplier_order_id: null, supplier_status: null, supplier_idempotency_key: null
        }],
        ['TK-PUBG-BAD-UID', {
            id: 'TK-PUBG-BAD-UID', game_id: 6, game_name: 'PUBG Mobile UC', package_id: 39, package_name: '660 uc',
            price: 1780, player_id: '000000', payment_method: 'esewa', payment_verified: 'verified',
            status: 'processing', supplier_order_id: null, supplier_status: null, supplier_idempotency_key: null
        }],
        ['TK-GEN-FAIL', {
            id: 'TK-GEN-FAIL', game_id: 1, game_name: 'Free Fire', package_id: 1, package_name: '115 Diamonds',
            price: 110, player_id: '123456', payment_method: 'esewa', payment_verified: 'verified',
            status: 'processing', supplier_order_id: null, supplier_status: null, supplier_idempotency_key: null
        }],
        ['TK-TIMEOUT', {
            id: 'TK-TIMEOUT', game_id: 1, game_name: 'Free Fire', package_id: 1, package_name: '115 Diamonds',
            price: 110, player_id: '123456', payment_method: 'esewa', payment_verified: 'verified',
            status: 'processing', supplier_order_id: null, supplier_status: null, supplier_idempotency_key: null
        }]
    ]);

    const seenEvents = new Set();
    WebhookEvent.create = async (doc) => {
        if (seenEvents.has(doc.event_id)) {
            const err = new Error('E11000 duplicate event_id');
            err.code = 11000;
            throw err;
        }
        seenEvents.add(doc.event_id);
        return doc;
    };
    WebhookEvent.updateOne = async () => ({ modifiedCount: 1 });

    Package.findOne = () => ({ lean: async () => ({ id: 1, matrix_variant_id: '35', matrix_player_fields: ['player_id'] }) });
    Order.findOne = (q) => {
        const exec = async () => {
            if (q.id) return orders.get(q.id) ? { ...orders.get(q.id) } : null;
            if (q.$or) {
                for (const o of orders.values()) {
                    if (q.$or.some(c => c.id === o.id)) return { ...o };
                }
            }
            if (q.supplier_order_id) {
                for (const o of orders.values()) {
                    if (o.supplier_order_id === q.supplier_order_id) return { ...o };
                }
            }
            if (q.supplier_idempotency_key) {
                for (const o of orders.values()) {
                    if (o.supplier_idempotency_key === q.supplier_idempotency_key) return { ...o };
                }
            }
            return null;
        };
        const res = exec();
        res.select = () => ({ lean: exec });
        res.lean = exec;
        return res;
    };
    Order.findOneAndUpdate = (q, u) => ({
        lean: async () => {
            const cur = orders.get(q.id);
            if (!cur) return null;
            if (q.payment_verified && cur.payment_verified !== q.payment_verified) return null;
            if (q.status?.$nin && q.status.$nin.includes(cur.status)) return null;
            if (q.supplier_status?.$nin && q.supplier_status.$nin.includes(cur.supplier_status)) return null;
            const next = { ...cur, ...u.$set };
            orders.set(q.id, next);
            return { ...next };
        }
    });
    Order.updateOne = async (q, u) => {
        const cur = orders.get(q.id);
        if (cur && u.$set) orders.set(q.id, { ...cur, ...u.$set });
        return { modifiedCount: cur ? 1 : 0 };
    };

    supplierService.checkBalance = async () => ({ success: true, balance: 10000, currency: 'NPR' });
    supplierService._getVariantCost = async () => ({ ok: true, found: true, unitCost: 100 });

    let nextMatrixMock = null;
    supplierService._matrixRequest = async (method, urlPath) => {
        return nextMatrixMock(method, urlPath);
    };

    const app = express();
    app.use(express.json());
    app.use('/api/admin', adminRouter);
    app.use('/api/orders', ordersRouter);

    const server = app.listen(0, '127.0.0.1');
    await new Promise(r => server.once('listening', r));
    const port = server.address().port;
    const adminToken = generateToken({ id: 0, name: 'Admin', role: 'admin', auth_type: 'pin' });

    const results = [];
    async function run(name, fn) {
        await fn();
        results.push({ test: name, status: 'PASS' });
    }

    try {
        // 1. Unverified payment cannot dispatch
        await run('Unverified order dispatch blocked (400)', async () => {
            const res = await reqJson(port, 'POST', '/api/admin/orders/TK-UNV/dispatch-supplier', {
                Authorization: `Bearer ${adminToken}`
            });
            assert.equal(res.status, 400);
            assert.equal(res.body.success, false);
        });

        // 2. Non-simulated SUCCESS -> order status becomes 'completed'
        await run('Matrix SUCCESS syncs order to completed (when not test-simulated)', async () => {
            // Simulate non-test response payload with live-mode config override in-memory
            const origGetCfg = supplierService.getMatrixConfig.bind(supplierService);
            supplierService.getMatrixConfig = () => ({ ...origGetCfg(), isTestKey: false, mode: 'live', allowLiveOrders: true });
            nextMatrixMock = async () => ({ ok: true, statusCode: 201, data: { data: { order_id: 'MAT-OK-1', status: 'COMPLETED' } } });

            const res = await reqJson(port, 'POST', '/api/admin/orders/TK-SUCCESS/dispatch-supplier', {
                Authorization: `Bearer ${adminToken}`
            });
            supplierService.getMatrixConfig = origGetCfg;
            assert.equal(res.status, 200);
            assert.equal(res.body.order.status, 'completed');
            assert.equal(res.body.order.supplier_status, 'SUCCESS');
        });

        // 3. PROCESSING / PENDING -> status stays 'processing', then Auto Check -> 'completed'
        await run('Matrix PROCESSING -> Auto Check syncs status', async () => {
            nextMatrixMock = async () => ({ ok: true, statusCode: 201, data: { data: { order_id: 'MAT-P-1', status: 'PROCESSING', test: true } } });
            const dRes = await reqJson(port, 'POST', '/api/admin/orders/TK-PROC/dispatch-supplier', {
                Authorization: `Bearer ${adminToken}`
            });
            assert.equal(dRes.body.order.status, 'processing');
            assert.equal(dRes.body.order.supplier_status, 'PROCESSING');

            // Duplicate dispatch blocked while PROCESSING
            const dupRes = await reqJson(port, 'POST', '/api/admin/orders/TK-PROC/dispatch-supplier', {
                Authorization: `Bearer ${adminToken}`
            });
            assert.equal(dupRes.body.success, false);
            assert.equal(dupRes.body.result.code, 'ALREADY_DISPATCHED');

            // Auto Check updates to SUCCESS / completed
            const origGetCfg = supplierService.getMatrixConfig.bind(supplierService);
            supplierService.getMatrixConfig = () => ({ ...origGetCfg(), isTestKey: false, mode: 'live', allowLiveOrders: true });
            nextMatrixMock = async () => ({ ok: true, statusCode: 200, data: { data: { order_id: 'MAT-P-1', status: 'SUCCESS' } } });
            const cRes = await reqJson(port, 'POST', '/api/admin/orders/TK-PROC/check-supplier-status', {
                Authorization: `Bearer ${adminToken}`
            });
            supplierService.getMatrixConfig = origGetCfg;
            assert.equal(cRes.body.order.status, 'completed');
            assert.equal(cRes.body.order.supplier_status, 'SUCCESS');
        });

        // 4. Game ID 6 (PUBG UC) invalid UID -> Cancelled + exact Matrix error on Admin & Customer Tracking
        await run('PUBG UC (game_id 6) invalid UID cancels order & exposes Matrix error to customer tracking', async () => {
            const realMatrixErr = 'Invalid Player UID: player account not found on PUBG server';
            nextMatrixMock = async () => ({ ok: false, statusCode: 400, data: { message: realMatrixErr } });
            const res = await reqJson(port, 'POST', '/api/admin/orders/TK-PUBG-BAD-UID/dispatch-supplier', {
                Authorization: `Bearer ${adminToken}`
            });
            assert.equal(res.body.order.status, 'cancelled');
            assert.equal(res.body.order.supplier_status, 'REJECTED');
            assert.equal(res.body.order.supplier_failure_reason, realMatrixErr);
            assert.equal(res.body.order.admin_notes, realMatrixErr);

            // Customer Order Tracking returns the exact error message
            const trackRes = await reqJson(port, 'GET', '/api/orders/track/TK-PUBG-BAD-UID?player_id=000000');
            assert.equal(trackRes.status, 200);
            assert.equal(trackRes.body.order.status, 'cancelled');
            assert.equal(trackRes.body.order.supplier_failure_reason, realMatrixErr);
        });

        // 5. Generic non-UID failure -> 'failed' with exact Matrix error message
        await run('Non-UID definite failure sets status=failed with exact error message', async () => {
            const errMsg = 'Package temporarily out of stock at supplier';
            nextMatrixMock = async () => ({ ok: false, statusCode: 422, data: { message: errMsg } });
            const res = await reqJson(port, 'POST', '/api/admin/orders/TK-GEN-FAIL/dispatch-supplier', {
                Authorization: `Bearer ${adminToken}`
            });
            assert.equal(res.body.order.status, 'failed');
            assert.equal(res.body.order.supplier_status, 'ERROR');
            assert.equal(res.body.order.supplier_failure_reason, errMsg);
        });

        // 6. Timeout -> stays 'processing' (TIMEOUT_UNKNOWN), never cancelled or completed
        await run('Timeout keeps order processing (TIMEOUT_UNKNOWN), never auto-cancels or completes', async () => {
            nextMatrixMock = async () => { throw new Error('Matrix API request timed out (15s)'); };
            const res = await reqJson(port, 'POST', '/api/admin/orders/TK-TIMEOUT/dispatch-supplier', {
                Authorization: `Bearer ${adminToken}`
            });
            assert.equal(res.body.order.status, 'processing');
            assert.equal(res.body.order.supplier_status, 'TIMEOUT_UNKNOWN');
            assert.equal(res.body.result.code, 'MANUAL_REVIEW_REQUIRED');
        });

        // 7. Auto Check cannot regress Completed, Cancelled, or Failed orders to stale Processing/Pending
        await run('Auto Check blocks stale Processing/Pending overwrite on Completed/Cancelled/Failed orders', async () => {
            // TK-SUCCESS is completed/SUCCESS; stale PROCESSING from Auto Check must not downgrade
            nextMatrixMock = async () => ({ ok: true, statusCode: 200, data: { data: { order_id: 'MAT-OK-1', status: 'PROCESSING' } } });
            const rComp = await reqJson(port, 'POST', '/api/admin/orders/TK-SUCCESS/check-supplier-status', {
                Authorization: `Bearer ${adminToken}`
            });
            assert.equal(rComp.status, 200);
            assert.equal(rComp.body.order.status, 'completed');
            assert.equal(rComp.body.order.supplier_status, 'SUCCESS');

            // TK-PUBG-BAD-UID is cancelled/REJECTED; stale PROCESSING must not downgrade
            orders.get('TK-PUBG-BAD-UID').supplier_order_id = 'MAT-PUBG-1';
            const rCanc = await reqJson(port, 'POST', '/api/admin/orders/TK-PUBG-BAD-UID/check-supplier-status', {
                Authorization: `Bearer ${adminToken}`
            });
            assert.equal(rCanc.body.order.status, 'cancelled');
            assert.equal(rCanc.body.order.supplier_status, 'REJECTED');

            // TK-GEN-FAIL is failed/ERROR; stale PENDING must not downgrade
            orders.get('TK-GEN-FAIL').supplier_order_id = 'MAT-FAIL-1';
            nextMatrixMock = async () => ({ ok: true, statusCode: 200, data: { data: { order_id: 'MAT-FAIL-1', status: 'PENDING' } } });
            const rFail = await reqJson(port, 'POST', '/api/admin/orders/TK-GEN-FAIL/check-supplier-status', {
                Authorization: `Bearer ${adminToken}`
            });
            assert.equal(rFail.body.order.status, 'failed');
            assert.equal(rFail.body.order.supplier_status, 'ERROR');
        });

        // 8. Concurrent Auto Check + Webhook race: terminal winner is preserved atomically
        await run('Concurrent Auto Check and Webhook race preserves terminal status atomically', async () => {
            orders.set('TK-RACE-SYNC', {
                id: 'TK-RACE-SYNC', game_id: 1, game_name: 'Free Fire', package_id: 1, package_name: '115 Diamonds',
                price: 110, player_id: '123456', payment_method: 'esewa', payment_verified: 'verified',
                status: 'processing', supplier_order_id: 'MAT-RACE-1', supplier_status: 'PROCESSING',
                supplier_idempotency_key: 'thakuri-TK-RACE-SYNC'
            });

            const origGetCfg = supplierService.getMatrixConfig.bind(supplierService);
            supplierService.getMatrixConfig = () => ({ ...origGetCfg(), isTestKey: false, mode: 'live', allowLiveOrders: true });

            // Auto Check delays 40ms then receives stale PROCESSING; meanwhile webhook completes the order at 10ms
            nextMatrixMock = async () => {
                await new Promise(r => setTimeout(r, 40));
                return { ok: true, statusCode: 200, data: { data: { order_id: 'MAT-RACE-1', status: 'PROCESSING' } } };
            };

            const checkPromise = supplierService.checkOrderStatus(orders.get('TK-RACE-SYNC'));
            await new Promise(r => setTimeout(r, 10));
            const whRes = await supplierService.handleWebhookEvent({
                id: 'evt_race_win',
                data: { order_id: 'MAT-RACE-1', client_order_id: 'thakuri-TK-RACE-SYNC', status: 'COMPLETED' }
            }, { eventIdHeader: 'evt_race_win' });
            const checkRes = await checkPromise;
            supplierService.getMatrixConfig = origGetCfg;

            assert.equal(whRes.updated, true);
            assert.equal(checkRes.ignored_stale, true);
            assert.equal(orders.get('TK-RACE-SYNC').status, 'completed');
            assert.equal(orders.get('TK-RACE-SYNC').supplier_status, 'SUCCESS');
        });

        console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
    } finally {
        server.close();
    }
})().catch(err => {
    console.error('TEST_FAIL:', err);
    process.exit(1);
});
