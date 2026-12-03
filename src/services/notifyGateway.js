// Gateway resiliente para envío de notificaciones y solicitudes al Bot de Telegram y puente al Panel Admin

const REMOTE_NOTIFY_ENDPOINT = 'https://streamepro.me/api/notify-order'

function utf8ToBase64Url(str) {
  const bytes = new TextEncoder().encode(str)
  let bin = ''
  bytes.forEach(b => { bin += String.fromCharCode(b) })
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlToUtf8(b64u) {
  let b64 = String(b64u || '').replace(/-/g, '+').replace(/_/g, '/')
  while (b64.length % 4) b64 += '='
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

export function encodeAdminImportPayload(kind, data) {
  try {
    const compact = { v: 1, kind, data }
    return utf8ToBase64Url(JSON.stringify(compact))
  } catch {
    return ''
  }
}

export function decodeAdminImportPayload(rawInput = '') {
  try {
    let token = String(rawInput || '').trim()
    if (!token) return null
    if (token.includes('import_payload=')) {
      const m = token.match(/[?&]import_payload=([^&#\s]+)/)
      if (m && m[1]) token = decodeURIComponent(m[1])
    }
    const json = JSON.parse(base64UrlToUtf8(token))
    if (!json || typeof json !== 'object' || !json.kind || !json.data) return null
    return json
  } catch {
    return null
  }
}

async function postJsonSafe(url, payload, headers = {}, timeoutMs = 9000) {
  const res = await fetch(url, {
    method: 'POST',
    credentials: url.startsWith('http') ? 'omit' : 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...headers
    },
    body: JSON.stringify(payload),
    signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined
  })
  const ct = (res.headers.get('content-type') || '').toLowerCase()
  if (!ct.includes('application/json')) {
    return { resOk: false, isNonJson: true, status: res.status, data: null }
  }
  const data = await res.json().catch(() => null)
  return { resOk: res.ok, isNonJson: false, status: res.status, data }
}

/**
 * Envía una notificación o solicitud al backend /api/notify-order.
 * Si el entorno local (ej. vite preview 127.0.0.1:4173) no tiene backend/env vars,
 * reintenta automáticamente contra https://streamepro.me/api/notify-order.
 */
export async function sendNotifyGateway(payload = {}, options = {}) {
  const headers = {}
  if (options.authToken) {
    headers.Authorization = `Bearer ${options.authToken}`
  }

  const originHost = typeof window !== 'undefined' ? String(window.location.hostname || '').toLowerCase() : ''
  const isLocalHost = originHost === 'localhost' || originHost === '127.0.0.1'

  try {
    const localRes = await postJsonSafe('/api/notify-order', payload, headers)
    if (localRes.resOk && localRes.data?.success) {
      return { success: true, via: 'local', data: localRes.data }
    }

    const shouldFallbackRemote =
      isLocalHost && (
        localRes.isNonJson ||
        localRes.status === 404 ||
        localRes.status === 405 ||
        localRes.status >= 500 ||
        (localRes.data && /no configurado/i.test(String(localRes.data.message || '')))
      )

    if (shouldFallbackRemote) {
      try {
        const remoteRes = await postJsonSafe(REMOTE_NOTIFY_ENDPOINT, payload, headers)
        if (remoteRes.resOk && remoteRes.data?.success) {
          return { success: true, via: 'remote-prod', data: remoteRes.data }
        }
        return {
          success: false,
          via: 'remote-prod',
          status: remoteRes.status,
          error: remoteRes.data?.error || remoteRes.data?.message || `HTTP ${remoteRes.status}`,
          data: remoteRes.data
        }
      } catch (remoteErr) {
        return { success: false, via: 'remote-prod', error: remoteErr?.message || 'Error de red remoto' }
      }
    }

    return {
      success: false,
      via: 'local',
      status: localRes.status,
      error: localRes.data?.error || localRes.data?.message || `HTTP ${localRes.status}`,
      data: localRes.data
    }
  } catch (err) {
    if (isLocalHost) {
      try {
        const remoteRes = await postJsonSafe(REMOTE_NOTIFY_ENDPOINT, payload, headers)
        if (remoteRes.resOk && remoteRes.data?.success) {
          return { success: true, via: 'remote-prod', data: remoteRes.data }
        }
        return {
          success: false,
          via: 'remote-prod',
          error: remoteRes.data?.error || remoteRes.data?.message || `HTTP ${remoteRes.status}`,
          data: remoteRes.data
        }
      } catch {}
    }
    return { success: false, error: err?.message || 'Sin conexión con servidor de notificaciones' }
  }
}
