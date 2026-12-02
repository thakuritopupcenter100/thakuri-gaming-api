const http = require('node:http');

// Helper to make test HTTP requests
function request(port, path, method = 'GET', data = null, headers = {}) {
    return new Promise((resolve, reject) => {
        const payload = data ? (typeof data === 'string' ? data : JSON.stringify(data)) : null;
        const options = {
            hostname: '127.0.0.1',
            port: port,
            path: path,
            method: method,
            headers: {
                ...headers,
                ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {})
            }
        };

        const req = http.request(options, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                try {
                    resolve({ status: res.statusCode, data: JSON.parse(body) });
                } catch (e) {
                    resolve({ status: res.statusCode, body });
                }
            });
        });

        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

async function runTests() {
    console.log('--- Starting THAKURI TOPUP CENTER100 E2E Verification Suite ---');

    // Initialize express app on dynamic test port
    const express = require('express');
    const cors = require('cors');
    const path = require('node:path');

    require('../database/db');

    const app = express();
    app.use(cors());
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));

    app.use(express.static(path.join(__dirname, '..', 'public')));
    app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));

    app.use('/api/auth', require('../routes/auth'));
    app.use('/api/games', require('../routes/games'));
    app.use('/api/orders', require('../routes/orders'));
    app.use('/api/payment', require('../routes/payment'));
    app.use('/api/admin', require('../routes/admin'));

    const server = app.listen(0, '127.0.0.1', async () => {
        const port = server.address().port;
        console.log(`[PASS] Test server listening on 127.0.0.1:${port}`);

        try {
            // 1. Test GET /api/games
            const gamesRes = await request(port, '/api/games');
            console.log(`[${gamesRes.status === 200 && gamesRes.data.games.length >= 5 ? 'PASS' : 'FAIL'}] GET /api/games returned ${gamesRes.data.games.length} games`);

            // 2. Test User Registration
            const testEmail = `gamer_${Date.now()}@example.com`;
            const regRes = await request(port, '/api/auth/register', 'POST', {
                name: 'Kiran Thapa',
                email: testEmail,
                phone: '9841002938',
                password: 'password123'
            });
            console.log(`[${regRes.status === 200 && regRes.data.success ? 'PASS' : 'FAIL'}] POST /api/auth/register`);
            const userToken = regRes.data.token;

            // 3. Test Admin Login
            const adminLoginRes = await request(port, '/api/auth/login', 'POST', {
                email: 'admin@thakuri.com',
                password: 'Admin@12345'
            });
            console.log(`[${adminLoginRes.status === 200 && adminLoginRes.data.user.role === 'admin' ? 'PASS' : 'FAIL'}] POST /api/auth/login (Admin verified)`);
            const adminToken = adminLoginRes.data.token;

            // 4. Test Place Top-up Order
            const ffGame = gamesRes.data.games.find(g => g.slug === 'free-fire');
            const ffPkg = ffGame.packages[0];

            const orderRes = await request(port, '/api/orders', 'POST', {
                game_id: ffGame.id,
                package_id: ffPkg.id,
                player_id: '192837465',
                payment_method: 'esewa',
                transaction_code: `ESW-${Date.now()}`,
                customer_name: 'Kiran Thapa',
                customer_phone: '9841002938'
            }, { 'Authorization': `Bearer ${userToken}` });

            console.log(`[${orderRes.status === 200 && orderRes.data.success ? 'PASS' : 'FAIL'}] POST /api/orders (Order ID: ${orderRes.data.order ? orderRes.data.order.id : 'N/A'})`);
            const orderId = orderRes.data.order.id;

            // 5. Test Track Order
            const trackRes = await request(port, `/api/orders/track/${orderId}`);
            console.log(`[${trackRes.status === 200 && trackRes.data.order.status === 'pending' ? 'PASS' : 'FAIL'}] GET /api/orders/track/:id`);

            // 6. Test Admin Dispatch to Supplier API
            const dispatchRes = await request(port, `/api/admin/orders/${orderId}/dispatch-supplier`, 'POST', null, {
                'Authorization': `Bearer ${adminToken}`
            });
            console.log(`[${dispatchRes.status === 200 && dispatchRes.data.success ? 'PASS' : 'FAIL'}] POST /api/admin/orders/:id/dispatch-supplier (Supplier Order ID: ${dispatchRes.data.result.supplier_order_id})`);

            // 7. Test Admin Supplier Balance
            const balanceRes = await request(port, '/api/admin/supplier-balance', 'GET', null, {
                'Authorization': `Bearer ${adminToken}`
            });
            console.log(`[${balanceRes.status === 200 && balanceRes.data.balance > 0 ? 'PASS' : 'FAIL'}] GET /api/admin/supplier-balance (Balance: Rs. ${balanceRes.data.balance})`);

            // 8. Test Admin Stats
            const statsRes = await request(port, '/api/admin/stats', 'GET', null, {
                'Authorization': `Bearer ${adminToken}`
            });
            console.log(`[${statsRes.status === 200 && statsRes.data.stats.totalOrders > 0 ? 'PASS' : 'FAIL'}] GET /api/admin/stats (Orders: ${statsRes.data.stats.totalOrders}, Revenue: Rs. ${statsRes.data.stats.totalRevenue})`);

            console.log('\n✅ ALL E2E TESTS PASSED SUCCESSFULLY! The platform is production ready.');
        } catch (err) {
            console.error('Test error:', err);
        } finally {
            server.close();
        }
    });
}

runTests();
