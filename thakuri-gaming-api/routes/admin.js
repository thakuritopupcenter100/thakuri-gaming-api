const express = require('express');
const router = express.Router();
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const multer = require('multer');
const {
    Order,
    User,
    Game,
    Package,
    PaymentAccount,
    SupplierSettings,
    SiteSettings,
    getNextSequence
} = require('../database/db');
const { adminMiddleware, generateToken } = require('../services/auth_service');
const supplierService = require('../services/supplier_service');
const { broadcastOrderUpdate, broadcastOrderMessage, saveAndBroadcastOrderMessage } = require('../services/ws_service');
const { ALLOWED_PAYMENT_METHODS, normalizeTransactionCode } = require('../services/payment_verification_service');
const { sortGamePackages } = require('../utils/packageSort');

// In-memory rate limiter for Admin PIN login attempts
const pinLoginAttempts = new Map();
const PIN_MAX_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 15 * 60 * 1000;

function verifyAdminPin(pin, storedValue) {
    if (typeof pin !== 'string' || typeof storedValue !== 'string') {
        return false;
    }
    const parts = storedValue.split(':');
    if (parts.length !== 2) {
        return false;
    }
    const [salt, storedHashHex] = parts;
    if (!salt || !/^[0-9a-f]+$/i.test(storedHashHex) || storedHashHex.length !== 128) {
        return false;
    }
    const derivedKey = crypto.scryptSync(pin, salt, 64);
    const storedBuffer = Buffer.from(storedHashHex, 'hex');
    if (derivedKey.length !== storedBuffer.length) {
        return false;
    }
    return crypto.timingSafeEqual(derivedKey, storedBuffer);
}

// Public Admin PIN Login (must be registered before adminMiddleware)
router.post('/login', (req, res) => {
    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const record = pinLoginAttempts.get(clientIp);

    if (record && record.lockedUntil > now) {
        const retryAfterSec = Math.ceil((record.lockedUntil - now) / 1000);
        return res.status(429).json({
            success: false,
            error: `Too many failed PIN attempts. Try again in ${retryAfterSec}s.`
        });
    }

    const configuredHash = process.env.ADMIN_PIN_HASH;
    if (!configuredHash) {
        return res.status(503).json({
            success: false,
            error: 'Admin PIN is not configured on the server.'
        });
    }

    const { pin } = req.body || {};
    if (typeof pin !== 'string' || pin.length === 0) {
        return res.status(400).json({ success: false, error: 'Admin PIN is required.' });
    }

    if (!verifyAdminPin(pin, configuredHash)) {
        const currentCount = record && record.lockedUntil <= now ? 0 : (record?.count || 0);
        const nextCount = currentCount + 1;
        const lockedUntil = nextCount >= PIN_MAX_ATTEMPTS ? now + PIN_LOCKOUT_MS : 0;
        pinLoginAttempts.set(clientIp, { count: nextCount, lockedUntil });
        return res.status(401).json({ success: false, error: 'Invalid Admin PIN.' });
    }

    pinLoginAttempts.delete(clientIp);

    const adminPayload = {
        id: 0,
        name: 'Admin',
        role: 'admin',
        auth_type: 'pin'
    };
    const token = generateToken(adminPayload);

    return res.json({
        success: true,
        message: 'Admin login successful!',
        token,
        admin: {
            name: adminPayload.name,
            role: adminPayload.role
        }
    });
});

// Protect all subsequent admin routes with adminMiddleware
router.use(adminMiddleware);

