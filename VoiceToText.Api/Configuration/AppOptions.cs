namespace VoiceToText.Api.Configuration;

public sealed class AzureSpeechOptions
{
    public string Key { get; set; } = string.Empty;
    public string Region { get; set; } = string.Empty;
    public string Language { get; set; } = "en-US";
}

public sealed class StorageOptions
{
    public string AudioFolder { get; set; } = "Uploads/Audio";
}
