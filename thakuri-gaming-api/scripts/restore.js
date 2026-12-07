/**
 * MongoDB & Payment Proof Uploads Restore Script
 * Usage:
 *   Dry-run (safe): node scripts/restore.js --from backups/backup-YYYY-MM-DD_HHMMSS
 *   Live restore:   node scripts/restore.js --from backups/backup-YYYY-MM-DD_HHMMSS --confirm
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

function parseArgs(argv) {
    const args = { from: null, confirm: false, overwriteUploads: false };
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--from' && argv[i + 1]) {
            args.from = argv[++i];
        } else if (argv[i] === '--confirm') {
            args.confirm = true;
        } else if (argv[i] === '--overwrite-uploads') {
            args.overwriteUploads = true;
        }
    }
    return args;
}

async function runRestore() {
    const { from, confirm, overwriteUploads } = parseArgs(process.argv.slice(2));
    if (!from) {
        console.error('Usage: node scripts/restore.js --from <backup-dir> [--confirm] [--overwrite-uploads]');
        process.exit(1);
    }

    const apiRoot = path.join(__dirname, '..');
    const backupDir = path.isAbsolute(from) ? from : path.join(apiRoot, from);
    const dbBackupDir = path.join(backupDir, 'db');
    const uploadsBackupDir = path.join(backupDir, 'uploads');

    if (!fs.existsSync(dbBackupDir)) {
        throw new Error(`Backup db directory not found: ${dbBackupDir}`);
    }

    const summary = { collections: {}, uploads_count: 0 };
    for (const { name } of COLLECTIONS) {
        const filePath = path.join(dbBackupDir, `${name}.json`);
        if (fs.existsSync(filePath)) {
            const docs = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            summary.collections[name] = Array.isArray(docs) ? docs.length : 0;
        }
    }

    if (fs.existsSync(uploadsBackupDir)) {
        summary.uploads_count = fs.readdirSync(uploadsBackupDir, { withFileTypes: true }).filter((e) => e.isFile()).length;
    }

    if (!confirm) {
        console.log('DRY RUN (no database or file changes made). Pass --confirm to execute restore.');
        console.log('Backup source:', backupDir);
        console.log('Summary:', JSON.stringify(summary));
        return;
    }

    const uri = process.env.MONGODB_URI;
    if (!uri) {
        throw new Error('MONGODB_URI is not configured in .env');
    }

    await mongoose.connect(uri);

    for (const { name, model } of COLLECTIONS) {
        const filePath = path.join(dbBackupDir, `${name}.json`);
        if (!fs.existsSync(filePath)) continue;
        const docs = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        await model.deleteMany({});
        if (Array.isArray(docs) && docs.length > 0) {
            await model.insertMany(docs, { ordered: false });
        }
        console.log(`Restored ${name}: ${Array.isArray(docs) ? docs.length : 0} documents`);
    }

    const uploadsDestDir = path.join(apiRoot, 'uploads');
    fs.mkdirSync(uploadsDestDir, { recursive: true });
    let copied = 0;
    if (fs.existsSync(uploadsBackupDir)) {
        const entries = fs.readdirSync(uploadsBackupDir, { withFileTypes: true });
        for (const entry of entries) {
            if (!entry.isFile()) continue;
            const dest = path.join(uploadsDestDir, entry.name);
            if (overwriteUploads || !fs.existsSync(dest)) {
                fs.copyFileSync(path.join(uploadsBackupDir, entry.name), dest);
                copied++;
            }
        }
    }
    console.log(`Restored uploads: ${copied} files`);

    await mongoose.disconnect();
}

runRestore().catch(async (err) => {
    console.error('Restore failed:', err.message);
    try { await mongoose.disconnect(); } catch {}
    process.exit(1);
});
