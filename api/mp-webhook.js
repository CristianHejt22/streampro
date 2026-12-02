import crypto from 'crypto'
import { MercadoPagoConfig, Payment } from 'mercadopago'
import https from 'https'
import { applyApiSecurityHeaders, constantTimeEqual } from './_security.js'

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function verifyMercadoPagoSignature(req, paymentId) {
  const secret = (process.env.MP_WEBHOOK_SECRET || '').trim()
  if (!secret) return true

  const xSignature = String(req?.headers?.['x-signature'] || '')
  const xRequestId = String(req?.headers?.['x-request-id'] || '')
  if (!xSignature || !paymentId) return false

  const parts = {}
  xSignature.split(',').forEach(part => {
    const [k, v] = part.split('=').map(s => s.trim())
    if (k && v) parts[k] = v
  })

  if (!parts.ts || !parts.v1) return false
  const manifest = `id:${paymentId};request-id:${xRequestId};ts:${parts.ts};`
  const expected = crypto.createHmac('sha256', secret).update(manifest).digest('hex')
  return constantTimeEqual(parts.v1.toLowerCase(), expected.toLowerCase())
}

function sendTelegramMessage(token, chatId, text) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify({
      chat_id: chatId,
      text: text,
      parse_mode: 'HTML',
      disable_web_page_preview: true
    })

    const req = https.request({
      hostname: 'api.telegram.org',
      path: `/bot${token}/sendMessage`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    }, res => {
      let data = ''
      res.on('data', chunk => data += chunk)
      res.on('end', () => {
        try {
          resolve(JSON.parse(data))
        } catch {
          resolve({ raw: data })
        }
      })
    })

    req.on('error', reject)
    req.write(postData)
    req.end()
  })
}

export default async function handler(req, res) {
  applyApiSecurityHeaders(req, res, {
    methods: 'GET,POST,OPTIONS',
    noStore: true,
    publicRead: false
  })

  if (req.method === 'OPTIONS') {
    return res.status(204).end()
  }

  // Mercado Pago envía notificaciones por POST (o GET en ciertos tests de IPN)
  const query = req.query || {}
  const body = req.body || {}

  const paymentId =
    body?.data?.id ||
    body?.id ||
    query['data.id'] ||
    query?.id ||
    null

  const type = body?.type || body?.action || query?.type || query?.topic || ''

  if (!paymentId) {
    return res.status(200).json({ received: true, message: 'Ping de webhook recibido correctamente.' })
  }

  if (!verifyMercadoPagoSignature(req, paymentId)) {
    console.warn(`[MP WEBHOOK] Firma HMAC inválida rechazada para pago ${paymentId}`)
    return res.status(401).json({ received: false, error: 'Invalid webhook signature' })
  }

  if (type && !String(type).includes('payment')) {
    return res.status(200).json({ received: true, type, ignored: true })
  }

  const accessToken = (
    process.env.MP_ACCESS_TOKEN || 
    process.env.MERCADOPAGO_ACCESS_TOKEN || 
    ''
  ).trim()

  if (!accessToken) {
    console.warn('[MP WEBHOOK] Recibido pago pero MP_ACCESS_TOKEN no está definido en variables de entorno.')
    return res.status(200).json({ received: true, warning: 'MP_ACCESS_TOKEN missing' })
  }

  try {
    const client = new MercadoPagoConfig({ accessToken })
    const paymentClient = new Payment(client)

    const payment = await paymentClient.get({ id: String(paymentId) })

    if (!payment) {
      return res.status(200).json({ received: true, error: 'Payment not found on MP' })
    }

    const orderId = payment.external_reference || 'SIN_ORDEN'
    const status = payment.status
    const statusDetail = payment.status_detail || ''
    const amount = payment.transaction_amount || 0
    const paymentMethod = payment.payment_method_id || 'Mercado Pago'
    const paymentType = payment.payment_type_id || ''
    const payerEmail = payment.payer?.email || 'No especificado'
    const payerName = `${payment.payer?.first_name || ''} ${payment.payer?.last_name || ''}`.trim() || 'Cliente'

    console.log(`[MP WEBHOOK] Pago ID ${paymentId} para Orden #${orderId}: Status=${status} ($${amount} ARS)`)

    // NOTIFICAR POR TELEGRAM SI EL PAGO FUE APROBADO
    if (status === 'approved') {
      const telegramMsg = [
        '<b>💰 PAGO APROBADO EN MERCADO PAGO 🇦🇷</b>',
        '',
        `📦 <b>N° de Orden:</b> <code>#${escapeHtml(orderId)}</code>`,
        `💵 <b>Monto Acreditado:</b> <code>$${Number(amount).toLocaleString()} ARS</code>`,
        `💳 <b>Medio de Pago:</b> ${escapeHtml(String(paymentMethod).toUpperCase())} (${escapeHtml(paymentType)})`,
        `👤 <b>Pagador:</b> ${escapeHtml(payerName)} (<code>${escapeHtml(payerEmail)}</code>)`,
        `🆔 <b>ID Mercado Pago:</b> <code>${escapeHtml(paymentId)}</code>`,
        `⏱️ <b>Estado:</b> Aprobado Inmediato (${escapeHtml(statusDetail)})`,
        '',
        '⚡ <b>Acción Requerida:</b>',
        'Verificar pedido en el Panel Admin y entregar credenciales en <b>60 a 90 min</b>.'
      ].join('\n')

      const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim()
      const chatId = (process.env.TELEGRAM_CHAT_ID || '').trim()

      if (token && chatId) {
        try {
          await sendTelegramMessage(token, chatId, telegramMsg)
          console.log(`[MP WEBHOOK] Alerta Telegram enviada con éxito para orden #${orderId}`)
        } catch (tgErr) {
          console.error('[MP WEBHOOK] Error enviando Telegram:', tgErr.message)
        }
      } else {
        console.warn('[MP WEBHOOK] TELEGRAM_BOT_TOKEN o TELEGRAM_CHAT_ID no configurados en servidor.')
      }
    }

    return res.status(200).json({
      received: true,
      paymentId,
      orderId,
      status,
      amount
    })
  } catch (err) {
    console.error(`[MP WEBHOOK] Error procesando pago ID ${paymentId}:`, err.message)
    // Siempre responder 200 a Mercado Pago para evitar reintentos en bucle
    return res.status(200).json({ received: true, error: err.message })
  }
}
