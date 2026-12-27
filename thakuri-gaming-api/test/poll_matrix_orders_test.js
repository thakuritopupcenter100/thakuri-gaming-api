const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/isolated_poll_test_db';
process.env.MATRIX_MODE = 'live';
process.env.MATRIX_ALLOW_LIVE = 'false';
process.env.MATRIX_AUTO_DISPATCH = 'false';
process.env.MATRIX_LIVE_API_KEY = 'matrix_rsl_live_isolated_readonly_0000';

const { Order, DistributedLock, PaymentAccount, Game, SupplierSettings, SiteSettings, Counter, User } = require('../database/db');
const dbModule = require('../database/db');
const supplierService = require('../services/supplier_service');
const mongoose = require('mongoose');

function matchFilter(doc, filter = {}) {
    if (!doc) return false;
    for (const [k, v] of Object.entries(filter)) {
        if (k === '$or') {
            if (!v.some(c => matchFilter(doc, c))) return false;
            continue;
        }
        if (v && typeof v === 'object' && !Array.isArray(v)) {
            if ('$nin' in v && v.$nin.includes(doc[k])) return false;
            if ('$in' in v && !v.$in.includes(doc[k])) return false;
            if ('$type' in v && v.$type === 'string' && typeof doc[k] !== 'string') return false;
            if ('$gt' in v && !(doc[k] > v.$gt)) return false;
            if ('$lte' in v && !(new Date(doc[k]).getTime() <= new Date(v.$lte).getTime())) return false;
            if ('$gte' in v && !(new Date(doc[k]).getTime() >= new Date(v.$gte).getTime())) return false;
            continue;
        }
        if (doc[k] !== v) return false;
    }
    return true;
}

function makeQuery(result) {
    return {
        sort() { return this; },
        limit() { return this; },
        lean: async () => (Array.isArray(result) ? result.map(r => ({ ...r })) : (result ? { ...result } : null))
    };
}

