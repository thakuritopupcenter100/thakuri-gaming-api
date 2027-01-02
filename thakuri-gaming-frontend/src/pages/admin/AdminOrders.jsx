import { useState, useEffect, useCallback, useRef } from 'react'
import { useToast } from '../../context/ToastContext.jsx'
import { createOrderSocket } from '../../utils/wsClient.js'
import { getGameLogo } from '../../utils/gameLogos.js'
import { getAuthorizedMediaUrl } from '../../utils/mediaUrl.js'
import { formatNepalDateTime } from '../../utils/dateFormat.js'

const STATUSES = ['pending', 'processing', 'on_hold', 'completed', 'failed', 'cancelled']
const MATRIX_LOCKED_FOR_HOLD = ['DISPATCHING', 'TIMEOUT_UNKNOWN', 'RECEIVED', 'PROCESSING', 'PENDING', 'SUCCESS']

function formatOrderStatus(status) {
  if (status === 'on_hold') return 'On Hold'
  return status ? status.charAt(0).toUpperCase() + status.slice(1) : ''
}

function canHoldOrder(o) {
  if (!o) return false
  if (['on_hold', 'completed', 'failed', 'cancelled'].includes(o.status)) return false
  if (o.supplier_order_id && String(o.supplier_order_id).trim() !== '') return false
  const supStatus = String(o.supplier_status || '').trim().toUpperCase()
  if (supStatus && MATRIX_LOCKED_FOR_HOLD.includes(supStatus)) return false
  if (o.supplier_idempotency_key && !supStatus) return false
  return true
}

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
  const [deleteConfirmOrder, setDeleteConfirmOrder] = useState(null);
  const [dispatchingOrderId, setDispatchingOrderId] = useState(null);
  const [checkingStatusOrderId, setCheckingStatusOrderId] = useState(null);
  const [verifyModal, setVerifyModal] = useState(null);
  const [verifyAmount, setVerifyAmount] = useState('');
  const [verifyTxnCode, setVerifyTxnCode] = useState('');
  const [verifyConfirmed, setVerifyConfirmed] = useState(false);
  const [verifyNote, setVerifyNote] = useState('');
  const [passwordRequests, setPasswordRequests] = useState({});
  const [revealedPasswords, setRevealedPasswords] = useState({});
  const [ownerModal, setOwnerModal] = useState(null);
  const [ownerPin, setOwnerPin] = useState('');
  const [ownerBusy, setOwnerBusy] = useState(false);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const { showToast } = useToast();
  const wsRef = useRef(null);
  const fetchingOrdersRef = useRef(false);

  const getToken = () => localStorage.getItem('tk_admin_token');

  const fetchOrders = useCallback(async ({ silent = false } = {}) => {
    const token = getToken();
    if (!token || fetchingOrdersRef.current) return;
    fetchingOrdersRef.current = true;
    if (!silent) setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterStatus !== 'all') params.set('status', filterStatus);
      if (searchQuery) params.set('search', searchQuery);
      const res = await fetch(`/api/admin/orders?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store'
      });
      const data = await res.json();
      if (data.success) setOrders(data.orders || []);
      else if (res.status === 401 || res.status === 403) showToast('Session expired. Please log in again.', 'error');
    } catch {
      if (!silent) showToast('Failed to fetch orders', 'error');
    } finally {
      fetchingOrdersRef.current = false;
      if (!silent) setLoading(false);
    }
  }, [filterStatus, searchQuery]);

  const fetchPasswordRequests = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const res = await fetch('/api/admin/password-access/requests', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.success && Array.isArray(data.requests)) {
        const byOrder = {};
        for (const r of data.requests) {
          if (!byOrder[r.order_id]) byOrder[r.order_id] = r;
        }
        setPasswordRequests(byOrder);
      }
    } catch {}
  }, []);

  useEffect(() => {
    fetchOrders();
    fetchPasswordRequests();
  }, [fetchOrders, fetchPasswordRequests]);

  useEffect(() => {
    const hasActiveOrders = orders.some(o => o.status === 'pending' || o.status === 'processing');
    if (!hasActiveOrders) return;
    const timer = setInterval(() => {
      fetchOrders({ silent: true });
    }, 10000);
    return () => clearInterval(timer);
  }, [orders, fetchOrders]);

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
    let manualTopupConfirmed = false;
    if (status === 'completed') {
      const targetOrder = orders.find(o => o.id === orderId) || (detailModal?.id === orderId ? detailModal : null);
      if (targetOrder?.was_on_hold) {
        const confirmed = window.confirm(`Top-up सफल भयो? Confirm manual top-up succeeded for Order #${orderId} before marking Completed.`);
        if (!confirmed) return;
        manualTopupConfirmed = true;
      }
    }
    const token = getToken();
    if (!token) { showToast('Session expired. Please log in again.', 'error'); return; }
    if (status === 'processing') setProcessingOrderId(orderId);
    try {
      const bodyPayload = { status, admin_notes: notes };
      if (manualTopupConfirmed) {
        bodyPayload.manual_topup_confirmed = true;
      }
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(bodyPayload)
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

  async function checkSupplierStatus(orderId) {
    const token = getToken();
    if (!token) { showToast('Session expired. Please log in again.', 'error'); return; }
    setCheckingStatusOrderId(orderId);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/check-supplier-status`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || `Supplier status: ${data.status}`, 'success');
        if (data.order) {
          setOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...data.order } : o));
          setDetailModal(prev => (prev && prev.id === orderId ? { ...prev, ...data.order } : prev));
        }
      } else {
        showToast(data.error || data.message || 'Status check failed', 'error');
      }
    } catch {
      showToast('Network error during supplier status check', 'error');
    } finally {
      setCheckingStatusOrderId(null);
    }
  }

  const isMobileDeleteFlow = () =>
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(max-width: 768px)')?.matches ||
      window.matchMedia?.('(pointer: coarse)')?.matches);

  async function requestPasswordAccess(orderId) {
    const token = getToken();
    if (!token) { showToast('Session expired. Please log in again.', 'error'); return; }
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/password-access/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reason: 'Manual order fulfillment check' })
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || 'Password access requested.', 'success');
        if (data.request) {
          setPasswordRequests(prev => ({ ...prev, [orderId]: data.request }));
        }
      } else {
        showToast(data.error || 'Could not request password access', 'error');
      }
    } catch {
      showToast('Network error requesting password access', 'error');
    }
  }

  async function handleOwnerDecision(action) {
    if (!ownerModal) return;
    const token = getToken();
    if (!token) { showToast('Session expired. Please log in again.', 'error'); return; }
    if (!ownerPin) { showToast('Enter Owner PIN.', 'error'); return; }
    setOwnerBusy(true);
    try {
      const authRes = await fetch('/api/admin/owner/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ pin: ownerPin })
      });
      const authData = await authRes.json();
      if (!authRes.ok || !authData.success || !authData.owner_token) {
        showToast(authData.error || 'Owner authentication failed.', 'error');
        setOwnerBusy(false);
        return;
      }

      const decRes = await fetch(`/api/admin/password-access/${encodeURIComponent(ownerModal.requestId)}/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Owner-Token': authData.owner_token
        },
        body: JSON.stringify({ ttl_minutes: 10 })
      });
      const decData = await decRes.json();
      if (decRes.ok && decData.success) {
        showToast(decData.message || `Request ${action}d.`, 'success');
        if (decData.request) {
          setPasswordRequests(prev => ({ ...prev, [ownerModal.orderId]: decData.request }));
        }
        setOwnerModal(null);
        setOwnerPin('');
      } else {
        showToast(decData.error || `Failed to ${action} request.`, 'error');
      }
    } catch {
      showToast('Network error verifying Owner', 'error');
    } finally {
      setOwnerBusy(false);
    }
  }

  async function revealOrCopyPassword(orderId, mode) {
    const token = getToken();
    if (!token) { showToast('Session expired. Please log in again.', 'error'); return; }
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/password-access/reveal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ mode })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.error || 'Owner approval required.', 'error');
        fetchPasswordRequests();
        return;
      }
      if (mode === 'copy') {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(data.account_password);
          showToast('Password copied to clipboard (hidden on screen).', 'success');
        } else {
          showToast('Clipboard unavailable in this browser.', 'error');
        }
      } else {
        setRevealedPasswords(prev => ({ ...prev, [orderId]: data.account_password }));
      }
    } catch {
      showToast('Network error accessing password', 'error');
    }
  }

  async function hidePassword(orderId, revoke = false) {
    setRevealedPasswords(prev => {
      if (!(orderId in prev)) return prev;
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
    const token = getToken();
    if (!token) return;
    try {
      await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/password-access/hide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ revoke })
      });
      if (revoke) fetchPasswordRequests();
    } catch {}
  }

  async function executeDeleteOrder(orderId) {
    const token = getToken();
    if (!token) { showToast('Session expired. Please log in again.', 'error'); return false; }
    setDeletingOrderId(orderId);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store'
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) {
        showToast('Session expired. Please log in again.', 'error');
        return false;
      }
      if (res.ok && data.success) {
        showToast(data.message || `Order #${orderId} deleted`, 'success');
        setOrders(prev => prev.filter(o => o.id !== orderId));
        if (messageModal?.id === orderId) setMessageModal(null);
        if (detailModal?.id === orderId) setDetailModal(null);
        if (deleteConfirmOrder?.id === orderId) setDeleteConfirmOrder(null);
        return true;
      } else {
        showToast(data.error || 'Delete failed', 'error');
        return false;
      }
    } catch {
      showToast('Network error', 'error');
      return false;
    } finally {
      setDeletingOrderId(null);
    }
  }

  async function deleteOrder(orderOrId) {
    const orderId = typeof orderOrId === 'object' && orderOrId !== null ? orderOrId.id : orderOrId;
    if (!orderId) return;
    if (isMobileDeleteFlow()) {
      setDeleteConfirmOrder(typeof orderOrId === 'object' && orderOrId !== null ? orderOrId : { id: orderId });
      return;
    }
    if (!window.confirm(`Are you sure you want to permanently delete Order #${orderId}?`)) {
      return;
    }
    await executeDeleteOrder(orderId);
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
          <input className="form-input" style={{ flex: '1 1 220px', maxWidth: '100%', minWidth: 0 }} placeholder="🔍 Search order ID, player ID..."
            value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {['all', ...STATUSES].map(s => (
              <button
                key={s}
                className={`btn btn-sm ${filterStatus === s ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setFilterStatus(s)}
              >
                {s === 'all' ? 'All' : formatOrderStatus(s)}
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
                  <tr
                    key={o.id}
                    onClick={e => {
                      if (e.target.closest('button, a, input, select')) return
                      setDetailModal(o)
                    }}
                    style={{ cursor: 'pointer' }}
                  >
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
                          <div style={{ fontWeight: 700 }}>
                            {o.game_name}
                            {o.order_type === 'customer_support' && (
                              <span
                                style={{
                                  marginLeft: 6,
                                  fontSize: '0.68rem',
                                  padding: '2px 6px',
                                  borderRadius: 999,
                                  background: 'rgba(0, 240, 255, 0.16)',
                                  color: 'var(--primary-cyan)',
                                  fontWeight: 700,
                                  verticalAlign: 'middle',
                                }}
                              >
                                💬 Customer Support
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                            {o.package_name}{Number(o.quantity) > 1 ? ` × ${o.quantity}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td style={{ fontFamily: 'monospace', fontSize: '0.85rem' }}>
                      {o.player_id}
                      {o.server_id && <div style={{ color: 'var(--text-dim)', fontSize: '0.75rem' }}>Zone: {o.server_id}</div>}
                      {(o.has_account_password || o.account_password_masked) && (
                        <div style={{ color: 'var(--text-dim)', fontSize: '0.75rem' }}>
                          Pass: {revealedPasswords[o.id] || o.account_password_masked || '••••••••••••'}
                        </div>
                      )}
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
                        <button className="btn btn-outline btn-sm" onClick={() => setProofModal(getAuthorizedMediaUrl(o.screenshot_path, true))}>🖼️ View</button>
                      ) : (
                        <span style={{ color: 'var(--text-dim)' }}>None</span>
                      )}
                    </td>
                    <td>
                      <span className={`status-badge status-${o.status}`}>{o.status === 'on_hold' ? 'On Hold' : o.status}</span>
                      {o.supplier_status && (
                        <div style={{ fontSize: '0.68rem', color: o.supplier_status === 'SUCCESS' ? '#22c55e' : (['ERROR', 'FAILED', 'REJECTED', 'CANCELLED'].includes(o.supplier_status) ? '#f87171' : 'var(--accent-gold)'), marginTop: 3 }}>
                          Supplier: {o.supplier_status}
                        </div>
                      )}
                      {o.supplier_failure_reason && (
                        <div style={{ fontSize: '0.68rem', color: '#fca5a5', marginTop: 2, maxWidth: 190, wordBreak: 'break-word' }}>
                          ⚠️ {o.supplier_failure_reason}
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => setDetailModal(o)}>🔍 Details</button>
                        {o.payment_method !== 'wallet' && o.payment_verified !== 'verified' && o.status !== 'cancelled' && o.status !== 'completed' && (
                          <button type="button" className="btn btn-sm btn-primary" onClick={() => openVerifyModal(o)}>🛡️ Verify Payment</button>
                        )}
                        {canHoldOrder(o) && (
                          <button type="button" className="btn btn-sm btn-outline" onClick={() => updateStatus(o.id, 'on_hold')} title="Put non-Matrix order On Hold">
                            ⏸️ Hold
                          </button>
                        )}
                        {(o.status === 'pending' || o.status === 'processing' || o.status === 'on_hold') && (
                          <button type="button" className="btn btn-sm btn-danger" onClick={() => updateStatus(o.id, 'cancelled')}>❌ Cancel</button>
                        )}
                        {o.order_type !== 'customer_support' && o.status === 'processing' && o.payment_verified === 'verified' && !['DISPATCHING', 'TIMEOUT_UNKNOWN', 'RECEIVED', 'PROCESSING', 'PENDING', 'SUCCESS'].includes(o.supplier_status) && (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={dispatchingOrderId === o.id}
                            onClick={() => dispatchSupplier(o.id)}
                          >
                            {dispatchingOrderId === o.id ? '⏳ Dispatching...' : '🚀 Dispatch Supplier'}
                          </button>
                        )}
                        {o.supplier_order_id && o.supplier_status !== 'SUCCESS' && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            disabled={checkingStatusOrderId === o.id}
                            onClick={() => checkSupplierStatus(o.id)}
                          >
                            {checkingStatusOrderId === o.id ? '⏳ Checking...' : '🔄 Auto Check'}
                          </button>
                        )}
                        {o.status === 'processing' && o.payment_verified === 'verified' && (!o.supplier_order_id || o.supplier_status === 'SUCCESS') && (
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
                          onClick={() => deleteOrder(o)}
                          style={{ touchAction: 'manipulation' }}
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
              Order <strong style={{ color: 'var(--primary-cyan)' }}>#{verifyModal.id}</strong> • {verifyModal.game_name} ({verifyModal.package_name}{Number(verifyModal.quantity) > 1 ? ` × ${verifyModal.quantity}` : ''})
            </p>

            <div className="detail-grid-2" style={{ marginBottom: 14 }}>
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
                  src={getAuthorizedMediaUrl(verifyModal.screenshot_path, true)}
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
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 16, paddingRight: 28 }}>
              <div>
                <h3 style={{ fontFamily: 'var(--font-heading)', margin: 0 }}>
                  📦 Order <span style={{ color: 'var(--primary-cyan)' }}>#{detailModal.id}</span>
                  {detailModal.order_type === 'customer_support' && (
                    <span
                      style={{
                        marginLeft: 8,
                        fontSize: '0.7rem',
                        padding: '2px 8px',
                        borderRadius: 999,
                        background: 'rgba(0, 240, 255, 0.16)',
                        color: 'var(--primary-cyan)',
                        fontWeight: 700,
                        verticalAlign: 'middle',
                      }}
                    >
                      💬 Customer Support (Manual Only)
                    </span>
                  )}
                </h3>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: 4 }}>
                  Created: {formatNepalDateTime(detailModal.created_at)}
                  {detailModal.updated_at ? ` • Updated: ${formatNepalDateTime(detailModal.updated_at)}` : ''}
                </div>
              </div>
              <span className={`status-badge status-${detailModal.status}`}>{detailModal.status === 'on_hold' ? 'On Hold' : detailModal.status?.toUpperCase()}</span>
            </div>

            <div className="detail-grid-2" style={{ marginBottom: 14 }}>
              {[
                { label: '🎮 Game', value: detailModal.game_name },
                { label: '📦 Package', value: `${detailModal.package_name}${Number(detailModal.quantity) > 1 ? ` × ${detailModal.quantity}` : ''}` },
                Number(detailModal.quantity) > 1 ? { label: '🔢 Quantity', value: `${detailModal.quantity} × Rs. ${detailModal.unit_price ?? Math.round((Number(detailModal.price) / Number(detailModal.quantity)) * 100) / 100}` } : null,
                { label: '🆔 Player ID', value: detailModal.player_id, mono: true },
                detailModal.server_id ? { label: '🌐 Server / Zone', value: detailModal.server_id, mono: true } : null,
                (detailModal.has_account_password || detailModal.account_password_masked)
                  ? { label: '🔑 Account Password', value: revealedPasswords[detailModal.id] || detailModal.account_password_masked || '••••••••••••', mono: true }
                  : null,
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

            {(detailModal.has_account_password || detailModal.account_password_masked) && (() => {
              const reqInfo = passwordRequests[detailModal.id];
              const isApproved = reqInfo?.status === 'approved' && (!reqInfo.expires_at || new Date(reqInfo.expires_at) > new Date());
              const isPending = reqInfo?.status === 'pending';
              const isRevealed = Boolean(revealedPasswords[detailModal.id]);
              return (
                <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    🔐 Password Access:{' '}
                    <strong style={{ color: isApproved ? '#22c55e' : isPending ? 'var(--accent-gold)' : 'var(--text-dim)' }}>
                      {isApproved ? 'Owner Approved' : isPending ? 'Pending Owner Approval' : 'Locked'}
                    </strong>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {!isApproved && !isPending && (
                      <button type="button" className="btn btn-sm btn-outline" onClick={() => requestPasswordAccess(detailModal.id)}>
                        🔑 Request Password Access
                      </button>
                    )}
                    {isPending && (
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => { setOwnerPin(''); setOwnerModal({ requestId: reqInfo.id, orderId: detailModal.id }); }}>
                        👑 Owner Approve
                      </button>
                    )}
                    {isApproved && (
                      <>
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => isRevealed ? hidePassword(detailModal.id) : revealOrCopyPassword(detailModal.id, 'view')}>
                          {isRevealed ? '🙈 Hide' : '👁️ Show'}
                        </button>
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => revealOrCopyPassword(detailModal.id, 'copy')}>
                          📋 Copy
                        </button>
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => hidePassword(detailModal.id, true)}>
                          🔒 Close Access
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })()}

            {detailModal.verification_note && (
              <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', marginBottom: 12, fontSize: '0.84rem' }}>
                <strong style={{ color: 'var(--text-dim)' }}>Verification Note:</strong> {detailModal.verification_note}
              </div>
            )}

            {detailModal.supplier_failure_reason && (
              <div style={{ background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.35)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', marginBottom: 12, fontSize: '0.84rem', color: '#fca5a5' }}>
                <strong>⚠️ Supplier Error:</strong> {detailModal.supplier_failure_reason}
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
                <img src={getAuthorizedMediaUrl(detailModal.screenshot_path, true)} alt="Payment Proof" style={{ maxWidth: '100%', maxHeight: 240, borderRadius: 'var(--radius-sm)', objectFit: 'contain', border: '1px solid var(--border-color)' }} />
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end', borderTop: '1px solid var(--border-color)', paddingTop: 12 }}>
              {detailModal.payment_method !== 'wallet' && detailModal.payment_verified !== 'verified' && detailModal.status !== 'cancelled' && detailModal.status !== 'completed' && (
                <button className="btn btn-sm btn-primary" onClick={() => openVerifyModal(detailModal)}>🛡️ Verify Payment</button>
              )}
              {detailModal.status === 'processing' && detailModal.payment_verified === 'verified' && !['DISPATCHING', 'TIMEOUT_UNKNOWN', 'RECEIVED', 'PROCESSING', 'PENDING', 'SUCCESS'].includes(detailModal.supplier_status) && (
                <button className="btn btn-sm btn-primary" disabled={dispatchingOrderId === detailModal.id} onClick={() => dispatchSupplier(detailModal.id)}>
                  {dispatchingOrderId === detailModal.id ? '⏳ Dispatching...' : '🚀 Dispatch Supplier'}
                </button>
              )}
              {detailModal.supplier_order_id && (
                <button className="btn btn-sm btn-outline" disabled={checkingStatusOrderId === detailModal.id} onClick={() => checkSupplierStatus(detailModal.id)}>
                  {checkingStatusOrderId === detailModal.id ? '⏳ Checking...' : '🔄 Check Supplier Status'}
                </button>
              )}
              {canHoldOrder(detailModal) && (
                <button className="btn btn-sm btn-outline" onClick={() => updateStatus(detailModal.id, 'on_hold')} title="Put non-Matrix order On Hold">
                  ⏸️ Hold
                </button>
              )}
              {detailModal.status === 'on_hold' && (
                <button
                  className="btn btn-sm btn-primary"
                  disabled={processingOrderId === detailModal.id}
                  onClick={() => updateStatus(detailModal.id, 'processing')}
                >
                  {processingOrderId === detailModal.id ? '⏳ Updating...' : '⚙️ Processing'}
                </button>
              )}
              {detailModal.status === 'processing' && detailModal.payment_verified === 'verified' && (!detailModal.supplier_order_id || detailModal.supplier_status === 'SUCCESS') && (
                <button className="btn btn-sm btn-success" onClick={() => updateStatus(detailModal.id, 'completed')}>✅ Complete</button>
              )}
              {(detailModal.status === 'pending' || detailModal.status === 'processing' || detailModal.status === 'on_hold') && (
                <button className="btn btn-sm btn-danger" onClick={() => updateStatus(detailModal.id, 'cancelled')}>❌ Cancel</button>
              )}
              <button className="btn btn-sm btn-outline" onClick={() => { openMessageModal(detailModal); setDetailModal(null); }}>💬 Message</button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={deletingOrderId === detailModal.id}
                onClick={() => deleteOrder(detailModal)}
                style={{ touchAction: 'manipulation' }}
              >
                {deletingOrderId === detailModal.id ? '⏳ Deleting...' : '🗑️ Delete'}
              </button>
              <button className="btn btn-sm btn-outline" onClick={() => { hidePassword(detailModal.id); setDetailModal(null); }}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Message Customer Modal */}
      {messageModal && (
        <div className="modal-overlay active" onClick={e => e.target === e.currentTarget && setMessageModal(null)}>
          <div className="modal-box" style={{ maxWidth: 500 }}>
            <button className="modal-close" onClick={() => setMessageModal(null)}>×</button>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6, paddingRight: 28 }}>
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
      {/* Owner PIN Approval Modal */}
      {ownerModal && (
        <div className="modal-overlay active" style={{ zIndex: 1200 }} onClick={e => !ownerBusy && e.target === e.currentTarget && setOwnerModal(null)}>
          <div className="modal-box" role="dialog" aria-modal="true" style={{ maxWidth: 380 }}>
            <button type="button" className="modal-close" disabled={ownerBusy} onClick={() => setOwnerModal(null)}>×</button>
            <h3 style={{ fontFamily: 'var(--font-heading)', marginBottom: 8 }}>👑 Owner Authorization</h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: 14 }}>
              Approve temporary password access for Order <strong style={{ color: 'var(--primary-cyan)' }}>#{ownerModal.orderId}</strong>?
            </p>
            <div className="form-group">
              <label className="form-label">Owner PIN</label>
              <input
                type="password"
                className="form-input"
                placeholder="Enter Owner PIN"
                value={ownerPin}
                onChange={e => setOwnerPin(e.target.value)}
                autoFocus
              />
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-danger btn-sm" disabled={ownerBusy} onClick={() => handleOwnerDecision('reject')}>
                ❌ Reject
              </button>
              <button type="button" className="btn btn-success btn-sm" disabled={ownerBusy} onClick={() => handleOwnerDecision('approve')}>
                {ownerBusy ? '⏳ Verifying...' : '✅ Approve (10m)'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal (Mobile Chrome safe) */}
      {deleteConfirmOrder && (
        <div
          className="modal-overlay active"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Order Deletion"
          onClick={e => e.target === e.currentTarget && !deletingOrderId && setDeleteConfirmOrder(null)}
        >
          <div className="modal-box" style={{ maxWidth: 420 }}>
            <button
              type="button"
              className="modal-close"
              disabled={Boolean(deletingOrderId)}
              onClick={() => setDeleteConfirmOrder(null)}
            >
              ×
            </button>
            <h3 style={{ fontFamily: 'var(--font-heading)', marginBottom: 8 }}>🗑️ Delete Order</h3>
            <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', marginBottom: 14, lineHeight: 1.5 }}>
              Are you sure you want to permanently delete Order{' '}
              <strong style={{ color: 'var(--primary-cyan)' }}>#{deleteConfirmOrder.id}</strong>?
            </p>
            {(deleteConfirmOrder.game_name || deleteConfirmOrder.user_name) && (
              <div style={{
                background: 'rgba(255,255,255,0.03)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-sm)',
                padding: '10px 12px',
                marginBottom: 16,
                fontSize: '0.82rem',
              }}>
                {deleteConfirmOrder.user_name && <div><strong>Customer:</strong> {deleteConfirmOrder.user_name}</div>}
                {deleteConfirmOrder.game_name && (
                  <div>
                    <strong>Item:</strong> {deleteConfirmOrder.game_name}
                    {deleteConfirmOrder.package_name ? ` (${deleteConfirmOrder.package_name})` : ''}
                  </div>
                )}
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ minHeight: 42, touchAction: 'manipulation' }}
                disabled={deletingOrderId === deleteConfirmOrder.id}
                onClick={() => setDeleteConfirmOrder(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                style={{ minHeight: 42, touchAction: 'manipulation' }}
                disabled={deletingOrderId === deleteConfirmOrder.id}
                onClick={() => executeDeleteOrder(deleteConfirmOrder.id)}
              >
                {deletingOrderId === deleteConfirmOrder.id ? '⏳ Deleting...' : '🗑️ Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
