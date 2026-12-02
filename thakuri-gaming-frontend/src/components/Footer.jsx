export default function Footer() {
  function openTopup(slug) {
    window.dispatchEvent(new CustomEvent('openTopup', { detail: { slug } }))
  }

  return (
    <footer className="site-footer">
      <div className="container">
        <div className="footer-grid">
          <div className="footer-col">
            <img src="/assets/logo.svg" alt="Logo" style={{ height: 44, marginBottom: 15 }} onError={e => e.target.style.display='none'} />
            <p>
              THAKURI TOPUP CENTER100 - नेपालको अधिकारिक र सबैभन्दा विश्वसनीय गेमिङ टप-अप प्लेटफर्म।
              हामी Free Fire, PUBG, MLBB, Roblox तथा Clash of Clans मा छिटो र १००% सुरक्षित टप-अप प्रदान गर्दछौं।
            </p>
            <div className="footer-social-links">
              <a href="https://wa.me/9779717877741" target="_blank" rel="noreferrer" className="social-icon-btn" title="WhatsApp">💬</a>
              <a href="https://facebook.com/THAKURITOPUPCENTER100" target="_blank" rel="noreferrer" className="social-icon-btn" title="Facebook">🔘</a>
              <a href="https://tiktok.com/@THAKURITOPUPCENTER100" target="_blank" rel="noreferrer" className="social-icon-btn" title="TikTok">🎵</a>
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
            <p style={{ marginBottom: 8 }}><strong>🔵 Facebook:</strong> THAKURITOPUPCENTER100</p>
            <p style={{ marginBottom: 8 }}><strong>🎵 TikTok:</strong> THAKURITOPUPCENTER100</p>
            <p style={{ marginBottom: 8 }}><strong>🕐 Working Hours:</strong> 24/7 Online Support</p>
          </div>
        </div>

        <div className="footer-bottom">
          <div>© 2026 THAKURI TOPUP CENTER100. All Rights Reserved.</div>
          <div>Designed for High-Volume Gaming Top-Up Platform Nepal</div>
        </div>
      </div>
    </footer>
  )
}
