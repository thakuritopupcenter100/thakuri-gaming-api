import { useLocation } from 'react-router-dom'
import { usePwa } from '../context/PwaContext.jsx'

export default function PwaInstallPrompt() {
  const { pathname } = useLocation()
  const pwa = usePwa()

  if (!pwa || pwa.isStandalone || pathname.startsWith('/admin')) {
    return null
  }

  const {
    isIos,
    showGuide,
    setShowGuide,
    bannerDismissed,
    dismissBanner,
    triggerInstall,
  } = pwa

  return (
    <>
      {!bannerDismissed && (
        <div className="pwa-install-banner" role="region" aria-label="Install THAKURI GAMING STORE App">
          <div className="pwa-banner-left">
            <img
              src="/icons/pwa-192x192.png"
              alt="THAKURI GAMING STORE"
              className="pwa-banner-icon"
            />
            <div className="pwa-banner-text">
              <div className="pwa-banner-title">THAKURI GAMING STORE</div>
              <div className="pwa-banner-sub">
                {isIos ? 'Add to iPhone Home Screen' : 'Install App on your phone'}
              </div>
            </div>
          </div>
          <div className="pwa-banner-actions">
            <button type="button" className="btn btn-primary btn-sm pwa-banner-btn" onClick={triggerInstall}>
              Install App
            </button>
            <button
              type="button"
              className="pwa-banner-close"
              aria-label="Dismiss install banner"
              onClick={dismissBanner}
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {showGuide && (
        <div className="modal-overlay active" onClick={() => setShowGuide(false)}>
          <div className="modal-box pwa-guide-modal" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="modal-close"
              aria-label="Close install guide"
              onClick={() => setShowGuide(false)}
            >
              ✕
            </button>

            <div className="pwa-guide-header">
              <img
                src="/icons/pwa-192x192.png"
                alt="THAKURI GAMING STORE"
                className="pwa-guide-icon"
              />
              <h3>Install THAKURI GAMING STORE</h3>
              <p>Play Store बिना सिधै Home Screen मा App राख्नुहोस्।</p>
            </div>

            {isIos ? (
              <ol className="pwa-guide-steps">
                <li>
                  Safari को तल (वा माथि) रहेको <strong>Share (⎙)</strong> बटनमा थिच्नुहोस्।
                </li>
                <li>
                  तल स्क्रोल गरेर <strong>&quot;Add to Home Screen&quot;</strong> छान्नुहोस्।
                </li>
                <li>
                  माथि दायाँपट्टि रहेको <strong>&quot;Add&quot;</strong> मा थिच्नुहोस् — App ready हुन्छ!
                </li>
              </ol>
            ) : (
              <ol className="pwa-guide-steps">
                <li>
                  <strong>Desktop (Chrome / Edge):</strong> Address bar को <strong>Install icon (⊕)</strong> मा थिच्नुहोस्, वा <strong>⋮ Menu → Cast, save, and share → Install THAKURI GAMING STORE</strong> छान्नुहोस्।
                </li>
                <li>
                  <strong>Mobile (Chrome / Edge):</strong> Browser को माथि दायाँपट्टि रहेको <strong>⋮ Menu</strong> मा थिच्नुहोस् र <strong>&quot;Install app&quot;</strong> वा <strong>&quot;Add to Home screen&quot;</strong> छान्नुहोस्।
                </li>
                <li>
                  <strong>&quot;Install&quot;</strong> confirm गर्नुहोस् — Desktop/Home Screen मा app icon देखिनेछ!
                </li>
              </ol>
            )}

            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', marginTop: 16 }}
              onClick={() => setShowGuide(false)}
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  )
}
