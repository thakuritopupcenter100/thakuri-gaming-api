import { useState, useEffect, useCallback, useRef } from 'react'
import { useToast } from '../../context/ToastContext.jsx'
import { createOrderSocket } from '../../utils/wsClient.js'
import { getGameLogo } from '../../utils/gameLogos.js'

const STATUSES = ['pending', 'processing', 'completed', 'cancelled']

const QUICK_REPLIES = [
  { label: '⚠️ Wrong UID', text: 'Your Player ID (UID) is wrong. Please check and provide the correct UID.' },
  { label: '🚫 Fake Payment', text: 'Fake or invalid payment proof detected. Please provide a valid payment screenshot and transaction code.' },
  { label: '⏳ Payment Not Received', text: 'We have not received your payment yet. Please verify and send valid proof.' },
  { label: '🔢 Wrong Txn Code', text: 'Your transaction code does not match. Please send the correct transaction code.' },
  { label: '📷 Demo Photo', text: 'https://raw.githubusercontent.com/google/material-design-icons/master/src/action/account_circle/materialicons/24px.svg' }
];

export default function AdminOrders() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [proofModal, setProofModal] = useState(null);
  const [detailModal, setDetailModal] = useState(null);
  const [inlineReplyOrderId, setInlineReplyOrderId] = useState(null);
  const [inlineMessageText, setInlineMessageText] = useState('');
  const [messageModal, setMessageModal] = useState(null);
  const [messageText, setMessageText] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [deletingOrderId, setDeletingOrderId] = useState(null);
  const [wsConnected, setWsConnected] = useState(false);
  const { showToast } = useToast();
  const wsRef = useRef(null);

  const getToken = () => localStorage.getItem('tk_token');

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
            return {
              ...order,
              admin_notes: data.admin_notes !== undefined ? data.admin_notes : order.admin_notes,
              messages: [...existing, data.message],
            };
          };
          setOrders(prev => prev.map(appendMsg));
          setMessageModal(prev => (prev && prev.id === data.orderId ? appendMsg(prev) : prev));
          if (data.message.sender === 'customer') {
            showToast(`💬 ${data.message.sender_name || 'Customer'} (#${data.orderId}): ${data.message.text}`, 'info');
          }
        } else if (data.type === 'order_updated' && data.order) {
          setOrders(prev => {
            const exists = prev.some(o => o.id === data.order.id);
            if (exists) return prev.map(o => o.id === data.order.id ? { ...o, ...data.order } : o);
            return [data.order, ...prev];
          });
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
    const token = getToken();
    if (!token) { showToast('Session expired. Please log in again.', 'error'); return; }
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status, admin_notes: notes })
      });
      const data = await res.json();
      if (data.success) {
        showToast(`Order updated to ${status}`, 'success');
        fetchOrders();
      } else {
        showToast(data.error || 'Update failed', 'error');
      }
    } catch {
      showToast('Network error', 'error');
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

  function startInlineReply(order) {
    setInlineReplyOrderId(order.id);
    setInlineMessageText('');
  }

  function cancelInlineReply() {
    setInlineReplyOrderId(null);
    setInlineMessageText('');
  }

  async function sendInlineReply(e) {
    e.preventDefault();
    if (!inlineReplyOrderId) return;
    const trimmed = inlineMessageText.trim();
    if (!trimmed) {
      showToast('Please enter a message.', 'error');
      return;
    }
    if (!wsRef.current || !wsRef.current.isConnected()) {
      showToast('WebSocket not connected. Reconnecting...', 'error');
      return;
    }
    const sent = wsRef.current.sendOrderMessage(inlineReplyOrderId, trimmed);
    if (sent) {
      showToast('Reply sent!', 'success');
      cancelInlineReply();
    } else {
      showToast('Failed to send reply.', 'error');
    }
  }

  function openMessageModal(order) {
    setMessageModal(order);
    setMessageText('');
  }

  function handleSendMessage(e) {
    e.preventDefault();
    if (!messageModal) return;
    const trimmed = messageText.trim();
    if (!trimmed) {
      showToast('Please enter a message to send.', 'error');
      return;
    }
    if (!wsRef.current || !wsRef.current.isConnected()) {
      showToast('WebSocket not connected. Reconnecting...', 'error');
      return;
    }
    setSendingMessage(true);
    const sent = wsRef.current.sendOrderMessage(messageModal.id, trimmed);
    if (sent) {
      setMessageText('');
      showToast(`Reply sent to ${messageModal.user_name || 'customer'}!`, 'success');
    } else {
      showToast('Failed to send message over WebSocket.', 'error');
    }
    setSendingMessage(false);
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
                    <td className="order-id-cell">#{o.id}</td>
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
                    <td><span className={`status-badge status-${o.status}`}>{o.status}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        {o.status === 'pending' && (
                          <>
                            <button className="btn btn-sm btn-success" onClick={() => updateStatus(o.id, 'completed')}>✅ Complete</button>
                            <button className="btn btn-sm btn-danger" onClick={() => updateStatus(o.id, 'cancelled')}>❌ Cancel</button>
                          </>
                        )}
                        {o.status === 'processing' && (
                          <button className="btn btn-sm btn-success" onClick={() => updateStatus(o.id, 'completed')}>✅ Complete</button>
                        )}
                        <button className="btn btn-sm btn-outline" onClick={() => openMessageModal(o)}>
                          💬 Message{o.messages?.length ? ` (${o.messages.length})` : ''}
                        </button>
                        {inlineReplyOrderId === o.id ? (
                          <form onSubmit={sendInlineReply} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                            <input
                              className="form-input"
                              placeholder="Quick reply..."
                              value={inlineMessageText}
                              onChange={e => setInlineMessageText(e.target.value)}
                              style={{ width: 200 }}
                            />
                            <button type="submit" className="btn btn-sm btn-primary" disabled={sendingMessage || !wsConnected}>Send</button>
                            <button type="button" className="btn btn-sm btn-outline" onClick={cancelInlineReply}>Cancel</button>
                          </form>
                        ) : (
                          <button className="btn btn-sm btn-outline" onClick={() => startInlineReply(o)}>
                            ⚡ Quick Reply
                          </button>
                        )}
                        <button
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
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setMessageModal(null)}>
                  Close
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={sendingMessage || !wsConnected}>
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
