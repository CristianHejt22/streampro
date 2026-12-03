<script setup>
import { ref, computed, watch, defineAsyncComponent } from 'vue'
import { useAdminStore } from '../store/admin'
import { useToastStore } from '../store/toast'
import { smartSearchGamingMatch } from '../services/gamingListParser'
import {
  buildDefaultGiveawayFormalities,
  buildDiscountProgramFormalities,
  generateMarketingCopy,
  maskPhonePublic
} from '../utils/marketing'

const props = defineProps({
  initialSubTab: {
    type: String,
    default: ''
  }
})
const emit = defineEmits(['openPlaque', 'openFlyer', 'openBotImport'])
const adminStore = useAdminStore()
const toast = useToastStore()

const subTab = ref(props.initialSubTab || 'discount_users') // 'campaign' | 'discount_users' | 'giveaways' | 'coupons' | 'analytics' | 'reels_studio' | 'seo_tools' | 'partners'
const hubCategory = ref('all') // 'all' | 'discounts' | 'giveaways' | 'content' | 'growth'
watch(
  () => props.initialSubTab,
  (val) => {
    if (val) {
      hubCategory.value = 'all'
      subTab.value = val
    }
  }
)
const ReelsStoryStudioModal = defineAsyncComponent(() => import('./ReelsStoryStudioModal.vue'))
const LiveGiveawayDrawModal = defineAsyncComponent(() => import('./LiveGiveawayDrawModal.vue'))

const showAdminReelsModal = ref(false)
const adminReelsPayload = ref(null)

const showLiveDrawModal = ref(false)
const liveDrawGiveawayId = ref('')

const openLiveDrawer = (gId = '') => {
  liveDrawGiveawayId.value = gId || (adminStore.giveaways && adminStore.giveaways[0]?.id) || ''
  showLiveDrawModal.value = true
}

const openAdminReelsStudio = (payload = null) => {
  adminReelsPayload.value = payload
  showAdminReelsModal.value = true
}

// ==========================================
// 1. CAMPAÑA GLOBAL & REDES SOCIALES
// ==========================================
const getDefaultRollingOfferDate = (daysAhead = 7) => {
  const dt = new Date(Date.now() + daysAhead * 86400000)
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}T23:59`
}

const buildCampaignFormState = (c = {}) => ({
  bannerEnabled: c?.bannerEnabled !== false,
  bannerBadge: c?.bannerBadge || 'PROMOS & SORTEOS',
  bannerText: c?.bannerText || 'Participa en sorteos oficiales o comparte códigos con porcentajes ajustados',
  bannerCtaLabel: c?.bannerCtaLabel || 'Ver Sorteos',
  bannerCtaTarget: c?.bannerCtaTarget || 'giveaways',
  highlightedCode: c?.highlightedCode || 'BIENVENIDO10',
  maxCombinedDiscountPct: Number(c?.maxCombinedDiscountPct ?? 35),
  // Cinta Superior Animada (px-bf-cinta)
  tickerEnabled: c?.tickerEnabled !== false,
  tickerText: c?.tickerText || '🔥 OFERTAS ACTIVAS HASTA 50% OFF | CUPÓN BIENVENIDO10 | JUEGOS PS5/PS4 | STREAMING 4K | ENTREGA 60-90 MIN | GARANTÍA TOTAL | STREAMEPRO OFICIAL',
  tickerSpeed: Number(c?.tickerSpeed ?? 26),
  tickerTooltip: c?.tickerTooltip || '🔥 ¡Hacé clic para ver las ofertas activas, combos y cupón BIENVENIDO10!',
  tickerTarget: c?.tickerTarget || 'popup',
  tickerCustomUrl: c?.tickerCustomUrl || '',
  // Hero Banner & Popup Promocional
  heroPromoEnabled: c?.heroPromoEnabled !== false,
  heroPromoBadge: c?.heroPromoBadge || 'OFERTAS ACTIVAS · STOCK INMEDIATO EN VIVO',
  heroPromoTitle: c?.heroPromoTitle || 'Ahorro Real en Juegos PS5/PS4 y Streaming 4K',
  heroPromoSubtitle: c?.heroPromoSubtitle || 'Disfrutá de promociones exclusivas con licencias 100% oficiales, entrega express 60-90 min y garantía total de reposición.',
  promoCouponCode: c?.promoCouponCode || 'BIENVENIDO10',
  promoCouponBadge: c?.promoCouponBadge || '10% OFF Cupón',
  promoPopupTitle: c?.promoPopupTitle || '¡Aprovechá las Ofertas Activas en StreamePro!',
  promoPopupDescription: c?.promoPopupDescription || 'Activá tus títulos favoritos de PS5 y PS4, Combos Streaming 4K y saldo digital con garantía oficial y entrega express en 60-90 minutos.',
  promoPopupCtaLabel: c?.promoPopupCtaLabel || 'Ver Catálogo en Oferta',
  // Sección Juegos Ofertas Editable desde Panel
  gamingBfBannerEnabled: c?.gamingBfBannerEnabled !== false,
  gamingBfTitle: c?.gamingBfTitle || 'OFERTAS TERMINAN EN:',
  gamingBfEndDate: c?.gamingBfEndDate || getDefaultRollingOfferDate(7),
  gamingBfCountdownText: c?.gamingBfCountdownText || '',
  gamingBfSubtitle: c?.gamingBfSubtitle || 'Aprovechá precios promocionales en licencias 100% originales para PS5, PS4 y PS3 con entrega garantizada en 60-90 min.',
  gamingBfButtonLabel: c?.gamingBfButtonLabel || 'Ver Solo En Oferta',
  gamingOfferCardTag: c?.gamingOfferCardTag || 'OFERTA',
  gamingOfferPillLabel: c?.gamingOfferPillLabel || 'EN OFERTA',
  gamingFeaturedSectionTitle: c?.gamingFeaturedSectionTitle || '⭐ Ofertas Destacadas',
  blackFridayFeaturedGameIds: Array.isArray(c?.blackFridayFeaturedGameIds) ? [...c.blackFridayFeaturedGameIds] : [],
  blackFridayFeaturedComboIds: Array.isArray(c?.blackFridayFeaturedComboIds) ? [...c.blackFridayFeaturedComboIds] : []
})

const offerDraftPct = ref(35)
const offerDraftPrice = ref('')
const offerDraftBadge = ref('OFERTA')

const campaignForm = ref(buildCampaignFormState(adminStore.marketingCampaign || {}))
const campaignFormDirty = ref(false)
const newTickerPhrase = ref('')
const bfGameSearchQuery = ref('')

const ensureGamesReadyForBfPanel = () => {
  if (!adminStore.isGamingCatalogLoaded && typeof adminStore.loadFullGamingCatalog === 'function') {
    adminStore.loadFullGamingCatalog().catch(() => {})
  }
}

watch(
  () => subTab.value,
  (val) => {
    if (val === 'campaign') ensureGamesReadyForBfPanel()
  },
  { immediate: true }
)

const bfMatchingGames = computed(() => {
  const list = adminStore.processedGamingProducts || []
  const q = bfGameSearchQuery.value.trim()
  if (!q) {
    return list.filter(g => g.isBlackFriday || /oferta|black/i.test(String(g.badge || '')) || Number(g.offerPct || 0) > 0).slice(0, 12)
  }
  return list.filter(g => smartSearchGamingMatch(g, q)).slice(0, 12)
})

const bfSelectedFeaturedGames = computed(() => {
  const ids = Array.isArray(campaignForm.value.blackFridayFeaturedGameIds) ? campaignForm.value.blackFridayFeaturedGameIds : []
  const list = adminStore.processedGamingProducts || []
  return ids.map(id => list.find(g => g.id === id)).filter(Boolean)
})

const toggleBfFeaturedGame = (gameId) => {
  campaignFormDirty.value = true
  if (!Array.isArray(campaignForm.value.blackFridayFeaturedGameIds)) {
    campaignForm.value.blackFridayFeaturedGameIds = []
  }
  const idx = campaignForm.value.blackFridayFeaturedGameIds.indexOf(gameId)
  if (idx !== -1) {
    campaignForm.value.blackFridayFeaturedGameIds.splice(idx, 1)
  } else {
    campaignForm.value.blackFridayFeaturedGameIds.push(gameId)
  }
}

const moveBfFeaturedGame = (idx, dir) => {
  const arr = campaignForm.value.blackFridayFeaturedGameIds || []
  const nextIdx = idx + dir
  if (nextIdx < 0 || nextIdx >= arr.length) return
  campaignFormDirty.value = true
  const copy = [...arr]
  ;[copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]]
  campaignForm.value.blackFridayFeaturedGameIds = copy
}

const toggleGameBlackFridayFlagFromPanel = (game, pctVal = null, customPriceVal = null, customTag = '') => {
  const nextState = pctVal !== null ? true : !game.isBlackFriday
  const pct = Number(pctVal ?? (nextState ? offerDraftPct.value || game.offerPct || 35 : game.offerPct || 35))
  const parsedPrice = customPriceVal !== null
    ? customPriceVal
    : (nextState && offerDraftPrice.value !== '' ? Number(offerDraftPrice.value) : null)
  const tagToUse = customTag || (nextState ? (offerDraftBadge.value || campaignForm.value.gamingOfferCardTag || 'OFERTA') : '')
  if (typeof adminStore.setGamingOfferConfig === 'function') {
    adminStore.setGamingOfferConfig(game.id, nextState, pct, parsedPrice, tagToUse)
  } else {
    adminStore.setGamingBlackFridayConfig(game.id, nextState, pct)
  }
  toast.add(
    nextState
      ? `🔥 "${game.title}" activado en Ofertas (-${pct}%${parsedPrice > 0 ? ` · $${Number(parsedPrice).toLocaleString('es-AR')}` : ''})`
      : `"${game.title}" quitado de Ofertas`,
    'info'
  )
}

const toggleBfFeaturedCombo = (comboId) => {
  campaignFormDirty.value = true
  if (!Array.isArray(campaignForm.value.blackFridayFeaturedComboIds)) {
    campaignForm.value.blackFridayFeaturedComboIds = []
  }
  const idx = campaignForm.value.blackFridayFeaturedComboIds.indexOf(comboId)
  if (idx !== -1) {
    campaignForm.value.blackFridayFeaturedComboIds.splice(idx, 1)
  } else {
    campaignForm.value.blackFridayFeaturedComboIds.push(comboId)
  }
}

const createComboFromSelectedBfGames = () => {
  const games = bfSelectedFeaturedGames.value
  if (!games || games.length === 0) {
    toast.add('Destacá al menos 1 o 2 títulos de juegos arriba primero', 'warning')
    return
  }
  const services = games.map(g => {
    const reg = Number(g.effectivePrimaryPrice || g.baseCostPrimary || 15000)
    const cost = Number(g.actualPurchaseCostPrimary || g.minCostPrimary || g.baseCostPrimary || Math.round(reg * 0.7))
    return {
      itemKind: 'gaming',
      gameId: g.id,
      licenseType: 'primary',
      platform: g.title,
      planKey: 'gaming_primary',
      planLabel: `${g.platform || 'PS5/PS4'} · Primaria`,
      units: 1,
      regularPrice: reg,
      cost,
      image: g.image || ''
    }
  })
  const orig = services.reduce((a, s) => a + s.regularPrice, 0)
  const cost = services.reduce((a, s) => a + s.cost, 0)
  const promo = Math.max(cost + 1500, Math.round((orig * 0.80) / 50) * 50)
  const res = adminStore.createPackage({
    title: `Combo Oferta: ${games.map(g => g.title).slice(0, 3).join(' + ')}`,
    category: 'gaming',
    description: `Pack por títulos en oferta (${games.map(g => g.title).join(' + ')}) con entrega express 60-90 min.`,
    badge: '🔥 COMBO OFERTA',
    durationDays: 'Ilimitado',
    devices: '1',
    image: games[0]?.image || '/flyers/combos/combo-default.jpg',
    services,
    originalPrice: orig,
    promoPrice: promo,
    providerCost: cost
  })
  if (res?.success) {
    if (!Array.isArray(campaignForm.value.blackFridayFeaturedComboIds)) {
      campaignForm.value.blackFridayFeaturedComboIds = []
    }
    campaignForm.value.blackFridayFeaturedComboIds.unshift(res.package.id)
    campaignFormDirty.value = true
    toast.add(`🎁 Combo "${res.package.title}" creado y vinculado a Ofertas Destacadas`, 'success')
  }
}

watch(
  () => adminStore.marketingCampaign,
  (val) => {
    if (val && !campaignFormDirty.value) {
      campaignForm.value = buildCampaignFormState(val)
    }
  },
  { deep: true }
)

const previewTickerPhrases = computed(() => {
  const raw = String(campaignForm.value.tickerText || '')
  const list = raw
    .split(/\s*(?:\||•|\n)\s*/g)
    .map(s => s.trim())
    .filter(Boolean)
  return list.length > 0 ? list : ['🔥 STREAMEPRO OFICIAL']
})

const addTickerPhraseItem = () => {
  const txt = newTickerPhrase.value.trim()
  if (!txt) return
  campaignFormDirty.value = true
  const current = previewTickerPhrases.value.slice()
  current.push(txt)
  campaignForm.value.tickerText = current.join(' | ')
  newTickerPhrase.value = ''
}

const removeTickerPhraseAt = (idx) => {
  campaignFormDirty.value = true
  const current = previewTickerPhrases.value.slice()
  if (current.length <= 1) {
    toast.add('Dejá al menos 1 frase en la cinta', 'warning')
    return
  }
  current.splice(idx, 1)
  campaignForm.value.tickerText = current.join(' | ')
}

const applyPromoPreset = (preset) => {
  campaignFormDirty.value = true
  if (preset === 'blackfriday') {
    campaignForm.value.tickerEnabled = true
    campaignForm.value.tickerText = '🔥 OFERTAS ACTIVAS HASTA 50% OFF | CUPÓN BIENVENIDO10 | JUEGOS PS5/PS4 | STREAMING 4K | ENTREGA 60-90 MIN | GARANTÍA TOTAL | STREAMEPRO OFICIAL'
    campaignForm.value.tickerTooltip = '🔥 ¡Hacé clic para ver las ofertas activas, combos y cupón BIENVENIDO10!'
    campaignForm.value.tickerTarget = 'popup'
    campaignForm.value.heroPromoBadge = 'OFERTAS ACTIVAS · STOCK INMEDIATO EN VIVO'
    campaignForm.value.heroPromoTitle = 'Ahorro Real en Juegos PS5/PS4 y Streaming 4K'
    campaignForm.value.promoCouponCode = 'BIENVENIDO10'
    campaignForm.value.promoCouponBadge = '10% OFF Cupón'
    campaignForm.value.promoPopupTitle = '¡Aprovechá las Ofertas Activas en StreamePro!'
    campaignForm.value.promoPopupCtaLabel = 'Ver Catálogo en Oferta'
    campaignForm.value.gamingBfTitle = 'OFERTAS TERMINAN EN:'
    campaignForm.value.gamingBfEndDate = getDefaultRollingOfferDate(7)
    campaignForm.value.gamingBfButtonLabel = 'Ver Solo En Oferta'
    campaignForm.value.gamingOfferCardTag = 'OFERTA'
    campaignForm.value.gamingOfferPillLabel = 'EN OFERTA'
  } else if (preset === 'combos') {
    campaignForm.value.tickerEnabled = true
    campaignForm.value.tickerText = '🎁 SUPER COMBOS 2026 HASTA 45% OFF | ARMÁ TU COMBO A MEDIDA | NETFLIX + DISNEY+ + MAX | ENTREGA INMEDIATA | GARANTÍA OFICIAL'
    campaignForm.value.tickerTooltip = '🎁 ¡Hacé clic para ver todos los Combos y armar tu paquete a medida!'
    campaignForm.value.tickerTarget = 'combos'
    campaignForm.value.heroPromoBadge = '🎁 ESPECIAL COMBOS & PACKS 4K · HASTA 45% OFF'
    campaignForm.value.heroPromoTitle = 'Combiná Plataformas 4K con Ahorro Automático'
    campaignForm.value.promoCouponCode = 'BIENVENIDO10'
    campaignForm.value.promoCouponBadge = '10% OFF Cupón'
    campaignForm.value.promoPopupTitle = '¡Super Combos 4K & Gaming en StreamePro!'
    campaignForm.value.promoPopupCtaLabel = 'Ver Combos en Oferta'
  } else if (preset === 'flash') {
    campaignForm.value.tickerEnabled = true
    campaignForm.value.tickerText = '⚡ OFERTA RELÁMPAGO 48HS | CUPÓN BIENVENIDO10 EN TIENDA | JUEGOS PS5 DESDE HOY | STREAMING 10-15 MIN | STREAMEPRO'
    campaignForm.value.tickerTooltip = '⚡ ¡Aprovechá la Promo Flash antes de que termine!'
    campaignForm.value.tickerTarget = 'popup'
    campaignForm.value.heroPromoBadge = '⚡ PROMO FLASH 48 HORAS · STOCK LIMITADO'
    campaignForm.value.heroPromoTitle = 'Descuentos Flash en Juegos, Streaming y Combos'
    campaignForm.value.promoCouponCode = 'BIENVENIDO10'
    campaignForm.value.promoCouponBadge = '10% OFF Extra'
    campaignForm.value.promoPopupTitle = '⚡ ¡Oferta Relámpago Activa en StreamePro!'
    campaignForm.value.promoPopupCtaLabel = 'Explorar Ofertas Flash'
  }
  toast.add('Plantilla aplicada. Guardá para publicar en la tienda.', 'info')
}

const saveCampaignBanner = () => {
  campaignFormDirty.value = false
  adminStore.saveMarketingCampaign({
    ...campaignForm.value,
    tickerSpeed: Math.min(60, Math.max(8, Number(campaignForm.value.tickerSpeed) || 26))
  })
  toast.add('📣 Texto de promoción, cinta superior y campaña guardados y sincronizados', 'success')
}

const socialBuilder = ref({
  channel: 'whatsapp', // 'whatsapp' | 'instagram' | 'tiktok' | 'telegram'
  targetType: 'games', // 'games' | 'combos' | 'giveaway' | 'store'
  promoSource: 'NONE', // 'NONE' | 'DUSER:ID' | 'COUPON:CODE'
  resellerId: 'DIRECT',
  headline: 'Ofertas Oficiales StreamePro PS5 / PS4 & Streaming',
  subline: 'Entrega garantizada 60/90 min con garantía oficial en tu consola y TV.'
})

const socialGeneratedText = computed(() => {
  const b = socialBuilder.value
  const origin = 'https://streamepro.me'
  let baseUrl = origin
  let giveawayTitle = ''
  if (b.targetType === 'games') baseUrl = `${origin}/juegos`
  else if (b.targetType === 'combos') baseUrl = `${origin}/combos`
  else if (b.targetType === 'giveaway') {
    const g = (adminStore.activeGiveaways || [])[0] || (adminStore.giveaways || [])[0]
    if (g) {
      baseUrl = `${origin}/sorteos?sorteo=${encodeURIComponent(g.id)}`
      giveawayTitle = `${g.title} — Premio: ${g.prizeTitle}`
    } else {
      baseUrl = `${origin}/sorteos`
    }
  }

  const qs = new URLSearchParams()
  if (b.resellerId && b.resellerId !== 'DIRECT') qs.set('ref', b.resellerId)

  let promoCode = ''
  let promoSummary = ''
  if (b.promoSource.startsWith('DUSER:')) {
    const id = b.promoSource.slice(6)
    const du = (adminStore.discountUsers || []).find(u => u.id === id)
    if (du) {
      promoCode = du.code
      promoSummary = `Streaming ${du.discountByCategory?.streaming ?? 0}% · Juegos ${du.discountByCategory?.gaming ?? 0}% · Combos ${du.discountByCategory?.packages ?? 0}% OFF`
      qs.set('promo', du.code)
    }
  } else if (b.promoSource.startsWith('COUPON:')) {
    const code = b.promoSource.slice(7)
    const c = (adminStore.promoCodes || []).find(x => x.code === code)
    if (c) {
      promoCode = c.code
      promoSummary = c.type === 'fixed' ? `$${Number(c.value).toLocaleString()} OFF` : `${c.value}% OFF`
      qs.set('promo', c.code)
    }
  }

  const finalUrl = qs.toString() ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}${qs.toString()}` : baseUrl
  return generateMarketingCopy({
    channel: b.channel,
    headline: b.headline,
    subline: b.subline,
    promoCode,
    promoSummary,
    giveawayTitle,
    url: finalUrl
  })
})

