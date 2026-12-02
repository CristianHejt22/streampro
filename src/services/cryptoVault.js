/**
 * StreamePro Vault v3 — Núcleo Criptográfico y Protección Anti-Hackeo
 * - Cifrado autenticado AES-256-GCM mediante Web Crypto API
 * - Llave maestra de dispositivo no exportable almacenada en IndexedDB
 * - Hash de contraseñas PBKDF2-HMAC-SHA256 (120.000 iteraciones) + comparación en tiempo constante
 * - Respaldos cifrados con frase de paso (PBKDF2 150.000 iteraciones + AES-256-GCM)
 * - Bloqueo progresivo anti-fuerza bruta + sanitización anti-XSS/Prototype-Pollution
 */

const KEYRING_DB_NAME = 'streamepro_vault_keyring_v3'
const KEYRING_STORE = 'keys'
const KEYRING_MASTER_ID = 'vault_aes_master_v3'
const LOCKOUT_STORAGE_KEY = 'streampro_vault_v3_auth_guard'
const HMAC_STORAGE_KEY = 'streampro_vault_v3_session_guard'

let _deviceAesKey = null
let _sessionHmacKey = null
let _fallbackRawKey = null

function getSubtle() {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    return globalThis.crypto.subtle
  }
  return null
}

function getRandomBytes(len) {
  const bytes = new Uint8Array(len)
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    throw new Error('Web Crypto CSPRNG no disponible en este entorno')
  }
  return bytes
}

export function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < arr.length; i += chunkSize) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

export function base64ToBytes(b64) {
  const binary = atob(String(b64 || ''))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export function constantTimeEqual(aStr, bStr) {
  const a = String(aStr ?? '')
  const b = String(bStr ?? '')
  const maxLen = Math.max(a.length, b.length)
  let diff = a.length ^ b.length
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0
    const cb = i < b.length ? b.charCodeAt(i) : 0
    diff |= (ca ^ cb)
  }
  return diff === 0
}

/**
 * Sanitiza strings y objetos contra XSS, scripts embebidos y Prototype Pollution
 */
export function sanitizeSecurityString(val) {
  if (typeof val !== 'string') return val
  return val
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/vbscript\s*:/gi, '')
    .replace(/data\s*:\s*text\/html/gi, '')
    .replace(/\bon\w+\s*=/gi, '')
}

export function sanitizeSecurityObject(data, depth = 0) {
  if (depth > 25 || data === null || data === undefined) return data
  if (typeof data === 'string') return sanitizeSecurityString(data)
  if (typeof data !== 'object') return data
  if (data instanceof Date) return data.toISOString()
  if (Array.isArray(data)) {
    return data.map(item => sanitizeSecurityObject(item, depth + 1))
  }
  const clean = {}
  for (const [k, v] of Object.entries(data)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue
    if (v === undefined) continue
    clean[k] = sanitizeSecurityObject(v, depth + 1)
  }
  return clean
}

function openKeyringDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'))
      return
    }
    const req = indexedDB.open(KEYRING_DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(KEYRING_STORE)) {
        db.createObjectStore(KEYRING_STORE)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('IndexedDB error'))
  })
}

async function idbGetKey(id) {
  const db = await openKeyringDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(KEYRING_STORE, 'readonly')
    const store = tx.objectStore(KEYRING_STORE)
    const req = store.get(id)
    req.onsuccess = () => {
      db.close()
      resolve(req.result || null)
    }
    req.onerror = () => {
      db.close()
      reject(req.error)
    }
  })
}

async function idbPutKey(id, value) {
  const db = await openKeyringDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(KEYRING_STORE, 'readwrite')
    const store = tx.objectStore(KEYRING_STORE)
    const req = store.put(value, id)
    req.onsuccess = () => {
      db.close()
      resolve(true)
    }
    req.onerror = () => {
      db.close()
      reject(req.error)
    }
  })
}

/**
 * Obtiene o crea la llave AES-256-GCM no exportable en IndexedDB del origen actual
 */
export async function getOrCreateDeviceVaultKey() {
  if (_deviceAesKey) return _deviceAesKey
  const subtle = getSubtle()
  if (!subtle) return null

  try {
    const existing = await idbGetKey(KEYRING_MASTER_ID)
    if (existing) {
      _deviceAesKey = existing
      return _deviceAesKey
    }
    const key = await subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false, // NO exportable fuera del navegador
      ['encrypt', 'decrypt']
    )
    await idbPutKey(KEYRING_MASTER_ID, key)
    _deviceAesKey = key
    return _deviceAesKey
  } catch (e) {
    // Fallback controlado si IndexedDB está restringido (ej. navegación privada estricta)
    if (!_fallbackRawKey) {
      _fallbackRawKey = await subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      )
    }
    return _fallbackRawKey
  }
}

