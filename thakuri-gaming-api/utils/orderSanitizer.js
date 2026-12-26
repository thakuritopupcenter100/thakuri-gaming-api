const INTERNAL_ORDER_FIELDS = [
    'supplier_order_id',
    'supplier_provider',
    'supplier_response',
    'supplier_idempotency_key',
    'supplier_last_checked_at',
    'last_webhook_event_id',
    'last_webhook_at',
    'account_password',
    'transaction_code_normalized'
];

/**
 * Strip internal supplier, webhook, and secret fields from an Order object
 * before returning it to public/customer endpoints or customer WebSockets.
 * Preserves customer-facing `supplier_status` and `supplier_failure_reason`.
 */
function stripInternalOrderFields(order) {
    if (!order || typeof order !== 'object') return order;
    const plain = typeof order.toObject === 'function' ? order.toObject() : { ...order };
    for (const field of INTERNAL_ORDER_FIELDS) {
        delete plain[field];
    }
    return plain;
}

module.exports = { INTERNAL_ORDER_FIELDS, stripInternalOrderFields };