// 1. Dashboard Overview Stats
router.get('/stats', async (req, res) => {
    try {
        const totalOrders = await Order.countDocuments();
        const pendingOrders = await Order.countDocuments({ status: 'pending' });
        const completedOrders = await Order.countDocuments({ status: 'completed' });
        const pendingVerifications = await Order.countDocuments({
            payment_method: { $ne: 'wallet' },
            payment_verified: { $ne: 'verified' },
            status: { $nin: ['cancelled', 'completed'] }
        });

        const revAgg = await Order.aggregate([
            { $match: { status: 'completed' } },
            { $group: { _id: null, total: { $sum: '$price' } } }
        ]);
        const totalRevenue = revAgg.length > 0 ? revAgg[0].total : 0;

        const totalUsers = await User.countDocuments({ role: 'user' });
        const totalGames = await Game.countDocuments();

        const supplier = await supplierService.getSettings();
        const recentOrders = await Order.find().sort({ created_at: -1 }).limit(5).lean();

        res.json({
            success: true,
            stats: {
                totalOrders,
                pendingOrders,
                completedOrders,
                pendingVerifications,
                totalRevenue,
                totalUsers,
                totalGames,
                supplierBalance: supplier ? supplier.balance : 0,
                autoDispatch: supplier ? !!supplier.auto_dispatch : false,
                supplierProvider: supplier ? supplier.provider_name : 'SmileOne'
            },
            recentOrders
        });
    } catch (err) {
        console.error('Admin stats error:', err);
        res.status(500).json({ success: false, error: 'Failed to compute dashboard stats' });
    }
});

// 2. Orders Management
router.get('/orders', async (req, res) => {
    try {
        const { status, game, search, user_id } = req.query;
        const query = {};

        if (status && status !== 'all') {
            query.status = status;
        }

        if (game && game !== 'all') {
            query.game_id = Number(game) || game;
        }

        if (user_id) {
            // Allow filtering by user (admin can view pending orders of specific user)
            query.user_id = Number(user_id) || user_id;
        }

        if (search && search.trim()) {
            const escapedSearch = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const regex = new RegExp(escapedSearch, 'i');
            query.$or = [
                { id: regex },
                { player_id: regex },
                { transaction_code: regex },
                { user_name: regex },
                { user_phone: regex }
            ];
        }


        const orders = await Order.find(query).select('+account_password').sort({ created_at: -1 }).lean();
        res.json({ success: true, orders });
    } catch (err) {
        console.error('Admin orders error:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch orders' });
    }
});

