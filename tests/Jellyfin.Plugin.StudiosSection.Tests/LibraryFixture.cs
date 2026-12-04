using Jellyfin.Data.Enums;
using Jellyfin.Database.Implementations.Entities;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Entities.Movies;
using MediaBrowser.Controller.Entities.TV;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Entities;
using Moq;

namespace Jellyfin.Plugin.StudiosSection.Tests;

/// <summary>
/// A fake library: movies, series and studio items, with per-user visibility.
/// </summary>
public sealed class LibraryFixture
{
    public LibraryFixture()
    {
        LibraryManager = new Mock<ILibraryManager>();
        LibraryManager
            .Setup(m => m.GetItemList(It.IsAny<InternalItemsQuery>()))
            .Returns((InternalItemsQuery query) => Query(query));
        LibraryManager
            .Setup(m => m.GetItemIds(It.IsAny<InternalItemsQuery>()))
            .Returns((InternalItemsQuery query) => Query(query).Select(i => i.Id).ToList());
    }

    public Mock<ILibraryManager> LibraryManager { get; }

    public List<BaseItem> Items { get; } = [];

    public List<InternalItemsQuery> Queries { get; } = [];

    /// <summary>Gets the items hidden per user id (e.g. library access or parental control).</summary>
    public Dictionary<Guid, HashSet<Guid>> HiddenForUser { get; } = [];

    public Movie AddMovie(string name, params string[] studios)
    {
        var movie = new Movie { Id = Guid.NewGuid(), Name = name, SortName = name, Studios = studios, ProductionYear = 2000 };
        Items.Add(movie);
        return movie;
    }

    public Series AddSeries(string name, params string[] studios)
    {
        var series = new Series { Id = Guid.NewGuid(), Name = name, SortName = name, Studios = studios };
        Items.Add(series);
        return series;
    }

    public Studio AddStudio(string name, ImageType? imageType)
    {
        var studio = new Studio { Id = Guid.NewGuid(), Name = name };
        if (imageType is not null)
        {
            studio.ImageInfos = [new ItemImageInfo { Path = "/metadata/studio/" + name + ".jpg", Type = imageType.Value, DateModified = new DateTime(2025, 1, 1, 0, 0, 0, DateTimeKind.Utc) }];
        }

        Items.Add(studio);
        return studio;
    }

    public static User CreateUser(string name = "user") => new(name, "Jellyfin.Server.Implementations.Users.DefaultAuthenticationProvider", "Jellyfin.Server.Implementations.Users.DefaultPasswordResetProvider") { Id = Guid.NewGuid() };

    public void RaiseItemAdded(BaseItem item)
    {
        LibraryManager.Raise(m => m.ItemAdded += null, LibraryManager.Object, new ItemChangeEventArgs { Item = item });
    }

    public void RaiseItemRemoved(BaseItem item)
    {
        LibraryManager.Raise(m => m.ItemRemoved += null, LibraryManager.Object, new ItemChangeEventArgs { Item = item });
    }

    private List<BaseItem> Query(InternalItemsQuery query)
    {
        Queries.Add(query);
        IEnumerable<BaseItem> result = Items;
        if (query.IncludeItemTypes.Length > 0)
        {
            result = result.Where(i => query.IncludeItemTypes.Contains(i.GetBaseItemKind()));
        }

        if (query.ItemIds.Length > 0)
        {
            result = result.Where(i => query.ItemIds.Contains(i.Id));
        }

        if (query.User is not null && HiddenForUser.TryGetValue(query.User.Id, out var hidden))
        {
            result = result.Where(i => !hidden.Contains(i.Id));
        }

        if (query.OrderBy.Count > 0 && query.OrderBy[0].OrderBy == ItemSortBy.SortName)
        {
            result = result.OrderBy(i => i.SortName, StringComparer.OrdinalIgnoreCase);
        }

        return result.ToList();
    }
}
