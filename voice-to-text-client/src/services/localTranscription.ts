import type { TranscriptLine } from '../types'

type ProgressMessage = 'transcribing' | 'done'

interface WhisperChunk {
  text?: string
  timestamp?: [number | null, number | null]
}

interface WhisperResult {
  text?: string
  chunks?: WhisperChunk[]
}

interface AudioSegment {
  start: number
  end: number
  text: string
}

interface VoiceFeature {
  energy: number
  zeroCrossingRate: number
}

export async function transcribeRecordingLocally(
  sessionId: string,
  audioBlob: Blob,
  onProgress: (message: ProgressMessage) => void,
): Promise<TranscriptLine[]> {
  onProgress('transcribing')
  const audio = await decodeToMono16Khz(audioBlob)

  const result = await runWorker(audio.samples, sessionId)

  const segments = toSegments(result, audio.durationSeconds).filter((s) => !isSilenceChunk(s.text))
  const lines = segments.map((segment, index) => {
    const diarizedSpeaker = assignSpeaker(audio.samples, audio.sampleRate, segment, index)
    return {
      id: crypto.randomUUID(),
      sessionId,
      timestamp: formatTimestamp(segment.start),
      diarizedSpeaker,
      speaker: diarizedSpeaker,
      text: segment.text,
      confidence: 0.8,
    }
  })

  onProgress('done')
  return lines
}

function runWorker(samples: Float32Array, sessionId: string): Promise<WhisperResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL('../workers/transcribe.worker.ts', import.meta.url),
      { type: 'module' },
    )

    const id = crypto.randomUUID()

    worker.onmessage = (e) => {
      if (e.data.id !== id) return
      worker.terminate()
      if (e.data.error) {
        reject(new Error(e.data.error))
      } else {
        resolve(e.data.result as WhisperResult)
      }
    }

    worker.onerror = (err) => {
      worker.terminate()
      reject(new Error(err.message || 'Worker error'))
    }

    const buffer = samples.buffer.slice(samples.byteOffset, samples.byteOffset + samples.byteLength)
    worker.postMessage({ id, audioData: buffer, sampleRate: 16000, sessionId }, [buffer])
  })
}

async function decodeToMono16Khz(audioBlob: Blob) {
  const sourceContext = new AudioContext()
  const arrayBuffer = await audioBlob.arrayBuffer()
  const decoded = await sourceContext.decodeAudioData(arrayBuffer.slice(0))
  const source = decoded.numberOfChannels > 1
    ? mixDown(decoded)
    : decoded.getChannelData(0)
  await sourceContext.close()

  const sampleRate = 16000
  const samples = resample(source, decoded.sampleRate, sampleRate)
  return {
    samples,
    sampleRate,
    durationSeconds: samples.length / sampleRate,
  }
}

function mixDown(buffer: AudioBuffer) {
  const output = new Float32Array(buffer.length)
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel)
    for (let i = 0; i < data.length; i += 1) {
      output[i] += data[i] / buffer.numberOfChannels
    }
  }

  return output
}

function resample(input: Float32Array, sourceRate: number, targetRate: number) {
  if (sourceRate === targetRate) {
    return input
  }

  const ratio = sourceRate / targetRate
  const outputLength = Math.round(input.length / ratio)
  const output = new Float32Array(outputLength)
  for (let i = 0; i < outputLength; i += 1) {
    const sourceIndex = i * ratio
    const left = Math.floor(sourceIndex)
    const right = Math.min(left + 1, input.length - 1)
    const weight = sourceIndex - left
    output[i] = input[left] * (1 - weight) + input[right] * weight
  }

  return output
}

function toSegments(result: WhisperResult, durationSeconds: number): AudioSegment[] {
  const chunks = result.chunks
    ?.map((chunk) => ({
      start: chunk.timestamp?.[0] ?? 0,
      end: chunk.timestamp?.[1] ?? durationSeconds,
      text: chunk.text?.trim() ?? '',
    }))
    .filter((chunk) => chunk.text)

  if (chunks?.length) {
    return chunks
  }

  const text = result.text?.trim()
  return text ? [{ start: 0, end: durationSeconds, text }] : []
}

const speakerProfiles: VoiceFeature[] = []

function assignSpeaker(samples: Float32Array, sampleRate: number, segment: AudioSegment, fallbackIndex: number) {
  const feature = extractVoiceFeature(samples, sampleRate, segment.start, segment.end)
  const match = speakerProfiles
    .map((profile, index) => ({ index, distance: distance(profile, feature) }))
    .sort((a, b) => a.distance - b.distance)[0]

  if (!match || (match.distance > 0.22 && speakerProfiles.length < 3)) {
    speakerProfiles.push(feature)
    return `Person ${speakerProfiles.length}`
  }

  return `Person ${Math.min(match.index + 1, 3) || ((fallbackIndex % 3) + 1)}`
}

function extractVoiceFeature(samples: Float32Array, sampleRate: number, startSeconds: number, endSeconds: number): VoiceFeature {
  const start = Math.max(0, Math.floor(startSeconds * sampleRate))
  const end = Math.min(samples.length, Math.max(start + 1, Math.floor(endSeconds * sampleRate)))
  let energy = 0
  let crossings = 0

  for (let i = start; i < end; i += 1) {
    const value = samples[i]
    energy += value * value
    if (i > start && Math.sign(samples[i - 1]) !== Math.sign(value)) {
      crossings += 1
    }
  }

  const length = end - start
  return {
    energy: Math.sqrt(energy / length),
    zeroCrossingRate: crossings / length,
  }
}

function distance(left: VoiceFeature, right: VoiceFeature) {
  return Math.abs(left.energy - right.energy) * 3 + Math.abs(left.zeroCrossingRate - right.zeroCrossingRate) * 10
}

function isSilenceChunk(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return true
  if (trimmed.length < 2) return true
  if (trimmed.length < 3 && /^\W+$/.test(trimmed)) return true
  return false
}

function formatTimestamp(seconds: number) {
  const wholeSeconds = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(wholeSeconds / 3600)
  const minutes = Math.floor((wholeSeconds % 3600) / 60)
  const secs = wholeSeconds % 60
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
}
