using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.StudiosSection.Library;

/// <summary>
/// Movies and series linked to a configured studio.
/// </summary>
public sealed class StudioMatches
{
    /// <summary>
    /// Initializes a new instance of the <see cref="StudioMatches"/> class.
    /// </summary>
    /// <param name="studioId">The studio id.</param>
    /// <param name="movieIds">The ids of the matching movies.</param>
    /// <param name="seriesIds">The ids of the matching series.</param>
    /// <param name="matchedStudioNames">The studio names (from the metadata) that matched, most used first.</param>
    /// <param name="image">The image found for the studio, if any.</param>
    public StudioMatches(string studioId, IReadOnlySet<Guid> movieIds, IReadOnlySet<Guid> seriesIds, IReadOnlyList<string> matchedStudioNames, StudioImageReference? image)
    {
        StudioId = studioId;
        MovieIds = movieIds;
        SeriesIds = seriesIds;
        MatchedStudioNames = matchedStudioNames;
        Image = image;
    }

    /// <summary>
    /// Gets the studio id.
    /// </summary>
    public string StudioId { get; }

    /// <summary>
    /// Gets the ids of the matching movies.
    /// </summary>
    public IReadOnlySet<Guid> MovieIds { get; }

    /// <summary>
    /// Gets the ids of the matching series.
    /// </summary>
    public IReadOnlySet<Guid> SeriesIds { get; }

    /// <summary>
    /// Gets the studio names that matched, most used first.
    /// </summary>
    public IReadOnlyList<string> MatchedStudioNames { get; }

    /// <summary>
    /// Gets the image of the studio known by Jellyfin, if any.
    /// </summary>
    public StudioImageReference? Image { get; }

    /// <summary>
    /// Creates an empty match.
    /// </summary>
    /// <param name="studioId">The studio id.</param>
    /// <returns>The empty match.</returns>
    public static StudioMatches Empty(string studioId)
    {
        return new StudioMatches(studioId, new HashSet<Guid>(), new HashSet<Guid>(), [], null);
    }
}
