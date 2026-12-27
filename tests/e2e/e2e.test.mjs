// End-to-end test on a real Jellyfin server. Started by run-e2e.sh (see that file).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:8096';
const SCENARIO = process.env.E2E_SCENARIO || 'vanilla';
const CONTAINER = process.env.E2E_CONTAINER || '';
const OUTPUT = process.env.E2E_OUTPUT || join(process.cwd(), 'e2e-results');
const ADMIN = { Name: 'admin', Password: 'e2e-admin-password' };
const KID = { Name: 'kid', Password: 'e2e-kid-password' };
const AUTH = 'MediaBrowser Client="StudiosSectionE2E", Device="e2e", DeviceId="studios-section-e2e", Version="1.0.0"';
const PLUGIN_ID = '5f8e3c1a-4b7d-4e2a-9c6f-1d3b8a7e2f40';

mkdirSync(OUTPUT, { recursive: true });

let admin;
let kid;
let browser;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(path, { method = 'GET', body, token, contentType } = {}) {
    const headers = { Authorization: AUTH + (token ? ', Token="' + token + '"' : '') };
    if (body !== undefined) {
        headers['Content-Type'] = contentType || 'application/json';
    }
    const response = await fetch(BASE + path, {
        method,
        headers,
        body: body === undefined ? undefined : (typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
    });
    const text = await response.text();
    if (!response.ok) {
        throw new Error(method + ' ' + path + ': ' + response.status + ' ' + text.slice(0, 300));
    }
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

async function waitUntil(predicate, message, timeout = 180000, interval = 1000) {
    const started = Date.now();
    let lastError;
    while (Date.now() - started < timeout) {
        try {
            const value = await predicate();
            if (value) {
                return value;
            }
        } catch (error) {
            lastError = error;
        }
        await sleep(interval);
    }
    throw new Error('Timeout: ' + message + (lastError ? ' (' + lastError.message + ')' : ''));
}

async function authenticate(user) {
    const result = await api('/Users/AuthenticateByName', { method: 'POST', body: { Username: user.Name, Pw: user.Password } });
    return { token: result.AccessToken, userId: result.User.Id };
}

function libraryOptions(types) {
    return {
        LibraryOptions: {
            EnableRealtimeMonitor: false,
            EnableInternetProviders: false,
            SaveLocalMetadata: false,
            MetadataSavers: [],
            TypeOptions: types.map((type) => ({ Type: type, MetadataFetchers: [], MetadataFetcherOrder: [], ImageFetchers: [], ImageFetcherOrder: [] }))
        }
    };
}

async function logoPng() {
    const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
    await page.setContent('<body style="margin:0;background:#000;display:flex;align-items:center;justify-content:center;height:180px;'
        + 'font:900 64px Arial,sans-serif;color:#e50914;letter-spacing:-2px">NETFLIX</body>');
    const png = await page.screenshot({ type: 'png' });
    await page.close();
    return png;
}

async function login(page, user) {
    await page.goto(BASE + '/web/index.html#/login');
    const manualName = page.locator('#txtManualName');
    // The manual login form is shown directly, or after a click on "Manual login" when users are listed.
    await waitUntil(async () => {
        if (await manualName.isVisible()) {
            return true;
        }
        const manualButton = page.locator('.btnManual:not(.hide)');
        if (await manualButton.isVisible()) {
            await manualButton.click({ force: true });
        }
        return false;
    }, 'login form', 60000, 250);
    await manualName.fill(user.Name);
    await page.locator('#txtManualPassword').fill(user.Password);
    await page.locator('#txtManualPassword').press('Enter');
    await page.waitForURL(/#\/home/, { timeout: 60000 });
}

async function newPage() {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', (error) => console.log('[browser error]', error.message));
    return page;
}

function containerExec(...args) {
    return execFileSync('docker', ['exec', CONTAINER, ...args], { encoding: 'utf8' });
}

/** Content of the studio cards: logo, or name written on the card (position and style of the text). */
async function cardContents(section) {
    return section.evaluate((el) => Array.from(el.querySelectorAll('.sss-card')).map((card) => {
        const box = card.querySelector('.cardImageContainer').getBoundingClientRect();
        const text = card.querySelector('.cardDefaultText');
        if (card.querySelector('.cardImage')) {
            return { name: card.getAttribute('data-studio-name'), logo: true, text: text ? text.textContent : null };
        }
        const rect = text.getBoundingClientRect();
        const style = getComputedStyle(text);
        return {
            name: card.getAttribute('data-studio-name'),
            text: text.textContent,
            visible: style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
            inside: rect.left >= box.left - 1 && rect.right <= box.right + 1 && rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1,
            centered: Math.abs((rect.left + rect.right) / 2 - (box.left + box.right) / 2) < 2 && Math.abs((rect.top + rect.bottom) / 2 - (box.top + box.bottom) / 2) < 2,
            fontWeight: style.fontWeight,
        };
    }));
}

/** Name of a studio without logo: "cardDefaultText" of the web client (bold, centered on the card). */
function defaultTextOf(name) {
    return { name, text: name, visible: true, inside: true, centered: true, fontWeight: '700' };
}

/**
 * Classes of the markup of jellyfin-web without a style rule of their own (used by its scripts, or structural, as
 * "verticalSection" and "autoSize" in its templates; material icon names): the other classes used by the plugin must be
 * styled by the stylesheets of the web client.
 */
const JELLYFIN_WEB_SCRIPT_CLASSES = ['page', 'verticalSection', 'autoSize', 'itemAction', 'focuscontainer-x', 'scrollSlider', 'noItemsMessage',
    'card-withuserdata', 'emby-select-withcolor', 'movie', 'tv', 'check', 'arrow_back', 'chevron_left', 'chevron_right', 'keyboard_arrow_down'];

/**
 * The plugin has no stylesheet: every class of its markup (except the "sss-..." classes, which only mark elements for its
 * script) is a class of jellyfin-web, styled by the stylesheets of the web client. Returns the classes without a rule.
 */
async function classesWithoutJellyfinWebStyle(page, selector, unstyled = []) {
    return page.evaluate(({ selector, scriptClasses }) => {
        const selectors = [];
        const walk = (rules) => {
            for (const rule of rules) {
                if (rule.selectorText) {
                    selectors.push(rule.selectorText);
                }
                if (rule.cssRules) {
                    walk(rule.cssRules);
                }
            }
        };
        for (const sheet of document.styleSheets) {
            if (sheet.ownerNode && sheet.ownerNode.id === 'studios-section-style') {
                return ['stylesheet of the plugin'];
            }
            try {
                walk(sheet.cssRules);
            } catch (e) {
                // Stylesheet of another origin.
            }
        }
        const all = selectors.join('\n');
        const missing = new Set();
        for (const root of document.querySelectorAll(selector)) {
            for (const element of [root, ...root.querySelectorAll('*')]) {
                for (const name of element.classList) {
                    if (name.startsWith('sss-') || scriptClasses.includes(name)) {
                        continue;
                    }
                    const escaped = name.replace(/[-]/g, '\\-');
                    if (!new RegExp('\\.' + escaped + '(?![\\w-])').test(all)) {
                        missing.add(name);
                    }
                }
            }
        }
        return [...missing];
    }, { selector, scriptClasses: JELLYFIN_WEB_SCRIPT_CLASSES.concat(unstyled) });
}

/**
 * Position of the title and of the cards of the studios row and of the first displayed "Latest" row of the web client
 * (title in an "a.sectionTitleTextButton"), from the top of the row.
 */
async function titleSpacings(page) {
    return page.evaluate(() => {
        const spacing = (row) => {
            const top = row.getBoundingClientRect().top;
            const title = row.querySelector('.sectionTitle').getBoundingClientRect();
            const card = row.querySelector('.card .cardScalable').getBoundingClientRect();
            return { title: Math.round(title.top - top), titleBottom: Math.round(title.bottom - top), cards: Math.round(card.top - top) };
        };
        const latest = Array.from(document.querySelectorAll('#homeTab .verticalSection:not([data-studios-section])')).find((row) => row.offsetParent !== null
            && row.querySelector(':scope > .sectionTitleContainer-cards > a.sectionTitleTextButton > h2.sectionTitle')
            && row.querySelector('.card .cardScalable'));
        return {
            native: latest ? spacing(latest) : null,
            studios: spacing(document.querySelector('[data-studios-section]'))
        };
    });
}

before(async () => {
    browser = await chromium.launch();

    // 1. Server started, startup wizard.
    // While starting, Jellyfin answers with a "server is starting" page: wait for the JSON.
    const info = await waitUntil(async () => {
        const value = await api('/System/Info/Public');
        return value && value.Version ? value : null;
    }, 'Jellyfin startup');
    assert.match(info.Version, /^12\./, 'Jellyfin 12.x expected');
    await waitUntil(async () => {
        await api('/Startup/Configuration', { method: 'POST', body: { UICulture: 'en-US', MetadataCountryCode: 'US', PreferredMetadataLanguage: 'en' } });
        return true;
    }, 'startup wizard', 60000, 2000);
    await api('/Startup/User');
    await api('/Startup/User', { method: 'POST', body: ADMIN });
    await api('/Startup/Complete', { method: 'POST' });
    admin = await authenticate(ADMIN);

    // 2. Libraries (no internet provider: the NFO files hold the studios).
    await api('/Library/VirtualFolders?name=Movies&collectionType=movies&refreshLibrary=false&paths=' + encodeURIComponent('/media/movies'),
        { method: 'POST', token: admin.token, body: libraryOptions(['Movie']) });
    await api('/Library/VirtualFolders?name=Shows&collectionType=tvshows&refreshLibrary=false&paths=' + encodeURIComponent('/media/tv'),
        { method: 'POST', token: admin.token, body: libraryOptions(['Series', 'Season', 'Episode']) });
    await api('/Library/Refresh', { method: 'POST', token: admin.token });
    await waitUntil(async () => {
        const items = await api('/Items?Recursive=true&IncludeItemTypes=Movie,Series&Fields=Studios&userId=' + admin.userId, { token: admin.token });
        return items.TotalRecordCount === 11 && items.Items.every((i) => i.Studios && i.Studios.length > 0 || i.Name === 'Indie Film');
    }, 'library scan (7 movies, 4 series with their studios)');

    // 3. A studio image (Jellyfin studio item), used as logo of the Netflix card.
    // The studio items are created by a validator that runs after the scan of the items: wait for it.
    const netflix = await waitUntil(async () => {
        const studios = await api('/Studios?searchTerm=Netflix&userId=' + admin.userId, { token: admin.token });
        return studios && studios.Items ? studios.Items.find((s) => s.Name === 'Netflix') : null;
    }, 'Netflix studio item');
    await api('/Items/' + netflix.Id + '/Images/Thumb', { method: 'POST', token: admin.token, contentType: 'image/png', body: (await logoPng()).toString('base64') });

    // 4. A user who can only see the movies library.
    const kidUser = await api('/Users/New', { method: 'POST', token: admin.token, body: KID });
    const folders = await api('/Library/VirtualFolders', { token: admin.token });
    const moviesFolder = folders.find((f) => f.Name === 'Movies');
    const policy = { ...kidUser.Policy, EnableAllFolders: false, EnabledFolders: [moviesFolder.ItemId] };
    await api('/Users/' + kidUser.Id + '/Policy', { method: 'POST', token: admin.token, body: policy });
    kid = await authenticate(KID);

    // 5. Home Screen Sections enabled for the "hss" scenario.
    if (SCENARIO === 'hss') {
        const plugins = await api('/Plugins', { token: admin.token });
        const hss = plugins.find((p) => p.Name === 'Home Screen Sections');
        assert.ok(hss, 'Home Screen Sections installed');
        const configuration = await api('/Plugins/' + hss.Id + '/Configuration', { token: admin.token });
        configuration.Enabled = true;
        configuration.SectionSettings = ['MyMedia', 'ContinueWatching', 'Decade', 'Genre'].map((id, index) => ({
            SectionId: id, Enabled: true, AllowUserOverride: true, LowerLimit: 1, UpperLimit: 1, OrderIndex: index, ViewMode: 'Landscape'
        }));
        await api('/Plugins/' + hss.Id + '/Configuration', { method: 'POST', token: admin.token, body: configuration });
    }

    await api('/StudiosSection/Refresh', { method: 'POST', token: admin.token });
});

after(async () => {
    if (browser) {
        await browser.close();
    }
});

test('the client script is loaded with the expected method', async () => {
    const expected = SCENARIO === 'vanilla' ? 'IndexHtml' : 'FileTransformation';
    const status = await waitUntil(async () => {
        const value = await api('/StudiosSection/Status', { token: admin.token });
        return value.Method === expected ? value : null;
    }, 'injection status ' + expected, 60000);
    assert.equal(status.FileTransformationAvailable, SCENARIO !== 'vanilla');

    // The served index.html references the script exactly once.
    const served = await (await fetch(BASE + '/web/index.html')).text();
    assert.equal(served.split('StudiosSection/ClientScript').length - 1, 1, 'script tag in the served index.html');

    // With File Transformation the file on disk is left untouched.
    if (CONTAINER) {
        const onDisk = containerExec('cat', '/jellyfin/jellyfin-web/index.html');
        assert.equal(onDisk.includes('jellyfin-plugin-studios-section:start'), SCENARIO === 'vanilla');
    }

    const script = await fetch(BASE + '/StudiosSection/ClientScript?v=1');
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type'), /javascript/);
    const text = await script.text();
    assert.match(text, /__studiosSectionLoaded/);
    // No stylesheet in the script: the markup only uses the classes of jellyfin-web.
    assert.doesNotMatch(text, /createElement\('style'\)|__STUDIOS_SECTION_CSS__/);
});

test('API: movies and series are linked to the studios of their metadata', async () => {
    const section = await api('/StudiosSection/Studios', { token: admin.token });
    const cards = Object.fromEntries(section.Studios.map((s) => [s.Id, [s.MovieCount, s.SeriesCount]]));
    assert.deepEqual(cards, {
        disney: [2, 1],
        pixar: [1, 0],
        lucasfilm: [0, 1],
        netflix: [1, 1],
        hbo: [0, 1],
        'warner-bros': [1, 0],
        universal: [1, 1],
        ghibli: [1, 0]
    });
    // Configuration order is kept, studio image found for Netflix.
    assert.deepEqual(section.Studios.map((s) => s.Id), ['disney', 'pixar', 'lucasfilm', 'netflix', 'hbo', 'warner-bros', 'universal', 'ghibli']);
    const netflix = section.Studios.find((s) => s.Id === 'netflix');
    assert.ok(netflix.ImageItemId, 'Netflix logo from the Jellyfin studio item');
    assert.equal(netflix.ImageType, 'Thumb');

    const disney = await api('/StudiosSection/Studios/disney/Items', { token: admin.token });
    assert.deepEqual(disney.Movies.map((m) => m.Name), ['Frozen', 'Toy Story']);
    assert.ok(disney.Movies.every((m) => m.Type === 'Movie'));
    assert.deepEqual(disney.Series.map((s) => s.Name), ['The Mandalorian']);
    assert.ok(disney.Series.every((s) => s.Type === 'Series'));

    const library = await api('/StudiosSection/LibraryStudios', { token: admin.token });
    const indie = library.find((s) => s.Name === 'Some Indie Studio');
    assert.deepEqual(indie && indie.StudioIds, []);
});

test('API: every user only sees what they are allowed to see', async () => {
    const section = await api('/StudiosSection/Studios', { token: kid.token });
    const cards = Object.fromEntries(section.Studios.map((s) => [s.Id, [s.MovieCount, s.SeriesCount]]));
    assert.deepEqual(cards.netflix, [1, 0]);
    assert.equal(cards.hbo, undefined, 'studio with series only is hidden');
    const disney = await api('/StudiosSection/Studios/disney/Items', { token: kid.token });
    assert.deepEqual(disney.Series, []);
    assert.equal(disney.Movies.length, 2);

    // Administration endpoints are refused to a normal user.
    await assert.rejects(api('/StudiosSection/LibraryStudios', { token: kid.token }), /403/);
    await assert.rejects(api('/StudiosSection/Studios'), /401/);
});

test('home screen: the studios section is displayed first', async () => {
    const page = await newPage();
    await login(page, ADMIN);
    const section = page.locator('#homeTab .sections [data-studios-section]');
    await section.waitFor({ state: 'visible', timeout: 60000 });

    const container = page.locator('#homeTab .sections');
    if (SCENARIO === 'hss') {
        await page.waitForFunction(() => document.querySelector('#homeTab .sections.homeSectionsContainer [data-page]'), null, { timeout: 60000 });
    } else {
        await page.waitForFunction(() => document.querySelectorAll('#homeTab .sections > .verticalSection:not([data-studios-section])').length > 0, null, { timeout: 60000 });
    }
    // Let the home screen finish rendering, the section must stay in place.
    await sleep(3000);
    assert.equal(await page.locator('[data-studios-section]').count(), 1);
    // Sections rendered by Home Screen Sections carry a data-page attribute.
    assert.equal(await container.evaluate((el) => el.querySelector(':scope > [data-page]') !== null), SCENARIO === 'hss', 'Home Screen Sections active only in the hss scenario');

    const titles = await section.locator('.sss-card').evaluateAll((cards) => cards.map((card) => card.getAttribute('data-studio-name')));
    assert.deepEqual(titles, ['Disney', 'Pixar', 'Lucasfilm', 'Netflix', 'HBO', 'Warner Bros.', 'Universal', 'Studio Ghibli']);
    assert.equal(await section.locator('.sss-card[data-studio-id="disney"] .cardImageContainer').getAttribute('title'), 'Disney (2 movies · 1 series)');
    // Only the logos: no text below the cards.
    assert.equal(await section.locator('.cardFooter, .cardText-first, .cardText-secondary').count(), 0);

    // Every card shows its logo, or its name when it has none (with internet access, Jellyfin downloads the images
    // of some studios). Netflix has the uploaded image.
    for (const entry of await cardContents(section)) {
        if (entry.name === 'Netflix') {
            assert.ok(entry.logo, 'Netflix logo');
        } else if (!entry.logo) {
            assert.deepEqual(entry, defaultTextOf(entry.name));
        }
    }
    // Logo of the Jellyfin studio item, as a card background (like the images of the web client).
    const logo = section.locator('.sss-card[data-studio-id="netflix"] .cardImage');
    await logo.waitFor({ state: 'visible' });
    assert.ok(await logo.evaluate((el) => new Promise((resolve) => {
        const image = new Image();
        image.onload = () => resolve(image.naturalWidth > 0);
        image.onerror = () => resolve(false);
        image.src = el.getAttribute('data-sss-logo');
    })), 'Netflix logo loaded');
    assert.match(await logo.evaluate((el) => getComputedStyle(el).backgroundImage), /Items\/.+\/Images\/Thumb/);

    // Visually the first section of the home screen.
    const positions = await container.evaluate((el) => Array.from(el.children)
        .filter((child) => child.offsetParent !== null && child.getBoundingClientRect().height > 0)
        .map((child) => ({ studios: child.hasAttribute('data-studios-section'), top: child.getBoundingClientRect().top })));
    const studiosTop = positions.find((p) => p.studios).top;
    const others = positions.filter((p) => !p.studios);
    assert.ok(others.length > 0, 'other home sections are displayed');
    assert.ok(others.every((p) => p.top > studiosTop), 'studios section above the other sections ' + JSON.stringify(positions));

    await page.screenshot({ path: join(OUTPUT, 'home.png') });

    // No stylesheet: only classes of jellyfin-web, styled by the web client.
    assert.deepEqual(await classesWithoutJellyfinWebStyle(page, '[data-studios-section]'), []);

    // Same space around the title as the "Latest" rows of the home screen (title in an "a.sectionTitleTextButton").
    const spacings = await titleSpacings(page);
    assert.ok(spacings.native || SCENARIO === 'hss', 'a "Latest" row of the web client is displayed');
    if (spacings.native) {
        for (const key of Object.keys(spacings.native)) {
            assert.ok(Math.abs(spacings.native[key] - spacings.studios[key]) <= 1.5, 'title spacing of the native rows ' + JSON.stringify(spacings));
        }
    }

    // Hover overlay of the cards of the web client (card-hoverable): on hover and on keyboard focus.
    const overlay = (id) => section.locator('.sss-card[data-studio-id="' + id + '"] .cardOverlayContainer');
    const opacity = (id) => overlay(id).evaluate((e) => getComputedStyle(e).opacity);
    assert.equal(await opacity('pixar'), '0');
    await section.locator('.sss-card[data-studio-id="pixar"]').hover();
    await waitUntil(async () => await opacity('pixar') === '1', 'overlay on hover', 5000, 100);
    await page.mouse.move(1, 1);
    await section.locator('.sss-card[data-studio-id="lucasfilm"] a.cardImageContainer').focus();
    await waitUntil(async () => await opacity('lucasfilm') === '1' && await opacity('pixar') === '0', 'overlay on keyboard focus', 5000, 100);
    await page.evaluate(() => document.activeElement.blur());

    // A single row, with the classes of the rows of the web client (emby-scroller, scrollSlider), and cards of the size of the native rows
    // ("My Media" uses the same overflowBackdrop shape).
    const layout = await section.evaluate((el) => {
        const cards = Array.from(el.querySelectorAll('.sss-card')).map((card) => card.getBoundingClientRect());
        const native = Array.from(document.querySelectorAll('#homeTab .sections .verticalSection:not([data-studios-section]) .card.overflowBackdropCard'))
            .map((card) => card.getBoundingClientRect()).filter((rect) => rect.width > 0);
        const image = el.querySelector('.sss-card .cardScalable').getBoundingClientRect();
        return {
            tops: cards.map((rect) => Math.round(rect.top)),
            lefts: cards.map((rect) => Math.round(rect.left)),
            widths: cards.map((rect) => Math.round(rect.width)),
            nativeWidths: native.map((rect) => Math.round(rect.width)),
            ratio: image.width / image.height,
            buttons: el.querySelectorAll('.emby-scrollbuttons').length,
        };
    });
    assert.equal(new Set(layout.tops).size, 1, 'cards on a single row ' + JSON.stringify(layout));
    assert.ok(layout.lefts.every((left, i) => i === 0 || left > layout.lefts[i - 1]), 'cards side by side ' + JSON.stringify(layout));
    assert.ok(layout.nativeWidths.length > 0, 'native backdrop cards displayed ' + JSON.stringify(layout));
    assert.ok(layout.widths.every((width) => Math.abs(width - layout.nativeWidths[0]) <= 1), 'same width as the native cards ' + JSON.stringify(layout));
    assert.ok(Math.abs(layout.ratio - 16 / 9) < 0.02, 'card image 16:9 ' + JSON.stringify(layout));
    // Previous / next buttons of the web client (8 cards do not fit in the row).
    assert.equal(layout.buttons, 1, 'a single set of scroll buttons ' + JSON.stringify(layout));
    const next = section.locator('.emby-scrollbuttons-button[data-direction="right"]');
    const previous = section.locator('.emby-scrollbuttons-button[data-direction="left"]');
    await next.waitFor({ state: 'visible' });
    assert.ok(await previous.isDisabled());
    const before = await section.locator('.sss-card').first().evaluate((card) => card.getBoundingClientRect().left);
    await next.click();
    await page.waitForFunction((left) => document.querySelector('[data-studios-section] .sss-card').getBoundingClientRect().left < left - 50, before, { timeout: 5000 });
    await page.waitForFunction(() => !document.querySelector('[data-studios-section] .emby-scrollbuttons-button[data-direction="left"]').disabled, null, { timeout: 5000 });

    // Data fetched again (as every minute): the section is not reloaded, the row keeps its scroll position.
    const scrolled = await waitUntil(async () => {
        // End of the smooth scrolling: same position twice.
        const first = await section.evaluate((el) => el.querySelector('.sss-scroller').scrollLeft);
        await sleep(300);
        const second = await section.evaluate((el) => el.querySelector('.sss-scroller').scrollLeft);
        return first === second && first > 0 ? first : null;
    }, 'end of the scrolling', 10000, 100);
    await section.evaluate((el) => {
        el.dataset.e2eMarker = '1';
    });
    const refreshed = page.waitForResponse((response) => /\/StudiosSection\/Studios(\?|$)/.test(response.url()));
    await page.evaluate(() => window.StudiosSection.refresh());
    await refreshed;
    await sleep(1000);
    assert.equal(await page.locator('[data-studios-section][data-e2e-marker="1"]').count(), 1, 'same section element');
    assert.equal(await page.locator('[data-studios-section]').count(), 1);
    assert.equal(await section.evaluate((el) => el.querySelector('.sss-scroller').scrollLeft), scrolled);

    // Leaving the home screen and coming back (pause / resume of the sections by the web client): no error.
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(BASE + '/web/index.html#/mypreferencesmenu');
    await sleep(2000);
    assert.equal(await page.getByText('Unexpected Application Error').count(), 0, 'web client crashed when leaving the home screen');
    await page.goBack();
    await section.waitFor({ state: 'visible', timeout: 30000 });
    assert.deepEqual(errors, []);

    await page.context().close();
});

/**
 * Width of a portrait card in the native Movies library page, to compare with the cards of the studio page. The shape of
 * the native cards depends on the images of the items ("auto"): when it is not portrait, a native card is copied with the
 * portrait shape in the same container (size given by the styles of the web client).
 */
async function libraryCardWidth(page) {
    const views = await page.evaluate(async () => (await window.ApiClient.getUserViews({}, window.ApiClient.getCurrentUserId())).Items);
    const movies = views.find((v) => v.CollectionType === 'movies');
    await page.goto(BASE + '/web/index.html#/movies?topParentId=' + movies.Id + '&collectionType=movies');
    await page.locator('.libraryPage .itemsContainer .card').first().waitFor({ state: 'visible', timeout: 30000 });
    // The page can be rendered again (React) while it is measured: measured again until it succeeds.
    const handle = await page.waitForFunction(() => {
        const card = document.querySelector('.libraryPage:not(.hide) .itemsContainer .card');
        if (!card) {
            return false;
        }
        const native = card.closest('.itemsContainer').querySelector('.portraitCard');
        const portrait = native || card.cloneNode(true);
        if (!native) {
            portrait.className = portrait.className.replace(/\b\w+Card\b/, 'portraitCard');
            card.parentNode.appendChild(portrait);
        }
        const width = portrait.getBoundingClientRect().width;
        if (!native) {
            portrait.remove();
        }
        return width || false;
    }, null, { timeout: 30000 });
    return handle.jsonValue();
}

test('studio page: a library page of the web client, movies and series separated, items open their details', async () => {
    const page = await newPage();
    await login(page, ADMIN);
    const nativeWidth = await libraryCardWidth(page);
    await page.goto(BASE + '/web/index.html#/home');
    await page.locator('.sss-card[data-studio-id="disney"] .cardImageContainer').click();
    const studioPage = page.locator('.sss-page');
    await studioPage.locator('.sss-item').first().waitFor({ state: 'visible', timeout: 30000 });
    assert.match(page.url(), /#\/home\?studiosSection=disney$/);

    // In place of the home page, under the header of the web client (which stays visible), with its classes.
    const layout = await page.evaluate(() => {
        const studio = document.querySelector('.sss-page');
        const home = document.querySelector('.homePage');
        const header = document.querySelector('.MuiAppBar-root') || document.querySelector('.skinHeader');
        return {
            classes: studio.className,
            homeHidden: getComputedStyle(home).display === 'none' && studio.previousElementSibling === home,
            headerVisible: getComputedStyle(header).display !== 'none' && header.getBoundingClientRect().height > 0,
            belowHeader: studio.querySelector('.sss-page-toolbar').getBoundingClientRect().top >= header.getBoundingClientRect().bottom - 1,
            position: getComputedStyle(studio).position
        };
    });
    // Same view classes as the home page it replaces ("mainAnimatedPage" positioning of the views of the web client).
    assert.match(layout.classes, /^page libraryPage sss-page( mainAnimatedPage)?$/);
    assert.ok(layout.homeHidden, 'home page hidden');
    assert.ok(layout.headerVisible, 'header of the web client visible');
    assert.ok(layout.belowHeader, 'page under the header');
    assert.notEqual(layout.position, 'fixed');

    // Same start as the home page, even when the styles of "libraryPage" of the web client are loaded last (as in the
    // mobile apps): its padding (7.5em under the header) must not push the studio page down.
    const homeOffset = await page.evaluate(() => getComputedStyle(document.querySelector('.homePage')).paddingTop);
    await page.addStyleTag({ content: '.libraryPage:not(.noSecondaryNavPage) { padding-top: 7.5em !important; }' });
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.waitForFunction((offset) => getComputedStyle(document.querySelector('.sss-page')).paddingTop === offset, homeOffset, { timeout: 5000 });

    assert.equal(await studioPage.locator('.sss-page-title').textContent(), 'Disney');
    assert.deepEqual(await studioPage.locator('.sss-page-section .sectionTitle').allTextContents(), ['Movies', 'Series']);
    assert.deepEqual(await studioPage.locator('.sss-page-section .sectionTitleContainer > .countIndicator.indicator').allTextContents(), ['2', '1']);
    assert.equal(await studioPage.locator('.sss-page-brand .listItemBody .countIndicator.indicator').textContent(), '3');
    // No stylesheet: only classes of jellyfin-web, styled by the web client.
    assert.deepEqual(await classesWithoutJellyfinWebStyle(page, '.sss-page'), []);
    const titles = (type) => studioPage.locator('.sss-page-section[data-type="' + type + '"] .cardText-first a').allTextContents();
    assert.deepEqual(await titles('Movie'), ['Frozen', 'Toy Story']);
    assert.deepEqual(await titles('Series'), ['The Mandalorian']);

    // Same cards as the library pages: same size, styles of the web client (portrait padder, default background).
    const card = studioPage.locator('.sss-item').first();
    const width = (await card.boundingBox()).width;
    assert.ok(Math.abs(width - nativeWidth) < 1, 'card width ' + width + ' = ' + nativeWidth);
    const box = await card.locator('.cardScalable').boundingBox();
    assert.ok(Math.abs(box.height / box.width - 1.5) < 0.05, 'portrait card ' + box.width + 'x' + box.height);
    // Poster, or default background of the web client.
    const image = await card.locator('a.cardImageContainer').evaluate((e) => ({ image: e.style.backgroundImage || e.getAttribute('data-sss-src'), color: getComputedStyle(e).backgroundColor }));
    assert.ok(image.image || image.color !== 'rgba(0, 0, 0, 0)', JSON.stringify(image));
    // Sort select of the web client.
    assert.equal(await studioPage.locator('.sss-sort .selectArrow').isVisible(), true);
    await page.screenshot({ path: join(OUTPUT, 'studio-page.png') });

    // Sort by release date.
    await studioPage.locator('.sss-sort-select').selectOption('year');
    assert.deepEqual(await titles('Movie'), ['Frozen', 'Toy Story']);

    // Open an item, then come back to the studio page.
    await studioPage.locator('.sss-item', { hasText: 'Toy Story' }).locator('a.cardImageContainer').click();
    await page.waitForURL(/#\/details\?id=/, { timeout: 30000 });
    await page.locator('.sss-page').waitFor({ state: 'detached' });
    await page.waitForFunction(() => /Toy Story/.test(document.title) || Array.from(document.querySelectorAll('.itemName, h1, h3')).some((e) => /Toy Story/.test(e.textContent)), null, { timeout: 30000 });
    await page.goBack();
    await page.locator('.sss-page .sss-item').first().waitFor({ state: 'visible', timeout: 30000 });
    assert.equal(await page.locator('.homePage').evaluate((e) => getComputedStyle(e).display), 'none');

    // The back button of the studio page returns to the home screen, shown again.
    await page.locator('.sss-back').click();
    await page.locator('.sss-page').waitFor({ state: 'detached' });
    await page.waitForURL(/#\/home$/);
    await page.locator('[data-studios-section]').waitFor({ state: 'visible', timeout: 30000 });
    assert.equal(await page.locator('[data-sss-hidden]').count(), 0);

    // Leaving the studio page for another screen (header link), then going home: the home page is displayed.
    await page.locator('.sss-card[data-studio-id="disney"] .cardImageContainer').click();
    await page.locator('.sss-page .sss-item').first().waitFor({ state: 'visible', timeout: 30000 });
    await page.goto(BASE + '/web/index.html#/mypreferencesmenu');
    await page.locator('.sss-page').waitFor({ state: 'detached' });
    await page.goto(BASE + '/web/index.html#/home');
    await page.locator('[data-studios-section]').waitFor({ state: 'visible', timeout: 30000 });
    await page.context().close();
});

test('studio page on a TV (LG webOS): legacy layout, remote control', async () => {
    const context = await browser.newContext({
        viewport: { width: 1920, height: 1080 },
        deviceScaleFactor: 1,
        userAgent: 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Safari/537.36 WebAppManager'
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await login(page, ADMIN);
    assert.match(await page.evaluate(() => document.documentElement.className), /layout-tv/);

    // Cards of the home row: buttons of the TV layout, with the focus ring of the web client moved by the remote.
    const studioCard = page.locator('.sss-card[data-studio-id="disney"]');
    await studioCard.waitFor({ state: 'visible', timeout: 30000 });
    assert.equal(await studioCard.evaluate((e) => e.tagName), 'BUTTON');
    assert.match(await studioCard.getAttribute('class'), /\bshow-focus\b/);
    const waitForRing = async (id) => {
        try {
            await page.waitForFunction((focusedId) => [...document.querySelectorAll('.sss-card')].every((card) => {
                const style = getComputedStyle(card.querySelector('.cardScalable'));
                const visible = parseFloat(style.borderTopWidth) > 0 && !/^(transparent|rgba\(.*,\s*0\))$/.test(style.borderTopColor);
                return visible === (card.getAttribute('data-studio-id') === focusedId && document.activeElement === card);
            }), id, { timeout: 10000 });
        } catch (error) {
            throw new Error('focus ring on ' + id + ': ' + error.message);
        }
    };
    // On TV the web client focuses the home itself once all its sections are loaded (autoFocus of hometab), which can be
    // after the cards of the studios are displayed: wait for it, or it takes the focus back from the remote.
    await page.waitForFunction(() => {
        const active = document.activeElement;
        return !!active && active !== document.body && !!active.closest('.homePage');
    }, null, { timeout: 30000 });
    await studioCard.focus();
    await waitForRing('disney');
    await page.keyboard.press('ArrowRight');
    await waitForRing('pixar');
    await page.locator('[data-studios-section]').screenshot({ path: join(OUTPUT, 'home-tv-focus.png') });
    await page.keyboard.press('ArrowLeft');
    await waitForRing('disney');

    // OK on the Disney card.
    await page.keyboard.press('Enter');
    await page.waitForURL(/#\/home\?studiosSection=disney$/, { timeout: 30000 });
    const studioPage = page.locator('.sss-page');
    await studioPage.locator('.sss-item').first().waitFor({ state: 'visible', timeout: 30000 });

    const views = () => page.evaluate(() => [...document.querySelectorAll('.mainAnimatedPages > *')]
        .filter((e) => getComputedStyle(e).display !== 'none')
        .map((e) => e.id));
    // The web client shows and hides its views at the end of their transitions.
    const waitForViews = async (expected, step) => {
        let last;
        try {
            await waitUntil(async () => JSON.stringify(last = await views()) === JSON.stringify(expected), step, 10000, 200);
        } catch (error) {
            await page.screenshot({ path: join(OUTPUT, 'studio-page-tv-views.png') });
            throw new Error(error.message + ': ' + JSON.stringify(last) + ' ' + JSON.stringify(await page.evaluate(() => [location.hash,
                [...document.querySelectorAll('.mainAnimatedPages > *')].map((e) => e.id + ' ' + e.className)])));
        }
    };
    // Only the studio page is displayed (no home view under or over it), positioned as the views of the web client.
    await waitForViews(['studiosSectionPage'], 'studio page opened');
    assert.match(await studioPage.getAttribute('class'), /\bmainAnimatedPage\b/);
    const header = await page.locator('.skinHeader').boundingBox();
    const toolbar = await studioPage.locator('.sss-page-toolbar').boundingBox();
    assert.ok(toolbar.y >= header.y + header.height - 1, 'page under the header');
    // Back arrow of the page, with the focus style of the TV layout.
    const back = studioPage.locator('.sss-back');
    assert.ok(await back.isVisible(), 'back arrow displayed');
    assert.match(await back.getAttribute('class'), /\bshow-focus\b/);
    await page.screenshot({ path: join(OUTPUT, 'studio-page-tv-top.png') });

    // Cards of the TV layout, the first one has the focus of the remote.
    const first = studioPage.locator('.sss-item').first();
    assert.equal(await first.evaluate((e) => e.tagName), 'BUTTON');
    assert.match(await first.getAttribute('class'), /\bshow-focus\b/);
    await page.waitForFunction(() => document.activeElement === document.querySelector('.sss-page .sss-item'), null, { timeout: 10000 });
    assert.deepEqual(await studioPage.locator('.sss-page-section[data-type="Movie"] .cardText-first').allTextContents(), ['Frozen', 'Toy Story']);

    // Down: the series card, scrolled into view by the web client, the whole card visible.
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.activeElement && document.activeElement.getAttribute('data-type') === 'Series', null, { timeout: 10000 });
    await page.waitForFunction(() => {
        const rect = document.activeElement.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= window.innerHeight;
    }, null, { timeout: 10000 });
    await page.screenshot({ path: join(OUTPUT, 'studio-page-tv.png') });

    // OK: details of the series; back: the studio page; back: the home screen.
    await page.keyboard.press('Enter');
    await page.waitForURL(/#\/details\?id=/, { timeout: 30000 });
    await page.waitForFunction(() => !document.querySelector('.sss-page'), null, { timeout: 10000 });
    // Details displayed (Back pressed while the item opens: see the studio page test of the client script).
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.itemDetailPage:not(.hide) .itemName, .itemDetailPage:not(.hide) h1'))
        .some((e) => /Mandalorian/.test(e.textContent)), null, { timeout: 30000 });
    await page.goBack();
    await studioPage.locator('.sss-item').first().waitFor({ state: 'visible', timeout: 30000 }).catch(async (error) => {
        await page.screenshot({ path: join(OUTPUT, 'studio-page-tv-back.png') });
        const state = await page.evaluate(() => ({
            hash: location.hash,
            views: [...document.querySelectorAll('.mainAnimatedPages > *')].map((e) => e.id + ' ' + e.className + ' ' + getComputedStyle(e).display),
            body: document.querySelector('.sss-page .sss-page-body') && document.querySelector('.sss-page .sss-page-body').innerHTML.slice(0, 300)
        }));
        throw new Error(error.message + ' ' + JSON.stringify(state));
    });
    await waitForViews(['studiosSectionPage'], 'back to the studio page');
    // Back arrow of the page (OK on the remote): the home screen.
    await back.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(/#\/home$/, { timeout: 30000 });
    await page.locator('.homePage:not(.hide) [data-studios-section]').waitFor({ state: 'visible', timeout: 30000 });
    assert.equal(await page.locator('.sss-page').count(), 0);
    assert.equal(await page.locator('[data-sss-hidden]').count(), 0);
    await waitForViews(['indexPage'], 'back to the home page');
    assert.deepEqual(errors, []);
    await context.close();
});

test('settings page: studios are pre-filled, edited and saved', async () => {
    const page = await newPage();
    await login(page, ADMIN);
    await page.goto(BASE + '/web/index.html#/configurationpage?name=' + encodeURIComponent('Studios Section'));
    const rows = page.locator('#StudiosSectionConfigPage .sss-cfg-studio');
    await waitUntil(async () => (await rows.count()) === 20, 'default studios in the settings page', 60000, 500);
    await page.locator('#sssInjectionStatus[data-method="' + (SCENARIO === 'vanilla' ? 'IndexHtml' : 'FileTransformation') + '"]').waitFor({ timeout: 30000 });
    await page.screenshot({ path: join(OUTPUT, 'settings.png'), fullPage: false });

    // No stylesheet: the classes of the dashboard pages of jellyfin-web, its fields upgraded by the web client.
    assert.equal(await page.locator('#StudiosSectionConfigPage style').count(), 0);
    assert.deepEqual(await classesWithoutJellyfinWebStyle(page, '#StudiosSectionConfigPage',
        ['type-interior', 'pluginConfigurationPage', 'content-primary', 'checkboxContainer-withDescription', 'inputLabel-float', 'business', 'arrow_upward', 'arrow_downward', 'delete']), []);
    const firstStudio = rows.first();
    assert.equal(await firstStudio.locator('label.inputLabel').first().textContent(), 'Name');
    assert.equal(await firstStudio.locator('input.emby-input').count(), 5, 'fields upgraded by emby-input');
    assert.ok(await firstStudio.locator('.sss-cfg-up').isDisabled());
    await firstStudio.screenshot({ path: join(OUTPUT, 'settings-studio.png') });

    // Rename the section, remove "Disney", add a studio.
    await page.locator('#SectionTitle').fill('Mes studios');
    await rows.filter({ has: page.locator('.sss-cfg-name[value="Disney"]') }).locator('.sss-cfg-remove').click();
    await page.locator('#sssAddStudio').click();
    const added = rows.last();
    await added.locator('.sss-cfg-name').fill('Indie');
    await added.locator('.sss-cfg-patterns').fill('Some Indie Studio;Other Indie');
    // A logo that cannot be loaded: the name of the studio is displayed instead.
    await added.locator('.sss-cfg-logo').fill(BASE + '/StudiosSection/missing-logo.png');
    await added.locator('.sss-cfg-preview-button').click();
    await waitUntil(async () => /Some Indie Studio/.test(await added.locator('.sss-cfg-preview').textContent()), 'pattern preview', 30000, 300);
    await page.locator('#StudiosSectionConfigForm .button-submit').click();

    const configuration = await waitUntil(async () => {
        const value = await api('/Plugins/' + PLUGIN_ID + '/Configuration', { token: admin.token });
        return value.SectionTitle === 'Mes studios' ? value : null;
    }, 'configuration saved', 30000, 500);
    assert.equal(configuration.Studios.length, 20);
    assert.ok(!configuration.Studios.some((s) => s.Id === 'disney'));
    assert.deepEqual(configuration.Studios[19], { Id: 'indie', Name: 'Indie', Patterns: 'Some Indie Studio;Other Indie', LogoUrl: BASE + '/StudiosSection/missing-logo.png', Color: '', Enabled: true });

    // Persisted on disk (XML) and used by the home screen.
    if (CONTAINER) {
        const xml = containerExec('cat', '/config/plugins/configurations/Jellyfin.Plugin.StudiosSection.xml');
        assert.match(xml, /<SectionTitle>Mes studios<\/SectionTitle>/);
        assert.match(xml, /<Patterns>Some Indie Studio;Other Indie<\/Patterns>/);
    }
    await page.goto(BASE + '/web/index.html#/home');
    await page.reload();
    const section = page.locator('[data-studios-section]');
    await section.waitFor({ state: 'visible', timeout: 60000 });
    assert.equal(await section.locator('.sectionTitle').textContent(), 'Mes studios');
    const titles = await section.locator('.sss-card').evaluateAll((cards) => cards.map((card) => card.getAttribute('data-studio-name')));
    assert.ok(!titles.includes('Disney'));
    assert.equal(titles[titles.length - 1], 'Indie');
    const indie = section.locator('.sss-card[data-studio-id="indie"] .cardImageContainer');
    await indie.locator('.cardDefaultText').waitFor({ state: 'attached', timeout: 15000 });
    assert.equal(await indie.locator('.cardImage').count(), 0, 'broken logo removed');
    assert.equal(await indie.locator('.cardDefaultText').textContent(), 'Indie');
    await indie.scrollIntoViewIfNeeded();
    const indieContent = (await cardContents(section)).find((entry) => entry.name === 'Indie');
    assert.deepEqual(indieContent, defaultTextOf('Indie'), 'name displayed instead of the broken logo');

    // Reload of the settings page: the saved values are displayed.
    await page.goto(BASE + '/web/index.html#/configurationpage?name=' + encodeURIComponent('Studios Section'));
    await waitUntil(async () => (await rows.count()) === 20 && (await page.locator('#SectionTitle').inputValue()) === 'Mes studios', 'saved settings displayed', 60000, 500);
    await page.context().close();
});
