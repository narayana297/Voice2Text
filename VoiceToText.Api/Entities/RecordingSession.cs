namespace VoiceToText.Api.Entities;

public sealed class RecordingSession
{
    public Guid Id { get; set; }
    public string UserId { get; set; } = string.Empty;
    public string? MeetingTitle { get; set; }
    public string AudioSourceType { get; set; } = "Microphone";
    public string ParticipantsJson { get; set; } = "[]";
    public string SpeakerMapJson { get; set; } = "{}";
    public DateTimeOffset StartTime { get; set; }
    public DateTimeOffset? EndTime { get; set; }
    public TimeSpan Duration { get; set; }
    public string? RecordingPath { get; set; }
    public string Status { get; set; } = SessionStatus.Idle;
    public ICollection<TranscriptLine> TranscriptLines { get; set; } = new List<TranscriptLine>();
}
