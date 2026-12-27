const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'isolated_guest_auth_guard_test_jwt_secret_32b';
process.env.MATRIX_MODE = 'test';
process.env.MATRIX_ALLOW_LIVE = 'false';
process.env.MATRIX_AUTO_DISPATCH = 'false';
process.env.KHALTI_SECRET_KEY = 'isolated_dummy_khalti_key';

const { Game, Package, Order, SiteSettings, PaymentAccount } = require('../database/db');
const { generateToken } = require('../services/auth_service');
const paymentVerificationService = require('../services/payment_verification_service');
paymentVerificationService.initiateKhaltiPayment = async ({ order }) => ({
    supported: true,
    pidx: 'isolated-dummy-pidx',
    payment_url: `https://example.invalid/pay/${order.id}`,
    expires_at: null,
    expires_in: 600
});

const gamesRouter = require('../routes/games');
const ordersRouter = require('../routes/orders');
const paymentRouter = require('../routes/payment');

function requestJson(port, method, urlPath, headers = {}, bodyObj = null) {
    return new Promise((resolve, reject) => {
        const payload = bodyObj ? JSON.stringify(bodyObj) : null;
        const req = http.request({
            hostname: '127.0.0.1',
            port,
            path: urlPath,
            method,
            headers: {
                ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
                ...headers
            }
        }, res => {
            let raw = '';
            res.on('data', c => raw += c);
            res.on('end', () => {
                let parsed = null;
                try { parsed = JSON.parse(raw); } catch {}
                resolve({ status: res.statusCode, body: parsed });
            });
        });
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

(async () => {
    const games = [
        { id: 1, name: 'Free Fire', slug: 'free-fire', currency_name: 'Diamonds', requires_server_id: 0, is_active: 1 }
    ];
    const packages = [
        { id: 21, game_id: 1, name: 'WEEKLY MEMBERSHIP', price: 215, is_active: 1, matrix_product_id: 'free-fire-membership', matrix_variant_id: '35', supplier_sku: '35', matrix_rate: 195 }
    ];
    const createdOrders = new Map();

    const makeChain = (val) => ({
        sort() { return this; },
        lean: async () => val
    });
    Game.find = () => makeChain(games);
    Game.findOne = () => Object.assign(Promise.resolve(games[0]), makeChain(games[0]));
    Package.find = () => makeChain(packages);
    Package.findOne = () => Object.assign(Promise.resolve(packages[0]), makeChain(packages[0]));
    SiteSettings.findOne = () => makeChain({ id: 1, orders_paused: 0 });
    PaymentAccount.find = () => makeChain([{ id: 'esewa', title: 'eSewa Personal QR', is_active: 1 }]);
    Order.findOne = (q = {}) => {
        if (q.id && createdOrders.has(q.id)) return makeChain(createdOrders.get(q.id));
        return makeChain(null);
    };
    Order.create = async (doc) => {
        const saved = { ...doc };
        createdOrders.set(saved.id, saved);
        return saved;
    };
    Order.updateOne = async () => ({ modifiedCount: 1 });
    Order.deleteOne = async () => ({ deletedCount: 1 });

    const app = express();
    app.use(express.json());
    app.use('/api/games', gamesRouter);
    app.use('/api/orders', ordersRouter);
    app.use('/api/payment', paymentRouter);

    const server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    const results = [];
    const run = async (name, fn) => {
        await fn();
        results.push({ test: name, status: 'PASS' });
    };

    try {
        // 1. Guests CAN browse active games, packages, and prices
        await run('Guest can browse GET /api/games and see packages/prices', async () => {
            const res = await requestJson(port, 'GET', '/api/games');
            assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
            assert.equal(res.body.success, true);
            assert.equal(res.body.games[0].packages[0].price, 215);
        });

        // 2. Guests CANNOT submit an order (POST /api/orders -> 401)
        await run('Guest POST /api/orders blocked with 401', async () => {
            const res = await requestJson(port, 'POST', '/api/orders', {}, {
                game_id: 1,
                package_id: 21,
                player_id: '9661107397',
                payment_method: 'esewa',
                transaction_code: 'ESW12345'
            });
            assert.equal(res.status, 401);
            assert.equal(res.body.success, false);
        });

        // 3. Guests CANNOT access protected order endpoints (401)
        await run('Guest GET /api/orders/my-orders and GET /api/orders/track blocked with 401', async () => {
            const r1 = await requestJson(port, 'GET', '/api/orders/my-orders');
            const r2 = await requestJson(port, 'GET', '/api/orders/track');
            assert.equal(r1.status, 401);
            assert.equal(r2.status, 401);
        });

        // 4. Guests CANNOT initiate or verify payment (401)
        await run('Guest POST /api/payment/verify, /khalti/initiate, /khalti/verify blocked with 401', async () => {
            const r1 = await requestJson(port, 'POST', '/api/payment/verify', {}, { method: 'esewa', transaction_code: 'ESW1' });
            const r2 = await requestJson(port, 'POST', '/api/payment/khalti/initiate', {}, { game_id: 1, package_id: 21, player_id: '9661107397' });
            const r3 = await requestJson(port, 'POST', '/api/payment/khalti/verify', {}, { order_id: 'TK-111111', pidx: 'pidx1' });
            assert.equal(r1.status, 401);
            assert.equal(r2.status, 401);
            assert.equal(r3.status, 401);
        });

        // 5. Authenticated customer CAN submit an order and it binds to req.user.id
        await run('Authenticated customer POST /api/orders succeeds and attaches user_id', async () => {
            const userToken = generateToken({ id: 77, role: 'user', name: 'Registered Gamer', email: 'gamer@example.com' });
            const res = await requestJson(port, 'POST', '/api/orders', { Authorization: `Bearer ${userToken}` }, {
                game_id: 1,
                package_id: 21,
                player_id: '9661107397',
                payment_method: 'esewa',
                transaction_code: 'ESW99988'
            });
            assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
            assert.equal(res.body.success, true);
            assert.equal(res.body.order.user_id, 77);
            assert.equal(res.body.order.status, 'pending');
        });

        console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
    } finally {
        server.close();
    }
})().catch((err) => {
    console.error('TEST_FAIL:', err);
    process.exit(1);
});
