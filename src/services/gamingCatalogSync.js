// Motor de Sincronización en Vivo No Invasiva y Persistencia Escalable del Catálogo Gamer (StreamePro)

import {
  ARGPLAY_SCRAPE_CATEGORIES,
  JDA_SCRAPE_CATEGORIES,
  TTG_SCRAPE_CATEGORIES,
  PALEGAMES_SCRAPE_CATEGORIES,
  sanitizeBrokenGamingText,
  getPlatformBucket as getSyncPlatformBucket,
  supportsSecondary as supportsSyncSecondary,
  normalizeGameTitleStrict as normalizeTitleForSync,
  cleanGameTokens as tokenizeTitleForSync,
  inferGamingTaxonomy,
  inferGamingBadge,
  resolveNormalizedGamingTaxonomy
} from './gamingTaxonomy.js'

export {
  ARGPLAY_SCRAPE_CATEGORIES,
  JDA_SCRAPE_CATEGORIES,
  TTG_SCRAPE_CATEGORIES,
  PALEGAMES_SCRAPE_CATEGORIES,
  getSyncPlatformBucket,
  supportsSyncSecondary,
  normalizeTitleForSync,
  tokenizeTitleForSync
}

const IDB_NAME = 'streamepro_gaming_live_v1'
const IDB_STORE = 'catalog'
const IDB_KEY = 'live_snapshot'

const FALLBACK_GAME_IMG = 'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?w=800&auto=format&fit=crop&q=80'

const sanitizeSyncTitle = sanitizeBrokenGamingText

function unpackScrapedItem(raw, fallbackSource = '', fallbackLabel = '') {
  if (!raw || typeof raw !== 'object') return null
  const title = sanitizeSyncTitle(raw.title || raw.t || '')
  if (!title) return null
  const platform = raw.platform || raw.p || 'PS4 / PS5'
  const norm = raw.norm || raw.n || normalizeTitleForSync(title)
  if (!norm) return null
  const bucket = raw.bucket || raw.b || getSyncPlatformBucket(platform, title)
  const costPrimary = Number(raw.costPrimary ?? raw.c1 ?? 0) || 0
  const allowSec = supportsSyncSecondary(platform, title)
  const rawSec = Number(raw.costSecondary ?? raw.c2 ?? 0) || 0
  const costSecondary = allowSec ? (rawSec > 0 ? rawSec : (costPrimary > 0 ? Math.round(costPrimary * 0.55) : 0)) : 0
  if (costPrimary <= 0 && costSecondary <= 0) return null

  return {
    source: raw.source || fallbackSource,
    providerName: raw.providerName || fallbackLabel || fallbackSource,
    title,
    norm,
    bucket,
    platform,
    storeHints: Array.isArray(raw.storeHints) ? raw.storeHints : [],
    costPrimary,
    costSecondary,
    url: raw.url || '',
    image: raw.image || raw.img || '',
    isBlackFriday: Boolean(raw.isBlackFriday || raw.bf),
    offerPct: Number(raw.offerPct || raw.pct || 0)
  }
}

export function computeBundleSignature(list = []) {
  if (!Array.isArray(list) || list.length === 0) return '0'
  const first = list[0]
  const mid = list[Math.floor(list.length / 2)]
  const last = list[list.length - 1]
  return `${list.length}:${first?.id || ''}:${first?.baseCostPrimary || 0}:${mid?.id || ''}:${mid?.baseCostPrimary || 0}:${last?.id || ''}`
}

/**
 * Fusiona batches en vivo dentro del catálogo actual en O(N + M), permitiendo subidas y bajadas de precio.
 */
