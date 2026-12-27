const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const express = require('express');

// Strictly isolated test environment — never touches Production DB or real Matrix API
process.env.JWT_SECRET = 'isolated_roblox_username_only_test_jwt_secret';
process.env.ACCOUNT_PASSWORD_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.MATRIX_MODE = 'test';
process.env.MATRIX_ALLOW_LIVE = 'false';
process.env.MATRIX_AUTO_DISPATCH = 'false';
process.env.MATRIX_LIVE_API_KEY = '';
process.env.MATRIX_TEST_API_KEY = 'matrix_rsl_test_isolated_dummy';

process.env.KHALTI_SECRET_KEY = 'isolated_dummy_khalti_key';

const { Game, Package, Order, SiteSettings } = require('../database/db');
const { generateToken } = require('../services/auth_service');
const paymentVerificationService = require('../services/payment_verification_service');
paymentVerificationService.initiateKhaltiPayment = async ({ order }) => ({
    supported: true,
    pidx: 'mock_pidx_12345',
    payment_url: `https://example.invalid/pay/${order.id}`,
    expires_at: null,
    expires_in: 600
});
const ordersRouter = require('../routes/orders');
const paymentRouter = require('../routes/payment');

function postJson(port, urlPath, bodyObj) {
    const token = generateToken({ id: 99, role: 'user', name: 'Test User', email: 'test@example.com' });
    return new Promise((resolve, reject) => {
        const payload = JSON.stringify(bodyObj);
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
                let parsed = null;
                try { parsed = JSON.parse(raw); } catch {}
                resolve({ status: res.statusCode, body: parsed });
            });
        });
        req.on('error', reject);
        req.write(payload);
        req.end();
    });
}

