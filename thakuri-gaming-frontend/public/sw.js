const CACHE_NAME = 'thakuri-pwa-v3'
const API_CACHE_NAME = 'thakuri-pwa-api-v1'
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/assets/logo.png',
  '/icons/favicon-48x48.png',
  '/icons/apple-touch-icon.png',
  '/icons/pwa-192x192.png',
  '/icons/pwa-512x512.png',
]
const PUBLIC_CATALOG_API_PATHS = new Set([
  '/api/games',
  '/api/games/support-catalog',
  '/api/info',
])

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(APP_SHELL).catch(() => {})
    })
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  const validCaches = new Set([CACHE_NAME, API_CACHE_NAME])
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('thakuri-pwa-') && !validCaches.has(key))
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

  // Network-first cache only for public read-only catalog/info endpoints
  if (PUBLIC_CATALOG_API_PATHS.has(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const contentType = response?.headers?.get('content-type') || ''
          if (response && response.ok && contentType.includes('application/json')) {
            const copy = response.clone()
            caches.open(API_CACHE_NAME).then((cache) => cache.put(request, copy))
          }
          return response
        })
        .catch(() => caches.match(request))
    )
    return
  }

  // Never intercept API, WebSocket, uploaded media, or Admin PWA requests
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/ws') ||
    url.pathname.startsWith('/uploads/') ||
    url.pathname === '/admin' ||
    url.pathname.startsWith('/admin/') ||
    url.pathname === '/admin.html' ||
    url.pathname === '/admin-manifest.webmanifest' ||
    url.pathname === '/admin-sw.js'
  ) {
    return
  }

  // Network-first for HTML page navigations so updates & routes stay fresh
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const contentType = response?.headers?.get('content-type') || ''
          if (response && response.ok && contentType.includes('text/html')) {
            const copy = response.clone()
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy))
          }
          return response
        })
        .catch(() => caches.match('/index.html'))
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
            // Never cache HTML fallback responses under static asset URLs
            if (response && response.ok && !contentType.includes('text/html')) {
              const copy = response.clone()
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy))
            }
            return response
          })
          .catch(() => cached)

        return cached || networkFetch
      })
    )
  }
})
