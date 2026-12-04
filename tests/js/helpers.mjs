import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const webDir = join(root, 'Jellyfin.Plugin.StudiosSection', 'Web');

/** The client script as served by /StudiosSection/ClientScript (stylesheet inlined like ClientAssets.InlineCss). */
export function clientScript() {
    const js = readFileSync(join(webDir, 'studios-section.js'), 'utf8');
    const css = readFileSync(join(webDir, 'studios-section.css'), 'utf8');
    return js.replace('"__STUDIOS_SECTION_CSS__"', JSON.stringify(css));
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

export function createHomeDom({ hash = '#/home', sections, lang = 'en' } = {}) {
    const html = homeHtml(sections).replace('lang="en"', 'lang="' + lang + '"');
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
