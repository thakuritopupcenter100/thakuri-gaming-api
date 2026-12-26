const express = require('express');
const router = express.Router();
const { Media, Order } = require('../database/db');
const { verifyToken } = require('../services/auth_service');

function extractToken(req) {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
        return authHeader.slice(7).trim();
    }
    if (typeof req.query.token === 'string' && req.query.token.trim()) {
        return req.query.token.trim();
    }
    return null;
}

// Serve stored Media from MongoDB with strict access control for order proofs
router.get('/:id', async (req, res) => {
    try {
        const mediaId = String(req.params.id || '').trim();
        if (!mediaId) {
            return res.status(400).json({ success: false, error: 'Invalid media ID.' });
        }

        const media = await Media.findOne({ id: mediaId }).lean();
        if (!media || !media.data) {
            return res.status(404).json({ success: false, error: 'Media not found.' });
        }

        const payloadBuffer = Buffer.isBuffer(media.data)
            ? media.data
            : (media.data.buffer && Buffer.isBuffer(media.data.buffer)
                ? media.data.buffer
                : Buffer.from(media.data.buffer || media.data));

        if (media.kind === 'payment_qr' || media.kind === 'site_asset') {
            res.setHeader('Content-Type', media.mime_type || 'image/png');
            res.setHeader('Cache-Control', 'public, max-age=3600');
            return res.send(payloadBuffer);
        }

        // Order proof screenshots: ONLY Admin or the Customer who owns the order
        const token = extractToken(req);
        if (!token) {
            return res.status(401).json({ success: false, error: 'Authentication required to view order proof.' });
        }

        const decoded = verifyToken(token);
        if (!decoded) {
            return res.status(401).json({ success: false, error: 'Invalid or expired token.' });
        }

        if (decoded.role !== 'admin') {
            let isOwner = Boolean(media.user_id && decoded.id && Number(decoded.id) === Number(media.user_id));
            if (!isOwner && media.order_id) {
                const order = await Order.findOne({ id: media.order_id }).select('user_id').lean();
                isOwner = Boolean(order && order.user_id && decoded.id && Number(order.user_id) === Number(decoded.id));
            }
            if (!isOwner) {
                return res.status(403).json({ success: false, error: 'Access denied. Only the customer or admin can view this proof.' });
            }
        }

        res.setHeader('Content-Type', media.mime_type || 'image/png');
        res.setHeader('Cache-Control', 'private, no-store');
        return res.send(payloadBuffer);
    } catch (err) {
        console.error('Media fetch error:', err);
        return res.status(500).json({ success: false, error: 'Failed to load media.' });
    }
});

module.exports = router;
