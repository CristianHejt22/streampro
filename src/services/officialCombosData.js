// Catálogo Oficial de Combos y Promociones StreamePro
// Modelo Económico Oficial de 3 Niveles:
// 1. providerCost: (PRECIO PROVEEDOR)
// 2. resellerCost: (PRECIO CON GANANCIA PROPIA = providerCost + platformProfit)
// 3. resellerProfit: (LO QUE GANA EL REVENDEDOR = promoPrice - resellerCost)
// 4. promoPrice: (PRECIO PROMO VENTA AL CLIENTE)
// 5. originalPrice: (PRECIO REAL DE UNIDAD EN TIENDA STREAMING SUMADO)
// 6. discountPercent: (DESCUENTO DEL 15 AL 35% Y ESPECIALES DEL 45%)

export const STORE_STREAMING_UNIT_PRICES = {
  "Netflix": {
    "name": "Netflix Premium Ultra HD 4K",
    "unitPrice": 8500,
    "cost": 4300
  },
  "Netflix Perfil Extra": {
    "name": "Netflix Perfil Extra (Sin Bloqueo)",
    "unitPrice": 10000,
    "cost": 8000
  },
  "Disney+": {
    "name": "Disney+ Premium con ESPN",
    "unitPrice": 7200,
    "cost": 2000
  },
  "Prime Video": {
    "name": "Amazon Prime Video 4K",
    "unitPrice": 4200,
    "cost": 1500
  },
  "Max": {
    "name": "Max Platino Estándar",
    "unitPrice": 6000,
    "cost": 2000
  },
  "Spotify": {
    "name": "Spotify Premium Individual",
    "unitPrice": 3800,
    "cost": 1500
  },
  "ChatGPT Plus": {
    "name": "ChatGPT Plus IA",
    "unitPrice": 6500,
    "cost": 3000
  },
  "IPTV": {
    "name": "IPTV Pro",
    "unitPrice": 7000,
    "cost": 3500
  },
  "YouTube": {
    "name": "YouTube Premium & Music",
    "unitPrice": 4400,
    "cost": 1500
  },
  "YouTube Premium": {
    "name": "YouTube Premium & Music",
    "unitPrice": 4400,
    "cost": 1500
  },
  "Canva Pro": {
    "name": "Canva Pro Diseño & Productividad",
    "unitPrice": 4500,
    "cost": 2000
  },
  "Crunchyroll": {
    "name": "Crunchyroll Mega Fan",
    "unitPrice": 3800,
    "cost": 1500
  },
  "Paramount+": {
    "name": "Paramount+ Plan Estándar",
    "unitPrice": 3800,
    "cost": 1500
  },
  "Vix Premium": {
    "name": "VIX Premium Deportes & Novelas",
    "unitPrice": 3800,
    "cost": 1500
  },
  "ViX": {
    "name": "VIX Premium Deportes & Novelas",
    "unitPrice": 3800,
    "cost": 1500
  },
  "Plex": {
    "name": "Plex Servidor Multimedia VIP",
    "unitPrice": 4500,
    "cost": 1800
  },
  "Tidal": {
    "name": "Tidal HiFi Plus Audio Master",
    "unitPrice": 3500,
    "cost": 1500
  },
  "Deezer": {
    "name": "Deezer Premium Sin Límites",
    "unitPrice": 3500,
    "cost": 1500
  },
  "Duolingo": {
    "name": "Duolingo Super Idiomas",
    "unitPrice": 4000,
    "cost": 1800
  },
  "CapCut Pro": {
    "name": "CapCut Pro Edición Video",
    "unitPrice": 3500,
    "cost": 1500
  },
  "Pornhub": {
    "name": "Pornhub Premium VIP",
    "unitPrice": 4000,
    "cost": 1500
  },
  "DramaBox": {
    "name": "DramaBox VIP Short Series",
    "unitPrice": 3800,
    "cost": 1500
  },
  "FreeReels": {
    "name": "FreeReels VIP Drama",
    "unitPrice": 3800,
    "cost": 1500
  },
  "NetShort": {
    "name": "NetShort VIP Mini Series",
    "unitPrice": 3800,
    "cost": 1500
  },
  "ReelShort": {
    "name": "ReelShort VIP Series",
    "unitPrice": 3800,
    "cost": 1500
  },
  "Viki Rakuten": {
    "name": "Viki Pass Standard",
    "unitPrice": 3800,
    "cost": 1500
  },
  "Personal": {
    "name": "Línea Móvil Internet Ilimitado",
    "unitPrice": 5400,
    "cost": 2500
  }
}

export const DEFAULT_COMBO_FLYER = '/flyers/combos/combo-default.jpg'

