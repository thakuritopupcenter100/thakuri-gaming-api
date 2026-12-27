/**
 * Background Matrix Order Status Sync Runner (Strictly Read-Only Matrix GET)
 *
 * Safety Guarantees:
 * - Forces MATRIX_ALLOW_LIVE=false and MATRIX_AUTO_DISPATCH=false.
 * - Never calls order-dispatch functions or POST /orders.
 * - Uses MongoDB DistributedLock via supplierService.pollDelayedOrders().
 * - Never prints secrets or connection strings.
 */
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

// Hard safety lock: disable live dispatch and auto-dispatch in this background sync process
process.env.MATRIX_ALLOW_LIVE = 'false';
process.env.MATRIX_AUTO_DISPATCH = 'false';

const mongoose = require('mongoose');
const { connectDB } = require('../database/db');
const supplierService = require('../services/supplier_service');

async function runSync() {
    if (!process.env.MONGODB_URI) {
        throw new Error('MONGODB_URI is not configured.');
    }

    await connectDB({ skipSeed: true });
    const minAgeMs = Number(process.env.MATRIX_SYNC_MIN_AGE_MS || 60 * 1000);
    const limit = Number(process.env.MATRIX_SYNC_LIMIT || 20);

    const summary = await supplierService.pollDelayedOrders({
        minAgeMs: Number.isFinite(minAgeMs) ? minAgeMs : 60 * 1000,
        limit: Number.isFinite(limit) ? limit : 20
    });

    console.log(JSON.stringify({
        ok: true,
        read_only_sync: true,
        matrix_allow_live: process.env.MATRIX_ALLOW_LIVE,
        matrix_auto_dispatch: process.env.MATRIX_AUTO_DISPATCH,
        ...summary
    }, null, 2));
}

if (require.main === module) {
    runSync()
        .then(async () => {
            await mongoose.disconnect().catch(() => {});
            process.exit(0);
        })
        .catch(async (err) => {
            console.error(JSON.stringify({
                ok: false,
                error: err?.message || 'Background status sync failed.'
            }));
            await mongoose.disconnect().catch(() => {});
            process.exit(1);
        });
}

module.exports = { runSync };
