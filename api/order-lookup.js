import { OFFICIAL_FIREBASE_CONFIG } from '../src/services/firebase.js'
import { applyApiSecurityHeaders, checkRateLimit, sendRateLimitResponse } from './_security.js'

function decodeFirestoreValue(val) {
  if (!val || typeof val !== 'object') return null
  if ('stringValue' in val) return val.stringValue
  if ('integerValue' in val) return parseInt(val.integerValue, 10)
  if ('doubleValue' in val) return Number(val.doubleValue)
  if ('booleanValue' in val) return Boolean(val.booleanValue)
  if ('nullValue' in val) return null
  if ('arrayValue' in val) {
    return Array.isArray(val.arrayValue.values)
      ? val.arrayValue.values.map(decodeFirestoreValue)
      : []
  }
  if ('mapValue' in val) {
    const out = {}
    const fields = val.mapValue.fields || {}
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v)
    }
    return out
  }
  return null
}

function decodeFirestoreDoc(doc) {
  if (!doc || !doc.fields) return null
  const out = {}
  for (const [k, v] of Object.entries(doc.fields)) {
    out[k] = decodeFirestoreValue(v)
  }
  if (!out.id && doc.name) {
    out.id = doc.name.split('/').pop()
  }
  return out
}

function sanitizeOrderForClientPortal(order) {
  if (!order || typeof order !== 'object') return null
  return {
    id: order.id || '',
    clientNumber: order.clientNumber || order.customerNumber || '',
    customerName: order.customerName || '',
    platform: order.platform || order.serviceName || '',
    planLabel: order.planLabel || '',
    status: order.status || 'pending',
    total: Number(order.total || order.clientPrice || order.amount || 0),
    createdAt: order.createdAt || '',
    updatedAt: order.updatedAt || '',
    hasReceipt: Boolean(order.hasReceipt || order.receiptStatus),
    receiptStatus: order.receiptStatus || '',
    paymentMethod: order.paymentMethod || ''
  }
}

export default async function handler(req, res) {
  const { blockedExternalOrigin } = applyApiSecurityHeaders(req, res, {
    methods: 'POST,OPTIONS',
    noStore: true
  })

  if (req.method === 'OPTIONS') {
    if (blockedExternalOrigin) return res.status(403).json({ error: 'Origen no autorizado.' })
    return res.status(204).end()
  }

  if (blockedExternalOrigin) {
    return res.status(403).json({ error: 'Origen no autorizado.' })
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido' })
  }

  const limitRes = checkRateLimit(req, 'order_lookup', {
    maxRequests: 15,
    windowMs: 5 * 60 * 1000,
    blockMs: 5 * 60 * 1000
  })
  if (!limitRes.allowed) {
    return sendRateLimitResponse(res, limitRes)
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {}
  const rawQuery = String(body.query || '').trim()
  const digits = rawQuery.replace(/[^0-9]/g, '')

  if (rawQuery.length < 4 && digits.length < 6) {
    return res.status(400).json({
      error: 'Ingresa al menos tu N° de pedido exacto o tus últimos 8 dígitos de WhatsApp.'
    })
  }

  try {
    const projectId = OFFICIAL_FIREBASE_CONFIG.projectId
    const directDocUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/orders/${encodeURIComponent(rawQuery)}`
    const directRes = await fetch(directDocUrl)

    if (directRes.ok) {
      const json = await directRes.json()
      const decoded = decodeFirestoreDoc(json)
      const safeOrder = sanitizeOrderForClientPortal(decoded)
      return res.status(200).json({
        success: true,
        orders: safeOrder ? [safeOrder] : []
      })
    }

    return res.status(200).json({ success: true, orders: [] })
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Error consultando pedido' })
  }
}
