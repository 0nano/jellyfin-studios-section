using System.Reflection;
using Jellyfin.Plugin.StudiosSection.Configuration;
using Jellyfin.Plugin.StudiosSection.Injection;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Net;
using MediaBrowser.Controller.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Xunit;
using FakeFileTransformation = Jellyfin.Plugin.FileTransformation.PluginInterface;

namespace Jellyfin.Plugin.StudiosSection.Tests;

[Collection(PluginInstanceCollection.Name)]
public sealed class InjectionTests : IDisposable
{
    private const string IndexHtml = "<!DOCTYPE html><html><head><title>Jellyfin</title></head><body dir=\"ltr\"><div id=\"reactRoot\"></div></body></html>";

    private readonly TempDirectory _web = new();

    public InjectionTests()
    {
        FakeFileTransformation.Reset();
        FileTransformationCallbacks.ScriptTag = null;
        File.WriteAllText(IndexPath, IndexHtml);
    }

    private string IndexPath => Path.Combine(_web.Path, "index.html");

    public void Dispose()
    {
        FakeFileTransformation.Reset();
        FileTransformationCallbacks.ScriptTag = null;
        _web.Dispose();
    }

    private static FileTransformationBridge BridgeWithFileTransformation() => new(() => [typeof(FakeFileTransformation).Assembly, typeof(Plugin).Assembly]);

    private static FileTransformationBridge BridgeWithoutFileTransformation() => new(() => [typeof(Plugin).Assembly]);

    private ClientScriptInjector CreateInjector(FileTransformationBridge bridge, string baseUrl = "")
    {
        var configurationManager = new Mock<IServerConfigurationManager>();
        configurationManager.Setup(c => c.GetConfiguration("network")).Returns(new NetworkConfiguration { BaseUrl = baseUrl });
        var paths = new Mock<IApplicationPaths>();
        paths.SetupGet(p => p.WebPath).Returns(_web.Path);
        return new ClientScriptInjector(bridge, configurationManager.Object, paths.Object, NullLogger<ClientScriptInjector>.Instance)
        {
            RetryDelay = TimeSpan.FromMilliseconds(1),
        };
    }

    [Theory]
    [InlineData(null, "")]
    [InlineData("", "")]
    [InlineData("/", "")]
    [InlineData("jellyfin", "/jellyfin")]
    [InlineData("/jellyfin/", "/jellyfin")]
    public void BaseUrl_IsNormalized(string? baseUrl, string expected)
    {
        Assert.Equal(expected, IndexHtmlPatcher.NormalizeBaseUrl(baseUrl));
    }

    [Fact]
    public void ScriptTag_PointsToTheClientScriptEndpoint()
    {
        var tag = IndexHtmlPatcher.BuildScriptTag("/jellyfin", "1.0.0.0");
        Assert.Equal("<script defer data-studios-section=\"1\" src=\"/jellyfin/StudiosSection/ClientScript?v=1.0.0.0\"></script>", tag);
    }

    [Fact]
    public void Patcher_InjectsOnceBeforeTheEndOfTheBody_AndRemovesCleanly()
    {
        var tag = IndexHtmlPatcher.BuildScriptTag(string.Empty, "1");
        var once = IndexHtmlPatcher.Inject(IndexHtml, tag);
        var twice = IndexHtmlPatcher.Inject(once, tag);

        Assert.Equal(once, twice);
        Assert.True(IndexHtmlPatcher.IsInjected(once));
        Assert.EndsWith(IndexHtmlPatcher.EndMarker + "</body></html>", once, StringComparison.Ordinal);
        Assert.Equal(IndexHtml, IndexHtmlPatcher.Remove(once));
        Assert.Equal(IndexHtml, IndexHtmlPatcher.Remove(IndexHtml));
    }

    [Fact]
    public void Patcher_ReplacesAnOlderTag()
    {
        var old = IndexHtmlPatcher.Inject(IndexHtml, IndexHtmlPatcher.BuildScriptTag(string.Empty, "0.9"));
        var updated = IndexHtmlPatcher.Inject(old, IndexHtmlPatcher.BuildScriptTag(string.Empty, "1.0"));
        Assert.DoesNotContain("v=0.9", updated, StringComparison.Ordinal);
        Assert.Single(System.Text.RegularExpressions.Regex.Matches(updated, "StudiosSection/ClientScript"));
    }

    [Fact]
    public void Patcher_WithoutBody_AppendsTheTag()
    {
        var result = IndexHtmlPatcher.Inject("<html></html>", "<script></script>");
        Assert.EndsWith(IndexHtmlPatcher.EndMarker, result, StringComparison.Ordinal);
    }

