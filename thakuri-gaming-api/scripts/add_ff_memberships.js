/**
 * Idempotent script to add the 4 Membership packages under Free Fire (game slug: 'free-fire').
 * Does not delete or modify any existing games, packages, users, orders, or settings.
 *
 * Usage: node thakuri-gaming-api/scripts/add_ff_memberships.js
 */
const path = require('node:path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { Game, Package, getNextSequence } = require('../database/models');

const MEMBERSHIP_PACKAGES = [
    { name: 'Lite Weekly', price: 80, badge: '', supplier_sku: 'FF-MEM-LITE-WK', sort_order: 201 },
    { name: 'Weekly', price: 250, badge: '', supplier_sku: 'FF-MEM-WK', sort_order: 202 },
    { name: 'Monthly', price: 1130, badge: '', supplier_sku: 'FF-MEM-MO', sort_order: 203 },
    { name: 'Monthly & Weekly', price: 1370, badge: 'COMBO', supplier_sku: 'FF-MEM-COMBO', sort_order: 204 },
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

    for (const item of MEMBERSHIP_PACKAGES) {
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
            category: 'Membership',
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
    console.error('Failed to add Membership packages:', err.message);
    try { await mongoose.disconnect(); } catch {}
    process.exit(1);
});
