import { defineStore } from 'pinia'
import { parseArgentinePrice } from '../utils/pricing'
import { computePromoDiscountBreakdown } from '../utils/marketing'
import { parseComboDevices, formatComboDevicesLabel, calculateCustomComboQuote } from '../services/officialCombosData'

const CART_STORAGE_KEY = 'streamepro_cart_v1'

function loadStoredCart() {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      return {
        items: Array.isArray(parsed.items) ? parsed.items : [],
        appliedCoupon: parsed.appliedCoupon || null
      }
    }
  } catch {}
  return { items: [], appliedCoupon: null }
}

function saveStoredCart(items, appliedCoupon) {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify({ items, appliedCoupon }))
  } catch {}
}

export const useCartStore = defineStore('cart', {
  state: () => {
    const initial = loadStoredCart()
    return {
      items: initial.items,
      appliedCoupon: initial.appliedCoupon,
      isDrawerOpen: false
    }
  },
  getters: {
    totalItems: (state) => {
      // Suma total de unidades
      return state.items.reduce((acc, item) => acc + ((item.units || 1) * item.quantity), 0)
    },
    subtotal: (state) => {
      // clientPrice unitario * cantidad de paquetes
      return state.items.reduce((acc, item) => acc + (item.clientPrice * item.quantity), 0)
    },
    discountPercentage(state) {
      // Aplica solo a productos digitales de streaming por volumen
      const streamingUnits = state.items
        .filter(i => i.itemType !== 'physical' && i.itemType !== 'gaming' && i.itemType !== 'package' && i.itemType !== 'giftcard')
        .reduce((acc, item) => acc + ((item.units || 1) * item.quantity), 0)
      if (streamingUnits >= 8) return 15
      if (streamingUnits >= 4) return 7
      if (streamingUnits >= 2) return 5
      return 0
    },
    volumeDiscountAmount(state) {
      const streamingSubtotal = state.items
        .filter(i => i.itemType !== 'physical' && i.itemType !== 'gaming' && i.itemType !== 'package' && i.itemType !== 'giftcard')
        .reduce((acc, item) => acc + (item.clientPrice * item.quantity), 0)
      return Math.round(streamingSubtotal * (this.discountPercentage / 100))
    },
    couponBreakdown(state) {
      const coupon = state.appliedCoupon
      if (!coupon) {
        return { totalDiscount: 0, eligibleSubtotal: 0, byCategory: {}, effectivePctByCategory: {} }
      }
      return computePromoDiscountBreakdown(coupon, state.items, {
        volumeDiscount: this.volumeDiscountAmount,
        maxCombinedPct: Number(coupon.maxCombinedDiscountPct ?? 35)
      })
    },
    couponDiscountAmount(state) {
      return Number(this.couponBreakdown?.totalDiscount || 0)
    },
    total(state) {
      const streamingSubtotal = state.items
        .filter(i => i.itemType !== 'physical' && i.itemType !== 'gaming' && i.itemType !== 'package' && i.itemType !== 'giftcard')
        .reduce((acc, item) => acc + (item.clientPrice * item.quantity), 0)
      const gamingSubtotal = state.items
        .filter(i => i.itemType === 'gaming')
        .reduce((acc, item) => acc + (item.clientPrice * item.quantity), 0)
      const packageSubtotal = state.items
        .filter(i => i.itemType === 'package')
        .reduce((acc, item) => acc + (item.clientPrice * item.quantity), 0)
      const physicalSubtotal = state.items
        .filter(i => i.itemType === 'physical')
        .reduce((acc, item) => acc + (item.clientPrice * item.quantity), 0)
      const giftcardSubtotal = state.items
        .filter(i => i.itemType === 'giftcard')
        .reduce((acc, item) => acc + (item.clientPrice * item.quantity), 0)

      const volumeDiscount = Math.round(streamingSubtotal * (this.discountPercentage / 100))
      const rawTotal = (streamingSubtotal - volumeDiscount) + gamingSubtotal + packageSubtotal + physicalSubtotal + giftcardSubtotal
      return Math.max(0, rawTotal - this.couponDiscountAmount)
    },
    hasPhysicalItems: (state) => state.items.some(i => i.itemType === 'physical'),
    hasGamingItems: (state) => state.items.some(i => i.itemType === 'gaming'),
    hasGiftCardItems: (state) => state.items.some(i => i.itemType === 'giftcard'),
    hasDigitalItems: (state) => state.items.some(i => i.itemType !== 'physical')
  },
  actions: {
    persistCart() {
      saveStoredCart(this.items, this.appliedCoupon)
    },
    applyCoupon(coupon) {
      this.appliedCoupon = coupon ? { ...coupon } : null
      this.persistCart()
    },
    removeCoupon() {
      this.appliedCoupon = null
      this.persistCart()
    },
    refreshItemPrices(adminStore) {
      if (!adminStore) return
      let changed = false
      this.items.forEach(item => {
        if (item.itemType === 'digital') {
          const plans = adminStore.pricingCatalog?.[item.platform]?.plans || {}
          const plan = plans[item.planKey]
          if (plan && plan.clientPrice && plan.clientPrice !== item.clientPrice) {
            item.clientPrice = plan.clientPrice
            item.providerCost = plan.providerCost
            item.resellerProfit = plan.resellerProfit
            changed = true
          }
        } else if (item.itemType === 'package') {
          if (item.isCustomCombo && Array.isArray(item.customSelections) && item.customSelections.length >= 2) {
            const refreshedQuote = calculateCustomComboQuote(
              item.customSelections,
              item.durationDays || 30,
              adminStore.pricingCatalog || {}
            )
            if (refreshedQuote.promoPrice && refreshedQuote.promoPrice !== item.clientPrice) {
              item.clientPrice = refreshedQuote.promoPrice
              item.providerCost = refreshedQuote.providerCost
              item.resellerProfit = refreshedQuote.resellerProfit
              changed = true
            }
          } else {
            const pkg = (adminStore.computedPackages || adminStore.packages || []).find(p => p.id === item.id)
            if (pkg) {
              const opt = item.selectedOptionId && Array.isArray(pkg.options)
                ? pkg.options.find(o => o.id === item.selectedOptionId)
                : null
              const targetPrice = opt ? opt.promoPrice : pkg.promoPrice
              const targetCost = opt ? opt.providerCost : pkg.providerCost
              const targetProfit = opt ? opt.resellerProfit : pkg.resellerProfit
              if (targetPrice && targetPrice !== item.clientPrice) {
                item.clientPrice = targetPrice
                item.providerCost = targetCost
                item.resellerProfit = targetProfit
                changed = true
              }
            }
          }
        } else if (item.itemType === 'gaming') {
          const game = (adminStore.processedGamingProducts || []).find(g => g.id === item.id || g.id === item.gameId)
          if (game) {
            const isPrim = item.licenseType === 'primary' || (item.planLabel && item.planLabel.includes('Primaria'))
            const newPvp = isPrim ? game.effectivePrimaryPrice : game.effectiveSecondaryPrice
            if (newPvp && newPvp !== item.clientPrice) {
              const pKey = (isPrim ? game.bestFulfillmentPrimary : game.bestFulfillmentSecondary) || item.providerKey || game.visibleProviderKey || 'argentinaplay'
              const pData = game.providers?.[pKey] || {}
              const nextCost = isPrim
                ? (game.actualPurchaseCostPrimary || pData.costPrimary || pData.primaryPrice || game.minCostPrimary || game.baseCostPrimary || newPvp)
                : (game.actualPurchaseCostSecondary || pData.costSecondary || pData.secondaryPrice || game.minCostSecondary || game.baseCostSecondary || newPvp)
              item.clientPrice = newPvp
              item.providerCost = nextCost
              item.resellerProfit = isPrim
                ? (game.resellerPrimaryProfit || Math.max(1000, Math.round(newPvp * 0.10)))
                : (game.resellerSecondaryProfit || Math.max(800, Math.round(newPvp * 0.10)))
              item.storeProfit = Math.max(0, newPvp - nextCost)
              item.priceFormatted = `$${newPvp.toLocaleString('es-AR')} ARS`
              changed = true
            }
          }
        }
      })
      if (changed) {
        this.persistCart()
      }
    },
    openDrawer() {
      this.isDrawerOpen = true
    },
    closeDrawer() {
      this.isDrawerOpen = false
    },
    toggleDrawer() {
      this.isDrawerOpen = !this.isDrawerOpen
    },
    addItem(product, planKey, planData, profiles = [], activationEmail = '') {
      const defaultProfiles = profiles.length > 0 ? profiles : Array.from({ length: planData.units }, (_, idx) => ({
        name: planData.type === 'perfil' 
          ? `PERFIL ${idx + 1} - ${product.platform.toUpperCase()}`
          : `DISPOSITIVO ${idx + 1} - ${product.platform.toUpperCase()}`
      }))

      // Comprobar si ya existe un item idéntico (mismo producto digital, plan y correo de activación)
      const existingItem = this.items.find(i =>
        i.itemType === 'digital' &&
        i.id === product.id &&
        i.planKey === planKey &&
        (i.activationEmail || '') === (activationEmail || '')
      )

      if (existingItem) {
        existingItem.quantity++
        if (profiles.length > 0) {
          existingItem.profiles = [...(existingItem.profiles || []), ...profiles]
        }
      } else {
        this.items.push({ 
          id: product.id,
          name: product.name,
          platform: product.platform,
          category: product.category,
          planKey: planKey,
          planLabel: planData.label,
          units: planData.units,
          planType: planData.type,
          clientPrice: planData.clientPrice,
          providerCost: planData.providerCost,
          resellerProfit: planData.resellerProfit,
          profiles: defaultProfiles,
          activationEmail: activationEmail || '',
          quantity: 1,
          itemType: 'digital'
        })
      }
      this.persistCart()
    },
    // AGREGAR PRODUCTO FÍSICO DEL CATÁLOGO (revende.com.ar con soporte de SKU y variantes)
    addPhysicalItem(product, quantity = 1, selectedVariant = null) {
      const variantId = selectedVariant ? selectedVariant.id : null
      const variantName = selectedVariant ? selectedVariant.name : ''
      const sku = selectedVariant?.sku || product.sku || ''
      const priceNumeric = selectedVariant?.price || product.priceNumeric || parseArgentinePrice(product.price)
      const priceFormatted = selectedVariant?.priceFormatted || product.price
      const image = selectedVariant?.image || product.image
      const originalPrice = selectedVariant?.comparePrice || product.originalPriceNumeric || null

      const cartItemKey = variantId ? `phys_${product.id}_${variantId}` : `phys_${product.id}`
      const existingItem = this.items.find(i => 
        (i.cartItemKey === cartItemKey || (!i.cartItemKey && i.id === product.id && !variantId)) && 
        i.itemType === 'physical'
      )

      if (existingItem) {
        existingItem.quantity += quantity
      } else {
        this.items.push({
          cartItemKey,
          id: product.id,
          name: variantName && variantName !== 'Variante 1' ? `${product.name} (${variantName})` : product.name,
          baseName: product.name,
          platform: 'Producto Físico',
          category: product.category || 'Catálogo Físico',
          planKey: 'fisico_unitario',
          planLabel: variantName && variantName !== 'Variante 1' ? `Variante: ${variantName}` : 'Producto Físico',
          units: 1,
          clientPrice: priceNumeric,
          originalPrice: originalPrice,
          image: image,
          priceFormatted: priceFormatted,
          sku: sku,
          variantId: variantId,
          variantName: variantName,
          stock: selectedVariant?.stock ?? product.stock ?? 20,
          quantity: quantity,
          itemType: 'physical'
        })
      }
      this.persistCart()
    },
    // AGREGAR PAQUETE / COMBO PROMOCIONAL (CON SOPORTE DE OPCIONES / VARIANTES Y COMBOS A MEDIDA)
    addPackageItem(pkg, selectedOption = null) {
      const resolvedOption = selectedOption && (selectedOption.id || selectedOption.label)
        ? selectedOption
        : null
      const optionId = resolvedOption ? String(resolvedOption.id || '') : ''
      const cartItemKey = optionId ? `pkg_${pkg.id}_${optionId}` : `pkg_${pkg.id}`

      const existing = this.items.find(i =>
        (i.cartItemKey ? i.cartItemKey === cartItemKey : (!optionId && i.id === pkg.id)) &&
        i.itemType === 'package'
      )
      if (existing) {
        existing.quantity++
      } else {
        const effectiveServices = (Array.isArray(resolvedOption?.services) && resolvedOption.services.length > 0)
          ? resolvedOption.services
          : (pkg.services || [])
        const deviceCount = resolvedOption
          ? Math.max(1, parseInt(resolvedOption.devices || pkg.devices || '1', 10) || 1)
          : parseComboDevices(pkg)
        const durationDays = String(resolvedOption?.durationDays || pkg.durationDays || '30')
        const devicesLabel = formatComboDevicesLabel(deviceCount)
        const allProfiles = effectiveServices.flatMap(s =>
          s.itemKind === 'gaming'
            ? [{ name: `JUEGO · ${s.platform} (${s.planLabel || 'Digital'})` }]
            : Array.from({ length: s.units || 1 }, (_, idx) => ({
                name: `PERFIL ${idx + 1} - ${s.platform}`
              }))
        )
        const optionSuffix = resolvedOption ? ` · ${resolvedOption.label}` : ''
        const clientPrice = Number(resolvedOption?.promoPrice ?? pkg.promoPrice ?? 0)
        const providerCost = Number(resolvedOption?.providerCost ?? pkg.providerCost ?? 0)
        const resellerProfit = Number(resolvedOption?.resellerProfit ?? pkg.resellerProfit ?? 0)

        this.items.push({
          cartItemKey,
          id: pkg.id,
          name: `${pkg.title}${optionSuffix}`,
          baseTitle: pkg.title,
          selectedOptionId: optionId,
          selectedOptionLabel: resolvedOption?.label || '',
          isCustomCombo: Boolean(pkg.isCustomCombo),
          customSelections: Array.isArray(pkg.customSelections) ? pkg.customSelections : undefined,
          durationDays,
          platform: effectiveServices.map(s => s.platform).join(' + '),
          category: pkg.isCustomCombo ? 'Combo a Medida' : 'Combo Especial',
          planKey: optionId ? `combo_${optionId}` : 'combo_bundle',
          planLabel: `${effectiveServices.map(s => s.platform).join(' + ')} · ${devicesLabel} · ${durationDays} Días${resolvedOption ? ` (${resolvedOption.label})` : ''}`,
          devices: deviceCount,
          devicesLabel: devicesLabel,
          units: deviceCount,
          clientPrice,
          providerCost,
          resellerProfit,
          profiles: allProfiles,
          quantity: 1,
          itemType: 'package',
          packageDetails: pkg
        })
      }
      this.persistCart()
    },
    // AGREGAR VIDEOJUEGO DIGITAL (PS4 / PS5 - Primaria o Secundaria con Mayor Precio)
    addGamingItem(game, licenseType = 'primary', quantity = 1, consoleVariant = null) {
      const platLower = String(game.platform || '').toLowerCase()
      const isSingleMode = platLower.includes('pc') || platLower.includes('steam') || platLower.includes('ps3')
      const resolvedLicense = isSingleMode ? 'primary' : licenseType
      const isPrimary = resolvedLicense === 'primary'
      const effectivePrice = isPrimary ? (game.effectivePrimaryPrice || 25000) : (game.effectiveSecondaryPrice || 12000)
      const priceLeaderKey = 'streamepro'
      const priceLeaderName = 'StreamePro'
      // Proveedor conveniente interno para el Admin, manteniendo la fachada pública como PlayStation Store Oficial
      const assignedProviderKey = (isPrimary ? game.bestFulfillmentPrimary : game.bestFulfillmentSecondary) || game.visibleProviderKey || 'argentinaplay'
      const assignedProviderInternalName = (isPrimary ? game.bestFulfillmentPrimaryName : game.bestFulfillmentSecondaryName) || ''
      const assignedProviderName = 'PlayStation Store Oficial'
      
      const providerData = game.providers?.[assignedProviderKey] || {}
      const providerCost = isPrimary
        ? (game.actualPurchaseCostPrimary || providerData.costPrimary || providerData.primaryPrice || game.minCostPrimary || game.baseCostPrimary || effectivePrice)
        : (game.actualPurchaseCostSecondary || providerData.costSecondary || providerData.secondaryPrice || game.minCostSecondary || game.baseCostSecondary || effectivePrice)

      const chosenPlatform = consoleVariant || game.platform || 'PS5'
      const cartItemKey = `gaming_${game.id}_${resolvedLicense}_${chosenPlatform}`
      const existingItem = this.items.find(i => i.cartItemKey === cartItemKey)

      if (existingItem) {
        existingItem.quantity += quantity
      } else {
        this.items.push({
          cartItemKey,
          id: game.id,
          gameId: game.id,
          name: `${game.title} (${chosenPlatform})`,
          baseName: game.title,
          title: game.title,
          platform: chosenPlatform,
          category: 'Videojuegos Digitales',
          planKey: `gaming_${resolvedLicense}`,
          planLabel: isSingleMode
            ? `🔑 Edición Digital Oficial (${game.platform})`
            : (isPrimary 
                ? '⭐️ Cuenta Primaria (Juegas con tu usuario personal)' 
                : '⚡️ Cuenta Secundaria (Juegas con usuario provisto)'),
          licenseType: resolvedLicense,
          licenseLabel: isSingleMode ? 'Licencia Digital Oficial' : (isPrimary ? 'Cuenta Primaria' : 'Cuenta Secundaria'),
          units: 1,
          clientPrice: effectivePrice,
          originalPrice: Math.round(effectivePrice * 1.25),
          providerCost: providerCost,
          resellerProfit: isPrimary 
            ? (game.resellerPrimaryProfit || Math.max(1000, Math.round(effectivePrice * 0.10))) 
            : (game.resellerSecondaryProfit || Math.max(800, Math.round(effectivePrice * 0.10))),
          storeProfit: Math.max(0, effectivePrice - providerCost),
          image: game.image,
          priceFormatted: `$${effectivePrice.toLocaleString()} ARS`,
          providerKey: assignedProviderKey,
          providerName: assignedProviderName,
          fulfillmentProviderName: assignedProviderInternalName || providerData.providerName || '',
          priceLeaderKey: priceLeaderKey,
          priceLeaderName: 'PlayStation Store Oficial',
          providerUrl: providerData.providerUrl || '',
          quantity: quantity,
          itemType: 'gaming'
        })
      }
      this.persistCart()
    },
    // AGREGAR TARJETA DE REGALO DIGITAL (GIFT CARD)
    addGiftCardItem(giftCardPayload = {}) {
      const amount = Math.round(Number(giftCardPayload.amount || giftCardPayload.clientPrice || 0))
      if (amount <= 0) return null
      const cardCode = String(giftCardPayload.code || giftCardPayload.id || `GC-${Date.now().toString(36).toUpperCase()}`).trim()
      const priceToPay = Math.round(Number(giftCardPayload.clientPrice ?? giftCardPayload.priceToPay ?? amount))
      const existing = this.items.find(i => i.itemType === 'giftcard' && i.id === cardCode)
      if (existing) {
        existing.quantity++
      } else {
        this.items.push({
          cartItemKey: `gift_${cardCode}`,
          id: cardCode,
          name: giftCardPayload.name || `Gift Card StreamePro $${amount.toLocaleString('es-AR')}`,
          platform: 'Gift Card',
          category: 'Tarjetas de Regalo',
          planKey: 'giftcard_code',
          planLabel: giftCardPayload.planLabel || `Vale digital por $${amount.toLocaleString('es-AR')}`,
          units: 1,
          clientPrice: priceToPay,
          amountValue: amount,
          discountPercent: Number(giftCardPayload.discountPercent || 0),
          recipientName: giftCardPayload.recipientName || '',
          recipientEmail: giftCardPayload.recipientEmail || '',
          message: giftCardPayload.message || '',
          pendingGiftCardDraft: giftCardPayload.pendingGiftCardDraft || null,
          quantity: 1,
          itemType: 'giftcard'
        })
      }
      this.persistCart()
      return cardCode
    },
    updateItemQuantity(index, delta) {
      const target = this.items[index]
      if (!target) return
      const nextQty = target.quantity + delta
      if (nextQty <= 0) {
        this.removeItem(index)
        return
      }
      if (delta > 0 && target.itemType === 'physical' && Number(target.stock) > 0 && nextQty > Number(target.stock)) {
        return
      }
      target.quantity = nextQty
      this.persistCart()
    },
    removeItem(index) {
      this.items.splice(index, 1)
      this.persistCart()
    },
    clearCart() {
      this.items = []
      this.appliedCoupon = null
      this.persistCart()
    }
  }
})
