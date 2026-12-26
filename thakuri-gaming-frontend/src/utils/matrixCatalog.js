/**
 * Normalize Matrix Gaming Store GET /products responses (nested variants or flat items)
 * into a uniform array of selectable variants for the Admin UI.
 */
export function normalizeMatrixVariants(products) {
  if (!Array.isArray(products)) return []
  const rows = []

  for (const product of products) {
    if (!product || typeof product !== 'object') continue
    const productName = product.name || product.title || product.product_name || 'Matrix Product'
    const productCategory = product.category || product.game || ''
    const productFields = Array.isArray(product.player_fields) ? product.player_fields : []

    if (Array.isArray(product.variants) && product.variants.length > 0) {
      for (const variant of product.variants) {
        if (!variant || typeof variant !== 'object') continue
        const variantId = String(variant.variant_id || variant.id || variant.sku || '').trim()
        if (!variantId) continue
        const fields = Array.isArray(variant.player_fields) ? variant.player_fields : productFields
        rows.push({
          variant_id: variantId,
          product_name: productName,
          variant_name: variant.name || variant.title || variantId,
          category: productCategory,
          price: variant.price ?? variant.reseller_price ?? variant.cost ?? null,
          currency: variant.currency || product.currency || 'NPR',
          in_stock: variant.in_stock !== undefined ? Boolean(variant.in_stock) : (variant.available !== undefined ? Boolean(variant.available) : true),
          player_fields: fields.map(f => (typeof f === 'string' ? f : f?.name)).filter(Boolean),
        })
      }
      continue
    }

    const variantId = String(product.variant_id || product.id || product.sku || '').trim()
    if (!variantId) continue
    rows.push({
      variant_id: variantId,
      product_name: productName,
      variant_name: product.variant_name || productName,
      category: productCategory,
      price: product.price ?? product.reseller_price ?? product.cost ?? null,
      currency: product.currency || 'NPR',
      in_stock: product.in_stock !== undefined ? Boolean(product.in_stock) : (product.available !== undefined ? Boolean(product.available) : true),
      player_fields: productFields.map(f => (typeof f === 'string' ? f : f?.name)).filter(Boolean),
    })
  }

  return rows
}
