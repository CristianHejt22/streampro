<script setup>
import { ref, computed, watch, onMounted, defineAsyncComponent } from 'vue'
import { useResellerStore, useAdminStore } from '../store/admin'
import { useToastStore } from '../store/toast'
import { loadDb, DB_KEYS } from '../services/db'
import { toPng } from 'html-to-image'
import { generateMarketingCopy } from '../utils/marketing'
import { sendLocalNotification, playNotificationSound } from '../services/notifications'
import { ALLY_RESELLER_TIERS, computeAllyStreamingPlanPricing } from '../services/streamingPricingEngine'
const FlyerGeneratorModal = defineAsyncComponent(() => import('../components/FlyerGeneratorModal.vue'))
const SharePlaqueModal = defineAsyncComponent(() => import('../components/SharePlaqueModal.vue'))
const ReceiptViewerModal = defineAsyncComponent(() => import('../components/ReceiptViewerModal.vue'))
const ReelsStoryStudioModal = defineAsyncComponent(() => import('../components/ReelsStoryStudioModal.vue'))
import { deleteReceipt } from '../services/receiptCloudStorage'
import { 
  isBiometricsAvailable, 
  registerBiometricCredential, 
  authenticateWithBiometrics, 
  hasBiometricEnrolled, 
  removeBiometricEnrollment, 
  saveRememberedSession, 
  getRememberedSession, 
  clearRememberedSession 
} from '../services/biometrics'


// ========================================================
// GESTOR DE TIENDA PERSONALIZADA CON URL CORTA (streamepro.me/:slug)
// ========================================================
const shopForm = ref({
  enabled: true,
  slug: 'shopdc',
  storeName: '',
  tagline: '',
  whatsapp: '',
  bannerText: '',
  cbuAlias: '',
  cbuNumber: '',
  bankName: 'Mercado Pago / Banco',
  holderName: '',
  showStreaming: true,
  showCombos: true,
  showGaming: true,
  showPhysical: false,
  catalogMode: 'all',
  enabledStreamingPlatforms: ['Netflix', 'Netflix Perfil Extra', 'Max', 'Disney+', 'Spotify', 'IPTV', 'Prime Video', 'YouTube Premium', 'Canva Pro'],
  enabledGamingPlatforms: ['PS5', 'PS4'],
  enabledCombos: [],
  enabledPhysicalCategories: []
})

const availableStreamingOptions = computed(() => {
  const catalog = adminStore.pricingCatalog || {}
  const list = Object.keys(catalog)
  return list.length > 0 ? list : ['Netflix', 'Netflix Perfil Extra', 'Max', 'Disney+', 'Spotify', 'IPTV', 'Prime Video', 'YouTube Premium', 'Canva Pro']
})

const availablePhysicalCategories = computed(() => {
  const prods = adminStore.physicalProducts || []
  const cats = new Set(prods.map(p => p.category || p.categoryName).filter(Boolean))
  return Array.from(cats)
})

const availableCombosList = computed(() => {
  return (adminStore.computedPackages || adminStore.packages || []).filter(p => p.active)
})

const toggleStreamingPlatformOption = (plat) => {
  const list = shopForm.value.enabledStreamingPlatforms
  const idx = list.indexOf(plat)
  if (idx !== -1) {
    if (list.length > 1) list.splice(idx, 1)
    else toast.add('Debes dejar al menos una plataforma habilitada', 'warning')
  } else {
    list.push(plat)
  }
}

const selectAllStreamingPlatforms = () => {
  shopForm.value.enabledStreamingPlatforms = [...availableStreamingOptions.value]
  toast.add('Todas las plataformas de streaming habilitadas', 'info')
}

const clearStreamingPlatforms = () => {
  if (availableStreamingOptions.value.length > 0) {
    shopForm.value.enabledStreamingPlatforms = [availableStreamingOptions.value[0]]
    toast.add('Se mantuvo al menos 1 plataforma activa', 'info')
  }
}

const toggleGamingPlatformOption = (cons) => {
  const list = shopForm.value.enabledGamingPlatforms
  const idx = list.indexOf(cons)
  if (idx !== -1) {
    if (list.length > 1) list.splice(idx, 1)
    else toast.add('Debes dejar al menos una consola habilitada', 'warning')
  } else {
    list.push(cons)
  }
}

const toggleComboOption = (comboId) => {
  if (!Array.isArray(shopForm.value.enabledCombos)) {
    shopForm.value.enabledCombos = []
  }
  const list = shopForm.value.enabledCombos
  const idx = list.indexOf(comboId)
  if (idx !== -1) {
    list.splice(idx, 1)
  } else {
    list.push(comboId)
  }
}

const selectAllCombos = () => {
  shopForm.value.enabledCombos = []
  toast.add('Todos los combos promocionales habilitados en tu tienda', 'info')
}

const togglePhysicalCategoryOption = (cat) => {
  if (!Array.isArray(shopForm.value.enabledPhysicalCategories)) {
    shopForm.value.enabledPhysicalCategories = []
  }
  const list = shopForm.value.enabledPhysicalCategories
  const idx = list.indexOf(cat)
  if (idx !== -1) {
    list.splice(idx, 1)
  } else {
    list.push(cat)
  }
}

const selectAllPhysicalCategories = () => {
  shopForm.value.enabledPhysicalCategories = []
  toast.add('Todas las categorías físicas habilitadas en tu tienda', 'info')
}

const setPresetCatalogMode = (mode) => {
  shopForm.value.catalogMode = mode
  if (mode === 'all') {
    shopForm.value.showStreaming = true
    shopForm.value.showCombos = true
    shopForm.value.showGaming = true
    shopForm.value.showPhysical = true
    shopForm.value.enabledStreamingPlatforms = [...availableStreamingOptions.value]
    shopForm.value.enabledGamingPlatforms = ['PS5', 'PS4']
    shopForm.value.enabledCombos = []
    shopForm.value.enabledPhysicalCategories = []
    toast.add('🌟 Modo activado: Vender TODO el catálogo (Streaming, Combos, Gaming y Físicos)', 'success')
  } else if (mode === 'digital') {
    shopForm.value.showStreaming = true
    shopForm.value.showCombos = true
    shopForm.value.showGaming = true
    shopForm.value.showPhysical = false
    toast.add('⚡ Modo activado: Solo Digital (Físicos Deshabilitados/Ocultos)', 'info')
  } else if (mode === 'streaming') {
    shopForm.value.showStreaming = true
    shopForm.value.showCombos = true
    shopForm.value.showGaming = false
    shopForm.value.showPhysical = false
    toast.add('🎬 Modo activado: Solo Streaming & Combos (Juegos y Físicos Ocultos)', 'info')
  }
}

const resellerStore = useResellerStore()
const adminStore = useAdminStore()
const toast = useToastStore()

const initShopForm = () => {
  const cur = resellerStore.sessionUser || {}
  const cfg = cur.shopConfig || {}
  shopForm.value = {
    enabled: cfg.enabled !== false,
    slug: cur.shopSlug || cfg.slug || cur.id?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'shopdc',
    storeName: cur.storeName || cfg.storeName || cur.name || 'Mi Tienda Oficial',
    tagline: cfg.tagline || 'Videojuegos Digitales, Tecnología & Streaming Garantizado',
    whatsapp: cur.contactNumber || cfg.whatsapp || '',
    bannerText: cfg.bannerText || '¡Activación rápida en 10-60 minutos con garantía oficial StreamePro!',
    cbuAlias: cur.cbuAlias || cfg.cbuAlias || '',
    cbuNumber: cur.cbuNumber || cfg.cbuNumber || '',
    bankName: cur.bankName || cfg.bankName || 'Mercado Pago / Banco',
    holderName: cur.holderName || cfg.holderName || cur.name || '',
    catalogMode: cfg.catalogMode || 'all',
    showStreaming: cfg.showStreaming !== false,
    showCombos: cfg.showCombos !== false,
    showGaming: cfg.showGaming !== false,
    showPhysical: Boolean(cfg.showPhysical),
    enabledStreamingPlatforms: cfg.enabledStreamingPlatforms || ['Netflix', 'Netflix Perfil Extra', 'Max', 'Disney+', 'Spotify', 'IPTV', 'Prime Video', 'YouTube Premium', 'Canva Pro'],
    enabledGamingPlatforms: cfg.enabledGamingPlatforms || ['PS5', 'PS4'],
    enabledCombos: cfg.enabledCombos || [],
    enabledPhysicalCategories: cfg.enabledPhysicalCategories || [],
    mercadoPagoEnabled: cfg.mercadoPagoEnabled !== false,
    mercadoPagoAccessToken: cfg.mercadoPagoAccessToken || cur.mercadoPagoAccessToken || '',
    mercadoPagoPublicKey: cfg.mercadoPagoPublicKey || cur.mercadoPagoPublicKey || ''
  }
}

watch(() => resellerStore.sessionUser, () => {
  initShopForm()
}, { immediate: true })

const saveMyShopConfig = async () => {
  if (!shopForm.value.slug) {
    toast.add('Ingresa una URL corta válida para tu tienda (ej: shopdc)', 'error')
    return
  }
  const cleanSlug = shopForm.value.slug.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '')
  shopForm.value.slug = cleanSlug

  const res = resellerStore.updateShopConfig({
    ...shopForm.value,
    slug: cleanSlug
  })
  if (res.success) {
    const physicalText = shopForm.value.showPhysical ? 'con Catálogo Físico HABILITADO' : 'con Catálogo Físico DESHABILITADO (Oculto)'
    toast.add(`✓ ¡Tienda guardada con éxito! Link activo: ${getBaseOrigin()}/${cleanSlug} (${physicalText})`, 'success')
  } else {
    toast.add(res.error || 'Error al guardar la tienda', 'error')
  }
}

const copyShopShortUrl = () => {
  const url = `${getBaseOrigin()}/${shopForm.value.slug}`
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url).catch(() => {})
    toast.add(`✓ Enlace copiado: ${url}`, 'success')
  }
}

const shareShopWhatsApp = () => {
  const url = `${getBaseOrigin()}/${shopForm.value.slug}`
  const title = shopForm.value.storeName || 'Mi Tienda'
  const text = `👋 *¡Hola! Te invito a visitar mi tienda oficial:* *${title}*\n\n` +
    `🎬 Cuentas oficiales de Streaming con PIN Privado\n` +
    `🎮 Videojuegos Digitales PS5 & PS4 con entrega inmediata\n` +
    `🛡️ Garantía de reposición 100% y atención personalizada\n\n` +
    `👉 *Mirá todos los productos acá:*\n${url}`
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank')
}

const openLiveShop = () => {
  window.open(`/${shopForm.value.slug}`, '_blank')
}

const tab = ref('crm') 
const showFlyerModal = ref(false)
const flyerInitialProduct = ref(null)
const showSharePlaqueModal = ref(false)
const sharePlaquePayload = ref(null)
const showReelsStudioModal = ref(false)
const reelsStudioPayload = ref(null)

const activeResellerPromoCode = computed(() => {
  const rId = currentResellerId.value
  const dUser = (adminStore.discountUsers || []).find(u => u.resellerId === rId || u.phone === resellerStore.sessionUser?.contactNumber || u.code === rId)
  return dUser?.code || ''
})

const openReelsStudio = (item = null) => {
  reelsStudioPayload.value = item
  showReelsStudioModal.value = true
}

// MODAL DE COMPROBANTE EN MINI NUBE (JPG, PNG, PDF)
const showReceiptModal = ref(false)
const selectedReceiptOrder = ref(null)

const openReceiptViewer = (order) => {
  selectedReceiptOrder.value = order
  showReceiptModal.value = true
}

const handleConfirmCloseFromResellerReceipt = async (order) => {
  showReceiptModal.value = false
  if (confirm(`¿Confirmar recepción de pago y cerrar el comprobante del pedido #${order.id}? El comprobante se eliminará de la nube para liberar memoria.`)) {
    await deleteReceipt(order.id)
    if (order.hasReceipt) order.hasReceipt = false
    order.receiptStatus = 'verified_and_purged'
    order.voucher = 'Comprobante verificado y depurado'
    adminStore.persist()
    toast.add('Comprobante verificado y depurado con éxito de la mini nube', 'success')
  }
}

const handleReceiptPurgedReseller = async (orderId) => {
  await deleteReceipt(orderId)
  const sOrder = adminStore.orders.find(o => o.id === orderId)
  if (sOrder) {
    sOrder.hasReceipt = false
    sOrder.receiptStatus = 'verified_and_purged'
  }
  const pOrder = adminStore.physicalOrders.find(o => o.id === orderId)
  if (pOrder) {
    pOrder.hasReceipt = false
    pOrder.receiptStatus = 'verified_and_purged'
  }
  adminStore.persist()
  toast.add('Comprobante eliminado de la mini nube', 'info')
}

const openFlyerForProduct = (prod) => {
  const isPhysical = prod && (prod.itemType === 'physical' || prod.priceNumeric !== undefined || prod.categoryIds)
  if (isPhysical && (!adminStore.isStoreVisible || !adminStore.isPhysicalStoreVisible)) {
    toast.add('La generación de flyers físicos está en pausa porque la tienda física está inactiva.', 'warning')
    return
  }
  flyerInitialProduct.value = prod
  showFlyerModal.value = true
}

const openResellerSharePlaque = (prod) => {
  if (!prod) return
  const isPhysical = prod.itemType === 'physical' || (prod.categoryIds && !prod.effectivePrimaryPrice) || (!prod.effectivePrimaryPrice && prod.priceNumeric !== undefined)
  const isGaming = Boolean(prod.effectivePrimaryPrice || prod.itemType === 'gaming' || (prod.platform && prod.title && !prod.services))
  const isPackage = Boolean(prod.services || prod.itemType === 'package')

  if (isPhysical) {
    if (!adminStore.isStoreVisible || !adminStore.isPhysicalStoreVisible) {
      toast.add('La tienda física está en pausa temporalmente.', 'warning')
      return
    }
    const priceNum = typeof prod.priceNumeric === 'number'
      ? prod.priceNumeric
      : Number(String(prod.price || '').replace(/[^0-9]/g, '')) || 0
    const origNum = prod.hasDiscount
      ? (typeof prod.originalPriceNumeric === 'number' ? prod.originalPriceNumeric : Number(String(prod.originalPrice || '').replace(/[^0-9]/g, '')) || 0)
      : 0
    sharePlaquePayload.value = {
      mode: 'single',
      productType: 'physical',
      id: prod.id,
      title: prod.name,
      subtitle: '🚚 Stock Disponible · Envíos a Todo el País · Garantía Oficial',
      priceNumeric: priceNum,
      originalPrice: origNum > priceNum ? origNum : 0,
      discountPct: Number(prod.discountPercentage || 0),
      image: prod.image || '',
      tag: prod.categoryName || 'TIENDA OFICIAL'
    }
  } else if (isGaming) {
    sharePlaquePayload.value = {
      mode: 'single',
      productType: 'gaming',
      id: prod.id,
      licenseType: 'primary',
      title: prod.title || prod.name,
      subtitle: `${prod.platform || 'PS4 / PS5'} · Cuenta Primaria Oficial · Entrega 60/90 min`,
      priceNumeric: Number(prod.effectivePrimaryPrice || prod.effectiveSecondaryPrice || 0),
      image: prod.image || '',
      tag: `${prod.platform || 'DIGITAL'} · PRIMARIA`,
      platform: prod.platform || 'PS4 / PS5'
    }
  } else if (isPackage) {
    const promo = Number(prod.promoPrice || 0)
    const orig = Number(prod.originalPrice || 0)
    sharePlaquePayload.value = {
      mode: 'single',
      productType: 'package',
      id: prod.id || '',
      title: prod.title,
      subtitle: prod.description || `${(prod.services || []).length} Plataformas oficiales con PIN privado`,
      priceNumeric: promo,
      originalPrice: orig > promo ? orig : 0,
      discountPct: orig > promo && orig > 0 ? Math.round(((orig - promo) / orig) * 100) : 0,
      tag: prod.badge || 'COMBO STREAMING',
      services: prod.services || []
    }
  } else {
    sharePlaquePayload.value = {
      mode: 'single',
      productType: 'streaming',
      id: prod.platform || selectedPlatform.value,
      platform: prod.platform || selectedPlatform.value,
      title: prod.title || `${selectedPlatform.value} Oficial`,
      subtitle: prod.subtitle || `${devicesToPromo.value === 1 ? '1 Perfil Privado con PIN' : devicesToPromo.value + ' Dispositivos Simultáneos'} · Garantía 30 días`,
      priceNumeric: Number(prod.priceNumeric || priceToShow.value || 0),
      tag: (prod.platform || selectedPlatform.value).toUpperCase()
    }
  }
  showSharePlaqueModal.value = true
}
const filterStatus = ref('All')
const searchQuery = ref('')
const selectedClient = ref(null)
const showDetailModal = ref(false)

// Gestión de Billetera Virtual (Carga manual de saldo a favor acumulativo / Devoluciones)
const showWalletModal = ref(false)
const topUpAmount = ref(1000)
const topUpReason = ref('Carga de saldo a favor / Devolución')

// Alertas de Renovaciones pendientes que el Proveedor actualizó con nuevos datos de cuenta (Estricto por Revendedor)
const pendingRenewalsAlert = computed(() => {
  return adminStore.renewalRequests.filter(r => 
    r.status === 'Provider Updated' && 
    r.resellerId === currentResellerId.value &&
    r.resellerId !== 'DIRECT'
  )
})

// Alertas prioritarias enviadas por el Proveedor (Novedades, Cambios de clave, Eventualidades)
const resellerAlerts = computed(() => {
  return adminStore.resellerAlerts.filter(a => 
    (a.resellerId === currentResellerId.value || a.resellerId === 'ALL') &&
    a.resellerId !== 'DIRECT'
  )
})

const _seenResellerAlertIds = new Set((adminStore.resellerAlerts || []).map(a => a.id))
watch(
  () => (adminStore.resellerAlerts || []).map(a => a.id),
  (ids) => {
    ids.forEach((id) => {
      if (!id || _seenResellerAlertIds.has(id)) return
      _seenResellerAlertIds.add(id)
      const alertObj = (adminStore.resellerAlerts || []).find(a => a.id === id)
      if (!alertObj || alertObj.resellerId === 'DIRECT') return
      if (alertObj.resellerId !== currentResellerId.value && alertObj.resellerId !== 'ALL') return
      sendLocalNotification(alertObj.title || '🔔 Comunicado del Proveedor', {
        body: String(alertObj.message || '').slice(0, 140),
        tag: `spro-res-alt-${id}`,
        feedId: `res-alt-${id}`,
        category: 'support',
        tone: 'support',
        url: '/revendedor'
      })
    })
  }
)

const testResellerBrowserAlert = () => {
  playNotificationSound('support')
  sendLocalNotification('🔔 Prueba de Alerta para Revendedor', {
    body: 'Las alertas de pedidos, claves y renovaciones de StreamePro están activas.',
    tag: `spro-res-test-${Date.now()}`,
    category: 'support',
    tone: 'support',
    recordFeed: false,
    skipCategoryCheck: true
  })
  toast.add('🔔 Sonido y alerta de prueba enviados.', 'info')
}

// Modal para ver los Datos de Transferencia Bancaria del Proveedor
const showProviderBankModal = ref(false)

// Modal y formulario para Solicitar Compras Manuales desde el Panel Revendedor
const showManualPurchaseModal = ref(false)
const manualPurchaseForm = ref({
  orderType: 'single', // 'single' | 'package'
  packageId: '',
  platform: 'Netflix',
  planKey: '1_perfil',
  customerName: '',
  customerPhone: '',
  pinPreference: 'same',
  payWithWallet: false,
  profiles: [{ name: 'PERFIL 1' }]
})

const openManualPurchaseForPackage = (pkg) => {
  manualPurchaseForm.value.orderType = 'package'
  manualPurchaseForm.value.packageId = pkg.id
  manualPurchaseForm.value.payWithWallet = Number(resellerStore.wallet || 0) >= Number(pkg.resellerCost || pkg.providerCost || 0)
  showManualPurchaseModal.value = true
}

const onManualPlatformChange = () => {
  const catalog = adminStore.pricingCatalog[manualPurchaseForm.value.platform]
  if (catalog) {
    const firstPlanKey = Object.keys(catalog.plans)[0]
    manualPurchaseForm.value.planKey = firstPlanKey
    onManualPlanChange()
  }
}

const onManualPlanChange = () => {
  const catalog = adminStore.pricingCatalog[manualPurchaseForm.value.platform]
  if (catalog && catalog.plans[manualPurchaseForm.value.planKey]) {
    const plan = catalog.plans[manualPurchaseForm.value.planKey]
    manualPurchaseForm.value.profiles = Array.from({ length: plan.units }, (_, i) => ({
      name: `PERFIL ${i + 1}`
    }))
  }
}

const activeResellerRecord = computed(() => {
  return (adminStore.resellers || []).find(r => r.id === currentResellerId.value) || resellerStore.sessionUser || null
})

const activeAllyConfig = computed(() => {
  return activeResellerRecord.value?.allyConfig || { enabled: false, tier: 'estandar', discountPercent: 0, platformOverrides: {} }
})

const activeAllyTierMeta = computed(() => {
  const key = String(activeAllyConfig.value?.tier || 'estandar').toLowerCase()
  return ALLY_RESELLER_TIERS[key] || ALLY_RESELLER_TIERS.estandar
})

const getPlanPricingForReseller = (platform, planKey, planOverride = null) => {
  const plan = planOverride || adminStore.pricingCatalog?.[platform]?.plans?.[planKey]
  if (!plan) return null
  return computeAllyStreamingPlanPricing(plan, platform, planKey, activeAllyConfig.value)
}

const allyCatalogSearch = ref('')
const allyStreamingRows = computed(() => {
  const catalog = adminStore.pricingCatalog || {}
  const q = allyCatalogSearch.value.trim().toLowerCase()
  const rows = []
  Object.entries(catalog).forEach(([platform, pData]) => {
    if (!pData || !pData.plans) return
    if (q && !platform.toLowerCase().includes(q) && !(pData.name || '').toLowerCase().includes(q)) return
    const plans = Object.entries(pData.plans).map(([planKey, plan]) => {
      const calc = computeAllyStreamingPlanPricing(plan, platform, planKey, activeAllyConfig.value)
      return {
        platform,
        planKey,
        label: plan.label || planKey,
        units: plan.units || 1,
        ...calc
      }
    })
    rows.push({
      platform,
      name: pData.name || platform,
      badge: pData.badge || '4K UHD',
      plans
    })
  })
  return rows
})

const selectedManualPlanDetails = computed(() => {
  const catalog = adminStore.pricingCatalog[manualPurchaseForm.value.platform]
  return catalog?.plans[manualPurchaseForm.value.planKey] || null
})

const selectedManualPackageDetails = computed(() => {
  if (manualPurchaseForm.value.orderType !== 'package') return null
  const list = resellerStore.myPackages || []
  return list.find(p => p.id === manualPurchaseForm.value.packageId) || list[0] || null
})

const manualOrderPricing = computed(() => {
  if (manualPurchaseForm.value.orderType === 'package') {
    const pkg = selectedManualPackageDetails.value
    if (!pkg) return { cost: 0, price: 0, profit: 0, isAlly: false, discountPercent: 0, standardCost: 0, walletAdj: resellerStore.getAdjustedWalletPrice(0) }
    const cost = Number(pkg.resellerCost || pkg.providerCost || 0)
    const price = Number(pkg.promoPrice || 0)
    const profit = Number(pkg.resellerProfit || 0)
    return {
      cost,
      standardCost: cost,
      price,
      profit,
      isAlly: false,
      discountPercent: 0,
      walletAdj: resellerStore.getAdjustedWalletPrice(cost)
    }
  } else {
    const plan = selectedManualPlanDetails.value
    if (!plan) return { cost: 0, standardCost: 0, price: 0, profit: 0, isAlly: false, discountPercent: 0, walletAdj: resellerStore.getAdjustedWalletPrice(0) }
    const pricing = computeAllyStreamingPlanPricing(
      plan,
      manualPurchaseForm.value.platform,
      manualPurchaseForm.value.planKey,
      activeAllyConfig.value
    )
    return {
      cost: pricing.allyCost,
      standardCost: pricing.standardCost,
      price: pricing.clientPrice,
      profit: pricing.allyProfit,
      isAlly: pricing.isAlly,
      discountPercent: pricing.discountPercent,
      walletAdj: resellerStore.getAdjustedWalletPrice(pricing.allyCost)
    }
  }
})

const submitManualPurchase = () => {
  if (!manualPurchaseForm.value.customerName.trim()) {
    toast.add('Ingresa el nombre del cliente para la orden', 'error')
    return
  }

  const isPkg = manualPurchaseForm.value.orderType === 'package'
  if (isPkg && !manualPurchaseForm.value.packageId) {
    if (resellerStore.myPackages.length > 0) {
      manualPurchaseForm.value.packageId = resellerStore.myPackages[0].id
    } else {
      toast.add('No hay combos disponibles para seleccionar', 'error')
      return
    }
  }

  const result = resellerStore.requestManualPurchase({
    orderType: manualPurchaseForm.value.orderType,
    packageId: manualPurchaseForm.value.packageId,
    platform: manualPurchaseForm.value.platform,
    planKey: manualPurchaseForm.value.planKey,
    units: isPkg ? (selectedManualPackageDetails.value?.devices || 1) : (selectedManualPlanDetails.value?.units || 1),
    customerName: manualPurchaseForm.value.customerName.trim(),
    customerPhone: manualPurchaseForm.value.customerPhone.trim(),
    pinPreference: manualPurchaseForm.value.pinPreference,
    profiles: manualPurchaseForm.value.profiles,
    payWithWallet: manualPurchaseForm.value.payWithWallet && manualOrderPricing.value.walletAdj.isFullyCovered,
    usePartialWallet: manualPurchaseForm.value.payWithWallet && manualOrderPricing.value.walletAdj.isPartiallyCovered
  })

  if (result.success) {
    toast.add(`¡Orden manual enviada al Proveedor! Código: ${result.order.customerNumber}`, 'success')
    showManualPurchaseModal.value = false
    manualPurchaseForm.value.customerName = ''
    manualPurchaseForm.value.customerPhone = ''
  } else {
    toast.add(result.error || 'Error al procesar la compra manual', 'error')
  }
}

const filteredClients = computed(() => {
  return resellerStore.clients.filter(c => {
    // ESTRICTO: Solo clientes del revendedor autenticado, NUNCA clientes directos ni de terceros
    const belongsToMe = c.resellerId === currentResellerId.value && c.resellerId !== 'DIRECT'
    if (!belongsToMe) return false

    const matchesStatus = filterStatus.value === 'All' || c.status === filterStatus.value
    const query = searchQuery.value.toLowerCase().trim()
    const matchesSearch = !query ||
                          (c.name && c.name.toLowerCase().includes(query)) ||
                          (c.clientNumber && c.clientNumber.toLowerCase().includes(query)) ||
                          (c.id && c.id.toLowerCase().includes(query)) ||
                          (c.platform && c.platform.toLowerCase().includes(query))
    return matchesStatus && matchesSearch
  })
})

const getExpiryDays = (expiryDate) => {
  const diffTime = new Date(expiryDate) - new Date()
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24))
}

