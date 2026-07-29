using System.Text;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Wordprocessing;
using VoiceToText.Api.Entities;
using VoiceToText.Api.Interfaces;

namespace VoiceToText.Api.Services;

public sealed class TranscriptExportService : ITranscriptExportService
{
    public byte[] ToDocx(RecordingSession session)
    {
        using var memory = new MemoryStream();
        using (var document = WordprocessingDocument.Create(memory, WordprocessingDocumentType.Document))
        {
            var mainPart = document.AddMainDocumentPart();
            mainPart.Document = new DocumentFormat.OpenXml.Wordprocessing.Document(new Body());
            var body = mainPart.Document.Body!;
            body.AppendChild(new Paragraph(new Run(new Text($"Transcript {session.Id}"))));
            foreach (var line in session.TranscriptLines.OrderBy(x => x.Timestamp))
            {
                body.AppendChild(new Paragraph(new Run(new Text($"{FormatTimestamp(line.Timestamp)}  {line.Speaker}  ({line.Confidence:P0})"))));
                body.AppendChild(new Paragraph(new Run(new Text(line.Text))));
            }
        }

        return memory.ToArray();
    }

    public byte[] ToTranscriptOnly(RecordingSession session)
    {
        var text = string.Join(Environment.NewLine,
            session.TranscriptLines.OrderBy(x => x.Timestamp).Select(x => x.Text));
        return Encoding.UTF8.GetBytes(text);
    }

    private static string FormatTimestamp(TimeSpan timestamp) => timestamp.ToString(@"hh\:mm\:ss");
}
