using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VoiceToText.Api.Interfaces;

namespace VoiceToText.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/download")]
[Produces("application/json")]
public sealed class DownloadController(ISessionRepository sessions, ITranscriptExportService exports, IAudioStorageService audioStorage, ILogger<DownloadController> logger) : ControllerBase
{
    [HttpGet("audio/{id:guid}")]
    public async Task<IActionResult> Audio(Guid id, CancellationToken cancellationToken)
    {
        var session = await RequireSessionAsync(id, cancellationToken);
        if (string.IsNullOrWhiteSpace(session.RecordingPath))
        {
            throw new FileNotFoundException("Recording file is not available yet.");
        }

        var stream = await audioStorage.OpenReadAsync(session.RecordingPath, cancellationToken);
        Response.Headers["Accept-Ranges"] = "bytes";
        return File(stream, audioStorage.GetContentType(session.RecordingPath), $"recording-{id:N}{Path.GetExtension(session.RecordingPath)}");
    }

    [HttpGet("transcript/{id:guid}")]
    public async Task<IActionResult> Transcript(Guid id, CancellationToken cancellationToken) =>
        await TranscriptFile(id, "text/plain", "txt", exports.ToTranscriptOnly, cancellationToken);

    [HttpGet("docx/{id:guid}")]
    public async Task<IActionResult> Docx(Guid id, CancellationToken cancellationToken) =>
        await TranscriptFile(id, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx", exports.ToDocx, cancellationToken);

    private async Task<IActionResult> TranscriptFile(Guid id, string contentType, string extension, Func<Entities.RecordingSession, byte[]> exporter, CancellationToken cancellationToken)
    {
        var session = await RequireSessionAsync(id, cancellationToken);
        var bytes = exporter(session);
        logger.LogInformation("Export completed: {SessionId} format={Format}", id, extension);
        return File(bytes, contentType, $"transcript-{id:N}.{extension}");
    }

    private async Task<Entities.RecordingSession> RequireSessionAsync(Guid id, CancellationToken cancellationToken)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier)!;
        var session = await sessions.GetAsync(id, cancellationToken) ?? throw new FileNotFoundException("Session was not found.");
        if (session.UserId != userId)
        {
            throw new UnauthorizedAccessException("You do not have access to this session.");
        }
        return session;
    }
}
