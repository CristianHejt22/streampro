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

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const PROJECT_ROOT = path.resolve(__dirname, '..')
const ASSETS_DIR = path.join(PROJECT_ROOT, 'src', 'assets')

const TARGET_GAMING_PRODUCTS_FILE = path.join(ASSETS_DIR, 'gamingProducts.json')
const TARGET_GAMING_CATEGORIES_FILE = path.join(ASSETS_DIR, 'gamingCategories.json')
const TARGET_GAMING_SUBCATS_FILE = path.join(ASSETS_DIR, 'gamingSubcategories.json')
const TXT_FILE = 'c:/Users/yo/Desktop/juegos.txt.txt'

const FALLBACK_IMAGE = 'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?w=800&auto=format&fit=crop&q=80'

function log(msg) {
  console.log(`[SCRAPER GAMING] ${msg}`)
}

function decodeHtmlEntities(str) {
  if (!str) return ''
  return String(str)
    .replace(/&#039;|&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(dec))
}

function sanitizeBrokenEncodingTitle(str) {
  if (!str) return ''
  return decodeHtmlEntities(str)
    .replace(/\uFFFD\?/g, '')
    .replace(/ESPA\uFFFDOI|ESPA\uFFFDOL/gi, 'ESPAÑOL')
    .replace(/M\uFFFDs/gi, 'Más')
    .replace(/Ragnar\uFFFDk/gi, 'Ragnarök')
    .replace(/\uFFFD/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function isPhysicalHardwareOrAccessory(title = '', url = '') {
  const s = `${title} ${url}`.toLowerCase()
  return /consolas?-y-accesorios|\/accesorios?\b|joystick|dualsense|dualshock|auricular|headset|cable\s+hdmi|funda\s|protector\s|cargador\s|estaci[oó]n\s+de\s+carga|control\s+inalambrico|microsd|volante\s+g29/i.test(s)
}

function getPlatformBucket(platform = '', title = '') {
  const s = `${platform} ${title}`.toLowerCase()
  if (s.includes('xbox')) return 'xbox'
  if (s.includes('switch') || s.includes('nintendo')) return 'switch'
  if (/\b(pc|steam)\b/i.test(s)) return 'pc'
  if (s.includes('ps3') && !s.includes('ps4') && !s.includes('ps5')) return 'ps3'
  return 'ps'
}

function supportsSecondary(platform = '') {
  return getPlatformBucket(platform) === 'ps'
}

function stripTitleNoiseForMatch(raw = '') {
  return sanitizeBrokenEncodingTitle(raw)
    .replace(/^\s*(?:juego\s+digital|juegos\s+digitales)\s*/i, '')
    .replace(/\s*\(?(?:primari[oa]|secundari[oa]|cuenta\s+primaria|cuenta\s+secundaria|digital\s+original|original|retro|espanol|latino|subtitulado|combo\s+x\d+)\)?\s*/gi, ' ')
    .replace(/\s*[-–|]+\s*(?:ps5|ps4|ps3|pc|xbox(?:\s+one|\s+series\s+x\|?s?)?|nintendo\s+switch(?:\s*2)?)\s*$/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function cleanTitleNormalization(raw) {
  if (!raw) return ''
  return sanitizeBrokenEncodingTitle(raw)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[™®©\uFFFD?]/g, '')
    .replace(/mas alla de gotham/gi, 'beyond gotham')
    .replace(/\b(ii)\b/gi, '2')
    .replace(/\b(iii)\b/gi, '3')
    .replace(/\b(iv)\b/gi, '4')
    .replace(/\b(v)\b/gi, '5')
    .replace(/\b(vi)\b/gi, '6')
    .replace(/grand theft auto\s*(v|5)?/gi, 'gta 5')
    .replace(/(?:ea\s*sports\s*)?(?:fifa|fc)\s*(\d+)/gi, 'fc$1')
    .replace(/the\s+last\s+of\s+us\s+part(?:e)?\s*(i|1)\b/gi, 'the last of us 1')
    .replace(/the\s+last\s+of\s+us\s+part(?:e)?\s*(ii|2)\b/gi, 'the last of us 2')
    .replace(/\b(ps5|ps4|ps3|nintendo|switch|xbox|one|series|steam|pc|digital|original|cuenta|primaria|primario|secundaria|secundario|edicion|edition|remastered|remake|standard|deluxe|gold|ultimate|complete|definitive|directors?\s*cut|next\s*gea?n|retro|bundle|pack|espanol|latino|subtitulado|gratis)\b/gi, ' ')
    .replace(/[^a-z0-9]/g, '')
    .trim()
}

function cleanTokens(raw) {
  if (!raw) return []
  return sanitizeBrokenEncodingTitle(raw)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[™®©\uFFFD?]/g, '')
    .replace(/\b(ii)\b/gi, '2')
    .replace(/\b(iii)\b/gi, '3')
    .replace(/\b(iv)\b/gi, '4')
    .replace(/\b(v)\b/gi, '5')
    .replace(/\b(vi)\b/gi, '6')
    .replace(/grand theft auto/gi, 'gta')
    .replace(/(?:ea\s*sports\s*)?(?:fifa|fc)\s*(\d+)/gi, 'fc$1')
    .replace(/\b(ps5|ps4|ps3|nintendo|switch|xbox|one|series|steam|pc|digital|original|cuenta|primaria|primario|secundaria|secundario|edicion|edition|remastered|remake|standard|deluxe|gold|ultimate|complete|definitive|directors?\s*cut|next\s*gea?n|retro|bundle|pack|espanol|latino|subtitulado)\b/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 2)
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

function inferTaxonomy(title, platform = '') {
  const t = `${title} ${platform}`.toLowerCase()
  let category = 'Acción & Aventura'
  let subcategory = 'Aventura Cinematográfica'

  if (t.includes('xbox')) {
    return { category: 'Xbox', subcategory: t.includes('series') ? 'Xbox Series X|S' : 'Xbox One' }
  }
  if (t.includes('switch') || t.includes('nintendo')) {
    return { category: 'Nintendo Switch', subcategory: t.includes('switch 2') ? 'Nintendo Switch 2' : 'Nintendo Switch' }
  }
  if (/\b(pc|steam)\b/i.test(t) && !t.includes('ps4') && !t.includes('ps5')) {
    return { category: 'PC', subcategory: 'PC / Steam Digital' }
  }

  if (t.includes('ps plus') || t.includes('playstation plus') || t.includes('membres') || t.includes('gift card') || t.includes('suscripcion') || /\bpsn\b/.test(t) || t.includes('game pass')) {
    category = 'Membresías'
    if (t.includes('deluxe')) subcategory = 'PlayStation Plus Deluxe'
    else if (t.includes('extra')) subcategory = 'PlayStation Plus Extra'
    else if (t.includes('essential')) subcategory = 'PlayStation Plus Essential'
    else subcategory = 'Suscripciones & Tarjetas'
  } else if (t.includes('fc 2') || t.includes('fifa') || t.includes('pes') || t.includes('turismo') || t.includes('nba') || t.includes('f1') || t.includes('wwe') || t.includes('madden') || t.includes('deporte') || t.includes('racing') || t.includes('rally') || t.includes('forza') || t.includes('motogp') || t.includes('mx vs atv') || t.includes('wrc') || t.includes('need for speed')) {
    category = 'Deportes'
    if (t.includes('fc') || t.includes('fifa') || t.includes('pes') || t.includes('tsubasa')) subcategory = 'Fútbol (FC / FIFA)'
    else if (t.includes('turismo') || t.includes('f1') || t.includes('carrera') || t.includes('racing') || t.includes('rally') || t.includes('wrc') || t.includes('motogp') || t.includes('need for speed')) subcategory = 'Carreras & Conducción'
    else subcategory = 'Básquet & Otros Deportes'
  } else if (t.includes('kombat') || t.includes('dragon ball') || t.includes('sparking') || t.includes('tekken') || t.includes('street fighter') || t.includes('naruto') || t.includes('lucha') || t.includes('fight') || t.includes('budokai') || t.includes('guilty') || t.includes('ufc') || t.includes('king of fighters')) {
    category = 'Lucha'
    if (t.includes('dragon ball') || t.includes('naruto') || t.includes('sparking') || t.includes('anime')) subcategory = 'Anime Fighting'
    else if (t.includes('kombat')) subcategory = 'Torneo & Mortal Kombat'
    else subcategory = 'Combate 3D'
  } else if (t.includes('resident evil') || t.includes('silent hill') || t.includes('dead space') || t.includes('alan wake') || t.includes('terror') || t.includes('horror') || t.includes('outlast') || t.includes('evil within') || t.includes('dead island') || t.includes('dayz') || t.includes('the forest') || t.includes('quarry') || t.includes('dying light')) {
    category = 'Survival Horror'
    if (t.includes('silent hill') || t.includes('alan wake') || t.includes('evil within')) subcategory = 'Terror Psicológico'
    else if (t.includes('resident evil') || t.includes('dead space') || t.includes('dead island') || t.includes('dayz') || t.includes('dying light')) subcategory = 'Zombies & Survival'
    else subcategory = 'Misterio & Terror'
  } else if (t.includes('elden ring') || t.includes('hogwarts') || t.includes('wukong') || t.includes('cyberpunk') || t.includes('witcher') || t.includes('souls') || t.includes('final fantasy') || t.includes('baldurs') || t.includes('dune') || t.includes('skyrim') || t.includes('diablo') || t.includes('dragon age') || t.includes('blasphemous') || t.includes('persona ') || t.includes('expedition 33')) {
    category = 'Rol & Aventura'
    if (t.includes('elden ring') || t.includes('souls') || t.includes('wukong') || t.includes('blasphemous')) subcategory = 'Fantasía Oscura & Souls'
    else if (t.includes('cyberpunk') || t.includes('dune') || t.includes('starfield')) subcategory = 'Sci-Fi RPG'
    else subcategory = 'Mundos de Fantasía'
  } else if (t.includes('astro bot') || t.includes('crash') || t.includes('mario') || t.includes('sonic') || t.includes('minecraft') || t.includes('lego') || t.includes('rayman') || t.includes('sackboy') || t.includes('ratchet') || t.includes('overcooked') || t.includes('little nightmares') || t.includes('it takes two') || t.includes('split fiction')) {
    category = 'Plataformas'
    if (t.includes('lego')) subcategory = 'Lego & Animación'
    else if (t.includes('minecraft') || t.includes('overcooked') || t.includes('it takes two') || t.includes('split fiction')) subcategory = 'Familiar & Coop'
    else subcategory = 'Aventuras 3D'
  } else {
    category = 'Acción & Aventura'
    if (t.includes('gta') || t.includes('grand theft auto') || t.includes('red dead') || t.includes('mafia') || t.includes('yakuza') || t.includes('judgment') || t.includes('far cry') || t.includes('just cause')) subcategory = 'Mundo Abierto'
    else if (t.includes('call of duty') || t.includes('battlefield') || t.includes('ghost recon') || t.includes('wolfenstein') || t.includes('doom') || t.includes('arma') || t.includes('sniper') || t.includes('helldivers')) subcategory = 'Shooters & Bélico'
    else if (t.includes('spider-man') || t.includes('batman') || t.includes('wolverine') || t.includes('marvel')) subcategory = 'Superhéroes'
    else if (t.includes('god of war') || t.includes('last of us') || t.includes('death stranding') || t.includes('assassin') || t.includes('007') || t.includes('hitman') || t.includes('metal gear') || t.includes('pragmata') || t.includes('crimson desert')) subcategory = 'Aventura Cinematográfica'
    else subcategory = 'Acción General'
  }

  return { category, subcategory }
}

function inferBadge(cleanTitle, platform = '') {
  const t = cleanTitle.toLowerCase()
  if (t.includes('fc 27') || t.includes('fc 26') || t.includes('fc 25') || t.includes('gta 5') || t.includes('gta v') || t.includes('wukong') || t.includes('black ops')) return '⚽ MÁS VENDIDO'
  if (t.includes('astro bot') || t.includes('elden ring') || t.includes('god of war') || t.includes('last of us') || t.includes('silent hill 2') || t.includes('expedition 33')) return '🏆 JUEGO DEL AÑO'
  if (t.includes('007') || t.includes('death stranding 2') || t.includes('wolverine') || t.includes('silent hill f') || t.includes('gta 6') || t.includes('pragmata') || t.includes('resident evil 9') || t.includes('resident evil requiem')) return '🔥 LANZAMIENTO'
  if (String(platform).includes('Xbox')) return '💚 XBOX OFICIAL'
  if (String(platform).includes('Switch')) return '❤️ NINTENDO OFICIAL'
  if (String(platform).includes('PC')) return '🖥️ PC DIGITAL'
  return '⭐️ PLAYSTATION OFICIAL'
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

/**
 * 1. Digital Games Shop — 14.200+ juegos PS5 / PS4 / PS3 + Vulcan CDN PS Store
 */
async function scrapeDigitalGamesShop() {
  log('Descargando catálogo completo de Digital Games Shop...')
  try {
    const res = await fetch('https://digitalgamesshop.ar/catalog-snapshot.js', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(25000)
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const jsText = await res.text()

    const windowObj = {}
    new Function('window', jsText)(windowObj)
    const rawList = windowObj.DGS_PRODUCTS || []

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

      const allowSec = supportsSecondary(platform)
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
 * 2. Argentina Play — Paginación paralela TiendaNube (?results_only=true&limit=48)
 */
async function scrapeArgentinaPlay() {
  log('Scrapeando catálogo completo de Argentina Play (PS5/PS4/PS3/PC/Plus/Preventas)...')
  const categories = [
    { slug: 'juegos-digitales-ps5', platform: 'PS5' },
    { slug: 'juegos-digitales-ps4', platform: 'PS4' },
    { slug: 'juegos-digitales-ps3', platform: 'PS3' },
    { slug: 'juegos-pc', platform: 'PC' },
    { slug: 'ps-plus', platform: 'PS4 / PS5' },
    { slug: 'preventas', platform: 'PS5' }
  ]

  const mergedByKey = new Map()

  const parseArgPlayPage = (html, cat) => {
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
        b.match(/js-item-name[^>]*>([\s\S]*?)<\/div>/i)?.[1]?.replace(/<[^>]+>/g, '')
        || b.match(/title="([^"]+)"/i)?.[1]
        || ''
      )
      if (!rawTitle || isPhysicalHardwareOrAccessory(rawTitle, href)) continue

      const priceStr = b.match(/js-price-display[^>]*>([\s\S]*?)<\/span>/i)?.[1]
        || b.match(/\$[\d.]+(?:,\d{2})?/)?.[0]
        || ''
      const price = parseArsPrice(priceStr)
      if (price <= 100) continue

      let img = b.match(/data-srcset="([^",\s]+)/i)?.[1]
        || b.match(/srcset="([^",\s]+)/i)?.[1]
        || b.match(/src="(https?:\/\/[^"]+|\/\/acdn[^"]+)"/i)?.[1]
        || ''
      if (img.startsWith('//')) img = `https:${img}`

      const isSecondary = /\bsecundari[oa]\b/i.test(rawTitle) || /secundari[oa]/i.test(href)
      const cleanDisplayTitle = stripTitleNoiseForMatch(rawTitle) || rawTitle
      const norm = cleanTitleNormalization(cleanDisplayTitle)
      if (!norm) continue

      extracted.push({ rawTitle, cleanDisplayTitle, norm, href, img, price, isSecondary, platform: cat.platform })
    }
    return { pageSig, items: extracted }
  }

  await Promise.all(categories.map(async (cat) => {
    let prevSig = ''
    let batchStart = 1
    while (batchStart <= 65) {
      const pageNums = []
      for (let p = batchStart; p < batchStart + 5 && p <= 65; p++) pageNums.push(p)

      const batchResults = await Promise.all(pageNums.map(async (page) => {
        const url = `https://www.argentinaplay.com.ar/${cat.slug}/page/${page}/?results_only=true&limit=48`
        try {
          const res = await fetch(url, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
            signal: AbortSignal.timeout(12000)
          })
          if (!res.ok) return { page, stop: true, pageSig: '', items: [] }
          const html = await res.text()
          return { page, stop: false, ...parseArgPlayPage(html, cat) }
        } catch (e) {
          log(`Fallo parcial Argentina Play (${cat.slug} p${page}): ${e.message}`)
          return { page, stop: true, pageSig: '', items: [] }
        }
      }))

      let shouldStop = false
      for (const pageRes of batchResults) {
        if (pageRes.stop || !pageRes.pageSig || pageRes.pageSig === prevSig || pageRes.items.length === 0) {
          shouldStop = true
          break
        }
        prevSig = pageRes.pageSig
        pageRes.items.forEach(item => {
          const bucket = getPlatformBucket(item.platform, item.cleanDisplayTitle)
          const key = `${bucket}::${item.norm}`
          const existing = mergedByKey.get(key) || {
            source: 'argentinaplay',
            title: item.cleanDisplayTitle,
            norm: item.norm,
            bucket,
            platform: item.platform,
            costPrimary: 0,
            costSecondary: 0,
            url: item.href,
            image: item.img
          }
          if (item.isSecondary && supportsSecondary(item.platform)) {
            existing.costSecondary = Math.max(existing.costSecondary || 0, item.price)
          } else {
            existing.costPrimary = Math.max(existing.costPrimary || 0, item.price)
            existing.url = item.href
            if (item.img) existing.image = item.img
          }
          mergedByKey.set(key, existing)
        })
      }
      if (shouldStop) break
      batchStart += 5
    }
  }))

  const results = Array.from(mergedByKey.values()).filter(x => x.costPrimary > 0 || x.costSecondary > 0)
  log(`✓ Argentina Play: ${results.length} títulos consolidados (Primaria/Secundaria)`)
  return results
}

