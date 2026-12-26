const DEFAULT_SITE_DESIGN = Object.freeze({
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
    logo_url: '/assets/logo.svg',
    logo_height: 42,
    logo_radius: 'none',
    show_logo_text: false,
    logo_text: 'THAKURI TOPUP',

    // 3. Text / Letter
    hero_top_text: 'WELCOME TO',
    hero_main_text: 'THAKURI TOP UP CENTER',
    hero_highlight_text: '100',
    hero_desc_text: 'Free Fire Diamonds, PUBG UC, Mobile Legends, Roblox Robux र Clash of Clans Gems तुरुन्तै लोड गर्नुहोस्। eSewa, Khalti र Mobile Banking बाट 2 देखि 5 मिनेटभित्र 100% सुरक्षित टप-अप!',
    connect_title: 'CONNECT US',
    why_title: '⭐ why thakuri topup?',
    payment_eyebrow: '💳 PAYMENT OPTIONS',
    payment_title: 'Payment Methods',
    footer_desc: 'THAKURI TOPUP CENTER100 - नेपालको अधिकारिक र सबैभन्दा विश्वसनीय गेमिङ टप-अप प्लेटफर्म। हामी Free Fire, PUBG, MLBB, Roblox तथा Clash of Clans मा छिटो र १००% सुरक्षित टप-अप प्रदान गर्दछौं।',
    footer_copyright: '© 2026 THAKURI TOPUP CENTER100. All Rights Reserved.',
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
    notice_bar_text: '🔥 स्वागत छ! THAKURI TOPUP CENTER100 मा 100% Safe र Instant Game Top-Up सेवा उपलब्ध छ।',
    notice_bar_bg_color: '#111424',
    notice_bar_text_color: '#00f2fe',
    notice_marquee: false,
    notice_card_enabled: false,
    notice_card_title: '📢 महत्त्वपूर्ण सूचना / Notice',
    notice_card_text: '',
    notice_card_type: 'info',
    notice_popup_enabled: false
});

const ENUMS = {
    banner_padding: ['compact', 'normal', 'large'],
    logo_radius: ['none', 'rounded', 'circle'],
    font_family: ['default', 'modern', 'rajdhani', 'inter', 'serif'],
    hero_text_transform: ['uppercase', 'none', 'capitalize'],
    bg_mode: ['default', 'solid', 'gradient', 'image'],
    design_preset: ['cyberpunk', 'minimal', 'neon-glow', 'glass', 'sharp-esports'],
    border_radius: ['sharp', 'default', 'rounded'],
    button_style: ['gradient', 'solid', 'outline'],
    banner_text_align: ['center', 'left'],
    offer_position: ['top', 'above-games', 'below-games'],
    notice_card_type: ['info', 'warning', 'success', 'urgent']
};

const COLOR_KEYS = new Set([
    'banner_border_color',
    'primary_color',
    'secondary_color',
    'accent_gold',
    'accent_pink',
    'heading_color',
    'body_text_color',
    'muted_text_color',
    'button_text_color',
    'bg_color',
    'bg_gradient_start',
    'bg_gradient_end',
    'navbar_bg_color',
    'card_bg_color',
    'footer_bg_color',
    'card_border_color',
    'offer_bg_start',
    'offer_bg_end',
    'offer_text_color',
    'notice_bar_bg_color',
    'notice_bar_text_color'
]);

const NUMBER_RANGES = {
    banner_overlay_opacity: [0, 90],
    logo_height: [28, 72],
    letter_spacing: [-1, 6],
    base_font_size: [13, 20],
    notice_font_size: [11, 18],
    hero_top_font_size: [20, 56],
    hero_main_font_size: [18, 52],
    hero_desc_font_size: [12, 22],
    section_title_font_size: [16, 40],
    strip_font_size: [12, 32],
    bg_gradient_angle: [0, 360],
    bg_image_overlay: [0, 95],
    card_bg_opacity: [30, 100]
};

const URL_KEYS = new Set([
    'banner_image_url',
    'logo_url',
    'bg_image_url'
]);

const LINK_KEYS = new Set([
    'offer_button_link'
]);

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function sanitizeColor(value, fallback) {
    if (typeof value !== 'string') return fallback;
    const trimmed = value.trim();
    return HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function sanitizeImageUrl(value, fallback) {
    if (typeof value !== 'string') return fallback;
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (trimmed.length > 1000) return fallback;
    if (/^\/(api\/media|assets|images)\/[a-zA-Z0-9._\-\/]+$/.test(trimmed) && !trimmed.includes('..')) {
        return trimmed;
    }
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            return trimmed;
        }
    } catch {
        return fallback;
    }
    return fallback;
}

function sanitizeLink(value, fallback) {
    if (typeof value !== 'string') return fallback;
    const trimmed = value.trim();
    if (!trimmed) return '#games';
    if (trimmed.length > 500) return fallback;
    if (/^#[a-zA-Z0-9_\-]+$/.test(trimmed)) return trimmed;
    if (/^\/[a-zA-Z0-9._\-\/]*$/.test(trimmed) && !trimmed.startsWith('//')) return trimmed;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            return trimmed;
        }
    } catch {
        return fallback;
    }
    return fallback;
}

function sanitizeNumber(value, min, max, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.round(num)));
}

function sanitizeString(value, fallback, maxLen = 600) {
    if (typeof value !== 'string') return fallback;
    return value.slice(0, maxLen).trim();
}

function mergeAndSanitizeSiteDesign(raw) {
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const result = {};

    for (const [key, defaultValue] of Object.entries(DEFAULT_SITE_DESIGN)) {
        const incoming = source[key];
        if (incoming === undefined || incoming === null) {
            result[key] = defaultValue;
            continue;
        }

        if (typeof defaultValue === 'boolean') {
            result[key] = typeof incoming === 'boolean'
                ? incoming
                : (incoming === 1 || incoming === '1' || incoming === 'true');
        } else if (COLOR_KEYS.has(key)) {
            result[key] = sanitizeColor(incoming, defaultValue);
        } else if (URL_KEYS.has(key)) {
            result[key] = sanitizeImageUrl(incoming, defaultValue);
        } else if (LINK_KEYS.has(key)) {
            result[key] = sanitizeLink(incoming, defaultValue);
        } else if (ENUMS[key]) {
            result[key] = ENUMS[key].includes(incoming) ? incoming : defaultValue;
        } else if (NUMBER_RANGES[key]) {
            const [min, max] = NUMBER_RANGES[key];
            result[key] = sanitizeNumber(incoming, min, max, defaultValue);
        } else {
            const maxLen = key.includes('desc') || key.includes('text') ? 800 : 200;
            result[key] = sanitizeString(incoming, defaultValue, maxLen);
        }
    }

    return result;
}

module.exports = {
    DEFAULT_SITE_DESIGN,
    mergeAndSanitizeSiteDesign
};
