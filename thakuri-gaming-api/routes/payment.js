const express = require('express');
const router = express.Router();
const QRCode = require('qrcode');
const { PaymentAccount, Order, Game, Package, SiteSettings } = require('../database/db');
const { authMiddleware } = require('../services/auth_service');
const supplierService = require('../services/supplier_service');
const {
    ALLOWED_PAYMENT_METHODS,
    normalizePaymentMethod,
    normalizeTransactionCode,
    getGatewayCapabilities,
    initiateKhaltiPayment,
    verifyPaymentWithAuthorizedProvider
} = require('../services/payment_verification_service');
const { broadcastOrderUpdate } = require('../services/ws_service');
const { stripInternalOrderFields } = require('../utils/orderSanitizer');
const { getPackageAvailability } = require('../utils/packageAvailability');
const { encryptSecret } = require('../utils/fieldCrypto');

// Get active payment methods and accounts for checkout (only the 3 Personal QR methods)
router.get('/accounts', async (req, res) => {
    try {
        const accounts = await PaymentAccount.find({
            id: { $in: ALLOWED_PAYMENT_METHODS },
            is_active: 1
        }).lean();

        const capabilities = getGatewayCapabilities();
        const orderIndex = new Map(ALLOWED_PAYMENT_METHODS.map((id, idx) => [id, idx]));

        const enriched = accounts
            .sort((a, b) => (orderIndex.get(a.id) ?? 99) - (orderIndex.get(b.id) ?? 99))
            .map((acc) => ({
                ...acc,
                ...(capabilities[acc.id] || {})
            }));

        res.json({
            success: true,
            accounts: enriched,
            capabilities
        });
    } catch (err) {
        console.error('Fetch payment accounts error:', err);
        res.status(500).json({ success: false, error: 'Failed to fetch payment details' });
    }
});

// Payment Verification Endpoint (Authenticated users only; only verifies via authorized Merchant API)
router.post('/verify', authMiddleware, async (req, res) => {
    try {
        const { method, transaction_code, order_id, pidx } = req.body || {};

        const normalizedMethod = normalizePaymentMethod(method);
        if (!normalizedMethod) {
            return res.status(400).json({
                success: false,
                verified: false,
                error: 'Unsupported payment method. Only eSewa Personal QR, Khalti Personal QR, and NIMB Bank Personal QR (Fonepay) are supported.'
            });
        }

        const trimmedTxn = String(transaction_code || '').trim();
        const normalizedTxn = normalizeTransactionCode(trimmedTxn);

        if (normalizedTxn) {
            const existingTxn = await Order.findOne({
                transaction_code_normalized: normalizedTxn,
                id: { $ne: order_id || '' },
                status: { $ne: 'cancelled' },
                payment_verified: { $ne: 'rejected' }
            }).lean();

            if (existingTxn) {
                return res.status(400).json({
                    success: false,
                    verified: false,
                    error: `Transaction ID '${trimmedTxn}' has already been used for Order ${existingTxn.id}. Duplicate submission rejected.`
                });
            }
        }

        const order = order_id ? await Order.findOne({ id: String(order_id).trim() }) : null;
        if (order_id && !order) {
            return res.status(404).json({
                success: false,
                verified: false,
                error: 'Order not found.'
            });
        }
        if (order && req.user.role !== 'admin' && order.user_id && Number(order.user_id) !== Number(req.user.id)) {
            return res.status(403).json({
                success: false,
                verified: false,
                error: 'You are not authorized to verify this order.'
            });
        }

        if (order && order.payment_verified === 'verified') {
            return res.json({
                success: true,
                verified: true,
                already_verified: true,
                status: order.status,
                message: `Order #${order.id} is already verified.`
            });
        }

        const result = await verifyPaymentWithAuthorizedProvider({
            method: normalizedMethod,
            order: order || { id: '', price: 0, expected_amount: 0, transaction_code: trimmedTxn },
            pidx
        });

        if (order && result.verified) {
            order.payment_verified = 'verified';
            order.paid_amount = result.paid_amount;
            order.verified_by = `Authorized API (${normalizedMethod})`;
            order.verified_at = new Date();
            order.verification_note = result.message;
            if (order.status === 'pending') {
                order.status = 'processing';
            }
            order.updated_at = new Date();
            await order.save();
            broadcastOrderUpdate(order.toObject());
        }

        return res.json({
            success: true,
            verified: Boolean(result.verified),
            auto_verification_supported: Boolean(result.auto_verification_supported),
            status: result.status || 'pending',
            method: normalizedMethod,
            transaction_code: trimmedTxn,
            ...(result.amount_mismatch ? {
                amount_mismatch: true,
                paid_amount: result.paid_amount,
                expected_amount: result.expected_amount
            } : {}),
            message: result.message
        });
    } catch (err) {
        console.error('Payment verify error:', err);
        res.status(500).json({ success: false, verified: false, error: err.message });
    }
});

