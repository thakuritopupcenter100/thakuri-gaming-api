import { useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useToast } from '../context/ToastContext.jsx'

export default function Navbar({ onOpenAuth, onOpenProfile, onOpenOrders, onOpenTrack }) {
  const { currentUser, logout } = useAuth()
  const { showToast } = useToast()
  const [menuOpen, setMenuOpen] = useState(false)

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
      <div className="announcement-bar">
        <div className="container announcement-content">
          <div className="announcement-text">
            <span className="live-dot"></span>
            <span>🔥 स्वागत छ! THAKURI TOPUP CENTER100 मा 100% Safe र Instant Game Top-Up सेवा उपलब्ध छ।</span>
          </div>
          <div className="contact-fast-links">
            <a
              href="https://wa.me/9779717877741"
              target="_blank"
              rel="noreferrer"
              className="top-wa-long-link"
            >
              💬 WhatsApp Support (24/7): <strong>9717877741</strong> — Chat Now
            </a>
            <a href="https://facebook.com/THAKURITOPUPCENTER100" target="_blank" rel="noreferrer">
              🔵 FB: <strong>THAKURITOPUPCENTER100</strong>
            </a>
          </div>
        </div>
      </div>

      {/* Navbar */}
      <header className="navbar">
        <div className="container nav-wrapper">
          <a href="/" className="brand-logo">
            <img src="/assets/logo.svg" alt="THAKURI TOPUP CENTER100" onError={e => e.target.style.display='none'} />
            <span className="brand-text" style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '1.1rem', color: 'var(--primary-cyan)' }}>
              THAKURI TOPUP
            </span>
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
                <button className="btn btn-primary btn-sm" onClick={() => onOpenAuth('register')}>Register</button>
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
