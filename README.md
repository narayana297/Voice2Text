# Real-Time Voice-to-Text

Production-oriented voice-to-text starter solution with an ASP.NET Core API, SignalR audio streaming, Azure Speech integration, session storage, transcript exports, and a React/TypeScript Material UI dashboard.

## Projects

- `VoiceToText.Api` - ASP.NET Core Web API with SignalR, EF Core, Azure Speech SDK, Serilog, audio storage, and transcript export services.
- `voice-to-text-client` - React 19 + TypeScript + Material UI dashboard for microphone selection, recording controls, live transcript editing, search, copy, and downloads.

## Run Locally

1. Configure `VoiceToText.Api/appsettings.json`:
   - `ConnectionStrings:DefaultConnection`
   - `AzureSpeech:Key`
   - `AzureSpeech:Region`
2. In Development, the API uses an in-memory session store by default so LocalDB is not required. Set `Data:UseInMemoryStore` to `false` to use SQL Server.
3. Start the API:
   ```powershell
   dotnet run --project VoiceToText.Api
   ```
4. Start the frontend:
   ```powershell
   cd voice-to-text-client
   npm install
   npm run dev
   ```
5. The frontend defaults to `http://localhost:5238`, matching `VoiceToText.Api/Properties/launchSettings.json`. If the API runs elsewhere, set `VITE_API_BASE_URL`.

## Implemented Features

- Microphone detection, default indicator, refresh, permission status, input level meter, and local device selection persistence.
- Teams/system-audio recording mode using browser screen/window/tab audio sharing.
- Meeting participant roster and speaker mapping from diarized labels such as `Person 1` to real names.
- Free local browser transcription with `Xenova/whisper-tiny.en` after recording stops. No Azure key or Hugging Face API token is required.
- Browser `MediaRecorder` capture with start, pause, resume, stop, cancel, elapsed time, and SignalR chunk streaming.
- Backend session APIs for start, stop, pause, resume, list, detail, edit transcript, delete transcript, and delete session.
- SignalR hub at `/hubs/transcript`.
- Audio chunk storage under `Uploads/Audio`.
- EF Core entities for `Sessions` and `TranscriptLines`.
- Transcript downloads in TXT, JSON, PDF, and DOCX.
- Audio download endpoint.
- Serilog request/file logging and centralized JSON exception handling.

## Package Rationale

- `Microsoft.CognitiveServices.Speech` streams audio into Azure Speech for continuous recognition.
- `Microsoft.AspNetCore.SignalR` provides low-latency browser-to-server audio and transcript messaging.
- `Serilog.AspNetCore` and `Serilog.Sinks.File` provide structured request and rolling-file logs.
- `Microsoft.EntityFrameworkCore.SqlServer` persists sessions and transcript lines in SQL Server.
- `QuestPDF` creates PDF transcript exports.
- `DocumentFormat.OpenXml` creates DOCX transcript exports.
- `@microsoft/signalr` connects React to the SignalR hub.
- `axios` centralizes REST API calls.
- `react-router-dom` is installed for future authenticated/history routes.
- `react-hook-form` is installed for future login/session metadata forms.
- `@mui/material` and `@mui/icons-material` build the dashboard UI.

## Notes

The prompt requested ASP.NET Core 8. This machine only has .NET 10 SDK and ASP.NET Core 9/10 runtimes installed, so the project targets `net10.0` to keep it buildable here. On a machine with the .NET 8 SDK, change `VoiceToText.Api.csproj` to `net8.0` and align package versions to the .NET 8 train.

Local transcription downloads the free Whisper model to the browser cache the first time it runs. Speaker labels such as `Person 1`, `Person 2`, and `Person 3` are best-effort local audio-feature clustering and can be mapped to participant names in the UI.

## Troubleshooting

- `Network Error` in the frontend means the browser cannot reach the API. Start the API with `dotnet run --project VoiceToText.Api` and confirm `http://localhost:5238/health` returns `Healthy`.
- `Failed to bind to address http://127.0.0.1:5238: address already in use` means the API is already running. Use the existing process, stop it from Task Manager, or run the alternate profile with `dotnet run --project VoiceToText.Api --launch-profile http-alt` and set `VITE_API_BASE_URL=http://localhost:5240` for the frontend.
- `Cannot open database "VoiceToText" requested by the login` or `Cannot create an automatic instance` means LocalDB is missing or broken. Development now uses the in-memory store by default; for SQL Server persistence, set `Data:UseInMemoryStore=false` and change `ConnectionStrings:DefaultConnection` to a SQL Server instance your Windows user can access.
- `Permission dismissed` means the browser microphone prompt was closed or blocked. Click the browser lock icon near the address bar, allow microphone access, then press the microphone refresh button. Teams/System Audio mode does not need microphone permission unless you switch to Microphone mode.
- For Teams/System Audio mode, select the Teams tab/window/screen when prompted and enable audio sharing. If your browser cannot share Teams audio, use a virtual audio input device and select Microphone mode.
