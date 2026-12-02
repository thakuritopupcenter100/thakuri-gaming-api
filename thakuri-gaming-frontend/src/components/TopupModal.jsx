import { useState, useEffect } from 'react'
import { useToast } from '../context/ToastContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { paymentAPI, ordersAPI } from '../services/api.js'
import { getGameLogo } from '../utils/gameLogos.js'
import { sortGamePackages } from '../utils/packageSort.js'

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

export default function TopupModal({ game, onClose }) {
  const [selectedPackage, setSelectedPackage] = useState(null)
  const [paymentMethod, setPaymentMethod] = useState('esewa')
  const [paymentAccounts, setPaymentAccounts] = useState([])
  const [playerID, setPlayerID] = useState('')
  const [serverID, setServerID] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [txCode, setTxCode] = useState('')
  const [screenshot, setScreenshot] = useState(null)
  const [screenshotPreview, setScreenshotPreview] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [orderResult, setOrderResult] = useState(null)
  const [khaltiSession, setKhaltiSession] = useState(null)
  const [verifyingKhalti, setVerifyingKhalti] = useState(false)
  const { showToast } = useToast()
  const { currentUser } = useAuth()

  const sortedPackages = sortGamePackages(game, game?.packages)

  useEffect(() => {
    if (sortedPackages.length > 0) {
      const preselected = game.initialPackageId
        ? sortedPackages.find(p => p.id === game.initialPackageId)
        : null
      setSelectedPackage(preselected || sortedPackages[0])
    }
    fetchPaymentAccounts()
  }, [game])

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
    if (!selectedPackage) { showToast('Please select a package', 'warning'); return }
    if (!playerID.trim()) { showToast(`${game.player_id_label || 'Player ID'} is required`, 'warning'); return }
    if (game.requires_server_id === 1 && !serverID.trim()) {
      showToast(`${game.server_id_label || 'Server ID / Zone ID'} is required`, 'warning')
      return
    }

    if (isKhaltiDynamic) {
      setSubmitting(true)
      try {
        const { data } = await paymentAPI.initiateKhalti({
          game_id: game.id || game.slug,
          package_id: selectedPackage.id,
          player_id: playerID.trim(),
          server_id: game.requires_server_id ? serverID.trim() : null,
          customer_name: !currentUser ? customerName : undefined,
          customer_phone: !currentUser ? customerPhone : undefined,
        })
        if (data.success && data.qr_data_url) {
          setKhaltiSession(data)
          showToast('Khalti Dynamic QR generated! Scan or pay now.', 'success')
        } else {
          showToast(data.error || 'Could not generate Khalti Dynamic QR', 'error')
        }
      } catch (err) {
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
      formData.append('player_id', playerID)
      if (game.requires_server_id && serverID) formData.append('server_id', serverID)
      formData.append('payment_method', paymentMethod)
      if (txCode) formData.append('transaction_code', txCode)
      if (screenshot) formData.append('screenshot', screenshot)
      if (!currentUser) {
        formData.append('customer_name', customerName)
        formData.append('customer_phone', customerPhone)
      }

      const { data } = await ordersAPI.create(formData)
      if (data.success) {
        setOrderResult(data.order)
        showToast('Order placed! Payment is PENDING verification. 🎉', 'success')
      } else {
        showToast(data.error || 'Failed to place order', 'error')
      }
    } catch (err) {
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
      <div className="modal-box" style={{ maxWidth: 580 }}>
        <button className="modal-close" onClick={onClose}>&times;</button>

        {orderResult ? (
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
                <strong>{orderResult.package_name}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>Amount:</span>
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
            {/* Game Header */}
            <div className="modal-game-header">
              <img src={getGameLogo(game)} alt={game.name}
                onError={e => { e.target.src = ''; e.target.style.display='none' }} />
              <div>
                <h2>{game.name}</h2>
                <p>{game.category} • {game.currency_name}</p>
              </div>
            </div>

            {/* Package Selection */}
            <h4 style={{ color: 'var(--primary-cyan)', marginBottom: 10, fontSize: '0.85rem', fontWeight: 700, letterSpacing: 1 }}>
              SELECT PACKAGE
            </h4>
            <div className="packages-grid">
              {sortedPackages.map(pkg => (
                <div
                  key={pkg.id}
                  className={`package-card ${selectedPackage?.id === pkg.id ? 'selected' : ''}`}
                  onClick={() => setSelectedPackage(pkg)}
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
            {game.requires_server_id === 1 && (
              <div className="form-group">
                <label className="form-label">Server ID / Zone ID *</label>
                <input className="form-input" type="text" placeholder="Enter Server or Zone ID"
                  value={serverID} onChange={e => setServerID(e.target.value)} />
              </div>
            )}
            {!currentUser && (
              <>
                <div className="form-group">
                  <label className="form-label">Your Name</label>
                  <input className="form-input" type="text" placeholder="Ramesh Thakuri"
                    value={customerName} onChange={e => setCustomerName(e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">Your Phone</label>
                  <input className="form-input" type="tel" placeholder="98XXXXXXXX"
                    value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} />
                </div>
              </>
            )}

            {/* Payment Method */}
            <h4 className="checkout-section-title">
              PAYMENT METHOD — THAKURITOPUPCENTER100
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
                  तिर्नुपर्ने ठ्याक्कै रकम: <strong>NPR {khaltiSession.order.price}</strong>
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
                    style={{ flex: 1, textAlign: 'center' }}
                  >
                    🟣 Khalti बाट तिर्नुहोस्
                  </a>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: 1 }}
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
                    तिर्नुपर्ने ठ्याक्कै रकम: <strong>NPR {selectedPackage?.price ?? '—'}</strong>
                  </div>

                  <p className="qr-instructions" style={{ textTransform: 'uppercase', fontWeight: 600, lineHeight: 1.6 }}>
                    {isKhaltiDynamic ? (
                      <>तलको <strong>KHALTI DYNAMIC QR बनाउनुहोस्</strong> बटन थिचेर <strong>NPR {selectedPackage?.price ?? '—'}</strong> को लागि तुरुन्तै भेरिफाई हुने QR बनाउनुहोस्। (CLICK GENERATE KHALTI DYNAMIC QR BELOW FOR NPR {selectedPackage?.price ?? '—'})</>
                    ) : (
                      <>
                        माथिको <strong>{selectedMethodMeta.label}</strong> स्क्यान गरेर ठ्याक्कै <strong>NPR {selectedPackage?.price ?? '—'}</strong> तिर्नुहोस्। <strong>REMARKS मा आफ्नो NAME राख्नुहोस्।</strong> तल आफ्नो TRANSACTION ID र पेमेन्टको SCREENSHOT अपलोड गर्नुहोस् — भेरिफाई नभएसम्म तपाईँको अर्डर <strong>PENDING</strong> रहनेछ।
                        <br />
                        SCAN THE {selectedMethodMeta.label} ABOVE AND PAY EXACT AMOUNT <strong>NPR {selectedPackage?.price ?? '—'}</strong>. <strong>PLEASE WRITE YOUR NAME IN REMARKS.</strong> ENTER YOUR TRANSACTION ID AND UPLOAD YOUR SCREENSHOT BELOW — YOUR ORDER STAYS <strong>PENDING</strong> UNTIL VERIFIED.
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
                        placeholder="Transaction ID / Reference Code लेख्नुहोस् (उदा. 24XY123456)"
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
                          <span style={{ fontSize: '1.4rem' }}>{screenshot ? '✅' : '📸'}</span>
                          <div>
                            <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                              {screenshot ? screenshot.name : 'पेमेन्ट Screenshot अपलोड गर्न यहाँ थिच्नुहोस्'}
                            </div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                              JPG, PNG, WEBP सपोर्ट हुन्छ (अधिकतम 8MB)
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

                <button
                  type="submit"
                  className="btn btn-primary submit-payment-btn"
                  disabled={submitting}
                >
                  {submitting
                    ? (isKhaltiDynamic ? '⏳ Khalti QR बन्दैछ...' : '⏳ पेमेन्ट पठाउँदैछ...')
                    : isKhaltiDynamic
                      ? `🟣 Khalti Dynamic QR बनाउनुहोस् — NPR ${selectedPackage?.price ?? '—'}`
                      : `⚡ पेमेन्ट पठाउनुहोस् — NPR ${selectedPackage?.price ?? '—'}`}
                </button>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  )
}
