require('dotenv').config();
const mongoose = require('mongoose');
const { Game } = require('./database/db');
mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
  .then(async () => {
    const games = await Game.find({}).lean();
    console.log(JSON.stringify(games, null, 2));
    process.exit(0);
  })
  .catch(err => {
    console.error('Error:', err);
    process.exit(1);
  });