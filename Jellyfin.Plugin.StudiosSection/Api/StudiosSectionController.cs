using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Mime;
using System.Threading.Tasks;
using Jellyfin.Data.Enums;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Database.Implementations.Enums;
using Jellyfin.Plugin.StudiosSection.Configuration;
using Jellyfin.Plugin.StudiosSection.Injection;
using Jellyfin.Plugin.StudiosSection.Library;
using Jellyfin.Plugin.StudiosSection.Matching;
using MediaBrowser.Controller.Dto;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Net;
using MediaBrowser.Model.Dto;
using MediaBrowser.Model.Entities;
using MediaBrowser.Model.Querying;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.StudiosSection.Api;

/// <summary>
/// API of the studios section.
/// </summary>
[ApiController]
[Route("StudiosSection")]
[Authorize]
public class StudiosSectionController : ControllerBase
{
    /// <summary>
    /// Name of the Jellyfin policy restricting an endpoint to administrators.
    /// </summary>
    public const string RequiresElevationPolicy = "RequiresElevation";

    private readonly IStudioIndex _studioIndex;
    private readonly ILibraryManager _libraryManager;
    private readonly IDtoService _dtoService;
    private readonly IAuthorizationContext _authorizationContext;
    private readonly ClientScriptInjector? _injector;
    private readonly Func<PluginConfiguration> _configurationProvider;

    /// <summary>
    /// Initializes a new instance of the <see cref="StudiosSectionController"/> class.
    /// </summary>
    /// <param name="studioIndex">The studio index.</param>
    /// <param name="libraryManager">The library manager.</param>
    /// <param name="dtoService">The DTO service.</param>
    /// <param name="authorizationContext">The authorization context.</param>
    /// <param name="injector">The client script injector.</param>
    [ActivatorUtilitiesConstructor]
    public StudiosSectionController(IStudioIndex studioIndex, ILibraryManager libraryManager, IDtoService dtoService, IAuthorizationContext authorizationContext, ClientScriptInjector injector)
        : this(studioIndex, libraryManager, dtoService, authorizationContext, injector, () => Plugin.Instance?.Configuration ?? new PluginConfiguration())
    {
    }

    /// <summary>
    /// Initializes a new instance of the <see cref="StudiosSectionController"/> class.
    /// </summary>
    /// <param name="studioIndex">The studio index.</param>
    /// <param name="libraryManager">The library manager.</param>
    /// <param name="dtoService">The DTO service.</param>
    /// <param name="authorizationContext">The authorization context.</param>
    /// <param name="injector">The client script injector.</param>
    /// <param name="configurationProvider">Provides the configuration.</param>
    public StudiosSectionController(IStudioIndex studioIndex, ILibraryManager libraryManager, IDtoService dtoService, IAuthorizationContext authorizationContext, ClientScriptInjector? injector, Func<PluginConfiguration> configurationProvider)
    {
        _studioIndex = studioIndex;
        _libraryManager = libraryManager;
        _dtoService = dtoService;
        _authorizationContext = authorizationContext;
        _injector = injector;
        _configurationProvider = configurationProvider;
    }

