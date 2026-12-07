import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'

// Admin sections
import AdminOrders from './admin/AdminOrders.jsx'
import AdminPayments from './admin/AdminPayments.jsx'
import AdminGames from './admin/AdminGames.jsx'
import AdminUsers from './admin/AdminUsers.jsx'
import AdminSettings from './admin/AdminSettings.jsx'
import AdminDashboard from './admin/AdminDashboard.jsx'

const NAV_ITEMS = [
  { id: 'dashboard', label: '📊 Dashboard', icon: '📊' },
  { id: 'payments', label: '💳 Payments', icon: '💳' },
  { id: 'orders', label: '📦 Orders', icon: '📦' },
  { id: 'games', label: '🎮 Games', icon: '🎮' },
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
  const navigate = useNavigate()

  useEffect(() => {
    const adminAuth = sessionStorage.getItem('admin_auth')
    const token = localStorage.getItem('tk_admin_token')
    if (adminAuth === 'true' && token) {
      setAdminUser({ name: 'Admin' })
    }
    setAuthChecked(true)
  }, [])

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

  if (!adminUser) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-dark)' }}>
        <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-lg)', padding: '40px', width: '100%', maxWidth: 380 }}>
          <div style={{ textAlign: 'center', marginBottom: 25 }}>
            <div style={{ fontSize: '2.5rem', marginBottom: 10 }}>🛡️</div>
            <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.8rem', fontWeight: 800 }}>Admin Access</h1>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginTop: 5 }}>THAKURI TOPUP CENTER100</p>
          </div>
          <form onSubmit={handleAdminLogin}>
            <div className="form-group">
              <label className="form-label">Admin PIN</label>
              <input className="form-input" type="password" placeholder="Enter Admin PIN"
                value={pinInput} onChange={e => { setPinInput(e.target.value); setPinError('') }} required />
            </div>
            {pinError && <p style={{ color: 'var(--accent-red)', fontSize: '0.85rem', marginBottom: 10 }}>{pinError}</p>}
            <button className="btn btn-primary" style={{ width: '100%' }} type="submit" disabled={submitting}>
              {submitting ? 'Verifying...' : '🔑 Access Admin Panel'}
            </button>
          </form>
          <div style={{ textAlign: 'center', marginTop: 15 }}>
            <a href="/" style={{ color: 'var(--text-muted)', fontSize: '0.85rem', textDecoration: 'none' }}>← Back to Home</a>
          </div>
        </div>
      </div>
    )
  }

  const renderSection = () => {
    switch (activeSection) {
      case 'dashboard': return <AdminDashboard />
      case 'payments': return <AdminPayments />
      case 'orders': return <AdminOrders />
      case 'games': return <AdminGames />
      case 'users': return <AdminUsers />
      case 'settings': return <AdminSettings />
      default: return <AdminDashboard />
    }
  }

  return (
    <div className="admin-layout">
      {/* Sidebar */}
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <img src="/assets/logo.svg" alt="Logo" onError={e => e.target.style.display='none'} />
          <div>
            <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '0.95rem', color: 'var(--primary-cyan)' }}>
              THAKURI TOPUP
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>Admin Panel</div>
          </div>
        </div>

        <ul className="admin-nav">
          {NAV_ITEMS.map(item => (
            <li key={item.id} className={`admin-nav-item ${activeSection === item.id ? 'active' : ''}`}>
              <button onClick={() => setActiveSection(item.id)}>{item.label}</button>
            </li>
          ))}

          <li style={{ marginTop: 'auto', borderTop: '1px solid var(--border-color)', paddingTop: 10 }}>
            <div style={{ padding: '10px 16px', fontSize: '0.82rem', color: 'var(--text-dim)' }}>
              Logged in as <strong style={{ color: 'var(--text-muted)' }}>{adminUser.name || 'Admin'}</strong>
            </div>
          </li>
          <li className="admin-nav-item">
            <button onClick={() => { sessionStorage.removeItem('admin_auth'); localStorage.removeItem('tk_admin_token'); navigate('/') }}>
              🚪 Exit Admin
            </button>
          </li>
        </ul>
      </aside>

      {/* Main Content */}
      <main className="admin-content">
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
          <button
            type="button"
            className="admin-mobile-tab"
            onClick={() => { sessionStorage.removeItem('admin_auth'); localStorage.removeItem('tk_admin_token'); navigate('/') }}
          >
            🚪 Exit
          </button>
        </div>
        {renderSection()}
      </main>
    </div>
  )
}
