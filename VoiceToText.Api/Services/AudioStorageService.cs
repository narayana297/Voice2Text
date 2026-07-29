using Microsoft.Extensions.Options;
using VoiceToText.Api.Configuration;
using VoiceToText.Api.Interfaces;

namespace VoiceToText.Api.Services;

public sealed class AudioStorageService(IOptions<StorageOptions> options, IWebHostEnvironment environment) : IAudioStorageService
{
    private readonly string _audioRoot = Path.GetFullPath(Path.Combine(environment.ContentRootPath, options.Value.AudioFolder));

    public async Task<string> AppendChunkAsync(Guid sessionId, byte[] chunk, CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(_audioRoot);
        var fileName = $"{sessionId:N}.webm";
        var path = Path.Combine(_audioRoot, fileName);
        await using var stream = new FileStream(path, FileMode.Append, FileAccess.Write, FileShare.Read);
        await stream.WriteAsync(chunk, cancellationToken);
        return Path.Combine(options.Value.AudioFolder, fileName).Replace('\\', '/');
    }

    public async Task<string> SaveFinalAsync(Guid sessionId, Stream stream, CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(_audioRoot);
        var fileName = $"{sessionId:N}.webm";
        var path = Path.Combine(_audioRoot, fileName);
        await using var fileStream = new FileStream(path, FileMode.Create, FileAccess.Write, FileShare.Read);
        await stream.CopyToAsync(fileStream, cancellationToken);
        return Path.Combine(options.Value.AudioFolder, fileName).Replace('\\', '/');
    }

    public Task<Stream> OpenReadAsync(string relativePath, CancellationToken cancellationToken)
    {
        var fullPath = Path.GetFullPath(Path.Combine(environment.ContentRootPath, relativePath));
        if (!fullPath.StartsWith(_audioRoot, StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
        {
            throw new FileNotFoundException("Recording was not found.");
        }

        return Task.FromResult<Stream>(File.OpenRead(fullPath));
    }

    public string GetContentType(string relativePath) =>
        Path.GetExtension(relativePath).ToLowerInvariant() switch
        {
            ".wav" => "audio/wav",
            ".mp3" => "audio/mpeg",
            ".webm" => "audio/webm",
            _ => "application/octet-stream"
        };
}
