'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { spawn } = require('node:child_process');

const EXPECTED_URI = 'mongodb://127.0.0.1:27017/thakuri_isolated_integration_test';
const EXPECTED_HOST = '127.0.0.1';
const EXPECTED_DB = 'thakuri_isolated_integration_test';

function stripSensitiveEnv() {
    for (const key of Object.keys(process.env)) {
        if (
            key === 'MONGODB_URI' ||
            key === 'CRON_SECRET' ||
            key === 'JWT_SECRET' ||
            key.startsWith('MATRIX_')
        ) {
            delete process.env[key];
        }
    }
    process.env.MATRIX_ALLOW_LIVE = 'false';
    process.env.MATRIX_AUTO_DISPATCH = 'false';
}

// Strip any inherited Production or secret env vars before importing app modules
stripSensitiveEnv();
process.env.NODE_ENV = 'test';

if (process.env.TEST_MONGODB_URI !== EXPECTED_URI) {
    throw new Error('SAFETY ABORT: TEST_MONGODB_URI must match the exact isolated local test URI.');
}

// Prevent dotenv in db.js from reloading any local .env file
const dotenv = require('dotenv');
dotenv.config = () => ({ parsed: {} });

const mongoose = require('mongoose');
const { Order, WebhookEvent, DistributedLock } = require('../database/models');
const supplierService = require('../services/supplier_service');

// Re-strip after importing supplier_service.js (defensive double guard)
stripSensitiveEnv();

// Generate ephemeral in-memory webhook signing key (never hardcoded, never logged)
const EPHEMERAL_WEBHOOK_SECRET = crypto.randomBytes(24).toString('hex');
process.env.MATRIX_WEBHOOK_SECRET = EPHEMERAL_WEBHOOK_SECRET;

function assertIsolatedDb() {
    if (
        mongoose.connection.readyState !== 1 ||
        mongoose.connection.host !== EXPECTED_HOST ||
        mongoose.connection.name !== EXPECTED_DB
    ) {
        throw new Error('SAFETY ABORT: Not connected to exact isolated test database.');
    }
}

function blockExternalMatrixHttp() {
    const blocked = async () => {
        throw new Error('SAFETY ABORT: Outbound Matrix HTTP is blocked in isolated tests.');
    };
    supplierService._makeRequest = blocked;
    supplierService._matrixRequest = blocked;
    supplierService._matrixReadOnlyGet = blocked;
}

function spawnWorker(args, timeoutMs = 15000) {
    const workerPath = path.join(__dirname, 'helpers', 'lock_worker.js');
    // Explicit minimal environment — never spreads process.env
    const minimalEnv = {
        PATH: process.env.PATH || '',
        NODE_ENV: 'test',
        TEST_MONGODB_URI: EXPECTED_URI,
        MATRIX_ALLOW_LIVE: 'false',
        MATRIX_AUTO_DISPATCH: 'false'
    };

    const child = spawn(process.execPath, [workerPath, ...args], {
        env: minimalEnv,
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';
    const lineWaiters = [];
    child.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
        for (let i = lineWaiters.length - 1; i >= 0; i--) {
            const waiter = lineWaiters[i];
            if (stdout.includes(waiter.marker)) {
                clearTimeout(waiter.timer);
                lineWaiters.splice(i, 1);
                waiter.resolve();
            }
        }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });

    function failWaiters(err) {
        while (lineWaiters.length > 0) {
            const waiter = lineWaiters.pop();
            clearTimeout(waiter.timer);
            waiter.reject(err);
        }
    }

    function waitForLine(marker, waitMs = 10000) {
        if (stdout.includes(marker)) {
            return Promise.resolve();
        }
        if (child.exitCode !== null) {
            return Promise.reject(new Error(`Worker exited (code ${child.exitCode}) before emitting "${marker}"`));
        }
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                const idx = lineWaiters.indexOf(waiter);
                if (idx !== -1) lineWaiters.splice(idx, 1);
                reject(new Error(`Timed out waiting for worker signal "${marker}" after ${waitMs}ms`));
            }, waitMs);
            const waiter = { marker, timer, resolve, reject };
            lineWaiters.push(waiter);
        });
    }

    function sendRelease() {
        if (child.stdin && !child.stdin.destroyed) {
            child.stdin.write('RELEASE\n');
            child.stdin.end();
        }
    }

    let timer = null;
    const promise = new Promise((resolve, reject) => {
        timer = setTimeout(() => {
            child.kill('SIGTERM');
            const timeoutErr = new Error(`Worker timed out after ${timeoutMs}ms`);
            failWaiters(timeoutErr);
            reject(timeoutErr);
        }, timeoutMs);

        child.on('error', (err) => {
            clearTimeout(timer);
            failWaiters(err);
            reject(err);
        });

        child.on('close', (code) => {
            clearTimeout(timer);
            if (code !== 0) {
                const exitErr = new Error(`Worker exited with code ${code}: ${stderr.trim()}`);
                failWaiters(exitErr);
                return reject(exitErr);
            }
            failWaiters(new Error('Worker exited before emitting expected signal'));
            const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
            const last = lines[lines.length - 1] || '';
            try {
                resolve(JSON.parse(last));
            } catch {
                reject(new Error(`Worker returned non-JSON output: ${last}`));
            }
        });
    });

    return { child, promise, waitForLine, sendRelease };
}

