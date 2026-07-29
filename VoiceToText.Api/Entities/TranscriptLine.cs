namespace VoiceToText.Api.Entities;

public sealed class TranscriptLine
{
    public Guid Id { get; set; }
    public Guid SessionId { get; set; }
    public TimeSpan Timestamp { get; set; }
    public string DiarizedSpeaker { get; set; } = "Person 1";
    public string Speaker { get; set; } = "Person 1";
    public string Text { get; set; } = string.Empty;
    public double Confidence { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public RecordingSession? Session { get; set; }
}
