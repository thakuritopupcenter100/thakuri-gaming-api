const assert = require('node:assert');
const express = require('express');
const http = require('node:http');

process.env.NODE_ENV = 'test';
process.env.MATRIX_MODE = 'live';
process.env.MATRIX_ALLOW_LIVE = 'true';
process.env.MATRIX_AUTO_DISPATCH = 'true';
process.env.MATRIX_LIVE_API_KEY = 'matrix_rsl_live_mock_key_0000';
process.env.MATRIX_WEBHOOK_SECRET = 'whsec_test_auto_flow_123456';
process.env.JWT_SECRET = 'test_jwt_secret_for_auto_order_status_flow';

const { Order, Package, SupplierSettings, WebhookEvent } = require('../database/db');
const supplierService = require('../services/supplier_service');
const authService = require('../services/auth_service');
const adminRoutes = require('../routes/admin');
const ordersRoutes = require('../routes/orders');

function createOrderDoc(data) {
    const doc = { ...data };
    doc.save = async function save() {
        store.set(this.id, { ...this });
        return this;
    };
    doc.toObject = function toObject() {
        return { ...this };
    };
    return doc;
}

const store = new Map();
const webhookStore = new Set();

function makeQuery(result) {
    return {
        select() { return this; },
        sort() { return this; },
        limit() { return this; },
        lean: async () => (Array.isArray(result) ? result.map(r => ({ ...r })) : (result ? { ...result } : null))
    };
}

function matchFilter(doc, filter = {}) {
    if (!doc) return false;
    for (const [k, v] of Object.entries(filter)) {
        if (k === '$or') {
            if (!v.some(clause => matchFilter(doc, clause))) return false;
            continue;
        }
        if (k === '$and') {
            if (!v.every(clause => matchFilter(doc, clause))) return false;
            continue;
        }
        if (v && typeof v === 'object' && !Array.isArray(v)) {
            if ('$ne' in v && doc[k] === v.$ne) return false;
            if ('$nin' in v && v.$nin.includes(doc[k])) return false;
            if ('$in' in v && !v.$in.includes(doc[k])) return false;
            if ('$exists' in v && (v.$exists ? doc[k] === undefined : doc[k] !== undefined)) return false;
            continue;
        }
        if (doc[k] !== v) return false;
    }
    return true;
}