const copySocialCopy = async () => {
  try {
    await navigator.clipboard.writeText(socialGeneratedText.value)
    toast.add('📋 Texto optimizado copiado al portapapeles', 'success')
  } catch {
    toast.add('No se pudo copiar al portapapeles', 'error')
  }
}

const triggerCampaignPlaque = () => {
  const games = (adminStore.processedGamingProducts || []).slice(0, 4)
  let promoCode = ''
  let promoLabel = ''
  if (socialBuilder.value.promoSource.startsWith('DUSER:')) {
    const du = (adminStore.discountUsers || []).find(u => u.id === socialBuilder.value.promoSource.slice(6))
    if (du) {
      promoCode = du.code
      promoLabel = `Hasta ${Math.max(du.discountByCategory?.streaming || 0, du.discountByCategory?.gaming || 0)}% OFF`
    }
  } else if (socialBuilder.value.promoSource.startsWith('COUPON:')) {
    const c = (adminStore.promoCodes || []).find(x => x.code === socialBuilder.value.promoSource.slice(7))
    if (c) {
      promoCode = c.code
      promoLabel = c.type === 'fixed' ? `$${Number(c.value).toLocaleString()} OFF` : `${c.value}% OFF`
    }
  }
  emit('openPlaque', {
    mode: games.length > 1 ? 'multi' : 'single',
    productType: 'gaming',
    title: socialBuilder.value.headline.slice(0, 44) || 'Top Ofertas StreamePro',
    subtitle: socialBuilder.value.subline.slice(0, 64),
    promoCode,
    promoLabel,
    items: games.map(g => ({
      id: g.id,
      itemType: 'gaming',
      title: g.title,
      platform: g.platform,
      tag: g.platform || 'PS5',
      priceNumeric: Number(g.effectivePrimaryPrice || 0),
      image: g.image || ''
    }))
  })
}

// ==========================================
// 2. USUARIOS DESCUENTO (PORCENTAJES AJUSTADOS)
// ==========================================
const defaultDiscountForm = () => ({
  id: null,
  code: '',
  name: '',
  phone: '',
  email: '',
  pin: String(Math.floor(1000 + Math.random() * 9000)),
  tierLabel: 'Embajador Bronce',
  status: 'active',
  discountByCategory: { all: 8, streaming: 12, gaming: 5, packages: 10, physical: 8 },
  rewardMode: 'credit',
  rewardByCategory: { all: 5, streaming: 7, gaming: 3, packages: 5, physical: 4 },
  minOrderAmount: 0,
  maxDiscountAmount: 15000,
  maxTotalUses: 100,
  maxUsesPerClient: 3,
  allowSelfUse: false,
  expiresAt: '',
  notes: ''
})

const discountForm = ref(defaultDiscountForm())
const selectedDirectoryUserId = ref('')
const redeemModalUser = ref(null)
const redeemForm = ref({ amount: 0, mode: 'voucher', note: '' })

const applyPresetToForm = (preset) => {
  if (preset === 'gamer') {
    discountForm.value.tierLabel = 'Club Gamer'
    discountForm.value.discountByCategory = { all: 6, streaming: 10, gaming: 6, packages: 8, physical: 5 }
    discountForm.value.rewardByCategory = { all: 4, streaming: 6, gaming: 4, packages: 5, physical: 3 }
  } else if (preset === 'streamer') {
    discountForm.value.tierLabel = 'Streamer / Influencer'
    discountForm.value.discountByCategory = { all: 10, streaming: 15, gaming: 7, packages: 12, physical: 8 }
    discountForm.value.rewardByCategory = { all: 6, streaming: 9, gaming: 4, packages: 7, physical: 5 }
  } else if (preset === 'vip') {
    discountForm.value.tierLabel = 'Cliente VIP'
    discountForm.value.discountByCategory = { all: 8, streaming: 12, gaming: 5, packages: 10, physical: 8 }
    discountForm.value.rewardByCategory = { all: 3, streaming: 5, gaming: 2, packages: 4, physical: 3 }
  }
}

const fillFromRegisteredUser = () => {
  const u = (adminStore.registeredUsers || []).find(x => (x.id || x.clientNumber) === selectedDirectoryUserId.value)
  if (!u) return
  discountForm.value.name = u.name || ''
  discountForm.value.phone = u.phone || ''
  discountForm.value.email = u.email || ''
  discountForm.value.pin = u.pin || discountForm.value.pin
  if (!discountForm.value.code && u.name) {
    const prefix = u.name.split(' ')[0].replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 7)
    discountForm.value.code = `${prefix || 'VIP'}10`
  }
}

const editDiscountUser = (du) => {
  discountForm.value = JSON.parse(JSON.stringify({ ...defaultDiscountForm(), ...du }))
}

const resetDiscountForm = () => {
  selectedDirectoryUserId.value = ''
  discountForm.value = defaultDiscountForm()
}

const saveDiscountUser = () => {
  discountForm.value.code = (discountForm.value.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')
  if (!discountForm.value.code) {
    toast.add('Ingresa un código válido para el usuario descuento', 'error')
    return
  }
  const res = adminStore.upsertDiscountUser(discountForm.value)
  if (res.error) {
    toast.add(res.error, 'error')
    return
  }
  toast.add(`🏷️ Usuario Descuento ${res.discountUser.code} guardado y sincronizado`, 'success')
  resetDiscountForm()
}

const sendDiscountUserWhatsApp = (du) => {
  const d = du.discountByCategory || {}
  const r = du.rewardByCategory || {}
  const link = `https://streamepro.me/?promo=${encodeURIComponent(du.code)}`
  const msg = `🎉 *¡YA ERES USUARIO DESCUENTO STREAMEPRO!* 🏷️\n\n` +
    `👤 *Titular:* ${du.name} (${du.tierLabel})\n` +
    `🎟️ *Tu Código Exclusivo:* *${du.code}*\n` +
    `🔐 *PIN Bóveda:* ${du.pin}\n\n` +
    `📉 *Tus Porcentajes Ajustados para Clientes:*\n` +
    `• Streaming 4K: *${d.streaming ?? d.all}% OFF*\n` +
    `• Juegos PS4/PS5: *${d.gaming ?? d.all}% OFF*\n` +
    `• Combos Oficiales: *${d.packages ?? d.all}% OFF*\n` +
    `• Tienda Física: *${d.physical ?? d.all}% OFF*\n` +
    (du.rewardMode !== 'none' ? `\n💰 *Tu Beneficio/Crédito por Venta Confirmada:* Hasta *${Math.max(r.streaming || 0, r.gaming || 0, r.all || 0)}%*\n` : '') +
    `\n🔗 *Link directo para compartir (aplica el cupón solo):*\n${link}\n\n` +
    `📊 Revisa tus ventas y créditos en: https://streamepro.me/portal`
  const digits = String(du.phone || '').replace(/[^0-9]/g, '')
  const url = digits ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`
  window.open(url, '_blank')
}

const approveDiscountApp = (app) => {
  const res = adminStore.reviewDiscountUserApplication(app.id, 'approved', {
    discountByCategory: discountForm.value.discountByCategory,
    rewardByCategory: discountForm.value.rewardByCategory,
    maxDiscountAmount: discountForm.value.maxDiscountAmount,
    maxUsesPerClient: discountForm.value.maxUsesPerClient
  })
  if (res.error) {
    toast.add(res.error, 'error')
    return
  }
  toast.add(`✅ Postulación aprobada. Código asignado: ${res.discountUser.code}`, 'success')
}

const openRedeemModal = (du) => {
  redeemModalUser.value = du
  redeemForm.value = { amount: Number(du.creditBalance || 0), mode: 'voucher', note: '' }
}

const confirmRedeemCredit = () => {
  if (!redeemModalUser.value) return
  const res = adminStore.redeemDiscountUserCredit(redeemModalUser.value.id, redeemForm.value.amount, redeemForm.value.mode, redeemForm.value.note)
  if (res.error) {
    toast.add(res.error, 'error')
    return
  }
  toast.add(
    res.voucherCode
      ? `✅ Crédito canjeado. Vale personal creado: ${res.voucherCode}`
      : '✅ Crédito liquidado correctamente',
    'success'
  )
  redeemModalUser.value = null
}

// ==========================================
// 3. GESTOR DE SORTEOS OFICIALES
// ==========================================
const defaultGiveawayForm = () => ({
  id: null,
  title: '',
  subtitle: 'Participá gratis y sumá chances extra por compras o invitando amigos.',
  prizeTitle: '',
  prizeValue: 50000,
  prizeCategory: 'gaming',
  prizeImage: '',
  status: 'active',
  startDate: new Date().toISOString().slice(0, 10),
  endDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
  drawDateLabel: 'Al cierre (21:00 hs ARG)',
  winnersCount: 1,
  alternatesCount: 1,
  rules: {
    freeEntryEnabled: true,
    freeEntryTickets: 1,
    ticketsPerPurchase: 3,
    bonusThresholdAmount: 25000,
    bonusThresholdTickets: 2,
    ticketsPerReferral: 2,
    maxTicketsPerUser: 25,
    requireInstagram: false
  },
  formalitiesText: ''
})

const giveawayForm = ref(defaultGiveawayForm())
const inspectingGiveawayId = ref(null)

const regenerateFormalities = () => {
  giveawayForm.value.formalitiesText = buildDefaultGiveawayFormalities(giveawayForm.value)
  toast.add('📜 Formalidades y Bases actualizadas según tus reglas', 'info')
}

const pickGameAsPrize = (gameId) => {
  const g = (adminStore.processedGamingProducts || []).find(x => x.id === gameId)
  if (!g) return
  giveawayForm.value.prizeTitle = `Juego Digital ${g.title} (${g.platform || 'PS4 / PS5'} Cuenta Primaria)`
  giveawayForm.value.prizeValue = Number(g.effectivePrimaryPrice || 45000)
  giveawayForm.value.prizeImage = g.image || ''
}

const restoreProductionGiveaways = () => {
  if (!confirm('¿Restablecer a los Sorteos Oficiales de Producción de StreamePro?\nEsta acción purga sorteos de prueba y deja exclusivamente los 3 sorteos oficiales (Trío VIP Anual, Juego PS5 y Saldo $50.000).')) return
  const res = adminStore.resetToProductionGiveaways()
  if (res.success) {
    giveawayForm.value = defaultGiveawayForm()
    toast.add(`✅ Se restablecieron ${res.count} sorteos oficiales de producción`, 'success')
  }
}

const saveGiveaway = () => {
  const res = adminStore.upsertGiveaway(giveawayForm.value)
  if (res.error) {
    toast.add(res.error, 'error')
    return
  }
  toast.add(`🎉 Sorteo "${res.giveaway.title}" guardado y publicado`, 'success')
  giveawayForm.value = defaultGiveawayForm()
}

const editGiveaway = (g) => {
  giveawayForm.value = JSON.parse(JSON.stringify({ ...defaultGiveawayForm(), ...g }))
}

const executeDraw = (g) => {
  const sum = adminStore.getGiveawayTicketSummary(g.id)
  if (!confirm(`¿Ejecutar el sorteo transparente de "${g.title}"?\nParticipantes: ${sum.uniqueParticipants} | Tickets válidos: ${sum.totalTickets}`)) return
  const res = adminStore.runGiveawayDraw(g.id)
  if (res.error) {
    toast.add(res.error, 'error')
    return
  }
  toast.add(`🏆 ¡Sorteo realizado! Acta ${res.giveaway.drawProof?.verificationCode}`, 'success')
}

const notifyWinnerWhatsApp = (g, w) => {
  const msg = `🏆 *¡FELICITACIONES ${w.participantName.toUpperCase()}!* 🎉\n\n` +
    `Resultaste *${w.roleLabel}* en el sorteo oficial *${g.title}* de *StreamePro Oficial*.\n` +
    `🎫 *Ticket Ganador:* #${String(w.ticketNumber).padStart(4, '0')}\n` +
    `📜 *Acta Verificada:* ${g.drawProof?.verificationCode}\n` +
    `🎁 *Premio:* ${g.prizeTitle}\n\n` +
    `Respondé este mensaje dentro de las próximas 72 hs hábiles para coordinar la entrega oficial.`
  const digits = String(w.phone || '').replace(/[^0-9]/g, '')
  window.open(`https://wa.me/${digits}?text=${encodeURIComponent(msg)}`, '_blank')
}

const inspectedSummary = computed(() => {
  if (!inspectingGiveawayId.value) return null
  return adminStore.getGiveawayTicketSummary(inspectingGiveawayId.value)
})

// ==========================================
// 4. CUPONES GLOBALES MEJORADOS
// ==========================================
const globalCouponForm = ref({
  code: '',
  type: 'percent',
  value: 10,
  scope: 'all',
  minAmount: 0,
  maxDiscountAmount: 0,
  maxUses: 100,
  expiresAt: '',
  description: ''
})

const createGlobalCoupon = () => {
  const res = adminStore.addPromoCode({ ...globalCouponForm.value })
  if (res.error) {
    toast.add(res.error, 'error')
    return
  }
  toast.add(`🎟️ Cupón ${res.coupon.code} creado`, 'success')
  globalCouponForm.value.code = ''
  globalCouponForm.value.description = ''
}

const programFormalitiesList = computed(() => buildDiscountProgramFormalities(adminStore.marketingCampaign))

const ensureBienvenidoCoupon = () => {
  const existing = (adminStore.promoCodes || []).find(c => c.code === 'BIENVENIDO')
  if (existing) {
    existing.active = true
    existing.value = 10
    existing.description = '10% OFF bienvenida (ACTIVO PARA NUEVOS USUARIOS)'
    adminStore.persist('promo_codes')
    toast.add('🎟️ Cupón BIENVENIDO 10% activado para nuevos usuarios', 'success')
  } else {
    adminStore.addPromoCode({
      code: 'BIENVENIDO',
      type: 'percent',
      value: 10,
      scope: 'all',
      minAmount: 0,
      maxUses: 500,
      description: '10% OFF bienvenida (ACTIVO PARA NUEVOS USUARIOS)'
    })
    toast.add('🎟️ Cupón BIENVENIDO 10% creado y activado', 'success')
  }
}

const resetCouponsToDefault = () => {
  if (!confirm('¿Restablecer cupones globales a los valores oficiales por defecto (incluyendo BIENVENIDO 10%)?')) return
  adminStore.resetPromoCodes()
  toast.add('🎟️ Cupones globales reiniciados con éxito', 'success')
}

// Búsqueda y Ajuste de Créditos por Nombre de Usuario Registrado
const creditsSearchQuery = ref('')
const creditAdjustForm = ref({
  userId: '',
  amount: 1000,
  type: 'add',
  note: 'Ajuste manual de créditos'
})

const filteredCreditsLog = computed(() => {
  const log = adminStore.discountCreditsLog || []
  const q = creditsSearchQuery.value.toLowerCase().trim()
  if (!q) return log
  return log.filter(l => 
    (l.userName && l.userName.toLowerCase().includes(q)) ||
    (l.code && l.code.toLowerCase().includes(q)) ||
    (l.note && l.note.toLowerCase().includes(q))
  )
})

const applyCreditAdjustmentByRegisteredUser = () => {
  const u = (adminStore.registeredUsers || []).find(x => (x.id || x.clientNumber) === creditAdjustForm.value.userId)
  if (!u) {
    toast.add('Selecciona un usuario registrado del directorio', 'error')
    return
  }
  const amt = Number(creditAdjustForm.value.amount) || 0
  if (amt <= 0) {
    toast.add('El monto debe ser mayor a 0', 'error')
    return
  }
  const delta = creditAdjustForm.value.type === 'subtract' ? -amt : amt

  let dUser = (adminStore.discountUsers || []).find(x => x.name?.toLowerCase() === u.name?.toLowerCase() || x.phone === u.phone)
  if (dUser) {
    dUser.creditBalance = Math.max(0, Number(dUser.creditBalance || 0) + delta)
    adminStore.persist('discount_users')
  }

  const newLog = {
    id: `LOG-${Date.now().toString().slice(-4)}`,
    code: dUser ? dUser.code : 'MANUAL',
    userName: u.name,
    userPhone: u.phone,
    amount: delta,
    note: creditAdjustForm.value.note.trim() || 'Ajuste por nombre de usuario registrado',
    status: 'Completado',
    createdAt: new Date().toLocaleString()
  }

  if (!Array.isArray(adminStore.discountCreditsLog)) adminStore.discountCreditsLog = []
  adminStore.discountCreditsLog.unshift(newLog)
  adminStore.persist('discount_credits_log')

  toast.add(`Crédito de $${Math.abs(delta).toLocaleString()} ${delta >= 0 ? 'acreditado' : 'debitado'} a ${u.name}`, 'success')
  creditAdjustForm.value.amount = 1000
}

const handleResetCreditsAndMetrics = () => {
  if (!confirm('¿Estás seguro de reiniciar las métricas y el historial de créditos? Se limpiará el registro de movimientos y los saldos se restablecerán a 0.')) {
    return
  }
  adminStore.resetDiscountUsersAndCredits()
  toast.add('📊 Métricas & Créditos reiniciados con éxito', 'success')
}

// ==========================================
// 5. HERRAMIENTAS PARA BUSCADORES (SEO & GOOGLE)
// ==========================================
const seoForm = ref({
  siteTitle: adminStore.seoConfig?.siteTitle || 'StreamePro Oficial | Streaming 4K, Juegos PS5/PS4 y Tecnología en Argentina',
  metaDescription: adminStore.seoConfig?.metaDescription || 'Tienda Oficial de Streaming 4K Ultra HD y Cuentas Digitales PlayStation en Argentina. Activación express 10-60m, PIN privado, garantía total y medios de pago locales.',
  keywords: adminStore.seoConfig?.keywords || 'streaming argentina, cuentas netflix argentina, juegos ps5 digitales, combos streaming, disney plus, max hbo, playstation cuentas primarias',
  canonicalUrl: adminStore.seoConfig?.canonicalUrl || 'https://streamepro.me',
  ogImage: adminStore.seoConfig?.ogImage || 'https://streamepro.me/flyers/combos/plaque-template-cyber.webp'
})

const saveSeoSettings = () => {
  adminStore.saveSeoConfig({ ...seoForm.value })
  toast.add('🔍 Configuración SEO y Meta Tags guardada correctamente', 'success')
}

const schemaJsonLd = computed(() => {
  const f = seoForm.value
  const data = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${f.canonicalUrl}/#website`,
        url: f.canonicalUrl,
        name: 'StreamePro Argentina',
        description: f.metaDescription,
        potentialAction: {
          '@type': 'SearchAction',
          target: `${f.canonicalUrl}/juegos?q={search_term_string}`,
          'query-input': 'required name=search_term_string'
        }
      },
      {
        '@type': 'Organization',
        '@id': `${f.canonicalUrl}/#organization`,
        name: 'StreamePro Oficial',
        url: f.canonicalUrl,
        logo: `${f.canonicalUrl}/favicon.png`,
        contactPoint: {
          '@type': 'ContactPoint',
          telephone: '+54-9-291-565-8321',
          contactType: 'customer support',
          areaServed: 'AR',
          availableLanguage: 'Spanish'
        }
      },
      {
        '@type': 'AggregateRating',
        itemReviewed: {
          '@type': 'Store',
          name: 'StreamePro Argentina Oficial',
          image: f.ogImage
        },
        ratingValue: '4.9',
        bestRating: '5',
        worstRating: '1',
        ratingCount: '1240'
      }
    ]
  }
  return JSON.stringify(data, null, 2)
})

