import { useState } from 'react'
import {
  mergeSiteDesign,
  getDesignCssVars,
  getBackgroundCss,
  getBannerInlineStyle,
  getPrimaryButtonStyle,
  getLogoBorderRadius,
  getNoticeCardPalette,
  hexToRgba,
} from '../utils/siteDesign.js'

const SAMPLE_GAMES = [
  { name: 'Free Fire', category: 'Battle Royale', img: '/assets/games/freefire.svg' },
  { name: 'PUBG Mobile', category: 'Battle Royale', img: '/assets/games/pubg.svg' },
  { name: 'Mobile Legends', category: 'MOBA', img: '/assets/games/mlbb.svg' },
]

function PreviewOfferBanner({ d }) {
  if (!d.offer_enabled) return null
  return (
    <div
      className="site-offer-banner"
      style={{
        background: `linear-gradient(135deg, ${d.offer_bg_start}, ${d.offer_bg_end})`,
        color: d.offer_text_color,
        borderRadius: 'var(--radius-md)',
        margin: '12px 0',
      }}
    >
      <div className="site-offer-content">
        {d.offer_badge && <span className="site-offer-badge">{d.offer_badge}</span>}
        <h3 className="site-offer-title" style={{ color: d.offer_text_color }}>{d.offer_title}</h3>
        {d.offer_description && (
          <p className="site-offer-desc" style={{ color: d.offer_text_color }}>{d.offer_description}</p>
        )}
      </div>
      {d.offer_button_text && (
        <span className="site-offer-btn" style={{ color: d.offer_bg_start }}>
          {d.offer_button_text} →
        </span>
      )}
    </div>
  )
}

function PreviewNoticeCard({ d }) {
  if (!d.notice_card_enabled || !d.notice_card_text) return null
  const pal = getNoticeCardPalette(d.notice_card_type)
  return (
    <div
      style={{
        margin: '12px 0',
        padding: '12px 16px',
        borderRadius: 'var(--radius-md)',
        background: pal.bg,
        border: `1px solid ${pal.border}`,
        color: pal.color,
      }}
    >
      {d.notice_card_title && <div style={{ fontWeight: 800, marginBottom: 4 }}>{d.notice_card_title}</div>}
      <div style={{ fontSize: '0.9rem', whiteSpace: 'pre-wrap' }}>{d.notice_card_text}</div>
    </div>
  )
}