export function mergeLiveScrapedBatchesIntoCatalog(currentCatalog = [], sourceBatches = [], sitesConfig = []) {
  const siteMap = new Map((sitesConfig || []).filter(Boolean).map(s => [s.key, s]))
  const updatedCatalog = (Array.isArray(currentCatalog) ? currentCatalog : []).map(g => ({
    ...g,
    providers: g.providers ? { ...g.providers } : {}
  }))

  const exactMap = new Map()
  const bucketTokenIndex = new Map()
  const usedIds = new Set()

  const registerGame = (game) => {
    if (!game) return
    if (game.id) usedIds.add(game.id)
    const bucket = getSyncPlatformBucket(game.platform, game.title)
    const norm = normalizeTitleForSync(game.title)
    if (!norm) return
    const key = `${bucket}::${norm}`
    if (!exactMap.has(key)) exactMap.set(key, game)
    if (!bucketTokenIndex.has(bucket)) bucketTokenIndex.set(bucket, [])
    const tokens = tokenizeTitleForSync(game.title)
    if (tokens.length >= 2) {
      bucketTokenIndex.get(bucket).push({ norm, tokenSet: new Set(tokens), game })
    }
  }

  updatedCatalog.forEach(registerGame)

  const findMatch = (bucket, norm, rawTitle) => {
    const exact = exactMap.get(`${bucket}::${norm}`)
    if (exact) return exact
    const tokens = tokenizeTitleForSync(rawTitle)
    if (tokens.length < 2) return null
    const entries = bucketTokenIndex.get(bucket) || []
    const setA = new Set(tokens)
    let best = null
    let bestJ = 0
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]
      let inter = 0
      for (const t of setA) {
        if (e.tokenSet.has(t)) inter++
      }
      if (inter === 0) continue
      const j = inter / (setA.size + e.tokenSet.size - inter)
      if (j >= 0.80 && j > bestJ) {
        bestJ = j
        best = e.game
      }
    }
    return best
  }

  const freshUpdated = new Map()
  const touchedGames = new Set()
  const stats = {
    updatedGames: 0,
    priceIncreased: 0,
    priceDecreased: 0,
    newlyAdded: 0,
    providersUpdated: 0
  }

  sourceBatches.forEach(batch => {
    const sourceKey = batch?.sourceKey
    if (!sourceKey || !Array.isArray(batch?.items) || batch.items.length === 0) return
    const siteMeta = siteMap.get(sourceKey)
    const sourceLabel = batch.sourceLabel || siteMeta?.name || sourceKey
    const allowFuzzy = sourceKey !== 'digitalgamesshop'
    stats.providersUpdated++

    batch.items.forEach(rawItem => {
      const item = unpackScrapedItem(rawItem, sourceKey, sourceLabel)
      if (!item) return

      const target = allowFuzzy
        ? findMatch(item.bucket, item.norm, item.title)
        : exactMap.get(`${item.bucket}::${item.norm}`)

      const nextPayload = {
        providerName: sourceLabel,
        providerUrl: item.url || '',
        costPrimary: item.costPrimary,
        ...(item.costSecondary > 0 ? { costSecondary: item.costSecondary } : {}),
        ...(item.isBlackFriday ? { isBlackFriday: true, offerPct: item.offerPct || 25 } : {})
      }

      if (target) {
        if (!target.providers) target.providers = {}
        let setForGame = freshUpdated.get(target)
        if (!setForGame) {
          setForGame = new Set()
          freshUpdated.set(target, setForGame)
        }
        const isFirstWriteThisRun = !setForGame.has(sourceKey)
        setForGame.add(sourceKey)

        const prev = target.providers[sourceKey] || {}
        const prevPri = Number(prev.costPrimary || prev.primaryPrice || 0)

        if (isFirstWriteThisRun) {
          const finalPri = nextPayload.costPrimary > 0 ? nextPayload.costPrimary : prevPri
          const finalSec = nextPayload.costSecondary > 0 ? nextPayload.costSecondary : Number(prev.costSecondary || prev.secondaryPrice || 0)
          target.providers[sourceKey] = {
            ...prev,
            providerName: sourceLabel,
            providerUrl: nextPayload.providerUrl || prev.providerUrl || '',
            costPrimary: finalPri,
            primaryPrice: finalPri,
            ...(finalSec > 0 ? { costSecondary: finalSec, secondaryPrice: finalSec } : {}),
            ...(nextPayload.isBlackFriday ? { isBlackFriday: true, offerPct: nextPayload.offerPct || 25 } : {})
          }
          if (!nextPayload.isBlackFriday && target.providers[sourceKey].isBlackFriday) {
            delete target.providers[sourceKey].isBlackFriday
            delete target.providers[sourceKey].offerPct
          }
          if (prevPri > 0 && finalPri !== prevPri && !touchedGames.has(target)) {
            touchedGames.add(target)
            stats.updatedGames++
            if (finalPri > prevPri) stats.priceIncreased++
            else stats.priceDecreased++
          } else if (prevPri === 0 && finalPri > 0 && !touchedGames.has(target)) {
            touchedGames.add(target)
            stats.updatedGames++
          }
        } else {
          // Otra variante/edición o categoría promocional del mismo juego dentro del mismo proveedor en esta corrida
          const mergedPri = (prevPri > 0 && nextPayload.costPrimary > 0)
            ? Math.min(prevPri, nextPayload.costPrimary)
            : (nextPayload.costPrimary || prevPri)
          const prevSec = Number(prev.costSecondary || prev.secondaryPrice || 0)
          const mergedSec = (prevSec > 0 && nextPayload.costSecondary > 0)
            ? Math.min(prevSec, nextPayload.costSecondary)
            : (nextPayload.costSecondary || prevSec)
          const keepOffer = Boolean(prev.isBlackFriday || nextPayload.isBlackFriday)
          target.providers[sourceKey] = {
            ...prev,
            providerName: sourceLabel,
            providerUrl: nextPayload.providerUrl || prev.providerUrl || '',
            costPrimary: mergedPri,
            primaryPrice: mergedPri,
            ...(mergedSec > 0 ? { costSecondary: mergedSec, secondaryPrice: mergedSec } : {}),
            ...(keepOffer ? { isBlackFriday: true, offerPct: nextPayload.offerPct || prev.offerPct || 25 } : {})
          }
        }

        if (item.image && (!target.image || target.image.includes('unsplash.com'))) {
          target.image = item.image
        }
        if (!target.category || ['Xbox', 'Nintendo Switch', 'Nintendo Switch 2', 'PC'].includes(target.category)) {
          const updatedTax = inferGamingTaxonomy(target.title, target.platform, item.storeHints)
          target.category = updatedTax.category
          target.subcategory = updatedTax.subcategory
        } else {
          const normTax = resolveNormalizedGamingTaxonomy(target)
          target.category = normTax.category
          target.subcategory = normTax.subcategory
        }
        if (item.isBlackFriday) target.isBlackFriday = true
      } else if (item.costPrimary > 100 || item.costSecondary > 100) {
        const { category, subcategory } = inferGamingTaxonomy(item.title, item.platform, item.storeHints)
        let newId = `GAME-LIVE-${item.norm.slice(0, 12).toUpperCase()}`
        let sfx = 2
        while (usedIds.has(newId)) newId = `GAME-LIVE-${item.norm.slice(0, 10).toUpperCase()}-${sfx++}`
        const newGame = {
          id: newId,
          title: item.title,
          slug: item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
          platform: item.platform || 'PS5',
          category,
          subcategory,
          badge: item.isBlackFriday ? '🔥 EN OFERTA' : inferGamingBadge(item.title, item.platform),
          image: item.image && item.image.startsWith('http') ? item.image : FALLBACK_GAME_IMG,
          ...(item.isBlackFriday ? { isBlackFriday: true, offerPct: item.offerPct || 25 } : {}),
          providers: {
            [sourceKey]: {
              providerName: sourceLabel,
              providerUrl: nextPayload.providerUrl,
              costPrimary: nextPayload.costPrimary,
              primaryPrice: nextPayload.costPrimary,
              ...(nextPayload.costSecondary > 0 ? { costSecondary: nextPayload.costSecondary, secondaryPrice: nextPayload.costSecondary } : {}),
              ...(nextPayload.isBlackFriday ? { isBlackFriday: true, offerPct: nextPayload.offerPct || 25 } : {})
            }
          }
        }
        updatedCatalog.push(newGame)
        registerGame(newGame)
        stats.newlyAdded++
      }
    })
  })

  return { updatedCatalog, stats }
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

