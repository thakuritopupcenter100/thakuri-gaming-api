'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const express = require('express');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'isolated_available_packages_guard_test_secret_32b';
process.env.ACCOUNT_PASSWORD_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.MATRIX_MODE = 'test';
process.env.MATRIX_ALLOW_LIVE = 'false';
process.env.MATRIX_AUTO_DISPATCH = 'false';
process.env.KHALTI_SECRET_KEY = 'isolated_dummy_khalti_key';

const { Game, Package, Order, SiteSettings } = require('../database/db');
const { validateAndBuildDocs } = require('../scripts/sync_matrix_catalog');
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
const adminRouter = require('../routes/admin');

function requestJson(port, method, urlPath, headers = {}, body = null) {
    return new Promise((resolve, reject) => {
        const payload = body ? JSON.stringify(body) : null;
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
    const catalogPath = 'c:\\Users\\user\\Desktop\\thakuri top-up\\backups\\pre-sync-guard-2026-12-26_051250\\matrix_full_merged.json';
    const raw = JSON.parse(fs.readFileSync(catalogPath, 'utf8').replace(/^\uFEFF/, ''));
    const { gameDocs, pkgDocs } = validateAndBuildDocs(raw);

    const makeQuery = (arr, single = false) => {
        const q = {
            select() { return q; },
            sort() { return q; },
            lean() { return q; },
            exec() { return single ? (arr[0] || null) : arr; },
            then(res, rej) { try { res(q.exec()); } catch (e) { rej(e); } }
        };
        return q;
    };

    SiteSettings.findOne = () => ({ lean: async () => ({ id: 1, orders_paused: 0 }) });
    Game.find = () => makeQuery(gameDocs);
    Game.findOne = (query) => {
        const found = gameDocs.find(g => {
            if (query.is_active !== undefined && g.is_active !== query.is_active) return false;
            if (query.$or) {
                return query.$or.some(c => (c.id !== undefined && g.id === c.id) || (c.slug !== undefined && g.slug === c.slug));
            }
            if (query.slug !== undefined) return g.slug === query.slug;
            return true;
        });
        return makeQuery(found ? [found] : [], true);
    };
    Package.find = (query = {}) => {
        const matched = pkgDocs.filter(p => {
            if (query.game_id?.$in && !query.game_id.$in.includes(p.game_id)) return false;
            if (typeof query.game_id === 'number' && p.game_id !== query.game_id) return false;
            if (query.is_active !== undefined && p.is_active !== query.is_active) return false;
            return true;
        });
        return makeQuery(matched);
    };
    Package.findOne = async (query) => pkgDocs.find(p =>
        (query.id === undefined || p.id === query.id) &&
        (query.game_id === undefined || p.game_id === query.game_id) &&
        (query.is_active === undefined || p.is_active === query.is_active)
    ) || null;

    const orders = new Map();
    Order.findOne = (q) => ({ lean: async () => (q?.id ? orders.get(q.id) || null : null) });
    Order.create = async (d) => { orders.set(d.id, d); return { ...d, toObject: () => d }; };
    Order.updateOne = async () => ({ modifiedCount: 1 });
    Order.deleteOne = async (q) => { orders.delete(q.id); return { deletedCount: 1 }; };

    const app = express();
    app.set('trust proxy', true);
    app.use(express.json());
    app.use('/api/games', gamesRouter);
    app.use('/api/orders', ordersRouter);
    app.use('/api/payment', paymentRouter);
    app.use('/api/admin', adminRouter);

    const server = await new Promise(resolve => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = server.address().port;

    try {
        // 1. Public GET /api/games returns 17 games (15 AVAILABLE, 2 NOT AVAILABLE) & 66 packages (46 AVAILABLE, 20 NOT AVAILABLE)
        const gamesRes = await requestJson(port, 'GET', '/api/games');
        assert.equal(gamesRes.status, 200);
        assert.equal(gamesRes.body.games.length, 17);

        const availGames = gamesRes.body.games.filter(g => g.is_available === true);
        const unavailGames = gamesRes.body.games.filter(g => g.is_available === false);
        assert.equal(availGames.length, 15);
        assert.equal(unavailGames.length, 2);
        assert.deepEqual(unavailGames.map(g => g.slug).sort(), ['mobile-legends-diamonds', 'pubg-mobile-uc']);

        const allPkgs = gamesRes.body.games.flatMap(g => g.packages);
        assert.equal(allPkgs.length, 66);
        assert.equal(allPkgs.filter(p => p.is_available === true).length, 46);
        assert.equal(allPkgs.filter(p => p.is_available === false).length, 20);
        for (const p of allPkgs) {
            assert.equal('matrix_rate' in p, false);
            assert.equal('matrix_variant_id' in p, false);
            assert.equal('supplier_sku' in p, false);
        }

        // 2. All 20 blocked packages (MLBB 14 + PUBG 6) are rejected by POST /api/orders AND POST /api/payment/khalti/initiate
        const userToken = generateToken({ id: 99, name: 'Test User', role: 'user', email: 'test@example.com' });
        const blockedPkgs = pkgDocs.filter(p => p.game_id === 4 || p.game_id === 5);
        assert.equal(blockedPkgs.length, 20);
        for (const p of blockedPkgs) {
            const oRes = await requestJson(port, 'POST', '/api/orders', { Authorization: `Bearer ${userToken}`, 'X-Forwarded-For': `10.10.0.${p.id}` }, {
                game_id: p.game_id,
                package_id: p.id,
                player_id: '12345678',
                server_id: '1234',
                payment_method: 'esewa',
                transaction_code: `TXNBLK${p.id}`
            });
            assert.equal(oRes.status, 400, `Expected 400 for blocked pkg ${p.id}`);
            assert.equal(oRes.body.unavailable, true);
            assert.equal(oRes.body.error, 'Currently unavailable for top-up.');

            const kRes = await requestJson(port, 'POST', '/api/payment/khalti/initiate', { Authorization: `Bearer ${userToken}` }, {
                game_id: p.game_id,
                package_id: p.id,
                player_id: '12345678',
                server_id: '1234'
            });
            assert.equal(kRes.status, 400, `Expected Khalti 400 for blocked pkg ${p.id}`);
            assert.equal(kRes.body.unavailable, true);
        }

        // 3. All 46 available packages pass POST /api/orders validation
        const availPkgs = pkgDocs.filter(p => p.game_id !== 4 && p.game_id !== 5);
        assert.equal(availPkgs.length, 46);
        for (const p of availPkgs) {
            const game = gameDocs.find(g => g.id === p.game_id);
            const oRes = await requestJson(port, 'POST', '/api/orders', { Authorization: `Bearer ${userToken}`, 'X-Forwarded-For': `10.20.0.${p.id}` }, {
                game_id: p.game_id,
                package_id: p.id,
                player_id: 'ThakuriTester1',
                ...(game.requires_server_id ? { server_id: 'zone1' } : {}),
                payment_method: 'esewa',
                transaction_code: `TXNOK${p.id}99`
            });
            assert.equal(oRes.status, 200, `Expected 200 for available pkg ${p.id} (${p.name}): ${oRes.body?.error}`);
            assert.equal(oRes.body.success, true);
        }

        // 4. Admin GET /api/admin/games shows AVAILABLE (46) and MISSING RATE (20)
        const adminToken = generateToken({ id: 0, name: 'Admin', role: 'admin' });
        const admRes = await requestJson(port, 'GET', '/api/admin/games', { Authorization: `Bearer ${adminToken}` });
        assert.equal(admRes.status, 200);
        const admPkgs = admRes.body.games.flatMap(g => g.packages);
        assert.equal(admPkgs.filter(p => p.availability_status === 'AVAILABLE').length, 46);
        assert.equal(admPkgs.filter(p => p.availability_status === 'MISSING RATE').length, 20);

        console.log('ALL AVAILABLE/BLOCKED PACKAGES TESTS PASSED (15 games/46 available, 2 games/20 blocked)');
    } finally {
        server.close();
    }
})();
