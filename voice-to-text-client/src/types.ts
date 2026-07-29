export type RecordingStatus = 'Idle' | 'Recording' | 'Paused' | 'Completed' | 'Cancelled'
export type AudioSourceType = 'Microphone' | 'SystemAudio'

export interface TranscriptLine {
  id: string
  sessionId: string
  timestamp: string
  diarizedSpeaker: string
  speaker: string
  text: string
  confidence: number
}

export interface SessionResponse {
  id: string
  meetingTitle?: string
  audioSourceType: AudioSourceType
  participants: string[]
  speakerMap: Record<string, string>
  startTime: string
  endTime?: string
  duration: string
  status: RecordingStatus
  recordingPath?: string
  transcript: TranscriptLine[]
}
