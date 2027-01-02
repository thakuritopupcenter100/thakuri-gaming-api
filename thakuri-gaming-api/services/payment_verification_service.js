const https = require('node:https');

const ALLOWED_PAYMENT_METHODS = ['esewa', 'khalti', 'bank_transfer'];

const PAYMENT_METHOD_LABELS = {
    esewa: 'eSewa Personal QR',
    khalti: 'Khalti Personal QR',
    bank_transfer: 'NIMB Bank Personal QR (Fonepay)'
};

function normalizePaymentMethod(method) {
    const raw = String(method || '').trim().toLowerCase();
    if (raw === 'esewa' || raw === 'esewa_personal_qr') return 'esewa';
    if (raw === 'khalti' || raw === 'khalti_personal_qr') return 'khalti';
    if (raw === 'bank_transfer' || raw === 'nimb_bank' || raw === 'nimb' || raw === 'fonepay') {
        return 'bank_transfer';
    }
    return null;
}

function normalizeTransactionCode(code) {
    return String(code || '').trim().toUpperCase();
}

function getGatewayCapabilities() {
    const esewaMerchantReady = Boolean(process.env.ESEWA_MERCHANT_CODE && process.env.ESEWA_SECRET_KEY);
    const khaltiMerchantReady = Boolean(process.env.KHALTI_SECRET_KEY);
    const fonepayMerchantReady = Boolean(process.env.FONEPAY_MERCHANT_CODE && process.env.FONEPAY_SECRET_KEY);

    return {
        esewa: {
            id: 'esewa',
            label: PAYMENT_METHOD_LABELS.esewa,
            account_type: esewaMerchantReady ? 'merchant_api' : 'personal_qr',
            dynamic_qr_supported: false,
            auto_verification_supported: esewaMerchantReady
        },
        khalti: {
            id: 'khalti',
            label: PAYMENT_METHOD_LABELS.khalti,
            account_type: khaltiMerchantReady ? 'merchant_api' : 'personal_qr',
            dynamic_qr_supported: khaltiMerchantReady,
            auto_verification_supported: khaltiMerchantReady
        },
        bank_transfer: {
            id: 'bank_transfer',
            label: PAYMENT_METHOD_LABELS.bank_transfer,
            account_type: fonepayMerchantReady ? 'merchant_api' : 'personal_qr',
            dynamic_qr_supported: fonepayMerchantReady,
            auto_verification_supported: false
        }
    };
}

function postJson(urlString, body, headers = {}) {
    return new Promise((resolve, reject) => {
        const url = new URL(urlString);
        const payload = JSON.stringify(body);
        const req = https.request(
            {
                hostname: url.hostname,
                port: url.port || 443,
                path: `${url.pathname}${url.search}`,
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(payload),
                    ...headers
                }
            },
            (res) => {
                let raw = '';
                res.on('data', (chunk) => { raw += chunk; });
                res.on('end', () => {
                    try {
                        resolve({ statusCode: res.statusCode, data: JSON.parse(raw) });
                    } catch {
                        reject(new Error('Invalid JSON response from payment gateway'));
                    }
                });
            }
        );
        req.on('error', reject);
        req.setTimeout(10000, () => {
            req.destroy(new Error('Payment gateway request timed out'));
        });
        req.write(payload);
        req.end();
    });
}

function getJson(urlString, headers = {}) {
    return new Promise((resolve, reject) => {
        const url = new URL(urlString);
        const req = https.request(
            {
                hostname: url.hostname,
                port: url.port || 443,
                path: `${url.pathname}${url.search}`,
                method: 'GET',
                headers
            },
            (res) => {
                let raw = '';
                res.on('data', (chunk) => { raw += chunk; });
                res.on('end', () => {
                    try {
                        resolve({ statusCode: res.statusCode, data: JSON.parse(raw) });
                    } catch {
                        reject(new Error('Invalid JSON response from payment gateway'));
                    }
                });
            }
        );
        req.on('error', reject);
        req.setTimeout(10000, () => {
            req.destroy(new Error('Payment gateway request timed out'));
        });
        req.end();
    });
}

/**
 * Initiate an official Khalti ePayment v2 session (returns pidx & payment_url for Dynamic QR).
 * Requires KHALTI_SECRET_KEY in .env.
 */
