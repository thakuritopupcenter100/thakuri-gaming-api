/**
 * Read-Only Matrix Gaming Store LIVE API Check
 *
 * Strictly executes GET requests only:
 *   - GET /profile
 *   - GET /wallet
 *   - GET /products
 *
 * Never executes POST, PUT, DELETE, or order creation.
 * Never logs or exposes MATRIX_LIVE_API_KEY.
 * Never connects to or modifies MongoDB.
 */
const https = require('node:https');
const http = require('node:http');
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const BASE_URL = (process.env.MATRIX_BASE_URL || 'https://matrixgamingstore.com/api/v1/reseller').trim().replace(/\/+$/, '');
const LIVE_KEY = (process.env.MATRIX_LIVE_API_KEY || '').trim();

function getJson(endpoint) {
    return new Promise((resolve, reject) => {
        const url = new URL(`${BASE_URL}${endpoint}`);
        const client = url.protocol === 'https:' ? https : http;
        const req = client.request(url, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${LIVE_KEY}`,
                'Accept': 'application/json'
            }
        }, (res) => {
            let raw = '';
            res.on('data', chunk => { raw += chunk; });
            res.on('end', () => {
                let data = {};
                try { data = raw ? JSON.parse(raw) : {}; } catch { data = { raw }; }
                resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, statusCode: res.statusCode, data });
            });
        });
        req.on('error', reject);
        req.setTimeout(15000, () => {
            req.destroy();
            reject(new Error(`GET ${endpoint} timed out (15s)`));
        });
        req.end();
    });
}

async function main() {
    const flags = {
        MATRIX_MODE: process.env.MATRIX_MODE || '(unset)',
        MATRIX_ALLOW_LIVE: process.env.MATRIX_ALLOW_LIVE || '(unset)',
        MATRIX_AUTO_DISPATCH: process.env.MATRIX_AUTO_DISPATCH || '(unset)',
        MATRIX_BASE_URL: BASE_URL
    };

    if (!LIVE_KEY) {
        console.log(JSON.stringify({
            ready: false,
            reason: 'MATRIX_LIVE_API_KEY is not set in thakuri-gaming-api/.env yet.',
            flags
        }, null, 2));
        return;
    }

    if (LIVE_KEY.startsWith('matrix_rsl_test_')) {
        console.log(JSON.stringify({
            ready: false,
            reason: 'MATRIX_LIVE_API_KEY appears to be a test key (starts with matrix_rsl_test_). Stopping safely.',
            flags
        }, null, 2));
        process.exitCode = 1;
        return;
    }

    const [profileRes, walletRes, productsRes] = await Promise.all([
        getJson('/profile'),
        getJson('/wallet'),
        getJson('/products?page=1')
    ]);

    const walletData = walletRes.data?.data || walletRes.data || {};
    const availablePaisa = walletData.available_paisa;
    const reservedPaisa = walletData.reserved_paisa;

    const firstPage = Array.isArray(productsRes.data)
        ? productsRes.data
        : (Array.isArray(productsRes.data?.products)
            ? productsRes.data.products
            : (Array.isArray(productsRes.data?.data) ? productsRes.data.data : []));

    const productsList = [...firstPage];
    const lastPage = Number(productsRes.data?.last_page || 1);
    if (lastPage > 1 && lastPage <= 20) {
        for (let page = 2; page <= lastPage; page++) {
            const pageRes = await getJson(`/products?page=${page}`);
            if (pageRes.ok) {
                const items = Array.isArray(pageRes.data?.data)
                    ? pageRes.data.data
                    : (Array.isArray(pageRes.data?.products) ? pageRes.data.products : []);
                productsList.push(...items);
            }
        }
    }

    console.log(JSON.stringify({
        ready: true,
        read_only: true,
        flags,
        profile: {
            ok: profileRes.ok,
            statusCode: profileRes.statusCode,
            data: profileRes.data?.data || profileRes.data
        },
        wallet: {
            ok: walletRes.ok,
            statusCode: walletRes.statusCode,
            currency: walletData.currency || 'NPR',
            available_npr: availablePaisa !== undefined ? Number(availablePaisa) / 100 : null,
            reserved_npr: reservedPaisa !== undefined ? Number(reservedPaisa) / 100 : null,
            test: walletData.test ?? null
        },
        products: {
            ok: productsRes.ok,
            statusCode: productsRes.statusCode,
            count: productsList.length,
            items: productsList.map(p => ({
                id: p.id,
                name: p.name,
                product_name: p.product_name || null,
                price_npr: p.price_paisa !== undefined ? Number(p.price_paisa) / 100 : null,
                orderable: p.orderable ?? null,
                player_fields: Array.isArray(p.player_fields)
                    ? p.player_fields.map(f => (typeof f === 'string' ? f : f?.name)).filter(Boolean)
                    : []
            }))
        }
    }, null, 2));
}

main().catch((err) => {
    console.error(JSON.stringify({ ready: false, error: err.message }));
    process.exit(1);
});
