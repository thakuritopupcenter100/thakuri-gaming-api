import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { ordersAPI } from '../services/api.js'
import { createOrderSocket } from '../utils/wsClient.js'
import { formatNepalDateTime } from '../utils/dateFormat.js'

export default function OrderTrackModal({ onClose, onOpenAuth, siteInfo = null }) {
  const { currentUser } = useAuth()
  const [orderId, setOrderId] = useState('')
  const [verifyType, setVerifyType] = useState('player_id')
  const [verifyValue, setVerifyValue] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [order, setOrder] = useState(null)

  useEffect(() => {
    const token = localStorage.getItem('tk_token')
    if (!token || !currentUser) return
    const client = createOrderSocket({
      token,
      onMessage: (data) => {
        if (data.type === 'order_updated' && data.order) {
          setOrder(prev => (prev && prev.id === data.order.id ? { ...prev, ...data.order } : prev))
        } else if (data.type === 'order_message' && data.orderId && data.message) {
          setOrder(prev => {
            if (!prev || prev.id !== data.orderId) return prev
            const existing = Array.isArray(prev.messages) ? prev.messages : []
            const alreadyExists = data.message._id && existing.some(m => m._id === data.message._id)
            return {
              ...prev,
              admin_notes: data.admin_notes !== undefined ? data.admin_notes : prev.admin_notes,
              messages: alreadyExists ? existing : [...existing, data.message],
            }
          })
        }
      },
    })
    return () => client.close()
  }, [currentUser])

  useEffect(() => {
    if (!order || (order.status !== 'pending' && order.status !== 'processing')) return
    const timer = setInterval(async () => {
      try {
        const params = {}
        const cleanVerify = verifyValue.trim()
        if (cleanVerify) params[verifyType] = cleanVerify
        const { data } = await ordersAPI.track(order.id, params)
        if (data?.success && data.order) {
          setOrder(data.order)
        }
      } catch {}
    }, 10000)
    return () => clearInterval(timer)
  }, [order?.id, order?.status, verifyType, verifyValue])

  async function handleTrack(e) {
    e.preventDefault()
    const cleanId = orderId.trim().replace(/^#/, '')
    if (!cleanId) {
      setError('Please enter your Order ID (e.g., TK-123456).')
      return
    }
    const cleanVerify = verifyValue.trim()
    if (!currentUser && !cleanVerify) {
      setError('Guests must enter Player ID or Transaction Code to verify ownership.')
      return
    }

    setLoading(true)
    setError('')
    setOrder(null)
    try {
      const params = {}
      if (cleanVerify) {
        params[verifyType] = cleanVerify
      }
      const { data } = await ordersAPI.track(cleanId, params)
      if (data.success && data.order) {
        setOrder(data.order)
      } else {
        setError(data.error || 'Order not found.')
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Could not find order. Please check your details.')
    } finally {
      setLoading(false)
    }
  }

  function formatDate(dateStr) {
    return formatNepalDateTime(dateStr)
  }

  const whatsappNumber = (siteInfo?.whatsapp || '9717877741').replace(/\D/g, '')
  const isSupportPending = Boolean(order && order.order_type === 'customer_support' && order.status === 'pending')
  const supportWhatsappUrl = isSupportPending
    ? `https://wa.me/977${whatsappNumber}?text=${encodeURIComponent([
        'Hello THAKURI GAMING STORE, I need help with my Customer Support Top-Up order:',
        `Order ID: #${order.id}`,
        `Game: ${order.game_name}`,
        `Package: ${order.package_name}${Number(order.quantity) > 1 ? ` × ${order.quantity}` : ''}`,
        `Player UID: ${order.player_id}`,
        ...(order.server_id ? [`Zone ID: ${order.server_id}`] : []),
        `Amount: Rs. ${order.price}`,
      ].join('\n'))}`
    : ''

  return (
    <div className="modal-overlay active" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" role="dialog" aria-modal="true" style={{ maxWidth: 'min(520px, 100%)' }}>
        <button type="button" className="modal-close" aria-label="Close modal" onClick={onClose}>&times;</button>

        <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.5rem', marginBottom: 6 }}>
          🔍 Track Your Order
        </h2>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.86rem', marginBottom: 18 }}>
          Enter your Order ID (e.g., <span style={{ fontFamily: 'monospace', color: 'var(--primary-cyan)' }}>TK-123456</span>) to check live status.
        </p>

        <form onSubmit={handleTrack} style={{ marginBottom: 16 }}>
          <div className="form-group">
            <label className="form-label" htmlFor="track-order-id">Order ID</label>
            <input
              id="track-order-id"
              type="text"
              className="form-input"
              placeholder="e.g. TK-123456"
              value={orderId}
              onChange={e => setOrderId(e.target.value)}
              autoFocus
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="track-verify-value">
              {currentUser ? 'Player ID / Transaction Code (optional for your own orders)' : 'Verification (Required for Guest Orders)'}
            </label>
            <div className="track-verify-row">
              <select
                id="track-verify-type"
                aria-label="Verification Type"
                className="form-input track-verify-select"
                value={verifyType}
                onChange={e => setVerifyType(e.target.value)}
              >
                <option value="player_id">Player ID</option>
                <option value="transaction_code">Transaction Code</option>
              </select>
              <input
                id="track-verify-value"
                type="text"
                className="form-input"
                placeholder={verifyType === 'player_id' ? 'Enter Player ID' : 'Enter Txn Code'}
                value={verifyValue}
                onChange={e => setVerifyValue(e.target.value)}
              />
            </div>
          </div>

          {error && (
            <p style={{ color: 'var(--accent-red)', fontSize: '0.85rem', marginBottom: 10 }}>{error}</p>
          )}

          <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={loading}>
            {loading ? '⏳ Checking...' : '🔍 Track Order'}
          </button>
        </form>

        {!currentUser && onOpenAuth && (
          <div style={{ textAlign: 'center', fontSize: '0.82rem', color: 'var(--text-dim)', marginBottom: order ? 16 : 0 }}>
            Have an account?{' '}
            <button
              type="button"
              onClick={() => { onClose(); onOpenAuth('login') }}
              style={{ background: 'none', border: 'none', color: 'var(--primary-cyan)', cursor: 'pointer', padding: 0, fontWeight: 700 }}
            >
              Login to view all your orders
            </button>
          </div>
        )}

        {order && (
          <div style={{
            borderTop: '1px solid var(--border-color)',
            paddingTop: 16,
            marginTop: 8
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              <div>
                <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '1.1rem' }}>
                  Order <span style={{ color: 'var(--primary-cyan)' }}>#{order.id}</span>
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>{formatDate(order.created_at)}</div>
              </div>
              <span className={`status-badge status-${order.status}`}>{order.status === 'on_hold' ? 'On Hold' : order.status?.toUpperCase()}</span>
            </div>

            <div className="detail-grid-2" style={{ marginBottom: 12 }}>
              {[
                { label: '🎮 Game', value: order.game_name },
                { label: '📦 Package', value: `${order.package_name}${Number(order.quantity) > 1 ? ` × ${order.quantity}` : ''}` },
                Number(order.quantity) > 1 ? { label: '🔢 Quantity', value: `${order.quantity} × Rs. ${order.unit_price ?? Math.round((Number(order.price) / Number(order.quantity)) * 100) / 100}` } : null,
                { label: '🆔 Player ID', value: order.player_id, mono: true },
                order.server_id ? { label: '🌐 Server / Zone', value: order.server_id, mono: true } : null,
                { label: '💰 Amount', value: `Rs. ${order.price}`, color: 'var(--accent-gold)' },
                { label: '💳 Payment', value: order.payment_method === 'bank_transfer' ? 'NIMB Bank' : order.payment_method },
                { label: '🔍 Payment Status', value: order.payment_verified || 'unverified' },
                order.supplier_status ? { label: '🚀 Delivery Status', value: order.supplier_status } : null,
              ].filter(Boolean).map(item => (
                <div key={item.label} style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: '9px 11px', minWidth: 0 }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase', marginBottom: 3 }}>{item.label}</div>
                  <div style={{ fontWeight: 700, fontSize: '0.85rem', color: item.color || 'var(--text-white)', fontFamily: item.mono ? 'monospace' : 'inherit', wordBreak: 'break-all' }}>
                    {item.value || '—'}
                  </div>
                </div>
              ))}
            </div>

            {isSupportPending && (
              <div style={{ marginBottom: 12 }}>
                <a
                  href={supportWhatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary"
                  style={{ display: 'block', textAlign: 'center', textDecoration: 'none', fontWeight: 700 }}
                >
                  💬 Open WhatsApp Support (Order #{order.id})
                </a>
              </div>
            )}

            {order.supplier_failure_reason && (
              <div style={{ background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.35)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', marginBottom: 10, fontSize: '0.84rem', color: '#fca5a5' }}>
                <strong>⚠️ Delivery Error:</strong> {order.supplier_failure_reason}
              </div>
            )}

            {order.admin_notes && (
              <div style={{ background: 'rgba(0,224,255,0.06)', border: '1px solid rgba(0,224,255,0.25)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', marginBottom: 10, fontSize: '0.84rem', color: 'var(--primary-cyan)' }}>
                <strong>💬 Admin Note:</strong> {order.admin_notes}
              </div>
            )}

            {Array.isArray(order.messages) && order.messages.length > 0 && (
              <div style={{ background: 'rgba(0,0,0,0.22)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: 10, maxHeight: 150, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {order.messages.map((m, i) => (
                  <div key={m._id || i} style={{ fontSize: '0.8rem' }}>
                    <strong style={{ color: m.sender === 'admin' ? 'var(--primary-cyan)' : 'var(--accent-gold)' }}>
                      {m.sender === 'admin' ? '🛡️ Admin' : `👤 ${m.sender_name || 'Customer'}`}:
                    </strong>{' '}
                    <span>{m.text}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