export async function getOrCreateSessionHmacKey() {
  if (_sessionHmacKey) return _sessionHmacKey
  const subtle = getSubtle()
  if (!subtle) return null
  try {
    const existing = await idbGetKey(HMAC_STORAGE_KEY)
    if (existing) {
      _sessionHmacKey = existing
      return _sessionHmacKey
    }
    const key = await subtle.generateKey(
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign', 'verify']
    )
    await idbPutKey(HMAC_STORAGE_KEY, key)
    _sessionHmacKey = key
    return _sessionHmacKey
  } catch {
    _sessionHmacKey = await subtle.generateKey(
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign', 'verify']
    )
    return _sessionHmacKey
  }
}

export async function encryptVaultJson(value) {
  const subtle = getSubtle()
  const key = await getOrCreateDeviceVaultKey()
  if (!subtle || !key) {
    throw new Error('SubtleCrypto no disponible para cifrar bóveda')
  }
  const iv = getRandomBytes(12)
  const encoded = new TextEncoder().encode(JSON.stringify(value))
  const cipherBuffer = await subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded)
  return {
    __v3vault: 1,
    alg: 'AES-256-GCM',
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(cipherBuffer)),
    ts: Date.now()
  }
}

export async function decryptVaultJson(envelope) {
  if (!envelope || typeof envelope !== 'object' || envelope.__v3vault !== 1) {
    return envelope
  }
  const subtle = getSubtle()
  const key = await getOrCreateDeviceVaultKey()
  if (!subtle || !key) {
    throw new Error('SubtleCrypto no disponible para descifrar bóveda')
  }
  const iv = base64ToBytes(envelope.iv)
  const ct = base64ToBytes(envelope.ct)
  const plainBuf = await subtle.decrypt({ name: 'AES-GCM', iv }, key, ct)
  const text = new TextDecoder().decode(plainBuf)
  return JSON.parse(text)
}

async function deriveAesKeyFromPassphrase(passphrase, saltBytes, iterations = 150000) {
  const subtle = getSubtle()
  if (!subtle) throw new Error('Web Crypto API requerida para cifrado con contraseña')
  const passBytes = new TextEncoder().encode(String(passphrase || ''))
  const baseKey = await subtle.importKey('raw', passBytes, 'PBKDF2', false, ['deriveKey'])
  return subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

/**
 * Cifra un backup completo con frase de paso de usuario (PBKDF2 + AES-256-GCM)
 */
export async function encryptBackupWithPassphrase(payloadObject, passphrase) {
  const pass = String(passphrase || '')
  if (pass.length < 8) {
    throw new Error('La clave del respaldo cifrado debe tener al menos 8 caracteres.')
  }
  const subtle = getSubtle()
  const salt = getRandomBytes(16)
  const iv = getRandomBytes(12)
  const iterations = 150000
  const aesKey = await deriveAesKeyFromPassphrase(pass, salt, iterations)
  const encoded = new TextEncoder().encode(JSON.stringify(payloadObject))
  const cipherBuffer = await subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, encoded)

  return JSON.stringify(
    {
      format: 'STREAMEPRO_VAULT_V3_ENCRYPTED',
      version: 3,
      alg: 'AES-256-GCM',
      kdf: 'PBKDF2-HMAC-SHA256',
      iter: iterations,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(cipherBuffer)),
      createdAt: new Date().toISOString()
    },
    null,
    2
  )
}

export async function decryptBackupWithPassphrase(rawJsonString, passphrase) {
  const parsed = JSON.parse(String(rawJsonString || '{}'))
  if (parsed?.format !== 'STREAMEPRO_VAULT_V3_ENCRYPTED') {
    // Respaldo legado JSON en texto plano
    return { legacyPlaintext: true, data: parsed }
  }
  const subtle = getSubtle()
  const pass = String(passphrase || '')
  if (!pass) {
    throw new Error('Ingresa la contraseña del respaldo cifrado (.spro-vault).')
  }
  const salt = base64ToBytes(parsed.salt)
  const iv = base64ToBytes(parsed.iv)
  const ct = base64ToBytes(parsed.ct)
  const iterations = Math.max(50000, Number(parsed.iter || 150000))
  const aesKey = await deriveAesKeyFromPassphrase(pass, salt, iterations)
  const plainBuf = await subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ct)
  const data = JSON.parse(new TextDecoder().decode(plainBuf))
  return { legacyPlaintext: false, data }
}

/**
 * Hashea una contraseña con PBKDF2-HMAC-SHA256 + salt aleatorio de 16 bytes
 */
export async function hashPasswordPbkdf2(password, iterations = 120000) {
  const subtle = getSubtle()
  const rawPass = String(password || '')
  if (!rawPass) throw new Error('Contraseña vacía')
  if (!subtle) {
    throw new Error('SubtleCrypto no disponible')
  }
  const salt = getRandomBytes(16)
  const baseKey = await subtle.importKey('raw', new TextEncoder().encode(rawPass), 'PBKDF2', false, ['deriveBits'])
  const bits = await subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    256
  )
  return `pbkdf2_sha256$${iterations}$${bytesToBase64(salt)}$${bytesToBase64(new Uint8Array(bits))}`
}

