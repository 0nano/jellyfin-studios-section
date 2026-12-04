using Jellyfin.Plugin.StudiosSection.Configuration;
using Jellyfin.Plugin.StudiosSection.Matching;
using Xunit;

namespace Jellyfin.Plugin.StudiosSection.Tests;

public class DefaultStudiosTests
{
    [Fact]
    public void Defaults_HaveUniqueIdsNamesAndPatterns()
    {
        var studios = DefaultStudios.Create();
        Assert.True(studios.Length >= 15);
        Assert.Equal(studios.Length, studios.Select(s => s.Id).Distinct(StringComparer.OrdinalIgnoreCase).Count());
        Assert.All(studios, s =>
        {
            Assert.Matches("^[a-z0-9-]+$", s.Id);
            Assert.False(string.IsNullOrWhiteSpace(s.Name));
            Assert.False(StudioPattern.Parse(s.Patterns).IsEmpty);
            Assert.True(s.Enabled);
            Assert.Matches("^#[0-9a-f]{6}$", s.Color);
        });
    }

    [Fact]
    public void Defaults_AreFreshCopies()
    {
        var first = DefaultStudios.Create();
        first[0].Name = "Changed";
        Assert.NotEqual("Changed", DefaultStudios.Create()[0].Name);
    }

    [Theory]
    [InlineData("Walt Disney Pictures", "disney")]
    [InlineData("Walt Disney Animation Studios", "disney")]
    [InlineData("Disney+", "disney")]
    [InlineData("Pixar", "pixar")]
    [InlineData("Pixar Animation Studios", "pixar")]
    [InlineData("Marvel Studios", "marvel")]
    [InlineData("Lucasfilm Ltd.", "lucasfilm")]
    [InlineData("Netflix", "netflix")]
    [InlineData("Amazon MGM Studios", "prime-video")]
    [InlineData("Apple TV+", "apple-tv")]
    [InlineData("HBO", "hbo")]
    [InlineData("Max", "hbo")]
    [InlineData("Warner Bros. Pictures", "warner-bros")]
    [InlineData("New Line Cinema", "warner-bros")]
    [InlineData("Universal Pictures", "universal")]
    [InlineData("Paramount Pictures", "paramount")]
    [InlineData("Paramount+", "paramount")]
    [InlineData("Columbia Pictures", "sony")]
    [InlineData("20th Century Fox", "20th-century")]
    [InlineData("Twentieth Century Fox", "20th-century")]
    [InlineData("DreamWorks Animation", "dreamworks")]
    [InlineData("Illumination Entertainment", "illumination")]
    [InlineData("Lionsgate", "lionsgate")]
    [InlineData("Metro-Goldwyn-Mayer", "mgm")]
    [InlineData("Studio Ghibli", "ghibli")]
    [InlineData("A24", "a24")]
    [InlineData("Canal+", "canal-plus")]
    [InlineData("StudioCanal", "canal-plus")]
    public void Defaults_RecognizeCommonStudioNames(string studioName, string expectedId)
    {
        var matched = DefaultStudios.Create().Where(s => StudioPattern.Parse(s.Patterns).IsMatch(studioName)).Select(s => s.Id).ToArray();
        Assert.Contains(expectedId, matched);
    }

    [Theory]
    [InlineData("Mad Max Productions")]
    [InlineData("Disneyland Records")]
    [InlineData("Gaumont")]
    [InlineData("Canal Street Pictures")]
    public void Defaults_DoNotOverMatch(string studioName)
    {
        var matched = DefaultStudios.Create().Where(s => StudioPattern.Parse(s.Patterns).IsMatch(studioName)).Select(s => s.Id).ToArray();
        Assert.Empty(matched);
    }

    [Fact]
    public void Configuration_IsPrefilledWithTheDefaults()
    {
        var configuration = new PluginConfiguration();
        Assert.True(configuration.Enabled);
        Assert.Equal(InjectionMode.Auto, configuration.InjectionMode);
        Assert.Equal(DefaultStudios.Create().Select(s => s.Id), configuration.Studios.Select(s => s.Id));
    }
}
