using System;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.StudiosSection.Configuration;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Net;
using MediaBrowser.Controller.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.StudiosSection.Injection;

/// <summary>
/// Makes the web client load the client script, with the File Transformation plugin when it is installed
/// (non destructive, compatible with Home Screen Sections) or by patching index.html otherwise.
/// </summary>
public sealed class ClientScriptInjector : IHostedService, IDisposable
{
    /// <summary>
    /// File name pattern of the transformation. File Transformation groups the transformations by their exact
    /// pattern and only runs the group of the file (exact match first): the same pattern as the other plugins
    /// (Home Screen Sections, Plugin Pages...) must be used so that every transformation of index.html runs.
    /// </summary>
    public const string IndexHtmlPattern = "index.html";

    private const int MaxRegistrationAttempts = 30;

    /// <summary>
    /// Id of the File Transformation transformation.
    /// </summary>
    public static readonly Guid TransformationId = Guid.Parse("8d0b3f52-6a1e-4c84-b0f3-2e7c5a9d4b61");

    private readonly FileTransformationBridge _bridge;
    private readonly IServerConfigurationManager _configurationManager;
    private readonly IApplicationPaths _applicationPaths;
    private readonly ILogger<ClientScriptInjector> _logger;
    private readonly SemaphoreSlim _applyLock = new(1, 1);
    private readonly CancellationTokenSource _stopping = new();
    private Plugin? _subscribedPlugin;

    /// <summary>
    /// Initializes a new instance of the <see cref="ClientScriptInjector"/> class.
    /// </summary>
    /// <param name="bridge">The File Transformation bridge.</param>
    /// <param name="configurationManager">The server configuration manager.</param>
    /// <param name="applicationPaths">The application paths.</param>
    /// <param name="logger">The logger.</param>
    public ClientScriptInjector(FileTransformationBridge bridge, IServerConfigurationManager configurationManager, IApplicationPaths applicationPaths, ILogger<ClientScriptInjector> logger)
    {
        _bridge = bridge;
        _configurationManager = configurationManager;
        _applicationPaths = applicationPaths;
        _logger = logger;
        Status = new InjectionStatus("Pending", "Not applied yet.", false);
    }

    /// <summary>
    /// Gets the last injection status.
    /// </summary>
    public InjectionStatus Status { get; private set; }

    /// <summary>
    /// Gets or sets the delay between two File Transformation registration attempts.
    /// </summary>
    public TimeSpan RetryDelay { get; set; } = TimeSpan.FromSeconds(2);

    /// <inheritdoc />
    public Task StartAsync(CancellationToken cancellationToken)
    {
        _subscribedPlugin = Plugin.Instance;
        if (_subscribedPlugin is not null)
        {
            _subscribedPlugin.ConfigurationChanged += OnConfigurationChanged;
        }

        _ = Task.Run(() => ApplyAsync(GetConfiguration(), _stopping.Token), CancellationToken.None);
        return Task.CompletedTask;
    }

    /// <inheritdoc />
    public async Task StopAsync(CancellationToken cancellationToken)
    {
        await _stopping.CancelAsync().ConfigureAwait(false);
        if (_subscribedPlugin is not null)
        {
            _subscribedPlugin.ConfigurationChanged -= OnConfigurationChanged;
        }
    }