function normalizeScrapeUrl(raw = '') {
  const s = String(raw || '').trim()
  if (!s) return ''
  if (/^(javascript|data|vbscript):/i.test(s)) return ''
  if (/^https?:\/\//i.test(s)) return s
  return `https://${s.replace(/^\/+/, '')}`
}

const BUILTIN_PROVIDER_HOSTS = {
  pixeleros: 'pixeleros.com.ar',
  fusiongames: 'fusiongames.com.ar',
  palegames: 'palegames.com.ar',
  argentinaplay: 'argentinaplay.com',
  tutiendagamer: 'tutiendagamer.com',
  digitalgamesshop: 'digitalgamesshop.ar',
  juegosdigitalesargentina: 'juegosdigitalesargentina.com'
}

function getCustomOverrideUrlIfChanged(sitesList, key) {
  const found = sitesList.find(s => s && s.key === key)
  if (!found || !found.url) return ''
  const cleanUrl = normalizeScrapeUrl(found.url)
  if (!cleanUrl) return ''
  try {
    const parsedHost = new URL(cleanUrl).hostname.toLowerCase().replace(/^www\./, '')
    const defaultHost = BUILTIN_PROVIDER_HOSTS[key] || ''
    if (defaultHost && parsedHost !== defaultHost && !parsedHost.endsWith(`.${defaultHost}`)) {
      return cleanUrl
    }
  } catch {}
  return ''
}

function buildJobsForSites(sitesList = [], { onlyProvided = false } = {}) {
  const isEnabled = (key) => {
    const found = sitesList.find(s => s && s.key === key)
    if (onlyProvided) return Boolean(found && found.enabled !== false)
    return found ? found.enabled !== false : true
  }

  const pushBuiltinOrCustom = (key, label, buildBuiltinJobs) => {
    if (!isEnabled(key)) return
    const found = sitesList.find(s => s && s.key === key)
    const customOverrideUrl = getCustomOverrideUrlIfChanged(sitesList, key)
    if (customOverrideUrl) {
      jobs.push({
        sourceKey: key,
        sourceLabel: found?.name || label,
        query: `source=${encodeURIComponent(key)}&customUrl=${encodeURIComponent(customOverrideUrl)}&sourceLabel=${encodeURIComponent(found?.name || label)}`
      })
      return
    }
    buildBuiltinJobs()
  }

  const jobs = []
  pushBuiltinOrCustom('pixeleros', 'Pixeleros', () => {
    jobs.push({ sourceKey: 'pixeleros', sourceLabel: 'Pixeleros', query: 'source=pixeleros' })
  })
  pushBuiltinOrCustom('fusiongames', 'Fusion Games', () => {
    jobs.push({ sourceKey: 'fusiongames', sourceLabel: 'Fusion Games', query: 'source=fusiongames' })
  })
  pushBuiltinOrCustom('palegames', 'Pale Games', () => {
    PALEGAMES_SCRAPE_CATEGORIES.forEach(cat => {
      jobs.push({
        sourceKey: 'palegames',
        sourceLabel: 'Pale Games',
        label: `Pale Games (${cat.slug})`,
        query: `source=palegames&cat=${encodeURIComponent(cat.slug)}`
      })
    })
  })
  pushBuiltinOrCustom('argentinaplay', 'Argentina Play', () => {
    ARGPLAY_SCRAPE_CATEGORIES.forEach(cat => {
      jobs.push({
        sourceKey: 'argentinaplay',
        sourceLabel: 'Argentina Play',
        label: `ArgPlay (${cat.slug})`,
        query: `source=argentinaplay&cat=${encodeURIComponent(cat.slug)}`
      })
    })
  })
  pushBuiltinOrCustom('tutiendagamer', 'Tu Tienda Gamer', () => {
    TTG_SCRAPE_CATEGORIES.forEach(cat => {
      jobs.push({
        sourceKey: 'tutiendagamer',
        sourceLabel: 'Tu Tienda Gamer',
        label: `Tu Tienda Gamer (${cat})`,
        query: `source=tutiendagamer&cat=${encodeURIComponent(cat)}`
      })
    })
  })
  pushBuiltinOrCustom('digitalgamesshop', 'Digital Games Shop', () => {
    jobs.push({ sourceKey: 'digitalgamesshop', sourceLabel: 'Digital Games Shop', query: 'source=digitalgamesshop' })
  })
  pushBuiltinOrCustom('juegosdigitalesargentina', 'Juegos Digitales Argentina', () => {
    JDA_SCRAPE_CATEGORIES.forEach(cat => {
      jobs.push({
        sourceKey: 'juegosdigitalesargentina',
        sourceLabel: 'Juegos Digitales Argentina',
        label: `JDA (${cat})`,
        isJdaFirstChunk: true,
        cat,
        query: `source=juegosdigitalesargentina&cat=${encodeURIComponent(cat)}&pageStart=0&pageLimit=12`
      })
    })
  })

  const builtinKeys = new Set([
    'pixeleros',
    'fusiongames',
    'palegames',
    'argentinaplay',
    'tutiendagamer',
    'digitalgamesshop',
    'juegosdigitalesargentina',
    'mayorista_txt'
  ])
  sitesList.forEach(site => {
    const cleanUrl = normalizeScrapeUrl(site?.url || '')
    if (site && site.enabled !== false && !builtinKeys.has(site.key) && cleanUrl) {
      jobs.push({
        sourceKey: site.key,
        sourceLabel: site.name || site.key,
        query: `source=${encodeURIComponent(site.key)}&customUrl=${encodeURIComponent(cleanUrl)}&sourceLabel=${encodeURIComponent(site.name || site.key)}`
      })
    }
  })
  return jobs
}

export async function fetchLiveGamingScrapes(providerSites = [], onProgress = null, authToken = '', options = {}) {
  const sitesList = Array.isArray(providerSites) ? providerSites : []
  const allJobs = buildJobsForSites(sitesList, options)

  // Agrupar trabajos en colas estrictas POR PROVEEDOR (1 solicitud simultánea por tienda, máx 2 tiendas a la vez)
  const lanesMap = new Map()
  allJobs.forEach(job => {
    if (!lanesMap.has(job.sourceKey)) lanesMap.set(job.sourceKey, [])
    lanesMap.get(job.sourceKey).push(job)
  })
  const providerQueues = Array.from(lanesMap.entries())

  let totalJobs = allJobs.length
  let completedJobs = 0
  const batches = []
  const sourcesSucceeded = new Set()
  const sourcesFailed = new Set()
  const sourcesBlocked = new Set()
  const lastErrors = {}

  const emitProgress = (currentLabel) => {
    if (typeof onProgress === 'function') {
      onProgress({
        completed: completedJobs,
        total: totalJobs,
        currentLabel,
        sourcesSucceeded: Array.from(sourcesSucceeded),
        sourcesFailed: Array.from(sourcesFailed),
        sourcesBlocked: Array.from(sourcesBlocked)
      })
    }
  }

  const runJob = async (job, queueRef) => {
    if (sourcesBlocked.has(job.sourceKey)) {
      completedJobs++
      emitProgress(job.label || job.sourceLabel)
      return
    }
    emitProgress(job.label || job.sourceLabel)
    try {
      const headers = authToken ? { Authorization: `Bearer ${authToken}` } : {}
      const res = await fetch(`/api/sync-gaming?scrape=true&${job.query}`, {
        credentials: 'same-origin',
        headers,
        signal: AbortSignal.timeout(45000)
      })
      if (res.status === 429 || res.status === 403 || res.status === 503) {
        sourcesBlocked.add(job.sourceKey)
        lastErrors[job.sourceKey] = `HTTP ${res.status} — pausa preventiva para no saturar`
        return
      }
      const json = await res.json().catch(() => null)
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`)
      if (json?.blockedByOrigin) {
        sourcesBlocked.add(job.sourceKey)
        lastErrors[job.sourceKey] = `HTTP ${json.httpStatus || 403} / Timeout — circuito pausado para proteger el sitio`
        return
      }
      if (!json || (!json.scrapedLive && !json.success) || !Array.isArray(json.items)) {
        throw new Error(json?.error || 'Sin respuesta en vivo')
      }
      if (json.items.length > 0) {
        batches.push({
          sourceKey: job.sourceKey,
          sourceLabel: job.sourceLabel,
          items: json.items
        })
        sourcesSucceeded.add(job.sourceKey)
      } else {
        sourcesFailed.add(job.sourceKey)
        lastErrors[job.sourceKey] = 'No se detectaron productos compatibles en la página.'
      }

      if (job.isJdaFirstChunk && Number(json.totalPages) > 12) {
        const tp = Number(json.totalPages)
        for (let ps = 12; ps < tp; ps += 12) {
          queueRef.push({
            sourceKey: 'juegosdigitalesargentina',
            sourceLabel: 'Juegos Digitales Argentina',
            label: `JDA (${job.cat} p${ps + 1})`,
            query: `source=juegosdigitalesargentina&cat=${encodeURIComponent(job.cat)}&pageStart=${ps}&pageLimit=12`
          })
          totalJobs++
        }
      }
    } catch (err) {
      console.warn(`[Sync Gaming] Fallo suave en ${job.label || job.sourceLabel}:`, err?.message || err)
      sourcesFailed.add(job.sourceKey)
      lastErrors[job.sourceKey] = err?.message || 'Error de conexión'
      if (/timeout|aborted/i.test(String(err?.message || '')) && !sourcesSucceeded.has(job.sourceKey)) {
        sourcesBlocked.add(job.sourceKey)
      }
    } finally {
      completedJobs++
      emitProgress(job.label || job.sourceLabel)
    }
  }

  const runProviderLane = async ([_sourceKey, queue]) => {
    for (let i = 0; i < queue.length; i++) {
      const job = queue[i]
      if (sourcesBlocked.has(job.sourceKey)) {
        completedJobs++
        emitProgress(job.label || job.sourceLabel)
        continue
      }
      await runJob(job, queue)
      if (i + 1 < queue.length && !sourcesBlocked.has(job.sourceKey)) {
        await sleep(650)
      }
    }
  }

  // Como máximo 2 tiendas diferentes ejecutándose en paralelo; cada tienda va estrictamente en serie con pausa suave
  const maxConcurrentProviders = Math.min(2, providerQueues.length || 1)
  const providerWorkers = Array.from({ length: maxConcurrentProviders }, async () => {
    while (providerQueues.length > 0) {
      const nextLane = providerQueues.shift()
      if (nextLane) await runProviderLane(nextLane)
    }
  })
  await Promise.all(providerWorkers)

  return {
    batches,
    sourcesSucceeded: Array.from(sourcesSucceeded),
    sourcesFailed: Array.from(sourcesFailed).filter(k => !sourcesSucceeded.has(k) && !sourcesBlocked.has(k)),
    sourcesBlocked: Array.from(sourcesBlocked).filter(k => !sourcesSucceeded.has(k)),
    lastErrors
  }
}

export async function fetchSingleSiteScrape(site, authToken = '', onProgress = null) {
  if (!site || !site.key) {
    return { batches: [], sourcesSucceeded: [], sourcesFailed: [], sourcesBlocked: [], lastErrors: { site: 'Sitio inválido' } }
  }
  const normalizedSite = {
    ...site,
    enabled: true,
    url: normalizeScrapeUrl(site.url || '')
  }
  const singleRes = await fetchLiveGamingScrapes([normalizedSite], onProgress, authToken, { onlyProvided: true })
  const batches = (singleRes.batches || []).filter(b => b.sourceKey === site.key)
  const totalItems = batches.reduce((acc, b) => acc + (b.items?.length || 0), 0)
  return {
    ...singleRes,
    batches,
    totalItems
  }
}

function openGamingIdb() {
  if (typeof window === 'undefined' || !window.indexedDB) return Promise.resolve(null)
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE)
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export async function saveLiveGamingCatalogToIdb(products = [], bundleSignature = '', extra = {}) {
  const db = await openGamingIdb()
  if (!db) return false
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      tx.objectStore(IDB_STORE).put({
        products,
        bundleSignature,
        scrapedAtMs: Date.now(),
        ...extra
      }, IDB_KEY)
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}

export async function loadLiveGamingCatalogFromIdb() {
  const db = await openGamingIdb()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly')
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY)
      req.onsuccess = () => resolve(req.result || null)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}
