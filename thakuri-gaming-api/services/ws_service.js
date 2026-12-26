const { WebSocketServer, WebSocket } = require('ws');
const { URL } = require('node:url');
const { verifyToken } = require('./auth_service');
const { Order } = require('../database/db');
const { stripInternalOrderFields } = require('../utils/orderSanitizer');

const adminClients = new Set();
const userClients = new Map(); // userId (number) -> Set<WebSocket>

function addClient(ws) {
    if (ws.user.role === 'admin') {
        adminClients.add(ws);
    } else if (ws.user.id != null) {
        const key = Number(ws.user.id);
        if (!userClients.has(key)) {
            userClients.set(key, new Set());
        }
        userClients.get(key).add(ws);
    }
}

function removeClient(ws) {
    adminClients.delete(ws);
    if (ws.user && ws.user.id != null) {
        const key = Number(ws.user.id);
        const set = userClients.get(key);
        if (set) {
            set.delete(ws);
            if (set.size === 0) {
                userClients.delete(key);
            }
        }
    }
}

function sendJson(ws, payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
    }
}

function broadcastOrderMessage(orderId, userId, message, adminNotes) {
    const payload = {
        type: 'order_message',
        orderId,
        message,
        ...(adminNotes !== undefined ? { admin_notes: adminNotes } : {})
    };

    for (const client of adminClients) {
        sendJson(client, payload);
    }

    if (userId != null) {
        const targets = userClients.get(Number(userId));
        if (targets) {
            for (const client of targets) {
                sendJson(client, payload);
            }
        }
    }
}

function broadcastOrderUpdate(order) {
    if (!order || !order.id) return;
    const adminPayload = {
        type: 'order_updated',
        order
    };

    for (const client of adminClients) {
        sendJson(client, adminPayload);
    }

    if (order.user_id != null) {
        const targets = userClients.get(Number(order.user_id));
        if (targets) {
            const customerPayload = {
                type: 'order_updated',
                order: stripInternalOrderFields(order)
            };
            for (const client of targets) {
                sendJson(client, customerPayload);
            }
        }
    }
}

async function saveAndBroadcastOrderMessage({ orderId, text, user }) {
    const cleanOrderId = typeof orderId === 'string' ? orderId.trim() : '';
    const cleanText = typeof text === 'string' ? text.trim() : '';

    if (!cleanOrderId || !cleanText) {
        return { ok: false, status: 400, error: 'Order ID and message text are required.' };
    }
    if (cleanText.length > 1000) {
        return { ok: false, status: 400, error: 'Message is too long (max 1000 characters).' };
    }

    const order = await Order.findOne({ id: cleanOrderId });
    if (!order) {
        return { ok: false, status: 404, error: 'Order not found.' };
    }

    const isAdmin = user?.role === 'admin';
    if (!isAdmin && Number(order.user_id) !== Number(user?.id)) {
        return { ok: false, status: 403, error: 'Access denied for this order.' };
    }

    const sender = isAdmin ? 'admin' : 'customer';
    const senderName = isAdmin
        ? (user.name || 'Admin')
        : (user.name || order.user_name || 'Customer');

    const newMessage = {
        sender,
        sender_name: senderName,
        text: cleanText,
        created_at: new Date()
    };

    const updateSet = { updated_at: new Date() };
    if (isAdmin) {
        updateSet.admin_notes = cleanText;
    }

    const updated = await Order.findOneAndUpdate(
        { id: cleanOrderId },
        {
            $push: { messages: newMessage },
            $set: updateSet
        },
        { returnDocument: 'after' }
    ).lean();

    const savedMessage = updated.messages[updated.messages.length - 1] || newMessage;
    broadcastOrderMessage(cleanOrderId, order.user_id, savedMessage, updated.admin_notes);

    return { ok: true, message: savedMessage, order: updated };
}

async function handleOrderMessage(ws, data) {
    const result = await saveAndBroadcastOrderMessage({
        orderId: data.orderId,
        text: data.text,
        user: ws.user
    });
    if (!result.ok) {
        sendJson(ws, { type: 'error', error: result.error });
    }
}

function initWebSocket(server) {
    const wss = new WebSocketServer({ server, path: '/ws' });

    wss.on('connection', (ws, req) => {
        let token = '';
        try {
            const parsed = new URL(req.url, 'http://localhost');
            token = parsed.searchParams.get('token') || '';
        } catch {
            token = '';
        }

        const decoded = verifyToken(token);
        if (!decoded) {
            ws.close(4001, 'Authentication required');
            return;
        }

        ws.user = decoded;
        ws.isAlive = true;
        addClient(ws);

        sendJson(ws, {
            type: 'connected',
            role: decoded.role || 'user',
            userId: decoded.id ?? null
        });

        ws.on('pong', () => {
            ws.isAlive = true;
        });

        ws.on('message', async (raw) => {
            try {
                const data = JSON.parse(raw.toString());
                if (data.type === 'order_message') {
                    await handleOrderMessage(ws, data);
                } else if (data.type === 'ping') {
                    sendJson(ws, { type: 'pong' });
                }
            } catch (err) {
                console.error('WebSocket message error:', err);
                sendJson(ws, { type: 'error', error: 'Invalid message format.' });
            }
        });

        ws.on('close', () => {
            removeClient(ws);
        });

        ws.on('error', () => {
            removeClient(ws);
        });
    });

    const heartbeat = setInterval(() => {
        for (const ws of wss.clients) {
            if (!ws.isAlive) {
                removeClient(ws);
                ws.terminate();
                continue;
            }
            ws.isAlive = false;
            ws.ping();
        }
    }, 30000);

    wss.on('close', () => {
        clearInterval(heartbeat);
    });

    return wss;
}

module.exports = { initWebSocket, broadcastOrderMessage, broadcastOrderUpdate, saveAndBroadcastOrderMessage };
