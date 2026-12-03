// Limitar threads de Rayon/Rolldown para garantizar compilación estable y libre de errores de memoria en sistemas de 8GB
process.env.RAYON_NUM_THREADS = process.env.RAYON_NUM_THREADS || '1'

import { fileURLToPath, URL, pathToFileURL } from 'node:url'
import path from 'node:path'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

function attachApiMiddleware(server) {
  const projectRoot = server?.config?.root || process.cwd()
  const resolveProjectModuleUrl = (relPath) => pathToFileURL(path.resolve(projectRoot, relPath)).href

  server.middlewares.use(async (req, res, next) => {
    const url = req.url?.split('?')[0]

    const makeFakeRes = () => ({
      setHeader(k, v) { res.setHeader(k, v) },
      status(code) { res.statusCode = code; return this },
      json(data) {
        if (!res.headersSent) res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(data))
      },
      send(data) {
        res.end(data)
      },
      end(data) { res.end(data) }
    })

    const readJsonBody = () => new Promise((resolve) => {
      if (req.method === 'GET' || req.method === 'OPTIONS' || req.method === 'HEAD') {
        resolve({})
        return
      }
      let body = ''
      req.on('data', chunk => { body += chunk })
      req.on('end', () => {
        try {
          resolve(body ? JSON.parse(body) : {})
        } catch {
          resolve({})
        }
      })
    })

    if (url === '/api/sync-gaming') {
      try {
        const parsedUrl = new URL(req.url, 'http://localhost')
        req.query = Object.fromEntries(parsedUrl.searchParams.entries())
        const { default: handler } = await import(resolveProjectModuleUrl('api/sync-gaming.js'))
        await handler(req, makeFakeRes())
      } catch (e) {
        res.statusCode = 500
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ error: e.message }))
      }
      return
    }

    if (url === '/api/sync-revende' || url === '/api/sync-tua') {
      try {
        const { syncPhysicalCatalog } = await import(resolveProjectModuleUrl('scripts/sync-catalog.js'))
        const result = await syncPhysicalCatalog()
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(result))
      } catch (e) {
        res.statusCode = 500
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ error: e.message }))
      }
      return
    }

    const simpleApiRoutes = {
      '/api/notify-order': 'api/notify-order.js',
      '/api/services': 'api/services.js',
      '/api/order-lookup': 'api/order-lookup.js',
      '/api/auth-session': 'api/auth-session.js',
      '/api/create-preference': 'api/create-preference.js'
    }

    if (simpleApiRoutes[url]) {
      try {
        const parsedUrl = new URL(req.url, 'http://localhost')
        req.query = Object.fromEntries(parsedUrl.searchParams.entries())
        req.body = await readJsonBody()
        const { default: handler } = await import(resolveProjectModuleUrl(simpleApiRoutes[url]))
        await handler(req, makeFakeRes())
      } catch (e) {
        res.statusCode = 500
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ error: e.message }))
      }
      return
    }

    next()
  })
}

function devApiPlugin() {
  return {
    name: 'dev-api-middleware',
    configureServer(server) {
      attachApiMiddleware(server)
    },
    configurePreviewServer(server) {
      attachApiMiddleware(server)
    }
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    devApiPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      devOptions: {
        enabled: false
      },
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        maximumFileSizeToCacheInBytes: 2000000,
        navigateFallback: null,
        globPatterns: ['**/*.{js,css,ico,png,svg,webmanifest}'],
        globIgnores: ['**/catalog-gaming*.js', '**/flyers/**'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('catalog-gaming'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'streamepro-gaming-catalog',
              expiration: {
                maxEntries: 2,
                maxAgeSeconds: 60 * 60 * 24 * 7
              },
              cacheableResponse: {
                statuses: [0, 200]
              }
            }
          }
        ]
      },
      manifest: {
        name: 'StreamePro | Streaming & Tecnología Oficial',
        short_name: 'StreamePro',
        description: 'Plataforma oficial de Cuentas de Streaming y Tecnología en Argentina. Perfiles privados, PIN exclusivo y entrega de 10 min a 1 hora con comprobante.',
        theme_color: '#020617',
        background_color: '#020617',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: 'pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          },
          {
            src: 'favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml'
          }
        ]
      }
    })
  ],
  build: {
    target: 'esnext',
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('gamingProducts.json')) {
            return 'catalog-gaming'
          }
          if (id.includes('physicalProducts.json')) {
            return 'catalog-physical'
          }
          if (id.includes('node_modules')) {
            if (id.includes('vue') || id.includes('pinia') || id.includes('vue-router')) {
              return 'vendor-vue'
            }
            if (id.includes('firebase')) {
              return 'vendor-firebase'
            }
          }
        }
      }
    }
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  }
})
