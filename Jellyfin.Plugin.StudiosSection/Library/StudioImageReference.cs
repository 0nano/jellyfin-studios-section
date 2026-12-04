using System;
using MediaBrowser.Model.Entities;

namespace Jellyfin.Plugin.StudiosSection.Library;

/// <summary>
/// An image of a Jellyfin "Studio" item.
/// </summary>
/// <param name="ItemId">The studio item id.</param>
/// <param name="ImageType">The image type.</param>
/// <param name="Tag">The image tag (cache key).</param>
public sealed record StudioImageReference(Guid ItemId, ImageType ImageType, string? Tag);
