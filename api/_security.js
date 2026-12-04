import crypto from 'crypto'
import { STREAMING_PLANS_FALLBACK } from './_catalogLookup.js'
import { OFFICIAL_COMBOS_CATALOG } from '../src/services/officialCombosData.js'
import { fetchStoreSettingsViaRest } from '../src/services/firebase.js'

const RATE_BUCKETS = new Map()
const RATE_CLEANUP_INTERVAL_MS = 5 * 60 * 1000
let lastRateCleanup = 0

const ALLOWED_STATIC_ORIGINS = new Set([
  'https://streamepro.me',
  'https://www.streamepro.me',
  'https://streamepro.vercel.app',
  'https://streampro.vercel.app'
])

let cachedCatalogSettings = null
let cachedCatalogFetchedAt = 0
const CATALOG_CACHE_TTL_MS = 60 * 1000

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32).toString('hex')

export function getClientIp(req) {
  const fwd = req?.headers?.['x-forwarded-for']
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim()
  }
  return req?.headers?.['x-real-ip'] || req?.socket?.remoteAddress || 'unknown'
}

export function isOriginAllowed(origin) {
  if (!origin || typeof origin !== 'string') return false
  const clean = origin.trim().replace(/\/+$/, '')
  if (ALLOWED_STATIC_ORIGINS.has(clean)) return true
  const envOrigin = (process.env.ALLOWED_ORIGIN || '').trim().replace(/\/+$/, '')
  if (envOrigin && clean === envOrigin) return true

  try {
    const parsed = new URL(clean)
    if (parsed.protocol === 'https:' && parsed.hostname === 'streamepro.me') return true
    if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.streamepro.me')) return true
    if (parsed.protocol === 'https:' && /^[a-z0-9-]+\.vercel\.app$/i.test(parsed.hostname)) {
      return /^(streamepro|streampro)(?:-[a-z0-9-]+)?\.vercel\.app$/i.test(parsed.hostname)
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true
    }
  } catch {
    return false
  }
  return false
}

/**
 * Applies strict security headers and validated CORS headers.
 * Returns { allowedOrigin, blockedExternalOrigin }
 */
export function applyApiSecurityHeaders(req, res, options = {}) {
  const {
    methods = 'GET,POST,OPTIONS',
    headers = 'Content-Type, Authorization, X-Admin-Session, X-Requested-With',
    noStore = true,
    allowCredentials = true,
    publicRead = false
  } = options

  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('X-XSS-Protection', '1; mode=block')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self)')
  if (noStore) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  }

  const origin = req?.headers?.origin
  let allowedOrigin = null
  let blockedExternalOrigin = false

  if (origin) {
    if (isOriginAllowed(origin)) {
      allowedOrigin = origin.trim().replace(/\/+$/, '')
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin)
      if (allowCredentials) {
        res.setHeader('Access-Control-Allow-Credentials', 'true')
      }
      res.setHeader('Vary', 'Origin')
    } else if (publicRead) {
      res.setHeader('Access-Control-Allow-Origin', '*')
    } else {
      blockedExternalOrigin = true
      res.setHeader('Vary', 'Origin')
    }
  } else if (publicRead) {
    res.setHeader('Access-Control-Allow-Origin', '*')
  }

  res.setHeader('Access-Control-Allow-Methods', methods)
  res.setHeader('Access-Control-Allow-Headers', headers)
  res.setHeader('Access-Control-Max-Age', '3600')

  return { allowedOrigin, blockedExternalOrigin }
}

/**
 * Sliding-window IP rate limiter.
 */
export function checkRateLimit(req, bucket, { maxRequests = 30, windowMs = 60 * 1000, blockMs = 0 } = {}) {
  const now = Date.now()
  if (now - lastRateCleanup > RATE_CLEANUP_INTERVAL_MS) {
    lastRateCleanup = now
    for (const [key, entry] of RATE_BUCKETS.entries()) {
      const oldestValid = now - Math.max(windowMs, blockMs || windowMs)
      entry.hits = entry.hits.filter(ts => ts > oldestValid)
      if (entry.hits.length === 0 && (!entry.blockedUntil || entry.blockedUntil < now)) {
        RATE_BUCKETS.delete(key)
      }
    }
  }

  const ip = getClientIp(req)
  const key = `${bucket}:${ip}`
  let entry = RATE_BUCKETS.get(key)
  if (!entry) {
    entry = { hits: [], blockedUntil: 0 }
    RATE_BUCKETS.set(key, entry)
  }

  if (entry.blockedUntil && now < entry.blockedUntil) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.blockedUntil - now) / 1000))
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec,
      limit: maxRequests
    }
  }

  entry.hits = entry.hits.filter(ts => now - ts < windowMs)
  if (entry.hits.length >= maxRequests) {
    if (blockMs > 0) {
      entry.blockedUntil = now + blockMs
    }
    const oldest = entry.hits[0] || now
    const retryAfterSec = Math.max(1, Math.ceil(((blockMs ? entry.blockedUntil : oldest + windowMs) - now) / 1000))
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec,
      limit: maxRequests
    }
  }

  entry.hits.push(now)
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - entry.hits.length),
    retryAfterSec: 0,
    limit: maxRequests
  }
}

