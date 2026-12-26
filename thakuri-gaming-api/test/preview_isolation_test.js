const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');

// Ephemeral dummy secret (never a real credential)
const SHARED_DUMMY_SECRET = crypto.randomBytes(32).toString('hex');
const DUMMY_TEST_KEY = 'matrix_rsl_test_isolated_preview_dummy_key';
const DUMMY_LIVE_KEY = 'matrix_rsl_live_isolated_preview_dummy_key';

const authServicePath = path.resolve(__dirname, '../services/auth_service.js');
const supplierServicePath = path.resolve(__dirname, '../services/supplier_service.js');

function clearModule(modPath) {
    delete require.cache[require.resolve(modPath)];
}

function loadAuth(envOverrides = {}) {
    const saved = {
        VERCEL_ENV: process.env.VERCEL_ENV,
        NODE_ENV: process.env.NODE_ENV,
        JWT_SECRET: process.env.JWT_SECRET,
        JWT_REQUIRE_CLAIMS: process.env.JWT_REQUIRE_CLAIMS
    };
    Object.assign(process.env, envOverrides);
    clearModule(authServicePath);
    const mod = require(authServicePath);
    return {
        mod,
        restore() {
            for (const [k, v] of Object.entries(saved)) {
                if (v === undefined) delete process.env[k];
                else process.env[k] = v;
            }
        }
    };
}

