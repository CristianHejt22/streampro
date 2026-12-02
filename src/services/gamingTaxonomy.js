/**
 * Taxonomía, Normalización de Plataformas y Categorías Unificadas de Videojuegos (StreamePro)
 * Módulo puro sin dependencias externas: compatible con Node CLI, Vercel Functions y Vite SPA.
 */

export const CANONICAL_GAMING_CATEGORY_ORDER = [
  'Todas',
  'PS5',
  'PS4',
  'PS3',
  'Xbox',
  'Nintendo Switch',
  'PC',
  'Lanzamientos',
  'Acción & Aventura',
  'Deportes',
  'Lucha',
  'Rol & Aventura',
  'Survival Horror',
  'Plataformas',
  'Membresías'
]

export const PUBLIC_GAMING_GENRE_CATEGORIES = [
  'Todas',
  '🔥 Lanzamientos & Top',
  'Acción & Aventura',
  'Deportes & Fútbol',
  'Lucha & Combate',
  'Rol & Aventura',
  'Survival Horror',
  'Plataformas',
  'Membresías'
]

// Categorías oficiales por tienda para scraping no invasivo segmentado
export const ARGPLAY_SCRAPE_CATEGORIES = [
  { slug: 'juegos-digitales-ps5', platform: 'PS5' },
  { slug: 'juegos-digitales-ps4', platform: 'PS4' },
  { slug: 'juegos-digitales-ps3', platform: 'PS3' },
  { slug: 'juegos-pc', platform: 'PC' },
  { slug: 'ps-plus', platform: 'PS4 / PS5', categoryHint: 'Membresías' },
  { slug: 'preventas', platform: 'PS5', categoryHint: 'Preventa' }
]

export const JDA_SCRAPE_CATEGORIES = [
  'juegos-digitales-ps5',
  'juegos-digitales-ps4',
  'juegos-digitales-ps3',
  'nintendo-switch',
  'nintendo-switch-2',
  'xbox',
  'membresias'
]

export const TTG_SCRAPE_CATEGORIES = [
  'juegos-ps5',
  'juegos-ps4',
  'juegos-ps3',
  'juegos-xbox',
  'xbox-series-x-s',
  'juegos-pc',
  'nintendo-switch',
  'ps-plus'
]

export const PALEGAMES_SCRAPE_CATEGORIES = [
  { slug: 'ps5', platform: 'PS5' },
  { slug: 'ps4', platform: 'PS4' },
  { slug: 'playstation-plus', platform: 'PS4 / PS5', categoryHint: 'Membresías' },
  { slug: 'pre-venta', platform: 'PS5', categoryHint: 'Preventa' },
  { slug: 'ofertas', platform: 'PS4 / PS5', isOffer: true },
  { slug: 'combos', platform: 'PS4 / PS5', categoryHint: 'Combos' }
]

export const FUSION_SCRAPE_CATEGORY_HINTS = {
  'juegos-digitales-ps5': 'PS5',
  'juegos-digitales-ps4': 'PS4',
  'juegos-digitales-ps3': 'PS3',
  'ps5-retro': 'PS5'
}

