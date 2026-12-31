import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import Navbar from '../components/Navbar.jsx'
import Footer from '../components/Footer.jsx'
import AuthModal from '../components/AuthModal.jsx'
import TopupModal from '../components/TopupModal.jsx'
import UserProfileModal from '../components/UserProfileModal.jsx'
import OrderTrackModal from '../components/OrderTrackModal.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { gamesAPI, paymentAPI, siteAPI } from '../services/api.js'
import { getGameLogo } from '../utils/gameLogos.js'
import { createOrderSocket } from '../utils/wsClient.js'
import {
  DEFAULT_SITE_DESIGN,
  mergeSiteDesign,
  normalizeCustomerBrandText,
  normalizeCustomerSiteDesign,
  getDesignCssVars,
  getBackgroundCss,
  getBannerInlineStyle,
  getPrimaryButtonStyle,
  getNoticeCardPalette,
  sanitizeSafeLink,
  hexToRgba,
} from '../utils/siteDesign.js'

function OfferBanner({ d }) {
  if (!d.offer_enabled) return null
  const href = sanitizeSafeLink(d.offer_button_link)
  return (
    <div className="container" style={{ marginTop: 14, marginBottom: 14 }}>
      <div
        className="site-offer-banner"
        style={{
          background: `linear-gradient(135deg, ${d.offer_bg_start}, ${d.offer_bg_end})`,
          color: d.offer_text_color,
          borderRadius: 'var(--radius-md)',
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
          <a
            href={href}
            className="site-offer-btn"
            style={{ color: d.offer_bg_start }}
            {...(href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}
          >
            {d.offer_button_text} →
          </a>
        )}
      </div>
    </div>
  )
}

function NoticeCard({ d }) {
  if (!d.notice_card_enabled || !d.notice_card_text) return null
  const pal = getNoticeCardPalette(d.notice_card_type)
  return (
    <div
      className="we-notice-card-box"
      style={{
        marginBottom: 18,
        padding: '14px 18px',
        borderRadius: 'var(--radius-md)',
        background: pal.bg,
        border: `1px solid ${pal.border}`,
        color: pal.color,
      }}
    >
      {d.notice_card_title && <div style={{ fontWeight: 800, marginBottom: 4 }}>{d.notice_card_title}</div>}
      <div style={{ fontSize: '0.92rem', whiteSpace: 'pre-wrap' }}>{d.notice_card_text}</div>
    </div>
  )
}

export default function HomePage() {
  const [games, setGames] = useState([])
  const [gamesLoading, setGamesLoading] = useState(true)
  const [gamesError, setGamesError] = useState(false)
  const [ordersPaused, setOrdersPaused] = useState(false)
  const [authModal, setAuthModal] = useState(null) // 'login' | 'register' | null
  const [topupGame, setTopupGame] = useState(null)
  const [pendingTopupGame, setPendingTopupGame] = useState(null)
  const [showProfile, setShowProfile] = useState(false)
  const [showTrackOrder, setShowTrackOrder] = useState(false)
  const [siteInfo, setSiteInfo] = useState(null)
  const [siteDesign, setSiteDesign] = useState(() => mergeSiteDesign(DEFAULT_SITE_DESIGN))
  const [noticePopupDismissed, setNoticePopupDismissed] = useState(false)
  const { showToast } = useToast()
  const { currentUser } = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    if (!currentUser) return
    const token = localStorage.getItem('tk_token')
    if (!token) return
    const client = createOrderSocket({
      token,
      onMessage: (data) => {
        if (data.type === 'order_message' && data.orderId && data.message) {
          if (data.message.sender === 'admin' && !showProfile) {
            showToast(`📩 Admin reply (#${data.orderId}): ${data.message.text}`, 'info')
          }
        } else if (data.type === 'order_updated' && data.order) {
          if (data.order.payment_verified === 'verified') {
            showToast(`✅ Payment verified for Order #${data.order.id}!`, 'success')
          }
        }
      },
    })
    return () => client.close()
  }, [currentUser, showProfile])

  useEffect(() => {
    fetchGames()
    fetchSiteInfo()

    // Auto-verify Khalti callback redirect (?khalti_order=TK-...&pidx=...)
    const params = new URLSearchParams(window.location.search)
    const khaltiOrder = params.get('khalti_order') || params.get('purchase_order_id')
    const pidx = params.get('pidx')
    if (khaltiOrder && pidx) {
      paymentAPI.verifyKhalti({ order_id: khaltiOrder, pidx })
        .then(({ data }) => {
          if (data.verified) {
            showToast(`✅ Khalti payment verified for Order #${khaltiOrder}!`, 'success')
          } else {
            showToast(data.message || `Order #${khaltiOrder} payment is pending.`, 'warning')
          }
        })
        .catch(() => showToast('Khalti verification check failed.', 'error'))
        .finally(() => {
          window.history.replaceState({}, '', window.location.pathname)
        })
    }

    // Listen for openTopup events from Footer
    const handler = e => openTopupBySlug(e.detail.slug)
    window.addEventListener('openTopup', handler)
    return () => window.removeEventListener('openTopup', handler)
  }, [])

  const gamesRef = useRef([])

  async function fetchSiteInfo() {
    try {
      const { data } = await siteAPI.getInfo()
      if (data && data.success) {
        setSiteInfo({
          ...data,
          site_name: normalizeCustomerBrandText(data.site_name),
          announcement: normalizeCustomerBrandText(data.announcement),
        })
        if (data.website_design) {
          setSiteDesign(normalizeCustomerSiteDesign(data.website_design))
        }
      }
    } catch {}
  }

  async function fetchGames(attempt = 0) {
    const CACHE_KEY = 'tk_cached_games_v1'
    if (attempt === 0) {
      setGamesError(false)
      try {
        const cachedRaw = localStorage.getItem(CACHE_KEY)
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw)
          if (Array.isArray(cached?.games) && cached.games.length > 0) {
            gamesRef.current = cached.games
            setGames(cached.games)
            setGamesLoading(false)
          }
        }
      } catch {}
    }

    try {
      const { data } = await gamesAPI.getAll()
      if (data.success && Array.isArray(data.games)) {
        gamesRef.current = data.games
        setGames(data.games)
        setOrdersPaused(Boolean(data.orders_paused))
        setGamesError(false)
        setGamesLoading(false)
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify({ games: data.games, updatedAt: Date.now() }))
        } catch {}
        return
      }
    } catch {
      if (attempt < 2) {
        setTimeout(() => fetchGames(attempt + 1), 1500 * (attempt + 1))
        return
      }
      setGamesError(true)
      if (gamesRef.current.length === 0) {
        showToast('Error loading games. Please check your internet connection.', 'error')
      }
    }
    setGamesLoading(false)
  }

  function openTopupBySlug(slug) {
    const game = gamesRef.current.find(g => g.slug === slug)
    if (game) setTopupGame(game)
  }

  const d = siteDesign
  const cssVars = getDesignCssVars(d)
  const bgStyle = getBackgroundCss(d)
  const bannerStyle = getBannerInlineStyle(d)
  const primaryBtnStyle = getPrimaryButtonStyle(d)
  const whatsappNumber = siteInfo?.whatsapp || '9717877741'
  const facebookHandle = siteInfo?.facebook || 'THAKURITOPUPCENTER100'
  const tiktokHandle = siteInfo?.tiktok || 'THAKURITOPUPCENTER100'

  useEffect(() => {
    const root = document.documentElement
    const entries = Object.entries(cssVars)
    for (const [k, v] of entries) {
      root.style.setProperty(k, v)
    }
    return () => {
      for (const [k] of entries) {
        root.style.removeProperty(k)
      }
    }
  }, [cssVars])

  const renderWhyPanel = (panelId, extraClass = '') => (
    <div className={`why-topup-panel ${extraClass}`.trim()} id={panelId}>
      <div className="why-panel-header">
        <h2 className="why-panel-title" style={{ color: d.heading_color }}>{d.why_title}</h2>
      </div>
      <div className="why-features-grid">
        {[
          { icon: '📞', title: 'Support 24/7', desc: 'Online WhatsApp Support' },
          { icon: '⚡', title: 'Instant Delivery', desc: '2-5 Min Automated' },
          { icon: '🛡️', title: '100% Safe & Legal', desc: 'Direct Player ID Topup' },
          { icon: '💳', title: 'Nepal Payments', desc: 'eSewa • Khalti • Fonepay' },
        ].map(f => (
          <div key={f.title} className="feature-card why-feature-card">
            <span className="feature-icon">{f.icon}</span>
            <div className="why-feature-text">
              <h3>{f.title}</h3>
              <p>{f.desc}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )

  return (
    <div
      className="customer-site-root"
      style={{
        ...cssVars,
        ...bgStyle,
        minHeight: '100vh',
        fontSize: `${d.base_font_size}px`,
        fontFamily: 'var(--font-body)',
        color: d.heading_color,
      }}
    >
      <Navbar
        onOpenAuth={mode => setAuthModal(mode)}
        onOpenProfile={() => setShowProfile('profile')}
        onOpenOrders={() => setShowProfile('orders')}
        onOpenTrack={() => setShowTrackOrder(true)}
        siteDesign={d}
        siteInfo={siteInfo}
      />

      {d.offer_position === 'top' && <OfferBanner d={d} />}

      {/* ===== TOP SPLIT: LEFT (BIG THAKURI TOP UP 100) + RIGHT (small why thakuri topup) ===== */}
      <section className="ff-promo-section" id="ff-passes" style={{ padding: '18px 0 12px' }}>
        <div className="container">
          <div
            className="top-split-grid"
            style={!d.show_why_panel ? { gridTemplateColumns: '1.5fr 0.7fr' } : undefined}
          >
            {/* Left Side: Ultra-Half Welcome Banner with BIG CAPITAL LETTERS */}
            <div
              className={`ff-promo-banner ff-compact-banner ${d.banner_show_corners ? '' : 'we-no-corners'}`}
              style={bannerStyle}
            >
              <div className="ff-promo-content">
                <h2
                  className="ff-promo-title ff-compact-title"
                  style={{
                    marginBottom: 4,
                    letterSpacing: `${d.letter_spacing}px`,
                    textTransform: d.hero_text_transform,
                    textAlign: d.banner_text_align,
                  }}
                >
                  <span
                    className="ff-glow"
                    style={{
                      fontSize: `${d.hero_top_font_size}px`,
                      color: d.primary_color,
                      textShadow: d.card_glow_enabled ? `0 0 16px ${hexToRgba(d.primary_color, 0.55)}` : 'none',
                    }}
                  >
                    {d.hero_top_text}
                  </span>
                  <span
                    className="ff-glow-gold"
                    style={{
                      fontSize: `${d.hero_main_font_size}px`,
                      color: d.accent_gold,
                      textShadow: d.card_glow_enabled ? `0 0 16px ${hexToRgba(d.accent_gold, 0.45)}` : 'none',
                    }}
                  >
                    <span className="ff-nowrap-line">{d.hero_main_text}</span>
                    {d.hero_highlight_text ? (
                      <>
                        <br />
                        {d.hero_highlight_text}
                      </>
                    ) : null}
                  </span>
                </h2>
                <p
                  className="ff-compact-desc"
                  style={{
                    color: d.body_text_color,
                    fontSize: `${d.hero_desc_font_size}px`,
                    textAlign: d.banner_text_align,
                  }}
                >
                  {d.hero_desc_text}
                </p>
              </div>
            </div>

            {/* Middle: WhatsApp, TikTok & Facebook Links */}
            <div className="top-board">
              <a
                href="#games"
                className="top-up-cta-btn"
                style={primaryBtnStyle}
                onClick={() => { window.location.hash = '#games'; }}
              >
                {d.cta_topup_text}
              </a>

              <button
                type="button"
                className="top-order-cta-btn"
                onClick={() => {
                  if (currentUser) {
                    setShowProfile('orders')
                  } else {
                    setShowTrackOrder(true)
                  }
                }}
              >
                {d.cta_order_text}
              </button>

              <div className="top-social-panel">
                <div className="top-social-title" style={{ color: d.primary_color }}>{d.connect_title}</div>
                <div className="top-social-links">
                  <a
                    href={`https://wa.me/977${whatsappNumber.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="top-social-btn social-wa"
                  >
                    <span>💬</span>
                    <span>WhatsApp</span>
                  </a>
                  <a
                    href={`https://tiktok.com/@${tiktokHandle}`}
                    target="_blank"
                    rel="noreferrer"
                    className="top-social-btn social-tt"
                  >
                    <span>🎵</span>
                    <span>TikTok</span>
                  </a>
                  <a
                    href={`https://facebook.com/${facebookHandle}`}
                    target="_blank"
                    rel="noreferrer"
                    className="top-social-btn social-fb"
                  >
                    <span>🔵</span>
                    <span>Facebook</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Right Side: Ultra-Half Why THAKURI TOPUP in small letters */}
            {d.show_why_panel && renderWhyPanel('features', 'why-topup-desktop')}
          </div>
          {d.show_top_strip && (
            <div className="top-full-strip" style={{ fontSize: `${d.strip_font_size}px` }}>
              {d.strip_text}
            </div>
          )}
        </div>
      </section>

      {d.offer_position === 'above-games' && <OfferBanner d={d} />}

      {/* Games Section */}
      <section className="games-section" id="games" style={{ paddingTop: 14 }}>
        <div className="container">
          <NoticeCard d={d} />

          <div className="section-header" style={{ marginBottom: 24 }}>
            <h2 className="section-title" style={{ fontSize: `${d.section_title_font_size}px`, color: d.heading_color }}>
              {d.games_section_title}
            </h2>
          </div>

          {ordersPaused && (
            <div
              role="status"
              style={{
                marginBottom: 18,
                padding: '14px 18px',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.45)',
                color: '#fecaca',
                textAlign: 'center',
                fontWeight: 700,
              }}
            >
              ⏸ Service Temporarily Paused — New orders are temporarily paused. Please try again later.
            </div>
          )}

          {gamesLoading ? (
            <div className="loading-spinner"><div className="spinner"></div> Loading games...</div>
          ) : (
            <div className="games-grid">
              <div
                key="contact-support-topup"
                className="game-card"
                role="button"
                tabIndex={0}
                onClick={() => navigate('/support-topup')}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    navigate('/support-topup')
                  }
                }}
                style={{ cursor: 'pointer', borderColor: 'rgba(0, 240, 255, 0.5)' }}
              >
                <div className="game-card-media">
                  <img
                    src="/assets/logo.png"
                    alt="CONTACT CUSTOMER SUPPORT ONLY TOP UP"
                    onError={e => { e.currentTarget.onerror = null; e.currentTarget.src = '/assets/games/freefire.svg' }}
                    style={{ objectFit: 'contain', padding: '16px', background: 'linear-gradient(135deg, #13203d, #0b1224)' }}
                  />
                </div>
                <div className="game-card-content">
                  <span className="game-badge" style={{ background: 'rgba(0, 240, 255, 0.18)', color: 'var(--primary-cyan)' }}>
                    💬 Manual Support
                  </span>
                  <h3 className="game-name">CONTACT CUSTOMER SUPPORT ONLY TOP UP</h3>
                  <p className="game-category">Free Fire (Level Up Pass) • PUBG • MLBB • Blood Strike</p>
                  <div className="game-card-footer">
                    <span className="instant-tag">● Direct WhatsApp Top-Up</span>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={primaryBtnStyle}
                    >
                      Top-Up
                    </button>
                  </div>
                </div>
              </div>

              {games.filter(g => g.slug !== 'all-mix').length === 0 ? (
                <div style={{ gridColumn: '1/-1', textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                  <p style={{ marginBottom: gamesError ? 14 : 0 }}>
                    {gamesError ? 'Unable to load games right now. Please check your internet connection.' : 'No other games available yet.'}
                  </p>
                  {gamesError && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setGamesLoading(true)
                        fetchGames(0)
                      }}
                    >
                      Retry Loading Games
                    </button>
                  )}
                </div>
              ) : games.filter(g => g.slug !== 'all-mix').map(game => {
                const gameUnavailable = game.is_available === false
                const cardDisabled = ordersPaused || gameUnavailable
                return (
                <div key={game.id || game.slug} className="game-card" style={gameUnavailable ? { opacity: 0.72 } : undefined} onClick={() => setTopupGame(game)}>
                  <div className="game-card-media">
                    <img src={getGameLogo(game)} alt={game.name}
                      onError={e => { e.currentTarget.onerror = null; e.currentTarget.src = '/assets/logo.png'; e.currentTarget.style.padding = '14px'; e.currentTarget.style.background = 'linear-gradient(135deg, #1a1f3a, #0f1428)'; }} />
                  </div>
                  <div className="game-card-content">
                    <span className="game-badge" style={gameUnavailable ? { background: 'rgba(239, 68, 68, 0.85)', color: '#fff' } : undefined}>
                      {ordersPaused ? '⏸ Paused' : gameUnavailable ? 'NOT AVAILABLE' : '⚡ Instant'}
                    </span>
                    <h3 className="game-name">{game.name}</h3>
                    <p className="game-category">{game.category || 'Online Game'}</p>
                    <div className="game-card-footer">
                      <span className="instant-tag" style={cardDisabled ? { color: '#fca5a5' } : undefined}>
                        {ordersPaused
                          ? '● Service Temporarily Paused'
                          : gameUnavailable
                            ? '● Currently unavailable for top-up.'
                            : '● 100% Safe Topup'}
                      </span>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        style={gameUnavailable ? { opacity: 0.55, cursor: 'not-allowed' } : primaryBtnStyle}
                        disabled={cardDisabled}
                      >
                        {ordersPaused ? 'Paused' : gameUnavailable ? 'NOT AVAILABLE' : 'Top-Up'}
                      </button>
                    </div>
                  </div>
                </div>
                )
              })}
            </div>
          )}
        </div>
      </section>

      {d.show_why_panel && (
        <section className="why-mobile-section">
          <div className="container">
            {renderWhyPanel('features-mobile')}
          </div>
        </section>
      )}

      {d.offer_position === 'below-games' && <OfferBanner d={d} />}

      {/* Platform Stats (Left) + Payment Methods (Right) */}
      <section className="payment-section" id="payment-methods" style={{ padding: '18px 0' }}>
        <div className="container">
          <div
            className="platform-payment-grid"
            style={!d.show_stats_panel ? { gridTemplateColumns: '1fr' } : undefined}
          >
            {/* Left: Compact Platform Stats (without Accepted Payments inside) */}
            {d.show_stats_panel && (
              <div className="stats-float-card compact-stats-card">
                <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '0.95rem', marginBottom: 12, color: 'var(--primary-cyan)' }}>
                  🏆 Platform Stats
                </h3>
                <div className="stats-grid compact-stats-grid">
                  {[
                    { num: '41K+', label: 'Happy Gamers', cls: '' },
                    { num: '50K+', label: 'Orders Completed', cls: 'pink' },
                    { num: '99.9%', label: 'Success Rate', cls: 'gold' },
                    { num: '24/7', label: 'Online Support', cls: 'green' },
                  ].map(s => (
                    <div key={s.label} className="stat-item">
                      <span className={`stat-num ${s.cls}`}>{s.num}</span>
                      <span className="stat-label">{s.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Right: Payment Methods */}
            <div className="payment-side-panel">
              <div className="section-header" style={{ marginBottom: 12, textAlign: 'left' }}>
                <span className="section-eyebrow">{d.payment_eyebrow}</span>
                <h2 className="section-title" style={{ fontSize: '1.25rem', marginBottom: 0 }}>{d.payment_title}</h2>
              </div>
              <div className="payment-cards-grid compact-payment-grid">
                {[
                  { icon: '🟢', name: 'eSewa Personal QR', desc: 'Scan eSewa Personal QR & pay exact amount' },
                  { icon: '🟣', name: 'Khalti Personal QR', desc: 'Scan Khalti Personal QR & pay exact amount' },
                  { icon: '🔵', name: 'NIMB Bank Personal QR (Fonepay)', desc: 'Scan NIMB Bank Fonepay QR from any bank app' },
                ].map(p => (
                  <div key={p.name} className="payment-card compact-payment-card">
                    <span className="payment-card-icon">{p.icon}</span>
                    <h4>{p.name}</h4>
                    <p>{p.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <Footer siteDesign={d} siteInfo={siteInfo} />

      {/* Floating WhatsApp */}
      {d.show_floating_whatsapp && (
        <a
          href={`https://wa.me/977${whatsappNumber.replace(/\D/g, '')}?text=Hello%20THAKURI%20GAMING%20STORE,%20I%20need%20topup%20help`}
          target="_blank"
          rel="noreferrer"
          className="floating-whatsapp"
          title="Chat on WhatsApp"
        >
          💬
        </a>
      )}

      {/* Popup Notice Modal */}
      {d.notice_popup_enabled && d.notice_card_text && !noticePopupDismissed && (
        <div
          className="we-notice-popup-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setNoticePopupDismissed(true)}
        >
          <div
            className="we-notice-popup-card"
            onClick={e => e.stopPropagation()}
            style={{
              borderColor: getNoticeCardPalette(d.notice_card_type).border,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <strong style={{ color: getNoticeCardPalette(d.notice_card_type).color, fontSize: '1.05rem' }}>
                {d.notice_card_title || '📢 Notice'}
              </strong>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ minHeight: 'auto', padding: '4px 10px' }}
                onClick={() => setNoticePopupDismissed(true)}
              >
                ✕
              </button>
            </div>
            <div style={{ color: d.body_text_color, whiteSpace: 'pre-wrap', lineHeight: 1.55, fontSize: '0.94rem' }}>
              {d.notice_card_text}
            </div>
            <div style={{ marginTop: 16, textAlign: 'right' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={primaryBtnStyle}
                onClick={() => setNoticePopupDismissed(true)}
              >
                OK, Got it
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      {authModal && (
        <AuthModal
          mode={authModal}
          onClose={() => setAuthModal(null)}
          onSuccess={() => {
            if (pendingTopupGame) {
              setTopupGame(pendingTopupGame)
              setPendingTopupGame(null)
            }
          }}
        />
      )}
      {topupGame && (
        <TopupModal
          game={topupGame}
          ordersPaused={ordersPaused}
          onClose={() => setTopupGame(null)}
          onRequireAuth={(mode = 'register', packageId = null) => {
            setPendingTopupGame({
              ...topupGame,
              ...(packageId ? { initialPackageId: packageId } : {}),
            })
            setTopupGame(null)
            setAuthModal(mode)
          }}
        />
      )}
      {showProfile && (
        <UserProfileModal
          ordersOnly={showProfile === 'orders'}
          onClose={() => setShowProfile(false)}
          siteInfo={siteInfo}
        />
      )}
      {showTrackOrder && (
        <OrderTrackModal
          onClose={() => setShowTrackOrder(false)}
          onOpenAuth={mode => setAuthModal(mode)}
          siteInfo={siteInfo}
        />
      )}
    </div>
  )
}
