using System.Collections.Generic;

namespace Jellyfin.Plugin.StudiosSection.Api;

/// <summary>
/// Result of a pattern preview.
/// </summary>
public sealed class PatternPreviewDto
{
    /// <summary>
    /// Gets or sets the studio names matched by the pattern, most used first.
    /// </summary>
    public IReadOnlyList<string> MatchedStudioNames { get; set; } = [];

    /// <summary>
    /// Gets or sets the number of movies and series using one of the matched names.
    /// </summary>
    public int ItemCount { get; set; }
}
