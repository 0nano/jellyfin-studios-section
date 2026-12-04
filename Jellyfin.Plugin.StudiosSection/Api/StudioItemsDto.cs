using System.Collections.Generic;
using MediaBrowser.Model.Dto;

namespace Jellyfin.Plugin.StudiosSection.Api;

/// <summary>
/// The content of a studio page: movies and series are separated.
/// </summary>
public sealed class StudioItemsDto
{
    /// <summary>
    /// Gets or sets the studio.
    /// </summary>
    public StudioCardDto Studio { get; set; } = new();

    /// <summary>
    /// Gets or sets the movies.
    /// </summary>
    public IReadOnlyList<BaseItemDto> Movies { get; set; } = [];

    /// <summary>
    /// Gets or sets the series.
    /// </summary>
    public IReadOnlyList<BaseItemDto> Series { get; set; } = [];
}
