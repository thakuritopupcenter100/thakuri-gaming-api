import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { paymentAPI, ordersAPI, siteAPI } from '../services/api.js'
import { getGameLogo } from '../utils/gameLogos.js'
import { sortGamePackages, splitFreeFirePackages } from '../utils/packageSort.js'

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

export default function TopupModal({ game, ordersPaused = false, onClose, onRequireAuth }) {
  const { currentUser } = useAuth()
  const [servicePaused, setServicePaused] = useState(Boolean(ordersPaused))
  const [selectedPackage, setSelectedPackage] = useState(null)
  const [quantity, setQuantity] = useState(1)
  const [paymentMethod, setPaymentMethod] = useState('esewa')
  const [paymentAccounts, setPaymentAccounts] = useState([])
  const [playerID, setPlayerID] = useState('')
  const [serverID, setServerID] = useState('')
  const [accountPassword, setAccountPassword] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [robloxStep, setRobloxStep] = useState(1)
  const [txCode, setTxCode] = useState('')
  const [screenshot, setScreenshot] = useState(null)
  const [screenshotPreview, setScreenshotPreview] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [orderResult, setOrderResult] = useState(null)
  const [khaltiSession, setKhaltiSession] = useState(null)
  const [verifyingKhalti, setVerifyingKhalti] = useState(false)
  const { showToast } = useToast()

  const sortedPackages = sortGamePackages(game, game?.packages)
  const isFreeFire = game?.slug === 'free-fire' || /free\s*fire/i.test(game?.name || '')
  const isRoblox = /^(roblox|robux(-code)?)$/i.test(String(game?.slug || '').trim()) || /roblox|robux/i.test(String(game?.name || ''))
  const gameUnavailable = game?.is_available === false || (sortedPackages.length > 0 && sortedPackages.every(p => p.is_available === false))
  const selectedUnavailable = selectedPackage?.is_available === false
  const { mainPackages, levelUpPackages, membershipPackages } = isFreeFire
    ? splitFreeFirePackages(sortedPackages)
    : { mainPackages: sortedPackages, levelUpPackages: [], membershipPackages: [] }

  useEffect(() => {
    if (sortedPackages.length > 0) {
      const preselected = game.initialPackageId
        ? sortedPackages.find(p => p.id === game.initialPackageId && p.is_available !== false)
        : null
      const firstAvail = sortedPackages.find(p => p.is_available !== false)
      setSelectedPackage(preselected || firstAvail || sortedPackages[0])
    }
    setQuantity(1)
    setKhaltiSession(null)
    setRobloxStep(1)
    setAccountPassword('')
    setCustomerEmail('')
    setServicePaused(Boolean(ordersPaused))
    fetchPaymentAccounts()
    siteAPI.getInfo()
      .then(({ data }) => {
        if (data?.success && typeof data.orders_paused === 'boolean') {
          setServicePaused(data.orders_paused)
        }
      })
      .catch(() => {})
  }, [game, ordersPaused])

  function handleRobloxNext() {
    if (robloxStep === 1) {
      const cleanUser = playerID.trim()
      if (!cleanUser) {
        showToast('Roblox Username is required', 'warning')
        return
      }
      if (!/^[a-zA-Z0-9_]{3,20}$/.test(cleanUser)) {
        showToast('Enter a valid Roblox Username (3–20 letters, numbers, or _)', 'warning')
        return
      }
      if (!accountPassword.trim()) {
        showToast('Roblox Password is required', 'warning')
        return
      }
      setRobloxStep(2)
      return
    }
    if (robloxStep === 2) {
      const cleanEmail = customerEmail.trim()
      if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        showToast('Please enter a valid Gmail / Email address or leave it blank', 'warning')
        return
      }
      setRobloxStep(3)
    }
  }

  async function fetchPaymentAccounts() {
    try {
      const { data } = await paymentAPI.getAccounts()
      if (data.success) setPaymentAccounts(data.accounts)
    } catch {}
  }

  function handleScreenshotChange(e) {
    const file = e.target.files[0]
    if (!file) return
    setScreenshot(file)
    const reader = new FileReader()
    reader.onload = evt => setScreenshotPreview(evt.target.result)
    reader.readAsDataURL(file)
  }

  const activeAccount = paymentAccounts.find(a =>
    a.id === paymentMethod ||
    a.method === paymentMethod ||
    (paymentMethod === 'fonepay' && a.id === 'bank_transfer')
  )
  const isKhaltiDynamic = paymentMethod === 'khalti' && Boolean(activeAccount?.dynamic_qr_supported)

  async function handleSubmit(e) {
    e.preventDefault()
    if (servicePaused) {
      showToast('Service Temporarily Paused. New orders are temporarily unavailable.', 'warning')
      return
    }
    if (!currentUser) {
      showToast('Please register or login to continue your top-up order.', 'warning')
      onRequireAuth?.('register', selectedPackage?.id)
      return
    }
    if (!selectedPackage) { showToast('Please select a package', 'warning'); return }
    if (gameUnavailable || selectedUnavailable) {
      showToast('Currently unavailable for top-up.', 'error')
      return
    }
    if (!playerID.trim()) { showToast(`${game.player_id_label || 'Player ID'} is required`, 'warning'); return }
    if (isRoblox && !accountPassword.trim()) {
      showToast('Roblox Password is required', 'warning')
      return
    }
    if (!isRoblox && game.requires_server_id === 1 && !serverID.trim()) {
      showToast(`${game.server_id_label || 'Server ID / Zone ID'} is required`, 'warning')
      return
    }

    if (isKhaltiDynamic) {
      setSubmitting(true)
      try {
        const { data } = await paymentAPI.initiateKhalti({
          game_id: game.id || game.slug,
          package_id: selectedPackage.id,
          quantity,
          player_id: playerID.trim(),
          server_id: !isRoblox && game.requires_server_id ? serverID.trim() : null,
          ...(isRoblox && accountPassword.trim() ? { account_password: accountPassword.trim() } : {}),
          ...(customerEmail.trim() ? { customer_email: customerEmail.trim() } : {}),
        })
        if (data.success && data.qr_data_url) {
          setKhaltiSession(data)
          showToast('Khalti Dynamic QR generated! Scan or pay now.', 'success')
        } else {
          showToast(data.error || 'Could not generate Khalti Dynamic QR', 'error')
        }
      } catch (err) {
        if (err.response?.status === 503 && err.response?.data?.paused) {
          setServicePaused(true)
        }
        showToast(err.response?.data?.error || 'Failed to initiate Khalti payment', 'error')
      }
      setSubmitting(false)
      return
    }

    if (!txCode.trim() || txCode.trim().length < 4) {
      showToast('Please enter a valid Transaction ID (min 4 characters)', 'warning')
      return
    }
    if (!screenshot) {
      showToast('Please upload your Payment Screenshot', 'warning')
      return
    }

    setSubmitting(true)
    try {
      const formData = new FormData()
      formData.append('game_id', game.id || game.slug)
      formData.append('package_id', selectedPackage.id)
      formData.append('quantity', String(quantity))
      formData.append('player_id', playerID.trim())
      if (!isRoblox && game.requires_server_id && serverID) formData.append('server_id', serverID)
      if (isRoblox && accountPassword.trim()) formData.append('account_password', accountPassword.trim())
      if (customerEmail.trim()) formData.append('customer_email', customerEmail.trim())
      formData.append('payment_method', paymentMethod)
      if (txCode) formData.append('transaction_code', txCode)
      if (screenshot) formData.append('screenshot', screenshot)

      const { data } = await ordersAPI.create(formData)
      if (data.success) {
        setOrderResult(data.order)
        showToast('Order placed! Payment is PENDING verification. 🎉', 'success')
      } else {
        showToast(data.error || 'Failed to place order', 'error')
      }
    } catch (err) {
      if (err.response?.status === 503 && err.response?.data?.paused) {
        setServicePaused(true)
      }
      showToast(err.response?.data?.error || 'Network error. Please try again.', 'error')
    }
    setSubmitting(false)
  }

  async function handleVerifyKhalti() {
    if (!khaltiSession?.order?.id) return
    setVerifyingKhalti(true)
    try {
      const { data } = await paymentAPI.verifyKhalti({
        order_id: khaltiSession.order.id,
        pidx: khaltiSession.pidx,
      })
      if (data.verified) {
        setOrderResult(data.order)
        showToast('Khalti payment verified automatically! 🎉', 'success')
      } else {
        showToast(data.message || 'Payment not completed yet. Please complete payment and try again.', 'warning')
      }
    } catch (err) {
      showToast(err.response?.data?.error || 'Verification failed', 'error')
    }
    setVerifyingKhalti(false)
  }

  const selectedMethodMeta = PAYMENT_METHODS.find(m => m.id === paymentMethod) || PAYMENT_METHODS[0]
  const unitPrice = selectedPackage ? Number(selectedPackage.price) : 0
  const totalAmount = selectedPackage ? Math.round(unitPrice * quantity * 100) / 100 : 0

  function updateQuantity(nextVal) {
    const parsed = parseInt(nextVal, 10)
    const safeQty = Number.isFinite(parsed) && parsed >= 1 ? parsed : 1
    setQuantity(safeQty)
    setKhaltiSession(null)
  }

  function getSelectedQrImage() {
    const dbQr = activeAccount?.qr_image || activeAccount?.qr_code || ''
    // Never use legacy SVG poster QR images
    if (dbQr && !dbQr.endsWith('.svg') && !dbQr.includes('fonepay-qr')) {
      return dbQr
    }
    return selectedMethodMeta.qrFallback
  }

  function copyAccountNumber(text) {
    if (!text) return
    navigator.clipboard?.writeText(text)
    showToast('Account ID copied!', 'success')
  }

  if (!game) return null

  return (
    <div className="modal-overlay active" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" role="dialog" aria-modal="true" style={{ maxWidth: 580 }}>
        <button type="button" className="modal-close" aria-label="Close modal" onClick={onClose}>&times;</button>

        {gameUnavailable ? (
          <div style={{ textAlign: 'center', padding: '28px 10px' }}>
            <div style={{ fontSize: '2.6rem', marginBottom: 12 }}>🚫</div>
            <div style={{ display: 'inline-block', padding: '4px 12px', borderRadius: 999, background: 'rgba(239,68,68,0.16)', border: '1px solid rgba(239,68,68,0.45)', color: '#fca5a5', fontSize: '0.78rem', fontWeight: 800, letterSpacing: 1, marginBottom: 10 }}>
              NOT AVAILABLE
            </div>
            <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.5rem', marginBottom: 8, color: '#f8fafc' }}>
              {game.name}
            </h2>
            <p style={{ color: 'var(--text-muted)', marginBottom: 22 }}>
              Currently unavailable for top-up.
            </p>
            <button type="button" className="btn btn-outline" onClick={onClose}>Close</button>
          </div>
        ) : orderResult ? (
          // Success State
          <div style={{ textAlign: 'center', padding: '20px 0' }}>
            <div style={{ fontSize: '3rem', marginBottom: 15 }}>🎉</div>
            <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.8rem', marginBottom: 10, color: 'var(--accent-green)' }}>
              Order Placed!
            </h2>
            <p style={{ color: 'var(--text-muted)', marginBottom: 20 }}>
              Your order has been received and is being processed.
            </p>
            <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '20px', marginBottom: 20, textAlign: 'left' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ color: 'var(--text-muted)' }}>Order ID:</span>
                <strong style={{ color: 'var(--primary-cyan)', fontFamily: 'monospace' }}>#{orderResult.id}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ color: 'var(--text-muted)' }}>Game:</span>
                <strong>{orderResult.game_name}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ color: 'var(--text-muted)' }}>Package:</span>
                <strong>
                  {orderResult.package_name}
                  {Number(orderResult.quantity) > 1 ? ` × ${orderResult.quantity}` : ''}
                </strong>
              </div>
              {Number(orderResult.quantity) > 1 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span style={{ color: 'var(--text-muted)' }}>Quantity:</span>
                  <strong>{orderResult.quantity} × Rs. {orderResult.unit_price ?? Math.round((Number(orderResult.price) / Number(orderResult.quantity)) * 100) / 100}</strong>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>Total Amount:</span>
                <strong style={{ color: 'var(--accent-gold)' }}>Rs. {orderResult.price}</strong>
              </div>
            </div>
            <span className={`status-badge status-${orderResult.status}`}>{orderResult.status.toUpperCase()}</span>
            <div style={{ marginTop: 20 }}>
              <button className="btn btn-outline" onClick={onClose}>Close</button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            {servicePaused && (
              <div
                style={{
                  marginTop: 26,
                  marginBottom: 14,
                  padding: '10px 14px',
                  borderRadius: 'var(--radius-md)',
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.45)',
                  color: '#fecaca',
                  fontSize: '0.86rem',
                  fontWeight: 600,
                }}
              >
                ⏸ Service Temporarily Paused — You can view packages and prices, but new order submissions are temporarily paused.
              </div>
            )}
            {/* Game Header */}
            <div className="modal-game-header">
              <img src={getGameLogo(game)} alt={game.name}
                onError={e => { e.target.src = ''; e.target.style.display='none' }} />
              <div>
                <h2>{game.name}</h2>
                <p>{game.category} • {game.currency_name}</p>
              </div>
            </div>

            {/* Package Selection (always visible so guests can browse packages and prices without entering credentials) */}
            <h4 style={{ color: 'var(--primary-cyan)', marginBottom: 10, fontSize: '0.85rem', fontWeight: 700, letterSpacing: 1 }}>
              SELECT PACKAGE
            </h4>
            <div className="packages-grid" style={isRoblox ? { marginBottom: 18 } : undefined}>
              {mainPackages.map(pkg => {
                const pkgUnavail = pkg.is_available === false
                return (
                <div
                  key={pkg.id}
                  className={`package-card ${selectedPackage?.id === pkg.id ? 'selected' : ''}`}
                  style={pkgUnavail ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}
                  onClick={() => { if (!pkgUnavail) { setSelectedPackage(pkg); setKhaltiSession(null) } }}
                >
                  {pkgUnavail
                    ? <span className="package-badge-label" style={{ background: 'rgba(239,68,68,0.85)', color: '#fff' }}>NOT AVAILABLE</span>
                    : (pkg.badge && <span className="package-badge-label">{pkg.badge}</span>)}
                  <div className="package-name">{pkg.name}</div>
                  {isRoblox ? (
                    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {pkg.original_price != null && Number(pkg.original_price) > 0 && (
                        <span className="package-orig-price" style={{ marginTop: 0 }}>Rs. {pkg.original_price}</span>
                      )}
                      <span className="package-price">Rs. {pkg.price}</span>
                    </div>
                  ) : (
                    <>
                      <div className="package-price">Rs. {pkg.price}</div>
                      {pkg.original_price && pkg.original_price > pkg.price && (
                        <div className="package-orig-price">Rs. {pkg.original_price}</div>
                      )}
                    </>
                  )}
                  {pkgUnavail && (
                    <div style={{ fontSize: '0.68rem', color: '#fca5a5', marginTop: 4 }}>Currently unavailable for top-up.</div>
                  )}
                </div>
                )
              })}
            </div>

            {isRoblox && (
              <div className="roblox-steps-grid">
                {[
                  { step: 1, label: '1. Account' },
                  { step: 2, label: '2. Email (Opt.)' },
                  { step: 3, label: '3. Pay' },
                ].map(item => {
                  const active = robloxStep === item.step
                  const done = robloxStep > item.step
                  return (
                    <div
                      key={item.step}
                      className="roblox-step-pill"
                      style={{
                        border: `1px solid ${active ? 'var(--primary-cyan)' : done ? 'rgba(34,197,94,0.45)' : 'var(--border-color)'}`,
                        background: active ? 'rgba(0,224,255,0.12)' : done ? 'rgba(34,197,94,0.08)' : 'rgba(255,255,255,0.03)',
                        color: active ? 'var(--primary-cyan)' : done ? '#22c55e' : 'var(--text-muted)',
                      }}
                    >
                      {done ? '✓ ' : ''}{item.label}
                    </div>
                  )
                })}
              </div>
            )}

            {isRoblox && robloxStep === 1 && (
              <div>
                <h4 style={{ color: 'var(--primary-cyan)', marginBottom: 10, fontSize: '0.85rem', fontWeight: 700, letterSpacing: 1 }}>
                  STEP 1: ROBLOX ACCOUNT DETAILS
                </h4>
                <div className="form-group">
                  <label className="form-label">{game.player_id_label || 'Roblox Username'} *</label>
                  <input
                    className="form-input"
                    type="text"
                    placeholder={game.player_id_placeholder || 'e.g. ThakuriGamer99'}
                    value={playerID}
                    onChange={e => setPlayerID(e.target.value)}
                    autoFocus
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">{game.server_id_label || 'Roblox Password'} *</label>
                  <input
                    className="form-input"
                    type="password"
                    placeholder={game.server_id_placeholder || 'Enter Roblox Password'}
                    value={accountPassword}
                    onChange={e => setAccountPassword(e.target.value)}
                    required
                  />
                  <small style={{ display: 'block', color: 'var(--text-dim)', marginTop: 6, fontSize: '0.78rem' }}>
                    🔑 Password is required by Matrix Supplier for Robux Code top-up and is stored securely.
                  </small>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ width: '100%' }}
                  disabled={servicePaused || gameUnavailable || selectedUnavailable}
                  onClick={handleRobloxNext}
                >
                  {servicePaused ? '⏸ Service Temporarily Paused' : 'Next: Email (Optional) →'}
                </button>
              </div>
            )}

            {isRoblox && robloxStep === 2 && (
              <div>
                <h4 style={{ color: 'var(--primary-cyan)', marginBottom: 10, fontSize: '0.85rem', fontWeight: 700, letterSpacing: 1 }}>
                  STEP 2: GMAIL ID / EMAIL ADDRESS (OPTIONAL)
                </h4>
                <div className="form-group">
                  <label className="form-label">Gmail ID / Email Address (Optional for order updates)</label>
                  <input
                    className="form-input"
                    type="email"
                    placeholder="e.g. gamer@gmail.com (optional)"
                    value={customerEmail}
                    onChange={e => setCustomerEmail(e.target.value)}
                    autoFocus
                  />
                  <small style={{ display: 'block', color: 'var(--text-dim)', marginTop: 6, fontSize: '0.78rem' }}>
                    📧 Used only for order updates. Never enter your Gmail password.
                  </small>
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-outline" style={{ flex: '1 1 110px' }} onClick={() => setRobloxStep(1)}>
                    ← Back
                  </button>
                  <button type="button" className="btn btn-primary" style={{ flex: '2 1 200px' }} onClick={handleRobloxNext}>
                    Next: Robux Package &amp; Payment →
                  </button>
                </div>
              </div>
            )}

            {(!isRoblox || robloxStep === 3) && (
              <>
                {isRoblox && (
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                    padding: '10px 12px',
                    marginBottom: 14,
                    borderRadius: 'var(--radius-sm)',
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid var(--border-color)',
                    fontSize: '0.82rem'
                  }}>
                    <div>
                      <div>👤 Username: <strong style={{ color: 'var(--primary-cyan)' }}>{playerID.trim()}</strong></div>
                      {customerEmail.trim() && (
                        <div style={{ color: 'var(--text-muted)', marginTop: 2 }}>📧 Email: {customerEmail.trim()}</div>
                      )}
                    </div>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setRobloxStep(1)}>
                      ✏️ Edit
                    </button>
                  </div>
                )}

            {isFreeFire && levelUpPackages.length > 0 && (
              <div style={{ marginTop: 18, marginBottom: 18 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 6 }}>
                  <h4 style={{ color: 'var(--accent-gold)', margin: 0, fontSize: '0.88rem', fontWeight: 800, letterSpacing: 1 }}>
                    🔥 LEVEL UP PASS
                  </h4>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    Complete Level Up Pass includes all levels from Level 6 to Level 30
                  </span>
                </div>
                <div className="packages-grid">
                  {levelUpPackages.map(pkg => {
                    const isComplete = /complete/i.test(pkg.name || '')
                    return (
                      <div
                        key={pkg.id}
                        className={`package-card ${isComplete ? 'package-card-full' : ''} ${selectedPackage?.id === pkg.id ? 'selected' : ''}`}
                        onClick={() => { setSelectedPackage(pkg); setKhaltiSession(null) }}
                      >
                        {pkg.badge && <span className="package-badge-label">{pkg.badge}</span>}
                        <div className="package-name">{pkg.name}</div>
                        {isComplete && (
                          <div style={{ fontSize: '0.74rem', color: 'var(--primary-cyan)', marginBottom: 4 }}>
                            Includes all levels from Level 6 to Level 30
                          </div>
                        )}
                        <div className="package-price">Rs. {pkg.price}</div>
                        {pkg.original_price && pkg.original_price > pkg.price && (
                          <div className="package-orig-price">Rs. {pkg.original_price}</div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {isFreeFire && membershipPackages.length > 0 && (
              <div style={{ marginTop: 18, marginBottom: 18 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 6 }}>
                  <h4 style={{ color: 'var(--primary-cyan)', margin: 0, fontSize: '0.88rem', fontWeight: 800, letterSpacing: 1 }}>
                    👑 MEMBERSHIP
                  </h4>
                </div>
                <div className="packages-grid">
                  {membershipPackages.map(pkg => (
                    <div
                      key={pkg.id}
                      className={`package-card ${selectedPackage?.id === pkg.id ? 'selected' : ''}`}
                      onClick={() => { setSelectedPackage(pkg); setKhaltiSession(null) }}
                    >
                      {pkg.badge && <span className="package-badge-label">{pkg.badge}</span>}
                      <div className="package-name">{pkg.name}</div>
                      <div className="package-price">Rs. {pkg.price}</div>
                      {pkg.original_price && pkg.original_price > pkg.price && (
                        <div className="package-orig-price">Rs. {pkg.original_price}</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedPackage && (
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 12,
                padding: '12px 14px',
                marginBottom: 18,
                borderRadius: 'var(--radius-sm)',
                background: 'rgba(0, 240, 255, 0.06)',
                border: '1px solid rgba(0, 240, 255, 0.25)',
                fontSize: '0.86rem'
              }}>
                <div style={{ minWidth: 0 }}>
                  <span style={{ color: 'var(--text-muted)' }}>Selected: </span>
                  <strong style={{ color: '#fff' }}>{selectedPackage.name}</strong>
                  {/complete/i.test(selectedPackage.name || '') && (
                    <span style={{ color: 'var(--primary-cyan)', marginLeft: 6, fontSize: '0.76rem' }}>
                      (Includes all levels from Level 6 to Level 30)
                    </span>
                  )}
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: 3 }}>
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
                    padding: '3px 5px'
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
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                    {isRoblox && selectedPackage.original_price != null && Number(selectedPackage.original_price) > 0 && (
                      <span className="package-orig-price" style={{ marginTop: 0 }}>
                        Rs. {Math.round(Number(selectedPackage.original_price) * quantity * 100) / 100}
                      </span>
                    )}
                    <strong style={{ color: 'var(--accent-gold)', fontSize: '0.98rem' }}>Rs. {totalAmount}</strong>
                  </div>
                </div>
              </div>
            )}

            {!isRoblox && (
              <>
                {/* Player Info */}
                <h4 style={{ color: 'var(--primary-cyan)', marginBottom: 10, fontSize: '0.85rem', fontWeight: 700, letterSpacing: 1 }}>
                  PLAYER INFORMATION
                </h4>
                <div className="form-group">
                  <label className="form-label">{game.player_id_label || 'Player ID'} *</label>
                  <input className="form-input" type="text"
                    placeholder={`Enter your ${game.player_id_label || 'Player ID'}`}
                    value={playerID} onChange={e => setPlayerID(e.target.value)} required />
                </div>
                {!isRoblox && game.requires_server_id === 1 && (
                  <div className="form-group">
                    <label className="form-label">{game.server_id_label || 'Server ID / Zone ID'} *</label>
                    <input
                      className="form-input"
                      type={/password/i.test(game.server_id_label || '') ? 'password' : 'text'}
                      placeholder={game.server_id_placeholder || 'Enter Server or Zone ID'}
                      value={serverID}
                      onChange={e => setServerID(e.target.value)}
                      required
                    />
                  </div>
                )}
              </>
            )}

            {/* Payment Method */}
            <h4 className="checkout-section-title">
              PAYMENT METHOD — THAKURI GAMING STORE
            </h4>
            <div className="payment-methods-grid">
              {PAYMENT_METHODS.map(m => (
                <button
                  key={m.id}
                  type="button"
                  className={`payment-method-btn ${paymentMethod === m.id ? 'selected' : ''}`}
                  onClick={() => setPaymentMethod(m.id)}
                >
                  <span className="pm-badge" style={{ background: m.accent }}>{m.badge}</span>
                  <span className="pm-text">
                    <strong>{m.label}</strong>
                    <small>{m.sublabel}</small>
                  </span>
                </button>
              ))}
            </div>

            {/* Selected QR Box */}
            {isKhaltiDynamic && khaltiSession ? (
              <div className="qr-box" key="khalti-dynamic">
                <div className="qr-box-header">
                  <span className="qr-method-pill">Khalti • Dynamic QR</span>
                  <span className="qr-merchant-tag">Order #{khaltiSession.order.id}</span>
                </div>

                <div className="qr-frame">
                  <img
                    src={khaltiSession.qr_data_url}
                    alt="Khalti Dynamic Payment QR"
                    className="qr-image"
                  />
                </div>

                <div className="qr-amount-pill">
                  प्याकेज: <strong>{khaltiSession.order.package_name || selectedPackage?.name}{Number(khaltiSession.order.quantity) > 1 ? ` × ${khaltiSession.order.quantity}` : ''}</strong> • तिर्नुपर्ने ठ्याक्कै रकम: <strong>NPR {khaltiSession.order.price}</strong>
                </div>

                <p className="qr-instructions">
                  यो Dynamic QR Khalti बाट स्क्यान गर्नुहोस् वा तलको बटन थिचेर पेमेन्ट गर्नुहोस्, त्यसपछि <strong>पेमेन्ट भेरिफाई गर्नुहोस्</strong> मा थिच्नुहोस्।
                </p>

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
                  <a
                    href={khaltiSession.payment_url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-outline"
                    style={{ flex: '1 1 180px', textAlign: 'center', minWidth: 0 }}
                  >
                    🟣 Khalti बाट तिर्नुहोस्
                  </a>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: '1 1 180px', minWidth: 0 }}
                    disabled={verifyingKhalti}
                    onClick={handleVerifyKhalti}
                  >
                    {verifyingKhalti ? '⏳ जाँच हुँदैछ...' : '🔄 पेमेन्ट भेरिफाई गर्नुहोस्'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="qr-box" key={paymentMethod}>
                  <div className="qr-box-header">
                    <span className="qr-method-pill">
                      {selectedMethodMeta.label} • {isKhaltiDynamic ? 'Dynamic QR Ready' : 'Personal QR (Static)'}
                    </span>
                    <span className="qr-merchant-tag">THAKURITOPUPCENTER100</span>
                  </div>

                  {!isKhaltiDynamic && activeAccount?.account_number && (
                    <div className="qr-account-row">
                      <span>Account: <strong style={{ color: 'var(--primary-cyan)' }}>{activeAccount.account_number}</strong></span>
                      <button
                        type="button"
                        className="copy-mini-btn"
                        onClick={() => copyAccountNumber(activeAccount.account_number)}
                      >
                        Copy
                      </button>
                    </div>
                  )}

                  {!isKhaltiDynamic && (
                    <div className="qr-frame">
                      <img
                        src={getSelectedQrImage()}
                        alt={`${selectedMethodMeta.label} QR`}
                        className="qr-image"
                      />
                    </div>
                  )}

                  <div className="qr-amount-pill">
                    प्याकेज: <strong>{selectedPackage?.name ?? '—'}{selectedPackage && quantity > 1 ? ` × ${quantity}` : ''}</strong> • तिर्नुपर्ने ठ्याक्कै रकम: <strong>NPR {selectedPackage ? totalAmount : '—'}</strong>
                  </div>

                  <p className="qr-instructions" style={{ textTransform: 'uppercase', fontWeight: 600, lineHeight: 1.6 }}>
                    {isKhaltiDynamic ? (
                      <>तलको <strong>KHALTI DYNAMIC QR बनाउनुहोस्</strong> बटन थिचेर <strong>NPR {selectedPackage ? totalAmount : '—'}</strong> को लागि तुरुन्तै भेरिफाई हुने QR बनाउनुहोस्। (CLICK GENERATE KHALTI DYNAMIC QR BELOW FOR NPR {selectedPackage ? totalAmount : '—'})</>
                    ) : (
                      <>
                        माथिको <strong>{selectedMethodMeta.label}</strong> स्क्यान गरेर ठ्याक्कै <strong>NPR {selectedPackage ? totalAmount : '—'}</strong> तिर्नुहोस्। <strong>REMARKS मा आफ्नो NAME राख्नुहोस्।</strong> तल आफ्नो TRANSACTION ID र पेमेन्टको SCREENSHOT अपलोड गर्नुहोस् — भेरिफाई नभएसम्म तपाईँको अर्डर <strong>PENDING</strong> रहनेछ।
                      </>
                    )}
                  </p>
                </div>

                {!isKhaltiDynamic && (
                  <div className="payment-proof-card">
                    <div className="form-group">
                      <label className="form-label">Transaction ID (ट्रान्जेक्सन कोड) *</label>
                      <input
                        className="form-input"
                        type="text"
                        placeholder="Transaction ID (उदा. 24XY123456)"
                        value={txCode}
                        onChange={e => setTxCode(e.target.value)}
                        required
                      />
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label className="form-label">Payment Screenshot अपलोड गर्नुहोस् *</label>
                      <label className="payment-upload-box">
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleScreenshotChange}
                          style={{ display: 'none' }}
                        />
                        <div className="upload-box-content">
                          <span style={{ fontSize: '1.4rem', flexShrink: 0 }}>{screenshot ? '✅' : '📸'}</span>
                          <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                            <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                              {screenshot ? screenshot.name : 'पेमेन्ट Screenshot अपलोड गर्न यहाँ थिच्नुहोस्'}
                            </div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                              JPG, PNG, WEBP सपोर्ट हुन्छ (अधिकतम 4MB)
                            </div>
                          </div>
                        </div>
                      </label>
                      {screenshotPreview && (
                        <div className="screenshot-preview-wrap">
                          <img
                            src={screenshotPreview}
                            alt="Payment Screenshot Preview"
                            className="screenshot-preview-img"
                          />
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            style={{ marginTop: 8 }}
                            onClick={() => { setScreenshot(null); setScreenshotPreview(null) }}
                          >
                            Remove Screenshot
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {isRoblox && (
                    <button type="button" className="btn btn-outline" style={{ flex: '0 0 auto' }} onClick={() => setRobloxStep(2)} disabled={submitting}>
                      ← Back
                    </button>
                  )}
                  <button
                    type="submit"
                    className="btn btn-primary submit-payment-btn"
                    style={{ flex: '1 1 220px', minWidth: 0 }}
                    disabled={submitting || servicePaused || gameUnavailable || selectedUnavailable}
                  >
                    {servicePaused
                      ? '⏸ Service Temporarily Paused'
                      : !currentUser
                        ? `🔒 Register / Login to Top-Up — NPR ${selectedPackage ? totalAmount : '—'}`
                        : submitting
                          ? (isKhaltiDynamic ? '⏳ Khalti QR बन्दैछ...' : '⏳ पेमेन्ट पठाउँदैछ...')
                          : isKhaltiDynamic
                            ? `🟣 Khalti Dynamic QR बनाउनुहोस् — NPR ${selectedPackage ? totalAmount : '—'}`
                            : `⚡ पेमेन्ट पठाउनुहोस् — NPR ${selectedPackage ? totalAmount : '—'}`}
                  </button>
                </div>
              </>
            )}
              </>
            )}
          </form>
        )}
      </div>
    </div>
  )
}
