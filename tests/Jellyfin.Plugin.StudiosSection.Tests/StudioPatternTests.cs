using Jellyfin.Plugin.StudiosSection.Matching;
using Xunit;

namespace Jellyfin.Plugin.StudiosSection.Tests;

public class StudioPatternTests
{
    [Theory]
    [InlineData("Walt Disney Pictures", "walt disney pictures")]
    [InlineData("  Warner Bros.  Pictures ", "warner bros pictures")]
    [InlineData("Metro-Goldwyn-Mayer", "metro goldwyn mayer")]
    [InlineData("Disney+", "disney +")]
    [InlineData("Canal+", "canal +")]
    [InlineData("Lions' Gate", "lions gate")]
    [InlineData("Gaumont Pathé", "gaumont pathe")]
    [InlineData("Société Générale", "societe generale")]
    [InlineData("Black & White", "black and white")]
    [InlineData("", "")]
    [InlineData(null, "")]
    public void Normalize_IgnoresCaseAccentsAndPunctuation(string? input, string expected)
    {
        Assert.Equal(expected, StudioNameNormalizer.Normalize(input));
    }

    [Theory]
    [InlineData("Disney", "Walt Disney Pictures", true)]
    [InlineData("Disney", "Disney+", true)]
    [InlineData("Disney", "DISNEY", true)]
    [InlineData("Disney", "Disneyland Productions", false)]
    [InlineData("Disney+", "Disney+", true)]
    [InlineData("Disney+", "Walt Disney Pictures", false)]
    [InlineData("Walt Disney Pictures", "Walt Disney Pictures", true)]
    [InlineData("Walt Disney Pictures", "Walt Disney", false)]
    [InlineData("Warner Bros.", "Warner Bros. Pictures", true)]
    [InlineData("warner bros", "Warner Bros. Television", true)]
    [InlineData("Metro-Goldwyn-Mayer", "Metro Goldwyn Mayer (MGM)", true)]
    [InlineData("Pathe", "Pathé Films", true)]
    [InlineData("Universal", "NBCUniversal", false)]
    [InlineData("A24", "A24", true)]
    [InlineData("A24", "A240 Films", false)]
    public void WordVariant_MatchesWholeWords(string pattern, string studio, bool expected)
    {
        Assert.Equal(expected, StudioPattern.Parse(pattern).IsMatch(studio));
    }

    [Theory]
    [InlineData("Walt Disney Pictures;Pixar", "Pixar Animation Studios", true)]
    [InlineData("Walt Disney Pictures;Pixar", "Walt Disney Pictures", true)]
    [InlineData("Walt Disney Pictures;Pixar", "Lucasfilm", false)]
    [InlineData("Walt Disney Pictures | Pixar", "Pixar", true)]
    [InlineData("Walt Disney Pictures\nPixar", "Pixar", true)]
    [InlineData(" ; ;Pixar; ", "Pixar", true)]
    public void SeveralVariants_AreSeparatedBySemicolon(string pattern, string studio, bool expected)
    {
        Assert.Equal(expected, StudioPattern.Parse(pattern).IsMatch(studio));
    }

    [Theory]
    [InlineData("=Max", "Max", true)]
    [InlineData("=Max", "MAX", true)]
    [InlineData("=Max", "HBO Max", false)]
    [InlineData("=Max", "Mad Max Productions", false)]
    [InlineData("HBO;=Max", "HBO Max", true)]
    public void ExactVariant_MatchesWholeName(string pattern, string studio, bool expected)
    {
        Assert.Equal(expected, StudioPattern.Parse(pattern).IsMatch(studio));
    }

    [Theory]
    [InlineData("Warner*", "Warner Bros. Pictures", true)]
    [InlineData("Warner*", "Time Warner", false)]
    [InlineData("*Animation", "Pixar Animation", true)]
    [InlineData("*Animation", "Animation Studio", false)]
    [InlineData("*Disney*", "The Walt Disney Company", true)]
    [InlineData("Walt*Pictures", "Walt Disney Pictures", true)]
    [InlineData("Walt*Pictures", "Walt Disney Studios", false)]
    [InlineData("Twentieth*Fox", "Twentieth Century-Fox Film Corporation", false)]
    [InlineData("Twentieth*Fox*", "Twentieth Century-Fox Film Corporation", true)]
    [InlineData("*", "Anything", false)]
    public void WildcardVariant(string pattern, string studio, bool expected)
    {
        Assert.Equal(expected, StudioPattern.Parse(pattern).IsMatch(studio));
    }

    [Theory]
    [InlineData("Disney;!Disney Channel", "Walt Disney Pictures", true)]
    [InlineData("Disney;!Disney Channel", "Disney Channel", false)]
    [InlineData("Disney;!Disney Channel", "Disney Channel Original", false)]
    [InlineData("!Disney", "Disney", false)]
    public void ExcludedVariant(string pattern, string studio, bool expected)
    {
        Assert.Equal(expected, StudioPattern.Parse(pattern).IsMatch(studio));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData(" ; ; ")]
    [InlineData("!Disney")]
    [InlineData("=")]
    public void EmptyPattern_MatchesNothing(string? pattern)
    {
        var parsed = StudioPattern.Parse(pattern);
        Assert.True(parsed.IsEmpty);
        Assert.False(parsed.IsMatch("Disney"));
        Assert.False(parsed.IsMatch(string.Empty));
    }

    [Fact]
    public void MatchesAny_TestsEveryStudioOfAnItem()
    {
        var pattern = StudioPattern.Parse("Pixar");
        Assert.True(pattern.MatchesAny(["Walt Disney Pictures", "Pixar Animation Studios"]));
        Assert.False(pattern.MatchesAny(["Walt Disney Pictures"]));
        Assert.False(pattern.MatchesAny([]));
        Assert.False(pattern.MatchesAny(null));
    }

    [Fact]
    public void PlainVariants_KeepsDeclarationOrder()
    {
        var pattern = StudioPattern.Parse("Walt Disney Pictures; =Disney ;Disney*;!Disney Channel;Pixar");
        Assert.Equal(["Walt Disney Pictures", "Disney", "Pixar"], pattern.PlainVariants);
    }
}
