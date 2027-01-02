const express = require('express');
const router = express.Router();
const multer = require('multer');
const crypto = require('node:crypto');
const path = require('node:path');
const { Order, Game, Package, Media, SiteSettings } = require('../database/db');
const { optionalAuthMiddleware, authMiddleware } = require('../services/auth_service');
const {
    normalizePaymentMethod,
    normalizeTransactionCode
} = require('../services/payment_verification_service');
const { broadcastOrderUpdate, saveAndBroadcastOrderMessage } = require('../services/ws_service');
const { createRateLimiter } = require('../utils/rateLimiter');
const { stripInternalOrderFields } = require('../utils/orderSanitizer');
const { getPackageAvailability } = require('../utils/packageAvailability');
const { encryptSecret } = require('../utils/fieldCrypto');
const supplierService = require('../services/supplier_service');

const orderSubmitLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: 'Too many order submissions.'
});

// Configure Multer in-memory for permanent MongoDB Media storage (4 MB max for Vercel serverless)
const storage = multer.memoryStorage();

const upload = multer({
    storage: storage,
    limits: { fileSize: 4 * 1024 * 1024 }, // 4 MB max
    fileFilter: (req, file, cb) => {
        const allowedTypes = /jpeg|jpg|png|webp|gif/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = allowedTypes.test(file.mimetype);
        if (extname && mimetype) {
            return cb(null, true);
        }
        cb(new Error('Only image files (JPG, PNG, WEBP) are allowed as proof!'));
    }
});

