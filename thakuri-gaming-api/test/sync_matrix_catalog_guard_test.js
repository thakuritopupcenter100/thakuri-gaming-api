const assert = require('node:assert/strict');
const fs = require('node:fs');
const mongoose = require('mongoose');
const { Game, Package, Counter, SupplierSettings, PaymentAccount, User, Order } = require('../database/db');
const syncScript = require('../scripts/sync_matrix_catalog');

const CATALOG_PATH = 'C:\\Users\\user\\.gemini\\antigravity\\brain\\8a98fa2e-8317-460a-a2a0-345a178ba1fd\\scratch\\matrix_full_merged.json';

async function runTests() {
  let passed = 0;
  const test = async (name, fn) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  await test('ALLOWED_TARGET_DB is strictly thakuri_gaming_preview_test', () => {
    assert.equal(syncScript.ALLOWED_TARGET_DB, 'thakuri_gaming_preview_test');
  });

  await test('Missing --target-db aborts with SAFETY ABORT', () => {
    assert.throws(
      () => syncScript.assertSafeTarget({
        targetDb: '',
        uri: 'mongodb+srv://user:pass@cluster.example.net/thakuri_gaming_preview_test?retryWrites=true'
      }),
      /SAFETY ABORT/
    );
  });

  await test('Wrong --target-db (production / thakuri_gaming) aborts', () => {
    for (const badTarget of ['production', 'thakuri_gaming', 'thakuri_prod', 'thakuri_gaming_preview_test_2']) {
      assert.throws(
        () => syncScript.assertSafeTarget({
          targetDb: badTarget,
          uri: `mongodb+srv://user:pass@cluster.example.net/${badTarget}?retryWrites=true`
        }),
        /SAFETY ABORT/
      );
    }
  });

  await test('Production MONGODB_URI is blocked even when --target-db matches preview test', () => {
    assert.throws(
      () => syncScript.assertSafeTarget({
        targetDb: 'thakuri_gaming_preview_test',
        uri: 'mongodb+srv://user:pass@cluster.example.net/thakuri_gaming?retryWrites=true&w=majority'
      }),
      /SAFETY ABORT/
    );
  });

  await test('Missing or malformed MONGODB_URI is blocked', () => {
    for (const badUri of ['', 'https://example.com/thakuri_gaming_preview_test', 'mongodb+srv://user:pass@cluster.example.net/']) {
      assert.throws(
        () => syncScript.assertSafeTarget({
          targetDb: 'thakuri_gaming_preview_test',
          uri: badUri
        }),
        /SAFETY ABORT/
      );
    }
  });

  await test('Connected DB name mismatch aborts immediately before any read/write', () => {
    assert.throws(
      () => syncScript.assertConnectedDbName({ name: 'thakuri_gaming' }),
      /SAFETY ABORT/
    );
    assert.throws(
      () => syncScript.assertConnectedDbName({ name: '' }),
      /SAFETY ABORT/
    );
    assert.doesNotThrow(
      () => syncScript.assertConnectedDbName({ name: 'thakuri_gaming_preview_test' })
    );
  });

  await test('Dry-run mode never invokes any DB write method (mocked connection)', async () => {
    const origConnect = mongoose.connect;
    const origDisconnect = mongoose.disconnect;
    const origUri = process.env.MONGODB_URI;
    const origGameCount = Game.countDocuments;
    const origPkgCount = Package.countDocuments;
    const origUserCount = User.countDocuments;
    const origOrderCount = Order.countDocuments;
    const origPayCount = PaymentAccount.countDocuments;
    const origPkgDelete = Package.deleteMany;
    const origGameDelete = Game.deleteMany;
    const origGameInsert = Game.insertMany;
    const origPkgInsert = Package.insertMany;
    const origCounter = Counter.findByIdAndUpdate;
    const origSup = SupplierSettings.updateOne;

    let writesCalled = 0;
    const forbidWrite = async () => { writesCalled += 1; throw new Error('WRITE FORBIDDEN IN DRY-RUN'); };

    try {
      process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/thakuri_gaming_preview_test';
      mongoose.connect = async () => {
        Object.defineProperty(mongoose.connection, 'name', {
          value: 'thakuri_gaming_preview_test',
          configurable: true
        });
      };
      mongoose.disconnect = async () => {};
      Game.countDocuments = async () => 6;
      Package.countDocuments = async () => 42;
      User.countDocuments = async () => 1;
      Order.countDocuments = async () => 0;
      PaymentAccount.countDocuments = async () => 0;
      Package.deleteMany = forbidWrite;
      Game.deleteMany = forbidWrite;
      Game.insertMany = forbidWrite;
      Package.insertMany = forbidWrite;
      Counter.findByIdAndUpdate = forbidWrite;
      SupplierSettings.updateOne = forbidWrite;

      await syncScript.main(['--target-db=thakuri_gaming_preview_test', '--dry-run']);
      assert.equal(writesCalled, 0);
    } finally {
      mongoose.connect = origConnect;
      mongoose.disconnect = origDisconnect;
      if (origUri === undefined) delete process.env.MONGODB_URI;
      else process.env.MONGODB_URI = origUri;
      Game.countDocuments = origGameCount;
      Package.countDocuments = origPkgCount;
      User.countDocuments = origUserCount;
      Order.countDocuments = origOrderCount;
      PaymentAccount.countDocuments = origPayCount;
      Package.deleteMany = origPkgDelete;
      Game.deleteMany = origGameDelete;
      Game.insertMany = origGameInsert;
      Package.insertMany = origPkgInsert;
      Counter.findByIdAndUpdate = origCounter;
      SupplierSettings.updateOne = origSup;
    }
  });

  await test('Real catalog JSON builds 17 unique games and 66 unique packages', () => {
    const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
    const { gameDocs, pkgDocs } = syncScript.validateAndBuildDocs(catalog);
    assert.equal(gameDocs.length, 17);
    assert.equal(pkgDocs.length, 66);
  });

  await test('Duplicate slug and duplicate variant_id are rejected', () => {
    assert.throws(
      () => syncScript.validateAndBuildDocs([
        { slug: 'dup', name: 'A', variants: [{ variant_id: 'v1', name: '1', normal_price: 10 }] },
        { slug: 'dup', name: 'B', variants: [{ variant_id: 'v2', name: '2', normal_price: 20 }] }
      ]),
      /Duplicate product slug/
    );
    assert.throws(
      () => syncScript.validateAndBuildDocs([
        { slug: 'a', name: 'A', variants: [{ variant_id: 'same', name: '1', normal_price: 10 }] },
        { slug: 'b', name: 'B', variants: [{ variant_id: 'same', name: '2', normal_price: 20 }] }
      ]),
      /Duplicate variant_id/
    );
  });

  console.log(`\nALL ${passed} SYNC CATALOG GUARD TESTS PASSED`);
}

runTests().catch(err => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