const getExpiryBadge = (expiryDate) => {
  const days = getExpiryDays(expiryDate)
  if (days < 0) {
    return { text: `Venció hace ${Math.abs(days)}d`, class: 'bg-red-500/20 text-red-400 border-red-500/30' }
  } else if (days <= 2) {
    return { text: `Vence en ${days}d (Urgente)`, class: 'bg-amber-500/20 text-amber-300 border-amber-500/30 animate-pulse' }
  } else if (days <= 7) {
    return { text: `${days} días restantes`, class: 'bg-yellow-500/10 text-yellow-400 border-yellow-500/20' }
  } else {
    return { text: `${days} días activos`, class: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' }
  }
}

const openDetails = (client) => {
  selectedClient.value = client
  showDetailModal.value = true
}

// Cargar saldo a favor en la billetera
const handleTopUpWallet = () => {
  if (topUpAmount.value > 0) {
    resellerStore.topUpWallet(topUpAmount.value, topUpReason.value)
    toast.add(`+$${topUpAmount.value} ARS cargados a la billetera (${topUpReason.value})`, 'success')
    showWalletModal.value = false
    topUpAmount.value = 1000
  }
}

// Reporte de caída SIN recompensa monetaria
const handleReportFailure = (client) => {
  resellerStore.reportFailureNoReward(client.id)
  toast.add(`Caída de ${client.platform} reportada. Se notificó al proveedor para revisión técnica.`, 'success')
}

// Confirmar nuevas cuentas actualizadas por el Proveedor en renovación
const confirmRenewalFromProvider = (renewal) => {
  resellerStore.confirmRenewalUpdate(renewal.id)
  toast.add(`Renovación de ${renewal.clientName} (${renewal.platform}) confirmada y activada`, 'success')
}

const handleRenew = (client) => {
  const result = adminStore.requestRenewal({
    clientId: client.id,
    clientNumber: client.clientNumber,
    clientName: client.name,
    platform: client.platform,
    planName: client.planName || `${client.devices} Pantallas`,
    resellerId: client.resellerId || currentResellerId.value
  })
  toast.add(`Solicitud de renovación para ${client.name} enviada al Proveedor (ID: ${result.renewal.id})`, 'success')
}

// Comprobante Digital de Entrega en Imagen / Tarjeta
const showVoucherModal = ref(false)
const selectedVoucherClient = ref(null)
const voucherCardRef = ref(null)

const openVoucherModal = (client) => {
  selectedVoucherClient.value = client
  showVoucherModal.value = true
}

const downloadVoucherImage = async () => {
  if (!voucherCardRef.value) return
  toast.add('Generando comprobante digital en alta definición...', 'info')
  try {
    const dataUrl = await toPng(voucherCardRef.value, {
      cacheBust: true,
      pixelRatio: 2.5,
      backgroundColor: '#0b1120'
    })
    const link = document.createElement('a')
    link.download = `comprobante-streampro-${selectedVoucherClient.value?.clientNumber || 'entrega'}.png`
    link.href = dataUrl
    link.click()
    toast.add('¡Comprobante digital descargado con éxito!', 'success')
  } catch (err) {
    console.error('Voucher PNG error:', err)
    toast.add('Error al generar la imagen del comprobante', 'error')
  }
}

// Copiar enlace seguro de Bóveda para el cliente sin exponer credenciales maestras ni WhatsApp
const copyVaultAccessForClient = () => {
  if (!selectedVoucherClient.value) return
  const c = selectedVoucherClient.value
  const origin = getBaseOrigin()
  const msg = `🧾 *STREAMEPRO - CERTIFICADO OFICIAL DE SUSCRIPCIÓN*\n━━━━━━━━━━━━━━━━━━━━\n👤 Cliente: *${c.name}*\n🏷️ N° Cliente: *${c.clientNumber || c.id}*\n🍿 Servicio: *${c.platform}* (${c.planName || c.devices + ' pantallas'})\n📅 Vencimiento: *${c.expiry}*\n\n🔐 *Acceso a tus credenciales y perfiles asignados:*\nPuedes consultar tus accesos de forma 100% segura en tu Bóveda Privada:\n👉 ${origin}/boveda\n(Ingresa con tu N° de Cliente: *${c.clientNumber || c.id}*)\n━━━━━━━━━━━━━━━━━━━━\n🛡️ Garantía oficial y soporte prioritario activo.\n¡Que disfrutes tu servicio!`
  
  navigator.clipboard.writeText(msg).then(() => {
    toast.add('¡Texto del comprobante y link de Bóveda copiado para tu cliente!', 'success')
  }).catch(() => {
    toast.add('Error al copiar comprobante', 'error')
  })
}

// Simulador y Calculadora de Ganancias Mayoristas
const showCalcModal = ref(false)
const calcPlatform = ref('Netflix')
const calcUnits = ref(10)
const calcCustomPrice = ref(null)

const availablePlansForCalc = computed(() => {
  const cat = adminStore.pricingCatalog[calcPlatform.value]
  return cat ? Object.entries(cat.plans).map(([key, plan]) => ({ key, ...plan })) : []
})
const selectedCalcPlanKey = ref('1_perfil')

const selectedCalcPlan = computed(() => {
  const cat = adminStore.pricingCatalog[calcPlatform.value]
  return cat?.plans[selectedCalcPlanKey.value] || null
})

const calcTotalCost = computed(() => {
  const pricing = getPlanPricingForReseller(calcPlatform.value, selectedCalcPlanKey.value, selectedCalcPlan.value)
  const unitCost = pricing ? pricing.allyCost : (selectedCalcPlan.value?.providerCost || 0)
  return unitCost * calcUnits.value
})

const calcTotalClientIncome = computed(() => {
  const unitPrice = calcCustomPrice.value !== null && calcCustomPrice.value > 0 ? Number(calcCustomPrice.value) : (selectedCalcPlan.value?.clientPrice || 0)
  return unitPrice * calcUnits.value
})

const calcTotalProfit = computed(() => {
  return calcTotalClientIncome.value - calcTotalCost.value
})

const calcProfitMargin = computed(() => {
  if (calcTotalClientIncome.value === 0) return 0
  return Math.round((calcTotalProfit.value / calcTotalClientIncome.value) * 100)
})

// Autenticación de Revendedores (Usuario, Contraseña y Biometría)
const loginForm = ref({
  username: '',
  password: ''
})
const loginError = ref('')
const isLoggingIn = ref(false)
const rememberSession = ref(true)
const biometricsAvailable = ref(false)
const hasEnrolledBiometrics = ref(false)
const isBiometricLoading = ref(false)

onMounted(async () => {
  // Sincronización fresca con localStorage para garantizar veracidad
  const freshResellers = loadDb(DB_KEYS.RESELLERS, null)
  if (Array.isArray(freshResellers) && freshResellers.length > 0) {
    adminStore.resellers = freshResellers
  }
  const freshAdminAuth = loadDb(DB_KEYS.ADMIN_AUTH, null)
  if (freshAdminAuth) {
    adminStore.adminAuth = freshAdminAuth
  }

  // Sincronizar en segundo plano con Firebase para tener los revendedores más recientes
  adminStore.syncFromCloud().catch(() => {})

  biometricsAvailable.value = await isBiometricsAvailable()
  hasEnrolledBiometrics.value = hasBiometricEnrolled('reseller')

  // Auto-restaurar sesión recordada (HMAC-SHA256 verificada)
  if (!resellerStore.isAuthenticated) {
    const saved = await getRememberedSession('reseller')
    if (saved?.id) {
      const found = adminStore.resellers.find(r => r.id === saved.id || r.username?.toLowerCase() === saved.username?.toLowerCase())
      if (found && found.isActive !== false) {
        resellerStore.isAuthenticated = true
        resellerStore.activeResellerId = found.id
        resellerStore.sessionUser = { ...found }
        resellerStore.wallet = found.balance || 0
        toast.add(`¡Bienvenido de nuevo, ${found.name}! Sesión recordada.`, 'success')
      }
    }
  }
})

const handleLogin = async () => {
  loginError.value = ''
  if (!loginForm.value.username || !loginForm.value.password) {
    loginError.value = 'Ingresa tu usuario y contraseña de distribuidor'
    toast.add(loginError.value, 'error')
    return
  }
  isLoggingIn.value = true
  try {
    const res = await resellerStore.login(loginForm.value.username, loginForm.value.password)
    if (res.success) {
      if (rememberSession.value) {
        await saveRememberedSession('reseller', res.reseller)
      } else {
        clearRememberedSession('reseller')
      }
      toast.add(`¡Bienvenido! Sesión iniciada como ${res.reseller.name}`, 'success')
    } else {
      loginError.value = res.error || 'Credenciales inválidas'
      toast.add(loginError.value, 'error')
    }
  } catch (e) {
    loginError.value = 'Error al verificar credenciales con el servidor'
    toast.add(loginError.value, 'error')
  } finally {
    isLoggingIn.value = false
  }
}

// Inicio Rápido con Biometría (Huella / Rostro / Windows Hello / Face ID)
const handleBiometricLogin = async () => {
  loginError.value = ''
  isBiometricLoading.value = true
  try {
    const bioRes = await authenticateWithBiometrics('reseller')
    if (bioRes.success && bioRes.bioData) {
      const found = adminStore.resellers.find(r => 
        r.id === bioRes.bioData.userId || 
        r.username?.toLowerCase() === bioRes.bioData.username?.toLowerCase()
      )
      if (found && found.isActive !== false) {
        resellerStore.isAuthenticated = true
        resellerStore.activeResellerId = found.id
        resellerStore.sessionUser = { ...found }
        resellerStore.wallet = found.balance || 0
        if (rememberSession.value) {
          await saveRememberedSession('reseller', found)
        }
        toast.add(`🔓 ¡Acceso biométrico verificado! Bienvenido, ${found.name}`, 'success')
        return
      }
    }
    loginError.value = bioRes.error || 'No se pudo verificar la autenticación biométrica'
    toast.add(loginError.value, 'error')
  } catch (err) {
    loginError.value = 'Error al activar lector biométrico'
    toast.add(loginError.value, 'error')
  } finally {
    isBiometricLoading.value = false
  }
}

// Configurar Biometría desde el panel del revendedor
const handleEnrollBiometrics = async () => {
  const user = resellerStore.sessionUser
  if (!user) return
  const res = await registerBiometricCredential('reseller', user)
  if (res.success) {
    hasEnrolledBiometrics.value = true
    toast.add('✅ ¡Biometría (Huella / Rostro) configurada para inicio rápido en este equipo!', 'success')
  } else {
    toast.add(res.error || 'No se pudo vincular la biometría', 'error')
  }
}

const handleRemoveBiometrics = () => {
  removeBiometricEnrollment('reseller')
  hasEnrolledBiometrics.value = false
  toast.add('Biometría desvinculada de este dispositivo.', 'info')
}

const handleLogout = () => {
  clearRememberedSession('reseller')
  resellerStore.logout()
  toast.add('Sesión de distribuidor cerrada correctamente.', 'info')
}

// Link único por revendedor & Acciones de compartir (Aislamiento de Revendedor)
const currentResellerId = computed(() => {
  return resellerStore.sessionUser?.id || resellerStore.activeResellerId || 'RES-01'
})

// Pedidos web de streaming entrantes para este revendedor (Estricto: NUNCA DIRECT ni de otros)
const myIncomingStreamingOrders = computed(() => {
  const targetId = currentResellerId.value
  return adminStore.orders.filter(o => 
    o.resellerId === targetId && o.resellerId !== 'DIRECT'
  )
})

const myPendingStreamingOrders = computed(() => {
  return myIncomingStreamingOrders.value.filter(o => o.status === 'Waiting Provider')
})

const handleClearMyIncomingOrders = () => {
  if (confirm('¿Estás seguro de que deseas vaciar los pedidos web entrantes para dejar la bandeja limpia para producción real?')) {
    const res = resellerStore.clearMyIncomingStreamingOrders()
    toast.add(`✓ Bandeja de pedidos web vaciada (${res.count || 0} pedidos eliminados). Lista para producción real.`, 'success')
  }
}

// Dominio oficial de producción para enlaces de revendedor
const getBaseOrigin = () => {
  if (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    return window.location.origin
  }
  return 'https://streamepro.me'
}

const uniqueAffiliateLink = computed(() => {
  const origin = getBaseOrigin()
  return `${origin}/?ref=${currentResellerId.value}`
})

const shortAffiliateLink = computed(() => {
  return `https://spro.li/r/${currentResellerId.value}`
})

const copyShortAffiliateLink = () => {
  navigator.clipboard.writeText(shortAffiliateLink.value).then(() => {
    toast.add(`¡Enlace corto ${shortAffiliateLink.value} copiado con éxito!`, 'success')
  }).catch(() => {
    toast.add('Error al copiar link corto', 'error')
  })
}

const copyAffiliateLink = () => {
  navigator.clipboard.writeText(uniqueAffiliateLink.value).then(() => {
    toast.add(`¡Link único de tu tienda copiado! (${uniqueAffiliateLink.value})`, 'success')
  }).catch(() => {
    toast.add('Error al copiar link', 'error')
  })
}

const showQrModal = ref(false)

const shareStoreToWhatsApp = () => {
  const currentRes = adminStore.resellers.find(r => r.id === currentResellerId.value)
  const name = currentRes?.name || 'Distribuidor Oficial'
  const text = `👋 ¡Hola! Te comparto nuestra tienda oficial de streaming de *${name}* 🎬🍿\n\n✅ Netflix, Max, Disney+, Spotify e IPTV al mejor precio garantizado\n✅ Cuentas 100% oficiales y entrega garantizada en 60/90 min con PIN propio (carga tu comprobante para agilizar)\n\n🛒 *Haz tu pedido directamente acá:*\n👉 ${uniqueAffiliateLink.value}\n\n¡Cualquier duda avísame para coordinar tu entrega!`
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank')
}

const qrCodeUrl = computed(() => {
  return `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(uniqueAffiliateLink.value)}`
})

// Alertas del Proveedor: Borrar o cerrar notificación
const dismissAlert = (alertId) => {
  resellerStore.dismissAlert(alertId)
  toast.add('Notificación cerrada y eliminada.', 'success')
}

const clearAllResellerAlerts = () => {
  resellerStore.clearAllAlerts()
  toast.add('Todas las notificaciones han sido eliminadas.', 'success')
}

// Marketing Flyer Generator (Todas las plataformas del catálogo)
const MARKETING_STREAMING_PLATFORMS = ['Netflix', 'Netflix Perfil Extra', 'Max', 'Spotify', 'Disney+', 'IPTV', 'Prime Video', 'YouTube Premium', 'Canva Pro']
const platformStyles = {
  Netflix: { bg: 'bg-red-600', text: 'text-white', price: 'text-yellow-300' },
  'Netflix Perfil Extra': { bg: 'bg-rose-600', text: 'text-white', price: 'text-yellow-300' },
  Max: { bg: 'bg-blue-600', text: 'text-white', price: 'text-white' },
  Spotify: { bg: 'bg-emerald-600', text: 'text-black', price: 'text-black' },
  'Disney+': { bg: 'bg-sky-600', text: 'text-white', price: 'text-white' },
  IPTV: { bg: 'bg-purple-600', text: 'text-white', price: 'text-green-300' },
  'Prime Video': { bg: 'bg-cyan-700', text: 'text-white', price: 'text-amber-300' },
  'YouTube Premium': { bg: 'bg-rose-700', text: 'text-white', price: 'text-yellow-300' },
  'Canva Pro': { bg: 'bg-violet-600', text: 'text-white', price: 'text-cyan-200' }
}

const getCatalogStreamingPrice = (platform, screens = 1) => {
  const plansObj = adminStore.pricingCatalog?.[platform]?.plans || {}
  const entries = Object.values(plansObj)
  if (!entries.length) return 7500
  const exact = entries.find(p => Number(p.units || 1) === Number(screens))
  return Number((exact || entries[0])?.clientPrice || 7500)
}

// GESTIÓN Y ARMADO DE PAQUETES (REVENDEDOR)
const resellerPackageForm = ref({
  title: '',
  description: '',
  badge: '🔥 25% OFF',
  selectedServices: [
    { platform: 'Netflix', planKey: '1_perfil', units: 1 },
    { platform: 'Prime Video', planKey: '1_perfil', units: 1 }
  ],
  discountPercent: 25,
  promoPrice: 0
})

const addServiceToResellerPackage = () => {
  resellerPackageForm.value.selectedServices.push({
    platform: 'Disney+',
    planKey: '1_perfil',
    units: 1
  })
}

const removeServiceFromResellerPackage = (index) => {
  if (resellerPackageForm.value.selectedServices.length > 1) {
    resellerPackageForm.value.selectedServices.splice(index, 1)
  }
}

// Precios de unidad en tienda streaming por nombre de plataforma para el PRECIO REAL
// y costo mayorista de referencia tomado de la lista subida ($4.300 Netflix, etc.)
const COMBO_STREAMING_REFERENCE = {
  'Netflix': { cost: 4300, regular: 8500 },
  'Netflix Perfil Extra': { cost: 8000, regular: 10000 },
  'Prime Video': { cost: 1500, regular: 4200 },
  'Spotify': { cost: 1500, regular: 3800 },
  'Disney+': { cost: 2000, regular: 7200 },
  'Max': { cost: 2000, regular: 6000 },
  'IPTV': { cost: 3500, regular: 7000 },
  'YouTube': { cost: 1500, regular: 4400 },
  'YouTube Premium': { cost: 1500, regular: 4400 },
  'ChatGPT Plus': { cost: 3000, regular: 6500 },
  'Canva Pro': { cost: 1200, regular: 4500 },
  'CapCut Pro': { cost: 1200, regular: 3500 },
  'Paramount+': { cost: 1500, regular: 3800 },
  'Crunchyroll': { cost: 1500, regular: 3800 },
  'ViX': { cost: 1500, regular: 3800 },
  'Viki Rakuten': { cost: 1500, regular: 3800 },
  'DramaBox': { cost: 1500, regular: 3800 },
  'FreeReels': { cost: 1500, regular: 3800 },
  'NetShort': { cost: 1500, regular: 3800 },
  'ReelShort': { cost: 1500, regular: 3800 },
  'Pornhub': { cost: 1500, regular: 4000 },
  'Claro': { cost: 2000, regular: 4800 },
  'Personal': { cost: 2500, regular: 5400 }
}

const setResellerDiscountPreset = (pct) => {
  resellerPackageForm.value.discountPercent = pct
  const orig = resellerPackageCalc.value.regular
  if (orig > 0) {
    resellerPackageForm.value.promoPrice = Math.round((orig * (1 - pct / 100)) / 50) * 50
    resellerPackageForm.value.badge = pct === 45 ? '🔥 45% OFF ESPECIAL' : `🔥 ${pct}% OFF`
  }
}

const resellerPackageCalc = computed(() => {
  let cost = 0
  let regular = 0

  resellerPackageForm.value.selectedServices.forEach(s => {
    const platData = adminStore.pricingCatalog[s.platform]
    const plan = platData?.plans?.[s.planKey]
    if (plan) {
      cost += plan.providerCost || 1500
      regular += plan.clientPrice || 4000
    } else {
      const ref = COMBO_STREAMING_REFERENCE[s.platform]
      if (ref) {
        cost += ref.cost
        regular += ref.regular
      } else {
        cost += 1500
        regular += 4000
      }
    }
  })

  // Descuento configurable (15% al 35% o Especial 45%)
  const discount = Number(resellerPackageForm.value.discountPercent || 25)
  const suggestedPromo = regular > 0 ? Math.round((regular * (1 - discount / 100)) / 50) * 50 : 0
  const promo = Number(resellerPackageForm.value.promoPrice) || suggestedPromo
  const profit = promo > cost ? promo - cost : 0
  const calculatedDiscount = regular > 0 ? Math.max(0, Math.round(((regular - promo) / regular) * 100)) : 0

  return { cost, regular, promo, profit, discount: calculatedDiscount }
})

// Auto sugerir precio promo cuando cambia la lista de servicios seleccionados
watch(() => resellerPackageForm.value.selectedServices, () => {
  if (resellerPackageCalc.value.regular > 0) {
    const pct = Number(resellerPackageForm.value.discountPercent ?? 25)
    resellerPackageForm.value.promoPrice = Math.round((resellerPackageCalc.value.regular * (1 - pct / 100)) / 50) * 50
  }
}, { deep: true, immediate: true })

const submitCreateResellerPackage = () => {
  if (!resellerPackageForm.value.title.trim()) {
    toast.add('Ingresa un título para tu combo', 'error')
    return
  }

  const formatted = resellerPackageForm.value.selectedServices.map(s => {
    const platData = adminStore.pricingCatalog[s.platform]
    const plan = platData?.plans?.[s.planKey]
    const ref = COMBO_STREAMING_REFERENCE[s.platform]
    return {
      platform: s.platform,
      planKey: s.planKey,
      planLabel: plan?.label || s.planKey,
      units: plan?.units || 1,
      regularPrice: plan?.clientPrice || (ref ? ref.regular : 4000),
      cost: plan?.providerCost || (ref ? ref.cost : 1500)
    }
  })

  const res = resellerStore.createResellerPackage({
    title: resellerPackageForm.value.title.trim(),
    description: resellerPackageForm.value.description.trim() || 'Combo promocional armado por tu distribuidor oficial.',
    badge: resellerPackageForm.value.badge.trim() || `🔥 ${resellerPackageCalc.value.discount}% OFF`,
    services: formatted,
    originalPrice: resellerPackageCalc.value.regular,
    resellerCost: resellerPackageCalc.value.cost,
    providerCost: Math.round(resellerPackageCalc.value.cost * 0.75),
    platformProfit: Math.round(resellerPackageCalc.value.cost * 0.25),
    resellerProfit: resellerPackageCalc.value.profit,
    promoPrice: Number(resellerPackageForm.value.promoPrice) || resellerPackageCalc.value.promo,
    discountPercent: resellerPackageCalc.value.discount
  })

  if (res.success) {
    toast.add(`¡Combo "${res.package.title}" creado con éxito! Puedes generar su flyer y copy en Marketing.`, 'success')
    resellerPackageForm.value = {
      title: '',
      description: '',
      badge: '🔥 25% OFF',
      discountPercent: 25,
      selectedServices: [
        { platform: 'Netflix', planKey: '1_perfil', units: 1 },
        { platform: 'Prime Video', planKey: '1_perfil', units: 1 }
      ],
      promoPrice: 0
    }
  }
}

// Cargar paquete directamente a la Suite de Marketing
const loadPackageToMarketing = (pkg) => {
  marketingMode.value = 'package'
  selectedMarketingPackageId.value = pkg.id
  syncMarketingFromPackage(pkg)
  tab.value = 'marketing'
  toast.add(`Flyer y copy generados automáticamente para "${pkg.title}".`, 'success')
}

// MARKETING FLYERS & COPY GENERATOR
const marketingMode = ref('package') // 'single' | 'package'
const selectedMarketingPackageId = ref('PKG-101')
const comboFlyerRef = ref(null)

// Datos dinámicos del combo en marketing
const comboMarketingData = ref({
  title: 'Combo Cine Total 4K (Netflix + Disney+ + Max)',
  badge: '🔥 25% OFF',
  services: [
    { platform: 'Netflix', planLabel: '1 Pantalla 4K' },
    { platform: 'Disney+', planLabel: '1 Pantalla' },
    { platform: 'Max', planLabel: '1 Pantalla' }
  ],
  promoPrice: 16500,
  originalPrice: 21500
})

const syncMarketingFromPackage = (pkg) => {
  if (!pkg) return
  comboMarketingData.value = {
    title: pkg.title,
    badge: pkg.badge || '🔥 OFERTA COMBO',
    services: pkg.services.map(s => ({ platform: s.platform, planLabel: s.planLabel })),
    promoPrice: pkg.promoPrice,
    originalPrice: pkg.originalPrice
  }
}

watch(selectedMarketingPackageId, (newId) => {
  const found = adminStore.packages.find(p => p.id === newId)
  if (found) {
    syncMarketingFromPackage(found)
  }
}, { immediate: true })

const togglePlatformInComboMarketing = (plat) => {
  const idx = comboMarketingData.value.services.findIndex(s => s.platform === plat)
  if (idx !== -1) {
    if (comboMarketingData.value.services.length > 1) {
      comboMarketingData.value.services.splice(idx, 1)
    }
  } else {
    comboMarketingData.value.services.push({ platform: plat, planLabel: '1 Perfil / Pantalla' })
  }
  const sumRegular = comboMarketingData.value.services.reduce((acc, s) => {
    const base = getCatalogStreamingPrice(s.platform, 1)
    return acc + base
  }, 0)
  comboMarketingData.value.originalPrice = sumRegular
  comboMarketingData.value.promoPrice = Math.round(sumRegular * 0.8)
}

const selectedPlatform = ref('Netflix')
const devicesToPromo = ref(1)
const priceToShow = ref(getCatalogStreamingPrice('Netflix', 1))
const flyerRef = ref(null)

watch([selectedPlatform, devicesToPromo], ([plat, units]) => {
  priceToShow.value = getCatalogStreamingPrice(plat, units)
})

const openMarketingFullStudio = () => {
  if (marketingMode.value === 'package') {
    openFlyerForProduct({
      itemType: 'package',
      id: selectedMarketingPackageId.value,
      title: comboMarketingData.value.title,
      badge: comboMarketingData.value.badge,
      services: comboMarketingData.value.services,
      promoPrice: Number(comboMarketingData.value.promoPrice || 0),
      originalPrice: Number(comboMarketingData.value.originalPrice || 0)
    })
  } else {
    openFlyerForProduct({
      itemType: 'streaming',
      id: selectedPlatform.value,
      platform: selectedPlatform.value,
      name: `${selectedPlatform.value} Oficial`,
      title: `${selectedPlatform.value} Oficial`,
      priceNumeric: Number(priceToShow.value || 0),
      subtitle: devicesToPromo.value === 1 ? '1 Perfil con PIN Privado' : `${devicesToPromo.value} Dispositivos Simultáneos`
    })
  }
}

const openMarketingBrandPlaque = () => {
  if (marketingMode.value === 'package') {
    openResellerSharePlaque({
      itemType: 'package',
      id: selectedMarketingPackageId.value,
      title: comboMarketingData.value.title,
      badge: comboMarketingData.value.badge,
      services: comboMarketingData.value.services,
      promoPrice: Number(comboMarketingData.value.promoPrice || 0),
      originalPrice: Number(comboMarketingData.value.originalPrice || 0)
    })
  } else {
    openResellerSharePlaque({
      itemType: 'streaming',
      platform: selectedPlatform.value,
      title: `${selectedPlatform.value} Oficial`,
      priceNumeric: Number(priceToShow.value || 0),
      subtitle: `${devicesToPromo.value === 1 ? '1 Perfil Privado con PIN' : devicesToPromo.value + ' Dispositivos Simultáneos'} · Garantía 30 días`
    })
  }
}

const downloadFlyer = async () => {
  const targetRef = marketingMode.value === 'package' ? comboFlyerRef.value : flyerRef.value
  if (!targetRef) return
  toast.add('Generando flyer en alta definición...', 'success')
  try {
    const dataUrl = await toPng(targetRef, {
      cacheBust: true,
      pixelRatio: 2.5,
      backgroundColor: '#020617'
    })
    const link = document.createElement('a')
    const fileName = marketingMode.value === 'package' 
      ? `streamepro-combo-${comboMarketingData.value.title.toLowerCase().replace(/[^a-z0-9]/g, '-')}.png`
      : `streamepro-flyer-${selectedPlatform.value.toLowerCase().replace(/[^a-z0-9]/g, '-')}.png`
    link.download = fileName
    link.href = dataUrl
    link.click()
    toast.add('¡Flyer descargado en HD listo para publicar!', 'success')
  } catch (err) {
    console.error('Flyer PNG error:', err)
    toast.add('Error al generar la imagen del flyer', 'error')
  }
}

const shareFlyerOfferToWhatsApp = () => {
  if (marketingMode.value === 'package') {
    const srvText = comboMarketingData.value.services.map(s => `• ${s.platform} (${s.planLabel})`).join('\n')
    const msg = `🔥 *${comboMarketingData.value.badge} - ${comboMarketingData.value.title.toUpperCase()}* 🔥\n\n📦 *Cuentas incluidas en el combo:*\n${srvText}\n\n💰 *Precio Oferta:* $${comboMarketingData.value.promoPrice.toLocaleString()} ARS *(Antes: ~$${comboMarketingData.value.originalPrice.toLocaleString()} ARS)*\n✅ Cuentas 100% oficiales con PIN personal y garantía.\n\n🛒 *Pide el tuyo en mi tienda oficial:*\n👉 ${uniqueAffiliateLink.value}\n\n¡Escríbeme antes de agotar cupos!`
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank')
  } else {
    const msg = `🔥 *OFERTA EXCLUSIVA EN ${selectedPlatform.value.toUpperCase()}* 🔥\n\n📺 Modalidad: *${devicesToPromo.value === 1 ? '1 Perfil individual' : devicesToPromo.value + ' Dispositivos simultáneos'}*\n💰 Precio especial: *$${priceToShow.value} ARS*\n✅ Cuenta oficial con PIN privado y garantía total.\n\n🛒 *Compra directa en mi tienda:* ${uniqueAffiliateLink.value}\n\n¡Consultame para coordinar tu entrega!`
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank')
  }
}

// Generador de Copys Atractivos para Redes Sociales
const socialNetwork = ref('whatsapp') // 'whatsapp' | 'instagram' | 'tiktok' | 'facebook'
const socialPlatform = ref('Netflix')
const promoTone = ref('urgente') // 'urgente' | 'vip' | 'ahorro'
const promoScreens = ref(1)
const promoPrice = ref(getCatalogStreamingPrice('Netflix', 1))

watch([socialPlatform, promoScreens], ([plat, units]) => {
  promoPrice.value = getCatalogStreamingPrice(plat, units)
})

// Generador de Lista Viral Gaming con enlaces ?ref del Distribuidor
const resellerMarketingGamesConfig = ref({
  platform: 'ALL',
  maxPrice: 0,
  limit: 8
})

const filteredResellerMarketingGames = computed(() => {
  let list = [...(adminStore.processedGamingProducts || [])]
  const plat = resellerMarketingGamesConfig.value.platform
  if (plat !== 'ALL') {
    list = list.filter(g => g.platform && g.platform.includes(plat))
  }
  const maxP = Number(resellerMarketingGamesConfig.value.maxPrice || 0)
  if (maxP > 0) {
    list = list.filter(g => Number(g.effectivePrimaryPrice || 0) > 0 && Number(g.effectivePrimaryPrice) <= maxP)
  }
  return list.slice(0, Number(resellerMarketingGamesConfig.value.limit || 8))
})

const resellerViralGamingListText = computed(() => {
  const origin = getBaseOrigin()
  const refCode = currentResellerId.value
  const storeTitle = (resellerStore.sessionUser?.storeName || resellerStore.sessionUser?.name || 'STREAMEPRO').toUpperCase()
  const platTitle = resellerMarketingGamesConfig.value.platform === 'ALL' ? 'PS4 / PS5' : resellerMarketingGamesConfig.value.platform
  const picked = filteredResellerMarketingGames.value
  const header = `🔥 *OFERTAS GAMER ${platTitle} — ${storeTitle}* 🎮\nEntrega garantizada 60/90 min · Cuentas Digitales Oficiales.\n\n`
  const rows = picked.map((g, idx) => {
    const secStr = gameSupportsSecondary(g)
      ? ` | Sec ${Number(g.effectiveSecondaryPrice).toLocaleString()}`
      : ''
    return `${idx + 1}. *${g.title}* (${g.platform || platTitle})\n   💰 Pri ${Number(g.effectivePrimaryPrice || 0).toLocaleString()}${secStr}\n   👉 ${origin}/juego/${encodeURIComponent(g.id)}/${encodeURIComponent(refCode)}`
  }).join('\n')
  return header + (rows || 'No hay juegos en este rango.') + `\n\n🛒 Catálogo completo: ${origin}/juegos?ref=${encodeURIComponent(refCode)}`
})

const copyResellerViralGamingList = async () => {
  try {
    await navigator.clipboard.writeText(resellerViralGamingListText.value)
    toast.add('📋 ¡Lista viral de juegos con tus links copiada!', 'success')
  } catch {
    toast.add('No se pudo copiar al portapapeles', 'error')
  }
}

const shareResellerViralGamingWhatsApp = () => {
  window.open(`https://wa.me/?text=${encodeURIComponent(resellerViralGamingListText.value)}`, '_blank')
}

const resellerGiveawayChannel = ref('whatsapp')
const activeResellerGiveaways = computed(() => adminStore.activeGiveaways || [])
const getResellerGiveawayUrl = (g) => {
  const origin = getBaseOrigin()
  const refCode = currentResellerId.value
  return `${origin}/sorteos?sorteo=${encodeURIComponent(g.id)}&ref=${encodeURIComponent(refCode)}`
}
const getResellerGiveawayCopy = (g) => {
  return generateMarketingCopy({
    channel: resellerGiveawayChannel.value,
    headline: `🎉 SORTEO OFICIAL: ${g.title}`,
    subline: `Premio: ${g.prizeTitle}${g.prizeValue ? ` (Valor $${Number(g.prizeValue).toLocaleString()} ARS)` : ''} · Participación gratuita verificada y chances extra comprando en mi tienda.`,
    giveawayTitle: g.title,
    url: getResellerGiveawayUrl(g)
  })
}
const copyResellerGiveawayPost = async (g) => {
  try {
    await navigator.clipboard.writeText(getResellerGiveawayCopy(g))
    toast.add(`📋 ¡Publicación del sorteo "${g.title}" copiada para ${resellerGiveawayChannel.value}!`, 'success')
  } catch {
    toast.add('No se pudo copiar al portapapeles', 'error')
  }
}
const shareResellerGiveawayWhatsApp = (g) => {
  window.open(`https://wa.me/?text=${encodeURIComponent(getResellerGiveawayCopy(g))}`, '_blank')
}

const openResellerTopGamesPlaque = () => {
  const topGames = filteredResellerMarketingGames.value.slice(0, 4)
  if (topGames.length === 0) {
    toast.add('No hay juegos disponibles en el filtro actual.', 'info')
    return
  }
  const platTitle = resellerMarketingGamesConfig.value.platform === 'ALL' ? 'PS4 / PS5' : resellerMarketingGamesConfig.value.platform
  sharePlaquePayload.value = {
    mode: topGames.length === 1 ? 'single' : 'multi',
    productType: 'gaming',
    id: topGames.length === 1 ? topGames[0].id : '',
    licenseType: topGames.length === 1 ? 'primary' : undefined,
    title: topGames.length === 1 ? topGames[0].title : `Top Ofertas Gamer ${platTitle}`,
    subtitle: topGames.length === 1
      ? `${topGames[0].platform || 'PS4/PS5'} · Entrega 60/90 min`
      : `${topGames.length} títulos digitales · Compra directa garantizada`,
    priceNumeric: topGames.length === 1 ? Number(topGames[0].effectivePrimaryPrice || 0) : 0,
    image: topGames[0].image || '',
    tag: platTitle,
    items: topGames.map(g => ({
      id: g.id,
      itemType: 'gaming',
      title: g.title,
      subtitle: `${g.platform || platTitle} · Primaria`,
      priceNumeric: Number(g.effectivePrimaryPrice || g.effectiveSecondaryPrice || 0),
      image: g.image || '',
      tag: g.platform || 'GAMING'
    }))
  }
  showSharePlaqueModal.value = true
}

const generatedSocialCopy = computed(() => {
  const link = uniqueAffiliateLink.value

  if (marketingMode.value === 'package') {
    const title = comboMarketingData.value.title
    const badge = comboMarketingData.value.badge
    const promo = comboMarketingData.value.promoPrice.toLocaleString()
    const regular = comboMarketingData.value.originalPrice.toLocaleString()
    const platformsList = comboMarketingData.value.services.map(s => {
      const icon = s.platform === 'Netflix' ? '🍿' : s.platform === 'Spotify' ? '🎧' : s.platform === 'Disney+' ? '✨' : s.platform === 'IPTV' ? '📺' : s.platform === 'Prime Video' ? '📦' : s.platform === 'YouTube Premium' ? '▶️' : s.platform === 'Canva Pro' ? '🎨' : '🎬'
      return `${icon} ${s.platform} (${s.planLabel})`
    }).join('\n')
    const platNames = comboMarketingData.value.services.map(s => s.platform).join(', ')

    if (socialNetwork.value === 'whatsapp') {
      if (promoTone.value === 'urgente') {
        return `⚡ *¡OFERTA RELÁMPAGO: COMBO STREAMING EN OFERTA!* ⚡\n\n🎁 *${title.toUpperCase()}*\n🏷️ *${badge}*\n\n🍿 *Cuentas Oficiales Incluidas:*\n${platformsList}\n\n🔥 *Solo por tiempo limitado:* *$${promo} ARS*\n(Precio regular individual: ~$${regular} ARS)\n\n✅ Perfil privado con PIN exclusivo por servicio\n✅ Entrega en 10 min a 1 hora con comprobante\n✅ 0 caídas - Cuentas 100% oficiales con garantía\n\n📲 *Pedí tu combo directo en mi tienda:*\n👉 ${link}\n\n¡Escríbeme antes de que se agoten los cupos disponibles! 🚀`
      } else if (promoTone.value === 'vip') {
        return `👑 *DISFRUTA DEL MÁXIMO ENTRETENIMIENTO EN ALTA DEFINICIÓN* 👑\n\n¿Cansado de contratar plataformas por separado? Pásate a nuestro *${title}*.\n\n✨ *Todo en un solo paquete:* \n${platformsList}\n\n💎 *Tarifa Especial Todo Incluido:* $${promo} ARS al mes\n(Ahorras frente a contratar por separado: ~$${regular} ARS)\n\n🛡️ PIN personal, perfiles privados y soporte VIP 24/7.\n🛒 *Catálogo online y pedidos directos:* ${link}\n\n¡Escríbeme para coordinar tu entrega!`
      } else {
        return `💰 *¡DEJA DE PAGAR DE MÁS EN STREAMING!* 💰\n\nAhorra a lo grande combinando tus plataformas favoritas con el combo *${title}*.\n\n🎉 *Incluye en un solo combo:*\n${platformsList}\n\n🏷️ *Precio Promocional:* solo *$${promo} ARS* al mes (Antes: ~$${regular} ARS).\n\n🔒 PIN personal | ⏱️ Entrega: 10 min a 1 hora | 🛡️ Garantía total por 30 días renovables.\n\nComprá directo acá:\n👉 ${link}\n\n¡Consultame antes de que termine la promoción!`
      }
    } else if (socialNetwork.value === 'instagram') {
      return `🔥 ¡Tu entretenimiento resuelto en un solo combo! 🔥\n\n¿Querés tener ${platNames} sin gastar de más? 🍿📺🎧\n\nConocé nuestro *${title}*:\n${platformsList}\n\n✔️ Perfiles privados con PIN exclusivo\n✔️ Calidad 4K Ultra HD y audio premium\n✔️ Entrega en 10 min a 1 hora con comprobante\n✔️ Soporte y garantía 24/7\n\n💳 Precio promo exclusivo: $${promo} ARS (Antes: ~$${regular} ARS)\n\n🔗 Link en bio para pedir el tuyo directo:\n${link}\n\n#streaming #series #peliculas #combos #ofertas #netflix #spotify #disneyplus #iptv`
    } else if (socialNetwork.value === 'tiktok') {
      return `POV: Encontraste el mejor combo de ${platNames} oficial a precio mayorista 😱🍿✨\n\n${title} a solo $${promo} ARS al mes 🚀\n\nComprobá stock y pedilo directo en el link de mi perfil: ${link} 💎\n\n#trucostreaming #cineencasa #combos #ahorro #series #peliculas`
    } else {
      // Facebook
      return `🎬 COMBO DE STREAMING OFICIAL - ${title.toUpperCase()} 🎬\n\n¡Ahorra contratando tus servicios combinados en un solo paquete con garantía oficial!\n\n📦 Incluye:\n${platformsList}\n\n💲 PRECIO PROMO: $${promo} ARS (Precio regular: ~$${regular} ARS).\n🛡️ Garantía durante los 30 días con renovación garantizada.\n\n🌐 Tienda Online Oficial: ${link}\n📩 Envíame un mensaje al privado con tu comprobante para entregarte tus accesos!`
    }
  }

  // Modo Individual
  const pName = socialPlatform.value
  const price = promoPrice.value
  const screens = promoScreens.value === 1 ? '1 Pantalla Individual Ultra HD' : `${promoScreens.value} Pantallas Simultáneas Ultra HD`

  if (socialNetwork.value === 'whatsapp') {
    if (promoTone.value === 'urgente') {
      return `⚡ *¡OFERTA RELÁMPAGO STREAMING!* ⚡\n\n🍿 *${pName.toUpperCase()}* (${screens})\n🔥 Solo por hoy: *$${price} ARS*\n\n✅ Perfil privado con PIN exclusivo\n✅ Entrega en 10 min a 1 hora y garantía total\n✅ 0 caídas - Cuentas 100% oficiales\n\n📲 *Pide la tuya directo en mi tienda:*\n👉 ${link}\n\n¡Escríbeme antes de que se agoten los slots! 🚀`
    } else if (promoTone.value === 'vip') {
      return `👑 *DISFRUTA DEL MEJOR STREAMING EN ALTA DEFINICIÓN* 👑\n\n¿Cansado de cuentas que se caen? Pasa al servicio VIP de *${pName}*.\n\n✨ Calidad 4K Ultra HD HDR\n✨ ${screens} con tu propio PIN\n✨ Garantía activa durante todo el mes\n\n💎 *Precio Especial:* $${price} ARS\n🛒 *Accede a mi catálogo online:* ${link}\n\n¡Escríbeme y envíame tu comprobante para agilizar tu entrega!`
    } else {
      return `💰 *¡DEJA DE PAGAR DE MÁS EN TUS SERIES FAVORITAS!* 💰\n\nAhorra hasta un 70% contratando *${pName}* (${screens}).\n🏷️ *Precio accesible:* solo *$${price} ARS* al mes.\n\n🔒 PIN personal | ⏱️ Entrega: 10 min a 1 hora | 🛡️ Soporte postventa\n\nComprá directo acá:\n👉 ${link}\n\n¡Consultame por combos familiares!`
    }
  } else if (socialNetwork.value === 'instagram') {
    return `🔥 ¡Tu finde de series asegurado con ${pName.toUpperCase()}! 🔥\n\n¿Querés maratonear en 4K sin pagar fortunas? 🍿📺\n\nAccedé a tu cuenta oficial con:\n✔️ ${screens}\n✔️ PIN personalizado y perfil privado\n✔️ Entrega en 10 min a 1 hora con comprobante\n✔️ Garantía y soporte 24/7\n\n💳 Precio exclusivo: $${price} ARS\n\n🔗 Link en bio o compralo en mi tienda:\n${link}\n\n#streaming #series #peliculas #${pName.toLowerCase()} #maraton #ofertas`
  } else if (socialNetwork.value === 'tiktok') {
    return `POV: Encontraste las cuentas de ${pName} más baratas y que nunca se caen 😱🍿\n\n${screens} con PIN propio a solo $${price} ARS 🚀\n\nComprobá stock en el link de mi perfil: ${link} ✨\n\n#trucostreaming #cineencasa #${pName.toLowerCase()} #ahorro #series`
  } else {
    // Facebook
    return `🎬 SERVICIO DE STREAMING OFICIAL - ${pName.toUpperCase()} 🎬\n\nDisponible entrega en 10 min a 1 hora para ${screens}.\nIncluye PIN exclusivo de seguridad y soporte durante todo el período contratado.\n\n💲 PRECIO PROMO: $${price} ARS\n🛡️ Garantía por 30 días renovables.\n\n🌐 Tienda Online Oficial: ${link}\n📩 Envíame un mensaje al privado con tu comprobante para agilizar tu entrega!`
  }
})

const copyGeneratedSocialCopy = () => {
  navigator.clipboard.writeText(generatedSocialCopy.value).then(() => {
    toast.add('¡Texto atractivo copiado! Listo para publicar en tus redes.', 'success')
  }).catch(() => {
    toast.add('Error al copiar texto', 'error')
  })
}

const shareSocialPromoToWhatsApp = () => {
  const url = `https://wa.me/?text=${encodeURIComponent(generatedSocialCopy.value)}`
  window.open(url, '_blank')
}

// Catálogo Físico con desglose exclusivo de ganancias (1% tienda vs 3% link compartido)
const physicalSearchQuery = ref('')
const physicalCatFilter = ref('All')

const filteredPhysicalProductsForReseller = computed(() => {
  return adminStore.physicalProducts.filter(p => {
    const matchesCat = physicalCatFilter.value === 'All' || 
      (p.categoryIds && p.categoryIds.includes(physicalCatFilter.value))
    const q = physicalSearchQuery.value.toLowerCase().trim()
    const matchesQuery = !q || p.name.toLowerCase().includes(q)
    return matchesCat && matchesQuery
  })
})

const getProductReferralUrl = (product, clean = false) => {
  if (!product) return ''
  const origin = getBaseOrigin()
  const ref = encodeURIComponent(currentResellerId.value)
  const pid = encodeURIComponent(product.id)
  if (clean) {
    return `${origin}/producto/${pid}`
  }
  return `${origin}/producto/${pid}/${ref}`
}

const copyResellerProduct3PercentLink = (product) => {
  const link = getProductReferralUrl(product)
  navigator.clipboard.writeText(link).then(() => {
    toast.add(`¡Link 3% copiado! Ganas 3% ($${Math.round(product.priceNumeric * 0.03).toLocaleString()} ARS) por venta referida`, 'success')
  }).catch(() => {
    toast.add('Error al copiar link', 'error')
  })
}

const shareResellerProductWhatsApp = (product) => {
  const link = getProductReferralUrl(product)
  const msg = `🔥 *OFERTA ESPECIAL:* *${product.name}*\n💰 Precio Oficial: *${product.price}*\n🚚 ¡Envíos directos a todo el país!\n\n👉 *Haz tu pedido online aquí:* ${link}`
  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank')
}

// Modal de Previsualización de Producto Físico y sus URLs
const previewingPhysicalProduct = ref(null)
const showPhysicalUrlModal = ref(false)

const openProductUrlPreviewModal = (product) => {
  previewingPhysicalProduct.value = product
  showPhysicalUrlModal.value = true
}

const openProductInNewTab = (product) => {
  const link = getProductReferralUrl(product)
  window.open(link, '_blank')
}

// ==========================================
// CATÁLOGO DE VIDEOJUEGOS PARA REVENDEDORES
// ==========================================
const resellerGamingSearch = ref('')
const resellerGamingPlatformFilter = ref('ALL') // 'ALL' | 'PS5' | 'PS4' | 'PS3'
const resellerGamingPage = ref(1)
const resellerGamingItemsPerPage = ref(18)

const filteredResellerGames = computed(() => {
  const list = adminStore.processedGamingProducts || []
  const q = resellerGamingSearch.value.toLowerCase().trim()
  const plat = resellerGamingPlatformFilter.value

  return list.filter(g => {
    let matchesPlat = true
    if (plat !== 'ALL') matchesPlat = Boolean(g.platform && g.platform.includes(plat))

    const matchesQ = !q || 
      g.title?.toLowerCase().includes(q) || 
      (g.platform && g.platform.toLowerCase().includes(q)) || 
      (g.category && g.category.toLowerCase().includes(q))
    return matchesPlat && matchesQ
  })
})

const totalResellerGamingPages = computed(() => {
  return Math.max(1, Math.ceil(filteredResellerGames.value.length / resellerGamingItemsPerPage.value))
})

const paginatedResellerGames = computed(() => {
  const start = (resellerGamingPage.value - 1) * resellerGamingItemsPerPage.value
  return filteredResellerGames.value.slice(start, start + resellerGamingItemsPerPage.value)
})

watch([resellerGamingSearch, resellerGamingPlatformFilter], () => {
  resellerGamingPage.value = 1
})

const getResellerGameProfit = (price, game = null, isPrimary = true) => {
  if (game) {
    if (isPrimary && typeof game.resellerPrimaryProfit === 'number') return game.resellerPrimaryProfit
    if (!isPrimary && typeof game.resellerSecondaryProfit === 'number') return game.resellerSecondaryProfit
  }
  const pct = Number(adminStore.gamingResellerCommissionPercent ?? 10) / 100
  const minProfit = Number(adminStore.gamingMinResellerProfit ?? 1000)
  return Math.max(minProfit, Math.round(Number(price || 0) * pct))
}

const gameSupportsSecondary = (game) => {
  if (!game || !game.effectiveSecondaryPrice || Number(game.effectiveSecondaryPrice) <= 0) return false
  const plat = String(game.platform || '').toLowerCase()
  return !plat.includes('pc') && !plat.includes('steam') && !plat.includes('ps3')
}

const copyGamingReferralLink = (game, licenseType = 'primary') => {
  const origin = getBaseOrigin()
  const url = `${origin}/juego/${encodeURIComponent(game.id)}/${encodeURIComponent(currentResellerId.value)}?lic=${licenseType}`
  navigator.clipboard.writeText(url).then(() => {
    toast.add(`🔗 Enlace copiado: ${game.title} (${licenseType === 'primary' ? 'Primaria' : 'Secundaria'})`, 'success')
  })
}

const shareGamingOnWhatsApp = (game) => {
  const origin = getBaseOrigin()
  const refLink = `${origin}/juego/${encodeURIComponent(game.id)}/${encodeURIComponent(currentResellerId.value)}`
  const myStore = resellerStore.sessionUser?.storeName || resellerStore.sessionUser?.name || 'Distribuidor Oficial'
  const hasSecondary = gameSupportsSecondary(game)

  const text = 
    `🎮 *¡${game.title.toUpperCase()} (${game.platform || 'PlayStation'})!* 🔥\n\n` +
    `Disponible con entrega digital garantizada en *${myStore}*:\n` +
    (game.effectivePrimaryPrice ? `⭐️ *Cuenta Primaria:* ${game.effectivePrimaryPrice.toLocaleString()} ARS (Juegas con tu usuario personal)\n` : '') +
    (hasSecondary ? `⚡️ *Cuenta Secundaria:* ${game.effectiveSecondaryPrice.toLocaleString()} ARS (Juegas con usuario provisto)\n` : '') +
    `\n⏱️ *Entrega Digital:* 60/90 min con Garantía Oficial\n` +
    `💳 *Medios de Pago:* Mercado Pago, Billeteras Virtuales y Transferencia Bancaria\n\n` +
    `👉 *Pide tu juego online directamente aquí:*\n${refLink}`

  const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`
  window.open(waUrl, '_blank')
}

// ==========================================
// CONSULTA / PEDIDO MANUAL DE JUEGO AL ADMIN (REVENDEDOR)
// ==========================================
const showResellerManualInquiry = ref(false)
const resellerInquiryForm = ref({
  title: '',
  platform: 'PS5',
  licenseType: 'Primaria',
  notes: ''
})

const myGamingInquiryTickets = computed(() => {
  return (adminStore.supportTickets || []).filter(t =>
    t.type === 'game_request' &&
    t.resellerId === currentResellerId.value &&
    currentResellerId.value !== 'DIRECT'
  )
})

const submitResellerGameInquiry = () => {
  const title = resellerInquiryForm.value.title.trim()
  if (!title) {
    toast.add('Ingresa el nombre del juego que deseas consultar o solicitar.', 'warning')
    return
  }
  const myStore = resellerStore.sessionUser?.storeName || resellerStore.sessionUser?.name || 'Revendedor Oficial'
  const myPhone = resellerStore.sessionUser?.contactNumber || resellerStore.sessionUser?.whatsapp || ''
  const res = adminStore.createSupportTicket({
    type: 'game_request',
    sourceRole: 'reseller',
    category: 'gaming',
    clientNumber: currentResellerId.value,
    clientName: myStore,
    phone: myPhone,
    resellerId: currentResellerId.value,
    resellerName: myStore,
    requestedGame: title,
    requestedPlatform: resellerInquiryForm.value.platform,
    requestedLicense: resellerInquiryForm.value.licenseType,
    subject: `Solicitud Manual Revendedor: ${title} (${resellerInquiryForm.value.platform})`,
    message: resellerInquiryForm.value.notes.trim() || `El revendedor ${myStore} consulta disponibilidad/cotización para ${title} (${resellerInquiryForm.value.platform} - ${resellerInquiryForm.value.licenseType}).`
  })
  if (res.success) {
    toast.add(`📩 Consulta #${res.ticket.id} enviada al Administrador. Podrás ver la respuesta aquí mismo.`, 'success')
    resellerInquiryForm.value.title = ''
    resellerInquiryForm.value.notes = ''
    showResellerManualInquiry.value = false
  }
}
</script>

