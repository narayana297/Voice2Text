using VoiceToText.Api.Entities;

namespace VoiceToText.Api.Interfaces;

public interface ITranscriptExportService
{
    byte[] ToDocx(RecordingSession session);
    byte[] ToTranscriptOnly(RecordingSession session);
}
