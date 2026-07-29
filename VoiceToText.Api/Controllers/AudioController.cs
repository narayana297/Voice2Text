using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VoiceToText.Api.Interfaces;

namespace VoiceToText.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/audio")]
[Produces("application/json")]
public sealed class AudioController(IAudioStorageService audioStorage, ISessionRepository sessions) : ControllerBase
{
    [HttpPost("uploadChunk")]
    [RequestSizeLimit(25_000_000)]
    public async Task<IActionResult> UploadChunk([FromQuery] Guid sessionId, IFormFile chunk, CancellationToken cancellationToken)
    {
        if (chunk.Length == 0)
        {
            throw new InvalidOperationException("Audio chunk is empty.");
        }

        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier)!;
        var session = await sessions.GetAsync(sessionId, cancellationToken) ?? throw new FileNotFoundException("Session was not found.");
        if (session.UserId != userId)
        {
            throw new UnauthorizedAccessException("You do not have access to this session.");
        }
        await using var stream = chunk.OpenReadStream();
        using var memory = new MemoryStream();
        await stream.CopyToAsync(memory, cancellationToken);
        session.RecordingPath = await audioStorage.AppendChunkAsync(sessionId, memory.ToArray(), cancellationToken);
        await sessions.UpdateAsync(session, cancellationToken);
        return Ok(new { session.RecordingPath });
    }

    [HttpPost("uploadFinal")]
    [RequestSizeLimit(100_000_000)]
    public async Task<IActionResult> UploadFinal([FromQuery] Guid sessionId, IFormFile file, CancellationToken cancellationToken)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier)!;
        var session = await sessions.GetAsync(sessionId, cancellationToken) ?? throw new FileNotFoundException("Session was not found.");
        if (session.UserId != userId)
        {
            throw new UnauthorizedAccessException("You do not have access to this session.");
        }
        await using var stream = file.OpenReadStream();
        session.RecordingPath = await audioStorage.SaveFinalAsync(sessionId, stream, cancellationToken);
        await sessions.UpdateAsync(session, cancellationToken);
        return Ok(new { session.RecordingPath });
    }
}
