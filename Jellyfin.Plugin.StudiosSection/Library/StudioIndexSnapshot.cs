using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.StudiosSection.Library;

/// <summary>
/// The result of the analysis of the libraries: which movies and series belong to which configured studio.
/// </summary>
public sealed class StudioIndexSnapshot
{
    /// <summary>
    /// Initializes a new instance of the <see cref="StudioIndexSnapshot"/> class.
    /// </summary>
    /// <param name="builtAt">When the snapshot was built.</param>
    /// <param name="studios">The matches of every configured studio, by studio id.</param>
    /// <param name="libraryStudios">Every studio name found in the libraries, with its number of items.</param>
    public StudioIndexSnapshot(DateTime builtAt, IReadOnlyDictionary<string, StudioMatches> studios, IReadOnlyDictionary<string, int> libraryStudios)
    {
        BuiltAt = builtAt;
        Studios = studios;
        LibraryStudios = libraryStudios;
    }

    /// <summary>
    /// Gets an empty snapshot.
    /// </summary>
    public static StudioIndexSnapshot Empty { get; } = new(DateTime.MinValue, new Dictionary<string, StudioMatches>(), new Dictionary<string, int>());

    /// <summary>
    /// Gets the date the snapshot was built (UTC).
    /// </summary>
    public DateTime BuiltAt { get; }

    /// <summary>
    /// Gets the matches by studio id.
    /// </summary>
    public IReadOnlyDictionary<string, StudioMatches> Studios { get; }

    /// <summary>
    /// Gets the studio names found in the libraries, with their number of movies and series.
    /// </summary>
    public IReadOnlyDictionary<string, int> LibraryStudios { get; }

    /// <summary>
    /// Gets the matches of a studio.
    /// </summary>
    /// <param name="studioId">The studio id.</param>
    /// <returns>The matches, never null.</returns>
    public StudioMatches Get(string studioId)
    {
        return Studios.TryGetValue(studioId, out var matches) ? matches : StudioMatches.Empty(studioId);
    }
}
