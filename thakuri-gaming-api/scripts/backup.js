/**
 * MongoDB & Payment Proof Uploads Backup Script
 * Usage: node scripts/backup.js
 *
 * Exports all MongoDB collections to JSON and copies all files from ./uploads
 * into a timestamped directory under ./backups/backup-<timestamp>/.
 */
const path = require('node:path');
const fs = require('node:fs');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const {
    Counter,
    User,
    Game,
    Package,
    Order,
    PaymentAccount,
    SupplierSettings,
    SiteSettings
} = require('../database/models');

const COLLECTIONS = [
    { name: 'counters', model: Counter },
    { name: 'users', model: User },
    { name: 'games', model: Game },
    { name: 'packages', model: Package },
    { name: 'orders', model: Order },
    { name: 'paymentaccounts', model: PaymentAccount },
    { name: 'suppliersettings', model: SupplierSettings },
    { name: 'sitesettings', model: SiteSettings }
];

function getTimestamp() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

async function runBackup() {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
        throw new Error('MONGODB_URI is not configured in .env');
    }

    await mongoose.connect(uri);

    const timestamp = getTimestamp();
    const apiRoot = path.join(__dirname, '..');
    const backupDir = path.join(apiRoot, 'backups', `backup-${timestamp}`);
    const dbBackupDir = path.join(backupDir, 'db');
    const uploadsBackupDir = path.join(backupDir, 'uploads');

    fs.mkdirSync(dbBackupDir, { recursive: true });
    fs.mkdirSync(uploadsBackupDir, { recursive: true });

    const counts = {};
    for (const { name, model } of COLLECTIONS) {
        const docs = await model.find({}).lean();
        counts[name] = docs.length;
        fs.writeFileSync(
            path.join(dbBackupDir, `${name}.json`),
            JSON.stringify(docs, null, 2),
            'utf8'
        );
    }

    const uploadsSrcDir = path.join(apiRoot, 'uploads');
    let uploadFilesCount = 0;
    if (fs.existsSync(uploadsSrcDir)) {
        const entries = fs.readdirSync(uploadsSrcDir, { withFileTypes: true });
        for (const entry of entries) {
            if (entry.isFile()) {
                fs.copyFileSync(
                    path.join(uploadsSrcDir, entry.name),
                    path.join(uploadsBackupDir, entry.name)
                );
                uploadFilesCount++;
            }
        }
    }

    const manifest = {
        created_at: new Date().toISOString(),
        database: mongoose.connection.name,
        collections: counts,
        uploads_count: uploadFilesCount
    };
    fs.writeFileSync(path.join(backupDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

    console.log(`Backup completed: ${backupDir}`);
    console.log('Manifest:', JSON.stringify(manifest));

    await mongoose.disconnect();
}

runBackup().catch(async (err) => {
    console.error('Backup failed:', err.message);
    try { await mongoose.disconnect(); } catch {}
    process.exit(1);
});