export function resetRateLimitBucket(req, bucket) {
  const ip = getClientIp(req)
  RATE_BUCKETS.delete(`${bucket}:${ip}`)
}

export function sendRateLimitResponse(res, limitResult) {
  res.setHeader('Retry-After', String(limitResult.retryAfterSec || 60))
  res.setHeader('X-RateLimit-Limit', String(limitResult.limit || 0))
  res.setHeader('X-RateLimit-Remaining', '0')
  return res.status(429).json({
    error: `Demasiadas solicitudes desde tu IP. Por seguridad, espera ${limitResult.retryAfterSec}s antes de reintentar.`,
    retryAfterSec: limitResult.retryAfterSec
  })
}

export function constantTimeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8')
  const bufB = Buffer.from(String(b || ''), 'utf8')
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA)
    return false
  }
  return crypto.timingSafeEqual(bufA, bufB)
}

export function hashPasswordPbkdf2Server(password, iterations = 120000) {
  const pwd = String(password || '')
  if (!pwd) throw new Error('Contraseña vacía')
  const salt = crypto.randomBytes(16)
  const derived = crypto.pbkdf2Sync(pwd, salt, iterations, 32, 'sha256')
  return `pbkdf2_sha256$${iterations}$${salt.toString('base64')}$${derived.toString('base64')}`
}

export function verifyPasswordPbkdf2Server(password, storedHash) {
  const pwd = String(password || '')
  const stored = String(storedHash || '').trim()
  if (!pwd || !stored) return false

  if (stored.startsWith('pbkdf2_sha256$')) {
    const parts = stored.split('$')
    if (parts.length !== 4) return false
    const iterations = parseInt(parts[1], 10)
    if (!Number.isFinite(iterations) || iterations < 10000 || iterations > 1000000) return false
    const salt = Buffer.from(parts[2], 'base64')
    const expected = Buffer.from(parts[3], 'base64')
    const actual = crypto.pbkdf2Sync(pwd, salt, iterations, expected.length, 'sha256')
    if (actual.length !== expected.length) return false
    return crypto.timingSafeEqual(actual, expected)
  }

  return constantTimeEqual(pwd, stored)
}

function getSessionSecret() {
  const envSecret = (
    process.env.AUTH_SESSION_SECRET ||
    process.env.ADMIN_PASSWORD_HASH ||
    process.env.MP_WEBHOOK_SECRET ||
    ''
  ).trim()
  return envSecret || EPHEMERAL_FALLBACK_KEY
}

function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

function fromBase64Url(str) {
  let s = String(str || '').replace(/-/g, '+').replace(/_/g, '/')
  while (s.length % 4) s += '='
  return Buffer.from(s, 'base64')
}

export function signSessionToken(payload, ttlMs = 12 * 60 * 60 * 1000) {
  const body = {
    ...payload,
    iat: Date.now(),
    exp: Date.now() + ttlMs
  }
  const encoded = toBase64Url(JSON.stringify(body))
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest()
  return `v1.${encoded}.${toBase64Url(sig)}`
}

export function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null
  const parts = token.trim().split('.')
  if (parts.length !== 3 || parts[0] !== 'v1') return null

  const [, encoded, sigPart] = parts
  const expectedSig = toBase64Url(
    crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest()
  )
  if (!constantTimeEqual(sigPart, expectedSig)) return null

  try {
    const parsed = JSON.parse(fromBase64Url(encoded).toString('utf8'))
    if (!parsed || typeof parsed !== 'object') return null
    if (!parsed.exp || Date.now() > Number(parsed.exp)) return null
    return parsed
  } catch {
    return null
  }
}

export function parseCookies(req) {
  const raw = req?.headers?.cookie || ''
  const out = {}
  raw.split(';').forEach(pair => {
    const idx = pair.indexOf('=')
    if (idx <= 0) return
    const key = pair.slice(0, idx).trim()
    const val = pair.slice(idx + 1).trim()
    try {
      out[key] = decodeURIComponent(val)
    } catch {
      out[key] = val
    }
  })
  return out
}

