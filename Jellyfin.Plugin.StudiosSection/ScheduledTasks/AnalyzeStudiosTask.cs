using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.StudiosSection.Library;
using MediaBrowser.Model.Tasks;

namespace Jellyfin.Plugin.StudiosSection.ScheduledTasks;

/// <summary>
/// Analyzes the libraries to link the movies and series to the configured studios.
/// The index is also refreshed automatically when the libraries change; this task allows forcing it.
/// </summary>
public class AnalyzeStudiosTask : IScheduledTask
{
    private readonly IStudioIndex _studioIndex;

    /// <summary>
    /// Initializes a new instance of the <see cref="AnalyzeStudiosTask"/> class.
    /// </summary>
    /// <param name="studioIndex">The studio index.</param>
    public AnalyzeStudiosTask(IStudioIndex studioIndex)
    {
        _studioIndex = studioIndex;
    }

    /// <inheritdoc />
    public string Name => "Analyze studios";

    /// <inheritdoc />
    public string Key => "StudiosSectionAnalyzeStudios";

    /// <inheritdoc />
    public string Description => "Links the movies and series of the libraries to the studios of the home screen section.";

    /// <inheritdoc />
    public string Category => "Studios Section";

    /// <inheritdoc />
    public Task ExecuteAsync(IProgress<double> progress, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(progress);
        progress.Report(0);
        _studioIndex.Invalidate();
        _studioIndex.Rebuild();
        progress.Report(100);
        return Task.CompletedTask;
    }

    /// <inheritdoc />
    public IEnumerable<TaskTriggerInfo> GetDefaultTriggers()
    {
        return
        [
            new TaskTriggerInfo { Type = TaskTriggerInfoType.StartupTrigger },
            new TaskTriggerInfo { Type = TaskTriggerInfoType.IntervalTrigger, IntervalTicks = TimeSpan.FromHours(12).Ticks },
        ];
    }
}
