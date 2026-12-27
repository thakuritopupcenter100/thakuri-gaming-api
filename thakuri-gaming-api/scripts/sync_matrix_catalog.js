/**
 * Replaces old Games and Packages collections with the full verified
 * Matrix Gaming Store catalog (17 products, 66 variants).
 *
 * Keeps Users, Orders, PaymentAccounts, SiteSettings untouched.
 * Ensures SupplierSettings.auto_dispatch stays 0 (OFF).
 */
require('dotenv').config({ path: require('node:path').resolve(__dirname, '../.env') });
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
const { Game, Package, Counter, SupplierSettings, PaymentAccount, User, Order } = require('../database/db');

const DEFAULT_CATALOG_PATHS = [
  path.resolve(__dirname, '../../backups/pre-sync-guard-2026-12-26_051250/matrix_full_merged.json'),
  path.resolve('C:\\Users\\user\\.gemini\\antigravity\\brain\\8a98fa2e-8317-460a-a2a0-345a178ba1fd\\scratch\\matrix_full_merged.json')
];
const CATALOG_PATH = process.env.MATRIX_CATALOG_JSON
  || DEFAULT_CATALOG_PATHS.find(p => fs.existsSync(p))
  || DEFAULT_CATALOG_PATHS[0];

const PRODUCT_META = {
  'free-fire-diamonds': {
    category: 'Battle Royale',
    currency_name: 'Diamonds',
    requires_server_id: 0,
    player_id_label: 'Player UID',
    player_id_placeholder: 'Enter Free Fire Player UID',
    fallback_image: '/assets/games/freefire.jpg',
    sort_order: 1
  },
  'free-fire-membership': {
    category: 'Battle Royale',
    currency_name: 'Membership',
    requires_server_id: 0,
    player_id_label: 'Player UID',
    player_id_placeholder: 'Enter Free Fire Player UID',
    fallback_image: '/assets/games/membership.svg',
    sort_order: 2
  },
  'free-fire-level-up-pass': {
    category: 'Battle Royale',
    currency_name: 'Level Up Pass',
    requires_server_id: 1,
    server_id_label: 'Player Username',
    server_id_placeholder: 'Enter Player Username',
    player_id_label: 'Player UID',
    player_id_placeholder: 'Enter Free Fire Player UID',
    fallback_image: '/assets/games/level-up-pass.svg',
    sort_order: 3
  },
  'pubg-mobile-uc': {
    category: 'Battle Royale',
    currency_name: 'UC',
    requires_server_id: 0,
    player_id_label: 'Player ID',
    player_id_placeholder: 'Enter PUBG Mobile Player ID',
    fallback_image: '/assets/games/pubg.jpg',
    sort_order: 4
  },
  'mobile-legends-diamonds': {
    category: 'MOBA',
    currency_name: 'Diamonds',
    requires_server_id: 1,
    server_id_label: 'Zone ID',
    server_id_placeholder: 'Enter Zone ID (e.g. 1234)',
    player_id_label: 'User ID',
    player_id_placeholder: 'Enter MLBB User ID',
    fallback_image: '/assets/games/mlbb.jpg',
    sort_order: 5
  },
  'blood-strike': {
    category: 'Battle Royale',
    currency_name: 'Gold',
    requires_server_id: 0,
    player_id_label: 'User ID',
    player_id_placeholder: 'Enter Blood Strike User ID',
    fallback_image: '/assets/logo.svg',
    sort_order: 6
  },
  'robux-code': {
    category: 'Sandbox / Metaverse',
    currency_name: 'Robux',
    requires_server_id: 1,
    server_id_label: 'Password',
    server_id_placeholder: 'Enter Roblox Password',
    player_id_label: 'Username',
    player_id_placeholder: 'Enter Roblox Username',
    fallback_image: '/assets/games/roblox.jpg',
    sort_order: 7
  },
  'netflix': {
    category: 'Entertainment / Streaming',
    currency_name: 'Subscription',
    requires_server_id: 1,
    server_id_label: 'Email Address',
    server_id_placeholder: 'Enter Email Address',
    player_id_label: 'WhatsApp Number',
    player_id_placeholder: 'Enter WhatsApp Number',
    fallback_image: '/assets/logo.svg',
    sort_order: 8
  },
  'prime-video': {
    category: 'Entertainment / Streaming',
    currency_name: 'Subscription',
    requires_server_id: 0,
    player_id_label: 'WhatsApp Number',
    player_id_placeholder: 'Enter WhatsApp Number',
    fallback_image: '/assets/logo.svg',
    sort_order: 9
  },
  'youtube-premium': {
    category: 'Entertainment / Streaming',
    currency_name: 'Subscription',
    requires_server_id: 0,
    player_id_label: 'WhatsApp Number',
    player_id_placeholder: 'Enter WhatsApp Number',
    fallback_image: '/assets/logo.svg',
    sort_order: 10
  },
  'spotify-premium': {
    category: 'Entertainment / Music',
    currency_name: 'Subscription',
    requires_server_id: 0,
    player_id_label: 'WhatsApp Number',
    player_id_placeholder: 'Enter WhatsApp Number',
    fallback_image: '/assets/logo.svg',
    sort_order: 11
  },
  'crunchyroll-premium': {
    category: 'Entertainment / Anime',
    currency_name: 'Subscription',
    requires_server_id: 0,
    player_id_label: 'WhatsApp Number',
    player_id_placeholder: 'Enter WhatsApp Number',
    fallback_image: '/assets/logo.svg',
    sort_order: 12
  },
  'chatgpt-plus': {
    category: 'AI & Productivity',
    currency_name: 'Subscription',
    requires_server_id: 0,
    player_id_label: 'WhatsApp Number',
    player_id_placeholder: 'Enter WhatsApp Number',
    fallback_image: '/assets/logo.svg',
    sort_order: 13
  },
  'claude-ai': {
    category: 'AI & Productivity',
    currency_name: 'Subscription',
    requires_server_id: 0,
    player_id_label: 'WhatsApp Number',
    player_id_placeholder: 'Enter WhatsApp Number',
    fallback_image: '/assets/logo.svg',
    sort_order: 14
  },
  'gemini-plus': {
    category: 'AI & Productivity',
    currency_name: 'Subscription',
    requires_server_id: 0,
    player_id_label: 'WhatsApp Number',
    player_id_placeholder: 'Enter WhatsApp Number',
    fallback_image: '/assets/logo.svg',
    sort_order: 15
  },
  'canva-pro': {
    category: 'Design & Video Apps',
    currency_name: 'Subscription',
    requires_server_id: 0,
    player_id_label: 'WhatsApp Number',
    player_id_placeholder: 'Enter WhatsApp Number',
    fallback_image: '/assets/logo.svg',
    sort_order: 16
  },
  'capcut-pro': {
    category: 'Design & Video Apps',
    currency_name: 'Subscription',
    requires_server_id: 0,
    player_id_label: 'WhatsApp Number',
    player_id_placeholder: 'Enter WhatsApp Number',
    fallback_image: '/assets/logo.svg',
    sort_order: 17
  }
};

