import { useState, useEffect } from 'react'
import { useToast } from '../../context/ToastContext.jsx'
import { getGameLogo } from '../../utils/gameLogos.js'
import { sortGamePackages } from '../../utils/packageSort.js'
import { normalizeMatrixVariants } from '../../utils/matrixCatalog.js'

export default function AdminGames() {
  const [games, setGames] = useState([])
  const [loading, setLoading] = useState(true)
  const [gameModal, setGameModal] = useState(null) // null | 'new' | {game object}
  const [pkgModal, setPkgModal] = useState(null)   // null | { gameId, pkg? }
  const { showToast } = useToast()

  const token = localStorage.getItem('tk_admin_token')
  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }

  useEffect(() => { fetchGames() }, [])

  async function fetchGames() {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/games', { headers: { Authorization: `Bearer ${token}` } })
      const data = await res.json()
      if (data.success) setGames(data.games || [])
      else showToast(data.error || 'Failed to load games', 'error')
    } catch {
      showToast('Network error loading games', 'error')
    }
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
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.1rem', fontWeight: 800 }}>{game.name}</h3>
                  <span
                    className={`status-badge ${game.is_available === false ? 'status-cancelled' : 'status-completed'}`}
                    style={{ fontSize: '0.68rem', padding: '2px 8px' }}
                  >
                    {game.availability_status || (game.is_available === false ? 'NOT AVAILABLE' : 'AVAILABLE')}
                  </span>
                </div>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  {game.slug} • {game.currency_name}
                  {typeof game.available_package_count === 'number' && ` • ${game.available_package_count}/${game.packages.length} Available`}
                </span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-primary btn-sm" onClick={() => setPkgModal({ gameId: game.id })}>+ Package</button>
              <button className="btn btn-outline btn-sm" onClick={() => setGameModal(game)}>✏️ Edit</button>
              <button className="btn btn-danger btn-sm" onClick={() => deleteGame(game.id)}>🗑️</button>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {sortGamePackages(game, game.packages).map(pkg => {
              const isRobloxGame = game.slug === 'roblox' || /roblox/i.test(game.name || '')
              const showOrig = isRobloxGame
                ? (pkg.original_price != null && Number(pkg.original_price) > 0)
                : (pkg.original_price != null && Number(pkg.original_price) > Number(pkg.price))
              return (
                <div key={pkg.id} style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: '8px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flex: '1 1 180px', minWidth: 0, maxWidth: '100%' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.85rem' }}>{pkg.name}</div>
                      <span
                        className={`status-badge ${pkg.availability_status === 'AVAILABLE' ? 'status-completed' : 'status-cancelled'}`}
                        style={{ fontSize: '0.62rem', padding: '1px 6px' }}
                        title={pkg.availability_reason || ''}
                      >
                        {pkg.availability_status || (pkg.is_available === false ? 'NOT AVAILABLE' : 'AVAILABLE')}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
                      {showOrig && (
                        <span className="package-orig-price" style={{ marginTop: 0 }}>Rs. {pkg.original_price}</span>
                      )}
                      <span style={{ color: 'var(--accent-gold)', fontFamily: 'var(--font-heading)', fontSize: '0.9rem' }}>Rs. {pkg.price}</span>
                      {pkg.matrix_variant_id && (
                        <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>#{pkg.matrix_variant_id}</span>
                      )}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 5 }}>
                    <button className="btn btn-outline btn-sm" style={{ padding: '4px 8px' }}
                      onClick={() => setPkgModal({ gameId: game.id, pkg })}>✏️</button>
                    <button className="btn btn-danger btn-sm" style={{ padding: '4px 8px' }}
                      onClick={() => deletePackage(pkg.id)}>🗑️</button>
                  </div>
                </div>
              )
            })}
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
    price: pkg?.price ?? '',
    original_price: pkg?.original_price ?? '',
    badge: pkg?.badge || '',
    supplier_sku: pkg?.supplier_sku || pkg?.sku_code || '',
    matrix_variant_id: pkg?.matrix_variant_id || '',
    matrix_player_fields: Array.isArray(pkg?.matrix_player_fields) ? pkg.matrix_player_fields.join(', ') : '',
  })
  const [showPicker, setShowPicker] = useState(false)
  const [pickerLoading, setPickerLoading] = useState(false)
  const [pickerError, setPickerError] = useState('')
  const [pickerVariants, setPickerVariants] = useState([])
  const [pickerSearch, setPickerSearch] = useState('')

  function set(key, val) { setForm(f => ({ ...f, [key]: val })) }

  async function toggleVariantPicker() {
    const next = !showPicker
    setShowPicker(next)
    if (!next || pickerVariants.length > 0) return
    setPickerLoading(true)
    setPickerError('')
    try {
      const token = localStorage.getItem('tk_admin_token')
      const res = await fetch('/api/admin/supplier-products', {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      })
      const data = await res.json()
      if (res.ok && data.success) {
        setPickerVariants(normalizeMatrixVariants(data.products || []))
      } else {
        setPickerError(data.error || `Failed to load catalog (HTTP ${res.status})`)
      }
    } catch {
      setPickerError('Network error loading Matrix catalog')
    } finally {
      setPickerLoading(false)
    }
  }

  function selectMatrixVariant(variant) {
    setForm(f => ({
      ...f,
      matrix_variant_id: variant.variant_id,
      matrix_player_fields: variant.player_fields.length > 0 ? variant.player_fields.join(', ') : f.matrix_player_fields,
    }))
    setShowPicker(false)
  }

  function handleSave() {
    const parsedFields = String(form.matrix_player_fields || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
    onSave({
      ...form,
      price: form.price === '' ? '' : Number(form.price),
      original_price: form.original_price === '' ? null : Number(form.original_price),
      matrix_variant_id: String(form.matrix_variant_id || '').trim(),
      matrix_player_fields: parsedFields,
    })
  }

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
          <label className="form-label">Original Price (NPR)</label>
          <input className="form-input" type="number" min="0" step="any" value={form.original_price} onChange={e => set('original_price', e.target.value)} placeholder="180" />
        </div>
        <div className="form-group">
          <label className="form-label">Selling Price (NPR) *</label>
          <input className="form-input" type="number" min="0" step="any" value={form.price} onChange={e => set('price', e.target.value)} placeholder="150" />
        </div>
        <div className="form-group">
          <label className="form-label">Badge (HOT, POPULAR, BEST VALUE)</label>
          <input className="form-input" value={form.badge} onChange={e => set('badge', e.target.value)} placeholder="POPULAR" />
        </div>
        <div className="form-group">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <label className="form-label" style={{ marginBottom: 0 }}>Matrix Variant ID (from GET /products)</label>
            <button type="button" className="btn btn-outline btn-sm" style={{ padding: '4px 10px', minHeight: 'auto', fontSize: '0.75rem' }} onClick={toggleVariantPicker}>
              {showPicker ? '▲ Close' : '🔍 Browse Variants'}
            </button>
          </div>
          <input className="form-input" value={form.matrix_variant_id} onChange={e => set('matrix_variant_id', e.target.value)} placeholder="e.g. var_12345" />
          {showPicker && (
            <div style={{ marginTop: 8, padding: 10, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)', background: 'rgba(255,255,255,0.03)' }}>
              <input
                className="form-input"
                style={{ marginBottom: 8, padding: '6px 10px', fontSize: '0.8rem' }}
                placeholder="Filter by product or variant..."
                value={pickerSearch}
                onChange={e => setPickerSearch(e.target.value)}
              />
              {pickerLoading ? (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>⏳ Loading Matrix variants...</div>
              ) : pickerError ? (
                <div style={{ fontSize: '0.8rem', color: '#fca5a5' }}>⚠️ {pickerError}</div>
              ) : (
                <div style={{ maxHeight: 170, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {pickerVariants
                    .filter(v => {
                      const q = pickerSearch.trim().toLowerCase()
                      if (!q) return true
                      return v.product_name.toLowerCase().includes(q) || v.variant_name.toLowerCase().includes(q) || v.variant_id.toLowerCase().includes(q)
                    })
                    .slice(0, 40)
                    .map(v => (
                      <button
                        key={v.variant_id}
                        type="button"
                        onClick={() => selectMatrixVariant(v)}
                        style={{
                          textAlign: 'left', padding: '7px 10px', borderRadius: 6,
                          border: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.2)',
                          color: 'var(--text-white)', cursor: 'pointer', fontSize: '0.78rem'
                        }}
                      >
                        <div style={{ fontWeight: 700 }}>{v.product_name} — {v.variant_name}</div>
                        <div style={{ color: 'var(--primary-cyan)', fontFamily: 'monospace', fontSize: '0.72rem' }}>
                          {v.variant_id}{v.price !== null ? ` • ${v.currency} ${v.price}` : ''}
                        </div>
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="form-group">
          <label className="form-label">Matrix Player Fields (comma-separated, optional)</label>
          <input className="form-input" value={form.matrix_player_fields} onChange={e => set('matrix_player_fields', e.target.value)} placeholder="e.g. player_id, zone_id" />
        </div>
        <div className="form-group">
          <label className="form-label">Supplier SKU Code (Legacy / Fallback)</label>
          <input className="form-input" value={form.supplier_sku} onChange={e => set('supplier_sku', e.target.value)} placeholder="FF-115" />
        </div>
        <button className="btn btn-primary" style={{ width: '100%', marginTop: 10 }} onClick={handleSave}>
          💎 Save Package
        </button>
      </div>
    </div>
  )
}
