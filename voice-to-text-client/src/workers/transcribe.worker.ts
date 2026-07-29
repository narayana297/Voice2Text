import { pipeline, env } from '@xenova/transformers'

env.allowLocalModels = false
env.useBrowserCache = true

let transcriber: any = null

self.addEventListener('message', async (e: MessageEvent<{ id: string; audioData: ArrayBufferLike; sampleRate: number; sessionId: string }>) => {
  const { id, audioData, sampleRate: _sampleRate } = e.data
  try {
    if (!transcriber) {
      transcriber = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en')
    }

    const result = await transcriber(new Float32Array(audioData), {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true,
    })

    self.postMessage({ id, result })
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : 'Worker transcription failed' })
  }
})
