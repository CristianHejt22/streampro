/**
 * Script Oficial de Sincronización & Scraping Masivo Completo de Videojuegos Digitales (StreamePro)
 *
 * Fuentes Mayoristas Scrapeadas al Máximo:
 * - Digital Games Shop (https://digitalgamesshop.ar/catalog-snapshot.js) -> 14.200+ juegos PS5/PS4/PS3 + Vulcan CDN
 * - Argentina Play (https://www.argentinaplay.com.ar/) -> PS5, PS4, PS3, PC, PS Plus, Preventas (Primario & Secundario)
 * - Juegos Digitales Argentina (https://juegosdigitalesargentina.com/) -> PS5, PS4, PS3, Switch, Switch 2, Xbox, Membresías
 * - Tu Tienda Gamer (https://tutiendagamer.com.ar/) -> API Empretienda /v4/product/category (PS5/PS4/PS3/Xbox/Switch/PC)
 * - Fusion Games (https://fusiongames.com.ar/) -> API WooCommerce Store (PS5/PS4/PS3/Membresías)
 * - Lista de ofertas mayoristas (.txt de juegos)
 *
 * REGLA ESTRICTA DE PRIVACIDAD & MARCA:
 * - Hacia el cliente y la plataforma pública: Nunca se exhiben nombres de sitios terceros.
 * - En la administración interna: Se preservan los costos y URLs mayoristas para arbitraje y margen.
 */

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { defaultPoliteScheduler } from './politeScraperClient.js'
import {
  CANONICAL_GAMING_CATEGORY_ORDER,
  ARGPLAY_SCRAPE_CATEGORIES,
  JDA_SCRAPE_CATEGORIES,
  TTG_SCRAPE_CATEGORIES,
  PALEGAMES_SCRAPE_CATEGORIES,
  FUSION_SCRAPE_CATEGORY_HINTS,
  decodeHtmlEntities,
  sanitizeBrokenGamingText,
  isPhysicalHardwareOrAccessory,
  getPlatformBucket,
  supportsSecondary,
  stripTitleNoiseForMatch,
  normalizeGameTitleStrict,
  cleanGameTokens,
  inferGamingTaxonomy,
  inferGamingBadge,
  resolveNormalizedGamingTaxonomy
} from '../src/services/gamingTaxonomy.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const PROJECT_ROOT = path.resolve(__dirname, '..')
const ASSETS_DIR = path.join(PROJECT_ROOT, 'src', 'assets')

const TARGET_GAMING_PRODUCTS_FILE = path.join(ASSETS_DIR, 'gamingProducts.json')
const TARGET_GAMING_CATEGORIES_FILE = path.join(ASSETS_DIR, 'gamingCategories.json')
const TARGET_GAMING_SUBCATS_FILE = path.join(ASSETS_DIR, 'gamingSubcategories.json')
const TXT_FILE = 'c:/Users/yo/Desktop/juegos.txt.txt'

const FALLBACK_IMAGE = 'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?w=800&auto=format&fit=crop&q=80'

const sanitizeBrokenEncodingTitle = sanitizeBrokenGamingText
const cleanTitleNormalization = normalizeGameTitleStrict
const cleanTokens = cleanGameTokens
const inferTaxonomy = inferGamingTaxonomy
const inferBadge = inferGamingBadge

function politeFetch(url, options = {}) {
  return defaultPoliteScheduler.fetch(url, options)
}

function log(msg) {
  console.log(`[SCRAPER GAMING] ${msg}`)
}

function parseArsPrice(str) {
  if (typeof str === 'number') return Math.round(str)
  if (!str) return 0
  const m = String(str).match(/\$?\s*([\d]{1,3}(?:\.[\d]{3})+|\d{3,7})(?:,\d{1,2})?/)
  if (!m) return 0
  return Number(m[1].replace(/\./g, '')) || 0
}

function parseJdaPrice(str) {
  if (typeof str === 'number') return Math.round(str)
  if (!str) return 0
  const cleaned = String(str).replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
  // JDA suele usar coma como separador de miles ("$ 32,600 ARS" o "$ 1,400 ARS")
  const commaThousands = cleaned.match(/([\d]{1,3}(?:,[\d]{3})+)(?!\d)/)
  if (commaThousands) {
    return Number(commaThousands[1].replace(/,/g, '')) || 0
  }
  return parseArsPrice(cleaned)
}

function extractWcPrices(prices = {}, platform = '', attributes = []) {
  const minor = Number(prices?.currency_minor_unit ?? 2)
  const scale = 10 ** minor
  const toArs = (raw) => {
    const n = Number(raw || 0)
    return n > 0 ? Math.round(n / scale) : 0
  }

  const single = toArs(prices?.price)
  const minAmt = toArs(prices?.price_range?.min_amount)
  const maxAmt = toArs(prices?.price_range?.max_amount)
  const allowSec = supportsSecondary(platform)

  const termsText = (attributes || [])
    .flatMap(a => a.terms || [])
    .map(t => String(t.name || t.slug || '').toLowerCase())
    .join(' ')

  if (maxAmt > minAmt && minAmt > 100 && allowSec) {
    return { costPrimary: maxAmt, costSecondary: minAmt }
  }
  if (single > 100 && allowSec && termsText.includes('secund') && !termsText.includes('primar')) {
    return { costPrimary: 0, costSecondary: single }
  }
  const bestPrimary = maxAmt || single
  return { costPrimary: bestPrimary, costSecondary: 0 }
}

async function runPool(items, concurrency, fn) {
  const results = []
  let idx = 0
  async function worker() {
    while (idx < items.length) {
      const current = idx++
      try {
        const res = await fn(items[current], current)
        if (res !== undefined) results.push(res)
      } catch {}
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
  await Promise.all(workers)
  return results
}

function parseDgsProductsFromScript(jsText = '') {
  const assignMatch = String(jsText || '').match(/\bDGS_PRODUCTS\s*=\s*/)
  if (!assignMatch) return []
  const startSearch = assignMatch.index + assignMatch[0].length
  const bracketStart = jsText.indexOf('[', startSearch)
  if (bracketStart === -1) return []

  let depth = 0
  let inString = false
  let quoteChar = ''
  let escaped = false
  let endIndex = -1

  for (let i = bracketStart; i < jsText.length; i++) {
    const ch = jsText[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (inString) {
      if (ch === '\\') escaped = true
      else if (ch === quoteChar) inString = false
      continue
    }
    if (ch === '"' || ch === "'") {
      inString = true
      quoteChar = ch
      continue
    }
    if (ch === '[') depth++
    else if (ch === ']') {
      depth--
      if (depth === 0) {
        endIndex = i
        break
      }
    }
  }

  if (endIndex === -1) return []
  const rawArraySlice = jsText.slice(bracketStart, endIndex + 1)
  try {
    const parsed = JSON.parse(rawArraySlice)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    // Fallback seguro para trailing commas sin usar eval/Function
    const normalized = rawArraySlice.replace(/,\s*([}\]])/g, '$1')
    try {
      const parsed = JSON.parse(normalized)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
}

/**
 * 1. Digital Games Shop — 14.200+ juegos PS5 / PS4 / PS3 + Vulcan CDN PS Store
 */
async function scrapeDigitalGamesShop() {
  log('Descargando catálogo completo de Digital Games Shop (modo no invasivo)...')
  try {
    const res = await politeFetch('https://digitalgamesshop.ar/catalog-snapshot.js', {
      minDelayMs: 500,
      timeoutMs: 25000,
      useConditionalCache: true
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const jsText = await res.text()

    const rawList = parseDgsProductsFromScript(jsText)

    const psCatalog = []
    const psImageMap = new Map()

    rawList.forEach(p => {
      const isArr = Array.isArray(p)
      const title = sanitizeBrokenEncodingTitle(isArr ? p[1] : (p.title || ''))
      const platform = isArr ? p[2] : (p.platform || 'PS5')
      const costPrimary = Number(isArr ? p[3] : (p.price || 0))
      const rawSec = Number(isArr ? p[4] : (p.secondaryPrice || 0))
      let rawImg = isArr ? p[5] : (p.image || '')

      if (!title || costPrimary <= 100 || isPhysicalHardwareOrAccessory(title)) return

      let officialPsImage = rawImg
      if (officialPsImage && officialPsImage.includes('vulcan/')) {
        const idx = officialPsImage.indexOf('vulcan/')
        const pathPart = officialPsImage.slice(idx).split('?')[0]
        officialPsImage = `https://image.api.playstation.com/${pathPart}?w=800`
      } else if (!officialPsImage || !officialPsImage.startsWith('http')) {
        officialPsImage = FALLBACK_IMAGE
      }

      const norm = cleanTitleNormalization(title)
      if (!norm) return
      if (officialPsImage.includes('playstation.com') && !psImageMap.has(norm)) {
        psImageMap.set(norm, officialPsImage)
      }

      const allowSec = supportsSecondary(platform, title)
      const costSecondary = allowSec ? (rawSec > 0 ? rawSec : Math.round(costPrimary * 0.55)) : 0

      psCatalog.push({
        source: 'digitalgamesshop',
        title,
        norm,
        bucket: getPlatformBucket(platform, title),
        platform: platform || 'PS5',
        costPrimary,
        costSecondary,
        image: officialPsImage
      })
    })

    log(`✓ Digital Games Shop: ${psCatalog.length} títulos descargados y ${psImageMap.size} portadas Vulcan`)
    return { catalog: psCatalog, imageMap: psImageMap }
  } catch (err) {
    log(`Advertencia DGS: ${err.message}`)
    return { catalog: [], imageMap: new Map() }
  }
}

/**
 * 2. Argentina Play — Paginación secuencial no invasiva TiendaNube (?results_only=true&limit=48)
 */
async function scrapeArgentinaPlay({ catFilter = null } = {}) {
  log(`Scrapeando Argentina Play de forma no invasiva (cat=${catFilter || 'ALL'})...`)
  const categories = catFilter
    ? ARGPLAY_SCRAPE_CATEGORIES.filter(c => c.slug === catFilter)
    : ARGPLAY_SCRAPE_CATEGORIES

  const mergedByKey = new Map()
  let blockedHttpStatus = 0

  const parseArgPlayPage = (rawBody, cat) => {
    let html = rawBody
    if (typeof rawBody === 'string' && rawBody.trim().startsWith('{')) {
      try {
        const parsedJson = JSON.parse(rawBody)
        if (typeof parsedJson?.html === 'string') html = parsedJson.html
      } catch {}
    }
    const blocks = html.split('js-item-product')
    if (blocks.length <= 1) return { pageSig: '', items: [] }

    let pageSig = ''
    const extracted = []
    for (let i = 1; i < blocks.length; i++) {
      const b = blocks[i]
      const hrefRaw = b.match(/href="(https:\/\/www\.argentinaplay\.com\.ar\/productos\/[^"]+)"/i)?.[1] || ''
      const href = hrefRaw.split('?')[0]
      if (!href) continue
      if (i === 1) pageSig = href

      const rawTitle = sanitizeBrokenEncodingTitle(
        b.match(/js-item-name[^>]*>([\s\S]*?)<\/(?:div|span|a)>/i)?.[1]?.replace(/<[^>]+>/g, '')
        || b.match(/title="([^"]+)"/i)?.[1]
        || ''
      )
      if (!rawTitle || isPhysicalHardwareOrAccessory(rawTitle, href)) continue

      const priceStr = b.match(/js-price-display[^>]*>([\s\S]*?)<\/(?:span|div)>/i)?.[1]
        || b.match(/\$[\d.]+(?:,\d{2})?/)?.[0]
        || ''
      const price = parseArsPrice(priceStr)
      if (price <= 100) continue

      let img = b.match(/data-srcset="([^",\s]+)/i)?.[1]
        || b.match(/srcset="([^",\s]+)/i)?.[1]
        || b.match(/data-src="([^"]+)"/i)?.[1]
        || b.match(/src="(https?:\/\/[^"]+|\/\/acdn[^"]+)"/i)?.[1]
        || ''
      if (img.startsWith('//')) img = `https:${img}`

      const isSecondary = /\bsecundari[oa]\b/i.test(rawTitle) || /secundari[oa]/i.test(href)
      const cleanDisplayTitle = stripTitleNoiseForMatch(rawTitle) || rawTitle
      const norm = cleanTitleNormalization(cleanDisplayTitle)
      if (!norm) continue

      extracted.push({
        rawTitle,
        cleanDisplayTitle,
        norm,
        href,
        img,
        price,
        isSecondary,
        platform: cat.platform,
        storeHints: [cat.slug, cat.categoryHint || ''].filter(Boolean)
      })
    }
    return { pageSig, items: extracted }
  }

  for (const cat of categories) {
    if (defaultPoliteScheduler.isCircuitOpen('https://www.argentinaplay.com.ar/')) break
    let prevSig = ''
    for (let page = 1; page <= 40; page++) {
      const url = `https://www.argentinaplay.com.ar/${cat.slug}/page/${page}/?results_only=true&limit=48`
      try {
        const res = await politeFetch(url, { minDelayMs: 480, jitterMs: 140, timeoutMs: 12000 })
        if (!res.ok) {
          if (res.status === 403 || res.status === 429 || res.status === 503 || res.circuitOpen) {
            blockedHttpStatus = res.status || 429
          }
          break
        }
        const html = await res.text()
        const parsed = parseArgPlayPage(html, cat)
        if (!parsed.pageSig || parsed.pageSig === prevSig || parsed.items.length === 0) break
        prevSig = parsed.pageSig

        parsed.items.forEach(item => {
          const bucket = getPlatformBucket(item.platform, item.cleanDisplayTitle)
          const key = `${bucket}::${item.norm}`
          const existing = mergedByKey.get(key) || {
            source: 'argentinaplay',
            title: item.cleanDisplayTitle,
            norm: item.norm,
            bucket,
            platform: item.platform,
            storeHints: item.storeHints,
            costPrimary: 0,
            costSecondary: 0,
            url: item.href,
            image: item.img
          }
          if (item.isSecondary && supportsSecondary(item.platform, item.cleanDisplayTitle)) {
            existing.costSecondary = Math.max(existing.costSecondary || 0, item.price)
          } else {
            existing.costPrimary = Math.max(existing.costPrimary || 0, item.price)
            existing.url = item.href
            if (item.img) existing.image = item.img
          }
          mergedByKey.set(key, existing)
        })
      } catch (e) {
        log(`Fallo suave Argentina Play (${cat.slug} p${page}): ${e.message}`)
        break
      }
    }
  }

  const results = Array.from(mergedByKey.values()).filter(x => x.costPrimary > 0 || x.costSecondary > 0)
  results._blockedHttpStatus = results.length === 0 ? blockedHttpStatus : 0
  log(`✓ Argentina Play: ${results.length} títulos consolidados (Primaria/Secundaria)`)
  return results
}

