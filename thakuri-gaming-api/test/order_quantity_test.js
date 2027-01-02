const assert = require('node:assert');
const express = require('express');
const http = require('node:http');
const https = require('node:https');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_for_order_quantity';
process.env.KHALTI_SECRET_KEY = 'test_khalti_secret_key';

const { Order, Game, Package, SiteSettings } = require('../database/db');
const authService = require('../services/auth_service');
const ordersRoutes = require('../routes/orders');
const paymentRoutes = require('../routes/payment');

const orderStore = new Map();

function makeQuery(result) {
    return {
        select() { return this; },
        sort() { return this; },
        limit() { return this; },
        lean: async () => (Array.isArray(result) ? result.map(r => ({ ...r })) : (result ? { ...result } : null))
    };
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
                    resolve({ status: res.statusCode, body: JSON.parse(raw) });
                } catch {
                    resolve({ status: res.statusCode, body: raw });
                }
            });
        });
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

async function run() {
    const games = new Map([
        [1, { id: 1, name: 'Free Fire', slug: 'free-fire', currency_name: 'Diamonds', is_active: 1, is_available: true, requires_server_id: 0 }],
        [3, { id: 3, name: 'Free Fire (Level Up)', slug: 'free-fire-level', currency_name: 'Pass', is_active: 1, is_available: true, requires_server_id: 0 }],
    ]);
    const packages = new Map([
        [101, {
            id: 101,
            game_id: 1,
            name: '100 Diamonds',
            price: 115,
            is_active: 1,
            is_available: true,
            matrix_orderable: true,
            matrix_rate: 100,
            matrix_product_id: '10',
            matrix_variant_id: '101',
            supplier_sku: '101'
        }],
        [301, { id: 301, game_id: 3, name: 'Level Up Pass', price: 250, is_active: 1, is_available: true }],
    ]);

    // Legacy order without quantity/unit_price
    orderStore.set('TK-OLD001', {
        id: 'TK-OLD001',
        user_id: 42,
        game_id: 1,
        game_name: 'Free Fire',
        package_id: 101,
        package_name: '100 Diamonds',
        price: 115,
        expected_amount: 115,
        player_id: '123456',
        payment_method: 'esewa',
        transaction_code: 'OLDTXN1',
        transaction_code_normalized: 'OLDTXN1',
        status: 'completed',
        payment_verified: 'verified'
    });

    SiteSettings.findOne = () => makeQuery({ id: 1, orders_paused: 0 });
    Game.findOne = (filter) => {
        const orList = filter.$or || [];
        for (const clause of orList) {
            for (const g of games.values()) {
                if ((clause.id !== undefined && g.id === clause.id) || (clause.slug && g.slug === clause.slug)) {
                    return g;
                }
            }
        }
        return null;
    };
    Package.findOne = (filter) => {
        const pkg = packages.get(Number(filter.id));
        if (!pkg || (filter.game_id !== undefined && pkg.game_id !== filter.game_id)) return null;
        return pkg;
    };
    Order.findOne = (filter) => {
        if (filter.transaction_code_normalized) {
            for (const o of orderStore.values()) {
                if (o.transaction_code_normalized === filter.transaction_code_normalized && o.status !== 'cancelled' && o.payment_verified !== 'rejected') {
                    return makeQuery(o);
                }
            }
            return makeQuery(null);
        }
        if (filter.$or) {
            for (const clause of filter.$or) {
                for (const o of orderStore.values()) {
                    if ((clause.id && o.id === clause.id) || (clause.transaction_code && o.transaction_code === clause.transaction_code)) {
                        return makeQuery(o);
                    }
                }
            }
            return makeQuery(null);
        }
        if (filter.id) {
            return makeQuery(orderStore.get(filter.id) || null);
        }
        return makeQuery(null);
    };
    Order.find = (filter) => {
        const results = [...orderStore.values()].filter(o => !filter.user_id || o.user_id === filter.user_id);
        return makeQuery(results);
    };
    Order.create = async (data) => {
        const doc = { ...data };
        orderStore.set(doc.id, doc);
        return doc;
    };
    Order.updateOne = async ({ id }, { $set }) => {
        const existing = orderStore.get(id);
        if (existing) orderStore.set(id, { ...existing, ...$set });
    };
    Order.deleteOne = async ({ id }) => {
        orderStore.delete(id);
    };

    // Mock Khalti API server via KHALTI_BASE_URL
    let capturedKhaltiPayload = null;
    const khaltiMockServer = http.createServer((req, res) => {
        if (req.url.includes('epayment/initiate')) {
            let body = '';
            req.on('data', c => { body += c; });
            req.on('end', () => {
                capturedKhaltiPayload = JSON.parse(body);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    pidx: 'mock_pidx_qty_test',
                    payment_url: 'https://test-pay.khalti.com/?pidx=mock_pidx_qty_test',
                    expires_at: '2027-01-02T12:00:00Z'
                }));
            });
            return;
        }
        res.writeHead(404);
        res.end();
    });
    await new Promise(resolve => khaltiMockServer.listen(0, '127.0.0.1', resolve));
    const khaltiPort = khaltiMockServer.address().port;
    process.env.KHALTI_BASE_URL = `https://127.0.0.1:${khaltiPort}/api/v2`;
    const origHttpsRequest = https.request;
    https.request = (opts, cb) => {
        if (opts && opts.hostname === '127.0.0.1' && Number(opts.port) === khaltiPort) {
            return http.request(opts, cb);
        }
        return origHttpsRequest(opts, cb);
    };

    const app = express();
    app.use(express.json());
    app.use('/api/orders', ordersRoutes);
    app.use('/api/payment', paymentRoutes);

    const server = app.listen(0);
    const { port } = server.address();

    try {
        const token = authService.generateToken({ id: 42, name: 'Test User', role: 'customer' });
        const headers = { Authorization: `Bearer ${token}` };

        // 1. Default quantity = 1
        const res1 = await requestJson(port, 'POST', '/api/orders', {
            game_id: 1,
            package_id: 101,
            player_id: '111222333',
            payment_method: 'esewa',
            transaction_code: 'TXNQTY1'
        }, headers);
        assert.strictEqual(res1.status, 200);
        assert.strictEqual(res1.body.order.quantity, 1);
        assert.strictEqual(res1.body.order.unit_price, 115);
        assert.strictEqual(res1.body.order.price, 115);

        // 2. High/unlimited quantity = 25
        const res25 = await requestJson(port, 'POST', '/api/orders', {
            game_id: 1,
            package_id: 101,
            quantity: 25,
            player_id: '111222333',
            payment_method: 'esewa',
            transaction_code: 'TXNQTY25'
        }, headers);
        assert.strictEqual(res25.status, 200);
        assert.strictEqual(res25.body.order.quantity, 25);
        assert.strictEqual(res25.body.order.unit_price, 115);
        assert.strictEqual(res25.body.order.price, 2875);
        assert.strictEqual(res25.body.order.expected_amount, 2875);

        // 3. Customer support order with quantity = 100
        const resSupport = await requestJson(port, 'POST', '/api/orders', {
            order_type: 'customer_support',
            game_id: 3,
            package_id: 301,
            quantity: 100,
            player_id: '999888777',
            payment_method: 'khalti',
            transaction_code: 'TXNSUP100'
        }, headers);
        assert.strictEqual(resSupport.status, 200);
        assert.strictEqual(resSupport.body.order.quantity, 100);
        assert.strictEqual(resSupport.body.order.unit_price, 250);
        assert.strictEqual(resSupport.body.order.price, 25000);

        // 4. Invalid quantities rejected
        for (const badQty of [0, -5, 1.5, 'abc']) {
            const badRes = await requestJson(port, 'POST', '/api/orders', {
                game_id: 1,
                package_id: 101,
                quantity: badQty,
                player_id: '111222333',
                payment_method: 'esewa',
                transaction_code: `TXNBAD${String(badQty)}`
            }, headers);
            assert.strictEqual(badRes.status, 400, `Expected 400 for quantity=${badQty}`);
        }

        // 5. Khalti initiate with quantity = 7
        const resKhalti = await requestJson(port, 'POST', '/api/payment/khalti/initiate', {
            game_id: 1,
            package_id: 101,
            quantity: 7,
            player_id: '111222333'
        }, headers);
        assert.strictEqual(resKhalti.status, 200);
        assert.strictEqual(resKhalti.body.order.quantity, 7);
        assert.strictEqual(resKhalti.body.order.price, 805);
        assert.strictEqual(capturedKhaltiPayload.amount, 80500);
        assert.ok(capturedKhaltiPayload.purchase_order_name.includes('x7'));

        // 6. Legacy order history intact
        const resHistory = await requestJson(port, 'GET', '/api/orders/my-orders', null, headers);
        assert.strictEqual(resHistory.status, 200);
        const legacy = resHistory.body.orders.find(o => o.id === 'TK-OLD001');
        assert.ok(legacy, 'Legacy order should still be returned');
        assert.strictEqual(legacy.price, 115);

        console.log('ALL ORDER QUANTITY TESTS PASSED (6/6)');
    } finally {
        https.request = origHttpsRequest;
        khaltiMockServer.close();
        server.close();
    }
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
