using Xunit;

namespace Jellyfin.Plugin.StudiosSection.Tests;

/// <summary>
/// Tests touching static state (Plugin.Instance, File Transformation registrations) never run in parallel.
/// </summary>
[CollectionDefinition(Name, DisableParallelization = true)]
public class PluginInstanceCollection
{
    public const string Name = "Static state";
}
