import { useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { usePwa } from '../context/PwaContext.jsx'
import {
  mergeSiteDesign,
  getLogoBorderRadius,
  getPrimaryButtonStyle,
  hexToRgba,
} from '../utils/siteDesign.js'

export default function Navbar({ onOpenAuth, onOpenProfile, onOpenOrders, onOpenTrack, siteDesign, siteInfo }) {
  const { currentUser, logout } = useAuth()
  const { showToast } = useToast()
  const pwa = usePwa()
  const [menuOpen, setMenuOpen] = useState(false)
  const [logoError, setLogoError] = useState(false)

  const d = mergeSiteDesign(siteDesign)
  const logoRadius = getLogoBorderRadius(d.logo_radius)
  const primaryBtnStyle = getPrimaryButtonStyle(d)
  const whatsappNumber = siteInfo?.whatsapp || '9717877741'
  const facebookHandle = siteInfo?.facebook || 'THAKURITOPUPCENTER100'
  const logoSrc = d.logo_url || '/assets/logo.svg'

  function handleLogout() {
    logout()
    showToast('Logged out successfully', 'info')
  }

  function scrollTo(id) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
    setMenuOpen(false)
  }

  return (
    <>
      {/* Announcement Bar */}
      {d.notice_bar_enabled && (
        <div
          className="announcement-bar"
          style={{
            background: d.notice_bar_bg_color,
            color: d.notice_bar_text_color,
            fontSize: `${d.notice_font_size}px`,
            borderBottomColor: hexToRgba(d.primary_color, 0.25),
          }}
        >
          <div className="container announcement-content">
            <div className="announcement-text" style={{ overflow: 'hidden', flex: 1 }}>
              <div className={d.notice_marquee ? 'site-marquee-track' : ''} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="live-dot"></span>
                <span>{d.notice_bar_text}</span>
              </div>
            </div>
            <div className="contact-fast-links">
              <a
                href={`https://wa.me/977${whatsappNumber.replace(/\D/g, '')}`}
                target="_blank"
                rel="noreferrer"
                className="top-wa-long-link"
              >
                💬 WhatsApp Support (24/7): <strong>{whatsappNumber}</strong> — Chat Now
              </a>
              <a href={`https://facebook.com/${facebookHandle}`} target="_blank" rel="noreferrer">
                🔵 FB: <strong>THAKURI GAMING STORE</strong>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Navbar */}
      <header className="navbar" style={{ background: hexToRgba(d.navbar_bg_color, 0.96) }}>
        <div className="container nav-wrapper">
          <a href="/" className="brand-logo" aria-label="THAKURI GAMING STORE Home" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {!logoError && (
              <img
                src={logoSrc}
                alt="THAKURI GAMING STORE"
                style={{ height: `${d.logo_height}px`, maxHeight: `${d.logo_height}px`, borderRadius: logoRadius, objectFit: 'contain' }}
                onError={() => setLogoError(true)}
              />
            )}
            {(logoError || d.show_logo_text) && (
              <span className="brand-text" style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '1.1rem', color: d.primary_color }}>
                {d.logo_text || 'THAKURI GAMING STORE'}
              </span>
            )}
          </a>

          <nav className={`nav-menu ${menuOpen ? 'mobile-open' : ''}`}>
            <button className="nav-link" onClick={() => scrollTo('games')}>🎮 Games</button>
            <button
              className="nav-link"
              onClick={() => {
                setMenuOpen(false)
                if (currentUser) {
                  ;(onOpenOrders || onOpenProfile)()
                } else if (onOpenTrack) {
                  onOpenTrack()
                } else {
                  showToast('Please login to view your orders', 'info')
                  onOpenAuth('login')
                }
              }}
            >
              📦 Orders
            </button>
            {onOpenTrack && (
              <button
                className="nav-link"
                onClick={() => {
                  setMenuOpen(false)
                  onOpenTrack()
                }}
              >
                🔍 Track Order
              </button>
            )}
            <button className="nav-link" onClick={() => scrollTo('features')}>⭐ Features</button>
            <button className="nav-link" onClick={() => scrollTo('payment-methods')}>💳 Payment</button>
            <a href="https://wa.me/9779717877741" target="_blank" rel="noreferrer" className="nav-link" onClick={() => setMenuOpen(false)}>📞 Support</a>
          </nav>

          <div className="nav-actions">
            {pwa && !pwa.isStandalone && (
              <button
                type="button"
                className="btn btn-outline btn-sm pwa-install-nav-btn"
                onClick={pwa.triggerInstall}
                title="Install THAKURI GAMING STORE App"
              >
                📲 <span className="pwa-nav-label">Install App</span>
              </button>
            )}
            {currentUser ? (
              <>
                <div className="user-chip" onClick={onOpenProfile}>
                  <span>👤 {currentUser.name}</span>
                  <span className="user-wallet">💰 Rs. {currentUser.wallet_balance || 0}</span>
                </div>
                <button className="btn btn-outline btn-sm" onClick={handleLogout}>Logout</button>
              </>
            ) : (
              <>
                <button className="btn btn-outline btn-sm" onClick={() => onOpenAuth('login')}>Login</button>
                <button className="btn btn-primary btn-sm" style={primaryBtnStyle} onClick={() => onOpenAuth('register')}>Register</button>
              </>
            )}
            <button
              type="button"
              className="mobile-menu-btn"
              aria-label="Toggle navigation menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(prev => !prev)}
            >
              {menuOpen ? '✕' : '☰'}
            </button>
          </div>
        </div>
      </header>
    </>
  )
}
