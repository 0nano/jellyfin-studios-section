using Jellyfin.Data.Enums;
using Jellyfin.Plugin.StudiosSection.Configuration;
using Jellyfin.Plugin.StudiosSection.Library;
using MediaBrowser.Model.Entities;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Xunit;

namespace Jellyfin.Plugin.StudiosSection.Tests;

public class StudioIndexTests
{
    private readonly LibraryFixture _library = new();
    private PluginConfiguration _configuration = new();
    private DateTime _now = new(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);

    private StudioIndex CreateIndex() => new(_library.LibraryManager.Object, NullLogger<StudioIndex>.Instance, () => _configuration, () => _now);

    [Fact]
    public void LinksMoviesAndSeriesToStudios_FromTheirMetadata()
    {
        var toyStory = _library.AddMovie("Toy Story", "Pixar Animation Studios", "Walt Disney Pictures");
        var frozen = _library.AddMovie("Frozen", "Walt Disney Animation Studios");
        var strangerThings = _library.AddSeries("Stranger Things", "21 Laps Entertainment", "Netflix");
        var mandalorian = _library.AddSeries("The Mandalorian", "Lucasfilm Ltd.", "Disney+");
        var unknown = _library.AddMovie("Indie", "Some Indie Studio");
        _library.AddMovie("No studio");

        var snapshot = CreateIndex().GetSnapshot();

        var disney = snapshot.Get("disney");
        Assert.Equal(new[] { toyStory.Id, frozen.Id }.Order(), disney.MovieIds.Order());
        Assert.Equal([mandalorian.Id], disney.SeriesIds);
        Assert.Equal([toyStory.Id], snapshot.Get("pixar").MovieIds);
        Assert.Empty(snapshot.Get("pixar").SeriesIds);
        Assert.Equal([strangerThings.Id], snapshot.Get("netflix").SeriesIds);
        Assert.Equal([mandalorian.Id], snapshot.Get("lucasfilm").SeriesIds);
        Assert.DoesNotContain(snapshot.Studios.Values, s => s.MovieIds.Contains(unknown.Id));
        Assert.Equal(1, snapshot.LibraryStudios["Some Indie Studio"]);
        Assert.Equal(1, snapshot.LibraryStudios["Walt Disney Pictures"]);
    }

    [Fact]
    public void MatchedStudioNames_AreSortedByUsage()
    {
        _library.AddMovie("A", "Walt Disney Pictures");
        _library.AddMovie("B", "Walt Disney Pictures");
        _library.AddMovie("C", "Disney+");

        var disney = CreateIndex().GetSnapshot().Get("disney");
        Assert.Equal(["Walt Disney Pictures", "Disney+"], disney.MatchedStudioNames);
    }

    [Fact]
    public void QueriesOnlyMoviesAndSeries_Recursively()
    {
        CreateIndex().GetSnapshot();
        var query = _library.Queries.First();
        Assert.Equal(new[] { BaseItemKind.Movie, BaseItemKind.Series }, query.IncludeItemTypes);
        Assert.True(query.Recursive);
        Assert.False(query.IsVirtualItem);
        Assert.Null(query.User);
    }

    [Fact]
    public void Snapshot_IsCachedUntilTheLibraryChanges()
    {
        _library.AddMovie("Toy Story", "Pixar");
        var index = CreateIndex();
        var first = index.GetSnapshot();
        Assert.Same(first, index.GetSnapshot());

        var cars = _library.AddMovie("Cars", "Pixar");
        _library.RaiseItemAdded(cars);
        var second = index.GetSnapshot();
        Assert.NotSame(first, second);
        Assert.Equal(2, second.Get("pixar").MovieIds.Count);

        _library.Items.Remove(cars);
        _library.RaiseItemRemoved(cars);
        Assert.Single(index.GetSnapshot().Get("pixar").MovieIds);
    }

    [Fact]
    public void Snapshot_IsRebuiltWhenThePatternsChange()
    {
        _library.AddMovie("Le Dîner de cons", "Gaumont");
        var index = CreateIndex();
        Assert.False(index.GetSnapshot().Studios.ContainsKey("gaumont"));

        _configuration = new PluginConfiguration
        {
            Studios = [new StudioDefinition { Id = "gaumont", Name = "Gaumont", Patterns = "Gaumont" }],
        };
        Assert.Single(index.GetSnapshot().Get("gaumont").MovieIds);
    }

    [Fact]
    public void DuplicatedOrInvalidDefinitions_AreIgnored()
    {
        _library.AddMovie("Movie", "Netflix");
        _configuration = new PluginConfiguration
        {
            Studios =
            [
                new StudioDefinition { Id = "netflix", Name = "Netflix", Patterns = "Netflix" },
                new StudioDefinition { Id = "NETFLIX", Name = "Duplicate", Patterns = "Nothing" },
                new StudioDefinition { Id = "", Name = "No id", Patterns = "Netflix" },
                null!,
            ],
        };
        var snapshot = CreateIndex().GetSnapshot();
        Assert.Single(snapshot.Studios);
        Assert.Single(snapshot.Get("netflix").MovieIds);
    }

    [Fact]
    public void UnknownStudio_ReturnsAnEmptyMatch()
    {
        var matches = CreateIndex().GetSnapshot().Get("does-not-exist");
        Assert.Empty(matches.MovieIds);
        Assert.Empty(matches.SeriesIds);
    }

    [Fact]
    public void StudioImage_IsTakenFromTheJellyfinStudioItem()
    {
        _library.AddMovie("Movie", "Netflix");
        var netflix = _library.AddStudio("Netflix", ImageType.Thumb);
        _library.AddStudio("Pixar", null);
        var disneyPlus = _library.AddStudio("Disney+", ImageType.Primary);
        _library.AddMovie("Other", "Disney+");

        var snapshot = CreateIndex().GetSnapshot();
        Assert.Equal(netflix.Id, snapshot.Get("netflix").Image?.ItemId);
        Assert.Equal(ImageType.Thumb, snapshot.Get("netflix").Image?.ImageType);
        Assert.Null(snapshot.Get("pixar").Image);
        Assert.Equal(disneyPlus.Id, snapshot.Get("disney").Image?.ItemId);
        Assert.Equal(ImageType.Primary, snapshot.Get("disney").Image?.ImageType);
    }

    [Fact]
    public void VisibleItems_AreQueriedPerUserAndCached()
    {
        var movie = _library.AddMovie("Movie", "Netflix");
        var hidden = _library.AddMovie("Hidden", "Netflix");
        var user = LibraryFixture.CreateUser();
        _library.HiddenForUser[user.Id] = [hidden.Id];
        var index = CreateIndex();

        var visible = index.GetVisibleItemIds(user);
        Assert.Equal([movie.Id], visible);
        Assert.Same(visible, index.GetVisibleItemIds(user));
        Assert.Same(user, _library.Queries.Last().User);

        _now = _now.AddMinutes(5);
        Assert.NotSame(visible, index.GetVisibleItemIds(user));
    }

    [Fact]
    public void Failure_ReturnsTheLastSnapshot()
    {
        _library.AddMovie("Movie", "Netflix");
        var index = CreateIndex();
        var first = index.GetSnapshot();

        _library.LibraryManager.Setup(m => m.GetItemList(It.IsAny<MediaBrowser.Controller.Entities.InternalItemsQuery>())).Throws(new InvalidOperationException("database locked"));
        index.Invalidate();
        Assert.Same(first, index.GetSnapshot());
    }
}
