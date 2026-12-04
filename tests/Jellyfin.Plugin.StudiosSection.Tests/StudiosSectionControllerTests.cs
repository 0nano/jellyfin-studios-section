using System.Reflection;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.StudiosSection.Api;
using Jellyfin.Plugin.StudiosSection.Configuration;
using Jellyfin.Plugin.StudiosSection.Library;
using MediaBrowser.Controller.Dto;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Net;
using MediaBrowser.Model.Dto;
using MediaBrowser.Model.Entities;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Xunit;

namespace Jellyfin.Plugin.StudiosSection.Tests;

public class StudiosSectionControllerTests
{
    private readonly LibraryFixture _library = new();
    private readonly User _user = LibraryFixture.CreateUser();
    private readonly Mock<IDtoService> _dtoService = new();
    private PluginConfiguration _configuration = new();
    private User? _authenticatedUser;

    public StudiosSectionControllerTests()
    {
        _authenticatedUser = _user;
        _dtoService
            .Setup(d => d.GetBaseItemDtos(It.IsAny<IReadOnlyList<BaseItem>>(), It.IsAny<DtoOptions>(), It.IsAny<User?>(), It.IsAny<BaseItem?>(), It.IsAny<bool>()))
            .Returns((IReadOnlyList<BaseItem> items, DtoOptions _, User? _, BaseItem? _, bool _) =>
                items.Select(i => new BaseItemDto { Id = i.Id, Name = i.Name, Type = i.GetBaseItemKind() }).ToList());
    }