<template>
  <!-- PANTALLA DE ACCESO EXCLUSIVO PARA REVENDEDORES -->
  <div v-if="!resellerStore.isAuthenticated" class="min-h-[70vh] flex items-center justify-center p-4">
    <div class="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-8 shadow-2xl space-y-6 relative overflow-hidden">
      <!-- Glow decorativo -->
      <div class="absolute -top-12 -right-12 w-40 h-40 bg-brand-accent/10 rounded-full blur-3xl pointer-events-none"></div>

      <div class="text-center space-y-2">
        <div class="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-brand-accent/15 border border-brand-accent/30 text-2xl text-brand-accent shadow-inner">
          🔐
        </div>
        <h2 class="text-2xl font-black text-white tracking-tight">Acceso a Distribuidores</h2>
        <p class="text-xs text-slate-400">Ingresa con tus credenciales de revendedor autorizadas por el proveedor.</p>
      </div>

      <div v-if="loginError" class="p-3.5 bg-red-950/40 border border-red-500/40 rounded-xl text-red-300 text-xs flex items-center gap-2">
        <span class="shrink-0 text-base">⚠️</span>
        <span>{{ loginError }}</span>
      </div>

      <form @submit.prevent="handleLogin" class="space-y-4">
        <div>
          <label class="block text-xs font-bold text-slate-300 mb-1.5 uppercase tracking-wider">Usuario o Identificador</label>
          <input 
            v-model="loginForm.username" 
            type="text" 
            placeholder="Ingresa tu usuario asignado" 
            required 
            autocomplete="username"
            class="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-brand-accent transition-all font-mono" 
          >
        </div>

        <div>
          <label class="block text-xs font-bold text-slate-300 mb-1.5 uppercase tracking-wider">Contraseña</label>
          <input 
            v-model="loginForm.password" 
            type="password" 
            placeholder="••••••••••••" 
            required 
            autocomplete="current-password"
            class="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-brand-accent transition-all" 
          >
        </div>

        <div class="flex items-center justify-between text-xs pt-1">
          <label class="flex items-center gap-2 text-slate-300 cursor-pointer select-none hover:text-white transition-colors">
            <input 
              v-model="rememberSession" 
              type="checkbox" 
              class="w-4 h-4 rounded bg-slate-950 border-slate-700 text-brand-accent focus:ring-brand-accent focus:ring-offset-slate-900 cursor-pointer"
            >
            <span>Recordar inicio de sesión</span>
          </label>
        </div>

        <button 
          type="submit" 
          :disabled="isLoggingIn" 
          class="w-full bg-brand-accent hover:bg-sky-400 text-slate-950 font-black py-3 rounded-xl transition-all shadow-lg shadow-brand-accent/20 flex items-center justify-center gap-2 text-sm cursor-pointer disabled:opacity-50" 
        >
          <span v-if="isLoggingIn" class="animate-spin inline-block">⏳</span>
          <span>{{ isLoggingIn ? 'Verificando credenciales...' : 'Ingresar a Mi Panel' }}</span>
          <span v-if="!isLoggingIn">→</span>
        </button>

        <!-- Botón de Inicio con Huella / Biometría (Sólo si el revendedor enroló previamente en su dispositivo) -->
        <div v-if="hasEnrolledBiometrics" class="pt-2">
          <button 
            type="button" 
            @click="handleBiometricLogin" 
            :disabled="isBiometricLoading" 
            class="w-full bg-gradient-to-r from-emerald-500/15 via-teal-500/15 to-emerald-500/15 hover:from-emerald-500/25 hover:to-teal-500/25 text-emerald-300 border border-emerald-500/40 font-bold py-2.5 rounded-xl transition-all flex items-center justify-center gap-2 text-xs shadow-sm disabled:opacity-50 cursor-pointer"
          >
            <span class="text-base">👆</span>
            <span v-if="isBiometricLoading">Verificando Huella / Biometría...</span>
            <span v-else>Iniciar con Huella / Face ID</span>
          </button>
        </div>
      </form>

      <div class="pt-4 border-t border-slate-800/80 text-center space-y-1">
        <p class="text-xs text-slate-400">¿Aún no eres distribuidor autorizado?</p>
        <router-link to="/revendedores" class="text-xs text-brand-accent hover:underline font-bold inline-flex items-center gap-1">
          <span>Postúlate para abrir tu cuenta oficial</span>
          <span>→</span>
        </router-link>
      </div>
    </div>
  </div>

  <!-- DASHBOARD AUTENTICADO DE DISTRIBUIDOR -->
  <div v-else class="space-y-6">
    <!-- Barra Superior de Sesión de Revendedor -->
    <div class="bg-gradient-to-r from-slate-900 via-slate-900/90 to-indigo-950/40 p-4 rounded-2xl border border-slate-800 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
      <div class="flex items-center gap-3">
        <div class="w-10 h-10 rounded-xl bg-brand-accent/20 border border-brand-accent/30 text-brand-accent flex items-center justify-center font-black text-sm">
          {{ resellerStore.sessionUser?.name ? resellerStore.sessionUser.name.substring(0, 2).toUpperCase() : 'RE' }}
        </div>
        <div>
          <div class="flex items-center gap-2">
            <h3 class="font-black text-white text-sm sm:text-base">{{ resellerStore.sessionUser?.name }}</h3>
            <span class="text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded">
              SESIÓN ACTIVA
            </span>
          </div>
          <p class="text-xs text-slate-400 font-mono">
            ID: <span class="text-brand-accent">{{ resellerStore.sessionUser?.id }}</span> | Usuario: <span class="text-slate-300">@{{ resellerStore.sessionUser?.username }}</span>
          </p>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2 self-end sm:self-auto">
        <!-- Botón Configurar / Gestionar Biometría -->
        <button 
          v-if="hasEnrolledBiometrics"
          @click="handleRemoveBiometrics"
          class="bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm"
          title="Huella / Biometría activa en este dispositivo. Clic para desvincular."
        >
          <span>🔐</span>
          <span>Huella Activa ✓</span>
        </button>
        <button 
          v-else
          @click="handleEnrollBiometrics"
          class="bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm"
          title="Vincular inicio de sesión rápido con Huella dactilar, Windows Hello o Face ID en este dispositivo"
        >
          <span>👆</span>
          <span>Activar Huella / Biometría</span>
        </button>

        <button 
          @click="openMarketingBrandPlaque"
          class="bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-200 hover:text-white border border-indigo-500/35 px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow cursor-pointer"
          title="Generar placa 1:1 directa con tu logo de distribuidor"
        >
          <span>📤</span>
          <span>Placa Rápida</span>
        </button>

        <button 
          @click="showFlyerModal = true"
          class="bg-gradient-to-r from-amber-500/20 to-orange-500/20 hover:from-amber-500/30 hover:to-orange-500/30 text-amber-300 border border-amber-500/30 px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow cursor-pointer"
          title="Crear Flyers y Banners publicitarios en 4 formatos para Estados, Stories y Feed"
        >
          <span>🎨</span>
          <span>Estudio Flyers</span>
        </button>

        <button 
          @click="tab = 'my_shop'"
          class="bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 hover:text-white border border-amber-500/40 px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow cursor-pointer"
          title="Configurar tu cuenta bancaria de cobro (Alias/CBU) y tienda corta"
        >
          <span>💳</span>
          <span>Mi Cuenta & Cobros</span>
        </button>

        <span
          v-if="activeAllyConfig.enabled"
          :class="['px-3 py-1.5 rounded-xl text-[11px] font-black border flex items-center gap-1.5', activeAllyTierMeta.badgeClass]"
          :title="activeAllyTierMeta.description"
        >
          <span>{{ activeAllyTierMeta.shortBadge }}</span>
        </span>

        <div class="px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-right">
          <span class="text-[10px] uppercase font-bold text-slate-500 block">Billetera Disponible</span>
          <span class="text-xs font-black text-emerald-400 font-mono">${{ resellerStore.wallet }} ARS</span>
        </div>
        <button 
          @click="handleLogout" 
          class="bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 hover:border-red-500/40 px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5"
          title="Cerrar Sesión"
        >
          <span>🚪</span>
          <span>Salir</span>
        </button>
      </div>
    </div>

    <!-- Navegación Superior de Pestañas (Responsive scroll horizontal en móvil) -->
    <div class="flex items-center gap-1.5 sm:gap-2 p-1.5 bg-slate-900/60 backdrop-blur w-full max-w-full overflow-x-auto no-scrollbar rounded-2xl border border-slate-800">
      <button 
        @click="tab = 'crm'" 
        :class="['font-bold px-4 sm:px-5 py-2.5 rounded-xl transition-all flex items-center gap-2 text-xs sm:text-sm shrink-0 whitespace-nowrap cursor-pointer', tab === 'crm' ? 'bg-brand-accent text-slate-950 shadow-md font-black' : 'text-slate-400 hover:text-white hover:bg-slate-800']"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"></path></svg>
        Panel de Clientes & Servicios
      </button>
      <button 
        @click="tab = 'streaming_allies'" 
        :class="['font-bold px-4 sm:px-5 py-2.5 rounded-xl transition-all flex items-center gap-2 text-xs sm:text-sm shrink-0 whitespace-nowrap cursor-pointer', tab === 'streaming_allies' ? 'bg-gradient-to-r from-cyan-400 to-emerald-400 text-slate-950 shadow-md font-black' : 'text-cyan-300 hover:text-white hover:bg-slate-800']"
      >
        <span>🤝</span>
        <span>Aliados Streaming ({{ activeAllyConfig.enabled ? activeAllyTierMeta.shortBadge : 'Lista Adaptada' }})</span>
      </button>
      <button 
        @click="tab = 'packages'" 
        :class="['font-bold px-6 py-2.5 rounded-xl transition-all flex items-center gap-2 text-sm', tab === 'packages' ? 'bg-gradient-to-r from-purple-500 to-pink-500 text-white shadow-md font-black' : 'text-slate-400 hover:text-white hover:bg-slate-800']"
      >
        <span>🎁</span>
        <span>Mis Paquetes & Combos ({{ resellerStore.myPackages.length }})</span>
      </button>
      <button 
        @click="tab = 'physical_orders'" 
        :class="['font-bold px-6 py-2.5 rounded-xl transition-all flex items-center gap-2 text-sm', tab === 'physical_orders' ? 'bg-amber-400 text-slate-950 shadow-md font-black' : 'text-slate-400 hover:text-white hover:bg-slate-800']"
      >
        <span>📦</span>
        <span>Pedidos Físicos & Comisiones ({{ resellerStore.myPhysicalOrders.length }})</span>
      </button>
      <button 
        @click="tab = 'marketing'" 
        :class="['font-bold px-6 py-2.5 rounded-xl transition-all flex items-center gap-2 text-sm', tab === 'marketing' ? 'bg-brand-accent text-slate-950 shadow-md font-black' : 'text-slate-400 hover:text-white hover:bg-slate-800']"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z"></path></svg>
        Suite de Marketing & Flyers
      </button>
      <button 
        @click="tab = 'gaming'" 
        :class="['font-bold px-6 py-2.5 rounded-xl transition-all flex items-center gap-2 text-sm', tab === 'gaming' ? 'bg-indigo-600 text-white shadow-md font-black' : 'text-slate-400 hover:text-white hover:bg-slate-800']"
      >
        <span>🎮</span>
        <span>Catálogo Videojuegos ({{ adminStore.processedGamingProducts?.length || 1160 }})</span>
      </button>
      <button 
        type="button"
        @click="tab = 'my_shop'" 
        :class="['font-bold px-6 py-2.5 rounded-xl transition-all flex items-center gap-2 text-sm cursor-pointer whitespace-nowrap', tab === 'my_shop' ? 'bg-gradient-to-r from-amber-400 to-orange-400 text-slate-950 shadow-md font-black' : 'text-slate-400 hover:text-white hover:bg-slate-800']"
      >
        <span>🏪</span>
        <span>Mi Tienda & Datos de Cobro</span>
      </button>
    </div>

    <!-- Pestaña CRM -->
    <div v-if="tab === 'crm'" class="space-y-6 animate-in fade-in duration-300">
      
      <!-- ALERTA DE NUEVAS CUENTAS ACTUALIZADAS POR EL PROVEEDOR EN RENOVACIONES -->
      <div v-if="pendingRenewalsAlert.length > 0" class="bg-amber-950/40 border border-amber-500/40 p-4 rounded-2xl flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
            🔔
          </div>
          <div>
            <h4 class="font-black text-amber-300 text-sm">El Proveedor modificó datos de cuenta para renovación</h4>
            <p class="text-xs text-slate-300">Hay {{ pendingRenewalsAlert.length }} cliente(s) con nuevas credenciales listas para confirmar y entregar.</p>
          </div>
        </div>
        <div class="flex flex-wrap gap-2">
          <button 
            v-for="ren in pendingRenewalsAlert" 
            :key="ren.id" 
            @click="confirmRenewalFromProvider(ren)"
            class="bg-amber-500 hover:bg-amber-400 text-slate-950 px-3 py-1.5 rounded-lg text-xs font-black transition-all shadow"
          >
            Aceptar renovación de {{ ren.clientName }} ({{ ren.platform }})
          </button>
        </div>
      </div>

      <!-- Panel de Rentabilidad y Gestión de Billetera -->
      <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-4">
        <div class="p-4 rounded-2xl bg-gradient-to-br from-slate-900 to-slate-950 border border-slate-800">
          <p class="text-xs font-semibold text-slate-400 uppercase tracking-wider">Total Clientes</p>
          <p class="text-2xl font-black text-white mt-1">{{ resellerStore.counts.total }}</p>
        </div>
        
        <div class="p-4 rounded-2xl bg-gradient-to-br from-slate-900 to-emerald-950/40 border border-emerald-500/30">
          <p class="text-xs font-semibold text-emerald-400 uppercase tracking-wider">Ganancia Acumulada</p>
          <p class="text-2xl font-black text-emerald-400 mt-1">${{ resellerStore.totalProfit }} <span class="text-xs font-normal text-slate-400">ARS</span></p>
        </div>

        <div class="p-4 rounded-2xl bg-gradient-to-br from-slate-900 to-amber-950/40 border border-amber-500/30">
          <p class="text-xs font-semibold text-amber-400 uppercase tracking-wider">Por Vencer (&lt;48h)</p>
          <p class="text-2xl font-black text-amber-400 mt-1">{{ resellerStore.counts.porVencer }}</p>
        </div>

        <div class="p-4 rounded-2xl bg-gradient-to-br from-slate-900 to-red-950/40 border border-red-500/30">
          <p class="text-xs font-semibold text-red-400 uppercase tracking-wider">Vencidas</p>
          <p class="text-2xl font-black text-red-400 mt-1">{{ resellerStore.counts.vencidas }}</p>
        </div>

        <!-- Billetera Virtual del Revendedor: Administrada y Cargada desde Admin -->
        <div class="col-span-2 sm:col-span-4 lg:col-span-1 p-4 rounded-2xl bg-gradient-to-br from-slate-900 to-indigo-950/80 border border-slate-700/60 flex flex-col justify-between">
          <div>
            <div class="flex justify-between items-center">
              <p class="text-xs font-semibold text-slate-400 uppercase tracking-wider">Billetera Revendedor</p>
              <span class="text-[10px] font-mono text-emerald-400 font-bold bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">Carga Admin</span>
            </div>
            <p class="text-2xl font-black text-brand-accent mt-0.5">${{ resellerStore.wallet }} <span class="text-xs text-slate-400 font-normal">ARS</span></p>
          </div>
          <div class="grid grid-cols-2 gap-1.5 mt-2">
            <button @click="showWalletModal = true" class="bg-indigo-600/30 hover:bg-indigo-600 text-[11px] font-bold py-1.5 px-1.5 rounded-lg text-indigo-200 border border-indigo-500/30 transition-colors flex items-center justify-center gap-1" title="Ver Historial de Movimientos de Billetera">
              <span>📊</span>
              <span>Historial</span>
            </button>
            <button @click="showCalcModal = true" class="bg-emerald-600/30 hover:bg-emerald-600 text-[11px] font-bold py-1.5 px-1.5 rounded-lg text-emerald-200 border border-emerald-500/30 transition-colors flex items-center justify-center gap-1" title="Calcular Ganancias Mayoristas">
              <span>🧮</span>
              <span>Simulador</span>
            </button>
          </div>
          <button @click="showProviderBankModal = true" class="mt-1.5 bg-slate-800 hover:bg-slate-700 text-[11px] font-bold py-1 px-2 rounded-lg text-slate-200 border border-slate-700 transition-colors flex items-center justify-center gap-1">
            <span>🏦 Ver Datos de Pago</span>
          </button>
        </div>
      </div>

      <!-- LINK ÚNICO DE AFILIADO / TIENDA POR REVENDEDOR -->
      <div class="bg-gradient-to-r from-blue-950/40 via-indigo-950/40 to-slate-900/80 p-4 rounded-2xl border border-indigo-500/30 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 shadow-xl">
        <div class="flex items-center gap-3">
          <div class="w-11 h-11 rounded-2xl bg-brand-accent/15 border border-brand-accent/30 flex items-center justify-center text-brand-accent text-xl shrink-0">
            🔗
          </div>
          <div>
            <div class="flex items-center gap-2">
              <h4 class="font-black text-white text-sm">Tu Link Único de Tienda Oficial</h4>
              <span class="text-[11px] font-mono font-bold bg-brand-accent/20 text-brand-accent px-2 py-0.5 rounded border border-brand-accent/30">
                Ref: {{ currentResellerId }}
              </span>
            </div>
            <p class="text-xs text-slate-400 font-mono mt-0.5 break-all">{{ uniqueAffiliateLink }}</p>
          </div>
        </div>
        <div class="flex flex-wrap gap-2 w-full md:w-auto">
          <button 
            @click="copyAffiliateLink" 
            class="bg-brand-accent hover:bg-sky-400 text-slate-950 text-xs font-black px-3.5 py-2.5 rounded-xl transition-all shadow flex items-center justify-center gap-1.5 flex-1 md:flex-initial"
            title="Copiar link al portapapeles"
          >
            <span>📋</span>
            <span>Copiar Enlace</span>
          </button>
          <button 
            @click="shareStoreToWhatsApp" 
            class="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black px-3.5 py-2.5 rounded-xl transition-all shadow flex items-center justify-center gap-1.5 flex-1 md:flex-initial"
            title="Enviar catálogo por WhatsApp"
          >
            <span>💬</span>
            <span>WhatsApp</span>
          </button>
          <button 
            @click="showQrModal = true" 
            class="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black px-3.5 py-2.5 rounded-xl transition-all shadow flex items-center justify-center gap-1.5 flex-1 md:flex-initial"
            title="Generar código QR para escanear o imprimir"
          >
            <span>📱</span>
            <span>Código QR</span>
          </button>
          <a 
            :href="uniqueAffiliateLink" 
            target="_blank" 
            class="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold px-3 py-2.5 rounded-xl border border-slate-700 transition-all flex items-center justify-center gap-1.5"
            title="Abrir en pestaña nueva"
          >
            <span>🌐 Tienda</span>
          </a>
        </div>
      </div>

      <!-- BANNER DE ALERTAS PRIORITARIAS DEL PROVEEDOR (EVENTUALIDADES / CLAVES: YA FUE AVISADO) -->
      <div v-if="resellerAlerts.length > 0" class="bg-indigo-950/40 border border-indigo-500/40 p-4 rounded-2xl space-y-3">
        <div class="flex items-center justify-between border-b border-indigo-500/20 pb-2">
          <div class="flex items-center gap-2">
            <span class="w-2.5 h-2.5 rounded-full bg-indigo-400 animate-ping"></span>
            <h4 class="font-black text-indigo-300 text-sm">Alertas del Proveedor (Auditoría: YA FUE AVISADO)</h4>
          </div>
          <div class="flex items-center gap-3">
            <button
              type="button"
              @click="testResellerBrowserAlert"
              class="text-[11px] text-indigo-300 hover:text-white bg-indigo-500/15 hover:bg-indigo-500/30 border border-indigo-500/30 px-2 py-0.5 rounded-lg font-bold cursor-pointer transition"
              title="Probar sonido y notificación en navegador"
            >
              🔔 Probar Alerta
            </button>
            <span class="text-[11px] font-mono text-slate-400">{{ resellerAlerts.length }} comunicado(s)</span>
            <button 
              @click="clearAllResellerAlerts" 
              class="text-[11px] text-red-400 hover:text-red-300 font-bold underline cursor-pointer"
            >
              Borrar todas
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div v-for="alert in resellerAlerts" :key="alert.id" class="bg-[#020617] p-3.5 rounded-xl border border-indigo-500/30 flex justify-between items-start gap-3">
            <div class="space-y-1 text-xs flex-1">
              <div class="flex items-center gap-2">
                <span class="text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded">
                  {{ alert.statusText || 'YA FUE AVISADO' }}
                </span>
                <span class="text-slate-400 font-mono text-[11px]">{{ alert.date }}</span>
              </div>
              <h5 class="font-bold text-white text-sm">{{ alert.title }}</h5>
              <p class="text-slate-300 text-xs leading-relaxed">{{ alert.message }}</p>
              <div v-if="alert.clientNumber" class="text-[11px] text-brand-accent font-mono pt-1">
                Cliente: {{ alert.clientName }} ({{ alert.clientNumber }})
              </div>
            </div>
            <button 
              @click="dismissAlert(alert.id)" 
              class="text-slate-400 hover:text-red-400 hover:bg-red-500/10 p-1.5 rounded-lg border border-slate-800 transition-colors shrink-0 text-xs font-bold"
              title="Borrar o cerrar notificación"
            >
              ✕ Borrar
            </button>
          </div>
        </div>
      </div>

      <!-- SECCIÓN: PEDIDOS WEB ENTRANTES DE TUS CLIENTES (STREAMING) -->
      <div class="bg-gradient-to-b from-[#020617] via-slate-950 to-[#020617] rounded-3xl border border-sky-500/30 p-6 space-y-4 shadow-xl">
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-800 pb-3">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-gradient-to-tr from-sky-500 to-indigo-600 flex items-center justify-center text-white font-black text-lg shadow">
              ⚡
            </div>
            <div>
              <h3 class="text-base sm:text-lg font-black text-white flex items-center gap-2">
                Pedidos Web Entrantes de Streaming
                <span class="text-xs font-mono font-bold bg-sky-500/20 text-sky-300 border border-sky-500/30 px-2 py-0.5 rounded-full">
                  {{ myPendingStreamingOrders.length }} Pendiente(s) • {{ myIncomingStreamingOrders.length }} Totales
                </span>
              </h3>
              <p class="text-xs text-slate-400">
                Compras realizadas por tus clientes desde tu link de tienda o catálogo web con comprobantes en mini nube.
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <button
              v-if="myIncomingStreamingOrders.length > 0"
              type="button"
              @click="handleClearMyIncomingOrders"
              class="px-3 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-300 border border-red-500/30 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow"
              title="Vaciar pedidos web entrantes para dejar limpio el panel en producción real"
            >
              <span>🗑️</span>
              <span>Vaciar para Producción</span>
            </button>
          </div>
        </div>

        <div v-if="myIncomingStreamingOrders.length === 0" class="text-center py-8 text-slate-400 text-xs bg-slate-950/80 rounded-2xl border border-slate-800 space-y-2">
          <div class="text-2xl">✨</div>
          <p class="font-bold text-white text-sm">Bandeja de Pedidos Web Limpia (0 pedidos pendientes)</p>
          <p class="text-slate-500 max-w-md mx-auto text-xs">
            Tu tienda está lista para producción real. Cuando tus clientes compren desde tu enlace oficial o catálogo web, sus pedidos y comprobantes ingresarán aquí automáticamente.
          </p>
        </div>

        <div v-else class="space-y-3">
          <div 
            v-for="order in myIncomingStreamingOrders" 
            :key="order.id"
            class="bg-[#020617] rounded-2xl border border-slate-800/90 p-4 space-y-3 shadow-md hover:border-slate-700 transition-all"
          >
            <div class="flex flex-wrap justify-between items-start gap-3 border-b border-slate-800/80 pb-3">
              <div class="space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-xs font-mono font-bold text-sky-400 bg-sky-400/10 px-2 py-0.5 rounded border border-sky-400/30">
                    {{ order.id }}
                  </span>
                  <span class="text-xs font-mono text-slate-400 bg-slate-800/80 px-2 py-0.5 rounded">
                    {{ order.customerNumber }}
                  </span>
                  <h4 class="font-bold text-white text-sm">{{ order.customerName }}</h4>
                  <span class="text-xs text-slate-500 font-mono">{{ order.createdAt }}</span>
                </div>
                <div class="text-xs text-slate-400 flex flex-wrap items-center gap-3">
                  <span>Identificador Cliente: <strong class="text-brand-accent font-mono">{{ order.customerNumber }}</strong></span>
                  <span class="text-slate-600">•</span>
                  <span>Medio de Pago: <strong class="text-slate-200">{{ order.paymentMethod || 'Transferencia' }}</strong></span>
                  <span class="text-slate-600">•</span>
                  <span class="text-emerald-400 font-bold">Comisión: +${{ (order.resellerProfit || 0).toLocaleString() }} ARS</span>
                </div>
              </div>

              <!-- Estado & Botón Comprobante Mini Nube -->
              <div class="flex flex-wrap items-center gap-2">
                <!-- Botón Ver Comprobante si existe o pendiente -->
                <button 
                  v-if="order.hasReceipt || order.receiptStatus === 'pending_verification'"
                  @click="openReceiptViewer(order)"
                  class="text-xs bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 px-3 py-1.5 rounded-xl font-mono font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-sm animate-pulse"
                  title="Ver comprobante adjunto en mini nube (JPG/PDF)"
                >
                  <span>☁️</span>
                  <span>Ver Comprobante ({{ order.receiptFileType === 'application/pdf' ? 'PDF' : 'JPG' }})</span>
                </button>
                <span v-else-if="order.receiptStatus === 'verified_and_purged'" class="text-xs bg-slate-800/80 text-slate-400 border border-slate-700 px-3 py-1.5 rounded-xl font-mono flex items-center gap-1">
                  <span>✓</span> Comprobante depurado
                </span>

                <!-- Badge de Estado de Orden -->
                <span :class="[
                  'text-xs font-bold px-3 py-1 rounded-full border flex items-center gap-1.5',
                  order.status === 'Waiting Provider' ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' :
                  order.status === 'Dispatched' ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' :
                  'bg-slate-800 text-slate-300 border-slate-700'
                ]">
                  <span :class="[
                    'w-1.5 h-1.5 rounded-full',
                    order.status === 'Waiting Provider' ? 'bg-amber-400 animate-ping' :
                    order.status === 'Dispatched' ? 'bg-emerald-400' : 'bg-slate-400'
                  ]"></span>
                  {{ order.status === 'Waiting Provider' ? 'En Espera de Proveedor' : (order.status === 'Dispatched' ? 'Despachado / Activo' : order.status) }}
                </span>
              </div>
            </div>

            <!-- Detalle del Plan / Servicio & Finanzas -->
            <div class="bg-slate-950 p-3 rounded-xl border border-slate-800/80 flex flex-wrap justify-between items-center gap-3 text-xs">
              <div class="flex items-center gap-2">
                <span class="font-bold text-white text-sm">
                  <template v-if="order.isPackage || order.orderType === 'package' || order.category === 'Combos' || (order.platform && order.platform.includes(' + '))">
                    🎁 {{ order.packageName || order.platform }}
                  </template>
                  <template v-else-if="order.orderType === 'gaming' || (order.gameTitle && !order.isPackage)">
                    🎮 {{ order.gameTitle || order.platform }}
                  </template>
                  <template v-else>
                    📺 {{ order.platform }}
                  </template>
                </span>
                <span class="text-slate-400">· {{ order.planLabel || `${order.devices} Pantalla(s)` }}</span>
                <span v-if="order.pinPreference" class="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded font-mono">
                  PIN: {{ order.pinPreference }}
                </span>
              </div>
              <div class="flex items-center gap-4">
                <div>
                  <span class="text-[10px] text-slate-400 uppercase block">Total Cliente:</span>
                  <span class="text-sm font-bold text-white">${{ (order.clientPrice || 0).toLocaleString() }} ARS</span>
                </div>
                <div class="bg-emerald-500/10 px-3 py-1 rounded-lg border border-emerald-500/20 text-right">
                  <span class="text-[10px] text-emerald-400 uppercase font-bold block">Tu Ganancia:</span>
                  <span class="text-sm font-black text-emerald-400">+${{ (order.resellerProfit || 0).toLocaleString() }} ARS</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Buscador y Barra de Acciones Pro del Revendedor -->
      <div class="flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-4 bg-slate-900/60 p-4 rounded-2xl border border-slate-800">
        <!-- Identificador y Estado de Sesión del Revendedor (Privacidad Estricta) -->
        <div class="flex items-center gap-2 bg-[#020617] border border-slate-800 rounded-xl px-3.5 py-2">
          <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
          <span class="text-xs text-slate-400 font-bold uppercase whitespace-nowrap">Mi Distribución:</span>
          <span class="text-xs font-mono font-bold text-brand-accent">
            [{{ currentResellerId }}] {{ resellerStore.sessionUser?.name || 'Distribuidor Oficial' }}
          </span>
        </div>

        <div class="relative flex-1">
          <svg class="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path></svg>
          <input 
            v-model="searchQuery" 
            type="text" 
            placeholder="Buscar por N° de Cliente (CLI-...), Nombre o Plataforma..." 
            class="w-full bg-[#020617] border border-slate-800 focus:border-brand-accent rounded-xl py-2.5 pl-10 pr-4 text-xs text-white outline-none"
          >
        </div>

        <!-- Botones de Acción: Compras Manuales y Datos Bancarios del Proveedor -->
        <div class="flex flex-wrap gap-2">
          <button 
            @click="showManualPurchaseModal = true" 
            class="bg-brand-accent hover:bg-sky-400 text-slate-950 font-black text-xs px-4 py-2.5 rounded-xl transition-all shadow flex items-center gap-2"
          >
            <span>🛒 Solicitar Compra Manual</span>
          </button>
          
          <button 
            @click="showProviderBankModal = true" 
            class="bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-xs px-4 py-2.5 rounded-xl transition-all flex items-center gap-2"
          >
            <span>🏦 Datos Bancarios Proveedor</span>
          </button>
        </div>
      </div>

      <!-- PESTAÑAS SELECCIONABLES DE CUENTAS: TODAS, ACTIVAS, POR VENCER, VENCIDAS, REEMPLAZOS -->
      <div class="flex flex-wrap items-center justify-between gap-3 bg-slate-950/80 p-2.5 rounded-2xl border border-slate-800">
        <div class="flex flex-wrap gap-1.5">
          <button 
            @click="filterStatus = 'All'" 
            :class="['px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2', filterStatus === 'All' ? 'bg-brand-accent text-slate-950 font-black shadow' : 'text-slate-400 hover:text-white hover:bg-slate-900']"
          >
            <span>Todas</span>
            <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono">{{ resellerStore.counts.total }}</span>
          </button>

          <button 
            @click="filterStatus = 'Activa'" 
            :class="['px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2', filterStatus === 'Activa' ? 'bg-emerald-500 text-slate-950 font-black shadow' : 'text-emerald-400 hover:text-white hover:bg-slate-900']"
          >
            <span>Activas</span>
            <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-950 border border-emerald-500/30 text-emerald-300 font-mono">{{ resellerStore.counts.activas }}</span>
          </button>

          <button 
            @click="filterStatus = 'Por Vencer'" 
            :class="['px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2', filterStatus === 'Por Vencer' ? 'bg-amber-500 text-slate-950 font-black shadow animate-pulse' : 'text-amber-400 hover:text-white hover:bg-slate-900']"
          >
            <span>⚠️ Por Vencer (&lt;48h)</span>
            <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-950 border border-amber-500/30 text-amber-300 font-mono">{{ resellerStore.counts.porVencer }}</span>
          </button>

          <button 
            @click="filterStatus = 'Vencida'" 
            :class="['px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2', filterStatus === 'Vencida' ? 'bg-red-500 text-white font-black shadow' : 'text-red-400 hover:text-white hover:bg-slate-900']"
          >
            <span>🚨 Vencidas</span>
            <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-red-950 border border-red-500/30 text-red-300 font-mono">{{ resellerStore.counts.vencidas }}</span>
          </button>

          <button 
            @click="filterStatus = 'En Reemplazo'" 
            :class="['px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2', filterStatus === 'En Reemplazo' ? 'bg-purple-600 text-white font-black shadow' : 'text-purple-400 hover:text-white hover:bg-slate-900']"
          >
            <span>🔧 En Reemplazo</span>
            <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-purple-950 border border-purple-500/30 text-purple-300 font-mono">{{ resellerStore.counts.enReemplazo }}</span>
          </button>
        </div>

        <span class="text-xs font-mono text-slate-400 px-2">
          Mostrando: <strong class="text-white">{{ filteredClients.length }}</strong> cuentas
        </span>
      </div>

      <!-- Tabla de Clientes con Identificador de Número de Cliente y Revendedor -->
      <div class="bg-slate-900/50 rounded-2xl border border-slate-800 overflow-hidden backdrop-blur-sm shadow-xl">
        <div class="overflow-x-auto">
          <table class="w-full text-left text-sm whitespace-nowrap">
            <thead class="bg-slate-950/80 text-slate-400 text-xs uppercase tracking-wider font-bold border-b border-slate-800">
              <tr>
                <th class="px-6 py-4">N° Cliente / Nombre</th>
                <th class="px-6 py-4 text-emerald-400">Tu Ganancia</th>
                <th class="px-6 py-4">Servicio & Pantallas</th>
                <th class="px-6 py-4">Perfiles Asignados</th>
                <th class="px-6 py-4">Vencimiento SLA</th>
                <th class="px-6 py-4">Estado</th>
                <th class="px-6 py-4 text-center">Acciones Rápidas Pro</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-800">
              <tr v-for="client in filteredClients" :key="client.id" class="hover:bg-slate-800/40 transition-colors">
                <!-- N° Cliente y Nombre (Privacidad: Sin WhatsApp ni Teléfono) -->
                <td class="px-6 py-4">
                  <div class="flex items-center gap-2">
                    <span class="font-mono text-xs font-bold bg-brand-accent/15 text-brand-accent px-2 py-0.5 rounded border border-brand-accent/30">
                      {{ client.clientNumber || client.id }}
                    </span>
                    <span class="font-bold text-white">{{ client.name }}</span>
                  </div>
                  <div class="text-[11px] font-mono text-slate-500 mt-0.5 flex items-center gap-1">
                    <span>🛡️ Acceso:</span>
                    <span class="text-slate-400">Bóveda Privada</span>
                  </div>
                </td>

                <!-- Tu Ganancia Neta -->
                <td class="px-6 py-4">
                  <span class="text-xs font-black font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-lg">
                    +${{ (client.resellerProfit || 0).toLocaleString() }} ARS
                  </span>
                </td>

                <!-- Plataforma y Plan -->
                <td class="px-6 py-4">
                  <div class="font-black text-slate-100">{{ client.platform }}</div>
                  <div class="text-xs text-slate-400 mt-0.5">
                    <span class="bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded font-semibold text-[11px]">{{ client.planName || client.devices + ' Pantallas' }}</span>
                  </div>
                </td>

                <!-- Perfiles con Nombre y PIN -->
                <td class="px-6 py-4">
                  <div class="flex flex-wrap gap-1 max-w-xs">
                    <div v-for="(p, pIdx) in client.profiles" :key="pIdx" class="bg-slate-950 px-2 py-0.5 rounded text-[11px] font-mono border border-slate-800 flex items-center gap-1">
                      <span class="text-slate-300">{{ p.name }}</span>
                      <span class="text-amber-400 font-bold bg-amber-400/10 px-1 rounded">PIN: {{ p.pin }}</span>
                    </div>
                  </div>
                </td>

                <!-- Vencimiento -->
                <td class="px-6 py-4">
                  <div class="font-semibold text-slate-200 text-xs">{{ client.expiry }}</div>
                  <span :class="['text-[10px] font-bold px-2 py-0.5 rounded border inline-block mt-0.5', getExpiryBadge(client.expiry).class]">
                    {{ getExpiryBadge(client.expiry).text }}
                  </span>
                </td>

                <!-- Estado -->
                <td class="px-6 py-4">
                  <span :class="[
                    'px-2.5 py-1 rounded-full text-xs font-bold inline-flex items-center gap-1.5 border', 
                    client.status === 'Activa' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : 
                    client.status === 'Por Vencer' ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' : 
                    client.status === 'Vencida' ? 'bg-red-500/10 text-red-400 border-red-500/20' :
                    'bg-purple-500/10 text-purple-400 border-purple-500/20'
                  ]">
                    <span :class="['w-1.5 h-1.5 rounded-full', 
                      client.status === 'Activa' ? 'bg-emerald-400' : 
                      client.status === 'Por Vencer' ? 'bg-amber-400' : 
                      client.status === 'Vencida' ? 'bg-red-400' : 'bg-purple-400'
                    ]"></span>
                    {{ client.status }}
                  </span>
                </td>

                <!-- Acciones Rápidas Pro -->
                <td class="px-6 py-4">
                  <div class="flex items-center gap-2">
                    <!-- Comprobante Digital de Entrega en Imagen / PDF -->
                    <button 
                      @click="openVoucherModal(client)" 
                      class="text-amber-400 hover:text-slate-950 hover:bg-amber-400 bg-slate-950 p-2 rounded-xl border border-amber-500/30 transition-all shadow-sm" 
                      title="Ver y Descargar Comprobante Digital Oficial"
                    >
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path></svg>
                    </button>

                    <!-- Renovar (+30 Días) -->
                    <button 
                      @click="handleRenew(client)" 
                      class="text-blue-400 hover:text-white hover:bg-blue-600 bg-slate-950 p-2 rounded-xl border border-blue-500/30 transition-all shadow-sm" 
                      title="Solicitar Renovación al Proveedor (+30 días)"
                    >
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path></svg>
                    </button>

                    <!-- Reportar Caída (SIN RECOMPENSA) -->
                    <button 
                      v-if="client.status !== 'En Reemplazo'" 
                      @click="handleReportFailure(client)" 
                      class="text-red-400 hover:text-white hover:bg-red-600 bg-slate-950 p-2 rounded-xl border border-red-500/30 transition-all shadow-sm" 
                      title="Reportar Caída Técnica al Proveedor"
                    >
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path></svg>
                    </button>

                    <!-- Ver Ficha y Editar Perfiles -->
                    <button 
                      @click="openDetails(client)" 
                      class="text-slate-400 hover:text-brand-accent bg-slate-950 p-2 rounded-xl border border-slate-800 hover:border-brand-accent/40 transition-all"
                      title="Ver Ficha de Suscripción"
                    >
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"></path><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"></path></svg>
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- Pestaña Mis Paquetes & Ofertas para el Revendedor -->
    <div v-else-if="tab === 'packages'" class="space-y-8 animate-in fade-in duration-300">
      <!-- Hero de Paquetes -->
      <div class="bg-gradient-to-r from-purple-950/60 via-pink-950/40 to-slate-900 p-6 rounded-3xl border border-pink-500/30 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div class="flex items-center gap-2">
            <span class="text-xs font-bold uppercase tracking-wider bg-pink-500/20 text-pink-300 px-2.5 py-0.5 rounded-full border border-pink-500/30">
              Combos & Ganancia Mayorista
            </span>
            <span class="text-xs font-mono text-slate-400">Distribuidor: {{ currentResellerId }}</span>
          </div>
          <h3 class="text-2xl font-black text-white mt-1">Armador de Combos & Ofertas Personalizadas</h3>
          <p class="text-xs text-slate-300 mt-1">Combina cuentas a precio mayorista, define tu precio de venta y genera automáticamente el Canva publicitario y los copys de venta.</p>
        </div>
        
        <button 
          @click="tab = 'marketing'; marketingMode = 'package'"
          class="bg-gradient-to-r from-pink-500 to-purple-600 hover:from-pink-400 hover:to-purple-500 text-white font-black text-xs px-5 py-3 rounded-xl transition-all shadow-lg shadow-pink-500/20 flex items-center gap-2 shrink-0"
        >
          <span>🎨 Abrir Generador Canva & Copys</span>
          <span>→</span>
        </button>
      </div>

      <!-- FORMULARIO CREAR COMBO PROPIO (REVENDEDOR) -->
      <form @submit.prevent="submitCreateResellerPackage" class="bg-slate-900/60 p-6 sm:p-8 rounded-3xl border border-slate-800 backdrop-blur-md space-y-6">
        <div class="flex justify-between items-center border-b border-slate-800 pb-3">
          <div class="flex items-center gap-2">
            <span class="text-xl">🛠️</span>
            <h4 class="text-lg font-black text-white">Armar un Nuevo Combo para Mis Clientes</h4>
          </div>
          <span class="text-xs text-slate-400">Selecciona 2 o más cuentas</span>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div class="lg:col-span-2">
            <label class="block text-xs font-bold text-slate-400 uppercase mb-1.5">Nombre del Combo</label>
            <input 
              v-model="resellerPackageForm.title" 
              type="text" 
              placeholder="ej. Pack Cine Total + Música (Netflix + Disney+ + Spotify)" 
              required
              class="w-full bg-[#020617] border border-slate-800 focus:border-pink-500 rounded-xl p-3 text-white outline-none text-sm font-semibold"
            >
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-400 uppercase mb-1.5">Badge de Promoción</label>
            <input 
              v-model="resellerPackageForm.badge" 
              type="text" 
              placeholder="ej. 🔥 20% OFF, ⚡ COMBO VIP" 
              required
              class="w-full bg-[#020617] border border-slate-800 focus:border-pink-500 rounded-xl p-3 text-white outline-none text-sm font-semibold"
            >
          </div>
        </div>

        <div>
          <label class="block text-xs font-bold text-slate-400 uppercase mb-1.5">Detalle / Beneficios para el Cliente</label>
          <input 
            v-model="resellerPackageForm.description" 
            type="text" 
            placeholder="ej. Cuentas privadas y oficiales con PIN personal y soporte postventa garantizado todo el mes." 
            class="w-full bg-[#020617] border border-slate-800 focus:border-pink-500 rounded-xl p-3 text-white outline-none text-sm"
          >
        </div>

        <!-- SELECTOR DE PLATAFORMAS EN EL COMBO -->
        <div class="space-y-3 bg-slate-950 p-5 rounded-2xl border border-slate-800">
          <div class="flex justify-between items-center">
            <span class="text-xs font-bold text-slate-300 uppercase tracking-wider">Cuentas que Integran el Combo:</span>
            <button 
              type="button" 
              @click="addServiceToResellerPackage" 
              class="bg-pink-600 hover:bg-pink-500 text-white font-bold text-xs px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 shadow"
            >
              <span>+ Sumar Otra Plataforma</span>
            </button>
          </div>

          <div class="space-y-2">
            <div 
              v-for="(srv, sIdx) in resellerPackageForm.selectedServices" 
              :key="sIdx"
              class="flex flex-wrap items-center gap-3 bg-slate-900/70 p-3 rounded-xl border border-slate-800"
            >
              <div class="w-8 h-8 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-sm font-mono text-pink-400 shrink-0">
                #{{ sIdx + 1 }}
              </div>

              <!-- Plataforma -->
              <div class="flex-1 min-w-[130px]">
                <label class="text-[10px] text-slate-400 uppercase block mb-0.5">Plataforma</label>
                <select 
                  v-model="srv.platform" 
                  @change="srv.planKey = Object.keys(adminStore.pricingCatalog[srv.platform]?.plans || {})[0] || '1_perfil'"
                  class="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-white outline-none font-semibold"
                >
                  <option v-for="(cat, pKey) in adminStore.pricingCatalog" :key="pKey" :value="pKey">
                    {{ pKey }}
                  </option>
                </select>
              </div>

              <!-- Plan -->
              <div class="flex-1 min-w-[170px]">
                <label class="text-[10px] text-slate-400 uppercase block mb-0.5">Plan</label>
                <select 
                  v-model="srv.planKey" 
                  class="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-white outline-none font-semibold"
                >
                  <option 
                    v-for="(pl, planKey) in adminStore.pricingCatalog[srv.platform]?.plans" 
                    :key="planKey" 
                    :value="planKey"
                  >
                    {{ pl.label }} (Costo: ${{ pl.providerCost }})
                  </option>
                </select>
              </div>

              <!-- Costo mayorista que pagas -->
              <div class="text-right shrink-0 px-2">
                <span class="text-[10px] text-slate-400 block">Tu Costo:</span>
                <span class="text-xs font-mono font-bold text-amber-300">
                  ${{ (adminStore.pricingCatalog[srv.platform]?.plans[srv.planKey]?.providerCost || 0).toLocaleString() }}
                </span>
              </div>

              <button 
                v-if="resellerPackageForm.selectedServices.length > 1"
                type="button" 
                @click="removeServiceFromResellerPackage(sIdx)"
                class="text-red-400 hover:text-red-300 p-1.5 hover:bg-red-500/10 rounded-lg text-xs"
                title="Quitar"
              >
                ✕
              </button>
            </div>
          </div>
        </div>

        <!-- SELECTOR DE DESCUENTO CONFIGURABLE (15% AL 35% Y ESPECIALES DEL 45%) -->
        <div class="bg-slate-950/90 p-4 rounded-2xl border border-pink-500/30 space-y-3">
          <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
            <div>
              <span class="text-xs uppercase font-black text-pink-300 tracking-wider flex items-center gap-1.5">
                <span>⚡</span> Descuento Configurable para tu Combo
              </span>
              <p class="text-[11px] text-slate-400">Elige el porcentaje de descuento promocional (15% al 35% o Especial 45%) sobre el Precio Real de tienda.</p>
            </div>
            <span class="text-xs font-black px-2.5 py-1 rounded-lg bg-pink-500/20 text-pink-300 border border-pink-500/30 font-mono">
              {{ resellerPackageForm.discountPercent || 25 }}% OFF Seleccionado
            </span>
          </div>

          <!-- Botones de Descuento Rápido y Slider -->
          <div class="flex flex-wrap items-center gap-2">
            <button 
              type="button" 
              v-for="d in [15, 20, 25, 30, 35]" 
              :key="d"
              @click="setResellerDiscountPreset(d)"
              :class="[
                'px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer',
                (resellerPackageForm.discountPercent === d) 
                  ? 'bg-pink-500 text-white shadow-lg shadow-pink-500/30 scale-105' 
                  : 'bg-slate-900 text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-800'
              ]"
            >
              {{ d }}% OFF
            </button>
            <button 
              type="button" 
              @click="setResellerDiscountPreset(45)"
              :class="[
                'px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1',
                (resellerPackageForm.discountPercent === 45) 
                  ? 'bg-gradient-to-r from-amber-500 to-rose-500 text-white shadow-lg shadow-rose-500/30 scale-105 animate-pulse' 
                  : 'bg-gradient-to-r from-amber-950/60 to-rose-950/60 text-amber-300 border border-amber-500/40 hover:brightness-125'
              ]"
            >
              <span>⭐</span> 45% ESPECIAL
            </button>

            <!-- Slider interactivo -->
            <div class="flex-1 min-w-[160px] flex items-center gap-2 px-2">
              <span class="text-[10px] text-slate-400 font-bold font-mono">15%</span>
              <input 
                type="range" 
                min="15" 
                max="45" 
                step="1"
                v-model.number="resellerPackageForm.discountPercent"
                @input="setResellerDiscountPreset(resellerPackageForm.discountPercent)"
                class="w-full accent-pink-500 cursor-pointer"
              >
              <span class="text-[10px] text-amber-300 font-bold font-mono">45%</span>
            </div>
          </div>
        </div>

        <!-- CÁLCULO DE GANANCIAS EN TIEMPO REAL -->
        <div class="bg-gradient-to-r from-slate-950 via-purple-950/30 to-slate-950 p-5 rounded-2xl border border-pink-500/20 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-center">
          <div>
            <span class="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Costo Mayorista Total:</span>
            <span class="text-lg font-black text-white font-mono">${{ resellerPackageCalc.cost.toLocaleString() }} ARS</span>
          </div>

          <div>
            <span class="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Precio Real Tienda (Antes):</span>
            <span class="text-lg font-black text-slate-400 line-through font-mono">${{ resellerPackageCalc.regular.toLocaleString() }} ARS</span>
          </div>

          <div>
            <label class="text-[10px] uppercase font-bold text-pink-300 block tracking-wider mb-1">Tu Precio Venta Promo (ARS):</label>
            <input 
              v-model="resellerPackageForm.promoPrice" 
              type="number" 
              step="50" 
              required
              class="w-full bg-[#020617] border border-pink-500/50 rounded-xl p-2.5 text-base font-black text-pink-400 font-mono outline-none"
            >
          </div>

          <div class="bg-emerald-500/10 p-3 rounded-xl border border-emerald-500/30 text-center">
            <span class="text-[10px] text-emerald-400 uppercase font-bold block">Tu Ganancia Neta:</span>
            <span class="text-xl font-black text-emerald-400">+${{ resellerPackageCalc.profit.toLocaleString() }} ARS</span>
            <span class="text-[10px] text-slate-400 block font-mono font-bold text-emerald-300">({{ resellerPackageCalc.discount }}% descuento cliente)</span>
          </div>
        </div>

        <div class="flex justify-end pt-2">
          <button 
            type="submit" 
            class="bg-gradient-to-r from-pink-500 to-purple-600 hover:from-pink-400 hover:to-purple-500 text-white px-8 py-3.5 font-black rounded-xl transition-all shadow-lg shadow-pink-500/25 text-sm flex items-center gap-2"
          >
            <span>🚀 Publicar Mi Paquete & Vender</span>
          </button>
        </div>
      </form>

      <!-- CATÁLOGO DE COMBOS DISPONIBLES CON BOTÓN PARA GENERAR CANVA & COPY -->
      <div class="bg-slate-900/60 p-6 sm:p-8 rounded-3xl border border-slate-800 backdrop-blur-md space-y-6">
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-800 pb-4">
          <div>
            <h3 class="text-xl font-black text-white">Combos Disponibles para Vender & Promocionar</h3>
            <p class="text-xs text-slate-400">Haz clic en "🎨 Generar Flyer & Copy" en cualquier paquete para generar automáticamente el arte en Canva y los textos de redes sociales.</p>
          </div>
          <span class="text-xs font-mono text-slate-400">{{ resellerStore.myPackages.length }} combos activos</span>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <div 
            v-for="pkg in resellerStore.myPackages" 
            :key="pkg.id"
            class="bg-[#020617] rounded-2xl border border-slate-800 hover:border-pink-500/40 p-5 flex flex-col justify-between space-y-4 transition-all shadow-lg group"
          >
            <div class="space-y-3">
              <div class="flex justify-between items-start gap-2">
                <span class="text-[10px] font-black uppercase tracking-wider bg-pink-500/20 text-pink-300 border border-pink-500/30 px-2.5 py-0.5 rounded-full">
                  {{ pkg.badge }}
                </span>
                <span :class="[
                  'text-[10px] font-bold px-2 py-0.5 rounded border font-mono',
                  pkg.createdBy === 'provider' ? 'bg-sky-500/10 text-sky-400 border-sky-500/20' : 'bg-pink-500/10 text-pink-400 border-pink-500/20'
                ]">
                  {{ pkg.createdBy === 'provider' ? 'Oficial Proveedor' : 'Tu Combo Personalizado' }}
                </span>
              </div>

              <div>
                <h4 class="font-bold text-white text-base group-hover:text-pink-300 transition-colors">{{ pkg.title }}</h4>
                <p class="text-xs text-slate-400 mt-1 line-clamp-2">{{ pkg.description }}</p>
              </div>

              <!-- Cuentas Incluidas -->
              <div class="bg-slate-900/60 p-3 rounded-xl border border-slate-800/80 space-y-1.5">
                <span class="text-[10px] uppercase font-bold text-slate-400 block">Cuentas Incluidas:</span>
                <div v-for="(s, sIdx) in pkg.services" :key="sIdx" class="flex justify-between items-center text-xs">
                  <span class="text-slate-200 font-semibold">{{ s.platform }} ({{ s.planLabel }})</span>
                  <span class="text-xs text-slate-300 font-mono font-bold">${{ Number(s.regularPrice || 0).toLocaleString('es-AR') }}</span>
                </div>
              </div>

              <!-- Resumen Financiero para el Revendedor -->
              <div class="bg-slate-950 p-3.5 rounded-xl border border-slate-800/80 space-y-2 text-xs">
                <div class="flex justify-between items-start">
                  <div>
                    <span class="text-[10px] text-slate-400 uppercase font-bold block">PVP Sugerido Venta:</span>
                    <span class="text-base font-black text-white font-mono">${{ Number(pkg.promoPrice || 0).toLocaleString('es-AR') }} ARS</span>
                    <span v-if="Number(pkg.originalPrice) > Number(pkg.promoPrice)" class="text-[10px] text-slate-400 line-through block font-mono">
                      Precio Lista (Antes): ${{ Number(pkg.originalPrice).toLocaleString('es-AR') }} ARS
                    </span>
                    <span v-if="Number(pkg.originalPrice) > Number(pkg.promoPrice)" class="text-[9px] text-emerald-400 font-bold block font-mono">
                      -{{ pkg.discountPercent || Math.round(((pkg.originalPrice - pkg.promoPrice) / pkg.originalPrice) * 100) }}% Ahorro
                    </span>
                  </div>
                  <div class="text-right bg-emerald-500/10 px-2.5 py-1.5 rounded-lg border border-emerald-500/20">
                    <span class="text-[10px] text-emerald-400 uppercase font-bold block">Gana Revendedor:</span>
                    <span class="text-sm font-black text-emerald-400 font-mono">+${{ Number(pkg.resellerProfit || 0).toLocaleString('es-AR') }} ARS</span>
                  </div>
                </div>

                <div class="flex justify-between items-center pt-2 border-t border-slate-800/60 text-[10px] font-mono">
                  <span class="text-purple-300 font-bold">Tu Costo Mayorista: ${{ Number(pkg.resellerCost || pkg.providerCost || 0).toLocaleString('es-AR') }} ARS</span>
                  <span class="text-pink-300 font-semibold">⏱️ {{ pkg.durationDays || 30 }} Días</span>
                </div>

                <!-- 💰 Ajuste por Dinero Disponible en Billetera para DISTRIBUIDORES -->
                <div class="p-2.5 rounded-xl border text-[11px] space-y-1.5 font-mono" :class="[
                  Number(resellerStore.wallet || 0) >= Number(pkg.resellerCost || pkg.providerCost || 0)
                    ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                    : Number(resellerStore.wallet || 0) > 0
                      ? 'bg-amber-950/40 border-amber-500/40 text-amber-300'
                      : 'bg-slate-900/60 border-slate-800 text-slate-400'
                ]">
                  <div class="flex justify-between items-center">
                    <span class="text-[9px] uppercase font-bold tracking-wider">
                      💰 Dinero en Billetera:
                    </span>
                    <span class="font-black">${{ Number(resellerStore.wallet || 0).toLocaleString('es-AR') }} ARS</span>
                  </div>

                  <div class="flex justify-between items-center pt-1 border-t border-current/20">
                    <span>A pagar con Billetera:</span>
                    <span class="font-black text-xs">
                      <template v-if="Number(resellerStore.wallet || 0) >= Number(pkg.resellerCost || pkg.providerCost || 0)">
                        $0 ARS <span class="text-[9px] uppercase font-black bg-emerald-500/20 text-emerald-300 px-1 py-0.5 rounded ml-1">100% Cubierto</span>
                      </template>
                      <template v-else-if="Number(resellerStore.wallet || 0) > 0">
                        ${{ (Number(pkg.resellerCost || pkg.providerCost || 0) - Number(resellerStore.wallet || 0)).toLocaleString('es-AR') }} ARS
                        <span class="text-[8px] uppercase font-black bg-amber-500/20 text-amber-300 px-1 py-0.5 rounded ml-1">Aplicas ${{ Number(resellerStore.wallet).toLocaleString('es-AR') }}</span>
                      </template>
                      <template v-else>
                        ${{ Number(pkg.resellerCost || pkg.providerCost || 0).toLocaleString('es-AR') }} ARS
                      </template>
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Botones de Acción -->
            <div class="space-y-2 pt-2 border-t border-slate-800">
              <button 
                type="button"
                @click="openManualPurchaseForPackage(pkg)"
                class="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs py-2.5 px-4 rounded-xl transition-all shadow-md flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
              >
                <span>⚡</span>
                <span v-if="Number(resellerStore.wallet || 0) >= Number(pkg.resellerCost || pkg.providerCost || 0)">Despachar con Billetera (100% Cubierto)</span>
                <span v-else-if="Number(resellerStore.wallet || 0) > 0">Despachar (Aplicar Saldo Billetera)</span>
                <span v-else>Pedir Combo al Proveedor (${{ Number(pkg.resellerCost || pkg.providerCost || 0).toLocaleString('es-AR') }})</span>
              </button>

              <button 
                @click="loadPackageToMarketing(pkg)"
                class="w-full bg-gradient-to-r from-pink-500 to-purple-600 hover:from-pink-400 hover:to-purple-500 text-white font-black text-xs py-2 px-4 rounded-xl transition-all shadow flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>🎨 Generar Flyer & Copy en Marketing</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Pestaña Pedidos Físicos y Comisiones para el Revendedor -->
    <div v-else-if="tab === 'physical_orders'" class="space-y-6 animate-in fade-in duration-300">
      <!-- Métricas de Comisiones Físicas -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="p-5 rounded-2xl bg-gradient-to-br from-slate-900 to-amber-950/40 border border-amber-500/30">
          <p class="text-xs font-semibold text-amber-400 uppercase tracking-wider">Pedidos Físicos Totales</p>
          <p class="text-3xl font-black text-white mt-1">{{ resellerStore.myPhysicalOrders.length }}</p>
          <span class="text-[11px] text-slate-400 mt-1 block">Asignados a tu ID: {{ currentResellerId }}</span>
        </div>

        <div class="p-5 rounded-2xl bg-gradient-to-br from-slate-900 to-blue-950/40 border border-blue-500/30">
          <p class="text-xs font-semibold text-blue-400 uppercase tracking-wider">Pendientes / En Asesoría</p>
          <p class="text-3xl font-black text-amber-300 mt-1">{{ resellerStore.myPendingPhysicalOrders.length + resellerStore.myReceivedPhysicalOrders.length }}</p>
          <span class="text-[11px] text-slate-400 mt-1 block">{{ resellerStore.myPendingPhysicalOrders.length }} pendientes • {{ resellerStore.myReceivedPhysicalOrders.length }} en contacto</span>
        </div>

        <div class="p-5 rounded-2xl bg-gradient-to-br from-slate-900 to-emerald-950/40 border border-emerald-500/30">
          <p class="text-xs font-semibold text-emerald-400 uppercase tracking-wider">Comisiones Confirmadas (1% y 3%)</p>
          <p class="text-3xl font-black text-emerald-400 mt-1">+${{ resellerStore.myPhysicalCommissionsEarned.toLocaleString() }} <span class="text-xs font-normal text-slate-400">ARS</span></p>
          <span class="text-[11px] text-emerald-400/80 mt-1 block">Acreditadas en tu Billetera disponible</span>
        </div>
      </div>

      <!-- Explicativo de Fidelización & Reglas de Comisión -->
      <div class="bg-gradient-to-r from-amber-950/40 via-orange-950/30 to-slate-900 p-5 rounded-2xl border border-amber-500/30 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 shadow-xl">
        <div class="space-y-1">
          <div class="flex items-center gap-2">
            <span class="text-xs font-black uppercase tracking-wider bg-amber-400/20 text-amber-300 border border-amber-400/30 px-2 py-0.5 rounded">
              Reglas de Comisión Automática
            </span>
            <span class="text-xs text-slate-300">Catálogo Físico StreamePro</span>
          </div>
          <h4 class="text-base font-bold text-white">¿Cómo ganas comisiones con productos físicos?</h4>
          <p class="text-xs text-slate-300 max-w-2xl leading-relaxed">
            • <strong>1% de Comisión:</strong> Cuando tus clientes compran navegando en tu tienda general.<br>
            • <strong>3% de Comisión:</strong> Cuando compartes el enlace individual de un producto (<code>?ref={{ currentResellerId }}&prod=ID</code>).<br>
            • <strong>Flujo Seguro de Compra:</strong> El cliente registra el pedido como <strong>Pendiente</strong> sin transferir dinero previo. Al pasar a <strong>Recibido</strong>, un vendedor oficial lo contacta por WhatsApp para confirmar stock y datos de pago. Al momento de <strong>Confirmar la compra</strong> el Administrador, tu comisión se acredita automáticamente en tu Billetera como saldo a favor disponible.
          </p>
        </div>

        <button 
          @click="showWalletModal = true"
          class="bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs px-5 py-3 rounded-xl transition-all shadow flex items-center gap-2 shrink-0"
        >
          <span>💳 Ver Saldo en Billetera (${{ resellerStore.wallet }} ARS)</span>
        </button>
      </div>

      <!-- Lista de Pedidos Físicos Registrados -->
      <div class="bg-slate-900/60 rounded-3xl border border-slate-800 p-6 backdrop-blur-md space-y-4">
        <div class="flex justify-between items-center border-b border-slate-800 pb-3">
          <h3 class="text-lg font-black text-white">Registro de Pedidos de tus Clientes</h3>
          <span class="text-xs font-mono text-slate-400">{{ resellerStore.myPhysicalOrders.length }} orden(es)</span>
        </div>

        <div v-if="resellerStore.myPhysicalOrders.length === 0" class="text-center py-12 text-slate-500 text-xs italic bg-slate-950 rounded-2xl border border-slate-800">
          No tienes pedidos de productos físicos registrados para este distribuidor aún. Comparte los productos con tu link para generar ventas al 3%.
        </div>

        <div v-else class="space-y-4">
          <div 
            v-for="order in resellerStore.myPhysicalOrders" 
            :key="order.id"
            class="bg-[#020617] rounded-2xl border border-slate-800 p-5 space-y-3 shadow-lg"
          >
            <div class="flex flex-wrap justify-between items-start gap-3 border-b border-slate-800 pb-3">
              <div>
                <div class="flex items-center gap-2">
                  <span class="text-xs font-mono font-bold text-amber-400 bg-amber-400/10 px-2 py-0.5 rounded border border-amber-400/30">
                    {{ order.id }}
                  </span>
                  <h4 class="font-bold text-white text-sm">{{ order.customerName }} ({{ order.customerNumber }})</h4>
                  <span class="text-xs text-slate-400 font-mono">{{ order.createdAt }}</span>
                </div>
                <div class="text-xs text-slate-400 mt-1 flex flex-wrap items-center gap-3">
                  <span>N° Pedido: <strong class="text-amber-400 font-mono">{{ order.customerNumber || order.id }}</strong></span>
                  <span class="text-slate-600">•</span>
                  <span>Origen: <span :class="order.source === 'shared_url' ? 'text-emerald-400 font-bold' : 'text-blue-300'">{{ order.source === 'shared_url' ? '🔗 Link Compartido (3%)' : '🛍️ Tienda (1%)' }}</span></span>
                  <span class="text-slate-600">•</span>
                  <span class="text-emerald-400 font-bold font-mono">Comisión: +${{ (order.commissionAmount || 0).toLocaleString() }} ARS</span>
                </div>
              </div>

              <div class="flex items-center gap-2">
                <button 
                  v-if="order.hasReceipt || order.receiptStatus === 'pending_verification'"
                  @click="openReceiptViewer(order)"
                  class="text-[11px] bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 px-3 py-1 rounded-xl font-mono font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-sm animate-pulse"
                  title="Ver comprobante adjunto en mini nube (JPG/PDF)"
                >
                  <span>☁️</span>
                  <span>Ver Comprobante ({{ order.receiptFileType === 'application/pdf' ? 'PDF' : 'JPG' }})</span>
                </button>
                <span v-else-if="order.receiptStatus === 'verified_and_purged'" class="text-[11px] bg-slate-800/80 text-slate-400 border border-slate-700 px-3 py-1 rounded-xl font-mono flex items-center gap-1">
                  <span>✓</span> Comprobante depurado
                </span>

                <span :class="[
                  'text-xs font-bold px-3 py-1 rounded-full border flex items-center gap-1.5',
                  (order.status === 'Confirmado' || order.status === 'Aprobado') ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' :
                  order.status === 'Recibido' ? 'bg-sky-500/15 text-sky-400 border-sky-500/30 animate-pulse' :
                  order.status === 'Cancelado' ? 'bg-red-500/15 text-red-400 border-red-500/30' :
                  'bg-amber-500/15 text-amber-300 border-amber-500/30 animate-pulse'
                ]">
                  <span :class="[
                    'w-1.5 h-1.5 rounded-full',
                    (order.status === 'Confirmado' || order.status === 'Aprobado') ? 'bg-emerald-400' :
                    order.status === 'Recibido' ? 'bg-sky-400' :
                    order.status === 'Cancelado' ? 'bg-red-400' :
                    'bg-amber-400'
                  ]"></span>
                  {{ 
                    (order.status === 'Confirmado' || order.status === 'Aprobado') ? 'Confirmado (Comisión en Billetera)' :
                    order.status === 'Recibido' ? 'Recibido (Vendedor Contactando)' :
                    order.status === 'Cancelado' ? 'Cancelado' :
                    'Pendiente'
                  }}
                </span>
              </div>
            </div>

            <!-- Explicación del Estado del Pedido para el Revendedor -->
            <div v-if="order.status === 'Pendiente'" class="bg-amber-500/10 border border-amber-500/20 p-2.5 rounded-xl text-xs text-amber-300 flex items-center gap-2">
              <span>⏳</span>
              <span><strong>Estado PENDIENTE:</strong> El cliente registró sus datos pero NO transfirió dinero. Al pasar a <strong>Recibido</strong>, un vendedor oficial lo contactará por WhatsApp para validar stock y coordinar.</span>
            </div>
            <div v-else-if="order.status === 'Recibido'" class="bg-sky-500/10 border border-sky-500/20 p-2.5 rounded-xl text-xs text-sky-300 flex items-center gap-2">
              <span>📞</span>
              <span><strong>Estado RECIBIDO:</strong> Un vendedor oficial de la tienda física se comunicará con el cliente para asesorarlo. Cuando el Administrador confirme la compra, tu comisión se sumará a tu billetera.</span>
            </div>
            <div v-else-if="order.status === 'Confirmado' || order.status === 'Aprobado'" class="bg-emerald-500/10 border border-emerald-500/20 p-2.5 rounded-xl text-xs text-emerald-300 flex items-center gap-2">
              <span>✅</span>
              <span><strong>Compra CONFIRMADA:</strong> Administrador confirmó la compra. Tu comisión de +${{ order.commissionAmount.toLocaleString() }} ARS ya está acreditada en tu billetera como saldo a favor disponible.</span>
            </div>

            <!-- Items -->
            <div class="space-y-2">
              <div v-for="(pItem, idx) in order.items" :key="idx" class="flex items-center gap-3 bg-slate-900/60 p-2.5 rounded-xl border border-slate-800">
                <img v-if="pItem.image" :src="pItem.image" :alt="pItem.name" class="w-10 h-10 object-contain bg-white rounded p-1 shrink-0">
                <div class="flex-1 min-w-0 text-xs">
                  <div class="font-bold text-white truncate">{{ pItem.name }}</div>
                  <div class="text-slate-400 text-[11px]">
                    {{ pItem.quantity }} un. · ${{ pItem.priceNumeric ? pItem.priceNumeric.toLocaleString() : pItem.price }} ARS
                  </div>
                </div>
              </div>
            </div>

            <!-- Resumen Financiero del Pedido -->
            <div class="bg-slate-950 p-3 rounded-xl border border-slate-800/80 flex flex-wrap justify-between items-center gap-3 text-xs">
              <div class="text-slate-300">
                Dirección: <strong class="text-white">{{ order.shippingAddress }}</strong>
              </div>
              <div class="flex items-center gap-4">
                <div>
                  <span class="text-[10px] text-slate-400 uppercase block">Total Pedido:</span>
                  <span class="text-sm font-bold text-white">${{ order.totalAmount.toLocaleString() }} ARS</span>
                </div>
                <div class="bg-emerald-500/10 px-3 py-1 rounded-lg border border-emerald-500/20 text-right">
                  <span class="text-[10px] text-emerald-400 uppercase font-bold block">Tu Comisión ({{ order.commissionRate * 100 }}%):</span>
                  <span class="text-sm font-black text-emerald-400">+${{ order.commissionAmount.toLocaleString() }} ARS</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- SECCIÓN EXCLUSIVA PARA EL REVENDEDOR: CATÁLOGO FÍSICO CON DESGLOSE DE GANANCIAS (1% vs 3%) -->
      <div class="bg-slate-900/60 rounded-3xl border border-slate-800 p-6 backdrop-blur-md space-y-6">
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-800 pb-4">
          <div>
            <div class="flex items-center gap-2">
              <span class="text-xs font-black uppercase tracking-wider bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded">
                Solo Visible para Distribuidores
              </span>
              <span :class="['text-xs font-mono font-bold px-2 py-0.5 rounded border', adminStore.isPhysicalStoreVisible ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30']">{{ adminStore.isPhysicalStoreVisible ? '🟢 Tienda & Flyers Físicos: Activa' : '🟡 Tienda & Flyers Físicos: Pausada por Proveedor' }}</span>
              <span class="text-xs font-mono text-slate-400">Total: {{ adminStore.physicalProducts.length }} productos</span>
            </div>
            <h3 class="text-xl font-black text-white mt-1">Calculadora de Ganancias & Generador de Links Directos</h3>
            <p class="text-xs text-slate-400">
              Visualiza tu ganancia exacta por producto y obtén tus links de afiliado. Recuerda: <strong>1%</strong> si compran desde tu tienda general y <strong>3%</strong> si compran desde tu link compartido.
            </p>
          </div>
        </div>

        <!-- Filtros y Buscador para el Revendedor -->
        <div class="flex flex-col sm:flex-row gap-3">
          <div class="relative flex-1">
            <input 
              v-model="physicalSearchQuery" 
              type="text" 
              placeholder="Buscar producto por nombre o modelo..."
              class="w-full bg-[#020617] border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white placeholder-slate-500 outline-none focus:border-brand-accent transition-colors"
            >
            <span class="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 text-xs">🔍</span>
          </div>

          <select 
            v-model="physicalCatFilter"
            class="bg-[#020617] border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white outline-none focus:border-brand-accent transition-colors font-medium cursor-pointer"
          >
            <option value="All">Todas las Categorías ({{ adminStore.physicalCategories.length }})</option>
            <option v-for="cat in adminStore.physicalCategories" :key="cat.id" :value="cat.id">
              {{ cat.name }}
            </option>
          </select>
        </div>

        <!-- Grid de Productos con Desglose de Ganancia 1% vs 3% -->
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 max-h-[600px] overflow-y-auto pr-1 custom-scrollbar">
          <div 
            v-for="prod in filteredPhysicalProductsForReseller.slice(0, 48)" 
            :key="prod.id"
            class="bg-[#020617] border border-slate-800/90 rounded-2xl p-4 flex flex-col justify-between space-y-3 hover:border-slate-700 transition-all shadow-md"
          >
            <div class="flex gap-3.5 items-center">
              <div 
                @click="openProductUrlPreviewModal(prod)"
                class="w-24 h-24 sm:w-28 sm:h-28 bg-white rounded-2xl p-2 shrink-0 flex items-center justify-center shadow-lg border border-slate-200/20 cursor-pointer group hover:ring-2 hover:ring-brand-accent transition-all relative overflow-hidden"
                title="Clic para previsualizar producto en grande"
              >
                <img :src="prod.image" :alt="prod.name" class="max-h-full max-w-full object-contain group-hover:scale-110 transition-transform duration-300">
                <span class="absolute bottom-1 right-1 bg-black/60 text-white rounded p-0.5 text-[9px] opacity-0 group-hover:opacity-100 transition-opacity">🔍</span>
              </div>
              <div class="flex-1 min-w-0">
                <h4 
                  @click="openProductUrlPreviewModal(prod)"
                  class="font-black text-white text-xs sm:text-sm line-clamp-2 hover:text-brand-accent cursor-pointer transition-colors" 
                  :title="prod.name"
                >
                  {{ prod.name }}
                </h4>
                <div class="text-sm font-black text-amber-400 mt-1">${{ prod.price }}</div>
                <div class="text-[10px] text-slate-400 font-mono mt-0.5">ID: #{{ prod.id }}</div>
              </div>
            </div>

            <!-- Tabla de Comisiones para el Revendedor -->
            <div class="grid grid-cols-2 gap-2 text-center text-xs bg-slate-900/80 p-2.5 rounded-xl border border-slate-800">
              <div class="border-r border-slate-800 pr-1">
                <span class="text-[10px] uppercase font-bold text-slate-400 block">Tienda (1%)</span>
                <span class="text-xs font-black text-blue-300 font-mono">+${{ Math.round(prod.priceNumeric * 0.01).toLocaleString() }}</span>
              </div>
              <div class="pl-1">
                <span class="text-[10px] uppercase font-black text-emerald-400 block">Link Directo (3%)</span>
                <span class="text-xs font-black text-emerald-400 font-mono">+${{ Math.round(prod.priceNumeric * 0.03).toLocaleString() }}</span>
              </div>
            </div>

            <!-- Acciones de Difusión con 3% de Ganancia -->
            <div class="flex gap-1.5 pt-1">
              <button 
                @click="copyResellerProduct3PercentLink(prod)"
                class="flex-1 bg-emerald-500/15 hover:bg-emerald-500 text-emerald-300 hover:text-slate-950 text-[11px] font-black py-2 rounded-xl border border-emerald-500/30 transition-all flex items-center justify-center gap-1"
                title="Copiar enlace preferencial de 3% de comisión"
              >
                <span>🔗 Link 3%</span>
              </button>
              <button 
                @click="openProductUrlPreviewModal(prod)"
                class="bg-sky-500/20 hover:bg-sky-500 text-sky-300 hover:text-slate-950 text-[11px] font-bold px-2.5 py-2 rounded-xl border border-sky-500/30 transition-all flex items-center justify-center gap-1 shadow-sm"
                title="Previsualizar URL de este producto (Ver cómo lo ve el cliente)"
              >
                <span>👁️ Ver</span>
              </button>
              <button 
                v-if="adminStore.isStoreVisible && adminStore.isPhysicalStoreVisible"
                @click="openResellerSharePlaque(prod)"
                class="bg-indigo-500/20 hover:bg-indigo-500 text-indigo-200 hover:text-white text-[11px] font-bold px-2.5 py-2 rounded-xl border border-indigo-500/30 transition-all flex items-center justify-center gap-1 shadow cursor-pointer"
                title="Compartir placa con tu logo sobre la foto del producto"
              >
                <span>📤 Placa</span>
              </button>
              <button 
                v-if="adminStore.isStoreVisible && adminStore.isPhysicalStoreVisible"
                @click="openFlyerForProduct(prod)"
                class="bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-slate-950 text-[11px] font-bold px-2.5 py-2 rounded-xl border border-amber-500/30 transition-all flex items-center justify-center gap-1 shadow cursor-pointer"
                title="Crear Flyer publicitario HD multi-formato"
              >
                <span>🎨 Flyer</span>
              </button>
              <button 
                @click="shareResellerProductWhatsApp(prod)"
                class="bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold px-2 py-2 rounded-xl transition-all shadow flex items-center justify-center"
                title="Compartir directo a WhatsApp"
              >
                <span>📲</span>
              </button>
            </div>

            <!-- Barra Rápida de Previsualización de URL -->
            <div class="bg-slate-950/80 px-2 py-1 rounded-xl border border-slate-800/80 flex items-center justify-between gap-1 text-[10px] mt-1">
              <span class="text-slate-400 font-mono truncate" :title="getProductReferralUrl(prod)">
                streamepro.me/?ref={{ currentResellerId }}&prod={{ prod.id }}
              </span>
              <button 
                @click="openProductInNewTab(prod)" 
                class="text-sky-400 hover:text-sky-300 shrink-0 font-bold px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 hover:border-sky-500/30 transition text-[9px]"
                title="Abrir tienda en vivo con este producto"
              >
                Abrir ↗
              </button>
            </div>
          </div>
        </div>
        <p class="text-[11px] text-slate-500 text-center italic">Mostrando hasta 48 productos coincidentes. Usa el buscador o filtro de categorías para encontrar cualquier artículo del catálogo de 364 productos.</p>
      </div>
    </div>

    <!-- Pestaña Marketing & Generador de Copy Pro -->
    <div v-else-if="tab === 'marketing'" class="space-y-8 animate-in fade-in duration-300">
      
      <!-- HERO MARKETING Y ENLACE DE TIENDA -->
      <div class="bg-gradient-to-r from-indigo-950/60 via-purple-950/40 to-slate-900 p-6 rounded-3xl border border-indigo-500/30 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div class="flex items-center gap-2">
            <span class="text-xs font-bold uppercase tracking-wider bg-brand-accent/20 text-brand-accent px-2.5 py-0.5 rounded-full">
              Herramientas de Venta Pro
            </span>
            <span class="text-xs font-mono text-slate-400">Distribuidor: {{ currentResellerId }}</span>
          </div>
          <h3 class="text-2xl font-black text-white mt-1">Generador de Ofertas & Copys para Redes Sociales</h3>
          <p class="text-xs text-slate-300 mt-1">Comparte textos persuasivos y flyers listos para captar clientes en Instagram, TikTok, WhatsApp y Facebook.</p>
        </div>
        
        <div class="flex flex-wrap gap-2">
          <button 
            type="button"
            @click="openMarketingBrandPlaque"
            class="bg-indigo-500/25 hover:bg-indigo-500 text-indigo-100 hover:text-white border border-indigo-400/40 font-black text-xs px-3.5 py-2.5 rounded-xl transition-all shadow flex items-center gap-1.5 cursor-pointer"
          >
            <span>📤 Placa con Logo</span>
          </button>
          <button 
            type="button"
            @click="openMarketingFullStudio"
            class="bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-slate-950 border border-amber-400/40 font-black text-xs px-3.5 py-2.5 rounded-xl transition-all shadow flex items-center gap-1.5 cursor-pointer"
          >
            <span>🎨 Estudio Flyers HD</span>
          </button>
          <button 
            type="button"
            @click="openReelsStudio(null)"
            class="bg-gradient-to-r from-pink-500 to-purple-600 hover:from-pink-400 hover:to-purple-500 text-white font-black text-xs px-3.5 py-2.5 rounded-xl transition-all shadow-md shadow-pink-500/20 flex items-center gap-1.5 cursor-pointer"
          >
            <span>🎬 Reel / Story 9:16</span>
          </button>
          <button 
            type="button"
            @click="copyAffiliateLink" 
            class="bg-brand-accent text-slate-950 font-black text-xs px-4 py-2.5 rounded-xl hover:bg-sky-400 transition-all shadow flex items-center gap-1.5 cursor-pointer"
          >
            <span>📋 Copiar Mi Link</span>
          </button>
        </div>
      </div>

      <!-- BLOQUE SORTEOS ACTIVOS CON TU CÓDIGO AFILIADO -->
      <div v-if="activeResellerGiveaways.length > 0" class="bg-gradient-to-br from-amber-950/35 via-slate-900 to-rose-950/30 p-6 rounded-3xl border border-amber-500/35 space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-500/20 pb-3">
          <div>
            <h4 class="text-base sm:text-lg font-black text-white flex items-center gap-2">
              <span>🎉 Sorteos Oficiales Activos con tu Enlace Afiliado</span>
              <span class="bg-amber-500/20 text-amber-300 text-[10px] px-2 py-0.5 rounded-full font-mono border border-amber-500/30">
                {{ activeResellerGiveaways.length }} activos
              </span>
            </h4>
            <p class="text-xs text-slate-300 mt-0.5">
              Atrae clientes con los sorteos oficiales de la tienda. Todo comprador que ingrese con tu enlace ?ref={{ currentResellerId }} acredita tu comisión automáticamente.
            </p>
          </div>
          <div class="flex flex-wrap gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 shrink-0">
            <button
              v-for="ch in ['whatsapp', 'instagram', 'tiktok', 'telegram']"
              :key="ch"
              type="button"
              @click="resellerGiveawayChannel = ch"
              :class="['px-2.5 py-1 rounded-lg text-[10px] font-black uppercase cursor-pointer', resellerGiveawayChannel === ch ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-white']"
            >
              {{ ch }}
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div v-for="g in activeResellerGiveaways" :key="g.id" class="bg-slate-950/90 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between gap-3 text-xs">
            <div>
              <strong class="text-white text-sm block">{{ g.title }}</strong>
              <span class="text-amber-300 font-bold block mt-0.5">🏆 {{ g.prizeTitle }}</span>
              <span class="text-[11px] text-slate-400 font-mono block mt-1 truncate">{{ getResellerGiveawayUrl(g) }}</span>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" @click="copyResellerGiveawayPost(g)" class="flex-1 py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 font-bold cursor-pointer">
                📋 Copiar Copy ({{ resellerGiveawayChannel }})
              </button>
              <button type="button" @click="shareResellerGiveawayWhatsApp(g)" class="py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black cursor-pointer">
                📲 WhatsApp
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- SELECTOR DE MODO: COMBO / PAQUETE PROMOCIONAL VS SERVICIO INDIVIDUAL -->
      <div class="flex flex-wrap items-center justify-between gap-4 bg-slate-900/60 p-3 rounded-2xl border border-slate-800">
        <div class="flex flex-wrap gap-2">
          <button 
            type="button"
            @click="marketingMode = 'package'" 
            :class="['px-6 py-2.5 rounded-xl text-xs font-black transition-all flex items-center gap-2', marketingMode === 'package' ? 'bg-gradient-to-r from-purple-500 via-pink-500 to-rose-500 text-white shadow-lg shadow-pink-500/20' : 'text-slate-400 hover:text-white']"
          >
            <span>🎁</span>
            <span>Promoción de Combo / Paquete</span>
            <span class="bg-black/40 text-[10px] px-2 py-0.5 rounded-full font-mono text-pink-300">Recomendado</span>
          </button>

          <button 
            type="button"
            @click="marketingMode = 'single'" 
            :class="['px-6 py-2.5 rounded-xl text-xs font-black transition-all flex items-center gap-2', marketingMode === 'single' ? 'bg-brand-accent text-slate-950 shadow-lg shadow-sky-500/20' : 'text-slate-400 hover:text-white']"
          >
            <span>🎬</span>
            <span>Servicio Individual</span>
          </button>
        </div>

        <!-- Selector de Paquete cargado -->
        <div v-if="marketingMode === 'package'" class="flex items-center gap-2 pr-2">
          <span class="text-xs text-slate-400 font-bold">Cargar Combo Existente:</span>
          <select 
            v-model="selectedMarketingPackageId" 
            class="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-pink-300 font-bold outline-none"
          >
            <option v-for="p in resellerStore.myPackages" :key="p.id" :value="p.id">
              [{{ p.id }}] {{ p.title }} (${{ p.promoPrice }} ARS)
            </option>
          </select>
        </div>
      </div>

      <!-- SECCIÓN 1: GENERADOR DE TEXTOS ATRACTIVOS PARA REDES SOCIALES -->
      <div class="bg-slate-900/60 p-6 sm:p-8 rounded-3xl border border-slate-800 backdrop-blur-md space-y-6">
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-800 pb-4">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-purple-500/15 border border-purple-500/30 text-purple-400 flex items-center justify-center text-xl">
              ✍️
            </div>
            <div>
              <h4 class="text-lg font-black text-white">Generador de Copy Persuasivo para Redes Sociales</h4>
              <p class="text-xs text-slate-400">
                {{ marketingMode === 'package' ? 'El texto se adapta automáticamente a todas las cuentas que agregues a la promoción.' : 'Selecciona el canal, producto y tono para generar un texto irresistible con tus enlaces y precios.' }}
              </p>
            </div>
          </div>
          
          <!-- Selector de Red Social -->
          <div class="flex flex-wrap gap-1 bg-slate-950 p-1.5 rounded-xl border border-slate-800">
            <button 
              @click="socialNetwork = 'whatsapp'" 
              :class="['px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5', socialNetwork === 'whatsapp' ? 'bg-emerald-600 text-white font-black shadow' : 'text-slate-400 hover:text-white']"
            >
              <span>🟢 WhatsApp</span>
            </button>
            <button 
              @click="socialNetwork = 'instagram'" 
              :class="['px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5', socialNetwork === 'instagram' ? 'bg-pink-600 text-white font-black shadow' : 'text-slate-400 hover:text-white']"
            >
              <span>📸 Instagram</span>
            </button>
            <button 
              @click="socialNetwork = 'tiktok'" 
              :class="['px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5', socialNetwork === 'tiktok' ? 'bg-cyan-600 text-white font-black shadow' : 'text-slate-400 hover:text-white']"
            >
              <span>🎵 TikTok</span>
            </button>
            <button 
              @click="socialNetwork = 'facebook'" 
              :class="['px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5', socialNetwork === 'facebook' ? 'bg-blue-600 text-white font-black shadow' : 'text-slate-400 hover:text-white']"
            >
              <span>🔵 Facebook</span>
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <!-- Controles de Configuración del Copy -->
          <div class="space-y-4 bg-slate-950/70 p-5 rounded-2xl border border-slate-800 text-xs">
            
            <!-- MODO PAQUETE / COMBO -->
            <div v-if="marketingMode === 'package'" class="space-y-3">
              <div>
                <label class="block font-bold text-slate-400 uppercase tracking-wider mb-1">Título del Combo</label>
                <input v-model="comboMarketingData.title" type="text" class="w-full bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-white font-semibold outline-none focus:border-pink-500">
              </div>

              <div>
                <label class="block font-bold text-slate-400 uppercase tracking-wider mb-1.5">Cuentas Incluidas (Haz clic para sumar/quitar):</label>
                <div class="flex flex-wrap gap-1.5">
                  <button 
                    v-for="plat in MARKETING_STREAMING_PLATFORMS" 
                    :key="plat"
                    type="button"
                    @click="togglePlatformInComboMarketing(plat)"
                    :class="[
                      'px-2.5 py-1 rounded-lg font-bold text-[11px] border transition-all flex items-center gap-1',
                      comboMarketingData.services.some(s => s.platform === plat) 
                        ? 'bg-pink-500/20 text-pink-300 border-pink-500/40' 
                        : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-300'
                    ]"
                  >
                    <span>{{ comboMarketingData.services.some(s => s.platform === plat) ? '✓' : '+' }}</span>
                    <span>{{ plat }}</span>
                  </button>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label class="block font-bold text-slate-400 uppercase tracking-wider mb-1">Precio Promo</label>
                  <input v-model="comboMarketingData.promoPrice" type="number" step="100" class="w-full bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-pink-400 font-mono font-bold outline-none">
                </div>
                <div>
                  <label class="block font-bold text-slate-400 uppercase tracking-wider mb-1">Badge</label>
                  <input v-model="comboMarketingData.badge" type="text" class="w-full bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-white text-xs outline-none">
                </div>
              </div>
            </div>

            <!-- MODO INDIVIDUAL -->
            <div v-else class="space-y-3">
              <div>
                <label class="block font-bold text-slate-400 uppercase tracking-wider mb-1.5">Servicio / Plataforma</label>
                <select v-model="socialPlatform" class="w-full bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-white outline-none focus:border-brand-accent font-semibold">
                  <option value="Netflix">Netflix Premium 4K</option>
                  <option value="Max">Max Platino</option>
                  <option value="Spotify">Spotify Familiar</option>
                  <option value="Disney+">Disney+ Combo</option>
                  <option value="IPTV">IPTV MagisTV Pro</option>
                  <option value="Prime Video">Amazon Prime Video 4K</option>
                  <option value="YouTube Premium">YouTube Premium &amp; Music</option>
                  <option value="Canva Pro">Canva Pro (A tu correo)</option>
                </select>
              </div>

              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label class="block font-bold text-slate-400 uppercase tracking-wider mb-1.5">Pantallas</label>
                  <select v-model="promoScreens" class="w-full bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-white outline-none font-semibold">
                    <option :value="1">1 Pantalla</option>
                    <option :value="2">2 Pantallas</option>
                    <option :value="4">4 Pantallas (Familiar)</option>
                  </select>
                </div>
                <div>
                  <label class="block font-bold text-slate-400 uppercase tracking-wider mb-1.5">Precio Promo</label>
                  <input v-model="promoPrice" type="number" step="100" class="w-full bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-white font-mono font-bold outline-none">
                </div>
              </div>
            </div>

            <!-- Tono / Estilo del Copy -->
            <div>
              <label class="block font-bold text-slate-400 uppercase tracking-wider mb-1.5">Tono / Estilo del Copy</label>
              <div class="grid grid-cols-3 gap-1.5">
                <button 
                  type="button" 
                  @click="promoTone = 'urgente'" 
                  :class="['p-2 rounded-xl text-center border font-bold text-[11px] transition-all', promoTone === 'urgente' ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' : 'bg-slate-900 border-slate-800 text-slate-400']"
                >
                  ⚡ Relámpago
                </button>
                <button 
                  type="button" 
                  @click="promoTone = 'vip'" 
                  :class="['p-2 rounded-xl text-center border font-bold text-[11px] transition-all', promoTone === 'vip' ? 'bg-purple-500/20 text-purple-300 border-purple-500/40' : 'bg-slate-900 border-slate-800 text-slate-400']"
                >
                  👑 Calidad VIP
                </button>
                <button 
                  type="button" 
                  @click="promoTone = 'ahorro'" 
                  :class="['p-2 rounded-xl text-center border font-bold text-[11px] transition-all', promoTone === 'ahorro' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' : 'bg-slate-900 border-slate-800 text-slate-400']"
                >
                  💰 Super Ahorro
                </button>
              </div>
            </div>

            <div class="pt-2 text-[11px] text-slate-400 bg-slate-900/60 p-3 rounded-xl border border-slate-800/80">
              💡 Incluye automáticamente tu enlace oficial con código de afiliado para acreditarte las ventas.
            </div>
          </div>

          <!-- Preview y Copiado del Copy Generado -->
          <div class="lg:col-span-2 flex flex-col justify-between bg-slate-950 p-5 rounded-2xl border border-slate-800 space-y-4">
            <div class="space-y-2">
              <div class="flex justify-between items-center border-b border-slate-800/80 pb-2">
                <span class="text-xs font-bold uppercase tracking-wider text-slate-400">Texto Generado para Publicar:</span>
                <span class="text-[11px] text-brand-accent font-mono">Formato {{ socialNetwork.toUpperCase() }}</span>
              </div>
              <textarea 
                :value="generatedSocialCopy" 
                readonly 
                rows="10" 
                class="w-full bg-slate-900/70 border border-slate-800 rounded-xl p-3.5 text-xs text-white font-mono leading-relaxed outline-none resize-none selection:bg-brand-accent selection:text-slate-950"
              ></textarea>
            </div>

            <div class="flex flex-wrap gap-3 pt-2">
              <button 
                type="button"
                @click="copyGeneratedSocialCopy" 
                class="bg-brand-accent hover:bg-sky-400 text-slate-950 text-xs font-black px-5 py-3 rounded-xl transition-all shadow flex items-center justify-center gap-2 flex-1"
              >
                <span>📋 Copiar Texto</span>
              </button>
              
              <button 
                type="button"
                @click="shareSocialPromoToWhatsApp" 
                class="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black px-5 py-3 rounded-xl transition-all shadow flex items-center justify-center gap-2 flex-1"
              >
                <span>📲 Publicar en WhatsApp</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- SECCIÓN 2: FLYERS Y PLANTILLAS DE CANVA (ADAPTATIVO SINGLE & COMBO) -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div class="bg-slate-900/60 p-8 rounded-3xl border border-slate-800 backdrop-blur-sm space-y-6">
          <div class="flex items-center justify-between">
            <h3 class="text-2xl font-black text-white">Laboratorio de Flyers Publicitarios</h3>
            <span class="text-[10px] font-bold uppercase tracking-wider bg-purple-500/20 text-purple-300 border border-purple-500/30 px-2 py-0.5 rounded">
              Estilo Canva HD
            </span>
          </div>
          
          <!-- CONTROLES FLYER COMBO -->
          <div v-if="marketingMode === 'package'" class="space-y-4">
            <div>
              <label class="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Título en Flyer</label>
              <input v-model="comboMarketingData.title" type="text" class="w-full bg-[#020617] border border-slate-800 rounded-xl p-3 text-white focus:border-pink-500 outline-none font-semibold">
            </div>

            <div>
              <label class="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Plataformas en Flyer (Toca para activar/desactivar)</label>
              <div class="flex flex-wrap gap-2">
                <button 
                  v-for="plat in MARKETING_STREAMING_PLATFORMS" 
                  :key="plat"
                  type="button"
                  @click="togglePlatformInComboMarketing(plat)"
                  :class="[
                    'px-3 py-1.5 rounded-xl font-bold text-xs border transition-all flex items-center gap-1.5',
                    comboMarketingData.services.some(s => s.platform === plat)
                      ? 'bg-pink-500/20 text-pink-300 border-pink-500/50 shadow-sm'
                      : 'bg-[#020617] border-slate-800 text-slate-500 hover:text-slate-300'
                  ]"
                >
                  <span>{{ comboMarketingData.services.some(s => s.platform === plat) ? '✓' : '+' }}</span>
                  <span>{{ plat }}</span>
                </button>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-4">
              <div>
                <label class="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Badge Promocional</label>
                <input v-model="comboMarketingData.badge" type="text" class="w-full bg-[#020617] border border-slate-800 rounded-xl p-3 text-white focus:border-pink-500 outline-none font-semibold text-xs">
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Precio Flyer Promo (ARS)</label>
                <input v-model="comboMarketingData.promoPrice" type="number" step="100" class="w-full bg-[#020617] border border-slate-800 rounded-xl p-3 text-pink-400 focus:border-pink-500 outline-none font-semibold text-lg font-mono">
              </div>
            </div>

            <!-- Acciones de Flyer -->
            <div class="space-y-2 pt-2">
              <button type="button" @click="downloadFlyer" class="w-full relative group overflow-hidden rounded-xl shadow-lg">
                <div class="absolute inset-0 bg-gradient-to-r from-pink-500 via-rose-500 to-purple-600 transition-all duration-300 group-hover:scale-105"></div>
                <div class="relative px-6 py-3.5 flex items-center justify-center gap-2 text-white font-black text-sm tracking-wide">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path></svg>
                  Descargar Flyer Combo PNG (HD)
                </div>
              </button>

              <div class="grid grid-cols-2 gap-2">
                <button 
                  type="button"
                  @click="shareFlyerOfferToWhatsApp" 
                  class="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black py-3 rounded-xl transition-all shadow flex items-center justify-center gap-1.5"
                >
                  <span>📲 Compartir a WhatsApp</span>
                </button>

                <a 
                  href="https://www.canva.com/templates/?query=streaming+bundle+promo" 
                  target="_blank" 
                  class="bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-xs font-black py-3 rounded-xl transition-all shadow flex items-center justify-center gap-1.5"
                >
                  <span>🎨 Abrir en Canva</span>
                </a>
              </div>
            </div>
          </div>

          <!-- CONTROLES FLYER INDIVIDUAL -->
          <div v-else class="space-y-4">
            <div>
              <label class="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Plataforma</label>
              <select v-model="selectedPlatform" class="w-full bg-[#020617] border border-slate-800 rounded-xl p-3 text-white focus:border-brand-accent outline-none font-semibold">
                <option value="Netflix">Netflix (Tema Rojo)</option>
                <option value="Max">Max (Tema Azul)</option>
                <option value="Spotify">Spotify (Tema Verde)</option>
                <option value="Disney+">Disney+ (Tema Celeste)</option>
                <option value="IPTV">IPTV (Tema Morado)</option>
                <option value="Prime Video">Prime Video (Tema Cyan)</option>
                <option value="YouTube Premium">YouTube Premium (Tema Carmesí)</option>
                <option value="Canva Pro">Canva Pro (Tema Violeta)</option>
              </select>
            </div>

            <div class="grid grid-cols-2 gap-4">
              <div>
                <label class="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Modalidad</label>
                <select v-model="devicesToPromo" class="w-full bg-[#020617] border border-slate-800 rounded-xl p-3 text-white focus:border-brand-accent outline-none font-semibold">
                  <option :value="1">1 Perfil</option>
                  <option :value="2">2 Dispositivos</option>
                  <option :value="4">4 Dispositivos (Familiar)</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Precio Flyer (ARS)</label>
                <input v-model="priceToShow" type="number" class="w-full bg-[#020617] border border-slate-800 rounded-xl p-3 text-white focus:border-brand-accent outline-none font-semibold text-lg">
              </div>
            </div>

            <!-- Acciones de Flyer -->
            <div class="space-y-2 pt-2">
              <button type="button" @click="downloadFlyer" class="w-full relative group overflow-hidden rounded-xl shadow-lg">
                <div class="absolute inset-0 bg-gradient-to-r from-brand-accent to-blue-600 transition-all duration-300 group-hover:scale-105"></div>
                <div class="relative px-6 py-3.5 flex items-center justify-center gap-2 text-white font-black text-sm tracking-wide">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path></svg>
                  Descargar Flyer PNG (HD)
                </div>
              </button>

              <div class="grid grid-cols-2 gap-2">
                <button 
                  type="button"
                  @click="shareFlyerOfferToWhatsApp" 
                  class="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black py-3 rounded-xl transition-all shadow flex items-center justify-center gap-1.5"
                >
                  <span>📲 Compartir a WhatsApp</span>
                </button>

                <a 
                  href="https://www.canva.com/templates/?query=streaming+netflix+promo" 
                  target="_blank" 
                  class="bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-xs font-black py-3 rounded-xl transition-all shadow flex items-center justify-center gap-1.5"
                >
                  <span>🎨 Editar en Canva</span>
                </a>
              </div>
            </div>
          </div>
        </div>
        
        <!-- Preview del Flyer Renderizado (HD) -->
        <div class="bg-slate-900/30 p-6 sm:p-8 rounded-3xl border border-slate-800/50 flex flex-col items-center justify-center min-h-[440px]">
          <p class="text-slate-500 mb-4 text-xs font-bold tracking-widest uppercase">
            {{ marketingMode === 'package' ? 'Vista Previa Flyer Combo (Canva HD)' : 'Vista Previa Flyer Individual (Canva HD)' }}
          </p>
          
          <!-- FLYER COMBO RENDERIZADO -->
          <div 
            v-if="marketingMode === 'package'"
            ref="comboFlyerRef" 
            class="w-[330px] min-h-[430px] rounded-3xl flex flex-col justify-between p-6 shadow-2xl relative overflow-hidden transition-all duration-500 bg-gradient-to-b from-[#0b0f19] via-[#1e1b4b] to-[#020617] border border-pink-500/40 text-white"
          >
            <!-- Efectos de fondo Canvas -->
            <div class="absolute -top-12 -right-12 w-36 h-36 bg-pink-500/25 rounded-full blur-3xl pointer-events-none"></div>
            <div class="absolute -bottom-12 -left-12 w-36 h-36 bg-purple-500/25 rounded-full blur-3xl pointer-events-none"></div>
            <div class="absolute inset-0 opacity-15 bg-[url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI4IiBoZWlnaHQ9IjgiPgo8cmVjdCB3aWR0aD0iOCIgaGVpZ2h0PSI4IiBmaWxsPSIjZmZmIj48L3JlY3Q+CjxwYXRoIGQ9Ik0wIDBMOCA4Wk04IDBMMCA4WiIgc3Ryb2tlPSIjMDAwIiBzdHJva2Utd2lkdGg9IjEiPjwvcGF0aD4KPC9zdmc+')] mix-blend-overlay pointer-events-none"></div>

            <!-- Cabecera y Badge -->
            <div class="relative z-10 text-center w-full space-y-1.5">
              <span class="inline-block text-[10px] font-black uppercase tracking-widest bg-gradient-to-r from-pink-500 via-rose-500 to-purple-600 px-3.5 py-1 rounded-full shadow-lg border border-white/20">
                {{ comboMarketingData.badge || '🔥 OFERTA EXCLUSIVA' }}
              </span>
              <h2 class="font-black text-2xl tracking-tight uppercase drop-shadow-xl text-white leading-tight">
                {{ comboMarketingData.title }}
              </h2>
              <p class="text-[10px] font-bold tracking-[0.2em] text-pink-300 uppercase">SUPER PACK STREAMING VIP</p>
            </div>

            <!-- Plataformas agregadas dinámicamente -->
            <div class="relative z-10 py-3 space-y-2 w-full">
              <div class="flex flex-wrap justify-center gap-1.5">
                <div 
                  v-for="(s, idx) in comboMarketingData.services" 
                  :key="idx"
                  class="flex items-center gap-1.5 bg-black/60 backdrop-blur-md px-2.5 py-1.5 rounded-xl border border-white/15 text-xs font-black shadow"
                >
                  <span>{{ s.platform === 'Netflix' ? '🍿' : s.platform === 'Spotify' ? '🎧' : s.platform === 'Disney+' ? '✨' : s.platform === 'IPTV' ? '📺' : s.platform === 'Prime Video' ? '📦' : s.platform === 'YouTube Premium' ? '▶️' : s.platform === 'Canva Pro' ? '🎨' : '🎬' }}</span>
                  <span :class="[
                    s.platform === 'Netflix' ? 'text-red-400' :
                    s.platform === 'Spotify' ? 'text-emerald-400' :
                    s.platform === 'Disney+' ? 'text-sky-300' :
                    s.platform === 'Max' ? 'text-blue-400' :
                    s.platform === 'Prime Video' ? 'text-cyan-300' :
                    s.platform === 'YouTube Premium' ? 'text-rose-400' :
                    s.platform === 'Canva Pro' ? 'text-violet-300' : 'text-purple-400'
                  ]">{{ s.platform }}</span>
                </div>
              </div>
            </div>

            <!-- Precio -->
            <div class="relative z-10 text-center">
              <div class="bg-black/60 px-6 py-3 rounded-2xl backdrop-blur-md border border-pink-500/30 shadow-2xl">
                <span class="text-[11px] uppercase font-bold text-slate-400 line-through block font-mono">Antes: ${{ comboMarketingData.originalPrice.toLocaleString() }} ARS</span>
                <p class="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-pink-400 via-rose-300 to-amber-300 drop-shadow-md font-mono">
                  ${{ comboMarketingData.promoPrice.toLocaleString() }}
                </p>
                <span class="text-[10px] uppercase font-mono tracking-wider text-pink-300">Precio Final / Mes</span>
              </div>
            </div>
            
            <!-- Garantías al pie -->
            <div class="relative z-10 flex items-center justify-between w-full text-[9px] font-black uppercase tracking-wider opacity-90 border-t border-white/20 pt-2 text-slate-300">
              <span>🔒 PIN Provisto</span>
              <span>🛡️ Cero Caídas</span>
              <span>⏱️ 60/90 min</span>
            </div>
          </div>

          <!-- FLYER INDIVIDUAL RENDERIZADO -->
          <div 
            v-else
            ref="flyerRef" 
            :class="['w-[320px] h-[340px] rounded-3xl flex flex-col items-center justify-between p-6 shadow-2xl relative overflow-hidden transition-all duration-500', platformStyles[selectedPlatform].bg, platformStyles[selectedPlatform].text]"
          >
            <div class="absolute inset-0 opacity-15 bg-[url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI4IiBoZWlnaHQ9IjgiPgo8cmVjdCB3aWR0aD0iOCIgaGVpZ2h0PSI4IiBmaWxsPSIjZmZmIj48L3JlY3Q+CjxwYXRoIGQ9Ik0wIDBMOCA4Wk04IDBMMCA4WiIgc3Ryb2tlPSIjMDAwIiBzdHJva2Utd2lkdGg9IjEiPjwvcGF0aD4KPC9zdmc+')] mix-blend-overlay"></div>
            <div class="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/20"></div>
            
            <div class="relative z-10 text-center w-full">
              <span class="text-[11px] font-black uppercase tracking-widest bg-black/40 px-3 py-1 rounded-full backdrop-blur-sm border border-white/20">
                {{ devicesToPromo === 1 ? '1 PERFIL INDIVIDUAL' : devicesToPromo + ' DISPOSITIVOS SIMULTÁNEOS' }}
              </span>
              <h2 class="font-black text-4xl tracking-tighter uppercase drop-shadow-xl mt-3">{{ selectedPlatform }}</h2>
              <p class="text-sm font-black tracking-[0.3em] opacity-90">CUENTA OFICIAL</p>
            </div>

            <div class="relative z-10 text-center">
              <div class="bg-black/50 px-8 py-3 rounded-2xl backdrop-blur-md border border-white/15 shadow-xl">
                <span class="text-xs uppercase font-bold text-slate-300">Precio Final</span>
                <p :class="['text-5xl font-black drop-shadow-md', platformStyles[selectedPlatform].price]">${{ priceToShow }}</p>
              </div>
            </div>
            
            <div class="relative z-10 flex items-center justify-between w-full text-[10px] font-bold uppercase tracking-widest opacity-80 border-t border-white/20 pt-2">
              <span>PIN Provisto</span>
              <span>Garantía Oficial</span>
            </div>
          </div>
        </div>
      </div>

      <!-- SECCIÓN 3: GENERADOR VIRAL GAMING PARA REVENDEDORES -->
      <div class="bg-slate-900/60 p-6 sm:p-8 rounded-3xl border border-indigo-500/30 backdrop-blur-md space-y-5">
        <div class="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 border-b border-slate-800 pb-4">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 flex items-center justify-center text-xl">
              🎮
            </div>
            <div>
              <h4 class="text-lg font-black text-white">Generador Viral Videojuegos Digitales (Con tu Link ?ref=)</h4>
              <p class="text-xs text-slate-400">Genera una lista con enlaces directos a tu catálogo o crea una Placa Multi-Juego Top con tu logo.</p>
            </div>
          </div>
          <button
            type="button"
            @click="openResellerTopGamesPlaque"
            class="bg-indigo-500 hover:bg-indigo-400 text-white font-black text-xs px-4 py-2.5 rounded-xl shadow transition flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <span>📤 Placa Top Juegos</span>
          </button>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label class="block font-bold text-slate-400 uppercase tracking-wider mb-1">Plataforma</label>
            <select v-model="resellerMarketingGamesConfig.platform" class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-semibold outline-none">
              <option value="ALL">Todas (PS4 / PS5 / PC / Xbox)</option>
              <option value="PS5">PlayStation 5</option>
              <option value="PS4">PlayStation 4</option>
              <option value="PS3">PlayStation 3</option>
              <option value="Xbox">Xbox</option>
              <option value="Switch">Nintendo Switch</option>
              <option value="PC">PC / Steam</option>
            </select>
          </div>
          <div>
            <label class="block font-bold text-slate-400 uppercase tracking-wider mb-1">Precio Máximo</label>
            <select v-model.number="resellerMarketingGamesConfig.maxPrice" class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-semibold outline-none">
              <option :value="0">Todos los precios</option>
              <option :value="15000">Hasta $15.000 ARS</option>
              <option :value="25000">Hasta $25.000 ARS</option>
              <option :value="35000">Hasta $35.000 ARS</option>
            </select>
          </div>
          <div>
            <label class="block font-bold text-slate-400 uppercase tracking-wider mb-1">Cantidad de Títulos</label>
            <select v-model.number="resellerMarketingGamesConfig.limit" class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-mono font-semibold outline-none">
              <option :value="6">Top 6 juegos</option>
              <option :value="8">Top 8 juegos</option>
              <option :value="12">Top 12 juegos</option>
              <option :value="15">Top 15 juegos</option>
            </select>
          </div>
        </div>

        <textarea
          :value="resellerViralGamingListText"
          readonly
          rows="8"
          class="w-full bg-slate-950 border border-slate-800 rounded-2xl p-4 text-[11px] text-slate-200 font-mono outline-none resize-none custom-scrollbar"
        ></textarea>

        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            @click="copyResellerViralGamingList"
            class="flex-1 bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs py-3 px-4 rounded-xl transition cursor-pointer"
          >
            📋 Copiar Lista con Mis Enlaces
          </button>
          <button
            type="button"
            @click="shareResellerViralGamingWhatsApp"
            class="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs py-3 px-4 rounded-xl transition cursor-pointer"
          >
            📲 Difundir por WhatsApp
          </button>
        </div>
      </div>
    </div>

    <!-- Pestaña Catálogo de Videojuegos (PS5 / PS4 / PS3) -->
    <div v-else-if="tab === 'gaming'" class="space-y-8 animate-in fade-in duration-300">
      
      <!-- HERO VIDEOJUEGOS Y RENTABILIDAD -->
      <div class="bg-gradient-to-r from-indigo-950/70 via-slate-900 to-purple-950/60 p-6 rounded-3xl border border-indigo-500/30 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 shadow-xl">
        <div>
          <div class="flex items-center gap-2">
            <span class="text-xs font-bold uppercase tracking-wider bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 px-2.5 py-0.5 rounded-full">
              🎮 Catálogo Oficial Digital
            </span>
            <span class="text-xs font-mono text-slate-400">Distribuidor: {{ currentResellerId }}</span>
          </div>
          <h3 class="text-2xl font-black text-white mt-1">Videojuegos Digitales PS5, PS4 y PS3</h3>
          <p class="text-xs text-slate-300 mt-1">
            Ganas el <strong>{{ adminStore.gamingResellerCommissionPercent ?? 10 }}% de comisión directa</strong> por cada venta referida (mínimo garantizado: <strong>${{ (adminStore.gamingMinResellerProfit ?? 1000).toLocaleString() }} ARS</strong>). Copia tu enlace con tu código <strong>{{ currentResellerId }}</strong> o crea flyers promocionales en 1 clic.
          </p>
        </div>
        
        <div class="flex flex-wrap gap-2">
          <button 
            type="button"
            @click="showResellerManualInquiry = !showResellerManualInquiry"
            class="bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-slate-950 border border-amber-500/40 font-black text-xs px-4 py-2.5 rounded-xl transition-all shadow flex items-center gap-1.5 cursor-pointer"
          >
            <span>📩 {{ showResellerManualInquiry ? 'Cerrar Consulta' : 'Consultar / Pedido Manual' }}</span>
          </button>
          <button 
            @click="tab = 'marketing'" 
            class="bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs px-4 py-2.5 rounded-xl transition-all shadow flex items-center gap-1.5 cursor-pointer"
          >
            <span>🎨 Suite de Flyers</span>
          </button>
        </div>
      </div>

      <!-- CONSULTA / PEDIDO MANUAL DE JUEGO AL ADMINISTRADOR (REVENDEDORES OFICIALES) -->
      <div v-if="showResellerManualInquiry || myGamingInquiryTickets.length > 0" class="bg-slate-900/80 border border-amber-500/35 rounded-2xl p-4 sm:p-5 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 class="text-sm font-black text-amber-300 flex items-center gap-2">
              <span>📩</span> Consultas & Pedidos Manuales de Juegos al Administrador
            </h4>
            <p class="text-[11px] text-slate-400">Solicita títulos fuera de catálogo, ediciones especiales o cotizaciones mayoristas y recibe respuesta directa del Admin.</p>
          </div>
          <button
            v-if="!showResellerManualInquiry"
            type="button"
            @click="showResellerManualInquiry = true"
            class="px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-black text-xs cursor-pointer hover:bg-amber-400 transition"
          >
            + Nueva Consulta Manual
          </button>
        </div>

        <div v-if="showResellerManualInquiry" class="bg-slate-950/90 border border-slate-800 rounded-2xl p-3.5 space-y-3">
          <div class="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <input
              v-model="resellerInquiryForm.title"
              type="text"
              placeholder="Nombre exacto del juego o pack solicitado..."
              class="sm:col-span-2 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-amber-400"
            >
            <select v-model="resellerInquiryForm.platform" class="bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white font-bold outline-none">
              <option value="PS5">PS5</option>
              <option value="PS4">PS4</option>
              <option value="PS3">PS3</option>
              <option value="Xbox">Xbox</option>
              <option value="Switch">Switch</option>
              <option value="PC Steam">PC Steam</option>
            </select>
            <select v-model="resellerInquiryForm.licenseType" class="bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white font-bold outline-none">
              <option value="Primaria">⭐️ Primaria</option>
              <option value="Secundaria">⚡️ Secundaria</option>
              <option value="Completa / Clave">🔑 Completa / Clave</option>
            </select>
          </div>
          <textarea
            v-model="resellerInquiryForm.notes"
            rows="2"
            placeholder="Consulta para el Admin: disponibilidad inmediata, precio mayorista para tu cliente, idioma o edición..."
            class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs text-white outline-none focus:border-amber-400 resize-none"
          />
          <div class="flex justify-end gap-2">
            <button type="button" @click="showResellerManualInquiry = false" class="px-3 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold cursor-pointer">Cancelar</button>
            <button type="button" @click="submitResellerGameInquiry" class="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 text-xs font-black cursor-pointer shadow">📨 Enviar al Administrador</button>
          </div>
        </div>

        <!-- Historial de Consultas y Respuestas del Admin -->
        <div v-if="myGamingInquiryTickets.length > 0" class="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-60 overflow-y-auto custom-scrollbar">
          <div
            v-for="t in myGamingInquiryTickets"
            :key="t.id"
            :class="['p-3 rounded-xl border text-xs space-y-1.5', t.status === 'Resuelto' ? 'bg-slate-950/70 border-emerald-500/30' : 'bg-slate-950 border-amber-500/30']"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-black text-white truncate">🎮 {{ t.requestedGame || t.subject }}</span>
              <span :class="['text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0', t.status === 'Resuelto' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300']">
                {{ t.status === 'Resuelto' ? '✅ Respondido' : '⏳ Pendiente' }}
              </span>
            </div>
            <p class="text-[10px] text-slate-400 font-mono">{{ t.requestedPlatform }} · {{ t.requestedLicense }} · #{{ t.id }} · {{ t.dateLabel }}</p>
            <p class="text-[11px] text-slate-300">{{ t.message }}</p>
            <div v-if="t.adminReply" class="bg-emerald-950/40 border border-emerald-500/30 rounded-lg p-2 text-[11px] text-emerald-200">
              <strong class="text-emerald-300">Respuesta Admin:</strong> {{ t.adminReply }}
            </div>
          </div>
        </div>
      </div>

      <!-- BARRA DE BÚSQUEDA Y FILTRO DE CONSOLAS -->
      <div class="bg-slate-900/60 p-4 rounded-2xl border border-slate-800 flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3">
        <!-- Input de búsqueda -->
        <div class="relative flex-1">
          <span class="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">🔍</span>
          <input 
            v-model="resellerGamingSearch" 
            type="text" 
            placeholder="Buscar por título (ej: GTA, FIFA, Resident Evil, Gran Turismo...)" 
            class="w-full pl-9 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-slate-500 outline-none focus:border-indigo-500 transition-colors"
          >
        </div>

        <!-- Filtro por plataforma -->
        <div class="flex gap-1.5 p-1 bg-slate-950 rounded-xl border border-slate-800 shrink-0 overflow-x-auto">
          <button 
            v-for="plat in ['ALL', 'PS5', 'PS4', 'PS3', 'Xbox', 'Switch', 'PC']" 
            :key="plat"
            @click="resellerGamingPlatformFilter = plat"
            :class="[
              'px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer',
              resellerGamingPlatformFilter === plat ? 'bg-indigo-600 text-white font-black shadow' : 'text-slate-400 hover:text-white'
            ]"
          >
            {{ plat === 'ALL' ? 'Todas las Consolas' : plat }}
          </button>
        </div>
      </div>

      <!-- CONTADOR Y PAGINACIÓN ARRIBA -->
      <div class="flex justify-between items-center text-xs text-slate-400 px-1">
        <span>Mostrando <strong>{{ filteredResellerGames.length }}</strong> títulos disponibles</span>
        <div class="flex items-center gap-2">
          <span>Página {{ resellerGamingPage }} de {{ totalResellerGamingPages }}</span>
          <button 
            :disabled="resellerGamingPage <= 1"
            @click="resellerGamingPage--"
            class="px-2.5 py-1 rounded bg-slate-900 border border-slate-800 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-slate-800 text-white cursor-pointer"
          >
            ◀
          </button>
          <button 
            :disabled="resellerGamingPage >= totalResellerGamingPages"
            @click="resellerGamingPage++"
            class="px-2.5 py-1 rounded bg-slate-900 border border-slate-800 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-slate-800 text-white cursor-pointer"
          >
            ▶
          </button>
        </div>
      </div>

      <!-- GRID DE VIDEOJUEGOS -->
      <div v-if="paginatedResellerGames.length === 0" class="text-center py-16 bg-slate-950/60 rounded-2xl border border-slate-800/80 text-slate-500">
        <span class="text-4xl block mb-2">🎮</span>
        <p class="font-bold">No se encontraron juegos con los filtros seleccionados.</p>
        <button @click="resellerGamingSearch = ''; resellerGamingPlatformFilter = 'ALL'" class="mt-3 text-xs text-indigo-400 underline cursor-pointer">Restablecer filtros</button>
      </div>

      <div v-else class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        <div 
          v-for="game in paginatedResellerGames" 
          :key="game.id" 
          class="bg-[#020617] rounded-2xl border border-slate-800 overflow-hidden flex flex-col justify-between hover:border-indigo-500/40 transition-all shadow-xl group"
        >
          <div>
            <!-- Portada y Badges -->
            <div class="relative aspect-[16/9] w-full overflow-hidden bg-slate-950">
              <img 
                :src="game.image" 
                :alt="game.title" 
                loading="lazy"
                decoding="async"
                class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              />
              <div class="absolute inset-0 bg-gradient-to-t from-[#020617] via-transparent to-transparent"></div>
              
              <div class="absolute top-2.5 left-2.5 flex flex-wrap gap-1">
                <span class="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg bg-indigo-600 text-white shadow">
                  {{ game.platform }}
                </span>
                <span v-if="game.badge" class="text-[10px] font-black uppercase px-2 py-0.5 rounded-lg bg-amber-400 text-slate-950 shadow">
                  {{ game.badge }}
                </span>
              </div>

              <div class="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[10px]">
                <span class="text-slate-300 font-mono bg-slate-950/80 px-2 py-0.5 rounded border border-white/10 backdrop-blur">
                  ⏱️ Entrega: 60/90 min
                </span>
                <span class="text-emerald-400 font-bold bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-500/30 backdrop-blur">
                  ✓ Garantía Oficial
                </span>
              </div>
            </div>

            <!-- Título y categoría -->
            <div class="p-4 space-y-3">
              <div>
                <h4 class="font-black text-white text-base leading-snug line-clamp-1 group-hover:text-indigo-300 transition-colors" :title="game.title">
                  {{ game.title }}
                </h4>
                <span class="text-[11px] text-slate-400 block mt-0.5">
                  {{ game.category || 'Videojuegos' }} · ID: <code>{{ game.id }}</code>
                </span>
              </div>

              <!-- Desglose de Precios y Ganancia para el Revendedor -->
              <div class="bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-2">
                <!-- Primaria -->
                <div v-if="game.effectivePrimaryPrice" class="flex justify-between items-center text-xs">
                  <div>
                    <span class="text-white font-bold block text-[11px]">⭐️ Cuenta Primaria</span>
                    <span class="text-[10px] text-slate-500 font-mono">PVP: ${{ game.effectivePrimaryPrice.toLocaleString() }}</span>
                  </div>
                  <div class="text-right">
                    <span class="text-[10px] text-slate-400 block">Tu Ganancia</span>
                    <span class="text-emerald-400 font-black font-mono text-xs">
                      +${{ getResellerGameProfit(game.effectivePrimaryPrice, game, true).toLocaleString() }} ARS
                    </span>
                  </div>
                </div>

                <!-- Secundaria -->
                <div v-if="gameSupportsSecondary(game)" class="flex justify-between items-center text-xs pt-1.5 border-t border-slate-800/80">
                  <div>
                    <span class="text-white font-bold block text-[11px]">⚡️ Cuenta Secundaria</span>
                    <span class="text-[10px] text-slate-500 font-mono">PVP: ${{ game.effectiveSecondaryPrice.toLocaleString() }}</span>
                  </div>
                  <div class="text-right">
                    <span class="text-[10px] text-slate-400 block">Tu Ganancia</span>
                    <span class="text-emerald-400 font-black font-mono text-xs">
                      +${{ getResellerGameProfit(game.effectiveSecondaryPrice, game, false).toLocaleString() }} ARS
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Acciones Rápidas -->
          <div class="p-4 pt-0 space-y-2">
            <div :class="['grid gap-2', gameSupportsSecondary(game) ? 'grid-cols-2' : 'grid-cols-1']">
              <button 
                @click="copyGamingReferralLink(game, 'primary')" 
                class="bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 text-[11px] font-bold py-2 px-2 rounded-xl transition flex items-center justify-center gap-1 cursor-pointer"
                title="Copiar enlace directo con tu código de referido para este juego"
              >
                <span>🔗 Link Primaria</span>
              </button>
              <button 
                v-if="gameSupportsSecondary(game)"
                @click="copyGamingReferralLink(game, 'secondary')" 
                class="bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 text-[11px] font-bold py-2 px-2 rounded-xl transition flex items-center justify-center gap-1 cursor-pointer"
                title="Copiar enlace para cuenta secundaria"
              >
                <span>⚡️ Link Sec.</span>
              </button>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <button 
                @click="openResellerSharePlaque(game)" 
                class="bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 text-white text-xs font-black py-2.5 px-3 rounded-xl transition flex items-center justify-center gap-1.5 shadow-md cursor-pointer active:scale-95"
                title="Compartir placa con logo oficial y texto atractivo para WhatsApp"
              >
                <span>📲 Compartir</span>
              </button>
              <button 
                @click="openFlyerForProduct(game)" 
                class="bg-slate-900 hover:bg-slate-800 text-amber-300 hover:text-white border border-amber-500/40 text-xs font-black py-2.5 px-3 rounded-xl transition flex items-center justify-center gap-1.5 shadow cursor-pointer active:scale-95"
                title="Estudio de Diseño: Flyer 1:1, 4:5, 16:9 y Reel Animado 9:16"
              >
                <span>🎨 Diseñar</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- PAGINACIÓN INFERIOR -->
      <div v-if="totalResellerGamingPages > 1" class="flex justify-center items-center gap-2 pt-4 border-t border-slate-800">
        <button 
          :disabled="resellerGamingPage <= 1"
          @click="resellerGamingPage--"
          class="px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-slate-800 text-white font-bold text-xs cursor-pointer"
        >
          ◀ Anterior
        </button>
        <span class="text-xs text-slate-400 font-mono px-3">
          Página {{ resellerGamingPage }} de {{ totalResellerGamingPages }}
        </span>
        <button 
          :disabled="resellerGamingPage >= totalResellerGamingPages"
          @click="resellerGamingPage++"
          class="px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-slate-800 text-white font-bold text-xs cursor-pointer"
        >
          Siguiente ▶
        </button>
      </div>

    </div>

    <!-- Pestaña Mi Tienda Online Personalizada (streamepro.me/:slug) -->
    <div v-else-if="tab === 'my_shop'" class="space-y-8 animate-in fade-in duration-300">
      
      <!-- HERO & LINK CORTO DESTACADO -->
      <div class="bg-gradient-to-r from-amber-950/60 via-slate-900 to-orange-950/50 p-6 sm:p-8 rounded-3xl border border-amber-500/35 shadow-2xl relative overflow-hidden">
        <div class="absolute -top-24 -right-24 w-80 h-80 rounded-full blur-3xl opacity-20 pointer-events-none bg-amber-400"></div>

        <div class="relative z-10 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6">
          <div class="space-y-2 max-w-2xl">
            <div class="flex items-center gap-2">
              <span class="text-xs font-black uppercase tracking-wider bg-amber-400 text-slate-950 px-2.5 py-0.5 rounded-full font-mono">
                🚀 URL Corta Oficial
              </span>
              <span class="text-xs font-mono text-emerald-400 font-bold bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                ✓ Tienda Activa & Sincronizada
              </span>
            </div>
            <h3 class="text-2xl sm:text-3xl font-black text-white">
              Tu Tienda Online Personalizada
            </h3>
            <p class="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Comparte tu enlace corto oficial en redes sociales o WhatsApp. Tus clientes navegan tus productos seleccionados y te piden directo a tu WhatsApp con tus datos de pago.
            </p>
          </div>

          <!-- Cuadro de Enlace Directo -->
          <div class="bg-slate-950/90 border border-amber-400/30 p-4 rounded-2xl shadow-xl space-y-3 w-full lg:w-auto shrink-0">
            <span class="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Tu Enlace Corto Oficial:</span>
            <div class="flex items-center gap-2 bg-slate-900 px-3.5 py-2 rounded-xl border border-slate-800 text-xs sm:text-sm font-mono font-bold text-amber-300 select-all">
              <span>https://streamepro.me/{{ shopForm.slug }}</span>
            </div>
            <div class="grid grid-cols-3 gap-1.5 pt-1">
              <button 
                type="button" 
                @click="copyShopShortUrl" 
                class="bg-amber-400 hover:bg-amber-300 text-slate-950 font-black py-2 px-2.5 rounded-xl text-xs flex items-center justify-center gap-1 transition active:scale-95 cursor-pointer shadow"
              >
                <span>📋</span>
                <span>Copiar</span>
              </button>
              <button 
                type="button" 
                @click="openLiveShop" 
                class="bg-slate-800 hover:bg-slate-700 text-white font-bold py-2 px-2.5 rounded-xl text-xs flex items-center justify-center gap-1 transition cursor-pointer"
              >
                <span>👁️</span>
                <span>Ver Tienda</span>
              </button>
              <button 
                type="button" 
                @click="shareShopWhatsApp" 
                class="bg-emerald-600 hover:bg-emerald-500 text-white font-black py-2 px-2.5 rounded-xl text-xs flex items-center justify-center gap-1 transition active:scale-95 cursor-pointer shadow"
              >
                <span>💬</span>
                <span>Difundir</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- FORMULARIO DE PERSONALIZACIÓN Y SELECCIÓN DE PRODUCTOS -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        <!-- COLUMNA IZQUIERDA: DATOS DE LA TIENDA (7 COLS) -->
        <div class="lg:col-span-7 space-y-6">
          
          <!-- Bloque 1: Identidad & URL Corta -->
          <div class="bg-slate-900/80 border border-white/[0.08] p-6 rounded-3xl shadow-xl space-y-4">
            <h4 class="text-base font-black text-white flex items-center gap-2 border-b border-slate-800 pb-3">
              <span>🏷️</span>
              <span>Identidad & Enlace de la Tienda</span>
            </h4>

            <div class="space-y-3 text-xs">
              <div>
                <label class="block font-bold text-slate-300 uppercase mb-1">
                  Enlace Corto Personalizado (Slug) <span class="text-amber-400">*</span>
                </label>
                <div class="flex items-center bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs font-mono">
                  <span class="text-slate-500 font-bold">streamepro.me/</span>
                  <input 
                    v-model="shopForm.slug" 
                    type="text" 
                    placeholder="shopdc" 
                    class="bg-transparent border-none text-amber-300 font-black focus:outline-none flex-1 lowercase pl-1"
                  >
                </div>
                <p class="text-[10px] text-slate-500 mt-1">Solo letras, números y guiones. Ejemplo: <em>shopdc, tecnodigi, gamingstore</em>.</p>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label class="block font-bold text-slate-300 uppercase mb-1">Nombre de tu Tienda</label>
                  <input 
                    v-model="shopForm.storeName" 
                    type="text" 
                    placeholder="Ej: ShopDC Store" 
                    class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-bold focus:outline-none focus:border-amber-400"
                  >
                </div>
                <div>
                  <label class="block font-bold text-slate-300 uppercase mb-1">WhatsApp para Pedidos</label>
                  <input 
                    v-model="shopForm.whatsapp" 
                    type="tel" 
                    placeholder="+54 9 11 ..." 
                    class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-mono focus:outline-none focus:border-amber-400"
                  >
                </div>
              </div>

              <div>
                <label class="block font-bold text-slate-300 uppercase mb-1">Slogan o Subtítulo</label>
                <input 
                  v-model="shopForm.tagline" 
                  type="text" 
                  placeholder="Ej: Videojuegos Digitales, Tecnología & Streaming Garantizado" 
                  class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white focus:outline-none focus:border-amber-400"
                >
              </div>

              <div>
                <label class="block font-bold text-slate-300 uppercase mb-1">Mensaje de Bienvenida / Banner</label>
                <input 
                  v-model="shopForm.bannerText" 
                  type="text" 
                  placeholder="Ej: ¡Activación rápida en 10-60 minutos con garantía oficial!" 
                  class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white focus:outline-none focus:border-amber-400"
                >
              </div>
            </div>
          </div>

          <!-- Bloque 2: Datos de Cobro Directo al Cliente -->
          <div class="bg-slate-900/80 border border-amber-500/30 p-6 rounded-3xl shadow-xl space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <h4 class="text-base font-black text-white flex items-center gap-2">
                <span>💳</span>
                <span>Datos Bancarios para que tus Clientes te Paguen</span>
              </h4>
              <span class="text-[10px] font-black uppercase tracking-wider bg-amber-400/15 text-amber-300 border border-amber-400/30 px-2.5 py-0.5 rounded-full">
                Cobro Directo 100% Tuyo
              </span>
            </div>

            <p class="text-xs text-slate-300 leading-relaxed">
              Configura tu cuenta bancaria o billetera virtual. Cuando tus clientes compren en tu tienda (<span class="text-amber-300 font-mono">streamepro.me/{{ shopForm.slug }}</span>) o mediante tus enlaces de catálogo, se les mostrarán estos datos para transferirte directamente a ti:
            </p>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label class="block font-bold text-amber-300 uppercase mb-1">Tu Alias o CVU/CBU Principal *</label>
                <input 
                  v-model="shopForm.cbuAlias" 
                  type="text" 
                  placeholder="Ej: MARIO.STREAM.MP o 000000310..."
                  class="w-full bg-slate-950 border border-amber-500/40 focus:border-amber-400 rounded-xl p-2.5 text-amber-300 font-mono font-bold outline-none"
                  required
                >
                <span class="text-[10px] text-slate-400 block mt-0.5">El alias que le pasarás a tus clientes para transferirte.</span>
              </div>

              <div>
                <label class="block font-bold text-slate-300 uppercase mb-1">Banco o Billetera Virtual *</label>
                <input 
                  v-model="shopForm.bankName" 
                  type="text" 
                  placeholder="Ej: Mercado Pago, Lemon, Brubank, Galicia..."
                  class="w-full bg-slate-950 border border-slate-800 focus:border-amber-400 rounded-xl p-2.5 text-white outline-none"
                  required
                >
                <span class="text-[10px] text-slate-400 block mt-0.5">Entidad financiera donde recibes el dinero.</span>
              </div>

              <div>
                <label class="block font-bold text-slate-300 uppercase mb-1">Nombre del Titular de la Cuenta</label>
                <input 
                  v-model="shopForm.holderName" 
                  type="text" 
                  :placeholder="resellerStore.sessionUser?.name || 'Nombre y Apellido del Titular'"
                  class="w-full bg-slate-950 border border-slate-800 focus:border-amber-400 rounded-xl p-2.5 text-white outline-none"
                >
                <span class="text-[10px] text-slate-400 block mt-0.5">Figura en la transferencia para que el cliente verifique tu nombre.</span>
              </div>

              <div>
                <label class="block font-bold text-slate-300 uppercase mb-1">CBU / CVU Numérico (22 Dígitos Opcional)</label>
                <input 
                  v-model="shopForm.cbuNumber" 
                  type="text" 
                  maxlength="22"
                  placeholder="0000003100012345678901"
                  class="w-full bg-slate-950 border border-slate-800 focus:border-amber-400 rounded-xl p-2.5 text-slate-300 font-mono outline-none"
                >
                <span class="text-[10px] text-slate-400 block mt-0.5">Opcional si prefieren transferirte por número largo.</span>
              </div>
            </div>

            <!-- Previsualización en Vivo de la Ficha Bancaria del Cliente -->
            <div class="bg-slate-950/90 p-3.5 rounded-2xl border border-white/[0.08] space-y-1.5 text-xs font-mono">
              <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 block font-sans">
                👀 Vista Previa para tus Clientes al Pagar:
              </span>
              <div class="flex flex-wrap justify-between items-center text-slate-200">
                <span>Titular: <strong class="text-white">{{ shopForm.holderName || resellerStore.sessionUser?.name || 'Tu Nombre' }}</strong></span>
                <span class="text-slate-400">{{ shopForm.bankName || 'Mercado Pago' }}</span>
              </div>
              <div class="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 flex justify-between items-center text-amber-300 font-bold">
                <span>Alias/CBU: {{ shopForm.cbuAlias || 'SIN-CONFIGURAR' }}</span>
                <span class="text-[10px] text-emerald-400 font-sans font-bold">✓ Verificado</span>
              </div>
            </div>
          </div>

          <!-- PASARELA DE COBRO CON MERCADO PAGO PROPIA (OPCIONAL) -->
          <div class="bg-slate-900/80 border border-sky-500/25 p-6 rounded-3xl shadow-xl space-y-4">
            <div class="flex items-center justify-between border-b border-slate-800 pb-3">
              <div class="flex items-center gap-2">
                <span class="text-xl">💳</span>
                <div>
                  <h4 class="text-base font-black text-white">Pasarela Mercado Pago de tu Tienda</h4>
                  <p class="text-[11px] text-slate-400">Cobra a tus clientes con débito, crédito o saldo en cuenta.</p>
                </div>
              </div>
              <label class="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" v-model="shopForm.mercadoPagoEnabled" class="sr-only peer">
                <div class="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-sky-500"></div>
              </label>
            </div>

            <p class="text-xs text-slate-300 leading-relaxed">
              Si activas Mercado Pago e ingresas tu <strong>Access Token</strong> personal, los pagos de tus clientes irán de forma directa e inmediata a tu cuenta de Mercado Pago. Si lo desactivas, tus clientes abonarán exclusivamente mediante <strong>Transferencia Bancaria</strong> con los datos configurados arriba.
            </p>

            <div v-if="shopForm.mercadoPagoEnabled" class="space-y-3 pt-2">
              <div>
                <label class="block font-bold text-sky-300 uppercase text-xs mb-1">Tu Access Token de Mercado Pago (APP_USR-...)</label>
                <input 
                  v-model="shopForm.mercadoPagoAccessToken" 
                  type="password" 
                  placeholder="APP_USR-0000000000000000-000000-..."
                  class="w-full bg-slate-950 border border-sky-500/40 focus:border-sky-400 rounded-xl p-2.5 text-white font-mono text-xs outline-none"
                >
                <span class="text-[10px] text-slate-400 block mt-1">
                  Obtén tu Access Token en <a href="https://www.mercadopago.com.ar/developers/panel/app" target="_blank" rel="noopener" class="text-sky-400 hover:underline">Mercado Pago Developers</a> (Credenciales de Producción).
                </span>
              </div>

              <div>
                <label class="block font-bold text-slate-300 uppercase text-xs mb-1">Public Key (Opcional)</label>
                <input 
                  v-model="shopForm.mercadoPagoPublicKey" 
                  type="text" 
                  placeholder="APP_USR-..."
                  class="w-full bg-slate-950 border border-slate-800 focus:border-sky-400 rounded-xl p-2.5 text-slate-300 font-mono text-xs outline-none"
                >
              </div>

              <div class="p-3 rounded-2xl bg-sky-950/40 border border-sky-500/20 text-sky-200 text-xs space-y-1">
                <span class="font-bold flex items-center gap-1.5 text-sky-300">
                  <span>⚡</span> Cobro Automático Activo
                </span>
                <p class="text-[11px] text-slate-300">
                  Tus clientes verán la opción de Mercado Pago al pagar y las compras se acreditarán directamente a tu saldo.
                </p>
              </div>
            </div>

            <div v-else class="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-300 text-xs space-y-1 font-mono">
              <span class="font-bold flex items-center gap-1.5 text-amber-200 font-sans">
                <span>⚠️</span> Mercado Pago Desactivado
              </span>
              <p class="text-[11px] text-slate-300 font-sans">
                En tu tienda pública solo estará habilitada la opción de Transferencia Bancaria (CBU / CVU / Alias).
              </p>
            </div>
          </div>
        </div>

        <!-- COLUMNA DERECHA: SELECCIÓN DE PRODUCTOS QUE QUIERES OFRECER (5 COLS) -->
        <div class="lg:col-span-5 space-y-6">
          <div class="bg-slate-900/80 border border-amber-500/25 p-6 rounded-3xl shadow-xl space-y-5">
            <div class="flex items-center justify-between border-b border-slate-800 pb-3">
              <h4 class="text-base font-black text-amber-300 flex items-center gap-2">
                <span>🎯</span>
                <span>Catálogo de tu Tienda Online</span>
              </h4>
              <span class="text-[11px] font-mono text-slate-400 font-bold">
                /{{ shopForm.slug }}
              </span>
            </div>

            <p class="text-xs text-slate-300 leading-relaxed">
              Elige con total libertad qué rubros y productos mostrarás en tu tienda personalizada:
            </p>

            <!-- Modos Rápidos de Catálogo -->
            <div class="bg-slate-950 p-3 rounded-2xl border border-white/[0.06] space-y-2">
              <span class="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Modos Rápidos de Catálogo:</span>
              <div class="grid grid-cols-3 gap-1.5 text-center">
                <button 
                  type="button" 
                  @click="setPresetCatalogMode('all')" 
                  :class="[
                    'px-2 py-1.5 rounded-xl text-[10px] font-black transition cursor-pointer border',
                    shopForm.showPhysical && shopForm.showStreaming && shopForm.showGaming && shopForm.showCombos 
                      ? 'bg-amber-400 text-slate-950 border-amber-400 shadow' 
                      : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                  ]"
                >
                  🌟 Todo
                </button>
                <button 
                  type="button" 
                  @click="setPresetCatalogMode('digital')" 
                  :class="[
                    'px-2 py-1.5 rounded-xl text-[10px] font-black transition cursor-pointer border',
                    !shopForm.showPhysical && shopForm.showStreaming && shopForm.showGaming 
                      ? 'bg-sky-500 text-slate-950 border-sky-400 shadow' 
                      : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                  ]"
                >
                  ⚡ Solo Digital
                </button>
                <button 
                  type="button" 
                  @click="setPresetCatalogMode('streaming')" 
                  :class="[
                    'px-2 py-1.5 rounded-xl text-[10px] font-black transition cursor-pointer border',
                    !shopForm.showPhysical && !shopForm.showGaming && shopForm.showStreaming 
                      ? 'bg-pink-500 text-white border-pink-400 shadow' 
                      : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                  ]"
                >
                  🎬 Streaming
                </button>
              </div>
            </div>

            <div class="space-y-4 text-xs">
              
              <!-- Toggle 1: Streaming -->
              <div class="p-3.5 bg-slate-950 rounded-2xl border border-white/[0.06] space-y-3">
                <div class="flex items-center justify-between">
                  <div class="flex items-center gap-2 font-bold text-white text-xs">
                    <span>🎬</span>
                    <span>Suscripciones Streaming & Pantallas 4K</span>
                  </div>
                  <div class="flex items-center gap-2">
                    <span :class="['text-[10px] font-bold px-2 py-0.5 rounded-full border', shopForm.showStreaming ? 'bg-sky-500/15 text-sky-300 border-sky-500/30' : 'bg-slate-800 text-slate-500 border-slate-700']">
                      {{ shopForm.showStreaming ? '🟢 ACTIVO' : '🚫 OCULTO' }}
                    </span>
                    <label class="relative inline-flex items-center cursor-pointer">
                      <input type="checkbox" v-model="shopForm.showStreaming" class="sr-only peer">
                      <div class="w-9 h-5 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-sky-500"></div>
                    </label>
                  </div>
                </div>

                <!-- Selector de Plataformas Específicas -->
                <div v-if="shopForm.showStreaming" class="pt-2 border-t border-slate-800/80 space-y-2">
                  <div class="flex items-center justify-between">
                    <span class="text-[10px] uppercase font-bold text-slate-400 block">Plataformas Activas en tu Tienda:</span>
                    <div class="flex gap-2 text-[10px]">
                      <button type="button" @click="selectAllStreamingPlatforms" class="text-sky-400 hover:underline font-bold">Todas</button>
                      <span class="text-slate-600">|</span>
                      <button type="button" @click="clearStreamingPlatforms" class="text-slate-400 hover:underline">Mínimo</button>
                    </div>
                  </div>
                  <div class="flex flex-wrap gap-1.5">
                    <button 
                      v-for="plat in availableStreamingOptions" 
                      :key="plat" 
                      type="button" 
                      @click="toggleStreamingPlatformOption(plat)" 
                      :class="[
                        'px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer',
                        shopForm.enabledStreamingPlatforms.includes(plat) 
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40 font-black' 
                          : 'bg-slate-900 text-slate-500 border border-slate-800 hover:text-slate-300'
                      ]"
                    >
                      <span>{{ shopForm.enabledStreamingPlatforms.includes(plat) ? '✓' : '+' }}</span> {{ plat }}
                    </button>
                  </div>
                </div>
              </div>

              <!-- Toggle 2: Super Combos -->
              <div class="p-3.5 bg-slate-950 rounded-2xl border border-white/[0.06] space-y-3">
                <div class="flex items-center justify-between">
                  <div class="flex items-center gap-2 font-bold text-white text-xs">
                    <span>🎁</span>
                    <span>Super Combos Promocionales</span>
                  </div>
                  <div class="flex items-center gap-2">
                    <span :class="['text-[10px] font-bold px-2 py-0.5 rounded-full border', shopForm.showCombos ? 'bg-pink-500/15 text-pink-300 border-pink-500/30' : 'bg-slate-800 text-slate-500 border-slate-700']">
                      {{ shopForm.showCombos ? '🟢 ACTIVO' : '🚫 OCULTO' }}
                    </span>
                    <label class="relative inline-flex items-center cursor-pointer">
                      <input type="checkbox" v-model="shopForm.showCombos" class="sr-only peer">
                      <div class="w-9 h-5 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-pink-500"></div>
                    </label>
                  </div>
                </div>

                <div v-if="shopForm.showCombos" class="pt-2 border-t border-slate-800/80 space-y-2">
                  <div class="flex items-center justify-between">
                    <span class="text-[10px] uppercase font-bold text-slate-400 block">Combos Disponibles:</span>
                    <button type="button" @click="selectAllCombos" class="text-pink-400 hover:underline font-bold text-[10px]">
                      {{ shopForm.enabledCombos?.length > 0 ? 'Habilitar Todos' : '✓ Todos Habilitados' }}
                    </button>
                  </div>
                  <div class="space-y-1 max-h-36 overflow-y-auto pr-1">
                    <div 
                      v-for="pkg in availableCombosList" 
                      :key="pkg.id"
                      @click="toggleComboOption(pkg.id)"
                      :class="[
                        'p-2 rounded-xl border flex items-center justify-between cursor-pointer transition text-[11px]',
                        (!shopForm.enabledCombos?.length || shopForm.enabledCombos.includes(pkg.id))
                          ? 'bg-pink-950/20 border-pink-500/30 text-white font-bold'
                          : 'bg-slate-900 border-slate-800 text-slate-500'
                      ]"
                    >
                      <span class="truncate">{{ pkg.title || pkg.name }}</span>
                      <span class="text-[10px] font-mono ml-2 font-black shrink-0">
                        {{ (!shopForm.enabledCombos?.length || shopForm.enabledCombos.includes(pkg.id)) ? '✓ Visible' : '+ Oculto' }}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Toggle 3: Videojuegos Digitales -->
              <div class="p-3.5 bg-slate-950 rounded-2xl border border-white/[0.06] space-y-3">
                <div class="flex items-center justify-between">
                  <div class="flex items-center gap-2 font-bold text-white text-xs">
                    <span>🎮</span>
                    <span>Videojuegos Digitales PlayStation</span>
                  </div>
                  <div class="flex items-center gap-2">
                    <span :class="['text-[10px] font-bold px-2 py-0.5 rounded-full border', shopForm.showGaming ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' : 'bg-slate-800 text-slate-500 border-slate-700']">
                      {{ shopForm.showGaming ? '🟢 ACTIVO' : '🚫 OCULTO' }}
                    </span>
                    <label class="relative inline-flex items-center cursor-pointer">
                      <input type="checkbox" v-model="shopForm.showGaming" class="sr-only peer">
                      <div class="w-9 h-5 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600"></div>
                    </label>
                  </div>
                </div>

                <div v-if="shopForm.showGaming" class="pt-2 border-t border-slate-800/80 flex items-center gap-2">
                  <button 
                    v-for="cons in ['PS5', 'PS4']" 
                    :key="cons" 
                    type="button" 
                    @click="toggleGamingPlatformOption(cons)" 
                    :class="[
                      'px-3 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer',
                      shopForm.enabledGamingPlatforms.includes(cons) 
                        ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-400/40 font-black' 
                        : 'bg-slate-900 text-slate-500 border border-slate-800 hover:text-slate-300'
                    ]"
                  >
                    <span>{{ shopForm.enabledGamingPlatforms.includes(cons) ? '✓' : '+' }}</span> {{ cons }}
                  </button>
                </div>
              </div>

              <!-- Toggle 4: CATÁLOGO FÍSICO (HABILITADO O DESHABILITADO / MOSTRAR O NO MOSTRAR) -->
              <div 
                :class="[
                  'p-4 rounded-2xl border transition-all space-y-3.5',
                  shopForm.showPhysical 
                    ? 'bg-amber-950/20 border-amber-500/40 shadow-lg' 
                    : 'bg-slate-950 border-slate-800/80'
                ]"
              >
                <div class="flex items-center justify-between">
                  <div class="flex items-center gap-2 font-bold text-white text-xs">
                    <span class="text-base">📦</span>
                    <div>
                      <span class="block text-white font-black">Catálogo Físico & Tecnología</span>
                      <span class="text-[10px] text-slate-400 font-normal">
                        Tienda Habilitada o Deshabilitada (Mostrar o No Mostrar)
                      </span>
                    </div>
                  </div>

                  <div class="flex items-center gap-2">
                    <span 
                      :class="[
                        'text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full border',
                        shopForm.showPhysical 
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' 
                          : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                      ]"
                    >
                      {{ shopForm.showPhysical ? '🟢 HABILITADA (MOSTRAR)' : '🚫 DESHABILITADA (OCULTAR)' }}
                    </span>
                    <label class="relative inline-flex items-center cursor-pointer">
                      <input type="checkbox" v-model="shopForm.showPhysical" class="sr-only peer">
                      <div class="w-10 h-5 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-500"></div>
                    </label>
                  </div>
                </div>

                <!-- Banner Informativo del Estado Físico -->
                <div 
                  :class="[
                    'p-2.5 rounded-xl border text-[11px] leading-relaxed',
                    shopForm.showPhysical 
                      ? 'bg-amber-500/10 border-amber-500/25 text-amber-200' 
                      : 'bg-slate-900 border-slate-800 text-slate-400'
                  ]"
                >
                  <p v-if="shopForm.showPhysical">
                    ✓ <strong>Tienda Física Habilitada:</strong> Tus clientes podrán explorar y pedir productos físicos ({{ adminStore.physicalProducts?.length || 0 }} ítems de bazar, tecnología y audio) directamente en tu tienda con tus comisiones.
                  </p>
                  <p v-else>
                    🚫 <strong>Tienda Física Deshabilitada:</strong> Los productos físicos están 100% ocultos en tu tienda pública (streamepro.me/{{ shopForm.slug }}). Solo se mostrarán suscripciones digitales y streaming.
                  </p>
                </div>

                <!-- Selección Granular de Categorías Físicas (si está habilitado) -->
                <div v-if="shopForm.showPhysical && availablePhysicalCategories.length > 0" class="pt-2 border-t border-amber-500/20 space-y-2">
                  <div class="flex items-center justify-between">
                    <span class="text-[10px] uppercase font-bold text-amber-300 block">Categorías Físicas que Eliges Vender:</span>
                    <button type="button" @click="selectAllPhysicalCategories" class="text-amber-400 hover:underline font-bold text-[10px]">
                      {{ shopForm.enabledPhysicalCategories?.length > 0 ? 'Habilitar Todas' : '✓ Todas Habilitadas' }}
                    </button>
                  </div>

                  <div class="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                    <button 
                      v-for="cat in availablePhysicalCategories" 
                      :key="cat" 
                      type="button" 
                      @click="togglePhysicalCategoryOption(cat)" 
                      :class="[
                        'px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer border',
                        (!shopForm.enabledPhysicalCategories?.length || shopForm.enabledPhysicalCategories.includes(cat))
                          ? 'bg-amber-500/20 text-amber-300 border-amber-400/40 font-black' 
                          : 'bg-slate-900 text-slate-500 border-slate-800 hover:text-slate-300'
                      ]"
                    >
                      <span>{{ (!shopForm.enabledPhysicalCategories?.length || shopForm.enabledPhysicalCategories.includes(cat)) ? '✓' : '+' }}</span> {{ cat }}
                    </button>
                  </div>
                </div>
              </div>

            </div>

            <div class="pt-3">
              <button 
                type="button" 
                @click="saveMyShopConfig" 
                class="w-full bg-gradient-to-r from-amber-400 via-orange-400 to-amber-500 hover:from-amber-300 hover:to-orange-300 text-slate-950 font-black py-3.5 px-4 rounded-2xl text-xs sm:text-sm flex items-center justify-center gap-2 transition active:scale-95 shadow-lg shadow-amber-500/20 cursor-pointer"
              >
                <span>💾</span>
                <span>Guardar Tienda y Catálogo Seleccionado</span>
              </button>
            </div>
          </div>
        </div>

      </div>

    </div>

    <!-- PESTAÑA EXCLUSIVA: ALIADOS REVENDEDORES STREAMING CON PRECIOS ADAPTADOS -->
    <div v-else-if="tab === 'streaming_allies'" class="space-y-6 animate-in fade-in duration-300">
      <div class="bg-gradient-to-br from-slate-900 via-cyan-950/30 to-slate-950 border border-cyan-500/35 rounded-3xl p-5 sm:p-7 space-y-4 shadow-xl">
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div class="space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xl">🤝</span>
              <h3 class="text-lg sm:text-xl font-black text-white">Programa de Aliados Streaming · Tarifas Adaptadas</h3>
              <span :class="['text-[11px] font-black px-2.5 py-0.5 rounded-full border', activeAllyTierMeta.badgeClass]">
                {{ activeAllyTierMeta.shortBadge }}
              </span>
            </div>
            <p class="text-xs text-slate-300">
              {{ activeAllyConfig.enabled
                ? `Tienes activa tu tarifa mayorista adaptada (-${activeAllyConfig.discountPercent ?? activeAllyTierMeta.discountPercent}% sobre costo estándar en cuentas Streaming, calculada automáticamente sobre cada pedido).`
                : 'Actualmente estás en tarifa estándar. Puedes solicitar la activación como Aliado Streaming para recibir descuentos mayoristas adaptados (-10% a -22%) por plataforma.' }}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              @click="() => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('streamepro:open-live-chat', { detail: { topic: 'Programa Aliados Streaming', prefill: `Hola Admin! Soy ${currentResellerId} y quiero consultar/activar tarifas de Aliado Streaming.` } })) }"
              class="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 text-slate-950 font-black text-xs shadow cursor-pointer flex items-center gap-1.5"
            >
              <span>💬</span>
              <span>{{ activeAllyConfig.enabled ? 'Consultar Cupos / Soporte Aliado' : 'Solicitar Nivel Aliado en Vivo' }}</span>
            </button>
          </div>
        </div>

        <!-- Comparativa de Niveles de Aliado -->
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div
            v-for="tier in ALLY_RESELLER_TIERS"
            :key="tier.key"
            :class="[
              'p-3.5 rounded-2xl border transition-all',
              activeAllyTierMeta.key === tier.key
                ? 'bg-cyan-500/15 border-cyan-400 shadow-[0_0_20px_rgba(34,211,238,0.18)]'
                : 'bg-slate-950/70 border-slate-800 opacity-80'
            ]"
          >
            <div class="flex items-center justify-between gap-2 mb-1">
              <strong class="text-white text-xs">{{ tier.name }}</strong>
              <span v-if="activeAllyTierMeta.key === tier.key" class="text-[9px] font-black uppercase bg-cyan-400 text-slate-950 px-1.5 py-0.5 rounded">Actual</span>
            </div>
            <div class="text-base font-black font-mono text-emerald-400">
              {{ tier.discountPercent > 0 ? `-${tier.discountPercent}% Costo` : 'Tarifa Base' }}
            </div>
            <p class="text-[11px] text-slate-400 mt-1 leading-snug">{{ tier.description }}</p>
          </div>
        </div>
      </div>

      <!-- Buscador y Grilla de Precios Adaptados por Plataforma -->
      <div class="bg-slate-900/60 border border-slate-800 rounded-3xl p-5 sm:p-6 space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 class="text-base font-black text-white">Lista Oficial de Plataformas y Costos Adaptados</h4>
            <p class="text-xs text-slate-400">Compara Precio Oficial AR con impuestos, PVP Plataforma StreamePro, tu costo adaptado y ganancia neta.</p>
          </div>
          <input
            v-model="allyCatalogSearch"
            type="text"
            placeholder="Filtrar plataforma (ej: Netflix, Max, Spotify)..."
            class="w-full sm:w-72 bg-slate-950 border border-slate-800 focus:border-cyan-400 rounded-xl px-3.5 py-2 text-xs text-white outline-none"
          />
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div
            v-for="item in allyStreamingRows"
            :key="item.platform"
            class="bg-slate-950/90 border border-slate-800 rounded-2xl p-4 space-y-3"
          >
            <div class="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <div>
                <h5 class="font-black text-white text-sm">{{ item.name }}</h5>
                <span class="text-[10px] font-mono text-slate-400">{{ item.platform }} · {{ item.badge }}</span>
              </div>
              <span class="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                {{ item.plans.length }} planes
              </span>
            </div>

            <div class="space-y-2">
              <div
                v-for="pl in item.plans"
                :key="pl.planKey"
                class="bg-slate-900/70 border border-slate-800/80 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div class="min-w-0">
                  <div class="font-bold text-white flex items-center gap-1.5 flex-wrap">
                    <span>{{ pl.label }}</span>
                    <span v-if="pl.isCustomAllyOverride" class="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      Tarifa Especial
                    </span>
                  </div>
                  <div class="text-[10px] font-mono text-slate-400 mt-0.5">
                    Oficial AR c/ imp.: <span class="line-through">${{ Number(pl.officialFinalPrice || 0).toLocaleString('es-AR') }}</span>
                    · PVP: <strong class="text-sky-300">${{ Number(pl.clientPrice || 0).toLocaleString('es-AR') }}</strong>
                    <span v-if="pl.customerSavingsPercent > 0" class="text-emerald-400"> (-{{ pl.customerSavingsPercent }}%)</span>
                  </div>
                </div>

                <div class="flex items-center justify-between sm:justify-end gap-3 shrink-0 font-mono">
                  <div class="text-right">
                    <div class="text-[10px] text-slate-400">
                      Costo:
                      <span v-if="pl.isAlly && pl.allySavingsVsStandard > 0" class="line-through text-slate-500 mr-1">${{ pl.standardCost.toLocaleString('es-AR') }}</span>
                      <strong class="text-cyan-300">${{ pl.allyCost.toLocaleString('es-AR') }}</strong>
                    </div>
                    <div class="text-[11px] font-black text-emerald-400">
                      Ganás +${{ pl.allyProfit.toLocaleString('es-AR') }} ({{ pl.allyMarginPercent }}%)
                    </div>
                  </div>
                  <button
                    type="button"
                    @click="showManualPurchaseModal = true; manualPurchaseForm.orderType = 'single'; manualPurchaseForm.platform = pl.platform; manualPurchaseForm.planKey = pl.planKey; onManualPlanChange()"
                    class="px-2.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-[11px] font-sans cursor-pointer shrink-0"
                  >
                    Pedir →
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>


    <!-- MODAL GESTIÓN Y AUDITORÍA DE BILLETERA (Historial de Movimientos y Cargas) -->
    <div v-if="showWalletModal" class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div class="bg-slate-900 border border-slate-700 w-full max-w-xl max-h-[90vh] overflow-y-auto overscroll-contain custom-scrollbar rounded-3xl p-6 shadow-2xl relative space-y-4">
        <div class="flex justify-between items-start border-b border-slate-800 pb-3">
          <div>
            <div class="flex items-center gap-2">
              <span class="text-base">💳</span>
              <h3 class="text-xl font-black text-white">Historial y Auditoría de Billetera</h3>
            </div>
            <p class="text-xs text-slate-400 mt-0.5">Consulta las recargas del Administrador y todos los movimientos contables.</p>
          </div>
          <button @click="showWalletModal = false" type="button" class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700/80 shadow-md flex items-center justify-center text-sm sm:text-base font-bold transition-all shrink-0 cursor-pointer ml-auto" title="Cerrar ventana">✕</button>
        </div>

        <div class="bg-gradient-to-r from-slate-950 via-indigo-950/40 to-slate-950 p-4 rounded-xl border border-indigo-500/30 flex justify-between items-center">
          <div>
            <span class="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Saldo Disponible para Compras Mayoristas</span>
            <span class="text-2xl font-black text-emerald-400 font-mono">${{ resellerStore.wallet }} ARS</span>
          </div>
          <button @click="showProviderBankModal = true" class="bg-slate-900 hover:bg-slate-800 text-xs font-bold text-amber-300 border border-slate-700 px-3 py-2 rounded-xl transition-all">
            🏦 Transferir a Proveedor
          </button>
        </div>

        <!-- Tabla / Lista de Movimientos Contables -->
        <div class="space-y-2">
          <div class="flex justify-between items-center">
            <span class="text-xs font-bold uppercase text-slate-300 tracking-wider">Últimos Movimientos Registrados</span>
            <span class="text-[10px] text-slate-500 font-mono">Total registros: {{ adminStore.walletTransactions.filter(t => t.resellerId === currentResellerId).length }}</span>
          </div>

          <div class="max-h-[220px] overflow-y-auto space-y-2 pr-1 custom-scrollbar">
            <div v-if="adminStore.walletTransactions.filter(t => t.resellerId === currentResellerId).length === 0" class="text-center py-8 text-slate-500 text-xs italic bg-slate-950 rounded-xl border border-slate-800">
              No hay movimientos de recargas registrados aún.
            </div>
            <div 
              v-for="tx in adminStore.walletTransactions.filter(t => t.resellerId === currentResellerId)" 
              :key="tx.id"
              class="p-3 bg-slate-950 rounded-xl border border-slate-800 flex justify-between items-center text-xs"
            >
              <div class="space-y-0.5">
                <div class="flex items-center gap-2">
                  <span class="font-bold text-white">{{ tx.reason }}</span>
                  <span class="text-[10px] font-mono bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 px-1.5 py-0.2 rounded">{{ tx.receipt }}</span>
                </div>
                <div class="text-[11px] text-slate-400 font-mono">{{ tx.date }}</div>
              </div>
              <div class="text-right">
                <span class="font-black text-sm text-emerald-400 font-mono">+${{ tx.amount }} ARS</span>
                <span class="text-[10px] text-slate-500 block">Acreditado</span>
              </div>
            </div>
          </div>
        </div>

        <div class="pt-2 border-t border-slate-800 flex justify-end">
          <button type="button" @click="showWalletModal = false" class="bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold px-6 py-2.5 rounded-xl text-xs transition-all">
            Cerrar Historial
          </button>
        </div>
      </div>
    </div>

    <!-- MODAL DETALLE Y EDICIÓN DE CLIENTE -->
    <div v-if="showDetailModal && selectedClient" class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div class="bg-slate-900 border border-slate-700 w-full max-w-lg max-h-[90vh] overflow-y-auto overscroll-contain custom-scrollbar rounded-3xl p-6 shadow-2xl relative space-y-5">
        <div class="flex justify-between items-start border-b border-slate-800 pb-3">
          <div>
            <h3 class="text-xl font-black text-white">Ficha: {{ selectedClient.name }}</h3>
            <p class="text-xs text-slate-400">N° Cliente: <strong class="text-brand-accent">{{ selectedClient.clientNumber }}</strong> • {{ selectedClient.platform }}</p>
          </div>
          <button @click="showDetailModal = false" type="button" class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700/80 shadow-md flex items-center justify-center text-sm sm:text-base font-bold transition-all shrink-0 cursor-pointer ml-auto" title="Cerrar ventana">✕</button>
        </div>

        <div class="space-y-4">
          <div class="bg-slate-950 p-4 rounded-xl border border-slate-800 text-xs space-y-2">
            <div class="flex justify-between items-center border-b border-slate-800/80 pb-2">
              <span class="text-slate-400">Servicio & Plan:</span>
              <strong class="text-white">{{ selectedClient.platform }} · {{ selectedClient.planName || selectedClient.devices + ' Pantallas' }}</strong>
            </div>
            <div class="flex justify-between items-center border-b border-slate-800/80 pb-2">
              <span class="text-slate-400">Tu Ganancia Obtenida:</span>
              <strong class="text-emerald-400 font-mono text-sm">+${{ (selectedClient.resellerProfit || 0).toLocaleString() }} ARS</strong>
            </div>
            <div class="flex justify-between items-center border-b border-slate-800/80 pb-2">
              <span class="text-slate-400">Vencimiento SLA:</span>
              <strong class="text-amber-300 font-mono">{{ selectedClient.expiry }} ({{ getExpiryBadge(selectedClient.expiry).text }})</strong>
            </div>
            <div class="bg-indigo-950/40 p-2.5 rounded-lg border border-indigo-500/20 space-y-1">
              <div class="flex justify-between items-center">
                <span class="text-indigo-300 font-bold flex items-center gap-1.5">
                  <span>🔐</span>
                  <span>Entrega de Credenciales:</span>
                </span>
                <span class="font-bold text-brand-accent">Bóveda Privada del Cliente</span>
              </div>
              <p class="text-[11px] text-slate-400">
                Las credenciales maestras están resguardadas y se entregan directamente al cliente en <strong class="text-slate-200">streamepro.me/boveda</strong> para máxima seguridad.
              </p>
            </div>
          </div>

          <!-- Perfiles -->
          <div>
            <label class="block text-xs font-bold uppercase text-slate-400 tracking-wider mb-2">Editar Perfiles y PINs</label>
            <div class="space-y-2 max-h-[180px] overflow-y-auto pr-1">
              <div v-for="(prof, idx) in selectedClient.profiles" :key="idx" class="flex gap-2 items-center bg-slate-950 p-2.5 rounded-xl border border-slate-800">
                <input 
                  v-model="prof.name" 
                  type="text" 
                  class="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white flex-1 font-mono outline-none focus:border-brand-accent"
                >
                <div class="flex items-center gap-1 w-28 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1">
                  <span class="text-[10px] text-slate-500 font-bold">PIN:</span>
                  <input 
                    v-model="prof.pin" 
                    type="text" 
                    maxlength="4" 
                    class="bg-transparent text-amber-300 font-mono font-bold text-xs w-full text-center outline-none"
                  >
                </div>
              </div>
            </div>
          </div>

          <div class="flex gap-3 pt-2">
            <button @click="handleRenew(selectedClient)" class="flex-1 bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/30 py-2.5 rounded-xl text-xs font-bold transition-all">
              +30 Días de Garantía
            </button>
            <button @click="showDetailModal = false; toast.add('Cambios guardados con éxito', 'success')" class="flex-1 bg-brand-accent text-slate-950 py-2.5 rounded-xl text-xs font-black hover:bg-sky-400 transition-all">
              Guardar Cambios
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- MODAL: SOLICITAR COMPRA MANUAL DESDE EL PANEL REVENDEDOR -->
    <div v-if="showManualPurchaseModal" class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div class="bg-slate-900 border border-slate-700 w-full max-w-lg max-h-[90vh] overflow-y-auto overscroll-contain custom-scrollbar rounded-3xl p-6 shadow-2xl relative space-y-4 text-xs">
        <div class="flex justify-between items-start border-b border-slate-800 pb-3">
          <div>
            <h3 class="text-xl font-black text-white">Solicitud de Compra Manual</h3>
            <p class="text-slate-400">Emite una orden directa al Proveedor para despachar a tu cliente o pagar con tu Billetera.</p>
          </div>
          <button @click="showManualPurchaseModal = false" type="button" class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700/80 shadow-md flex items-center justify-center text-sm sm:text-base font-bold transition-all shrink-0 cursor-pointer ml-auto" title="Cerrar ventana">✕</button>
        </div>

        <form @submit.prevent="submitManualPurchase" class="space-y-4">
          <!-- Selector de Tipo de Pedido: Suscripción Streaming vs Combo Promocional -->
          <div class="flex rounded-xl bg-slate-950 p-1 border border-slate-800">
            <button
              type="button"
              @click="manualPurchaseForm.orderType = 'single'"
              :class="[
                'flex-1 py-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer',
                manualPurchaseForm.orderType === 'single' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-white'
              ]"
            >
              <span>🍿</span>
              <span>Suscripción Individual</span>
            </button>
            <button
              type="button"
              @click="manualPurchaseForm.orderType = 'package'"
              :class="[
                'flex-1 py-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer',
                manualPurchaseForm.orderType === 'package' ? 'bg-pink-600 text-white shadow' : 'text-slate-400 hover:text-white'
              ]"
            >
              <span>🎁</span>
              <span>Combo Promocional</span>
            </button>
          </div>

          <!-- Campos para Suscripción Individual -->
          <div v-if="manualPurchaseForm.orderType === 'single'" class="grid grid-cols-2 gap-3">
            <div>
              <label class="block font-bold uppercase text-slate-400 mb-1">Plataforma</label>
              <select v-model="manualPurchaseForm.platform" @change="onManualPlatformChange" class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-semibold outline-none cursor-pointer">
                <option v-for="(cat, pKey) in adminStore.pricingCatalog" :key="pKey" :value="pKey">
                  {{ pKey }}
                </option>
              </select>
            </div>

            <div>
              <label class="block font-bold uppercase text-slate-400 mb-1">Plan / Capacidad</label>
              <select v-model="manualPurchaseForm.planKey" @change="onManualPlanChange" class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-semibold outline-none cursor-pointer">
                <option v-for="(pVal, pKey) in adminStore.pricingCatalog[manualPurchaseForm.platform]?.plans" :key="pKey" :value="pKey">
                  {{ pVal.label }} · Costo: ${{ (getPlanPricingForReseller(manualPurchaseForm.platform, pKey, pVal)?.allyCost ?? pVal.providerCost ?? 0).toLocaleString('es-AR') }}
                </option>
              </select>
            </div>
          </div>

          <!-- Campos para Combo Promocional -->
          <div v-else class="space-y-3">
            <div>
              <label class="block font-bold uppercase text-slate-400 mb-1">Seleccionar Combo Promocional</label>
              <select v-model="manualPurchaseForm.packageId" class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-semibold outline-none cursor-pointer">
                <option v-for="p in resellerStore.myPackages" :key="p.id" :value="p.id">
                  {{ p.title }} • Costo: ${{ Number(p.resellerCost || p.providerCost || 0).toLocaleString('es-AR') }} ARS
                </option>
              </select>
            </div>

            <!-- Cuentas Incluidas en el Combo -->
            <div v-if="selectedManualPackageDetails" class="bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-1.5">
              <span class="text-[10px] font-bold uppercase text-slate-400 block">Cuentas Incluidas en este Combo:</span>
              <div v-for="(s, sIdx) in selectedManualPackageDetails.services" :key="sIdx" class="flex justify-between items-center text-xs">
                <span class="text-slate-200">{{ s.platform }} ({{ s.planLabel }})</span>
                <span class="text-xs font-mono font-bold text-slate-300">${{ Number(s.regularPrice || 0).toLocaleString('es-AR') }}</span>
              </div>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block font-bold uppercase text-slate-400 mb-1">Nombre del Cliente</label>
              <input v-model="manualPurchaseForm.customerName" type="text" placeholder="Ej: Marcos Silva" class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white outline-none" required>
            </div>
            <div>
              <label class="block font-bold uppercase text-slate-400 mb-1">WhatsApp del Cliente</label>
              <input v-model="manualPurchaseForm.customerPhone" type="tel" placeholder="+54 9 11 ..." class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white outline-none">
            </div>
          </div>

          <!-- Nombres de Perfiles Requeridos (solo para suscripción individual) -->
          <div v-if="manualPurchaseForm.orderType === 'single'">
            <label class="block font-bold uppercase text-slate-400 mb-1.5">Nombres de Perfiles Solicitados</label>
            <div class="space-y-2 max-h-[130px] overflow-y-auto pr-1">
              <div v-for="(prof, idx) in manualPurchaseForm.profiles" :key="idx" class="flex gap-2 items-center bg-slate-950 p-2 rounded-lg border border-slate-800">
                <span class="text-slate-500 font-bold w-6 text-center">#{{ idx + 1 }}</span>
                <input v-model="prof.name" type="text" class="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-xs text-white outline-none">
              </div>
            </div>
          </div>

          <!-- Resumen de Costos y Ganancia (con Tarifa Aliado Streaming si aplica) -->
          <div class="bg-slate-950 p-3.5 rounded-xl border border-slate-800 grid grid-cols-3 gap-2 text-center font-mono">
            <div>
              <span class="text-[10px] uppercase font-bold text-slate-500 block">
                Tu Costo
                <span v-if="manualOrderPricing.isAlly && manualOrderPricing.discountPercent > 0" class="text-cyan-400">(-{{ manualOrderPricing.discountPercent }}% Aliado)</span>
              </span>
              <span v-if="manualOrderPricing.isAlly && manualOrderPricing.standardCost > manualOrderPricing.cost" class="text-[10px] line-through text-slate-500 mr-1">${{ manualOrderPricing.standardCost.toLocaleString('es-AR') }}</span>
              <span class="text-sm font-black text-amber-400">${{ manualOrderPricing.cost.toLocaleString('es-AR') }} ARS</span>
            </div>
            <div>
              <span class="text-[10px] uppercase font-bold text-slate-500 block">Tu Ganancia</span>
              <span class="text-sm font-black text-emerald-400">+${{ manualOrderPricing.profit.toLocaleString('es-AR') }} ARS</span>
            </div>
            <div>
              <span class="text-[10px] uppercase font-bold text-slate-500 block">PVP Sugerido</span>
              <span class="text-sm font-black text-brand-accent">${{ manualOrderPricing.price.toLocaleString('es-AR') }} ARS</span>
            </div>
          </div>

          <!-- 💰 AJUSTE POR DINERO DISPONIBLE EN BILLETERA PARA DISTRIBUIDORES -->
          <div class="p-3.5 rounded-2xl border space-y-2 font-mono" :class="[
            manualOrderPricing.walletAdj.isFullyCovered
              ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
              : manualOrderPricing.walletAdj.isPartiallyCovered
                ? 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                : 'bg-slate-950 border-slate-800 text-slate-300'
          ]">
            <div class="flex justify-between items-center text-xs">
              <span class="font-bold flex items-center gap-1.5">
                <span>💳</span>
                <span>Saldo en Billetera Distribuidor:</span>
              </span>
              <strong class="text-sm font-black">${{ manualOrderPricing.walletAdj.availableWallet.toLocaleString('es-AR') }} ARS</strong>
            </div>

            <div class="flex justify-between items-center text-xs pt-1.5 border-t border-current/20">
              <span class="text-[11px]">A pagar con tu saldo:</span>
              <span class="text-sm font-black">
                <template v-if="manualOrderPricing.walletAdj.isFullyCovered">
                  $0 ARS <span class="text-[9px] uppercase font-black bg-emerald-500/20 text-emerald-300 px-1.5 py-0.5 rounded ml-1">100% Cubierto</span>
                </template>
                <template v-else-if="manualOrderPricing.walletAdj.isPartiallyCovered">
                  ${{ manualOrderPricing.walletAdj.remainingToPay.toLocaleString('es-AR') }} ARS
                  <span class="text-[9px] uppercase font-black bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded ml-1">Aplicas ${{ manualOrderPricing.walletAdj.walletCover.toLocaleString('es-AR') }}</span>
                </template>
                <template v-else>
                  ${{ manualOrderPricing.cost.toLocaleString('es-AR') }} ARS
                </template>
              </span>
            </div>

            <label class="flex items-center gap-2 pt-1 cursor-pointer">
              <input v-model="manualPurchaseForm.payWithWallet" type="checkbox" class="rounded border-slate-700 text-brand-accent focus:ring-0">
              <span class="text-[11px] font-sans font-bold">
                <template v-if="manualOrderPricing.walletAdj.isFullyCovered">
                  Pagar 100% con saldo de mi Billetera Virtual ($0 a transferir)
                </template>
                <template v-else-if="manualOrderPricing.walletAdj.isPartiallyCovered">
                  Aplicar ${{ manualOrderPricing.walletAdj.walletCover.toLocaleString('es-AR') }} de mi Billetera y transferir el resto (${{ manualOrderPricing.walletAdj.remainingToPay.toLocaleString('es-AR') }})
                </template>
                <template v-else>
                  Debitar de Billetera (Sin saldo disponible, requerirá transferencia bancaria)
                </template>
              </span>
            </label>
          </div>

          <div class="flex gap-3 pt-2">
            <button type="button" @click="showManualPurchaseModal = false" class="w-1/3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold py-2.5 rounded-xl cursor-pointer">
              Cancelar
            </button>
            <button type="submit" class="w-2/3 bg-brand-accent text-slate-950 font-black py-2.5 rounded-xl hover:bg-sky-400 transition-all shadow cursor-pointer">
              Enviar Solicitud al Proveedor
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- MODAL: DATOS DE TRANSFERENCIA BANCARIA DEL PROVEEDOR -->
    <div v-if="showProviderBankModal" class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div class="bg-slate-900 border border-slate-700 w-full max-w-md max-h-[90vh] overflow-y-auto overscroll-contain custom-scrollbar rounded-3xl p-6 shadow-2xl relative space-y-4 text-xs">
        <div class="flex justify-between items-start border-b border-slate-800 pb-3">
          <div>
            <h3 class="text-xl font-black text-white">Datos Bancarios del Proveedor</h3>
            <p class="text-slate-400">Transfiere a esta cuenta para compras mayoristas o facilítala a clientes directos.</p>
          </div>
          <button @click="showProviderBankModal = false" type="button" class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700/80 shadow-md flex items-center justify-center text-sm sm:text-base font-bold transition-all shrink-0 cursor-pointer ml-auto" title="Cerrar ventana">✕</button>
        </div>

        <div class="bg-gradient-to-br from-slate-950 to-indigo-950/40 p-4 rounded-xl border border-indigo-500/30 space-y-2 font-mono text-xs">
          <p class="text-slate-400">Titular Mayorista: <strong class="text-white text-sm">{{ adminStore.providerBankInfo.holderName }}</strong></p>
          <p class="text-slate-400">Entidad: <span class="text-slate-200">{{ adminStore.providerBankInfo.bankName }}</span></p>
          <p class="text-slate-400">CUIT: <span class="text-slate-200">{{ adminStore.providerBankInfo.cuit }}</span></p>
          
          <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-1">
            <p class="text-amber-400 font-bold text-sm">Alias CBU: {{ adminStore.providerBankInfo.cbuAlias }}</p>
            <p class="text-slate-400 text-[11px]">CBU N°: {{ adminStore.providerBankInfo.cbuNumber }}</p>
          </div>

          <p class="text-slate-400">WhatsApp Oficial: <span class="text-brand-accent">{{ adminStore.providerBankInfo.whatsapp }}</span></p>
          <p class="text-slate-400">Email: <span class="text-slate-300">{{ adminStore.providerBankInfo.email }}</span></p>
        </div>

        <div class="p-3 bg-amber-950/30 border border-amber-500/30 rounded-xl text-amber-300 text-[11px]">
          ℹ️ Una vez realizada la transferencia, puedes enviar tu comprobante directamente vía WhatsApp al número del proveedor indicado arriba.
        </div>

        <div class="pt-2">
          <button @click="showProviderBankModal = false" class="w-full bg-slate-800 hover:bg-slate-700 text-white font-bold py-2.5 rounded-xl">
            Cerrar
          </button>
        </div>
      </div>
    </div>

    <!-- MODAL: CÓDIGO QR INTERACTIVO DEL LINK DEL REVENDEDOR -->
    <div v-if="showQrModal" class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div class="bg-slate-900 border border-slate-700 w-full max-w-sm max-h-[90vh] overflow-y-auto overscroll-contain custom-scrollbar rounded-3xl p-6 shadow-2xl relative text-center space-y-4">
        <div class="flex justify-between items-center border-b border-slate-800 pb-3">
          <div class="text-left">
            <h3 class="text-base font-black text-white">Código QR de tu Tienda</h3>
            <p class="text-[11px] text-slate-400">Escanea para ir directo a tu enlace de afiliado</p>
          </div>
          <button @click="showQrModal = false" type="button" class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700/80 shadow-md flex items-center justify-center text-sm sm:text-base font-bold transition-all shrink-0 cursor-pointer ml-auto" title="Cerrar ventana">✕</button>
        </div>

        <div class="bg-white p-4 rounded-2xl mx-auto w-fit shadow-lg border-4 border-brand-accent/30 flex items-center justify-center">
          <img :src="qrCodeUrl" alt="Código QR Tienda Revendedor" class="w-48 h-48 block" />
        </div>

        <div class="space-y-1">
          <p class="text-xs font-mono text-slate-300 break-all px-2 py-1 bg-slate-950 rounded border border-slate-800">{{ uniqueAffiliateLink }}</p>
          <p class="text-[10px] text-slate-400">Ideal para imprimir folletos, stickers o mostrar desde tu celular.</p>
        </div>

        <div class="flex gap-2 pt-2">
          <button 
            @click="copyAffiliateLink" 
            class="flex-1 bg-slate-800 hover:bg-slate-700 text-white font-bold py-2.5 rounded-xl text-xs transition-all"
          >
            Copiar Enlace
          </button>
          <a 
            :href="qrCodeUrl" 
            download="streampro-qr.png" 
            target="_blank" 
            class="flex-1 bg-brand-accent hover:bg-sky-400 text-slate-950 font-black py-2.5 rounded-xl text-xs transition-all flex items-center justify-center gap-1"
          >
            <span>Descargar</span>
          </a>
        </div>
      </div>
    </div>

    <!-- MODAL 1: COMPROBANTE DIGITAL OFICIAL DE ENTREGA (IMAGEN / PDF) -->
    <div v-if="showVoucherModal && selectedVoucherClient" class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div class="bg-slate-900 border border-slate-700 w-full max-w-md max-h-[90vh] overflow-y-auto overscroll-contain custom-scrollbar rounded-3xl p-6 shadow-2xl relative space-y-4">
        <div class="flex justify-between items-center border-b border-slate-800 pb-3">
          <div>
            <h3 class="text-base font-black text-white">Comprobante Oficial de Entrega</h3>
            <p class="text-[11px] text-slate-400">Diseñado para enviar directo por WhatsApp o descargar en imagen</p>
          </div>
          <button @click="showVoucherModal = false" type="button" class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700/80 shadow-md flex items-center justify-center text-sm sm:text-base font-bold transition-all shrink-0 cursor-pointer ml-auto" title="Cerrar ventana">✕</button>
        </div>

        <!-- Tarjeta Renderizable para Imagen -->
        <div 
          ref="voucherCardRef" 
          class="bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 p-6 rounded-2xl border-2 border-brand-accent/40 shadow-2xl space-y-4 relative overflow-hidden text-white"
        >
          <div class="flex justify-between items-start border-b border-white/10 pb-3">
            <div class="flex items-center gap-2">
              <div class="w-8 h-8 rounded-lg bg-brand-accent text-slate-950 flex items-center justify-center font-black text-xs">
                SP
              </div>
              <div>
                <h4 class="font-black text-sm tracking-tight">STREAMEPRO DIGITAL</h4>
                <p class="text-[9px] text-slate-400 font-mono">CERTIFICADO DE SUSCRIPCIÓN</p>
              </div>
            </div>
            <span class="text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded">
              OFICIAL & ACTIVA
            </span>
          </div>

          <div class="grid grid-cols-2 gap-3 text-xs bg-slate-950/70 p-3 rounded-xl border border-slate-800">
            <div>
              <span class="text-[10px] uppercase font-bold text-slate-500 block">Cliente</span>
              <strong class="text-white text-xs">{{ selectedVoucherClient.name }}</strong>
              <span class="text-[10px] text-brand-accent font-mono block">N° {{ selectedVoucherClient.clientNumber || selectedVoucherClient.id }}</span>
            </div>
            <div>
              <span class="text-[10px] uppercase font-bold text-slate-500 block">Plataforma & Plan</span>
              <strong class="text-white text-xs">{{ selectedVoucherClient.platform }}</strong>
              <span class="text-[10px] text-sky-400 font-mono block">{{ selectedVoucherClient.planName || selectedVoucherClient.devices + ' pantallas' }}</span>
            </div>
          </div>

          <div class="space-y-1.5 text-xs bg-[#020617] p-3 rounded-xl border border-slate-800/80 font-mono">
            <div class="flex justify-between">
              <span class="text-slate-400">Entrega de Accesos:</span>
              <strong class="text-emerald-400">Bóveda Privada StreamePro</strong>
            </div>
            <div class="flex justify-between">
              <span class="text-slate-400">Consulta de Credenciales:</span>
              <strong class="text-brand-accent">https://streamepro.me/boveda</strong>
            </div>
            <div class="flex justify-between">
              <span class="text-slate-400">Garantía Activa Hasta:</span>
              <strong class="text-emerald-400">{{ selectedVoucherClient.expiry }}</strong>
            </div>
          </div>

          <!-- Perfiles Asignados con PIN -->
          <div class="space-y-1.5">
            <span class="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">Perfiles Habilitados con PIN:</span>
            <div class="grid grid-cols-2 gap-1.5">
              <div 
                v-for="(p, pIdx) in selectedVoucherClient.profiles" 
                :key="pIdx"
                class="bg-slate-950/90 p-2 rounded-lg border border-slate-800 text-[11px] font-mono flex justify-between items-center"
              >
                <span class="text-slate-200 truncate">{{ p.name }}</span>
                <span class="text-amber-300 font-bold bg-amber-400/10 px-1 rounded text-[10px]">PIN: {{ p.pin }}</span>
              </div>
            </div>
          </div>

          <div class="pt-2 border-t border-white/10 flex justify-between items-center text-[10px] text-slate-400 font-mono">
            <span>🛡️ Garantía 30 Días</span>
            <span>Atendido por {{ resellerStore.sessionUser?.storeName || resellerStore.sessionUser?.name || 'Distribuidor Oficial' }}</span>
          </div>
        </div>

        <!-- Acciones del Comprobante -->
        <div class="flex gap-2 pt-2">
          <button 
            @click="downloadVoucherImage" 
            class="flex-1 bg-slate-800 hover:bg-slate-700 text-white font-bold py-2.5 rounded-xl text-xs transition-all flex items-center justify-center gap-1.5"
          >
            <span>📥</span>
            <span>Descargar Imagen</span>
          </button>
          <button 
            @click="copyVaultAccessForClient" 
            class="flex-1 bg-brand-accent hover:bg-sky-400 text-slate-950 font-black py-2.5 rounded-xl text-xs transition-all shadow flex items-center justify-center gap-1.5"
            title="Copiar instrucciones y link de Bóveda para el cliente"
          >
            <span>📋</span>
            <span>Copiar Enlace de Bóveda</span>
          </button>
        </div>
      </div>
    </div>

    <!-- MODAL 2: SIMULADOR Y CALCULADORA DE GANANCIAS MAYORISTAS -->
    <div v-if="showCalcModal" class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div class="bg-slate-900 border border-slate-700 w-full max-w-lg max-h-[90vh] overflow-y-auto overscroll-contain custom-scrollbar rounded-3xl p-6 shadow-2xl relative space-y-5 text-xs">
        <div class="flex justify-between items-start border-b border-slate-800 pb-3">
          <div>
            <div class="flex items-center gap-2">
              <span class="text-lg">🧮</span>
              <h3 class="text-lg font-black text-white">Simulador de Ganancias Mayoristas</h3>
            </div>
            <p class="text-slate-400 mt-0.5">Calcula tus márgenes y ganancias netas proyectadas antes de ordenar lotes.</p>
          </div>
          <button @click="showCalcModal = false" type="button" class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700/80 shadow-md flex items-center justify-center text-sm sm:text-base font-bold transition-all shrink-0 cursor-pointer ml-auto" title="Cerrar ventana">✕</button>
        </div>

        <div class="space-y-4">
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block font-bold uppercase text-slate-400 mb-1">Plataforma</label>
              <select v-model="calcPlatform" @change="selectedCalcPlanKey = Object.keys(adminStore.pricingCatalog[calcPlatform].plans)[0]" class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-bold outline-none">
                <option v-for="(cat, pKey) in adminStore.pricingCatalog" :key="pKey" :value="pKey">{{ pKey }}</option>
              </select>
            </div>
            <div>
              <label class="block font-bold uppercase text-slate-400 mb-1">Plan / Modalidad</label>
              <select v-model="selectedCalcPlanKey" class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-bold outline-none">
                <option v-for="plan in availablePlansForCalc" :key="plan.key" :value="plan.key">
                  {{ plan.label }}
                </option>
              </select>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block font-bold uppercase text-slate-400 mb-1">Cantidad de Cuentas / Slots</label>
              <input v-model.number="calcUnits" type="number" min="1" max="500" class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-mono font-bold outline-none">
            </div>
            <div>
              <label class="block font-bold uppercase text-slate-400 mb-1">Precio Cobrado al Cliente (ARS)</label>
              <input 
                :placeholder="`Sugerido: $${selectedCalcPlan?.clientPrice || 0}`" 
                v-model.number="calcCustomPrice" 
                type="number" 
                class="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-mono outline-none"
              >
            </div>
          </div>

          <!-- Cuadro de Rentabilidad Proyectada -->
          <div class="bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950/40 p-4 rounded-2xl border border-emerald-500/30 space-y-3 font-mono">
            <div class="flex justify-between items-center text-xs">
              <span class="text-slate-400">
                Costo {{ activeAllyConfig.enabled ? `Aliado (-${activeAllyConfig.discountPercent ?? activeAllyTierMeta.discountPercent}%)` : 'Mayorista' }} Total ({{ calcUnits }} unid.):
              </span>
              <span class="text-slate-200 font-bold">${{ calcTotalCost.toLocaleString() }} ARS</span>
            </div>
            <div class="flex justify-between items-center text-xs">
              <span class="text-slate-400">Facturación Total Cobrada a Clientes:</span>
              <span class="text-sky-300 font-bold">${{ calcTotalClientIncome.toLocaleString() }} ARS</span>
            </div>
            <div class="border-t border-slate-800 pt-2 flex justify-between items-center">
              <div>
                <span class="text-[10px] uppercase font-bold text-emerald-400 block font-sans">Ganancia Neta Limpia</span>
                <span class="text-2xl font-black text-emerald-400">+${{ calcTotalProfit.toLocaleString() }} ARS</span>
              </div>
              <div class="text-right">
                <span class="text-[10px] uppercase font-bold text-slate-400 block font-sans">Margen de Rentabilidad</span>
                <span class="text-xl font-black text-brand-accent">{{ calcProfitMargin }}%</span>
              </div>
            </div>
          </div>

          <div class="p-3 bg-indigo-950/30 border border-indigo-500/20 rounded-xl text-indigo-300 text-[11px]">
            💡 Puedes pedir lotes directamente desde el botón <strong>"Solicitar Compra Manual"</strong> y abonar con tu Billetera Revendedor.
          </div>

          <div class="flex gap-2 pt-2">
            <button @click="showCalcModal = false" class="w-1/3 bg-slate-800 hover:bg-slate-700 text-white font-bold py-2.5 rounded-xl">
              Cerrar
            </button>
            <button @click="showCalcModal = false; showManualPurchaseModal = true; manualPurchaseForm.platform = calcPlatform; manualPurchaseForm.planKey = selectedCalcPlanKey" class="w-2/3 bg-brand-accent hover:bg-sky-400 text-slate-950 font-black py-2.5 rounded-xl transition-all shadow">
              Pedir este Lote al Proveedor →
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- MODAL: PREVISUALIZADOR DE URL DE PRODUCTO FÍSICO -->
    <div v-if="showPhysicalUrlModal && previewingPhysicalProduct" class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div class="bg-slate-900 border border-sky-500/30 w-full max-w-xl max-h-[90vh] overflow-y-auto overscroll-contain custom-scrollbar rounded-3xl p-6 shadow-2xl relative space-y-5">
        <div class="flex justify-between items-start border-b border-slate-800 pb-3">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-sky-500/20 text-sky-400 border border-sky-500/30 flex items-center justify-center text-xl shadow">
              👁️
            </div>
            <div>
              <h3 class="text-lg font-black text-white">Previsualizador de URL y Enlace de Referencia</h3>
              <p class="text-xs text-slate-400">Verifica cómo se abrirá la tienda para tu cliente y prueba la redirección.</p>
            </div>
          </div>
          <button @click="showPhysicalUrlModal = false" class="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition">✕</button>
        </div>

        <!-- Ficha Resumen del Producto con Alta Visibilidad -->
        <div class="flex flex-col sm:flex-row items-center gap-4 bg-slate-950 p-4 rounded-2xl border border-slate-800">
          <div class="w-32 h-32 sm:w-40 sm:h-40 bg-white rounded-2xl p-2.5 flex items-center justify-center shrink-0 border-2 border-white/20 shadow-xl overflow-hidden">
            <img 
              :src="previewingPhysicalProduct.image" 
              :alt="previewingPhysicalProduct.name" 
              class="max-h-full max-w-full object-contain hover:scale-105 transition-transform duration-300"
            >
          </div>
          <div class="space-y-1.5 flex-1 min-w-0 text-center sm:text-left">
            <h4 class="font-black text-white text-base leading-snug">{{ previewingPhysicalProduct.name }}</h4>
            <div class="flex items-center justify-center sm:justify-start gap-2">
              <span class="text-amber-400 font-black text-xl">${{ previewingPhysicalProduct.price }}</span>
              <span class="text-[10px] font-mono text-slate-400 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">ID: #{{ previewingPhysicalProduct.id }}</span>
            </div>
            <div class="flex items-center gap-2 text-[11px]">
              <span class="text-emerald-400 font-bold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                Tu Comisión (3%): +${{ Math.round(previewingPhysicalProduct.priceNumeric * 0.03).toLocaleString() }} ARS
              </span>
            </div>
          </div>
        </div>

        <!-- Enlaces Listos para Compartir -->
        <div class="space-y-3">
          <div>
            <div class="flex justify-between items-center mb-1">
              <label class="text-xs font-bold text-sky-400 uppercase tracking-wider">URL Principal con Referido Activo:</label>
              <span class="text-[10px] font-mono text-slate-500">Formato Estándar</span>
            </div>
            <div class="flex items-center gap-2">
              <input 
                :value="getProductReferralUrl(previewingPhysicalProduct, false)" 
                readonly 
                class="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-sky-300 font-mono outline-none select-all"
              >
              <button 
                @click="copyResellerProduct3PercentLink(previewingPhysicalProduct)" 
                class="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs px-3.5 py-2 rounded-xl transition flex items-center gap-1 shadow"
                title="Copiar URL"
              >
                <span>📋 Copiar</span>
              </button>
            </div>
          </div>

          <div>
            <div class="flex justify-between items-center mb-1">
              <label class="text-xs font-bold text-slate-400 uppercase tracking-wider">URL Amigable (Redirección Automática):</label>
              <span class="text-[10px] font-mono text-slate-500">SEO Friendly</span>
            </div>
            <div class="flex items-center gap-2">
              <input 
                :value="getProductReferralUrl(previewingPhysicalProduct, true)" 
                readonly 
                class="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 font-mono outline-none select-all"
              >
              <button 
                @click="navigator.clipboard.writeText(getProductReferralUrl(previewingPhysicalProduct, true)); toast.add('¡URL amigable copiada!', 'success')" 
                class="bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs px-3.5 py-2 rounded-xl border border-slate-700 transition"
              >
                Copiar
              </button>
            </div>
          </div>
        </div>

        <div class="p-3 bg-sky-950/30 border border-sky-500/20 rounded-xl text-sky-300 text-[11px] leading-relaxed">
          ℹ️ Cuando un cliente abre este enlace, la tienda en <strong>streamepro.me</strong> abre automáticamente este producto en pantalla grande, asocia la venta a tu código <strong>{{ currentResellerId }}</strong> y si el cliente compra, ganas el <strong>3% de comisión</strong>.
        </div>

        <!-- Botones de Acción -->
        <div class="flex flex-wrap gap-2 pt-1">
          <button 
            @click="openProductInNewTab(previewingPhysicalProduct)" 
            class="flex-1 bg-brand-accent hover:bg-sky-400 text-slate-950 font-black py-2.5 px-4 rounded-xl transition shadow flex items-center justify-center gap-2 text-xs"
          >
            <span>🌐 Probar en Vivo (Abrir Tienda) ↗</span>
          </button>
          <button 
            v-if="adminStore.isStoreVisible && adminStore.isPhysicalStoreVisible"
            @click="showPhysicalUrlModal = false; openResellerSharePlaque(previewingPhysicalProduct)" 
            class="bg-indigo-500/20 hover:bg-indigo-500 text-indigo-200 hover:text-white font-bold py-2.5 px-3 rounded-xl border border-indigo-500/35 transition flex items-center justify-center gap-1.5 text-xs shadow cursor-pointer"
          >
            <span>📤 Placa</span>
          </button>
          <button 
            v-if="adminStore.isStoreVisible && adminStore.isPhysicalStoreVisible"
            @click="showPhysicalUrlModal = false; openFlyerForProduct(previewingPhysicalProduct)" 
            class="bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-slate-950 font-bold py-2.5 px-4 rounded-xl border border-amber-500/30 transition flex items-center justify-center gap-1.5 text-xs shadow cursor-pointer"
          >
            <span>🎨 Crear Flyer</span>
          </button>
          <button 
            @click="shareResellerProductWhatsApp(previewingPhysicalProduct)" 
            class="bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 px-3 rounded-xl transition flex items-center justify-center gap-1 text-xs shadow"
          >
            <span>📲 Compartir</span>
          </button>
        </div>
      </div>
    </div>

    <!-- MODAL: GENERADOR DE FLYERS PARA ESTADOS & STORIES -->
    <FlyerGeneratorModal 
      :show="showFlyerModal" 
      :initial-product="flyerInitialProduct"
      :reseller-ref="currentResellerId"
      :default-phone="resellerStore.sessionUser?.contactNumber || resellerStore.sessionUser?.whatsapp || ''"
      @close="showFlyerModal = false; flyerInitialProduct = null" 
      @open-reels="(payload) => { showFlyerModal = false; reelsStudioPayload = payload; showReelsStudioModal = true }"
      :default-store-name="resellerStore.sessionUser?.storeName || resellerStore.sessionUser?.name || 'StreamePro Distribuidor'" 
      website-domain="streamepro.me"
    />

    <!-- MODAL: PLACA PARA COMPARTIR DIRECTA (CON LOGO SOBRE PRODUCTO) -->
    <SharePlaqueModal
      :show="showSharePlaqueModal"
      :payload="sharePlaquePayload"
      :store-name="resellerStore.sessionUser?.storeName || resellerStore.sessionUser?.name || 'StreamePro Distribuidor'"
      :reseller-ref="currentResellerId"
      :contact-phone="resellerStore.sessionUser?.contactNumber || resellerStore.sessionUser?.whatsapp || ''"
      :is-reseller="true"
      @close="showSharePlaqueModal = false; sharePlaquePayload = null"
      @open-in-studio="(p) => { showSharePlaqueModal = false; flyerInitialProduct = p; showFlyerModal = true }"
    />

    <!-- MODAL DE VISUALIZACIÓN Y CONFIRMACIÓN DE COMPROBANTE EN MINI NUBE (JPG, PNG, PDF) -->
    <ReceiptViewerModal 
      :show="showReceiptModal"
      :order="selectedReceiptOrder"
      @close="showReceiptModal = false; selectedReceiptOrder = null"
      @confirmed-close="handleConfirmCloseFromResellerReceipt"
      @receipt-purged="handleReceiptPurgedReseller"
    />
    <!-- MODAL: ESTUDIO DE REELS, TIKTOK & ESTADOS 9:16 -->
    <ReelsStoryStudioModal
      :show="showReelsStudioModal"
      :initial-payload="reelsStudioPayload"
      :reseller-ref="currentResellerId"
      :store-name="resellerStore.sessionUser?.storeName || resellerStore.sessionUser?.name || 'StreamePro Distribuidor'"
      :contact-phone="resellerStore.sessionUser?.contactNumber || resellerStore.sessionUser?.whatsapp || '+54 9 11 4050-6070'"
      :promo-code="activeResellerPromoCode"
      :website-domain="'streamepro.me'"
      @close="showReelsStudioModal = false; reelsStudioPayload = null"
      @open-flyer="(payload) => { showReelsStudioModal = false; flyerInitialProduct = payload; showFlyerModal = true }"
    />
  </div>
</template>