/**
 * 3. Juegos Digitales Argentina — Paginación secuencial no invasiva con circuit breaker anti-bloqueo
 */
async function scrapeJuegosDigitalesArgentina({ catFilter = null, pageStart = 0, pageLimit = 0 } = {}) {
  log(`Scrapeando JDA de forma no invasiva (cat=${catFilter || 'ALL'}, start=${pageStart}, limit=${pageLimit || 'ALL'})...`)
  const categoryMeta = [
    { slug: 'juegos-digitales-ps5', platform: 'PS5' },
    { slug: 'juegos-digitales-ps4', platform: 'PS4' },
    { slug: 'juegos-digitales-ps3', platform: 'PS3' },
    { slug: 'nintendo-switch', platform: 'Nintendo Switch' },
    { slug: 'nintendo-switch-2', platform: 'Nintendo Switch 2' },
    { slug: 'xbox', platform: 'Xbox' },
    { slug: 'membresias', platform: 'PS4 / PS5', categoryHint: 'Membresías' }
  ]

  const categories = catFilter
    ? categoryMeta.filter(c => c.slug === catFilter)
    : categoryMeta

  const mergedByKey = new Map()
  let totalPagesAvailable = 0
  let blockedHttpStatus = 0

  const parseJdaPageHtml = (html, cat) => {
    const blocks = html.split(/<div[^>]*class="[^"]*\bproduct-col\b[^"]*"/i)
    const extracted = []
    for (let i = 1; i < blocks.length; i++) {
      const b = blocks[i]
      const url = b.match(/href="(https?:\/\/juegosdigitalesargentina\.com\/productos\/[^"]+)"/i)?.[1] || ''
      const rawTitle = sanitizeBrokenEncodingTitle(b.match(/<h4[^>]*class="[^"]*\bnombre\b[^"]*"[^>]*>([\s\S]*?)<\/h4>/i)?.[1]?.replace(/<[^>]+>/g, '') || '')
      if (!url || !rawTitle || isPhysicalHardwareOrAccessory(rawTitle, url)) continue

      const priceMatch = b.match(/st-new-price[^>]*>([\s\S]*?)<\/div>/i)?.[1] || b.match(/price-new[^>]*>([\s\S]*?)<\/div>/i)?.[1] || b.match(/\$[^<]{1,25}ARS/i)?.[0] || ''
      const price = parseJdaPrice(priceMatch)
      if (price <= 100) continue

      const imgRaw = b.match(/class="image"[\s\S]{0,350}?(?:data-src|src)="([^"]+)"/i)?.[1]
        || b.match(/src="(https?:\/\/juegosdigitalesargentina\.com\/files\/images\/(?:thumbs\/productos_|productos\/)[^"]+)"/i)?.[1]
        || ''
      const img = imgRaw.startsWith('http') ? imgRaw : (imgRaw ? `https://juegosdigitalesargentina.com/${imgRaw.replace(/^\/+/, '')}` : '')

      let platform = cat.platform
      if (/switch\s*2/i.test(rawTitle)) platform = 'Nintendo Switch 2'
      else if (/xbox/i.test(rawTitle)) platform = 'Xbox'

      const isSec = /\bsecundari[oa]\b/i.test(rawTitle) || /secundari[oa]/i.test(url)
      const cleanTitle = stripTitleNoiseForMatch(rawTitle) || rawTitle
      const norm = cleanTitleNormalization(cleanTitle)
      if (!norm) continue

      extracted.push({
        title: cleanTitle,
        norm,
        platform,
        price,
        isSec,
        url,
        img,
        storeHints: [cat.slug, cat.categoryHint || ''].filter(Boolean)
      })
    }
    return extracted
  }

  const upsertJda = (item) => {
    const bucket = getPlatformBucket(item.platform, item.title)
    const key = `${bucket}::${item.norm}`
    const existing = mergedByKey.get(key) || {
      source: 'juegosdigitalesargentina',
      title: item.title,
      norm: item.norm,
      bucket,
      platform: item.platform,
      storeHints: item.storeHints,
      costPrimary: 0,
      costSecondary: 0,
      url: item.url,
      image: item.img
    }
    if (item.isSec && supportsSecondary(item.platform, item.title)) {
      existing.costSecondary = Math.max(existing.costSecondary || 0, item.price)
    } else {
      existing.costPrimary = Math.max(existing.costPrimary || 0, item.price)
      if (item.img && !existing.image) existing.image = item.img
    }
    mergedByKey.set(key, existing)
  }

  for (const cat of categories) {
    if (defaultPoliteScheduler.isCircuitOpen('https://juegosdigitalesargentina.com/')) {
      blockedHttpStatus = defaultPoliteScheduler.getBlockedStatus('https://juegosdigitalesargentina.com/') || 504
      break
    }
    try {
      const baseUrl = `https://juegosdigitalesargentina.com/categorias/${cat.slug}`
      const res0 = await politeFetch(baseUrl, { minDelayMs: 700, jitterMs: 250, timeoutMs: 12000 })
      if (!res0.ok) {
        if (res0.status === 403 || res0.status === 503 || res0.status === 429 || res0.circuitOpen) {
          blockedHttpStatus = res0.status || 429
          break
        }
        continue
      }
      const html0 = await res0.text()
      if (!html0.includes('product-col') && /Just a moment|cf-browser-verification|Attention Required|Cloudflare/i.test(html0)) {
        blockedHttpStatus = 403
        break
      }
      if (pageStart === 0) {
        parseJdaPageHtml(html0, cat).forEach(upsertJda)
      }

      const offsets = [...html0.matchAll(new RegExp(`/categorias/${cat.slug}/(\\d+)`, 'gi'))].map(m => Number(m[1]))
      const maxOffset = offsets.length ? Math.max(...offsets) : 0
      const allOffsets = [0]
      for (let off = 24; off <= maxOffset; off += 24) {
        allOffsets.push(off)
      }
      totalPagesAvailable += allOffsets.length

      let targetOffsets = allOffsets.slice(1)
      if (pageLimit > 0) {
        const end = pageStart + pageLimit
        targetOffsets = allOffsets.slice(Math.max(1, pageStart), end)
      }

      for (const off of targetOffsets) {
        if (defaultPoliteScheduler.isCircuitOpen('https://juegosdigitalesargentina.com/')) {
          blockedHttpStatus = defaultPoliteScheduler.getBlockedStatus('https://juegosdigitalesargentina.com/') || 504
          break
        }
        const res = await politeFetch(`${baseUrl}/${off}`, { minDelayMs: 680, jitterMs: 220, timeoutMs: 11000 })
        if (!res.ok) {
          if (res.status === 403 || res.status === 429 || res.status === 503 || res.circuitOpen) {
            blockedHttpStatus = res.status || 429
          }
          break
        }
        const html = await res.text()
        parseJdaPageHtml(html, cat).forEach(upsertJda)
      }
    } catch (e) {
      log(`Fallo suave JDA (${cat.slug}): ${e.message}`)
      if (defaultPoliteScheduler.isCircuitOpen('https://juegosdigitalesargentina.com/')) {
        blockedHttpStatus = defaultPoliteScheduler.getBlockedStatus('https://juegosdigitalesargentina.com/') || 504
        break
      }
    }
  }

  const results = Array.from(mergedByKey.values()).filter(x => x.costPrimary > 0 || x.costSecondary > 0)
  log(`✓ Juegos Digitales Argentina: ${results.length} títulos extraídos (${totalPagesAvailable} pág. totales${blockedHttpStatus ? `, pausa protección HTTP ${blockedHttpStatus}` : ''})`)
  results._totalPagesAvailable = totalPagesAvailable
  results._blockedHttpStatus = results.length === 0 ? blockedHttpStatus : 0
  return results
}

