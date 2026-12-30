import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import Navbar from '../components/Navbar.jsx'
import Footer from '../components/Footer.jsx'
import AuthModal from '../components/AuthModal.jsx'
import UserProfileModal from '../components/UserProfileModal.jsx'
import OrderTrackModal from '../components/OrderTrackModal.jsx'
import { useToast } from '../context/ToastContext.jsx'
import {
  DEFAULT_SITE_DESIGN,
  mergeSiteDesign,
  normalizeCustomerBrandText,
  normalizeCustomerSiteDesign,
  getDesignCssVars,
  getBackgroundCss,
  getPrimaryButtonStyle,
} from '../utils/siteDesign.js'

const SUPPORT_GAMES = [
  {
    id: 'free-fire',
    name: 'Free Fire',
    icon: '🔥',
    image: '/images/freefire.jpg',
    subtitle: 'Diamonds, Memberships & Passes',
    uidLabel: 'Free Fire Player UID',
    uidPlaceholder: 'Enter your Free Fire UID (e.g. 1234567890)',
    detailsPlaceholder: 'e.g. 240 Diamonds / Weekly Membership / Level Up Pass',
    needsZoneId: false,
  },
  {
    id: 'pubg-mobile',
    name: 'PUBG Mobile',
    icon: '🪂',
    image: '/images/pubg.jpg',
    subtitle: 'UC Top-Up & Royale Pass (Manual Support)',
    uidLabel: 'PUBG Mobile Character ID (Player ID)',
    uidPlaceholder: 'Enter your PUBG Character ID (e.g. 5123456789)',
    detailsPlaceholder: 'e.g. 60 UC / 325 UC / 660 UC / Royale Pass',
    needsZoneId: false,
  },
  {
    id: 'mobile-legends',
    name: 'Mobile Legends',
    icon: '⚔️',
    image: '/images/mobilelegends.jpg',
    subtitle: 'Diamonds & Weekly Pass (Manual Support)',
    uidLabel: 'MLBB User ID',
    uidPlaceholder: 'Enter your MLBB User ID (e.g. 123456789)',
    zoneLabel: 'Zone ID (Server ID)',
    zonePlaceholder: 'Enter Zone ID (e.g. 1234)',
    detailsPlaceholder: 'e.g. 86 Diamonds / 172 Diamonds / Weekly Diamond Pass',
    needsZoneId: true,
  },
  {
    id: 'blood-strike',
    name: 'Blood Strike',
    icon: '🎯',
    image: '/assets/games/codm.svg',
    subtitle: 'Gold & Strike Pass',
    uidLabel: 'Blood Strike User ID',
    uidPlaceholder: 'Enter your Blood Strike User ID',
    detailsPlaceholder: 'e.g. 100 + 5 Gold / 500 + 40 Gold / Strike Pass',
    needsZoneId: false,
  },
  {
    id: 'other-games',
    name: 'Other Games',
    icon: '🎮',
    image: '/assets/logo.png',
    subtitle: 'Any Other Game or App Top-Up',
    uidLabel: 'Player UID / Account ID',
    uidPlaceholder: 'Enter your Player UID / ID (never share password)',
    detailsPlaceholder: 'e.g. Package name, amount, or region details',
    needsZoneId: false,
    needsCustomGameName: true,
  },
]

