// Servicio de Notificaciones Web, Sonoras, Centro de Avisos & Push para StreamePro PWA
const NOTIF_PERMISSION_KEY = 'streampro_notif_enabled'
const IN_APP_NOTIF_KEY = 'streampro_in_app_notif_enabled'
const NOTIF_PREFS_KEY = 'streampro_notif_prefs_v1'
const NOTIF_FEED_KEY = 'streampro_notif_feed_v1'
const MAX_FEED_ITEMS = 40

const DEFAULT_PREFS = {
  desktopEnabled: true,
  soundEnabled: true,
  notifyOrders: true,
  notifyApplications: true,
  notifySupport: true,
  notifyPromos: true,
  muted: false
}

const _feedListeners = new Set()
const _notifiedTagCooldown = new Map()

function safeParseJson(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

export function getNotificationPrefs() {
  if (typeof window === 'undefined' || !window.localStorage) return { ...DEFAULT_PREFS }
  const saved = safeParseJson(localStorage.getItem(NOTIF_PREFS_KEY), {})
  return { ...DEFAULT_PREFS, ...(saved && typeof saved === 'object' ? saved : {}) }
}

export function saveNotificationPrefs(updates = {}) {
  const next = { ...getNotificationPrefs(), ...updates }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(next))
    } catch {}
  }
  emitFeedUpdate()
  return next
}

export function getNotificationFeed() {
  if (typeof window === 'undefined' || !window.localStorage) return []
  const list = safeParseJson(localStorage.getItem(NOTIF_FEED_KEY), [])
  return Array.isArray(list) ? list : []
}

function persistNotificationFeed(list) {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    localStorage.setItem(NOTIF_FEED_KEY, JSON.stringify((list || []).slice(0, MAX_FEED_ITEMS)))
  } catch {}
}

function emitFeedUpdate() {
  const snapshot = {
    feed: getNotificationFeed(),
    prefs: getNotificationPrefs(),
    unreadCount: getNotificationFeed().filter(i => !i.read).length
  }
  _feedListeners.forEach(cb => {
    try { cb(snapshot) } catch {}
  })
}

export function subscribeNotificationCenter(cb) {
  if (typeof cb !== 'function') return () => {}
  _feedListeners.add(cb)
  cb({
    feed: getNotificationFeed(),
    prefs: getNotificationPrefs(),
    unreadCount: getNotificationFeed().filter(i => !i.read).length
  })
  return () => {
    _feedListeners.delete(cb)
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e) => {
    if (!e || (e.key !== NOTIF_FEED_KEY && e.key !== NOTIF_PREFS_KEY)) return
    emitFeedUpdate()
  })
}

export function appendNotificationToFeed({ id, title, body = '', category = 'system', url = '', icon = '🔔' }) {
  const feed = getNotificationFeed()
  const cleanId = id || `NTF-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`
  if (feed.some(item => item.id === cleanId)) return feed
  const entry = {
    id: cleanId,
    title: String(title || 'Notificación StreamePro'),
    body: String(body || ''),
    category,
    url: String(url || ''),
    icon: String(icon || '🔔'),
    read: false,
    createdAt: new Date().toISOString()
  }
  const updated = [entry, ...feed].slice(0, MAX_FEED_ITEMS)
  persistNotificationFeed(updated)
  emitFeedUpdate()
  return updated
}

export function markNotificationRead(id) {
  const feed = getNotificationFeed().map(item => (item.id === id ? { ...item, read: true } : item))
  persistNotificationFeed(feed)
  emitFeedUpdate()
}

export function markAllNotificationsRead() {
  const feed = getNotificationFeed().map(item => ({ ...item, read: true }))
  persistNotificationFeed(feed)
  emitFeedUpdate()
}

export function clearNotificationFeed() {
  persistNotificationFeed([])
  emitFeedUpdate()
}

// Reproductor de Chimes diferenciados con Web Audio API (100% nativo, sin mp3 externos)
export function playNotificationSound(tone = 'default') {
  if (typeof window === 'undefined') return
  const prefs = getNotificationPrefs()
  if (prefs.muted || !prefs.soundEnabled) return

  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {})
    }

    const now = ctx.currentTime
    const playTone = (freq, start, duration, gainLevel = 0.22, wave = 'sine') => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = wave
      osc.frequency.setValueAtTime(freq, start)
      gain.gain.setValueAtTime(gainLevel, start)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(start)
      osc.stop(start + duration)
    }

    if (tone === 'applicant' || tone === 'application') {
      // Triple pulso cristalino para nueva solicitud
      playTone(587.33, now, 0.14, 0.2, 'triangle')
      playTone(783.99, now + 0.11, 0.14, 0.22, 'triangle')
      playTone(987.77, now + 0.22, 0.34, 0.25, 'triangle')
    } else if (tone === 'order' || tone === 'sale') {
      // Doble acorde alegre de venta/caja
      playTone(523.25, now, 0.14, 0.22)
      playTone(659.25, now + 0.1, 0.16, 0.22)
      playTone(783.99, now + 0.2, 0.22, 0.24)
      playTone(1046.5, now + 0.32, 0.36, 0.26)
    } else if (tone === 'support' || tone === 'alert') {
      // Doble tono de atención prioritaria
      playTone(698.46, now, 0.18, 0.24, 'triangle')
      playTone(880.0, now + 0.2, 0.28, 0.24, 'triangle')
    } else {
      // Acorde armónico ascendente clásico (C5 -> E5 -> G5)
      playTone(523.25, now, 0.16)
      playTone(659.25, now + 0.12, 0.22)
      playTone(783.99, now + 0.24, 0.38, 0.26)
    }
  } catch {
    // Silencioso en caso de bloqueo de autoplay antes de interacción
  }
}