const sitemapXml = computed(() => {
  const base = seoForm.value.canonicalUrl || 'https://streamepro.me'
  const today = new Date().toISOString().slice(0, 10)
  const routes = [
    { path: '/', priority: '1.0', freq: 'daily' },
    { path: '/suscripciones', priority: '0.9', freq: 'daily' },
    { path: '/combos', priority: '0.9', freq: 'daily' },
    { path: '/juegos', priority: '0.9', freq: 'daily' },
    { path: '/tienda', priority: '0.8', freq: 'daily' },
    { path: '/sorteos', priority: '0.8', freq: 'weekly' },
    { path: '/revendedores', priority: '0.7', freq: 'weekly' }
  ]
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${routes.map(r => `  <url>
    <loc>${base}${r.path}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${r.freq}</changefreq>
    <priority>${r.priority}</priority>
  </url>`).join('\n')}
</urlset>`
})

const robotsTxt = computed(() => {
  const base = seoForm.value.canonicalUrl || 'https://streamepro.me'
  return `# Robots.txt oficial StreamePro Argentina
User-agent: *
Allow: /
Allow: /suscripciones
Allow: /combos
Allow: /juegos
Allow: /tienda
Allow: /sorteos
Allow: /revendedores

# Rutas privadas protegidas
Disallow: /myprove
Disallow: /crm
Disallow: /portal

Sitemap: ${base}/sitemap.xml
`
})

const copySchemaJson = async () => {
  try {
    await navigator.clipboard.writeText(schemaJsonLd.value)
    toast.add('📋 Schema.org JSON-LD copiado al portapapeles', 'success')
  } catch {
    toast.add('No se pudo copiar JSON-LD', 'error')
  }
}

const copySitemap = async () => {
  try {
    await navigator.clipboard.writeText(sitemapXml.value)
    toast.add('📋 Sitemap.xml copiado al portapapeles', 'success')
  } catch {
    toast.add('No se pudo copiar sitemap', 'error')
  }
}

const copyRobots = async () => {
  try {
    await navigator.clipboard.writeText(robotsTxt.value)
    toast.add('📋 Robots.txt copiado al portapapeles', 'success')
  } catch {
    toast.add('No se pudo copiar robots.txt', 'error')
  }
}

const downloadFile = (filename, content, type = 'text/plain;charset=utf-8') => {
  try {
    const blob = new Blob([content], { type })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    toast.add(`📥 Archivo ${filename} descargado con éxito`, 'success')
  } catch (e) {
    toast.add(`No se pudo descargar ${filename}`, 'error')
  }
}

const downloadSitemap = () => {
  downloadFile('sitemap.xml', sitemapXml.value, 'application/xml;charset=utf-8')
}

const downloadRobots = () => {
  downloadFile('robots.txt', robotsTxt.value, 'text/plain;charset=utf-8')
}

const downloadSchemaJson = () => {
  downloadFile('schema.json', schemaJsonLd.value, 'application/ld+json;charset=utf-8')
}

// ==========================================
// 6. HERRAMIENTAS PARA INCORPORAR SOCIOS / REVENDEDORES
// ==========================================
const partnerCalculator = ref({
  salesPerDay: 5,
  avgTicket: 12000,
  marginPct: 35
})

const calculatedDailyProfit = computed(() => {
  const c = partnerCalculator.value
  return Math.round(c.salesPerDay * c.avgTicket * (c.marginPct / 100))
})

const calculatedMonthlyProfit = computed(() => {
  return calculatedDailyProfit.value * 30
})

const partnerInviteCopy = computed(() => {
  const origin = seoForm.value.canonicalUrl || 'https://streamepro.me'
  const daily = calculatedDailyProfit.value.toLocaleString('es-AR')
  const monthly = calculatedMonthlyProfit.value.toLocaleString('es-AR')
  return `🚀 *¡SUMATE COMO DISTRIBUIDOR OFICIAL STREAMEPRO!* 💼🍿\n\n` +
    `Empezá hoy a vender cuentas de Streaming 4K Ultra HD y Videojuegos Digitales PS5/PS4 con tu propia tienda online y panel de autogestión.\n\n` +
    `💰 *Simulación de Ganancia Estimada:*\n` +
    `• Vendiendo solo ${partnerCalculator.value.salesPerDay} cuentas por día:\n` +
    `• Ganancia Diaria: *$ ${daily} ARS*\n` +
    `• Ganancia Mensual: *$ ${monthly} ARS* directos a tu bolsillo.\n\n` +
    `✅ Stock digital con entrega 10-60m\n` +
    `✅ Precios mayoristas exclusivos con hasta ${partnerCalculator.value.marginPct}% de margen\n` +
    `✅ Generador de Flyers automáticos para WhatsApp\n` +
    `✅ Garantía total y soporte oficial para tus clientes\n\n` +
    `📲 *Postulate gratis en 1 minuto acá:*\n` +
    `${origin}/revendedores`
})

const copyPartnerInvite = async () => {
  try {
    await navigator.clipboard.writeText(partnerInviteCopy.value)
    toast.add('📋 Propuesta de socios copiada al portapapeles', 'success')
  } catch {
    toast.add('No se pudo copiar la propuesta', 'error')
  }
}

const sendPartnerWhatsApp = () => {
  window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(partnerInviteCopy.value)}`, '_blank')
}

const approveResellerApp = async (app) => {
  const res = await adminStore.approveResellerApplication(app.id)
  if (res.error) {
    toast.add(res.error, 'error')
    return
  }
  toast.add(`✅ Distribuidor ${res.reseller.name} aprobado (#${res.reseller.id})`, 'success')
  if (res.credentialsMessage && app.whatsapp) {
    const digits = String(app.whatsapp).replace(/[^0-9]/g, '')
    window.open(`https://wa.me/${digits}?text=${encodeURIComponent(res.credentialsMessage)}`, '_blank')
  }
}

const rejectResellerApp = (app) => {
  if (!confirm(`¿Rechazar postulación de ${app.fullName}?`)) return
  adminStore.rejectResellerApplication(app.id)
  toast.add('Postulación rechazada', 'info')
}

const sendStarterKitWhatsApp = (app) => {
  const origin = seoForm.value.canonicalUrl || 'https://streamepro.me'
  const cleanPhone = String(app?.whatsapp || app?.contactNumber || '').replace(/[^0-9]/g, '')
  const shopSlugOrId = app?.shopConfig?.slug || app?.shopSlug || app?.createdResellerId || app?.id || 'RES-01'
  const msg = `📦🚀 *KIT DE BIENVENIDA — DISTRIBUIDOR OFICIAL STREAMEPRO*\n\n` +
    `¡Hola ${app.fullName || app.name}! Te damos la bienvenida oficial al equipo de distribuidores.\n\n` +
    `📍 *Tus Herramientas Clave para Empezar a Vender Hoy:*\n` +
    `1. *Tu Panel de Control Mayorista:* ${origin}/crm\n` +
    `2. *Tu Tienda Personalizada para Clientes:* ${origin}/${shopSlugOrId}\n` +
    `3. *Generador de Placas y Flyers HD:* Accedé a tu panel y compartí con 1 clic en tus estados.\n` +
    `4. *Soporte y Garantías:* Todas las cuentas cuentan con SLA y reemplazo asegurado.\n\n` +
    `Cualquier consulta sobre cómo cargar saldo o despachar tu primer pedido, estamos a tu disposición.`
  window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank')
}

// ==========================================
// 7. RASTREO DE CLICS & ANALÍTICA DE CONVERSIÓN
// ==========================================
const clicksChannelFilter = ref('all')
const clicksSearch = ref('')

const filteredClicks = computed(() => {
  let list = adminStore.marketingClicks || []
  if (clicksChannelFilter.value !== 'all') {
    list = list.filter(c => c.channel === clicksChannelFilter.value)
  }
  const q = clicksSearch.value.toLowerCase().trim()
  if (q) {
    list = list.filter(c =>
      (c.targetId && c.targetId.toLowerCase().includes(q)) ||
      (c.ref && c.ref.toLowerCase().includes(q)) ||
      (c.type && c.type.toLowerCase().includes(q)) ||
      (c.platform && c.platform.toLowerCase().includes(q))
    )
  }
  return list
})

const clicksByChannelStats = computed(() => {
  const map = {}
  ;(adminStore.marketingClicks || []).forEach(c => {
    const ch = c.channel || 'direct'
    map[ch] = (map[ch] || 0) + 1
  })
  return map
})

const clicksByTypeStats = computed(() => {
  const map = {}
  ;(adminStore.marketingClicks || []).forEach(c => {
    const t = c.type || 'link'
    map[t] = (map[t] || 0) + 1
  })
  return map
})

const exportClicksCsv = () => {
  const list = adminStore.marketingClicks || []
  if (!list.length) {
    toast.add('No hay registros de clics para exportar', 'info')
    return
  }
  const headers = ['ID', 'Fecha', 'Hora', 'Tipo', 'Destino/ID', 'Distribuidor/Ref', 'Canal', 'Plataforma', 'Cupón']
  const rows = list.map(c => [
    c.id,
    c.timestamp ? c.timestamp.slice(0, 10) : '',
    c.createdAt || '',
    c.type,
    c.targetId,
    c.ref,
    c.channel,
    c.platform,
    c.promoCode
  ])
  const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.map(x => `"${x || ''}"`).join(','))].join('\n')
  const encodedUri = encodeURI(csvContent)
  const link = document.createElement('a')
  link.setAttribute('href', encodedUri)
  link.setAttribute('download', `clics_streamepro_${new Date().toISOString().slice(0, 10)}.csv`)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  toast.add('📊 Archivo CSV de clics exportado correctamente', 'success')
}

const clearClicksHistory = () => {
  if (!confirm('¿Deseas reiniciar las métricas y registros de clics?')) return
  adminStore.clearMarketingClicks()
  toast.add('Registro de clics reiniciado', 'info')
}
</script>

