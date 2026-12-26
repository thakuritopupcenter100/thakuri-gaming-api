const express = require('express');
const router = express.Router();
const supplierService = require('../services/supplier_service');
const { broadcastOrderUpdate } = require('../services/ws_service');

// POST /api/webhooks/matrix — Receive Matrix Gaming Store order status webhooks
router.post('/matrix', async (req, res) => {
    try {
        const timestamp = req.get('X-Matrix-Timestamp') || '';
        const signature = req.get('X-Matrix-Signature') || '';
        const eventIdHeader = req.get('X-Matrix-Event-Id') || '';
        const eventHeader = (req.get('X-Matrix-Event') || '').trim();

        if (typeof req.rawBody !== 'string' || req.rawBody.length === 0) {
            return res.status(401).json({
                success: false,
                error: 'Missing raw request body for webhook signature verification.'
            });
        }

        const verification = supplierService.verifyWebhookSignature(req.rawBody, timestamp, signature);
        if (!verification.valid) {
            return res.status(401).json({
                success: false,
                error: verification.reason || 'Invalid webhook signature.'
            });
        }

        const resolvedEventType = eventHeader || (req.body && typeof req.body.type === 'string' ? req.body.type.trim() : '');

        // Handle Matrix endpoint.verification challenge after signature & timestamp validation
        if (resolvedEventType === 'endpoint.verification') {
            const challenge = req.body?.challenge;
            if (typeof challenge !== 'string' || challenge.trim().length === 0 || challenge.length > 256) {
                return res.status(400).json({
                    success: false,
                    error: 'Missing or invalid verification challenge.'
                });
            }
            return res.status(200).json({ challenge });
        }

        const result = await supplierService.handleWebhookEvent(req.body, { eventIdHeader, eventHeader });
        if (result.conflict) {
            return res.status(409).json({
                success: false,
                conflict: true,
                updated: false,
                error: result.reason || 'Conflicting webhook order mapping.'
            });
        }

        if (result.updated && result.order) {
            broadcastOrderUpdate(result.order);
        }

        return res.json({
            success: true,
            duplicate: Boolean(result.duplicate),
            updated: Boolean(result.updated),
            reason: result.reason || null
        });
    } catch (err) {
        console.error('Matrix webhook error:', err);
        return res.status(500).json({ success: false, error: 'Webhook processing failed.' });
    }
});

module.exports = router;
