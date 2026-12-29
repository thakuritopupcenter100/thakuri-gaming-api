import { mergeSiteDesign, getLogoBorderRadius } from '../utils/siteDesign.js'

export default function Footer({ siteDesign, siteInfo, showMatrixAttribution = true }) {
  const d = mergeSiteDesign(siteDesign)
  const logoRadius = getLogoBorderRadius(d.logo_radius)
  const whatsapp = siteInfo?.whatsapp || '9717877741'
  const facebook = siteInfo?.facebook || 'THAKURITOPUPCENTER100'
  const tiktok = siteInfo?.tiktok || 'THAKURITOPUPCENTER100'

  function openTopup(slug) {
    window.dispatchEvent(new CustomEvent('openTopup', { detail: { slug } }))
  }

  return (
    <footer className="site-footer" style={{ background: d.footer_bg_color }}>
      <div className="container">
        <div className="footer-grid">
          <div className="footer-col">
            <img
              src={d.logo_url || '/assets/logo.svg'}
              alt="Logo"
              style={{ height: Math.max(36, d.logo_height), marginBottom: 15, borderRadius: logoRadius, objectFit: 'contain' }}
              onError={e => { e.currentTarget.src = '/assets/logo.svg' }}
            />
            <p style={{ color: d.muted_text_color }}>
              {d.footer_desc}
            </p>
            <div className="footer-social-links">
              <a href={`https://wa.me/977${whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noreferrer" className="social-icon-btn" title="WhatsApp">💬</a>
              <a href={`https://facebook.com/${facebook}`} target="_blank" rel="noreferrer" className="social-icon-btn" title="Facebook">🔘</a>
              <a href={`https://tiktok.com/@${tiktok}`} target="_blank" rel="noreferrer" className="social-icon-btn" title="TikTok">🎵</a>
            </div>
          </div>

          <div className="footer-col">
            <h4>Top Games</h4>
            <ul className="footer-links">
              <li><a href="#games" onClick={() => openTopup('free-fire')}>Free Fire Diamonds</a></li>
              <li><a href="#games" onClick={() => openTopup('pubg-mobile')}>PUBG Mobile UC</a></li>
              <li><a href="#games" onClick={() => openTopup('mobile-legends')}>Mobile Legends Diamonds</a></li>
              
              <li><a href="#games" onClick={() => openTopup('clash-of-clans')}>Clash of Clans Gems</a></li>
            </ul>
          </div>

          <div className="footer-col">
            <h4>Customer Care</h4>
            <ul className="footer-links">
              <li><a href="https://wa.me/9779717877741" target="_blank" rel="noreferrer">WhatsApp: 9717877741</a></li>
              <li><a href="#payment-methods">Payment Methods</a></li>
              <li><a href="/admin" style={{ color: 'var(--primary-pink)', fontWeight: 700 }}>🛡️ Admin Dashboard</a></li>
            </ul>
          </div>

          <div className="footer-col">
            <h4>Contact Info</h4>

            <p style={{ marginBottom: 8 }}><strong>📞 Phone / WhatsApp:</strong> 9717877741</p>
            <p style={{ marginBottom: 8 }}><strong>🔵 Facebook:</strong> THAKURI GAMING STORE</p>
            <p style={{ marginBottom: 8 }}><strong>🎵 TikTok:</strong> THAKURI GAMING STORE</p>
            <p style={{ marginBottom: 12 }}><strong>🕐 Working Hours:</strong> 24/7 Online Support</p>
            {showMatrixAttribution && (
              <p
                style={{
                  marginTop: 10,
                  paddingTop: 8,
                  borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                  color: d.body_text_color || '#e2e8f0',
                  fontSize: '0.8rem',
                  lineHeight: 1.5,
                }}
              >
                This site is powered by{' '}
                <a
                  href="https://matrixgamingstore.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    color: d.primary_color || 'var(--primary-cyan)',
                    fontWeight: 600,
                    textDecoration: 'underline',
                    textUnderlineOffset: '2px',
                    display: 'inline-block',
                    padding: '2px 0',
                  }}
                >
                  matrixgamingstore.com
                </a>
              </p>
            )}
          </div>
        </div>

        <div className="footer-bottom">
          <div>{d.footer_copyright}</div>
        </div>
      </div>
    </footer>
  )
}
