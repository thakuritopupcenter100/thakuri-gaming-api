import { useState, useEffect } from 'react'
import { useToast } from '../../context/ToastContext.jsx'
import { getGameLogo } from '../../utils/gameLogos.js'
import { sortGamePackages } from '../../utils/packageSort.js'

const SUPPORT_GAME_IDS = [3, 5, 4, 6]

export default function AdminSupportPackages() {
  const [games, setGames] = useState([])
  const [loading, setLoading] = useState(true)
  const [pkgModal, setPkgModal] = useState(null) // { game, pkg? }
  const { showToast } = useToast()

  const token = localStorage.getItem('tk_admin_token')
  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }

  useEffect(() => {
    fetchSupportGames()
  }, [])

  async function fetchSupportGames() {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/games', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      })
      const data = await res.json()
      if (data.success && Array.isArray(data.games)) {
        const filtered = data.games
          .filter(g => SUPPORT_GAME_IDS.includes(Number(g.id)))
          .sort((a, b) => SUPPORT_GAME_IDS.indexOf(Number(a.id)) - SUPPORT_GAME_IDS.indexOf(Number(b.id)))
          .map(g => ({
            ...g,
            packages: (g.packages || []).filter(p => String(p.matrix_variant_id || '').trim() === ''),
          }))
        setGames(filtered)
      } else {
        showToast(data.error || 'Failed to load Customer Support games', 'error')
      }
    } catch {
      showToast('Network error loading Customer Support games', 'error')
    } finally {
      setLoading(false)
    }
  }

  async function savePackage(formData) {
    const isEdit = Boolean(pkgModal?.pkg)
    const url = isEdit ? `/api/admin/packages/${pkgModal.pkg.id}` : '/api/admin/packages'
    const method = isEdit ? 'PUT' : 'POST'
    try {
      const res = await fetch(url, {
        method,
        headers: authHeaders,
        body: JSON.stringify({
          ...formData,
          game_id: pkgModal.game.id,
        }),
      })
      const data = await res.json()
      if (res.ok && data.success) {
        showToast(isEdit ? 'Support package updated!' : 'Support package added!', 'success')
        setPkgModal(null)
        fetchSupportGames()
      } else {
        showToast(data.error || 'Failed to save package', 'error')
      }
    } catch {
      showToast('Network error saving package', 'error')
    }
  }

  async function deletePackage(pkgId) {
    if (!confirm('Delete this Customer Support package?')) return
    try {
      const res = await fetch(`/api/admin/packages/${pkgId}`, {
        method: 'DELETE',
        headers: authHeaders,
      })
      const data = await res.json()
      if (res.ok && data.success) {
        showToast('Package deleted', 'info')
        fetchSupportGames()
      } else {
        showToast(data.error || 'Failed to delete package', 'error')
      }
    } catch {
      showToast('Network error deleting package', 'error')
    }
  }

  return (
    <div>
      <div className="admin-header">
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.85rem', fontWeight: 800 }}>
            💬 Customer Support Top-Up Packages
          </h1>
          <p style={{ color: 'var(--text-muted)', marginTop: 4 }}>
            Manage packages and prices for Manual Customer Support games (never sent to Matrix API)
          </p>
        </div>
      </div>

      {loading ? (
        <div className="loading-spinner"><div className="spinner"></div> Loading support packages...</div>
      ) : games.map(game => (
        <div key={game.id} className="admin-card">
          <div className="card-head-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <img
                src={getGameLogo(game)}
                alt={game.name}
                style={{ width: 44, height: 44, borderRadius: 8, objectFit: 'cover' }}
                onError={e => { e.currentTarget.style.display = 'none' }}
              />
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.1rem', fontWeight: 800, margin: 0 }}>
                    {game.name}
                  </h3>
                  <span
                    className="status-badge status-completed"
                    style={{ fontSize: '0.68rem', padding: '2px 8px' }}
                  >
                    MANUAL SUPPORT
                  </span>
                </div>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  {game.packages?.filter(p => Number(p.is_active) === 1).length || 0} active / {game.packages?.length || 0} total packages
                </span>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setPkgModal({ game })}
            >
              + Add Package
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {sortGamePackages(game, game.packages || []).map(pkg => {
              const active = Number(pkg.is_active) === 1
              const showOrig = pkg.original_price != null && Number(pkg.original_price) > Number(pkg.price)
              return (
                <div
                  key={pkg.id}
                  style={{
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '8px 12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flex: '1 1 200px',
                    minWidth: 0,
                    opacity: active ? 1 : 0.55,
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: '0.86rem' }}>{pkg.name}</span>
                      <span
                        className={`status-badge ${active ? 'status-completed' : 'status-cancelled'}`}
                        style={{ fontSize: '0.62rem', padding: '1px 6px' }}
                      >
                        {active ? 'ACTIVE' : 'INACTIVE'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 2 }}>
                      {showOrig && (
                        <span className="package-orig-price" style={{ marginTop: 0 }}>Rs. {pkg.original_price}</span>
                      )}
                      <span style={{ color: 'var(--accent-gold)', fontFamily: 'var(--font-heading)', fontSize: '0.92rem', fontWeight: 800 }}>
                        Rs. {pkg.price}
                      </span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 5 }}>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      style={{ padding: '4px 8px' }}
                      onClick={() => setPkgModal({ game, pkg })}
                      title="Edit Package"
                    >
                      ✏️
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      style={{ padding: '4px 8px' }}
                      onClick={() => deletePackage(pkg.id)}
                      title="Delete Package"
                    >
                      🗑️
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}

      {pkgModal && (
        <SupportPackageFormModal
          game={pkgModal.game}
          pkg={pkgModal.pkg}
          onSave={savePackage}
          onClose={() => setPkgModal(null)}
        />
      )}
    </div>
  )
}

function SupportPackageFormModal({ game, pkg, onSave, onClose }) {
  const [name, setName] = useState(pkg?.name || '')
  const [price, setPrice] = useState(pkg?.price ?? '')
  const [originalPrice, setOriginalPrice] = useState(pkg?.original_price ?? '')
  const [badge, setBadge] = useState(pkg?.badge || '')
  const [isActive, setIsActive] = useState(pkg ? Number(pkg.is_active) === 1 : true)

  function handleSubmit(e) {
    e.preventDefault()
    if (!name.trim()) return
    if (price === '' || Number(price) < 0) return
    onSave({
      name: name.trim(),
      price: Number(price),
      original_price: originalPrice === '' || originalPrice === null ? null : Number(originalPrice),
      badge: badge.trim(),
      is_active: isActive ? 1 : 0,
    })
  }

  return (
    <div className="modal-overlay active" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: 440 }}>
        <button type="button" className="modal-close" onClick={onClose}>&times;</button>
        <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.25rem', marginBottom: 6 }}>
          {pkg ? '✏️ Edit Support Package' : '+ Add Support Package'}
        </h3>
        <p style={{ fontSize: '0.82rem', color: 'var(--primary-cyan)', marginBottom: 16 }}>
          {game?.name} (Manual Customer Support)
        </p>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Package Name *</label>
            <input
              className="form-input"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. 660 UC / Weekly Pass / FULL PACKAGE LVLUP PASS"
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">Selling Price (NPR) *</label>
            <input
              className="form-input"
              type="number"
              min="0"
              step="any"
              value={price}
              onChange={e => setPrice(e.target.value)}
              placeholder="e.g. 1780"
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">Original Price (NPR, optional)</label>
            <input
              className="form-input"
              type="number"
              min="0"
              step="any"
              value={originalPrice}
              onChange={e => setOriginalPrice(e.target.value)}
              placeholder="e.g. 1900"
            />
          </div>
          <div className="form-group">
            <label className="form-label">Badge (optional)</label>
            <input
              className="form-input"
              value={badge}
              onChange={e => setBadge(e.target.value)}
              placeholder="e.g. POPULAR, HOT"
            />
          </div>
          {pkg && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', marginBottom: 14, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={isActive}
                onChange={e => setIsActive(e.target.checked)}
              />
              <span>Active (visible to customers in Support Top-Up)</span>
            </label>
          )}
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
            💾 Save Support Package
          </button>
        </form>
      </div>
    </div>
  )
}
