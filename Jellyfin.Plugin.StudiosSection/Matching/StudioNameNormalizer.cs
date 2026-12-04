using System.Globalization;
using System.Text;

namespace Jellyfin.Plugin.StudiosSection.Matching;

/// <summary>
/// Normalizes studio names so that comparisons ignore case, accents and punctuation.
/// </summary>
public static class StudioNameNormalizer
{
    /// <summary>
    /// Normalizes a studio name: lower case, no diacritics, punctuation replaced by spaces,
    /// <c>&amp;</c> replaced by <c>and</c>, <c>+</c> kept as a separate token, apostrophes removed.
    /// </summary>
    /// <param name="value">The value to normalize.</param>
    /// <returns>The normalized value (tokens separated by a single space).</returns>
    public static string Normalize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return string.Empty;
        }

        var decomposed = value.Normalize(NormalizationForm.FormD);
        var builder = new StringBuilder(decomposed.Length + 8);
        var lastWasSpace = true;

        void AppendSpace()
        {
            if (!lastWasSpace)
            {
                builder.Append(' ');
                lastWasSpace = true;
            }
        }

        foreach (var c in decomposed)
        {
            var category = CharUnicodeInfo.GetUnicodeCategory(c);
            if (category == UnicodeCategory.NonSpacingMark)
            {
                continue;
            }

            if (char.IsLetterOrDigit(c))
            {
                builder.Append(char.ToLowerInvariant(c));
                lastWasSpace = false;
            }
            else if (c is '\'' or '’' or '‘' or '`')
            {
                // "Lion's" == "Lions"
            }
            else if (c == '+')
            {
                AppendSpace();
                builder.Append('+');
                lastWasSpace = false;
                AppendSpace();
            }
            else if (c == '&')
            {
                AppendSpace();
                builder.Append("and");
                lastWasSpace = false;
                AppendSpace();
            }
            else
            {
                AppendSpace();
            }
        }

        return builder.ToString().Trim();
    }
}