// Verify or Reject Order Payment (Admin Payment Verification System)
router.put('/orders/:id/verify-payment', async (req, res) => {
    try {
        const orderId = req.params.id;
        const {
            action,
            verification_note,
            received_amount,
            confirmed_transaction_code,
            confirmed_money_received
        } = req.body || {};

        if (!['verify', 'reject'].includes(action)) {
            return res.status(400).json({
                success: false,
                error: 'Invalid verification action. Must be "verify" or "reject".'
            });
        }

        const order = await Order.findOne({ id: orderId });
        if (!order) {
            return res.status(404).json({ success: false, error: 'Order not found.' });
        }

        const verifier = req.user?.name || 'Admin';
        const now = new Date();

        if (action === 'verify') {
            if (order.payment_verified === 'verified') {
                return res.status(400).json({
                    success: false,
                    error: `Order #${order.id} payment is already verified. Duplicate confirmation prevented.`
                });
            }

            if (confirmed_money_received !== true) {
                return res.status(400).json({
                    success: false,
                    error: 'Explicit confirmation that real money was received in your account is required.'
                });
            }

            const expectedAmount = Number(order.expected_amount ?? order.price);
            if (received_amount === undefined || received_amount === null || received_amount === '') {
                return res.status(400).json({
                    success: false,
                    error: `Actual received amount (NPR ${expectedAmount}) is required.`
                });
            }

            const paidAmount = Number(received_amount);
            if (!Number.isFinite(paidAmount) || paidAmount <= 0) {
                return res.status(400).json({
                    success: false,
                    error: 'Received amount must be a valid positive number.'
                });
            }
            if (paidAmount < expectedAmount) {
                return res.status(400).json({
                    success: false,
                    error: `Underpayment detected: received NPR ${paidAmount}, expected NPR ${expectedAmount}.`
                });
            }
            if (paidAmount > expectedAmount) {
                return res.status(400).json({
                    success: false,
                    error: `Overpayment detected: received NPR ${paidAmount}, expected NPR ${expectedAmount}.`
                });
            }

            const normalizedOrderTxn = normalizeTransactionCode(order.transaction_code_normalized || order.transaction_code);
            const normalizedConfirmedTxn = normalizeTransactionCode(confirmed_transaction_code);
            if (!normalizedConfirmedTxn) {
                return res.status(400).json({
                    success: false,
                    error: 'Confirmed transaction reference is required.'
                });
            }
            if (normalizedOrderTxn && normalizedConfirmedTxn !== normalizedOrderTxn) {
                return res.status(400).json({
                    success: false,
                    error: `Transaction reference mismatch: entered '${normalizedConfirmedTxn}', expected '${normalizedOrderTxn}'.`
                });
            }

            const txnToCheck = normalizedOrderTxn || normalizedConfirmedTxn;
            if (txnToCheck) {
                const duplicateOrder = await Order.findOne({
                    id: { $ne: order.id },
                    $or: [
                        { transaction_code_normalized: txnToCheck },
                        { confirmed_transaction_code: txnToCheck },
                        { transaction_code: order.transaction_code || txnToCheck }
                    ],
                    status: { $ne: 'cancelled' },
                    payment_verified: { $ne: 'rejected' }
                }).lean();

                if (duplicateOrder) {
                    return res.status(400).json({
                        success: false,
                        error: `Duplicate transaction detected: '${txnToCheck}' is already used in Order #${duplicateOrder.id}.`
                    });
                }
                order.transaction_code_normalized = txnToCheck;
            }

            order.paid_amount = paidAmount;
            order.confirmed_transaction_code = normalizedConfirmedTxn;
            order.payment_verified = 'verified';
            order.verified_by = verifier;
            order.verified_at = now;
            if (verification_note !== undefined) {
                order.verification_note = verification_note;
                order.admin_notes = verification_note;
            }
            // If order was already in 'processing', verifying payment marks it 'completed'; otherwise move to 'processing'
            if (order.status === 'processing') {
                order.status = 'completed';
            } else if (order.status === 'pending' || order.status === 'cancelled') {
                order.status = 'processing';
            }
        } else {
            order.payment_verified = 'rejected';
            order.verified_by = verifier;
            order.verified_at = now;
            const note = verification_note || 'Payment verification rejected by admin';
            order.verification_note = note;
            order.admin_notes = note;
            order.status = 'cancelled';
            order.messages.push({
                sender: 'admin',
                sender_name: verifier,
                text: note,
                created_at: now
            });
        }

        order.updated_at = now;
        await order.save();

        if (action === 'reject') {
            const savedMsg = order.messages[order.messages.length - 1];
            if (savedMsg) {
                broadcastOrderMessage(order.id, order.user_id, savedMsg.toObject ? savedMsg.toObject() : savedMsg, order.admin_notes);
            }
        }

        if (action === 'verify' && !order.supplier_order_id) {
            try {
                const supplierSettings = await supplierService.getSettings();
                if (supplierSettings && supplierSettings.auto_dispatch === 1) {
                    await supplierService.dispatchOrder(order);
                }
            } catch (dispatchErr) {
                console.error('Post-verification auto dispatch error:', dispatchErr);
            }
        }

        const finalOrder = await Order.findOne({ id: order.id }).lean();
        broadcastOrderUpdate(finalOrder);

        res.json({
            success: true,
            message: action === 'verify'
                ? `Payment verified for Order #${order.id}!`
                : `Payment rejected and Order #${order.id} cancelled.`,
            order: finalOrder
        });
    } catch (err) {
        console.error('Verify payment error:', err);
        res.status(500).json({ success: false, error: 'Failed to verify payment.' });
    }
});

