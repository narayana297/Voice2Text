using Microsoft.AspNetCore.SignalR;
using VoiceToText.Api.Helpers;
using VoiceToText.Api.Interfaces;

namespace VoiceToText.Api.SignalR;

public sealed class TranscriptHub(
    IAudioStorageService audioStorage,
    ISessionRepository sessions,
    IStreamingSpeechService speechService,
    ILogger<TranscriptHub> logger) : Hub
{
    public Task JoinSession(Guid sessionId) => Groups.AddToGroupAsync(Context.ConnectionId, sessionId.ToString("N"));

    public async Task StreamAudioChunk(Guid sessionId, string base64Chunk)
    {
        var chunk = Convert.FromBase64String(base64Chunk);
        if (chunk.Length == 0)
        {
            return;
        }

        var session = await sessions.GetAsync(sessionId, Context.ConnectionAborted)
            ?? throw new HubException("Session was not found.");

        session.RecordingPath = await audioStorage.AppendChunkAsync(sessionId, chunk, Context.ConnectionAborted);
        await sessions.UpdateAsync(session, Context.ConnectionAborted);
        await speechService.PushAudioAsync(sessionId, chunk, Context.ConnectionAborted);
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        if (exception is not null)
        {
            logger.LogWarning(exception, "SignalR client disconnected with an error.");
        }

        await base.OnDisconnectedAsync(exception);
    }
}
