import { Routes, Route, Link, Navigate } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext.jsx'
import { ToastProvider } from './context/ToastContext.jsx'
import { PwaProvider } from './context/PwaContext.jsx'
import HomePage from './pages/HomePage.jsx'
import AdminPage from './pages/AdminPage.jsx'
import SupportTopupPage from './pages/SupportTopupPage.jsx'
import ToastContainer from './components/ToastContainer.jsx'
import PwaInstallPrompt from './components/PwaInstallPrompt.jsx'

function NotFoundPage() {
  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'var(--bg-dark)',
      padding: '24px'
    }}>
      <div style={{
        background: 'var(--bg-card)',
        border: '1px solid var(--border-color)',
        borderRadius: 'var(--radius-lg)',
        padding: '40px 28px',
        maxWidth: 440,
        width: '100%',
        textAlign: 'center'
      }}>
        <div style={{ fontSize: '3rem', fontWeight: 900, color: 'var(--primary-cyan)', fontFamily: 'var(--font-heading)' }}>404</div>
        <h1 style={{ fontSize: '1.4rem', margin: '8px 0 10px' }}>Page Not Found</h1>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.92rem', marginBottom: 22 }}>
          The page you are looking for does not exist or may have been moved.
        </p>
        <Link to="/" className="btn btn-primary" style={{ display: 'inline-block', textDecoration: 'none' }}>
          ← Back to Home
        </Link>
      </div>
    </div>
  )
}

function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <PwaProvider>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/support-topup" element={<SupportTopupPage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="/admin/*" element={<AdminPage />} />
            <Route path="/admin.html" element={<Navigate to="/admin" replace />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
          <PwaInstallPrompt />
          <ToastContainer />
        </PwaProvider>
      </ToastProvider>
    </AuthProvider>
  )
}

export default App
