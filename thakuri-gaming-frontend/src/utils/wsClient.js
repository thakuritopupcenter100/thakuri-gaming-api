import { resolveApiBaseUrl } from '../services/api.js'

/**
 * Lightweight auto-reconnecting WebSocket client for real-time order messages.
 */
export function getWsUrl(token) {
  const apiUrl = resolveApiBaseUrl()
  if (apiUrl) {
    const wsBase = apiUrl.replace(/^http/i, 'ws').replace(/\/$/, '')
    return `${wsBase}/ws?token=${encodeURIComponent(token)}`
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`
}

export function createOrderSocket({ token, onMessage, onStatusChange }) {
  let ws = null
  let closedByUser = false
  let reconnectTimer = null

  function connect() {
    if (closedByUser || !token) return
    try {
      ws = new WebSocket(getWsUrl(token))
    } catch {
      scheduleReconnect()
      return
    }

    ws.onopen = () => {
      onStatusChange?.(true)
    }

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data)
        onMessage?.(data)
      } catch {}
    }

    ws.onclose = (event) => {
      onStatusChange?.(false)
      if (!closedByUser && event.code !== 4001) {
        scheduleReconnect()
      }
    }

    ws.onerror = () => {
      onStatusChange?.(false)
    }
  }

  function scheduleReconnect() {
    if (closedByUser || reconnectTimer) return
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      connect()
    }, 2500)
  }

  function sendOrderMessage(orderId, text) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false
    ws.send(JSON.stringify({ type: 'order_message', orderId, text }))
    return true
  }

  function close() {
    closedByUser = true
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    if (ws) {
      ws.close()
      ws = null
    }
  }

  connect()

  return {
    sendOrderMessage,
    close,
    isConnected: () => !!ws && ws.readyState === WebSocket.OPEN,
  }
}
