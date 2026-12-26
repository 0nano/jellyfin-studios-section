import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The web client runs in the old Chromium versions of the TVs (LG webOS 4-6: Chrome 53 to 79, Samsung Tizen...):
// jellyfin-web still supports Chrome 53. The client script must not use what they do not support.
const webDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'Jellyfin.Plugin.StudiosSection', 'Web');
const js = readFileSync(join(webDir, 'studios-section.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('no stylesheet: the markup only uses the classes of jellyfin-web', () => {
    // Nothing to check for the CSS of old browsers: the plugin has no stylesheet (the CSS is the one of jellyfin-web).
    assert.deepEqual(readdirSync(webDir).filter((name) => name.endsWith('.css')), []);
    assert.doesNotMatch(js, /createElement\(['"](style|link)['"]\)/, 'no <style> nor <link> added');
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