// Create New Top-up Order (Authenticated customers only)
router.post('/', orderSubmitLimiter, authMiddleware, upload.single('screenshot'), async (req, res) => {
    try {
        // Block new orders when Admin has paused all games
        const siteSettings = await SiteSettings.findOne({ id: 1 }).lean();
        if (siteSettings && Number(siteSettings.orders_paused) === 1) {
            return res.status(503).json({
                success: false,
                paused: true,
                error: 'Service Temporarily Paused. New orders are temporarily unavailable.'
            });
        }

        const {
            game_id,
            package_id,
            quantity,
            player_id,
            server_id,
            account_password,
            payment_method,
            transaction_code,
            order_type,
            customer_name,
            customer_phone,
            customer_email
        } = req.body;

        const parsedQuantity = (quantity === undefined || quantity === null || String(quantity).trim() === '')
            ? 1
            : Number(quantity);
        if (!Number.isInteger(parsedQuantity) || parsedQuantity < 1) {
            return res.status(400).json({
                success: false,
                error: 'Quantity must be a whole number of at least 1.'
            });
        }

        const resolvedOrderType = String(order_type || '').trim() === 'customer_support'
            ? 'customer_support'
            : 'auto';
        const SUPPORT_GAME_IDS = [3, 4, 5, 6];

        // Validation
        if (!game_id || !package_id || !player_id || !payment_method) {
            return res.status(400).json({
                success: false,
                error: 'Please select a game, package, enter Player ID, and choose a payment method.'
            });
        }

        // Get Game & Package (strictly active only)
        const game = await Game.findOne({
            $or: [
                { id: Number(game_id) || -1 },
                { slug: String(game_id) }
            ],
            is_active: 1
        });

        if (!game) {
            return res.status(404).json({ success: false, error: 'Selected game is not available.' });
        }

        if (resolvedOrderType === 'customer_support' && !SUPPORT_GAME_IDS.includes(Number(game.id))) {
            return res.status(400).json({
                success: false,
                error: 'Selected game is not enabled for Customer Support Top-Up.'
            });
        }

        const isRoblox = resolvedOrderType !== 'customer_support' &&
            (/^(roblox|robux(-code)?)$/i.test(String(game.slug || '').trim()) || /roblox|robux/i.test(String(game.name || '')));
        const resolvedPassword = resolvedOrderType === 'customer_support'
            ? ''
            : String(account_password || (isRoblox ? server_id : '') || '').trim();

        if (isRoblox && !resolvedPassword) {
            return res.status(400).json({
                success: false,
                error: 'Roblox Password is required for Robux Code.'
            });
        }

        if (!isRoblox && game.requires_server_id && (!server_id || server_id.trim() === '')) {
            return res.status(400).json({
                success: false,
                error: `${game.server_id_label || 'Server ID / Zone ID'} is required for ${game.name}.`
            });
        }

        const pkg = await Package.findOne({
            id: Number(package_id) || -1,
            game_id: game.id,
            is_active: 1
        });

        if (!pkg) {
            return res.status(404).json({ success: false, error: 'Selected package is not available.' });
        }

        if (resolvedOrderType === 'customer_support' && String(pkg.matrix_variant_id || '').trim() !== '') {
            return res.status(400).json({
                success: false,
                error: 'Matrix packages cannot be ordered through Customer Support Top-Up.'
            });
        }

        if (resolvedOrderType !== 'customer_support') {
            const pkgAvail = getPackageAvailability(pkg, game);
            if (!pkgAvail.available) {
                return res.status(400).json({
                    success: false,
                    unavailable: true,
                    error: pkgAvail.message || 'Currently unavailable for top-up.'
                });
            }
        }

        const userId = req.user.id;
        let userName = customer_name || req.user.name || 'Customer';
        let userPhone = customer_phone || req.user.phone || '';
        let userEmail = customer_email || req.user.email || '';

        const normalizedMethod = normalizePaymentMethod(payment_method);
        if (!normalizedMethod) {
            return res.status(400).json({
                success: false,
                error: 'Invalid payment method. Please use eSewa Personal QR, Khalti Personal QR, or NIMB Bank Personal QR (Fonepay).'
            });
        }

        // For Personal QR payments, Transaction ID is required and must be unique.
        const trimmedTxn = transaction_code ? transaction_code.trim() : '';
        const normalizedTxn = normalizeTransactionCode(trimmedTxn);
        if (!trimmedTxn || trimmedTxn.length < 4) {
            return res.status(400).json({
                success: false,
                error: 'Valid Transaction ID / Reference Code is required (minimum 4 characters).'
            });
        }

        const existingOrder = await Order.findOne({
            transaction_code_normalized: normalizedTxn,
            status: { $ne: 'cancelled' },
            payment_verified: { $ne: 'rejected' }
        }).lean();

        if (existingOrder) {
            return res.status(400).json({
                success: false,
                error: `Transaction ID '${trimmedTxn}' has already been used for Order ${existingOrder.id}. Duplicate transaction rejected.`
            });
        }

        const orderId = `TK-${Math.floor(100000 + Math.random() * 900000)}`;
        const unitPrice = Number(pkg.price);
        const exactAmount = Math.round(unitPrice * parsedQuantity * 100) / 100;
        let screenshotPath = null;

        if (req.file && req.file.buffer) {
            const mediaId = `proof-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
            await Media.create({
                id: mediaId,
                kind: 'order_proof',
                filename: req.file.originalname || `${mediaId}.png`,
                mime_type: req.file.mimetype || 'image/png',
                size: req.file.size || req.file.buffer.length,
                data: req.file.buffer,
                order_id: orderId,
                user_id: userId
            });
            screenshotPath = `/api/media/${mediaId}`;
        }

        // Personal QR payments MUST remain PENDING until verified through an authorized method/admin.
        // Never auto-dispatch unverified Personal QR orders to the supplier.
        const newOrder = await Order.create({
            id: orderId,
            user_id: userId,
            user_name: userName,
            user_phone: userPhone,
            user_email: userEmail,
            game_id: game.id,
            game_name: game.name,
            package_id: pkg.id,
            package_name: pkg.name,
            amount_currency: game.currency_name,
            quantity: parsedQuantity,
            unit_price: unitPrice,
            price: exactAmount,
            expected_amount: exactAmount,
            paid_amount: null,
            player_id: player_id.trim(),
            server_id: isRoblox ? null : (server_id ? server_id.trim() : null),
            account_password: resolvedPassword ? encryptSecret(resolvedPassword) : null,
            payment_method: normalizedMethod,
            transaction_code: trimmedTxn,
            transaction_code_normalized: normalizedTxn,
            screenshot_path: screenshotPath,
            payment_verified: 'unverified',
            status: 'pending',
            order_type: resolvedOrderType
        });

        const createdOrder = await Order.findOne({ id: orderId }).lean();
        broadcastOrderUpdate(createdOrder);

        res.json({
            success: true,
            message: 'Order placed! Payment is PENDING verification.',
            order: stripInternalOrderFields(createdOrder),
            auto_dispatched: false
        });
    } catch (err) {
        console.error('Create order error:', err);
        res.status(500).json({ success: false, error: err.message || 'Failed to place order.' });
    }
});

// Track Order by ID or Transaction Code
// - Admin: any order
// - Logged-in customer: own orders, or guest order with matching transaction_code / player_id
// - Guest (unauthenticated): requires matching transaction_code or player_id query param
router.get('/track/:id', optionalAuthMiddleware, async (req, res) => {
    try {
        const orderId = req.params.id ? req.params.id.trim() : '';
        const providedTxn = typeof req.query.transaction_code === 'string'
            ? normalizeTransactionCode(req.query.transaction_code)
            : '';
        const providedPlayerId = typeof req.query.player_id === 'string'
            ? req.query.player_id.trim()
            : '';

        const isAdmin = req.user?.role === 'admin';
        const isLoggedInUser = Boolean(req.user && !isAdmin);

        if (!isAdmin && !isLoggedInUser && !providedTxn && !providedPlayerId) {
            return res.status(401).json({
                success: false,
                error: 'Authentication or verification (transaction_code or player_id) is required to track an order.'
            });
        }

        const query = {
            $or: [
                { id: orderId },
                { transaction_code: orderId }
            ]
        };

        if (!isAdmin) {
            const accessClauses = [];
            if (isLoggedInUser) {
                accessClauses.push({ user_id: req.user.id });
            }
            if (providedTxn) {
                accessClauses.push(
                    { transaction_code_normalized: providedTxn },
                    { transaction_code: req.query.transaction_code.trim() }
                );
            }
            if (providedPlayerId) {
                accessClauses.push({ player_id: providedPlayerId });
            }
            query.$and = [{ $or: accessClauses }];
        }

        const order = await Order.findOne(query)
            .select('id game_name package_name amount_currency quantity unit_price price player_id server_id payment_method payment_verified status created_at updated_at admin_notes messages supplier_provider supplier_order_id supplier_status supplier_failure_reason supplier_last_checked_at')
            .lean();

        if (!order) {
            return res.status(404).json({
                success: false,
                error: 'Order not found. Please verify your Order ID (e.g., TK-123456) and verification details.'
            });
        }

        await supplierService.syncPendingMatrixOrders([order]);
        res.set('Cache-Control', 'no-store');
        res.json({ success: true, order: stripInternalOrderFields(order) });
    } catch (err) {
        console.error('Track order error:', err);
        res.status(500).json({ success: false, error: 'Failed to track order.' });
    }
});

// Get pending orders (Customer: own orders only, Admin: all orders)
router.get('/track', authMiddleware, async (req, res) => {
    try {
        const query = { status: 'pending' };
        if (req.user.role !== 'admin') {
            query.user_id = req.user.id;
        }
        const pendingOrders = await Order.find(query)
            .sort({ created_at: -1 })
            .select('id game_name package_name amount_currency quantity unit_price price player_id server_id payment_method status created_at updated_at admin_notes messages supplier_status supplier_failure_reason')
            .lean();
        if (!pendingOrders || pendingOrders.length === 0) {
            return res.status(404).json({ success: false, error: 'No pending orders found.' });
        }
        return res.json({ success: true, orders: pendingOrders });
    } catch (err) {
        console.error('Track order error:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch pending orders.' });
    }
});

// User's Own Order History
router.get('/my-orders', authMiddleware, async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store');
        const orders = await Order.find({ user_id: req.user.id }).sort({ created_at: -1 }).lean();
        await supplierService.syncPendingMatrixOrders(orders);

        res.json({
            success: true,
            orders: orders.map(stripInternalOrderFields)
        });
    } catch (err) {
        console.error('Fetch user orders error:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch your orders.' });
    }
});

// Customer/Admin Reply to Order via HTTP REST (fallback when WebSocket is offline)
router.post('/:id/messages', authMiddleware, async (req, res) => {
    try {
        const orderId = req.params.id;
        const { text } = req.body || {};

        const result = await saveAndBroadcastOrderMessage({
            orderId,
            text,
            user: req.user
        });

        if (!result.ok) {
            return res.status(result.status || 400).json({ success: false, error: result.error });
        }

        res.json({
            success: true,
            message: result.message,
            order: req.user.role === 'admin' ? result.order : stripInternalOrderFields(result.order)
        });
    } catch (err) {
        console.error('Order message error:', err);
        res.status(500).json({ success: false, error: 'Failed to send message.' });
    }
});

module.exports = router;
