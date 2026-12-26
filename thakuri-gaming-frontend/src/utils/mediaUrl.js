/**
 * Appends the customer or admin JWT token when rendering protected /api/media/ images.
 * Public QR images and legacy /uploads/ or /assets/ paths are returned unchanged.
 */
export function getAuthorizedMediaUrl(path, isAdmin = false) {
  if (!path || typeof path !== 'string') return path
  if (!path.startsWith('/api/media/')) return path
  const token = isAdmin
    ? localStorage.getItem('tk_admin_token')
    : localStorage.getItem('tk_token')
  if (!token) return path
  const separator = path.includes('?') ? '&' : '?'
  return `${path}${separator}token=${encodeURIComponent(token)}`
}
