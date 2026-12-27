const assert = require('node:assert');
const http = require('node:http');
const crypto = require('node:crypto');
const express = require('express');

// Isolated in-memory test for Matrix Gaming Store Reseller API integration (never touches live DB or live Matrix API)
async function run() {
    const TEST_KEY = 'matrix_rsl_test_demo_123456';
    const WEBHOOK_SECRET = 'whsec_test_matrix_secret_98765';
    const seenIdempotencyKeys = new Map();
    let failNextOrder = false;
    let mockWalletBalance = 15250.5;
    let orderPostCount = 0;

    // 1. Mock Matrix Gaming Store API Server
    const mockMatrixApp = express();
    mockMatrixApp.use(express.json());

    mockMatrixApp.use((req, res, next) => {
        const auth = req.get('Authorization');
        if (auth !== `Bearer ${TEST_KEY}`) {
            return res.status(401).json({ error: 'Invalid Bearer token' });
        }
        next();
    });

    mockMatrixApp.get('/wallet', (req, res) => {
        res.json({ balance: mockWalletBalance, currency: 'NPR', mode: 'test' });
    });

    mockMatrixApp.get('/products', (req, res) => {
        res.json({
            products: [
                {
                    id: 'prod_ff',
                    name: 'Free Fire',
                    player_fields: ['player_id'],
                    variants: [{ variant_id: 'var_ff_115', name: '115 Diamonds', price: 145 }]
                },
                {
                    id: 'prod_mlbb',
                    name: 'Mobile Legends',
                    player_fields: ['user_id', 'zone_id'],
                    variants: [{ variant_id: 'var_ml_86', name: '86 Diamonds', price: 190 }]
                }
            ]
        });
    });

    mockMatrixApp.post('/orders', (req, res) => {
        orderPostCount += 1;
        const idemKey = req.get('Idempotency-Key');
        if (!idemKey) {
            return res.status(400).json({ error: 'Idempotency-Key header is required' });
        }
        if (failNextOrder) {
            failNextOrder = false;
            return res.status(502).json({ error: 'Simulated supplier upstream error' });
        }
        if (seenIdempotencyKeys.has(idemKey)) {
            return res.json(seenIdempotencyKeys.get(idemKey));
        }
        const created = {
            order_id: `MTX-TEST-${seenIdempotencyKeys.size + 1}`,
            status: 'Received',
            variant_id: req.body.variant_id,
            received_payload: req.body
        };
        seenIdempotencyKeys.set(idemKey, created);
        res.status(201).json(created);
    });

    mockMatrixApp.get('/orders/:orderId', (req, res) => {
        res.json({
            order_id: req.params.orderId,
            status: 'approved',
            test: true
        });
    });

    const mockServer = await new Promise((resolve) => {
        const s = mockMatrixApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const mockPort = mockServer.address().port;

    // 2. Stub Mongoose models in require cache so DB is never touched
    process.env.JWT_SECRET = 'test_jwt_secret_for_isolated_matrix_suite_only_32chars';
    process.env.MATRIX_BASE_URL = `http://127.0.0.1:${mockPort}`;
    process.env.MATRIX_API_KEY = TEST_KEY;
    process.env.MATRIX_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.MATRIX_AUTO_DISPATCH = 'false';

    const dbPath = require.resolve('../database/db');
    const orderStore = new Map();
    const pkgStore = new Map([
        [101, { id: 101, name: '86 Diamonds', matrix_variant_id: 'var_ml_86', matrix_player_fields: ['user_id', 'zone_id'] }]
    ]);

    orderStore.set('TK-900001', {
        id: 'TK-900001',
        package_id: 101,
        package_name: '86 Diamonds',
        player_id: '12345678',
        server_id: '2001',
        payment_verified: 'unverified',
        status: 'pending',
        supplier_order_id: null,
        supplier_status: null,
        supplier_idempotency_key: null
    });

    const fakeModel = (store) => ({
        findOne: (query) => {
            let match = null;
            for (const doc of store.values()) {
                if (query.id !== undefined && doc.id === query.id) match = doc;
                if (query.supplier_order_id !== undefined && doc.supplier_order_id === query.supplier_order_id) match = doc;
            }
            const result = match ? { ...match } : null;
            return {
                lean: async () => result,
                then: (resolve, reject) => Promise.resolve(result).then(resolve, reject)
            };
        },
        updateOne: async (query, update) => {
            for (const [k, doc] of store.entries()) {
                if (doc.id === query.id) {
                    store.set(k, { ...doc, ...(update.$set || {}) });
                }
            }
            return { modifiedCount: 1 };
        },
        findOneAndUpdate: (query, update) => {
            let updated = null;
            for (const [k, doc] of store.entries()) {
                if (doc.id === query.id) {
                    updated = { ...doc, ...(update.$set || {}) };
                    store.set(k, updated);
                }
            }
            return {
                lean: async () => (updated ? { ...updated } : null),
                then: (resolve, reject) => Promise.resolve(updated).then(resolve, reject)
            };
        }
    });

    require.cache[dbPath] = {
        id: dbPath,
        filename: dbPath,
        loaded: true,
        exports: {
            SupplierSettings: {
                findOne: () => ({ lean: async () => ({ id: 1, provider_name: 'Matrix Gaming Store', auto_dispatch: 1, balance: 0, currency: 'NPR' }) }),
                create: async (d) => d,
                updateOne: async () => ({ modifiedCount: 1 }),
                findOneAndUpdate: () => ({ lean: async () => ({ id: 1, auto_dispatch: 0 }) })
            },
            Order: fakeModel(orderStore),
            Package: fakeModel(pkgStore)
        }
    };

    const supplierService = require('../services/supplier_service');
    const webhookRouter = require('../routes/webhooks');

    try {
        // Test A: Config & Auto Dispatch guard
        const cfg = supplierService.getMatrixConfig();
        assert.strictEqual(cfg.mode, 'test');
        assert.strictEqual(cfg.autoDispatch, false);
        assert.strictEqual(await supplierService.isAutoDispatchEnabled(), false, 'Auto dispatch must remain OFF');
        console.log('[PASS] Test Mode config & MATRIX_AUTO_DISPATCH=false guard');

        // Test B: Wallet Balance (GET /wallet)
        const wallet = await supplierService.checkBalance();
        assert.strictEqual(wallet.success, true);
        assert.strictEqual(wallet.balance, 15250.5);
        assert.strictEqual(wallet.currency, 'NPR');
        console.log('[PASS] GET /wallet balance check');

        // Test C: Products list (GET /products)
        const catalog = await supplierService.listProducts();
        assert.strictEqual(catalog.success, true);
        assert.strictEqual(catalog.products.length, 2);
        console.log('[PASS] GET /products catalog fetch');

        // Test D: Unverified payment cannot dispatch
        const unverifiedRes = await supplierService.dispatchOrder(orderStore.get('TK-900001'));
        assert.strictEqual(unverifiedRes.success, false);
        console.log('[PASS] Unverified payment blocked from supplier dispatch');

        // Verify payment manually
        orderStore.get('TK-900001').payment_verified = 'verified';
        orderStore.get('TK-900001').status = 'processing';

        // Test D2: Insufficient wallet balance blocks dispatch BEFORE POST /orders
        const postsBeforeLow = orderPostCount;
        mockWalletBalance = 100; // variant var_ml_86 costs 190
        const lowBalRes = await supplierService.dispatchOrder(orderStore.get('TK-900001'));
        assert.strictEqual(lowBalRes.success, false);
        assert.strictEqual(lowBalRes.code, 'INSUFFICIENT_BALANCE');
        assert.strictEqual(lowBalRes.required_amount, 190);
        assert.strictEqual(lowBalRes.available_balance, 100);
        assert.strictEqual(orderPostCount, postsBeforeLow, 'POST /orders must NOT be called when balance is insufficient');
        assert.notStrictEqual(orderStore.get('TK-900001').status, 'completed');
        mockWalletBalance = 15250.5;
        console.log('[PASS] Pre-dispatch balance check blocks order before POST /orders when insufficient');

        // Test E: Supplier failure never marks order completed
        failNextOrder = true;
        const failRes = await supplierService.dispatchOrder(orderStore.get('TK-900001'));
        assert.strictEqual(failRes.success, false);
        assert.notStrictEqual(orderStore.get('TK-900001').status, 'completed');
        console.log('[PASS] Supplier API failure keeps order out of completed status');

        // Test F: Dispatch with Idempotency-Key & player_fields mapping
        const dispatchRes = await supplierService.dispatchOrder(orderStore.get('TK-900001'));
        assert.strictEqual(dispatchRes.success, true);
        assert.strictEqual(dispatchRes.supplier_order_id, 'MTX-TEST-1');
        assert.strictEqual(dispatchRes.raw.received_payload.client_order_id, 'thakuri-TK-900001');
        assert.strictEqual(dispatchRes.raw.received_payload.variant_id, 'var_ml_86');
        assert.strictEqual(dispatchRes.raw.received_payload.quantity, 1);
        assert.strictEqual(dispatchRes.raw.received_payload.player_data.user_id, '12345678');
        assert.strictEqual(dispatchRes.raw.received_payload.player_data.zone_id, '2001');
        assert.strictEqual(orderStore.get('TK-900001').status, 'processing');
        console.log('[PASS] POST /orders with Idempotency-Key, client_order_id, variant_id, quantity, and player_data');

        // Test F2: Duplicate dispatch blocked when order is already completed with supplier
        const postsBeforeDup = orderPostCount;
        const dupRes = await supplierService.dispatchOrder({
            ...orderStore.get('TK-900001'),
            supplier_order_id: 'MTX-TEST-1',
            supplier_status: 'SUCCESS'
        });
        assert.strictEqual(dupRes.success, true);
        assert.strictEqual(orderPostCount, postsBeforeDup, 'Duplicate dispatch must NOT call POST /orders again');
        console.log('[PASS] Duplicate dispatch blocked for already completed supplier order');

        // Test G: Live key safety block & Test/Live separation
        process.env.MATRIX_LIVE_API_KEY = 'matrix_rsl_live_should_never_be_used_in_test';
        const sepCfg = supplierService.getMatrixConfig();
        assert.strictEqual(sepCfg.mode, 'test');
        assert.strictEqual(sepCfg.apiKey, TEST_KEY, 'Test mode must keep using TEST_KEY even when LIVE key is present');
        process.env.MATRIX_MODE = 'live';
        process.env.MATRIX_API_KEY = 'matrix_rsl_live_should_be_blocked';
        const liveBlocked = await supplierService.dispatchOrder({
            ...orderStore.get('TK-900001'),
            supplier_order_id: null,
            supplier_status: null
        });
        assert.strictEqual(liveBlocked.success, false);
        assert.ok(liveBlocked.message.includes('not configured') || liveBlocked.message.includes('blocked'));
        delete process.env.MATRIX_LIVE_API_KEY;
        delete process.env.MATRIX_MODE;
        process.env.MATRIX_API_KEY = TEST_KEY;
        console.log('[PASS] Live/Test env separation & Live API key blocked when MATRIX_ALLOW_LIVE is false');

        // Test H0: mapMatrixStatus('approved') unit check
        const { mapMatrixStatus } = require('../services/supplier_service');
        assert.deepStrictEqual(mapMatrixStatus('approved'), { supplierStatus: 'SUCCESS', orderStatus: 'completed' });
        assert.deepStrictEqual(mapMatrixStatus('APPROVED'), { supplierStatus: 'SUCCESS', orderStatus: 'completed' });
        console.log('[PASS] mapMatrixStatus maps approved/APPROVED to SUCCESS/completed');

        // Test H: Order Status Check (GET /orders/{order_id}) keeps real order isolated in test mode
        const statusRes = await supplierService.checkOrderStatus(orderStore.get('TK-900001'));
        assert.strictEqual(statusRes.success, true);
        assert.strictEqual(statusRes.status, 'SUCCESS');
        assert.strictEqual(orderStore.get('TK-900001').status, 'processing', 'Test-mode approval must NOT mark real order completed');
        console.log('[PASS] GET /orders/{order_id} maps approved to SUCCESS but isolates real order from test-mode completion');

        // Test H2: Webhook approval in test mode must NOT mark real order completed
        const whApp = express();
        whApp.use(express.json({
            verify: (req, res, buf) => { req.rawBody = buf.toString('utf8'); }
        }));
        whApp.use('/api/webhooks', webhookRouter);
        const whServer = await new Promise((resolve) => {
            const s = whApp.listen(0, '127.0.0.1', () => resolve(s));
        });
        const whPort = whServer.address().port;

        const approvedWhPayload = JSON.stringify({ order_id: 'MTX-TEST-1', status: 'approved', test: true });
        const approvedTs = String(Math.floor(Date.now() / 1000));
        const approvedSig = crypto.createHmac('sha256', WEBHOOK_SECRET).update(`${approvedTs}.${approvedWhPayload}`).digest('hex');
        const approvedRes = await fetch(`http://127.0.0.1:${whPort}/api/webhooks/matrix`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Matrix-Timestamp': approvedTs, 'X-Matrix-Signature': approvedSig },
            body: approvedWhPayload
        });
        assert.strictEqual(approvedRes.status, 200);
        assert.strictEqual(orderStore.get('TK-900001').supplier_status, 'SUCCESS');
        assert.strictEqual(orderStore.get('TK-900001').status, 'processing', 'Test-mode webhook approval must NOT mark real order completed');
        console.log('[PASS] Test-mode webhook approval does not mark real order completed');

        // Test I: Webhook HMAC-SHA256 verification (valid & invalid) on an active non-terminal order
        orderStore.set('TK-900002', {
            id: 'TK-900002',
            game_id: 4,
            game_name: 'Mobile Legends',
            package_id: 2,
            package_name: '86 Diamonds',
            player_id: '123456',
            server_id: '2001',
            payment_verified: 'verified',
            status: 'processing',
            supplier_order_id: 'MTX-TEST-2',
            supplier_status: 'PROCESSING',
            supplier_idempotency_key: 'thakuri-TK-900002'
        });

        const whPayload = JSON.stringify({ order_id: 'MTX-TEST-2', status: 'Rejected', reason: 'Invalid Zone' });
        const ts = String(Math.floor(Date.now() / 1000));
        const sig = crypto.createHmac('sha256', WEBHOOK_SECRET).update(`${ts}.${whPayload}`).digest('hex');

        const badRes = await fetch(`http://127.0.0.1:${whPort}/api/webhooks/matrix`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Matrix-Timestamp': ts, 'X-Matrix-Signature': '0'.repeat(64) },
            body: whPayload
        });
        assert.strictEqual(badRes.status, 401);

        const goodRes = await fetch(`http://127.0.0.1:${whPort}/api/webhooks/matrix`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Matrix-Timestamp': ts, 'X-Matrix-Signature': sig },
            body: whPayload
        });
        const goodJson = await goodRes.json();
        assert.strictEqual(goodRes.status, 200);
        assert.strictEqual(goodJson.updated, true);
        assert.strictEqual(orderStore.get('TK-900002').status, 'failed');
        console.log('[PASS] Webhook X-Matrix-Timestamp & X-Matrix-Signature HMAC-SHA256 verification');

        whServer.close();

        // Test J: Hardened Read-Only Live Client tests (100% mocked, zero real API calls)
        const { validateReadOnlyMatrixUrl } = require('../services/supplier_service');
        const origBaseUrl = process.env.MATRIX_BASE_URL;
        const origMode = process.env.MATRIX_MODE;
        const origAllowLive = process.env.MATRIX_ALLOW_LIVE;
        const origLiveKey = process.env.MATRIX_LIVE_API_KEY;
        const origLegacyKey = process.env.MATRIX_API_KEY;
        const origMakeRequest = supplierService._makeRequest.bind(supplierService);
        const FAKE_LIVE_KEY = 'matrix_rsl_live_mock_only_secret_value_0000';
        const captured = [];

        try {
            process.env.MATRIX_BASE_URL = 'https://matrixgamingstore.com/api/v1/reseller';
            process.env.MATRIX_MODE = 'live';
            process.env.MATRIX_ALLOW_LIVE = 'false';
            process.env.MATRIX_AUTO_DISPATCH = 'false';

            // J1: Missing MATRIX_LIVE_API_KEY must NOT fall back to legacy MATRIX_API_KEY
            delete process.env.MATRIX_LIVE_API_KEY;
            process.env.MATRIX_API_KEY = 'matrix_rsl_live_legacy_should_be_ignored';
            assert.strictEqual(supplierService.getReadOnlyLiveConfig().configured, false);
            const missingLiveWallet = await supplierService.checkBalance();
            assert.strictEqual(missingLiveWallet.success, false);
            assert.ok(!JSON.stringify(missingLiveWallet).includes('legacy_should_be_ignored'));

            // J2: Test key placed inside MATRIX_LIVE_API_KEY must be rejected
            process.env.MATRIX_LIVE_API_KEY = TEST_KEY;
            assert.strictEqual(supplierService.getReadOnlyLiveConfig().configured, false);

            // J3: Invalid / external Base URLs and unauthorized endpoints must be blocked
            const badUrls = [
                'http://matrixgamingstore.com/api/v1/reseller',
                'https://evil.example.com/api/v1/reseller',
                'https://matrixgamingstore.com/other/path',
                'not-a-valid-url'
            ];
            for (const u of badUrls) {
                assert.throws(() => validateReadOnlyMatrixUrl(u, '/wallet'), `Should block bad base URL: ${u}`);
            }
            const badEndpoints = [
                '/orders',
                '/order',
                '/orders/1',
                '/profile?x=1',
                '/profile?page=2',
                '/wallet?page=1',
                '/products?page=0',
                '/products?page=-1',
                '/products?page=02',
                '/products?page=abc',
                '/products?page=2&extra=1',
                '/products?foo=bar',
                '/products?page=2#frag',
                '/../admin',
                '/wallet/',
                'POST /orders'
            ];
            for (const ep of badEndpoints) {
                assert.throws(() => validateReadOnlyMatrixUrl('https://matrixgamingstore.com/api/v1/reseller', ep), `Should block endpoint: ${ep}`);
            }
            const validPaginated = ['/products?page=1', '/products?page=2', '/products?page=15'];
            for (const ep of validPaginated) {
                const parsedTarget = validateReadOnlyMatrixUrl('https://matrixgamingstore.com/api/v1/reseller', ep);
                assert.strictEqual(parsedTarget.toString(), `https://matrixgamingstore.com/api/v1/reseller${ep}`);
            }

            // J4: Stub _makeRequest and verify GET /profile, /wallet, /products (including page=2 pagination) use ONLY MATRIX_LIVE_API_KEY
            process.env.MATRIX_LIVE_API_KEY = FAKE_LIVE_KEY;
            delete process.env.MATRIX_API_KEY;
            supplierService._makeRequest = async (url, options, postData) => {
                captured.push({ url: url.toString(), method: options.method, auth: options.headers.Authorization, postData });
                if (url.pathname.endsWith('/profile')) {
                    return { ok: true, statusCode: 200, data: { data: { id: 107, mode: 'live', status: 'approved' } } };
                }
                if (url.pathname.endsWith('/wallet')) {
                    return { ok: true, statusCode: 200, data: { data: { currency: 'NPR', available_paisa: 20000, reserved_paisa: 0 } } };
                }
                if (url.search === '?page=2') {
                    return { ok: true, statusCode: 200, data: { last_page: 2, data: [{ id: 35, name: 'WEEKLY MEMBERSHIP', price_paisa: 19500 }] } };
                }
                return { ok: true, statusCode: 200, data: { last_page: 2, data: [{ id: 44, name: '240 Diamonds', price_paisa: 20000 }] } };
            };

            const roProf = await supplierService.getProfile();
            const roWallet = await supplierService.checkBalance();
            const roProducts = await supplierService.listProducts();
            assert.strictEqual(roProf.success, true);
            assert.strictEqual(roProf.mode, 'live');
            assert.strictEqual(roWallet.success, true);
            assert.strictEqual(roWallet.balance, 200);
            assert.strictEqual(roProducts.success, true);
            assert.strictEqual(roProducts.products.length, 2);
            assert.strictEqual(captured.length, 4);
            for (const c of captured) {
                assert.strictEqual(c.method, 'GET');
                assert.strictEqual(c.auth, `Bearer ${FAKE_LIVE_KEY}`);
                assert.strictEqual(c.postData, null);
                assert.ok(c.url.startsWith('https://matrixgamingstore.com/api/v1/reseller/'));
            }

            // J5: Unauthorized endpoint via _matrixReadOnlyGet blocked & no secret leaked
            let blockedErr = null;
            try { await supplierService._matrixReadOnlyGet('/orders'); } catch (e) { blockedErr = e; }
            assert.ok(blockedErr, 'POST/GET /orders must be blocked in read-only live client');
            assert.ok(!blockedErr.message.includes(FAKE_LIVE_KEY), 'Secret must never appear in error message');

            // J6: dispatchOrder() remains completely blocked when MATRIX_ALLOW_LIVE=false
            const postCountBefore = captured.length;
            const liveDispatchBlocked = await supplierService.dispatchOrder({
                ...orderStore.get('TK-900001'),
                supplier_order_id: null,
                supplier_status: null
            });
            assert.strictEqual(liveDispatchBlocked.success, false);
            assert.strictEqual(captured.length, postCountBefore, 'No HTTP call allowed from dispatchOrder when MATRIX_ALLOW_LIVE=false');
            assert.strictEqual(await supplierService.isAutoDispatchEnabled(), false);

            // J7: Read-only live client refuses to run when MATRIX_MODE !== 'live'
            process.env.MATRIX_MODE = 'test';
            assert.strictEqual(supplierService.getReadOnlyLiveConfig().configured, false);
            let modeErr = null;
            try { await supplierService._matrixReadOnlyGet('/wallet'); } catch (e) { modeErr = e; }
            assert.ok(modeErr, 'Read-only live client must reject non-live MATRIX_MODE');
            console.log('[PASS] Hardened read-only live client (live key only, allowlist, GET-only, URL validation, no leak, POST blocked)');
        } finally {
            supplierService._makeRequest = origMakeRequest;
            process.env.MATRIX_BASE_URL = origBaseUrl;
            if (origMode === undefined) delete process.env.MATRIX_MODE; else process.env.MATRIX_MODE = origMode;
            if (origAllowLive === undefined) delete process.env.MATRIX_ALLOW_LIVE; else process.env.MATRIX_ALLOW_LIVE = origAllowLive;
            if (origLiveKey === undefined) delete process.env.MATRIX_LIVE_API_KEY; else process.env.MATRIX_LIVE_API_KEY = origLiveKey;
            if (origLegacyKey === undefined) delete process.env.MATRIX_API_KEY; else process.env.MATRIX_API_KEY = origLegacyKey;
        }

        console.log('\nALL MATRIX TEST MODE CHECKS PASSED!');
    } finally {
        mockServer.close();
    }
}

run().catch((err) => {
    console.error('Test failed:', err);
    process.exit(1);
});
