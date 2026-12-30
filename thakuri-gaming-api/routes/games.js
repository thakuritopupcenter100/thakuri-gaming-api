const express = require('express');
const router = express.Router();
const { Game, Package, SiteSettings } = require('../database/db');
const { sortGamePackages } = require('../utils/packageSort');
const { getPackageAvailability } = require('../utils/packageAvailability');

const INTERNAL_PACKAGE_FIELDS = [
    'matrix_rate',
    'matrix_variant_id',
    'matrix_product_id',
    'matrix_player_fields',
    'supplier_sku'
];

function formatPublicPackage(pkg, game) {
    const avail = getPackageAvailability(pkg, game);
    const safe = { ...pkg };
    for (const f of INTERNAL_PACKAGE_FIELDS) delete safe[f];
    safe.is_available = avail.available;
    safe.availability_status = avail.status;
    safe.availability_message = avail.message;
    return safe;
}

function formatPublicGame(game, rawPackages) {
    const sorted = sortGamePackages(game, rawPackages).map(p => formatPublicPackage(p, game));
    const availableCount = sorted.filter(p => p.is_available).length;
    const isAvailable = availableCount > 0;
    return {
        ...game,
        is_available: isAvailable,
        available_package_count: availableCount,
        availability_status: isAvailable ? 'AVAILABLE' : 'NOT AVAILABLE',
        availability_message: isAvailable ? null : 'Currently unavailable for top-up.',
        packages: sorted
    };
}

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

        // Get packages for all games (fetch internal fields for availability check, then strip before sending)
        const gameIds = games.map(g => g.id);
        const allPackages = await Package.find({
            game_id: { $in: gameIds },
            is_active: 1
        }).sort({ sort_order: 1, price: 1 }).lean();

        const gamesWithPackages = games.map(game => {
            const gamePkgs = allPackages.filter(p => p.game_id === game.id);
            const publicPkgs = Number(game.id) === 3
                ? gamePkgs.filter(p => String(p.matrix_variant_id || '').trim() !== '')
                : gamePkgs;
            return formatPublicGame(game, publicPkgs);
        });

        const siteSettings = await SiteSettings.findOne({ id: 1 }).lean();
        const ordersPaused = Boolean(siteSettings && Number(siteSettings.orders_paused) === 1);

        res.json({
            success: true,
            orders_paused: ordersPaused,
            games: gamesWithPackages
        });
    } catch (err) {
        console.error('Fetch games error:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch games' });
    }
});

// Get Customer Support Top-Up catalog (strictly Free Fire Level Up Pass only, PUBG Mobile, Mobile Legends, Blood Strike)
const SUPPORT_TOPUP_GAME_IDS = [3, 4, 5, 6];

router.get('/support-catalog', async (req, res) => {
    try {
        const games = await Game.find({
            id: { $in: SUPPORT_TOPUP_GAME_IDS },
            is_active: 1
        }).sort({ sort_order: 1, id: 1 }).lean();

        const gameIds = games.map(g => g.id);
        const allPackages = await Package.find({
            game_id: { $in: gameIds },
            is_active: 1
        }).sort({ sort_order: 1, price: 1 }).lean();

        const formattedGames = games.map(game => {
            const rawPkgs = allPackages.filter(
                p => p.game_id === game.id && String(p.matrix_variant_id || '').trim() === ''
            );
            const sorted = sortGamePackages(game, rawPkgs).map(p => {
                const safe = { ...p };
                for (const f of INTERNAL_PACKAGE_FIELDS) delete safe[f];
                safe.is_available = true;
                safe.availability_status = 'AVAILABLE';
                safe.availability_message = null;
                return safe;
            });
            return {
                ...game,
                is_available: sorted.length > 0,
                available_package_count: sorted.length,
                availability_status: 'MANUAL_SUPPORT',
                packages: sorted
            };
        });

        const siteSettings = await SiteSettings.findOne({ id: 1 }).lean();
        const ordersPaused = Boolean(siteSettings && Number(siteSettings.orders_paused) === 1);

        res.json({
            success: true,
            orders_paused: ordersPaused,
            games: formattedGames
        });
    } catch (err) {
        console.error('Fetch support catalog error:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch customer support catalog' });
    }
});

// Get single game with packages by slug
router.get('/:slug', async (req, res) => {
    try {
        const game = await Game.findOne({ slug: req.params.slug, is_active: 1 }).lean();

        if (!game) {
            return res.status(404).json({ success: false, error: 'Game not found.' });
        }

        const rawPackages = await Package.find({ game_id: game.id, is_active: 1 })
            .sort({ sort_order: 1, price: 1 }).lean();
        const formattedGame = formatPublicGame(game, rawPackages);

        const siteSettings = await SiteSettings.findOne({ id: 1 }).lean();
        const ordersPaused = Boolean(siteSettings && Number(siteSettings.orders_paused) === 1);

        res.json({
            success: true,
            orders_paused: ordersPaused,
            game: formattedGame
        });
    } catch (err) {
        console.error('Fetch game detail error:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch game details' });
    }
});

module.exports = router;