export default function SupportTopupPage() {
  const [selectedGameId, setSelectedGameId] = useState('free-fire')
  const [customGameName, setCustomGameName] = useState('')
  const [playerUid, setPlayerUid] = useState('')
  const [zoneId, setZoneId] = useState('')
  const [topupDetails, setTopupDetails] = useState('')
  const [note, setNote] = useState('')
  const [lastWhatsappUrl, setLastWhatsappUrl] = useState('')

  const [authModal, setAuthModal] = useState(null)
  const [showProfile, setShowProfile] = useState(false)
  const [showTrackOrder, setShowTrackOrder] = useState(false)
  const [siteInfo, setSiteInfo] = useState(null)
  const [siteDesign, setSiteDesign] = useState(() => mergeSiteDesign(DEFAULT_SITE_DESIGN))
  const { showToast } = useToast()

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
    fetch('/api/info', { cache: 'no-store' })
      .then(res => res.json())
      .then(data => {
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
      })
      .catch(() => {})
  }, [])

  const d = siteDesign
  const cssVars = getDesignCssVars(d)
  const bgStyle = getBackgroundCss(d)
  const primaryBtnStyle = getPrimaryButtonStyle(d)
  const whatsappNumber = (siteInfo?.whatsapp || '9717877741').replace(/\D/g, '')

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

  const activeGame = SUPPORT_GAMES.find(g => g.id === selectedGameId) || SUPPORT_GAMES[0]

  function handleSelectGame(gameId) {
    setSelectedGameId(gameId)
    setLastWhatsappUrl('')
    if (gameId !== 'mobile-legends') {
      setZoneId('')
    }
  }

  function handleSubmit(e) {
    e.preventDefault()
    const cleanUid = playerUid.trim()
    const cleanDetails = topupDetails.trim()
    const cleanCustomGame = customGameName.trim()
    const cleanZone = zoneId.trim()
    const cleanNote = note.trim()

    if (activeGame.needsCustomGameName && !cleanCustomGame) {
      showToast('Please enter the game name.', 'warning')
      return
    }
    if (!cleanUid) {
      showToast(`Please enter your ${activeGame.uidLabel}.`, 'warning')
      return
    }
    if (activeGame.needsZoneId && !cleanZone) {
      showToast('Please enter your Mobile Legends Zone ID.', 'warning')
      return
    }
    if (!cleanDetails) {
      showToast('Please enter the required top-up details.', 'warning')
      return
    }

    const finalGameName = activeGame.needsCustomGameName ? cleanCustomGame : activeGame.name
    const lines = [
      'Hello THAKURI GAMING STORE, I want to request a Manual Support Top-Up:',
      `Game: ${finalGameName}`,
      `Player UID / ID: ${cleanUid}`,
    ]
    if (activeGame.needsZoneId && cleanZone) {
      lines.push(`Zone / Server ID: ${cleanZone}`)
    }
    lines.push(`Top-Up Details: ${cleanDetails}`)
    if (cleanNote) {
      lines.push(`Additional Note: ${cleanNote}`)
    }

    const waUrl = `https://wa.me/977${whatsappNumber}?text=${encodeURIComponent(lines.join('\n'))}`
    setLastWhatsappUrl(waUrl)
    window.open(waUrl, '_blank', 'noopener,noreferrer')
    showToast('Opening WhatsApp support with your top-up details...', 'success')
  }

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

      <main className="container" style={{ paddingTop: 28, paddingBottom: 48, maxWidth: 960 }}>
        <div style={{ marginBottom: 18 }}>
          <Link to="/" className="btn btn-outline btn-sm" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            ← Back to Home
          </Link>
        </div>

        <div
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-lg)',
            padding: '24px 22px',
            marginBottom: 22,
          }}
        >
          <span
            className="game-badge"
            style={{ display: 'inline-block', marginBottom: 10, background: 'rgba(0, 240, 255, 0.16)', color: 'var(--primary-cyan)' }}
          >
            💬 Manual Customer Support Top-Up
          </span>
          <h1 style={{ fontSize: 'clamp(1.35rem, 3vw, 1.9rem)', margin: '0 0 8px', fontFamily: 'var(--font-heading)' }}>
            CONTACT CUSTOMER SUPPORT ONLY TOP UP
          </h1>
          <p style={{ color: 'var(--text-muted)', margin: 0, fontSize: '0.95rem', lineHeight: 1.55 }}>
            Select your game below, enter your Player UID and required top-up package details, and submit to chat directly with our WhatsApp support team.
            <strong style={{ color: 'var(--accent-gold, #fbbf24)', display: 'block', marginTop: 6 }}>
              🔒 Safety Notice: We never ask for your account password.
            </strong>
          </p>
        </div>

        {/* Game Selection Buttons */}
        <div style={{ marginBottom: 24 }}>
          <h2 style={{ fontSize: '1.08rem', marginBottom: 12, color: d.heading_color }}>
            1. Select Game
          </h2>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
              gap: 12,
            }}
          >
            {SUPPORT_GAMES.map(g => {
              const isSelected = g.id === selectedGameId
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => handleSelectGame(g.id)}
                  aria-pressed={isSelected}
                  style={{
                    textAlign: 'left',
                    padding: '14px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: isSelected ? '2px solid var(--primary-cyan)' : '1px solid var(--border-color)',
                    background: isSelected ? 'rgba(0, 240, 255, 0.12)' : 'var(--bg-card)',
                    color: d.heading_color,
                    cursor: 'pointer',
                    transition: 'transform 0.15s ease, border-color 0.15s ease, background 0.15s ease',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    boxShadow: isSelected ? '0 0 18px rgba(0, 240, 255, 0.2)' : 'none',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontSize: '1.4rem' }}>{g.icon}</span>
                    {isSelected && (
                      <span
                        style={{
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: 'var(--primary-cyan)',
                          color: '#07101f',
                        }}
                      >
                        Selected
                      </span>
                    )}
                  </div>
                  <div style={{ fontWeight: 800, fontSize: '1rem' }}>{g.name}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.35 }}>
                    {g.subtitle}
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        {/* Manual Top-Up Details Form */}
        <form
          onSubmit={handleSubmit}
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-lg)',
            padding: '24px 22px',
          }}
        >
          <h2 style={{ fontSize: '1.08rem', margin: '0 0 16px', color: d.heading_color }}>
            2. Enter Top-Up Details — <span style={{ color: 'var(--primary-cyan)' }}>{activeGame.name}</span>
          </h2>

          {activeGame.needsCustomGameName && (
            <div className="form-group" style={{ marginBottom: 14 }}>
              <label htmlFor="support-custom-game" style={{ display: 'block', marginBottom: 6, fontWeight: 600 }}>
                Game Name *
              </label>
              <input
                id="support-custom-game"
                type="text"
                className="form-control"
                value={customGameName}
                onChange={e => setCustomGameName(e.target.value)}
                placeholder="Enter game name (e.g. Clash of Clans, Genshin Impact, Valorant)"
                required
              />
            </div>
          )}

          <div className="form-group" style={{ marginBottom: 14 }}>
            <label htmlFor="support-player-uid" style={{ display: 'block', marginBottom: 6, fontWeight: 600 }}>
              {activeGame.uidLabel} *
            </label>
            <input
              id="support-player-uid"
              type="text"
              className="form-control"
              value={playerUid}
              onChange={e => setPlayerUid(e.target.value)}
              placeholder={activeGame.uidPlaceholder}
              required
            />
          </div>

          {activeGame.needsZoneId && (
            <div className="form-group" style={{ marginBottom: 14 }}>
              <label htmlFor="support-zone-id" style={{ display: 'block', marginBottom: 6, fontWeight: 600 }}>
                {activeGame.zoneLabel} *
              </label>
              <input
                id="support-zone-id"
                type="text"
                className="form-control"
                value={zoneId}
                onChange={e => setZoneId(e.target.value)}
                placeholder={activeGame.zonePlaceholder}
                required
              />
            </div>
          )}

          <div className="form-group" style={{ marginBottom: 14 }}>
            <label htmlFor="support-topup-details" style={{ display: 'block', marginBottom: 6, fontWeight: 600 }}>
              Required Top-Up Details (Diamonds / UC / Package) *
            </label>
            <textarea
              id="support-topup-details"
              className="form-control"
              rows={3}
              value={topupDetails}
              onChange={e => setTopupDetails(e.target.value)}
              placeholder={activeGame.detailsPlaceholder}
              required
              style={{ resize: 'vertical' }}
            />
          </div>

          <div className="form-group" style={{ marginBottom: 18 }}>
            <label htmlFor="support-extra-note" style={{ display: 'block', marginBottom: 6, fontWeight: 600 }}>
              Extra Note (Optional)
            </label>
            <input
              id="support-extra-note"
              type="text"
              className="form-control"
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="e.g. In-game nickname or preferred payment method (eSewa / Khalti / Fonepay)"
            />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            <button type="submit" className="btn btn-primary" style={primaryBtnStyle}>
              💬 Submit & Open WhatsApp Support
            </button>
            {lastWhatsappUrl && (
              <a
                href={lastWhatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-outline btn-sm"
                style={{ textDecoration: 'none' }}
              >
                Click here if WhatsApp didn&apos;t open →
              </a>
            )}
          </div>
        </form>
      </main>

      <Footer siteDesign={d} siteInfo={siteInfo} />

      {authModal && <AuthModal mode={authModal} onClose={() => setAuthModal(null)} />}
      {showProfile && <UserProfileModal ordersOnly={showProfile === 'orders'} onClose={() => setShowProfile(false)} />}
      {showTrackOrder && <OrderTrackModal onClose={() => setShowTrackOrder(false)} onOpenAuth={mode => setAuthModal(mode)} />}
    </div>
  )
}