export function isNotificationSupported() {
  return typeof window !== 'undefined' && 'Notification' in window
}

export function getNotificationPermission() {
  if (!isNotificationSupported()) return 'unsupported'
  return Notification.permission // 'default' | 'granted' | 'denied'
}

export function isNotificationEnabled() {
  if (!isNotificationSupported()) return false
  return Notification.permission === 'granted'
}

export function isInAppNotificationEnabled() {
  if (typeof window === 'undefined') return false
  return localStorage.getItem(IN_APP_NOTIF_KEY) === 'true'
}

export function enableInAppNotification() {
  if (typeof window === 'undefined') return false
  localStorage.setItem(IN_APP_NOTIF_KEY, 'true')
  saveNotificationPrefs({ muted: false, soundEnabled: true })
  playNotificationSound('default')
  return true
}

export function disableInAppNotification() {
  if (typeof window === 'undefined') return false
  localStorage.removeItem(IN_APP_NOTIF_KEY)
  emitFeedUpdate()
  return true
}

export function isAnyNotificationActive() {
  return isNotificationEnabled() || isInAppNotificationEnabled()
}

export async function requestNotificationPermission() {
  if (!isNotificationSupported()) {
    enableInAppNotification()
    return {
      success: true,
      inAppOnly: true,
      message: 'Notificaciones activadas en modo web interno'
    }
  }

  if (Notification.permission === 'denied') {
    return {
      success: false,
      permission: 'denied',
      error: 'Permiso de notificaciones bloqueado en el navegador. Puedes desbloquearlo en ajustes del sitio o activar las alertas internas en la web.'
    }
  }

  try {
    const permission = await Notification.requestPermission()
    if (permission === 'granted') {
      localStorage.setItem(NOTIF_PERMISSION_KEY, 'true')
      enableInAppNotification()

      sendLocalNotification('⚡ StreamePro Notificaciones Activadas', {
        body: 'Te avisaremos al instante ante nuevas solicitudes, pedidos, renovaciones y soporte.',
        icon: '/pwa-192x192.png',
        badge: '/favicon.svg',
        tag: 'streampro-welcome',
        category: 'system',
        url: '/admin',
        skipCategoryCheck: true
      })
      return { success: true }
    }
    return {
      success: false,
      permission,
      error: 'Permiso de notificaciones denegado en el navegador'
    }
  } catch (err) {
    console.error('[Notification] Error pidiendo permisos:', err)
    return { success: false, error: err.message }
  }
}

function categoryAllowed(category, prefs) {
  if (prefs.muted) return false
  if (category === 'order' || category === 'sale') return prefs.notifyOrders !== false
  if (category === 'applicant' || category === 'application') return prefs.notifyApplications !== false
  if (category === 'support' || category === 'alert') return prefs.notifySupport !== false
  if (category === 'promo') return prefs.notifyPromos !== false
  return true
}

function handleNativeNotificationClick(url) {
  try {
    if (typeof window !== 'undefined') {
      window.focus()
      if (url) {
        window.dispatchEvent(new CustomEvent('streamepro:navigate-notification', { detail: { url } }))
      }
    }
  } catch {}
}

export function sendLocalNotification(title, options = {}) {
  const {
    category = 'system',
    tone = category === 'applicant' ? 'applicant' : (category === 'order' ? 'order' : (category === 'support' ? 'support' : 'default')),
    url = '',
    feedId = '',
    feedIcon = category === 'applicant' ? '🤝' : (category === 'order' ? '🛒' : (category === 'support' ? '🆘' : '🔔')),
    recordFeed = true,
    skipCategoryCheck = false,
    ...nativeRest
  } = options

  const prefs = getNotificationPrefs()
  if (!skipCategoryCheck && !categoryAllowed(category, prefs)) {
    return false
  }

  // Deduplicación anti-spam por tag/id en ventana corta
  const dedupeKey = String(feedId || nativeRest.tag || `${category}:${title}`).trim()
  if (dedupeKey) {
    const lastTs = _notifiedTagCooldown.get(dedupeKey) || 0
    if (Date.now() - lastTs < 8000) return false
    _notifiedTagCooldown.set(dedupeKey, Date.now())
  }

  if (recordFeed) {
    appendNotificationToFeed({
      id: feedId || nativeRest.tag || '',
      title,
      body: nativeRest.body || '',
      category,
      url,
      icon: feedIcon
    })
  }

  // Reproducir sonido si hay notificaciones o sonido web activos
  if (isAnyNotificationActive() || prefs.soundEnabled) {
    playNotificationSound(tone)
  }

  if (!prefs.desktopEnabled || !isNotificationEnabled()) {
    return false
  }

  const defaultOptions = {
    icon: '/pwa-192x192.png',
    badge: '/favicon.svg',
    vibrate: [200, 100, 200],
    data: { url },
    ...nativeRest
  }

  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.ready
        .then(reg => reg.showNotification(title, defaultOptions))
        .catch(() => {
          try {
            const n = new Notification(title, defaultOptions)
            n.onclick = () => {
              handleNativeNotificationClick(url)
              try { n.close() } catch {}
            }
          } catch {}
        })
    } else {
      const n = new Notification(title, defaultOptions)
      n.onclick = () => {
        handleNativeNotificationClick(url)
        try { n.close() } catch {}
      }
    }
    return true
  } catch (e) {
    console.warn('[Notification] Falló el envío de notificación nativa:', e)
    return false
  }
}
