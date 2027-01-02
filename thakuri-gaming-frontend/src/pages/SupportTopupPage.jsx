import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import Navbar from '../components/Navbar.jsx'
import Footer from '../components/Footer.jsx'
import AuthModal from '../components/AuthModal.jsx'
import UserProfileModal from '../components/UserProfileModal.jsx'
import OrderTrackModal from '../components/OrderTrackModal.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { gamesAPI, paymentAPI, ordersAPI } from '../services/api.js'
import { getGameLogo } from '../utils/gameLogos.js'
import {
  DEFAULT_SITE_DESIGN,
  mergeSiteDesign,
  normalizeCustomerBrandText,
  normalizeCustomerSiteDesign,
  getDesignCssVars,
  getBackgroundCss,
  getPrimaryButtonStyle,
} from '../utils/siteDesign.js'

const PAYMENT_METHODS = [
  {
    id: 'esewa',
    label: 'eSewa Personal QR',
    sublabel: 'Personal QR',
    badge: '1',
    accent: '#16a34a',
    qrFallback: '/assets/qr/esewa-qr.jpg',
  },
  {
    id: 'khalti',
    label: 'Khalti Personal QR',
    sublabel: 'Personal QR',
    badge: '2',
    accent: '#e11d48',
    qrFallback: '/assets/qr/khalti-qr.jpg',
  },
  {
    id: 'bank_transfer',
    label: 'NIMB Bank Personal QR (Fonepay)',
    sublabel: 'Fonepay QR',
    badge: '3',
    accent: '#2563eb',
    qrFallback: '/assets/qr/nimb-qr.jpg',
  },
]

const GAME_META_BY_ID = {
  3: {
    displayName: 'Free Fire (Level Up Pass)',
    icon: '🔥',
    subtitle: 'Level Up Pass Only',
    uidLabel: 'Free Fire Player UID',
    uidPlaceholder: 'Enter your Free Fire UID (e.g. 1234567890)',
  },
  5: {
    displayName: 'PUBG Mobile',
    icon: '🪂',
    subtitle: 'UC Packages (Manual Support)',
    uidLabel: 'PUBG Mobile Player ID',
    uidPlaceholder: 'Enter your PUBG Character ID (e.g. 5123456789)',
  },
  4: {
    displayName: 'Mobile Legends',
    icon: '⚔️',
    subtitle: 'Diamonds & Passes (Manual Support)',
    uidLabel: 'MLBB User ID',
    uidPlaceholder: 'Enter your MLBB User ID (e.g. 123456789)',
    zoneLabel: 'Zone ID (Server ID)',
    zonePlaceholder: 'Enter Zone ID (e.g. 1234)',
  },
  6: {
    displayName: 'Blood Strike',
    icon: '🎯',
    subtitle: 'Gold Packages (Manual Support)',
    uidLabel: 'Blood Strike User ID',
    uidPlaceholder: 'Enter your Blood Strike User ID',
  },
}

const ORDERED_GAME_IDS = [3, 5, 4, 6]

