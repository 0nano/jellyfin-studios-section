namespace Jellyfin.Plugin.StudiosSection.Injection;

/// <summary>
/// Payload sent by the File Transformation plugin to the callbacks.
/// </summary>
public class FileTransformationPayload
{
    /// <summary>
    /// Gets or sets the current content of the transformed file.
    /// </summary>
    public string? Contents { get; set; }
}
