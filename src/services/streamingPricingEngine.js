/**
 * Motor Centralizado de Precios Oficiales Argentina (con Impuestos Digitales),
 * Cálculo Automático de Precio Plataforma con Ahorro Visible,
 * y Programa de Aliados de Revendedores para Cuentas Streaming.
 *
 * Compatible con Browser (Vite/Vue) y Node Serverless (api/services.js).
 */

export const AR_TAX_PROFILES = Object.freeze({
  EXTERIOR_53: {
    key: 'EXTERIOR_53',
    rate: 0.53, // 21% IVA + 30% Percepción Ganancias + ~2% IIBB provincial
    label: '+53% Imp. AR (IVA 21% + Perc. 32%)'
  },
  IVA_PERC_30: {
    key: 'IVA_PERC_30',
    rate: 0.30, // Lista ya incluye IVA, suma 30% Percepción Ganancias
    label: '+30% Percepción Ganancias AR'
  },
  LOCAL_FINAL: {
    key: 'LOCAL_FINAL',
    rate: 0, // Facturación local en ARS con IVA ya incluido en tarifa publicada
    label: 'Precio Final Local AR (c/ IVA inc.)'
  }
})

/**
 * Niveles del Programa de Aliados de Revendedores Exclusivo para Streaming.
 * Cada nivel adapta automáticamente el costo mayorista de las cuentas Streaming
 * sin modificar tiendas físicas ni gaming tradicional.
 */
export const ALLY_RESELLER_TIERS = Object.freeze({
  estandar: {
    key: 'estandar',
    name: 'Distribuidor Estándar',
    shortBadge: 'Estándar',
    discountPercent: 0,
    badgeClass: 'bg-slate-800 text-slate-300 border-slate-700',
    description: 'Lista mayorista estándar del catálogo.'
  },
  plata: {
    key: 'plata',
    name: 'Aliado Streaming Plata',
    shortBadge: '🤝 Aliado Plata (-10%)',
    discountPercent: 10,
    badgeClass: 'bg-slate-200/15 text-slate-200 border-slate-300/40',
    description: '10% de bonificación automática sobre costo mayorista en todas las plataformas Streaming.'
  },
  oro: {
    key: 'oro',
    name: 'Aliado Streaming Oro',
    shortBadge: '🥇 Aliado Oro (-16%)',
    discountPercent: 16,
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-400/50',
    description: '16% de bonificación mayorista adaptada en suscripciones Streaming + prioridad de despacho.'
  },
  vip: {
    key: 'vip',
    name: 'Aliado Streaming VIP',
    shortBadge: '💎 Aliado VIP (-22%)',
    discountPercent: 22,
    badgeClass: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/50',
    description: 'Máxima escala mayorista (-22% en costos Streaming) y tarifas personalizadas por plataforma.'
  }
})

/**
 * Tarifas Oficiales Reales de Suscripción en Argentina (Base + Impuestos).
 * Refleja planes de referencia mensuales en ARS (IVA 21% + Perc. Ganancias 30% + IIBB 2% ≈ 53%
 * para plataformas facturadas en USD/exterior, o tarifa final AR cuando facturan localmente).
 */
