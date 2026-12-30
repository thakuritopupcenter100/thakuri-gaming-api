export const DEFAULT_SITE_DESIGN = Object.freeze({
  // 1. Banner
  banner_image_url: '',
  banner_overlay_opacity: 55,
  banner_padding: 'normal',
  banner_border_color: '#00f2fe',
  banner_show_corners: true,
  strip_text: 'PROFESSIONAL GAMING TOP-UP CENTER',
  cta_topup_text: '⚡ TOP‑UP',
  cta_order_text: '📦 ORDER',
  games_section_title: 'Choose Your Game',

  // 2. Logo
  logo_url: '/assets/logo.png',
  logo_height: 42,
  logo_radius: 'none',
  show_logo_text: false,
  logo_text: 'THAKURI GAMING STORE',

  // 3. Text / Letter
  hero_top_text: 'WELCOME TO',
  hero_main_text: 'THAKURI GAMING STORE',
  hero_highlight_text: '',
  hero_desc_text: 'Free Fire Diamonds, PUBG UC, Mobile Legends, Roblox Robux र Clash of Clans Gems तुरुन्तै लोड गर्नुहोस्। eSewa, Khalti र Mobile Banking बाट 2 देखि 5 मिनेटभित्र 100% सुरक्षित टप-अप!',
  connect_title: 'CONNECT US',
  why_title: '⭐ why thakuri gaming store?',
  payment_eyebrow: '💳 PAYMENT OPTIONS',
  payment_title: 'Payment Methods',
  footer_desc: 'THAKURI GAMING STORE - नेपालको अधिकारिक र सबैभन्दा विश्वसनीय गेमिङ टप-अप प्लेटफर्म। हामी Free Fire, PUBG, MLBB, Roblox तथा Clash of Clans मा छिटो र १००% सुरक्षित टप-अप प्रदान गर्दछौं।',
  footer_copyright: '© 2026 THAKURI GAMING STORE. All Rights Reserved.',
  font_family: 'default',
  letter_spacing: 1,
  hero_text_transform: 'uppercase',

  // 4. Font Size
  base_font_size: 16,
  notice_font_size: 14,
  hero_top_font_size: 40,
  hero_main_font_size: 38,
  hero_desc_font_size: 16,
  section_title_font_size: 28,
  strip_font_size: 22,

  // 5. Colour
  primary_color: '#00f2fe',
  secondary_color: '#4facfe',
  accent_gold: '#ffd700',
  accent_pink: '#ff007f',
  heading_color: '#ffffff',
  body_text_color: '#e2e8f0',
  muted_text_color: '#94a3b8',
  button_text_color: '#000000',

  // 6. Background
  bg_mode: 'default',
  bg_color: '#07080e',
  bg_gradient_start: '#07080e',
  bg_gradient_end: '#1a0d38',
  bg_gradient_angle: 135,
  bg_image_url: '',
  bg_image_overlay: 65,
  navbar_bg_color: '#07080e',
  card_bg_color: '#121624',
  card_bg_opacity: 85,
  footer_bg_color: '#090b14',

  // 7. Design
  design_preset: 'cyberpunk',
  border_radius: 'default',
  button_style: 'gradient',
  banner_text_align: 'center',
  card_border_color: '#252b45',
  card_glow_enabled: true,
  show_top_strip: true,
  show_why_panel: true,
  show_stats_panel: true,
  show_floating_whatsapp: true,

  // 8. Offer
  offer_enabled: false,
  offer_badge: '🔥 SPECIAL OFFER',
  offer_title: 'Limited Time Bonus Deal!',
  offer_description: 'Order your favorite game top-up today and enjoy fast delivery at the best price in Nepal.',
  offer_button_text: 'Top-Up Now',
  offer_button_link: '#games',
  offer_bg_start: '#ff007f',
  offer_bg_end: '#8b5cf6',
  offer_text_color: '#ffffff',
  offer_position: 'above-games',

  // 9. Notice
  notice_bar_enabled: true,
  notice_bar_text: '🔥 स्वागत छ! THAKURI GAMING STORE मा 100% Safe र Instant Game Top-Up सेवा उपलब्ध छ।',
  notice_bar_bg_color: '#111424',
  notice_bar_text_color: '#00f2fe',
  notice_marquee: false,
  notice_card_enabled: false,
  notice_card_title: '📢 महत्त्वपूर्ण सूचना / Notice',
  notice_card_text: '',
  notice_card_type: 'info',
  notice_popup_enabled: false,
})

