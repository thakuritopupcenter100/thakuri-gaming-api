const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

// Strictly isolated test environment — never touches Production DB or real Matrix API
process.env.JWT_SECRET = 'isolated_test_jwt_secret_for_admin_settings_test';
process.env.MATRIX_MODE = 'test';
process.env.MATRIX_ALLOW_LIVE = 'false';
process.env.MATRIX_AUTO_DISPATCH = 'false';
process.env.MATRIX_LIVE_API_KEY = '';
process.env.MATRIX_TEST_API_KEY = 'matrix_rsl_test_isolated_dummy';

const { SiteSettings } = require('../database/db');
const { generateToken } = require('../services/auth_service');
const supplierService = require('../services/supplier_service');
const adminRouter = require('../routes/admin');

function requestJson(port, method, urlPath, headers = {}, bodyObj = null) {
    return new Promise((resolve, reject) => {
        const payload = bodyObj !== null ? JSON.stringify(bodyObj) : null;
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
                resolve({ status: res.statusCode, headers: res.headers, body: parsed, raw });
            });
        });
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

(async () => {
    let storedSite = {
        id: 1,
        site_name: 'THAKURI TOPUP CENTER100',
        phone: '9717877741',
        whatsapp: '9717877741',
        facebook: '',
        tiktok: '',
        announcement: ''
    };

    SiteSettings.findOne = () => ({
        lean: async () => ({ ...storedSite })
    });
    SiteSettings.create = async (doc) => {
        storedSite = { ...storedSite, ...doc };
        return { ...storedSite };
    };
    SiteSettings.findOneAndUpdate = (_filter, update) => ({
        lean: async () => {
            storedSite = { ...storedSite, ...(update?.$set || {}) };
            return { ...storedSite };
        }
    });

    const origGetSettings = supplierService.getSettings.bind(supplierService);
    const origUpdateSettings = supplierService.updateSettings.bind(supplierService);
    const origCheckBalance = supplierService.checkBalance.bind(supplierService);
    const origListProducts = supplierService.listProducts.bind(supplierService);

    supplierService.getSettings = async () => ({
        id: 1,
        provider_name: 'Matrix Gaming Store',
        api_key: 'SECRET_SHOULD_NOT_LEAK',
        secret_key: 'SECRET_SHOULD_NOT_LEAK_2',
        merchant_id: 'SECRET_MERCHANT',
        supplier_api_key: 'SECRET_SUPPLIER_KEY',
        auto_dispatch: 0,
        balance: 500,
        currency: 'NPR'
    });
    supplierService.updateSettings = async (body) => ({
        id: 1,
        provider_name: 'Matrix Gaming Store',
        api_key: 'SECRET_SHOULD_NOT_LEAK',
        secret_key: 'SECRET_SHOULD_NOT_LEAK_2',
        merchant_id: 'SECRET_MERCHANT',
        auto_dispatch: body?.auto_dispatch ? 1 : 0,
        balance: 500,
        currency: 'NPR'
    });
    supplierService.checkBalance = async () => ({
        success: true,
        provider: 'Matrix Gaming Store',
        mode: 'test',
        balance: 1250.5,
        reserved_balance: 0,
        currency: 'NPR'
    });
    supplierService.listProducts = async () => ({
        success: true,
        mode: 'test',
        products: [
            {
                id: 'prod_ff',
                name: 'Free Fire',
                variants: [{ id: 'var_ff_115', name: '115 Diamonds', price: 150, currency: 'NPR' }]
            }
        ]
    });

    const app = express();
    app.use(express.json());
    app.use('/api/admin', adminRouter);

    const server = await new Promise(resolve => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();
    const adminToken = generateToken({ id: 0, role: 'admin', name: 'Admin' }, 3600);
    const authHeaders = { Authorization: `Bearer ${adminToken}` };

    const results = [];
    const run = async (name, fn) => {
        await fn();
        results.push({ test: name, status: 'PASS' });
    };

    try {
        await run('Unauthenticated GET /api/admin/settings returns 401 JSON', async () => {
            const res = await requestJson(port, 'GET', '/api/admin/settings');
            assert.equal(res.status, 401);
            assert.equal(res.body?.success, false);
        });

        await run('Authenticated GET /api/admin/settings returns site settings JSON with no-store', async () => {
            const res = await requestJson(port, 'GET', '/api/admin/settings', authHeaders);
            assert.equal(res.status, 200);
            assert.equal(res.body?.success, true);
            assert.equal(res.body?.settings?.platform_name, 'THAKURI TOPUP CENTER100');
            assert.equal(res.headers['cache-control'], 'no-store');
        });

        await run('Authenticated PUT /api/admin/settings updates site settings', async () => {
            const res = await requestJson(port, 'PUT', '/api/admin/settings', authHeaders, {
                platform_name: 'THAKURI TOPUP CENTER100',
                whatsapp_number: '9717877741',
                announcement: 'Test Mode Active'
            });
            assert.equal(res.status, 200);
            assert.equal(res.body?.success, true);
            assert.equal(res.body?.settings?.announcement, 'Test Mode Active');
        });

        await run('GET /api/admin/supplier-settings sanitizes all secret keys and enforces test mode', async () => {
            const res = await requestJson(port, 'GET', '/api/admin/supplier-settings', authHeaders);
            assert.equal(res.status, 200);
            assert.equal(res.body?.success, true);
            assert.equal(res.body?.settings?.api_key, undefined);
            assert.equal(res.body?.settings?.secret_key, undefined);
            assert.equal(res.body?.settings?.merchant_id, undefined);
            assert.equal(res.body?.settings?.supplier_api_key, undefined);
            assert.equal(res.body?.matrix?.mode, 'test');
            assert.equal(res.body?.matrix?.auto_dispatch, false);
            assert.equal(res.body?.matrix?.live_orders_allowed, false);
        });

        await run('GET /api/admin/supplier-balance returns Test Mode balance', async () => {
            const res = await requestJson(port, 'GET', '/api/admin/supplier-balance', authHeaders);
            assert.equal(res.status, 200);
            assert.equal(res.body?.success, true);
            assert.equal(res.body?.mode, 'test');
            assert.equal(res.body?.balance, 1250.5);
        });

        await run('GET /api/admin/supplier-products returns Test Mode catalog', async () => {
            const res = await requestJson(port, 'GET', '/api/admin/supplier-products', authHeaders);
            assert.equal(res.status, 200);
            assert.equal(res.body?.success, true);
            assert.equal(res.body?.mode, 'test');
            assert.equal(res.body?.products?.length, 1);
        });

        console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
    } finally {
        supplierService.getSettings = origGetSettings;
        supplierService.updateSettings = origUpdateSettings;
        supplierService.checkBalance = origCheckBalance;
        supplierService.listProducts = origListProducts;
        await new Promise(resolve => server.close(resolve));
    }
})();
