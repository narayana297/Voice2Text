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

interface ExpandedFeature {
  energy: number
  zeroCrossingRate: number
  spectralCentroid: number
  spectralRolloff: number
  pitch: number
  pitchConfidence: number
}

const FFT_SIZE = 1024
const MIN_PITCH_HZ = 50
const MAX_PITCH_HZ = 400

export async function transcribeRecordingLocally(
  sessionId: string,
  audioBlob: Blob,
  onProgress: (message: ProgressMessage) => void,
): Promise<TranscriptLine[]> {
  onProgress('transcribing')
  const audio = await decodeToMono16Khz(audioBlob)

  const result = await runWorker(audio.samples, sessionId)

  const segments = toSegments(result, audio.durationSeconds).filter((s) => !isSilenceChunk(s.text))
  const speakerLabels = assignSpeakers(audio.samples, audio.sampleRate, segments)
  const lines = segments.map((segment, index) => {
    const diarizedSpeaker = speakerLabels[index]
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

// ============================================================
// SPEAKER DIARIZATION — improved with spectral features + k-means
// ============================================================

function fft(re: number[], im: number[]): void {
  const n = re.length
  if (n <= 1) return
  const half = n >> 1
  const reEven: number[] = []
  const imEven: number[] = []
  const reOdd: number[] = []
  const imOdd: number[] = []
  for (let i = 0; i < half; i++) {
    reEven[i] = re[i * 2]
    imEven[i] = im[i * 2]
    reOdd[i] = re[i * 2 + 1]
    imOdd[i] = im[i * 2 + 1]
  }
  fft(reEven, imEven)
  fft(reOdd, imOdd)
  for (let k = 0; k < half; k++) {
    const angle = -2 * Math.PI * k / n
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const tRe = cos * reOdd[k] - sin * imOdd[k]
    const tIm = sin * reOdd[k] + cos * imOdd[k]
    re[k] = reEven[k] + tRe
    im[k] = imEven[k] + tIm
    re[k + half] = reEven[k] - tRe
    im[k + half] = imEven[k] - tIm
  }
}

function applyHannWindow(buffer: Float32Array): Float32Array {
  const n = buffer.length
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    out[i] = buffer[i] * 0.5 * (1 - Math.cos(2 * Math.PI * i / (n - 1)))
  }
  return out
}

function computeFrameFeatures(re: number[], im: number[], sampleRate: number): { centroid: number; rolloff: number; magnitudes: number[] } {
  const n = re.length
  const magnitudes = new Array(n / 2)
  let totalMag = 0
  let weightedFreq = 0
  for (let i = 0; i < n / 2; i++) {
    magnitudes[i] = Math.sqrt(re[i] * re[i] + im[i] * im[i])
    totalMag += magnitudes[i]
    const freq = i * sampleRate / n
    weightedFreq += freq * magnitudes[i]
  }
  const centroid = totalMag > 0 ? weightedFreq / totalMag : 0

  const cumEnergy = 0.85 * totalMag
  let accum = 0
  let rolloff = 0
  for (let i = 0; i < n / 2; i++) {
    accum += magnitudes[i]
    if (accum >= cumEnergy) {
      rolloff = i * sampleRate / n
      break
    }
  }

  return { centroid, rolloff, magnitudes }
}

function estimatePitch(samples: Float32Array, sampleRate: number): { pitch: number; confidence: number } {
  const minLag = Math.floor(sampleRate / MAX_PITCH_HZ)
  const maxLag = Math.ceil(sampleRate / MIN_PITCH_HZ)
  const n = samples.length

  if (n < maxLag + 1) return { pitch: 0, confidence: 0 }

  let energy = 0
  for (let i = 0; i < n; i++) energy += samples[i] * samples[i]
  if (energy < 1e-10) return { pitch: 0, confidence: 0 }

  let bestLag = 0
  let bestCorr = 0
  for (let lag = minLag; lag <= maxLag; lag++) {
    let correlation = 0
    for (let i = 0; i < n - lag; i++) {
      correlation += samples[i] * samples[i + lag]
    }
    correlation /= energy
    if (correlation > bestCorr) {
      bestCorr = correlation
      bestLag = lag
    }
  }

  if (bestLag > minLag && bestLag < maxLag && bestCorr > 0) {
    const prev = bestLag - 1
    const next = bestLag + 1
    let corrPrev = 0, corrNext = 0
    for (let i = 0; i < n - next; i++) {
      corrPrev += samples[i] * samples[i + prev]
      corrNext += samples[i] * samples[i + next]
    }
    corrPrev /= energy
    corrNext /= energy
    const a = corrPrev + corrNext - 2 * bestCorr
    if (a !== 0) {
      const delta = (corrPrev - corrNext) / (2 * a)
      const refinedLag = bestLag + delta
      if (refinedLag > 0) {
        return { pitch: sampleRate / refinedLag, confidence: Math.max(0, Math.min(1, bestCorr)) }
      }
    }
  }

  return { pitch: sampleRate / bestLag, confidence: Math.max(0, Math.min(1, bestCorr)) }
}

function extractSegmentFeatures(samples: Float32Array, sampleRate: number, startSec: number, endSec: number): ExpandedFeature {
  const start = Math.max(0, Math.floor(startSec * sampleRate))
  const end = Math.min(samples.length, Math.max(start + 1, Math.floor(endSec * sampleRate)))
  const segmentLen = end - start
  const segment = samples.slice(start, end)

  let energy = 0
  let crossings = 0
  for (let i = 0; i < segmentLen; i++) {
    energy += segment[i] * segment[i]
    if (i > 0 && Math.sign(segment[i - 1]) !== Math.sign(segment[i])) crossings++
  }
  const rms = Math.sqrt(energy / segmentLen)
  const zcr = crossings / segmentLen

  const { pitch, confidence: pitchConfidence } = estimatePitch(segment, sampleRate)

  let spectralCentroid = 0
  let spectralRolloff = 0

  if (segmentLen >= FFT_SIZE) {
    const step = FFT_SIZE / 2
    const nFrames = Math.max(1, Math.floor((segmentLen - FFT_SIZE) / step) + 1)
    let centroidSum = 0
    let rolloffSum = 0

    for (let f = 0; f < nFrames; f++) {
      const offset = f * step
      const frame = applyHannWindow(segment.slice(offset, offset + FFT_SIZE))
      const re = Array.from(frame)
      const im = new Array(FFT_SIZE).fill(0)
      fft(re, im)
      const { centroid, rolloff } = computeFrameFeatures(re, im, sampleRate)
      centroidSum += centroid
      rolloffSum += rolloff
    }

    spectralCentroid = centroidSum / nFrames
    spectralRolloff = rolloffSum / nFrames
  }

  return {
    energy: rms,
    zeroCrossingRate: zcr,
    spectralCentroid,
    spectralRolloff,
    pitch,
    pitchConfidence,
  }
}

function normalizeFeatures(features: ExpandedFeature[]): number[][] {
  const dims = ['energy', 'zeroCrossingRate', 'spectralCentroid', 'spectralRolloff', 'pitch'] as const
  const n = features.length
  if (n === 0) return []

  const means: Record<string, number> = {}
  const stds: Record<string, number> = {}
  for (const dim of dims) {
    let sum = 0
    for (const f of features) sum += f[dim]
    means[dim] = sum / n
    let sqSum = 0
    for (const f of features) sqSum += (f[dim] - means[dim]) ** 2
    stds[dim] = Math.sqrt(sqSum / n) || 1
  }

  return features.map((f) => dims.map((dim) => (f[dim] - means[dim]) / stds[dim]))
}

function kMeansPlusPlusInit(data: number[][], k: number): number[] {
  const n = data.length
  const centroids: number[] = [Math.floor(Math.random() * n)]
  for (let c = 1; c < k; c++) {
    const distances = new Array(n)
    let totalDist = 0
    for (let i = 0; i < n; i++) {
      let minDist = Infinity
      for (const cIdx of centroids) {
        let d = 0
        for (let j = 0; j < data[i].length; j++) d += (data[i][j] - data[cIdx][j]) ** 2
        if (d < minDist) minDist = d
      }
      distances[i] = minDist
      totalDist += minDist
    }
    const r = Math.random() * totalDist
    let accum = 0
    for (let i = 0; i < n; i++) {
      accum += distances[i]
      if (accum >= r) {
        centroids.push(i)
        break
      }
    }
  }
  return centroids
}

function runKMeans(data: number[][], k: number, maxIter = 50): number[] {
  const n = data.length
  const dim = data[0].length
  const centroids: number[][] = kMeansPlusPlusInit(data, k).map((idx) => [...data[idx]])
  const labels = new Array(n).fill(0)

  for (let iter = 0; iter < maxIter; iter++) {
    let changed = false
    for (let i = 0; i < n; i++) {
      let minDist = Infinity
      let bestK = 0
      for (let c = 0; c < k; c++) {
        let d = 0
        for (let j = 0; j < dim; j++) d += (data[i][j] - centroids[c][j]) ** 2
        if (d < minDist) {
          minDist = d
          bestK = c
        }
      }
      if (labels[i] !== bestK) {
        labels[i] = bestK
        changed = true
      }
    }
    if (!changed) break

    for (let c = 0; c < k; c++) {
      const members = labels.map((l, i) => l === c ? i : -1).filter((i) => i >= 0)
      if (members.length === 0) continue
      for (let j = 0; j < dim; j++) {
        let sum = 0
        for (const m of members) sum += data[m][j]
        centroids[c][j] = sum / members.length
      }
    }
  }
  return labels
}

function computeSilhouette(data: number[][], labels: number[], k: number): number {
  const n = data.length
  if (n <= 1 || k <= 1) return 0
  let totalScore = 0
  for (let i = 0; i < n; i++) {
    let intraSum = 0
    let intraCount = 0
    for (let j = 0; j < n; j++) {
      if (i !== j && labels[j] === labels[i]) {
        let d = 0
        for (let dim = 0; dim < data[i].length; dim++) d += (data[i][dim] - data[j][dim]) ** 2
        intraSum += Math.sqrt(d)
        intraCount++
      }
    }
    const a = intraCount > 0 ? intraSum / intraCount : 0

    let bestB = Infinity
    for (let c = 0; c < k; c++) {
      if (c === labels[i]) continue
      let interSum = 0
      let interCount = 0
      for (let j = 0; j < n; j++) {
        if (labels[j] === c) {
          let d = 0
          for (let dim = 0; dim < data[i].length; dim++) d += (data[i][dim] - data[j][dim]) ** 2
          interSum += Math.sqrt(d)
          interCount++
        }
      }
      if (interCount > 0) {
        const b = interSum / interCount
        if (b < bestB) bestB = b
      }
    }

    const s = bestB === Infinity ? 0 : (bestB - a) / Math.max(a, bestB)
    totalScore += s
  }
  return totalScore / n
}

function mergeAdjacent(labels: string[], segments: AudioSegment[]): string[] {
  if (labels.length <= 1) return labels
  const result = [...labels]
  for (let i = 1; i < result.length; i++) {
    if (result[i] === result[i - 1]) continue
    const gap = segments[i].start - segments[i - 1].end
    if (gap < 0.3) {
      const nextSame = i < result.length - 1 && result[i + 1] === result[i - 1]
      const prevDiff = i === 1 || result[i - 2] === result[i - 1]
      if (nextSame && prevDiff) {
        result[i] = result[i - 1]
      }
    }
  }
  return result
}

function assignSpeakers(samples: Float32Array, sampleRate: number, segments: AudioSegment[]): string[] {
  const n = segments.length
  if (n === 0) return []
  if (n === 1) return ['Person 1']

  const features = segments.map((seg) => extractSegmentFeatures(samples, sampleRate, seg.start, seg.end))
  const normalized = normalizeFeatures(features)

  const maxK = Math.min(6, n - 1)
  let bestScore = -Infinity
  let bestLabels: number[] = []

  for (let k = 2; k <= maxK; k++) {
    const labels = runKMeans(normalized, k)
    const score = computeSilhouette(normalized, labels, k)
    if (score > bestScore) {
      bestScore = score
      bestLabels = labels
    }
  }

  const firstOccurrence: number[] = []
  const labelMap: Record<number, number> = {}
  for (const label of bestLabels) {
    if (!(label in labelMap)) {
      labelMap[label] = firstOccurrence.length
      firstOccurrence.push(label)
    }
  }

  const personLabels = bestLabels.map((l) => `Person ${labelMap[l] + 1}`)

  return mergeAdjacent(personLabels, segments)
}

// ============================================================
// END SPEAKER DIARIZATION
// ============================================================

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