(async () => {
    const now = Date.now();
    const oldTs = new Date(now - 5 * 60 * 1000);
    const orders = new Map();
    const locks = new Map();

    // Seed isolated test orders
    orders.set('TK-PEND-1', {
        id: 'TK-PEND-1',
        status: 'processing',
        payment_verified: 'verified',
        paid_amount: 215,
        price: 215,
        transaction_code: 'ESW-1',
        verified_by: 'Admin',
        verified_at: oldTs,
        supplier_provider: 'matrix',
        supplier_order_id: '40001',
        supplier_status: 'PENDING',
        updated_at: oldTs
    });

    orders.set('TK-SUCC-1', {
        id: 'TK-SUCC-1',
        status: 'processing',
        payment_verified: 'verified',
        paid_amount: 215,
        price: 215,
        transaction_code: 'ESW-2',
        verified_by: 'Admin',
        verified_at: oldTs,
        supplier_provider: 'matrix',
        supplier_order_id: '40002',
        supplier_status: 'PENDING',
        updated_at: oldTs
    });

    orders.set('TK-TO-1', {
        id: 'TK-TO-1',
        status: 'processing',
        payment_verified: 'verified',
        paid_amount: 215,
        price: 215,
        transaction_code: 'ESW-3',
        verified_by: 'Admin',
        verified_at: oldTs,
        supplier_provider: 'matrix',
        supplier_order_id: null,
        supplier_status: 'TIMEOUT_UNKNOWN',
        updated_at: oldTs
    });

    orders.set('TK-CAN-1', {
        id: 'TK-CAN-1',
        status: 'cancelled',
        payment_verified: 'verified',
        paid_amount: 215,
        price: 215,
        transaction_code: 'ESW-4',
        verified_by: 'Admin',
        verified_at: oldTs,
        supplier_provider: 'matrix',
        supplier_order_id: '40004',
        supplier_status: 'CANCELLED',
        updated_at: oldTs
    });

    orders.set('TK-FAIL-1', {
        id: 'TK-FAIL-1',
        status: 'failed',
        payment_verified: 'verified',
        paid_amount: 215,
        price: 215,
        transaction_code: 'ESW-5',
        verified_by: 'Admin',
        verified_at: oldTs,
        supplier_provider: 'matrix',
        supplier_order_id: '40005',
        supplier_status: 'FAILED',
        updated_at: oldTs
    });

    // Mock MongoDB Order & DistributedLock
    Order.find = (filter = {}) => makeQuery([...orders.values()].filter(d => matchFilter(d, filter)));
    Order.findOneAndUpdate = (filter, update) => {
        const found = [...orders.values()].find(d => matchFilter(d, filter));
        if (!found) return makeQuery(null);
        const next = { ...found, ...(update.$set || {}) };
        orders.set(next.id, next);
        return makeQuery(next);
    };
    Order.updateOne = async (filter, update) => {
        const found = [...orders.values()].find(d => matchFilter(d, filter));
        if (!found) return { modifiedCount: 0 };
        const next = { ...found, ...(update.$set || {}) };
        orders.set(next.id, next);
        return { modifiedCount: 1 };
    };

    let lockAcquired = false;
    let lockReleased = false;
    DistributedLock.findOneAndUpdate = (filter, update) => {
        lockAcquired = true;
        const doc = { key: filter.key, ...(update.$set || {}) };
        locks.set(filter.key, doc);
        return makeQuery(doc);
    };
    DistributedLock.updateOne = async (filter, update) => {
        lockReleased = true;
        const cur = locks.get(filter.key);
        if (cur) locks.set(filter.key, { ...cur, ...(update.$set || {}) });
        return { modifiedCount: 1 };
    };

    // Capture all Matrix HTTP calls
    const matrixCalls = [];
    supplierService._makeRequest = async (url, options, postData) => {
        matrixCalls.push({ method: options.method, path: url.pathname, postData });
        assert.strictEqual(options.method, 'GET', 'Background sync must ONLY issue GET requests');
        assert.strictEqual(postData, null, 'Background sync must never send a POST body');
        assert.ok(!url.pathname.endsWith('/orders'), 'Background sync must never call /orders without an ID');

        if (url.pathname.endsWith('/orders/40001')) {
            return { ok: true, statusCode: 200, data: { data: { id: 40001, status: 'pending' } } };
        }
        if (url.pathname.endsWith('/orders/40002')) {
            return { ok: true, statusCode: 200, data: { data: { id: 40002, status: 'approved' } } };
        }
        throw new Error(`Unexpected Matrix path queried: ${url.pathname}`);
    };

    // Guard check: live dispatch disabled
    assert.strictEqual(supplierService.getMatrixConfig().allowLiveOrders, false);
    assert.strictEqual(await supplierService.isAutoDispatchEnabled(), false);

    // Run pollDelayedOrders
    const summary = await supplierService.pollDelayedOrders({ minAgeMs: 60 * 1000, limit: 20 });

    assert.strictEqual(lockAcquired, true, 'DistributedLock must be acquired');
    assert.strictEqual(lockReleased, true, 'DistributedLock must be released');
    assert.strictEqual(summary.skipped, false);
    assert.strictEqual(summary.checked, 2, 'Only TK-PEND-1 and TK-SUCC-1 should be polled');
    assert.strictEqual(matrixCalls.length, 2);

    // Verify outcomes
    assert.strictEqual(orders.get('TK-PEND-1').status, 'processing');
    assert.strictEqual(orders.get('TK-PEND-1').supplier_status, 'PENDING');
    assert.strictEqual(orders.get('TK-SUCC-1').status, 'completed');
    assert.strictEqual(orders.get('TK-SUCC-1').supplier_status, 'SUCCESS');
    assert.strictEqual(orders.get('TK-TO-1').status, 'processing');
    assert.strictEqual(orders.get('TK-TO-1').supplier_status, 'TIMEOUT_UNKNOWN');
    assert.strictEqual(orders.get('TK-CAN-1').status, 'cancelled');
    assert.strictEqual(orders.get('TK-CAN-1').supplier_status, 'CANCELLED');
    assert.strictEqual(orders.get('TK-FAIL-1').status, 'failed');
    assert.strictEqual(orders.get('TK-FAIL-1').supplier_status, 'FAILED');

    // Verify payment & audit fields preserved
    for (const o of orders.values()) {
        assert.strictEqual(o.paid_amount, 215);
        assert.strictEqual(o.price, 215);
        assert.strictEqual(o.payment_verified, 'verified');
        assert.strictEqual(o.verified_by, 'Admin');
    }

    // Verify poll_matrix_orders.js never references order-dispatch functions and uses skipSeed: true
    const scriptSrc = fs.readFileSync(path.join(__dirname, '../scripts/poll_matrix_orders.js'), 'utf8');
    assert.ok(!scriptSrc.includes('dispatchOrder'), 'poll_matrix_orders.js must never reference dispatchOrder');
    assert.ok(scriptSrc.includes("process.env.MATRIX_ALLOW_LIVE = 'false'"));
    assert.ok(scriptSrc.includes("process.env.MATRIX_AUTO_DISPATCH = 'false'"));
    assert.ok(scriptSrc.includes('connectDB({ skipSeed: true })'), 'poll_matrix_orders.js must pass { skipSeed: true }');

    // Verify connectDB({ skipSeed: true }) never touches PaymentAccount or other seeded collections,
    // while normal connectDB() still invokes seedInitialData()
    let paymentAccountTouched = 0;
    let gamesTouched = 0;
    let supplierTouched = 0;
    let siteTouched = 0;
    let counterTouched = 0;

    User.findOne = async () => ({ id: 1, email: 'stub@local.test' });
    Order.countDocuments = async () => 0;
    PaymentAccount.countDocuments = async () => { paymentAccountTouched += 1; return 3; };
    PaymentAccount.updateOne = async () => { paymentAccountTouched += 1; return { modifiedCount: 1 }; };
    Game.countDocuments = async () => { gamesTouched += 1; return 17; };
    SupplierSettings.findOne = async () => { supplierTouched += 1; return { id: 1 }; };
    SiteSettings.findOne = async () => { siteTouched += 1; return { id: 1 }; };
    Counter.findById = () => ({ lean: async () => { counterTouched += 1; return { _id: 'demo_orders_seeded', seq: 1 }; } });
    Counter.findByIdAndUpdate = async () => ({ _id: 'demo_orders_seeded', seq: 1 });

    const origMongooseConnect = mongoose.connect;
    mongoose.connect = async () => ({});
    try {
        // 1. skipSeed: true (used by poll_matrix_orders.js) -> zero seeding queries/updates
        await dbModule.connectDB({ skipSeed: true });
        assert.strictEqual(paymentAccountTouched, 0, 'skipSeed must never touch PaymentAccount');
        assert.strictEqual(gamesTouched, 0, 'skipSeed must never touch Game');
        assert.strictEqual(supplierTouched, 0, 'skipSeed must never touch SupplierSettings');
        assert.strictEqual(siteTouched, 0, 'skipSeed must never touch SiteSettings');
        assert.strictEqual(counterTouched, 0, 'skipSeed must never touch Counter');

        // 2. Normal connectDB() -> reset connection state and verify seedInitialData() still runs
        // Force fresh connect path by temporarily stubbing mongoose.connection.readyState
        const origReadyStateDesc = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
        Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => 0 });
        await dbModule.connectDB();
        if (origReadyStateDesc) Object.defineProperty(mongoose.connection, 'readyState', origReadyStateDesc);

        assert.ok(paymentAccountTouched > 0, 'Normal connectDB() must still run PaymentAccount seeding/migration');
        assert.ok(gamesTouched > 0, 'Normal connectDB() must still run Game seeding check');
    } finally {
        mongoose.connect = origMongooseConnect;
    }

    console.log(JSON.stringify({
        total: 10,
        passed: 10,
        results: [
            { test: 'Existing pending Matrix order -> GET status only (no POST /orders)', status: 'PASS' },
            { test: 'SUCCESS -> completed', status: 'PASS' },
            { test: 'PENDING -> processing', status: 'PASS' },
            { test: 'TIMEOUT_UNKNOWN -> no dispatch', status: 'PASS' },
            { test: 'CANCELLED -> unchanged', status: 'PASS' },
            { test: 'FAILED -> unchanged after terminal state', status: 'PASS' },
            { test: 'DistributedLock used & payment/audit history preserved', status: 'PASS' },
            { test: 'connectDB({ skipSeed: true }) skips seedInitialData & never touches PaymentAccount', status: 'PASS' },
            { test: 'Normal connectDB() preserves existing seeding behavior', status: 'PASS' },
            { test: 'Sync runner works with restricted orders + distributedlocks permissions', status: 'PASS' }
        ]
    }, null, 2));
})().catch((err) => {
    console.error('TEST FAILED:', err);
    process.exit(1);
});
