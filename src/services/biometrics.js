// Servicio de Autenticación Biométrica (WebAuthn / Windows Hello / Face ID / Touch ID)
// y Gestión de Sesiones Firmadas con HMAC-SHA256 (Vault v3 Anti-Falsificación)
import { signLocalSessionPayload, verifyLocalSessionPayload } from './cryptoVault'

const BIOMETRIC_PREFIX = 'streamepro_v3_bio_'
const SESSION_PREFIX = 'streamepro_v3_session_'

const ROLE_TTL_MS = {
  admin: 12 * 60 * 60 * 1000,   // 12 horas máximo para sesión administrativa
  reseller: 7 * 24 * 60 * 60 * 1000
}

export async function isBiometricsAvailable() {
  if (typeof window === 'undefined') return false
  if (!window.PublicKeyCredential || !window.isSecureContext) return false
  try {
    if (PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
    }
    return false
  } catch {
    return false
  }
}

function getRpConfig() {
  const rp = { name: 'StreamePro Digital' }
  if (typeof window !== 'undefined' && window.location?.hostname) {
    const host = window.location.hostname
    if (host === 'localhost' || (!/^(\d{1,3}\.){3}\d{1,3}$/.test(host) && !host.includes(':'))) {
      rp.id = host
    }
  }
  return rp
}

/**
 * Registra credenciales WebAuthn reales y firma el registro con HMAC local
 */
export async function registerBiometricCredential(role, userObj) {
  try {
    const isSupported = await isBiometricsAvailable()
    if (!isSupported || !navigator.credentials?.create) {
      return { error: 'Tu dispositivo o navegador no soporta autenticación biométrica segura (WebAuthn en HTTPS).' }
    }

    const challenge = new Uint8Array(32)
    window.crypto.getRandomValues(challenge)
    const userId = new Uint8Array(16)
    window.crypto.getRandomValues(userId)

    const credential = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: getRpConfig(),
        user: {
          id: userId,
          name: userObj.username || userObj.id || role,
          displayName: userObj.name || userObj.storeName || 'Usuario StreamePro'
        },
        pubKeyCredParams: [
          { alg: -7, type: 'public-key' },
          { alg: -257, type: 'public-key' }
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required'
        },
        timeout: 60000
      }
    })

    if (!credential || !credential.id) {
      return { error: 'No se completó el registro biométrico.' }
    }

    const payload = {
      role,
      userId: userObj.id || userObj.username,
      username: userObj.username,
      name: userObj.name || userObj.storeName,
      credentialId: credential.id,
      rawId: credential.id,
      createdAt: new Date().toISOString()
    }

    const signed = await signLocalSessionPayload(payload)
    if (!signed) {
      return { error: 'No se pudo firmar criptográficamente el registro biométrico.' }
    }
    localStorage.setItem(BIOMETRIC_PREFIX + role, JSON.stringify(signed))
    return { success: true, payload }
  } catch (err) {
    console.warn('[Biometrics] Error durante registro:', err)
    return { error: err?.message || 'No se pudo registrar la biometría en este dispositivo' }
  }
}

/**
 * Verifica biométricamente vía WebAuthn real + firma HMAC (sin bypass cuando WebAuthn falla o no existe)
 */
export async function authenticateWithBiometrics(role) {
  try {
    const raw = localStorage.getItem(BIOMETRIC_PREFIX + role)
    if (!raw) {
      return { error: 'No hay datos biométricos configurados en este dispositivo para este perfil' }
    }
    const parsed = JSON.parse(raw)
    const bioData = await verifyLocalSessionPayload(parsed)
    if (!bioData || bioData.role !== role) {
      localStorage.removeItem(BIOMETRIC_PREFIX + role)
      return { error: 'Registro biométrico inválido o manipulado. Volvé a vincularlo.' }
    }

    const isSupported = await isBiometricsAvailable()
    if (!isSupported || !navigator.credentials?.get) {
      return { error: 'Autenticación biométrica WebAuthn requerida para iniciar sesión con huella/PIN.' }
    }

    const challenge = new Uint8Array(32)
    window.crypto.getRandomValues(challenge)

    const getOptions = {
      publicKey: {
        challenge,
        timeout: 60000,
        userVerification: 'required'
      }
    }
    const rpConfig = getRpConfig()
    if (rpConfig.id) {
      getOptions.publicKey.rpId = rpConfig.id
    }

    const assertion = await navigator.credentials.get(getOptions)
    if (!assertion || (bioData.credentialId && assertion.id !== bioData.credentialId)) {
      return { error: 'La credencial biométrica no coincide con este perfil.' }
    }

    return { success: true, bioData }
  } catch (err) {
    console.warn('[Biometrics] Error al autenticar:', err)
    return { error: err?.name === 'NotAllowedError' ? 'Autenticación biométrica cancelada' : 'Error en la verificación biométrica' }
  }
}

export function hasBiometricEnrolled(role) {
  try {
    return Boolean(localStorage.getItem(BIOMETRIC_PREFIX + role))
  } catch {
    return false
  }
}

export function removeBiometricEnrollment(role) {
  try {
    localStorage.removeItem(BIOMETRIC_PREFIX + role)
    return true
  } catch {
    return false
  }
}

/**
 * Sesión Recordada Firmada con HMAC-SHA256 y Expiración (Anti-Manipulación desde Consola)
 */
export async function saveRememberedSession(role, userObj) {
  try {
    const ttl = ROLE_TTL_MS[role] || ROLE_TTL_MS.reseller
    const payload = {
      role,
      id: userObj.id,
      username: userObj.username,
      name: userObj.name || userObj.storeName || '',
      timestamp: Date.now(),
      expiresAt: Date.now() + ttl
    }
    const signed = await signLocalSessionPayload(payload)
    if (!signed) return false
    localStorage.setItem(SESSION_PREFIX + role, JSON.stringify(signed))
    return true
  } catch {
    return false
  }
}

export async function getRememberedSession(role) {
  try {
    const raw = localStorage.getItem(SESSION_PREFIX + role)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    const verified = await verifyLocalSessionPayload(parsed)
    if (!verified || verified.role !== role) {
      localStorage.removeItem(SESSION_PREFIX + role)
      return null
    }
    return verified
  } catch {
    return null
  }
}

export function clearRememberedSession(role) {
  try {
    localStorage.removeItem(SESSION_PREFIX + role)
    return true
  } catch {
    return false
  }
}