function signRawJwt(payload, secret) {
    const b64u = (str) =>
        Buffer.from(str).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    const header = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const body = b64u(JSON.stringify(payload));
    const sig = crypto
        .createHmac('sha256', secret)
        .update(`${header}.${body}`)
        .digest('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
    return `${header}.${body}.${sig}`;
}

async function runTests() {
    let passed = 0;
    const test = async (name, fn) => {
        await fn();
        passed += 1;
        console.log(`PASS: ${name}`);
    };

    // 1. Preview token claims & self-verification
    await test('Preview generateToken includes env/iss/aud and verifies in preview', () => {
        const ctx = loadAuth({
            VERCEL_ENV: 'preview',
            NODE_ENV: 'production', // Vercel sets NODE_ENV=production on Preview
            JWT_SECRET: SHARED_DUMMY_SECRET
        });
        try {
            const token = ctx.mod.generateToken({ id: 1, role: 'admin' });
            const decoded = ctx.mod.verifyToken(token);
            assert.ok(decoded, 'Preview token should verify in preview');
            assert.equal(decoded.env, 'preview');
            assert.equal(decoded.iss, 'thakuri-topup-api');
            assert.equal(decoded.aud, 'thakuri-topup-preview');
        } finally {
            ctx.restore();
        }
    });

    // 2. Preview -> Production rejection (even with identical JWT_SECRET)
    await test('Preview token is rejected in Production (cross-env)', () => {
        const previewCtx = loadAuth({
            VERCEL_ENV: 'preview',
            NODE_ENV: 'production',
            JWT_SECRET: SHARED_DUMMY_SECRET
        });
        let previewToken;
        try {
            previewToken = previewCtx.mod.generateToken({ id: 99, role: 'admin' });
        } finally {
            previewCtx.restore();
        }

        const prodCtx = loadAuth({
            VERCEL_ENV: 'production',
            NODE_ENV: 'production',
            JWT_SECRET: SHARED_DUMMY_SECRET
        });
        try {
            assert.equal(prodCtx.mod.verifyToken(previewToken), null);
        } finally {
            prodCtx.restore();
        }
    });

    // 3. Production -> Preview rejection (even with identical JWT_SECRET)
    await test('Production token is rejected in Preview (cross-env)', () => {
        const prodCtx = loadAuth({
            VERCEL_ENV: 'production',
            NODE_ENV: 'production',
            JWT_SECRET: SHARED_DUMMY_SECRET
        });
        let prodToken;
        try {
            prodToken = prodCtx.mod.generateToken({ id: 99, role: 'admin' });
        } finally {
            prodCtx.restore();
        }

        const previewCtx = loadAuth({
            VERCEL_ENV: 'preview',
            NODE_ENV: 'production',
            JWT_SECRET: SHARED_DUMMY_SECRET
        });
        try {
            assert.equal(previewCtx.mod.verifyToken(prodToken), null);
        } finally {
            previewCtx.restore();
        }
    });

    // 4. Legacy claim-less Production token compatibility & Preview rejection
    await test('Legacy token without env/iss/aud works in Production, rejected in Preview & JWT_REQUIRE_CLAIMS=true', () => {
        const now = Math.floor(Date.now() / 1000);
        const legacyToken = signRawJwt({ id: 7, role: 'user', iat: now, exp: now + 3600 }, SHARED_DUMMY_SECRET);

        const prodCtx = loadAuth({
            VERCEL_ENV: 'production',
            NODE_ENV: 'production',
            JWT_SECRET: SHARED_DUMMY_SECRET,
            JWT_REQUIRE_CLAIMS: 'false'
        });
        try {
            const decoded = prodCtx.mod.verifyToken(legacyToken);
            assert.ok(decoded, 'Legacy prod token should remain valid during transition');
            assert.equal(decoded.id, 7);
        } finally {
            prodCtx.restore();
        }

        const prodStrictCtx = loadAuth({
            VERCEL_ENV: 'production',
            NODE_ENV: 'production',
            JWT_SECRET: SHARED_DUMMY_SECRET,
            JWT_REQUIRE_CLAIMS: 'true'
        });
        try {
            assert.equal(prodStrictCtx.mod.verifyToken(legacyToken), null);
        } finally {
            prodStrictCtx.restore();
        }

        const previewCtx = loadAuth({
            VERCEL_ENV: 'preview',
            NODE_ENV: 'production',
            JWT_SECRET: SHARED_DUMMY_SECRET
        });
        try {
            assert.equal(previewCtx.mod.verifyToken(legacyToken), null);
        } finally {
            previewCtx.restore();
        }
    });

    // 5. Wrong iss / aud / partial claim rejection
    await test('Token with wrong iss, wrong aud, or partial isolation claims is rejected', () => {
        const now = Math.floor(Date.now() / 1000);
        const wrongIss = signRawJwt(
            { id: 1, env: 'preview', iss: 'evil-issuer', aud: 'thakuri-topup-preview', iat: now, exp: now + 3600 },
            SHARED_DUMMY_SECRET
        );
        const wrongAud = signRawJwt(
            { id: 1, env: 'preview', iss: 'thakuri-topup-api', aud: 'thakuri-topup-production', iat: now, exp: now + 3600 },
            SHARED_DUMMY_SECRET
        );
        const partial = signRawJwt(
            { id: 1, iss: 'thakuri-topup-api', iat: now, exp: now + 3600 },
            SHARED_DUMMY_SECRET
        );

        const previewCtx = loadAuth({
            VERCEL_ENV: 'preview',
            NODE_ENV: 'production',
            JWT_SECRET: SHARED_DUMMY_SECRET
        });
        try {
            assert.equal(previewCtx.mod.verifyToken(wrongIss), null);
            assert.equal(previewCtx.mod.verifyToken(wrongAud), null);
            assert.equal(previewCtx.mod.verifyToken(partial), null);
        } finally {
            previewCtx.restore();
        }
    });

    // 6. Fail-closed weak/missing JWT_SECRET in Preview
    await test('Weak or missing JWT_SECRET fails closed in Preview', () => {
        assert.throws(() => {
            const ctx = loadAuth({
                VERCEL_ENV: 'preview',
                NODE_ENV: 'production',
                JWT_SECRET: 'short_weak_secret'
            });
            ctx.restore();
        }, /at least 32 characters in preview/);

        assert.throws(() => {
            const ctx = loadAuth({
                VERCEL_ENV: 'preview',
                NODE_ENV: 'production',
                JWT_SECRET: ''
            });
            ctx.restore();
        }, /JWT_SECRET environment variable is required/);
    });

    // 7–10. SupplierService Preview guards (no network calls)
    const savedSupplierEnv = {
        VERCEL_ENV: process.env.VERCEL_ENV,
        MATRIX_MODE: process.env.MATRIX_MODE,
        MATRIX_ALLOW_LIVE: process.env.MATRIX_ALLOW_LIVE,
        MATRIX_TEST_API_KEY: process.env.MATRIX_TEST_API_KEY,
        MATRIX_LIVE_API_KEY: process.env.MATRIX_LIVE_API_KEY,
        MATRIX_API_KEY: process.env.MATRIX_API_KEY
    };

    try {
        clearModule(supplierServicePath);
        const supplierService = require(supplierServicePath);

        // 7. Preview Live dispatch blocked even when MATRIX_MODE=live and MATRIX_ALLOW_LIVE=true
        await test('Preview blocks Live dispatch even with MATRIX_MODE=live & MATRIX_ALLOW_LIVE=true', async () => {
            process.env.VERCEL_ENV = 'preview';
            process.env.MATRIX_MODE = 'live';
            process.env.MATRIX_ALLOW_LIVE = 'true';
            process.env.MATRIX_LIVE_API_KEY = DUMMY_LIVE_KEY;
            delete process.env.MATRIX_TEST_API_KEY;
            delete process.env.MATRIX_API_KEY;

            const cfg = supplierService.getMatrixConfig();
            assert.equal(cfg.isVercelPreview, true);
            assert.equal(cfg.allowLiveOrders, false);
            assert.equal(cfg.isLiveKey, false);

            const status = supplierService.getPublicMatrixStatus();
            assert.equal(status.live_orders_status, 'BLOCKED (VERCEL_ENV=preview)');
            assert.equal(status.read_only_live_status, 'BLOCKED (VERCEL_ENV=preview)');
            assert.equal(status.live_orders_allowed, false);

            const res = await supplierService.dispatchOrder({
                id: 1,
                payment_verified: 'verified',
                status: 'processing',
                package_id: 1,
                package_name: 'Test Pack'
            });
            assert.equal(res.success, false);
            assert.equal(res.code, 'PREVIEW_LIVE_BLOCKED');
        });

        // 8. Preview read-only Live blocked
        await test('Preview blocks read-only Live Matrix API access', async () => {
            process.env.VERCEL_ENV = 'preview';
            process.env.MATRIX_MODE = 'live';
            process.env.MATRIX_ALLOW_LIVE = 'false';
            process.env.MATRIX_LIVE_API_KEY = DUMMY_LIVE_KEY;

            const roCfg = supplierService.getReadOnlyLiveConfig();
            assert.equal(roCfg.configured, false);
            assert.equal(roCfg.blockedReason, 'VERCEL_ENV=preview');

            await assert.rejects(
                () => supplierService._matrixReadOnlyGet('/profile'),
                /blocked in Vercel Preview environment/
            );

            const roRes = await supplierService._readOnlyGet('/profile');
            assert.equal(roRes.configured, false);
            assert.equal(roRes.code, 'PREVIEW_LIVE_BLOCKED');
        });

        // 9. Test Mode remains intact in Preview
        await test('Preview preserves Matrix Test Mode configuration', () => {
            process.env.VERCEL_ENV = 'preview';
            process.env.MATRIX_MODE = 'test';
            process.env.MATRIX_ALLOW_LIVE = 'false';
            process.env.MATRIX_TEST_API_KEY = DUMMY_TEST_KEY;
            delete process.env.MATRIX_LIVE_API_KEY;

            const cfg = supplierService.getMatrixConfig();
            assert.equal(cfg.configured, true);
            assert.equal(cfg.mode, 'test');
            assert.equal(cfg.isTestKey, true);
            assert.equal(cfg.isLiveKey, false);
            assert.equal(cfg.allowLiveOrders, false);
        });

        // 10. Malformed or missing exp rejected in Preview
        await test('Malformed non-numeric exp and missing exp are rejected in Preview', () => {
            const now = Math.floor(Date.now() / 1000);
            const strExp = signRawJwt(
                { id: 1, env: 'preview', iss: 'thakuri-topup-api', aud: 'thakuri-topup-preview', iat: now, exp: `${now}1h` },
                SHARED_DUMMY_SECRET
            );
            const noExp = signRawJwt(
                { id: 1, env: 'preview', iss: 'thakuri-topup-api', aud: 'thakuri-topup-preview', iat: now },
                SHARED_DUMMY_SECRET
            );
            const previewCtx = loadAuth({
                VERCEL_ENV: 'preview',
                NODE_ENV: 'production',
                JWT_SECRET: SHARED_DUMMY_SECRET
            });
            try {
                assert.equal(previewCtx.mod.verifyToken(strExp), null);
                assert.equal(previewCtx.mod.verifyToken(noExp), null);
            } finally {
                previewCtx.restore();
            }
        });
    } finally {
        for (const [k, v] of Object.entries(savedSupplierEnv)) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
        }
    }

    console.log(`\nALL ${passed} PREVIEW ISOLATION TESTS PASSED`);
}

runTests().catch((err) => {
    console.error('TEST FAILURE:', err);
    process.exit(1);
});
