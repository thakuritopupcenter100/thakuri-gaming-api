import { useState, useEffect, useCallback } from 'react'
import { getGameLogo } from '../../utils/gameLogos.js'
import { createOrderSocket } from '../../utils/wsClient.js'

export default function AdminDashboard() {
  const [stats, setStats] = useState(null)
  const [recentOrders, setRecentOrders] = useState([])
  const [allOrders, setAllOrders] = useState([])
  const [ffPasses, setFfPasses] = useState([])
  const [loading, setLoading] = useState(true)
  const [selectedOrder, setSelectedOrder] = useState(null)

  const fetchStats = useCallback(async () => {
    const token = localStorage.getItem('tk_token')
    const headers = token ? { Authorization: `Bearer ${token}` } : {}
    try {
      const [statsRes, ordersRes, gamesRes] = await Promise.all([
        fetch('/api/admin/stats', { headers }),
        fetch('/api/admin/orders', { headers }),
        fetch('/api/games')
      ])
      const statsData = await statsRes.json()
      const ordersData = await ordersRes.json()
      const gamesData = await gamesRes.json()
      if (statsData.success) setStats(statsData.stats)
      if (ordersData.success) {
        const list = ordersData.orders || []
        setAllOrders(list)
        setRecentOrders(list.slice(0, 5))
      }
      if (gamesData.success) {
        const ff = (gamesData.games || []).find(g => g.slug === 'free-fire')
        const passes = (ff?.packages || []).filter(p => {
          const n = (p.name || '').toLowerCase()
          const b = (p.badge || '').toLowerCase()
          return n.includes('level up') || n.includes('membership') || b.includes('level up') || b.includes('membership') || b.includes('vip pass') || b.includes('super save')
        })
        setFfPasses(passes)
      }
    } catch {}
    setLoading(false)
  }, [])

  useEffect(() => {
    fetchStats()
  }, [fetchStats])

  useEffect(() => {
    const token = localStorage.getItem('tk_token')
    if (!token) return
    const client = createOrderSocket({
      token,
      onMessage: (data) => {
        if (data.type === 'order_updated') {
          fetchStats()
        }
      },
    })
    return () => client.close()
  }, [fetchStats])

  function formatDate(dateStr) {
    if (!dateStr) return '—'
    const d = new Date(dateStr)
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) +
      ' ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
  }

  function renderOrderRow(o) {
    return (
      <div
        key={o.id}
        onClick={() => setSelectedOrder(o)}
        style={{
          background: 'rgba(255,255,255,0.03)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-sm)',
          padding: '14px 18px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          cursor: 'pointer',
          transition: 'all 0.2s ease',
        }}
        onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--primary-cyan)'; e.currentTarget.style.background = 'rgba(0,224,255,0.04)' }}
        onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border-color)'; e.currentTarget.style.background = 'rgba(255,255,255,0.03)' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <img
            src={getGameLogo({ name: o.game_name })}
            alt={o.game_name}
            style={{ width: 42, height: 42, borderRadius: 'var(--radius-sm)', objectFit: 'cover', flexShrink: 0 }}
            onError={e => { e.target.style.display = 'none' }}
          />
          <div>
            <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{o.game_name}</div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: 2 }}>
              {o.package_name} • <span style={{ fontFamily: 'monospace', color: 'var(--primary-cyan)' }}>#{o.id}</span>
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginTop: 2 }}>
              Player: <span style={{ fontFamily: 'monospace' }}>{o.player_id}</span>
              {o.server_id && <span> • Zone: {o.server_id}</span>}
              {o.user_name && <span> • 👤 {o.user_name}</span>}
            </div>
          </div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div style={{ fontWeight: 800, color: 'var(--accent-gold)', fontFamily: 'var(--font-heading)', fontSize: '1rem' }}>Rs. {o.price}</div>
          <span className={`status-badge status-${o.status}`} style={{ marginTop: 4 }}>{o.status}</span>
          <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', marginTop: 4 }}>
            {formatDate(o.created_at)}
          </div>
        </div>
      </div>
    )
  }

  if (loading) return <div className="loading-spinner"><div className="spinner"></div> Loading dashboard...</div>

  return (
    <div>
      <div className="admin-header">
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '2rem', fontWeight: 800 }}>📊 Dashboard</h1>
          <p style={{ color: 'var(--text-muted)', marginTop: 4 }}>THAKURI TOPUP CENTER100 — Overview</p>
        </div>
        <button className="btn btn-outline btn-sm" onClick={fetchStats}>🔄 Refresh</button>
      </div>

      {stats && (
        <div className="metrics-grid">
          {[
            { label: 'Total Orders', value: stats.totalOrders || 0, cls: '', color: 'var(--primary-cyan)' },
            { label: 'Pending Orders', value: stats.pendingOrders || 0, cls: 'pink', color: 'var(--primary-pink)' },
            { label: 'Total Revenue', value: `Rs. ${stats.totalRevenue || 0}`, cls: 'gold', color: 'var(--accent-gold)' },
            { label: 'Total Users', value: stats.totalUsers || 0, cls: 'green', color: 'var(--accent-green)' },
          ].map(m => (
            <div key={m.label} className={`metric-card ${m.cls}`}>
              <div className="metric-label">{m.label}</div>
              <div className="metric-val" style={{ color: m.color }}>{m.value}</div>
            </div>
          ))}
        </div>
      )}

      {/* Free Fire Level Up Pass & Membership — Admin Big Banner */}
      <div className="ff-promo-banner ff-admin-banner" style={{ marginBottom: 30 }}>
        <div className="ff-promo-bg-effects">
          <div className="ff-fire-particle p1"></div>
          <div className="ff-fire-particle p2"></div>
        </div>
        <div className="ff-promo-content">
          <h2 className="ff-promo-title" style={{ marginBottom: 24 }}>
            <span className="ff-glow">WELCOME TO</span>
            <span className="ff-glow-gold">THAKURITOP-UPCENTER100</span>
          </h2>

          <div className="ff-pass-cards">
            {ffPasses.map(pkg => {
              const orderCount = allOrders.filter(o =>
                (o.package_name || '').toLowerCase() === (pkg.name || '').toLowerCase()
              ).length
              const isLevelUp = (pkg.name || '').toLowerCase().includes('level up')
              const isMonthly = (pkg.name || '').toLowerCase().includes('monthly')
              const isLite = (pkg.name || '').toLowerCase().includes('weekly lite')
              return (
                <div
                  key={pkg.id}
                  className={`ff-pass-card ${isLevelUp ? 'ff-pass-levelup' : isMonthly ? 'ff-pass-monthly' : isLite ? 'ff-pass-lite' : 'ff-pass-weekly'}`}
                >
                  <div className="ff-pass-logo-wrap">
                    <img
                      src={isLevelUp ? '/images/level-up-pass.jpg' : '/images/membership.jpg'}
                      alt={pkg.name}
                      className="ff-pass-logo"
                    />
                  </div>
                  <div className="ff-pass-badge">{pkg.badge || (isLevelUp ? 'LEVEL UP' : 'MEMBERSHIP')}</div>
                  <h3 className="ff-pass-name">{pkg.name}</h3>
                  <div className="ff-pass-pricing">
                    <span className="ff-pass-price">Rs. {pkg.price}</span>
                    {pkg.original_price > pkg.price && (
                      <span className="ff-pass-orig">Rs. {pkg.original_price}</span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#ffd700', fontWeight: 700 }}>
                    📦 {orderCount} Orders
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Recent Top-Up Orders */}
      <div className="admin-card">
        <div className="card-head-row">
          <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.2rem', fontWeight: 800 }}>📦 Recent Top-Up Orders</h3>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Click any order for details</span>
        </div>

        {recentOrders.length === 0 ? (
          <p style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 30 }}>No top-up orders yet.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
            {recentOrders.map(renderOrderRow)}
          </div>
        )}
      </div>

      {/* All Orders */}
      <div className="admin-card" style={{ marginTop: 20 }}>
        <div className="card-head-row">
          <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.2rem', fontWeight: 800 }}>
            📜 All Orders ({allOrders.length})
          </h3>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Tap any order to view full details</span>
        </div>

        {allOrders.length === 0 ? (
          <p style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 30 }}>No top-up orders yet.</p>
        ) : (
          <div style={{ maxHeight: 420, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
            {allOrders.map(renderOrderRow)}
          </div>
        )}
      </div>

      {/* ===== Order Detail Popup Modal ===== */}
      {selectedOrder && (
        <div className="modal-overlay active" onClick={e => e.target === e.currentTarget && setSelectedOrder(null)}>
          <div className="modal-box" style={{ maxWidth: 520 }}>
            <button className="modal-close" onClick={() => setSelectedOrder(null)}>&times;</button>

            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 22 }}>
              <div style={{
                width: 50, height: 50, borderRadius: 'var(--radius-sm)',
                background: 'rgba(0,224,255,0.1)', display: 'flex', alignItems: 'center',
                justifyContent: 'center', fontSize: '1.5rem'
              }}>📦</div>
              <div>
                <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.3rem', fontWeight: 800, margin: 0 }}>
                  Order <span style={{ color: 'var(--primary-cyan)' }}>#{selectedOrder.id}</span>
                </h3>
                <span className={`status-badge status-${selectedOrder.status}`} style={{ marginTop: 4 }}>
                  {selectedOrder.status?.toUpperCase()}
                </span>
              </div>
            </div>

            {/* Detail Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 18 }}>
              {[
                { label: '🎮 Game', value: selectedOrder.game_name },
                { label: '📦 Package', value: selectedOrder.package_name },
                { label: '🆔 Player ID', value: selectedOrder.player_id, mono: true },
                selectedOrder.server_id ? { label: '🌐 Server / Zone', value: selectedOrder.server_id, mono: true } : null,
                { label: '💰 Amount', value: `Rs. ${selectedOrder.price}`, color: 'var(--accent-gold)' },
                { label: '💳 Payment', value: selectedOrder.payment_method === 'bank_transfer' ? 'NIMB Bank' : selectedOrder.payment_method || '—', capitalize: true },
                selectedOrder.transaction_code ? { label: '🔢 Transaction Code', value: selectedOrder.transaction_code, mono: true } : null,
                { label: '📅 Ordered At', value: formatDate(selectedOrder.created_at) },
              ].filter(Boolean).map(item => (
                <div key={item.label} style={{
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '12px 14px'
                }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase', marginBottom: 5 }}>
                    {item.label}
                  </div>
                  <div style={{
                    fontWeight: 700,
                    fontSize: '0.92rem',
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

            {/* Customer Info */}
            {(selectedOrder.user_name || selectedOrder.user_phone) && (
              <div style={{ marginBottom: 18 }}>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase', marginBottom: 8 }}>👤 Customer Info</div>
                <div style={{
                  background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)', padding: '12px 14px',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{selectedOrder.user_name || '—'}</div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: 2 }}>{selectedOrder.user_phone || 'No phone'}</div>
                  </div>
                  {selectedOrder.user_email && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{selectedOrder.user_email}</div>
                  )}
                </div>
              </div>
            )}

            {/* Payment Verification Status */}
            {selectedOrder.payment_method !== 'wallet' && (
              <div style={{ marginBottom: 18 }}>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase', marginBottom: 8 }}>🔍 Payment Verification</div>
                <div style={{
                  background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)', padding: '12px 14px',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                }}>
                  <span className={`status-badge status-${selectedOrder.payment_verified === 'verified' ? 'completed' : selectedOrder.payment_verified === 'rejected' ? 'cancelled' : 'pending'}`}>
                    {selectedOrder.payment_verified === 'verified' ? '✅ Verified' : selectedOrder.payment_verified === 'rejected' ? '❌ Rejected' : '⏳ Unverified'}
                  </span>
                  {selectedOrder.verified_by && (
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>by {selectedOrder.verified_by}</span>
                  )}
                </div>
              </div>
            )}

            {/* Payment Proof Screenshot */}
            {selectedOrder.screenshot_path && (
              <div style={{ marginBottom: 18 }}>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase', marginBottom: 8 }}>🖼️ Payment Proof</div>
                <img
                  src={selectedOrder.screenshot_path}
                  alt="Payment Proof"
                  style={{
                    maxWidth: '100%', maxHeight: 300, borderRadius: 'var(--radius-sm)',
                    objectFit: 'contain', border: '1px solid var(--border-color)'
                  }}
                />
              </div>
            )}

            {/* Admin Notes */}
            {selectedOrder.admin_notes && (
              <div style={{ marginBottom: 18 }}>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase', marginBottom: 8 }}>📝 Admin Notes</div>
                <div style={{
                  background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)', padding: '12px 14px',
                  fontSize: '0.88rem', color: 'var(--text-muted)', lineHeight: 1.5
                }}>
                  {selectedOrder.admin_notes}
                </div>
              </div>
            )}

            {/* Timestamps */}
            <div style={{
              borderTop: '1px solid var(--border-color)', paddingTop: 12, marginTop: 10,
              display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: 'var(--text-dim)'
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
