import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The web client runs in the old Chromium versions of the TVs (LG webOS 4-6: Chrome 53 to 79, Samsung Tizen...):
// jellyfin-web still supports Chrome 53. The client script and its stylesheet must not use what they do not support.
const webDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'Jellyfin.Plugin.StudiosSection', 'Web');
const css = readFileSync(join(webDir, 'studios-section.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const js = readFileSync(join(webDir, 'studios-section.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('the stylesheet only uses CSS supported by the browsers of the TVs', () => {
    const unsupported = {
        'flexbox / grid gap (Chrome 84)': /(^|[\s;{])(row-|column-)?gap\s*:/m,
        'aspect-ratio (Chrome 88)': /aspect-ratio\s*:/,
        'inset (Chrome 87)': /(^|[\s;{])inset\s*:/m,
        ':is() / :where() / :has() (Chrome 88-105)': /:(is|where|has)\(/,
        'min() / max() / clamp() (Chrome 79)': /(^|[\s:(,])(min|max|clamp)\(/m,
        'CSS grid (Chrome 57)': /display\s*:\s*(inline-)?grid/,
        'position: sticky (Chrome 56)': /position\s*:\s*sticky/,
        'CSS variables (Chrome 49, but not on every TV)': /var\(--/
    };
    for (const [name, pattern] of Object.entries(unsupported)) {
        assert.doesNotMatch(css, pattern, name);
    }
});

test('the client script is ES5 and guards the APIs missing on old TVs', () => {
    const es2015 = {
        'arrow functions': /=>/,
        'let / const': /(^|[\s;(])(let|const)\s/m,
        'template literals': /`/,
        'classes': /(^|\s)class\s+\w+\s*\{/m,
        'spread': /\.\.\.\w/
    };
    for (const [name, pattern] of Object.entries(es2015)) {
        assert.doesNotMatch(js, pattern, name);
    }
    // APIs newer than Chrome 53 are only used after a check.
    assert.match(js, /typeof window\.IntersectionObserver !== 'function'/);
    // Element.scrollBy (with options) exists from Chrome 61: only after a check (scrollLeft otherwise).
    const guarded = js.replace(/if \(typeof scroller\.scrollBy === 'function'\) \{\s*scroller\.scrollBy\(\{/g, '');
    assert.doesNotMatch(guarded, /\.(scrollTo|scrollBy)\(\s*\{/, 'scroll options (Chrome 61)');
    assert.doesNotMatch(js, /\b(Object\.(entries|values|assign)|Array\.from|\.includes\(|\.forEach\(|Promise\.prototype\.finally|\.finally\()/, 'ES2015+ library');
});