export const OFFICIAL_AR_STREAMING_PRICES = Object.freeze({
  Netflix: {
    officialPlanName: 'Netflix Estándar / Premium 4K AR',
    baseListPrice: 14999,
    fullPlanBaseListPrice: 19999,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 55
  },
  'Netflix Perfil Extra': {
    officialPlanName: 'Netflix Estándar + Miembro Extra AR',
    baseListPrice: 14999,
    fullPlanBaseListPrice: 19999,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 55
  },
  Max: {
    officialPlanName: 'Max Platino 4K Oficial AR',
    baseListPrice: 11490,
    fullPlanBaseListPrice: 11490,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 60
  },
  'Disney+': {
    officialPlanName: 'Disney+ Premium c/ ESPN Oficial AR',
    baseListPrice: 19999,
    fullPlanBaseListPrice: 19999,
    taxRate: 0,
    taxLabel: AR_TAX_PROFILES.LOCAL_FINAL.label,
    defaultTargetDiscountPct: 60
  },
  'Disney+ (Copia)': {
    officialPlanName: 'Disney+ Estándar Oficial AR',
    baseListPrice: 12999,
    fullPlanBaseListPrice: 19999,
    taxRate: 0,
    taxLabel: AR_TAX_PROFILES.LOCAL_FINAL.label,
    defaultTargetDiscountPct: 65
  },
  'Prime Video': {
    officialPlanName: 'Amazon Prime Video Oficial AR',
    baseListPrice: 7999,
    fullPlanBaseListPrice: 7999,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 62
  },
  Spotify: {
    officialPlanName: 'Spotify Premium Oficial AR',
    baseListPrice: 4499,
    fullPlanBaseListPrice: 7599,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 40
  },
  'YouTube Premium': {
    officialPlanName: 'YouTube Premium + Music Oficial AR',
    baseListPrice: 3699,
    fullPlanBaseListPrice: 7399,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 35
  },
  'Paramount+': {
    officialPlanName: 'Paramount+ Premium Oficial AR',
    baseListPrice: 7769,
    fullPlanBaseListPrice: 7769,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 55
  },
  Crunchyroll: {
    officialPlanName: 'Crunchyroll Mega Fan Oficial AR',
    baseListPrice: 6099,
    fullPlanBaseListPrice: 6099,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 55
  },
  'Canva Pro': {
    officialPlanName: 'Canva Pro Individual Oficial AR',
    baseListPrice: 8500,
    fullPlanBaseListPrice: 8500,
    taxRate: 0.30,
    taxLabel: AR_TAX_PROFILES.IVA_PERC_30.label,
    defaultTargetDiscountPct: 50
  },
  'ChatGPT Plus': {
    officialPlanName: 'ChatGPT Plus (USD 20/mes c/ Imp. AR)',
    baseListPrice: 29000,
    fullPlanBaseListPrice: 29000,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 75
  },
  'CapCut Pro': {
    officialPlanName: 'CapCut Pro Oficial (USD 19.99 c/ Imp. AR)',
    baseListPrice: 24900,
    fullPlanBaseListPrice: 24900,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 70
  },
  'Viki Rakuten': {
    officialPlanName: 'Viki Pass Plus Oficial AR',
    baseListPrice: 8300,
    fullPlanBaseListPrice: 8300,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 60
  },
  ViX: {
    officialPlanName: 'ViX Premium Oficial AR',
    baseListPrice: 6900,
    fullPlanBaseListPrice: 6900,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 55
  },
  IPTV: {
    officialPlanName: 'TV Cable / Streaming Deportivo Full AR',
    baseListPrice: 24900,
    fullPlanBaseListPrice: 24900,
    taxRate: 0,
    taxLabel: AR_TAX_PROFILES.LOCAL_FINAL.label,
    defaultTargetDiscountPct: 72
  },
  DramaBox: {
    officialPlanName: 'DramaBox VIP Mensual AR',
    baseListPrice: 14900,
    fullPlanBaseListPrice: 14900,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 70
  },
  FreeReels: {
    officialPlanName: 'FreeReels VIP Mensual AR',
    baseListPrice: 14900,
    fullPlanBaseListPrice: 14900,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 70
  },
  NetShort: {
    officialPlanName: 'NetShort VIP Mensual AR',
    baseListPrice: 14900,
    fullPlanBaseListPrice: 14900,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 70
  },
  ReelShort: {
    officialPlanName: 'ReelShort VIP Mensual AR',
    baseListPrice: 14900,
    fullPlanBaseListPrice: 14900,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 70
  },
  Pornhub: {
    officialPlanName: 'Pornhub Premium AR (USD 9.99 c/ Imp.)',
    baseListPrice: 12000,
    fullPlanBaseListPrice: 12000,
    taxRate: 0.53,
    taxLabel: AR_TAX_PROFILES.EXTERIOR_53.label,
    defaultTargetDiscountPct: 70
  }
})

export function roundArsPrice(value, step = 100) {
  const n = Number(value || 0)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.round(n / step) * step
}

export function detectPlanDurationMonths(planKey = '', plan = {}) {
  if (Number(plan?.durationMonths) > 0) return Number(plan.durationMonths)
  const text = `${String(planKey || '')} ${String(plan?.label || '')}`.toLowerCase()
  if (/(12\s*mes|anual|1\s*a[ñn]o|año)/i.test(text)) return 12
  if (/(6\s*mes|semestral)/i.test(text)) return 6
  if (/(3\s*mes|trimestral)/i.test(text)) return 3
  if (/(2\s*mes|bimestral)/i.test(text)) return 2
  return 1
}

