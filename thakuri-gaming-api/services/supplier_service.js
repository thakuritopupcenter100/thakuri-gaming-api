const https = require('node:https');
const http = require('node:http');
const crypto = require('node:crypto');
const { SupplierSettings, Order, Package, WebhookEvent, DistributedLock } = require('../database/db');
const { decryptSecret } = require('../utils/fieldCrypto');

const DEFAULT_MATRIX_BASE_URL = 'https://matrixgamingstore.com/api/v1/reseller';
const READ_ONLY_MATRIX_ENDPOINTS = new Set(['/profile', '/wallet', '/products']);
const ALLOWED_MATRIX_ORIGIN = 'https://matrixgamingstore.com';
const ALLOWED_MATRIX_BASE_PATH = '/api/v1/reseller';
const LOCKED_DISPATCH_STATUSES = ['DISPATCHING', 'TIMEOUT_UNKNOWN', 'RECEIVED', 'PROCESSING', 'SUCCESS'];
const MATRIX_HOLD_BLOCKED_STATUSES = ['DISPATCHING', 'TIMEOUT_UNKNOWN', 'RECEIVED', 'PROCESSING', 'PENDING', 'SUCCESS'];
const TERMINAL_ORDER_STATUSES = ['completed', 'cancelled', 'failed'];
const TERMINAL_SUPPLIER_STATUSES = ['SUCCESS', 'REJECTED', 'FAILED', 'CANCELLED'];

function canHoldOrder(order) {
    if (!order) {
        return { allowed: false, reason: 'Order not found.' };
    }
    if (order.status === 'on_hold') {
        return { allowed: false, reason: 'Order is already On Hold.' };
    }
    if (TERMINAL_ORDER_STATUSES.includes(order.status)) {
        return { allowed: false, reason: `Cannot put a ${order.status} order on hold.` };
    }
    if (order.supplier_order_id && String(order.supplier_order_id).trim() !== '') {
        return { allowed: false, reason: 'Order has already been sent to Matrix (supplier_order_id exists).' };
    }
    const supStatus = String(order.supplier_status || '').trim().toUpperCase();
    if (supStatus && MATRIX_HOLD_BLOCKED_STATUSES.includes(supStatus)) {
        return { allowed: false, reason: `Cannot hold order with supplier status "${supStatus}" (already sent or uncertain in Matrix).` };
    }
    if (order.supplier_idempotency_key && !supStatus) {
        return { allowed: false, reason: 'Cannot hold order with an active supplier idempotency key and unknown dispatch state.' };
    }
    return { allowed: true };
}

function isTerminalOrderState(order) {
    return Boolean(
        order &&
        (TERMINAL_ORDER_STATUSES.includes(order.status) ||
         TERMINAL_SUPPLIER_STATUSES.includes(order.supplier_status))
    );
}

function normalizeBaseUrl(rawUrl) {
    const cleaned = (rawUrl || DEFAULT_MATRIX_BASE_URL).trim().replace(/\/+$/, '');
    return cleaned || DEFAULT_MATRIX_BASE_URL;
}

function validateReadOnlyMatrixUrl(rawBaseUrl, endpoint) {
    if (typeof endpoint !== 'string') {
        throw new Error('Unauthorized read-only Matrix endpoint.');
    }

    let expectedPath = '';
    let expectedSearch = '';
    const paginatedProductsMatch = endpoint.match(/^\/products\?page=([1-9]\d*)$/);
    if (READ_ONLY_MATRIX_ENDPOINTS.has(endpoint)) {
        expectedPath = endpoint;
    } else if (paginatedProductsMatch) {
        expectedPath = '/products';
        expectedSearch = `?page=${paginatedProductsMatch[1]}`;
    } else {
        throw new Error('Unauthorized read-only Matrix endpoint.');
    }

    let base;
    try {
        base = new URL(normalizeBaseUrl(rawBaseUrl));
    } catch {
        throw new Error('Invalid MATRIX_BASE_URL format.');
    }

    if (base.protocol !== 'https:' || base.origin !== ALLOWED_MATRIX_ORIGIN) {
        throw new Error('Untrusted MATRIX_BASE_URL host or protocol.');
    }

    const basePath = base.pathname.replace(/\/+$/, '');
    if (basePath !== ALLOWED_MATRIX_BASE_PATH) {
        throw new Error('Unexpected MATRIX_BASE_URL path.');
    }

    const target = new URL(`${base.origin}${basePath}${expectedPath}${expectedSearch}`);
    if (
        target.origin !== ALLOWED_MATRIX_ORIGIN ||
        target.pathname !== `${basePath}${expectedPath}` ||
        target.search !== expectedSearch ||
        target.hash
    ) {
        throw new Error('Constructed Matrix URL failed safety validation.');
    }

    return target;
}

function mapMatrixStatus(rawStatus) {
    const normalized = String(rawStatus || '').trim().toUpperCase();
    if (normalized === 'COMPLETED' || normalized === 'SUCCESS' || normalized === 'APPROVED' || normalized === 'ORDER.COMPLETED') {
        return { supplierStatus: 'SUCCESS', orderStatus: 'completed' };
    }
    if (normalized === 'ORDER.REJECTED' || normalized === 'REJECTED') {
        return { supplierStatus: 'REJECTED', orderStatus: 'failed' };
    }
    if (normalized === 'ORDER.FAILED' || normalized === 'FAILED' || normalized === 'CANCELLED') {
        return { supplierStatus: normalized === 'ORDER.FAILED' ? 'FAILED' : normalized, orderStatus: 'failed' };
    }
    if (normalized === 'ORDER.PROCESSING' || normalized === 'PROCESSING' || normalized === 'RECEIVED' || normalized === 'PENDING') {
        return { supplierStatus: normalized === 'ORDER.PROCESSING' ? 'PROCESSING' : normalized, orderStatus: 'processing' };
    }
    return { supplierStatus: normalized || 'UNKNOWN', orderStatus: null };
}

function isTestModeResponse(data, cfg, rootPayload = null) {
    return Boolean(
        (cfg && cfg.isTestKey) ||
        data?.test === true ||
        rootPayload?.test === true ||
        String(data?.mode || rootPayload?.mode || '').trim().toLowerCase() === 'test'
    );
}

function extractMatrixErrorMessage(rawPayload, fallback = '') {
    const data = rawPayload?.data && typeof rawPayload.data === 'object' ? rawPayload.data : null;
    const candidates = [
        data?.reason,
        data?.message,
        data?.error,
        rawPayload?.reason,
        rawPayload?.message,
        rawPayload?.error
    ];
    for (const val of candidates) {
        if (typeof val === 'string' && val.trim().length > 0) {
            return val.trim();
        }
    }
    return fallback;
}

function isPubgOrder(order) {
    return Number(order?.game_id) === 6 || /pubg/i.test(String(order?.game_name || ''));
}

function isInvalidUidError(errMsg, rawPayload = null) {
    const data = rawPayload?.data && typeof rawPayload.data === 'object' ? rawPayload.data : null;
    const codeText = String(data?.code || data?.error_code || rawPayload?.code || rawPayload?.error_code || '').trim();
    const combined = `${errMsg || ''} ${codeText}`.trim();
    if (!combined) return false;
    if (/timeout|timed out|insufficient|balance|rate limit|too many|maintenance|unavailable|network|econn|502|503|504/i.test(combined)) {
        return false;
    }
    return /invalid.*(uid|player|user|account|id)|(uid|player|account).*(invalid|not\s*found|incorrect|wrong)|wrong.*(uid|player\s*id)|invalid_player|invalid_uid/i.test(combined);
}