async function initiateKhaltiPayment({ order, returnUrl, websiteUrl }) {
    if (!process.env.KHALTI_SECRET_KEY) {
        return {
            supported: false,
            message: 'Khalti Merchant API key (KHALTI_SECRET_KEY) is not configured in .env.'
        };
    }

    const khaltiBaseUrl = process.env.KHALTI_BASE_URL || 'https://khalti.com/api/v2';
    const expectedAmountPaisa = Math.round(Number(order.expected_amount ?? order.price) * 100);

    const payload = {
        return_url: returnUrl,
        website_url: websiteUrl,
        amount: expectedAmountPaisa,
        purchase_order_id: order.id,
        purchase_order_name: `${order.game_name} - ${order.package_name}${Number(order.quantity) > 1 ? ` x${order.quantity}` : ''}`,
        customer_info: {
            name: order.user_name || 'Guest Customer',
            ...(order.user_email ? { email: order.user_email } : {}),
            ...(order.user_phone ? { phone: order.user_phone } : {})
        }
    };

    const { statusCode, data } = await postJson(
        `${khaltiBaseUrl}/epayment/initiate/`,
        payload,
        { Authorization: `Key ${process.env.KHALTI_SECRET_KEY}` }
    );

    if (statusCode !== 200 || !data.pidx || !data.payment_url) {
        throw new Error(data.detail || data.error_key || 'Failed to initiate Khalti ePayment session');
    }

    return {
        supported: true,
        pidx: data.pidx,
        payment_url: data.payment_url,
        expires_at: data.expires_at || null,
        expires_in: data.expires_in || null
    };
}

/**
 * Verify a payment only through an officially authorized Merchant API when configured.
 * Personal QR payments NEVER fake verification and always remain pending until verified.
 */
async function verifyPaymentWithAuthorizedProvider({ method, order, pidx }) {
    const normalizedMethod = normalizePaymentMethod(method);
    const capabilities = getGatewayCapabilities();

    if (!normalizedMethod || !capabilities[normalizedMethod]) {
        return {
            verified: false,
            auto_verification_supported: false,
            status: 'pending',
            message: 'Unsupported payment method.'
        };
    }

    const expectedAmount = Number(order.expected_amount ?? order.price);

    if (normalizedMethod === 'khalti' && process.env.KHALTI_SECRET_KEY && pidx) {
        const khaltiBaseUrl = process.env.KHALTI_BASE_URL || 'https://khalti.com/api/v2';
        const { statusCode, data } = await postJson(
            `${khaltiBaseUrl}/epayment/lookup/`,
            { pidx },
            { Authorization: `Key ${process.env.KHALTI_SECRET_KEY}` }
        );

        if (statusCode !== 200 || data.status !== 'Completed') {
            return {
                verified: false,
                auto_verification_supported: true,
                status: 'pending',
                message: `Khalti payment not completed (status: ${data.status || 'unknown'}).`
            };
        }

        const paidAmountNpr = Number(data.total_amount) / 100;
        if (paidAmountNpr !== expectedAmount) {
            return {
                verified: false,
                auto_verification_supported: true,
                amount_mismatch: true,
                paid_amount: paidAmountNpr,
                expected_amount: expectedAmount,
                status: 'pending',
                message: `Amount mismatch: paid NPR ${paidAmountNpr}, expected NPR ${expectedAmount}.`
            };
        }

        return {
            verified: true,
            auto_verification_supported: true,
            paid_amount: paidAmountNpr,
            expected_amount: expectedAmount,
            provider_ref: data.transaction_id || pidx,
            status: 'processing',
            message: 'Verified via official Khalti ePayment API.'
        };
    }

    if (
        normalizedMethod === 'esewa' &&
        process.env.ESEWA_MERCHANT_CODE &&
        process.env.ESEWA_SECRET_KEY &&
        order.id
    ) {
        const esewaStatusBase = process.env.ESEWA_STATUS_URL || 'https://epay.esewa.com.np/api/epay/transaction/status/';
        const params = new URLSearchParams({
            product_code: process.env.ESEWA_MERCHANT_CODE,
            total_amount: String(expectedAmount),
            transaction_uuid: order.id
        });
        const { statusCode, data } = await getJson(`${esewaStatusBase}?${params.toString()}`);

        if (statusCode !== 200 || data.status !== 'COMPLETE') {
            return {
                verified: false,
                auto_verification_supported: true,
                status: 'pending',
                message: `eSewa payment not completed (status: ${data.status || 'unknown'}).`
            };
        }

        const paidAmountNpr = Number(data.total_amount);
        if (paidAmountNpr !== expectedAmount) {
            return {
                verified: false,
                auto_verification_supported: true,
                amount_mismatch: true,
                paid_amount: paidAmountNpr,
                expected_amount: expectedAmount,
                status: 'pending',
                message: `Amount mismatch: paid NPR ${paidAmountNpr}, expected NPR ${expectedAmount}.`
            };
        }

        return {
            verified: true,
            auto_verification_supported: true,
            paid_amount: paidAmountNpr,
            expected_amount: expectedAmount,
            provider_ref: data.ref_id || order.transaction_code,
            status: 'processing',
            message: 'Verified via official eSewa ePay API.'
        };
    }

    return {
        verified: false,
        auto_verification_supported: false,
        status: 'pending',
        message: `${PAYMENT_METHOD_LABELS[normalizedMethod]} uses a Personal QR account. Automatic verification is not available without official Merchant API credentials; order remains PENDING until verified by an authorized admin.`
    };
}

module.exports = {
    ALLOWED_PAYMENT_METHODS,
    PAYMENT_METHOD_LABELS,
    normalizePaymentMethod,
    normalizeTransactionCode,
    getGatewayCapabilities,
    initiateKhaltiPayment,
    verifyPaymentWithAuthorizedProvider
};
