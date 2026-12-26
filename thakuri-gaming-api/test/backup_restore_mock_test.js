const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Strictly isolated mock test — never touches Production DB or real backups/uploads
process.env.MATRIX_MODE = 'test';
process.env.MATRIX_ALLOW_LIVE = 'false';
process.env.MATRIX_AUTO_DISPATCH = 'false';

const { COLLECTIONS, runBackup } = require('../scripts/backup');
const { runRestore } = require('../scripts/restore');

function createMockModel(initialDocs = []) {
    let store = initialDocs.map(d => ({ ...d }));
    return {
        _getStore: () => store,
        find: () => ({
            lean: async () => store.map(d => ({ ...d }))
        }),
        deleteMany: async () => {
            store = [];
        },
        insertMany: async (docs) => {
            store.push(...docs.map(d => ({ ...d })));
        }
    };
}

(async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'thakuri-backup-mock-'));
    const uploadsDir = path.join(tmpRoot, 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });
    fs.writeFileSync(path.join(uploadsDir, 'sample-proof.png'), Buffer.from('mock-png-bytes'));

    const sampleMediaBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const mockModels = {
        Counter: createMockModel([{ _id: 'order_id', seq: 10 }]),
        User: createMockModel([{ id: 1, email: 'mock@example.com', role: 'user' }]),
        Game: createMockModel([{ id: 7, slug: 'robux-code', name: 'Roblox', requires_server_id: 0 }]),
        Package: createMockModel([{ id: 50, game_id: 7, name: '800 Robux', price: 1500 }]),
        Order: createMockModel([{ id: 'TK-900001', game_id: 7, player_id: 'MockRobloxUser', status: 'pending' }]),
        PaymentAccount: createMockModel([{ id: 'esewa', is_active: 1 }]),
        SupplierSettings: createMockModel([{ id: 1, provider: 'matrix' }]),
        SiteSettings: createMockModel([{ id: 1, orders_paused: 0 }]),
        Media: createMockModel([{
            id: 'proof-mock-1',
            kind: 'order_proof',
            filename: 'proof.png',
            mime_type: 'image/png',
            size: sampleMediaBuffer.length,
            data: sampleMediaBuffer
        }]),
        WebhookEvent: createMockModel([{ event_id: 'evt_mock_1', outcome: 'updated', order_id: 'TK-900001' }]),
        DistributedLock: createMockModel([{ key: 'matrix_poll_lock', owner: 'worker-1' }]),
        PasswordAccessRequest: createMockModel([]),
        PasswordAccessAudit: createMockModel([])
    };

    const results = [];
    const run = async (name, fn) => {
        await fn();
        results.push({ test: name, status: 'PASS' });
    };

    try {
        let backupResult;
        await run('Backup exports all 13 collections including Media, WebhookEvent, and DistributedLock', async () => {
            backupResult = await runBackup({
                models: mockModels,
                apiRoot: tmpRoot,
                skipConnect: true,
                timestamp: 'mock-2026-12-25',
                dbName: 'isolated_mock_db'
            });
            assert.equal(Object.keys(backupResult.manifest.collections).length, COLLECTIONS.length);
            assert.equal(backupResult.manifest.collections.media, 1);
            assert.equal(backupResult.manifest.collections.webhookevents, 1);
            assert.equal(backupResult.manifest.collections.distributedlocks, 1);
            assert.equal(backupResult.manifest.uploads_count, 1);
        });

        await run('Restore dry-run inspects backup without modifying mock DB', async () => {
            await mockModels.Order.deleteMany({});
            const dry = await runRestore({
                from: backupResult.backupDir,
                confirm: false,
                models: mockModels,
                apiRoot: tmpRoot,
                skipConnect: true
            });
            assert.equal(dry.dryRun, true);
            assert.equal(dry.summary.collections.media, 1);
            assert.equal(mockModels.Order._getStore().length, 0);
        });

        await run('Restore --confirm restores all collections and preserves binary Media Buffer', async () => {
            await mockModels.Media.deleteMany({});
            await mockModels.WebhookEvent.deleteMany({});
            await mockModels.DistributedLock.deleteMany({});
            fs.unlinkSync(path.join(uploadsDir, 'sample-proof.png'));

            const res = await runRestore({
                from: backupResult.backupDir,
                confirm: true,
                models: mockModels,
                apiRoot: tmpRoot,
                skipConnect: true
            });
            assert.equal(res.dryRun, false);
            assert.equal(res.restored.media, 1);
            assert.equal(res.restored.webhookevents, 1);
            assert.equal(res.restored.distributedlocks, 1);
            assert.equal(res.uploadsCopied, 1);

            const restoredMedia = mockModels.Media._getStore()[0];
            assert.ok(Buffer.isBuffer(restoredMedia.data), 'Restored Media.data must be a Buffer');
            assert.equal(Buffer.compare(restoredMedia.data, sampleMediaBuffer), 0, 'Restored Media binary must match original');
            assert.equal(mockModels.Order._getStore()[0].player_id, 'MockRobloxUser');
            assert.ok(fs.existsSync(path.join(uploadsDir, 'sample-proof.png')));
        });

        console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
    } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
})();