    /// <summary>
    /// Gets the client script loaded by the web client.
    /// </summary>
    /// <returns>The script.</returns>
    [HttpGet("ClientScript")]
    [AllowAnonymous]
    [Produces("application/javascript")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult GetClientScript()
    {
        Response.Headers.CacheControl = "public, max-age=3600";
        return Content(ClientAssets.Script, "application/javascript; charset=utf-8");
    }

    /// <summary>
    /// Gets the section and its studio cards for the current user.
    /// </summary>
    /// <returns>The section.</returns>
    [HttpGet("Studios")]
    [Produces(MediaTypeNames.Application.Json)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public async Task<ActionResult<StudioSectionDto>> GetStudios()
    {
        var user = await GetUserAsync().ConfigureAwait(false);
        if (user is null)
        {
            return Unauthorized();
        }

        var configuration = _configurationProvider();
        var result = new StudioSectionDto
        {
            Enabled = configuration.Enabled,
            SectionTitle = configuration.SectionTitle ?? string.Empty,
            SectionPosition = configuration.SectionPosition,
            ShowItemCounts = configuration.ShowItemCounts,
        };

        if (!configuration.Enabled)
        {
            return result;
        }

        var snapshot = _studioIndex.GetSnapshot();
        var visible = _studioIndex.GetVisibleItemIds(user);
        var cards = new List<StudioCardDto>();
        foreach (var definition in GetDefinitions(configuration).Where(d => d.Enabled))
        {
            var card = CreateCard(definition, snapshot.Get(definition.Id), visible);
            if (configuration.HideEmptyStudios && card.MovieCount + card.SeriesCount == 0)
            {
                continue;
            }

            cards.Add(card);
        }

        result.Studios = cards;
        return result;
    }

    /// <summary>
    /// Gets the movies and the series of a studio, separately.
    /// </summary>
    /// <param name="studioId">The studio id.</param>
    /// <returns>The studio content.</returns>
    [HttpGet("Studios/{studioId}/Items")]
    [Produces(MediaTypeNames.Application.Json)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<StudioItemsDto>> GetStudioItems([FromRoute] string studioId)
    {
        var user = await GetUserAsync().ConfigureAwait(false);
        if (user is null)
        {
            return Unauthorized();
        }

        var configuration = _configurationProvider();
        var definition = GetDefinitions(configuration).FirstOrDefault(d => string.Equals(d.Id, studioId, StringComparison.OrdinalIgnoreCase));
        if (definition is null || !definition.Enabled)
        {
            return NotFound();
        }

        var matches = _studioIndex.GetSnapshot().Get(definition.Id);
        var visible = _studioIndex.GetVisibleItemIds(user);
        var dtoOptions = new DtoOptions
        {
            Fields = [ItemFields.PrimaryImageAspectRatio, ItemFields.SortName, ItemFields.DateCreated, ItemFields.Studios],
            EnableImages = true,
            EnableUserData = true,
            ImageTypeLimit = 1,
            ImageTypes = [ImageType.Primary, ImageType.Thumb, ImageType.Backdrop],
        };

        return new StudioItemsDto
        {
            Studio = CreateCard(definition, matches, visible),
            Movies = GetDtos(user, matches.MovieIds.Where(visible.Contains), BaseItemKind.Movie, dtoOptions),
            Series = GetDtos(user, matches.SeriesIds.Where(visible.Contains), BaseItemKind.Series, dtoOptions),
        };
    }

    /// <summary>
    /// Gets every studio name found in the libraries (administrators only).
    /// </summary>
    /// <returns>The studio names, most used first.</returns>
    [HttpGet("LibraryStudios")]
    [Authorize(Policy = RequiresElevationPolicy)]
    [Produces(MediaTypeNames.Application.Json)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<IReadOnlyList<LibraryStudioDto>> GetLibraryStudios()
    {
        var snapshot = _studioIndex.GetSnapshot();
        var namesByStudio = snapshot.Studios.Values
            .SelectMany(m => m.MatchedStudioNames.Select(n => (Name: n, m.StudioId)))
            .ToLookup(x => x.Name, x => x.StudioId, StringComparer.OrdinalIgnoreCase);

        return snapshot.LibraryStudios
            .OrderByDescending(kv => kv.Value)
            .ThenBy(kv => kv.Key, StringComparer.OrdinalIgnoreCase)
            .Select(kv => new LibraryStudioDto { Name = kv.Key, ItemCount = kv.Value, StudioIds = namesByStudio[kv.Key].Distinct().ToArray() })
            .ToArray();
    }

    /// <summary>
    /// Tests a pattern against the studio names found in the libraries (administrators only).
    /// </summary>
    /// <param name="request">The pattern.</param>
    /// <returns>The matched studio names.</returns>
    [HttpPost("Preview")]
    [Authorize(Policy = RequiresElevationPolicy)]
    [Produces(MediaTypeNames.Application.Json)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<PatternPreviewDto> Preview([FromBody] PatternPreviewRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        var pattern = StudioPattern.Parse(request.Patterns);
        var matched = _studioIndex.GetSnapshot().LibraryStudios
            .Where(kv => pattern.IsMatch(kv.Key))
            .OrderByDescending(kv => kv.Value)
            .ThenBy(kv => kv.Key, StringComparer.OrdinalIgnoreCase)
            .ToArray();

        return new PatternPreviewDto
        {
            MatchedStudioNames = matched.Select(kv => kv.Key).ToArray(),
            ItemCount = matched.Sum(kv => kv.Value),
        };
    }

    /// <summary>
    /// Gets the default studios (administrators only).
    /// </summary>
    /// <returns>The default studios.</returns>
    [HttpGet("DefaultStudios")]
    [Authorize(Policy = RequiresElevationPolicy)]
    [Produces(MediaTypeNames.Application.Json)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<IReadOnlyList<StudioDefinition>> GetDefaultStudios() => DefaultStudios.Create();

    /// <summary>
    /// Analyzes the libraries again (administrators only).
    /// </summary>
    /// <returns>The number of studio names found.</returns>
    [HttpPost("Refresh")]
    [Authorize(Policy = RequiresElevationPolicy)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<int> Refresh()
    {
        _studioIndex.Invalidate();
        return _studioIndex.Rebuild().LibraryStudios.Count;
    }

    /// <summary>
    /// Gets how the client script is injected (administrators only).
    /// </summary>
    /// <returns>The status.</returns>
    [HttpGet("Status")]
    [Authorize(Policy = RequiresElevationPolicy)]
    [Produces(MediaTypeNames.Application.Json)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<InjectionStatus> GetStatus()
    {
        return _injector?.Status ?? new InjectionStatus("Pending", "Not applied yet.", false);
    }

    private static IEnumerable<StudioDefinition> GetDefinitions(PluginConfiguration configuration)
    {
        return (configuration.Studios ?? [])
            .Where(s => s is not null && !string.IsNullOrWhiteSpace(s.Id))
            .GroupBy(s => s.Id, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First());
    }

    private static StudioCardDto CreateCard(StudioDefinition definition, StudioMatches matches, IReadOnlySet<Guid> visible)
    {
        var card = new StudioCardDto
        {
            Id = definition.Id,
            Name = string.IsNullOrWhiteSpace(definition.Name) ? definition.Id : definition.Name,
            MovieCount = matches.MovieIds.Count(visible.Contains),
            SeriesCount = matches.SeriesIds.Count(visible.Contains),
            LogoUrl = string.IsNullOrWhiteSpace(definition.LogoUrl) ? null : definition.LogoUrl.Trim(),
            Color = string.IsNullOrWhiteSpace(definition.Color) ? null : definition.Color.Trim(),
        };

        if (matches.Image is not null)
        {
            card.ImageItemId = matches.Image.ItemId;
            card.ImageType = matches.Image.ImageType.ToString();
            card.ImageTag = matches.Image.Tag;
        }

        return card;
    }

    private IReadOnlyList<BaseItemDto> GetDtos(User user, IEnumerable<Guid> ids, BaseItemKind kind, DtoOptions dtoOptions)
    {
        var idArray = ids.ToArray();
        if (idArray.Length == 0)
        {
            return [];
        }

        // The user query also applies the parental control of the user.
        var items = _libraryManager.GetItemList(new InternalItemsQuery(user)
        {
            ItemIds = idArray,
            IncludeItemTypes = [kind],
            Recursive = true,
            IsVirtualItem = false,
            OrderBy = [(ItemSortBy.SortName, SortOrder.Ascending)],
            DtoOptions = dtoOptions,
        });

        return _dtoService.GetBaseItemDtos(items, dtoOptions, user);
    }

    private async Task<User?> GetUserAsync()
    {
        var info = await _authorizationContext.GetAuthorizationInfo(Request).ConfigureAwait(false);
        return info?.User;
    }
}
