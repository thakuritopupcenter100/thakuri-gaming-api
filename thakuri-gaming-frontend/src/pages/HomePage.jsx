import { useState, useEffect } from 'react'
import Navbar from '../components/Navbar.jsx'
import Footer from '../components/Footer.jsx'
import AuthModal from '../components/AuthModal.jsx'
import TopupModal from '../components/TopupModal.jsx'
import UserProfileModal from '../components/UserProfileModal.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { gamesAPI, paymentAPI } from '../services/api.js'
import { getGameLogo } from '../utils/gameLogos.js'
import { createOrderSocket } from '../utils/wsClient.js'

export default function HomePage() {
  const [games, setGames] = useState([])
  const [gamesLoading, setGamesLoading] = useState(true)
  const [authModal, setAuthModal] = useState(null) // 'login' | 'register' | null
  const [topupGame, setTopupGame] = useState(null)
  const [showProfile, setShowProfile] = useState(false)
  const { showToast } = useToast()
  const { currentUser } = useAuth()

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

  // Re-fetch games when they update so openTopupBySlug works with latest data
  const [gamesRef, setGamesRef] = useState([])
  useEffect(() => { setGamesRef(games) }, [games])

  async function fetchGames() {
    try {
      const { data } = await gamesAPI.getAll()
      if (data.success) setGames(data.games)
    } catch {
      showToast('Error loading games', 'error')
    }
    setGamesLoading(false)
  }

  function openTopupBySlug(slug) {
    const game = gamesRef.find(g => g.slug === slug)
    if (game) setTopupGame(game)
  }

  return (
    <>
      <Navbar
        onOpenAuth={mode => setAuthModal(mode)}
        onOpenProfile={() => setShowProfile('profile')}
        onOpenOrders={() => setShowProfile('orders')}
      />

      {/* ===== TOP SPLIT: LEFT (BIG THAKURI TOP UP 100) + RIGHT (small why thakuri topup) ===== */}
      <section className="ff-promo-section" id="ff-passes" style={{ padding: '18px 0 12px' }}>
        <div className="container">
          <div className="top-split-grid">
            {/* Left Side: Ultra-Half Welcome Banner with BIG CAPITAL LETTERS */}
            <div className="ff-promo-banner ff-compact-banner">
              <div className="ff-promo-content">
                <h2 className="ff-promo-title ff-compact-title" style={{ marginBottom: 4 }}>
                  <span className="ff-glow">WELCOME TO</span>
                  <span className="ff-glow-gold">
                    <span className="ff-nowrap-line">THAKURI TOP UP CENTER</span>
                    <br />
                    100
                  </span>
                </h2>
                <p className="ff-compact-desc">
                  Free Fire Diamonds, PUBG UC, Mobile Legends, Roblox Robux र Clash of Clans Gems तुरुन्तै लोड गर्नुहोस्। eSewa, Khalti र Mobile Banking बाट 2 देखि 5 मिनेटभित्र 100% सुरक्षित टप-अप!
                </p>

                <div className="ff-pass-cards ff-compact-cards">
                  {(() => {
                    const ffGame = games.find(g => g.slug === 'free-fire')
                    const memberships = (ffGame?.packages || []).filter(p =>
                      p.name.toLowerCase().includes('membership') ||
                      p.badge === 'MEMBERSHIP' ||
                      p.badge === 'SUPER SAVE' ||
                      p.badge === 'VIP PASS'
                    )
                    return memberships.map(pkg => (
                      <div
                        key={pkg.id}
                        className={`ff-pass-card ${pkg.name.toLowerCase().includes('monthly') ? 'ff-pass-monthly' : pkg.name.toLowerCase().includes('weekly lite') ? 'ff-pass-lite' : 'ff-pass-weekly'}`}
                        onClick={() => ffGame && setTopupGame({ ...ffGame, initialPackageId: pkg.id })}
                      >
                        <div className="ff-pass-logo-wrap ff-compact-logo-wrap">
                          <img
                            src="/images/membership.jpg"
                            alt={`${pkg.name} Logo`}
                            className="ff-pass-logo"
                          />
                        </div>
                        <div className="ff-compact-card-info">
                          <h3 className="ff-pass-name">{pkg.name}</h3>
                          <span className="ff-pass-price">Rs. {pkg.price}</span>
                        </div>
                      </div>
                    ))
                  })()}
                </div>
              </div>
            </div>

            {/* Middle: WhatsApp, TikTok & Facebook Links */}
            <div className="top-board">
              <a href="#games" className="top-up-cta-btn" onClick={() => { window.location.hash = '#games'; }}>⚡ TOP‑UP</a>

              <button
                type="button"
                className="top-order-cta-btn"
                onClick={() => {
                  if (currentUser) {
                    setShowProfile('orders')
                  } else {
                    showToast('Please login to view your orders', 'info')
                    setAuthModal('login')
                  }
                }}
              >
                📦 ORDER
              </button>

              <div className="top-social-panel">
                <div className="top-social-title">CONNECT US</div>
                <div className="top-social-links">
                  <a
                    href="https://wa.me/9779717877741"
                    target="_blank"
                    rel="noreferrer"
                    className="top-social-btn social-wa"
                  >
                    <span>💬</span>
                    <span>WhatsApp</span>
                  </a>
                  <a
                    href="https://tiktok.com/@THAKURITOPUPCENTER100"
                    target="_blank"
                    rel="noreferrer"
                    className="top-social-btn social-tt"
                  >
                    <span>🎵</span>
                    <span>TikTok</span>
                  </a>
                  <a
                    href="https://facebook.com/THAKURITOPUPCENTER100"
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
            <div className="why-topup-panel" id="features">
              <div className="why-panel-header">
                <h2 className="why-panel-title">⭐ why thakuri topup?</h2>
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
          </div>
          <div className="top-full-strip">
            PROFESSIONAL GAMING TOP-UP CENTER
          </div>
        </div>
      </section>

      {/* Games Section */}
      <section className="games-section" id="games" style={{ paddingTop: 14 }}>
        <div className="container">
          <div className="section-header" style={{ marginBottom: 24 }}>
            <h2 className="section-title">Choose Your Game</h2>
          </div>

          {gamesLoading ? (
            <div className="loading-spinner"><div className="spinner"></div> Loading games...</div>
          ) : (
            <div className="games-grid">
              {games.length === 0 ? (
                <div style={{ gridColumn: '1/-1', textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                  No games available yet.
                </div>
              ) : games.map(game => (
                <div key={game.id || game.slug} className="game-card" onClick={() => setTopupGame(game)}>
                  <div className="game-card-media">
                    <img src={getGameLogo(game)} alt={game.name}
                      onError={e => { e.currentTarget.onerror = null; e.currentTarget.src = '/assets/logo.svg'; e.currentTarget.style.padding = '14px'; e.currentTarget.style.background = 'linear-gradient(135deg, #1a1f3a, #0f1428)'; }} />
                    <span className="game-badge">⚡ Instant</span>
                  </div>
                  <div className="game-card-content">
                    <h3 className="game-name">{game.name}</h3>
                    <p className="game-category">{game.category || 'Online Game'}</p>
                    <div className="game-card-footer">
                      <span className="instant-tag">● 100% Safe Topup</span>
                      <button className="btn btn-primary btn-sm">Top-Up</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Platform Stats (Left) + Payment Methods (Right) */}
      <section className="payment-section" id="payment-methods" style={{ padding: '18px 0' }}>
        <div className="container">
          <div className="platform-payment-grid">
            {/* Left: Compact Platform Stats (without Accepted Payments inside) */}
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

            {/* Right: Payment Methods */}
            <div className="payment-side-panel">
              <div className="section-header" style={{ marginBottom: 12, textAlign: 'left' }}>
                <span className="section-eyebrow">💳 PAYMENT OPTIONS</span>
                <h2 className="section-title" style={{ fontSize: '1.25rem', marginBottom: 0 }}>Payment Methods</h2>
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

      <Footer />

      {/* Floating WhatsApp */}
      <a href="https://wa.me/9779717877741?text=Hello%20THAKURI%20TOPUP%20CENTER100,%20I%20need%20topup%20help"
        target="_blank" rel="noreferrer" className="floating-whatsapp" title="Chat on WhatsApp">
        💬
      </a>

      {/* Modals */}
      {authModal && <AuthModal mode={authModal} onClose={() => setAuthModal(null)} />}
      {topupGame && <TopupModal game={topupGame} onClose={() => setTopupGame(null)} />}
      {showProfile && (
        <UserProfileModal
          ordersOnly={showProfile === 'orders'}
          onClose={() => setShowProfile(false)}
        />
      )}
    </>
  )
}