export default function CustomerSitePreview({ design, onClose }) {
  const [viewport, setViewport] = useState('desktop')
  const d = mergeSiteDesign(design)
  const cssVars = getDesignCssVars(d)
  const bgStyle = getBackgroundCss(d)
  const bannerStyle = getBannerInlineStyle(d)
  const primaryBtnStyle = getPrimaryButtonStyle(d)
  const logoRadius = getLogoBorderRadius(d.logo_radius)
  const isMobile = viewport === 'mobile'

  return (
    <div className="we-preview-backdrop" role="dialog" aria-modal="true" aria-label="Website Live Preview">
      <div className="we-preview-shell">
        <div className="we-preview-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <strong style={{ color: '#fff', fontSize: '0.95rem' }}>👁 Live Customer Website Preview</strong>
            <span className="we-preview-pill">Draft — Not saved yet</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className={`we-vp-btn ${viewport === 'desktop' ? 'active' : ''}`}
              onClick={() => setViewport('desktop')}
            >
              💻 Desktop
            </button>
            <button
              type="button"
              className={`we-vp-btn ${viewport === 'mobile' ? 'active' : ''}`}
              onClick={() => setViewport('mobile')}
            >
              📱 Mobile
            </button>
            <button type="button" className="btn btn-danger btn-sm" onClick={onClose}>
              ✕ Close
            </button>
          </div>
        </div>

        <div className="we-preview-stage">
          <div
            className={`we-preview-frame ${isMobile ? 'mobile' : 'desktop'}`}
            style={{
              ...cssVars,
              ...bgStyle,
              fontSize: `${d.base_font_size}px`,
              fontFamily: 'var(--font-body)',
              color: d.heading_color,
            }}
          >
            {/* Notice / Announcement Bar */}
            {d.notice_bar_enabled && (
              <div
                style={{
                  background: d.notice_bar_bg_color,
                  color: d.notice_bar_text_color,
                  padding: '8px 14px',
                  fontSize: `${d.notice_font_size}px`,
                  borderBottom: `1px solid ${hexToRgba(d.primary_color, 0.25)}`,
                  overflow: 'hidden',
                }}
              >
                <div className={d.notice_marquee ? 'site-marquee-track' : ''} style={{ fontWeight: 600 }}>
                  <span className="live-dot" style={{ marginRight: 8 }}></span>
                  {d.notice_bar_text}
                </div>
              </div>
            )}

            {/* Navbar */}
            <div
              style={{
                background: hexToRgba(d.navbar_bg_color, 0.96),
                borderBottom: '1px solid var(--border-color)',
                padding: '12px 16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <img
                  src={d.logo_url || '/assets/logo.svg'}
                  alt="Logo"
                  style={{ height: `${Math.min(isMobile ? 42 : 72, d.logo_height)}px`, width: 'auto', borderRadius: logoRadius, objectFit: 'contain' }}
                  onError={e => { e.currentTarget.src = '/assets/logo.svg' }}
                />
                {d.show_logo_text && (
                  <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, color: d.primary_color, fontSize: '1rem' }}>
                    {d.logo_text}
                  </span>
                )}
              </div>
              {!isMobile && (
                <div style={{ display: 'flex', gap: 14, color: d.muted_text_color, fontSize: '0.85rem', fontWeight: 600 }}>
                  <span>🎮 Games</span>
                  <span>📦 Orders</span>
                  <span>⭐ Features</span>
                  <span>💳 Payment</span>
                </div>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <span className="btn btn-outline btn-sm" style={{ pointerEvents: 'none', color: d.heading_color }}>Login</span>
                <span className="btn btn-primary btn-sm" style={{ ...primaryBtnStyle, pointerEvents: 'none' }}>Register</span>
              </div>
            </div>

            {/* Main Content */}
            <div style={{ padding: isMobile ? '12px' : '18px 20px' }}>
              {d.offer_position === 'top' && <PreviewOfferBanner d={d} />}

              {/* Hero Split */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isMobile ? '1fr' : (d.show_why_panel ? '1.35fr 0.72fr 0.93fr' : '1.6fr 0.8fr'),
                  gap: 12,
                  alignItems: 'stretch',
                }}
              >
                <div
                  className={`ff-promo-banner ff-compact-banner ${d.banner_show_corners ? '' : 'we-no-corners'}`}
                  style={bannerStyle}
                >
                  <div style={{ position: 'relative', zIndex: 2 }}>
                    <h2
                      style={{
                        fontFamily: 'var(--font-heading)',
                        fontWeight: 900,
                        letterSpacing: `${d.letter_spacing}px`,
                        textTransform: d.hero_text_transform,
                        marginBottom: 6,
                        lineHeight: 1.08,
                        textAlign: d.banner_text_align,
                      }}
                    >
                      <span
                        style={{
                          display: 'block',
                          fontSize: `${isMobile ? Math.round(d.hero_top_font_size * 0.65) : d.hero_top_font_size}px`,
                          color: d.primary_color,
                          textShadow: d.card_glow_enabled ? `0 0 14px ${hexToRgba(d.primary_color, 0.55)}` : 'none',
                        }}
                      >
                        {d.hero_top_text}
                      </span>
                      <span
                        style={{
                          display: 'block',
                          fontSize: `${isMobile ? Math.round(d.hero_main_font_size * 0.62) : d.hero_main_font_size}px`,
                          color: d.accent_gold,
                          textShadow: d.card_glow_enabled ? `0 0 14px ${hexToRgba(d.accent_gold, 0.45)}` : 'none',
                        }}
                      >
                        {d.hero_main_text}
                        {d.hero_highlight_text ? (
                          <>
                            <br />
                            {d.hero_highlight_text}
                          </>
                        ) : null}
                      </span>
                    </h2>
                    <p
                      style={{
                        color: d.body_text_color,
                        fontSize: `${isMobile ? Math.max(12, d.hero_desc_font_size - 2) : d.hero_desc_font_size}px`,
                        lineHeight: 1.48,
                        fontWeight: 600,
                        textAlign: d.banner_text_align,
                      }}
                    >
                      {d.hero_desc_text}
                    </p>
                  </div>
                </div>

                {/* Middle buttons */}
                <div className="top-board" style={{ borderRadius: 'var(--radius-md)' }}>
                  <div className="top-up-cta-btn" style={primaryBtnStyle}>{d.cta_topup_text}</div>
                  <div className="top-order-cta-btn">{d.cta_order_text}</div>
                  <div className="top-social-panel">
                    <div className="top-social-title" style={{ color: d.primary_color }}>{d.connect_title}</div>
                    <div className="top-social-links">
                      <span className="top-social-btn social-wa">💬 WhatsApp</span>
                      <span className="top-social-btn social-tt">🎵 TikTok</span>
                    </div>
                  </div>
                </div>

                {/* Right Why panel */}
                {d.show_why_panel && (
                  <div className="why-topup-panel" style={{ borderRadius: 'var(--radius-md)' }}>
                    <div className="why-panel-header">
                      <h2 className="why-panel-title" style={{ color: d.primary_color }}>{d.why_title}</h2>
                    </div>
                    <div className="why-features-grid">
                      {[
                        ['📞', 'Support 24/7'],
                        ['⚡', 'Instant Delivery'],
                        ['🛡️', '100% Safe'],
                        ['💳', 'Nepal Payments'],
                      ].map(([icon, title]) => (
                        <div key={title} className="feature-card why-feature-card">
                          <span className="feature-icon">{icon}</span>
                          <div className="why-feature-text">
                            <h3 style={{ color: d.heading_color }}>{title}</h3>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {d.show_top_strip && (
                <div
                  className="top-full-strip"
                  style={{
                    fontSize: `${isMobile ? Math.max(11, Math.round(d.strip_font_size * 0.65)) : d.strip_font_size}px`,
                    color: d.heading_color,
                    borderColor: hexToRgba(d.accent_gold, 0.35),
                    borderRadius: 'var(--radius-sm)',
                  }}
                >
                  {d.strip_text}
                </div>
              )}

              <PreviewNoticeCard d={d} />
              {d.offer_position === 'above-games' && <PreviewOfferBanner d={d} />}

              {/* Games Section Preview */}
              <div style={{ marginTop: 18 }}>
                <h2
                  className="section-title"
                  style={{
                    fontSize: `${d.section_title_font_size}px`,
                    color: d.heading_color,
                    textAlign: 'center',
                    marginBottom: 14,
                  }}
                >
                  {d.games_section_title}
                </h2>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, 1fr)',
                    gap: 12,
                  }}
                >
                  {SAMPLE_GAMES.map(g => (
                    <div
                      key={g.name}
                      className="game-card"
                      style={{
                        background: 'var(--bg-card)',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      <div className="game-card-media" style={{ height: 110 }}>
                        <img src={g.img} alt={g.name} />
                        <span className="game-badge">⚡ Instant</span>
                      </div>
                      <div className="game-card-content" style={{ padding: 12 }}>
                        <h3 className="game-name" style={{ color: d.heading_color, fontSize: '1rem' }}>{g.name}</h3>
                        <p className="game-category" style={{ color: d.muted_text_color }}>{g.category}</p>
                        <div className="game-card-footer">
                          <span className="instant-tag">● 100% Safe</span>
                          <span className="btn btn-primary btn-sm" style={{ ...primaryBtnStyle, pointerEvents: 'none' }}>
                            Top-Up
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {d.offer_position === 'below-games' && <PreviewOfferBanner d={d} />}

              {/* Stats + Payment Preview */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isMobile ? '1fr' : (d.show_stats_panel ? '0.8fr 1.2fr' : '1fr'),
                  gap: 12,
                  marginTop: 18,
                }}
              >
                {d.show_stats_panel && (
                  <div className="stats-float-card compact-stats-card" style={{ background: 'var(--bg-card)', borderRadius: 'var(--radius-md)' }}>
                    <h3 style={{ color: d.primary_color, marginBottom: 8, fontSize: '0.95rem' }}>🏆 Platform Stats</h3>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: '0.82rem' }}>
                      <div><strong style={{ color: d.primary_color }}>41K+</strong> Gamers</div>
                      <div><strong style={{ color: d.accent_pink }}>50K+</strong> Orders</div>
                    </div>
                  </div>
                )}
                <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: 14 }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 700, color: d.primary_color }}>{d.payment_eyebrow}</span>
                  <h3 style={{ fontSize: '1.15rem', color: d.heading_color, marginTop: 2 }}>{d.payment_title}</h3>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8, fontSize: '0.78rem', color: d.muted_text_color }}>
                    <span>🟢 eSewa Personal QR</span>
                    <span>🟣 Khalti Personal QR</span>
                    <span>🔵 NIMB Bank QR</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div
              style={{
                background: d.footer_bg_color,
                borderTop: '1px solid var(--border-color)',
                padding: '18px 20px',
                marginTop: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                <img
                  src={d.logo_url || '/assets/logo.svg'}
                  alt="Footer Logo"
                  style={{ height: 34, borderRadius: logoRadius, objectFit: 'contain' }}
                  onError={e => { e.currentTarget.src = '/assets/logo.svg' }}
                />
                {d.show_logo_text && (
                  <strong style={{ color: d.primary_color }}>{d.logo_text}</strong>
                )}
              </div>
              <p style={{ color: d.muted_text_color, fontSize: '0.8rem', marginBottom: 10 }}>{d.footer_desc}</p>
              <div style={{ color: d.muted_text_color, fontSize: '0.75rem', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: 8 }}>
                {d.footer_copyright}
              </div>
            </div>

            {/* Popup notice indicator inside preview */}
            {d.notice_popup_enabled && d.notice_card_text && (
              <div style={{ padding: '10px 16px', background: 'rgba(245, 158, 11, 0.14)', borderTop: '1px solid rgba(245,158,11,0.45)', fontSize: '0.8rem', color: '#fde68a' }}>
                🔔 Popup Notice Enabled: Customers will also see <strong>{d.notice_card_title}</strong> in a popup when opening the site.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
