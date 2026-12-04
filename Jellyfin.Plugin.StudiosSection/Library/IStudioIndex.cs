using System;
using System.Collections.Generic;
using Jellyfin.Database.Implementations.Entities;

namespace Jellyfin.Plugin.StudiosSection.Library;

/// <summary>
/// Analyzes the libraries and links movies / series to the configured studios.
/// </summary>
public interface IStudioIndex
{
    /// <summary>
    /// Gets the current snapshot, (re)building it when the libraries or the configuration changed.
    /// </summary>
    /// <returns>The snapshot.</returns>
    StudioIndexSnapshot GetSnapshot();

    /// <summary>
    /// Forces a rebuild of the index.
    /// </summary>
    /// <returns>The new snapshot.</returns>
    StudioIndexSnapshot Rebuild();

    /// <summary>
    /// Marks the index as outdated: it is rebuilt on next access.
    /// </summary>
    void Invalidate();

    /// <summary>
    /// Gets the ids of the movies and series a user is allowed to see.
    /// </summary>
    /// <param name="user">The user.</param>
    /// <returns>The visible ids.</returns>
    IReadOnlySet<Guid> GetVisibleItemIds(User user);
}
