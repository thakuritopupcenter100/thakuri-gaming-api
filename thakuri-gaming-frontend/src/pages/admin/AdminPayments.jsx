import { useState, useEffect, useCallback } from 'react'
import { useToast } from '../../context/ToastContext.jsx'
import { createOrderSocket } from '../../utils/wsClient.js'
import { getAuthorizedMediaUrl } from '../../utils/mediaUrl.js'

const VERIFY_FILTERS = [
  { id: 'unverified', label: '⏳ Pending Verification' },
  { id: 'verified', label: '✅ Verified' },
  { id: 'rejected', label: '❌ Rejected' },
  { id: 'all', label: 'All Payments' },
]

const QUICK_REJECTION_NOTES = [
  { label: '🚫 Fake Payment', text: 'Fake or invalid payment proof detected. Please provide a valid payment screenshot and transaction code.' },
  { label: '⚠️ Wrong UID', text: 'Your Player ID (UID) is wrong. Please check and provide the correct UID.' },
  { label: '🔢 Wrong Txn Code', text: 'Your transaction code does not match. Please send the correct transaction code.' },
  { label: '⏳ Payment Not Received', text: 'We have not received your payment yet. Please verify and send valid proof.' },
]

function formatMethodLabel(method) {
  if (method === 'khalti') return 'Khalti Personal QR'
  if (method === 'bank_transfer' || method === 'nimb_bank') return 'NIMB Bank Personal QR (Fonepay)'
  if (method === 'esewa') return 'eSewa Personal QR'
  return method || '—'
}

