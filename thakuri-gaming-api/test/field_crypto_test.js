'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

// Strictly isolated test environment — never touches Production/Preview DB or real Matrix API
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'isolated_field_crypto_test_jwt_secret_32bytes';
const TEST_KEY_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const WRONG_KEY_HEX = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
process.env.ACCOUNT_PASSWORD_ENCRYPTION_KEY = TEST_KEY_HEX;
process.env.MATRIX_MODE = 'test';
process.env.MATRIX_ALLOW_LIVE = 'false';
process.env.MATRIX_AUTO_DISPATCH = 'false';
process.env.MATRIX_LIVE_API_KEY = '';
process.env.MATRIX_TEST_API_KEY = 'matrix_rsl_test_isolated_dummy';
process.env.KHALTI_SECRET_KEY = 'isolated_dummy_khalti_key';

const {
    PREFIX,
    isEncryptedSecret,
    encryptSecret,
    decryptSecret
} = require('../utils/fieldCrypto');
const { summarizeOrders, runMigration } = require('../scripts/migrate_encrypt_account_passwords');
const {
    Game,
    Package,
    Order,
    SiteSettings,
    PasswordAccessRequest,
    PasswordAccessAudit
} = require('../database/db');
const { generateToken } = require('../services/auth_service');
const paymentVerificationService = require('../services/payment_verification_service');
paymentVerificationService.initiateKhaltiPayment = async ({ order }) => ({
    supported: true,
    pidx: 'mock_pidx_crypto_1',
    payment_url: `https://example.invalid/pay/${order.id}`,
    expires_at: null,
    expires_in: 600
});
const supplierService = require('../services/supplier_service');
const ordersRouter = require('../routes/orders');
const paymentRouter = require('../routes/payment');
const adminRouter = require('../routes/admin');

function reqJson(port, method, urlPath, bodyObj = null, headers = {}) {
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
            let data = '';
            res.on('data', c => { data += c; });
            res.on('end', () => {
                let parsed = null;
                try { parsed = JSON.parse(data); } catch {}
                resolve({ status: res.statusCode, body: parsed, raw: data });
            });
        });
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

