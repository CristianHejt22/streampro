import fs from 'fs'
import {
  applyApiSecurityHeaders,
  checkRateLimit,
  extractAdminSession,
  sendRateLimitResponse
} from './_security.js'

function isSafeExternalScrapeUrl(rawUrl) {
  if (!rawUrl) return true
  try {
    const parsed = new URL(String(rawUrl))
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^0x[0-9a-f]+$/i.test(host) ||
      /^\d+$/.test(host) ||
      /^::ffff:(?:127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[0-1])\.)/i.test(host) ||
      host === '::1' ||
      host === '::' ||
      /^(fc|fd)[0-9a-f]{2}:/i.test(host) ||
      /^fe[89ab][0-9a-f]:/i.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false
    }
    return true
  } catch {
    return false
  }
}

export default async function handler(req, res) {
  const { blockedExternalOrigin } = applyApiSecurityHeaders(req, res, {
    methods: 'GET,POST,OPTIONS',
    noStore: true,
    publicRead: true
  })

  if (req.method === 'OPTIONS') {
    if (blockedExternalOrigin) return res.status(403).json({ error: 'Origen no autorizado.' })
    return res.status(204).end()
  }

  const shouldScrape = req.query?.scrape === 'true' || req.query?.scrape === '1' || req.url?.includes('scrape=true')
  const sourceParam = String(req.query?.source || '').trim()

  if (shouldScrape) {
    const adminSession = extractAdminSession(req)
    const scrapeLimit = checkRateLimit(req, 'sync_gaming_scrape', {
      maxRequests: adminSession ? 200 : 60,
      windowMs: 5 * 60 * 1000,
      blockMs: 2 * 60 * 1000
    })
    if (!scrapeLimit.allowed) {
      return sendRateLimitResponse(res, scrapeLimit)
    }

    if (blockedExternalOrigin) {
      return res.status(403).json({ error: 'Origen no autorizado para scraping.' })
    }
    if (req.query?.customUrl && !isSafeExternalScrapeUrl(req.query.customUrl)) {
      return res.status(403).json({ error: 'URL personalizada rechazada por política anti-SSRF.' })
    }
  }

  // Modo rápido por proveedor o categoría (evita timeouts serverless y permite progreso en vivo en Admin)
  if (shouldScrape && sourceParam) {
    try {
      const { scrapeSingleGamingProvider } = await import('../scripts/sync-gaming-catalog.js')
      const result = await scrapeSingleGamingProvider(sourceParam, {
        cat: req.query?.cat ? String(req.query.cat) : null,
        pageStart: req.query?.pageStart ? Number(req.query.pageStart) : 0,
        pageLimit: req.query?.pageLimit ? Number(req.query.pageLimit) : 0,
        customUrl: req.query?.customUrl ? String(req.query.customUrl) : '',
        sourceLabel: req.query?.sourceLabel ? String(req.query.sourceLabel) : ''
      })
      // Compactar payload cuando supera varios miles de ítems (DGS 14k) para mantenerse muy debajo del límite HTTP serverless
      const compactItems = Array.isArray(result?.items) && result.items.length > 2000
        ? result.items.map(it => ({
            t: it.title,
            n: it.norm,
            b: it.bucket,
            p: it.platform,
            c1: it.costPrimary,
            c2: it.costSecondary,
            ...(it.image && !it.image.includes('unsplash.com') ? { img: it.image } : {}),
            ...(it.isBlackFriday ? { bf: 1, pct: it.offerPct || 25 } : {})
          }))
        : result?.items

      return res.status(result?.success ? 200 : 400).json({
        ...result,
        compact: compactItems !== result?.items,
        items: compactItems,
        timestamp: new Date().toISOString()
      })
    } catch (err) {
      return res.status(500).json({
        success: false,
        scrapedLive: false,
        source: sourceParam,
        error: err?.message || 'Error ejecutando scraper del proveedor'
      })
    }
  }

  // Modo scrapeo completo multi-sitio sin escritura EROFS en Vercel
  if (shouldScrape) {
    try {
      const { scrapeAndSyncGamingCatalog } = await import('../scripts/sync-gaming-catalog.js')
      const liveResult = await scrapeAndSyncGamingCatalog({ writeFiles: false })
      if (liveResult && liveResult.success && Array.isArray(liveResult.products)) {
        const compactProducts = liveResult.products.length > 2500
          ? liveResult.products.map(p => ({
              id: p.id,
              title: p.title,
              platform: p.platform,
              category: p.category,
              subcategory: p.subcategory,
              baseCostPrimary: p.baseCostPrimary,
              baseCostSecondary: p.baseCostSecondary,
              effectivePrimaryPrice: p.effectivePrimaryPrice,
              effectiveSecondaryPrice: p.effectiveSecondaryPrice,
              ...(p.image ? { image: p.image } : {}),
              ...(p.isBlackFriday ? { isBlackFriday: true, offerPct: p.offerPct || 25 } : {})
            }))
          : liveResult.products
        return res.status(200).json({
          ...liveResult,
          compact: compactProducts !== liveResult.products,
          products: compactProducts,
          scrapedLive: true,
          source: 'Live Multi-Store Scrape'
        })
      }
    } catch (scrapeErr) {
      console.warn('[api/sync-gaming] Live scrape fallback to local assets:', scrapeErr.message)
      try {
        const productsUrl = new URL('../src/assets/gamingProducts.json', import.meta.url)
        const categoriesUrl = new URL('../src/assets/gamingCategories.json', import.meta.url)
        const subcategoriesUrl = new URL('../src/assets/gamingSubcategories.json', import.meta.url)
        const products = JSON.parse(fs.readFileSync(productsUrl, 'utf8'))
        const categories = JSON.parse(fs.readFileSync(categoriesUrl, 'utf8'))
        const subcategories = JSON.parse(fs.readFileSync(subcategoriesUrl, 'utf8'))
        return res.status(200).json({
          success: true,
          scrapedLive: false,
          scrapeError: scrapeErr?.message || 'Timeout o error en scrapeo completo',
          source: 'PlayStation Store Oficial & Catálogo Consolidado',
          timestamp: new Date().toISOString(),
          count: products.length,
          categories,
          subcategories,
          products
        })
      } catch {}
    }
  }

  try {
    const productsUrl = new URL('../src/assets/gamingProducts.json', import.meta.url)
    const categoriesUrl = new URL('../src/assets/gamingCategories.json', import.meta.url)
    const subcategoriesUrl = new URL('../src/assets/gamingSubcategories.json', import.meta.url)

    const products = JSON.parse(fs.readFileSync(productsUrl, 'utf8'))
    const categories = JSON.parse(fs.readFileSync(categoriesUrl, 'utf8'))
    const subcategories = JSON.parse(fs.readFileSync(subcategoriesUrl, 'utf8'))

    return res.status(200).json({
      success: true,
      scrapedLive: false,
      source: 'PlayStation Store Oficial & Catálogo Consolidado',
      timestamp: new Date().toISOString(),
      count: products.length,
      categories,
      subcategories,
      products
    })
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || 'Error al obtener catálogo gamer sincronizado'
    })
  }
}