/**
 * 3. Juegos Digitales Argentina — Paginación completa o segmentada por categoría/offset
 */
async function scrapeJuegosDigitalesArgentina({ catFilter = null, pageStart = 0, pageLimit = 0, concurrency = 10 } = {}) {
  log(`Scrapeando Juegos Digitales Argentina (cat=${catFilter || 'ALL'}, start=${pageStart}, limit=${pageLimit || 'ALL'})...`)
  const allCategories = [
    { slug: 'juegos-digitales-ps5', platform: 'PS5' },
    { slug: 'juegos-digitales-ps4', platform: 'PS4' },
    { slug: 'juegos-digitales-ps3', platform: 'PS3' },
    { slug: 'nintendo-switch', platform: 'Nintendo Switch' },
    { slug: 'nintendo-switch-2', platform: 'Nintendo Switch 2' },
    { slug: 'xbox', platform: 'Xbox' },
    { slug: 'membresias', platform: 'PS4 / PS5' }
  ]

  const categories = catFilter
    ? allCategories.filter(c => c.slug === catFilter)
    : allCategories

  const mergedByKey = new Map()
  let totalPagesAvailable = 0
  let blockedHttpStatus = 0

  const parseJdaPageHtml = (html, defaultPlatform) => {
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

      let platform = defaultPlatform
      if (/switch\s*2/i.test(rawTitle)) platform = 'Nintendo Switch 2'
      else if (/xbox/i.test(rawTitle)) platform = 'Xbox'

      const isSec = /\bsecundari[oa]\b/i.test(rawTitle) || /secundari[oa]/i.test(url)
      const cleanTitle = stripTitleNoiseForMatch(rawTitle) || rawTitle
      const norm = cleanTitleNormalization(cleanTitle)
      if (!norm) continue

      extracted.push({ title: cleanTitle, norm, platform, price, isSec, url, img })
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
      costPrimary: 0,
      costSecondary: 0,
      url: item.url,
      image: item.img
    }
    if (item.isSec && supportsSecondary(item.platform)) {
      existing.costSecondary = Math.max(existing.costSecondary || 0, item.price)
    } else {
      existing.costPrimary = Math.max(existing.costPrimary || 0, item.price)
      if (item.img && !existing.image) existing.image = item.img
    }
    mergedByKey.set(key, existing)
  }

  await Promise.all(categories.map(async (cat) => {
    try {
      const baseUrl = `https://juegosdigitalesargentina.com/categorias/${cat.slug}`
      const res0 = await fetch(baseUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8'
        },
        signal: AbortSignal.timeout(12000)
      })
      if (!res0.ok) {
        if (res0.status === 403 || res0.status === 503 || res0.status === 429) {
          blockedHttpStatus = res0.status
        }
        return
      }
      const html0 = await res0.text()
      if (!html0.includes('product-col') && /Just a moment|cf-browser-verification|Attention Required|Cloudflare/i.test(html0)) {
        blockedHttpStatus = 403
        return
      }
      if (pageStart === 0) {
        parseJdaPageHtml(html0, cat.platform).forEach(upsertJda)
      }

      const offsets = [...html0.matchAll(new RegExp(`/categorias/${cat.slug}/(\\d+)`, 'gi'))].map(m => Number(m[1]))
      const maxOffset = offsets.length ? Math.max(...offsets) : 0
      const allOffsets = [0]
      for (let off = 24; off <= maxOffset; off += 24) {
        allOffsets.push(off)
      }
      totalPagesAvailable += allOffsets.length

      let targetOffsets = allOffsets.slice(1) // page 0 already parsed if pageStart === 0
      if (pageLimit > 0) {
        const end = pageStart + pageLimit
        targetOffsets = allOffsets.slice(Math.max(1, pageStart), end)
      }

      await runPool(targetOffsets, concurrency, async (off) => {
        const res = await fetch(`${baseUrl}/${off}`, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
          signal: AbortSignal.timeout(10000)
        })
        if (!res.ok) return
        const html = await res.text()
        parseJdaPageHtml(html, cat.platform).forEach(upsertJda)
      })
    } catch (e) {
      log(`Fallo parcial JDA (${cat.slug}): ${e.message}`)
    }
  }))

  const results = Array.from(mergedByKey.values()).filter(x => x.costPrimary > 0 || x.costSecondary > 0)
  log(`✓ Juegos Digitales Argentina: ${results.length} títulos extraídos (${totalPagesAvailable} pág. totales${blockedHttpStatus ? `, bloqueado HTTP ${blockedHttpStatus}` : ''})`)
  results._totalPagesAvailable = totalPagesAvailable
  results._blockedHttpStatus = results.length === 0 ? blockedHttpStatus : 0
  return results
}

