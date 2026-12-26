import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const webDir = join(root, 'Jellyfin.Plugin.StudiosSection', 'Web');

/** The client script as served by /StudiosSection/ClientScript. */
export function clientScript() {
    return readFileSync(join(webDir, 'studios-section.js'), 'utf8');
}

export function configPageHtml() {
    return readFileSync(join(root, 'Jellyfin.Plugin.StudiosSection', 'Configuration', 'configPage.html'), 'utf8');
}

/** Markup of the home screen of jellyfin-web (home.html). */
export function homeHtml(sections = '<div class="verticalSection section0">My media</div><div class="verticalSection section1">Continue watching</div>') {
    return '<!DOCTYPE html><html lang="en"><head></head><body dir="ltr">'
        + '<div class="skinHeader"></div>'
        + '<div class="mainAnimatedPages">'
        + '<div id="indexPage" data-role="page" class="page homePage libraryPage allLibraryPage backdropPage pageWithAbsoluteTabs withTabs">'
        + '<div class="tabContent pageTabContent" id="homeTab" data-index="0"><div class="sections">' + sections + '</div></div>'
        + '<div class="tabContent pageTabContent hide" id="favoritesTab" data-index="1"><div class="sections"></div></div>'
        + '</div>'
        + '</div>'
        + '</body></html>';
}

/**
 * Classes of jellyfin-web used by the plugin (cards, rows, sections, pages, select, indicators, list views, layout
 * utilities). The plugin has no stylesheet: its markup only uses these classes, plus "sss-..." classes that only mark
 * elements for the script (no style).
 */
export const JELLYFIN_WEB_CLASSES = new Set([
    // Home rows (homesections, emby-scroller, emby-scrollbuttons).
    'verticalSection', 'emby-scroller-container', 'sectionTitleContainer', 'sectionTitleContainer-cards', 'sectionTitle',
    'sectionTitle-cards', 'sectionTitleTextButton', 'sectionTitleButton', 'emby-scrollbuttons', 'emby-scrollbuttons-button',
    'emby-scroller', 'scrollX', 'hiddenScrollX', 'smoothScrollX', 'padded-top-focusscale', 'padded-bottom-focusscale',
    'itemsContainer', 'scrollSlider', 'focuscontainer-x', 'vertical-wrap',
    // Cards (cardBuilder, indicators).
    'card', 'overflowBackdropCard', 'portraitCard', 'card-hoverable', 'card-withuserdata', 'show-focus', 'itemAction',
    'cardBox', 'cardBox-bottompadded', 'cardScalable', 'cardPadder', 'cardPadder-overflowBackdrop', 'cardPadder-portrait',
    'cardImageContainer', 'cardContent', 'cardImage', 'coveredImage', 'coveredImage-contain', 'cardOverlayContainer',
    'cardImageIcon', 'cardDefaultText', 'cardText', 'cardTextCentered', 'cardText-first', 'cardText-secondary',
    'textActionButton', 'cardIndicators', 'indicator', 'countIndicator', 'playedIndicator', 'indicatorIcon',
    'defaultCardBackground', 'defaultCardBackground1', 'defaultCardBackground2', 'defaultCardBackground3',
    'defaultCardBackground4', 'defaultCardBackground5',
    // Pages, list views, select, buttons, messages.
    'page', 'libraryPage', 'mainAnimatedPage', 'padded-left', 'padded-right', 'padded-top', 'padded-bottom-page',
    'listItemImage', 'listItemImage-channel', 'listItemBody', 'selectContainer', 'selectContainer-inline', 'selectLabel',
    'emby-select', 'emby-select-withcolor', 'selectArrowContainer', 'selectArrow', 'paper-icon-button-light', 'autoSize',
    'noItemsMessage', 'centerMessage', 'material-icons', 'arrow_back', 'chevron_left', 'chevron_right',
    'keyboard_arrow_down', 'movie', 'tv', 'check',
    // Layout utilities (flexstyles, index.html).
    'flex', 'flex-grow', 'flex-shrink-zero', 'flex-wrap-wrap', 'align-items-center', 'hide', 'hide-desktop',
    'hide-mobile', 'hide-tv'
]);

/**
 * Checks that the markup of the plugin only uses the classes of jellyfin-web ("sss-..." classes only mark elements for
 * the script) and that its inline styles are only data (images and colors of the studios and items).
 */