export const COLOR_PRESETS = [
  {
    id: 'cyber-default',
    label: 'Cyber Cyan',
    colors: {
      primary_color: '#00f2fe',
      secondary_color: '#4facfe',
      accent_gold: '#ffd700',
      accent_pink: '#ff007f',
      banner_border_color: '#00f2fe',
      notice_bar_text_color: '#00f2fe',
      bg_color: '#07080e',
      card_bg_color: '#121624',
    },
  },
  {
    id: 'fire-red',
    label: 'Fire Red',
    colors: {
      primary_color: '#ff512f',
      secondary_color: '#f09819',
      accent_gold: '#ffd700',
      accent_pink: '#ff2e63',
      banner_border_color: '#ff512f',
      notice_bar_text_color: '#ffb703',
      bg_color: '#0d0708',
      card_bg_color: '#1c1113',
    },
  },
  {
    id: 'emerald-pro',
    label: 'Emerald Neon',
    colors: {
      primary_color: '#10b981',
      secondary_color: '#06b6d4',
      accent_gold: '#fbbf24',
      accent_pink: '#34d399',
      banner_border_color: '#10b981',
      notice_bar_text_color: '#34d399',
      bg_color: '#050c0a',
      card_bg_color: '#0d1f1a',
    },
  },
  {
    id: 'royal-purple',
    label: 'Royal Purple',
    colors: {
      primary_color: '#a855f7',
      secondary_color: '#ec4899',
      accent_gold: '#facc15',
      accent_pink: '#f43f5e',
      banner_border_color: '#a855f7',
      notice_bar_text_color: '#d8b4fe',
      bg_color: '#090612',
      card_bg_color: '#181029',
    },
  },
  {
    id: 'gold-luxury',
    label: 'Gold Luxury',
    colors: {
      primary_color: '#fbbf24',
      secondary_color: '#f59e0b',
      accent_gold: '#fde047',
      accent_pink: '#fb923c',
      banner_border_color: '#fbbf24',
      notice_bar_text_color: '#fde047',
      bg_color: '#0a0906',
      card_bg_color: '#1a1710',
    },
  },
]

export const DESIGN_PRESETS = [
  {
    id: 'cyberpunk',
    label: 'Cyberpunk (Default)',
    values: { design_preset: 'cyberpunk', border_radius: 'default', button_style: 'gradient', card_glow_enabled: true, banner_show_corners: true },
  },
  {
    id: 'minimal',
    label: 'Clean Minimal',
    values: { design_preset: 'minimal', border_radius: 'default', button_style: 'solid', card_glow_enabled: false, banner_show_corners: false },
  },
  {
    id: 'neon-glow',
    label: 'Neon Glow',
    values: { design_preset: 'neon-glow', border_radius: 'rounded', button_style: 'gradient', card_glow_enabled: true, banner_show_corners: true },
  },
  {
    id: 'glass',
    label: 'Glass Card',
    values: { design_preset: 'glass', border_radius: 'rounded', button_style: 'gradient', card_glow_enabled: true, banner_show_corners: false, card_bg_opacity: 60 },
  },
  {
    id: 'sharp-esports',
    label: 'Sharp Esports',
    values: { design_preset: 'sharp-esports', border_radius: 'sharp', button_style: 'solid', card_glow_enabled: true, banner_show_corners: true },
  },
]

export function mergeSiteDesign(raw) {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SITE_DESIGN }
  return { ...DEFAULT_SITE_DESIGN, ...raw }
}

