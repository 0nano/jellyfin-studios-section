using System.Collections.Generic;

namespace Jellyfin.Plugin.StudiosSection.Api;

/// <summary>
/// The home screen section.
/// </summary>
public sealed class StudioSectionDto
{
    /// <summary>
    /// Gets or sets a value indicating whether the section is displayed.
    /// </summary>
    public bool Enabled { get; set; }

    /// <summary>
    /// Gets or sets the section title.
    /// </summary>
    public string SectionTitle { get; set; } = string.Empty;

    /// <summary>
    /// Gets or sets the section position (0 = first, -1 = last).
    /// </summary>
    public int SectionPosition { get; set; }

    /// <summary>
    /// Gets or sets a value indicating whether item counts are displayed.
    /// </summary>
    public bool ShowItemCounts { get; set; }

    /// <summary>
    /// Gets or sets the studio cards.
    /// </summary>
    public IReadOnlyList<StudioCardDto> Studios { get; set; } = [];
}
