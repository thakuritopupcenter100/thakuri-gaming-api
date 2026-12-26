import { useState, useEffect, useCallback } from 'react'
import { useToast } from '../../context/ToastContext.jsx'

function isMembershipPackage(pkg) {
  const n = (pkg.name || '').toLowerCase()
  const b = (pkg.badge || '').toLowerCase()
  const c = (pkg.category || '').toLowerCase()
  return (
    c.includes('level up') ||
    c.includes('membership') ||
    n.includes('level up') ||
    n.includes('membership') ||
    /\b(lite\s*weekly|weekly|monthly)\b/i.test(n) ||
    b.includes('level up') ||
    b.includes('membership') ||
    b.includes('vip pass') ||
    b.includes('super save')
  )
}

export default function AdminMemberships() {
  const [ffGame, setFfGame] = useState(null)
  const [memberships, setMemberships] = useState([])
  const [allOrders, setAllOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [pkgModal, setPkgModal] = useState(null)
  const { showToast } = useToast()

  const token = localStorage.getItem('tk_admin_token')
  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }

  const fetchData = useCallback(async () => {
    setLoading(true)
    try {
      const [gamesRes, ordersRes] = await Promise.all([
        fetch('/api/games'),
        fetch('/api/admin/orders', { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      ])
      const gamesData = await gamesRes.json()
      const ordersData = await ordersRes.json()
      if (ordersData.success) {
        setAllOrders(ordersData.orders || [])
      }
      if (gamesData.success) {
        const ff = (gamesData.games || []).find(g => g.slug === 'free-fire') || null
        setFfGame(ff)
        setMemberships((ff?.packages || []).filter(isMembershipPackage))
      }
    } catch {}
    setLoading(false)
  }, [token])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  async function savePackage(formData) {
    if (!ffGame) return
    const isEdit = Boolean(pkgModal?.pkg)
    const url = isEdit ? `/api/admin/packages/${pkgModal.pkg.id}` : '/api/admin/packages'
    const method = isEdit ? 'PUT' : 'POST'
    try {
      const res = await fetch(url, {
        method,
        headers: authHeaders,
        body: JSON.stringify({ ...formData, game_id: ffGame.id })
      })
      const data = await res.json()
      if (data.success) {
        showToast(isEdit ? 'Membership updated!' : 'Membership added!', 'success')
        setPkgModal(null)
        fetchData()
      } else {
        showToast(data.error || 'Failed to save membership', 'error')
      }
    } catch {
      showToast('Network error', 'error')
    }
  }

  async function deletePackage(pkgId) {
    if (!confirm('Delete this membership package?')) return
    try {
      const res = await fetch(`/api/admin/packages/${pkgId}`, { method: 'DELETE', headers: authHeaders })
      const data = await res.json()
      if (data.success) {
        showToast('Membership deleted', 'info')
        fetchData()
      } else {
        showToast(data.error || 'Failed to delete', 'error')
      }
    } catch {
      showToast('Network error', 'error')
    }
  }

  if (loading) {
    return <div className="loading-spinner"><div className="spinner"></div> Loading memberships...</div>
  }

  return (
    <div>
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 24 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.8rem', fontWeight: 800 }}>🎫 Memberships</h1>
          <p style={{ color: 'var(--text-muted)', marginTop: 4 }}>Manage Free Fire Level Up Pass &amp; Membership packages</p>
        </div>
        {ffGame && (
          <button className="btn btn-primary" onClick={() => setPkgModal({ pkg: null })}>+ Add Membership</button>
        )}
      </div>

      {memberships.length === 0 ? (
        <div className="admin-card" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
          No membership packages found.
        </div>
      ) : (
        <div className="ff-promo-banner ff-admin-banner" style={{ marginBottom: 28 }}>
          <div className="ff-promo-bg-effects">
            <div className="ff-fire-particle p1"></div>
            <div className="ff-fire-particle p2"></div>
          </div>
          <div className="ff-promo-content">
            <h2 className="ff-promo-title" style={{ marginBottom: 24 }}>
              <span className="ff-glow">FREE FIRE</span>
              <span className="ff-glow-gold">MEMBERSHIPS &amp; PASSES</span>
            </h2>

            <div className="ff-pass-cards">
              {memberships.map(pkg => {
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
                    style={{ cursor: 'default' }}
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
                    <div style={{ fontSize: '0.8rem', color: '#ffd700', fontWeight: 700, marginBottom: 8 }}>
                      📦 {orderCount} Orders
                    </div>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                      <button className="btn btn-outline btn-sm" onClick={() => setPkgModal({ pkg })}>
                        ✏️ Edit
                      </button>
                      <button className="btn btn-danger btn-sm" onClick={() => deletePackage(pkg.id)}>
                        🗑️
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {pkgModal && (
        <MembershipModal
          pkg={pkgModal.pkg}
          onSave={savePackage}
          onClose={() => setPkgModal(null)}
        />
      )}
    </div>
  )
}

function MembershipModal({ pkg, onSave, onClose }) {
  const [name, setName] = useState(pkg?.name || '')
  const [amount, setAmount] = useState(pkg?.amount ?? 0)
  const [price, setPrice] = useState(pkg?.price || '')
  const [origPrice, setOrigPrice] = useState(pkg?.original_price || '')
  const [badge, setBadge] = useState(pkg?.badge || 'MEMBERSHIP')
  const [sku, setSku] = useState(pkg?.sku || '')

  return (
    <div className="modal-overlay active" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: 420 }}>
        <button className="modal-close" onClick={onClose}>&times;</button>
        <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.25rem', marginBottom: 18 }}>
          {pkg ? '✏️ Edit Membership' : '🎫 Add Membership'}
        </h3>
        <form onSubmit={e => {
          e.preventDefault()
          onSave({
            name,
            amount: Number(amount) || 0,
            price: Number(price),
            original_price: Number(origPrice) || Number(price),
            badge,
            sku
          })
        }}>
          <div className="form-group">
            <label className="form-label">Membership Name *</label>
            <input className="form-input" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Weekly Membership" required />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Sale Price (NPR) *</label>
              <input className="form-input" type="number" value={price} onChange={e => setPrice(e.target.value)} required />
            </div>
            <div className="form-group">
              <label className="form-label">Original Price</label>
              <input className="form-input" type="number" value={origPrice} onChange={e => setOrigPrice(e.target.value)} />
            </div>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Badge</label>
              <input className="form-input" value={badge} onChange={e => setBadge(e.target.value)} placeholder="MEMBERSHIP / VIP PASS" />
            </div>
            <div className="form-group">
              <label className="form-label">SKU</label>
              <input className="form-input" value={sku} onChange={e => setSku(e.target.value)} placeholder="FF-WK" />
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Diamond Amount (if applicable)</label>
            <input className="form-input" type="number" value={amount} onChange={e => setAmount(e.target.value)} />
          </div>
          <button className="btn btn-primary" style={{ width: '100%' }}>💾 Save Membership</button>
        </form>
      </div>
    </div>
  )
}
