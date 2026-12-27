const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

// Strict isolation: never connect to DB, never call real payment gateway
process.env.JWT_SECRET = process.env.JWT_SECRET || 'isolated_test_jwt_secret_at_least_32_characters_long';
process.env.KHALTI_SECRET_KEY = 'isolated_dummy_khalti_key';

const { Game, Package, Order, SiteSettings } = require('../database/db');
const { generateToken } = require('../services/auth_service');
const paymentVerificationService = require('../services/payment_verification_service');
paymentVerificationService.initiateKhaltiPayment = async ({ order }) => ({
    supported: true,
    pidx: 'isolated-dummy-pidx',
    payment_url: `https://example.invalid/pay/${order.id}`,
    expires_at: null,
    expires_in: 600
});
const ordersRouter = require('../routes/orders');
const paymentRouter = require('../routes/payment');

const MOCK_GAMES = [
    { id: 1, name: 'Free Fire Diamonds', slug: 'free-fire-diamonds', currency_name: 'Diamonds', requires_server_id: 0, is_active: 1 },
    { id: 5, name: 'PUBG Mobile UC', slug: 'pubg-mobile-uc', currency_name: 'UC', requires_server_id: 0, is_active: 0 }
];
const MOCK_PACKAGES = [
    { id: 2, game_id: 1, name: '115 Diamonds', price: 110, is_active: 1, matrix_product_id: 'free-fire-diamonds', matrix_variant_id: '44', supplier_sku: '44', matrix_rate: 95 },
    { id: 99, game_id: 1, name: 'Hidden FF Pack', price: 99, is_active: 0 },
    { id: 39, game_id: 5, name: '660 uc', price: 1780, is_active: 0 }
];

function matchDoc(doc, query) {
    if (query.is_active !== undefined && doc.is_active !== query.is_active) return false;
    if (query.id !== undefined && doc.id !== query.id) return false;
    if (query.game_id !== undefined && doc.game_id !== query.game_id) return false;
    if (query.$or) {
        return query.$or.some(clause =>
            (clause.id !== undefined && doc.id === clause.id) ||
            (clause.slug !== undefined && doc.slug === clause.slug)
        );
    }
    return true;
}

function postJson(port, urlPath, body) {
    const token = generateToken({ id: 99, role: 'user', name: 'Test User', email: 'test@example.com' });
    return new Promise((resolve, reject) => {
        const payload = JSON.stringify(body);
        const req = http.request({
            hostname: '127.0.0.1',
            port,
            path: urlPath,
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload)
            }
        }, res => {
            let raw = '';
            res.on('data', c => raw += c);
            res.on('end', () => {
                resolve({ status: res.statusCode, body: JSON.parse(raw) });
            });
        });
        req.on('error', reject);
        req.write(payload);
        req.end();
    });
}

(async () => {
    SiteSettings.findOne = () => ({ lean: async () => ({ id: 1, orders_paused: 0 }) });
    Game.findOne = async (q) => MOCK_GAMES.find(g => matchDoc(g, q)) || null;
    Package.findOne = async (q) => MOCK_PACKAGES.find(p => matchDoc(p, q)) || null;
    const createdOrders = new Map();
    Order.findOne = (q) => ({ lean: async () => (q && q.id && createdOrders.get(q.id)) || null });
    Order.create = async (data) => {
        createdOrders.set(data.id, data);
        return { ...data, toObject: () => data };
    };
    Order.updateOne = async (q, u) => {
        const cur = createdOrders.get(q.id);
        if (cur && u.$set) createdOrders.set(q.id, { ...cur, ...u.$set });
        return { modifiedCount: cur ? 1 : 0 };
    };
    Order.deleteOne = async (q) => {
        createdOrders.delete(q.id);
        return { deletedCount: 1 };
    };

    const app = express();
    app.use(express.json());
    app.use('/api/orders', ordersRouter);
    app.use('/api/payment', paymentRouter);

    const server = app.listen(0, '127.0.0.1');
    await new Promise(res => server.once('listening', res));
    const port = server.address().port;

    const results = [];
    async function run(name, fn) {
        await fn();
        results.push({ test: name, status: 'PASS' });
    }

    try {
        // 1. POST /api/orders rejects inactive game (PUBG id: 5)
        await run('POST /api/orders rejects inactive game', async () => {
            const res = await postJson(port, '/api/orders', {
                game_id: 5, package_id: 39, player_id: '123456', payment_method: 'esewa', transaction_code: 'TXN1001'
            });
            assert.equal(res.status, 404);
            assert.equal(res.body.success, false);
            assert.match(res.body.error, /not available/i);
        });

        // 2. POST /api/orders rejects inactive package under active game
        await run('POST /api/orders rejects inactive package', async () => {
            const res = await postJson(port, '/api/orders', {
                game_id: 1, package_id: 99, player_id: '123456', payment_method: 'esewa', transaction_code: 'TXN1002'
            });
            assert.equal(res.status, 404);
            assert.equal(res.body.success, false);
            assert.match(res.body.error, /not available/i);
        });

        // 3. POST /api/orders accepts active game + active package
        await run('POST /api/orders accepts active game & package', async () => {
            const res = await postJson(port, '/api/orders', {
                game_id: 1, package_id: 2, player_id: '123456', payment_method: 'esewa', transaction_code: 'TXN1003'
            });
            assert.equal(res.status, 200);
            assert.equal(res.body.success, true);
            assert.equal(res.body.order.package_id, 2);
        });

        // 4. POST /api/payment/khalti/initiate rejects inactive game
        await run('POST /api/payment/khalti/initiate rejects inactive game', async () => {
            const res = await postJson(port, '/api/payment/khalti/initiate', {
                game_id: 5, package_id: 39, player_id: '123456'
            });
            assert.equal(res.status, 404);
            assert.equal(res.body.success, false);
            assert.match(res.body.error, /not available/i);
        });

        // 5. POST /api/payment/khalti/initiate rejects inactive package under active game
        await run('POST /api/payment/khalti/initiate rejects inactive package', async () => {
            const res = await postJson(port, '/api/payment/khalti/initiate', {
                game_id: 1, package_id: 99, player_id: '123456'
            });
            assert.equal(res.status, 404);
            assert.equal(res.body.success, false);
            assert.match(res.body.error, /not available/i);
        });

        // 6. POST /api/payment/khalti/initiate accepts active game & package (mocked Khalti session, zero external call)
        await run('POST /api/payment/khalti/initiate accepts active game & package', async () => {
            const res = await postJson(port, '/api/payment/khalti/initiate', {
                game_id: 1, package_id: 2, player_id: '123456'
            });
            assert.equal(res.status, 200);
            assert.equal(res.body.success, true);
            assert.equal(res.body.order.package_id, 2);
        });

        console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
    } finally {
        server.close();
    }
})().catch(err => {
    console.error('TEST_FAIL:', err);
    process.exit(1);
});