    [Fact]
    public void IndexHtmlFile_ReportsMissingOrUnknownFiles()
    {
        Assert.False(IndexHtmlFile.TryApply(null, "<script></script>", out var error));
        Assert.NotNull(error);
        Assert.False(IndexHtmlFile.TryApply(Path.Combine(_web.Path, "missing"), "<script></script>", out error));
        Assert.Contains("does not exist", error, StringComparison.Ordinal);
    }

    [Fact]
    public void Bridge_DetectsFileTransformation()
    {
        Assert.True(BridgeWithFileTransformation().IsAvailable);
        Assert.False(BridgeWithoutFileTransformation().IsAvailable);
        Assert.False(BridgeWithoutFileTransformation().TryRegister(Guid.NewGuid(), "index.html", typeof(FileTransformationCallbacks), "TransformIndexHtml", out var error));
        Assert.NotNull(error);
    }

    [Fact]
    public void Bridge_RegistersACallbackThatFileTransformationCanInvoke()
    {
        var bridge = BridgeWithFileTransformation();
        FileTransformationCallbacks.ScriptTag = "<script src=\"/x.js\"></script>";

        Assert.True(bridge.TryRegister(ClientScriptInjector.TransformationId, ClientScriptInjector.IndexHtmlPattern, typeof(FileTransformationCallbacks), nameof(FileTransformationCallbacks.TransformIndexHtml), out var error), error);

        var payload = FakeFileTransformation.Transformations[ClientScriptInjector.TransformationId];
        Assert.Equal(typeof(FileTransformationCallbacks).Assembly.FullName, (string?)payload["callbackAssembly"]);
        var served = FakeFileTransformation.Apply("index.html", IndexHtml);
        Assert.Contains("<script src=\"/x.js\"></script>" + IndexHtmlPatcher.EndMarker + "</body>", served, StringComparison.Ordinal);
        Assert.Equal("main.js content", FakeFileTransformation.Apply("main.jellyfin.bundle.js", "main.js content"));

        Assert.True(bridge.TryRemove(ClientScriptInjector.TransformationId));
        Assert.Empty(FakeFileTransformation.Transformations);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task FileTransformation_ComposesWithTheOtherPluginsTransformingIndexHtml(bool otherPluginFirst)
    {
        // Home Screen Sections and Plugin Pages register "index.html": File Transformation only runs the
        // transformations of a single pattern, so the same pattern must be used.
        static string HomeScreenSections(string html) => html.Replace("</body>", "<script src=\"/HomeScreen/home-screen-sections.js\"></script></body>", StringComparison.Ordinal);
        if (otherPluginFirst)
        {
            FakeFileTransformation.RegisterOtherPlugin(Guid.NewGuid(), "index.html", HomeScreenSections);
        }

        var status = await CreateInjector(BridgeWithFileTransformation()).ApplyAsync(new PluginConfiguration(), CancellationToken.None);
        Assert.Equal("FileTransformation", status.Method);
        if (!otherPluginFirst)
        {
            FakeFileTransformation.RegisterOtherPlugin(Guid.NewGuid(), "index.html", HomeScreenSections);
        }

        var served = FakeFileTransformation.Apply("index.html", IndexHtml);
        Assert.Contains("home-screen-sections.js", served, StringComparison.Ordinal);
        Assert.Contains("/StudiosSection/ClientScript", served, StringComparison.Ordinal);
    }

    [Fact]
    public void Callback_WithoutScriptTag_ReturnsTheContentUnchanged()
    {
        Assert.Equal(IndexHtml, FileTransformationCallbacks.TransformIndexHtml(new FileTransformationPayload { Contents = IndexHtml }));
        Assert.Equal(string.Empty, FileTransformationCallbacks.TransformIndexHtml(new FileTransformationPayload()));
    }

    [Fact]
    public async Task Auto_WithFileTransformation_UsesItAndLeavesTheFileUntouched()
    {
        var injector = CreateInjector(BridgeWithFileTransformation(), "/jf");
        var status = await injector.ApplyAsync(new PluginConfiguration(), CancellationToken.None);

        Assert.Equal("FileTransformation", status.Method);
        Assert.True(status.FileTransformationAvailable);
        Assert.Equal(IndexHtml, File.ReadAllText(IndexPath));
        Assert.Contains("src=\"/jf/StudiosSection/ClientScript", FakeFileTransformation.Apply("index.html", IndexHtml), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Auto_WithFileTransformation_RemovesAPreviousPatchOfTheFile()
    {
        File.WriteAllText(IndexPath, IndexHtmlPatcher.Inject(IndexHtml, "<script></script>"));
        await CreateInjector(BridgeWithFileTransformation()).ApplyAsync(new PluginConfiguration(), CancellationToken.None);
        Assert.Equal(IndexHtml, File.ReadAllText(IndexPath));
    }

    [Fact]
    public async Task Auto_RetriesWhileFileTransformationIsNotReady()
    {
        FakeFileTransformation.FailNextRegistrations = 3;
        var status = await CreateInjector(BridgeWithFileTransformation()).ApplyAsync(new PluginConfiguration(), CancellationToken.None);
        Assert.Equal("FileTransformation", status.Method);
        Assert.Single(FakeFileTransformation.Transformations);
    }

    [Fact]
    public async Task Auto_FallsBackToIndexHtml_WhenFileTransformationKeepsFailing()
    {
        FakeFileTransformation.FailNextRegistrations = 1000;
        var status = await CreateInjector(BridgeWithFileTransformation()).ApplyAsync(new PluginConfiguration(), CancellationToken.None);
        Assert.Equal("IndexHtml", status.Method);
        Assert.True(IndexHtmlPatcher.IsInjected(File.ReadAllText(IndexPath)));
        Assert.Null(FileTransformationCallbacks.ScriptTag);
    }

    [Fact]
    public async Task Auto_WithoutFileTransformation_PatchesIndexHtml()
    {
        var status = await CreateInjector(BridgeWithoutFileTransformation()).ApplyAsync(new PluginConfiguration(), CancellationToken.None);
        Assert.Equal("IndexHtml", status.Method);
        Assert.False(status.FileTransformationAvailable);
        var html = File.ReadAllText(IndexPath);
        Assert.Contains("src=\"/StudiosSection/ClientScript", html, StringComparison.Ordinal);
    }

    [Fact]
    public async Task IndexHtmlMode_UnregistersFileTransformation()
    {
        var injector = CreateInjector(BridgeWithFileTransformation());
        await injector.ApplyAsync(new PluginConfiguration(), CancellationToken.None);
        Assert.Single(FakeFileTransformation.Transformations);

        var status = await injector.ApplyAsync(new PluginConfiguration { InjectionMode = InjectionMode.IndexHtml }, CancellationToken.None);
        Assert.Equal("IndexHtml", status.Method);
        Assert.Empty(FakeFileTransformation.Transformations);
        Assert.True(IndexHtmlPatcher.IsInjected(File.ReadAllText(IndexPath)));
    }

    [Fact]
    public async Task FileTransformationMode_WithoutThePlugin_Fails()
    {
        var status = await CreateInjector(BridgeWithoutFileTransformation()).ApplyAsync(new PluginConfiguration { InjectionMode = InjectionMode.FileTransformation }, CancellationToken.None);
        Assert.Equal("Failed", status.Method);
        Assert.Equal(IndexHtml, File.ReadAllText(IndexPath));
    }

    [Fact]
    public async Task ManualMode_RemovesEveryInjection()
    {
        var injector = CreateInjector(BridgeWithFileTransformation());
        await injector.ApplyAsync(new PluginConfiguration { InjectionMode = InjectionMode.IndexHtml }, CancellationToken.None);
        await injector.ApplyAsync(new PluginConfiguration(), CancellationToken.None);

        var status = await injector.ApplyAsync(new PluginConfiguration { InjectionMode = InjectionMode.Manual }, CancellationToken.None);
        Assert.Equal("Manual", status.Method);
        Assert.Empty(FakeFileTransformation.Transformations);
        Assert.Equal(IndexHtml, File.ReadAllText(IndexPath));
        Assert.Equal(status, injector.Status);
    }

    [Fact]
    public async Task ReadOnlyWebDirectory_ReportsAFailure()
    {
        if (OperatingSystem.IsWindows() || Environment.UserName == "root")
        {
            // root ignores file permissions: simulate the failure with a missing file instead.
            File.Delete(IndexPath);
        }
        else
        {
            File.SetUnixFileMode(IndexPath, UnixFileMode.UserRead);
        }

        var status = await CreateInjector(BridgeWithoutFileTransformation()).ApplyAsync(new PluginConfiguration(), CancellationToken.None);
        Assert.Equal("Failed", status.Method);
        Assert.Contains("File Transformation", status.Message, StringComparison.Ordinal);
    }
}