function requestJson(port, method, path, body = null, headers = {}) {
    return new Promise((resolve, reject) => {
        const payload = body ? JSON.stringify(body) : null;
        const req = http.request({
            hostname: '127.0.0.1',
            port,
            path,
            method,
            headers: {
                'Content-Type': 'application/json',
                ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
                ...headers
            }
        }, (res) => {
            let raw = '';
            res.on('data', chunk => { raw += chunk; });
            res.on('end', () => {
                try {
                    resolve({ status: res.statusCode, data: raw ? JSON.parse(raw) : {} });
                } catch {
                    resolve({ status: res.statusCode, data: { raw } });
                }
            });
        });
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

(async () => {
    // Mock DB models in memory
    Order.findOne = (filter = {}) => {
        const found = [...store.values()].find(d => matchFilter(d, filter)) || null;
        return Object.assign(Promise.resolve(found ? createOrderDoc(found) : null), makeQuery(found));
    };
    Order.find = (filter = {}) => {
        const matched = [...store.values()].filter(d => matchFilter(d, filter));
        return makeQuery(matched);
    };
    Order.findOneAndUpdate = (filter, update) => {
        const found = [...store.values()].find(d => matchFilter(d, filter));
        if (!found) return makeQuery(null);
        const next = { ...found, ...(update.$set || {}) };
        store.set(next.id, next);
        return makeQuery(next);
    };
    Order.updateOne = async (filter, update) => {
        const found = [...store.values()].find(d => matchFilter(d, filter));
        if (!found) return { modifiedCount: 0 };
        const next = { ...found, ...(update.$set || {}) };
        store.set(next.id, next);
        return { modifiedCount: 1 };
    };

    Package.findOne = () => makeQuery({
        id: 21,
        game_id: 2,
        name: 'WEEKLY MEMBERSHIP',
        matrix_product_id: 'free-fire-membership',
        matrix_variant_id: '35',
        supplier_sku: '35',
        matrix_player_fields: ['player_uid'],
        matrix_rate: 195,
        is_active: 1
    });

    SupplierSettings.findOne = () => makeQuery({
        id: 1,
        provider_name: 'Matrix Gaming Store',
        auto_dispatch: 1,
        mock_mode: 0
    });

    WebhookEvent.create = async (doc) => {
        if (webhookStore.has(doc.event_id)) {
            const err = new Error('Duplicate');
            err.code = 11000;
            throw err;
        }
        webhookStore.add(doc.event_id);
        return doc;
    };
    WebhookEvent.updateOne = async () => ({ modifiedCount: 1 });

    // Mock Matrix HTTP requests (GET /wallet, GET /products, POST /orders, GET /orders/{id})
    let matrixOrderStatus = 'pending';
    let postOrderCalls = 0;
    supplierService._makeRequest = async (url, options) => {
        const u = url.toString();
        if (u.includes('/wallet')) {
            return { ok: true, statusCode: 200, data: { data: { currency: 'NPR', available_paisa: 50000, reserved_paisa: 0 } } };
        }
        if (u.includes('/products')) {
            return { ok: true, statusCode: 200, data: { last_page: 1, data: [{ id: 35, name: 'WEEKLY MEMBERSHIP', price_paisa: 19500 }] } };
        }
        if (options.method === 'POST' && u.endsWith('/orders')) {
            postOrderCalls += 1;
            return {
                ok: true,
                statusCode: 201,
                data: { data: { order_id: 30999, status: 'pending', amount_paisa: 19500, client_order_id: 'thakuri-TK-AUTO-1' } }
            };
        }
        if (options.method === 'GET' && u.includes('/orders/30999')) {
            return {
                ok: true,
                statusCode: 200,
                data: { data: { id: 30999, status: matrixOrderStatus, client_order_id: 'thakuri-TK-AUTO-1' } }
            };
        }
        throw new Error(`Unexpected Matrix request: ${options.method} ${u}`);
    };

    const adminToken = authService.generateToken({ id: 1, role: 'admin', name: 'Admin' });
    const userToken = authService.generateToken({ id: 42, role: 'user', name: 'Customer' });

    const app = express();
    app.use(express.json());
    app.use('/api/admin', adminRoutes);
    app.use('/api/orders', ordersRoutes);

    const server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    const results = [];
    const pass = (name) => results.push({ test: name, status: 'PASS' });

    try {
        // Test 1: Payment verified (even when already 'processing') -> status stays 'processing', Matrix pending -> 'processing'
        store.set('TK-AUTO-1', {
            id: 'TK-AUTO-1',
            user_id: 42,
            package_id: 21,
            package_name: 'WEEKLY MEMBERSHIP',
            player_id: '9661107397',
            price: 215,
            expected_amount: 215,
            payment_method: 'esewa',
            transaction_code: 'ESW12345',
            transaction_code_normalized: 'ESW12345',
            payment_verified: 'unverified',
            status: 'processing',
            supplier_order_id: null,
            supplier_status: null,
            messages: []
        });

        const verifyRes = await requestJson(port, 'PUT', '/api/admin/orders/TK-AUTO-1/verify-payment', {
            action: 'verify',
            received_amount: 215,
            confirmed_transaction_code: 'ESW12345',
            confirmed_money_received: true
        }, { Authorization: `Bearer ${adminToken}` });
        assert.strictEqual(verifyRes.status, 200);
        assert.strictEqual(verifyRes.data.order.payment_verified, 'verified');
        assert.strictEqual(verifyRes.data.order.status, 'processing', 'Payment verification + Matrix pending must stay processing, NEVER completed');
        assert.strictEqual(verifyRes.data.order.supplier_order_id, '30999');
        assert.strictEqual(verifyRes.data.order.supplier_status, 'PENDING');
        assert.strictEqual(postOrderCalls, 1);
        pass('Payment verified -> PROCESSING & Matrix pending -> PROCESSING');

        // Duplicate dispatch attempt must be blocked
        const dupRes = await supplierService.dispatchOrder(store.get('TK-AUTO-1'));
        assert.strictEqual(dupRes.success, false);
        assert.strictEqual(postOrderCalls, 1, 'Duplicate dispatch must not call POST /orders again');
        pass('Duplicate dispatch prevented');

        // Test 2: Customer Panel GET /api/orders/my-orders while Matrix is still pending -> stays processing
        const myOrdersPending = await requestJson(port, 'GET', '/api/orders/my-orders', null, { Authorization: `Bearer ${userToken}` });
        assert.strictEqual(myOrdersPending.status, 200);
        assert.strictEqual(myOrdersPending.data.orders[0].status, 'processing');
        pass('Customer Panel shows PROCESSING while Matrix is pending');

        // Test 3: Matrix confirms approved -> Customer Panel auto-syncs to COMPLETED without manual Admin button
        matrixOrderStatus = 'approved';
        // Reset last checked timestamp past throttle window to simulate next poll tick
        store.get('TK-AUTO-1').supplier_last_checked_at = new Date(Date.now() - 15000);
        const myOrdersCompleted = await requestJson(port, 'GET', '/api/orders/my-orders', null, { Authorization: `Bearer ${userToken}` });
        assert.strictEqual(myOrdersCompleted.status, 200);
        assert.strictEqual(myOrdersCompleted.data.orders[0].status, 'completed');
        assert.strictEqual(myOrdersCompleted.data.orders[0].supplier_status, 'SUCCESS');
        assert.strictEqual(store.get('TK-AUTO-1').paid_amount, 215);
        assert.strictEqual(store.get('TK-AUTO-1').payment_verified, 'verified');
        pass('Matrix success -> AUTO COMPLETED on Customer Panel & DB (payment preserved)');

        // Test 4: Matrix confirms FAILED via webhook -> FAILED
        store.set('TK-AUTO-2', {
            id: 'TK-AUTO-2',
            user_id: 42,
            package_id: 21,
            package_name: 'WEEKLY MEMBERSHIP',
            player_id: '9661107397',
            price: 215,
            payment_verified: 'verified',
            status: 'processing',
            supplier_provider: 'matrix',
            supplier_order_id: '31000',
            supplier_status: 'PENDING',
            supplier_idempotency_key: 'thakuri-TK-AUTO-2'
        });
        const failWebhook = await supplierService.handleWebhookEvent({
            id: 'evt_fail_31000',
            type: 'order.failed',
            data: { order_id: '31000', client_order_id: 'thakuri-TK-AUTO-2', status: 'failed', error: 'Supplier rejected' }
        });
        assert.strictEqual(failWebhook.updated, true);
        assert.strictEqual(store.get('TK-AUTO-2').status, 'failed');
        assert.strictEqual(store.get('TK-AUTO-2').supplier_status, 'FAILED');
        pass('Matrix failed -> FAILED automatically');

        // Test 5: Cancelled order always remains CANCELLED (webhook approved + sync + dispatch blocked)
        store.set('TK-CANCEL-1', {
            id: 'TK-CANCEL-1',
            user_id: 42,
            package_id: 21,
            player_id: '9661107393',
            payment_verified: 'verified',
            status: 'cancelled',
            supplier_order_id: null,
            supplier_status: 'CANCELLED',
            supplier_idempotency_key: 'thakuri-TK-CANCEL-1'
        });
        const cancelDispatch = await supplierService.dispatchOrder(store.get('TK-CANCEL-1'));
        assert.strictEqual(cancelDispatch.success, false);
        const cancelWebhook = await supplierService.handleWebhookEvent({
            id: 'evt_cancel_ignore',
            type: 'order.completed',
            data: { client_order_id: 'thakuri-TK-CANCEL-1', status: 'approved' }
        });
        assert.strictEqual(cancelWebhook.updated, false);
        assert.strictEqual(store.get('TK-CANCEL-1').status, 'cancelled');
        pass('Cancelled order always remains CANCELLED');

        console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
    } finally {
        server.close();
    }
})().catch((err) => {
    console.error('TEST FAILED:', err);
    process.exit(1);
});
