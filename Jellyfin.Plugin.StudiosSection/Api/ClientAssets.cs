using System;
using System.IO;
using System.Text.Json;

namespace Jellyfin.Plugin.StudiosSection.Api;

/// <summary>
/// Gives access to the embedded web client assets.
/// </summary>
public static class ClientAssets
{
    /// <summary>
    /// Placeholder of the client script replaced by the stylesheet (as a JS string literal).
    /// </summary>
    public const string CssPlaceholder = "\"__STUDIOS_SECTION_CSS__\"";

    private static readonly Lazy<string> _script = new(BuildScript);

    /// <summary>
    /// Gets the client script, with the stylesheet inlined.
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

    /// <summary>
    /// Inlines a stylesheet in a script.
    /// </summary>
    /// <param name="script">The script containing <see cref="CssPlaceholder"/>.</param>
    /// <param name="css">The stylesheet.</param>
    /// <returns>The script.</returns>
    public static string InlineCss(string script, string css)
    {
        ArgumentNullException.ThrowIfNull(script);
        return script.Replace(CssPlaceholder, JsonSerializer.Serialize(css), StringComparison.Ordinal);
    }

    private static string BuildScript() => InlineCss(ReadWebResource("studios-section.js"), ReadWebResource("studios-section.css"));
}
