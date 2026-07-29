using System.Collections.Concurrent;
using System.Text.Json;
using VoiceToText.Api.Entities;
using VoiceToText.Api.Interfaces;

namespace VoiceToText.Api.Repositories;

public sealed class InMemorySessionRepository : ISessionRepository
{
    private readonly ConcurrentDictionary<Guid, RecordingSession> _sessions = new();

    public Task<RecordingSession> CreateAsync(string userId, string? meetingTitle, string audioSourceType, IReadOnlyList<string> participants, CancellationToken cancellationToken)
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

        _sessions[session.Id] = session;
        return Task.FromResult(session);
    }

    public Task<IReadOnlyList<RecordingSession>> ListAsync(CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<RecordingSession>>(_sessions.Values.OrderByDescending(x => x.StartTime).ToList());

    public Task<IReadOnlyList<RecordingSession>> ListByUserAsync(string userId, CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<RecordingSession>>(_sessions.Values.Where(x => x.UserId == userId).OrderByDescending(x => x.StartTime).ToList());

    public Task<RecordingSession?> GetAsync(Guid id, CancellationToken cancellationToken)
    {
        _sessions.TryGetValue(id, out var session);
        return Task.FromResult(session);
    }

    public Task AddTranscriptLineAsync(TranscriptLine line, CancellationToken cancellationToken)
    {
        if (_sessions.TryGetValue(line.SessionId, out var session))
        {
            lock (session)
            {
                session.TranscriptLines.Add(line);
            }
        }

        return Task.CompletedTask;
    }

    public Task ReplaceTranscriptAsync(Guid sessionId, IReadOnlyList<TranscriptLine> lines, CancellationToken cancellationToken)
    {
        if (_sessions.TryGetValue(sessionId, out var session))
        {
            lock (session)
            {
                session.TranscriptLines.Clear();
                foreach (var line in lines)
                {
                    session.TranscriptLines.Add(line);
                }
            }
        }

        return Task.CompletedTask;
    }

    public Task UpdateAsync(RecordingSession session, CancellationToken cancellationToken)
    {
        _sessions[session.Id] = session;
        return Task.CompletedTask;
    }

    public Task DeleteAsync(Guid id, CancellationToken cancellationToken)
    {
        _sessions.TryRemove(id, out _);
        return Task.CompletedTask;
    }
}
