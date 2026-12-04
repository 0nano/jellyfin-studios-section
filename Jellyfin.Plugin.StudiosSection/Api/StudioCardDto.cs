using System;

namespace Jellyfin.Plugin.StudiosSection.Api;

/// <summary>
/// A studio card.
/// </summary>
public sealed class StudioCardDto
{
    /// <summary>
    /// Gets or sets the studio id.
    /// </summary>
    public string Id { get; set; } = string.Empty;

    /// <summary>
    /// Gets or sets the display name.
    /// </summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>
    /// Gets or sets the number of movies visible by the user.
    /// </summary>
    public int MovieCount { get; set; }

    /// <summary>
    /// Gets or sets the number of series visible by the user.
    /// </summary>
    public int SeriesCount { get; set; }

    /// <summary>
    /// Gets or sets the custom logo URL, if any.
    /// </summary>
    public string? LogoUrl { get; set; }

    /// <summary>
    /// Gets or sets the id of the Jellyfin studio item holding the logo, if any.
    /// </summary>
    public Guid? ImageItemId { get; set; }

    /// <summary>
    /// Gets or sets the image type of <see cref="ImageItemId"/>.
    /// </summary>
    public string? ImageType { get; set; }

    /// <summary>
    /// Gets or sets the image tag of <see cref="ImageItemId"/>.
    /// </summary>
    public string? ImageTag { get; set; }

    /// <summary>
    /// Gets or sets the accent color.
    /// </summary>
    public string? Color { get; set; }
}
