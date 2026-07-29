namespace VoiceToText.Api.DTOs;

public sealed record StartSessionRequest(string? MicrophoneId, string? MicrophoneLabel, string? AudioSourceType, string? MeetingTitle, IReadOnlyList<string>? Participants);
public sealed record SessionResponse(Guid Id, string? MeetingTitle, string AudioSourceType, IReadOnlyList<string> Participants, IReadOnlyDictionary<string, string> SpeakerMap, DateTimeOffset StartTime, DateTimeOffset? EndTime, TimeSpan Duration, string Status, string? RecordingPath, IReadOnlyList<TranscriptLineResponse> Transcript);
public sealed record TranscriptLineResponse(Guid Id, Guid SessionId, TimeSpan Timestamp, string DiarizedSpeaker, string Speaker, string Text, double Confidence);
public sealed record UpdateTranscriptRequest(IReadOnlyList<EditableTranscriptLine> Lines);
public sealed record EditableTranscriptLine(Guid? Id, TimeSpan Timestamp, string? DiarizedSpeaker, string Speaker, string Text, double Confidence);
public sealed record UpdateParticipantsRequest(IReadOnlyList<string> Participants);
public sealed record UpdateSpeakerMapRequest(IReadOnlyDictionary<string, string> SpeakerMap);
public sealed record ErrorResponse(string Message, string TraceId);