    private StudiosSectionController CreateController()
    {
        var index = new StudioIndex(_library.LibraryManager.Object, NullLogger<StudioIndex>.Instance, () => _configuration, () => DateTime.UtcNow);
        var authorization = new Mock<IAuthorizationContext>();
        authorization
            .Setup(a => a.GetAuthorizationInfo(It.IsAny<HttpRequest>()))
            .ReturnsAsync(() => new AuthorizationInfo { User = _authenticatedUser!, IsAuthenticated = _authenticatedUser is not null });
        return new StudiosSectionController(index, _library.LibraryManager.Object, _dtoService.Object, authorization.Object, null, () => _configuration)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
        };
    }

    [Fact]
    public async Task Studios_ReturnsTheCardsInConfigurationOrder_WithCountsOfTheUser()
    {
        _library.AddMovie("Toy Story", "Pixar");
        _library.AddMovie("Cars", "Pixar");
        _library.AddSeries("Stranger Things", "Netflix");
        _library.AddMovie("Glass Onion", "Netflix");
        var hidden = _library.AddMovie("Hidden", "Netflix");
        _library.HiddenForUser[_user.Id] = [hidden.Id];

        var result = (await CreateController().GetStudios()).Value!;

        Assert.True(result.Enabled);
        Assert.Equal(["pixar", "netflix"], result.Studios.Select(s => s.Id));
        var netflix = result.Studios[1];
        Assert.Equal("Netflix", netflix.Name);
        Assert.Equal(1, netflix.MovieCount);
        Assert.Equal(1, netflix.SeriesCount);
        Assert.Equal("#e50914", netflix.Color);
        Assert.Equal(2, result.Studios[0].MovieCount);
    }

    [Fact]
    public async Task Studios_ShowsEmptyAndHidesDisabledStudios_AccordingToSettings()
    {
        _library.AddMovie("Toy Story", "Pixar");
        _configuration.HideEmptyStudios = false;
        _configuration.Studios.Single(s => s.Id == "netflix").Enabled = false;

        var result = (await CreateController().GetStudios()).Value!;

        Assert.Equal(DefaultStudios.Create().Length - 1, result.Studios.Count);
        Assert.DoesNotContain(result.Studios, s => s.Id == "netflix");
        Assert.Contains(result.Studios, s => s.Id == "a24" && s.MovieCount == 0);
    }

    [Fact]
    public async Task Studios_WhenDisabled_ReturnsNoCard()
    {
        _library.AddMovie("Toy Story", "Pixar");
        _configuration.Enabled = false;
        var result = (await CreateController().GetStudios()).Value!;
        Assert.False(result.Enabled);
        Assert.Empty(result.Studios);
    }

    [Fact]
    public async Task Studios_ExposesTheLogoSources()
    {
        _library.AddMovie("Stranger Things", "Netflix");
        _library.AddMovie("Toy Story", "Pixar");
        var studio = _library.AddStudio("Netflix", ImageType.Thumb);
        _configuration.Studios.Single(s => s.Id == "pixar").LogoUrl = " https://example.org/pixar.svg ";

        var result = (await CreateController().GetStudios()).Value!;

        var netflix = result.Studios.Single(s => s.Id == "netflix");
        Assert.Equal(studio.Id, netflix.ImageItemId);
        Assert.Equal("Thumb", netflix.ImageType);
        Assert.NotNull(netflix.ImageTag);
        Assert.Equal("https://example.org/pixar.svg", result.Studios.Single(s => s.Id == "pixar").LogoUrl);
    }

    [Fact]
    public async Task Studios_RequiresAUser()
    {
        _authenticatedUser = null;
        Assert.IsType<UnauthorizedResult>((await CreateController().GetStudios()).Result);
    }

    [Fact]
    public async Task StudioItems_SeparatesMoviesAndSeries()
    {
        var b = _library.AddMovie("B movie", "Walt Disney Pictures");
        var a = _library.AddMovie("A movie", "Pixar", "Walt Disney Pictures");
        var series = _library.AddSeries("Series", "Disney+");
        _library.AddMovie("Other", "Netflix");
        var hidden = _library.AddSeries("Hidden", "Disney Channel");
        _library.HiddenForUser[_user.Id] = [hidden.Id];

        var result = (await CreateController().GetStudioItems("disney")).Value!;

        Assert.Equal("Disney", result.Studio.Name);
        Assert.Equal([a.Id, b.Id], result.Movies.Select(m => m.Id));
        Assert.All(result.Movies, m => Assert.Equal(Jellyfin.Data.Enums.BaseItemKind.Movie, m.Type));
        Assert.Equal([series.Id], result.Series.Select(s => s.Id));
        Assert.Equal(2, result.Studio.MovieCount);
        Assert.Equal(1, result.Studio.SeriesCount);
        _dtoService.Verify(d => d.GetBaseItemDtos(It.IsAny<IReadOnlyList<BaseItem>>(), It.IsAny<DtoOptions>(), _user, It.IsAny<BaseItem?>(), It.IsAny<bool>()), Times.Exactly(2));
    }

    [Fact]
    public async Task StudioItems_UsesAUserQuery_ForParentalControl()
    {
        _library.AddMovie("Movie", "Netflix");
        await CreateController().GetStudioItems("NETFLIX");
        var query = _library.Queries.Last(q => q.ItemIds.Length > 0);
        Assert.Same(_user, query.User);
    }

    [Theory]
    [InlineData("unknown")]
    [InlineData("netflix")]
    public async Task StudioItems_UnknownOrDisabledStudio_Returns404(string studioId)
    {
        _configuration.Studios.Single(s => s.Id == "netflix").Enabled = false;
        Assert.IsType<NotFoundResult>((await CreateController().GetStudioItems(studioId)).Result);
    }

    [Fact]
    public async Task StudioItems_WithoutItems_ReturnsEmptyLists()
    {
        var result = (await CreateController().GetStudioItems("a24")).Value!;
        Assert.Empty(result.Movies);
        Assert.Empty(result.Series);
    }

    [Fact]
    public void LibraryStudios_ListsEveryStudioNameWithTheMatchingStudios()
    {
        _library.AddMovie("1", "Pixar", "Walt Disney Pictures");
        _library.AddMovie("2", "Pixar");
        _library.AddMovie("3", "Gaumont");

        var result = CreateController().GetLibraryStudios().Value!;

        Assert.Equal(["Pixar", "Gaumont", "Walt Disney Pictures"], result.Select(s => s.Name));
        Assert.Equal(2, result[0].ItemCount);
        Assert.Equal(["pixar"], result[0].StudioIds);
        Assert.Empty(result[1].StudioIds);
        Assert.Equal(["disney"], result[2].StudioIds);
    }

    [Fact]
    public void Preview_TestsAPatternAgainstTheLibraries()
    {
        _library.AddMovie("1", "Gaumont");
        _library.AddMovie("2", "Gaumont Film Company");
        _library.AddMovie("3", "Gaumont Film Company");
        _library.AddMovie("4", "Pathé");

        var result = CreateController().Preview(new PatternPreviewRequest { Patterns = "Gaumont;Pathe" }).Value!;
        Assert.Equal(["Gaumont Film Company", "Gaumont", "Pathé"], result.MatchedStudioNames);
        Assert.Equal(4, result.ItemCount);
    }

    [Fact]
    public void ClientScript_IsAnonymousAndContainsTheStylesheet()
    {
        var controller = CreateController();
        var result = Assert.IsType<ContentResult>(controller.GetClientScript());
        Assert.StartsWith("application/javascript", result.ContentType, StringComparison.Ordinal);
        Assert.Contains("__studiosSectionLoaded", result.Content, StringComparison.Ordinal);
        Assert.DoesNotContain(ClientAssets.CssPlaceholder, result.Content, StringComparison.Ordinal);
        Assert.Contains(".sss-card", result.Content, StringComparison.Ordinal);
        Assert.NotNull(typeof(StudiosSectionController).GetMethod(nameof(StudiosSectionController.GetClientScript))!.GetCustomAttribute<AllowAnonymousAttribute>());
    }

    [Theory]
    [InlineData(nameof(StudiosSectionController.GetLibraryStudios))]
    [InlineData(nameof(StudiosSectionController.Preview))]
    [InlineData(nameof(StudiosSectionController.GetDefaultStudios))]
    [InlineData(nameof(StudiosSectionController.Refresh))]
    [InlineData(nameof(StudiosSectionController.GetStatus))]
    public void AdministrationEndpoints_RequireElevation(string methodName)
    {
        var attribute = typeof(StudiosSectionController).GetMethod(methodName)!.GetCustomAttribute<AuthorizeAttribute>();
        Assert.Equal("RequiresElevation", attribute?.Policy);
    }

    [Fact]
    public void Controller_RequiresAuthentication()
    {
        Assert.NotNull(typeof(StudiosSectionController).GetCustomAttribute<AuthorizeAttribute>());
    }
}
