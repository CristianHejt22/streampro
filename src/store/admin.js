import { defineStore } from 'pinia'
import physicalCategoriesData from '../assets/physicalCategories.json'
import physicalProductsData from '../assets/physicalProducts.json'
import gamingCategoriesData from '../assets/gamingCategories.json'
import gamingSubcategoriesData from '../assets/gamingSubcategories.json'
import {
  loadDb,
  saveDb,
  DB_KEYS,
  clearDbAll,
  broadcastDbChange,
  generateSecurePassword,
  recordSecurityAuditEvent,
  getVaultSecurityStatus,
  purgeLegacyPlaintextKeys,
  flushVaultWrites,
  refreshVaultKeyFromStorage,
  refreshAllVaultKeysFromStorage
} from '../services/db'
import { sendLocalNotification } from '../services/notifications'
import { sendNotifyGateway, decodeAdminImportPayload } from '../services/notifyGateway'
import {
  hashPasswordPbkdf2,
  verifyPasswordPbkdf2,
  checkAuthLockout,
  recordAuthFailure,
  resetAuthFailures,
  constantTimeEqual
} from '../services/cryptoVault'
import { parseBankEmail, matchTransferWithOrders } from '../services/bankEmailParser'
import { deleteReceipt } from '../services/receiptCloudStorage'
import { parseArgentinePrice } from '../utils/pricing'
import {
  normalizePhoneDigits,
  maskPhonePublic,
  normalizePromoCode,
  computePromoDiscountBreakdown,
  buildDefaultGiveawayFormalities,
  buildDiscountProgramFormalities
} from '../utils/marketing'
import { GAMING_PROVIDERS, DEFAULT_GAMING_PROVIDER_SITES, INITIAL_GAMING_PRODUCTS, processGamingProduct, deduplicateGamingProducts } from '../services/gamingProductsData'
import {
  fetchLiveGamingScrapes,
  fetchSingleSiteScrape,
  mergeLiveScrapedBatchesIntoCatalog,
  saveLiveGamingCatalogToIdb,
  loadLiveGamingCatalogFromIdb,
  computeBundleSignature
} from '../services/gamingCatalogSync'
import { applyGamingBatchUpdate } from '../services/gamingListParser'
import { CANONICAL_GAMING_CATEGORY_ORDER, resolveNormalizedGamingTaxonomy, isTopOrFeaturedBadge } from '../services/gamingTaxonomy'
import { CLEAN_PRICING_CATALOG, createStarterAccountForPlatform, getCleanStarterInventory, applyPristineDatabase } from '../services/cleanDatabaseSeed'
import { getFreshOfficialCombos, calculatePackageFromCatalog } from '../services/officialCombosData'
import { INITIAL_CUSTOMER_REVIEWS, getFreshCustomerReviews } from '../services/customerReviewsData'
import { STREAMING_BRAND_METADATA, getStreamingBrandMeta } from '../services/streamingBrandMeta'
import {
  ALLY_RESELLER_TIERS,
  OFFICIAL_AR_STREAMING_PRICES,
  resolveOfficialArgentinaPlanRef,
  computeAutoStreamingPlanPricing,
  enrichStreamingPlanWithOfficialAR,
  enrichPricingCatalogWithOfficialAR,
  computeAllyStreamingPlanPricing
} from '../services/streamingPricingEngine'
import { 
  initFirebase, 
  saveStreamingOrderToFirebase, 
  savePhysicalOrderToFirebase, 
  saveUserToFirebase,
  fetchLatestOrdersFromFirebase,
  fetchLatestPhysicalOrdersFromFirebase,
  fetchRegisteredUsersFromFirebase,
  listenToStreamingOrders, 
  listenToPhysicalOrders,
  listenToRegisteredUsers,
  saveStoreSettingsToFirebase,
  fetchStoreSettingsFromFirebase,
  listenToStoreSettings,
  saveResellerApplicationToFirebase,
  fetchLatestResellerApplicationsFromFirebase,
  listenToResellerApplications,
  updateResellerApplicationInFirebase,
  saveResellerToFirebase,
  fetchResellersFromFirebase,
  listenToResellers,
  deleteResellerFromFirebase,
  deleteOrderFromFirebase,
  deletePhysicalOrderFromFirebase,
  saveSupportTicketToFirebase,
  listenToSupportTickets,
  saveMarketingHubPatchToFirebase,
  deleteMarketingHubMapKeyInFirebase,
  saveGiveawayEntryToFirebase,
  deleteGiveawayEntryInFirebase,
  fetchMarketingHubFromFirebase,
  listenToMarketingHub,
  fetchGiveawayEntriesFromFirebase,
  listenToGiveawayEntries,
  isFirestorePermissionBlocked,
  resetFirestorePermissionBackoff
} from '../services/firebase'

let _marketingHubListenersStarted = false
let _cloudSyncStarted = false
let _storeSettingsSyncStarted = false
let _storeSettingsSyncPromise = null
let _resellersListenerStarted = false
let _loadedBaseGamingData = null
let _gamingCatalogPromise = null
let _cachedGamingResult = null
let _cachedGamingKey = ''
let _cachedGamingSummaryResult = null
let _cachedGamingSummaryKey = ''

export function invalidateGamingCache() {
  _cachedGamingResult = null
  _cachedGamingKey = ''
  _cachedGamingSummaryResult = null
  _cachedGamingSummaryKey = ''
}

const _notifiedIncomingIds = new Set()

function _isRecentIsoOrEmpty(ts, maxAgeMs = 86400000) {
  if (!ts) return true
  const parsed = Date.parse(String(ts))
  if (!Number.isFinite(parsed)) return true
  return Date.now() - parsed <= maxAgeMs
}

function notifyIncomingAdminItem(kind, item, { allowStale = false } = {}) {
  if (!item || typeof item !== 'object') return false
  const id = String(item.id || '').trim()
  const key = `${kind}:${id || item.submittedDate || item.createdAt || ''}`
  if (id && _notifiedIncomingIds.has(key)) return false
  if (!allowStale && !_isRecentIsoOrEmpty(item.submittedDate || item.createdAt, 86400000)) return false
  if (id) _notifiedIncomingIds.add(key)

  if (kind === 'reseller_application') {
    const name = item.fullName || 'Nuevo Postulante'
    const store = item.storeName ? ` • ${item.storeName}` : ''
    return sendLocalNotification('🤝 Nueva Solicitud de Revendedor', {
      body: `${name}${store} (${item.whatsapp || 'WhatsApp pendiente'}). Tocá para revisar en el panel.`,
      tag: `spro-app-${id || Date.now()}`,
      feedId: id ? `app-${id}` : '',
      category: 'applicant',
      tone: 'applicant',
      url: '/admin?tab=resellers'
    })
  }
  if (kind === 'discount_application') {
    const name = item.name || 'Nuevo Postulante'
    const code = item.preferredCode || 'PROMO'
    return sendLocalNotification('🎟️ Solicitud Usuario Descuento', {
      body: `${name} pidió código "${code}" (${item.phone || 'WhatsApp'}). Revisar en Marketing Hub.`,
      tag: `spro-dapp-${id || Date.now()}`,
      feedId: id ? `dapp-${id}` : '',
      category: 'applicant',
      tone: 'applicant',
      url: '/admin?tab=marketing&subtab=discount_users'
    })
  }
  if (kind === 'support_ticket') {
    const isGameReq = item.type === 'game_request'
    const isLiveChat = item.type === 'live_chat'
    const title = isGameReq
      ? '🎮 Consulta Manual de Juego'
      : isLiveChat
        ? '💬 Nuevo Mensaje en Chat en Vivo'
        : '🆘 Nuevo Reporte de Soporte'
    return sendLocalNotification(title, {
      body: `${item.clientName || 'Cliente'}: ${item.lastMessageText || item.message || item.subject || item.requestedGame || 'Soporte Técnico'}`.slice(0, 140),
      tag: `spro-tck-${id || Date.now()}`,
      feedId: id ? `tck-${id}-${(item.messages?.length || 1)}` : '',
      category: 'support',
      tone: 'support',
      url: '/admin?tab=orders'
    })
  }
  if (kind === 'order') {
    const plat = item.gameTitle || item.platform || item.itemsSummary || 'Pedido'
    const total = Number(item.clientPrice || item.totalAmount || item.total || 0)
    return sendLocalNotification(`🛒 Nuevo Pedido #${item.id || item.clientNumber || ''}`, {
      body: `${item.customerName || 'Cliente'} • ${plat}${total ? ` ($${total.toLocaleString('es-AR')})` : ''}`,
      tag: `spro-ord-${id || Date.now()}`,
      feedId: id ? `ord-${id}` : '',
      category: 'order',
      tone: 'order',
      url: item.orderType === 'gaming' ? '/admin?tab=orders&sub=gaming' : '/admin?tab=orders'
    })
  }
  if (kind === 'physical_order') {
    const total = Number(item.totalAmount || item.total || 0)
    return sendLocalNotification(`📦 Nuevo Pedido Físico #${item.id || ''}`, {
      body: `${item.customerName || 'Cliente'}${total ? ` ($${total.toLocaleString('es-AR')})` : ''}`,
      tag: `spro-pord-${id || Date.now()}`,
      feedId: id ? `pord-${id}` : '',
      category: 'order',
      tone: 'order',
      url: '/admin?tab=orders&sub=physical'
    })
  }
  return false
}

export const isPackageOrder = (o) => {
  if (!o) return false
  return Boolean(
    o.orderType === 'package' ||
    o.orderType === 'combo' ||
    o.isPackage ||
    o.packageId ||
    o.category === 'Combos' ||
    o.category === 'Combo Especial' ||
    o.category === 'Paquetes' ||
    o.planKey === 'combo_bundle' ||
    (o.planKey && String(o.planKey).includes('combo')) ||
    (Array.isArray(o.services) && o.services.length > 0) ||
    (typeof o.platform === 'string' && o.platform.includes(' + '))
  )
}

export const isGamingOrder = (o) => {
  if (!o) return false
  if (isPackageOrder(o)) return false
  return Boolean(
    o.orderType === 'gaming' || 
    o.category === 'Videojuegos Digitales' || 
    o.category === 'gaming' ||
    Boolean(o.licenseType) ||
    (o.planKey && String(o.planKey).startsWith('gaming_')) ||
    (Boolean(o.gameTitle) && !isPackageOrder(o)) ||
    (o.gamePlatform && ['PS4', 'PS5', 'PS3', 'PlayStation'].some(p => String(o.gamePlatform).includes(p))) ||
    (o.platform && (o.platform.includes('PS4') || o.platform.includes('PS5') || o.platform.includes('PS3') || o.platform.includes('PlayStation')))
  )
}

function getDefaultOfferEndDateIso(daysAhead = 7) {
  const dt = new Date(Date.now() + daysAhead * 86400000)
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}T23:59`
}

const DEFAULT_MARKETING_CAMPAIGN = {
  bannerEnabled: true,
  bannerBadge: 'PROMOS & SORTEOS',
  bannerText: 'Participa en sorteos oficiales o comparte códigos con porcentajes ajustados para ganar crédito en tienda',
  bannerCtaLabel: 'Ver Sorteos',
  bannerCtaTarget: 'giveaways',
  highlightedCode: 'BIENVENIDO10',
  stackingPolicy: 'best_discount',
  maxCombinedDiscountPct: 35,
  ambassadorTermsVersion: '2026.1',
  // Cinta promocional animada superior (px-bf-cinta) editable desde Admin
  tickerEnabled: true,
  tickerText: '🔥 OFERTAS ACTIVAS HASTA 50% OFF | CUPÓN BIENVENIDO10 | JUEGOS PS5/PS4 | STREAMING 4K | ENTREGA 60-90 MIN | GARANTÍA TOTAL | STREAMEPRO OFICIAL',
  tickerSpeed: 26,
  tickerTooltip: '🔥 ¡Hacé clic para ver las ofertas activas, combos y cupón BIENVENIDO10!',
  tickerTarget: 'popup', // 'popup' | 'combos' | 'gaming' | 'streaming' | 'sorteos' | 'physical' | 'custom_url'
  tickerCustomUrl: '',
  // Banner Hero & Popup Promocional en Portada
  heroPromoEnabled: true,
  heroPromoBadge: 'OFERTAS ACTIVAS · STOCK INMEDIATO EN VIVO',
  heroPromoTitle: 'Ahorro Real en Juegos PS5/PS4 y Streaming 4K',
  heroPromoSubtitle: 'Disfrutá de promociones exclusivas con licencias 100% oficiales, entrega express 60-90 min y garantía total de reposición.',
  promoCouponCode: 'BIENVENIDO10',
  promoCouponBadge: '10% OFF Cupón',
  promoPopupTitle: '¡Aprovechá las Ofertas Activas en StreamePro!',
  promoPopupDescription: 'Activá tus títulos favoritos de PS5 y PS4, Combos Streaming 4K y saldo digital con garantía oficial y entrega express en 60-90 minutos.',
  promoPopupCtaLabel: 'Ver Catálogo en Oferta',
  // Sección Juegos Ofertas Editable desde Panel (títulos destacados, sticker, cupón y banner /juegos)
  gamingBfBannerEnabled: true,
  gamingBfTitle: 'OFERTAS TERMINAN EN:',
  gamingBfEndDate: getDefaultOfferEndDateIso(7),
  gamingBfCountdownText: '',
  gamingBfSubtitle: 'Aprovechá precios promocionales en licencias 100% originales para PS5, PS4 y PS3 con entrega garantizada en 60-90 min.',
  gamingBfButtonLabel: 'Ver Solo En Oferta',
  gamingOfferCardTag: 'OFERTA',
  gamingOfferPillLabel: 'EN OFERTA',
  gamingFeaturedSectionTitle: '⭐ Ofertas Destacadas',
  blackFridayFeaturedGameIds: [],
  blackFridayFeaturedComboIds: [],
  postBfMigratedV1: true,
  updatedAt: ''
}

function sanitizePostBlackFridayCampaign(raw = null) {
  const baseDefaults = {
    ...DEFAULT_MARKETING_CAMPAIGN,
    gamingBfEndDate: getDefaultOfferEndDateIso(7)
  }
  if (!raw || typeof raw !== 'object') return baseDefaults

  const migrated = { ...baseDefaults, ...raw }
  const alreadyMigrated = Boolean(raw.postBfMigratedV1)

  if (!alreadyMigrated) {
    const replaceLegacy = (val, fallback) => {
      const str = String(val || '').trim()
      if (!str || /black\s*friday|blackpro|black\s*week/i.test(str)) {
        return fallback
      }
      return val
    }

    migrated.tickerText = replaceLegacy(raw.tickerText, baseDefaults.tickerText)
    migrated.tickerTooltip = replaceLegacy(raw.tickerTooltip, baseDefaults.tickerTooltip)
    migrated.heroPromoBadge = replaceLegacy(raw.heroPromoBadge, baseDefaults.heroPromoBadge)
    migrated.promoCouponCode = replaceLegacy(raw.promoCouponCode, baseDefaults.promoCouponCode)
    migrated.promoCouponBadge = replaceLegacy(raw.promoCouponBadge, baseDefaults.promoCouponBadge)
    migrated.promoPopupTitle = replaceLegacy(raw.promoPopupTitle, baseDefaults.promoPopupTitle)
    migrated.promoPopupCtaLabel = replaceLegacy(raw.promoPopupCtaLabel, baseDefaults.promoPopupCtaLabel)
    migrated.gamingBfTitle = replaceLegacy(raw.gamingBfTitle, baseDefaults.gamingBfTitle)
    migrated.gamingBfButtonLabel = replaceLegacy(raw.gamingBfButtonLabel, baseDefaults.gamingBfButtonLabel)
    migrated.gamingBfSubtitle = replaceLegacy(raw.gamingBfSubtitle, baseDefaults.gamingBfSubtitle)

    const endMs = Date.parse(String(raw.gamingBfEndDate || ''))
    if (!raw.gamingBfEndDate || String(raw.gamingBfEndDate).startsWith('2026-12-01') || Number.isNaN(endMs) || endMs <= Date.now()) {
      migrated.gamingBfEndDate = getDefaultOfferEndDateIso(7)
    }
    migrated.postBfMigratedV1 = true
  }

  return migrated
}

export const DEFAULT_PRODUCTION_GIVEAWAYS = [
  {
    id: 'SPRO-GIVEAWAY-TRIO-VIP',
    isOfficial: true,
    resellerRef: 'DIRECT',
    title: '🌟 Gran Sorteo Oficial: 1 Año Completo Trío VIP Streaming 4K',
    subtitle: '1 Año completo de Max Platinum 4K UHD + Disney+ Premium + Prime Video con perfil propio, PIN privado y garantía total StreamePro.',
    prizeTitle: 'Suscripción Anual Completa Trío VIP 4K UHD (Max + Disney+ + Prime)',
    prizeValue: 120000,
    prizeCategory: 'streaming',
    prizeImage: 'https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=800&auto=format&fit=crop&q=80',
    status: 'active',
    startDate: '2026-11-01',
    endDate: '2026-12-31',
    drawDateLabel: '31 de Diciembre - 21:00 hs ARG (En Vivo)',
    winnersCount: 1,
    alternatesCount: 2,
    rules: {
      freeEntryEnabled: true,
      freeEntryTickets: 1,
      ticketsPerPurchase: 3,
      bonusThresholdAmount: 25000,
      bonusThresholdTickets: 2,
      ticketsPerReferral: 2,
      maxTicketsPerUser: 40,
      requireInstagram: false
    },
    formalitiesText: buildDefaultGiveawayFormalities({
      title: 'Gran Sorteo Oficial: 1 Año Trío VIP Streaming 4K',
      prizeTitle: 'Suscripción Anual Completa Trío VIP 4K UHD (Max + Disney+ + Prime)',
      prizeValue: 120000,
      endDate: '2026-12-31',
      drawDateLabel: '31 de Diciembre - 21:00 hs ARG (En Vivo por Web y WhatsApp)',
      rules: {
        freeEntryEnabled: true,
        freeEntryTickets: 1,
        ticketsPerPurchase: 3,
        ticketsPerReferral: 2,
        maxTicketsPerUser: 40
      }
    }),
    winners: [],
    drawProof: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-14T12:00:00.000Z'
  },
  {
    id: 'SPRO-GIVEAWAY-PS5-GAME',
    isOfficial: true,
    resellerRef: 'DIRECT',
    title: '🎮 Sorteo Gamer Oficial: Juego Digital PS5 / PS4 a Elección',
    subtitle: 'Elegí cualquier título estreno de nuestro catálogo de Videojuegos Digitales en Cuenta Primaria con activación guiada inmediata.',
    prizeTitle: '1 Juego Digital PS5 / PS4 Estreno a Elección (Cuenta Primaria Oficial)',
    prizeValue: 95000,
    prizeCategory: 'gaming',
    prizeImage: 'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?w=800&auto=format&fit=crop&q=80',
    status: 'active',
    startDate: '2026-11-01',
    endDate: '2026-12-24',
    drawDateLabel: '24 de Diciembre - 20:00 hs ARG (Especial Navidad)',
    winnersCount: 1,
    alternatesCount: 2,
    rules: {
      freeEntryEnabled: true,
      freeEntryTickets: 1,
      ticketsPerPurchase: 4,
      bonusThresholdAmount: 30000,
      bonusThresholdTickets: 3,
      ticketsPerReferral: 2,
      maxTicketsPerUser: 50,
      requireInstagram: false
    },
    formalitiesText: buildDefaultGiveawayFormalities({
      title: 'Sorteo Gamer Oficial: Juego Digital PS5 / PS4 a Elección',
      prizeTitle: '1 Juego Digital PS5 / PS4 Estreno a Elección (Cuenta Primaria Oficial con Garantía Total)',
      prizeValue: 95000,
      endDate: '2026-12-24',
      drawDateLabel: '24 de Diciembre - 20:00 hs ARG (Especial Navidad Gamer)',
      rules: {
        freeEntryEnabled: true,
        freeEntryTickets: 1,
        ticketsPerPurchase: 4,
        ticketsPerReferral: 2,
        maxTicketsPerUser: 50
      }
    }),
    winners: [],
    drawProof: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-14T12:00:00.000Z'
  },
  {
    id: 'SPRO-GIVEAWAY-SALDO-50K',
    isOfficial: true,
    resellerRef: 'DIRECT',
    title: '💳 Sorteo Comunidad: $50.000 ARS en Saldo Tienda StreamePro',
    subtitle: 'Crédito directo en tu Billetera StreamePro para canjear por suscripciones de streaming, juegos o combos en toda la tienda sin vencimiento.',
    prizeTitle: '$50.000 ARS en Saldo Tienda Oficial para Compras y Renovaciones',
    prizeValue: 50000,
    prizeCategory: 'all',
    prizeImage: 'https://images.unsplash.com/photo-1559526324-4b87b5e36e44?w=800&auto=format&fit=crop&q=80',
    status: 'active',
    startDate: '2026-11-01',
    endDate: '2026-12-15',
    drawDateLabel: '15 de Diciembre - 21:00 hs ARG',
    winnersCount: 1,
    alternatesCount: 1,
    rules: {
      freeEntryEnabled: true,
      freeEntryTickets: 1,
      ticketsPerPurchase: 2,
      bonusThresholdAmount: 20000,
      bonusThresholdTickets: 2,
      ticketsPerReferral: 1,
      maxTicketsPerUser: 30,
      requireInstagram: false
    },
    formalitiesText: buildDefaultGiveawayFormalities({
      title: 'Sorteo Comunidad: $50.000 ARS en Saldo Tienda StreamePro',
      prizeTitle: '$50.000 ARS en Saldo Tienda Oficial para Compras y Renovaciones',
      prizeValue: 50000,
      endDate: '2026-12-15',
      drawDateLabel: '15 de Diciembre - 21:00 hs ARG',
      rules: {
        freeEntryEnabled: true,
        freeEntryTickets: 1,
        ticketsPerPurchase: 2,
        ticketsPerReferral: 1,
        maxTicketsPerUser: 30
      }
    }),
    winners: [],
    drawProof: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-14T12:00:00.000Z'
  }
]

function buildProviderDiffEntry(currProv = {}, baseProv = null) {
  const cPri = Number(currProv.costPrimary || currProv.primaryPrice || 0)
  const cSec = Number(currProv.costSecondary || currProv.secondaryPrice || 0)
  if (!baseProv) {
    return {
      ...(currProv.providerName ? { providerName: currProv.providerName } : {}),
      ...(currProv.providerUrl ? { providerUrl: currProv.providerUrl } : {}),
      costPrimary: cPri,
      ...(cSec > 0 ? { costSecondary: cSec } : {}),
      ...(currProv.available === false ? { available: false } : {}),
      ...(currProv.isBlackFriday ? { isBlackFriday: true, offerPct: currProv.offerPct || 25 } : {})
    }
  }
  const bPri = Number(baseProv.costPrimary || baseProv.primaryPrice || 0)
  const bSec = Number(baseProv.costSecondary || baseProv.secondaryPrice || 0)
  const sameAvail = (currProv.available !== false) === (baseProv.available !== false)
  const sameBf = Boolean(currProv.isBlackFriday) === Boolean(baseProv.isBlackFriday) && Number(currProv.offerPct || 0) === Number(baseProv.offerPct || 0)
  const sameUrl = (currProv.providerUrl || '') === (baseProv.providerUrl || '')
  if (cPri === bPri && cSec === bSec && sameAvail && sameBf && sameUrl) {
    return null
  }
  return {
    costPrimary: cPri,
    ...(cSec > 0 ? { costSecondary: cSec } : {}),
    ...(currProv.available === false ? { available: false } : {}),
    ...(currProv.isBlackFriday ? { isBlackFriday: true, offerPct: currProv.offerPct || 25 } : {}),
    ...(!sameUrl && currProv.providerUrl ? { providerUrl: currProv.providerUrl } : {})
  }
}

function buildGamingDiffs(currentList = [], baseList = []) {
  const baseArr = Array.isArray(baseList) ? baseList : []
  const currArr = Array.isArray(currentList) ? currentList : []
  const baseMap = new Map(baseArr.map(b => [b.id, b]))
  const currIds = new Set(currArr.map(c => c.id))
  const patches = {}
  const customGames = []
  const deletedIds = []

  currArr.forEach(item => {
    const base = baseMap.get(item.id)
    if (!base) {
      customGames.push(item)
      return
    }
    const diff = {}
    if (item.image && item.image !== base.image) diff.image = item.image
    if (Number(item.customPrimaryPrice || 0) !== Number(base.customPrimaryPrice || 0)) {
      diff.customPrimaryPrice = Number(item.customPrimaryPrice || 0) || null
    }
    if (Number(item.customSecondaryPrice || 0) !== Number(base.customSecondaryPrice || 0)) {
      diff.customSecondaryPrice = Number(item.customSecondaryPrice || 0) || null
    }
    if (item.preferredFulfillmentProvider && item.preferredFulfillmentProvider !== base.preferredFulfillmentProvider) {
      diff.preferredFulfillmentProvider = item.preferredFulfillmentProvider
    }
    if (item.title && item.title !== base.title) diff.title = item.title
    if (item.platform && item.platform !== base.platform) diff.platform = item.platform
    if (Boolean(item.hidden) !== Boolean(base.hidden)) diff.hidden = Boolean(item.hidden)
    if (Boolean(item.isBlackFriday) !== Boolean(base.isBlackFriday)) {
      diff.isBlackFriday = Boolean(item.isBlackFriday)
    }
    if (Number(item.offerPct || 0) !== Number(base.offerPct || 0)) {
      diff.offerPct = Number(item.offerPct || 0) || null
    }
    if (String(item.offerBadge || '') !== String(base.offerBadge || '')) {
      diff.offerBadge = String(item.offerBadge || '')
    }
    if (item.badge && item.badge !== base.badge) diff.badge = item.badge

    const currProvs = item.providers || {}
    const baseProvs = base.providers || {}
    const changedProvs = {}
    for (const [pk, pv] of Object.entries(currProvs)) {
      if (!pv) continue
      const pDiff = buildProviderDiffEntry(pv, baseProvs[pk] || null)
      if (pDiff) changedProvs[pk] = pDiff
    }
    if (Object.keys(changedProvs).length > 0) {
      diff.providers = changedProvs
    }
    if (Object.keys(diff).length > 0) patches[item.id] = diff
  })

  if (currArr.length < baseArr.length && baseArr.length - currArr.length < 500) {
    baseArr.forEach(b => {
      if (!currIds.has(b.id)) deletedIds.push(b.id)
    })
  }
  return { patches, customGames, deletedIds }
}

function capOverridesForCloud(overrides, maxBytes = 620000) {
  if (!overrides || typeof overrides !== 'object') return overrides
  const serialized = JSON.stringify(overrides)
  if (serialized.length <= maxBytes) return overrides

  // Conservar siempre ediciones manuales, juegos personalizados y eliminados, más parches prioritarios dentro del límite Firestore
  const allPatches = overrides.patches || {}
  const priorityEntries = []
  const regularEntries = []
  for (const [id, p] of Object.entries(allPatches)) {
    if (
      p?.customPrimaryPrice !== undefined ||
      p?.customSecondaryPrice !== undefined ||
      p?.preferredFulfillmentProvider ||
      p?.title ||
      p?.isBlackFriday !== undefined ||
      p?.offerPct ||
      p?.offerBadge ||
      String(id).startsWith('GAME-0') ||
      String(id).startsWith('GAME-1')
    ) {
      priorityEntries.push([id, p])
    } else {
      regularEntries.push([id, p])
    }
  }
  const cappedPatches = {}
  let approxSize = JSON.stringify({
    customGames: (overrides.customGames || []).slice(0, 450),
    deletedIds: overrides.deletedIds || []
  }).length
  for (const [id, p] of [...priorityEntries, ...regularEntries]) {
    const chunkLen = id.length + JSON.stringify(p).length + 6
    if (approxSize + chunkLen > maxBytes) break
    cappedPatches[id] = p
    approxSize += chunkLen
  }
  return {
    patches: cappedPatches,
    customGames: (overrides.customGames || []).slice(0, 450),
    deletedIds: overrides.deletedIds || []
  }
}

function persistGamingCatalogDeltas(currentList, baseList) {
  const referenceBase = (Array.isArray(baseList) && baseList.length > 0)
    ? baseList
    : (_loadedBaseGamingData || INITIAL_GAMING_PRODUCTS)
  const payload = buildGamingDiffs(currentList, referenceBase)
  saveDb(DB_KEYS.GAMING_OVERRIDES, payload)
}

function mergeProviderPatchMap(baseProviders = {}, patchProviders = null) {
  if (!patchProviders || typeof patchProviders !== 'object') return baseProviders
  const merged = { ...(baseProviders || {}) }
  for (const [pk, pv] of Object.entries(patchProviders)) {
    if (!pv) continue
    merged[pk] = {
      ...(merged[pk] || {}),
      ...pv
    }
  }
  return merged
}

function buildMergedGamingCatalog(baseList) {
  const baseArr = Array.isArray(baseList) && baseList.length > 0 ? baseList : INITIAL_GAMING_PRODUCTS
  let overrides = loadDb(DB_KEYS.GAMING_OVERRIDES, null)

  if (!overrides) {
    const legacy = loadDb(DB_KEYS.GAMING_PRODUCTS, null)
    if (Array.isArray(legacy) && legacy.length > 0) {
      overrides = buildGamingDiffs(legacy, baseArr)
      saveDb(DB_KEYS.GAMING_OVERRIDES, overrides)
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem('streampro_prod_v2_' + DB_KEYS.GAMING_PRODUCTS)
        }
      } catch {}
    } else {
      overrides = { patches: {}, customGames: [], deletedIds: [] }
    }
  }

  const patches = overrides.patches || {}
  const deletedSet = new Set(overrides.deletedIds || [])
  const customGames = Array.isArray(overrides.customGames) ? overrides.customGames : []

  const merged = []
  baseArr.forEach(b => {
    if (deletedSet.has(b.id)) return
    const p = patches[b.id]
    if (!p) {
      merged.push({ ...b })
      return
    }
    const mergedProviders = p.providers ? mergeProviderPatchMap(b.providers, p.providers) : b.providers
    merged.push({ ...b, ...p, providers: mergedProviders })
  })
  customGames.forEach(cg => {
    if (cg && cg.id && !merged.some(m => m.id === cg.id)) {
      merged.push(cg)
    }
  })
  return merged
}

export const OFFICIAL_PROVIDER_WHATSAPP = '+54 9 291 565-8321'

function sanitizePhone(phone) {
  if (!phone || phone.includes('0000-0000') || phone.includes('0000000') || phone.trim() === '' || phone.includes('5659321') || phone.includes('565-9321')) {
    return OFFICIAL_PROVIDER_WHATSAPP
  }
  return phone
}

// Catálogo Base Oficial de Planes de Productos Virtuales
export const DEFAULT_PLATFORM_PLANS = {
  Netflix: {
    name: 'Netflix Premium Ultra HD 4K',
    quality: '4K ULTRA HD • HDR10',
    deliveryTime: '🟢 10-15m',
    badge: '4K ULTRA HD • HDR10',
    deliveryBadge: '🟢 10-15m',
    description: 'Cuentas y perfiles oficiales 4K Ultra HD con PIN privado de 4 dígitos y renovación mes a mes.',
    warranty: 'Garantía Oficial Netflix Argentina',
    features: [
      'PIN Privado: 4 dígitos exclusivo.',
      'Sin bloqueo hogar: En Argentina (actualizar hogar).',
      'Renovación mensual: Misma cuenta mes a mes (Modificación de cuenta).'
    ],
    highlights: [
      '4K ULTRA HD • HDR10',
      'PIN Privado de 4 dígitos',
      'Renovación mes a mes misma cuenta (COMPLETAS).',
      'Individuales recambiable.'
    ],
    plans: {
      '1_perfil': {
        label: '1 Perfil Ultra HD 4K (1 Dispositivo)',
        units: 1,
        type: 'perfil',
        providerCost: 4300,
        resellerProfit: 4200,
        clientPrice: 8500,
        quality: '4K ULTRA HD • HDR10',
        deliveryTime: '🟢 10-15m',
        description: '4K ULTRA HD • HDR10',
        features: [
          '4K ULTRA HD • HDR10',
          'PIN Privado de 4 dígitos',
          'Renovación mes a mes misma cuenta'
        ]
      },
      '2_dispositivos': {
        label: '2 Dispositivos simultáneos',
        units: 2,
        type: 'dispositivo',
        providerCost: 12000,
        resellerProfit: 3000,
        clientPrice: 15000
      },
      '3_dispositivos': {
        label: '3 Dispositivos simultáneos',
        units: 3,
        type: 'dispositivo',
        providerCost: 17000,
        resellerProfit: 3800,
        clientPrice: 20800
      },
      '4_dispositivos': {
        label: '4 Dispositivos simultáneos (Cuenta Completa)',
        units: 4,
        type: 'dispositivo',
        providerCost: 26000,
        resellerProfit: 2100,
        clientPrice: 28100
      }
    }
  },
  'Netflix Perfil Extra': {
    name: 'Netflix Perfil Extra (Sin Bloqueo)',
    quality: '4K ULTRA HD • HDR10',
    deliveryTime: '🟢 10-15m',
    badge: '⭐ SIN BLOQUEO DE HOGAR',
    deliveryBadge: '🟢 10-15m',
    description: '1 Perfil Extra oficial sin bloqueo de hogar en Argentina. PIN Privado de 4 dígitos y renovación mes a mes en la misma cuenta.',
    warranty: 'Garantía total de 30 días y soporte inmediato.',
    features: [
      'Sin bloqueo de hogar en Argentina (Smart TV directa)',
      'PIN Privado de 4 dígitos exclusivo',
      'Calidad 4K ULTRA HD • HDR10',
      'Renovación mes a mes en la misma cuenta'
    ],
    highlights: [
      'Sin bloqueo de hogar en Smart TV',
      'PIN Privado de 4 dígitos exclusivo',
      'Calidad 4K Ultra HD • HDR10',
      'Renovación mes a mes misma cuenta'
    ],
    plans: {
      'perfil_extra': {
        label: '1 Perfil Extra (Sin Bloqueo de Hogar)',
        units: 1,
        type: 'perfil_extra',
        providerCost: 8000,
        resellerProfit: 2000,
        clientPrice: 10000,
        isCustomPrice: true,
        quality: '4K ULTRA HD • HDR10',
        deliveryTime: '🟢 10-15m',
        description: 'Sin bloqueo de hogar en Argentina (Smart TV)',
        features: [
          'Sin bloqueo de hogar en Argentina (Smart TV)',
          'PIN Privado de 4 dígitos',
          'Calidad 4K ULTRA HD • HDR10',
          'Renovación mes a mes misma cuenta'
        ]
      }
    }
  },
  Max: {
    name: 'Max Platino Estándar',
    plans: {
      '1_perfil': {
        label: '1 Perfil individual',
        units: 1,
        type: 'perfil',
        providerCost: 2000,
        resellerProfit: 4000,
        clientPrice: 6000
      },
      '2_dispositivos': {
        label: '2 Dispositivos simultáneos',
        units: 2,
        type: 'dispositivo',
        providerCost: 6000,
        resellerProfit: 1500,
        clientPrice: 8000
      },
      '3_dispositivos': {
        label: '3 Dispositivos simultáneos',
        units: 3,
        type: 'dispositivo',
        providerCost: 8000,
        resellerProfit: 1800,
        clientPrice: 12000
      },
      '4_dispositivos': {
        label: '4 Dispositivos (Familia)',
        units: 4,
        type: 'dispositivo',
        providerCost: 13000,
        resellerProfit: 2200,
        clientPrice: 15200
      }
    }
  },
  Spotify: {
    name: 'Spotify Familiar Individual',
    plans: {
      '1_perfil': {
        label: '1 Slot / Perfil individual',
        units: 1,
        type: 'perfil',
        providerCost: 1500,
        resellerProfit: 2300,
        clientPrice: 3800
      },
      '2_dispositivos': {
        label: '2 Slots Familiares',
        units: 2,
        type: 'dispositivo',
        providerCost: 4800,
        resellerProfit: 2000,
        clientPrice: 6800
      },
      '4_dispositivos': {
        label: '4 Slots Familiares',
        units: 4,
        type: 'dispositivo',
        providerCost: 9000,
        resellerProfit: 3500,
        clientPrice: 12500
      }
    }
  },
  'Disney+': {
    name: 'Disney+ / Star+ Combo',
    plans: {
      '1_perfil': {
        label: '1 Perfil individual (Premium con ESPN)',
        units: 1,
        type: 'perfil',
        providerCost: 2000,
        resellerProfit: 5200,
        clientPrice: 7200
      },
      '2_dispositivos': {
        label: '2 Dispositivos simultáneos',
        units: 2,
        type: 'dispositivo',
        providerCost: 8000,
        resellerProfit: 2300,
        clientPrice: 12300
      },
      '4_dispositivos': {
        label: '4 Dispositivos simultáneos',
        units: 4,
        type: 'dispositivo',
        providerCost: 15000,
        resellerProfit: 4500,
        clientPrice: 19500
      }
    }
  },
  IPTV: {
    name: 'IPTV Pro',
    badge: '4K ULTRA HD • HDR10',
    deliveryBadge: '🟢 10-15m',
    warranty: 'Garantía oficial y reposición 100% activa durante los 30 días.',
    plans: {
      '1_perfil': {
        label: '1 Dispositivo / Pantalla',
        units: 1,
        type: 'dispositivo',
        providerCost: 3500,
        resellerProfit: 3500,
        clientPrice: 7000,
        isCustomPrice: true
      },
      '2_dispositivos': {
        label: '2 Dispositivos simultáneos',
        units: 2,
        type: 'dispositivo',
        providerCost: 6500,
        resellerProfit: 3000,
        clientPrice: 9500
      },
      '3_dispositivos': {
        label: '3 Dispositivos simultáneos',
        units: 3,
        type: 'dispositivo',
        providerCost: 9000,
        resellerProfit: 4000,
        clientPrice: 13000
      }
    }
  },
  'Prime Video': {
    name: 'Amazon Prime Video 4K',
    plans: {
      '1_perfil': {
        label: '1 Perfil 4K (1 Pantalla HD)',
        units: 1,
        type: 'perfil',
        providerCost: 1500,
        resellerProfit: 2700,
        clientPrice: 4200
      },
      '3_dispositivos': {
        label: '3 Pantallas Simultáneas',
        units: 3,
        type: 'dispositivo',
        providerCost: 7000,
        resellerProfit: 2800,
        clientPrice: 9800
      }
    }
  },
  'YouTube Premium': {
    name: 'YouTube Premium & Music',
    plans: {
      '1_perfil': {
        label: '1 Slot Familiar Individual',
        units: 1,
        type: 'perfil',
        providerCost: 1500,
        resellerProfit: 2900,
        clientPrice: 4400
      }
    }
  },
  'Canva Pro': {
    name: 'Canva Pro Diseño & Productividad',
    plans: {
      '1_perfil': {
        label: 'Activación a tu Correo Personal (1 Año)',
        units: 1,
        type: 'perfil',
        providerCost: 2000,
        resellerProfit: 2500,
        clientPrice: 4500
      }
    }
  },
  'Disney+ (Copia)': {
    name: 'Disney+ Standar',
    badge: 'Standar con anuncio',
    deliveryBadge: '🟢 10-15m',
    warranty: 'Garantía oficial y reposición 100% activa durante los 30 días.',
    description: '',
    highlights: [],
    plans: {
      '1_perfil': {
        label: '1 Perfil individual',
        units: 1,
        type: 'perfil',
        providerCost: 3000,
        resellerProfit: 900,
        clientPrice: 3900
      },
      '2_dispositivos': {
        label: '2 Dispositivos simultáneos',
        units: 2,
        type: 'dispositivo',
        providerCost: 3400,
        resellerProfit: 1400,
        clientPrice: 6000
      },
      '4_dispositivos': {
        label: '4 Dispositivos simultáneos',
        units: 4,
        type: 'dispositivo',
        providerCost: 15000,
        resellerProfit: 4500,
        clientPrice: 19500
      }
    }
  },
  'Paramount+': {
    name: 'Paramount+ Plan Estándar',
    quality: 'FULL HD 1080P',
    deliveryTime: '🟢 10-15m',
    badge: 'FULL HD • PREMIER LEAGUE',
    deliveryBadge: '🟢 10-15m',
    description: 'Suscripción oficial a Paramount+ con acceso a Premier League en vivo, series exclusivas y producciones Showtime.',
    warranty: 'Garantía Oficial StreamePro',
    features: [
      'Premier League y deportes en directo',
      'Perfil individual privado con PIN de 4 dígitos',
      'Renovación mes a mes en la misma cuenta'
    ],
    highlights: [
      'Premier League y deportes en directo',
      'Perfil individual privado con PIN de 4 dígitos',
      'Renovación mes a mes en la misma cuenta'
    ],
    plans: {
      '1_perfil': {
        label: '1 Perfil individual (Full HD)',
        units: 1,
        type: 'perfil',
        providerCost: 1500,
        resellerProfit: 2300,
        clientPrice: 3800,
        quality: 'FULL HD 1080P',
        deliveryTime: '🟢 10-15m',
        features: [
          'Resolución Full HD 1080p',
          'PIN Privado de 4 dígitos',
          'Premier League y eventos en vivo'
        ]
      }
    }
  },
  'Crunchyroll': {
    name: 'Crunchyroll Mega Fan',
    quality: 'FULL HD • 4K',
    deliveryTime: '🟢 10-15m',
    badge: 'MEGA FAN • SIMULCAST ANIME',
    deliveryBadge: '🟢 10-15m',
    description: 'Anime simulcast oficial 1 hora después de Japón, sin publicidad y con descargas offline.',
    warranty: 'Garantía Oficial StreamePro',
    features: [
      'Simulcast 1 hora tras emisión en Japón',
      'Anime sin anuncios en toda la app y doblajes latinos',
      'Perfil individual con PIN y descargas offline'
    ],
    highlights: [
      'Simulcast 1 hora tras emisión en Japón',
      'Anime sin anuncios en toda la app y doblajes latinos',
      'Perfil individual con PIN y descargas offline'
    ],
    plans: {
      '1_perfil': {
        label: '1 Perfil Mega Fan (HD / 4K)',
        units: 1,
        type: 'perfil',
        providerCost: 1500,
        resellerProfit: 2300,
        clientPrice: 3800,
        quality: 'FULL HD • 4K',
        deliveryTime: '🟢 10-15m',
        features: [
          'Catálogo completo sin anuncios',
          'Simulcast 1 hora después de Japón',
          'Descargas offline en móvil'
        ]
      }
    }
  },
  'ChatGPT Plus': {
    name: 'ChatGPT Plus IA',
    quality: 'GPT-4o ULTIMATE',
    deliveryTime: '🟢 10-15m',
    badge: 'GPT-4o • CANVAS & SORA',
    deliveryBadge: '🟢 10-15m',
    description: 'Inteligencia Artificial GPT-4o sin límites con Canvas, generación DALL-E y navegación web avanzada.',
    warranty: 'Garantía Oficial StreamePro',
    features: [
      'Acceso prioritario a GPT-4o y Canvas',
      'Análisis avanzado de datos y generación DALL-E',
      'Acceso de alta velocidad garantizado'
    ],
    highlights: [
      'Acceso prioritario a GPT-4o y Canvas',
      'Análisis avanzado de datos y generación DALL-E',
      'Acceso de alta velocidad garantizado'
    ],
    plans: {
      '1_perfil': {
        label: '1 Acceso Plus IA (GPT-4o)',
        units: 1,
        type: 'perfil',
        providerCost: 3000,
        resellerProfit: 3500,
        clientPrice: 6500,
        quality: 'GPT-4o ULTIMATE',
        deliveryTime: '🟢 10-15m',
        features: [
          'Modelo GPT-4o con velocidad prioritaria',
          'Canvas interactivo para código y textos',
          'Generación de imágenes DALL-E 3'
        ]
      }
    }
  },
  'CapCut Pro': {
    name: 'CapCut Pro Edición Video',
    quality: '4K 60FPS PRO',
    deliveryTime: '🟢 10-15m',
    badge: 'PRO EDICIÓN • SIN MARCA',
    deliveryBadge: '🟢 10-15m',
    description: 'Edición de video profesional con efectos VIP, voz IA y exportación sin marca de agua.',
    warranty: 'Garantía Oficial StreamePro',
    features: [
      'Exportación 4K 60fps sin marca de agua',
      'Efectos, plantillas VIP y voz IA ilimitados',
      'Activación directa y soporte garantizado'
    ],
    highlights: [
      'Exportación 4K 60fps sin marca de agua',
      'Efectos, plantillas VIP y voz IA ilimitados',
      'Activación directa y soporte garantizado'
    ],
    plans: {
      '1_perfil': {
        label: '1 Cuenta Pro (1 Mes)',
        units: 1,
        type: 'perfil',
        providerCost: 1500,
        resellerProfit: 2000,
        clientPrice: 3500,
        quality: '4K 60FPS PRO',
        deliveryTime: '🟢 10-15m',
        features: [
          'Sin marca de agua en videos',
          'Todas las funciones y filtros Pro desbloqueados',
          'Espacio en nube de CapCut incluido'
        ]
      }
    }
  },
  'Viki Rakuten': {
    name: 'Viki Pass Standard',
    quality: 'FULL HD 1080P',
    deliveryTime: '🟢 10-15m',
    badge: 'KDRAMA • PASS STANDARD HD',
    deliveryBadge: '🟢 10-15m',
    description: 'Los mejores doramas y dramas asiáticos en Full HD sin anuncios y subtítulos en español.',
    warranty: 'Garantía Oficial StreamePro',
    features: [
      'K-dramas y cine asiático exclusivo',
      'Transmisión en Full HD sin publicidad',
      'Perfil individual privado con PIN'
    ],
    highlights: [
      'K-dramas y cine asiático exclusivo',
      'Transmisión en Full HD sin publicidad',
      'Perfil individual privado con PIN'
    ],
    plans: {
      '1_perfil': {
        label: '1 Perfil Pass Standard HD',
        units: 1,
        type: 'perfil',
        providerCost: 1500,
        resellerProfit: 2300,
        clientPrice: 3800,
        quality: 'FULL HD 1080P',
        deliveryTime: '🟢 10-15m',
        features: [
          'Subtítulos oficiales en español',
          'Sin publicidad durante los episodios',
          'Acceso a producciones Viki Originals'
        ]
      }
    }
  },
  'ViX': {
    name: 'ViX Premium Deportes & Novelas',
    quality: 'FULL HD 1080P',
    deliveryTime: '🟢 10-15m',
    badge: 'VIX PREMIUM • LIGA MX & NOVELAS',
    deliveryBadge: '🟢 10-15m',
    description: 'Fútbol en vivo de Liga MX, novelas exclusivas y series en español sin cortes publicitarios.',
    warranty: 'Garantía Oficial StreamePro',
    features: [
      'Partidos en vivo de Liga MX y deportes premium',
      'Novelas clásicas y estrenos exclusivos sin cortes',
      'Perfil individual con PIN privado'
    ],
    highlights: [
      'Partidos en vivo de Liga MX y deportes premium',
      'Novelas clásicas y estrenos exclusivos sin cortes',
      'Perfil individual con PIN privado'
    ],
    plans: {
      '1_perfil': {
        label: '1 Perfil Premium HD',
        units: 1,
        type: 'perfil',
        providerCost: 1500,
        resellerProfit: 2300,
        clientPrice: 3800,
        quality: 'FULL HD 1080P',
        deliveryTime: '🟢 10-15m',
        features: [
          'Fútbol en directo y deportes en HD',
          'Catálogo completo ViX Originales',
          'PIN privado de 4 dígitos'
        ]
      }
    }
  },
  'DramaBox': {
    name: 'DramaBox VIP Short Series',
    quality: 'VIP UNLIMITED HD',
    deliveryTime: '🟢 10-15m',
    badge: 'VIP SHORT DRAMA • DESBLOQUEADO',
    deliveryBadge: '🟢 10-15m',
    description: 'Miniseries cortas y dramas virales completos con todos los episodios desbloqueados.',
    warranty: 'Garantía Oficial StreamePro',
    features: [
      'Miniseries cortas y dramas virales completos',
      'Episodios desbloqueados sin límite de monedas',
      'Acceso VIP continuo garantizado'
    ],
    highlights: [
      'Miniseries cortas y dramas virales completos',
      'Episodios desbloqueados sin límite de monedas',
      'Acceso VIP continuo garantizado'
    ],
    plans: {
      '1_perfil': {
        label: '1 Cuenta VIP Completa',
        units: 1,
        type: 'perfil',
        providerCost: 1500,
        resellerProfit: 2300,
        clientPrice: 3800,
        quality: 'VIP UNLIMITED HD',
        deliveryTime: '🟢 10-15m',
        features: [
          'Todos los episodios liberados',
          'Sin recarga de monedas',
          'Miniseries virales en HD'
        ]
      }
    }
  },
  'Pornhub': {
    name: 'Pornhub Premium VIP',
    quality: '4K ULTRA HD • 1080P',
    deliveryTime: '🟢 10-15m',
    badge: 'VIP PREMIUM • 4K ULTRA HD',
    deliveryBadge: '🟢 10-15m',
    description: 'Acceso Premium completo a contenido adulto en 1080p y 4K sin publicidad y con total discreción.',
    warranty: 'Garantía Oficial StreamePro',
    features: [
      'Videos Premium en 1080p y 4K sin anuncios',
      'Descargas offline y canales exclusivos',
      'Privacidad y discreción 100% garantizada'
    ],
    highlights: [
      'Videos Premium en 1080p y 4K sin anuncios',
      'Descargas offline y canales exclusivos',
      'Privacidad y discreción 100% garantizada'
    ],
    plans: {
      '1_perfil': {
        label: '1 Cuenta VIP Privada',
        units: 1,
        type: 'perfil',
        providerCost: 1500,
        resellerProfit: 2500,
        clientPrice: 4000,
        quality: '4K ULTRA HD • 1080P',
        deliveryTime: '🟢 10-15m',
        features: [
          'Calidad 1080p y 4K sin publicidad',
          'Descarga de videos para ver offline',
          'Cuenta privada discreta'
        ]
      }
    }
  },
  'FreeReels': {
    name: 'FreeReels VIP Drama',
    quality: 'VIP FULL HD',
    deliveryTime: '🟢 10-15m',
    badge: 'VIP DRAMA • EPISODIOS LIBRES',
    deliveryBadge: '🟢 10-15m',
    description: 'Acceso VIP a episodios de novelas y dramas cortos sin recargas ni publicidad.',
    warranty: 'Garantía Oficial StreamePro',
    features: ['Episodios desbloqueados', 'Sin publicidad', 'Acceso VIP directo'],
    highlights: ['Episodios desbloqueados', 'Sin publicidad', 'Acceso VIP directo'],
    plans: {
      '1_perfil': {
        label: '1 Cuenta VIP Desbloqueada',
        units: 1,
        type: 'perfil',
        providerCost: 1500,
        resellerProfit: 2300,
        clientPrice: 3800,
        quality: 'VIP FULL HD',
        deliveryTime: '🟢 10-15m'
      }
    }
  },
  'NetShort': {
    name: 'NetShort VIP Mini Series',
    quality: 'VIP FULL HD',
    deliveryTime: '🟢 10-15m',
    badge: 'VIP MINI SERIES • HD',
    deliveryBadge: '🟢 10-15m',
    description: 'Miniseries dramáticas y de romance con temporadas completas desbloqueadas.',
    warranty: 'Garantía Oficial StreamePro',
    features: ['Temporadas completas', 'Calidad Full HD', 'Pase VIP total'],
    highlights: ['Temporadas completas', 'Calidad Full HD', 'Pase VIP total'],
    plans: {
      '1_perfil': {
        label: '1 Cuenta VIP Acceso Total',
        units: 1,
        type: 'perfil',
        providerCost: 1500,
        resellerProfit: 2300,
        clientPrice: 3800,
        quality: 'VIP FULL HD',
        deliveryTime: '🟢 10-15m'
      }
    }
  },
  'ReelShort': {
    name: 'ReelShort VIP Series',
    quality: 'VIP FULL HD',
    deliveryTime: '🟢 10-15m',
    badge: 'VIP PASE COMPLETO',
    deliveryBadge: '🟢 10-15m',
    description: 'Pase VIP continuo para las historias y series de ReelShort más populares.',
    warranty: 'Garantía Oficial StreamePro',
    features: ['Series virales completas', 'Sin límite de monedas', 'Acceso permanente'],
    highlights: ['Series virales completas', 'Sin límite de monedas', 'Acceso permanente'],
    plans: {
      '1_perfil': {
        label: '1 Cuenta Pase VIP',
        units: 1,
        type: 'perfil',
        providerCost: 1500,
        resellerProfit: 2300,
        clientPrice: 3800,
        quality: 'VIP FULL HD',
        deliveryTime: '🟢 10-15m'
      }
    }
  }
}

export const PLATFORM_PLANS = DEFAULT_PLATFORM_PLANS

// Configuración Inicial de Revendedor Oficial Base
export const DEFAULT_INITIAL_RESELLERS = [
  { 
    id: 'RES-01', 
    name: 'Distribuidor Oficial StreamePro', 
    storeName: 'StreamePro Store',
    username: 'distribuidor',
    password: '',
    passwordHash: '',
    requiresPasswordSetup: true,
    isActive: true,
    contactNumber: OFFICIAL_PROVIDER_WHATSAPP,
    cbuAlias: 'STREAMEPRO',
    bankName: 'Mercado Pago / Banco',
    holderName: 'Cristian Hejt',
    cuit: '20-00000000-0',
    balance: 50000,
    walletHistory: [],
    shopSlug: 'shopdc',
    shopConfig: {
      enabled: true,
      slug: 'shopdc',
      storeName: 'ShopDC Store',
      tagline: 'Videojuegos Digitales, Tecnología & Streaming Garantizado',
      whatsapp: OFFICIAL_PROVIDER_WHATSAPP,
      bannerText: '¡Activación rápida en 10-60 minutos con garantía oficial StreamePro!',
      catalogMode: 'curated',
      showStreaming: true,
      showCombos: true,
      showGaming: true,
      showPhysical: false,
      enabledStreamingPlatforms: ['Netflix', 'Max', 'Disney+', 'Spotify', 'IPTV'],
      enabledGamingPlatforms: ['PS5', 'PS4']
    }
  }
]

const DEFAULT_PROVIDER_BANK = {
  holderName: 'Cristian Hejt',
  bankName: 'Mercado Pago',
  cuit: '20-00000000-0',
  cbuAlias: 'STREAMEPRO',
  cbuNumber: '0000000000000000000000',
  whatsapp: OFFICIAL_PROVIDER_WHATSAPP,
  email: 'pagos@streampro.com'
}

function getInitialProviderBankSetup() {
  const rawBankInfo = loadDb(DB_KEYS.PROVIDER_BANK, DEFAULT_PROVIDER_BANK)
  const savedBankInfo = {
    ...rawBankInfo,
    holderName: (rawBankInfo?.holderName === 'StreamePro Mayorista Central' || !rawBankInfo?.holderName)
      ? DEFAULT_PROVIDER_BANK.holderName
      : rawBankInfo.holderName,
    cbuAlias: (rawBankInfo?.cbuAlias === 'STREAMEPRO.MAYORISTA' || !rawBankInfo?.cbuAlias)
      ? DEFAULT_PROVIDER_BANK.cbuAlias
      : rawBankInfo.cbuAlias,
    whatsapp: sanitizePhone(rawBankInfo?.whatsapp)
  }
  let savedAccounts = loadDb(DB_KEYS.PROVIDER_BANK_ACCOUNTS, null)

  if (!Array.isArray(savedAccounts) || savedAccounts.length === 0) {
    savedAccounts = [
      {
        id: 'acc_mp_principal',
        name: savedBankInfo.bankName ? `${savedBankInfo.bankName} Principal` : 'Mercado Pago Principal',
        isActive: true,
        holderName: savedBankInfo.holderName || DEFAULT_PROVIDER_BANK.holderName,
        bankName: savedBankInfo.bankName || DEFAULT_PROVIDER_BANK.bankName,
        cuit: savedBankInfo.cuit || DEFAULT_PROVIDER_BANK.cuit,
        cbuAlias: savedBankInfo.cbuAlias || DEFAULT_PROVIDER_BANK.cbuAlias,
        cbuNumber: savedBankInfo.cbuNumber || DEFAULT_PROVIDER_BANK.cbuNumber,
        whatsapp: sanitizePhone(savedBankInfo.whatsapp),
        email: savedBankInfo.email || DEFAULT_PROVIDER_BANK.email,
        notifyEmail: savedBankInfo.notifyEmail || savedBankInfo.email || 'cobros.streampro@gmail.com'
      }
    ]
  } else {
    savedAccounts.forEach(acc => {
      acc.whatsapp = sanitizePhone(acc.whatsapp)
      if (acc.holderName === 'StreamePro Mayorista Central' || !acc.holderName) {
        acc.holderName = savedBankInfo.holderName || DEFAULT_PROVIDER_BANK.holderName
      }
      if (acc.cbuAlias === 'STREAMEPRO.MAYORISTA' || !acc.cbuAlias) {
        acc.cbuAlias = savedBankInfo.cbuAlias || DEFAULT_PROVIDER_BANK.cbuAlias
      }
    })
  }

  // Asegurar que exista al menos una cuenta activa
  const hasActive = savedAccounts.some(a => a.isActive)
  if (!hasActive && savedAccounts.length > 0) {
    savedAccounts[0].isActive = true
  }

  const activeAcc = savedAccounts.find(a => a.isActive) || savedAccounts[0]
  const synchronizedBankInfo = {
    holderName: activeAcc.holderName,
    bankName: activeAcc.bankName,
    cuit: activeAcc.cuit,
    cbuAlias: activeAcc.cbuAlias,
    cbuNumber: activeAcc.cbuNumber,
    whatsapp: sanitizePhone(activeAcc.whatsapp),
    email: activeAcc.email
  }

  return { accounts: savedAccounts, info: synchronizedBankInfo }
}

// Función para restaurar y sanear precios oficiales de catálogo + plataformas faltantes de combos
export function sanitizePricingCatalog(catalog = {}) {
  if (!catalog || typeof catalog !== 'object') return catalog
  const sanitized = { ...catalog }

  // 0. Sincronizar plataformas oficiales de DEFAULT_PLATFORM_PLANS faltantes en el catálogo persistido
  Object.keys(DEFAULT_PLATFORM_PLANS).forEach(plat => {
    if (!sanitized[plat]) {
      sanitized[plat] = JSON.parse(JSON.stringify(DEFAULT_PLATFORM_PLANS[plat]))
    }
  })

  // Eliminar Apple TV+ si quedó de una sincronización previa (no aparece en combos)
  if (sanitized['Apple TV+']) {
    delete sanitized['Apple TV+']
  }

  // 1. Asegurar contenedor independiente de 'Netflix Perfil Extra' SOLO 1 dispositivo ($10.000)
  if (!sanitized['Netflix Perfil Extra']) {
    sanitized['Netflix Perfil Extra'] = JSON.parse(JSON.stringify(DEFAULT_PLATFORM_PLANS['Netflix Perfil Extra']))
  }
  if (sanitized.Netflix?.plans?.perfil_extra) {
    delete sanitized.Netflix.plans.perfil_extra
  }
  if (sanitized['Netflix Perfil Extra']?.plans?.['2_perfiles_extra']) {
    delete sanitized['Netflix Perfil Extra'].plans['2_perfiles_extra']
  }
  if (sanitized['Netflix Perfil Extra']?.plans?.['perfil_extra']) {
    const p = sanitized['Netflix Perfil Extra'].plans['perfil_extra']
    if (!p.clientPrice || p.clientPrice === 6500 || p.clientPrice === 5500) {
      p.clientPrice = 10000
      p.providerCost = 8000
      p.resellerProfit = 2000
      p.units = 1
      p.type = 'perfil_extra'
      p.isCustomPrice = true
      p.label = p.label || '1 Perfil Extra (Sin Bloqueo de Hogar)'
    }
  } else if (sanitized['Netflix Perfil Extra']) {
    sanitized['Netflix Perfil Extra'].plans = JSON.parse(JSON.stringify(DEFAULT_PLATFORM_PLANS['Netflix Perfil Extra'].plans))
  }

  // 2. Restaurar precios exactos cuando existan valores desactualizados o pisados
  if (sanitized.Netflix?.plans) {
    const p1 = sanitized.Netflix.plans['1_perfil']
    if (p1 && (!p1.clientPrice || p1.clientPrice === 7700)) {
      p1.clientPrice = 8500
      p1.providerCost = 4300
      p1.resellerProfit = 4200
    }
    const p2 = sanitized.Netflix.plans['2_dispositivos']
    if (p2 && p2.clientPrice === 13000) {
      p2.clientPrice = 15000
      p2.providerCost = 12000
      p2.resellerProfit = 3000
    }
    const p3 = sanitized.Netflix.plans['3_dispositivos']
    if (p3 && p3.clientPrice === 18500) {
      p3.clientPrice = 20800
      p3.providerCost = 17000
      p3.resellerProfit = 3800
    }
    const p4 = sanitized.Netflix.plans['4_dispositivos']
    if (p4 && p4.clientPrice === 24000) {
      p4.clientPrice = 28100
      p4.providerCost = 26000
      p4.resellerProfit = 2100
    }
  }

  if (sanitized.Max?.plans) {
    const p1 = sanitized.Max.plans['1_perfil']
    if (p1 && !p1.clientPrice) {
      p1.clientPrice = 6000
      p1.providerCost = 2000
      p1.resellerProfit = 4000
    }
    const p2 = sanitized.Max.plans['2_dispositivos']
    if (p2 && p2.clientPrice === 10500) {
      p2.clientPrice = 8000
      p2.providerCost = 6000
      p2.resellerProfit = 1500
    }
    const p3 = sanitized.Max.plans['3_dispositivos']
    if (p3 && p3.clientPrice === 14500) {
      p3.clientPrice = 12000
      p3.providerCost = 8000
      p3.resellerProfit = 1800
    }
    const p4 = sanitized.Max.plans['4_dispositivos']
    if (p4 && p4.clientPrice === 18500) {
      p4.clientPrice = 15200
      p4.providerCost = 13000
      p4.resellerProfit = 2200
    }
  }

  if (sanitized['Disney+']?.plans) {
    const p1 = sanitized['Disney+'].plans['1_perfil']
    if (p1 && (p1.clientPrice === 6500 || p1.clientPrice === 6300 || !p1.clientPrice)) {
      p1.clientPrice = 7200
      p1.providerCost = 2000
      p1.resellerProfit = 5200
    }
    const p2 = sanitized['Disney+'].plans['2_dispositivos']
    if (p2 && p2.clientPrice === 10800) {
      p2.clientPrice = 12300
      p2.providerCost = 8000
      p2.resellerProfit = 2300
    }
  }

  if (sanitized['Prime Video']?.plans?.['1_perfil']) {
    const p = sanitized['Prime Video'].plans['1_perfil']
    if (!p.clientPrice || p.clientPrice === 4800 || p.providerCost === 2800) {
      p.clientPrice = 4200
      p.providerCost = 1500
      p.resellerProfit = 2700
    }
  }

  if (sanitized.IPTV?.plans?.['1_perfil']) {
    const p = sanitized.IPTV.plans['1_perfil']
    if (!p.clientPrice || p.clientPrice === 5500 || p.clientPrice === 6500) {
      p.clientPrice = 7000
      p.providerCost = 3500
      p.resellerProfit = 3500
      p.isCustomPrice = true
      p.label = p.label || '1 Dispositivo / Pantalla'
    }
    if (sanitized.IPTV.name === 'IPTV MagisTV Pro') {
      sanitized.IPTV.name = 'IPTV Pro'
      sanitized.IPTV.badge = sanitized.IPTV.badge || '4K ULTRA HD • HDR10'
      sanitized.IPTV.deliveryBadge = sanitized.IPTV.deliveryBadge || '🟢 10-15m'
    }
  }

  if (sanitized['YouTube Premium']?.plans?.['1_perfil']) {
    const p = sanitized['YouTube Premium'].plans['1_perfil']
    if (!p.clientPrice || p.clientPrice === 4500) {
      p.clientPrice = 4400
      p.providerCost = 1500
      p.resellerProfit = 2900
    }
  }

  if (sanitized['Canva Pro']?.plans?.['1_perfil']) {
    const p = sanitized['Canva Pro'].plans['1_perfil']
    if (!p.clientPrice || p.clientPrice === 4900) {
      p.clientPrice = 4500
      p.providerCost = 2000
      p.resellerProfit = 2500
    }
  }

  return enrichPricingCatalogWithOfficialAR(sanitized)
}

export const useAdminStore = defineStore('admin', {
  state: () => {
    const initialBank = getInitialProviderBankSetup()
    return {
      // Credenciales Maestras de Administrador (sin secretos en código fuente)
      adminAuth: (() => {
        const auth = loadDb(DB_KEYS.ADMIN_AUTH, {
          username: 'admin',
          password: '',
          passwordHash: '',
          requiresInitialSetup: false,
          name: 'Administrador Principal',
          whatsapp: OFFICIAL_PROVIDER_WHATSAPP
        })
        auth.whatsapp = sanitizePhone(auth.whatsapp)
        if (!auth.username) auth.username = 'admin'
        return auth
      })(),

      adminSessionToken: '',
      serverAuthStatus: {
        checked: false,
        serverConfigured: false,
        telegramServerConfigured: false,
        mpServerConfigured: false,
        mpWebhookSecretConfigured: false
      },

      // Configuración de Notificaciones Automáticas por Telegram Bot (gestionadas por servidor Vercel Env)
      telegramConfig: (() => {
        const conf = loadDb(DB_KEYS.TELEGRAM_CONFIG, {
          botToken: '',
          chatId: '',
          enabled: true
        })
        if (conf.enabled === undefined) conf.enabled = true
        return conf
      })(),

      // Configuración de Pasarela Mercado Pago Checkout Pro
      mercadoPagoConfig: (() => {
        const conf = loadDb(DB_KEYS.MERCADOPAGO_CONFIG, {
          accessToken: '',
          publicKey: '',
          enabled: true
        })
        if (conf.enabled === undefined) conf.enabled = true
        return conf
      })(),

      // Configuración de Sincronización en la Nube con Firebase Firestore
      firebaseConfig: (() => {
        const conf = loadDb(DB_KEYS.FIREBASE_CONFIG, {
          apiKey: 'AIzaSyBOk3oDY6--EKyETxAfKzRAwasF_HAXMZM',
          authDomain: 'streamepro-6f5a3.firebaseapp.com',
          projectId: 'streamepro-6f5a3',
          storageBucket: 'streamepro-6f5a3.firebasestorage.app',
          messagingSenderId: '55882803488',
          appId: '1:55882803488:web:dd4693a750541ce154cf45',
          measurementId: 'G-DVRKEHEERZ',
          enabled: true
        })
        if (!conf.apiKey || !conf.projectId) {
          conf.apiKey = 'AIzaSyBOk3oDY6--EKyETxAfKzRAwasF_HAXMZM'
          conf.authDomain = 'streamepro-6f5a3.firebaseapp.com'
          conf.projectId = 'streamepro-6f5a3'
          conf.storageBucket = 'streamepro-6f5a3.firebasestorage.app'
          conf.messagingSenderId = '55882803488'
          conf.appId = '1:55882803488:web:dd4693a750541ce154cf45'
          conf.measurementId = 'G-DVRKEHEERZ'
          conf.enabled = true
        }
        return conf
      })(),

      // Catálogo de Productos Virtuales y Precios persistente
      pricingCatalog: (() => {
        const loaded = loadDb(DB_KEYS.PRICING_CATALOG, DEFAULT_PLATFORM_PLANS) || {}
        const sanitized = sanitizePricingCatalog(loaded)
        saveDb(DB_KEYS.PRICING_CATALOG, sanitized)
        return sanitized
      })(),

      // Revendedores reales generados desde el panel con usuario, contraseña y datos bancarios
      resellers: (() => {
        const loaded = loadDb(DB_KEYS.RESELLERS, DEFAULT_INITIAL_RESELLERS)
        if (!Array.isArray(loaded) || loaded.length === 0) {
          saveDb(DB_KEYS.RESELLERS, DEFAULT_INITIAL_RESELLERS)
          return JSON.parse(JSON.stringify(DEFAULT_INITIAL_RESELLERS))
        }
        return loaded
      })(),

      // Historial global de transacciones de billetera cargadas desde Admin (Inicia limpio en producción)
      walletTransactions: loadDb(DB_KEYS.WALLET_TRANSACTIONS, []),

      // Cuentas Bancarias registradas del PROVEEDOR (Multi-Cuenta con opción de cambiar de cuenta activa)
      providerBankAccounts: initialBank.accounts,

      // Datos de transferencia bancaria oficial del PROVEEDOR (Sincronizado con la cuenta activa)
      providerBankInfo: initialBank.info,

    // Transferencias detectadas por correo (Estilo Wanderlust)
    bankTransfers: loadDb(DB_KEYS.BANK_TRANSFERS, []),

    // Alertas emitidas por el Proveedor hacia los Revendedores (Limpio en producción)
    resellerAlerts: loadDb(DB_KEYS.RESELLER_ALERTS, []),

    // Solicitudes de Renovación emitidas por clientes (Limpio en producción)
    renewalRequests: loadDb(DB_KEYS.RENEWAL_REQUESTS, []),

    // INVENTARIO VIRTUAL: Cuentas maestras mayoristas con perfiles y PINs (Limpio en producción)
    inventory: loadDb(DB_KEYS.INVENTORY, []),

    // PEDIDOS VIRTUALES: Órdenes de streaming y gaming (Limpio en producción con auto-sanitización)
    orders: (() => {
      const raw = loadDb(DB_KEYS.ORDERS, [])
      if (!Array.isArray(raw)) return []
      let hadRepairs = false
      const sanitized = raw.map(o => {
        if (!o) return o
        if (isPackageOrder(o)) {
          if (o.orderType !== 'package' || o.category !== 'Streaming' || o.gameTitle || !o.isPackage) {
            o.orderType = 'package'
            o.isPackage = true
            o.category = 'Streaming'
            delete o.gameTitle
            delete o.gamePlatform
            delete o.licenseType
            delete o.licenseLabel
            delete o.fulfillmentProvider
            hadRepairs = true
          }
          return o
        }

        if (isGamingOrder(o)) {
          o.orderType = 'gaming'
          o.category = 'Videojuegos Digitales'
          if (!o.gamePlatform) o.gamePlatform = 'PS4 / PS5'
          const platStr = String(o.platform || '').trim()

          if (!o.gameTitle) {
            if (platStr && !['PS4 / PS5', 'PS4', 'PS5', 'PlayStation'].includes(platStr)) {
              o.gameTitle = platStr.replace(/\s*\((PS4|PS5|PS4\s*\/\s*PS5|PlayStation)\)/i, '').trim()
            } else {
              o.gameTitle = 'Juego PlayStation (Pendiente Asignar Nombre)'
            }
          }

          if (o.gameTitle && (!platStr || ['PS4 / PS5', 'PS4', 'PS5', 'PlayStation'].includes(platStr))) {
            o.platform = `${o.gameTitle} (${o.gamePlatform})`
          }
          return o
        }

        if (!o.orderType || o.orderType === 'single') o.orderType = 'streaming'
        if (!o.category) o.category = 'Streaming'
        return o
      })
      if (hadRepairs) {
        saveDb(DB_KEYS.ORDERS, sanitized)
      }
      return sanitized
    })(),

    // CATÁLOGO Y PEDIDOS DE PRODUCTOS FÍSICOS (Sincronizado con revende.com.ar y Gestión Admin)
    physicalProducts: (() => {
      const stored = loadDb(DB_KEYS.PHYSICAL_PRODUCTS, null)
      if (Array.isArray(stored) && stored.length >= 140 && stored[0]?.source === 'revende.com.ar') {
        const hasPages = stored.some(p => p.adminOnly || p.categoryId === 'paginas')
        if (hasPages) return stored
      }
      const initial = physicalProductsData.map(p => ({
        ...p,
        image: p.image || '',
        priceNumeric: p.priceNumeric || parseArgentinePrice(p.price)
      }))
      saveDb(DB_KEYS.PHYSICAL_PRODUCTS, initial)
      return initial
    })(),
    physicalCategories: (() => {
      const stored = loadDb(DB_KEYS.PHYSICAL_CATEGORIES, null)
      if (Array.isArray(stored) && stored.length > 0 && stored.some(c => c.id === 'paginas')) {
        return stored
      }
      const initial = physicalCategoriesData.filter(c => parseInt(c.cantidad || '0') > 0 || c.adminOnly)
      saveDb(DB_KEYS.PHYSICAL_CATEGORIES, initial)
      return initial
    })(),
    physicalOrders: loadDb(DB_KEYS.PHYSICAL_ORDERS, []),

    // DIRECTORIO CENTRAL DE USUARIOS REGISTRADOS (Clientes y Distribuidores)
    registeredUsers: (() => {
      const stored = loadDb(DB_KEYS.REGISTERED_USERS, null)
      const defaultAdmin = {
        id: 'USR-PROV-01',
        clientNumber: 'ADM-001',
        name: 'Administrador StreamePro',
        phone: OFFICIAL_PROVIDER_WHATSAPP,
        email: 'soporte@streamepro.me',
        role: 'provider',
        status: 'Verificado',
        pin: '2026',
        ordersCount: 0,
        totalSpent: 0,
        registeredAt: '2026-10-01',
        lastActive: '2026-11-16',
        resellerId: 'DIRECT'
      }
      if (Array.isArray(stored) && stored.length > 0) {
        let modified = false
        stored.forEach(u => {
          if (u.phone && (u.phone.includes('5659321') || u.phone.includes('565-9321'))) {
            u.phone = u.phone.replace(/565-?9321/, '565-8321')
            modified = true
          }
        })
        if (modified) saveDb(DB_KEYS.REGISTERED_USERS, stored)
        return stored
      }
      saveDb(DB_KEYS.REGISTERED_USERS, [defaultAdmin])
      return [defaultAdmin]
    })(),

    // SOLICITUDES DE POSTULACIÓN DE NUEVOS REVENDEDORES DESDE EL LANDING PAGE
    resellerApplications: loadDb(DB_KEYS.RESELLER_APPLICATIONS, []),

    // PAQUETES Y COMBOS VIRTUALES OFICIALES (32 COMBOS DE STREAMING, INTERNET Y PANELES)
    packages: (() => {
      const stored = loadDb(DB_KEYS.PACKAGES, null)
      const freshOfficial = getFreshOfficialCombos()
      if (stored && Array.isArray(stored) && stored.length > 0) {
        const merged = stored.map(p => {
          const officialMatch = freshOfficial.find(f => f.id === p.id || (p.sku && f.sku === p.sku))
          if (officialMatch && !p.isManualPrice) {
            return {
              ...officialMatch,
              image: p.image || officialMatch.image || '/flyers/combos/combo-default.jpg',
              options: (Array.isArray(p.options) && p.options.length > 0 && (!officialMatch.options || officialMatch.options.length === 0)) ? p.options : officialMatch.options,
              active: p.active !== false
            }
          }
          return { ...p, image: p.image || '/flyers/combos/combo-default.jpg' }
        })
        freshOfficial.forEach(off => {
          if (!merged.some(m => m.id === off.id || (off.sku && m.sku === off.sku))) {
            merged.push(off)
          }
        })
        saveDb(DB_KEYS.PACKAGES, merged)
        return merged
      }
      saveDb(DB_KEYS.PACKAGES, freshOfficial)
      return freshOfficial
    })(),

    // Visibilidad de la tienda pública y del catálogo físico (Mostrar u Ocultar tienda desde el Panel Admin)
    isStoreVisible: (() => {
      const stored = loadDb(DB_KEYS.STORE_SETTINGS, null)
      if (stored && typeof stored.isStoreVisible === 'boolean') {
        return stored.isStoreVisible
      }
      return true
    })(),
    isPhysicalStoreVisible: (() => {
      const stored = loadDb(DB_KEYS.STORE_SETTINGS, null)
      if (stored && typeof stored.isPhysicalStoreVisible === 'boolean') {
        return stored.isPhysicalStoreVisible
      }
      return false
    })(),
    gamingStoreMarginPercent: (() => {
      const stored = loadDb(DB_KEYS.STORE_SETTINGS, null)
      if (stored && typeof stored.gamingStoreMarginPercent === 'number') {
        return stored.gamingStoreMarginPercent
      }
      return 20 // Default 20% markup de la tienda sobre costo de videojuegos
    })(),
    gamingResellerCommissionPercent: (() => {
      const stored = loadDb(DB_KEYS.STORE_SETTINGS, null)
      if (stored && typeof stored.gamingResellerCommissionPercent === 'number') {
        return stored.gamingResellerCommissionPercent
      }
      return 10 // Default 10% comisión de PVP para revendedores en videojuegos
    })(),
    gamingMinResellerProfit: (() => {
      const stored = loadDb(DB_KEYS.STORE_SETTINGS, null)
      if (stored && typeof stored.gamingMinResellerProfit === 'number') {
        return stored.gamingMinResellerProfit
      }
      return 1000 // Ganancia mínima garantizada al revendedor en ARS
    })(),

    // CATÁLOGO DE VIDEOJUEGOS DIGITALES (Starter ultra-liviano; el catálogo completo se carga bajo demanda)
    isGamingCatalogLoaded: false,
    isLoadingGamingCatalog: false,
    _gamingCatalogVersion: 0,
    totalCatalogGamingCount: 15328,
    gamingProducts: (() => buildMergedGamingCatalog(INITIAL_GAMING_PRODUCTS))(),
    gamingCategories: (() => {
      const stored = loadDb(DB_KEYS.GAMING_CATEGORIES, null)
      if (Array.isArray(stored) && stored.length > 0) {
        return stored
      }
      const initial = (gamingCategoriesData && gamingCategoriesData.length > 0) 
        ? gamingCategoriesData 
        : ['Todas', 'PS5', 'PS4', 'Lanzamientos', 'Acción & Aventura', 'Deportes', 'Lucha', 'Rol & Aventura', 'Survival Horror', 'Plataformas', 'Membresías']
      saveDb(DB_KEYS.GAMING_CATEGORIES, initial)
      return initial
    })(),
    gamingSubcategories: (() => {
      const stored = loadDb(DB_KEYS.GAMING_SUBCATEGORIES, null)
      if (stored && typeof stored === 'object' && Object.keys(stored).length > 0) {
        return stored
      }
      const initial = gamingSubcategoriesData || {}
      saveDb(DB_KEYS.GAMING_SUBCATEGORIES, initial)
      return initial
    })(),
    gamingProviders: GAMING_PROVIDERS,
    gamingProviderSites: (() => {
      const stored = loadDb(DB_KEYS.GAMING_PROVIDER_SITES, null)
      const defaults = (DEFAULT_GAMING_PROVIDER_SITES || []).map(s => ({ ...s }))
      if (Array.isArray(stored) && stored.length > 0) {
        const storedMap = new Map(stored.filter(Boolean).map(s => [s.key, s]))
        const merged = defaults.map(def => storedMap.has(def.key) ? { ...def, ...storedMap.get(def.key), key: def.key, isDefault: true } : def)
        stored.forEach(s => {
          if (s && s.key && !defaults.some(d => d.key === s.key)) merged.push(s)
        })
        return merged
      }
      saveDb(DB_KEYS.GAMING_PROVIDER_SITES, defaults)
      return defaults
    })(),
    gamingProviderTxtLists: (() => {
      const stored = loadDb(DB_KEYS.GAMING_PROVIDER_TXT_LISTS, [])
      return Array.isArray(stored) ? stored : []
    })(),
    lastGamingScrapeTime: loadDb(DB_KEYS.GAMING_LAST_SCRAPE, null),
    promoCodes: (() => {
      const stored = loadDb(DB_KEYS.PROMO_CODES, null)
      const officialWelcome = { code: 'BIENVENIDO', type: 'percent', value: 10, scope: 'all', minAmount: 0, maxUses: 500, uses: 0, active: true, description: '10% OFF bienvenida (ACTIVO PARA NUEVOS USUARIOS)' }
      const officialWelcome10 = { code: 'BIENVENIDO10', type: 'percent', value: 10, scope: 'all', minAmount: 0, maxUses: 500, uses: 0, active: true, description: '10% OFF bienvenida (ACTIVO PARA NUEVOS USUARIOS)' }
      if (Array.isArray(stored) && stored.length > 0) {
        // Garantizar que cupón BIENVENIDO 10% esté activo para nuevos usuarios
        const hasBienvenido = stored.some(c => c.code === 'BIENVENIDO')
        if (!hasBienvenido) {
          stored.unshift(officialWelcome)
          saveDb(DB_KEYS.PROMO_CODES, stored)
        } else {
          const b = stored.find(c => c.code === 'BIENVENIDO')
          if (b) {
            b.active = true
            b.value = 10
            b.description = '10% OFF bienvenida (ACTIVO PARA NUEVOS USUARIOS)'
            saveDb(DB_KEYS.PROMO_CODES, stored)
          }
        }
        return stored
      }
      const defaults = [
        officialWelcome,
        officialWelcome10,
        { code: 'GAMER5', type: 'percent', value: 5, scope: 'gaming', minAmount: 10000, maxUses: 300, uses: 0, active: true, description: '5% OFF extra en Videojuegos PS5/PS4/PS3' }
      ]
      saveDb(DB_KEYS.PROMO_CODES, defaults)
      return defaults
    })(),
    supportTickets: loadDb(DB_KEYS.SUPPORT_TICKETS, []),
    marketingCampaign: (() => {
      const stored = loadDb(DB_KEYS.MARKETING_CAMPAIGN, null)
      return sanitizePostBlackFridayCampaign(stored)
    })(),
    discountUsers: loadDb(DB_KEYS.DISCOUNT_USERS, []),
    discountApplications: loadDb(DB_KEYS.DISCOUNT_APPLICATIONS, []),
    discountCreditsLog: loadDb(DB_KEYS.DISCOUNT_CREDITS_LOG, []),
    giveaways: (() => {
      const loaded = loadDb(DB_KEYS.GIVEAWAYS, [])
      const validLoaded = Array.isArray(loaded)
        ? loaded.filter(g => g && g.id && (g.id.startsWith('SPRO-GIVEAWAY-') || g.id.startsWith('SOR-')))
        : []
      const mapById = new Map(validLoaded.map(g => [g.id, g]))
      DEFAULT_PRODUCTION_GIVEAWAYS.forEach(def => {
        if (!mapById.has(def.id)) mapById.set(def.id, { ...def })
      })
      const merged = Array.from(mapById.values())
      if (JSON.stringify(loaded) !== JSON.stringify(merged)) {
        saveDb(DB_KEYS.GIVEAWAYS, merged)
      }
      return merged
    })(),
    giveawayEntries: (() => {
      const entries = loadDb(DB_KEYS.GIVEAWAY_ENTRIES, [])
      if (!Array.isArray(entries)) return []
      return entries.filter(e => e && e.giveawayId && (e.giveawayId.startsWith('SPRO-GIVEAWAY-') || e.giveawayId.startsWith('SOR-')))
    })(),
    customerReviews: (() => {
      const stored = loadDb(DB_KEYS.CUSTOMER_REVIEWS, null)
      if (stored && Array.isArray(stored) && stored.length > 0) return stored
      saveDb(DB_KEYS.CUSTOMER_REVIEWS, INITIAL_CUSTOMER_REVIEWS)
      return getFreshCustomerReviews()
    })(),

    // TARJETAS DE REGALO OFICIALES (GIFT CARDS)
    giftCards: (() => {
      const stored = loadDb(DB_KEYS.GIFT_CARDS, null)
      if (stored && Array.isArray(stored) && stored.length > 0) return stored
      const initialCards = [
        {
          id: 'GIFT-OFFICIAL-20K',
          code: 'GIFT-STP-PROMO-20K',
          amount: 20000,
          price: 19000,
          discountPercent: 5,
          discountAmount: 1000,
          senderName: 'StreamePro Oficial',
          recipientName: 'Comunidad StreamePro',
          recipientPhone: '',
          message: '¡Bienvenido a StreamePro! Tarjeta de regalo oficial para canjear por streaming, juegos o combos.',
          theme: 'neon',
          status: 'active',
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
          redeemedBy: null,
          redeemedAt: null,
          createdBy: 'admin'
        },
        {
          id: 'GIFT-OFFICIAL-50K',
          code: 'GIFT-STP-VIP-50K',
          amount: 50000,
          price: 42500,
          discountPercent: 15,
          discountAmount: 7500,
          senderName: 'StreamePro VIP',
          recipientName: 'Cliente Distinguido',
          recipientPhone: '',
          message: 'Tarjeta VIP StreamePro. Válida para suscripciones 4K, videojuegos PS5/PS4 y combos.',
          theme: 'luxury',
          status: 'active',
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
          redeemedBy: null,
          redeemedAt: null,
          createdBy: 'admin'
        }
      ]
      saveDb(DB_KEYS.GIFT_CARDS, initialCards)
      return initialCards
    })(),

    // BILLETERAS DE CLIENTES PERSISTENTES (Saldo canjeable en compras)
    customerWallets: loadDb(DB_KEYS.CUSTOMER_WALLETS, {}),

    // MÉTRICAS DE MARKETING, CLICS Y RASTREO
    marketingClicks: loadDb(DB_KEYS.MARKETING_CLICKS, []),

    // CONFIGURACIÓN DE BUSCADORES Y SEO
    seoConfig: (() => {
      const stored = loadDb(DB_KEYS.SEO_CONFIG, null)
      const defaults = {
        siteTitle: 'StreamePro Oficial | Streaming 4K, Juegos PS5/PS4 y Tecnología en Argentina',
        metaDescription: 'Tienda Oficial de Streaming 4K Ultra HD y Cuentas Digitales PlayStation en Argentina. Activación express 10-60m, PIN privado, garantía total y medios de pago locales.',
        keywords: 'streaming argentina, cuentas netflix argentina, juegos ps5 digitales, combos streaming, disney plus, max hbo, playstation cuentas primarias',
        canonicalUrl: 'https://streamepro.me',
        ogImage: 'https://streamepro.me/flyers/combos/plaque-template-cyber.webp'
      }
      return stored && typeof stored === 'object' ? { ...defaults, ...stored } : defaults
    })()
  }},
  getters: {
    activeGiftCards: (state) => (state.giftCards || []).filter(c => c.status === 'active'),
    redeemedGiftCards: (state) => (state.giftCards || []).filter(c => c.status === 'redeemed'),
    activeGiveaways: (state) => (state.giveaways || []).filter(g => g.status === 'active'),
    visibleGiveaways: (state) => (state.giveaways || []).filter(g => g.status && g.status !== 'draft' && (g.resellerRef === 'DIRECT' || !g.resellerRef || g.isOfficial === true)),
    activeDiscountUsers: (state) => (state.discountUsers || []).filter(u => u.status === 'active'),
    pendingDiscountApplications: (state) => (state.discountApplications || []).filter(a => a.status === 'pending'),
    marketingMetrics: (state) => {
      const allOrders = [...(state.orders || []), ...(state.physicalOrders || [])]
      const promoOrders = allOrders.filter(o => Boolean(o.promoCode))
      const totalPromoSales = promoOrders.reduce((acc, o) => acc + Number(o.clientPrice || o.totalAmount || o.total || 0), 0)
      const totalDiscountsGiven = promoOrders.reduce((acc, o) => acc + Number(o.promoDiscountAmount || 0), 0)
      const totalPendingRewards = (state.discountUsers || []).reduce((acc, u) => acc + Number(u.pendingCredit || 0), 0)
      const totalCreditBalance = (state.discountUsers || []).reduce((acc, u) => acc + Number(u.creditBalance || 0), 0)
      const validGiveawayEntries = (state.giveawayEntries || []).filter(e => e.status !== 'disqualified')
      const totalGiveawayTickets = validGiveawayEntries.reduce((acc, e) => acc + Number(e.ticketsCount || 1), 0)
      const totalMarketingClicks = (state.marketingClicks || []).length
      return {
        promoOrdersCount: promoOrders.length,
        totalMarketingClicks,
        totalPromoSales,
        totalDiscountsGiven,
        activeDiscountUsersCount: (state.discountUsers || []).filter(u => u.status === 'active').length,
        pendingDiscountApplicationsCount: (state.discountApplications || []).filter(a => a.status === 'pending').length,
        totalPendingRewards,
        totalCreditBalance,
        activeGiveawaysCount: (state.giveaways || []).filter(g => g.status === 'active').length,
        totalGiveawayTickets
      }
    },
    totalInvestment: (state) => state.inventory.reduce((acc, item) => acc + (Number(item.cost) || 0), 0),
    totalProviderRevenue: (state) => state.orders.filter(o => o.status === 'Dispatched').reduce((acc, o) => acc + (o.providerCost || 0), 0),
    availableStock: (state) => state.inventory.filter(i => i.status === 'Available').length,
    pendingOrders: (state) => state.orders.filter(o => o.status === 'Waiting Provider'),
    pendingRenewals: (state) => state.renewalRequests.filter(r => r.status === 'Pending Provider'),
    pendingPhysicalOrders: (state) => state.physicalOrders.filter(o => o.status === 'Pendiente'),
    receivedPhysicalOrders: (state) => state.physicalOrders.filter(o => o.status === 'Recibido'),
    confirmedPhysicalOrders: (state) => state.physicalOrders.filter(o => o.status === 'Confirmado' || o.status === 'Aprobado'),
    approvedPhysicalOrders: (state) => state.physicalOrders.filter(o => o.status === 'Confirmado' || o.status === 'Aprobado'),
    cancelledPhysicalOrders: (state) => state.physicalOrders.filter(o => o.status === 'Cancelado'),
    pendingResellerApplications: (state) => (state.resellerApplications || []).filter(a => a.status === 'pending'),
    approvedResellerApplications: (state) => (state.resellerApplications || []).filter(a => a.status === 'approved'),
    directOrders: (state) => (state.orders || []).filter(o => o.resellerId === 'DIRECT' || !o.resellerId),
    resellerOrders: (state) => (state.orders || []).filter(o => o.resellerId && o.resellerId !== 'DIRECT'),
    streamingBrandMeta: () => STREAMING_BRAND_METADATA,
    streamingProducts: (state) => {
      const catalog = state.pricingCatalog || {}
      const list = []
      let nextId = 1
      Object.keys(catalog).forEach(platKey => {
        const platData = catalog[platKey] || {}
        const meta = getStreamingBrandMeta(platKey) || {}
        list.push({
          id: platData.id || nextId++,
          name: platData.name || platKey,
          platform: platKey,
          category: platData.category || 'Streaming',
          badge: platData.badge || platData.quality || meta.badge || '4K ULTRA HD',
          deliveryTime: platData.deliveryBadge || platData.deliveryTime || meta.deliveryBadge || '🟢 10-15m',
          description: platData.description || `Suscripción oficial a ${platKey} con garantía y PIN privado.`,
          features: (Array.isArray(platData.highlights) && platData.highlights.length) 
            ? platData.highlights 
            : ((Array.isArray(platData.features) && platData.features.length) 
              ? platData.features 
              : (meta.highlights || ['Entrega rápida garantizada', 'PIN privado de 4 dígitos', 'Garantía oficial'])),
          plans: platData.plans || {},
          requiresActivationEmail: Boolean(platData.requiresActivationEmail || platKey === 'Canva Pro' || platKey === 'YouTube Premium')
        })
      })
      return list
    },
    totalGamingProductsCount: (state) => {
      return state.isGamingCatalogLoaded ? (state.gamingProducts?.length || 15328) : 15328
    },
    processedGamingProducts: (state) => {
      const list = state.gamingProducts || []
      const storeMargin = Number(state.gamingStoreMarginPercent ?? 20)
      const resellerCommission = Number(state.gamingResellerCommissionPercent ?? 10)
      const minProfit = Number(state.gamingMinResellerProfit ?? 1000)
      const sitesVer = (state.gamingProviderSites || []).map(s => `${s.key}:${s.enabled}:${s.includeInPvp}`).join('|')
      const currentKey = `${list.length}_${state._gamingCatalogVersion || 0}_${storeMargin}_${resellerCommission}_${minProfit}_${sitesVer}`

      if (_cachedGamingResult && _cachedGamingKey === currentKey) {
        return _cachedGamingResult
      }

      const sites = state.gamingProviderSites || DEFAULT_GAMING_PROVIDER_SITES
      const processed = list.map(p => processGamingProduct(p, storeMargin, resellerCommission, minProfit, sites))
      _cachedGamingResult = deduplicateGamingProducts(processed)
      _cachedGamingKey = currentKey
      return _cachedGamingResult
    },

    gamingPricingSummary(state) {
      const storeMargin = Number(state.gamingStoreMarginPercent ?? 20)
      const resellerCommission = Number(state.gamingResellerCommissionPercent ?? 10)
      const minProfit = Number(state.gamingMinResellerProfit ?? 1000)
      const sites = state.gamingProviderSites || DEFAULT_GAMING_PROVIDER_SITES
      const processed = state.processedGamingProducts || []
      const currentKey = `${processed.length}_${state._gamingCatalogVersion || 0}_${storeMargin}_${resellerCommission}_${minProfit}`

      if (_cachedGamingSummaryResult && _cachedGamingSummaryKey === currentKey) {
        return _cachedGamingSummaryResult
      }

      let totalPrimaryCost = 0
      let totalSecondaryCost = 0
      let totalPrimaryPVP = 0
      let totalSecondaryPVP = 0
      let totalPrimaryResellerProfit = 0
      let totalSecondaryResellerProfit = 0
      let totalRealProfitPrimary = 0
      let totalRealNetPrimary = 0
      let totalArbitrageExtra = 0
      let withDiffCount = 0
      let multiSiteCount = 0
      let count = Math.max(1, processed.length)

      processed.forEach(g => {
        totalPrimaryCost += Number(g.baseCostPrimary || 0)
        totalSecondaryCost += Number(g.baseCostSecondary || 0)
        totalPrimaryPVP += Number(g.effectivePrimaryPrice || 0)
        totalSecondaryPVP += Number(g.effectiveSecondaryPrice || 0)
        totalPrimaryResellerProfit += Number(g.resellerPrimaryProfit || 0)
        totalSecondaryResellerProfit += Number(g.resellerSecondaryProfit || 0)
        totalRealProfitPrimary += Number(g.actualStoreProfitPrimary ?? g.storeGrossMarginPrimary ?? 0)
        totalRealNetPrimary += Number(g.actualNetProfitWithReseller ?? g.storeNetPrimaryWithReseller ?? 0)
        totalArbitrageExtra += Number(g.arbitrageExtraProfit || 0)
        if ((g.diffPrimary || 0) > 0) withDiffCount++
        if ((g.providerCount || 0) >= 2) multiSiteCount++
      })

      const avgPrimaryCost = Math.round(totalPrimaryCost / count)
      const avgPrimaryPVP = Math.round(totalPrimaryPVP / count)
      const avgPrimaryStoreProfit = Math.max(0, avgPrimaryPVP - avgPrimaryCost)
      const avgPrimaryResellerProfit = Math.round(totalPrimaryResellerProfit / count)
      const avgPrimaryNetStore = Math.max(0, avgPrimaryStoreProfit - avgPrimaryResellerProfit)
      const avgRealProfitPrimary = Math.round(totalRealProfitPrimary / count)
      const avgRealNetPrimary = Math.round(totalRealNetPrimary / count)
      const avgArbitrageExtra = Math.round(totalArbitrageExtra / count)

      const avgSecondaryCost = Math.round(totalSecondaryCost / count)
      const avgSecondaryPVP = Math.round(totalSecondaryPVP / count)
      const avgSecondaryStoreProfit = Math.max(0, avgSecondaryPVP - avgSecondaryCost)
      const avgSecondaryResellerProfit = Math.round(totalSecondaryResellerProfit / count)
      const avgSecondaryNetStore = Math.max(0, avgSecondaryStoreProfit - avgSecondaryResellerProfit)

      const activeSitesCount = (sites || []).filter(s => s.enabled !== false).length
      const pvpSitesCount = (sites || []).filter(s => s.enabled !== false && s.includeInPvp !== false).length

      const result = {
        totalGames: processed.length,
        totalCatalogCount: state.isGamingCatalogLoaded ? processed.length : 15328,
        storeMarginPercent: storeMargin,
        resellerCommissionPercent: resellerCommission,
        minResellerProfit: minProfit,
        avgPrimaryCost,
        avgPrimaryPVP,
        avgPrimaryStoreProfit,
        avgPrimaryResellerProfit,
        avgPrimaryNetStore,
        avgRealProfitPrimary,
        avgRealNetPrimary,
        avgArbitrageExtra,
        withDiffCount,
        multiSiteCount,
        activeSitesCount,
        pvpSitesCount,
        avgSecondaryCost,
        avgSecondaryPVP,
        avgSecondaryStoreProfit,
        avgSecondaryResellerProfit,
        avgSecondaryNetStore
      }

      _cachedGamingSummaryResult = result
      _cachedGamingSummaryKey = currentKey
      return result
    },

    gamingSitesStats: (state) => {
      const sites = state.gamingProviderSites || DEFAULT_GAMING_PROVIDER_SITES
      const processed = state.processedGamingProducts || []

      const statsMap = new Map()
      sites.forEach(s => {
        statsMap.set(s.key, {
          ...s,
          count: 0,
          sumCostPrimary: 0,
          avgCostPrimary: 0,
          highestLeaderCount: 0,
          cheapestBuyerCount: 0
        })
      })

      processed.forEach(g => {
        const listProvs = g.activeProvidersList || []
        listProvs.forEach(p => {
          if (!statsMap.has(p.key)) {
            statsMap.set(p.key, {
              key: p.key,
              name: p.name,
              shortName: p.shortName,
              badge: p.name,
              url: p.url || '',
              whatsapp: p.whatsapp || '',
              tagColor: p.tagColor || 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
              enabled: true,
              includeInPvp: p.includeInPvp !== false,
              isDefault: false,
              notes: 'Sitio detectado en catálogo',
              count: 0,
              sumCostPrimary: 0,
              avgCostPrimary: 0,
              highestLeaderCount: 0,
              cheapestBuyerCount: 0
            })
          }
          const entry = statsMap.get(p.key)
          entry.count++
          entry.sumCostPrimary += Number(p.costPrimary || 0)
          if (p.isHighestPvpDriver) entry.highestLeaderCount++
          if (p.isCheapest) entry.cheapestBuyerCount++
        })
      })

      return Array.from(statsMap.values()).map(s => ({
        ...s,
        avgCostPrimary: s.count > 0 ? Math.round(s.sumCostPrimary / s.count) : 0
      }))
    },
    gamingOrders: (state) => (state.orders || []).filter(o => isGamingOrder(o)),

    gamingSalesStats: (state) => {
      const orders = (state.orders || []).filter(o => isGamingOrder(o))
      let totalBilled = 0
      let totalCost = 0
      let totalProfit = 0
      let pendingCount = 0
      let dispatchedCount = 0
      let primaryCount = 0
      let secondaryCount = 0
      let argPlayCount = 0
      let jdaCount = 0

      orders.forEach(o => {
        const price = Number(o.clientPrice || o.totalAmount || 0)
        const cost = Number(o.providerCost || 0)
        const profit = Number(o.resellerProfit || (price - cost) || 0)

        totalBilled += price
        totalCost += cost
        totalProfit += Math.max(0, profit)

        if (o.status === 'Dispatched' || o.status === 'Entregado') {
          dispatchedCount++
        } else {
          pendingCount++
        }

        const isPrim = o.licenseType === 'primary' || 
          (o.licenseLabel && o.licenseLabel.toLowerCase().includes('primaria')) || 
          (o.planLabel && o.planLabel.toLowerCase().includes('primaria'))
        if (isPrim) {
          primaryCount++
        } else {
          secondaryCount++
        }

        const prov = (o.fulfillmentProvider || o.fulfillmentProviderName || '').toLowerCase()
        if (prov.includes('argentina') || prov.includes('arg')) {
          argPlayCount++
        } else if (prov.includes('juegos') || prov.includes('jda')) {
          jdaCount++
        }
      })

      return {
        totalOrders: orders.length,
        totalBilled,
        totalCost,
        totalProfit,
        pendingCount,
        dispatchedCount,
        primaryCount,
        secondaryCount,
        argPlayCount,
        jdaCount
      }
    },

    // Métricas Dinámicas de Stock por Plataforma y Pantallas
    getPlatformStock: (state) => (platform) => {
      const accounts = (state.inventory || []).filter(i => i.platform === platform)
      let totalProfiles = 0
      let freeProfiles = 0
      accounts.forEach(acc => {
        const max = acc.maxProfiles || acc.profiles?.length || 4
        totalProfiles += max
        const free = (acc.profiles || []).filter(p => !p.isAssigned).length
        freeProfiles += free
      })
      const availableAccounts = accounts.filter(acc => (acc.profiles || []).some(p => !p.isAssigned))
      return {
        platform,
        totalAccounts: accounts.length,
        availableAccounts: availableAccounts.length,
        totalProfiles,
        freeProfiles,
        status: freeProfiles >= 3 ? 'in_stock' : (freeProfiles > 0 ? 'low_stock' : 'out_of_stock')
      }
    },

    platformStockSummary: (state) => {
      const platforms = ['Netflix', 'Netflix Perfil Extra', 'Max', 'Disney+', 'Spotify', 'IPTV', 'Prime Video', 'YouTube Premium']
      const summary = {}
      platforms.forEach(plat => {
        const accounts = (state.inventory || []).filter(i => i.platform === plat)
        let totalProfiles = 0
        let freeProfiles = 0
        accounts.forEach(acc => {
          const max = acc.maxProfiles || acc.profiles?.length || 4
          totalProfiles += max
          const free = (acc.profiles || []).filter(p => !p.isAssigned).length
          freeProfiles += free
        })
        const availableAccounts = accounts.filter(acc => (acc.profiles || []).some(p => !p.isAssigned))
        summary[plat] = {
          totalAccounts: accounts.length,
          availableAccounts: availableAccounts.length,
          totalProfiles,
          freeProfiles,
          status: freeProfiles >= 3 ? 'in_stock' : (freeProfiles > 0 ? 'low_stock' : 'out_of_stock')
        }
      })
      return summary
    },

    openSupportTickets: (state) => (state.supportTickets || []).filter(t => t.status !== 'Resuelto'),

    gamingCatalogHealth(state) {
      const list = this.processedGamingProducts || []
      const noOfficialImageList = []
      const missingSecondaryList = []
      const singleProviderList = []
      const customPvpList = []

      list.forEach(g => {
        const img = String(g.image || '')
        if (!img || img.includes('unsplash.com') || img.includes('placeholder')) {
          noOfficialImageList.push(g)
        }
        const plat = String(g.platform || '').toLowerCase()
        const isSingleLic = plat.includes('pc') || plat.includes('steam') || plat.includes('ps3') || plat.includes('xbox') || plat.includes('switch') || plat.includes('nintendo')
        const hasRealSec = (g.activeProvidersList || []).some(p => Number(p.costSecondary) > 0)
        if (!isSingleLic && !hasRealSec) {
          missingSecondaryList.push(g)
        }
        if ((g.providerCount || 0) <= 1) {
          singleProviderList.push(g)
        }
        if (g.pvpMode === 'custom' || g.customPrimaryPrice || g.customSecondaryPrice) {
          customPvpList.push(g)
        }
      })

      const total = list.length || 1
      const officialCoverRate = Math.round(((list.length - noOfficialImageList.length) / total) * 100)
      const multiSiteRate = Math.round(((list.length - singleProviderList.length) / total) * 100)
      const healthScore = Math.max(0, Math.min(100, Math.round((officialCoverRate * 0.5) + (multiSiteRate * 0.35) + (missingSecondaryList.length === 0 ? 15 : 8))))

      return {
        total: list.length,
        noOfficialImageCount: noOfficialImageList.length,
        missingSecondaryCount: missingSecondaryList.length,
        singleProviderCount: singleProviderList.length,
        customPvpCount: customPvpList.length,
        officialCoverRate,
        multiSiteRate,
        healthScore,
        noOfficialImageList: noOfficialImageList.slice(0, 25),
        missingSecondaryList: missingSecondaryList.slice(0, 25),
        customPvpList: customPvpList.slice(0, 25)
      }
    },

    // Combos y paquetes oficiales con precios ajustados dinámicamente por el catálogo de streaming
    computedPackages: (state) => {
      const catalog = state.pricingCatalog
      return (state.packages || []).map(p => calculatePackageFromCatalog(p, catalog))
    }
  },
  actions: {
    // Sincronización forzada a Base de Datos
    persist(key) {
      if (key === DB_KEYS.PRICING_CATALOG) {
        saveDb(DB_KEYS.PRICING_CATALOG, this.pricingCatalog)
        this.persistStoreSettings()
      } else if (key === DB_KEYS.PACKAGES) {
        saveDb(DB_KEYS.PACKAGES, this.packages)
        this.persistStoreSettings()
      } else if (key === DB_KEYS.GAMING_PRODUCTS) {
        persistGamingCatalogDeltas(this.gamingProducts, _loadedBaseGamingData || INITIAL_GAMING_PRODUCTS)
        if (this.isGamingCatalogLoaded && Array.isArray(this.gamingProducts) && this.gamingProducts.length > 0) {
          const baseSig = computeBundleSignature(_loadedBaseGamingData || INITIAL_GAMING_PRODUCTS)
          saveLiveGamingCatalogToIdb(this.gamingProducts, baseSig, { updatedAt: new Date().toISOString() }).catch(() => {})
        }
        saveDb(DB_KEYS.GAMING_CATEGORIES, this.gamingCategories)
        saveDb(DB_KEYS.GAMING_SUBCATEGORIES, this.gamingSubcategories)
        this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
        invalidateGamingCache()
        this.persistStoreSettings()
      } else if (key === DB_KEYS.GAMING_PROVIDER_SITES) {
        saveDb(DB_KEYS.GAMING_PROVIDER_SITES, this.gamingProviderSites)
        flushVaultWrites().catch(() => {})
        this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
        invalidateGamingCache()
        this.persistStoreSettings()
      } else if (key === DB_KEYS.GAMING_PROVIDER_TXT_LISTS) {
        saveDb(DB_KEYS.GAMING_PROVIDER_TXT_LISTS, this.gamingProviderTxtLists)
        flushVaultWrites().catch(() => {})
      } else if (key === DB_KEYS.STORE_SETTINGS) {
        this.persistStoreSettings()
      } else if (key === DB_KEYS.PHYSICAL_PRODUCTS) {
        saveDb(DB_KEYS.PHYSICAL_PRODUCTS, this.physicalProducts)
        this.persistStoreSettings()
      } else if (key === DB_KEYS.PHYSICAL_CATEGORIES) {
        saveDb(DB_KEYS.PHYSICAL_CATEGORIES, this.physicalCategories)
        this.persistStoreSettings()
      } else if (key === DB_KEYS.PHYSICAL_ORDERS) {
        saveDb(DB_KEYS.PHYSICAL_ORDERS, this.physicalOrders)
      } else if (key === DB_KEYS.WALLET_TRANSACTIONS) {
        saveDb(DB_KEYS.WALLET_TRANSACTIONS, this.walletTransactions)
      } else if (key === DB_KEYS.RESELLER_ALERTS) {
        saveDb(DB_KEYS.RESELLER_ALERTS, this.resellerAlerts)
      } else if (key === DB_KEYS.RENEWAL_REQUESTS) {
        saveDb(DB_KEYS.RENEWAL_REQUESTS, this.renewalRequests)
      } else if (key === DB_KEYS.REGISTERED_USERS) {
        saveDb(DB_KEYS.REGISTERED_USERS, this.registeredUsers)
      } else if (key === DB_KEYS.PROVIDER_BANK) {
        saveDb(DB_KEYS.PROVIDER_BANK, this.providerBankInfo)
        this.persistStoreSettings()
      } else if (key === DB_KEYS.PROVIDER_BANK_ACCOUNTS) {
        saveDb(DB_KEYS.PROVIDER_BANK_ACCOUNTS, this.providerBankAccounts)
        this.persistStoreSettings()
      } else if (key === DB_KEYS.BANK_TRANSFERS) {
        saveDb(DB_KEYS.BANK_TRANSFERS, this.bankTransfers)
      } else if (key && this[key] !== undefined) {
        saveDb(key, this[key])
      } else if (key === DB_KEYS.ADMIN_AUTH) {
        saveDb(DB_KEYS.ADMIN_AUTH, this.adminAuth)
      } else if (key === DB_KEYS.RESELLER_APPLICATIONS) {
        saveDb(DB_KEYS.RESELLER_APPLICATIONS, this.resellerApplications)
      } else if (key === DB_KEYS.TELEGRAM_CONFIG) {
        saveDb(DB_KEYS.TELEGRAM_CONFIG, this.telegramConfig)
      } else if (key === DB_KEYS.MERCADOPAGO_CONFIG) {
        saveDb(DB_KEYS.MERCADOPAGO_CONFIG, this.mercadoPagoConfig)
      } else if (key === DB_KEYS.FIREBASE_CONFIG) {
        saveDb(DB_KEYS.FIREBASE_CONFIG, this.firebaseConfig)
      } else if (key === DB_KEYS.GAMING_CATEGORIES) {
        saveDb(DB_KEYS.GAMING_CATEGORIES, this.gamingCategories)
      } else if (key === DB_KEYS.GAMING_SUBCATEGORIES) {
        saveDb(DB_KEYS.GAMING_SUBCATEGORIES, this.gamingSubcategories)
      } else if (key === DB_KEYS.PROMO_CODES) {
        saveDb(DB_KEYS.PROMO_CODES, this.promoCodes)
      } else if (key === DB_KEYS.SUPPORT_TICKETS) {
        saveDb(DB_KEYS.SUPPORT_TICKETS, this.supportTickets)
      } else if (key === DB_KEYS.MARKETING_CAMPAIGN) {
        saveDb(DB_KEYS.MARKETING_CAMPAIGN, this.marketingCampaign)
      } else if (key === DB_KEYS.DISCOUNT_USERS) {
        saveDb(DB_KEYS.DISCOUNT_USERS, this.discountUsers)
      } else if (key === DB_KEYS.DISCOUNT_APPLICATIONS) {
        saveDb(DB_KEYS.DISCOUNT_APPLICATIONS, this.discountApplications)
      } else if (key === DB_KEYS.DISCOUNT_CREDITS_LOG) {
        saveDb(DB_KEYS.DISCOUNT_CREDITS_LOG, this.discountCreditsLog)
      } else if (key === DB_KEYS.GIVEAWAYS) {
        saveDb(DB_KEYS.GIVEAWAYS, this.giveaways)
      } else if (key === DB_KEYS.GIVEAWAY_ENTRIES) {
        saveDb(DB_KEYS.GIVEAWAY_ENTRIES, this.giveawayEntries)
      } else if (key === DB_KEYS.CUSTOMER_REVIEWS) {
        saveDb(DB_KEYS.CUSTOMER_REVIEWS, this.customerReviews)
      } else if (key === DB_KEYS.GIFT_CARDS) {
        saveDb(DB_KEYS.GIFT_CARDS, this.giftCards)
      } else if (key === DB_KEYS.CUSTOMER_WALLETS) {
        saveDb(DB_KEYS.CUSTOMER_WALLETS, this.customerWallets)
      } else if (key === DB_KEYS.MARKETING_CLICKS) {
        saveDb(DB_KEYS.MARKETING_CLICKS, this.marketingClicks)
      } else if (key === DB_KEYS.SEO_CONFIG) {
        saveDb(DB_KEYS.SEO_CONFIG, this.seoConfig)
      } else {
        saveDb(DB_KEYS.INVENTORY, this.inventory)
        saveDb(DB_KEYS.RESELLERS, this.resellers)
        saveDb(DB_KEYS.ORDERS, this.orders)
        saveDb(DB_KEYS.PACKAGES, this.packages)
        saveDb(DB_KEYS.PHYSICAL_ORDERS, this.physicalOrders)
        saveDb(DB_KEYS.WALLET_TRANSACTIONS, this.walletTransactions)
        saveDb(DB_KEYS.RESELLER_ALERTS, this.resellerAlerts)
        saveDb(DB_KEYS.RENEWAL_REQUESTS, this.renewalRequests)
        saveDb(DB_KEYS.PROVIDER_BANK, this.providerBankInfo)
        saveDb(DB_KEYS.PROVIDER_BANK_ACCOUNTS, this.providerBankAccounts)
        saveDb(DB_KEYS.BANK_TRANSFERS, this.bankTransfers)
        saveDb(DB_KEYS.PRICING_CATALOG, this.pricingCatalog)
        saveDb(DB_KEYS.ADMIN_AUTH, this.adminAuth)
        saveDb(DB_KEYS.PHYSICAL_PRODUCTS, this.physicalProducts)
        saveDb(DB_KEYS.PHYSICAL_CATEGORIES, this.physicalCategories)
        saveDb(DB_KEYS.REGISTERED_USERS, this.registeredUsers)
        saveDb(DB_KEYS.RESELLER_APPLICATIONS, this.resellerApplications)
        saveDb(DB_KEYS.TELEGRAM_CONFIG, this.telegramConfig)
        saveDb(DB_KEYS.MERCADOPAGO_CONFIG, this.mercadoPagoConfig)
        saveDb(DB_KEYS.FIREBASE_CONFIG, this.firebaseConfig)
        saveDb(DB_KEYS.GIFT_CARDS, this.giftCards)
        saveDb(DB_KEYS.CUSTOMER_WALLETS, this.customerWallets)
        saveDb(DB_KEYS.STORE_SETTINGS, {
          isStoreVisible: this.isStoreVisible,
          isPhysicalStoreVisible: this.isPhysicalStoreVisible,
          gamingStoreMarginPercent: Number(this.gamingStoreMarginPercent ?? 20),
          gamingResellerCommissionPercent: Number(this.gamingResellerCommissionPercent ?? 10),
          gamingMinResellerProfit: Number(this.gamingMinResellerProfit ?? 1000)
        })
        persistGamingCatalogDeltas(this.gamingProducts, _loadedBaseGamingData || INITIAL_GAMING_PRODUCTS)
        saveDb(DB_KEYS.GAMING_CATEGORIES, this.gamingCategories)
        saveDb(DB_KEYS.GAMING_SUBCATEGORIES, this.gamingSubcategories)
        saveDb(DB_KEYS.GAMING_PROVIDER_SITES, this.gamingProviderSites)
        saveDb(DB_KEYS.PROMO_CODES, this.promoCodes)
        saveDb(DB_KEYS.SUPPORT_TICKETS, this.supportTickets)
        saveDb(DB_KEYS.MARKETING_CAMPAIGN, this.marketingCampaign)
        saveDb(DB_KEYS.DISCOUNT_USERS, this.discountUsers)
        saveDb(DB_KEYS.DISCOUNT_APPLICATIONS, this.discountApplications)
        saveDb(DB_KEYS.DISCOUNT_CREDITS_LOG, this.discountCreditsLog)
        saveDb(DB_KEYS.GIVEAWAYS, this.giveaways)
        saveDb(DB_KEYS.GIVEAWAY_ENTRIES, this.giveawayEntries)
        saveDb(DB_KEYS.MARKETING_CLICKS, this.marketingClicks)
        saveDb(DB_KEYS.SEO_CONFIG, this.seoConfig)
      }
    },

    // Actualización de credenciales y estado del Bot de Telegram
    updateTelegramConfig({ botToken, chatId, enabled }) {
      if (botToken !== undefined) this.telegramConfig.botToken = botToken.trim()
      if (chatId !== undefined) this.telegramConfig.chatId = chatId.trim()
      if (enabled !== undefined) this.telegramConfig.enabled = Boolean(enabled)
      this.persist(DB_KEYS.TELEGRAM_CONFIG)
      return { success: true }
    },

    // Actualización de credenciales y estado de Mercado Pago Checkout Pro
    updateMercadoPagoConfig({ accessToken, publicKey, enabled }) {
      if (accessToken !== undefined) this.mercadoPagoConfig.accessToken = accessToken.trim()
      if (publicKey !== undefined) this.mercadoPagoConfig.publicKey = publicKey.trim()
      if (enabled !== undefined) this.mercadoPagoConfig.enabled = Boolean(enabled)
      this.persist(DB_KEYS.MERCADOPAGO_CONFIG)
      return { success: true }
    },

    // Actualización de configuración de Firebase Firestore
    updateFirebaseConfig(config) {
      this.firebaseConfig = { ...this.firebaseConfig, ...config }
      this.persist(DB_KEYS.FIREBASE_CONFIG)
      this.initCloudSync()
      return { success: true }
    },

    // Sincronización completa directa desde la nube Firebase
    async syncFromCloud(force = false) {
      if (force) {
        resetFirestorePermissionBackoff()
      }
      if (isFirestorePermissionBlocked()) {
        return { success: false, permissionBlocked: true, error: 'Firestore requiere publicar reglas (403 PERMISSION_DENIED).' }
      }
      initFirebase(this.firebaseConfig)
      try {
        const remoteStreaming = await fetchLatestOrdersFromFirebase()
        if (isFirestorePermissionBlocked()) {
          return { success: false, permissionBlocked: true, error: 'Firestore requiere publicar reglas (403 PERMISSION_DENIED).' }
        }
        const [remotePhysical, remoteUsers, remoteApps, remoteResellers] = await Promise.all([
          fetchLatestPhysicalOrdersFromFirebase(),
          fetchRegisteredUsersFromFirebase(),
          fetchLatestResellerApplicationsFromFirebase(),
          fetchResellersFromFirebase()
        ])

        let updatedStreaming = 0
        let updatedPhysical = 0
        let updatedUsers = 0
        let updatedApps = 0
        let updatedResellers = 0

        // 1. Sincronizar Revendedores Oficiales desde la Nube
        if (Array.isArray(remoteResellers) && remoteResellers.length > 0) {
          remoteResellers.forEach(rem => {
            const idx = this.resellers.findIndex(r => r.id === rem.id)
            if (idx === -1) {
              this.resellers.push(rem)
              updatedResellers++
            } else {
              this.resellers[idx] = { ...this.resellers[idx], ...rem }
              updatedResellers++
            }
          })
        }

        remoteStreaming.forEach(rem => {
          if (!rem) return
          if (isPackageOrder(rem)) {
            rem.orderType = 'package'
            rem.isPackage = true
            rem.category = 'Streaming'
            delete rem.gameTitle
            delete rem.gamePlatform
            delete rem.licenseType
            delete rem.licenseLabel
            delete rem.fulfillmentProvider
          } else if (isGamingOrder(rem)) {
            rem.orderType = 'gaming'
            rem.category = 'Videojuegos Digitales'
            if (!rem.gamePlatform) rem.gamePlatform = 'PS4 / PS5'
            const pStr = String(rem.platform || '').trim()
            if (!rem.gameTitle) {
              if (pStr && !['PS4 / PS5', 'PS4', 'PS5', 'PlayStation'].includes(pStr)) {
                rem.gameTitle = pStr.replace(/\s*\((PS4|PS5|PS4\s*\/\s*PS5|PlayStation)\)/i, '').trim()
              } else {
                rem.gameTitle = 'Juego PlayStation (Pendiente Asignar Nombre)'
              }
            }
            if (rem.gameTitle && (!pStr || ['PS4 / PS5', 'PS4', 'PS5', 'PlayStation'].includes(pStr))) {
              rem.platform = `${rem.gameTitle} (${rem.gamePlatform})`
            }
          } else {
            if (!rem.orderType) rem.orderType = 'streaming'
            if (!rem.category) rem.category = 'Streaming'
          }

          const idx = this.orders.findIndex(o => o.id === rem.id)
          if (idx === -1) {
            this.orders.unshift(rem)
            updatedStreaming++
          } else if (
            this.orders[idx].status !== rem.status ||
            this.orders[idx].updatedAt !== rem.updatedAt ||
            this.orders[idx].gameTitle !== rem.gameTitle ||
            Boolean(rem.accountDetails && !this.orders[idx].accountDetails)
          ) {
            this.orders[idx] = { ...this.orders[idx], ...rem }
            updatedStreaming++
          }
        })
        if (updatedStreaming > 0) this.persist(DB_KEYS.ORDERS)

        remotePhysical.forEach(rem => {
          const idx = this.physicalOrders.findIndex(o => o.id === rem.id)
          if (idx === -1) {
            this.physicalOrders.unshift(rem)
            updatedPhysical++
          } else if (this.physicalOrders[idx].status !== rem.status) {
            this.physicalOrders[idx] = { ...this.physicalOrders[idx], ...rem }
            updatedPhysical++
          }
        })
        if (updatedPhysical > 0) this.persist(DB_KEYS.PHYSICAL_ORDERS)

        remoteUsers.forEach(rem => {
          const idx = this.registeredUsers.findIndex(u => u.clientNumber === rem.clientNumber || (u.phone && rem.phone && u.phone.replace(/[^0-9]/g, '') === rem.phone.replace(/[^0-9]/g, '')))
          if (idx === -1) {
            this.registeredUsers.unshift(rem)
            updatedUsers++
          }
        })
        if (updatedUsers > 0) this.persist(DB_KEYS.REGISTERED_USERS)

        remoteApps.forEach(rem => {
          if (rem.status === 'deleted') {
            const delIdx = this.resellerApplications.findIndex(a => a.id === rem.id)
            if (delIdx !== -1) {
              this.resellerApplications.splice(delIdx, 1)
              updatedApps++
            }
            return
          }
          const idx = this.resellerApplications.findIndex(a => a.id === rem.id)
          if (idx === -1) {
            this.resellerApplications.unshift(rem)
            updatedApps++
          } else if (this.resellerApplications[idx].status !== rem.status || this.resellerApplications[idx].createdResellerId !== rem.createdResellerId) {
            this.resellerApplications[idx] = { ...this.resellerApplications[idx], ...rem }
            updatedApps++
          }
        })
        if (updatedApps > 0) this.persist(DB_KEYS.RESELLER_APPLICATIONS)

        // 2. Garantizar que todas las solicitudes aprobadas tengan su revendedor en memoria y en la nube
        this.resellerApplications.forEach(app => {
          if (app.status === 'approved' && app.createdResellerId) {
            const exists = this.resellers.some(r => r.id === app.createdResellerId)
            if (!exists) {
              const restored = this.ensureResellerFromApplication(app)
              if (restored) updatedResellers++
            }
          }
        })

        if (updatedResellers > 0) this.persist(DB_KEYS.RESELLERS)

        return {
          success: true,
          streamingCount: remoteStreaming.length,
          physicalCount: remotePhysical.length,
          usersCount: remoteUsers.length,
          applicationsCount: remoteApps.length,
          resellersCount: remoteResellers?.length || 0,
          totalNew: updatedStreaming + updatedPhysical + updatedUsers + updatedApps + updatedResellers
        }
      } catch (e) {
        console.warn('[Sync] Error al sincronizar desde la nube:', e)
        return { success: false, error: e.message }
      }
    },

    // Inicialización y escucha en tiempo real de Firebase
    async initCloudSync() {
      initFirebase(this.firebaseConfig)

      // Sincronización en tiempo real de visibilidad de tienda
      await this.initStoreSettingsSync().catch(() => {})

      // Carga inicial directa de la nube (aborta listeners si Firestore está en 403)
      await this.syncFromCloud().catch(() => {})

      if (_cloudSyncStarted || isFirestorePermissionBlocked()) return
      _cloudSyncStarted = true

      // Escucha en tiempo real de pedidos de Streaming y Videojuegos
      listenToStreamingOrders((remoteOrders) => {
        if (!remoteOrders || remoteOrders.length === 0) return
        let updated = false
        remoteOrders.forEach(rem => {
          const idx = this.orders.findIndex(o => o.id === rem.id)
          if (idx === -1) {
            this.orders.unshift(rem)
            updated = true
            notifyIncomingAdminItem('order', rem)
          } else {
            const loc = this.orders[idx]
            const changed = loc.status !== rem.status ||
              loc.updatedAt !== rem.updatedAt ||
              loc.gameTitle !== rem.gameTitle ||
              loc.fulfillmentProvider !== rem.fulfillmentProvider ||
              Boolean(rem.accountDetails && !loc.accountDetails)
            if (changed) {
              this.orders[idx] = { ...loc, ...rem }
              updated = true
            }
          }
        })
        if (updated) {
          this.persist(DB_KEYS.ORDERS)
        }
      })

      // Escucha en tiempo real de tickets de soporte, reportes de clientes y chat en vivo
      listenToSupportTickets((remoteTickets) => {
        if (!remoteTickets || remoteTickets.length === 0) return
        let updated = false
        remoteTickets.forEach(rem => {
          const idx = (this.supportTickets || []).findIndex(t => t.id === rem.id)
          if (idx === -1) {
            this.supportTickets.unshift(rem)
            updated = true
            if (rem.status !== 'Resuelto') {
              notifyIncomingAdminItem('support_ticket', rem)
            }
          } else {
            const loc = this.supportTickets[idx]
            const locMsgsLen = Array.isArray(loc.messages) ? loc.messages.length : 0
            const remMsgsLen = Array.isArray(rem.messages) ? rem.messages.length : 0
            const hasNewUpdate =
              loc.status !== rem.status ||
              loc.updatedAt !== rem.updatedAt ||
              loc.lastMessageAt !== rem.lastMessageAt ||
              remMsgsLen > locMsgsLen

            if (hasNewUpdate) {
              const mergedMessages = remMsgsLen >= locMsgsLen ? rem.messages : loc.messages
              this.supportTickets[idx] = { ...loc, ...rem, messages: mergedMessages }
              updated = true
              if (remMsgsLen > locMsgsLen && Array.isArray(rem.messages)) {
                const lastMsg = rem.messages[rem.messages.length - 1]
                if (lastMsg && lastMsg.senderRole !== 'admin') {
                  notifyIncomingAdminItem('support_ticket', { ...rem, lastMessageText: lastMsg.text }, { allowStale: true })
                }
              }
            }
          }
        })
        if (updated) {
          this.persist(DB_KEYS.SUPPORT_TICKETS)
        }
      })

      // Escucha en tiempo real de pedidos Físicos
      listenToPhysicalOrders((remotePhysical) => {
        if (!remotePhysical || remotePhysical.length === 0) return
        let updated = false
        remotePhysical.forEach(rem => {
          const idx = this.physicalOrders.findIndex(o => o.id === rem.id)
          if (idx === -1) {
            this.physicalOrders.unshift(rem)
            updated = true
            notifyIncomingAdminItem('physical_order', rem)
          } else if (this.physicalOrders[idx].status !== rem.status) {
            this.physicalOrders[idx] = { ...this.physicalOrders[idx], ...rem }
            updated = true
          }
        })
        if (updated) {
          this.persist(DB_KEYS.PHYSICAL_ORDERS)
        }
      })

      // Escucha en tiempo real de clientes registrados
      listenToRegisteredUsers((remoteUsers) => {
        if (!remoteUsers || remoteUsers.length === 0) return
        let updated = false
        remoteUsers.forEach(rem => {
          const idx = this.registeredUsers.findIndex(u => u.clientNumber === rem.clientNumber || (u.phone && rem.phone && u.phone.replace(/[^0-9]/g, '') === rem.phone.replace(/[^0-9]/g, '')))
          if (idx === -1) {
            this.registeredUsers.unshift(rem)
            updated = true
          }
        })
        if (updated) {
          this.persist(DB_KEYS.REGISTERED_USERS)
        }
      })

      // Escucha en tiempo real de Solicitudes de Nuevos Revendedores
      listenToResellerApplications((remoteApps) => {
        if (!remoteApps || remoteApps.length === 0) return
        let updated = false
        remoteApps.forEach(rem => {
          if (rem.status === 'deleted') {
            const delIdx = this.resellerApplications.findIndex(a => a.id === rem.id)
            if (delIdx !== -1) {
              this.resellerApplications.splice(delIdx, 1)
              updated = true
            }
            return
          }
          const idx = this.resellerApplications.findIndex(a => a.id === rem.id)
          if (idx === -1) {
            this.resellerApplications.unshift(rem)
            updated = true
            if (rem.status === 'pending') {
              notifyIncomingAdminItem('reseller_application', rem)
            }
          } else if (this.resellerApplications[idx].status !== rem.status || this.resellerApplications[idx].createdResellerId !== rem.createdResellerId) {
            this.resellerApplications[idx] = { ...this.resellerApplications[idx], ...rem }
            updated = true
          }
        })
        if (updated) {
          this.persist(DB_KEYS.RESELLER_APPLICATIONS)
        }
      })

      // Escucha en tiempo real de Revendedores Oficiales
      if (!_resellersListenerStarted) {
        _resellersListenerStarted = true
        listenToResellers((remoteResellers) => {
          if (!remoteResellers || remoteResellers.length === 0) return
          let updated = false
          remoteResellers.forEach(rem => {
            const idx = this.resellers.findIndex(r => r.id === rem.id)
            if (idx === -1) {
              this.resellers.push(rem)
              updated = true
            } else {
              this.resellers[idx] = { ...this.resellers[idx], ...rem }
              updated = true
            }
          })
          if (updated) {
            this.persist(DB_KEYS.RESELLERS)
          }
        })
      }
    },

    // Gestión de Visibilidad de la Tienda Pública y Tienda de Productos Físicos
    toggleStoreVisibility() {
      this.isStoreVisible = !this.isStoreVisible
      this.persistStoreSettings()
      return this.isStoreVisible
    },
    setStoreVisibility(visible) {
      this.isStoreVisible = Boolean(visible)
      this.persistStoreSettings()
      return this.isStoreVisible
    },
    togglePhysicalStoreVisibility() {
      this.isPhysicalStoreVisible = !this.isPhysicalStoreVisible
      this.persistStoreSettings()
      return this.isPhysicalStoreVisible
    },
    setPhysicalStoreVisibility(visible) {
      this.isPhysicalStoreVisible = Boolean(visible)
      this.persistStoreSettings()
      return this.isPhysicalStoreVisible
    },
    persistStoreSettings() {
      const overrides = capOverridesForCloud(loadDb(DB_KEYS.GAMING_OVERRIDES, null))

      // Extraer personalizaciones de productos físicos modificados para sincronizar en la nube
      const physicalOverrides = (Array.isArray(this.physicalProducts) ? this.physicalProducts : [])
        .filter(p => p.isCustom || p.adminOnly || p.updatedAt || p.source !== 'revende.com.ar')
        .map(p => ({
          id: String(p.id),
          name: p.name || p.title,
          title: p.title || p.name,
          price: p.price,
          priceNumeric: p.priceNumeric,
          originalPrice: p.originalPrice,
          originalPriceNumeric: p.originalPriceNumeric,
          stock: p.stock,
          image: p.image,
          category: p.category,
          categoryId: p.categoryId,
          adminOnly: Boolean(p.adminOnly),
          active: p.active !== false,
          updatedAt: p.updatedAt || new Date().toISOString()
        }))

      const settings = {
        isStoreVisible: this.isStoreVisible,
        isPhysicalStoreVisible: this.isPhysicalStoreVisible,
        gamingStoreMarginPercent: Number(this.gamingStoreMarginPercent ?? 20),
        gamingResellerCommissionPercent: Number(this.gamingResellerCommissionPercent ?? 10),
        gamingMinResellerProfit: Number(this.gamingMinResellerProfit ?? 1000),
        promoCodes: Array.isArray(this.promoCodes) ? this.promoCodes : [],
        pricingCatalog: this.pricingCatalog,
        packages: this.packages,
        gamingProviderSites: this.gamingProviderSites,
        gamingOverrides: overrides,
        providerBankInfo: this.providerBankInfo,
        providerBankAccounts: this.providerBankAccounts,
        physicalOverrides,
        updatedAt: Date.now()
      }
      // 1. Guardar localmente de forma síncrona inmediata (0 ms de demora para la UI)
      saveDb(DB_KEYS.STORE_SETTINGS, settings)

      // 2. Sincronización en la nube Firebase Firestore con debounce para evitar saturación de red
      if (typeof window !== 'undefined') {
        if (window._streamepro_store_settings_timer) {
          clearTimeout(window._streamepro_store_settings_timer)
        }
        window._streamepro_store_settings_timer = setTimeout(() => {
          saveStoreSettingsToFirebase(settings).catch(() => {})
        }, 150)
      } else {
        saveStoreSettingsToFirebase(settings).catch(() => {})
      }
    },

    updateGamingMargins({ storeMargin, resellerCommission, minResellerProfit }) {
      if (storeMargin !== undefined && storeMargin !== null) {
        this.gamingStoreMarginPercent = Math.max(0, Number(storeMargin))
      }
      if (resellerCommission !== undefined && resellerCommission !== null) {
        this.gamingResellerCommissionPercent = Math.max(0, Number(resellerCommission))
      }
      if (minResellerProfit !== undefined && minResellerProfit !== null) {
        this.gamingMinResellerProfit = Math.max(0, Number(minResellerProfit))
      }
      this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
      invalidateGamingCache()
      this.persistStoreSettings()
      return {
        success: true,
        gamingStoreMarginPercent: this.gamingStoreMarginPercent,
        gamingResellerCommissionPercent: this.gamingResellerCommissionPercent,
        gamingMinResellerProfit: this.gamingMinResellerProfit
      }
    },

    // Sincronización en la nube de la visibilidad y configuración de tienda para clientes y admin
    async initStoreSettingsSync(force = false) {
      if (_storeSettingsSyncPromise && !force) {
        return _storeSettingsSyncPromise
      }
      if (force) {
        resetFirestorePermissionBackoff()
      }

      const run = async () => {
        initFirebase(this.firebaseConfig)

        const applyCloudSettings = (cloudSettings) => {
          if (!cloudSettings) return
          let marginChanged = false
          if (typeof cloudSettings.isStoreVisible === 'boolean') {
            this.isStoreVisible = cloudSettings.isStoreVisible
          }
          if (typeof cloudSettings.isPhysicalStoreVisible === 'boolean') {
            this.isPhysicalStoreVisible = cloudSettings.isPhysicalStoreVisible
          }
          if (typeof cloudSettings.gamingStoreMarginPercent === 'number' && cloudSettings.gamingStoreMarginPercent !== this.gamingStoreMarginPercent) {
            this.gamingStoreMarginPercent = cloudSettings.gamingStoreMarginPercent
            marginChanged = true
          }
          if (typeof cloudSettings.gamingResellerCommissionPercent === 'number' && cloudSettings.gamingResellerCommissionPercent !== this.gamingResellerCommissionPercent) {
            this.gamingResellerCommissionPercent = cloudSettings.gamingResellerCommissionPercent
            marginChanged = true
          }
          if (typeof cloudSettings.gamingMinResellerProfit === 'number' && cloudSettings.gamingMinResellerProfit !== this.gamingMinResellerProfit) {
            this.gamingMinResellerProfit = cloudSettings.gamingMinResellerProfit
            marginChanged = true
          }
          if (cloudSettings.pricingCatalog && typeof cloudSettings.pricingCatalog === 'object' && Object.keys(cloudSettings.pricingCatalog).length > 0) {
            const merged = sanitizePricingCatalog({ ...this.pricingCatalog, ...cloudSettings.pricingCatalog })
            if (JSON.stringify(this.pricingCatalog) !== JSON.stringify(merged)) {
              this.pricingCatalog = merged
              saveDb(DB_KEYS.PRICING_CATALOG, this.pricingCatalog)
            }
          }
          if (Array.isArray(cloudSettings.packages) && cloudSettings.packages.length > 0) {
            const updatedPackages = cloudSettings.packages.map(cloudPkg => {
              const localPkg = (this.packages || []).find(p => p.id === cloudPkg.id)
              if (localPkg && localPkg.isManualPrice) {
                return localPkg
              }
              if (cloudPkg.isManualPrice) {
                return cloudPkg
              }
              return calculatePackageFromCatalog(cloudPkg, this.pricingCatalog)
            })
            if (JSON.stringify(this.packages) !== JSON.stringify(updatedPackages)) {
              this.packages = updatedPackages
              saveDb(DB_KEYS.PACKAGES, this.packages)
            }
          }
          if (Array.isArray(cloudSettings.gamingProviderSites) && cloudSettings.gamingProviderSites.length > 0) {
            const localList = Array.isArray(this.gamingProviderSites) ? this.gamingProviderSites : []
            const mergedByKey = new Map()
            cloudSettings.gamingProviderSites.forEach(cs => {
              if (cs && cs.key) mergedByKey.set(cs.key, cs)
            })
            localList.forEach(ls => {
              if (!ls || !ls.key) return
              const existing = mergedByKey.get(ls.key)
              if (!existing) {
                mergedByKey.set(ls.key, ls)
              } else {
                const localTs = Number(ls.updatedAt || 0)
                const cloudTs = Number(existing.updatedAt || 0)
                mergedByKey.set(ls.key, localTs >= cloudTs ? { ...existing, ...ls } : { ...ls, ...existing })
              }
            })
            this.gamingProviderSites = Array.from(mergedByKey.values())
            this.ensureGamingProviderSitesLoaded()
            saveDb(DB_KEYS.GAMING_PROVIDER_SITES, this.gamingProviderSites)
            marginChanged = true
          }
          if (cloudSettings.gamingOverrides && typeof cloudSettings.gamingOverrides === 'object') {
            saveDb(DB_KEYS.GAMING_OVERRIDES, cloudSettings.gamingOverrides)
            if (this.isGamingCatalogLoaded && Array.isArray(_loadedBaseGamingData) && _loadedBaseGamingData.length > 0) {
              this.gamingProducts = buildMergedGamingCatalog(_loadedBaseGamingData)
              this.totalCatalogGamingCount = this.gamingProducts.length
            }
            marginChanged = true
          }
          if (marginChanged) {
            this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
            invalidateGamingCache()
          }
          if (Array.isArray(cloudSettings.promoCodes)) {
            this.promoCodes = cloudSettings.promoCodes
            saveDb(DB_KEYS.PROMO_CODES, this.promoCodes)
          }
          if (cloudSettings.providerBankInfo && typeof cloudSettings.providerBankInfo === 'object') {
            this.providerBankInfo = { ...this.providerBankInfo, ...cloudSettings.providerBankInfo }
            saveDb(DB_KEYS.PROVIDER_BANK, this.providerBankInfo)
          }
          if (Array.isArray(cloudSettings.providerBankAccounts) && cloudSettings.providerBankAccounts.length > 0) {
            this.providerBankAccounts = cloudSettings.providerBankAccounts
            saveDb(DB_KEYS.PROVIDER_BANK_ACCOUNTS, this.providerBankAccounts)
          }
          if (Array.isArray(cloudSettings.physicalOverrides) && cloudSettings.physicalOverrides.length > 0) {
            let physChanged = false
            const list = [...(this.physicalProducts || [])]
            cloudSettings.physicalOverrides.forEach(ov => {
              const idx = list.findIndex(p => String(p.id).trim() === String(ov.id).trim())
              if (idx !== -1) {
                list[idx] = { ...list[idx], ...ov }
                physChanged = true
              } else {
                list.unshift(ov)
                physChanged = true
              }
            })
            if (physChanged) {
              this.physicalProducts = list
              saveDb(DB_KEYS.PHYSICAL_PRODUCTS, this.physicalProducts)
            }
          }
          saveDb(DB_KEYS.STORE_SETTINGS, {
            isStoreVisible: this.isStoreVisible,
            isPhysicalStoreVisible: this.isPhysicalStoreVisible,
            gamingStoreMarginPercent: this.gamingStoreMarginPercent,
            gamingResellerCommissionPercent: this.gamingResellerCommissionPercent,
            gamingMinResellerProfit: this.gamingMinResellerProfit
          })
        }

        // Carga inicial directa desde Firestore (deduplicada entre vistas)
        try {
          const cloudSettings = await fetchStoreSettingsFromFirebase()
          applyCloudSettings(cloudSettings)
        } catch (e) {}

        // Si Firestore devolvió permission-denied, no disparar listeners 403 en cadena
        if (!isFirestorePermissionBlocked()) {
          if (!_storeSettingsSyncStarted) {
            _storeSettingsSyncStarted = true
            listenToStoreSettings((cloudSettings) => {
              applyCloudSettings(cloudSettings)
            })
          }

          if (!_resellersListenerStarted) {
            _resellersListenerStarted = true
            listenToResellers((remoteResellers) => {
              if (!remoteResellers || remoteResellers.length === 0) return
              let updated = false
              remoteResellers.forEach(rem => {
                const idx = this.resellers.findIndex(r => r.id === rem.id)
                if (idx === -1) {
                  this.resellers.push(rem)
                  updated = true
                } else {
                  this.resellers[idx] = { ...this.resellers[idx], ...rem }
                  updated = true
                }
              })
              if (updated) {
                this.persist(DB_KEYS.RESELLERS)
              }
            })
          }
        }

        await this.initMarketingHubSync().catch(() => {})
      }

      _storeSettingsSyncPromise = run().catch(() => {})
      return _storeSettingsSyncPromise
    },

    // Recargar claves individuales desde localStorage al recibir evento de broadcast o storage entre pestañas
    async reloadKeyFromStorage(key) {
      if (!key) return
      if (key === 'ALL') {
        await this.reloadAllFromStorage()
        return
      }
      await refreshVaultKeyFromStorage(key)

      if (key === DB_KEYS.PRICING_CATALOG) {
        const loaded = loadDb(DB_KEYS.PRICING_CATALOG, null)
        if (loaded) this.pricingCatalog = loaded
      } else if (key === DB_KEYS.PACKAGES) {
        const loaded = loadDb(DB_KEYS.PACKAGES, null)
        if (Array.isArray(loaded)) this.packages = loaded
      } else if (key === DB_KEYS.PHYSICAL_PRODUCTS) {
        const loaded = loadDb(DB_KEYS.PHYSICAL_PRODUCTS, null)
        if (Array.isArray(loaded)) this.physicalProducts = loaded
      } else if (key === DB_KEYS.PHYSICAL_CATEGORIES) {
        const loaded = loadDb(DB_KEYS.PHYSICAL_CATEGORIES, null)
        if (Array.isArray(loaded)) this.physicalCategories = loaded
      } else if (key === DB_KEYS.RESELLERS) {
        const loaded = loadDb(DB_KEYS.RESELLERS, null)
        if (Array.isArray(loaded)) this.resellers = loaded
      } else if (key === DB_KEYS.RESELLER_APPLICATIONS) {
        const prevIds = new Set((this.resellerApplications || []).map(a => a.id))
        const loaded = loadDb(DB_KEYS.RESELLER_APPLICATIONS, null)
        if (Array.isArray(loaded)) {
          this.resellerApplications = loaded
          loaded.forEach(app => {
            if (app && !prevIds.has(app.id) && app.status === 'pending') {
              notifyIncomingAdminItem('reseller_application', app)
            }
          })
        }
      } else if (key === DB_KEYS.DISCOUNT_APPLICATIONS) {
        const prevIds = new Set((this.discountApplications || []).map(a => a.id))
        const loaded = loadDb(DB_KEYS.DISCOUNT_APPLICATIONS, null)
        if (Array.isArray(loaded)) {
          this.discountApplications = loaded
          loaded.forEach(app => {
            if (app && !prevIds.has(app.id) && app.status === 'pending') {
              notifyIncomingAdminItem('discount_application', app)
            }
          })
        }
      } else if (key === DB_KEYS.DISCOUNT_USERS) {
        const loaded = loadDb(DB_KEYS.DISCOUNT_USERS, null)
        if (Array.isArray(loaded)) this.discountUsers = loaded
      } else if (key === DB_KEYS.DISCOUNT_CREDITS_LOG) {
        const loaded = loadDb(DB_KEYS.DISCOUNT_CREDITS_LOG, null)
        if (Array.isArray(loaded)) this.discountCreditsLog = loaded
      } else if (key === DB_KEYS.SUPPORT_TICKETS) {
        const prevIds = new Set((this.supportTickets || []).map(t => t.id))
        const loaded = loadDb(DB_KEYS.SUPPORT_TICKETS, null)
        if (Array.isArray(loaded)) {
          this.supportTickets = loaded
          loaded.forEach(tck => {
            if (tck && !prevIds.has(tck.id) && tck.status !== 'Resuelto') {
              notifyIncomingAdminItem('support_ticket', tck)
            }
          })
        }
      } else if (key === DB_KEYS.ORDERS) {
        const prevIds = new Set((this.orders || []).map(o => o.id))
        const loaded = loadDb(DB_KEYS.ORDERS, null)
        if (Array.isArray(loaded)) {
          this.orders = loaded
          loaded.forEach(ord => {
            if (ord && !prevIds.has(ord.id)) {
              notifyIncomingAdminItem('order', ord)
            }
          })
        }
      } else if (key === DB_KEYS.PHYSICAL_ORDERS) {
        const prevIds = new Set((this.physicalOrders || []).map(o => o.id))
        const loaded = loadDb(DB_KEYS.PHYSICAL_ORDERS, null)
        if (Array.isArray(loaded)) {
          this.physicalOrders = loaded
          loaded.forEach(ord => {
            if (ord && !prevIds.has(ord.id)) {
              notifyIncomingAdminItem('physical_order', ord)
            }
          })
        }
      } else if (key === DB_KEYS.REGISTERED_USERS) {
        const loaded = loadDb(DB_KEYS.REGISTERED_USERS, null)
        if (Array.isArray(loaded)) this.registeredUsers = loaded
      } else if (key === DB_KEYS.RESELLER_ALERTS) {
        const loaded = loadDb(DB_KEYS.RESELLER_ALERTS, null)
        if (Array.isArray(loaded)) this.resellerAlerts = loaded
      } else if (key === DB_KEYS.RENEWAL_REQUESTS) {
        const loaded = loadDb(DB_KEYS.RENEWAL_REQUESTS, null)
        if (Array.isArray(loaded)) this.renewalRequests = loaded
      } else if (key === DB_KEYS.GIFT_CARDS) {
        const loaded = loadDb(DB_KEYS.GIFT_CARDS, null)
        if (Array.isArray(loaded)) this.giftCards = loaded
      } else if (key === DB_KEYS.GIVEAWAYS) {
        const loaded = loadDb(DB_KEYS.GIVEAWAYS, null)
        if (Array.isArray(loaded)) this.giveaways = loaded
      } else if (key === DB_KEYS.GIVEAWAY_ENTRIES) {
        const loaded = loadDb(DB_KEYS.GIVEAWAY_ENTRIES, null)
        if (Array.isArray(loaded)) this.giveawayEntries = loaded
      } else if (key === DB_KEYS.MARKETING_CAMPAIGN) {
        const loaded = loadDb(DB_KEYS.MARKETING_CAMPAIGN, null)
        if (loaded && typeof loaded === 'object') this.marketingCampaign = sanitizePostBlackFridayCampaign(loaded)
      } else if (key === DB_KEYS.STORE_SETTINGS) {
        const stored = loadDb(DB_KEYS.STORE_SETTINGS, null)
        if (stored) {
          if (typeof stored.isStoreVisible === 'boolean') this.isStoreVisible = stored.isStoreVisible
          if (typeof stored.isPhysicalStoreVisible === 'boolean') this.isPhysicalStoreVisible = stored.isPhysicalStoreVisible
          if (typeof stored.gamingStoreMarginPercent === 'number') this.gamingStoreMarginPercent = stored.gamingStoreMarginPercent
          if (typeof stored.gamingResellerCommissionPercent === 'number') this.gamingResellerCommissionPercent = stored.gamingResellerCommissionPercent
          if (typeof stored.gamingMinResellerProfit === 'number') this.gamingMinResellerProfit = stored.gamingMinResellerProfit
          if (stored.pricingCatalog) this.pricingCatalog = stored.pricingCatalog
          if (Array.isArray(stored.packages)) this.packages = stored.packages
        }
      } else if (key === DB_KEYS.GAMING_OVERRIDES || key === DB_KEYS.GAMING_PRODUCTS) {
        this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
        invalidateGamingCache()
      } else if (key === DB_KEYS.PROMO_CODES) {
        const loaded = loadDb(DB_KEYS.PROMO_CODES, null)
        if (Array.isArray(loaded)) this.promoCodes = loaded
      } else if (key === DB_KEYS.PROVIDER_BANK) {
        const loaded = loadDb(DB_KEYS.PROVIDER_BANK, null)
        if (loaded) this.providerBankInfo = loaded
      } else if (key === DB_KEYS.PROVIDER_BANK_ACCOUNTS) {
        const loaded = loadDb(DB_KEYS.PROVIDER_BANK_ACCOUNTS, null)
        if (Array.isArray(loaded)) this.providerBankAccounts = loaded
      }
    },

    async reloadAllFromStorage() {
      await refreshAllVaultKeysFromStorage()
      const cat = loadDb(DB_KEYS.PRICING_CATALOG, null)
      if (cat) this.pricingCatalog = cat
      const pkgs = loadDb(DB_KEYS.PACKAGES, null)
      if (Array.isArray(pkgs)) this.packages = pkgs
      const phys = loadDb(DB_KEYS.PHYSICAL_PRODUCTS, null)
      if (Array.isArray(phys)) this.physicalProducts = phys
      const res = loadDb(DB_KEYS.RESELLERS, null)
      if (Array.isArray(res)) this.resellers = res
      const apps = loadDb(DB_KEYS.RESELLER_APPLICATIONS, null)
      if (Array.isArray(apps)) this.resellerApplications = apps
      const dApps = loadDb(DB_KEYS.DISCOUNT_APPLICATIONS, null)
      if (Array.isArray(dApps)) this.discountApplications = dApps
      const dUsers = loadDb(DB_KEYS.DISCOUNT_USERS, null)
      if (Array.isArray(dUsers)) this.discountUsers = dUsers
      const tcks = loadDb(DB_KEYS.SUPPORT_TICKETS, null)
      if (Array.isArray(tcks)) this.supportTickets = tcks
      const ords = loadDb(DB_KEYS.ORDERS, null)
      if (Array.isArray(ords)) this.orders = ords
      const pOrds = loadDb(DB_KEYS.PHYSICAL_ORDERS, null)
      if (Array.isArray(pOrds)) this.physicalOrders = pOrds
      const regUsers = loadDb(DB_KEYS.REGISTERED_USERS, null)
      if (Array.isArray(regUsers)) this.registeredUsers = regUsers
      const alerts = loadDb(DB_KEYS.RESELLER_ALERTS, null)
      if (Array.isArray(alerts)) this.resellerAlerts = alerts
      const renews = loadDb(DB_KEYS.RENEWAL_REQUESTS, null)
      if (Array.isArray(renews)) this.renewalRequests = renews
      const cards = loadDb(DB_KEYS.GIFT_CARDS, null)
      if (Array.isArray(cards)) this.giftCards = cards
      const banks = loadDb(DB_KEYS.PROVIDER_BANK_ACCOUNTS, null)
      if (Array.isArray(banks)) this.providerBankAccounts = banks
      const bankInfo = loadDb(DB_KEYS.PROVIDER_BANK, null)
      if (bankInfo) this.providerBankInfo = bankInfo
      const settings = loadDb(DB_KEYS.STORE_SETTINGS, null)
      if (settings) {
        if (typeof settings.isStoreVisible === 'boolean') this.isStoreVisible = settings.isStoreVisible
        if (typeof settings.isPhysicalStoreVisible === 'boolean') this.isPhysicalStoreVisible = settings.isPhysicalStoreVisible
      }
      this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
      invalidateGamingCache()
    },

    // Forzar sincronización inmediata y refresco de toda la web
    async forceRefreshEntireWeb() {
      this.persistStoreSettings()
      broadcastDbChange('ALL')
      try {
        const overrides = capOverridesForCloud(loadDb(DB_KEYS.GAMING_OVERRIDES, null))
        const physicalOverrides = (Array.isArray(this.physicalProducts) ? this.physicalProducts : [])
          .filter(p => p.isCustom || p.adminOnly || p.updatedAt || p.source !== 'revende.com.ar')
        
        await saveStoreSettingsToFirebase({
          isStoreVisible: this.isStoreVisible,
          isPhysicalStoreVisible: this.isPhysicalStoreVisible,
          gamingStoreMarginPercent: Number(this.gamingStoreMarginPercent ?? 20),
          gamingResellerCommissionPercent: Number(this.gamingResellerCommissionPercent ?? 10),
          gamingMinResellerProfit: Number(this.gamingMinResellerProfit ?? 1000),
          promoCodes: Array.isArray(this.promoCodes) ? this.promoCodes : [],
          pricingCatalog: this.pricingCatalog,
          packages: this.packages,
          gamingProviderSites: this.gamingProviderSites,
          gamingOverrides: overrides,
          providerBankInfo: this.providerBankInfo,
          providerBankAccounts: this.providerBankAccounts,
          physicalOverrides,
          updatedAt: Date.now()
        })
        return { success: true }
      } catch (err) {
        return { success: false, error: err.message }
      }
    },

    async initMarketingHubSync() {
      initFirebase(this.firebaseConfig)

      const applyHubData = (hub) => {
        if (!hub || typeof hub !== 'object') return
        if (hub.campaign && typeof hub.campaign === 'object') {
          this.marketingCampaign = sanitizePostBlackFridayCampaign(hub.campaign)
          this.persist(DB_KEYS.MARKETING_CAMPAIGN)
        }
        if (hub.discountUsersById && typeof hub.discountUsersById === 'object') {
          const remoteList = Object.values(hub.discountUsersById).filter(Boolean)
          this.discountUsers = remoteList.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
          this.persist(DB_KEYS.DISCOUNT_USERS)
        }
        if (hub.discountAppsById && typeof hub.discountAppsById === 'object') {
          const prevIds = new Set((this.discountApplications || []).map(a => a.id))
          const apps = Object.values(hub.discountAppsById).filter(Boolean)
          this.discountApplications = apps.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
          this.persist(DB_KEYS.DISCOUNT_APPLICATIONS)
          apps.forEach(app => {
            if (app && !prevIds.has(app.id) && app.status === 'pending') {
              notifyIncomingAdminItem('discount_application', app)
            }
          })
        }
        if (hub.giveawaysById && typeof hub.giveawaysById === 'object') {
          const gList = Object.values(hub.giveawaysById).filter(Boolean)
          const prodOnly = gList.filter(g =>
            g &&
            g.id &&
            (g.id.startsWith('SPRO-GIVEAWAY-') || g.id.startsWith('SOR-')) &&
            (g.resellerRef === 'DIRECT' || !g.resellerRef || g.isOfficial === true)
          )
          if (prodOnly.length > 0) {
            this.giveaways = prodOnly.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
          } else {
            this.giveaways = [...DEFAULT_PRODUCTION_GIVEAWAYS]
            const patch = {}
            DEFAULT_PRODUCTION_GIVEAWAYS.forEach(g => { patch[g.id] = g })
            saveMarketingHubPatchToFirebase({ giveawaysById: patch }).catch(() => {})
          }
          this.persist(DB_KEYS.GIVEAWAYS)
        }
        if (hub.creditsLogById && typeof hub.creditsLogById === 'object') {
          const cList = Object.values(hub.creditsLogById).filter(Boolean)
          this.discountCreditsLog = cList.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).slice(0, 200)
          this.persist(DB_KEYS.DISCOUNT_CREDITS_LOG)
        }
        if (hub.seoConfig && typeof hub.seoConfig === 'object') {
          this.seoConfig = { ...this.seoConfig, ...hub.seoConfig }
          this.persist(DB_KEYS.SEO_CONFIG)
        }
      }

      const applyEntriesData = (docData) => {
        if (!docData || !docData.entriesById || typeof docData.entriesById !== 'object') return
        const validGiveawayIds = new Set((this.giveaways || []).map(g => g.id))
        const eList = Object.values(docData.entriesById).filter(e => e && validGiveawayIds.has(e.giveawayId))
        this.giveawayEntries = eList.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        this.persist(DB_KEYS.GIVEAWAY_ENTRIES)
      }

      try {
        const [hub, entriesDoc] = await Promise.all([
          fetchMarketingHubFromFirebase(),
          fetchGiveawayEntriesFromFirebase()
        ])
        applyHubData(hub)
        applyEntriesData(entriesDoc)
      } catch {}

      if (!_marketingHubListenersStarted) {
        _marketingHubListenersStarted = true
        listenToMarketingHub((hub) => applyHubData(hub))
        listenToGiveawayEntries((docData) => applyEntriesData(docData))
      }
    },

    // Gestión de Credenciales Maestras del Administrador (PBKDF2 + Sesión Servidor)
    async fetchServerAuthStatus() {
      try {
        if (typeof window === 'undefined') return this.serverAuthStatus
        const res = await fetch('/api/auth-session?action=status', {
          method: 'GET',
          credentials: 'same-origin'
        })
        const contentType = res.headers.get('content-type') || ''
        if (!res.ok || !contentType.includes('application/json')) {
          return this.serverAuthStatus
        }
        const data = await res.json()
        this.serverAuthStatus = {
          checked: true,
          serverConfigured: Boolean(data.serverConfigured),
          telegramServerConfigured: Boolean(data.telegramServerConfigured),
          mpServerConfigured: Boolean(data.mpServerConfigured),
          mpWebhookSecretConfigured: Boolean(data.mpWebhookSecretConfigured),
          authenticated: Boolean(data.authenticated)
        }
      } catch {
        // Entorno local offline / sin funciones serverless
      }
      return this.serverAuthStatus
    },

    async verifyAdminCredentials(username, password, { skipLockout = false } = {}) {
      const u = String(username || '').trim()
      const p = String(password || '')
      if (!u || !p) {
        return { success: false, error: 'Ingresa usuario y contraseña.' }
      }

      if (!skipLockout) {
        const lock = checkAuthLockout('admin_panel')
        if (lock.blocked) {
          recordSecurityAuditEvent('admin_lockout_blocked', { username: u, retryAfterSec: lock.retryAfterSec })
          return {
            success: false,
            blocked: true,
            error: `Bloqueo anti-fuerza bruta activo. Espera ${Math.ceil(lock.retryAfterSec / 60)} min para reintentar.`
          }
        }
      }

      // 1. Verificar contra el servidor seguro (/api/auth-session) si está disponible
      let serverRespondedAuthoritatively = false
      try {
        if (typeof window !== 'undefined') {
          const res = await fetch('/api/auth-session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ action: 'login', username: u, password: p })
          })
          const contentType = res.headers.get('content-type') || ''
          if (contentType.includes('application/json')) {
            const data = await res.json()
            if (res.status === 429) {
              recordSecurityAuditEvent('admin_server_rate_limit', { username: u })
              return { success: false, blocked: true, error: data.error || 'Demasiados intentos.' }
            }
            if (res.ok && data.authenticated) {
              serverRespondedAuthoritatively = true
              this.adminSessionToken = data.token || ''
              this.serverAuthStatus.serverConfigured = true
              this.serverAuthStatus.authenticated = true
              resetAuthFailures('admin_panel')
              if (!this.adminAuth.passwordHash || this.adminAuth.password) {
                this.adminAuth.passwordHash = await hashPasswordPbkdf2(p)
                this.adminAuth.password = ''
                this.adminAuth.requiresInitialSetup = false
                this.persist(DB_KEYS.ADMIN_AUTH)
              }
              recordSecurityAuditEvent('admin_login_server_ok', { username: u })
              return { success: true, via: 'server', session: data.session }
            }
            if (data.serverConfigured === true) {
              serverRespondedAuthoritatively = true
              if (!skipLockout) {
                const fail = recordAuthFailure('admin_panel')
                recordSecurityAuditEvent('admin_login_failed', { username: u, attemptsRemaining: fail.attemptsRemaining })
                return {
                  success: false,
                  blocked: fail.blocked,
                  error: fail.blocked
                    ? 'Cuenta bloqueada temporalmente (15 min) tras múltiples intentos fallidos.'
                    : (data.error || `Usuario o contraseña incorrectos. Restan ${fail.attemptsRemaining} intento(s).`)
                }
              }
              return { success: false, error: data.error || 'Credenciales inválidas.' }
            }
          }
        }
      } catch {
        // Sin servidor disponible (dev offline): continuar con Bóveda PBKDF2 local
      }

      if (serverRespondedAuthoritatively) {
        return { success: false, error: 'Credenciales inválidas.' }
      }

      // 2. Fallback Bóveda Local PBKDF2 (cuando Vercel Auth no está configurado)
      const storedHash = String(this.adminAuth?.passwordHash || '').trim()
      const legacyPlain = String(this.adminAuth?.password || '').trim()
      if (!storedHash && !legacyPlain) {
        return {
          success: false,
          requiresInitialSetup: true,
          error: 'La nueva Bóveda v3 requiere configurar una Contraseña Maestra inicial.'
        }
      }

      const expectedUser = String(this.adminAuth?.username || 'admin').trim().toLowerCase()
      const userOk = constantTimeEqual(u.toLowerCase(), expectedUser)
      let passOk = false
      if (storedHash) {
        passOk = await verifyPasswordPbkdf2(p, storedHash)
      } else if (legacyPlain) {
        passOk = constantTimeEqual(p, legacyPlain)
        if (passOk && userOk) {
          this.adminAuth.passwordHash = await hashPasswordPbkdf2(p)
          this.adminAuth.password = ''
          this.adminAuth.requiresInitialSetup = false
          this.persist(DB_KEYS.ADMIN_AUTH)
        }
      }

      if (userOk && passOk) {
        resetAuthFailures('admin_panel')
        recordSecurityAuditEvent('admin_login_vault_ok', { username: u })
        return { success: true, via: 'vault' }
      }

      if (!skipLockout) {
        const fail = recordAuthFailure('admin_panel')
        recordSecurityAuditEvent('admin_login_vault_failed', { username: u, attemptsRemaining: fail.attemptsRemaining })
        return {
          success: false,
          blocked: fail.blocked,
          error: fail.blocked
            ? 'Demasiados intentos fallidos. Acceso bloqueado por 15 minutos.'
            : `Usuario o contraseña incorrectos. Te quedan ${fail.attemptsRemaining} intento(s).`
        }
      }
      return { success: false, error: 'Credenciales inválidas.' }
    },

    async setupInitialMasterPassword({ username, password, name, whatsapp }) {
      if (this.adminAuth?.passwordHash || this.adminAuth?.password || this.serverAuthStatus?.serverConfigured) {
        return { success: false, error: 'La Contraseña Maestra ya fue configurada previamente.' }
      }
      const cleanPass = String(password || '').trim()
      if (cleanPass.length < 10) {
        return { success: false, error: 'Por seguridad anti-hackeo, usa al menos 10 caracteres en la Clave Maestra.' }
      }
      const hash = await hashPasswordPbkdf2(cleanPass)
      this.adminAuth = {
        username: String(username || 'admin').trim() || 'admin',
        password: '',
        passwordHash: hash,
        requiresInitialSetup: false,
        name: String(name || 'Administrador Principal').trim(),
        whatsapp: sanitizePhone(whatsapp || OFFICIAL_PROVIDER_WHATSAPP)
      }
      this.persist(DB_KEYS.ADMIN_AUTH)
      resetAuthFailures('admin_panel')
      recordSecurityAuditEvent('admin_initial_master_setup', { username: this.adminAuth.username })
      return { success: true, serverHashSuggestion: hash }
    },

    async updateAdminAuth({ username, password, name, whatsapp }) {
      if (username) this.adminAuth.username = username.trim()
      let serverHashSuggestion = ''
      if (password && password.trim()) {
        const cleanPass = password.trim()
        if (cleanPass.length < 8) {
          return { success: false, error: 'La contraseña maestra debe tener al menos 8 caracteres.' }
        }
        this.adminAuth.passwordHash = await hashPasswordPbkdf2(cleanPass)
        this.adminAuth.password = ''
        this.adminAuth.requiresInitialSetup = false
        serverHashSuggestion = this.adminAuth.passwordHash
        recordSecurityAuditEvent('admin_password_rotated', { username: this.adminAuth.username })
      }
      if (name) this.adminAuth.name = name.trim()
      if (whatsapp) this.adminAuth.whatsapp = whatsapp.trim()
      this.persist(DB_KEYS.ADMIN_AUTH)
      return { success: true, serverHashSuggestion }
    },

    async logoutAdminSession() {
      this.adminSessionToken = ''
      this.serverAuthStatus.authenticated = false
      try {
        if (typeof window !== 'undefined') {
          await fetch('/api/auth-session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ action: 'logout' })
          })
        }
      } catch {
        // ignore network error
      }
      recordSecurityAuditEvent('admin_logout', { username: this.adminAuth?.username || 'admin' })
    },

    runSecuritySweepAndPurgeLegacy() {
      const purgedCount = purgeLegacyPlaintextKeys()
      const status = getVaultSecurityStatus()
      recordSecurityAuditEvent('vault_security_sweep', { purgedCount })
      return { purgedCount, status }
    },

    // Actualizar Datos Bancarios del Proveedor (Sincroniza con la cuenta activa y la nube global)
    updateProviderBankInfo(bankData) {
      Object.assign(this.providerBankInfo, bankData)
      let active = this.providerBankAccounts.find(a => a.isActive)
      if (!active && this.providerBankAccounts.length > 0) {
        active = this.providerBankAccounts[0]
        active.isActive = true
      }
      if (active) {
        Object.assign(active, bankData)
        this.persist(DB_KEYS.PROVIDER_BANK_ACCOUNTS)
      }
      this.persist(DB_KEYS.PROVIDER_BANK)
      this.persistStoreSettings()
      return { success: true }
    },

    // GESTIÓN MULTI-CUENTA BANCARIA DEL PROVEEDOR
    setActiveBankAccount(accountId) {
      this.providerBankAccounts.forEach(acc => {
        acc.isActive = (acc.id === accountId)
      })
      let active = this.providerBankAccounts.find(a => a.isActive)
      if (!active && this.providerBankAccounts.length > 0) {
        active = this.providerBankAccounts[0]
        active.isActive = true
      }
      if (active) {
        this.providerBankInfo = {
          holderName: active.holderName,
          bankName: active.bankName,
          cuit: active.cuit,
          cbuAlias: active.cbuAlias,
          cbuNumber: active.cbuNumber,
          whatsapp: active.whatsapp,
          email: active.email
        }
        this.persist(DB_KEYS.PROVIDER_BANK)
        this.persist(DB_KEYS.PROVIDER_BANK_ACCOUNTS)
        this.persistStoreSettings()
      }
      return { success: true, activeAccount: active }
    },

    addProviderBankAccount(accountData) {
      const newId = `acc_${Date.now()}`
      const isFirst = this.providerBankAccounts.length === 0
      const newAcc = {
        id: newId,
        name: accountData.name || 'Nueva Cuenta Bancaria',
        isActive: isFirst,
        holderName: accountData.holderName || '',
        bankName: accountData.bankName || 'Mercado Pago',
        cuit: accountData.cuit || '20-00000000-0',
        cbuAlias: accountData.cbuAlias || '',
        cbuNumber: accountData.cbuNumber || '0000000000000000000000',
        whatsapp: accountData.whatsapp || '',
        email: accountData.email || '',
        notifyEmail: accountData.notifyEmail || accountData.email || ''
      }
      this.providerBankAccounts.push(newAcc)
      if (isFirst) {
        this.setActiveBankAccount(newId)
      } else {
        this.persist(DB_KEYS.PROVIDER_BANK_ACCOUNTS)
        this.persistStoreSettings()
      }
      return { success: true, account: newAcc }
    },

    updateProviderBankAccount(accountData) {
      const idx = this.providerBankAccounts.findIndex(a => a.id === accountData.id)
      if (idx !== -1) {
        Object.assign(this.providerBankAccounts[idx], accountData)
        if (this.providerBankAccounts[idx].isActive) {
          this.setActiveBankAccount(accountData.id)
        } else {
          this.persist(DB_KEYS.PROVIDER_BANK_ACCOUNTS)
          this.persistStoreSettings()
        }
        return { success: true }
      }
      return { error: 'Cuenta no encontrada' }
    },

    deleteProviderBankAccount(accountId) {
      if (this.providerBankAccounts.length <= 1) {
        return { error: 'No puedes eliminar la única cuenta bancaria configurada.' }
      }
      const target = this.providerBankAccounts.find(a => a.id === accountId)
      const wasActive = target?.isActive
      this.providerBankAccounts = this.providerBankAccounts.filter(a => a.id !== accountId)
      if (wasActive && this.providerBankAccounts.length > 0) {
        this.setActiveBankAccount(this.providerBankAccounts[0].id)
      } else {
        this.persist(DB_KEYS.PROVIDER_BANK_ACCOUNTS)
        this.persistStoreSettings()
      }
      return { success: true }
    },

    // RECONOCIMIENTO Y CONCILIACIÓN DE TRANSFERENCIAS BANCARIAS (ESTILO WANDERLUST)
    processBankTransferNotification(rawEmailText, subject = '') {
      const parsed = parseBankEmail(rawEmailText, subject)
      if (!parsed.amount) {
        return { error: 'No se detectó un monto válido en el texto de la notificación' }
      }

      // Buscar coincidencia en órdenes pendientes
      const matches = matchTransferWithOrders(parsed, this.pendingOrders)
      const bestMatch = matches.length > 0 ? matches[0] : null

      const transferRecord = {
        id: `TR-${Date.now().toString().slice(-6)}`,
        ...parsed,
        matchedOrderId: bestMatch ? bestMatch.order.id : null,
        matchedOrderClientNumber: bestMatch ? bestMatch.order.customerNumber : null,
        matchedCustomerName: bestMatch ? bestMatch.order.customerName : null,
        confidence: bestMatch ? bestMatch.confidence : 'none',
        reasons: bestMatch ? bestMatch.reasons : [],
        status: bestMatch ? 'matched' : 'unmatched',
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        createdDate: new Date().toISOString()
      }

      this.bankTransfers.unshift(transferRecord)

      // Si la coincidencia es exacta o alta, actualizar la orden
      if (bestMatch && (bestMatch.confidence === 'exact' || bestMatch.confidence === 'high')) {
        const order = this.orders.find(o => o.id === bestMatch.order.id)
        if (order) {
          order.bankTransferVerified = true
          order.bankTransferId = transferRecord.id
          order.bankTransferDetails = {
            bankName: parsed.bankName,
            amount: parsed.amount,
            sender: parsed.sender,
            operationId: parsed.operationId,
            verifiedAt: new Date().toLocaleString()
          }
          this.persist(DB_KEYS.ORDERS)
        }
      }

      this.persist(DB_KEYS.BANK_TRANSFERS)
      return { success: true, transfer: transferRecord, bestMatch }
    },

    confirmOrderPaymentWithTransfer(orderId, transferId) {
      const order = this.orders.find(o => o.id === orderId)
      const transfer = this.bankTransfers.find(t => t.id === transferId)
      if (!order) return { error: 'Orden no encontrada' }

      order.bankTransferVerified = true
      order.bankTransferId = transferId
      if (transfer) {
        transfer.status = 'confirmed'
        transfer.matchedOrderId = order.id
        transfer.matchedOrderClientNumber = order.customerNumber
        order.bankTransferDetails = {
          bankName: transfer.bankName,
          amount: transfer.amount,
          sender: transfer.sender,
          operationId: transfer.operationId,
          verifiedAt: new Date().toLocaleString()
        }
        this.persist(DB_KEYS.BANK_TRANSFERS)
      }

      this.persist(DB_KEYS.ORDERS)
      return { success: true, order }
    },

    deleteBankTransfer(transferId) {
      this.bankTransfers = this.bankTransfers.filter(t => t.id !== transferId)
      this.persist(DB_KEYS.BANK_TRANSFERS)
      return { success: true }
    },

    // Gestión de Catálogo de Productos Virtuales y Precios
    updatePricingPlan({ platform, planKey, planData }) {
      if (!this.pricingCatalog[platform]) return { error: 'Plataforma no encontrada' }
      if (!this.pricingCatalog[platform].plans?.[planKey]) return { error: 'Plan no encontrado' }
      
      const currentPlan = this.pricingCatalog[platform].plans[planKey]
      const mergedRaw = {
        ...currentPlan,
        ...planData,
        isCustomPrice: planData?.autoPricing ? false : true,
        updatedAt: Date.now()
      }
      const updatedPlan = enrichStreamingPlanWithOfficialAR(mergedRaw, platform, planKey)

      this.pricingCatalog = {
        ...this.pricingCatalog,
        [platform]: {
          ...this.pricingCatalog[platform],
          plans: {
            ...this.pricingCatalog[platform].plans,
            [planKey]: updatedPlan
          }
        }
      }
      this.persist(DB_KEYS.PRICING_CATALOG)
      this.persistStoreSettings()
      return { success: true, plan: updatedPlan }
    },

    updatePlatformInfo({ platformKey, data }) {
      const plat = this.pricingCatalog[platformKey] || { name: platformKey, plans: {} }
      this.pricingCatalog = {
        ...this.pricingCatalog,
        [platformKey]: {
          ...plat,
          ...data
        }
      }
      this.persist(DB_KEYS.PRICING_CATALOG)
      this.persistStoreSettings()
      return { success: true }
    },

    addPricingPlan({ platform, planKey, planData }) {
      if (!this.pricingCatalog[platform]) return { error: 'Plataforma no encontrada' }
      const plat = this.pricingCatalog[platform]
      const currentPlans = plat.plans || {}
      const newPlan = enrichStreamingPlanWithOfficialAR(
        { ...planData, isCustomPrice: planData?.autoPricing ? false : true, updatedAt: Date.now() },
        platform,
        planKey
      )
      this.pricingCatalog = {
        ...this.pricingCatalog,
        [platform]: {
          ...plat,
          plans: {
            ...currentPlans,
            [planKey]: newPlan
          }
        }
      }
      this.persist(DB_KEYS.PRICING_CATALOG)
      this.persistStoreSettings()
      return { success: true, plan: newPlan }
    },

    deletePricingPlan({ platform, planKey }) {
      if (!this.pricingCatalog[platform]?.plans?.[planKey]) return { error: 'Plan no encontrado' }
      const plat = this.pricingCatalog[platform]
      const newPlans = { ...plat.plans }
      delete newPlans[planKey]
      this.pricingCatalog = {
        ...this.pricingCatalog,
        [platform]: {
          ...plat,
          plans: newPlans
        }
      }
      this.persist(DB_KEYS.PRICING_CATALOG)
      this.persistStoreSettings()
      return { success: true }
    },

    /**
     * Recalcula automáticamente precios de plataforma vs Oficial Argentina c/ impuestos.
     * - Si `forceAuto` es true (o el plan tiene `autoPricing: true`), ajusta `clientPrice` y `resellerProfit`.
     * - Si `platformKey` se pasa, aplica solo a esa plataforma.
     */
    recalculateAllStreamingPricing({ forceAuto = false, platformKey = '', targetDiscountPct = null } = {}) {
      const catalog = this.pricingCatalog || {}
      const nextCatalog = { ...catalog }
      let updatedCount = 0
      let totalPlans = 0

      Object.keys(nextCatalog).forEach(pKey => {
        if (platformKey && pKey !== platformKey) return
        const plat = nextCatalog[pKey]
        if (!plat || typeof plat !== 'object' || !plat.plans) return
        const nextPlans = {}
        Object.keys(plat.plans).forEach(planKey => {
          totalPlans++
          const rawPlan = plat.plans[planKey]
          if (forceAuto || rawPlan?.autoPricing) {
            const calc = computeAutoStreamingPlanPricing({
              platformKey: pKey,
              planKey,
              plan: rawPlan,
              targetDiscountPct
            })
            nextPlans[planKey] = enrichStreamingPlanWithOfficialAR({
              ...rawPlan,
              autoPricing: true,
              isCustomPrice: false,
              targetDiscountPct: Number.isFinite(Number(targetDiscountPct)) && targetDiscountPct !== null
                ? Number(targetDiscountPct)
                : (rawPlan.targetDiscountPct ?? calc.defaultTargetDiscountPct),
              clientPrice: calc.autoClientPrice,
              resellerProfit: calc.autoResellerProfit,
              updatedAt: Date.now()
            }, pKey, planKey)
            updatedCount++
          } else {
            nextPlans[planKey] = enrichStreamingPlanWithOfficialAR(rawPlan, pKey, planKey)
          }
        })
        nextCatalog[pKey] = { ...plat, plans: nextPlans }
      })

      this.pricingCatalog = nextCatalog
      this.persist(DB_KEYS.PRICING_CATALOG)
      this.persistStoreSettings()
      return { success: true, updatedCount, totalPlans }
    },

    addPlatform({ key, name, plans, description = '', badge = '', deliveryBadge = '', highlights = [], warranty = '', imageUrl = '' }) {
      if (this.pricingCatalog[key]) return { error: 'La plataforma ya existe' }
      this.pricingCatalog = {
        ...this.pricingCatalog,
        [key]: {
          name: name || key,
          description,
          badge: badge || '4K ULTRA HD • HDR10',
          deliveryBadge: deliveryBadge || '🟢 10-15m',
          highlights: Array.isArray(highlights) ? highlights : [],
          warranty: warranty || 'Garantía oficial y soporte directo.',
          imageUrl: imageUrl || '',
          plans: plans || {}
        }
      }
      this.persist(DB_KEYS.PRICING_CATALOG)
      return { success: true }
    },

    duplicatePlatform(platformKey) {
      const original = this.pricingCatalog[platformKey]
      if (!original) return { error: 'Plataforma original no encontrada' }

      let baseKey = `${platformKey} (Copia)`
      let newKey = baseKey
      let counter = 2
      while (this.pricingCatalog[newKey]) {
        newKey = `${platformKey} (Copia ${counter})`
        counter++
      }

      const cloned = JSON.parse(JSON.stringify(original))
      cloned.name = `${cloned.name || platformKey} (Copia)`

      this.pricingCatalog = {
        ...this.pricingCatalog,
        [newKey]: cloned
      }
      this.persist(DB_KEYS.PRICING_CATALOG)
      return { success: true, newKey }
    },

    duplicatePricingPlan({ platform, planKey }) {
      const plat = this.pricingCatalog[platform]
      if (!plat) return { error: 'Plataforma no encontrada' }
      const plan = plat.plans?.[planKey]
      if (!plan) return { error: 'Plan no encontrado' }

      let baseKey = `${planKey}_copia`
      let newPlanKey = baseKey
      let counter = 2
      while (plat.plans?.[newPlanKey]) {
        newPlanKey = `${planKey}_copia_${counter}`
        counter++
      }

      const clonedPlan = JSON.parse(JSON.stringify(plan))
      clonedPlan.label = `${plan.label || planKey} (Copia)`

      this.pricingCatalog = {
        ...this.pricingCatalog,
        [platform]: {
          ...plat,
          plans: {
            ...(plat.plans || {}),
            [newPlanKey]: clonedPlan
          }
        }
      }
      this.persist(DB_KEYS.PRICING_CATALOG)
      return { success: true, newPlanKey }
    },

    deletePlatform(key) {
      if (this.pricingCatalog[key]) {
        const next = { ...this.pricingCatalog }
        delete next[key]
        this.pricingCatalog = next
        this.persist(DB_KEYS.PRICING_CATALOG)
        return { success: true }
      }
      return { error: 'Plataforma no encontrada' }
    },

    ensurePhysicalProductsLoaded() {
      if (!this.physicalProducts || !Array.isArray(this.physicalProducts) || this.physicalProducts.length === 0 || this.physicalProducts[0]?.source !== 'revende.com.ar') {
        this.physicalProducts = physicalProductsData.map(p => ({
          ...p,
          image: p.image || '',
          priceNumeric: p.priceNumeric || parseArgentinePrice(p.price)
        }))
        this.persist(DB_KEYS.PHYSICAL_PRODUCTS)
      }
      if (!this.physicalCategories || !Array.isArray(this.physicalCategories) || this.physicalCategories.length === 0) {
        this.physicalCategories = physicalCategoriesData.filter(c => parseInt(c.cantidad || '0') > 0)
        this.persist(DB_KEYS.PHYSICAL_CATEGORIES)
      }
    },

    updatePhysicalProductsFromJson(productsList, categoriesList = null) {
      if (Array.isArray(productsList) && productsList.length > 0) {
        const formatted = productsList.map(p => ({
          ...p,
          image: p.image || '',
          priceNumeric: p.priceNumeric || parseArgentinePrice(p.price),
          stock: typeof p.stock === 'number' ? p.stock : (parseInt(p.stock) || 20)
        }))
        this.physicalProducts = formatted
        this.persist(DB_KEYS.PHYSICAL_PRODUCTS)

        if (categoriesList && Array.isArray(categoriesList)) {
          this.physicalCategories = categoriesList.filter(c => parseInt(c.cantidad || '0') > 0)
          this.persist(DB_KEYS.PHYSICAL_CATEGORIES)
        }
        return { success: true, count: formatted.length }
      }
      return { error: 'El archivo JSON no contiene una lista válida de productos.' }
    },

    // Sincronización en 1 Clic desde la API de revende.com.ar (con fallback automático)
    async syncPhysicalFromApi() {
      try {
        const res = await fetch('/api/sync-revende')
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = await res.json()
        if (data.success && Array.isArray(data.products) && data.products.length > 0) {
          this.physicalProducts = data.products
          this.persist(DB_KEYS.PHYSICAL_PRODUCTS)
          if (Array.isArray(data.categories)) {
            this.physicalCategories = data.categories
            this.persist(DB_KEYS.PHYSICAL_CATEGORIES)
          }
          return { success: true, count: data.products.length }
        }
        throw new Error(data.error || 'Respuesta inválida de la API revende.com.ar')
      } catch (err) {
        console.warn('Sync API falló, aplicando catálogo base actualizado de revende.com.ar...', err)
        if (physicalProductsData && physicalProductsData.length > 0) {
          return this.updatePhysicalProductsFromJson(physicalProductsData, physicalCategoriesData)
        }
        return { error: err.message || 'No se pudo conectar con revende.com.ar' }
      }
    },

    // GESTIÓN CRUD DE PRODUCTOS FÍSICOS Y PÁGINAS (ADMIN)
    createPhysicalProduct(payload) {
      const id = payload.id || ('PROD-' + Date.now().toString().slice(-6))
      const priceNumeric = typeof payload.priceNumeric === 'number' ? payload.priceNumeric : parseArgentinePrice(payload.price)
      const originalPriceNumeric = payload.originalPriceNumeric ? Number(payload.originalPriceNumeric) : null
      const hasDiscount = Boolean(originalPriceNumeric && originalPriceNumeric > priceNumeric)
      const discountPercentage = hasDiscount 
        ? Math.round(((originalPriceNumeric - priceNumeric) / originalPriceNumeric) * 100) 
        : 0

      const formatPriceStr = (num) => {
        if (!num) return '$0,00'
        return '$' + Number(num).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      }

      const categoryName = payload.category?.trim() || 'General'
      const categoryId = payload.categoryId || categoryName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')

      const newProduct = {
        id: String(id),
        sku: (payload.sku || '').trim(),
        name: (payload.name || payload.title || 'Nuevo Producto').trim(),
        title: (payload.name || payload.title || 'Nuevo Producto').trim(),
        category: categoryName,
        categoryId: categoryId,
        categoryIds: [categoryId],
        categoryHierarchy: [categoryName],
        price: payload.priceFormatted || formatPriceStr(priceNumeric),
        priceNumeric: priceNumeric,
        originalPrice: originalPriceNumeric ? formatPriceStr(originalPriceNumeric) : null,
        originalPriceNumeric: originalPriceNumeric,
        hasDiscount: hasDiscount,
        discountPercentage: discountPercentage,
        stock: typeof payload.stock === 'number' ? payload.stock : (parseInt(payload.stock) || 0),
        description: payload.description || '',
        image: payload.image || 'https://streamepro.me/og-banner.png',
        images: Array.isArray(payload.images) && payload.images.length > 0 ? payload.images : [payload.image || 'https://streamepro.me/og-banner.png'],
        url: payload.url || ('https://streamepro.me/p/' + id),
        variables: Array.isArray(payload.variables) ? payload.variables : [],
        requiresShipping: payload.requiresShipping !== false,
        source: payload.adminOnly ? 'admin-pages' : 'admin-created',
        adminOnly: Boolean(payload.adminOnly || categoryId === 'paginas'),
        pageSlug: payload.pageSlug || null,
        pageType: payload.pageType || 'producto',
        updatedAt: new Date().toISOString()
      }

      this.physicalProducts.unshift(newProduct)
      this.recalculatePhysicalCategoryCounts()
      this.persist(DB_KEYS.PHYSICAL_PRODUCTS)
      return { success: true, product: newProduct }
    },

    updatePhysicalProduct(id, payload) {
      const idx = this.physicalProducts.findIndex(p => String(p.id).trim() === String(id).trim())
      if (idx === -1) return { error: 'Producto no encontrado' }

      const current = this.physicalProducts[idx]
      const priceNumeric = payload.priceNumeric !== undefined 
        ? Number(payload.priceNumeric) 
        : (payload.price ? parseArgentinePrice(payload.price) : current.priceNumeric)
      
      const originalPriceNumeric = payload.originalPriceNumeric !== undefined 
        ? (payload.originalPriceNumeric ? Number(payload.originalPriceNumeric) : null)
        : current.originalPriceNumeric

      const hasDiscount = Boolean(originalPriceNumeric && originalPriceNumeric > priceNumeric)
      const discountPercentage = hasDiscount 
        ? Math.round(((originalPriceNumeric - priceNumeric) / originalPriceNumeric) * 100) 
        : 0

      const formatPriceStr = (num) => {
        if (!num) return '$0,00'
        return '$' + Number(num).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      }

      const categoryName = payload.category !== undefined ? payload.category.trim() : current.category
      const categoryId = payload.categoryId || categoryName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')

      const updated = {
        ...current,
        ...payload,
        id: String(current.id),
        name: (payload.name || payload.title || current.name).trim(),
        title: (payload.name || payload.title || current.title).trim(),
        sku: payload.sku !== undefined ? payload.sku.trim() : current.sku,
        category: categoryName,
        categoryId: categoryId,
        categoryIds: [categoryId],
        price: formatPriceStr(priceNumeric),
        priceNumeric: priceNumeric,
        originalPrice: originalPriceNumeric ? formatPriceStr(originalPriceNumeric) : null,
        originalPriceNumeric: originalPriceNumeric,
        hasDiscount: hasDiscount,
        discountPercentage: discountPercentage,
        stock: payload.stock !== undefined ? Number(payload.stock) : current.stock,
        description: payload.description !== undefined ? payload.description : current.description,
        image: payload.image || current.image,
        images: Array.isArray(payload.images) && payload.images.length > 0 ? payload.images : current.images,
        variables: Array.isArray(payload.variables) ? payload.variables : current.variables,
        adminOnly: Boolean(payload.adminOnly !== undefined ? payload.adminOnly : (current.adminOnly || categoryId === 'paginas')),
        updatedAt: new Date().toISOString()
      }

      this.physicalProducts[idx] = updated
      this.recalculatePhysicalCategoryCounts()
      this.persist(DB_KEYS.PHYSICAL_PRODUCTS)
      return { success: true, product: updated }
    },

    deletePhysicalProduct(id) {
      const idx = this.physicalProducts.findIndex(p => String(p.id).trim() === String(id).trim())
      if (idx === -1) return { error: 'Producto no encontrado' }

      const removed = this.physicalProducts.splice(idx, 1)[0]
      this.recalculatePhysicalCategoryCounts()
      this.persist(DB_KEYS.PHYSICAL_PRODUCTS)
      return { success: true, product: removed }
    },

    updatePhysicalStock(id, newStock) {
      const prod = this.physicalProducts.find(p => String(p.id).trim() === String(id).trim())
      if (!prod) return { error: 'Producto no encontrado' }
      prod.stock = Math.max(0, parseInt(newStock) || 0)
      prod.updatedAt = new Date().toISOString()
      this.persist(DB_KEYS.PHYSICAL_PRODUCTS)
      return { success: true, stock: prod.stock }
    },

    recalculatePhysicalCategoryCounts() {
      if (!Array.isArray(this.physicalCategories)) return

      // Ensure 'paginas' category exists
      let paginasCat = this.physicalCategories.find(c => c.id === 'paginas')
      if (!paginasCat) {
        paginasCat = {
          id: 'paginas',
          name: '📄 Páginas y Secciones',
          slug: 'paginas',
          adminOnly: true,
          cantidad: '0'
        }
        this.physicalCategories.push(paginasCat)
      } else {
        paginasCat.adminOnly = true
      }

      this.physicalCategories.forEach(cat => {
        const count = this.physicalProducts.filter(p => 
          p.categoryId === cat.id || (p.categoryIds && p.categoryIds.includes(cat.id))
        ).length
        cat.cantidad = String(count)
      })
      this.persist(DB_KEYS.PHYSICAL_CATEGORIES)
    },

    // APLICAR PORCENTAJE (%) MASIVO A PRODUCTOS FÍSICOS (AUMENTO, DESCUENTO U OFERTA)
    applyBulkPercentageToPhysicalProducts({ action = 'increase', percentage = 10, categoryId = 'All', roundTo = 10 }) {
      const pct = Math.abs(Number(percentage) || 0)
      if (action !== 'restore' && pct === 0) {
        return { error: 'El porcentaje debe ser mayor a 0' }
      }
      if (action === 'increase' && pct > 150) {
        return { error: 'El aumento máximo permitido es de hasta 150%' }
      }
      if (action === 'discount' && pct >= 100) {
        return { error: 'El descuento no puede ser igual o mayor al 100%' }
      }

      const formatPriceStr = (num) => {
        if (!num) return '$0,00'
        return '$' + Number(num).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      }

      const roundNum = (val) => {
        if (!roundTo || roundTo <= 1) return Math.round(val)
        return Math.round(val / roundTo) * roundTo
      }

      let modifiedCount = 0

      this.physicalProducts.forEach(prod => {
        // Excluir páginas y secciones de solo admin
        if (prod.adminOnly || prod.categoryId === 'paginas') return

        // Filtro por categoría opcional
        if (categoryId !== 'All') {
          const inCat = prod.categoryId === categoryId || (prod.categoryIds && prod.categoryIds.includes(categoryId))
          if (!inCat) return
        }

        // Obtener datos originales base de revende.com.ar (costo base / referencia oficial)
        const orig = physicalProductsData.find(p => String(p.id).trim() === String(prod.id).trim())

        if (action === 'restore') {
          if (orig) {
            prod.price = orig.price
            prod.priceNumeric = orig.priceNumeric
            prod.originalPrice = orig.originalPrice
            prod.originalPriceNumeric = orig.originalPriceNumeric
            prod.hasDiscount = orig.hasDiscount
            prod.discountPercentage = orig.discountPercentage
            if (Array.isArray(orig.variables)) {
              prod.variables = JSON.parse(JSON.stringify(orig.variables))
            }
            modifiedCount++
          }
          return
        }

        const currentPrice = prod.priceNumeric || parseArgentinePrice(prod.price)
        if (!currentPrice || currentPrice <= 0) return

        const factoryBase = orig ? (orig.priceNumeric || currentPrice) : currentPrice
        const factoryList = orig ? (orig.originalPriceNumeric || orig.priceNumeric || currentPrice) : currentPrice

        if (action === 'increase') {
          // AUMENTO / REMARCAR GANANCIAS (hasta 150%):
          // Mantener los descuentos de los productos que ya los tienen en proporciones de remarcar ganancias.
          const hasExistingDiscount = prod.hasDiscount || (prod.originalPriceNumeric && prod.originalPriceNumeric > currentPrice)

          if (hasExistingDiscount) {
            const currentOriginal = prod.originalPriceNumeric || currentPrice
            const newPrice = roundNum(currentPrice * (1 + pct / 100))
            const newOriginal = roundNum(currentOriginal * (1 + pct / 100))

            prod.priceNumeric = newPrice
            prod.price = formatPriceStr(newPrice)
            prod.originalPriceNumeric = newOriginal
            prod.originalPrice = formatPriceStr(newOriginal)
            prod.hasDiscount = true
            prod.discountPercentage = Math.round(((newOriginal - newPrice) / newOriginal) * 100)
          } else {
            const newPrice = roundNum(currentPrice * (1 + pct / 100))
            prod.priceNumeric = newPrice
            prod.price = formatPriceStr(newPrice)
            prod.originalPriceNumeric = null
            prod.originalPrice = null
            prod.hasDiscount = false
            prod.discountPercentage = 0
          }

          // Variantes proporcionales
          if (Array.isArray(prod.variables) && prod.variables.length > 0) {
            prod.variables.forEach(v => {
              const vCurrent = v.price || currentPrice
              v.price = roundNum(vCurrent * (1 + pct / 100))
              v.priceFormatted = formatPriceStr(v.price)
              if (v.comparePrice && v.comparePrice > vCurrent) {
                v.comparePrice = roundNum(v.comparePrice * (1 + pct / 100))
                v.comparePriceFormatted = formatPriceStr(v.comparePrice)
              }
            })
          }
        } else if (action === 'discount') {
          // REMARCAR DESCUENTOS TAMBIÉN CUANDO SE AJUSTEN DESCUENTOS:
          // 1) Si el catálogo tiene un margen remarcado previo, calculamos la proporción de markup
          const currentList = (prod.originalPriceNumeric && prod.originalPriceNumeric > currentPrice)
            ? prod.originalPriceNumeric
            : currentPrice

          const markupRatio = Math.max(1, currentList / factoryList)
          const baseUndiscountedPrice = roundNum(factoryBase * markupRatio)
          const fullListPrice = roundNum(factoryList * markupRatio)

          // 2) Calculamos el nuevo precio de oferta aplicando el descuento sobre la base de venta oficial
          const newSalePrice = roundNum(baseUndiscountedPrice * (1 - pct / 100))

          // 3) Remarcamos el precio de lista (tachado) asegurando que sea mayor al precio de oferta
          const finalOriginalPrice = Math.max(fullListPrice, roundNum(newSalePrice / (1 - pct / 100)))

          prod.originalPriceNumeric = finalOriginalPrice
          prod.originalPrice = formatPriceStr(finalOriginalPrice)
          prod.priceNumeric = newSalePrice
          prod.price = formatPriceStr(newSalePrice)
          prod.hasDiscount = true
          prod.discountPercentage = Math.round(((finalOriginalPrice - newSalePrice) / finalOriginalPrice) * 100)

          // Variantes remarcando descuentos en la misma proporción
          if (Array.isArray(prod.variables) && prod.variables.length > 0) {
            prod.variables.forEach(v => {
              const origVar = orig?.variables?.find(ov => ov.id === v.id)
              const vFactoryBase = origVar ? (origVar.price || origVar.comparePrice || factoryBase) : factoryBase
              const vFactoryList = origVar ? (origVar.comparePrice || origVar.price || factoryList) : factoryList
              const vMarkupRatio = Math.max(1, (v.comparePrice || v.price || currentPrice) / vFactoryList)

              const vBaseUndisc = roundNum(vFactoryBase * vMarkupRatio)
              const vFullList = roundNum(vFactoryList * vMarkupRatio)
              const vNewSale = roundNum(vBaseUndisc * (1 - pct / 100))
              const vFinalOrig = Math.max(vFullList, roundNum(vNewSale / (1 - pct / 100)))

              v.comparePrice = vFinalOrig
              v.comparePriceFormatted = formatPriceStr(vFinalOrig)
              v.price = vNewSale
              v.priceFormatted = formatPriceStr(vNewSale)
            })
          }
        }

        prod.updatedAt = new Date().toISOString()
        modifiedCount++
      })

      this.persist(DB_KEYS.PHYSICAL_PRODUCTS)
      return { success: true, count: modifiedCount }
    },

    // Gestión Centralizada de Usuarios Registrados (Clientes & Distribuidores)
    registerOrUpdateUser(userData) {
      if (!userData || !userData.name) return null
      const phone = userData.phone || userData.whatsapp || userData.customerPhone || ''
      const email = userData.email || ''
      const clientNumber = userData.clientNumber || userData.customerNumber || ''

      let existing = this.registeredUsers.find(u => 
        (clientNumber && u.clientNumber === clientNumber) ||
        (phone && u.phone && u.phone.replace(/[^0-9]/g, '') === phone.replace(/[^0-9]/g, '')) ||
        (email && u.email && u.email.toLowerCase() === email.toLowerCase())
      )

      const nowStr = new Date().toISOString().split('T')[0]
      const amount = Number(userData.amount || userData.total || 0)

      if (existing) {
        existing.name = userData.name || existing.name
        if (phone) existing.phone = phone
        if (email) existing.email = email
        if (userData.address) existing.address = userData.address
        if (userData.pin) existing.pin = userData.pin
        if (userData.role) existing.role = userData.role
        if (userData.birthDate) existing.birthDate = userData.birthDate
        if (userData.walletBalance !== undefined) existing.walletBalance = Number(userData.walletBalance)
        existing.lastActive = nowStr
        existing.ordersCount = (existing.ordersCount || 0) + (userData.isNewOrder ? 1 : 0)
        existing.totalSpent = (existing.totalSpent || 0) + amount
      } else {
        const newId = `USR-${Date.now().toString().slice(-4)}`
        existing = {
          id: newId,
          clientNumber: clientNumber || `CLI-${Math.floor(1000 + Math.random() * 9000)}`,
          name: userData.name,
          phone: phone,
          email: email,
          address: userData.address || '',
          birthDate: userData.birthDate || '',
          walletBalance: Number(userData.walletBalance || 0),
          role: userData.role || 'client',
          status: 'Activo',
          pin: userData.pin || String(Math.floor(1000 + Math.random() * 9000)),
          ordersCount: userData.isNewOrder ? 1 : 0,
          totalSpent: amount,
          registeredAt: nowStr,
          lastActive: nowStr,
          resellerId: userData.resellerId || 'DIRECT'
        }
        this.registeredUsers.unshift(existing)
      }

      this.persist(DB_KEYS.REGISTERED_USERS)
      saveUserToFirebase(existing).catch(() => {})
      return existing
    },

    updateUser(userId, updates) {
      const idx = this.registeredUsers.findIndex(u => u.id === userId)
      if (idx !== -1) {
        this.registeredUsers[idx] = { ...this.registeredUsers[idx], ...updates }
        this.persist(DB_KEYS.REGISTERED_USERS)
        return { success: true, user: this.registeredUsers[idx] }
      }
      return { error: 'Usuario no encontrado' }
    },

    deleteUser(userId) {
      const idx = this.registeredUsers.findIndex(u => u.id === userId)
      if (idx !== -1) {
        this.registeredUsers.splice(idx, 1)
        this.persist(DB_KEYS.REGISTERED_USERS)
        return { success: true }
      }
      return { error: 'Usuario no encontrado' }
    },

    resetRegisteredUsersDirectory() {
      const defaultAdmin = {
        id: 'USR-PROV-01',
        clientNumber: 'ADM-001',
        name: 'Administrador StreamePro',
        phone: OFFICIAL_PROVIDER_WHATSAPP,
        email: 'soporte@streamepro.me',
        role: 'provider',
        status: 'Verificado',
        pin: '2026',
        ordersCount: 0,
        totalSpent: 0,
        registeredAt: new Date().toISOString().slice(0, 10),
        lastActive: new Date().toISOString().slice(0, 10),
        resellerId: 'DIRECT'
      }
      this.registeredUsers = [defaultAdmin]
      this.persist(DB_KEYS.REGISTERED_USERS)
      return { success: true, count: 1 }
    },

    // Carga de Inventario Mayorista Real
    addStock(item) {
      const generatedProfiles = item.profiles && item.profiles.length > 0 
        ? item.profiles.map((p, idx) => ({
            name: p.name?.trim() || `Perfil ${idx + 1}`,
            pin: String(p.pin ?? '').trim(),
            isAssigned: Boolean(p.isAssigned),
            assignedTo: p.assignedTo || null
          }))
        : Array.from({ length: Number(item.maxProfiles) || 4 }, (_, idx) => ({
            name: `Perfil ${idx + 1}`,
            pin: '',
            isAssigned: false,
            assignedTo: null
          }))

      const newItem = {
        ...item,
        id: `INV-${Date.now().toString().slice(-4)}`,
        status: 'Available',
        maxProfiles: Number(item.maxProfiles) || (generatedProfiles.length || 4),
        profiles: generatedProfiles,
        createdAt: new Date().toISOString()
      }

      this.inventory.push(newItem)
      this.persist(DB_KEYS.INVENTORY)
      return newItem
    },

    updateInventoryItem(updatedItem) {
      const idx = this.inventory.findIndex(i => i.id === updatedItem.id)
      if (idx !== -1) {
        const existing = this.inventory[idx]
        const cleanProfiles = (updatedItem.profiles || []).map((p, pIdx) => ({
          name: p.name?.trim() || `Perfil ${pIdx + 1}`,
          pin: String(p.pin ?? '').trim(),
          isAssigned: Boolean(p.isAssigned),
          assignedTo: p.assignedTo || null
        }))

        this.inventory[idx] = {
          ...existing,
          platform: updatedItem.platform || existing.platform,
          account: updatedItem.account || existing.account,
          pass: updatedItem.pass !== undefined ? updatedItem.pass : existing.pass,
          cost: Number(updatedItem.cost) || existing.cost,
          maxProfiles: Number(updatedItem.maxProfiles) || cleanProfiles.length || existing.maxProfiles,
          profiles: cleanProfiles,
          lastUpdated: new Date().toISOString()
        }
        this.persist(DB_KEYS.INVENTORY)
        return { success: true, item: this.inventory[idx] }
      }
      return { error: 'Lote de inventario no encontrado' }
    },

    deleteInventoryItem(invId) {
      const idx = this.inventory.findIndex(i => i.id === invId)
      if (idx !== -1) {
        this.inventory.splice(idx, 1)
        this.persist(DB_KEYS.INVENTORY)
        return { success: true }
      }
      return { error: 'Cuenta no encontrada' }
    },

    updateMasterPassword(invId, newPassword) {
      const inv = this.inventory.find(i => i.id === invId)
      if (inv) {
        inv.pass = newPassword
        inv.lastPasswordUpdate = new Date().toISOString()
        this.persist(DB_KEYS.INVENTORY)
      }
    },

    // Solicitud de Renovación
    requestRenewal({ clientId, clientNumber, clientName, platform, planName, resellerId, currentCredentials = null }) {
      const renewalId = `REN-${Date.now().toString().slice(-4)}`
      const newRenewal = {
        id: renewalId,
        clientId: clientId || `C-${Date.now().toString().slice(-3)}`,
        clientNumber: clientNumber || 'CLI-0000',
        clientName: clientName || 'Cliente',
        platform: platform || 'Streaming',
        planName: planName || 'Plan Oficial',
        resellerId: resellerId || 'DIRECT',
        status: 'Pending Provider',
        dateRequested: new Date().toISOString().split('T')[0],
        newCredentials: {
          account: currentCredentials?.account || 'cuenta.por.renovar@streampro.com',
          pass: currentCredentials?.pass || 'StreamRenov2026*',
          profiles: currentCredentials?.profiles ? JSON.parse(JSON.stringify(currentCredentials.profiles)) : [
            { name: 'PERFIL 1', pin: '1234' }
          ]
        }
      }
      this.renewalRequests.unshift(newRenewal)
      this.persist(DB_KEYS.RENEWAL_REQUESTS)
      this.createSupportTicket({
        orderId: renewalId,
        clientNumber: newRenewal.clientNumber,
        clientName: newRenewal.clientName,
        phone: currentCredentials?.phone || '',
        category: 'renovacion',
        subject: `🔄 Renovación ${newRenewal.platform} (${newRenewal.planName})`,
        message: `El cliente ${newRenewal.clientName} (${newRenewal.clientNumber}) solicitó renovación para ${newRenewal.platform}.`,
        resellerId: newRenewal.resellerId
      })
      return { success: true, renewal: newRenewal }
    },

    renewSameAccount(renewalId, days = 30) {
      const req = this.renewalRequests.find(r => r.id === renewalId)
      if (req) {
        req.status = 'Renovada (Misma Cuenta)'
        const resellerStore = useResellerStore()
        const client = resellerStore.clients.find(c => c.id === req.clientId)
        if (client) {
          client.status = 'Activa'
          const curExp = new Date(client.expiry)
          const baseDate = isNaN(curExp.getTime()) || curExp < new Date() ? new Date() : curExp
          baseDate.setDate(baseDate.getDate() + Number(days))
          client.expiry = baseDate.toISOString().split('T')[0]
          client.notes = `Misma cuenta renovada (+${days} días) el ${new Date().toLocaleDateString()}. Credenciales mantenidas.`
          resellerStore.persist()
        }

        this.sendAlertToReseller({
          resellerId: req.resellerId,
          clientId: req.clientId,
          clientNumber: req.clientNumber,
          clientName: req.clientName,
          type: 'general',
          title: `Renovación Exitosa: ${req.clientName}`,
          message: `El Proveedor renovó exitosamente la MISMA CUENTA para ${req.clientName} (+${days} días). Se mantienen el correo y claves. Estado: ACTIVA.`
        })

        this.persist(DB_KEYS.RENEWAL_REQUESTS)
        return { success: true }
      }
      return { error: 'Solicitud no encontrada' }
    },

    updateRenewalCredentials(renewalId, { account, pass, profiles }) {
      const req = this.renewalRequests.find(r => r.id === renewalId)
      if (req) {
        req.status = 'Provider Updated'
        req.newCredentials = {
          account: account.trim(),
          pass: pass.trim(),
          profiles: profiles || []
        }

        this.sendAlertToReseller({
          resellerId: req.resellerId,
          clientId: req.clientId,
          clientNumber: req.clientNumber,
          clientName: req.clientName,
          type: 'password_update',
          title: `Nuevas Credenciales Listas: ${req.clientName}`,
          message: `El Proveedor cargó nuevas credenciales para la renovación de ${req.clientName}. Por favor confirma en la pestaña Renovaciones para actualizar su ficha.`
        })

        this.persist(DB_KEYS.RENEWAL_REQUESTS)
        return { success: true }
      }
      return { error: 'Solicitud no encontrada' }
    },

    // Despacho de Pedido Digital y Asignación de Perfiles
    dispatchOrder(orderId, inventoryId, customBasePin = null) {
      const order = this.orders.find(o => o.id === orderId)
      const inv = this.inventory.find(i => i.id === inventoryId)
      
      if (!order || !inv) return { error: 'Orden o Cuenta no encontrada' }

      const freeSlots = inv.profiles.filter(p => !p.isAssigned)
      if (freeSlots.length < order.devices) {
        return { error: `La cuenta seleccionada solo tiene ${freeSlots.length} perfiles libres (se requieren ${order.devices}).` }
      }

      const basePin = customBasePin || freeSlots[0]?.pin || String(Math.floor(1000 + Math.random() * 9000))

      let deliveredProfiles = []
      if (order.profileSelections && order.profileSelections.length > 0) {
        deliveredProfiles = order.profileSelections.map((clientReq, idx) => {
          const slot = freeSlots[idx]
          const pinToUse = order.pinPreference === 'same' 
            ? basePin 
            : (slot?.pin || String(Math.floor(1000 + Math.random() * 9000)))

          return {
            name: clientReq.name || `PERFIL ${idx + 1}`,
            pin: pinToUse
          }
        })
      }

      let matchIdx = 0
      inv.profiles.forEach(p => {
        if (!p.isAssigned && matchIdx < deliveredProfiles.length) {
          p.isAssigned = true
          p.assignedTo = `${order.customerName} (${order.customerNumber})`
          p.name = deliveredProfiles[matchIdx].name
          p.pin = deliveredProfiles[matchIdx].pin
          matchIdx++
        }
      })

      const remainingFree = inv.profiles.filter(p => !p.isAssigned).length
      if (remainingFree === 0) {
        inv.status = 'Fully Assigned'
      }

      order.status = 'Dispatched'
      order.accountId = inv.id
      order.accountDetails = {
        email: inv.account,
        pass: inv.pass,
        platform: inv.platform,
        devicesCount: order.devices,
        profiles: deliveredProfiles
      }

      // Al confirmar cierre y entrega, purgar el comprobante de la mini nube para liberar espacio
      if (order.hasReceipt || order.receiptStatus === 'pending_verification') {
        order.hasReceipt = false
        order.receiptStatus = 'verified_and_purged'
        order.voucher = order.voucher && order.voucher !== 'Sin comprobante adjunto'
          ? `${order.voucher} (Verificado y depurado)`
          : 'Comprobante verificado y depurado'
        deleteReceipt(order.id).catch(() => {})
      }

      const resellerStore = useResellerStore()
      resellerStore.addDeliveredOrderToClients(order)
      this.settleOrderPromoReward(order.id, 'credited')

      this.persist(DB_KEYS.INVENTORY)
      this.persist(DB_KEYS.ORDERS)
      saveStreamingOrderToFirebase(order).catch(() => {})

      const deliveryMessage = this.generateDeliveryWhatsAppMessage(order)
      return { success: true, order, deliveryMessage }
    },

    // Despacho Manual con selección de Inventario y Perfiles
    dispatchOrderWithInventory(orderId, inventoryId, deliveryMatches = []) {
      const order = this.orders.find(o => o.id === orderId)
      const inv = this.inventory.find(i => i.id === inventoryId)

      if (!order || !inv) return { error: 'Orden o Cuenta no encontrada' }

      const freeSlots = inv.profiles.filter(p => !p.isAssigned)
      const requiredDevices = deliveryMatches.length || order.devices
      if (freeSlots.length < requiredDevices) {
        return { error: `La cuenta seleccionada solo tiene ${freeSlots.length} perfiles libres (se requieren ${requiredDevices}).` }
      }

      const deliveredProfiles = []
      let matchIdx = 0
      inv.profiles.forEach(p => {
        if (!p.isAssigned && matchIdx < deliveryMatches.length) {
          const match = deliveryMatches[matchIdx]
          p.isAssigned = true
          p.assignedTo = `${order.customerName} (${order.customerNumber})`
          p.name = match.name || `PERFIL ${matchIdx + 1}`
          p.pin = match.pin || String(Math.floor(1000 + Math.random() * 9000))
          deliveredProfiles.push({
            name: p.name,
            pin: p.pin
          })
          matchIdx++
        }
      })

      const remainingFree = inv.profiles.filter(p => !p.isAssigned).length
      if (remainingFree === 0) {
        inv.status = 'Fully Assigned'
      } else {
        inv.status = 'Partially Assigned'
      }

      order.status = 'Dispatched'
      order.accountId = inv.id
      order.accountDetails = {
        email: inv.account,
        pass: inv.pass,
        platform: inv.platform,
        devicesCount: order.devices,
        profiles: deliveredProfiles,
        dispatchedAt: new Date().toLocaleString()
      }

      // Al confirmar cierre y entrega, purgar el comprobante de la mini nube para liberar espacio
      if (order.hasReceipt || order.receiptStatus === 'pending_verification') {
        order.hasReceipt = false
        order.receiptStatus = 'verified_and_purged'
        order.voucher = order.voucher && order.voucher !== 'Sin comprobante adjunto'
          ? `${order.voucher} (Verificado y depurado)`
          : 'Comprobante verificado y depurado'
        deleteReceipt(order.id).catch(() => {})
      }

      const resellerStore = useResellerStore()
      resellerStore.addDeliveredOrderToClients(order)
      this.settleOrderPromoReward(order.id, 'credited')

      this.persist(DB_KEYS.INVENTORY)
      this.persist(DB_KEYS.ORDERS)
      saveStreamingOrderToFirebase(order).catch(() => {})

      const deliveryMessage = this.generateDeliveryWhatsAppMessage(order)

      return { success: true, order, deliveryMessage }
    },

    // Despacho Inteligente en 1 Clic (Auto-asignación según stock disponible)
    smartDispatchOrder(orderId) {
      const order = this.orders.find(o => o.id === orderId)
      if (!order) return { error: 'Orden no encontrada' }

      // Buscar cuenta compatible con suficientes perfiles libres
      const compatible = this.inventory.find(i => 
        i.platform === order.platform && 
        (i.profiles || []).filter(p => !p.isAssigned).length >= order.devices
      )

      if (!compatible) {
        return { 
          error: `Sin stock disponible para ${order.platform} (${order.devices} perfil/es requerido/s). Reabastece o agrega una cuenta primero.` 
        }
      }

      const freeSlots = compatible.profiles.filter(p => !p.isAssigned)
      const basePin = freeSlots[0]?.pin || String(Math.floor(1000 + Math.random() * 9000))

      const matches = (order.profileSelections && order.profileSelections.length > 0)
        ? order.profileSelections.map((req, idx) => ({
            name: req.name || `PERFIL ${idx + 1}`,
            pin: order.pinPreference === 'same' ? basePin : (freeSlots[idx]?.pin || String(Math.floor(1000 + Math.random() * 9000)))
          }))
        : Array.from({ length: order.devices }, (_, idx) => ({
            name: `PERFIL ${idx + 1}`,
            pin: order.pinPreference === 'same' ? basePin : (freeSlots[idx]?.pin || String(Math.floor(1000 + Math.random() * 9000)))
          }))

      return this.dispatchOrderWithInventory(order.id, compatible.id, matches)
    },

    // Generador de Mensaje de Entrega Oficial para WhatsApp
    generateDeliveryWhatsAppMessage(order) {
      if (!order || !order.accountDetails) return ''
      const details = order.accountDetails
      const profilesText = (details.profiles || []).map((p, i) => `  👤 *Perfil ${i + 1}:* ${p.name} (PIN: 🔒 ${p.pin})`).join('\n')
      
      return `🎉 *¡Tu pedido en StreamePro ha sido ENTREGADO con éxito!* 🍿🎬\n\n` +
        `📦 *Orden:* #${order.id} | *Cliente:* ${order.customerName} (${order.customerNumber})\n` +
        `📺 *Servicio:* ${order.platform} - ${order.planLabel || order.devices + ' Pantalla(s)'}\n\n` +
        `🔐 *Credenciales Oficiales:*\n` +
        `📧 *Usuario / Email:* ${details.email}\n` +
        `🔑 *Contraseña:* ${details.pass}\n\n` +
        `👥 *Tus Perfiles & PINs asignados:*\n` +
        `${profilesText}\n\n` +
        `⏳ *Garantía & Vigencia:* 30 días con soporte prioritario.\n\n` +
        `🛡️ *Consulta tu Bóveda Privada de Accesos en cualquier momento:*\n` +
        `👉 https://streamepro.me/boveda\n` +
        `(Ingresa con tu número ${order.customerPhone} o tu código ${order.customerNumber})\n\n` +
        `¡Que disfrutes tu servicio!`
    },

    // Reabastecimiento Dinámico de Stock por Plataforma
    replenishPlatformStock(platform, count = 1) {
      const added = []
      for (let i = 0; i < count; i++) {
        const newAcc = createStarterAccountForPlatform(platform, this.inventory.length + 1 + i)
        this.inventory.push(newAcc)
        added.push(newAcc)
      }
      this.persist(DB_KEYS.INVENTORY)
      return { success: true, count, added }
    },

    // Reabastecimiento Completo de Stock Inicial
    replenishAllStarterStock() {
      const starter = getCleanStarterInventory()
      this.inventory.push(...starter)
      this.persist(DB_KEYS.INVENTORY)
      return { success: true, added: starter.length }
    },

    // Restauración Integral a Base de Datos Depurada de Producción
    async resetDatabaseToCleanSeed() {
      try {
        const res = await applyPristineDatabase()
        
        this.adminAuth = loadDb(DB_KEYS.ADMIN_AUTH, this.adminAuth)
        this.pricingCatalog = loadDb(DB_KEYS.PRICING_CATALOG, CLEAN_PRICING_CATALOG)
        this.inventory = loadDb(DB_KEYS.INVENTORY, [])
        this.resellers = loadDb(DB_KEYS.RESELLERS, [])
        this.resellerApplications = []
        this.orders = []
        this.physicalOrders = []
        this.packages = loadDb(DB_KEYS.PACKAGES, getFreshOfficialCombos())
        this.providerBankAccounts = loadDb(DB_KEYS.PROVIDER_BANK_ACCOUNTS, [])
        this.providerBankInfo = loadDb(DB_KEYS.PROVIDER_BANK, this.providerBankInfo)
        this.bankTransfers = []
        this.walletTransactions = []
        this.resellerAlerts = []
        this.renewalRequests = []
        this.giveaways = loadDb(DB_KEYS.GIVEAWAYS, DEFAULT_PRODUCTION_GIVEAWAYS)
        this.giveawayEntries = []
        this.marketingClicks = []
        this.ensurePhysicalProductsLoaded()
        
        const resellerStore = useResellerStore()
        resellerStore.clients = []
        resellerStore.wallet = 50000
        resellerStore.persist()
        
        return res
      } catch (err) {
        console.error('[Store] Error en resetDatabaseToCleanSeed:', err)
        return { success: false, error: err.message }
      }
    },

    // Administrar Revendedores desde el Panel Proveedor
    async addReseller(resellerData) {
      const existingNums = this.resellers
        .map(r => parseInt(r.id?.replace(/\D/g, '') || '0'))
        .filter(n => !isNaN(n))
      const nextNum = (existingNums.length > 0 ? Math.max(...existingNums) : 0) + 1
      const newId = `RES-${String(nextNum).padStart(2, '0')}`
      
      const safeName = resellerData.name?.trim() || `Distribuidor ${nextNum}`
      const baseUsername = resellerData.username?.trim().toLowerCase() || `distribuidor${nextNum}`
      const rawPassword = resellerData.password?.trim() || generateSecurePassword(14)
      const passwordHash = await hashPasswordPbkdf2(rawPassword)
      const fallbackAlias = `${safeName.split(' ')[0].toUpperCase().replace(/[^A-Z0-9]/g, '') || 'DIST'}.PAGOS.MP`
      
      const newReseller = {
        id: newId,
        name: safeName,
        storeName: resellerData.storeName?.trim() || safeName,
        username: baseUsername,
        password: '',
        passwordHash,
        isActive: resellerData.isActive !== false,
        contactNumber: resellerData.contactNumber?.trim() || '+54 9 11 0000-0000',
        cbuAlias: resellerData.cbuAlias?.trim() || fallbackAlias,
        bankName: resellerData.bankName?.trim() || 'Mercado Pago / Billetera Virtual',
        holderName: resellerData.holderName?.trim() || safeName,
        cuit: resellerData.cuit?.trim() || '20-00000000-0',
        email: resellerData.email?.trim() || '',
        balance: Number(resellerData.balance || 0),
        walletHistory: []
      }

      this.resellers.push(newReseller)
      this.persist(DB_KEYS.RESELLERS)
      saveResellerToFirebase(newReseller).catch(() => {})
      recordSecurityAuditEvent('reseller_created', { resellerId: newId, username: baseUsername })
      return { ...newReseller, temporaryPlainPassword: rawPassword }
    },

    updateReseller(resellerId, updatedData) {
      const res = this.resellers.find(r => r.id === resellerId)
      if (res) {
        Object.assign(res, updatedData)
        this.persist(DB_KEYS.RESELLERS)
        saveResellerToFirebase(res).catch(() => {})
        return { success: true, reseller: res }
      }
      return { error: 'Revendedor no encontrado' }
    },

    updateResellerShopConfig(resellerId, shopConfigUpdates) {
      const res = this.resellers.find(r => r.id === resellerId)
      if (!res) return { error: 'Distribuidor no encontrado' }
      if (!res.shopConfig) res.shopConfig = {}
      Object.assign(res.shopConfig, shopConfigUpdates)
      if (shopConfigUpdates.showPhysical !== undefined) {
        res.shopConfig.showPhysical = Boolean(shopConfigUpdates.showPhysical)
      }
      if (shopConfigUpdates.mercadoPagoEnabled !== undefined) {
        res.shopConfig.mercadoPagoEnabled = Boolean(shopConfigUpdates.mercadoPagoEnabled)
      }
      if (shopConfigUpdates.mercadoPagoAccessToken !== undefined) {
        res.shopConfig.mercadoPagoAccessToken = String(shopConfigUpdates.mercadoPagoAccessToken).trim()
        res.mercadoPagoAccessToken = res.shopConfig.mercadoPagoAccessToken
      }
      if (shopConfigUpdates.mercadoPagoPublicKey !== undefined) {
        res.shopConfig.mercadoPagoPublicKey = String(shopConfigUpdates.mercadoPagoPublicKey).trim()
        res.mercadoPagoPublicKey = res.shopConfig.mercadoPagoPublicKey
      }
      this.persist(DB_KEYS.RESELLERS)
      saveResellerToFirebase(res).catch(() => {})
      return { success: true, shopConfig: res.shopConfig, reseller: res }
    },

    updateResellerAllyConfig(resellerId, allyPayload = {}) {
      const res = this.resellers.find(r => r.id === resellerId)
      if (!res) return { error: 'Revendedor no encontrado' }
      const tierKey = String(allyPayload.tier || res.allyConfig?.tier || 'plata').toLowerCase()
      const tierDef = ALLY_RESELLER_TIERS[tierKey] || ALLY_RESELLER_TIERS.plata
      const enabled = allyPayload.enabled !== undefined ? Boolean(allyPayload.enabled) : Boolean(res.allyConfig?.enabled)
      const discountPct = allyPayload.discountPercent !== undefined && allyPayload.discountPercent !== ''
        ? Math.min(45, Math.max(0, Number(allyPayload.discountPercent)))
        : (enabled ? (allyPayload.tier && ALLY_RESELLER_TIERS[tierKey] ? tierDef.discountPercent : Number(res.allyConfig?.discountPercent ?? tierDef.discountPercent)) : 0)

      res.allyConfig = {
        enabled,
        tier: enabled ? tierKey : 'estandar',
        discountPercent: discountPct,
        platformOverrides: allyPayload.platformOverrides !== undefined
          ? { ...(allyPayload.platformOverrides || {}) }
          : { ...(res.allyConfig?.platformOverrides || {}) },
        notes: allyPayload.notes !== undefined ? String(allyPayload.notes || '').trim() : (res.allyConfig?.notes || ''),
        activatedAt: enabled ? (res.allyConfig?.activatedAt || new Date().toISOString()) : (res.allyConfig?.activatedAt || null),
        updatedAt: new Date().toISOString()
      }

      this.persist(DB_KEYS.RESELLERS)
      saveResellerToFirebase(res).catch(() => {})

      try {
        const resellerStore = useResellerStore()
        if (resellerStore && resellerStore.activeResellerId === res.id && resellerStore.sessionUser) {
          resellerStore.sessionUser = { ...resellerStore.sessionUser, allyConfig: res.allyConfig }
          resellerStore.persist()
        }
      } catch {}

      return { success: true, allyConfig: res.allyConfig, reseller: res }
    },

    toggleResellerPhysicalStore(resellerId) {
      const res = this.resellers.find(r => r.id === resellerId)
      if (!res) return { error: 'Distribuidor no encontrado' }
      if (!res.shopConfig) res.shopConfig = {}
      res.shopConfig.showPhysical = !Boolean(res.shopConfig.showPhysical)
      this.persist(DB_KEYS.RESELLERS)
      saveResellerToFirebase(res).catch(() => {})
      return { success: true, showPhysical: res.shopConfig.showPhysical, reseller: res }
    },

    deleteReseller(resellerId) {
      const idx = this.resellers.findIndex(r => r.id === resellerId)
      if (idx !== -1) {
        this.resellers.splice(idx, 1)
        this.persist(DB_KEYS.RESELLERS)
        deleteResellerFromFirebase(resellerId).catch(() => {})
        return { success: true }
      }
      return { error: 'Revendedor no encontrado' }
    },

    resolveResellerBySlug(slug) {
      if (!slug) return null
      const q = String(slug).trim().toLowerCase()
      if (!q || q === 'direct' || q === 'oficial' || q === 'null' || q === 'undefined') return null

      // 1. Coincidencia por shopSlug directo o shopConfig.slug (ej: shopdc, tecnodigi)
      let found = (this.resellers || []).find(r => 
        r.shopSlug?.toLowerCase() === q || 
        r.shopConfig?.slug?.toLowerCase() === q
      )
      if (found) return found

      // 2. Coincidencia por ID (RES-01, res-01)
      found = (this.resellers || []).find(r => r.id?.toLowerCase() === q)
      if (found) return found

      // 3. Coincidencia por username
      found = (this.resellers || []).find(r => r.username?.toLowerCase() === q)
      if (found) return found

      // 4. Coincidencia por storeName
      found = (this.resellers || []).find(r => 
        r.storeName?.toLowerCase().replace(/[^a-z0-9]/g, '') === q.replace(/[^a-z0-9]/g, '') ||
        r.name?.toLowerCase().replace(/[^a-z0-9]/g, '') === q.replace(/[^a-z0-9]/g, '')
      )
      if (found) return found

      // 5. Coincidencia por número correlativo (ej: 1 -> RES-01)
      const digits = q.replace(/\D/g, '')
      if (digits.length > 0) {
        found = (this.resellers || []).find(r => {
          const rDigits = r.id?.replace(/\D/g, '')
          return rDigits && parseInt(rDigits, 10) === parseInt(digits, 10)
        })
        if (found) return found
      }

      return null
    },

    async updateResellerAuth(resellerId, { username, password, isActive }) {
      const res = this.resellers.find(r => r.id === resellerId)
      if (res) {
        if (username) res.username = username.trim().toLowerCase()
        if (password && password.trim()) {
          const cleanPass = password.trim()
          if (cleanPass.length < 8) {
            return { error: 'La contraseña del distribuidor debe tener al menos 8 caracteres.' }
          }
          res.passwordHash = await hashPasswordPbkdf2(cleanPass)
          res.password = ''
          res.requiresPasswordSetup = false
          recordSecurityAuditEvent('reseller_password_updated', { resellerId, username: res.username })
        }
        if (isActive !== undefined) res.isActive = Boolean(isActive)
        
        const resellerStore = useResellerStore()
        if (resellerStore.activeResellerId === resellerId) {
          if (!res.isActive) {
            resellerStore.logout()
          } else {
            resellerStore.sessionUser = { ...res }
            resellerStore.persist()
          }
        }
        this.persist(DB_KEYS.RESELLERS)
        saveResellerToFirebase(res).catch(() => {})
        return { success: true, reseller: res }
      }
      return { error: 'Revendedor no encontrado' }
    },

    toggleResellerStatus(resellerId) {
      const res = this.resellers.find(r => r.id === resellerId)
      if (res) {
        res.isActive = !res.isActive
        const resellerStore = useResellerStore()
        if (resellerStore.activeResellerId === resellerId && !res.isActive) {
          resellerStore.logout()
        }
        this.persist(DB_KEYS.RESELLERS)
        saveResellerToFirebase(res).catch(() => {})
        return { success: true, isActive: res.isActive, name: res.name }
      }
      return null
    },

    rechargeResellerWallet(resellerId, amount, reason = 'Recarga autorizada por Administración', receiptNumber = '') {
      const res = this.resellers.find(r => r.id === resellerId)
      if (res) {
        const numAmount = Number(amount)
        res.balance = (res.balance || 0) + numAmount
        const receiptCode = receiptNumber || `REC-${Date.now().toString().slice(-6)}`
        const dateStr = new Date().toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        
        const tx = {
          id: `WT-${Date.now().toString().slice(-4)}`,
          resellerId,
          resellerName: res.name,
          amount: numAmount,
          reason,
          receipt: receiptCode,
          date: dateStr,
          balanceAfter: res.balance
        }

        if (!res.walletHistory) res.walletHistory = []
        res.walletHistory.unshift(tx)
        this.walletTransactions.unshift(tx)

        const resellerStore = useResellerStore()
        if (resellerStore.activeResellerId === resellerId) {
          resellerStore.wallet = res.balance
          if (resellerStore.sessionUser && resellerStore.sessionUser.id === resellerId) {
            resellerStore.sessionUser.balance = res.balance
          }
        }

        this.sendAlertToReseller({
          resellerId,
          clientId: null,
          clientNumber: 'BILLETERA',
          clientName: res.name,
          type: 'general',
          title: `Carga de Saldo en Billetera: +$${numAmount} ARS`,
          message: `El Administrador acreditó $${numAmount} ARS a tu Billetera (Comprobante: ${receiptCode}). Motivo: ${reason}. Saldo actual: $${res.balance} ARS.`
        })

        this.persist(DB_KEYS.RESELLERS)
        this.persist(DB_KEYS.WALLET_TRANSACTIONS)
        saveResellerToFirebase(res).catch(() => {})
        return { success: true, newBalance: res.balance, tx }
      }
      return { error: 'Revendedor no encontrado' }
    },

    sendAlertToReseller({ resellerId, clientId, clientNumber, clientName, title, message, type = 'general' }) {
      this.resellerAlerts.unshift({
        id: `ALT-${Date.now().toString().slice(-4)}`,
        resellerId,
        clientId,
        clientNumber,
        clientName,
        type,
        title,
        message,
        date: new Date().toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
        read: false,
        statusText: 'YA FUE AVISADO'
      })
      this.persist(DB_KEYS.RESELLER_ALERTS)
    },

    dismissAlert(alertId) {
      const idx = this.resellerAlerts.findIndex(a => a.id === alertId)
      if (idx !== -1) {
        this.resellerAlerts.splice(idx, 1)
        this.persist(DB_KEYS.RESELLER_ALERTS)
        return true
      }
      return false
    },

    clearResellerAlerts(resellerId = null) {
      if (!resellerId || resellerId === 'All') {
        this.resellerAlerts = []
      } else {
        this.resellerAlerts = this.resellerAlerts.filter(a => a.resellerId !== resellerId)
      }
      this.persist(DB_KEYS.RESELLER_ALERTS)
    },

    broadcastPasswordUpdateToActiveClients(accountEmail, newPassword, reason = 'Actualización preventiva de seguridad') {
      const resellerStore = useResellerStore()
      let updatedCount = 0
      
      resellerStore.clients.forEach(client => {
        if (client.account.toLowerCase() === accountEmail.toLowerCase() && client.status === 'Activa') {
          client.pass = newPassword
          client.notes = `Contraseña actualizada por Proveedor el ${new Date().toLocaleDateString()}. Motivo: ${reason}`
          updatedCount++
          
          this.sendAlertToReseller({
            resellerId: client.resellerId,
            clientId: client.id,
            clientNumber: client.clientNumber,
            clientName: client.name,
            type: 'password_update',
            title: `Nueva Contraseña para ${client.name} (${client.clientNumber})`,
            message: `El Proveedor actualizó la contraseña para la cuenta ${client.account}. Nueva clave: ${newPassword}. Suscripción Activa vinculada.`,
          })
        }
      })
      
      resellerStore.persist()
      return updatedCount
    },

    // Solicitud de Actualización de Hogar Netflix
    requestHogarUpdate({ account, profileName, clientName, clientNumber, tvModel = '', phone = '', resellerId = 'DIRECT' }) {
      const alertId = `HOG-${Date.now().toString().slice(-4)}`
      const msg = `El cliente solicitó actualización de Hogar con Netflix para la cuenta ${account} (Perfil: ${profileName || 'Principal'}${tvModel ? `, TV: ${tvModel}` : ''}). Contacto: ${phone || 'No especificado'}.`
      this.resellerAlerts.unshift({
        id: alertId,
        resellerId: resellerId || 'DIRECT',
        clientNumber: clientNumber || 'CLI',
        clientName: clientName || 'Cliente',
        type: 'hogar_netflix',
        title: '🏠 Solicitud de Hogar Netflix',
        message: msg,
        date: new Date().toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
        read: false,
        urgent: true
      })
      this.persist(DB_KEYS.RESELLER_ALERTS)
      this.createSupportTicket({
        orderId: alertId,
        clientNumber: clientNumber || 'CLI',
        clientName: clientName || 'Cliente',
        phone: phone || '',
        category: 'hogar_netflix',
        subject: `🏠 Actualizar Hogar Netflix (${account})`,
        message: msg,
        resellerId: resellerId || 'DIRECT'
      })
      return { success: true, id: alertId }
    },

    // CREAR PEDIDO STREAMING DIGITAL (DIRECTO O POR REVENDEDOR)
    async createStreamingOrder(orderData) {
      const isDirect = !orderData.resellerId || orderData.resellerId === 'DIRECT'
      const resellerObj = isDirect ? null : this.resellers.find(r => r.id === orderData.resellerId)
      
      const isPackage = isPackageOrder(orderData)
      const isGaming = !isPackage && isGamingOrder(orderData)

      const cleanGameTitle = isGaming 
        ? (orderData.gameTitle || (orderData.platform && !['PS4 / PS5', 'PS4', 'PS5', 'PlayStation'].includes(orderData.platform.trim()) ? orderData.platform.replace(/\s*\((PS4|PS5|PS4\s*\/\s*PS5|PlayStation)\)/i, '').trim() : null))
        : null
      const gamePlatform = isGaming ? (orderData.gamePlatform || 'PS4 / PS5') : null
      
      let resolvedPlatform = String(orderData.platform || '').trim()
      if (isGaming && cleanGameTitle) {
        resolvedPlatform = (resolvedPlatform && resolvedPlatform.includes(cleanGameTitle))
          ? resolvedPlatform
          : `${cleanGameTitle} (${gamePlatform})`
      }

      const newOrder = {
        id: orderData.id || `ORD-${Date.now().toString().slice(-4)}`,
        customerNumber: orderData.customerNumber || `CLI-${Math.floor(1000 + Math.random() * 9000)}`,
        customerName: orderData.customerName || 'Cliente',
        customerPhone: orderData.customerPhone || '',
        email: orderData.email || orderData.customerEmail || '',
        pin: orderData.pin || null,
        platform: resolvedPlatform,
        activationEmail: orderData.activationEmail || null,
        devices: orderData.devices || 1,
        quantity: Math.max(1, Number(orderData.quantity || 1)),
        pinPreference: orderData.pinPreference || 'same',
        planKey: orderData.planKey,
        planLabel: orderData.planLabel,
        providerCost: orderData.providerCost || 0,
        resellerProfit: isDirect ? 0 : (orderData.resellerProfit || 0),
        clientPrice: orderData.clientPrice || 0,
        resellerId: isDirect ? 'DIRECT' : orderData.resellerId,
        resellerName: isDirect ? 'StreamePro Oficial (Venta Directa)' : (resellerObj?.name || orderData.resellerName || 'Distribuidor Asignado'),
        voucher: orderData.voucher || 'Sin comprobante adjunto',
        hasReceipt: Boolean(orderData.hasReceipt),
        receiptFileName: orderData.receiptFileName || null,
        receiptFileType: orderData.receiptFileType || null,
        receiptFileSize: orderData.receiptFileSize || 0,
        receiptStatus: orderData.hasReceipt ? 'pending_verification' : 'no_receipt',
        paymentMethod: orderData.paymentMethod || 'Transferencia Bancaria',
        orderType: isGaming ? 'gaming' : (isPackage ? 'package' : 'streaming'),
        isPackage: isPackage,
        packageId: isPackage ? (orderData.packageId || orderData.id || null) : null,
        packageName: isPackage ? (orderData.packageName || orderData.name || orderData.platform || null) : null,
        services: isPackage ? (orderData.services || []) : null,
        gameId: isGaming ? (orderData.gameId || null) : null,
        gameTitle: isGaming ? (cleanGameTitle || 'Videojuego PS4 / PS5') : null,
        gamePlatform: isGaming ? gamePlatform : null,
        licenseType: isGaming ? (orderData.licenseType || null) : null,
        licenseLabel: isGaming ? (orderData.licenseLabel || null) : null,
        fulfillmentProvider: isGaming ? (orderData.fulfillmentProvider || null) : null,
        fulfillmentProviderName: isGaming ? (orderData.fulfillmentProviderName || null) : null,
        providerUrl: isGaming ? (orderData.providerUrl || null) : null,
        category: isGaming ? 'Videojuegos Digitales' : 'Streaming',
        promoCode: orderData.promoCode || null,
        promoDiscountAmount: Number(orderData.promoDiscountAmount || 0),
        discountUserId: orderData.discountUserId || null,
        referrerRewardAmount: Number(orderData.referrerRewardAmount || 0),
        referrerRewardStatus: orderData.referrerRewardAmount > 0 ? 'Pendiente' : null,
        profileSelections: (orderData.profileSelections || []).map(p => ({
          name: p.name
        })),
        status: 'Waiting Provider',
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        createdDate: new Date().toISOString()
      }

      this.orders.unshift(newOrder)
      this.persist(DB_KEYS.ORDERS)

      // Guardar en la nube (Firebase Firestore) con AWAIT garantizado
      try {
        await saveStreamingOrderToFirebase(newOrder)
      } catch (e) {
        console.warn('[Firebase] Error guardando streaming order:', e)
      }

      // Registrar o actualizar automáticamente al cliente en el Directorio de Usuarios
      this.registerOrUpdateUser({
        name: newOrder.customerName,
        phone: newOrder.customerPhone,
        email: newOrder.email,
        clientNumber: newOrder.customerNumber,
        pin: orderData.pin,
        resellerId: newOrder.resellerId,
        amount: newOrder.clientPrice,
        role: 'client',
        isNewOrder: true
      })

      // Alertar al revendedor solo si la venta provino de su enlace
      if (!isDirect && resellerObj) {
        this.sendAlertToReseller({
          resellerId: resellerObj.id,
          clientId: null,
          clientNumber: newOrder.customerNumber,
          clientName: newOrder.customerName,
          type: 'general',
          title: `Nuevo Pedido Streaming (${newOrder.platform})`,
          message: `El cliente ${newOrder.customerName} realizó un pedido de ${newOrder.platform} (${newOrder.planLabel}). Ganancia referida: $${newOrder.resellerProfit.toLocaleString()} ARS. En proceso de despacho por Proveedor.`
        })
      }

      return { success: true, order: newOrder }
    },

    // PEDIDOS FÍSICOS
    async createPhysicalOrder({ customerNumber, customerName, customerPhone, pin = null, shippingAddress, resellerId, source = 'store', items, paymentMethod = 'Transferencia Bancaria', voucher = '', hasReceipt = false, receiptFileName = null, receiptFileType = null, receiptFileSize = 0, promoCode = null, promoDiscountAmount = 0, discountUserId = null, referrerRewardAmount = 0, overrideTotalAmount = null }) {
      const isDirect = !resellerId || resellerId === 'DIRECT'
      const targetResellerId = isDirect ? 'DIRECT' : resellerId
      const resellerObj = isDirect ? null : this.resellers.find(r => r.id === targetResellerId)
      const isSharedUrl = !isDirect && source === 'shared_url'
      const commissionRate = isDirect ? 0 : (isSharedUrl ? 0.03 : 0.01)
      
      const rawTotal = items.reduce((sum, item) => sum + ((item.clientPrice || item.priceNumeric || 0) * item.quantity), 0)
      const totalAmount = overrideTotalAmount !== null && overrideTotalAmount !== undefined ? Math.max(0, Number(overrideTotalAmount)) : Math.max(0, rawTotal - Number(promoDiscountAmount || 0))
      const commissionAmount = isDirect ? 0 : Math.round(totalAmount * commissionRate)
      const orderId = `PED-FIS-${Date.now().toString().slice(-4)}`

      const newOrder = {
        id: orderId,
        customerNumber: customerNumber || `CLI-${Math.floor(1000 + Math.random() * 9000)}`,
        customerName: customerName || 'Cliente',
        customerPhone: customerPhone || OFFICIAL_PROVIDER_WHATSAPP,
        shippingAddress: shippingAddress || 'Retiro en punto acordado / Envío a coordinar',
        resellerId: targetResellerId,
        resellerName: isDirect ? 'StreamePro Tienda Oficial (Venta Directa)' : (resellerObj?.name || 'Distribuidor Asignado'),
        source: isDirect ? 'direct_store' : source,
        commissionRate,
        commissionAmount,
        totalAmount,
        promoCode: promoCode || null,
        promoDiscountAmount: Number(promoDiscountAmount || 0),
        discountUserId: discountUserId || null,
        referrerRewardAmount: Number(referrerRewardAmount || 0),
        referrerRewardStatus: referrerRewardAmount > 0 ? 'Pendiente' : null,
        paymentMethod,
        hasReceipt: Boolean(hasReceipt),
        receiptFileName: receiptFileName || null,
        receiptFileType: receiptFileType || null,
        receiptFileSize: receiptFileSize || 0,
        receiptStatus: hasReceipt ? 'pending_verification' : 'no_receipt',
        voucher: voucher || 'Sin comprobante adjunto',
        status: 'Pendiente',
        createdAt: new Date().toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
        items: items.map(i => ({
          id: i.id,
          name: i.name,
          sku: i.sku || '',
          variantName: i.variantName || '',
          variantId: i.variantId || null,
          price: i.priceFormatted || i.price || `$${i.clientPrice || i.priceNumeric}`,
          priceNumeric: i.clientPrice || i.priceNumeric,
          image: i.image,
          quantity: i.quantity
        }))
      }

      newOrder.pin = pin || null
      this.physicalOrders.unshift(newOrder)
      this.persist(DB_KEYS.PHYSICAL_ORDERS)

      // Guardar en la nube (Firebase Firestore) con AWAIT garantizado
      try {
        await savePhysicalOrderToFirebase(newOrder)
      } catch (e) {
        console.warn('[Firebase] Error guardando physical order:', e)
      }

      // Registrar o actualizar automáticamente al cliente en el Directorio de Usuarios
      this.registerOrUpdateUser({
        name: newOrder.customerName,
        phone: newOrder.customerPhone,
        clientNumber: newOrder.customerNumber,
        pin: pin,
        address: newOrder.shippingAddress,
        resellerId: targetResellerId,
        amount: totalAmount,
        role: 'client',
        isNewOrder: true
      })

      if (!isDirect && resellerObj) {
        this.sendAlertToReseller({
          resellerId: targetResellerId,
          clientId: null,
          clientNumber: newOrder.customerNumber,
          clientName: newOrder.customerName,
          type: 'general',
          title: `Nuevo Pedido Físico Pendiente (${isSharedUrl ? '3% Link Compartido' : '1% Tienda'})`,
          message: `El cliente ${newOrder.customerName} realizó el pedido ${orderId} por $${totalAmount.toLocaleString()} ARS. Comisión estimada: +$${commissionAmount.toLocaleString()} ARS (${commissionRate * 100}%). En espera de aprobación por Administración.`
        })
      }

      this.persist(DB_KEYS.PHYSICAL_ORDERS)
      return { success: true, order: newOrder }
    },

    markPhysicalOrderReceived(orderId) {
      const order = this.physicalOrders.find(o => o.id === orderId)
      if (!order) return { error: 'Pedido no encontrado' }

      order.status = 'Recibido'
      order.receivedAt = new Date().toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      order.statusNote = 'Un vendedor oficial de la tienda física se comunicará para continuar con el pedido y asesorarte en stock y datos de pago.'

      this.sendAlertToReseller({
        resellerId: order.resellerId,
        clientId: null,
        clientNumber: order.customerNumber,
        clientName: order.customerName,
        type: 'general',
        title: `Pedido Físico Recibido (${order.id})`,
        message: `El pedido ${order.id} de ${order.customerName} pasó a RECIBIDO. Un vendedor oficial se pondrá en contacto directo para verificar stock y coordinar el pago/envío.`
      })

      this.persist(DB_KEYS.PHYSICAL_ORDERS)
      savePhysicalOrderToFirebase(order).catch(() => {})
      return { success: true, order }
    },

    confirmPhysicalOrder(orderId) {
      const order = this.physicalOrders.find(o => o.id === orderId)
      if (!order) return { error: 'Pedido no encontrado' }
      if (order.status === 'Confirmado' || order.status === 'Aprobado') {
        return { error: 'El pedido ya se encuentra confirmado' }
      }

      order.status = 'Confirmado'
      order.confirmedAt = new Date().toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      order.statusNote = 'Compra confirmada por el Administrador. Pedido en proceso de entrega y comisión disponible en billetera.'

      const reseller = this.resellers.find(r => r.id === order.resellerId)
      if (reseller && order.commissionAmount > 0) {
        reseller.balance = (reseller.balance || 0) + order.commissionAmount
        const receiptCode = `COM-${order.id}`
        const dateStr = new Date().toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

        const tx = {
          id: `WT-${Date.now().toString().slice(-4)}`,
          resellerId: reseller.id,
          resellerName: reseller.name,
          amount: order.commissionAmount,
          reason: `Comisión ${order.commissionRate * 100}% por Venta Física Confirmada (${order.id})`,
          receipt: receiptCode,
          date: dateStr,
          balanceAfter: reseller.balance
        }

        if (!reseller.walletHistory) reseller.walletHistory = []
        reseller.walletHistory.unshift(tx)
        this.walletTransactions.unshift(tx)

        const resellerStore = useResellerStore()
        if (resellerStore.activeResellerId === reseller.id) {
          resellerStore.wallet = reseller.balance
          if (resellerStore.sessionUser && resellerStore.sessionUser.id === reseller.id) {
            resellerStore.sessionUser.balance = reseller.balance
          }
        }

        this.sendAlertToReseller({
          resellerId: reseller.id,
          clientId: null,
          clientNumber: order.customerNumber,
          clientName: order.customerName,
          type: 'general',
          title: `¡Comisión Acreditada! +$${order.commissionAmount.toLocaleString()} ARS`,
          message: `El Administrador CONFIRMÓ la compra física ${order.id}. Se acreditaron $${order.commissionAmount.toLocaleString()} ARS a tu Billetera como saldo disponible. Saldo actual: $${reseller.balance.toLocaleString()} ARS.`
        })

        this.persist(DB_KEYS.RESELLERS)
        this.persist(DB_KEYS.WALLET_TRANSACTIONS)
        saveResellerToFirebase(reseller).catch(() => {})
      }

      // Al confirmar cierre del pedido físico, purgar el comprobante de la mini nube para liberar espacio
      if (order.hasReceipt || order.receiptStatus === 'pending_verification') {
        order.hasReceipt = false
        order.receiptStatus = 'verified_and_purged'
        order.voucher = order.voucher && order.voucher !== 'Sin comprobante adjunto'
          ? `${order.voucher} (Verificado y depurado)`
          : 'Comprobante verificado y depurado'
        deleteReceipt(order.id).catch(() => {})
      }

      this.settleOrderPromoReward(order.id, 'credited', true)

      this.persist(DB_KEYS.PHYSICAL_ORDERS)
      savePhysicalOrderToFirebase(order).catch(() => {})
      return { success: true, order }
    },

    // Purga definitiva de comprobante desde la interfaz para liberar almacenamiento
    async purgeOrderReceipt(orderId, isPhysical = false) {
      if (isPhysical) {
        const pOrder = this.physicalOrders.find(o => o.id === orderId)
        if (pOrder) {
          pOrder.hasReceipt = false
          pOrder.receiptStatus = 'verified_and_purged'
          pOrder.voucher = pOrder.voucher && pOrder.voucher !== 'Sin comprobante adjunto'
            ? `${pOrder.voucher} (Depurado)`
            : 'Comprobante verificado y depurado'
          this.persist(DB_KEYS.PHYSICAL_ORDERS)
        }
      } else {
        const order = this.orders.find(o => o.id === orderId)
        if (order) {
          order.hasReceipt = false
          order.receiptStatus = 'verified_and_purged'
          order.voucher = order.voucher && order.voucher !== 'Sin comprobante adjunto'
            ? `${order.voucher} (Depurado)`
            : 'Comprobante verificado y depurado'
          this.persist(DB_KEYS.ORDERS)
        }
      }
      await deleteReceipt(orderId)
      return { success: true }
    },

    approvePhysicalOrder(orderId) {
      return this.confirmPhysicalOrder(orderId)
    },

    cancelPhysicalOrder(orderId, reason = 'Cancelado por administración o falta de stock') {
      const order = this.physicalOrders.find(o => o.id === orderId)
      if (!order) return { error: 'Pedido no encontrado' }

      order.status = 'Cancelado'
      order.cancelReason = reason
      order.cancelledAt = new Date().toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

      this.sendAlertToReseller({
        resellerId: order.resellerId,
        clientId: null,
        clientNumber: order.customerNumber,
        clientName: order.customerName,
        type: 'incident',
        title: `Pedido Físico Cancelado (${order.id})`,
        message: `El Administrador canceló el pedido ${order.id} de ${order.customerName}. Motivo: ${reason}.`
      })

      this.settleOrderPromoReward(order.id, 'cancelled', true)

      this.persist(DB_KEYS.PHYSICAL_ORDERS)
      savePhysicalOrderToFirebase(order).catch(() => {})
      return { success: true, order }
    },

    cancelStreamingOrder(orderId, reason = 'Cancelado por administración') {
      const order = this.orders.find(o => o.id === orderId)
      if (!order) return { error: 'Orden no encontrada' }

      order.status = 'Cancelado'
      order.cancelReason = reason
      order.cancelledAt = new Date().toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

      this.settleOrderPromoReward(order.id, 'cancelled', false)

      this.persist(DB_KEYS.ORDERS)
      saveStreamingOrderToFirebase(order).catch(() => {})
      return { success: true, order }
    },

    updateGamingOrderStatus(orderId, newStatus = 'Dispatched') {
      const order = (this.orders || []).find(o => o.id === orderId)
      if (!order) return { error: 'Orden no encontrada' }
      order.status = newStatus
      if (newStatus === 'Dispatched' || newStatus === 'Entregado') {
        order.dispatchedAt = new Date().toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        this.settleOrderPromoReward(order.id, 'credited', false)
      } else {
        delete order.dispatchedAt
        if (newStatus === 'Cancelado') {
          this.settleOrderPromoReward(order.id, 'cancelled', false)
        }
      }

      this.persist(DB_KEYS.ORDERS)
      saveStreamingOrderToFirebase(order).catch(() => {})
      return { success: true, order }
    },

    updateGamingOrderGameTitle(orderId, newGameTitle, newPlatform = 'PS4 / PS5', newLicense = null) {
      const order = (this.orders || []).find(o => o.id === orderId)
      if (!order) return { error: 'Orden no encontrada' }
      const clean = (newGameTitle || '').trim()
      if (!clean) return { error: 'El nombre del juego no puede estar vacío' }
      
      order.gameTitle = clean
      order.orderType = 'gaming'
      order.category = 'Videojuegos Digitales'
      order.gamePlatform = newPlatform || 'PS4 / PS5'
      order.platform = clean.includes(order.gamePlatform) ? clean : `${clean} (${order.gamePlatform})`
      
      if (newLicense) {
        order.licenseType = newLicense
        order.licenseLabel = newLicense === 'primary' ? '⭐️ Cuenta Primaria' : '⚡️ Cuenta Secundaria'
      }

      this.persist(DB_KEYS.ORDERS)
      saveStreamingOrderToFirebase(order).catch(() => {})
      return { success: true, order }
    },

    deleteStreamingOrder(orderId) {
      const idx = this.orders.findIndex(o => o.id === orderId)
      if (idx === -1) return { error: 'Orden no encontrada' }
      const removed = this.orders.splice(idx, 1)[0]
      this.persist(DB_KEYS.ORDERS)
      if (removed.hasReceipt || removed.receiptStatus) {
        deleteReceipt(removed.id).catch(() => {})
      }
      deleteOrderFromFirebase(removed.id).catch(() => {})
      return { success: true }
    },

    deletePhysicalOrder(orderId) {
      const idx = this.physicalOrders.findIndex(o => o.id === orderId)
      if (idx === -1) return { error: 'Pedido no encontrado' }
      const removed = this.physicalOrders.splice(idx, 1)[0]
      this.persist(DB_KEYS.PHYSICAL_ORDERS)
      if (removed.hasReceipt || removed.receiptStatus) {
        deleteReceipt(removed.id).catch(() => {})
      }
      deletePhysicalOrderFromFirebase(removed.id).catch(() => {})
      return { success: true }
    },

    clearStreamingOrders() {
      const toRemove = this.orders.filter(o => !isGamingOrder(o))
      toRemove.forEach(o => {
        if (o.hasReceipt || o.receiptStatus) deleteReceipt(o.id).catch(() => {})
        deleteOrderFromFirebase(o.id).catch(() => {})
      })
      this.orders = this.orders.filter(o => isGamingOrder(o))
      this.persist(DB_KEYS.ORDERS)
      return { success: true, count: toRemove.length }
    },

    clearGamingOrders() {
      const toRemove = this.orders.filter(o => isGamingOrder(o))
      toRemove.forEach(o => {
        if (o.hasReceipt || o.receiptStatus) deleteReceipt(o.id).catch(() => {})
        deleteOrderFromFirebase(o.id).catch(() => {})
      })
      this.orders = this.orders.filter(o => !isGamingOrder(o))
      this.persist(DB_KEYS.ORDERS)
      return { success: true, count: toRemove.length }
    },

    clearPhysicalOrders() {
      const count = this.physicalOrders.length
      this.physicalOrders.forEach(o => {
        if (o.hasReceipt || o.receiptStatus) deleteReceipt(o.id).catch(() => {})
        deletePhysicalOrderFromFirebase(o.id).catch(() => {})
      })
      this.physicalOrders = []
      this.persist(DB_KEYS.PHYSICAL_ORDERS)
      return { success: true, count }
    },

    clearAllIncomingOrdersForProduction() {
      const streamingCount = this.orders.length
      const physicalCount = this.physicalOrders.length
      const renewalCount = this.renewalRequests.length

      this.orders.forEach(o => {
        if (o.hasReceipt || o.receiptStatus) deleteReceipt(o.id).catch(() => {})
        deleteOrderFromFirebase(o.id).catch(() => {})
      })
      this.physicalOrders.forEach(o => {
        if (o.hasReceipt || o.receiptStatus) deleteReceipt(o.id).catch(() => {})
        deletePhysicalOrderFromFirebase(o.id).catch(() => {})
      })

      this.orders = []
      this.physicalOrders = []
      this.renewalRequests = []

      this.persist(DB_KEYS.ORDERS)
      this.persist(DB_KEYS.PHYSICAL_ORDERS)
      this.persist(DB_KEYS.RENEWAL_REQUESTS)

      const resellerStore = useResellerStore()
      if (resellerStore) {
        resellerStore.clients = []
        resellerStore.persist()
      }

      return {
        success: true,
        clearedStreaming: streamingCount,
        clearedPhysical: physicalCount,
        clearedRenewals: renewalCount
      }
    },

    createPackage({ title, category = 'streaming', description, badge, durationDays = '30', devices = '1', services = [], logos = [], image = '', promoPrice, originalPrice, providerCost, platformProfit, resellerCost, resellerProfit, discountPercent, options = [], createdBy = 'provider', resellerId = 'ALL' }) {
      const origPrice = Number(originalPrice) || services.reduce((sum, s) => sum + (Number(s.regularPrice) || 0), 0)
      const costTotal = providerCost !== undefined ? Number(providerCost) : services.reduce((sum, s) => sum + (Number(s.cost) || 0), 0)
      
      // Estructura oficial de 3 niveles:
      // 1. providerCost: Precio Proveedor
      // 2. resellerCost: Precio con Ganancia Propia (providerCost + platformProfit)
      let finalResellerCost = resellerCost !== undefined ? Number(resellerCost) : (platformProfit !== undefined ? costTotal + Number(platformProfit) : Math.round((costTotal * 1.30) / 100) * 100)
      let finalPlatformProfit = platformProfit !== undefined ? Number(platformProfit) : Math.max(0, finalResellerCost - costTotal)

      // 3. promoPrice: Precio Promo Venta Cliente
      const finalPromo = Number(promoPrice || origPrice)
      
      // 4. resellerProfit: Lo que Gana el Revendedor (promoPrice - resellerCost)
      let finalResellerProfit = resellerProfit !== undefined ? Number(resellerProfit) : Math.max(0, finalPromo - finalResellerCost)
      const discountPct = discountPercent !== undefined ? Number(discountPercent) : (origPrice > 0 ? Math.max(0, Math.round(((origPrice - finalPromo) / origPrice) * 100)) : 0)
      const sku = `PKG-${Date.now().toString().slice(-4)}`

      const newPkg = {
        id: sku,
        sku,
        title: title || 'Combo Especial de Streaming',
        category: category || 'streaming',
        description: description || 'Paquete exclusivo con múltiples plataformas combinadas.',
        badge: badge || (discountPct > 0 ? `🔥 ${discountPct}% OFF` : '⭐ COMBO VIP'),
        durationDays: String(durationDays || '30'),
        devices: String(devices || '1'),
        isManualDevices: true,
        devicesLabel: Number(devices) === 1 ? '1 Dispositivo' : `${devices || 1} Dispositivos`,
        services: services.map(s => ({
          platform: s.platform,
          planKey: s.planKey || '1_perfil',
          planLabel: s.planLabel || '1 Pantalla',
          units: Number(s.units || 1),
          regularPrice: Number(s.regularPrice || 0),
          cost: Number(s.cost || 0),
          ...(s.itemKind ? { itemKind: s.itemKind } : {}),
          ...(s.gameId ? { gameId: s.gameId } : {}),
          ...(s.licenseType ? { licenseType: s.licenseType } : {}),
          ...(s.image ? { image: s.image } : {})
        })),
        options: Array.isArray(options) ? JSON.parse(JSON.stringify(options)) : [],
        logos: Array.isArray(logos) ? logos : [],
        image: image || '/flyers/combos/combo-default.jpg',
        originalPrice: origPrice,
        promoPrice: finalPromo,
        providerCost: costTotal,
        platformProfit: finalPlatformProfit,
        resellerCost: finalResellerCost,
        resellerProfit: finalResellerProfit,
        discountPercent: discountPct,
        createdBy,
        resellerId: resellerId || 'ALL',
        active: true,
        createdAt: new Date().toISOString().split('T')[0]
      }

      this.packages = [newPkg, ...this.packages]
      this.persist(DB_KEYS.PACKAGES)

      if (createdBy === 'provider') {
        this.sendAlertToReseller({
          resellerId: 'All',
          clientId: null,
          clientNumber: 'OFERTAS',
          clientName: 'Novedad Mayorista',
          type: 'general',
          title: `¡Nuevo Paquete Oficial Mayorista: ${newPkg.title}!`,
          message: `El Proveedor lanzó el combo oficial ${newPkg.title}. Precio Oferta: $${finalPromo.toLocaleString()} ARS. Disponible para vender y promocionar.`
        })
      }

      return { success: true, package: newPkg }
    },

    updatePackage(pkgId, patch) {
      const idx = this.packages.findIndex(p => p.id === pkgId)
      if (idx === -1) return { error: 'Paquete no encontrado' }
      const p = this.packages[idx]
      const updated = { 
        ...p, 
        ...patch, 
        isManualPrice: true,
        isManualDevices: true
      }
      if (patch.devices !== undefined) {
        updated.isManualDevices = true
        updated.devices = String(patch.devices)
        updated.devicesLabel = Number(patch.devices) === 1 ? '1 Dispositivo' : `${patch.devices} Dispositivos`
      }
      if (patch.promoPrice !== undefined || patch.originalPrice !== undefined || patch.providerCost !== undefined || patch.resellerCost !== undefined || patch.platformProfit !== undefined || patch.resellerProfit !== undefined) {
        const orig = Number(updated.originalPrice || 0)
        const promo = Number(updated.promoPrice || 0)
        const cost = Number(updated.providerCost || 0)

        if (patch.resellerCost !== undefined) {
          updated.resellerCost = Number(patch.resellerCost || 0)
          updated.platformProfit = Math.max(0, updated.resellerCost - cost)
        } else if (patch.platformProfit !== undefined) {
          updated.platformProfit = Number(patch.platformProfit || 0)
          updated.resellerCost = cost + updated.platformProfit
        }

        if (patch.resellerProfit !== undefined) {
          updated.resellerProfit = Number(patch.resellerProfit || 0)
        } else if (promo > (updated.resellerCost || cost)) {
          updated.resellerProfit = promo - (updated.resellerCost || cost)
        }

        if (orig > promo && orig > 0) {
          updated.discountPercent = Math.round(((orig - promo) / orig) * 100)
        }
      }
      this.packages = [
        ...this.packages.slice(0, idx),
        updated,
        ...this.packages.slice(idx + 1)
      ]
      this.persist(DB_KEYS.PACKAGES)
      return { success: true, package: updated }
    },

    duplicatePackage(pkgId) {
      const orig = this.packages.find(p => p.id === pkgId)
      if (!orig) return { error: 'Paquete no encontrado' }
      const newSku = `PKG-${Date.now().toString().slice(-4)}`
      const clone = {
        ...JSON.parse(JSON.stringify(orig)),
        id: newSku,
        sku: newSku,
        title: `${orig.title} (Copia)`,
        createdAt: new Date().toISOString().split('T')[0]
      }
      this.packages.unshift(clone)
      this.persist(DB_KEYS.PACKAGES)
      return { success: true, package: clone }
    },

    syncOfficialPackages(force = false) {
      const fresh = getFreshOfficialCombos()
      if (force) {
        this.packages = fresh
      } else {
        const existingMap = new Map(this.packages.map(p => [p.sku || p.id, p]))
        const merged = fresh.map(f => {
          const key = f.sku || f.id
          if (existingMap.has(key)) {
            const existing = existingMap.get(key)
            return {
              ...f,
              image: existing.image || f.image,
              active: existing.active !== undefined ? existing.active : f.active,
              ...(Array.isArray(existing.options) && existing.options.length > 0 ? { options: existing.options } : {})
            }
          }
          return f
        })
        this.packages.forEach(p => {
          const key = p.sku || p.id
          if (!fresh.some(f => (f.sku || f.id) === key)) {
            merged.push(p)
          }
        })
        this.packages = merged
      }
      this.persist(DB_KEYS.PACKAGES)
      return { success: true, total: this.packages.length }
    },

    togglePackage(pkgId) {
      const p = this.packages.find(pkg => pkg.id === pkgId)
      if (p) {
        p.active = !p.active
        this.persist(DB_KEYS.PACKAGES)
        return { success: true, active: p.active }
      }
      return { error: 'Paquete no encontrado' }
    },

    deletePackage(pkgId) {
      const idx = this.packages.findIndex(pkg => pkg.id === pkgId)
      if (idx !== -1) {
        this.packages = this.packages.filter(pkg => pkg.id !== pkgId)
        this.persist(DB_KEYS.PACKAGES)
        return { success: true }
      }
      return { error: 'Paquete no encontrado' }
    },

    // GESTIÓN DE SOLICITUDES DE NUEVOS REVENDEDORES DESDE EL LANDING PAGE
    async submitResellerApplication(applicationData) {
      const newApp = {
        id: `APP-${Date.now().toString().slice(-4)}`,
        fullName: applicationData.fullName?.trim() || '',
        whatsapp: applicationData.whatsapp?.trim() || '',
        email: applicationData.email?.trim() || '',
        city: applicationData.city?.trim() || '',
        storeName: applicationData.storeName?.trim() || '',
        experience: applicationData.experience || 'Quiero empezar desde cero',
        programType: applicationData.programType || 'general',
        preferredAllyTier: applicationData.preferredAllyTier || 'plata',
        notes: applicationData.notes?.trim() || '',
        status: 'pending', // 'pending' | 'approved' | 'rejected'
        submittedAt: new Date().toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
        submittedDate: new Date().toISOString(),
        createdResellerId: null
      }
      this.resellerApplications.unshift(newApp)
      this.persist(DB_KEYS.RESELLER_APPLICATIONS)

      // Guardar en la nube Firebase Firestore en tiempo real para que llegue al panel de inmediato
      let cloudSaved = false
      try {
        cloudSaved = await saveResellerApplicationToFirebase(newApp)
      } catch (err) {
        console.warn('Fallo guardado Firebase de postulante:', err)
      }

      // Notificar al bot de Telegram en tiempo real vía gateway resiliente (local o fallback streamepro.me)
      const tgRes = await sendNotifyGateway({ applicant: newApp })
      if (!tgRes.success) {
        console.warn('Aviso Telegram de nuevo postulante no entregado:', tgRes.error)
      }

      // Registrar en Centro de Notificaciones & aviso en navegador
      notifyIncomingAdminItem('reseller_application', newApp, { allowStale: true })

      return {
        success: true,
        application: newApp,
        cloudSaved: Boolean(cloudSaved),
        telegramDelivered: Boolean(tgRes.success),
        telegramVia: tgRes.via || '',
        telegramError: tgRes.error || ''
      }
    },

    ensureResellerFromApplication(app) {
      if (!app) return null
      const resId = app.createdResellerId || `RES-${Date.now().toString().slice(-4)}`
      let existing = this.resellers.find(r => r.id === resId)
      if (existing) return existing

      const cleanName = (app.fullName || 'Revendedor').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      const baseUser = cleanName.replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 15) || `dist_${resId.replace(/\D/g, '')}`
      const username = app.createdReseller?.username || baseUser
      const tempPass = app.createdReseller?.password || generateSecurePassword(14)

      const reconstructed = {
        id: resId,
        name: app.fullName || 'Distribuidor Oficial',
        storeName: app.storeName?.trim() || `${app.fullName} Digital`,
        username: username,
        password: '',
        passwordHash: '',
        isActive: true,
        contactNumber: app.whatsapp || OFFICIAL_PROVIDER_WHATSAPP,
        cbuAlias: `${(app.fullName || 'DIST').split(' ')[0].toUpperCase().replace(/[^A-Z0-9]/g, '')}.PAGOS.MP`,
        bankName: 'Mercado Pago / Banco',
        holderName: app.fullName || 'Distribuidor',
        cuit: '20-00000000-0',
        email: app.email?.trim() || '',
        balance: 0,
        walletHistory: []
      }

      this.resellers.push(reconstructed)
      this.persist(DB_KEYS.RESELLERS)
      hashPasswordPbkdf2(tempPass)
        .then(hash => {
          reconstructed.passwordHash = hash
          this.persist(DB_KEYS.RESELLERS)
          saveResellerToFirebase(reconstructed).catch(() => {})
        })
        .catch(() => {})
      return reconstructed
    },

    async approveResellerApplication(appId, customData = {}) {
      const app = this.resellerApplications.find(a => a.id === appId)
      if (!app) return { error: 'Solicitud no encontrada' }

      // Si ya tiene un revendedor asignado en la aplicación, recuperarlo o actualizarlo
      if (app.createdResellerId) {
        let existing = this.resellers.find(r => r.id === app.createdResellerId)
        if (!existing) {
          existing = this.ensureResellerFromApplication(app)
        }
        if (customData.username) existing.username = customData.username.trim().toLowerCase()
        const needsPasswordSet = Boolean(customData.password?.trim() || !existing.passwordHash)
        const plainPassForMessage = needsPasswordSet
          ? (customData.password?.trim() || generateSecurePassword(14))
          : ''
        if (needsPasswordSet) {
          existing.passwordHash = await hashPasswordPbkdf2(plainPassForMessage)
          existing.password = ''
        }
        existing.isActive = true
        this.persist(DB_KEYS.RESELLERS)
        saveResellerToFirebase(existing).catch(() => {})
        return {
          success: true,
          reseller: {
            ...existing,
            ...(plainPassForMessage ? { temporaryPlainPassword: plainPassForMessage } : {})
          },
          temporaryPlainPassword: plainPassForMessage,
          application: app,
          credentialsMessage: `🎉 ¡Felicitaciones ${existing.name}! Tu solicitud como distribuidor en StreamePro ha sido aprobada.\n\n` +
            `🔐 *Tus datos de acceso al Panel Oficial:*\n` +
            `🌐 *Enlace:* https://streamepro.me/crm\n` +
            `👤 *Usuario:* ${existing.username} (o ${existing.id})\n` +
            `🔑 *Contraseña asignada:* ${plainPassForMessage || '(Ya configurada — solicitar rotación a Administración)'}\n\n` +
            `📦 Ya puedes ingresar, ver los costos mayoristas, usar el Generador de Flyers y comenzar a despachar cuentas y tecnología.`
        }
      }

      // Obtener el próximo ID numérico correlativo (RES-02, RES-03...)
      const existingNums = this.resellers
        .map(r => parseInt(r.id?.replace(/\D/g, '') || '0'))
        .filter(n => !isNaN(n))
      const nextNum = (existingNums.length > 0 ? Math.max(...existingNums) : 0) + 1
      const newResellerId = `RES-${String(nextNum).padStart(2, '0')}`

      // Generar usuario base amigable sin romper acentos
      const cleanName = (app.fullName || 'revendedor').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      const baseUser = cleanName.replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 15) || `dist_${nextNum}`
      const initialPassword = customData.password?.trim() || generateSecurePassword(14)
      const passwordHash = await hashPasswordPbkdf2(initialPassword)
      const username = customData.username?.trim().toLowerCase() || baseUser
      const fallbackAlias = `${(app.fullName || 'DIST').split(' ')[0].toUpperCase().replace(/[^A-Z0-9]/g, '') || 'DIST'}.PAGOS.MP`

      const isStreamingAllyApp = app.programType === 'streaming_ally' || Boolean(customData.allyConfig?.enabled)
      const allyTierKey = String(customData.allyConfig?.tier || app.preferredAllyTier || 'plata').toLowerCase()
      const allyTierDef = ALLY_RESELLER_TIERS[allyTierKey] || ALLY_RESELLER_TIERS.plata

      const newReseller = {
        id: newResellerId,
        name: app.fullName,
        storeName: app.storeName?.trim() || `${app.fullName} Digital`,
        username: username,
        password: '',
        passwordHash,
        isActive: true,
        contactNumber: app.whatsapp,
        cbuAlias: customData.cbuAlias?.trim() || fallbackAlias,
        bankName: customData.bankName?.trim() || 'Mercado Pago / Banco',
        holderName: app.fullName,
        cuit: customData.cuit?.trim() || '20-00000000-0',
        email: app.email?.trim() || '',
        balance: 0,
        walletHistory: [],
        allyConfig: isStreamingAllyApp
          ? {
              enabled: true,
              tier: allyTierDef.key,
              discountPercent: customData.allyConfig?.discountPercent ?? allyTierDef.discountPercent,
              platformOverrides: {},
              notes: 'Alta automática como Aliado Streaming',
              activatedAt: new Date().toISOString()
            }
          : {
              enabled: false,
              tier: 'estandar',
              discountPercent: 0,
              platformOverrides: {},
              notes: '',
              activatedAt: null
            }
      }

      const publicCreatedSummary = {
        id: newResellerId,
        name: newReseller.name,
        storeName: newReseller.storeName,
        username: newReseller.username,
        contactNumber: newReseller.contactNumber,
        isActive: true
      }

      this.resellers.push(newReseller)
      this.persist(DB_KEYS.RESELLERS)

      app.status = 'approved'
      app.createdResellerId = newResellerId
      app.createdReseller = publicCreatedSummary
      app.reviewedAt = new Date().toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      this.persist(DB_KEYS.RESELLER_APPLICATIONS)

      // Sincronizar nuevo revendedor a Firebase Firestore
      saveResellerToFirebase(newReseller).catch(e => console.warn('Fallo sync Firebase nuevo revendedor:', e))

      // Sincronizar actualización de solicitud a Firebase Firestore (sin credenciales)
      updateResellerApplicationInFirebase(app.id, {
        status: 'approved',
        createdResellerId: newResellerId,
        createdReseller: publicCreatedSummary,
        reviewedAt: app.reviewedAt
      }).catch(e => console.warn('Fallo sync Firebase aprobación:', e))

      return { 
        success: true, 
        reseller: { ...newReseller, temporaryPlainPassword: initialPassword }, 
        temporaryPlainPassword: initialPassword,
        application: app,
        credentialsMessage: `🎉 ¡Felicitaciones ${newReseller.name}! Tu solicitud como distribuidor en StreamePro ha sido aprobada.\n\n` +
          `🔐 *Tus datos de acceso al Panel Oficial:*\n` +
          `🌐 *Enlace:* https://streamepro.me/crm\n` +
          `👤 *Usuario:* ${newReseller.username} (o ${newReseller.id})\n` +
          `🔑 *Contraseña:* ${initialPassword}\n\n` +
          `📦 Ya puedes ingresar, ver los costos mayoristas, usar el Generador de Flyers y comenzar a despachar cuentas y tecnología.`
      }
    },

    rejectResellerApplication(appId) {
      const app = this.resellerApplications.find(a => a.id === appId)
      if (app) {
        app.status = 'rejected'
        app.reviewedAt = new Date().toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        this.persist(DB_KEYS.RESELLER_APPLICATIONS)
        updateResellerApplicationInFirebase(app.id, {
          status: 'rejected',
          reviewedAt: app.reviewedAt
        }).catch(e => console.warn('Fallo sync Firebase rechazo:', e))
      }
      return { success: true }
    },

    deleteResellerApplication(appId) {
      this.resellerApplications = this.resellerApplications.filter(a => a.id !== appId)
      this.persist(DB_KEYS.RESELLER_APPLICATIONS)
      updateResellerApplicationInFirebase(appId, {
        status: 'deleted',
        deletedAt: new Date().toISOString()
      }).catch(e => console.warn('Fallo sync Firebase delete:', e))
      return { success: true }
    },

    // Resetear a Base de Datos Limpia de Producción
    resetDatabaseToCleanProduction() {
      clearDbAll()
      this.inventory = []
      this.orders = []
      this.walletTransactions = []
      this.resellerAlerts = []
      this.renewalRequests = []
      this.physicalOrders = []
      this.resellerApplications = []
      this.pricingCatalog = JSON.parse(JSON.stringify(DEFAULT_PLATFORM_PLANS))
      this.resellers = []
      this.adminAuth = {
        username: this.adminAuth?.username || 'admin',
        password: '',
        passwordHash: this.adminAuth?.passwordHash || '',
        requiresInitialSetup: !this.adminAuth?.passwordHash && !this.serverAuthStatus?.serverConfigured,
        name: this.adminAuth?.name || 'Administrador Principal',
        whatsapp: this.adminAuth?.whatsapp || OFFICIAL_PROVIDER_WHATSAPP
      }
      this.providerBankInfo = {
        holderName: 'Cristian Hejt',
        bankName: 'Mercado Pago',
        cuit: '20-00000000-0',
        cbuAlias: 'STREAMEPRO',
        cbuNumber: '0000000000000000000000',
        whatsapp: OFFICIAL_PROVIDER_WHATSAPP,
        email: 'pagos@streampro.com'
      }
      
      const resellerStore = useResellerStore()
      resellerStore.activeResellerId = null
      resellerStore.isAuthenticated = false
      resellerStore.sessionUser = null
      resellerStore.clients = []
      resellerStore.wallet = 0
      resellerStore.persist()

      this.persist()
      return true
    },

    // ==========================================
    // MÉTODOS PARA PROVEEDORES GAMING (Argentina Play & JDA)
    // ==========================================
    updateGamingProductPrice(gameId, providerKey, field, newPrice) {
      const game = this.gamingProducts.find(g => g.id === gameId)
      if (!game || !game.providers?.[providerKey]) return false
      game.providers[providerKey][field] = Number(newPrice) || 0
      this.persist(DB_KEYS.GAMING_PRODUCTS)
      return true
    },
    setGamingOfferConfig(gameId, isOffer, offerPct = 35, customOfferPrice = null, offerBadge = '') {
      const idx = this.gamingProducts.findIndex(g => g.id === gameId)
      if (idx === -1) return false
      const game = { ...this.gamingProducts[idx] }
      const nextActive = Boolean(isOffer)
      game.isBlackFriday = nextActive
      if (nextActive) {
        game.offerPct = Math.min(90, Math.max(5, Number(offerPct || game.offerPct || 35)))
        if (customOfferPrice !== null && customOfferPrice !== undefined && customOfferPrice !== '') {
          const parsedCustom = Math.round(Number(customOfferPrice))
          if (parsedCustom > 0) {
            game.customPrimaryPrice = parsedCustom
          } else {
            delete game.customPrimaryPrice
          }
        }
        const cleanBadge = String(offerBadge || '').trim()
        if (cleanBadge) {
          game.offerBadge = cleanBadge
          game.badge = cleanBadge
        } else if (!game.badge || game.badge === 'DISPONIBLE' || /black\s*friday/i.test(String(game.badge))) {
          game.badge = '🔥 EN OFERTA'
        }
      } else {
        delete game.offerPct
        delete game.offerBadge
        if (customOfferPrice === 0 || customOfferPrice === false) {
          delete game.customPrimaryPrice
        }
        if (/black\s*friday|en\s*oferta|^oferta$/i.test(String(game.badge || ''))) {
          game.badge = 'DISPONIBLE'
        }
      }
      this.gamingProducts = [
        ...this.gamingProducts.slice(0, idx),
        game,
        ...this.gamingProducts.slice(idx + 1)
      ]
      this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
      invalidateGamingCache()
      this.persist(DB_KEYS.GAMING_PRODUCTS)
      this.persistStoreSettings()
      return true
    },

    setGamingBlackFridayConfig(gameId, isBlackFriday, offerPct = 35, customOfferPrice = null, offerBadge = '') {
      return this.setGamingOfferConfig(gameId, isBlackFriday, offerPct, customOfferPrice, offerBadge)
    },
    addGamingProduct(newGame) {
      if (!newGame.id) {
        newGame.id = 'GAME-' + String(Date.now()).slice(-4)
      }
      this.ensureGamingProviderSitesLoaded()
      const sites = this.gamingProviderSites || []
      const processed = processGamingProduct(
        newGame,
        Number(this.gamingStoreMarginPercent ?? 20),
        Number(this.gamingResellerCommissionPercent ?? 10),
        Number(this.gamingMinResellerProfit ?? 1000),
        sites
      )
      Object.assign(newGame, {
        effectivePrimaryPrice: processed.effectivePrimaryPrice,
        effectiveSecondaryPrice: processed.effectiveSecondaryPrice
      })
      this.gamingProducts.unshift(newGame)
      this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
      invalidateGamingCache()
      this.persist(DB_KEYS.GAMING_PRODUCTS)
      return newGame
    },
    deleteGamingProduct(gameId) {
      const idx = this.gamingProducts.findIndex(g => g.id === gameId)
      if (idx !== -1) {
        this.gamingProducts.splice(idx, 1)
        this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
        invalidateGamingCache()
        this.persist(DB_KEYS.GAMING_PRODUCTS)
        return true
      }
      return false
    },

    /**
     * Aplica en lote una lista de ofertas parseadas con sus precios de proveedor convenidos
     */
    applyGamingBatchFromList(analyzedItems, providerInfo) {
      if (!Array.isArray(analyzedItems) || analyzedItems.length === 0) {
        return { error: 'No hay elementos para aplicar.' }
      }
      this.ensureGamingProviderSitesLoaded()

      const rawKeyBase = String(providerInfo?.providerKey || providerInfo?.key || providerInfo?.name || 'mayorista_txt')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || 'mayorista_txt'
      const pKey = rawKeyBase === 'custom_provider' ? 'mayorista_txt' : rawKeyBase
      const cleanUrl = (providerInfo?.url || '').trim()
      const normalizedUrl = cleanUrl ? (/^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`) : ''

      const existingSite = this.gamingProviderSites.find(s => s.key === pKey)
      const nowIso = new Date().toISOString()
      if (!existingSite && providerInfo?.name) {
        this.gamingProviderSites.push({
          key: pKey,
          name: providerInfo.name.trim(),
          shortName: providerInfo.shortName?.trim() || providerInfo.name.trim().slice(0, 12),
          badge: `📋 ${providerInfo.name.trim().slice(0, 14)}`,
          url: normalizedUrl,
          whatsapp: providerInfo.whatsapp || '',
          email: providerInfo.email || '',
          telegram: providerInfo.telegram || '',
          bankAlias: providerInfo.bankAlias || '',
          deliveryEstimate: providerInfo.deliveryEstimate || 'Inmediato',
          discountPercent: Number(providerInfo.discountPercent || 0),
          tagColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
          enabled: true,
          includeInPvp: providerInfo.includeInPvp !== false,
          isDefault: false,
          lastTxtUpdatedAt: nowIso,
          lastTxtCount: analyzedItems.length,
          updatedAt: Date.now(),
          notes: providerInfo.notes || 'Agregado desde carga masiva TXT'
        })
      } else if (existingSite) {
        if (normalizedUrl) existingSite.url = normalizedUrl
        if (providerInfo?.whatsapp) existingSite.whatsapp = providerInfo.whatsapp
        if (providerInfo?.email) existingSite.email = providerInfo.email
        if (providerInfo?.telegram) existingSite.telegram = providerInfo.telegram
        if (providerInfo?.bankAlias) existingSite.bankAlias = providerInfo.bankAlias
        if (providerInfo?.deliveryEstimate) existingSite.deliveryEstimate = providerInfo.deliveryEstimate
        if (providerInfo?.notes) existingSite.notes = providerInfo.notes
        if (providerInfo?.discountPercent !== undefined) existingSite.discountPercent = Number(providerInfo.discountPercent || 0)
        existingSite.lastTxtUpdatedAt = nowIso
        existingSite.lastTxtCount = analyzedItems.length
        existingSite.updatedAt = Date.now()
      }
      this.persist(DB_KEYS.GAMING_PROVIDER_SITES)

      if (providerInfo?.rawText && String(providerInfo.rawText).trim()) {
        this.saveProviderTxtList({
          id: providerInfo.txtListId || '',
          providerKey: pKey,
          providerName: providerInfo.name || existingSite?.name || 'Lista TXT',
          listTitle: providerInfo.listTitle || `Lista ${new Date().toLocaleDateString('es-AR')}`,
          rawText: providerInfo.rawText,
          licenseType: providerInfo.licenseType || 'primary',
          discountPercent: Number(providerInfo.discountPercent || 0),
          itemsDetectedCount: analyzedItems.length,
          notes: providerInfo.notes || ''
        })
      }

      const result = applyGamingBatchUpdate(
        analyzedItems,
        this.gamingProducts,
        { ...providerInfo, providerKey: pKey, url: normalizedUrl },
        {
          storeMarginPercent: this.gamingStoreMarginPercent,
          resellerCommissionPercent: this.gamingResellerCommissionPercent,
          minResellerProfit: this.gamingMinResellerProfit
        }
      )

      this.gamingProducts = result.updatedCatalog
      this.isGamingCatalogLoaded = true
      this.totalCatalogGamingCount = result.updatedCatalog.length
      this.persist(DB_KEYS.GAMING_PRODUCTS)
      return {
        success: true,
        providerKey: pKey,
        updatedMatchesCount: result.updatedMatchesCount,
        createdNewCount: result.createdNewCount,
        totalCatalog: this.gamingProducts.length
      }
    },

    /**
     * Convenir o pactar rápidamente el precio de un juego con un proveedor o precio personalizado
     */
    conveyGamingProductPrice(gameId, { providerKey, agreedCost, targetLicense = 'primary', customPvp = null, resetCustomPvp = false }) {
      const game = this.gamingProducts.find(g => g.id === gameId)
      if (!game) return { error: 'Juego no encontrado' }

      this.ensureGamingProviderSitesLoaded()
      const sites = this.gamingProviderSites || []
      const siteMeta = sites.find(s => s.key === providerKey)

      if (!game.providers) game.providers = {}
      if (providerKey && !game.providers[providerKey]) {
        game.providers[providerKey] = {
          providerName: siteMeta?.name || GAMING_PROVIDERS[providerKey]?.name || 'Proveedor Acordado',
          providerUrl: siteMeta?.url || GAMING_PROVIDERS[providerKey]?.url || '',
          providerWhatsapp: siteMeta?.whatsapp || '',
          available: true
        }
      }

      const pObj = providerKey ? game.providers[providerKey] : null
      const costNum = Math.max(0, Number(agreedCost) || 0)

      if (pObj) {
        pObj.available = true
        if (siteMeta?.name && !pObj.providerName) pObj.providerName = siteMeta.name
        if (siteMeta?.url && !pObj.providerUrl) pObj.providerUrl = siteMeta.url
        if (targetLicense === 'primary') {
          pObj.costPrimary = costNum
          pObj.primaryPrice = costNum
        } else {
          pObj.costSecondary = costNum
          pObj.secondaryPrice = costNum
        }
      }

      if (resetCustomPvp) {
        delete game.customPrimaryPrice
        delete game.customSecondaryPrice
      } else if (customPvp && Number(customPvp) > 0) {
        if (targetLicense === 'primary') {
          game.customPrimaryPrice = Number(customPvp)
        } else {
          game.customSecondaryPrice = Number(customPvp)
        }
      }

      // Recalcular inmediatamente los precios efectivos en la propia instancia del juego
      const processedGame = processGamingProduct(
        game,
        Number(this.gamingStoreMarginPercent ?? 20),
        Number(this.gamingResellerCommissionPercent ?? 10),
        Number(this.gamingMinResellerProfit ?? 1000),
        sites
      )
      Object.assign(game, {
        effectivePrimaryPrice: processedGame.effectivePrimaryPrice,
        effectiveSecondaryPrice: processedGame.effectiveSecondaryPrice,
        baseCostPrimary: processedGame.baseCostPrimary,
        baseCostSecondary: processedGame.baseCostSecondary,
        minCostPrimary: processedGame.minCostPrimary,
        minCostSecondary: processedGame.minCostSecondary,
        diffPrimary: processedGame.diffPrimary,
        diffSecondary: processedGame.diffSecondary,
        bestFulfillmentPrimary: processedGame.bestFulfillmentPrimary,
        bestFulfillmentSecondary: processedGame.bestFulfillmentSecondary,
        highestProviderName: processedGame.highestProviderName,
        bestFulfillmentPrimaryName: processedGame.bestFulfillmentPrimaryName,
        bestFulfillmentSecondaryName: processedGame.bestFulfillmentSecondaryName
      })

      game.lastConveyedDate = new Date().toISOString()
      this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
      invalidateGamingCache()
      this.persist(DB_KEYS.GAMING_PRODUCTS)
      return { success: true, game }
    },
    /**
     * Fija el proveedor preferido para el cumplimiento de un videojuego en 1 clic
     */
    setPreferredGamingProvider(gameId, providerKey) {
      const game = this.gamingProducts.find(g => g.id === gameId)
      if (!game) return { error: 'Juego no encontrado' }
      game.preferredFulfillmentProvider = providerKey
      game.lastConveyedDate = new Date().toISOString()
      this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
      invalidateGamingCache()
      this.persist(DB_KEYS.GAMING_PRODUCTS)
      return { success: true, game }
    },
    /**
     * Actualiza múltiples cotizaciones de sitios/proveedores en un juego, preferencia de compra y override opcional de PVP
     */
    updateGameMultiProviders(gameId, { providersMap = {}, preferredFulfillmentProvider = '', customPrimaryPrice = 0, customSecondaryPrice = 0, resetCustomPvp = false }) {
      const game = this.gamingProducts.find(g => g.id === gameId)
      if (!game) return { error: 'Juego no encontrado' }

      this.ensureGamingProviderSitesLoaded()
      const sites = this.gamingProviderSites || []
      if (!game.providers) game.providers = {}

      for (const [key, quote] of Object.entries(providersMap)) {
        if (!quote) continue
        const siteMeta = sites.find(s => s.key === key)
        const cPri = Math.max(0, Number(quote.costPrimary || quote.primaryPrice || 0))
        const cSec = Math.max(0, Number(quote.costSecondary || quote.secondaryPrice || 0))
        const isAvail = quote.available !== false && (cPri > 0 || cSec > 0)

        if (isAvail) {
          game.providers[key] = {
            ...(game.providers[key] || {}),
            providerName: quote.providerName || siteMeta?.name || GAMING_PROVIDERS[key]?.name || key,
            providerUrl: quote.providerUrl || siteMeta?.url || GAMING_PROVIDERS[key]?.url || '',
            providerWhatsapp: quote.providerWhatsapp || siteMeta?.whatsapp || '',
            available: true,
            costPrimary: cPri,
            primaryPrice: cPri,
            costSecondary: cSec,
            secondaryPrice: cSec,
            stock: quote.stock || 'Inmediato'
          }
        } else if (game.providers[key]) {
          game.providers[key].available = false
          game.providers[key].costPrimary = 0
          game.providers[key].primaryPrice = 0
          game.providers[key].costSecondary = 0
          game.providers[key].secondaryPrice = 0
        }
      }

      if (preferredFulfillmentProvider) {
        game.preferredFulfillmentProvider = preferredFulfillmentProvider
      } else {
        delete game.preferredFulfillmentProvider
      }

      if (resetCustomPvp) {
        delete game.customPrimaryPrice
        delete game.customSecondaryPrice
      } else {
        if (Number(customPrimaryPrice) > 0) game.customPrimaryPrice = Number(customPrimaryPrice)
        else delete game.customPrimaryPrice
        if (Number(customSecondaryPrice) > 0) game.customSecondaryPrice = Number(customSecondaryPrice)
        else delete game.customSecondaryPrice
      }

      // Recalcular inmediatamente los precios efectivos en la propia instancia del juego
      const processedGame = processGamingProduct(
        game,
        Number(this.gamingStoreMarginPercent ?? 20),
        Number(this.gamingResellerCommissionPercent ?? 10),
        Number(this.gamingMinResellerProfit ?? 1000),
        sites
      )
      Object.assign(game, {
        effectivePrimaryPrice: processedGame.effectivePrimaryPrice,
        effectiveSecondaryPrice: processedGame.effectiveSecondaryPrice,
        baseCostPrimary: processedGame.baseCostPrimary,
        baseCostSecondary: processedGame.baseCostSecondary,
        minCostPrimary: processedGame.minCostPrimary,
        minCostSecondary: processedGame.minCostSecondary,
        diffPrimary: processedGame.diffPrimary,
        diffSecondary: processedGame.diffSecondary,
        bestFulfillmentPrimary: processedGame.bestFulfillmentPrimary,
        bestFulfillmentSecondary: processedGame.bestFulfillmentSecondary,
        highestProviderName: processedGame.highestProviderName,
        bestFulfillmentPrimaryName: processedGame.bestFulfillmentPrimaryName,
        bestFulfillmentSecondaryName: processedGame.bestFulfillmentSecondaryName
      })

      game.lastConveyedDate = new Date().toISOString()
      this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
      invalidateGamingCache()
      this.persist(DB_KEYS.GAMING_PRODUCTS)
      return { success: true, game }
    },
    resetGameCustomPrices(gameId) {
      const game = this.gamingProducts.find(g => g.id === gameId)
      if (!game) return { error: 'Juego no encontrado' }
      delete game.customPrimaryPrice
      delete game.customSecondaryPrice

      this.ensureGamingProviderSitesLoaded()
      const sites = this.gamingProviderSites || []
      const processedGame = processGamingProduct(
        game,
        Number(this.gamingStoreMarginPercent ?? 20),
        Number(this.gamingResellerCommissionPercent ?? 10),
        Number(this.gamingMinResellerProfit ?? 1000),
        sites
      )
      Object.assign(game, {
        effectivePrimaryPrice: processedGame.effectivePrimaryPrice,
        effectiveSecondaryPrice: processedGame.effectiveSecondaryPrice,
        baseCostPrimary: processedGame.baseCostPrimary,
        baseCostSecondary: processedGame.baseCostSecondary,
        minCostPrimary: processedGame.minCostPrimary,
        minCostSecondary: processedGame.minCostSecondary,
        diffPrimary: processedGame.diffPrimary,
        diffSecondary: processedGame.diffSecondary,
        bestFulfillmentPrimary: processedGame.bestFulfillmentPrimary,
        bestFulfillmentSecondary: processedGame.bestFulfillmentSecondary,
        highestProviderName: processedGame.highestProviderName,
        bestFulfillmentPrimaryName: processedGame.bestFulfillmentPrimaryName,
        bestFulfillmentSecondaryName: processedGame.bestFulfillmentSecondaryName
      })

      this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
      invalidateGamingCache()
      this.persist(DB_KEYS.GAMING_PRODUCTS)
      return { success: true, game }
    },
    ensureGamingProviderSitesLoaded() {
      const defaults = (DEFAULT_GAMING_PROVIDER_SITES || []).map(s => ({ ...s }))
      if (!Array.isArray(this.gamingProviderSites) || this.gamingProviderSites.length === 0) {
        const stored = loadDb(DB_KEYS.GAMING_PROVIDER_SITES, null)
        if (Array.isArray(stored) && stored.length > 0) {
          this.gamingProviderSites = stored
        } else {
          this.gamingProviderSites = defaults
        }
      }
      const map = new Map(this.gamingProviderSites.filter(Boolean).map(s => [s.key, s]))
      let changed = false
      defaults.forEach(def => {
        if (!map.has(def.key)) {
          this.gamingProviderSites.push(def)
          changed = true
        }
      })
      if (changed || !loadDb(DB_KEYS.GAMING_PROVIDER_SITES, null)) {
        this.persist(DB_KEYS.GAMING_PROVIDER_SITES)
      }
      return this.gamingProviderSites
    },
    setGamingProductVisibility(gameId, hidden) {
      const idx = this.gamingProducts.findIndex(g => g.id === gameId)
      if (idx === -1) return false
      this.gamingProducts[idx] = {
        ...this.gamingProducts[idx],
        hidden: Boolean(hidden)
      }
      this.persist(DB_KEYS.GAMING_PRODUCTS)
      return true
    },

    addGamingProviderSite({
      name,
      shortName = '',
      url = '',
      whatsapp = '',
      email = '',
      telegram = '',
      bankAlias = '',
      discountPercent = 0,
      deliveryEstimate = 'Inmediato',
      badge = '',
      includeInPvp = true,
      enabled = true,
      notes = '',
      txtListText = ''
    }) {
      if (!name || !String(name).trim()) {
        return { error: 'Ingresa el nombre del sitio o proveedor.' }
      }
      this.ensureGamingProviderSitesLoaded()
      const cleanName = String(name).trim()
      const baseSlug = cleanName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'sitio_custom'
      let key = baseSlug
      let suffix = 2
      while (this.gamingProviderSites.some(s => s.key === key)) {
        key = `${baseSlug}_${suffix++}`
      }
      const rawUrl = String(url || '').trim()
      const normalizedUrl = rawUrl ? (/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl.replace(/^\/+/, '')}`) : ''

      const newSite = {
        key,
        name: cleanName,
        shortName: (shortName && String(shortName).trim()) || cleanName.slice(0, 14),
        badge: (badge && String(badge).trim()) || `🌐 ${cleanName.slice(0, 16)}`,
        url: normalizedUrl,
        whatsapp: String(whatsapp || '').trim(),
        email: String(email || '').trim(),
        telegram: String(telegram || '').trim(),
        bankAlias: String(bankAlias || '').trim(),
        discountPercent: Number(discountPercent || 0),
        deliveryEstimate: String(deliveryEstimate || 'Inmediato').trim(),
        tagColor: 'bg-teal-500/20 text-teal-300 border-teal-500/30',
        enabled: enabled !== false,
        includeInPvp: includeInPvp !== false,
        isDefault: false,
        updatedAt: Date.now(),
        lastScrapedAt: '',
        lastScrapedCount: 0,
        notes: String(notes || 'Sitio proveedor agregado por administrador').trim()
      }
      this.gamingProviderSites.push(newSite)
      this.persist(DB_KEYS.GAMING_PROVIDER_SITES)

      if (txtListText && String(txtListText).trim()) {
        this.saveProviderTxtList({
          providerKey: key,
          providerName: cleanName,
          listTitle: `Lista Principal ${cleanName}`,
          rawText: String(txtListText).trim()
        })
      }
      return { success: true, site: newSite }
    },
    updateGamingProviderSite(key, updates = {}) {
      this.ensureGamingProviderSitesLoaded()
      const idx = this.gamingProviderSites.findIndex(s => s.key === key)
      if (idx === -1) return { error: 'Sitio proveedor no encontrado' }
      const next = { ...updates }
      if (next.url !== undefined) {
        const rawUrl = String(next.url || '').trim()
        next.url = rawUrl ? (/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl.replace(/^\/+/, '')}`) : ''
      }
      this.gamingProviderSites[idx] = {
        ...this.gamingProviderSites[idx],
        ...next,
        key,
        updatedAt: Date.now()
      }
      this.persist(DB_KEYS.GAMING_PROVIDER_SITES)
      return { success: true, site: this.gamingProviderSites[idx] }
    },
    deleteGamingProviderSite(key) {
      this.ensureGamingProviderSitesLoaded()
      const target = this.gamingProviderSites.find(s => s.key === key)
      if (!target) return { error: 'Sitio proveedor no encontrado' }
      if (target.isDefault) return { error: 'Los sitios base no pueden eliminarse; puedes desactivarlos.' }
      this.gamingProviderSites = this.gamingProviderSites.filter(s => s.key !== key)
      this.gamingProviderTxtLists = (this.gamingProviderTxtLists || []).filter(t => t.providerKey !== key)
      this.persist(DB_KEYS.GAMING_PROVIDER_TXT_LISTS)
      this.persist(DB_KEYS.GAMING_PROVIDER_SITES)
      return { success: true }
    },

    getProviderTxtLists(providerKey = '') {
      const lists = Array.isArray(this.gamingProviderTxtLists) ? this.gamingProviderTxtLists : []
      if (!providerKey) return lists
      return lists.filter(t => t.providerKey === providerKey)
    },

    saveProviderTxtList({
      id = '',
      providerKey = '',
      providerName = '',
      listTitle = '',
      rawText = '',
      licenseType = 'primary',
      discountPercent = 0,
      itemsDetectedCount = 0,
      notes = ''
    }) {
      const text = String(rawText || '').trim()
      if (!text) return { error: 'La lista TXT está vacía.' }
      this.ensureGamingProviderSitesLoaded()

      const cleanKey = String(providerKey || providerName || 'mayorista_txt')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || 'mayorista_txt'

      const site = this.gamingProviderSites.find(s => s.key === cleanKey)
      const resolvedName = String(providerName || site?.name || cleanKey).trim()
      const lineCount = text.split(/\r?\n/).filter(l => l.trim()).length
      const nowIso = new Date().toISOString()

      if (!Array.isArray(this.gamingProviderTxtLists)) this.gamingProviderTxtLists = []

      let savedEntry = null
      const targetId = id || `TXT-${cleanKey}`
      const existingIdx = this.gamingProviderTxtLists.findIndex(t => t.id === targetId)

      if (existingIdx !== -1) {
        this.gamingProviderTxtLists[existingIdx] = {
          ...this.gamingProviderTxtLists[existingIdx],
          providerKey: cleanKey,
          providerName: resolvedName,
          listTitle: listTitle?.trim() || this.gamingProviderTxtLists[existingIdx].listTitle || `Lista ${resolvedName}`,
          rawText: text,
          licenseType: licenseType || 'primary',
          discountPercent: Number(discountPercent || 0),
          itemsDetectedCount: Number(itemsDetectedCount || lineCount),
          lineCount,
          notes: notes !== undefined ? String(notes).trim() : (this.gamingProviderTxtLists[existingIdx].notes || ''),
          updatedAt: nowIso
        }
        savedEntry = this.gamingProviderTxtLists[existingIdx]
      } else {
        savedEntry = {
          id: targetId,
          providerKey: cleanKey,
          providerName: resolvedName,
          listTitle: listTitle?.trim() || `Lista ${resolvedName}`,
          rawText: text,
          licenseType: licenseType || 'primary',
          discountPercent: Number(discountPercent || 0),
          itemsDetectedCount: Number(itemsDetectedCount || lineCount),
          lineCount,
          notes: String(notes || '').trim(),
          updatedAt: nowIso
        }
        this.gamingProviderTxtLists.unshift(savedEntry)
      }

      if (site) {
        site.lastTxtUpdatedAt = nowIso
        site.lastTxtCount = lineCount
        site.updatedAt = Date.now()
        this.persist(DB_KEYS.GAMING_PROVIDER_SITES)
      }

      this.persist(DB_KEYS.GAMING_PROVIDER_TXT_LISTS)
      return { success: true, entry: savedEntry }
    },

    deleteProviderTxtList(listId) {
      if (!Array.isArray(this.gamingProviderTxtLists)) return false
      this.gamingProviderTxtLists = this.gamingProviderTxtLists.filter(t => t.id !== listId)
      this.persist(DB_KEYS.GAMING_PROVIDER_TXT_LISTS)
      return true
    },
    setGamingFulfillmentProvider(orderId, providerKey, customCost = null) {
      const order = (this.orders || []).find(o => o.id === orderId)
      if (!order) return false
      this.ensureGamingProviderSitesLoaded()
      const site = (this.gamingProviderSites || []).find(s => s.key === providerKey)
      order.fulfillmentProvider = providerKey
      order.fulfillmentProviderName = site?.name || GAMING_PROVIDERS[providerKey]?.name || providerKey
      if (site?.url) order.providerUrl = site.url

      if (customCost !== null && customCost !== undefined && Number(customCost) >= 0) {
        order.providerCost = Number(customCost)
      } else {
        const matchedGame = (this.processedGamingProducts || []).find(
          g => (order.gameId && g.id === order.gameId) || (order.gameTitle && g.title?.toLowerCase() === order.gameTitle.toLowerCase())
        )
        const provQuote = matchedGame?.activeProvidersList?.find(p => p.key === providerKey)
        if (provQuote) {
          const isSec = order.licenseType === 'secondary' || (order.planLabel && order.planLabel.toLowerCase().includes('secundaria'))
          const resolvedCost = isSec ? (provQuote.costSecondary || provQuote.costPrimary) : provQuote.costPrimary
          if (resolvedCost > 0) order.providerCost = resolvedCost
        }
      }

      this.persist(DB_KEYS.ORDERS)
      saveStreamingOrderToFirebase(order).catch(() => {})
      return true
    },

    dispatchGamingOrder(orderId, { email = '', pass = '', pin = '', notes = '', providerKey = '', providerCost = null } = {}) {
      const order = (this.orders || []).find(o => o.id === orderId)
      if (!order) return { error: 'Orden no encontrada' }

      if (providerKey) {
        this.setGamingFulfillmentProvider(orderId, providerKey, providerCost)
      } else if (providerCost !== null && providerCost !== undefined && Number(providerCost) >= 0) {
        order.providerCost = Number(providerCost)
      }

      order.accountDetails = {
        email: String(email || '').trim(),
        pass: String(pass || '').trim(),
        pin: String(pin || '').trim(),
        notes: String(notes || '').trim(),
        licenseType: order.licenseType || 'primary',
        gameTitle: order.gameTitle || order.platform,
        dispatchedAt: new Date().toISOString()
      }
      order.status = 'Dispatched'
      order.dispatchedAt = new Date().toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

      if (order.hasReceipt || order.receiptStatus === 'pending_verification') {
        order.receiptStatus = 'verified'
        deleteReceipt(order.id).catch(() => {})
      }

      this.settleOrderPromoReward(order.id, 'credited', false)

      this.persist(DB_KEYS.ORDERS)
      saveStreamingOrderToFirebase(order).catch(() => {})
      return { success: true, order }
    },

    async createAdminManualGamingSale({
      customerName,
      customerPhone,
      pin = '1234',
      game,
      licenseType = 'primary',
      quantity = 1,
      providerKey = '',
      customClientPrice = null,
      discountAmount = 0,
      resellerId = 'DIRECT',
      paymentMethod = 'Efectivo / Transferencia (POS Admin)',
      markDispatched = false,
      accountEmail = '',
      accountPass = '',
      accountPin = '',
      deliveryNotes = ''
    }) {
      if (!game) return { error: 'Selecciona un videojuego del catálogo.' }
      const qty = Math.max(1, Number(quantity) || 1)
      const isPrim = licenseType === 'primary'
      const unitPvp = Number(customClientPrice) > 0
        ? Number(customClientPrice)
        : (isPrim ? Number(game.effectivePrimaryPrice || 25000) : Number(game.effectiveSecondaryPrice || 12000))
      const grossTotal = Math.max(0, (unitPvp * qty) - Math.max(0, Number(discountAmount) || 0))

      const chosenKey = providerKey || (isPrim ? game.bestFulfillmentPrimary : game.bestFulfillmentSecondary) || 'argentinaplay'
      this.ensureGamingProviderSitesLoaded()
      const site = (this.gamingProviderSites || []).find(s => s.key === chosenKey)
      const provQuote = (game.activeProvidersList || []).find(p => p.key === chosenKey)
      const unitCost = provQuote
        ? (isPrim ? (provQuote.costPrimary || 0) : (provQuote.costSecondary || provQuote.costPrimary || 0))
        : (isPrim ? Number(game.actualPurchaseCostPrimary || game.baseCostPrimary || 0) : Number(game.actualPurchaseCostSecondary || game.baseCostSecondary || 0))

      const resellerCommissionPct = Number(this.gamingResellerCommissionPercent ?? 10) / 100
      const minResProfit = Number(this.gamingMinResellerProfit ?? 1000)
      const singleResProfit = isPrim
        ? Math.max(minResProfit, Math.round(unitPvp * resellerCommissionPct))
        : Math.max(Math.round(minResProfit * 0.75), Math.round(unitPvp * resellerCommissionPct))

      const uniqueId = `POS-${Date.now().toString().slice(-5)}${Math.floor(Math.random() * 90 + 10)}`
      const createRes = await this.createStreamingOrder({
        id: uniqueId,
        customerName: (customerName || 'Cliente Directo').trim(),
        customerPhone: (customerPhone || '').trim(),
        pin: String(pin || '1234').slice(0, 4),
        platform: `${game.title} (${game.platform || 'PS4 / PS5'})`,
        devices: qty,
        quantity: qty,
        planKey: `gaming_${licenseType}`,
        planLabel: isPrim ? '⭐️ Cuenta Primaria' : '⚡️ Cuenta Secundaria',
        providerCost: unitCost * qty,
        resellerProfit: resellerId && resellerId !== 'DIRECT' ? singleResProfit * qty : 0,
        clientPrice: grossTotal,
        resellerId: resellerId || 'DIRECT',
        voucher: `Venta Manual Admin (${paymentMethod})`,
        paymentMethod,
        orderType: 'gaming',
        gameId: game.id,
        gameTitle: game.title,
        gamePlatform: game.platform || 'PS4 / PS5',
        licenseType,
        licenseLabel: isPrim ? 'Cuenta Primaria' : 'Cuenta Secundaria',
        fulfillmentProvider: chosenKey,
        fulfillmentProviderName: site?.name || provQuote?.name || chosenKey,
        providerUrl: site?.url || provQuote?.url || ''
      })

      if (createRes?.success && createRes.order && markDispatched) {
        this.dispatchGamingOrder(createRes.order.id, {
          email: accountEmail,
          pass: accountPass,
          pin: accountPin,
          notes: deliveryNotes,
          providerKey: chosenKey,
          providerCost: unitCost * qty
        })
      }
      return createRes
    },

    autoFixMissingSecondaryPrices(ratio = 0.55) {
      let updatedCount = 0
      const pct = Math.min(0.95, Math.max(0.15, Number(ratio) || 0.55))
      ;(this.gamingProducts || []).forEach(g => {
        const plat = String(g.platform || '').toLowerCase()
        if (plat.includes('pc') || plat.includes('steam') || plat.includes('ps3')) return
        if (!g.providers || typeof g.providers !== 'object') return

        let touchedGame = false
        Object.values(g.providers).forEach(p => {
          if (!p || p.available === false) return
          const cPri = Number(p.costPrimary || p.primaryPrice || 0)
          const cSec = Number(p.costSecondary || p.secondaryPrice || 0)
          if (cPri > 0 && cSec <= 0) {
            const calcSec = Math.round((cPri * pct) / 100) * 100
            p.costSecondary = calcSec
            p.secondaryPrice = calcSec
            touchedGame = true
          }
        })
        if (touchedGame) updatedCount++
      })
      if (updatedCount > 0) this.persist(DB_KEYS.GAMING_PRODUCTS)
      return { success: true, updatedCount }
    },

    resetAllCustomGamingPrices() {
      let resetCount = 0
      ;(this.gamingProducts || []).forEach(g => {
        if (g.customPrimaryPrice || g.customSecondaryPrice) {
          delete g.customPrimaryPrice
          delete g.customSecondaryPrice
          resetCount++
        }
      })
      this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
      invalidateGamingCache()
      if (resetCount > 0) this.persist(DB_KEYS.GAMING_PRODUCTS)
      return { success: true, resetCount }
    },

    updateGameCoverImage(gameId, imageUrl) {
      const game = (this.gamingProducts || []).find(g => g.id === gameId)
      if (!game) return { error: 'Juego no encontrado' }
      const clean = String(imageUrl || '').trim()
      if (!clean.startsWith('http')) return { error: 'Ingresa una URL válida http(s)' }
      game.image = clean
      this.persist(DB_KEYS.GAMING_PRODUCTS)
      return { success: true, game }
    },

    // ==========================================
    // MARKETING, USUARIOS DESCUENTO & SORTEOS OFICIALES
    // ==========================================
    findActivePromoByCode(rawCode) {
      const clean = normalizePromoCode(rawCode)
      if (!clean) return null
      const dUser = (this.discountUsers || []).find(u => normalizePromoCode(u.code) === clean)
      if (dUser) {
        return {
          isDiscountUserCode: true,
          discountUserId: dUser.id,
          code: dUser.code,
          ownerName: dUser.name,
          ownerPhone: dUser.phone,
          tierLabel: dUser.tierLabel || 'Embajador',
          type: 'percent',
          value: Number(dUser.discountByCategory?.all ?? 8),
          discountByCategory: { ...(dUser.discountByCategory || {}) },
          rewardMode: dUser.rewardMode || 'credit',
          rewardByCategory: { ...(dUser.rewardByCategory || {}) },
          scope: 'all',
          minAmount: Number(dUser.minOrderAmount || 0),
          minOrderAmount: Number(dUser.minOrderAmount || 0),
          maxDiscountAmount: Number(dUser.maxDiscountAmount || 0),
          maxUses: Number(dUser.maxTotalUses || 0),
          maxUsesPerClient: Number(dUser.maxUsesPerClient || 0),
          uses: Number(dUser.usesCount || 0),
          allowSelfUse: Boolean(dUser.allowSelfUse),
          expiresAt: dUser.expiresAt || '',
          active: dUser.status === 'active',
          status: dUser.status || 'active',
          maxCombinedDiscountPct: Number(this.marketingCampaign?.maxCombinedDiscountPct ?? 35),
          description: `Descuentos ajustados de ${dUser.name} (${dUser.tierLabel || 'Embajador'})`
        }
      }
      const coupon = (this.promoCodes || []).find(c => normalizePromoCode(c.code) === clean)
      if (!coupon) return null
      return {
        ...coupon,
        maxCombinedDiscountPct: Number(this.marketingCampaign?.maxCombinedDiscountPct ?? 35)
      }
    },

    validatePromoCode(rawCode, cartItems = [], context = {}) {
      const clean = normalizePromoCode(rawCode)
      if (!clean) return { error: 'Ingresa un código de descuento.' }

      const coupon = this.findActivePromoByCode(clean)
      if (!coupon) return { error: 'El cupón o código ingresado no existe.' }
      if (coupon.active === false || coupon.status === 'paused' || coupon.status === 'revoked') {
        return { error: 'Este código está pausado o inactivo.' }
      }
      if (coupon.expiresAt) {
        const expTime = new Date(`${coupon.expiresAt}T23:59:59`).getTime()
        if (!Number.isNaN(expTime) && Date.now() > expTime) {
          return { error: `El código ${clean} expiró el ${coupon.expiresAt}.` }
        }
      }
      const maxUses = Number(coupon.maxUses || 0)
      if (maxUses > 0 && Number(coupon.uses || 0) >= maxUses) {
        return { error: 'Este código alcanzó el límite máximo de usos.' }
      }

      // Formalidades anti-abuso para Usuarios Descuento
      const buyerDigits = normalizePhoneDigits(context.customerPhone)
      if (coupon.isDiscountUserCode && buyerDigits.length >= 6) {
        const ownerDigits = normalizePhoneDigits(coupon.ownerPhone)
        if (!coupon.allowSelfUse && ownerDigits && (ownerDigits === buyerDigits || ownerDigits.endsWith(buyerDigits) || buyerDigits.endsWith(ownerDigits))) {
          return { error: 'Por reglamento oficial, no podés usar tu propio código de Usuario Descuento en tus compras personales.' }
        }
        const maxPerClient = Number(coupon.maxUsesPerClient || 0)
        if (maxPerClient > 0) {
          const pastUses = [...(this.orders || []), ...(this.physicalOrders || [])].filter(o => {
            if (o.status === 'Cancelado') return false
            if (normalizePromoCode(o.promoCode) !== clean) return false
            const oDigits = normalizePhoneDigits(o.customerPhone)
            return oDigits && (oDigits === buyerDigits || oDigits.endsWith(buyerDigits) || buyerDigits.endsWith(oDigits))
          }).length
          if (pastUses >= maxPerClient) {
            return { error: `Alcanzaste el límite de ${maxPerClient} uso(s) por cliente para el código ${clean}.` }
          }
        }
      }

      const breakdown = computePromoDiscountBreakdown(coupon, cartItems, {
        volumeDiscount: Number(context.volumeDiscount || 0),
        maxCombinedPct: Number(this.marketingCampaign?.maxCombinedDiscountPct ?? 35)
      })

      if (breakdown.eligibleSubtotal <= 0) {
        const scope = coupon.scope || 'all'
        const scopeLabel = scope === 'gaming' ? 'Videojuegos Digitales' : scope === 'streaming' ? 'Streaming' : scope === 'packages' ? 'Combos' : 'Tienda Física'
        return { error: `Este código aplica únicamente a ${scopeLabel}.` }
      }
      const minRequired = Number(coupon.minOrderAmount || coupon.minAmount || 0)
      if (minRequired > 0 && breakdown.eligibleSubtotal < minRequired) {
        return { error: `Compra mínima requerida para ${clean}: $${minRequired.toLocaleString()} ARS.` }
      }
      if (breakdown.totalDiscount <= 0) {
        return { error: `El código ${clean} no otorga descuento para los productos actuales del carrito.` }
      }

      return { success: true, coupon, breakdown }
    },

    addPromoCode({ code, type = 'percent', value = 10, scope = 'all', minAmount = 0, maxUses = 100, maxDiscountAmount = 0, expiresAt = '', description = '' }) {
      const clean = normalizePromoCode(code)
      if (!clean) return { error: 'Ingresa un código alfanumérico válido (Ej: GAMER10).' }
      if (!Array.isArray(this.promoCodes)) this.promoCodes = []
      if (this.promoCodes.some(c => normalizePromoCode(c.code) === clean) || (this.discountUsers || []).some(u => normalizePromoCode(u.code) === clean)) {
        return { error: 'Ya existe un cupón o Usuario Descuento con ese código.' }
      }
      const entry = {
        code: clean,
        type: type === 'fixed' ? 'fixed' : 'percent',
        value: Math.max(1, Number(value) || 10),
        scope: scope || 'all',
        minAmount: Math.max(0, Number(minAmount) || 0),
        maxUses: Math.max(1, Number(maxUses) || 100),
        maxDiscountAmount: Math.max(0, Number(maxDiscountAmount) || 0),
        expiresAt: String(expiresAt || '').trim(),
        uses: 0,
        active: true,
        description: String(description || '').trim() || (type === 'fixed' ? `$${Number(value).toLocaleString()} ARS OFF` : `${value}% OFF`),
        createdAt: new Date().toISOString()
      }
      this.promoCodes.unshift(entry)
      this.persist(DB_KEYS.PROMO_CODES)
      this.persistStoreSettings()
      return { success: true, coupon: entry }
    },

    togglePromoCode(code) {
      const target = (this.promoCodes || []).find(c => c.code === code)
      if (!target) return false
      target.active = target.active === false
      this.persist(DB_KEYS.PROMO_CODES)
      this.persistStoreSettings()
      return true
    },

    deletePromoCode(code) {
      this.promoCodes = (this.promoCodes || []).filter(c => c.code !== code)
      this.persist(DB_KEYS.PROMO_CODES)
      this.persistStoreSettings()
      return true
    },

    resetPromoCodes() {
      const defaults = [
        { code: 'BIENVENIDO', type: 'percent', value: 10, scope: 'all', minAmount: 0, maxUses: 500, uses: 0, active: true, description: '10% OFF bienvenida (ACTIVO PARA NUEVOS USUARIOS)' },
        { code: 'BIENVENIDO10', type: 'percent', value: 10, scope: 'all', minAmount: 0, maxUses: 500, uses: 0, active: true, description: '10% OFF bienvenida (ACTIVO PARA NUEVOS USUARIOS)' },
        { code: 'GAMER5', type: 'percent', value: 5, scope: 'gaming', minAmount: 10000, maxUses: 300, uses: 0, active: true, description: '5% OFF extra en Videojuegos PS5/PS4/PS3' }
      ]
      this.promoCodes = defaults
      this.persist(DB_KEYS.PROMO_CODES)
      this.persistStoreSettings()
      return { success: true, promoCodes: defaults }
    },

    resetDiscountUsersAndCredits() {
      this.discountCreditsLog = []
      this.persist(DB_KEYS.DISCOUNT_CREDITS_LOG)

      const discountUsersById = {}
      if (Array.isArray(this.discountUsers)) {
        this.discountUsers.forEach(u => {
          u.creditBalance = 0
          u.pendingCredit = 0
          u.usesCount = 0
          u.totalSalesGenerated = 0
          u.totalDiscountGiven = 0
          u.totalRewardEarned = 0
          u.totalRewardRedeemed = 0
          u.updatedAt = new Date().toISOString()
          if (u.id) discountUsersById[u.id] = u
        })
        this.persist(DB_KEYS.DISCOUNT_USERS)
      }
      saveMarketingHubPatchToFirebase({
        discountUsersById,
        creditsLogById: {}
      }).catch(() => {})
      return { success: true }
    },

    incrementPromoUse(code) {
      const clean = normalizePromoCode(code)
      const target = (this.promoCodes || []).find(c => normalizePromoCode(c.code) === clean)
      if (target) {
        target.uses = Number(target.uses || 0) + 1
        this.persist(DB_KEYS.PROMO_CODES)
        this.persistStoreSettings()
      }
    },

    saveMarketingCampaign(updates = {}) {
      this.marketingCampaign = {
        ...DEFAULT_MARKETING_CAMPAIGN,
        ...(this.marketingCampaign || {}),
        ...updates,
        postBfMigratedV1: true,
        maxCombinedDiscountPct: Math.min(70, Math.max(5, Number(updates.maxCombinedDiscountPct ?? this.marketingCampaign?.maxCombinedDiscountPct ?? 35))),
        updatedAt: new Date().toISOString()
      }
      this.persist(DB_KEYS.MARKETING_CAMPAIGN)
      saveMarketingHubPatchToFirebase({ campaign: this.marketingCampaign }).catch(() => {})
      return { success: true, campaign: this.marketingCampaign }
    },

    upsertDiscountUser(payload = {}) {
      const cleanCode = normalizePromoCode(payload.code)
      if (!cleanCode || cleanCode.length < 3) {
        return { error: 'El código debe tener al menos 3 caracteres alfanuméricos.' }
      }
      if (!String(payload.name || '').trim() || normalizePhoneDigits(payload.phone).length < 6) {
        return { error: 'Completa Nombre completo y WhatsApp válido (mínimo 6 dígitos).' }
      }
      const existingId = payload.id || null
      const codeCollisionPromo = (this.promoCodes || []).some(c => normalizePromoCode(c.code) === cleanCode)
      const codeCollisionUser = (this.discountUsers || []).some(u => u.id !== existingId && normalizePromoCode(u.code) === cleanCode)
      if (codeCollisionPromo || codeCollisionUser) {
        return { error: `El código ${cleanCode} ya está asignado a otro cupón o usuario.` }
      }

      const clampPct = (v, max = 50) => Math.min(max, Math.max(0, Number(v || 0)))
      const dCat = payload.discountByCategory || {}
      const rCat = payload.rewardByCategory || {}

      const entry = {
        id: existingId || `DSC-${Date.now().toString().slice(-5)}`,
        code: cleanCode,
        name: String(payload.name || '').trim(),
        phone: String(payload.phone || '').trim(),
        email: String(payload.email || '').trim(),
        pin: String(payload.pin || '').trim() || String(Math.floor(1000 + Math.random() * 9000)),
        tierLabel: String(payload.tierLabel || 'Embajador Oficial').trim(),
        status: payload.status || 'active',
        discountByCategory: {
          all: clampPct(dCat.all ?? 8, 50),
          streaming: clampPct(dCat.streaming ?? dCat.all ?? 10, 50),
          gaming: clampPct(dCat.gaming ?? dCat.all ?? 5, 35),
          packages: clampPct(dCat.packages ?? dCat.all ?? 8, 50),
          physical: clampPct(dCat.physical ?? dCat.all ?? 8, 50)
        },
        rewardMode: payload.rewardMode || 'credit',
        rewardByCategory: {
          all: clampPct(rCat.all ?? 5, 30),
          streaming: clampPct(rCat.streaming ?? rCat.all ?? 6, 30),
          gaming: clampPct(rCat.gaming ?? rCat.all ?? 3, 20),
          packages: clampPct(rCat.packages ?? rCat.all ?? 5, 30),
          physical: clampPct(rCat.physical ?? rCat.all ?? 4, 25)
        },
        minOrderAmount: Math.max(0, Number(payload.minOrderAmount || 0)),
        maxDiscountAmount: Math.max(0, Number(payload.maxDiscountAmount || 0)),
        maxTotalUses: Math.max(0, Number(payload.maxTotalUses || 0)),
        maxUsesPerClient: Math.max(0, Number(payload.maxUsesPerClient ?? 3)),
        allowSelfUse: Boolean(payload.allowSelfUse),
        expiresAt: String(payload.expiresAt || '').trim(),
        formalTermsAccepted: payload.formalTermsAccepted !== false,
        notes: String(payload.notes || '').trim(),
        usesCount: Number(payload.usesCount || 0),
        totalSalesGenerated: Number(payload.totalSalesGenerated || 0),
        totalDiscountGiven: Number(payload.totalDiscountGiven || 0),
        creditBalance: Number(payload.creditBalance || 0),
        pendingCredit: Number(payload.pendingCredit || 0),
        totalRewardEarned: Number(payload.totalRewardEarned || 0),
        totalRewardRedeemed: Number(payload.totalRewardRedeemed || 0),
        createdAt: payload.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }

      if (!Array.isArray(this.discountUsers)) this.discountUsers = []
      const idx = this.discountUsers.findIndex(u => u.id === entry.id)
      if (idx >= 0) {
        const prev = this.discountUsers[idx]
        entry.usesCount = Number(prev.usesCount || 0)
        entry.totalSalesGenerated = Number(prev.totalSalesGenerated || 0)
        entry.totalDiscountGiven = Number(prev.totalDiscountGiven || 0)
        entry.creditBalance = Number(prev.creditBalance || 0)
        entry.pendingCredit = Number(prev.pendingCredit || 0)
        entry.totalRewardEarned = Number(prev.totalRewardEarned || 0)
        entry.totalRewardRedeemed = Number(prev.totalRewardRedeemed || 0)
        this.discountUsers[idx] = entry
      } else {
        this.discountUsers.unshift(entry)
      }

      this.persist(DB_KEYS.DISCOUNT_USERS)
      saveMarketingHubPatchToFirebase({ discountUsersById: { [entry.id]: entry } }).catch(() => {})
      return { success: true, discountUser: entry }
    },

    toggleDiscountUserStatus(userId, forceStatus = null) {
      const target = (this.discountUsers || []).find(u => u.id === userId)
      if (!target) return false
      target.status = forceStatus || (target.status === 'active' ? 'paused' : 'active')
      target.updatedAt = new Date().toISOString()
      this.persist(DB_KEYS.DISCOUNT_USERS)
      saveMarketingHubPatchToFirebase({ discountUsersById: { [target.id]: target } }).catch(() => {})
      return true
    },

    deleteDiscountUser(userId) {
      this.discountUsers = (this.discountUsers || []).filter(u => u.id !== userId)
      this.persist(DB_KEYS.DISCOUNT_USERS)
      deleteMarketingHubMapKeyInFirebase('discountUsersById', userId).catch(() => {})
      return true
    },

    redeemDiscountUserCredit(userId, amount, mode = 'voucher', note = '') {
      const target = (this.discountUsers || []).find(u => u.id === userId)
      if (!target) return { error: 'Usuario Descuento no encontrado' }
      const redeemAmt = Math.round(Number(amount || 0))
      if (redeemAmt <= 0) return { error: 'Ingresa un monto válido mayor a $0.' }
      if (redeemAmt > Number(target.creditBalance || 0)) {
        return { error: `El monto supera el crédito disponible ($${Number(target.creditBalance || 0).toLocaleString()}).` }
      }

      let generatedVoucherCode = null
      if (mode === 'voucher') {
        const suffix = `${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(10 + Math.random() * 89)}`
        generatedVoucherCode = normalizePromoCode(`CANJE-${target.code}-${suffix}`)
        const voucherRes = this.addPromoCode({
          code: generatedVoucherCode,
          type: 'fixed',
          value: redeemAmt,
          scope: 'all',
          minAmount: 0,
          maxUses: 1,
          description: `Vale de crédito canjeado por ${target.name} ($${redeemAmt.toLocaleString()} ARS)`
        })
        if (voucherRes?.error) {
          return { error: voucherRes.error }
        }
      }

      target.creditBalance = Math.max(0, Number(target.creditBalance || 0) - redeemAmt)
      target.totalRewardRedeemed = Number(target.totalRewardRedeemed || 0) + redeemAmt
      target.updatedAt = new Date().toISOString()

      const logEntry = {
        id: `CLG-${Date.now().toString().slice(-6)}`,
        discountUserId: target.id,
        code: target.code,
        userName: target.name,
        type: 'redeem',
        amount: -redeemAmt,
        status: 'Liquidado',
        mode,
        voucherCode: generatedVoucherCode,
        note: String(note || '').trim() || (generatedVoucherCode ? `Canje en Vale ${generatedVoucherCode}` : 'Liquidación / Transferencia directa'),
        createdAt: new Date().toISOString()
      }
      if (!Array.isArray(this.discountCreditsLog)) this.discountCreditsLog = []
      this.discountCreditsLog.unshift(logEntry)

      this.persist(DB_KEYS.DISCOUNT_USERS)
      this.persist(DB_KEYS.DISCOUNT_CREDITS_LOG)
      saveMarketingHubPatchToFirebase({
        discountUsersById: { [target.id]: target },
        creditsLogById: { [logEntry.id]: logEntry }
      }).catch(() => {})

      return { success: true, discountUser: target, voucherCode: generatedVoucherCode, logEntry }
    },

    submitDiscountUserApplication(appData = {}) {
      const name = String(appData.name || '').trim()
      const phone = String(appData.phone || '').trim()
      const digits = normalizePhoneDigits(phone)
      if (!name || digits.length < 6) {
        return { error: 'Ingresa tu nombre completo y WhatsApp válido.' }
      }
      if (!appData.acceptedTerms) {
        return { error: 'Debes aceptar las bases y formalidades del Programa de Usuarios Descuento.' }
      }
      if (!Array.isArray(this.discountApplications)) this.discountApplications = []
      const dupPending = this.discountApplications.find(a => a.status === 'pending' && normalizePhoneDigits(a.phone) === digits)
      if (dupPending) {
        return { error: 'Ya tienes una solicitud pendiente de revisión para este WhatsApp.' }
      }

      const preferred = normalizePromoCode(appData.preferredCode || `${name.split(' ')[0]}10`) || `PROMO${digits.slice(-4)}`
      const appEntry = {
        id: `DAPP-${Date.now().toString().slice(-5)}`,
        name,
        phone,
        email: String(appData.email || '').trim(),
        pin: String(appData.pin || '').trim() || String(Math.floor(1000 + Math.random() * 9000)),
        preferredCode: preferred,
        channel: String(appData.channel || 'WhatsApp / Instagram').trim(),
        audience: String(appData.audience || '').trim(),
        message: String(appData.message || '').trim(),
        acceptedTerms: true,
        status: 'pending',
        createdAt: new Date().toISOString()
      }
      this.discountApplications.unshift(appEntry)
      this.persist(DB_KEYS.DISCOUNT_APPLICATIONS)
      saveMarketingHubPatchToFirebase({ discountAppsById: { [appEntry.id]: appEntry } }).catch(() => {})

      // Notificar al bot de Telegram (gateway local o fallback producción) y al Centro de Notificaciones
      sendNotifyGateway({ discountApplicant: appEntry }).catch(err => {
        console.warn('Aviso Telegram solicitud descuento:', err)
      })
      notifyIncomingAdminItem('discount_application', appEntry, { allowStale: true })

      return { success: true, application: appEntry }
    },

    reviewDiscountUserApplication(appId, decision = 'approved', customOverrides = {}) {
      const app = (this.discountApplications || []).find(a => a.id === appId)
      if (!app) return { error: 'Solicitud no encontrada' }

      if (decision === 'rejected') {
        app.status = 'rejected'
        app.reviewedAt = new Date().toISOString()
        this.persist(DB_KEYS.DISCOUNT_APPLICATIONS)
        saveMarketingHubPatchToFirebase({ discountAppsById: { [app.id]: app } }).catch(() => {})
        return { success: true, application: app }
      }

      const res = this.upsertDiscountUser({
        name: app.name,
        phone: app.phone,
        email: app.email,
        pin: app.pin,
        code: customOverrides.code || app.preferredCode,
        tierLabel: customOverrides.tierLabel || 'Embajador Aprobado',
        discountByCategory: customOverrides.discountByCategory || { all: 8, streaming: 10, gaming: 5, packages: 8, physical: 8 },
        rewardByCategory: customOverrides.rewardByCategory || { all: 5, streaming: 6, gaming: 3, packages: 5, physical: 4 },
        rewardMode: customOverrides.rewardMode || 'credit',
        maxDiscountAmount: customOverrides.maxDiscountAmount ?? 15000,
        maxUsesPerClient: customOverrides.maxUsesPerClient ?? 3,
        allowSelfUse: Boolean(customOverrides.allowSelfUse),
        notes: `Aprobado desde solicitud ${app.id} (${app.channel})`
      })

      if (res.error) return res
      app.status = 'approved'
      app.createdDiscountUserId = res.discountUser.id
      app.assignedCode = res.discountUser.code
      app.reviewedAt = new Date().toISOString()
      this.persist(DB_KEYS.DISCOUNT_APPLICATIONS)
      saveMarketingHubPatchToFirebase({ discountAppsById: { [app.id]: app } }).catch(() => {})
      return { success: true, application: app, discountUser: res.discountUser }
    },

    recordOrderPromoAttribution({
      orderId = '',
      promoCode = '',
      discountAmount = 0,
      discountUserId = '',
      orderTotal = 0,
      rewardAmount = 0,
      customerName = 'Cliente',
      countUse = true
    }) {
      const clean = normalizePromoCode(promoCode)
      if (!clean) return

      if (countUse) this.incrementPromoUse(clean)
      const dUser = (this.discountUsers || []).find(u => u.id === discountUserId || normalizePromoCode(u.code) === clean)
      if (!dUser) return

      if (countUse) dUser.usesCount = Number(dUser.usesCount || 0) + 1
      dUser.totalSalesGenerated = Number(dUser.totalSalesGenerated || 0) + Math.max(0, Number(orderTotal || 0))
      dUser.totalDiscountGiven = Number(dUser.totalDiscountGiven || 0) + Math.max(0, Number(discountAmount || 0))
      const reward = Math.max(0, Math.round(Number(rewardAmount || 0)))
      if (reward > 0) {
        dUser.pendingCredit = Number(dUser.pendingCredit || 0) + reward
      }
      dUser.updatedAt = new Date().toISOString()

      const logEntry = {
        id: `CLG-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`,
        orderId,
        discountUserId: dUser.id,
        code: dUser.code,
        userName: dUser.name,
        customerName,
        type: 'referral_order',
        saleAmount: Math.max(0, Number(orderTotal || 0)),
        discountGiven: Math.max(0, Number(discountAmount || 0)),
        amount: reward,
        status: reward > 0 ? 'Pendiente' : 'Registrado',
        note: `Pedido #${orderId} de ${customerName}`,
        createdAt: new Date().toISOString()
      }
      if (!Array.isArray(this.discountCreditsLog)) this.discountCreditsLog = []
      this.discountCreditsLog.unshift(logEntry)

      this.persist(DB_KEYS.DISCOUNT_USERS)
      this.persist(DB_KEYS.DISCOUNT_CREDITS_LOG)
      saveMarketingHubPatchToFirebase({
        discountUsersById: { [dUser.id]: dUser },
        creditsLogById: { [logEntry.id]: logEntry }
      }).catch(() => {})
    },

    settleOrderPromoReward(orderId, targetState = 'credited', isPhysical = false) {
      const list = isPhysical ? this.physicalOrders : this.orders
      const order = (list || []).find(o => o.id === orderId)
      if (!order || !order.discountUserId || !Number(order.referrerRewardAmount || 0)) return false
      if (order.referrerRewardStatus !== 'Pendiente') return false

      const dUser = (this.discountUsers || []).find(u => u.id === order.discountUserId)
      const reward = Number(order.referrerRewardAmount || 0)
      if (!dUser || reward <= 0) return false

      dUser.pendingCredit = Math.max(0, Number(dUser.pendingCredit || 0) - reward)
      if (targetState === 'credited') {
        dUser.creditBalance = Number(dUser.creditBalance || 0) + reward
        dUser.totalRewardEarned = Number(dUser.totalRewardEarned || 0) + reward
        order.referrerRewardStatus = 'Acreditado'
      } else {
        order.referrerRewardStatus = 'Anulado'
      }
      dUser.updatedAt = new Date().toISOString()

      const patch = { discountUsersById: { [dUser.id]: dUser } }
      const logItem = (this.discountCreditsLog || []).find(l => l.orderId === orderId && l.discountUserId === dUser.id)
      if (logItem) {
        logItem.status = order.referrerRewardStatus
        patch.creditsLogById = { [logItem.id]: logItem }
        this.persist(DB_KEYS.DISCOUNT_CREDITS_LOG)
      }

      this.persist(DB_KEYS.DISCOUNT_USERS)
      saveMarketingHubPatchToFirebase(patch).catch(() => {})
      return true
    },

    // ==========================================
    // RESEÑAS DE CLIENTES VERIFICADOS (PRODUCCIÓN)
    // ==========================================
    addCustomerReview({ name, location, category, product, rating, title, comment }) {
      const newReview = {
        id: `REV-${Date.now()}`,
        category: category || 'streaming',
        author: name.trim() || 'Cliente Satisfecho',
        location: location?.trim() || 'Argentina',
        avatar: (name.trim() || 'CS').split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase(),
        avatarBg: 'from-sky-500 to-indigo-600',
        rating: Math.min(5, Math.max(1, Number(rating) || 5)),
        date: 'Hoy',
        product: product.trim() || 'Suscripción Oficial',
        title: title?.trim() || 'Excelente atención y rapidez',
        comment: comment.trim(),
        verified: true,
        likes: 1
      }
      if (!Array.isArray(this.customerReviews)) this.customerReviews = []
      this.customerReviews.unshift(newReview)
      this.persist(DB_KEYS.CUSTOMER_REVIEWS)
      return { success: true, review: newReview }
    },
    likeCustomerReview(reviewId) {
      if (!Array.isArray(this.customerReviews)) return
      const target = this.customerReviews.find(r => r.id === reviewId)
      if (target) {
        target.likes = (target.likes || 0) + 1
        this.persist(DB_KEYS.CUSTOMER_REVIEWS)
      }
    },
    resetCustomerReviewsToProduction() {
      this.customerReviews = getFreshCustomerReviews()
      this.persist(DB_KEYS.CUSTOMER_REVIEWS)
      return { success: true, count: this.customerReviews.length }
    },

    // ==========================================
    // SORTEOS OFICIALES, TICKETS & ACTAS TRANSPARENTES
    // ==========================================
    resetToProductionGiveaways() {
      const defaultIds = new Set(DEFAULT_PRODUCTION_GIVEAWAYS.map(g => g.id))
      const removedGiveawayIds = (this.giveaways || [])
        .map(g => g.id)
        .filter(id => id && !defaultIds.has(id))
      const oldEntryIds = (this.giveawayEntries || []).map(e => e.id).filter(Boolean)

      this.giveaways = DEFAULT_PRODUCTION_GIVEAWAYS.map(g => ({
        ...g,
        formalitiesText: g.formalitiesText || buildDefaultGiveawayFormalities(g)
      }))
      this.giveawayEntries = []
      this.persist(DB_KEYS.GIVEAWAYS)
      this.persist(DB_KEYS.GIVEAWAY_ENTRIES)
      const patch = {}
      this.giveaways.forEach(g => { patch[g.id] = g })
      saveMarketingHubPatchToFirebase({ giveawaysById: patch }).catch(() => {})
      removedGiveawayIds.forEach(oldId => {
        deleteMarketingHubMapKeyInFirebase('giveawaysById', oldId).catch(() => {})
      })
      oldEntryIds.forEach(entryId => {
        deleteGiveawayEntryInFirebase(entryId).catch(() => {})
      })
      return { success: true, count: this.giveaways.length }
    },
    upsertGiveaway(payload = {}) {
      if (!String(payload.title || '').trim() || !String(payload.prizeTitle || '').trim()) {
        return { error: 'Completa el título del sorteo y el premio principal.' }
      }
      const id = payload.id || `SOR-${Date.now().toString().slice(-4)}`
      const existing = (this.giveaways || []).find(g => g.id === id)
      const rules = {
        freeEntryEnabled: payload.rules?.freeEntryEnabled !== false,
        freeEntryTickets: Math.max(1, Number(payload.rules?.freeEntryTickets || 1)),
        ticketsPerPurchase: Math.max(0, Number(payload.rules?.ticketsPerPurchase ?? 3)),
        bonusThresholdAmount: Math.max(0, Number(payload.rules?.bonusThresholdAmount ?? 25000)),
        bonusThresholdTickets: Math.max(0, Number(payload.rules?.bonusThresholdTickets ?? 2)),
        ticketsPerReferral: Math.max(0, Number(payload.rules?.ticketsPerReferral ?? 2)),
        maxTicketsPerUser: Math.min(200, Math.max(1, Number(payload.rules?.maxTicketsPerUser ?? 25))),
        requireInstagram: Boolean(payload.rules?.requireInstagram)
      }

      const giveaway = {
        id,
        title: String(payload.title || '').trim(),
        subtitle: String(payload.subtitle || '').trim() || 'Participación oficial verificada con entrega garantizada StreamePro.',
        prizeTitle: String(payload.prizeTitle || '').trim(),
        prizeValue: Math.max(0, Number(payload.prizeValue || 0)),
        prizeCategory: payload.prizeCategory || 'gaming',
        prizeImage: String(payload.prizeImage || '').trim(),
        status: payload.status || existing?.status || 'active',
        startDate: payload.startDate || new Date().toISOString().slice(0, 10),
        endDate: payload.endDate || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
        drawDateLabel: String(payload.drawDateLabel || '').trim() || 'Al cierre del contador (21:00 hs ARG)',
        winnersCount: Math.max(1, Math.min(10, Number(payload.winnersCount || 1))),
        alternatesCount: Math.max(0, Math.min(5, Number(payload.alternatesCount ?? 1))),
        rules,
        formalitiesText: '',
        winners: existing?.winners || [],
        drawProof: existing?.drawProof || null,
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
      giveaway.formalitiesText = String(payload.formalitiesText || '').trim() || buildDefaultGiveawayFormalities(giveaway)

      if (!Array.isArray(this.giveaways)) this.giveaways = []
      const idx = this.giveaways.findIndex(g => g.id === id)
      if (idx >= 0) this.giveaways[idx] = giveaway
      else this.giveaways.unshift(giveaway)

      this.persist(DB_KEYS.GIVEAWAYS)
      saveMarketingHubPatchToFirebase({ giveawaysById: { [giveaway.id]: giveaway } }).catch(() => {})
      return { success: true, giveaway }
    },

    setGiveawayStatus(giveawayId, newStatus) {
      const target = (this.giveaways || []).find(g => g.id === giveawayId)
      if (!target) return false
      target.status = newStatus
      target.updatedAt = new Date().toISOString()
      this.persist(DB_KEYS.GIVEAWAYS)
      saveMarketingHubPatchToFirebase({ giveawaysById: { [target.id]: target } }).catch(() => {})
      return true
    },

    deleteGiveaway(giveawayId) {
      this.giveaways = (this.giveaways || []).filter(g => g.id !== giveawayId)
      const toRemoveEntries = (this.giveawayEntries || []).filter(e => e.giveawayId === giveawayId)
      this.giveawayEntries = (this.giveawayEntries || []).filter(e => e.giveawayId !== giveawayId)
      this.persist(DB_KEYS.GIVEAWAYS)
      this.persist(DB_KEYS.GIVEAWAY_ENTRIES)
      deleteMarketingHubMapKeyInFirebase('giveawaysById', giveawayId).catch(() => {})
      toRemoveEntries.forEach(e => deleteGiveawayEntryInFirebase(e.id).catch(() => {}))
      return true
    },

    // ==========================================
    // GENERADOR DE NÚMEROS DE 6 DÍGITOS PARA SORTEOS
    // ==========================================
    generateSixDigitLuckyNumber(existingSet = new Set()) {
      let num = ''
      let attempts = 0
      do {
        if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
          const arr = new Uint32Array(1)
          window.crypto.getRandomValues(arr)
          num = String(100000 + (arr[0] % 900000))
        } else {
          num = String(Math.floor(100000 + Math.random() * 900000))
        }
        attempts++
      } while (existingSet && existingSet.has(num) && attempts < 250)
      return num
    },

    getGiveawayTicketSummary(giveawayId) {
      const entries = (this.giveawayEntries || [])
        .filter(e => e.giveawayId === giveawayId && e.status !== 'disqualified')
        .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || String(a.id).localeCompare(String(b.id)))

      let cursor = 1
      const phoneSet = new Set()
      const usedLuckyNumbers = new Set()

      // Recopilar números de 6 dígitos ya emitidos
      entries.forEach(e => {
        if (Array.isArray(e.luckyNumbers)) {
          e.luckyNumbers.forEach(n => {
            const s = String(n || '')
            if (s.length === 6) usedLuckyNumbers.add(s)
          })
        }
      })

      const allLuckyNumbers = []
      let hasBackfill = false

      const detailed = entries.map(e => {
        const rawTickets = (e.ticketsCount === undefined || e.ticketsCount === null) ? 1 : Number(e.ticketsCount)
        const count = Number.isFinite(rawTickets) ? Math.max(0, rawTickets) : 0
        const startTicket = count > 0 ? cursor : 0
        const endTicket = count > 0 ? (cursor + count - 1) : 0
        cursor += count
        if (e.normalizedPhone) phoneSet.add(e.normalizedPhone)

        // Garantizar números de 6 dígitos para cada ticket del participante
        let lucky = Array.isArray(e.luckyNumbers) ? e.luckyNumbers.map(String).filter(s => s.length === 6) : []
        const initialLen = lucky.length
        while (lucky.length < count) {
          let hash = 0
          const seed = `${e.id || 'ENT'}-${lucky.length}`
          for (let c = 0; c < seed.length; c++) {
            hash = ((hash << 5) - hash) + seed.charCodeAt(c)
            hash |= 0
          }
          let candidate = String(100000 + (Math.abs(hash) % 900000))
          let step = 1
          while (usedLuckyNumbers.has(candidate) && step < 100) {
            candidate = String(100000 + ((Math.abs(hash) + step * 31337) % 900000))
            step++
          }
          usedLuckyNumbers.add(candidate)
          lucky.push(candidate)
        }
        if (lucky.length > initialLen) {
          hasBackfill = true
        }
        // e.luckyNumbers no se muta en el store para evitar ciclos reactivos en templates

        const masked = maskPhonePublic(e.phone)
        lucky.forEach(ln => {
          allLuckyNumbers.push({
            luckyNumber: ln,
            ticketNumber: ln,
            entryId: e.id,
            participantName: e.participantName,
            phone: e.phone,
            maskedPhone: masked,
            giveawayId
          })
        })

        return {
          ...e,
          startTicket,
          endTicket,
          luckyNumbers: lucky,
          maskedPhone: masked
        }
      })

      if (hasBackfill) {
        // this.persist(DB_KEYS.GIVEAWAY_ENTRIES)
      }

      return {
        entries: detailed,
        allLuckyNumbers,
        totalTickets: cursor - 1,
        uniqueParticipants: phoneSet.size
      }
    },

    participateInGiveaway({ giveawayId, name, phone, email = '', instagram = '', clientNumber = '', invitedBy = '', acceptedTerms = false }) {
      const giveaway = (this.giveaways || []).find(g => g.id === giveawayId)
      if (!giveaway) return { error: 'Sorteo no encontrado.' }
      if (giveaway.status !== 'active') return { error: 'Este sorteo no se encuentra abierto para inscripciones.' }
      if (!acceptedTerms) return { error: 'Debes aceptar las Bases y Condiciones Oficiales para participar.' }
      if (giveaway.rules?.freeEntryEnabled === false) {
        return { error: 'Este sorteo es exclusivo mediante compras verificadas en tienda.' }
      }

      const cleanName = String(name || '').trim()
      const cleanPhone = String(phone || '').trim()
      const normPhone = normalizePhoneDigits(cleanPhone)
      if (!cleanName || normPhone.length < 6) {
        return { error: 'Ingresa tu nombre completo y WhatsApp válido (mín. 6 dígitos).' }
      }
      if (giveaway.rules?.requireInstagram && !String(instagram || '').trim()) {
        return { error: 'Ingresa tu usuario de Instagram (@usuario) requerido en las bases.' }
      }

      const existingWeb = (this.giveawayEntries || []).find(
        e => e.giveawayId === giveawayId && e.normalizedPhone === normPhone && e.sourceType === 'web_form' && e.status !== 'disqualified'
      )
      if (existingWeb) {
        return { error: 'Tu WhatsApp ya registró la inscripción gratuita en este sorteo. Suma más chances compartiendo tu link o realizando compras.' }
      }

      const currentUserTickets = (this.giveawayEntries || [])
        .filter(e => e.giveawayId === giveawayId && e.normalizedPhone === normPhone && e.status !== 'disqualified')
        .reduce((acc, e) => acc + Number(e.ticketsCount || 1), 0)
      const maxPerUser = Number(giveaway.rules?.maxTicketsPerUser || 25)
      if (currentUserTickets >= maxPerUser) {
        return { error: `Ya alcanzaste el tope máximo de ${maxPerUser} tickets por persona en este sorteo.` }
      }

      const freeQty = Math.min(maxPerUser - currentUserTickets, Math.max(1, Number(giveaway.rules?.freeEntryTickets || 1)))
      const referralToken = `INV-${normPhone.slice(-4)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`

      // Generar números de 6 dígitos únicos para la inscripción
      const usedLuckyNumbers = new Set()
      ;(this.giveawayEntries || []).forEach(e => {
        if (e.giveawayId === giveawayId && Array.isArray(e.luckyNumbers)) {
          e.luckyNumbers.forEach(n => usedLuckyNumbers.add(String(n)))
        }
      })
      const luckyNumbers = []
      for (let i = 0; i < freeQty; i++) {
        const ln = this.generateSixDigitLuckyNumber(usedLuckyNumbers)
        usedLuckyNumbers.add(ln)
        luckyNumbers.push(ln)
      }

      const entry = {
        id: `ENT-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`,
        giveawayId,
        participantName: cleanName,
        phone: cleanPhone,
        normalizedPhone: normPhone,
        email: String(email || '').trim(),
        instagramHandle: String(instagram || '').trim(),
        clientNumber: clientNumber || '',
        referralToken,
        invitedBy: String(invitedBy || '').trim() || null,
        sourceType: 'web_form',
        ticketsCount: freeQty,
        luckyNumbers,
        acceptedTerms: true,
        acceptedTermsAt: new Date().toISOString(),
        status: 'valid',
        createdAt: new Date().toISOString()
      }

      if (!Array.isArray(this.giveawayEntries)) this.giveawayEntries = []
      this.giveawayEntries.push(entry)

      // Dinámica viral de referido: otorgar +tickets al invitador si es otro participante distinto
      const refBonusQty = Math.max(0, Number(giveaway.rules?.ticketsPerReferral || 0))
      if (invitedBy && refBonusQty > 0) {
        const cleanInv = String(invitedBy).trim().toUpperCase()
        const inviterEntry = this.giveawayEntries.find(e =>
          e.giveawayId === giveawayId &&
          e.status !== 'disqualified' &&
          e.normalizedPhone !== normPhone &&
          (String(e.referralToken || '').toUpperCase() === cleanInv || normalizePhoneDigits(e.phone).slice(-4) === cleanInv)
        )
        if (inviterEntry) {
          const invTotal = this.giveawayEntries
            .filter(e => e.giveawayId === giveawayId && e.normalizedPhone === inviterEntry.normalizedPhone && e.status !== 'disqualified')
            .reduce((acc, e) => acc + Number(e.ticketsCount || 1), 0)
          const room = Math.max(0, maxPerUser - invTotal)
          const grant = Math.min(room, refBonusQty)
          if (grant > 0) {
            const refLucky = []
            for (let k = 0; k < grant; k++) {
              const rln = this.generateSixDigitLuckyNumber(usedLuckyNumbers)
              usedLuckyNumbers.add(rln)
              refLucky.push(rln)
            }
            const refEntry = {
              id: `ENT-REF-${Date.now().toString().slice(-5)}-${Math.floor(Math.random() * 90 + 10)}`,
              giveawayId,
              participantName: inviterEntry.participantName,
              phone: inviterEntry.phone,
              normalizedPhone: inviterEntry.normalizedPhone,
              clientNumber: inviterEntry.clientNumber || '',
              referralToken: inviterEntry.referralToken,
              sourceType: 'referral_bonus',
              invitedParticipant: cleanName,
              ticketsCount: grant,
              luckyNumbers: refLucky,
              acceptedTerms: true,
              status: 'valid',
              createdAt: new Date().toISOString()
            }
            this.giveawayEntries.push(refEntry)
            saveGiveawayEntryToFirebase(refEntry).catch(() => {})
          }
        }
      }

      this.persist(DB_KEYS.GIVEAWAY_ENTRIES)
      saveGiveawayEntryToFirebase(entry).catch(() => {})

      const summary = this.getGiveawayTicketSummary(giveawayId)
      const enriched = summary.entries.find(e => e.id === entry.id) || entry
      return { success: true, entry: enriched, giveaway }
    },

    awardOrderGiveawayTickets({ orderId = '', name = 'Cliente', phone = '', amount = 0, clientNumber = '' }) {
      const normPhone = normalizePhoneDigits(phone)
      if (normPhone.length < 6) return []
      const awarded = []

      ;(this.giveaways || []).forEach((g) => {
        if (g.status !== 'active') return
        const baseTickets = Number(g.rules?.ticketsPerPurchase || 0)
        if (baseTickets <= 0) return

        const threshAmt = Number(g.rules?.bonusThresholdAmount || 0)
        const threshBonus = (threshAmt > 0 && Number(amount || 0) >= threshAmt) ? Number(g.rules?.bonusThresholdTickets || 0) : 0
        const desired = baseTickets + threshBonus

        const existingTickets = (this.giveawayEntries || [])
          .filter(e => e.giveawayId === g.id && e.normalizedPhone === normPhone && e.status !== 'disqualified')
          .reduce((acc, e) => acc + Number(e.ticketsCount || 1), 0)
        const maxPerUser = Number(g.rules?.maxTicketsPerUser || 25)
        const grant = Math.min(Math.max(0, maxPerUser - existingTickets), desired)
        if (grant <= 0) return

        // Generar números de 6 dígitos únicos para la compra
        const usedLuckyNumbers = new Set()
        ;(this.giveawayEntries || []).forEach(e => {
          if (e.giveawayId === g.id && Array.isArray(e.luckyNumbers)) {
            e.luckyNumbers.forEach(n => usedLuckyNumbers.add(String(n)))
          }
        })
        const luckyNumbers = []
        for (let i = 0; i < grant; i++) {
          const ln = this.generateSixDigitLuckyNumber(usedLuckyNumbers)
          usedLuckyNumbers.add(ln)
          luckyNumbers.push(ln)
        }

        const entry = {
          id: `ENT-ORD-${Date.now().toString().slice(-5)}-${Math.floor(Math.random() * 90 + 10)}`,
          giveawayId: g.id,
          participantName: String(name || 'Cliente').trim(),
          phone: String(phone || '').trim(),
          normalizedPhone: normPhone,
          clientNumber,
          referralToken: `INV-${normPhone.slice(-4)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
          sourceType: 'order_bonus',
          orderId,
          ticketsCount: grant,
          luckyNumbers,
          acceptedTerms: true,
          acceptedTermsAt: new Date().toISOString(),
          status: 'valid',
          createdAt: new Date().toISOString()
        }
        if (!Array.isArray(this.giveawayEntries)) this.giveawayEntries = []
        this.giveawayEntries.push(entry)
        saveGiveawayEntryToFirebase(entry).catch(() => {})
        awarded.push({
          giveawayId: g.id,
          giveawayTitle: g.title,
          tickets: grant,
          luckyNumbers,
          entryId: entry.id
        })
      })

      if (awarded.length > 0) {
        this.persist(DB_KEYS.GIVEAWAY_ENTRIES)
      }
      return awarded
    },

    disqualifyGiveawayEntry(entryId, reason = 'Descalificado por incumplimiento de bases') {
      const target = (this.giveawayEntries || []).find(e => e.id === entryId)
      if (!target) return false
      target.status = target.status === 'disqualified' ? 'valid' : 'disqualified'
      target.disqualifyReason = target.status === 'disqualified' ? reason : ''
      this.persist(DB_KEYS.GIVEAWAY_ENTRIES)
      saveGiveawayEntryToFirebase(target).catch(() => {})
      return true
    },

    runGiveawayDraw(giveawayId) {
      const giveaway = (this.giveaways || []).find(g => g.id === giveawayId)
      if (!giveaway) return { error: 'Sorteo no encontrado.' }

      const summary = this.getGiveawayTicketSummary(giveawayId)
      if (summary.totalTickets <= 0 || summary.entries.length === 0) {
        return { error: 'No hay tickets válidos registrados para ejecutar el sorteo.' }
      }

      // Pool con cada número de 6 dígitos asignado
      const pool = summary.allLuckyNumbers || []
      if (pool.length === 0) {
        return { error: 'No hay números de 6 dígitos asignados para este sorteo.' }
      }

      const secureRandomInt = (max) => {
        if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
          const arr = new Uint32Array(1)
          window.crypto.getRandomValues(arr)
          return arr[0] % max
        }
        return Math.floor(Math.random() * max)
      }

      const desiredWinners = Math.min(summary.uniqueParticipants, Math.max(1, Number(giveaway.winnersCount || 1)))
      const desiredAlternates = Math.min(Math.max(0, summary.uniqueParticipants - desiredWinners), Math.max(0, Number(giveaway.alternatesCount ?? 1)))
      const totalPick = desiredWinners + desiredAlternates

      const selectedPhones = new Set()
      const winners = []
      let attempts = 0
      const maxAttempts = pool.length * 5

      while (winners.length < totalPick && attempts < maxAttempts) {
        attempts++
        const picked = pool[secureRandomInt(pool.length)]
        const normPhone = normalizePhoneDigits(picked.phone)
        const pKey = normPhone || picked.phone || picked.entryId
        if (selectedPhones.has(pKey)) continue
        selectedPhones.add(pKey)
        const idx = winners.length
        const isAlternate = idx >= desiredWinners
        winners.push({
          rank: isAlternate ? idx - desiredWinners + 1 : idx + 1,
          isAlternate,
          roleLabel: isAlternate ? `Suplente #${idx - desiredWinners + 1}` : (desiredWinners === 1 ? 'Ganador Oficial' : `Ganador #${idx + 1}`),
          ticketNumber: picked.luckyNumber,
          luckyNumber: picked.luckyNumber,
          entryId: picked.entryId,
          participantName: picked.participantName,
          phone: picked.phone,
          maskedPhone: picked.maskedPhone,
          instagramHandle: '',
          claimed: false
        })
      }

      const nowIso = new Date().toISOString()
      giveaway.winners = winners
      giveaway.status = 'drawn'
      giveaway.drawProof = {
        drawnAt: nowIso,
        totalValidTickets: summary.totalTickets,
        totalParticipants: summary.uniqueParticipants,
        verificationCode: `SP-ACTA-${Date.now().toString(36).toUpperCase().slice(-6)}`,
        formalitiesSnapshot: buildDiscountProgramFormalities(this.marketingCampaign)[0] ? 'Verificado bajo Bases y Condiciones Oficiales StreamePro' : ''
      }
      giveaway.updatedAt = nowIso

      this.persist(DB_KEYS.GIVEAWAYS)
      saveMarketingHubPatchToFirebase({ giveawaysById: { [giveaway.id]: giveaway } }).catch(() => {})
      return { success: true, giveaway, winners }
    },

    confirmGiveawayWinner({ giveawayId, winners, drawProof = null }) {
      const giveaway = (this.giveaways || []).find(g => g.id === giveawayId)
      if (!giveaway) return { error: 'Sorteo no encontrado.' }
      giveaway.winners = winners || []
      giveaway.status = 'drawn'
      giveaway.drawProof = drawProof || {
        drawnAt: new Date().toISOString(),
        totalValidTickets: winners.length,
        totalParticipants: winners.length,
        verificationCode: `SP-ACTA-${Date.now().toString(36).toUpperCase().slice(-6)}`,
        formalitiesSnapshot: 'Verificado bajo Bases y Condiciones Oficiales StreamePro'
      }
      giveaway.updatedAt = new Date().toISOString()
      this.persist(DB_KEYS.GIVEAWAYS)

      // Marcar entradas ganadoras y persistir estado de tickets
      if (Array.isArray(this.giveawayEntries)) {
        const winnerMap = new Map()
        ;(winners || []).forEach(w => {
          if (w.entryId) winnerMap.set(w.entryId, w)
          if (w.luckyNumber) winnerMap.set(String(w.luckyNumber), w)
        })
        let entriesChanged = false
        const updatedEntries = []
        this.giveawayEntries.forEach(entry => {
          if (entry.giveawayId !== giveawayId) return
          const match = winnerMap.get(entry.id) || (Array.isArray(entry.luckyNumbers) && entry.luckyNumbers.find(ln => winnerMap.has(String(ln))))
          if (match) {
            const winData = typeof match === 'object' ? match : winnerMap.get(String(match))
            entry.isWinner = true
            entry.wonRank = winData?.rank || 1
            entry.wonRole = winData?.roleLabel || 'Ganador'
            entry.winningLuckyNumber = winData?.luckyNumber || entry.luckyNumbers?.[0] || ''
            entriesChanged = true
            updatedEntries.push(entry)
          } else if (entry.isWinner || entry.wonRank || entry.wonRole || entry.winningLuckyNumber) {
            entry.isWinner = false
            delete entry.wonRank
            delete entry.wonRole
            delete entry.winningLuckyNumber
            entriesChanged = true
            updatedEntries.push(entry)
          }
        })
        if (entriesChanged) {
          this.persist(DB_KEYS.GIVEAWAY_ENTRIES)
          updatedEntries.forEach(entry => {
            saveGiveawayEntryToFirebase(entry).catch(() => {})
          })
        }
      }

      saveMarketingHubPatchToFirebase({ giveawaysById: { [giveaway.id]: giveaway } }).catch(() => {})
      return { success: true, giveaway }
    },

    // ==========================================
    // RASTREO DE CLICS, CONVERSIÓN Y SEO
    // ==========================================
    recordMarketingClick({ type = 'link', targetId = '', ref = 'DIRECT', channel = 'web', platform = '', promoCode = '' } = {}) {
      const click = {
        id: `CLK-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
        type, // 'gaming' | 'streaming' | 'combo' | 'physical' | 'giveaway' | 'reseller_invite' | 'plaque_share'
        targetId,
        ref: ref || 'DIRECT',
        channel, // 'whatsapp' | 'telegram' | 'facebook' | 'twitter' | 'instagram' | 'direct' | 'qr'
        platform,
        promoCode,
        timestamp: new Date().toISOString(),
        createdAt: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      }
      if (!Array.isArray(this.marketingClicks)) this.marketingClicks = []
      this.marketingClicks.unshift(click)
      if (this.marketingClicks.length > 2000) {
        this.marketingClicks = this.marketingClicks.slice(0, 2000)
      }
      this.persist(DB_KEYS.MARKETING_CLICKS)
      return click
    },

    clearMarketingClicks() {
      this.marketingClicks = []
      this.persist(DB_KEYS.MARKETING_CLICKS)
    },

    saveSeoConfig(config) {
      this.seoConfig = { ...this.seoConfig, ...config }
      this.persist(DB_KEYS.SEO_CONFIG)
      saveMarketingHubPatchToFirebase({ seoConfig: this.seoConfig }).catch(() => {})
    },

    // ==========================================
    // TICKETS DE SOPORTE / REPORTES DE FALLA, PEDIDOS MANUALES Y CHAT EN VIVO
    // ==========================================
    createSupportTicket({
      orderId = '',
      clientNumber = '',
      clientName = 'Cliente',
      phone = '',
      category = 'gaming',
      subject = 'Reporte de Servicio',
      message = '',
      resellerId = 'DIRECT',
      resellerName = '',
      type = 'support',
      sourceRole = 'client',
      requestedGame = '',
      requestedPlatform = '',
      requestedLicense = '',
      sessionKey = ''
    }) {
      const nowIso = new Date().toISOString()
      const cleanMsg = String(message || '').trim()
      const roleNormalized = sourceRole || 'client'
      const resolvedName = clientName || (roleNormalized === 'reseller' ? (resellerName || 'Revendedor') : 'Cliente')
      const initialMessages = cleanMsg
        ? [{
            id: `MSG-${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`,
            senderRole: roleNormalized,
            senderName: resolvedName,
            text: cleanMsg,
            createdAt: nowIso,
            timeLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }]
        : []

      const ticket = {
        id: `TCK-${Date.now().toString().slice(-5)}${Math.floor(Math.random() * 90 + 10)}`,
        type: type || 'support',
        sourceRole: roleNormalized,
        sessionKey: String(sessionKey || '').trim(),
        orderId: orderId || '',
        clientNumber: clientNumber || (roleNormalized === 'reseller' ? resellerId : 'CLI'),
        clientName: resolvedName,
        phone: phone || '',
        category: category || 'general',
        subject: subject || (type === 'game_request' ? `Consulta / Pedido Manual: ${requestedGame || 'Juego'}` : (type === 'live_chat' ? 'Chat en Vivo Soporte' : 'Soporte Técnico')),
        requestedGame: requestedGame || '',
        requestedPlatform: requestedPlatform || '',
        requestedLicense: requestedLicense || '',
        message: cleanMsg,
        lastMessageText: cleanMsg,
        messages: initialMessages,
        resellerId: resellerId || 'DIRECT',
        resellerName: resellerName || '',
        status: type === 'live_chat' ? 'En Chat' : 'Pendiente',
        adminReply: '',
        unreadByAdmin: roleNormalized !== 'admin' ? initialMessages.length : 0,
        unreadByClient: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
        lastMessageAt: nowIso,
        dateLabel: new Date().toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      }
      if (!Array.isArray(this.supportTickets)) this.supportTickets = []
      this.supportTickets.unshift(ticket)
      this.persist(DB_KEYS.SUPPORT_TICKETS)
      saveSupportTicketToFirebase(ticket).catch(() => {})

      // Enviar alerta al Bot de Telegram y registrar notificación en navegador
      sendNotifyGateway({ supportTicket: ticket }).catch(err => {
        console.warn('Aviso Telegram ticket/chat soporte:', err)
      })
      notifyIncomingAdminItem('support_ticket', ticket, { allowStale: true })

      if (roleNormalized !== 'reseller' && resellerId && resellerId !== 'DIRECT') {
        const isGameReq = ticket.type === 'game_request'
        this.sendAlertToReseller({
          resellerId,
          clientNumber: ticket.clientNumber,
          clientName: ticket.clientName,
          type: isGameReq ? 'game_inquiry' : 'support_ticket',
          title: isGameReq ? `🎮 Consulta Manual de Juego (${ticket.requestedGame || ticket.subject})` : (type === 'live_chat' ? `💬 Chat en Vivo (${ticket.clientName})` : `🆘 Reporte de Soporte (${ticket.subject})`),
          message: `${ticket.clientName}: ${ticket.message}`.slice(0, 220)
        })
      }
      return { success: true, ticket }
    },
    sendSupportChatMessage({
      ticketId = '',
      senderRole = 'client',
      senderName = 'Cliente',
      phone = '',
      clientNumber = '',
      resellerId = 'DIRECT',
      resellerName = '',
      category = 'general',
      subject = 'Chat en Vivo Soporte',
      text = '',
      type = 'live_chat',
      sessionKey = '',
      orderId = ''
    }) {
      const cleanText = String(text || '').trim()
      if (!cleanText) return { error: 'Mensaje vacío' }

      if (!ticketId) {
        return this.createSupportTicket({
          orderId,
          clientNumber,
          clientName: senderName,
          phone,
          category,
          subject,
          message: cleanText,
          resellerId,
          resellerName,
          type: type || 'live_chat',
          sourceRole: senderRole || 'client',
          sessionKey
        })
      }

      const t = (this.supportTickets || []).find(x => x.id === ticketId)
      if (!t) {
        return this.createSupportTicket({
          orderId,
          clientNumber,
          clientName: senderName,
          phone,
          category,
          subject,
          message: cleanText,
          resellerId,
          resellerName,
          type: type || 'live_chat',
          sourceRole: senderRole || 'client',
          sessionKey
        })
      }

      if (!Array.isArray(t.messages)) {
        t.messages = t.message
          ? [{
              id: `MSG-INIT-${t.id}`,
              senderRole: t.sourceRole || 'client',
              senderName: t.clientName || 'Cliente',
              text: t.message,
              createdAt: t.createdAt || new Date().toISOString(),
              timeLabel: t.dateLabel || ''
            }]
          : []
        if (t.adminReply) {
          t.messages.push({
            id: `MSG-ADM-${t.id}`,
            senderRole: 'admin',
            senderName: 'Soporte StreamePro',
            text: t.adminReply,
            createdAt: t.resolvedAt || t.updatedAt || new Date().toISOString(),
            timeLabel: ''
          })
        }
      }

      const nowIso = new Date().toISOString()
      const msgObj = {
        id: `MSG-${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`,
        senderRole: senderRole || 'client',
        senderName: senderName || (senderRole === 'admin' ? 'Soporte Oficial StreamePro' : 'Cliente'),
        text: cleanText,
        createdAt: nowIso,
        timeLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }

      t.messages.push(msgObj)
      t.lastMessageText = cleanText
      t.lastMessageAt = nowIso
      t.updatedAt = nowIso
      if (phone && !t.phone) t.phone = phone

      if (senderRole === 'admin') {
        t.adminReply = cleanText
        if (t.status === 'Pendiente') t.status = 'En Chat'
        t.unreadByAdmin = 0
        t.unreadByClient = Number(t.unreadByClient || 0) + 1
      } else {
        t.status = t.status === 'Resuelto' ? 'En Chat' : (t.status || 'En Chat')
        t.unreadByClient = 0
        t.unreadByAdmin = Number(t.unreadByAdmin || 0) + 1
      }

      this.persist(DB_KEYS.SUPPORT_TICKETS)
      saveSupportTicketToFirebase(t).catch(() => {})

      if (senderRole !== 'admin') {
        sendNotifyGateway({
          supportTicket: {
            ...t,
            message: `[CHAT EN VIVO] ${cleanText}`
          }
        }).catch(() => {})
        notifyIncomingAdminItem('support_ticket', { ...t, lastMessageText: cleanText }, { allowStale: true })
      } else if (t.resellerId && t.resellerId !== 'DIRECT') {
        this.sendAlertToReseller({
          resellerId: t.resellerId,
          clientNumber: t.clientNumber || t.resellerId,
          clientName: t.clientName || 'Admin',
          type: 'admin_reply',
          title: `💬 Respuesta Chat #${t.id}`,
          message: cleanText.slice(0, 220)
        })
      }

      return { success: true, ticket: t, message: msgObj }
    },
    markSupportChatRead(ticketId, readerRole = 'client') {
      const t = (this.supportTickets || []).find(x => x.id === ticketId)
      if (!t) return false
      let changed = false
      if (readerRole === 'admin' && Number(t.unreadByAdmin || 0) > 0) {
        t.unreadByAdmin = 0
        changed = true
      } else if (readerRole !== 'admin' && Number(t.unreadByClient || 0) > 0) {
        t.unreadByClient = 0
        changed = true
      }
      if (changed) {
        this.persist(DB_KEYS.SUPPORT_TICKETS)
        saveSupportTicketToFirebase(t).catch(() => {})
      }
      return changed
    },
    resolveSupportTicket(ticketId, adminReply = '') {
      const t = (this.supportTickets || []).find(x => x.id === ticketId)
      if (!t) return { error: 'Ticket no encontrado' }
      const cleanReply = String(adminReply || '').trim()
      const nowIso = new Date().toISOString()
      t.status = 'Resuelto'
      t.adminReply = cleanReply || t.adminReply || 'Atendido por Soporte Oficial.'
      t.resolvedAt = nowIso
      t.updatedAt = nowIso
      t.unreadByAdmin = 0

      if (cleanReply) {
        if (!Array.isArray(t.messages)) {
          t.messages = t.message
            ? [{
                id: `MSG-INIT-${t.id}`,
                senderRole: t.sourceRole || 'client',
                senderName: t.clientName || 'Cliente',
                text: t.message,
                createdAt: t.createdAt || nowIso,
                timeLabel: t.dateLabel || ''
              }]
            : []
        }
        t.messages.push({
          id: `MSG-${Date.now().toString().slice(-6)}`,
          senderRole: 'admin',
          senderName: 'Soporte Oficial StreamePro',
          text: cleanReply,
          createdAt: nowIso,
          timeLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        })
        t.lastMessageText = cleanReply
        t.lastMessageAt = nowIso
        t.unreadByClient = Number(t.unreadByClient || 0) + 1
      }

      this.persist(DB_KEYS.SUPPORT_TICKETS)
      saveSupportTicketToFirebase(t).catch(() => {})
      if (t.resellerId && t.resellerId !== 'DIRECT' && t.adminReply) {
        const label = t.requestedGame ? `(${t.requestedGame})` : `#${t.id}`
        this.sendAlertToReseller({
          resellerId: t.resellerId,
          clientNumber: t.clientNumber || t.resellerId,
          clientName: t.clientName || 'Admin',
          type: 'admin_reply',
          title: `📩 Respuesta Admin ${label}`,
          message: t.adminReply.slice(0, 240)
        })
      }
      return { success: true, ticket: t }
    },

    importIncomingRecordFromBot(rawInput = '') {
      const parsed = decodeAdminImportPayload(rawInput)
      if (!parsed || !parsed.kind || !parsed.data || typeof parsed.data !== 'object') {
        return { error: 'Enlace o código de importación inválido o corrupto.' }
      }
      const { kind, data } = parsed

      if (kind === 'reseller_application') {
        if (!Array.isArray(this.resellerApplications)) this.resellerApplications = []
        const exists = this.resellerApplications.find(a => a.id === data.id)
        const record = {
          status: 'pending',
          createdResellerId: null,
          ...data
        }
        if (exists) {
          Object.assign(exists, { ...record, ...exists })
        } else {
          this.resellerApplications.unshift(record)
        }
        this.persist(DB_KEYS.RESELLER_APPLICATIONS)
        saveResellerApplicationToFirebase(record).catch(() => {})
        notifyIncomingAdminItem('reseller_application', record, { allowStale: true })
        return { success: true, kind, record: exists || record, alreadyExists: Boolean(exists), targetTab: 'resellers' }
      }

      if (kind === 'discount_application') {
        if (!Array.isArray(this.discountApplications)) this.discountApplications = []
        const exists = this.discountApplications.find(a => a.id === data.id)
        const record = {
          status: 'pending',
          acceptedTerms: true,
          ...data
        }
        if (exists) {
          Object.assign(exists, { ...record, ...exists })
        } else {
          this.discountApplications.unshift(record)
        }
        this.persist(DB_KEYS.DISCOUNT_APPLICATIONS)
        saveMarketingHubPatchToFirebase({ discountAppsById: { [record.id]: record } }).catch(() => {})
        notifyIncomingAdminItem('discount_application', record, { allowStale: true })
        return { success: true, kind, record: exists || record, alreadyExists: Boolean(exists), targetTab: 'marketing', targetSubTab: 'discount_users' }
      }

      if (kind === 'support_ticket') {
        if (!Array.isArray(this.supportTickets)) this.supportTickets = []
        const exists = this.supportTickets.find(t => t.id === data.id)
        const record = {
          status: 'Pendiente',
          adminReply: '',
          ...data
        }
        if (exists) {
          Object.assign(exists, { ...record, ...exists })
        } else {
          this.supportTickets.unshift(record)
        }
        this.persist(DB_KEYS.SUPPORT_TICKETS)
        saveSupportTicketToFirebase(record).catch(() => {})
        notifyIncomingAdminItem('support_ticket', record, { allowStale: true })
        return { success: true, kind, record: exists || record, alreadyExists: Boolean(exists), targetTab: 'orders' }
      }

      if (kind === 'order') {
        const isPhys = Boolean(data.isPhysical || data.orderType === 'physical')
        const coll = isPhys ? this.physicalOrders : this.orders
        const exists = coll.find(o => o.id === data.id || (data.clientNumber && o.clientNumber === data.clientNumber))
        const firstItem = Array.isArray(data.items) && data.items[0] ? data.items[0] : {}
        const record = {
          status: 'Pending Payment',
          clientPrice: Number(data.clientPrice || data.total || 0),
          total: Number(data.total || data.clientPrice || 0),
          platform: data.platform || firstItem.platform || firstItem.name || 'StreamePro',
          customerNumber: data.clientNumber || data.id,
          createdAt: data.createdAt || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          ...data
        }
        if (!exists) {
          coll.unshift(record)
          this.persist(isPhys ? DB_KEYS.PHYSICAL_ORDERS : DB_KEYS.ORDERS)
        }
        notifyIncomingAdminItem(isPhys ? 'physical_order' : 'order', record, { allowStale: true })
        return { success: true, kind, record: exists || record, alreadyExists: Boolean(exists), targetTab: 'orders' }
      }

      return { error: `Tipo de registro no soportado: ${kind}` }
    },

    async loadFullGamingCatalog(force = false) {
      if (this.isGamingCatalogLoaded && !force) {
        return this.gamingProducts
      }
      if (this.isLoadingGamingCatalog && _gamingCatalogPromise) {
        return _gamingCatalogPromise
      }
      this.isLoadingGamingCatalog = true
      _gamingCatalogPromise = (async () => {
        try {
          const module = await import('../assets/gamingProducts.json')
          const fullData = module.default || module
          _loadedBaseGamingData = fullData
          const bundleSig = computeBundleSignature(fullData)
          const idbSnap = await loadLiveGamingCatalogFromIdb()
          const sourceBase = (idbSnap && Array.isArray(idbSnap.products) && idbSnap.products.length > 0 && idbSnap.bundleSignature === bundleSig)
            ? idbSnap.products
            : fullData
          if (idbSnap?.scrapedAtMs && idbSnap.bundleSignature === bundleSig && !this.lastGamingScrapeTime) {
            this.lastGamingScrapeTime = new Date(idbSnap.scrapedAtMs).toISOString()
          }
          this.gamingProducts = buildMergedGamingCatalog(sourceBase)
          this.isGamingCatalogLoaded = true
          this.totalCatalogGamingCount = this.gamingProducts.length
          this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
          invalidateGamingCache()
          return this.gamingProducts
        } catch (err) {
          console.error('[adminStore.loadFullGamingCatalog] Error cargando catálogo completo:', err)
          return this.gamingProducts
        } finally {
          this.isLoadingGamingCatalog = false
          _gamingCatalogPromise = null
        }
      })()
      return _gamingCatalogPromise
    },

    async ensureGamingProductsLoaded() {
      this.ensureGamingProviderSitesLoaded()
      if (!this.isGamingCatalogLoaded) {
        await this.loadFullGamingCatalog()
      }
      if (!this.gamingCategories || !Array.isArray(this.gamingCategories) || this.gamingCategories.length === 0 || !this.gamingCategories.includes('PS3') || !this.gamingCategories.includes('Xbox')) {
        this.gamingCategories = (gamingCategoriesData && gamingCategoriesData.length > 0) 
          ? gamingCategoriesData 
          : [...CANONICAL_GAMING_CATEGORY_ORDER]
        this.persist(DB_KEYS.GAMING_CATEGORIES)
      }
      if (!this.gamingSubcategories || Object.keys(this.gamingSubcategories).length === 0 || !this.gamingSubcategories['PS3']) {
        this.gamingSubcategories = gamingSubcategoriesData || {}
        this.persist(DB_KEYS.GAMING_SUBCATEGORIES)
      }
    },

    rebuildGamingTaxonomyIndexes() {
      const catSet = new Set(CANONICAL_GAMING_CATEGORY_ORDER)
      const subcatsByCat = {}
      catSet.forEach(c => { subcatsByCat[c] = new Set(['Todas']) })

      ;(this.gamingProducts || []).forEach(game => {
        if (!game) return
        const tax = resolveNormalizedGamingTaxonomy(game)
        const cat = tax.category
        const sub = tax.subcategory
        if (cat && !catSet.has(cat)) {
          catSet.add(cat)
          subcatsByCat[cat] = new Set(['Todas'])
        }
        if (!sub) return
        subcatsByCat['Todas'].add(sub)
        if (cat && subcatsByCat[cat]) subcatsByCat[cat].add(sub)
        const plat = String(game.platform || '')
        if (plat.includes('PS5')) subcatsByCat['PS5']?.add(sub)
        if (plat.includes('PS4')) subcatsByCat['PS4']?.add(sub)
        if (plat.includes('PS3')) subcatsByCat['PS3']?.add(sub)
        if (plat.toLowerCase().includes('xbox')) subcatsByCat['Xbox']?.add(sub)
        if (plat.toLowerCase().includes('switch')) subcatsByCat['Nintendo Switch']?.add(sub)
        if (/\b(pc|steam)\b/i.test(plat)) subcatsByCat['PC']?.add(sub)
        if (isTopOrFeaturedBadge(game)) subcatsByCat['Lanzamientos']?.add(sub)
      })

      const formatted = {}
      for (const [k, s] of Object.entries(subcatsByCat)) {
        formatted[k] = Array.from(s)
      }
      this.gamingCategories = Array.from(catSet)
      this.gamingSubcategories = formatted
      this.persist(DB_KEYS.GAMING_CATEGORIES)
    },

    updateGamingProductsFromJson(productsList, categoriesList = null, subcategoriesMap = null) {
      if (Array.isArray(productsList) && productsList.length > 0) {
        this.gamingProducts = productsList
        this.isGamingCatalogLoaded = true
        this.totalCatalogGamingCount = productsList.length
        this._gamingCatalogVersion = (this._gamingCatalogVersion || 0) + 1
        invalidateGamingCache()
        this.persist(DB_KEYS.GAMING_PRODUCTS)

        if (categoriesList && Array.isArray(categoriesList) && categoriesList.length > 0) {
          this.gamingCategories = categoriesList
          this.persist(DB_KEYS.GAMING_CATEGORIES)
        }

        if (subcategoriesMap && typeof subcategoriesMap === 'object') {
          this.gamingSubcategories = subcategoriesMap
          this.persist(DB_KEYS.GAMING_SUBCATEGORIES)
        }
        return { success: true, count: productsList.length }
      }
      return { error: 'El archivo JSON no contiene una lista válida de videojuegos.' }
    },

    async syncGamingFromApi(onProgress = null) {
      try {
        await this.ensureGamingProductsLoaded()
        const scrapeRes = await fetchLiveGamingScrapes(this.gamingProviderSites, onProgress, this.adminSessionToken)
        if (!scrapeRes || !Array.isArray(scrapeRes.batches) || scrapeRes.batches.length === 0) {
          const blockedList = Array.isArray(scrapeRes?.sourcesBlocked) ? scrapeRes.sourcesBlocked : []
          const msg = blockedList.length > 0
            ? `Pausa preventiva activa en ${blockedList.join(', ')} (límite anti-bloqueo / timeout). Tus precios actuales siguen guardados sin modificaciones.`
            : 'No se pudo obtener respuesta en vivo de las webs proveedoras. Verifica conexión e intenta nuevamente.'
          throw new Error(msg)
        }

        const nowIso = new Date().toISOString()
        const runCountBySource = new Map()
        scrapeRes.batches.forEach(batch => {
          const k = batch?.sourceKey
          if (!k) return
          runCountBySource.set(k, (runCountBySource.get(k) || 0) + (batch.items?.length || 0))
        })
        runCountBySource.forEach((totalCount, sourceKey) => {
          const site = (this.gamingProviderSites || []).find(s => s.key === sourceKey)
          if (site) {
            site.lastScrapedAt = nowIso
            site.lastScrapedCount = totalCount
            site.updatedAt = Date.now()
          }
        })
        this.persist(DB_KEYS.GAMING_PROVIDER_SITES)

        const { updatedCatalog, stats } = mergeLiveScrapedBatchesIntoCatalog(
          this.gamingProducts,
          scrapeRes.batches,
          this.gamingProviderSites
        )

        this.gamingProducts = updatedCatalog
        this.isGamingCatalogLoaded = true
        this.totalCatalogGamingCount = updatedCatalog.length
        this.lastGamingScrapeTime = nowIso
        saveDb(DB_KEYS.GAMING_LAST_SCRAPE, this.lastGamingScrapeTime)

        const baseSig = computeBundleSignature(_loadedBaseGamingData || INITIAL_GAMING_PRODUCTS)
        await saveLiveGamingCatalogToIdb(updatedCatalog, baseSig, {
          sourcesSucceeded: scrapeRes.sourcesSucceeded,
          stats
        })
        this.rebuildGamingTaxonomyIndexes()
        this.persist(DB_KEYS.GAMING_PRODUCTS)

        return {
          success: true,
          scrapedLive: true,
          count: updatedCatalog.length,
          updatedGames: stats.updatedGames,
          priceIncreased: stats.priceIncreased,
          priceDecreased: stats.priceDecreased,
          newlyAdded: stats.newlyAdded,
          sourcesSucceeded: scrapeRes.sourcesSucceeded,
          sourcesFailed: scrapeRes.sourcesFailed,
          sourcesBlocked: scrapeRes.sourcesBlocked,
          timestamp: this.lastGamingScrapeTime
        }
      } catch (err) {
        console.warn('[syncGamingFromApi] Error durante el re-scrapeo en vivo:', err)
        return {
          success: false,
          error: err?.message || 'No se pudo conectar en vivo con los proveedores gaming'
        }
      }
    },

    async scrapeSingleGamingSite(siteKey, onProgress = null) {
      try {
        await this.ensureGamingProductsLoaded()
        this.ensureGamingProviderSitesLoaded()
        const site = (this.gamingProviderSites || []).find(s => s.key === siteKey)
        if (!site) return { success: false, error: 'Sitio proveedor no encontrado.' }
        if (!site.url && site.key === 'mayorista_txt') {
          return { success: false, error: 'Este proveedor usa Lista .TXT (cárgalo desde el gestor TXT).' }
        }

        const scrapeRes = await fetchSingleSiteScrape(site, this.adminSessionToken, onProgress)
        if (!scrapeRes || !Array.isArray(scrapeRes.batches) || scrapeRes.batches.length === 0) {
          const detail = scrapeRes?.lastErrors?.[siteKey] || 'La web no devolvió productos compatibles o bloqueó la solicitud automática.'
          return { success: false, error: detail }
        }

        const totalFetched = scrapeRes.batches.reduce((acc, b) => acc + (b.items?.length || 0), 0)
        const { updatedCatalog, stats } = mergeLiveScrapedBatchesIntoCatalog(
          this.gamingProducts,
          scrapeRes.batches,
          this.gamingProviderSites
        )

        site.lastScrapedAt = new Date().toISOString()
        site.lastScrapedCount = totalFetched
        site.updatedAt = Date.now()
        this.persist(DB_KEYS.GAMING_PROVIDER_SITES)

        this.gamingProducts = updatedCatalog
        this.isGamingCatalogLoaded = true
        this.totalCatalogGamingCount = updatedCatalog.length
        this.lastGamingScrapeTime = site.lastScrapedAt
        saveDb(DB_KEYS.GAMING_LAST_SCRAPE, this.lastGamingScrapeTime)

        const baseSig = computeBundleSignature(_loadedBaseGamingData || INITIAL_GAMING_PRODUCTS)
        await saveLiveGamingCatalogToIdb(updatedCatalog, baseSig, {
          sourcesSucceeded: [siteKey],
          stats
        })
        this.rebuildGamingTaxonomyIndexes()
        this.persist(DB_KEYS.GAMING_PRODUCTS)

        return {
          success: true,
          siteName: site.name,
          scrapedCount: totalFetched,
          updatedGames: stats.updatedGames,
          newlyAdded: stats.newlyAdded
        }
      } catch (err) {
        return { success: false, error: err?.message || 'Error al scrapear sitio' }
      }
    },

    // ==========================================
    // TARJETAS DE REGALO OFICIALES & BILLETERA CLIENTE
    // ==========================================
    calculateGiftCardDiscount(rawAmount) {
      const amount = Math.round(Number(rawAmount) || 0)
      if (amount < 20000) {
        return {
          valid: false,
          error: 'El monto mínimo para una Tarjeta de Regalo es de $20.000 ARS',
          minAmount: 20000,
          amount,
          discountPercent: 0,
          discountAmount: 0,
          priceToPay: amount
        }
      }

      let discountPercent = 5
      if (amount >= 100000) {
        discountPercent = 20
      } else if (amount >= 50000) {
        discountPercent = 15
      } else if (amount >= 30000) {
        discountPercent = 10
      } else {
        discountPercent = 5
      }

      const discountAmount = Math.round(amount * (discountPercent / 100))
      const priceToPay = Math.max(0, amount - discountAmount)

      return {
        valid: true,
        amount,
        discountPercent,
        discountAmount,
        priceToPay
      }
    },

    generateGiftCardCode() {
      const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
      let code = ''
      let isUnique = false
      let attempts = 0
      while (!isUnique && attempts < 100) {
        attempts++
        const part1 = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
        const part2 = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
        code = `GIFT-STP-${part1}-${part2}`
        const exists = (this.giftCards || []).some(c => c.code === code)
        if (!exists) isUnique = true
      }
      return code
    },

    createGiftCard({ amount, senderName, recipientName, recipientPhone, message, theme, createdBy = 'user' }) {
      const calc = this.calculateGiftCardDiscount(amount)
      if (!calc.valid) {
        return { success: false, error: calc.error }
      }

      const code = this.generateGiftCardCode()
      const now = new Date()
      const expires = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000) // 1 año de vigencia garantizada

      const newCard = {
        id: `GIFT-${Date.now().toString().slice(-6)}`,
        code,
        amount: calc.amount,
        price: calc.priceToPay,
        discountPercent: calc.discountPercent,
        discountAmount: calc.discountAmount,
        senderName: (senderName || '').trim() || 'StreamePro Oficial',
        recipientName: (recipientName || '').trim() || 'A Quien Corresponda',
        recipientPhone: (recipientPhone || '').trim(),
        message: (message || '').trim() || '¡Que disfrutes tu tarjeta de regalo oficial StreamePro!',
        theme: theme || 'neon',
        status: 'active',
        createdAt: now.toISOString(),
        expiresAt: expires.toISOString(),
        redeemedBy: null,
        redeemedAt: null,
        createdBy
      }

      if (!Array.isArray(this.giftCards)) this.giftCards = []
      this.giftCards.unshift(newCard)
      this.persist(DB_KEYS.GIFT_CARDS)

      return { success: true, card: newCard }
    },

    findGiftCard(rawCode) {
      if (!rawCode) return null
      const clean = String(rawCode).trim().toUpperCase()
      const cleanSimple = clean.replace(/[^A-Z0-9]/g, '')
      return (this.giftCards || []).find(c => {
        const cCode = String(c.code || '').trim().toUpperCase()
        return cCode === clean || cCode.replace(/[^A-Z0-9]/g, '') === cleanSimple
      }) || null
    },

    normalizeCustomerWalletKey(phoneOrId) {
      if (!phoneOrId) return ''
      const digits = String(phoneOrId).replace(/[^0-9]/g, '')
      if (digits.length >= 6) return digits.slice(-10) // Normaliza últimos 10 dígitos (soporta +549, 0, 15, etc.)
      return String(phoneOrId).trim().toLowerCase().replace(/[^a-z0-9]/g, '')
    },

    getCustomerWallet(phoneOrId) {
      const key = this.normalizeCustomerWalletKey(phoneOrId)
      if (!key) return { balance: 0, transactions: [] }
      if (!this.customerWallets) this.customerWallets = {}
      if (!this.customerWallets[key]) {
        // Verificar si el usuario registrado tiene un balance preexistente
        const regUser = (this.registeredUsers || []).find(u => 
          (u.phone && this.normalizeCustomerWalletKey(u.phone) === key) ||
          (u.clientNumber && this.normalizeCustomerWalletKey(u.clientNumber) === key)
        )
        const initialBal = Number(regUser?.walletBalance || 0)
        this.customerWallets[key] = {
          balance: initialBal,
          transactions: initialBal > 0 ? [{
            id: `TX-INIT-${Date.now().toString().slice(-4)}`,
            type: 'credit',
            amount: initialBal,
            description: 'Saldo inicial registrado en cuenta',
            date: new Date().toISOString()
          }] : []
        }
      }
      return this.customerWallets[key]
    },

    redeemGiftCard({ code, customerPhone, customerId, customerName }) {
      const card = this.findGiftCard(code)
      if (!card) {
        return { success: false, error: 'Código de Tarjeta de Regalo inválido o inexistente.' }
      }
      if (card.status === 'redeemed') {
        const dateStr = card.redeemedAt ? new Date(card.redeemedAt).toLocaleDateString('es-AR') : 'recientemente'
        return { success: false, error: `Esta tarjeta de regalo ya fue canjeada el ${dateStr}.` }
      }
      if (card.status === 'expired' || (card.expiresAt && new Date(card.expiresAt).getTime() < Date.now())) {
        card.status = 'expired'
        this.persist(DB_KEYS.GIFT_CARDS)
        return { success: false, error: 'Esta tarjeta de regalo ha expirado su vigencia.' }
      }

      const identifier = customerPhone || customerId || customerName || 'Cliente'
      const key = this.normalizeCustomerWalletKey(identifier)
      if (!key) {
        return { success: false, error: 'Se requiere WhatsApp o Identificador del cliente para acreditar el saldo.' }
      }

      // Marcar tarjeta como canjeada
      card.status = 'redeemed'
      card.redeemedBy = identifier
      card.redeemedByName = customerName || identifier
      card.redeemedAt = new Date().toISOString()

      // Acreditar saldo en billetera
      if (!this.customerWallets) this.customerWallets = {}
      if (!this.customerWallets[key]) {
        this.customerWallets[key] = { balance: 0, transactions: [] }
      }
      this.customerWallets[key].balance = (Number(this.customerWallets[key].balance) || 0) + Number(card.amount)
      if (!Array.isArray(this.customerWallets[key].transactions)) {
        this.customerWallets[key].transactions = []
      }
      this.customerWallets[key].transactions.unshift({
        id: `TX-${Date.now().toString().slice(-5)}`,
        type: 'credit',
        amount: card.amount,
        description: `Canje de Tarjeta de Regalo ${card.code} ($${card.amount.toLocaleString('es-AR')} ARS) - De: ${card.senderName}`,
        date: new Date().toISOString(),
        giftCardCode: card.code
      })

      // Sincronizar usuario registrado
      const regUser = (this.registeredUsers || []).find(u => 
        (u.phone && this.normalizeCustomerWalletKey(u.phone) === key) ||
        (u.clientNumber && this.normalizeCustomerWalletKey(u.clientNumber) === key)
      )
      if (regUser) {
        regUser.walletBalance = this.customerWallets[key].balance
        this.persist(DB_KEYS.REGISTERED_USERS)
      }

      this.persist(DB_KEYS.GIFT_CARDS)
      this.persist(DB_KEYS.CUSTOMER_WALLETS)

      return {
        success: true,
        amount: card.amount,
        newBalance: this.customerWallets[key].balance,
        card
      }
    },

    chargeCustomerWallet({ phoneOrId, amount, reason = 'Pago de compra', orderId = null }) {
      const key = this.normalizeCustomerWalletKey(phoneOrId)
      if (!key) return { success: false, error: 'Identificador de cliente no válido' }
      const wallet = this.getCustomerWallet(key)
      const chargeAmt = Math.min(Number(wallet.balance) || 0, Math.round(Number(amount) || 0))
      if (chargeAmt <= 0) return { success: false, debited: 0, remaining: Number(amount) || 0 }

      wallet.balance -= chargeAmt
      if (!Array.isArray(wallet.transactions)) wallet.transactions = []
      wallet.transactions.unshift({
        id: `TX-DEB-${Date.now().toString().slice(-5)}`,
        type: 'debit',
        amount: chargeAmt,
        description: `${reason}${orderId ? ` (#${orderId})` : ''}`,
        date: new Date().toISOString(),
        orderId
      })

      // Sincronizar en registeredUsers
      const regUser = (this.registeredUsers || []).find(u => 
        (u.phone && this.normalizeCustomerWalletKey(u.phone) === key) ||
        (u.clientNumber && this.normalizeCustomerWalletKey(u.clientNumber) === key)
      )
      if (regUser) {
        regUser.walletBalance = wallet.balance
        this.persist(DB_KEYS.REGISTERED_USERS)
      }

      this.persist(DB_KEYS.CUSTOMER_WALLETS)
      return {
        success: true,
        debited: chargeAmt,
        newBalance: wallet.balance,
        remainingOrderTotal: Math.max(0, (Number(amount) || 0) - chargeAmt)
      }
    },

    refundCustomerWallet({ phoneOrId, amount, reason = 'Reintegro / Devolución', orderId = null }) {
      const key = this.normalizeCustomerWalletKey(phoneOrId)
      if (!key) return { success: false, error: 'Identificador no válido' }
      const wallet = this.getCustomerWallet(key)
      const refAmt = Math.round(Number(amount) || 0)
      if (refAmt <= 0) return { success: false }

      wallet.balance += refAmt
      if (!Array.isArray(wallet.transactions)) wallet.transactions = []
      wallet.transactions.unshift({
        id: `TX-REF-${Date.now().toString().slice(-5)}`,
        type: 'credit',
        amount: refAmt,
        description: `${reason}${orderId ? ` (#${orderId})` : ''}`,
        date: new Date().toISOString(),
        orderId
      })

      // Sincronizar en registeredUsers
      const regUser = (this.registeredUsers || []).find(u => 
        (u.phone && this.normalizeCustomerWalletKey(u.phone) === key) ||
        (u.clientNumber && this.normalizeCustomerWalletKey(u.clientNumber) === key)
      )
      if (regUser) {
        regUser.walletBalance = wallet.balance
        this.persist(DB_KEYS.REGISTERED_USERS)
      }

      this.persist(DB_KEYS.CUSTOMER_WALLETS)
      return { success: true, refunded: refAmt, newBalance: wallet.balance }
    },

    toggleGiftCardStatus(code) {
      const card = this.findGiftCard(code)
      if (!card) return false
      if (card.status === 'redeemed') return false
      card.status = card.status === 'active' ? 'cancelled' : 'active'
      this.persist(DB_KEYS.GIFT_CARDS)
      return true
    },

    deleteGiftCard(code) {
      if (!Array.isArray(this.giftCards)) return false
      const idx = this.giftCards.findIndex(c => (c.code || '').trim().toUpperCase() === (code || '').trim().toUpperCase())
      if (idx !== -1) {
        this.giftCards.splice(idx, 1)
        this.persist(DB_KEYS.GIFT_CARDS)
        return true
      }
      return false
    }
  }
})

export const useResellerStore = defineStore('reseller', {
  state: () => {
    const savedAuth = loadDb('reseller_auth_session', null)
    return {
      activeResellerId: savedAuth?.id || null,
      isAuthenticated: Boolean(savedAuth?.isAuthenticated),
      sessionUser: savedAuth?.user || null,
      // Base de datos de clientes y suscripciones entregadas (Limpio en producción)
      clients: loadDb(DB_KEYS.CLIENTS, []),
      wallet: Number(savedAuth?.user?.balance || 0)
    }
  },
  getters: {
    totalProfit: (state) => {
      const resId = state.activeResellerId
      return state.clients
        .filter(c => c.resellerId === resId && c.resellerId !== 'DIRECT')
        .reduce((acc, c) => acc + (c.resellerProfit || 0), 0)
    },
    counts: (state) => {
      const resId = state.activeResellerId
      const myClients = state.clients.filter(c => c.resellerId === resId && c.resellerId !== 'DIRECT')
      return {
        total: myClients.length,
        activas: myClients.filter(c => c.status === 'Activa').length,
        porVencer: myClients.filter(c => c.status === 'Por Vencer').length,
        vencidas: myClients.filter(c => c.status === 'Vencida').length,
        enReemplazo: myClients.filter(c => c.status === 'En Reemplazo').length
      }
    },
    myClients: (state) => {
      const resId = state.activeResellerId
      return state.clients.filter(c => c.resellerId === resId && c.resellerId !== 'DIRECT')
    },
    myPhysicalOrders: (state) => {
      const adminStore = useAdminStore()
      return adminStore.physicalOrders.filter(o => o.resellerId === state.activeResellerId && o.resellerId !== 'DIRECT')
    },
    myPendingPhysicalOrders: (state) => {
      const adminStore = useAdminStore()
      return adminStore.physicalOrders.filter(o => o.resellerId === state.activeResellerId && o.resellerId !== 'DIRECT' && o.status === 'Pendiente')
    },
    myReceivedPhysicalOrders: (state) => {
      const adminStore = useAdminStore()
      return adminStore.physicalOrders.filter(o => o.resellerId === state.activeResellerId && o.resellerId !== 'DIRECT' && o.status === 'Recibido')
    },
    myConfirmedPhysicalOrders: (state) => {
      const adminStore = useAdminStore()
      return adminStore.physicalOrders.filter(o => o.resellerId === state.activeResellerId && o.resellerId !== 'DIRECT' && (o.status === 'Confirmado' || o.status === 'Aprobado'))
    },
    myApprovedPhysicalOrders: (state) => {
      const adminStore = useAdminStore()
      return adminStore.physicalOrders.filter(o => o.resellerId === state.activeResellerId && o.resellerId !== 'DIRECT' && (o.status === 'Confirmado' || o.status === 'Aprobado'))
    },
    myPhysicalCommissionsEarned: (state) => {
      const adminStore = useAdminStore()
      return adminStore.physicalOrders
        .filter(o => o.resellerId === state.activeResellerId && o.resellerId !== 'DIRECT' && (o.status === 'Confirmado' || o.status === 'Aprobado'))
        .reduce((sum, o) => sum + (o.commissionAmount || 0), 0)
    },
    myPackages: (state) => {
      const adminStore = useAdminStore()
      const list = adminStore.computedPackages || adminStore.packages || []
      return list.filter(p => (p.resellerId === 'ALL' || p.resellerId === state.activeResellerId) && p.active)
    },
    myCustomPackages: (state) => {
      const adminStore = useAdminStore()
      const list = adminStore.computedPackages || adminStore.packages || []
      return list.filter(p => p.resellerId === state.activeResellerId && p.resellerId !== 'DIRECT')
    },
    myStreamingOrders: (state) => {
      const adminStore = useAdminStore()
      return adminStore.orders.filter(o => o.resellerId === state.activeResellerId && o.resellerId !== 'DIRECT')
    },
    myPendingStreamingOrders: (state) => {
      const adminStore = useAdminStore()
      return adminStore.orders.filter(o => o.resellerId === state.activeResellerId && o.resellerId !== 'DIRECT' && o.status === 'Waiting Provider')
    },
    myIncomingOrdersWithReceipt: (state) => {
      const adminStore = useAdminStore()
      const streaming = adminStore.orders.filter(o => o.resellerId === state.activeResellerId && o.resellerId !== 'DIRECT' && (o.hasReceipt || o.receiptStatus === 'pending_verification'))
      const physical = adminStore.physicalOrders.filter(o => o.resellerId === state.activeResellerId && o.resellerId !== 'DIRECT' && (o.hasReceipt || o.receiptStatus === 'pending_verification'))
      return [...streaming, ...physical]
    }
  },
  actions: {
    persist() {
      saveDb(DB_KEYS.CLIENTS, this.clients)
      if (this.isAuthenticated && this.sessionUser) {
        saveDb('reseller_auth_session', {
          id: this.activeResellerId,
          isAuthenticated: true,
          user: this.sessionUser
        })
      } else {
        saveDb('reseller_auth_session', null)
      }
    },

    addDeliveredOrderToClients(order) {
      const expDate = new Date()
      expDate.setDate(expDate.getDate() + 30)

      this.clients.unshift({
        id: `C00${this.clients.length + 1}`,
        clientNumber: order.customerNumber || `CLI-${Math.floor(1000 + Math.random() * 9000)}`,
        name: order.customerName,
        phone: order.customerPhone || '+54 9 11 0000-0000',
        pin: order.pin || null,
        account: order.accountDetails?.email || 'cuenta.oficial@streampro.com',
        pass: order.accountDetails?.pass || '',
        platform: order.platform,
        resellerId: order.resellerId || this.activeResellerId,
        planName: order.planLabel || `${order.devices} Pantalla(s)`,
        clientPaid: order.clientPrice,
        resellerProfit: order.resellerProfit,
        providerCost: order.providerCost,
        status: 'Activa',
        expiry: expDate.toISOString().split('T')[0],
        devices: order.devices,
        profiles: order.accountDetails?.profiles || [],
        notes: `Entregada automáticamente desde orden ${order.id}.`
      })
      this.persist()
    },

    topUpWallet(amount, reason = 'Carga de saldo a favor / Devolución') {
      this.wallet += Number(amount)
      const adminStore = useAdminStore()
      const res = adminStore.resellers.find(r => r.id === this.activeResellerId)
      if (res) {
        res.balance = this.wallet
        if (this.sessionUser && this.sessionUser.id === res.id) {
          this.sessionUser.balance = this.wallet
        }
        adminStore.persist(DB_KEYS.RESELLERS)
        saveResellerToFirebase(res).catch(() => {})
      }
      this.persist()
    },

    reportFailureNoReward(clientId) {
      const client = this.clients.find(c => c.id === clientId)
      if (client) {
        client.status = 'En Reemplazo'
        client.notes = `Caída reportada el ${new Date().toLocaleDateString()}. En espera de solución.`
        this.persist()
      }
    },

    confirmRenewalUpdate(renewalId) {
      const adminStore = useAdminStore()
      const req = adminStore.renewalRequests.find(r => r.id === renewalId)
      if (req) {
        req.status = 'Confirmed By Reseller'
        const client = this.clients.find(c => c.id === req.clientId)
        if (client) {
          client.account = req.newCredentials.account
          client.pass = req.newCredentials.pass
          client.profiles = req.newCredentials.profiles
          client.status = 'Activa'
          const date = new Date()
          date.setDate(date.getDate() + 30)
          client.expiry = date.toISOString().split('T')[0]
          client.notes = `Renovación confirmada con nuevas credenciales el ${new Date().toLocaleDateString()}.`
          this.persist()
        }
        adminStore.persist(DB_KEYS.RENEWAL_REQUESTS)
      }
    },

    renewClient(clientId, days = 30) {
      const client = this.clients.find(c => c.id === clientId)
      if (client) {
        client.status = 'Activa'
        const date = new Date()
        date.setDate(date.getDate() + days)
        client.expiry = date.toISOString().split('T')[0]
        this.persist()
      }
    },

    updateClient(clientId, data) {
      const client = this.clients.find(c => c.id === clientId)
      if (client) {
        Object.assign(client, data)
        this.persist()
      }
    },

    deleteClient(clientId) {
      const idx = this.clients.findIndex(c => c.id === clientId)
      if (idx !== -1) {
        this.clients.splice(idx, 1)
        this.persist()
        return { success: true }
      }
      return { error: 'Cliente no encontrado' }
    },

    getAdjustedWalletPrice(cost) {
      const c = Math.max(0, Number(cost || 0))
      const availableWallet = Math.max(0, Number(this.wallet || 0))
      const walletCover = Math.min(availableWallet, c)
      const remainingToPay = Math.max(0, c - walletCover)
      const isFullyCovered = remainingToPay === 0 && c > 0
      const isPartiallyCovered = walletCover > 0 && remainingToPay > 0
      return {
        originalCost: c,
        availableWallet,
        walletCover,
        remainingToPay,
        isFullyCovered,
        isPartiallyCovered
      }
    },

    getActiveAllyConfig() {
      const adminStore = useAdminStore()
      const resRecord = (adminStore.resellers || []).find(r => r.id === this.activeResellerId)
      return resRecord?.allyConfig || this.sessionUser?.allyConfig || null
    },

    getResellerPlanPricing(platform, planKey) {
      const adminStore = useAdminStore()
      const plan = adminStore.pricingCatalog?.[platform]?.plans?.[planKey]
      if (!plan) return null
      return computeAllyStreamingPlanPricing(plan, platform, planKey, this.getActiveAllyConfig())
    },

    requestManualPurchase({
      orderType = 'single',
      packageId = null,
      platform,
      planKey,
      units,
      customerName,
      customerPhone,
      pinPreference = 'same',
      profiles = [],
      payWithWallet = false,
      usePartialWallet = false
    }) {
      const adminStore = useAdminStore()
      let orderCost = 0
      let orderPrice = 0
      let orderProfit = 0
      let orderPlatform = platform
      let orderPlanLabel = ''
      let pkgRef = null
      let allyPricingMeta = null

      if (orderType === 'package' && packageId) {
        const computedPackages = adminStore.computedPackages || adminStore.packages || []
        pkgRef = computedPackages.find(p => p.id === packageId) || (adminStore.packages || []).find(p => p.id === packageId)
        if (!pkgRef) return { error: 'Paquete o combo no encontrado' }
        orderCost = Number(pkgRef.resellerCost || pkgRef.providerCost || 0)
        orderPrice = Number(pkgRef.promoPrice || 0)
        orderProfit = Number(pkgRef.resellerProfit || 0)
        orderPlatform = 'Combo Promocional'
        orderPlanLabel = pkgRef.title || pkgRef.name || 'Combo Promocional'
      } else {
        const catalog = adminStore.pricingCatalog[platform]
        if (!catalog) return { error: 'Plataforma no válida' }
        const plan = catalog.plans[planKey]
        if (!plan) return { error: 'Plan no válido' }
        allyPricingMeta = computeAllyStreamingPlanPricing(plan, platform, planKey, this.getActiveAllyConfig())
        orderCost = allyPricingMeta.allyCost
        orderPrice = allyPricingMeta.clientPrice
        orderProfit = allyPricingMeta.allyProfit
        orderPlanLabel = plan.label
      }

      let walletDeducted = 0
      let remainingToPay = orderCost

      if (payWithWallet) {
        if (this.wallet < orderCost) {
          return { error: `Saldo insuficiente en Billetera ($${this.wallet.toLocaleString('es-AR')} ARS). Costo mayorista: $${orderCost.toLocaleString('es-AR')} ARS` }
        }
        walletDeducted = orderCost
        this.wallet -= orderCost
        remainingToPay = 0
        const curRes = adminStore.resellers.find(r => r.id === this.activeResellerId)
        if (curRes) {
          curRes.balance = this.wallet
          if (this.sessionUser && this.sessionUser.id === curRes.id) {
            this.sessionUser.balance = this.wallet
          }
          adminStore.persist(DB_KEYS.RESELLERS)
          saveResellerToFirebase(curRes).catch(() => {})
        }
      } else if (usePartialWallet && this.wallet > 0) {
        walletDeducted = Math.min(this.wallet, orderCost)
        this.wallet -= walletDeducted
        remainingToPay = orderCost - walletDeducted
        const curRes = adminStore.resellers.find(r => r.id === this.activeResellerId)
        if (curRes) {
          curRes.balance = this.wallet
          if (this.sessionUser && this.sessionUser.id === curRes.id) {
            this.sessionUser.balance = this.wallet
          }
          adminStore.persist(DB_KEYS.RESELLERS)
          saveResellerToFirebase(curRes).catch(() => {})
        }
      }

      const customerNumber = `CLI-${Math.floor(1000 + Math.random() * 9000)}`
      const orderId = `ORD-MAN-${Date.now().toString().slice(-4)}`

      const paymentMethod = walletDeducted === orderCost 
        ? 'Saldo Billetera Revendedor (100% Cubierto)' 
        : (walletDeducted > 0 
          ? `Billetera ($${walletDeducted.toLocaleString('es-AR')}) + Transferencia ($${remainingToPay.toLocaleString('es-AR')})` 
          : 'Transferencia Bancaria a Proveedor')

      const voucher = walletDeducted === orderCost 
        ? 'Debitado de Billetera Virtual (100% Cubierto)' 
        : (walletDeducted > 0 
          ? `Anticipo Billetera $${walletDeducted.toLocaleString('es-AR')} • Resto $${remainingToPay.toLocaleString('es-AR')} Pendiente` 
          : 'Pendiente Verificación Proveedor')

      const devicesCount = Number(units || (pkgRef ? (pkgRef.devices || pkgRef.services?.length || 1) : 1))

      const newOrder = {
        id: orderId,
        customerNumber,
        customerName: customerName || `Cliente de ${this.activeResellerId}`,
        customerPhone: customerPhone || OFFICIAL_PROVIDER_WHATSAPP,
        orderType: orderType || 'single',
        packageId: packageId || null,
        platform: orderPlatform,
        devices: devicesCount,
        pinPreference,
        planKey: planKey || packageId,
        planLabel: orderPlanLabel,
        providerCost: orderCost,
        resellerProfit: orderProfit,
        clientPrice: orderPrice,
        allyApplied: Boolean(allyPricingMeta?.isAlly),
        allyTier: allyPricingMeta?.isAlly ? allyPricingMeta.tierMeta?.key : 'estandar',
        allyDiscountPercent: Number(allyPricingMeta?.discountPercent || 0),
        walletDeducted,
        remainingToPay,
        resellerId: this.activeResellerId,
        resellerName: adminStore.resellers.find(r => r.id === this.activeResellerId)?.name || 'Revendedor Autorizado',
        paymentMethod,
        voucher,
        profileSelections: profiles.length > 0 ? profiles : Array.from({ length: devicesCount }, (_, i) => ({
          name: `PERFIL ${i + 1}`
        })),
        status: 'Waiting Provider',
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }

      adminStore.orders.unshift(newOrder)
      adminStore.persist(DB_KEYS.ORDERS)
      this.persist()
      return { success: true, order: newOrder }
    },

    markAlertAsRead(alertId) {
      const adminStore = useAdminStore()
      const alert = adminStore.resellerAlerts.find(a => a.id === alertId)
      if (alert) {
        alert.read = true
        adminStore.persist(DB_KEYS.RESELLER_ALERTS)
      }
    },

    dismissAlert(alertId) {
      const adminStore = useAdminStore()
      return adminStore.dismissAlert(alertId)
    },

    clearAllAlerts() {
      const adminStore = useAdminStore()
      return adminStore.clearResellerAlerts(this.activeResellerId)
    },
    clearMyIncomingStreamingOrders() {
      const adminStore = useAdminStore()
      const resId = this.activeResellerId
      if (!resId) return { error: 'Sin sesión activa' }
      const toRemove = adminStore.orders.filter(o => o.resellerId === resId)
      toRemove.forEach(o => {
        if (o.hasReceipt || o.receiptStatus) deleteReceipt(o.id).catch(() => {})
        deleteOrderFromFirebase(o.id).catch(() => {})
      })
      adminStore.orders = adminStore.orders.filter(o => o.resellerId !== resId)
      adminStore.persist(DB_KEYS.ORDERS)
      return { success: true, count: toRemove.length }
    },
    updateShopConfig(config) {
      const adminStore = useAdminStore()
      const res = adminStore.resellers.find(r => r.id === this.activeResellerId)
      if (!res) return { error: 'Distribuidor no encontrado' }

      if (!res.shopConfig) res.shopConfig = {}
      Object.assign(res.shopConfig, config)
      if (config.storeName) res.storeName = config.storeName
      if (config.slug) {
        res.shopSlug = String(config.slug).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '')
        res.shopConfig.slug = res.shopSlug
      }
      if (config.whatsapp) {
        res.contactNumber = config.whatsapp
        res.shopConfig.whatsapp = config.whatsapp
      }
      if (config.cbuAlias !== undefined) {
        res.cbuAlias = String(config.cbuAlias).trim()
        res.shopConfig.cbuAlias = res.cbuAlias
      }
      if (config.cbuNumber !== undefined) {
        res.cbuNumber = String(config.cbuNumber).trim()
        res.shopConfig.cbuNumber = res.cbuNumber
      }
      if (config.bankName !== undefined) {
        res.bankName = String(config.bankName).trim()
        res.shopConfig.bankName = res.bankName
      }
      if (config.holderName !== undefined) {
        res.holderName = String(config.holderName).trim()
        res.shopConfig.holderName = res.holderName
      }
      if (config.showPhysical !== undefined) {
        res.shopConfig.showPhysical = Boolean(config.showPhysical)
      }
      if (config.showStreaming !== undefined) {
        res.shopConfig.showStreaming = Boolean(config.showStreaming)
      }
      if (config.showCombos !== undefined) {
        res.shopConfig.showCombos = Boolean(config.showCombos)
      }
      if (config.showGaming !== undefined) {
        res.shopConfig.showGaming = Boolean(config.showGaming)
      }
      if (config.catalogMode) {
        res.shopConfig.catalogMode = config.catalogMode
      }
      if (Array.isArray(config.enabledStreamingPlatforms)) {
        res.shopConfig.enabledStreamingPlatforms = [...config.enabledStreamingPlatforms]
      }
      if (Array.isArray(config.enabledGamingPlatforms)) {
        res.shopConfig.enabledGamingPlatforms = [...config.enabledGamingPlatforms]
      }
      if (Array.isArray(config.enabledCombos)) {
        res.shopConfig.enabledCombos = [...config.enabledCombos]
      }
      if (Array.isArray(config.enabledPhysicalCategories)) {
        res.shopConfig.enabledPhysicalCategories = [...config.enabledPhysicalCategories]
      }
      if (config.mercadoPagoEnabled !== undefined) {
        res.shopConfig.mercadoPagoEnabled = Boolean(config.mercadoPagoEnabled)
      }
      if (config.mercadoPagoAccessToken !== undefined) {
        res.shopConfig.mercadoPagoAccessToken = String(config.mercadoPagoAccessToken).trim()
        res.mercadoPagoAccessToken = res.shopConfig.mercadoPagoAccessToken
      }
      if (config.mercadoPagoPublicKey !== undefined) {
        res.shopConfig.mercadoPagoPublicKey = String(config.mercadoPagoPublicKey).trim()
        res.mercadoPagoPublicKey = res.shopConfig.mercadoPagoPublicKey
      }
      adminStore.persist(DB_KEYS.RESELLERS)
      saveResellerToFirebase(res).catch(() => {})
      this.sessionUser = { ...res }
      this.persist()
      return { success: true, shopConfig: res.shopConfig, reseller: res }
    },

    updateMyBankInfo({ cbuAlias, cbuNumber, bankName, holderName }) {
      return this.updateShopConfig({ cbuAlias, cbuNumber, bankName, holderName })
    },


    async login(username, password) {
      const adminStore = useAdminStore()
      
      // 0. Sincronización forzada fresca desde localStorage para asegurar que cualquier revendedor o credencial creada/modificada esté al día
      const freshResellers = loadDb(DB_KEYS.RESELLERS, null)
      if (Array.isArray(freshResellers) && freshResellers.length > 0) {
        adminStore.resellers = freshResellers
      } else if (!adminStore.resellers || adminStore.resellers.length === 0) {
        adminStore.resellers = JSON.parse(JSON.stringify(DEFAULT_INITIAL_RESELLERS))
        adminStore.persist(DB_KEYS.RESELLERS)
      }
      
      const freshAdminAuth = loadDb(DB_KEYS.ADMIN_AUTH, null)
      if (freshAdminAuth) {
        adminStore.adminAuth = freshAdminAuth
      }

      const uRaw = (username || '').trim()
      const u = uRaw.toLowerCase()
      const cleanU = u.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s\-_]+/g, '')
      const cleanInputDigits = u.replace(/\D/g, '')
      const p = (password || '').trim()

      const lockoutBucket = `reseller_crm:${u.toLowerCase() || 'empty'}`
      const lockState = checkAuthLockout(lockoutBucket)
      if (lockState.blocked) {
        recordSecurityAuditEvent('reseller_lockout_blocked', { username: u, retryAfterSec: lockState.retryAfterSec })
        return {
          error: `Acceso bloqueado temporalmente (${Math.ceil(lockState.retryAfterSec / 60)} min) por múltiples intentos fallidos.`
        }
      }

      // 1. Acceso con Credenciales Maestras de Administrador (Verificado criptográficamente o vía Servidor)
      const adminAuthUser = (adminStore.adminAuth?.username || 'admin').trim().toLowerCase()
      const looksLikeAdminUser = (
        u === adminAuthUser ||
        u === 'admin' ||
        u === 'administrador' ||
        u === 'streampro' ||
        u === 'streamepro'
      )

      let isVerifiedAdminPass = false
      if (looksLikeAdminUser && p) {
        const masterRes = await adminStore.verifyAdminCredentials(u, p, { skipLockout: true })
        isVerifiedAdminPass = Boolean(masterRes?.success)
      }

      if (looksLikeAdminUser && isVerifiedAdminPass) {
        let masterReseller = adminStore.resellers.find(r => r.id === 'RES-01' || r.username?.toLowerCase() === 'distribuidor' || r.username?.toLowerCase() === 'admin')
        if (!masterReseller) {
          const masterHash = await hashPasswordPbkdf2(p)
          masterReseller = {
            id: 'RES-01',
            name: adminStore.adminAuth?.name || 'Distribuidor Oficial Central',
            storeName: 'StreamePro Store',
            username: 'distribuidor',
            password: '',
            passwordHash: masterHash,
            isActive: true,
            contactNumber: adminStore.adminAuth?.whatsapp || OFFICIAL_PROVIDER_WHATSAPP,
            cbuAlias: 'STREAMPRO.REVENDEDOR',
            bankName: 'Mercado Pago / Banco',
            holderName: adminStore.adminAuth?.name || 'Distribuidor StreamePro',
            cuit: '20-00000000-0',
            balance: 50000,
            walletHistory: []
          }
          adminStore.resellers.unshift(masterReseller)
          adminStore.persist(DB_KEYS.RESELLERS)
          saveResellerToFirebase(masterReseller).catch(() => {})
        }
        this.isAuthenticated = true
        this.activeResellerId = masterReseller.id
        this.sessionUser = { ...masterReseller }
        this.wallet = Number(masterReseller.balance || 50000)
        this.persist()
        return { success: true, reseller: masterReseller, isMasterAdmin: true }
      }

      // 2. Búsqueda de revendedor candidato por coincidencia flexible de identificador
      const findResellerByUser = (r) => {
        const rUser = (r.username || '').toLowerCase().trim()
        const rCleanUser = rUser.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s\-_]+/g, '')
        const rId = (r.id || '').toLowerCase().trim()
        const rCleanId = rId.replace(/[\s\-_]+/g, '')
        const rIdDigits = (r.id || '').replace(/\D/g, '')
        const rName = (r.name || '').toLowerCase().trim()
        const rCleanName = rName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s\-_]+/g, '')
        const rStore = (r.storeName || '').toLowerCase().trim()
        const rCleanStore = rStore.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s\-_]+/g, '')
        const rEmail = (r.email || '').toLowerCase().trim()
        const rPhone = (r.contactNumber || '').replace(/\D/g, '')
        const rAlias = (r.cbuAlias || '').toLowerCase().trim()

        return (
          rUser === u || 
          rCleanUser === cleanU ||
          rId === u ||
          rCleanId === cleanU ||
          (cleanInputDigits && rIdDigits && parseInt(cleanInputDigits, 10) === parseInt(rIdDigits, 10)) ||
          rName === u ||
          rCleanName === cleanU ||
          (cleanU.length >= 4 && (rCleanName.includes(cleanU) || cleanU.includes(rCleanName))) ||
          (rStore && (rStore === u || rCleanStore === cleanU)) ||
          (rEmail && rEmail === u) ||
          (rAlias && rAlias === u) ||
          (cleanInputDigits && cleanInputDigits.length >= 6 && rPhone.includes(cleanInputDigits)) ||
          ((u === 'revendedor' || u === 'distribuidor' || u === 'demo') && (rUser === 'distribuidor' || r.id === 'RES-01'))
        )
      }

      let candidate = adminStore.resellers.find(findResellerByUser)

      // Si no se encuentra en memoria local, buscar en la nube Firebase Firestore
      if (!candidate) {
        try {
          const cloudResellers = await fetchResellersFromFirebase()
          if (Array.isArray(cloudResellers) && cloudResellers.length > 0) {
            cloudResellers.forEach(cr => {
              const idx = adminStore.resellers.findIndex(r => r.id === cr.id)
              if (idx === -1) adminStore.resellers.push(cr)
              else adminStore.resellers[idx] = { ...adminStore.resellers[idx], ...cr }
            })
            adminStore.persist(DB_KEYS.RESELLERS)
            candidate = adminStore.resellers.find(findResellerByUser)
          }
        } catch (e) {
          console.warn('[Login] Error fetching cloud resellers:', e)
        }
      }

      // Si todavía no se encuentra, verificar en postulaciones aprobadas en Firestore
      if (!candidate) {
        try {
          const cloudApps = await fetchLatestResellerApplicationsFromFirebase()
          if (Array.isArray(cloudApps) && cloudApps.length > 0) {
            const matchedApp = cloudApps.find(a => {
              if (a.status !== 'approved') return false
              const aName = (a.fullName || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\s\-_]+/g, '')
              const aPhone = (a.whatsapp || '').replace(/\D/g, '')
              const aId = (a.createdResellerId || a.id || '').toLowerCase()
              const aUser = (a.createdReseller?.username || '').toLowerCase()
              return (
                aName === cleanU ||
                (cleanU.length >= 4 && (aName.includes(cleanU) || cleanU.includes(aName))) ||
                aId === u ||
                aUser === u ||
                (cleanInputDigits && cleanInputDigits.length >= 6 && aPhone.includes(cleanInputDigits))
              )
            })
            if (matchedApp) {
              candidate = adminStore.ensureResellerFromApplication(matchedApp)
            }
          }
        } catch (e) {
          console.warn('[Login] Error buscando en aplicaciones:', e)
        }
      }

      if (!candidate) {
        const fail = recordAuthFailure(lockoutBucket)
        recordSecurityAuditEvent('reseller_login_unknown_user', { username: u, attemptsRemaining: fail.attemptsRemaining })
        return { 
          error: fail.blocked
            ? 'Bloqueo de seguridad temporal (15 min) tras múltiples intentos fallidos.'
            : 'Usuario o contraseña incorrectos. Verifica tus credenciales otorgadas por Administración.'
        }
      }

      // 3. Validación criptográfica PBKDF2-SHA256 de contraseña (sin puertas traseras)
      const rHash = String(candidate.passwordHash || '').trim()
      const rLegacyPlain = String(candidate.password || '').trim()
      let isPassValid = isVerifiedAdminPass

      if (!isPassValid) {
        if (rHash) {
          isPassValid = await verifyPasswordPbkdf2(p, rHash)
        } else if (rLegacyPlain) {
          isPassValid = constantTimeEqual(p, rLegacyPlain)
          if (isPassValid) {
            candidate.passwordHash = await hashPasswordPbkdf2(p)
            candidate.password = ''
            adminStore.persist(DB_KEYS.RESELLERS)
            saveResellerToFirebase(candidate).catch(() => {})
          }
        }
      }

      if (!isPassValid) {
        const fail = recordAuthFailure(lockoutBucket)
        recordSecurityAuditEvent('reseller_login_wrong_password', { username: u, resellerId: candidate.id, attemptsRemaining: fail.attemptsRemaining })
        return { 
          error: fail.blocked
            ? 'Acceso bloqueado temporalmente (15 min) por seguridad anti-fuerza bruta.'
            : `Usuario o contraseña incorrectos. Restan ${fail.attemptsRemaining} intento(s).`
        }
      }

      if (candidate.isActive === false) {
        return { error: 'Acceso denegado: Esta cuenta de distribuidor ha sido desactivada por Administración.' }
      }

      resetAuthFailures(lockoutBucket)
      recordSecurityAuditEvent('reseller_login_ok', { resellerId: candidate.id, username: candidate.username })
      this.isAuthenticated = true
      this.activeResellerId = candidate.id
      this.sessionUser = { ...candidate }
      this.wallet = Number(candidate.balance || 0)
      this.persist()
      return { success: true, reseller: candidate }
    },

    createResellerPackage(packageData) {
      const adminStore = useAdminStore()
      return adminStore.createPackage({
        ...packageData,
        createdBy: 'reseller',
        resellerId: this.activeResellerId
      })
    },

    logout() {
      this.isAuthenticated = false
      this.activeResellerId = null
      this.sessionUser = null
      this.wallet = 0
      this.persist()
    }
  }
})
