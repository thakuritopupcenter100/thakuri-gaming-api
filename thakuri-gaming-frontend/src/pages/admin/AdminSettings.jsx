import { useState, useEffect } from 'react'
import { useToast } from '../../context/ToastContext.jsx'

export default function AdminSettings() {
  const [settings, setSettings] = useState(null)
  const [paymentAccounts, setPaymentAccounts] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const { showToast } = useToast()
  const token = localStorage.getItem('tk_admin_token')
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }

  useEffect(() => { fetchData() }, [])

  async function fetchData() {
    setLoading(true)
    try {
      const [settingsRes, paRes] = await Promise.all([
        fetch('/api/admin/settings', { headers }),
        fetch('/api/admin/payment-accounts', { headers })
      ])
      const settingsData = await settingsRes.json()
      const paData = await paRes.json()
      if (settingsData.success) setSettings(settingsData.settings || {})
      if (paData.success) setPaymentAccounts(paData.accounts || [])
    } catch {}
    setLoading(false)
  }

  async function saveSettings() {
    setSaving(true)
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT', headers, body: JSON.stringify(settings)
      })
      const data = await res.json()
      if (data.success) showToast('Settings saved!', 'success')
      else showToast(data.error || 'Failed', 'error')
    } catch { showToast('Network error', 'error') }
    setSaving(false)
  }

  async function savePaymentAccount(account) {
    try {
      const res = await fetch(`/api/admin/payment-accounts/${encodeURIComponent(account.id)}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(account)
      })
      const data = await res.json()
      if (data.success) { showToast('Payment account saved!', 'success'); fetchData() }
      else showToast(data.error || 'Failed', 'error')
    } catch { showToast('Network error', 'error') }
  }

  async function uploadPaymentQr(accountId, file) {
    if (!file) return
    const formData = new FormData()
    formData.append('qr', file)
    try {
      const res = await fetch(`/api/admin/payment-accounts/${encodeURIComponent(accountId)}/qr`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData
      })
      const data = await res.json()
      if (data.success) {
        showToast('QR code uploaded!', 'success')
        fetchData()
      } else {
        showToast(data.error || 'QR upload failed', 'error')
      }
    } catch {
      showToast('Network error uploading QR', 'error')
    }
  }

  if (loading) return <div className="loading-spinner"><div className="spinner"></div> Loading settings...</div>

  return (
    <div>
      <div className="admin-header">
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '2rem', fontWeight: 800 }}>⚙️ Settings</h1>
          <p style={{ color: 'var(--text-muted)', marginTop: 4 }}>Platform configuration</p>
        </div>
      </div>

      {/* General Settings */}
      <div className="admin-card">
        <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.2rem', fontWeight: 800, marginBottom: 20 }}>
          🔧 General Settings
        </h3>
        {settings && (
          <>
            <div className="form-group">
              <label className="form-label">Platform Name</label>
              <input className="form-input" value={settings.platform_name || ''} 
                onChange={e => setSettings(s => ({ ...s, platform_name: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label">Support WhatsApp Number</label>
              <input className="form-input" value={settings.whatsapp_number || ''} 
                onChange={e => setSettings(s => ({ ...s, whatsapp_number: e.target.value }))} />
            </div>
            <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <input type="checkbox" id="auto-dispatch" 
                checked={settings.auto_dispatch === 1}
                onChange={e => setSettings(s => ({ ...s, auto_dispatch: e.target.checked ? 1 : 0 }))}
                style={{ width: 18, height: 18, cursor: 'pointer' }} />
              <label htmlFor="auto-dispatch" style={{ cursor: 'pointer', fontWeight: 600 }}>
                Auto-dispatch orders to Supplier API
              </label>
            </div>
            <div className="form-group">
              <label className="form-label">Supplier API Key</label>
              <input className="form-input" type="password" value={settings.supplier_api_key || ''}
                onChange={e => setSettings(s => ({ ...s, supplier_api_key: e.target.value }))}
                placeholder="Enter API key..." />
            </div>
            <div className="form-group">
              <label className="form-label">Supplier API URL</label>
              <input className="form-input" value={settings.supplier_api_url || ''}
                onChange={e => setSettings(s => ({ ...s, supplier_api_url: e.target.value }))}
                placeholder="https://api.supplier.com" />
            </div>
            <button className="btn btn-primary" onClick={saveSettings} disabled={saving}>
              {saving ? '⏳ Saving...' : '💾 Save Settings'}
            </button>
          </>
        )}
      </div>

      {/* Payment Accounts */}
      <div className="admin-card">
        <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.2rem', fontWeight: 800, marginBottom: 20 }}>
          💳 Payment Accounts & QR Codes
        </h3>
        {paymentAccounts
          .filter(acc => acc.id !== 'wallet')
          .map(acc => (
            <PaymentAccountForm
              key={acc.id}
              account={acc}
              onSave={savePaymentAccount}
              onUploadQr={uploadPaymentQr}
            />
          ))}
        {[
          { id: 'khalti', title: 'Khalti' },
          { id: 'bank_transfer', title: 'NIMB Bank' },
          { id: 'esewa', title: 'eSewa' },
        ]
          .filter(def => !paymentAccounts.find(a => a.id === def.id))
          .map(def => (
            <PaymentAccountForm
              key={def.id}
              account={{ id: def.id, title: def.title, account_number: '', account_name: '', qr_image: '', instructions: '' }}
              onSave={savePaymentAccount}
              onUploadQr={uploadPaymentQr}
            />
          ))}
      </div>
    </div>
  )
}

function PaymentAccountForm({ account, onSave, onUploadQr }) {
  const [form, setForm] = useState({ ...account })
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    setForm({ ...account })
  }, [account])

  function set(key, val) { setForm(f => ({ ...f, [key]: val })) }

  async function handleQrFileChange(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    await onUploadQr(form.id, file)
    setUploading(false)
    e.target.value = ''
  }

  const icon = form.id === 'esewa' ? '🟢' : form.id === 'khalti' ? '🟣' : '🔵'

  return (
    <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: '16px', marginBottom: 14 }}>
      <h4 style={{ marginBottom: 12, color: 'var(--primary-cyan)' }}>
        {icon} {form.title || form.id}
      </h4>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
        <div>
          <label className="form-label">Account Number / ID</label>
          <input className="form-input" value={form.account_number || ''} onChange={e => set('account_number', e.target.value)} placeholder="Phone number or Bank A/C" />
        </div>
        <div>
          <label className="form-label">Account Name</label>
          <input className="form-input" value={form.account_name || ''} onChange={e => set('account_name', e.target.value)} placeholder="Account holder name" />
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 14, alignItems: 'center', marginBottom: 10 }}>
        <div>
          <label className="form-label">Upload Payment QR Image</label>
          <input className="form-input" type="file" accept="image/*" disabled={uploading} onChange={handleQrFileChange} style={{ cursor: 'pointer' }} />
          {uploading && <small style={{ color: 'var(--text-muted)' }}>Uploading QR...</small>}
        </div>
        {form.qr_image && (
          <div style={{ background: '#fff', padding: 6, borderRadius: 8 }}>
            <img src={form.qr_image} alt={`${form.id} QR`} style={{ width: 84, height: 84, objectFit: 'contain', display: 'block' }} />
          </div>
        )}
      </div>

      <div className="form-group" style={{ marginBottom: 10 }}>
        <label className="form-label">Payment Instructions (Optional)</label>
        <input className="form-input" value={form.instructions || ''} onChange={e => set('instructions', e.target.value)} placeholder="Instructions shown under QR" />
      </div>

      <button className="btn btn-outline btn-sm" onClick={() => onSave(form)}>💾 Save Account Details</button>
    </div>
  )
}
