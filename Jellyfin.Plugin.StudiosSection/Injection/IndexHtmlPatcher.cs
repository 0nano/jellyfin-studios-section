using System;

namespace Jellyfin.Plugin.StudiosSection.Injection;

/// <summary>
/// Adds / removes the client script tag in the jellyfin-web index.html content.
/// </summary>
public static class IndexHtmlPatcher
{
    /// <summary>
    /// Marker placed before the injected tag.
    /// </summary>
    public const string StartMarker = "<!-- jellyfin-plugin-studios-section:start -->";

    /// <summary>
    /// Marker placed after the injected tag.
    /// </summary>
    public const string EndMarker = "<!-- jellyfin-plugin-studios-section:end -->";

    /// <summary>
    /// Builds the script tag loading the client script.
    /// </summary>
    /// <param name="baseUrl">The server base URL (e.g. <c>/jellyfin</c>), may be empty.</param>
    /// <param name="version">The plugin version, used to bust the browser cache.</param>
    /// <returns>The script tag.</returns>
    public static string BuildScriptTag(string? baseUrl, string version)
    {
        var root = NormalizeBaseUrl(baseUrl);
        return $"<script defer data-studios-section=\"1\" src=\"{root}/StudiosSection/ClientScript?v={Uri.EscapeDataString(version)}\"></script>";
    }

    /// <summary>
    /// Normalizes a base URL: <c>jellyfin/</c> becomes <c>/jellyfin</c>, empty stays empty.
    /// </summary>
    /// <param name="baseUrl">The base URL.</param>
    /// <returns>The normalized base URL.</returns>
    public static string NormalizeBaseUrl(string? baseUrl)
    {
        var trimmed = (baseUrl ?? string.Empty).Trim().Trim('/');
        return trimmed.Length == 0 ? string.Empty : "/" + trimmed;
    }

    /// <summary>
    /// Injects the script tag (once) just before <c>&lt;/body&gt;</c>.
    /// </summary>
    /// <param name="html">The index.html content.</param>
    /// <param name="scriptTag">The script tag.</param>
    /// <returns>The patched content.</returns>
    public static string Inject(string html, string scriptTag)
    {
        ArgumentNullException.ThrowIfNull(html);
        var cleaned = Remove(html);
        var block = StartMarker + scriptTag + EndMarker;
        var bodyEnd = cleaned.LastIndexOf("</body>", StringComparison.OrdinalIgnoreCase);
        return bodyEnd < 0 ? cleaned + block : cleaned.Insert(bodyEnd, block);
    }

    /// <summary>
    /// Removes every injected block.
    /// </summary>
    /// <param name="html">The index.html content.</param>
    /// <returns>The content without the injected blocks.</returns>
    public static string Remove(string html)
    {
        ArgumentNullException.ThrowIfNull(html);
        var result = html;
        while (true)
        {
            var start = result.IndexOf(StartMarker, StringComparison.Ordinal);
            if (start < 0)
            {
                return result;
            }

            var end = result.IndexOf(EndMarker, start, StringComparison.Ordinal);
            if (end < 0)
            {
                return result.Remove(start, StartMarker.Length);
            }

            result = result.Remove(start, end + EndMarker.Length - start);
        }
    }

    /// <summary>
    /// Tells whether the content already contains an injected block.
    /// </summary>
    /// <param name="html">The index.html content.</param>
    /// <returns><c>true</c> when injected.</returns>
    public static bool IsInjected(string html)
    {
        return html is not null && html.Contains(StartMarker, StringComparison.Ordinal);
    }
}
