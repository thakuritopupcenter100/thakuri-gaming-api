/**
 * Automated End-to-End System Verification for THAKURI TOPUP CENTER100
 */
const http = require('http');

async function runTests() {
    console.log('====================================================');
    console.log('🚀 STARTING THAKURI TOPUP CENTER100 VERIFICATION');
    console.log('====================================================\n');

    // Start Express app on test port
    const app = require('express')();
    const cors = require('cors');
    const path = require('node:path');
    const fs = require('node:fs');

    app.use(cors());
    app.use(require('express').json());
    app.use(require('express').urlencoded({ extended: true }));

    const authRoutes = require('./routes/auth');
    const gamesRoutes = require('./routes/games');
    const ordersRoutes = require('./routes/orders');
    const paymentRoutes = require('./routes/payment');
    const adminRoutes = require('./routes/admin');

    app.use('/api/auth', authRoutes);
    app.use('/api/games', gamesRoutes);
    app.use('/api/orders', ordersRoutes);
    app.use('/api/payment', paymentRoutes);
    app.use('/api/admin', adminRoutes);

    const TEST_PORT = 3105;
    const server = app.listen(TEST_PORT);

    let passed = 0;
    let failed = 0;

    function assert(condition, message) {
        if (condition) {
            console.log(`✅ PASS: ${message}`);
            passed++;
        } else {
            console.error(`❌ FAIL: ${message}`);
            failed++;
        }
    }

    try {
        const baseUrl = `http://localhost:${TEST_PORT}`;

        // 1. Test Admin Login
        console.log('--- 1. Testing Admin Authentication ---');
        const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'admin@thakuri.com', password: 'Admin@12345' })
        });
        const adminLoginData = await adminLoginRes.json();
        assert(adminLoginData.success === true, 'Admin login succeeded');
        assert(adminLoginData.user.role === 'admin', 'Admin user has role=admin');
        const adminToken = adminLoginData.token;

        // 2. Test User Registration & Login
        console.log('\n--- 2. Testing Customer Registration & Login ---');
        const uniqueEmail = `testuser_${Date.now()}@gmail.com`;
        const regRes = await fetch(`${baseUrl}/api/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: 'Kiran Thapa',
                email: uniqueEmail,
                phone: '9841000111',
                password: 'Password123'
            })
        });
        const regData = await regRes.json();
        assert(regData.success === true, 'Customer registered successfully');
        const userToken = regData.token;

        // 3. Test Games and Packages Listing
        console.log('\n--- 3. Testing Games & Packages Section ---');
        const gamesRes = await fetch(`${baseUrl}/api/games`);
        const gamesData = await gamesRes.json();
        assert(gamesData.success === true, 'Games API responded successfully');
        assert(gamesData.games && gamesData.games.length >= 5, `Games catalog has ${gamesData.games.length} games`);

        const freefire = gamesData.games.find(g => g.slug === 'free-fire');
        assert(freefire !== undefined, 'Free Fire game exists in catalog');
        assert(freefire.packages && freefire.packages.length > 0, `Free Fire has ${freefire.packages.length} top-up packages`);

        const pubg = gamesData.games.find(g => g.slug === 'pubg-mobile');
        assert(pubg !== undefined, 'PUBG Mobile exists');

        const mlbb = gamesData.games.find(g => g.slug === 'mobile-legends');
        assert(mlbb !== undefined && mlbb.requires_server_id === 1, 'Mobile Legends requires Server/Zone ID');

        // 4. Test Payment Accounts API
        console.log('\n--- 4. Testing Payment Gateways ---');
        const payRes = await fetch(`${baseUrl}/api/payment/accounts`);
        const payData = await payRes.json();
        assert(payData.success === true, 'Payment accounts returned');
        assert(payData.accounts.some(a => a.id === 'esewa'), 'eSewa account exists');
        assert(payData.accounts.some(a => a.id === 'khalti'), 'Khalti account exists');
        assert(payData.accounts.some(a => a.id === 'bank_transfer'), 'Mobile Banking / Fonepay account exists');

        // 5. Test Payment Verification
        console.log('\n--- 5. Testing Payment Verification ---');
        const testTxn = `TEST-TXN-${Date.now()}`;
        const verifyRes = await fetch(`${baseUrl}/api/payment/verify`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ transaction_code: testTxn })
        });
        const verifyData = await verifyRes.json();
        assert(verifyData.success === true && verifyData.verified === true, 'Transaction code verification passed');

        // 6. Test Placing an Order
        console.log('\n--- 6. Testing Order Placement ---');
        const testPkg = freefire.packages[0];
        const orderRes = await fetch(`${baseUrl}/api/orders`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${userToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                game_id: freefire.id,
                package_id: testPkg.id,
                player_id: '1982736452',
                server_id: '',
                payment_method: 'esewa',
                transaction_code: testTxn,
                customer_name: 'Kiran Thapa',
                customer_phone: '9841000111'
            })
        });
        const orderData = await orderRes.json();
        assert(orderData.success === true, `Order created successfully: ${orderData.order ? orderData.order.id : 'N/A'}`);
        const createdOrderId = orderData.order.id;

        // 7. Test Public Order Tracking
        console.log('\n--- 7. Testing Public Order Tracking ---');
        const trackRes = await fetch(`${baseUrl}/api/orders/track/${createdOrderId}`);
        const trackData = await trackRes.json();
        assert(trackData.success === true, 'Track order by ID succeeded');
        assert(trackData.order.id === createdOrderId, 'Tracked order matches created order');
        assert(trackData.order.status === 'pending', 'Initial order status is pending');

        // 8. Test Admin Dashboard Stats & Orders
        console.log('\n--- 8. Testing Admin Dashboard & Order Management ---');
        const statsRes = await fetch(`${baseUrl}/api/admin/stats`, {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const statsData = await statsRes.json();
        assert(statsData.success === true, 'Admin stats retrieved');
        assert(statsData.stats.totalOrders > 0, `Stats show ${statsData.stats.totalOrders} total orders`);

        // 9. Admin Status Update (pending -> processing -> completed)
        console.log('\n--- 9. Testing Order Status Transitions ---');
        const statusRes = await fetch(`${baseUrl}/api/admin/orders/${createdOrderId}/status`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${adminToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ status: 'processing', admin_notes: 'Payment verified on eSewa' })
        });
        const statusData = await statusRes.json();
        assert(statusData.success === true, 'Admin updated status to processing');

        // 10. Admin Supplier API Dispatch
        console.log('\n--- 10. Testing Gaming Supplier API Integration ---');
        const supplierBalanceRes = await fetch(`${baseUrl}/api/admin/supplier-balance`, {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const supplierBalanceData = await supplierBalanceRes.json();
        assert(supplierBalanceData.success === true, `Supplier balance retrieved: ${supplierBalanceData.currency} ${supplierBalanceData.balance}`);

        const dispatchRes = await fetch(`${baseUrl}/api/admin/orders/${createdOrderId}/dispatch-supplier`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const dispatchData = await dispatchRes.json();
        assert(dispatchData.success === true, 'Order dispatched via Gaming Supplier API');
        assert(dispatchData.order.status === 'completed', 'Order status automatically updated to completed after dispatch');
        assert(dispatchData.order.supplier_status === 'SUCCESS', 'Supplier status is SUCCESS');

        // 11. Customer Order History
        console.log('\n--- 11. Testing Customer My Orders History ---');
        const myOrdersRes = await fetch(`${baseUrl}/api/orders/my-orders`, {
            headers: { 'Authorization': `Bearer ${userToken}` }
        });
        const myOrdersData = await myOrdersRes.json();
        assert(myOrdersData.success === true, 'Customer order history retrieved');
        assert(myOrdersData.orders.some(o => o.id === createdOrderId), 'Customer order appears in their history');

        console.log('\n====================================================');
        console.log(`TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
        console.log('====================================================');

    } catch (err) {
        console.error('Fatal test error:', err);
    } finally {
        server.close();
    }
}

runTests();