/**
 * Normalizes legacy customer-facing brand names returned by /api/info
 * without altering social handles or Production DB records.
 */
export function normalizeCustomerBrandText(value) {
  if (typeof value !== 'string' || !value) return value
  return value
    .replace(/THAKURI\s*TOP\s*-?\s*UP\s*CENTER\s*100/gi, 'THAKURI GAMING STORE')
    .replace(/THAKURI\s*TOP\s*-?\s*UP\s*CENTER/gi, 'THAKURI GAMING STORE')
    .replace(/\bTHAKURI\s+STORE\b/gi, match =>
      match === match.toLowerCase() ? 'thakuri gaming store' : 'THAKURI GAMING STORE'
    )
    .replace(/thakuri\s*top\s*-?\s*up/gi, match =>
      match === match.toLowerCase() ? 'thakuri gaming store' : 'THAKURI GAMING STORE'
    )
}

/**
 * Merges and normalizes customer-facing website_design fields from /api/info.
 */
export function normalizeCustomerSiteDesign(raw) {
  const merged = mergeSiteDesign(raw)
  const hadLegacyHeroMain = /THAKURI\s*TOP\s*-?\s*UP\s*CENTER/i.test(merged.hero_main_text || '')
  const normalizedLogoUrl = !merged.logo_url || merged.logo_url === '/assets/logo.svg'
    ? '/assets/logo.png'
    : merged.logo_url
  return {
    ...merged,
    logo_url: normalizedLogoUrl,
    logo_text: normalizeCustomerBrandText(merged.logo_text),
    hero_top_text: normalizeCustomerBrandText(merged.hero_top_text),
    hero_main_text: normalizeCustomerBrandText(merged.hero_main_text),
    hero_highlight_text: hadLegacyHeroMain && String(merged.hero_highlight_text || '').trim() === '100'
      ? ''
      : normalizeCustomerBrandText(merged.hero_highlight_text),
    hero_desc_text: normalizeCustomerBrandText(merged.hero_desc_text),
    why_title: normalizeCustomerBrandText(merged.why_title),
    strip_text: normalizeCustomerBrandText(merged.strip_text),
    notice_bar_text: normalizeCustomerBrandText(merged.notice_bar_text),
    notice_card_title: normalizeCustomerBrandText(merged.notice_card_title),
    notice_card_text: normalizeCustomerBrandText(merged.notice_card_text),
    footer_desc: normalizeCustomerBrandText(merged.footer_desc),
    footer_copyright: normalizeCustomerBrandText(merged.footer_copyright),
  }
}

