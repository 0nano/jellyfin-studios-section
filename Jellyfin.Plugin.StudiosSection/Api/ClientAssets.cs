using System;
using System.IO;

namespace Jellyfin.Plugin.StudiosSection.Api;

/// <summary>
/// Gives access to the embedded web client assets.
/// </summary>
public static class ClientAssets
{
    private static readonly Lazy<string> _script = new(() => ReadWebResource("studios-section.js"));

    /// <summary>
    /// Gets the client script. It has no stylesheet: its markup only uses the classes of jellyfin-web.
    /// </summary>
    public static string Script => _script.Value;

    /// <summary>
    /// Reads an embedded resource of the Web folder.
    /// </summary>
    /// <param name="fileName">The file name.</param>
    /// <returns>The content.</returns>
    public static string ReadWebResource(string fileName)
    {
        var assembly = typeof(ClientAssets).Assembly;
        var name = $"{typeof(Plugin).Namespace}.Web.{fileName}";
        using var stream = assembly.GetManifestResourceStream(name)
            ?? throw new InvalidOperationException($"Embedded resource {name} not found.");
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }
}
