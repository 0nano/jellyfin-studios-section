using System.Text.RegularExpressions;
using Jellyfin.Plugin.StudiosSection.Api;
using Jellyfin.Plugin.StudiosSection.Configuration;
using Jellyfin.Plugin.StudiosSection.Injection;
using Jellyfin.Plugin.StudiosSection.Library;
using Jellyfin.Plugin.StudiosSection.ScheduledTasks;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller;
using MediaBrowser.Model.Tasks;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Moq;
using Xunit;

namespace Jellyfin.Plugin.StudiosSection.Tests;

[Collection(PluginInstanceCollection.Name)]
public class PluginTests
{
    private static string RepositoryRoot
    {
        get
        {
            var directory = new DirectoryInfo(AppContext.BaseDirectory);
            while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "build.yaml")))
            {
                directory = directory.Parent;
            }

            return directory?.FullName ?? throw new InvalidOperationException("build.yaml not found");
        }
    }

    private static Plugin CreatePlugin(string directory)
    {
        var paths = new Mock<IApplicationPaths>();
        paths.SetupGet(p => p.PluginConfigurationsPath).Returns(directory);
        paths.SetupGet(p => p.PluginsPath).Returns(directory);
        paths.SetupGet(p => p.WebPath).Returns(directory);
        return new Plugin(paths.Object, new TestXmlSerializer());
    }

    [Fact]
    public void ConfigurationPage_IsAnEmbeddedResource()
    {
        using var temp = new TempDirectory();
        var plugin = CreatePlugin(temp.Path);
        var page = Assert.Single(plugin.GetPages());
        Assert.Equal(plugin.Name, page.Name);
        using var stream = typeof(Plugin).Assembly.GetManifestResourceStream(page.EmbeddedResourcePath);
        Assert.NotNull(stream);
        var html = new StreamReader(stream).ReadToEnd();
        Assert.Contains("pluginConfigurationPage", html, StringComparison.Ordinal);
        Assert.Contains("ApiClient.getPluginConfiguration", html, StringComparison.Ordinal);
        Assert.Contains("ApiClient.updatePluginConfiguration", html, StringComparison.Ordinal);
        Assert.Contains("Dashboard.processPluginConfigurationUpdateResult", html, StringComparison.Ordinal);
    }

    [Fact]
    public void PluginId_IsTheSameEverywhere()
    {
        using var temp = new TempDirectory();
        var id = CreatePlugin(temp.Path).Id.ToString();
        Assert.Equal(Plugin.PluginId, id);

        var buildYaml = File.ReadAllText(Path.Combine(RepositoryRoot, "build.yaml"));
        Assert.Matches("guid: \"" + id + "\"", buildYaml);

        var configPage = File.ReadAllText(Path.Combine(RepositoryRoot, "Jellyfin.Plugin.StudiosSection", "Configuration", "configPage.html"));
        Assert.Contains("pluginUniqueId: '" + id + "'", configPage, StringComparison.Ordinal);
    }

    [Fact]
    public void BuildYaml_TargetsJellyfin12()
    {
        var buildYaml = File.ReadAllText(Path.Combine(RepositoryRoot, "build.yaml"));
        Assert.Matches("targetAbi: \"12\\.", buildYaml);
        Assert.Contains("framework: \"net10.0\"", buildYaml, StringComparison.Ordinal);
        Assert.Contains("Jellyfin.Plugin.StudiosSection.dll", buildYaml, StringComparison.Ordinal);
    }

    [Fact]
    public void ConfigurationPage_EditsEverySetting()
    {
        var configPage = File.ReadAllText(Path.Combine(RepositoryRoot, "Jellyfin.Plugin.StudiosSection", "Configuration", "configPage.html"));
        foreach (var property in typeof(PluginConfiguration).GetProperties().Where(p => p.DeclaringType == typeof(PluginConfiguration)))
        {
            Assert.Matches(new Regex("config\\." + property.Name + "\\s*="), configPage);
        }

        foreach (var mode in Enum.GetNames<InjectionMode>())
        {
            Assert.Contains("value=\"" + mode + "\"", configPage, StringComparison.Ordinal);
        }

        foreach (var property in typeof(StudioDefinition).GetProperties())
        {
            Assert.Contains(property.Name + ":", configPage, StringComparison.Ordinal);
        }
    }

    [Fact]
    public void ClientAssets_AreEmbedded()
    {
        Assert.Contains("__studiosSectionLoaded", ClientAssets.ReadWebResource("studios-section.js"), StringComparison.Ordinal);
        Assert.Equal(ClientAssets.ReadWebResource("studios-section.js"), ClientAssets.Script);

        // No stylesheet: the markup only uses the classes of jellyfin-web.
        Assert.DoesNotContain(typeof(ClientAssets).Assembly.GetManifestResourceNames(), name => name.EndsWith(".css", StringComparison.Ordinal));
    }

    [Fact]
    public void Services_AreRegistered()
    {
        var services = new ServiceCollection();
        new PluginServiceRegistrator().RegisterServices(services, Mock.Of<IServerApplicationHost>());
        Assert.Contains(services, s => s.ServiceType == typeof(IStudioIndex) && s.Lifetime == ServiceLifetime.Singleton);
        Assert.Contains(services, s => s.ServiceType == typeof(ClientScriptInjector) && s.Lifetime == ServiceLifetime.Singleton);
        Assert.Contains(services, s => s.ServiceType == typeof(IHostedService));
    }

    [Fact]
    public void Uninstalling_RemovesTheIndexHtmlPatch()
    {
        using var temp = new TempDirectory();
        var index = Path.Combine(temp.Path, "index.html");
        File.WriteAllText(index, IndexHtmlPatcher.Inject("<html><body></body></html>", "<script></script>"));
        CreatePlugin(temp.Path).OnUninstalling();
        Assert.Equal("<html><body></body></html>", File.ReadAllText(index));
    }

    [Fact]
    public async Task ScheduledTask_RebuildsTheIndex()
    {
        var index = new Mock<IStudioIndex>();
        index.Setup(i => i.Rebuild()).Returns(StudioIndexSnapshot.Empty);
        var task = new AnalyzeStudiosTask(index.Object);
        var progress = new List<double>();

        await task.ExecuteAsync(new SynchronousProgress(progress), CancellationToken.None);

        index.Verify(i => i.Invalidate(), Times.Once);
        index.Verify(i => i.Rebuild(), Times.Once);
        Assert.Equal([0d, 100d], progress);
        Assert.Contains(task.GetDefaultTriggers(), t => t.Type == TaskTriggerInfoType.StartupTrigger);
        Assert.False(string.IsNullOrWhiteSpace(task.Key));
    }

    private sealed class SynchronousProgress(List<double> values) : IProgress<double>
    {
        public void Report(double value) => values.Add(value);
    }
}
