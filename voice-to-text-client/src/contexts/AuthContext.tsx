import { createContext, useCallback, useMemo, useState, type ReactNode } from 'react'
import type { AuthResponse } from '../services/auth'
import * as authService from '../services/auth'

export interface AuthContextValue {
  user: { userId: string; email: string } | null
  token: string | null
  login: (email: string, password: string) => Promise<void>
  register: (email: string, password: string) => Promise<void>
  logout: () => void
  isAuthenticated: boolean
}

export const AuthContext = createContext<AuthContextValue | null>(null)

const TOKEN_KEY = 'voice_to_text_token'
const USER_KEY = 'voice_to_text_user'

function isTokenExpired(token: string): boolean {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]))
    return typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()
  } catch {
    return true
  }
}

function loadToken(): string | null {
  const token = localStorage.getItem(TOKEN_KEY)
  if (token && isTokenExpired(token)) {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
    return null
  }
  return token
}

function loadUser(): { userId: string; email: string } | null {
  const raw = localStorage.getItem(USER_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(loadToken)
  const [user, setUser] = useState<{ userId: string; email: string } | null>(loadUser)

  const login = useCallback(async (email: string, password: string) => {
    const response: AuthResponse = await authService.login({ email, password })
    localStorage.setItem(TOKEN_KEY, response.token)
    localStorage.setItem(USER_KEY, JSON.stringify({ userId: response.userId, email: response.email }))
    setToken(response.token)
    setUser({ userId: response.userId, email: response.email })
  }, [])

  const register = useCallback(async (email: string, password: string) => {
    const response: AuthResponse = await authService.register({ email, password })
    localStorage.setItem(TOKEN_KEY, response.token)
    localStorage.setItem(USER_KEY, JSON.stringify({ userId: response.userId, email: response.email }))
    setToken(response.token)
    setUser({ userId: response.userId, email: response.email })
  }, [])

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
    setToken(null)
    setUser(null)
  }, [])

  const value = useMemo(() => ({
    user,
    token,
    login,
    register,
    logout,
    isAuthenticated: !!token,
  }), [user, token, login, register, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
