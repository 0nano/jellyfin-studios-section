using System;
using System.Collections.Generic;
using System.Linq;

namespace Jellyfin.Plugin.StudiosSection.Matching;

/// <summary>
/// A parsed studio pattern. A pattern is a list of name variants separated by <c>;</c> (or <c>|</c> / new lines).
/// <list type="bullet">
/// <item><description><c>Disney</c>: matches every studio name containing the whole word(s) "Disney" (e.g. "Walt Disney Pictures").</description></item>
/// <item><description><c>=Max</c>: matches only a studio named exactly "Max".</description></item>
/// <item><description><c>Warner*</c>: wildcard on the whole studio name.</description></item>
/// <item><description><c>!Disney Channel</c>: excludes the studio names matched by this variant.</description></item>
/// </list>
/// Comparisons ignore case, accents and punctuation.
/// </summary>
public sealed class StudioPattern
{
    /// <summary>
    /// The characters separating the variants of a pattern.
    /// </summary>
    public static readonly char[] Separators = [';', '|', '\n', '\r'];

    private readonly Term[] _includes;
    private readonly Term[] _excludes;

    private StudioPattern(Term[] includes, Term[] excludes)
    {
        _includes = includes;
        _excludes = excludes;
    }

    private enum TermKind
    {
        Words,
        Exact,
        Wildcard
    }

    /// <summary>
    /// Gets a value indicating whether the pattern cannot match anything.
    /// </summary>
    public bool IsEmpty => _includes.Length == 0;

    /// <summary>
    /// Gets the plain (non wildcard, non excluded) variants, in declaration order.
    /// </summary>
    public IReadOnlyList<string> PlainVariants => _includes.Where(t => t.Kind != TermKind.Wildcard).Select(t => t.Raw).ToArray();

    /// <summary>
    /// Splits a pattern into its raw variants.
    /// </summary>
    /// <param name="pattern">The pattern.</param>
    /// <returns>The trimmed, non empty variants.</returns>
    public static IReadOnlyList<string> SplitVariants(string? pattern)
    {
        if (string.IsNullOrWhiteSpace(pattern))
        {
            return [];
        }

        return pattern
            .Split(Separators, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(v => v.Length > 0)
            .ToArray();
    }

    /// <summary>
    /// Parses a pattern.
    /// </summary>
    /// <param name="pattern">The pattern, e.g. <c>Walt Disney Pictures;Disney+;Pixar</c>.</param>
    /// <returns>The parsed pattern.</returns>
    public static StudioPattern Parse(string? pattern)
    {
        var includes = new List<Term>();
        var excludes = new List<Term>();
        foreach (var variant in SplitVariants(pattern))
        {
            var raw = variant;
            var exclude = false;
            if (raw.StartsWith('!'))
            {
                exclude = true;
                raw = raw[1..].Trim();
            }

            var term = Term.Create(raw);
            if (term is null)
            {
                continue;
            }

            (exclude ? excludes : includes).Add(term);
        }

        return new StudioPattern(includes.ToArray(), excludes.ToArray());
    }

    /// <summary>
    /// Tests a single studio name against the pattern.
    /// </summary>
    /// <param name="studioName">The studio name read from the metadata.</param>
    /// <returns><c>true</c> when the name matches.</returns>
    public bool IsMatch(string? studioName)
    {
        if (_includes.Length == 0)
        {
            return false;
        }

        var normalized = StudioNameNormalizer.Normalize(studioName);
        return IsNormalizedMatch(normalized);
    }

    /// <summary>
    /// Tests an already normalized studio name against the pattern.
    /// </summary>
    /// <param name="normalizedName">The normalized name (see <see cref="StudioNameNormalizer"/>).</param>
    /// <returns><c>true</c> when the name matches.</returns>
    public bool IsNormalizedMatch(string normalizedName)
    {
        if (normalizedName.Length == 0 || _includes.Length == 0)
        {
            return false;
        }

        var padded = " " + normalizedName + " ";
        return _includes.Any(t => t.IsMatch(normalizedName, padded))
            && !_excludes.Any(t => t.IsMatch(normalizedName, padded));
    }

    /// <summary>
    /// Tests the studios of an item.
    /// </summary>
    /// <param name="studioNames">The studios of the item.</param>
    /// <returns><c>true</c> when one of the studios matches.</returns>
    public bool MatchesAny(IEnumerable<string>? studioNames)
    {
        return studioNames is not null && studioNames.Any(IsMatch);
    }

    private sealed class Term
    {
        private Term(string raw, TermKind kind, string normalized, string[]? pieces)
        {
            Raw = raw;
            Kind = kind;
            Normalized = normalized;
            Pieces = pieces;
        }

        public string Raw { get; }

        public TermKind Kind { get; }

        public string Normalized { get; }

        public string[]? Pieces { get; }

        public static Term? Create(string raw)
        {
            if (raw.StartsWith('='))
            {
                var value = raw[1..].Trim();
                var normalized = StudioNameNormalizer.Normalize(value);
                return normalized.Length == 0 ? null : new Term(value, TermKind.Exact, normalized, null);
            }

            if (raw.Contains('*', StringComparison.Ordinal))
            {
                var pieces = raw.Split('*').Select(StudioNameNormalizer.Normalize).ToArray();
                if (pieces.All(p => p.Length == 0))
                {
                    return null;
                }

                return new Term(raw, TermKind.Wildcard, string.Empty, pieces);
            }

            var words = StudioNameNormalizer.Normalize(raw);
            return words.Length == 0 ? null : new Term(raw, TermKind.Words, words, null);
        }

        public bool IsMatch(string normalizedName, string paddedName)
        {
            return Kind switch
            {
                TermKind.Exact => string.Equals(normalizedName, Normalized, StringComparison.Ordinal),
                TermKind.Wildcard => IsGlobMatch(normalizedName, Pieces!),
                _ => paddedName.Contains(" " + Normalized + " ", StringComparison.Ordinal),
            };
        }

        // "a*b*c": starts with a, ends with c and contains b in between. Pieces are normalized
        // independently, so "Warner *" and "Warner*" behave the same.
        private static bool IsGlobMatch(string value, string[] pieces)
        {
            var first = pieces[0];
            var last = pieces[^1];
            if (!value.StartsWith(first, StringComparison.Ordinal) || value.Length < first.Length + last.Length || !value.EndsWith(last, StringComparison.Ordinal))
            {
                return false;
            }

            var position = first.Length;
            var limit = value.Length - last.Length;
            for (var i = 1; i < pieces.Length - 1; i++)
            {
                if (pieces[i].Length == 0)
                {
                    continue;
                }

                var index = value.IndexOf(pieces[i], position, StringComparison.Ordinal);
                if (index < 0 || index + pieces[i].Length > limit)
                {
                    return false;
                }

                position = index + pieces[i].Length;
            }

            return true;
        }
    }
}