    /// <summary>
    /// Applies the injection for a configuration, retrying the File Transformation registration while it fails.
    /// </summary>
    /// <param name="configuration">The configuration.</param>
    /// <param name="cancellationToken">The cancellation token.</param>
    /// <returns>The resulting status.</returns>
    public async Task<InjectionStatus> ApplyAsync(PluginConfiguration configuration, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(configuration);
        await _applyLock.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            Status = ApplyCore(configuration, cancellationToken);
            LogStatus(Status);
            return Status;
        }
        catch (OperationCanceledException)
        {
            return Status;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Studios section: unable to inject the client script");
            Status = new InjectionStatus("Failed", ex.Message, _bridge.IsAvailable);
            return Status;
        }
        finally
        {
            _applyLock.Release();
        }
    }

    /// <inheritdoc />
    public void Dispose()
    {
        _stopping.Dispose();
        _applyLock.Dispose();
    }

    private InjectionStatus ApplyCore(PluginConfiguration configuration, CancellationToken cancellationToken)
    {
        var scriptTag = IndexHtmlPatcher.BuildScriptTag(GetBaseUrl(), typeof(Plugin).Assembly.GetName().Version?.ToString() ?? "1");
        var webPath = _applicationPaths.WebPath;
        var ftAvailable = _bridge.IsAvailable;

        if (configuration.InjectionMode == InjectionMode.Manual)
        {
            DisableFileTransformation();
            IndexHtmlFile.TryRemove(webPath, out _);
            return new InjectionStatus("Manual", "Automatic injection disabled: load /StudiosSection/ClientScript yourself.", ftAvailable);
        }

        string? ftError = null;
        if (configuration.InjectionMode is InjectionMode.Auto or InjectionMode.FileTransformation && ftAvailable)
        {
            FileTransformationCallbacks.ScriptTag = scriptTag;
            for (var attempt = 1; attempt <= MaxRegistrationAttempts; attempt++)
            {
                if (_bridge.TryRegister(TransformationId, IndexHtmlPattern, typeof(FileTransformationCallbacks), nameof(FileTransformationCallbacks.TransformIndexHtml), out ftError))
                {
                    // A previous fallback may have patched the file: avoid loading the script twice.
                    IndexHtmlFile.TryRemove(webPath, out _);
                    return new InjectionStatus("FileTransformation", "Injected with the File Transformation plugin.", true);
                }

                _logger.LogDebug("Studios section: File Transformation registration attempt {Attempt} failed: {Error}", attempt, ftError);
                Task.Delay(RetryDelay, cancellationToken).GetAwaiter().GetResult();
            }
        }

        if (configuration.InjectionMode == InjectionMode.FileTransformation)
        {
            return new InjectionStatus("Failed", ftAvailable ? $"File Transformation registration failed: {ftError}" : "File Transformation plugin is not installed.", ftAvailable);
        }

        DisableFileTransformation();
        if (IndexHtmlFile.TryApply(webPath, scriptTag, out var fileError))
        {
            return new InjectionStatus("IndexHtml", $"Injected in {IndexHtmlFile.GetPath(webPath!)}.", ftAvailable);
        }

        return new InjectionStatus(
            "Failed",
            $"Unable to patch index.html ({fileError}). Install the File Transformation plugin or load /StudiosSection/ClientScript manually.",
            ftAvailable);
    }

    private void DisableFileTransformation()
    {
        FileTransformationCallbacks.ScriptTag = null;
        if (_bridge.IsAvailable)
        {
            _bridge.TryRemove(TransformationId);
        }
    }

    private void LogStatus(InjectionStatus status)
    {
        if (status.Method == "Failed")
        {
            _logger.LogWarning("Studios section: client script not injected: {Message}", status.Message);
        }
        else
        {
            _logger.LogInformation("Studios section: client script injection: {Method} ({Message})", status.Method, status.Message);
        }
    }

    private string GetBaseUrl()
    {
        try
        {
            return _configurationManager.GetNetworkConfiguration().BaseUrl;
        }
#pragma warning disable CA1031 // The base URL is optional.
        catch (Exception)
#pragma warning restore CA1031
        {
            return string.Empty;
        }
    }

    private PluginConfiguration GetConfiguration() => Plugin.Instance?.Configuration ?? new PluginConfiguration();

    private void OnConfigurationChanged(object? sender, MediaBrowser.Model.Plugins.BasePluginConfiguration e)
    {
        if (e is PluginConfiguration configuration)
        {
            _ = Task.Run(() => ApplyAsync(configuration, _stopping.Token), CancellationToken.None);
        }
    }
}
