/**
 * Cliente HTTP Polite / No Invasivo para Scrapers de Videojuegos & Catálogos (StreamePro)
 *
 * Garantías anti-daño:
 * - Máximo 1 solicitud simultánea por hostname (cola serializada por dominio)
 * - Espaciado mínimo configurable entre peticiones al mismo sitio + jitter aleatorio
 * - Circuit breaker por dominio ante HTTP 403 / 429 / 503 o timeouts repetidos (no insiste ni sobrecarga)
 * - Soporte de cabecera Retry-After y consulta cacheada de robots.txt
 * - Límite de concurrencia global entre hosts diferentes (máx 2)
 */

function isSafeRedirectTarget(targetUrl) {
  try {
    const parsed = new URL(targetUrl)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host === '::1' ||
      host === '::' ||
      /^(fc|fd)[0-9a-f]{2}:/i.test(host) ||
      /^fe[89ab][0-9a-f]:/i.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false
    }
    return true
  } catch {
    return false
  }
}

const USER_AGENT_BOT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export class PoliteHostScheduler {
  constructor(options = {}) {
    this.defaultMinDelayMs = Number(options.defaultMinDelayMs ?? 550)
    this.defaultJitterMs = Number(options.defaultJitterMs ?? 200)
    this.maxConcurrentHosts = Number(options.maxConcurrentHosts ?? 2)
    this.maxConsecutiveTimeouts = Number(options.maxConsecutiveTimeouts ?? 2)
    this.circuitCooldownMs = Number(options.circuitCooldownMs ?? 2 * 60 * 1000)
    this.defaultTimeoutMs = Number(options.defaultTimeoutMs ?? 12000)

    this._hostState = new Map()
    this._robotsCache = new Map()
    this._activeGlobal = 0
    this._globalWaiters = []
  }

  _getHostState(hostname) {
    if (!this._hostState.has(hostname)) {
      this._hostState.set(hostname, {
        tail: Promise.resolve(),
        lastFinishAt: 0,
        circuitOpen: false,
        circuitOpenedAt: 0,
        circuitReason: '',
        blockedStatus: 0,
        consecutiveTimeouts: 0,
        etagCache: new Map()
      })
    }
    const st = this._hostState.get(hostname)
    if (st.circuitOpen && st.circuitOpenedAt && Date.now() - st.circuitOpenedAt >= this.circuitCooldownMs) {
      st.circuitOpen = false
      st.blockedStatus = 0
      st.consecutiveTimeouts = 0
      st.circuitReason = ''
    }
    return st
  }

  isCircuitOpen(urlOrHost) {
    try {
      const host = urlOrHost.includes('://') ? new URL(urlOrHost).hostname.toLowerCase() : String(urlOrHost).toLowerCase()
      const st = this._hostState.get(host)
      return Boolean(st?.circuitOpen)
    } catch {
      return false
    }
  }

  getBlockedStatus(urlOrHost) {
    try {
      const host = urlOrHost.includes('://') ? new URL(urlOrHost).hostname.toLowerCase() : String(urlOrHost).toLowerCase()
      return this._hostState.get(host)?.blockedStatus || 0
    } catch {
      return 0
    }
  }

  resetHost(urlOrHost) {
    try {
      const host = urlOrHost.includes('://') ? new URL(urlOrHost).hostname.toLowerCase() : String(urlOrHost).toLowerCase()
      this._hostState.delete(host)
    } catch {}
  }

  async _acquireGlobalSlot() {
    while (this._activeGlobal >= this.maxConcurrentHosts) {
      await new Promise((resolve) => this._globalWaiters.push(resolve))
    }
    this._activeGlobal++
  }

  _releaseGlobalSlot() {
    this._activeGlobal = Math.max(0, this._activeGlobal - 1)
    const next = this._globalWaiters.shift()
    if (next) next()
  }

  async checkRobotsAllowed(targetUrl) {
    try {
      const parsed = new URL(targetUrl)
      const origin = parsed.origin
      const pathname = parsed.pathname || '/'
      if (!this._robotsCache.has(origin)) {
        const res = await fetch(`${origin}/robots.txt`, {
          headers: { 'User-Agent': USER_AGENT_BOT },
          signal: AbortSignal.timeout(3500)
        }).catch(() => null)
        if (!res || !res.ok) {
          this._robotsCache.set(origin, { disallowed: [], crawlDelayMs: 0 })
        } else {
          const text = await res.text().catch(() => '')
          const disallowed = []
          let crawlDelayMs = 0
          let inGlobalBlock = false
          for (const rawLine of text.split(/\r?\n/)) {
            const line = rawLine.split('#')[0].trim()
            if (!line) continue
            const uaMatch = line.match(/^User-agent:\s*(.+)$/i)
            if (uaMatch) {
              const ua = uaMatch[1].trim()
              inGlobalBlock = ua === '*'
              continue
            }
            if (!inGlobalBlock) continue
            const disMatch = line.match(/^Disallow:\s*(.+)$/i)
            if (disMatch && disMatch[1].trim()) {
              disallowed.push(disMatch[1].trim())
            }
            const delayMatch = line.match(/^Crawl-delay:\s*(\d+(?:\.\d+)?)/i)
            if (delayMatch) {
              crawlDelayMs = Math.min(3000, Math.round(Number(delayMatch[1]) * 1000))
            }
          }
          this._robotsCache.set(origin, { disallowed, crawlDelayMs })
        }
      }
      const policy = this._robotsCache.get(origin)
      if (!policy) return { allowed: true, crawlDelayMs: 0 }
      const blocked = policy.disallowed.some((rule) => {
        if (rule === '/') return true
        return rule.length > 1 && pathname.startsWith(rule)
      })
      return { allowed: !blocked, crawlDelayMs: policy.crawlDelayMs || 0 }
    } catch {
      return { allowed: true, crawlDelayMs: 0 }
    }
  }

  /**
   * Ejecuta una petición HTTP no invasiva serializada por dominio y limitada globalmente.
   */
  async fetch(url, options = {}) {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    const state = this._getHostState(host)

    if (state.circuitOpen) {
      return {
        ok: false,
        status: state.blockedStatus || 429,
        circuitOpen: true,
        error: state.circuitReason || 'Circuit breaker abierto para proteger el sitio'
      }
    }

    const minDelay = Number(options.minDelayMs ?? this.defaultMinDelayMs)
    const jitter = Math.round(Math.random() * Number(options.jitterMs ?? this.defaultJitterMs))
    const timeoutMs = Number(options.timeoutMs ?? this.defaultTimeoutMs)

    const task = state.tail.then(async () => {
      if (state.circuitOpen) {
        return {
          ok: false,
          status: state.blockedStatus || 429,
          circuitOpen: true,
          error: state.circuitReason || 'Circuit breaker abierto'
        }
      }

      if (options.respectRobots) {
        const robots = await this.checkRobotsAllowed(url)
        if (!robots.allowed) {
          return {
            ok: false,
            status: 403,
            robotsBlocked: true,
            error: `Bloqueado por robots.txt (${parsed.pathname})`
          }
        }
        if (robots.crawlDelayMs > minDelay) {
          await sleep(robots.crawlDelayMs - minDelay)
        }
      }

      const elapsed = Date.now() - state.lastFinishAt
      const waitMs = Math.max(0, minDelay + jitter - elapsed)
      if (waitMs > 0) await sleep(waitMs)

      await this._acquireGlobalSlot()
      try {
        const headers = {
          'User-Agent': USER_AGENT_BOT,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7',
          'Accept-Language': 'es-AR,es;q=0.9,en;q=0.7',
          ...(options.headers || {})
        }

        const cachedMeta = state.etagCache.get(url)
        if (options.useConditionalCache && cachedMeta) {
          if (cachedMeta.etag) headers['If-None-Match'] = cachedMeta.etag
          if (cachedMeta.lastModified) headers['If-Modified-Since'] = cachedMeta.lastModified
        }

        let currentUrl = url
        let res = null
        for (let hops = 0; hops < 3; hops++) {
          res = await fetch(currentUrl, {
            method: options.method || 'GET',
            headers,
            redirect: 'manual',
            signal: AbortSignal.timeout(timeoutMs)
          })
          if (res.status >= 300 && res.status < 400) {
            const loc = res.headers?.get?.('location')
            if (!loc) break
            const nextUrl = new URL(loc, currentUrl).toString()
            if (!isSafeRedirectTarget(nextUrl)) {
              state.circuitOpen = true
              state.circuitOpenedAt = Date.now()
              state.blockedStatus = 403
              state.circuitReason = `Redirección insegura bloqueada (${nextUrl})`
              return { ok: false, status: 403, circuitOpen: true, error: state.circuitReason }
            }
            currentUrl = nextUrl
            continue
          }
          break
        }
        state.lastFinishAt = Date.now()

        if (res.status === 304 && cachedMeta?.bodyText !== undefined) {
          state.consecutiveTimeouts = 0
          return {
            ok: true,
            status: 200,
            notModified: true,
            headers: res.headers,
            text: async () => cachedMeta.bodyText,
            json: async () => JSON.parse(cachedMeta.bodyText)
          }
        }

        if (res.status === 429 || ((!options.softProbe) && (res.status === 403 || res.status === 503))) {
          const retryAfterRaw = res.headers?.get?.('retry-after')
          const retryAfterSec = retryAfterRaw && /^\d+$/.test(retryAfterRaw) ? Number(retryAfterRaw) : 0
          // Nunca reintentar agresivamente: si bloquea o pide pausa larga, abrir circuito suave
          state.circuitOpen = true
          state.circuitOpenedAt = Date.now()
          state.blockedStatus = res.status
          state.circuitReason = `HTTP ${res.status} en ${host}${retryAfterSec ? ` (Retry-After ${retryAfterSec}s)` : ''} — scrapeo detenido para no sobrecargar`
          return res
        }

        state.consecutiveTimeouts = 0
        if (options.useConditionalCache && res.ok) {
          const etag = res.headers?.get?.('etag') || ''
          const lastModified = res.headers?.get?.('last-modified') || ''
          if (etag || lastModified) {
            const origText = await res.text()
            state.etagCache.set(url, { etag, lastModified, bodyText: origText })
            return {
              ok: true,
              status: res.status,
              headers: res.headers,
              text: async () => origText,
              json: async () => JSON.parse(origText)
            }
          }
        }
        return res
      } catch (err) {
        state.lastFinishAt = Date.now()
        state.consecutiveTimeouts += 1
        if (state.consecutiveTimeouts >= this.maxConsecutiveTimeouts) {
          state.circuitOpen = true
          state.circuitOpenedAt = Date.now()
          state.blockedStatus = 504
          state.circuitReason = `Múltiples timeouts en ${host} (${err?.message || 'timeout'}) — pausado para proteger el sitio`
        }
        throw err
      } finally {
        this._releaseGlobalSlot()
      }
    })

    state.tail = task.catch(() => {})
    return task
  }
}

export const defaultPoliteScheduler = new PoliteHostScheduler({
  defaultMinDelayMs: 680,
  defaultJitterMs: 220,
  maxConcurrentHosts: 2,
  maxConsecutiveTimeouts: 2,
  defaultTimeoutMs: 12000
})
