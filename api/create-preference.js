import { MercadoPagoConfig, Preference } from 'mercadopago'
import {
  applyApiSecurityHeaders,
  checkRateLimit,
  isOriginAllowed,
  sanitizeSecurityInput,
  sendRateLimitResponse,
  validateCheckoutItemsSecurity
} from './_security.js'

export default async function handler(req, res) {
  const { blockedExternalOrigin } = applyApiSecurityHeaders(req, res, {
    methods: 'POST,OPTIONS',
    noStore: true
  })

  if (req.method === 'OPTIONS') {
    if (blockedExternalOrigin) return res.status(403).json({ error: 'Origen externo no autorizado.' })
    return res.status(204).end()
  }

  if (blockedExternalOrigin) {
    return res.status(403).json({ error: 'Origen no autorizado para generar preferencias de pago.' })
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido. Utiliza POST.' })
  }

  const rateResult = checkRateLimit(req, 'create_preference', {
    maxRequests: 25,
    windowMs: 5 * 60 * 1000,
    blockMs: 5 * 60 * 1000
  })
  if (!rateResult.allowed) {
    return sendRateLimitResponse(res, rateResult)
  }

  try {
    const cleanBody = sanitizeSecurityInput(req.body || {})
    const {
      items = [],
      orderId,
      walletAmountApplied = 0,
      returnShopSlug = '',
      payerName = '',
      payerEmail = '',
      payerPhone = '',
      origin = 'https://streamepro.me',
      customAccessToken = ''
    } = cleanBody

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'El carrito no contiene productos para cobrar.' })
    }

    const safeCustomToken = /^(APP_USR-|TEST-)[A-Za-z0-9_-]{10,}$/.test(String(customAccessToken || '').trim())
      ? String(customAccessToken).trim()
      : ''

    // Prioridad del Access Token:
    // 1) Variable de entorno segura del servidor (salvo token válido específico de tienda distribuidor)
    const accessToken = (
      safeCustomToken ||
      process.env.MP_ACCESS_TOKEN ||
      process.env.MERCADOPAGO_ACCESS_TOKEN ||
      ''
    ).trim()

    if (!accessToken) {
      return res.status(400).json({
        error: 'Mercado Pago no está configurado. Por favor ingresa tu Access Token en el Panel de Administración o configura la variable de entorno MP_ACCESS_TOKEN.',
        missingCredentials: true
      })
    }

    const cleanOrderId = String(orderId || `ORD-${Date.now().toString().slice(-6)}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48)
    const validation = await validateCheckoutItemsSecurity(items, req, cleanOrderId, { walletAmountApplied: Number(walletAmountApplied || 0) })
    if (!validation.valid) {
      return res.status(400).json({
        error: validation.error || 'Error de validación en los precios del carrito.',
        securityBlocked: true
      })
    }

    const client = new MercadoPagoConfig({
      accessToken,
      options: { timeout: 10000 }
    })

    const safeOrigin = isOriginAllowed(origin) ? String(origin).replace(/\/$/, '') : 'https://streamepro.me'
    const cleanSlug = String(returnShopSlug || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48)
    const returnBase = cleanSlug ? `${safeOrigin}/${encodeURIComponent(cleanSlug)}` : `${safeOrigin}/`
    const mpItems = validation.sanitizedItems.map((item, idx) => ({
      id: item.id || `ITEM-${idx + 1}`,
      title: String(item.title || 'Servicio Digital StreamePro').slice(0, 255),
      description: String(item.description || 'Licencia Oficial StreamePro').slice(0, 255),
      picture_url: item.picture_url || 'https://image.api.playstation.com/vulcan/ap/rnd/202203/0302/bZ1JTRXzoyl3hkcsloKcCgdB.jpg',
      quantity: item.quantity,
      unit_price: item.unit_price,
      currency_id: 'ARS'
    }))

    const preference = new Preference(client)
    const preferenceData = {
      body: {
        items: mpItems,
        external_reference: cleanOrderId,
        payer: {
          name: String(payerName || 'Cliente StreamePro').slice(0, 120),
          email: String(payerEmail || 'cliente@streamepro.me').slice(0, 120),
          phone: {
            number: payerPhone ? String(payerPhone).replace(/[^0-9]/g, '').slice(0, 20) : ''
          }
        },
        back_urls: {
          success: `${returnBase}?mp_status=approved&order_id=${cleanOrderId}`,
          pending: `${returnBase}?mp_status=pending&order_id=${cleanOrderId}`,
          failure: `${returnBase}?mp_status=failure&order_id=${cleanOrderId}`
        },
        auto_return: 'approved',
        notification_url: 'https://streamepro.me/api/mp-webhook',
        statement_descriptor: 'STREAMEPRO',
        binary_mode: false
      }
    }

    const response = await preference.create(preferenceData)

    return res.status(200).json({
      success: true,
      orderId: cleanOrderId,
      preferenceId: response.id,
      initPoint: response.init_point,
      sandboxInitPoint: response.sandbox_init_point
    })
  } catch (error) {
    console.error('Error al crear preferencia en Mercado Pago:', error)
    return res.status(500).json({ 
      error: error.message || 'Error al conectar con Mercado Pago para generar el link de pago.' 
    })
  }
}
