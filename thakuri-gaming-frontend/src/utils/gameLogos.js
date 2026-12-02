const GAME_LOGO_BY_SLUG = {
  'free-fire': '/images/freefire.jpg',
  'freefire': '/images/freefire.jpg',
  'pubg-mobile': '/images/pubg.jpg',
  'pubg': '/images/pubg.jpg',
  'mobile-legends': '/images/mobilelegends.jpg',
  'mobile-legends-bang-bang': '/images/mobilelegends.jpg',
  'mlbb': '/images/mobilelegends.jpg',
  'roblox': '/images/roblox.jpg',
  'clash-of-clans': '/images/coc.jpg',
  'coc': '/images/coc.jpg',
  'call-of-duty-mobile': '/assets/games/codm.svg',
  'cod-mobile': '/assets/games/codm.svg',
  'codm': '/assets/games/codm.svg',
  'genshin-impact': '/assets/games/genshin.svg',
  'genshin': '/assets/games/genshin.svg',
  'lavel-up-pass': '/images/level-up-pass.jpg',
  'level-up-pass': '/images/level-up-pass.jpg',
  'memberships': '/images/membership.jpg',
  'membership': '/images/membership.jpg',
}

/**
 * Resolve the official logo URL for a game by slug or fallback asset path.
 */
export function getGameLogo(game) {
  if (!game) return '/assets/games/freefire.svg'
  const slug = String(game.slug || '').trim().toLowerCase()
  if (GAME_LOGO_BY_SLUG[slug]) {
    return GAME_LOGO_BY_SLUG[slug]
  }

  const name = String(game.name || '').trim().toLowerCase()
  if (name.includes('level up') || name.includes('lavel up')) return '/images/level-up-pass.jpg'
  if (name.includes('membership')) return '/images/membership.jpg'
  if (name.includes('free fire')) return '/images/freefire.jpg'
  if (name.includes('pubg')) return '/images/pubg.jpg'
  if (name.includes('mobile legends')) return '/images/mobilelegends.jpg'
  if (name.includes('roblox')) return '/images/roblox.jpg'
  if (name.includes('clash of clans')) return '/images/coc.jpg'
  if (name.includes('call of duty')) return '/assets/games/codm.svg'
  if (name.includes('genshin')) return '/assets/games/genshin.svg'

  return game.image_url || `/assets/games/${slug || 'freefire'}.svg`
}
