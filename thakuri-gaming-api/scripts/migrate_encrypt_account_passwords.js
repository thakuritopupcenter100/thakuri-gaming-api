'use strict';

require('dotenv').config({ path: require('node:path').resolve(__dirname, '../.env') });

const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
const { Order } = require('../database/db');
const { encryptSecret, isEncryptedSecret } = require('../utils/fieldCrypto');

function parseArgs(argv = process.argv.slice(2)) {
    const apply = argv.includes('--apply');
    const dryRun = !apply;
    const offline = argv.includes('--offline');
    const snapIdx = argv.indexOf('--snapshot');
    const snapshotPath = snapIdx !== -1 && argv[snapIdx + 1]
        ? path.resolve(argv[snapIdx + 1])
        : path.resolve(__dirname, '../backups/pre-test-orders-cleanup-2026-12-26_200556/db/orders.json');
    const targetIdx = argv.indexOf('--target-db');
    const targetDb = targetIdx !== -1 && argv[targetIdx + 1] ? String(argv[targetIdx + 1]).trim() : '';

    return { apply, dryRun, offline, snapshotPath, targetDb };
}

function summarizeOrders(orders) {
    let totalOrders = 0;
    let withoutPassword = 0;
    let alreadyEncrypted = 0;
    let needsEncryption = 0;
    const targetOrderIds = [];

    for (const o of orders) {
        totalOrders += 1;
        const pw = o?.account_password;
        if (pw === null || pw === undefined || String(pw).trim() === '') {
            withoutPassword += 1;
            continue;
        }
        if (isEncryptedSecret(pw)) {
            alreadyEncrypted += 1;
            continue;
        }
        needsEncryption += 1;
        targetOrderIds.push(o.id);
    }

    return {
        totalOrders,
        withoutPassword,
        alreadyEncrypted,
        needsEncryption,
        targetOrderIds
    };
}

async function runMigration(argv = process.argv.slice(2)) {
    const { apply, dryRun, offline, snapshotPath, targetDb } = parseArgs(argv);

    if (offline) {
        if (!dryRun) {
            throw new Error('SAFETY ABORT: --offline cannot be combined with --apply.');
        }
        const raw = fs.readFileSync(snapshotPath, 'utf8');
        const orders = JSON.parse(raw);
        if (!Array.isArray(orders)) {
            throw new Error('Snapshot JSON must be an array of orders.');
        }
        const summary = summarizeOrders(orders);
        return {
            success: true,
            mode: 'offline-dry-run',
            writes_performed: 0,
            snapshot_path: snapshotPath,
            ...summary
        };
    }

    const uri = process.env.MONGODB_URI || '';
    if (!uri) {
        throw new Error('MONGODB_URI is required for live/DB migration.');
    }
    if (apply && !targetDb) {
        throw new Error('SAFETY ABORT: --apply requires explicit --target-db <db_name>.');
    }

    await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
    try {
        const connectedDb = mongoose.connection?.db?.databaseName || '';
        if (targetDb && connectedDb !== targetDb) {
            throw new Error(`SAFETY ABORT: Connected DB "${connectedDb}" does not match --target-db "${targetDb}".`);
        }

        const orders = await Order.find({
            account_password: { $exists: true, $ne: null, $ne: '' }
        }).select('id account_password').lean();

        const summary = summarizeOrders(orders);
        let updatedCount = 0;

        if (apply && summary.needsEncryption > 0) {
            // Verify key is configured before writing
            for (const o of orders) {
                if (!o.account_password || isEncryptedSecret(o.account_password)) continue;
                const encrypted = encryptSecret(o.account_password);
                const res = await Order.updateOne(
                    { id: o.id, account_password: o.account_password },
                    { $set: { account_password: encrypted } }
                );
                if (res.modifiedCount > 0) updatedCount += 1;
            }
        }

        return {
            success: true,
            mode: dryRun ? 'db-dry-run' : 'db-apply',
            connected_db: connectedDb,
            writes_performed: updatedCount,
            ...summary
        };
    } finally {
        await mongoose.disconnect();
    }
}

if (require.main === module) {
    runMigration()
        .then(res => {
            console.log(JSON.stringify(res, null, 2));
            process.exit(0);
        })
        .catch(err => {
            console.error('Migration error:', err.message);
            process.exit(1);
        });
}

module.exports = { parseArgs, summarizeOrders, runMigration };