(async () => {
    const results = [];
    async function run(name, fn) {
        await fn();
        results.push({ test: name, status: 'PASS' });
    }

    // 1. Unit tests for fieldCrypto
    await run('AES-256-GCM encrypt/decrypt round-trip with unique random IVs', async () => {
        const secret = 'R0bl0x!Pass@#2026_नेपाल';
        const enc1 = encryptSecret(secret);
        const enc2 = encryptSecret(secret);
        assert.ok(isEncryptedSecret(enc1));
        assert.ok(enc1.startsWith(PREFIX));
        assert.notEqual(enc1, enc2, 'Each encryption must use a fresh random IV');
        assert.notEqual(enc1.includes(secret), true, 'Ciphertext must not contain plaintext');
        assert.equal(decryptSecret(enc1), secret);
        assert.equal(decryptSecret(enc2), secret);
        assert.equal(encryptSecret(enc1), enc1, 'encryptSecret must be idempotent for enc:v1: values');
        assert.equal(encryptSecret(null), null);
        assert.equal(decryptSecret(null), null);
    });

    await run('Missing or invalid ACCOUNT_PASSWORD_ENCRYPTION_KEY fails closed', async () => {
        const enc = encryptSecret('Secret123');
        const saved = process.env.ACCOUNT_PASSWORD_ENCRYPTION_KEY;
        try {
            delete process.env.ACCOUNT_PASSWORD_ENCRYPTION_KEY;
            assert.throws(() => encryptSecret('Secret123'), /ACCOUNT_PASSWORD_ENCRYPTION_KEY/);
            assert.throws(() => decryptSecret(enc), /ACCOUNT_PASSWORD_ENCRYPTION_KEY/);

            process.env.ACCOUNT_PASSWORD_ENCRYPTION_KEY = 'too_short';
            assert.throws(() => encryptSecret('Secret123'), /32 bytes/);
            assert.throws(() => decryptSecret(enc), /32 bytes/);
        } finally {
            process.env.ACCOUNT_PASSWORD_ENCRYPTION_KEY = saved;
        }
    });

    await run('Wrong key fails closed (throws)', async () => {
        const enc = encryptSecret('SecretForKeyA');
        const saved = process.env.ACCOUNT_PASSWORD_ENCRYPTION_KEY;
        try {
            process.env.ACCOUNT_PASSWORD_ENCRYPTION_KEY = WRONG_KEY_HEX;
            assert.throws(() => decryptSecret(enc));
        } finally {
            process.env.ACCOUNT_PASSWORD_ENCRYPTION_KEY = saved;
        }
    });

    await run('Tampered auth tag, tampered ciphertext, and malformed payload fail closed', async () => {
        const enc = encryptSecret('TamperTestPass');
        const parts = enc.slice(PREFIX.length).split(':');
        // Flip a character in tag
        const badTag = (parts[1][0] === 'A' ? 'B' : 'A') + parts[1].slice(1);
        assert.throws(() => decryptSecret(`${PREFIX}${parts[0]}:${badTag}:${parts[2]}`));

        // Flip a character in ciphertext
        const badCt = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
        assert.throws(() => decryptSecret(`${PREFIX}${parts[0]}:${parts[1]}:${badCt}`));

        // Malformed payload
        assert.throws(() => decryptSecret(`${PREFIX}onlyonepart`));
    });

    await run('Legacy plaintext orders remain backward-compatible', async () => {
        assert.equal(isEncryptedSecret('LegacyPlaintextPass!'), false);
        assert.equal(decryptSecret('LegacyPlaintextPass!'), 'LegacyPlaintextPass!');
    });

    await run('Migration summarizeOrders & offline dry-run safety checks', async () => {
        const summary = summarizeOrders([
            { id: 'TK-1', account_password: null },
            { id: 'TK-2', account_password: encryptSecret('AlreadyEnc') },
            { id: 'TK-3', account_password: 'LegacyPlaintextValue' }
        ]);
        assert.equal(summary.totalOrders, 3);
        assert.equal(summary.withoutPassword, 1);
        assert.equal(summary.alreadyEncrypted, 1);
        assert.equal(summary.needsEncryption, 1);
        assert.deepEqual(summary.targetOrderIds, ['TK-3']);

        const dryRes = await runMigration(['--dry-run', '--offline']);
        assert.equal(dryRes.success, true);
        assert.equal(dryRes.writes_performed, 0);
        await assert.rejects(() => runMigration(['--apply', '--offline']), /SAFETY ABORT/);
    });

    // 2. End-to-end API + Supplier Payload + Admin Reveal + Non-Exposure test
    const storedOrders = new Map();
    const robuxGame = {
        id: 7,
        slug: 'robux-code',
        name: 'Robux Code',
        currency_name: 'Robux',
        requires_server_id: 1,
        server_id_label: 'Password',
        is_active: 1
    };
    const robuxPkg = {
        id: 50,
        game_id: 7,
        name: '1000 Robux Topup',
        price: 1850,
        is_active: 1,
        matrix_product_id: 'robux-code',
        matrix_variant_id: '76',
        supplier_sku: '76',
        matrix_player_fields: ['Enter your username', 'Password'],
        matrix_rate: 1700
    };

    const orig = {
        SiteSettingsFindOne: SiteSettings.findOne,
        GameFindOne: Game.findOne,
        PackageFindOne: Package.findOne,
        OrderFindOne: Order.findOne,
        OrderFind: Order.find,
        OrderCreate: Order.create,
        OrderUpdateOne: Order.updateOne,
        ReqFindOne: PasswordAccessRequest.findOne,
        AuditCreate: PasswordAccessAudit.create
    };

    SiteSettings.findOne = () => ({ lean: async () => ({ orders_paused: false }) });
    Game.findOne = async () => robuxGame;
    Package.findOne = async () => robuxPkg;
    Order.create = async (doc) => {
        const copy = { ...doc, created_at: new Date(), updated_at: new Date() };
        storedOrders.set(copy.id, copy);
        return copy;
    };
    Order.updateOne = async (q, u) => {
        const cur = storedOrders.get(q.id);
        if (cur && u?.$set) storedOrders.set(q.id, { ...cur, ...u.$set });
        return { modifiedCount: cur ? 1 : 0 };
    };
    Order.findOne = (q) => {
        let includePw = false;
        const exec = async () => {
            let found = null;
            if (q.id) found = storedOrders.get(q.id) || null;
            else if (q.$or) {
                for (const o of storedOrders.values()) {
                    if (q.$or.some(c => c.id === o.id)) { found = o; break; }
                }
            }
            if (!found) return null;
            const copy = { ...found };
            if (!includePw) delete copy.account_password;
            return copy;
        };
        const qObj = {
            select(spec) {
                if (typeof spec === 'string' && spec.includes('+account_password')) includePw = true;
                return qObj;
            },
            lean: exec,
            then(onF, onR) { return exec().then(onF, onR); }
        };
        return qObj;
    };
    Order.find = (q) => {
        let includePw = false;
        const exec = async () => {
            const list = [...storedOrders.values()]
                .filter(o => !q?.user_id || o.user_id === q.user_id)
                .map(o => {
                    const copy = { ...o };
                    if (!includePw) delete copy.account_password;
                    return copy;
                });
            return list;
        };
        const qObj = {
            select(spec) {
                if (typeof spec === 'string' && spec.includes('+account_password')) includePw = true;
                return qObj;
            },
            sort() { return qObj; },
            lean: exec,
            then(onF, onR) { return exec().then(onF, onR); }
        };
        return qObj;
    };
    PasswordAccessRequest.findOne = () => ({ lean: async () => null });
    PasswordAccessAudit.create = async (d) => d;

    const app = express();
    app.use(express.json());
    app.use('/api/orders', ordersRouter);
    app.use('/api/payment', paymentRouter);
    app.use('/api/admin', adminRouter);

    const server = app.listen(0, '127.0.0.1');
    await new Promise(r => server.once('listening', r));
    const port = server.address().port;

    const userToken = generateToken({ id: 501, name: 'Test User', email: 'test@example.com', role: 'user' });
    const adminToken = generateToken({ id: 0, name: 'Admin', role: 'admin', auth_type: 'pin' });
    const ownerToken = generateToken({ id: 0, name: 'Owner', role: 'admin', auth_type: 'owner_pin', is_owner: true });

    try {
        await run('POST /api/orders & Khalti encrypt account_password in DB and strip from API/track/my-orders', async () => {
            const res = await reqJson(port, 'POST', '/api/orders', {
                game_id: 'robux-code',
                package_id: 50,
                player_id: 'RobloxCryptoUser',
                account_password: 'MySuperSecretRobuxPassword!',
                payment_method: 'esewa',
                transaction_code: 'TXNCRYPTO001'
            }, { Authorization: `Bearer ${userToken}` });

            assert.equal(res.status, 200);
            const orderId = res.body.order.id;
            assert.equal(res.raw.includes('MySuperSecretRobuxPassword!'), false, 'Plaintext password must never appear in order create response');
            assert.equal(res.raw.includes('enc:v1:'), false, 'Ciphertext must never appear in public order create response');

            const dbOrder = storedOrders.get(orderId);
            assert.ok(isEncryptedSecret(dbOrder.account_password), 'DB must store AES-256-GCM enc:v1: ciphertext');
            assert.notEqual(dbOrder.account_password, 'MySuperSecretRobuxPassword!');

            // Khalti initiate
            const kRes = await reqJson(port, 'POST', '/api/payment/khalti/initiate', {
                game_id: 'robux-code',
                package_id: 50,
                player_id: 'RobloxCryptoUser',
                account_password: 'KhaltiSecretPassword!'
            }, { Authorization: `Bearer ${userToken}` });
            assert.equal(kRes.status, 200);
            assert.equal(kRes.raw.includes('KhaltiSecretPassword!'), false);
            assert.ok(isEncryptedSecret(storedOrders.get(kRes.body.order.id).account_password));

            // Customer track & my-orders must never expose password
            const trackRes = await reqJson(port, 'GET', `/api/orders/track/${orderId}`, null, { Authorization: `Bearer ${userToken}` });
            assert.equal(trackRes.status, 200);
            assert.equal(trackRes.raw.includes('MySuperSecretRobuxPassword!'), false);
            assert.equal(trackRes.raw.includes('enc:v1:'), false);

            const myRes = await reqJson(port, 'GET', '/api/orders/my-orders', null, { Authorization: `Bearer ${userToken}` });
            assert.equal(myRes.status, 200);
            assert.equal(myRes.raw.includes('MySuperSecretRobuxPassword!'), false);
            assert.equal(myRes.raw.includes('enc:v1:'), false);
        });

        await run('Admin list masks password; reveal requires Owner/approval and decrypts only after auth', async () => {
            const listRes = await reqJson(port, 'GET', '/api/admin/orders', null, { Authorization: `Bearer ${adminToken}` });
            assert.equal(listRes.status, 200);
            assert.equal(listRes.raw.includes('MySuperSecretRobuxPassword!'), false);
            assert.equal(listRes.raw.includes('enc:v1:'), false);
            const first = listRes.body.orders[0];
            assert.equal(first.has_account_password, true);
            assert.equal(first.account_password_masked, '••••••••••••');

            // Unauthorized admin without Owner approval -> 403
            const denied = await reqJson(port, 'POST', `/api/admin/orders/${first.id}/password-access/reveal`, { mode: 'view' }, { Authorization: `Bearer ${adminToken}` });
            assert.equal(denied.status, 403);
            assert.equal(denied.raw.includes('MySuperSecretRobuxPassword!'), false);

            // Authorized Owner -> 200 with decrypted password
            const allowed = await reqJson(port, 'POST', `/api/admin/orders/${first.id}/password-access/reveal`, { mode: 'view' }, { Authorization: `Bearer ${ownerToken}` });
            assert.equal(allowed.status, 200);
            assert.ok(['MySuperSecretRobuxPassword!', 'KhaltiSecretPassword!'].includes(allowed.body.account_password));
        });

        await run('Supplier _buildOrderPayload decrypts enc:v1: and supports legacy plaintext', async () => {
            const encOrder = [...storedOrders.values()].find(o => o.player_id === 'RobloxCryptoUser');
            const payload = supplierService._buildOrderPayload(encOrder, robuxPkg);
            assert.equal(payload.player_data['Enter your username'], 'RobloxCryptoUser');
            assert.ok(['MySuperSecretRobuxPassword!', 'KhaltiSecretPassword!'].includes(payload.player_data.Password));

            const legacyPayload = supplierService._buildOrderPayload({
                id: 'TK-LEGACY',
                player_id: 'LegacyRobloxUser',
                server_id: null,
                account_password: 'LegacyPlainPassword99'
            }, robuxPkg);
            assert.equal(legacyPayload.player_data['Enter your username'], 'LegacyRobloxUser');
            assert.equal(legacyPayload.player_data.Password, 'LegacyPlainPassword99');
        });
    } finally {
        server.close();
        SiteSettings.findOne = orig.SiteSettingsFindOne;
        Game.findOne = orig.GameFindOne;
        Package.findOne = orig.PackageFindOne;
        Order.findOne = orig.OrderFindOne;
        Order.find = orig.OrderFind;
        Order.create = orig.OrderCreate;
        Order.updateOne = orig.OrderUpdateOne;
        PasswordAccessRequest.findOne = orig.ReqFindOne;
        PasswordAccessAudit.create = orig.AuditCreate;
    }

    console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
})().catch(err => {
    console.error('FIELD_CRYPTO_TEST_FAIL:', err);
    process.exit(1);
});