/**
 * 4. Tu Tienda Gamer — Paginación secuencial 1-a-1 /v4/product/category (con Cookie + CSRF, incluye ps-plus)
 */
async function scrapeTuTiendaGamer({ catFilter = null } = {}) {
  log(`Scrapeando Tu Tienda Gamer de forma no invasiva (cat=${catFilter || 'ALL'})...`)
  const allCategories = [
    { slug: 'juegos-ps5', platform: 'PS5' },
    { slug: 'juegos-ps4', platform: 'PS4' },
    { slug: 'juegos-ps3', platform: 'PS3' },
    { slug: 'juegos-xbox', platform: 'Xbox' },
    { slug: 'xbox-series-x-s', platform: 'Xbox Series X|S' },
    { slug: 'juegos-pc', platform: 'PC' },
    { slug: 'nintendo-switch', platform: 'Nintendo Switch' },
    { slug: 'ps-plus', platform: 'PS4 / PS5', categoryHint: 'Membresías' }
  ]
  const baseCategories = catFilter
    ? allCategories.filter(c => c.slug === catFilter)
    : allCategories

  const gamesMap = new Map()
  let blockedHttpStatus = 0

  for (const cat of baseCategories) {
    if (defaultPoliteScheduler.isCircuitOpen('https://tutiendagamer.com.ar/')) {
      blockedHttpStatus = defaultPoliteScheduler.getBlockedStatus('https://tutiendagamer.com.ar/') || 429
      break
    }
    const catUrl = `https://tutiendagamer.com.ar/${cat.slug}`
    try {
      const res1 = await politeFetch(catUrl, { minDelayMs: 550, jitterMs: 180, timeoutMs: 12000 })
      if (!res1.ok) {
        if (res1.status === 403 || res1.status === 429 || res1.status === 503 || res1.circuitOpen) {
          blockedHttpStatus = res1.status || 429
          break
        }
        continue
      }
      const setCookies = typeof res1.headers?.getSetCookie === 'function' ? res1.headers.getSetCookie() : []
      const cookieHeader = setCookies.map(c => c.split(';')[0]).join('; ')
      const html = await res1.text()
      const csrf = html.match(/name="csrf-token"\s+content="([^"]+)"/i)?.[1]
        || html.match(/csrf_token\s*=\s*['"]([^'"]+)['"]/i)?.[1]
        || ''
      const idsMatch = html.match(/var\s+ids\s*=\s*(\[[^\]]+\])/i)?.[1]
      if (!idsMatch) continue
      const idsArr = JSON.parse(idsMatch)
      const qs = idsArr.map(id => `filter_categories[]=${id}`).join('&')

      for (let pNum = 0; pNum < 80; pNum++) {
        if (defaultPoliteScheduler.isCircuitOpen('https://tutiendagamer.com.ar/')) break
        const apiRes = await politeFetch(`https://tutiendagamer.com.ar/v4/product/category?filter_page=${pNum}&filter_order=4&${qs}`, {
          minDelayMs: 480,
          jitterMs: 140,
          timeoutMs: 12000,
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            'X-CSRF-TOKEN': csrf,
            'Cookie': cookieHeader,
            'Referer': catUrl
          }
        })
        if (!apiRes.ok) {
          if (apiRes.status === 403 || apiRes.status === 429 || apiRes.circuitOpen) blockedHttpStatus = apiRes.status || 429
          break
        }
        const payload = await apiRes.json().catch(() => null)
        const items = Array.isArray(payload?.data) ? payload.data : []
        if (items.length === 0) break

        items.forEach(item => {
          if (item.p_desactivado) return
          const rawTitle = sanitizeBrokenEncodingTitle(item.p_nombre || '')
          const slug = String(item.p_link || '').trim()
          const prodUrl = slug ? `https://tutiendagamer.com.ar/${cat.slug}/${slug}` : catUrl
          if (!rawTitle || isPhysicalHardwareOrAccessory(rawTitle, prodUrl)) return

          let pricePrimary = (item.p_oferta === 1 && Number(item.p_precio_oferta) > 0)
            ? Number(item.p_precio_oferta)
            : Number(item.p_precio || 0)
          let priceSecondary = 0

          if (Array.isArray(item.stock)) {
            item.stock.forEach(s => {
              const sPrice = (s.s_oferta === 1 && Number(s.s_precio_oferta) > 0) ? Number(s.s_precio_oferta) : Number(s.s_precio || 0)
              const attrStr = JSON.stringify(s.valoratributo || '').toLowerCase()
              if (sPrice > 100 && attrStr.includes('secundar') && supportsSecondary(cat.platform, rawTitle)) {
                priceSecondary = priceSecondary ? Math.min(priceSecondary, sPrice) : sPrice
              } else if (sPrice > 100 && attrStr.includes('primar')) {
                pricePrimary = sPrice
              }
            })
          }

          if (pricePrimary <= 100) return

          const imgPath = item.imagenes?.[0]?.i_link || ''
          const img = imgPath
            ? (imgPath.startsWith('http') ? imgPath : `https://d22fxaf9t8d39k.cloudfront.net/${imgPath}`)
            : ''

          const cleanTitle = stripTitleNoiseForMatch(rawTitle) || rawTitle
          const norm = cleanTitleNormalization(cleanTitle)
          if (!norm) return
          const bucket = getPlatformBucket(cat.platform, cleanTitle)
          const mapKey = `${bucket}::${norm}`

          if (!gamesMap.has(mapKey)) {
            gamesMap.set(mapKey, {
              source: 'tutiendagamer',
              title: cleanTitle,
              norm,
              bucket,
              platform: cat.platform,
              storeHints: [cat.slug, cat.categoryHint || ''].filter(Boolean),
              costPrimary: pricePrimary,
              costSecondary: priceSecondary,
              url: prodUrl,
              image: img
            })
          }
        })
      }
    } catch (e) {
      log(`Fallo suave TTG (${cat.slug}): ${e.message}`)
    }
  }

  const games = Array.from(gamesMap.values())
  games._blockedHttpStatus = games.length === 0 ? blockedHttpStatus : 0
  log(`✓ Tu Tienda Gamer: ${games.length} juegos digitales extraídos sin accesorios`)
  return games
}

/**
 * 5. Fusion Games — API oficial WooCommerce Store (secuencial suave + price_range Primaria/Secundaria + categorías reales)
 */
async function scrapeFusionGames({ catFilter = null } = {}) {
  log(`Scrapeando Fusion Games vía API WooCommerce no invasiva (cat=${catFilter || 'ALL'})...`)
  const gamesMap = new Map()
  let blockedHttpStatus = 0

  try {
    const catParam = catFilter ? `&category=${encodeURIComponent(catFilter)}` : ''
    const firstUrl = `https://fusiongames.com.ar/wp-json/wc/store/v1/products?per_page=100&page=1${catParam}`
    const first = await politeFetch(firstUrl, { minDelayMs: 500, jitterMs: 150, timeoutMs: 15000 })
    if (!first.ok) {
      blockedHttpStatus = first.status || 0
      throw new Error(`HTTP ${first.status}`)
    }
    const totalPages = Math.min(25, Math.max(1, Number(first.headers?.get?.('x-wp-totalpages')) || 1))

    const processPageItems = (list) => {
      if (!Array.isArray(list)) return
      list.forEach(item => {
        const rawTitle = sanitizeBrokenEncodingTitle(item.name || '')
        const url = item.permalink || ''
        if (!rawTitle || isPhysicalHardwareOrAccessory(rawTitle, url)) return

        const catsList = Array.isArray(item.categories) ? item.categories : []
        const catSlugs = catsList.map(c => String(c.slug || '').toLowerCase()).filter(Boolean)
        const catsText = catsList.map(c => `${c.slug} ${c.name}`).join(' ').toLowerCase()

        let platform = 'PS4 / PS5'
        if (catsText.includes('ps3') && !catsText.includes('ps4') && !catsText.includes('ps5')) platform = 'PS3'
        else if (catsText.includes('ps5') && !catsText.includes('ps4')) platform = 'PS5'
        else if (catsText.includes('ps4') && !catsText.includes('ps5')) platform = 'PS4'
        else if (/\bPS5\b/i.test(rawTitle) && !/\bPS4\b/i.test(rawTitle)) platform = 'PS5'
        else if (/\bPS4\b/i.test(rawTitle) && !/\bPS5\b/i.test(rawTitle)) platform = 'PS4'
        else if (/\bPS3\b/i.test(rawTitle)) platform = 'PS3'
        else if (catFilter && FUSION_SCRAPE_CATEGORY_HINTS[catFilter]) platform = FUSION_SCRAPE_CATEGORY_HINTS[catFilter]

        // Extraer Primaria = max_amount y Secundaria = min_amount cuando WooCommerce es producto variable
        const { costPrimary, costSecondary } = extractWcPrices(item.prices, platform, item.attributes)
        if (costPrimary <= 100 && costSecondary <= 100) return

        const cleanTitle = stripTitleNoiseForMatch(rawTitle) || rawTitle
        const norm = cleanTitleNormalization(cleanTitle)
        if (!norm) return
        const bucket = getPlatformBucket(platform, cleanTitle)
        const key = `${bucket}::${norm}`

        const prev = gamesMap.get(key)
        if (!prev) {
          gamesMap.set(key, {
            source: 'fusiongames',
            title: cleanTitle,
            norm,
            bucket,
            platform,
            storeHints: catSlugs,
            costPrimary,
            costSecondary,
            url,
            image: item.images?.[0]?.src || ''
          })
        } else {
          if (costPrimary > prev.costPrimary) prev.costPrimary = costPrimary
          if (costSecondary > prev.costSecondary) prev.costSecondary = costSecondary
          if (prev.platform !== platform && prev.bucket === 'ps') prev.platform = 'PS4 / PS5'
        }
      })
    }

    processPageItems(await first.json())

    for (let page = 2; page <= totalPages; page++) {
      if (defaultPoliteScheduler.isCircuitOpen('https://fusiongames.com.ar/')) break
      const r = await politeFetch(`https://fusiongames.com.ar/wp-json/wc/store/v1/products?per_page=100&page=${page}${catParam}`, {
        minDelayMs: 520,
        jitterMs: 150,
        timeoutMs: 15000
      })
      if (!r.ok) {
        if (r.status === 403 || r.status === 429 || r.circuitOpen) blockedHttpStatus = r.status || 429
        break
      }
      processPageItems(await r.json())
    }
  } catch (e) {
    log(`Advertencia Fusion Games: ${e.message}`)
  }

  const games = Array.from(gamesMap.values())
  games._blockedHttpStatus = games.length === 0 ? blockedHttpStatus : 0
  log(`✓ Fusion Games: ${games.length} videojuegos con Primaria/Secundaria extraídos`)
  return games
}

