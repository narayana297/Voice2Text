import { useEffect, useState } from 'react'
import { Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Stack, Typography } from '@mui/material'
import DeleteIcon from '@mui/icons-material/Delete'
import DownloadIcon from '@mui/icons-material/Download'
import { useNavigate } from 'react-router-dom'
import { api } from '../services/api'
import type { SessionResponse } from '../types'

export function HistoryPage() {
  const navigate = useNavigate()
  const [sessions, setSessions] = useState<SessionResponse[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()

  useEffect(() => {
    const fetch = async () => {
      try {
        const { data } = await api.get<SessionResponse[]>('/api/session')
        setSessions(data)
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to load sessions.')
      } finally {
        setLoading(false)
      }
    }
    void fetch()
  }, [])

  const handleDelete = async (id: string) => {
    try {
      await api.delete(`/api/session/${id}`)
      setSessions((prev) => prev.filter((s) => s.id !== id))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete session.')
    }
  }

  const formatExtensions = { audio: 'webm', docx: 'docx', transcript: 'txt' } as const

  const handleDownload = async (id: string, format: 'audio' | 'docx' | 'transcript') => {
    try {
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
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Download failed.'
      console.error('[HistoryPage] download error:', err)
      setError(message)
    }
  }

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    )
  }

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', p: 2 }}>
      <Typography variant="h5" sx={{ mb: 2 }}>Session History</Typography>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {!sessions.length && (
        <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
          No sessions yet. <Button onClick={() => navigate('/', { replace: true })}>Start a new recording</Button>
        </Typography>
      )}
      <Stack spacing={2}>
        {sessions.map((session) => (
          <Card key={session.id} variant="outlined">
            <CardContent>
              <Stack direction="row" spacing={2} sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <Box>
                  <Typography variant="subtitle1">{session.meetingTitle || 'Untitled Meeting'}</Typography>
                  <Stack direction="row" spacing={1} sx={{ mt: 0.5, alignItems: 'center' }}>
                    <Chip size="small" label={session.status} color={session.status === 'Completed' ? 'success' : 'default'} />
                    <Typography variant="caption" color="text.secondary">{new Date(session.startTime).toLocaleString()}</Typography>
                    <Typography variant="caption" color="text.secondary">Lines: {session.transcript?.length ?? 0}</Typography>
                  </Stack>
                </Box>
                <Stack direction="row" spacing={1}>
                  {(['audio', 'docx', 'transcript'] as const).map((format) => (
                    <Button key={format} size="small" startIcon={<DownloadIcon />} onClick={() => void handleDownload(session.id, format)} variant="outlined">
                      {format === 'transcript' ? 'Transcript' : format.toUpperCase()}
                    </Button>
                  ))}
                  <Button size="small" color="error" startIcon={<DeleteIcon />} onClick={() => void handleDelete(session.id)}>Delete</Button>
                </Stack>
              </Stack>
            </CardContent>
          </Card>
        ))}
      </Stack>
    </Box>
  )
}