// Update Order Status (Pending -> Processing -> Completed / Cancelled)
router.put('/orders/:id/status', async (req, res) => {
    try {
        const { status, admin_notes } = req.body;
        const orderId = req.params.id;

        const validStatuses = ['pending', 'processing', 'completed', 'failed', 'cancelled'];
        if (!validStatuses.includes(status)) {
            return res.status(400).json({ success: false, error: 'Invalid status value.' });
        }

        const existingOrder = await Order.findOne({ id: orderId }).lean();
        if (!existingOrder) {
            return res.status(404).json({ success: false, error: 'Order not found.' });
        }

        if (status === 'completed') {
            if (existingOrder.payment_verified !== 'verified') {
                return res.status(400).json({
                    success: false,
                    error: 'Cannot mark order as completed before payment is verified. Please confirm money received first.'
                });
            }
            if (existingOrder.supplier_status !== 'SUCCESS') {
                return res.status(400).json({
                    success: false,
                    error: 'Cannot mark order as completed before supplier top-up succeeds. Please dispatch to supplier first.'
                });
            }
        }

        const updateData = {
            status,
            updated_at: new Date()
        };
        if (admin_notes !== undefined) {
            updateData.admin_notes = admin_notes;
        }

        const updated = await Order.findOneAndUpdate(
            { id: orderId },
            { $set: updateData },
            { returnDocument: 'after' }
        ).lean();

        if (!updated) {
            return res.status(404).json({ success: false, error: 'Order not found.' });
        }

        broadcastOrderUpdate(updated);
        res.json({ success: true, message: `Order marked as ${status}!`, order: updated });
    } catch (err) {
        console.error('Update order status error:', err);
        res.status(500).json({ success: false, error: 'Failed to update order status' });
    }
});

// Send Admin Reply to Order (HTTP REST + WebSocket broadcast)
router.post('/orders/:id/reply', async (req, res) => {
    try {
        const orderId = req.params.id;
        const { text, status, reject_payment } = req.body || {};

        const result = await saveAndBroadcastOrderMessage({
            orderId,
            text,
            user: req.user
        });

        if (!result.ok) {
            return res.status(result.status || 400).json({ success: false, error: result.error });
        }

        let finalOrder = result.order;

        if (reject_payment || (status && ['pending', 'processing', 'failed', 'cancelled'].includes(status))) {
            const updateFields = { updated_at: new Date() };
            if (reject_payment) {
                updateFields.payment_verified = 'rejected';
                updateFields.verified_by = req.user?.name || 'Admin';
                updateFields.verified_at = new Date();
                updateFields.verification_note = result.message.text;
                updateFields.status = status || 'cancelled';
            } else if (status) {
                updateFields.status = status;
            }
            finalOrder = await Order.findOneAndUpdate(
                { id: orderId },
                { $set: updateFields },
                { returnDocument: 'after' }
            ).lean();
            broadcastOrderUpdate(finalOrder);
        }

        res.json({
            success: true,
            message: result.message,
            order: finalOrder
        });
    } catch (err) {
        console.error('Admin order reply error:', err);
        res.status(500).json({ success: false, error: 'Failed to send reply.' });
    }
});

// Delete Order
router.delete('/orders/:id', async (req, res) => {
    try {
        const orderId = req.params.id;
        const deleted = await Order.findOneAndDelete({ id: orderId }).lean();

        if (!deleted) {
            return res.status(404).json({ success: false, error: 'Order not found.' });
        }

        if (deleted.screenshot_path && deleted.screenshot_path.startsWith('/uploads/')) {
            const uploadsFile = path.join(__dirname, '..', 'uploads', path.basename(deleted.screenshot_path));
            if (fs.existsSync(uploadsFile)) {
                fs.unlink(uploadsFile, (err) => {
                    if (err) console.error('Failed to remove order screenshot:', err);
                });
            }
        }

        res.json({ success: true, message: `Order #${orderId} deleted.` });
    } catch (err) {
        console.error('Delete order error:', err);
        res.status(500).json({ success: false, error: 'Failed to delete order' });
    }
});

