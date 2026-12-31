const ADMIN_CACHE_NAME = 'thakuri-admin-pwa-v1'
const ADMIN_APP_SHELL = [
  '/admin',
  '/admin.html',
  '/admin-manifest.webmanifest',
  '/assets/logo.png',
  '/icons/admin-favicon-48x48.png',
  '/icons/admin-apple-touch-icon.png',
  '/icons/admin-pwa-192x192.png',
  '/icons/admin-pwa-512x512.png',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(ADMIN_CACHE_NAME).then((cache) => {
      return cache.addAll(ADMIN_APP_SHELL).catch(() => {})
    })
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('thakuri-admin-pwa-') && key !== ADMIN_CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  )
  self.clients.claim()
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Never cache or intercept API, WebSocket, or uploaded media requests in Admin
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/ws') ||
    url.pathname.startsWith('/uploads/')
  ) {
    return
  }

  // Network-first for HTML page navigations so Admin stays fresh
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const contentType = response?.headers?.get('content-type') || ''
          if (response && response.ok && contentType.includes('text/html')) {
            const copy = response.clone()
            caches.open(ADMIN_CACHE_NAME).then((cache) => cache.put('/admin.html', copy))
          }
          return response
        })
        .catch(() => caches.match('/admin.html'))
    )
    return
  }

  // Stale-while-revalidate for static assets (JS, CSS, icons, images, fonts)
  const isStaticAsset =
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/images/') ||
    /\.(?:js|css|svg|png|jpg|jpeg|webp|woff2?|webmanifest)$/i.test(url.pathname)

  if (isStaticAsset) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            const contentType = response?.headers?.get('content-type') || ''
            if (response && response.ok && !contentType.includes('text/html')) {
              const copy = response.clone()
              caches.open(ADMIN_CACHE_NAME).then((cache) => cache.put(request, copy))
            }
            return response
          })
          .catch(() => cached)

        return cached || networkFetch
      })
    )
  }
})
