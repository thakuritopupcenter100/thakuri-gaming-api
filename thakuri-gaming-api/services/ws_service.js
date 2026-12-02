const { WebSocketServer, WebSocket } = require('ws');
const { URL } = require('node:url');
const { verifyToken } = require('./auth_service');
const { Order } = require('../database/db');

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
    const payload = {
        type: 'order_updated',
        order
    };

    for (const client of adminClients) {
        sendJson(client, payload);
    }

    if (order.user_id != null) {
        const targets = userClients.get(Number(order.user_id));
        if (targets) {
            for (const client of targets) {
                sendJson(client, payload);
            }
        }
    }
}

async function handleOrderMessage(ws, data) {
    const orderId = typeof data.orderId === 'string' ? data.orderId.trim() : '';
    const text = typeof data.text === 'string' ? data.text.trim() : '';

    if (!orderId || !text) {
        sendJson(ws, { type: 'error', error: 'Order ID and message text are required.' });
        return;
    }
    if (text.length > 1000) {
        sendJson(ws, { type: 'error', error: 'Message is too long (max 1000 characters).' });
        return;
    }

    const order = await Order.findOne({ id: orderId });
    if (!order) {
        sendJson(ws, { type: 'error', error: 'Order not found.' });
        return;
    }

    const isAdmin = ws.user.role === 'admin';
    if (!isAdmin && Number(order.user_id) !== Number(ws.user.id)) {
        sendJson(ws, { type: 'error', error: 'Access denied for this order.' });
        return;
    }

    const sender = isAdmin ? 'admin' : 'customer';
    const senderName = isAdmin
        ? (ws.user.name || 'Admin')
        : (ws.user.name || order.user_name || 'Customer');

    const newMessage = {
        sender,
        sender_name: senderName,
        text,
        created_at: new Date()
    };

    const updateSet = { updated_at: new Date() };
    if (isAdmin) {
        updateSet.admin_notes = text;
    }

    const updated = await Order.findOneAndUpdate(
        { id: orderId },
        {
            $push: { messages: newMessage },
            $set: updateSet
        },
        { returnDocument: 'after' }
    ).lean();

    const savedMessage = updated.messages[updated.messages.length - 1] || newMessage;
    broadcastOrderMessage(orderId, order.user_id, savedMessage, updated.admin_notes);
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

module.exports = { initWebSocket, broadcastOrderMessage, broadcastOrderUpdate };
