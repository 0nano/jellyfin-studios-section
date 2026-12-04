namespace Jellyfin.Plugin.StudiosSection.Configuration;

/// <summary>
/// How the client script is loaded into the web client.
/// </summary>
public enum InjectionMode
{
    /// <summary>
    /// Use the File Transformation plugin when it is installed, otherwise patch index.html.
    /// </summary>
    Auto,

    /// <summary>
    /// Only use the File Transformation plugin.
    /// </summary>
    FileTransformation,

    /// <summary>
    /// Only patch the index.html file of jellyfin-web.
    /// </summary>
    IndexHtml,

    /// <summary>
    /// Do not inject anything: the script is loaded manually (e.g. with a JavaScript injector plugin).
    /// </summary>
    Manual
}
