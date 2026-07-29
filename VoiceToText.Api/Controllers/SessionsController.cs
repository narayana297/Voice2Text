using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using System.Text.Json;
using VoiceToText.Api.DTOs;
using VoiceToText.Api.Entities;
using VoiceToText.Api.Helpers;
using VoiceToText.Api.Interfaces;
using VoiceToText.Api.SignalR;

namespace VoiceToText.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/session")]
[Produces("application/json")]
public sealed class SessionsController(
    ISessionRepository sessions,
    IStreamingSpeechService speechService,
    IHubContext<TranscriptHub> hubContext,
    ILogger<SessionsController> logger) : ControllerBase
{
    [HttpPost("start")]
    public async Task<ActionResult<SessionResponse>> Start(StartSessionRequest request, CancellationToken cancellationToken)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier)!;
        var audioSourceType = request.AudioSourceType is "SystemAudio" ? "SystemAudio" : "Microphone";
        var session = await sessions.CreateAsync(userId, request.MeetingTitle, audioSourceType, request.Participants ?? Array.Empty<string>(), cancellationToken);
        await speechService.StartAsync(session.Id, async (line, token) =>
        {
            var currentSession = await sessions.GetAsync(session.Id, token);
            var speakerMap = currentSession is null ? new Dictionary<string, string>() : SessionMapper.ReadSpeakerMap(currentSession);
            if (speakerMap.TryGetValue(line.DiarizedSpeaker, out var mappedSpeaker) && !string.IsNullOrWhiteSpace(mappedSpeaker))
            {
                line.Speaker = mappedSpeaker;
            }

            await sessions.AddTranscriptLineAsync(line, token);
            await hubContext.Clients.Group(session.Id.ToString("N")).SendAsync("TranscriptReceived", line.ToResponse(), token);
        }, cancellationToken);

        logger.LogInformation("Session started: {SessionId} source={AudioSourceType} microphone={Microphone}", session.Id, audioSourceType, request.MicrophoneLabel ?? request.MicrophoneId);
        return CreatedAtAction(nameof(Get), new { id = session.Id }, session.ToResponse());
    }

    [HttpPost("stop")]
    public async Task<ActionResult<SessionResponse>> Stop([FromQuery] Guid id, CancellationToken cancellationToken)
    {
        var session = await RequireSessionAsync(id, cancellationToken);
        session.EndTime = DateTimeOffset.UtcNow;
        session.Duration = session.EndTime.Value - session.StartTime;
        session.Status = SessionStatus.Completed;
        await speechService.StopAsync(id, cancellationToken);
        await sessions.UpdateAsync(session, cancellationToken);
        logger.LogInformation("Session ended: {SessionId}", id);
        return session.ToResponse();
    }

    [HttpPost("pause")]
    public async Task<ActionResult<SessionResponse>> Pause([FromQuery] Guid id, CancellationToken cancellationToken)
    {
        var session = await RequireSessionAsync(id, cancellationToken);
        session.Status = SessionStatus.Paused;
        await sessions.UpdateAsync(session, cancellationToken);
        return session.ToResponse();
    }

    [HttpPost("resume")]
    public async Task<ActionResult<SessionResponse>> Resume([FromQuery] Guid id, CancellationToken cancellationToken)
    {
        var session = await RequireSessionAsync(id, cancellationToken);
        session.Status = SessionStatus.Recording;
        await sessions.UpdateAsync(session, cancellationToken);
        return session.ToResponse();
    }

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<SessionResponse>>> List(CancellationToken cancellationToken)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier)!;
        var result = await sessions.ListByUserAsync(userId, cancellationToken);
        return result.Select(x => x.ToResponse()).ToList();
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<SessionResponse>> Get(Guid id, CancellationToken cancellationToken) =>
        (await RequireSessionAsync(id, cancellationToken)).ToResponse();

    [HttpPut("{id:guid}/transcript")]
    public async Task<ActionResult<SessionResponse>> UpdateTranscript(Guid id, UpdateTranscriptRequest request, CancellationToken cancellationToken)
    {
        _ = await RequireSessionAsync(id, cancellationToken);
        var lines = request.Lines.Select(line => new TranscriptLine
        {
            Id = line.Id ?? Guid.NewGuid(),
            SessionId = id,
            Timestamp = line.Timestamp,
            DiarizedSpeaker = string.IsNullOrWhiteSpace(line.DiarizedSpeaker) ? line.Speaker : line.DiarizedSpeaker,
            Speaker = line.Speaker,
            Text = line.Text,
            Confidence = line.Confidence,
            CreatedAt = DateTimeOffset.UtcNow
        }).ToList();
        await sessions.ReplaceTranscriptAsync(id, lines, cancellationToken);
        return (await RequireSessionAsync(id, cancellationToken)).ToResponse();
    }

    [HttpPut("{id:guid}/participants")]
    public async Task<ActionResult<SessionResponse>> UpdateParticipants(Guid id, UpdateParticipantsRequest request, CancellationToken cancellationToken)
    {
        var session = await RequireSessionAsync(id, cancellationToken);
        var participants = request.Participants
            .Where(x => !string.IsNullOrWhiteSpace(x))
            .Select(x => x.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        session.ParticipantsJson = JsonSerializer.Serialize(participants);
        await sessions.UpdateAsync(session, cancellationToken);
        return session.ToResponse();
    }

    [HttpPut("{id:guid}/speaker-map")]
    public async Task<ActionResult<SessionResponse>> UpdateSpeakerMap(Guid id, UpdateSpeakerMapRequest request, CancellationToken cancellationToken)
    {
        var session = await RequireSessionAsync(id, cancellationToken);
        var speakerMap = request.SpeakerMap
            .Where(x => !string.IsNullOrWhiteSpace(x.Key))
            .ToDictionary(x => x.Key.Trim(), x => x.Value.Trim(), StringComparer.OrdinalIgnoreCase);

        foreach (var line in session.TranscriptLines)
        {
            if (speakerMap.TryGetValue(line.DiarizedSpeaker, out var mappedSpeaker) && !string.IsNullOrWhiteSpace(mappedSpeaker))
            {
                line.Speaker = mappedSpeaker;
            }
        }

        session.SpeakerMapJson = JsonSerializer.Serialize(speakerMap);
        await sessions.UpdateAsync(session, cancellationToken);
        return session.ToResponse();
    }

    [HttpDelete("{id:guid}/transcript")]
    public async Task<IActionResult> DeleteTranscript(Guid id, CancellationToken cancellationToken)
    {
        _ = await RequireSessionAsync(id, cancellationToken);
        await sessions.ReplaceTranscriptAsync(id, Array.Empty<TranscriptLine>(), cancellationToken);
        return NoContent();
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken cancellationToken)
    {
        await speechService.StopAsync(id, cancellationToken);
        await sessions.DeleteAsync(id, cancellationToken);
        return NoContent();
    }

    private async Task<RecordingSession> RequireSessionAsync(Guid id, CancellationToken cancellationToken)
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
