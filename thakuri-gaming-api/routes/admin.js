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
    Media,
    PasswordAccessRequest,
    PasswordAccessAudit,
    getNextSequence
} = require('../database/db');
const { adminMiddleware, isAuthorizedOwner, ownerMiddleware, generateToken, verifyToken } = require('../services/auth_service');
const supplierService = require('../services/supplier_service');
const { broadcastOrderUpdate, broadcastOrderMessage, saveAndBroadcastOrderMessage } = require('../services/ws_service');
const { ALLOWED_PAYMENT_METHODS, normalizeTransactionCode } = require('../services/payment_verification_service');
const { sortGamePackages } = require('../utils/packageSort');
const { DEFAULT_SITE_DESIGN, mergeAndSanitizeSiteDesign } = require('../utils/siteDesign');
const { getPackageAvailability } = require('../utils/packageAvailability');
const { decryptSecret } = require('../utils/fieldCrypto');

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
        res.set('Cache-Control', 'no-store');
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
        const siteSettings = await SiteSettings.findOne({ id: 1 }).lean();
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
                supplierProvider: supplier ? supplier.provider_name : 'SmileOne',
                ordersPaused: Boolean(siteSettings && Number(siteSettings.orders_paused) === 1),
                pausedAt: siteSettings?.paused_at || null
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
        res.set('Cache-Control', 'no-store');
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


        const rawOrders = await Order.find(query).select('+account_password').sort({ created_at: -1 }).lean();
        await supplierService.syncPendingMatrixOrders(rawOrders);
        const orders = rawOrders.map(o => {
            const hasPassword = Boolean(o.account_password && String(o.account_password).length > 0);
            const safeOrder = { ...o };
            delete safeOrder.account_password;
            safeOrder.has_account_password = hasPassword;
            safeOrder.account_password_masked = hasPassword ? '••••••••••••' : null;
            return safeOrder;
        });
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

        const order = await Order.findOne({ id: orderId }).select('+account_password');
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
            // Payment verification alone must NEVER mark an order 'completed' (only confirmed delivery/Matrix SUCCESS can)
            if (order.status === 'pending' || order.status === 'cancelled' || order.status === 'processing') {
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

        let autoDispatchResult = null;
        if (action === 'verify' && order.order_type !== 'customer_support' && !order.supplier_order_id && order.status !== 'on_hold') {
            autoDispatchResult = await supplierService.runAutoDispatchAfterVerification(order, 'Admin verify');
        }

        const finalOrder = await Order.findOne({ id: order.id }).lean();
        broadcastOrderUpdate(finalOrder);

        const dispatchError = autoDispatchResult && !autoDispatchResult.success
            ? (autoDispatchResult.message || 'Auto-dispatch failed.')
            : null;

        res.json({
            success: true,
            message: action === 'verify'
                ? (dispatchError
                    ? `Payment verified for Order #${order.id}, but auto-dispatch failed: ${dispatchError}`
                    : `Payment verified for Order #${order.id}!`)
                : `Payment rejected and Order #${order.id} cancelled.`,
            ...(autoDispatchResult ? { auto_dispatch_result: autoDispatchResult } : {}),
            ...(dispatchError ? { dispatch_error: dispatchError } : {}),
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
        const { status, admin_notes, manual_topup_confirmed } = req.body;
        const orderId = req.params.id;

        const validStatuses = ['pending', 'processing', 'on_hold', 'completed', 'failed', 'cancelled'];
        if (!validStatuses.includes(status)) {
            return res.status(400).json({ success: false, error: 'Invalid status value.' });
        }

        const existingOrder = await Order.findOne({ id: orderId }).lean();
        if (!existingOrder) {
            return res.status(404).json({ success: false, error: 'Order not found.' });
        }

        if (status === 'on_hold') {
            const holdCheck = supplierService.canHoldOrder(existingOrder);
            if (!holdCheck.allowed) {
                return res.status(400).json({
                    success: false,
                    error: holdCheck.reason
                });
            }
        }

        if (status === 'completed') {
            if (existingOrder.status === 'on_hold') {
                return res.status(400).json({
                    success: false,
                    error: 'Order is On Hold. Move it to Processing and complete manual top-up before marking Completed.'
                });
            }
            if (existingOrder.payment_verified !== 'verified') {
                return res.status(400).json({
                    success: false,
                    error: 'Cannot mark order as completed before payment is verified. Please confirm money received first.'
                });
            }
            if (existingOrder.supplier_order_id && existingOrder.supplier_status !== 'SUCCESS') {
                return res.status(400).json({
                    success: false,
                    error: 'Cannot mark supplier-dispatched order as completed before supplier top-up succeeds.'
                });
            }
            if (existingOrder.was_on_hold && manual_topup_confirmed !== true && !existingOrder.manual_topup_confirmed) {
                return res.status(400).json({
                    success: false,
                    code: 'MANUAL_TOPUP_CONFIRMATION_REQUIRED',
                    error: 'Manual top-up confirmation is required before marking a held order as Completed.'
                });
            }
        }

        const updateData = {
            status,
            updated_at: new Date()
        };
        if (status === 'on_hold') {
            updateData.was_on_hold = true;
            updateData.manual_topup_confirmed = false;
            updateData.manual_topup_confirmed_at = null;
            updateData.manual_topup_confirmed_by = null;
        } else if (status === 'completed' && existingOrder.was_on_hold && manual_topup_confirmed === true) {
            updateData.manual_topup_confirmed = true;
            updateData.manual_topup_confirmed_at = new Date();
            updateData.manual_topup_confirmed_by = req.user?.name || 'Admin';
        }
        if (admin_notes !== undefined) {
            updateData.admin_notes = admin_notes;
        }

        const filter = status === 'on_hold'
            ? {
                id: orderId,
                status: { $nin: ['on_hold', 'completed', 'failed', 'cancelled'] },
                $or: [
                    { supplier_order_id: null },
                    { supplier_order_id: '' },
                    { supplier_order_id: { $exists: false } }
                ]
            }
            : { id: orderId };

        const updated = await Order.findOneAndUpdate(
            filter,
            { $set: updateData },
            { returnDocument: 'after' }
        ).lean();

        if (!updated) {
            return res.status(409).json({
                success: false,
                error: status === 'on_hold'
                    ? 'Order state changed concurrently and could not be placed On Hold.'
                    : 'Order not found.'
            });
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
        res.set('Cache-Control', 'no-store');
        const orderId = req.params.id;
        const deleted = await Order.findOneAndDelete({ id: orderId }).lean();

        if (!deleted) {
            return res.status(404).json({ success: false, error: 'Order not found.' });
        }

        if (deleted.screenshot_path && deleted.screenshot_path.startsWith('/api/media/')) {
            const mediaId = path.basename(deleted.screenshot_path);
            await Media.deleteOne({ id: mediaId }).catch((err) => {
                console.error('Failed to remove order media:', err);
            });
        } else if (deleted.screenshot_path && deleted.screenshot_path.startsWith('/uploads/')) {
            const baseUploadsDir = process.env.VERCEL
                ? path.join('/tmp', 'uploads')
                : path.join(__dirname, '..', 'uploads');
            const uploadsFile = path.join(baseUploadsDir, path.basename(deleted.screenshot_path));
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
        const order = await Order.findOne({ id: orderId }).select('+account_password');

        if (!order) {
            return res.status(404).json({ success: false, error: 'Order not found.' });
        }

        if (order.order_type === 'customer_support') {
            return res.status(400).json({
                success: false,
                error: 'Customer Support Top-Up orders are manual-only and cannot be dispatched to Matrix API.'
            });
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

// Check Order Status from Matrix Supplier API
router.post('/orders/:id/check-supplier-status', async (req, res) => {
    try {
        const orderId = req.params.id;
        const order = await Order.findOne({ id: orderId }).select('+account_password');
        if (!order) {
            return res.status(404).json({ success: false, error: 'Order not found.' });
        }

        if (order.order_type === 'customer_support') {
            return res.status(400).json({
                success: false,
                error: 'Customer Support Top-Up orders are manual-only and cannot be dispatched to Matrix API.'
            });
        }

        const result = await supplierService.checkOrderStatus(order);
        if (result.success && result.order) {
            broadcastOrderUpdate(result.order);
        }

        res.json({
            success: result.success,
            status: result.status,
            message: result.message || `Supplier status: ${result.status || 'UNKNOWN'}`,
            order: result.order || null
        });
    } catch (err) {
        console.error('Check supplier status error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// 3. Games Management (Add, Edit, Delete)
router.get('/games', async (req, res) => {
    try {
        const games = await Game.find().sort({ sort_order: 1, id: 1 }).lean();
        const packages = await Package.find()
            .sort({ sort_order: 1, price: 1 }).lean();

        const gamesWithPackages = games.map(g => {
            const enrichedPkgs = sortGamePackages(g, packages.filter(p => p.game_id === g.id)).map(p => {
                const avail = getPackageAvailability(p, g);
                const safePkg = { ...p };
                delete safePkg.matrix_rate;
                safePkg.is_available = avail.available;
                safePkg.availability_status = avail.admin_status;
                safePkg.availability_reason = avail.reason;
                return safePkg;
            });
            const availableCount = enrichedPkgs.filter(p => p.is_available).length;
            return {
                ...g,
                is_available: availableCount > 0,
                available_package_count: availableCount,
                availability_status: availableCount > 0 ? 'AVAILABLE' : 'NOT AVAILABLE',
                packages: enrichedPkgs
            };
        });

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
        const { game_id, name, amount, price, original_price, badge, supplier_sku, matrix_product_id, matrix_variant_id, matrix_player_fields, matrix_rate, sort_order } = req.body;

        if (!game_id || !name || price === undefined || price === '') {
            return res.status(400).json({ success: false, error: 'Game, Package Name, and Price are required.' });
        }

        const parsedPrice = Number(price);
        if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
            return res.status(400).json({ success: false, error: 'Selling Price must be a valid non-negative number.' });
        }

        let parsedOriginalPrice = null;
        if (original_price !== undefined && original_price !== null && String(original_price).trim() !== '') {
            parsedOriginalPrice = Number(original_price);
            if (!Number.isFinite(parsedOriginalPrice) || parsedOriginalPrice < 0) {
                return res.status(400).json({ success: false, error: 'Original Price must be a valid non-negative number.' });
            }
        }

        let parsedMatrixRate = null;
        if (matrix_rate !== undefined && matrix_rate !== null && String(matrix_rate).trim() !== '') {
            parsedMatrixRate = Number(matrix_rate);
            if (!Number.isFinite(parsedMatrixRate) || parsedMatrixRate < 0) {
                return res.status(400).json({ success: false, error: 'Matrix Rate must be a valid non-negative number.' });
            }
        }

        const pkgId = await getNextSequence('package_id');
        const newPkg = await Package.create({
            id: pkgId,
            game_id: Number(game_id),
            name: name.trim(),
            amount: Number(amount) || 0,
            price: parsedPrice,
            original_price: parsedOriginalPrice,
            badge: badge || '',
            supplier_sku: supplier_sku || '',
            matrix_product_id: matrix_product_id || '',
            matrix_variant_id: matrix_variant_id || '',
            matrix_player_fields: Array.isArray(matrix_player_fields) ? matrix_player_fields : [],
            matrix_rate: parsedMatrixRate,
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
        const { name, amount, price, original_price, badge, supplier_sku, matrix_product_id, matrix_variant_id, matrix_player_fields, matrix_rate, is_active, sort_order } = req.body;

        const updateData = {};
        if (name !== undefined) updateData.name = name;
        if (amount !== undefined) updateData.amount = Number(amount);
        if (price !== undefined) {
            const parsedPrice = Number(price);
            if (price === '' || price === null || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
                return res.status(400).json({ success: false, error: 'Selling Price must be a valid non-negative number.' });
            }
            updateData.price = parsedPrice;
        }
        if (original_price !== undefined) {
            if (original_price === '' || original_price === null || String(original_price).trim() === '') {
                updateData.original_price = null;
            } else {
                const parsedOriginalPrice = Number(original_price);
                if (!Number.isFinite(parsedOriginalPrice) || parsedOriginalPrice < 0) {
                    return res.status(400).json({ success: false, error: 'Original Price must be a valid non-negative number.' });
                }
                updateData.original_price = parsedOriginalPrice;
            }
        }
        if (badge !== undefined) updateData.badge = badge;
        if (supplier_sku !== undefined) updateData.supplier_sku = supplier_sku;
        if (matrix_product_id !== undefined) updateData.matrix_product_id = String(matrix_product_id || '').trim();
        if (matrix_variant_id !== undefined) updateData.matrix_variant_id = String(matrix_variant_id || '').trim();
        if (matrix_player_fields !== undefined) {
            updateData.matrix_player_fields = Array.isArray(matrix_player_fields) ? matrix_player_fields : [];
        }
        if (matrix_rate !== undefined) {
            if (matrix_rate === '' || matrix_rate === null || String(matrix_rate).trim() === '') {
                updateData.matrix_rate = null;
            } else {
                const parsedMatrixRate = Number(matrix_rate);
                if (!Number.isFinite(parsedMatrixRate) || parsedMatrixRate < 0) {
                    return res.status(400).json({ success: false, error: 'Matrix Rate must be a valid non-negative number.' });
                }
                updateData.matrix_rate = parsedMatrixRate;
            }
        }
        if (is_active !== undefined) updateData.is_active = Number(is_active);
        if (sort_order !== undefined) updateData.sort_order = Number(sort_order);

        const updated = await Package.findOneAndUpdate(
            { id: id },
            { $set: updateData },
            { returnDocument: 'after' }
        ).lean();

        if (!updated) {
            return res.status(404).json({ success: false, error: 'Package not found.' });
        }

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
const qrStorage = multer.memoryStorage();

const qrUpload = multer({
    storage: qrStorage,
    limits: { fileSize: 4 * 1024 * 1024 },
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

        const safeId = String(id || 'payment').replace(/[^a-z0-9_-]/gi, '');
        const mediaId = `qr-${safeId}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
        await Media.create({
            id: mediaId,
            kind: 'payment_qr',
            filename: req.file.originalname || `${mediaId}.png`,
            mime_type: req.file.mimetype || 'image/png',
            size: req.file.size || req.file.buffer.length,
            data: req.file.buffer,
            payment_account_id: id
        });

        const qrPath = `/api/media/${mediaId}`;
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

// 7. Site & Supplier API Settings & Live Balance Check
router.get('/settings', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        let site = await SiteSettings.findOne({ id: 1 }).lean();
        if (!site) {
            site = await SiteSettings.create({ id: 1 });
            site = site.toObject ? site.toObject() : site;
        }
        res.json({
            success: true,
            settings: {
                site_name: site.site_name || 'THAKURI TOPUP CENTER100',
                platform_name: site.site_name || 'THAKURI TOPUP CENTER100',
                phone: site.phone || '9717877741',
                whatsapp: site.whatsapp || '9717877741',
                whatsapp_number: site.whatsapp || '9717877741',
                facebook: site.facebook || '',
                tiktok: site.tiktok || '',
                announcement: site.announcement || ''
            }
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Failed to load settings.' });
    }
});

router.put('/settings', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const body = req.body || {};
        const updateData = {};
        const nextSiteName = body.platform_name !== undefined ? body.platform_name : body.site_name;
        const nextWhatsapp = body.whatsapp_number !== undefined ? body.whatsapp_number : body.whatsapp;

        if (nextSiteName !== undefined) updateData.site_name = String(nextSiteName).trim().slice(0, 120);
        if (nextWhatsapp !== undefined) updateData.whatsapp = String(nextWhatsapp).trim().slice(0, 40);
        if (body.phone !== undefined) updateData.phone = String(body.phone).trim().slice(0, 40);
        if (body.facebook !== undefined) updateData.facebook = String(body.facebook).trim().slice(0, 120);
        if (body.tiktok !== undefined) updateData.tiktok = String(body.tiktok).trim().slice(0, 120);
        if (body.announcement !== undefined) updateData.announcement = String(body.announcement).trim().slice(0, 500);

        const updated = await SiteSettings.findOneAndUpdate(
            { id: 1 },
            { $set: updateData },
            { returnDocument: 'after', upsert: true }
        ).lean();

        res.json({
            success: true,
            message: 'Settings saved!',
            settings: {
                site_name: updated.site_name,
                platform_name: updated.site_name,
                phone: updated.phone,
                whatsapp: updated.whatsapp,
                whatsapp_number: updated.whatsapp,
                facebook: updated.facebook,
                tiktok: updated.tiktok,
                announcement: updated.announcement
            }
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Failed to save settings.' });
    }
});

function sanitizeSupplierSettings(settings) {
    if (!settings) return null;
    const safe = { ...settings };
    delete safe.api_key;
    delete safe.secret_key;
    delete safe.merchant_id;
    delete safe.supplier_api_key;
    return safe;
}

router.get('/supplier-settings', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const settings = await supplierService.getSettings();
        const matrix = supplierService.getPublicMatrixStatus();
        let readiness = null;
        try {
            if (typeof Package?.find === 'function') {
                const pkgs = await Package.find({ is_active: 1 })
                    .select('id matrix_variant_id matrix_product_id supplier_sku matrix_rate')
                    .lean();
                const list = Array.isArray(pkgs) ? pkgs : [];
                const totalPackages = list.length;
                const mappedPackages = list.filter(p =>
                    String(p.matrix_variant_id || '').trim() !== '' &&
                    Number(p.matrix_rate) > 0
                ).length;
                const missingRatesCount = list.filter(p =>
                    p.matrix_rate == null || Number(p.matrix_rate) <= 0
                ).length;
                const all66Confirmed = totalPackages >= 66 && mappedPackages === totalPackages && missingRatesCount === 0;
                const isLiveReady = all66Confirmed && Boolean(matrix.live_orders_allowed) && Boolean(matrix.webhook_configured);
                const reasons = [];
                if (totalPackages < 66) reasons.push(`${totalPackages}/66 packages in DB`);
                if (missingRatesCount > 0) reasons.push(`${missingRatesCount} packages missing Matrix rate`);
                if (!matrix.live_orders_allowed) reasons.push(matrix.live_orders_status || 'MATRIX_ALLOW_LIVE=false');
                if (!matrix.webhook_configured) reasons.push('Webhook not configured');
                readiness = {
                    total_packages: totalPackages,
                    mapped_packages: mappedPackages,
                    missing_rates_count: missingRatesCount,
                    live_products_available: mappedPackages,
                    all_66_confirmed: all66Confirmed,
                    status: isLiveReady ? 'LIVE READY' : 'NOT READY',
                    reason: reasons.join(' • ') || 'All checks passed'
                };
            }
        } catch {
            readiness = null;
        }
        res.json({ success: true, settings: sanitizeSupplierSettings(settings), matrix, readiness });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.put('/supplier-settings', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const updated = await supplierService.updateSettings(req.body);
        const matrix = supplierService.getPublicMatrixStatus();
        res.json({ success: true, message: 'Supplier API settings saved!', settings: sanitizeSupplierSettings(updated), matrix });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.get('/supplier-balance', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const balanceData = await supplierService.checkBalance();
        res.json(balanceData);
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.get('/supplier-products', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const catalog = await supplierService.listProducts();
        res.json(catalog);
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// 1b. Global Service Pause Control (Admin Only — preserves each game's own is_active state)
router.get('/service-status', async (req, res) => {
    try {
        const settings = await SiteSettings.findOne({ id: 1 }).lean();
        res.json({
            success: true,
            orders_paused: Boolean(settings && Number(settings.orders_paused) === 1),
            paused_at: settings?.paused_at || null,
            paused_by: settings?.paused_by || null
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Failed to load service status.' });
    }
});

router.post('/toggle-games-pause', async (req, res) => {
    try {
        const current = await SiteSettings.findOne({ id: 1 }).lean();
        const currentlyPaused = Boolean(current && Number(current.orders_paused) === 1);
        const requested = req.body && typeof req.body.paused === 'boolean'
            ? req.body.paused
            : !currentlyPaused;
        const now = new Date();
        const adminName = req.user?.name || 'Admin';

        const updated = await SiteSettings.findOneAndUpdate(
            { id: 1 },
            {
                $set: {
                    orders_paused: requested ? 1 : 0,
                    paused_at: requested ? now : null,
                    paused_by: requested ? adminName : null
                }
            },
            { returnDocument: 'after', upsert: true }
        ).lean();

        const isPaused = Boolean(updated && Number(updated.orders_paused) === 1);
        res.json({
            success: true,
            orders_paused: isPaused,
            paused_at: updated?.paused_at || null,
            paused_by: updated?.paused_by || null,
            message: isPaused
                ? 'All games paused! New orders are now blocked.'
                : 'All games resumed! Games are back to their previous state.'
        });
    } catch (err) {
        console.error('Toggle games pause error:', err);
        res.status(500).json({ success: false, error: 'Failed to update pause state.' });
    }
});

// 1c. Website Editor (Admin Only — strictly updates SiteSettings.website_design only)
const DEFAULT_WEBSITE_EDITOR_HASH = 'ba1acec7ac1bbf41b8bf4d5e7579c1bf:1d6c504d415b81bd0c490d98756a9936915e63d554691e04a16c2b17accc7d5ca4c33052a705ba480957c6c2ed71959093efdf65aa052089402504b2a1e66e9f';
const editorUnlockAttempts = new Map();

function verifyWebsiteEditorPassword(password) {
    if (typeof password !== 'string' || password.length === 0) {
        return false;
    }
    const envPlain = process.env.WEBSITE_EDITOR_PASSWORD;
    if (typeof envPlain === 'string' && envPlain.length > 0) {
        const a = Buffer.from(password, 'utf8');
        const b = Buffer.from(envPlain, 'utf8');
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    }
    const configuredHash = process.env.WEBSITE_EDITOR_PASSWORD_HASH || DEFAULT_WEBSITE_EDITOR_HASH;
    return verifyAdminPin(password, configuredHash);
}

function requireWebsiteEditorToken(req, res, next) {
    const rawToken = req.headers['x-website-editor-token'];
    const editorToken = typeof rawToken === 'string' ? rawToken.trim() : '';
    const decoded = verifyToken(editorToken);
    if (!decoded || decoded.role !== 'admin' || decoded.scope !== 'website_editor') {
        return res.status(403).json({
            success: false,
            error: 'Website Editor password required',
            code: 'EDITOR_LOCKED'
        });
    }
    return next();
}

router.post('/website-editor/unlock', (req, res) => {
    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const record = editorUnlockAttempts.get(clientIp);

    if (record && record.lockedUntil > now) {
        const retryAfterSec = Math.ceil((record.lockedUntil - now) / 1000);
        return res.status(429).json({
            success: false,
            error: `Too many failed attempts. Try again in ${retryAfterSec}s.`
        });
    }

    const { password } = req.body || {};
    if (!verifyWebsiteEditorPassword(password)) {
        const currentCount = record && record.lockedUntil <= now ? 0 : (record?.count || 0);
        const nextCount = currentCount + 1;
        const lockedUntil = nextCount >= PIN_MAX_ATTEMPTS ? now + PIN_LOCKOUT_MS : 0;
        editorUnlockAttempts.set(clientIp, { count: nextCount, lockedUntil });
        return res.status(401).json({
            success: false,
            error: 'Incorrect password'
        });
    }

    editorUnlockAttempts.delete(clientIp);
    const editorToken = generateToken({
        id: req.user?.id || 0,
        name: req.user?.name || 'Admin',
        role: 'admin',
        scope: 'website_editor'
    }, 2 * 3600);

    return res.json({
        success: true,
        editor_token: editorToken
    });
});

const siteAssetUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 4 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const allowedExt = /^\.(jpe?g|png|webp|gif)$/i;
        const allowedMime = /^image\/(jpeg|jpg|png|webp|gif)$/i;
        const extOk = allowedExt.test(path.extname(file.originalname || '').toLowerCase());
        const mimeOk = allowedMime.test(file.mimetype || '');
        if (extOk && mimeOk) return cb(null, true);
        cb(new Error('Only JPG, PNG, WEBP, or GIF image files are allowed for website assets.'));
    }
});

router.get('/website-editor', requireWebsiteEditorToken, async (req, res) => {
    try {
        const settings = await SiteSettings.findOne({ id: 1 })
            .select('website_design website_design_updated_at website_design_updated_by')
            .lean();
        const design = mergeAndSanitizeSiteDesign(settings?.website_design);
        return res.json({
            success: true,
            design,
            defaults: DEFAULT_SITE_DESIGN,
            updated_at: settings?.website_design_updated_at || null,
            updated_by: settings?.website_design_updated_by || null
        });
    } catch (err) {
        console.error('Website editor load error:', err);
        return res.status(500).json({ success: false, error: 'Failed to load website editor settings.' });
    }
});

router.put('/website-editor', requireWebsiteEditorToken, async (req, res) => {
    try {
        const payload = req.body && typeof req.body.design === 'object' ? req.body.design : req.body;
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
            return res.status(400).json({ success: false, error: 'Invalid website design data.' });
        }

        const sanitized = mergeAndSanitizeSiteDesign(payload);
        const now = new Date();
        const adminName = req.user?.name || 'Admin';

        const updated = await SiteSettings.findOneAndUpdate(
            { id: 1 },
            {
                $set: {
                    website_design: sanitized,
                    website_design_updated_at: now,
                    website_design_updated_by: adminName
                }
            },
            { returnDocument: 'after', upsert: true }
        ).select('website_design website_design_updated_at website_design_updated_by').lean();

        return res.json({
            success: true,
            message: 'Website changes saved! Customer site updated.',
            design: mergeAndSanitizeSiteDesign(updated?.website_design),
            updated_at: updated?.website_design_updated_at || now,
            updated_by: updated?.website_design_updated_by || adminName
        });
    } catch (err) {
        console.error('Website editor save error:', err);
        return res.status(500).json({ success: false, error: 'Failed to save website changes.' });
    }
});

router.post('/website-editor/reset', requireWebsiteEditorToken, async (req, res) => {
    try {
        const now = new Date();
        const adminName = req.user?.name || 'Admin';

        await SiteSettings.findOneAndUpdate(
            { id: 1 },
            {
                $set: {
                    website_design: null,
                    website_design_updated_at: now,
                    website_design_updated_by: adminName
                }
            },
            { returnDocument: 'after', upsert: true }
        );

        return res.json({
            success: true,
            message: 'Website design reset to default!',
            design: mergeAndSanitizeSiteDesign(null),
            updated_at: now,
            updated_by: adminName
        });
    } catch (err) {
        console.error('Website editor reset error:', err);
        return res.status(500).json({ success: false, error: 'Failed to reset website design.' });
    }
});

router.post('/website-editor/upload', requireWebsiteEditorToken, (req, res) => {
    siteAssetUpload.single('image')(req, res, async (uploadErr) => {
        if (uploadErr) {
            return res.status(400).json({ success: false, error: uploadErr.message || 'Image upload failed.' });
        }
        try {
            if (!req.file) {
                return res.status(400).json({ success: false, error: 'Please select an image file.' });
            }
            const rawSlot = String(req.body?.slot || 'asset').toLowerCase().replace(/[^a-z0-9_-]/g, '');
            const allowedSlots = new Set(['banner', 'logo', 'background', 'asset']);
            const slot = allowedSlots.has(rawSlot) ? rawSlot : 'asset';
            const mediaId = `site-${slot}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

            await Media.create({
                id: mediaId,
                kind: 'site_asset',
                filename: req.file.originalname || `${mediaId}.png`,
                mime_type: req.file.mimetype || 'image/png',
                size: req.file.size || req.file.buffer.length,
                data: req.file.buffer
            });

            return res.json({
                success: true,
                message: 'Image uploaded!',
                url: `/api/media/${mediaId}`,
                slot
            });
        } catch (err) {
            console.error('Website asset upload error:', err);
            return res.status(500).json({ success: false, error: 'Failed to store uploaded image.' });
        }
    });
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

// 9. Owner-Approved Admin Password Access & Audit Trail
const ownerVerifyAttempts = new Map();

async function recordPasswordAudit({ orderId, requestId = null, action, req, details = '' }) {
    try {
        const actor = req.ownerUser?.name || req.user?.name || req.user?.email || 'Admin';
        const actorRole = isAuthorizedOwner(req) ? 'owner' : (req.user?.role || 'admin');
        const ip = req.ip || req.socket?.remoteAddress || '';
        await PasswordAccessAudit.create({
            order_id: orderId,
            request_id: requestId,
            action,
            actor,
            actor_role: actorRole,
            ip,
            details
        });
    } catch (err) {
        console.error('Password access audit log error:', err.message);
    }
}

router.get('/owner/status', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const envHash = (process.env.OWNER_PIN_HASH || '').trim();
        let dbHash = '';
        if (!envHash) {
            const site = await SiteSettings.findOne({ id: 1 }).select('+owner_pin_hash').lean();
            dbHash = (site?.owner_pin_hash || '').trim();
        }
        return res.json({ success: true, configured: Boolean(envHash || dbHash) });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to check Owner PIN status.' });
    }
});

router.post('/owner/set-pin', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const { pin, confirm_pin } = req.body || {};
        if (typeof pin !== 'string' || pin.length < 6) {
            return res.status(400).json({ success: false, error: 'Owner PIN must be at least 6 characters.' });
        }
        if (pin !== confirm_pin) {
            return res.status(400).json({ success: false, error: 'Owner PIN and Confirm Owner PIN do not match.' });
        }

        const salt = crypto.randomBytes(16).toString('hex');
        const hash = crypto.scryptSync(pin, salt, 64).toString('hex');
        const combined = `${salt}:${hash}`;

        await SiteSettings.findOneAndUpdate(
            { id: 1 },
            { $set: { owner_pin_hash: combined } },
            { upsert: true }
        );

        return res.json({ success: true, configured: true, message: 'Owner PIN saved securely!' });
    } catch (err) {
        console.error('Set Owner PIN error:', err.message);
        return res.status(500).json({ success: false, error: 'Failed to save Owner PIN.' });
    }
});

router.post('/owner/verify', async (req, res) => {
    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const record = ownerVerifyAttempts.get(clientIp);

    if (record && record.lockedUntil > now) {
        const retryAfterSec = Math.ceil((record.lockedUntil - now) / 1000);
        return res.status(429).json({
            success: false,
            error: `Too many failed Owner PIN attempts. Try again in ${retryAfterSec}s.`
        });
    }

    let configuredHash = (process.env.OWNER_PIN_HASH || '').trim();
    if (!configuredHash) {
        const site = await SiteSettings.findOne({ id: 1 }).select('+owner_pin_hash').lean().catch(() => null);
        configuredHash = (site?.owner_pin_hash || '').trim();
    }
    if (!configuredHash) {
        return res.status(503).json({
            success: false,
            error: 'Owner PIN is not configured on the server.'
        });
    }

    const { pin } = req.body || {};
    if (typeof pin !== 'string' || pin.length === 0) {
        return res.status(400).json({ success: false, error: 'Owner PIN is required.' });
    }

    if (!verifyAdminPin(pin, configuredHash)) {
        const currentCount = record && record.lockedUntil <= now ? 0 : (record?.count || 0);
        const nextCount = currentCount + 1;
        const lockedUntil = nextCount >= PIN_MAX_ATTEMPTS ? now + PIN_LOCKOUT_MS : 0;
        ownerVerifyAttempts.set(clientIp, { count: nextCount, lockedUntil });
        return res.status(401).json({ success: false, error: 'Invalid Owner PIN.' });
    }

    ownerVerifyAttempts.delete(clientIp);
    const ownerToken = generateToken({
        id: req.user?.id ?? 0,
        name: 'Owner',
        role: 'owner',
        is_owner: true,
        auth_type: 'owner_pin'
    }, 15 * 60);

    res.setHeader('Cache-Control', 'no-store');
    return res.json({
        success: true,
        owner_token: ownerToken,
        expires_in: 900
    });
});

router.post('/orders/:id/password-access/request', async (req, res) => {
    try {
        const orderId = req.params.id;
        const reason = String(req.body?.reason || '').trim().slice(0, 240);
        const order = await Order.findOne({ id: orderId }).select('+account_password').lean();
        if (!order) {
            return res.status(404).json({ success: false, error: 'Order not found.' });
        }
        if (!order.account_password) {
            return res.status(400).json({ success: false, error: 'This order has no stored account password.' });
        }

        const now = new Date();
        const existingActive = await PasswordAccessRequest.findOne({
            order_id: orderId,
            status: { $in: ['pending', 'approved'] },
            $or: [{ expires_at: null }, { expires_at: { $gt: now } }]
        }).lean();

        if (existingActive) {
            return res.json({
                success: true,
                already_exists: true,
                request: existingActive,
                message: existingActive.status === 'approved'
                    ? 'Password access is already approved for this order.'
                    : 'Password access request is already pending Owner approval.'
            });
        }

        const reqId = `PAR-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        const requestedBy = req.user?.name || req.user?.email || 'Admin';
        const created = await PasswordAccessRequest.create({
            id: reqId,
            order_id: orderId,
            requested_by: requestedBy,
            reason,
            status: 'pending'
        });

        await recordPasswordAudit({
            orderId,
            requestId: reqId,
            action: 'requested',
            req,
            details: reason || 'Admin requested password access'
        });

        return res.json({
            success: true,
            request: created.toObject ? created.toObject() : created,
            message: 'Password access requested. Waiting for Owner approval.'
        });
    } catch (err) {
        console.error('Password access request error:', err);
        return res.status(500).json({ success: false, error: 'Failed to request password access.' });
    }
});

router.get('/password-access/requests', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const orderId = req.query.order_id ? String(req.query.order_id).trim() : null;
        const filter = orderId ? { order_id: orderId } : {};
        const requests = await PasswordAccessRequest.find(filter).sort({ created_at: -1 }).limit(50).lean();
        const isOwner = isAuthorizedOwner(req);
        const auditLogs = isOwner
            ? await PasswordAccessAudit.find(filter).sort({ created_at: -1 }).limit(50).lean()
            : [];
        return res.json({ success: true, is_owner: isOwner, requests, auditLogs });
    } catch (err) {
        console.error('List password access requests error:', err);
        return res.status(500).json({ success: false, error: 'Failed to fetch password access requests.' });
    }
});

router.post('/password-access/:requestId/approve', ownerMiddleware, async (req, res) => {
    try {
        const { requestId } = req.params;
        const ttlMinutes = Math.min(Math.max(1, Number(req.body?.ttl_minutes) || 10), 30);
        const now = new Date();
        const expiresAt = new Date(now.getTime() + ttlMinutes * 60 * 1000);
        const approver = req.ownerUser?.name || req.user?.name || 'Owner';

        const updated = await PasswordAccessRequest.findOneAndUpdate(
            { id: requestId, status: { $in: ['pending', 'approved'] } },
            {
                $set: {
                    status: 'approved',
                    approved_by: approver,
                    approved_at: now,
                    expires_at: expiresAt
                }
            },
            { returnDocument: 'after' }
        ).lean();

        if (!updated) {
            return res.status(404).json({ success: false, error: 'Password access request not found or already closed.' });
        }

        await recordPasswordAudit({
            orderId: updated.order_id,
            requestId: updated.id,
            action: 'approved',
            req,
            details: `Approved for ${ttlMinutes}m`
        });

        return res.json({ success: true, request: updated, message: `Approved for ${ttlMinutes} minutes.` });
    } catch (err) {
        console.error('Approve password access error:', err);
        return res.status(500).json({ success: false, error: 'Failed to approve password access.' });
    }
});

router.post('/password-access/:requestId/reject', ownerMiddleware, async (req, res) => {
    try {
        const { requestId } = req.params;
        const updated = await PasswordAccessRequest.findOneAndUpdate(
            { id: requestId, status: 'pending' },
            {
                $set: {
                    status: 'rejected',
                    approved_by: req.ownerUser?.name || req.user?.name || 'Owner',
                    approved_at: new Date()
                }
            },
            { returnDocument: 'after' }
        ).lean();

        if (!updated) {
            return res.status(404).json({ success: false, error: 'Pending password access request not found.' });
        }

        await recordPasswordAudit({
            orderId: updated.order_id,
            requestId: updated.id,
            action: 'rejected',
            req,
            details: 'Owner rejected password access request'
        });

        return res.json({ success: true, request: updated, message: 'Password access request rejected.' });
    } catch (err) {
        console.error('Reject password access error:', err);
        return res.status(500).json({ success: false, error: 'Failed to reject password access.' });
    }
});

router.post('/orders/:id/password-access/reveal', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const orderId = req.params.id;
        const mode = req.body?.mode === 'copy' ? 'copy' : 'view';
        const now = new Date();
        const isOwner = isAuthorizedOwner(req);

        let approvedReq = null;
        if (!isOwner) {
            approvedReq = await PasswordAccessRequest.findOne({
                order_id: orderId,
                status: 'approved',
                expires_at: { $gt: now }
            }).lean();

            if (!approvedReq) {
                await recordPasswordAudit({
                    orderId,
                    action: 'denied',
                    req,
                    details: `Unauthorized ${mode} attempt without active Owner approval`
                });
                return res.status(403).json({
                    success: false,
                    error: 'Owner approval is required (or previous approval expired) before viewing or copying this password.'
                });
            }
        }

        const order = await Order.findOne({ id: orderId }).select('+account_password').lean();
        if (!order || !order.account_password) {
            return res.status(404).json({ success: false, error: 'Order or password not found.' });
        }

        if (approvedReq) {
            await PasswordAccessRequest.findOneAndUpdate(
                { id: approvedReq.id },
                { $set: { accessed_count: (approvedReq.accessed_count || 0) + 1, last_accessed_at: now } }
            ).catch(() => {});
        }

        await recordPasswordAudit({
            orderId,
            requestId: approvedReq?.id || null,
            action: mode === 'copy' ? 'copied' : 'viewed',
            req,
            details: isOwner ? 'Direct Owner access' : 'Owner-approved Admin access'
        });

        const plainPassword = decryptSecret(order.account_password);

        return res.json({
            success: true,
            account_password: plainPassword,
            expires_at: approvedReq?.expires_at || null
        });
    } catch (err) {
        console.error('Reveal password error:', err);
        return res.status(500).json({ success: false, error: 'Failed to reveal password.' });
    }
});

router.post('/orders/:id/password-access/hide', async (req, res) => {
    try {
        const orderId = req.params.id;
        const revoke = req.body?.revoke === true;
        if (revoke) {
            await PasswordAccessRequest.findOneAndUpdate(
                { order_id: orderId, status: 'approved' },
                { $set: { status: 'revoked' } }
            ).catch(() => {});
        }
        await recordPasswordAudit({
            orderId,
            action: 'hidden',
            req,
            details: revoke ? 'Password hidden and access closed' : 'Password hidden in Admin UI'
        });
        return res.json({ success: true });
    } catch (err) {
        console.error('Hide password audit error:', err);
        return res.status(500).json({ success: false, error: 'Failed to record hide event.' });
    }
});

module.exports = router;
