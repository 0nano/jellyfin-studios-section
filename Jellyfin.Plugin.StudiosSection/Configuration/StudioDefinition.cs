namespace Jellyfin.Plugin.StudiosSection.Configuration;

/// <summary>
/// A studio / network displayed as a card in the home screen section.
/// </summary>
public class StudioDefinition
{
    /// <summary>
    /// Gets or sets the stable identifier of the studio (used in URLs).
    /// </summary>
    public string Id { get; set; } = string.Empty;

    /// <summary>
    /// Gets or sets the display name of the studio.
    /// </summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>
    /// Gets or sets the matching pattern: several name variants separated by <c>;</c>.
    /// A variant prefixed with <c>=</c> must match exactly, a variant containing <c>*</c> is a wildcard
    /// and a variant prefixed with <c>!</c> excludes the studio names it matches.
    /// </summary>
    public string Patterns { get; set; } = string.Empty;

    /// <summary>
    /// Gets or sets an optional logo URL. When empty, the studio image known by Jellyfin is used.
    /// </summary>
    public string LogoUrl { get; set; } = string.Empty;

    /// <summary>
    /// Gets or sets the accent color (CSS color) used as card background when no logo is available.
    /// </summary>
    public string Color { get; set; } = string.Empty;

    /// <summary>
    /// Gets or sets a value indicating whether the studio is displayed.
    /// </summary>
    public bool Enabled { get; set; } = true;
}