export const OFFICIAL_COMBOS_CATALOG = [
  {
    "id": "C001",
    "sku": "C001",
    "title": "Promo Imperdible 1",
    "category": "streaming",
    "description": "Max Platino 4K, Disney+ (7 ESPN), Prime Video · 1 Dispositivo · 30 Días",
    "badge": "🔥 45% OFF ESPECIAL",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Max",
        "planLabel": "Ultra HD 4K Platino",
        "units": 1,
        "regularPrice": 8500,
        "cost": 4300
      },
      {
        "platform": "Disney+",
        "planLabel": "Premium con ESPN",
        "units": 1,
        "regularPrice": 7200,
        "cost": 2000
      },
      {
        "platform": "Prime Video",
        "planLabel": "1 Pantalla HD",
        "units": 1,
        "regularPrice": 4200,
        "cost": 1500
      }
    ],
    "logos": [
      "max.png",
      "disney_plus.png",
      "prime_video.png"
    ],
    "image": "/flyers/combos/promo-pantallas-total.png",
    "originalPrice": 19900,
    "promoPrice": 10950,
    "providerCost": 7800,
    "platformProfit": 2000,
    "resellerCost": 9800,
    "resellerProfit": 1150,
    "discountPercent": 45,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C002",
    "sku": "C002",
    "title": "Promo Imperdible 2",
    "category": "streaming",
    "description": "Disney+ 7 + ESPN, Max Estándar · 1 Dispositivo · 30 Días",
    "badge": "🔥 35% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Disney+",
        "planLabel": "Premium con ESPN",
        "units": 1,
        "regularPrice": 7200,
        "cost": 2000
      },
      {
        "platform": "Max",
        "planLabel": "Estándar HD",
        "units": 1,
        "regularPrice": 6500,
        "cost": 4500
      }
    ],
    "logos": [
      "disney_plus.png",
      "max.png"
    ],
    "image": "/flyers/combos/promo-pantallas-total.png",
    "originalPrice": 13700,
    "promoPrice": 8900,
    "providerCost": 6500,
    "platformProfit": 1500,
    "resellerCost": 8000,
    "resellerProfit": 900,
    "discountPercent": 35,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C003",
    "sku": "C003",
    "title": "El Combo Más Poderoso",
    "category": "streaming",
    "description": "Max Platino 4K, ChatGPT Plus, Prime Video · 1 Dispositivo · 30 Días",
    "badge": "🔥 45% OFF ESPECIAL",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Max",
        "planLabel": "Ultra HD 4K Platino",
        "units": 1,
        "regularPrice": 8500,
        "cost": 4300
      },
      {
        "platform": "ChatGPT Plus",
        "planLabel": "IA Premium Plus",
        "units": 1,
        "regularPrice": 6500,
        "cost": 3000
      },
      {
        "platform": "Prime Video",
        "planLabel": "1 Pantalla HD",
        "units": 1,
        "regularPrice": 4200,
        "cost": 1500
      }
    ],
    "logos": [
      "max.png",
      "chatgpt.png",
      "prime_video.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 19200,
    "promoPrice": 10550,
    "providerCost": 8800,
    "platformProfit": 1100,
    "resellerCost": 9900,
    "resellerProfit": 650,
    "discountPercent": 45,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C004",
    "sku": "C004",
    "title": "Combo del Futuro",
    "category": "streaming",
    "description": "Max Standard, Disney Standard, ChatGPT Plus · 1 Dispositivo · 30 Días",
    "badge": "🔥 35% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Max",
        "planLabel": "Estándar HD",
        "units": 1,
        "regularPrice": 6000,
        "cost": 2000
      },
      {
        "platform": "Disney+",
        "planLabel": "Estándar",
        "units": 1,
        "regularPrice": 7200,
        "cost": 2000
      },
      {
        "platform": "ChatGPT Plus",
        "planLabel": "IA Premium Plus",
        "units": 1,
        "regularPrice": 6500,
        "cost": 3000
      }
    ],
    "logos": [
      "max.png",
      "disney_plus.png",
      "chatgpt.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 19700,
    "promoPrice": 12800,
    "providerCost": 7000,
    "platformProfit": 3650,
    "resellerCost": 10650,
    "resellerProfit": 2150,
    "discountPercent": 35,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C005",
    "sku": "C005",
    "title": "Promo Bajo el Mar",
    "category": "streaming",
    "description": "Disney+ Standard, Max Standard, Prime Video · 1 Dispositivo · 30 Días",
    "badge": "🔥 35% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Disney+",
        "planLabel": "Estándar",
        "units": 1,
        "regularPrice": 7200,
        "cost": 2000
      },
      {
        "platform": "Max",
        "planLabel": "Estándar HD",
        "units": 1,
        "regularPrice": 6000,
        "cost": 2000
      },
      {
        "platform": "Prime Video",
        "planLabel": "1 Pantalla HD",
        "units": 1,
        "regularPrice": 4200,
        "cost": 1500
      }
    ],
    "logos": [
      "disney_plus.png",
      "max.png",
      "prime_video.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 17400,
    "promoPrice": 11300,
    "providerCost": 5500,
    "platformProfit": 3650,
    "resellerCost": 9150,
    "resellerProfit": 2150,
    "discountPercent": 35,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C007",
    "sku": "C007",
    "title": "Combo para Adultos",
    "category": "streaming",
    "description": "Pornhub Premium, Crunchyroll Premium, Max Standard · 1 Dispositivo · 30 Días",
    "badge": "🔥 30% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Pornhub",
        "planLabel": "VIP Premium",
        "units": 1,
        "regularPrice": 4000,
        "cost": 1500
      },
      {
        "platform": "Crunchyroll",
        "planLabel": "Mega Fan",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "Max",
        "planLabel": "Estándar HD",
        "units": 1,
        "regularPrice": 6000,
        "cost": 2000
      }
    ],
    "logos": [
      "pornhub.png",
      "crunchyroll.png",
      "max.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 13800,
    "promoPrice": 9650,
    "providerCost": 5000,
    "platformProfit": 2950,
    "resellerCost": 7950,
    "resellerProfit": 1700,
    "discountPercent": 30,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C008",
    "sku": "C008",
    "title": "Combo Épico",
    "category": "streaming",
    "description": "Prime Video, Spotify Premium, Max Standard, Internet Personal (7 días) · 1 Dispositivo · 30 Días",
    "badge": "🔥 45% OFF ESPECIAL",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Prime Video",
        "planLabel": "1 Pantalla HD",
        "units": 1,
        "regularPrice": 4200,
        "cost": 1500
      },
      {
        "platform": "Spotify",
        "planLabel": "Individual Premium",
        "units": 1,
        "regularPrice": 6500,
        "cost": 4500
      },
      {
        "platform": "Max",
        "planLabel": "Estándar HD",
        "units": 1,
        "regularPrice": 6000,
        "cost": 2000
      },
      {
        "platform": "Personal",
        "planLabel": "Internet Ilimitado (7 días)",
        "units": 1,
        "regularPrice": 5400,
        "cost": 2500
      }
    ],
    "logos": [
      "prime_video.png",
      "spotify.png",
      "max.png",
      "personal.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 22100,
    "promoPrice": 12150,
    "providerCost": 10500,
    "platformProfit": 1050,
    "resellerCost": 11550,
    "resellerProfit": 600,
    "discountPercent": 45,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C009",
    "sku": "C009",
    "title": "Promo Nivel Super Saiyajin",
    "category": "streaming",
    "description": "Spotify Premium, Crunchyroll Premium, Prime Video · 1 Dispositivo · 30 Días",
    "badge": "🔥 30% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Spotify",
        "planLabel": "Individual Premium",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "Crunchyroll",
        "planLabel": "Mega Fan",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "Prime Video",
        "planLabel": "1 Pantalla HD",
        "units": 1,
        "regularPrice": 4200,
        "cost": 1500
      }
    ],
    "logos": [
      "spotify.png",
      "crunchyroll.png",
      "prime_video.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 11800,
    "promoPrice": 8250,
    "providerCost": 4500,
    "platformProfit": 2350,
    "resellerCost": 6850,
    "resellerProfit": 1400,
    "discountPercent": 30,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C010",
    "sku": "C010",
    "title": "Promo con Poder de Gemas",
    "category": "streaming",
    "description": "Paramount+ Premium, Max Standard, Crunchyroll Premium · 1 Dispositivo · 30 Días",
    "badge": "🔥 35% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Paramount+",
        "planLabel": "Premium Oficial",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "Max",
        "planLabel": "Estándar HD",
        "units": 1,
        "regularPrice": 6000,
        "cost": 2000
      },
      {
        "platform": "Crunchyroll",
        "planLabel": "Mega Fan",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      }
    ],
    "logos": [
      "paramount_plus.png",
      "max.png",
      "crunchyroll.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 13600,
    "promoPrice": 8850,
    "providerCost": 5000,
    "platformProfit": 2450,
    "resellerCost": 7450,
    "resellerProfit": 1400,
    "discountPercent": 35,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C011",
    "sku": "C011",
    "title": "Aventura Matemática",
    "category": "streaming",
    "description": "Max Standard, Prime Video · 1 Dispositivo · 30 Días",
    "badge": "🔥 30% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Max",
        "planLabel": "Estándar HD",
        "units": 1,
        "regularPrice": 6000,
        "cost": 2000
      },
      {
        "platform": "Prime Video",
        "planLabel": "1 Pantalla HD",
        "units": 1,
        "regularPrice": 4200,
        "cost": 1500
      }
    ],
    "logos": [
      "max.png",
      "prime_video.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 10200,
    "promoPrice": 7150,
    "providerCost": 3500,
    "platformProfit": 2300,
    "resellerCost": 5800,
    "resellerProfit": 1350,
    "discountPercent": 30,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C012",
    "sku": "C012",
    "title": "Especial Dramas y Series",
    "category": "streaming",
    "description": "DramaBox, FreeReels, NetShort, ReelShort · 5 Dispositivos · 60 Días",
    "badge": "🔥 45% OFF ESPECIAL",
    "durationDays": "60",
    "devices": "5",
    "services": [
      {
        "platform": "DramaBox",
        "planLabel": "VIP Short Series",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "FreeReels",
        "planLabel": "VIP Drama",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "NetShort",
        "planLabel": "Acceso VIP",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "ReelShort",
        "planLabel": "Pase VIP",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      }
    ],
    "logos": [
      "dramabox.png",
      "freereels.png",
      "netshort.png",
      "reelshort.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 15200,
    "promoPrice": 8350,
    "providerCost": 4000,
    "platformProfit": 1500,
    "resellerCost": 5500,
    "resellerProfit": 2850,
    "discountPercent": 45,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C013",
    "sku": "C013",
    "title": "Combo Premium con Estilo",
    "category": "streaming",
    "description": "Spotify Premium, ChatGPT Plus, Canva Pro · 1 Dispositivo · 30 Días",
    "badge": "🔥 30% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Spotify",
        "planLabel": "Individual Premium",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "ChatGPT Plus",
        "planLabel": "IA Premium Plus",
        "units": 1,
        "regularPrice": 6500,
        "cost": 3000
      },
      {
        "platform": "Canva Pro",
        "planLabel": "Pro Activación",
        "units": 1,
        "regularPrice": 4500,
        "cost": 2000
      }
    ],
    "logos": [
      "spotify.png",
      "chatgpt.png",
      "canva.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 14800,
    "promoPrice": 10350,
    "providerCost": 6500,
    "platformProfit": 2450,
    "resellerCost": 8950,
    "resellerProfit": 1400,
    "discountPercent": 30,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C014",
    "sku": "C014",
    "title": "Promo Streaming Intergaláctica",
    "category": "streaming",
    "description": "Disney+ 7 ESPN, Prime Video, Max Standard · 1 Dispositivo · 30 Días",
    "badge": "🔥 35% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Disney+",
        "planLabel": "Premium con ESPN",
        "units": 1,
        "regularPrice": 7200,
        "cost": 2000
      },
      {
        "platform": "Prime Video",
        "planLabel": "1 Pantalla HD",
        "units": 1,
        "regularPrice": 4200,
        "cost": 1500
      },
      {
        "platform": "Max",
        "planLabel": "Estándar HD",
        "units": 1,
        "regularPrice": 6000,
        "cost": 2000
      }
    ],
    "logos": [
      "disney_plus.png",
      "prime_video.png",
      "max.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 17400,
    "promoPrice": 11300,
    "providerCost": 5500,
    "platformProfit": 3650,
    "resellerCost": 9150,
    "resellerProfit": 2150,
    "discountPercent": 35,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C015",
    "sku": "C015",
    "title": "Combo Aventurero",
    "category": "streaming",
    "description": "Canva Pro (6 meses), CapCut Pro (1 mes) · 1 Dispositivo · 30 Días",
    "badge": "🔥 25% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Canva Pro",
        "planLabel": "Pro 6 Meses",
        "units": 1,
        "regularPrice": 4500,
        "cost": 2000
      },
      {
        "platform": "CapCut Pro",
        "planLabel": "Pro 1 Mes",
        "units": 1,
        "regularPrice": 3500,
        "cost": 1500
      }
    ],
    "logos": [
      "canva.png",
      "capcut.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 8000,
    "promoPrice": 6000,
    "providerCost": 3500,
    "platformProfit": 1600,
    "resellerCost": 5100,
    "resellerProfit": 900,
    "discountPercent": 25,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C016",
    "sku": "C016",
    "title": "Combo Inteligente",
    "category": "streaming",
    "description": "ChatGPT Plus, Canva Pro, CapCut Pro · 1 Dispositivo · 30 Días",
    "badge": "🔥 30% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "ChatGPT Plus",
        "planLabel": "IA Premium Plus",
        "units": 1,
        "regularPrice": 6500,
        "cost": 3000
      },
      {
        "platform": "Canva Pro",
        "planLabel": "Pro Activación",
        "units": 1,
        "regularPrice": 4500,
        "cost": 2000
      },
      {
        "platform": "CapCut Pro",
        "planLabel": "Pro Edición",
        "units": 1,
        "regularPrice": 3500,
        "cost": 1500
      }
    ],
    "logos": [
      "chatgpt.png",
      "canva.png",
      "capcut.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 14500,
    "promoPrice": 10150,
    "providerCost": 6500,
    "platformProfit": 2300,
    "resellerCost": 8800,
    "resellerProfit": 1350,
    "discountPercent": 30,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C017",
    "sku": "C017",
    "title": "Combo Anime",
    "category": "streaming",
    "description": "Crunchyroll Premium, Viki Rakuten, Max Standard · 1 Dispositivo · 30 Días",
    "badge": "🔥 30% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Crunchyroll",
        "planLabel": "Mega Fan",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "Viki Rakuten",
        "planLabel": "Viki Pass Standard",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "Max",
        "planLabel": "Estándar HD",
        "units": 1,
        "regularPrice": 6000,
        "cost": 2000
      }
    ],
    "logos": [
      "crunchyroll.png",
      "viki_rakuten.png",
      "max.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 13600,
    "promoPrice": 9500,
    "providerCost": 5000,
    "platformProfit": 2850,
    "resellerCost": 7850,
    "resellerProfit": 1650,
    "discountPercent": 30,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C018",
    "sku": "C018",
    "title": "Misión Agente Secreto",
    "category": "streaming",
    "description": "Disney+ Standard, Crunchyroll Premium, Paramount+ Premium, Prime Video · 1 Dispositivo · 30 Días",
    "badge": "🔥 35% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Disney+",
        "planLabel": "Estándar",
        "units": 1,
        "regularPrice": 7200,
        "cost": 2000
      },
      {
        "platform": "Crunchyroll",
        "planLabel": "Mega Fan",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "Paramount+",
        "planLabel": "Premium Oficial",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "Prime Video",
        "planLabel": "1 Pantalla HD",
        "units": 1,
        "regularPrice": 4200,
        "cost": 1500
      }
    ],
    "logos": [
      "disney_plus.png",
      "crunchyroll.png",
      "paramount_plus.png",
      "prime_video.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 19000,
    "promoPrice": 12350,
    "providerCost": 6500,
    "platformProfit": 3700,
    "resellerCost": 10200,
    "resellerProfit": 2150,
    "discountPercent": 35,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C019",
    "sku": "C019",
    "title": "Promo Interdimensional",
    "category": "streaming",
    "description": "Disney+ Standard, Spotify Individual · 1 Dispositivo · 30 Días",
    "badge": "🔥 25% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Disney+",
        "planLabel": "Estándar",
        "units": 1,
        "regularPrice": 7200,
        "cost": 2000
      },
      {
        "platform": "Spotify",
        "planLabel": "Individual Premium",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      }
    ],
    "logos": [
      "disney_plus.png",
      "spotify.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 11000,
    "promoPrice": 8250,
    "providerCost": 3500,
    "platformProfit": 3000,
    "resellerCost": 6500,
    "resellerProfit": 1750,
    "discountPercent": 25,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C020",
    "sku": "C020",
    "title": "Promo Brutal",
    "category": "streaming",
    "description": "Max Standard, ViX Premium, Crunchyroll Premium · 1 Dispositivo · 30 Días",
    "badge": "🔥 45% OFF ESPECIAL",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Max",
        "planLabel": "Estándar HD",
        "units": 1,
        "regularPrice": 6000,
        "cost": 2000
      },
      {
        "platform": "ViX",
        "planLabel": "Premium Oficial",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "Crunchyroll",
        "planLabel": "Mega Fan",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      }
    ],
    "logos": [
      "max.png",
      "vix.png",
      "crunchyroll.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 13600,
    "promoPrice": 7500,
    "providerCost": 5000,
    "platformProfit": 1600,
    "resellerCost": 6600,
    "resellerProfit": 900,
    "discountPercent": 45,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C021",
    "sku": "C021",
    "title": "Promo EDM",
    "category": "streaming",
    "description": "YouTube Premium (5 disp), Prime Video (1 disp) · 1 Dispositivo · 30 Días",
    "badge": "🔥 30% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "YouTube",
        "planLabel": "Premium 5 Dispositivos",
        "units": 1,
        "regularPrice": 4400,
        "cost": 1500
      },
      {
        "platform": "Prime Video",
        "planLabel": "1 Pantalla HD",
        "units": 1,
        "regularPrice": 4200,
        "cost": 1500
      }
    ],
    "logos": [
      "youtube.png",
      "prime_video.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 8600,
    "promoPrice": 6000,
    "providerCost": 3000,
    "platformProfit": 1900,
    "resellerCost": 4900,
    "resellerProfit": 1100,
    "discountPercent": 30,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C022",
    "sku": "C022",
    "title": "Triple Promo",
    "category": "streaming",
    "description": "Crunchyroll Premium, Viki Rakuten, DramaBox (5 disp) · 1 Dispositivo · 30 Días",
    "badge": "🔥 30% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Crunchyroll",
        "planLabel": "Mega Fan",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "Viki Rakuten",
        "planLabel": "Viki Pass Standard",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "DramaBox",
        "planLabel": "VIP Short Series",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      }
    ],
    "logos": [
      "crunchyroll.png",
      "viki_rakuten.png",
      "dramabox.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 11400,
    "promoPrice": 8000,
    "providerCost": 4500,
    "platformProfit": 2200,
    "resellerCost": 6700,
    "resellerProfit": 1300,
    "discountPercent": 30,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C023",
    "sku": "C023",
    "title": "Promo Dúo",
    "category": "streaming",
    "description": "Spotify Individual Premium, ChatGPT Plus · 1 Dispositivo · 30 Días",
    "badge": "🔥 25% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Spotify",
        "planLabel": "Individual Premium",
        "units": 1,
        "regularPrice": 3800,
        "cost": 1500
      },
      {
        "platform": "ChatGPT Plus",
        "planLabel": "IA Premium Plus",
        "units": 1,
        "regularPrice": 6500,
        "cost": 3000
      }
    ],
    "logos": [
      "spotify.png",
      "chatgpt.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 10300,
    "promoPrice": 7750,
    "providerCost": 4500,
    "platformProfit": 2050,
    "resellerCost": 6550,
    "resellerProfit": 1200,
    "discountPercent": 25,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "C024",
    "sku": "C024",
    "title": "Promo Monstruosa",
    "category": "streaming",
    "description": "Disney+ ESPN, Prime Video, Max Standard · 1 Dispositivo · 30 Días",
    "badge": "🔥 45% OFF ESPECIAL",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Disney+",
        "planLabel": "Premium con ESPN",
        "units": 1,
        "regularPrice": 6500,
        "cost": 4500
      },
      {
        "platform": "Prime Video",
        "planLabel": "1 Pantalla HD",
        "units": 1,
        "regularPrice": 4200,
        "cost": 1500
      },
      {
        "platform": "Max",
        "planLabel": "Estándar HD",
        "units": 1,
        "regularPrice": 6000,
        "cost": 2000
      }
    ],
    "logos": [
      "disney_plus.png",
      "prime_video.png",
      "max.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 16700,
    "promoPrice": 9200,
    "providerCost": 8000,
    "platformProfit": 750,
    "resellerCost": 8750,
    "resellerProfit": 450,
    "discountPercent": 45,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "I001",
    "sku": "I001",
    "title": "Internet Ilimitado (2 Líneas)",
    "category": "internet",
    "description": "Claro Internet, Personal Internet · 1 Dispositivo · 30 Días",
    "badge": "🔥 25% OFF",
    "durationDays": "30",
    "devices": "1",
    "services": [
      {
        "platform": "Claro",
        "planLabel": "Línea Claro SSH",
        "units": 1,
        "regularPrice": 4800,
        "cost": 2000
      },
      {
        "platform": "Personal",
        "planLabel": "Línea Personal SSH",
        "units": 1,
        "regularPrice": 5400,
        "cost": 2500
      }
    ],
    "logos": [
      "claro.png",
      "personal.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 10200,
    "promoPrice": 7650,
    "providerCost": 3500,
    "platformProfit": 1350,
    "resellerCost": 4850,
    "resellerProfit": 2800,
    "discountPercent": 25,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "I002",
    "sku": "I002",
    "title": "Bender - Internet Ilimitado",
    "category": "internet",
    "description": "Línea Personal (Android) · 3 Dispositivos · 90 Días",
    "badge": "🔥 30% OFF",
    "durationDays": "90",
    "devices": "3",
    "services": [
      {
        "platform": "Personal",
        "planLabel": "Línea Personal (Android)",
        "units": 3,
        "regularPrice": 14500,
        "cost": 2500
      }
    ],
    "logos": [
      "personal.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 14500,
    "promoPrice": 10150,
    "providerCost": 5000,
    "platformProfit": 2000,
    "resellerCost": 7000,
    "resellerProfit": 3150,
    "discountPercent": 30,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "I003",
    "sku": "I003",
    "title": "Nibbler - Internet Ilimitado",
    "category": "internet",
    "description": "Línea Personal (Android) · 2 Dispositivos · 90 Días",
    "badge": "🔥 30% OFF",
    "durationDays": "90",
    "devices": "2",
    "services": [
      {
        "platform": "Personal",
        "planLabel": "Línea Personal (Android)",
        "units": 2,
        "regularPrice": 13500,
        "cost": 2500
      }
    ],
    "logos": [
      "personal.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 13500,
    "promoPrice": 9450,
    "providerCost": 4900,
    "platformProfit": 1950,
    "resellerCost": 6850,
    "resellerProfit": 2600,
    "discountPercent": 30,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "I004",
    "sku": "I004",
    "title": "Zapp - Internet Ilimitado",
    "category": "internet",
    "description": "Línea Personal (Android) · 1 Dispositivo · 90 Días",
    "badge": "🔥 25% OFF",
    "durationDays": "90",
    "devices": "1",
    "services": [
      {
        "platform": "Personal",
        "planLabel": "Línea Personal (Android)",
        "units": 1,
        "regularPrice": 8500,
        "cost": 2500
      }
    ],
    "logos": [
      "personal.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 8500,
    "promoPrice": 6400,
    "providerCost": 2900,
    "platformProfit": 1100,
    "resellerCost": 4000,
    "resellerProfit": 2400,
    "discountPercent": 25,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "I005",
    "sku": "I005",
    "title": "Zoidberg - Internet Ilimitado",
    "category": "internet",
    "description": "Línea Personal (Android) · 3 Dispositivos · 60 Días",
    "badge": "🔥 30% OFF",
    "durationDays": "60",
    "devices": "3",
    "services": [
      {
        "platform": "Personal",
        "planLabel": "Línea Personal (Android)",
        "units": 3,
        "regularPrice": 13500,
        "cost": 2500
      }
    ],
    "logos": [
      "personal.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 13500,
    "promoPrice": 9450,
    "providerCost": 4900,
    "platformProfit": 1950,
    "resellerCost": 6850,
    "resellerProfit": 2600,
    "discountPercent": 30,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "I006",
    "sku": "I006",
    "title": "Fry - Internet Ilimitado",
    "category": "internet",
    "description": "Línea Personal (Android) · 3 Dispositivos · 30 Días",
    "badge": "🔥 25% OFF",
    "durationDays": "30",
    "devices": "3",
    "services": [
      {
        "platform": "Personal",
        "planLabel": "Línea Personal (Android)",
        "units": 3,
        "regularPrice": 11500,
        "cost": 2500
      }
    ],
    "logos": [
      "personal.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 11500,
    "promoPrice": 8650,
    "providerCost": 4300,
    "platformProfit": 1700,
    "resellerCost": 6000,
    "resellerProfit": 2650,
    "discountPercent": 25,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "I007",
    "sku": "I007",
    "title": "Profesor - Internet Ilimitado",
    "category": "internet",
    "description": "Línea Personal (Android) · 2 Dispositivos · 60 Días",
    "badge": "🔥 25% OFF",
    "durationDays": "60",
    "devices": "2",
    "services": [
      {
        "platform": "Personal",
        "planLabel": "Línea Personal (Android)",
        "units": 2,
        "regularPrice": 11000,
        "cost": 2500
      }
    ],
    "logos": [
      "personal.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 11000,
    "promoPrice": 8250,
    "providerCost": 4200,
    "platformProfit": 1650,
    "resellerCost": 5850,
    "resellerProfit": 2400,
    "discountPercent": 25,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "I008",
    "sku": "I008",
    "title": "Conectate a Otro Nivel",
    "category": "internet",
    "description": "Línea Personal (Android) · 2 Dispositivos · 55 Días",
    "badge": "🔥 25% OFF",
    "durationDays": "55",
    "devices": "2",
    "services": [
      {
        "platform": "Personal",
        "planLabel": "Línea Personal (Android)",
        "units": 2,
        "regularPrice": 9800,
        "cost": 2500
      }
    ],
    "logos": [
      "personal.png"
    ],
    "image": "/flyers/combos/combo-default.jpg",
    "originalPrice": 9800,
    "promoPrice": 7350,
    "providerCost": 3600,
    "platformProfit": 1400,
    "resellerCost": 5000,
    "resellerProfit": 2350,
    "discountPercent": 25,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  },
  {
    "id": "P001",
    "sku": "P001",
    "title": "TV Digital Plus (Panel)",
    "category": "panel",
    "description": "Panel sin vencimiento, Demos 1 hora, 1 crédito=3 disp · 3 Dispositivos · Ilimitado",
    "badge": "🔥 45% OFF ESPECIAL",
    "durationDays": "Ilimitado",
    "devices": "3",
    "services": [
      {
        "platform": "Panel sin vencimiento",
        "planLabel": "Oficial",
        "units": 1,
        "regularPrice": 8000,
        "cost": 1500
      },
      {
        "platform": "Demos 1 hora",
        "planLabel": "Oficial",
        "units": 1,
        "regularPrice": 4000,
        "cost": 1500
      },
      {
        "platform": "1 crédito=3 disp",
        "planLabel": "Oficial",
        "units": 1,
        "regularPrice": 12000,
        "cost": 1500
      }
    ],
    "logos": [
      "panel_admin.png"
    ],
    "image": "/og-banner.jpg",
    "originalPrice": 24000,
    "promoPrice": 13200,
    "providerCost": 4500,
    "platformProfit": 4500,
    "resellerCost": 9000,
    "resellerProfit": 4200,
    "discountPercent": 45,
    "isManualPrice": true,
    "createdBy": "provider",
    "resellerId": "ALL",
    "active": true,
    "createdAt": "2026-11-14"
  }
]

/**
 * Extrae la cantidad de dispositivos de un combo a partir del texto o de su configuración manual.
 * Ejemplo: "Netflix Premium, Disney+ (7 ESPN), Prime Video · 1 Dispositivo · 30 Días" -> 1
 *          "Línea Personal (Android) · 2 Dispositivos · 90 Días" -> 2
 * Si fue configurado manualmente por el admin, respeta el valor manual.
 */
export function parseComboDevices(pkg) {
  if (!pkg) return 1

  // 1. Si se configuró manualmente de forma explícita
  if (pkg.isManualDevices || pkg.devicesManual) {
    const manualVal = parseInt(pkg.devices, 10)
    if (!isNaN(manualVal) && manualVal > 0) return manualVal
  }

  // 2. Extraer automáticamente si se menciona en descripción, título o notas:
  // Coincide con ej: "1 Dispositivo", "2 Dispositivos", "3 Disp", "5 Pantallas", etc.
  const text = `${pkg.title || ''} ${pkg.description || ''} ${pkg.notes || ''}`
  const match = text.match(/(\d+)\s*(?:dispositivos?|disp\.?|pantallas?)/i)
  if (match && match[1]) {
    const num = parseInt(match[1], 10)
    if (!isNaN(num) && num > 0) return num
  }

  // 3. Fallback al valor de pkg.devices si ya existe
  if (pkg.devices !== undefined && pkg.devices !== null && pkg.devices !== '') {
    const parsed = parseInt(pkg.devices, 10)
    if (!isNaN(parsed) && parsed > 0) return parsed
  }

  return 1
}

/**
 * Formatea la etiqueta de dispositivos de un combo
 * 1 -> "1 Dispositivo"
 * 2 -> "2 Dispositivos"
 */
export function formatComboDevicesLabel(devicesCount) {
  const count = Number(devicesCount) || 1
  return count === 1 ? '1 Dispositivo' : `${count} Dispositivos`
}

export function calculatePackageFromCatalog(pkg, pricingCatalog = {}) {
  if (!pkg) return pkg

  const resolvedDevices = parseComboDevices(pkg)
  const isOneDevice = resolvedDevices === 1

  const services = (pkg.services || []).map(srv => {
    if (srv && (srv.itemKind === 'gaming' || srv.gameId || srv.licenseType || String(srv.planKey || '').startsWith('gaming_'))) {
      const unitRegular = Number(srv.regularPrice || 0)
      const unitCost = Number(srv.cost || srv.providerCost || 0)
      const units = Number(srv.units || 1)
      return {
        ...srv,
        itemKind: 'gaming',
        units,
        regularPrice: unitRegular,
        cost: unitCost,
        totalRegular: unitRegular * units,
        totalCost: unitCost * units
      }
    }

    let rawPlat = (srv.platform || '').trim()
    const planLabel = (srv.planLabel || '').toLowerCase()

    // Si es Netflix pero especifica Perfil Extra, mapear al contenedor independiente de Perfil Extra
    if (rawPlat.toLowerCase() === 'netflix' && (planLabel.includes('extra') || srv.platform?.toLowerCase().includes('extra'))) {
      rawPlat = 'Netflix Perfil Extra'
    }

    const catalogKeys = Object.keys(pricingCatalog || {})
    const matchedKey = catalogKeys.find(k => k.toLowerCase() === rawPlat.toLowerCase()) || rawPlat
    const platData = pricingCatalog?.[matchedKey]
    const storeRef = STORE_STREAMING_UNIT_PRICES[matchedKey] || STORE_STREAMING_UNIT_PRICES[rawPlat]

    let unitRegular = storeRef ? storeRef.unitPrice : Number(srv.regularPrice || 0)
    let unitCost = storeRef ? storeRef.cost : Number(srv.cost || srv.providerCost || 0)

    if (platData && platData.plans) {
      let matchedPlan = null

      if (srv.planKey && platData.plans[srv.planKey]) {
        matchedPlan = platData.plans[srv.planKey]
      } else if (isOneDevice) {
        // En combos de 1 pantalla, buscar explícitamente el plan de 1 pantalla / 1 perfil
        const planEntries = Object.entries(platData.plans)
        matchedPlan = planEntries.find(([k, p]) => 
          k === '1_perfil' || k === 'perfil_extra' || k === '1_dispositivo' || k === '1_pantalla' || k === '1_cuenta' || p.units === 1
        )?.[1]
      }

      if (!matchedPlan && srv.planLabel) {
        const sLabel = srv.planLabel.toLowerCase()
        const planEntries = Object.entries(platData.plans)
        matchedPlan = planEntries.find(([_, p]) => {
          const pLabel = (p.label || '').toLowerCase()
          return pLabel.includes(sLabel) || sLabel.includes(pLabel)
        })?.[1]
      }

      if (!matchedPlan) {
        const planEntries = Object.entries(platData.plans)
        if (planEntries.length > 0) {
          matchedPlan = planEntries[0][1]
        }
      }

      if (matchedPlan) {
        if (Number(matchedPlan.clientPrice) > 0) {
          unitRegular = Number(matchedPlan.clientPrice)
        }
        if (Number(matchedPlan.providerCost) > 0) {
          unitCost = Number(matchedPlan.providerCost)
        }
      }
    }

    const units = isOneDevice ? 1 : Number(srv.units || 1)
    return {
      ...srv,
      units,
      regularPrice: unitRegular,
      cost: unitCost,
      totalRegular: unitRegular * units,
      totalCost: unitCost * units
    }
  })

  // 1. PRECIO LISTA (ANTES): Suma de precios individuales de las cuentas de streaming
  const totalRegular = services.reduce((acc, s) => acc + (s.totalRegular || s.regularPrice || 0), 0)
  const originalPrice = pkg.isManualPrice && Number(pkg.originalPrice) > 0
    ? Number(pkg.originalPrice)
    : (totalRegular > 0 ? totalRegular : Number(pkg.originalPrice || 0))

  // Descuento ofrecido (-15% al -45%)
  const discountPercent = Number(
    pkg.discountPercent || (originalPrice > pkg.promoPrice && originalPrice > 0 ? Math.round(((originalPrice - pkg.promoPrice) / originalPrice) * 100) : 35)
  )

  // PRECIO PROMO VENTA: Redondeado a los 50 pesos
  const promoPrice = pkg.isManualPrice && Number(pkg.promoPrice) > 0
    ? Number(pkg.promoPrice)
    : (originalPrice > 0 ? (Math.round((originalPrice * (1 - discountPercent / 100)) / 50) * 50) : Number(pkg.promoPrice || 0))

  // 1. PROVEEDOR (Costo Base)
  const providerCost = Number(pkg.providerCost) > 0 && pkg.isManualPrice
    ? Number(pkg.providerCost)
    : services.reduce((acc, s) => acc + (s.totalCost || s.cost || 0), 0)

  // MARGEN BRUTO PARA EQUILIBRIO
  const grossMargin = Math.max(0, promoPrice - providerCost)

  // 2. CON GANANCIA PROPIA (StreamePro) ~63% del margen para equilibrio justo (ej: $4,200 en $6,650)
  let platformProfit = Number(pkg.platformProfit || 0)
  if (!platformProfit || platformProfit === 0 || !pkg.isManualPrice) {
    platformProfit = Math.round((grossMargin * 0.63) / 50) * 50 || Math.round(grossMargin * 0.6)
  }
  const resellerCost = pkg.isManualPrice && Number(pkg.resellerCost) > 0
    ? Number(pkg.resellerCost)
    : (providerCost + platformProfit)

  // 3. GANA REVENDEDOR (promoPrice - resellerCost)
  const resellerProfit = pkg.isManualPrice && Number(pkg.resellerProfit) > 0
    ? Number(pkg.resellerProfit)
    : Math.max(0, promoPrice - resellerCost)

  // Ahorro
  const savingsAmount = Math.max(0, originalPrice - promoPrice)
  const savingsPercent = originalPrice > 0 ? Math.round((savingsAmount / originalPrice) * 100) : discountPercent

  const devicesLabel = formatComboDevicesLabel(resolvedDevices)

  const baseNormalized = {
    ...pkg,
    services,
    originalPrice,
    promoPrice,
    providerCost,
    platformProfit,
    resellerCost,
    resellerProfit,
    discountPercent: savingsPercent,
    savingsAmount,
    savingsPercent,
    devices: String(resolvedDevices),
    devicesNumber: resolvedDevices,
    devicesLabel: devicesLabel,
    badge: (pkg.badge && pkg.badge.includes('ESPECIAL')) ? `🔥 ${savingsPercent}% OFF ESPECIAL` : `🔥 ${savingsPercent}% OFF`
  }

  baseNormalized.options = normalizeComboOptions(pkg, baseNormalized)
  return baseNormalized
}

export function normalizeComboOptions(pkg, basePkg = null) {
  const rawOptions = Array.isArray(pkg?.options) ? pkg.options : []
  if (rawOptions.length === 0) return []

  const ref = basePkg || pkg || {}
  return rawOptions
    .filter(opt => opt && (opt.label || opt.promoPrice !== undefined))
    .map((opt, idx) => {
      const devicesNum = Math.max(1, parseInt(opt.devices || ref.devices || '1', 10) || 1)
      const durationStr = String(opt.durationDays || ref.durationDays || '30')
      const promoPrice = Math.max(0, Number(opt.promoPrice ?? ref.promoPrice ?? 0))
      const originalPrice = Math.max(promoPrice, Number(opt.originalPrice ?? ref.originalPrice ?? promoPrice))
      const providerCost = Math.max(0, Number(opt.providerCost ?? ref.providerCost ?? 0))
      const resellerCost = opt.resellerCost !== undefined && opt.resellerCost !== ''
        ? Math.max(providerCost, Number(opt.resellerCost || 0))
        : Math.max(providerCost, Math.round((providerCost + Math.max(0, promoPrice - providerCost) * 0.63) / 50) * 50)
      const platformProfit = Math.max(0, resellerCost - providerCost)
      const resellerProfit = opt.resellerProfit !== undefined && opt.resellerProfit !== ''
        ? Math.max(0, Number(opt.resellerProfit || 0))
        : Math.max(0, promoPrice - resellerCost)
      const discountPercent = originalPrice > promoPrice && originalPrice > 0
        ? Math.round(((originalPrice - promoPrice) / originalPrice) * 100)
        : Number(opt.discountPercent || 0)

      return {
        id: String(opt.id || `opt-${idx + 1}`),
        label: String(opt.label || `${formatComboDevicesLabel(devicesNum)} · ${durationStr} Días`).trim(),
        badge: String(opt.badge || '').trim(),
        devices: String(devicesNum),
        devicesNumber: devicesNum,
        devicesLabel: formatComboDevicesLabel(devicesNum),
        durationDays: durationStr,
        originalPrice,
        promoPrice,
        providerCost,
        platformProfit,
        resellerCost,
        resellerProfit,
        discountPercent,
        active: opt.active !== false,
        ...(Array.isArray(opt.services) && opt.services.length > 0 ? { services: opt.services } : {})
      }
    })
}

export function generateDefaultComboOptions(pkg) {
  if (!pkg) return []
  const basePromo = Math.max(1000, Number(pkg.promoPrice || 0))
  const baseOrig = Math.max(basePromo, Number(pkg.originalPrice || basePromo))
  const baseCost = Math.max(500, Number(pkg.providerCost || Math.round(basePromo * 0.55)))
  const baseResCost = Math.max(baseCost, Number(pkg.resellerCost || Math.round(baseCost + (basePromo - baseCost) * 0.63)))
  const round50 = (n) => Math.max(50, Math.round(n / 50) * 50)

  const promo2d = round50(basePromo * 1.85)
  const orig2d = round50(baseOrig * 2)
  const cost2d = round50(baseCost * 1.85)
  const resCost2d = Math.min(promo2d, round50(baseResCost * 1.85))

  const promo60d = round50(basePromo * 1.9)
  const orig60d = round50(baseOrig * 2)
  const cost60d = round50(baseCost * 1.9)
  const resCost60d = Math.min(promo60d, round50(baseResCost * 1.9))

  return normalizeComboOptions({
    ...pkg,
    options: [
      {
        id: 'opt-1d-30d',
        label: `${formatComboDevicesLabel(pkg.devices || 1)} · ${pkg.durationDays || '30'} Días`,
        badge: 'Estándar',
        devices: String(pkg.devices || '1'),
        durationDays: String(pkg.durationDays || '30'),
        promoPrice: basePromo,
        originalPrice: baseOrig,
        providerCost: baseCost,
        resellerCost: baseResCost,
        resellerProfit: Math.max(0, basePromo - baseResCost)
      },
      {
        id: 'opt-2d-30d',
        label: '2 Dispositivos · 30 Días',
        badge: 'Doble Pantalla',
        devices: '2',
        durationDays: '30',
        promoPrice: promo2d,
        originalPrice: orig2d,
        providerCost: cost2d,
        resellerCost: resCost2d,
        resellerProfit: Math.max(0, promo2d - resCost2d)
      },
      {
        id: 'opt-1d-60d',
        label: `${formatComboDevicesLabel(pkg.devices || 1)} · 60 Días (2 Meses)`,
        badge: 'Bimestral VIP',
        devices: String(pkg.devices || '1'),
        durationDays: '60',
        promoPrice: promo60d,
        originalPrice: orig60d,
        providerCost: cost60d,
        resellerCost: resCost60d,
        resellerProfit: Math.max(0, promo60d - resCost60d)
      }
    ]
  }, pkg)
}

export function calculateCustomComboQuote(selections = [], durationDays = 30, pricingCatalog = {}) {
  const validSelections = (Array.isArray(selections) ? selections : []).filter(s => s && s.platform)
  const months = Number(durationDays) === 60 ? 2 : (Number(durationDays) === 90 ? 3 : 1)

  const services = validSelections.map(sel => {
    const platKey = sel.platform
    const platData = pricingCatalog?.[platKey]
    const planKey = sel.planKey || Object.keys(platData?.plans || {})[0] || '1_perfil'
    const plan = platData?.plans?.[planKey]
    const storeRef = STORE_STREAMING_UNIT_PRICES[platKey]

    const unitRegular = Number(plan?.clientPrice || storeRef?.unitPrice || 4500) * months
    const unitCost = Number(plan?.providerCost || storeRef?.cost || Math.round(unitRegular * 0.45)) * months
    const units = Number(plan?.units || 1)

    return {
      platform: platKey,
      planKey,
      planLabel: plan?.label || '1 Perfil Oficial',
      units,
      regularPrice: unitRegular,
      cost: unitCost
    }
  })

  const totalRegular = services.reduce((acc, s) => acc + s.regularPrice, 0)
  const totalCost = services.reduce((acc, s) => acc + s.cost, 0)

  let targetDiscountPct = 0
  if (services.length >= 4) targetDiscountPct = 28
  else if (services.length === 3) targetDiscountPct = 22
  else if (services.length === 2) targetDiscountPct = 15
  if (months >= 2 && services.length >= 2) {
    targetDiscountPct = Math.min(35, targetDiscountPct + 4)
  }

  const rawPromo = Math.round((totalRegular * (1 - targetDiscountPct / 100)) / 50) * 50
  const minSafeFloor = totalCost + Math.max(1000, services.length * 600)
  const promoPrice = services.length >= 2 ? Math.max(minSafeFloor, rawPromo) : totalRegular
  const grossMargin = Math.max(0, promoPrice - totalCost)
  const platformProfit = Math.round((grossMargin * 0.63) / 50) * 50
  const resellerCost = totalCost + platformProfit
  const resellerProfit = Math.max(0, promoPrice - resellerCost)
  const effectiveDiscountPct = totalRegular > promoPrice && totalRegular > 0
    ? Math.round(((totalRegular - promoPrice) / totalRegular) * 100)
    : 0
  const maxDevices = services.reduce((mx, s) => Math.max(mx, Number(s.units || 1)), 1)

  return {
    id: `CUSTOM-${validSelections.map(s => `${s.platform.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6)}-${s.planKey || '1p'}`).join('_')}-${months}M`,
    sku: 'COMBO-A-MEDIDA',
    isCustomCombo: true,
    customSelections: services.map(s => ({ platform: s.platform, planKey: s.planKey })),
    title: services.length > 0
      ? `Combo a Medida: ${services.map(s => s.platform).join(' + ')}`
      : 'Armá tu Combo a Medida',
    description: `${services.length} plataformas elegidas · ${months * 30} Días · Activación con PIN privado`,
    category: 'streaming',
    durationDays: String(months * 30),
    devices: String(maxDevices),
    devicesNumber: maxDevices,
    devicesLabel: formatComboDevicesLabel(maxDevices),
    services,
    originalPrice: totalRegular,
    promoPrice,
    providerCost: totalCost,
    platformProfit,
    resellerCost,
    resellerProfit,
    discountPercent: effectiveDiscountPct,
    savingsAmount: Math.max(0, totalRegular - promoPrice),
    badge: effectiveDiscountPct > 0 ? `🔥 ${effectiveDiscountPct}% OFF A MEDIDA` : '⭐ COMBO A MEDIDA'
  }
}

export function getFreshOfficialCombos(pricingCatalog = null) {
  const catalog = JSON.parse(JSON.stringify(OFFICIAL_COMBOS_CATALOG));
  if (pricingCatalog && Object.keys(pricingCatalog).length > 0) {
    return catalog.map(pkg => calculatePackageFromCatalog({ ...pkg, image: pkg.image || DEFAULT_COMBO_FLYER }, pricingCatalog));
  }
  return catalog.map(pkg => ({ ...pkg, image: pkg.image || DEFAULT_COMBO_FLYER }));
}