/**
 * 6. Pixeleros (https://pixeleros.com.ar/) — API Pública JSON & Ofertas Activas
 */
async function scrapePixeleros(psImageMap) {
  log('Scrapeando catálogo y ofertas activas de Pixeleros vía API oficial (1 consulta)...')
  try {
    const res = await politeFetch('https://pixeleros.com.ar/api_public/catalogo.php?limit=5000', {
      minDelayMs: 450,
      timeoutMs: 20000
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const json = await res.json()
    const data = json.data || []
    const results = []

    data.forEach((p, idx) => {
      const rawTitle = sanitizeBrokenEncodingTitle(p.nombre || '')
      if (!rawTitle || isPhysicalHardwareOrAccessory(rawTitle)) return

      const plat = (p.plataforma || '').toLowerCase()
      let platform = 'PS4 / PS5'
      if (plat === 'ps5') platform = 'PS5'
      else if (plat === 'ps4' && p.solo_ps4) platform = 'PS4'
      else if (plat === 'ps3') platform = 'PS3'
      else if (plat.includes('xbox')) platform = 'Xbox'
      else if (plat.includes('switch')) platform = 'Nintendo Switch'
      else if (plat.includes('pc')) platform = 'PC'

      const cPri = Number(p.precio_primaria_final || p.precio_primaria || 0)
      const cSec = Number(p.precio_secundaria_final || p.precio_secundaria || 0)
      if (cPri <= 0 && cSec <= 0) return

      const norm = cleanTitleNormalization(rawTitle)
      if (!norm) return

      const isBlackFriday = Boolean(p.en_oferta || p.remate || (p.precios?.primaria?.oferta_pct > 0))
      const offerPct = p.precios?.primaria?.oferta_pct || (isBlackFriday ? 25 : 0)
      const bestImage = p.imagen || psImageMap?.get(norm) || FALLBACK_IMAGE

      results.push({
        id: `GAME-PIX-${p.id || idx + 1}`,
        source: 'pixeleros',
        title: rawTitle,
        norm,
        bucket: getPlatformBucket(platform, rawTitle),
        platform,
        storeHints: p.genero ? [p.genero] : [],
        costPrimary: cPri,
        costSecondary: cSec || (supportsSecondary(platform, rawTitle) ? Math.round(cPri * 0.55) : 0),
        isBlackFriday,
        offerPct,
        stock: p.stock ? `${p.stock.primaria_ps5 || 0} PS5 / ${p.stock.secundaria || 0} Sec` : 'Inmediato',
        url: 'https://pixeleros.com.ar/',
        image: bestImage
      })
    })

    log(`✓ Pixeleros: ${results.length} videojuegos extraídos (${results.filter(r => r.isBlackFriday).length} en oferta)`)
    return results
  } catch (e) {
    log(`Advertencia Pixeleros: ${e.message}`)
    return []
  }
}

/**
 * 7. Pale Games (https://palegames.mitiendanube.com/) — Categorías TiendaNube ligeras (?results_only=true&limit=48)
 */
async function scrapePaleGames(psImageMap, { catFilter = null } = {}) {
  log(`Scrapeando Pale Games por categorías ligeras de forma no invasiva (cat=${catFilter || 'ALL'})...`)
  const categories = catFilter
    ? PALEGAMES_SCRAPE_CATEGORIES.filter(c => c.slug === catFilter)
    : PALEGAMES_SCRAPE_CATEGORIES

  const mergedByKey = new Map()
  let blockedHttpStatus = 0

  const parsePalePage = (rawBody, cat) => {
    let html = rawBody
    if (typeof rawBody === 'string' && rawBody.trim().startsWith('{')) {
      try {
        const parsedJson = JSON.parse(rawBody)
        if (typeof parsedJson?.html === 'string') html = parsedJson.html
      } catch {}
    }
    const blocks = html.split('js-item-product')
    if (blocks.length <= 1) return { pageSig: '', items: [] }

    let pageSig = ''
    const extracted = []

    for (let i = 1; i < blocks.length; i++) {
      const b = blocks[i]
      const rawHref = b.match(/href="(https:\/\/palegames\.mitiendanube\.com\/productos\/[^"]+)"/i)?.[1]
        || b.match(/href="(\/productos\/[^"]+)"/i)?.[1]
        || ''
      const prodUrl = (rawHref.startsWith('/') ? `https://palegames.mitiendanube.com${rawHref}` : rawHref).split('?')[0]
      if (!prodUrl) continue
      if (i === 1) pageSig = prodUrl

      const rawTitle = sanitizeBrokenEncodingTitle(
        b.match(/js-item-name[^>]*>([\s\S]*?)<\/(?:div|span|a)>/i)?.[1]?.replace(/<[^>]+>/g, '')
        || b.match(/title="([^"]{3,})"/i)?.[1]
        || ''
      )
      if (!rawTitle || isPhysicalHardwareOrAccessory(rawTitle, prodUrl)) continue

      let cPri = 0
      let cSec = 0
      let variantImg = ''
      const variantsAttr = b.match(/data-variants="([^"]+)"/i)?.[1]
      if (variantsAttr) {
        try {
          const variants = JSON.parse(decodeHtmlEntities(variantsAttr))
          if (Array.isArray(variants) && variants.length > 0) {
            variantImg = variants.find(v => v?.image_url)?.image_url || ''
            variants.forEach(v => {
              const vp = Number(v.promotional_price_number || v.price_number || 0)
              if (vp <= 100) return
              const optText = `${v.option0 || ''} ${v.option1 || ''} ${v.option2 || ''}`.toLowerCase()
              if (optText.includes('secund') && supportsSecondary(cat.platform, rawTitle)) {
                cSec = cSec ? Math.min(cSec, vp) : vp
              } else if (optText.includes('primar')) {
                cPri = Math.max(cPri, vp)
              }
            })
            if (cPri === 0 && cSec === 0) {
              const p0 = Number(variants[0]?.price_number || 0)
              const p1 = Number(variants[1]?.price_number || 0)
              if (variants.length >= 2 && p0 > 0 && p1 > 0 && p0 !== p1 && supportsSecondary(cat.platform, rawTitle)) {
                cPri = Math.max(p0, p1)
                cSec = Math.min(p0, p1)
              } else {
                cPri = p0
              }
            }
          }
        } catch {}
      }
      if (cPri <= 100) {
        const priceStr = b.match(/js-price-display[^>]*>([\s\S]*?)<\/(?:span|div)>/i)?.[1] || ''
        cPri = parseArsPrice(priceStr)
      }
      if (cPri <= 100 && cSec <= 100) continue

      let platform = cat.platform || 'PS4 / PS5'
      if (/\bPS5\b/i.test(rawTitle) && !/\bPS4\b/i.test(rawTitle)) platform = 'PS5'
      else if (/\bPS4\b/i.test(rawTitle) && !/\bPS5\b/i.test(rawTitle)) platform = 'PS4'
      else if (/\bPS3\b/i.test(rawTitle)) platform = 'PS3'
      else if (/\bPS4\b/i.test(rawTitle) && /\bPS5\b/i.test(rawTitle)) platform = 'PS4 / PS5'

      const cleanTitle = stripTitleNoiseForMatch(rawTitle) || rawTitle
      const norm = cleanTitleNormalization(cleanTitle)
      if (!norm) continue

      let rawImg = b.match(/data-srcset="([^",\s]+)/i)?.[1]
        || b.match(/srcset="([^",\s]+)/i)?.[1]
        || b.match(/data-src="([^"]+)"/i)?.[1]
        || b.match(/src="(https?:\/\/[^"]+|\/\/acdn[^"]+|\/\/dcdn[^"]+)"/i)?.[1]
        || variantImg
        || ''
      if (rawImg.startsWith('//')) rawImg = `https:${rawImg}`
      const bestImage = rawImg.startsWith('http') ? rawImg : (psImageMap?.get(norm) || FALLBACK_IMAGE)

      extracted.push({
        title: cleanTitle,
        norm,
        platform,
        costPrimary: cPri,
        costSecondary: cSec || (supportsSecondary(platform, cleanTitle) ? Math.round(cPri * 0.55) : 0),
        isBlackFriday: Boolean(cat.isOffer),
        offerPct: cat.isOffer ? 25 : 0,
        url: prodUrl,
        image: bestImage,
        storeHints: [cat.slug, cat.categoryHint || ''].filter(Boolean)
      })
    }

    return { pageSig, items: extracted }
  }

  for (const cat of categories) {
    if (defaultPoliteScheduler.isCircuitOpen('https://palegames.mitiendanube.com/')) break
    let prevSig = ''
    for (let page = 1; page <= 12; page++) {
      try {
        const res = await politeFetch(`https://palegames.mitiendanube.com/${cat.slug}/?results_only=true&limit=48&page=${page}`, {
          minDelayMs: 520,
          jitterMs: 160,
          timeoutMs: 12000
        })
        if (!res.ok) {
          if (res.status === 403 || res.status === 429 || res.circuitOpen) blockedHttpStatus = res.status || 429
          break
        }
        const html = await res.text()
        const parsed = parsePalePage(html, cat)
        if (!parsed.pageSig || parsed.pageSig === prevSig || parsed.items.length === 0) break
        prevSig = parsed.pageSig

        parsed.items.forEach(item => {
          const bucket = getPlatformBucket(item.platform, item.title)
          const key = `${bucket}::${item.norm}`
          const existing = mergedByKey.get(key)
          if (!existing) {
            mergedByKey.set(key, {
              id: `GAME-PALE-${mergedByKey.size + 1}`,
              source: 'palegames',
              bucket,
              ...item
            })
          } else {
            if (item.costPrimary > existing.costPrimary) existing.costPrimary = item.costPrimary
            if (item.costSecondary > existing.costSecondary) existing.costSecondary = item.costSecondary
            if (item.isBlackFriday) {
              existing.isBlackFriday = true
              existing.offerPct = Math.max(existing.offerPct || 0, item.offerPct || 25)
            }
          }
        })
      } catch (e) {
        log(`Fallo suave Pale Games (${cat.slug} p${page}): ${e.message}`)
        break
      }
    }
  }

  const results = Array.from(mergedByKey.values())
  results._blockedHttpStatus = results.length === 0 ? blockedHttpStatus : 0
  log(`✓ Pale Games: ${results.length} videojuegos extraídos`)
  return results
}