export default function SupportTopupPage() {
  const { currentUser } = useAuth()
  const { showToast } = useToast()

  const [catalogGames, setCatalogGames] = useState([])
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [ordersPaused, setOrdersPaused] = useState(false)
  const [selectedGameId, setSelectedGameId] = useState(3)
  const [selectedPackage, setSelectedPackage] = useState(null)
  const [quantity, setQuantity] = useState(1)

  const [playerUid, setPlayerUid] = useState('')
  const [zoneId, setZoneId] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('esewa')
  const [paymentAccounts, setPaymentAccounts] = useState([])
  const [txCode, setTxCode] = useState('')
  const [screenshot, setScreenshot] = useState(null)
  const [screenshotPreview, setScreenshotPreview] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [orderResult, setOrderResult] = useState(null)

  const [authModal, setAuthModal] = useState(null)
  const [showProfile, setShowProfile] = useState(false)
  const [showTrackOrder, setShowTrackOrder] = useState(false)
  const [siteInfo, setSiteInfo] = useState(null)
  const [siteDesign, setSiteDesign] = useState(() => mergeSiteDesign(DEFAULT_SITE_DESIGN))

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

    gamesAPI.getSupportCatalog()
      .then(({ data }) => {
        if (data?.success && Array.isArray(data.games)) {
          const sorted = [...data.games].sort(
            (a, b) => ORDERED_GAME_IDS.indexOf(Number(a.id)) - ORDERED_GAME_IDS.indexOf(Number(b.id))
          )
          setCatalogGames(sorted)
          setOrdersPaused(Boolean(data.orders_paused))
          const first = sorted[0]
          if (first) {
            setSelectedGameId(first.id)
            setSelectedPackage(first.packages?.[0] || null)
          }
        }
      })
      .catch(() => {
        showToast('Failed to load Customer Support Top-Up catalog.', 'error')
      })
      .finally(() => setCatalogLoading(false))

    paymentAPI.getAccounts()
      .then(({ data }) => {
        if (data?.success && Array.isArray(data.accounts)) {
          setPaymentAccounts(data.accounts)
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

  const activeGame = catalogGames.find(g => Number(g.id) === Number(selectedGameId)) || catalogGames[0] || null
  const activeMeta = GAME_META_BY_ID[Number(activeGame?.id)] || {
    displayName: activeGame?.name || 'Game',
    icon: '🎮',
    subtitle: 'Manual Support Top-Up',
    uidLabel: activeGame?.player_id_label || 'Player UID',
    uidPlaceholder: activeGame?.player_id_placeholder || 'Enter Player UID',
  }
  const activeAccount = paymentAccounts.find(a =>
    a.id === paymentMethod ||
    a.method === paymentMethod ||
    (paymentMethod === 'fonepay' && a.id === 'bank_transfer')
  )

  const unitPrice = selectedPackage ? Number(selectedPackage.price) : 0
  const totalAmount = selectedPackage ? Math.round(unitPrice * quantity * 100) / 100 : 0

  function updateQuantity(nextVal) {
    const parsed = parseInt(nextVal, 10)
    const safeQty = Number.isFinite(parsed) && parsed >= 1 ? parsed : 1
    setQuantity(safeQty)
  }

  function handleSelectGame(game) {
    setSelectedGameId(game.id)
    setSelectedPackage(game.packages?.[0] || null)
    setQuantity(1)
    setOrderResult(null)
    if (Number(game.id) !== 4) {
      setZoneId('')
    }
  }

  function handleScreenshotChange(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setScreenshot(file)
    const reader = new FileReader()
    reader.onload = evt => setScreenshotPreview(evt.target.result)
    reader.readAsDataURL(file)
  }

  function buildOrderWhatsappUrl(order) {
    const lines = [
      'Hello THAKURI GAMING STORE, I placed a Customer Support Top-Up order:',
      `Order ID: #${order.id}`,
      `Game: ${order.game_name}`,
      `Package: ${order.package_name}${Number(order.quantity) > 1 ? ` × ${order.quantity}` : ''}`,
      `Player UID: ${order.player_id}`,
    ]
    if (order.server_id) {
      lines.push(`Zone ID: ${order.server_id}`)
    }
    lines.push(`Amount: Rs. ${order.price}`)
    if (order.transaction_code) {
      lines.push(`Txn Code: ${order.transaction_code}`)
    }
    return `https://wa.me/977${whatsappNumber}?text=${encodeURIComponent(lines.join('\n'))}`
  }

  async function handleSubmitOrder(e) {
    e.preventDefault()
    if (ordersPaused) {
      showToast('Service Temporarily Paused. New orders are temporarily unavailable.', 'warning')
      return
    }
    if (!currentUser) {
      showToast('Please login or register to place an order.', 'info')
      setAuthModal('login')
      return
    }
    if (!activeGame || !selectedPackage) {
      showToast('Please select a game and package.', 'warning')
      return
    }
    const cleanUid = playerUid.trim()
    if (!cleanUid) {
      showToast(`Please enter your ${activeMeta.uidLabel}.`, 'warning')
      return
    }
    const needsZone = Boolean(activeGame.requires_server_id)
    const cleanZone = zoneId.trim()
    if (needsZone && !cleanZone) {
      showToast(`Please enter your ${activeMeta.zoneLabel || 'Zone ID'}.`, 'warning')
      return
    }
    const cleanTxn = txCode.trim()
    if (cleanTxn.length < 4) {
      showToast('Please enter a valid Transaction Code (minimum 4 characters).', 'warning')
      return
    }

    setSubmitting(true)
    try {
      const formData = new FormData()
      formData.append('order_type', 'customer_support')
      formData.append('game_id', String(activeGame.id))
      formData.append('package_id', String(selectedPackage.id))
      formData.append('quantity', String(quantity))
      formData.append('player_id', cleanUid)
      if (needsZone && cleanZone) {
        formData.append('server_id', cleanZone)
      }
      formData.append('payment_method', paymentMethod)
      formData.append('transaction_code', cleanTxn)
      if (screenshot) {
        formData.append('screenshot', screenshot)
      }

      const { data } = await ordersAPI.create(formData)
      if (data?.success && data.order) {
        setOrderResult(data.order)
        setTxCode('')
        setScreenshot(null)
        setScreenshotPreview(null)
        showToast(`Order #${data.order.id} placed! Status: PENDING`, 'success')
      } else {
        showToast(data?.error || 'Failed to place order.', 'error')
      }
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to place order.', 'error')
    } finally {
      setSubmitting(false)
    }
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
        <div style={{ marginBottom: 18, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <Link to="/" className="btn btn-outline btn-sm" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            ← Back to Home
          </Link>
          {currentUser && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setShowProfile('orders')}
            >
              📦 My Orders
            </button>
          )}
        </div>

        <div
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-lg)',
            padding: '22px 22px',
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
          <p style={{ color: 'var(--text-muted)', margin: 0, fontSize: '0.94rem', lineHeight: 1.55 }}>
            Select your game and package, enter your Player UID, pay via Personal QR, and place your order.
            Your order will appear as <strong>Pending</strong> — tap your pending order anytime to open WhatsApp with your Order ID.
            <strong style={{ color: 'var(--accent-gold, #fbbf24)', display: 'block', marginTop: 6 }}>
              🔒 Safety Notice: We never ask for your account password.
            </strong>
          </p>
        </div>

        {catalogLoading ? (
          <div className="loading-spinner"><div className="spinner"></div> Loading Customer Support Top-Up games...</div>
        ) : catalogGames.length === 0 ? (
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-lg)', padding: 32, textAlign: 'center' }}>
            No Customer Support Top-Up games available right now.
          </div>
        ) : (
          <>
            {/* Step 1: Select Game */}
            <div style={{ marginBottom: 22 }}>
              <h2 style={{ fontSize: '1.08rem', marginBottom: 12, color: d.heading_color }}>
                1. Select Game
              </h2>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                  gap: 12,
                }}
              >
                {catalogGames.map(g => {
                  const meta = GAME_META_BY_ID[Number(g.id)] || { displayName: g.name, icon: '🎮', subtitle: g.category }
                  const isSelected = Number(g.id) === Number(activeGame?.id)
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => handleSelectGame(g)}
                      aria-pressed={isSelected}
                      style={{
                        textAlign: 'left',
                        padding: '14px',
                        borderRadius: 'var(--radius-md)',
                        border: isSelected ? '2px solid var(--primary-cyan)' : '1px solid var(--border-color)',
                        background: isSelected ? 'rgba(0, 240, 255, 0.12)' : 'var(--bg-card)',
                        color: d.heading_color,
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        boxShadow: isSelected ? '0 0 18px rgba(0, 240, 255, 0.2)' : 'none',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <img
                          src={getGameLogo(g)}
                          alt={meta.displayName}
                          style={{ width: 34, height: 34, borderRadius: 8, objectFit: 'cover' }}
                          onError={e => { e.currentTarget.style.display = 'none' }}
                        />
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
                      <div style={{ fontWeight: 800, fontSize: '0.98rem' }}>{meta.displayName}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {meta.subtitle} • {g.packages?.length || 0} package{(g.packages?.length || 0) === 1 ? '' : 's'}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {orderResult ? (
              <div
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid rgba(34, 197, 94, 0.45)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '26px 22px',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: '2.2rem', marginBottom: 8 }}>✅</div>
                <h2 style={{ fontFamily: 'var(--font-heading)', margin: '0 0 6px', color: '#4ade80' }}>
                  Order Placed — Pending Support
                </h2>
                <p style={{ color: 'var(--text-muted)', marginBottom: 18 }}>
                  Order ID: <strong style={{ color: 'var(--primary-cyan)', fontFamily: 'monospace' }}>#{orderResult.id}</strong> • {orderResult.game_name} — {orderResult.package_name}{Number(orderResult.quantity) > 1 ? ` × ${orderResult.quantity}` : ''} (Rs. {orderResult.price})
                </p>
                <div style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: 12 }}>
                  <a
                    href={buildOrderWhatsappUrl(orderResult)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary"
                    style={{ ...primaryBtnStyle, textDecoration: 'none' }}
                  >
                    💬 Open WhatsApp with Order #{orderResult.id}
                  </a>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setShowProfile('orders')}
                  >
                    📦 View Pending Order
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setOrderResult(null)}
                  >
                    + Place Another Order
                  </button>
                </div>
              </div>
            ) : activeGame && (
              <form
                onSubmit={handleSubmitOrder}
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '24px 22px',
                }}
              >
                {/* Step 2: Select Package */}
                <h2 style={{ fontSize: '1.08rem', margin: '0 0 12px', color: d.heading_color }}>
                  2. Select Package — <span style={{ color: 'var(--primary-cyan)' }}>{activeMeta.displayName}</span>
                </h2>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))',
                    gap: 10,
                    marginBottom: 22,
                  }}
                >
                  {(activeGame.packages || []).map(pkg => {
                    const isPkgSelected = Number(selectedPackage?.id) === Number(pkg.id)
                    return (
                      <button
                        key={pkg.id}
                        type="button"
                        onClick={() => setSelectedPackage(pkg)}
                        aria-pressed={isPkgSelected}
                        style={{
                          textAlign: 'left',
                          padding: '12px 14px',
                          borderRadius: 'var(--radius-sm)',
                          border: isPkgSelected ? '2px solid var(--primary-cyan)' : '1px solid var(--border-color)',
                          background: isPkgSelected ? 'rgba(0, 240, 255, 0.12)' : 'rgba(255,255,255,0.03)',
                          color: d.heading_color,
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontWeight: 700, fontSize: '0.92rem', marginBottom: 4 }}>{pkg.name}</div>
                        <div style={{ fontWeight: 800, color: 'var(--accent-gold)', fontFamily: 'var(--font-heading)', fontSize: '1rem' }}>
                          Rs. {pkg.price}
                        </div>
                      </button>
                    )
                  })}
                </div>

                {selectedPackage && (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 12,
                      padding: '12px 14px',
                      marginBottom: 22,
                      borderRadius: 'var(--radius-sm)',
                      background: 'rgba(0, 240, 255, 0.06)',
                      border: '1px solid rgba(0, 240, 255, 0.25)',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                        {selectedPackage.name}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 2 }}>
                        Unit Price: Rs. {unitPrice} {quantity > 1 ? `× ${quantity} = Rs. ${totalAmount}` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                      <div style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        background: 'rgba(0,0,0,0.35)',
                        border: '1px solid var(--border-color)',
                        borderRadius: 8,
                        padding: '3px 5px',
                      }}>
                        <button
                          type="button"
                          aria-label="Decrease quantity"
                          disabled={quantity <= 1}
                          onClick={() => updateQuantity(quantity - 1)}
                          style={{
                            width: 28,
                            height: 28,
                            borderRadius: 6,
                            border: 'none',
                            background: quantity <= 1 ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.12)',
                            color: quantity <= 1 ? 'var(--text-dim)' : '#fff',
                            fontWeight: 800,
                            fontSize: '1rem',
                            cursor: quantity <= 1 ? 'not-allowed' : 'pointer',
                          }}
                        >
                          −
                        </button>
                        <input
                          type="number"
                          min={1}
                          aria-label="Quantity"
                          value={quantity}
                          onChange={e => updateQuantity(e.target.value)}
                          style={{
                            width: 48,
                            textAlign: 'center',
                            background: 'transparent',
                            border: 'none',
                            color: '#fff',
                            fontWeight: 800,
                            fontSize: '0.92rem',
                            outline: 'none',
                          }}
                        />
                        <button
                          type="button"
                          aria-label="Increase quantity"
                          onClick={() => updateQuantity(quantity + 1)}
                          style={{
                            width: 28,
                            height: 28,
                            borderRadius: 6,
                            border: 'none',
                            background: 'var(--primary-cyan)',
                            color: '#07101f',
                            fontWeight: 900,
                            fontSize: '1rem',
                            cursor: 'pointer',
                          }}
                        >
                          +
                        </button>
                      </div>
                      <div style={{ fontWeight: 800, color: 'var(--accent-gold)', fontSize: '1.05rem', fontFamily: 'var(--font-heading)' }}>
                        Rs. {totalAmount}
                      </div>
                    </div>
                  </div>
                )}

                {/* Step 3: Player UID (NO Password) */}
                <h2 style={{ fontSize: '1.08rem', margin: '0 0 12px', color: d.heading_color }}>
                  3. Enter Player Details
                </h2>
                <div className="form-group" style={{ marginBottom: 14 }}>
                  <label className="form-label" htmlFor="support-player-uid">
                    {activeMeta.uidLabel} *
                  </label>
                  <input
                    id="support-player-uid"
                    type="text"
                    className="form-input"
                    value={playerUid}
                    onChange={e => setPlayerUid(e.target.value)}
                    placeholder={activeMeta.uidPlaceholder}
                    required
                  />
                </div>

                {Boolean(activeGame.requires_server_id) && (
                  <div className="form-group" style={{ marginBottom: 14 }}>
                    <label className="form-label" htmlFor="support-zone-id">
                      {activeMeta.zoneLabel || activeGame.server_id_label || 'Zone ID'} *
                    </label>
                    <input
                      id="support-zone-id"
                      type="text"
                      className="form-input"
                      value={zoneId}
                      onChange={e => setZoneId(e.target.value)}
                      placeholder={activeMeta.zonePlaceholder || activeGame.server_id_placeholder || 'Enter Zone ID'}
                      required
                    />
                  </div>
                )}

                {/* Step 4: Payment Method (Existing Personal QR System) */}
                <h2 style={{ fontSize: '1.08rem', margin: '18px 0 12px', color: d.heading_color }}>
                  4. Payment ({selectedPackage ? `Rs. ${totalAmount}` : 'Select package'})
                </h2>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 16 }}>
                  {PAYMENT_METHODS.map(pm => {
                    const active = paymentMethod === pm.id
                    return (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => setPaymentMethod(pm.id)}
                        style={{
                          textAlign: 'left',
                          padding: '10px 12px',
                          borderRadius: 'var(--radius-sm)',
                          border: active ? `2px solid ${pm.accent}` : '1px solid var(--border-color)',
                          background: active ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.02)',
                          color: d.heading_color,
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{pm.label}</div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{pm.sublabel}</div>
                      </button>
                    )
                  })}
                </div>

                {activeAccount && (
                  <div
                    style={{
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid var(--border-color)',
                      borderRadius: 'var(--radius-md)',
                      padding: 14,
                      marginBottom: 16,
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 16,
                      alignItems: 'center',
                    }}
                  >
                    <img
                      src={activeAccount.qr_image || PAYMENT_METHODS.find(p => p.id === paymentMethod)?.qrFallback}
                      alt="Payment QR"
                      style={{ width: 120, height: 120, objectFit: 'contain', borderRadius: 8, background: '#fff', padding: 4 }}
                      onError={e => { e.currentTarget.style.display = 'none' }}
                    />
                    <div style={{ fontSize: '0.86rem', lineHeight: 1.55 }}>
                      <div style={{ fontWeight: 800, color: 'var(--primary-cyan)' }}>{activeAccount.title}</div>
                      {activeAccount.account_name && <div>Account: <strong>{activeAccount.account_name}</strong></div>}
                      {activeAccount.account_number && <div>Number: <strong style={{ fontFamily: 'monospace' }}>{activeAccount.account_number}</strong></div>}
                      {selectedPackage && (
                        <div>Exact Amount: <strong style={{ color: 'var(--accent-gold)' }}>Rs. {totalAmount}</strong>{quantity > 1 ? ` (${quantity} × Rs. ${unitPrice})` : ''}</div>
                      )}
                    </div>
                  </div>
                )}

                <div className="form-group" style={{ marginBottom: 14 }}>
                  <label className="form-label" htmlFor="support-txn-code">
                    Transaction Code / Reference ID *
                  </label>
                  <input
                    id="support-txn-code"
                    type="text"
                    className="form-input"
                    value={txCode}
                    onChange={e => setTxCode(e.target.value)}
                    placeholder="Enter your payment Transaction ID (min 4 chars)"
                    required
                  />
                </div>

                <div className="form-group" style={{ marginBottom: 18 }}>
                  <label className="form-label" htmlFor="support-proof">
                    Payment Screenshot (Optional)
                  </label>
                  <input
                    id="support-proof"
                    type="file"
                    accept="image/*"
                    className="form-input"
                    onChange={handleScreenshotChange}
                  />
                  {screenshotPreview && (
                    <img
                      src={screenshotPreview}
                      alt="Screenshot preview"
                      style={{ marginTop: 8, maxHeight: 120, borderRadius: 8, border: '1px solid var(--border-color)' }}
                    />
                  )}
                </div>

                <button
                  type="submit"
                  className="btn btn-primary"
                  style={primaryBtnStyle}
                  disabled={submitting || !selectedPackage}
                >
                  {submitting
                    ? '⏳ Placing Order...'
                    : `🛒 Place Order${selectedPackage ? ` (Rs. ${totalAmount})` : ''}`}
                </button>
              </form>
            )}
          </>
        )}
      </main>

      <Footer siteDesign={d} siteInfo={siteInfo} />

      {authModal && (
        <AuthModal
          mode={authModal}
          onClose={() => setAuthModal(null)}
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