/**
 * 4. Tu Tienda Gamer — API JSON paralela /v4/product/category (con Cookie + CSRF)
 */
async function scrapeTuTiendaGamer({ catFilter = null } = {}) {
  log(`Scrapeando catálogo de Tu Tienda Gamer vía API JSON (cat=${catFilter || 'ALL'})...`)
  const allCategories = [
    { slug: 'juegos-ps5', platform: 'PS5' },
    { slug: 'juegos-ps4', platform: 'PS4' },
    { slug: 'juegos-ps3', platform: 'PS3' },
    { slug: 'juegos-xbox', platform: 'Xbox' },
    { slug: 'xbox-series-x-s', platform: 'Xbox Series X|S' },
    { slug: 'juegos-pc', platform: 'PC' },
    { slug: 'nintendo-switch', platform: 'Nintendo Switch' }
  ]
  const baseCategories = catFilter
    ? allCategories.filter(c => c.slug === catFilter)
    : allCategories

  const gamesMap = new Map()

  await Promise.all(baseCategories.map(async (cat) => {
    const catUrl = `https://tutiendagamer.com.ar/${cat.slug}`
    try {
      const res1 = await fetch(catUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
        signal: AbortSignal.timeout(12000)
      })
      if (!res1.ok) return
      const setCookies = typeof res1.headers.getSetCookie === 'function' ? res1.headers.getSetCookie() : []
      const cookieHeader = setCookies.map(c => c.split(';')[0]).join('; ')
      const html = await res1.text()
      const csrf = html.match(/name="csrf-token"\s+content="([^"]+)"/i)?.[1]
        || html.match(/csrf_token\s*=\s*['"]([^'"]+)['"]/i)?.[1]
        || ''
      const idsMatch = html.match(/var\s+ids\s*=\s*(\[[^\]]+\])/i)?.[1]
      if (!idsMatch) return
      const idsArr = JSON.parse(idsMatch)
      const qs = idsArr.map(id => `filter_categories[]=${id}`).join('&')

      let page = 0
      while (page < 80) {
        const pageBatch = [page, page + 1, page + 2, page + 3, page + 4, page + 5, page + 6, page + 7]
        const responses = await Promise.all(pageBatch.map(async (pNum) => {
          try {
            const apiRes = await fetch(`https://tutiendagamer.com.ar/v4/product/category?filter_page=${pNum}&filter_order=4&${qs}`, {
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'X-Requested-With': 'XMLHttpRequest',
                'X-CSRF-TOKEN': csrf,
                'Cookie': cookieHeader,
                'Referer': catUrl
              },
              signal: AbortSignal.timeout(12000)
            })
            if (!apiRes.ok) return []
            const payload = await apiRes.json()
            return Array.isArray(payload?.data) ? payload.data : []
          } catch {
            return []
          }
        }))

        let stopCat = false
        for (const items of responses) {
          if (!items.length) {
            stopCat = true
            break
          }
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
                if (sPrice > 100 && attrStr.includes('secundar') && supportsSecondary(cat.platform)) {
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
                costPrimary: pricePrimary,
                costSecondary: priceSecondary,
                url: prodUrl,
                image: img
              })
            }
          })
        }
        if (stopCat) break
        page += 8
      }
    } catch (e) {
      log(`Fallo parcial TTG (${cat.slug}): ${e.message}`)
    }
  }))

  const games = Array.from(gamesMap.values())
  log(`✓ Tu Tienda Gamer: ${games.length} juegos digitales extraídos sin accesorios`)
  return games
}

