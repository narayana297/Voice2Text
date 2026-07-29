import { useCallback, useRef, useState } from 'react'
import type * as signalR from '@microsoft/signalr'
import type { AudioSourceType, RecordingStatus } from '../types'

export function useRecorder() {
  const [status, setStatus] = useState<RecordingStatus>('Idle')
  const [stream, setStream] = useState<MediaStream>()
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const intervalRef = useRef<number | null>(null)
  const stopResolverRef = useRef<(() => void) | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const pendingUploadsRef = useRef<Promise<void>[]>([])

  const clearTimer = () => {
    if (intervalRef.current) {
      window.clearInterval(intervalRef.current)
      intervalRef.current = null
    }
  }

  const getSupportedMimeType = () => {
    const types = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus',
      'audio/mp4',
      '',
    ]
    for (const t of types) {
      if (!t || MediaRecorder.isTypeSupported(t)) return t
    }
    return ''
  }

  const start = useCallback(async (sourceType: AudioSourceType, deviceId: string, connection: signalR.HubConnection, sessionId: string) => {
    const nextStream = sourceType === 'SystemAudio'
      ? await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true })
      : await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { deviceId: { exact: deviceId } } : true })

    if (!nextStream.getAudioTracks().length) {
      nextStream.getTracks().forEach((track) => track.stop())
      throw new Error('No audio track was shared. Choose a Teams tab/window/screen and enable audio sharing, or use a virtual audio device as a microphone input.')
    }

    for (const track of nextStream.getAudioTracks()) {
      if (track.readyState === 'ended') {
        nextStream.getTracks().forEach((t) => t.stop())
        throw new Error('The selected audio source was closed or unavailable. Refresh devices and try again.')
      }
    }

    const mimeType = getSupportedMimeType()
    const options = mimeType ? { mimeType } : undefined

    const audioTracks = nextStream.getAudioTracks()
    const recorderStream = audioTracks.length > 0 && nextStream.getVideoTracks().length > 0
      ? new MediaStream([audioTracks[0]])
      : nextStream

    const recorder = new MediaRecorder(recorderStream, options)
    chunksRef.current = []
    pendingUploadsRef.current = []
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        chunksRef.current.push(event.data)
        const upload = event.data
          .arrayBuffer()
          .then((buffer) => connection.invoke('StreamAudioChunk', sessionId, toBase64(new Uint8Array(buffer))))
          .catch((error) => {
            console.error('Audio chunk upload failed', error)
          })
        pendingUploadsRef.current.push(upload)
      }
    }
    recorder.onerror = (event) => {
      console.error('MediaRecorder error:', event)
    }
    recorder.onstop = () => {
      stopResolverRef.current?.()
      stopResolverRef.current = null
    }
    try {
      recorder.start(750)
    } catch {
      try {
        recorder.start()
      } catch (err) {
        nextStream.getTracks().forEach((t) => t.stop())
        throw new Error(`MediaRecorder failed to start: ${err instanceof Error ? err.message : err}`)
      }
    }
    recorderRef.current = recorder
    setStream(nextStream)
    setElapsedSeconds(0)
    setStatus('Recording')
    intervalRef.current = window.setInterval(() => setElapsedSeconds((value) => value + 1), 1000)
  }, [])

  const pause = useCallback(() => {
    recorderRef.current?.pause()
    clearTimer()
    setStatus('Paused')
  }, [])

  const resume = useCallback(() => {
    recorderRef.current?.resume()
    intervalRef.current = window.setInterval(() => setElapsedSeconds((value) => value + 1), 1000)
    setStatus('Recording')
  }, [])

  const stop = useCallback(async () => {
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        stopResolverRef.current = resolve
        recorder.requestData()
        recorder.stop()
      })
    }
    await Promise.allSettled(pendingUploadsRef.current)
    stream?.getTracks().forEach((track) => track.stop())
    clearTimer()
    setStream(undefined)
    setStatus('Completed')
    return new Blob(chunksRef.current, { type: recorder?.mimeType || 'audio/webm' })
  }, [stream])

  const cancel = useCallback(async () => {
    await stop()
    setElapsedSeconds(0)
    setStatus('Cancelled')
  }, [stop])

  return { status, stream, elapsedSeconds, start, pause, resume, stop, cancel }
}

function toBase64(bytes: Uint8Array) {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }

  return btoa(binary)
}
