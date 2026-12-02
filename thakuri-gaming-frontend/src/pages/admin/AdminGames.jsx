import { useState, useEffect } from 'react'
import { useToast } from '../../context/ToastContext.jsx'
import { getGameLogo } from '../../utils/gameLogos.js'
import { sortGamePackages } from '../../utils/packageSort.js'

export default function AdminGames() {
  const [games, setGames] = useState([])
  const [loading, setLoading] = useState(true)
  const [gameModal, setGameModal] = useState(null) // null | 'new' | {game object}
  const [pkgModal, setPkgModal] = useState(null)   // null | { gameId, pkg? }
  const { showToast } = useToast()

  const token = localStorage.getItem('tk_token')
  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }

  useEffect(() => { fetchGames() }, [])

  async function fetchGames() {
    setLoading(true)
    try {
      const res = await fetch('/api/games')
      const data = await res.json()
      if (data.success) setGames(data.games || [])
    } catch {}
    setLoading(false)
  }

  async function saveGame(formData) {
    const isEdit = gameModal && gameModal !== 'new'
    const url = isEdit ? `/api/admin/games/${gameModal.id}` : '/api/admin/games'
    const method = isEdit ? 'PUT' : 'POST'
    try {
      const res = await fetch(url, { method, headers: authHeaders, body: JSON.stringify(formData) })
      const data = await res.json()
      if (data.success) {
        showToast(isEdit ? 'Game updated!' : 'Game added!', 'success')
        setGameModal(null)
        fetchGames()
      } else {
        showToast(data.error || 'Failed', 'error')
      }
    } catch { showToast('Network error', 'error') }
  }

  async function deleteGame(gameId) {
    if (!confirm('Delete this game?')) return
    try {
      const res = await fetch(`/api/admin/games/${gameId}`, { method: 'DELETE', headers: authHeaders })
      const data = await res.json()
      if (data.success) { showToast('Game deleted', 'info'); fetchGames() }
      else showToast(data.error || 'Failed', 'error')
    } catch { showToast('Network error', 'error') }
  }

  async function savePackage(formData) {
    const isEdit = pkgModal?.pkg
    const url = isEdit ? `/api/admin/packages/${pkgModal.pkg.id}` : '/api/admin/packages'
    const method = isEdit ? 'PUT' : 'POST'
    try {
      const res = await fetch(url, { method, headers: authHeaders, body: JSON.stringify({ ...formData, game_id: pkgModal.gameId }) })
      const data = await res.json()
      if (data.success) {
        showToast(isEdit ? 'Package updated!' : 'Package added!', 'success')
        setPkgModal(null)
        fetchGames()
      } else showToast(data.error || 'Failed', 'error')
    } catch { showToast('Network error', 'error') }
  }

  async function deletePackage(pkgId) {
    if (!confirm('Delete this package?')) return
    try {
      const res = await fetch(`/api/admin/packages/${pkgId}`, { method: 'DELETE', headers: authHeaders })
      const data = await res.json()
      if (data.success) { showToast('Package deleted', 'info'); fetchGames() }
      else showToast(data.error || 'Failed', 'error')
    } catch { showToast('Network error', 'error') }
  }

  return (
    <div>
      <div className="admin-header">
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '2rem', fontWeight: 800 }}>🎮 Games</h1>
          <p style={{ color: 'var(--text-muted)', marginTop: 4 }}>Manage games and packages</p>
        </div>
        <button className="btn btn-primary" onClick={() => setGameModal('new')}>+ Add Game</button>
      </div>

      {/* Free Fire Level Up Pass & Membership — Admin Management Banner */}
      {(() => {
        const ffGame = games.find(g => g.slug === 'free-fire')
        if (!ffGame) return null
        const ffPasses = (ffGame.packages || []).filter(p => {
          const n = (p.name || '').toLowerCase()
          const b = (p.badge || '').toLowerCase()
          return n.includes('level up') || n.includes('membership') || b.includes('level up') || b.includes('membership') || b.includes('vip pass') || b.includes('super save')
        })
        return (
          <div className="ff-promo-banner ff-admin-banner" style={{ marginBottom: 28 }}>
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
                      <div className="ff-pass-badge">{pkg.badge || 'PASS'}</div>
                      <h3 className="ff-pass-name">{pkg.name}</h3>
                      <div className="ff-pass-pricing">
                        <span className="ff-pass-price">Rs. {pkg.price}</span>
                        {pkg.original_price > pkg.price && (
                          <span className="ff-pass-orig">Rs. {pkg.original_price}</span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 8 }}>
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => setPkgModal({ gameId: ffGame.id, pkg })}
                        >
                          ✏️ Edit
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => deletePackage(pkg.id)}
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )
      })()}

      {loading ? (
        <div className="loading-spinner"><div className="spinner"></div> Loading games...</div>
      ) : games.map(game => (
        <div key={game.id} className="admin-card">
          <div className="card-head-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <img src={getGameLogo(game)} alt={game.name}
                style={{ width: 44, height: 44, borderRadius: 8, objectFit: 'cover' }}
                onError={e => e.target.style.display='none'} />
              <div>
                <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.1rem', fontWeight: 800 }}>{game.name}</h3>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{game.slug} • {game.currency_name}</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-primary btn-sm" onClick={() => setPkgModal({ gameId: game.id })}>+ Package</button>
              <button className="btn btn-outline btn-sm" onClick={() => setGameModal(game)}>✏️ Edit</button>
              <button className="btn btn-danger btn-sm" onClick={() => deleteGame(game.id)}>🗑️</button>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {sortGamePackages(game, game.packages).map(pkg => (
              <div key={pkg.id} style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: '8px 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.85rem' }}>{pkg.name}</div>
                  <div style={{ color: 'var(--accent-gold)', fontFamily: 'var(--font-heading)', fontSize: '0.9rem' }}>Rs. {pkg.price}</div>
                </div>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button className="btn btn-outline btn-sm" style={{ padding: '4px 8px' }}
                    onClick={() => setPkgModal({ gameId: game.id, pkg })}>✏️</button>
                  <button className="btn btn-danger btn-sm" style={{ padding: '4px 8px' }}
                    onClick={() => deletePackage(pkg.id)}>🗑️</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}

      {/* Game Modal */}
      {gameModal && <GameFormModal
        game={gameModal === 'new' ? null : gameModal}
        onSave={saveGame}
        onClose={() => setGameModal(null)}
      />}

      {/* Package Modal */}
      {pkgModal && <PackageFormModal
        pkg={pkgModal.pkg}
        onSave={savePackage}
        onClose={() => setPkgModal(null)}
      />}
    </div>
  )
}

function GameFormModal({ game, onSave, onClose }) {
  const [form, setForm] = useState({
    name: game?.name || '',
    slug: game?.slug || '',
    currency_name: game?.currency_name || '',
    requires_server_id: game?.requires_server_id || 0,
    player_id_label: game?.player_id_label || 'Player ID',
    category: game?.category || '',
  })
  function set(key, val) { setForm(f => ({ ...f, [key]: val })) }

  return (
    <div className="modal-overlay active" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: 500 }}>
        <button className="modal-close" onClick={onClose}>&times;</button>
        <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.3rem', marginBottom: 20 }}>
          {game ? '✏️ Edit Game' : '+ Add New Game'}
        </h3>
        <div className="form-group">
          <label className="form-label">Game Name</label>
          <input className="form-input" value={form.name} onChange={e => set('name', e.target.value)} placeholder="e.g. Call of Duty Mobile" />
        </div>
        <div className="form-group">
          <label className="form-label">Slug (URL friendly)</label>
          <input className="form-input" value={form.slug} onChange={e => set('slug', e.target.value)} placeholder="e.g. call-of-duty-mobile" />
        </div>
        <div className="form-group">
          <label className="form-label">Currency Name</label>
          <input className="form-input" value={form.currency_name} onChange={e => set('currency_name', e.target.value)} placeholder="CP / Diamonds / Gems" />
        </div>
        <div className="form-group">
          <label className="form-label">Category</label>
          <input className="form-input" value={form.category} onChange={e => set('category', e.target.value)} placeholder="e.g. Battle Royale" />
        </div>
        <div className="form-group">
          <label className="form-label">Requires Server / Zone ID?</label>
          <select className="form-input" value={form.requires_server_id} onChange={e => set('requires_server_id', Number(e.target.value))}>
            <option value={0}>No (Only Player ID)</option>
            <option value={1}>Yes (Player ID + Server ID)</option>
          </select>
        </div>
        <div className="form-group">
          <label className="form-label">Player ID Label</label>
          <input className="form-input" value={form.player_id_label} onChange={e => set('player_id_label', e.target.value)} />
        </div>
        <button className="btn btn-primary" style={{ width: '100%', marginTop: 10 }} onClick={() => onSave(form)}>
          💾 Save Game
        </button>
      </div>
    </div>
  )
}

