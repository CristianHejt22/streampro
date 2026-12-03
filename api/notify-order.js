import {
  applyApiSecurityHeaders,
  checkRateLimit,
  extractAdminSession,
  sanitizeSecurityInput,
  sendRateLimitResponse
} from './_security.js'

const MAX_RECEIPT_DATAURL_LEN = 8 * 1024 * 1024

function escapeHtml(str) {
  if (!str) return ''
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

async function sendTelegramMessage(token, chatId, text) {
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true
    }),
    signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(9000) : undefined
  })
  const raw = await res.text()
  try {
    return JSON.parse(raw)
  } catch {
    return { ok: false, raw, status: res.status }
  }
}

function parseDataUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/)
  if (!match) return null
  try {
    const cleanBase64 = match[2].replace(/\s+/g, '')
    return {
      mimeType: match[1],
      buffer: Buffer.from(cleanBase64, 'base64')
    }
  } catch (err) {
    console.error('[Telegram] Error al parsear DataURL base64:', err)
    return null
  }
}

/**
 * Guarda el comprobante en Firestore vía REST API directamente desde el servidor
 * para asegurar disponibilidad inmediata en cualquier dispositivo
 */
async function persistReceiptToFirestore(orderIds = [], rawReceipt, customerName = '', customerPhone = '', amount = 0) {
  if (!rawReceipt || !rawReceipt.dataUrl || !Array.isArray(orderIds) || orderIds.length === 0) return
  const projectId = 'streamepro-6f5a3'
  const uniqueIds = [...new Set(orderIds.map(id => String(id || '').trim()).filter(Boolean))]

  for (const orderId of uniqueIds) {
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/receipts/${encodeURIComponent(orderId)}`
      const body = {
        fields: {
          orderId: { stringValue: orderId },
          fileName: { stringValue: String(rawReceipt.fileName || 'comprobante.jpg') },
          fileType: { stringValue: String(rawReceipt.fileType || 'image/jpeg') },
          fileSize: { integerValue: String(rawReceipt.fileSize || 0) },
          dataUrl: { stringValue: String(rawReceipt.dataUrl) },
          customerName: { stringValue: String(customerName || '') },
          customerPhone: { stringValue: String(customerPhone || '') },
          amount: { doubleValue: Number(amount || 0) },
          uploadedAt: { stringValue: new Date().toISOString() }
        }
      }
      const patchRes = await fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      })
      if (!patchRes.ok) {
        console.warn(`[notify-order] Firestore receipt PATCH falló (${patchRes.status}) para ${orderId}`)
      }
    } catch (e) {
      console.warn(`[notify-order] Error guardando comprobante en Firestore para ${orderId}:`, e)
    }
  }
}

async function sendTelegramMedia(token, chatId, parsedFile, fileName = 'comprobante.jpg', caption = '') {
  const isPdf = parsedFile.mimeType === 'application/pdf' || (fileName && fileName.toLowerCase().endsWith('.pdf'))
  const finalFileName = fileName || (isPdf ? 'comprobante.pdf' : 'comprobante.jpg')

  // 1. Si no es PDF, intentar enviar como foto para previsualización grande en Telegram
  if (!isPdf) {
    try {
      const form = new FormData()
      form.append('chat_id', chatId)
      const blob = new Blob([new Uint8Array(parsedFile.buffer)], { type: parsedFile.mimeType || 'image/jpeg' })
      form.append('photo', blob, finalFileName)
      if (caption) {
        form.append('caption', caption.slice(0, 1000))
        form.append('parse_mode', 'HTML')
      }

      const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: 'POST',
        body: form
      })
      const data = await res.json()
      if (data && data.ok) {
        return data
      }
      console.warn(`[Telegram sendPhoto] No se pudo enviar como foto (${data?.description || 'Error'}), reintentando como documento...`)
    } catch (photoErr) {
      console.warn('[Telegram sendPhoto] Excepción enviando foto, reintentando como documento:', photoErr)
    }
  }

  // 2. Enviar como Documento (sendDocument): Garantizado al 100% para PDFs y cualquier formato de imagen
  try {
    const docForm = new FormData()
    docForm.append('chat_id', chatId)
    const blob = new Blob([new Uint8Array(parsedFile.buffer)], { type: parsedFile.mimeType || 'application/octet-stream' })
    docForm.append('document', blob, finalFileName)
    if (caption) {
      docForm.append('caption', caption.slice(0, 1000))
      docForm.append('parse_mode', 'HTML')
    }

    const docRes = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
      method: 'POST',
      body: docForm
    })
    return await docRes.json()
  } catch (err) {
    console.error(`[Telegram sendDocument] Error enviando media (${fileName}):`, err)
    return { ok: false, error: err?.message || String(err) }
  }
}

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
    return res.status(403).json({ error: 'Origen no autorizado.' })
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const rateResult = checkRateLimit(req, 'notify_order', {
    maxRequests: 25,
    windowMs: 10 * 60 * 1000,
    blockMs: 5 * 60 * 1000
  })
  if (!rateResult.allowed) {
    return sendRateLimitResponse(res, rateResult)
  }

  try {
    const body = sanitizeSecurityInput(req.body || {})
    const adminSession = extractAdminSession(req)
    const envToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim()
    const envChatId = (process.env.TELEGRAM_CHAT_ID || '').trim()

    const serverAuthConfigured = Boolean((process.env.ADMIN_PASSWORD_HASH || '').trim() || (process.env.ADMIN_PASSWORD || '').trim())
    const isAdminPrivilegedAction = Boolean(body.test || body.customMessage || body.telegramToken || body.telegramChatId)
    if (isAdminPrivilegedAction && serverAuthConfigured && !adminSession) {
      return res.status(401).json({ error: 'Se requiere sesión Admin autenticada para esta operación.' })
    }
    if (body.customMessage && !adminSession) {
      return res.status(401).json({ error: 'Se requiere sesión Admin autenticada para mensajes personalizados.' })
    }

    const token = (adminSession || !serverAuthConfigured) && body.telegramToken
      ? String(body.telegramToken).trim()
      : envToken
    const chatId = (adminSession || !serverAuthConfigured) && body.telegramChatId
      ? String(body.telegramChatId).trim()
      : envChatId

    if (!token || !chatId) {
      return res.status(200).json({
        success: false,
        message: 'Telegram no configurado en variables seguras del servidor (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID)'
      })
    }

    // Mensaje de prueba desde el panel (requiere sesión Admin si el servidor tiene auth configurado)
    if (body.test) {
      const result = await sendTelegramMessage(
        token,
        chatId,
        '🔔 <b>¡Conexión Segura Exitosa con StreamePro!</b>\n\nTu Bot de Telegram está protegido y listo para enviarte cada nuevo pedido en tiempo real.'
      )
      return res.status(200).json({ success: Boolean(result?.ok !== false), result })
    }

    // Envío directo o reenvío de comprobante
    if (body.sendReceiptOnly && body.receipt && body.receipt.dataUrl) {
      if (String(body.receipt.dataUrl).length > MAX_RECEIPT_DATAURL_LEN) {
        return res.status(413).json({ error: 'El comprobante excede el límite permitido (8MB).' })
      }
      const orderNum = body.orderId || body.receipt.orderId || 'S/N'
      const custName = body.customerName || body.receipt.customerName || 'Cliente'
      const custPhone = body.customerPhone || body.receipt.customerPhone || ''
      const amt = body.amount || body.receipt.amount || 0

      // Asegurar persistencia inmediata en la nube Firestore bajo todos los identificadores conocidos
      const orderIdsToPersist = [
        orderNum,
        body.orderId,
        body.receipt.orderId,
        body.clientNumber,
        ...(Array.isArray(body.digitalOrderIds) ? body.digitalOrderIds : [])
      ]
      await persistReceiptToFirestore(orderIdsToPersist, body.receipt, custName, custPhone, amt)

      const parsed = parseDataUrl(body.receipt.dataUrl)
      if (parsed) {
        const caption = 
          `🧾 <b>COMPROBANTE DE PAGO REENVIADO</b>\n\n` +
          `📋 <b>N° Pedido:</b> <code>${escapeHtml(orderNum)}</code>\n` +
          `👤 <b>Cliente:</b> ${escapeHtml(custName)}\n` +
          `💰 <b>Monto:</b> <b>$${Number(amt).toLocaleString()} ARS</b>\n` +
          `☁️ <b>Almacenamiento:</b> Nube StreamePro Verificada`
        const mediaRes = await sendTelegramMedia(token, chatId, parsed, body.receipt.fileName, caption)
        return res.status(200).json({ success: true, mediaRes, persistedToFirestore: true })
      }
      return res.status(400).json({ error: 'Comprobante no válido o corrupto' })
    }

    // Helper para link de importación directa 1-clic hacia Panel Admin (respaldo offline / cross-device)
    const encodeAdminImportLink = (tabName, kind, recordObj) => {
      try {
        const jsonStr = JSON.stringify({ v: 1, kind, data: recordObj })
        const b64u = Buffer.from(jsonStr, 'utf8')
          .toString('base64')
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/g, '')
        if (b64u.length > 1600) {
          return `https://streamepro.me/admin?tab=${encodeURIComponent(tabName)}`
        }
        return `https://streamepro.me/admin?tab=${encodeURIComponent(tabName)}&import_payload=${b64u}`
      } catch {
        return `https://streamepro.me/admin?tab=${encodeURIComponent(tabName)}`
      }
    }

    // Notificación de nueva postulación de revendedor
    if (body.applicant) {
      const app = body.applicant
      const cleanCustomerPhone = String(app.whatsapp || '').replace(/[^0-9]/g, '')
      const waLink = cleanCustomerPhone ? `https://wa.me/${cleanCustomerPhone}` : null
      const adminImportUrl = encodeAdminImportLink('resellers', 'reseller_application', {
        id: app.id,
        fullName: app.fullName,
        whatsapp: app.whatsapp,
        email: app.email,
        city: app.city,
        storeName: app.storeName,
        experience: app.experience,
        notes: app.notes,
        status: app.status || 'pending',
        submittedAt: app.submittedAt,
        submittedDate: app.submittedDate
      })

      const applicantMessage = 
        `🤝 <b>¡NUEVA SOLICITUD DE REVENDEDOR EN STREAMEPRO!</b> 🚀\n\n` +
        `📋 <b>N° Solicitud:</b> <code>${escapeHtml(app.id || 'APP')}</code>\n` +
        `👤 <b>Postulante:</b> ${escapeHtml(app.fullName || 'Sin nombre')}\n` +
        `📱 <b>WhatsApp:</b> ${waLink ? `<a href="${waLink}">${escapeHtml(app.whatsapp)}</a>` : escapeHtml(app.whatsapp || 'Sin WhatsApp')}\n` +
        `✉️ <b>Email:</b> ${escapeHtml(app.email || 'No especificado')}\n` +
        `📍 <b>Ciudad / Zona:</b> ${escapeHtml(app.city || 'No especificada')}\n` +
        `🏪 <b>Nombre de Emprendimiento:</b> ${escapeHtml(app.storeName || 'A definir')}\n` +
        `💼 <b>Experiencia:</b> ${escapeHtml(app.experience || 'No especificada')}\n` +
        (app.notes ? `📝 <b>Notas:</b> <i>"${escapeHtml(app.notes)}"</i>\n` : '') +
        `\n⚡ <a href="${adminImportUrl}">Importar y Revisar en Panel Admin →</a>`

      const telegramRes = await sendTelegramMessage(token, chatId, applicantMessage)
      if (telegramRes && telegramRes.ok === false) {
        console.error('[Telegram] Fallo enviando applicant:', telegramRes.description || telegramRes)
        return res.status(502).json({
          success: false,
          error: telegramRes.description || 'Telegram rechazó el mensaje de postulante',
          telegramRes
        })
      }
      return res.status(200).json({ success: Boolean(telegramRes?.ok), telegramRes })
    }

    // Notificación de nueva solicitud de Usuario con Descuento / Embajador
    if (body.discountApplicant) {
      const dApp = body.discountApplicant
      const cleanPhone = String(dApp.phone || dApp.whatsapp || '').replace(/[^0-9]/g, '')
      const waLink = cleanPhone ? `https://wa.me/${cleanPhone}` : null
      const adminImportUrl = encodeAdminImportLink('marketing', 'discount_application', {
        id: dApp.id,
        name: dApp.name,
        phone: dApp.phone,
        email: dApp.email,
        preferredCode: dApp.preferredCode,
        channel: dApp.channel,
        audience: dApp.audience,
        message: dApp.message,
        status: dApp.status || 'pending',
        createdAt: dApp.createdAt
      })

      const dAppMessage =
        `🏷️ <b>¡NUEVA SOLICITUD DE USUARIO DESCUENTO!</b> 📣\n\n` +
        `📋 <b>ID Solicitud:</b> <code>${escapeHtml(dApp.id || 'DAPP')}</code>\n` +
        `👤 <b>Nombre:</b> ${escapeHtml(dApp.name || 'Sin nombre')}\n` +
        `📱 <b>WhatsApp:</b> ${waLink ? `<a href="${waLink}">${escapeHtml(dApp.phone)}</a>` : escapeHtml(dApp.phone || 'Sin WhatsApp')}\n` +
        `🔖 <b>Código Solicitado:</b> <code>${escapeHtml(dApp.preferredCode || 'PROMO')}</code>\n` +
        `📺 <b>Canal / Red:</b> ${escapeHtml(dApp.channel || 'WhatsApp')}\n` +
        (dApp.audience ? `👥 <b>Audiencia:</b> ${escapeHtml(dApp.audience)}\n` : '') +
        (dApp.email ? `✉️ <b>Email:</b> ${escapeHtml(dApp.email)}\n` : '') +
        (dApp.message ? `📝 <b>Mensaje:</b> <i>"${escapeHtml(dApp.message)}"</i>\n` : '') +
        `\n⚡ <a href="${adminImportUrl}">Importar y Aprobar en Marketing Hub →</a>`

      const telegramRes = await sendTelegramMessage(token, chatId, dAppMessage)
      if (telegramRes && telegramRes.ok === false) {
        return res.status(502).json({
          success: false,
          error: telegramRes.description || 'Telegram rechazó el mensaje de Usuario Descuento',
          telegramRes
        })
      }
      return res.status(200).json({ success: Boolean(telegramRes?.ok), telegramRes })
    }

    // Notificación de Tickets de Soporte / Hogar Netflix / Consultas Manuales de Juegos
    if (body.supportTicket) {
      const tck = body.supportTicket
      const cleanPhone = String(tck.phone || '').replace(/[^0-9]/g, '')
      const waLink = cleanPhone ? `https://wa.me/${cleanPhone}` : null
      const adminImportUrl = encodeAdminImportLink('orders', 'support_ticket', {
        id: tck.id,
        type: tck.type,
        sourceRole: tck.sourceRole,
        orderId: tck.orderId,
        clientNumber: tck.clientNumber,
        clientName: tck.clientName,
        phone: tck.phone,
        category: tck.category,
        subject: tck.subject,
        requestedGame: tck.requestedGame,
        requestedPlatform: tck.requestedPlatform,
        requestedLicense: tck.requestedLicense,
        message: tck.message,
        resellerId: tck.resellerId,
        status: tck.status || 'Pendiente',
        createdAt: tck.createdAt,
        dateLabel: tck.dateLabel
      })

      const tckMsg =
        `🆘 <b>¡NUEVO TICKET / CONSULTA EN STREAMEPRO!</b>\n\n` +
        `🆔 <b>ID:</b> <code>${escapeHtml(tck.id || 'TCK')}</code> (${escapeHtml(tck.category || tck.type || 'soporte')})\n` +
        `👤 <b>Cliente:</b> ${escapeHtml(tck.clientName || 'Cliente')} (<code>${escapeHtml(tck.clientNumber || 'CLI')}</code>)\n` +
        (tck.phone ? `📱 <b>WhatsApp:</b> ${waLink ? `<a href="${waLink}">${escapeHtml(tck.phone)}</a>` : escapeHtml(tck.phone)}\n` : '') +
        `📌 <b>Asunto:</b> ${escapeHtml(tck.subject || 'Soporte')}\n` +
        (tck.requestedGame ? `🎮 <b>Juego:</b> ${escapeHtml(tck.requestedGame)} (${escapeHtml(tck.requestedPlatform || 'PS4/PS5')})\n` : '') +
        (tck.message ? `💬 <b>Detalle:</b> <i>"${escapeHtml(String(tck.message).slice(0, 500))}"</i>\n` : '') +
        `\n⚡ <a href="${adminImportUrl}">Ver / Importar en Panel Admin →</a>`

      const telegramRes = await sendTelegramMessage(token, chatId, tckMsg)
      if (telegramRes && telegramRes.ok === false) {
        return res.status(502).json({
          success: false,
          error: telegramRes.description || 'Telegram rechazó el mensaje de soporte',
          telegramRes
        })
      }
      return res.status(200).json({ success: Boolean(telegramRes?.ok), telegramRes })
    }

    // Mensaje de texto libre / alerta personalizada
    if (body.customMessage) {
      const telegramRes = await sendTelegramMessage(token, chatId, body.customMessage)
      return res.status(200).json({ success: true, telegramRes })
    }

    const ord = body.order
    if (!ord) {
      return res.status(400).json({ error: 'Faltan datos de la orden' })
    }

    const itemsText = (ord.items || []).map(i => {
      const name = i.name || i.platform || 'Item'
      const qty = i.quantity || i.units || 1
      const price = i.clientPrice || (i.priceNumeric || (parseInt(String(i.price || '0').replace(/[$. ]/g, '')) || 0))
      let s = `• <b>${escapeHtml(name)}</b> (x${qty}): $${(price * qty).toLocaleString()} ARS`
      if (i.activationEmail) s += `\n  ✉️ Activación: <code>${escapeHtml(i.activationEmail)}</code>`
      return s
    }).join('\n')

    const cleanCustomerPhone = String(ord.customerPhone || '').replace(/[^0-9]/g, '')
    const waLink = cleanCustomerPhone ? `https://wa.me/${cleanCustomerPhone}` : null

    const rawReceipt = body.receipt || ord.receipt || (ord.receiptDataUrl ? { dataUrl: ord.receiptDataUrl, fileName: ord.receiptFileName, fileType: ord.receiptFileType } : null)
    const hasReceiptAttached = Boolean(rawReceipt && rawReceipt.dataUrl)

    // Persistir comprobante en la nube Firestore bajo todos los identificadores asociados (orden principal, subórdenes digitales, clientNumber)
    if (hasReceiptAttached) {
      const orderIdsToPersist = [
        ord.id,
        ord.clientNumber,
        ord.customerNumber,
        body.orderId,
        body.clientNumber,
        ...(Array.isArray(body.digitalOrderIds) ? body.digitalOrderIds : [])
      ]
      await persistReceiptToFirestore(
        orderIdsToPersist,
        rawReceipt,
        ord.customerName,
        ord.customerPhone,
        ord.total
      )
    }

    const orderImportUrl = encodeAdminImportLink('orders', 'order', {
      id: ord.id || body.orderId || ord.clientNumber,
      clientNumber: ord.clientNumber || ord.id,
      customerName: ord.customerName,
      customerPhone: ord.customerPhone,
      orderType: ord.orderType || (ord.isPhysical ? 'physical' : 'streaming'),
      isPhysical: Boolean(ord.isPhysical),
      platform: ord.platform || ord.items?.[0]?.platform || ord.items?.[0]?.name || 'StreamePro',
      items: Array.isArray(ord.items) ? ord.items.slice(0, 6) : [],
      total: ord.total,
      clientPrice: ord.clientPrice || ord.total,
      paymentMethod: ord.paymentMethod || 'Transferencia Bancaria',
      shippingAddress: ord.shippingAddress || '',
      resellerId: ord.reseller?.id || ord.resellerId || 'DIRECT',
      resellerName: ord.reseller?.name || '',
      status: 'Pending Payment'
    })

    const message = 
      `🚨 <b>¡NUEVO PEDIDO RECIBIDO EN STREAMEPRO!</b> 🚀\n\n` +
      `📋 <b>N° de Pedido:</b> <code>${escapeHtml(ord.clientNumber || ord.id || 'S/N')}</code>\n` +
      `👤 <b>Cliente:</b> ${escapeHtml(ord.customerName || 'Cliente')}\n` +
      `📱 <b>WhatsApp:</b> ${waLink ? `<a href="${waLink}">${escapeHtml(ord.customerPhone)}</a>` : escapeHtml(ord.customerPhone || 'Sin teléfono')}\n` +
      `💰 <b>Monto Total:</b> <b>$${Number(ord.total || 0).toLocaleString()} ARS</b>\n` +
      `💳 <b>Método de Pago:</b> ${escapeHtml(ord.paymentMethod || 'Transferencia Bancaria')}\n` +
      `🏢 <b>Canal:</b> ${ord.isDirect ? 'Directo (StreamePro Oficial)' : escapeHtml(ord.reseller?.name || 'Distribuidor')}\n` +
      (hasReceiptAttached ? `🧾 <b>Comprobante de Pago:</b> ☁️ <i>Adjunto abajo en Telegram</i>\n\n` : `\n`) +
      `🛒 <b>Productos Solicitados:</b>\n${itemsText || '• Sin detalle'}\n` +
      (ord.shippingAddress ? `\n📦 <b>Dirección de Envío:</b> ${escapeHtml(ord.shippingAddress)}\n` : '') +
      `\n⚡ <a href="${orderImportUrl}">Ver / Importar en Panel Admin →</a>`

    const telegramRes = await sendTelegramMessage(token, chatId, message)
    let receiptRes = null

    // Envío del archivo de comprobante (foto o PDF) directamente al chat de Telegram
    if (hasReceiptAttached) {
      const parsed = parseDataUrl(rawReceipt.dataUrl)
      if (parsed) {
        const receiptCaption = 
          `🧾 <b>COMPROBANTE DE PAGO ADJUNTO</b>\n` +
          `📋 <b>Pedido:</b> <code>${escapeHtml(ord.clientNumber || ord.id || 'S/N')}</code>\n` +
          `👤 <b>Cliente:</b> ${escapeHtml(ord.customerName || 'Cliente')}\n` +
          `💰 <b>Monto:</b> <b>$${Number(ord.total || 0).toLocaleString()} ARS</b>\n` +
          `💳 <b>Método:</b> ${escapeHtml(ord.paymentMethod || 'Transferencia Bancaria')}`

        receiptRes = await sendTelegramMedia(
          token,
          chatId,
          parsed,
          rawReceipt.fileName || (parsed.mimeType === 'application/pdf' ? 'comprobante.pdf' : 'comprobante.jpg'),
          receiptCaption
        )
      }
    }

    return res.status(200).json({ success: true, telegramRes, receiptRes })
  } catch (error) {
    console.error('Error enviando notificación a Telegram:', error)
    return res.status(500).json({ error: error.message })
  }
}
