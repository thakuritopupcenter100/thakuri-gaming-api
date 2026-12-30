import { useState, useEffect, useCallback } from 'react'
import { useToast } from '../../context/ToastContext.jsx'
import CustomerSitePreview from '../../components/CustomerSitePreview.jsx'
import {
  DEFAULT_SITE_DESIGN,
  COLOR_PRESETS,
  DESIGN_PRESETS,
  mergeSiteDesign,
} from '../../utils/siteDesign.js'
import { formatNepalDateTime } from '../../utils/dateFormat.js'

const TABS = [
  { id: 'banner', label: '🖼️ Banner' },
  { id: 'logo', label: '🏷️ Logo' },
  { id: 'text', label: '🔤 Text / Letter' },
  { id: 'fontsize', label: '📏 Font Size' },
  { id: 'colour', label: '🎨 Colour' },
  { id: 'background', label: '🌄 Background' },
  { id: 'design', label: '✨ Design' },
  { id: 'offer', label: '🎁 Offer' },
  { id: 'notice', label: '📢 Notice' },
]

function ColorField({ label, value, onChange }) {
  return (
    <div className="we-field">
      <label className="form-label">{label}</label>
      <div className="we-color-row">
        <input
          type="color"
          className="we-color-picker"
          value={/^#([0-9a-fA-F]{6})$/.test(value || '') ? value : '#00f2fe'}
          onChange={e => onChange(e.target.value)}
        />
        <input
          type="text"
          className="form-input"
          value={value || ''}
          onChange={e => onChange(e.target.value)}
          placeholder="#00f2fe"
        />
      </div>
    </div>
  )
}

function RangeField({ label, value, min, max, unit = 'px', onChange }) {
  return (
    <div className="we-field">
      <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span>{label}</span>
        <strong style={{ color: 'var(--primary-cyan)' }}>{value}{unit}</strong>
      </label>
      <input
        type="range"
        min={min}
        max={max}
        value={Number(value) || min}
        onChange={e => onChange(Number(e.target.value))}
        style={{ width: '100%', accentColor: 'var(--primary-cyan)', cursor: 'pointer' }}
      />
    </div>
  )
}

function ToggleField({ id, label, desc, checked, onChange }) {
  return (
    <label htmlFor={id} className="we-toggle-row">
      <input
        id={id}
        type="checkbox"
        checked={Boolean(checked)}
        onChange={e => onChange(e.target.checked)}
        style={{ width: 18, height: 18, accentColor: 'var(--primary-cyan)', cursor: 'pointer', flexShrink: 0 }}
      />
      <span>
        <span style={{ display: 'block', fontWeight: 700, color: '#fff', fontSize: '0.9rem' }}>{label}</span>
        {desc && <span style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)' }}>{desc}</span>}
      </span>
    </label>
  )
}

export default function AdminWebsiteEditor({ editorToken, onEditorLocked, onAuthExpired, onClose }) {
  const [design, setDesign] = useState({ ...DEFAULT_SITE_DESIGN })
  const [savedSnapshot, setSavedSnapshot] = useState(JSON.stringify(DEFAULT_SITE_DESIGN))
  const [activeTab, setActiveTab] = useState('banner')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [uploadingSlot, setUploadingSlot] = useState('')
  const [showPreview, setShowPreview] = useState(false)
  const [meta, setMeta] = useState({ updated_at: null, updated_by: null })
  const { showToast } = useToast()

  const isDirty = JSON.stringify(design) !== savedSnapshot

  const loadDesign = useCallback(async () => {
    const token = localStorage.getItem('tk_admin_token')
    if (!token || !editorToken) return
    setLoading(true)
    try {
      const res = await fetch('/api/admin/website-editor', {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Website-Editor-Token': editorToken,
        },
      })
      if (res.status === 401) {
        if (onAuthExpired) onAuthExpired()
        return
      }
      if (res.status === 403) {
        if (onEditorLocked) onEditorLocked()
        return
      }
      const data = await res.json()
      if (data.success && data.design) {
        const merged = mergeSiteDesign(data.design)
        setDesign(merged)
        setSavedSnapshot(JSON.stringify(merged))
        setMeta({ updated_at: data.updated_at, updated_by: data.updated_by })
      } else {
        showToast(data.error || 'Could not load website editor settings', 'error')
      }
    } catch {
      showToast('Network error loading Website Editor', 'error')
    } finally {
      setLoading(false)
    }
  }, [editorToken, onAuthExpired, onEditorLocked, showToast])

  useEffect(() => {
    loadDesign()
  }, [loadDesign])

  function updateField(key, value) {
    setDesign(prev => ({ ...prev, [key]: value }))
  }

  function applyPatch(patch) {
    setDesign(prev => ({ ...prev, ...patch }))
  }

  async function handleUploadImage(slot, targetKey, file) {
    if (!file) return
    const token = localStorage.getItem('tk_admin_token')
    if (!token) {
      showToast('Admin login required', 'error')
      return
    }
    setUploadingSlot(slot)
    try {
      const formData = new FormData()
      formData.append('slot', slot)
      formData.append('image', file)
      const res = await fetch('/api/admin/website-editor/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Website-Editor-Token': editorToken,
        },
        body: formData,
      })
      if (res.status === 401) {
        if (onAuthExpired) onAuthExpired()
        return
      }
      if (res.status === 403) {
        if (onEditorLocked) onEditorLocked()
        return
      }
      const data = await res.json()
      if (res.ok && data.success && data.url) {
        updateField(targetKey, data.url)
        showToast('Image uploaded! Remember to click Save Changes.', 'success')
      } else {
        showToast(data.error || 'Image upload failed', 'error')
      }
    } catch {
      showToast('Network error uploading image', 'error')
    } finally {
      setUploadingSlot('')
    }
  }

  async function handleSave() {
    if (saving) return
    const token = localStorage.getItem('tk_admin_token')
    if (!token) {
      showToast('Admin login required', 'error')
      return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/admin/website-editor', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Website-Editor-Token': editorToken,
        },
        body: JSON.stringify({ design }),
      })
      if (res.status === 401) {
        if (onAuthExpired) onAuthExpired()
        return
      }
      if (res.status === 403) {
        if (onEditorLocked) onEditorLocked()
        return
      }
      const data = await res.json()
      if (res.ok && data.success) {
        const merged = mergeSiteDesign(data.design)
        setDesign(merged)
        setSavedSnapshot(JSON.stringify(merged))
        setMeta({ updated_at: data.updated_at, updated_by: data.updated_by })
        showToast('✅ Changes saved! Customer website is now updated.', 'success')
      } else {
        showToast(data.error || 'Failed to save changes', 'error')
      }
    } catch {
      showToast('Network error saving changes', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function handleReset() {
    if (resetting) return
    const confirmed = window.confirm(
      'Reset ALL website design edits back to the original default look?\n\nOrders, Database, Payment System, and Auto Dispatch will NOT be affected.'
    )
    if (!confirmed) return
    const token = localStorage.getItem('tk_admin_token')
    if (!token) return
    setResetting(true)
    try {
      const res = await fetch('/api/admin/website-editor/reset', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Website-Editor-Token': editorToken,
        },
      })
      if (res.status === 401) {
        if (onAuthExpired) onAuthExpired()
        return
      }
      if (res.status === 403) {
        if (onEditorLocked) onEditorLocked()
        return
      }
      const data = await res.json()
      if (res.ok && data.success) {
        const merged = mergeSiteDesign(data.design)
        setDesign(merged)
        setSavedSnapshot(JSON.stringify(merged))
        setMeta({ updated_at: data.updated_at, updated_by: data.updated_by })
        showToast('Website design reset to default.', 'info')
      } else {
        showToast(data.error || 'Reset failed', 'error')
      }
    } catch {
      showToast('Network error resetting design', 'error')
    } finally {
      setResetting(false)
    }
  }

  if (loading) {
    return <div className="loading-spinner"><div className="spinner"></div> Loading Website Editor...</div>
  }

  return (
    <div className="we-container">
      {/* Header */}
      <div className="admin-header" style={{ marginBottom: 14 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.8rem', fontWeight: 800 }}>
            ⚙ Website Editor
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.86rem', marginTop: 4 }}>
            Customer वेबसाइटको Banner, Logo, Text, Font Size, Colour, Background, Design, Offer र Notice यहाँबाट बदल्नुहोस्।
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {isDirty ? (
            <span className="we-status-badge dirty">● Unsaved changes</span>
          ) : (
            <span className="we-status-badge saved">
              ✓ Saved {meta.updated_at ? `(${formatNepalDateTime(meta.updated_at)})` : ''}
            </span>
          )}
          {onClose && (
            <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>
              ← Back
            </button>
          )}
        </div>
      </div>

      {/* Safety Notice Banner */}
      <div className="we-safety-box">
        <span>🛡️</span>
        <span>
          <strong>Safe Mode:</strong> यो Editor ले केवल वेबसाइटको देखावट (Design/Text/Notice/Offer) मात्र बदल्छ।
          पुरानो Database, Orders, Payment System र Auto Dispatch (OFF) सुरक्षित रहन्छन्।
        </span>
      </div>

      {/* Sticky Action Bar */}
      <div className="we-action-bar">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setShowPreview(true)}
          >
            👁 Preview
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleSave}
            disabled={saving}
          >
            {saving ? '⏳ Saving...' : '💾 Save Changes'}
          </button>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            className="btn btn-outline btn-sm"
            style={{ textDecoration: 'none' }}
          >
            🌐 Open Live Site
          </a>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={handleReset}
            disabled={resetting}
          >
            {resetting ? 'Resetting...' : '↺ Reset Default'}
          </button>
        </div>
      </div>

      {/* Category Tabs */}
      <div className="we-tabs" role="tablist">
        {TABS.map(tab => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`we-tab-btn ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Editor Body */}
      <div className="admin-card we-card">
        {activeTab === 'banner' && (
          <div className="we-section">
            <h3 className="we-section-title">🖼️ Banner Settings</h3>
            <div className="we-grid-2">
              <div className="we-field" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Banner Background Image (Upload JPG/PNG/WEBP/GIF)</label>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    className="form-input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    disabled={uploadingSlot === 'banner'}
                    onChange={e => {
                      const f = e.target.files?.[0]
                      if (f) handleUploadImage('banner', 'banner_image_url', f)
                      e.target.value = ''
                    }}
                    style={{ maxWidth: 320, cursor: 'pointer' }}
                  />
                  {uploadingSlot === 'banner' && <span style={{ color: 'var(--primary-cyan)', fontSize: '0.85rem' }}>Uploading...</span>}
                  {design.banner_image_url && (
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => updateField('banner_image_url', '')}>
                      ✕ Remove Image
                    </button>
                  )}
                </div>
                <input
                  className="form-input"
                  style={{ marginTop: 8 }}
                  value={design.banner_image_url}
                  onChange={e => updateField('banner_image_url', e.target.value)}
                  placeholder="Or paste image URL (https://... or /assets/...)"
                />
                {design.banner_image_url && (
                  <img src={design.banner_image_url} alt="Banner Preview" className="we-img-thumb" />
                )}
              </div>

              <RangeField
                label="Banner Dark Overlay Opacity"
                value={design.banner_overlay_opacity}
                min={0}
                max={90}
                unit="%"
                onChange={v => updateField('banner_overlay_opacity', v)}
              />

              <div className="we-field">
                <label className="form-label">Banner Height / Spacing</label>
                <select
                  className="form-input"
                  value={design.banner_padding}
                  onChange={e => updateField('banner_padding', e.target.value)}
                >
                  <option value="compact">Compact (सानो)</option>
                  <option value="normal">Normal (सामान्य)</option>
                  <option value="large">Large (ठूलो)</option>
                </select>
              </div>

              <ColorField
                label="Banner Border Glow Color"
                value={design.banner_border_color}
                onChange={v => updateField('banner_border_color', v)}
              />

              <div className="we-field" style={{ display: 'flex', alignItems: 'flex-end' }}>
                <ToggleField
                  id="we-banner-corners"
                  label="Show Banner Corner Accents"
                  checked={design.banner_show_corners}
                  onChange={v => updateField('banner_show_corners', v)}
                />
              </div>

              <div className="we-field">
                <label className="form-label">Strip Banner Text (Hero मुनि देखिने लाइन)</label>
                <input className="form-input" value={design.strip_text} onChange={e => updateField('strip_text', e.target.value)} />
              </div>

              <div className="we-field">
                <label className="form-label">Games Section Heading</label>
                <input className="form-input" value={design.games_section_title} onChange={e => updateField('games_section_title', e.target.value)} />
              </div>

              <div className="we-field">
                <label className="form-label">Top-Up Button Text</label>
                <input className="form-input" value={design.cta_topup_text} onChange={e => updateField('cta_topup_text', e.target.value)} />
              </div>

              <div className="we-field">
                <label className="form-label">Order Button Text</label>
                <input className="form-input" value={design.cta_order_text} onChange={e => updateField('cta_order_text', e.target.value)} />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'logo' && (
          <div className="we-section">
            <h3 className="we-section-title">🏷️ Logo Settings</h3>
            <div className="we-grid-2">
              <div className="we-field" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Upload Custom Logo (JPG/PNG/WEBP/GIF)</label>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    className="form-input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    disabled={uploadingSlot === 'logo'}
                    onChange={e => {
                      const f = e.target.files?.[0]
                      if (f) handleUploadImage('logo', 'logo_url', f)
                      e.target.value = ''
                    }}
                    style={{ maxWidth: 320, cursor: 'pointer' }}
                  />
                  {uploadingSlot === 'logo' && <span style={{ color: 'var(--primary-cyan)', fontSize: '0.85rem' }}>Uploading...</span>}
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => updateField('logo_url', '/assets/logo.png')}>
                    ↺ Use Default Logo
                  </button>
                </div>
                <input
                  className="form-input"
                  style={{ marginTop: 8 }}
                  value={design.logo_url}
                  onChange={e => updateField('logo_url', e.target.value)}
                  placeholder="/assets/logo.png or https://..."
                />
                <div style={{ marginTop: 12, padding: 14, background: 'rgba(255,255,255,0.04)', borderRadius: 10, display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  <img
                    src={design.logo_url || '/assets/logo.png'}
                    alt="Logo Preview"
                    style={{
                      height: `${design.logo_height}px`,
                      borderRadius: design.logo_radius === 'circle' ? '50%' : design.logo_radius === 'rounded' ? '10px' : '0px',
                      objectFit: 'contain',
                    }}
                    onError={e => { e.currentTarget.src = '/assets/logo.png' }}
                  />
                  {design.show_logo_text && (
                    <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, color: design.primary_color, fontSize: '1.05rem' }}>
                      {design.logo_text}
                    </span>
                  )}
                </div>
              </div>

              <RangeField
                label="Logo Height"
                value={design.logo_height}
                min={28}
                max={72}
                unit="px"
                onChange={v => updateField('logo_height', v)}
              />

              <div className="we-field">
                <label className="form-label">Logo Shape / Corners</label>
                <select className="form-input" value={design.logo_radius} onChange={e => updateField('logo_radius', e.target.value)}>
                  <option value="none">Default / Square</option>
                  <option value="rounded">Rounded Corners</option>
                  <option value="circle">Circle</option>
                </select>
              </div>

              <div className="we-field">
                <ToggleField
                  id="we-show-logo-text"
                  label="Show Text Next to Logo"
                  desc="Navbar र Footer मा Logo सँगै नाम देखाउनुहोस्"
                  checked={design.show_logo_text}
                  onChange={v => updateField('show_logo_text', v)}
                />
              </div>

              <div className="we-field">
                <label className="form-label">Brand Text (Logo सँगैको नाम)</label>
                <input className="form-input" value={design.logo_text} onChange={e => updateField('logo_text', e.target.value)} />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'text' && (
          <div className="we-section">
            <h3 className="we-section-title">🔤 Text / Letter Settings</h3>
            <div className="we-grid-2">
              <div className="we-field">
                <label className="form-label">Hero Top Line</label>
                <input className="form-input" value={design.hero_top_text} onChange={e => updateField('hero_top_text', e.target.value)} />
              </div>

              <div className="we-field">
                <label className="form-label">Hero Main Title</label>
                <input className="form-input" value={design.hero_main_text} onChange={e => updateField('hero_main_text', e.target.value)} />
              </div>

              <div className="we-field">
                <label className="form-label">Hero Highlight Line (Optional)</label>
                <input className="form-input" value={design.hero_highlight_text} onChange={e => updateField('hero_highlight_text', e.target.value)} placeholder="e.g. 100" />
              </div>

              <div className="we-field">
                <label className="form-label">Connect Box Title</label>
                <input className="form-input" value={design.connect_title} onChange={e => updateField('connect_title', e.target.value)} />
              </div>

              <div className="we-field" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Hero Description Text</label>
                <textarea className="form-input" rows={3} value={design.hero_desc_text} onChange={e => updateField('hero_desc_text', e.target.value)} />
              </div>

              <div className="we-field">
                <label className="form-label">Why Section Title</label>
                <input className="form-input" value={design.why_title} onChange={e => updateField('why_title', e.target.value)} />
              </div>

              <div className="we-field">
                <label className="form-label">Payment Eyebrow Text</label>
                <input className="form-input" value={design.payment_eyebrow} onChange={e => updateField('payment_eyebrow', e.target.value)} />
              </div>

              <div className="we-field">
                <label className="form-label">Payment Section Title</label>
                <input className="form-input" value={design.payment_title} onChange={e => updateField('payment_title', e.target.value)} />
              </div>

              <div className="we-field">
                <label className="form-label">Font Style (Letter Font)</label>
                <select className="form-input" value={design.font_family} onChange={e => updateField('font_family', e.target.value)}>
                  <option value="default">Default (Rajdhani + Inter)</option>
                  <option value="rajdhani">Bold Gaming (Rajdhani)</option>
                  <option value="inter">Clean Modern (Inter)</option>
                  <option value="modern">System Sans (Segoe UI)</option>
                  <option value="serif">Classic Serif</option>
                </select>
              </div>

              <RangeField
                label="Hero Letter Spacing"
                value={design.letter_spacing}
                min={-1}
                max={6}
                unit="px"
                onChange={v => updateField('letter_spacing', v)}
              />

              <div className="we-field">
                <label className="form-label">Hero Letter Case</label>
                <select className="form-input" value={design.hero_text_transform} onChange={e => updateField('hero_text_transform', e.target.value)}>
                  <option value="uppercase">UPPERCASE</option>
                  <option value="capitalize">Capitalize Each Word</option>
                  <option value="none">Normal (As typed)</option>
                </select>
              </div>

              <div className="we-field" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Footer Description</label>
                <textarea className="form-input" rows={3} value={design.footer_desc} onChange={e => updateField('footer_desc', e.target.value)} />
              </div>

              <div className="we-field" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Footer Copyright Line</label>
                <input className="form-input" value={design.footer_copyright} onChange={e => updateField('footer_copyright', e.target.value)} />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'fontsize' && (
          <div className="we-section">
            <h3 className="we-section-title">📏 Font Size Settings</h3>
            <div className="we-grid-2">
              <RangeField label="Base Website Font Size" value={design.base_font_size} min={13} max={20} onChange={v => updateField('base_font_size', v)} />
              <RangeField label="Announcement / Notice Font Size" value={design.notice_font_size} min={11} max={18} onChange={v => updateField('notice_font_size', v)} />
              <RangeField label="Hero Top Line Font Size" value={design.hero_top_font_size} min={20} max={56} onChange={v => updateField('hero_top_font_size', v)} />
              <RangeField label="Hero Main Title Font Size" value={design.hero_main_font_size} min={18} max={52} onChange={v => updateField('hero_main_font_size', v)} />
              <RangeField label="Hero Description Font Size" value={design.hero_desc_font_size} min={12} max={22} onChange={v => updateField('hero_desc_font_size', v)} />
              <RangeField label="Section Title Font Size (Choose Your Game)" value={design.section_title_font_size} min={16} max={40} onChange={v => updateField('section_title_font_size', v)} />
              <RangeField label="Top Strip Banner Font Size" value={design.strip_font_size} min={12} max={32} onChange={v => updateField('strip_font_size', v)} />
            </div>
          </div>
        )}

        {activeTab === 'colour' && (
          <div className="we-section">
            <h3 className="we-section-title">🎨 Colour Settings</h3>
            <div style={{ marginBottom: 16 }}>
              <label className="form-label">Quick Colour Themes (1-Click Presets)</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {COLOR_PRESETS.map(preset => (
                  <button
                    key={preset.id}
                    type="button"
                    className="we-preset-btn"
                    onClick={() => applyPatch(preset.colors)}
                  >
                    <span className="we-swatch" style={{ background: `linear-gradient(135deg, ${preset.colors.primary_color}, ${preset.colors.accent_pink})` }} />
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="we-grid-2">
              <ColorField label="Primary Accent Colour" value={design.primary_color} onChange={v => updateField('primary_color', v)} />
              <ColorField label="Secondary Accent Colour" value={design.secondary_color} onChange={v => updateField('secondary_color', v)} />
              <ColorField label="Highlight / Gold Colour" value={design.accent_gold} onChange={v => updateField('accent_gold', v)} />
              <ColorField label="Badge / Pink Accent Colour" value={design.accent_pink} onChange={v => updateField('accent_pink', v)} />
              <ColorField label="Heading Text Colour" value={design.heading_color} onChange={v => updateField('heading_color', v)} />
              <ColorField label="Body / Description Text Colour" value={design.body_text_color} onChange={v => updateField('body_text_color', v)} />
              <ColorField label="Muted Text Colour" value={design.muted_text_color} onChange={v => updateField('muted_text_color', v)} />
              <ColorField label="Primary Button Text Colour" value={design.button_text_color} onChange={v => updateField('button_text_color', v)} />
            </div>
          </div>
        )}

        {activeTab === 'background' && (
          <div className="we-section">
            <h3 className="we-section-title">🌄 Background Settings</h3>
            <div className="we-grid-2">
              <div className="we-field">
                <label className="form-label">Page Background Style</label>
                <select className="form-input" value={design.bg_mode} onChange={e => updateField('bg_mode', e.target.value)}>
                  <option value="default">Default Cyber Glow</option>
                  <option value="solid">Solid Colour</option>
                  <option value="gradient">Custom Gradient</option>
                  <option value="image">Custom Background Image</option>
                </select>
              </div>

              <ColorField label="Base Page Background Colour" value={design.bg_color} onChange={v => updateField('bg_color', v)} />

              {design.bg_mode === 'gradient' && (
                <>
                  <ColorField label="Gradient Start Colour" value={design.bg_gradient_start} onChange={v => updateField('bg_gradient_start', v)} />
                  <ColorField label="Gradient End Colour" value={design.bg_gradient_end} onChange={v => updateField('bg_gradient_end', v)} />
                  <RangeField label="Gradient Angle" value={design.bg_gradient_angle} min={0} max={360} unit="°" onChange={v => updateField('bg_gradient_angle', v)} />
                </>
              )}

              {design.bg_mode === 'image' && (
                <div className="we-field" style={{ gridColumn: '1 / -1' }}>
                  <label className="form-label">Upload Background Image (JPG/PNG/WEBP/GIF)</label>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                    <input
                      className="form-input"
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      disabled={uploadingSlot === 'background'}
                      onChange={e => {
                        const f = e.target.files?.[0]
                        if (f) handleUploadImage('background', 'bg_image_url', f)
                        e.target.value = ''
                      }}
                      style={{ maxWidth: 320, cursor: 'pointer' }}
                    />
                    {uploadingSlot === 'background' && <span style={{ color: 'var(--primary-cyan)', fontSize: '0.85rem' }}>Uploading...</span>}
                    {design.bg_image_url && (
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => updateField('bg_image_url', '')}>
                        ✕ Remove
                      </button>
                    )}
                  </div>
                  <input
                    className="form-input"
                    style={{ marginTop: 8 }}
                    value={design.bg_image_url}
                    onChange={e => updateField('bg_image_url', e.target.value)}
                    placeholder="Or paste background image URL"
                  />
                  {design.bg_image_url && <img src={design.bg_image_url} alt="Background Preview" className="we-img-thumb" />}
                  <div style={{ marginTop: 10 }}>
                    <RangeField label="Background Dark Overlay" value={design.bg_image_overlay} min={0} max={95} unit="%" onChange={v => updateField('bg_image_overlay', v)} />
                  </div>
                </div>
              )}

              <ColorField label="Navbar Background Colour" value={design.navbar_bg_color} onChange={v => updateField('navbar_bg_color', v)} />
              <ColorField label="Card Background Colour" value={design.card_bg_color} onChange={v => updateField('card_bg_color', v)} />
              <RangeField label="Card Opacity" value={design.card_bg_opacity} min={30} max={100} unit="%" onChange={v => updateField('card_bg_opacity', v)} />
              <ColorField label="Footer Background Colour" value={design.footer_bg_color} onChange={v => updateField('footer_bg_color', v)} />
            </div>
          </div>
        )}

        {activeTab === 'design' && (
          <div className="we-section">
            <h3 className="we-section-title">✨ Design & Layout Settings</h3>
            <div style={{ marginBottom: 16 }}>
              <label className="form-label">Design Style Presets</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {DESIGN_PRESETS.map(p => (
                  <button
                    key={p.id}
                    type="button"
                    className={`we-preset-btn ${design.design_preset === p.id ? 'active' : ''}`}
                    onClick={() => applyPatch(p.values)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="we-grid-2">
              <div className="we-field">
                <label className="form-label">Border Radius (कुनाको गोलाई)</label>
                <select className="form-input" value={design.border_radius} onChange={e => updateField('border_radius', e.target.value)}>
                  <option value="sharp">Sharp (सिधा कुना)</option>
                  <option value="default">Default (सामान्य)</option>
                  <option value="rounded">Rounded (धेरै गोलो)</option>
                </select>
              </div>

              <div className="we-field">
                <label className="form-label">Button Style</label>
                <select className="form-input" value={design.button_style} onChange={e => updateField('button_style', e.target.value)}>
                  <option value="gradient">Gradient Glow</option>
                  <option value="solid">Solid Flat</option>
                  <option value="outline">Neon Outline</option>
                </select>
              </div>

              <div className="we-field">
                <label className="form-label">Hero Banner Text Alignment</label>
                <select className="form-input" value={design.banner_text_align} onChange={e => updateField('banner_text_align', e.target.value)}>
                  <option value="center">Center</option>
                  <option value="left">Left</option>
                </select>
              </div>

              <ColorField label="Card Border Colour" value={design.card_border_color} onChange={v => updateField('card_border_color', v)} />
            </div>

            <div className="we-grid-2" style={{ marginTop: 14 }}>
              <ToggleField id="we-glow" label="Enable Neon Glow Effects" checked={design.card_glow_enabled} onChange={v => updateField('card_glow_enabled', v)} />
              <ToggleField id="we-strip" label="Show Top Strip Banner" checked={design.show_top_strip} onChange={v => updateField('show_top_strip', v)} />
              <ToggleField id="we-why" label="Show 'Why Thakuri Topup' Panel" checked={design.show_why_panel} onChange={v => updateField('show_why_panel', v)} />
              <ToggleField id="we-stats" label="Show Platform Stats Card" checked={design.show_stats_panel} onChange={v => updateField('show_stats_panel', v)} />
              <ToggleField id="we-wa" label="Show Floating WhatsApp Button" checked={design.show_floating_whatsapp} onChange={v => updateField('show_floating_whatsapp', v)} />
            </div>
          </div>
        )}

        {activeTab === 'offer' && (
          <div className="we-section">
            <h3 className="we-section-title">🎁 Offer Banner Settings</h3>
            <div style={{ marginBottom: 14 }}>
              <ToggleField
                id="we-offer-enable"
                label="Show Special Offer Banner on Customer Website"
                desc="OFF राख्दा Offer देखिँदैन। ON गरेर Save गर्दा Customer साइटमा तुरुन्तै देखिन्छ।"
                checked={design.offer_enabled}
                onChange={v => updateField('offer_enabled', v)}
              />
            </div>

            <div className="we-grid-2">
              <div className="we-field">
                <label className="form-label">Offer Badge</label>
                <input className="form-input" value={design.offer_badge} onChange={e => updateField('offer_badge', e.target.value)} placeholder="🔥 SPECIAL OFFER" />
              </div>

              <div className="we-field">
                <label className="form-label">Offer Position</label>
                <select className="form-input" value={design.offer_position} onChange={e => updateField('offer_position', e.target.value)}>
                  <option value="top">Top (Above Hero Banner)</option>
                  <option value="above-games">Above Games Section</option>
                  <option value="below-games">Below Games Section</option>
                </select>
              </div>

              <div className="we-field" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Offer Title</label>
                <input className="form-input" value={design.offer_title} onChange={e => updateField('offer_title', e.target.value)} />
              </div>

              <div className="we-field" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Offer Description</label>
                <textarea className="form-input" rows={2} value={design.offer_description} onChange={e => updateField('offer_description', e.target.value)} />
              </div>

              <div className="we-field">
                <label className="form-label">Offer Button Text</label>
                <input className="form-input" value={design.offer_button_text} onChange={e => updateField('offer_button_text', e.target.value)} />
              </div>

              <div className="we-field">
                <label className="form-label">Offer Button Link</label>
                <input className="form-input" value={design.offer_button_link} onChange={e => updateField('offer_button_link', e.target.value)} placeholder="#games or https://wa.me/..." />
              </div>

              <ColorField label="Offer Gradient Start" value={design.offer_bg_start} onChange={v => updateField('offer_bg_start', v)} />
              <ColorField label="Offer Gradient End" value={design.offer_bg_end} onChange={v => updateField('offer_bg_end', v)} />
              <ColorField label="Offer Text Colour" value={design.offer_text_color} onChange={v => updateField('offer_text_color', v)} />
            </div>
          </div>
        )}

        {activeTab === 'notice' && (
          <div className="we-section">
            <h3 className="we-section-title">📢 Notice & Announcement Settings</h3>
            <div className="we-grid-2" style={{ marginBottom: 14 }}>
              <ToggleField
                id="we-notice-bar"
                label="Show Top Announcement Bar"
                desc="वेबसाइटको सबैभन्दा माथिको Notice लाइन"
                checked={design.notice_bar_enabled}
                onChange={v => updateField('notice_bar_enabled', v)}
              />
              <ToggleField
                id="we-notice-marquee"
                label="Scrolling Text (Marquee)"
                desc="Notice अक्षर दायाँबाट बायाँ घुमाउनुहोस्"
                checked={design.notice_marquee}
                onChange={v => updateField('notice_marquee', v)}
              />
            </div>

            <div className="we-grid-2">
              <div className="we-field" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Top Announcement Bar Text</label>
                <textarea className="form-input" rows={2} value={design.notice_bar_text} onChange={e => updateField('notice_bar_text', e.target.value)} />
              </div>

              <ColorField label="Announcement Bar Background" value={design.notice_bar_bg_color} onChange={v => updateField('notice_bar_bg_color', v)} />
              <ColorField label="Announcement Bar Text Colour" value={design.notice_bar_text_color} onChange={v => updateField('notice_bar_text_color', v)} />
            </div>

            <hr style={{ border: 'none', borderTop: '1px solid var(--border-color)', margin: '20px 0' }} />

            <h4 style={{ marginBottom: 12, color: 'var(--primary-cyan)' }}>Important Notice Card / Popup</h4>
            <div className="we-grid-2" style={{ marginBottom: 14 }}>
              <ToggleField
                id="we-notice-card"
                label="Show Notice Banner on HomePage"
                desc="Choose Your Game माथि स्पष्ट Notice बॉक्स देखाउनुहोस्"
                checked={design.notice_card_enabled}
                onChange={v => updateField('notice_card_enabled', v)}
              />
              <ToggleField
                id="we-notice-popup"
                label="Show Popup Notice on Visit"
                desc="Customer वेबसाइट खोल्दा Notice Popup देखाउनुहोस्"
                checked={design.notice_popup_enabled}
                onChange={v => updateField('notice_popup_enabled', v)}
              />
            </div>

            <div className="we-grid-2">
              <div className="we-field">
                <label className="form-label">Notice Title</label>
                <input className="form-input" value={design.notice_card_title} onChange={e => updateField('notice_card_title', e.target.value)} />
              </div>

              <div className="we-field">
                <label className="form-label">Notice Type / Style</label>
                <select className="form-input" value={design.notice_card_type} onChange={e => updateField('notice_card_type', e.target.value)}>
                  <option value="info">ℹ️ Info (Blue/Cyan)</option>
                  <option value="warning">⚠️ Warning (Yellow)</option>
                  <option value="success">✅ Success (Green)</option>
                  <option value="urgent">🚨 Urgent (Red)</option>
                </select>
              </div>

              <div className="we-field" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Notice Message</label>
                <textarea
                  className="form-input"
                  rows={3}
                  value={design.notice_card_text}
                  onChange={e => updateField('notice_card_text', e.target.value)}
                  placeholder="Write important customer notice here..."
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {showPreview && (
        <CustomerSitePreview design={design} onClose={() => setShowPreview(false)} />
      )}
    </div>
  )
}