export function assertJellyfinWebMarkup(root, allowedStyles = ['background-image', 'background-color']) {
    const elements = [root, ...root.querySelectorAll('*')];
    for (const element of elements) {
        for (const name of element.classList) {
            assert.ok(JELLYFIN_WEB_CLASSES.has(name) || name.startsWith('sss-'), 'class of jellyfin-web: ' + name);
        }
        // The arrow of the selects of jellyfin-web has an inline style (emby-select).
        if (element.parentElement && element.parentElement.classList.contains('selectArrowContainer')) {
            continue;
        }
        for (let i = 0; i < element.style.length; i++) {
            assert.ok(allowedStyles.includes(element.style[i]), 'inline style: ' + element.style[i] + ' on ' + element.className);
        }
    }
}

export const SECTION = {
    Enabled: true,
    SectionTitle: 'Studios',
    SectionPosition: 0,
    ShowItemCounts: true,
    Studios: [
        { Id: 'disney', Name: 'Disney', MovieCount: 2, SeriesCount: 1, LogoUrl: null, ImageItemId: 'aaaa', ImageType: 'Thumb', ImageTag: 't1', Color: '#0b1f6b' },
        { Id: 'netflix', Name: 'Netflix', MovieCount: 0, SeriesCount: 3, LogoUrl: 'https://example.org/netflix.svg', ImageItemId: null, ImageType: null, ImageTag: null, Color: '#e50914' },
        { Id: 'a24', Name: 'A24', MovieCount: 1, SeriesCount: 0, LogoUrl: null, ImageItemId: null, ImageType: null, ImageTag: null, Color: null }
    ]
};

export const DISNEY_ITEMS = {
    Studio: SECTION.Studios[0],
    Movies: [
        { Id: 'm1', Name: 'Toy Story', SortName: 'toy story', Type: 'Movie', ProductionYear: 1995, PremiereDate: '1995-11-22T00:00:00Z', DateCreated: '2020-01-01T00:00:00Z', CommunityRating: 8.3, ImageTags: { Primary: 'p1' }, UserData: { Played: true } },
        { Id: 'm2', Name: 'Frozen', SortName: 'frozen', Type: 'Movie', ProductionYear: 2013, PremiereDate: '2013-11-27T00:00:00Z', DateCreated: '2024-01-01T00:00:00Z', CommunityRating: 7.4, ImageTags: {} }
    ],
    Series: [
        { Id: 's1', Name: 'The Mandalorian', SortName: 'mandalorian', Type: 'Series', ProductionYear: 2019, Status: 'Continuing', ImageTags: { Primary: 'p3' } }
    ]
};

/** Minimal ApiClient of jellyfin-web (apiclient.js). */
export function createApiClient(routes, userId = 'user-1') {
    const calls = [];
    const api = {
        calls,
        userId,
        getCurrentUserId() { return api.userId; },
        serverId() { return 'server-1'; },
        getUrl(path, query) {
            const search = query ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null)).toString() : '';
            return 'http://localhost/' + path + search;
        },
        getScaledImageUrl(id, options) {
            return api.getUrl('Items/' + id + '/Images/' + options.type, { tag: options.tag, maxHeight: options.maxHeight, maxWidth: options.maxWidth });
        },
        getJSON(url) {
            calls.push(url);
            const path = url.replace('http://localhost/', '').split('?')[0];
            const handler = routes[path];
            if (!handler) {
                return Promise.reject(new Error('404 ' + path));
            }
            return Promise.resolve(typeof handler === 'function' ? handler(api) : JSON.parse(JSON.stringify(handler)));
        }
    };
    return api;
}

const openWindows = [];

/** Closes every jsdom window (stops the timers of the client script). */
export function closeAll() {
    while (openWindows.length) {
        openWindows.pop().close();
    }
}

export function track(dom) {
    openWindows.push(dom.window);
    return dom;
}

/** Home screen; the web client sets the layout class ("layout-desktop", "layout-mobile" or "layout-tv") on <html>. */
export function createHomeDom({ hash = '#/home', sections, lang = 'en', layout = 'desktop' } = {}) {
    const html = homeHtml(sections).replace('lang="en"', 'lang="' + lang + '" class="layout-' + layout + '"');
    return track(new JSDOM(html, { url: 'http://localhost/web/index.html' + hash, runScripts: 'outside-only', pretendToBeVisual: true }));
}

export function loadClient(dom, apiClient) {
    dom.window.ApiClient = apiClient;
    dom.window.eval(clientScript());
}

export async function waitFor(predicate, message = 'condition', timeout = 3000) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
        const value = predicate();
        if (value) {
            return value;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('Timeout waiting for ' + message);
}

export function tick(ms = 50) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
