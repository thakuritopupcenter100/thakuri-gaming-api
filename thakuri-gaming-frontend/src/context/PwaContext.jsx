import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { useToast } from './ToastContext.jsx'

const PwaContext = createContext(null)

let earlyDeferredPrompt = null
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    earlyDeferredPrompt = e
  })
}

function checkIsStandalone() {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  )
}

function checkIsIos() {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  )
}

export function PwaProvider({ children }) {
  const { showToast } = useToast()
  const [deferredPrompt, setDeferredPrompt] = useState(() => earlyDeferredPrompt)
  const [isStandalone, setIsStandalone] = useState(checkIsStandalone)
  const [isIos] = useState(checkIsIos)
  const [showGuide, setShowGuide] = useState(false)
  const [bannerDismissed, setBannerDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('tk_pwa_banner_dismissed') === '1'
    } catch {
      return false
    }
  })

  useEffect(() => {
    const mq = window.matchMedia('(display-mode: standalone)')
    const onDisplayChange = () => setIsStandalone(checkIsStandalone())

    if (mq.addEventListener) {
      mq.addEventListener('change', onDisplayChange)
    } else if (mq.addListener) {
      mq.addListener(onDisplayChange)
    }

    const onBeforeInstallPrompt = (e) => {
      e.preventDefault()
      earlyDeferredPrompt = e
      setDeferredPrompt(e)
      setIsStandalone(false)
    }

    const onAppInstalled = () => {
      earlyDeferredPrompt = null
      setDeferredPrompt(null)
      setShowGuide(false)
      setIsStandalone(true)
      const isAdminRoute = window.location.pathname.startsWith('/admin')
      showToast(
        isAdminRoute ? 'THAKURI GAMING STORE Admin installed!' : 'THAKURI GAMING STORE App installed!',
        'success'
      )
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    window.addEventListener('appinstalled', onAppInstalled)

    return () => {
      if (mq.removeEventListener) {
        mq.removeEventListener('change', onDisplayChange)
      } else if (mq.removeListener) {
        mq.removeListener(onDisplayChange)
      }
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
      window.removeEventListener('appinstalled', onAppInstalled)
    }
  }, [showToast])

  const dismissBanner = useCallback(() => {
    setBannerDismissed(true)
    try {
      sessionStorage.setItem('tk_pwa_banner_dismissed', '1')
    } catch {
      // ignore storage errors
    }
  }, [])

  const triggerInstall = useCallback(async () => {
    const promptEvent = deferredPrompt || earlyDeferredPrompt
    if (promptEvent) {
      earlyDeferredPrompt = null
      setDeferredPrompt(null)
      try {
        await promptEvent.prompt()
        const choice = await promptEvent.userChoice
        if (choice?.outcome !== 'accepted') {
          setShowGuide(true)
        }
      } catch {
        setShowGuide(true)
      }
      return
    }
    setShowGuide(true)
  }, [deferredPrompt])

  return (
    <PwaContext.Provider
      value={{
        isStandalone,
        isIos,
        canNativeInstall: Boolean(deferredPrompt),
        showGuide,
        setShowGuide,
        bannerDismissed,
        dismissBanner,
        triggerInstall,
      }}
    >
      {children}
    </PwaContext.Provider>
  )
}

export function usePwa() {
  return useContext(PwaContext)
}
