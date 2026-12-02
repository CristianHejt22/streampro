import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import './style.css'
import { initSecureVaultV3 } from './services/db'
import { useAdminStore } from './store/admin'

// Manejador global para actualización de recursos al desplegar nuevas versiones
window.addEventListener('vite:preloadError', (event) => {
  console.warn('Nueva versión de StreamePro detectada. Actualizando recursos...', event)
  if (!window.__reloadingOnPreload) {
    window.__reloadingOnPreload = true
    setTimeout(() => { window.location.reload() }, 1000)
  }
})

async function bootstrapStreamePro() {
  // 1. Desbloquear Bóveda Encriptada v3 (AES-256-GCM) y migrar datos v2 antes de inicializar Pinia
  try {
    await initSecureVaultV3()
  } catch (e) {
    console.warn('[Vault v3] Advertencia de inicialización criptográfica:', e)
  }

  const app = createApp(App)
  const pinia = createPinia()

  app.use(pinia)
  app.use(router)

  // 2. Sincronizar solo configuración pública de tienda (sin exponer PII ni órdenes a visitantes)
  try {
    const adminStore = useAdminStore()
    adminStore.initStoreSettingsSync().catch(() => {})
  } catch (e) {
    console.warn('[Sync] Inicialización en segundo plano:', e)
  }

  // 3. Control de Service Workers
  if ('serviceWorker' in navigator) {
    if (import.meta.env.DEV) {
      navigator.serviceWorker.getRegistrations().then(registrations => {
        for (const r of registrations) {
          r.unregister()
        }
      })
    } else {
      navigator.serviceWorker.getRegistrations().then(registrations => {
        for (const r of registrations) {
          r.update().catch(() => {})
        }
      })
    }
  }

  app.mount('#app')
}

bootstrapStreamePro()