// Initiate Official Khalti ePayment v2 Dynamic QR / Payment Session (Authenticated customers only)
router.post('/khalti/initiate', authMiddleware, async (req, res) => {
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

        if (!process.env.KHALTI_SECRET_KEY) {
            return res.status(400).json({
                success: false,
                dynamic_qr_supported: false,
                error: 'Khalti Merchant API key (KHALTI_SECRET_KEY) is not configured in .env. Use Khalti Personal QR instead.'
            });
        }

        const {
            game_id,
            package_id,
            quantity,
            player_id,
            server_id,
            account_password,
            customer_name,
            customer_phone,
            customer_email
        } = req.body || {};

        const parsedQuantity = (quantity === undefined || quantity === null || String(quantity).trim() === '')
            ? 1
            : Number(quantity);
        if (!Number.isInteger(parsedQuantity) || parsedQuantity < 1) {
            return res.status(400).json({
                success: false,
                error: 'Quantity must be a whole number of at least 1.'
            });
        }

        if (!game_id || !package_id || !player_id || !String(player_id).trim()) {
            return res.status(400).json({
                success: false,
                error: 'Game, package, and Player ID are required.'
            });
        }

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

        const isRoblox = /^(roblox|robux(-code)?)$/i.test(String(game.slug || '').trim()) || /roblox|robux/i.test(String(game.name || ''));
        const resolvedPassword = String(account_password || (isRoblox ? server_id : '') || '').trim();

        if (isRoblox && !resolvedPassword) {
            return res.status(400).json({
                success: false,
                error: 'Roblox Password is required for Robux Code.'
            });
        }

        if (!isRoblox && game.requires_server_id && (!server_id || !String(server_id).trim())) {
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

        const pkgAvail = getPackageAvailability(pkg, game);
        if (!pkgAvail.available) {
            return res.status(400).json({
                success: false,
                unavailable: true,
                error: pkgAvail.message || 'Currently unavailable for top-up.'
            });
        }

        const unitPrice = Number(pkg.price);
        const exactAmount = Math.round(unitPrice * parsedQuantity * 100) / 100;
        const orderId = `TK-${Math.floor(100000 + Math.random() * 900000)}`;
        const userId = req.user.id;

        const newOrder = await Order.create({
            id: orderId,
            user_id: userId,
            user_name: customer_name || req.user.name || 'Customer',
            user_phone: customer_phone || req.user.phone || '',
            user_email: customer_email || req.user.email || '',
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
            player_id: String(player_id).trim(),
            server_id: isRoblox ? null : (server_id ? String(server_id).trim() : null),
            account_password: resolvedPassword ? encryptSecret(resolvedPassword) : null,
            payment_method: 'khalti',
            payment_verified: 'unverified',
            status: 'pending'
        });

        const origin = req.headers.origin || process.env.FRONTEND_URL || 'http://localhost:3000';
        const returnUrl = `${origin}/?khalti_order=${encodeURIComponent(orderId)}`;

        let khaltiSession;
        try {
            khaltiSession = await initiateKhaltiPayment({
                order: newOrder,
                returnUrl,
                websiteUrl: origin
            });
        } catch (initErr) {
            await Order.deleteOne({ id: orderId });
            return res.status(502).json({
                success: false,
                error: initErr.message || 'Failed to initiate Khalti payment session.'
            });
        }

        await Order.updateOne(
            { id: orderId },
            { $set: { pidx: khaltiSession.pidx, updated_at: new Date() } }
        );

        const qrDataUrl = await QRCode.toDataURL(khaltiSession.payment_url, {
            width: 280,
            margin: 2
        });

        const updatedOrder = await Order.findOne({ id: orderId }).lean();
        broadcastOrderUpdate(updatedOrder);

        return res.json({
            success: true,
            dynamic_qr_supported: true,
            order: stripInternalOrderFields(updatedOrder),
            pidx: khaltiSession.pidx,
            payment_url: khaltiSession.payment_url,
            qr_data_url: qrDataUrl,
            expires_at: khaltiSession.expires_at
        });
    } catch (err) {
        console.error('Khalti initiate error:', err);
        res.status(500).json({ success: false, error: err.message || 'Failed to initiate Khalti payment.' });
    }
});

