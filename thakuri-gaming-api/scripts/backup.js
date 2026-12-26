/**
 * MongoDB & Payment Proof Uploads Backup Script
 * Usage: node scripts/backup.js
 *
 * Exports all MongoDB collections (including Media, WebhookEvent, DistributedLock,
 * and PasswordAccess audit collections) to JSON and copies any local files from ./uploads
 * into a timestamped directory under ./backups/backup-<timestamp>/.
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

function getTimestamp() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function serializeDocs(collectionName, docs) {
    if (!Array.isArray(docs)) return [];
    if (collectionName !== 'media') return docs;
    return docs.map((doc) => {
        if (!doc || doc.data === undefined || doc.data === null) return doc;
        const buf = Buffer.isBuffer(doc.data)
            ? doc.data
            : (doc.data.buffer ? Buffer.from(doc.data.buffer) : null);
        if (!buf) return doc;
        return {
            ...doc,
            data: { __bufferBase64: buf.toString('base64') }
        };
    });
}

const ALLOWED_TARGET_DB = 'thakuri_gaming_preview_test';

function parseArgs(argv = process.argv.slice(2)) {
    const targetArg = argv.find((a) => a.startsWith('--target-db='));
    return {
        targetDb: targetArg ? targetArg.slice('--target-db='.length).trim() : ''
    };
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

async function runBackup(options = {}) {
    const parsed = options.targetDb !== undefined ? { targetDb: options.targetDb } : parseArgs(options.argv);
    const targetModels = options.models || models;
    const apiRoot = options.apiRoot || path.join(__dirname, '..');
    const skipConnect = Boolean(options.skipConnect);

    if (!skipConnect) {
        const uri = options.uri || process.env.MONGODB_URI;
        if (!uri) {
            throw new Error('SAFETY ABORT: MONGODB_URI is not configured.');
        }
        assertSafeTarget({ targetDb: parsed.targetDb, uri });
        await mongoose.connect(uri);
        try {
            assertConnectedDbName(mongoose.connection);
        } catch (err) {
            try { await mongoose.disconnect(); } catch {}
            throw err;
        }
    }

    const timestamp = options.timestamp || getTimestamp();
    const backupDir = options.backupDir || path.join(apiRoot, 'backups', `backup-${timestamp}`);
    const dbBackupDir = path.join(backupDir, 'db');
    const uploadsBackupDir = path.join(backupDir, 'uploads');

    fs.mkdirSync(dbBackupDir, { recursive: true });
    fs.mkdirSync(uploadsBackupDir, { recursive: true });

    const counts = {};
    for (const { name, modelKey } of COLLECTIONS) {
        const model = targetModels[modelKey];
        if (!model || typeof model.find !== 'function') {
            counts[name] = 0;
            continue;
        }
        const docs = await model.find({}).lean();
        const serialized = serializeDocs(name, docs);
        counts[name] = serialized.length;
        fs.writeFileSync(
            path.join(dbBackupDir, `${name}.json`),
            JSON.stringify(serialized, null, 2),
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
        database: skipConnect ? (options.dbName || 'mock_db') : mongoose.connection.name,
        collections: counts,
        uploads_count: uploadFilesCount
    };
    fs.writeFileSync(path.join(backupDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

    if (!skipConnect) {
        await mongoose.disconnect();
    }

    return { backupDir, manifest };
}

if (require.main === module) {
    runBackup()
        .then(({ backupDir, manifest }) => {
            console.log(`Backup completed: ${backupDir}`);
            console.log('Manifest:', JSON.stringify(manifest));
        })
        .catch(async (err) => {
            console.error('Backup failed:', err.message);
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
    serializeDocs,
    runBackup
};