function PackageFormModal({ pkg, onSave, onClose }) {
  const [form, setForm] = useState({
    name: pkg?.name || '',
    price: pkg?.price || '',
    original_price: pkg?.original_price || '',
    badge: pkg?.badge || '',
    sku_code: pkg?.sku_code || '',
  })
  function set(key, val) { setForm(f => ({ ...f, [key]: val })) }

  return (
    <div className="modal-overlay active" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" style={{ maxWidth: 460 }}>
        <button className="modal-close" onClick={onClose}>&times;</button>
        <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.3rem', marginBottom: 20 }}>
          {pkg ? '✏️ Edit Package' : '+ Add Package'}
        </h3>
        <div className="form-group">
          <label className="form-label">Package Name</label>
          <input className="form-input" value={form.name} onChange={e => set('name', e.target.value)} placeholder="e.g. 115 Diamonds" />
        </div>
        <div className="form-group">
          <label className="form-label">Price (NPR)</label>
          <input className="form-input" type="number" value={form.price} onChange={e => set('price', e.target.value)} placeholder="110" />
        </div>
        <div className="form-group">
          <label className="form-label">Original Price (for discount)</label>
          <input className="form-input" type="number" value={form.original_price} onChange={e => set('original_price', e.target.value)} placeholder="130" />
        </div>
        <div className="form-group">
          <label className="form-label">Badge (HOT, POPULAR, BEST VALUE)</label>
          <input className="form-input" value={form.badge} onChange={e => set('badge', e.target.value)} placeholder="POPULAR" />
        </div>
        <div className="form-group">
          <label className="form-label">Supplier SKU Code</label>
          <input className="form-input" value={form.sku_code} onChange={e => set('sku_code', e.target.value)} placeholder="FF-115" />
        </div>
        <button className="btn btn-primary" style={{ width: '100%', marginTop: 10 }} onClick={() => onSave(form)}>
          💎 Save Package
        </button>
      </div>
    </div>
  )
}
