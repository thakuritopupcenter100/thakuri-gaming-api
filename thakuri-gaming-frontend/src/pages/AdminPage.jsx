import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../context/ToastContext.jsx'
import { usePwa } from '../context/PwaContext.jsx'

// Admin sections
import AdminOrders from './admin/AdminOrders.jsx'
import AdminPayments from './admin/AdminPayments.jsx'
import AdminGames from './admin/AdminGames.jsx'
import AdminSupportPackages from './admin/AdminSupportPackages.jsx'
import AdminUsers from './admin/AdminUsers.jsx'
import AdminSettings from './admin/AdminSettings.jsx'
import AdminDashboard from './admin/AdminDashboard.jsx'
import AdminWebsiteEditor from './admin/AdminWebsiteEditor.jsx'

const NAV_ITEMS = [
  { id: 'dashboard', label: '📊 Dashboard', icon: '📊' },
  { id: 'payments', label: '💳 Payments', icon: '💳' },
  { id: 'orders', label: '📦 Orders', icon: '📦' },
  { id: 'games', label: '🎮 Games', icon: '🎮' },
  { id: 'support-packages', label: '💬 Support Packages', icon: '💬' },
  { id: 'users', label: '👥 Users', icon: '👥' },
  { id: 'settings', label: '⚙️ Settings', icon: '⚙️' },
]