// Verify Official Khalti ePayment v2 Session (Authenticated users only)
router.post('/khalti/verify', authMiddleware, async (req, res) => {
    try {
        const { order_id, pidx } = req.body || {};
        if (!order_id && !pidx) {
            return res.status(400).json({ success: false, verified: false, error: 'order_id or pidx is required.' });
        }

        const order = await Order.findOne(
            order_id ? { id: String(order_id).trim() } : { pidx: String(pidx).trim() }
        );
        if (!order) {
            return res.status(404).json({ success: false, verified: false, error: 'Order not found.' });
        }
        if (req.user.role !== 'admin' && order.user_id && Number(order.user_id) !== Number(req.user.id)) {
            return res.status(403).json({ success: false, verified: false, error: 'You are not authorized to verify this order.' });
        }

        if (order.payment_verified === 'verified') {
            return res.json({
                success: true,
                verified: true,
                already_verified: true,
                order: stripInternalOrderFields(order),
                message: `Order #${order.id} is already verified.`
            });
        }

        const effectivePidx = pidx || order.pidx;
        const result = await verifyPaymentWithAuthorizedProvider({
            method: 'khalti',
            order,
            pidx: effectivePidx
        });

        if (!result.verified) {
            return res.json({
                success: true,
                verified: false,
                auto_verification_supported: result.auto_verification_supported,
                status: order.status,
                ...(result.amount_mismatch ? {
                    amount_mismatch: true,
                    paid_amount: result.paid_amount,
                    expected_amount: result.expected_amount
                } : {}),
                message: result.message
            });
        }

        const providerTxn = String(result.provider_ref || effectivePidx).trim();
        const normalizedTxn = normalizeTransactionCode(providerTxn);

        const duplicateOrder = await Order.findOne({
            id: { $ne: order.id },
            transaction_code_normalized: normalizedTxn,
            status: { $ne: 'cancelled' },
            payment_verified: { $ne: 'rejected' }
        }).lean();

        if (duplicateOrder) {
            return res.status(400).json({
                success: false,
                verified: false,
                error: `Duplicate Khalti transaction '${providerTxn}' already used on Order #${duplicateOrder.id}.`
            });
        }

        order.payment_verified = 'verified';
        order.paid_amount = result.paid_amount;
        order.transaction_code = providerTxn;
        order.transaction_code_normalized = normalizedTxn;
        order.verified_by = 'Khalti ePayment API';
        order.verified_at = new Date();
        order.verification_note = result.message;
        if (order.status === 'pending') {
            order.status = 'processing';
        }
        order.updated_at = new Date();
        await order.save();

        let autoDispatchResult = null;
        if (!order.supplier_order_id && order.status !== 'on_hold') {
            autoDispatchResult = await supplierService.runAutoDispatchAfterVerification(order, 'Khalti verify');
        }

        const finalOrder = await Order.findOne({ id: order.id }).lean();
        broadcastOrderUpdate(finalOrder);

        const dispatchError = autoDispatchResult && !autoDispatchResult.success
            ? (autoDispatchResult.message || 'Auto-dispatch failed.')
            : null;

        return res.json({
            success: true,
            verified: true,
            auto_verification_supported: true,
            ...(autoDispatchResult ? { auto_dispatch_result: autoDispatchResult } : {}),
            ...(dispatchError ? { dispatch_error: dispatchError } : {}),
            order: stripInternalOrderFields(finalOrder),
            message: dispatchError
                ? `Khalti payment verified automatically, but auto-dispatch failed: ${dispatchError}`
                : 'Khalti payment verified automatically!'
        });
    } catch (err) {
        console.error('Khalti verify error:', err);
        res.status(500).json({ success: false, verified: false, error: err.message });
    }
});

module.exports = router;