function makeOrderDoc(overrides) {
    return {
        id: overrides.id,
        game_id: 1,
        game_name: 'Isolated Test Game',
        package_id: 1,
        package_name: 'Isolated Test Package',
        amount_currency: 'Credits',
        price: 100,
        expected_amount: 100,
        player_id: '100001',
        payment_method: 'esewa',
        payment_verified: overrides.payment_verified ?? 'verified',
        status: overrides.status ?? 'processing',
        supplier_provider: 'matrix',
        supplier_order_id: overrides.supplier_order_id ?? null,
        supplier_status: overrides.supplier_status ?? 'PROCESSING',
        supplier_idempotency_key: overrides.supplier_idempotency_key ?? null,
        updated_at: overrides.updated_at ?? new Date(Date.now() - 10 * 60 * 1000)
    };
}

(async () => {
    blockExternalMatrixHttp();
    await mongoose.connect(EXPECTED_URI, { serverSelectionTimeoutMS: 5000 });
    assertIsolatedDb();

    const results = [];
    const activeChildren = new Set();

    async function run(name, fn) {
        assertIsolatedDb();
        await fn();
        results.push({ test: name, status: 'PASS' });
    }

    try {
        // 1. Verify unique indexes exist in real MongoDB 7
        await run('Unique indexes synced and verified', async () => {
            assertIsolatedDb();
            await WebhookEvent.syncIndexes();
            await DistributedLock.syncIndexes();
            await Order.syncIndexes();

            assertIsolatedDb();
            const whIdx = await WebhookEvent.collection.indexes();
            const lockIdx = await DistributedLock.collection.indexes();
            const orderIdx = await Order.collection.indexes();

            const eventIdIdx = whIdx.find((i) => i.key && i.key.event_id === 1 && i.unique === true);
            const lockKeyIdx = lockIdx.find((i) => i.key && i.key.key === 1 && i.unique === true);
            const idemIdx = orderIdx.find((i) => i.name === 'supplier_idempotency_key_unique' && i.unique === true);

            assert.ok(eventIdIdx, 'WebhookEvent.event_id unique index missing');
            assert.ok(lockKeyIdx, 'DistributedLock.key unique index missing');
            assert.ok(idemIdx, 'Order.supplier_idempotency_key_unique index missing');
        });

        // 2. Real MongoDB E11000 checks for WebhookEvent, DistributedLock, and Order
        await run('Duplicate-key E11000 enforced on all 3 unique indexes', async () => {
            assertIsolatedDb();
            await WebhookEvent.create({ event_id: 'evt-dup-check-1', outcome: 'received' });
            let whErrCode = null;
            try {
                await WebhookEvent.create({ event_id: 'evt-dup-check-1', outcome: 'received' });
            } catch (err) {
                whErrCode = err.code;
            }
            assert.equal(whErrCode, 11000);

            assertIsolatedDb();
            await DistributedLock.create({ key: 'lock-dup-check-1', owner: 'owner-a', locked_until: new Date(Date.now() + 60000) });
            let lockErrCode = null;
            try {
                await DistributedLock.create({ key: 'lock-dup-check-1', owner: 'owner-b', locked_until: new Date(Date.now() + 60000) });
            } catch (err) {
                lockErrCode = err.code;
            }
            assert.equal(lockErrCode, 11000);

            assertIsolatedDb();
            await Order.create(makeOrderDoc({ id: 'TK-IDEM-1', supplier_idempotency_key: 'thakuri-idem-1' }));
            let orderErrCode = null;
            try {
                await Order.create(makeOrderDoc({ id: 'TK-IDEM-2', supplier_idempotency_key: 'thakuri-idem-1' }));
            } catch (err) {
                orderErrCode = err.code;
            }
            assert.equal(orderErrCode, 11000);

            // Partial index must allow multiple null keys
            assertIsolatedDb();
            await Order.create(makeOrderDoc({ id: 'TK-NULL-1', supplier_idempotency_key: null }));
            await Order.create(makeOrderDoc({ id: 'TK-NULL-2', supplier_idempotency_key: null }));
        });

        // 3. Deterministic multi-process DistributedLock contention (2 separate Node.js processes)
        await run('Multi-process DistributedLock allows only 1 winner', async () => {
            assertIsolatedDb();
            await Order.create(makeOrderDoc({
                id: 'TK-MP-1',
                supplier_order_id: 'MAT-MP-1',
                supplier_status: 'PROCESSING',
                supplier_idempotency_key: 'thakuri-TK-MP-1'
            }));

            const lockKey = 'matrix_mp_contention_test';
            const wA = spawnWorker(['hold-signal', lockKey, '10000'], 15000);
            // Prevent UnhandledPromiseRejection if waitForLine() fails and cleanup terminates Worker A
            wA.promise.catch(() => {});
            activeChildren.add(wA.child);
            let wB = null;
            let resA;
            let resB;
            try {
                // Wait deterministically until Worker A confirms it holds the lock
                await wA.waitForLine('LOCK_ACQUIRED', 10000);

                // Start Worker B only while Worker A actively holds the lock
                wB = spawnWorker(['poll', lockKey, '50'], 10000);
                activeChildren.add(wB.child);
                resB = await wB.promise;
                assert.equal(resB.skipped, true);

                // Only after Worker B confirms it was skipped, release Worker A
                wA.sendRelease();
                resA = await wA.promise;
            } finally {
                if (wA.child.exitCode === null) {
                    wA.sendRelease();
                    wA.child.kill('SIGTERM');
                }
                activeChildren.delete(wA.child);
                if (wB) {
                    if (wB.child.exitCode === null) wB.child.kill('SIGTERM');
                    activeChildren.delete(wB.child);
                }
            }

            assert.equal(resA.skipped, false);
            assert.equal(resB.skipped, true);
            assert.notEqual(resA.pid, resB.pid);

            assertIsolatedDb();
            const lockAfter = await DistributedLock.findOne({ key: lockKey }).lean();
            assert.equal(lockAfter.owner, null);
            assert.equal(lockAfter.locked_until, null);
        });

        // 4. Stale owner cannot release active lock, expired lease recovers
        await run('Stale owner release blocked and expired lease recovers', async () => {
            const lockKey = 'matrix_lease_recovery_test';
            assertIsolatedDb();
            await DistributedLock.create({
                key: lockKey,
                owner: 'active-owner-123',
                locked_until: new Date(Date.now() + 60000)
            });

            const staleWorker = spawnWorker(['stale-release', lockKey]);
            activeChildren.add(staleWorker.child);
            try {
                await staleWorker.promise;
            } finally {
                if (staleWorker.child.exitCode === null) staleWorker.child.kill('SIGTERM');
                activeChildren.delete(staleWorker.child);
            }

            assertIsolatedDb();
            const stillLocked = await DistributedLock.findOne({ key: lockKey }).lean();
            assert.equal(stillLocked.owner, 'active-owner-123');

            // Expire lease and confirm a new worker recovers it
            assertIsolatedDb();
            await DistributedLock.updateOne(
                { key: lockKey },
                { $set: { locked_until: new Date(Date.now() - 1000) } }
            );

            const recoveryWorker = spawnWorker(['poll', lockKey, '50']);
            activeChildren.add(recoveryWorker.child);
            let recRes;
            try {
                recRes = await recoveryWorker.promise;
            } finally {
                if (recoveryWorker.child.exitCode === null) recoveryWorker.child.kill('SIGTERM');
                activeChildren.delete(recoveryWorker.child);
            }

            assert.equal(recRes.skipped, false);
            assertIsolatedDb();
            const released = await DistributedLock.findOne({ key: lockKey }).lean();
            assert.equal(released.owner, null);
            assert.equal(released.locked_until, null);
        });

        // 5. Concurrent webhook event deduplication (5 parallel calls with same event ID)
        await run('Concurrent webhook deduplication records exactly 1 event', async () => {
            assertIsolatedDb();
            await Order.create(makeOrderDoc({
                id: 'TK-WH-1',
                supplier_order_id: 'MAT-WH-1',
                supplier_status: 'PROCESSING',
                supplier_idempotency_key: 'thakuri-TK-WH-1'
            }));

            const eventId = 'evt_concurrent_dedup_1';
            const payload = {
                id: eventId,
                type: 'order.processing',
                created_at: new Date().toISOString(),
                data: {
                    order_id: 'MAT-WH-1',
                    client_order_id: 'thakuri-TK-WH-1',
                    status: 'PROCESSING',
                    test: true
                }
            };

            const outcomes = await Promise.all(
                Array.from({ length: 5 }, () => supplierService.handleWebhookEvent(payload, { eventIdHeader: eventId }))
            );
            const updatedCount = outcomes.filter((o) => o.updated).length;
            const duplicateCount = outcomes.filter((o) => o.duplicate).length;
            assert.equal(updatedCount, 1);
            assert.equal(duplicateCount, 4);

            assertIsolatedDb();
            const persistedEvents = await WebhookEvent.countDocuments({ event_id: eventId });
            assert.equal(persistedEvents, 1);
        });

        console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
    } finally {
        for (const child of activeChildren) {
            if (child.exitCode === null) {
                child.kill('SIGTERM');
            }
        }
        activeChildren.clear();

        if (mongoose.connection.readyState === 1) {
            assertIsolatedDb();
            await mongoose.connection.dropDatabase();
            await mongoose.disconnect();
        }
    }
})().catch((err) => {
    console.error('MONGO_INTEGRATION_TEST_FAILED:', err.message);
    process.exit(1);
});
