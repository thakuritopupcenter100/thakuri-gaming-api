import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'

const __dirname = dirname(fileURLToPath(import.meta.url))

function adminPwaPlugin() {
  return {
    name: 'admin-pwa-routing',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const urlPath = (req.url || '').split('?')[0]
        if (urlPath === '/admin-sw.js') {
          res.setHeader('Service-Worker-Allowed', '/admin')
        } else if (urlPath === '/admin' || urlPath.startsWith('/admin/')) {
          req.url = '/admin.html'
        }
        next()
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const urlPath = (req.url || '').split('?')[0]
        if (urlPath === '/admin-sw.js') {
          res.setHeader('Service-Worker-Allowed', '/admin')
        } else if (urlPath === '/admin' || urlPath.startsWith('/admin/')) {
          const adminHtmlPath = resolve(__dirname, 'dist', 'admin.html')
          if (fs.existsSync(adminHtmlPath)) {
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            res.end(fs.readFileSync(adminHtmlPath))
            return
          }
        }
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), adminPwaPlugin()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        admin: resolve(__dirname, 'admin.html'),
      },
    },
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
      '/assets': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:5000',
        ws: true,
        changeOrigin: true,
      }
    }
  }
})
