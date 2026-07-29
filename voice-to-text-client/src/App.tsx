import { useMemo, useRef, useState } from 'react'
import { Alert, AppBar, Box, Button, Chip, CircularProgress, CssBaseline, Divider, IconButton, LinearProgress, MenuItem, Paper, Stack, TextField, ThemeProvider, Toolbar, Tooltip, Typography, ToggleButton, ToggleButtonGroup, createTheme } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import DeleteIcon from '@mui/icons-material/Delete'
import DownloadIcon from '@mui/icons-material/Download'
import GroupsIcon from '@mui/icons-material/Groups'
import PauseIcon from '@mui/icons-material/Pause'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import RefreshIcon from '@mui/icons-material/Refresh'
import StopIcon from '@mui/icons-material/Stop'
import { useAudioLevel } from './hooks/useAudioLevel'
import { useMicrophones } from './hooks/useMicrophones'
import { useRecorder } from './hooks/useRecorder'
import { useNavigate } from 'react-router-dom'
import { downloadSessionFile, pauseSession, resumeSession, startSession, stopSession, updateParticipants, updateSpeakerMap, updateTranscript, uploadFinalAudio } from './services/api'
import { useAuth } from './hooks/useAuth'
import { transcribeRecordingLocally } from './services/localTranscription'
import { createTranscriptConnection } from './services/transcriptHub'
import type { AudioSourceType, SessionResponse, TranscriptLine } from './types'

const theme = createTheme({
  palette: {
    primary: { main: '#2155d6' },
    secondary: { main: '#0f8f7a' },
    background: { default: '#f4f6f8', paper: '#ffffff' },
  },
  shape: { borderRadius: 8 },
  typography: { fontFamily: 'Inter, Segoe UI, Arial, sans-serif', h6: { fontWeight: 700 } },
})

const formatSeconds = (seconds: number) => new Date(seconds * 1000).toISOString().substring(11, 19)

