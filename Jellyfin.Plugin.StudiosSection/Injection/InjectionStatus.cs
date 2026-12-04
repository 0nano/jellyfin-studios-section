namespace Jellyfin.Plugin.StudiosSection.Injection;

/// <summary>
/// Result of the injection of the client script.
/// </summary>
/// <param name="Method">How the script is injected: <c>FileTransformation</c>, <c>IndexHtml</c>, <c>Manual</c>, <c>Pending</c> or <c>Failed</c>.</param>
/// <param name="Message">A human readable explanation.</param>
/// <param name="FileTransformationAvailable">Whether the File Transformation plugin is loaded.</param>
public sealed record InjectionStatus(string Method, string Message, bool FileTransformationAvailable);