export default function AdminPayments() {
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [verifyFilter, setVerifyFilter] = useState('unverified')
  const [methodFilter, setMethodFilter] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [inspectOrder, setInspectOrder] = useState(null)
  const [noteInput, setNoteInput] = useState('')
  const [receivedAmountInput, setReceivedAmountInput] = useState('')
  const [confirmedTxnInput, setConfirmedTxnInput] = useState('')
  const [confirmedMoneyCheckbox, setConfirmedMoneyCheckbox] = useState(false)
  const [processingId, setProcessingId] = useState(null)
  const { showToast } = useToast()

  const token = localStorage.getItem('tk_admin_token')

  const fetchOrders = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (searchQuery) params.set('search', searchQuery)
      const res = await fetch(`/api/admin/orders?${params}`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      const data = await res.json()
      if (data.success) {
        // Exclude wallet orders since wallet payments are auto-verified
        setOrders((data.orders || []).filter(o => o.payment_method !== 'wallet'))
      }
    } catch {
      showToast('Failed to load payment submissions', 'error')
    }
    setLoading(false)
  }, [searchQuery, token, showToast])

  useEffect(() => { fetchOrders() }, [fetchOrders])

  useEffect(() => {
    if (!token) return
    const client = createOrderSocket({
      token,
      onMessage: (data) => {
        if (data.type === 'order_updated') {
          fetchOrders()
        }
      },
    })
    return () => client.close()
  }, [token, fetchOrders])

  async function handleVerify(orderId, action) {
    if (action === 'verify') {
      if (!confirmedMoneyCheckbox) {
        showToast('Please check the confirmation box confirming real money was received.', 'error')
        return
      }
      if (!receivedAmountInput || !confirmedTxnInput.trim()) {
        showToast('Please enter both the actual received amount and matching transaction reference.', 'error')
        return
      }
    }

    setProcessingId(orderId)
    try {
      const payload = {
        action,
        verification_note: noteInput.trim() || undefined
      }
      if (action === 'verify') {
        payload.received_amount = Number(receivedAmountInput)
        payload.confirmed_transaction_code = confirmedTxnInput.trim()
        payload.confirmed_money_received = confirmedMoneyCheckbox
      }
      const res = await fetch(`/api/admin/orders/${orderId}/verify-payment`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      })
      const data = await res.json()
      if (data.success) {
        showToast(data.message || 'Payment verification updated!', 'success')
        setInspectOrder(null)
        setNoteInput('')
        setReceivedAmountInput('')
        setConfirmedTxnInput('')
        setConfirmedMoneyCheckbox(false)
        fetchOrders()
      } else {
        showToast(data.error || 'Verification failed', 'error')
      }
    } catch {
      showToast('Network error during verification', 'error')
    }
    setProcessingId(null)
  }

  function openInspect(order) {
    setInspectOrder(order)
    setNoteInput(order.verification_note || '')
    setReceivedAmountInput('')
    setConfirmedTxnInput('')
    setConfirmedMoneyCheckbox(false)
  }

  const counts = {
    unverified: orders.filter(o => (o.payment_verified || 'unverified') === 'unverified' && o.status !== 'cancelled').length,
    verified: orders.filter(o => o.payment_verified === 'verified').length,
    rejected: orders.filter(o => o.payment_verified === 'rejected').length,
  }

  const filtered = orders.filter(o => {
    const vStatus = o.payment_verified || 'unverified'
    if (verifyFilter !== 'all' && vStatus !== verifyFilter) return false
    if (methodFilter !== 'all' && o.payment_method !== methodFilter) return false
    return true
  })

  return (
    <div>
      <div className="admin-header">
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '2rem', fontWeight: 800 }}>
            💳 Payment Verification
          </h1>
          <p style={{ color: 'var(--text-muted)', marginTop: 4 }}>
            Verify Khalti, NIMB Bank, and eSewa Transaction IDs &amp; Screenshots
          </p>
        </div>
        <button className="btn btn-outline btn-sm" onClick={fetchOrders}>🔄 Refresh</button>
      </div>

      {/* Summary Metrics */}
      <div className="metrics-grid" style={{ marginBottom: 20 }}>
        <div className="metric-card gold">
          <div className="metric-label">Pending Verification</div>
          <div className="metric-val">{counts.unverified}</div>
        </div>
        <div className="metric-card green">
          <div className="metric-label">Verified Payments</div>
          <div className="metric-val">{counts.verified}</div>
        </div>
        <div className="metric-card pink">
          <div className="metric-label">Rejected Payments</div>
          <div className="metric-val">{counts.rejected}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="admin-card" style={{ padding: '15px 20px', marginBottom: 20 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <input
            className="form-input"
            style={{ flex: '1 1 220px', maxWidth: '100%', minWidth: 0 }}
            placeholder="🔍 Search Order ID, Txn ID, Player..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {VERIFY_FILTERS.map(f => (
              <button
                key={f.id}
                className={`btn btn-sm ${verifyFilter === f.id ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setVerifyFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <select
            className="form-input"
            style={{ flex: '1 1 150px', maxWidth: '100%', minWidth: 0 }}
            value={methodFilter}
            onChange={e => setMethodFilter(e.target.value)}
          >
            <option value="all">All Methods</option>
            <option value="khalti">Khalti</option>
            <option value="bank_transfer">NIMB Bank</option>
            <option value="esewa">eSewa</option>
          </select>
        </div>
      </div>

      {/* Payments Table */}
      <div className="admin-card">
        {loading ? (
          <div className="loading-spinner"><div className="spinner"></div> Loading payments...</div>
        ) : (
          <div className="table-responsive">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Method</th>
                  <th>Transaction ID</th>
                  <th>Amount</th>
                  <th>Screenshot</th>
                  <th>Verification</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan="8" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 30 }}>
                      No payments match the selected filter.
                    </td>
                  </tr>
                ) : filtered.map(o => {
                  const vState = o.payment_verified || 'unverified'
                  return (
                    <tr key={o.id}>
                      <td>
                        <div className="order-id-cell">#{o.id}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {o.game_name} • {o.package_name}{Number(o.quantity) > 1 ? ` × ${o.quantity}` : ''}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{o.user_name || 'Guest'}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>{o.user_phone}</div>
                      </td>
                      <td>
                        <strong>{formatMethodLabel(o.payment_method)}</strong>
                      </td>
                      <td style={{ fontFamily: 'monospace', fontSize: '0.84rem', color: 'var(--primary-cyan)' }}>
                        {o.transaction_code || <span style={{ color: 'var(--text-dim)' }}>—</span>}
                      </td>
                      <td style={{ color: 'var(--accent-gold)', fontWeight: 800 }}>Rs. {o.price}</td>
                      <td>
                        {o.screenshot_path ? (
                          <button className="btn btn-outline btn-sm" onClick={() => openInspect(o)}>
                            🖼️ Inspect
                          </button>
                        ) : (
                          <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem' }}>No file</span>
                        )}
                      </td>
                      <td>
                        <span className={`status-badge status-${vState === 'verified' ? 'completed' : vState === 'rejected' ? 'cancelled' : 'pending'}`}>
                          {vState === 'verified' ? 'VERIFIED' : vState === 'rejected' ? 'REJECTED' : 'PAYMENT PENDING'}
                        </span>
                        {o.verified_by && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', marginTop: 3 }}>
                            by {o.verified_by}{o.paid_amount != null ? ` • Rs. ${o.paid_amount}` : ''}
                          </div>
                        )}
                        {o.supplier_status && (
                          <div style={{ fontSize: '0.68rem', color: o.supplier_status === 'SUCCESS' ? '#22c55e' : 'var(--accent-gold)', marginTop: 2 }}>
                            Supplier: {o.supplier_status}
                          </div>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            className={`btn btn-sm ${vState === 'unverified' ? 'btn-primary' : 'btn-outline'}`}
                            onClick={() => openInspect(o)}
                          >
                            {vState === 'unverified' ? '🔍 Review & Confirm' : '🔍 Inspect'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Inspect & Verify Modal */}
      {inspectOrder && (
        <div className="modal-overlay active" onClick={e => e.target === e.currentTarget && setInspectOrder(null)}>
          <div className="modal-box" style={{ maxWidth: 540 }}>
            <button className="modal-close" onClick={() => setInspectOrder(null)}>&times;</button>
            <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.3rem', marginBottom: 14 }}>
              🔍 Verify Payment — #{inspectOrder.id}
            </h3>

            <div style={{
              background: 'rgba(255,255,255,0.03)',
              border: '1px solid var(--border-color)',
              borderRadius: 'var(--radius-sm)',
              padding: 14,
              marginBottom: 14,
              fontSize: '0.88rem'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                <span style={{ color: 'var(--text-muted)' }}>Method:</span>
                <strong>{formatMethodLabel(inspectOrder.payment_method)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                <span style={{ color: 'var(--text-muted)' }}>Transaction ID:</span>
                <strong style={{ color: 'var(--primary-cyan)', fontFamily: 'monospace', wordBreak: 'break-all' }}>
                  {inspectOrder.transaction_code || 'Not provided'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                <span style={{ color: 'var(--text-muted)' }}>Package:</span>
                <strong>
                  {inspectOrder.game_name} • {inspectOrder.package_name}
                  {Number(inspectOrder.quantity) > 1 ? ` × ${inspectOrder.quantity}` : ''}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                <span style={{ color: 'var(--text-muted)' }}>Expected Amount:</span>
                <strong style={{ color: 'var(--accent-gold)' }}>Rs. {inspectOrder.price}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <span style={{ color: 'var(--text-muted)' }}>Player ID:</span>
                <strong style={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>
                  {inspectOrder.player_id}{inspectOrder.server_id ? ` (${inspectOrder.server_id})` : ''}
                </strong>
              </div>
            </div>

            {inspectOrder.screenshot_path ? (
              <div style={{ textAlign: 'center', marginBottom: 14 }}>
                <img
                  src={getAuthorizedMediaUrl(inspectOrder.screenshot_path, true)}
                  alt="Payment Proof Screenshot"
                  style={{ maxWidth: '100%', maxHeight: 380, borderRadius: 'var(--radius-sm)', objectFit: 'contain', border: '1px solid var(--border-color)' }}
                />
              </div>
            ) : (
              <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-dim)', border: '1px dashed var(--border-color)', borderRadius: 'var(--radius-sm)', marginBottom: 14 }}>
                No screenshot uploaded for this order.
              </div>
            )}

            <div className="form-group">
              <label className="form-label">Actual Received Amount (NPR) — Must Match Rs. {inspectOrder.expected_amount ?? inspectOrder.price}</label>
              <input
                className="form-input"
                type="number"
                step="0.01"
                placeholder={`Enter exact received amount (e.g. ${inspectOrder.expected_amount ?? inspectOrder.price})`}
                value={receivedAmountInput}
                onChange={e => setReceivedAmountInput(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Matching Transaction Reference (From Your eSewa/Khalti/Bank Statement)</label>
              <input
                className="form-input"
                type="text"
                placeholder={`Confirm Txn Ref (Customer entered: ${inspectOrder.transaction_code || 'N/A'})`}
                value={confirmedTxnInput}
                onChange={e => setConfirmedTxnInput(e.target.value)}
                style={{ fontFamily: 'monospace' }}
              />
            </div>

            <label style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
              padding: '10px 12px',
              background: 'rgba(0,224,255,0.06)',
              border: '1px solid rgba(0,224,255,0.25)',
              borderRadius: 'var(--radius-sm)',
              marginBottom: 14,
              cursor: 'pointer',
              fontSize: '0.84rem',
              lineHeight: 1.4
            }}>
              <input
                type="checkbox"
                checked={confirmedMoneyCheckbox}
                onChange={e => setConfirmedMoneyCheckbox(e.target.checked)}
                style={{ marginTop: 3 }}
              />
              <span>I checked my eSewa / Khalti / Bank account and confirmed real money was received for this order.</span>
            </label>

            <div className="form-group">
              <label className="form-label">Verification / Rejection Note (Optional)</label>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                {QUICK_REJECTION_NOTES.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    className="btn btn-outline btn-sm"
                    style={{ fontSize: '0.72rem', padding: '4px 8px' }}
                    onClick={() => setNoteInput(item.text)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <input
                className="form-input"
                type="text"
                placeholder="e.g. Fake Payment / Wrong UID / Verified in Khalti statement"
                value={noteInput}
                onChange={e => setNoteInput(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              <button
                className="btn btn-success"
                style={{ flex: 1 }}
                disabled={processingId === inspectOrder.id || inspectOrder.payment_verified === 'verified'}
                onClick={() => handleVerify(inspectOrder.id, 'verify')}
              >
                {processingId === inspectOrder.id ? '⏳ Processing...' : '✅ Confirm Money Received'}
              </button>
              <button
                className="btn btn-danger"
                disabled={processingId === inspectOrder.id}
                onClick={() => handleVerify(inspectOrder.id, 'reject')}
              >
                ❌ Reject Payment
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
