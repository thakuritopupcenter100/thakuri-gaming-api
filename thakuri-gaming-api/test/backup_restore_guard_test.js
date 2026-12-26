const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const mongoose = require('mongoose');

const backup = require('../scripts/backup');
const restore = require('../scripts/restore');

async function runTests() {
    let passed = 0;
    const test = async (name, fn) => {
        await fn();
        passed += 1;
        console.log(`PASS: ${name}`);
    };

    const PREVIEW_URI = 'mongodb+srv://user:pass@cluster.example.net/thakuri_gaming_preview_test?retryWrites=true';
    const PROD_URI = 'mongodb+srv://user:pass@cluster.example.net/thakuri_gaming?retryWrites=true';

    await test('backup.js and restore.js enforce ALLOWED_TARGET_DB = thakuri_gaming_preview_test', () => {
        assert.equal(backup.ALLOWED_TARGET_DB, 'thakuri_gaming_preview_test');
        assert.equal(restore.ALLOWED_TARGET_DB, 'thakuri_gaming_preview_test');
        assert.equal(backup.COLLECTIONS.length, 13);
        assert.equal(restore.COLLECTIONS.length, 13);
    });

    await test('backup.js aborts when --target-db is missing or wrong', () => {
        assert.throws(() => backup.assertSafeTarget({ targetDb: '', uri: PREVIEW_URI }), /SAFETY ABORT/);
        assert.throws(() => backup.assertSafeTarget({ targetDb: 'production', uri: PREVIEW_URI }), /SAFETY ABORT/);
        assert.throws(() => backup.assertSafeTarget({ targetDb: 'thakuri_gaming', uri: PROD_URI }), /SAFETY ABORT/);
    });

    await test('backup.js blocks Production MONGODB_URI even with matching --target-db', () => {
        assert.throws(
            () => backup.assertSafeTarget({ targetDb: 'thakuri_gaming_preview_test', uri: PROD_URI }),
            /SAFETY ABORT/
        );
    });

    await test('backup.js aborts before reading collections if connected DB name mismatches', async () => {
        const origConnect = mongoose.connect;
        const origDisconnect = mongoose.disconnect;
        let disconnected = false;
        let queried = false;
        try {
            mongoose.connect = async () => {
                Object.defineProperty(mongoose.connection, 'name', {
                    value: 'thakuri_gaming',
                    configurable: true
                });
            };
            mongoose.disconnect = async () => { disconnected = true; };
            const mockModels = {
                Game: { find: () => ({ lean: async () => { queried = true; return []; } }) }
            };
            await assert.rejects(
                () => backup.runBackup({
                    targetDb: 'thakuri_gaming_preview_test',
                    uri: PREVIEW_URI,
                    models: mockModels
                }),
                /SAFETY ABORT/
            );
            assert.equal(disconnected, true);
            assert.equal(queried, false);
        } finally {
            mongoose.connect = origConnect;
            mongoose.disconnect = origDisconnect;
        }
    });

    await test('restore.js aborts when --target-db is missing or Production URI is passed with --confirm', async () => {
        const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'thakuri-restore-guard-'));
        const dbDir = path.join(tmpRoot, 'db');
        fs.mkdirSync(dbDir, { recursive: true });
        fs.writeFileSync(path.join(dbDir, 'games.json'), '[]', 'utf8');
        try {
            await assert.rejects(
                () => restore.runRestore({ from: tmpRoot, confirm: true, targetDb: '', uri: PREVIEW_URI }),
                /SAFETY ABORT/
            );
            await assert.rejects(
                () => restore.runRestore({ from: tmpRoot, confirm: true, targetDb: 'thakuri_gaming_preview_test', uri: PROD_URI }),
                /SAFETY ABORT/
            );
        } finally {
            fs.rmSync(tmpRoot, { recursive: true, force: true });
        }
    });

    await test('restore.js without --confirm never connects or writes', async () => {
        const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'thakuri-restore-dry-'));
        const dbDir = path.join(tmpRoot, 'db');
        fs.mkdirSync(dbDir, { recursive: true });
        fs.writeFileSync(path.join(dbDir, 'games.json'), '[{"id":1}]', 'utf8');

        const origConnect = mongoose.connect;
        let connected = false;
        let writes = 0;
        try {
            mongoose.connect = async () => { connected = true; throw new Error('CONNECT FORBIDDEN'); };
            const mockModels = {
                Game: {
                    deleteMany: async () => { writes += 1; },
                    insertMany: async () => { writes += 1; }
                }
            };
            const res = await restore.runRestore({
                from: tmpRoot,
                confirm: false,
                targetDb: '',
                uri: PROD_URI,
                models: mockModels
            });
            assert.equal(res.dryRun, true);
            assert.equal(connected, false);
            assert.equal(writes, 0);
        } finally {
            mongoose.connect = origConnect;
            fs.rmSync(tmpRoot, { recursive: true, force: true });
        }
    });

    await test('restore.js aborts before deleteMany/insertMany if connected DB name mismatches', async () => {
        const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'thakuri-restore-conn-'));
        const dbDir = path.join(tmpRoot, 'db');
        fs.mkdirSync(dbDir, { recursive: true });
        fs.writeFileSync(path.join(dbDir, 'games.json'), '[{"id":1}]', 'utf8');

        const origConnect = mongoose.connect;
        const origDisconnect = mongoose.disconnect;
        let disconnected = false;
        let writes = 0;
        try {
            mongoose.connect = async () => {
                Object.defineProperty(mongoose.connection, 'name', {
                    value: 'thakuri_gaming',
                    configurable: true
                });
            };
            mongoose.disconnect = async () => { disconnected = true; };
            const mockModels = {
                Game: {
                    deleteMany: async () => { writes += 1; },
                    insertMany: async () => { writes += 1; }
                }
            };
            await assert.rejects(
                () => restore.runRestore({
                    from: tmpRoot,
                    confirm: true,
                    targetDb: 'thakuri_gaming_preview_test',
                    uri: PREVIEW_URI,
                    models: mockModels
                }),
                /SAFETY ABORT/
            );
            assert.equal(disconnected, true);
            assert.equal(writes, 0);
        } finally {
            mongoose.connect = origConnect;
            mongoose.disconnect = origDisconnect;
            fs.rmSync(tmpRoot, { recursive: true, force: true });
        }
    });

    console.log(`\nALL ${passed} BACKUP/RESTORE HARD GUARD TESTS PASSED`);
}

runTests().catch((err) => {
    console.error('TEST FAILURE:', err);
    process.exit(1);
});
