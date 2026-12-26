import { useState, useEffect } from 'react'
import { useToast } from '../../context/ToastContext.jsx'
import { formatNepalDate } from '../../utils/dateFormat.js'

export default function AdminUsers() {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const { showToast } = useToast()
  const token = localStorage.getItem('tk_admin_token')
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }

  useEffect(() => { fetchUsers() }, [])

  async function fetchUsers() {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/users', { headers })
      const data = await res.json()
      if (data.success) setUsers(data.users || [])
    } catch {}
    setLoading(false)
  }

  async function updateUserStatus(userId, status) {
    try {
      const res = await fetch(`/api/admin/users/${userId}/status`, {
        method: 'PUT', headers, body: JSON.stringify({ status })
      })
      const data = await res.json()
      if (data.success) { showToast('User updated!', 'success'); fetchUsers() }
      else showToast(data.error || 'Failed', 'error')
    } catch { showToast('Network error', 'error') }
  }

  async function addWalletBalance(userId, amount) {
    const val = prompt(`Add wallet balance for user (current operation)?`, '100')
    if (!val) return
    try {
      const res = await fetch(`/api/admin/users/${userId}/wallet`, {
        method: 'POST', headers, body: JSON.stringify({ amount: Number(val) })
      })
      const data = await res.json()
      if (data.success) { showToast(`Added Rs. ${val} to wallet!`, 'success'); fetchUsers() }
      else showToast(data.error || 'Failed', 'error')
    } catch { showToast('Network error', 'error') }
  }

  return (
    <div>
      <div className="admin-header">
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '2rem', fontWeight: 800 }}>👥 Users</h1>
          <p style={{ color: 'var(--text-muted)', marginTop: 4 }}>Manage registered users</p>
        </div>
        <button className="btn btn-outline btn-sm" onClick={fetchUsers}>🔄 Refresh</button>
      </div>

      <div className="admin-card">
        {loading ? (
          <div className="loading-spinner"><div className="spinner"></div> Loading users...</div>
        ) : (
          <div className="table-responsive">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>Wallet Balance</th>
                  <th>Status</th>
                  <th>Joined</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.length === 0 ? (
                  <tr><td colSpan="8" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 30 }}>No users yet.</td></tr>
                ) : users.map(u => (
                  <tr key={u.id}>
                    <td style={{ color: 'var(--text-dim)', fontFamily: 'monospace' }}>#{u.id}</td>
                    <td style={{ fontWeight: 600 }}>{u.name}</td>
                    <td style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{u.email}</td>
                    <td style={{ color: 'var(--text-muted)' }}>{u.phone || '—'}</td>
                    <td style={{ color: 'var(--accent-gold)', fontWeight: 700 }}>Rs. {u.wallet_balance || 0}</td>
                    <td><span className={`status-badge ${u.status === 'active' ? 'status-completed' : 'status-cancelled'}`}>{u.status}</span></td>
                    <td style={{ color: 'var(--text-dim)', fontSize: '0.8rem' }}>
                      {formatNepalDate(u.created_at)}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 5 }}>
                        <button className="btn btn-outline btn-sm" onClick={() => addWalletBalance(u.id)}>💰 Wallet</button>
                        {u.status === 'active' ? (
                          <button className="btn btn-danger btn-sm" onClick={() => updateUserStatus(u.id, 'banned')}>🚫 Ban</button>
                        ) : (
                          <button className="btn btn-success btn-sm" onClick={() => updateUserStatus(u.id, 'active')}>✅ Activate</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
