/**
 * Idempotent script to add the 7 Level Up Pass packages under Free Fire (game slug: 'free-fire').
 * Does not delete or modify any existing games, packages, users, orders, or settings.
 *
 * Usage: node thakuri-gaming-api/scripts/add_level_up_pass.js
 */
const path = require('node:path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { Game, Package, getNextSequence } = require('../database/models');

const LEVEL_UP_PASS_PACKAGES = [
    { name: 'Level 6', price: 100, badge: '', supplier_sku: 'FF-LUP-6', sort_order: 101 },
    { name: 'Level 10', price: 150, badge: '', supplier_sku: 'FF-LUP-10', sort_order: 102 },
    { name: 'Level 15', price: 150, badge: '', supplier_sku: 'FF-LUP-15', sort_order: 103 },
    { name: 'Level 20', price: 150, badge: '', supplier_sku: 'FF-LUP-20', sort_order: 104 },
    { name: 'Level 25', price: 150, badge: '', supplier_sku: 'FF-LUP-25', sort_order: 105 },
    { name: 'Level 30', price: 350, badge: '', supplier_sku: 'FF-LUP-30', sort_order: 106 },
    { name: 'Complete Level Up Pass', price: 750, badge: 'LVL 6-30', supplier_sku: 'FF-LUP-COMPLETE', sort_order: 107 },
];

async function run() {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
        throw new Error('MONGODB_URI is not configured in .env');
    }

    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });

    const freeFire = await Game.findOne({ slug: 'free-fire' }).lean();
    if (!freeFire) {
        throw new Error("Free Fire game (slug: 'free-fire') not found in database.");
    }

    let inserted = 0;
    let skipped = 0;

    for (const item of LEVEL_UP_PASS_PACKAGES) {
        const existing = await Package.findOne({
            game_id: freeFire.id,
            name: item.name
        }).lean();

        if (existing) {
            skipped++;
            console.log(`Skipped existing package: ${item.name} (id=${existing.id}, price=Rs. ${existing.price})`);
            continue;
        }

        const nextId = await getNextSequence('package_id');
        await Package.create({
            id: nextId,
            game_id: freeFire.id,
            name: item.name,
            category: 'Level Up Pass',
            amount: 0,
            price: item.price,
            original_price: null,
            badge: item.badge,
            supplier_sku: item.supplier_sku,
            is_active: 1,
            sort_order: item.sort_order,
        });
        inserted++;
        console.log(`Inserted package: ${item.name} (id=${nextId}, price=Rs. ${item.price})`);
    }

    const totalFreeFire = await Package.countDocuments({ game_id: freeFire.id });
    console.log(`Done. Inserted: ${inserted}, Skipped: ${skipped}, Total Free Fire packages: ${totalFreeFire}`);
    await mongoose.disconnect();
}

run().catch(async (err) => {
    console.error('Failed to add Level Up Pass packages:', err.message);
    try { await mongoose.disconnect(); } catch {}
    process.exit(1);
});