export async function verifyPasswordPbkdf2(candidatePassword, storedHash) {
  const rawHash = String(storedHash || '')
  const candidate = String(candidatePassword || '')
  if (!rawHash || !candidate) return false

  if (!rawHash.startsWith('pbkdf2_sha256$')) {
    return false
  }
  const parts = rawHash.split('$')
  if (parts.length !== 4) return false

  const iter = Math.max(10000, parseInt(parts[1], 10) || 120000)
  const salt = base64ToBytes(parts[2])
  const expectedB64 = parts[3]

  const subtle = getSubtle()
  if (!subtle) return false

  const baseKey = await subtle.importKey('raw', new TextEncoder().encode(candidate), 'PBKDF2', false, ['deriveBits'])
  const bits = await subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' },
    baseKey,
    256
  )
  const actualB64 = bytesToBase64(new Uint8Array(bits))
  return constantTimeEqual(actualB64, expectedB64)
}

/**
 * Firma y verifica payloads de sesión local con HMAC-SHA256 no falsificable desde consola
 */
export async function signLocalSessionPayload(payloadObj) {
  const subtle = getSubtle()
  const hmacKey = await getOrCreateSessionHmacKey()
  if (!subtle || !hmacKey) return null
  const jsonStr = JSON.stringify(payloadObj)
  const sigBuf = await subtle.sign('HMAC', hmacKey, new TextEncoder().encode(jsonStr))
  return {
    payload: jsonStr,
    sig: bytesToBase64(new Uint8Array(sigBuf))
  }
}

export async function verifyLocalSessionPayload(signedEnvelope) {
  try {
    if (!signedEnvelope || typeof signedEnvelope.payload !== 'string' || typeof signedEnvelope.sig !== 'string') {
      return null
    }
    const subtle = getSubtle()
    const hmacKey = await getOrCreateSessionHmacKey()
    if (!subtle || !hmacKey) return null
    const ok = await subtle.verify(
      'HMAC',
      hmacKey,
      base64ToBytes(signedEnvelope.sig),
      new TextEncoder().encode(signedEnvelope.payload)
    )
    if (!ok) return null
    const data = JSON.parse(signedEnvelope.payload)
    if (data.expiresAt && Date.now() > Number(data.expiresAt)) {
      return null
    }
    return data
  } catch {
    return null
  }
}

/**
 * Bloqueo progresivo anti-fuerza bruta en el cliente (respaldado además por rate-limit en servidor)
 */
function readLockMap() {
  try {
    return JSON.parse(localStorage.getItem(LOCKOUT_STORAGE_KEY) || '{}') || {}
  } catch {
    return {}
  }
}

function writeLockMap(map) {
  try {
    localStorage.setItem(LOCKOUT_STORAGE_KEY, JSON.stringify(map))
  } catch {}
}

export function checkAuthLockout(bucketKey = 'admin') {
  const map = readLockMap()
  const entry = map[bucketKey]
  if (!entry) {
    return { locked: false, blocked: false, remainingSec: 0, retryAfterSec: 0, attempts: 0, attemptsRemaining: 5 }
  }
  const now = Date.now()
  const attempts = Number(entry.attempts || 0)
  const attemptsRemaining = Math.max(0, (attempts >= 5 ? 8 : 5) - attempts)
  if (entry.lockUntil && now < entry.lockUntil) {
    const remSec = Math.ceil((entry.lockUntil - now) / 1000)
    return {
      locked: true,
      blocked: true,
      remainingSec: remSec,
      retryAfterSec: remSec,
      attempts,
      attemptsRemaining: 0
    }
  }
  return { locked: false, blocked: false, remainingSec: 0, retryAfterSec: 0, attempts, attemptsRemaining }
}

export function recordAuthFailure(bucketKey = 'admin') {
  const map = readLockMap()
  const prev = map[bucketKey] || { attempts: 0, lockUntil: 0 }
  const nextAttempts = Number(prev.attempts || 0) + 1
  let lockMs = 0
  if (nextAttempts >= 8) lockMs = 15 * 60 * 1000
  else if (nextAttempts >= 5) lockMs = 3 * 60 * 1000
  const lockUntil = lockMs > 0 ? Date.now() + lockMs : 0
  map[bucketKey] = { attempts: nextAttempts, lockUntil, updatedAt: Date.now() }
  writeLockMap(map)
  const remSec = Math.ceil(lockMs / 1000)
  const locked = lockMs > 0
  const attemptsRemaining = locked ? 0 : Math.max(0, (nextAttempts >= 5 ? 8 : 5) - nextAttempts)
  return {
    attempts: nextAttempts,
    attemptsRemaining,
    locked,
    blocked: locked,
    remainingSec: remSec,
    retryAfterSec: remSec
  }
}

export function resetAuthFailures(bucketKey = 'admin') {
  const map = readLockMap()
  if (map[bucketKey]) {
    delete map[bucketKey]
    writeLockMap(map)
  }
}