/**
 * 5. Fusion Games — API oficial WooCommerce Store (100 por página)
 */
async function scrapeFusionGames() {
  log('Scrapeando catálogo completo de Fusion Games vía API WooCommerce...')
  const gamesMap = new Map()

  try {
    const first = await fetch('https://fusiongames.com.ar/wp-json/wc/store/v1/products?per_page=100&page=1', {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(15000)
    })
    if (!first.ok) throw new Error(`HTTP ${first.status}`)
    const totalPages = Math.min(40, Math.max(1, Number(first.headers.get('x-wp-totalpages')) || 1))

    const processPageItems = (list) => {
      if (!Array.isArray(list)) return
      list.forEach(item => {
        const rawTitle = sanitizeBrokenEncodingTitle(item.name || '')
        const url = item.permalink || ''
        if (!rawTitle || isPhysicalHardwareOrAccessory(rawTitle, url)) return

        const minor = Number(item.prices?.currency_minor_unit ?? 2)
        const price = Math.round((Number(item.prices?.price || 0)) / (10 ** minor))
        if (price <= 100) return

        const catsText = (item.categories || []).map(c => `${c.slug} ${c.name}`).join(' ').toLowerCase()
        let platform = 'PS4 / PS5'
        if (catsText.includes('ps3') && !catsText.includes('ps4') && !catsText.includes('ps5')) platform = 'PS3'
        else if (catsText.includes('ps5') && !catsText.includes('ps4')) platform = 'PS5'
        else if (catsText.includes('ps4') && !catsText.includes('ps5')) platform = 'PS4'
        else if (/\bPS5\b/i.test(rawTitle) && !/\bPS4\b/i.test(rawTitle)) platform = 'PS5'
        else if (/\bPS4\b/i.test(rawTitle) && !/\bPS5\b/i.test(rawTitle)) platform = 'PS4'
        else if (/\bPS3\b/i.test(rawTitle)) platform = 'PS3'

        const cleanTitle = stripTitleNoiseForMatch(rawTitle) || rawTitle
        const norm = cleanTitleNormalization(cleanTitle)
        if (!norm) return
        const bucket = getPlatformBucket(platform, cleanTitle)
        const key = `${bucket}::${norm}`

        if (!gamesMap.has(key)) {
          gamesMap.set(key, {
            source: 'fusiongames',
            title: cleanTitle,
            norm,
            bucket,
            platform,
            costPrimary: price,
            costSecondary: 0,
            url,
            image: item.images?.[0]?.src || ''
          })
        }
      })
    }

    processPageItems(await first.json())

    const remainingPages = []
    for (let p = 2; p <= totalPages; p++) remainingPages.push(p)

    await runPool(remainingPages, 5, async (page) => {
      const r = await fetch(`https://fusiongames.com.ar/wp-json/wc/store/v1/products?per_page=100&page=${page}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(15000)
      })
      if (!r.ok) return
      processPageItems(await r.json())
    })
  } catch (e) {
    log(`Advertencia Fusion Games: ${e.message}`)
  }

  const games = Array.from(gamesMap.values())
  log(`✓ Fusion Games: ${games.length} videojuegos con precio extraídos`)
  return games
}

/**
 * 6. Pixeleros (https://pixeleros.com.ar/) — API Pública JSON & Ofertas Black Friday
 */
async function scrapePixeleros(psImageMap) {
  log('Scrapeando catálogo y ofertas Black Friday de Pixeleros vía API oficial...')
  try {
    const res = await fetch('https://pixeleros.com.ar/api_public/catalogo.php?limit=5000', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(20000)
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const json = await res.json()
    const data = json.data || []
    const results = []

    data.forEach((p, idx) => {
      const rawTitle = sanitizeBrokenEncodingTitle(p.nombre || '')
      if (!rawTitle) return

      const plat = (p.plataforma || '').toLowerCase()
      let platform = 'PS4 / PS5'
      if (plat === 'ps5') platform = 'PS5'
      else if (plat === 'ps4' && p.solo_ps4) platform = 'PS4'
      else if (plat === 'ps3') platform = 'PS3'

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
        costPrimary: cPri,
        costSecondary: cSec || (supportsSecondary(platform) ? Math.round(cPri * 0.55) : 0),
        isBlackFriday,
        offerPct,
        stock: p.stock ? `${p.stock.primaria_ps5 || 0} PS5 / ${p.stock.secundaria || 0} Sec` : 'Inmediato',
        url: 'https://pixeleros.com.ar/',
        image: bestImage
      })
    })

    log(`✓ Pixeleros: ${results.length} videojuegos extraídos (${results.filter(r => r.isBlackFriday).length} ofertas Black Friday)`)
    return results
  } catch (e) {
    log(`Advertencia Pixeleros: ${e.message}`)
    return []
  }
}

/**
 * 7. Pale Games (https://palegames.mitiendanube.com/) — Catálogo MiTiendanube
 */
async function scrapePaleGames(psImageMap) {
  log('Scrapeando catálogo de Pale Games vía Tiendanube...')
  const results = []
  const seenUrls = new Set()

  try {
    const pages = Array.from({ length: 12 }, (_, i) => i + 1)
    await runPool(pages, 4, async (page) => {
      try {
        const res = await fetch(`https://palegames.mitiendanube.com/productos/?page=${page}`, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
          signal: AbortSignal.timeout(12000)
        })
        if (!res.ok) return
        const html = await res.text()

        const itemRegex = /<div[^>]*class="[^"]*js-product-container[^"]*"[^>]*data-variants="([^"]+)"[\s\S]*?<a[^>]*href="(https:\/\/palegames\.mitiendanube\.com\/productos\/[^"]+)"[^>]*title="([^"]+)"[\s\S]*?<img[^>]*src="([^"]+)"/gi
        const matches = Array.from(html.matchAll(itemRegex))

        matches.forEach((m) => {
          const rawUrl = m[2].split('?')[0]
          if (seenUrls.has(rawUrl)) return
          seenUrls.add(rawUrl)

          const rawTitle = sanitizeBrokenEncodingTitle(m[3] || '')
          if (!rawTitle) return

          let variants = []
          try {
            variants = JSON.parse(m[1].replace(/&quot;/g, '"'))
          } catch {}

          const primaryVar = variants[0] || {}
          const secVar = variants[1] || {}

          const cPri = Number(primaryVar.price_number || 0)
          const cSec = Number(secVar.price_number || 0)
          if (cPri <= 0 && cSec <= 0) return

          let platform = 'PS4 / PS5'
          if (/\bPS5\b/i.test(rawTitle)) platform = 'PS5'
          else if (/\bPS4\b/i.test(rawTitle)) platform = 'PS4'
          else if (/\bPS3\b/i.test(rawTitle)) platform = 'PS3'

          const norm = cleanTitleNormalization(rawTitle)
          if (!norm) return

          const rawImg = m[4] || ''
          const bestImage = rawImg.startsWith('http') ? rawImg : (psImageMap?.get(norm) || FALLBACK_IMAGE)

          results.push({
            id: `GAME-PALE-${results.length + 1}`,
            source: 'palegames',
            title: rawTitle,
            norm,
            bucket: getPlatformBucket(platform, rawTitle),
            platform,
            costPrimary: cPri,
            costSecondary: cSec || (supportsSecondary(platform) ? Math.round(cPri * 0.55) : 0),
            url: rawUrl,
            image: bestImage
          })
        })
      } catch {}
    })

    log(`✓ Pale Games: ${results.length} videojuegos extraídos`)
    return results
  } catch (e) {
    log(`Advertencia Pale Games: ${e.message}`)
    return []
  }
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
      : (supportsSecondary(platform) ? Math.round(price * 0.55) : 0)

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

  // 1. WooCommerce Store API v1 (origen y categoría si la URL contiene ruta)
  try {
    const parsedUrl = new URL(customUrl)
    const slugParts = parsedUrl.pathname.split('/').filter(Boolean)
    const lastSlug = slugParts[slugParts.length - 1] || ''
    const wcEndpoints = [`${origin}/wp-json/wc/store/v1/products?per_page=100&page=1`]
    if (lastSlug && !lastSlug.includes('.')) {
      wcEndpoints.unshift(`${origin}/wp-json/wc/store/v1/products?category=${encodeURIComponent(lastSlug)}&per_page=100&page=1`)
    }
    for (const ep of wcEndpoints) {
      const wcRes = await fetch(ep, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(8000)
      }).catch(() => null)
      if (wcRes?.ok) {
        const arr = await wcRes.json().catch(() => null)
        if (Array.isArray(arr) && arr.length > 0) {
          const totalPages = Math.min(6, Math.max(1, Number(wcRes.headers.get('x-wp-totalpages')) || 1))
          const processWc = (items) => {
            if (!Array.isArray(items)) return
            items.forEach(item => {
              const minor = Number(item.prices?.currency_minor_unit ?? 2)
              const rawP = Number(item.prices?.price || 0)
              let primaryPrice = rawP > 0 ? Math.round(rawP / (10 ** minor)) : 0
              let secondaryOverride = 0
              if (Array.isArray(item.variations) && item.variations.length > 0) {
                for (const v of item.variations) {
                  const vMinor = Number(v.prices?.currency_minor_unit ?? minor)
                  const vPrice = Math.round(Number(v.prices?.price || 0) / (10 ** vMinor))
                  const attrText = (v.attributes || []).map(a => `${a.name || ''} ${a.value || ''}`).join(' ').toLowerCase()
                  if (vPrice > 0 && attrText.includes('secund')) secondaryOverride = vPrice
                  else if (vPrice > 0 && attrText.includes('prim')) primaryPrice = vPrice
                }
              }
              addItem(item.name || '', primaryPrice, item.images?.[0]?.src || '', item.permalink || customUrl, false, secondaryOverride)
            })
          }
          processWc(arr)
          const pageBase = ep.replace(/&page=1$/, '')
          for (let p = 2; p <= totalPages; p++) {
            const r = await fetch(`${pageBase}&page=${p}`, { signal: AbortSignal.timeout(7000) }).catch(() => null)
            if (r?.ok) processWc(await r.json().catch(() => null))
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
      const shRes = await fetch(shUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(7000)
      }).catch(() => null)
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

  // 3. Empretienda (/v4/product/category) si la página tiene var ids + csrf
  try {
    const res1 = await fetch(customUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(9000)
    }).catch(() => null)
    if (res1?.ok) {
      const html = await res1.text()
      const idsMatch = html.match(/var\s+ids\s*=\s*(\[[^\]]+\])/i)?.[1]
      if (idsMatch) {
        const setCookies = typeof res1.headers.getSetCookie === 'function' ? res1.headers.getSetCookie() : []
        const cookieHeader = setCookies.map(c => c.split(';')[0]).join('; ')
        const csrf = html.match(/name="csrf-token"\s+content="([^"]+)"/i)?.[1] || ''
        const idsArr = JSON.parse(idsMatch)
        const qs = idsArr.map(id => `filter_categories[]=${id}`).join('&')
        for (let page = 0; page < 8; page++) {
          const apiRes = await fetch(`${origin}/v4/product/category?filter_page=${page}&filter_order=4&${qs}`, {
            headers: {
              'User-Agent': 'Mozilla/5.0',
              'X-Requested-With': 'XMLHttpRequest',
              'X-CSRF-TOKEN': csrf,
              'Cookie': cookieHeader,
              'Referer': customUrl
            },
            signal: AbortSignal.timeout(8000)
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
        const b = blocks[i].slice(0, 4500)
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
  } catch {}

  // 6. Fallback TiendaNube ?results_only=true en varias páginas
  if (results.length === 0) {
    try {
      for (let page = 1; page <= 3; page++) {
        const sep = customUrl.includes('?') ? '&' : '?'
        const tnUrl = `${customUrl.replace(/\/$/, '')}${sep}results_only=true&limit=48&page=${page}`
        const tnRes = await fetch(tnUrl, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) }).catch(() => null)
        if (!tnRes?.ok) break
        const html = await tnRes.text()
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
    const items = await scrapeArgentinaPlay()
    return { success: true, scrapedLive: true, source: 'argentinaplay', sourceLabel: 'Argentina Play', count: items.length, items }
  }
  if (key === 'juegosdigitalesargentina') {
    const items = await scrapeJuegosDigitalesArgentina({ catFilter: cat, pageStart: Number(pageStart) || 0, pageLimit: Number(pageLimit) || 0, concurrency: 12 })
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
    return { success: true, scrapedLive: true, source: 'tutiendagamer', sourceLabel: 'Tu Tienda Gamer', cat: cat || 'ALL', count: items.length, items }
  }
  if (key === 'fusiongames') {
    const items = await scrapeFusionGames()
    return { success: true, scrapedLive: true, source: 'fusiongames', sourceLabel: 'Fusion Games', count: items.length, items }
  }
  if (key === 'pixeleros') {
    const items = await scrapePixeleros(null)
    return { success: true, scrapedLive: true, source: 'pixeleros', sourceLabel: 'Pixeleros', count: items.length, items }
  }
  if (key === 'palegames') {
    const items = await scrapePaleGames(null)
    return { success: true, scrapedLive: true, source: 'palegames', sourceLabel: 'Pale Games', count: items.length, items }
  }
  if (customUrl) {
    const label = sourceLabel || key || 'Sitio Personalizado'
    const items = await scrapeCustomGamingSite(customUrl, key || 'custom', label)
    return { success: true, scrapedLive: true, source: key || 'custom', sourceLabel: label, count: items.length, items }
  }
  return { success: false, error: `Proveedor no soportado: ${sourceKey}`, items: [] }
}

export async function scrapeAndSyncGamingCatalog({ writeFiles = !process.env.VERCEL } = {}) {
  log(`Iniciando scraping masivo multi-sitio (writeFiles=${writeFiles})...`)

  const existingCatalog = loadExistingCatalog()
  const [dgsRes, apGames, jdaGames, ttgGames, fusionGames, pixelerosGames, paleGames] = await Promise.all([
    scrapeDigitalGamesShop(),
    scrapeArgentinaPlay(),
    scrapeJuegosDigitalesArgentina({ concurrency: 12 }),
    scrapeTuTiendaGamer(),
    scrapeFusionGames(),
    scrapePixeleros(null),
    scrapePaleGames(null)
  ])

  const { catalog: dgsCatalog, imageMap: psImageMap } = dgsRes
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

    const { category, subcategory } = inferTaxonomy(cleanTitle, game.platform)
    const entry = {
      id: game.id,
      title: cleanTitle,
      slug: game.slug || cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
      platform: game.platform || 'PS4 / PS5',
      category: game.category || category,
      subcategory: game.subcategory || subcategory,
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
          if (!target.badge || target.badge === 'DISPONIBLE' || target.badge === 'OFERTA') {
            target.badge = 'BLACK FRIDAY'
          }
        }

        // Combinar PS4 + PS5 cuando coinciden en bucket PlayStation
        if (bucket === 'ps' && item.platform && target.platform && !target.platform.includes(item.platform)) {
          if ((target.platform.includes('PS4') && item.platform.includes('PS5')) || (target.platform.includes('PS5') && item.platform.includes('PS4'))) {
            target.platform = 'PS4 / PS5'
          }
        }
        matched++
      } else if (item.costPrimary > 100) {
        const { category, subcategory } = inferTaxonomy(item.title, item.platform)
        const bestImg = chooseBestImage(FALLBACK_IMAGE, item.image || psImageMap.get(item.norm))
        const newProduct = {
          id: item.id && !usedIds.has(item.id) ? (usedIds.add(item.id), item.id) : buildUniqueId(idPrefix, item.norm),
          title: item.title,
          slug: item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
          platform: item.platform || 'PS5',
          category,
          subcategory,
          badge: item.isBlackFriday ? 'BLACK FRIDAY' : inferBadge(item.title, item.platform),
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

  const categoryOrder = [
    'Todas',
    'PS5',
    'PS4',
    'PS3',
    'Xbox',
    'Nintendo Switch',
    'PC',
    'Lanzamientos',
    'Acción & Aventura',
    'Deportes',
    'Lucha',
    'Rol & Aventura',
    'Survival Horror',
    'Plataformas',
    'Membresías'
  ]

  const categorySet = new Set(categoryOrder)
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
