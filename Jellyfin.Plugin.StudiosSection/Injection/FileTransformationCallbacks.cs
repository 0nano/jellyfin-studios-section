namespace Jellyfin.Plugin.StudiosSection.Injection;

/// <summary>
/// Callbacks invoked (by reflection) by the File Transformation plugin.
/// </summary>
public static class FileTransformationCallbacks
{
    private static volatile string? _scriptTag;

    /// <summary>
    /// Gets or sets the script tag injected in index.html; <c>null</c> disables the injection.
    /// </summary>
    public static string? ScriptTag
    {
        get => _scriptTag;
        set => _scriptTag = value;
    }

    /// <summary>
    /// Transforms index.html. Signature imposed by File Transformation: one parameter deserialized from
    /// <c>{ "contents": "..." }</c>, returning the new content.
    /// </summary>
    /// <param name="payload">The payload.</param>
    /// <returns>The transformed content.</returns>
    public static string TransformIndexHtml(FileTransformationPayload payload)
    {
        var contents = payload?.Contents ?? string.Empty;
        var tag = _scriptTag;
        return string.IsNullOrEmpty(tag) ? contents : IndexHtmlPatcher.Inject(contents, tag);
    }
}
