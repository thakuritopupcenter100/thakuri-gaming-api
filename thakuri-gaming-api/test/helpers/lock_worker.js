'use strict';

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

// Ensure no inherited Production or secret env vars can be read
stripSensitiveEnv();

if (process.env.TEST_MONGODB_URI !== EXPECTED_URI) {
    throw new Error('SAFETY ABORT: TEST_MONGODB_URI must match the exact isolated local test URI.');
}

// Prevent dotenv in db.js from reloading any local .env file
const dotenv = require('dotenv');
dotenv.config = () => ({ parsed: {} });

const mongoose = require('mongoose');
const { Order, DistributedLock } = require('../../database/models');
const supplierService = require('../../services/supplier_service');

// Re-strip after importing supplier_service.js (defensive double guard)
stripSensitiveEnv();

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

(async () => {
    blockExternalMatrixHttp();
    await mongoose.connect(EXPECTED_URI, { serverSelectionTimeoutMS: 5000 });
    assertIsolatedDb();

    // Verify models use the isolated mongoose connection
    assertIsolatedDb();
    void Order;
    void DistributedLock;

    const mode = process.argv[2] || 'poll';
    const lockKey = process.argv[3] || 'matrix_delayed_order_polling';
    const holdMs = Number(process.argv[4] || 400);

    try {
        if (mode === 'stale-release') {
            assertIsolatedDb();
            await supplierService._releaseDistributedLock(lockKey, 'wrong-stale-owner');
            console.log(JSON.stringify({ pid: process.pid, mode, released_attempt: true }));
            return;
        }

        if (mode === 'hold-signal') {
            let signaled = false;
            supplierService.checkOrderStatus = async () => {
                if (!signaled) {
                    signaled = true;
                    console.log('LOCK_ACQUIRED');
                    await new Promise((resolve) => {
                        const timer = setTimeout(resolve, holdMs);
                        process.stdin.resume();
                        process.stdin.on('data', (chunk) => {
                            if (chunk.toString('utf8').includes('RELEASE')) {
                                clearTimeout(timer);
                                resolve();
                            }
                        });
                        process.stdin.once('end', () => {
                            clearTimeout(timer);
                            resolve();
                        });
                    });
                }
                return { success: true, status: 'PROCESSING' };
            };
        } else {
            // Mock checkOrderStatus so zero network requests ever occur
            supplierService.checkOrderStatus = async () => {
                await new Promise((resolve) => setTimeout(resolve, holdMs));
                return { success: true, status: 'PROCESSING' };
            };
        }

        assertIsolatedDb();
        const result = await supplierService.pollDelayedOrders({
            minAgeMs: 2 * 60 * 1000,
            maxAgeMs: 48 * 60 * 60 * 1000,
            limit: 10,
            leaseMs: 15000,
            lockKey
        });

        console.log(JSON.stringify({
            pid: process.pid,
            mode,
            skipped: Boolean(result.skipped),
            checked: result.checked || 0,
            updated: result.updated || 0,
            errors: result.errors || 0
        }));
    } finally {
        await mongoose.disconnect().catch(() => {});
    }
})().catch((err) => {
    console.error('LOCK_WORKER_ERROR:', err.message);
    process.exit(1);
});