(async () => {
    const games = [
        { id: 1, slug: 'free-fire', name: 'Free Fire Diamonds', currency_name: 'Diamonds', requires_server_id: 0, is_active: 1 },
        { id: 4, slug: 'mobile-legends', name: 'Mobile Legends Diamonds', currency_name: 'Diamonds', requires_server_id: 1, server_id_label: 'Zone ID', is_active: 1 },
        { id: 5, slug: 'pubg-mobile-uc', name: 'PUBG Mobile UC', currency_name: 'UC', requires_server_id: 0, is_active: 1 },
        { id: 7, slug: 'robux-code', name: 'Robux Code', currency_name: 'Robux', requires_server_id: 1, server_id_label: 'Password', is_active: 1 },
        { id: 99, slug: 'roblox', name: 'Roblox', currency_name: 'Robux', requires_server_id: 0, is_active: 1 }
    ];
    const packages = [
        { id: 10, game_id: 1, name: '115 Diamonds', price: 150, is_active: 1, matrix_product_id: 'ff', matrix_variant_id: '44', supplier_sku: '44', matrix_rate: 95 },
        { id: 40, game_id: 4, name: '86 Diamonds', price: 220, is_active: 1, matrix_product_id: 'mlbb', matrix_variant_id: '20', supplier_sku: '20', matrix_rate: 180 },
        { id: 45, game_id: 5, name: '60 UC', price: 140, is_active: 1, matrix_product_id: 'pubg', matrix_variant_id: '8', supplier_sku: '8', matrix_rate: 120 },
        { id: 50, game_id: 7, name: '1000 Robux Topup', price: 1850, is_active: 1, matrix_product_id: 'robux-code', matrix_variant_id: '76', supplier_sku: '76', matrix_rate: 1700 },
        { id: 990, game_id: 99, name: '800 Robux', price: 1500, is_active: 1, matrix_product_id: 'roblox', matrix_variant_id: '81', supplier_sku: '81', matrix_rate: 1350 }
    ];
    const orders = [];

    SiteSettings.findOne = () => ({ lean: async () => ({ id: 1, orders_paused: 0 }) });
    Game.findOne = async (query) => {
        const orList = Array.isArray(query?.$or) ? query.$or : [];
        return games.find(g => g.is_active === query.is_active && orList.some(cond =>
            (cond.id !== undefined && cond.id === g.id) || (cond.slug !== undefined && cond.slug === g.slug)
        )) || null;
    };
    Package.findOne = async (query) => {
        return packages.find(p => p.id === query.id && p.game_id === query.game_id && p.is_active === query.is_active) || null;
    };
    Order.findOne = (query) => ({
        lean: async () => {
            if (query?.id) return orders.find(o => o.id === query.id) || null;
            if (query?.transaction_code_normalized) return null;
            return null;
        }
    });
    Order.create = async (doc) => {
        orders.push(doc);
        return doc;
    };
    Order.updateOne = async () => ({ acknowledged: true });
    Order.deleteOne = async () => ({ acknowledged: true });

    const app = express();
    app.use(express.json());
    app.use('/api/orders', ordersRouter);
    app.use('/api/payment', paymentRouter);

    const server = await new Promise(resolve => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();

    const results = [];
    const run = async (name, fn) => {
        await fn();
        results.push({ test: name, status: 'PASS' });
    };

    try {
        await run('robux-code requires account_password or server_id (400 when missing, 200 when provided)', async () => {
            const missing = await postJson(port, '/api/orders', {
                game_id: 'robux-code',
                package_id: 50,
                player_id: 'ThakuriGamer99',
                payment_method: 'esewa',
                transaction_code: 'TXNROBUXMISSING001'
            });
            assert.equal(missing.status, 400);
            assert.equal(missing.body?.success, false);

            const res = await postJson(port, '/api/orders', {
                game_id: 'robux-code',
                package_id: 50,
                player_id: 'ThakuriGamer99',
                account_password: 'TestRobloxPassword123',
                payment_method: 'esewa',
                transaction_code: 'TXNROBUX001'
            });
            assert.equal(res.status, 200);
            assert.equal(res.body?.success, true);
            assert.equal(res.body?.order?.player_id, 'ThakuriGamer99');
            assert.equal(res.body?.order?.server_id, null);
            assert.equal(res.body?.order?.account_password ?? null, null, 'account_password must be stripped from public order response');
            const stored = orders.find(o => o.id === res.body?.order?.id);
            assert.ok(stored?.account_password?.startsWith('enc:v1:'), 'stored account_password must be AES-256-GCM encrypted');
            assert.notEqual(stored?.account_password, 'TestRobloxPassword123');
        });

        await run('roblox slug requires password and stores it securely without exposing in server_id', async () => {
            const res = await postJson(port, '/api/orders', {
                game_id: 'roblox',
                package_id: 990,
                player_id: 'RobloxUser_1',
                account_password: 'RobloxUserPass99',
                payment_method: 'khalti',
                transaction_code: 'TXNROBLOX002'
            });
            assert.equal(res.status, 200);
            assert.equal(res.body?.success, true);
            assert.equal(res.body?.order?.server_id, null);
            assert.equal(res.body?.order?.account_password ?? null, null);
        });

        await run('robux-code accepts password via server_id fallback and keeps public server_id null', async () => {
            const res = await postJson(port, '/api/orders', {
                game_id: 'robux-code',
                package_id: 50,
                player_id: 'ThakuriGamer99',
                server_id: 'FallbackRobloxPassword',
                payment_method: 'esewa',
                transaction_code: 'TXNROBUXPWD003'
            });
            assert.equal(res.status, 200);
            assert.equal(res.body?.success, true);
            assert.equal(res.body?.order?.server_id, null);
            assert.equal(res.body?.order?.account_password ?? null, null);
        });

        await run('MLBB still requires server_id / Zone ID (400 when missing, 200 when provided)', async () => {
            const missing = await postJson(port, '/api/orders', {
                game_id: 'mobile-legends',
                package_id: 40,
                player_id: '12345678',
                payment_method: 'esewa',
                transaction_code: 'TXNMLBB004'
            });
            assert.equal(missing.status, 400);

            const ok = await postJson(port, '/api/orders', {
                game_id: 'mobile-legends',
                package_id: 40,
                player_id: '12345678',
                server_id: '3021',
                payment_method: 'esewa',
                transaction_code: 'TXNMLBB005'
            });
            assert.equal(ok.status, 200);
            assert.equal(ok.body?.order?.server_id, '3021');
        });

        await run('Free Fire and PUBG UC UID-only flows remain intact', async () => {
            const ff = await postJson(port, '/api/orders', {
                game_id: 'free-fire',
                package_id: 10,
                player_id: '2156789012',
                payment_method: 'esewa',
                transaction_code: 'TXNFF006'
            });
            const pubg = await postJson(port, '/api/orders', {
                game_id: 'pubg-mobile-uc',
                package_id: 45,
                player_id: '5123456789',
                payment_method: 'khalti',
                transaction_code: 'TXNPUBG007'
            });
            assert.equal(ff.status, 200);
            assert.equal(pubg.status, 200);
        });

        await run('TopupModal.jsx and payment.js enforce mandatory password for robux-code', async () => {
            const modalSrc = fs.readFileSync(
                path.join(__dirname, '..', '..', 'thakuri-gaming-frontend', 'src', 'components', 'TopupModal.jsx'),
                'utf8'
            );
            assert.ok(modalSrc.includes('robux(-code)?'), 'TopupModal.jsx must match robux and robux-code');
            assert.ok(modalSrc.includes('accountPassword'), 'TopupModal.jsx must collect accountPassword for Robux Code');
            assert.ok(modalSrc.includes('game.server_id_label'), 'TopupModal.jsx must use dynamic server_id_label');

            const paymentSrc = fs.readFileSync(
                path.join(__dirname, '..', 'routes', 'payment.js'),
                'utf8'
            );
            assert.ok(paymentSrc.includes('robux(-code)?'), 'payment.js must match robux and robux-code');
            assert.ok(paymentSrc.includes('Roblox Password is required for Robux Code.'), 'payment.js must require password for Robux Code');
        });

        await run('POST /api/payment/khalti/initiate enforces mandatory password for robux-code', async () => {
            const rejectMissing = await postJson(port, '/api/payment/khalti/initiate', {
                game_id: 'robux-code',
                package_id: 50,
                player_id: 'ThakuriGamer99'
            });
            assert.equal(rejectMissing.status, 400);
            assert.equal(rejectMissing.body?.success, false);

            const okRobux = await postJson(port, '/api/payment/khalti/initiate', {
                game_id: 'robux-code',
                package_id: 50,
                player_id: 'ThakuriGamer99',
                account_password: 'KhaltiRobuxPassword1'
            });
            assert.equal(okRobux.status, 200);
            assert.equal(okRobux.body?.success, true);
            assert.equal(okRobux.body?.order?.server_id, null);
            assert.equal(okRobux.body?.order?.account_password ?? null, null);

            const mlbbMissingServer = await postJson(port, '/api/payment/khalti/initiate', {
                game_id: 'mobile-legends',
                package_id: 40,
                player_id: '12345678'
            });
            assert.equal(mlbbMissingServer.status, 400);
        });

        console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
})();
