import * as signalR from '@microsoft/signalr'
import { apiBaseUrl } from './api'
import type { TranscriptLine } from '../types'

export function createTranscriptConnection(onTranscript: (line: TranscriptLine) => void) {
  const connection = new signalR.HubConnectionBuilder()
    .withUrl(`${apiBaseUrl}/hubs/transcript`)
    .withAutomaticReconnect()
    .configureLogging(signalR.LogLevel.Information)
    .build()

  connection.on('TranscriptReceived', onTranscript)
  return connection
}
