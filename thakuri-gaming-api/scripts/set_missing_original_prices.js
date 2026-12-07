/**
 * Sets original_price on Free Fire Level Up Pass & Membership packages
 * that currently have original_price === null (never overwrites existing original_price).
 *
 * Usage: node thakuri-gaming-api/scripts/set_missing_original_prices.js
 */
const path = require('node:path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { Game, Package } = require('../database/models');

const ORIGINAL_PRICES_BY_NAME = {
    'Level 6': 115,
    'Level 10': 175,
    'Level 15': 175,
    'Level 20': 175,
    'Level 25': 175,
    'Level 30': 400,
    'Complete Level Up Pass': 850,
    'Lite Weekly': 95,
    'Weekly': 290,
    'Monthly': 1350,
    'Monthly & Weekly': 1600,
};

async function run() {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    const freeFire = await Game.findOne({ slug: 'free-fire' }).lean();
    if (!freeFire) throw new Error('Free Fire game not found');

    let updated = 0;
    for (const [name, origPrice] of Object.entries(ORIGINAL_PRICES_BY_NAME)) {
        const pkg = await Package.findOne({ game_id: freeFire.id, name });
        if (!pkg) continue;
        if (pkg.original_price && pkg.original_price > pkg.price) continue;

        pkg.original_price = origPrice;
        await pkg.save();
        updated++;
        console.log(`Updated ${pkg.name}: Rs. ${pkg.price} (original_price: Rs. ${pkg.original_price})`);
    }

    console.log(`Done. Updated ${updated} packages.`);
    await mongoose.disconnect();
}

run().catch(async (err) => {
    console.error('Error:', err.message);
    try { await mongoose.disconnect(); } catch {}
    process.exit(1);
});
