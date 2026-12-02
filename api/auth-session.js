import {
  applyApiSecurityHeaders,
  buildAdminSessionCookie,
  checkRateLimit,
  clearAdminSessionCookie,
  constantTimeEqual,
  extractAdminSession,
  hashPasswordPbkdf2Server,
  resetRateLimitBucket,
  sendRateLimitResponse,
  signSessionToken,
  verifyPasswordPbkdf2Server
} from './_security.js'

const MIN_ADMIN_PASSWORD_LEN = 10

export default async function handler(req, res) {
  const { blockedExternalOrigin } = applyApiSecurityHeaders(req, res, {
    methods: 'GET,POST,OPTIONS',
    noStore: true,
    allowCredentials: true
  })

  if (req.method === 'OPTIONS') {
    if (blockedExternalOrigin) {
      return res.status(403).json({ error: 'Origen externo no autorizado.' })
    }
    return res.status(204).end()
  }

  if (blockedExternalOrigin) {
    return res.status(403).json({ error: 'Origen no autorizado para operaciones de sesión.' })
  }

  const serverConfigured = Boolean((process.env.ADMIN_PASSWORD_HASH || '').trim())
  const expectedUsername = (process.env.ADMIN_USERNAME || 'admin').trim()

  if (req.method === 'GET') {
    const session = extractAdminSession(req)
    return res.status(200).json({
      authenticated: Boolean(session),
      serverConfigured,
      telegramServerConfigured: Boolean((process.env.TELEGRAM_BOT_TOKEN || '').trim()),
      mpServerConfigured: Boolean((process.env.MP_ACCESS_TOKEN || '').trim()),
      mpWebhookSecretConfigured: Boolean((process.env.MP_WEBHOOK_SECRET || '').trim()),
      session: session
        ? {
            role: session.role,
            username: session.username,
            exp: session.exp
          }
        : null
    })
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido' })
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {}
  const action = String(body.action || 'login').trim().toLowerCase()

  if (action === 'logout') {
    res.setHeader('Set-Cookie', clearAdminSessionCookie())
    return res.status(200).json({ success: true, authenticated: false })
  }

  if (action === 'status') {
    const session = extractAdminSession(req)
    return res.status(200).json({
      authenticated: Boolean(session),
      serverConfigured,
      telegramServerConfigured: Boolean((process.env.TELEGRAM_BOT_TOKEN || '').trim()),
      mpServerConfigured: Boolean((process.env.MP_ACCESS_TOKEN || '').trim()),
      mpWebhookSecretConfigured: Boolean((process.env.MP_WEBHOOK_SECRET || '').trim())
    })
  }

  if (action === 'generate_hash') {
    const session = extractAdminSession(req)
    if (!session) {
      return res.status(401).json({ error: 'Se requiere sesión Admin activa para generar hashes.' })
    }
    const newPass = String(body.newPassword || '').trim()
    if (newPass.length < MIN_ADMIN_PASSWORD_LEN) {
      return res.status(400).json({
        error: `La nueva contraseña debe tener al menos ${MIN_ADMIN_PASSWORD_LEN} caracteres.`
      })
    }
    const hash = hashPasswordPbkdf2Server(newPass)
    return res.status(200).json({ success: true, hash })
  }

  if (action === 'login') {
    if (!serverConfigured) {
      return res.status(200).json({
        authenticated: false,
        serverConfigured: false,
        fallbackAllowed: true,
        message: 'ADMIN_PASSWORD_HASH no configurado en servidor; delegando verificación al Vault local.'
      })
    }

    const rateResult = checkRateLimit(req, 'auth_admin_login', {
      maxRequests: 6,
      windowMs: 15 * 60 * 1000,
      blockMs: 15 * 60 * 1000
    })
    if (!rateResult.allowed) {
      return sendRateLimitResponse(res, rateResult)
    }

    const username = String(body.username || '').trim()
    const password = String(body.password || '')

    if (!username || !password) {
      return res.status(400).json({ error: 'Ingresa usuario y contraseña.' })
    }

    const userMatches = constantTimeEqual(username.toLowerCase(), expectedUsername.toLowerCase())
    const passMatches = verifyPasswordPbkdf2Server(password, process.env.ADMIN_PASSWORD_HASH)

    if (!userMatches || !passMatches) {
      return res.status(401).json({
        authenticated: false,
        serverConfigured: true,
        error: 'Credenciales inválidas. El intento fallido quedó registrado.',
        remainingAttempts: rateResult.remaining
      })
    }

    resetRateLimitBucket(req, 'auth_admin_login')
    const ttlMs = 12 * 60 * 60 * 1000
    const token = signSessionToken(
      {
        role: 'admin',
        username: expectedUsername
      },
      ttlMs
    )
    res.setHeader('Set-Cookie', buildAdminSessionCookie(token, Math.floor(ttlMs / 1000)))
    return res.status(200).json({
      authenticated: true,
      serverConfigured: true,
      token,
      session: {
        role: 'admin',
        username: expectedUsername,
        exp: Date.now() + ttlMs
      }
    })
  }

  return res.status(400).json({ error: 'Acción no soportada' })
}
