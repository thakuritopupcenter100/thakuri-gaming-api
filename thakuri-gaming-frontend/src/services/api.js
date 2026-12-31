/**
 * THAKURI GAMING - Centralized API Service
 * Frontend र Backend बीचको सबै API calls यहाँबाट हुन्छ
 */

import axios from 'axios'

const PRODUCTION_API_URL = 'https://thakuri-gaming-store.vercel.app'
const LOCAL_HOST_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i

export function resolveApiBaseUrl() {
  const configured = String(import.meta.env.VITE_API_URL || '').trim().replace(/\/$/, '')
  const isBrowser = typeof window !== 'undefined'
  const hostname = isBrowser ? window.location.hostname : ''
  const protocol = isBrowser ? window.location.protocol : ''
  const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1'

  if (configured) {
    // Never allow a localhost/127.0.0.1 API URL when running on a non-local domain (e.g. mobile PWA)
    if (!isLocalHost && LOCAL_HOST_RE.test(configured)) {
      return protocol === 'http:' || protocol === 'https:' ? '' : PRODUCTION_API_URL
    }
    return configured
  }

  if (isBrowser && protocol !== 'http:' && protocol !== 'https:') {
    return PRODUCTION_API_URL
  }

  return ''
}

// Development मा Vite proxy use गर्छ (/api -> localhost:5000)
// Production मा same-origin (/api -> Vercel API) वा VITE_API_URL use गर्छ
const BASE_URL = resolveApiBaseUrl()

const api = axios.create({
  baseURL: BASE_URL,
  timeout: 25000,
  headers: {
    'Content-Type': 'application/json',
  },
})

// Request Interceptor - हरेक request मा token add गर्ने
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('tk_token')
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  (error) => Promise.reject(error)
)

// Response Interceptor - 401 आएमा token clear गर्ने
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('tk_token')
      localStorage.removeItem('tk_user')
    }
    return Promise.reject(error)
  }
)

// ============================================================
// AUTH APIs
// ============================================================

export const authAPI = {
  login: (email, password) =>
    api.post('/api/auth/login', { email, password }),

  register: (name, email, phone, password) =>
    api.post('/api/auth/register', { name, email, phone, password }),

  getProfile: () =>
    api.get('/api/auth/profile'),

  updateProfile: (data) =>
    api.put('/api/auth/profile', data),
}

// ============================================================
// GAMES APIs
// ============================================================

export const gamesAPI = {
  getAll: () =>
    api.get('/api/games'),

  getSupportCatalog: () =>
    api.get('/api/games/support-catalog'),

  getBySlug: (slug) =>
    api.get(`/api/games/${slug}`),

  checkUid: (uid, region = 'ind') =>
    api.get('/api/games/check-uid', { params: { uid, region } }),
}

// ============================================================
// ORDERS APIs
// ============================================================

export const ordersAPI = {
  create: (formData) =>
    api.post('/api/orders', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),

  track: (orderId, params = {}) =>
    orderId
      ? api.get(`/api/orders/track/${encodeURIComponent(orderId)}`, { params })
      : api.get('/api/orders/track'),

  getMyOrders: () =>
    api.get('/api/orders/my-orders'),

  sendMessage: (orderId, text) =>
    api.post(`/api/orders/${encodeURIComponent(orderId)}/messages`, { text }),
}

// ============================================================
// PAYMENT APIs
// ============================================================

export const paymentAPI = {
  getAccounts: () =>
    api.get('/api/payment/accounts'),

  verify: (verifyData) =>
    api.post('/api/payment/verify', verifyData),

  initiateKhalti: (data) =>
    api.post('/api/payment/khalti/initiate', data),

  verifyKhalti: (data) =>
    api.post('/api/payment/khalti/verify', data),
}

// ============================================================
// ADMIN APIs
// ============================================================

export const adminAPI = {
  // Dashboard Stats
  getStats: () =>
    api.get('/api/admin/stats'),

  // Games Management
  getGames: () =>
    api.get('/api/admin/games'),

  createGame: (data) =>
    api.post('/api/admin/games', data),

  updateGame: (id, data) =>
    api.put(`/api/admin/games/${id}`, data),

  deleteGame: (id) =>
    api.delete(`/api/admin/games/${id}`),

  // Packages Management
  createPackage: (data) =>
    api.post('/api/admin/packages', data),

  updatePackage: (id, data) =>
    api.put(`/api/admin/packages/${id}`, data),

  deletePackage: (id) =>
    api.delete(`/api/admin/packages/${id}`),

  // Orders Management
  getOrders: (params) =>
    api.get('/api/admin/orders', { params }),

  updateOrderStatus: (id, status, adminNotes) =>
    api.put(`/api/admin/orders/${id}/status`, { status, admin_notes: adminNotes }),

  verifyOrderPayment: (id, data) =>
    api.put(`/api/admin/orders/${id}/verify-payment`, data),

  dispatchSupplier: (id) =>
    api.post(`/api/admin/orders/${encodeURIComponent(id)}/dispatch-supplier`),

  checkSupplierStatus: (id) =>
    api.post(`/api/admin/orders/${encodeURIComponent(id)}/check-supplier-status`),

  getSupplierBalance: () =>
    api.get('/api/admin/supplier-balance'),

  getSupplierProducts: () =>
    api.get('/api/admin/supplier-products'),

  deleteOrder: (id) =>
    api.delete(`/api/admin/orders/${encodeURIComponent(id)}`),

  replyOrder: (id, data) =>
    api.post(`/api/admin/orders/${encodeURIComponent(id)}/reply`, data),

  // Users Management
  getUsers: () =>
    api.get('/api/admin/users'),

  updateUserBalance: (id, data) =>
    api.put(`/api/admin/users/${id}/balance`, data),

  // Payment Accounts & Supplier Settings
  getPaymentAccounts: () =>
    api.get('/api/admin/payment-accounts'),

  updatePaymentAccount: (id, data) =>
    api.put(`/api/admin/payment-accounts/${id}`, data),

  getSettings: () =>
    api.get('/api/admin/settings'),

  updateSettings: (data) =>
    api.put('/api/admin/settings', data),

  getSupplierSettings: () =>
    api.get('/api/admin/supplier-settings'),

  updateSupplierSettings: (data) =>
    api.put('/api/admin/supplier-settings', data),
}

// ============================================================
// SITE INFO API (Public)
// ============================================================

export const siteAPI = {
  getInfo: () =>
    api.get('/api/info'),
}

export default api