export default function AdminPage() {
  const [activeSection, setActiveSection] = useState('dashboard')
  const [adminUser, setAdminUser] = useState(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [pinInput, setPinInput] = useState('')
  const [pinError, setPinError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [ordersPaused, setOrdersPaused] = useState(false)
  const [pauseLoading, setPauseLoading] = useState(false)
  const [editorToken, setEditorToken] = useState('')
  const [showEditorPrompt, setShowEditorPrompt] = useState(false)
  const [editorPassword, setEditorPassword] = useState('')
  const [editorPasswordError, setEditorPasswordError] = useState('')
  const [editorUnlocking, setEditorUnlocking] = useState(false)
  const navigate = useNavigate()
  const { showToast } = useToast()
  const pwa = usePwa()

  const fetchServiceStatus = useCallback(async () => {
    const token = localStorage.getItem('tk_admin_token')
    if (!token) return
    try {
      const res = await fetch('/api/admin/service-status', {
        headers: { Authorization: `Bearer ${token}` }
      })
      if (res.status === 401) {
        sessionStorage.removeItem('admin_auth')
        localStorage.removeItem('tk_admin_token')
        setAdminUser(null)
        return
      }
      const data = await res.json()
      if (data.success) setOrdersPaused(Boolean(data.orders_paused))
    } catch {}
  }, [])

  useEffect(() => {
    const adminAuth = sessionStorage.getItem('admin_auth')
    const token = localStorage.getItem('tk_admin_token')
    if (adminAuth === 'true' && token) {
      setAdminUser({ name: 'Admin' })
    }
    setAuthChecked(true)
  }, [])

  useEffect(() => {
    if (adminUser) fetchServiceStatus()
  }, [adminUser, fetchServiceStatus])

  async function handleToggleAllGames() {
    if (pauseLoading) return
    const token = localStorage.getItem('tk_admin_token')
    if (!token) {
      showToast('Admin login required', 'error')
      return
    }
    setPauseLoading(true)
    try {
      const res = await fetch('/api/admin/toggle-games-pause', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }
      })
      if (res.status === 401) {
        sessionStorage.removeItem('admin_auth')
        localStorage.removeItem('tk_admin_token')
        setAdminUser(null)
        showToast('Session expired. Please login again.', 'error')
        return
      }
      const data = await res.json()
      if (res.ok && data.success) {
        setOrdersPaused(Boolean(data.orders_paused))
        showToast(data.message || (data.orders_paused ? 'All games paused!' : 'All games resumed!'), data.orders_paused ? 'warning' : 'success')
      } else {
        showToast(data.error || 'Failed to toggle games status', 'error')
      }
    } catch {
      showToast('Network error', 'error')
    } finally {
      setPauseLoading(false)
    }
  }

  function handleOpenWebsiteEditor() {
    if (activeSection === 'website-editor') {
      setEditorToken('')
      setActiveSection('dashboard')
      return
    }
    setEditorPassword('')
    setEditorPasswordError('')
    setShowEditorPrompt(true)
  }

  async function handleUnlockWebsiteEditor(e) {
    e.preventDefault()
    if (editorUnlocking) return
    const token = localStorage.getItem('tk_admin_token')
    if (!token) {
      showToast('Admin login required', 'error')
      setShowEditorPrompt(false)
      setAdminUser(null)
      return
    }
    setEditorUnlocking(true)
    setEditorPasswordError('')
    try {
      const res = await fetch('/api/admin/website-editor/unlock', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ password: editorPassword })
      })
      if (res.status === 401 && !res.headers.get('content-type')?.includes('application/json')) {
        setEditorPasswordError('Incorrect password')
        return
      }
      const data = await res.json()
      if (res.ok && data.success && data.editor_token) {
        setEditorToken(data.editor_token)
        setEditorPassword('')
        setShowEditorPrompt(false)
        setActiveSection('website-editor')
      } else if (res.status === 401 && data.error && data.error !== 'Incorrect password') {
        sessionStorage.removeItem('admin_auth')
        localStorage.removeItem('tk_admin_token')
        setShowEditorPrompt(false)
        setAdminUser(null)
        showToast('Session expired. Please login again.', 'error')
      } else {
        setEditorPasswordError(data.error || 'Incorrect password')
      }
    } catch {
      setEditorPasswordError('Could not connect to server')
    } finally {
      setEditorUnlocking(false)
    }
  }

  async function handleAdminLogin(e) {
    e.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setPinError('')
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput })
      })
      const data = await res.json()
      if (res.ok && data.success && data.token) {
        sessionStorage.setItem('admin_auth', 'true')
        localStorage.setItem('tk_admin_token', data.token)
        setPinInput('')
        setAdminUser(data.admin || { name: 'Admin' })
      } else {
        setPinError(data.error || 'Invalid PIN')
      }
    } catch {
      setPinError('Could not connect to server')
    } finally {
      setSubmitting(false)
    }
  }

  if (!authChecked) {
    return <div className="loading-spinner"><div className="spinner"></div> Loading...</div>
  }

  const renderAdminInstallGuide = () => {
    if (!pwa?.showGuide) return null
    return (
      <div className="modal-overlay active" onClick={() => pwa.setShowGuide(false)}>
        <div className="modal-box pwa-guide-modal" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="modal-close"
            aria-label="Close install guide"
            onClick={() => pwa.setShowGuide(false)}
          >
            ✕
          </button>

          <div className="pwa-guide-header">
            <img
              src="/icons/admin-pwa-192x192.png"
              alt="THAKURI GAMING STORE Admin"
              className="pwa-guide-icon"
            />
            <h3>Install THAKURI GAMING STORE Admin</h3>
            <p>
              {pwa.canNativeInstall
                ? 'Install the Admin Panel as a standalone app.'
                : pwa.isStandalone
                  ? 'If you opened this inside the Customer Store app, open /admin in your browser to install the separate Admin app:'
                  : 'Automatic install prompt is not available in this browser. Follow these manual steps:'}
            </p>
          </div>

          {pwa.isIos ? (
            <ol className="pwa-guide-steps">
              <li>
                Open <strong>/admin</strong> in Safari and tap the <strong>Share (⎙)</strong> button.
              </li>
              <li>
                Scroll down and tap <strong>&quot;Add to Home Screen&quot;</strong>.
              </li>
              <li>
                Confirm <strong>THAKURI GAMING STORE Admin</strong> and tap <strong>&quot;Add&quot;</strong>.
              </li>
            </ol>
          ) : (
            <ol className="pwa-guide-steps">
              <li>
                <strong>Desktop (Chrome / Edge):</strong> Click the <strong>Install icon (⊕)</strong> in the address bar, or open <strong>⋮ Menu → Cast, save, and share → Install THAKURI GAMING STORE Admin</strong>.
              </li>
              <li>
                <strong>Android (Chrome / Edge):</strong> Tap the <strong>⋮ Menu</strong> in the top-right corner and choose <strong>&quot;Install app&quot;</strong> or <strong>&quot;Add to Home screen&quot;</strong>.
              </li>
              <li>
                <strong>Safari (Mac) / Other browsers:</strong> Use <strong>File → Add to Dock…</strong> in Safari, or open this link in Chrome/Edge to install as an app.
              </li>
            </ol>
          )}

          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%', marginTop: 16 }}
            onClick={() => pwa.setShowGuide(false)}
          >
            Got it
          </button>
        </div>
      </div>
    )
  }

  if (!adminUser) {
    return (
      <div className="admin-login-screen">
        <div className="admin-login-card">
          <div style={{ textAlign: 'center', marginBottom: 25 }}>
            <img
              src="/icons/admin-pwa-192x192.png"
              alt="THAKURI GAMING STORE Admin"
              style={{ width: 72, height: 72, borderRadius: 16, marginBottom: 12, border: '1px solid var(--border-color)' }}
            />
            <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.7rem', fontWeight: 800 }}>Admin Access</h1>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', marginTop: 5 }}>THAKURI GAMING STORE Admin</p>
          </div>
          <form onSubmit={handleAdminLogin}>
            <div className="form-group">
              <label className="form-label">Admin PIN</label>
              <input className="form-input" type="password" inputMode="numeric" placeholder="Enter Admin PIN"
                value={pinInput} onChange={e => { setPinInput(e.target.value); setPinError('') }} required />
            </div>
            {pinError && <p style={{ color: 'var(--accent-red)', fontSize: '0.85rem', marginBottom: 10 }}>{pinError}</p>}
            <button className="btn btn-primary" style={{ width: '100%' }} type="submit" disabled={submitting}>
              {submitting ? 'Verifying...' : '🔑 Access Admin Panel'}
            </button>
          </form>
          <button
            type="button"
            className={`btn ${pwa?.canNativeInstall ? 'btn-primary' : 'btn-outline'}`}
            style={
              pwa?.canNativeInstall
                ? { width: '100%', marginTop: 12 }
                : { width: '100%', marginTop: 12, borderColor: 'var(--primary-cyan)', color: 'var(--primary-cyan)' }
            }
            onClick={() => pwa?.triggerInstall()}
          >
            📲 Install Admin App
          </button>
          <p style={{ color: 'var(--text-dim)', fontSize: '0.76rem', textAlign: 'center', marginTop: 8 }}>
            {pwa?.canNativeInstall
              ? 'Chrome/Edge install ready — PIN is not required to install, only to open Admin.'
              : 'PIN is not required to install. PIN is required to access Admin Panel.'}
          </p>
          <div style={{ textAlign: 'center', marginTop: 15 }}>
            <a href="/" className="admin-back-link">← Back to Store</a>
          </div>
        </div>
        {renderAdminInstallGuide()}
      </div>
    )
  }

  const renderSection = () => {
    switch (activeSection) {
      case 'dashboard': return <AdminDashboard />
      case 'payments': return <AdminPayments />
      case 'orders': return <AdminOrders />
      case 'games': return <AdminGames />
      case 'support-packages': return <AdminSupportPackages />
      case 'users': return <AdminUsers />
      case 'settings': return <AdminSettings />
      case 'website-editor':
        return (
          <AdminWebsiteEditor
            editorToken={editorToken}
            onEditorLocked={() => {
              setEditorToken('')
              setActiveSection('dashboard')
              setEditorPassword('')
              setEditorPasswordError('')
              setShowEditorPrompt(true)
            }}
            onAuthExpired={() => {
              sessionStorage.removeItem('admin_auth')
              localStorage.removeItem('tk_admin_token')
              setEditorToken('')
              setAdminUser(null)
              showToast('Session expired. Please login again.', 'error')
            }}
            onClose={() => {
              setEditorToken('')
              setActiveSection('dashboard')
            }}
          />
        )
      default: return <AdminDashboard />
    }
  }

  return (
    <div className="admin-layout">
      {/* Sidebar */}
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <img src="/icons/admin-pwa-192x192.png" alt="THAKURI GAMING STORE Admin" style={{ borderRadius: 8 }} onError={e => e.target.style.display='none'} />
          <div>
            <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '0.92rem', color: 'var(--primary-cyan)' }}>
              THAKURI GAMING STORE
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontWeight: 700 }}>Admin App</div>
          </div>
        </div>

        <ul className="admin-nav">
          {NAV_ITEMS.map(item => (
            <li key={item.id} className={`admin-nav-item ${activeSection === item.id ? 'active' : ''}`}>
              <button onClick={() => setActiveSection(item.id)}>{item.label}</button>
            </li>
          ))}

          <li className="admin-nav-item">
            <button onClick={() => pwa?.triggerInstall()} style={{ color: 'var(--primary-cyan)' }}>
              📲 Install Admin App
            </button>
          </li>

          <li style={{ marginTop: 'auto', borderTop: '1px solid var(--border-color)', paddingTop: 10 }}>
            <div style={{ padding: '10px 16px', fontSize: '0.82rem', color: 'var(--text-dim)' }}>
              Logged in as <strong style={{ color: 'var(--text-muted)' }}>{adminUser.name || 'Admin'}</strong>
            </div>
          </li>
          <li className="admin-nav-item">
            <button onClick={() => { sessionStorage.removeItem('admin_auth'); localStorage.removeItem('tk_admin_token'); window.location.href = '/' }}>
              🚪 Exit Admin
            </button>
          </li>
        </ul>
      </aside>

      {/* Main Content */}
      <main className="admin-content">
        <div className="admin-mobile-header">
          <div className="admin-mobile-brand">
            <img src="/icons/admin-pwa-192x192.png" alt="THAKURI GAMING STORE Admin" onError={e => e.target.style.display='none'} />
            <div className="admin-mobile-brand-text">
              <strong>THAKURI GAMING STORE</strong>
              <span>Admin Panel</span>
            </div>
          </div>
          <div className="admin-mobile-header-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ minHeight: 36, padding: '6px 10px', fontSize: '0.76rem' }}
              onClick={() => pwa?.triggerInstall()}
            >
              📲 Install
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ minHeight: 36, padding: '6px 10px', fontSize: '0.76rem' }}
              onClick={() => { sessionStorage.removeItem('admin_auth'); localStorage.removeItem('tk_admin_token'); window.location.href = '/' }}
            >
              🚪 Exit
            </button>
          </div>
        </div>

        <div className="admin-mobile-bar">
          {NAV_ITEMS.map(item => (
            <button
              key={item.id}
              type="button"
              className={`admin-mobile-tab ${activeSection === item.id ? 'active' : ''}`}
              onClick={() => setActiveSection(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="admin-top-bar">
          <div className="admin-top-status-group">
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: ordersPaused ? '#fca5a5' : 'var(--accent-green)', paddingTop: 4 }}>
              {ordersPaused ? '⏸ Service Temporarily Paused — All new orders stopped' : '● All Games Accepting Orders'}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm admin-install-top-btn"
              onClick={() => pwa?.triggerInstall()}
            >
              📲 Install Admin App
            </button>
          </div>
          <div className="admin-top-actions">
            <div className="admin-editor-action">
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${activeSection === 'website-editor' ? 'btn-primary' : 'btn-outline'}`}
                  style={{ fontSize: '0.75rem', padding: '6px 10px', minHeight: 36 }}
                  onClick={handleOpenWebsiteEditor}
                >
                  ⚙ WEBSITE EDITOR
                </button>
              </div>
              <div className="admin-editor-note">
                <div>अनावश्यक रूपमा क्लिक नगर्नुहोस्।</div>
                <div>Do not click unless necessary.</div>
              </div>
            </div>
            <button
              type="button"
              className={`btn btn-sm ${ordersPaused ? 'btn-primary' : 'btn-danger'}`}
              style={{ minHeight: 38 }}
              onClick={handleToggleAllGames}
              disabled={pauseLoading}
            >
              {pauseLoading ? '⏳ Updating...' : ordersPaused ? '▶ RESUME ALL GAMES' : '⏸ PAUSE ALL GAMES'}
            </button>
          </div>
        </div>
        {renderSection()}
      </main>
      {renderAdminInstallGuide()}

      {showEditorPrompt && (
        <div
          className="we-notice-popup-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Website Editor Password"
          onClick={() => !editorUnlocking && setShowEditorPrompt(false)}
        >
          <div className="we-notice-popup-card" style={{ maxWidth: 400 }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.15rem', fontWeight: 800, color: 'var(--primary-cyan)', margin: 0 }}>
                🔒 Website Editor Password
              </h3>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ minHeight: 'auto', padding: '4px 10px' }}
                disabled={editorUnlocking}
                onClick={() => setShowEditorPrompt(false)}
              >
                ✕
              </button>
            </div>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem', marginBottom: 14 }}>
              Enter the Website Editor password to continue.
            </p>
            <form onSubmit={handleUnlockWebsiteEditor}>
              <div className="form-group" style={{ marginBottom: 12 }}>
                <label className="form-label" htmlFor="we-password-input">Password</label>
                <input
                  id="we-password-input"
                  type="password"
                  className="form-input"
                  placeholder="Enter Website Editor password"
                  value={editorPassword}
                  onChange={e => { setEditorPassword(e.target.value); setEditorPasswordError('') }}
                  autoFocus
                  required
                />
              </div>
              {editorPasswordError && (
                <p style={{ color: '#fca5a5', fontSize: '0.85rem', fontWeight: 700, marginBottom: 12 }}>
                  {editorPasswordError}
                </p>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={editorUnlocking}
                  onClick={() => setShowEditorPrompt(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={editorUnlocking}>
                  {editorUnlocking ? 'Verifying...' : '🔓 Unlock Editor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
