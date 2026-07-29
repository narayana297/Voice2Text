using VoiceToText.Api.Entities;

namespace VoiceToText.Api.Interfaces;

public interface ISessionRepository
{
    Task<RecordingSession> CreateAsync(string userId, string? meetingTitle, string audioSourceType, IReadOnlyList<string> participants, CancellationToken cancellationToken);
    Task<IReadOnlyList<RecordingSession>> ListAsync(CancellationToken cancellationToken);
    Task<IReadOnlyList<RecordingSession>> ListByUserAsync(string userId, CancellationToken cancellationToken);
    Task<RecordingSession?> GetAsync(Guid id, CancellationToken cancellationToken);
    Task AddTranscriptLineAsync(TranscriptLine line, CancellationToken cancellationToken);
    Task ReplaceTranscriptAsync(Guid sessionId, IReadOnlyList<TranscriptLine> lines, CancellationToken cancellationToken);
    Task UpdateAsync(RecordingSession session, CancellationToken cancellationToken);
    Task DeleteAsync(Guid id, CancellationToken cancellationToken);
}