export function decodeHtmlEntities(str = '') {
  if (!str) return ''
  return String(str)
    .replace(/&#039;|&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
}

export function sanitizeBrokenGamingText(str = '') {
  if (!str) return ''
  return decodeHtmlEntities(str)
    .replace(/\uFFFD\?/g, '')
    .replace(/ESPA\uFFFDOI|ESPA\uFFFDOL/gi, 'ESPAÑOL')
    .replace(/M\uFFFDs/gi, 'Más')
    .replace(/Ragnar\uFFFDk/gi, 'Ragnarök')
    .replace(/\uFFFD/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function isPhysicalHardwareOrAccessory(title = '', url = '') {
  const s = `${title} ${url}`.toLowerCase()
  return /consolas?-y-accesorios|\/accesorios?\b|\/joysticks?\b|joystick|dualsense|dualshock|auricular|headset|cable\s+hdmi|funda\s|protector\s|cargador\s|estaci[oó]n\s+de\s+carga|control\s+inalambrico|microsd|volante\s+g29/i.test(s)
}

export function getPlatformBucket(platform = '', title = '') {
  const s = `${platform} ${title}`.toLowerCase()
  if (s.includes('xbox')) return 'xbox'
  if (s.includes('switch') || s.includes('nintendo')) return 'switch'
  if (/\b(pc|steam)\b/i.test(s)) return 'pc'
  if (s.includes('ps3') && !s.includes('ps4') && !s.includes('ps5')) return 'ps3'
  return 'ps'
}

export function supportsSecondary(platform = '', title = '') {
  return getPlatformBucket(platform, title) === 'ps'
}

export function stripTitleNoiseForMatch(raw = '') {
  return sanitizeBrokenGamingText(raw)
    .replace(/^\s*(?:juego\s+digital|juegos\s+digitales)\s*/i, '')
    .replace(/\s*\(?(?:primari[oa]|secundari[oa]|cuenta\s+primaria|cuenta\s+secundaria|digital\s+original|original|retro|espanol|latino|subtitulado|combo\s+x\d+)\)?\s*/gi, ' ')
    .replace(/\s*[-–|]+\s*(?:ps5|ps4|ps3|pc|xbox(?:\s+one|\s+series\s+x\|?s?)?|nintendo\s+switch(?:\s*2)?)\s*$/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function normalizeGameTitleStrict(raw = '') {
  if (!raw) return ''
  return sanitizeBrokenGamingText(raw)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[™®©\uFFFD?]/g, '')
    .replace(/mas alla de gotham/gi, 'beyond gotham')
    .replace(/\b(ii)\b/gi, '2')
    .replace(/\b(iii)\b/gi, '3')
    .replace(/\b(iv)\b/gi, '4')
    .replace(/\b(v)\b/gi, '5')
    .replace(/\b(vi)\b/gi, '6')
    .replace(/grand theft auto\s*(v|5)?/gi, 'gta 5')
    .replace(/(?:ea\s*sports\s*)?(?:fifa|fc)\s*(\d+)/gi, 'fc$1')
    .replace(/the\s+last\s+of\s+us\s+part(?:e)?\s*(i|1)\b/gi, 'the last of us 1')
    .replace(/the\s+last\s+of\s+us\s+part(?:e)?\s*(ii|2)\b/gi, 'the last of us 2')
    .replace(/\b(ps5|ps4|ps3|nintendo|switch|xbox|one|series|steam|pc|digital|original|cuenta|primaria|primario|secundaria|secundario|edicion|edition|remastered|remake|standard|deluxe|gold|ultimate|complete|definitive|directors?\s*cut|next\s*gea?n|retro|bundle|pack|espanol|latino|subtitulado|gratis)\b/gi, ' ')
    .replace(/[^a-z0-9]/g, '')
    .trim()
}

export function cleanGameTokens(raw = '') {
  if (!raw) return []
  return sanitizeBrokenGamingText(raw)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[™®©\uFFFD?]/g, '')
    .replace(/\b(ii)\b/gi, '2')
    .replace(/\b(iii)\b/gi, '3')
    .replace(/\b(iv)\b/gi, '4')
    .replace(/\b(v)\b/gi, '5')
    .replace(/\b(vi)\b/gi, '6')
    .replace(/grand theft auto/gi, 'gta')
    .replace(/(?:ea\s*sports\s*)?(?:fifa|fc)\s*(\d+)/gi, 'fc$1')
    .replace(/\b(ps5|ps4|ps3|nintendo|switch|xbox|one|series|steam|pc|digital|original|cuenta|primaria|primario|secundaria|secundario|edicion|edition|remastered|remake|standard|deluxe|gold|ultimate|complete|definitive|directors?\s*cut|next\s*gea?n|retro|bundle|pack|espanol|latino|subtitulado)\b/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 2)
}

/**
 * Clasifica género y subcategoría de forma consistente SIN ocultar el género de Xbox / Switch / PC / PS3.
 */
export function inferGamingTaxonomy(title = '', platform = '', storeHints = []) {
  const hintsText = Array.isArray(storeHints)
    ? storeHints.filter(Boolean).join(' ')
    : String(storeHints || '')
  const t = `${title} ${hintsText}`.toLowerCase()
  const platLower = `${platform} ${hintsText}`.toLowerCase()

  // 1. Membresías y tarjetas
  if (
    t.includes('ps plus') ||
    t.includes('ps-plus') ||
    t.includes('playstation plus') ||
    t.includes('game pass') ||
    t.includes('membres') ||
    t.includes('gift card') ||
    t.includes('suscripcion') ||
    t.includes('nintendo switch online') ||
    /\bpsn\b/.test(t)
  ) {
    if (t.includes('deluxe')) return { category: 'Membresías', subcategory: 'PlayStation Plus Deluxe' }
    if (t.includes('extra')) return { category: 'Membresías', subcategory: 'PlayStation Plus Extra' }
    if (t.includes('essential')) return { category: 'Membresías', subcategory: 'PlayStation Plus Essential' }
    if (t.includes('game pass') || t.includes('xbox')) return { category: 'Membresías', subcategory: 'Xbox Game Pass' }
    return { category: 'Membresías', subcategory: 'Suscripciones & Tarjetas' }
  }

  // 2. Deportes & Carreras
  if (
    /\bfc\s*2[0-9]\b/.test(t) ||
    t.includes('fifa') ||
    t.includes('efootball') ||
    t.includes('tsubasa') ||
    t.includes('pes ') ||
    t.includes('turismo') ||
    /\bnba\b/.test(t) ||
    /\bf1\b/.test(t) ||
    t.includes('wwe') ||
    t.includes('madden') ||
    t.includes('deporte') ||
    t.includes('racing') ||
    t.includes('rally') ||
    t.includes('forza') ||
    t.includes('motogp') ||
    t.includes('mx vs atv') ||
    /\bwrc\b/.test(t) ||
    t.includes('need for speed') ||
    t.includes('carreras') ||
    t.includes('mario kart') ||
    t.includes('burnout') ||
    t.includes('the crew') ||
    t.includes('ride ') ||
    t.includes('dirt ') ||
    t.includes('topspin') ||
    t.includes('nhl ') ||
    t.includes('mlb ')
  ) {
    if (/\bfc\s*2[0-9]\b/.test(t) || t.includes('fifa') || t.includes('pes ') || t.includes('efootball') || t.includes('tsubasa')) {
      return { category: 'Deportes', subcategory: 'Fútbol (FC / FIFA)' }
    }
    if (
      t.includes('turismo') ||
      /\bf1\b/.test(t) ||
      t.includes('carrera') ||
      t.includes('racing') ||
      t.includes('rally') ||
      /\bwrc\b/.test(t) ||
      t.includes('motogp') ||
      t.includes('need for speed') ||
      t.includes('forza') ||
      t.includes('mario kart') ||
      t.includes('burnout') ||
      t.includes('the crew') ||
      t.includes('dirt ')
    ) {
      return { category: 'Deportes', subcategory: 'Carreras & Conducción' }
    }
    if (/\bwwe\b|\bufc\b/.test(t)) {
      return { category: 'Deportes', subcategory: 'Básquet & Lucha Libre' }
    }
    return { category: 'Deportes', subcategory: 'Básquet & Otros Deportes' }
  }

  // 3. Lucha
  if (
    t.includes('kombat') ||
    t.includes('dragon ball') ||
    t.includes('sparking') ||
    t.includes('tekken') ||
    t.includes('street fighter') ||
    t.includes('naruto') ||
    t.includes('lucha') ||
    t.includes('fight') ||
    t.includes('budokai') ||
    t.includes('guilty') ||
    t.includes('king of fighters') ||
    t.includes('smash bros') ||
    t.includes('injustice') ||
    t.includes('demon slayer') ||
    t.includes('my hero') ||
    t.includes('soulcalibur')
  ) {
    if (t.includes('dragon ball') || t.includes('naruto') || t.includes('sparking') || t.includes('anime') || t.includes('demon slayer') || t.includes('my hero')) {
      return { category: 'Lucha', subcategory: 'Anime Fighting' }
    }
    if (t.includes('kombat')) return { category: 'Lucha', subcategory: 'Torneo & Mortal Kombat' }
    return { category: 'Lucha', subcategory: 'Combate 3D' }
  }

  // 4. Survival Horror
  if (
    t.includes('resident evil') ||
    t.includes('silent hill') ||
    t.includes('dead space') ||
    t.includes('alan wake') ||
    t.includes('terror') ||
    t.includes('horror') ||
    t.includes('outlast') ||
    t.includes('evil within') ||
    t.includes('dead island') ||
    t.includes('dayz') ||
    t.includes('the forest') ||
    t.includes('quarry') ||
    t.includes('dying light') ||
    t.includes('alien isolation') ||
    t.includes('amnesia') ||
    t.includes('phasmophobia') ||
    t.includes('until dawn') ||
    t.includes('fnaf') ||
    t.includes('freddy')
  ) {
    if (t.includes('silent hill') || t.includes('alan wake') || t.includes('evil within') || t.includes('amnesia')) {
      return { category: 'Survival Horror', subcategory: 'Terror Psicológico' }
    }
    if (t.includes('resident evil') || t.includes('dead space') || t.includes('dead island') || t.includes('dayz') || t.includes('dying light')) {
      return { category: 'Survival Horror', subcategory: 'Zombies & Survival' }
    }
    return { category: 'Survival Horror', subcategory: 'Misterio & Terror' }
  }

  // 5. Rol & Aventura
  if (
    t.includes('elden ring') ||
    t.includes('hogwarts') ||
    t.includes('wukong') ||
    t.includes('cyberpunk') ||
    t.includes('witcher') ||
    t.includes('souls') ||
    t.includes('bloodborne') ||
    t.includes('sekiro') ||
    t.includes('final fantasy') ||
    t.includes('baldurs') ||
    t.includes('dune') ||
    t.includes('skyrim') ||
    t.includes('oblivion') ||
    t.includes('fallout') ||
    t.includes('diablo') ||
    t.includes('dragon age') ||
    t.includes('blasphemous') ||
    t.includes('persona ') ||
    t.includes('expedition 33') ||
    t.includes('zelda') ||
    t.includes('pokemon') ||
    t.includes('pokémon') ||
    t.includes('monster hunter') ||
    t.includes('xenoblade') ||
    t.includes('mass effect') ||
    t.includes('starfield') ||
    t.includes('kingdom hearts') ||
    t.includes('juegos-de-rol') ||
    /\brol\b/.test(t) ||
    /\brpg\b/.test(t)
  ) {
    if (t.includes('elden ring') || t.includes('souls') || t.includes('wukong') || t.includes('blasphemous') || t.includes('bloodborne') || t.includes('sekiro')) {
      return { category: 'Rol & Aventura', subcategory: 'Fantasía Oscura & Souls' }
    }
    if (t.includes('cyberpunk') || t.includes('dune') || t.includes('starfield') || t.includes('mass effect') || t.includes('fallout')) {
      return { category: 'Rol & Aventura', subcategory: 'Sci-Fi RPG' }
    }
    return { category: 'Rol & Aventura', subcategory: 'Mundos de Fantasía' }
  }

  // 6. Plataformas, Infantil & Cooperativo
  if (
    t.includes('astro bot') ||
    t.includes('crash') ||
    t.includes('mario') ||
    t.includes('luigi') ||
    t.includes('kirby') ||
    t.includes('donkey kong') ||
    t.includes('sonic') ||
    t.includes('minecraft') ||
    t.includes('lego') ||
    t.includes('rayman') ||
    t.includes('sackboy') ||
    t.includes('ratchet') ||
    t.includes('overcooked') ||
    t.includes('little nightmares') ||
    t.includes('it takes two') ||
    t.includes('split fiction') ||
    t.includes('cuphead') ||
    t.includes('hollow knight') ||
    t.includes('infantiles') ||
    t.includes('juegos-para-familia') ||
    t.includes('familia')
  ) {
    if (t.includes('lego')) return { category: 'Plataformas', subcategory: 'Lego & Animación' }
    if (t.includes('minecraft') || t.includes('overcooked') || t.includes('it takes two') || t.includes('split fiction') || t.includes('familia')) {
      return { category: 'Plataformas', subcategory: 'Familiar & Coop' }
    }
    return { category: 'Plataformas', subcategory: 'Aventuras 3D' }
  }

  // 7. Acción & Aventura (Shooters, Mundo Abierto, Superhéroes, Cinemática)
  if (
    t.includes('gta') ||
    t.includes('grand theft auto') ||
    t.includes('red dead') ||
    t.includes('mafia') ||
    t.includes('yakuza') ||
    t.includes('like a dragon') ||
    t.includes('judgment') ||
    t.includes('far cry') ||
    t.includes('just cause') ||
    t.includes('watch dogs') ||
    t.includes('sleeping dogs')
  ) {
    return { category: 'Acción & Aventura', subcategory: 'Mundo Abierto' }
  }
  if (
    t.includes('call of duty') ||
    t.includes('battlefield') ||
    t.includes('ghost recon') ||
    t.includes('wolfenstein') ||
    t.includes('doom') ||
    t.includes('arma ') ||
    t.includes('sniper') ||
    t.includes('helldivers') ||
    t.includes('halo') ||
    t.includes('gears of war') ||
    t.includes('gears ') ||
    t.includes('rainbow six') ||
    t.includes('borderlands') ||
    t.includes('metro ') ||
    t.includes('shooter') ||
    t.includes('titanfall')
  ) {
    return { category: 'Acción & Aventura', subcategory: 'Shooters & Bélico' }
  }
  if (t.includes('spider-man') || t.includes('spider man') || t.includes('batman') || t.includes('wolverine') || t.includes('marvel') || t.includes('avengers') || t.includes('guardians of the galaxy') || t.includes('arkham')) {
    return { category: 'Acción & Aventura', subcategory: 'Superhéroes' }
  }
  if (t.includes('god of war') || t.includes('last of us') || t.includes('death stranding') || t.includes('assassin') || t.includes('007') || t.includes('hitman') || t.includes('metal gear') || t.includes('pragmata') || t.includes('crimson desert') || t.includes('uncharted') || t.includes('tomb raider') || t.includes('ghost of')) {
    return { category: 'Acción & Aventura', subcategory: 'Aventura Cinematográfica' }
  }

  // Subcategoría por consola cuando el título no especifica subgénero
  if (platLower.includes('switch')) {
    return { category: 'Acción & Aventura', subcategory: platLower.includes('switch 2') ? 'Nintendo Switch 2' : 'Nintendo Switch' }
  }
  if (platLower.includes('xbox')) {
    return { category: 'Acción & Aventura', subcategory: platLower.includes('series') ? 'Xbox Series X|S' : 'Xbox One' }
  }
  if (/\b(pc|steam)\b/i.test(platLower) && !platLower.includes('ps4') && !platLower.includes('ps5')) {
    return { category: 'Acción & Aventura', subcategory: 'PC / Steam Digital' }
  }

  return { category: 'Acción & Aventura', subcategory: 'Acción General' }
}

export function inferGamingBadge(cleanTitle = '', platform = '', categoryHint = '') {
  const t = `${cleanTitle} ${categoryHint}`.toLowerCase()
  if (/\bfc\s*2[67]\b/.test(t) || t.includes('gta 6') || t.includes('gta vi') || t.includes('death stranding 2') || t.includes('wolverine') || t.includes('silent hill f') || t.includes('pragmata') || t.includes('resident evil 9') || t.includes('resident evil requiem') || t.includes('preventa') || t.includes('pre-venta')) {
    return '🔥 LANZAMIENTO'
  }
  if (t.includes('fc 25') || t.includes('gta 5') || t.includes('gta v') || t.includes('wukong') || t.includes('black ops')) {
    return '⚽ MÁS VENDIDO'
  }
  if (t.includes('astro bot') || t.includes('elden ring') || t.includes('god of war') || t.includes('last of us') || t.includes('silent hill 2') || t.includes('expedition 33')) {
    return '🏆 JUEGO DEL AÑO'
  }
  if (String(platform).includes('Xbox')) return '💚 XBOX OFICIAL'
  if (String(platform).includes('Switch')) return '❤️ NINTENDO OFICIAL'
  if (/\b(pc|steam)\b/i.test(String(platform))) return '🖥️ PC DIGITAL'
  if (String(platform).startsWith('PS3')) return '🕹️ PS3 RETRO'
  return '⭐️ PLAYSTATION OFICIAL'
}

export function isTopOrFeaturedBadge(game) {
  if (!game) return false
  if (game.isFeatured || game.isTrending) return true
  const b = String(game.badge || '').toUpperCase()
  return (
    b.includes('LANZAMIENTO') ||
    b.includes('PREVENTA') ||
    b.includes('2026') ||
    b.includes('2027') ||
    b.includes('2025') ||
    b.includes('TOP') ||
    b.includes('MÁS VENDIDO') ||
    b.includes('FENÓMENO') ||
    b.includes('JUEGO DEL AÑO')
  )
}

/**
 * Normaliza la categoría del catálogo en vivo cuando un título legado tenía la consola como categoría.
 */
export function resolveNormalizedGamingTaxonomy(game) {
  if (!game) return { category: 'Acción & Aventura', subcategory: 'Acción General' }
  const legacyPlatformCategories = new Set(['Xbox', 'Nintendo Switch', 'Nintendo Switch 2', 'PC'])
  if (!game.category || legacyPlatformCategories.has(game.category)) {
    return inferGamingTaxonomy(game.title || '', game.platform || '', [game.category, game.subcategory])
  }
  return {
    category: game.category,
    subcategory: game.subcategory || 'Acción General'
  }
}

export function matchesGamingCategoryFilter(game, selectedCat = 'Todas') {
  if (!game) return false
  if (!selectedCat || selectedCat === 'Todas') return true

  const plat = String(game.platform || '')
  const cat = String(game.category || '')
  const sub = String(game.subcategory || '')

  if (selectedCat === 'PS5') return plat.includes('PS5')
  if (selectedCat === 'PS4') return plat.includes('PS4')
  if (selectedCat === 'PS3') return plat.includes('PS3')
  if (selectedCat === 'Xbox') return plat.toLowerCase().includes('xbox') || cat === 'Xbox'
  if (selectedCat === 'Nintendo Switch') return plat.toLowerCase().includes('switch') || cat === 'Nintendo Switch'
  if (selectedCat === 'PC') return /\b(pc|steam)\b/i.test(plat) || cat === 'PC'

  if (selectedCat === '🔥 Lanzamientos & Top' || selectedCat === 'Lanzamientos') {
    return isTopOrFeaturedBadge(game)
  }

  const normalized = resolveNormalizedGamingTaxonomy(game)
  const resolvedCat = normalized.category
  const resolvedSub = normalized.subcategory

  if (selectedCat === 'Acción & Aventura') {
    return cat === 'Acción & Aventura' || resolvedCat === 'Acción & Aventura'
  }
  if (selectedCat === 'Deportes & Fútbol' || selectedCat === 'Deportes') {
    return cat === 'Deportes' || resolvedCat === 'Deportes' || /f[uú]tbol|b[aá]squet|carreras/i.test(resolvedSub)
  }
  if (selectedCat === 'Lucha & Combate' || selectedCat === 'Lucha') {
    return cat === 'Lucha' || resolvedCat === 'Lucha' || /combate|fighting|kombat/i.test(resolvedSub)
  }
  if (selectedCat === 'Survival Horror') {
    return cat === 'Survival Horror' || resolvedCat === 'Survival Horror' || /terror|zombies|survival/i.test(resolvedSub)
  }
  if (selectedCat === 'Rol & Aventura') {
    return cat === 'Rol & Aventura' || resolvedCat === 'Rol & Aventura' || /fantas[ií]a|souls|rpg/i.test(resolvedSub)
  }
  if (selectedCat === 'Plataformas') {
    return cat === 'Plataformas' || resolvedCat === 'Plataformas' || /lego|aventuras 3d|familiar/i.test(resolvedSub)
  }
  if (selectedCat === 'Membresías') {
    return cat === 'Membresías' || resolvedCat === 'Membresías' || /playstation plus|game pass|suscripci/i.test(resolvedSub)
  }

  return cat === selectedCat || resolvedCat === selectedCat || sub === selectedCat
}