function findOfficialPlatformEntry(platformKey = '') {
  if (!platformKey) return null
  if (OFFICIAL_AR_STREAMING_PRICES[platformKey]) {
    return OFFICIAL_AR_STREAMING_PRICES[platformKey]
  }
  const low = String(platformKey).toLowerCase().trim()
  const foundKey = Object.keys(OFFICIAL_AR_STREAMING_PRICES).find(k => k.toLowerCase() === low)
  return foundKey ? OFFICIAL_AR_STREAMING_PRICES[foundKey] : null
}

/**
 * Resuelve el precio real oficial en Argentina con impuestos para un plan específico.
 */
export function resolveOfficialArgentinaPlanRef(platformKey = '', planKey = '', plan = {}) {
  const entry = findOfficialPlatformEntry(platformKey)
  const units = Math.max(1, Number(plan?.units || 1))
  const durationMonths = detectPlanDurationMonths(planKey, plan)
  const isFullOrMulti = units >= 2 || String(plan?.type || '').includes('completa')

  const defaultBaseSingle = entry
    ? (isFullOrMulti && entry.fullPlanBaseListPrice ? entry.fullPlanBaseListPrice : entry.baseListPrice)
    : Math.max(5000, Math.round(Number(plan?.clientPrice || 6000) * 1.45))

  const hasCustomOfficialBase = Number(plan?.officialBasePrice) > 0
  const basePricePerMonth = hasCustomOfficialBase ? Number(plan.officialBasePrice) : defaultBaseSingle
  const effectiveTaxRate = Number.isFinite(Number(plan?.officialTaxRate)) && plan?.officialTaxRate !== undefined && plan?.officialTaxRate !== ''
    ? Math.max(0, Math.min(2, Number(plan.officialTaxRate)))
    : (entry ? entry.taxRate : 0.53)

  const officialBasePrice = Math.round(basePricePerMonth * (hasCustomOfficialBase ? 1 : durationMonths))
  const computedFinal = Math.round(officialBasePrice * (1 + effectiveTaxRate))
  const officialFinalPrice = Number(plan?.officialFinalPriceOverride) > 0
    ? Math.round(Number(plan.officialFinalPriceOverride))
    : (Number(plan?.officialFinalPrice) > 0 && plan?.isCustomOfficialPrice
      ? Math.round(Number(plan.officialFinalPrice))
      : computedFinal)

  const taxLabel = plan?.officialTaxLabel || entry?.taxLabel || (
    effectiveTaxRate === 0
      ? AR_TAX_PROFILES.LOCAL_FINAL.label
      : effectiveTaxRate === 0.30
        ? AR_TAX_PROFILES.IVA_PERC_30.label
        : `+${Math.round(effectiveTaxRate * 100)}% Imp. AR`
  )

  return {
    officialPlanName: plan?.officialPlanName || entry?.officialPlanName || `${platformKey} Oficial AR`,
    officialBasePrice,
    officialTaxRate: effectiveTaxRate,
    officialTaxRatePercent: Math.round(effectiveTaxRate * 100),
    officialTaxLabel: taxLabel,
    officialFinalPrice,
    durationMonths,
    defaultTargetDiscountPct: Number(plan?.targetDiscountPct || entry?.defaultTargetDiscountPct || 50)
  }
}

/**
 * Calcula automáticamente el precio de venta sugerido/automático de plataforma
 * garantizando:
 *   1) Piso seguro sobre el costo mayorista + ganancia mínima del revendedor.
 *   2) Descuento real respecto al Precio Oficial Argentina c/ Impuestos cuando el costo lo permite.
 */