/**
 * 8. Scraper genérico para webs personalizadas agregadas por Admin (WooCommerce / Tiendanube / Shopify)
 */
async function scrapeCustomGamingSite(customUrl, sourceKey = 'custom', sourceLabel = 'Sitio Personalizado') {
  if (!customUrl || !/^https?:\/\//i.test(customUrl)) return []
  const origin = new URL(customUrl).origin
  const results = []
  const seen = new Set()

  const addItem = (rawTitle, price, img = '', prodUrl = customUrl, isSec = false, secondaryOverride = 0) => {
    const cleanTitle = stripTitleNoiseForMatch(rawTitle) || sanitizeBrokenEncodingTitle(rawTitle)
    if (!cleanTitle || price <= 100 || isPhysicalHardwareOrAccessory(cleanTitle, prodUrl)) return
    const norm = cleanTitleNormalization(cleanTitle)
    if (!norm) return
    let platform = 'PS4 / PS5'
    if (/\bPS5\b/i.test(rawTitle)) platform = 'PS5'
    else if (/\bPS4\b/i.test(rawTitle)) platform = 'PS4'
    else if (/\bPS3\b/i.test(rawTitle)) platform = 'PS3'
    else if (/\bxbox\b/i.test(rawTitle)) platform = 'Xbox'
    else if (/\bswitch\b/i.test(rawTitle)) platform = 'Nintendo Switch'
    else if (/\b(pc|steam)\b/i.test(rawTitle)) platform = 'PC'

    const bucket = getPlatformBucket(platform, cleanTitle)
    const mapKey = `${bucket}::${norm}`
    if (seen.has(mapKey)) return
    seen.add(mapKey)

    const resolvedSec = Number(secondaryOverride) > 0
      ? Number(secondaryOverride)
      : (supportsSecondary(platform, cleanTitle) ? Math.round(price * 0.55) : 0)

    results.push({
      source: sourceKey,
      providerName: sourceLabel,
      title: cleanTitle,
      norm,
      bucket,
      platform,
      costPrimary: isSec ? 0 : price,
      costSecondary: isSec ? price : resolvedSec,
      url: prodUrl,
      image: img
    })
  }

  // 1. WooCommerce Store API v1 (no invasivo, máximo 5 páginas secuenciales)
  try {
    const parsedUrl = new URL(customUrl)
    const slugParts = parsedUrl.pathname.split('/').filter(Boolean)
    const lastSlug = slugParts[slugParts.length - 1] || ''
    const wcEndpoints = [`${origin}/wp-json/wc/store/v1/products?per_page=100&page=1`]
    if (lastSlug && !lastSlug.includes('.')) {
      wcEndpoints.unshift(`${origin}/wp-json/wc/store/v1/products?category=${encodeURIComponent(lastSlug)}&per_page=100&page=1`)
    }
    for (const ep of wcEndpoints) {
      if (defaultPoliteScheduler.isCircuitOpen(origin)) break
      const wcRes = await politeFetch(ep, {
        minDelayMs: 500,
        timeoutMs: 8000,
        softProbe: true
      }).catch(() => null)
      if (wcRes?.ok) {
        const arr = await wcRes.json().catch(() => null)
        if (Array.isArray(arr) && arr.length > 0) {
          const totalPages = Math.min(5, Math.max(1, Number(wcRes.headers?.get?.('x-wp-totalpages')) || 1))
          const processWc = (items) => {
            if (!Array.isArray(items)) return
            items.forEach(item => {
              const titleText = item.name || ''
              let inferredPlat = 'PS4 / PS5'
              if (/\bPS5\b/i.test(titleText)) inferredPlat = 'PS5'
              else if (/\bPS4\b/i.test(titleText)) inferredPlat = 'PS4'
              else if (/\bPS3\b/i.test(titleText)) inferredPlat = 'PS3'
              else if (/\bxbox\b/i.test(titleText)) inferredPlat = 'Xbox'
              else if (/\bswitch\b/i.test(titleText)) inferredPlat = 'Nintendo Switch'
              else if (/\b(pc|steam)\b/i.test(titleText)) inferredPlat = 'PC'

              const rangeExtracted = extractWcPrices(item.prices, inferredPlat, item.attributes)
              let primaryPrice = rangeExtracted.costPrimary
              let secondaryOverride = rangeExtracted.costSecondary
              const minor = Number(item.prices?.currency_minor_unit ?? 2)

              if (Array.isArray(item.variations) && item.variations.length > 0) {
                for (const v of item.variations) {
                  const vMinor = Number(v.prices?.currency_minor_unit ?? minor)
                  const vPrice = Math.round(Number(v.prices?.price || 0) / (10 ** vMinor))
                  const attrText = (v.attributes || []).map(a => `${a.name || ''} ${a.value || ''}`).join(' ').toLowerCase()
                  if (vPrice > 0 && attrText.includes('secund')) secondaryOverride = vPrice
                  else if (vPrice > 0 && attrText.includes('prim')) primaryPrice = vPrice
                }
              }
              addItem(titleText, primaryPrice, item.images?.[0]?.src || '', item.permalink || customUrl, false, secondaryOverride)
            })
          }
          processWc(arr)
          const pageBase = ep.replace(/&page=1$/, '')
          for (let p = 2; p <= totalPages; p++) {
            if (defaultPoliteScheduler.isCircuitOpen(origin)) break
            const r = await politeFetch(`${pageBase}&page=${p}`, { minDelayMs: 550, timeoutMs: 8000, softProbe: true }).catch(() => null)
            if (!r?.ok) break
            processWc(await r.json().catch(() => null))
          }
          if (results.length > 0) return results
        }
      }
    }
  } catch {}

  // 2. Shopify JSON (/products.json o /collections/<slug>/products.json)
  try {
    const parsedUrl = new URL(customUrl)
    const pathClean = parsedUrl.pathname.replace(/\/+$/, '')
    const shopifyUrls = pathClean.includes('/collections/')
      ? [`${origin}${pathClean}/products.json?limit=250`, `${origin}/products.json?limit=250`]
      : [`${origin}/products.json?limit=250`]
    for (const shUrl of shopifyUrls) {
      if (defaultPoliteScheduler.isCircuitOpen(origin)) break
      const shRes = await politeFetch(shUrl, { minDelayMs: 500, timeoutMs: 8000, softProbe: true }).catch(() => null)
      if (shRes?.ok) {
        const shData = await shRes.json().catch(() => null)
        const prods = shData?.products || []
        if (Array.isArray(prods) && prods.length > 0) {
          prods.forEach(p => {
            const variants = Array.isArray(p.variants) ? p.variants : []
            let primaryPrice = Math.round(Number(variants[0]?.price || 0))
            let secondaryOverride = 0
            variants.forEach(v => {
              const t = String(v.title || '').toLowerCase()
              const vp = Math.round(Number(v.price || 0))
              if (vp > 0 && t.includes('secund')) secondaryOverride = vp
              else if (vp > 0 && t.includes('prim')) primaryPrice = vp
            })
            addItem(p.title || '', primaryPrice, p.images?.[0]?.src || '', `${origin}/products/${p.handle || ''}`, false, secondaryOverride)
          })
          if (results.length > 0) return results
        }
      }
    }
  } catch {}

  // 3. Empretienda (/v4/product/category) y lectura HTML respetando robots.txt
  try {
    if (!defaultPoliteScheduler.isCircuitOpen(origin)) {
      const res1 = await politeFetch(customUrl, { minDelayMs: 550, timeoutMs: 10000, respectRobots: true }).catch(() => null)
      if (res1?.ok) {
        const html = await res1.text()
        const idsMatch = html.match(/var\s+ids\s*=\s*(\[[^\]]+\])/i)?.[1]
        if (idsMatch) {
          const setCookies = typeof res1.headers?.getSetCookie === 'function' ? res1.headers.getSetCookie() : []
          const cookieHeader = setCookies.map(c => c.split(';')[0]).join('; ')
          const csrf = html.match(/name="csrf-token"\s+content="([^"]+)"/i)?.[1] || ''
          const idsArr = JSON.parse(idsMatch)
          const qs = idsArr.map(id => `filter_categories[]=${id}`).join('&')
          for (let page = 0; page < 5; page++) {
            if (defaultPoliteScheduler.isCircuitOpen(origin)) break
            const apiRes = await politeFetch(`${origin}/v4/product/category?filter_page=${page}&filter_order=4&${qs}`, {
              minDelayMs: 550,
              timeoutMs: 8000,
              headers: {
                'X-Requested-With': 'XMLHttpRequest',
                'X-CSRF-TOKEN': csrf,
                'Cookie': cookieHeader,
                'Referer': customUrl
              }
            }).catch(() => null)
            if (!apiRes?.ok) break
            const payload = await apiRes.json().catch(() => null)
            const items = Array.isArray(payload?.data) ? payload.data : []
            if (items.length === 0) break
            items.forEach(item => {
              if (item.p_desactivado) return
              const pPrice = (item.p_oferta === 1 && Number(item.p_precio_oferta) > 0)
                ? Number(item.p_precio_oferta)
                : Number(item.p_precio || 0)
              const pImg = item.imagenes?.[0]?.i_ruta ? `${origin}/archivos/img_productos/${item.imagenes[0].i_ruta}` : ''
              addItem(item.p_nombre || '', pPrice, pImg, item.p_link ? `${origin}/${item.p_link}` : customUrl)
            })
          }
          if (results.length > 0) return results
        }

        // 4. JSON-LD embebido (Product / ItemList)
        const ldMatches = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)
        for (const m of ldMatches) {
          try {
            const parsed = JSON.parse(m[1])
            const nodes = Array.isArray(parsed) ? parsed : (parsed['@graph'] || [parsed])
            nodes.forEach(node => {
              const listItems = node?.itemListElement || (node?.['@type'] === 'Product' ? [node] : [])
              listItems.forEach(entry => {
                const prod = entry?.item || entry
                const price = parseArsPrice(prod?.offers?.price || prod?.offers?.[0]?.price || prod?.offers?.lowPrice || 0)
                if (prod?.name && price > 0) {
                  addItem(prod.name, price, Array.isArray(prod.image) ? prod.image[0] : (prod.image || ''), prod.url || customUrl)
                }
              })
            })
          } catch {}
        }

        // 5. TiendaNube & HTML genérico (WooCommerce HTML / <article> / .product)
        const blocks = html.split(/js-item-product|js-product-container|<li[^>]+class="[^"]*\bproduct\b|<article[^>]+class="[^"]*\bproduct|<div[^>]+class="[^"]*product-card/i)
        for (let i = 1; i < blocks.length; i++) {
          const b = blocks[i].replace(/data-variants="[^"]*"/gi, '').slice(0, 12000)
          const relHref = b.match(/href="([^"]+)"/i)?.[1]?.split('?')[0] || ''
          const href = relHref.startsWith('http') ? relHref : (relHref.startsWith('/') ? `${origin}${relHref}` : customUrl)
          const title =
            b.match(/js-item-name[^>]*>([\s\S]*?)<\/(?:div|span|a|h[234])>/i)?.[1]?.replace(/<[^>]+>/g, '') ||
            b.match(/woocommerce-loop-product__title[^>]*>([\s\S]*?)<\/h[234]>/i)?.[1]?.replace(/<[^>]+>/g, '') ||
            b.match(/<h[234][^>]*>([\s\S]*?)<\/h[234]>/i)?.[1]?.replace(/<[^>]+>/g, '') ||
            b.match(/title="([^"]{4,})"/i)?.[1] ||
            ''
          const priceStr =
            b.match(/js-price-display[^>]*>([\s\S]*?)<\/(?:span|div|p|strong|b)>/i)?.[1] ||
            b.match(/woocommerce-Price-amount[^>]*>([\s\S]*?)<\/(?:span|div|bdi|strong)>/i)?.[1] ||
            b.match(/\$\s*[\d]{1,3}(?:\.[\d]{3})+(?:,\d{1,2})?/)?.[0] ||
            ''
          const rawImg = b.match(/(?:data-src|src)="([^"]+\.(?:jpg|jpeg|png|webp)[^"]*)"/i)?.[1] || ''
          const img = rawImg.startsWith('//') ? `https:${rawImg}` : (rawImg.startsWith('/') ? `${origin}${rawImg}` : rawImg)
          addItem(title, parseArsPrice(priceStr), img, href)
        }
      }
    }
  } catch {}

  // 6. Fallback TiendaNube ?results_only=true en varias páginas (máx 3 páginas secuenciales)
  if (results.length === 0 && !defaultPoliteScheduler.isCircuitOpen(origin)) {
    try {
      for (let page = 1; page <= 3; page++) {
        if (defaultPoliteScheduler.isCircuitOpen(origin)) break
        const sep = customUrl.includes('?') ? '&' : '?'
        const tnUrl = `${customUrl.replace(/\/$/, '')}${sep}results_only=true&limit=48&page=${page}`
        const tnRes = await politeFetch(tnUrl, { minDelayMs: 600, timeoutMs: 8000, respectRobots: true }).catch(() => null)
        if (!tnRes?.ok) break
        const rawText = await tnRes.text()
        let html = rawText
        if (rawText.trim().startsWith('{')) {
          try {
            const pj = JSON.parse(rawText)
            if (typeof pj?.html === 'string') html = pj.html
          } catch {}
        }
        const blocks = html.split(/js-item-product|js-product-container/i)
        if (blocks.length <= 1) break
        for (let i = 1; i < blocks.length; i++) {
          const b = blocks[i]
          const href = b.match(/href="(https?:\/\/[^"]+)"/i)?.[1]?.split('?')[0] || customUrl
          const title = b.match(/js-item-name[^>]*>([\s\S]*?)<\/div>/i)?.[1]?.replace(/<[^>]+>/g, '') || b.match(/title="([^"]+)"/i)?.[1] || ''
          const priceStr = b.match(/js-price-display[^>]*>([\s\S]*?)<\/span>/i)?.[1] || b.match(/\$[\d.]+(?:,\d{2})?/)?.[0] || ''
          addItem(title, parseArsPrice(priceStr), b.match(/src="(https?:\/\/[^"]+)"/i)?.[1] || '', href)
        }
      }
    } catch {}
  }

  return results
}

