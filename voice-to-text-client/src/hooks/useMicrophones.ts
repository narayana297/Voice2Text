import { useCallback, useEffect, useMemo, useState } from 'react'

const storageKey = 'voice-to-text.microphoneId'

export function useMicrophones() {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [selectedDeviceId, setSelectedDeviceId] = useState(() => localStorage.getItem(storageKey) ?? '')
  const [permissionState, setPermissionState] = useState('Unknown')
  const [error, setError] = useState<string>()

  const refresh = useCallback(async (requestPermission = false) => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) {
        throw new Error('This browser does not expose microphone devices. Use Chrome or Edge on localhost/HTTPS.')
      }

      if (requestPermission) {
        const permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true })
        permissionStream.getTracks().forEach((track) => track.stop())
      }

      const next = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === 'audioinput')
      setDevices(next)
      setPermissionState(requestPermission ? 'Granted' : next.length ? 'Available' : 'Unknown')
      setError(undefined)
      if (!selectedDeviceId && next[0]) {
        setSelectedDeviceId(next[0].deviceId)
      }
    } catch (err) {
      setPermissionState('Denied')
      setError(err instanceof Error ? err.message : 'Microphone permission was denied. Click the browser lock icon and allow microphone access, then refresh microphones.')
    }
  }, [selectedDeviceId])

  useEffect(() => {
    void refresh()
    const handleDeviceChange = () => void refresh()
    navigator.mediaDevices?.addEventListener?.('devicechange', handleDeviceChange)
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange)
  }, [refresh])

  useEffect(() => {
    if (selectedDeviceId) {
      localStorage.setItem(storageKey, selectedDeviceId)
    }
  }, [selectedDeviceId])

  const selectedDevice = useMemo(
    () => devices.find((device) => device.deviceId === selectedDeviceId) ?? devices[0],
    [devices, selectedDeviceId],
  )

  return { devices, selectedDevice, selectedDeviceId, setSelectedDeviceId, refresh, permissionState, error }
}
