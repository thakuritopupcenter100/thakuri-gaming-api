import { useState, useEffect, useRef } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { ordersAPI } from '../services/api.js'
import { createOrderSocket } from '../utils/wsClient.js'
import { getAuthorizedMediaUrl } from '../utils/mediaUrl.js'
import { formatNepalDateTime } from '../utils/dateFormat.js'

export default function UserProfileModal({ onClose, ordersOnly = false, siteInfo = null }) {
  const { currentUser } = useAuth()
  const { showToast } = useToast()
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [selectedOrder, setSelectedOrder] = useState(null)
  const [replyText, setReplyText] = useState('')
  const [sendingReply, setSendingReply] = useState(false)
  const [wsConnected, setWsConnected] = useState(false)
  const wsRef = useRef(null)

  useEffect(() => {
    fetchOrders()
  }, [])

  useEffect(() => {
    const token = localStorage.getItem('tk_token')
    if (!token || !currentUser) return
    const client = createOrderSocket({
      token,
      onStatusChange: (connected) => setWsConnected(connected),
      onMessage: (data) => {
        if (data.type === 'order_message' && data.orderId && data.message) {
          const appendMsg = (order) => {
            if (order.id !== data.orderId) return order
            const existing = Array.isArray(order.messages) ? order.messages : []
            const alreadyExists = data.message._id && existing.some(m => m._id === data.message._id)
            return {
              ...order,
              admin_notes: data.admin_notes !== undefined ? data.admin_notes : order.admin_notes,
              messages: alreadyExists ? existing : [...existing, data.message],
            }
          }
          setOrders(prev => prev.map(appendMsg))
          setSelectedOrder(prev => (prev && prev.id === data.orderId ? appendMsg(prev) : prev))
          if (data.message.sender === 'admin') {
            showToast(`📩 Admin reply (#${data.orderId}): ${data.message.text}`, 'info')
          }
        } else if (data.type === 'order_updated' && data.order) {
          setOrders(prev => prev.map(o => o.id === data.order.id ? { ...o, ...data.order } : o))
          setSelectedOrder(prev => (prev && prev.id === data.order.id ? { ...prev, ...data.order } : prev))
        } else if (data.type === 'error' && data.error) {
          showToast(data.error, 'error')
        }
      },
    })
    wsRef.current = client
    return () => {
      client.close()
      wsRef.current = null
    }
  }, [currentUser])

  async function handleSendCustomerMessage(e) {
    e.preventDefault()
    if (!selectedOrder || sendingReply) return
    const trimmed = replyText.trim()
    if (!trimmed) return
    setSendingReply(true)
    try {
      const { data } = await ordersAPI.sendMessage(selectedOrder.id, trimmed)
      if (data.success && data.order) {
        setOrders(prev => prev.map(o => o.id === selectedOrder.id ? { ...o, ...data.order } : o))
        setSelectedOrder(prev => (prev && prev.id === selectedOrder.id ? { ...prev, ...data.order } : prev))
        setReplyText('')
      } else {
        showToast(data.error || 'Failed to send message.', 'error')
      }
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to send message.', 'error')
    } finally {
      setSendingReply(false)
    }
  }

  useEffect(() => {
    if (!currentUser) return
    const hasActiveOrders = orders.some(o => o.status === 'pending' || o.status === 'processing')
    if (!hasActiveOrders) return
    const timer = setInterval(() => {
      fetchOrders()
    }, 10000)
    return () => clearInterval(timer)
  }, [currentUser, orders])

  async function fetchOrders() {
    const token = localStorage.getItem('tk_token')
    if (!token) return
    try {
      const { data } = await ordersAPI.getMyOrders()
      if (data.success) setOrders(data.orders)
    } catch {}
    setLoading(false)
  }

  function formatDate(dateStr) {
    return formatNepalDateTime(dateStr)
  }

  const whatsappNumber = (siteInfo?.whatsapp || '9717877741').replace(/\D/g, '')
  function isCustomerSupportPending(o) {
    return Boolean(o && o.order_type === 'customer_support' && o.status === 'pending')
  }
  function buildSupportWhatsappUrl(o) {
    const lines = [
      'Hello THAKURI GAMING STORE, I need help with my Customer Support Top-Up order:',
      `Order ID: #${o.id}`,
      `Game: ${o.game_name}`,
      `Package: ${o.package_name}${Number(o.quantity) > 1 ? ` × ${o.quantity}` : ''}`,
      `Player UID: ${o.player_id}`,
    ]
    if (o.server_id) lines.push(`Zone ID: ${o.server_id}`)
    lines.push(`Amount: Rs. ${o.price}`)
    return `https://wa.me/977${whatsappNumber}?text=${encodeURIComponent(lines.join('\n'))}`
  }
  function handleOrderClick(o) {
    if (isCustomerSupportPending(o)) {
      window.open(buildSupportWhatsappUrl(o), '_blank', 'noopener,noreferrer')
    }
    setSelectedOrder(o)
  }

  if (!currentUser) return null

  return (
    <div className="modal-overlay active" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" role="dialog" aria-modal="true" style={{ maxWidth: 560 }}>
        <button type="button" className="modal-close" aria-label="Close modal" onClick={onClose}>&times;</button>

        <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.5rem', marginBottom: ordersOnly ? 8 : 20 }}>
          {ordersOnly ? '📦 My Orders' : '👤 My Profile'}
        </h2>

        {/* Profile Info */}
        {!ordersOnly && (
          <div className="detail-grid-2" style={{ gap: 15, marginBottom: 25 }}>
            {[
              { label: 'Name', value: currentUser.name, color: 'var(--text-white)' },
              { label: 'Email', value: currentUser.email, color: 'var(--text-muted)' },
              { label: 'Phone', value: currentUser.phone || 'Not set', color: 'var(--text-muted)' },
              { label: 'Wallet Balance', value: `Rs. ${currentUser.wallet_balance || 0}`, color: 'var(--accent-gold)' },
            ].map(({ label, value, color }) => (
              <div key={label} style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: '14px 16px', minWidth: 0 }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontWeight: 700, marginBottom: 5, textTransform: 'uppercase' }}>{label}</div>
                <div style={{ fontWeight: 700, color, fontFamily: label === 'Wallet Balance' ? 'var(--font-heading)' : 'inherit', fontSize: label === 'Wallet Balance' ? '1.4rem' : '0.95rem', wordBreak: 'break-word' }}>{value}</div>
              </div>
            ))}
          </div>
        )}

        {/* Recent Top-Up Orders */}
        {!ordersOnly && <h4 style={{ color: 'var(--primary-cyan)', marginBottom: 10 }}>📜 Recent Top-Up Orders</h4>}
        <p style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginBottom: 12 }}>Tap any order to view full details</p>

        {loading ? (
          <div className="loading-spinner"><div className="spinner"></div> Loading orders...</div>
        ) : orders.length === 0 ? (
          <p style={{ color: 'var(--text-dim)', textAlign: 'center', padding: '20px' }}>No top-up orders yet.</p>
        ) : (
          <div style={{ maxHeight: ordersOnly ? 460 : 340, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {orders.map(o => (
              <div
                key={o.id}
                onClick={() => handleOrderClick(o)}
                className="order-summary-row"
                style={{
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '12px 16px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--primary-cyan)'; e.currentTarget.style.background = 'rgba(0,224,255,0.04)' }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border-color)'; e.currentTarget.style.background = 'rgba(255,255,255,0.03)' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 180px' }}>
                  <div style={{
                    width: 38, height: 38, borderRadius: 'var(--radius-sm)',
                    background: 'rgba(0,224,255,0.1)', display: 'flex', alignItems: 'center',
                    justifyContent: 'center', fontSize: '1.1rem', flexShrink: 0
                  }}>🎮</div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem', wordBreak: 'break-word' }}>
                      {o.game_name} - {o.package_name}{Number(o.quantity) > 1 ? ` × ${o.quantity}` : ''}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: 2, wordBreak: 'break-word' }}>
                      <span style={{ fontFamily: 'monospace', color: 'var(--primary-cyan)' }}>#{o.id}</span> • Player: <span style={{ fontFamily: 'monospace' }}>{o.player_id}</span>
                    </div>
                    {isCustomerSupportPending(o) && (
                      <div style={{ fontSize: '0.74rem', color: '#4ade80', marginTop: 3, fontWeight: 700 }}>
                        💬 Customer Support • Tap to open WhatsApp (#{o.id})
                      </div>
                    )}
                    {o.admin_notes && (
                      <div style={{ fontSize: '0.74rem', color: 'var(--accent-gold)', marginTop: 3, wordBreak: 'break-word' }}>
                        💬 Admin: {o.admin_notes}
                      </div>
                    )}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontWeight: 800, color: 'var(--accent-gold)', fontFamily: 'var(--font-heading)' }}>Rs. {o.price}</div>
                  <span className={`status-badge status-${o.status}`}>{o.status === 'on_hold' ? 'On Hold' : o.status?.toUpperCase()}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ===== Order Detail Popup ===== */}
      {selectedOrder && (
        <div
          className="modal-overlay active"
          style={{ zIndex: 1100 }}
          onClick={e => e.target === e.currentTarget && setSelectedOrder(null)}
        >
          <div className="modal-box" role="dialog" aria-modal="true" style={{ maxWidth: 480 }}>
            <button type="button" className="modal-close" aria-label="Close modal" onClick={() => setSelectedOrder(null)}>&times;</button>

            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
              <div style={{
                width: 46, height: 46, borderRadius: 'var(--radius-sm)',
                background: 'rgba(0,224,255,0.1)', display: 'flex', alignItems: 'center',
                justifyContent: 'center', fontSize: '1.4rem'
              }}>📦</div>
              <div>
                <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.2rem', fontWeight: 800, margin: 0 }}>
                  Order <span style={{ color: 'var(--primary-cyan)' }}>#{selectedOrder.id}</span>
                </h3>
                <span className={`status-badge status-${selectedOrder.status}`} style={{ marginTop: 4 }}>
                  {selectedOrder.status === 'on_hold' ? 'On Hold' : selectedOrder.status?.toUpperCase()}
                </span>
              </div>
            </div>

            {/* Detail Grid */}
            <div className="detail-grid-2" style={{ marginBottom: 16 }}>
              {[
                { label: '🎮 Game', value: selectedOrder.game_name },
                { label: '📦 Package', value: `${selectedOrder.package_name}${Number(selectedOrder.quantity) > 1 ? ` × ${selectedOrder.quantity}` : ''}` },
                Number(selectedOrder.quantity) > 1 ? { label: '🔢 Quantity', value: `${selectedOrder.quantity} × Rs. ${selectedOrder.unit_price ?? Math.round((Number(selectedOrder.price) / Number(selectedOrder.quantity)) * 100) / 100}` } : null,
                { label: '🆔 Player ID', value: selectedOrder.player_id, mono: true },
                selectedOrder.server_id ? { label: '🌐 Server / Zone', value: selectedOrder.server_id, mono: true } : null,
                { label: '💰 Amount', value: `Rs. ${selectedOrder.price}`, color: 'var(--accent-gold)' },
                { label: '💳 Payment', value: selectedOrder.payment_method === 'bank_transfer' ? 'NIMB Bank' : selectedOrder.payment_method || '—', capitalize: true },
                selectedOrder.transaction_code ? { label: '🔢 Txn Code', value: selectedOrder.transaction_code, mono: true } : null,
                { label: '📅 Ordered', value: formatDate(selectedOrder.created_at) },
              ].filter(Boolean).map(item => (
                <div key={item.label} style={{
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '10px 12px',
                  minWidth: 0
                }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase', marginBottom: 4 }}>
                    {item.label}
                  </div>
                  <div style={{
                    fontWeight: 700,
                    fontSize: '0.88rem',
                    color: item.color || 'var(--text-white)',
                    fontFamily: item.mono ? 'monospace' : 'inherit',
                    textTransform: item.capitalize ? 'capitalize' : 'none',
                    wordBreak: 'break-all'
                  }}>
                    {item.value || '—'}
                  </div>
                </div>
              ))}
            </div>

            {/* Payment & Supplier Verification Status */}
            <div style={{ marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {isCustomerSupportPending(selectedOrder) && (
                <a
                  href={buildSupportWhatsappUrl(selectedOrder)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary"
                  style={{ textDecoration: 'none', textAlign: 'center', fontWeight: 700 }}
                >
                  💬 Open WhatsApp Support (Order #{selectedOrder.id})
                </a>
              )}
              {selectedOrder.payment_method !== 'wallet' && (
                <div style={{
                  background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)', padding: '10px 12px',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8
                }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase' }}>🔍 Payment Status</span>
                  <span className={`status-badge status-${selectedOrder.payment_verified === 'verified' ? 'completed' : selectedOrder.payment_verified === 'rejected' ? 'cancelled' : 'pending'}`}>
                    {selectedOrder.payment_verified === 'verified'
                      ? `✅ Verified${selectedOrder.paid_amount != null ? ` (Rs. ${selectedOrder.paid_amount})` : ''}`
                      : selectedOrder.payment_verified === 'rejected'
                        ? '❌ Rejected'
                        : '⏳ Payment Pending'}
                  </span>
                </div>
              )}
              {(selectedOrder.supplier_status || selectedOrder.status === 'processing' || selectedOrder.status === 'completed') && (
                <div style={{
                  background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)', padding: '10px 12px',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8
                }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase' }}>🚀 Supplier Top-Up</span>
                  <span className={`status-badge status-${selectedOrder.supplier_status === 'SUCCESS' ? 'completed' : 'pending'}`}>
                    {selectedOrder.supplier_status === 'SUCCESS'
                      ? `✅ ${selectedOrder.supplier_status}`
                      : selectedOrder.supplier_status || '⏳ Awaiting Dispatch'}
                  </span>
                </div>
              )}
            </div>

            {/* Payment Proof Screenshot */}
            {selectedOrder.screenshot_path && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase', marginBottom: 6 }}>🖼️ Payment Proof</div>
                <img
                  src={getAuthorizedMediaUrl(selectedOrder.screenshot_path, false)}
                  alt="Payment Proof"
                  style={{
                    maxWidth: '100%', maxHeight: 250, borderRadius: 'var(--radius-sm)',
                    objectFit: 'contain', border: '1px solid var(--border-color)'
                  }}
                />
              </div>
            )}

            {/* Order Messages / Admin Replies (WebSocket Live Chat) */}
            <div style={{ marginBottom: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase' }}>
                  💬 Order Messages
                </span>
                <span style={{ fontSize: '0.68rem', color: wsConnected ? '#22c55e' : '#ef4444', fontWeight: 700 }}>
                  {wsConnected ? '🟢 Live' : '🔴 Offline'}
                </span>
              </div>
              <div style={{
                maxHeight: 160,
                overflowY: 'auto',
                background: 'rgba(0,0,0,0.25)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-sm)',
                padding: 10,
                marginBottom: 8,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}>
                {(!selectedOrder.messages || selectedOrder.messages.length === 0) ? (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', textAlign: 'center', padding: '8px 4px' }}>
                    {selectedOrder.admin_notes ? `📝 Admin Note: ${selectedOrder.admin_notes}` : 'No messages yet. Ask admin if you need help with this order.'}
                  </div>
                ) : selectedOrder.messages.map((m, idx) => (
                  <div key={m._id || idx} style={{
                    alignSelf: m.sender === 'customer' ? 'flex-end' : 'flex-start',
                    maxWidth: '85%',
                    background: m.sender === 'customer' ? 'rgba(0,224,255,0.14)' : 'rgba(255,255,255,0.07)',
                    border: `1px solid ${m.sender === 'customer' ? 'rgba(0,224,255,0.35)' : 'var(--border-color)'}`,
                    borderRadius: 'var(--radius-sm)',
                    padding: '6px 10px',
                  }}>
                    <div style={{ fontSize: '0.68rem', color: m.sender === 'admin' ? 'var(--accent-gold)' : 'var(--primary-cyan)', fontWeight: 700, marginBottom: 2 }}>
                      {m.sender === 'admin' ? '🛡️ Admin' : `👤 ${m.sender_name || currentUser?.name || 'Customer'}`}
                    </div>
                    <div style={{ fontSize: '0.84rem', color: 'var(--text-white)', lineHeight: 1.4, wordBreak: 'break-word' }}>
                      {m.text}
                    </div>
                  </div>
                ))}
              </div>
              <form onSubmit={handleSendCustomerMessage} style={{ display: 'flex', gap: 6 }}>
                <input
                  className="form-input"
                  placeholder="Type message to admin (e.g. correct UID)..."
                  value={replyText}
                  onChange={e => setReplyText(e.target.value)}
                  style={{ flex: 1, minWidth: 0, fontSize: '0.85rem', padding: '8px 10px' }}
                />
                <button type="submit" className="btn btn-primary btn-sm" disabled={sendingReply || !replyText.trim()}>
                  {sendingReply ? '⏳' : 'Send'}
                </button>
              </form>
            </div>

            {/* Timestamps */}
            <div style={{
              borderTop: '1px solid var(--border-color)', paddingTop: 10, marginTop: 8,
              display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, fontSize: '0.68rem', color: 'var(--text-dim)'
            }}>
              <span>Created: {formatDate(selectedOrder.created_at)}</span>
              {selectedOrder.updated_at && <span>Updated: {formatDate(selectedOrder.updated_at)}</span>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