function resolveFailureOrderStatus(order, errMsg, rawPayload = null) {
    if (isPubgOrder(order) && isInvalidUidError(errMsg, rawPayload)) {
        return 'cancelled';
    }
    return 'failed';
}

function isVercelPreviewEnv() {
    return String(process.env.VERCEL_ENV || '').trim().toLowerCase() === 'preview';
}

class SupplierService {
    /**
     * Read Matrix Gaming Store Reseller API configuration from backend environment variables.
     * Never exposes API key or webhook secret to the frontend.
     */
    getMatrixConfig() {
        const testApiKey = (process.env.MATRIX_TEST_API_KEY || '').trim();
        const liveApiKey = (process.env.MATRIX_LIVE_API_KEY || '').trim();
        const legacyApiKey = (process.env.MATRIX_API_KEY || '').trim();
        const requestedMode = String(process.env.MATRIX_MODE || 'test').trim().toLowerCase();
        const allowLiveOrders = String(process.env.MATRIX_ALLOW_LIVE || 'false').trim().toLowerCase() === 'true';
        const isVercelPreview = isVercelPreviewEnv();

        // Strict separation: default to TEST key unless live mode is explicitly requested AND allowed (never in Vercel Preview)
        const useLive = !isVercelPreview && requestedMode === 'live' && allowLiveOrders;
        let apiKey = '';
        if (useLive) {
            apiKey = liveApiKey || (legacyApiKey && !legacyApiKey.startsWith('matrix_rsl_test_') ? legacyApiKey : '');
        } else {
            apiKey = testApiKey || (legacyApiKey.startsWith('matrix_rsl_test_') ? legacyApiKey : '');
        }

        const webhookSecret = (process.env.MATRIX_WEBHOOK_SECRET || process.env.MATRIX_API_SECRET || '').trim();
        const baseUrl = normalizeBaseUrl(process.env.MATRIX_BASE_URL);
        const isTestKey = apiKey.startsWith('matrix_rsl_test_');
        const isLiveKey = Boolean(apiKey) && !isTestKey;
        const autoDispatchEnv = String(process.env.MATRIX_AUTO_DISPATCH || 'false').trim().toLowerCase() === 'true';

        return {
            configured: Boolean(apiKey),
            apiKey,
            hasTestKey: Boolean(testApiKey || legacyApiKey.startsWith('matrix_rsl_test_')),
            hasLiveKey: Boolean(liveApiKey || (legacyApiKey && !legacyApiKey.startsWith('matrix_rsl_test_'))),
            webhookSecret,
            baseUrl,
            mode: isTestKey ? 'test' : (isLiveKey ? 'live' : 'unconfigured'),
            isTestKey,
            isLiveKey,
            isVercelPreview,
            allowLiveOrders: !isVercelPreview && allowLiveOrders,
            autoDispatch: autoDispatchEnv
        };
    }

    /**
     * Safe public summary of Matrix config (no secrets).
     */
    getPublicMatrixStatus() {
        const cfg = this.getMatrixConfig();
        const roLiveCfg = this.getReadOnlyLiveConfig();
        return {
            provider: 'Matrix Gaming Store',
            configured: cfg.configured,
            mode: cfg.mode,
            read_only_live_connected: roLiveCfg.configured,
            read_only_live_status: cfg.isVercelPreview
                ? 'BLOCKED (VERCEL_ENV=preview)'
                : (roLiveCfg.configured ? 'CONNECTED' : 'NOT CONFIGURED'),
            live_orders_status: cfg.isVercelPreview
                ? 'BLOCKED (VERCEL_ENV=preview)'
                : (cfg.allowLiveOrders ? 'ENABLED' : 'BLOCKED (MATRIX_ALLOW_LIVE=false)'),
            auto_dispatch_status: cfg.autoDispatch ? 'ON' : 'OFF',
            webhook_status: cfg.webhookSecret ? 'CONFIGURED' : 'NOT CONFIGURED',
            has_test_key: cfg.hasTestKey,
            has_live_key: cfg.hasLiveKey,
            base_url: cfg.baseUrl,
            webhook_configured: Boolean(cfg.webhookSecret),
            auto_dispatch: cfg.autoDispatch,
            live_orders_allowed: cfg.allowLiveOrders
        };
    }

    /**
     * Auto-dispatch is strictly disabled unless MATRIX_AUTO_DISPATCH=true in backend env.
     */
    async isAutoDispatchEnabled() {
        const cfg = this.getMatrixConfig();
        if (!cfg.autoDispatch) return false;
        const settings = await this.getSettings();
        return Boolean(settings && Number(settings.auto_dispatch) === 1);
    }

    /**
     * Run auto-dispatch after payment verification and persist/log any failure reason.
     */
    async runAutoDispatchAfterVerification(order, contextLabel = 'Post-verification') {
        if (!order || order.order_type === 'customer_support' || order.supplier_order_id || order.status === 'on_hold') {
            return null;
        }
        try {
            if (!(await this.isAutoDispatchEnabled())) {
                return null;
            }
            const result = await this.dispatchOrder(order);
            if (result && !result.success) {
                const failReason = result.message || 'Auto-dispatch failed.';
                console.error(`${contextLabel} auto dispatch failed for Order #${order.id}:`, failReason);
                await Order.updateOne(
                    {
                        id: order.id,
                        $or: [{ supplier_order_id: null }, { supplier_order_id: '' }, { supplier_order_id: { $exists: false } }]
                    },
                    {
                        $set: {
                            supplier_failure_reason: failReason,
                            supplier_last_checked_at: new Date(),
                            updated_at: new Date()
                        }
                    }
                ).catch(() => {});
            }
            return result;
        } catch (dispatchErr) {
            const failReason = dispatchErr.message || 'Auto-dispatch error.';
            console.error(`${contextLabel} auto dispatch error for Order #${order.id}:`, dispatchErr);
            await Order.updateOne(
                {
                    id: order.id,
                    $or: [{ supplier_order_id: null }, { supplier_order_id: '' }, { supplier_order_id: { $exists: false } }]
                },
                {
                    $set: {
                        supplier_failure_reason: failReason,
                        supplier_last_checked_at: new Date(),
                        updated_at: new Date()
                    }
                }
            ).catch(() => {});
            return { success: false, code: 'AUTO_DISPATCH_ERROR', message: failReason };
        }
    }

    async getSettings() {
        let settings = await SupplierSettings.findOne({ id: 1 }).lean();
        if (!settings) {
            settings = await SupplierSettings.create({
                id: 1,
                provider_name: 'Matrix Gaming Store',
                base_url: DEFAULT_MATRIX_BASE_URL,
                auto_dispatch: 0,
                balance: 0,
                currency: 'NPR',
                mock_mode: 1
            });
        }
        return settings;
    }

