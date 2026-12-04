using Jellyfin.Plugin.StudiosSection.Injection;
using Jellyfin.Plugin.StudiosSection.Library;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.StudiosSection;

/// <summary>
/// Registers the services of the plugin.
/// </summary>
public class PluginServiceRegistrator : IPluginServiceRegistrator
{
    /// <inheritdoc />
    public void RegisterServices(IServiceCollection serviceCollection, IServerApplicationHost applicationHost)
    {
        serviceCollection.AddSingleton<IStudioIndex, StudioIndex>();
        serviceCollection.AddSingleton<FileTransformationBridge>();
        serviceCollection.AddSingleton<ClientScriptInjector>();
        serviceCollection.AddHostedService(sp => sp.GetRequiredService<ClientScriptInjector>());
    }
}
