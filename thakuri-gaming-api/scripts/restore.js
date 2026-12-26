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

const models = require('../database/models');

const COLLECTIONS = [
    { name: 'counters', modelKey: 'Counter' },
    { name: 'users', modelKey: 'User' },
    { name: 'games', modelKey: 'Game' },
    { name: 'packages', modelKey: 'Package' },
    { name: 'orders', modelKey: 'Order' },
    { name: 'paymentaccounts', modelKey: 'PaymentAccount' },
    { name: 'suppliersettings', modelKey: 'SupplierSettings' },
    { name: 'sitesettings', modelKey: 'SiteSettings' },
    { name: 'media', modelKey: 'Media' },
    { name: 'webhookevents', modelKey: 'WebhookEvent' },
    { name: 'distributedlocks', modelKey: 'DistributedLock' },
    { name: 'passwordaccessrequests', modelKey: 'PasswordAccessRequest' },
    { name: 'passwordaccessaudits', modelKey: 'PasswordAccessAudit' }
];

const ALLOWED_TARGET_DB = 'thakuri_gaming_preview_test';

function parseArgs(argv) {
    const args = { from: null, confirm: false, overwriteUploads: false, targetDb: '' };
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--from' && argv[i + 1]) {
            args.from = argv[++i];
        } else if (argv[i] === '--confirm') {
            args.confirm = true;
        } else if (argv[i] === '--overwrite-uploads') {
            args.overwriteUploads = true;
        } else if (argv[i].startsWith('--target-db=')) {
            args.targetDb = argv[i].slice('--target-db='.length).trim();
        }
    }
    return args;
}

function extractDbNameFromUri(uri) {
    const raw = String(uri || '').trim();
    if (!raw || !/^mongodb(\+srv)?:\/\//i.test(raw)) return '';
    const withoutQuery = raw.split('?')[0].split('#')[0];
    const afterScheme = withoutQuery.replace(/^mongodb(\+srv)?:\/\//i, '');
    const slashIdx = afterScheme.indexOf('/');
    if (slashIdx === -1) return '';
    return decodeURIComponent(afterScheme.slice(slashIdx + 1).trim());
}

function assertSafeTarget({ targetDb, uri }) {
    if (targetDb !== ALLOWED_TARGET_DB) {
        throw new Error(
            `SAFETY ABORT: --target-db=${ALLOWED_TARGET_DB} is strictly required (got '${targetDb || '(missing)'}').`
        );
    }
    const uriDb = extractDbNameFromUri(uri);
    if (uriDb !== ALLOWED_TARGET_DB) {
        throw new Error(
            `SAFETY ABORT: MONGODB_URI database must strictly equal '${ALLOWED_TARGET_DB}' (got '${uriDb || '(missing/invalid)'}').`
        );
    }
}

function assertConnectedDbName(connection) {
    const actual = String(connection?.name || '').trim();
    if (actual !== ALLOWED_TARGET_DB) {
        throw new Error(
            `SAFETY ABORT: Connected MongoDB database '${actual || '(unknown)'}' does not match required '${ALLOWED_TARGET_DB}'. Refusing to continue.`
        );
    }
}

function deserializeDocs(collectionName, docs) {
    if (!Array.isArray(docs)) return [];
    if (collectionName !== 'media') return docs;
    return docs.map((doc) => {
        if (!doc || doc.data === undefined || doc.data === null) return doc;
        if (typeof doc.data === 'object' && typeof doc.data.__bufferBase64 === 'string') {
            return { ...doc, data: Buffer.from(doc.data.__bufferBase64, 'base64') };
        }
        if (typeof doc.data === 'object' && doc.data.type === 'Buffer' && Array.isArray(doc.data.data)) {
            return { ...doc, data: Buffer.from(doc.data.data) };
        }
        return doc;
    });
}

async function runRestore(options = {}) {
    const parsed = options.from !== undefined ? options : parseArgs(options.argv || process.argv.slice(2));
    const { from, confirm = false, overwriteUploads = false, targetDb = '' } = parsed;
    if (!from) {
        throw new Error(`Usage: node scripts/restore.js --from <backup-dir> --target-db=${ALLOWED_TARGET_DB} [--confirm] [--overwrite-uploads]`);
    }

    const apiRoot = options.apiRoot || path.join(__dirname, '..');
    const targetModels = options.models || models;
    const skipConnect = Boolean(options.skipConnect);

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
        return { dryRun: true, backupDir, summary, restored: {}, uploadsCopied: 0 };
    }

    if (!skipConnect) {
        const uri = options.uri || process.env.MONGODB_URI;
        if (!uri) {
            throw new Error('SAFETY ABORT: MONGODB_URI is not configured.');
        }
        assertSafeTarget({ targetDb, uri });
        await mongoose.connect(uri);
        try {
            assertConnectedDbName(mongoose.connection);
        } catch (err) {
            try { await mongoose.disconnect(); } catch {}
            throw err;
        }
    }

    const restored = {};
    for (const { name, modelKey } of COLLECTIONS) {
        const model = targetModels[modelKey];
        const filePath = path.join(dbBackupDir, `${name}.json`);
        if (!model || !fs.existsSync(filePath)) continue;
        const rawDocs = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        const docs = deserializeDocs(name, rawDocs);
        await model.deleteMany({});
        if (Array.isArray(docs) && docs.length > 0) {
            await model.insertMany(docs, { ordered: false });
        }
        restored[name] = Array.isArray(docs) ? docs.length : 0;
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

    if (!skipConnect) {
        await mongoose.disconnect();
    }

    return { dryRun: false, backupDir, summary, restored, uploadsCopied: copied };
}

if (require.main === module) {
    runRestore()
        .then((res) => {
            if (res.dryRun) {
                console.log('DRY RUN (no database or file changes made). Pass --confirm to execute restore.');
                console.log('Backup source:', res.backupDir);
                console.log('Summary:', JSON.stringify(res.summary));
            } else {
                for (const [name, count] of Object.entries(res.restored)) {
                    console.log(`Restored ${name}: ${count} documents`);
                }
                console.log(`Restored uploads: ${res.uploadsCopied} files`);
            }
        })
        .catch(async (err) => {
            console.error('Restore failed:', err.message);
            try { await mongoose.disconnect(); } catch {}
            process.exit(1);
        });
}

module.exports = {
    ALLOWED_TARGET_DB,
    COLLECTIONS,
    parseArgs,
    extractDbNameFromUri,
    assertSafeTarget,
    assertConnectedDbName,
    deserializeDocs,
    runRestore
};
