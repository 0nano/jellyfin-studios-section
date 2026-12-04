using System.Collections.Generic;

namespace Jellyfin.Plugin.StudiosSection.Api;

/// <summary>
/// A studio name found in the libraries.
/// </summary>
public sealed class LibraryStudioDto
{
    /// <summary>
    /// Gets or sets the studio name, as written in the metadata.
    /// </summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>
    /// Gets or sets the number of movies and series using this studio.
    /// </summary>
    public int ItemCount { get; set; }

    /// <summary>
    /// Gets or sets the ids of the configured studios matching this name.
    /// </summary>
    public IReadOnlyList<string> StudioIds { get; set; } = [];
}
