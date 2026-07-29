import { useEffect, useState } from 'react'

export function useAudioLevel(stream?: MediaStream) {
  const [level, setLevel] = useState(0)

  useEffect(() => {
    if (!stream) {
      setLevel(0)
      return
    }

    const context = new AudioContext()
    const analyser = context.createAnalyser()
    const source = context.createMediaStreamSource(stream)
    const data = new Uint8Array(analyser.frequencyBinCount)
    let frame = 0

    source.connect(analyser)
    const tick = () => {
      analyser.getByteTimeDomainData(data)
      const peak = data.reduce((max, value) => Math.max(max, Math.abs(value - 128)), 0)
      setLevel(Math.min(100, Math.round((peak / 128) * 100)))
      frame = requestAnimationFrame(tick)
    }
    tick()

    return () => {
      cancelAnimationFrame(frame)
      source.disconnect()
      void context.close()
    }
  }, [stream])

  return level
}
