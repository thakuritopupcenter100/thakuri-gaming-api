const https = require('node:https');
const http = require('node:http');
const { SupplierSettings, Order } = require('../database/db');

class SupplierService {
    async getSettings() {
        let settings = await SupplierSettings.findOne({ id: 1 }).lean();
        if (!settings) {
            settings = await SupplierSettings.create({
                id: 1,
                provider_name: 'SmileOne International',
                balance: 38500.00,
                currency: 'NPR',
                mock_mode: 1
            });
        }
        return settings;
    }

    async updateSettings({ provider_name, api_key, merchant_id, secret_key, base_url, auto_dispatch, mock_mode, balance }) {
        const updateData = {};
        if (provider_name !== undefined) updateData.provider_name = provider_name;
        if (api_key !== undefined) updateData.api_key = api_key;
        if (merchant_id !== undefined) updateData.merchant_id = merchant_id;
        if (secret_key !== undefined) updateData.secret_key = secret_key;
        if (base_url !== undefined) updateData.base_url = base_url;
        if (auto_dispatch !== undefined) updateData.auto_dispatch = auto_dispatch;
        if (mock_mode !== undefined) updateData.mock_mode = mock_mode;
        if (balance !== undefined) updateData.balance = balance;

        const updated = await SupplierSettings.findOneAndUpdate(
            { id: 1 },
            { $set: updateData },
            { returnDocument: 'after', upsert: true }
        ).lean();

        return updated;
    }

    /**
     * Check current supplier API balance
     */
    async checkBalance() {
        const settings = await this.getSettings();

        if (settings.mock_mode === 1) {
            return {
                success: true,
                provider: settings.provider_name,
                mode: 'Simulator / Mock Mode',
                balance: settings.balance,
                currency: settings.currency,
                message: `Supplier API connected (${settings.provider_name}). Balance is healthy.`
            };
        }

        // Production HTTP request to supplier
        try {
            const url = new URL(`${settings.base_url}/profile/balance`);
            const response = await this._makeRequest(url, {
                method: 'GET',
                headers: {
                    'Authorization': `Bearer ${settings.api_key}`,
                    'X-Merchant-Id': settings.merchant_id || '',
                    'Content-Type': 'application/json'
                }
            });
            return response;
        } catch (err) {
            return {
                success: false,
                error: err.message,
                provider: settings.provider_name
            };
        }
    }

    /**
     * Dispatch top-up order to Gaming Supplier API
     */
    async dispatchOrder(order) {
        if (!order || order.payment_verified !== 'verified') {
            return {
                success: false,
                message: 'Payment must be verified before supplier dispatch.'
            };
        }

        const settings = await this.getSettings();

        // 1. Simulator / Sandbox Mode
        if (settings.mock_mode === 1) {
            const mockSupplierOrderId = `SUP-${Math.floor(100000 + Math.random() * 900000)}`;

            // Deduct mock balance
            const newBalance = Math.max(0, settings.balance - order.price);
            await SupplierSettings.updateOne({ id: 1 }, { $set: { balance: newBalance } });

            // Update order with supplier details
            await Order.updateOne(
                { id: order.id },
                {
                    $set: {
                        supplier_order_id: mockSupplierOrderId,
                        supplier_status: 'SUCCESS',
                        supplier_response: JSON.stringify({
                            provider: settings.provider_name,
                            status: 'SUCCESS',
                            message: 'Top-Up dispatched instantly via Gaming Supplier API.',
                            supplier_order_id: mockSupplierOrderId,
                            timestamp: new Date().toISOString()
                        }),
                        status: 'completed',
                        updated_at: new Date()
                    }
                }
            );

            return {
                success: true,
                supplier_order_id: mockSupplierOrderId,
                status: 'SUCCESS',
                message: `Order dispatched to ${settings.provider_name} successfully!`
            };
        }

        // 2. Live Supplier API Request
        try {
            const payload = JSON.stringify({
                merchant_id: settings.merchant_id,
                order_id: order.id,
                game: order.game_name,
                player_id: order.player_id,
                server_id: order.server_id || null,
                sku: order.supplier_sku || order.package_name,
                amount: order.price
            });

            const url = new URL(`${settings.base_url}/orders/create`);
            const response = await this._makeRequest(url, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${settings.api_key}`,
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(payload)
                }
            }, payload);

            const supplierOrderId = response.order_id || `LIVE-${Date.now()}`;
            const status = response.status === 'success' ? 'completed' : 'processing';

            await Order.updateOne(
                { id: order.id },
                {
                    $set: {
                        supplier_order_id: supplierOrderId,
                        supplier_status: response.status || 'PENDING',
                        supplier_response: JSON.stringify(response),
                        status: status,
                        updated_at: new Date()
                    }
                }
            );

            return {
                success: true,
                supplier_order_id: supplierOrderId,
                status: response.status,
                raw: response
            };
        } catch (err) {
            await Order.updateOne(
                { id: order.id },
                {
                    $set: {
                        supplier_status: 'ERROR',
                        supplier_response: JSON.stringify({ error: err.message }),
                        updated_at: new Date()
                    }
                }
            );

            return {
                success: false,
                error: err.message
            };
        }
    }

    _makeRequest(url, options, postData = null) {
        return new Promise((resolve, reject) => {
            const client = url.protocol === 'https:' ? https : http;
            const req = client.request(url, options, (res) => {
                let data = '';
                res.on('data', chunk => data += chunk);
                res.on('end', () => {
                    try {
                        const parsed = JSON.parse(data);
                        resolve(parsed);
                    } catch (e) {
                        resolve({ raw: data, statusCode: res.statusCode });
                    }
                });
            });

            req.on('error', (err) => reject(err));
            req.setTimeout(10000, () => {
                req.destroy();
                reject(new Error('Supplier API request timed out (10s)'));
            });

            if (postData) {
                req.write(postData);
            }
            req.end();
        });
    }
}

module.exports = new SupplierService();
