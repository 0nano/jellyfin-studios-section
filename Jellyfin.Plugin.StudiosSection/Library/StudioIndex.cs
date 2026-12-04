using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Jellyfin.Data.Enums;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.StudiosSection.Configuration;
using Jellyfin.Plugin.StudiosSection.Matching;
using MediaBrowser.Controller.Dto;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Entities.Movies;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Entities;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.StudiosSection.Library;

/// <summary>
/// Default <see cref="IStudioIndex"/> implementation: reads the studios stored in the metadata of every movie and
/// series and compares them to the patterns of the configured studios.
/// </summary>
public sealed class StudioIndex : IStudioIndex, IDisposable
{
    private static readonly TimeSpan _visibleItemsLifetime = TimeSpan.FromMinutes(2);
    private static readonly ImageType[] _preferredImageTypes = [ImageType.Thumb, ImageType.Logo, ImageType.Primary];

    private readonly ILibraryManager _libraryManager;
    private readonly ILogger<StudioIndex> _logger;
    private readonly Func<PluginConfiguration> _configurationProvider;
    private readonly Func<DateTime> _clock;
    private readonly object _buildLock = new();
    private readonly ConcurrentDictionary<Guid, (DateTime CreatedAt, IReadOnlySet<Guid> Ids)> _visibleItems = new();

    private StudioIndexSnapshot? _snapshot;
    private string? _snapshotFingerprint;
    private volatile bool _dirty = true;

    /// <summary>
    /// Initializes a new instance of the <see cref="StudioIndex"/> class.
    /// </summary>
    /// <param name="libraryManager">The library manager.</param>
    /// <param name="logger">The logger.</param>
    public StudioIndex(ILibraryManager libraryManager, ILogger<StudioIndex> logger)
        : this(libraryManager, logger, () => Plugin.Instance?.Configuration ?? new PluginConfiguration(), () => DateTime.UtcNow)
    {
    }

    /// <summary>
    /// Initializes a new instance of the <see cref="StudioIndex"/> class.
    /// </summary>
    /// <param name="libraryManager">The library manager.</param>
    /// <param name="logger">The logger.</param>
    /// <param name="configurationProvider">Provides the current configuration.</param>
    /// <param name="clock">Provides the current UTC date.</param>
    public StudioIndex(ILibraryManager libraryManager, ILogger<StudioIndex> logger, Func<PluginConfiguration> configurationProvider, Func<DateTime> clock)
    {
        _libraryManager = libraryManager;
        _logger = logger;
        _configurationProvider = configurationProvider;
        _clock = clock;

        _libraryManager.ItemAdded += OnLibraryChanged;
        _libraryManager.ItemUpdated += OnLibraryChanged;
        _libraryManager.ItemRemoved += OnLibraryChanged;
    }

    /// <inheritdoc />
    public StudioIndexSnapshot GetSnapshot()
    {
        var configuration = _configurationProvider();
        var fingerprint = GetFingerprint(configuration);
        var snapshot = _snapshot;
        if (snapshot is not null && !_dirty && string.Equals(fingerprint, _snapshotFingerprint, StringComparison.Ordinal))
        {
            return snapshot;
        }

        lock (_buildLock)
        {
            if (_snapshot is not null && !_dirty && string.Equals(fingerprint, _snapshotFingerprint, StringComparison.Ordinal))
            {
                return _snapshot;
            }

            return BuildLocked();
        }
    }

    /// <inheritdoc />
    public StudioIndexSnapshot Rebuild()
    {
        lock (_buildLock)
        {
            return BuildLocked();
        }
    }

    /// <inheritdoc />
    public void Invalidate()
    {
        _dirty = true;
        _visibleItems.Clear();
    }

    /// <inheritdoc />
    public IReadOnlySet<Guid> GetVisibleItemIds(User user)
    {
        ArgumentNullException.ThrowIfNull(user);
        var now = _clock();
        if (_visibleItems.TryGetValue(user.Id, out var cached) && now - cached.CreatedAt < _visibleItemsLifetime)
        {
            return cached.Ids;
        }

        var query = new InternalItemsQuery(user)
        {
            IncludeItemTypes = [BaseItemKind.Movie, BaseItemKind.Series],
            Recursive = true,
            IsVirtualItem = false,
        };

        IReadOnlySet<Guid> ids = _libraryManager.GetItemIds(query).ToHashSet();
        _visibleItems[user.Id] = (now, ids);
        return ids;
    }

    /// <inheritdoc />
    public void Dispose()
    {
        _libraryManager.ItemAdded -= OnLibraryChanged;
        _libraryManager.ItemUpdated -= OnLibraryChanged;
        _libraryManager.ItemRemoved -= OnLibraryChanged;
    }

    private void OnLibraryChanged(object? sender, ItemChangeEventArgs e)
    {
        if (e.Item is Movie or MediaBrowser.Controller.Entities.TV.Series or MediaBrowser.Controller.Entities.Studio)
        {
            Invalidate();
        }
    }

    private StudioIndexSnapshot BuildLocked()
    {
        // Reset the flag first: a change happening during the build marks the index dirty again.
        _dirty = false;
        _visibleItems.Clear();
        try
        {
            var configuration = _configurationProvider();
            var snapshot = Build(configuration);
            _snapshot = snapshot;
            _snapshotFingerprint = GetFingerprint(configuration);
            return snapshot;
        }
        catch (Exception ex)
        {
            _dirty = true;
            _logger.LogError(ex, "Studios section: unable to analyze the libraries");
            return _snapshot ?? StudioIndexSnapshot.Empty;
        }
    }