function App() {
  const navigate = useNavigate()
  const { user, logout } = useAuth()
  const microphones = useMicrophones()
  const recorder = useRecorder()
  const level = useAudioLevel(recorder.stream)
  const [session, setSession] = useState<SessionResponse>()
  const [audioSourceType, setAudioSourceType] = useState<AudioSourceType>('SystemAudio')
  const [meetingTitle, setMeetingTitle] = useState('')
  const [participantDraft, setParticipantDraft] = useState('')
  const [participants, setParticipants] = useState<string[]>([])
  const [speakerMap, setSpeakerMap] = useState<Record<string, string>>({})
  const [transcript, setTranscript] = useState<TranscriptLine[]>([])
  const [search, setSearch] = useState('')
  const [error, setError] = useState<string>()
  const [isTranscribing, setIsTranscribing] = useState(false)
  const [transcriptViewMode, setTranscriptViewMode] = useState<'flat' | 'chat'>('flat')
  const connectionRef = useRef<ReturnType<typeof createTranscriptConnection> | null>(null)

  const filteredTranscript = useMemo(
    () => transcript.filter((line) => line.text.toLowerCase().includes(search.toLowerCase()) || line.speaker.toLowerCase().includes(search.toLowerCase())),
    [search, transcript],
  )
  const diarizedSpeakers = useMemo(
    () => Array.from(new Set(transcript.map((line) => line.diarizedSpeaker || line.speaker))).sort(),
    [transcript],
  )
  const wordCount = useMemo(
    () => transcript.reduce((total, line) => total + line.text.split(/\s+/).filter(Boolean).length, 0),
    [transcript],
  )
  const uniqueSpeakers = useMemo(
    () => Array.from(new Set(transcript.map((l) => l.speaker).filter(Boolean))),
    [transcript],
  )
  const chatGroups = useMemo(() => {
    return filteredTranscript.reduce<{ speaker: string; lines: TranscriptLine[] }[]>((groups, line) => {
      const last = groups[groups.length - 1]
      if (last && last.speaker === line.speaker) {
        last.lines.push(line)
      } else {
        groups.push({ speaker: line.speaker, lines: [line] })
      }
      return groups
    }, [])
  }, [filteredTranscript])

  const addParticipant = async () => {
    const name = participantDraft.trim()
    if (!name || participants.some((participant) => participant.toLowerCase() === name.toLowerCase())) return
    const nextParticipants = [...participants, name]
    setParticipants(nextParticipants)
    setParticipantDraft('')
    if (session) {
      const updated = await updateParticipants(session.id, nextParticipants)
      setSession(updated)
    }
  }

  const removeParticipant = async (name: string) => {
    const nextParticipants = participants.filter((participant) => participant !== name)
    const nextSpeakerMap = Object.fromEntries(Object.entries(speakerMap).filter(([, mappedName]) => mappedName !== name))
    setParticipants(nextParticipants)
    setSpeakerMap(nextSpeakerMap)
    setTranscript((items) => items.map((line) => {
      const mapped = nextSpeakerMap[line.diarizedSpeaker]
      return mapped ? { ...line, speaker: mapped } : line.diarizedSpeaker ? { ...line, speaker: line.diarizedSpeaker } : line
    }))
    if (session) {
      const updatedParticipants = await updateParticipants(session.id, nextParticipants)
      const updated = await updateSpeakerMap(session.id, nextSpeakerMap)
      setSession({ ...updatedParticipants, ...updated })
    }
  }

  const applySpeakerMap = async (diarizedSpeaker: string, mappedSpeaker: string) => {
    const nextSpeakerMap = { ...speakerMap }
    if (mappedSpeaker) {
      nextSpeakerMap[diarizedSpeaker] = mappedSpeaker
    } else {
      delete nextSpeakerMap[diarizedSpeaker]
    }

    setSpeakerMap(nextSpeakerMap)
    setTranscript((items) => items.map((line) => line.diarizedSpeaker === diarizedSpeaker
      ? { ...line, speaker: mappedSpeaker || line.diarizedSpeaker }
      : line))

    if (session) {
      const updated = await updateSpeakerMap(session.id, nextSpeakerMap)
      setSession(updated)
      setTranscript(updated.transcript)
    }
  }

  const beginRecording = async () => {
    try {
      if (audioSourceType === 'Microphone') {
        await microphones.refresh(true)
      }

      const nextSession = await startSession({
        microphoneId: microphones.selectedDevice?.deviceId,
        microphoneLabel: microphones.selectedDevice?.label,
        audioSourceType,
        meetingTitle,
        participants,
      })
      setSession(nextSession)
      setSpeakerMap(nextSession.speakerMap ?? {})
      setTranscript([])
      const connection = createTranscriptConnection((line) => {
        setTranscript((current) => {
          const mappedSpeaker = speakerMap[line.diarizedSpeaker]
          return [...current, mappedSpeaker ? { ...line, speaker: mappedSpeaker } : line]
        })
      })
      await connection.start()
      await connection.invoke('JoinSession', nextSession.id)
      connectionRef.current = connection
      await recorder.start(audioSourceType, microphones.selectedDeviceId, connection, nextSession.id)
      setError(undefined)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Recording could not be started.'
      setError(message.includes('Network Error')
        ? 'Cannot reach the backend API at http://localhost:5238. Start the API with: dotnet run --project VoiceToText.Api'
        : message)
    }
  }

  const pauseRecording = async () => {
    if (!session) return
    recorder.pause()
    setSession(await pauseSession(session.id))
  }

  const resumeRecording = async () => {
    if (!session) return
    recorder.resume()
    setSession(await resumeSession(session.id))
  }

  const finishRecording = async () => {
    if (!session) return
    setIsTranscribing(true)
    setError(undefined)
    try {
      const audioBlob = await recorder.stop()
      console.log('[finishRecording] audio blob size:', audioBlob.size)
      await uploadFinalAudio(session.id, audioBlob)
      console.log('[finishRecording] uploadFinalAudio ok')
      const localLines = await transcribeRecordingLocally(session.id, audioBlob, () => {})
      console.log('[finishRecording] local lines:', localLines.length)
      const mappedLines = localLines.map((line) => {
        const mappedSpeaker = speakerMap[line.diarizedSpeaker]
        return mappedSpeaker ? { ...line, speaker: mappedSpeaker } : line
      })
      const updated = await updateTranscript(session.id, mappedLines)
      console.log('[finishRecording] updateTranscript ok')
      const completed = await stopSession(session.id)
      console.log('[finishRecording] stopSession ok')
      setTranscript(updated.transcript)
      setSession({ ...completed, transcript: updated.transcript })
      await connectionRef.current?.stop()
    } catch (err) {
      console.error('[finishRecording] error:', err)
      setError(err instanceof Error ? err.message : 'Transcription failed. Please try again.')
    } finally {
      setIsTranscribing(false)
    }
  }

  const saveEdits = async () => {
    if (!session) return
    const updated = await updateTranscript(session.id, transcript)
    setSession(updated)
    setTranscript(updated.transcript)
  }

  const copyAll = async () => {
    await navigator.clipboard.writeText(transcript.map((line) => `${line.timestamp} ${line.speaker}: ${line.text}`).join('\n'))
  }

  const resetAll = async () => {
    await connectionRef.current?.stop()
    connectionRef.current = null
    await recorder.cancel()
    setSession(undefined)
    setTranscript([])
    setSpeakerMap({})
    setParticipants([])
    setParticipantDraft('')
    setMeetingTitle('')
    setSearch('')
    setError(undefined)
    setIsTranscribing(false)
    setTranscriptViewMode('flat')
  }

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
        <AppBar position="static" color="inherit" elevation={1}>
          <Toolbar sx={{ gap: 2 }}>
            <GroupsIcon color="primary" />
            <Typography variant="h6" sx={{ flexGrow: 1 }}>{meetingTitle || 'Teams Meeting Transcriber'}</Typography>
            <Chip label={connectionRef.current?.state ?? 'Disconnected'} color={connectionRef.current?.state === 'Connected' ? 'success' : 'default'} />
            <Chip label={audioSourceType === 'SystemAudio' ? 'Teams/System Audio' : 'Microphone'} color="primary" variant="outlined" />
            <Chip label={recorder.status} color={recorder.status === 'Recording' ? 'error' : 'default'} />
            <Chip label={formatSeconds(recorder.elapsedSeconds)} variant="outlined" />
            {session && !isTranscribing && (
              <Button color="inherit" startIcon={<AddIcon />} onClick={resetAll}>New Meeting</Button>
            )}
            <Box sx={{ flexGrow: 1 }} />
            <Button color="inherit" onClick={() => navigate('/history', { replace: true })}>History</Button>
            <Chip label={user?.email} variant="outlined" size="small" />
            <Button color="inherit" onClick={() => { logout(); navigate('/login', { replace: true }) }}>Logout</Button>
          </Toolbar>
        </AppBar>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '340px minmax(0, 1fr) 340px' }, gap: 2, p: 2 }}>
          <Paper sx={{ p: 2 }}>
            <Stack spacing={2}>
              <Typography variant="h6">Meeting Setup</Typography>
              <TextField label="Meeting title" value={meetingTitle} onChange={(event) => setMeetingTitle(event.target.value)} fullWidth />
              <ToggleButtonGroup
                exclusive
                fullWidth
                value={audioSourceType}
                onChange={(_, value: AudioSourceType | null) => value && setAudioSourceType(value)}
              >
                <ToggleButton value="SystemAudio">Teams/System Audio</ToggleButton>
                <ToggleButton value="Microphone">Microphone</ToggleButton>
              </ToggleButtonGroup>
              {audioSourceType === 'SystemAudio' && (
                <Alert severity="info">
                  When recording starts, choose the Teams tab/window/screen and enable audio sharing. If your browser cannot share Teams audio, use a virtual audio input and switch to Microphone mode.
                </Alert>
              )}
              <Alert severity="success">
                Transcription uses a free local Whisper model in this browser after Stop. No Azure key or paid subscription is required.
              </Alert>
              {audioSourceType === 'Microphone' && microphones.permissionState === 'Denied' && (
                <Alert severity="warning">
                  Microphone permission is blocked or dismissed. Click the browser lock icon near the address bar, allow microphone access, then press refresh.
                </Alert>
              )}

              <Divider />
              <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                <Typography variant="h6">Microphone</Typography>
                <Tooltip title="Refresh microphones"><IconButton onClick={() => void microphones.refresh(true)}><RefreshIcon /></IconButton></Tooltip>
              </Stack>
              <TextField select label="Input device" value={microphones.selectedDeviceId} onChange={(event) => microphones.setSelectedDeviceId(event.target.value)} fullWidth disabled={audioSourceType === 'SystemAudio'}>
                {microphones.devices.map((device, index) => (
                  <MenuItem key={device.deviceId || index} value={device.deviceId}>
                    {device.label || `Microphone ${index + 1}`}{index === 0 ? ' (Default)' : ''}
                  </MenuItem>
                ))}
              </TextField>
              <Box>
                <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                  <Typography variant="body2">Input level</Typography>
                  <Typography variant="body2">{microphones.permissionState}</Typography>
                </Stack>
                <LinearProgress variant="determinate" value={level} sx={{ mt: 1, height: 8, borderRadius: 1 }} />
              </Box>
              {microphones.error && <Alert severity="warning">{microphones.error}</Alert>}
              {error && <Alert severity="error" action={isTranscribing ? undefined : <Button color="inherit" size="small" onClick={() => { setError(undefined); void finishRecording() }}>Retry</Button>}>{error}</Alert>}
              {isTranscribing && (
                <Box sx={{ textAlign: 'center', py: 2 }}>
                  <CircularProgress size={40} />
                  <Typography variant="body2" sx={{ mt: 1, color: 'text.secondary' }}>
                    Transcribing audio... This may take a few minutes.
                  </Typography>
                </Box>
              )}

              <Divider />
              <Typography variant="h6">Recording Controls</Typography>
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                <Button startIcon={<PlayArrowIcon />} variant="contained" disabled={recorder.status === 'Recording' || isTranscribing} onClick={beginRecording}>Start</Button>
                <Button startIcon={<PauseIcon />} disabled={recorder.status !== 'Recording' || isTranscribing} onClick={pauseRecording}>Pause</Button>
                <Button startIcon={<PlayArrowIcon />} disabled={recorder.status !== 'Paused' || isTranscribing} onClick={resumeRecording}>Resume</Button>
                <Button startIcon={<StopIcon />} color="error" disabled={!session || recorder.status === 'Idle' || isTranscribing} onClick={finishRecording}>Stop</Button>
                <Button color="inherit" onClick={() => { recorder.cancel(); setTranscript([]) }}>Cancel</Button>
              </Stack>
            </Stack>
          </Paper>

          <Paper sx={{ p: 2, minHeight: 680 }}>
            <Stack spacing={2} sx={{ height: '100%' }}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
                <Typography variant="h6" sx={{ flexGrow: 1 }}>Live Transcript</Typography>
                <ToggleButtonGroup
                  size="small"
                  exclusive
                  value={transcriptViewMode}
                  onChange={(_, value: 'flat' | 'chat' | null) => value && setTranscriptViewMode(value)}
                >
                  <ToggleButton value="flat">Flat</ToggleButton>
                  <ToggleButton value="chat">Chat</ToggleButton>
                </ToggleButtonGroup>
                <TextField size="small" label="Search transcript" value={search} onChange={(event) => setSearch(event.target.value)} />
                <Button startIcon={<ContentCopyIcon />} onClick={copyAll} disabled={!transcript.length || isTranscribing}>Copy All</Button>
                <Button onClick={saveEdits} disabled={!session || isTranscribing}>Save Edits</Button>
              </Stack>
              <Box sx={{ overflow: 'auto', pr: 1, flex: 1 }}>
                <Stack spacing={1.5}>
                  {!filteredTranscript.length && (
                    <Box sx={{ py: 12, textAlign: 'center', color: 'text.secondary' }}>
                      <Typography>No transcript lines yet.</Typography>
                    </Box>
                  )}
                  {transcriptViewMode === 'chat' && uniqueSpeakers.length >= 1 && uniqueSpeakers.length <= 2 ? chatGroups.map((group) => {
                    const isLeft = group.speaker === uniqueSpeakers[0]
                    return (
                      <Box key={group.lines[0].id} sx={{ display: 'flex', justifyContent: isLeft ? 'flex-start' : 'flex-end' }}>
                        <Paper
                          sx={{
                            maxWidth: '70%',
                            p: 1.5,
                            borderRadius: 2,
                            bgcolor: isLeft ? '#e8e8e8' : '#2155d6',
                            color: isLeft ? 'inherit' : 'white',
                          }}
                        >
                          {group.lines.map((line, idx) => (
                            <TextField
                              key={line.id}
                              multiline
                              fullWidth
                              value={line.text}
                              onChange={(event) => setTranscript((items) => items.map((item) => item.id === line.id ? { ...item, text: event.target.value } : item))}
                              sx={{
                                '& fieldset': { border: 'none' },
                                '& .MuiInputBase-input': { color: isLeft ? 'inherit' : 'white' },
                                ...(idx < group.lines.length - 1 ? { mb: 1 } : {}),
                              }}
                            />
                          ))}
                        </Paper>
                      </Box>
                    )
                  }) : chatGroups.map((group) => (
                    <Paper key={group.lines[0].id} variant="outlined" sx={{ p: 1.5 }}>
                      <Stack direction="row" spacing={1} useFlexGap sx={{ mb: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Chip size="small" label={group.lines[0].timestamp.substring(0, 8)} />
                        <Chip size="small" label={group.lines[0].diarizedSpeaker || group.lines[0].speaker} variant="outlined" />
                        <TextField
                          size="small"
                          label="Speaker"
                          value={group.lines[0].speaker}
                          onChange={(event) => {
                            const ids = new Set(group.lines.map((l) => l.id))
                            setTranscript((items) => items.map((item) => ids.has(item.id) ? { ...item, speaker: event.target.value } : item))
                          }}
                          sx={{ width: 180 }}
                        />
                        <Chip size="small" label={`${Math.round(group.lines[0].confidence * 100)}%`} color="secondary" variant="outlined" />
                      </Stack>
                      {group.lines.map((line, idx) => (
                        <TextField
                          key={line.id}
                          multiline
                          fullWidth
                          value={line.text}
                          onChange={(event) => setTranscript((items) => items.map((item) => item.id === line.id ? { ...item, text: event.target.value } : item))}
                          sx={{ ...(idx < group.lines.length - 1 ? { mb: 1 } : {}), minRows: 1 }}
                        />
                      ))}
                    </Paper>
                  ))}
                </Stack>
              </Box>
            </Stack>
          </Paper>

          <Paper sx={{ p: 2 }}>
            <Stack spacing={2}>
              <Typography variant="h6">Participants</Typography>
              <Stack direction="row" spacing={1}>
                <TextField
                  size="small"
                  label="Participant name"
                  value={participantDraft}
                  onChange={(event) => setParticipantDraft(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') void addParticipant() }}
                  fullWidth
                />
                <Tooltip title="Add participant"><IconButton color="primary" onClick={addParticipant}><AddIcon /></IconButton></Tooltip>
              </Stack>
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                {participants.map((participant) => (
                  <Chip key={participant} label={participant} onDelete={() => void removeParticipant(participant)} />
                ))}
                {!participants.length && <Typography variant="body2" color="text.secondary">Add expected speakers before recording.</Typography>}
              </Stack>

              <Divider />
              <Typography variant="h6">Speaker Mapping</Typography>
              <Stack spacing={1}>
                {diarizedSpeakers.map((diarizedSpeaker) => (
                  <TextField
                    key={diarizedSpeaker}
                    select
                    size="small"
                    label={diarizedSpeaker}
                    value={speakerMap[diarizedSpeaker] ?? ''}
                    onChange={(event) => void applySpeakerMap(diarizedSpeaker, event.target.value)}
                    fullWidth
                  >
                    <MenuItem value="">Unassigned</MenuItem>
                    {participants.map((participant) => <MenuItem key={participant} value={participant}>{participant}</MenuItem>)}
                  </TextField>
                ))}
                {!diarizedSpeakers.length && <Typography variant="body2" color="text.secondary">Speaker labels appear after Azure diarization returns transcript lines.</Typography>}
              </Stack>

              <Divider />
              <Typography variant="h6">Session Details</Typography>
              <Typography variant="body2">Session Id</Typography>
              <Typography variant="caption" sx={{ overflowWrap: 'anywhere' }}>{session?.id ?? 'Not started'}</Typography>
              <Stack direction="row" sx={{ justifyContent: 'space-between' }}><span>Lines</span><strong>{transcript.length}</strong></Stack>
              <Stack direction="row" sx={{ justifyContent: 'space-between' }}><span>Words</span><strong>{wordCount}</strong></Stack>
              <Stack direction="row" sx={{ justifyContent: 'space-between' }}><span>Duration</span><strong>{formatSeconds(recorder.elapsedSeconds)}</strong></Stack>

              <Divider />
              <Typography variant="h6">Downloads</Typography>
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                {(['audio', 'docx', 'transcript'] as const).map((format) => (
                  <Button key={format} disabled={!session || isTranscribing} onClick={() => session && void downloadSessionFile(session.id, format)} startIcon={<DownloadIcon />} variant="outlined">
                    {format === 'transcript' ? 'Transcript' : format.toUpperCase()}
                  </Button>
                ))}
              </Stack>
              <Button startIcon={<DeleteIcon />} color="error" disabled={!transcript.length || isTranscribing} onClick={() => setTranscript([])}>Delete Transcript</Button>
            </Stack>
          </Paper>
        </Box>
      </Box>
    </ThemeProvider>
  )
}

export default App
