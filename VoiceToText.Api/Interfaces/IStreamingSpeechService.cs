using VoiceToText.Api.Entities;

namespace VoiceToText.Api.Interfaces;

public interface IStreamingSpeechService
{
    Task StartAsync(Guid sessionId, Func<TranscriptLine, CancellationToken, Task> onRecognized, CancellationToken cancellationToken);
    Task PushAudioAsync(Guid sessionId, byte[] audioChunk, CancellationToken cancellationToken);
    Task StopAsync(Guid sessionId, CancellationToken cancellationToken);
}