export function extractAdminSession(req) {
  const authHeader = String(req?.headers?.authorization || '')
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const session = verifySessionToken(authHeader.slice(7).trim())
    if (session && session.role === 'admin') return session
  }

  const headerToken = req?.headers?.['x-admin-session']
  if (headerToken) {
    const session = verifySessionToken(String(headerToken))
    if (session && session.role === 'admin') return session
  }

  const cookies = parseCookies(req)
  if (cookies.sp_admin_session) {
    const session = verifySessionToken(cookies.sp_admin_session)
    if (session && session.role === 'admin') return session
  }

  return null
}

export function buildAdminSessionCookie(token, maxAgeSec = 12 * 3600) {
  const isProd = process.env.VERCEL === '1' || process.env.NODE_ENV === 'production'
  const parts = [
    `sp_admin_session=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`
  ]
  if (isProd) parts.push('Secure')
  return parts.join('; ')
}

export function clearAdminSessionCookie() {
  return buildAdminSessionCookie('', 0)
}

export function sanitizeSecurityInput(val, depth = 0) {
  if (depth > 8 || val === null || val === undefined) return val
  if (typeof val === 'string') {
    return val
      .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
      .replace(/javascript\s*:/gi, '')
      .replace(/\0/g, '')
  }
  if (Array.isArray(val)) {
    return val.map(v => sanitizeSecurityInput(v, depth + 1))
  }
  if (typeof val === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(val)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue
      out[k] = sanitizeSecurityInput(v, depth + 1)
    }
    return out
  }
  return val
}

async function getAuthoritativeCatalog(timeoutMs = 2500) {
  const now = Date.now()
  if (cachedCatalogSettings && now - cachedCatalogFetchedAt < CATALOG_CACHE_TTL_MS) {
    return cachedCatalogSettings
  }
  try {
    const res = await Promise.race([
      fetchStoreSettingsViaRest(),
      new Promise(resolve => setTimeout(() => resolve(null), timeoutMs))
    ])
    if (res && typeof res === 'object') {
      cachedCatalogSettings = res
      cachedCatalogFetchedAt = now
    }
  } catch {
    // fallback gracefully
  }
  return cachedCatalogSettings || {}
}