export function hexToRgba(hex, alpha = 1) {
  if (typeof hex !== 'string') return `rgba(18, 22, 36, ${alpha})`
  const clean = hex.trim().replace('#', '')
  let r = 18, g = 22, b = 36
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16)
    g = parseInt(clean[1] + clean[1], 16)
    b = parseInt(clean[2] + clean[2], 16)
  } else if (clean.length >= 6) {
    r = parseInt(clean.slice(0, 2), 16)
    g = parseInt(clean.slice(2, 4), 16)
    b = parseInt(clean.slice(4, 6), 16)
  }
  if (![r, g, b].every(Number.isFinite)) return `rgba(18, 22, 36, ${alpha})`
  return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, alpha))})`
}

export function sanitizeSafeLink(url) {
  if (typeof url !== 'string') return '#games'
  const trimmed = url.trim()
  if (!trimmed) return '#games'
  if (/^#[a-zA-Z0-9_-]+$/.test(trimmed)) return trimmed
  if (/^\/[a-zA-Z0-9._/-]*$/.test(trimmed) && !trimmed.startsWith('//')) return trimmed
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return trimmed
  } catch {}
  return '#games'
}

export function getFontFamilyPair(fontKey) {
  switch (fontKey) {
    case 'modern':
      return {
        heading: "'Segoe UI', system-ui, -apple-system, sans-serif",
        body: "'Segoe UI', system-ui, -apple-system, sans-serif",
      }
    case 'rajdhani':
      return {
        heading: "'Rajdhani', 'Segoe UI', sans-serif",
        body: "'Rajdhani', 'Inter', 'Segoe UI', sans-serif",
      }
    case 'inter':
      return {
        heading: "'Inter', 'Segoe UI', sans-serif",
        body: "'Inter', 'Segoe UI', sans-serif",
      }
    case 'serif':
      return {
        heading: "Georgia, 'Times New Roman', serif",
        body: "Georgia, 'Times New Roman', serif",
      }
    default:
      return {
        heading: "'Rajdhani', 'Segoe UI', -apple-system, sans-serif",
        body: "'Inter', 'Segoe UI', -apple-system, sans-serif",
      }
  }
}

export function getBorderRadiusValues(radiusKey) {
  switch (radiusKey) {
    case 'sharp':
      return { sm: '3px', md: '5px', lg: '8px' }
    case 'rounded':
      return { sm: '14px', md: '22px', lg: '28px' }
    default:
      return { sm: '8px', md: '14px', lg: '20px' }
  }
}

export function getLogoBorderRadius(radiusKey) {
  if (radiusKey === 'circle') return '50%'
  if (radiusKey === 'rounded') return '10px'
  return '0px'
}

export function getDesignCssVars(design) {
  const d = mergeSiteDesign(design)
  const fonts = getFontFamilyPair(d.font_family)
  const radii = getBorderRadiusValues(d.border_radius)
  const cardAlpha = Math.min(1, Math.max(0.3, (Number(d.card_bg_opacity) || 85) / 100))

  return {
    '--bg-dark': d.bg_color,
    '--bg-card': hexToRgba(d.card_bg_color, cardAlpha),
    '--bg-card-hover': hexToRgba(d.card_bg_color, Math.min(1, cardAlpha + 0.1)),
    '--primary-cyan': d.primary_color,
    '--primary-blue': d.secondary_color,
    '--primary-pink': d.accent_pink,
    '--accent-gold': d.accent_gold,
    '--text-white': d.heading_color,
    '--text-muted': d.muted_text_color,
    '--border-color': d.card_border_color !== '#252b45'
      ? hexToRgba(d.card_border_color, 0.75)
      : 'rgba(255, 255, 255, 0.08)',
    '--border-glow': hexToRgba(d.primary_color, d.card_glow_enabled ? 0.45 : 0.15),
    '--font-heading': fonts.heading,
    '--font-body': fonts.body,
    '--radius-sm': radii.sm,
    '--radius-md': radii.md,
    '--radius-lg': radii.lg,
    '--site-body-text': d.body_text_color,
    '--site-btn-text': d.button_text_color,
    '--site-base-size': `${d.base_font_size}px`,
  }
}

export function getBackgroundCss(design) {
  const d = mergeSiteDesign(design)
  if (d.bg_mode === 'solid') {
    return {
      backgroundColor: d.bg_color,
      backgroundImage: 'none',
    }
  }
  if (d.bg_mode === 'gradient') {
    return {
      backgroundColor: d.bg_gradient_start,
      backgroundImage: `linear-gradient(${d.bg_gradient_angle}deg, ${d.bg_gradient_start} 0%, ${d.bg_gradient_end} 100%)`,
    }
  }
  if (d.bg_mode === 'image' && d.bg_image_url) {
    const overlayAlpha = Math.min(0.95, Math.max(0, (Number(d.bg_image_overlay) || 65) / 100))
    return {
      backgroundColor: d.bg_color,
      backgroundImage: `linear-gradient(rgba(7, 8, 14, ${overlayAlpha}), rgba(7, 8, 14, ${overlayAlpha})), url("${d.bg_image_url}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
    }
  }
  return {
    backgroundColor: d.bg_color,
    backgroundImage: `radial-gradient(circle at 10% 20%, ${hexToRgba(d.primary_color, 0.08)} 0%, transparent 40%), radial-gradient(circle at 90% 80%, ${hexToRgba(d.accent_pink, 0.07)} 0%, transparent 40%), radial-gradient(circle at 50% 50%, ${hexToRgba(d.secondary_color, 0.04)} 0%, transparent 60%)`,
  }
}

