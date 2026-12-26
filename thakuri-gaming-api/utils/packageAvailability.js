/**
 * Determine whether a Package is truly available for Matrix top-up.
 * Requires active status, valid Matrix Product ID, Variant ID, Supplier SKU,
 * positive Matrix rate, and orderable status.
 */
function getPackageAvailability(pkg, game = null) {
    if (!pkg || typeof pkg !== 'object') {
        return {
            available: false,
            status: 'NOT AVAILABLE',
            admin_status: 'NOT AVAILABLE',
            message: 'Currently unavailable for top-up.',
            reason: 'Package not found'
        };
    }

    if (game && Number(game.is_active) !== 1) {
        return {
            available: false,
            status: 'NOT AVAILABLE',
            admin_status: 'BLOCKED',
            message: 'Currently unavailable for top-up.',
            reason: 'Game is inactive'
        };
    }

    if (Number(pkg.is_active) !== 1) {
        return {
            available: false,
            status: 'NOT AVAILABLE',
            admin_status: 'NOT AVAILABLE',
            message: 'Currently unavailable for top-up.',
            reason: 'Package is inactive'
        };
    }

    if (pkg.matrix_orderable === false) {
        return {
            available: false,
            status: 'NOT AVAILABLE',
            admin_status: 'NOT ORDERABLE',
            message: 'Currently unavailable for top-up.',
            reason: 'Not orderable on Matrix'
        };
    }

    const rate = pkg.matrix_rate;
    if (rate == null || !Number.isFinite(Number(rate)) || Number(rate) <= 0) {
        return {
            available: false,
            status: 'NOT AVAILABLE',
            admin_status: 'MISSING RATE',
            message: 'Currently unavailable for top-up.',
            reason: 'Missing Matrix supplier rate'
        };
    }

    const hasProductId = String(pkg.matrix_product_id || '').trim() !== '';
    const hasVariantId = String(pkg.matrix_variant_id || '').trim() !== '';
    const hasSupplierSku = String(pkg.supplier_sku || '').trim() !== '';

    if (!hasProductId || !hasVariantId || !hasSupplierSku) {
        return {
            available: false,
            status: 'NOT AVAILABLE',
            admin_status: 'BLOCKED',
            message: 'Currently unavailable for top-up.',
            reason: 'Incomplete Matrix mapping (Product ID / Variant ID / SKU)'
        };
    }

    return {
        available: true,
        status: 'AVAILABLE',
        admin_status: 'AVAILABLE',
        message: null,
        reason: null
    };
}

module.exports = { getPackageAvailability };
