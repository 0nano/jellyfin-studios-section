using MediaBrowser.Model.Plugins;

namespace Jellyfin.Plugin.StudiosSection.Configuration;

/// <summary>
/// Plugin configuration.
/// </summary>
public class PluginConfiguration : BasePluginConfiguration
{
    /// <summary>
    /// Initializes a new instance of the <see cref="PluginConfiguration"/> class.
    /// </summary>
    public PluginConfiguration()
    {
        // set default options here
        Enabled = true;
        SectionTitle = "Studios";
        SectionPosition = 0;
        HideEmptyStudios = true;
        ShowItemCounts = true;
        InjectionMode = InjectionMode.Auto;
        Studios = DefaultStudios.Create();
    }

    /// <summary>
    /// Gets or sets a value indicating whether the section is displayed on the home screen.
    /// </summary>
    public bool Enabled { get; set; }

    /// <summary>
    /// Gets or sets the section title. Empty means a localized default.
    /// </summary>
    public string SectionTitle { get; set; }

    /// <summary>
    /// Gets or sets the position of the section on the home screen (0 = first, -1 = last).
    /// </summary>
    public int SectionPosition { get; set; }

    /// <summary>
    /// Gets or sets a value indicating whether studios without any movie or series are hidden.
    /// </summary>
    public bool HideEmptyStudios { get; set; }

    /// <summary>
    /// Gets or sets a value indicating whether the number of movies and series is shown in the tooltip of the cards.
    /// </summary>
    public bool ShowItemCounts { get; set; }

    /// <summary>
    /// Gets or sets how the client script is injected in the web client.
    /// </summary>
    public InjectionMode InjectionMode { get; set; }

    /// <summary>
    /// Gets or sets the studios. An array (and not a list) is used on purpose: the XML serializer
    /// replaces arrays instead of appending to the default values created by the constructor.
    /// </summary>
#pragma warning disable CA1819 // Properties should not return arrays
    public StudioDefinition[] Studios { get; set; }
#pragma warning restore CA1819 // Properties should not return arrays
}
