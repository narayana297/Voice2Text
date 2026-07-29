using Microsoft.EntityFrameworkCore;
using System.Text.Json;
using VoiceToText.Api.Data;
using VoiceToText.Api.Entities;
using VoiceToText.Api.Interfaces;

namespace VoiceToText.Api.Repositories;

public sealed class SessionRepository(AppDbContext dbContext) : ISessionRepository
{
    public async Task<RecordingSession> CreateAsync(string userId, string? meetingTitle, string audioSourceType, IReadOnlyList<string> participants, CancellationToken cancellationToken)
    {
        var session = new RecordingSession
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            MeetingTitle = string.IsNullOrWhiteSpace(meetingTitle) ? null : meetingTitle.Trim(),
            AudioSourceType = string.IsNullOrWhiteSpace(audioSourceType) ? "Microphone" : audioSourceType.Trim(),
            ParticipantsJson = JsonSerializer.Serialize(participants.Where(x => !string.IsNullOrWhiteSpace(x)).Select(x => x.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).ToList()),
            StartTime = DateTimeOffset.UtcNow,
            Status = SessionStatus.Recording
        };

        dbContext.Sessions.Add(session);
        await dbContext.SaveChangesAsync(cancellationToken);
        return session;
    }

    public async Task<IReadOnlyList<RecordingSession>> ListAsync(CancellationToken cancellationToken) =>
        await dbContext.Sessions
            .Include(x => x.TranscriptLines.OrderBy(line => line.Timestamp))
            .OrderByDescending(x => x.StartTime)
            .AsNoTracking()
            .ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<RecordingSession>> ListByUserAsync(string userId, CancellationToken cancellationToken) =>
        await dbContext.Sessions
            .Where(x => x.UserId == userId)
            .Include(x => x.TranscriptLines.OrderBy(line => line.Timestamp))
            .OrderByDescending(x => x.StartTime)
            .AsNoTracking()
            .ToListAsync(cancellationToken);

    public async Task<RecordingSession?> GetAsync(Guid id, CancellationToken cancellationToken) =>
        await dbContext.Sessions
            .Include(x => x.TranscriptLines.OrderBy(line => line.Timestamp))
            .FirstOrDefaultAsync(x => x.Id == id, cancellationToken);

    public async Task AddTranscriptLineAsync(TranscriptLine line, CancellationToken cancellationToken)
    {
        dbContext.TranscriptLines.Add(line);
        await dbContext.SaveChangesAsync(cancellationToken);
    }

    public async Task ReplaceTranscriptAsync(Guid sessionId, IReadOnlyList<TranscriptLine> lines, CancellationToken cancellationToken)
    {
        var existing = dbContext.TranscriptLines.Where(x => x.SessionId == sessionId);
        dbContext.TranscriptLines.RemoveRange(existing);
        dbContext.TranscriptLines.AddRange(lines);
        await dbContext.SaveChangesAsync(cancellationToken);
    }

    public async Task UpdateAsync(RecordingSession session, CancellationToken cancellationToken)
    {
        dbContext.Sessions.Update(session);
        await dbContext.SaveChangesAsync(cancellationToken);
    }

    public async Task DeleteAsync(Guid id, CancellationToken cancellationToken)
    {
        var session = await GetAsync(id, cancellationToken);
        if (session is null)
        {
            return;
        }

        dbContext.Sessions.Remove(session);
        await dbContext.SaveChangesAsync(cancellationToken);
    }
}