/**
 * 6. Ofertas de escritorio .txt
 */
function parseTxtOffers(psImageMap) {
  if (!fs.existsSync(TXT_FILE)) return []
  try {
    const buf = fs.readFileSync(TXT_FILE)
    let raw = buf.toString('utf-8')
    if (raw.includes('\uFFFD')) raw = buf.toString('latin1')
    const lines = raw.split(/\r?\n/).filter(l => l.trim() && !/OFERTAS/i.test(l) && !/HASTA/i.test(l))
    const results = []

    lines.forEach((l, idx) => {
      const cleanLine = l.replace(/^[^a-zA-Z0-9]+/, '').trim()
      const priceMatch = cleanLine.match(/[-–—:\s]*\$?\s*([\d]{1,3}(?:\.[\d]{3})*(?:,[\d]+)?|[\d]{4,7})\s*$/)
      if (!priceMatch) return

      const rawNum = priceMatch[1].replace(/\./g, '').replace(',', '.')
      const price = parseFloat(rawNum)
      const rawTitle = sanitizeBrokenEncodingTitle(cleanLine.slice(0, priceMatch.index).replace(/[-–—:\s]+$/, '').trim())
      if (!rawTitle || price <= 100) return

      let platform = 'PS4 / PS5'
      if (/\bPS5\b/i.test(rawTitle)) platform = 'PS5'
      else if (/\bPS4\b/i.test(rawTitle)) platform = 'PS4'
      else if (/\bPS3\b/i.test(rawTitle)) platform = 'PS3'

      const norm = cleanTitleNormalization(rawTitle)
      if (!norm) return
      const bestImage = psImageMap.get(norm) || FALLBACK_IMAGE

      results.push({
        id: `GAME-TXT-${idx + 1}`,
        source: 'mayorista_txt',
        title: rawTitle,
        norm,
        bucket: getPlatformBucket(platform, rawTitle),
        platform,
        costPrimary: price,
        costSecondary: supportsSecondary(platform) ? Math.round(price * 0.55) : 0,
        url: '',
        image: bestImage
      })
    })

    log(`✓ Lista .TXT: ${results.length} ofertas parseadas`)
    return results
  } catch (e) {
    log(`Advertencia leyendo ${TXT_FILE}: ${e.message}`)
    return []
  }
}

function loadExistingCatalog() {
  try {
    if (fs.existsSync(TARGET_GAMING_PRODUCTS_FILE)) {
      const data = JSON.parse(fs.readFileSync(TARGET_GAMING_PRODUCTS_FILE, 'utf-8'))
      return Array.isArray(data) ? data : []
    }
  } catch (e) {
    log(`Error leyendo catálogo existente: ${e.message}`)
  }
  return []
}

function findConsolidatedMatch(bucket, norm, rawTitle, consolidatedMap, bucketTokenIndexes) {
  const fullKey = `${bucket}::${norm}`
  if (norm && consolidatedMap.has(fullKey)) {
    return consolidatedMap.get(fullKey)
  }
  const tokens = cleanTokens(rawTitle)
  if (tokens.length < 2) return null

  const tokenIndex = bucketTokenIndexes.get(bucket) || []
  let bestGame = null
  let bestJaccard = 0
  const setA = new Set(tokens)

  for (const entry of tokenIndex) {
    let intersection = 0
    for (const t of setA) {
      if (entry.tokenSet.has(t)) intersection++
    }
    if (intersection === 0) continue
    const union = setA.size + entry.tokenSet.size - intersection
    const jaccard = intersection / union
    if (jaccard >= 0.80 && jaccard > bestJaccard) {
      bestJaccard = jaccard
      bestGame = entry.game
    }
  }
  return bestGame
}

function chooseBestImage(currentImg, candidateImg) {
  if (!candidateImg || !candidateImg.startsWith('http') || candidateImg === FALLBACK_IMAGE) return currentImg || FALLBACK_IMAGE
  if (!currentImg || currentImg === FALLBACK_IMAGE || currentImg.includes('unsplash.com')) return candidateImg
  if (candidateImg.includes('playstation.com') && !currentImg.includes('playstation.com')) return candidateImg
  return currentImg
}

