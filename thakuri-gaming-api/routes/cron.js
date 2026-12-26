const express = require('express');
const crypto = require('node:crypto');
const router = express.Router();
const supplierService = require('../services/supplier_service');

function isAuthorizedCronRequest(req) {
    const secret = (process.env.CRON_SECRET || '').trim();
    if (!secret) {
        return { ok: false, status: 503, error: 'CRON_SECRET is not configured on the server.' };
    }

    const authHeader = String(req.headers['authorization'] || '').trim();
    if (!authHeader.startsWith('Bearer ')) {
        return { ok: false, status: 401, error: 'Unauthorized cron request.' };
    }

    const token = authHeader.slice(7).trim();
    const a = Buffer.from(token, 'utf8');
    const b = Buffer.from(secret, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return { ok: false, status: 401, error: 'Unauthorized cron request.' };
    }

    return { ok: true };
}

// GET /api/cron/poll-matrix-orders — Protected Vercel Cron endpoint for read-only Matrix status polling
router.get('/poll-matrix-orders', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = isAuthorizedCronRequest(req);
    if (!auth.ok) {
        return res.status(auth.status).json({ success: false, error: auth.error });
    }

    try {
        const result = await supplierService.pollDelayedOrders();
        return res.json({ success: true, ...result });
    } catch (err) {
        console.error('Cron poll-matrix-orders error:', err);
        return res.status(500).json({ success: false, error: 'Polling run failed.' });
    }
});

module.exports = router;
