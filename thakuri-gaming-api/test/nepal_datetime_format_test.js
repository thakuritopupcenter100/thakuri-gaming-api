const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const dateFormatPath = path.resolve(__dirname, '../../thakuri-gaming-frontend/src/utils/dateFormat.js');

const TARGET_FRONTEND_FILES = [
    'thakuri-gaming-frontend/src/components/OrderTrackModal.jsx',
    'thakuri-gaming-frontend/src/components/UserProfileModal.jsx',
    'thakuri-gaming-frontend/src/pages/admin/AdminDashboard.jsx',
    'thakuri-gaming-frontend/src/pages/admin/AdminOrders.jsx',
    'thakuri-gaming-frontend/src/pages/admin/AdminUsers.jsx',
    'thakuri-gaming-frontend/src/pages/admin/AdminWebsiteEditor.jsx'
];

async function runTests() {
    const mod = await import(pathToFileURL(dateFormatPath).href);
    const { NEPAL_TIME_ZONE, formatNepalDate, formatNepalDateTime } = mod;

    let passed = 0;
    const test = async (name, fn) => {
        await fn();
        passed += 1;
        console.log(`PASS: ${name}`);
    };

    await test('NEPAL_TIME_ZONE is Asia/Kathmandu', () => {
        assert.equal(NEPAL_TIME_ZONE, 'Asia/Kathmandu');
    });

    await test('UTC to Nepal (+05:45) basic conversion', () => {
        assert.equal(formatNepalDateTime('2026-12-26T00:00:00.000Z'), 'Dec 26, 2026 05:45 AM');
        assert.equal(formatNepalDateTime('2026-12-26T12:00:00.000Z'), 'Dec 26, 2026 05:45 PM');
    });

    await test('Midnight rollover UTC -> Nepal (+05:45)', () => {
        // 18:14:59 UTC = 23:59:59 NPT (same day)
        assert.equal(formatNepalDate('2026-12-25T18:14:59.000Z'), 'Dec 25, 2026');
        assert.equal(formatNepalDateTime('2026-12-25T18:14:59.000Z'), 'Dec 25, 2026 11:59 PM');

        // 18:15:00 UTC = 00:00:00 NPT (next day)
        assert.equal(formatNepalDate('2026-12-25T18:15:00.000Z'), 'Dec 26, 2026');
        assert.equal(formatNepalDateTime('2026-12-25T18:15:00.000Z'), 'Dec 26, 2026 12:00 AM');
    });

    await test('Year-end rollover UTC -> Nepal (+05:45)', () => {
        assert.equal(formatNepalDate('2026-12-31T18:14:59.000Z'), 'Dec 31, 2026');
        assert.equal(formatNepalDate('2026-12-31T18:15:00.000Z'), 'Jan 1, 2027');
        assert.equal(formatNepalDateTime('2026-12-31T18:15:00.000Z'), 'Jan 1, 2027 12:00 AM');
    });

    await test('Date object and epoch ms inputs match ISO string', () => {
        const iso = '2026-12-25T19:30:00.000Z';
        const d = new Date(iso);
        assert.equal(formatNepalDateTime(d), formatNepalDateTime(iso));
        assert.equal(formatNepalDateTime(d.getTime()), formatNepalDateTime(iso));
        assert.equal(formatNepalDateTime(iso), 'Dec 26, 2026 01:15 AM');
    });

    await test('Null, undefined, empty, and invalid inputs return em-dash', () => {
        for (const bad of [null, undefined, '', 'not-a-date', new Date('invalid')]) {
            assert.equal(formatNepalDate(bad), '—');
            assert.equal(formatNepalDateTime(bad), '—');
        }
    });

    await test('All 6 target frontend files use shared dateFormat.js without bare locale calls', () => {
        const repoRoot = path.resolve(__dirname, '../..');
        for (const rel of TARGET_FRONTEND_FILES) {
            const content = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
            assert.match(content, /dateFormat\.js/, `${rel} must import dateFormat.js`);
            assert.doesNotMatch(content, /\.toLocaleDateString\s*\(/, `${rel} must not use bare toLocaleDateString`);
            assert.doesNotMatch(content, /\.toLocaleTimeString\s*\(/, `${rel} must not use bare toLocaleTimeString`);
            assert.doesNotMatch(content, /\.toLocaleString\s*\(/, `${rel} must not use bare toLocaleString`);
        }
    });

    console.log(`\nALL ${passed} NEPAL DATETIME TESTS PASSED`);
}

runTests().catch((err) => {
    console.error('TEST FAILURE:', err);
    process.exit(1);
});