export async function scrapeSingleGamingProvider(sourceKey, { cat = null, pageStart = 0, pageLimit = 0, customUrl = '', sourceLabel = '' } = {}) {
  const key = String(sourceKey || '').toLowerCase().trim()
  if (key === 'digitalgamesshop') {
    const res = await scrapeDigitalGamesShop()
    return { success: true, scrapedLive: true, source: 'digitalgamesshop', sourceLabel: 'Digital Games Shop', count: res.catalog.length, items: res.catalog }
  }
  if (key === 'argentinaplay') {
    const items = await scrapeArgentinaPlay({ catFilter: cat })
    const blocked = Boolean(items._blockedHttpStatus)
    return {
      success: true,
      scrapedLive: !blocked,
      blockedByOrigin: blocked,
      httpStatus: items._blockedHttpStatus || 200,
      source: 'argentinaplay',
      sourceLabel: 'Argentina Play',
      cat: cat || 'ALL',
      count: items.length,
      items
    }
  }
  if (key === 'juegosdigitalesargentina') {
    const items = await scrapeJuegosDigitalesArgentina({ catFilter: cat, pageStart: Number(pageStart) || 0, pageLimit: Number(pageLimit) || 0 })
    const blocked = Boolean(items._blockedHttpStatus)
    return {
      success: true,
      scrapedLive: !blocked,
      blockedByOrigin: blocked,
      httpStatus: items._blockedHttpStatus || 200,
      source: 'juegosdigitalesargentina',
      sourceLabel: 'Juegos Digitales Argentina',
      cat: cat || 'ALL',
      totalPages: items._totalPagesAvailable || 0,
      count: items.length,
      items
    }
  }
  if (key === 'tutiendagamer') {
    const items = await scrapeTuTiendaGamer({ catFilter: cat })
    const blocked = Boolean(items._blockedHttpStatus)
    return {
      success: true,
      scrapedLive: !blocked,
      blockedByOrigin: blocked,
      httpStatus: items._blockedHttpStatus || 200,
      source: 'tutiendagamer',
      sourceLabel: 'Tu Tienda Gamer',
      cat: cat || 'ALL',
      count: items.length,
      items
    }
  }
  if (key === 'fusiongames') {
    const items = await scrapeFusionGames({ catFilter: cat })
    const blocked = Boolean(items._blockedHttpStatus)
    return {
      success: true,
      scrapedLive: !blocked,
      blockedByOrigin: blocked,
      httpStatus: items._blockedHttpStatus || 200,
      source: 'fusiongames',
      sourceLabel: 'Fusion Games',
      cat: cat || 'ALL',
      count: items.length,
      items
    }
  }
  if (key === 'pixeleros') {
    const items = await scrapePixeleros(null)
    return { success: true, scrapedLive: true, source: 'pixeleros', sourceLabel: 'Pixeleros', count: items.length, items }
  }
  if (key === 'palegames') {
    const items = await scrapePaleGames(null, { catFilter: cat })
    const blocked = Boolean(items._blockedHttpStatus)
    return {
      success: true,
      scrapedLive: !blocked,
      blockedByOrigin: blocked,
      httpStatus: items._blockedHttpStatus || 200,
      source: 'palegames',
      sourceLabel: 'Pale Games',
      cat: cat || 'ALL',
      count: items.length,
      items
    }
  }
  if (customUrl) {
    const label = sourceLabel || key || 'Sitio Personalizado'
    const items = await scrapeCustomGamingSite(customUrl, key || 'custom', label)
    const blockedStatus = defaultPoliteScheduler.getBlockedStatus(customUrl)
    return {
      success: true,
      scrapedLive: !blockedStatus || items.length > 0,
      blockedByOrigin: Boolean(blockedStatus && items.length === 0),
      httpStatus: blockedStatus || 200,
      source: key || 'custom',
      sourceLabel: label,
      count: items.length,
      items
    }
  }
  return { success: false, error: `Proveedor no soportado: ${sourceKey}`, items: [] }
}

