using System.Collections.Concurrent;
using Microsoft.CognitiveServices.Speech;
using Microsoft.CognitiveServices.Speech.Audio;
using Microsoft.Extensions.Options;
using VoiceToText.Api.Configuration;
using VoiceToText.Api.Entities;
using VoiceToText.Api.Interfaces;

namespace VoiceToText.Api.Services;

public sealed class StreamingSpeechService(IOptions<AzureSpeechOptions> options, ILogger<StreamingSpeechService> logger) : IStreamingSpeechService
{
    private sealed record ActiveStream(PushAudioInputStream Stream, SpeechRecognizer Recognizer, DateTimeOffset StartedAt);

    private readonly ConcurrentDictionary<Guid, ActiveStream> _streams = new();

    public Task StartAsync(Guid sessionId, Func<TranscriptLine, CancellationToken, Task> onRecognized, CancellationToken cancellationToken)
    {
        var settings = options.Value;
        if (string.IsNullOrWhiteSpace(settings.Key) || string.IsNullOrWhiteSpace(settings.Region))
        {
            logger.LogWarning("Azure Speech is not configured. Audio will be stored, but no live recognition will be emitted.");
            return Task.CompletedTask;
        }

        var speechConfig = SpeechConfig.FromSubscription(settings.Key, settings.Region);
        speechConfig.SpeechRecognitionLanguage = settings.Language;
        speechConfig.EnableDictation();
        speechConfig.SetProperty("SpeechServiceResponse_PostProcessingOption", "TrueText");
        speechConfig.SetProperty("SpeechServiceResponse_RequestSentenceBoundary", "true");
        speechConfig.SetProperty("SpeechServiceResponse_DiarizeIntermediateResults", "true");

        var stream = AudioInputStream.CreatePushStream();
        var audioConfig = AudioConfig.FromStreamInput(stream);
        var recognizer = new SpeechRecognizer(speechConfig, audioConfig);
        var startedAt = DateTimeOffset.UtcNow;

        recognizer.Recognized += (_, args) =>
        {
            if (args.Result.Reason != ResultReason.RecognizedSpeech || string.IsNullOrWhiteSpace(args.Result.Text))
            {
                return;
            }

            var speakerId = args.Result.Properties.GetProperty("SpeakerId");
            var diarizedSpeaker = string.IsNullOrWhiteSpace(speakerId) ? "Person 1" : $"Person {speakerId}";
            var line = new TranscriptLine
            {
                Id = Guid.NewGuid(),
                SessionId = sessionId,
                Timestamp = DateTimeOffset.UtcNow - startedAt,
                DiarizedSpeaker = diarizedSpeaker,
                Speaker = diarizedSpeaker,
                Text = args.Result.Text,
                Confidence = 0.95,
                CreatedAt = DateTimeOffset.UtcNow
            };

            _ = onRecognized(line, CancellationToken.None);
        };

        recognizer.Canceled += (_, args) => logger.LogError("Speech recognition cancelled for {SessionId}: {Reason} {Details}", sessionId, args.Reason, args.ErrorDetails);
        _streams[sessionId] = new ActiveStream(stream, recognizer, startedAt);
        return recognizer.StartContinuousRecognitionAsync();
    }

    public Task PushAudioAsync(Guid sessionId, byte[] audioChunk, CancellationToken cancellationToken)
    {
        if (_streams.TryGetValue(sessionId, out var activeStream))
        {
            activeStream.Stream.Write(audioChunk);
        }

        return Task.CompletedTask;
    }

    public async Task StopAsync(Guid sessionId, CancellationToken cancellationToken)
    {
        if (!_streams.TryRemove(sessionId, out var activeStream))
        {
            return;
        }

        await activeStream.Recognizer.StopContinuousRecognitionAsync();
        activeStream.Stream.Close();
        activeStream.Recognizer.Dispose();
    }
}