    private static string GetFingerprint(PluginConfiguration configuration)
    {
        // The index only depends on the ids, names and patterns of the studios.
        return string.Join('\u001f', (configuration.Studios ?? []).Where(s => s is not null).Select(s => s.Id + '\u001e' + s.Name + '\u001e' + s.Patterns));
    }

    private StudioIndexSnapshot Build(PluginConfiguration configuration)
    {
        var started = _clock();
        var definitions = (configuration.Studios ?? [])
            .Where(s => s is not null && !string.IsNullOrWhiteSpace(s.Id))
            .GroupBy(s => s.Id, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .ToArray();
        var patterns = definitions.ToDictionary(d => d.Id, d => StudioPattern.Parse(d.Patterns), StringComparer.OrdinalIgnoreCase);

        var items = _libraryManager.GetItemList(new InternalItemsQuery
        {
            IncludeItemTypes = [BaseItemKind.Movie, BaseItemKind.Series],
            Recursive = true,
            IsVirtualItem = false,
            DtoOptions = new DtoOptions(false) { EnableImages = false, EnableUserData = false },
        });

        // Studio name (as written in the metadata) -> number of items, and the studio ids it matches.
        var libraryStudios = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var nameMatches = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase);
        var movies = definitions.ToDictionary(d => d.Id, _ => new HashSet<Guid>(), StringComparer.OrdinalIgnoreCase);
        var series = definitions.ToDictionary(d => d.Id, _ => new HashSet<Guid>(), StringComparer.OrdinalIgnoreCase);
        var namesUsage = definitions.ToDictionary(d => d.Id, _ => new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase), StringComparer.OrdinalIgnoreCase);

        foreach (var item in items)
        {
            var target = item switch
            {
                Movie => movies,
                MediaBrowser.Controller.Entities.TV.Series => series,
                _ => null
            };

            if (target is null || item.Studios is null || item.Studios.Length == 0)
            {
                continue;
            }

            foreach (var studioName in item.Studios.Where(n => !string.IsNullOrWhiteSpace(n)).Distinct(StringComparer.OrdinalIgnoreCase))
            {
                libraryStudios[studioName] = libraryStudios.GetValueOrDefault(studioName) + 1;

                if (!nameMatches.TryGetValue(studioName, out var studioIds))
                {
                    var normalized = StudioNameNormalizer.Normalize(studioName);
                    studioIds = patterns.Where(p => p.Value.IsNormalizedMatch(normalized)).Select(p => p.Key).ToArray();
                    nameMatches[studioName] = studioIds;
                }

                foreach (var studioId in studioIds)
                {
                    target[studioId].Add(item.Id);
                    var usage = namesUsage[studioId];
                    usage[studioName] = usage.GetValueOrDefault(studioName) + 1;
                }
            }
        }

        var studioItems = LoadStudioItems();
        var result = new Dictionary<string, StudioMatches>(StringComparer.OrdinalIgnoreCase);
        foreach (var definition in definitions)
        {
            var matchedNames = namesUsage[definition.Id]
                .OrderByDescending(kv => kv.Value)
                .ThenBy(kv => kv.Key, StringComparer.OrdinalIgnoreCase)
                .Select(kv => kv.Key)
                .ToArray();
            var image = FindImage(definition, patterns[definition.Id], matchedNames, studioItems);
            result[definition.Id] = new StudioMatches(definition.Id, movies[definition.Id], series[definition.Id], matchedNames, image);
        }

        _logger.LogInformation(
            "Studios section: analyzed {ItemCount} movies/series, {StudioNameCount} studio names, {StudioCount} configured studios in {Elapsed} ms",
            items.Count,
            libraryStudios.Count,
            definitions.Length,
            (int)(_clock() - started).TotalMilliseconds);

        return new StudioIndexSnapshot(_clock(), result, libraryStudios);
    }

    private Dictionary<string, BaseItem> LoadStudioItems()
    {
        var byName = new Dictionary<string, BaseItem>(StringComparer.Ordinal);
        try
        {
            var studios = _libraryManager.GetItemList(new InternalItemsQuery
            {
                IncludeItemTypes = [BaseItemKind.Studio],
                DtoOptions = new DtoOptions(false) { EnableImages = true, EnableUserData = false },
            });

            foreach (var studio in studios)
            {
                var key = StudioNameNormalizer.Normalize(studio.Name);
                if (key.Length > 0 && !byName.ContainsKey(key) && GetImage(studio) is not null)
                {
                    byName[key] = studio;
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Studios section: unable to read the studio images");
        }

        return byName;
    }

    private static StudioImageReference? FindImage(StudioDefinition definition, StudioPattern pattern, IReadOnlyList<string> matchedNames, Dictionary<string, BaseItem> studioItems)
    {
        if (studioItems.Count == 0)
        {
            return null;
        }

        var candidates = new[] { definition.Name }
            .Concat(pattern.PlainVariants)
            .Concat(matchedNames)
            .Select(StudioNameNormalizer.Normalize)
            .Where(n => n.Length > 0)
            .Distinct(StringComparer.Ordinal);

        foreach (var candidate in candidates)
        {
            if (studioItems.TryGetValue(candidate, out var studio))
            {
                return GetImage(studio);
            }
        }

        return null;
    }

    private static StudioImageReference? GetImage(BaseItem studio)
    {
        foreach (var type in _preferredImageTypes)
        {
            var info = studio.GetImageInfo(type, 0);
            if (info is not null && !string.IsNullOrEmpty(info.Path))
            {
                return new StudioImageReference(studio.Id, type, info.DateModified.Ticks.ToString(CultureInfo.InvariantCulture));
            }
        }

        return null;
    }
}
