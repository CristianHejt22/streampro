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

function sanitizeOrderForClientPortal(order, orderType = 'digital') {
  if (!order || typeof order !== 'object') return null
  return {
    id: order.id || '',
    orderType: order.orderType || orderType,
    clientNumber: order.clientNumber || order.customerNumber || '',
    customerName: order.customerName || '',
    platform: order.platform || order.serviceName || order.itemsSummary || '',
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

async function runCollectionLookup(projectId, collectionId, rawQuery, digits) {
  const out = []
  try {
    const directRes = await fetch(
      `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${collectionId}/${encodeURIComponent(rawQuery)}`,
      { signal: AbortSignal.timeout(4000) }
    )
    if (directRes.ok) {
      const doc = await directRes.json()
      const decoded = decodeFirestoreDoc(doc)
      if (decoded) out.push(decoded)
    }
  } catch {}

  if (out.length === 0) {
    try {
      const queryUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`
      const upperCode = rawQuery.toUpperCase()
      const fieldFilters = []
      if (/^(CLI|ORD|SP|PED)-/i.test(rawQuery)) {
        fieldFilters.push(
          { fieldFilter: { field: { fieldPath: 'clientNumber' }, op: 'EQUAL', value: { stringValue: upperCode } } },
          { fieldFilter: { field: { fieldPath: 'customerNumber' }, op: 'EQUAL', value: { stringValue: upperCode } } }
        )
      }
      for (const structQuery of fieldFilters) {
        const res = await fetch(queryUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId }],
              where: structQuery,
              limit: 10
            }
          }),
          signal: AbortSignal.timeout(4000)
        })
        if (!res.ok) continue
        const rows = await res.json().catch(() => [])
        if (Array.isArray(rows)) {
          rows.forEach(r => {
            if (r?.document) {
              const decoded = decodeFirestoreDoc(r.document)
              if (decoded) out.push(decoded)
            }
          })
        }
        if (out.length > 0) break
      }

      if (out.length === 0 && digits.length >= 8) {
        const listRes = await fetch(
          `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${collectionId}?pageSize=100`,
          { signal: AbortSignal.timeout(4000) }
        )
        if (listRes.ok) {
          const listJson = await listRes.json().catch(() => null)
          const docs = Array.isArray(listJson?.documents) ? listJson.documents : []
          const tail8 = digits.slice(-8)
          docs.forEach(d => {
            const decoded = decodeFirestoreDoc(d)
            if (!decoded) return
            const pDigits = String(decoded.customerPhone || decoded.clientPhone || '').replace(/[^0-9]/g, '')
            if (pDigits.length >= 8 && pDigits.endsWith(tail8)) {
              out.push(decoded)
            }
          })
        }
      }
    } catch {}
  }

  return out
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
  const rawQuery = String(body.query || '').trim().replace(/^#/, '')
  const digits = rawQuery.replace(/[^0-9]/g, '')
  const isOrderCodeQuery = /^(ORD|CLI|SP|PED|GFT)-?[A-Z0-9-]+$/i.test(rawQuery) && rawQuery.length >= 4

  if (!isOrderCodeQuery && digits.length < 8) {
    return res.status(400).json({
      error: 'Ingresa tu N° de pedido exacto (ej: CLI-1234) o los últimos 8 dígitos de tu WhatsApp.'
    })
  }

  try {
    const projectId = OFFICIAL_FIREBASE_CONFIG.projectId
    const [digitalRaw, physicalRaw] = await Promise.all([
      runCollectionLookup(projectId, 'orders', rawQuery, digits),
      runCollectionLookup(projectId, 'physical_orders', rawQuery, digits)
    ])

    const seen = new Set()
    const merged = []
    digitalRaw.forEach(o => {
      const safe = sanitizeOrderForClientPortal(o, 'digital')
      if (safe && safe.id && !seen.has(safe.id)) {
        seen.add(safe.id)
        merged.push(safe)
      }
    })
    physicalRaw.forEach(o => {
      const safe = sanitizeOrderForClientPortal(o, 'physical')
      if (safe && safe.id && !seen.has(safe.id)) {
        seen.add(safe.id)
        merged.push(safe)
      }
    })

    merged.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    return res.status(200).json({ success: true, orders: merged.slice(0, 15) })
  } catch {
    return res.status(500).json({ error: 'Error al consultar el estado del pedido.' })
  }
}
