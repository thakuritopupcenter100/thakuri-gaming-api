import { useState, useEffect, useCallback, useRef } from 'react'
import { useToast } from '../../context/ToastContext.jsx'
import { createOrderSocket } from '../../utils/wsClient.js'
import { getGameLogo } from '../../utils/gameLogos.js'

const STATUSES = ['pending', 'processing', 'completed', 'failed', 'cancelled']

const QUICK_REPLIES = [
  { label: '⚠️ Wrong UID', text: 'Your Player ID (UID) is wrong. Please check and provide the correct UID.' },
  { label: '🚫 Fake Payment', text: 'Fake or invalid payment proof detected. Please provide a valid payment screenshot and transaction code.' },
  { label: '⏳ Payment Not Received', text: 'We have not received your payment yet. Please verify and send valid proof.' },
  { label: '🔢 Wrong Txn Code', text: 'Your transaction code does not match. Please send the correct transaction code.' },
];

export default function AdminOrders() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [proofModal, setProofModal] = useState(null);
  const [detailModal, setDetailModal] = useState(null);
  const [messageModal, setMessageModal] = useState(null);
  const [messageText, setMessageText] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [processingOrderId, setProcessingOrderId] = useState(null);
  const [deletingOrderId, setDeletingOrderId] = useState(null);
  const [dispatchingOrderId, setDispatchingOrderId] = useState(null);
  const [verifyModal, setVerifyModal] = useState(null);
  const [verifyAmount, setVerifyAmount] = useState('');
  const [verifyTxnCode, setVerifyTxnCode] = useState('');
  const [verifyConfirmed, setVerifyConfirmed] = useState(false);
  const [verifyNote, setVerifyNote] = useState('');
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const { showToast } = useToast();
  const wsRef = useRef(null);

  const getToken = () => localStorage.getItem('tk_admin_token');

  const fetchOrders = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterStatus !== 'all') params.set('status', filterStatus);
      if (searchQuery) params.set('search', searchQuery);
      const res = await fetch(`/api/admin/orders?${params}`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.success) setOrders(data.orders || []);
      else if (res.status === 401 || res.status === 403) showToast('Session expired. Please log in again.', 'error');
    } catch {
      showToast('Failed to fetch orders', 'error');
    }
    setLoading(false);
  }, [filterStatus, searchQuery]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    const client = createOrderSocket({
      token,
      onStatusChange: (connected) => setWsConnected(connected),
      onMessage: (data) => {
        if (data.type === 'order_message' && data.orderId && data.message) {
          const appendMsg = (order) => {
            if (order.id !== data.orderId) return order;
            const existing = Array.isArray(order.messages) ? order.messages : [];
            const alreadyExists = data.message._id && existing.some(m => m._id === data.message._id);
            return {
              ...order,
              admin_notes: data.admin_notes !== undefined ? data.admin_notes : order.admin_notes,
              messages: alreadyExists ? existing : [...existing, data.message],
            };
          };
          setOrders(prev => prev.map(appendMsg));
          setMessageModal(prev => (prev && prev.id === data.orderId ? appendMsg(prev) : prev));
          setDetailModal(prev => (prev && prev.id === data.orderId ? appendMsg(prev) : prev));
          if (data.message.sender === 'customer') {
            showToast(`💬 ${data.message.sender_name || 'Customer'} (#${data.orderId}): ${data.message.text}`, 'info');
          }
        } else if (data.type === 'order_updated' && data.order) {
          setOrders(prev => {
            const exists = prev.some(o => o.id === data.order.id);
            if (exists) return prev.map(o => o.id === data.order.id ? { ...o, ...data.order } : o);
            return [data.order, ...prev];
          });
          setDetailModal(prev => (prev && prev.id === data.order.id ? { ...prev, ...data.order } : prev));
        } else if (data.type === 'error' && data.error) {
          showToast(data.error, 'error');
        }
      },
    });
    wsRef.current = client;
    return () => {
      client.close();
      wsRef.current = null;
    };
  }, []);

  async function updateStatus(orderId, status, notes = '') {
    if (status === 'cancelled' && !window.confirm(`Cancel Order #${orderId}?`)) {
      return;
    }
    const token = getToken();
    if (!token) { showToast('Session expired. Please log in again.', 'error'); return; }
    if (status === 'processing') setProcessingOrderId(orderId);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status, admin_notes: notes })
      });
      const data = await res.json();
      if (data.success) {
        showToast(`Order updated to ${status}`, 'success');
        if (data.order) {
          setOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...data.order } : o));
          setDetailModal(prev => (prev && prev.id === orderId ? { ...prev, ...data.order } : prev));
        } else {
          fetchOrders();
        }
      } else {
        showToast(data.error || 'Update failed', 'error');
      }
    } catch {
      showToast('Network error', 'error');
    } finally {
      if (status === 'processing') setProcessingOrderId(null);
    }
  }

  function openVerifyModal(order) {
    setVerifyModal(order);
    setVerifyAmount(String(order.expected_amount ?? order.price ?? ''));
    setVerifyTxnCode(order.transaction_code || '');
    setVerifyConfirmed(false);
    setVerifyNote('');
  }

  async function handleVerifyPayment(action) {
    if (!verifyModal) return;
    const token = getToken();
    if (!token) { showToast('Session expired. Please log in again.', 'error'); return; }

    if (action === 'verify') {
      if (!verifyConfirmed) {
        showToast('Please confirm that money was received in your account.', 'error');
        return;
      }
      if (!verifyAmount || Number(verifyAmount) <= 0) {
        showToast('Please enter the valid received amount.', 'error');
        return;
      }
      if (!verifyTxnCode.trim()) {
        showToast('Please confirm the transaction reference code.', 'error');
        return;
      }
    }

    setVerifyingPayment(true);
    try {
      const payload = action === 'verify'
        ? {
            action: 'verify',
            received_amount: Number(verifyAmount),
            confirmed_transaction_code: verifyTxnCode.trim(),
            confirmed_money_received: true,
            verification_note: verifyNote.trim(),
          }
        : {
            action: 'reject',
            verification_note: verifyNote.trim() || 'Payment verification rejected by admin',
          };

      const res = await fetch(`/api/admin/orders/${encodeURIComponent(verifyModal.id)}/verify-payment`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.success && data.order) {
        showToast(data.message || `Payment ${action === 'verify' ? 'verified' : 'rejected'}!`, 'success');
        setOrders(prev => prev.map(o => o.id === verifyModal.id ? { ...o, ...data.order } : o));
        setDetailModal(prev => (prev && prev.id === verifyModal.id ? { ...prev, ...data.order } : prev));
        setVerifyModal(null);
      } else {
        showToast(data.error || 'Payment verification failed', 'error');
      }
    } catch {
      showToast('Network error during payment verification', 'error');
    } finally {
      setVerifyingPayment(false);
    }
  }

  async function dispatchSupplier(orderId) {
    const token = getToken();
    if (!token) { showToast('Session expired. Please log in again.', 'error'); return; }
    setDispatchingOrderId(orderId);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/dispatch-supplier`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || `Order #${orderId} dispatched to supplier!`, 'success');
        if (data.order) {
          setOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...data.order } : o));
        } else {
          fetchOrders();
        }
      } else {
        showToast(data.error || data.message || 'Supplier dispatch failed', 'error');
      }
    } catch {
      showToast('Network error during supplier dispatch', 'error');
    } finally {
      setDispatchingOrderId(null);
    }
  }

  async function deleteOrder(orderId) {
    if (!window.confirm(`Are you sure you want to permanently delete Order #${orderId}?`)) {
      return;
    }
    const token = getToken();
    if (!token) { showToast('Session expired. Please log in again.', 'error'); return; }
    setDeletingOrderId(orderId);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || `Order #${orderId} deleted`, 'success');
        setOrders(prev => prev.filter(o => o.id !== orderId));
        if (messageModal?.id === orderId) setMessageModal(null);
      } else {
        showToast(data.error || 'Delete failed', 'error');
      }
    } catch {
      showToast('Network error', 'error');
    } finally {
      setDeletingOrderId(null);
    }
  }

  async function submitOrderReply(orderId, text, options = {}) {
    const token = getToken();
    if (!token) {
      showToast('Session expired. Please log in again.', 'error');
      return false;
    }
    setSendingMessage(true);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ text, ...options }),
      });
      const data = await res.json();
      if (data.success && data.order) {
        setOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...data.order } : o));
        setMessageModal(prev => (prev && prev.id === orderId ? { ...prev, ...data.order } : prev));
        return true;
      }
      showToast(data.error || 'Failed to send reply.', 'error');
      return false;
    } catch {
      showToast('Network error while sending reply.', 'error');
      return false;
    } finally {
      setSendingMessage(false);
    }
  }

  function openMessageModal(order) {
    setMessageModal(order);
    setMessageText('');
  }

  async function handleSendMessage(e, options = {}) {
    if (e) e.preventDefault();
    if (!messageModal) return;
    const trimmed = messageText.trim();
    if (!trimmed) {
      showToast('Please enter a message to send.', 'error');
      return;
    }
    const ok = await submitOrderReply(messageModal.id, trimmed, options);
    if (ok) {
      setMessageText('');
      showToast(
        options.reject_payment
          ? `Reply sent & Order #${messageModal.id} cancelled.`
          : `Reply sent to ${messageModal.user_name || 'customer'}!`,
        'success'
      );
    }
  }

  return (
    <div>
      <div className="admin-header">
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '2rem', fontWeight: 800 }}>📦 Orders</h1>
          <p style={{ color: 'var(--text-muted)', marginTop: 4 }}>Manage all top-up orders</p>
        </div>
        <button className="btn btn-outline btn-sm" onClick={fetchOrders}>🔄 Refresh</button>
      </div>

      {/* Filters */}
      <div className="admin-card" style={{ padding: '15px 20px', marginBottom: 20 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <input className="form-input" style={{ maxWidth: 300 }} placeholder="🔍 Search order ID, player ID..."
            value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
          <div style={{ display: 'flex', gap: 5 }}>
            {['all', ...STATUSES].map(s => (
              <button
                key={s}
                className={`btn btn-sm ${filterStatus === s ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setFilterStatus(s)}
              >
                {s.charAt(0).toUpperCase() + s.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="admin-card">
        {loading ? (
          <div className="loading-spinner"><div className="spinner"></div> Loading orders...</div>
        ) : null}
        <div className="table-responsive">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Order ID</th>
                <th>Customer</th>
                <th>Game / Package</th>
                <th>Player ID</th>
                <th>Amount</th>
                <th>Payment</th>
                <th>Proof</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 ? (
                <tr><td colSpan="9" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 30 }}>No orders found.</td></tr>
              ) : (
                orders.map(o => (
                  <tr key={o.id}>
                    <td className="order-id-cell">
                      <button
                        type="button"
                        onClick={() => setDetailModal(o)}
                        style={{ background: 'none', border: 'none', color: 'inherit', font: 'inherit', cursor: 'pointer', padding: 0, textDecoration: 'underline' }}
                        title="View Full Order Details"
                      >
                        #{o.id}
                      </button>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{o.user_name}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>{o.user_phone}</div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <img
                          src={getGameLogo({ name: o.game_name })}
                          alt={o.game_name}
                          style={{ width: 32, height: 32, borderRadius: 6, objectFit: 'cover', flexShrink: 0 }}
                          onError={e => { e.target.style.display = 'none' }}
                        />
                        <div>
                          <div style={{ fontWeight: 700 }}>{o.game_name}</div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{o.package_name}</div>
                        </div>
                      </div>
                    </td>
                    <td style={{ fontFamily: 'monospace', fontSize: '0.85rem' }}>
                      {o.player_id}
                      {o.server_id && <div style={{ color: 'var(--text-dim)', fontSize: '0.75rem' }}>Zone: {o.server_id}</div>}
                      {o.account_password && <div style={{ color: 'var(--text-dim)', fontSize: '0.75rem' }}>Pass: {o.account_password}</div>}
                      {o.admin_notes && (
                        <div style={{ fontFamily: 'inherit', fontSize: '0.72rem', color: 'var(--primary-cyan)', marginTop: 3 }}>
                          💬 {o.admin_notes}
                        </div>
                      )}
                    </td>
                    <td style={{ color: 'var(--accent-gold)', fontWeight: 800 }}>Rs. {o.price}</td>
                    <td>
                      <div style={{ textTransform: 'capitalize' }}>{o.payment_method === 'bank_transfer' ? 'NIMB Bank' : o.payment_method}</div>
                      {o.transaction_code && (
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontFamily: 'monospace' }}>{o.transaction_code}</div>
                      )}
                      {o.payment_method !== 'wallet' && (
                        <div style={{ marginTop: 3 }}>
                          <span className={`status-badge status-${o.payment_verified === 'verified' ? 'completed' : o.payment_verified === 'rejected' ? 'cancelled' : 'pending'}`}>
                            {o.payment_verified === 'verified' ? 'Verified' : o.payment_verified === 'rejected' ? 'Rejected' : 'Unverified'}
                          </span>
                        </div>
                      )}
                    </td>
                    <td>
                      {o.screenshot_path ? (
                        <button className="btn btn-outline btn-sm" onClick={() => setProofModal(o.screenshot_path)}>🖼️ View</button>
                      ) : (
                        <span style={{ color: 'var(--text-dim)' }}>None</span>
                      )}
                    </td>
                    <td>
                      <span className={`status-badge status-${o.status}`}>{o.status}</span>
                      {o.supplier_status && (
                        <div style={{ fontSize: '0.68rem', color: o.supplier_status === 'SUCCESS' ? '#22c55e' : 'var(--accent-gold)', marginTop: 3 }}>
                          Supplier: {o.supplier_status}
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => setDetailModal(o)}>🔍 Details</button>
                        {o.payment_method !== 'wallet' && o.payment_verified !== 'verified' && o.status !== 'cancelled' && o.status !== 'completed' && (
                          <button type="button" className="btn btn-sm btn-primary" onClick={() => openVerifyModal(o)}>🛡️ Verify Payment</button>
                        )}
                        {(o.status === 'pending' || o.status === 'processing') && (
                          <button type="button" className="btn btn-sm btn-danger" onClick={() => updateStatus(o.id, 'cancelled')}>❌ Cancel</button>
                        )}
                        {o.status === 'processing' && o.payment_verified === 'verified' && o.supplier_status !== 'SUCCESS' && (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={dispatchingOrderId === o.id}
                            onClick={() => dispatchSupplier(o.id)}
                          >
                            {dispatchingOrderId === o.id ? '⏳ Dispatching...' : '🚀 Dispatch Supplier'}
                          </button>
                        )}
                        {o.status === 'processing' && o.payment_verified === 'verified' && o.supplier_status === 'SUCCESS' && (
                          <button type="button" className="btn btn-sm btn-success" onClick={() => updateStatus(o.id, 'completed')}>✅ Complete</button>
                        )}
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => openMessageModal(o)}>
                          💬 Message{o.messages?.length ? ` (${o.messages.length})` : ''}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={processingOrderId === o.id || o.status === 'processing' || o.status === 'completed'}
                          onClick={() => updateStatus(o.id, 'processing')}
                        >
                          {processingOrderId === o.id ? '⏳ Updating...' : '⚙️ Processing'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          disabled={deletingOrderId === o.id}
                          onClick={() => deleteOrder(o.id)}
                          title="Delete Order"
                        >
                          {deletingOrderId === o.id ? '⏳ Deleting...' : '🗑️ Delete'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Proof Modal */}
      {proofModal && (
        <div className="modal-overlay active" onClick={() => setProofModal(null)}>
          <div className="modal-box" style={{ maxWidth: 500 }}>
            <button className="modal-close" onClick={() => setProofModal(null)}>×</button>
            <h3 style={{ fontFamily: 'var(--font-heading)', marginBottom: 15 }}>Payment Proof Screenshot</h3>
            <img src={proofModal} alt="Payment Proof"
              style={{ maxWidth: '100%', maxHeight: 450, borderRadius: 'var(--radius-sm)', objectFit: 'contain' }} />
          </div>
        </div>
      )}

      {/* Verify / Reject Payment Modal */}
      {verifyModal && (
        <div className="modal-overlay active" onClick={e => e.target === e.currentTarget && !verifyingPayment && setVerifyModal(null)}>
          <div className="modal-box" style={{ maxWidth: 520 }}>
            <button className="modal-close" onClick={() => !verifyingPayment && setVerifyModal(null)}>×</button>
            <h3 style={{ fontFamily: 'var(--font-heading)', marginBottom: 8 }}>🛡️ Verify / Reject Payment</h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginBottom: 14 }}>
              Order <strong style={{ color: 'var(--primary-cyan)' }}>#{verifyModal.id}</strong> • {verifyModal.game_name} ({verifyModal.package_name})
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
              <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: '10px 12px' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 700 }}>Expected Amount</div>
                <div style={{ fontWeight: 800, color: 'var(--accent-gold)', marginTop: 3 }}>Rs. {verifyModal.expected_amount ?? verifyModal.price}</div>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: '10px 12px' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 700 }}>Method / Submitted Txn</div>
                <div style={{ fontWeight: 700, marginTop: 3, fontFamily: 'monospace', fontSize: '0.84rem' }}>
                  {verifyModal.payment_method === 'bank_transfer' ? 'NIMB Bank' : verifyModal.payment_method} • {verifyModal.transaction_code || '—'}
                </div>
              </div>
            </div>

            {verifyModal.screenshot_path && (
              <div style={{ marginBottom: 14, textAlign: 'center' }}>
                <img
                  src={verifyModal.screenshot_path}
                  alt="Payment Proof"
                  style={{ maxWidth: '100%', maxHeight: 220, borderRadius: 'var(--radius-sm)', objectFit: 'contain', border: '1px solid var(--border-color)' }}
                />
              </div>
            )}

            <div className="form-group">
              <label className="form-label">Received Amount (NPR)</label>
              <input
                type="number"
                className="form-input"
                value={verifyAmount}
                onChange={e => setVerifyAmount(e.target.value)}
                placeholder="Enter exact amount received"
              />
            </div>

            <div className="form-group">
              <label className="form-label">Confirmed Transaction Reference</label>
              <input
                type="text"
                className="form-input"
                value={verifyTxnCode}
                onChange={e => setVerifyTxnCode(e.target.value)}
                placeholder="Re-enter / confirm transaction code"
              />
            </div>

            <div className="form-group">
              <label className="form-label">Verification Note (optional, required for rejection reason)</label>
              <input
                type="text"
                className="form-input"
                value={verifyNote}
                onChange={e => setVerifyNote(e.target.value)}
                placeholder="e.g. Confirmed in eSewa statement / Fake proof"
              />
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', marginBottom: 16, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={verifyConfirmed}
                onChange={e => setVerifyConfirmed(e.target.checked)}
              />
              <span>I confirm I actually received this money in my account.</span>
            </label>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-outline btn-sm" disabled={verifyingPayment} onClick={() => setVerifyModal(null)}>
                Close
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={verifyingPayment}
                onClick={() => handleVerifyPayment('reject')}
              >
                {verifyingPayment ? '⏳ Processing...' : '🚫 Reject Payment & Cancel'}
              </button>
              <button
                type="button"
                className="btn btn-success btn-sm"
                disabled={verifyingPayment || !verifyConfirmed}
                onClick={() => handleVerifyPayment('verify')}
              >
                {verifyingPayment ? '⏳ Verifying...' : '✅ Confirm & Verify'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Order Details Modal */}
      {detailModal && (
        <div className="modal-overlay active" onClick={e => e.target === e.currentTarget && setDetailModal(null)}>
          <div className="modal-box" style={{ maxWidth: 560 }}>
            <button className="modal-close" onClick={() => setDetailModal(null)}>×</button>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, paddingRight: 28 }}>
              <div>
                <h3 style={{ fontFamily: 'var(--font-heading)', margin: 0 }}>
                  📦 Order <span style={{ color: 'var(--primary-cyan)' }}>#{detailModal.id}</span>
                </h3>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: 4 }}>
                  Created: {detailModal.created_at ? new Date(detailModal.created_at).toLocaleString() : '—'}
                  {detailModal.updated_at ? ` • Updated: ${new Date(detailModal.updated_at).toLocaleString()}` : ''}
                </div>
              </div>
              <span className={`status-badge status-${detailModal.status}`}>{detailModal.status?.toUpperCase()}</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
              {[
                { label: '🎮 Game', value: detailModal.game_name },
                { label: '📦 Package', value: detailModal.package_name },
                { label: '🆔 Player ID', value: detailModal.player_id, mono: true },
                detailModal.server_id ? { label: '🌐 Server / Zone', value: detailModal.server_id, mono: true } : null,
                detailModal.account_password ? { label: '🔑 Account Password', value: detailModal.account_password, mono: true } : null,
                { label: '💰 Price / Expected', value: `Rs. ${detailModal.price} (Exp: Rs. ${detailModal.expected_amount ?? detailModal.price})`, color: 'var(--accent-gold)' },
                { label: '💵 Paid Amount', value: detailModal.paid_amount != null ? `Rs. ${detailModal.paid_amount}` : 'Not confirmed' },
                { label: '💳 Payment Method', value: detailModal.payment_method === 'bank_transfer' ? 'NIMB Bank' : detailModal.payment_method },
                { label: '🔢 Txn Code', value: detailModal.transaction_code || '—', mono: true },
                detailModal.confirmed_transaction_code ? { label: '✔️ Confirmed Txn', value: detailModal.confirmed_transaction_code, mono: true } : null,
                { label: '🔍 Payment Status', value: `${detailModal.payment_verified || 'unverified'}${detailModal.verified_by ? ` (by ${detailModal.verified_by})` : ''}` },
                { label: '👤 Customer', value: `${detailModal.user_name || 'Guest'}${detailModal.user_phone ? ` • ${detailModal.user_phone}` : ''}` },
                detailModal.user_email ? { label: '📧 Email', value: detailModal.user_email } : null,
                detailModal.supplier_order_id ? { label: '🚀 Supplier Order ID', value: `${detailModal.supplier_order_id} (${detailModal.supplier_status || 'PENDING'})`, mono: true } : null,
              ].filter(Boolean).map(item => (
                <div key={item.label} style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: '10px 12px' }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase', marginBottom: 3 }}>{item.label}</div>
                  <div style={{ fontWeight: 700, fontSize: '0.86rem', color: item.color || 'var(--text-white)', fontFamily: item.mono ? 'monospace' : 'inherit', wordBreak: 'break-all' }}>{item.value}</div>
                </div>
              ))}
            </div>

            {detailModal.verification_note && (
              <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', marginBottom: 12, fontSize: '0.84rem' }}>
                <strong style={{ color: 'var(--text-dim)' }}>Verification Note:</strong> {detailModal.verification_note}
              </div>
            )}

            {detailModal.admin_notes && (
              <div style={{ background: 'rgba(0,224,255,0.06)', border: '1px solid rgba(0,224,255,0.25)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', marginBottom: 12, fontSize: '0.84rem', color: 'var(--primary-cyan)' }}>
                <strong>💬 Admin Note:</strong> {detailModal.admin_notes}
              </div>
            )}

            {detailModal.screenshot_path && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase', marginBottom: 6 }}>🖼️ Payment Proof</div>
                <img src={detailModal.screenshot_path} alt="Payment Proof" style={{ maxWidth: '100%', maxHeight: 240, borderRadius: 'var(--radius-sm)', objectFit: 'contain', border: '1px solid var(--border-color)' }} />
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end', borderTop: '1px solid var(--border-color)', paddingTop: 12 }}>
              {detailModal.payment_method !== 'wallet' && detailModal.payment_verified !== 'verified' && detailModal.status !== 'cancelled' && detailModal.status !== 'completed' && (
                <button className="btn btn-sm btn-primary" onClick={() => openVerifyModal(detailModal)}>🛡️ Verify Payment</button>
              )}
              {detailModal.status === 'processing' && detailModal.payment_verified === 'verified' && detailModal.supplier_status !== 'SUCCESS' && (
                <button className="btn btn-sm btn-primary" disabled={dispatchingOrderId === detailModal.id} onClick={() => dispatchSupplier(detailModal.id)}>
                  {dispatchingOrderId === detailModal.id ? '⏳ Dispatching...' : '🚀 Dispatch Supplier'}
                </button>
              )}
              {detailModal.status === 'processing' && detailModal.payment_verified === 'verified' && detailModal.supplier_status === 'SUCCESS' && (
                <button className="btn btn-sm btn-success" onClick={() => updateStatus(detailModal.id, 'completed')}>✅ Complete</button>
              )}
              {(detailModal.status === 'pending' || detailModal.status === 'processing') && (
                <button className="btn btn-sm btn-danger" onClick={() => updateStatus(detailModal.id, 'cancelled')}>❌ Cancel</button>
              )}
              <button className="btn btn-sm btn-outline" onClick={() => { openMessageModal(detailModal); setDetailModal(null); }}>💬 Message</button>
              <button className="btn btn-sm btn-outline" onClick={() => setDetailModal(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Message Customer Modal */}
      {messageModal && (
        <div className="modal-overlay active" onClick={e => e.target === e.currentTarget && setMessageModal(null)}>
          <div className="modal-box" style={{ maxWidth: 500 }}>
            <button className="modal-close" onClick={() => setMessageModal(null)}>×</button>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, paddingRight: 28 }}>
              <h3 style={{ fontFamily: 'var(--font-heading)', margin: 0 }}>💬 Order Chat / Reply</h3>
              <span style={{ fontSize: '0.72rem', color: wsConnected ? '#22c55e' : '#ef4444', fontWeight: 700 }}>
                {wsConnected ? '🟢 Live' : '🔴 Offline'}
              </span>
            </div>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: 12 }}>
              Order <strong style={{ color: 'var(--primary-cyan)' }}>#{messageModal.id}</strong> • {messageModal.user_name || 'Customer'} • UID: <span style={{ fontFamily: 'monospace' }}>{messageModal.player_id}</span>
            </p>

            {/* Message History */}
            <div style={{
              maxHeight: 200,
              overflowY: 'auto',
              background: 'rgba(0,0,0,0.25)',
              border: '1px solid var(--border-color)',
              borderRadius: 'var(--radius-sm)',
              padding: 10,
              marginBottom: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}>
              {(!messageModal.messages || messageModal.messages.length === 0) ? (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', textAlign: 'center', padding: '14px 6px' }}>
                  {messageModal.admin_notes ? `📝 Note: ${messageModal.admin_notes}` : 'No messages yet. Send a reply below.'}
                </div>
              ) : (
                messageModal.messages.map((m, idx) => (
                  <div key={m._id || idx} style={{
                    alignSelf: m.sender === 'admin' ? 'flex-end' : 'flex-start',
                    maxWidth: '85%',
                    background: m.sender === 'admin' ? 'rgba(0,224,255,0.14)' : 'rgba(255,255,255,0.07)',
                    border: `1px solid ${m.sender === 'admin' ? 'rgba(0,224,255,0.35)' : 'var(--border-color)'}`,
                    borderRadius: 'var(--radius-sm)',
                    padding: '7px 10px',
                  }}>
                    <div style={{ fontSize: '0.68rem', color: m.sender === 'admin' ? 'var(--primary-cyan)' : 'var(--accent-gold)', fontWeight: 700, marginBottom: 2 }}>
                      {m.sender === 'admin' ? '🛡️ Admin' : `👤 ${m.sender_name || 'Customer'}`}
                    </div>
                    <div style={{ fontSize: '0.84rem', color: 'var(--text-white)', lineHeight: 1.4, wordBreak: 'break-word' }}>
                      {m.text}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              {QUICK_REPLIES.map((qr) => (
                <button
                  key={qr.label}
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setMessageText(qr.text)}
                >
                  {qr.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSendMessage}>
              <textarea
                className="form-input"
                rows={3}
                placeholder="Type reply for customer (e.g., Wrong UID, Fake Payment)..."
                value={messageText}
                onChange={e => setMessageText(e.target.value)}
                style={{ width: '100%', resize: 'vertical', marginBottom: 14 }}
                autoFocus
              />
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setMessageModal(null)}>
                  Close
                </button>
                {messageModal.status !== 'cancelled' && messageModal.status !== 'completed' && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={sendingMessage || !messageText.trim()}
                    onClick={() => handleSendMessage(null, { reject_payment: true, status: 'cancelled' })}
                    title="Send reply and mark payment rejected / order cancelled"
                  >
                    🚫 Send &amp; Cancel Order
                  </button>
                )}
                <button type="submit" className="btn btn-primary btn-sm" disabled={sendingMessage || !messageText.trim()}>
                  {sendingMessage ? '⏳ Sending...' : '📩 Send Reply'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