export function computeAutoStreamingPlanPricing({
  platformKey = '',
  planKey = '',
  plan = {},
  targetDiscountPct = null
} = {}) {
  const providerCost = Math.max(0, Number(plan?.providerCost || 0))
  const currentResellerProfit = Math.max(0, Number(plan?.resellerProfit || 0))
  const currentClientPrice = Math.max(0, Number(plan?.clientPrice || 0))
  const ref = resolveOfficialArgentinaPlanRef(platformKey, planKey, plan)

  const desiredDiscountPct = Number.isFinite(Number(targetDiscountPct)) && targetDiscountPct !== null
    ? Math.max(5, Math.min(85, Number(targetDiscountPct)))
    : ref.defaultTargetDiscountPct

  const costPlusFloor = providerCost > 0
    ? providerCost + (currentResellerProfit > 0 ? currentResellerProfit : Math.max(500, roundArsPrice(providerCost * 0.25, 100)))
    : 1000

  let autoClientPrice = currentClientPrice || costPlusFloor

  if (ref.officialFinalPrice > 0) {
    const discountedTarget = roundArsPrice(ref.officialFinalPrice * (1 - desiredDiscountPct / 100), 100)
    if (discountedTarget >= costPlusFloor) {
      autoClientPrice = discountedTarget
    } else if (ref.officialFinalPrice > costPlusFloor) {
      // Mantiene al menos ahorro real debajo del precio oficial AR con impuestos sin perder margen
      const midpoint = roundArsPrice((costPlusFloor + ref.officialFinalPrice * 0.9) / 2, 100)
      autoClientPrice = Math.max(costPlusFloor, Math.min(midpoint, ref.officialFinalPrice - 200))
    } else {
      autoClientPrice = costPlusFloor
    }
  }

  const effectiveResellerProfit = Math.max(0, autoClientPrice - providerCost)
  const effectiveOfficialPrice = Math.max(ref.officialFinalPrice, autoClientPrice)
  const savingsAmount = Math.max(0, effectiveOfficialPrice - autoClientPrice)
  const savingsPercent = effectiveOfficialPrice > 0
    ? Math.max(0, Math.round((savingsAmount / effectiveOfficialPrice) * 100))
    : 0

  return {
    ...ref,
    autoClientPrice,
    autoResellerProfit: effectiveResellerProfit,
    savingsAmount,
    savingsPercent
  }
}

/**
 * Enriquece cualquier plan del catálogo con métricas de Precio Oficial AR c/ Impuestos y Ahorro,
 * sin romper el `clientPrice` actual a menos que `plan.autoPricing === true`.
 */
export function enrichStreamingPlanWithOfficialAR(plan = {}, platformKey = '', planKey = '') {
  if (!plan || typeof plan !== 'object') return plan
  const ref = resolveOfficialArgentinaPlanRef(platformKey, planKey, plan)
  const calc = computeAutoStreamingPlanPricing({ platformKey, planKey, plan })

  const activeClientPrice = plan.autoPricing === true
    ? calc.autoClientPrice
    : Math.max(0, Number(plan.clientPrice || calc.autoClientPrice || 0))

  const activeResellerProfit = plan.autoPricing === true
    ? calc.autoResellerProfit
    : Math.max(0, Number(plan.resellerProfit ?? (activeClientPrice - Number(plan.providerCost || 0))))

  // El precio oficial AR nunca debería mostrarse menor al de venta cuando ambos refieren al mismo servicio
  const displayOfficialFinalPrice = ref.officialFinalPrice > activeClientPrice
    ? ref.officialFinalPrice
    : roundArsPrice(activeClientPrice * (1 + Math.max(0.2, ref.officialTaxRate || 0.35)), 100)

  const savingsAmount = Math.max(0, displayOfficialFinalPrice - activeClientPrice)
  const savingsPercent = displayOfficialFinalPrice > 0
    ? Math.max(0, Math.round((savingsAmount / displayOfficialFinalPrice) * 100))
    : 0

  return {
    ...plan,
    clientPrice: activeClientPrice,
    resellerProfit: activeResellerProfit,
    officialPlanName: ref.officialPlanName,
    officialBasePrice: ref.officialBasePrice,
    officialTaxRate: ref.officialTaxRate,
    officialTaxRatePercent: ref.officialTaxRatePercent,
    officialTaxLabel: ref.officialTaxLabel,
    officialFinalPrice: displayOfficialFinalPrice,
    rawOfficialFinalPrice: ref.officialFinalPrice,
    autoSuggestedPrice: calc.autoClientPrice,
    savingsAmount,
    savingsPercent,
    durationMonths: ref.durationMonths
  }
}

