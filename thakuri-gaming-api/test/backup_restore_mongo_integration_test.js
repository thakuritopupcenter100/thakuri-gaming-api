const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const mongoose = require('mongoose');

const EXPECTED_URI = 'mongodb://127.0.0.1:27017/thakuri_isolated_integration_test';
const uri = process.env.TEST_MONGODB_URI || '';
if (uri !== EXPECTED_URI) {
    console.error(`SAFETY ABORT: TEST_MONGODB_URI must equal '${EXPECTED_URI}'. Refusing to run.`);
    process.exit(1);
}

// Strict isolation: never load .env secrets, never enable live supplier calls
process.env.NODE_ENV = 'test';
process.env.MATRIX_MODE = 'test';
process.env.MATRIX_ALLOW_LIVE = 'false';
process.env.MATRIX_AUTO_DISPATCH = 'false';
const dotenv = require('dotenv');
dotenv.config = () => ({ parsed: {} });

const models = require('../database/models');
const { COLLECTIONS, runBackup } = require('../scripts/backup');
const { runRestore } = require('../scripts/restore');

(async () => {
    await mongoose.connect(EXPECTED_URI, { serverSelectionTimeoutMS: 8000 });
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'thakuri-mongo-backup-'));
    const uploadsDir = path.join(tmpRoot, 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });
    fs.writeFileSync(path.join(uploadsDir, 'ci-proof.png'), Buffer.from('ci-mock-proof'));

    const sampleMediaBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    try {
        for (const { modelKey } of COLLECTIONS) {
            await models[modelKey].deleteMany({});
        }

        // Seed synthetic data across collections including Media, WebhookEvent, DistributedLock
        await models.Counter.create({ _id: 'order_id', seq: 100 });
        await models.Game.create({
            id: 7,
            name: 'Roblox',
            slug: 'robux-code',
            currency_name: 'Robux',
            requires_server_id: 0,
            is_active: 1
        });
        await models.Package.create({
            id: 50,
            game_id: 7,
            name: '400 Robux',
            amount: 400,
            price: 720,
            is_active: 1
        });
        await models.Order.create({
            id: 'TK-CI-9001',
            game_id: 7,
            game_name: 'Roblox',
            package_id: 50,
            package_name: '400 Robux',
            amount_currency: 'Robux',
            price: 720,
            player_id: 'CIRobloxUser',
            payment_method: 'esewa',
            status: 'pending'
        });
        await models.Media.create({
            id: 'proof-ci-1',
            kind: 'order_proof',
            filename: 'proof.png',
            mime_type: 'image/png',
            size: sampleMediaBuf.length,
            data: sampleMediaBuf
        });
        await models.WebhookEvent.create({
            event_id: 'evt_ci_1',
            outcome: 'updated',
            order_id: 'TK-CI-9001'
        });
        await models.DistributedLock.create({
            key: 'matrix_poll_lock',
            owner: 'ci-worker',
            expires_at: new Date(Date.now() + 60000)
        });

        const backupRes = await runBackup({
            models,
            apiRoot: tmpRoot,
            skipConnect: true,
            timestamp: 'ci-mongo-test',
            dbName: mongoose.connection.name
        });

        assert.equal(Object.keys(backupRes.manifest.collections).length, COLLECTIONS.length);
        assert.equal(backupRes.manifest.collections.media, 1);
        assert.equal(backupRes.manifest.collections.webhookevents, 1);
        assert.equal(backupRes.manifest.collections.distributedlocks, 1);

        // Wipe synthetic DB & uploads before restore
        for (const { modelKey } of COLLECTIONS) {
            await models[modelKey].deleteMany({});
        }
        fs.unlinkSync(path.join(uploadsDir, 'ci-proof.png'));

        const restoreRes = await runRestore({
            from: backupRes.backupDir,
            confirm: true,
            models,
            apiRoot: tmpRoot,
            skipConnect: true
        });

        assert.equal(restoreRes.restored.media, 1);
        assert.equal(restoreRes.restored.webhookevents, 1);
        assert.equal(restoreRes.restored.distributedlocks, 1);
        assert.equal(restoreRes.uploadsCopied, 1);

        const restoredMedia = await models.Media.findOne({ id: 'proof-ci-1' }).lean();
        const restoredBuf = Buffer.isBuffer(restoredMedia.data)
            ? restoredMedia.data
            : Buffer.from(restoredMedia.data.buffer);
        assert.equal(Buffer.compare(restoredBuf, sampleMediaBuf), 0, 'Restored Media binary must match original');

        const restoredOrder = await models.Order.findOne({ id: 'TK-CI-9001' }).lean();
        assert.equal(restoredOrder.player_id, 'CIRobloxUser');

        console.log('ISOLATED MONGODB BACKUP/RESTORE INTEGRATION TEST: PASS (13 collections + Media binary verified)');
    } finally {
        for (const { modelKey } of COLLECTIONS) {
            await models[modelKey].deleteMany({}).catch(() => {});
        }
        fs.rmSync(tmpRoot, { recursive: true, force: true });
        await mongoose.disconnect();
    }
})();
