<script setup>
import { ref, computed, onMounted, onUnmounted, watch, defineAsyncComponent } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useCartStore } from '../store/cart'
import { useAdminStore, PLATFORM_PLANS } from '../store/admin'
import { useToastStore } from '../store/toast'
import { sendLocalNotification } from '../services/notifications'
import { sendNotifyGateway } from '../services/notifyGateway'
import { saveReceipt, processReceiptFile } from '../services/receiptCloudStorage'
import { getRememberedSession } from '../services/biometrics'
import { TRUST_METRICS } from '../services/customerReviewsData'
import { computeReferrerRewardBreakdown, normalizePromoCode } from '../utils/marketing'
import { parseComboDevices, formatComboDevicesLabel, calculateCustomComboQuote } from '../services/officialCombosData'
import { getStreamingBrandMeta } from '../services/streamingBrandMeta'
import { enrichStreamingPlanWithOfficialAR } from '../services/streamingPricingEngine'
import { PUBLIC_GAMING_GENRE_CATEGORIES, matchesGamingCategoryFilter, resolveNormalizedGamingTaxonomy } from '../services/gamingTaxonomy'

const SharePlaqueModal = defineAsyncComponent(() => import('../components/SharePlaqueModal.vue'))
const GiveawaysSection = defineAsyncComponent(() => import('../components/GiveawaysSection.vue'))
const GiftCardModal = defineAsyncComponent(() => import('../components/GiftCardModal.vue'))
const UserProfileModal = defineAsyncComponent(() => import('../components/UserProfileModal.vue'))
const CustomerToolsHubModal = defineAsyncComponent(() => import('../components/CustomerToolsHubModal.vue'))
const GamerToolsModal = defineAsyncComponent(() => import('../components/GamerToolsModal.vue'))

const showUserProfileModal = ref(false)
const openUserProfileModal = () => {
  showUserProfileModal.value = true
}

const showCustomerToolsModal = ref(false)
const customerToolsModalTab = ref('calculator')
const openCustomerToolsModal = (tab = 'calculator') => {
  showGamingAttentionPopup.value = false
  customerToolsModalTab.value = tab
  showCustomerToolsModal.value = true
}

const isToolsHubExpanded = ref(false)
const selectedQuickTool = ref('')
const handleQuickToolSelect = (e) => {
  const val = e.target.value
  if (val) {
    openCustomerToolsModal(val)
    selectedQuickTool.value = ''
  }
}

const showGamerToolsModal = ref(false)
const gamerToolsModalTab = ref('calculator')
const openGamerToolsModal = (tab = 'calculator') => {
  showGamingAttentionPopup.value = false
  gamerToolsModalTab.value = tab
  showGamerToolsModal.value = true
}

const route = useRoute()
const router = useRouter()
const cartStore = useCartStore()
const adminStore = useAdminStore()
const toast = useToastStore()

// Formateo del badge de dispositivos de combos según mención en texto o valor manual
const formatDevicesBadge = (pkg) => {
  if (!pkg) return '1 Dispositivo'
  if (pkg.devicesLabel) return pkg.devicesLabel
  const count = parseComboDevices(pkg)
  return formatComboDevicesLabel(count)
}

// Detección de sesión activa de Administrador para previsualización cuando la tienda está oculta
const isAdminRemembered = ref(false)
const isAdminUser = computed(() => {
  return Boolean(isAdminRemembered.value || route.query.preview === 'admin')
})

// (getInitialClientForm & clientForm moved to top)

// Determina si es venta directa oficial (sin intermediario) o referida por revendedor
const isDirectSale = computed(() => {
  return !clientForm.value.selectedResellerId || clientForm.value.selectedResellerId === 'DIRECT'
})

// Configuración de Tienda de Revendedor Activo y visibilidad categórica
const currentReseller = computed(() => {
  if (isDirectSale.value) return null
  return adminStore.resellers.find(r => r.id === clientForm.value.selectedResellerId) || null
})

const resellerShopConfig = computed(() => {
  return currentReseller.value?.shopConfig || null
})

// Control de visibilidad pública de cada rubro según tienda central y preferencias del distribuidor
const isStreamingNavVisible = computed(() => {
  if (resellerShopConfig.value) {
    return resellerShopConfig.value.showStreaming !== false
  }
  return true
})

const isCombosNavVisible = computed(() => {
  if (resellerShopConfig.value) {
    return resellerShopConfig.value.showCombos !== false
  }
  return true
})

const isGamingNavVisible = computed(() => {
  if (resellerShopConfig.value) {
    return resellerShopConfig.value.showGaming !== false
  }
  return true
})

const isGiveawaysNavVisible = computed(() => true)

const isPhysicalNavVisible = computed(() => {
  const baseVisible = Boolean(adminStore.isStoreVisible && adminStore.isPhysicalStoreVisible)
  if (!baseVisible) return false
  if (resellerShopConfig.value) {
    return Boolean(resellerShopConfig.value.showPhysical)
  }
  return true
})

// Mapeo dinámico y enriquecido de íconos para categorías del catálogo físico
const getCategoryIcon = (catId, catName = '') => {
  const id = String(catId || '').toLowerCase()
  const name = String(catName || '').toLowerCase()
  if (id === 'virales' || name.includes('viral')) return '🔥'
  if (id === 'perfumes' || name.includes('perfum')) return '🌸'
  if (id === 'hogar' || name.includes('hogar') || name.includes('deco')) return '🏠'
  if (id.includes('juguet') || name.includes('juguet')) return '🎮'
  if (id.includes('celular') || name.includes('celular') || name.includes('telef')) return '📱'
  if (id === 'herramientas' || name.includes('herramienta')) return '🔧'
  if (id === 'auriculares' || name.includes('audio') || name.includes('auricular')) return '🎧'
  if (id === 'belleza' || name.includes('belleza') || name.includes('cuidado')) return '✨'
  if (id === 'smartwatch' || name.includes('reloj') || name.includes('watch')) return '⌚'
  if (id.includes('madre') || name.includes('madre') || name.includes('regalo')) return '🎁'
  if (id === 'bazar' || name.includes('bazar') || name.includes('cocina')) return '🍳'
  if (id === 'electronica' || name.includes('electr')) return '⚡'
  if (id === 'luces' || name.includes('iluminac') || name.includes('lampara')) return '💡'
  if (id === 'auto' || name.includes('vehicul') || name.includes('auto')) return '🚗'
  return '📦'
}

const showSharePlaqueModal = ref(false)
const sharePlaquePayload = ref(null)

const parseArsNum = (v) => {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  return Number(String(v || '').replace(/[^0-9]/g, '')) || 0
}

const getStreamingPlansDisplay = (prod) => {
  return adminStore.pricingCatalog?.[prod?.platform]?.plans || prod?.plans || {}
}

const getStreamingPlansKeys = (prod) => {
  return Object.keys(getStreamingPlansDisplay(prod))
}

const getMinStreamingPrice = (prod) => {
  const prices = Object.values(getStreamingPlansDisplay(prod))
    .map(p => Number(p?.clientPrice || 0))
    .filter(n => Number.isFinite(n) && n > 0)
  return prices.length > 0 ? Math.min(...prices) : 0
}

const STREAMING_BRAND_METADATA = {
  Netflix: {
    badge: '4K ULTRA HD • HDR10',
    deliveryBadge: '🟢 10-15m',
    badgeClass: 'bg-red-500/15 text-red-400 border-red-500/30',
    accentGlow: 'hover:shadow-[0_0_30px_rgba(229,9,20,0.22)]',
    borderClass: 'border-white/[0.08] hover:border-red-500/50',
    gradientBg: 'from-red-950/25 via-slate-900/90 to-slate-950',
    accentColor: 'text-red-400',
    iconSvg: `<svg class="w-5 h-5 text-red-500" viewBox="0 0 24 24" fill="currentColor"><path d="M4 2h4.5l7.5 13.5V2H20v20h-4.5L8 8.5V22H4V2z"/></svg>`,
    warranty: 'Garantía Oficial Netflix Argentina',
    highlights: [
      'PIN Privado: 4 dígitos exclusivo.',
      'Sin bloqueo hogar: En Argentina (actualizar hogar).',
      'Renovación mensual: Misma cuenta mes a mes (Modificación de cuenta).'
    ]
  },
  'Netflix Perfil Extra': {
    badge: '⭐ SIN BLOQUEO',
    deliveryBadge: '🟢 10-15m',
    badgeClass: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
    accentGlow: 'hover:shadow-[0_0_30px_rgba(244,63,94,0.22)]',
    borderClass: 'border-white/[0.08] hover:border-rose-500/50',
    gradientBg: 'from-rose-950/25 via-slate-900/90 to-slate-950',
    accentColor: 'text-rose-400',
    iconSvg: `<svg class="w-5 h-5 text-rose-500" viewBox="0 0 24 24" fill="currentColor"><path d="M4 2h4.5l7.5 13.5V2H20v20h-4.5L8 8.5V22H4V2z"/><circle cx="19" cy="5" r="3" fill="#22c55e"/></svg>`,
    warranty: 'Garantía Oficial Netflix Argentina',
    highlights: [
      'PIN Privado: 4 dígitos exclusivo.',
      'Sin bloqueo hogar: En Argentina (Smart TV directa).',
      'Renovación mensual: Misma cuenta mes a mes (Modificación de cuenta).'
    ]
  },
  'Disney+': {
    badge: '4K UHD • IMAX ENHANCED',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    accentGlow: 'hover:shadow-[0_0_30px_rgba(0,168,255,0.22)]',
    borderClass: 'border-white/[0.08] hover:border-sky-500/50',
    gradientBg: 'from-blue-950/30 via-slate-900/90 to-slate-950',
    accentColor: 'text-sky-300',
    iconSvg: `<svg class="w-5 h-5 text-sky-400" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.4 7.4h7.6l-6.2 4.5 2.4 7.4-6.2-4.5-6.2 4.5 2.4-7.4-6.2-4.5h7.6z"/></svg>`,
    highlights: ['Disney + Pixar + Marvel + ESPN', 'Perfil 100% privado con PIN', 'Soporte prioritario y garantía SLA']
  },
  Max: {
    badge: 'PLATINO 4K • DOLBY ATMOS',
    badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    accentGlow: 'hover:shadow-[0_0_30px_rgba(99,102,241,0.22)]',
    borderClass: 'border-white/[0.08] hover:border-indigo-500/50',
    gradientBg: 'from-indigo-950/30 via-slate-900/90 to-slate-950',
    accentColor: 'text-indigo-300',
    iconSvg: `<svg class="w-5 h-5 text-indigo-400" viewBox="0 0 24 24" fill="currentColor"><path d="M4 4h4l4 7 4-7h4v16h-4v-9l-4 7-4-7v9H4V4z"/></svg>`,
    highlights: ['Series HBO completas y estrenos Warner', 'Audio envolvente Dolby Atmos', 'PIN personal de 4 dígitos']
  },
  Spotify: {
    badge: 'AUDIO HI-FI • 320 KBPS',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    accentGlow: 'hover:shadow-[0_0_30px_rgba(16,185,129,0.22)]',
    borderClass: 'border-white/[0.08] hover:border-emerald-500/50',
    gradientBg: 'from-emerald-950/25 via-slate-900/90 to-slate-950',
    accentColor: 'text-emerald-400',
    iconSvg: `<svg class="w-5 h-5 text-emerald-400" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm4.586 14.424a.625.625 0 01-.86.208c-2.355-1.44-5.32-1.766-8.814-.967a.625.625 0 11-.28-1.22c3.822-.876 7.1-.508 9.746 1.119a.625.625 0 01.208.86zm1.226-2.727a.782.782 0 01-1.077.257c-2.695-1.656-6.804-2.135-9.992-1.168a.782.782 0 11-.456-1.498c3.642-1.106 8.188-.574 11.268 1.332a.782.782 0 01.257 1.077zm.106-2.836C14.69 8.905 9.387 8.73 6.307 9.664a.937.937 0 11-.544-1.792c3.535-1.073 9.404-.87 12.87 1.188a.938.938 0 11-.97 1.604z"/></svg>`,
    highlights: ['Música ilimitada sin publicidad', 'Descargas offline de playlists', 'Calidad máxima 320 kbps']
  },
  IPTV: {
    badge: 'FHD 1080P • +1200 CANALES',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    accentGlow: 'hover:shadow-[0_0_30px_rgba(245,158,11,0.22)]',
    borderClass: 'border-white/[0.08] hover:border-amber-500/50',
    gradientBg: 'from-amber-950/25 via-slate-900/90 to-slate-950',
    accentColor: 'text-amber-400',
    iconSvg: `<svg class="w-5 h-5 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="15" rx="2" ry="2"></rect><polyline points="17 2 12 7 7 2"></polyline></svg>`,
    highlights: ['Fútbol argentino y eventos en vivo', '+1200 Canales en vivo FHD sin cortes', 'Compatible con Smart TV y celular']
  },
  'Prime Video': {
    badge: '4K ULTRA HD • ORIGINALS',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
    accentGlow: 'hover:shadow-[0_0_30px_rgba(6,182,212,0.22)]',
    borderClass: 'border-white/[0.08] hover:border-cyan-500/50',
    gradientBg: 'from-cyan-950/25 via-slate-900/90 to-slate-950',
    accentColor: 'text-cyan-400',
    iconSvg: `<svg class="w-5 h-5 text-cyan-400" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>`,
    highlights: ['Series Amazon Originals y cine', 'Audio 5.1 y resolución 4K HDR', 'Perfil individual con PIN exclusivo']
  },
  'YouTube Premium': {
    badge: '4K 60FPS • SIN PUBLICIDAD',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    accentGlow: 'hover:shadow-[0_0_30px_rgba(244,63,94,0.22)]',
    borderClass: 'border-white/[0.08] hover:border-rose-500/50',
    gradientBg: 'from-rose-950/25 via-slate-900/90 to-slate-950',
    accentColor: 'text-rose-400',
    iconSvg: `<svg class="w-5 h-5 text-rose-400" viewBox="0 0 24 24" fill="currentColor"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>`,
    highlights: ['Sin anuncios en toda la app', 'YouTube Music en segundo plano', 'Activación a tu propio correo']
  },
  'Canva Pro': {
    badge: 'MAGIC STUDIO • KIT DE MARCAS',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    accentGlow: 'hover:shadow-[0_0_30px_rgba(168,85,247,0.22)]',
    borderClass: 'border-white/[0.08] hover:border-purple-500/50',
    gradientBg: 'from-purple-950/25 via-slate-900/90 to-slate-950',
    accentColor: 'text-purple-400',
    iconSvg: `<svg class="w-5 h-5 text-purple-400" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`,
    highlights: ['Plantillas y fotos premium ilimitadas', 'Eliminador de fondos con 1 clic', 'Activación a tu propio correo']
  }
}

const getStreamingMeta = (platform) => {
  const base = STREAMING_BRAND_METADATA[platform] || getStreamingBrandMeta(platform) || {
    badge: 'CALIDAD PREMIUM',
    deliveryBadge: '🟢 10-15m',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    accentGlow: 'hover:shadow-[0_0_30px_rgba(56,189,248,0.2)]',
    borderClass: 'border-white/[0.08] hover:border-sky-500/50',
    gradientBg: 'from-slate-900 via-slate-900/90 to-slate-950',
    accentColor: 'text-sky-300',
    iconSvg: `<svg class="w-5 h-5 text-sky-400" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 100 20 10 10 0 000-20z"/></svg>`,
    highlights: ['Perfil individual garantizado', 'Soporte y reemplazo inmediato', 'Entrega en 10-60 min'],
    description: '',
    warranty: '',
    instructions: ''
  }
  const custom = adminStore.pricingCatalog?.[platform]
  if (!custom) return base

  const customHighlights = (Array.isArray(custom.highlights) && custom.highlights.length)
    ? custom.highlights
    : ((Array.isArray(custom.features) && custom.features.length) ? custom.features : base.highlights)

  return {
    ...base,
    badge: custom.badge || custom.quality || base.badge,
    deliveryBadge: custom.deliveryBadge || custom.deliveryTime || base.deliveryBadge,
    highlights: customHighlights,
    description: custom.description || base.description || '',
    warranty: custom.warranty || base.warranty || '',
    instructions: custom.instructions || base.instructions || ''
  }
}

const activeCardPlans = ref({})

const getActiveCardPlanKey = (prod) => {
  if (!prod) return ''
  const plans = getStreamingPlansDisplay(prod)
  const keys = Object.keys(plans)
  if (!keys.length) return ''
  const current = activeCardPlans.value[prod.id]
  if (current && plans[current]) return current
  return keys[0]
}

const setActiveCardPlan = (prod, pKey) => {
  if (!prod || !pKey) return
  activeCardPlans.value = { ...activeCardPlans.value, [prod.id]: pKey }
}

const getActiveCardPlan = (prod) => {
  const plans = getStreamingPlansDisplay(prod)
  const key = getActiveCardPlanKey(prod)
  return plans[key] || { label: 'Plan Estándar', clientPrice: getMinStreamingPrice(prod) }
}

const openConfigWithActivePlan = (product) => {
  if (!product) return
  const key = getActiveCardPlanKey(product)
  openConfig(product, key)
}

const getPlanFeatureHint = (plan) => {
  if (!plan) return 'Entrega rápida con PIN exclusivo'
  const units = Number(plan.units || 1)
  if (units === 1) return '1 Perfil individual con PIN privado • 1 Pantalla simultánea'
  if (units === 2) return '2 Dispositivos simultáneos • Ideal para compartir con alguien más'
  if (units === 3) return '3 Dispositivos simultáneos • Perfiles con PIN individual'
  return 'Cuenta Completa exclusiva • Acceso total para todo tu hogar'
}

const openSharePlaqueForPackage = (pkg) => {
  const opt = getSelectedComboOption(pkg)
  const promo = parseArsNum(opt?.promoPrice ?? pkg.promoPrice)
  const orig = parseArsNum(opt?.originalPrice ?? pkg.originalPrice)
  const disc = orig > promo && orig > 0 ? Math.round(((orig - promo) / orig) * 100) : 0
  const optBadge = opt ? String(opt.label || '') : ''
  sharePlaquePayload.value = {
    mode: 'single',
    productType: 'package',
    id: pkg.id,
    title: opt ? `${pkg.title} (${optBadge})` : pkg.title,
    subtitle: optBadge
      ? `${optBadge} · ${pkg.description || `${(pkg.services || []).length} Plataformas oficiales`}`
      : (pkg.description || `${(pkg.services || []).length} Plataformas oficiales con perfil privado`),
    priceNumeric: promo,
    originalPrice: orig > promo ? orig : 0,
    discountPct: disc,
    tag: pkg.badge || `COMBO ${(pkg.services || []).length} EN 1`,
    image: pkg.image || '/flyers/combos/combo-default.jpg',
    services: opt?.services || pkg.services || []
  }
  showSharePlaqueModal.value = true
}

const openSharePlaqueForPhysical = (prod) => {
  if (!isPhysicalNavVisible.value) {
    toast.add('La tienda física está temporalmente desactivada.', 'warning')
    return
  }
  const priceNum = parseArsNum(prod.priceNumeric || prod.price)
  const origNum = prod.hasDiscount ? parseArsNum(prod.originalPriceNumeric || prod.originalPrice) : 0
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
    tag: prod.categoryName || 'TIENDA FÍSICA'
  }
  showSharePlaqueModal.value = true
}

const openSharePlaqueForGaming = (game, licenseType = null, format = 'story') => {
  const lic = licenseType || getGameSelectedLicense(game.id)
  const chosenPrice = lic === 'primary'
    ? Number(game.effectivePrimaryPrice || game.effectiveSecondaryPrice || 0)
    : Number(game.effectiveSecondaryPrice || game.effectivePrimaryPrice || 0)
  sharePlaquePayload.value = {
    mode: 'single',
    productType: 'gaming',
    format: format || 'story',
    id: game.id,
    licenseType: lic,
    title: game.title,
    subtitle: `${game.platform || 'PS4 / PS5'} · Cuenta ${lic === 'primary' ? 'Primaria (Tu Usuario)' : 'Secundaria'} · Entrega 60/90 min`,
    priceNumeric: chosenPrice,
    image: game.image || '',
    tag: `${game.platform || 'DIGITAL'} · ${lic === 'primary' ? 'PRIMARIA' : 'SECUNDARIA'}`,
    platform: game.platform || 'PS4 / PS5'
  }
  showSharePlaqueModal.value = true
}

const openSharePlaqueForStreaming = (prod) => {
  const plansObj = getStreamingPlansDisplay(prod)
  const minPrice = getMinStreamingPrice(prod)
  const planNames = Object.values(plansObj).slice(0, 3).map(p => p.label).join(' · ')
  const meta = getStreamingMeta(prod.platform)
  sharePlaquePayload.value = {
    mode: 'single',
    productType: 'streaming',
    id: prod.platform || prod.id,
    platform: prod.platform,
    title: prod.name,
    subtitle: planNames || prod.description || 'Perfiles oficiales 4K con PIN privado',
    priceNumeric: minPrice,
    image: prod.image || '',
    tag: prod.platform ? `${prod.platform.toUpperCase()} 4K` : 'STREAMING 4K',
    quality: meta?.badge || '4K ULTRA HD • HDR10',
    delivery: meta?.deliveryBadge || '🟢 10-15m',
    highlights: meta?.highlights || ['4K Ultra HD', 'PIN Privado Exclusivo', 'Garantía 30 Días']
  }
  showSharePlaqueModal.value = true
}

const openSharePlaqueForWishlist = () => {
  const wishIds = new Set(gamingWishlistIds.value || [])
  const favGames = (adminStore.processedGamingProducts || []).filter(g => wishIds.has(g.id))
  if (favGames.length === 0) {
    toast.add('Agregá juegos a favoritos ❤️ para generar tu placa compartida.', 'info')
    return
  }
  sharePlaquePayload.value = {
    mode: favGames.length === 1 ? 'single' : 'multi',
    productType: 'gaming',
    id: favGames.length === 1 ? favGames[0].id : '',
    licenseType: favGames.length === 1 ? getGameSelectedLicense(favGames[0].id) : undefined,
    title: favGames.length === 1
      ? favGames[0].title
      : `Mi Top ${Math.min(favGames.length, 4)} Juegos Favoritos`,
    subtitle: favGames.length === 1
      ? `${favGames[0].platform || 'PS4 / PS5'} · Entrega 60/90 min`
      : `${favGames.length} título${favGames.length > 1 ? 's' : ''} seleccionado${favGames.length > 1 ? 's' : ''} · Catálogo Oficial`,
    priceNumeric: favGames.length === 1
      ? Number(getGameSelectedLicense(favGames[0].id) === 'primary'
          ? (favGames[0].effectivePrimaryPrice || favGames[0].effectiveSecondaryPrice || 0)
          : (favGames[0].effectiveSecondaryPrice || favGames[0].effectivePrimaryPrice || 0))
      : 0,
    image: favGames[0].image || '',
    tag: favGames.length === 1 ? (favGames[0].platform || 'GAMING') : 'MIS FAVORITOS',
    items: favGames.slice(0, 4).map(g => {
      const lic = getGameSelectedLicense(g.id)
      const price = lic === 'primary'
        ? Number(g.effectivePrimaryPrice || g.effectiveSecondaryPrice || 0)
        : Number(g.effectiveSecondaryPrice || g.effectivePrimaryPrice || 0)
      return {
        id: g.id,
        itemType: 'gaming',
        title: g.title,
        subtitle: `${g.platform || 'PS4/PS5'} · ${lic === 'primary' ? 'Primaria' : 'Secundaria'}`,
        priceNumeric: price,
        image: g.image || '',
        tag: g.platform || 'GAMING'
      }
    })
  }
  showSharePlaqueModal.value = true
}

const openSharePlaqueForCart = () => {
  const items = cartStore.items || []
  if (items.length === 0) {
    toast.add('Tu carrito está vacío.', 'info')
    return
  }
  const gamesList = adminStore.processedGamingProducts || []
  const firstImg = items[0]?.image || (items[0]?.gameId ? gamesList.find(g => g.id === items[0].gameId)?.image : '') || ''
  sharePlaquePayload.value = {
    mode: items.length === 1 ? 'single' : 'multi',
    productType: items[0]?.itemType === 'physical' ? 'physical' : items[0]?.itemType === 'gaming' ? 'gaming' : items[0]?.itemType === 'package' ? 'package' : items[0]?.itemType === 'giftcard' ? 'giftcard' : 'streaming',
    id: items.length === 1 ? (items[0].gameId || items[0].platform || items[0].id || '') : '',
    licenseType: items.length === 1 ? (items[0].licenseType || 'primary') : undefined,
    title: items.length === 1 ? items[0].name : `Mi Selección (${items.length} productos)`,
    subtitle: items.length === 1
      ? `${items[0].platform || items[0].planLabel || 'Oficial'} · Pedido verificado`
      : `${items.length} productos elegidos · Total estimado $${Number(cartStore.total || 0).toLocaleString('es-AR')} ARS`,
    priceNumeric: items.length === 1 ? Number(items[0].clientPrice || 0) : Number(cartStore.total || 0),
    image: firstImg,
    tag: items[0]?.platform || 'PEDIDO OFICIAL',
    items: items.slice(0, 4).map(it => {
      const matchedGame = it.gameId ? gamesList.find(g => g.id === it.gameId) : null
      return {
        id: it.gameId || it.id || '',
        itemType: it.itemType || (it.gameId ? 'gaming' : 'streaming'),
        title: it.name,
        subtitle: it.planLabel || it.platform || 'Oficial',
        priceNumeric: Number(it.clientPrice || 0) * Number(it.quantity || 1),
        image: it.image || matchedGame?.image || '',
        tag: it.platform || (it.itemType === 'physical' ? 'TIENDA' : 'DIGITAL')
      }
    })
  }
  showSharePlaqueModal.value = true
}

// Comprobante de Pago en Mini Nube (JPG, PNG, WEBP, PDF)
const receiptFile = ref(null) // { fileName, fileType, fileSize, dataUrl }
const isProcessingReceipt = ref(false)

const handleReceiptFileChange = async (event) => {
  const file = event.target.files?.[0]
  if (!file) return

  if (file.size > 15 * 1024 * 1024) {
    toast.add('El archivo es demasiado grande (máximo 15 MB)', 'error')
    return
  }

  isProcessingReceipt.value = true
  try {
    const processed = await processReceiptFile(file)
    receiptFile.value = processed
    toast.add(`✓ Comprobante cargado a la mini nube: ${processed.fileName}`, 'success')
  } catch (err) {
    toast.add(err.message || 'Error al procesar el archivo de comprobante', 'error')
    receiptFile.value = null
  } finally {
    isProcessingReceipt.value = false
  }
}

const removeReceiptFile = () => {
  receiptFile.value = null
}

const defaultBaseProducts = [
  { 
    id: 1, 
    name: 'Netflix Premium Ultra HD', 
    category: 'Streaming', 
    platform: 'Netflix',
    badge: '4K ULTRA HD • HDR10',
    deliveryTime: '🟢 10-15m',
    specs: '4K ULTRA HD • HDR10',
    description: 'Calidad 4K ULTRA HD • HDR10 con perfiles privados con PIN exclusivo y renovación mes a mes en la misma cuenta.',
    features: [
      '4K ULTRA HD • HDR10',
      'Entrega inmediata: 🟢 10-15m',
      'PIN Privado de 4 dígitos',
      'Renovación mes a mes misma cuenta (Modificación de cuenta)'
    ],
    plans: PLATFORM_PLANS.Netflix?.plans || {}
  },
  { 
    id: 101, 
    name: 'Netflix Perfil Extra', 
    category: 'Streaming', 
    platform: 'Netflix Perfil Extra',
    badge: '⭐ SIN BLOQUEO',
    deliveryTime: '🟢 10-15m',
    specs: '4K ULTRA HD • HDR10',
    description: '1 Perfil Extra oficial sin bloqueo de hogar en Argentina. PIN Privado de 4 dígitos y renovación mes a mes en la misma cuenta.',
    features: [
      'Sin bloqueo de hogar en Smart TV',
      'Entrega inmediata: 🟢 10-15m',
      'PIN Privado de 4 dígitos exclusivo',
      'Calidad 4K ULTRA HD • HDR10',
      'Renovación mes a mes en la misma cuenta'
    ],
    plans: PLATFORM_PLANS['Netflix Perfil Extra']?.plans || {
      'perfil_extra': {
        label: '1 Perfil Extra (Sin Bloqueo de Hogar)',
        units: 1,
        type: 'perfil_extra',
        providerCost: 8000,
        resellerProfit: 2000,
        clientPrice: 10000
      }
    }
  },
  { 
    id: 2, 
    name: 'Spotify Familiar Individual', 
    category: 'Musica', 
    platform: 'Spotify',
    description: 'Música ilimitada sin anuncios y reproducción offline.',
    plans: PLATFORM_PLANS.Spotify.plans
  },
  { 
    id: 3, 
    name: 'Max Platino Estándar', 
    category: 'Streaming', 
    platform: 'Max',
    description: 'Series de HBO, películas de Warner y transmisiones en vivo.',
    plans: PLATFORM_PLANS.Max.plans
  },
  { 
    id: 4, 
    name: 'Disney+ / Star+ Combo', 
    category: 'Streaming', 
    platform: 'Disney+',
    description: 'Todo el contenido de Disney, Pixar, Marvel y deportes ESPN.',
    plans: PLATFORM_PLANS['Disney+'].plans
  },
  { 
    id: 5, 
    name: 'IPTV MagisTV Pro 1 Mes', 
    category: 'IPTV', 
    platform: 'IPTV',
    description: '+1200 canales en vivo, FHD, 24/7 y eventos deportivos.',
    plans: PLATFORM_PLANS.IPTV.plans
  },
  { 
    id: 6, 
    name: 'Amazon Prime Video 4K', 
    category: 'Streaming', 
    platform: 'Prime Video',
    description: 'Series Amazon Originals, estrenos y películas en 4K UHD.',
    plans: PLATFORM_PLANS['Prime Video']?.plans || {}
  },
  { 
    id: 7, 
    name: 'YouTube Premium & Music', 
    category: 'Streaming', 
    platform: 'YouTube Premium',
    description: 'Videos sin publicidad, descargas y YouTube Music en segundo plano.',
    plans: PLATFORM_PLANS['YouTube Premium']?.plans || {},
    requiresActivationEmail: true
  },
  { 
    id: 8, 
    name: 'Canva Pro', 
    category: 'Diseño & Productividad', 
    platform: 'Canva Pro',
    description: 'Acceso ilimitado a plantillas premium, eliminador de fondos con 1 clic y kit de marcas oficial a tu propio correo.',
    plans: PLATFORM_PLANS['Canva Pro']?.plans || {},
    requiresActivationEmail: true
  }
]

const products = computed(() => {
  const baseList = defaultBaseProducts.map(p => {
    const custom = adminStore.pricingCatalog?.[p.platform]
    if (!custom) return p
    return {
      ...p,
      name: custom.name || p.name,
      imageUrl: custom.imageUrl || custom.image || p.imageUrl || p.image,
      image: custom.imageUrl || custom.image || p.image,
      badge: custom.badge || custom.quality || p.badge,
      deliveryTime: custom.deliveryBadge || custom.deliveryTime || p.deliveryTime,
      description: custom.description || p.description,
      features: (Array.isArray(custom.highlights) && custom.highlights.length) ? custom.highlights : ((Array.isArray(custom.features) && custom.features.length) ? custom.features : p.features),
      plans: custom.plans || p.plans
    }
  })

  const existingPlatforms = new Set(baseList.map(p => p.platform))
  const catalog = adminStore.pricingCatalog || {}
  let nextId = 500
  Object.keys(catalog).forEach(platKey => {
    if (!existingPlatforms.has(platKey)) {
      const platData = catalog[platKey] || {}
      baseList.push({
        id: nextId++,
        name: platData.name || platKey,
        category: 'Streaming',
        platform: platKey,
        imageUrl: platData.imageUrl || platData.image || '',
        image: platData.imageUrl || platData.image || '',
        badge: platData.badge || platData.quality || '⭐ OFICIAL',
        deliveryTime: platData.deliveryBadge || platData.deliveryTime || '🟢 10-15m',
        specs: platData.quality || 'FULL HD / 4K',
        description: platData.description || 'Suscripción oficial con activación garantizada y soporte.',
        features: platData.features || platData.highlights || ['Entrega rápida garantizada', 'Soporte y reemplazo inmediato', 'Garantía oficial'],
        plans: platData.plans || {}
      })
    }
  })

  return baseList.filter(p => Boolean(catalog[p.platform]))
})

// Modal de Configuración
const selectedProduct = ref(null)
const selectedPlanKey = ref('1_perfil')
const customProfiles = ref([])
const showConfigModal = ref(false)
const pinPreference = ref('same')
const isProfilesExpanded = ref(true)
const activationEmail = ref('')

// Modal de Ficha Técnica / +info para Streaming
const showStreamingInfoModal = ref(false)
const selectedStreamingInfo = ref(null)

const openStreamingInfo = (product) => {
  selectedStreamingInfo.value = product
  showStreamingInfoModal.value = true
}

const openConfigFromInfo = () => {
  if (selectedStreamingInfo.value) {
    const prod = selectedStreamingInfo.value
    showStreamingInfoModal.value = false
    openConfig(prod)
  }
}

// Enlace dinámico a subsecciones para preservar el slug del distribuidor en la barra de URL
const getSectionLink = (sec) => {
  const slug = route.params.shopSlug || currentReseller.value?.shopConfig?.slug
  if (slug) {
    if (sec === 'home' || sec === '/' || !sec) return `/${slug}`
    if (sec === 'digital' || sec === 'streaming' || sec === 'suscripciones') return `/${slug}/suscripciones`
    if (sec === 'packages' || sec === 'combos') return `/${slug}/combos`
    if (sec === 'gaming' || sec === 'juegos') return `/${slug}/juegos`
    if (sec === 'physical' || sec === 'tienda') return `/${slug}/tienda`
    if (sec === 'sorteos') return `/${slug}/sorteos`
    return `/${slug}/${sec}`
  }
  if (sec === 'home' || sec === '/' || !sec) return '/'
  if (sec === 'digital' || sec === 'streaming' || sec === 'suscripciones') return '/suscripciones'
  if (sec === 'packages' || sec === 'combos') return '/combos'
  if (sec === 'gaming' || sec === 'juegos') return '/juegos'
  if (sec === 'physical' || sec === 'tienda') return '/tienda'
  if (sec === 'sorteos') return '/sorteos'
  return `/${sec}`
}

// Detección de Sección Activa según Ruta y Parámetros
const currentPageSection = computed(() => {
  const p = route.path.toLowerCase()
  const sectionParam = String(route.params.section || '').toLowerCase()
  if (['suscripciones', 'streaming', 'digital'].includes(sectionParam)) return 'digital'
  if (['combos', 'paquetes', 'ofertas'].includes(sectionParam)) return 'packages'
  if (['juegos', 'gaming', 'videojuegos', 'ps5', 'ps4', 'ps3', 'playstation'].includes(sectionParam)) return 'gaming'
  if (['tienda', 'catalogo', 'productos', 'p', 'fisico', 'fisicos'].includes(sectionParam)) return 'physical'
  if (['sorteos', 'sorteo', 'descuentos', 'embajadores'].includes(sectionParam)) return 'sorteos'

  if (['/suscripciones', '/streaming', '/digital'].some(prefix => p === prefix || p.startsWith(prefix + '/'))) return 'digital'
  if (['/combos', '/paquetes', '/ofertas'].some(prefix => p === prefix || p.startsWith(prefix + '/'))) return 'packages'
  if (['/juegos', '/gaming', '/videojuegos', '/ps5', '/ps4', '/ps3', '/playstation', '/juego', '/j'].some(prefix => p === prefix || p.startsWith(prefix + '/'))) return 'gaming'
  if (['/tienda', '/catalogo', '/productos', '/p'].some(prefix => p === prefix || p.startsWith(prefix + '/'))) return 'physical'
  if (['/sorteos', '/sorteo', '/descuentos', '/embajadores'].some(prefix => p === prefix || p.startsWith(prefix + '/'))) return 'sorteos'
  if (route.query.sec === 'digital' || route.query.sec === 'suscripciones') return 'digital'
  if (route.query.sec === 'packages' || route.query.sec === 'combos') return 'packages'
  if (route.query.sec === 'gaming' || route.query.sec === 'juegos') return 'gaming'
  if (route.query.sec === 'physical' || route.query.sec === 'tienda') return 'physical'
  if (route.query.sec === 'sorteos' || route.query.sorteo) return 'sorteos'
  return 'home'
})

// Sección Activa en Tienda: 'all' (Todo el Catálogo) | 'digital' (Streaming) | 'physical' (Productos Físicos) | 'packages' (Combos) | 'sorteos'
const storeSection = ref('all')
const highlightedPackageId = ref(null)

watch(currentPageSection, (sec) => {
  storeSection.value = sec === 'home' ? 'all' : sec
  if (storeSection.value === 'gaming' && !adminStore.isGamingCatalogLoaded) {
    adminStore.loadFullGamingCatalog().catch(() => {})
  }
}, { immediate: true })

watch(storeSection, (sec) => {
  if (sec === 'gaming' && !adminStore.isGamingCatalogLoaded) {
    adminStore.loadFullGamingCatalog().catch(() => {})
  }
})

// ==========================================
// CUPONES PROMOCIONALES & USUARIOS DESCUENTO EN CARRITO
// ==========================================
const promoCodeInput = ref('')
const activePromoBanner = ref(null)

const activePromoPlaqueLabel = computed(() => {
  const active = cartStore.appliedCoupon || activePromoBanner.value
  if (!active) return ''
  if (active.isDiscountUserCode && active.discountByCategory) {
    const maxPct = Math.max(
      Number(active.discountByCategory.streaming || 0),
      Number(active.discountByCategory.gaming || 0),
      Number(active.discountByCategory.packages || 0),
      Number(active.discountByCategory.physical || 0)
    )
    return maxPct > 0 ? `Hasta ${maxPct}% OFF` : ''
  }
  if (active.type === 'fixed') return `$${Number(active.value || 0).toLocaleString()} OFF`
  return active.value ? `${active.value}% OFF` : ''
})

const clearActivePromo = () => {
  activePromoBanner.value = null
  cartStore.removeCoupon()
  try { localStorage.removeItem('streamepro_active_promo') } catch {}
}

const syncPersistedPromoBanner = (announceToast = false) => {
  let saved = ''
  try { saved = normalizePromoCode(localStorage.getItem('streamepro_active_promo') || '') } catch {}
  if (!saved) {
    activePromoBanner.value = null
    return
  }
  const found = adminStore.findActivePromoByCode(saved)
  if (!found) return
  activePromoBanner.value = found
  if (announceToast) {
    toast.add(`🏷️ Código ${found.code} activado: disfruta porcentajes ajustados al agregar al carrito`, 'success')
  }
  if (!cartStore.appliedCoupon && cartStore.items.length > 0) {
    const res = adminStore.validatePromoCode(saved, cartStore.items, {
      customerPhone: clientForm.value.whatsapp,
      volumeDiscount: cartStore.volumeDiscountAmount
    })
    if (res.success && res.coupon) {
      cartStore.applyCoupon(res.coupon)
    }
  }
}

watch(
  [() => cartStore.items.length, () => adminStore.discountUsers.length, () => adminStore.promoCodes.length],
  () => syncPersistedPromoBanner(false),
  { immediate: true }
)

const applyCartPromoCode = () => {
  const code = normalizePromoCode(promoCodeInput.value)
  if (!code) {
    toast.add('Ingresa un código promocional para aplicar', 'warning')
    return
  }
  const res = adminStore.validatePromoCode(code, cartStore.items, {
    customerPhone: clientForm.value.whatsapp,
    volumeDiscount: cartStore.volumeDiscountAmount
  })
  if (res.success && res.coupon) {
    cartStore.applyCoupon(res.coupon)
    activePromoBanner.value = res.coupon
    try { localStorage.setItem('streamepro_active_promo', res.coupon.code) } catch {}
    promoCodeInput.value = ''
    toast.add(`🏷️ Código ${res.coupon.code} aplicado: -$${cartStore.couponDiscountAmount.toLocaleString()} ARS`, 'success')
  } else {
    toast.add(res.error || 'Cupón inválido o no aplicable al carrito actual', 'error')
  }
}

// ==========================================
// SECCIÓN: VIDEOJUEGOS DIGITALES PS4 / PS5
// ==========================================
const selectedGamingCat = ref('Todas')
const selectedGamingSubcat = ref('Todas')
const gamingSearch = ref('')
const gamingPlatformFilter = ref('ALL') // 'ALL' | 'PS5_PS4' | 'PS5' | 'PS4' | 'DUAL' | 'PS3' | 'Xbox' | 'Nintendo Switch' | 'PC'
const gamingSortBy = ref('default') // 'default' | 'black_friday' | 'price_asc' | 'price_desc' | 'title_asc'
const gamingPriceCeiling = ref('ALL') // 'ALL' | '15000' | '25000' | '40000'
const onlyGamingFavorites = ref(false)
const gamingOnlyBlackFriday = ref(false)
const showSearchSuggestions = ref(false)

const gamingCardDeadlineLabel = computed(() => {
  const custom = String(adminStore.marketingCampaign?.gamingBfCountdownText || '').trim()
  if (custom) return custom.slice(0, 24)
  const rawDate = String(adminStore.marketingCampaign?.gamingBfEndDate || '').trim()
  if (rawDate) {
    const parsed = new Date(rawDate)
    if (!isNaN(parsed.getTime()) && parsed.getTime() > Date.now()) {
      const dd = String(parsed.getDate()).padStart(2, '0')
      const mm = String(parsed.getMonth() + 1).padStart(2, '0')
      return `Oferta hasta ${dd}/${mm}`
    }
  }
  return 'Oferta Activa'
})

// Cuenta regresiva editable desde Panel Admin
const blackFridayCountdown = ref('Ofertas activas esta semana')
const updateBlackFridayCountdown = () => {
  const customText = String(adminStore.marketingCampaign?.gamingBfCountdownText || '').trim()
  if (customText) {
    blackFridayCountdown.value = customText
    return
  }
  const rawDate = String(adminStore.marketingCampaign?.gamingBfEndDate || '').trim()
  const now = new Date()
  let target = rawDate ? new Date(rawDate) : new Date(Date.now() + 7 * 86400000)
  if (isNaN(target.getTime())) {
    target = new Date(Date.now() + 7 * 86400000)
  }
  const dd = String(target.getDate()).padStart(2, '0')
  const mm = String(target.getMonth() + 1).padStart(2, '0')
  const diff = target - now
  if (diff <= 0) {
    blackFridayCountdown.value = 'Ofertas vigentes hoy'
    return
  }
  const days = Math.floor(diff / (1000 * 60 * 60 * 24))
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60))
  blackFridayCountdown.value = `Terminan en ${days} d ${hours} h (${dd}/${mm})`
}
watch(
  () => [adminStore.marketingCampaign?.gamingBfEndDate, adminStore.marketingCampaign?.gamingBfCountdownText],
  () => updateBlackFridayCountdown()
)

const showAdvancedGamingFilters = ref(true)

const getGameOriginalStrikethroughPrice = (game, type = 'primary') => {
  const current = Number(type === 'primary' ? (game.effectivePrimaryPrice || game.baseCostPrimary) : (game.effectiveSecondaryPrice || game.baseCostSecondary)) || 0
  if (!current) return '0'
  const discountPct = Number(game.offerPct) || (game.isBlackFriday ? 35 : 25)
  const factor = Math.max(1.3, 1 / (1 - (discountPct / 100)))
  const original = Math.round((current * factor) / 1000) * 1000
  return original.toLocaleString('es-AR')
}

const getGameMercadoPagoPrice = (game) => {
  const current = Number(game.effectivePrimaryPrice || game.baseCostPrimary || 0)
  const mpPrice = Math.round((current * 1.08) / 100) * 100
  return mpPrice.toLocaleString('es-AR')
}


// Normalizador de texto para búsqueda inteligente (sin tildes, sin signos raros)
const normalizeSearchText = (str) => {
  if (!str) return ''
  return String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Diccionario Inteligente de Sinónimos, Siglas y Abreviaciones Gamer
const GAMING_SEARCH_ALIASES = {
  'fifa': ['ea sports fc', 'fc 24', 'fc 25', 'fc 26', 'fc 27', 'fifa'],
  'fc': ['ea sports fc', 'fifa', 'futbol'],
  'futbol': ['ea sports fc', 'fifa', 'efootball', 'pes'],
  'soccer': ['ea sports fc', 'fifa', 'efootball'],
  'gta': ['grand theft auto', 'gta', 'san andreas', 'vice city'],
  'auto': ['grand theft auto', 'gta', 'need for speed', 'gran turismo'],
  'cod': ['call of duty', 'black ops', 'modern warfare', 'warzone'],
  'duty': ['call of duty'],
  'gow': ['god of war', 'kratos', 'ragnarok'],
  'kratos': ['god of war'],
  'spiderman': ['spider man', 'spider-man', 'marvel s spider', 'miles morales'],
  'spider': ['spider man', 'spider-man', 'miles morales'],
  'pes': ['efootball', 'pro evolution soccer', 'pes'],
  'efootball': ['efootball', 'pes'],
  'dbz': ['dragon ball', 'sparking', 'kakarot', 'xenoverse', 'fighterz'],
  'dragon': ['dragon ball', 'dragon age'],
  'goku': ['dragon ball'],
  're': ['resident evil', 'biohazard'],
  'resident': ['resident evil'],
  'tlou': ['the last of us', 'last of us'],
  'last of us': ['the last of us'],
  'rdr': ['red dead redemption', 'red dead'],
  'mk': ['mortal kombat'],
  'kombat': ['mortal kombat'],
  'nfs': ['need for speed', 'unbound', 'heat'],
  'ac': ['assassin s creed', 'assassins creed'],
  'assassins': ['assassin s creed', 'assassins creed'],
  'creed': ['assassin s creed', 'assassins creed'],
  'bf': ['black friday', 'battlefield'],
  'black friday': ['black friday'],
  'crash': ['crash bandicoot'],
  'sonic': ['sonic frontiers', 'sonic superstars', 'sonic the hedgehog'],
  'elden': ['elden ring'],
  'souls': ['dark souls', 'demon s souls', 'bloodborne', 'elden ring'],
  'silent': ['silent hill'],
  'hogwarts': ['hogwarts legacy', 'harry potter']
}

const ROMAN_NUM_MAP = {
  '1': 'i', '2': 'ii', '3': 'iii', '4': 'iv', '5': 'v', '6': 'vi', '7': 'vii'
}

// Función central de búsqueda inteligente por nombre, plataforma y sinónimos
const gameMatchesSmartSearch = (game, rawQuery) => {
  if (!rawQuery) return true
  const qNorm = normalizeSearchText(rawQuery)
  if (!qNorm) return true

  const titleNorm = normalizeSearchText(game.title)
  const descNorm = normalizeSearchText(game.description || '')
  const catNorm = normalizeSearchText(game.category || '')
  const subcatNorm = normalizeSearchText(game.subcategory || '')
  const platNorm = normalizeSearchText(game.platform || '')
  const badgeNorm = normalizeSearchText(game.badge || '')

  const fullGameText = `${titleNorm} ${platNorm} ${catNorm} ${subcatNorm} ${badgeNorm}`

  // 1. Coincidencia directa completa en cualquier parte
  if (fullGameText.includes(qNorm)) return true

  // 2. Coincidencia token a token con expansión de sinónimos gamer
  const tokens = qNorm.split(' ').filter(Boolean)
  if (tokens.length === 0) return true

  return tokens.every(token => {
    if (fullGameText.includes(token)) return true

    // Reemplazo de número arábigo a romano (ej: 5 -> v)
    const roman = ROMAN_NUM_MAP[token]
    if (roman && fullGameText.includes(' ' + roman + ' ')) return true

    // Expansión mediante sinónimos gamer
    const aliases = GAMING_SEARCH_ALIASES[token]
    if (aliases && aliases.some(alias => fullGameText.includes(normalizeSearchText(alias)))) {
      return true
    }

    return false
  })
}
const sharedSelectionGameIds = ref([])
const sharedSelectionProdIds = ref([])
const gamingLicenseSelections = ref({}) // gameId -> 'primary' | 'secondary'
const selectedGamingProduct = ref(null)
const showGamingDetailModal = ref(false)
const showGamingShareModal = ref(false)
const selectedGamingShareProduct = ref(null)

const formatDisplayGameTitle = (raw) => {
  if (!raw) return ''
  let t = String(raw).trim()
  t = t.replace(/[™®©]/g, '')
  t = t.replace(/\s*-\s*-\s*$/g, '')
  t = t.replace(/\s*[\(\[]\s*(PS5|PS4|PS3)(\s+Digital)?\s*[\)\]]/gi, '')
  t = t.replace(/\s+(PS5|PS4|PS3)\s+Digital\b/gi, '')
  t = t.replace(/\s+Digital\s+(PS5|PS4|PS3)\b/gi, '')
  t = t.replace(/\s*-\s*(ESPAÑOL LATINO|ESPAÑOL ESPAÑA|FULL ESPAÑOL|EN ESPAÑOL|SUB ESPAÑOL|VERSION ESPAÑOL|ESPAÑOL|SUBTITULADO)\s*$/gi, '')
  t = t.replace(/\s+(ESPAÑOL LATINO|ESPAÑOL ESPAÑA|FULL ESPAÑOL|EN ESPAÑOL|SUB ESPAÑOL|VERSION ESPAÑOL|ESPAÑOL|SUBTITULADO)\s*$/gi, '')
  t = t.replace(/\s+(PS5|PS4|Ps3|PS3)\s*$/gi, '')
  t = t.replace(/[\s-]+$/, '').trim()
  return t
}

const getGameLanguageBadge = (raw) => {
  if (!raw) return null
  const s = String(raw)
  if (/\b(ESPAÑOL LATINO|AUDIO LATINO|VOCES LATINO)\b/i.test(s)) return 'Español Latino'
  if (/\b(SUBTITULADO|SUBTITULOS|SUB ESPAÑOL)\b/i.test(s)) return 'Subtitulado'
  if (/\b(ESPAÑOL ESPAÑA|CASTELLANO)\b/i.test(s)) return 'Castellano'
  if (/\b(ESPAÑOL|AUDIO ESPAÑOL|VOCES ESPAÑOL)\b/i.test(s)) return 'Español'
  return null
}

const getGamePlatformBadge = (game) => {
  if (!game || !game.platform) return { text: '🎮 Juego', badgeClass: 'bg-indigo-600/95 text-white' }
  const p = game.platform
  if (p.includes('PS4') && p.includes('PS5')) {
    return { text: '⚡ PS5 / PS4', badgeClass: 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white font-black shadow-md border border-blue-400/40' }
  }
  if (p.includes('PS5')) {
    return { text: '⚡ Solo PS5', badgeClass: 'bg-blue-600 text-white font-black shadow-md border border-blue-400/30' }
  }
  if (p.includes('PS4')) {
    return { text: '🎮 Solo PS4', badgeClass: 'bg-sky-600 text-white font-black shadow-md border border-sky-400/30' }
  }
  if (p.includes('PS3')) {
    return { text: '🕹️ PS3 Retro', badgeClass: 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-black shadow-md border border-amber-300' }
  }
  if (p.includes('Xbox')) {
    return { text: '💚 ' + p, badgeClass: 'bg-emerald-600 text-white font-bold' }
  }
  if (p.includes('Switch')) {
    return { text: '🔴 ' + p, badgeClass: 'bg-red-600 text-white font-bold' }
  }
  if (p.includes('PC') || p.includes('Steam')) {
    return { text: '💻 ' + p, badgeClass: 'bg-purple-600 text-white font-bold' }
  }
  return { text: '🎮 ' + p, badgeClass: 'bg-indigo-600 text-white font-bold' }
}

const getGamingShareText = (game) => {
  if (!game) return ''
  const lic = getGameSelectedLicense(game.id)
  const chosenConsole = getGameSelectedConsole(game)
  const price = lic === 'primary' ? (game.effectivePrimaryPrice || game.baseCostPrimary) : (game.effectiveSecondaryPrice || game.baseCostSecondary)
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://streamepro.me'
  const refCode = !isDirectSale.value && clientForm.value.selectedResellerId ? clientForm.value.selectedResellerId : ''
  const shareUrl = refCode
    ? `${origin}/juegos?g=${encodeURIComponent(game.slug || game.id)}&ref=${encodeURIComponent(refCode)}`
    : `${origin}/juegos?g=${encodeURIComponent(game.slug || game.id)}`

  return `🎮 *STREAMEPRO - OFERTA GAMER OFICIAL*\n\n` +
    `🔥 *Juego:* ${game.title}\n` +
    `🕹️ *Plataforma:* ${chosenConsole || game.platform || 'PS4 / PS5'}\n` +
    `🔑 *Modalidad:* ${lic === 'primary' ? '⭐️ Cuenta Primaria (Juegas en tu usuario de siempre)' : '⚡️ Cuenta Secundaria (Juego oficial completo con 50% de ahorro)'}\n` +
    `💰 *Precio Final:* ${price ? Number(price).toLocaleString('es-AR') : '0'} ARS (Sin 60% de impuestos bancarios)\n` +
    `⚡ *Entrega:* 60 a 90 minutos garantizada\n` +
    `🛡️ *Garantía:* Licencia original 100% permanente StreamePro\n\n` +
    `👉 *Ver ficha y comprar aquí:*\n${shareUrl}`
}

const openGamingShareModal = (game) => {
  selectedGamingShareProduct.value = game
  showGamingShareModal.value = true
}

const shareGamingViaWhatsApp = (game) => {
  const text = getGamingShareText(game)
  const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`
  window.open(url, '_blank')
}

const copyGamingShareMessage = async (game) => {
  const text = getGamingShareText(game)
  try {
    await navigator.clipboard.writeText(text)
    toast.add('📋 ¡Mensaje completo copiado para compartir!', 'success')
  } catch {
    toast.add('No se pudo copiar el mensaje', 'error')
  }
}

const shareGamingNative = async (game) => {
  const text = getGamingShareText(game)
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://streamepro.me'
  const shareUrl = `${origin}/juegos?g=${encodeURIComponent(game.slug || game.id)}`
  if (navigator.share) {
    try {
      await navigator.share({
        title: `${game.title} - StreamePro Oficial`,
        text: text,
        url: shareUrl
      })
    } catch (e) {
      if (e.name !== 'AbortError') {
        copyGamingShareMessage(game)
      }
    }
  } else {
    copyGamingShareMessage(game)
  }
}
const selectedGameConsole = ref('PS5')
const gameSelectedConsoles = ref({})
const setGameConsole = (gameId, consoleType) => {
  gameSelectedConsoles.value[gameId] = consoleType
  selectedGameConsole.value = consoleType
}
const getGameSelectedConsole = (game, defaultVal = 'PS5') => {
  if (!game) return defaultVal
  if (gameSelectedConsoles.value[game.id]) return gameSelectedConsoles.value[game.id]
  if (game.platform && game.platform.includes('PS5')) return 'PS5'
  if (game.platform && game.platform.includes('PS4')) return 'PS4'
  if (game.platform && game.platform.includes('PS3')) return 'PS3'
  if (game.platform && (game.platform.includes('PC') || game.platform.includes('Steam'))) return 'PC'
  return defaultVal
}

const loadStoredGamingWishlist = () => {
  try {
    const raw = localStorage.getItem('streamepro_gaming_wishlist')
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed
    }
  } catch {}
  return []
}
const gamingWishlistIds = ref(loadStoredGamingWishlist())
const isGamingFavorite = (gameId) => gamingWishlistIds.value.includes(gameId)
const toggleGamingFavorite = (gameId) => {
  if (!gameId) return
  if (isGamingFavorite(gameId)) {
    gamingWishlistIds.value = gamingWishlistIds.value.filter(id => id !== gameId)
    toast.add('Quitado de tus juegos favoritos', 'info')
  } else {
    gamingWishlistIds.value = [...gamingWishlistIds.value, gameId]
    toast.add('❤️ Guardado en tus Favoritos', 'success')
  }
  try {
    localStorage.setItem('streamepro_gaming_wishlist', JSON.stringify(gamingWishlistIds.value))
  } catch {}
}

const copyGamingShareUrl = async (game) => {
  if (!game) return
  const origin = getBaseOrigin()
  const refCode = !isDirectSale.value && clientForm.value.selectedResellerId ? clientForm.value.selectedResellerId : ''
  const lic = getGameSelectedLicense(game.id)
  const shareUrl = refCode
    ? `${origin}/juego/${encodeURIComponent(game.id)}/${encodeURIComponent(refCode)}?lic=${lic}`
    : `${origin}/juego/${encodeURIComponent(game.id)}?lic=${lic}`
  try {
    await navigator.clipboard.writeText(shareUrl)
    toast.add(`🔗 Enlace copiado para compartir "${game.title}"`, 'success')
  } catch {
    toast.add(shareUrl, 'info')
  }
}

const getGameSelectedLicense = (gameId) => {
  return gamingLicenseSelections.value[gameId] || 'primary'
}

const setGameLicense = (gameId, licenseType) => {
  gamingLicenseSelections.value[gameId] = licenseType
}

const getGameStoreLabel = (game) => {
  if (!game || !game.platform) return 'Tienda Oficial'
  const p = String(game.platform).toLowerCase()
  if (p.includes('switch')) return 'Nintendo eShop Oficial'
  if (p.includes('xbox')) return 'Xbox Store Oficial'
  if (p.includes('pc') || p.includes('steam')) return 'Steam Oficial'
  return 'PS Store Oficial'
}

watch(selectedGamingCat, () => {
  selectedGamingSubcat.value = 'Todas'
})

const isGameOnOffer = (g) => Boolean(g && (g.isBlackFriday || Number(g.offerPct || 0) > 0 || /oferta|black/i.test(String(g.badge || ''))))

// Total de ofertas activas en catálogo
const blackFridayGamesCount = computed(() => {
  const list = adminStore.processedGamingProducts || []
  return list.filter(g => isGameOnOffer(g)).length
})

// Categorías / Géneros limpios (sin mezclar consolas en géneros)
const cleanGamingCategories = computed(() => PUBLIC_GAMING_GENRE_CATEGORIES)

// Subcategorías dinámicas dependientes de la Plataforma y Categoría activa
const matchesGamingPlatform = (game, filterKey) => {
  if (!game) return false
  const plat = String(game.platform || '')
  const low = plat.toLowerCase()
  if (filterKey === 'ALL') return true
  if (filterKey === 'PS5_PS4') return Boolean((plat.includes('PS5') || plat.includes('PS4')) && !plat.startsWith('PS3'))
  if (filterKey === 'PS5') return plat.includes('PS5')
  if (filterKey === 'PS4') return Boolean(plat.includes('PS4') && !plat.includes('PS5'))
  if (filterKey === 'DUAL') return Boolean(plat.includes('PS4') && plat.includes('PS5'))
  if (filterKey === 'PS3') return Boolean(plat.includes('PS3') && !plat.includes('PS4') && !plat.includes('PS5'))
  if (filterKey === 'Xbox') return low.includes('xbox')
  if (filterKey === 'Nintendo Switch') return low.includes('switch')
  if (filterKey === 'PC') return /\b(pc|steam)\b/i.test(low)
  return plat.includes(filterKey)
}

const availableGamingSubcategories = computed(() => {
  const currentCat = selectedGamingCat.value || 'Todas'
  const currentPlat = gamingPlatformFilter.value
  const set = new Set(['Todas'])
  const list = adminStore.processedGamingProducts || []

  list.forEach(game => {
    if (!game || game.hidden === true) return
    if (!matchesGamingPlatform(game, currentPlat)) return
    if (!matchesGamingCategoryFilter(game, currentCat)) return

    const sub = game.subcategory || resolveNormalizedGamingTaxonomy(game).subcategory
    if (sub) set.add(sub)
  })

  return Array.from(set)
})

// Sugerencias en tiempo real de búsqueda inteligente para dropdown interactivo
const smartSearchSuggestions = computed(() => {
  const q = gamingSearch.value.trim()
  if (q.length < 2) return []
  const list = adminStore.processedGamingProducts || []
  const matches = []
  for (const game of list) {
    if (gameMatchesSmartSearch(game, q)) {
      matches.push(game)
      if (matches.length >= 5) break
    }
  }
  return matches
})

const selectSearchSuggestion = (game) => {
  showSearchSuggestions.value = false
  openGamingDetail(game)
}

const filteredGamingProducts = computed(() => {
  if (!isGamingNavVisible.value) return []
  const list = adminStore.processedGamingProducts || []
  const allowedPlatforms = resellerShopConfig.value?.enabledGamingPlatforms || []
  const ceiling = gamingPriceCeiling.value !== 'ALL' ? Number(gamingPriceCeiling.value) : 0
  const onlyFavs = onlyGamingFavorites.value
  const favSet = onlyFavs ? new Set(gamingWishlistIds.value) : null
  const q = gamingSearch.value.trim()

  const filtered = list.filter(game => {
    if (!game || game.hidden === true) return false
    const priPrice = Number(game.effectivePrimaryPrice || game.baseCostPrimary || 0)
    const secPrice = Number(game.effectiveSecondaryPrice || game.baseCostSecondary || 0)
    if (priPrice <= 0 && secPrice <= 0) return false
    if (allowedPlatforms.length > 0 && !allowedPlatforms.some(plat => game.platform && game.platform.includes(plat))) return false
    if (sharedSelectionGameIds.value.length > 0 && !sharedSelectionGameIds.value.includes(game.id)) return false
    if (favSet && !favSet.has(game.id)) return false

    // Filtro especial Ofertas Activas
    if (gamingOnlyBlackFriday.value) {
      if (!isGameOnOffer(game)) return false
    }

    if (!matchesGamingPlatform(game, gamingPlatformFilter.value)) return false

    // Filtro de Género / Categoría Unificada
    if (!matchesGamingCategoryFilter(game, selectedGamingCat.value)) return false

    // Filtro de Subcategoría Dinámica
    const sub = game.subcategory || resolveNormalizedGamingTaxonomy(game).subcategory
    const matchesSubcat = selectedGamingSubcat.value === 'Todas' || !selectedGamingSubcat.value || sub === selectedGamingSubcat.value
    if (!matchesSubcat) return false

    // Búsqueda Inteligente por Nombre y Sinónimos
    if (!gameMatchesSmartSearch(game, q)) return false

    // Filtro de Presupuesto
    if (ceiling > 0) {
      const refPrice = Number(game.effectivePrimaryPrice || game.effectiveSecondaryPrice || 0)
      if (!refPrice || refPrice > ceiling) return false
    }

    return true
  })

  // Ordenamiento con opción Ofertas Activas prioritaria
  if (gamingSortBy.value === 'black_friday') {
    return [...filtered].sort((a, b) => {
      const aBf = isGameOnOffer(a) ? 1 : 0
      const bBf = isGameOnOffer(b) ? 1 : 0
      if (bBf !== aBf) return bBf - aBf
      return (b.offerPct || 0) - (a.offerPct || 0)
    })
  }
  if (gamingSortBy.value === 'price_asc') {
    return [...filtered].sort((a, b) => Number(a.effectivePrimaryPrice || a.effectiveSecondaryPrice || 9999999) - Number(b.effectivePrimaryPrice || b.effectiveSecondaryPrice || 9999999))
  }
  if (gamingSortBy.value === 'price_desc') {
    return [...filtered].sort((a, b) => Number(b.effectivePrimaryPrice || b.effectiveSecondaryPrice || 0) - Number(a.effectivePrimaryPrice || a.effectiveSecondaryPrice || 0))
  }
  if (gamingSortBy.value === 'title_asc') {
    return [...filtered].sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')))
  }
  return filtered
})

// Paginación y alto rendimiento del catálogo Gaming
const gamingCurrentPage = ref(1)
const gamingItemsPerPage = ref(24)

const totalGamingPages = computed(() => {
  const perPage = gamingItemsPerPage.value === 'all' ? 160 : (Number(gamingItemsPerPage.value) || 24)
  return Math.max(1, Math.ceil(filteredGamingProducts.value.length / perPage))
})

const paginatedGamingProducts = computed(() => {
  const perPage = gamingItemsPerPage.value === 'all' ? 160 : (Number(gamingItemsPerPage.value) || 24)
  const start = (gamingCurrentPage.value - 1) * perPage
  return filteredGamingProducts.value.slice(start, start + perPage)
})

const visibleGamingPages = computed(() => {
  const total = totalGamingPages.value
  const current = gamingCurrentPage.value
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1)
  }
  const pages = []
  pages.push(1)
  if (current > 3) pages.push('...')
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)
  for (let i = start; i <= end; i++) {
    pages.push(i)
  }
  if (current < total - 2) pages.push('...')
  pages.push(total)
  return pages
})

const changeGamingPage = (page) => {
  if (page < 1 || page > totalGamingPages.value) return
  gamingCurrentPage.value = page
  scrollToSection('videojuegos-digitales')
}

watch([selectedGamingCat, selectedGamingSubcat, gamingPlatformFilter, gamingSearch, gamingSortBy, gamingPriceCeiling, onlyGamingFavorites, gamingOnlyBlackFriday, gamingItemsPerPage], () => {
  gamingCurrentPage.value = 1
  if (!adminStore.isGamingCatalogLoaded) {
    adminStore.loadFullGamingCatalog().catch(() => {})
  }
})

const relatedGamingProducts = computed(() => {
  if (!selectedGamingProduct.value) return []
  const current = selectedGamingProduct.value
  const list = adminStore.processedGamingProducts || []
  return list
    .filter(g => g.id !== current.id && (g.category === current.category || (g.platform && g.platform === current.platform)))
    .slice(0, 4)
})

const openGamingDetail = (game) => {
  selectedGamingProduct.value = game
  if (game?.platform && game.platform.includes('PS5')) {
    selectedGameConsole.value = 'PS5'
  } else if (game?.platform && game.platform.includes('PS4')) {
    selectedGameConsole.value = 'PS4'
  } else if (game?.platform && game.platform.includes('Xbox')) {
    selectedGameConsole.value = 'Xbox'
  } else if (game?.platform && (game.platform.includes('PC') || game.platform.includes('Steam'))) {
    selectedGameConsole.value = 'PC Steam'
  } else if (game?.platform && game.platform.includes('Switch')) {
    selectedGameConsole.value = 'Switch'
  } else {
    selectedGameConsole.value = game?.platform || 'PS5'
  }
  showGamingDetailModal.value = true
}

const copyGameTechnicalSheet = (game) => {
  if (!game) return
  const lic = getGameSelectedLicense(game.id)
  const price = lic === 'primary' ? game.effectivePrimaryPrice : game.effectiveSecondaryPrice
  const chosenConsole = selectedGameConsole.value || game.platform || 'PS5'
  const text = `🎮 *STREAMEPRO - FICHA OFICIAL*\n` +
    `🎯 *Juego:* ${game.title}\n` +
    `🕹️ *Consola:* ${chosenConsole}\n` +
    `🔑 *Modalidad:* ${lic === 'primary' ? '⭐️ Cuenta Primaria (Juegas con tu usuario)' : '⚡️ Cuenta Secundaria (Ahorro)'}\n` +
    `💰 *Precio Final:* ${price?.toLocaleString()} ARS (Sin 60% de impuestos)\n` +
    `⚡ *Entrega:* 60-90 min garantizada\n` +
    `👉 Ver catálogo y comprar: ${window.location.origin}/juegos?g=${encodeURIComponent(game.slug || game.id)}`
  navigator.clipboard.writeText(text).then(() => {
    toast.add('📋 ¡Ficha técnica copiada al portapapeles!', 'success')
  }).catch(() => {
    toast.add('No se pudo copiar al portapapeles', 'error')
  })
}

const addGameToCartFromCard = (game) => {
  const hasSec = Number(game.effectiveSecondaryPrice || game.baseCostSecondary || 0) > 0
  let licenseType = getGameSelectedLicense(game.id)
  if (licenseType === 'secondary' && !hasSec) {
    licenseType = 'primary'
  }
  const chosenConsole = getGameSelectedConsole(game)
  cartStore.addGamingItem(game, licenseType, 1, chosenConsole)
  toast.add(`✓ "${game.title}" (${chosenConsole} · ${licenseType === 'primary' ? 'Primaria' : 'Secundaria'}) agregado al carrito`, 'success')
  cartStore.openDrawer()
}

const addGameToCartFromModal = () => {
  if (!selectedGamingProduct.value) return
  const licenseType = getGameSelectedLicense(selectedGamingProduct.value.id)
  const chosenConsole = selectedGameConsole.value || selectedGamingProduct.value.platform
  cartStore.addGamingItem(selectedGamingProduct.value, licenseType, 1, chosenConsole)
  toast.add(`✓ "${selectedGamingProduct.value.title}" (${chosenConsole} - ${licenseType === 'primary' ? 'Cuenta Primaria' : 'Cuenta Secundaria'}) agregado al carrito`, 'success')
  showGamingDetailModal.value = false
  cartStore.openDrawer()
}

const buyGamingViaWhatsApp = (game, licenseType = null, chosenConsole = null) => {
  const lic = licenseType || getGameSelectedLicense(game.id)
  const isPrim = lic === 'primary'
  const price = isPrim ? game.effectivePrimaryPrice : game.effectiveSecondaryPrice
  const cleanPhone = effectiveDistributorPhone.value.replace(/\D/g, '') || '5492915658321'

  const consoleTarget = chosenConsole || selectedGameConsole.value || game.platform || 'PS5'

  let networkName = 'PlayStation Store'
  if (game.platform && game.platform.includes('Switch')) networkName = 'Nintendo eShop'
  else if (game.platform && game.platform.includes('Xbox')) networkName = 'Xbox Store'
  else if (game.platform && (game.platform.includes('PC') || game.platform.includes('Steam'))) networkName = 'Steam'

  const modalityText = (game.platform && (game.platform.includes('PC') || game.platform.includes('Steam')))
    ? '🔑 Clave Digital Original'
    : (isPrim ? '⭐️ Cuenta Primaria (Juego con mi propio usuario)' : '⚡️ Cuenta Secundaria (Ahorro, requiere conexión)')

  const msg = `¡Hola! Me interesa comprar el videojuego digital en *StreamePro*:\n\n` +
    `🎮 *Juego:* ${game.title}\n` +
    `🕹️ *Consola / Dispositivo:* ${consoleTarget}\n` +
    `🔑 *Modalidad:* ${modalityText}\n` +
    `💰 *Precio:* ${price?.toLocaleString()} ARS\n\n` +
    `¿Tienen entrega en 60/90min para ${networkName}?`
  window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank')
}

// Modal de Detalle de Producto Físico
const selectedPhysicalProduct = ref(null)
const selectedPhysicalVariant = ref(null)
const activePhysicalImage = ref('')
const showPhysicalModal = ref(false)
const showImageZoomModal = ref(false)
const physicalQuantity = ref(1)

// Modal del Carrito previo al envío
const showCartDrawer = ref(false)

watch(() => cartStore.isDrawerOpen, (isOpen) => {
  showCartDrawer.value = isOpen
  if (isOpen) {
    cartStore.refreshItemPrices(adminStore)
  }
})
watch(showCartDrawer, (isOpen) => {
  cartStore.isDrawerOpen = isOpen
  if (isOpen) {
    cartStore.refreshItemPrices(adminStore)
  }
})

// Modal y Formulario Checkout
const showCheckoutModal = ref(false)
const showOrderSuccessModal = ref(false)
const lastPlacedOrder = ref(null)
const isProcessingMpPayment = ref(false)

// TARJETAS DE REGALO OFICIALES & BILLETERA CLIENTE
const showGiftCardModal = ref(false)
const giftCardModalTab = ref('create')
const useWalletBalance = ref(false)
const showCheckoutGiftCardInput = ref(false)
const checkoutGiftCardCode = ref('')
const isCheckoutRedeeming = ref(false)

const checkoutCustomerWallet = computed(() => {
  const phone = clientForm.value.whatsapp
  if (!phone) return { balance: 0, transactions: [] }
  return adminStore.getCustomerWallet(phone)
})

const checkoutWalletBalance = computed(() => {
  return Number(checkoutCustomerWallet.value?.balance || 0)
})

const appliedWalletAmount = computed(() => {
  if (!useWalletBalance.value) return 0
  return Math.min(checkoutWalletBalance.value, cartStore.total)
})

const netCheckoutTotal = computed(() => {
  return Math.max(0, cartStore.total - appliedWalletAmount.value)
})

const redeemGiftCardInCheckout = () => {
  if (!checkoutGiftCardCode.value.trim()) {
    toast.add('Ingresa el código de la Tarjeta de Regalo', 'warning')
    return
  }
  if (!clientForm.value.whatsapp.trim()) {
    toast.add('Ingresa tu WhatsApp arriba para acreditar el saldo', 'warning')
    return
  }
  isCheckoutRedeeming.value = true
  const res = adminStore.redeemGiftCard({
    code: checkoutGiftCardCode.value.trim(),
    customerPhone: clientForm.value.whatsapp.trim(),
    customerName: clientForm.value.fullName.trim()
  })
  isCheckoutRedeeming.value = false

  if (!res.success) {
    toast.add(res.error || 'Código inválido o ya canjeado', 'error')
    return
  }

  toast.add(`🎉 ¡Éxito! Sumaste $${res.amount.toLocaleString('es-AR')} ARS a tu Billetera`, 'success')
  checkoutGiftCardCode.value = ''
  showCheckoutGiftCardInput.value = false
  useWalletBalance.value = true
}

const getInitialClientForm = () => {
  let saved = null
  try {
    const raw = localStorage.getItem('streampro_user_profile')
    if (raw) saved = JSON.parse(raw)
  } catch {}

  return {
    clientNumber: saved?.clientNumber || `CLI-${Math.floor(1000 + Math.random() * 9000)}`,
    fullName: saved?.name || '',
    whatsapp: saved?.phone || '',
    email: saved?.email || '',
    pin: saved?.pin || '',
    shippingAddress: saved?.address || '',
    selectedResellerId: 'DIRECT',
    paymentMethod: 'mercadopago', // Por defecto Mercado Pago (aprobación automática)
    transferVoucher: '',
    isSharedUrl: false
  }
}

const clientForm = ref(getInitialClientForm())

// GESTIÓN DE PERFIL REGISTRADO / INVITACIÓN DE REGISTRO
const showEditProfileInputs = ref(false)
const showQuickLogin = ref(false)
const quickLoginPhone = ref('')
const quickLoginPin = ref('')

const hasSavedProfile = computed(() => {
  return Boolean(clientForm.value.fullName?.trim() && clientForm.value.whatsapp?.trim())
})

const handleLogoutProfile = () => {
  try {
    localStorage.removeItem('streampro_user_profile')
  } catch {}
  clientForm.value.fullName = ''
  clientForm.value.whatsapp = ''
  clientForm.value.email = ''
  clientForm.value.pin = ''
  clientForm.value.shippingAddress = ''
  clientForm.value.clientNumber = `CLI-${Math.floor(1000 + Math.random() * 9000)}`
  showEditProfileInputs.value = true
  toast.add('Sesión cerrada. Puedes registrar nuevos datos.', 'info')
}

const handleQuickLogin = () => {
  const phone = (quickLoginPhone.value || '').replace(/\D/g, '')
  const pin = (quickLoginPin.value || '').trim()

  if (!phone) {
    toast.add('Ingresa tu número de WhatsApp de compra', 'error')
    return
  }

  // 1. Buscar en Directorio de Usuarios Registrados
  let user = adminStore.registeredUsers.find(u => {
    const uPhone = (u.phone || '').replace(/\D/g, '')
    return uPhone.includes(phone) || phone.includes(uPhone)
  })

  // 2. Si no está en registeredUsers, buscar en órdenes previas
  if (!user) {
    const order = adminStore.orders.find(o => {
      const oPhone = (o.customerPhone || '').replace(/\D/g, '')
      return oPhone.includes(phone) || phone.includes(oPhone)
    })
    if (order) {
      user = {
        name: order.customerName,
        phone: order.customerPhone,
        clientNumber: order.customerNumber,
        pin: order.pin,
        address: order.shippingAddress || ''
      }
    }
  }

  if (user) {
    // Si la cuenta tiene PIN registrado, verificar obligatoriamente antes de cargar datos sensibles
    if (user.pin) {
      if (!pin) {
        toast.add('Ingresa tu PIN de 4 dígitos para cargar los datos de tu cuenta', 'warning')
        return
      }
      if (String(user.pin).trim() !== String(pin).trim()) {
        toast.add('El PIN ingresado no coincide con tu cuenta', 'error')
        return
      }
    }

    clientForm.value.fullName = user.name
    clientForm.value.whatsapp = user.phone
    clientForm.value.clientNumber = user.clientNumber || clientForm.value.clientNumber
    if (user.email) clientForm.value.email = user.email
    if (user.pin) clientForm.value.pin = user.pin
    if (user.address) clientForm.value.shippingAddress = user.address

    try {
      localStorage.setItem('streampro_user_profile', JSON.stringify({
        clientNumber: clientForm.value.clientNumber,
        name: user.name,
        phone: user.phone,
        email: clientForm.value.email || user.email || '',
        pin: clientForm.value.pin,
        address: clientForm.value.shippingAddress
      }))
    } catch {}

    showQuickLogin.value = false
    showEditProfileInputs.value = false
    toast.add(`¡Bienvenido de vuelta, ${user.name}! Tus datos fueron cargados.`, 'success')
  } else {
    toast.add('No encontramos una cuenta con ese WhatsApp. Por favor completa tus datos abajo para registrarte.', 'info')
    showEditProfileInputs.value = true
  }
}

// CONTROL DE SCROLL ESTÁTICO DE LA PÁGINA AL ABRIR VENTANAS / MODALES
const isAnyModalOpen = computed(() => {
  return showCheckoutModal.value ||
    showOrderSuccessModal.value ||
    showCartDrawer.value ||
    showConfigModal.value ||
    showStreamingInfoModal.value ||
    showPhysicalModal.value ||
    showGamingDetailModal.value ||
    showImageZoomModal.value ||
    showSharePlaqueModal.value ||
    showGiftCardModal.value ||
    showUserProfileModal.value
})

watch(isAnyModalOpen, (isOpen) => {
  if (typeof document !== 'undefined') {
    document.body.style.overflow = isOpen ? 'hidden' : ''
  }
})

onUnmounted(() => {
  if (typeof document !== 'undefined') {
    document.body.style.overflow = ''
  window.removeEventListener('open-black-friday-modal', openBlackFridayModal)
  }
})

// (isDirectSale moved to top)

// Datos del Revendedor Seleccionado ya computados en la cabecera del store

// Nombre comercial limpio de la tienda para los clientes
const resellerStoreName = computed(() => {
  if (isDirectSale.value) {
    return 'StreamePro Tienda Oficial'
  }
  const r = currentReseller.value
  if (!r) return 'StreamePro Tienda Oficial'
  if (r.storeName) return r.storeName
  return r.name.replace(/\s*\(Distribuidor\s*#?\d+\)/gi, '').replace(/^\[.*?\]\s*/, '').trim()
})

// Teléfono de WhatsApp de contacto efectivo (distribuidor asignado o proveedor oficial central)
const effectiveDistributorPhone = computed(() => {
  if (isDirectSale.value || !currentReseller.value) {
    return adminStore.providerBankInfo?.whatsapp || adminStore.adminAuth?.whatsapp || '+54 9 291 565-8321'
  }
  const r = currentReseller.value
  return (
    r.shopConfig?.whatsapp ||
    r.contactNumber ||
    r.whatsapp ||
    r.phone ||
    adminStore.providerBankInfo?.whatsapp ||
    adminStore.adminAuth?.whatsapp ||
    '+54 9 291 565-8321'
  )
})

// Control de disponibilidad de Mercado Pago para clientes según tienda y distribuidor
const isMercadoPagoAvailable = computed(() => {
  if (isDirectSale.value) {
    return Boolean(adminStore.mercadoPagoConfig?.accessToken)
  }
  const cfg = resellerShopConfig.value
  if (!cfg) return true
  if (cfg.mercadoPagoEnabled === false) return false
  return Boolean(cfg.mercadoPagoAccessToken || adminStore.mercadoPagoConfig?.accessToken)
})

watch(isMercadoPagoAvailable, (avail) => {
  if (!avail && clientForm.value.paymentMethod === 'mercadopago') {
    clientForm.value.paymentMethod = 'transfer'
  }
}, { immediate: true })

// ==========================================
// 3.5 Selección de Ofertas Gamer para Inicio
const curatedBlackFridayGames = computed(() => {
  if (!isGamingNavVisible.value) return []
  const ids = Array.isArray(adminStore.marketingCampaign?.blackFridayFeaturedGameIds)
    ? adminStore.marketingCampaign.blackFridayFeaturedGameIds
    : []
  if (ids.length === 0) return []
  const list = adminStore.processedGamingProducts || []
  return ids.map(id => list.find(g => g.id === id)).filter(Boolean)
})

const homeFeaturedGaming = computed(() => {
  if (!isGamingNavVisible.value) return []
  const curated = curatedBlackFridayGames.value
  const list = adminStore.processedGamingProducts || []
  const allowedPlatforms = resellerShopConfig.value?.enabledGamingPlatforms || []
  const pool = allowedPlatforms.length > 0
    ? list.filter(g => allowedPlatforms.some(plat => g.platform && g.platform.includes(plat)))
    : list
  if (curated.length > 0) {
    const merged = [...curated]
    for (const g of pool) {
      if (merged.length >= 4) break
      if (!merged.some(m => m.id === g.id)) merged.push(g)
    }
    return merged.slice(0, 4)
  }
  return pool.slice(0, 4)
})

const popupFeaturedPackages = computed(() => {
  if (!isCombosNavVisible.value) return []
  const list = (adminStore.computedPackages || adminStore.packages || []).filter(p => p.active)
  const ids = Array.isArray(adminStore.marketingCampaign?.blackFridayFeaturedComboIds)
    ? adminStore.marketingCampaign.blackFridayFeaturedComboIds
    : []
  if (ids.length > 0) {
    const matched = ids.map(id => list.find(p => p.id === id)).filter(Boolean)
    if (matched.length > 0) return matched.slice(0, 2)
  }
  return list.slice(0, 2)
})

// CARTEL INTERACTIVO POPUP DE JUEGOS (1 O 2 AL DÍA)
// ==========================================
const showGamingAttentionPopup = ref(false)
const gamingPopupImpressionKey = 'streamepro_gaming_popup_impressions'

const popupFeaturedGames = computed(() => {
  if (curatedBlackFridayGames.value.length > 0) {
    return curatedBlackFridayGames.value.slice(0, 3)
  }
  if (homeFeaturedGaming.value && homeFeaturedGaming.value.length > 0) {
    return homeFeaturedGaming.value.slice(0, 3)
  }
  return [
    {
      id: 'fc-25',
      title: 'EA SPORTS FC 25',
      platform: 'PS5 / PS4',
      image: 'https://image.api.playstation.com/vulcan/ap/rnd/202407/0417/38aa052df25f05a960b77da1be9f9845347fa6f11c75c87a.png',
      badge: 'TOP'
    },
    {
      id: 'gta-v',
      title: 'Grand Theft Auto V',
      platform: 'PS5 / PS4',
      image: 'https://image.api.playstation.com/vulcan/ap/rnd/202202/2816/mYn2ETBTXD28pmtBDDxZ9mVC.png',
      badge: 'POPULAR'
    },
    {
      id: 'spiderman-2',
      title: "Marvel's Spider-Man 2",
      platform: 'PS5',
      image: 'https://image.api.playstation.com/vulcan/ap/rnd/202306/1219/1c7b75d8b4343b170438cf17f54c30c8ff3aa0a75fe135ee.png',
      badge: 'EXCLUSIVO'
    }
  ]
})

const checkAndTriggerGamingPopup = () => {
  try {
    if (!isGamingNavVisible.value) return
    const todayStr = new Date().toISOString().slice(0, 10)
    const raw = localStorage.getItem(gamingPopupImpressionKey)
    let data = { date: todayStr, count: 0, lastShown: 0 }
    if (raw) {
      try {
        const parsed = JSON.parse(raw)
        if (parsed && parsed.date === todayStr) {
          data = parsed
        }
      } catch (_) {}
    }

    if (data.count >= 2) return

    const now = Date.now()
    if (data.count === 1 && (now - (data.lastShown || 0)) < 2 * 60 * 60 * 1000) {
      return
    }

    setTimeout(() => {
      if (
        showCartDrawer.value ||
        showClientGameInquiry.value ||
        showGamingDetailModal.value ||
        showSharePlaqueModal.value ||
        showOrderSuccessModal.value ||
        showCustomerToolsModal.value ||
        showGamerToolsModal.value
      ) {
        return
      }
      showGamingAttentionPopup.value = true
      data.count += 1
      data.lastShown = Date.now()
      localStorage.setItem(gamingPopupImpressionKey, JSON.stringify(data))
    }, 4500)
  } catch (_) {}
}

const dismissGamingPopupForToday = () => {
  showGamingAttentionPopup.value = false
  try {
    const todayStr = new Date().toISOString().slice(0, 10)
    localStorage.setItem(gamingPopupImpressionKey, JSON.stringify({
      date: todayStr,
      count: 2,
      lastShown: Date.now()
    }))
    toast.add('Pop-up de juegos silenciado por hoy. ¡Disfruta la tienda!', 'info')
  } catch (_) {}
}

const handleGamingPopupExplore = () => {
  showGamingAttentionPopup.value = false
  selectStoreSection('gaming')
}

const copyBlackFridayCoupon = () => {
  const code = String(adminStore.marketingCampaign?.promoCouponCode || adminStore.marketingCampaign?.highlightedCode || 'BIENVENIDO10').trim().toUpperCase()
  const badge = String(adminStore.marketingCampaign?.promoCouponBadge || '10% OFF Cupón').trim()
  try {
    navigator.clipboard.writeText(code)
    toast.add(`¡Cupón ${code} copiado! Disfrutá ${badge} en tu orden 🔥`, 'success')
  } catch (_) {
    toast.add(`Cupón de descuento: ${code}`, 'info')
  }
}

const openBlackFridayModal = () => {
  showGamingAttentionPopup.value = true
}

const handlePromoPopupExplorePackages = () => {
  showGamingAttentionPopup.value = false
  selectStoreSection('packages')
}

const handleBlackFridayWhatsApp = (itemTitle = '') => {
  showGamingAttentionPopup.value = false
  const code = String(adminStore.marketingCampaign?.promoCouponCode || adminStore.marketingCampaign?.highlightedCode || 'BIENVENIDO10').trim().toUpperCase()
  const badge = String(adminStore.marketingCampaign?.promoCouponBadge || '10% OFF Cupón').trim()
  const mention = itemTitle ? ` por *${itemTitle}*` : ' por las ofertas activas'
  const msg = `¡Hola ${resellerStoreName.value}! Vi la promo oficial en la web y quiero aprovechar el cupón *${code}* (${badge})${mention} 🎮🍿🔥`
  const cleanPhone = effectiveDistributorPhone.value.replace(/[^0-9]/g, '') || '5492915658321'
  window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank')
}

const handleGamingPopupWhatsApp = (gameTitle = '') => {
  showGamingAttentionPopup.value = false
  const gameMention = gameTitle ? ` por el juego *${gameTitle}*` : ' por el catálogo de juegos de PS5 / PS4'
  const msg = `¡Hola ${resellerStoreName.value}! Vi el cartel de juegos en la web y me gustaría consultar disponibilidad y precio${gameMention} 🎮🔥`
  const cleanPhone = effectiveDistributorPhone.value.replace(/[^0-9]/g, '') || '5492915658321'
  window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank')
}

// ==========================================
// CONSULTA / PEDIDO MANUAL DE JUEGO AL ADMIN (CLIENTE)
// ==========================================
const showClientGameInquiry = ref(false)
const submittedClientInquiry = ref(null)
const clientGameInquiryForm = ref({
  title: '',
  platform: 'PS5',
  licenseType: 'Primaria',
  name: '',
  phone: '',
  notes: ''
})

const openClientGameInquiry = (prefillTitle = '') => {
  if (prefillTitle && String(prefillTitle).trim()) {
    clientGameInquiryForm.value.title = String(prefillTitle).trim()
  }
  if (!clientGameInquiryForm.value.name && (clientForm.value.fullName || clientForm.value.name)) {
    clientGameInquiryForm.value.name = clientForm.value.fullName || clientForm.value.name
  }
  if (!clientGameInquiryForm.value.phone && (clientForm.value.whatsapp || clientForm.value.phone)) {
    clientGameInquiryForm.value.phone = clientForm.value.whatsapp || clientForm.value.phone
  }
  showClientGameInquiry.value = true
}

const submitClientGameInquiry = (alsoWhatsApp = false) => {
  const title = clientGameInquiryForm.value.title.trim()
  if (!title) {
    toast.add('Ingresa el nombre del juego que deseas consultar o solicitar.', 'warning')
    return
  }
  const cName = clientGameInquiryForm.value.name.trim() || clientForm.value.fullName || clientForm.value.name || 'Cliente Web'
  const cPhone = clientGameInquiryForm.value.phone.trim() || clientForm.value.whatsapp || clientForm.value.phone || ''
  const resId = clientForm.value.selectedResellerId || 'DIRECT'
  const resName = currentReseller.value?.storeName || currentReseller.value?.name || ''

  const res = adminStore.createSupportTicket({
    type: 'game_request',
    sourceRole: 'client',
    category: 'gaming',
    clientNumber: clientForm.value.clientNumber || 'WEB',
    clientName: cName,
    phone: cPhone,
    resellerId: resId,
    resellerName: resName,
    requestedGame: title,
    requestedPlatform: clientGameInquiryForm.value.platform,
    requestedLicense: clientGameInquiryForm.value.licenseType,
    subject: `Pedido Manual Cliente: ${title} (${clientGameInquiryForm.value.platform})`,
    message: clientGameInquiryForm.value.notes.trim() || `Consulta / solicitud manual por ${title} (${clientGameInquiryForm.value.platform} - ${clientGameInquiryForm.value.licenseType}).`
  })
  if (res.success) {
    submittedClientInquiry.value = res.ticket
    toast.add(`📩 Solicitud #${res.ticket.id} enviada al Administrador. Te responderemos pronto.`, 'success')
    if (alsoWhatsApp) {
      const targetPhone = effectiveDistributorPhone.value.replace(/\D/g, '')
      const msg = `¡Hola ${resellerStoreName.value}! 🎮 Quiero consultar / pedir manualmente el siguiente juego:\n\n• *Juego:* ${title}\n• *Consola:* ${clientGameInquiryForm.value.platform}\n• *Licencia:* ${clientGameInquiryForm.value.licenseType}\n• *Detalle:* ${clientGameInquiryForm.value.notes.trim() || 'Consulta de precio y disponibilidad'}\n• *Mi Nombre:* ${cName}${cPhone ? ` (${cPhone})` : ''}\n• *Ref Ticket:* #${res.ticket.id}`
      const waUrl = targetPhone
        ? `https://wa.me/${targetPhone}?text=${encodeURIComponent(msg)}`
        : `https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`
      window.open(waUrl, '_blank')
    }
    clientGameInquiryForm.value.title = ''
    clientGameInquiryForm.value.notes = ''
  }
}

// Base URL canónica oficial para producción (streamepro.me)
const getBaseOrigin = () => {
  if (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    return window.location.origin
  }
  return 'https://streamepro.me'
}

// Resolver revendedor con máxima flexibilidad (Slug, ID, username, tienda o número correlativo)
const resolveReseller = (param) => {
  if (!param) return null
  const q = String(param).trim().toLowerCase()
  if (!q || q === 'direct' || q === 'oficial' || q === 'null' || q === 'undefined') return null

  // 1. Coincidencia por resolver central de adminStore (shopSlug, shopConfig.slug, id, username, storeName)
  const fromStore = adminStore.resolveResellerBySlug(q)
  if (fromStore) return fromStore

  // 2. Coincidencia exacta de ID (RES-01, res-01)
  let found = adminStore.resellers.find(r => r.id?.toLowerCase() === q)
  if (found) return found

  // 3. Coincidencia por username (distribuidor, carlos)
  found = adminStore.resellers.find(r => r.username?.toLowerCase() === q)
  if (found) return found

  // 4. Coincidencia por storeName o nombre
  found = adminStore.resellers.find(r => 
    r.storeName?.toLowerCase() === q || 
    r.name?.toLowerCase() === q ||
    r.shopConfig?.storeName?.toLowerCase() === q
  )
  if (found) return found

  // 5. Coincidencia por número correlativo (ej: ?ref=1 o ?ref=01 -> RES-01)
  const digits = q.replace(/\D/g, '')
  if (digits.length > 0) {
    found = adminStore.resellers.find(r => {
      const rDigits = r.id?.replace(/\D/g, '')
      return rDigits && parseInt(rDigits, 10) === parseInt(digits, 10)
    })
    if (found) return found
  }

  return null
}

// Detección de Parámetros de URL: Slug de Tienda (/:shopSlug), Afiliado (?ref=RES-01) y Producto compartido (?prod=962)
const applyRouteParams = () => {
  const slugParam = route.params.shopSlug || route.query.shop
  const refParam = route.query.ref || slugParam

  // Rastreo de clics de marketing entrantes
  if (refParam || route.query.promo || route.query.plat || route.query.game || route.query.pkg || route.query.prod || route.query.sorteo) {
    try {
      const clickTrackKey = `clk_${route.fullPath}`
      if (typeof window !== 'undefined' && !sessionStorage.getItem(clickTrackKey)) {
        sessionStorage.setItem(clickTrackKey, '1')
        let targetType = 'store'
        let targetId = ''
        if (route.query.game) { targetType = 'gaming'; targetId = String(route.query.game) }
        else if (route.query.plat) { targetType = 'streaming'; targetId = String(route.query.plat) }
        else if (route.query.pkg) { targetType = 'combo'; targetId = String(route.query.pkg) }
        else if (route.query.prod) { targetType = 'physical'; targetId = String(route.query.prod) }
        else if (route.query.sorteo) { targetType = 'giveaway'; targetId = String(route.query.sorteo) }

        adminStore.recordMarketingClick({
          type: targetType,
          targetId,
          ref: String(refParam || clientForm.value.selectedResellerId || 'DIRECT'),
          channel: String(route.query.utm_source || 'direct'),
          platform: String(route.query.plat || ''),
          promoCode: String(route.query.promo || '')
        })
      }
    } catch (_) {}
  }
  if (refParam) {
    const cleanRef = String(refParam).trim().toLowerCase()
    if (cleanRef === 'direct' || cleanRef === 'oficial') {
      clientForm.value.selectedResellerId = 'DIRECT'
      try {
        localStorage.removeItem('streamepro_referral')
        localStorage.removeItem('streamepro_shop_slug')
      } catch (e) {}
    } else {
      const matchedRes = resolveReseller(cleanRef)
      if (matchedRes) {
        clientForm.value.selectedResellerId = matchedRes.id
        try {
          localStorage.setItem('streamepro_referral', matchedRes.id)
          if (matchedRes.shopConfig?.slug || matchedRes.shopSlug || slugParam) {
            localStorage.setItem('streamepro_shop_slug', matchedRes.shopConfig?.slug || matchedRes.shopSlug || slugParam)
          }
        } catch (e) {}
        const storeDisplayName = matchedRes.shopConfig?.storeName || matchedRes.storeName || matchedRes.name
        toast.add(`Atendido por distribuidor oficial: ${storeDisplayName}`, 'info')
      }
    }
  } else {
    // Si no viene en la URL, verificar si tenía referido previo guardado en memoria
    try {
      const savedRef = localStorage.getItem('streamepro_referral')
      if (savedRef) {
        const matchedRes = resolveReseller(savedRef)
        if (matchedRes) {
          clientForm.value.selectedResellerId = matchedRes.id
        } else {
          clientForm.value.selectedResellerId = 'DIRECT'
        }
      } else {
        clientForm.value.selectedResellerId = 'DIRECT'
      }
    } catch (e) {
      clientForm.value.selectedResellerId = 'DIRECT'
    }
  }

  // Código de descuento compartido (?promo=CODE / ?cup=CODE / ?d=CODE)
  const rawPromoParam = route.query.promo || route.query.cup || route.query.d
  if (rawPromoParam) {
    const cleanPromo = normalizePromoCode(rawPromoParam)
    if (cleanPromo) {
      try {
        localStorage.setItem('streamepro_active_promo', cleanPromo)
      } catch (e) {}
      syncPersistedPromoBanner(true)
    }
  } else {
    syncPersistedPromoBanner(false)
  }

  // Sincronizar filtro de categoría si viene en URL (?cat=virales)
  if (route.query.cat) {
    physicalCategoryFilter.value = route.query.cat
  }

  // Redirección y activación de sección física, digital, gaming, paquetes, sorteos o todo
  const secParam = String(route.params?.section || '').toLowerCase()
  const pathLower = String(route.path || '/').toLowerCase()
  const isResellerBase = Boolean(route.params?.shopSlug) && !secParam
  const matchesPath = (prefixes) => !route.params?.shopSlug && prefixes.some(p => pathLower === p || pathLower.startsWith(p + '/'))

  if (route.query.sec === 'sorteos' || route.query.sorteo || ['sorteos', 'sorteo', 'descuentos', 'embajadores'].includes(secParam) || matchesPath(['/sorteos', '/sorteo', '/descuentos', '/embajadores'])) {
    storeSection.value = 'sorteos'
  } else if (route.query.sec === 'physical' || ['tienda', 'catalogo', 'productos', 'p'].includes(secParam) || matchesPath(['/tienda', '/catalogo', '/productos', '/p'])) {
    storeSection.value = 'physical'
  } else if (route.query.sec === 'digital' || ['suscripciones', 'streaming', 'digital'].includes(secParam) || matchesPath(['/suscripciones', '/streaming', '/digital'])) {
    storeSection.value = 'digital'
  } else if (route.query.sec === 'gaming' || route.query.game || route.query.g || ['juegos', 'gaming', 'videojuegos', 'ps5', 'ps4', 'ps3', 'playstation'].includes(secParam) || matchesPath(['/juegos', '/gaming', '/videojuegos', '/ps5', '/ps4', '/ps3', '/playstation', '/juego', '/j'])) {
    storeSection.value = 'gaming'
  } else if (route.query.sec === 'packages' || route.query.pkg || ['combos', 'paquetes', 'ofertas'].includes(secParam) || matchesPath(['/combos', '/paquetes', '/ofertas'])) {
    storeSection.value = 'packages'
    if (route.query.pkg) {
      clientForm.value.isSharedUrl = true
      toast.add('¡Mostrando paquete promocional seleccionado!', 'info')
    }
  } else if (route.query.sec === 'all' || pathLower === '/' || isResellerBase) {
    storeSection.value = 'all'
  }

  // Búsqueda global desde querystring (?q=...)
  if (route.query.q) {
    const qStr = String(route.query.q).trim()
    gamingSearch.value = qStr
    searchQuery.value = qStr
    physicalSearchQuery.value = qStr
    if (!route.query.sec && route.path === '/') {
      storeSection.value = 'gaming'
    }
  }

  // Apertura de selección múltiple compartida (?games=id1,id2... o ?prods=id1,id2...)
  if (route.query.games) {
    const ids = String(route.query.games).split(',').map(s => s.trim()).filter(Boolean)
    if (ids.length > 0) {
      sharedSelectionGameIds.value = ids
      storeSection.value = 'gaming'
      clientForm.value.isSharedUrl = true
      toast.add(`🎯 Mostrando selección compartida (${ids.length} juegos)`, 'info')
    }
  }
  if (route.query.prods && isPhysicalNavVisible.value) {
    const ids = String(route.query.prods).split(',').map(s => s.trim()).filter(Boolean)
    if (ids.length > 0) {
      sharedSelectionProdIds.value = ids
      storeSection.value = 'physical'
      clientForm.value.isSharedUrl = true
      toast.add(`🎯 Mostrando selección compartida (${ids.length} productos)`, 'info')
    }
  }

  // Apertura automática de popup promocional desde cinta superior (?promoPopup=1)
  if (route.query.promoPopup === '1') {
    openBlackFridayModal()
  }

  // Apertura automática del carrito si viene en URL (?openCart=true)
  if (route.query.openCart === 'true' || route.query.cart === 'true') {
    showCartDrawer.value = true
    cartStore.openDrawer()
  }

  // Apertura automática de Tarjetas de Regalo (?giftcard=1 o ?redeem=GIFT-STP-...)
  if (route.query.giftcard || route.query.regalo) {
    giftCardModalTab.value = 'create'
    showGiftCardModal.value = true
  } else if (route.query.redeem || route.query.canjear) {
    giftCardModalTab.value = 'redeem'
    showGiftCardModal.value = true
  }

  // Previsualización y apertura automática de producto físico compartido
  const sharedProdId = route.query.prod || route.query.p
  if (sharedProdId && isPhysicalNavVisible.value) {
    clientForm.value.isSharedUrl = true
    storeSection.value = 'physical'
    const cleanId = String(sharedProdId).trim().toLowerCase()
    const foundProd = (adminStore.physicalProducts || []).find(p => String(p.id).trim().toLowerCase() === cleanId || String(p.sku || '').trim().toLowerCase() === cleanId)
    if (foundProd) {
      openPhysicalModal(foundProd)
      toast.add(`📦 ¡Bienvenido! Mostrando: ${foundProd.name.slice(0, 32)}...`, 'info')
    }
  }

  // Previsualización y apertura automática de paquete o combo compartido (?pkg=C001)
  const sharedPkgId = route.query.pkg
  if (sharedPkgId) {
    clientForm.value.isSharedUrl = true
    storeSection.value = 'packages'
    const cleanPkgId = String(sharedPkgId).trim().toLowerCase()
    highlightedPackageId.value = cleanPkgId
    const foundPkg = (adminStore.packages || []).find(p => String(p.id).trim().toLowerCase() === cleanPkgId || String(p.sku || '').trim().toLowerCase() === cleanPkgId)
    if (foundPkg) {
      toast.add(`🎁 Combo Seleccionado: ${foundPkg.title}`, 'info')
    }
    setTimeout(() => {
      const el = document.getElementById(`combo-${cleanPkgId}`) || document.getElementById('section-combos')
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    }, 450)
  }

  // Previsualización y apertura automática de videojuego digital compartido (?game=id)
  const sharedGameId = route.query.game || route.query.g
  if (sharedGameId) {
    clientForm.value.isSharedUrl = true
    storeSection.value = 'gaming'
    const cleanGameId = String(sharedGameId).trim().toLowerCase()
    const foundGame = (adminStore.processedGamingProducts || []).find(g => 
      String(g.id).trim().toLowerCase() === cleanGameId || 
      String(g.slug || '').trim().toLowerCase() === cleanGameId || 
      String(g.sku || '').trim().toLowerCase() === cleanGameId
    )
    if (foundGame) {
      if (route.query.lic && (route.query.lic === 'primary' || route.query.lic === 'secondary')) {
        setGameLicense(foundGame.id, route.query.lic)
      }
      if (route.query.plat && ['PS5_PS4', 'PS5', 'PS4', 'DUAL', 'PS3', 'Switch', 'Xbox', 'PC'].includes(String(route.query.plat))) {
        gamingPlatformFilter.value = String(route.query.plat)
      }
      openGamingDetail(foundGame)
      toast.add(`🎮 ¡Bienvenido! Mostrando: ${foundGame.title}`, 'info')
    } else if (!adminStore.isGamingCatalogLoaded) {
      adminStore.loadFullGamingCatalog().then(() => applyRouteParams()).catch(() => {})
    }
  } else if (route.query.plat) {
    const platParam = String(route.query.plat).trim()
    if (['PS5_PS4', 'PS5', 'PS4', 'DUAL', 'PS3', 'Switch', 'Xbox', 'PC'].includes(platParam) && (storeSection.value === 'gaming' || route.query.sec === 'gaming')) {
      gamingPlatformFilter.value = platParam
    } else if (storeSection.value === 'digital' || route.query.sec === 'digital' || !route.query.sec) {
      storeSection.value = 'digital'
      digitalPlatformFilter.value = platParam
      const cleanPlat = platParam.toLowerCase()
      const streamingList = (products.value && products.value.length ? products.value : (adminStore.streamingProducts || []))
      const foundProd = streamingList.find(p => (p.platform || '').toLowerCase() === cleanPlat || (p.name || '').toLowerCase().includes(cleanPlat))
      if (foundProd) {
        openConfig(foundProd)
        toast.add(`🎬 Mostrando planes oficiales de: ${foundProd.name}`, 'info')
      }
    }
  }

  // Detección de retorno desde Mercado Pago (?mp_status=approved&order_id=CLI-...)
  if (route.query.mp_status) {
    const mpStatus = String(route.query.mp_status).toLowerCase()
    const orderId = route.query.order_id || route.query.external_reference || ''

    if (mpStatus === 'approved') {
      toast.add(`🎉 ¡Pago Aprobado por Mercado Pago! Tu pedido #${orderId} está en preparación y entrega (60/90 min).`, 'success')
      sendLocalNotification(`🎉 Pago Aprobado #${orderId}`, {
        body: `Tu pago por Mercado Pago fue acreditado con éxito. Tiempo de entrega: 60 a 90 min.`,
        icon: '/pwa-192x192.png'
      })
    } else if (mpStatus === 'pending') {
      toast.add(`⏳ Tu pago en Mercado Pago para el pedido #${orderId} está pendiente de acreditación.`, 'info')
    } else if (mpStatus === 'failure') {
      toast.add(`⚠️ El pago con Mercado Pago para el pedido #${orderId} no se completó o fue cancelado. Puedes reintentar cuando desees.`, 'error')
    }

    // Limpiar parámetros de Mercado Pago de la URL para evitar duplicar alertas
    const cleanQuery = { ...route.query }
    const mpParamsToRemove = [
      'mp_status', 'order_id', 'collection_id', 'collection_status',
      'payment_id', 'status', 'external_reference', 'payment_type',
      'merchant_order_id', 'preference_id', 'site_id', 'processing_mode',
      'merchant_account_id'
    ]
    mpParamsToRemove.forEach(p => delete cleanQuery[p])
    router.replace({ path: route.path, query: cleanQuery }).catch(() => {})
  }
}

onMounted(async () => {
  adminStore.ensurePhysicalProductsLoaded()
  getRememberedSession('admin')
    .then(saved => {
      isAdminRemembered.value = Boolean(saved && (saved.username || saved.id === 'admin'))
    })
    .catch(() => {})
  const isDirectGamingRoute = route.path === '/juegos' || 
    route.path.startsWith('/juego') || 
    Boolean(route.query.game || route.query.g) || 
    storeSection.value === 'gaming'

  if (isDirectGamingRoute) {
    adminStore.ensureGamingProductsLoaded().catch(() => {})
  } else {
    // Carga no bloqueante en tiempo libre (idle) para mantener TTI inmediato en home
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      window.requestIdleCallback(() => {
        adminStore.loadFullGamingCatalog().catch(() => {})
      }, { timeout: 3500 })
    } else {
      setTimeout(() => {
        adminStore.loadFullGamingCatalog().catch(() => {})
      }, 2500)
    }
  }
  adminStore.initStoreSettingsSync().catch(() => {})
  applyRouteParams()
  checkAndTriggerGamingPopup()
  window.addEventListener('open-black-friday-modal', openBlackFridayModal)
  updateBlackFridayCountdown()
  setInterval(updateBlackFridayCountdown, 60000)
})

watch([() => route.path, () => route.query], () => {
  applyRouteParams()
  if (storeSection.value === 'gaming' && !adminStore.isGamingCatalogLoaded) {
    adminStore.ensureGamingProductsLoaded().catch(() => {})
  }
}, { deep: true })

watch(() => adminStore.processedGamingProducts?.length, (len) => {
  if (len > 0 && (route.query.game || route.query.g) && !selectedGamingProduct.value) {
    applyRouteParams()
  }
})

watch(() => adminStore.physicalProducts?.length, (len) => {
  if (len > 0 && (route.query.prod || route.query.p) && !selectedPhysicalProduct.value) {
    applyRouteParams()
  }
})

watch(() => adminStore.packages?.length, (len) => {
  if (len > 0 && route.query.pkg) {
    applyRouteParams()
  }
})

watch(() => products.value?.length, (len) => {
  if (len > 0 && route.query.plat && !selectedProduct.value) {
    applyRouteParams()
  }
})

const getMinStreamingPlanSummary = (product) => {
  const plansMap = getStreamingPlansDisplay(product)
  const entries = Object.entries(plansMap || {})
    .map(([pKey, plan]) => enrichStreamingPlanWithOfficialAR(plan, product?.platform || '', pKey))
    .filter(p => Number(p?.clientPrice || 0) > 0)
    .sort((a, b) => Number(a.clientPrice) - Number(b.clientPrice))
  return entries[0] || {
    clientPrice: getMinStreamingPrice(product),
    officialFinalPrice: 0,
    officialBasePrice: 0,
    officialTaxLabel: '',
    savingsAmount: 0,
    savingsPercent: 0
  }
}

const currentSelectedProductPlans = computed(() => {
  return getStreamingPlansDisplay(selectedProduct.value)
})

const orderStreamingViaWhatsApp = () => {
  if (!selectedProduct.value) return
  const plans = getStreamingPlansDisplay(selectedProduct.value)
  const planData = plans[selectedPlanKey.value] || {}
  const price = Number(planData.clientPrice || 0).toLocaleString()
  const msg = `Hola! Quiero contratar *${selectedProduct.value.name}* (${planData.label}) por *$${price} ARS/mes* en StreamePro. ¿Tienen disponibilidad inmediata para activar?`
  window.open(getWhatsAppContactUrl(msg), '_blank')
}

const openConfig = (product, initialPlanKey = null) => {
  selectedProduct.value = product
  const plans = getStreamingPlansDisplay(product)
  const keys = Object.keys(plans)
  const keyToSelect = (initialPlanKey && plans[initialPlanKey]) ? initialPlanKey : keys[0]
  selectedPlanKey.value = keyToSelect
  pinPreference.value = 'same'
  activationEmail.value = ''
  if (plans[keyToSelect]) {
    updateProfilesList(plans[keyToSelect])
  }
  isProfilesExpanded.value = true
  showConfigModal.value = true
}

const onPlanChange = () => {
  const plans = getStreamingPlansDisplay(selectedProduct.value)
  const planData = plans[selectedPlanKey.value]
  if (planData) updateProfilesList(planData)
}

const updateProfilesList = (planData) => {
  if (!planData) return
  const units = Number(planData.units || 1)
  const type = planData.type || 'perfil'
  const platform = String(selectedProduct.value?.platform || 'STREAMING').toUpperCase()

  customProfiles.value = Array.from({ length: units }, (_, idx) => ({
    name: type === 'perfil' 
      ? `PERFIL ${idx + 1} - ${platform}` 
      : `DISPOSITIVO ${idx + 1} - ${platform}`
  }))
}

const confirmAddToCart = () => {
  const plans = getStreamingPlansDisplay(selectedProduct.value)
  const planData = plans[selectedPlanKey.value] || selectedProduct.value?.plans?.[selectedPlanKey.value]
  
  if ((selectedProduct.value?.requiresActivationEmail || selectedProduct.value?.platform === 'Canva Pro' || selectedProduct.value?.platform === 'YouTube Premium') && !activationEmail.value.trim()) {
    toast.add('Por favor, ingresa el correo asociado a tu cuenta para recibir la activación', 'warning')
    return
  }

  cartStore.addItem(
    selectedProduct.value,
    selectedPlanKey.value,
    planData,
    customProfiles.value.map((p, idx) => ({ name: p.name.trim() || `PERFIL ${idx + 1} - ${selectedProduct.value.platform.toUpperCase()}` })),
    activationEmail.value.trim()
  )

  const lastItem = cartStore.items[cartStore.items.length - 1]
  if (lastItem) {
    lastItem.pinPreference = pinPreference.value
    lastItem.activationEmail = activationEmail.value.trim()
  }

  toast.add(`${selectedProduct.value.name} (${planData.label}) añadido al carrito`, 'success')
  showConfigModal.value = false
}

// GESTIÓN DE PRODUCTOS FÍSICOS (Sincronizado con revende.com.ar)
const openPhysicalModal = (product) => {
  if (!isPhysicalNavVisible.value) {
    toast.add('La tienda de productos físicos se encuentra actualmente en pausa o mantenimiento.', 'warning')
    return
  }
  selectedPhysicalProduct.value = product
  physicalQuantity.value = 1
  if (product.variables && product.variables.length > 0) {
    const firstAvailable = product.variables.find(v => v.available && v.stock > 0) || product.variables[0]
    selectedPhysicalVariant.value = firstAvailable
    activePhysicalImage.value = firstAvailable?.image || product.image
  } else {
    selectedPhysicalVariant.value = null
    activePhysicalImage.value = product.image
  }
  showPhysicalModal.value = true
}

const selectPhysicalVariant = (variant) => {
  selectedPhysicalVariant.value = variant
  if (variant.image) {
    activePhysicalImage.value = variant.image
  }
}

const selectPhysicalImage = (imgUrl) => {
  activePhysicalImage.value = imgUrl
}

const addPhysicalToCart = (product, qty = 1) => {
  if (!isPhysicalNavVisible.value) {
    toast.add('La tienda de productos físicos se encuentra actualmente en pausa o mantenimiento.', 'warning')
    return
  }
  if (!selectedPhysicalProduct.value && product.variables && product.variables.length > 1) {
    openPhysicalModal(product)
    return
  }
  const variant = (selectedPhysicalProduct.value?.id === product.id)
    ? selectedPhysicalVariant.value
    : (product.variables?.[0] || null)

  cartStore.addPhysicalItem(product, qty, variant)
  const variantTxt = variant && variant.name !== 'Variante 1' ? ` (${variant.name})` : ''
  toast.add(`"${product.name.slice(0, 25)}..."${variantTxt} añadido al carrito`, 'success')
  showPhysicalModal.value = false
}

const getProductDirectUrl = (product) => {
  if (!product) return ''
  const origin = getBaseOrigin()
  const refCode = isDirectSale.value ? '' : clientForm.value.selectedResellerId
  return refCode
    ? `${origin}/producto/${encodeURIComponent(product.id)}/${encodeURIComponent(refCode)}`
    : `${origin}/producto/${encodeURIComponent(product.id)}`
}

const getProductShortUrl = (product) => {
  if (!product) return ''
  const resId = isDirectSale.value ? '' : clientForm.value.selectedResellerId
  return resId ? `https://spro.li/producto/${product.id}/${resId}` : `https://spro.li/p/${product.id}`
}

const copyProductShortUrl = (product) => {
  const shortUrl = getProductShortUrl(product)
  if (navigator?.clipboard?.writeText) {
    navigator.clipboard.writeText(shortUrl).then(() => {
      toast.add('¡Enlace corto https://spro.li copiado con éxito!', 'success')
    }).catch(() => {
      toast.add('Error al copiar enlace corto', 'error')
    })
  } else {
    toast.add('Portapapeles no disponible en este dispositivo', 'error')
  }
}

const copyShareProductUrl = (product) => {
  const shareUrl = getProductDirectUrl(product)
  if (navigator?.clipboard?.writeText) {
    navigator.clipboard.writeText(shareUrl).then(() => {
      toast.add('¡Enlace de producto copiado! Compártelo donde quieras.', 'success')
    }).catch(() => {
      toast.add('Error al copiar enlace', 'error')
    })
  } else {
    toast.add('Portapapeles no disponible en este dispositivo', 'error')
  }
}

const shareProductWhatsApp = (product) => {
  const shareUrl = getProductDirectUrl(product)
  const discountText = product.hasDiscount ? ` (${product.discountPercentage}% OFF 🔥 Antes: ${product.originalPrice})` : ''
  const msg = `🔥 *MIRA ESTE PRODUCTO EN STREAMEPRO*\n📦 *${product.name}*\n💰 Precio: *${product.price}*${discountText}\n\n👉 Compra directa y garantía oficial aquí:\n${shareUrl}`
  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank')
}

// SEO Dinámico y Títulos Optimizados según Sección Actual
watch([currentPageSection, selectedPhysicalProduct, selectedGamingProduct], ([sec, prod, game]) => {
  if (game) {
    document.title = `${game.title} (${game.platform}) - $${(game.effectivePrimaryPrice || 0).toLocaleString()} ARS | PlayStation Store Oficial`
  } else if (prod) {
    document.title = `${prod.name} (${prod.price}) | StreamePro Oficial`
  } else if (sec === 'gaming') {
    document.title = 'Juegos Digitales PS5, PS4 & PS3 Oficiales | StreamePro Oficial'
  } else if (sec === 'physical') {
    document.title = 'Tienda de Productos Físicos & Tecnología | StreamePro Oficial'
  } else if (sec === 'digital') {
    document.title = 'Suscripciones Digitales & Pantallas 4K | StreamePro Oficial'
  } else if (sec === 'packages') {
    document.title = 'Combos & Paquetes Promocionales con Descuento | StreamePro Oficial'
  } else {
    document.title = 'StreamePro | Tienda Oficial de Streaming, Gaming & Tecnología'
  }
}, { immediate: true })

// ==================== BÚSQUEDA, FILTROS Y ORDENAMIENTO ====================
// Filtros y Paginación de Suscripciones Digitales
const searchQuery = ref('')
const selectedCategory = ref('All')
const digitalPlatformFilter = ref('All')
const digitalPlanTypeFilter = ref('all') // 'all' | 'perfil' | 'cuenta_completa'
const digitalSortBy = ref('recommended') // 'recommended' | 'price_asc' | 'price_desc' | 'name_asc'
const digitalOnlyInStock = ref(false)
const digitalCurrentPage = ref(1)
const digitalItemsPerPage = ref(8) // 4, 6, 8, 'all'

const hasActiveDigitalFilters = computed(() => {
  return searchQuery.value.trim() !== '' ||
    selectedCategory.value !== 'All' ||
    digitalPlatformFilter.value !== 'All' ||
    digitalPlanTypeFilter.value !== 'all' ||
    digitalSortBy.value !== 'recommended' ||
    digitalOnlyInStock.value
})

const resetDigitalFilters = () => {
  searchQuery.value = ''
  selectedCategory.value = 'All'
  digitalPlatformFilter.value = 'All'
  digitalPlanTypeFilter.value = 'all'
  digitalSortBy.value = 'recommended'
  digitalOnlyInStock.value = false
  digitalCurrentPage.value = 1
}

// Paginación y Categorías de Paquetes y Combos
const packagesCurrentPage = ref(1)
const packagesItemsPerPage = ref(12) // 6, 12, 24, 'all'
const packageCategoryFilter = ref('all') // 'all' | 'streaming' | 'internet' | 'reseller'

// Reseñas de Clientes Verificados & Confiabilidad
const selectedReviewCategory = ref('all') // 'all' | 'streaming' | 'gaming' | 'combos' | 'internet'
const showAddReviewModal = ref(false)
const newReviewForm = ref({
  name: '',
  location: '',
  category: 'streaming',
  product: '',
  rating: 5,
  title: '',
  comment: ''
})

const customerReviewsSummary = computed(() => {
  const list = adminStore.customerReviews || []
  return {
    all: list.length,
    streaming: list.filter(r => r.category === 'streaming').length,
    gaming: list.filter(r => r.category === 'gaming').length,
    combos: list.filter(r => r.category === 'combos').length,
    internet: list.filter(r => r.category === 'internet').length,
  }
})

const filteredCustomerReviews = computed(() => {
  const list = adminStore.customerReviews || []
  if (selectedReviewCategory.value === 'all') return list
  return list.filter(r => r.category === selectedReviewCategory.value)
})

const submitNewReview = () => {
  if (!newReviewForm.value.name.trim() || !newReviewForm.value.comment.trim()) {
    toast.add('Por favor completa tu nombre y comentario', 'error')
    return
  }
  adminStore.addCustomerReview(newReviewForm.value)
  toast.add('¡Gracias por tu reseña! Ha sido publicada con éxito.', 'success')
  showAddReviewModal.value = false
  newReviewForm.value = {
    name: '',
    location: '',
    category: 'streaming',
    product: '',
    rating: 5,
    title: '',
    comment: ''
  }
}

const handleLikeReview = (reviewId) => {
  adminStore.likeCustomerReview(reviewId)
  toast.add('¡Gracias por tu valoración!', 'success')
}

// Filtros, Ordenamiento y Paginación de Productos Físicos
const physicalSearchQuery = ref('')
const physicalCategoryFilter = ref('All')
const onlyDiscountsFilter = ref(false)
const freeShippingFilter = ref(false)
const inStockOnlyFilter = ref(false)
const physicalPriceRange = ref('all') // 'all', 'under_15k', '15k_to_30k', '30k_to_60k', 'over_60k'
const minPriceFilter = ref('')
const maxPriceFilter = ref('')
const physicalSortBy = ref('default') // 'default', 'price_asc', 'price_desc', 'discount_desc', 'stock_desc', 'name_asc'
const physicalCurrentPage = ref(1)
const physicalItemsPerPage = ref(16) // 12, 16, 24, 32, 48, 'all'

// ==================== COLECCIONES DE OFERTAS MÚLTIPLES PARA PÁGINA PRINCIPAL ====================
// 1. Teaser Curado de Rubros Destacados
const homeFeaturedCategories = computed(() => {
  const list = []
  if (isStreamingNavVisible.value) {
    list.push({ id: 'digital', name: 'Suscripciones 4K', icon: '🎬', count: `${products.value?.length || 8} Oficiales`, path: '/suscripciones', desc: 'Max, Disney+, Prime Video, Spotify y más', badge: 'Entrega 10-15m', badgeBg: 'bg-sky-500/20 text-sky-300 border-sky-500/30' })
  }
  if (isGamingNavVisible.value) {
    list.push({ id: 'gaming', name: 'Juegos PS5/PS4/PS3', icon: '🎮', count: `${(adminStore.totalGamingProductsCount || 15328).toLocaleString('es-AR')} Títulos`, path: '/juegos', desc: 'Cuentas Primarias & Secundarias Oficiales', badge: 'PS Store Oficial', badgeBg: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30' })
  }
  if (isCombosNavVisible.value) {
    list.push({ id: 'packages', name: 'Combos & Packs', icon: '🎁', count: `${adminStore.packages.filter(p => p.active).length} Combos`, path: '/combos', desc: 'Paquetes combinados hasta 45% OFF', badge: 'Super Ahorro', badgeBg: 'bg-pink-500/20 text-pink-300 border-pink-500/30' })
  }
  list.push({ id: 'giftcards', name: 'Tarjetas de Regalo', icon: '💳', count: 'Hasta 20% OFF', action: 'open_giftcards', desc: 'Saldo canjeable desde $20.000', badge: 'Beneficio VIP', badgeBg: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' })

  if (isPhysicalNavVisible.value) {
    const phys = adminStore.physicalProducts || []
    const countVirales = phys.filter(p => !p.adminOnly && p.categoryId !== 'paginas' && (p.categoryId === 'virales' || (p.categoryIds && p.categoryIds.includes('virales')))).length
    const countCelulares = phys.filter(p => !p.adminOnly && p.categoryId !== 'paginas' && (String(p.categoryId || '').includes('celular') || (p.categoryIds && p.categoryIds.some(c => c.includes('celular'))))).length

    list.push(
      { id: 'virales', name: 'Virales TikTok', icon: '🔥', count: `${countVirales} Items`, path: '/tienda', query: { cat: 'virales' }, desc: 'Tendencias más pedidas del momento', badge: 'Tendencia', badgeBg: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
      { id: 'celulares', name: 'Celulares & Tech', icon: '📱', count: `${countCelulares} Accesorios`, path: '/tienda', query: { cat: 'celulares' }, desc: 'Audio, cables, cargadores y soportes', badge: 'Tech', badgeBg: 'bg-blue-500/20 text-blue-300 border-blue-500/30' }
    )
  }

  return list
})

// 2. Selección de Ofertas 1: Top Plataformas Digitales Filtradas
const homeFeaturedDigital = computed(() => {
  if (!isStreamingNavVisible.value) return []
  const allowedPlatforms = resellerShopConfig.value?.enabledStreamingPlatforms || []
  const topPlatforms = ['Disney+', 'Max', 'Spotify', 'Prime Video', 'IPTV', 'YouTube Premium', 'Canva Pro', 'Netflix', 'Netflix Perfil Extra']
  return products.value.filter(p => {
    if (allowedPlatforms.length > 0 && !allowedPlatforms.includes(p.platform) && !allowedPlatforms.includes(p.name)) {
      return false
    }
    return topPlatforms.includes(p.platform)
  })
})

// 3. Selección de Ofertas 2: Top Paquetes & Combos con Máximo Ahorro
const homeFeaturedPackages = computed(() => {
  if (!isCombosNavVisible.value) return []
  const list = adminStore.computedPackages || adminStore.packages || []
  const allowedCombos = resellerShopConfig.value?.enabledCombos || []
  return list.filter(p => {
    if (!p.active) return false
    if (allowedCombos.length > 0 && !allowedCombos.includes(p.id)) return false
    return true
  }).slice(0, 3)
})

// (homeFeaturedGaming moved before popupFeaturedGames)

// 4. Selección de Ofertas 3: Top 8 Productos Físicos con Descuento / Envío Gratis
const homeFeaturedPhysicalDeals = computed(() => {
  if (!isPhysicalNavVisible.value) return []
  const list = adminStore.physicalProducts || []
  const allowedCats = resellerShopConfig.value?.enabledPhysicalCategories || []
  const deals = list.filter(p => {
    if (p.adminOnly || p.categoryId === 'paginas' || (Array.isArray(p.categoryIds) && p.categoryIds.includes('paginas'))) return false
    if (allowedCats.length > 0) {
      const pCatName = p.category || p.categoryName || p.categoryId || ''
      const inCats = allowedCats.some(c => 
        pCatName.toLowerCase().includes(c.toLowerCase()) || 
        (Array.isArray(p.categoryIds) && p.categoryIds.some(cid => cid.toLowerCase().includes(c.toLowerCase())))
      )
      if (!inCats) return false
    }
    return p.hasDiscount || (Number(p.priceNumeric) || 0) >= 40000
  })
  return deals.sort((a, b) => {
    const discA = Number(a.discountPercentage) || 0
    const discB = Number(b.discountPercentage) || 0
    if (discB !== discA) return discB - discA
    return (Number(b.stock) || 0) - (Number(a.stock) || 0)
  }).slice(0, 8)
})

const goToCategory = (item) => {
  if (item.action === 'open_giftcards' || item.id === 'giftcards') {
    giftCardModalTab.value = 'create'
    showGiftCardModal.value = true
    return
  }
  if (item.query?.cat) {
    physicalCategoryFilter.value = item.query.cat
  }
  const targetPath = getSectionLink(item.path.replace(/^\//, ''))
  router.push({ path: targetPath, query: item.query || {} })
}

// Métricas computadas de filtros rápidos del catálogo físico
const physicalDiscountsCount = computed(() => {
  if (!isPhysicalNavVisible.value) return 0
  const list = adminStore.physicalProducts || []
  return list.filter(p => !p.adminOnly && p.categoryId !== 'paginas' && p.hasDiscount && p.discountPercentage > 0).length
})

const physicalFreeShippingCount = computed(() => {
  if (!isPhysicalNavVisible.value) return 0
  const list = adminStore.physicalProducts || []
  return list.filter(p => !p.adminOnly && p.categoryId !== 'paginas' && (Number(p.priceNumeric) || 0) >= 40000).length
})

const physicalInStockCount = computed(() => {
  if (!isPhysicalNavVisible.value) return 0
  const list = adminStore.physicalProducts || []
  return list.filter(p => !p.adminOnly && p.categoryId !== 'paginas' && (Number(p.stock) || 0) > 0).length
})

const activePhysicalFiltersCount = computed(() => {
  let count = 0
  if (physicalSearchQuery.value) count++
  if (physicalCategoryFilter.value !== 'All') count++
  if (onlyDiscountsFilter.value) count++
  if (freeShippingFilter.value) count++
  if (inStockOnlyFilter.value) count++
  if (physicalPriceRange.value !== 'all') count++
  if (minPriceFilter.value !== '' || maxPriceFilter.value !== '') count++
  if (physicalSortBy.value !== 'default') count++
  return count
})

function scrollToSection(sectionId) {
  if (typeof document !== 'undefined') {
    const el = document.getElementById(sectionId)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }
}

const selectStoreSection = (sec, targetAnchor = null) => {
  storeSection.value = sec
  const query = { ...route.query }
  delete query.sec

  if (sec === 'all' || sec === 'home') {
    router.push({ path: getSectionLink('home'), query }).catch(() => {})
  } else if (sec === 'digital') {
    router.push({ path: getSectionLink('suscripciones'), query }).catch(() => {})
  } else if (sec === 'gaming') {
    router.push({ path: getSectionLink('juegos'), query }).catch(() => {})
  } else if (sec === 'packages') {
    router.push({ path: getSectionLink('combos'), query }).catch(() => {})
  } else if (sec === 'physical') {
    router.push({ path: getSectionLink('tienda'), query }).catch(() => {})
  } else if (sec === 'sorteos') {
    router.push({ path: getSectionLink('sorteos'), query }).catch(() => {})
  }

  if (targetAnchor && typeof document !== 'undefined') {
    setTimeout(() => {
      scrollToSection(targetAnchor)
    }, 50)
  }
}

const toggleOnlyDiscounts = () => {
  onlyDiscountsFilter.value = !onlyDiscountsFilter.value
  if (onlyDiscountsFilter.value) {
    if (isPhysicalNavVisible.value) {
      if (currentPageSection.value !== 'physical') {
        router.push({ path: getSectionLink('tienda') })
      }
      toast.add(`🔥 Mostrando productos con ofertas y descuentos activos`, 'info')
    } else {
      router.push({ path: getSectionLink('combos') })
      toast.add(`🎁 Mostrando combos y paquetes con descuento`, 'info')
    }
  } else {
    toast.add('Mostrando todos los productos del catálogo', 'info')
  }
}

const toggleFreeShipping = () => {
  if (!isPhysicalNavVisible.value) return
  freeShippingFilter.value = !freeShippingFilter.value
  if (freeShippingFilter.value) {
    if (currentPageSection.value !== 'physical') {
      router.push({ path: getSectionLink('tienda') })
    }
    toast.add('🚚 Mostrando solo productos con Envío Gratis (+$40.000)', 'info')
  } else {
    toast.add('Filtro de envío gratis desactivado', 'info')
  }
}

const getWhatsAppContactUrl = (customMsg = '') => {
  const targetPhone = effectiveDistributorPhone.value
  
  let cleanPhone = targetPhone.replace(/[^0-9]/g, '')
  if (cleanPhone.startsWith('0')) cleanPhone = cleanPhone.substring(1)
  if (cleanPhone.length === 10) cleanPhone = `549${cleanPhone}`
  else if (cleanPhone.length === 11 && cleanPhone.startsWith('15')) cleanPhone = `54911${cleanPhone.substring(2)}`
  else if (cleanPhone.length === 12 && cleanPhone.startsWith('54') && !cleanPhone.startsWith('549')) cleanPhone = `549${cleanPhone.substring(2)}`

  const msg = customMsg || `¡Hola! Me comunico desde la web oficial de StreamePro para consultar por productos, stock y promociones disponibles 🚀`
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`
}

// ----------------- SECCIÓN 1: SUSCRIPCIONES DIGITALES -----------------
const filteredProducts = computed(() => {
  if (!isStreamingNavVisible.value) return []
  const allowedPlatforms = resellerShopConfig.value?.enabledStreamingPlatforms || []
  let list = products.value.filter(p => {
    if (allowedPlatforms.length > 0 && !allowedPlatforms.includes(p.platform) && !allowedPlatforms.includes(p.name)) {
      return false
    }
    const matchCat = selectedCategory.value === 'All' || p.category === selectedCategory.value
    const matchPlatform = digitalPlatformFilter.value === 'All' || 
      p.platform.toLowerCase() === digitalPlatformFilter.value.toLowerCase() ||
      p.name.toLowerCase().includes(digitalPlatformFilter.value.toLowerCase())
    const q = searchQuery.value.toLowerCase().trim()
    const matchSearch = !q || p.name.toLowerCase().includes(q) || p.platform.toLowerCase().includes(q) ||
      (p.description && p.description.toLowerCase().includes(q))
    if (!matchCat || !matchPlatform || !matchSearch) return false

    // Filtro por Modalidad (Perfil individual con PIN vs Cuenta completa familiar)
    if (digitalPlanTypeFilter.value !== 'all') {
      const plans = Object.values(getStreamingPlansDisplay(p))
      if (digitalPlanTypeFilter.value === 'perfil') {
        const hasPerfil = plans.some(pl => pl.type === 'perfil' || pl.type === 'perfil_extra' || (pl.label && pl.label.toLowerCase().includes('perfil')) || pl.units === 1)
        if (!hasPerfil) return false
      } else if (digitalPlanTypeFilter.value === 'cuenta_completa') {
        const hasCompleta = plans.some(pl => pl.type === 'cuenta_completa' || (pl.label && pl.label.toLowerCase().includes('cuenta completa')) || (pl.label && pl.label.toLowerCase().includes('familiar')) || (pl.units && pl.units >= 3))
        if (!hasCompleta) return false
      }
    }

    // Filtro por Stock Inmediato
    if (digitalOnlyInStock.value) {
      const stock = adminStore.getPlatformStock(p.platform)
      if (stock.status !== 'in_stock') return false
    }

    return true
  })

  // Ordenamiento Dinámico
  if (digitalSortBy.value === 'price_asc') {
    list = [...list].sort((a, b) => getMinStreamingPrice(a) - getMinStreamingPrice(b))
  } else if (digitalSortBy.value === 'price_desc') {
    list = [...list].sort((a, b) => getMinStreamingPrice(b) - getMinStreamingPrice(a))
  } else if (digitalSortBy.value === 'name_asc') {
    list = [...list].sort((a, b) => a.name.localeCompare(b.name))
  }

  return list
})

const digitalTotalPages = computed(() => {
  if (digitalItemsPerPage.value === 'all') return 1
  const perPage = Number(digitalItemsPerPage.value) || 8
  return Math.max(1, Math.ceil(filteredProducts.value.length / perPage))
})

const paginatedDigitalProducts = computed(() => {
  if (digitalItemsPerPage.value === 'all') {
    return filteredProducts.value
  }
  const perPage = Number(digitalItemsPerPage.value) || 8
  const start = (digitalCurrentPage.value - 1) * perPage
  return filteredProducts.value.slice(start, start + perPage)
})

const changeDigitalPage = (page) => {
  if (page < 1) page = 1
  if (page > digitalTotalPages.value) page = digitalTotalPages.value
  digitalCurrentPage.value = page
  scrollToSection('suscripciones-digitales')
}

watch([searchQuery, selectedCategory, digitalPlatformFilter, digitalPlanTypeFilter, digitalSortBy, digitalOnlyInStock, digitalItemsPerPage], () => {
  digitalCurrentPage.value = 1
})

// ----------------- SECCIÓN 2: PAQUETES & COMBOS -----------------
const packageCategoryCounts = computed(() => {
  const list = adminStore.computedPackages || adminStore.packages || []
  const active = list.filter(p => p.active)
  return {
    all: active.length,
    streaming: active.filter(p => !p.category || p.category === 'streaming').length,
    gaming: active.filter(p => p.category === 'gaming').length,
    internet: active.filter(p => p.category === 'internet').length,
    reseller: active.filter(p => p.category === 'iptv_reseller' || p.category === 'reseller').length
  }
})

const filteredPackages = computed(() => {
  if (!isCombosNavVisible.value) return []
  const list = adminStore.computedPackages || adminStore.packages || []
  const allowedCombos = resellerShopConfig.value?.enabledCombos || []
  return list.filter(p => {
    if (!p.active) return false
    if (allowedCombos.length > 0 && !allowedCombos.includes(p.id)) return false
    if (packageCategoryFilter.value !== 'all') {
      const cat = p.category || 'streaming'
      if (packageCategoryFilter.value === 'streaming' && cat !== 'streaming') return false
      if (packageCategoryFilter.value === 'gaming' && cat !== 'gaming') return false
      if (packageCategoryFilter.value === 'internet' && cat !== 'internet') return false
      if (packageCategoryFilter.value === 'reseller' && (cat !== 'iptv_reseller' && cat !== 'reseller')) return false
    }
    const q = searchQuery.value.toLowerCase().trim()
    const matchSearch = !q || p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q) || (p.services && p.services.some(s => s.platform.toLowerCase().includes(q)))
    const matchDiscount = !onlyDiscountsFilter.value || (p.originalPrice > p.promoPrice)
    return matchSearch && matchDiscount
  })
})

const packagesTotalPages = computed(() => {
  if (packagesItemsPerPage.value === 'all') return 1
  const perPage = Number(packagesItemsPerPage.value) || 6
  return Math.max(1, Math.ceil(filteredPackages.value.length / perPage))
})

const paginatedPackages = computed(() => {
  if (packagesItemsPerPage.value === 'all') {
    return filteredPackages.value
  }
  const perPage = Number(packagesItemsPerPage.value) || 6
  const start = (packagesCurrentPage.value - 1) * perPage
  return filteredPackages.value.slice(start, start + perPage)
})

const changePackagesPage = (page) => {
  if (page < 1) page = 1
  if (page > packagesTotalPages.value) page = packagesTotalPages.value
  packagesCurrentPage.value = page
  scrollToSection('paquetes-combos')
}

watch([searchQuery, onlyDiscountsFilter, packagesItemsPerPage, packageCategoryFilter], () => {
  packagesCurrentPage.value = 1
})

// ----------------- SECCIÓN 3: CATÁLOGO FÍSICO -----------------
const filteredPhysicalProducts = computed(() => {
  if (!isPhysicalNavVisible.value) return []
  const list = adminStore.physicalProducts || []
  const sharedProdSet = sharedSelectionProdIds.value.length > 0 ? new Set(sharedSelectionProdIds.value) : null
  const result = list.filter(p => {
    if (!p) return false
    if (sharedProdSet && !sharedProdSet.has(String(p.id).trim())) return false
    // Excluir contenido o páginas marcadas como visibles solo en admin
    if (p.adminOnly || p.categoryId === 'paginas' || (p.categoryIds && p.categoryIds.includes('paginas'))) {
      return false
    }

    const allowedCats = resellerShopConfig.value?.enabledPhysicalCategories || []
    if (allowedCats.length > 0) {
      const pCatName = p.category || p.categoryName || p.categoryId || ''
      const inCats = allowedCats.some(c => 
        pCatName.toLowerCase().includes(c.toLowerCase()) || 
        (Array.isArray(p.categoryIds) && p.categoryIds.some(cid => cid.toLowerCase().includes(c.toLowerCase())))
      )
      if (!inCats) return false
    }

    // Filtro Categoría
    if (physicalCategoryFilter.value !== 'All') {
      const matchArray = Array.isArray(p.categoryIds) && p.categoryIds.includes(physicalCategoryFilter.value)
      const matchDirect = p.categoryId === physicalCategoryFilter.value
      if (!matchArray && !matchDirect) return false
    }

    // Filtro Descuento
    if (onlyDiscountsFilter.value && !(p.hasDiscount && p.discountPercentage > 0)) {
      return false
    }

    // Filtro Envío Gratis (+$40k)
    if (freeShippingFilter.value && (Number(p.priceNumeric) || 0) < 40000) {
      return false
    }

    // Filtro Solo en Stock
    if (inStockOnlyFilter.value && (Number(p.stock) || 0) <= 0) {
      return false
    }

    // Filtro Rango de Precios
    const price = Number(p.priceNumeric) || 0
    if (physicalPriceRange.value === 'under_15k' && price > 15000) return false
    if (physicalPriceRange.value === '15k_to_30k' && (price < 15000 || price > 30000)) return false
    if (physicalPriceRange.value === '30k_to_60k' && (price < 30000 || price > 60000)) return false
    if (physicalPriceRange.value === 'over_60k' && price < 60000) return false

    // Filtro Manual Min/Max
    if (minPriceFilter.value !== '' && minPriceFilter.value !== null) {
      const min = Number(minPriceFilter.value)
      if (!isNaN(min) && price < min) return false
    }
    if (maxPriceFilter.value !== '' && maxPriceFilter.value !== null) {
      const max = Number(maxPriceFilter.value)
      if (!isNaN(max) && price > max) return false
    }

    // Filtro de Búsqueda de Texto
    const q = (physicalSearchQuery.value || '').toLowerCase().trim()
    if (q) {
      const name = String(p.name || '').toLowerCase()
      const desc = String(p.description || '').toLowerCase()
      const id = String(p.id || '')
      const sku = String(p.sku || '').toLowerCase()
      if (!name.includes(q) && !desc.includes(q) && !id.includes(q) && !sku.includes(q)) {
        return false
      }
    }

    return true
  })

  // Ordenamiento
  if (physicalSortBy.value === 'price_asc') {
    result.sort((a, b) => (Number(a.priceNumeric) || 0) - (Number(b.priceNumeric) || 0))
  } else if (physicalSortBy.value === 'price_desc') {
    result.sort((a, b) => (Number(b.priceNumeric) || 0) - (Number(a.priceNumeric) || 0))
  } else if (physicalSortBy.value === 'discount_desc') {
    result.sort((a, b) => (Number(b.discountPercentage) || 0) - (Number(a.discountPercentage) || 0))
  } else if (physicalSortBy.value === 'stock_desc') {
    result.sort((a, b) => (Number(b.stock) || 0) - (Number(a.stock) || 0))
  } else if (physicalSortBy.value === 'name_asc') {
    result.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
  }

  return result
})

const physicalTotalPages = computed(() => {
  if (physicalItemsPerPage.value === 'all') return 1
  const perPage = Number(physicalItemsPerPage.value) || 16
  return Math.max(1, Math.ceil(filteredPhysicalProducts.value.length / perPage))
})

const paginatedPhysicalProducts = computed(() => {
  if (physicalItemsPerPage.value === 'all') {
    return filteredPhysicalProducts.value
  }
  const perPage = Number(physicalItemsPerPage.value) || 16
  const start = (physicalCurrentPage.value - 1) * perPage
  return filteredPhysicalProducts.value.slice(start, start + perPage)
})

const changePhysicalPage = (page) => {
  if (page < 1) page = 1
  if (page > physicalTotalPages.value) page = physicalTotalPages.value
  physicalCurrentPage.value = page
  scrollToSection('catalogo-fisico-grid')
}

const visiblePhysicalPages = computed(() => {
  const total = physicalTotalPages.value
  const current = physicalCurrentPage.value
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1)
  }
  const pages = []
  if (current <= 4) {
    for (let i = 1; i <= 5; i++) pages.push(i)
    pages.push('...')
    pages.push(total)
  } else if (current >= total - 3) {
    pages.push(1)
    pages.push('...')
    for (let i = total - 4; i <= total; i++) pages.push(i)
  } else {
    pages.push(1)
    pages.push('...')
    pages.push(current - 1)
    pages.push(current)
    pages.push(current + 1)
    pages.push('...')
    pages.push(total)
  }
  return pages
})

const resetPhysicalFilters = () => {
  physicalSearchQuery.value = ''
  physicalCategoryFilter.value = 'All'
  onlyDiscountsFilter.value = false
  freeShippingFilter.value = false
  inStockOnlyFilter.value = false
  physicalPriceRange.value = 'all'
  minPriceFilter.value = ''
  maxPriceFilter.value = ''
  physicalSortBy.value = 'default'
  physicalCurrentPage.value = 1
  toast.add('Filtros del catálogo físico restablecidos', 'info')
}

watch(
  [physicalSearchQuery, physicalCategoryFilter, onlyDiscountsFilter, freeShippingFilter, inStockOnlyFilter, physicalPriceRange, minPriceFilter, maxPriceFilter, physicalSortBy, physicalItemsPerPage],
  () => {
    physicalCurrentPage.value = 1
  }
)

// ==========================================
// OPCIONES SELECCIONABLES DE COMBOS & ARMADOR A MEDIDA EN CATÁLOGO
// ==========================================
const selectedComboOptionId = ref({})
const showCustomComboBuilder = ref(false)
const customComboDuration = ref('30')
const customComboSelections = ref([
  { platform: 'Max', planKey: '1_perfil' },
  { platform: 'Disney+', planKey: '1_perfil' }
])

const getComboActiveOptions = (pkg) => {
  if (!pkg || !Array.isArray(pkg.options)) return []
  return pkg.options.filter(o => o && o.active !== false)
}

const getSelectedComboOption = (pkg) => {
  const opts = getComboActiveOptions(pkg)
  if (opts.length === 0) return null
  const chosenId = selectedComboOptionId.value[pkg.id]
  return opts.find(o => o.id === chosenId) || opts[0]
}

const selectComboOption = (pkgId, optionId) => {
  selectedComboOptionId.value = {
    ...selectedComboOptionId.value,
    [pkgId]: optionId
  }
}

const getComboPromoPrice = (pkg) => {
  const opt = getSelectedComboOption(pkg)
  return Number((opt ? opt.promoPrice : pkg?.promoPrice) || 0)
}

const getComboOrigPrice = (pkg) => {
  const opt = getSelectedComboOption(pkg)
  return Number((opt ? opt.originalPrice : pkg?.originalPrice) || 0)
}

const getComboDiscountPct = (pkg) => {
  const opt = getSelectedComboOption(pkg)
  const promo = getComboPromoPrice(pkg)
  const orig = getComboOrigPrice(pkg)
  if (orig > promo && orig > 0) return Math.round(((orig - promo) / orig) * 100)
  return Number(opt?.discountPercent ?? pkg?.discountPercent ?? 0)
}

const getComboDevicesDisplay = (pkg) => {
  const opt = getSelectedComboOption(pkg)
  if (opt) return opt.devicesLabel || formatComboDevicesLabel(opt.devices || 1)
  return formatDevicesBadge(pkg)
}

const getComboDurationDisplay = (pkg) => {
  const opt = getSelectedComboOption(pkg)
  return String(opt?.durationDays || pkg?.durationDays || '30')
}

const availableComboBuilderPlatforms = computed(() => {
  const catalog = adminStore.pricingCatalog || {}
  return Object.keys(catalog).filter(k => catalog[k] && catalog[k].plans && Object.keys(catalog[k].plans).length > 0)
})

const getCustomComboSelection = (platKey) => {
  return customComboSelections.value.find(s => s.platform === platKey) || null
}

const togglePlatformInCustomCombo = (platKey) => {
  const idx = customComboSelections.value.findIndex(s => s.platform === platKey)
  if (idx !== -1) {
    if (customComboSelections.value.length <= 2) {
      toast.add('Un combo requiere al menos 2 servicios combinados', 'warning')
      return
    }
    customComboSelections.value.splice(idx, 1)
    return
  }
  if (customComboSelections.value.length >= 6) {
    toast.add('Máximo 6 servicios por combo a medida (podés sumar más en el carrito)', 'info')
    return
  }
  const plans = adminStore.pricingCatalog?.[platKey]?.plans || {}
  const firstPlanKey = Object.keys(plans)[0] || '1_perfil'
  customComboSelections.value.push({ platform: platKey, planKey: firstPlanKey })
}

const setCustomComboPlan = (platKey, planKey) => {
  const found = customComboSelections.value.find(s => s.platform === platKey)
  if (found) found.planKey = planKey
}

const customComboQuote = computed(() => {
  return calculateCustomComboQuote(
    customComboSelections.value,
    Number(customComboDuration.value || 30),
    adminStore.pricingCatalog || {}
  )
})

const addCustomComboToCart = () => {
  if (customComboSelections.value.length < 2) {
    toast.add('Elegí al menos 2 plataformas para armar tu combo', 'warning')
    return
  }
  const quote = customComboQuote.value
  cartStore.addPackageItem(quote, {
    id: `custom-${customComboDuration.value}d`,
    label: `${quote.services.length} Servicios · ${quote.durationDays} Días`,
    devices: quote.devices,
    devicesLabel: quote.devicesLabel,
    durationDays: quote.durationDays,
    promoPrice: quote.promoPrice,
    originalPrice: quote.originalPrice,
    providerCost: quote.providerCost,
    resellerProfit: quote.resellerProfit,
    services: quote.services
  })
  toast.add(`¡Tu "${quote.title}" fue agregado con ${quote.discountPercent}% OFF!`, 'success')
  showCartDrawer.value = true
}

const shareCustomComboWhatsApp = () => {
  if (customComboSelections.value.length < 2) {
    toast.add('Elegí al menos 2 plataformas para consultar', 'warning')
    return
  }
  const quote = customComboQuote.value
  const listTxt = quote.services.map(s => `• ${s.platform} (${s.planLabel})`).join('\n')
  const msg = `🧩 *COMBO A MEDIDA STREAMEPRO*\n${listTxt}\n⏱️ Duración: ${quote.durationDays} días\n🔥 Ahorro aplicado: ${quote.discountPercent}% OFF\n💰 Precio Final: *$${Number(quote.promoPrice || 0).toLocaleString('es-AR')} ARS*\n\n¡Quiero activarlo!`
  const cleanPhone = effectiveDistributorPhone.value.replace(/[^0-9]/g, '') || '5492915658321'
  window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank')
}

const resolveMarketingCtaPath = () => {
  const c = adminStore.marketingCampaign || {}
  if (c.bannerCtaLink) return c.bannerCtaLink
  if (c.bannerCtaTarget === 'combos' || c.bannerCtaTarget === 'packages') return '/combos'
  if (c.bannerCtaTarget === 'gaming') return '/juegos'
  if (c.bannerCtaTarget === 'streaming') return '/suscripciones'
  if (c.bannerCtaTarget === 'apply_highlight' && c.highlightedCode) return `/?promo=${encodeURIComponent(c.highlightedCode)}`
  return '/sorteos'
}

const addPackageToCart = (pkg) => {
  const opt = getSelectedComboOption(pkg)
  cartStore.addPackageItem(pkg, opt)
  toast.add(opt ? `¡Combo "${pkg.title}" (${opt.label}) agregado al pedido!` : `¡Combo "${pkg.title}" agregado al pedido!`, 'success')
  showCartDrawer.value = true
}

const getPackageShareUrl = (pkg) => {
  const origin = getBaseOrigin()
  const refCode = isDirectSale.value ? '' : clientForm.value.selectedResellerId
  return refCode
    ? `${origin}/combo/${encodeURIComponent(pkg.id)}/${encodeURIComponent(refCode)}`
    : `${origin}/combo/${encodeURIComponent(pkg.id)}`
}

const sharePackageLink = (pkg) => {
  const link = getPackageShareUrl(pkg)
  navigator.clipboard.writeText(link).then(() => {
    toast.add(`¡Enlace copiado! Comparte este combo con tus contactos`, 'success')
  }).catch(() => {
    toast.add('Error al copiar enlace', 'error')
  })
}

const sharePackageWhatsApp = (pkg) => {
  const opt = getSelectedComboOption(pkg)
  const promo = getComboPromoPrice(pkg)
  const orig = getComboOrigPrice(pkg)
  const link = getPackageShareUrl(pkg)
  const savings = orig > promo ? ` (Ahorras $${(orig - promo).toLocaleString('es-AR')} ARS)` : ''
  const platforms = (opt?.services || pkg.services || []).map(s => s.platform).join(' + ')
  const optText = opt ? `\n🎛️ Opción: *${opt.label}*` : ''
  const msg = `🎁 *SUPER COMBO STREAMEPRO: ${pkg.title}*${optText}\n🎬 Incluye: ${platforms}\n💰 Precio Promo: *$${promo.toLocaleString('es-AR')} ARS*${savings}\n\n👉 Aprovecha esta oferta garantizada aquí:\n${link}`
  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank')
}

const openCheckoutForm = () => {
  if (cartStore.items.length === 0) {
    toast.add('El carrito está vacío', 'error')
    return
  }
  cartStore.refreshItemPrices(adminStore)
  showCartDrawer.value = false
  showCheckoutModal.value = true
}

const copyBankDetails = () => {
  if (!lastPlacedOrder.value) return
  const info = lastPlacedOrder.value.isDirect 
    ? lastPlacedOrder.value.providerBankInfo 
    : lastPlacedOrder.value.reseller
  
  const text = `DATOS PARA TRANSFERENCIA BANCARIA - STREAMEPRO\n` +
    `• Titular: ${info?.holderName || info?.name || 'Cristian Hejt'}\n` +
    `• Banco/Entidad: ${info?.bankName || 'Mercado Pago'}\n` +
    `• CUIT/CUIL: ${info?.cuit || '20-00000000-0'}\n` +
    `• CBU/Alias: ${info?.cbuAlias || 'STREAMEPRO'}\n` +
    `• Monto Total: $${lastPlacedOrder.value.total.toFixed(2)} ARS\n` +
    `• N° de Pedido: ${lastPlacedOrder.value.clientNumber}`

  navigator.clipboard.writeText(text).then(() => {
    toast.add('¡Datos bancarios copiados al portapapeles!', 'success')
  }).catch(() => {
    toast.add('No se pudo copiar automáticamente', 'error')
  })
}

const sendOrderToWhatsApp = () => {
  if (!lastPlacedOrder.value) return
  const ord = lastPlacedOrder.value
  const targetPhone = ord.isDirect
    ? (ord.providerBankInfo?.whatsapp || adminStore.adminAuth?.whatsapp || '+54 9 291 565-8321')
    : (ord.reseller?.shopConfig?.whatsapp || ord.reseller?.contactNumber || ord.reseller?.whatsapp || ord.reseller?.phone || ord.providerBankInfo?.whatsapp || '+54 9 291 565-8321')

  let cleanPhone = targetPhone.replace(/[^0-9]/g, '')
  if (cleanPhone.startsWith('0')) {
    cleanPhone = cleanPhone.substring(1)
  }
  if (cleanPhone.length === 10) {
    cleanPhone = `549${cleanPhone}`
  } else if (cleanPhone.length === 11 && cleanPhone.startsWith('15')) {
    cleanPhone = `54911${cleanPhone.substring(2)}`
  } else if (cleanPhone.length === 12 && cleanPhone.startsWith('54') && !cleanPhone.startsWith('549')) {
    cleanPhone = `549${cleanPhone.substring(2)}`
  }

  const itemsList = ord.items.map(i => {
    const isGame = i.itemType === 'gaming' || Boolean(i.gameId) || Boolean(i.licenseType)
    const gameTitle = i.title || i.baseName
    let name = i.name || (isGame && gameTitle ? `${gameTitle} (${i.platform || 'PS4/PS5'})` : i.platform) || 'Item'
    const qty = i.quantity || i.units || 1
    const price = i.clientPrice || (i.priceNumeric || (parseInt(String(i.price || '0').replace(/[$. ]/g, '')) || 0))
    let str = `• ${name} (x${qty}): ${(price * qty).toLocaleString()} ARS`
    if (i.licenseLabel || i.licenseType) {
      str += ` [${i.licenseLabel || (i.licenseType === 'primary' ? 'Cuenta Primaria' : 'Cuenta Secundaria')}]`
    }
    if (i.activationEmail) {
      str += `\n  ✉️ Correo activación: ${i.activationEmail}`
    }
    return str
  }).join('\n')

  let message = `¡Hola! Acabo de registrar mi pedido en la web de *StreamePro* 🚀\n\n` +
    `📋 *N° de Pedido:* ${ord.clientNumber}\n` +
    `👤 *Cliente:* ${ord.customerName}\n` +
    `📱 *WhatsApp:* ${ord.customerPhone}\n` +
    (ord.pin ? `🔐 *PIN de Bóveda:* ${ord.pin}\n\n` : `\n`) +
    `🛒 *Detalle de la compra:*\n${itemsList}\n\n` +
    (ord.walletUsedAmount ? `💳 *Saldo de Billetera Aplicado:* -$${Number(ord.walletUsedAmount).toLocaleString('es-AR')} ARS\n` : '') +
    (ord.isFullyPaidWithWallet ? `✅ *Estado:* ¡Abonado 100% con Billetera StreamePro!\n` : '') +
    `💰 *Total:* $${ord.total.toFixed(2)} ARS\n` +
    `\n🔐 *Mi Bóveda de Accesos:* https://streamepro.me/boveda\n` +
    `(Consulto mis accesos con mi número de celular y mi PIN)`

  if (ord.digitalItems.length > 0 && !ord.isFullyPaidWithWallet && ord.total > 0) {
    message += `\n📎 Adjunto mi comprobante de transferencia bancaria para agilizar la entrega de mis cuentas (Tiempo estimado: 10 min a 1 hora).`
  } else if (ord.digitalItems.length > 0 && ord.isFullyPaidWithWallet) {
    message += `\n⚡ Pedido cubierto 100% con saldo de mi Tarjeta de Regalo / Billetera StreamePro. ¡Aguardo la activación de mis accesos!`
  }
  if (ord.physicalItems.length > 0) {
    message += `\n📦 Dirección de envío informada: ${ord.shippingAddress || 'A coordinar'}\nConsulto disponibilidad y costo final de envío.`
  }

  const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`
  const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  if (isMobile) {
    window.location.href = waUrl
  } else {
    try {
      const win = window.open(waUrl, '_blank')
      if (!win || win.closed || typeof win.closed === 'undefined') {
        window.location.href = waUrl
      }
    } catch (e) {
      window.location.href = waUrl
    }
  }
}

const goToCustomerPortal = () => {
  showOrderSuccessModal.value = false
  router.push('/portal')
}

const submitOrder = async () => {
  if (!clientForm.value.fullName.trim() || !clientForm.value.whatsapp.trim()) {
    toast.add('Por favor completa Nombre y WhatsApp para el envío', 'error')
    return
  }

  const cleanPin = (clientForm.value.pin || '').trim()
  if (!cleanPin || cleanPin.length !== 4) {
    toast.add('Por favor ingresa un PIN de 4 dígitos para tu Bóveda (Ej: 1234)', 'error')
    return
  }

  // Re-validar cupón o código de Usuario Descuento con el WhatsApp final del comprador (evita auto-referidos y límites)
  let verifiedCoupon = cartStore.appliedCoupon ? { ...cartStore.appliedCoupon } : null
  if (verifiedCoupon?.code) {
    const promoCheck = adminStore.validatePromoCode(verifiedCoupon.code, cartStore.items, {
      customerPhone: clientForm.value.whatsapp,
      volumeDiscount: cartStore.volumeDiscountAmount
    })
    if (!promoCheck.success) {
      cartStore.removeCoupon()
      toast.add(promoCheck.error || 'El código de descuento fue removido porque no aplica para este WhatsApp.', 'error')
      return
    }
    verifiedCoupon = promoCheck.coupon
  }

  const digitalItems = cartStore.items.filter(i => i.itemType !== 'physical')
  const physicalItems = cartStore.items.filter(i => i.itemType === 'physical')
  const isDirect = isDirectSale.value
  const totalPromoDiscount = cartStore.couponDiscountAmount || 0
  const cartSubtotalSnapshot = cartStore.subtotal || 0
  const totalOrderNet = Math.round(cartStore.total)

  // Saldo de billetera cliente aplicado
  const walletAmountApplied = useWalletBalance.value ? appliedWalletAmount.value : 0
  const finalOrderTotal = Math.max(0, cartStore.total - walletAmountApplied)

  // Snapshot del pedido antes de vaciar el carrito
  const prevNum = clientForm.value.clientNumber
  const currentRef = clientForm.value.selectedResellerId
  const hasUploadedReceipt = Boolean(receiptFile.value)
  const receiptMeta = receiptFile.value || {}

  const effectivePaymentMethod = (finalOrderTotal === 0 && walletAmountApplied > 0)
    ? 'Billetera StreamePro (100% Cubierto)'
    : clientForm.value.paymentMethod

  const orderSnapshot = {
    clientNumber: prevNum,
    customerName: clientForm.value.fullName,
    customerPhone: clientForm.value.whatsapp,
    shippingAddress: clientForm.value.shippingAddress || 'A coordinar por WhatsApp',
    isDirect: isDirect,
    reseller: currentReseller.value ? { ...currentReseller.value } : null,
    providerBankInfo: { ...adminStore.providerBankInfo },
    items: [...cartStore.items],
    digitalItems: [...digitalItems],
    physicalItems: [...physicalItems],
    subtotal: cartSubtotalSnapshot,
    discountPercentage: cartStore.discountPercentage,
    promoCode: verifiedCoupon?.code || null,
    promoDiscountAmount: totalPromoDiscount,
    walletUsedAmount: walletAmountApplied,
    isFullyPaidWithWallet: (finalOrderTotal === 0 && walletAmountApplied > 0),
    total: finalOrderTotal,
    paymentMethod: effectivePaymentMethod,
    hasReceipt: hasUploadedReceipt,
    receiptFileName: receiptMeta.fileName || null,
    receiptFileType: receiptMeta.fileType || null,
    receiptFileSize: receiptMeta.fileSize || 0,
    date: new Date().toLocaleString()
  }

  // Si seleccionó Mercado Pago y queda saldo > 0, validar y crear preferencia ANTES de registrar órdenes o debitar billetera
  let precreatedMpData = null
  if (clientForm.value.paymentMethod === 'mercadopago' && finalOrderTotal > 0) {
    isProcessingMpPayment.value = true
    try {
      const mpDiscountRatio = cartSubtotalSnapshot > 0 ? Math.max(0.05, finalOrderTotal / cartSubtotalSnapshot) : 1
      const activeSlug = route.params.shopSlug ? String(route.params.shopSlug) : ''
      const res = await fetch('/api/create-preference', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: cartStore.items.map((item, idx) => ({
            id: String(item.id || item.productKey || `ITEM-${idx + 1}`),
            itemType: item.itemType || '',
            title: String(item.title || item.baseName || item.name || item.planLabel || 'Servicio Digital StreamePro'),
            description: String(item.platform ? `${item.platform} - ${item.planLabel || item.licenseLabel || 'Licencia'}` : 'Servicio Digital StreamePro'),
            quantity: item.quantity || 1,
            price: Math.max(1, Math.round(Number(item.price || item.clientPrice || 0) * mpDiscountRatio)),
            image: item.image || ''
          })),
          orderId: prevNum,
          walletAmountApplied,
          returnShopSlug: activeSlug,
          payerName: clientForm.value.fullName,
          payerEmail: clientForm.value.email || '',
          payerPhone: clientForm.value.whatsapp,
          origin: window.location.origin,
          customAccessToken: ((!isDirectSale.value && (resellerShopConfig.value?.mercadoPagoAccessToken || currentReseller.value?.mercadoPagoAccessToken))
            ? (resellerShopConfig.value?.mercadoPagoAccessToken || currentReseller.value?.mercadoPagoAccessToken)
            : (adminStore.mercadoPagoConfig?.accessToken || '')).trim()
        })
      })

      const mpData = await res.json()
      if (!res.ok || !mpData.success || !mpData.initPoint) {
        throw new Error(mpData.error || 'No se pudo generar el link de pago seguro de Mercado Pago.')
      }
      precreatedMpData = mpData
    } catch (mpErr) {
      console.error('Error al iniciar Mercado Pago:', mpErr)
      isProcessingMpPayment.value = false
      toast.add(mpErr.message || 'Error al conectar con Mercado Pago. Puedes pagar por Transferencia Bancaria.', 'error')
      return
    }
  }

  // Si se aplicó saldo de billetera, debitarlo de la cuenta del cliente una vez confirmado el flujo
  if (walletAmountApplied > 0) {
    adminStore.chargeCustomerWallet({
      phoneOrId: clientForm.value.whatsapp,
      amount: walletAmountApplied,
      reason: 'Pago de compra en Checkout',
      orderId: prevNum
    })
  }

  // Emitir Gift Cards pendientes recién al confirmar el pedido
  for (const gcItem of cartStore.items.filter(it => it.itemType === 'giftcard' && it.pendingGiftCardDraft)) {
    adminStore.createGiftCard(gcItem.pendingGiftCardDraft)
  }

  // Guardar comprobante en la Mini Nube (IndexedDB) para consulta directa del Proveedor y Revendedor
  if (hasUploadedReceipt) {
    try {
      await saveReceipt(prevNum, {
        fileName: receiptMeta.fileName,
        fileType: receiptMeta.fileType,
        fileSize: receiptMeta.fileSize,
        dataUrl: receiptMeta.dataUrl,
        customerName: clientForm.value.fullName,
        customerPhone: clientForm.value.whatsapp,
        amount: finalOrderTotal
      })
    } catch (e) {
      console.warn('Error al guardar comprobante en mini nube:', e)
    }
  }

  // 1. Guardar o actualizar perfil local del cliente (preservando email)
  try {
    localStorage.setItem('streampro_user_profile', JSON.stringify({
      clientNumber: clientForm.value.clientNumber,
      name: clientForm.value.fullName,
      phone: clientForm.value.whatsapp,
      email: clientForm.value.email || '',
      pin: clientForm.value.pin,
      address: clientForm.value.shippingAddress || ''
    }))
  } catch {}

  const netMultiplier = cartSubtotalSnapshot > 0 ? Math.max(0, finalOrderTotal / cartSubtotalSnapshot) : 1
  let countedPromoUse = false
  const createdDigitalOrderIds = []

  // 2. Registrar órdenes digitales de streaming / gaming evitando colisión de IDs en compras múltiples
  for (let idx = 0; idx < digitalItems.length; idx++) {
    const item = digitalItems[idx]
    const streamingOrderId = `ORD-${Date.now().toString().slice(-5)}-${idx + 1}`
    createdDigitalOrderIds.push(streamingOrderId)
    const qty = Math.max(1, Number(item.quantity) || 1)
    const rawLineAmount = Number(item.clientPrice || 0) * qty
    const effectiveLinePrice = Math.round(rawLineAmount * netMultiplier)
    const linePromoDiscount = (verifiedCoupon?.code && cartSubtotalSnapshot > 0)
      ? Math.round(totalPromoDiscount * (rawLineAmount / cartSubtotalSnapshot))
      : 0
    const isPackage = item.itemType === 'package' || Boolean(item.packageDetails) || Boolean(item.services)
    const isGaming = !isPackage && (item.itemType === 'gaming' || Boolean(item.gameId) || Boolean(item.licenseType))
    const normalizedItemForPromo = { ...item, itemType: isGaming ? 'gaming' : (isPackage ? 'packages' : (item.itemType || 'streaming')) }
    const lineReward = verifiedCoupon?.isDiscountUserCode
      ? computeReferrerRewardBreakdown(verifiedCoupon, [normalizedItemForPromo], netMultiplier).totalReward
      : 0
    
    if (hasUploadedReceipt) {
      await saveReceipt(streamingOrderId, {
        fileName: receiptMeta.fileName,
        fileType: receiptMeta.fileType,
        fileSize: receiptMeta.fileSize,
        dataUrl: receiptMeta.dataUrl,
        customerName: clientForm.value.fullName,
        customerPhone: clientForm.value.whatsapp,
        amount: effectiveLinePrice
      }, [clientForm.value.clientNumber, prevNum]).catch(err => {
        console.warn('[HomeView] Error guardando comprobante digital en nube:', err)
      })
    }

    const gameName = isGaming ? (item.title || item.baseName || item.name || null) : null
    const gamePlatform = isGaming ? (item.platform || 'PS4 / PS5') : null
    const platformDisplay = isGaming && gameName 
      ? (gameName.includes(gamePlatform) ? gameName : `${gameName} (${gamePlatform})`)
      : (item.platform || item.title || item.name)

    await adminStore.createStreamingOrder({
      id: streamingOrderId,
      customerNumber: clientForm.value.clientNumber,
      customerName: clientForm.value.fullName,
      customerPhone: clientForm.value.whatsapp,
      pin: clientForm.value.pin,
      platform: platformDisplay,
      activationEmail: item.activationEmail || null,
      devices: qty * (Number(item.units) || 1),
      quantity: qty,
      pinPreference: item.pinPreference || 'same',
      planKey: item.planKey,
      planLabel: isGaming 
        ? `${qty > 1 ? qty + 'x ' : ''}${item.licenseLabel || (item.licenseType === 'primary' ? '⭐️ Cuenta Primaria' : '⚡️ Cuenta Secundaria')}`
        : `${qty > 1 ? qty + 'x ' : ''}${item.planLabel}`,
      providerCost: Number(item.providerCost || 0) * qty,
      resellerProfit: isDirect ? 0 : (Number(item.resellerProfit || 0) * qty),
      clientPrice: effectiveLinePrice,
      resellerId: isDirect ? 'DIRECT' : clientForm.value.selectedResellerId,
      resellerName: isDirect ? 'StreamePro Oficial (Venta Directa)' : (currentReseller.value?.name || 'Distribuidor Asignado'),
      voucher: clientForm.value.transferVoucher || (hasUploadedReceipt ? `Comprobante en Nube (${receiptMeta.fileName})` : 'Sin comprobante adjunto'),
      hasReceipt: hasUploadedReceipt,
      receiptFileName: receiptMeta.fileName || null,
      receiptFileType: receiptMeta.fileType || null,
      receiptFileSize: receiptMeta.fileSize || 0,
      paymentMethod: effectivePaymentMethod,
      promoCode: verifiedCoupon?.code || null,
      promoDiscountAmount: linePromoDiscount,
      discountUserId: verifiedCoupon?.discountUserId || null,
      referrerRewardAmount: lineReward,
      referrerRewardStatus: lineReward > 0 ? 'Pendiente' : null,
      orderType: isGaming ? 'gaming' : (isPackage ? 'package' : 'streaming'),
      isPackage: isPackage,
      packageId: isPackage ? (item.id || item.packageId || null) : null,
      packageName: isPackage ? (item.title || item.name || platformDisplay) : null,
      services: isPackage ? (item.packageDetails?.services || item.services || []) : null,
      gameId: isGaming ? (item.gameId || item.id || null) : null,
      gameTitle: isGaming ? gameName : null,
      gamePlatform: isGaming ? gamePlatform : null,
      licenseType: isGaming ? (item.licenseType || null) : null,
      licenseLabel: isGaming ? (item.licenseLabel || (item.licenseType === 'primary' ? '⭐️ Cuenta Primaria' : '⚡️ Cuenta Secundaria')) : null,
      fulfillmentProvider: isGaming ? (item.providerKey || null) : null,
      fulfillmentProviderName: isGaming ? (item.fulfillmentProviderName || item.providerName || null) : null,
      providerUrl: isGaming ? (item.providerUrl || null) : null,
      category: isGaming ? 'Videojuegos Digitales' : 'Streaming',
      profileSelections: (item.profiles || []).map(p => ({
        name: p.name
      }))
    })

    if (verifiedCoupon?.code) {
      adminStore.recordOrderPromoAttribution({
        orderId: streamingOrderId,
        promoCode: verifiedCoupon.code,
        discountAmount: linePromoDiscount,
        discountUserId: verifiedCoupon.discountUserId || null,
        orderTotal: effectiveLinePrice,
        rewardAmount: lineReward,
        customerName: clientForm.value.fullName,
        countUse: !countedPromoUse
      })
      countedPromoUse = true
    }
  }

  // 3. Registrar orden de productos físicos esperando confirmación
  if (physicalItems.length > 0) {
    const source = clientForm.value.isSharedUrl ? 'shared_url' : 'store'
    const physSubtotal = physicalItems.reduce((sum, i) => sum + ((i.clientPrice || i.priceNumeric || 0) * Math.max(1, Number(i.quantity) || 1)), 0)
    const physEffectiveTotal = Math.round(physSubtotal * netMultiplier)
    const physPromoDiscount = (verifiedCoupon?.code && cartSubtotalSnapshot > 0)
      ? Math.round(totalPromoDiscount * (physSubtotal / cartSubtotalSnapshot))
      : 0
    const physReward = verifiedCoupon?.isDiscountUserCode
      ? computeReferrerRewardBreakdown(verifiedCoupon, physicalItems.map(i => ({ ...i, itemType: 'physical' })), netMultiplier).totalReward
      : 0

    const physRes = await adminStore.createPhysicalOrder({
      customerNumber: clientForm.value.clientNumber,
      customerName: clientForm.value.fullName,
      customerPhone: clientForm.value.whatsapp,
      pin: clientForm.value.pin,
      shippingAddress: clientForm.value.shippingAddress || 'A coordinar por WhatsApp',
      resellerId: isDirect ? 'DIRECT' : clientForm.value.selectedResellerId,
      source,
      items: physicalItems,
      paymentMethod: effectivePaymentMethod,
      voucher: clientForm.value.transferVoucher || (hasUploadedReceipt ? `Comprobante en Nube (${receiptMeta.fileName})` : 'Sin comprobante adjunto'),
      hasReceipt: hasUploadedReceipt,
      receiptFileName: receiptMeta.fileName || null,
      receiptFileType: receiptMeta.fileType || null,
      receiptFileSize: receiptMeta.fileSize || 0,
      promoCode: verifiedCoupon?.code || null,
      promoDiscountAmount: physPromoDiscount,
      discountUserId: verifiedCoupon?.discountUserId || null,
      referrerRewardAmount: physReward,
      overrideTotalAmount: physEffectiveTotal
    })

    if (hasUploadedReceipt && physRes?.order?.id) {
      await saveReceipt(physRes.order.id, {
        fileName: receiptMeta.fileName,
        fileType: receiptMeta.fileType,
        fileSize: receiptMeta.fileSize,
        dataUrl: receiptMeta.dataUrl,
        customerName: clientForm.value.fullName,
        customerPhone: clientForm.value.whatsapp,
        amount: physEffectiveTotal
      }, [clientForm.value.clientNumber, prevNum]).catch(err => {
        console.warn('[HomeView] Error guardando comprobante físico en nube:', err)
      })
    }

    if (verifiedCoupon?.code && physRes?.order?.id) {
      adminStore.recordOrderPromoAttribution({
        orderId: physRes.order.id,
        promoCode: verifiedCoupon.code,
        discountAmount: physPromoDiscount,
        discountUserId: verifiedCoupon.discountUserId || null,
        orderTotal: physEffectiveTotal,
        rewardAmount: physReward,
        customerName: clientForm.value.fullName,
        countUse: !countedPromoUse
      })
      countedPromoUse = true
    }
  }

  // Asignar tickets automáticos de Sorteos Activos por compra
  const awardedGiveawayTickets = adminStore.awardOrderGiveawayTickets({
    orderId: prevNum,
    name: clientForm.value.fullName,
    phone: clientForm.value.whatsapp,
    amount: totalOrderNet,
    clientNumber: prevNum
  })
  orderSnapshot.awardedGiveawayTickets = awardedGiveawayTickets

  // Asegurar persistencia del comprobante bajo el número de pedido general (prevNum) y todos los IDs digitales
  if (hasUploadedReceipt) {
    await saveReceipt(prevNum, {
      fileName: receiptMeta.fileName,
      fileType: receiptMeta.fileType,
      fileSize: receiptMeta.fileSize,
      dataUrl: receiptMeta.dataUrl,
      customerName: clientForm.value.fullName,
      customerPhone: clientForm.value.whatsapp,
      amount: finalOrderTotal
    }, createdDigitalOrderIds).catch(err => {
      console.warn('[HomeView] Error guardando comprobante bajo prevNum:', err)
    })
  }

  // 4. Si el pedido quedó 100% cubierto con saldo de billetera:
  if (finalOrderTotal === 0 && walletAmountApplied > 0) {
    cartStore.clearCart()
    clearActivePromo()
    useWalletBalance.value = false
    showCheckoutModal.value = false
    showOrderSuccessModal.value = true
    lastPlacedOrder.value = orderSnapshot
    toast.add('🎉 ¡Pedido 100% cubierto con tu saldo de Billetera! Procesamiento automático inmediato.', 'success')
    return
  }

  // 5. Si ya se generó la preferencia en Mercado Pago: notificar y redirigir
  if (precreatedMpData?.initPoint) {
    try {
      await sendNotifyGateway({
        order: {
          ...orderSnapshot,
          id: prevNum,
          clientNumber: prevNum,
          paymentMethod: 'Mercado Pago (Checkout Pro - En Proceso)',
          pin: clientForm.value.pin
        },
        orderId: prevNum,
        clientNumber: prevNum,
        digitalOrderIds: createdDigitalOrderIds,
        receipt: hasUploadedReceipt ? {
          fileName: receiptMeta.fileName,
          fileType: receiptMeta.fileType,
          fileSize: receiptMeta.fileSize,
          dataUrl: receiptMeta.dataUrl
        } : null
      })
    } catch (tgErr) {
      console.warn('Telegram notify error:', tgErr)
    }

    sendLocalNotification(`⚡ Pedido MP #${prevNum} Generado`, {
      body: `Checkout iniciado por $${Number(orderSnapshot.total || 0).toLocaleString('es-AR')} ARS.`,
      tag: `streampro-order-${prevNum}`,
      category: 'order',
      tone: 'order',
      url: '/admin?tab=orders'
    })

    cartStore.clearCart()
    clearActivePromo()
    showCheckoutModal.value = false
    toast.add('⚡ Redirigiendo a la pasarela oficial de Mercado Pago...', 'info')
    window.location.href = precreatedMpData.initPoint
    return
  }

  // 5. Disparar y esperar notificación a Telegram (Transferencia Bancaria manual)
  try {
    await sendNotifyGateway({
      order: {
        ...orderSnapshot,
        id: prevNum,
        clientNumber: prevNum,
        pin: clientForm.value.pin
      },
      orderId: prevNum,
      clientNumber: prevNum,
      digitalOrderIds: createdDigitalOrderIds,
      receipt: hasUploadedReceipt ? {
        fileName: receiptMeta.fileName,
        fileType: receiptMeta.fileType,
        fileSize: receiptMeta.fileSize,
        dataUrl: receiptMeta.dataUrl
      } : null
    })
  } catch (err) {
    console.warn('Telegram notify error:', err)
  }

  lastPlacedOrder.value = {
    ...orderSnapshot,
    pin: clientForm.value.pin
  }
  showCheckoutModal.value = false
  showOrderSuccessModal.value = true
  cartStore.clearCart()
  clearActivePromo()

  // Enviar notificación local/push del sistema si está habilitada
  sendLocalNotification(`🎉 Pedido #${prevNum} Registrado Directamente`, {
    body: `Tu pedido por ${orderSnapshot.total.toLocaleString()} ARS fue enviado a los paneles de atención. Tiempo de entrega: 60 a 90 min.`,
    icon: '/pwa-192x192.png',
    tag: `streampro-order-${prevNum}`,
    category: 'order',
    tone: 'order',
    url: '/admin?tab=orders'
  })

  let savedProfile = {}
  try {
    const rawSaved = localStorage.getItem('streampro_user_profile')
    savedProfile = rawSaved ? (JSON.parse(rawSaved) || {}) : {}
  } catch {
    savedProfile = {}
  }
  clientForm.value = {
    clientNumber: savedProfile.clientNumber || `CLI-${Math.floor(1000 + Math.random() * 9000)}`,
    fullName: savedProfile.name || '',
    whatsapp: savedProfile.phone || '',
    email: savedProfile.email || '',
    pin: savedProfile.pin || '',
    shippingAddress: '',
    selectedResellerId: currentRef, // Mantener estado de sesión actual
    paymentMethod: isMercadoPagoAvailable.value ? 'mercadopago' : 'transfer',
    transferVoucher: '',
    isSharedUrl: false
  }
  receiptFile.value = null

  if (physicalItems.length > 0 && digitalItems.length === 0) {
    toast.add(`¡Pedido registrado directamente en el panel (#${prevNum})! Un asesor coordinará tu envío.`, 'success')
  } else {
    toast.add(`¡Pedido y comprobante recibidos en el panel (#${prevNum})! Tiempo estimado de entrega: 60 a 90 min.`, 'success')
  }
}
</script>

<template>
  <!-- PANTALLA DE MANTENIMIENTO SI LA TIENDA ESTÁ OCULTA (SOLO VISITANTES REGULARES) -->
  <div v-if="!adminStore.isStoreVisible && !isAdminUser" class="min-h-[80vh] flex items-center justify-center py-12 px-4">
    <div class="max-w-2xl w-full bg-slate-900/95 border border-amber-500/30 rounded-3xl p-8 sm:p-12 shadow-2xl text-center space-y-6 relative overflow-hidden backdrop-blur-xl">
      <div class="absolute -top-24 -left-24 w-72 h-72 bg-amber-500/15 rounded-full blur-3xl pointer-events-none"></div>
      <div class="absolute -bottom-24 -right-24 w-72 h-72 bg-sky-500/15 rounded-full blur-3xl pointer-events-none"></div>

      <div class="relative z-10 space-y-5">
        <div class="w-20 h-20 mx-auto rounded-3xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-4xl shadow-inner animate-pulse">
          🛠️
        </div>

        <div class="space-y-2">
          <span class="inline-block px-3.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-black uppercase tracking-wider">
            Mantenimiento & Actualización de Catálogo
          </span>
          <h1 class="text-3xl sm:text-4xl font-black text-white tracking-tight">
            Tienda Temporalmente Cerrada
          </h1>
          <p class="text-slate-300 text-sm sm:text-base leading-relaxed max-w-lg mx-auto">
            Estamos actualizando nuestro catálogo oficial, sincronizando nuevo stock y configurando promociones exclusivas para brindarte la mejor experiencia.
          </p>
        </div>

        <div class="p-4 bg-slate-950/70 border border-slate-800 rounded-2xl text-xs text-slate-400 space-y-1.5 max-w-md mx-auto text-left sm:text-center">
          <div class="flex items-center sm:justify-center gap-2 text-emerald-400 font-bold">
            <span>✓</span>
            <span>Atención y entregas activas por WhatsApp</span>
          </div>
          <div>Si tienes un pedido pendiente o deseas consultar por servicios disponibles, comunícate directo con nuestro equipo oficial.</div>
        </div>

        <div class="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <a 
            :href="getWhatsAppContactUrl('¡Hola! Me comunico porque la web se encuentra en pausa temporal y quisiera consultar por suscripciones y productos.')"
            target="_blank"
            rel="noopener noreferrer"
            class="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition-all cursor-pointer"
          >
            <span>💬</span>
            <span>Consultar por WhatsApp</span>
          </a>

          <router-link
            to="/vault"
            class="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-slate-800/90 hover:bg-slate-700 text-sky-300 hover:text-white border border-sky-500/30 font-bold text-sm flex items-center justify-center gap-2 transition-all"
          >
            <span>🔐</span>
            <span>Mi Bóveda de Cliente</span>
          </router-link>

          <router-link
            to="/admin"
            class="w-full sm:w-auto px-4 py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
          >
            <span>⚙️</span>
            <span>Acceso Admin</span>
          </router-link>
        </div>
      </div>
    </div>
  </div>

  <!-- TIENDA PÚBLICA NORMAL (O VISTA PREVIA PARA ADMINISTRADOR) -->
  <div v-else class="space-y-8">
    <!-- BANNER DE ADVERTENCIA PARA ADMINISTRADOR SI LA TIENDA ESTÁ OCULTA -->
    <div v-if="!adminStore.isStoreVisible && isAdminUser" class="bg-gradient-to-r from-amber-950/90 via-red-950/90 to-amber-950/90 border-2 border-amber-500/70 p-4 sm:p-5 rounded-2xl shadow-2xl flex flex-col sm:flex-row items-center justify-between gap-4">
      <div class="flex items-center gap-3.5">
        <div class="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center text-xl shrink-0 border border-amber-500/40">
          ⚠️
        </div>
        <div>
          <h4 class="text-white font-black text-sm sm:text-base flex items-center gap-2">
            <span>MODO ADMINISTRADOR: Tienda Oculta al Público</span>
            <span class="text-[10px] bg-red-500 text-white font-mono px-2 py-0.5 rounded-full uppercase font-bold">Pausada</span>
          </h4>
          <p class="text-xs text-amber-200/80">Los visitantes normales ven la pantalla de mantenimiento. Tú estás navegando en modo edición/previa.</p>
        </div>
      </div>
      <div class="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
        <button 
          type="button"
          @click="adminStore.setStoreVisibility(true); toast.add('¡Tienda visible al público!', 'success')"
          class="w-full sm:w-auto bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs px-5 py-2.5 rounded-xl transition shadow flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <span>🟢</span>
          <span>Hacer Tienda Visible Ahora</span>
        </button>
      </div>
    </div>
    <!-- BARRA GLOBAL DE CAMPAÑA MARKETING / SORTEO ACTIVO -->
    <div
      v-if="adminStore.marketingCampaign?.bannerEnabled && adminStore.marketingCampaign?.bannerText"
      class="bg-gradient-to-r from-amber-500/20 via-rose-500/15 to-indigo-500/20 border border-amber-500/40 rounded-2xl px-4 py-2.5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs shadow-lg"
    >
      <div class="flex items-center gap-2 text-amber-100 font-bold text-center sm:text-left">
        <span class="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0"></span>
        <span>{{ adminStore.marketingCampaign.bannerText }}</span>
      </div>
      <RouterLink
        v-if="adminStore.marketingCampaign.bannerCtaLabel"
        :to="resolveMarketingCtaPath()"
        class="px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-[11px] shrink-0 transition shadow"
      >
        {{ adminStore.marketingCampaign.bannerCtaLabel }} →
      </RouterLink>
    </div>

    <!-- BANNER DE CÓDIGO DE DESCUENTO ACTIVO (?promo=...) -->
    <div
      v-if="activePromoBanner"
      class="bg-gradient-to-r from-emerald-500/15 via-slate-900 to-amber-500/15 border border-emerald-500/40 rounded-2xl p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs shadow-lg"
    >
      <div class="flex items-start sm:items-center gap-3">
        <div class="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center justify-center text-lg shrink-0">
          🏷️
        </div>
        <div class="space-y-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-black text-white text-sm">Código Promocional Activo:</span>
            <span class="font-mono font-black text-emerald-300 bg-emerald-500/20 border border-emerald-500/30 px-2.5 py-0.5 rounded-lg">
              {{ activePromoBanner.code }}
            </span>
            <span v-if="activePromoBanner.ownerName" class="text-[11px] text-amber-200 font-semibold">
              · Compartido por {{ activePromoBanner.ownerName }}
            </span>
          </div>
          <div v-if="activePromoBanner.isDiscountUserCode && activePromoBanner.discountByCategory" class="flex flex-wrap gap-1.5 text-[10px] font-bold">
            <span v-if="activePromoBanner.discountByCategory.streaming > 0" class="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
              🎬 Streaming {{ activePromoBanner.discountByCategory.streaming }}% OFF
            </span>
            <span v-if="activePromoBanner.discountByCategory.gaming > 0" class="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
              🎮 Juegos {{ activePromoBanner.discountByCategory.gaming }}% OFF
            </span>
            <span v-if="activePromoBanner.discountByCategory.packages > 0" class="px-2 py-0.5 rounded bg-pink-500/15 text-pink-300 border border-pink-500/30">
              🎁 Combos {{ activePromoBanner.discountByCategory.packages }}% OFF
            </span>
            <span v-if="activePromoBanner.discountByCategory.physical > 0" class="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
              📦 Físicos {{ activePromoBanner.discountByCategory.physical }}% OFF
            </span>
            <span v-if="activePromoBanner.minOrderAmount > 0" class="px-2 py-0.5 rounded bg-slate-800 text-slate-300">
              Mínimo ${{ Number(activePromoBanner.minOrderAmount).toLocaleString() }} ARS
            </span>
          </div>
          <p v-else class="text-[11px] text-slate-300">
            {{ activePromoBanner.description || 'El descuento se aplicará automáticamente al agregar productos al carrito.' }}
          </p>
        </div>
      </div>
      <button
        type="button"
        @click="clearActivePromo"
        class="text-[11px] text-slate-400 hover:text-rose-300 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer shrink-0"
      >
        Quitar código ✕
      </button>
    </div>

    <!-- Breadcrumb de Navegación Profesional (Visible en subpáginas dedicadas) -->
    <nav v-if="currentPageSection !== 'home'" class="flex items-center gap-2 text-xs font-semibold text-slate-400 py-1 px-1">
      <RouterLink to="/" class="hover:text-white flex items-center gap-1 transition-colors">
        <span>🏠</span>
        <span>Inicio</span>
      </RouterLink>
      <span class="text-slate-600">/</span>
      <span v-if="currentPageSection === 'digital'" class="text-sky-300 font-bold flex items-center gap-1 bg-sky-500/10 px-2 py-0.5 rounded-lg border border-sky-500/20">
        <span>🎬</span>
        <span>Suscripciones Digitales 4K</span>
      </span>
      <span v-else-if="currentPageSection === 'packages'" class="text-pink-300 font-bold flex items-center gap-1 bg-pink-500/10 px-2 py-0.5 rounded-lg border border-pink-500/20">
        <span>🎁</span>
        <span>Paquetes & Combos en Oferta</span>
      </span>
      <span v-else-if="currentPageSection === 'gaming'" class="text-indigo-300 font-bold flex items-center gap-1 bg-indigo-500/10 px-2 py-0.5 rounded-lg border border-indigo-500/20">
        <span>🎮</span>
        <span>Videojuegos Digitales PS4 / PS5</span>
      </span>
      <span v-else-if="currentPageSection === 'physical'" class="text-amber-300 font-bold flex items-center gap-1 bg-amber-500/10 px-2 py-0.5 rounded-lg border border-amber-500/20">
        <span>📦</span>
        <span>Catálogo de Productos Físicos & Tecnología</span>
      </span>
      <span v-else-if="currentPageSection === 'sorteos'" class="text-amber-300 font-bold flex items-center gap-1 bg-amber-500/10 px-2 py-0.5 rounded-lg border border-amber-500/20">
        <span>🎉</span>
        <span>Sorteos Oficiales & Embajadores con Descuento</span>
      </span>
    </nav>

    <!-- Hero Banner Promocional Enterprise (Exclusivo en Portada Principal) -->
    <!-- DESKTOP HERO (sm:block) -->
    <div v-if="currentPageSection === 'home'" id="hero-banner" class="hidden sm:block glass-panel rounded-3xl p-6 sm:p-10 relative overflow-hidden border border-white/[0.08] shadow-2xl">
      <div class="absolute right-[-10%] top-[-20%] w-96 h-96 bg-gradient-to-br from-sky-500/20 via-blue-600/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>
      <div class="absolute left-[-10%] bottom-[-20%] w-80 h-80 bg-gradient-to-tr from-amber-500/15 via-indigo-600/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>
      
      <div class="max-w-4xl relative z-10">
        <!-- Badge Superior de Confianza -->
        <div class="inline-flex flex-wrap items-center gap-2 px-3.5 py-1.5 rounded-full bg-sky-500/10 border border-sky-500/30 text-sky-300 text-xs font-bold uppercase tracking-wider mb-4 shadow-sm">
          <span class="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
          <span>Entrega Oficial en 10 min a 1 hora</span>
          <span class="text-slate-500">•</span>
          <span class="text-emerald-300">Garantía SLA 30 Días</span>
          <template v-if="isPhysicalNavVisible">
            <span class="text-slate-500">•</span>
            <span class="text-amber-300">{{ adminStore.physicalProducts.length }}+ Físicos</span>
          </template>
        </div>

        <h2 class="text-3xl sm:text-5xl lg:text-6xl font-black mb-3 text-white tracking-tight leading-tight">
          Streaming Premium 4K <br class="hidden sm:inline">
          <span class="text-transparent bg-clip-text bg-gradient-to-r from-sky-400 via-indigo-300 to-amber-300">
            {{ isPhysicalNavVisible ? '& Catálogo Oficial de Tecnología' : '& Entretenimiento Digital Oficial' }}
          </span>
        </h2>
        
        <p class="text-slate-300 text-sm sm:text-base leading-relaxed max-w-2xl font-normal">
          {{ isPhysicalNavVisible 
            ? 'Acceso garantizado a tus plataformas de streaming y videojuegos favoritos con perfiles privados y activación rápida + Envíos a todo el país en productos de tecnología y bazar con garantía completa.'
            : 'Acceso garantizado a tus plataformas de streaming y entretenimiento favoritas con PIN exclusivo, perfiles individuales oficiales y entrega garantizada en 10m a 1h.' }}
        </p>

        <!-- Reseñas & Confianza Social Proof Bar en el Inicio -->
        <div class="mt-4 inline-flex flex-wrap items-center gap-3 bg-slate-950/80 backdrop-blur-md px-4 py-2 rounded-2xl border border-amber-500/35 shadow-lg">
          <div class="flex items-center gap-1 text-amber-400 text-sm">
            <span>★</span><span>★</span><span>★</span><span>★</span><span>★</span>
          </div>
          <div class="flex items-center gap-1.5 text-xs font-bold text-white">
            <span class="text-amber-300 font-mono font-black text-sm">4.9 / 5.0</span>
            <span class="text-slate-400 font-normal">·</span>
            <span>+2.400 Compras Verificadas en Argentina</span>
          </div>
          <a
            href="#testimonios-clientes"
            class="text-[11px] font-bold text-sky-400 hover:text-sky-300 underline underline-offset-2 flex items-center gap-1 ml-auto"
          >
            <span>Ver reseñas reales</span>
            <span>↓</span>
          </a>
        </div>

        <!-- Barra de Confianza Compacta -->
        <div class="mt-5 flex flex-wrap items-center gap-2 text-xs font-semibold">
          <div class="flex items-center gap-1.5 bg-slate-900/80 px-3 py-1.5 rounded-xl border border-white/[0.08] text-slate-200">
            <span class="text-emerald-400">⚡</span>
            <span>Entrega 10m-1h</span>
          </div>
          <div class="flex items-center gap-1.5 bg-slate-900/80 px-3 py-1.5 rounded-xl border border-white/[0.08] text-slate-200">
            <span class="text-sky-400">🔒</span>
            <span>PIN Privado Exclusivo</span>
          </div>
          <div class="flex items-center gap-1.5 bg-slate-900/80 px-3 py-1.5 rounded-xl border border-white/[0.08] text-slate-200">
            <span class="text-pink-400">🛡️</span>
            <span>Garantía Reposición 100%</span>
          </div>
          <div v-if="isPhysicalNavVisible" class="flex items-center gap-1.5 bg-slate-900/80 px-3 py-1.5 rounded-xl border border-white/[0.08] text-slate-200">
            <span class="text-amber-400">🚚</span>
            <span>Envíos a Todo el País</span>
          </div>
        </div>

        <!-- Botones de Acción Focalizados -->
        <div class="mt-6 flex flex-wrap items-center gap-3">
          <a 
            href="#secciones-catalogo"
            class="px-5 py-2.5 rounded-xl font-black text-xs transition-all flex items-center gap-2 cursor-pointer shadow-lg bg-gradient-to-r from-sky-400 to-blue-500 hover:from-sky-300 hover:to-blue-400 text-slate-950 shadow-sky-500/20 active:scale-95"
          >
            <span>🌟</span>
            <span>Explorar Colecciones de Oferta ↓</span>
          </a>

          <button 
            type="button"
            @click="toggleOnlyDiscounts"
            :class="[
              'px-4 py-2.5 rounded-xl font-bold text-xs transition-all flex items-center gap-2 cursor-pointer shadow-sm',
              onlyDiscountsFilter
                ? 'bg-gradient-to-r from-red-500 to-amber-500 text-white shadow-red-500/30 ring-2 ring-amber-400 font-black' 
                : 'bg-red-950/40 text-red-300 hover:text-white border border-red-500/30 hover:bg-red-900/40'
            ]"
          >
            <span>🔥</span>
            <span>{{ onlyDiscountsFilter ? 'Mostrando Solo Ofertas' : 'Ver Ofertas % OFF' }}</span>
            <span v-if="physicalDiscountsCount > 0" class="text-[10px] px-1.5 py-0.2 rounded-full font-mono bg-black/40 text-amber-300 border border-amber-400/40">
              {{ physicalDiscountsCount }}
            </span>
          </button>

          <button 
            type="button"
            @click="openCustomerToolsModal('calculator')"
            class="px-4 py-2.5 rounded-xl font-bold text-xs bg-slate-900/90 hover:bg-slate-800 text-sky-300 hover:text-white border border-sky-500/30 transition-all flex items-center gap-2 shadow-sm cursor-pointer"
            title="Calcular ahorro sin recargo bancario del 60%"
          >
            <span>🧮</span>
            <span>Calculadora de Ahorro (-68%)</span>
          </button>

          <a 
            :href="getWhatsAppContactUrl()"
            target="_blank"
            rel="noopener noreferrer"
            class="px-4 py-2.5 rounded-xl font-bold text-xs bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-300 hover:text-white border border-emerald-500/30 transition-all flex items-center gap-1.5 shadow-sm"
          >
            <span>💬</span>
            <span>Asesoría Oficial WhatsApp</span>
          </a>
        </div>
      </div>
    </div>

    <!-- MOBILE ULTRA-COMPACT HERO BANNER (sm:hidden) -->
    <div v-if="currentPageSection === 'home'" id="hero-banner-mobile" class="sm:hidden relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-sky-950/60 to-slate-900 border border-sky-500/30 p-3.5 shadow-xl">
      <div class="absolute -right-8 -top-8 w-40 h-40 bg-sky-500/15 rounded-full blur-2xl pointer-events-none"></div>
      <div class="absolute -left-8 -bottom-8 w-40 h-40 bg-indigo-500/15 rounded-full blur-2xl pointer-events-none"></div>

      <div class="relative z-10 space-y-2">
        <!-- Badges Micro Header -->
        <div class="flex items-center justify-between gap-1 text-[10px]">
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold font-mono">
            <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
            Entrega 10m - 1h
          </span>
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold">
            <span class="text-amber-400">★</span> 4.9 · +2.4k
          </span>
        </div>

        <!-- Title -->
        <div>
          <h2 class="text-lg font-black text-white leading-tight tracking-tight">
            Streaming 4K, Combos & Gaming
          </h2>
          <p class="text-[11px] text-slate-300 mt-0.5 leading-snug">
            PIN privado exclusivo, sin caídas y entrega garantizada en 10-60 min.
          </p>
        </div>

        <!-- Quick Access Dynamic Horizontal Strip -->
        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
          <button 
            type="button"
            @click="toggleOnlyDiscounts"
            :class="[
              'px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 shrink-0 transition-all border shadow-sm cursor-pointer',
              onlyDiscountsFilter
                ? 'bg-red-500 text-white border-red-400 font-black'
                : 'bg-red-950/60 text-red-300 border-red-500/30'
            ]"
          >
            <span>🔥</span> Ofertas % OFF
          </button>

          <RouterLink
            :to="getSectionLink('combos')"
            class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-pink-500/15 text-pink-300 border border-pink-500/30 flex items-center gap-1 shrink-0 transition-all"
          >
            <span>🎁</span> Combos -35%
          </RouterLink>

          <button
            type="button"
            @click="giftCardModalTab = 'create'; showGiftCardModal = true"
            class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 flex items-center gap-1 shrink-0 transition-all cursor-pointer"
          >
            <span>💳</span> Gift Cards 20%
          </button>

          <button
            type="button"
            @click="openCustomerToolsModal('calculator')"
            class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/30 flex items-center gap-1 shrink-0 transition-all cursor-pointer"
          >
            <span>🔧</span> Herramientas
          </button>

          <a 
            :href="getWhatsAppContactUrl()"
            target="_blank"
            rel="noopener noreferrer"
            class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-800 text-sky-300 border border-sky-500/30 flex items-center gap-1 shrink-0 transition-all"
          >
            <span>💬</span> WhatsApp
          </a>
        </div>
      </div>
    </div>

    <!-- BANNER DE CANAL ACTIVO: DISTRIBUIDOR OFICIAL vs TIENDA DIRECTA -->
    <div v-if="!isDirectSale && currentReseller" class="bg-gradient-to-r from-amber-500/10 via-slate-900 to-amber-500/10 border border-amber-500/20 rounded-2xl p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs shadow-md">
      <div class="flex items-center gap-3">
        <div class="w-9 h-9 rounded-2xl bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center justify-center font-bold text-base shrink-0 shadow">
          🏪
        </div>
        <div>
          <div class="flex items-center gap-2">
            <span class="font-black text-white text-sm tracking-tight">{{ resellerStoreName }}</span>
            <span class="text-[10px] font-mono font-bold bg-amber-400/20 text-amber-300 border border-amber-400/30 px-2 py-0.5 rounded">
              Distribuidor Oficial ({{ currentReseller.id }})
            </span>
          </div>
          <p class="text-[11px] text-slate-300 mt-0.5">
            {{ resellerShopConfig?.tagline || 'Estás realizando tu compra a través de este canal oficial con garantía directa y soporte garantizado.' }}
          </p>
          <p v-if="resellerShopConfig?.bannerText" class="text-[11px] text-amber-300 font-semibold mt-0.5">
            ⚡ {{ resellerShopConfig.bannerText }}
          </p>
        </div>
      </div>
      <div class="flex items-center gap-2 shrink-0 self-end sm:self-auto">
        <a 
          :href="getWhatsAppContactUrl()" 
          target="_blank" 
          rel="noopener noreferrer"
          class="bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 px-3 py-1.5 rounded-xl text-emerald-300 font-bold text-[11px] flex items-center gap-1.5 transition cursor-pointer shadow-sm"
        >
          <span>💬</span> Asesoría WhatsApp
        </a>
        <div class="flex items-center gap-1.5 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1.5 rounded-xl text-emerald-400 font-bold text-[11px]">
          <span>✓</span> Verificado
        </div>
      </div>
    </div>

    <!-- Selector Principal de Sección: Barra Flotante de Categorías (Pill Dock) -->
    <!-- Selector Principal de Sección: Barra Flotante de Categorías (Visible ÚNICAMENTE en la portada home, sin repetir en subpáginas) -->
    <div v-if="currentPageSection === 'home'" id="secciones-catalogo" class="hidden md:flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3 pt-1">
      <div class="flex items-center gap-1 p-1 bg-slate-900/70 backdrop-blur-xl rounded-2xl border border-white/[0.08] shadow-lg overflow-x-auto no-scrollbar max-w-full">
        <RouterLink 
          :to="getSectionLink('home')"
          :class="[
            'px-3.5 sm:px-4 py-2 rounded-xl font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap',
            currentPageSection === 'home' 
              ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40 font-black shadow-sm' 
              : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
          ]"
        >
          <span>🌟</span>
          <span>Inicio / Ofertas</span>
        </RouterLink>

        <RouterLink 
          v-if="isStreamingNavVisible"
          :to="getSectionLink('suscripciones')"
          :class="[
            'px-3.5 sm:px-4 py-2 rounded-xl font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap',
            currentPageSection === 'digital' 
              ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40 font-black shadow-sm' 
              : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
          ]"
        >
          <span>🎬</span>
          <span>Suscripciones (8)</span>
        </RouterLink>

        <RouterLink 
          v-if="isCombosNavVisible"
          :to="getSectionLink('combos')"
          :class="[
            'px-3.5 sm:px-4 py-2 rounded-xl font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap',
            currentPageSection === 'packages' 
              ? 'bg-purple-500/20 text-pink-300 border border-purple-500/40 font-black shadow-sm' 
              : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
          ]"
        >
          <span>🎁</span>
          <span>Combos</span>
          <span v-if="adminStore.packages.filter(p => p.active).length > 0" class="bg-pink-500/20 text-pink-300 text-[10px] px-1.5 py-0.2 rounded-full font-mono border border-pink-400/30">
            {{ adminStore.packages.filter(p => p.active).length }}
          </span>
        </RouterLink>

        <RouterLink 
          v-if="isGamingNavVisible"
          :to="getSectionLink('juegos')"
          :class="[
            'px-3.5 sm:px-4 py-2 rounded-xl font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap',
            currentPageSection === 'gaming' 
              ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 font-black shadow-sm' 
              : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
          ]"
        >
          <span>🎮</span>
          <span>Juegos PS4/PS5</span>
          <span class="bg-indigo-500/20 text-indigo-300 text-[10px] px-1.5 py-0.2 rounded-full font-mono border border-indigo-400/30">
            {{ (adminStore.totalGamingProductsCount || 15328).toLocaleString('es-AR') }}
          </span>
        </RouterLink>

        <RouterLink 
          v-if="isPhysicalNavVisible"
          :to="getSectionLink('tienda')"
          :class="[
            'px-3.5 sm:px-4 py-2 rounded-xl font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap',
            currentPageSection === 'physical' 
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-black shadow-sm' 
              : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
          ]"
        >
          <span>📦</span>
          <span>Catálogo Físico</span>
          <span class="bg-amber-500/20 text-amber-300 text-[10px] px-1.5 py-0.2 rounded-full font-mono border border-amber-400/30">
            {{ adminStore.physicalProducts.length }}
          </span>
        </RouterLink>

        <RouterLink 
          :to="getSectionLink('sorteos')"
          :class="[
            'px-3.5 sm:px-4 py-2 rounded-xl font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap',
            currentPageSection === 'sorteos' 
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-black shadow-sm' 
              : 'text-amber-300 hover:text-white hover:bg-amber-500/10'
          ]"
        >
          <span>🎉</span>
          <span>Sorteos</span>
          <span v-if="adminStore.activeGiveaways?.length > 0" class="bg-amber-500/20 text-amber-300 text-[10px] px-1.5 py-0.2 rounded-full font-mono border border-amber-400/30">
            {{ adminStore.activeGiveaways.length }}
          </span>
        </RouterLink>

        <!-- Pastilla de Acceso Rápido: Tarjetas de Regalo (Gift Cards) -->
        <button 
          type="button"
          @click="giftCardModalTab = 'create'; showGiftCardModal = true"
          class="px-3.5 sm:px-4 py-2 rounded-xl text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 font-black text-xs transition-all flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer shadow-sm"
        >
          <span>💳</span>
          <span>Gift Cards</span>
          <span class="bg-emerald-400/20 text-emerald-300 text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold border border-emerald-400/30">
            20% OFF
          </span>
        </button>

        <!-- Pastilla de Acceso Rápido: Centro de Herramientas & Calculadora -->
        <button 
          type="button"
          @click="openCustomerToolsModal('calculator')"
          class="px-3.5 sm:px-4 py-2 rounded-xl text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/25 font-black text-xs transition-all flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer shadow-sm group"
        >
          <span class="group-hover:rotate-12 transition-transform">🔧</span>
          <span>Herramientas & Ahorro</span>
          <span class="bg-sky-400/20 text-sky-300 text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold border border-sky-400/30">
            PRO
          </span>
        </button>
      </div>

      <!-- Badge de Tienda Oficial Verificada -->
      <div class="hidden sm:flex items-center gap-2 bg-slate-900/60 backdrop-blur-md px-3.5 py-2 rounded-xl border border-white/[0.08] text-xs shrink-0">
        <span class="text-slate-400">Canal:</span>
        <strong class="text-white font-bold">{{ resellerStoreName }}</strong>
        <span v-if="clientForm.isSharedUrl" class="bg-emerald-500/15 text-emerald-300 font-bold px-2 py-0.5 rounded text-[11px] border border-emerald-500/30">
          Recomendación
        </span>
        <span v-else class="bg-sky-500/15 text-sky-300 font-bold px-2 py-0.5 rounded text-[11px] border border-sky-500/30 flex items-center gap-1">
          🛍️ Oficial
        </span>
      </div>
    </div>

    <!-- ==================== VISTA 1: PÁGINA PRINCIPAL / SELECCIONES DE OFERTAS MÚLTIPLES ==================== -->
    <div v-if="currentPageSection === 'home'" id="pagina-principal-ofertas" class="space-y-12 sm:space-y-16">
      <!-- 0. BANNER HERO PROMOCIONAL EDITABLE STREAMEPRO -->
      <div 
        v-if="adminStore.marketingCampaign?.heroPromoEnabled !== false"
        @click="openBlackFridayModal"
        class="relative overflow-hidden rounded-3xl p-5 sm:p-7 bg-gradient-to-r from-[#0c0824] via-[#1a0f3d] to-[#120726] border-2 border-amber-400/40 hover:border-amber-400/80 shadow-[0_0_40px_rgba(245,158,11,0.25)] transition-all cursor-pointer group"
      >
        <div class="absolute -right-20 -top-20 w-64 h-64 bg-amber-500/20 rounded-full blur-3xl pointer-events-none group-hover:scale-125 transition-transform duration-700"></div>
        <div class="absolute -left-20 -bottom-20 w-64 h-64 bg-fuchsia-600/20 rounded-full blur-3xl pointer-events-none group-hover:scale-125 transition-transform duration-700"></div>
        
        <div class="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
          <div class="space-y-2 max-w-2xl">
            <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-300 text-xs font-mono font-black tracking-wider uppercase">
              <span class="animate-pulse">🔥</span>
              <span>{{ adminStore.marketingCampaign?.heroPromoBadge || 'OFERTAS ACTIVAS · STOCK INMEDIATO EN VIVO' }}</span>
            </div>
            <h3 class="text-xl sm:text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white via-amber-200 to-pink-300 tracking-tight leading-tight">
              {{ adminStore.marketingCampaign?.heroPromoTitle || 'Ahorro Real en Juegos PS5/PS4 y Streaming 4K' }}
            </h3>
            <p class="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Cupón activo
              <span class="bg-amber-400/20 text-amber-300 font-mono font-black px-2 py-0.5 rounded border border-amber-400/30">
                {{ adminStore.marketingCampaign?.promoCouponCode || adminStore.marketingCampaign?.highlightedCode || 'BIENVENIDO10' }}
              </span>
              · {{ adminStore.marketingCampaign?.heroPromoSubtitle || 'Licencias 100% oficiales, entrega express 60-90 min y garantía total de reposición.' }}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2.5 shrink-0 w-full sm:w-auto">
            <button 
              type="button" 
              class="px-5 py-3 rounded-2xl bg-gradient-to-r from-amber-400 via-orange-500 to-pink-500 hover:from-amber-300 hover:to-pink-400 text-slate-950 font-black text-xs sm:text-sm shadow-xl shadow-amber-500/25 transition-all flex items-center justify-center gap-2 active:scale-95 cursor-pointer w-full sm:w-auto"
            >
              <span>🔥</span>
              <span>Ver Ofertas & Cupón</span>
            </button>
            <RouterLink 
              :to="getSectionLink('combos')"
              @click.stop
              class="px-4 py-3 rounded-2xl bg-pink-500/20 hover:bg-pink-500/35 text-pink-200 hover:text-white border border-pink-400/40 font-black text-xs transition-all flex items-center justify-center gap-2 cursor-pointer w-full sm:w-auto"
            >
              <span>🎁</span>
              <span>Ver Combos</span>
            </RouterLink>
            <RouterLink 
              :to="getSectionLink('juegos')"
              @click.stop
              class="px-4 py-3 rounded-2xl bg-slate-900/90 hover:bg-slate-800 text-sky-300 hover:text-white border border-sky-500/30 font-bold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer w-full sm:w-auto"
            >
              <span>🎮</span>
              <span>+15.000 Juegos</span>
            </RouterLink>
          </div>
        </div>
      </div>
      <!-- 1. Teaser Curado de Rubros Destacados -->
      <div class="glass-panel rounded-3xl p-6 sm:p-8 border border-white/[0.08] shadow-xl space-y-6">
        <div class="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div class="flex items-center gap-3.5">
            <div class="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-400 via-sky-500 to-indigo-600 flex items-center justify-center text-2xl shadow-lg shadow-sky-500/20">
              🧭
            </div>
            <div>
              <div class="flex items-center gap-2">
                <h3 class="text-xl sm:text-2xl font-black text-white">Rubros Destacados</h3>
                <span class="text-[10px] font-mono px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 font-bold border border-sky-500/30">
                  Colecciones Oficiales
                </span>
              </div>
              <p class="text-xs sm:text-sm text-slate-300 mt-0.5">Explora de forma directa nuestras principales colecciones oficiales</p>
            </div>
          </div>
          
          <div class="flex flex-wrap items-center gap-2">
            <!-- Botón Rápido Gift Cards -->
            <button
              type="button"
              @click="giftCardModalTab = 'create'; showGiftCardModal = true"
              class="px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-xs font-black transition-all flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              <span>🎁</span>
              <span>Regalar Saldo (20% OFF)</span>
            </button>

            <!-- Enlace Limpio a Suscripciones -->
            <RouterLink 
              :to="getSectionLink('suscripciones')" 
              class="px-3.5 py-2 rounded-xl bg-slate-900/80 hover:bg-slate-800 text-sky-400 hover:text-sky-300 border border-slate-700/80 text-xs font-bold transition-all flex items-center gap-1.5 group cursor-pointer"
            >
              <span>Ver catálogo de suscripciones</span>
              <span class="group-hover:translate-x-1 transition-transform">→</span>
            </RouterLink>
          </div>
        </div>

        <!-- Pastillas de Acceso Directo por Rubro -->
        <div class="flex flex-wrap items-center gap-2 pt-1 border-t border-white/[0.04]">
          <RouterLink 
            :to="getSectionLink('suscripciones')" 
            class="px-3 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 text-xs font-bold border border-sky-500/20 transition-all flex items-center gap-1.5"
          >
            <span>🎬</span>
            <span>Suscripciones 4K</span>
          </RouterLink>

          <RouterLink 
            :to="getSectionLink('juegos')" 
            class="px-3 py-1.5 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 text-xs font-bold border border-indigo-500/20 transition-all flex items-center gap-1.5"
          >
            <span>🎮</span>
            <span>Juegos PS5/PS4</span>
          </RouterLink>

          <RouterLink 
            :to="getSectionLink('combos')" 
            class="px-3 py-1.5 rounded-xl bg-pink-500/10 hover:bg-pink-500/20 text-pink-300 text-xs font-bold border border-pink-500/20 transition-all flex items-center gap-1.5"
          >
            <span>🎁</span>
            <span>Combos & Packs</span>
          </RouterLink>

          <button 
            type="button"
            @click="giftCardModalTab = 'create'; showGiftCardModal = true"
            class="px-3 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-xs font-black border border-emerald-500/20 transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <span>💳</span>
            <span>Tarjetas de Regalo (Desde $20k)</span>
          </button>

          <RouterLink 
            v-if="isPhysicalNavVisible"
            :to="getSectionLink('tienda')" 
            class="px-3 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 text-xs font-bold border border-amber-500/20 transition-all flex items-center gap-1.5"
          >
            <span>📦</span>
            <span>Catálogo Físico</span>
          </RouterLink>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
          <button
            v-for="cat in homeFeaturedCategories"
            :key="cat.id"
            type="button"
            @click="goToCategory(cat)"
            class="p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-slate-900/80 hover:bg-slate-800/90 border border-white/[0.06] hover:border-white/20 transition-all text-left flex flex-col justify-between group shadow-sm hover:shadow-lg hover:-translate-y-0.5 cursor-pointer"
          >
            <div>
              <div class="flex items-center justify-between mb-2">
                <span class="text-2xl group-hover:scale-110 transition-transform">{{ cat.icon }}</span>
                <span class="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-full border" :class="cat.badgeBg">
                  {{ cat.badge }}
                </span>
              </div>
              <h4 class="text-xs sm:text-sm font-black text-white group-hover:text-amber-300 transition-colors line-clamp-1">
                {{ cat.name }}
              </h4>
              <p class="text-[10px] text-slate-400 mt-0.5 line-clamp-1">
                {{ cat.desc }}
              </p>
            </div>
            <div class="mt-3 pt-2 border-t border-white/[0.04] flex items-center justify-between text-[11px] font-bold text-slate-300">
              <span class="text-amber-400 font-mono">{{ cat.count }}</span>
              <span class="text-slate-500 group-hover:text-white group-hover:translate-x-1 transition-all">→</span>
            </div>
          </button>
        </div>
      </div>

      <!-- 1.5 CENTRO DE HERRAMIENTAS INTELIGENTES & CALCULADORA STREAMEPRO -->
      <div id="centro-herramientas" class="rounded-2xl sm:rounded-3xl glass-panel p-4 sm:p-8 border border-sky-500/30 shadow-2xl space-y-4 sm:space-y-6 relative overflow-hidden bg-gradient-to-br from-slate-900/95 via-[#060e22] to-slate-900/95">
        <div class="absolute -right-24 -top-24 w-80 h-80 bg-sky-500/15 rounded-full blur-3xl pointer-events-none"></div>
        <div class="absolute -left-24 -bottom-24 w-80 h-80 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none"></div>

        <!-- Header del Centro de Herramientas Adaptado con Desplegable Interactivo -->
        <div class="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3.5 sm:gap-4 relative z-10">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-gradient-to-br from-sky-400 via-indigo-500 to-purple-600 flex items-center justify-center text-xl sm:text-2xl shadow-lg shadow-sky-500/25 shrink-0">
              🔧
            </div>
            <div>
              <div class="flex items-center gap-2 flex-wrap">
                <h3 class="text-base sm:text-2xl font-black text-white tracking-tight">Centro de Herramientas Inteligentes</h3>
                <span class="text-[9px] sm:text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                  Suite Oficial
                </span>
              </div>
              <p class="text-xs sm:text-sm text-slate-300 mt-0.5 line-clamp-2 sm:line-clamp-none">Calcula tu ahorro sin el 60% de impuestos bancarios, rastrea órdenes en vivo y asesórate con licencias gamer</p>
            </div>
          </div>

          <!-- Controles de Desplegable & Accesos Directos -->
          <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto">
            <!-- Desplegable Rápido de Herramientas -->
            <div class="relative w-full sm:w-auto shrink-0">
              <select 
                v-model="selectedQuickTool" 
                @change="handleQuickToolSelect"
                class="w-full sm:w-auto bg-slate-900/90 hover:bg-slate-800 text-sky-200 border border-sky-400/40 hover:border-sky-300 text-[11px] sm:text-xs font-bold py-2.5 px-3.5 pr-8 rounded-xl cursor-pointer outline-none shadow-md transition-all appearance-none touch-manipulation"
                title="Desplegar herramienta específica"
              >
                <option value="">⚡ Desplegable de Herramientas...</option>
                <option value="calculator">🧮 1. Calculadora de Ahorro (-68% OFF)</option>
                <option value="tracker">🔍 2. Rastrear Pedido & PIN en Vivo</option>
                <option value="gamer">🎮 3. Asistente Gamer (PS5 & PS4)</option>
                <option value="warranty">🛡️ 4. Garantía Oficial & SLA 100%</option>
              </select>
              <span class="absolute right-3 top-1/2 -translate-y-1/2 text-sky-400 pointer-events-none text-xs">▼</span>
            </div>

            <!-- Botones de Acción Rápida (Calculadora y Rastrear) + Toggle de Desplegable -->
            <div class="grid grid-cols-3 gap-2 w-full sm:w-auto">
              <button 
                type="button"
                @click="openCustomerToolsModal('calculator')"
                class="px-2.5 sm:px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-sky-400 to-blue-500 hover:from-sky-300 hover:to-blue-400 text-slate-950 font-black text-[11px] sm:text-xs transition-all flex items-center justify-center gap-1 shadow-md shadow-sky-500/20 cursor-pointer active:scale-95 touch-manipulation"
              >
                <span>🧮</span>
                <span class="truncate">Calculadora</span>
              </button>
              <button 
                type="button"
                @click="openCustomerToolsModal('tracker')"
                class="px-2.5 sm:px-3.5 py-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30 text-[11px] sm:text-xs font-bold transition-all flex items-center justify-center gap-1 cursor-pointer shadow-sm active:scale-95 touch-manipulation"
              >
                <span>🔍</span>
                <span class="truncate">Rastrear</span>
              </button>
              <button 
                type="button" 
                @click="isToolsHubExpanded = !isToolsHubExpanded"
                class="px-2.5 sm:px-3.5 py-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white border border-white/10 text-[11px] sm:text-xs font-bold transition-all flex items-center justify-center gap-1 cursor-pointer shadow-sm active:scale-95 touch-manipulation"
                :title="isToolsHubExpanded ? 'Ocultar panel desplegable' : 'Desplegar panel de herramientas'"
              >
                <span>{{ isToolsHubExpanded ? '▲' : '▼' }}</span>
                <span class="truncate">{{ isToolsHubExpanded ? 'Ocultar' : 'Ver Todas' }}</span>
              </button>
            </div>
          </div>
        </div>

        <!-- 4 Tarjetas de Herramientas Interactivas (Desplegable con animación) -->
        <Transition name="fade">
          <div v-show="isToolsHubExpanded" class="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 relative z-10 pt-1">
          
          <!-- Herramienta 1: Calculadora de Ahorro -->
          <div 
            @click="openCustomerToolsModal('calculator')"
            class="p-3 sm:p-5 rounded-2xl bg-slate-900/80 hover:bg-slate-800/90 border border-sky-500/30 hover:border-sky-400/60 transition-all flex flex-col justify-between group cursor-pointer shadow-lg hover:-translate-y-1 active:scale-95 touch-manipulation"
          >
            <div>
              <div class="flex items-center justify-between mb-2 sm:mb-3">
                <span class="text-xl sm:text-2xl group-hover:scale-110 transition-transform">🧮</span>
                <span class="text-[8px] sm:text-[9px] font-mono font-black px-1.5 sm:px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  -68% OFF
                </span>
              </div>
              <div class="h-8 sm:h-auto flex items-start overflow-hidden">
                <h4 class="text-xs sm:text-sm font-black text-white group-hover:text-sky-300 transition-colors leading-snug line-clamp-2">
                  Calculadora de Ahorro
                </h4>
              </div>
              <p class="text-[10px] sm:text-xs text-slate-300 mt-1 sm:mt-1.5 leading-relaxed line-clamp-2 sm:line-clamp-none">
                Compara en segundos cuánto gastas con tarjetas bancarias (+60% impuestos) vs el precio final en pesos StreamePro.
              </p>
            </div>
            <div class="mt-3 pt-2 sm:mt-4 sm:pt-3 border-t border-white/[0.06] flex items-center justify-between text-[10px] sm:text-xs font-bold text-sky-400">
              <span>Calcular</span>
              <span class="group-hover:translate-x-1 transition-transform">→</span>
            </div>
          </div>

          <!-- Herramienta 2: Rastreador de Pedidos & PIN -->
          <div 
            @click="openCustomerToolsModal('tracker')"
            class="p-3 sm:p-5 rounded-2xl bg-slate-900/80 hover:bg-slate-800/90 border border-emerald-500/30 hover:border-emerald-400/60 transition-all flex flex-col justify-between group cursor-pointer shadow-lg hover:-translate-y-1 active:scale-95 touch-manipulation"
          >
            <div>
              <div class="flex items-center justify-between mb-2 sm:mb-3">
                <span class="text-xl sm:text-2xl group-hover:scale-110 transition-transform">🔍</span>
                <span class="text-[8px] sm:text-[9px] font-mono font-bold px-1.5 sm:px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                  <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                  En Vivo
                </span>
              </div>
              <div class="h-8 sm:h-auto flex items-start overflow-hidden">
                <h4 class="text-xs sm:text-sm font-black text-white group-hover:text-emerald-300 transition-colors leading-snug line-clamp-2">
                  Rastreador de Pedidos
                </h4>
              </div>
              <p class="text-[10px] sm:text-xs text-slate-300 mt-1 sm:mt-1.5 leading-relaxed line-clamp-2 sm:line-clamp-none">
                Ingresa tu número de orden o WhatsApp para verificar el estado de activación, tiempo SLA y soporte en turno.
              </p>
            </div>
            <div class="mt-3 pt-2 sm:mt-4 sm:pt-3 border-t border-white/[0.06] flex items-center justify-between text-[10px] sm:text-xs font-bold text-emerald-400">
              <span>Consultar</span>
              <span class="group-hover:translate-x-1 transition-transform">→</span>
            </div>
          </div>

          <!-- Herramienta 3: Asistente Gamer de Licencias -->
          <div 
            @click="openCustomerToolsModal('gamer')"
            class="p-3 sm:p-5 rounded-2xl bg-slate-900/80 hover:bg-slate-800/90 border border-indigo-500/30 hover:border-indigo-400/60 transition-all flex flex-col justify-between group cursor-pointer shadow-lg hover:-translate-y-1 active:scale-95 touch-manipulation"
          >
            <div>
              <div class="flex items-center justify-between mb-2 sm:mb-3">
                <span class="text-xl sm:text-2xl group-hover:scale-110 transition-transform">🎮</span>
                <span class="text-[8px] sm:text-[9px] font-mono font-bold px-1.5 sm:px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  PS5 & PS4
                </span>
              </div>
              <div class="h-8 sm:h-auto flex items-start overflow-hidden">
                <h4 class="text-xs sm:text-sm font-black text-white group-hover:text-indigo-300 transition-colors leading-snug line-clamp-2">
                  Asistente Gamer
                </h4>
              </div>
              <p class="text-[10px] sm:text-xs text-slate-300 mt-1 sm:mt-1.5 leading-relaxed line-clamp-2 sm:line-clamp-none">
                ¿Qué cuenta te conviene? Responde 3 preguntas y averigua la mejor opción según tu usuario, trofeos y presupuesto.
              </p>
            </div>
            <div class="mt-3 pt-2 sm:mt-4 sm:pt-3 border-t border-white/[0.06] flex items-center justify-between text-[10px] sm:text-xs font-bold text-indigo-400">
              <span>Diagnóstico</span>
              <span class="group-hover:translate-x-1 transition-transform">→</span>
            </div>
          </div>

          <!-- Herramienta 4: Garantía SLA & Seguridad -->
          <div 
            @click="openCustomerToolsModal('warranty')"
            class="p-3 sm:p-5 rounded-2xl bg-slate-900/80 hover:bg-slate-800/90 border border-amber-500/30 hover:border-amber-400/60 transition-all flex flex-col justify-between group cursor-pointer shadow-lg hover:-translate-y-1 active:scale-95 touch-manipulation"
          >
            <div>
              <div class="flex items-center justify-between mb-2 sm:mb-3">
                <span class="text-xl sm:text-2xl group-hover:scale-110 transition-transform">🛡️</span>
                <span class="text-[8px] sm:text-[9px] font-mono font-bold px-1.5 sm:px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  SLA 30 Días
                </span>
              </div>
              <div class="h-8 sm:h-auto flex items-start overflow-hidden">
                <h4 class="text-xs sm:text-sm font-black text-white group-hover:text-amber-300 transition-colors leading-snug line-clamp-2">
                  Garantía 100%
                </h4>
              </div>
              <p class="text-[10px] sm:text-xs text-slate-300 mt-1 sm:mt-1.5 leading-relaxed line-clamp-2 sm:line-clamp-none">
                Cuentas legales con PIN privado, sin caídas ni bloqueos por IP, con respaldo técnico post-venta garantizado.
              </p>
            </div>
            <div class="mt-3 pt-2 sm:mt-4 sm:pt-3 border-t border-white/[0.06] flex items-center justify-between text-[10px] sm:text-xs font-bold text-amber-400">
              <span>Garantía</span>
              <span class="group-hover:translate-x-1 transition-transform">→</span>
            </div>
          </div>

        </div>
        </Transition>
      </div>

      <!-- 2. Selección de Ofertas 1: 🔥 Streaming Premium 4K Destacado -->
      <div v-if="isStreamingNavVisible" class="space-y-4" data-nosnippet="true">
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-gradient-to-r from-sky-950/40 via-slate-900 to-slate-950 p-4 sm:p-5 rounded-2xl border border-sky-500/30 shadow-lg">
          <div class="flex items-center gap-3">
            <span class="text-3xl">🎬</span>
            <div>
              <div class="flex items-center gap-2">
                <span class="text-[10px] font-black uppercase tracking-wider bg-sky-500/20 text-sky-300 px-2 py-0.5 rounded border border-sky-500/30">
                  Selección Oficial 4K
                </span>
                <h3 class="text-lg sm:text-xl font-black text-white">Streaming Premium 4K Destacado</h3>
              </div>
              <p class="text-xs text-slate-300 mt-0.5">Cuentas con perfiles individuales, PIN exclusivo, sin bloqueos de hogar y activación en 10-60 min.</p>
            </div>
          </div>
          <RouterLink 
            :to="getSectionLink('suscripciones')" 
            class="px-4 py-2.5 rounded-xl bg-sky-500/20 hover:bg-sky-500 text-sky-300 hover:text-slate-950 font-black text-xs border border-sky-500/40 transition-all flex items-center gap-1.5 shadow-sm group shrink-0 cursor-pointer"
          >
            <span>Ver todas las suscripciones ({{ products.length }})</span>
            <span class="group-hover:translate-x-1 transition-transform">→</span>
          </RouterLink>
        </div>

                <!-- Grid de Tarjetas Digitales de Alto Impacto -->
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
          <div 
            v-for="product in homeFeaturedDigital" 
            :key="product.id" 
            @click="openConfig(product)"
            :class="[
              'rounded-3xl p-5 border flex flex-col justify-between relative overflow-hidden transition-all duration-300 group shadow-lg bg-[#060d1f] cursor-pointer hover:-translate-y-1',
              getStreamingMeta(product.platform).borderClass,
              getStreamingMeta(product.platform).accentGlow
            ]"
          >
            <!-- Top brand subtle glowing accent line -->
            <div class="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r opacity-70 group-hover:opacity-100 transition-opacity" :class="getStreamingMeta(product.platform).badgeClass"></div>

            <!-- Ambient Glow -->
            <div class="absolute -top-12 -right-12 w-36 h-36 rounded-full blur-3xl opacity-20 group-hover:opacity-40 transition-opacity pointer-events-none bg-sky-400"></div>

            <div class="space-y-3.5">
              <!-- Cabecera de Marca: Logo SVG o Imagen Personalizada con nosnippet anti-baneo -->
              <div class="flex items-start justify-between gap-2.5">
                <div class="flex items-center gap-3 min-w-0">
                  <div 
                    class="w-12 h-12 rounded-2xl flex items-center justify-center bg-slate-950/90 border border-white/10 shadow-inner shrink-0 group-hover:scale-105 transition-transform overflow-hidden"
                  >
                    <img 
                      v-if="adminStore.pricingCatalog?.[product.platform]?.imageUrl || product.imageUrl" 
                      :src="adminStore.pricingCatalog?.[product.platform]?.imageUrl || product.imageUrl" 
                      alt="" 
                      data-nosnippet="true" 
                      rel="nofollow" 
                      loading="lazy" 
                      class="w-full h-full object-cover rounded-xl"
                    />
                    <div v-else class="w-full h-full flex items-center justify-center" v-html="getStreamingMeta(product.platform).iconSvg"></div>
                  </div>
                  <div class="min-w-0">
                    <span :class="['text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border inline-block mb-1', getStreamingMeta(product.platform).badgeClass]">
                      {{ getStreamingMeta(product.platform).badge }}
                    </span>
                    <h4 class="text-base font-black text-white group-hover:text-sky-300 transition-colors leading-tight truncate">
                      {{ adminStore.pricingCatalog?.[product.platform]?.name || product.name }}
                    </h4>
                  </div>
                </div>
                <span class="text-[9px] font-bold px-2 py-0.5 rounded-full border font-mono bg-emerald-500/15 text-emerald-400 border-emerald-500/30 shrink-0 flex items-center gap-1">
                  <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                  {{ getStreamingMeta(product.platform).deliveryBadge || '🟢 10-15m' }}
                </span>
              </div>

              <!-- Micro-chips de Confianza & Modalidad -->
              <div class="flex flex-wrap items-center gap-1.5 text-[10px] font-medium text-slate-300">
                <span class="bg-slate-900/90 border border-slate-700/60 px-2 py-0.5 rounded-md flex items-center gap-1">
                  <span>🔒</span> PIN Privado
                </span>
                <span class="bg-slate-900/90 border border-slate-700/60 px-2 py-0.5 rounded-md flex items-center gap-1">
                  <span>🔄</span> Misma Cuenta
                </span>
                <span class="bg-slate-900/90 border border-slate-700/60 px-2 py-0.5 rounded-md flex items-center gap-1">
                  <span>🛡️</span> Garantía 30d
                </span>
              </div>

              <!-- Beneficios Clave del Servicio -->
              <div class="space-y-1.5 py-1">
                <div 
                  v-for="(hl, hIdx) in (getStreamingMeta(product.platform).highlights || ['Calidad 4K Ultra HD', 'PIN Privado Exclusivo', 'Garantía 30 Días']).slice(0, 3)" 
                  :key="hIdx"
                  class="flex items-center gap-2 text-xs text-slate-300"
                >
                  <span class="text-emerald-400 font-bold shrink-0">✓</span>
                  <span class="truncate">{{ hl }}</span>
                </div>
              </div>

              <!-- Bloque Precio de Referencia & Disponibilidad Oficial -->
              <div class="flex items-center justify-between bg-slate-950/90 rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5 border border-slate-800/80">
                <div>
                  <span class="text-[9px] uppercase font-bold text-slate-400 block tracking-wider">
                    Planes oficiales desde:
                  </span>
                  <div class="flex items-baseline gap-1 mt-0.5">
                    <span class="text-2xl font-black font-mono text-emerald-400">
                      ${{ getMinStreamingPrice(product).toLocaleString() }}
                    </span>
                    <span class="text-[10px] font-bold text-slate-400 font-mono">ARS/mes</span>
                  </div>
                </div>
                <div class="text-right space-y-1">
                  <span class="text-[10px] font-bold px-2.5 py-1 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30 inline-flex items-center gap-1 font-mono">
                    <span>⚡</span> {{ getStreamingPlansKeys(product).length }} Modalidades
                  </span>
                  <div class="text-[9px] text-emerald-400 font-mono font-bold flex items-center justify-end gap-1">
                    <span>🛡️</span> Reemplazo Directo
                  </div>
                </div>
              </div>
            </div>

            <!-- Botonera de Compra & Acciones -->
            <div class="flex gap-1.5 pt-3 mt-3 border-t border-white/[0.06]">
              <button 
                type="button" 
                @click.stop="openStreamingInfo(product)"
                class="px-3 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-sky-400 hover:text-white border border-slate-700 font-bold text-xs transition-colors shrink-0 cursor-pointer flex items-center gap-1"
                title="Ver especificaciones técnicas y ficha completa"
              >
                <span>ℹ️</span>
                <span class="hidden md:inline text-[11px]">Ficha</span>
              </button>
              <button 
                type="button" 
                @click.stop="openSharePlaqueForStreaming(product)"
                class="px-3 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600/30 via-purple-600/25 to-pink-600/30 hover:from-indigo-600/50 hover:to-pink-600/50 text-indigo-200 hover:text-white border border-indigo-400/40 hover:border-indigo-300 font-bold text-xs transition-all shadow-sm flex items-center justify-center gap-1.5 shrink-0 cursor-pointer active:scale-95 group/share"
                title="Compartir placa con logo para WhatsApp y redes"
              >
                <span class="text-xs group-hover/share:scale-125 transition-transform">📤</span>
                <span class="hidden sm:inline font-bold text-[11px]">Placa</span>
              </button>
              <button 
                type="button"
                @click.stop="openConfig(product)" 
                class="flex-1 bg-gradient-to-r from-sky-400 to-emerald-400 hover:from-sky-300 hover:to-emerald-300 text-slate-950 font-black py-2.5 px-3 rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-md text-xs cursor-pointer active:scale-95"
              >
                <span class="hidden sm:inline">Ver Planes & Precios</span><span class="sm:hidden">Ver Planes</span>
                <span>→</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- 3. Selección de Ofertas 2: 🎁 Super Combos Promocionales -->
      <div class="space-y-4">
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-gradient-to-r from-purple-950/40 via-slate-900 to-slate-950 p-4 sm:p-5 rounded-2xl border border-pink-500/30 shadow-lg">
          <div class="flex items-center gap-3">
            <span class="text-3xl">🎁</span>
            <div>
              <div class="flex items-center gap-2">
                <span class="text-[10px] font-black uppercase tracking-wider bg-pink-500/20 text-pink-300 px-2 py-0.5 rounded border border-pink-500/30">
                  Máximo Ahorro
                </span>
                <h3 class="text-lg sm:text-xl font-black text-white">Super Combos Promocionales</h3>
              </div>
              <p class="text-xs text-slate-300 mt-0.5">Combina múltiples plataformas en un solo pago con hasta 35% de descuento directo.</p>
            </div>
          </div>
          <RouterLink 
            :to="getSectionLink('combos')" 
            class="px-4 py-2.5 rounded-xl bg-pink-500/20 hover:bg-pink-500 text-pink-300 hover:text-white font-black text-xs border border-pink-500/40 transition-all flex items-center gap-1.5 shadow-sm group shrink-0 cursor-pointer"
          >
            <span>Ver todos los combos en oferta</span>
            <span class="group-hover:translate-x-1 transition-transform">→</span>
          </RouterLink>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-6">
          <div 
            v-for="pkg in homeFeaturedPackages" 
            :key="pkg.id"
            :id="'combo-' + (pkg.id || pkg.sku)"
            :class="['glass-panel rounded-2xl sm:rounded-3xl p-4 sm:p-6 border flex flex-col justify-between relative group hover:shadow-2xl hover:shadow-pink-500/10 transition-all duration-300', highlightedPackageId === String(pkg.id).toLowerCase() || highlightedPackageId === String(pkg.sku || '').toLowerCase() ? 'border-pink-500 shadow-[0_0_35px_rgba(236,72,153,0.35)] ring-2 ring-pink-400 scale-[1.02]' : 'border-white/[0.08] hover:border-pink-500/40']"
          >
            <div class="space-y-4">
              <!-- Banner ajustado visible por defecto en combos -->
              <div class="relative -mx-4 -mt-4 sm:-mx-6 sm:-mt-6 mb-3 aspect-[16/9] rounded-t-2xl sm:rounded-t-3xl overflow-hidden bg-slate-950 border-b border-pink-500/20">
                <img :src="pkg.image || '/flyers/combos/combo-default.jpg'" alt="" aria-hidden="true" class="absolute inset-0 w-full h-full object-cover blur-md opacity-30 scale-110 pointer-events-none" loading="lazy" />
                <img :src="pkg.image || '/flyers/combos/combo-default.jpg'" :alt="pkg.title" class="relative z-10 w-full h-full object-contain transition-transform duration-500 group-hover:scale-[1.03]" loading="lazy" />
                <div class="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-slate-950/90 to-transparent z-10 pointer-events-none"></div>
                <div class="absolute top-3 left-3 z-20">
                  <span class="text-[10px] font-black uppercase tracking-wider bg-gradient-to-r from-pink-500 to-rose-500 text-white px-3 py-1 rounded-full shadow-lg">
                    {{ pkg.badge || '🔥 OFERTA' }}
                  </span>
                </div>
                <div class="absolute top-3 right-3 z-20 flex items-center gap-1.5">
                  <span class="text-[10px] font-bold text-emerald-300 bg-slate-950/90 backdrop-blur-md px-2 py-0.5 rounded-full border border-emerald-500/40 shadow">
                    ⏱️ {{ getComboDurationDisplay(pkg) }} Días
                  </span>
                  <span class="text-[10px] font-bold text-sky-300 bg-slate-950/90 backdrop-blur-md px-2.5 py-0.5 rounded-full border border-sky-500/40 shadow font-mono">
                    📱 {{ getComboDevicesDisplay(pkg) }}
                  </span>
                </div>
              </div>

              <div>
                <h4 class="text-lg font-black text-white group-hover:text-pink-300 transition-colors leading-tight">
                  {{ pkg.title }}
                </h4>
                <p class="text-xs text-slate-400 mt-1.5 leading-relaxed line-clamp-2">
                  {{ pkg.description }}
                </p>
              </div>

              <!-- Cuentas Incluidas -->
              <div class="bg-slate-950/80 p-3 rounded-2xl border border-slate-800/80 space-y-1.5">
                <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Cuentas Incluidas:</span>
                <div 
                  v-for="(srv, sIdx) in (getSelectedComboOption(pkg)?.services || pkg.services)" 
                  :key="sIdx"
                  class="flex items-center justify-between text-xs bg-slate-900/60 px-2.5 py-1.5 rounded-xl border border-slate-800/60"
                >
                  <div class="flex items-center gap-2">
                    <span>{{ (srv.itemKind === 'gaming' || srv.gameId) ? '🎮' : srv.platform === 'Netflix' ? '🍿' : srv.platform === 'Netflix Perfil Extra' ? '⭐' : srv.platform === 'Spotify' ? '🎧' : srv.platform === 'Max' ? '🎬' : srv.platform === 'Disney+' ? '✨' : srv.platform === 'IPTV' ? '📺' : '🎬' }}</span>
                    <strong class="text-white">{{ srv.platform }}</strong>
                    <span class="text-[10px] text-pink-300 font-mono">({{ srv.planLabel }})</span>
                  </div>
                  <span class="text-xs font-mono font-bold text-slate-300">
                    ${{ Number(srv.regularPrice || 0).toLocaleString('es-AR') }}
                  </span>
                </div>
              </div>

              <!-- Opciones Seleccionables del Combo -->
              <div v-if="getComboActiveOptions(pkg).length > 0" class="bg-slate-950/85 p-2.5 rounded-2xl border border-pink-500/25 space-y-1.5">
                <span class="text-[10px] font-black uppercase tracking-wider text-pink-300 flex items-center gap-1">
                  <span>🎛️</span> Elegí tu opción:
                </span>
                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="opt in getComboActiveOptions(pkg)"
                    :key="opt.id"
                    type="button"
                    @click.stop="selectComboOption(pkg.id, opt.id)"
                    :class="[
                      'px-2.5 py-1.5 rounded-xl text-[10px] font-black border transition cursor-pointer flex items-center gap-1.5',
                      getSelectedComboOption(pkg)?.id === opt.id
                        ? 'bg-gradient-to-r from-pink-500 to-purple-500 text-white border-pink-300 shadow'
                        : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-pink-400/50 hover:text-white'
                    ]"
                  >
                    <span>{{ opt.label }}</span>
                    <span class="font-mono opacity-90">${{ Number(opt.promoPrice || 0).toLocaleString('es-AR') }}</span>
                  </button>
                </div>
              </div>

              <!-- Beneficios / Highlights si están definidos -->
              <div v-if="pkg.highlights && pkg.highlights.length" class="space-y-1 py-1">
                <div 
                  v-for="(hl, hIdx) in pkg.highlights.slice(0, 3)" 
                  :key="hIdx"
                  class="flex items-center gap-2 text-xs text-slate-300"
                >
                  <span class="text-emerald-400 font-bold shrink-0">✓</span>
                  <span class="truncate">{{ hl }}</span>
                </div>
              </div>

              <!-- Notas de Entrega / Garantía si existen -->
              <div v-if="pkg.notes || pkg.deliveryBadge" class="flex items-center justify-between text-[11px] bg-slate-950/60 px-3 py-1.5 rounded-xl border border-slate-800/60 text-slate-400">
                <span v-if="pkg.deliveryBadge" class="text-emerald-400 font-mono font-bold">{{ pkg.deliveryBadge }}</span>
                <span v-if="pkg.notes" class="text-slate-400 truncate">{{ pkg.notes }}</span>
              </div>

              <!-- Precio y Descuento -->
              <div class="bg-gradient-to-r from-slate-950 to-pink-950/30 p-3 rounded-2xl border border-pink-500/25 flex justify-between items-center">
                <div>
                  <span class="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Precio Promo Venta</span>
                  <div class="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-pink-400 via-rose-300 to-amber-300 font-mono">
                    ${{ getComboPromoPrice(pkg).toLocaleString('es-AR') }} <span class="text-xs font-bold text-slate-400">ARS</span>
                  </div>
                  <span v-if="getComboOrigPrice(pkg) > getComboPromoPrice(pkg)" class="text-[10px] text-slate-400 line-through block font-mono">
                    Precio Lista (Antes): ${{ getComboOrigPrice(pkg).toLocaleString('es-AR') }} ARS
                  </span>
                </div>
                <div v-if="getComboOrigPrice(pkg) > getComboPromoPrice(pkg)" class="bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-black px-2.5 py-1.5 rounded-xl text-center">
                  <span class="text-[9px] uppercase font-bold block text-emerald-400">Ahorro</span>
                  <span class="text-sm font-black">-{{ getComboDiscountPct(pkg) }}%</span>
                </div>
              </div>
            </div>

            <div class="space-y-2 pt-3">
              <button 
                @click="addPackageToCart(pkg)" 
                class="w-full bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-400 hover:to-pink-400 text-white font-black py-2.5 px-4 rounded-xl transition-all shadow-lg shadow-pink-500/20 flex items-center justify-center gap-2 cursor-pointer active:scale-95 text-xs sm:text-sm"
              >
                <span>+ Agregar {{ getSelectedComboOption(pkg) ? 'Opción Elegida' : 'Combo al Pedido' }}</span>
              </button>
              <div class="grid grid-cols-2 gap-2">
                <button 
                  @click="openSharePlaqueForPackage(pkg)"
                  class="bg-gradient-to-r from-purple-600/30 via-pink-600/25 to-indigo-600/30 hover:from-purple-600/50 hover:to-indigo-600/50 text-pink-200 hover:text-white text-xs font-black py-2.5 px-3 rounded-xl transition-all border border-pink-400/40 hover:border-pink-300 flex items-center justify-center gap-1.5 cursor-pointer shadow active:scale-95 group/btn"
                  title="Generar placa HD para compartir en redes"
                >
                  <span class="text-sm group-hover/btn:scale-125 transition-transform">📲</span>
                  <span>Compartir Placa</span>
                </button>
                <button 
                  @click="sharePackageWhatsApp(pkg)"
                  class="bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-300 hover:text-white text-xs font-black py-2.5 px-3 rounded-xl border border-emerald-400/40 hover:border-emerald-300 transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow active:scale-95"
                  title="Compartir combo directo a WhatsApp"
                >
                  <span class="text-sm">💬</span>
                  <span>WhatsApp</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 3.5 Selección de Ofertas: 🎮 Videojuegos Digitales Oficiales PS5, PS4 & PS3 -->
      <div v-if="isGamingNavVisible && (adminStore.processedGamingProducts || []).length > 0" class="space-y-4">
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-gradient-to-r from-indigo-950/40 via-slate-900 to-slate-950 p-4 sm:p-5 rounded-2xl border border-indigo-500/30 shadow-lg">
          <div class="flex items-center gap-3">
            <span class="text-3xl">🎮</span>
            <div>
              <div class="flex items-center gap-2">
                <span class="text-[10px] font-black uppercase tracking-wider bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded border border-indigo-500/30">
                  Cuentas & Licencias PSN
                </span>
                <h3 class="text-lg sm:text-xl font-black text-white">Videojuegos Digitales PS5, PS4 & PS3</h3>
              </div>
              <p class="text-xs text-slate-300 mt-0.5">Cuentas Primarias y Secundarias originales con activación directa en tu consola.</p>
            </div>
          </div>
          <RouterLink
            :to="getSectionLink('juegos')"
            class="px-4 py-2.5 rounded-xl bg-indigo-500/20 hover:bg-indigo-500 text-indigo-300 hover:text-white font-black text-xs border border-indigo-500/40 transition-all flex items-center gap-1.5 shadow-sm group shrink-0 cursor-pointer"
          >
            <span>Explorar {{ (adminStore.totalGamingProductsCount || 15328).toLocaleString('es-AR') }} Juegos</span>
            <span class="group-hover:translate-x-1 transition-transform">→</span>
          </RouterLink>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
          <div
            v-for="game in homeFeaturedGaming"
            :key="game.id"
            @click="openGamingDetail(game)"
            class="glass-panel glass-panel-hover rounded-2xl overflow-hidden transition-all cursor-pointer group flex flex-col justify-between shadow-lg"
          >
            <div>
              <div class="relative h-36 sm:h-44 bg-slate-950 overflow-hidden flex items-center justify-center">
                <img :src="game.image" aria-hidden="true" loading="lazy" class="absolute inset-0 w-full h-full object-cover blur-md scale-125 opacity-40 brightness-75 pointer-events-none select-none" @error="(e) => e.target.style.display = 'none'">
                <img :src="game.image" :alt="game.title" loading="lazy" class="relative z-[1] w-full h-full object-contain p-2 drop-shadow-[0_8px_16px_rgba(0,0,0,0.8)] group-hover:scale-105 transition-transform duration-500" @error="(e) => e.target.src = 'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?w=800&auto=format&fit=crop&q=80'">
                <span class="absolute top-2 left-2 z-10 bg-indigo-600 text-white text-[9px] font-black px-2 py-0.5 rounded-full font-mono shadow">{{ game.platform }}</span>
              </div>
              <div class="p-3.5 space-y-1">
                <h4 class="font-black text-white text-xs sm:text-sm line-clamp-1 group-hover:text-indigo-300 transition">{{ game.title }}</h4>
                <span class="text-[10px] text-slate-400 block">{{ game.category }}</span>
              </div>
            </div>
            <div class="px-3.5 pb-3.5 pt-2 flex items-center justify-between border-t border-slate-800/80">
              <span class="text-[10px] text-slate-400">Desde:</span>
              <strong class="text-xs sm:text-sm font-black text-indigo-300 font-mono">${{ (game.effectiveSecondaryPrice || game.effectivePrimaryPrice || 0).toLocaleString() }} ARS</strong>
            </div>
          </div>
        </div>
      </div>

      <!-- 4. Selección de Ofertas 3: ⚡ Ofertas Seleccionadas en Tecnología & Bazar -->
      <div v-if="isPhysicalNavVisible" class="space-y-4">
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-gradient-to-r from-amber-950/40 via-slate-900 to-slate-950 p-4 sm:p-5 rounded-2xl border border-amber-500/30 shadow-lg">
          <div class="flex items-center gap-3">
            <span class="text-3xl">⚡</span>
            <div>
              <div class="flex items-center gap-2">
                <span class="text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded border border-amber-500/30">
                  Liquidación & Ofertas Flash
                </span>
                <h3 class="text-lg sm:text-xl font-black text-white">Ofertas Seleccionadas en Tecnología & Físicos</h3>
              </div>
              <p class="text-xs text-slate-300 mt-0.5">Top 8 productos con descuento o Envío Gratis. Consulta el catálogo completo en Tienda.</p>
            </div>
          </div>
          <RouterLink 
            :to="getSectionLink('tienda')" 
            class="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs transition-all flex items-center gap-1.5 shadow-sm group shrink-0 cursor-pointer"
          >
            <span>Explorar catálogo completo ({{ adminStore.physicalProducts.length }} productos)</span>
            <span class="group-hover:translate-x-1 transition-transform">→</span>
          </RouterLink>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-5">
          <div 
            v-for="item in homeFeaturedPhysicalDeals" 
            :key="item.id" 
            class="bg-slate-900/80 rounded-xl sm:rounded-2xl border border-white/[0.08] overflow-hidden flex flex-col justify-between hover:border-amber-400/40 hover:-translate-y-1 transition-all duration-300 shadow-lg group relative"
          >
            <div v-if="item.priceNumeric >= 40000" class="absolute top-2 left-2 sm:top-3 sm:left-3 bg-emerald-500 text-slate-950 text-[8px] sm:text-[10px] font-black px-1.5 sm:px-2 py-0.5 rounded-full shadow-md z-10">
              ENVÍO GRATIS
            </div>
            <div v-if="item.hasDiscount && item.discountPercentage > 0" class="absolute top-2 right-2 sm:top-3 sm:right-3 bg-red-600 text-white text-[8px] sm:text-[10px] font-black px-1.5 sm:px-2 py-0.5 rounded-full shadow-md z-10 flex items-center gap-0.5">
              <span>🔥</span> {{ item.discountPercentage }}% OFF
            </div>

            <!-- Imagen -->
            <div class="w-full p-2 sm:p-2.5 pb-0 cursor-pointer" @click="openPhysicalModal(item)">
              <div class="w-full h-36 sm:h-48 rounded-xl bg-gradient-to-br from-white via-slate-50 to-slate-100 border border-white/20 shadow-inner flex items-center justify-center p-2.5 sm:p-3.5 overflow-hidden relative group-hover:shadow-amber-500/10 transition-all">
                <img 
                  :src="item.image" 
                  :alt="item.name" 
                  class="max-h-full max-w-full object-contain drop-shadow-sm group-hover:scale-105 transition-transform duration-300"
                  loading="lazy"
                >
              </div>
            </div>

            <!-- Contenido -->
            <div class="p-2.5 sm:p-4 flex flex-col flex-1 justify-between space-y-2 sm:space-y-3">
              <div>
                <div class="flex flex-wrap items-center gap-1 mb-1.5">
                  <span class="text-[9px] font-bold px-1.5 py-0.5 rounded" :class="(item.stock || 0) > 10 ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30' : 'bg-amber-500/10 text-amber-400 border border-amber-500/30'">
                    Stock: {{ item.stock || 0 }} un.
                  </span>
                  <span v-if="item.variables && item.variables.length > 1" class="text-[9px] font-semibold text-sky-300 bg-sky-950/60 border border-sky-800/60 px-1.5 py-0.5 rounded">
                    {{ item.variables.length }} opciones
                  </span>
                </div>

                <h4 class="font-bold text-white text-[11px] sm:text-sm line-clamp-2 leading-snug cursor-pointer hover:text-amber-300 transition-colors" @click="openPhysicalModal(item)">
                  {{ item.name }}
                </h4>
                <button 
                  type="button"
                  @click.stop="openPhysicalModal(item)"
                  class="text-[10px] sm:text-[11px] font-semibold text-amber-400/90 hover:text-amber-300 mt-1 flex items-center gap-1 cursor-pointer hover:underline"
                >
                  <span>📋</span>
                  <span>Ver Ficha Técnica</span>
                </button>
              </div>

              <div class="pt-1.5 sm:pt-2 border-t border-slate-800">
                <div class="flex flex-col mb-2">
                  <div class="flex items-center justify-between">
                    <span class="text-[9px] sm:text-xs text-slate-400">Oferta:</span>
                    <span class="text-xs sm:text-lg font-black text-amber-400 font-mono">{{ item.price }}</span>
                  </div>
                  <div v-if="item.hasDiscount && item.originalPrice" class="flex items-center justify-between text-[10px] sm:text-xs text-slate-400">
                    <span class="text-[9px] text-slate-500">Real de Lista:</span>
                    <span class="line-through text-slate-400 font-mono">{{ item.originalPrice }}</span>
                  </div>
                </div>

                <div class="flex gap-1.5">
                  <button 
                    type="button"
                    @click.stop="addPhysicalToCart(item, 1)" 
                    class="flex-1 bg-amber-400 hover:bg-amber-300 text-slate-950 font-black py-2 px-2.5 rounded-xl transition text-[11px] sm:text-xs flex items-center justify-center gap-1 cursor-pointer shadow-md active:scale-95"
                  >
                    <span>🛒</span>
                    <span>Añadir</span>
                  </button>
                  <button 
                    type="button"
                    @click.stop="openSharePlaqueForPhysical(item)"
                    class="px-3 py-2 rounded-xl bg-gradient-to-r from-indigo-600/30 via-purple-600/25 to-pink-600/30 hover:from-indigo-600/50 hover:to-pink-600/50 text-indigo-200 hover:text-white border border-indigo-400/40 hover:border-indigo-300 font-bold text-xs transition flex items-center justify-center gap-1 cursor-pointer active:scale-95"
                    title="Compartir en placa con logo"
                  >
                    <span>📤</span>
                    <span class="hidden sm:inline font-bold text-[10px]">Compartir</span>
                  </button>
                  <button 
                    type="button"
                    @click.stop="openPhysicalModal(item)"
                    class="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 font-bold text-xs transition cursor-pointer"
                    title="Ver ficha completa"
                  >
                    🔍
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>



      <!-- 4.5 Sorteos Oficiales & Programa de Usuarios Descuento -->
      <GiveawaysSection :reseller-ref="clientForm.selectedResellerId || 'DIRECT'" />

      <!-- ======================================================== -->
      <!-- SECCIÓN 4.8: RESEÑAS DE CLIENTES VERIFICADOS & CONFIANZA -->
      <!-- ======================================================== -->
      <section id="testimonios-clientes" class="glass-panel rounded-3xl p-6 sm:p-9 border border-white/[0.08] shadow-2xl space-y-6">
        <!-- Encabezado de la Sección de Reseñas -->
        <div class="flex flex-col md:flex-row justify-between items-start md:items-end gap-4 border-b border-white/[0.08] pb-5">
          <div class="space-y-1.5 max-w-2xl">
            <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/15 text-amber-300 text-xs font-black uppercase tracking-wider border border-amber-500/30">
              <span>⭐️</span>
              <span>Opiniones Reales &amp; Compra Verificada</span>
            </div>
            <h3 class="text-2xl sm:text-3xl font-black text-white tracking-tight">
              La Confianza de Quienes Ya Disfrutan StreamePro
            </h3>
            <p class="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Reseñas auténticas de clientes en toda Argentina sobre suscripciones 4K, cuentas de videojuegos PS5/PS4, combos de ahorro e internet ilimitado.
            </p>
          </div>

          <!-- Botones de Acción: Dejar Reseña & WhatsApp -->
          <div class="flex items-center gap-2 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              @click="showAddReviewModal = true"
              class="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-amber-500/20 transition active:scale-95 cursor-pointer flex-1 sm:flex-initial"
            >
              <span>✍️</span>
              <span>Dejar mi Opinión</span>
            </button>
            <a
              :href="getWhatsAppContactUrl('¡Hola! Me gustaría hacer una consulta antes de comprar.')"
              target="_blank"
              rel="noopener noreferrer"
              class="px-3.5 py-2.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white text-xs font-bold border border-emerald-500/30 flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <span>💬</span>
              <span class="hidden sm:inline">WhatsApp</span>
            </a>
          </div>
        </div>

        <!-- 4 Tarjetas Métricas de Confianza (KPIs) -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div class="bg-slate-950/80 p-3.5 rounded-2xl border border-white/[0.06] text-center space-y-1">
            <div class="text-amber-400 text-base sm:text-lg">★★★★★</div>
            <div class="text-xl sm:text-2xl font-black font-mono text-white">{{ TRUST_METRICS.averageRating }} / 5.0</div>
            <div class="text-[10px] sm:text-xs text-slate-400 font-medium">Calificación Promedio</div>
          </div>
          <div class="bg-slate-950/80 p-3.5 rounded-2xl border border-white/[0.06] text-center space-y-1">
            <div class="text-emerald-400 text-base sm:text-lg">⚡</div>
            <div class="text-xl sm:text-2xl font-black font-mono text-white">&lt; {{ TRUST_METRICS.avgDeliveryMinutes }} min</div>
            <div class="text-[10px] sm:text-xs text-slate-400 font-medium">Tiempo Medio de Entrega</div>
          </div>
          <div class="bg-slate-950/80 p-3.5 rounded-2xl border border-white/[0.06] text-center space-y-1">
            <div class="text-pink-400 text-base sm:text-lg">🛡️</div>
            <div class="text-xl sm:text-2xl font-black font-mono text-white">{{ TRUST_METRICS.satisfactionGuaranteePct }}%</div>
            <div class="text-[10px] sm:text-xs text-slate-400 font-medium">Garantía de Reposición</div>
          </div>
          <div class="bg-slate-950/80 p-3.5 rounded-2xl border border-white/[0.06] text-center space-y-1">
            <div class="text-sky-400 text-base sm:text-lg">🇦🇷</div>
            <div class="text-xl sm:text-2xl font-black font-mono text-white">+{{ TRUST_METRICS.totalSatisfiedClients.toLocaleString() }}</div>
            <div class="text-[10px] sm:text-xs text-slate-400 font-medium">Clientes Satisfechos</div>
          </div>
        </div>

        <!-- Pestañas Filtro por Campo Ofrecido -->
        <div class="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            @click="selectedReviewCategory = 'all'"
            :class="['px-3 py-1.5 rounded-xl font-bold text-xs transition cursor-pointer flex items-center gap-1.5', selectedReviewCategory === 'all' ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 font-black shadow-md shadow-amber-500/20' : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800']"
          >
            <span>🌟 Todas</span>
            <span class="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-black/20 font-black">{{ customerReviewsSummary.all }}</span>
          </button>
          <button
            type="button"
            @click="selectedReviewCategory = 'streaming'"
            :class="['px-3 py-1.5 rounded-xl font-bold text-xs transition cursor-pointer flex items-center gap-1.5', selectedReviewCategory === 'streaming' ? 'bg-sky-500 text-white font-black shadow-md shadow-sky-500/20' : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800']"
          >
            <span>🎬 Streaming 4K</span>
            <span class="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-black/20 font-black">{{ customerReviewsSummary.streaming }}</span>
          </button>
          <button
            type="button"
            @click="selectedReviewCategory = 'gaming'"
            :class="['px-3 py-1.5 rounded-xl font-bold text-xs transition cursor-pointer flex items-center gap-1.5', selectedReviewCategory === 'gaming' ? 'bg-indigo-500 text-white font-black shadow-md shadow-indigo-500/20' : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800']"
          >
            <span>🎮 Videojuegos PS5/PS4</span>
            <span class="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-black/20 font-black">{{ customerReviewsSummary.gaming }}</span>
          </button>
          <button
            type="button"
            @click="selectedReviewCategory = 'combos'"
            :class="['px-3 py-1.5 rounded-xl font-bold text-xs transition cursor-pointer flex items-center gap-1.5', selectedReviewCategory === 'combos' ? 'bg-pink-500 text-white font-black shadow-md shadow-pink-500/20' : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800']"
          >
            <span>🎁 Combos &amp; Packs</span>
            <span class="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-black/20 font-black">{{ customerReviewsSummary.combos }}</span>
          </button>
          <button
            type="button"
            @click="selectedReviewCategory = 'internet'"
            :class="['px-3 py-1.5 rounded-xl font-bold text-xs transition cursor-pointer flex items-center gap-1.5', selectedReviewCategory === 'internet' ? 'bg-cyan-500 text-white font-black shadow-md shadow-cyan-500/20' : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800']"
          >
            <span>🌐 Internet Ilimitado</span>
            <span class="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-black/20 font-black">{{ customerReviewsSummary.internet }}</span>
          </button>
        </div>

        <!-- Grid de Tarjetas de Reseñas -->
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div
            v-for="rev in filteredCustomerReviews"
            :key="rev.id"
            class="bg-slate-950/70 p-4 sm:p-5 rounded-2xl border border-white/[0.06] hover:border-amber-500/40 transition-all flex flex-col justify-between space-y-3 group hover:shadow-xl hover:shadow-amber-500/5"
          >
            <div class="space-y-3">
              <!-- Top Card: Avatar + Autor + Estrellas -->
              <div class="flex items-start justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  <div :class="['w-9 h-9 rounded-xl bg-gradient-to-br flex items-center justify-center font-black text-xs text-white shadow shrink-0', rev.avatarBg || 'from-sky-500 to-indigo-600']">
                    {{ rev.avatar }}
                  </div>
                  <div class="min-w-0">
                    <div class="text-xs font-black text-white truncate flex items-center gap-1.5">
                      <span>{{ rev.author }}</span>
                      <span class="text-[9px] bg-emerald-500/20 text-emerald-300 font-bold px-1.5 py-0.2 rounded-full border border-emerald-500/30">✓</span>
                    </div>
                    <div class="text-[10px] text-slate-400 truncate">{{ rev.location }}</div>
                  </div>
                </div>

                <div class="text-right shrink-0">
                  <div class="text-amber-400 text-xs">
                    <span v-for="i in rev.rating" :key="i">★</span>
                  </div>
                  <span class="text-[10px] text-slate-400 font-mono">{{ rev.date }}</span>
                </div>
              </div>

              <!-- Badge de Producto Comprado -->
              <div class="inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 max-w-full truncate">
                <span>{{ rev.category === 'streaming' ? '🎬' : rev.category === 'gaming' ? '🎮' : rev.category === 'combos' ? '🎁' : '🌐' }}</span>
                <span class="truncate">{{ rev.product }}</span>
              </div>

              <!-- Título & Comentario de Reseña -->
              <div class="space-y-1">
                <h4 class="text-xs sm:text-sm font-black text-white group-hover:text-amber-300 transition-colors leading-snug">
                  "{{ rev.title }}"
                </h4>
                <p class="text-xs text-slate-300 leading-relaxed font-normal">
                  {{ rev.comment }}
                </p>
              </div>
            </div>

            <!-- Footer de la Reseña: Compra Verificada + Like -->
            <div class="pt-2 border-t border-white/[0.06] flex items-center justify-between text-[10px]">
              <span class="text-emerald-400 font-bold flex items-center gap-1">
                <span>✓</span>
                <span>Compra Verificada por WhatsApp</span>
              </span>
              <button
                type="button"
                @click="handleLikeReview(rev.id)"
                class="flex items-center gap-1 text-slate-400 hover:text-amber-300 transition cursor-pointer font-bold bg-slate-900/60 px-2 py-0.5 rounded border border-slate-800"
                title="Marcar como útil"
              >
                <span>👍</span>
                <span>{{ rev.likes || 0 }}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- 5. Banner de Confianza & SLA Guarantee -->
      <div class="glass-panel rounded-3xl p-6 sm:p-8 border border-white/[0.08] shadow-2xl">
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          <div class="p-4 rounded-2xl bg-slate-900/70 border border-white/[0.06] space-y-2">
            <div class="text-2xl">⏱️</div>
            <h4 class="text-sm font-black text-white">Entrega en 10m a 1h</h4>
            <p class="text-xs text-slate-400 leading-relaxed">Cuentas y pantallas con envío directo a tu WhatsApp y activación veloz.</p>
          </div>
          <div v-if="isPhysicalNavVisible" class="p-4 rounded-2xl bg-slate-900/70 border border-white/[0.06] space-y-2">
            <div class="text-2xl">🚚</div>
            <h4 class="text-sm font-black text-white">Envíos a Todo el País</h4>
            <p class="text-xs text-slate-400 leading-relaxed">Productos físicos con embalaje seguro y despacho con guía oficial.</p>
          </div>
          <div v-else class="p-4 rounded-2xl bg-slate-900/70 border border-white/[0.06] space-y-2">
            <div class="text-2xl">⚡</div>
            <h4 class="text-sm font-black text-white">Activación Oficial</h4>
            <p class="text-xs text-slate-400 leading-relaxed">Perfiles originales, PIN personal y soporte técnico garantizado.</p>
          </div>
          <div class="p-4 rounded-2xl bg-slate-900/70 border border-white/[0.06] space-y-2">
            <div class="text-2xl">🛡️</div>
            <h4 class="text-sm font-black text-white">Garantía SLA 30 Días</h4>
            <p class="text-xs text-slate-400 leading-relaxed">Soporte directo con reposición inmediata ante cualquier inconveniente.</p>
          </div>
          <div class="p-4 rounded-2xl bg-slate-900/70 border border-white/[0.06] space-y-2">
            <div class="text-2xl">💬</div>
            <h4 class="text-sm font-black text-white">Atención por WhatsApp</h4>
            <p class="text-xs text-slate-400 leading-relaxed">Asistencia humana antes de transferir y confirmación del pedido.</p>
          </div>
        </div>
      </div>
    </div>

    <!-- ==================== SECCIÓN 1: SUSCRIPCIONES DIGITALES (PÁGINA DEDICADA) ==================== -->
    <div v-else-if="currentPageSection === 'digital'" id="suscripciones-digitales" class="space-y-6" data-nosnippet="true">
      <!-- Header de Sección Oficial con Filtros por Plataforma -->
      <div class="bg-gradient-to-r from-sky-950/50 via-slate-900 to-slate-950 p-4 sm:p-6 rounded-3xl border border-sky-500/30 shadow-xl space-y-4">
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div class="flex items-center gap-3.5">
            <div class="w-12 h-12 rounded-2xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-2xl shadow-inner shrink-0">
              🎬
            </div>
            <div>
              <h3 class="text-lg sm:text-xl font-black text-white flex items-center gap-2">
                <span>Suscripciones Digitales & Pantallas 4K</span>
                <span class="hidden sm:inline text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                  OFICIAL STREAMEPRO
                </span>
              </h3>
              <p class="text-xs text-slate-300 mt-0.5">Max, Disney+, Netflix, Prime Video, Spotify, YouTube, IPTV y herramientas digitales con activación oficial, PIN exclusivo y garantía inmediata.</p>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <RouterLink
              :to="getSectionLink('combos')"
              class="text-xs font-black bg-gradient-to-r from-purple-500/25 to-pink-500/25 hover:from-purple-500/40 hover:to-pink-500/40 text-pink-200 border border-pink-500/40 px-3.5 py-1.5 rounded-xl flex items-center gap-1.5 shadow-sm transition"
            >
              <span>🎁</span>
              <span>Ver Combos ({{ adminStore.packages.filter(p => p.active).length }}) →</span>
            </RouterLink>
            <span class="text-xs font-mono font-bold bg-sky-500/20 text-sky-300 border border-sky-500/30 px-3.5 py-1.5 rounded-xl flex items-center gap-2 shadow-sm">
              <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>{{ filteredProducts.length }} Disponibles</span>
            </span>
          </div>
        </div>

        <!-- Chips Interactivos de Plataformas Digitales -->
        <div class="pt-3 border-t border-white/[0.08] flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 text-xs font-bold">
          <span class="text-[11px] text-slate-400 font-semibold uppercase tracking-wider shrink-0 mr-1 flex items-center gap-1">
            <span>🔍</span> Filtrar:
          </span>
          <button 
            type="button"
            @click="digitalPlatformFilter = 'All'"
            :class="[
              'px-3 py-1.5 rounded-xl transition-all shrink-0 cursor-pointer text-xs flex items-center gap-1.5',
              digitalPlatformFilter === 'All' 
                ? 'bg-sky-400 text-slate-950 font-black shadow-md shadow-sky-400/20' 
                : 'bg-slate-900 text-slate-300 hover:text-white border border-white/10 hover:bg-slate-800'
            ]"
          >
            <span>🌟</span>
            <span>Todas</span>
            <span class="ml-1 text-[10px] font-mono opacity-80">({{ products.length }})</span>
          </button>
          <button 
            v-for="plat in products.map(p => p.platform)" 
            :key="plat"
            type="button"
            @click="digitalPlatformFilter = digitalPlatformFilter === plat ? 'All' : plat"
            :class="[
              'px-3 py-1.5 rounded-xl transition-all shrink-0 cursor-pointer text-xs flex items-center gap-1.5',
              digitalPlatformFilter === plat 
                ? 'bg-sky-500 text-slate-950 font-black shadow-md shadow-sky-500/25' 
                : 'bg-slate-900 text-slate-300 hover:text-white border border-white/10 hover:bg-slate-800'
            ]"
          >
            <span>{{ plat === 'Netflix' ? '🍿' : plat === 'Netflix Perfil Extra' ? '⭐' : plat === 'Spotify' ? '🎧' : plat === 'Max' ? '🎬' : (plat === 'Disney+' || plat === 'Disney+ (Copia)') ? '✨' : plat === 'IPTV' ? '📺' : plat === 'Prime Video' ? '📦' : plat === 'YouTube Premium' ? '▶️' : plat === 'Canva Pro' ? '🎨' : plat === 'ChatGPT Plus' ? '🤖' : plat === 'Crunchyroll' ? '🍥' : plat === 'CapCut Pro' ? '✂️' : plat === 'Paramount+' ? '⛰️' : plat === 'Pornhub' ? '🔞' : '🎬' }}</span>
            <span>{{ plat === 'Disney+ (Copia)' ? (adminStore.pricingCatalog?.[plat]?.name || 'Disney+ Standar') : plat }}</span>
          </button>
        </div>
      </div>

      <!-- Barra de Búsqueda y Filtración Multi-Criterio -->
      <div class="space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <!-- Campo 1: Búsqueda por Texto -->
          <div class="relative bg-slate-900/80 border border-white/[0.08] rounded-2xl flex items-center shadow-md">
            <svg class="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path></svg>
            <input 
              v-model="searchQuery" 
              type="text" 
              placeholder="Buscar servicio, 4k, pin..." 
              class="w-full bg-transparent border-none py-2.5 pl-10 pr-8 text-white focus:outline-none focus:ring-0 text-xs font-medium placeholder:text-slate-500"
            />
            <button v-if="searchQuery" @click="searchQuery = ''" class="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs bg-slate-800 px-1.5 py-0.5 rounded cursor-pointer">✕</button>
          </div>

          <!-- Campo 2: Selector de Categoría -->
          <div class="bg-slate-900/80 border border-white/[0.08] rounded-2xl flex items-center px-3 shadow-md">
            <span class="text-xs text-slate-400 mr-2">📂</span>
            <select v-model="selectedCategory" class="w-full bg-transparent border-none py-2.5 text-white focus:outline-none cursor-pointer text-xs font-semibold">
              <option value="All" class="bg-slate-900">Categoría: Todas</option>
              <option value="Streaming" class="bg-slate-900">🎬 Series & Películas</option>
              <option value="Musica" class="bg-slate-900">🎧 Música & Audio</option>
              <option value="IPTV" class="bg-slate-900">📺 Televisión IPTV</option>
            </select>
          </div>

          <!-- Campo 3: Selector de Modalidad (Perfil vs Cuenta Completa) -->
          <div class="bg-slate-900/80 border border-white/[0.08] rounded-2xl flex items-center px-3 shadow-md">
            <span class="text-xs text-slate-400 mr-2">👥</span>
            <select v-model="digitalPlanTypeFilter" class="w-full bg-transparent border-none py-2.5 text-white focus:outline-none cursor-pointer text-xs font-semibold">
              <option value="all" class="bg-slate-900">Modalidad: Todas</option>
              <option value="perfil" class="bg-slate-900">👤 Perfil con PIN (Económico)</option>
              <option value="cuenta_completa" class="bg-slate-900">🏠 Cuenta Completa Familiar</option>
            </select>
          </div>

          <!-- Campo 4: Selector de Ordenamiento -->
          <div class="bg-slate-900/80 border border-white/[0.08] rounded-2xl flex items-center px-3 shadow-md">
            <span class="text-xs text-slate-400 mr-2">⇅</span>
            <select v-model="digitalSortBy" class="w-full bg-transparent border-none py-2.5 text-white focus:outline-none cursor-pointer text-xs font-semibold">
              <option value="recommended" class="bg-slate-900">⭐ Más Recomendados</option>
              <option value="price_asc" class="bg-slate-900">🟢 Menor Precio</option>
              <option value="price_desc" class="bg-slate-900">💎 Mayor Precio</option>
              <option value="name_asc" class="bg-slate-900">🔤 Nombre (A - Z)</option>
            </select>
          </div>
        </div>

        <!-- Fila de Acciones Rápidas: Toggle de Stock Inmediato y Estado de Filtros -->
        <div class="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div class="flex items-center gap-2">
            <!-- Toggle de Stock Inmediato -->
            <button 
              type="button" 
              @click="digitalOnlyInStock = !digitalOnlyInStock"
              :class="[
                'px-3.5 py-1.5 rounded-xl border text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm',
                digitalOnlyInStock 
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50 shadow-emerald-500/20' 
                  : 'bg-slate-900 text-slate-400 border-white/10 hover:text-white hover:bg-slate-800'
              ]"
            >
              <span class="w-2 h-2 rounded-full" :class="digitalOnlyInStock ? 'bg-emerald-400 animate-ping' : 'bg-slate-500'"></span>
              <span>🟢 Solo Stock Inmediato (10-15m)</span>
            </button>

            <!-- Botón Limpiar Filtros -->
            <button 
              v-if="hasActiveDigitalFilters" 
              type="button" 
              @click="resetDigitalFilters"
              class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-rose-950/60 text-slate-300 hover:text-rose-300 border border-slate-700 hover:border-rose-500/40 text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
            >
              <span>↺</span>
              <span>Limpiar filtros</span>
            </button>
          </div>

          <div class="flex items-center gap-2 text-xs text-slate-400 font-medium">
            <span>Mostrando <span class="font-bold text-white font-mono">{{ filteredProducts.length }}</span> de <span class="font-bold text-sky-400 font-mono">{{ products.length }}</span> plataformas</span>
            <RouterLink 
              :to="getSectionLink('combos')" 
              class="hidden sm:inline-flex items-center gap-1 text-pink-400 hover:text-pink-300 font-bold ml-2 transition"
            >
              <span>🎁 Ver Combos</span>
              <span>→</span>
            </RouterLink>
          </div>
        </div>

        <!-- Badges de Filtros Activos (si hay alguno aplicado) -->
        <div v-if="hasActiveDigitalFilters" class="flex flex-wrap items-center gap-1.5 text-[11px] pt-1">
          <span class="text-slate-500 text-[10px] uppercase font-bold tracking-wider mr-1">Activos:</span>
          <span v-if="searchQuery" class="bg-sky-500/15 text-sky-300 border border-sky-500/30 px-2.5 py-0.5 rounded-lg flex items-center gap-1">
            <span>Búsqueda: "{{ searchQuery }}"</span>
            <button @click="searchQuery = ''" class="hover:text-white font-bold ml-0.5">✕</button>
          </span>
          <span v-if="digitalPlatformFilter !== 'All'" class="bg-sky-500/15 text-sky-300 border border-sky-500/30 px-2.5 py-0.5 rounded-lg flex items-center gap-1">
            <span>Plataforma: {{ digitalPlatformFilter }}</span>
            <button @click="digitalPlatformFilter = 'All'" class="hover:text-white font-bold ml-0.5">✕</button>
          </span>
          <span v-if="selectedCategory !== 'All'" class="bg-sky-500/15 text-sky-300 border border-sky-500/30 px-2.5 py-0.5 rounded-lg flex items-center gap-1">
            <span>Categoría: {{ selectedCategory }}</span>
            <button @click="selectedCategory = 'All'" class="hover:text-white font-bold ml-0.5">✕</button>
          </span>
          <span v-if="digitalPlanTypeFilter !== 'all'" class="bg-sky-500/15 text-sky-300 border border-sky-500/30 px-2.5 py-0.5 rounded-lg flex items-center gap-1">
            <span>{{ digitalPlanTypeFilter === 'perfil' ? '👤 Solo Perfil con PIN' : '🏠 Solo Cuenta Completa' }}</span>
            <button @click="digitalPlanTypeFilter = 'all'" class="hover:text-white font-bold ml-0.5">✕</button>
          </span>
          <span v-if="digitalOnlyInStock" class="bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 px-2.5 py-0.5 rounded-lg flex items-center gap-1">
            <span>🟢 Stock Inmediato</span>
            <button @click="digitalOnlyInStock = false" class="hover:text-white font-bold ml-0.5">✕</button>
          </span>
        </div>
      </div>

      <!-- Estado Vacío Cuando No Hay Coincidencias -->
      <div v-if="filteredProducts.length === 0" class="bg-slate-900/60 border border-slate-800 rounded-3xl p-8 sm:p-12 text-center space-y-4">
        <div class="text-4xl sm:text-5xl">🔍</div>
        <div class="max-w-md mx-auto space-y-1.5">
          <h4 class="text-lg font-bold text-white">No encontramos plataformas con los filtros seleccionados</h4>
          <p class="text-xs text-slate-400">Intenta buscar por otro término o restablece los filtros para ver todo el catálogo disponible con entrega inmediata.</p>
        </div>
        <button 
          type="button" 
          @click="resetDigitalFilters" 
          class="px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-400 to-emerald-400 hover:from-sky-300 hover:to-emerald-300 text-slate-950 font-black text-xs transition shadow-md cursor-pointer"
        >
          ↺ Ver Catálogo Completo
        </button>
      </div>

      <!-- Catálogo de Suscripciones Oficiales 4K (Tarjetas Optimizadas) -->
      <div v-else class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-6">
        <div 
          v-for="product in paginatedDigitalProducts" 
          :key="product.id" 
          @click="openConfig(product)"
          :class="[
            'rounded-3xl p-5 sm:p-6 border flex flex-col justify-between relative overflow-hidden transition-all duration-300 group shadow-lg bg-[#060d1f] cursor-pointer hover:-translate-y-1',
            getStreamingMeta(product.platform).borderClass,
            getStreamingMeta(product.platform).accentGlow
          ]"
        >
          <!-- Top brand subtle glowing accent line -->
          <div class="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r opacity-70 group-hover:opacity-100 transition-opacity" :class="getStreamingMeta(product.platform).badgeClass"></div>

          <!-- Ambient Glow -->
          <div class="absolute -top-12 -right-12 w-36 h-36 rounded-full blur-3xl opacity-20 group-hover:opacity-40 transition-opacity pointer-events-none bg-sky-400"></div>

          <div class="space-y-3.5">
            <!-- Cabecera de Marca: Logo SVG, Badge Calidad 4K y SLA con punto verde activo -->
            <div class="flex items-start justify-between gap-2.5">
              <div class="flex items-center gap-3 min-w-0">
                <div 
                  class="w-12 h-12 rounded-2xl flex items-center justify-center bg-slate-950/90 border border-white/10 shadow-inner shrink-0 group-hover:scale-105 transition-transform overflow-hidden"
                >
                  <img 
                    v-if="adminStore.pricingCatalog?.[product.platform]?.imageUrl || product.imageUrl" 
                    :src="adminStore.pricingCatalog?.[product.platform]?.imageUrl || product.imageUrl" 
                    alt="" 
                    data-nosnippet="true" 
                    rel="nofollow" 
                    loading="lazy" 
                    class="w-full h-full object-cover rounded-xl"
                  />
                  <div v-else class="w-full h-full flex items-center justify-center" v-html="getStreamingMeta(product.platform).iconSvg"></div>
                </div>
                <div class="min-w-0">
                  <span :class="['text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border inline-block mb-1', getStreamingMeta(product.platform).badgeClass]">
                    {{ getStreamingMeta(product.platform).badge }}
                  </span>
                  <h3 class="text-base sm:text-lg font-black text-white group-hover:text-sky-300 transition-colors leading-tight truncate">
                    {{ adminStore.pricingCatalog?.[product.platform]?.name || product.name }}
                  </h3>
                </div>
              </div>
              <span 
                :class="[
                  'text-[9px] font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 font-mono shrink-0',
                  adminStore.getPlatformStock(product.platform).status === 'in_stock' ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' :
                  adminStore.getPlatformStock(product.platform).status === 'low_stock' ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' :
                  'bg-sky-500/15 text-sky-300 border-sky-500/30'
                ]"
              >
                <span class="w-1.5 h-1.5 rounded-full" :class="adminStore.getPlatformStock(product.platform).status === 'in_stock' ? 'bg-emerald-400 animate-pulse' : 'bg-sky-400'"></span>
                <span>{{ adminStore.getPlatformStock(product.platform).status === 'in_stock' ? '🟢 Stock 10-15m' : (adminStore.getPlatformStock(product.platform).status === 'low_stock' ? '🟡 Últimos cupos' : '⏱️ 10m a 1h') }}</span>
              </span>
            </div>

            <!-- Micro-chips de Confianza & Modalidad -->
            <div class="flex flex-wrap items-center gap-1.5 text-[10px] font-medium text-slate-300">
              <span class="bg-slate-900/90 border border-slate-700/60 px-2 py-0.5 rounded-md flex items-center gap-1">
                <span>🔒</span> PIN Privado
              </span>
              <span class="bg-slate-900/90 border border-slate-700/60 px-2 py-0.5 rounded-md flex items-center gap-1">
                <span>🔄</span> Misma Cuenta
              </span>
              <span class="bg-slate-900/90 border border-slate-700/60 px-2 py-0.5 rounded-md flex items-center gap-1">
                <span>🛡️</span> Garantía 30d
              </span>
            </div>
            <!-- Compatibilidad Multi-Dispositivo -->
            <div class="flex items-center gap-2 text-[10px] text-slate-400 font-medium">
              <span class="text-sky-300">📺 Smart TV</span>
              <span>•</span>
              <span class="text-emerald-300">📱 Celular</span>
              <span>•</span>
              <span class="text-purple-300">💻 PC</span>
              <span>•</span>
              <span class="text-amber-300">🎮 Consolas</span>
            </div>

            <!-- Beneficios Clave del Servicio -->
            <div class="space-y-1.5 py-1">
              <div 
                v-for="(hl, hIdx) in (getStreamingMeta(product.platform).highlights || ['Calidad 4K Ultra HD', 'PIN Privado Exclusivo', 'Garantía 30 Días']).slice(0, 3)" 
                :key="hIdx"
                class="flex items-center gap-2 text-xs text-slate-300"
              >
                <span class="text-emerald-400 font-bold shrink-0">✓</span>
                <span class="truncate">{{ hl }}</span>
              </div>
            </div>

            <!-- Bloque Precio de Referencia Oficial AR + Ahorro StreamePro -->
            <div class="flex items-center justify-between gap-2 bg-slate-950/90 rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5 border border-slate-800/80">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-[9px] uppercase font-bold text-slate-400 tracking-wider">
                    Planes desde:
                  </span>
                  <span
                    v-if="getMinStreamingPlanSummary(product).savingsPercent > 0"
                    class="text-[9px] font-black font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                  >
                    -{{ getMinStreamingPlanSummary(product).savingsPercent }}% OFF
                  </span>
                </div>
                <div
                  v-if="getMinStreamingPlanSummary(product).officialFinalPrice > getMinStreamingPrice(product)"
                  class="text-[10px] font-mono text-slate-500 mt-0.5 truncate"
                  :title="getMinStreamingPlanSummary(product).officialTaxLabel"
                >
                  Oficial AR c/ imp.: <span class="line-through">${{ Number(getMinStreamingPlanSummary(product).officialFinalPrice).toLocaleString() }}</span>
                </div>
                <div class="flex items-baseline gap-1 mt-0.5">
                  <span class="text-2xl font-black font-mono text-emerald-400">
                    ${{ getMinStreamingPrice(product).toLocaleString() }}
                  </span>
                  <span class="text-[10px] font-bold text-slate-400 font-mono">ARS/mes</span>
                </div>
                <div
                  v-if="getMinStreamingPlanSummary(product).savingsAmount > 0"
                  class="text-[10px] font-bold text-sky-300 mt-0.5"
                >
                  Ahorrás ${{ Number(getMinStreamingPlanSummary(product).savingsAmount).toLocaleString() }}/mes
                </div>
              </div>
              <div class="text-right space-y-1">
                <span class="text-[10px] font-bold px-2.5 py-1 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30 inline-flex items-center gap-1 font-mono">
                  <span>⚡</span> {{ getStreamingPlansKeys(product).length }} Modalidades
                </span>
                <div class="text-[9px] text-emerald-400 font-mono font-bold flex items-center justify-end gap-1">
                  <span>🛡️</span> Reemplazo Directo
                </div>
              </div>
            </div>
          </div>

          <!-- Botonera de Compra & Acciones -->
          <div class="flex gap-1.5 pt-3 mt-3 border-t border-white/[0.06]">
            <button 
              type="button" 
              @click.stop="openStreamingInfo(product)"
              class="px-3 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-sky-400 hover:text-white border border-slate-700 font-bold text-xs transition-colors shrink-0 cursor-pointer flex items-center gap-1"
              title="Ver detalles y especificaciones técnicas completas"
            >
              <span>ℹ️</span>
              <span class="hidden md:inline text-[11px]">Ficha</span>
            </button>
            <button 
              type="button" 
              @click.stop="openSharePlaqueForStreaming(product)"
              class="px-3 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600/30 via-purple-600/25 to-pink-600/30 hover:from-indigo-600/50 hover:to-pink-600/50 text-indigo-200 hover:text-white border border-indigo-400/40 hover:border-indigo-300 font-bold text-xs transition-all shadow-sm flex items-center justify-center gap-1.5 shrink-0 cursor-pointer active:scale-95 group/share"
              title="Compartir placa con logo para WhatsApp y redes"
            >
              <span class="text-xs group-hover/share:scale-125 transition-transform">📤</span>
              <span class="hidden sm:inline font-bold text-[11px]">Placa</span>
            </button>
            <button 
              type="button" 
              @click.stop="openConfig(product)" 
              class="flex-1 bg-gradient-to-r from-sky-400 to-emerald-400 hover:from-sky-300 hover:to-emerald-300 text-slate-950 font-black py-2.5 px-3 rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-md text-xs cursor-pointer active:scale-95"
            >
              <span class="hidden sm:inline">Ver Planes & Precios</span><span class="sm:hidden">Ver Planes</span>
              <span>→</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Paginación de Suscripciones Digitales -->
      <div v-if="filteredProducts.length > 0" class="pt-4 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
        <div class="flex items-center gap-2 text-slate-400">
          <span>Mostrando</span>
          <span class="font-bold text-white font-mono">{{ ((digitalCurrentPage - 1) * (digitalItemsPerPage === 'all' ? filteredProducts.length : digitalItemsPerPage)) + 1 }} - {{ Math.min(digitalCurrentPage * (digitalItemsPerPage === 'all' ? filteredProducts.length : digitalItemsPerPage), filteredProducts.length) }}</span>
          <span>de</span>
          <span class="font-bold text-sky-400 font-mono">{{ filteredProducts.length }}</span>
          <span>plataformas</span>
        </div>

        <div class="flex items-center gap-3">
          <div class="flex items-center gap-1.5 text-slate-400">
            <span class="text-[11px]">Por pág:</span>
            <select v-model="digitalItemsPerPage" class="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-white text-xs font-mono focus:outline-none cursor-pointer">
              <option :value="4">4</option>
              <option :value="6">6</option>
              <option :value="8">8</option>
              <option value="all">Todas</option>
            </select>
          </div>

          <div v-if="digitalTotalPages > 1" class="flex items-center gap-1">
            <button 
              type="button"
              @click="changeDigitalPage(digitalCurrentPage - 1)" 
              :disabled="digitalCurrentPage <= 1"
              class="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 text-slate-200 font-bold cursor-pointer transition-colors"
            >
              ‹
            </button>
            <button 
              v-for="p in digitalTotalPages" 
              :key="p"
              type="button"
              @click="changeDigitalPage(p)"
              :class="[
                'px-3 py-1 rounded-lg font-bold text-xs font-mono transition-all cursor-pointer',
                digitalCurrentPage === p 
                  ? 'bg-sky-400 text-slate-950 shadow-md font-black' 
                  : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
              ]"
            >
              {{ p }}
            </button>
            <button 
              type="button"
              @click="changeDigitalPage(digitalCurrentPage + 1)" 
              :disabled="digitalCurrentPage >= digitalTotalPages"
              class="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 text-slate-200 font-bold cursor-pointer transition-colors"
            >
              ›
            </button>
          </div>
        </div>
      </div>

      <!-- Banner de Navegación Cruzada hacia Combos y Tienda Física -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-6 border-t border-white/[0.08]">
        <RouterLink 
          :to="getSectionLink('combos')" 
          class="p-5 rounded-2xl bg-gradient-to-r from-purple-950/60 via-slate-900 to-pink-950/40 border border-pink-500/30 hover:border-pink-500/60 transition-all flex items-center justify-between group shadow-lg cursor-pointer"
        >
          <div class="flex items-center gap-3.5">
            <span class="text-3xl group-hover:scale-110 transition-transform">🎁</span>
            <div>
              <h4 class="text-sm font-black text-white group-hover:text-pink-300 transition-colors">¿Buscas Combos con Descuento?</h4>
              <p class="text-xs text-slate-400 mt-0.5">Ahorra hasta un 35% combinando tus plataformas favoritas</p>
            </div>
          </div>
          <span class="text-pink-300 font-bold text-xs group-hover:translate-x-1 transition-transform shrink-0">Ver Combos →</span>
        </RouterLink>

        <RouterLink 
          v-if="isPhysicalNavVisible"
          :to="getSectionLink('tienda')" 
          class="p-5 rounded-2xl bg-gradient-to-r from-amber-950/60 via-slate-900 to-orange-950/40 border border-amber-500/30 hover:border-amber-500/60 transition-all flex items-center justify-between group shadow-lg cursor-pointer"
        >
          <div class="flex items-center gap-3.5">
            <span class="text-3xl group-hover:scale-110 transition-transform">📦</span>
            <div>
              <h4 class="text-sm font-black text-white group-hover:text-amber-300 transition-colors">Catálogo de Productos Físicos</h4>
              <p class="text-xs text-slate-400 mt-0.5">Tecnología, herramientas y bazar con envíos a todo el país</p>
            </div>
          </div>
          <span class="text-amber-300 font-bold text-xs group-hover:translate-x-1 transition-transform shrink-0">Ir a Tienda →</span>
        </RouterLink>
      </div>
    </div>

    <!-- ==================== SECCIÓN 2: PAQUETES & COMBOS EN OFERTA (PÁGINA DEDICADA) ==================== -->
    <div v-else-if="currentPageSection === 'packages'" id="paquetes-combos" class="space-y-6" data-nosnippet="true">
      <!-- Barra de Filtros Compacta para Combos -->
      <div class="flex items-center gap-3 p-1.5 bg-slate-900/60 backdrop-blur-xl border border-white/[0.08] rounded-2xl w-full shadow-md">
        <div class="relative flex-1">
          <svg class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path></svg>
          <input v-model="searchQuery" type="text" placeholder="Buscar combos (Max + Disney+, Dúo Cine, Star, Prime Video, MagisTV)..." class="w-full bg-transparent border-none py-2 pl-9 pr-8 text-white focus:outline-none focus:ring-0 text-xs sm:text-sm placeholder:text-slate-500">
          <button v-if="searchQuery" @click="searchQuery = ''" class="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs bg-slate-800 px-1.5 py-0.5 rounded cursor-pointer">✕</button>
        </div>
      </div>

      <!-- Banner de Garantía y Beneficios de los Combos -->
      <div class="bg-gradient-to-r from-purple-950/60 via-pink-950/40 to-slate-900 p-6 sm:p-7 rounded-3xl border border-pink-500/30 shadow-2xl flex flex-col md:flex-row justify-between items-start md:items-center gap-5">
        <div class="flex items-center gap-4">
          <div class="w-14 h-14 rounded-2xl bg-gradient-to-br from-purple-500 to-pink-500 text-white flex items-center justify-center text-3xl shrink-0 shadow-lg shadow-pink-500/25">
            🎁
          </div>
          <div>
            <div class="flex items-center gap-2">
              <span class="text-xs font-black uppercase tracking-wider bg-pink-500/20 text-pink-300 px-2.5 py-0.5 rounded border border-pink-500/30">
                Ahorro Inteligente hasta 35% OFF
              </span>
              <span class="text-xs text-slate-300 font-mono">Entrega Oficial con PIN</span>
            </div>
            <h3 class="text-xl sm:text-2xl font-black text-white mt-1">Paquetes Combinados & Ofertas Exclusivas</h3>
            <p class="text-xs text-slate-300 max-w-xl">Contrata múltiples servicios en un solo pago con tarifas promocionales garantizadas y soporte directo.</p>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2.5 shrink-0 w-full md:w-auto justify-end">
          <a 
            :href="getWhatsAppContactUrl('¡Hola! Me gustaría consultar o armar un combo personalizado a mi medida.')"
            target="_blank"
            rel="noopener noreferrer"
            class="px-4 py-2.5 rounded-xl font-bold text-xs bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/30 transition-all flex items-center gap-1.5 shadow-sm"
          >
            <span>💬</span>
            <span>Combo a Medida por WhatsApp</span>
          </a>
          <button 
            v-if="isPhysicalNavVisible"
            type="button"
            @click="selectStoreSection('physical', 'catalogo-fisico')"
            class="px-4 py-2.5 rounded-xl font-bold text-xs bg-slate-900/90 hover:bg-slate-800 text-amber-300 hover:text-white border border-amber-500/30 transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <span>📦</span>
            <span>Ver Físicos ({{ adminStore.physicalProducts.length }}) →</span>
          </button>
        </div>
      </div>

      <!-- Filtros por Categoría de Combos -->
      <div class="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          @click="packageCategoryFilter = 'all'"
          :class="['px-3.5 py-1.5 rounded-xl font-bold text-xs transition cursor-pointer flex items-center gap-1.5', packageCategoryFilter === 'all' ? 'bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-md shadow-pink-500/20' : 'bg-slate-900/80 text-slate-300 hover:text-white border border-slate-800']"
        >
          <span>🎁 Todos</span>
          <span class="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-black/20 font-black">
            {{ packageCategoryCounts.all }}
          </span>
        </button>
        <button
          type="button"
          @click="packageCategoryFilter = 'streaming'"
          :class="['px-3.5 py-1.5 rounded-xl font-bold text-xs transition cursor-pointer flex items-center gap-1.5', packageCategoryFilter === 'streaming' ? 'bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-md shadow-pink-500/20' : 'bg-slate-900/80 text-slate-300 hover:text-white border border-slate-800']"
        >
          <span>🎬 Streaming &amp; Cine</span>
          <span class="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-black/20 font-black">
            {{ packageCategoryCounts.streaming }}
          </span>
        </button>
        <button
          v-if="packageCategoryCounts.gaming > 0"
          type="button"
          @click="packageCategoryFilter = 'gaming'"
          :class="['px-3.5 py-1.5 rounded-xl font-bold text-xs transition cursor-pointer flex items-center gap-1.5', packageCategoryFilter === 'gaming' ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-md shadow-indigo-500/20' : 'bg-slate-900/80 text-slate-300 hover:text-white border border-slate-800']"
        >
          <span>🎮 Packs Gaming &amp; Ofertas</span>
          <span class="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-black/20 font-black">
            {{ packageCategoryCounts.gaming }}
          </span>
        </button>
        <button
          type="button"
          @click="packageCategoryFilter = 'internet'"
          :class="['px-3.5 py-1.5 rounded-xl font-bold text-xs transition cursor-pointer flex items-center gap-1.5', packageCategoryFilter === 'internet' ? 'bg-gradient-to-r from-cyan-500 to-blue-500 text-white shadow-md shadow-cyan-500/20' : 'bg-slate-900/80 text-slate-300 hover:text-white border border-slate-800']"
        >
          <span>🌐 Internet Ilimitado</span>
          <span class="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-black/20 font-black">
            {{ packageCategoryCounts.internet }}
          </span>
        </button>
        <button
          v-if="packageCategoryCounts.reseller > 0"
          type="button"
          @click="packageCategoryFilter = 'reseller'"
          :class="['px-3.5 py-1.5 rounded-xl font-bold text-xs transition cursor-pointer flex items-center gap-1.5', packageCategoryFilter === 'reseller' ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-md shadow-amber-500/20' : 'bg-slate-900/80 text-slate-300 hover:text-white border border-slate-800']"
        >
          <span>📺 Paneles</span>
          <span class="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-black/20 font-black">
            {{ packageCategoryCounts.reseller }}
          </span>
        </button>
      </div>

      <!-- Grid de Paquetes -->
      <div v-if="filteredPackages.length === 0" class="text-center py-16 bg-slate-900/40 rounded-3xl border border-slate-800 text-slate-400">
        <span class="text-3xl block mb-2">🔍</span>
        <p class="text-sm font-bold text-white">No se encontraron combos para tu búsqueda.</p>
        <p class="text-xs text-slate-500 mt-1">Prueba borrando los filtros o explorando las otras categorías.</p>
      </div>

      <div v-else class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        <div 
          v-for="pkg in paginatedPackages" 
          :key="pkg.id"
          :id="'combo-' + (pkg.id || pkg.sku)"
          :class="['glass-panel rounded-3xl p-6 border flex flex-col justify-between relative group hover:shadow-2xl hover:shadow-pink-500/10 transition-all duration-300', highlightedPackageId === String(pkg.id).toLowerCase() || highlightedPackageId === String(pkg.sku || '').toLowerCase() ? 'border-pink-500 shadow-[0_0_35px_rgba(236,72,153,0.35)] ring-2 ring-pink-400 scale-[1.02]' : 'border-white/[0.08] hover:border-pink-500/40']"
        >
          <div class="space-y-4">
            <!-- Banner ajustado visible por defecto en combos -->
            <div class="relative -mx-6 -mt-6 mb-3 aspect-[16/9] rounded-t-3xl overflow-hidden bg-slate-950 border-b border-pink-500/20">
              <img :src="pkg.image || '/flyers/combos/combo-default.jpg'" alt="" aria-hidden="true" class="absolute inset-0 w-full h-full object-cover blur-md opacity-30 scale-110 pointer-events-none" loading="lazy" />
              <img :src="pkg.image || '/flyers/combos/combo-default.jpg'" :alt="pkg.title" class="relative z-10 w-full h-full object-contain transition-transform duration-500 group-hover:scale-[1.03]" loading="lazy" />
              <div class="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-slate-950/90 to-transparent z-10 pointer-events-none"></div>
              <div class="absolute top-3 left-3 z-20">
                <span class="text-[10px] font-black uppercase tracking-wider bg-gradient-to-r from-pink-500 to-rose-500 text-white px-3 py-1 rounded-full shadow-lg">
                  {{ pkg.badge || '🔥 OFERTA' }}
                </span>
              </div>
              <div class="absolute top-3 right-3 z-20 flex items-center gap-1.5">
                <span class="text-[10px] font-bold text-emerald-300 bg-slate-950/90 backdrop-blur-md px-2 py-0.5 rounded-full border border-emerald-500/40 shadow">
                  ⏱️ {{ getComboDurationDisplay(pkg) }} Días
                </span>
                <span class="text-[10px] font-bold text-sky-300 bg-slate-950/90 backdrop-blur-md px-2.5 py-0.5 rounded-full border border-sky-500/40 shadow font-mono">
                  📱 {{ getComboDevicesDisplay(pkg) }}
                </span>
              </div>
            </div>

            <!-- Título y Descripción -->
            <div>
              <h3 class="text-lg font-black text-white group-hover:text-pink-300 transition-colors leading-tight">
                {{ pkg.title }}
              </h3>
              <p class="text-xs text-slate-400 mt-1.5 leading-relaxed line-clamp-2">
                {{ pkg.description }}
              </p>
            </div>

            <!-- Cuentas Incluidas -->
            <div class="bg-slate-950/80 p-3.5 rounded-2xl border border-slate-800/80 space-y-2">
              <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Cuentas Incluidas:</span>
              <div class="space-y-1.5">
                <div 
                  v-for="(srv, sIdx) in (getSelectedComboOption(pkg)?.services || pkg.services)" 
                  :key="sIdx"
                  class="flex items-center justify-between text-xs bg-slate-900/60 p-2 rounded-xl border border-slate-800/60"
                >
                  <div class="flex items-center gap-2">
                    <span class="text-base">
                      {{ (srv.itemKind === 'gaming' || srv.gameId) ? '🎮' : srv.platform === 'Netflix' ? '🍿' : srv.platform === 'Netflix Perfil Extra' ? '⭐' : srv.platform === 'Spotify' ? '🎧' : srv.platform === 'Max' ? '🎬' : srv.platform === 'Disney+' ? '✨' : srv.platform === 'IPTV' ? '📺' : '🎬' }}
                    </span>
                    <div>
                      <strong class="text-white">{{ srv.platform }}</strong>
                      <span class="text-[11px] text-slate-400 block sm:inline sm:ml-1 font-mono">({{ srv.planLabel }})</span>
                    </div>
                  </div>
                  <span class="text-xs font-mono font-bold text-slate-200">
                    ${{ Number(srv.regularPrice || 0).toLocaleString('es-AR') }}
                  </span>
                </div>
              </div>
            </div>

            <!-- Opciones Seleccionables del Combo en Catálogo -->
            <div v-if="getComboActiveOptions(pkg).length > 0" class="bg-slate-950/85 p-3 rounded-2xl border border-pink-500/25 space-y-2">
              <span class="text-[10px] font-black uppercase tracking-wider text-pink-300 flex items-center gap-1">
                <span>🎛️</span> Elegí tu opción del Combo:
              </span>
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="opt in getComboActiveOptions(pkg)"
                  :key="opt.id"
                  type="button"
                  @click.stop="selectComboOption(pkg.id, opt.id)"
                  :class="[
                    'px-2.5 py-1.5 rounded-xl text-[10px] font-black border transition cursor-pointer flex items-center gap-1.5',
                    getSelectedComboOption(pkg)?.id === opt.id
                      ? 'bg-gradient-to-r from-pink-500 to-purple-500 text-white border-pink-300 shadow'
                      : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-pink-400/50 hover:text-white'
                  ]"
                >
                  <span>{{ opt.label }}</span>
                  <span class="font-mono opacity-90">${{ Number(opt.promoPrice || 0).toLocaleString('es-AR') }}</span>
                </button>
              </div>
            </div>

            <!-- Beneficios / Highlights del Combo si están definidos -->
            <div v-if="pkg.highlights && pkg.highlights.length" class="space-y-1 py-1">
              <div 
                v-for="(hl, hIdx) in pkg.highlights.slice(0, 3)" 
                :key="hIdx"
                class="flex items-center gap-2 text-xs text-slate-300"
              >
                <span class="text-emerald-400 font-bold shrink-0">✓</span>
                <span class="truncate">{{ hl }}</span>
              </div>
            </div>

            <!-- Notas de Entrega / Garantía si existen -->
            <div v-if="pkg.notes || pkg.deliveryBadge" class="flex items-center justify-between text-[11px] bg-slate-950/60 px-3 py-1.5 rounded-xl border border-slate-800/60 text-slate-400">
              <span v-if="pkg.deliveryBadge" class="text-emerald-400 font-mono font-bold">{{ pkg.deliveryBadge }}</span>
              <span v-if="pkg.notes" class="text-slate-400 truncate">{{ pkg.notes }}</span>
            </div>

            <!-- Precio y Descuento -->
            <div class="bg-gradient-to-r from-slate-950 to-pink-950/30 p-3 rounded-2xl border border-pink-500/25 flex justify-between items-center">
              <div>
                <span class="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Precio Promo Venta</span>
                <div class="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-pink-400 via-rose-300 to-amber-300 font-mono">
                  ${{ getComboPromoPrice(pkg).toLocaleString('es-AR') }} <span class="text-xs font-bold text-slate-400">ARS</span>
                </div>
                <span v-if="getComboOrigPrice(pkg) > getComboPromoPrice(pkg)" class="text-[10px] text-slate-400 line-through block font-mono">
                  Precio Lista (Antes): ${{ getComboOrigPrice(pkg).toLocaleString('es-AR') }} ARS
                </span>
              </div>
              <div v-if="getComboOrigPrice(pkg) > getComboPromoPrice(pkg)" class="bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-black px-2.5 py-1.5 rounded-xl text-center">
                <span class="text-[9px] uppercase font-bold block text-emerald-400">Ahorro</span>
                <span class="text-sm font-black">-{{ getComboDiscountPct(pkg) }}%</span>
              </div>
            </div>
          </div>

          <!-- Botones de Acción -->
          <div class="space-y-2 pt-3">
            <button 
              @click="addPackageToCart(pkg)" 
              class="w-full bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-400 hover:to-pink-400 text-white font-black py-2.5 px-4 rounded-xl transition-all shadow-lg shadow-pink-500/20 flex items-center justify-center gap-2 cursor-pointer active:scale-95 text-xs sm:text-sm"
            >
              <span>+ Agregar {{ getSelectedComboOption(pkg) ? 'Opción Elegida' : 'Combo al Pedido' }}</span>
            </button>

            <!-- Acciones Secundarias: Placa & WhatsApp -->
            <div class="grid grid-cols-2 gap-2">
              <button 
                @click="openSharePlaqueForPackage(pkg)"
                class="bg-gradient-to-r from-purple-600/30 via-pink-600/25 to-indigo-600/30 hover:from-purple-600/50 hover:to-indigo-600/50 text-pink-200 hover:text-white text-xs font-black py-2.5 px-3 rounded-xl transition-all border border-pink-400/40 hover:border-pink-300 flex items-center justify-center gap-1.5 cursor-pointer shadow active:scale-95 group/btn"
                title="Generar placa HD para compartir en redes"
              >
                <span class="text-sm group-hover/btn:scale-125 transition-transform">📲</span>
                <span>Compartir Placa</span>
              </button>
              <button 
                @click="sharePackageWhatsApp(pkg)"
                class="bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-300 hover:text-white text-xs font-black py-2.5 px-3 rounded-xl border border-emerald-400/40 hover:border-emerald-300 transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow active:scale-95"
                title="Compartir combo directo a WhatsApp"
              >
                <span class="text-sm">💬</span>
                <span>WhatsApp</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Paginación de Combos y Paquetes -->
      <div v-if="filteredPackages.length > 0" class="pt-4 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
        <div class="flex items-center gap-2 text-slate-400">
          <span>Mostrando</span>
          <span class="font-bold text-white font-mono">{{ ((packagesCurrentPage - 1) * (packagesItemsPerPage === 'all' ? filteredPackages.length : packagesItemsPerPage)) + 1 }} - {{ Math.min(packagesCurrentPage * (packagesItemsPerPage === 'all' ? filteredPackages.length : packagesItemsPerPage), filteredPackages.length) }}</span>
          <span>de</span>
          <span class="font-bold text-pink-400 font-mono">{{ filteredPackages.length }}</span>
          <span>combos</span>
        </div>

        <div class="flex items-center gap-3">
          <div class="flex items-center gap-1.5 text-slate-400">
            <span class="text-[11px]">Por pág:</span>
            <select v-model="packagesItemsPerPage" class="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-white text-xs font-mono focus:outline-none cursor-pointer">
              <option :value="6">6 por pág</option>
              <option :value="12">12 por pág</option>
              <option :value="24">24 por pág</option>
              <option :value="'all'">Todos (32)</option>
            </select>
          </div>

          <div v-if="packagesTotalPages > 1" class="flex items-center gap-1">
            <button 
              type="button"
              @click="changePackagesPage(packagesCurrentPage - 1)" 
              :disabled="packagesCurrentPage <= 1"
              class="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 text-slate-200 font-bold cursor-pointer transition-colors"
            >
              ‹
            </button>
            <button 
              v-for="p in packagesTotalPages" 
              :key="p"
              type="button"
              @click="changePackagesPage(p)"
              :class="[
                'px-3 py-1 rounded-lg font-bold text-xs font-mono transition-all cursor-pointer',
                packagesCurrentPage === p 
                  ? 'bg-pink-500 text-white shadow-md font-black' 
                  : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
              ]"
            >
              {{ p }}
            </button>
            <button 
              type="button"
              @click="changePackagesPage(packagesCurrentPage + 1)" 
              :disabled="packagesCurrentPage >= packagesTotalPages"
              class="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 text-slate-200 font-bold cursor-pointer transition-colors"
            >
              ›
            </button>
          </div>
        </div>
      </div>

      <!-- Opcional debajo de Combos: Armador a Medida colapsado -->
      <div v-if="availableComboBuilderPlatforms.length >= 2" class="pt-2 space-y-3">
        <div class="flex items-center justify-center">
          <button
            type="button"
            @click="showCustomComboBuilder = !showCustomComboBuilder"
            class="px-4 py-2 rounded-xl text-xs font-bold bg-slate-900/80 hover:bg-slate-800 text-pink-200 hover:text-white border border-pink-500/30 transition cursor-pointer flex items-center gap-2"
          >
            <span>🧩</span>
            <span>{{ showCustomComboBuilder ? 'Ocultar Armador a Medida' : '¿Buscás otra combinación? Armá tu Combo a Medida' }}</span>
          </button>
        </div>

        <div v-if="showCustomComboBuilder" class="bg-gradient-to-br from-slate-950 via-purple-950/25 to-slate-950 border border-pink-500/35 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4">
          <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-white/[0.08] pb-3.5">
            <div>
              <div class="flex items-center gap-2">
                <span class="text-xl">🧩</span>
                <h4 class="text-base sm:text-lg font-black text-white">Armá tu Combo a Medida</h4>
                <span v-if="customComboQuote.discountPercent > 0" class="text-[10px] font-mono font-black px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  -{{ customComboQuote.discountPercent }}% AHORRO AUTO
                </span>
              </div>
              <p class="text-xs text-slate-400 mt-0.5">Elegí 2 o más servicios, seleccioná pantallas y duración, y agregalo directo al carrito.</p>
            </div>
            <div class="flex items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800 text-xs font-bold">
              <button type="button" @click="customComboDuration = '30'" :class="['px-3 py-1 rounded-lg transition cursor-pointer', customComboDuration === '30' ? 'bg-pink-500 text-white' : 'text-slate-400 hover:text-white']">30 Días</button>
              <button type="button" @click="customComboDuration = '60'" :class="['px-3 py-1 rounded-lg transition cursor-pointer', customComboDuration === '60' ? 'bg-pink-500 text-white' : 'text-slate-400 hover:text-white']">60 Días (+Extra OFF)</button>
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            <div
              v-for="platKey in availableComboBuilderPlatforms"
              :key="platKey"
              :class="['p-3 rounded-2xl border transition flex flex-col justify-between gap-2', getCustomComboSelection(platKey) ? 'bg-pink-950/35 border-pink-400/70 shadow-md shadow-pink-500/10' : 'bg-slate-900/70 border-slate-800 hover:border-slate-700']"
            >
              <div class="flex items-center justify-between gap-2 cursor-pointer" @click="togglePlatformInCustomCombo(platKey)">
                <span class="text-xs font-black text-white truncate">{{ adminStore.pricingCatalog?.[platKey]?.name || platKey }}</span>
                <span :class="['w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0', getCustomComboSelection(platKey) ? 'bg-pink-500 text-white' : 'bg-slate-800 text-slate-400']">{{ getCustomComboSelection(platKey) ? '✓' : '+' }}</span>
              </div>
              <div v-if="getCustomComboSelection(platKey)">
                <select :value="getCustomComboSelection(platKey).planKey" @change="setCustomComboPlan(platKey, $event.target.value)" class="w-full bg-slate-950 border border-pink-500/40 rounded-lg p-1.5 text-[11px] text-pink-200 font-semibold outline-none cursor-pointer">
                  <option v-for="(pl, pKey) in (adminStore.pricingCatalog?.[platKey]?.plans || {})" :key="pKey" :value="pKey">{{ pl.label }} · ${{ Number(pl.clientPrice || 0).toLocaleString('es-AR') }}</option>
                </select>
              </div>
              <div v-else class="text-[10px] text-slate-500 font-mono cursor-pointer" @click="togglePlatformInCustomCombo(platKey)">
                Desde ${{ Math.min(...Object.values(adminStore.pricingCatalog?.[platKey]?.plans || {}).map(p => Number(p.clientPrice || 0)).filter(Boolean)).toLocaleString('es-AR') }}
              </div>
            </div>
          </div>

          <div class="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-950/90 p-4 rounded-2xl border border-pink-500/25">
            <div class="space-y-0.5">
              <span class="text-[10px] uppercase tracking-wider font-bold text-slate-400 block">{{ customComboQuote.services.length }} plataformas · {{ customComboQuote.durationDays }} Días</span>
              <div class="flex items-baseline gap-2.5">
                <span class="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-pink-400 to-amber-300 font-mono">${{ Number(customComboQuote.promoPrice || 0).toLocaleString('es-AR') }} ARS</span>
                <span v-if="customComboQuote.originalPrice > customComboQuote.promoPrice" class="text-xs text-slate-500 line-through font-mono">${{ Number(customComboQuote.originalPrice || 0).toLocaleString('es-AR') }} ARS</span>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" @click="shareCustomComboWhatsApp" class="px-4 py-2.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-500/40 font-bold text-xs cursor-pointer transition">💬 Consultar</button>
              <button type="button" @click="addCustomComboToCart" class="px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-500 to-pink-500 hover:brightness-110 text-white font-black text-xs shadow-lg cursor-pointer transition active:scale-95">+ Agregar Combo Armado al Carrito</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Banner de Navegación Cruzada hacia Suscripciones y Tienda Física -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-6 border-t border-white/[0.08]">
        <RouterLink 
          :to="getSectionLink('suscripciones')" 
          class="p-5 rounded-2xl bg-gradient-to-r from-sky-950/60 via-slate-900 to-blue-950/40 border border-sky-500/30 hover:border-sky-500/60 transition-all flex items-center justify-between group shadow-lg cursor-pointer"
        >
          <div class="flex items-center gap-3.5">
            <span class="text-3xl group-hover:scale-110 transition-transform">🎬</span>
            <div>
              <h4 class="text-sm font-black text-white group-hover:text-sky-300 transition-colors">Suscripciones Individuales 4K</h4>
              <p class="text-xs text-slate-400 mt-0.5">Max, Disney+, Prime Video, Spotify con entrega garantizada</p>
            </div>
          </div>
          <span class="text-sky-300 font-bold text-xs group-hover:translate-x-1 transition-transform shrink-0">Ver Suscripciones →</span>
        </RouterLink>

        <RouterLink 
          v-if="isPhysicalNavVisible"
          :to="getSectionLink('tienda')" 
          class="p-5 rounded-2xl bg-gradient-to-r from-amber-950/60 via-slate-900 to-orange-950/40 border border-amber-500/30 hover:border-amber-500/60 transition-all flex items-center justify-between group shadow-lg cursor-pointer"
        >
          <div class="flex items-center gap-3.5">
            <span class="text-3xl group-hover:scale-110 transition-transform">📦</span>
            <div>
              <h4 class="text-sm font-black text-white group-hover:text-amber-300 transition-colors">Catálogo de Productos Físicos</h4>
              <p class="text-xs text-slate-400 mt-0.5">Más de 145 productos con envíos a todo el país</p>
            </div>
          </div>
          <span class="text-amber-300 font-bold text-xs group-hover:translate-x-1 transition-transform shrink-0">Ir a Tienda →</span>
        </RouterLink>
      </div>
    </div>

    <!-- ==================== SECCIÓN 2.5: VIDEOJUEGOS DIGITALES PS4 / PS5 (PÁGINA DEDICADA) ==================== -->
    <div v-else-if="currentPageSection === 'gaming'" id="videojuegos-digitales" class="space-y-5">
      
      <!-- CINTA / BANNER SUPERIOR OFICIAL DE OFERTAS (EDITABLE DESDE PANEL) -->
      <div
        v-if="adminStore.marketingCampaign?.gamingBfBannerEnabled !== false"
        class="rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 bg-gradient-to-r from-amber-500/20 via-orange-500/20 to-red-500/20 border-2 border-amber-400/50 shadow-2xl flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left relative overflow-hidden"
      >
        <div class="flex items-center gap-3 relative z-10">
          <div class="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center text-xl sm:text-2xl font-black shrink-0 shadow-lg shadow-amber-400/30">
            🔥
          </div>
          <div>
            <div class="flex items-center gap-2 flex-wrap justify-center sm:justify-start">
              <span class="text-xs sm:text-sm font-black text-amber-300 uppercase tracking-wider font-mono">
                {{ adminStore.marketingCampaign?.gamingBfTitle || 'OFERTAS TERMINAN EN:' }}
              </span>
              <span class="text-xs sm:text-sm font-mono font-black text-white bg-black/60 px-3 py-1 rounded-xl border border-amber-400/50 shadow animate-pulse">
                ⏳ {{ blackFridayCountdown }}
              </span>
            </div>
            <p class="text-[11px] sm:text-xs text-slate-300 mt-1 max-w-xl">
              {{ adminStore.marketingCampaign?.gamingBfSubtitle || 'Aprovechá precios promocionales en licencias 100% originales para PS5, PS4 y PS3 con entrega garantizada en 60-90 min.' }}
            </p>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-center gap-2 relative z-10 shrink-0">
          <button
            type="button"
            @click="openGamerToolsModal('calculator')"
            class="px-3.5 py-2.5 rounded-xl text-xs font-black bg-indigo-950/90 hover:bg-indigo-900 text-indigo-200 border border-indigo-400/50 transition-all flex items-center gap-1.5 cursor-pointer shadow-lg active:scale-95 touch-manipulation"
            title="Calculadora vs PlayStation Store, Guía de activación PS5/PS4 y Comparativa Primaria vs Secundaria"
          >
            <span>🎮</span>
            <span>Herramientas Gamer</span>
          </button>
          <button
            type="button"
            @click="gamingOnlyBlackFriday = !gamingOnlyBlackFriday"
            :class="[
              'px-4 py-2.5 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer shadow-lg active:scale-95 touch-manipulation',
              gamingOnlyBlackFriday 
                ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-300 shadow-amber-500/40' 
                : 'bg-gradient-to-r from-amber-400 via-orange-500 to-red-500 hover:from-amber-300 hover:to-red-400 text-slate-950 shadow-md shadow-amber-950/40'
            ]"
          >
            <span>⚡</span>
            <span>{{ gamingOnlyBlackFriday ? 'Ver Todo el Catálogo' : (adminStore.marketingCampaign?.gamingBfButtonLabel || 'Ver Solo En Oferta') }}</span>
          </button>
        </div>
      </div>

      <!-- TÍTULOS DESTACADOS EN OFERTA (CURADOS DESDE PANEL ADMIN) -->
      <div v-if="curatedBlackFridayGames.length > 0" class="bg-slate-950/85 border border-amber-500/30 rounded-2xl p-3.5 space-y-2.5">
        <div class="flex items-center justify-between text-xs">
          <span class="font-black text-amber-300 uppercase tracking-wider">{{ adminStore.marketingCampaign?.gamingFeaturedSectionTitle || '⭐ Ofertas Destacadas' }}</span>
          <RouterLink v-if="packageCategoryCounts.gaming > 0" :to="getSectionLink('combos')" class="text-[11px] text-pink-300 hover:text-white font-bold">
            🎁 Ver Combos por Títulos →
          </RouterLink>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          <div
            v-for="g in curatedBlackFridayGames"
            :key="'curated-bf-' + g.id"
            @click="openGamingDetail(g)"
            class="bg-slate-900/90 hover:bg-slate-800 border border-amber-500/25 hover:border-amber-400 rounded-xl p-2 flex items-center gap-2.5 cursor-pointer transition"
          >
            <img v-if="g.image" :src="g.image" :alt="g.title" class="w-10 h-12 object-cover rounded-lg shrink-0">
            <div class="min-w-0">
              <strong class="text-xs text-white block truncate">{{ g.title }}</strong>
              <span class="text-[10px] font-mono text-amber-300 font-black block">Prim ${{ Number(g.effectivePrimaryPrice || 0).toLocaleString('es-AR') }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- BARRA DE DEPENDENCIAS RÁPIDAS (PIXELEROS STYLE) -->
      <div class="flex flex-wrap items-center justify-between gap-2 p-2 bg-[#0d0f15] rounded-2xl border border-zinc-800 shadow-lg">
        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar w-full sm:w-auto">
          <!-- Todas (Incluye PS5, PS4, PS3, Xbox, Switch, PC) -->
          <button
            type="button"
            @click="gamingPlatformFilter = 'ALL'; selectedGamingCat = 'Todas'; gamingOnlyBlackFriday = false; gamingPriceCeiling = 'ALL'"
            :class="[
              'px-3.5 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer touch-manipulation',
              gamingPlatformFilter === 'ALL' && selectedGamingCat === 'Todas' && !gamingOnlyBlackFriday
                ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                : 'bg-zinc-900/90 text-zinc-300 hover:text-white hover:bg-zinc-800'
            ]"
          >
            Todas
          </button>

          <!-- PS5 / PS4 -->
          <button
            type="button"
            @click="gamingPlatformFilter = 'PS5_PS4'; selectedGamingCat = 'Todas'"
            :class="[
              'px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer touch-manipulation',
              gamingPlatformFilter === 'PS5_PS4'
                ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                : 'bg-zinc-900/90 text-zinc-300 hover:text-white hover:bg-zinc-800'
            ]"
          >
            PS5 / PS4
          </button>

          <!-- PS5 -->
          <button
            type="button"
            @click="gamingPlatformFilter = 'PS5'; selectedGamingCat = 'Todas'"
            :class="[
              'px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer touch-manipulation',
              gamingPlatformFilter === 'PS5'
                ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                : 'bg-zinc-900/90 text-zinc-300 hover:text-white hover:bg-zinc-800'
            ]"
          >
            PS5
          </button>

          <!-- PS4 -->
          <button
            type="button"
            @click="gamingPlatformFilter = 'PS4'; selectedGamingCat = 'Todas'"
            :class="[
              'px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer touch-manipulation',
              gamingPlatformFilter === 'PS4'
                ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                : 'bg-zinc-900/90 text-zinc-300 hover:text-white hover:bg-zinc-800'
            ]"
          >
            PS4
          </button>

          <!-- Solo En Oferta -->
          <button
            type="button"
            @click="gamingOnlyBlackFriday = !gamingOnlyBlackFriday"
            :class="[
              'px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer flex items-center gap-1 touch-manipulation',
              gamingOnlyBlackFriday
                ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                : 'bg-zinc-900/90 text-amber-300 hover:text-white hover:bg-zinc-800'
            ]"
          >
            <span>🔥</span>
            <span>En Oferta</span>
          </button>

          <!-- Packs / Dual-Gen -->
          <button
            type="button"
            @click="gamingPlatformFilter = 'DUAL'"
            :class="[
              'px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer touch-manipulation',
              gamingPlatformFilter === 'DUAL'
                ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                : 'bg-zinc-900/90 text-zinc-300 hover:text-white hover:bg-zinc-800'
            ]"
          >
            Packs / Dual
          </button>

          <!-- PS3 Retro Aparte -->
          <button
            type="button"
            @click="gamingPlatformFilter = 'PS3'"
            :class="[
              'px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer touch-manipulation',
              gamingPlatformFilter === 'PS3'
                ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                : 'bg-zinc-900/90 text-amber-400 hover:text-white hover:bg-zinc-800'
            ]"
          >
            PS3 Retro
          </button>

          <!-- Xbox / Nintendo Switch / PC -->
          <button
            type="button"
            @click="gamingPlatformFilter = 'Xbox'"
            :class="[
              'px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer touch-manipulation',
              gamingPlatformFilter === 'Xbox'
                ? 'bg-emerald-400 text-slate-950 font-black shadow-md'
                : 'bg-zinc-900/90 text-emerald-300 hover:text-white hover:bg-zinc-800'
            ]"
          >
            Xbox
          </button>
          <button
            type="button"
            @click="gamingPlatformFilter = 'Nintendo Switch'"
            :class="[
              'px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer touch-manipulation',
              gamingPlatformFilter === 'Nintendo Switch'
                ? 'bg-rose-400 text-slate-950 font-black shadow-md'
                : 'bg-zinc-900/90 text-rose-300 hover:text-white hover:bg-zinc-800'
            ]"
          >
            Switch
          </button>
          <button
            type="button"
            @click="gamingPlatformFilter = 'PC'"
            :class="[
              'px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer touch-manipulation',
              gamingPlatformFilter === 'PC'
                ? 'bg-sky-400 text-slate-950 font-black shadow-md'
                : 'bg-zinc-900/90 text-sky-300 hover:text-white hover:bg-zinc-800'
            ]"
          >
            PC
          </button>
        </div>

        <!-- Botón Filtrar y Ordenar -->
        <button
          type="button"
          @click="showAdvancedGamingFilters = !showAdvancedGamingFilters"
          class="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ml-auto touch-manipulation"
        >
          <span>⚙️</span>
          <span>Filtrar y ordenar</span>
          <span class="text-xs">{{ showAdvancedGamingFilters ? '▲' : '▼' }}</span>
        </button>
      </div>

      <!-- PANEL AVANZADO DESPLEGABLE: BUSCADOR INTELIGENTE, GÉNEROS Y SUBCATEGORÍAS -->
      <Transition name="fade">
        <div v-show="showAdvancedGamingFilters" class="bg-gradient-to-r from-indigo-950/70 via-slate-900 to-purple-950/60 p-4 sm:p-6 rounded-3xl border border-indigo-500/30 shadow-2xl space-y-4">
          <!-- Búsqueda Inteligente + Filtros -->
          <div class="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
            <div class="relative flex-1 w-full">
              <svg class="w-5 h-5 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path></svg>
              <input 
                v-model="gamingSearch"
                @focus="showSearchSuggestions = gamingSearch.trim().length >= 2"
                @input="showSearchSuggestions = gamingSearch.trim().length >= 2"
                @keydown.esc="showSearchSuggestions = false"
                type="text" 
                placeholder="Buscar oferta o juego (ej: GTA 5, FIFA, Spider-Man, COD, Mortal Kombat)..." 
                class="w-full bg-slate-950/90 border border-indigo-500/40 hover:border-indigo-400 focus:border-indigo-300 rounded-2xl py-2.5 pl-10 pr-9 text-white placeholder:text-slate-500 text-xs sm:text-sm outline-none transition-all shadow-inner"
              >
              <button
                v-if="gamingSearch"
                type="button"
                @click="gamingSearch = ''; showSearchSuggestions = false"
                class="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center text-[10px] font-bold cursor-pointer"
                title="Limpiar búsqueda"
              >
                ✕
              </button>

              <!-- Dropdown de Sugerencias Inteligentes -->
              <div 
                v-if="showSearchSuggestions && smartSearchSuggestions.length > 0" 
                class="absolute left-0 right-0 top-full mt-1.5 z-50 bg-slate-900/98 backdrop-blur-2xl border-2 border-indigo-500/50 rounded-2xl p-2 shadow-2xl space-y-1 animate-in fade-in zoom-in-95 duration-150"
              >
                <div class="px-2.5 py-1 text-[11px] font-mono text-indigo-300 flex items-center justify-between border-b border-white/10 pb-1 mb-1">
                  <span>💡 Coincidencias inteligentes ({{ filteredGamingProducts.length }} encontrados):</span>
                  <button type="button" @click="showSearchSuggestions = false" class="text-slate-400 hover:text-white text-xs cursor-pointer">✕</button>
                </div>
                <div
                  v-for="sugg in smartSearchSuggestions"
                  :key="sugg.id"
                  @click="selectSearchSuggestion(sugg)"
                  class="flex items-center justify-between gap-3 p-2 rounded-xl hover:bg-indigo-600/20 hover:border-indigo-500/40 border border-transparent transition-all cursor-pointer group"
                >
                  <div class="flex items-center gap-2.5 min-w-0">
                    <img :src="sugg.image" class="w-9 h-11 object-cover rounded-lg bg-slate-800 shrink-0" />
                    <div class="min-w-0">
                      <div class="text-xs font-black text-white group-hover:text-indigo-300 truncate">
                        {{ formatDisplayGameTitle(sugg.title) }}
                      </div>
                      <div class="flex items-center gap-1.5 text-[10px] text-slate-400 mt-0.5">
                        <span class="px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-300 font-mono font-bold">{{ sugg.platform }}</span>
                        <span v-if="isGameOnOffer(sugg)" class="px-1.5 py-0.2 rounded bg-amber-400 text-slate-950 font-mono font-black text-[9px]">{{ sugg.offerBadge || adminStore.marketingCampaign?.gamingOfferCardTag || 'OFERTA' }}</span>
                      </div>
                    </div>
                  </div>
                  <div class="text-right shrink-0">
                    <span class="text-xs font-mono font-black text-emerald-400">
                      ${{ Number(sugg.effectivePrimaryPrice || sugg.baseCostPrimary || 0).toLocaleString('es-AR') }}
                    </span>
                    <span class="block text-[9px] text-slate-400 font-mono">Primaria</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Controles Complementarios -->
            <div class="flex flex-wrap items-center gap-2 shrink-0">
              <select
                v-model="gamingSortBy"
                class="bg-slate-950 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white font-bold outline-none focus:border-indigo-400 cursor-pointer"
                title="Ordenar catálogo"
              >
                <option value="black_friday">🔥 Ofertas Activas</option>
                <option value="default">✨ Destacados</option>
                <option value="price_asc">🏷️ Menor Precio</option>
                <option value="price_desc">💎 Mayor Precio</option>
                <option value="title_asc">🔤 Alfabético (A-Z)</option>
              </select>

              <select
                v-model="gamingPriceCeiling"
                class="bg-slate-950 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white font-bold outline-none focus:border-indigo-400 cursor-pointer"
                title="Filtrar por presupuesto"
              >
                <option value="ALL">💰 Presupuesto</option>
                <option value="15000">Hasta $15.000</option>
                <option value="25000">Hasta $25.000</option>
                <option value="40000">Hasta $40.000</option>
              </select>

              <button
                type="button"
                @click="onlyGamingFavorites = !onlyGamingFavorites"
                :class="[
                  'px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center gap-1',
                  onlyGamingFavorites
                    ? 'bg-rose-600 text-white border-rose-500 shadow'
                    : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-rose-500/40 hover:text-rose-300'
                ]"
              >
                <span>❤️</span>
                <span>({{ gamingWishlistIds.length }})</span>
              </button>

              <span class="text-xs text-indigo-300 font-mono font-bold bg-slate-950 px-3 py-2 rounded-xl border border-indigo-500/30 whitespace-nowrap flex items-center gap-1.5">
                <span>🎮 {{ filteredGamingProducts.length.toLocaleString('es-AR') }} títulos</span>
              </span>
            </div>
          </div>

          <!-- Selector de Géneros Limpios -->
          <div class="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar pt-1 border-t border-slate-800/80">
            <span class="text-[10px] font-bold text-slate-400 uppercase tracking-wider shrink-0 mr-1 flex items-center gap-1">
              <span>📂</span>
              <span>Género:</span>
            </span>
            <button 
              v-for="cat in cleanGamingCategories" 
              :key="cat"
              type="button"
              @click="selectedGamingCat = cat; selectedGamingSubcat = 'Todas'"
              :class="[
                'px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all border cursor-pointer shrink-0 active:scale-95',
                selectedGamingCat === cat 
                  ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white border-indigo-400 font-black shadow-md shadow-indigo-500/25' 
                  : 'bg-slate-950/70 text-slate-400 border-slate-800 hover:text-white hover:border-slate-700'
              ]"
            >
              {{ cat }}
            </button>
          </div>

          <!-- Subcategorías Dinámicas -->
          <div v-if="availableGamingSubcategories.length > 1" class="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar pt-2 border-t border-slate-800/60">
            <span class="text-[10px] font-bold text-amber-400 uppercase tracking-wider shrink-0 mr-1 flex items-center gap-1">
              <span>🏷️</span>
              <span>Subcategoría:</span>
            </span>
            <button 
              v-for="subcat in availableGamingSubcategories" 
              :key="subcat"
              type="button"
              @click="selectedGamingSubcat = subcat"
              :class="[
                'px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all border cursor-pointer shrink-0 active:scale-95',
                selectedGamingSubcat === subcat 
                  ? 'bg-amber-400 text-slate-950 border-amber-400 font-black shadow-sm' 
                  : 'bg-slate-950/60 text-slate-400 border-slate-800/80 hover:text-white hover:border-slate-700'
              ]"
            >
              {{ subcat }}
            </button>
          </div>
        </div>
      </Transition>

      <!-- Banner Exclusivo Catálogo Retro PS3 -->
      <div v-if="gamingPlatformFilter === 'PS3'" class="mb-2 p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-amber-950/80 via-slate-950 to-amber-950/80 border border-amber-500/40 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
        <div class="flex items-center gap-3">
          <div class="w-11 h-11 rounded-xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-2xl shrink-0">
            🕹️
          </div>
          <div>
            <div class="flex items-center gap-2 flex-wrap justify-center sm:justify-start">
              <h4 class="text-sm sm:text-base font-black text-amber-300">Catálogo Retro PlayStation 3</h4>
              <span class="text-[10px] font-mono font-black px-2 py-0.5 rounded-full bg-amber-400 text-slate-950">1.031 Títulos</span>
            </div>
            <p class="text-xs text-slate-300 mt-0.5">Exclusivos para consolas PS3. Licencias originales con garantía oficial.</p>
          </div>
        </div>
        <button 
          type="button"
          @click="gamingPlatformFilter = 'PS5_PS4'"
          class="shrink-0 px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-black text-xs rounded-xl shadow cursor-pointer transition"
        >
          <span>🎮</span> Ver Juegos PS5 & PS4
        </button>
      </div>

      <!-- CUADRÍCULA DE JUEGOS: CONTENEDORES ESTILO GAMING PRO -->
      <div v-if="filteredGamingProducts.length > 0" class="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2.5 sm:gap-3.5 md:gap-4">
        <div 
          v-for="game in paginatedGamingProducts" 
          :key="game.id"
          @click="openGamingDetail(game)"
          class="bg-[#10121a] hover:bg-[#141722] border border-zinc-800/90 hover:border-amber-400/60 rounded-2xl sm:rounded-3xl overflow-hidden transition-all duration-300 shadow-xl flex flex-col justify-between group cursor-pointer hover:shadow-2xl hover:shadow-black/70 hover:-translate-y-1 relative"
        >
          <div>
            <!-- Portada de Juego (Pixeleros Style: Badges Oferta/Hot, Sticker Black y Carrito Flotante) -->
            <div class="relative w-full aspect-square sm:aspect-[4/5] overflow-hidden bg-slate-950 flex items-center justify-center">
              <img
                :src="game.image"
                aria-hidden="true"
                loading="lazy"
                decoding="async"
                class="absolute inset-0 w-full h-full object-cover blur-md scale-125 opacity-35 brightness-75 pointer-events-none select-none"
                @error="(e) => e.target.style.display = 'none'"
              >
              <img 
                :src="game.image" 
                :alt="game.title" 
                loading="lazy"
                decoding="async"
                class="relative z-[1] w-full h-full object-contain p-1.5 drop-shadow-[0_8px_16px_rgba(0,0,0,0.85)] group-hover:scale-105 transition-transform duration-500"
                @error="(e) => e.target.src = 'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?w=800&auto=format&fit=crop&q=80'"
              >
              <div class="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-black/40 z-[2] pointer-events-none"></div>

              <!-- Badges Superiores Izquierdos: OFERTA + HOT -->
              <div class="absolute top-2 left-2 flex items-center gap-1 z-[3]">
                <span class="bg-gradient-to-r from-red-600 to-rose-600 text-white font-black text-[8px] sm:text-[9.5px] px-1.5 sm:px-2 py-0.5 rounded uppercase tracking-wider shadow-md shadow-red-950/70 border border-red-400/30">
                  OFERTA
                </span>
                <span class="bg-black/95 text-amber-300 font-black text-[8px] sm:text-[9.5px] px-1.5 sm:px-2 py-0.5 rounded uppercase tracking-wider border border-amber-400/40 shadow-md">
                  HOT
                </span>
              </div>

              <!-- Botón Favoritos Superior Derecho (♡ / ❤️) -->
              <button
                type="button"
                @click.stop="toggleGamingFavorite(game.id)"
                :class="[
                  'absolute top-2 right-2 w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center border backdrop-blur-md shadow-md transition-all cursor-pointer active:scale-90 z-[3] hover:scale-110',
                  isGamingFavorite(game.id)
                    ? 'bg-rose-500/90 border-rose-300 text-white'
                    : 'bg-black/65 border-white/20 text-slate-300 hover:text-rose-300'
                ]"
                :title="isGamingFavorite(game.id) ? 'Quitar de Favoritos' : 'Guardar en Favoritos'"
              >
                <span class="text-xs sm:text-sm">{{ isGamingFavorite(game.id) ? '❤️' : '♡' }}</span>
              </button>

              <!-- Sticker Inferior Izquierdo BLACK -XX% -->
              <div class="absolute bottom-2 left-2 z-[3] bg-gradient-to-b from-red-600 to-rose-700 text-white rounded-md px-1.5 sm:px-2 py-0.5 flex flex-col items-center leading-none shadow-xl shadow-black/80 border border-white/20 select-none">
                <span class="text-[7px] font-mono font-black tracking-widest text-white/90 uppercase">{{ game.offerBadge || adminStore.marketingCampaign?.gamingOfferCardTag || 'OFERTA' }}</span>
                <span class="text-[10px] sm:text-xs font-mono font-black text-white">
                  -{{ game.offerPct || (game.isBlackFriday ? 60 : 50) }}%
                </span>
              </div>

              <!-- Botón Carrito Amarillo Flotante Inferior Derecho (🛒) -->
              <button
                type="button"
                @click.stop="addGameToCartFromCard(game)"
                class="absolute bottom-2 right-2 z-[3] w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-tr from-amber-400 via-amber-300 to-yellow-200 hover:from-amber-300 hover:to-yellow-100 text-slate-950 flex items-center justify-center font-black text-sm sm:text-base shadow-xl shadow-amber-950/80 border border-amber-300/80 transition-all duration-200 active:scale-90 hover:scale-110 cursor-pointer group/cartbtn"
                :title="`Agregar ${game.title} al carrito (${getGameSelectedLicense(game.id) === 'primary' ? 'Primaria' : 'Secundaria'})`"
              >
                <span class="group-hover/cartbtn:scale-110 transition-transform">🛒</span>
              </button>
            </div>

            <!-- Contenido de la Tarjeta Pixeleros Style -->
            <div class="p-2.5 sm:p-3.5 space-y-2">
              <!-- Plataforma: PS4 · PS5 -->
              <div class="flex items-center gap-1.5 text-[9.5px] sm:text-[10.5px] font-mono font-bold uppercase tracking-wider text-slate-400">
                <span class="px-1.5 py-0.2 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-[9px] sm:text-[10px]">🎮 {{ game.platform || 'PS4 · PS5' }}</span>
                <span v-if="isGameOnOffer(game)" class="px-1 py-0.2 rounded bg-amber-400/20 text-amber-300 border border-amber-400/30 text-[8.5px] font-black">{{ game.offerBadge || adminStore.marketingCampaign?.gamingOfferPillLabel || 'EN OFERTA' }}</span>
              </div>

              <!-- Título del Juego -->
              <div class="min-h-[2.25rem] sm:min-h-[2.5rem] flex items-start overflow-hidden">
                <h4 class="font-black text-white text-xs sm:text-sm leading-snug group-hover:text-amber-400 transition-colors line-clamp-2" :title="game.title">
                  {{ formatDisplayGameTitle(game.title) }}
                </h4>
              </div>

              <!-- Tabla de Precios Pixeleros Style (PRIMARIA / SECUNDARIA con tachados e indicador de selección) -->
              <div class="space-y-1 pt-1" @click.stop>
                <!-- Fila PRIMARIA -->
                <div 
                  v-if="Number(game.effectivePrimaryPrice || game.baseCostPrimary || 0) > 0"
                  @click="setGameLicense(game.id, 'primary')"
                  :class="[
                    'flex items-center justify-between p-1 sm:p-1.5 rounded-xl border transition-all cursor-pointer',
                    getGameSelectedLicense(game.id) === 'primary' || Number(game.effectiveSecondaryPrice || game.baseCostSecondary || 0) <= 0
                      ? 'bg-amber-500/15 border-amber-400/60 shadow-md shadow-amber-950/30 ring-1 ring-amber-400/40' 
                      : 'bg-black/35 border-white/5 hover:border-white/15 hover:bg-white/[0.03]'
                  ]"
                  title="Elegir modalidad Cuenta Primaria"
                >
                  <div class="flex items-center gap-1 min-w-0">
                    <span class="w-1.5 h-1.5 rounded-full" :class="(getGameSelectedLicense(game.id) === 'primary' || Number(game.effectiveSecondaryPrice || game.baseCostSecondary || 0) <= 0) ? 'bg-amber-400 animate-pulse' : 'bg-slate-600'"></span>
                    <span :class="(getGameSelectedLicense(game.id) === 'primary' || Number(game.effectiveSecondaryPrice || game.baseCostSecondary || 0) <= 0) ? 'text-amber-300 font-black' : 'text-slate-400 font-bold'" class="text-[8.5px] sm:text-[10.5px] font-mono tracking-tight truncate">PRIMARIA</span>
                  </div>
                  <div class="flex items-center gap-1 font-mono shrink-0">
                    <span class="text-[8.5px] sm:text-[10px] line-through text-slate-500">${{ getGameOriginalStrikethroughPrice(game, 'primary') }}</span>
                    <span class="text-[11px] sm:text-sm font-black text-amber-300">${{ Number(game.effectivePrimaryPrice || game.baseCostPrimary || 0).toLocaleString('es-AR') }}</span>
                  </div>
                </div>

                <!-- Fila SECUNDARIA (solo si la plataforma / título tiene secundaria activa > $0) -->
                <div 
                  v-if="Number(game.effectiveSecondaryPrice || game.baseCostSecondary || 0) > 0"
                  @click="setGameLicense(game.id, 'secondary')"
                  :class="[
                    'flex items-center justify-between p-1 sm:p-1.5 rounded-xl border transition-all cursor-pointer',
                    getGameSelectedLicense(game.id) === 'secondary' 
                      ? 'bg-amber-500/15 border-amber-400/60 shadow-md shadow-amber-950/30 ring-1 ring-amber-400/40' 
                      : 'bg-black/35 border-white/5 hover:border-white/15 hover:bg-white/[0.03]'
                  ]"
                  title="Elegir modalidad Cuenta Secundaria (Ahorro)"
                >
                  <div class="flex items-center gap-1 min-w-0">
                    <span class="w-1.5 h-1.5 rounded-full" :class="getGameSelectedLicense(game.id) === 'secondary' ? 'bg-amber-400 animate-pulse' : 'bg-slate-600'"></span>
                    <span :class="getGameSelectedLicense(game.id) === 'secondary' ? 'text-amber-300 font-black' : 'text-slate-400 font-bold'" class="text-[8.5px] sm:text-[10.5px] font-mono tracking-tight truncate">SECUNDARIA</span>
                  </div>
                  <div class="flex items-center gap-1 font-mono shrink-0">
                    <span class="text-[8.5px] sm:text-[10px] line-through text-slate-500">${{ getGameOriginalStrikethroughPrice(game, 'secondary') }}</span>
                    <span class="text-[11px] sm:text-sm font-black text-amber-300">${{ Number(game.effectiveSecondaryPrice || game.baseCostSecondary || 0).toLocaleString('es-AR') }}</span>
                  </div>
                </div>
              </div>

              <!-- Detalle de Pago & Mercado Pago -->
              <div class="text-[9.5px] sm:text-[10px] text-slate-400 pt-0.5">
                <span class="text-sky-400 font-medium">por transferencia</span>
                <span class="block text-[9px] text-slate-400">Desde <strong class="text-sky-400 font-mono font-bold">${{ getGameMercadoPagoPrice(game) }}</strong> con Mercado Pago</span>
              </div>

              <!-- Entrega al instante & Fecha Dinámica -->
              <div class="flex items-center justify-between pt-1.5 border-t border-white/5 text-[9.5px] sm:text-[10px]">
                <div class="inline-flex items-center gap-1 bg-amber-500/15 text-amber-300 border border-amber-500/35 rounded-full px-2 py-0.5 text-[8.5px] sm:text-[9.5px] font-black shadow-sm whitespace-nowrap shrink-0">
                  <span>⚡</span>
                  <span>60-90 min</span>
                </div>
                <div class="text-zinc-400 text-[8.5px] sm:text-[9.5px] font-mono font-medium whitespace-nowrap truncate max-w-[110px]">
                  {{ gamingCardDeadlineLabel }}
                </div>
              </div>
            </div>
          </div>

          <!-- BOTONES DE ACCIÓN: +INFO/FICHA Y COMPARTIR DESTACADOS (CARRITO Y PEDIR EN VISTA RÁPIDA) -->
          <div class="p-2 sm:p-2.5 pt-0" @click.stop>
            <div class="grid grid-cols-2 gap-1.5 sm:gap-2">
              <button 
                type="button"
                @click.stop="openGamingDetail(game)"
                class="min-h-[34px] sm:min-h-[38px] bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 hover:from-blue-500 hover:via-indigo-500 hover:to-violet-500 text-white font-black py-1.5 px-2 rounded-xl transition-all shadow-md shadow-indigo-950/70 border border-indigo-400/40 flex items-center justify-center gap-1.5 text-[11px] sm:text-xs cursor-pointer active:scale-95 touch-manipulation select-none group/info"
                title="Ver ficha técnica completa, requisitos y opciones de compra"
              >
                <span class="text-xs sm:text-sm group-hover/info:scale-110 transition-transform">ℹ️</span>
                <span class="tracking-tight font-black">+Info / Ficha</span>
              </button>
              <button 
                type="button"
                @click.stop="openGamingShareModal(game)"
                class="min-h-[34px] sm:min-h-[38px] bg-slate-900/90 hover:bg-slate-800 text-slate-200 hover:text-white border border-white/10 hover:border-sky-400/50 font-bold py-1.5 px-2 rounded-xl transition-all shadow-md flex items-center justify-center gap-1.5 text-[11px] sm:text-xs cursor-pointer active:scale-95 touch-manipulation select-none group/share"
                title="Compartir este juego por WhatsApp o redes sociales"
              >
                <span class="text-xs sm:text-sm group-hover/share:scale-110 transition-transform">📤</span>
                <span class="font-bold">Compartir</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Paginación Inferior del Catálogo Gaming -->
      <div v-if="filteredGamingProducts.length > 0" class="pt-6 border-t border-slate-800 flex flex-col md:flex-row items-center justify-between gap-4 text-xs">
        <div class="flex items-center gap-2 text-slate-400">
          <span>Mostrando</span>
          <span class="font-bold text-white font-mono">{{ ((gamingCurrentPage - 1) * (gamingItemsPerPage === 'all' ? 160 : gamingItemsPerPage)) + 1 }} - {{ Math.min(gamingCurrentPage * (gamingItemsPerPage === 'all' ? 160 : gamingItemsPerPage), filteredGamingProducts.length) }}</span>
          <span>de</span>
          <span class="font-bold text-indigo-400 font-mono">{{ filteredGamingProducts.length.toLocaleString('es-AR') }}</span>
          <span>videojuegos</span>
        </div>

        <div class="flex flex-wrap items-center justify-center gap-3">
          <div class="flex items-center gap-1.5 text-slate-400">
            <span class="text-[11px]">Por pág:</span>
            <select v-model="gamingItemsPerPage" class="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white text-xs font-mono focus:outline-none cursor-pointer">
              <option :value="16">16</option>
              <option :value="24">24</option>
              <option :value="48">48</option>
              <option :value="96">96</option>
              <option :value="160">160</option>
            </select>
          </div>

          <div v-if="totalGamingPages > 1" class="flex items-center gap-1">
            <button 
              type="button"
              @click="changeGamingPage(1)" 
              :disabled="gamingCurrentPage <= 1"
              class="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 text-slate-200 font-bold cursor-pointer transition-colors"
              title="Primera página"
            >
              ««
            </button>
            <button 
              type="button"
              @click="changeGamingPage(gamingCurrentPage - 1)" 
              :disabled="gamingCurrentPage <= 1"
              class="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 text-slate-200 font-bold cursor-pointer transition-colors"
              title="Página anterior"
            >
              ‹ Anterior
            </button>

            <!-- Números de Página con Elipsis -->
            <template v-for="(p, idx) in visibleGamingPages" :key="idx">
              <span v-if="p === '...'" class="px-2 py-1 text-slate-500 font-mono">...</span>
              <button 
                v-else
                type="button"
                @click="changeGamingPage(p)"
                :class="[
                  'px-3.5 py-1.5 rounded-lg font-bold text-xs font-mono transition-all cursor-pointer',
                  gamingCurrentPage === p 
                    ? 'bg-indigo-500 text-white shadow-md shadow-indigo-500/25 font-black ring-2 ring-indigo-400' 
                    : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                ]"
              >
                {{ p }}
              </button>
            </template>

            <button 
              type="button"
              @click="changeGamingPage(gamingCurrentPage + 1)" 
              :disabled="gamingCurrentPage >= totalGamingPages"
              class="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 text-slate-200 font-bold cursor-pointer transition-colors"
              title="Página siguiente"
            >
              Siguiente ›
            </button>
            <button 
              type="button"
              @click="changeGamingPage(totalGamingPages)" 
              :disabled="gamingCurrentPage >= totalGamingPages"
              class="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 text-slate-200 font-bold cursor-pointer transition-colors"
              title="Última página"
            >
              »»
            </button>
          </div>
        </div>
      </div>

      <!-- Estado Vacío si no hay resultados -->
      <div v-else class="text-center py-12 bg-slate-900/40 rounded-3xl border border-slate-800 space-y-3">
        <span class="text-4xl block">🎮🔍</span>
        <h4 class="text-base font-bold text-white">No se encontraron juegos con esos criterios</h4>
        <p class="text-xs text-slate-400">Prueba cambiando la categoría o término de búsqueda, o solicítalo manualmente al Administrador.</p>
        <div class="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button 
            type="button" 
            @click="selectedGamingCat = 'Todas'; selectedGamingSubcat = 'Todas'; gamingSearch = ''; gamingPlatformFilter = 'ALL'; gamingPriceCeiling = 'ALL'; onlyGamingFavorites = false; gamingOnlyBlackFriday = false; gamingSortBy = 'default'"
            class="px-4 py-2 bg-indigo-600 text-white font-bold rounded-xl text-xs cursor-pointer"
          >
            Restablecer Filtros
          </button>
          <button
            type="button"
            @click="openClientGameInquiry(gamingSearch)"
            class="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs cursor-pointer shadow"
          >
            📩 Solicitar Juego Manual al Admin
          </button>
        </div>
      </div>

      <!-- CONSULTA / PEDIDO MANUAL DE JUEGO AL ADMINISTRADOR (CLIENTES) -->
      <div class="bg-slate-900/75 border border-amber-500/30 rounded-3xl p-4 sm:p-5 space-y-3 shadow-lg">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <span class="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-xl shrink-0">📩</span>
            <div class="min-w-0">
              <h4 class="text-sm sm:text-base font-black text-white">¿Buscas un juego específico, DLC o edición especial?</h4>
              <p class="text-xs text-slate-400">Envía tu consulta o pedido manual y el Administrador{{ currentReseller ? ` / ${resellerStoreName}` : '' }} te responderá con cotización y entrega.</p>
            </div>
          </div>
          <button
            type="button"
            @click="showClientGameInquiry = !showClientGameInquiry"
            class="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs cursor-pointer shrink-0 transition shadow"
          >
            {{ showClientGameInquiry ? '▲ Ocultar Formulario' : '🎮 Consultar / Pedir Manual' }}
          </button>
        </div>

        <div v-if="showClientGameInquiry" class="pt-3 border-t border-slate-800 space-y-3">
          <div class="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <input
              v-model="clientGameInquiryForm.title"
              type="text"
              placeholder="Nombre exacto del juego (Ej: GTA V, FC 26, Red Dead 2)..."
              class="sm:col-span-2 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white outline-none focus:border-amber-400"
            >
            <select v-model="clientGameInquiryForm.platform" class="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white font-bold outline-none">
              <option value="PS5">PS5</option>
              <option value="PS4">PS4</option>
              <option value="PS3">PS3</option>
              <option value="Xbox">Xbox</option>
              <option value="Switch">Switch</option>
              <option value="PC Steam">PC Steam</option>
            </select>
            <select v-model="clientGameInquiryForm.licenseType" class="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white font-bold outline-none">
              <option value="Primaria">⭐️ Cuenta Primaria</option>
              <option value="Secundaria">⚡️ Cuenta Secundaria</option>
              <option value="Completa / Clave">🔑 Licencia Completa / Clave</option>
            </select>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              v-model="clientGameInquiryForm.name"
              type="text"
              placeholder="Tu nombre..."
              class="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white outline-none focus:border-amber-400"
            >
            <input
              v-model="clientGameInquiryForm.phone"
              type="text"
              placeholder="Tu WhatsApp para responderte (Ej: +54 9 11...)"
              class="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white font-mono outline-none focus:border-amber-400"
            >
          </div>

          <textarea
            v-model="clientGameInquiryForm.notes"
            rows="2"
            placeholder="Detalles adicionales (edición Deluxe, idioma, presupuesto o duda)..."
            class="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white outline-none focus:border-amber-400 resize-none"
          />

          <div class="flex flex-wrap items-center justify-between gap-2">
            <span v-if="submittedClientInquiry" class="text-xs font-bold text-emerald-300">
              ✅ Solicitud #{{ submittedClientInquiry.id }} enviada con éxito al Administrador.
            </span>
            <span v-else class="text-[11px] text-slate-400">Respuesta rápida por WhatsApp y en el Panel Admin.</span>
            <div class="flex flex-wrap gap-2 ml-auto">
              <button
                type="button"
                @click="submitClientGameInquiry(true)"
                class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer transition"
              >
                📲 Enviar por WhatsApp
              </button>
              <button
                type="button"
                @click="submitClientGameInquiry(false)"
                class="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs cursor-pointer shadow transition"
              >
                📨 Enviar Consulta al Admin
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Banner de Navegación Cruzada hacia Suscripciones y Combos -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-6 border-t border-white/[0.08]">
        <RouterLink 
          :to="getSectionLink('suscripciones')" 
          class="p-5 rounded-2xl bg-gradient-to-r from-sky-950/60 via-slate-900 to-blue-950/40 border border-sky-500/30 hover:border-sky-500/60 transition-all flex items-center justify-between group shadow-lg cursor-pointer"
        >
          <div class="flex items-center gap-3.5">
            <span class="text-3xl group-hover:scale-110 transition-transform">🎬</span>
            <div>
              <h4 class="text-sm font-black text-white group-hover:text-sky-300 transition-colors">Suscripciones Digitales 4K</h4>
              <p class="text-xs text-slate-400 mt-0.5">Max, Disney+, Prime Video, Spotify con entrega garantizada</p>
            </div>
          </div>
          <span class="text-sky-300 font-bold text-xs group-hover:translate-x-1 transition-transform shrink-0">Ver Streaming →</span>
        </RouterLink>

        <RouterLink 
          :to="getSectionLink('combos')" 
          class="p-5 rounded-2xl bg-gradient-to-r from-purple-950/60 via-slate-900 to-pink-950/40 border border-pink-500/30 hover:border-pink-500/60 transition-all flex items-center justify-between group shadow-lg cursor-pointer"
        >
          <div class="flex items-center gap-3.5">
            <span class="text-3xl group-hover:scale-110 transition-transform">🎁</span>
            <div>
              <h4 class="text-sm font-black text-white group-hover:text-pink-300 transition-colors">Combos con Descuento</h4>
              <p class="text-xs text-slate-400 mt-0.5">Combina plataformas y ahorra hasta un 35% mensual</p>
            </div>
          </div>
          <span class="text-pink-300 font-bold text-xs group-hover:translate-x-1 transition-transform shrink-0">Ver Combos →</span>
        </RouterLink>
      </div>
    </div>

    <!-- ==================== SECCIÓN 3: CATÁLOGO DE PRODUCTOS FÍSICOS (PÁGINA DEDICADA) ==================== -->
    <div v-else-if="currentPageSection === 'physical'" id="catalogo-fisico" class="space-y-6">
      <!-- Mensaje cuando la Tienda Física está desactivada/pausada para visitantes -->
      <div v-if="!isPhysicalNavVisible" class="bg-gradient-to-r from-amber-950/40 via-slate-900 to-slate-950 p-8 sm:p-12 rounded-3xl border border-amber-500/30 text-center space-y-6 shadow-2xl my-6">
        <div class="w-16 h-16 mx-auto rounded-3xl bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center justify-center text-3xl shadow-lg">
          📦
        </div>
        <div class="max-w-xl mx-auto space-y-2">
          <span class="text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 px-3 py-1 rounded-full border border-amber-500/30 font-mono">
            Catálogo Físico en Pausa
          </span>
          <h3 class="text-2xl sm:text-3xl font-black text-white">Tienda de Productos Físicos Desactivada</h3>
          <p class="text-xs sm:text-sm text-slate-300 leading-relaxed">
            Actualmente estamos actualizando el inventario, stock y tarifas de envíos de nuestra línea de productos físicos. Mientras tanto, puedes disfrutar de nuestras suscripciones digitales y combos con entrega garantizada.
          </p>
        </div>
        <div class="flex flex-wrap items-center justify-center gap-3 pt-2">
          <RouterLink 
            :to="getSectionLink('suscripciones')" 
            class="px-5 py-3 rounded-xl bg-gradient-to-r from-sky-400 to-blue-500 text-slate-950 font-black text-xs transition-all shadow-md shadow-sky-500/20 hover:scale-[1.02] flex items-center gap-2 cursor-pointer"
          >
            <span>🎬</span>
            <span>Ver Suscripciones Digitales (8)</span>
          </RouterLink>
          <RouterLink 
            :to="getSectionLink('combos')" 
            class="px-5 py-3 rounded-xl bg-gradient-to-r from-purple-500 via-pink-500 to-rose-500 text-white font-black text-xs transition-all shadow-md shadow-pink-500/20 hover:scale-[1.02] flex items-center gap-2 cursor-pointer"
          >
            <span>🎁</span>
            <span>Ver Combos con Descuento</span>
          </RouterLink>
          <a 
            :href="getWhatsAppContactUrl('¡Hola! Quisiera consultar por la disponibilidad de productos físicos.')" 
            target="_blank" 
            rel="noopener noreferrer" 
            class="px-5 py-3 rounded-xl bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white font-bold text-xs border border-emerald-500/30 transition-all flex items-center gap-2 shadow-sm"
          >
            <span>💬</span>
            <span>Consultar por WhatsApp</span>
          </a>
        </div>
        <!-- Si es administrador, botón de 1 clic para reactivarla -->
        <div v-if="isAdminUser" class="pt-5 border-t border-amber-500/20 max-w-md mx-auto space-y-2">
          <p class="text-xs text-amber-200/80 font-mono">Modo Administrador: La tienda física está oculta al público.</p>
          <button 
            type="button"
            @click="adminStore.setPhysicalStoreVisibility(true); toast.add('✓ Tienda Física activada y visible en el catálogo y menú', 'success')"
            class="w-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-black px-4 py-2.5 rounded-xl text-xs transition shadow-lg flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>🟢</span>
            <span>Activar Tienda Física en el Catálogo Visible</span>
          </button>
        </div>
      </div>

      <template v-else>
        <!-- Header de Sección Oficial -->
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-gradient-to-r from-amber-950/50 via-slate-900 to-slate-950 p-4 sm:p-5 rounded-2xl border border-amber-500/30 shadow-xl">
        <div class="flex items-center gap-3.5">
          <span class="text-3xl">📦</span>
          <div>
            <h3 class="text-lg sm:text-xl font-black text-white">Tienda & Catálogo de Productos Físicos</h3>
            <p class="text-xs text-slate-300">Electrónica, tecnología, accesorios, hogar, bazar y herramientas con envíos a todo el país y confirmación por WhatsApp.</p>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <span class="text-xs font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 px-3 py-1.5 rounded-xl flex items-center gap-1.5">
            <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            {{ adminStore.physicalProducts.length }} Productos Sincronizados
          </span>
        </div>
      </div>

      <!-- Banner Destacado para Volver a Streaming Digital (Visible si se filtra sólo físico) -->
      <div v-if="storeSection === 'physical'" class="bg-gradient-to-r from-sky-950/50 via-slate-900 to-indigo-950/40 p-4 sm:p-5 rounded-2xl border border-sky-500/30 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-xl">
        <div class="flex items-center gap-3.5">
          <div class="w-11 h-11 rounded-2xl bg-sky-500/20 text-sky-400 flex items-center justify-center text-2xl shrink-0 border border-sky-500/30">
            🎬
          </div>
          <div>
            <strong class="text-white text-sm sm:text-base block font-black">¿Buscando Cuentas y Pantallas de Streaming 4K?</strong>
            <p class="text-xs text-slate-300 mt-0.5">Max, Disney+, Prime Video, Spotify, YouTube Premium e IPTV con PIN exclusivo y entrega inmediata.</p>
          </div>
        </div>
        <button 
          type="button"
          @click="selectStoreSection('digital', 'suscripciones-digitales')"
          class="bg-brand-accent hover:bg-sky-400 text-slate-950 font-black text-xs px-4 py-2.5 rounded-xl transition shadow shrink-0 flex items-center gap-1.5 cursor-pointer"
        >
          <span>Ver Suscripciones Digitales →</span>
        </button>
      </div>

      <!-- Filtros Principales del Catálogo Físico -->
      <div class="flex flex-col sm:flex-row justify-between items-center gap-4">
        <div class="flex gap-4 p-2 bg-slate-900/70 backdrop-blur-xl border border-white/[0.08] rounded-2xl flex-1 w-full shadow-lg">
          <div class="relative flex-1">
            <svg class="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path></svg>
            <input v-model="physicalSearchQuery" type="text" placeholder="Buscar productos físicos (herramientas, hogar, electrónica, bazar)..." class="w-full bg-transparent border-none p-3 pl-10 text-white focus:outline-none focus:ring-0 text-sm placeholder:text-slate-500">
            <button v-if="physicalSearchQuery" @click="physicalSearchQuery = ''" class="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs bg-slate-800 px-2 py-0.5 rounded cursor-pointer">✕ Limpiar</button>
          </div>
          <div class="w-px bg-white/10 my-2"></div>
          <select v-model="physicalCategoryFilter" class="bg-transparent border-none p-3 text-white focus:outline-none cursor-pointer text-sm font-semibold pr-4">
            <option value="All" class="bg-slate-900">Todas las categorías ({{ adminStore.physicalProducts.filter(p => !p.adminOnly && p.categoryId !== 'paginas').length }})</option>
            <option v-for="cat in adminStore.physicalCategories.filter(c => !c.adminOnly && c.id !== 'paginas')" :key="cat.id" :value="cat.id" class="bg-slate-900">
              {{ getCategoryIcon(cat.id, cat.name) }} {{ cat.name }} ({{ cat.cantidad }})
            </option>
          </select>
        </div>

        <button 
          @click="showCartDrawer = true" 
          class="relative bg-gradient-to-r from-amber-400 via-orange-500 to-red-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 font-black px-7 py-3.5 rounded-2xl transition-all shadow-[0_0_20px_rgba(251,191,36,0.3)] flex items-center gap-3 w-full sm:w-auto justify-center cursor-pointer transform active:scale-95 shrink-0"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"></path></svg>
          <span>Mi Pedido</span>
          <span v-if="cartStore.items.length > 0" class="bg-slate-950 text-white text-xs px-2.5 py-0.5 rounded-full font-bold border border-white/20">
            {{ cartStore.items.length }}
          </span>
        </button>
      </div>

      <!-- Banner Cyber Showcase Interactivo del Catálogo Físico -->
      <div class="w-full rounded-3xl overflow-hidden border border-amber-500/30 shadow-2xl relative bg-gradient-to-br from-slate-950 via-slate-900 to-amber-950/40 p-6 sm:p-8 group">
        <!-- Ambient glows -->
        <div class="absolute right-[-5%] top-[-20%] w-72 h-72 bg-amber-500/15 rounded-full blur-3xl pointer-events-none"></div>
        <div class="absolute left-[-5%] bottom-[-20%] w-72 h-72 bg-orange-600/10 rounded-full blur-3xl pointer-events-none"></div>
        
        <div class="relative z-10 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="inline-flex items-center gap-2 bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full">
              <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>📦 TIENDA OFICIAL STREAMEPRO • DESPACHOS A TODO EL PAÍS</span>
            </div>
            <div class="text-xs font-mono text-amber-400 bg-slate-950/90 px-3 py-1 rounded-xl border border-amber-500/30 font-bold">
              {{ adminStore.physicalProducts.filter(p => !p.adminOnly && p.categoryId !== 'paginas').length }} Productos Sincronizados
            </div>
          </div>

          <div class="max-w-3xl">
            <h3 class="text-2xl sm:text-4xl font-black text-white tracking-tight leading-tight">
              Tecnología, Herramientas, Electrónica & Bazar
            </h3>
            <p class="text-slate-300 text-xs sm:text-sm mt-2 leading-relaxed">
              Catálogo oficial con asesoramiento directo y personalizado. Precios transparentes en pesos argentinos. No realices transferencias previas: confirmamos stock y despacho contigo por WhatsApp.
            </p>
          </div>

          <!-- Trust Indicators -->
          <div class="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <div class="flex items-center gap-1.5 bg-slate-900/90 px-3 py-1.5 rounded-xl border border-white/[0.08] text-slate-200">
              <span class="text-amber-400">🚚</span> Envíos a todo el país
            </div>
            <div class="flex items-center gap-1.5 bg-slate-900/90 px-3 py-1.5 rounded-xl border border-white/[0.08] text-slate-200">
              <span class="text-emerald-400">🛡️</span> Garantía de Compra
            </div>
            <div class="flex items-center gap-1.5 bg-slate-900/90 px-3 py-1.5 rounded-xl border border-white/[0.08] text-slate-200">
              <span class="text-sky-400">💬</span> Asesoría WhatsApp Directa
            </div>
            <div class="flex items-center gap-1.5 bg-slate-900/90 px-3 py-1.5 rounded-xl border border-white/[0.08] text-slate-200">
              <span class="text-rose-400">🔥</span> Descuentos Marcados
            </div>
          </div>
        </div>
      </div>

      <!-- SELECCIÓN AVANZADA DE CATEGORÍAS (RIBBON CAROUSEL VISUAL) -->
      <div class="glass-panel rounded-3xl p-4 sm:p-5 border border-amber-500/25 bg-slate-950/70 shadow-xl space-y-3">
        <div class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
          <div class="flex items-center gap-2">
            <span class="text-lg">🏷️</span>
            <div>
              <h4 class="text-white font-black text-sm uppercase tracking-wider flex items-center gap-2">
                <span>Categorías del Catálogo</span>
                <span class="text-[10px] font-mono bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded-full border border-amber-500/30">
                  {{ adminStore.physicalCategories.filter(c => !c.adminOnly && c.id !== 'paginas' && parseInt(c.cantidad || '0') > 0).length }} Rubros
                </span>
              </h4>
              <p class="text-[11px] text-slate-400">Selecciona un rubro para filtrar productos al instante:</p>
            </div>
          </div>

          <div v-if="physicalCategoryFilter !== 'All'" class="flex items-center gap-2">
            <span class="text-xs text-amber-300 font-bold bg-amber-500/10 border border-amber-500/30 px-2.5 py-1 rounded-xl flex items-center gap-1.5">
              <span>Filtro activo:</span>
              <strong class="text-white">{{ adminStore.physicalCategories.find(c => c.id === physicalCategoryFilter)?.name || physicalCategoryFilter }}</strong>
            </span>
            <button 
              type="button"
              @click="physicalCategoryFilter = 'All'" 
              class="text-xs text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 px-2.5 py-1 rounded-xl font-bold cursor-pointer transition-colors"
            >
              ✕ Quitar
            </button>
          </div>
        </div>

        <!-- Carousel / Ribbon Scrollable de Categorías -->
        <div class="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
          <!-- Todas las categorías -->
          <button 
            type="button"
            @click="physicalCategoryFilter = 'All'"
            :class="[
              'px-4 py-2.5 rounded-2xl transition-all shrink-0 cursor-pointer text-xs font-bold flex items-center gap-2 shadow-sm',
              physicalCategoryFilter === 'All' 
                ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 font-black shadow-amber-500/25 ring-2 ring-amber-300 scale-[1.02]' 
                : 'bg-slate-900/90 text-slate-300 hover:text-white border border-white/10 hover:bg-slate-800 hover:border-amber-500/30'
            ]"
          >
            <span class="text-base">🌟</span>
            <span>Todas</span>
            <span class="text-[10px] px-1.5 py-0.5 rounded-full font-mono bg-black/40 text-amber-200 border border-white/10">
              {{ adminStore.physicalProducts.filter(p => !p.adminOnly && p.categoryId !== 'paginas').length }}
            </span>
          </button>

          <!-- Categorías Dinámicas -->
          <button 
            v-for="cat in adminStore.physicalCategories.filter(c => !c.adminOnly && c.id !== 'paginas' && parseInt(c.cantidad || '0') > 0)"
            :key="cat.id"
            type="button"
            @click="physicalCategoryFilter = physicalCategoryFilter === cat.id ? 'All' : cat.id"
            :class="[
              'px-3.5 py-2.5 rounded-2xl transition-all shrink-0 cursor-pointer text-xs font-bold flex items-center gap-2 shadow-sm',
              physicalCategoryFilter === cat.id 
                ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-black shadow-amber-500/25 ring-2 ring-amber-300 scale-[1.02]' 
                : 'bg-slate-900/90 text-slate-300 hover:text-white border border-white/10 hover:bg-slate-800 hover:border-amber-500/30'
            ]"
          >
            <span class="text-base">{{ getCategoryIcon(cat.id, cat.name) }}</span>
            <span>{{ cat.name }}</span>
            <span 
              :class="[
                'text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold',
                physicalCategoryFilter === cat.id ? 'bg-slate-950 text-amber-300' : 'bg-slate-800 text-slate-400 border border-slate-700'
              ]"
            >
              {{ cat.cantidad }}
            </span>
          </button>
        </div>
      </div>

      <!-- FILTRACIÓN POR PRECIOS, ORDENAMIENTO Y ACCIONES RÁPIDAS ("entre otros") -->
      <div class="glass-panel rounded-3xl p-4 sm:p-5 border border-white/[0.08] bg-slate-900/70 shadow-xl space-y-4">
        <div class="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-center">
          <!-- Ordenar Por -->
          <div class="md:col-span-4 flex items-center gap-2 bg-slate-950/80 p-2 rounded-2xl border border-slate-800">
            <span class="text-xs font-bold text-slate-400 pl-2 shrink-0">Ordenar:</span>
            <select 
              v-model="physicalSortBy" 
              class="w-full bg-transparent border-none text-white text-xs font-semibold focus:outline-none cursor-pointer py-1 pr-3"
            >
              <option value="default" class="bg-slate-900">✨ Destacados / Relevancia</option>
              <option value="price_asc" class="bg-slate-900">💲 Menor Precio ($ → $$$)</option>
              <option value="price_desc" class="bg-slate-900">💰 Mayor Precio ($$$ → $)</option>
              <option value="discount_desc" class="bg-slate-900">🔥 Mayor Descuento (% OFF)</option>
              <option value="stock_desc" class="bg-slate-900">📦 Mayor Stock Disponible</option>
              <option value="name_asc" class="bg-slate-900">🔤 Nombre Alfabético (A - Z)</option>
            </select>
          </div>

          <!-- Rango Rápido de Precios -->
          <div class="md:col-span-5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button 
              type="button"
              @click="physicalPriceRange = 'all'; minPriceFilter = ''; maxPriceFilter = ''"
              :class="[
                'px-2.5 py-2 rounded-xl text-[11px] font-bold shrink-0 transition-all cursor-pointer',
                physicalPriceRange === 'all' && !minPriceFilter && !maxPriceFilter
                  ? 'bg-amber-400 text-slate-950 font-black shadow-sm'
                  : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
              ]"
            >
              Todos Precios
            </button>
            <button 
              type="button"
              @click="physicalPriceRange = 'under_15k'; minPriceFilter = ''; maxPriceFilter = ''"
              :class="[
                'px-2.5 py-2 rounded-xl text-[11px] font-bold shrink-0 transition-all cursor-pointer',
                physicalPriceRange === 'under_15k'
                  ? 'bg-amber-400 text-slate-950 font-black shadow-sm'
                  : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
              ]"
            >
              Hasta $15k
            </button>
            <button 
              type="button"
              @click="physicalPriceRange = '15k_to_30k'; minPriceFilter = ''; maxPriceFilter = ''"
              :class="[
                'px-2.5 py-2 rounded-xl text-[11px] font-bold shrink-0 transition-all cursor-pointer',
                physicalPriceRange === '15k_to_30k'
                  ? 'bg-amber-400 text-slate-950 font-black shadow-sm'
                  : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
              ]"
            >
              $15k - $30k
            </button>
            <button 
              type="button"
              @click="physicalPriceRange = '30k_to_60k'; minPriceFilter = ''; maxPriceFilter = ''"
              :class="[
                'px-2.5 py-2 rounded-xl text-[11px] font-bold shrink-0 transition-all cursor-pointer',
                physicalPriceRange === '30k_to_60k'
                  ? 'bg-amber-400 text-slate-950 font-black shadow-sm'
                  : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
              ]"
            >
              $30k - $60k
            </button>
            <button 
              type="button"
              @click="physicalPriceRange = 'over_60k'; minPriceFilter = ''; maxPriceFilter = ''"
              :class="[
                'px-2.5 py-2 rounded-xl text-[11px] font-bold shrink-0 transition-all cursor-pointer',
                physicalPriceRange === 'over_60k'
                  ? 'bg-amber-400 text-slate-950 font-black shadow-sm'
                  : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
              ]"
            >
              + $60k
            </button>
          </div>

          <!-- Filtro Manual Min / Max -->
          <div class="md:col-span-3 flex items-center gap-1.5 bg-slate-950/80 p-1.5 rounded-2xl border border-slate-800 text-xs">
            <span class="text-slate-500 font-bold pl-1">$</span>
            <input 
              v-model="minPriceFilter" 
              type="number" 
              placeholder="Mín" 
              class="w-full bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
              @input="physicalPriceRange = 'custom'"
            >
            <span class="text-slate-600">-</span>
            <input 
              v-model="maxPriceFilter" 
              type="number" 
              placeholder="Máx" 
              class="w-full bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
              @input="physicalPriceRange = 'custom'"
            >
            <button 
              v-if="minPriceFilter || maxPriceFilter" 
              @click="minPriceFilter = ''; maxPriceFilter = ''; physicalPriceRange = 'all'" 
              class="text-slate-500 hover:text-white px-1 font-bold cursor-pointer"
              title="Borrar rango de precios"
            >
              ✕
            </button>
          </div>
        </div>

        <!-- Chips de Filtros Rápidos (Descuentos, Envío Gratis, Stock, Limpiar) -->
        <div class="pt-2 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div class="flex flex-wrap items-center gap-2">
            <button 
              type="button" 
              @click="toggleOnlyDiscounts"
              :class="[
                'px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm',
                onlyDiscountsFilter 
                  ? 'bg-gradient-to-r from-red-500 to-amber-500 text-white font-black shadow-red-500/25 ring-2 ring-amber-400' 
                  : 'bg-slate-950 text-slate-300 hover:text-white border border-slate-800 hover:bg-slate-800'
              ]"
            >
              <span>🔥</span>
              <span>Solo Ofertas % OFF</span>
              <span v-if="physicalDiscountsCount > 0" class="text-[10px] px-1.5 py-0.2 rounded-full font-mono bg-black/40 text-amber-300 border border-amber-400/30">
                {{ physicalDiscountsCount }}
              </span>
            </button>

            <button 
              type="button" 
              @click="toggleFreeShipping"
              :class="[
                'px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm',
                freeShippingFilter 
                  ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-black shadow-emerald-500/25 ring-2 ring-emerald-300' 
                  : 'bg-slate-950 text-slate-300 hover:text-white border border-slate-800 hover:bg-slate-800'
              ]"
            >
              <span>🚚</span>
              <span>Envío Gratis (+$40k)</span>
              <span v-if="physicalFreeShippingCount > 0" class="text-[10px] px-1.5 py-0.2 rounded-full font-mono bg-black/40 text-emerald-300 border border-emerald-400/30">
                {{ physicalFreeShippingCount }}
              </span>
            </button>

            <button 
              type="button" 
              @click="inStockOnlyFilter = !inStockOnlyFilter"
              :class="[
                'px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm',
                inStockOnlyFilter 
                  ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white font-black shadow-sky-500/25 ring-2 ring-sky-300' 
                  : 'bg-slate-950 text-slate-300 hover:text-white border border-slate-800 hover:bg-slate-800'
              ]"
            >
              <span>🟢</span>
              <span>Solo con Stock</span>
              <span v-if="physicalInStockCount > 0" class="text-[10px] px-1.5 py-0.2 rounded-full font-mono bg-black/40 text-sky-300 border border-sky-400/30">
                {{ physicalInStockCount }}
              </span>
            </button>
          </div>

          <!-- Botón Limpiar Todos los Filtros si hay alguno activo -->
          <button 
            v-if="activePhysicalFiltersCount > 0"
            type="button"
            @click="resetPhysicalFilters"
            class="px-3 py-1.5 rounded-xl text-xs font-bold bg-red-950/60 hover:bg-red-900 text-red-300 hover:text-white border border-red-500/40 transition-colors flex items-center gap-1.5 cursor-pointer shadow-sm ml-auto"
          >
            <span>↺</span>
            <span>Limpiar Filtros ({{ activePhysicalFiltersCount }})</span>
          </button>
        </div>
      </div>

      <!-- Barra de Resumen y Paginación Superior del Catálogo Físico -->
      <div id="catalogo-fisico-grid" class="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 text-xs">
        <div class="flex items-center gap-2 text-slate-400">
          <span class="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse"></span>
          <span>Mostrando</span>
          <span class="font-bold text-white font-mono">{{ filteredPhysicalProducts.length === 0 ? 0 : (((physicalCurrentPage - 1) * (physicalItemsPerPage === 'all' ? filteredPhysicalProducts.length : physicalItemsPerPage)) + 1) }} - {{ Math.min(physicalCurrentPage * (physicalItemsPerPage === 'all' ? filteredPhysicalProducts.length : physicalItemsPerPage), filteredPhysicalProducts.length) }}</span>
          <span>de</span>
          <span class="font-bold text-amber-400 font-mono">{{ filteredPhysicalProducts.length }}</span>
          <span>productos</span>
          <span v-if="physicalTotalPages > 1" class="text-slate-500 font-mono">
            (Pág. {{ physicalCurrentPage }} de {{ physicalTotalPages }})
          </span>
        </div>

        <div class="flex items-center gap-3">
          <div class="flex items-center gap-1.5 text-slate-400">
            <span class="text-[11px]">Por página:</span>
            <select v-model="physicalItemsPerPage" class="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-white text-xs font-mono focus:outline-none cursor-pointer">
              <option :value="12">12</option>
              <option :value="16">16</option>
              <option :value="24">24</option>
              <option :value="32">32</option>
              <option :value="48">48</option>
              <option value="all">Todos</option>
            </select>
          </div>

          <div v-if="physicalTotalPages > 1" class="flex items-center gap-1">
            <button 
              type="button"
              @click="changePhysicalPage(physicalCurrentPage - 1)" 
              :disabled="physicalCurrentPage <= 1"
              class="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 text-slate-200 font-bold cursor-pointer transition-colors"
              title="Página anterior"
            >
              ‹ Ant
            </button>
            <span class="px-2 py-1 bg-slate-950 font-mono text-amber-400 font-bold border border-slate-800 rounded-lg">
              {{ physicalCurrentPage }} / {{ physicalTotalPages }}
            </span>
            <button 
              type="button"
              @click="changePhysicalPage(physicalCurrentPage + 1)" 
              :disabled="physicalCurrentPage >= physicalTotalPages"
              class="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 text-slate-200 font-bold cursor-pointer transition-colors"
              title="Página siguiente"
            >
              Sig ›
            </button>
          </div>
        </div>
      </div>

      <!-- Banner Selección Compartida Físicos -->
      <div v-if="sharedSelectionProdIds.length > 0" class="mb-4 flex flex-wrap items-center justify-between gap-2 bg-amber-500/15 border border-amber-400/40 rounded-2xl px-4 py-3 text-xs">
        <div class="flex items-center gap-2 text-amber-200 font-bold">
          <span>🎯</span>
          <span>Mostrando selección compartida ({{ sharedSelectionProdIds.length }} productos)</span>
        </div>
        <button type="button" @click="sharedSelectionProdIds = []" class="px-3 py-1 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black cursor-pointer">
          Ver catálogo completo
        </button>
      </div>

      <!-- Estado Vacío si no hay coincidencias -->
      <div v-if="filteredPhysicalProducts.length === 0" class="text-center py-12 bg-slate-900/40 rounded-3xl border border-slate-800 border-dashed space-y-3">
        <span class="text-4xl block">📦</span>
        <h4 class="text-white font-black text-base">No se encontraron productos físicos</h4>
        <p class="text-xs text-slate-400 max-w-md mx-auto">No hay resultados para los filtros actuales. Prueba limpiando la búsqueda o los filtros de precio aplicados.</p>
        <button 
          type="button"
          @click="resetPhysicalFilters" 
          class="bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs px-5 py-2.5 rounded-xl transition cursor-pointer shadow-md inline-flex items-center gap-1.5"
        >
          <span>Restablecer Filtros y Ver Todos ({{ adminStore.physicalProducts.filter(p => !p.adminOnly && p.categoryId !== 'paginas').length }})</span>
        </button>
      </div>

      <!-- Grid de Productos Físicos (2 columnas en móviles, 4 en desktop) -->
      <div v-else class="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-5">
        <div 
          v-for="item in paginatedPhysicalProducts" 
          :key="item.id" 
          class="bg-slate-900/80 rounded-xl sm:rounded-2xl border border-white/[0.08] overflow-hidden flex flex-col justify-between hover:border-amber-400/40 hover:-translate-y-1 transition-all duration-300 shadow-lg group relative"
        >
          <!-- Envío Gratis Badge si corresponde -->
          <div v-if="item.priceNumeric >= 40000" class="absolute top-2 left-2 sm:top-3 sm:left-3 bg-emerald-500 text-slate-950 text-[8px] sm:text-[10px] font-black px-1.5 sm:px-2 py-0.5 rounded-full shadow-md z-10">
            ENVÍO GRATIS
          </div>

          <!-- Badge Descuento / Oferta -->
          <div v-if="item.hasDiscount && item.discountPercentage > 0" class="absolute top-2 right-2 sm:top-3 sm:right-3 bg-red-600 text-white text-[8px] sm:text-[10px] font-black px-1.5 sm:px-2 py-0.5 rounded-full shadow-md z-10 flex items-center gap-0.5">
            <span>🔥</span> {{ item.discountPercentage }}% OFF
          </div>

          <!-- Imagen del Producto (Contenedor Encuadrado Elegante) -->
          <div class="w-full p-2 sm:p-2.5 pb-0 cursor-pointer" @click="openPhysicalModal(item)">
            <div class="w-full h-36 sm:h-48 rounded-xl bg-gradient-to-br from-white via-slate-50 to-slate-100 border border-white/20 shadow-inner flex items-center justify-center p-2.5 sm:p-3.5 overflow-hidden relative group-hover:shadow-amber-500/10 transition-all">
              <img 
                :src="item.image" 
                :alt="item.name" 
                class="max-h-full max-w-full object-contain drop-shadow-sm group-hover:scale-105 transition-transform duration-300"
                loading="lazy"
              >
            </div>
          </div>

          <!-- Información y Precios -->
          <div class="p-2 sm:p-4 flex flex-col flex-1 justify-between space-y-1.5 sm:space-y-3">
            <div>
              <!-- Badges de SKU, Stock y Variantes -->
              <div class="flex flex-wrap items-center gap-1 mb-1.5">
                <span v-if="item.sku" class="text-[9px] font-mono text-slate-400 bg-slate-800/90 px-1.5 py-0.5 rounded border border-slate-700/60 truncate max-w-[120px]" :title="'SKU: ' + item.sku">
                  SKU: {{ item.sku }}
                </span>
                <span class="text-[9px] font-bold px-1.5 py-0.5 rounded" :class="(item.stock || 0) > 10 ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30' : 'bg-amber-500/10 text-amber-400 border border-amber-500/30'">
                  Stock: {{ item.stock || 0 }} un.
                </span>
                <span v-if="item.variables && item.variables.length > 1" class="text-[9px] font-semibold text-sky-300 bg-sky-950/60 border border-sky-800/60 px-1.5 py-0.5 rounded">
                  {{ item.variables.length }} opciones
                </span>
              </div>

              <h4 class="font-bold text-white text-[11px] sm:text-sm line-clamp-2 leading-snug cursor-pointer hover:text-amber-300 transition-colors" @click="openPhysicalModal(item)">
                {{ item.name }}
              </h4>
              <button 
                type="button"
                @click.stop="openPhysicalModal(item)"
                class="text-[10px] sm:text-[11px] font-semibold text-amber-400/90 hover:text-amber-300 mt-1 flex items-center gap-1 cursor-pointer hover:underline"
              >
                <span>📋</span>
                <span>Ver Ficha Técnica</span>
              </button>
            </div>

            <div class="pt-1.5 sm:pt-2 border-t border-slate-800">
              <div class="flex flex-col mb-1.5 sm:mb-2.5">
                <div class="flex items-center justify-between">
                  <span class="text-[9px] sm:text-xs text-slate-400">Oferta:</span>
                  <span class="text-xs sm:text-lg font-black text-amber-400 font-mono">{{ item.price }}</span>
                </div>
                <div v-if="item.hasDiscount && item.originalPrice" class="flex items-center justify-between text-[10px] sm:text-xs text-slate-400">
                  <span class="text-[9px] text-slate-500">Real de Lista:</span>
                  <span class="line-through text-slate-400 font-mono">{{ item.originalPrice }}</span>
                </div>
              </div>

              <!-- Botones de Acción: Ver Más, Agregar y Compartir Link -->
              <div class="space-y-1 sm:space-y-2">
                <div class="flex gap-1 sm:gap-2">
                  <button 
                    @click="openPhysicalModal(item)" 
                    class="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] sm:text-xs font-bold py-1.5 sm:py-2 rounded-lg sm:rounded-xl transition-colors border border-slate-700 flex items-center justify-center gap-1 cursor-pointer active:scale-95"
                  >
                    <span>📋</span>
                    <span>Ficha</span>
                  </button>
                  <button 
                    @click="addPhysicalToCart(item, 1)" 
                    class="flex-1 bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] sm:text-xs font-black py-1.5 sm:py-2 rounded-lg sm:rounded-xl transition-all shadow flex items-center justify-center gap-1 cursor-pointer active:scale-95"
                  >
                    <span>🛒</span>
                    <span>+ Carrito</span>
                  </button>
                </div>

                <!-- Botonera de Compartir y Acciones -->
                <div class="flex gap-1.5 pt-1">
                  <button 
                    @click="openSharePlaqueForPhysical(item)" 
                    class="flex-1 bg-gradient-to-r from-indigo-600/30 to-purple-600/30 hover:from-indigo-600/50 hover:to-purple-600/50 text-[10px] sm:text-xs font-black py-1.5 sm:py-2 rounded-xl border border-indigo-400/40 hover:border-indigo-300 text-indigo-200 hover:text-white transition-all flex items-center justify-center gap-1 cursor-pointer active:scale-95 group/btn"
                    title="Compartir placa con logo oficial sobre el producto"
                  >
                    <span class="text-xs group-hover/btn:scale-125 transition-transform">📤</span>
                    <span>Compartir Placa</span>
                  </button>
                  <button 
                    @click="shareProductWhatsApp(item)" 
                    class="bg-emerald-600/25 hover:bg-emerald-600/45 text-emerald-300 hover:text-white text-xs font-bold px-2 sm:px-2.5 py-1.5 sm:py-2 rounded-xl border border-emerald-400/40 transition-colors shrink-0 cursor-pointer active:scale-95"
                    title="Compartir directo por WhatsApp"
                  >
                    💬
                  </button>
                  <button 
                    @click="copyShareProductUrl(item)" 
                    class="bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-amber-300 text-xs font-bold px-2 sm:px-2.5 py-1.5 sm:py-2 rounded-xl border border-white/10 transition-colors shrink-0 flex items-center justify-center cursor-pointer active:scale-95"
                    title="Copiar enlace directo"
                  >
                    🔗
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Paginación Inferior del Catálogo Físico -->
      <div v-if="filteredPhysicalProducts.length > 0" class="pt-6 border-t border-slate-800 flex flex-col md:flex-row items-center justify-between gap-4 text-xs">
        <div class="flex items-center gap-2 text-slate-400">
          <span>Mostrando</span>
          <span class="font-bold text-white font-mono">{{ ((physicalCurrentPage - 1) * (physicalItemsPerPage === 'all' ? filteredPhysicalProducts.length : physicalItemsPerPage)) + 1 }} - {{ Math.min(physicalCurrentPage * (physicalItemsPerPage === 'all' ? filteredPhysicalProducts.length : physicalItemsPerPage), filteredPhysicalProducts.length) }}</span>
          <span>de</span>
          <span class="font-bold text-amber-400 font-mono">{{ filteredPhysicalProducts.length }}</span>
          <span>productos</span>
          <span v-if="activePhysicalFiltersCount > 0" class="text-[10px] bg-amber-500/15 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-full font-bold ml-1">
            Filtrados ({{ activePhysicalFiltersCount }})
          </span>
        </div>

        <div class="flex flex-wrap items-center justify-center gap-3">
          <div class="flex items-center gap-1.5 text-slate-400">
            <span class="text-[11px]">Por pág:</span>
            <select v-model="physicalItemsPerPage" class="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white text-xs font-mono focus:outline-none cursor-pointer">
              <option :value="12">12</option>
              <option :value="16">16</option>
              <option :value="24">24</option>
              <option :value="32">32</option>
              <option :value="48">48</option>
              <option value="all">Todos</option>
            </select>
          </div>

          <div v-if="physicalTotalPages > 1" class="flex items-center gap-1">
            <button 
              type="button"
              @click="changePhysicalPage(1)" 
              :disabled="physicalCurrentPage <= 1"
              class="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 text-slate-200 font-bold cursor-pointer transition-colors"
              title="Primera página"
            >
              ««
            </button>
            <button 
              type="button"
              @click="changePhysicalPage(physicalCurrentPage - 1)" 
              :disabled="physicalCurrentPage <= 1"
              class="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 text-slate-200 font-bold cursor-pointer transition-colors"
              title="Página anterior"
            >
              ‹ Anterior
            </button>

            <!-- Números de Página con Elipsis -->
            <template v-for="(p, idx) in visiblePhysicalPages" :key="idx">
              <span v-if="p === '...'" class="px-2 py-1 text-slate-500 font-mono">...</span>
              <button 
                v-else
                type="button"
                @click="changePhysicalPage(p)"
                :class="[
                  'px-3.5 py-1.5 rounded-lg font-bold text-xs font-mono transition-all cursor-pointer',
                  physicalCurrentPage === p 
                    ? 'bg-amber-400 text-slate-950 shadow-md shadow-amber-400/25 font-black ring-2 ring-amber-300' 
                    : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                ]"
              >
                {{ p }}
              </button>
            </template>

            <button 
              type="button"
              @click="changePhysicalPage(physicalCurrentPage + 1)" 
              :disabled="physicalCurrentPage >= physicalTotalPages"
              class="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 text-slate-200 font-bold cursor-pointer transition-colors"
              title="Página siguiente"
            >
              Siguiente ›
            </button>
            <button 
              type="button"
              @click="changePhysicalPage(physicalTotalPages)" 
              :disabled="physicalCurrentPage >= physicalTotalPages"
              class="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 text-slate-200 font-bold cursor-pointer transition-colors"
              title="Última página"
            >
              »»
            </button>
          </div>
        </div>
      </div>

      <!-- Banner de Navegación Cruzada hacia Suscripciones y Combos -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-6 border-t border-white/[0.08]">
        <RouterLink 
          :to="getSectionLink('suscripciones')" 
          class="p-5 rounded-2xl bg-gradient-to-r from-sky-950/60 via-slate-900 to-blue-950/40 border border-sky-500/30 hover:border-sky-500/60 transition-all flex items-center justify-between group shadow-lg cursor-pointer"
        >
          <div class="flex items-center gap-3.5">
            <span class="text-3xl group-hover:scale-110 transition-transform">🎬</span>
            <div>
              <h4 class="text-sm font-black text-white group-hover:text-sky-300 transition-colors">Suscripciones Digitales 4K</h4>
              <p class="text-xs text-slate-400 mt-0.5">Entrega de 10 min a 1 hora con PIN oficial exclusivo</p>
            </div>
          </div>
          <span class="text-sky-300 font-bold text-xs group-hover:translate-x-1 transition-transform shrink-0">Ver Suscripciones →</span>
        </RouterLink>

        <RouterLink 
          :to="getSectionLink('combos')" 
          class="p-5 rounded-2xl bg-gradient-to-r from-purple-950/60 via-slate-900 to-pink-950/40 border border-pink-500/30 hover:border-pink-500/60 transition-all flex items-center justify-between group shadow-lg cursor-pointer"
        >
          <div class="flex items-center gap-3.5">
            <span class="text-3xl group-hover:scale-110 transition-transform">🎁</span>
            <div>
              <h4 class="text-sm font-black text-white group-hover:text-pink-300 transition-colors">Paquetes & Combos en Oferta</h4>
              <p class="text-xs text-slate-400 mt-0.5">Combos multimarcas con hasta 35% de descuento</p>
            </div>
          </div>
          <span class="text-pink-300 font-bold text-xs group-hover:translate-x-1 transition-transform shrink-0">Ver Combos →</span>
        </RouterLink>
      </div>
      </template>
    </div>

    <!-- ==================== SECCIÓN DEDICADA: SORTEOS OFICIALES & EMBAJADORES CON DESCUENTO ==================== -->
    <div v-else-if="currentPageSection === 'sorteos'" id="sorteos-descuentos" class="space-y-8">
      <GiveawaysSection :reseller-ref="clientForm.selectedResellerId || 'DIRECT'" />
    </div>

    <!-- MODAL DE ELECCIÓN DE PLAN -->
    <div v-if="showConfigModal" class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div class="bg-slate-900 border border-slate-700 w-full max-w-lg rounded-3xl p-6 shadow-2xl relative space-y-5 max-h-[90vh] overflow-y-auto overscroll-contain custom-scrollbar">
        <!-- Cabecera con Marca Oficial -->
        <div class="flex justify-between items-start border-b border-slate-800 pb-3.5">
          <div class="flex items-center gap-3">
            <div 
              v-if="selectedProduct" 
              class="w-10 h-10 rounded-2xl flex items-center justify-center bg-slate-950 border border-white/10 shadow-inner shrink-0"
              v-html="getStreamingMeta(selectedProduct.platform).iconSvg"
            ></div>
            <div>
              <div class="flex items-center gap-2">
                <span :class="['text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border', getStreamingMeta(selectedProduct.platform).badgeClass]">
                  {{ getStreamingMeta(selectedProduct.platform).badge }}
                </span>
                <span class="text-[9px] font-mono font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                  {{ getStreamingMeta(selectedProduct.platform).deliveryBadge || '🟢 10-15m' }}
                </span>
              </div>
              <h3 class="text-lg sm:text-xl font-black text-white mt-1">{{ selectedProduct.name }}</h3>
            </div>
          </div>
          <button @click="showConfigModal = false" type="button" class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700/80 shadow-md flex items-center justify-center text-sm sm:text-base font-bold transition-all shrink-0 cursor-pointer ml-auto" title="Cerrar ventana">✕</button>
        </div>

        <!-- Selector Visual de Planes con Precios Dinámicos de Catálogo -->
        <div class="space-y-2.5">
          <div class="flex items-center justify-between">
            <label class="block text-xs font-bold uppercase text-slate-400 tracking-wider">
              Modalidades y Precios Disponibles
            </label>
            <button 
              type="button" 
              @click="openStreamingInfo(selectedProduct)" 
              class="text-[11px] font-bold text-sky-400 hover:text-sky-300 flex items-center gap-1 transition cursor-pointer"
            >
              <span>ℹ️</span>
              <span>Ficha Técnica Completa</span>
            </button>
          </div>
          <div class="grid grid-cols-1 gap-2.5">
            <div 
              v-for="(plan, pKey) in currentSelectedProductPlans" 
              :key="pKey"
              @click="selectedPlanKey = pKey; onPlanChange()"
              :class="[
                'p-3.5 sm:p-4 rounded-2xl border-2 cursor-pointer transition-all flex items-center justify-between relative overflow-hidden',
                selectedPlanKey === pKey 
                  ? 'bg-sky-500/15 border-brand-accent text-white shadow-[0_0_20px_rgba(56,189,248,0.25)]' 
                  : 'bg-slate-950/80 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-950'
              ]"
            >
              <!-- Badge MÁS ELEGIDO si es perfil individual o primer plan -->
              <span 
                v-if="pKey === '1_perfil' || pKey === 'perfil_extra'"
                class="absolute top-0 right-0 bg-gradient-to-r from-amber-500 to-emerald-500 text-slate-950 text-[9px] font-black uppercase px-2 py-0.5 rounded-bl-lg tracking-wider"
              >
                ⭐ MÁS ELEGIDO
              </span>

              <div class="flex items-center gap-3">
                <div :class="['w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0', selectedPlanKey === pKey ? 'border-brand-accent bg-brand-accent' : 'border-slate-600']">
                  <div v-if="selectedPlanKey === pKey" class="w-2 h-2 rounded-full bg-slate-950"></div>
                </div>
                <div>
                  <div class="flex items-center gap-2 flex-wrap">
                    <span class="font-black text-sm text-white">{{ plan.label }}</span>
                    <span class="text-[10px] font-bold font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                      {{ (plan.units && plan.units > 1) ? `📺 ${plan.units} Pantallas` : '📱 1 Pantalla' }}
                    </span>
                    <span
                      v-if="plan.savingsPercent > 0"
                      class="text-[9px] font-black font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                    >
                      -{{ plan.savingsPercent }}% OFF
                    </span>
                  </div>
                  <div class="text-[11px] text-slate-400 mt-0.5">{{ getPlanFeatureHint(plan) }}</div>
                </div>
              </div>
              <div class="text-right shrink-0">
                <div
                  v-if="plan.officialFinalPrice > plan.clientPrice"
                  class="text-[10px] text-slate-500 line-through font-mono"
                  :title="plan.officialTaxLabel"
                >
                  Oficial AR c/ imp.: ${{ Number(plan.officialFinalPrice || 0).toLocaleString() }}
                </div>
                <div class="font-black text-base text-brand-accent font-mono">
                  ${{ Number(plan.clientPrice || 0).toLocaleString() }} <span class="text-[10px] font-normal text-slate-400">ARS</span>
                </div>
                <div v-if="plan.savingsAmount > 0" class="text-[10px] text-emerald-400 font-bold tracking-wider">
                  ✓ Ahorrás ${{ Number(plan.savingsAmount || 0).toLocaleString() }}
                </div>
                <div v-else class="text-[10px] text-emerald-400 font-bold uppercase tracking-wider flex items-center justify-end gap-1">
                  <span>✓</span> Garantía 30d
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Desglose de Servicio Oficial StreamePro -->
        <div class="bg-slate-950/80 border border-slate-800 rounded-2xl p-3.5 space-y-2.5 text-xs text-slate-300">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2 font-black text-white text-xs">
              <span>🛡️</span>
              <span>{{ getStreamingMeta(selectedProduct.platform).warranty || (selectedProduct?.platform?.includes('Netflix') ? 'Garantía Oficial Netflix Argentina' : 'Garantía Oficial StreamePro') }}</span>
            </div>
            <span class="text-[10px] font-mono font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
              {{ getStreamingMeta(selectedProduct.platform).deliveryBadge || '🟢 Entrega 10-15m' }}
            </span>
          </div>

          <div class="flex items-center gap-2 bg-slate-900/90 border border-slate-700/80 rounded-xl px-2.5 py-1.5" :class="getStreamingMeta(selectedProduct.platform).badgeClass">
            <span class="text-xs">📺</span>
            <span class="font-black text-white">Calidad: {{ getStreamingMeta(selectedProduct.platform).badge || '4K ULTRA HD • HDR10' }}</span>
            <span class="ml-auto text-[10px] text-emerald-400 font-mono font-bold">{{ getStreamingMeta(selectedProduct.platform).deliveryBadge || '🟢 10-15m' }}</span>
          </div>

          <!-- Puntos clave / Highlights dinámicos configurados desde Admin -->
          <div v-if="getStreamingMeta(selectedProduct.platform).highlights?.length" class="space-y-1.5 pt-1 text-[11px]">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-slate-300">
              <div 
                v-for="(hl, hIdx) in getStreamingMeta(selectedProduct.platform).highlights" 
                :key="hIdx"
                class="flex items-center gap-1.5 bg-slate-900/80 p-2 rounded-xl border border-slate-800"
                :class="{ 'col-span-1 sm:col-span-2': hIdx === getStreamingMeta(selectedProduct.platform).highlights.length - 1 && getStreamingMeta(selectedProduct.platform).highlights.length % 2 !== 0 }"
              >
                <span class="text-emerald-400 font-black shrink-0">✓</span>
                <span class="text-[11px] leading-tight">{{ hl }}</span>
              </div>
            </div>
          </div>

          <!-- Resto de plataformas fallback si no tienen highlights -->
          <div v-else class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-400 pt-1">
            <div class="flex items-start gap-1.5">
              <span class="text-emerald-400 font-bold">✓</span>
              <span><strong>PIN Privado Exclusivo:</strong> Nadie altera tus perfiles ni tu historial.</span>
            </div>
            <div class="flex items-start gap-1.5">
              <span class="text-emerald-400 font-bold">✓</span>
              <span><strong>Renovación Cómoda:</strong> Conservá tu misma cuenta mes a mes.</span>
            </div>
          </div>
        </div>

        <!-- Campo de Correo Personal para Activaciones (CANVA, YouTube Premium, etc.) -->
        <div v-if="selectedProduct?.requiresActivationEmail || selectedProduct?.platform === 'Canva Pro' || selectedProduct?.platform === 'YouTube Premium'" class="bg-indigo-950/40 border border-indigo-500/40 rounded-xl p-3.5 space-y-2">
          <div class="flex items-center gap-2 text-indigo-300 font-bold text-xs uppercase tracking-wider">
            <span>✉️</span>
            <span>Correo para Recibir tu Cuenta</span>
          </div>
          <p class="text-[11px] text-slate-300 leading-relaxed">
            Ingresa el correo electrónico asociado a tu cuenta de {{ selectedProduct.name }} donde recibirás la invitación o activación oficial:
          </p>
          <div>
            <label class="block text-[10px] font-bold text-slate-400 uppercase mb-1">
              Tu Correo Personal (Gmail/Canva) <span class="text-rose-400">*</span>
            </label>
            <input 
              v-model="activationEmail" 
              type="email" 
              placeholder="ejemplo@gmail.com"
              class="w-full bg-slate-900 border border-indigo-500/50 focus:border-brand-accent rounded-xl p-3 text-white text-xs font-mono outline-none"
              required
            >
          </div>
        </div>

                <!-- Total y Añadir a la Orden con opción directa de WhatsApp -->
        <div class="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between bg-slate-950 p-4 rounded-2xl border border-slate-800">
          <div>
            <p class="text-xs text-slate-400 font-medium">Modalidad seleccionada:</p>
            <div
              v-if="currentSelectedProductPlans[selectedPlanKey]?.officialFinalPrice > currentSelectedProductPlans[selectedPlanKey]?.clientPrice"
              class="text-[11px] font-mono text-slate-500 mt-0.5"
            >
              Oficial AR c/ imp.: <span class="line-through">${{ Number(currentSelectedProductPlans[selectedPlanKey]?.officialFinalPrice || 0).toLocaleString() }} ARS</span>
            </div>
            <div class="flex items-baseline gap-1.5 mt-0.5 flex-wrap">
              <span class="text-2xl font-black text-brand-accent font-mono">
                ${{ Number(currentSelectedProductPlans[selectedPlanKey]?.clientPrice || 0).toLocaleString() }}
              </span>
              <span class="text-xs text-slate-400 font-normal font-mono">ARS/mes</span>
              <span
                v-if="currentSelectedProductPlans[selectedPlanKey]?.savingsAmount > 0"
                class="text-[10px] font-black font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
              >
                Ahorrás ${{ Number(currentSelectedProductPlans[selectedPlanKey]?.savingsAmount || 0).toLocaleString() }} ({{ currentSelectedProductPlans[selectedPlanKey]?.savingsPercent }}% OFF)
              </span>
            </div>
            <p class="text-[10px] text-emerald-400 font-bold mt-0.5">🛡️ Garantía de reposición 30 días</p>
          </div>
          <div class="flex gap-2 w-full sm:w-auto">
            <button 
              type="button" 
              @click="orderStreamingViaWhatsApp" 
              class="flex-1 sm:flex-initial bg-emerald-600 hover:bg-emerald-500 text-white font-black px-4 py-3 rounded-xl transition text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-md active:scale-95"
              title="Pedir directo por WhatsApp"
            >
              <span>💬</span>
              <span>Pedir por WhatsApp</span>
            </button>
            <button 
              type="button" 
              @click="confirmAddToCart" 
              class="flex-1 sm:flex-initial bg-gradient-to-r from-sky-400 to-emerald-400 hover:from-sky-300 hover:to-emerald-300 text-slate-950 font-black px-5 py-3 rounded-xl transition-all shadow-md text-xs sm:text-sm cursor-pointer flex items-center justify-center gap-1.5 active:scale-95"
            >
              <span>+ Añadir al Carrito</span>
              <span>→</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- MODAL CARRITO PREVIO AL ENVÍO -->
    <div v-if="showCartDrawer" class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div class="bg-slate-900 border border-slate-700 w-full max-w-2xl rounded-2xl p-6 shadow-2xl relative space-y-6 max-h-[90vh] overflow-y-auto overscroll-contain custom-scrollbar">
        <div class="flex justify-between items-center border-b border-slate-800 pb-4">
          <div class="flex items-center gap-2">
            <svg class="w-6 h-6 text-brand-accent" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"></path></svg>
            <h3 class="text-xl font-black text-white">Carrito de Compras</h3>
          </div>
          <button @click="showCartDrawer = false" type="button" class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700/80 shadow-md flex items-center justify-center text-sm sm:text-base font-bold transition-all shrink-0 cursor-pointer ml-auto" title="Cerrar ventana">✕</button>
        </div>

        <div v-if="cartStore.items.length === 0" class="text-center py-12 text-slate-500">
          <p class="text-sm">Tu carrito no tiene ítems añadidos aún.</p>
        </div>

        <div v-else class="space-y-4">
          <div class="space-y-3 max-h-[280px] overflow-y-auto pr-2 custom-scrollbar">
            <div v-for="(item, index) in cartStore.items" :key="index" class="bg-slate-950 p-4 rounded-xl border border-slate-800 flex justify-between items-start gap-4">
              <div class="space-y-1 flex-1">
                <div class="flex items-center gap-2">
                  <img v-if="item.image" :src="item.image" :alt="item.name" class="w-8 h-8 object-contain bg-white rounded p-0.5 shrink-0">
                  <h4 class="font-bold text-white text-sm line-clamp-1">{{ item.name }}</h4>
                  <span :class="['text-[10px] font-black uppercase px-2 py-0.5 rounded', item.itemType === 'physical' ? 'bg-amber-400/20 text-amber-300' : 'bg-brand-accent/20 text-brand-accent']">
                    {{ item.planLabel }}
                  </span>
                  <span v-if="item.units > 1 && item.itemType !== 'physical'" class="text-[10px] bg-slate-800 text-amber-300 font-bold px-2 py-0.5 rounded">
                    {{ item.pinPreference === 'same' ? 'Mismo PIN' : 'PINs Distintos' }}
                  </span>
                </div>
                
                <div v-if="item.itemType !== 'physical'" class="flex items-center gap-1.5 text-[11px] text-slate-400 pt-0.5">
                  <span class="text-emerald-400 font-bold">✓</span> {{ item.itemType === 'gaming' ? 'Licencia oficial y garantía StreamePro' : 'Perfil y PIN oficial asignados al entregar' }}
                </div>

                <div class="text-xs text-slate-400 pt-1">
                  Precio unitario: <strong class="text-white">${{ Number(item.clientPrice).toLocaleString() }} ARS</strong>
                </div>
              </div>

              <div class="flex flex-col items-end gap-2">
                <div class="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg p-1">
                  <button @click="cartStore.updateItemQuantity(index, -1)" class="w-6 h-6 flex items-center justify-center text-slate-400 hover:text-white font-bold bg-slate-800 rounded">-</button>
                  <span class="text-xs font-bold px-1 text-white">{{ item.quantity }}</span>
                  <button @click="cartStore.updateItemQuantity(index, 1)" class="w-6 h-6 flex items-center justify-center text-slate-400 hover:text-white font-bold bg-slate-800 rounded">+</button>
                </div>
                <button @click="cartStore.removeItem(index)" class="text-xs text-red-400 hover:underline">Eliminar</button>
              </div>
            </div>
          </div>

          <!-- Código Promocional / Cupón de Descuento -->
          <div class="bg-slate-950/90 p-3.5 rounded-xl border border-slate-800 space-y-2">
            <div class="flex items-center justify-between text-xs">
              <span class="font-bold text-slate-300 flex items-center gap-1.5">
                <span>🎁</span>
                <span>¿Tienes un Cupón de Descuento?</span>
              </span>
              <span v-if="!cartStore.appliedCoupon" class="text-[10px] text-amber-300 font-mono">Ej: BIENVENIDO10 / GAMER5</span>
            </div>
            <div v-if="cartStore.appliedCoupon" class="bg-emerald-500/15 border border-emerald-500/30 rounded-lg px-3 py-2 text-xs space-y-1">
              <div class="flex items-center justify-between">
                <div>
                  <strong class="text-emerald-300 font-mono">✓ {{ cartStore.appliedCoupon.code }}</strong>
                  <span class="text-slate-300 ml-1.5">{{ cartStore.appliedCoupon.description }}</span>
                </div>
                <button type="button" @click="clearActivePromo()" class="text-rose-400 hover:text-rose-300 font-bold text-[11px] cursor-pointer">Quitar ✕</button>
              </div>
              <p v-if="cartStore.couponBreakdown?.cappedByMaxDiscount" class="text-[10px] text-amber-300">
                ℹ️ Descuento ajustado al tope máximo por operación del código.
              </p>
              <p v-else-if="cartStore.couponBreakdown?.cappedByStackLimit" class="text-[10px] text-slate-400">
                ℹ️ Ajustado al tope máximo combinado de descuento permitido ({{ adminStore.marketingCampaign?.maxCombinedDiscountPct || 35 }}%).
              </p>
            </div>
            <div v-else class="flex gap-2">
              <input
                v-model="promoCodeInput"
                @keyup.enter="applyCartPromoCode"
                type="text"
                placeholder="Ingresa tu código promo..."
                class="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono uppercase outline-none focus:border-brand-accent"
              >
              <button
                type="button"
                @click="applyCartPromoCode"
                class="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs transition cursor-pointer"
              >
                Aplicar
              </button>
            </div>
          </div>

          <div class="bg-slate-950 p-4 rounded-xl space-y-2 text-sm border border-slate-800">
            <div class="flex justify-between text-slate-400">
              <span>Subtotal:</span>
              <span class="text-white font-semibold">${{ cartStore.subtotal.toLocaleString() }} ARS</span>
            </div>
            <div v-if="cartStore.volumeDiscountAmount > 0" class="flex justify-between text-emerald-400 font-bold bg-emerald-400/10 p-2 rounded-lg text-xs">
              <span>Descuento Volumen Streaming ({{ cartStore.discountPercentage }}%):</span>
              <span>- ${{ cartStore.volumeDiscountAmount.toLocaleString() }} ARS</span>
            </div>
            <div v-if="cartStore.couponDiscountAmount > 0" class="flex justify-between text-amber-300 font-bold bg-amber-500/10 p-2 rounded-lg text-xs border border-amber-500/20">
              <span>Cupón ({{ cartStore.appliedCoupon?.code }}):</span>
              <span>- ${{ cartStore.couponDiscountAmount.toLocaleString() }} ARS</span>
            </div>
            <div class="flex justify-between items-center text-lg font-black border-t border-slate-800 pt-2 text-white">
              <span>Total Final:</span>
              <span class="text-brand-accent text-2xl">${{ Math.round(cartStore.total).toLocaleString() }} ARS</span>
            </div>
          </div>

          <button
            type="button"
            @click="openSharePlaqueForCart()"
            class="w-full py-2.5 px-3 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/30 text-indigo-300 hover:text-white border border-indigo-500/30 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition"
          >
            <span>📤 Compartir Selección en Placa con Logo ({{ cartStore.items.length }})</span>
          </button>

          <div class="flex gap-3">
            <button @click="showCartDrawer = false" class="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold py-3 rounded-xl transition-all text-sm">
              Seguir Comprando
            </button>
            <button @click="openCheckoutForm" class="flex-1 bg-brand-accent hover:bg-sky-400 text-slate-950 font-black py-3 rounded-xl transition-all shadow-lg text-sm flex items-center justify-center gap-2">
              <span>Continuar al Pago</span>
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path></svg>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- MODAL CHECKOUT: CON DATOS COMPLETOS DEL REVENDEDOR PARA CONFIRMAR PAGOS -->
    <div v-if="showCheckoutModal" class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div class="bg-slate-900 border border-slate-700 w-full max-w-xl rounded-2xl p-6 sm:p-7 shadow-2xl relative space-y-5 max-h-[90vh] overflow-y-auto overscroll-contain custom-scrollbar">
        <div class="flex justify-between items-start border-b border-slate-800 pb-3">
          <div>
            <div class="flex items-center gap-2">
              <h3 class="text-xl font-black text-white">Finalizar Pedido</h3>
              <span class="text-xs bg-slate-800 text-brand-accent font-mono font-bold px-2 py-0.5 rounded border border-slate-700">
                {{ clientForm.clientNumber }}
              </span>
            </div>
            <p class="text-xs text-slate-400 mt-0.5">Identificador de cliente generado para vincular tu perfil y servicio.</p>
          </div>
          <button @click="showCheckoutModal = false" type="button" class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700/80 shadow-md flex items-center justify-center text-sm sm:text-base font-bold transition-all shrink-0 cursor-pointer ml-auto" title="Cerrar ventana">✕</button>
        </div>

        <form @submit.prevent="submitOrder" class="space-y-4 text-xs">
          <!-- SECCIÓN DE IDENTIFICACIÓN: SMART CHECKOUT CON REGISTRO O INVITACIÓN -->
          
          <!-- BANNER 1: SI EL CLIENTE YA TIENE PERFIL GUARDADO EN SU DISPOSITIVO -->
          <div v-if="hasSavedProfile" class="bg-gradient-to-r from-emerald-950/40 via-slate-900 to-indigo-950/40 p-3.5 rounded-2xl border border-emerald-500/40 flex items-center justify-between gap-3 shadow-md">
            <div class="flex items-center gap-3">
              <div class="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 flex items-center justify-center font-black text-sm shrink-0">
                ✓
              </div>
              <div>
                <div class="flex items-center gap-2">
                  <span class="text-xs font-bold text-white">Datos cargados de tu cuenta</span>
                  <span class="text-[9px] bg-emerald-500/20 text-emerald-300 font-mono font-bold px-1.5 py-0.5 rounded border border-emerald-500/30">Cliente Frecuente</span>
                </div>
                <p class="text-[11px] text-slate-400 mt-0.5">
                  Estás comprando como <strong class="text-white">{{ clientForm.fullName }}</strong> ({{ clientForm.whatsapp }}). Puedes editar los campos abajo si compras para otra persona.
                </p>
              </div>
            </div>
            <button 
              type="button" 
              @click="handleLogoutProfile" 
              class="text-xs text-sky-400 hover:text-rose-400 underline font-medium cursor-pointer shrink-0"
              title="Borrar datos guardados en este dispositivo para ingresar otros"
            >
              Cambiar cuenta
            </button>
          </div>

          <!-- BANNER 2: INVITACIÓN A INICIAR SESIÓN SI YA TIENE CUENTA O BÓVEDA -->
          <div v-else class="bg-gradient-to-r from-sky-950/40 via-slate-900 to-indigo-950/40 p-3.5 rounded-2xl border border-sky-500/30 space-y-2.5">
            <div class="flex items-center justify-between gap-3">
              <div class="flex items-center gap-2.5">
                <span class="text-base shrink-0">👋</span>
                <div>
                  <strong class="text-white text-xs block">¿Ya compraste antes o tienes Bóveda?</strong>
                  <p class="text-[11px] text-slate-400">Inicia sesión con tu WhatsApp y PIN para autocompletar tus datos en 1 clic.</p>
                </div>
              </div>
              <button 
                type="button" 
                @click="showQuickLogin = !showQuickLogin" 
                class="text-xs bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 px-3 py-1.5 rounded-xl font-bold transition cursor-pointer shrink-0"
              >
                {{ showQuickLogin ? 'Cerrar' : '🔑 Iniciar Sesión' }}
              </button>
            </div>

            <!-- Formulario Desplegable de Login Rápido -->
            <div v-if="showQuickLogin" class="pt-2 border-t border-sky-500/20 space-y-2.5 animate-in fade-in duration-150">
              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block text-[10px] text-slate-400 uppercase font-bold mb-1">WhatsApp de Compra</label>
                  <input 
                    v-model="quickLoginPhone" 
                    type="tel" 
                    placeholder="Ej: 11 1234-5678" 
                    class="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-sky-400 font-medium"
                  >
                </div>
                <div>
                  <label class="block text-[10px] text-slate-400 uppercase font-bold mb-1">PIN de 4 dígitos</label>
                  <input 
                    v-model="quickLoginPin" 
                    type="password" 
                    maxlength="4"
                    placeholder="••••" 
                    class="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-center font-mono font-bold tracking-widest text-amber-300 outline-none focus:border-amber-400"
                  >
                </div>
              </div>
              <div class="flex justify-between items-center pt-0.5">
                <span class="text-[10px] text-slate-500">O completa tus datos abajo para registrarte.</span>
                <button 
                  type="button" 
                  @click="handleQuickLogin" 
                  class="bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-xs px-3.5 py-1.5 rounded-xl transition cursor-pointer shadow-md"
                >
                  Cargar Mis Datos →
                </button>
              </div>
            </div>
          </div>

          <!-- CAMPOS OBLIGATORIOS Y PERMANENTES DE IDENTIFICACIÓN -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block font-bold uppercase text-slate-400 mb-1">
                Nombre Completo <span class="text-rose-400">*</span>
              </label>
              <input 
                v-model="clientForm.fullName" 
                type="text" 
                placeholder="Ej: Carlos Lopez" 
                class="w-full bg-slate-950 border border-slate-800 focus:border-brand-accent rounded-xl p-3 text-white outline-none font-medium text-xs" 
                required
              >
            </div>
            <div>
              <label class="block font-bold uppercase text-slate-400 mb-1">
                WhatsApp de Contacto <span class="text-rose-400">*</span>
              </label>
              <input 
                v-model="clientForm.whatsapp" 
                type="tel" 
                placeholder="+54 9 11 1234-5678" 
                class="w-full bg-slate-950 border border-slate-800 focus:border-brand-accent rounded-xl p-3 text-white outline-none font-medium text-xs" 
                required
              >
            </div>
          </div>

          <!-- PIN DE SEGURIDAD PARA BÓVEDA PRIVADA (4 DÍGITOS OBLIGATORIO) -->
          <div class="bg-gradient-to-r from-indigo-950/60 via-slate-950 to-slate-950 p-4 rounded-2xl border border-indigo-500/40 space-y-2.5 shadow-lg">
            <div class="flex items-center justify-between">
              <label class="font-black uppercase text-indigo-300 text-xs flex items-center gap-2">
                <span>🔐</span>
                <span>PIN de Acceso a tu Bóveda (4 dígitos) <span class="text-rose-400">*</span></span>
              </label>
              <span class="text-[10px] bg-amber-400/15 text-amber-300 px-2.5 py-0.5 rounded-full font-mono font-bold border border-amber-400/30">
                Obligatorio
              </span>
            </div>
            <p class="text-[11px] text-slate-300 leading-relaxed">
              Elige 4 dígitos personales (ej: <strong>1234</strong>). Te servirán para ingresar a tu Bóveda en cualquier momento y ver tus pedidos o credenciales.
            </p>
            <div class="flex items-center gap-3">
              <input 
                v-model="clientForm.pin" 
                @input="clientForm.pin = (clientForm.pin || '').replace(/\D/g, '').slice(0, 4)"
                type="text" 
                inputmode="numeric"
                pattern="[0-9]*"
                maxlength="4"
                minlength="4"
                class="w-36 bg-slate-900 border-2 border-indigo-500/60 focus:border-amber-400 rounded-xl py-2.5 px-3 text-center text-lg font-black font-mono tracking-[0.3em] text-amber-300 outline-none shadow-inner placeholder:text-slate-600 placeholder:tracking-normal placeholder:text-xs"
                placeholder="Ej: 1234"
                required
              />
              <span class="text-[11px] font-medium text-slate-400">
                {{ clientForm.pin && clientForm.pin.length === 4 ? '✓ PIN de 4 dígitos ingresado' : 'Ingresa 4 dígitos numéricos' }}
              </span>
            </div>
            <p class="text-[10px] text-slate-400 pt-1 leading-normal">
              💡 Tus datos y PIN quedarán guardados en este dispositivo para comprar en 1 clic tus próximas veces sin tener que volver a escribirlos.
            </p>
          </div>

          <!-- Canal Oficial de Despacho Verificado -->
          <div class="flex items-center justify-between p-3.5 bg-slate-950 rounded-xl border border-slate-800">
            <div>
              <span class="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                {{ isDirectSale ? 'Canal Oficial de Compra' : 'Canal Autorizado Asignado' }}
              </span>
              <span class="text-xs font-bold text-white">{{ resellerStoreName }}</span>
              <span v-if="!isDirectSale" class="text-[10px] text-amber-400 block font-mono">
                Distribuidor: {{ currentReseller?.name }} ({{ currentReseller?.id }})
              </span>
              <span v-else class="text-[10px] text-sky-400 block font-mono">
                Compra Directa Oficial • Proveedor StreamePro Central
              </span>
            </div>
            <span :class="['text-[10px] font-mono font-bold px-2 py-0.5 rounded flex items-center gap-1', isDirectSale ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30' : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30']">
              <span>✓</span> {{ isDirectSale ? 'Oficial Directo' : 'Distribuidor' }}
            </span>
          </div>

          <!-- AVISO PRODUCTOS FÍSICOS: PASOS A SEGUIR PARA EL CLIENTE -->
          <div v-if="cartStore.hasPhysicalItems" class="bg-gradient-to-br from-amber-950/60 via-slate-950 to-orange-950/40 p-4 rounded-xl border border-amber-500/40 space-y-2.5 shadow-lg">
            <div class="flex items-center gap-2 text-amber-300 font-black">
              <span class="text-xl">⚠️</span>
              <span class="text-xs uppercase tracking-wider">NO REALICES NINGUNA TRANSFERENCIA AHORA</span>
            </div>
            <p class="text-slate-200 text-xs leading-relaxed">
              Tu pedido quedará guardado en estado <strong class="text-amber-300 font-mono">PENDIENTE</strong>.
            </p>
            <div class="text-[11px] text-slate-300 space-y-2 bg-slate-900/80 p-3 rounded-lg border border-slate-800">
              <div class="font-bold text-amber-400 uppercase tracking-wider text-[10px]">Pasos a seguir:</div>
              <div class="flex items-start gap-2">
                <span class="text-amber-400 font-bold">1.</span>
                <span><strong>Te contactamos por WhatsApp:</strong> Un asesor se comunicará contigo para confirmar el stock de tu producto.</span>
              </div>
              <div class="flex items-start gap-2">
                <span class="text-amber-400 font-bold">2.</span>
                <span><strong>Coordinamos el envío:</strong> Acordaremos la dirección de entrega y el costo exacto hasta tu domicilio.</span>
              </div>
              <div class="flex items-start gap-2">
                <span class="text-amber-400 font-bold">3.</span>
                <span><strong>Pago seguro:</strong> Te brindaremos los datos oficiales para pagar únicamente cuando todo esté confirmado.</span>
              </div>
            </div>
          </div>

          <!-- SELECTOR DE MÉTODO DE PAGO (SOLO SI TIENE SERVICIOS DIGITALES) -->
          <div v-if="cartStore.hasDigitalItems" class="space-y-2">
            <label class="block font-bold uppercase text-slate-300 text-xs">
              Elige tu Medio de Pago
            </label>
            <div :class="['grid gap-2.5', isMercadoPagoAvailable ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1']">
              <!-- OPCIÓN 1: MERCADO PAGO -->
              <button 
                v-if="isMercadoPagoAvailable"
                type="button" 
                @click="clientForm.paymentMethod = 'mercadopago'"
                :class="[
                  'p-3 rounded-xl border text-left transition-all relative flex flex-col justify-between cursor-pointer',
                  clientForm.paymentMethod === 'mercadopago'
                    ? 'bg-sky-500/15 border-sky-400 ring-2 ring-sky-400/30'
                    : 'bg-slate-950/80 border-slate-800 hover:border-slate-700 opacity-75'
                ]"
              >
                <div class="flex items-center justify-between w-full mb-1">
                  <div class="flex items-center gap-1.5">
                    <span class="text-base">💳</span>
                    <strong class="text-xs font-black text-white">Mercado Pago</strong>
                  </div>
                  <span class="text-[9px] bg-sky-500/20 text-sky-300 font-bold px-1.5 py-0.5 rounded border border-sky-500/30">
                    Aprobación Automática
                  </span>
                </div>
                <p class="text-[10px] text-slate-400 leading-tight">
                  Saldo en cuenta, débito, crédito o cuotas.
                </p>
              </button>

              <!-- OPCIÓN 2: TRANSFERENCIA BANCARIA -->
              <button 
                type="button" 
                @click="clientForm.paymentMethod = 'transfer'"
                :class="[
                  'p-3 rounded-xl border text-left transition-all relative flex flex-col justify-between cursor-pointer',
                  clientForm.paymentMethod === 'transfer'
                    ? 'bg-emerald-500/15 border-emerald-400 ring-2 ring-emerald-400/30'
                    : 'bg-slate-950/80 border-slate-800 hover:border-slate-700 opacity-75'
                ]"
              >
                <div class="flex items-center justify-between w-full mb-1">
                  <div class="flex items-center gap-1.5">
                    <span class="text-base">🏦</span>
                    <strong class="text-xs font-black text-white">Transferencia Bancaria</strong>
                  </div>
                  <span class="text-[9px] bg-emerald-500/20 text-emerald-300 font-bold px-1.5 py-0.5 rounded border border-emerald-500/30">
                    Alias / CBU
                  </span>
                </div>
                <p class="text-[10px] text-slate-400 leading-tight">
                  Transfiere por CBU/Alias y adjunta comprobante.
                </p>
              </button>
            </div>
          </div>

          <!-- BANNER EXPLICATIVO MERCADO PAGO -->
          <div v-if="cartStore.hasDigitalItems && clientForm.paymentMethod === 'mercadopago'" class="bg-gradient-to-r from-sky-950/60 via-slate-950 to-indigo-950/50 p-4 rounded-xl border border-sky-500/40 space-y-3 shadow-lg">
            <div class="flex items-center gap-2 text-sky-300 font-bold">
              <span class="text-base">⚡</span>
              <span class="text-xs uppercase tracking-wider">Acreditación Inmediata con Mercado Pago</span>
            </div>
            <p class="text-[11px] text-slate-300 leading-relaxed">
              Al hacer clic en <strong class="text-white">"Pagar con Mercado Pago"</strong> serás redirigido a la pasarela segura oficial para completar el pago. Una vez abonado, tu pedido se confirmará y entrará a cola de entrega en <strong>60 a 90 minutos</strong> sin necesidad de subir ningún comprobante manual.
            </p>
            <div class="space-y-1">
              <label class="block font-bold uppercase text-slate-400 text-[10px]">
                Correo Electrónico (Para recibir el comprobante oficial de Mercado Pago)
              </label>
              <input 
                v-model="clientForm.email" 
                type="email" 
                placeholder="ejemplo@correo.com" 
                class="w-full bg-slate-900 border border-slate-800 focus:border-sky-400 rounded-xl p-2.5 text-white outline-none font-medium text-xs" 
              >
            </div>
          </div>

          <!-- TARJETA CON DATOS OFICIALES PARA TRANSFERENCIA (SOLO SI TIENE SERVICIOS DIGITALES Y PAGO POR TRANSFERENCIA) -->
          <div v-if="cartStore.hasDigitalItems && clientForm.paymentMethod === 'transfer'" class="bg-gradient-to-br from-slate-950 to-indigo-950/40 p-4 rounded-xl border border-brand-accent/30 space-y-2">
            <div class="flex justify-between items-center border-b border-slate-800/80 pb-2">
              <span class="text-[10px] font-black uppercase tracking-wider text-brand-accent">
                {{ isDirectSale ? 'Datos Oficiales del Proveedor Central (Venta Directa)' : 'Datos para Transferencia (Distribuidor Oficial)' }}
              </span>
              <span class="text-[11px] font-mono text-emerald-400">Verificado</span>
            </div>
            
            <!-- CASO 1: VENTA DIRECTA OFICIAL (PROVEEDOR CENTRAL RECIBE PAGO) -->
            <div v-if="isDirectSale" class="space-y-1 text-slate-300 font-mono text-xs">
              <p>Titular Oficial: <strong class="text-white">{{ adminStore.providerBankInfo?.holderName || 'Cristian Hejt' }}</strong></p>
              <p>Entidad: <span class="text-slate-300">{{ adminStore.providerBankInfo?.bankName || 'Mercado Pago' }}</span></p>
              <p>CUIT/CUIL: <span class="text-slate-300">{{ adminStore.providerBankInfo?.cuit || '20-00000000-0' }}</span></p>
              <div class="bg-slate-900 p-2.5 rounded-lg border border-slate-800 flex justify-between items-center mt-1.5">
                <span class="text-amber-300 font-bold">Alias/CBU: {{ adminStore.providerBankInfo?.cbuAlias || 'STREAMEPRO' }}</span>
                <span class="text-[11px] text-slate-300 font-sans">WhatsApp Oficial: {{ adminStore.providerBankInfo?.whatsapp || adminStore.adminAuth?.whatsapp || '+54 9 291 565-8321' }}</span>
              </div>
            </div>

            <!-- CASO 2: VENTA POR REVENDEDOR REFERIDO -->
            <div v-else class="space-y-1 text-slate-300 font-mono text-xs">
              <p>Titular: <strong class="text-white">{{ currentReseller?.holderName || currentReseller?.name }}</strong></p>
              <p>Entidad: <span class="text-slate-300">{{ currentReseller?.bankName || 'Mercado Pago / Banco' }}</span></p>
              <p v-if="currentReseller?.cuit">CUIT/CUIL: <span class="text-slate-300">{{ currentReseller.cuit }}</span></p>
              <div class="bg-slate-900 p-2.5 rounded-lg border border-slate-800 flex justify-between items-center mt-1.5">
                <span class="text-amber-300 font-bold select-all">Alias/CBU: {{ currentReseller?.cbuAlias || 'PAGOS.DISTRIBUIDOR' }}</span>
                <span class="text-[11px] text-slate-300 font-sans">WhatsApp: {{ effectiveDistributorPhone }}</span>
              </div>
              <p v-if="currentReseller?.cbuNumber" class="text-[11px] text-slate-400 font-mono pt-0.5">
                CBU/CVU N°: <span class="text-slate-200 select-all">{{ currentReseller.cbuNumber }}</span>
              </p>
            </div>
          </div>

          <!-- Dirección de Envío para Productos Físicos -->
          <div v-if="cartStore.hasPhysicalItems">
            <label class="block font-bold uppercase text-amber-400 mb-1">Dirección de Entrega / Envío (Productos Físicos)</label>
            <input 
              v-model="clientForm.shippingAddress" 
              type="text" 
              placeholder="Calle, Número, Piso/Depto, Localidad, Código Postal" 
              class="w-full bg-slate-950 border border-slate-800 focus:border-amber-400 rounded-xl p-3 text-white outline-none font-medium" 
              required
            >
          </div>

          <!-- AVISO DE TIEMPO DE ENTREGA PARA STREAMING -->
          <div v-if="cartStore.hasDigitalItems" class="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 flex items-start gap-2.5 text-xs text-amber-200">
            <span class="text-base shrink-0">⏱️</span>
            <div>
              <strong class="font-bold text-amber-300 block">Tiempo estimado de entrega:</strong>
              <span>Tiempo de entrega estimado: <strong>60 a 90 minutos</strong>. {{ clientForm.paymentMethod === 'mercadopago' ? 'Tu pago se acredita automáticamente al instante.' : 'Carga tu comprobante para agilizar la entrega.' }}</span>
            </div>
          </div>

          <!-- Comprobante de Pago en JPG / PNG o PDF con Mini Nube (SOLO SI PAGA POR TRANSFERENCIA) -->
          <div v-if="clientForm.paymentMethod === 'transfer'" class="space-y-2 pt-1">
            <div class="flex justify-between items-center">
              <label class="block font-bold uppercase text-slate-300 text-xs">
                Adjuntar Comprobante de Pago (JPG, PNG o PDF)
              </label>
              <span class="text-[10px] text-sky-400 font-mono flex items-center gap-1 font-bold">
                <span>☁️</span> Mini Nube Temporal
              </span>
            </div>

            <!-- Zona de Subida de Archivo -->
            <div 
              v-if="!receiptFile"
              class="border-2 border-dashed border-slate-700 hover:border-brand-accent/60 bg-slate-950/70 rounded-2xl p-4 text-center transition-all cursor-pointer relative group"
            >
              <input 
                type="file" 
                accept="image/jpeg,image/png,image/webp,application/pdf"
                @change="handleReceiptFileChange"
                class="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
              />
              <div class="space-y-1.5 pointer-events-none">
                <div class="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 text-brand-accent flex items-center justify-center mx-auto text-xl group-hover:scale-110 transition-transform">
                  📁
                </div>
                <p class="text-xs font-bold text-slate-200">
                  Haz clic o arrastra tu comprobante en <span class="text-brand-accent font-black">JPG, PNG o PDF</span>
                </p>
                <p class="text-[10px] text-slate-400">
                  Llegará directamente al panel del revendedor y proveedor para verificar el pago y se eliminará al confirmar la entrega.
                </p>
              </div>
            </div>

            <!-- Vista previa del comprobante cargado -->
            <div 
              v-else 
              class="bg-slate-950 p-3 rounded-2xl border border-emerald-500/40 flex items-center justify-between gap-3 shadow-lg"
            >
              <div class="flex items-center gap-3 overflow-hidden">
                <div v-if="receiptFile.fileType === 'application/pdf'" class="w-10 h-10 rounded-xl bg-red-950/50 border border-red-500/30 text-red-400 flex items-center justify-center text-lg shrink-0">
                  📄
                </div>
                <div v-else class="w-10 h-10 rounded-xl overflow-hidden border border-emerald-500/30 shrink-0 bg-black flex items-center justify-center">
                  <img :src="receiptFile.dataUrl" alt="Comprobante" class="w-full h-full object-cover" />
                </div>
                <div class="overflow-hidden">
                  <div class="flex items-center gap-1.5">
                    <span class="text-emerald-400 text-xs font-black truncate max-w-[190px]">{{ receiptFile.fileName }}</span>
                    <span class="text-[9px] bg-emerald-500/20 text-emerald-300 font-mono px-1.5 py-0.2 rounded font-bold">☁️ En Nube</span>
                  </div>
                  <p class="text-[10px] text-slate-400">
                    {{ receiptFile.fileType === 'application/pdf' ? 'Documento PDF' : 'Imagen' }} • {{ Math.round(receiptFile.fileSize / 1024) }} KB
                  </p>
                </div>
              </div>
              <button 
                type="button" 
                @click="removeReceiptFile" 
                class="px-2.5 py-1.5 bg-slate-900 hover:bg-red-950/60 text-slate-400 hover:text-red-300 text-xs font-bold rounded-xl border border-slate-800 transition-colors cursor-pointer shrink-0"
                title="Quitar comprobante"
              >
                ✕ Quitar
              </button>
            </div>

            <!-- Número de Operación Opcional -->
            <div class="pt-1">
              <input 
                v-model="clientForm.transferVoucher" 
                type="text" 
                placeholder="N° de Operación o Referencia de Transferencia (Opcional)" 
                class="w-full bg-slate-950 border border-slate-800 focus:border-brand-accent rounded-xl px-3 py-2.5 text-xs text-white outline-none font-mono"
              />
            </div>
          </div>

          <!-- SECCIÓN DE BILLETERA CLIENTE Y CANJE EN CHECKOUT -->
          <div class="bg-gradient-to-r from-emerald-950/40 via-slate-950 to-teal-950/30 border border-emerald-500/30 rounded-2xl p-4 space-y-3 shadow-md">
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="text-base">💳</span>
                <strong class="text-xs font-black text-white">Billetera StreamePro</strong>
                <span v-if="checkoutWalletBalance > 0" class="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                  Saldo: ${{ checkoutWalletBalance.toLocaleString('es-AR') }} ARS
                </span>
                <span v-else class="text-[10px] font-mono text-slate-400">
                  Saldo: $0 ARS
                </span>
              </div>
              <button 
                type="button"
                @click="showCheckoutGiftCardInput = !showCheckoutGiftCardInput"
                class="text-[11px] text-amber-300 hover:text-amber-200 underline font-bold cursor-pointer"
              >
                {{ showCheckoutGiftCardInput ? 'Ocultar' : '+ Canjear Gift Card' }}
              </button>
            </div>

            <!-- Desplegable para canjear Gift Card aquí mismo -->
            <div v-if="showCheckoutGiftCardInput" class="pt-2 border-t border-emerald-500/20 space-y-2 animate-in fade-in duration-150">
              <div class="flex gap-2">
                <input 
                  v-model="checkoutGiftCardCode"
                  type="text"
                  placeholder="GIFT-STP-XXXX-XXXX"
                  class="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-amber-300 font-mono font-bold uppercase focus:border-emerald-400 focus:outline-none"
                >
                <button 
                  type="button"
                  :disabled="isCheckoutRedeeming"
                  @click="redeemGiftCardInCheckout"
                  class="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black px-4 py-2 rounded-xl text-xs transition-all cursor-pointer disabled:opacity-50"
                >
                  {{ isCheckoutRedeeming ? '...' : 'Canjear' }}
                </button>
              </div>
              <p class="text-[10px] text-slate-400">El saldo se sumará a tu billetera y se aplicará inmediatamente a tu orden.</p>
            </div>

            <!-- Checkbox para usar saldo de billetera si tiene saldo > 0 -->
            <div v-if="checkoutWalletBalance > 0" class="pt-1">
              <label class="flex items-center gap-2.5 cursor-pointer bg-slate-900/80 p-2.5 rounded-xl border border-emerald-500/30 hover:border-emerald-500/60 transition-all">
                <input 
                  v-model="useWalletBalance" 
                  type="checkbox" 
                  class="w-4 h-4 rounded text-emerald-500 focus:ring-emerald-400 bg-slate-950 border-slate-700 cursor-pointer"
                >
                <div class="flex-1 text-xs">
                  <span class="font-bold text-white">Usar saldo de mi billetera para este pedido</span>
                  <span class="block text-[10px] text-emerald-300 font-mono">
                    Descuenta ${{ appliedWalletAmount.toLocaleString('es-AR') }} ARS del total
                  </span>
                </div>
              </label>

              <!-- Notificación de 100% cubierto -->
              <div v-if="useWalletBalance && netCheckoutTotal === 0" class="mt-2 p-2.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-2 animate-pulse">
                <span>🎉</span>
                <span>¡Pedido 100% bonificado con saldo de billetera! No necesitas hacer transferencias ni esperar comprobantes.</span>
              </div>
            </div>
          </div>

          <div class="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-1.5 text-xs">
            <div v-if="useWalletBalance && appliedWalletAmount > 0" class="flex justify-between items-center text-slate-400">
              <span>Subtotal del pedido:</span>
              <span class="font-mono">${{ cartStore.total.toFixed(2) }} ARS</span>
            </div>
            <div v-if="useWalletBalance && appliedWalletAmount > 0" class="flex justify-between items-center text-emerald-400 font-bold">
              <span>Saldo aplicado de Billetera:</span>
              <span class="font-mono">- ${{ appliedWalletAmount.toFixed(2) }} ARS</span>
            </div>
            <div class="flex justify-between items-center text-sm pt-1 border-t border-slate-800">
              <span class="text-slate-300 font-semibold">
                {{ netCheckoutTotal === 0 ? 'Total a abonar:' : (clientForm.paymentMethod === 'mercadopago' ? 'Total a abonar en Mercado Pago:' : 'Total a transferir:') }}
              </span>
              <span :class="['font-black text-lg', netCheckoutTotal === 0 ? 'text-emerald-400' : (cartStore.hasPhysicalItems && !cartStore.hasDigitalItems ? 'text-amber-400' : 'text-brand-accent')]">
                ${{ netCheckoutTotal.toFixed(2) }} ARS
              </span>
            </div>
          </div>

          <div class="flex gap-3 pt-2">
            <button type="button" @click="showCheckoutModal = false; showCartDrawer = true" class="w-1/3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold py-3 rounded-xl">
              Volver
            </button>
            <button 
              type="submit" 
              :disabled="isProcessingMpPayment"
              :class="[
                'w-2/3 font-black py-3 rounded-xl transition-all shadow-lg text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50',
                netCheckoutTotal === 0
                  ? 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 shadow-emerald-500/25'
                  : (cartStore.hasPhysicalItems && !cartStore.hasDigitalItems 
                      ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-amber-400/20' 
                      : (clientForm.paymentMethod === 'mercadopago' 
                          ? 'bg-gradient-to-r from-sky-400 to-blue-500 hover:from-sky-300 hover:to-blue-400 text-slate-950 shadow-sky-400/25' 
                          : 'bg-brand-accent text-slate-950 hover:bg-sky-400 shadow-brand-accent/20'))
              ]"
            >
              <span v-if="isProcessingMpPayment" class="animate-spin text-base">⏳</span>
              <span>
                {{ 
                  isProcessingMpPayment 
                    ? 'Conectando con Mercado Pago...' 
                    : (netCheckoutTotal === 0 
                        ? '⚡️ Confirmar Pedido con Saldo de Billetera' 
                        : (cartStore.hasPhysicalItems && !cartStore.hasDigitalItems 
                            ? 'Confirmar Pedido Físico (Estado Pendiente)' 
                            : (clientForm.paymentMethod === 'mercadopago' 
                                ? `Pagar con Mercado Pago ($${netCheckoutTotal.toLocaleString()} ARS) →` 
                                : 'Confirmar y Finalizar Pedido')))
                }}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- MODAL: FICHA TÉCNICA E INFORMACIÓN DEL SERVICIO (+INFO) -->
    <div v-if="showStreamingInfoModal && selectedStreamingInfo" class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div class="bg-slate-900 border border-slate-700 w-full max-w-xl max-h-[90vh] overflow-y-auto overscroll-contain custom-scrollbar rounded-3xl p-6 shadow-2xl relative space-y-5">
        <div class="flex justify-between items-start border-b border-slate-800 pb-3">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-sky-500/10 flex items-center justify-center text-sky-400 border border-sky-500/20 text-lg">
              ℹ️
            </div>
            <div>
              <h3 class="text-xl font-black text-white">{{ adminStore.pricingCatalog?.[selectedStreamingInfo.platform]?.name || selectedStreamingInfo.name }}</h3>
              <p class="text-xs text-sky-400 font-semibold">{{ selectedStreamingInfo.category }} • {{ getStreamingMeta(selectedStreamingInfo.platform).warranty || 'Garantía Oficial StreamePro' }}</p>
            </div>
          </div>
          <button @click="showStreamingInfoModal = false" type="button" class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700/80 shadow-md flex items-center justify-center text-sm sm:text-base font-bold transition-all shrink-0 cursor-pointer ml-auto" title="Cerrar ventana">✕</button>
        </div>

        <!-- Descripción General -->
        <div class="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-2">
          <h4 class="text-xs font-bold uppercase tracking-wider text-slate-300">Descripción del Servicio</h4>
          <p class="text-xs text-slate-300 leading-relaxed">{{ adminStore.pricingCatalog?.[selectedStreamingInfo.platform]?.description || selectedStreamingInfo.description }}</p>
        </div>

        <!-- Beneficios y Puntos Clave Dinámicos -->
        <div v-if="getStreamingMeta(selectedStreamingInfo.platform).highlights?.length" class="space-y-2">
          <h4 class="text-xs font-bold uppercase tracking-wider text-slate-300">Beneficios y Puntos Clave</h4>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div 
              v-for="(hl, hIdx) in getStreamingMeta(selectedStreamingInfo.platform).highlights" 
              :key="hIdx"
              class="bg-slate-950 p-3 rounded-xl border border-slate-800 flex items-center gap-2"
            >
              <span class="text-emerald-400 font-black shrink-0">✓</span>
              <span class="text-slate-200 text-xs leading-snug">{{ hl }}</span>
            </div>
          </div>
        </div>

        <!-- Modalidades y Precios -->
        <div class="space-y-2">
          <h4 class="text-xs font-bold uppercase tracking-wider text-slate-300">Modalidades Disponibles</h4>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div 
              v-for="(plan, pKey) in getStreamingPlansDisplay(selectedStreamingInfo)" 
              :key="pKey"
              class="bg-slate-950 p-3 rounded-xl border border-slate-800 flex justify-between items-center"
            >
              <div>
                <span class="font-bold text-white block">{{ plan.label }}</span>
                <span class="text-[10px] text-slate-400">{{ plan.type === 'perfil' ? '1 Pantalla exclusiva' : (plan.units || 1) + ' Pantallas simultáneas' }}</span>
              </div>
              <span class="text-sm font-black text-emerald-400 font-mono">${{ Number(plan.clientPrice || 0).toLocaleString() }} ARS</span>
            </div>
          </div>
        </div>

        <!-- Características y Especificaciones Técnicas -->
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
          <div class="bg-slate-950 p-3 rounded-xl border border-slate-800">
            <span class="text-[10px] uppercase font-bold text-slate-500 block">Calidad</span>
            <span class="font-bold text-white text-xs truncate block">{{ getStreamingMeta(selectedStreamingInfo.platform).badge || '4K Ultra HD + HDR' }}</span>
          </div>
          <div class="bg-slate-950 p-3 rounded-xl border border-slate-800">
            <span class="text-[10px] uppercase font-bold text-slate-500 block">Entrega</span>
            <span class="font-bold text-emerald-400 text-xs truncate block">{{ getStreamingMeta(selectedStreamingInfo.platform).deliveryBadge || '🟢 10-15m' }}</span>
          </div>
          <div class="bg-slate-950 p-3 rounded-xl border border-slate-800">
            <span class="text-[10px] uppercase font-bold text-slate-500 block">Descargas</span>
            <span class="font-bold text-white text-xs">Modo Offline</span>
          </div>
          <div class="bg-slate-950 p-3 rounded-xl border border-slate-800">
            <span class="text-[10px] uppercase font-bold text-slate-500 block">Compatibilidad</span>
            <span class="font-bold text-white text-xs">TV, PC, Móviles</span>
          </div>
          <div class="bg-slate-950 p-3 rounded-xl border border-slate-800">
            <span class="text-[10px] uppercase font-bold text-slate-500 block">Seguridad</span>
            <span class="font-bold text-white text-xs">PIN Exclusivo</span>
          </div>
          <div class="bg-slate-950 p-3 rounded-xl border border-slate-800">
            <span class="text-[10px] uppercase font-bold text-slate-500 block">Garantía</span>
            <span class="font-bold text-emerald-400 text-xs truncate block">{{ getStreamingMeta(selectedStreamingInfo.platform).warranty || '30 Días Total' }}</span>
          </div>
        </div>

        <!-- Sección Específica si es Netflix: Hogar con Netflix -->
        <div v-if="selectedStreamingInfo.platform?.includes('Netflix')" class="bg-red-950/30 border border-red-500/30 p-4 rounded-2xl text-xs space-y-1.5">
          <div class="flex items-center gap-2 text-red-400 font-bold">
            <span>🏠</span>
            <span>Soporte de Actualización de Hogar con Netflix y Viajes</span>
          </div>
          <p class="text-slate-300 text-[11px] leading-relaxed">
            Nuestras cuentas Netflix cuentan con asistencia técnica y actualización de hogar. Si en tu Smart TV aparece el aviso de "Hogar con Netflix", podrás solicitar tu código o enlace de confirmación con 1 solo clic desde tu panel de cliente.
          </p>
        </div>

        <!-- Sección Específica si es Canva Pro o YouTube: Activación personal -->
        <div v-if="selectedStreamingInfo.requiresActivationEmail || selectedStreamingInfo.platform === 'Canva Pro' || selectedStreamingInfo.platform === 'YouTube Premium'" class="bg-indigo-950/30 border border-indigo-500/30 p-4 rounded-2xl text-xs space-y-1.5">
          <div class="flex items-center gap-2 text-indigo-300 font-bold">
            <span>✉️</span>
            <span>Activación a tu Propio Correo Electrónico</span>
          </div>
          <p class="text-slate-300 text-[11px] leading-relaxed">
            Este servicio se vincula a tu correo personal (Gmail o Canva). No pierdes tus proyectos, listas de reproducción ni historial: se activa directamente sobre tu cuenta.
          </p>
        </div>

        <!-- Guía de Activación Oficial en 3 Pasos -->
        <div class="bg-gradient-to-r from-sky-950/40 via-slate-950 to-slate-950 border border-sky-500/20 p-4 rounded-2xl space-y-2 text-xs">
          <div class="flex items-center gap-2 text-sky-400 font-black">
            <span>🚀</span>
            <span>¿Cómo se activa este servicio?</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[11px]">
            <div class="bg-slate-900/80 p-2.5 rounded-xl border border-slate-800">
              <span class="font-black text-white block mb-0.5">1. Elige tu Plan</span>
              <span class="text-slate-400">Selecciona si prefieres perfil privado con PIN o cuenta completa.</span>
            </div>
            <div class="bg-slate-900/80 p-2.5 rounded-xl border border-slate-800">
              <span class="font-black text-white block mb-0.5">2. Abona Fácil</span>
              <span class="text-slate-400">Transferencia bancaria (Alias/CVU) o Mercado Pago con acreditación inmediata.</span>
            </div>
            <div class="bg-slate-900/80 p-2.5 rounded-xl border border-slate-800">
              <span class="font-black text-white block mb-0.5">3. Activación 10m</span>
              <span class="text-slate-400">Recibe tus credenciales oficiales de acceso por WhatsApp y correo.</span>
            </div>
          </div>
        </div>

        <!-- Botones de Acción -->
        <div class="flex flex-col sm:flex-row justify-between items-center gap-3 pt-3 border-t border-slate-800">
          <span class="text-[11px] text-slate-400 flex items-center gap-1 font-mono">
            <span>🛡️</span> Soporte prioritario y garantía de reemplazo 30 días
          </span>
          <div class="flex items-center gap-2.5 w-full sm:w-auto">
            <button 
              type="button" 
              @click="showStreamingInfoModal = false"
              class="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs transition-colors cursor-pointer"
            >
              Cerrar
            </button>
            <button 
              type="button" 
              @click="openConfigFromInfo"
              class="flex-1 sm:flex-none px-6 py-2.5 rounded-xl bg-gradient-to-r from-sky-400 to-emerald-400 hover:from-sky-300 hover:to-emerald-300 text-slate-950 font-black text-xs transition shadow-lg cursor-pointer active:scale-95 flex items-center justify-center gap-1.5"
            >
              <span>⚡ Configurar y Adquirir Plan</span>
              <span>→</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- MODAL DE DETALLE DE PRODUCTO FÍSICO (revende.com.ar) -->
    <div v-if="showPhysicalModal && selectedPhysicalProduct" class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div class="bg-slate-900 border border-slate-700 w-full max-w-2xl rounded-3xl p-6 shadow-2xl relative space-y-5 max-h-[90vh] overflow-y-auto overscroll-contain custom-scrollbar">
        <!-- Encabezado con Categoría, ID, SKU y Stock -->
        <div class="flex justify-between items-start border-b border-slate-800 pb-3">
          <div class="flex flex-wrap items-center gap-2">
            <span class="bg-amber-400/20 text-amber-300 text-[10px] font-black uppercase px-2 py-0.5 rounded border border-amber-400/30">
              {{ selectedPhysicalProduct.category || 'Catálogo Oficial' }}
            </span>
            <span class="text-slate-400 text-xs font-mono">ID: #{{ selectedPhysicalProduct.id }}</span>
            <span v-if="selectedPhysicalVariant?.sku || selectedPhysicalProduct.sku" class="text-slate-300 text-xs font-mono bg-slate-800 px-2 py-0.5 rounded border border-slate-700">
              SKU: {{ selectedPhysicalVariant?.sku || selectedPhysicalProduct.sku }}
            </span>
            <span class="text-xs font-bold px-2 py-0.5 rounded" :class="((selectedPhysicalVariant ? selectedPhysicalVariant.stock : selectedPhysicalProduct.stock) || 0) > 10 ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'">
              Stock: {{ (selectedPhysicalVariant ? selectedPhysicalVariant.stock : selectedPhysicalProduct.stock) || 0 }} disponibles
            </span>
          </div>
          <button @click="showPhysicalModal = false" type="button" class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700/80 shadow-md flex items-center justify-center text-sm sm:text-base font-bold transition-all shrink-0 cursor-pointer ml-auto" title="Cerrar ventana">✕</button>
        </div>

        <!-- Imagen y Galería + Info de Precios -->
        <div class="flex flex-col sm:flex-row gap-6 items-start">
          <div class="w-full sm:w-64 shrink-0 space-y-2">
            <div class="w-full h-56 sm:h-64 bg-white rounded-3xl p-4 flex items-center justify-center shadow-2xl border-2 border-white/20 overflow-hidden group">
              <img 
                :src="activePhysicalImage || selectedPhysicalProduct.image" 
                :alt="selectedPhysicalProduct.name" 
                class="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform duration-300"
              >
            </div>
            <!-- Miniaturas de Galería de Imágenes si hay más de 1 -->
            <div v-if="selectedPhysicalProduct.images && selectedPhysicalProduct.images.length > 1" class="flex gap-2 overflow-x-auto py-1 custom-scrollbar">
              <button 
                v-for="(img, idx) in selectedPhysicalProduct.images" 
                :key="idx"
                type="button"
                @click="selectPhysicalImage(img)"
                class="w-12 h-12 rounded-xl bg-white p-1 border-2 shrink-0 transition-all cursor-pointer overflow-hidden flex items-center justify-center"
                :class="(activePhysicalImage === img || (!activePhysicalImage && idx === 0)) ? 'border-amber-400 scale-105 shadow-md' : 'border-slate-700 opacity-70 hover:opacity-100'"
              >
                <img :src="img" :alt="selectedPhysicalProduct.name" class="max-h-full max-w-full object-contain" />
              </button>
            </div>
          </div>

          <div class="space-y-3 flex-1">
            <h3 class="text-lg sm:text-xl font-black text-white leading-snug">{{ selectedPhysicalProduct.name }}</h3>

            <!-- Precios: Oferta Rebajado + Real de Lista -->
            <div class="space-y-1 bg-slate-950 p-3.5 rounded-2xl border border-slate-800">
              <div class="flex items-baseline gap-3">
                <span class="text-2xl sm:text-3xl font-black text-amber-400 font-mono">
                  {{ selectedPhysicalVariant?.priceFormatted || selectedPhysicalProduct.price }}
                </span>
                <span 
                  v-if="selectedPhysicalVariant?.comparePriceFormatted || (selectedPhysicalProduct.hasDiscount && selectedPhysicalProduct.originalPrice)" 
                  class="text-sm sm:text-base text-slate-400 line-through font-mono"
                >
                  {{ selectedPhysicalVariant?.comparePriceFormatted || selectedPhysicalProduct.originalPrice }}
                </span>
              </div>
              <div class="flex flex-wrap items-center gap-2 pt-1">
                <span 
                  v-if="selectedPhysicalProduct.hasDiscount && selectedPhysicalProduct.discountPercentage > 0" 
                  class="bg-red-600/20 text-red-400 border border-red-500/30 text-xs font-bold px-2 py-0.5 rounded-full"
                >
                  🔥 ¡Ahorras {{ selectedPhysicalProduct.discountPercentage }}% en esta oferta!
                </span>
                <span 
                  v-if="(selectedPhysicalVariant ? selectedPhysicalVariant.price : selectedPhysicalProduct.priceNumeric) >= 40000" 
                  class="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-xs font-bold px-2 py-0.5 rounded-full"
                >
                  ✓ Califica para Envío Gratis
                </span>
              </div>
            </div>

            <!-- Selector de Variantes / Opciones (si el producto tiene más de 1 variable) -->
            <div v-if="selectedPhysicalProduct.variables && selectedPhysicalProduct.variables.length > 1" class="space-y-2 bg-slate-950 p-3.5 rounded-2xl border border-sky-500/30">
              <div class="flex items-center justify-between text-xs">
                <span class="font-bold text-sky-300">Seleccionar Opción / Variante:</span>
                <span class="text-amber-400 font-mono font-bold">{{ selectedPhysicalVariant?.name }}</span>
              </div>
              <div class="flex flex-wrap gap-2">
                <button 
                  v-for="v in selectedPhysicalProduct.variables" 
                  :key="v.id"
                  type="button"
                  @click="selectPhysicalVariant(v)"
                  class="px-3 py-1.5 rounded-xl text-xs font-bold transition-all border flex items-center gap-1.5 cursor-pointer"
                  :class="selectedPhysicalVariant?.id === v.id 
                    ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-md font-black scale-105' 
                    : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'"
                >
                  <span>{{ v.name }}</span>
                  <span v-if="v.stock !== undefined" class="text-[10px] opacity-75">({{ v.stock }} un.)</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Descripción Completa -->
        <div class="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-2 text-xs">
          <h4 class="font-bold text-slate-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
            <span>📋</span>
            <span>Descripción y Especificaciones:</span>
          </h4>
          <div 
            class="text-slate-300 leading-relaxed space-y-2 [&>p]:mb-2 [&>h1]:text-sm [&>h1]:font-bold [&>h1]:text-white [&>ul]:list-disc [&>ul]:pl-4" 
            v-html="selectedPhysicalProduct.description || 'Sin descripción adicional.'"
          ></div>
        </div>

        <!-- Previsualización de Enlace Directo del Producto -->
        <div class="bg-slate-950 p-3.5 rounded-2xl border border-sky-500/30 space-y-2 text-xs">
          <div class="flex items-center justify-between">
            <span class="font-bold text-sky-400 flex items-center gap-1.5 text-[11px]">
              <span>🔗</span> Enlace Directo Oficial del Producto:
            </span>
            <span class="text-[10px] font-mono text-slate-400 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
              Ref: {{ clientForm.selectedResellerId || 'DIRECT' }}
            </span>
          </div>
          <div class="flex items-center gap-2">
            <input 
              :value="getProductDirectUrl(selectedPhysicalProduct)" 
              readonly 
              class="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 font-mono outline-none select-all"
            >
            <button 
              @click="copyShareProductUrl(selectedPhysicalProduct)" 
              class="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs px-3.5 py-2 rounded-xl transition flex items-center gap-1"
              title="Copiar URL"
            >
              <span>📋</span> Copiar
            </button>
          </div>
        </div>

        <!-- Opción de Compartir Producto: PLACA CON LOGO + LINK -->
        <div class="bg-gradient-to-r from-amber-950/40 via-slate-950 to-slate-950 p-4 rounded-2xl border border-amber-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs shadow-md">
          <div class="space-y-0.5">
            <div class="font-black text-amber-300 flex items-center gap-1.5">
              <span>📤</span>
              <span>COMPARTIR ESTE PRODUCTO</span>
            </div>
            <div class="text-[11px] text-slate-300">
              Genera una placa directa con logo y precio o envía el enlace oficial por WhatsApp.
            </div>
          </div>
          <div class="flex flex-wrap gap-2 shrink-0 w-full sm:w-auto">
            <button
              @click="openSharePlaqueForPhysical(selectedPhysicalProduct)"
              class="flex-1 sm:flex-none bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 text-slate-950 font-black px-4 py-2 rounded-xl flex items-center justify-center gap-1.5 transition-all text-xs cursor-pointer shadow"
              title="Abrir placa lista para compartir con logo oficial"
            >
              <span>📤 Placa Compartir</span>
            </button>
            <button @click="shareProductWhatsApp(selectedPhysicalProduct)" class="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-2 rounded-xl flex items-center justify-center gap-1 transition-all text-xs cursor-pointer">
              <span>WhatsApp</span>
            </button>
            <button @click="copyShareProductUrl(selectedPhysicalProduct)" class="bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold px-3 py-2 rounded-xl border border-slate-700 flex items-center justify-center gap-1 transition-all text-xs cursor-pointer">
              <span>🔗 Link</span>
            </button>
          </div>
        </div>

        <div class="flex items-center gap-3 pt-2">
          <div class="flex items-center border border-slate-800 rounded-xl bg-slate-950 p-1">
            <button @click="physicalQuantity = Math.max(1, physicalQuantity - 1)" class="w-8 h-8 rounded-lg bg-slate-800 text-white font-bold hover:bg-slate-700">-</button>
            <span class="px-3 text-sm font-bold text-white">{{ physicalQuantity }}</span>
            <button @click="physicalQuantity++" class="w-8 h-8 rounded-lg bg-slate-800 text-white font-bold hover:bg-slate-700">+</button>
          </div>
          <button @click="addPhysicalToCart(selectedPhysicalProduct, physicalQuantity)" class="flex-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black py-3 rounded-xl transition-all shadow-lg text-sm flex items-center justify-center gap-2 cursor-pointer">
            <span>Agregar al Pedido ({{ physicalQuantity }} un.){{ selectedPhysicalVariant && selectedPhysicalVariant.name !== 'Variante 1' ? ' - ' + selectedPhysicalVariant.name : '' }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- MODAL DE CONFIRMACIÓN DE PEDIDO Y ENVÍO DE COMPROBANTE POR WHATSAPP -->
    <div v-if="showOrderSuccessModal && lastPlacedOrder" class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div class="bg-slate-900 border border-slate-700 w-full max-w-xl rounded-3xl p-6 sm:p-8 shadow-2xl relative space-y-6 max-h-[90vh] overflow-y-auto overscroll-contain custom-scrollbar">
        
        <!-- Header con ícono de éxito -->
        <div class="text-center space-y-3">
          <div class="w-16 h-16 rounded-2xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 flex items-center justify-center text-3xl mx-auto shadow-xl shadow-emerald-500/10">
            ✓
          </div>
          <div>
            <span class="text-[11px] font-mono font-bold text-emerald-400 bg-emerald-500/10 px-3 py-1 rounded-full border border-emerald-500/20">
              PEDIDO REGISTRADO CON ÉXITO
            </span>
            <h3 class="text-2xl font-black text-white mt-2">¡Gracias por tu compra, {{ lastPlacedOrder.customerName }}!</h3>
            <p class="text-xs text-slate-400 mt-1">
              Tu identificador de pedido es <span class="text-brand-accent font-mono font-bold text-sm">#{{ lastPlacedOrder.clientNumber }}</span>
            </p>
          </div>
        </div>

        <!-- CLAVE DE ACCESO A TU BÓVEDA -->
        <div class="bg-gradient-to-r from-amber-500/10 via-slate-950 to-indigo-950/40 p-4 rounded-2xl border border-amber-500/30 flex items-center justify-between gap-3 shadow-lg">
          <div>
            <div class="flex items-center gap-1.5 text-amber-400 font-bold text-xs uppercase tracking-wider">
              <span>🔐</span>
              <span>Clave PIN de tu Bóveda Privada</span>
            </div>
            <p class="text-[11px] text-slate-300 mt-0.5">
              Guarda este PIN junto a tu celular para consultar tus accesos y cuentas en <span class="text-sky-300 font-mono">streamepro.me/boveda</span>
            </p>
          </div>
          <div class="bg-slate-950 border border-amber-500/50 px-4 py-2 rounded-xl text-center shrink-0 shadow-inner">
            <span class="text-[9px] text-slate-400 uppercase font-mono block">Tu PIN</span>
            <span class="text-xl font-black font-mono text-amber-300 tracking-widest">{{ lastPlacedOrder.pin }}</span>
          </div>
        </div>

        <!-- PASO 1: RESUMEN DEL PEDIDO -->
        <div class="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-2.5 text-xs font-mono">
          <div class="flex justify-between items-center text-slate-400 border-b border-slate-800/80 pb-2">
            <span class="font-bold uppercase tracking-wider text-[10px]">Detalle de Artículos</span>
            <span class="text-white font-bold">{{ lastPlacedOrder.items.length }} ítem(s)</span>
          </div>

          <div class="space-y-1.5 max-h-36 overflow-y-auto pr-1">
            <div v-for="(item, idx) in lastPlacedOrder.items" :key="idx" class="flex justify-between items-center text-slate-300">
              <span class="truncate max-w-[220px] sm:max-w-[300px]">
                {{ item.name || item.platform }} <span class="text-slate-500">(x{{ item.quantity || item.units || 1 }})</span>
              </span>
              <span class="text-white font-bold shrink-0">
                ${{ ((item.clientPrice || item.priceNumeric || 0) * (item.quantity || item.units || 1)).toLocaleString() }} ARS
              </span>
            </div>
          </div>

          <div class="border-t border-slate-800/80 pt-2 flex justify-between items-center text-sm font-sans font-bold">
            <span class="text-slate-300">Total a Abonar:</span>
            <span class="text-emerald-400 text-xl font-mono font-black">${{ lastPlacedOrder.total.toLocaleString() }} ARS</span>
          </div>
          <div v-if="lastPlacedOrder.promoCode && lastPlacedOrder.promoDiscountAmount > 0" class="flex justify-between items-center text-[11px] text-amber-300 font-mono">
            <span>🏷️ Descuento aplicado ({{ lastPlacedOrder.promoCode }}):</span>
            <span>- ${{ lastPlacedOrder.promoDiscountAmount.toLocaleString() }} ARS</span>
          </div>
        </div>

        <!-- TICKETS DE SORTEOS GANADOS POR LA COMPRA -->
        <div
          v-if="lastPlacedOrder.awardedGiveawayTickets?.length > 0"
          class="bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-rose-500/15 border border-amber-500/40 rounded-2xl p-4 space-y-2"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-black text-amber-300 flex items-center gap-1.5">
              <span>🎟️</span>
              <span>¡Sumaste Chances Automáticas en Sorteos!</span>
            </span>
            <RouterLink
              :to="getSectionLink('sorteos')"
              @click="showOrderSuccessModal = false"
              class="text-[10px] font-black bg-amber-400 text-slate-950 px-2.5 py-1 rounded-lg hover:bg-amber-300 transition"
            >
              Ver Sorteos →
            </RouterLink>
          </div>
          <div class="space-y-1.5">
            <div v-for="t in lastPlacedOrder.awardedGiveawayTickets" :key="t.entryId" class="text-xs text-slate-200 bg-slate-950/80 p-2.5 rounded-xl border border-amber-500/30 space-y-1">
              <div class="flex items-center justify-between">
                <span class="truncate pr-2 font-bold">{{ t.giveawayTitle }}</span>
                <span class="font-mono font-black text-amber-300 shrink-0">+{{ t.tickets }} chance(s)</span>
              </div>
              <div v-if="t.luckyNumbers?.length" class="space-y-1 pt-0.5">
                <span class="text-[10px] text-slate-400 font-mono block">Tus números de 6 dígitos asignados para el sorteo en vivo:</span>
                <div class="flex flex-wrap gap-1">
                  <span v-for="num in t.luckyNumbers" :key="num" class="bg-amber-400 text-slate-950 px-2 py-0.5 rounded font-mono font-black text-[11px] tracking-wider shadow">
                    🎟️ #{{ num }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- PASO 2: DATOS BANCARIOS (SI TIENE STREAMING / DIGITAL Y QUEDA SALDO A TRANSFERIR) -->
        <div v-if="lastPlacedOrder.digitalItems.length > 0 && !lastPlacedOrder.isFullyPaidWithWallet && Number(lastPlacedOrder.total || 0) > 0" class="bg-gradient-to-br from-indigo-950/40 via-slate-950 to-slate-950 p-5 rounded-2xl border border-brand-accent/40 space-y-3">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-brand-accent uppercase tracking-wider flex items-center gap-1.5">
              <span>💳</span>
              <span>Datos Oficiales para Transferir</span>
            </span>
            <button 
              @click="copyBankDetails" 
              class="bg-brand-accent/20 hover:bg-brand-accent/30 text-brand-accent font-bold px-2.5 py-1 rounded-lg text-[10px] transition-colors border border-brand-accent/30 cursor-pointer flex items-center gap-1"
            >
              <span>📋 Copiar Datos</span>
            </button>
          </div>

          <div class="space-y-1.5 text-xs font-mono text-slate-300">
            <div class="flex justify-between">
              <span class="text-slate-500">Titular:</span>
              <strong class="text-white">
                {{ lastPlacedOrder.isDirect ? (lastPlacedOrder.providerBankInfo?.holderName || 'Cristian Hejt') : (lastPlacedOrder.reseller?.holderName || lastPlacedOrder.reseller?.name) }}
              </strong>
            </div>
            <div class="flex justify-between">
              <span class="text-slate-500">Banco / Billetera:</span>
              <span class="text-slate-200">
                {{ lastPlacedOrder.isDirect ? (lastPlacedOrder.providerBankInfo?.bankName || 'Mercado Pago') : (lastPlacedOrder.reseller?.bankName || 'Mercado Pago') }}
              </span>
            </div>
            <div class="flex justify-between">
              <span class="text-slate-500">CUIT / CUIL:</span>
              <span class="text-slate-200">
                {{ lastPlacedOrder.isDirect ? (lastPlacedOrder.providerBankInfo?.cuit || '20-00000000-0') : (lastPlacedOrder.reseller?.cuit || '20-00000000-0') }}
              </span>
            </div>
            <div class="p-2.5 bg-slate-900 rounded-xl border border-slate-800 flex justify-between items-center mt-2">
              <span class="text-slate-400 text-[11px]">CBU / Alias:</span>
              <span class="text-amber-300 font-bold text-sm tracking-wide">
                {{ lastPlacedOrder.isDirect ? (lastPlacedOrder.providerBankInfo?.cbuAlias || 'STREAMEPRO') : (lastPlacedOrder.reseller?.cbuAlias || 'PAGOS.DISTRIBUIDOR') }}
              </span>
            </div>
          </div>
        </div>

        <!-- AVISO DE PRODUCTO FÍSICO (SI TIENE PRODUCTOS FÍSICOS) -->
        <div v-if="lastPlacedOrder.physicalItems.length > 0" class="bg-amber-500/10 border border-amber-500/30 p-4 rounded-2xl text-xs text-amber-300 space-y-1">
          <div class="font-bold flex items-center gap-1.5 text-amber-400">
            <span>📦</span>
            <span>Productos Físicos en Estado PENDIENTE</span>
          </div>
          <p class="text-slate-300 text-[11px] leading-relaxed">
            Un asesor oficial se comunicará contigo por WhatsApp para confirmar stock disponible y acordar el costo final de entrega a tu domicilio antes de solicitar cualquier pago.
          </p>
        </div>

        <!-- AVISO DE TIEMPO DE ENTREGA Y ESTADO DIRECTO EN PANEL -->
        <div class="bg-gradient-to-br from-emerald-950/40 via-slate-900 to-sky-950/40 border border-emerald-500/30 p-4 rounded-2xl text-xs space-y-2 shadow-lg">
          <div class="flex items-center gap-2 text-emerald-400 font-bold">
            <span class="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
            <span>¡Pedido Registrado Directamente en el Panel Oficial!</span>
          </div>
          <p class="text-slate-300 text-xs leading-relaxed">
            Tu orden ha ingresado de forma instantánea al <strong class="text-white">Panel del {{ lastPlacedOrder.isDirect ? 'Proveedor Mayorista' : 'Revendedor y Proveedor' }}</strong>.
            Tiempo estimado de entrega de accesos: <strong class="text-amber-300 font-bold">10 minutos a 1 hora</strong>.
          </p>

          <!-- Estado del Comprobante en Mini Nube -->
          <div v-if="lastPlacedOrder.hasReceipt" class="bg-sky-500/10 border border-sky-500/20 p-2.5 rounded-xl flex items-center justify-between gap-2 text-[11px] text-sky-200 font-mono">
            <div class="flex items-center gap-2 truncate">
              <span>☁️</span>
              <span class="truncate">Comprobante en Mini Nube: <strong>{{ lastPlacedOrder.receiptFileName || 'Archivo cargado' }}</strong></span>
            </div>
            <span class="text-emerald-400 font-bold shrink-0">✓ Verificando</span>
          </div>
          <div v-else-if="!lastPlacedOrder.isFullyPaidWithWallet && Number(lastPlacedOrder.total || 0) > 0" class="text-[11px] text-amber-300/90 flex items-center gap-1.5">
            <span>ℹ️</span>
            <span>No adjuntaste comprobante. Puedes consultarlo o reportarlo desde tu Bóveda de Clientes.</span>
          </div>
          <div v-else class="text-[11px] text-emerald-300 flex items-center gap-1.5">
            <span>⚡</span>
            <span>Abonado 100% con tu saldo de Billetera StreamePro. Sin transferencia adicional requerida.</span>
          </div>
        </div>

        <!-- ACCIONES PRINCIPALES: BÓVEDA DIRECTA Y WHATSAPP OPCIONAL -->
        <div class="space-y-3 pt-1">
          <!-- BOTÓN PRINCIPAL: IR A LA BÓVEDA -->
          <button 
            @click="goToCustomerPortal" 
            class="w-full bg-gradient-to-r from-sky-500 via-indigo-600 to-blue-600 hover:brightness-110 text-white font-black py-4 rounded-2xl shadow-xl shadow-indigo-500/25 transition-all text-sm sm:text-base flex items-center justify-center gap-2 cursor-pointer"
          >
            <span class="text-xl">🔐</span>
            <span>Ir a mi Bóveda y Consultar Mis Accesos</span>
            <span>→</span>
          </button>

          <!-- BOTÓN SECUNDARIO: WHATSAPP OPCIONAL -->
          <button 
            @click="sendOrderToWhatsApp" 
            class="w-full bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 hover:text-white font-bold py-3 rounded-xl text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <span class="text-base">💬</span>
            <span>Enviar comprobante o consultar por WhatsApp (Opcional)</span>
            <span class="text-[10px] bg-slate-950/40 px-2 py-0.5 rounded-full font-mono text-emerald-400 font-bold">{{ lastPlacedOrder.isDirect ? (lastPlacedOrder.providerBankInfo?.whatsapp || adminStore.adminAuth?.whatsapp || '+54 9 291 565-8321') : (lastPlacedOrder.reseller?.shopConfig?.whatsapp || lastPlacedOrder.reseller?.contactNumber || lastPlacedOrder.reseller?.whatsapp || '+54 9 291 565-8321') }}</span>
          </button>

          <div class="flex justify-center pt-1">
            <button 
              @click="showOrderSuccessModal = false" 
              class="text-slate-400 hover:text-slate-200 text-xs py-1 transition-colors cursor-pointer"
            >
              🛒 Continuar en la Tienda
            </button>
          </div>
        </div>

      </div>
    </div>

    <!-- MODAL LIGHTBOX: IMAGEN DE PRODUCTO FÍSICO EN FOCO HD -->
    <div v-if="showImageZoomModal && selectedPhysicalProduct" class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/90 backdrop-blur-md animate-in fade-in duration-200" @click="showImageZoomModal = false">
      <div class="relative max-w-2xl w-full bg-slate-900 border border-slate-700 rounded-3xl p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto overscroll-contain custom-scrollbar" @click.stop>
        <div class="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h4 class="font-black text-white text-sm sm:text-base">{{ selectedPhysicalProduct.name }}</h4>
            <span class="text-amber-400 font-black text-xs font-mono">{{ selectedPhysicalProduct.price }}</span>
          </div>
          <button @click="showImageZoomModal = false" type="button" class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700/80 shadow-md flex items-center justify-center text-sm sm:text-base font-bold transition-all shrink-0 cursor-pointer ml-auto" title="Cerrar ventana">✕</button>
        </div>
        <div class="w-full h-80 sm:h-96 bg-white rounded-2xl p-4 flex items-center justify-center shadow-inner overflow-hidden">
          <img :src="selectedPhysicalProduct.image" :alt="selectedPhysicalProduct.name" class="max-h-full max-w-full object-contain" @error="(e) => e.target.src = '/og-banner.png'">
        </div>
        <div class="flex justify-between items-center text-xs text-slate-400">
          <span class="font-mono text-[11px] text-emerald-400 flex items-center gap-1">
            <span>✓</span> Imagen Oficial en Foco Ultra HD
          </span>
          <button @click="showImageZoomModal = false" class="bg-slate-800 hover:bg-slate-700 text-white px-4 py-1.5 rounded-xl font-bold transition">Cerrar</button>
        </div>
      </div>
    </div>

    <!-- MODAL: DETALLE DEL VIDEOJUEGO DIGITAL (PS4 / PS5) -->
    <div v-if="showGamingDetailModal && selectedGamingProduct" class="fixed inset-0 z-[80] flex items-center justify-center p-2.5 sm:p-5 pt-14 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-fade-in">
      <div class="bg-[#0b0f19] border border-indigo-500/40 rounded-3xl max-w-2xl w-full max-h-[92vh] overflow-y-auto custom-scrollbar p-4 sm:p-6 space-y-4 sm:space-y-5 shadow-2xl relative">
        <button @click="showGamingDetailModal = false" type="button" class="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700/80 shadow-md flex items-center justify-center text-sm sm:text-base font-bold transition-all cursor-pointer z-30" title="Cerrar">✕</button>

        <!-- Portada e Info Principal (Adaptable a Móvil, Tablet y Desktop) -->
        <div class="flex items-start sm:items-center gap-3.5 sm:gap-5 pr-10">
          <div class="w-20 h-28 sm:w-28 sm:h-36 rounded-2xl overflow-hidden shrink-0 bg-slate-950 border border-indigo-500/40 shadow-xl relative">
            <img :src="selectedGamingProduct.image" :alt="selectedGamingProduct.title" class="w-full h-full object-cover" @error="(e) => e.target.src = 'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?w=800&auto=format&fit=crop&q=80'">
          </div>
          <div class="space-y-1.5 flex-1 min-w-0">
            <div class="flex flex-wrap items-center gap-1.5">
              <span :class="['text-[10px] font-mono font-black px-2.5 py-0.5 rounded-full shadow flex items-center gap-1', getGamePlatformBadge(selectedGamingProduct).badgeClass]">
                <span>{{ getGamePlatformBadge(selectedGamingProduct).text }}</span>
              </span>
              <span v-if="getGameLanguageBadge(selectedGamingProduct.title)" class="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded-full font-black flex items-center gap-1">
                <span>🇪🇸</span>
                <span>{{ getGameLanguageBadge(selectedGamingProduct.title) }}</span>
              </span>
              <span class="text-[10px] bg-slate-800 text-slate-200 border border-white/10 px-2 py-0.5 rounded-full font-bold">
                {{ selectedGamingProduct.category }}
              </span>
              <span v-if="selectedGamingProduct.subcategory" class="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-full font-bold">
                {{ selectedGamingProduct.subcategory }}
              </span>
            </div>
            <h3 class="text-lg sm:text-2xl font-black text-white leading-tight">
              {{ formatDisplayGameTitle(selectedGamingProduct.title) }}
            </h3>
            <div class="flex items-baseline gap-1.5 font-mono">
              <span class="text-xl sm:text-2xl font-black text-emerald-400">
                ${{ (getGameSelectedLicense(selectedGamingProduct.id) === 'primary' ? selectedGamingProduct.effectivePrimaryPrice : selectedGamingProduct.effectiveSecondaryPrice)?.toLocaleString() }}
              </span>
              <span class="text-xs text-slate-400 font-bold">ARS</span>
              <span class="text-[10px] font-bold text-indigo-300 bg-indigo-500/15 border border-indigo-500/30 px-2 py-0.5 rounded-md ml-1">
                {{ getGameSelectedLicense(selectedGamingProduct.id) === 'primary' ? '⭐️ Cuenta Primaria' : '⚡️ Cuenta Secundaria' }}
              </span>
            </div>
            <p class="hidden sm:block text-xs text-slate-300 leading-relaxed line-clamp-2">
              {{ selectedGamingProduct.description }}
            </p>
          </div>
        </div>

        <!-- Selector de Consola para Juegos Multiplataforma (PS5 vs PS4) -->
        <div v-if="selectedGamingProduct.platform && (selectedGamingProduct.platform.includes('/') || (selectedGamingProduct.platform.includes('PS4') && selectedGamingProduct.platform.includes('PS5')))" class="bg-slate-950/90 p-3.5 rounded-2xl border border-indigo-500/30 space-y-2">
          <div class="flex items-center justify-between">
            <label class="block font-black uppercase text-indigo-300 text-xs flex items-center gap-1.5">
              <span>🕹️</span> Selecciona tu Consola:
            </label>
            <span class="text-[10px] font-mono font-bold text-sky-400 bg-sky-500/10 px-2 py-0.5 rounded-full border border-sky-500/20">
              Dual-Gen Oficial
            </span>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button 
              type="button" 
              @click="setGameConsole(selectedGamingProduct.id, 'PS5')"
              :class="[
                'p-2.5 sm:p-3 rounded-xl border flex flex-col items-center justify-center gap-1 transition-all cursor-pointer',
                getGameSelectedConsole(selectedGamingProduct) === 'PS5' 
                  ? 'bg-blue-600/30 border-blue-400 text-white shadow-lg ring-2 ring-blue-500/40' 
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800'
              ]"
            >
              <span class="font-black text-xs sm:text-sm flex items-center gap-1.5">
                <span>⚡</span> PlayStation 5
              </span>
              <span class="text-[10px] text-sky-300 font-medium">4K 60FPS • DualSense • SSD</span>
            </button>
            <button 
              type="button" 
              @click="setGameConsole(selectedGamingProduct.id, 'PS4')"
              :class="[
                'p-2.5 sm:p-3 rounded-xl border flex flex-col items-center justify-center gap-1 transition-all cursor-pointer',
                getGameSelectedConsole(selectedGamingProduct) === 'PS4' 
                  ? 'bg-sky-600/30 border-sky-400 text-white shadow-lg ring-2 ring-sky-500/40' 
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800'
              ]"
            >
              <span class="font-black text-xs sm:text-sm flex items-center gap-1.5">
                <span>🎮</span> PlayStation 4
              </span>
              <span class="text-[10px] text-slate-400 font-medium">Full HD 1080p • PS4 Pro / Slim</span>
            </button>
          </div>
        </div>

        <!-- Selector de Cuenta Primaria vs Cuenta Secundaria en Modal -->
        <div v-if="selectedGamingProduct.platform && (selectedGamingProduct.platform.includes('PC') || selectedGamingProduct.platform.includes('Steam'))" class="bg-slate-950 p-4 rounded-2xl border border-purple-500/30 space-y-1.5">
          <div class="flex items-center justify-between">
            <span class="text-xs font-black text-purple-300">🔑 Clave Digital Oficial Steam</span>
            <span class="text-[10px] bg-purple-500/20 text-purple-300 border border-purple-500/30 px-2 py-0.5 rounded font-mono font-bold">100% Permanente</span>
          </div>
          <div class="text-2xl font-black text-white font-mono">${{ selectedGamingProduct.effectivePrimaryPrice?.toLocaleString() }} ARS</div>
          <p class="text-xs text-slate-300">Recibes una clave oficial de activación directa para canjear en la aplicación Steam en tu computadora. El juego queda asociado de por vida a tu cuenta personal con soporte para multijugador y logros.</p>
        </div>

        <!-- Caso PS3: Licencia Digital Completa en Modal -->
        <div v-else-if="selectedGamingProduct.platform && selectedGamingProduct.platform.includes('PS3')" class="bg-slate-950 p-4 rounded-2xl border border-cyan-500/30 space-y-1.5">
          <div class="flex items-center justify-between">
            <span class="text-xs font-black text-cyan-300">🕹️ Licencia Digital Oficial PlayStation 3</span>
            <span class="text-[10px] bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 px-2 py-0.5 rounded font-mono font-bold">100% Permanente</span>
          </div>
          <div class="text-2xl font-black text-white font-mono">${{ selectedGamingProduct.effectivePrimaryPrice?.toLocaleString() }} ARS</div>
          <p class="text-xs text-slate-300">Recibes una cuenta oficial verificada para descargar el juego completo directamente desde PlayStation Store en tu consola PS3. Puedes jugar con o sin conexión a internet y guardar tus avances.</p>
        </div>

        <!-- Comparativa Visual Rica: Cuenta Primaria vs Cuenta Secundaria -->
        <div v-else class="space-y-2.5 bg-slate-950/90 p-3.5 sm:p-4 rounded-2xl border border-indigo-500/30">
          <div class="flex items-center justify-between">
            <label class="block font-black uppercase text-indigo-300 text-xs">
              Selecciona tu Modalidad de Juego:
            </label>
            <span class="text-[10px] text-emerald-400 font-mono font-bold">100% Original y Permanente</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <!-- Tarjeta Cuenta Primaria -->
            <div 
              @click="setGameLicense(selectedGamingProduct.id, 'primary')"
              :class="[
                'p-3.5 rounded-2xl border-2 cursor-pointer transition-all space-y-2 relative overflow-hidden',
                getGameSelectedLicense(selectedGamingProduct.id) === 'primary' 
                  ? 'bg-blue-950/70 border-blue-500 shadow-xl ring-2 ring-blue-500/30 text-white' 
                  : 'bg-slate-900/80 border-slate-800 opacity-70 hover:opacity-100 text-slate-300'
              ]"
            >
              <span class="absolute top-0 right-0 bg-gradient-to-r from-blue-600 to-indigo-600 text-white text-[9px] font-black uppercase px-2 py-0.5 rounded-bl-lg">
                ⭐ MÁS ELEGIDA
              </span>
              <div class="flex items-center gap-2">
                <span class="text-sm font-black text-blue-300">👑 Cuenta Primaria</span>
              </div>
              <div class="flex items-baseline gap-1 font-mono">
                <span class="text-2xl font-black text-white">${{ selectedGamingProduct.effectivePrimaryPrice?.toLocaleString() }}</span>
                <span class="text-xs text-slate-400 font-bold">ARS</span>
              </div>
              <div class="space-y-1 text-[11px] text-slate-300 pt-1.5 border-t border-white/10">
                <div class="flex items-center gap-1.5"><span class="text-emerald-400 font-bold">✓</span> Juegas con tu usuario de siempre</div>
                <div class="flex items-center gap-1.5"><span class="text-emerald-400 font-bold">✓</span> Acumulas tus propios trofeos</div>
                <div class="flex items-center gap-1.5"><span class="text-emerald-400 font-bold">✓</span> Juegas con o sin conexión a internet</div>
                <div class="flex items-center gap-1.5"><span class="text-emerald-400 font-bold">✓</span> Compatible con multijugador online</div>
              </div>
            </div>

            <!-- Tarjeta Cuenta Secundaria -->
            <div 
              @click="setGameLicense(selectedGamingProduct.id, 'secondary')"
              :class="[
                'p-3.5 rounded-2xl border-2 cursor-pointer transition-all space-y-2 relative overflow-hidden',
                getGameSelectedLicense(selectedGamingProduct.id) === 'secondary' 
                  ? 'bg-amber-950/70 border-amber-500 shadow-xl ring-2 ring-amber-500/30 text-white' 
                  : 'bg-slate-900/80 border-slate-800 opacity-70 hover:opacity-100 text-slate-300'
              ]"
            >
              <span class="absolute top-0 right-0 bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 text-[9px] font-black uppercase px-2 py-0.5 rounded-bl-lg">
                ⚡ MÁXIMO AHORRO
              </span>
              <div class="flex items-center gap-2">
                <span class="text-sm font-black text-amber-300">⚡️ Cuenta Secundaria</span>
              </div>
              <div class="flex items-baseline gap-1 font-mono">
                <span class="text-2xl font-black text-white">${{ selectedGamingProduct.effectiveSecondaryPrice?.toLocaleString() }}</span>
                <span class="text-xs text-slate-400 font-bold">ARS</span>
              </div>
              <div class="space-y-1 text-[11px] text-slate-300 pt-1.5 border-t border-white/10">
                <div class="flex items-center gap-1.5"><span class="text-emerald-400 font-bold">✓</span> Mismo juego completo oficial</div>
                <div class="flex items-center gap-1.5"><span class="text-emerald-400 font-bold">✓</span> Juegas desde el usuario asignado</div>
                <div class="flex items-center gap-1.5"><span class="text-amber-400 font-bold">⚠️</span> Requiere internet al iniciar sesión</div>
                <div class="flex items-center gap-1.5"><span class="text-emerald-400 font-bold">✓</span> Ahorro del 50% garantizado</div>
              </div>
            </div>
          </div>
        </div>

        <!-- Banner Comparativo de Ahorro Real frente a PlayStation Store (+60% Impuestos) -->
        <div class="bg-emerald-950/30 border border-emerald-500/30 p-3 rounded-2xl flex items-center justify-between text-xs text-emerald-300">
          <div class="flex items-center gap-2">
            <span class="text-base shrink-0">🔥</span>
            <span><strong>Precios Finales en Pesos:</strong> Sin percepciones ni el 60% de impuestos que cobra PlayStation Store con tarjetas bancarias. ¡Ahorras hasta un 50% directo!</span>
          </div>
        </div>

        <!-- Guía de Activación y Descarga en 4 Pasos -->
        <div class="bg-gradient-to-r from-indigo-950/40 via-slate-950 to-slate-950 border border-indigo-500/25 p-4 rounded-2xl space-y-2 text-xs">
          <div class="flex items-center justify-between text-indigo-300 font-black">
            <span class="flex items-center gap-2">
              <span>🚀</span> ¿Cómo se entrega e instala tu juego?
            </span>
            <span class="text-[10px] text-emerald-400 font-mono">Paso a Paso Oficial</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            <div class="bg-slate-900/90 p-2.5 rounded-xl border border-slate-800">
              <span class="text-amber-400 font-black block mb-0.5">1. Elige Consola</span>
              <span class="text-slate-400">Seleccionas tu consola (PS5/PS4) y tu modalidad preferida.</span>
            </div>
            <div class="bg-slate-900/90 p-2.5 rounded-xl border border-slate-800">
              <span class="text-sky-400 font-black block mb-0.5">2. Abona al Instante</span>
              <span class="text-slate-400">Transferencia Alias/CVU o Mercado Pago sin impuestos país del 60%.</span>
            </div>
            <div class="bg-slate-900/90 p-2.5 rounded-xl border border-slate-800">
              <span class="text-emerald-400 font-black block mb-0.5">3. Recibe en 60m</span>
              <span class="text-slate-400">Te enviamos datos oficiales verificados por WhatsApp con instructivo.</span>
            </div>
            <div class="bg-slate-900/90 p-2.5 rounded-xl border border-slate-800">
              <span class="text-purple-400 font-black block mb-0.5">4. Descarga Directa</span>
              <span class="text-slate-400">Descargas desde la Biblioteca oficial de tu consola y listo para jugar.</span>
            </div>
          </div>
        </div>

        <!-- Descripción en Móvil (Visible solo en pantallas pequeñas) -->
        <p class="sm:hidden text-xs text-slate-300 leading-relaxed bg-slate-950/60 p-2.5 rounded-xl border border-white/[0.06]">
          {{ selectedGamingProduct.description }}
        </p>

        <!-- Especificaciones y Compatibilidad Multi-Dispositivo -->
        <div class="bg-slate-950/90 border border-indigo-500/30 rounded-2xl p-3.5 space-y-2">
          <div class="flex items-center justify-between text-xs font-bold">
            <span class="text-indigo-300 uppercase tracking-wider flex items-center gap-1.5">
              <span>🎮</span> Dispositivos & Requisitos Compatibles
            </span>
            <span class="text-emerald-400 font-mono text-[10px] bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
              ✓ 100% Original
            </span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div class="bg-slate-900/90 p-2.5 rounded-xl border border-slate-800">
              <span class="text-[9px] uppercase font-bold text-slate-500 block">Plataforma</span>
              <span class="font-bold text-white text-[11px] truncate block">{{ selectedGamingProduct.platform || 'Consola / PC' }}</span>
            </div>
            <div class="bg-slate-900/90 p-2.5 rounded-xl border border-slate-800">
              <span class="text-[9px] uppercase font-bold text-slate-500 block">Jugadores</span>
              <span class="font-bold text-white text-[11px] truncate block">Local & Online</span>
            </div>
            <div class="bg-slate-900/90 p-2.5 rounded-xl border border-slate-800">
              <span class="text-[9px] uppercase font-bold text-slate-500 block">Descarga</span>
              <span class="font-bold text-white text-[11px] truncate block">Store Oficial</span>
            </div>
            <div class="bg-slate-900/90 p-2.5 rounded-xl border border-slate-800">
              <span class="text-[9px] uppercase font-bold text-slate-500 block">Entrega</span>
              <span class="font-bold text-emerald-400 text-[11px] truncate block">⚡ 60-90 min</span>
            </div>
          </div>
        </div>

        <!-- Características destacadas -->
        <div class="grid grid-cols-2 gap-2 bg-slate-950 p-3 rounded-2xl border border-slate-800">
          <div v-for="(feat, idx) in selectedGamingProduct.features" :key="idx" class="flex items-center gap-2 text-xs text-slate-300">
            <span class="text-emerald-400 font-bold">✓</span>
            <span class="truncate">{{ feat }}</span>
          </div>
        </div>

        <!-- FICHA TÉCNICA EXPANDIDA Y ESPECIFICACIONES NEXT-GEN (MOSTRAR MÁS) -->
        <div class="bg-slate-950/90 border border-indigo-500/30 rounded-2xl p-4 space-y-3 text-xs">
          <div class="flex items-center justify-between">
            <h4 class="font-black uppercase tracking-wider text-indigo-300 flex items-center gap-2">
              <span>📋</span> Ficha Técnica Ampliada & Compatibilidad
            </h4>
            <span class="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/25">
              Original Verified
            </span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
            <!-- Idiomas y Doblaje -->
            <div class="bg-slate-900/90 p-3 rounded-xl border border-slate-800 space-y-1">
              <div class="flex items-center gap-1.5 font-bold text-sky-400 text-xs">
                <span>🎙️</span> Idiomas & Doblaje Oficial
              </div>
              <p class="text-slate-300"><strong class="text-white">Audio / Voces:</strong> Español Latino Oficial e Inglés Original.</p>
              <p class="text-slate-400"><strong class="text-slate-300">Subtítulos & Textos:</strong> Español, Inglés, Portugués.</p>
            </div>

            <!-- Almacenamiento e Instalación -->
            <div class="bg-slate-900/90 p-3 rounded-xl border border-slate-800 space-y-1">
              <div class="flex items-center gap-1.5 font-bold text-amber-400 text-xs">
                <span>💾</span> Almacenamiento & Descarga
              </div>
              <p class="text-slate-300"><strong class="text-white">Espacio Requerido:</strong> 45 a 90 GB aprox. (según consola).</p>
              <p class="text-slate-400"><strong class="text-slate-300">Instalación:</strong> Descarga 100% directa desde PlayStation Store / Steam.</p>
            </div>

            <!-- Jugadores y Modos de Juego -->
            <div class="bg-slate-900/90 p-3 rounded-xl border border-slate-800 space-y-1">
              <div class="flex items-center gap-1.5 font-bold text-emerald-400 text-xs">
                <span>👥</span> Jugadores & Conectividad
              </div>
              <p class="text-slate-300"><strong class="text-white">Modo Local:</strong> 1 a 4 Jugadores (co-op / pantalla dividida).</p>
              <p class="text-slate-400"><strong class="text-slate-300">Modo Online:</strong> Servidores oficiales PlayStation Network / Cross-play.</p>
            </div>

            <!-- Rendimiento Gráfico -->
            <div class="bg-slate-900/90 p-3 rounded-xl border border-slate-800 space-y-1">
              <div class="flex items-center gap-1.5 font-bold text-purple-400 text-xs">
                <span>⚡</span> Rendimiento Visual
              </div>
              <p class="text-slate-300"><strong class="text-white">PS5 Next-Gen:</strong> 4K a 60 FPS • Audio 3D Tempest • DualSense Háptico.</p>
              <p class="text-slate-400"><strong class="text-slate-300">PS4 / Slim / Pro:</strong> 1080p Full HD • Cargas optimizadas.</p>
            </div>
          </div>
        </div>

        <!-- PREGUNTAS FRECUENTES RÁPIDAS (FAQ) -->
        <div class="bg-slate-950/90 border border-white/[0.08] rounded-2xl p-4 space-y-2.5 text-xs">
          <h4 class="font-black uppercase tracking-wider text-amber-300 flex items-center gap-2">
            <span>❓</span> Preguntas Frecuentes sobre la Activación
          </h4>
          <div class="space-y-2 text-[11px]">
            <div class="bg-slate-900/80 p-2.5 rounded-xl border border-slate-800 space-y-0.5">
              <span class="font-bold text-white block">¿Puedo jugar con mi usuario personal y acumular trofeos?</span>
              <p class="text-slate-400 leading-relaxed">¡Sí! En la modalidad <strong>Cuenta Primaria</strong> vinculas la consola una sola vez y juegas siempre desde tu usuario de toda la vida, sumando trofeos y progreso.</p>
            </div>
            <div class="bg-slate-900/80 p-2.5 rounded-xl border border-slate-800 space-y-0.5">
              <span class="font-bold text-white block">¿Qué diferencia tiene con Cuenta Secundaria?</span>
              <p class="text-slate-400 leading-relaxed">En Cuenta Secundaria juegas directamente desde el perfil provisto. Ahorras más del 50% y solo requiere conexión a internet para iniciar tu sesión.</p>
            </div>
            <div class="bg-slate-900/80 p-2.5 rounded-xl border border-slate-800 space-y-0.5">
              <span class="font-bold text-white block">¿Qué pasa si borro el juego para hacer espacio?</span>
              <p class="text-slate-400 leading-relaxed">Tus partidas quedan a salvo en tu almacenamiento o en la nube, y puedes volver a descargar el juego cuando quieras desde la Biblioteca oficial.</p>
            </div>
          </div>
        </div>

        <!-- TÍTULOS RECOMENDADOS DE LA MISMA CATEGORÍA -->
        <div v-if="relatedGamingProducts.length > 0" class="bg-slate-950/90 border border-indigo-500/25 rounded-2xl p-4 space-y-3">
          <div class="flex items-center justify-between">
            <h4 class="font-black uppercase tracking-wider text-sky-300 text-xs flex items-center gap-2">
              <span>🎯</span> También te puede interesar en {{ selectedGamingProduct.category }}:
            </h4>
            <span class="text-[10px] text-slate-400 font-mono">Recomendados</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div 
              v-for="relGame in relatedGamingProducts" 
              :key="relGame.id"
              @click="openGamingDetail(relGame)"
              class="bg-slate-900/90 hover:bg-slate-800 border border-slate-800 hover:border-indigo-400/50 p-2 rounded-xl transition-all cursor-pointer group/rel text-left space-y-1.5 shadow-md"
            >
              <div class="aspect-square rounded-lg overflow-hidden bg-slate-950 relative">
                <img :src="relGame.image" :alt="relGame.title" class="w-full h-full object-cover group-hover/rel:scale-105 transition-transform">
                <span class="absolute bottom-1 left-1 bg-slate-950/85 text-[8px] font-mono font-bold text-indigo-300 px-1 py-0.2 rounded">
                  {{ relGame.platform }}
                </span>
              </div>
              <h5 class="text-[11px] font-bold text-white line-clamp-1 group-hover/rel:text-sky-300 transition-colors" :title="relGame.title">
                {{ relGame.title }}
              </h5>
              <div class="text-[10px] font-black text-emerald-400 font-mono">
                ${{ (relGame.effectivePrimaryPrice || relGame.effectiveSecondaryPrice)?.toLocaleString() }} ARS
              </div>
            </div>
          </div>
        </div>

        <!-- Garantía Oficial StreamePro (Sin exposición de proveedores externos) -->
        <div class="bg-slate-950 p-3.5 rounded-2xl border border-indigo-500/30 space-y-2 text-xs">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2">
              <span class="text-base">🛡️</span>
              <span class="font-black text-white text-xs">Garantía StreamePro Oficial</span>
              <span class="text-[10px] bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 px-2 py-0.5 rounded-full font-bold">Líder: StreamePro</span>
            </div>
            <span class="text-emerald-400 font-mono font-bold text-[11px]">✓ Entrega 60/90min</span>
          </div>
          <div class="bg-slate-900/80 p-2.5 rounded-xl border border-slate-800/80 text-[11px] text-slate-300 space-y-1.5">
            <div class="flex items-center gap-2">
              <span class="text-emerald-400 font-bold">✓</span>
              <span><strong>Descarga Oficial Directa:</strong> Desde {{ getGameStoreLabel(selectedGamingProduct) }} para {{ selectedGamingProduct.platform }}.</span>
            </div>
            <div class="flex items-center gap-2">
              <span class="text-emerald-400 font-bold">✓</span>
              <span><strong>Licencias 100% Originales:</strong> Cuentas verificadas, seguras y permanentes con garantía total.</span>
            </div>
            <div class="flex items-center gap-2">
              <span class="text-emerald-400 font-bold">✓</span>
              <span><strong>Soporte Técnico 24/7:</strong> Guía de activación y asistencia personalizada en minutos.</span>
            </div>
          </div>
        </div>

        <!-- Botonera de Compra Sticky en Móvil y Adaptable en Desktop: Pedir y Carrito Prominentes -->
        <div class="sticky -bottom-4 sm:-bottom-6 -mx-4 sm:-mx-6 bg-[#0b0f19]/95 backdrop-blur-xl border-t border-indigo-500/30 p-3.5 sm:p-4 space-y-2.5 mt-4 shadow-[0_-10px_25px_rgba(0,0,0,0.8)] z-20">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5">
            <button 
              type="button" 
              @click="buyGamingViaWhatsApp(selectedGamingProduct); showGamingDetailModal = false"
              class="bg-gradient-to-r from-emerald-500 via-emerald-600 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black py-3 px-4 rounded-xl shadow-lg shadow-emerald-950/60 transition-all flex items-center justify-center gap-2 text-xs sm:text-sm cursor-pointer active:scale-95 border border-emerald-300/50"
              title="Pedir directo por WhatsApp con la consola y modalidad elegidas"
            >
              <span class="text-base">💬</span>
              <span>Pedir por WhatsApp</span>
            </button>
            <button 
              type="button" 
              @click="addGameToCartFromModal"
              class="bg-gradient-to-r from-amber-400 via-amber-500 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 font-black py-3 px-4 rounded-xl shadow-xl shadow-amber-950/70 transition-all flex items-center justify-center gap-2 text-xs sm:text-sm cursor-pointer active:scale-95 border border-amber-200/60"
              title="Agregar al carrito de compras"
            >
              <span class="text-base">🛒</span>
              <span>+ Carrito ({{ (getGameSelectedLicense(selectedGamingProduct.id) === 'primary' ? selectedGamingProduct.effectivePrimaryPrice : selectedGamingProduct.effectiveSecondaryPrice)?.toLocaleString() }} ARS)</span>
            </button>
          </div>
          <div class="flex items-center justify-between gap-2 text-[11px] text-slate-400 pt-0.5">
            <button 
              type="button" 
              @click="openGamingShareModal(selectedGamingProduct)"
              class="flex-1 py-1.5 px-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 text-slate-200 hover:text-white border border-white/10 hover:border-sky-400/40 font-bold transition text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
              title="Compartir con mensaje oficial formateado"
            >
              <span>📤</span>
              <span>Compartir</span>
            </button>
            <button
              type="button"
              @click="copyGameTechnicalSheet(selectedGamingProduct)"
              class="flex-1 py-1.5 px-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-sky-300 hover:text-white border border-slate-800 font-bold flex items-center justify-center gap-1 cursor-pointer"
              title="Copiar resumen del juego con precios"
            >
              <span>📋 Copiar Ficha</span>
            </button>
            <button
              type="button"
              @click="copyGamingShareUrl(selectedGamingProduct)"
              class="flex-1 py-1.5 px-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 font-bold flex items-center justify-center gap-1 cursor-pointer"
            >
              <span>🔗 Enlace</span>
            </button>
            <button
              type="button"
              @click="toggleGamingFavorite(selectedGamingProduct.id)"
              :class="[
                'flex-1 py-1.5 px-2 rounded-xl border font-bold flex items-center justify-center gap-1 cursor-pointer transition',
                isGamingFavorite(selectedGamingProduct.id)
                  ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                  : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
              ]"
            >
              <span>{{ isGamingFavorite(selectedGamingProduct.id) ? '❤️ Guardado' : '🤍 Favorito' }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- MODAL COMPLETO DE COMPARTIR VIDEOJUEGO (CON MENSAJE CORRESPONDIENTE Y TODAS LAS FUNCIONES) -->
    <div v-if="showGamingShareModal && selectedGamingShareProduct" class="fixed inset-0 z-[85] flex items-center justify-center p-3 sm:p-5 pt-14 sm:pt-6 pb-6 overflow-y-auto bg-black/85 backdrop-blur-md animate-fade-in">
      <div class="bg-[#0b0f19] border border-sky-500/40 rounded-3xl max-w-lg w-full max-h-[92vh] overflow-y-auto custom-scrollbar p-4 sm:p-6 space-y-4 shadow-2xl relative">
        <button @click="showGamingShareModal = false" type="button" class="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 flex items-center justify-center text-sm font-bold transition-all cursor-pointer z-20" title="Cerrar">✕</button>

        <div class="space-y-1 pr-10">
          <span class="text-[10px] font-mono font-bold uppercase tracking-wider text-sky-400 bg-sky-500/10 px-2 py-0.5 rounded-full border border-sky-500/20">
            Funciones de Difusión StreamePro
          </span>
          <h3 class="text-lg sm:text-xl font-black text-white leading-tight">
            Compartir Videojuego
          </h3>
          <p class="text-xs text-slate-400">
            Difunde la oferta con el mensaje oficial formateado para WhatsApp y redes sociales.
          </p>
        </div>

        <!-- Tarjeta Resumen del Juego -->
        <div class="flex items-center gap-3 bg-slate-950 p-3 rounded-2xl border border-white/10">
          <div class="w-14 h-18 rounded-xl overflow-hidden shrink-0 bg-slate-900 border border-white/10">
            <img :src="selectedGamingShareProduct.image" :alt="selectedGamingShareProduct.title" class="w-full h-full object-cover">
          </div>
          <div class="min-w-0 flex-1">
            <h4 class="font-black text-white text-xs sm:text-sm truncate">{{ formatDisplayGameTitle(selectedGamingShareProduct.title) }}</h4>
            <div class="flex items-center gap-1.5 text-[10px] text-slate-400 mt-0.5">
              <span class="text-indigo-400 font-mono font-bold">{{ getGameSelectedConsole(selectedGamingShareProduct) }}</span>
              <span>•</span>
              <span class="text-sky-300 font-bold">{{ getGameSelectedLicense(selectedGamingShareProduct.id) === 'primary' ? 'Primaria' : 'Secundaria' }}</span>
            </div>
            <div class="text-emerald-400 font-mono font-black text-xs sm:text-sm mt-0.5">
              ${{ (getGameSelectedLicense(selectedGamingShareProduct.id) === 'primary' ? selectedGamingShareProduct.effectivePrimaryPrice : selectedGamingShareProduct.effectiveSecondaryPrice)?.toLocaleString() }} ARS
            </div>
          </div>
        </div>

        <!-- Previsualización del Mensaje Correspondiente -->
        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-xs">
            <span class="font-bold text-slate-300 flex items-center gap-1.5">
              <span>💬</span> Mensaje Correspondiente Formateado:
            </span>
            <span class="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
              Listo para Enviar
            </span>
          </div>
          <div class="bg-slate-950/90 p-3 rounded-xl border border-slate-800 text-[11px] text-slate-300 font-mono whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto custom-scrollbar select-all">
{{ getGamingShareText(selectedGamingShareProduct) }}
          </div>
        </div>

        <!-- Botones con Todas las Funciones de Compartir -->
        <div class="space-y-2 pt-1">
          <!-- 1. Enviar directo a WhatsApp -->
          <button 
            type="button" 
            @click="shareGamingViaWhatsApp(selectedGamingShareProduct)"
            class="w-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black py-2.5 px-3 rounded-xl shadow-md transition-all flex items-center justify-center gap-2 text-xs cursor-pointer active:scale-95"
          >
            <span>💬</span>
            <span>Compartir por WhatsApp (Mensaje Listo)</span>
          </button>

          <div class="grid grid-cols-2 gap-2">
            <!-- 2. Copiar mensaje completo -->
            <button 
              type="button" 
              @click="copyGamingShareMessage(selectedGamingShareProduct)"
              class="bg-slate-900 hover:bg-slate-800 text-sky-300 hover:text-white font-bold py-2.5 px-3 rounded-xl border border-sky-500/30 transition-all flex items-center justify-center gap-1.5 text-xs cursor-pointer active:scale-95"
            >
              <span>📋</span>
              <span>Copiar Mensaje</span>
            </button>

            <!-- 3. Copiar enlace -->
            <button 
              type="button" 
              @click="copyGamingShareUrl(selectedGamingShareProduct)"
              class="bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white font-bold py-2.5 px-3 rounded-xl border border-slate-700 transition-all flex items-center justify-center gap-1.5 text-xs cursor-pointer active:scale-95"
            >
              <span>🔗</span>
              <span>Copiar Enlace</span>
            </button>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <!-- 4. Compartir Historia 9:16 (Instagram & WhatsApp) -->
            <button 
              type="button" 
              @click="openSharePlaqueForGaming(selectedGamingShareProduct, null, 'story'); showGamingShareModal = false"
              class="bg-gradient-to-r from-pink-600/30 via-purple-600/25 to-indigo-600/30 hover:from-pink-600/50 hover:to-indigo-600/50 text-pink-300 hover:text-white font-black py-2.5 px-3 rounded-xl border border-pink-500/40 transition-all flex items-center justify-center gap-1.5 text-xs cursor-pointer active:scale-95 shadow"
              title="Compartir en Historia 9:16 de Instagram o WhatsApp"
            >
              <span class="text-sm">📱</span>
              <span>Historia 9:16</span>
            </button>

            <!-- 5. Compartir Post / Placa 1:1 (Feed & Grupos) -->
            <button 
              type="button" 
              @click="openSharePlaqueForGaming(selectedGamingShareProduct, null, 'post'); showGamingShareModal = false"
              class="bg-gradient-to-r from-cyan-600/30 via-blue-600/25 to-indigo-600/30 hover:from-cyan-600/50 hover:to-blue-600/50 text-cyan-300 hover:text-white font-black py-2.5 px-3 rounded-xl border border-cyan-500/40 transition-all flex items-center justify-center gap-1.5 text-xs cursor-pointer active:scale-95 shadow"
              title="Compartir como Post / Placa 1:1 en Facebook, Instagram y Grupos"
            >
              <span class="text-sm">🖼️</span>
              <span>Post / Placa 1:1</span>
            </button>
          </div>

          <!-- 6. Compartir nativo en otras apps del teléfono -->
          <button 
            type="button" 
            @click="shareGamingNative(selectedGamingShareProduct)"
            class="w-full bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-white font-bold py-2 px-3 rounded-xl border border-slate-700/80 transition-all flex items-center justify-center gap-1.5 text-xs cursor-pointer active:scale-95"
          >
            <span>📲</span>
            <span>Compartir en Otras Apps / Redes</span>
          </button>
        </div>
      </div>
    </div>

    <!-- MODAL PLACA DIRECTA PARA COMPARTIR (SIMPLE Y CON LOGO OFICIAL) -->
    <SharePlaqueModal 
      :show="showSharePlaqueModal" 
      :payload="sharePlaquePayload"
      :store-name="resellerStoreName"
      :reseller-ref="clientForm.selectedResellerId || 'DIRECT'"
      :contact-phone="effectiveDistributorPhone"
      :promo-code="sharePlaquePayload?.promoCode || cartStore.appliedCoupon?.code || activePromoBanner?.code || ''"
      :promo-label="sharePlaquePayload?.promoLabel || activePromoPlaqueLabel"
      :is-reseller="false"
      @close="showSharePlaqueModal = false" 
    />

    <!-- POPUP INTERACTIVO PROMOCIONAL EDITABLE STREAMEPRO -->
    <div 
      v-if="showGamingAttentionPopup && (isGamingNavVisible || isCombosNavVisible)" 
      class="fixed inset-0 z-[88] flex items-center justify-center p-3 sm:p-5 bg-black/90 backdrop-blur-md animate-in fade-in duration-300 overflow-y-auto"
    >
      <div class="relative w-full max-w-lg max-h-[92vh] overflow-y-auto custom-scrollbar bg-gradient-to-b from-[#0e0a24] via-[#150e33] to-[#0a071a] border-2 border-amber-500/40 rounded-3xl p-5 sm:p-6 shadow-[0_0_80px_rgba(245,158,11,0.3)] my-auto text-white space-y-4">
        
        <!-- Efectos de resplandor decorativo de fondo -->
        <div class="absolute -top-24 -right-24 w-60 h-60 bg-amber-500/20 rounded-full blur-3xl pointer-events-none"></div>
        <div class="absolute -bottom-24 -left-24 w-60 h-60 bg-fuchsia-600/20 rounded-full blur-3xl pointer-events-none"></div>

        <!-- Botón cerrar X -->
        <button 
          @click="showGamingAttentionPopup = false" 
          type="button" 
          class="absolute top-4 right-4 w-8 h-8 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center font-bold text-xs transition cursor-pointer z-10 border border-white/10"
          title="Cerrar cartel de ofertas"
        >
          ✕
        </button>

        <!-- Cabecera Promocional Editable desde Admin -->
        <div class="space-y-2 pr-8">
          <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[10px] font-mono font-black tracking-wider uppercase shadow animate-pulse">
            <span>🔥</span>
            <span>{{ adminStore.marketingCampaign?.heroPromoBadge || 'OFERTAS ACTIVAS · STOCK INMEDIATO EN VIVO' }}</span>
          </div>

          <h3 class="text-xl sm:text-2xl font-black text-white leading-tight tracking-tight">
            {{ adminStore.marketingCampaign?.promoPopupTitle || '¡Aprovechá las Ofertas Activas en StreamePro!' }}
          </h3>
          <p class="text-xs text-slate-300 leading-relaxed">
            {{ adminStore.marketingCampaign?.promoPopupDescription || 'Activá tus títulos favoritos de PS5 y PS4, Combos Streaming 4K y saldo digital con garantía oficial y entrega express en 60-90 minutos.' }}
          </p>
        </div>

        <!-- Card de Cupón de Descuento Exclusivo -->
        <div class="p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/15 via-orange-500/15 to-purple-500/15 border border-amber-400/40 flex items-center justify-between gap-3 shadow-inner">
          <div class="space-y-0.5">
            <span class="text-[9px] font-mono uppercase tracking-wider text-amber-300 font-bold block">
              🏷️ Cupón Exclusivo de Descuento
            </span>
            <div class="flex items-center gap-2">
              <span class="font-mono text-lg sm:text-xl font-black text-amber-200 tracking-wider bg-black/40 px-2.5 py-0.5 rounded border border-amber-400/30">
                {{ adminStore.marketingCampaign?.promoCouponCode || adminStore.marketingCampaign?.highlightedCode || 'BIENVENIDO10' }}
              </span>
              <span class="text-[10px] text-emerald-400 font-bold bg-emerald-500/20 px-1.5 py-0.5 rounded border border-emerald-400/30">
                {{ adminStore.marketingCampaign?.promoCouponBadge || '10% OFF Cupón' }}
              </span>
            </div>
          </div>
          <button
            type="button"
            @click="copyBlackFridayCoupon"
            class="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs transition active:scale-95 cursor-pointer shadow-md flex items-center gap-1.5 shrink-0"
            title="Copiar cupón de descuento"
          >
            <span>📋</span>
            <span>Copiar</span>
          </button>
        </div>

        <!-- Fila de 4 Beneficios de Confianza -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] font-mono text-center">
          <div class="p-2 rounded-xl bg-slate-900/90 border border-amber-500/25 text-amber-200">
            <span class="block text-sm mb-0.5">⚡</span>
            <span class="font-bold block">60/90 Min</span>
            <span class="text-[9px] text-slate-400">Entrega express</span>
          </div>
          <div class="p-2 rounded-xl bg-slate-900/90 border border-emerald-500/25 text-emerald-200">
            <span class="block text-sm mb-0.5">🛡️</span>
            <span class="font-bold block">Garantía</span>
            <span class="text-[9px] text-slate-400">100% Oficial</span>
          </div>
          <div class="p-2 rounded-xl bg-slate-900/90 border border-indigo-500/25 text-indigo-200">
            <span class="block text-sm mb-0.5">🎮</span>
            <span class="font-bold block">+15.400</span>
            <span class="text-[9px] text-slate-400">Juegos PS5/PS4</span>
          </div>
          <div class="p-2 rounded-xl bg-slate-900/90 border border-pink-500/25 text-pink-200">
            <span class="block text-sm mb-0.5">💬</span>
            <span class="font-bold block">Asesoría</span>
            <span class="text-[9px] text-slate-400">WhatsApp 24/7</span>
          </div>
        </div>

        <!-- Muestra interactiva de 3 juegos destacados en oferta -->
        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-[11px] font-bold text-slate-300">
            <span>🔥 Títulos Más Pedidos en Oferta:</span>
            <span class="text-amber-400 font-mono text-[10px]">Stock Inmediato</span>
          </div>
          <div class="grid grid-cols-3 gap-2">
            <div 
              v-for="(game, idx) in popupFeaturedGames" 
              :key="idx"
              @click="handleBlackFridayWhatsApp(game.title)"
              class="group relative bg-slate-950/90 border border-amber-500/20 hover:border-amber-400/70 rounded-2xl p-2 flex flex-col items-center text-center cursor-pointer transition-all hover:scale-[1.02] shadow"
              :title="`Pedir ${game.title} con cupón ${adminStore.marketingCampaign?.promoCouponCode || 'BIENVENIDO10'}`"
            >
              <div class="w-full aspect-[3/4] rounded-xl overflow-hidden bg-slate-900 mb-1.5 relative">
                <img 
                  v-if="game.image" 
                  :src="game.image" 
                  :alt="game.title"
                  class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  loading="lazy"
                >
                <div v-else class="w-full h-full flex items-center justify-center text-xl bg-indigo-950/50">🎮</div>
                <span class="absolute top-1 left-1 text-[7px] font-mono font-black px-1 rounded bg-black/80 text-amber-300 border border-amber-500/30">
                  {{ game.platform || 'PS5/PS4' }}
                </span>
                <span class="absolute bottom-1 right-1 text-[6.5px] font-mono font-black px-1 rounded bg-amber-500 text-slate-950">
                  {{ game.offerBadge || adminStore.marketingCampaign?.gamingOfferCardTag || 'OFERTA' }}
                </span>
              </div>
              <span class="text-[10px] font-black text-white line-clamp-1 group-hover:text-amber-300 transition-colors">
                {{ game.title }}
              </span>
              <span class="text-[9px] text-emerald-400 font-mono font-bold mt-0.5">
                Pedir Oferta 💬
              </span>
            </div>
          </div>
        </div>

        <!-- Combos Destacados en Oferta dentro del Popup -->
        <div v-if="isCombosNavVisible && popupFeaturedPackages.length > 0" class="space-y-1.5">
          <div class="flex items-center justify-between text-[11px] font-bold text-slate-300">
            <span>🎁 Super Combos Recomendados:</span>
            <button type="button" @click="handlePromoPopupExplorePackages" class="text-pink-300 hover:text-white font-mono text-[10px] underline cursor-pointer">
              Ver todos →
            </button>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div
              v-for="pkg in popupFeaturedPackages"
              :key="'pop-pkg-' + pkg.id"
              @click="addPackageToCart(pkg); showGamingAttentionPopup = false"
              class="bg-slate-950/90 border border-pink-500/25 hover:border-pink-400/70 rounded-2xl p-2.5 flex flex-col justify-between cursor-pointer transition hover:scale-[1.01]"
            >
              <div>
                <div class="flex items-center justify-between gap-1 mb-1">
                  <span class="text-[8px] font-mono font-black px-1.5 py-0.5 rounded bg-pink-500/20 text-pink-200 border border-pink-500/30">{{ pkg.badge || 'COMBO' }}</span>
                  <span class="text-[9px] text-slate-400 font-mono">{{ getComboDurationDisplay(pkg) }}d</span>
                </div>
                <span class="text-[11px] font-black text-white line-clamp-1 block">{{ pkg.title }}</span>
                <span class="text-[9px] text-slate-400 line-clamp-1 block">{{ (pkg.services || []).map(s => s.platform).join(' + ') }}</span>
              </div>
              <div class="flex items-center justify-between mt-1.5 pt-1 border-t border-white/10">
                <span class="text-xs font-black font-mono text-pink-300">${{ getComboPromoPrice(pkg).toLocaleString('es-AR') }}</span>
                <span class="text-[9px] font-black text-emerald-300">+ Carrito</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Botonera de Acción Principal -->
        <div class="space-y-2 pt-1">
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <!-- Botón 1: Explorar Catálogo Principal -->
            <button 
              type="button" 
              @click="handleGamingPopupExplore"
              class="w-full py-3 px-3 rounded-2xl bg-gradient-to-r from-amber-400 via-orange-500 to-pink-500 hover:from-amber-300 hover:to-pink-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-amber-500/25 transition active:scale-95 cursor-pointer"
            >
              <span>🔥</span>
              <span>{{ adminStore.marketingCampaign?.promoPopupCtaLabel || 'Ver Catálogo' }}</span>
            </button>

            <!-- Botón Combos -->
            <button
              v-if="isCombosNavVisible"
              type="button"
              @click="handlePromoPopupExplorePackages"
              class="w-full py-3 px-3 rounded-2xl bg-gradient-to-r from-purple-500 to-pink-500 hover:brightness-110 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-pink-500/25 transition active:scale-95 cursor-pointer"
            >
              <span>🎁</span>
              <span>Ver Combos</span>
            </button>

            <!-- Botón 2: Pedir por WhatsApp Directo con Cupón -->
            <button 
              type="button" 
              @click="handleBlackFridayWhatsApp('')"
              class="w-full py-3 px-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-500/30 transition active:scale-95 cursor-pointer"
            >
              <span>💬</span>
              <span>Pedir con Cupón WhatsApp</span>
            </button>
          </div>

          <!-- Enlaces para cerrar / no mostrar más hoy -->
          <div class="flex items-center justify-between pt-1 px-1 text-[11px] text-slate-400">
            <button 
              type="button" 
              @click="showGamingAttentionPopup = false" 
              class="hover:text-slate-200 transition underline cursor-pointer"
            >
              Cerrar por ahora
            </button>
            <button 
              type="button" 
              @click="dismissGamingPopupForToday" 
              class="hover:text-slate-200 transition underline cursor-pointer text-slate-400"
            >
              No mostrar más por hoy
            </button>
          </div>
        </div>

      </div>
    </div>

    <!-- MODAL: DEJAR RESEÑA DE CLIENTE -->
    <div v-if="showAddReviewModal" class="fixed inset-0 z-[90] flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
      <div class="bg-slate-900 border border-slate-700/80 w-full max-w-md rounded-3xl shadow-2xl overflow-hidden text-white my-auto">
        <div class="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div class="flex items-center gap-2">
            <span class="text-xl">⭐️</span>
            <h3 class="font-black text-white text-base">Dejar mi Opinión en StreamePro</h3>
          </div>
          <button @click="showAddReviewModal = false" type="button" class="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-bold flex items-center justify-center cursor-pointer">
            ✕
          </button>
        </div>

        <form @submit.prevent="submitNewReview" class="p-5 space-y-3.5 bg-[#020617]">
          <!-- Calificación por Estrellas -->
          <div>
            <label class="block text-[11px] font-black uppercase text-amber-300 mb-1">Calificación General</label>
            <div class="flex items-center gap-2">
              <button
                v-for="star in 5"
                :key="star"
                type="button"
                @click="newReviewForm.rating = star"
                class="text-2xl transition hover:scale-125 cursor-pointer"
                :class="star <= newReviewForm.rating ? 'text-amber-400' : 'text-slate-600'"
              >
                ★
              </button>
              <span class="text-xs font-mono font-bold text-slate-300 ml-2">{{ newReviewForm.rating }} de 5 estrellas</span>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-[11px] font-black uppercase text-slate-400 mb-1">Tu Nombre *</label>
              <input
                v-model="newReviewForm.name"
                type="text"
                required
                placeholder="Ej: Lucas M."
                class="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-amber-400"
              />
            </div>
            <div>
              <label class="block text-[11px] font-black uppercase text-slate-400 mb-1">Tu Ciudad / Provincia</label>
              <input
                v-model="newReviewForm.location"
                type="text"
                placeholder="Ej: Córdoba Capital"
                class="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-amber-400"
              />
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-[11px] font-black uppercase text-slate-400 mb-1">Categoría</label>
              <select
                v-model="newReviewForm.category"
                class="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400"
              >
                <option value="streaming">🎬 Streaming 4K</option>
                <option value="gaming">🎮 Videojuegos PS5/PS4</option>
                <option value="combos">🎁 Combos &amp; Packs</option>
                <option value="internet">🌐 Internet Ilimitado</option>
              </select>
            </div>
            <div>
              <label class="block text-[11px] font-black uppercase text-slate-400 mb-1">Servicio / Juego</label>
              <input
                v-model="newReviewForm.product"
                type="text"
                placeholder="Ej: Max Platino 4K / EA FC 25"
                class="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-amber-400"
              />
            </div>
          </div>

          <div>
            <label class="block text-[11px] font-black uppercase text-slate-400 mb-1">Título de tu Opinión</label>
            <input
              v-model="newReviewForm.title"
              type="text"
              placeholder="Ej: Excelente servicio y entrega inmediata"
              class="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-amber-400"
            />
          </div>

          <div>
            <label class="block text-[11px] font-black uppercase text-slate-400 mb-1">Tu Comentario *</label>
            <textarea
              v-model="newReviewForm.comment"
              required
              rows="3"
              placeholder="Contanos tu experiencia con el servicio, la velocidad de entrega y la atención..."
              class="w-full bg-slate-900 border border-slate-800 rounded-xl p-3 text-xs text-white outline-none focus:border-amber-400 resize-none"
            ></textarea>
          </div>

          <div class="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              @click="showAddReviewModal = false"
              class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              class="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black text-xs shadow-lg transition active:scale-95 cursor-pointer"
            >
              Publicar Opinión
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- Modal Tarjeta de Regalo / Billetera StreamePro -->
    <GiftCardModal
      v-model="showGiftCardModal"
      :initial-tab="giftCardModalTab"
      :prefilled-code="route.query.redeem ? String(route.query.redeem) : ''"
      @openCheckout="showGiftCardModal = false; showCheckoutModal = true"
    />

    <!-- Modal Opciones de Cuenta & Perfil de Cliente -->
    <UserProfileModal
      v-model="showUserProfileModal"
      @openGiftCards="giftCardModalTab = (typeof $event === 'string' ? $event : $event?.tab) || 'create'; showGiftCardModal = true"
    />

    <!-- Modal Centro de Herramientas & Calculadora StreamePro -->
    <CustomerToolsHubModal
      v-model="showCustomerToolsModal"
      :initial-tab="customerToolsModalTab"
      @openCheckout="showCustomerToolsModal = false; showCheckoutModal = true"
    />

    <!-- Modal Suite de Herramientas Gaming & Calculadora vs PS Store -->
    <GamerToolsModal
      v-model="showGamerToolsModal"
      :initial-tab="gamerToolsModalTab"
    />
  </div>
</template>

<style scoped>
.custom-scrollbar::-webkit-scrollbar {
  width: 4px;
}
.custom-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}
.custom-scrollbar::-webkit-scrollbar-thumb {
  background: #334155;
  border-radius: 4px;
}
</style>
