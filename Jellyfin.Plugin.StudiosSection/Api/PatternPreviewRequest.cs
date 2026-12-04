namespace Jellyfin.Plugin.StudiosSection.Api;

/// <summary>
/// Request of a pattern preview.
/// </summary>
public sealed class PatternPreviewRequest
{
    /// <summary>
    /// Gets or sets the pattern to test.
    /// </summary>
    public string Patterns { get; set; } = string.Empty;
}
