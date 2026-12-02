/**
 * Update game image_url in MongoDB to use the new real images
 * Run: node scripts/update_game_images.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { Game } = require('../database/models');

const MONGO_URI = process.env.MONGODB_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/thakuri_topup';

const imageMap = {
  'free-fire':       '/assets/games/freefire.jpg',
  'pubg-mobile':     '/assets/games/pubg.jpg',
  'mobile-legends':  '/assets/games/mlbb.jpg',
  'roblox':          '/assets/games/roblox.jpg',
  'clash-of-clans':  '/assets/games/coc.png',
  'genshin-impact':  '/assets/games/genshin.svg', // no custom image provided, keep SVG
};

async function run() {
  await mongoose.connect(MONGO_URI);
  console.log('Connected to MongoDB');

  for (const [slug, url] of Object.entries(imageMap)) {
    const result = await Game.updateOne({ slug }, { $set: { image_url: url } });
    if (result.matchedCount > 0) {
      console.log(`✅ Updated ${slug} -> ${url}`);
    } else {
      console.log(`⚠️  Game not found: ${slug}`);
    }
  }

  await mongoose.disconnect();
  console.log('Done!');
}

run().catch(err => { console.error(err); process.exit(1); });