function parseAmount(name) {
  const m = String(name || '').match(/(\d+)/);
  return m ? Number(m[1]) : 0;
}

const ALLOWED_TARGET_DB = 'thakuri_gaming_preview_test';

function parseCliArgs(argv = process.argv.slice(2)) {
  const dryRun = argv.includes('--dry-run');
  const offline = argv.includes('--offline');
  const targetArg = argv.find(a => a.startsWith('--target-db='));
  const targetDb = targetArg ? targetArg.slice('--target-db='.length).trim() : '';
  return { dryRun, offline, targetDb };
}

function extractDbNameFromUri(uri) {
  const raw = String(uri || '').trim();
  if (!raw) return '';
  if (!/^mongodb(\+srv)?:\/\//i.test(raw)) return '';
  const withoutQuery = raw.split('?')[0].split('#')[0];
  const afterScheme = withoutQuery.replace(/^mongodb(\+srv)?:\/\//i, '');
  const slashIdx = afterScheme.indexOf('/');
  if (slashIdx === -1) return '';
  const dbName = afterScheme.slice(slashIdx + 1).trim();
  return decodeURIComponent(dbName);
}

function assertSafeTarget({ targetDb, uri, skipUriCheck = false }) {
  if (targetDb !== ALLOWED_TARGET_DB) {
    throw new Error(
      `SAFETY ABORT: --target-db=${ALLOWED_TARGET_DB} is strictly required (got '${targetDb || '(missing)'}').`
    );
  }
  if (!skipUriCheck) {
    const uriDb = extractDbNameFromUri(uri);
    if (uriDb !== ALLOWED_TARGET_DB) {
      throw new Error(
        `SAFETY ABORT: MONGODB_URI database must strictly equal '${ALLOWED_TARGET_DB}' (got '${uriDb || '(missing/invalid)'}').`
      );
    }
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

function validateAndBuildDocs(catalog) {
  if (!Array.isArray(catalog) || catalog.length === 0) {
    throw new Error('Matrix catalog JSON is empty or invalid.');
  }

  // Dedupe safety check on slug and variant_id across entire catalog
  const seenSlugs = new Set();
  const seenVariantIds = new Set();
  for (const prod of catalog) {
    const slug = String(prod?.slug || '').trim();
    if (!slug) throw new Error('Missing product slug in catalog.');
    if (seenSlugs.has(slug)) throw new Error(`Duplicate product slug detected: ${slug}`);
    seenSlugs.add(slug);

    for (const v of prod.variants || []) {
      const vid = String(v.variant_id || '').trim();
      if (!vid) throw new Error(`Missing variant_id in ${slug}: ${v.name}`);
      if (seenVariantIds.has(vid)) throw new Error(`Duplicate variant_id detected: ${vid}`);
      seenVariantIds.add(vid);
      if (typeof v.normal_price !== 'number' || !Number.isFinite(v.normal_price) || v.normal_price <= 0) {
        throw new Error(`Invalid normal_price for variant #${vid} (${v.name})`);
      }
    }
  }

  let nextGameId = 1;
  let nextPkgId = 1;
  const gameDocs = [];
  const pkgDocs = [];

  for (const prod of catalog) {
    const meta = PRODUCT_META[prod.slug] || {
      category: 'Games & Apps',
      currency_name: 'Pack',
      requires_server_id: 0,
      player_id_label: 'Player ID',
      player_id_placeholder: 'Enter Player ID',
      fallback_image: '/assets/logo.svg',
      sort_order: 99
    };

    const gameId = nextGameId++;
    gameDocs.push({
      id: gameId,
      slug: prod.slug,
      name: prod.name,
      category: meta.category,
      requires_server_id: meta.requires_server_id,
      server_id_label: meta.server_id_label || 'Server ID',
      server_id_placeholder: meta.server_id_placeholder || 'Enter Server/Zone ID',
      player_id_label: meta.player_id_label,
      player_id_placeholder: meta.player_id_placeholder,
      currency_name: meta.currency_name,
      image_url: prod.image_url || meta.fallback_image,
      banner_url: '',
      is_active: 1,
      sort_order: meta.sort_order
    });

    let sortIdx = 1;
    for (const v of prod.variants || []) {
      const hasCost = v.supplier_cost !== null && v.supplier_cost !== undefined && Number.isFinite(Number(v.supplier_cost));
      pkgDocs.push({
        id: nextPkgId++,
        game_id: gameId,
        name: v.name,
        category: prod.name,
        amount: parseAmount(v.name),
        price: Number(v.normal_price),
        original_price: null,
        badge: '',
        supplier_sku: String(v.variant_id),
        matrix_product_id: prod.slug,
        matrix_variant_id: String(v.variant_id),
        matrix_player_fields: Array.isArray(v.player_fields) ? v.player_fields : [],
        matrix_rate: hasCost ? Number(v.supplier_cost) : null,
        is_active: 1,
        sort_order: sortIdx++
      });
    }
  }

  return { gameDocs, pkgDocs };
}

async function main(argv = process.argv.slice(2)) {
  const { dryRun, offline, targetDb } = parseCliArgs(argv);
  const uri = process.env.MONGODB_URI || '';

  // Strict fail-closed target DB guard BEFORE reading/connecting
  assertSafeTarget({ targetDb, uri, skipUriCheck: dryRun && offline });

  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const { gameDocs, pkgDocs } = validateAndBuildDocs(catalog);

  if (dryRun && offline) {
    console.log(JSON.stringify({
      success: true,
      dry_run: true,
      offline: true,
      target_db: ALLOWED_TARGET_DB,
      planned: { games: gameDocs.length, packages: pkgDocs.length },
      games: gameDocs.map(g => ({
        id: g.id,
        slug: g.slug,
        name: g.name,
        packages: pkgDocs.filter(p => p.game_id === g.id).length
      })),
      writes_performed: false
    }, null, 2));
    return;
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    // Second independent guard: verify actual connected database name
    assertConnectedDbName(mongoose.connection);

    const beforeCounts = {
      games: await Game.countDocuments(),
      packages: await Package.countDocuments(),
      users: await User.countDocuments(),
      orders: await Order.countDocuments(),
      paymentAccounts: await PaymentAccount.countDocuments()
    };

    if (dryRun) {
      console.log(JSON.stringify({
        success: true,
        dry_run: true,
        target_db: mongoose.connection.name,
        before: beforeCounts,
        planned: {
          games: gameDocs.length,
          packages: pkgDocs.length
        },
        untouched_collections: ['users', 'orders', 'paymentAccounts', 'siteSettings'],
        auto_dispatch_target: 0,
        writes_performed: false
      }, null, 2));
      return;
    }

    // Re-verify immediately before any write operation
    assertConnectedDbName(mongoose.connection);

    // Replace ONLY Games and Packages
    await Package.deleteMany({});
    await Game.deleteMany({});
    await Game.insertMany(gameDocs);
    await Package.insertMany(pkgDocs);

    await Counter.findByIdAndUpdate('game_id', { $set: { seq: gameDocs.length } }, { upsert: true });
    await Counter.findByIdAndUpdate('package_id', { $set: { seq: pkgDocs.length } }, { upsert: true });

    // Safety check: ensure auto_dispatch remains OFF (0)
    await SupplierSettings.updateOne(
      { id: 1 },
      { $set: { provider_name: 'Matrix Gaming Store', auto_dispatch: 0 } },
      { upsert: true }
    );

    const afterCounts = {
      games: await Game.countDocuments(),
      packages: await Package.countDocuments(),
      users: await User.countDocuments(),
      orders: await Order.countDocuments(),
      paymentAccounts: await PaymentAccount.countDocuments()
    };
    const sup = await SupplierSettings.findOne({ id: 1 }).lean();

    console.log(JSON.stringify({
      success: true,
      dry_run: false,
      target_db: mongoose.connection.name,
      before: beforeCounts,
      after: afterCounts,
      auto_dispatch: sup?.auto_dispatch ?? null,
      matrix_allow_live: process.env.MATRIX_ALLOW_LIVE || 'false',
      matrix_auto_dispatch_env: process.env.MATRIX_AUTO_DISPATCH || 'false'
    }, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

module.exports = {
  ALLOWED_TARGET_DB,
  parseCliArgs,
  extractDbNameFromUri,
  assertSafeTarget,
  assertConnectedDbName,
  validateAndBuildDocs,
  main
};

if (require.main === module) {
  main().catch(err => {
    console.error('SYNC FAILED:', err.message);
    process.exit(1);
  });
}
