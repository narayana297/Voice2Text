import { api } from './api'

export interface AuthResponse {
  token: string
  userId: string
  email: string
}

export interface LoginRequest {
  email: string
  password: string
}

export interface RegisterRequest {
  email: string
  password: string
}

export async function login(request: LoginRequest) {
  const { data } = await api.post<AuthResponse>('/api/auth/login', request)
  return data
}

export async function register(request: RegisterRequest) {
  const { data } = await api.post<AuthResponse>('/api/auth/register', request)
  return data
}