export function getBannerInlineStyle(design) {
  const d = mergeSiteDesign(design)
  const padMap = {
    compact: '12px 14px',
    normal: '16px 18px',
    large: '26px 26px',
  }
  const minHMap = {
    compact: '130px',
    normal: '170px',
    large: '220px',
  }

  const style = {
    padding: padMap[d.banner_padding] || padMap.normal,
    minHeight: minHMap[d.banner_padding] || minHMap.normal,
    borderColor: hexToRgba(d.banner_border_color || d.primary_color, 0.6),
    textAlign: d.banner_text_align === 'left' ? 'left' : 'center',
    boxShadow: d.card_glow_enabled
      ? `0 0 32px ${hexToRgba(d.banner_border_color || d.primary_color, 0.25)}, 0 0 60px ${hexToRgba(d.accent_pink, 0.12)}, inset 0 0 42px ${hexToRgba(d.primary_color, 0.08)}`
      : '0 8px 24px rgba(0,0,0,0.35)',
  }

  if (d.banner_image_url) {
    const overlay = Math.min(0.9, Math.max(0, (Number(d.banner_overlay_opacity) || 55) / 100))
    style.backgroundImage = `linear-gradient(rgba(7, 11, 30, ${overlay}), rgba(7, 11, 30, ${overlay})), url("${d.banner_image_url}")`
    style.backgroundSize = 'cover'
    style.backgroundPosition = 'center'
    style.backgroundRepeat = 'no-repeat'
  } else if (d.design_preset === 'minimal') {
    style.background = hexToRgba(d.card_bg_color, 0.92)
  } else if (d.design_preset === 'neon-glow') {
    style.background = `radial-gradient(circle at 12% 18%, ${hexToRgba(d.primary_color, 0.34)} 0%, transparent 48%), radial-gradient(circle at 88% 82%, ${hexToRgba(d.accent_pink, 0.32)} 0%, transparent 50%), linear-gradient(135deg, ${d.bg_color} 0%, ${d.card_bg_color} 55%, #1a0d38 100%)`
  }

  return style
}

export function getPrimaryButtonStyle(design) {
  const d = mergeSiteDesign(design)
  if (d.button_style === 'solid') {
    return {
      background: d.primary_color,
      color: d.button_text_color,
      borderColor: d.primary_color,
      boxShadow: d.card_glow_enabled ? `0 4px 18px ${hexToRgba(d.primary_color, 0.35)}` : 'none',
    }
  }
  if (d.button_style === 'outline') {
    return {
      background: 'transparent',
      color: d.primary_color,
      borderColor: d.primary_color,
      boxShadow: 'none',
    }
  }
  return {
    background: `linear-gradient(135deg, ${d.primary_color}, ${d.secondary_color})`,
    color: d.button_text_color,
    boxShadow: d.card_glow_enabled ? `0 4px 20px ${hexToRgba(d.primary_color, 0.3)}` : 'none',
  }
}

export function getNoticeCardPalette(type) {
  switch (type) {
    case 'warning':
      return { bg: 'rgba(245, 158, 11, 0.14)', border: 'rgba(245, 158, 11, 0.55)', color: '#fde68a' }
    case 'success':
      return { bg: 'rgba(16, 185, 129, 0.14)', border: 'rgba(16, 185, 129, 0.55)', color: '#a7f3d0' }
    case 'urgent':
      return { bg: 'rgba(239, 68, 68, 0.15)', border: 'rgba(239, 68, 68, 0.6)', color: '#fecaca' }
    default:
      return { bg: 'rgba(0, 242, 254, 0.12)', border: 'rgba(0, 242, 254, 0.45)', color: '#cffafe' }
  }
}

export function isDesignCustomized(design) {
  if (!design) return false
  return Object.keys(DEFAULT_SITE_DESIGN).some(k => design[k] !== DEFAULT_SITE_DESIGN[k])
}
