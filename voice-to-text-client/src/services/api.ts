import axios from 'axios'
import type { AudioSourceType, SessionResponse, TranscriptLine } from '../types'

export const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? 'https://apivoicetext.runasp.net'

export const api = axios.create({
  baseURL: apiBaseUrl,
  timeout: 30000,
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('voice_to_text_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && !error.config?.url?.includes('/api/auth/')) {
      const hadToken = !!localStorage.getItem('voice_to_text_token')
      localStorage.removeItem('voice_to_text_token')
      localStorage.removeItem('voice_to_text_user')
      if (hadToken && !window.location.pathname.startsWith('/login')) {
        sessionStorage.setItem('auth_redirect', 'session_expired')
        window.location.assign('/login')
      }
    }
    return Promise.reject(error)
  },
)

interface ApiErrorPayload {
  Message?: string
  message?: string
}

export function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    const payload = (error as any).response?.data as ApiErrorPayload | undefined
    const message = payload?.Message ?? payload?.message
    if (message) return message
    const status: number | undefined = (error as any).response?.status
    if (status === 401) return 'Invalid email or password.'
    if (status === 409) return 'This email is already registered. Try signing in instead.'
    if (status && status >= 500) return 'Something went wrong on the server. Please try again.'
    if ((error as any).response === undefined) return 'Unable to reach the server. Check your connection and try again.'
  }
  return fallback
}

export async function startSession(input: { microphoneId?: string; microphoneLabel?: string; audioSourceType: AudioSourceType; meetingTitle?: string; participants: string[] }) {
  const { data } = await api.post<SessionResponse>('/api/session/start', input)
  return data
}

export async function stopSession(id: string) {
  const { data } = await api.post<SessionResponse>('/api/session/stop', null, { params: { id } })
  return data
}

export async function pauseSession(id: string) {
  const { data } = await api.post<SessionResponse>('/api/session/pause', null, { params: { id } })
  return data
}

export async function resumeSession(id: string) {
  const { data } = await api.post<SessionResponse>('/api/session/resume', null, { params: { id } })
  return data
}

export async function updateTranscript(id: string, lines: TranscriptLine[]) {
  const { data } = await api.put<SessionResponse>(`/api/session/${id}/transcript`, { lines })
  return data
}

export async function updateParticipants(id: string, participants: string[]) {
  const { data } = await api.put<SessionResponse>(`/api/session/${id}/participants`, { participants })
  return data
}

export async function updateSpeakerMap(id: string, speakerMap: Record<string, string>) {
  const { data } = await api.put<SessionResponse>(`/api/session/${id}/speaker-map`, { speakerMap })
  return data
}

export function downloadUrl(id: string, format: 'audio' | 'docx' | 'transcript') {
  return `${apiBaseUrl}/api/download/${format}/${id}`
}

const formatExtensions = { audio: 'webm', docx: 'docx', transcript: 'txt' } as const

export async function downloadSessionFile(id: string, format: 'audio' | 'docx' | 'transcript') {
  const response = await api.get(`/api/download/${format}/${id}`, { responseType: 'blob' })
  const disposition = response.headers['content-disposition']
  const filenameMatch = disposition?.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/)
  const filename = filenameMatch ? decodeURIComponent(filenameMatch[1]) : `${id}-${format}.${formatExtensions[format]}`
  const url = URL.createObjectURL(response.data)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export async function uploadFinalAudio(id: string, blob: Blob) {
  const formData = new FormData()
  formData.append('file', blob, `recording-${id}.webm`)
  await api.post('/api/audio/uploadFinal', formData, {
    params: { sessionId: id },
  })
}
