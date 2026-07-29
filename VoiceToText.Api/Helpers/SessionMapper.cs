using VoiceToText.Api.DTOs;
using VoiceToText.Api.Entities;
using System.Text.Json;

namespace VoiceToText.Api.Helpers;

public static class SessionMapper
{
    public static SessionResponse ToResponse(this RecordingSession session) =>
        new(
            session.Id,
            session.MeetingTitle,
            session.AudioSourceType,
            ReadParticipants(session),
            ReadSpeakerMap(session),
            session.StartTime,
            session.EndTime,
            session.Duration,
            session.Status,
            session.RecordingPath,
            session.TranscriptLines.OrderBy(x => x.Timestamp).Select(ToResponse).ToList());

    public static TranscriptLineResponse ToResponse(this TranscriptLine line) =>
        new(line.Id, line.SessionId, line.Timestamp, line.DiarizedSpeaker, line.Speaker, line.Text, line.Confidence);

    public static IReadOnlyList<string> ReadParticipants(RecordingSession session) =>
        ReadJson<IReadOnlyList<string>>(session.ParticipantsJson, Array.Empty<string>());

    public static IReadOnlyDictionary<string, string> ReadSpeakerMap(RecordingSession session) =>
        ReadJson<IReadOnlyDictionary<string, string>>(session.SpeakerMapJson, new Dictionary<string, string>());

    private static T ReadJson<T>(string json, T fallback)
    {
        try
        {
            return JsonSerializer.Deserialize<T>(json) ?? fallback;
        }
        catch (JsonException)
        {
            return fallback;
        }
    }
}
