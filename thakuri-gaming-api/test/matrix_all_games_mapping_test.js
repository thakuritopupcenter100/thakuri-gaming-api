'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Strictly isolated test environment — never touches Production DB or sends live orders
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'isolated_matrix_all_games_mapping_test_secret_32b';
process.env.MATRIX_MODE = 'test';
process.env.MATRIX_ALLOW_LIVE = 'false';
process.env.MATRIX_AUTO_DISPATCH = 'false';
process.env.MATRIX_LIVE_API_KEY = '';

const { validateAndBuildDocs } = require('../scripts/sync_matrix_catalog');
const { getPackageAvailability } = require('../utils/packageAvailability');
const supplierService = require('../services/supplier_service');

const CATALOG_PATH = path.resolve(__dirname, '../../backups/pre-sync-guard-2026-12-26_051250/matrix_full_merged.json');
const DB_GAMES_PATH = path.resolve(__dirname, '../backups/pre-test-orders-cleanup-2026-12-26_200556/db/games.json');
const DB_PACKAGES_PATH = path.resolve(__dirname, '../backups/pre-test-orders-cleanup-2026-12-26_200556/db/packages.json');

(async () => {
    const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8').replace(/^\uFEFF/, ''));
    const dbGames = JSON.parse(fs.readFileSync(DB_GAMES_PATH, 'utf8'));
    const dbPackages = JSON.parse(fs.readFileSync(DB_PACKAGES_PATH, 'utf8'));

    const { gameDocs, pkgDocs } = validateAndBuildDocs(catalog);

    // 1. Total Games & Packages inventory check
    assert.equal(gameDocs.length, 17, 'Expected 17 games in catalog');
    assert.equal(pkgDocs.length, 66, 'Expected 66 packages in catalog');
    assert.equal(dbGames.length, 17, 'Expected 17 games in DB snapshot');
    assert.equal(dbPackages.length, 66, 'Expected 66 packages in DB snapshot');

    // 2. Zero duplicate slugs, zero duplicate matrix_variant_id, zero duplicate supplier_sku
    const seenSlugs = new Set();
    const seenVariants = new Set();
    const seenSkus = new Set();

    for (const g of gameDocs) {
        assert.ok(g.slug, `Game #${g.id} missing slug`);
        assert.equal(seenSlugs.has(g.slug), false, `Duplicate slug: ${g.slug}`);
        seenSlugs.add(g.slug);
    }

    for (const p of pkgDocs) {
        assert.ok(p.matrix_product_id, `Package #${p.id} missing matrix_product_id`);
        assert.ok(p.matrix_variant_id, `Package #${p.id} missing matrix_variant_id`);
        assert.ok(p.supplier_sku, `Package #${p.id} missing supplier_sku`);
        assert.equal(p.matrix_variant_id, p.supplier_sku, `Package #${p.id} variant_id !== supplier_sku`);
        assert.equal(seenVariants.has(p.matrix_variant_id), false, `Duplicate matrix_variant_id: ${p.matrix_variant_id}`);
        assert.equal(seenSkus.has(p.supplier_sku), false, `Duplicate supplier_sku: ${p.supplier_sku}`);
        seenVariants.add(p.matrix_variant_id);
        seenSkus.add(p.supplier_sku);
    }

    // 3. Selling prices in DB snapshot must match catalog normal_price (except known admin override on #61: 700 vs 680)
    const dbPkgByVariant = new Map(dbPackages.map(p => [String(p.matrix_variant_id), p]));
    const KNOWN_ADMIN_PRICE_OVERRIDES = new Map([['61', 700]]);
    for (const p of pkgDocs) {
        const dbPkg = dbPkgByVariant.get(String(p.matrix_variant_id));
        assert.ok(dbPkg, `DB package missing for matrix_variant_id ${p.matrix_variant_id} (${p.name})`);
        const expectedPrice = KNOWN_ADMIN_PRICE_OVERRIDES.get(String(p.matrix_variant_id)) ?? Number(p.price);
        assert.equal(Number(dbPkg.price), expectedPrice, `Price mismatch for ${p.name} (#${p.matrix_variant_id})`);
    }

    // 4. Field requirements check per game according to Matrix player_fields
    const gameBySlug = new Map(gameDocs.map(g => [g.slug, g]));
    assert.equal(gameBySlug.get('free-fire-diamonds').requires_server_id, 0);
    assert.equal(gameBySlug.get('free-fire-membership').requires_server_id, 0);
    assert.equal(gameBySlug.get('free-fire-level-up-pass').requires_server_id, 1);
    assert.equal(gameBySlug.get('free-fire-level-up-pass').server_id_label, 'Player Username');
    assert.equal(gameBySlug.get('mobile-legends-diamonds').requires_server_id, 1);
    assert.equal(gameBySlug.get('mobile-legends-diamonds').server_id_label, 'Zone ID');
    assert.equal(gameBySlug.get('pubg-mobile-uc').requires_server_id, 0);
    assert.equal(gameBySlug.get('blood-strike').requires_server_id, 0);
    assert.equal(gameBySlug.get('robux-code').requires_server_id, 1);
    assert.equal(gameBySlug.get('robux-code').server_id_label, 'Password');
    assert.equal(gameBySlug.get('netflix').requires_server_id, 1);
    assert.equal(gameBySlug.get('netflix').server_id_label, 'Email Address');

    // 5. Availability check: 46 orderable on Matrix, 20 paused/unorderable (MLBB 14 + PUBG 6)
    let availableCount = 0;
    let missingRateCount = 0;
    for (const p of pkgDocs) {
        const g = gameDocs.find(x => x.id === p.game_id);
        const avail = getPackageAvailability(p, g);
        if (g.slug === 'mobile-legends-diamonds' || g.slug === 'pubg-mobile-uc') {
            assert.equal(avail.available, false, `Expected ${g.slug} package ${p.name} to be unavailable`);
            assert.equal(avail.admin_status, 'MISSING RATE');
            missingRateCount += 1;
        } else {
            assert.equal(avail.available, true, `Expected ${g.slug} package ${p.name} to be available: ${avail.reason}`);
            assert.ok(Array.isArray(p.matrix_player_fields) && p.matrix_player_fields.length > 0, `Missing matrix_player_fields for ${p.name}`);
            availableCount += 1;
        }
    }
    assert.equal(availableCount, 46);
    assert.equal(missingRateCount, 20);

    // 6. Payload builder check for ALL 17 games (15 active + 2 paused)
    const testCases = [
        {
            slug: 'free-fire-diamonds',
            order: { id: 'TK-T1', player_id: '2156789012' },
            expectedKeys: { 'Player Uid': '2156789012' }
        },
        {
            slug: 'free-fire-membership',
            order: { id: 'TK-T2', player_id: '2156789012' },
            expectedKeys: { player_uid: '2156789012' }
        },
        {
            slug: 'free-fire-level-up-pass',
            order: { id: 'TK-T3', player_id: '2156789012', server_id: 'ThakuriPro' },
            expectedKeys: { player_uid: '2156789012', Player_username: 'ThakuriPro' }
        },
        {
            slug: 'mobile-legends-diamonds',
            order: { id: 'TK-T4', player_id: '123456789', server_id: '2024' },
            expectedKeys: { player_id: '123456789', server_id: '2024' }
        },
        {
            slug: 'pubg-mobile-uc',
            order: { id: 'TK-T5', player_id: '5123456789' },
            expectedKeys: { player_id: '5123456789' }
        },
        {
            slug: 'blood-strike',
            order: { id: 'TK-T6', player_id: '987654321' },
            expectedKeys: { user_id: '987654321' }
        },
        {
            slug: 'robux-code',
            order: { id: 'TK-T7', player_id: 'RobloxUser99', server_id: null, account_password: 'SecretRobloxPass!' },
            expectedKeys: { 'Enter your username': 'RobloxUser99', Password: 'SecretRobloxPass!' }
        },
        {
            slug: 'netflix',
            order: { id: 'TK-T8', player_id: '9800000000', server_id: 'user@example.com' },
            expectedKeys: { 'Enter your whats app number': '9800000000', 'Enter your email address': 'user@example.com' }
        },
        {
            slug: 'prime-video',
            order: { id: 'TK-T9', player_id: '9800000000' },
            expectedKeys: { 'Enter your WhatsApp numbers': '9800000000' }
        },
        {
            slug: 'chatgpt-plus',
            order: { id: 'TK-T10', player_id: '9800000000' },
            expectedKeys: { 'Enter your WhatsApp numbers': '9800000000' }
        },
        {
            slug: 'claude-ai',
            order: { id: 'TK-T11', player_id: '9800000000' },
            expectedKeys: { 'Enter your WhatsApp numbers': '9800000000' }
        },
        {
            slug: 'canva-pro',
            order: { id: 'TK-T12', player_id: '9800000000' },
            expectedKeys: { 'Enter your WhatsApp numbers': '9800000000' }
        },
        {
            slug: 'capcut-pro',
            order: { id: 'TK-T13', player_id: '9800000000' },
            expectedKeys: { 'Enter your WhatsApp numbers': '9800000000' }
        },
        {
            slug: 'youtube-premium',
            order: { id: 'TK-T14', player_id: '9800000000' },
            expectedKeys: { 'Enter your WhatsApp numbers': '9800000000' }
        },
        {
            slug: 'gemini-plus',
            order: { id: 'TK-T15', player_id: '9800000000' },
            expectedKeys: { 'Enter your WhatsApp numbers': '9800000000' }
        },
        {
            slug: 'spotify-premium',
            order: { id: 'TK-T16', player_id: '9800000000' },
            expectedKeys: { 'Enter your WhatsApp numbers': '9800000000' }
        },
        {
            slug: 'crunchyroll-premium',
            order: { id: 'TK-T17', player_id: '9800000000' },
            expectedKeys: { 'Enter your WhatsApp numbers': '9800000000' }
        }
    ];

    for (const tc of testCases) {
        const g = gameBySlug.get(tc.slug);
        const p = pkgDocs.find(x => x.game_id === g.id);
        const payload = supplierService._buildOrderPayload(tc.order, p);
        assert.equal(payload.variant_id, Number(p.matrix_variant_id));
        assert.deepEqual(payload.player_data, tc.expectedKeys, `Payload mismatch for ${tc.slug}`);
    }

    console.log(JSON.stringify({
        success: true,
        total_games: gameDocs.length,
        total_packages: pkgDocs.length,
        available_orderable_packages: availableCount,
        paused_not_orderable_packages: missingRateCount,
        payload_tests_passed: testCases.length
    }, null, 2));
})();