    async updateSettings({ provider_name, auto_dispatch, mock_mode, balance }) {
        const updateData = {};
        if (provider_name !== undefined) updateData.provider_name = provider_name;
        if (auto_dispatch !== undefined) {
            const cfg = this.getMatrixConfig();
            updateData.auto_dispatch = cfg.autoDispatch ? Number(auto_dispatch) : 0;
        }
        if (mock_mode !== undefined) updateData.mock_mode = Number(mock_mode);
        if (balance !== undefined) updateData.balance = Number(balance);

        const updated = await SupplierSettings.findOneAndUpdate(
            { id: 1 },
            { $set: updateData },
            { returnDocument: 'after', upsert: true }
        ).lean();

        return updated;
    }

    /**
     * Read-only Live API configuration (strictly MATRIX_LIVE_API_KEY only).
     * Never falls back to legacy MATRIX_API_KEY and only activates when MATRIX_MODE === 'live'.
     */
    getReadOnlyLiveConfig() {
        const requestedMode = String(process.env.MATRIX_MODE || 'test').trim().toLowerCase();
        const liveApiKey = (process.env.MATRIX_LIVE_API_KEY || '').trim();
        const isTestKey = liveApiKey.startsWith('matrix_rsl_test_');
        const isVercelPreview = isVercelPreviewEnv();
        const configured = !isVercelPreview && requestedMode === 'live' && Boolean(liveApiKey) && !isTestKey;

        return {
            configured,
            apiKey: configured ? liveApiKey : '',
            baseUrl: normalizeBaseUrl(process.env.MATRIX_BASE_URL),
            mode: configured ? 'live' : 'unconfigured',
            readOnly: true,
            blockedReason: isVercelPreview ? 'VERCEL_ENV=preview' : null
        };
    }