// Dispatch Order to Gaming Supplier API Manually
router.post('/orders/:id/dispatch-supplier', async (req, res) => {
    try {
        const orderId = req.params.id;
        const order = await Order.findOne({ id: orderId });

        if (!order) {
            return res.status(404).json({ success: false, error: 'Order not found.' });
        }

        if (order.payment_verified !== 'verified') {
            return res.status(400).json({
                success: false,
                error: 'Cannot dispatch to supplier before payment is verified and money receipt is confirmed.'
            });
        }

        const result = await supplierService.dispatchOrder(order);
        const updated = await Order.findOne({ id: orderId }).lean();
        if (updated) {
            broadcastOrderUpdate(updated);
        }

        res.json({
            success: result.success,
            message: result.message || 'Dispatched to supplier API.',
            result,
            order: updated
        });
    } catch (err) {
        console.error('Dispatch supplier error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// 3. Games Management (Add, Edit, Delete)
router.get('/games', async (req, res) => {
    try {
        const games = await Game.find().sort({ sort_order: 1, id: 1 }).lean();
        const packages = await Package.find().sort({ sort_order: 1, price: 1 }).lean();

        const gamesWithPackages = games.map(g => ({
            ...g,
            packages: sortGamePackages(g, packages.filter(p => p.game_id === g.id))
        }));

        res.json({ success: true, games: gamesWithPackages });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.post('/games', async (req, res) => {
    try {
        const {
            name, slug, category, requires_server_id,
            server_id_label, player_id_label, player_id_placeholder,
            currency_name, image_url, sort_order
        } = req.body;

        if (!name || !slug) {
            return res.status(400).json({ success: false, error: 'Game Name and Slug are required.' });
        }

        const cleanSlug = slug.toLowerCase().replace(/[^a-z0-9-]/g, '-');
        const gameId = await getNextSequence('game_id');

        const newGame = await Game.create({
            id: gameId,
            name: name.trim(),
            slug: cleanSlug,
            category: category || 'Mobile Games',
            requires_server_id: requires_server_id ? 1 : 0,
            server_id_label: server_id_label || 'Server ID',
            player_id_label: player_id_label || 'Player ID',
            player_id_placeholder: player_id_placeholder || 'Enter Player ID',
            currency_name: currency_name || 'Diamonds',
            image_url: image_url || '/assets/games/default.png',
            sort_order: sort_order || 99,
            is_active: 1
        });

        res.json({ success: true, message: 'Game added successfully!', game: newGame });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.put('/games/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const {
            name, slug, category, requires_server_id,
            server_id_label, player_id_label, player_id_placeholder,
            currency_name, image_url, is_active, sort_order
        } = req.body;

        const updateData = {};
        if (name !== undefined) updateData.name = name;
        if (slug !== undefined) updateData.slug = slug.toLowerCase().replace(/[^a-z0-9-]/g, '-');
        if (category !== undefined) updateData.category = category;
        if (requires_server_id !== undefined) updateData.requires_server_id = Number(requires_server_id);
        if (server_id_label !== undefined) updateData.server_id_label = server_id_label;
        if (player_id_label !== undefined) updateData.player_id_label = player_id_label;
        if (player_id_placeholder !== undefined) updateData.player_id_placeholder = player_id_placeholder;
        if (currency_name !== undefined) updateData.currency_name = currency_name;
        if (image_url !== undefined) updateData.image_url = image_url;
        if (is_active !== undefined) updateData.is_active = Number(is_active);
        if (sort_order !== undefined) updateData.sort_order = Number(sort_order);

        const updated = await Game.findOneAndUpdate(
            { id: id },
            { $set: updateData },
            { returnDocument: 'after' }
        ).lean();

        res.json({ success: true, message: 'Game updated successfully!', game: updated });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.delete('/games/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        await Package.deleteMany({ game_id: id });
        await Game.deleteOne({ id: id });
        res.json({ success: true, message: 'Game and associated packages deleted.' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// 4. Packages Management (Add, Edit, Delete)
router.post('/packages', async (req, res) => {
    try {
        const { game_id, name, amount, price, original_price, badge, supplier_sku, sort_order } = req.body;

        if (!game_id || !name || price === undefined) {
            return res.status(400).json({ success: false, error: 'Game, Package Name, and Price are required.' });
        }

        const pkgId = await getNextSequence('package_id');
        const newPkg = await Package.create({
            id: pkgId,
            game_id: Number(game_id),
            name: name.trim(),
            amount: Number(amount) || 0,
            price: Number(price),
            original_price: original_price ? Number(original_price) : null,
            badge: badge || '',
            supplier_sku: supplier_sku || '',
            sort_order: Number(sort_order) || 0,
            is_active: 1
        });

        res.json({ success: true, message: 'Package added successfully!', package: newPkg });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.put('/packages/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const { name, amount, price, original_price, badge, supplier_sku, is_active, sort_order } = req.body;

        const updateData = {};
        if (name !== undefined) updateData.name = name;
        if (amount !== undefined) updateData.amount = Number(amount);
        if (price !== undefined) updateData.price = Number(price);
        if (original_price !== undefined) updateData.original_price = original_price ? Number(original_price) : null;
        if (badge !== undefined) updateData.badge = badge;
        if (supplier_sku !== undefined) updateData.supplier_sku = supplier_sku;
        if (is_active !== undefined) updateData.is_active = Number(is_active);
        if (sort_order !== undefined) updateData.sort_order = Number(sort_order);

        const updated = await Package.findOneAndUpdate(
            { id: id },
            { $set: updateData },
            { returnDocument: 'after' }
        ).lean();

        res.json({ success: true, message: 'Package updated successfully!', package: updated });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.delete('/packages/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        await Package.deleteOne({ id: id });
        res.json({ success: true, message: 'Package deleted.' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// 5. Customer Users Management
router.get('/users', async (req, res) => {
    try {
        const users = await User.find().sort({ created_at: -1 }).lean();

        // Get order counts for each user
        const userOrders = await Order.aggregate([
            { $group: { _id: '$user_id', count: { $sum: 1 } } }
        ]);
        const orderCountMap = {};
        userOrders.forEach(o => {
            if (o._id) orderCountMap[o._id] = o.count;
        });

        const usersWithStats = users.map(u => ({
            id: u.id,
            name: u.name,
            email: u.email,
            phone: u.phone,
            role: u.role,
            wallet_balance: u.wallet_balance,
            status: u.status,
            created_at: u.created_at,
            order_count: orderCountMap[u.id] || 0
        }));

        res.json({ success: true, users: usersWithStats });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.put('/users/:id/balance', async (req, res) => {
    try {
        const userId = Number(req.params.id);
        if (!Number.isInteger(userId) || userId <= 0) {
            return res.status(400).json({ success: false, error: 'Invalid user ID.' });
        }

        const { amount, action } = req.body || {}; // action: 'add' or 'set'
        if (!['add', 'set'].includes(action)) {
            return res.status(400).json({ success: false, error: 'Invalid action. Must be "add" or "set".' });
        }

        if (
            amount === undefined ||
            amount === null ||
            amount === '' ||
            typeof amount === 'boolean' ||
            (typeof amount === 'string' && amount.trim() === '')
        ) {
            return res.status(400).json({ success: false, error: 'Valid numeric amount is required.' });
        }

        const numericAmount = Number(amount);
        if (!Number.isFinite(numericAmount) || numericAmount < 0) {
            return res.status(400).json({ success: false, error: 'Amount must be a non-negative finite number.' });
        }
        if (action === 'add' && numericAmount === 0) {
            return res.status(400).json({ success: false, error: 'Amount to add must be greater than 0.' });
        }

        let updated;
        if (action === 'add') {
            updated = await User.findOneAndUpdate(
                { id: userId },
                { $inc: { wallet_balance: numericAmount } },
                { returnDocument: 'after' }
            );
        } else {
            updated = await User.findOneAndUpdate(
                { id: userId },
                { $set: { wallet_balance: numericAmount } },
                { returnDocument: 'after' }
            );
        }

        if (!updated) {
            return res.status(404).json({ success: false, error: 'User not found.' });
        }

        res.json({
            success: true,
            message: 'Wallet balance updated!',
            user: {
                id: updated.id,
                name: updated.name,
                email: updated.email,
                wallet_balance: updated.wallet_balance
            }
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// 6. Payment Accounts Management
const qrStorage = multer.diskStorage({
    destination: function (req, file, cb) {
        const qrDir = path.join(__dirname, '..', 'uploads', 'qr');
        if (!fs.existsSync(qrDir)) {
            fs.mkdirSync(qrDir, { recursive: true });
        }
        cb(null, qrDir);
    },
    filename: function (req, file, cb) {
        const safeId = String(req.params.id || 'payment').replace(/[^a-z0-9_-]/gi, '');
        const ext = path.extname(file.originalname).toLowerCase() || '.png';
        cb(null, `qr-${safeId}-${Date.now()}${ext}`);
    }
});

const qrUpload = multer({
    storage: qrStorage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const allowed = /jpeg|jpg|png|webp|gif|svg/;
        const extOk = allowed.test(path.extname(file.originalname).toLowerCase());
        const mimeOk = allowed.test(file.mimetype);
        if (extOk && mimeOk) return cb(null, true);
        cb(new Error('Only image files (JPG, PNG, WEBP, GIF, SVG) are allowed for QR codes.'));
    }
});

router.get('/payment-accounts', async (req, res) => {
    try {
        const accounts = await PaymentAccount.find({
            id: { $in: ALLOWED_PAYMENT_METHODS }
        }).lean();
        res.json({ success: true, accounts });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.post('/payment-accounts/:id/qr', qrUpload.single('qr'), async (req, res) => {
    try {
        const id = req.params.id;
        if (!req.file) {
            return res.status(400).json({ success: false, error: 'Please select a QR image file.' });
        }

        const qrPath = `/uploads/qr/${req.file.filename}`;
        const updated = await PaymentAccount.findOneAndUpdate(
            { id },
            {
                $set: { qr_image: qrPath },
                $setOnInsert: { id, title: id.toUpperCase(), is_active: 1 }
            },
            { returnDocument: 'after', upsert: true }
        ).lean();

        res.json({
            success: true,
            message: 'Payment QR image uploaded!',
            qr_image: qrPath,
            account: updated
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.put('/payment-accounts/:id', async (req, res) => {
    try {
        const id = req.params.id;
        const { title, account_name, account_number, qr_image, instructions, is_active } = req.body;

        const updateData = {};
        if (title !== undefined) updateData.title = title;
        if (account_name !== undefined) updateData.account_name = account_name;
        if (account_number !== undefined) updateData.account_number = account_number;
        if (qr_image !== undefined) updateData.qr_image = qr_image;
        if (instructions !== undefined) updateData.instructions = instructions;
        if (is_active !== undefined) updateData.is_active = Number(is_active);

        const updated = await PaymentAccount.findOneAndUpdate(
            { id: id },
            { $set: updateData },
            { returnDocument: 'after', upsert: true }
        ).lean();

        res.json({ success: true, message: 'Payment method updated!', account: updated });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// 7. Supplier API Settings & Live Balance Check
router.get('/supplier-settings', async (req, res) => {
    try {
        const settings = await supplierService.getSettings();
        res.json({ success: true, settings });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.put('/supplier-settings', async (req, res) => {
    try {
        const updated = await supplierService.updateSettings(req.body);
        res.json({ success: true, message: 'Supplier API settings saved!', settings: updated });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.get('/supplier-balance', async (req, res) => {
    try {
        const balanceData = await supplierService.checkBalance();
        res.json(balanceData);
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// 8. 1-Click Complete MongoDB Database JSON Export / Backup
router.get('/backup-db', async (req, res) => {
    try {
        const users = await User.find().lean();
        const games = await Game.find().lean();
        const packages = await Package.find().lean();
        const orders = await Order.find().lean();
        const paymentAccounts = await PaymentAccount.find().lean();
        const supplierSettings = await SupplierSettings.findOne({ id: 1 }).lean();
        const siteSettings = await SiteSettings.findOne({ id: 1 }).lean();

        const backupData = {
            export_date: new Date().toISOString(),
            database_engine: 'MongoDB',
            collections: {
                users,
                games,
                packages,
                orders,
                paymentAccounts,
                supplierSettings,
                siteSettings
            }
        };

        const filename = `thakuri_gaming_mongodb_backup_${new Date().toISOString().slice(0, 10)}.json`;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(JSON.stringify(backupData, null, 2));
    } catch (err) {
        console.error('Backup error:', err);
        res.status(500).json({ success: false, error: 'Database backup failed.' });
    }
});

module.exports = router;