export function enrichPricingCatalogWithOfficialAR(catalog = {}) {
  if (!catalog || typeof catalog !== 'object') return catalog
  const out = {}
  Object.keys(catalog).forEach(platKey => {
    const plat = catalog[platKey]
    if (!plat || typeof plat !== 'object') return
    const enrichedPlans = {}
    const plans = plat.plans || {}
    Object.keys(plans).forEach(pKey => {
      enrichedPlans[pKey] = enrichStreamingPlanWithOfficialAR(plans[pKey], platKey, pKey)
    })
    out[platKey] = {
      ...plat,
      plans: enrichedPlans
    }
  })
  return out
}

/**
 * Calcula el precio mayorista adaptado para un Revendedor Aliado de Cuentas Streaming.
 * Soporta niveles globales (Plata 10%, Oro 16%, VIP 22%) y overrides exactos por plataforma::planKey.
 */
export function computeAllyStreamingPlanPricing(plan = {}, platformKey = '', planKey = '', allyConfig = null) {
  const enriched = enrichStreamingPlanWithOfficialAR(plan, platformKey, planKey)
  const standardCost = Math.max(0, Number(enriched?.providerCost || 0))
  const clientPrice = Math.max(0, Number(enriched?.clientPrice || 0))
  const standardProfit = Math.max(0, Number(enriched?.resellerProfit ?? Math.max(0, clientPrice - standardCost)))

  const tierKey = String(allyConfig?.tier || 'estandar').toLowerCase()
  const tierMeta = ALLY_RESELLER_TIERS[tierKey] || ALLY_RESELLER_TIERS.estandar
  const isAlly = Boolean(allyConfig?.enabled)

  if (!isAlly) {
    return {
      isAlly: false,
      tierMeta: ALLY_RESELLER_TIERS.estandar,
      discountPercent: 0,
      standardCost,
      allyCost: standardCost,
      allySavingsVsStandard: 0,
      clientPrice,
      allyProfit: standardProfit,
      allyMarginPercent: clientPrice > 0 ? Math.round((standardProfit / clientPrice) * 100) : 0,
      isCustomAllyOverride: false,
      officialFinalPrice: enriched.officialFinalPrice,
      customerSavingsAmount: enriched.savingsAmount,
      customerSavingsPercent: enriched.savingsPercent
    }
  }

  const overrideMap = allyConfig?.platformOverrides || {}
  const compositeKey = `${platformKey}::${planKey}`
  const hasExplicitCostOverride = Number(overrideMap[compositeKey]) > 0 || Number(overrideMap[platformKey]) > 0

  let allyCost = standardCost
  let effectiveDiscountPct = 0

  if (hasExplicitCostOverride) {
    allyCost = Math.max(400, Math.round(Number(overrideMap[compositeKey] || overrideMap[platformKey])))
    effectiveDiscountPct = standardCost > 0
      ? Math.max(0, Math.round(((standardCost - allyCost) / standardCost) * 100))
      : 0
  } else {
    const customPct = Number(allyConfig?.discountPercent)
    effectiveDiscountPct = Number.isFinite(customPct) && customPct >= 0
      ? Math.min(45, Math.max(0, customPct))
      : tierMeta.discountPercent

    const rawDiscountedCost = roundArsPrice(standardCost * (1 - effectiveDiscountPct / 100), 50)
    // Piso operativo para proteger viabilidad mínima del proveedor
    const safeProviderFloor = standardCost > 0 ? Math.max(500, Math.round(standardCost * 0.65)) : 500
    allyCost = Math.min(standardCost, Math.max(safeProviderFloor, rawDiscountedCost))
  }

  const allySavingsVsStandard = Math.max(0, standardCost - allyCost)
  const allyProfit = Math.max(0, clientPrice - allyCost)
  const allyMarginPercent = clientPrice > 0 ? Math.round((allyProfit / clientPrice) * 100) : 0

  return {
    isAlly: true,
    tierMeta,
    discountPercent: effectiveDiscountPct,
    standardCost,
    allyCost,
    allySavingsVsStandard,
    clientPrice,
    allyProfit,
    allyMarginPercent,
    isCustomAllyOverride: hasExplicitCostOverride,
    officialFinalPrice: enriched.officialFinalPrice,
    customerSavingsAmount: enriched.savingsAmount,
    customerSavingsPercent: enriched.savingsPercent
  }
}