<template>
  <div class="space-y-6">
    <!-- HEADER + KPI RESUMEN -->
    <div class="bg-slate-900/50 border border-fuchsia-500/30 rounded-3xl p-5 sm:p-6 space-y-4">
      <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span class="text-[10px] font-black uppercase tracking-wider bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/30 px-2.5 py-0.5 rounded-full">
            Growth &amp; Promociones
          </span>
          <h2 class="text-2xl font-black text-white mt-1">📣 Hub de Marketing, Sorteos &amp; Usuarios Descuento</h2>
          <p class="text-xs text-slate-400">
            Administra porcentajes ajustados por rubro, dinámicas de sorteos con actas transparentes, cupones globales y campañas multicanal.
          </p>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs shrink-0">
          <div class="bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2">
            <span class="text-[9px] text-slate-400 uppercase block font-bold">Embajadores</span>
            <strong class="text-base font-black text-amber-300 font-mono">{{ adminStore.marketingMetrics.activeDiscountUsersCount }}</strong>
          </div>
          <div class="bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2">
            <span class="text-[9px] text-slate-400 uppercase block font-bold">Sorteos Activos</span>
            <strong class="text-base font-black text-fuchsia-300 font-mono">{{ adminStore.marketingMetrics.activeGiveawaysCount }}</strong>
          </div>
          <div class="bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2">
            <span class="text-[9px] text-slate-400 uppercase block font-bold">Tickets Sorteos</span>
            <strong class="text-base font-black text-sky-300 font-mono">{{ adminStore.marketingMetrics.totalGiveawayTickets }}</strong>
          </div>
          <div class="bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2">
            <span class="text-[9px] text-slate-400 uppercase block font-bold">Ventas Promo</span>
            <strong class="text-base font-black text-emerald-300 font-mono">${{ adminStore.marketingMetrics.totalPromoSales.toLocaleString() }}</strong>
          </div>
        </div>
      </div>

      <!-- FILTROS POR CATEGORÍA FUNCIONAL -->
      <div class="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1 hidden sm:inline">Módulos:</span>
        <button
          type="button"
          @click="hubCategory = 'all'"
          :class="['px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer', hubCategory === 'all' ? 'bg-fuchsia-600 text-white shadow font-black' : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800']"
        >
          🎯 Todo el Hub (8)
        </button>
        <button
          type="button"
          @click="hubCategory = 'discounts'; if (!['discount_users', 'coupons'].includes(subTab)) subTab = 'discount_users'"
          :class="['px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1', hubCategory === 'discounts' ? 'bg-amber-400 text-slate-950 font-black shadow' : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800']"
        >
          🏷️ Descuentos &amp; Cupones
          <span v-if="adminStore.pendingDiscountApplications.length > 0" class="bg-rose-600 text-white text-[9px] px-1 rounded-full animate-pulse">
            {{ adminStore.pendingDiscountApplications.length }}
          </span>
        </button>
        <button
          type="button"
          @click="hubCategory = 'giveaways'; subTab = 'giveaways'"
          :class="['px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer', hubCategory === 'giveaways' ? 'bg-fuchsia-500 text-white font-black shadow' : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800']"
        >
          🎰 Sorteos &amp; En Vivo
        </button>
        <button
          type="button"
          @click="hubCategory = 'content'; if (!['campaign', 'reels_studio'].includes(subTab)) subTab = 'campaign'"
          :class="['px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer', hubCategory === 'content' ? 'bg-sky-400 text-slate-950 font-black shadow' : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800']"
        >
          🎨 Difusión &amp; Reels 9:16
        </button>
        <button
          type="button"
          @click="hubCategory = 'growth'; if (!['seo_tools', 'analytics', 'partners'].includes(subTab)) subTab = 'seo_tools'"
          :class="['px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1', hubCategory === 'growth' ? 'bg-emerald-400 text-slate-950 font-black shadow' : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800']"
        >
          🚀 SEO, Clics &amp; Socios
          <span v-if="adminStore.pendingResellerApplications?.length > 0" class="bg-rose-600 text-white text-[9px] px-1 rounded-full animate-pulse font-bold">
            {{ adminStore.pendingResellerApplications.length }}
          </span>
        </button>
      </div>

      <!-- BOTONES DE SUB-HERRAMIENTAS ORGANIZADAS -->
      <div class="flex flex-wrap gap-2 pt-1">
        <button
          v-if="hubCategory === 'all' || hubCategory === 'discounts'"
          type="button"
          @click="subTab = 'discount_users'"
          :class="['px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5', subTab === 'discount_users' ? 'bg-amber-400 text-slate-950 shadow' : 'bg-slate-950 text-slate-300 border border-slate-800 hover:bg-slate-800']"
        >
          <span>🏷️ Usuarios Descuento (% Ajustados)</span>
          <span v-if="adminStore.pendingDiscountApplications.length > 0" class="bg-rose-600 text-white text-[10px] px-1.5 rounded-full animate-pulse">
            {{ adminStore.pendingDiscountApplications.length }}
          </span>
        </button>
        <button
          v-if="hubCategory === 'all' || hubCategory === 'discounts'"
          type="button"
          @click="subTab = 'coupons'"
          :class="['px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5', subTab === 'coupons' ? 'bg-indigo-500 text-white shadow' : 'bg-slate-950 text-slate-300 border border-slate-800 hover:bg-slate-800']"
        >
          <span>🎟️ Cupones Globales ({{ (adminStore.promoCodes || []).length }})</span>
        </button>
        <button
          v-if="hubCategory === 'all' || hubCategory === 'giveaways'"
          type="button"
          @click="subTab = 'giveaways'"
          :class="['px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5', subTab === 'giveaways' ? 'bg-fuchsia-500 text-white shadow' : 'bg-slate-950 text-slate-300 border border-slate-800 hover:bg-slate-800']"
        >
          <span>🎉 Sorteos Oficiales &amp; Actas ({{ (adminStore.giveaways || []).length }})</span>
        </button>
        <button
          v-if="hubCategory === 'all' || hubCategory === 'giveaways'"
          type="button"
          @click="openLiveDrawer('')"
          class="px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5 bg-gradient-to-r from-fuchsia-600 to-indigo-600 hover:from-fuchsia-500 hover:to-indigo-500 text-white shadow-lg"
        >
          <span>🎰 Sorteador en Vivo (6 Dígitos)</span>
        </button>
        <button
          v-if="hubCategory === 'all' || hubCategory === 'content'"
          type="button"
          @click="subTab = 'campaign'"
          :class="['px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5', subTab === 'campaign' ? 'bg-sky-400 text-slate-950 shadow' : 'bg-slate-950 text-slate-300 border border-slate-800 hover:bg-slate-800']"
        >
          <span>📢 Texto de Promoción &amp; Cinta</span>
        </button>
        <button
          v-if="hubCategory === 'all' || hubCategory === 'content'"
          type="button"
          @click="subTab = 'reels_studio'"
          :class="['px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5', subTab === 'reels_studio' ? 'bg-gradient-to-r from-pink-500 to-purple-600 text-white shadow' : 'bg-slate-950 text-slate-300 border border-slate-800 hover:bg-slate-800']"
        >
          <span>🎬 Estudio Reels &amp; Estados 9:16</span>
        </button>
        <button
          v-if="hubCategory === 'all' || hubCategory === 'growth'"
          type="button"
          @click="subTab = 'seo_tools'"
          :class="['px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5', subTab === 'seo_tools' ? 'bg-cyan-400 text-slate-950 shadow' : 'bg-slate-950 text-slate-300 border border-slate-800 hover:bg-slate-800']"
        >
          <span>🔍 Buscadores &amp; SEO Google</span>
        </button>
        <button
          v-if="hubCategory === 'all' || hubCategory === 'growth'"
          type="button"
          @click="subTab = 'analytics'"
          :class="['px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5', subTab === 'analytics' ? 'bg-emerald-400 text-slate-950 shadow' : 'bg-slate-950 text-slate-300 border border-slate-800 hover:bg-slate-800']"
        >
          <span>📊 Métricas, Clics &amp; Créditos</span>
        </button>
        <button
          v-if="hubCategory === 'all' || hubCategory === 'growth'"
          type="button"
          @click="subTab = 'partners'"
          :class="['px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5', subTab === 'partners' ? 'bg-amber-500 text-slate-950 shadow' : 'bg-slate-950 text-slate-300 border border-slate-800 hover:bg-slate-800']"
        >
          <span>🤝 Incorporar Socios (Afiliados)</span>
          <span v-if="adminStore.pendingResellerApplications?.length > 0" class="bg-rose-600 text-white text-[10px] px-1.5 rounded-full animate-pulse font-bold">
            {{ adminStore.pendingResellerApplications.length }}
          </span>
        </button>
      </div>
    </div>

    <!-- ============================================================== -->
    <!-- SUB-TAB 1: USUARIOS DESCUENTO CON PORCENTAJES AJUSTADOS        -->
    <!-- ============================================================== -->
    <div v-if="subTab === 'discount_users'" class="space-y-6">
      <!-- Postulaciones Pendientes -->
      <div class="bg-amber-950/20 border border-amber-500/40 rounded-3xl p-5 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-sm font-black text-amber-300">📩 Postulaciones Pendientes de Usuarios Descuento ({{ adminStore.pendingDiscountApplications.length }})</h3>
          <button
            type="button"
            @click="$emit('openBotImport')"
            class="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-400/40 text-[11px] font-black transition cursor-pointer"
          >
            📥 Importar desde Bot / Enlace
          </button>
        </div>
        <div v-if="adminStore.pendingDiscountApplications.length === 0" class="text-xs text-slate-400 py-2">
          No hay solicitudes pendientes ahora. Si te llegó una notificación por Telegram desde otro celular, usa <strong>Importar desde Bot / Enlace</strong>.
        </div>
        <div v-else class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div v-for="app in adminStore.pendingDiscountApplications" :key="app.id" class="bg-slate-950/90 border border-slate-800 rounded-2xl p-4 space-y-2 text-xs">
            <div class="flex justify-between items-start">
              <div>
                <strong class="text-white text-sm">{{ app.name }}</strong>
                <span class="block text-sky-400 font-mono text-[11px]">{{ app.phone }} · {{ app.channel }}</span>
              </div>
              <span class="font-mono font-black text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded border border-amber-500/30">
                Desea: {{ app.preferredCode }}
              </span>
            </div>
            <p v-if="app.message" class="text-slate-400 text-[11px] bg-slate-900 p-2 rounded-lg">{{ app.message }}</p>
            <div class="flex gap-2 pt-1">
              <button type="button" @click="approveDiscountApp(app)" class="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black cursor-pointer">
                ✅ Aprobar (con % del formulario)
              </button>
              <button type="button" @click="adminStore.reviewDiscountUserApplication(app.id, 'rejected')" class="px-3 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white font-bold cursor-pointer">
                Rechazar
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <!-- Formulario Crear / Ajustar Porcentajes -->
        <div class="xl:col-span-5 bg-[#020617] border border-amber-500/30 rounded-3xl p-5 space-y-4">
          <div class="flex items-center justify-between">
            <h3 class="text-base font-black text-white">
              {{ discountForm.id ? `✏️ Editando ${discountForm.code}` : '➕ Alta Usuario Descuento' }}
            </h3>
            <button v-if="discountForm.id" type="button" @click="resetDiscountForm" class="text-xs text-slate-400 hover:text-white cursor-pointer">Cancelar edición</button>
          </div>

          <!-- Presets & Vinculación Rápida -->
          <div class="space-y-2 text-xs">
            <select v-model="selectedDirectoryUserId" @change="fillFromRegisteredUser" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-sky-300 outline-none">
              <option value="">-- Vincular cliente existente del Directorio --</option>
              <option v-for="u in adminStore.registeredUsers" :key="u.id || u.clientNumber" :value="u.id || u.clientNumber">
                {{ u.name }} ({{ u.phone }})
              </option>
            </select>
            <div class="flex flex-wrap gap-1.5">
              <button type="button" @click="applyPresetToForm('vip')" class="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-300 cursor-pointer">Preset VIP (12%/5%)</button>
              <button type="button" @click="applyPresetToForm('gamer')" class="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-indigo-300 cursor-pointer">Preset Club Gamer</button>
              <button type="button" @click="applyPresetToForm('streamer')" class="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-pink-300 cursor-pointer">Preset Influencer</button>
            </div>
          </div>

          <form @submit.prevent="saveDiscountUser" class="space-y-3 text-xs">
            <div class="grid grid-cols-2 gap-2">
              <input v-model="discountForm.code" type="text" required placeholder="CÓDIGO (Ej: SOFIA10)" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-amber-300 font-mono uppercase font-black outline-none">
              <input v-model="discountForm.tierLabel" type="text" placeholder="Nivel (Ej: Embajador)" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-white outline-none">
            </div>
            <div class="grid grid-cols-2 gap-2">
              <input v-model="discountForm.name" type="text" required placeholder="Nombre Completo" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-white outline-none">
              <input v-model="discountForm.phone" type="text" required placeholder="WhatsApp" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-white font-mono outline-none">
            </div>

            <!-- Tabla Porcentajes Ajustados al Comprador -->
            <div class="bg-slate-950 border border-slate-800 rounded-2xl p-3 space-y-2">
              <strong class="text-emerald-300 block text-[11px] uppercase">📉 % Descuento para quien compra (por rubro):</strong>
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label class="text-[10px] text-slate-400 block">Streaming %</label>
                  <input v-model.number="discountForm.discountByCategory.streaming" type="number" min="0" max="50" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1.5 text-white font-mono text-center">
                </div>
                <div>
                  <label class="text-[10px] text-slate-400 block">Juegos %</label>
                  <input v-model.number="discountForm.discountByCategory.gaming" type="number" min="0" max="35" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1.5 text-white font-mono text-center">
                </div>
                <div>
                  <label class="text-[10px] text-slate-400 block">Combos %</label>
                  <input v-model.number="discountForm.discountByCategory.packages" type="number" min="0" max="50" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1.5 text-white font-mono text-center">
                </div>
                <div>
                  <label class="text-[10px] text-slate-400 block">Físicos %</label>
                  <input v-model.number="discountForm.discountByCategory.physical" type="number" min="0" max="50" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1.5 text-white font-mono text-center">
                </div>
              </div>
            </div>

            <!-- Tabla Porcentajes Ajustados Crédito al Promotor -->
            <div class="bg-slate-950 border border-slate-800 rounded-2xl p-3 space-y-2">
              <div class="flex items-center justify-between">
                <strong class="text-sky-300 text-[11px] uppercase">💰 % Recompensa / Crédito al Usuario:</strong>
                <select v-model="discountForm.rewardMode" class="bg-slate-900 border border-slate-700 rounded-lg px-2 py-0.5 text-[10px] text-white">
                  <option value="credit">Crédito Tienda</option>
                  <option value="cashback">Liquidación $</option>
                  <option value="none">Solo Descuento (0%)</option>
                </select>
              </div>
              <div v-if="discountForm.rewardMode !== 'none'" class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label class="text-[10px] text-slate-400 block">Streaming %</label>
                  <input v-model.number="discountForm.rewardByCategory.streaming" type="number" min="0" max="30" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1.5 text-sky-300 font-mono text-center">
                </div>
                <div>
                  <label class="text-[10px] text-slate-400 block">Juegos %</label>
                  <input v-model.number="discountForm.rewardByCategory.gaming" type="number" min="0" max="20" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1.5 text-sky-300 font-mono text-center">
                </div>
                <div>
                  <label class="text-[10px] text-slate-400 block">Combos %</label>
                  <input v-model.number="discountForm.rewardByCategory.packages" type="number" min="0" max="30" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1.5 text-sky-300 font-mono text-center">
                </div>
                <div>
                  <label class="text-[10px] text-slate-400 block">Físicos %</label>
                  <input v-model.number="discountForm.rewardByCategory.physical" type="number" min="0" max="25" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1.5 text-sky-300 font-mono text-center">
                </div>
              </div>
            </div>

            <!-- Límites y Formalidades -->
            <div class="grid grid-cols-3 gap-2">
              <div>
                <label class="text-[10px] text-slate-400 block">Tope Ahorro ($)</label>
                <input v-model.number="discountForm.maxDiscountAmount" type="number" min="0" step="500" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1.5 text-white font-mono">
              </div>
              <div>
                <label class="text-[10px] text-slate-400 block">Mín. Compra ($)</label>
                <input v-model.number="discountForm.minOrderAmount" type="number" min="0" step="500" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1.5 text-white font-mono">
              </div>
              <div>
                <label class="text-[10px] text-slate-400 block">Usos / Cliente</label>
                <input v-model.number="discountForm.maxUsesPerClient" type="number" min="0" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1.5 text-white font-mono">
              </div>
            </div>

            <div class="grid grid-cols-2 gap-2 items-center">
              <div>
                <label class="text-[10px] text-slate-400 block">Vigencia Hasta (Opc.)</label>
                <input v-model="discountForm.expiresAt" type="date" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1.5 text-white text-[11px]">
              </div>
              <label class="flex items-center gap-2 text-[11px] text-slate-300 pt-3 cursor-pointer">
                <input v-model="discountForm.allowSelfUse" type="checkbox" class="rounded accent-amber-400">
                <span>Permitir auto-uso</span>
              </label>
            </div>

            <button type="submit" class="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black shadow cursor-pointer">
              💾 Guardar Usuario Descuento
            </button>
          </form>
        </div>

        <!-- Lista de Usuarios Descuento Activos -->
        <div class="xl:col-span-7 bg-[#020617] border border-slate-800 rounded-3xl p-5 space-y-4">
          <h3 class="text-base font-black text-white">👥 Usuarios Descuento Registrados ({{ (adminStore.discountUsers || []).length }})</h3>
          <div v-if="!adminStore.discountUsers?.length" class="text-center py-10 text-slate-500 text-xs">
            Aún no hay Usuarios Descuento creados. Usa el formulario izquierdo para asignar códigos con porcentajes ajustados.
          </div>
          <div v-else class="space-y-3 max-h-[600px] overflow-y-auto custom-scrollbar pr-1">
            <div v-for="du in adminStore.discountUsers" :key="du.id" class="bg-slate-950/90 border border-slate-800 rounded-2xl p-4 space-y-3 text-xs">
              <div class="flex flex-wrap justify-between items-start gap-2">
                <div>
                  <div class="flex items-center gap-2 flex-wrap">
                    <span class="font-mono font-black text-amber-300 text-sm bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 rounded-lg">
                      {{ du.code }}
                    </span>
                    <strong class="text-white">{{ du.name }}</strong>
                    <span class="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">{{ du.tierLabel }}</span>
                    <span :class="['text-[10px] px-2 py-0.5 rounded-full font-bold', du.status === 'active' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300']">
                      {{ du.status === 'active' ? 'Activo' : 'Pausado' }}
                    </span>
                  </div>
                  <p class="text-[11px] text-slate-400 font-mono mt-1">📱 {{ du.phone }} · PIN Bóveda: {{ du.pin }} · Usos: {{ du.usesCount || 0 }}{{ du.maxTotalUses ? `/${du.maxTotalUses}` : '' }}</p>
                </div>

                <div class="text-right font-mono">
                  <span class="text-[10px] text-slate-400 block">Crédito Disp. / Pend.</span>
                  <strong class="text-emerald-300 text-sm">${{ Number(du.creditBalance || 0).toLocaleString() }}</strong>
                  <span v-if="du.pendingCredit > 0" class="text-[10px] text-amber-300 ml-1">(+${{ Number(du.pendingCredit).toLocaleString() }} pend.)</span>
                </div>
              </div>

              <div class="grid grid-cols-4 gap-1.5 text-center bg-slate-900/70 p-2 rounded-xl border border-slate-800 text-[10px]">
                <div><span class="text-slate-400 block">Streaming</span><strong class="text-white">{{ du.discountByCategory?.streaming }}% / {{ du.rewardByCategory?.streaming }}%</strong></div>
                <div><span class="text-slate-400 block">Juegos</span><strong class="text-white">{{ du.discountByCategory?.gaming }}% / {{ du.rewardByCategory?.gaming }}%</strong></div>
                <div><span class="text-slate-400 block">Combos</span><strong class="text-white">{{ du.discountByCategory?.packages }}% / {{ du.rewardByCategory?.packages }}%</strong></div>
                <div><span class="text-slate-400 block">Físicos</span><strong class="text-white">{{ du.discountByCategory?.physical }}% / {{ du.rewardByCategory?.physical }}%</strong></div>
              </div>

              <div class="flex flex-wrap gap-1.5">
                <button type="button" @click="sendDiscountUserWhatsApp(du)" class="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white font-bold cursor-pointer">💬 Enviar Link WA</button>
                <button type="button" @click="editDiscountUser(du)" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold cursor-pointer">✏️ Ajustar %</button>
                <button v-if="du.creditBalance > 0" type="button" @click="openRedeemModal(du)" class="px-3 py-1.5 rounded-lg bg-sky-600/20 hover:bg-sky-600 text-sky-300 hover:text-white font-bold cursor-pointer">💳 Canjear / Liquidar</button>
                <button type="button" @click="adminStore.toggleDiscountUserStatus(du.id)" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold cursor-pointer">{{ du.status === 'active' ? '⏸️ Pausar' : '▶️ Activar' }}</button>
                <button type="button" @click="adminStore.deleteDiscountUser(du.id)" class="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-600 text-rose-300 hover:text-white font-bold cursor-pointer">🗑️</button>
              </div>
            </div>
          </div>

          <div class="p-3 rounded-2xl bg-slate-950 border border-slate-800 text-[11px] text-slate-400 space-y-1">
            <strong class="text-amber-300 block text-[10px] uppercase">Formalidades Activas del Programa:</strong>
            <p v-for="(r, ri) in programFormalitiesList" :key="ri">• {{ r }}</p>
          </div>
        </div>
      </div>
    </div>

    <!-- ============================================================== -->
    <!-- SUB-TAB 2: GESTOR DE SORTEOS & ACTAS                           -->
    <!-- ============================================================== -->
    <div v-else-if="subTab === 'giveaways'" class="grid grid-cols-1 xl:grid-cols-12 gap-6">
      <!-- Crear / Editar Sorteo -->
      <div class="xl:col-span-5 bg-[#020617] border border-fuchsia-500/30 rounded-3xl p-5 space-y-3 text-xs">
        <div class="flex flex-wrap justify-between items-center gap-2">
          <h3 class="text-base font-black text-white">{{ giveawayForm.id ? '✏️ Editando Sorteo' : '➕ Nuevo Sorteo Oficial' }}</h3>
          <div class="flex items-center gap-2">
            <button
              type="button"
              @click="restoreProductionGiveaways"
              class="px-2.5 py-1 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 font-bold text-[11px] transition cursor-pointer flex items-center gap-1"
              title="Restablece los 3 sorteos oficiales de producción y purga pruebas"
            >
              <span>🔄</span>
              <span>Reset Producción</span>
            </button>
            <button v-if="giveawayForm.id" type="button" @click="giveawayForm = defaultGiveawayForm()" class="text-slate-400 hover:text-white cursor-pointer text-xs">Cancelar</button>
          </div>
        </div>

        <form @submit.prevent="saveGiveaway" class="space-y-3">
          <input v-model="giveawayForm.title" type="text" required placeholder="Título del Sorteo (Ej: Mega Sorteo Gamer PS5)" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white font-bold outline-none">
          <input v-model="giveawayForm.subtitle" type="text" placeholder="Bajada breve" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-slate-300 outline-none">

          <select @change="pickGameAsPrize($event.target.value)" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-indigo-300 outline-none">
            <option value="">-- Tomar premio desde catálogo de juegos (opcional) --</option>
            <option v-for="g in (adminStore.processedGamingProducts || []).slice(0, 60)" :key="g.id" :value="g.id">
              {{ g.title }} ({{ g.platform }}) — ${{ Number(g.effectivePrimaryPrice || 0).toLocaleString() }}
            </option>
          </select>

          <div class="grid grid-cols-3 gap-2">
            <input v-model="giveawayForm.prizeTitle" type="text" required placeholder="Premio Principal" class="col-span-2 bg-slate-900 border border-slate-700 rounded-xl p-2 text-white outline-none">
            <input v-model.number="giveawayForm.prizeValue" type="number" min="0" placeholder="Valor $" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-amber-300 font-mono outline-none">
          </div>
          <input v-model="giveawayForm.prizeImage" type="text" placeholder="URL Imagen del Premio (opcional)" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-slate-300 font-mono outline-none">

          <div class="grid grid-cols-3 gap-2">
            <div>
              <label class="text-[10px] text-slate-400 block">Cierre Inscripción</label>
              <input v-model="giveawayForm.endDate" type="date" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1.5 text-white">
            </div>
            <div>
              <label class="text-[10px] text-slate-400 block">Ganadores Titulares</label>
              <input v-model.number="giveawayForm.winnersCount" type="number" min="1" max="10" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1.5 text-white text-center font-mono">
            </div>
            <div>
              <label class="text-[10px] text-slate-400 block">Suplentes</label>
              <input v-model.number="giveawayForm.alternatesCount" type="number" min="0" max="5" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1.5 text-white text-center font-mono">
            </div>
          </div>

          <div class="bg-slate-950 border border-slate-800 rounded-2xl p-3 space-y-2">
            <strong class="text-fuchsia-300 text-[11px] uppercase block">⚡ Dinámica de Chances y Reglas Anti-Abuso:</strong>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <label class="text-[10px] text-slate-400 block">Web Gratis</label>
                <input v-model.number="giveawayForm.rules.freeEntryTickets" type="number" min="1" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1 text-white text-center font-mono">
              </div>
              <div>
                <label class="text-[10px] text-slate-400 block">Por Compra</label>
                <input v-model.number="giveawayForm.rules.ticketsPerPurchase" type="number" min="0" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1 text-white text-center font-mono">
              </div>
              <div>
                <label class="text-[10px] text-slate-400 block">Por Referido</label>
                <input v-model.number="giveawayForm.rules.ticketsPerReferral" type="number" min="0" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1 text-white text-center font-mono">
              </div>
              <div>
                <label class="text-[10px] text-slate-400 block">Tope / Persona</label>
                <input v-model.number="giveawayForm.rules.maxTicketsPerUser" type="number" min="1" class="w-full bg-slate-900 border border-slate-700 rounded-lg p-1 text-white text-center font-mono">
              </div>
            </div>
            <div class="flex flex-wrap gap-4 pt-1">
              <label class="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input v-model="giveawayForm.rules.freeEntryEnabled" type="checkbox" class="accent-fuchsia-500">
                <span>Permitir inscripción gratis</span>
              </label>
              <label class="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input v-model="giveawayForm.rules.requireInstagram" type="checkbox" class="accent-fuchsia-500">
                <span>Pedir @Instagram</span>
              </label>
            </div>
          </div>

          <div class="space-y-1">
            <div class="flex justify-between items-center">
              <label class="text-[11px] font-bold text-slate-300">📜 Bases y Condiciones Formales</label>
              <button type="button" @click="regenerateFormalities" class="text-[11px] text-fuchsia-300 hover:underline cursor-pointer">Autogenerar texto formal</button>
            </div>
            <textarea v-model="giveawayForm.formalitiesText" rows="4" placeholder="Dejar vacío para autogenerar bases oficiales completas..." class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-[11px] text-slate-300 outline-none"></textarea>
          </div>

          <button type="submit" class="w-full py-3 rounded-xl bg-gradient-to-r from-fuchsia-600 to-indigo-600 hover:from-fuchsia-500 hover:to-indigo-500 text-white font-black shadow cursor-pointer">
            🎉 Publicar / Guardar Sorteo
          </button>
        </form>
      </div>

      <!-- Lista de Sorteos, Participantes y Ejecución -->
      <div class="xl:col-span-7 bg-[#020617] border border-slate-800 rounded-3xl p-5 space-y-4 text-xs">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 class="text-base font-black text-white">🏆 Sorteos Activos y Finalizados ({{ (adminStore.giveaways || []).length }})</h3>
          <button
            type="button"
            @click="openLiveDrawer('')"
            class="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-fuchsia-600 to-indigo-600 hover:from-fuchsia-500 hover:to-indigo-500 text-white font-black text-xs shadow-lg transition cursor-pointer flex items-center gap-1.5 shrink-0 self-start sm:self-auto"
          >
            <span>🎰</span>
            <span>Abrir Sorteador en Vivo (6 Dígitos)</span>
          </button>
        </div>
        <div v-if="!adminStore.giveaways?.length" class="text-center py-10 text-slate-500">
          Crea tu primer sorteo oficial con bases transparentes desde el formulario izquierdo.
        </div>
        <div v-else class="space-y-3">
          <div v-for="g in adminStore.giveaways" :key="g.id" class="bg-slate-950/90 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div class="flex flex-wrap justify-between items-start gap-2">
              <div>
                <div class="flex items-center gap-2">
                  <span class="font-mono text-[10px] bg-fuchsia-500/20 text-fuchsia-300 px-2 py-0.5 rounded">{{ g.id }}</span>
                  <strong class="text-sm text-white">{{ g.title }}</strong>
                  <span :class="['text-[10px] px-2 py-0.5 rounded-full font-bold', g.status === 'active' ? 'bg-emerald-500/20 text-emerald-300' : g.status === 'drawn' ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-400']">
                    {{ g.status }}
                  </span>
                </div>
                <p class="text-slate-400 text-[11px] mt-0.5">🎁 {{ g.prizeTitle }} · Cierra: {{ g.endDate }}</p>
              </div>
              <div class="text-right font-mono">
                <span class="text-fuchsia-300 font-black">{{ adminStore.getGiveawayTicketSummary(g.id).totalTickets }} tickets</span>
                <span class="block text-[10px] text-slate-400">{{ adminStore.getGiveawayTicketSummary(g.id).uniqueParticipants }} participantes</span>
              </div>
            </div>

            <div v-if="g.winners?.length" class="bg-amber-500/10 border border-amber-400/30 rounded-xl p-3 space-y-1.5">
              <strong class="text-amber-300 block">Acta Verificada: {{ g.drawProof?.verificationCode }}</strong>
              <div v-for="(w, wi) in g.winners" :key="wi" class="flex items-center justify-between bg-slate-950 px-2.5 py-1.5 rounded-lg">
                <span><strong class="text-emerald-300">{{ w.roleLabel }}:</strong> {{ w.participantName }} ({{ w.phone }}) · #{{ w.luckyNumber || w.ticketNumber }}</span>
                <button type="button" @click="notifyWinnerWhatsApp(g, w)" class="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] cursor-pointer">💬 Notificar</button>
              </div>
            </div>

            <div class="flex flex-wrap gap-1.5">
              <button type="button" @click="openLiveDrawer(g.id)" class="px-3 py-1.5 rounded-lg bg-gradient-to-r from-fuchsia-600 to-indigo-600 hover:from-fuchsia-500 hover:to-indigo-500 text-white font-bold cursor-pointer shadow">
                🎰 En Vivo (6 Dígitos)
              </button>
              <button type="button" @click="inspectingGiveawayId = inspectingGiveawayId === g.id ? null : g.id" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 font-bold cursor-pointer">
                👥 Ver Tickets
              </button>
              <button v-if="g.status !== 'drawn'" type="button" @click="executeDraw(g)" class="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black cursor-pointer">
                🎲 Realizar Sorteo Ahora
              </button>
              <button type="button" @click="editGiveaway(g)" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold cursor-pointer">✏️ Editar</button>
              <button type="button" @click="adminStore.setGiveawayStatus(g.id, g.status === 'active' ? 'closed' : 'active')" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold cursor-pointer">
                {{ g.status === 'active' ? '⏸️ Cerrar' : '▶️ Reabrir' }}
              </button>
              <button type="button" @click="adminStore.deleteGiveaway(g.id)" class="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-600 text-rose-300 hover:text-white font-bold cursor-pointer">🗑️</button>
            </div>

            <!-- Tabla Participantes del Sorteo Inspeccionado -->
            <div v-if="inspectingGiveawayId === g.id && inspectedSummary" class="bg-slate-900/90 border border-slate-700 rounded-xl p-3 space-y-1.5 max-h-56 overflow-y-auto custom-scrollbar">
              <div v-if="!inspectedSummary.entries.length" class="text-slate-400 text-center py-2">Sin inscripciones todavía.</div>
              <div v-for="ent in inspectedSummary.entries" :key="ent.id" class="flex items-center justify-between text-[11px] bg-slate-950 px-2.5 py-1.5 rounded-lg">
                <div>
                  <div class="flex flex-wrap items-center gap-1">
                    <span
                      v-for="num in (ent.luckyNumbers || [String(ent.startTicket).padStart(6, '0')])"
                      :key="num"
                      class="bg-amber-500/20 text-amber-300 border border-amber-400/30 px-1.5 py-0.5 rounded font-mono font-black text-[10px]"
                    >
                      #{{ num }}
                    </span>
                    <strong class="text-white ml-1">{{ ent.participantName }}</strong>
                    <span class="text-slate-400 ml-1">({{ ent.phone }})</span>
                  </div>
                </div>
                <button type="button" @click="adminStore.disqualifyGiveawayEntry(ent.id)" class="text-rose-400 hover:underline font-bold cursor-pointer">Anular</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ============================================================== -->
    <!-- SUB-TAB 3: BANNER TIENDA & COPYS MULTICANAL + PLACAS           -->
    <!-- ============================================================== -->
    <div v-else-if="subTab === 'campaign'" class="space-y-6 text-xs">
      <!-- Panel Editor Completo: Texto de Promoción, Cinta Superior (px-bf-cinta) & Hero/Popup -->
      <div class="bg-[#020617] border border-amber-400/40 rounded-3xl p-5 sm:p-6 space-y-5 shadow-2xl">
        <div class="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 border-b border-slate-800 pb-4">
          <div>
            <h3 class="text-base sm:text-lg font-black text-white flex items-center gap-2">
              <span>🎞️</span>
              <span>Panel Texto de Promoción · Cinta Superior (<code class="text-amber-300 font-mono text-xs">px-bf-cinta</code>) &amp; Portada</span>
            </h3>
            <p class="text-[11px] text-slate-400 mt-0.5">Edita las frases animadas de la barra superior, velocidad, acción al hacer clic, banner hero y popup promocional en tiempo real.</p>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" @click="applyPromoPreset('blackfriday')" class="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 font-bold text-[10px] cursor-pointer">
              🔥 Ofertas Activas
            </button>
            <button type="button" @click="applyPromoPreset('combos')" class="px-2.5 py-1.5 rounded-lg bg-pink-500/15 hover:bg-pink-500/30 text-pink-300 border border-pink-500/30 font-bold text-[10px] cursor-pointer">
              🎁 Modo Combos
            </button>
            <button type="button" @click="applyPromoPreset('flash')" class="px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/30 text-sky-300 border border-sky-500/30 font-bold text-[10px] cursor-pointer">
              ⚡ Promo Flash
            </button>
          </div>
        </div>

        <!-- Vista Previa En Vivo de la Cinta px-bf-cinta -->
        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
            <span>👁️ Vista previa en vivo (<code class="text-amber-300">px-bf-cinta px-bf-viva px-bf-lista</code>)</span>
            <span :class="campaignForm.tickerEnabled ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'">
              {{ campaignForm.tickerEnabled ? `● VISIBLE (${campaignForm.tickerSpeed}s)` : '○ OCULTA' }}
            </span>
          </div>
          <div
            v-if="campaignForm.tickerEnabled"
            class="px-bf-cinta px-bf-viva px-bf-lista cursor-pointer select-none group rounded-xl overflow-hidden border border-white/10"
            :style="{ '--bf-t': (campaignForm.tickerSpeed || 26) + 's' }"
            :title="campaignForm.tickerTooltip"
          >
            <div class="px-bf-pista">
              <span>
                <template v-for="(phrase, pIdx) in previewTickerPhrases" :key="'p1-' + pIdx"><b>{{ phrase }}</b><i></i></template>
              </span>
              <span>
                <template v-for="(phrase, pIdx) in previewTickerPhrases" :key="'p2-' + pIdx"><b>{{ phrase }}</b><i></i></template>
              </span>
            </div>
          </div>
          <div v-else class="py-2.5 px-4 rounded-xl bg-slate-950 border border-dashed border-slate-800 text-center text-slate-500 font-mono">
            Cinta promocional desactivada actualmente para los clientes.
          </div>
        </div>

        <div class="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <!-- Columna 1: Cinta Animada Superior -->
          <div class="bg-slate-950/90 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div class="flex items-center justify-between">
              <span class="font-black text-amber-300 uppercase tracking-wider text-[11px]">1. Barra Animada Superior (px-bf-cinta)</span>
              <label class="flex items-center gap-2 text-slate-200 font-bold cursor-pointer">
                <input v-model="campaignForm.tickerEnabled" @change="campaignFormDirty = true" type="checkbox" class="accent-amber-400">
                <span>Mostrar cinta arriba</span>
              </label>
            </div>

            <div>
              <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Texto de Promoción (separa cada frase con <code class="text-amber-300">|</code>)</label>
              <textarea
                v-model="campaignForm.tickerText"
                @input="campaignFormDirty = true"
                rows="3"
                class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white font-semibold focus:border-amber-400 outline-none"
                placeholder="🔥 OFERTAS ACTIVAS HASTA 50% OFF | CUPÓN BIENVENIDO10 | COMBOS STREAMING 4K | ENTREGA 60-90 MIN"
              ></textarea>
            </div>

            <!-- Frases individuales con quitar / agregar rápido -->
            <div class="space-y-2">
              <div class="flex flex-wrap gap-1.5">
                <span
                  v-for="(phrase, idx) in previewTickerPhrases"
                  :key="idx"
                  class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900 border border-amber-500/30 text-amber-200 font-bold text-[10px]"
                >
                  <span>{{ phrase }}</span>
                  <button type="button" @click="removeTickerPhraseAt(idx)" class="text-rose-400 hover:text-white font-black cursor-pointer" title="Quitar frase">✕</button>
                </span>
              </div>
              <div class="flex gap-2">
                <input
                  v-model="newTickerPhrase"
                  @keydown.enter.prevent="addTickerPhraseItem"
                  type="text"
                  placeholder="Agregar nueva frase (ej: 🎁 NUEVOS COMBOS 2026)..."
                  class="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-white text-xs outline-none focus:border-amber-400"
                >
                <button type="button" @click="addTickerPhraseItem" class="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-slate-950 font-black border border-amber-500/40 transition cursor-pointer">
                  + Agregar Frase
                </button>
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Al hacer clic en la cinta:</label>
                <select v-model="campaignForm.tickerTarget" @change="campaignFormDirty = true" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-white font-bold cursor-pointer">
                  <option value="popup">🔥 Abrir Popup de Promoción &amp; Cupón</option>
                  <option value="combos">🎁 Ir a Combos en Oferta (/combos)</option>
                  <option value="gaming">🎮 Ir a Juegos PS5/PS4 (/juegos)</option>
                  <option value="streaming">🎬 Ir a Suscripciones 4K (/suscripciones)</option>
                  <option value="physical">📦 Ir a Catálogo Físico (/catalogo)</option>
                  <option value="sorteos">🎉 Ir a Sorteos &amp; Cupones (/sorteos)</option>
                  <option value="custom_url">🔗 Abrir URL / Ruta personalizada</option>
                </select>
              </div>
              <div>
                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Velocidad giro (<code class="text-amber-300">--bf-t</code>): <strong class="text-white">{{ campaignForm.tickerSpeed }}s</strong>
                </label>
                <div class="flex items-center gap-2 bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5">
                  <span class="text-[9px] text-slate-400">Rápida</span>
                  <input v-model.number="campaignForm.tickerSpeed" @input="campaignFormDirty = true" type="range" min="10" max="50" step="1" class="w-full accent-amber-400 cursor-pointer">
                  <span class="text-[9px] text-slate-400">Lenta</span>
                </div>
              </div>
            </div>

            <div v-if="campaignForm.tickerTarget === 'custom_url'">
              <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Ruta interna o URL externa</label>
              <input v-model="campaignForm.tickerCustomUrl" @input="campaignFormDirty = true" type="text" placeholder="/combos o https://..." class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-white font-mono">
            </div>

            <div>
              <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Tooltip al pasar el mouse (<code class="text-slate-300">title</code>)</label>
              <input v-model="campaignForm.tickerTooltip" @input="campaignFormDirty = true" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-slate-200">
            </div>
          </div>

          <!-- Columna 2: Banner Hero & Popup de Promoción -->
          <div class="bg-slate-950/90 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div class="flex items-center justify-between">
              <span class="font-black text-pink-300 uppercase tracking-wider text-[11px]">2. Banner Hero Portada &amp; Popup Promoción</span>
              <label class="flex items-center gap-2 text-slate-200 font-bold cursor-pointer">
                <input v-model="campaignForm.heroPromoEnabled" @change="campaignFormDirty = true" type="checkbox" class="accent-pink-400">
                <span>Mostrar Banner Hero</span>
              </label>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Badge Hero</label>
                <input v-model="campaignForm.heroPromoBadge" @input="campaignFormDirty = true" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-amber-300 font-bold">
              </div>
              <div>
                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Cupón destacado + Descuento</label>
                <div class="grid grid-cols-2 gap-1.5">
                  <input v-model="campaignForm.promoCouponCode" @input="campaignFormDirty = true" type="text" placeholder="BIENVENIDO10" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-amber-300 font-mono font-black uppercase">
                  <input v-model="campaignForm.promoCouponBadge" @input="campaignFormDirty = true" type="text" placeholder="Hasta 60% OFF" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-emerald-300 font-bold">
                </div>
              </div>
            </div>

            <div>
              <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Título Principal Banner Hero</label>
              <input v-model="campaignForm.heroPromoTitle" @input="campaignFormDirty = true" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-white font-bold">
            </div>

            <div>
              <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Descripción / Bajada Banner Hero</label>
              <input v-model="campaignForm.heroPromoSubtitle" @input="campaignFormDirty = true" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-slate-200">
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Título Popup Promo</label>
                <input v-model="campaignForm.promoPopupTitle" @input="campaignFormDirty = true" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-white font-bold">
              </div>
              <div>
                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Texto Botón Popup</label>
                <input v-model="campaignForm.promoPopupCtaLabel" @input="campaignFormDirty = true" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-amber-200 font-bold">
              </div>
            </div>

            <div>
              <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Descripción Popup Promo</label>
              <textarea v-model="campaignForm.promoPopupDescription" @input="campaignFormDirty = true" rows="2" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-slate-200"></textarea>
            </div>
          </div>
        </div>

        <!-- 3. SECCIÓN JUEGOS OFERTAS & TÍTULOS DESTACADOS (EDITABLE DESDE PANEL) -->
        <div class="bg-slate-950/90 border border-indigo-500/35 rounded-2xl p-4 sm:p-5 space-y-4">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <span class="font-black text-indigo-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <span>🎮</span> 3. Ofertas Editables con Sección Juegos (Títulos Destacados &amp; Agregar Ofertas)
              </span>
              <p class="text-[11px] text-slate-400 mt-0.5">Editá la cabecera de Ofertas de la sección Juegos (`/juegos`), activá ofertas personalizadas por título (con % y precio directo) y elegí los juegos y combos destacados del popup.</p>
            </div>
            <label class="flex items-center gap-2 text-slate-200 font-bold cursor-pointer shrink-0">
              <input v-model="campaignForm.gamingBfBannerEnabled" @change="campaignFormDirty = true" type="checkbox" class="accent-indigo-400">
              <span>Mostrar banner de Ofertas en Juegos</span>
            </label>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Título Banner Ofertas</label>
              <input v-model="campaignForm.gamingBfTitle" @input="campaignFormDirty = true" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-amber-300 font-black">
            </div>
            <div>
              <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Fecha Límite Contador (Opcional)</label>
              <input v-model="campaignForm.gamingBfEndDate" @input="campaignFormDirty = true" type="datetime-local" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-white font-mono">
            </div>
            <div>
              <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Texto Fijo en Reloj (Opcional)</label>
              <input v-model="campaignForm.gamingBfCountdownText" @input="campaignFormDirty = true" type="text" placeholder="Vacío = cuenta regresiva automática" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-slate-200">
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div class="md:col-span-2">
              <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Subtítulo / Promoción Juegos en Oferta</label>
              <input v-model="campaignForm.gamingBfSubtitle" @input="campaignFormDirty = true" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-slate-200">
            </div>
            <div>
              <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Texto Botón Filtro</label>
              <input v-model="campaignForm.gamingBfButtonLabel" @input="campaignFormDirty = true" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-amber-200 font-bold">
            </div>
          </div>

          <!-- Personalización de Stickers y Etiquetas de Ofertas -->
          <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Sticker Card Portada</label>
              <input v-model="campaignForm.gamingOfferCardTag" @input="campaignFormDirty = true" type="text" placeholder="OFERTA" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-amber-300 font-mono font-bold uppercase">
            </div>
            <div>
              <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Badge en Ficha de Juego</label>
              <input v-model="campaignForm.gamingOfferPillLabel" @input="campaignFormDirty = true" type="text" placeholder="EN OFERTA" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-amber-200 font-bold uppercase">
            </div>
            <div>
              <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Título Sección Destacados</label>
              <input v-model="campaignForm.gamingFeaturedSectionTitle" @input="campaignFormDirty = true" type="text" placeholder="⭐ Ofertas Destacadas" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-white font-bold">
            </div>
          </div>

          <!-- Buscador y Creador Rápido de Ofertas por Título -->
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
            <div class="space-y-2.5 bg-slate-900/70 p-3.5 rounded-2xl border border-slate-800">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-black text-amber-300 uppercase">🔍 Buscar &amp; Agregar Ofertas ({{ (adminStore.processedGamingProducts || []).length }})</span>
                <button type="button" @click="ensureGamesReadyForBfPanel" class="text-[10px] text-sky-300 hover:underline font-bold cursor-pointer">
                  Cargar catálogo completo
                </button>
              </div>
              <div class="grid grid-cols-3 gap-2 bg-slate-950/90 p-2 rounded-xl border border-amber-500/20">
                <div>
                  <label class="block text-[9px] font-bold text-slate-400 uppercase mb-0.5">% Descuento</label>
                  <input v-model.number="offerDraftPct" type="number" min="5" max="90" class="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-amber-300 font-mono text-[11px] font-bold outline-none">
                </div>
                <div>
                  <label class="block text-[9px] font-bold text-slate-400 uppercase mb-0.5">Precio Oferta $ (Opc.)</label>
                  <input v-model="offerDraftPrice" type="number" min="0" placeholder="Auto" class="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-emerald-300 font-mono text-[11px] font-bold outline-none">
                </div>
                <div>
                  <label class="block text-[9px] font-bold text-slate-400 uppercase mb-0.5">Etiqueta</label>
                  <input v-model="offerDraftBadge" type="text" placeholder="OFERTA" class="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-white font-mono text-[11px] uppercase outline-none">
                </div>
              </div>
              <input
                v-model="bfGameSearchQuery"
                @focus="ensureGamesReadyForBfPanel"
                type="text"
                placeholder="Buscar juego por título (ej: FC 26, GTA V, God of War, Spider-Man)..."
                class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white outline-none focus:border-amber-400"
              >
              <div class="max-h-56 overflow-y-auto custom-scrollbar space-y-1.5 pr-1">
                <div
                  v-for="g in bfMatchingGames"
                  :key="'bf-search-' + g.id"
                  class="flex items-center justify-between gap-2 bg-slate-950 p-2 rounded-xl border border-slate-800/80"
                >
                  <div class="flex items-center gap-2 min-w-0">
                    <img v-if="g.image" :src="g.image" alt="" class="w-8 h-10 object-cover rounded-lg bg-slate-900 shrink-0">
                    <div class="min-w-0">
                      <span class="text-white font-bold block truncate">{{ g.title }}</span>
                      <span class="text-[10px] font-mono text-slate-400">{{ g.platform }} · Prim ${{ Number(g.effectivePrimaryPrice || 0).toLocaleString('es-AR') }}</span>
                    </div>
                  </div>
                  <div class="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      @click="toggleGameBlackFridayFlagFromPanel(g)"
                      :class="['px-2 py-1 rounded-lg text-[10px] font-black border cursor-pointer', g.isBlackFriday ? 'bg-amber-400 text-slate-950 border-amber-300' : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-amber-400/50']"
                      title="Activar/quitar etiqueta de Oferta en el juego"
                    >
                      {{ g.isBlackFriday ? `🔥 Oferta -${g.offerPct || 35}%` : '+ Oferta' }}
                    </button>
                    <button
                      type="button"
                      @click="toggleBfFeaturedGame(g.id)"
                      :class="['px-2.5 py-1 rounded-lg text-[10px] font-black border cursor-pointer', (campaignForm.blackFridayFeaturedGameIds || []).includes(g.id) ? 'bg-emerald-500 text-slate-950 border-emerald-300' : 'bg-indigo-600/25 text-indigo-200 border-indigo-500/40 hover:bg-indigo-600 hover:text-white']"
                    >
                      {{ (campaignForm.blackFridayFeaturedGameIds || []).includes(g.id) ? '✓ Destacado' : '+ Destacar' }}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Títulos Seleccionados para Popup / Black Friday + Crear Combo por Títulos -->
            <div class="space-y-3 bg-slate-900/70 p-3.5 rounded-2xl border border-slate-800 flex flex-col justify-between">
              <div class="space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[11px] font-black text-emerald-300 uppercase">⭐ Títulos Destacados en Oferta ({{ bfSelectedFeaturedGames.length }})</span>
                  <button
                    v-if="bfSelectedFeaturedGames.length > 0"
                    type="button"
                    @click="createComboFromSelectedBfGames"
                    class="px-2.5 py-1 rounded-lg bg-gradient-to-r from-purple-500 to-pink-500 text-white font-black text-[10px] cursor-pointer shadow"
                    title="Arma un Combo oficial nuevo con estos títulos de juegos"
                  >
                    🎁 Armar Combo con Títulos
                  </button>
                </div>

                <div v-if="bfSelectedFeaturedGames.length > 0" class="space-y-1.5 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                  <div
                    v-for="(g, gIdx) in bfSelectedFeaturedGames"
                    :key="'bf-sel-' + g.id"
                    class="flex items-center justify-between gap-2 bg-slate-950 p-2 rounded-xl border border-emerald-500/30"
                  >
                    <span class="text-white font-bold truncate">{{ gIdx + 1 }}. {{ g.title }}</span>
                    <div class="flex items-center gap-1 shrink-0">
                      <button type="button" @click="moveBfFeaturedGame(gIdx, -1)" class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 hover:text-white cursor-pointer">▲</button>
                      <button type="button" @click="moveBfFeaturedGame(gIdx, 1)" class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 hover:text-white cursor-pointer">▼</button>
                      <button type="button" @click="toggleBfFeaturedGame(g.id)" class="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 hover:bg-rose-500 hover:text-white cursor-pointer">✕</button>
                    </div>
                  </div>
                </div>
                <p v-else class="text-[11px] text-slate-400 italic bg-slate-950/70 p-2.5 rounded-xl border border-dashed border-slate-800">
                  Si no elegís títulos manuales, se muestran automáticamente los primeros del catálogo gamer. Seleccioná títulos a la izquierda para fijar exactamente qué juegos salen destacados en Ofertas.
                </p>
              </div>

              <!-- Combos destacados para el Popup de Ofertas -->
              <div class="space-y-1.5 pt-2 border-t border-slate-800">
                <span class="text-[10px] font-black text-pink-300 uppercase block">🎁 Combos Destacados en Popup de Ofertas (Opcional):</span>
                <div class="flex flex-wrap gap-1 max-h-24 overflow-y-auto custom-scrollbar">
                  <button
                    v-for="pkg in (adminStore.computedPackages || adminStore.packages || []).filter(p => p.active)"
                    :key="'bf-pkg-' + pkg.id"
                    type="button"
                    @click="toggleBfFeaturedCombo(pkg.id)"
                    :class="[
                      'px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer transition',
                      (campaignForm.blackFridayFeaturedComboIds || []).includes(pkg.id)
                        ? 'bg-pink-500 text-white border-pink-300'
                        : 'bg-slate-950 text-slate-300 border-slate-700 hover:text-white'
                    ]"
                  >
                    {{ pkg.title }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <button type="button" @click="saveCampaignBanner" class="w-full py-3 rounded-2xl bg-gradient-to-r from-amber-400 via-orange-500 to-pink-500 hover:brightness-110 text-slate-950 font-black text-xs sm:text-sm cursor-pointer shadow-lg shadow-amber-500/20">
          💾 Guardar Texto de Promoción, Cinta Superior y Sincronizar en Tienda
        </button>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
      <!-- Banner Superior Storefront & Políticas -->
      <div class="bg-[#020617] border border-sky-500/30 rounded-3xl p-5 space-y-4">
        <h3 class="text-base font-black text-white">📢 Banner Activo en Portada &amp; Regla Anti-Acumulación</h3>
        <label class="flex items-center gap-2 text-slate-200 font-bold cursor-pointer">
          <input v-model="campaignForm.bannerEnabled" type="checkbox" class="accent-sky-400">
          <span>Mostrar barra promocional en tienda para todos los clientes</span>
        </label>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="text-[10px] text-slate-400 block">Etiqueta</label>
            <input v-model="campaignForm.bannerBadge" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-amber-300 font-bold outline-none">
          </div>
          <div>
            <label class="text-[10px] text-slate-400 block">Tope Descuento Combinado (%)</label>
            <input v-model.number="campaignForm.maxCombinedDiscountPct" type="number" min="5" max="70" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-white font-mono outline-none">
          </div>
        </div>
        <div>
          <label class="text-[10px] text-slate-400 block">Mensaje del Banner</label>
          <input v-model="campaignForm.bannerText" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-white outline-none">
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="text-[10px] text-slate-400 block">Texto Botón CTA</label>
            <input v-model="campaignForm.bannerCtaLabel" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-white outline-none">
          </div>
          <div>
            <label class="text-[10px] text-slate-400 block">Destino del Botón</label>
            <select v-model="campaignForm.bannerCtaTarget" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-white outline-none">
              <option value="giveaways">Ir a Sorteos y Beneficios</option>
              <option value="gaming">Ir a Juegos Digitales</option>
              <option value="packages">Ir a Combos</option>
              <option value="apply_highlight">Aplicar Cupón Destacado</option>
            </select>
          </div>
        </div>
        <button type="button" @click="saveCampaignBanner" class="w-full py-2.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-black cursor-pointer">
          💾 Guardar y Sincronizar Banner en Tienda
        </button>
      </div>

      <!-- Generador Multi-Red & Placa con Cupón -->
      <div class="bg-[#020617] border border-pink-500/30 rounded-3xl p-5 space-y-3">
        <div class="flex justify-between items-center">
          <h3 class="text-base font-black text-white">📱 Generador Viral Multi-Red &amp; Placa Pro</h3>
          <button type="button" @click="triggerCampaignPlaque" class="px-3 py-1.5 rounded-xl bg-indigo-500/20 hover:bg-indigo-500 text-indigo-200 hover:text-white border border-indigo-400/40 font-black cursor-pointer">
            📤 Abrir Placa con Logo
          </button>
        </div>

        <div class="grid grid-cols-2 gap-2">
          <select v-model="socialBuilder.channel" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-white font-bold">
            <option value="whatsapp">WhatsApp</option>
            <option value="instagram">Instagram / Reels</option>
            <option value="tiktok">TikTok</option>
            <option value="telegram">Telegram Canal</option>
          </select>
          <select v-model="socialBuilder.targetType" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-white">
            <option value="games">Enlace a Juegos Digitales</option>
            <option value="combos">Enlace a Combos</option>
            <option value="giveaway">Enlace a Sorteo Activo</option>
            <option value="store">Portada Oficial</option>
          </select>
        </div>

        <div class="grid grid-cols-2 gap-2">
          <select v-model="socialBuilder.promoSource" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-amber-300 font-mono">
            <option value="NONE">Sin código adjunto</option>
            <option v-for="du in adminStore.activeDiscountUsers" :key="du.id" :value="`DUSER:${du.id}`">
              Embajador: {{ du.code }} ({{ du.name }})
            </option>
            <option v-for="c in (adminStore.promoCodes || []).filter(x => x.active !== false)" :key="c.code" :value="`COUPON:${c.code}`">
              Cupón: {{ c.code }}
            </option>
          </select>
          <select v-model="socialBuilder.resellerId" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-sky-300">
            <option value="DIRECT">Atribución Directa</option>
            <option v-for="r in adminStore.resellers" :key="r.id" :value="r.id">Revendedor: {{ r.storeName || r.name }}</option>
          </select>
        </div>

        <input v-model="socialBuilder.headline" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-white font-bold" placeholder="Titular de campaña">
        <textarea :value="socialGeneratedText" readonly rows="7" class="w-full bg-slate-950 border border-slate-800 rounded-2xl p-3 text-slate-200 font-mono outline-none resize-none custom-scrollbar"></textarea>
        <button type="button" @click="copySocialCopy" class="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black cursor-pointer">
          📋 Copiar Copy + Link con Atribución
        </button>
      </div>
      </div>
    </div>

    <!-- ============================================================== -->
    <!-- SUB-TAB 4: CUPONES PROMOCIONALES GLOBALES                      -->
    <!-- ============================================================== -->
    <div v-else-if="subTab === 'coupons'" class="bg-[#020617] border border-indigo-500/30 rounded-3xl p-5 space-y-4 text-xs">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-800 pb-3">
        <div>
          <h3 class="text-base font-black text-white">🎟️ Cupones Globales de Campaña</h3>
          <p class="text-[11px] text-slate-400">Cupones de campaña para clientes y promociones activas.</p>
        </div>
        <div class="flex items-center gap-2">
          <button
            type="button"
            @click="ensureBienvenidoCoupon"
            class="px-3 py-1.5 rounded-xl bg-indigo-600/30 hover:bg-indigo-600 text-indigo-200 hover:text-white border border-indigo-500/40 font-bold text-xs transition cursor-pointer"
          >
            ⚡ Activar BIENVENIDO 10%
          </button>
          <button
            type="button"
            @click="resetCouponsToDefault"
            class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs border border-slate-700 transition cursor-pointer"
            title="Reiniciar cupones a los oficiales por defecto"
          >
            🔄 Reiniciar Cupones
          </button>
        </div>
      </div>

      <!-- Pastilla destacada cupón oficial BIENVENIDO 10% -->
      <div class="bg-indigo-950/40 p-3 rounded-2xl border border-indigo-500/40 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
        <div class="flex items-center gap-2.5">
          <span class="text-lg">🎟️</span>
          <div>
            <div class="flex items-center gap-2">
              <strong class="font-mono text-amber-300 font-black text-sm">BIENVENIDO</strong>
              <span class="text-[9px] uppercase font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded">
                ACTIVO PARA NUEVOS USUARIOS
              </span>
            </div>
            <p class="text-[11px] text-slate-300 mt-0.5">10% OFF en toda la tienda (Aplica en Streaming, Videojuegos y Combos para nuevos clientes).</p>
          </div>
        </div>
        <button
          type="button"
          @click="ensureBienvenidoCoupon"
          class="bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px] px-3 py-1.5 rounded-xl cursor-pointer shrink-0"
        >
          Garantizar Activo
        </button>
      </div>
      <form @submit.prevent="createGlobalCoupon" class="grid grid-cols-2 sm:grid-cols-6 gap-2">
        <input v-model="globalCouponForm.code" type="text" required placeholder="CÓDIGO" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-amber-300 font-mono uppercase">
        <select v-model="globalCouponForm.type" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-white">
          <option value="percent">% OFF</option>
          <option value="fixed">$ ARS</option>
        </select>
        <input v-model.number="globalCouponForm.value" type="number" min="1" placeholder="Valor" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-white font-mono">
        <select v-model="globalCouponForm.scope" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-white">
          <option value="all">Toda la tienda</option>
          <option value="gaming">Solo Juegos</option>
          <option value="streaming">Solo Streaming</option>
          <option value="packages">Solo Combos</option>
          <option value="physical">Solo Físicos</option>
        </select>
        <input v-model="globalCouponForm.expiresAt" type="date" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-white" title="Fecha vencimiento">
        <button type="submit" class="bg-indigo-600 hover:bg-indigo-500 text-white font-black rounded-xl px-3 py-2 cursor-pointer">➕ Crear Cupón</button>
      </form>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div v-for="c in adminStore.promoCodes" :key="c.code" class="bg-slate-950 border border-slate-800 rounded-2xl p-3 flex items-center justify-between">
          <div>
            <strong class="font-mono text-amber-300 text-sm">{{ c.code }}</strong>
            <span class="text-slate-400 ml-2">{{ c.uses || 0 }}/{{ c.maxUses || '∞' }} usos · {{ c.scope }}</span>
            <p class="text-[11px] text-slate-400">{{ c.description }} {{ c.expiresAt ? `· Vence ${c.expiresAt}` : '' }}</p>
          </div>
          <div class="flex gap-1.5">
            <button type="button" @click="adminStore.togglePromoCode(c.code)" class="px-2 py-1 rounded bg-slate-800 text-amber-300 cursor-pointer">{{ c.active !== false ? '⏸️' : '▶️' }}</button>
            <button type="button" @click="adminStore.deletePromoCode(c.code)" class="px-2 py-1 rounded bg-rose-500/20 text-rose-300 cursor-pointer">🗑️</button>
          </div>
        </div>
      </div>
    </div>

    <!-- ============================================================== -->
    <!-- SUB-TAB 5: MÉTRICAS Y LOG DE CRÉDITOS                          -->
    <!-- ============================================================== -->
    <div v-else-if="subTab === 'analytics'" class="bg-[#020617] border border-emerald-500/30 rounded-3xl p-5 space-y-4 text-xs">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-800 pb-3">
        <div>
          <h3 class="text-base font-black text-white">📊 Métricas &amp; Créditos ({{ (adminStore.discountCreditsLog || []).length }})</h3>
          <p class="text-xs text-slate-400">Atribución, ventas con descuento y saldo de créditos de embajadores.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <input 
            v-model="creditsSearchQuery"
            type="text" 
            placeholder="🔍 Filtrar por nombre o código..."
            class="bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white placeholder:text-slate-500 outline-none w-52 sm:w-60"
          />
          <button
            type="button"
            @click="handleResetCreditsAndMetrics"
            class="px-3 py-1.5 rounded-xl bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/40 font-bold text-xs transition cursor-pointer"
            title="Reiniciar historial de movimientos y créditos"
          >
            🔄 Reiniciar Métricas &amp; Créditos
          </button>
        </div>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
        <div class="bg-slate-950 p-3 rounded-2xl border border-slate-800">
          <span class="text-[10px] text-slate-400 block">Órdenes c/ Promo</span>
          <strong class="text-xl text-white font-mono">{{ adminStore.marketingMetrics.promoOrdersCount }}</strong>
        </div>
        <div class="bg-slate-950 p-3 rounded-2xl border border-slate-800">
          <span class="text-[10px] text-slate-400 block">Ahorro Otorgado</span>
          <strong class="text-xl text-amber-300 font-mono">${{ adminStore.marketingMetrics.totalDiscountsGiven.toLocaleString() }}</strong>
        </div>
        <div class="bg-slate-950 p-3 rounded-2xl border border-slate-800">
          <span class="text-[10px] text-slate-400 block">Crédito Pendiente</span>
          <strong class="text-xl text-sky-300 font-mono">${{ adminStore.marketingMetrics.totalPendingRewards.toLocaleString() }}</strong>
        </div>
        <div class="bg-slate-950 p-3 rounded-2xl border border-slate-800">
          <span class="text-[10px] text-slate-400 block">Crédito Disponible Total</span>
          <strong class="text-xl text-emerald-300 font-mono">${{ adminStore.marketingMetrics.totalCreditBalance.toLocaleString() }}</strong>
        </div>
      </div>

      <h4 class="font-black text-white">📜 Movimientos de Atribución y Créditos de Usuarios Descuento</h4>
      <!-- AJUSTE DIRECTO POR NOMBRE DE USUARIO REGISTRADO -->
      <div class="bg-slate-950/80 p-4 rounded-2xl border border-slate-800 space-y-3">
        <div class="flex items-center justify-between">
          <strong class="text-white text-xs flex items-center gap-1.5">
            <span>⚡</span>
            <span>Ajustar Crédito por Nombre de Usuario Registrado:</span>
          </strong>
          <span class="text-[11px] text-slate-400">Aplica bonificaciones o deducciones de saldo directo</span>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <select v-model="creditAdjustForm.userId" class="sm:col-span-2 bg-slate-900 border border-slate-700 rounded-xl p-2 text-sky-300 outline-none">
            <option value="">-- Seleccionar Usuario Registrado del Directorio --</option>
            <option v-for="u in adminStore.registeredUsers" :key="u.id || u.clientNumber" :value="u.id || u.clientNumber">
              {{ u.name }} ({{ u.phone }})
            </option>
          </select>

          <div class="flex gap-1.5">
            <select v-model="creditAdjustForm.type" class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-white outline-none w-24">
              <option value="add">+ Sumar</option>
              <option value="subtract">- Restar</option>
            </select>
            <input v-model.number="creditAdjustForm.amount" type="number" min="1" step="100" placeholder="$ ARS" class="flex-1 bg-slate-900 border border-slate-700 rounded-xl p-2 text-white font-mono outline-none">
          </div>

          <button
            type="button"
            @click="applyCreditAdjustmentByRegisteredUser"
            class="bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl px-3 py-2 cursor-pointer transition flex items-center justify-center gap-1"
          >
            <span>💾</span>
            <span>Aplicar Crédito</span>
          </button>
        </div>
      </div>

      <div class="flex justify-between items-center pt-2">
        <span class="text-slate-400 font-mono text-[11px]">{{ filteredCreditsLog.length }} registros filtrados</span>
      </div>

      <div v-if="!filteredCreditsLog.length" class="text-center py-8 text-slate-500">Sin movimientos registrados aún.</div>
      <div v-else class="space-y-2 max-h-80 overflow-y-auto custom-scrollbar">
        <div v-for="l in filteredCreditsLog" :key="l.id" class="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2">
          <div>
            <strong class="text-amber-300 font-mono">{{ l.code }}</strong>
            <span class="text-white font-bold ml-2">{{ l.userName }}</span>
            <span class="text-slate-400 ml-2">· {{ l.note }}</span>
          </div>
          <div class="text-right font-mono shrink-0">
            <span :class="['font-black', l.amount >= 0 ? 'text-emerald-300' : 'text-sky-300']">
              {{ l.amount >= 0 ? `+${Number(l.amount).toLocaleString()}` : `-${Math.abs(Number(l.amount)).toLocaleString()}` }}
            </span>
            <span class="ml-2 px-2 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">{{ l.status }}</span>
          </div>
        </div>
      </div>

      <!-- SECCIÓN DE MÉTRICAS DE CLICS Y CONVERSIÓN EN TIEMPO REAL -->
      <div class="pt-4 border-t border-slate-800/80 space-y-3">
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <div>
            <h4 class="text-sm font-black text-white flex items-center gap-1.5">
              <span>🖱️</span>
              <span>Rastreo de Clics, Tráfico y Canales de Conversión ({{ (adminStore.marketingClicks || []).length }})</span>
            </h4>
            <p class="text-[11px] text-slate-400">Clics registrados en placas compartidas, enlaces de WhatsApp, redes y visitas referidas.</p>
          </div>
          <div class="flex items-center gap-2">
            <button
              type="button"
              @click="exportClicksCsv"
              class="px-2.5 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/30 font-bold text-xs flex items-center gap-1 cursor-pointer transition"
            >
              <span>📥 Exportar CSV</span>
            </button>
            <button
              type="button"
              @click="clearClicksHistory"
              class="px-2.5 py-1 rounded-xl bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-700 font-bold text-xs cursor-pointer transition"
            >
              <span>🗑️</span>
            </button>
          </div>
        </div>

        <!-- KPI Clics -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
          <div class="bg-slate-950 p-2.5 rounded-xl border border-slate-800">
            <span class="text-[10px] text-slate-400 block font-bold uppercase">Total Clics</span>
            <strong class="text-lg text-white font-mono font-black">{{ (adminStore.marketingClicks || []).length }}</strong>
          </div>
          <div class="bg-slate-950 p-2.5 rounded-xl border border-slate-800">
            <span class="text-[10px] text-slate-400 block font-bold uppercase">WhatsApp</span>
            <strong class="text-lg text-emerald-300 font-mono font-black">{{ clicksByChannelStats['whatsapp'] || 0 }}</strong>
          </div>
          <div class="bg-slate-950 p-2.5 rounded-xl border border-slate-800">
            <span class="text-[10px] text-slate-400 block font-bold uppercase">Instagram / X</span>
            <strong class="text-lg text-pink-300 font-mono font-black">{{ (clicksByChannelStats['instagram'] || 0) + (clicksByChannelStats['twitter'] || 0) }}</strong>
          </div>
          <div class="bg-slate-950 p-2.5 rounded-xl border border-slate-800">
            <span class="text-[10px] text-slate-400 block font-bold uppercase">Conversión Est.</span>
            <strong class="text-lg text-amber-300 font-mono font-black">
              {{ (adminStore.marketingClicks || []).length > 0 ? ((adminStore.marketingMetrics.promoOrdersCount / (adminStore.marketingClicks || []).length) * 100).toFixed(1) + '%' : '0.0%' }}
            </strong>
          </div>
        </div>

        <!-- Filtros y Buscador de Clics -->
        <div class="flex flex-col sm:flex-row gap-2 pt-1">
          <div class="flex items-center gap-1 overflow-x-auto custom-scrollbar py-0.5">
            <button
              v-for="ch in ['all', 'whatsapp', 'telegram', 'instagram', 'facebook', 'twitter', 'direct']"
              :key="ch"
              type="button"
              @click="clicksChannelFilter = ch"
              :class="[
                'px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase shrink-0 cursor-pointer transition',
                clicksChannelFilter === ch ? 'bg-sky-500 text-slate-950 font-black' : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
              ]"
            >
              {{ ch }}
            </button>
          </div>
          <input
            v-model="clicksSearch"
            type="text"
            placeholder="🔍 Filtrar por destino, producto o distribuidor..."
            class="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white placeholder:text-slate-500 outline-none"
          />
        </div>

        <!-- Lista de Clics -->
        <div v-if="!filteredClicks.length" class="text-center py-4 text-slate-500 text-xs">
          No hay clics registrados bajo este filtro todavía.
        </div>
        <div v-else class="space-y-1.5 max-h-56 overflow-y-auto custom-scrollbar">
          <div
            v-for="c in filteredClicks.slice(0, 50)"
            :key="c.id"
            class="flex items-center justify-between text-[11px] bg-slate-950 p-2 rounded-xl border border-slate-800"
          >
            <div class="flex items-center gap-2 truncate">
              <span class="px-2 py-0.5 rounded text-[9px] font-black uppercase font-mono bg-sky-500/15 text-sky-300 border border-sky-400/30 shrink-0">
                {{ c.channel }}
              </span>
              <strong class="text-white truncate">{{ c.targetId || c.type }}</strong>
              <span class="text-slate-400 font-mono text-[10px]">Ref: {{ c.ref }}</span>
              <span v-if="c.promoCode" class="text-amber-300 font-mono text-[10px]">🎟️ {{ c.promoCode }}</span>
            </div>
            <span class="text-slate-500 font-mono text-[10px] shrink-0 ml-2">{{ c.createdAt }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- ============================================================== -->
    <!-- SUB-TAB 6: ESTUDIO AUTOMÁTICO DE REELS, TIKTOK & ESTADOS 9:16  -->
    <!-- ============================================================== -->
    <div v-else-if="subTab === 'reels_studio'" class="space-y-6 animate-in fade-in">
      <div class="bg-gradient-to-r from-pink-950/40 via-purple-950/30 to-slate-900 p-6 rounded-3xl border border-pink-500/30 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <span class="text-xs font-bold uppercase tracking-wider bg-pink-500/20 text-pink-300 border border-pink-500/30 px-2.5 py-0.5 rounded-full">
            🎬 Generador de Contenido Vertical 9:16
          </span>
          <h3 class="text-2xl font-black text-white mt-1">Estudio de Reels, TikTok &amp; Estados de WhatsApp</h3>
          <p class="text-xs text-slate-300 mt-1 max-w-2xl">
            Genera automáticamente videos animados suaves de 5 segundos a 30 FPS o imágenes Ultra HD 9:16 con portadas oficiales, precios y cupones de StreamePro, listos para descargar o publicar en redes.
          </p>
        </div>

        <button
          type="button"
          @click="openAdminReelsStudio(null)"
          class="bg-gradient-to-r from-pink-500 via-purple-600 to-indigo-600 hover:from-pink-400 hover:to-indigo-500 text-white font-black text-xs sm:text-sm px-6 py-3.5 rounded-2xl shadow-xl shadow-pink-500/25 flex items-center gap-2 cursor-pointer shrink-0 active:scale-95 transition"
        >
          <span>🎬</span>
          <span>Abrir Estudio Completo 9:16</span>
        </button>
      </div>

      <!-- ACCESOS RÁPIDOS POR CATEGORÍA PARA EL ADMIN -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="bg-slate-950 p-5 rounded-2xl border border-slate-800 hover:border-pink-500/40 transition space-y-3 flex flex-col justify-between">
          <div class="space-y-1">
            <span class="text-2xl">🎬</span>
            <h4 class="font-bold text-white text-sm">Streaming Oficial</h4>
            <p class="text-xs text-slate-400">Reels verticales para Max, Disney+, Spotify con cuentas privadas 4K y PIN exclusivo.</p>
          </div>
          <button
            type="button"
            @click="openAdminReelsStudio({ platform: 'Max' })"
            class="w-full py-2 px-3 rounded-xl bg-pink-600/20 hover:bg-pink-600 text-pink-300 hover:text-white border border-pink-500/30 text-xs font-bold transition cursor-pointer"
          >
            Crear Reel Streaming
          </button>
        </div>

        <div class="bg-slate-950 p-5 rounded-2xl border border-slate-800 hover:border-indigo-500/40 transition space-y-3 flex flex-col justify-between">
          <div class="space-y-1">
            <span class="text-2xl">🎮</span>
            <h4 class="font-bold text-white text-sm">Videojuegos Digitales PS5/PS4</h4>
            <p class="text-xs text-slate-400">Placas 9:16 de FC 25, GTA V, God of War con portadas oficiales de PS Store.</p>
          </div>
          <button
            type="button"
            @click="openAdminReelsStudio({ itemType: 'gaming' })"
            class="w-full py-2 px-3 rounded-xl bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/30 text-xs font-bold transition cursor-pointer"
          >
            Crear Reel Gaming
          </button>
        </div>

        <div class="bg-slate-950 p-5 rounded-2xl border border-slate-800 hover:border-fuchsia-500/40 transition space-y-3 flex flex-col justify-between">
          <div class="space-y-1">
            <span class="text-2xl">🎉</span>
            <h4 class="font-bold text-white text-sm">Sorteos Oficiales Activos</h4>
            <p class="text-xs text-slate-400">Videos y estados para promocionar el sorteo en curso y atraer cientos de nuevos registros.</p>
          </div>
          <button
            type="button"
            @click="openAdminReelsStudio({ prizeTitle: 'Cuenta Anual' })"
            class="w-full py-2 px-3 rounded-xl bg-fuchsia-600/20 hover:bg-fuchsia-600 text-fuchsia-300 hover:text-white border border-fuchsia-500/30 text-xs font-bold transition cursor-pointer"
          >
            Crear Reel Sorteo
          </button>
        </div>

        <div class="bg-slate-950 p-5 rounded-2xl border border-slate-800 hover:border-purple-500/40 transition space-y-3 flex flex-col justify-between">
          <div class="space-y-1">
            <span class="text-2xl">🎁</span>
            <h4 class="font-bold text-white text-sm">Combos &amp; Paquetes VIP</h4>
            <p class="text-xs text-slate-400">Reels comparativos mostrando el super ahorro al comprar combos múltiples.</p>
          </div>
          <button
            type="button"
            @click="openAdminReelsStudio((adminStore.computedPackages || adminStore.packages || []).find(p => p.active) || { services: [] })"
            class="w-full py-2 px-3 rounded-xl bg-purple-600/20 hover:bg-purple-600 text-purple-300 hover:text-white border border-purple-500/30 text-xs font-bold transition cursor-pointer"
          >
            Crear Reel Combo
          </button>
        </div>
      </div>
    </div>

    <!-- ============================================================== -->
    <!-- SUB-TAB 7: HERRAMIENTAS PARA BUSCADORES (SEO & GOOGLE)         -->
    <!-- ============================================================== -->
    <div v-else-if="subTab === 'seo_tools'" class="bg-[#020617] border border-cyan-500/30 rounded-3xl p-5 sm:p-6 space-y-5 text-xs animate-in fade-in">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-800 pb-3">
        <div>
          <span class="text-[10px] font-black uppercase tracking-wider bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 px-2 py-0.5 rounded-full">
            Posicionamiento en Google &amp; Búsqueda
          </span>
          <h3 class="text-lg font-black text-white mt-1">🔍 Herramientas para Buscadores (Google SEO &amp; Rich Snippets)</h3>
          <p class="text-[11px] text-slate-400">Optimiza títulos, descripciones, microdatos Schema.org, sitemap y robots para máxima visibilidad.</p>
        </div>
        <button
          type="button"
          @click="saveSeoSettings"
          class="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-black text-xs shadow-lg transition cursor-pointer shrink-0"
        >
          💾 Guardar Configuración SEO
        </button>
      </div>

      <!-- VISTA PREVIA AUTÉNTICA DE GOOGLE SERP (MOCKUP EN VIVO) -->
      <div class="bg-slate-950 p-4 sm:p-5 rounded-2xl border border-slate-800 space-y-2">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-black uppercase text-cyan-400 flex items-center gap-1.5">
            <span>🌐</span>
            <span>Vista Previa de tu Resultado en Google (SERP Preview)</span>
          </span>
          <span class="text-[10px] text-slate-500 font-mono">Google Search Desktop &amp; Mobile</span>
        </div>

        <!-- Tarjeta Google Estilo Real -->
        <div class="bg-white rounded-xl p-4 text-slate-900 shadow-md space-y-1 max-w-xl">
          <div class="flex items-center gap-2 text-xs text-slate-600">
            <span class="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center text-[9px] font-black">S</span>
            <div class="leading-none">
              <span class="text-[12px] font-medium text-slate-800 block">StreamePro Argentina</span>
              <span class="text-[11px] text-slate-500 block truncate font-mono">{{ seoForm.canonicalUrl }}</span>
            </div>
          </div>
          <h4 class="text-base text-[#1a0dab] hover:underline font-medium cursor-pointer leading-tight pt-1">
            {{ seoForm.siteTitle }}
          </h4>
          <div class="flex items-center gap-1 text-[11px] text-amber-600 font-medium pt-0.5">
            <span>★★★★★</span>
            <span class="text-slate-600 font-normal">Calificación: 4.9 · ‎1.240 opiniones · ‎Precios en $ ARS</span>
          </div>
          <p class="text-xs text-[#4d5156] leading-relaxed pt-0.5 line-clamp-2">
            {{ seoForm.metaDescription }}
          </p>
        </div>
      </div>

      <!-- Formulario de Meta Tags & Palabras Clave -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div class="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-3">
          <div class="flex justify-between items-center">
            <label class="text-[11px] font-bold text-white uppercase">Meta Título (Google Title Tag)</label>
            <span :class="['text-[10px] font-mono font-bold', seoForm.siteTitle.length > 65 ? 'text-amber-400' : 'text-emerald-400']">
              {{ seoForm.siteTitle.length }}/65 caracteres
            </span>
          </div>
          <input
            v-model="seoForm.siteTitle"
            type="text"
            class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs text-white font-bold outline-none focus:border-cyan-400 transition"
          />

          <div class="flex justify-between items-center pt-1">
            <label class="text-[11px] font-bold text-white uppercase">Meta Descripción (Snippet)</label>
            <span :class="['text-[10px] font-mono font-bold', seoForm.metaDescription.length > 160 ? 'text-amber-400' : 'text-emerald-400']">
              {{ seoForm.metaDescription.length }}/160 caracteres
            </span>
          </div>
          <textarea
            v-model="seoForm.metaDescription"
            rows="3"
            class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs text-slate-200 outline-none focus:border-cyan-400 transition leading-relaxed"
          ></textarea>

          <label class="text-[11px] font-bold text-white uppercase block pt-1">Palabras Clave (Keywords)</label>
          <input
            v-model="seoForm.keywords"
            type="text"
            class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs text-slate-300 font-mono outline-none focus:border-cyan-400 transition"
          />
        </div>

        <div class="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-3">
          <label class="text-[11px] font-bold text-white uppercase block">URL Canónica Oficial</label>
          <input
            v-model="seoForm.canonicalUrl"
            type="text"
            class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs text-cyan-300 font-mono outline-none"
          />

          <label class="text-[11px] font-bold text-white uppercase block pt-1">Imagen OpenGraph para Redes &amp; Google (og:image)</label>
          <input
            v-model="seoForm.ogImage"
            type="text"
            class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs text-slate-300 font-mono outline-none"
          />

          <div class="p-3 rounded-xl bg-slate-900/90 border border-white/5 space-y-2 text-[11px] text-slate-400">
            <strong class="text-white block">💡 Recomendaciones Oficiales para Buscadores:</strong>
            <p>• Incluye tu ubicación clave ("Argentina") y las categorías clave ("Streaming 4K", "Juegos PS5").</p>
            <p>• La meta descripción óptima debe tener entre 140 y 160 caracteres para no truncarse en móviles.</p>
            <p>• El JSON-LD estructurado de abajo le otorga a Google tus estrellas ⭐ de calificación y precios.</p>
          </div>
        </div>
      </div>

      <!-- MICRODATOS SCHEMA.ORG & SITEMAP / ROBOTS -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
        <!-- Schema.org JSON-LD -->
        <div class="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-2">
          <div class="flex items-center justify-between">
            <strong class="text-white text-xs">📜 Schema.org JSON-LD (Microdatos Google)</strong>
            <div class="flex gap-1.5">
              <button
                type="button"
                @click="copySchemaJson"
                class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 text-[10px] font-bold cursor-pointer transition"
              >
                📋 Copiar
              </button>
              <button
                type="button"
                @click="downloadSchemaJson"
                class="px-2.5 py-1 rounded-lg bg-sky-600/30 hover:bg-sky-600 text-sky-200 text-[10px] font-bold cursor-pointer transition border border-sky-500/30"
              >
                📥 Descargar .json
              </button>
            </div>
          </div>
          <pre class="bg-slate-900 p-2.5 rounded-xl font-mono text-[10px] text-emerald-300 overflow-x-auto max-h-48 custom-scrollbar border border-white/5">{{ schemaJsonLd }}</pre>
        </div>

        <!-- Sitemap.xml y Robots.txt -->
        <div class="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-2">
          <div class="flex items-center justify-between">
            <strong class="text-white text-xs">🗺️ Sitemap.xml &amp; Robots.txt Dinámicos</strong>
            <div class="flex flex-wrap gap-1.5">
              <button
                type="button"
                @click="copySitemap"
                class="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-bold cursor-pointer transition"
              >
                Copiar Sitemap
              </button>
              <button
                type="button"
                @click="downloadSitemap"
                class="px-2 py-1 rounded-lg bg-cyan-600/30 hover:bg-cyan-600 text-cyan-200 text-[10px] font-bold cursor-pointer transition border border-cyan-500/30"
              >
                📥 .xml
              </button>
              <button
                type="button"
                @click="copyRobots"
                class="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-bold cursor-pointer transition"
              >
                Copiar Robots
              </button>
              <button
                type="button"
                @click="downloadRobots"
                class="px-2 py-1 rounded-lg bg-emerald-600/30 hover:bg-emerald-600 text-emerald-200 text-[10px] font-bold cursor-pointer transition border border-emerald-500/30"
              >
                📥 .txt
              </button>
            </div>
          </div>
          <pre class="bg-slate-900 p-2.5 rounded-xl font-mono text-[10px] text-sky-300 overflow-x-auto max-h-48 custom-scrollbar border border-white/5">{{ sitemapXml }}</pre>
        </div>
      </div>
    </div>

    <!-- ============================================================== -->
    <!-- SUB-TAB 8: HERRAMIENTAS PARA INCORPORAR SOCIOS / DISTRIBUIDORES-->
    <!-- ============================================================== -->
    <div v-else-if="subTab === 'partners'" class="bg-[#020617] border border-amber-500/30 rounded-3xl p-5 sm:p-6 space-y-5 text-xs animate-in fade-in">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-800 pb-3">
        <div>
          <span class="text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-full">
            Crecimiento &amp; Red de Socios
          </span>
          <h3 class="text-lg font-black text-white mt-1">🤝 Centro de Reclutamiento e Incorporación de Distribuidores</h3>
          <p class="text-[11px] text-slate-400">Atrae socios, calcula márgenes de rentabilidad, aprueba solicitudes y envía kits de bienvenida automáticos.</p>
        </div>
        <button
          type="button"
          @click="sendPartnerWhatsApp"
          class="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs shadow-lg transition cursor-pointer flex items-center gap-1.5 shrink-0"
        >
          <span>💬</span>
          <span>Compartir Propuesta a Socios</span>
        </button>
      </div>

      <!-- SOLICITUDES DE SOCIOS PENDIENTES DE APROBACIÓN -->
      <div v-if="adminStore.pendingResellerApplications?.length > 0" class="bg-amber-950/20 border border-amber-500/40 rounded-2xl p-4 space-y-3">
        <div class="flex items-center justify-between">
          <strong class="text-amber-300 text-xs font-black flex items-center gap-1.5">
            <span>📩</span>
            <span>Postulaciones Pendientes de Nuevos Socios ({{ adminStore.pendingResellerApplications.length }}):</span>
          </strong>
          <span class="text-[10px] text-slate-400 font-mono">1 Clic para Aprobar y Enviar Credenciales</span>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div
            v-for="app in adminStore.pendingResellerApplications"
            :key="app.id"
            class="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-2"
          >
            <div class="flex justify-between items-start">
              <div>
                <strong class="text-white text-sm block">{{ app.fullName }}</strong>
                <span class="text-sky-400 font-mono text-[11px] block">{{ app.whatsapp }} ({{ app.city || 'Argentina' }})</span>
                <span class="text-slate-400 text-[10px]">{{ app.storeName ? ('Tienda: ' + app.storeName) : 'Sin nombre de tienda' }}</span>
              </div>
              <span class="text-[9px] font-mono bg-slate-900 border border-white/10 px-2 py-0.5 rounded text-amber-300">
                #{{ app.id }}
              </span>
            </div>

            <div class="flex gap-2 pt-1">
              <button
                type="button"
                @click="approveResellerApp(app)"
                class="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black cursor-pointer shadow transition"
              >
                ✅ Aprobar y Crear Distribuidor
              </button>
              <button
                type="button"
                @click="rejectResellerApp(app)"
                class="px-3 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white font-bold cursor-pointer transition"
              >
                ✕
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- SIMULADOR INTERACTIVO DE GANANCIAS PARA FUTUROS SOCIOS -->
      <div class="bg-gradient-to-r from-amber-950/30 via-slate-950 to-slate-950 p-5 rounded-2xl border border-amber-500/40 space-y-4">
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <div>
            <h4 class="text-sm font-black text-amber-300 flex items-center gap-1.5">
              <span>💰</span>
              <span>Simulador / Calculadora de Ganancia para Atraer Distribuidores</span>
            </h4>
            <p class="text-[11px] text-slate-400">Demuestra al postulante cuánto puede generar al día y al mes vendiendo en su ciudad.</p>
          </div>
          <button
            type="button"
            @click="copyPartnerInvite"
            class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/30 font-bold text-xs flex items-center gap-1 cursor-pointer transition"
          >
            <span>📋 Copiar Propuesta</span>
          </button>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label class="text-[10px] text-slate-400 block mb-1">Cuentas vendidas por día</label>
            <input
              v-model.number="partnerCalculator.salesPerDay"
              type="number"
              min="1"
              max="50"
              class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-white font-mono text-center font-bold"
            />
          </div>
          <div>
            <label class="text-[10px] text-slate-400 block mb-1">Ticket Promedio Venta (ARS)</label>
            <input
              v-model.number="partnerCalculator.avgTicket"
              type="number"
              min="1000"
              step="500"
              class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-white font-mono text-center font-bold"
            />
          </div>
          <div>
            <label class="text-[10px] text-slate-400 block mb-1">Margen Mayorista (%)</label>
            <input
              v-model.number="partnerCalculator.marginPct"
              type="number"
              min="10"
              max="60"
              class="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-white font-mono text-center font-bold"
            />
          </div>
        </div>

        <!-- Resultados Proyectados -->
        <div class="grid grid-cols-2 gap-3 pt-1 text-center">
          <div class="bg-slate-900/90 p-3 rounded-xl border border-white/5">
            <span class="text-[10px] text-slate-400 uppercase block font-bold">Ganancia Diaria Estimada</span>
            <strong class="text-xl sm:text-2xl font-black font-mono text-emerald-400">
              $ {{ calculatedDailyProfit.toLocaleString('es-AR') }} ARS
            </strong>
          </div>
          <div class="bg-slate-900/90 p-3 rounded-xl border border-amber-500/30">
            <span class="text-[10px] text-amber-300 uppercase block font-bold">Ganancia Mensual Proyectada</span>
            <strong class="text-xl sm:text-2xl font-black font-mono text-amber-300">
              $ {{ calculatedMonthlyProfit.toLocaleString('es-AR') }} ARS
            </strong>
          </div>
        </div>
      </div>

      <!-- TEXTO Y PROPUESTA DE RECLUTAMIENTO LISTA -->
      <div class="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-2">
        <div class="flex items-center justify-between">
          <strong class="text-white text-xs">💬 Texto de Campaña para Captar Distribuidores (WhatsApp &amp; Redes):</strong>
          <span class="text-[10px] text-slate-500 font-mono">Enlace a /revendedores</span>
        </div>
        <div class="bg-slate-900 p-3 rounded-xl font-mono text-[11px] text-slate-300 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto select-all border border-white/5">
          {{ partnerInviteCopy }}
        </div>
      </div>

      <!-- STARTER PACK / KIT DE BIENVENIDA -->
      <div class="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-3">
        <div class="flex items-center justify-between">
          <div>
            <strong class="text-white text-xs flex items-center gap-1.5">
              <span>📦</span>
              <span>Starter Pack / Kit de Bienvenida para Nuevos Socios</span>
            </strong>
            <p class="text-[10px] text-slate-400">Envía las instrucciones iniciales, enlaces y pautas de cobro a cualquier socio en 1 clic.</p>
          </div>
        </div>

        <div class="flex flex-wrap gap-2">
          <button
            v-for="reseller in adminStore.resellers.slice(0, 6)"
            :key="reseller.id"
            type="button"
            @click="sendStarterKitWhatsApp(reseller)"
            class="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-emerald-500/30 text-emerald-300 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition"
          >
            <span>📲 Kit para {{ reseller.name }} ({{ reseller.id }})</span>
          </button>
        </div>
      </div>
    </div>

    <!-- MODAL CANJE / LIQUIDACIÓN DE CRÉDITO -->
    <div v-if="redeemModalUser" class="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div class="bg-slate-900 border border-sky-500/40 w-full max-w-md rounded-3xl p-5 space-y-4 text-xs">
        <div class="flex justify-between items-center border-b border-slate-800 pb-2">
          <h4 class="font-black text-white text-sm">💳 Liquidar / Canjear Crédito ({{ redeemModalUser.code }})</h4>
          <button type="button" @click="redeemModalUser = null" class="text-slate-400 hover:text-white font-bold cursor-pointer">✕</button>
        </div>
        <p class="text-slate-300">Saldo disponible: <strong class="text-emerald-300 font-mono">${{ Number(redeemModalUser.creditBalance || 0).toLocaleString() }} ARS</strong></p>
        <div class="space-y-2.5">
          <div>
            <label class="text-slate-400 block mb-1">Monto a canjear (ARS)</label>
            <input v-model.number="redeemForm.amount" type="number" min="1" :max="redeemModalUser.creditBalance" class="w-full bg-slate-950 border border-slate-700 rounded-xl p-2 text-white font-mono">
          </div>
          <div>
            <label class="text-slate-400 block mb-1">Modalidad</label>
            <select v-model="redeemForm.mode" class="w-full bg-slate-950 border border-slate-700 rounded-xl p-2 text-white">
              <option value="voucher">Generar Vale / Cupón Personal (1 uso en tienda)</option>
              <option value="payout">Liquidación por Transferencia / Saldo</option>
            </select>
          </div>
          <div>
            <label class="text-slate-400 block mb-1">Nota</label>
            <input v-model="redeemForm.note" type="text" placeholder="Ej: Canje octubre / Alias ..." class="w-full bg-slate-950 border border-slate-700 rounded-xl p-2 text-white">
          </div>
        </div>
        <button type="button" @click="confirmRedeemCredit" class="w-full py-2.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-black cursor-pointer">
          ✅ Confirmar Operación
        </button>
      </div>
    </div>
  </div>

    <!-- MODAL: SORTEADOR EN VIVO HD (6 DÍGITOS) -->
    <LiveGiveawayDrawModal
      :show="showLiveDrawModal"
      :initial-giveaway-id="liveDrawGiveawayId"
      @close="showLiveDrawModal = false"
      @winner-confirmed="(g) => { toast.add(`🏆 Ganador guardado para ${g.title}`, 'success'); showLiveDrawModal = false }"
    />

    <!-- MODAL: ESTUDIO DE REELS, TIKTOK & ESTADOS 9:16 -->
    <ReelsStoryStudioModal
      :show="showAdminReelsModal"
      :initial-payload="adminReelsPayload"
      :store-name="'StreamePro Oficial'"
      :contact-phone="'+54 9 11 4050-6070'"
      :promo-code="adminStore.marketingCampaign?.highlightedCode || 'BIENVENIDO10'"
      :website-domain="'streamepro.me'"
      @close="showAdminReelsModal = false; adminReelsPayload = null"
      @open-flyer="(payload) => { showAdminReelsModal = false; emit('openFlyer', payload) }"
    />
</template>