export async function scrapeAndSyncGamingCatalog({ writeFiles = !process.env.VERCEL } = {}) {
  log(`Iniciando scraping no invasivo multi-sitio (writeFiles=${writeFiles}, máx 2 hosts en paralelo)...`)

  const existingCatalog = loadExistingCatalog()
  // Ejecutar como máximo 2 dominios diferentes a la vez y 1 conexión secuencial por dominio
  const dgsRes = await scrapeDigitalGamesShop()
  const { catalog: dgsCatalog, imageMap: psImageMap } = dgsRes

  const [apGames, ttgGames, fusionGames, pixelerosGames, paleGames, jdaGames] = await runPool([
    () => scrapeArgentinaPlay(),
    () => scrapeTuTiendaGamer(),
    () => scrapeFusionGames(),
    () => scrapePixeleros(psImageMap),
    () => scrapePaleGames(psImageMap),
    () => scrapeJuegosDigitalesArgentina()
  ], 2, async (fn, idx) => ({ idx, data: await fn() }))
    .then(rows => {
      const byIdx = new Array(6).fill([])
      rows.forEach(r => { if (r) byIdx[r.idx] = r.data || [] })
      return byIdx
    })

  const txtGames = parseTxtOffers(psImageMap)

  log(`Resumen fuentes: base=${existingCatalog.length}, DGS=${dgsCatalog.length}, ArgPlay=${apGames.length}, JDA=${jdaGames.length}, TTG=${ttgGames.length}, Fusion=${fusionGames.length}, Pixeleros=${pixelerosGames.length}, PaleGames=${paleGames.length}, TXT=${txtGames.length}`)

  const consolidatedMap = new Map()
  const bucketTokenIndexes = new Map()
  const registerTokenIndex = (bucket, norm, game) => {
    if (!bucketTokenIndexes.has(bucket)) bucketTokenIndexes.set(bucket, [])
    bucketTokenIndexes.get(bucket).push({ norm, tokenSet: new Set(cleanTokens(game.title)), game })
  }

  // Sembrar catálogo existente conservando IDs curados y overrides admin
  existingCatalog.forEach(game => {
    const cleanTitle = sanitizeBrokenEncodingTitle(game.title)
    const norm = cleanTitleNormalization(cleanTitle)
    if (!norm) return
    const bucket = getPlatformBucket(game.platform, cleanTitle)
    const key = `${bucket}::${norm}`

    let bestImage = game.image || FALLBACK_IMAGE
    if (bucket === 'ps' || bucket === 'ps3') {
      if (psImageMap.has(norm)) bestImage = psImageMap.get(norm)
    }

    const resolvedTax = resolveNormalizedGamingTaxonomy({
      ...game,
      title: cleanTitle
    })
    const entry = {
      id: game.id,
      title: cleanTitle,
      slug: game.slug || cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
      platform: game.platform || 'PS4 / PS5',
      category: resolvedTax.category,
      subcategory: resolvedTax.subcategory,
      badge: game.badge || inferBadge(cleanTitle, game.platform),
      image: bestImage,
      providers: { ...(game.providers || {}) },
      ...(game.customPrimaryPrice ? { customPrimaryPrice: game.customPrimaryPrice } : {}),
      ...(game.customSecondaryPrice ? { customSecondaryPrice: game.customSecondaryPrice } : {}),
      ...(game.preferredFulfillmentProvider ? { preferredFulfillmentProvider: game.preferredFulfillmentProvider } : {})
    }

    if (!consolidatedMap.has(key)) {
      consolidatedMap.set(key, entry)
      registerTokenIndex(bucket, norm, entry)
    } else {
      const existing = consolidatedMap.get(key)
      existing.providers = { ...(existing.providers || {}), ...(entry.providers || {}) }
      existing.image = chooseBestImage(existing.image, entry.image)
    }
  })

  const usedIds = new Set(Array.from(consolidatedMap.values()).map(g => g.id))
  const buildUniqueId = (prefix, norm) => {
    const base = `${prefix}-${(norm || 'item').slice(0, 14).toUpperCase()}`
    if (!usedIds.has(base)) {
      usedIds.add(base)
      return base
    }
    let idx = 2
    while (usedIds.has(`${base}-${idx}`)) idx++
    const next = `${base}-${idx}`
    usedIds.add(next)
    return next
  }

  // Registro por juego de qué proveedores ya se refrescaron en ESTA corrida (evita bloquear bajadas de precio)
  const freshSourcesUpdated = new Map()

  const upsertSourceItems = (items, sourceKey, sourceLabel, idPrefix, allowFuzzy = true) => {
    let matched = 0
    let added = 0
    items.forEach(item => {
      if (!item.norm) return
      const bucket = item.bucket || getPlatformBucket(item.platform, item.title)
      const target = allowFuzzy
        ? findConsolidatedMatch(bucket, item.norm, item.title, consolidatedMap, bucketTokenIndexes)
        : consolidatedMap.get(`${bucket}::${item.norm}`)

      const secCost = supportsSecondary(item.platform)
        ? (item.costSecondary > 0 ? item.costSecondary : Math.round((item.costPrimary || 0) * 0.55))
        : 0

      const provPayload = {
        providerName: sourceLabel,
        providerUrl: item.url || '',
        costPrimary: item.costPrimary || 0,
        costSecondary: secCost,
        ...(item.isBlackFriday ? { isBlackFriday: true, offerPct: item.offerPct || 25 } : {})
      }

      if (target) {
        if (!target.providers) target.providers = {}
        let updatedSet = freshSourcesUpdated.get(target)
        if (!updatedSet) {
          updatedSet = new Set()
          freshSourcesUpdated.set(target, updatedSet)
        }
        const isFirstWriteForSourceThisRun = !updatedSet.has(sourceKey)
        updatedSet.add(sourceKey)

        const prev = target.providers[sourceKey] || {}
        if (isFirstWriteForSourceThisRun) {
          target.providers[sourceKey] = {
            providerName: sourceLabel,
            providerUrl: provPayload.providerUrl || prev.providerUrl || '',
            costPrimary: provPayload.costPrimary > 0 ? provPayload.costPrimary : (prev.costPrimary || prev.primaryPrice || 0),
            costSecondary: provPayload.costSecondary > 0 ? provPayload.costSecondary : (prev.costSecondary || prev.secondaryPrice || 0),
            ...(provPayload.isBlackFriday ? { isBlackFriday: true, offerPct: provPayload.offerPct || 25 } : {})
          }
        } else {
          target.providers[sourceKey] = {
            providerName: sourceLabel,
            providerUrl: provPayload.providerUrl || prev.providerUrl || '',
            costPrimary: Math.max(prev.costPrimary || prev.primaryPrice || 0, provPayload.costPrimary),
            costSecondary: Math.max(prev.costSecondary || prev.secondaryPrice || 0, provPayload.costSecondary),
            ...((prev.isBlackFriday || provPayload.isBlackFriday)
              ? { isBlackFriday: true, offerPct: Math.max(prev.offerPct || 0, provPayload.offerPct || 0) || 25 }
              : {})
          }
        }
        target.image = chooseBestImage(target.image, item.image || psImageMap.get(item.norm))
        if (item.isBlackFriday) {
          target.isBlackFriday = true
          if (!target.badge || target.badge === 'DISPONIBLE' || target.badge === 'OFERTA' || target.badge === 'BLACK FRIDAY') {
            target.badge = '🔥 EN OFERTA'
          }
        }

        // Combinar PS4 + PS5 cuando coinciden en bucket PlayStation
        if (bucket === 'ps' && item.platform && target.platform && !target.platform.includes(item.platform)) {
          if ((target.platform.includes('PS4') && item.platform.includes('PS5')) || (target.platform.includes('PS5') && item.platform.includes('PS4'))) {
            target.platform = 'PS4 / PS5'
          }
        }
        // Actualizar taxonomía si venía sin género asignado o genérico
        if (!target.category || ['Xbox', 'Nintendo Switch', 'Nintendo Switch 2', 'PC'].includes(target.category) || (item.storeHints?.length && target.subcategory === 'Acción General')) {
          const updatedTax = inferTaxonomy(target.title, target.platform, item.storeHints)
          target.category = updatedTax.category
          target.subcategory = updatedTax.subcategory
        }
        matched++
      } else if (item.costPrimary > 100) {
        const { category, subcategory } = inferTaxonomy(item.title, item.platform, item.storeHints)
        const bestImg = chooseBestImage(FALLBACK_IMAGE, item.image || psImageMap.get(item.norm))
        const newProduct = {
          id: item.id && !usedIds.has(item.id) ? (usedIds.add(item.id), item.id) : buildUniqueId(idPrefix, item.norm),
          title: item.title,
          slug: item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
          platform: item.platform || 'PS5',
          category,
          subcategory,
          badge: item.isBlackFriday ? '🔥 EN OFERTA' : inferBadge(item.title, item.platform),
          image: bestImg,
          isBlackFriday: Boolean(item.isBlackFriday),
          offerPct: item.offerPct || 0,
          providers: {
            [sourceKey]: provPayload
          }
        }
        consolidatedMap.set(`${bucket}::${item.norm}`, newProduct)
        registerTokenIndex(bucket, item.norm, newProduct)
        added++
      }
    })
    log(`  → ${sourceLabel}: ${matched} vinculados + ${added} nuevos títulos agregados`)
  }

  // Orden de ingesta: fuentes con precios argentinos + catálogo masivo DGS + TXT
  upsertSourceItems(apGames, 'argentinaplay', 'Argentina Play', 'GAME-AP', true)
  upsertSourceItems(jdaGames, 'juegosdigitalesargentina', 'Juegos Digitales Argentina', 'GAME-JDA', true)
  upsertSourceItems(ttgGames, 'tutiendagamer', 'Tu Tienda Gamer', 'GAME-TTG', true)
  upsertSourceItems(fusionGames, 'fusiongames', 'Fusion Games', 'GAME-FUS', true)
  upsertSourceItems(pixelerosGames, 'pixeleros', 'Pixeleros', 'GAME-PIX', true)
  upsertSourceItems(paleGames, 'palegames', 'Pale Games', 'GAME-PALE', true)
  upsertSourceItems(txtGames, 'mayorista_txt', 'Lista Ofertas TXT', 'GAME-TXT', true)
  // DGS: agregar TODOS los 14,294 juegos (allowFuzzy=false evita colisiones en títulos cortos sobre 14k items y acelera a < 50ms)
  upsertSourceItems(dgsCatalog, 'digitalgamesshop', 'Digital Games Shop', 'GAME-DGS', false)

  const BUILTIN_PROV_KEYS = new Set(['argentinaplay', 'juegosdigitalesargentina', 'digitalgamesshop', 'tutiendagamer', 'fusiongames', 'pixeleros', 'palegames', 'mayorista_txt'])

  // Pasada final compacta: Recalcular MAYOR COSTO y costo óptimo por título
  const compactList = Array.from(consolidatedMap.values()).map(game => {
    const cleanProviders = {}
    const entries = []
    for (const [k, p] of Object.entries(game.providers || {})) {
      if (!p || p.available === false) continue
      const cPri = Number(p.costPrimary || p.primaryPrice || 0)
      const cSec = supportsSecondary(game.platform)
        ? Number(p.costSecondary || p.secondaryPrice || (cPri > 0 ? Math.round(cPri * 0.55) : 0))
        : 0
      if (cPri <= 0 && cSec <= 0) continue

      const cleanUrl = p.providerUrl && !p.providerUrl.startsWith('https://digitalgamesshop.ar/?q=') ? p.providerUrl : ''
      cleanProviders[k] = {
        ...(!BUILTIN_PROV_KEYS.has(k) && p.providerName ? { providerName: p.providerName } : {}),
        ...(cleanUrl ? { providerUrl: cleanUrl } : {}),
        costPrimary: cPri,
        ...(cSec > 0 ? { costSecondary: cSec } : {}),
        ...(p.isBlackFriday ? { isBlackFriday: true, offerPct: p.offerPct || 25 } : {})
      }
      entries.push({ key: k, name: p.providerName || k, costPrimary: cPri, costSecondary: cSec })
    }

    const priCosts = entries.map(e => e.costPrimary).filter(c => c > 0)
    const secCosts = entries.map(e => e.costSecondary).filter(c => c > 0)
    const maxPri = priCosts.length ? Math.max(...priCosts) : (Number(game.baseCostPrimary) || 20000)
    const minPri = priCosts.length ? Math.min(...priCosts) : maxPri
    const maxSec = supportsSecondary(game.platform)
      ? (secCosts.length ? Math.max(...secCosts) : Math.round(maxPri * 0.55))
      : 0
    const minSec = secCosts.length ? Math.min(...secCosts) : maxSec

    const highestEntry = entries.find(e => e.costPrimary === maxPri) || entries[0]
    const cheapestEntry = entries.find(e => e.costPrimary === minPri) || entries[0]

    const pvpPrimary = Math.ceil((maxPri * 1.20) / 100) * 100
    const pvpSecondary = maxSec > 0 ? Math.ceil((maxSec * 1.20) / 100) * 100 : 0

    return {
      id: game.id,
      title: game.title,
      slug: game.slug,
      platform: game.platform,
      category: game.category,
      subcategory: game.subcategory,
      badge: game.badge,
      image: game.image,
      ...(game.isBlackFriday || Object.values(cleanProviders).some(p => p.isBlackFriday)
        ? {
            isBlackFriday: true,
            offerPct: game.offerPct || (Object.values(cleanProviders).find(p => p.offerPct)?.offerPct) || 25
          }
        : {}),
      providers: cleanProviders,
      baseCostPrimary: maxPri,
      ...(maxSec > 0 ? { baseCostSecondary: maxSec } : {}),
      effectivePrimaryPrice: pvpPrimary,
      ...(pvpSecondary > 0 ? { effectiveSecondaryPrice: pvpSecondary } : {}),
      visibleProviderKey: highestEntry?.key || 'digitalgamesshop',
      bestFulfillmentPrimary: cheapestEntry?.key || 'digitalgamesshop',
      bestFulfillmentSecondary: cheapestEntry?.key || 'digitalgamesshop',
      ...(game.customPrimaryPrice ? { customPrimaryPrice: game.customPrimaryPrice } : {}),
      ...(game.customSecondaryPrice ? { customSecondaryPrice: game.customSecondaryPrice } : {}),
      ...(game.preferredFulfillmentProvider ? { preferredFulfillmentProvider: game.preferredFulfillmentProvider } : {})
    }
  })

  // Priorizar títulos multi-sitio & lanzamientos arriba del catálogo por defecto
  compactList.sort((a, b) => {
    const aMulti = Object.keys(a.providers || {}).length
    const bMulti = Object.keys(b.providers || {}).length
    if (bMulti !== aMulti) return bMulti - aMulti
    const aCurated = String(a.id).startsWith('GAME-0') || String(a.id).startsWith('GAME-1') ? 1 : 0
    const bCurated = String(b.id).startsWith('GAME-0') || String(b.id).startsWith('GAME-1') ? 1 : 0
    if (bCurated !== aCurated) return bCurated - aCurated
    return 0
  })

  log(`✓ Catálogo final consolidado: ${compactList.length} videojuegos a la venta (compacto)`)

  const categorySet = new Set(CANONICAL_GAMING_CATEGORY_ORDER)
  compactList.forEach(item => {
    if (item.category) categorySet.add(item.category)
  })
  const categoriesList = Array.from(categorySet)

  const subcatsByCat = {}
  categoriesList.forEach(c => {
    subcatsByCat[c] = new Set(['Todas'])
  })

  compactList.forEach(item => {
    if (!item.subcategory) return
    subcatsByCat['Todas'].add(item.subcategory)
    if (item.category && subcatsByCat[item.category]) {
      subcatsByCat[item.category].add(item.subcategory)
    }
    if (item.platform?.includes('PS5')) subcatsByCat['PS5']?.add(item.subcategory)
    if (item.platform?.includes('PS4')) subcatsByCat['PS4']?.add(item.subcategory)
    if (item.platform?.includes('PS3')) subcatsByCat['PS3']?.add(item.subcategory)
    if (item.platform?.includes('Xbox')) subcatsByCat['Xbox']?.add(item.subcategory)
    if (item.platform?.includes('Switch')) subcatsByCat['Nintendo Switch']?.add(item.subcategory)
    if (item.platform?.includes('PC')) subcatsByCat['PC']?.add(item.subcategory)
    if (item.badge && (item.badge.includes('MÁS VENDIDO') || item.badge.includes('JUEGO DEL AÑO') || item.badge.includes('LANZAMIENTO'))) {
      subcatsByCat['Lanzamientos']?.add(item.subcategory)
    }
  })

  const formattedSubcats = {}
  for (const [k, v] of Object.entries(subcatsByCat)) {
    formattedSubcats[k] = Array.from(v)
  }

  if (writeFiles) {
    fs.writeFileSync(TARGET_GAMING_PRODUCTS_FILE, JSON.stringify(compactList), 'utf-8')
    fs.writeFileSync(TARGET_GAMING_CATEGORIES_FILE, JSON.stringify(categoriesList), 'utf-8')
    fs.writeFileSync(TARGET_GAMING_SUBCATS_FILE, JSON.stringify(formattedSubcats), 'utf-8')

    const sizeMb = (fs.statSync(TARGET_GAMING_PRODUCTS_FILE).size / (1024 * 1024)).toFixed(2)
    log(`✓ Archivo guardado: ${TARGET_GAMING_PRODUCTS_FILE} (${compactList.length} juegos, ${sizeMb} MB)`)
  } else {
    log(`✓ Modo serverless (writeFiles=false): ${compactList.length} juegos listos en memoria`)
  }

  return {
    success: true,
    scrapedLive: true,
    timestamp: new Date().toISOString(),
    count: compactList.length,
    products: compactList,
    categories: categoriesList,
    subcategories: formattedSubcats
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  scrapeAndSyncGamingCatalog().catch(err => {
    console.error('Error ejecutando scraper:', err)
    process.exit(1)
  })
}
