require('dotenv').config();
const mongoose = require('mongoose');
const path = require('path');
// Adjust the relative path to the Game model if needed
const Game = require('./database/models/Game'); // assuming model location

const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/thakuri';

mongoose.connect(uri, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(async () => {
    console.log('Connected to MongoDB');
    const map = {
      'free-fire': '/assets/games/freefire.jpg',
      'pubg-mobile': '/assets/games/pubg-mobile.jpg',
      'mobile-legends': '/assets/games/mobile-legends.jpg',
      'roblox': '/assets/games/roblox.jpg',
      'clash-of-clans': '/assets/games/clash-of-clans.png'
    };
    for (const [slug, url] of Object.entries(map)) {
      const res = await Game.updateOne({ slug }, { $set: { image_url: url } });
      console.log(`Updated ${slug}: matched ${res.n}, modified ${res.nModified}`);
    }
    console.log('Logo URLs updated');
    process.exit(0);
  })
  .catch(err => {
    console.error('Mongo connection error:', err);
    process.exit(1);
  });
