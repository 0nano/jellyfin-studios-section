using System.Text.Json;
using Jellyfin.Extensions.Json;
using Jellyfin.Plugin.StudiosSection.Configuration;
using MediaBrowser.Common.Configuration;
using Moq;
using Xunit;

namespace Jellyfin.Plugin.StudiosSection.Tests;

/// <summary>
/// The settings must survive the whole Jellyfin round trip: JSON sent by the configuration page ->
/// PluginConfiguration -> XML file on disk -> PluginConfiguration loaded at the next start.
/// </summary>
[Collection(PluginInstanceCollection.Name)]
public class PluginConfigurationPersistenceTests
{
    private static Plugin CreatePlugin(string directory)
    {
        var paths = new Mock<IApplicationPaths>();
        paths.SetupGet(p => p.PluginConfigurationsPath).Returns(directory);
        paths.SetupGet(p => p.PluginsPath).Returns(directory);
        paths.SetupGet(p => p.WebPath).Returns(directory);
        return new Plugin(paths.Object, new TestXmlSerializer());
    }

    [Fact]
    public void FirstStart_UsesTheDefaultStudios()
    {
        using var temp = new TempDirectory();
        var plugin = CreatePlugin(temp.Path);
        Assert.Equal(DefaultStudios.Create().Select(s => s.Id), plugin.Configuration.Studios.Select(s => s.Id));
    }

    [Fact]
    public void SavedStudios_AreReloadedWithoutDuplicatingTheDefaults()
    {
        using var temp = new TempDirectory();
        var plugin = CreatePlugin(temp.Path);
        var configuration = plugin.Configuration;
        configuration.Studios =
        [
            new StudioDefinition { Id = "netflix", Name = "Netflix", Patterns = "Netflix", Enabled = true },
            new StudioDefinition { Id = "gaumont", Name = "Gaumont", Patterns = "Gaumont;Gaumont Film Company", LogoUrl = "https://example.org/gaumont.png", Color = "#ff0000", Enabled = false },
        ];
        configuration.SectionTitle = "Mes studios";
        configuration.SectionPosition = -1;
        configuration.InjectionMode = InjectionMode.IndexHtml;
        plugin.UpdateConfiguration(configuration);

        var reloaded = CreatePlugin(temp.Path).Configuration;
        Assert.Equal(["netflix", "gaumont"], reloaded.Studios.Select(s => s.Id));
        var gaumont = reloaded.Studios[1];
        Assert.Equal("Gaumont;Gaumont Film Company", gaumont.Patterns);
        Assert.Equal("https://example.org/gaumont.png", gaumont.LogoUrl);
        Assert.Equal("#ff0000", gaumont.Color);
        Assert.False(gaumont.Enabled);
        Assert.Equal("Mes studios", reloaded.SectionTitle);
        Assert.Equal(-1, reloaded.SectionPosition);
        Assert.Equal(InjectionMode.IndexHtml, reloaded.InjectionMode);
    }

    [Fact]
    public void RemovingEveryStudio_IsPersisted()
    {
        using var temp = new TempDirectory();
        var plugin = CreatePlugin(temp.Path);
        var configuration = plugin.Configuration;
        configuration.Studios = [];
        plugin.UpdateConfiguration(configuration);

        Assert.Empty(CreatePlugin(temp.Path).Configuration.Studios);
    }

    [Fact]
    public void JsonFromTheConfigurationPage_IsDeserialized()
    {
        // Same JSON options as the Jellyfin API (POST /Plugins/{id}/Configuration).
        const string Json = """
            {
              "Enabled": true,
              "SectionTitle": "Studios",
              "SectionPosition": 2,
              "HideEmptyStudios": false,
              "ShowItemCounts": true,
              "InjectionMode": "FileTransformation",
              "Studios": [
                { "Id": "disney", "Name": "Disney", "Patterns": "Walt Disney Pictures;Disney+", "LogoUrl": "", "Color": "#0b1f6b", "Enabled": true },
                { "Id": "my-studio", "Name": "My studio", "Patterns": "=My Studio", "LogoUrl": "", "Color": "", "Enabled": false }
              ]
            }
            """;
        var configuration = JsonSerializer.Deserialize<PluginConfiguration>(Json, JsonDefaults.Options)!;
        Assert.Equal(2, configuration.SectionPosition);
        Assert.False(configuration.HideEmptyStudios);
        Assert.Equal(InjectionMode.FileTransformation, configuration.InjectionMode);
        Assert.Equal(["disney", "my-studio"], configuration.Studios.Select(s => s.Id));
        Assert.False(configuration.Studios[1].Enabled);
    }

    [Fact]
    public void JsonSentToTheConfigurationPage_UsesPascalCaseAndEnumNames()
    {
        var json = JsonSerializer.Serialize(new PluginConfiguration(), JsonDefaults.Options);
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        Assert.Equal("Auto", root.GetProperty("InjectionMode").GetString());
        Assert.Equal(JsonValueKind.Array, root.GetProperty("Studios").ValueKind);
        Assert.Equal("disney", root.GetProperty("Studios")[0].GetProperty("Id").GetString());
        Assert.True(root.GetProperty("Studios")[0].TryGetProperty("Patterns", out _));
    }
}
