using System;
using System.IO;

namespace Jellyfin.Plugin.StudiosSection.Injection;

/// <summary>
/// Patches the index.html file of jellyfin-web on disk (used when File Transformation is not installed).
/// </summary>
public static class IndexHtmlFile
{
    /// <summary>
    /// Gets the index.html path of a web directory.
    /// </summary>
    /// <param name="webPath">The jellyfin-web directory.</param>
    /// <returns>The path.</returns>
    public static string GetPath(string webPath) => Path.Combine(webPath, "index.html");

    /// <summary>
    /// Injects the script tag in index.html.
    /// </summary>
    /// <param name="webPath">The jellyfin-web directory.</param>
    /// <param name="scriptTag">The script tag.</param>
    /// <param name="error">The error, if any.</param>
    /// <returns><c>true</c> when the file contains the tag.</returns>
    public static bool TryApply(string? webPath, string scriptTag, out string? error)
    {
        return TryRewrite(webPath, html => IndexHtmlPatcher.Inject(html, scriptTag), out error);
    }

    /// <summary>
    /// Removes the script tag from index.html.
    /// </summary>
    /// <param name="webPath">The jellyfin-web directory.</param>
    /// <param name="error">The error, if any.</param>
    /// <returns><c>true</c> when the file does not contain the tag anymore.</returns>
    public static bool TryRemove(string? webPath, out string? error)
    {
        return TryRewrite(webPath, IndexHtmlPatcher.Remove, out error);
    }

    private static bool TryRewrite(string? webPath, Func<string, string> transform, out string? error)
    {
        error = null;
        if (string.IsNullOrWhiteSpace(webPath))
        {
            error = "The jellyfin-web directory is unknown.";
            return false;
        }

        var path = GetPath(webPath);
        try
        {
            if (!File.Exists(path))
            {
                error = $"{path} does not exist.";
                return false;
            }

            var html = File.ReadAllText(path);
            var updated = transform(html);
            if (!string.Equals(html, updated, StringComparison.Ordinal))
            {
                File.WriteAllText(path, updated);
            }

            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.Security.SecurityException)
        {
            error = $"{path}: {ex.Message}";
            return false;
        }
    }
}