function normalizePriceKey(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function resolveKnownCatalogPrice(item, cloudSettings) {
  const itemType = String(item?.itemType || '').toLowerCase().trim()
  if (itemType === 'physical' || itemType === 'gaming' || itemType === 'giftcard') {
    return 0
  }

  const itemId = String(item?.id || '').trim()
  const titleNorm = normalizePriceKey(item?.title || item?.name || '')
  const descNorm = normalizePriceKey(item?.description || '')

  if (
    titleNorm.includes('tarjeta de regalo') ||
    titleNorm.includes('gift card') ||
    titleNorm.includes('envio')
  ) {
    return 0
  }

  // 1. Combos / Paquetes
  const cloudPkgs = Array.isArray(cloudSettings?.packages) ? cloudSettings.packages : []
  const allPkgs = [...cloudPkgs, ...OFFICIAL_COMBOS_CATALOG]
  const matchedPkg = allPkgs.find(p => {
    if (!p) return false
    const pid = String(p.id || '').trim()
    if (pid && itemId && (itemId === pid || itemId.startsWith(`${pid}-`) || itemId.startsWith(`${pid}_`))) {
      return true
    }
    const pTitle = normalizePriceKey(p.title)
    return pTitle && titleNorm && (titleNorm === pTitle || titleNorm.includes(pTitle))
  })
  if (matchedPkg) {
    const pkgPrice = Number(matchedPkg.promoPrice || matchedPkg.originalPrice || 0)
    if (pkgPrice > 0) return pkgPrice
  }

  // 2. Planes de Streaming (nube primero, fallback oficial después)
  const pricingCatalog = cloudSettings?.pricingCatalog && typeof cloudSettings.pricingCatalog === 'object'
    ? cloudSettings.pricingCatalog
    : {}

  for (const platKey of Object.keys(STREAMING_PLANS_FALLBACK)) {
    const platNorm = normalizePriceKey(platKey)
    if (!platNorm) continue
    if (
      titleNorm.includes(platNorm) ||
      descNorm.startsWith(platNorm) ||
      normalizePriceKey(item?.platform || '') === platNorm
    ) {
      // Evitar colisiones entre variantes de la misma marca
      if (platKey === 'Netflix' && (titleNorm.includes('perfil extra') || descNorm.includes('perfil extra'))) {
        continue
      }
      if (platKey === 'Disney+' && (titleNorm.includes('copia') || descNorm.includes('copia') || titleNorm.includes('standar') || descNorm.includes('anuncio'))) {
        continue
      }
      const plansObj = pricingCatalog[platKey]?.plans || STREAMING_PLANS_FALLBACK[platKey] || {}
      const planEntries = Object.entries(plansObj)
      for (const [planKey, planData] of planEntries) {
        const labelNorm = normalizePriceKey(planData?.label || planKey)
        if (
          titleNorm.includes(labelNorm) ||
          descNorm.includes(labelNorm) ||
          titleNorm.includes(normalizePriceKey(planKey))
        ) {
          const p = Number(planData?.clientPrice || 0)
          if (p > 0) return p
        }
      }
      // Match first plan minimum if only platform matches
      const minPlanPrice = planEntries
        .map(([, p]) => Number(p?.clientPrice || 0))
        .filter(n => n > 0)
        .sort((a, b) => a - b)[0]
      if (minPlanPrice > 0) return minPlanPrice
    }
  }

  return 0
}

function normalizeMpPictureUrl(rawUrl) {
  const s = String(rawUrl || '').trim()
  if (!s) return ''
  if (/^https:\/\//i.test(s)) return s.slice(0, 400)
  if (s.startsWith('/')) return `https://streamepro.me${s}`.slice(0, 400)
  return ''
}

/**
 * Validates checkout line items against tampering (negative/zero/$1 prices or underpriced known plans).
 * Legitimate Admin tests (`TEST-...`) require an active Admin session cookie/header.
 */
export async function validateCheckoutItemsSecurity(items, req, orderId = '', options = {}) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 40) {
    return { valid: false, error: 'Lista de ítems inválida para el pago.' }
  }

  const isAdminSession = Boolean(extractAdminSession(req))
  const isTestOrder = String(orderId || '').startsWith('TEST-')
  if (isTestOrder && isAdminSession) {
    return {
      valid: true,
      sanitizedItems: items.map((item, idx) => ({
        id: String(item?.id || `TEST-${idx + 1}`).slice(0, 80),
        title: String(item?.title || item?.name || 'Verificación StreamePro').slice(0, 140),
        description: String(item?.description || 'Prueba de Integración Admin').slice(0, 200),
        quantity: Math.max(1, parseInt(item?.quantity ?? 1, 10) || 1),
        unit_price: Math.max(1, Math.round(Number(item?.unit_price ?? item?.unitPrice ?? item?.price ?? 100))),
        currency_id: 'ARS'
      }))
    }
  }

  const cloudSettings = await getAuthoritativeCatalog()
  const sanitizedItems = []
  const walletApplied = Math.max(0, Number(options?.walletAmountApplied || 0))
  let totalPaid = 0
  let totalFloorRequired = 0

  for (const item of items) {
    const qty = parseInt(item?.quantity ?? 1, 10)
    const rawPrice = Number(item?.unitPrice ?? item?.price ?? 0)
    const title = String(item?.title || item?.name || 'Servicio StreamePro').slice(0, 140)

    if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
      return { valid: false, error: `Cantidad inválida para "${title}".` }
    }
    if (!Number.isFinite(rawPrice) || rawPrice < 500 || rawPrice > 25000000) {
      return {
        valid: false,
        error: `Precio inválido detectado en "${title}". Mínimo operativo: $500 ARS.`
      }
    }

    const catalogFloor = resolveKnownCatalogPrice(item, cloudSettings)
    totalPaid += rawPrice * qty
    if (catalogFloor > 0) {
      totalFloorRequired += Math.floor(catalogFloor * 0.45) * qty
    } else {
      totalFloorRequired += rawPrice * qty
    }

    const safePictureUrl = normalizeMpPictureUrl(item?.image)
    sanitizedItems.push({
      id: String(item?.id || 'ITEM').slice(0, 80),
      title,
      description: String(item?.description || 'Servicio Digital StreamePro').slice(0, 200),
      quantity: qty,
      unit_price: Math.round(rawPrice),
      currency_id: 'ARS',
      ...(safePictureUrl ? { picture_url: safePictureUrl } : {})
    })
  }

  // Allow up to 55% promotional discount + wallet balance deduction without breaking partial-wallet MP checkouts
  if (totalFloorRequired > 0 && (totalPaid + walletApplied) < totalFloorRequired && !isAdminSession) {
    return {
      valid: false,
      error: 'Precio adulterado rechazado en la validación de catálogo oficial.'
    }
  }

  return { valid: true, sanitizedItems }
}
