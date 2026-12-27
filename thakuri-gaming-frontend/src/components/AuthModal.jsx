import { useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useToast } from '../context/ToastContext.jsx'

export default function AuthModal({ mode: initialMode, onClose, onSuccess }) {
  const [mode, setMode] = useState(initialMode)
  const [loading, setLoading] = useState(false)
  const { login, register } = useAuth()
  const { showToast } = useToast()

  // Login form
  const [loginEmail, setLoginEmail] = useState('')
  const [loginPass, setLoginPass] = useState('')

  // Register form
  const [regName, setRegName] = useState('')
  const [regEmail, setRegEmail] = useState('')
  const [regPhone, setRegPhone] = useState('')
  const [regPass, setRegPass] = useState('')
  const [regPass2, setRegPass2] = useState('')

  async function handleLogin(e) {
    e.preventDefault()
    setLoading(true)
    const data = await login(loginEmail, loginPass)
    setLoading(false)
    if (data.success) {
      showToast(`Welcome back, ${data.user.name}!`, 'success')
      onSuccess?.(data.user)
      onClose()
    } else {
      showToast(data.error || 'Login failed', 'error')
    }
  }

  async function handleRegister(e) {
    e.preventDefault()
    if (regPass !== regPass2) {
      showToast('Passwords do not match!', 'error')
      return
    }
    setLoading(true)
    const data = await register(regName, regEmail, regPhone, regPass)
    setLoading(false)
    if (data.success) {
      showToast('Account created! Welcome 🎮', 'success')
      onSuccess?.(data.user)
      onClose()
    } else {
      showToast(data.error || 'Registration failed', 'error')
    }
  }

  return (
    <div className="modal-overlay active" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" role="dialog" aria-modal="true" style={{ maxWidth: 420 }}>
        <button type="button" className="modal-close" aria-label="Close modal" onClick={onClose}>&times;</button>

        {/* Tabs */}
        <div className="auth-tabs-row">
          {['login', 'register'].map(m => (
            <button
              type="button"
              key={m}
              className={`btn btn-sm ${mode === m ? 'btn-primary' : 'btn-outline'}`}
              style={{ flex: 1 }}
              onClick={() => setMode(m)}
            >
              {m === 'login' ? '🔑 Login' : '📝 Register'}
            </button>
          ))}
        </div>

        {mode === 'login' ? (
          <form onSubmit={handleLogin}>
            <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.5rem', marginBottom: 20 }}>
              Welcome Back 👋
            </h2>
            <div className="form-group">
              <label className="form-label">Email Address</label>
              <input className="form-input" type="email" placeholder="your@email.com"
                value={loginEmail} onChange={e => setLoginEmail(e.target.value)} required />
            </div>
            <div className="form-group">
              <label className="form-label">Password</label>
              <input className="form-input" type="password" placeholder="••••••••"
                value={loginPass} onChange={e => setLoginPass(e.target.value)} required />
            </div>
            <button className="btn btn-primary" style={{ width: '100%', marginTop: 10 }} disabled={loading}>
              {loading ? '⏳ Logging in...' : '🔑 Login'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleRegister}>
            <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.5rem', marginBottom: 20 }}>
              Create Account 🎮
            </h2>
            <div className="form-group">
              <label className="form-label">Full Name</label>
              <input className="form-input" type="text" placeholder="Ramesh Thakuri"
                value={regName} onChange={e => setRegName(e.target.value)} required />
            </div>
            <div className="form-group">
              <label className="form-label">Email Address</label>
              <input className="form-input" type="email" placeholder="your@email.com"
                value={regEmail} onChange={e => setRegEmail(e.target.value)} required />
            </div>
            <div className="form-group">
              <label className="form-label">Phone (Optional)</label>
              <input className="form-input" type="tel" placeholder="98XXXXXXXX"
                value={regPhone} onChange={e => setRegPhone(e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label">Password</label>
              <input className="form-input" type="password" placeholder="Min 6 characters"
                value={regPass} onChange={e => setRegPass(e.target.value)} required />
            </div>
            <div className="form-group">
              <label className="form-label">Confirm Password</label>
              <input className="form-input" type="password" placeholder="••••••••"
                value={regPass2} onChange={e => setRegPass2(e.target.value)} required />
            </div>
            <button className="btn btn-primary" style={{ width: '100%', marginTop: 10 }} disabled={loading}>
              {loading ? '⏳ Creating...' : '📝 Create Account'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
