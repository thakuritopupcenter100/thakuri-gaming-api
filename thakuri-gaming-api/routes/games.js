const express = require('express');
const router = express.Router();
const { Game, Package } = require('../database/db');
const { sortGamePackages } = require('../utils/packageSort');

// Check Free Fire UID (Nickname & Level) via external API
router.get('/check-uid', async (req, res) => {
    const uid = String(req.query.uid || '').trim();
    const region = String(req.query.region || process.env.FREEFIRE_REGION || 'ind').trim().toLowerCase();

    if (!/^\d{5,20}$/.test(uid)) {
        return res.status(400).json({
            success: false,
            error: 'Please enter a valid numeric Free Fire UID (5-20 digits).'
        });
    }

    if (!/^[a-z]{2,5}$/.test(region)) {
        return res.status(400).json({
            success: false,
            error: 'Invalid region code.'
        });
    }

    const apiKey = process.env.FREEFIRE_API_KEY;
    if (!apiKey) {
        return res.status(503).json({
            success: false,
            error: 'Free Fire UID check API key is not configured on the server.'
        });
    }

    try {
        const url = `https://developers.freefirecommunity.com/api/v1/info?region=${encodeURIComponent(region)}&uid=${encodeURIComponent(uid)}`;
        const response = await fetch(url, {
            headers: {
                'x-api-key': apiKey,
                'User-Agent': process.env.FREEFIRE_USER_AGENT || 'ThakuriTopup/1.0'
            },
            signal: AbortSignal.timeout(10000)
        });

        const data = await response.json().catch(() => null);
        const basic = data?.basicInfo || data?.AccountInfo || data?.data?.basicInfo || data?.data || data;
        const nickname = basic?.nickname ?? basic?.AccountName ?? basic?.name ?? data?.nickname ?? null;
        const level = basic?.level ?? basic?.AccountLevel ?? data?.level ?? null;

        if (!response.ok || !nickname) {
            return res.status(response.ok ? 404 : response.status).json({
                success: false,
                error: data?.message || data?.error || 'Player UID not found.'
            });
        }

        return res.json({
            success: true,
            uid,
            region,
            nickname,
            level
        });
    } catch (err) {
        console.error('Free Fire UID check error:', err.message);
        return res.status(502).json({
            success: false,
            error: 'Failed to reach Free Fire UID check service.'
        });
    }
});

// Get all active games
router.get('/', async (req, res) => {
    try {
        const games = await Game.find({ is_active: 1 }).sort({ sort_order: 1, id: 1 }).lean();

        // Get packages for all games
        const gameIds = games.map(g => g.id);
        const allPackages = await Package.find({
            game_id: { $in: gameIds },
            is_active: 1
        }).sort({ sort_order: 1, price: 1 }).lean();

        const gamesWithPackages = games.map(game => ({
            ...game,
            packages: sortGamePackages(game, allPackages.filter(p => p.game_id === game.id))
        }));

        res.json({
    success: true,
    games: gamesWithPackages
});
    } catch (err) {
        console.error('Fetch games error:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch games' });
    }
});

// Get single game with packages by slug
router.get('/:slug', async (req, res) => {
    try {
        const game = await Game.findOne({ slug: req.params.slug, is_active: 1 }).lean();

        if (!game) {
            return res.status(404).json({ success: false, error: 'Game not found.' });
        }

        const packages = sortGamePackages(
            game,
            await Package.find({ game_id: game.id, is_active: 1 }).sort({ sort_order: 1, price: 1 }).lean()
        );

        res.json({
            success: true,
            game: {
                ...game,
                packages
            }
        });
    } catch (err) {
        console.error('Fetch game detail error:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch game details' });
    }
});

module.exports = router;
