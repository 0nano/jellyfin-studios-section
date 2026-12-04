namespace Jellyfin.Plugin.StudiosSection.Configuration;

/// <summary>
/// The studios proposed by default (pre-filled in the plugin settings).
/// </summary>
public static class DefaultStudios
{
    /// <summary>
    /// Creates a fresh copy of the default studios.
    /// </summary>
    /// <returns>The default studios.</returns>
    public static StudioDefinition[] Create()
    {
        return
        [
            Studio("disney", "Disney", "Walt Disney Pictures;Walt Disney Animation Studios;Walt Disney Studios;Walt Disney Television;Disney Television Animation;Disney Channel;Disney+;Disney", "#0b1f6b"),
            Studio("pixar", "Pixar", "Pixar;Pixar Animation Studios", "#1d6fb8"),
            Studio("marvel", "Marvel Studios", "Marvel Studios;Marvel Entertainment;Marvel Television;Marvel Animation;Marvel", "#c4161c"),
            Studio("lucasfilm", "Lucasfilm", "Lucasfilm;Lucasfilm Ltd.;Lucasfilm Animation", "#111111"),
            Studio("netflix", "Netflix", "Netflix;Netflix Animation", "#e50914"),
            Studio("prime-video", "Prime Video", "Amazon Studios;Amazon MGM Studios;Amazon Prime Video;Prime Video;Amazon", "#00a8e1"),
            Studio("apple-tv", "Apple TV+", "Apple TV+;Apple TV;Apple Studios;Apple Original Films", "#1c1c1e"),
            Studio("hbo", "HBO", "HBO;HBO Max;=Max;HBO Films;Home Box Office", "#5a2d91"),
            Studio("warner-bros", "Warner Bros.", "Warner Bros. Pictures;Warner Bros. Television;Warner Bros. Animation;Warner Bros.;New Line Cinema", "#0a4da2"),
            Studio("universal", "Universal", "Universal Pictures;Universal Studios;Universal Television;Universal Content Productions;Universal", "#0f1c3f"),
            Studio("paramount", "Paramount", "Paramount Pictures;Paramount Television;Paramount Animation;Paramount+;Paramount", "#0064ff"),
            Studio("sony", "Sony Pictures", "Sony Pictures;Sony Pictures Animation;Sony Pictures Television;Columbia Pictures;TriStar Pictures;Screen Gems", "#3d3d3d"),
            Studio("20th-century", "20th Century Studios", "20th Century Studios;20th Century Fox;Twentieth Century Fox;20th Television;Searchlight Pictures;Fox Searchlight Pictures", "#2c2c2c"),
            Studio("dreamworks", "DreamWorks", "DreamWorks Animation;DreamWorks Pictures;DreamWorks", "#1e88e5"),
            Studio("illumination", "Illumination", "Illumination;Illumination Entertainment", "#f5c400"),
            Studio("lionsgate", "Lionsgate", "Lionsgate;Lions Gate Films;Lionsgate Films;Summit Entertainment", "#3b3b3b"),
            Studio("mgm", "MGM", "Metro-Goldwyn-Mayer;MGM;United Artists", "#a08040"),
            Studio("ghibli", "Studio Ghibli", "Studio Ghibli", "#2f6f9f"),
            Studio("a24", "A24", "A24", "#000000"),
            Studio("canal-plus", "Canal+", "Canal+;Canal Plus;StudioCanal", "#000000"),
        ];
    }

    private static StudioDefinition Studio(string id, string name, string patterns, string color)
    {
        return new StudioDefinition
        {
            Id = id,
            Name = name,
            Patterns = patterns,
            Color = color,
            Enabled = true
        };
    }
}
