namespace VoiceToText.Api.Interfaces;

public interface IAudioStorageService
{
    Task<string> AppendChunkAsync(Guid sessionId, byte[] chunk, CancellationToken cancellationToken);
    Task<string> SaveFinalAsync(Guid sessionId, Stream stream, CancellationToken cancellationToken);
    Task<Stream> OpenReadAsync(string relativePath, CancellationToken cancellationToken);
    string GetContentType(string relativePath);
}
