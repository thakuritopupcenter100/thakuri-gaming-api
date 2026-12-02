import { createContext, useContext, useState, useEffect } from 'react'
import { authAPI } from '../services/api.js'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    checkAuthSession()
  }, [])

  function checkAuthSession() {
    const token = localStorage.getItem('tk_token')
    const userStr = localStorage.getItem('tk_user')
    if (token && userStr) {
      try {
        const user = JSON.parse(userStr)
        setCurrentUser(user)
        fetchUserProfile()
      } catch {
        logout()
      }
    }
    setLoading(false)
  }

  async function fetchUserProfile() {
    const token = localStorage.getItem('tk_token')
    if (!token) return
    try {
      const { data } = await authAPI.getProfile()
      if (data.success) {
        setCurrentUser(data.user)
        localStorage.setItem('tk_user', JSON.stringify(data.user))
      }
    } catch {}
  }

  async function login(email, password) {
    try {
      const { data } = await authAPI.login(email, password)
      if (data.success) {
        localStorage.setItem('tk_token', data.token)
        localStorage.setItem('tk_user', JSON.stringify(data.user))
        setCurrentUser(data.user)
      }
      return data
    } catch (err) {
      return err.response?.data || { success: false, error: 'Network error' }
    }
  }

  async function register(name, email, phone, password) {
    try {
      const { data } = await authAPI.register(name, email, phone, password)
      if (data.success) {
        localStorage.setItem('tk_token', data.token)
        localStorage.setItem('tk_user', JSON.stringify(data.user))
        setCurrentUser(data.user)
      }
      return data
    } catch (err) {
      return err.response?.data || { success: false, error: 'Network error' }
    }
  }

  function logout() {
    localStorage.removeItem('tk_token')
    localStorage.removeItem('tk_user')
    setCurrentUser(null)
  }

  return (
    <AuthContext.Provider value={{ currentUser, loading, login, register, logout, fetchUserProfile }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