    async _matrixReadOnlyGet(endpoint) {
        if (isVercelPreviewEnv()) {
            throw new Error('Read-only live client is blocked in Vercel Preview environment.');
        }

        const requestedMode = String(process.env.MATRIX_MODE || 'test').trim().toLowerCase();
        if (requestedMode !== 'live') {
            throw new Error('Read-only live client is only enabled when MATRIX_MODE=live.');
        }

        const cfg = this.getReadOnlyLiveConfig();
        if (!cfg.configured) {
            throw new Error('MATRIX_LIVE_API_KEY is missing or invalid for read-only live mode.');
        }

        const url = validateReadOnlyMatrixUrl(cfg.baseUrl, endpoint);
        return this._makeRequest(url, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${cfg.apiKey}`,
                'Accept': 'application/json'
            }
        }, null);
    }

    async _readOnlyGet(endpoint) {
        const requestedMode = String(process.env.MATRIX_MODE || 'test').trim().toLowerCase();
        if (requestedMode === 'live') {
            if (isVercelPreviewEnv()) {
                return {
                    configured: false,
                    mode: 'unconfigured',
                    code: 'PREVIEW_LIVE_BLOCKED',
                    error: 'Read-only live Matrix API access is blocked in Vercel Preview environment.'
                };
            }
            const roCfg = this.getReadOnlyLiveConfig();
            if (!roCfg.configured) {
                return { configured: false, mode: 'unconfigured', error: 'MATRIX_LIVE_API_KEY is missing or invalid for read-only live mode.' };
            }
            const res = await this._matrixReadOnlyGet(endpoint);
            return { configured: true, mode: 'live', res };
        }

        const cfg = this.getMatrixConfig();
        if (!cfg.configured) {
            return { configured: false, mode: 'unconfigured', error: 'MATRIX_TEST_API_KEY is not configured in backend environment variables.' };
        }
        const res = await this._matrixRequest('GET', endpoint);
        return { configured: true, mode: cfg.mode, res };
    }

    /**
     * GET /profile — Check Matrix Reseller account profile
     */
    async getProfile() {
        try {
            const result = await this._readOnlyGet('/profile');
            if (!result.configured) {
                return {
                    success: false,
                    provider: 'Matrix Gaming Store',
                    mode: 'unconfigured',
                    error: result.error
                };
            }
            const { res, mode } = result;
            if (!res.ok) {
                return {
                    success: false,
                    provider: 'Matrix Gaming Store',
                    mode,
                    statusCode: res.statusCode,
                    error: res.data?.message || res.data?.error || `HTTP ${res.statusCode}`
                };
            }
            return {
                success: true,
                provider: 'Matrix Gaming Store',
                mode,
                profile: res.data?.data || res.data
            };
        } catch (err) {
            return {
                success: false,
                provider: 'Matrix Gaming Store',
                mode: String(process.env.MATRIX_MODE || 'test').trim().toLowerCase(),
                error: err.message
            };
        }
    }

    /**
     * GET /wallet — Check Matrix Reseller NPR wallet balance
     */
    async checkBalance() {
        try {
            const result = await this._readOnlyGet('/wallet');
            if (!result.configured) {
                return {
                    success: false,
                    provider: 'Matrix Gaming Store',
                    mode: 'unconfigured',
                    error: result.error
                };
            }
            const { res, mode } = result;
            if (!res.ok) {
                return {
                    success: false,
                    provider: 'Matrix Gaming Store',
                    mode,
                    statusCode: res.statusCode,
                    error: res.data?.message || res.data?.error || `HTTP ${res.statusCode}`
                };
            }

            const payload = res.data?.data || res.data || {};
            const hasPaisa = payload.available_paisa !== undefined && payload.available_paisa !== null;
            const balance = hasPaisa
                ? Number(payload.available_paisa) / 100
                : Number(payload.balance ?? payload.wallet_balance ?? 0);
            const reservedBalance = payload.reserved_paisa !== undefined && payload.reserved_paisa !== null
                ? Number(payload.reserved_paisa) / 100
                : 0;
            const currency = payload.currency || 'NPR';

            if (Number.isFinite(balance)) {
                await SupplierSettings.updateOne(
                    { id: 1 },
                    { $set: { provider_name: 'Matrix Gaming Store', balance, currency } },
                    { upsert: true }
                ).catch(() => {});
            }

            return {
                success: true,
                provider: 'Matrix Gaming Store',
                mode,
                balance,
                reserved_balance: reservedBalance,
                currency,
                raw: payload
            };
        } catch (err) {
            return {
                success: false,
                provider: 'Matrix Gaming Store',
                mode: String(process.env.MATRIX_MODE || 'test').trim().toLowerCase(),
                error: err.message
            };
        }
    }

    /**
     * GET /products — Fetch Matrix catalog with variant_id and player_fields
     */
    async listProducts() {
        try {
            const result = await this._readOnlyGet('/products');
            if (!result.configured) {
                return {
                    success: false,
                    mode: 'unconfigured',
                    error: result.error
                };
            }
            const { res, mode } = result;
            if (!res.ok) {
                return {
                    success: false,
                    mode,
                    statusCode: res.statusCode,
                    error: res.data?.message || res.data?.error || `HTTP ${res.statusCode}`
                };
            }

            const firstPageProducts = Array.isArray(res.data)
                ? res.data
                : (Array.isArray(res.data?.products) ? res.data.products : (Array.isArray(res.data?.data) ? res.data.data : []));

            const rawList = [...firstPageProducts];
            const lastPage = Number(res.data?.last_page || 1);
            if (lastPage > 1 && lastPage <= 20) {
                for (let page = 2; page <= lastPage; page++) {
                    const pageRes = await this._readOnlyGet(`/products?page=${page}`);
                    if (pageRes.configured && pageRes.res?.ok) {
                        const pageItems = Array.isArray(pageRes.res.data?.data)
                            ? pageRes.res.data.data
                            : (Array.isArray(pageRes.res.data?.products) ? pageRes.res.data.products : []);
                        rawList.push(...pageItems);
                    }
                }
            }

            return {
                success: true,
                mode,
                products: rawList
            };
        } catch (err) {
            return {
                success: false,
                mode: String(process.env.MATRIX_MODE || 'test').trim().toLowerCase(),
                error: err.message
            };
        }
    }

    /**
     * Build Matrix POST /orders payload strictly from mapped variant_id and player_fields
     */
    _buildOrderPayload(order, pkg) {
        const variantId = (pkg?.matrix_variant_id || pkg?.supplier_sku || '').trim();
        const rawFields = Array.isArray(pkg?.matrix_player_fields) && pkg.matrix_player_fields.length > 0
            ? pkg.matrix_player_fields
            : null;
        const playerFields = rawFields
            ? rawFields.map(f => (typeof f === 'string' ? f : (f && f.name ? String(f.name) : ''))).filter(Boolean)
            : null;

        const clientOrderId = order?.supplier_idempotency_key || `thakuri-${order?.id || Date.now()}`;
        const playerData = {};

        const decryptedPassword = order?.account_password ? decryptSecret(order.account_password) : '';
        const secondFieldValue = (order?.server_id && String(order.server_id).trim())
            || (decryptedPassword && String(decryptedPassword).trim())
            || '';

        if (playerFields) {
            if (playerFields[0]) {
                playerData[playerFields[0]] = String(order.player_id || '').trim();
            }
            if (playerFields[1] && secondFieldValue) {
                playerData[playerFields[1]] = secondFieldValue;
            }
        } else {
            playerData.player_id = String(order.player_id || '').trim();
            if (secondFieldValue) {
                playerData.server_id = secondFieldValue;
            }
        }

        return {
            client_order_id: clientOrderId,
            variant_id: Number.isFinite(Number(variantId)) && /^\d+$/.test(variantId) ? Number(variantId) : variantId,
            quantity: Number(order?.quantity) > 0 ? Number(order.quantity) : 1,
            player_data: playerData
        };
    }

    /**
     * Resolve Matrix supplier unit cost (NPR) for a variant_id via GET /products.
     */
    async _getVariantCost(variantId) {
        const target = String(variantId || '').trim();
        const catalog = await this.listProducts();
        if (!catalog.success || !Array.isArray(catalog.products)) {
            return { ok: false, found: false, unitCost: null, error: catalog.error || 'Failed to fetch supplier catalog.' };
        }

        for (const item of catalog.products) {
            if (String(item?.id ?? item?.variant_id ?? '').trim() === target) {
                const unitCost = item.price_paisa !== undefined && item.price_paisa !== null
                    ? Number(item.price_paisa) / 100
                    : (item.price !== undefined && item.price !== null ? Number(item.price) : null);
                if (Number.isFinite(unitCost)) {
                    return { ok: true, found: true, unitCost };
                }
            }
            if (Array.isArray(item?.variants)) {
                for (const v of item.variants) {
                    if (String(v?.variant_id ?? v?.id ?? '').trim() === target) {
                        const unitCost = v.price_paisa !== undefined && v.price_paisa !== null
                            ? Number(v.price_paisa) / 100
                            : (v.price !== undefined && v.price !== null ? Number(v.price) : null);
                        if (Number.isFinite(unitCost)) {
                            return { ok: true, found: true, unitCost };
                        }
                    }
                }
            }
        }

        return { ok: true, found: false, unitCost: null };
    }

    /**
     * POST /orders — Dispatch verified order to Matrix Reseller API with Idempotency-Key
     */
    async dispatchOrder(order) {
        if (!order || order.payment_verified !== 'verified') {
            return {
                success: false,
                message: 'Payment must be verified before supplier dispatch.'
            };
        }

        if (order.order_type === 'customer_support') {
            return {
                success: false,
                code: 'CUSTOMER_SUPPORT_MANUAL_ONLY',
                message: 'Customer Support Top-Up orders are manual-only and never dispatched to Matrix API.'
            };
        }

        if (order.status === 'on_hold') {
            return {
                success: false,
                code: 'ORDER_ON_HOLD',
                message: 'Order is On Hold and cannot be dispatched to Matrix.'
            };
        }

        const cfg = this.getMatrixConfig();
        if (isVercelPreviewEnv() && (cfg.isLiveKey || String(process.env.MATRIX_MODE || 'test').trim().toLowerCase() === 'live')) {
            return {
                success: false,
                code: 'PREVIEW_LIVE_BLOCKED',
                message: 'Live Matrix API orders are strictly blocked in Vercel Preview environment.'
            };
        }

        if (!cfg.configured) {
            return {
                success: false,
                message: 'MATRIX_API_KEY is not configured in backend environment variables.'
            };
        }

        if (cfg.isLiveKey && !cfg.allowLiveOrders) {
            return {
                success: false,
                message: 'Live Matrix API orders are blocked by safety guard (MATRIX_ALLOW_LIVE is not enabled). Use Test Mode first.'
            };
        }

        if (order.supplier_order_id && order.supplier_status === 'SUCCESS') {
            return {
                success: true,
                supplier_order_id: order.supplier_order_id,
                status: order.supplier_status,
                message: 'Order already completed with supplier.'
            };
        }

        const pkg = await Package.findOne({ id: order.package_id }).lean();
        const variantId = (pkg?.matrix_variant_id || pkg?.supplier_sku || '').trim();
        if (!variantId) {
            return {
                success: false,
                message: `Package "${order.package_name}" is not mapped to a Matrix variant_id yet.`
            };
        }

        // Pre-dispatch wallet balance check (blocks dispatch before POST /orders if insufficient)
        const wallet = await this.checkBalance();
        if (!wallet.success || !Number.isFinite(Number(wallet.balance))) {
            return {
                success: false,
                code: 'BALANCE_CHECK_FAILED',
                message: `Pre-dispatch wallet balance check failed: ${wallet.error || 'Unknown error'}`
            };
        }

        const quantity = Number(order?.quantity) > 0 ? Number(order.quantity) : 1;
        const costInfo = await this._getVariantCost(variantId);
        if (!costInfo.ok) {
            return {
                success: false,
                code: 'COST_CHECK_FAILED',
                message: `Pre-dispatch supplier cost check failed: ${costInfo.error}`
            };
        }

        const requiredAmount = costInfo.found && costInfo.unitCost !== null
            ? costInfo.unitCost * quantity
            : null;
        const availableBalance = Number(wallet.balance);

        if ((requiredAmount !== null && availableBalance < requiredAmount) || (requiredAmount === null && availableBalance <= 0)) {
            return {
                success: false,
                code: 'INSUFFICIENT_BALANCE',
                required_amount: requiredAmount,
                available_balance: availableBalance,
                currency: wallet.currency || 'NPR',
                message: requiredAmount !== null
                    ? `Insufficient Matrix wallet balance: available ${wallet.currency || 'NPR'} ${availableBalance}, required ${wallet.currency || 'NPR'} ${requiredAmount}.`
                    : `Insufficient Matrix wallet balance: available ${wallet.currency || 'NPR'} ${availableBalance}.`
            };
        }

        // Atomic dispatch claim: prevents concurrent/duplicate POST /orders and blocks blind retry on TIMEOUT_UNKNOWN
        const idempotencyKey = order.supplier_idempotency_key || `thakuri-${order.id}`;
        let claimedOrder = null;
        try {
            claimedOrder = await Order.findOneAndUpdate(
                {
                    id: order.id,
                    payment_verified: 'verified',
                    status: { $nin: ['on_hold', ...TERMINAL_ORDER_STATUSES] },
                    $or: [
                        { supplier_order_id: null },
                        { supplier_order_id: '' },
                        { supplier_order_id: { $exists: false } }
                    ],
                    supplier_status: { $nin: LOCKED_DISPATCH_STATUSES }
                },
                {
                    $set: {
                        supplier_provider: 'matrix',
                        supplier_status: 'DISPATCHING',
                        supplier_idempotency_key: idempotencyKey,
                        supplier_failure_reason: null,
                        supplier_last_checked_at: new Date(),
                        updated_at: new Date()
                    }
                },
                { returnDocument: 'after' }
            ).lean();
        } catch (claimErr) {
            if (claimErr && claimErr.code === 11000) {
                return {
                    success: false,
                    code: 'DUPLICATE_IDEMPOTENCY_KEY',
                    message: `Duplicate supplier_idempotency_key blocked (${idempotencyKey}). Order dispatch aborted safely.`
                };
            }
            throw claimErr;
        }

        if (!claimedOrder) {
            const latest = await Order.findOne({ id: order.id }).lean();
            const currentStatus = latest?.supplier_status || null;
            if (!latest) {
                return {
                    success: false,
                    code: 'ORDER_NOT_FOUND',
                    message: `Order ${order.id} not found.`
                };
            }
            if (latest.payment_verified !== 'verified') {
                return {
                    success: false,
                    code: 'PAYMENT_NOT_VERIFIED',
                    message: 'Payment must be verified before supplier dispatch.'
                };
            }
            if (currentStatus === 'TIMEOUT_UNKNOWN') {
                return {
                    success: false,
                    code: 'MANUAL_REVIEW_REQUIRED',
                    status: currentStatus,
                    message: 'Previous dispatch timed out or returned an ambiguous error. Blind retry is blocked; check Matrix order status manually before retrying.'
                };
            }
            if (currentStatus === 'DISPATCHING') {
                return {
                    success: false,
                    code: 'DISPATCH_IN_PROGRESS',
                    status: currentStatus,
                    message: 'Dispatch is already in progress for this order. Duplicate request blocked.'
                };
            }
            return {
                success: false,
                code: 'ALREADY_DISPATCHED',
                supplier_order_id: latest.supplier_order_id || null,
                status: currentStatus,
                message: 'Order has already been dispatched to supplier. Duplicate request blocked.'
            };
        }

        const payload = this._buildOrderPayload(claimedOrder, pkg);

        try {
            const res = await this._matrixRequest('POST', '/orders', payload, {
                'Idempotency-Key': idempotencyKey
            });

            if (!res.ok) {
                const errMsg = extractMatrixErrorMessage(res.data, `Supplier API returned HTTP ${res.statusCode}`);
                // Definite 4xx rejection vs ambiguous 5xx timeout/error
                const isAmbiguous = res.statusCode >= 500;
                const invalidPubgUid = !isAmbiguous && isPubgOrder(order) && isInvalidUidError(errMsg, res.data);
                const nextSupplierStatus = isAmbiguous
                    ? 'TIMEOUT_UNKNOWN'
                    : (invalidPubgUid ? 'REJECTED' : 'ERROR');
                const updateSet = {
                    supplier_provider: 'matrix',
                    supplier_status: nextSupplierStatus,
                    supplier_failure_reason: errMsg,
                    supplier_response: JSON.stringify(res.data || { statusCode: res.statusCode }),
                    supplier_last_checked_at: new Date(),
                    updated_at: new Date()
                };
                if (!isAmbiguous) {
                    updateSet.status = invalidPubgUid ? 'cancelled' : 'failed';
                    updateSet.admin_notes = errMsg;
                }
                await Order.updateOne(
                    { id: order.id },
                    { $set: updateSet }
                );
                return {
                    success: false,
                    code: isAmbiguous ? 'MANUAL_REVIEW_REQUIRED' : (invalidPubgUid ? 'INVALID_UID' : 'SUPPLIER_REJECTED'),
                    status: nextSupplierStatus,
                    order_status: updateSet.status || order.status,
                    message: errMsg,
                    statusCode: res.statusCode
                };
            }

            const data = res.data?.data || res.data || {};
            const supplierOrderId = String(data.order_id || data.id || order.supplier_order_id || '');
            const rawStatus = data.status || 'Received';
            const mapped = mapMatrixStatus(rawStatus);
            const failureReason = mapped.orderStatus === 'failed'
                ? extractMatrixErrorMessage(res.data, 'Order rejected by supplier')
                : null;

            const updateFields = {
                supplier_provider: 'matrix',
                supplier_order_id: supplierOrderId || null,
                supplier_status: mapped.supplierStatus,
                supplier_response: JSON.stringify(res.data),
                supplier_last_checked_at: new Date(),
                supplier_failure_reason: failureReason,
                updated_at: new Date()
            };

            const isSimulated = isTestModeResponse(data, cfg, res.data);
            if (mapped.orderStatus === 'failed') {
                updateFields.status = resolveFailureOrderStatus(order, failureReason, res.data);
                updateFields.admin_notes = failureReason;
            } else if (mapped.orderStatus && !(mapped.orderStatus === 'completed' && isSimulated)) {
                updateFields.status = mapped.orderStatus;
            }

            await Order.updateOne({ id: order.id }, { $set: updateFields });

            return {
                success: mapped.orderStatus !== 'failed',
                mode: cfg.mode,
                test_mode_isolated: isSimulated,
                supplier_order_id: supplierOrderId,
                status: mapped.supplierStatus,
                order_status: updateFields.status || order.status,
                message: mapped.orderStatus === 'failed'
                    ? `Supplier rejected order: ${failureReason}`
                    : `Order submitted to Matrix (${cfg.mode.toUpperCase()} mode). Status: ${mapped.supplierStatus}`,
                raw: res.data
            };
        } catch (err) {
            // Network timeout / drop is ambiguous — lock as TIMEOUT_UNKNOWN to block blind retry
            await Order.updateOne(
                { id: order.id },
                {
                    $set: {
                        supplier_provider: 'matrix',
                        supplier_status: 'TIMEOUT_UNKNOWN',
                        supplier_failure_reason: err.message,
                        supplier_response: JSON.stringify({ error: err.message }),
                        supplier_last_checked_at: new Date(),
                        updated_at: new Date()
                    }
                }
            );
            return {
                success: false,
                code: 'MANUAL_REVIEW_REQUIRED',
                status: 'TIMEOUT_UNKNOWN',
                message: `Supplier request timed out or failed ambiguously (${err.message}). Blind retry is blocked pending manual review.`
            };
        }
    }

    /**
     * GET /orders/{order_id} — Poll Matrix Reseller API for latest order status
     */
    async checkOrderStatus(order) {
        if (!order || !order.supplier_order_id) {
            return {
                success: false,
                message: 'Order has no supplier_order_id to check.'
            };
        }

        const requestedMode = String(process.env.MATRIX_MODE || 'test').trim().toLowerCase();
        const useReadOnlyLive = requestedMode === 'live' && !isVercelPreviewEnv();
        const roCfg = useReadOnlyLive ? this.getReadOnlyLiveConfig() : null;
        const cfg = this.getMatrixConfig();

        if (useReadOnlyLive) {
            if (!roCfg.configured) {
                return {
                    success: false,
                    message: 'MATRIX_LIVE_API_KEY is missing or invalid for read-only live status check.'
                };
            }
        } else if (!cfg.configured) {
            return {
                success: false,
                message: 'MATRIX_API_KEY is not configured in backend environment variables.'
            };
        }

        try {
            if (isTerminalOrderState(order)) {
                return {
                    success: true,
                    updated: false,
                    ignored_stale: true,
                    status: order.supplier_status || String(order.status || '').toUpperCase(),
                    order: order.toObject ? order.toObject() : order,
                    message: `Order ${order.id} is already in terminal state (${order.status}/${order.supplier_status || 'none'}); status check skipped.`
                };
            }

            const res = useReadOnlyLive
                ? await this._makeRequest(
                    new URL(`${roCfg.baseUrl}/orders/${encodeURIComponent(order.supplier_order_id)}`),
                    {
                        method: 'GET',
                        headers: {
                            'Authorization': `Bearer ${roCfg.apiKey}`,
                            'Accept': 'application/json'
                        }
                    },
                    null
                )
                : await this._matrixRequest(
                    'GET',
                    `/orders/${encodeURIComponent(order.supplier_order_id)}`
                );

            if (!res.ok) {
                const errMsg = res.data?.message || res.data?.error || `HTTP ${res.statusCode}`;
                await Order.updateOne(
                    {
                        id: order.id,
                        status: { $nin: TERMINAL_ORDER_STATUSES },
                        supplier_status: { $nin: TERMINAL_SUPPLIER_STATUSES }
                    },
                    {
                        $set: {
                            supplier_last_checked_at: new Date(),
                            supplier_failure_reason: errMsg,
                            updated_at: new Date()
                        }
                    }
                );
                return { success: false, message: errMsg };
            }

            const data = res.data?.data || res.data || {};
            const mapped = mapMatrixStatus(data.status);
            const failureReason = mapped.orderStatus === 'failed'
                ? extractMatrixErrorMessage(res.data, 'Rejected by supplier')
                : null;
            const updateFields = {
                supplier_status: mapped.supplierStatus,
                supplier_response: JSON.stringify(res.data),
                supplier_last_checked_at: new Date(),
                supplier_failure_reason: failureReason,
                updated_at: new Date()
            };

            const isSimulated = isTestModeResponse(data, useReadOnlyLive ? { isTestKey: false } : cfg, res.data);
            // Only update customer order status if payment is verified, and never complete a real order from a test-mode response
            if (mapped.orderStatus === 'failed') {
                updateFields.status = resolveFailureOrderStatus(order, failureReason, res.data);
                updateFields.admin_notes = failureReason;
            } else if (
                mapped.orderStatus &&
                (mapped.orderStatus !== 'completed' || (order.payment_verified === 'verified' && !isSimulated))
            ) {
                updateFields.status = mapped.orderStatus;
            }

            const updated = await Order.findOneAndUpdate(
                {
                    id: order.id,
                    status: { $nin: TERMINAL_ORDER_STATUSES },
                    supplier_status: { $nin: TERMINAL_SUPPLIER_STATUSES }
                },
                { $set: updateFields },
                { returnDocument: 'after' }
            ).lean();

            if (!updated) {
                const latest = await Order.findOne({ id: order.id }).lean();
                return {
                    success: true,
                    updated: false,
                    ignored_stale: true,
                    status: latest?.supplier_status || mapped.supplierStatus,
                    order: latest || null,
                    message: `Ignored stale status (${mapped.supplierStatus}) because Order ${order.id} already reached a terminal state.`
                };
            }

            return {
                success: true,
                updated: true,
                status: mapped.supplierStatus,
                order: updated,
                raw: res.data
            };
        } catch (err) {
            return {
                success: false,
                message: err.message
            };
        }
    }

    /**
     * Verify Matrix Webhook HMAC-SHA256 signature using rawBody, X-Matrix-Timestamp and X-Matrix-Signature.
     * Strictly rejects missing rawBody and invalid/non-numeric or expired (>5 min) timestamps.
     */
    verifyWebhookSignature(rawBody, timestampHeader, signatureHeader) {
        const cfg = this.getMatrixConfig();
        if (!cfg.webhookSecret) {
            return { valid: false, reason: 'Webhook secret is not configured.' };
        }
        if (typeof rawBody !== 'string' || rawBody.length === 0) {
            return { valid: false, reason: 'Missing raw request body for signature verification.' };
        }
        if (!timestampHeader || !signatureHeader) {
            return { valid: false, reason: 'Missing X-Matrix-Timestamp or X-Matrix-Signature header.' };
        }

        const tsString = String(timestampHeader).trim();
        if (!/^\d+$/.test(tsString)) {
            return { valid: false, reason: 'Invalid X-Matrix-Timestamp format.' };
        }
        const tsNum = Number(tsString);
        if (!Number.isSafeInteger(tsNum) || tsNum <= 0) {
            return { valid: false, reason: 'Invalid X-Matrix-Timestamp value.' };
        }
        const tsMs = tsString.length <= 10 ? tsNum * 1000 : tsNum;
        const ageMs = Math.abs(Date.now() - tsMs);
        if (ageMs > 5 * 60 * 1000) {
            return { valid: false, reason: 'Webhook timestamp expired (replay window exceeded).' };
        }

        const providedSig = String(signatureHeader).trim().replace(/^sha256=/i, '').toLowerCase();
        if (!/^[a-f0-9]{64}$/.test(providedSig)) {
            return { valid: false, reason: 'Malformed X-Matrix-Signature format.' };
        }

        const signedPayload = `${tsString}.${rawBody}`;
        const expectedSig = crypto
            .createHmac('sha256', cfg.webhookSecret)
            .update(signedPayload, 'utf8')
            .digest('hex')
            .toLowerCase();

        const valid = crypto.timingSafeEqual(
            Buffer.from(providedSig, 'hex'),
            Buffer.from(expectedSig, 'hex')
        );

        return valid
            ? { valid: true }
            : { valid: false, reason: 'Invalid webhook signature.' };
    }

    /**
     * Parse official Matrix webhook payload fields safely.
     */
    parseWebhookPayload(payload, eventIdHeader = '', eventHeader = '') {
        const data = (payload && typeof payload.data === 'object' && payload.data !== null)
            ? payload.data
            : (payload && typeof payload === 'object' ? payload : {});
        const payloadId = payload?.id !== undefined && payload?.id !== null ? String(payload.id).trim() : '';
        const headerEventId = String(eventIdHeader || '').trim();
        const eventId = headerEventId || payloadId;
        const headerEventType = String(eventHeader || '').trim();
        const type = headerEventType || (payload?.type ? String(payload.type).trim() : (payload?.event ? String(payload.event).trim() : ''));
        const createdAt = payload?.created_at ? String(payload.created_at).trim() : null;
        const supplierOrderId = data.order_id !== undefined && data.order_id !== null
            ? String(data.order_id).trim()
            : (data.id !== undefined && data.id !== null && data.id !== payloadId ? String(data.id).trim() : '');
        const clientOrderId = data.client_order_id !== undefined && data.client_order_id !== null
            ? String(data.client_order_id).trim()
            : '';
        const status = data.status ? String(data.status).trim() : '';

        return {
            eventId,
            payloadId: payloadId || null,
            type: type || null,
            createdAt,
            supplierOrderId,
            clientOrderId,
            status,
            data
        };
    }

    /**
     * Process verified Matrix webhook payload idempotently and update matching Order safely.
     * Supports X-Matrix-Event-Id deduplication and client_order_id + supplier_order_id mapping
     * (including safe TIMEOUT_UNKNOWN recovery and conflict rejection).
     */
    async handleWebhookEvent(payload, options = {}) {
        const parsed = this.parseWebhookPayload(payload, options.eventIdHeader, options.eventHeader);
        const { eventId, payloadId, type, createdAt, supplierOrderId, clientOrderId, status, data } = parsed;

        if (!supplierOrderId && !clientOrderId) {
            return { updated: false, duplicate: false, conflict: false, reason: 'Missing data.order_id and data.client_order_id in webhook payload.' };
        }

        // Duplicate event protection via unique WebhookEvent.event_id
        if (eventId) {
            try {
                await WebhookEvent.create({
                    event_id: eventId,
                    payload_id: payloadId,
                    type,
                    supplier_order_id: supplierOrderId || null,
                    client_order_id: clientOrderId || null,
                    status: status || null,
                    created_at_supplier: createdAt,
                    outcome: 'processing',
                    received_at: new Date()
                });
            } catch (err) {
                if (err && err.code === 11000) {
                    return {
                        updated: false,
                        duplicate: true,
                        conflict: false,
                        event_id: eventId,
                        reason: `Duplicate webhook event ignored (${eventId}).`
                    };
                }
                throw err;
            }
        }

        const markEvent = async (outcome, orderId = null) => {
            if (!eventId) return;
            await WebhookEvent.updateOne(
                { event_id: eventId },
                { $set: { outcome, order_id: orderId } }
            ).catch(() => {});
        };

        // Safe order lookup using BOTH supplier_order_id and client_order_id
        const bySupplierId = supplierOrderId
            ? await Order.findOne({ supplier_order_id: supplierOrderId })
            : null;
        const byClientOrderId = clientOrderId
            ? await Order.findOne({ supplier_idempotency_key: clientOrderId })
            : null;

        if (bySupplierId && byClientOrderId && bySupplierId.id !== byClientOrderId.id) {
            const reason = `Conflicting webhook mapping: order_id ${supplierOrderId} matches ${bySupplierId.id} but client_order_id ${clientOrderId} matches ${byClientOrderId.id}.`;
            await markEvent('conflict', null);
            return { updated: false, duplicate: false, conflict: true, reason };
        }

        const order = bySupplierId || byClientOrderId;
        if (!order) {
            await markEvent('unmatched', null);
            return {
                updated: false,
                duplicate: false,
                conflict: false,
                reason: `No order found for supplier_order_id=${supplierOrderId || 'none'} / client_order_id=${clientOrderId || 'none'}.`
            };
        }

        // Prevent silent overwrite if stored supplier_order_id conflicts with payload
        if (supplierOrderId && order.supplier_order_id && order.supplier_order_id !== supplierOrderId) {
            const reason = `Conflicting supplier_order_id for Order ${order.id}: stored=${order.supplier_order_id}, webhook=${supplierOrderId}.`;
            await markEvent('conflict', order.id);
            return { updated: false, duplicate: false, conflict: true, reason };
        }

        const mapped = mapMatrixStatus(status || type);
        const now = new Date();
        const failureReason = mapped.orderStatus === 'failed'
            ? extractMatrixErrorMessage(payload, 'Rejected by supplier webhook')
            : null;
        const updateFields = {
            supplier_provider: 'matrix',
            supplier_status: mapped.supplierStatus,
            supplier_response: JSON.stringify(payload),
            supplier_last_checked_at: now,
            supplier_failure_reason: failureReason,
            last_webhook_event_id: eventId || order.last_webhook_event_id || null,
            last_webhook_at: now,
            updated_at: now
        };

        // Backfill supplier_order_id when matched via client_order_id (e.g. TIMEOUT_UNKNOWN or delayed response recovery)
        if (supplierOrderId && !order.supplier_order_id) {
            updateFields.supplier_order_id = supplierOrderId;
        }
        if (clientOrderId && !order.supplier_idempotency_key) {
            updateFields.supplier_idempotency_key = clientOrderId;
        }

        // Never regress or overwrite any existing terminal order/supplier status
        if (isTerminalOrderState(order)) {
            await markEvent('ignored_stale', order.id);
            return {
                updated: false,
                ignored_stale: true,
                duplicate: false,
                conflict: false,
                order: order.toObject ? order.toObject() : order,
                reason: `Ignored stale/conflicting webhook status (${mapped.supplierStatus}) for terminal Order ${order.id} (${order.status}/${order.supplier_status || 'none'}).`
            };
        }

        const cfg = this.getMatrixConfig();
        const isSimulated = isTestModeResponse(data, cfg, payload);
        if (mapped.orderStatus === 'failed') {
            updateFields.status = resolveFailureOrderStatus(order, failureReason, payload);
            updateFields.admin_notes = failureReason;
        } else if (
            mapped.orderStatus &&
            (mapped.orderStatus !== 'completed' || (order.payment_verified === 'verified' && !isSimulated))
        ) {
            updateFields.status = mapped.orderStatus;
        }

        const updatedOrder = await Order.findOneAndUpdate(
            {
                id: order.id,
                status: { $nin: TERMINAL_ORDER_STATUSES },
                supplier_status: { $nin: TERMINAL_SUPPLIER_STATUSES }
            },
            { $set: updateFields },
            { returnDocument: 'after' }
        ).lean();

        if (!updatedOrder) {
            const latest = await Order.findOne({ id: order.id }).lean();
            await markEvent('ignored_stale', order.id);
            return {
                updated: false,
                ignored_stale: true,
                duplicate: false,
                conflict: false,
                order: latest || null,
                reason: `Ignored stale/conflicting webhook status (${mapped.supplierStatus}) because Order ${order.id} reached a terminal state concurrently.`
            };
        }

        await markEvent('updated', order.id);
        return {
            updated: true,
            duplicate: false,
            conflict: false,
            recovered_from_timeout: order.supplier_status === 'TIMEOUT_UNKNOWN',
            order: updatedOrder
        };
    }

    /**
     * Acquire an atomic distributed lock in MongoDB with lease expiry (safe across serverless instances).
     */
    async _acquireDistributedLock(lockKey, leaseMs, owner) {
        const now = new Date();
        const expiresAt = new Date(now.getTime() + Math.max(5000, Number(leaseMs) || 4 * 60 * 1000));
        try {
            const acquired = await DistributedLock.findOneAndUpdate(
                {
                    key: lockKey,
                    $or: [
                        { locked_until: null },
                        { locked_until: { $lte: now } },
                        { locked_until: { $exists: false } }
                    ]
                },
                {
                    $set: {
                        owner,
                        locked_until: expiresAt,
                        updated_at: now
                    }
                },
                { upsert: true, returnDocument: 'after' }
            ).lean();
            return Boolean(acquired && acquired.owner === owner);
        } catch (err) {
            // Concurrent upsert race on unique lock key means another instance won the lock
            if (err && err.code === 11000) {
                return false;
            }
            throw err;
        }
    }

    async _releaseDistributedLock(lockKey, owner) {
        await DistributedLock.updateOne(
            { key: lockKey, owner },
            { $set: { owner: null, locked_until: null, updated_at: new Date() } }
        ).catch(() => {});
    }

    /**
     * Read-only polling fallback for delayed or missing webhooks.
     * Strictly uses GET /orders/{supplier_order_id} with safe age limits and an atomic MongoDB distributed lock.
     */
    async pollDelayedOrders({
        minAgeMs = 2 * 60 * 1000,
        maxAgeMs = 48 * 60 * 60 * 1000,
        limit = 20,
        leaseMs = 4 * 60 * 1000,
        lockKey = 'matrix_delayed_order_polling'
    } = {}) {
        const owner = `poll-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
        const locked = await this._acquireDistributedLock(lockKey, leaseMs, owner);
        if (!locked) {
            return { skipped: true, reason: 'Polling lock is currently held by another instance.', checked: 0, updated: 0, errors: 0 };
        }

        try {
            const now = Date.now();
            const olderThan = new Date(now - Math.max(0, Number(minAgeMs) || 0));
            const newerThan = new Date(now - Math.max(60 * 1000, Number(maxAgeMs) || 48 * 60 * 60 * 1000));
            const safeLimit = Math.min(Math.max(1, Number(limit) || 20), 50);

            const candidates = await Order.find({
                status: { $nin: TERMINAL_ORDER_STATUSES },
                supplier_provider: 'matrix',
                supplier_order_id: { $type: 'string', $gt: '' },
                supplier_status: { $in: ['DISPATCHING', 'RECEIVED', 'PROCESSING', 'PENDING', 'TIMEOUT_UNKNOWN'] },
                updated_at: { $lte: olderThan, $gte: newerThan }
            }).sort({ updated_at: 1 }).limit(safeLimit).lean();

            let checked = 0;
            let updated = 0;
            let errors = 0;
            const results = [];

            for (const order of candidates) {
                checked += 1;
                const res = await this.checkOrderStatus(order);
                if (res.success) {
                    updated += 1;
                } else {
                    errors += 1;
                }
                results.push({ id: order.id, success: Boolean(res.success), status: res.status || null });
            }

            return { skipped: false, checked, updated, errors, results };
        } finally {
            await this._releaseDistributedLock(lockKey, owner);
        }
    }

    /**
     * Lightweight, rate-limited read-only sync for active 'processing' Matrix orders
     * when Customer Panel or Admin Orders fetches order status.
     * Mutates matching entries in `orders` in-place with updated fields.
     */
    async syncPendingMatrixOrders(orders, { minIntervalMs = 8000, maxChecks = 5 } = {}) {
        if (!Array.isArray(orders) || orders.length === 0) return { checked: 0, updated: 0 };
        const requestedMode = String(process.env.MATRIX_MODE || 'test').trim().toLowerCase();
        const isConfigured = requestedMode === 'live' && !isVercelPreviewEnv()
            ? this.getReadOnlyLiveConfig().configured
            : this.getMatrixConfig().configured;
        if (!isConfigured) return { checked: 0, updated: 0 };

        const now = Date.now();
        const activeSupplierStatuses = new Set(['DISPATCHING', 'RECEIVED', 'PROCESSING', 'PENDING', 'TIMEOUT_UNKNOWN']);
        let checked = 0;
        let updated = 0;

        for (let i = 0; i < orders.length && checked < maxChecks; i++) {
            const o = orders[i];
            if (!o || o.status !== 'processing') continue;
            if (o.supplier_provider !== 'matrix') continue;
            if (!o.supplier_order_id || String(o.supplier_order_id).trim() === '') continue;
            const supStatus = String(o.supplier_status || '').trim().toUpperCase();
            if (!activeSupplierStatuses.has(supStatus)) continue;
            if (o.supplier_last_checked_at) {
                const ageMs = now - new Date(o.supplier_last_checked_at).getTime();
                if (Number.isFinite(ageMs) && ageMs < minIntervalMs) continue;
            }

            checked += 1;
            try {
                const res = await this.checkOrderStatus(o);
                if (res && res.success && res.order) {
                    Object.assign(o, res.order);
                    if (res.updated) updated += 1;
                }
            } catch {
                // Non-fatal: keep existing order state on transient check failure
            }
        }

        return { checked, updated };
    }

    async _matrixRequest(method, path, body = null, extraHeaders = {}) {
        const cfg = this.getMatrixConfig();
        if (isVercelPreviewEnv() && cfg.isLiveKey) {
            throw new Error('Live Matrix API requests are blocked in Vercel Preview environment.');
        }
        const url = new URL(`${cfg.baseUrl}${path}`);
        const payload = body !== null ? JSON.stringify(body) : null;

        const headers = {
            'Authorization': `Bearer ${cfg.apiKey}`,
            'Accept': 'application/json',
            ...extraHeaders
        };
        if (payload !== null) {
            headers['Content-Type'] = 'application/json';
            headers['Content-Length'] = Buffer.byteLength(payload);
        }

        return this._makeRequest(url, { method, headers }, payload);
    }

    _makeRequest(url, options, postData = null) {
        return new Promise((resolve, reject) => {
            const client = url.protocol === 'https:' ? https : http;
            const req = client.request(url, options, (res) => {
                let raw = '';
                res.on('data', chunk => { raw += chunk; });
                res.on('end', () => {
                    const statusCode = res.statusCode || 500;
                    const ok = statusCode >= 200 && statusCode < 300;
                    try {
                        const parsed = raw ? JSON.parse(raw) : {};
                        resolve({ ok, statusCode, data: parsed });
                    } catch {
                        resolve({ ok, statusCode, data: { raw } });
                    }
                });
            });

            req.on('error', (err) => reject(err));
            req.setTimeout(15000, () => {
                req.destroy();
                reject(new Error('Matrix API request timed out (15s)'));
            });

            if (postData !== null) {
                req.write(postData);
            }
            req.end();
        });
    }
}

module.exports = new SupplierService();
module.exports.mapMatrixStatus = mapMatrixStatus;
module.exports.validateReadOnlyMatrixUrl = validateReadOnlyMatrixUrl;
module.exports.canHoldOrder = canHoldOrder;
module.exports.LOCKED_DISPATCH_STATUSES = LOCKED_DISPATCH_STATUSES;
