import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { SECTION, DISNEY_ITEMS, createApiClient, createHomeDom, loadClient, waitFor, tick, closeAll, assertJellyfinWebMarkup } from './helpers.mjs';

afterEach(closeAll);

/**
 * True when the plugin hides a view: with the classes of jellyfin-web "hide-desktop hide-mobile hide-tv" (hidden in every
 * layout), never with the "hide" class of its router.
 */
function hiddenByPlugin(element) {
    const classes = ['hide-desktop', 'hide-mobile', 'hide-tv'].filter((name) => element.classList.contains(name)).length;
    const marked = element.hasAttribute('data-sss-hidden');
    assert.ok((classes === 0 && !marked) || (classes === 3 && marked), 'hidden by the plugin: ' + element.className);
    return marked;
}

function routes(section = SECTION, items = { disney: DISNEY_ITEMS }) {
    const result = { 'StudiosSection/Studios': section };
    for (const [id, value] of Object.entries(items)) {
        result['StudiosSection/Studios/' + id + '/Items'] = value;
    }
    return result;
}

function sectionsContainer(dom) {
    return dom.window.document.querySelector('#homeTab .sections');
}

function childrenClasses(container) {
    return Array.from(container.children).map((c) => c.hasAttribute('data-studios-section') ? 'STUDIOS' : c.className.replace('verticalSection ', ''));
}

/** Visual order of a flex container ordered with the CSS order property (what the browser displays). */
function visualOrder(container) {
    return Array.from(container.children)
        .map((element, index) => ({ element, index, order: parseInt(element.style.order || '0', 10) }))
        .sort((a, b) => (a.order - b.order) || (a.index - b.index))
        .filter((x) => x.element.id !== 'hssLoadingIndicator')
        .map((x) => x.element.hasAttribute('data-studios-section') ? 'STUDIOS' : x.element.className.replace('verticalSection ', ''));
}

test('vanilla home screen: the section is inserted first with a card per studio', async () => {
    const dom = createHomeDom();
    const api = createApiClient(routes());
    loadClient(dom, api);
    const document = dom.window.document;

    const section = await waitFor(() => document.querySelector('[data-studios-section]'), 'section');
    assert.deepEqual(childrenClasses(sectionsContainer(dom)), ['STUDIOS', 'section0', 'section1']);
    assert.equal(section.querySelector('.sectionTitle').textContent, 'Studios');
    // Title as in the "Latest" rows of the home screen (same space around the title).
    assert.ok(section.querySelector(':scope > .sectionTitleContainer.sectionTitleContainer-cards.padded-left > a.sectionTitleTextButton:not([href]) > h2.sectionTitle.sectionTitle-cards'));

    const cards = section.querySelectorAll('div.sss-card[data-studio-id]');
    assert.equal(cards.length, 3);
    const links = [...cards].map((card) => card.querySelector('a.cardImageContainer'));
    assert.equal(links[0].getAttribute('href'), '#/home?studiosSection=disney');
    // Only the logo (or the name without logo): no text below the cards, name and counts in the tooltip.
    assert.equal(section.querySelectorAll('.cardFooter, .cardText-first, .cardText-secondary').length, 0);
    assert.deepEqual(links.map((a) => a.getAttribute('title')), ['Disney (2 movies · 1 series)', 'Netflix (3 series)', 'A24 (1 movie)']);
    assert.deepEqual(links.map((a) => a.getAttribute('aria-label')), links.map((a) => a.getAttribute('title')));

    // Row and cards built like the home sections of jellyfin-web (same classes, so same size as the other rows).
    assert.ok(section.classList.contains('verticalSection') && section.classList.contains('emby-scroller-container'));
    assert.equal(section.querySelectorAll('[is]').length, 0, 'no custom element of the web client');
    const scroller = section.querySelector('.sss-scroller');
    for (const name of ['emby-scroller', 'scrollX', 'hiddenScrollX', 'padded-top-focusscale', 'padded-bottom-focusscale']) {
        assert.ok(scroller.classList.contains(name), name);
    }
    assert.equal(scroller.children.length, 1);
    const buttons = section.querySelectorAll(':scope > .emby-scrollbuttons > .emby-scrollbuttons-button.paper-icon-button-light');
    assert.deepEqual([...buttons].map((b) => b.getAttribute('data-direction') + ':' + b.firstElementChild.className), ['left:material-icons chevron_left', 'right:material-icons chevron_right']);
    assert.equal(section.querySelector('.emby-scrollbuttons').nextElementSibling, scroller);
    const slider = scroller.firstElementChild;
    assert.deepEqual([...slider.classList], ['itemsContainer', 'scrollSlider', 'focuscontainer-x']);
    assert.deepEqual([...slider.children], [...cards]);
    // API of emby-itemscontainer called by the home screen of the web client when it is hidden / shown again.
    assert.equal(slider.pause(), undefined);
    await slider.resume({ refresh: true });
    for (const card of cards) {
        assert.deepEqual([...card.classList], ['card', 'overflowBackdropCard', 'card-hoverable', 'sss-card']);
        // Overlay of the cards of the web client: displayed on hover and on keyboard focus (card-hoverable).
        assert.ok(card.querySelector(':scope > .cardBox.cardBox-bottompadded > .cardScalable > .cardPadder.cardPadder-overflowBackdrop + a.cardImageContainer.cardContent + .cardOverlayContainer'));
        assert.equal(card.querySelector('.cardBox').children.length, 1);
    }

    // Logo of the Jellyfin studio item (Thumb: covers the card) / custom logo (contained) / default background.
    const thumb = cards[0].querySelector('.cardImage');
    assert.match(thumb.getAttribute('data-sss-logo'), /Items\/aaaa\/Images\/Thumb\?tag=t1/);
    assert.match(thumb.style.backgroundImage, /Items\/aaaa\/Images\/Thumb\?tag=t1/);
    assert.ok(thumb.classList.contains('coveredImage') && !thumb.classList.contains('coveredImage-contain'));
    const custom = cards[1].querySelector('.cardImage');
    assert.equal(custom.getAttribute('data-sss-logo'), 'https://example.org/netflix.svg');
    assert.ok(custom.classList.contains('coveredImage-contain'));
    assert.equal(cards[2].querySelector('.cardImage'), null);
    assert.equal(cards[2].querySelector('.cardImageContainer > .cardDefaultText').textContent, 'A24');
    assert.match(cards[2].querySelector('.cardImageContainer').className, /defaultCardBackground defaultCardBackground[1-5]/);
    assert.equal(cards[0].querySelector('.cardImageContainer').style.backgroundColor, 'rgb(11, 31, 107)');

    // No stylesheet: only the classes of jellyfin-web, and the images and colors of the studios as inline styles.
    assert.equal(document.querySelectorAll('style, link[rel="stylesheet"]').length, 0);
    assertJellyfinWebMarkup(section);
});

test('mobile layout and touch screens: no scroll buttons nor hover overlay, as the rows of the web client', async () => {
    const dom = createHomeDom({ layout: 'mobile' });
    loadClient(dom, createApiClient(routes()));
    const section = await waitFor(() => dom.window.document.querySelector('[data-studios-section]'), 'section');
    assert.equal(section.querySelectorAll('.emby-scrollbuttons').length, 0);
    assert.equal(section.querySelectorAll('.card-hoverable, .cardOverlayContainer').length, 0);
    assert.ok(section.querySelector('.sectionTitleContainer > a.sectionTitleTextButton:not([href]) > h2.sectionTitle'));
    assertJellyfinWebMarkup(section);

    // Desktop layout without a mouse (hasFinePointer of jellyfin-web): no scroll buttons.
    const touch = createHomeDom();
    touch.window.matchMedia = (query) => ({ matches: query !== '(pointer: fine)', media: query });
    loadClient(touch, createApiClient(routes()));
    const touchSection = await waitFor(() => touch.window.document.querySelector('[data-studios-section]'), 'section');
    assert.equal(touchSection.querySelectorAll('.emby-scrollbuttons').length, 0);
});

test('a card logo that cannot be loaded is replaced by the default card of the web client', async () => {
    const dom = createHomeDom();
    const probes = [];
    dom.window.Image = class {
        constructor() {
            probes.push(this);
        }
    };
    loadClient(dom, createApiClient(routes()));
    const section = await waitFor(() => dom.window.document.querySelector('[data-studios-section]'), 'section');
    assert.deepEqual(probes.map((p) => p.src), [section.querySelectorAll('.cardImage')[0].getAttribute('data-sss-logo'), 'https://example.org/netflix.svg']);

    probes[1].onerror();
    const netflix = section.querySelector('.sss-card[data-studio-id="netflix"] .cardImageContainer');
    assert.equal(netflix.querySelector('.cardImage'), null);
    assert.equal(netflix.querySelector('.cardDefaultText').textContent, 'Netflix');
    assert.match(netflix.className, /defaultCardBackground[1-5]/);
    assert.ok(section.querySelector('.sss-card[data-studio-id="disney"] .cardImage'));
});

test('scroll buttons: hidden without overflow, scroll by the visible cards, disabled at the ends', async () => {
    const dom = createHomeDom();
    loadClient(dom, createApiClient(routes()));
    const section = await waitFor(() => dom.window.document.querySelector('[data-studios-section]'), 'section');
    const scroller = section.querySelector('.sss-scroller');
    const [previous, next] = section.querySelectorAll('.sss-scroll-button');
    // jsdom has no layout: everything fits, the buttons are hidden.
    assert.ok(previous.classList.contains('hide') && next.classList.contains('hide'));

    // 1000px row, 300px cards, 2400px of content.
    Object.defineProperty(scroller, 'clientWidth', { value: 1000 });
    Object.defineProperty(scroller, 'scrollWidth', { value: 2400 });
    for (const card of section.querySelectorAll('.sss-card')) {
        Object.defineProperty(card, 'offsetWidth', { value: 300 });
    }
    const scrolled = [];
    scroller.scrollBy = (options) => {
        scrolled.push(options.left);
        scroller.scrollLeft += options.left;
        scroller.dispatchEvent(new dom.window.Event('scroll'));
    };
    scroller.dispatchEvent(new dom.window.Event('scroll'));
    assert.ok(!previous.classList.contains('hide') && !next.classList.contains('hide'));
    assert.equal(previous.disabled, true);
    assert.equal(next.disabled, false);

    next.querySelector('.material-icons').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    assert.deepEqual(scrolled, [900]);
    assert.equal(previous.disabled, false);
    next.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    assert.equal(scroller.scrollLeft, 1800);
    assert.equal(next.disabled, true);
    next.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    assert.deepEqual(scrolled, [900, 900], 'disabled button');
    previous.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    assert.deepEqual(scrolled, [900, 900, -900]);
});

test('the data fetched again after a while does not reload the section when nothing changed', async () => {
    const dom = createHomeDom();
    const window = dom.window;
    let now = Date.now();
    window.Date.now = () => now;
    let section = JSON.parse(JSON.stringify(SECTION));
    const api = createApiClient({ 'StudiosSection/Studios': () => JSON.parse(JSON.stringify(section)) });
    loadClient(dom, api);
    const container = sectionsContainer(dom);
    const element = await waitFor(() => container.querySelector('[data-studios-section]'), 'section');
    const logo = element.querySelector('.cardImage');
    const scroller = element.querySelector('.sss-scroller');
    scroller.scrollLeft = 300;
    const requests = () => api.calls.filter((c) => c.includes('StudiosSection/Studios')).length;
    const refetch = async (count) => {
        now += 61 * 1000;
        window.document.body.appendChild(window.document.createElement('div'));
        await waitFor(() => requests() === count, 'request ' + count);
        await tick(100);
    };

    // Same data: the very same section, logos and scroll position.
    await refetch(2);
    assert.equal(container.querySelector('[data-studios-section]'), element);
    assert.equal(element.querySelector('.cardImage'), logo);
    assert.equal(scroller.scrollLeft, 300);

    // New counts: tooltips updated in place.
    section.Studios[0].MovieCount = 5;
    await refetch(3);
    assert.equal(container.querySelector('[data-studios-section]'), element);
    assert.equal(element.querySelector('.cardImage'), logo);
    assert.equal(element.querySelector('.cardImageContainer').getAttribute('title'), 'Disney (5 movies · 1 series)');
    assert.equal(element.querySelector('.cardImageContainer').getAttribute('aria-label'), 'Disney (5 movies · 1 series)');

    // What the cards display changed (new logo): the section is rebuilt, at the same place and scroll position.
    section.Studios[1].LogoUrl = 'https://example.org/netflix-new.svg';
    await refetch(4);
    const rebuilt = container.querySelector('[data-studios-section]');
    assert.notEqual(rebuilt, element);
    assert.equal(container.querySelectorAll('[data-studios-section]').length, 1);
    assert.equal(rebuilt.querySelectorAll('.cardImage')[1].getAttribute('data-sss-logo'), 'https://example.org/netflix-new.svg');
    assert.equal(rebuilt.querySelector('.sss-scroller').scrollLeft, 300);
});

test('the section position comes from the settings', async () => {
    for (const [position, expected] of [[1, ['section0', 'STUDIOS', 'section1']], [-1, ['section0', 'section1', 'STUDIOS']], [99, ['section0', 'section1', 'STUDIOS']]]) {
        const dom = createHomeDom();
        loadClient(dom, createApiClient(routes({ ...SECTION, SectionPosition: position })));
        await waitFor(() => dom.window.document.querySelector('[data-studios-section]'), 'section');
        await tick();
        assert.deepEqual(childrenClasses(sectionsContainer(dom)), expected, 'position ' + position);
    }
});

test('vanilla re-render of the home screen: the section is inserted again, only once', async () => {
    const dom = createHomeDom();
    const api = createApiClient(routes());
    loadClient(dom, api);
    const container = sectionsContainer(dom);
    await waitFor(() => container.querySelector('[data-studios-section]'), 'section');

    // jellyfin-web replaces the content of the container each time the home screen is shown.
    container.innerHTML = '<div class="verticalSection section0">A</div><div class="verticalSection section1">B</div><div class="verticalSection section2">C</div>';
    await waitFor(() => container.querySelector('[data-studios-section]'), 'section re-inserted');
    await tick();
    assert.deepEqual(childrenClasses(container), ['STUDIOS', 'section0', 'section1', 'section2']);
    assert.equal(dom.window.document.querySelectorAll('[data-studios-section]').length, 1);
    // The data is cached: a single request.
    assert.equal(api.calls.filter((c) => c.includes('StudiosSection/Studios')).length, 1);
});

test('Home Screen Sections: the section is ordered with the CSS order property', async () => {
    const dom = createHomeDom({ sections: '' });
    const api = createApiClient(routes());
    loadClient(dom, api);
    const container = sectionsContainer(dom);
    await tick(100);

    // What Home Screen Sections renders: hidden container while loading, spinner, sections with an order.
    container.classList.add('hide', 'homeSectionsContainer');
    container.innerHTML = '<div id="hssLoadingIndicator" class="verticalSection" style="order: 2147000000;"></div>'
        + '<div data-page="1" style="order:0;" class="verticalSection MyMedia section0"></div>'
        + '<div data-page="1" style="order:3;" class="verticalSection NextUp section1"></div>'
        + '<div data-page="1" style="order:1;" class="verticalSection ContinueWatching section2"></div>';
    const section = await waitFor(() => container.querySelector('[data-studios-section]'), 'section in HSS container');
    container.classList.remove('hide');
    await tick();
    assert.deepEqual(visualOrder(container), ['STUDIOS', 'MyMedia section0', 'ContinueWatching section2', 'NextUp section1']);
    assert.equal(section.style.order, '0');
});

test('Home Screen Sections: position 1 and last position, with infinite scroll pages', async () => {
    const dom = createHomeDom({ sections: '' });
    loadClient(dom, createApiClient(routes({ ...SECTION, SectionPosition: 1 })));
    const container = sectionsContainer(dom);
    container.classList.add('homeSectionsContainer');
    container.innerHTML = '<div id="hssLoadingIndicator" style="order: 2147000000;"></div>'
        + '<div style="order:2;" class="verticalSection B"></div>'
        + '<div style="order:1;" class="verticalSection A"></div>';
    await waitFor(() => container.querySelector('[data-studios-section]'), 'section');
    await tick();
    assert.deepEqual(visualOrder(container), ['A', 'STUDIOS', 'B']);

    const dom2 = createHomeDom({ sections: '' });
    loadClient(dom2, createApiClient(routes({ ...SECTION, SectionPosition: -1 })));
    const container2 = sectionsContainer(dom2);
    container2.innerHTML = '<div id="hssLoadingIndicator" style="order: 2147000000;"></div>'
        + '<div style="order:0;" class="verticalSection A"></div>'
        + '<div style="order:1;" class="verticalSection B"></div>';
    await waitFor(() => container2.querySelector('[data-studios-section]'), 'section');
    await tick();
    assert.deepEqual(visualOrder(container2), ['A', 'B', 'STUDIOS']);

    // Page 2 of the infinite scroll is appended with bigger orders: the section stays last.
    container2.insertAdjacentHTML('beforeend', '<div data-page="2" style="order:1000;" class="verticalSection C"></div>');
    await tick(100);
    assert.deepEqual(visualOrder(container2), ['A', 'B', 'C', 'STUDIOS']);
    const studios = container2.querySelector('[data-studios-section]');
    assert.ok(parseInt(studios.style.order, 10) < 2147000000, 'above the loading spinner');
});

test('placeSection is idempotent (no mutation when already placed)', async () => {
    const dom = createHomeDom();
    loadClient(dom, createApiClient(routes()));
    const container = sectionsContainer(dom);
    const section = await waitFor(() => container.querySelector('[data-studios-section]'), 'section');
    let mutations = 0;
    const observer = new dom.window.MutationObserver((records) => { mutations += records.length; });
    observer.observe(container, { childList: true, attributes: true, subtree: false });
    const { placeSection } = dom.window.StudiosSection._internals;
    placeSection(container, section, 0);
    placeSection(container, section, 0);
    await tick();
    assert.equal(mutations, 0);
});

test('the hidden favorites tab and hidden pages are never used', async () => {
    const dom = createHomeDom();
    const document = dom.window.document;
    // The user navigated away: the home page is hidden (data-dom-cache).
    document.querySelector('#indexPage').classList.add('hide');
    loadClient(dom, createApiClient(routes()));
    await tick(150);
    assert.equal(document.querySelector('[data-studios-section]'), null);

    document.querySelector('#indexPage').classList.remove('hide');
    await waitFor(() => document.querySelector('#homeTab [data-studios-section]'), 'section after coming back');
    assert.equal(document.querySelector('#favoritesTab [data-studios-section]'), null);
});

test('disabled section or no studio: nothing is displayed', async () => {
    for (const section of [{ ...SECTION, Enabled: false }, { ...SECTION, Studios: [] }]) {
        const dom = createHomeDom();
        const api = createApiClient(routes(section));
        loadClient(dom, api);
        await waitFor(() => api.calls.length > 0, 'request');
        await tick(100);
        assert.equal(dom.window.document.querySelector('[data-studios-section]'), null);
    }
});

test('API failure: the home screen is left untouched', async () => {
    const dom = createHomeDom();
    const api = createApiClient({});
    dom.window.console.warn = () => {};
    loadClient(dom, api);
    const warnings = [];
    dom.window.console.warn = (...args) => warnings.push(args);
    await waitFor(() => api.calls.length > 0, 'request');
    for (let i = 0; i < 10; i++) {
        dom.window.document.body.appendChild(dom.window.document.createElement('div'));
        await tick(20);
    }
    assert.equal(dom.window.document.querySelector('[data-studios-section]'), null);
    assert.deepEqual(childrenClasses(sectionsContainer(dom)), ['section0', 'section1']);
    // No request storm: a single attempt, the next one after a delay.
    assert.equal(api.calls.length, 1);
});

test('no logged-in user: nothing happens until login', async () => {
    const dom = createHomeDom();
    const api = createApiClient(routes(), null);
    loadClient(dom, api);
    await tick(150);
    assert.equal(api.calls.length, 0);
    api.userId = 'user-1';
    dom.window.document.body.appendChild(dom.window.document.createElement('div'));
    await waitFor(() => dom.window.document.querySelector('[data-studios-section]'), 'section after login');
});

test('another user logs in: the studios are loaded again', async () => {
    const dom = createHomeDom();
    const api = createApiClient({
        'StudiosSection/Studios': (client) => client.userId === 'user-1' ? SECTION : { ...SECTION, Studios: [SECTION.Studios[2]] }
    });
    loadClient(dom, api);
    await waitFor(() => dom.window.document.querySelectorAll('div.sss-card[data-studio-id]').length === 3, '3 cards');
    api.userId = 'user-2';
    dom.window.document.body.appendChild(dom.window.document.createElement('div'));
    await waitFor(() => dom.window.document.querySelectorAll('div.sss-card[data-studio-id]').length === 1, '1 card for user 2');
});

test('the script can be loaded twice (File Transformation + index.html): a single section', async () => {
    const dom = createHomeDom();
    loadClient(dom, createApiClient(routes()));
    loadClient(dom, createApiClient(routes()));
    await waitFor(() => dom.window.document.querySelector('[data-studios-section]'), 'section');
    await tick(100);
    assert.equal(dom.window.document.querySelectorAll('[data-studios-section]').length, 1);
});

test('studio names and URLs are escaped', async () => {
    const evil = {
        ...SECTION,
        SectionTitle: '<b>Title</b>',
        Studios: [{ Id: 'x"><script>', Name: '<img src=x onerror="window.pwned=1">', MovieCount: 1, SeriesCount: 0, LogoUrl: 'javascript:alert(1)', Color: 'red;background:url(http://evil)' }]
    };
    const dom = createHomeDom();
    loadClient(dom, createApiClient(routes(evil)));
    const section = await waitFor(() => dom.window.document.querySelector('[data-studios-section]'), 'section');
    await tick(50);
    assert.equal(dom.window.pwned, undefined);
    assert.equal(section.querySelector('.sectionTitle').textContent, '<b>Title</b>');
    assert.equal(section.querySelectorAll('img').length, 0);
    assert.equal(section.querySelector('.cardDefaultText').textContent, '<img src=x onerror="window.pwned=1">');
    assert.equal(section.querySelector('.cardImageContainer').getAttribute('title'), '<img src=x onerror="window.pwned=1"> (1 movie)');
    assert.equal(section.querySelector('div.sss-card[data-studio-id] a.cardImageContainer').getAttribute('href'), '#/home?studiosSection=x%22%3E%3Cscript%3E');
    assert.equal(section.querySelector('.cardImageContainer').getAttribute('style'), null);
});

test('without the counts setting, the tooltip of the cards is the studio name', async () => {
    const dom = createHomeDom();
    loadClient(dom, createApiClient(routes({ ...SECTION, ShowItemCounts: false })));
    const section = await waitFor(() => dom.window.document.querySelector('[data-studios-section]'), 'section');
    const titles = [...section.querySelectorAll('.cardImageContainer')].map((a) => a.getAttribute('title'));
    assert.deepEqual(titles, ['Disney', 'Netflix', 'A24']);
});

test('french translations', async () => {
    const dom = createHomeDom({ lang: 'fr' });
    loadClient(dom, createApiClient(routes({ ...SECTION, SectionTitle: '' })));
    const section = await waitFor(() => dom.window.document.querySelector('[data-studios-section]'), 'section');
    assert.equal(section.querySelector('.sectionTitle').textContent, 'Studios');
    const titles = [...section.querySelectorAll('.cardImageContainer')].map((a) => a.getAttribute('title'));
    assert.deepEqual(titles.slice(0, 2), ['Disney (2 films · 1 série)', 'Netflix (3 séries)']);
});

test('parseRoute recognizes the studio page', async () => {
    const dom = createHomeDom();
    loadClient(dom, createApiClient(routes()));
    const { parseRoute } = dom.window.StudiosSection._internals;
    assert.deepEqual({ ...parseRoute('#/home') }, { studioId: null });
    assert.deepEqual({ ...parseRoute('#/home.html') }, { studioId: null });
    assert.deepEqual({ ...parseRoute('#!/home?tab=0') }, { studioId: null });
    assert.deepEqual({ ...parseRoute('#/home?studiosSection=warner-bros') }, { studioId: 'warner-bros' });
    assert.deepEqual({ ...parseRoute('#/home?tab=0&studiosSection=a%20b') }, { studioId: 'a b' });
    assert.equal(parseRoute('#/details?id=1'), null);
    assert.equal(parseRoute('#/homevideos'), null);
    assert.equal(parseRoute(''), null);
});

test('studio page: movies and series are displayed separately, as a library page of jellyfin-web', async () => {
    const dom = createHomeDom();
    const api = createApiClient(routes());
    loadClient(dom, api);
    const document = dom.window.document;
    await waitFor(() => document.querySelector('[data-studios-section]'), 'section');

    // Click on the Disney card = navigation to its href.
    dom.window.location.hash = document.querySelector('div.sss-card[data-studio-id="disney"] a.cardImageContainer').getAttribute('href');
    const page = await waitFor(() => document.querySelector('.sss-page .sss-page-section'), 'studio page') && document.querySelector('.sss-page');

    // A page of the web client, in place of the home page (hidden while the studio page is open).
    assert.deepEqual([...page.classList], ['page', 'libraryPage', 'sss-page']);
    assert.ok(!document.querySelector('.sss-page a.cardImageContainer').closest('button'));
    const home = document.getElementById('indexPage');
    assert.equal(page.parentNode, home.parentNode);
    assert.equal(page.previousSibling, home);
    assert.ok(hiddenByPlugin(home));

    // Logo, name and count of the studio as a list item of jellyfin-web, with its count indicator.
    const brand = page.querySelector('.sss-page-brand');
    assert.ok(brand.classList.contains('flex') && brand.classList.contains('flex-grow'));
    const logo = brand.querySelector(':scope > .listItemImage.listItemImage-channel');
    assert.match(logo.style.backgroundImage, /Items\/aaaa\/Images\/Thumb\?tag=t1/);
    assert.equal(logo.style.backgroundColor, 'rgb(11, 31, 107)');
    assert.equal(brand.querySelector(':scope > .listItemBody h1.sectionTitle').textContent, 'Disney');
    const count = brand.querySelector('.listItemBody .countIndicator.indicator.sectionTitleButton');
    assert.equal(count.textContent, '3');
    assert.ok(page.querySelector('.sss-back.paper-icon-button-light.flex-shrink-zero'));
    assert.ok(api.calls.some((c) => c.endsWith('StudiosSection/Studios/disney/Items')));

    // Sort select of jellyfin-web (emby-select).
    const select = page.querySelector('.selectContainer.selectContainer-inline > select.emby-select-withcolor.emby-select.sss-sort-select');
    assert.ok(select);
    assert.ok(page.querySelector('.selectContainer .selectArrowContainer .selectArrow'));

    // One section per type, as the rows of the home screen, with a grid of cards as the library pages.
    const sections = page.querySelectorAll('.verticalSection.sss-page-section');
    assert.equal(sections.length, 2);
    assert.deepEqual([...sections].map((s) => s.getAttribute('data-type')), ['Movie', 'Series']);
    assert.deepEqual([...sections].map((s) => s.querySelector('.sectionTitleContainer-cards > h2.sectionTitle.sectionTitle-cards').textContent), ['Movies', 'Series']);
    assert.deepEqual([...sections].map((s) => s.querySelector('.sectionTitleContainer.flex.align-items-center > .countIndicator.indicator.sectionTitleButton').textContent), ['2', '1']);
    assert.ok(sections[0].querySelector('.itemsContainer.vertical-wrap.padded-left.padded-right'));

    // Cards of cardBuilder (portrait shape).
    const movies = Array.from(sections[0].querySelectorAll('.itemsContainer > .card'));
    assert.deepEqual(movies.map((m) => m.getAttribute('data-type')), ['Movie', 'Movie']);
    for (const card of movies) {
        assert.ok(card.classList.contains('portraitCard'));
        assert.ok(card.querySelector(':scope > .cardBox.cardBox-bottompadded > .cardScalable > .cardPadder.cardPadder-portrait'));
        assert.ok(card.querySelector('.cardScalable > a.cardImageContainer.coveredImage.cardContent'));
    }
    const title = (card) => card.querySelector('.cardText.cardTextCentered.cardText-first a.textActionButton').textContent;
    assert.deepEqual(movies.map(title), ['Frozen', 'Toy Story']);
    const series = Array.from(sections[1].querySelectorAll('.itemsContainer > .card'));
    assert.deepEqual(series.map((m) => m.getAttribute('data-type')), ['Series']);
    assert.equal(series[0].querySelector('.cardText-secondary').textContent, '2019 -');

    // Links to the item details, posters, played indicator and default background without poster.
    const toyStory = movies[1].querySelector('a.cardImageContainer');
    assert.equal(toyStory.getAttribute('href'), '#/details?id=m1&serverId=server-1');
    assert.match(toyStory.style.backgroundImage, /Items\/m1\/Images\/Primary\?tag=p1/);
    assert.ok(toyStory.querySelector('.cardIndicators .playedIndicator.indicator .indicatorIcon'));
    const frozen = movies[0].querySelector('a.cardImageContainer');
    assert.equal(frozen.style.backgroundImage, '');
    assert.ok(frozen.classList.contains('defaultCardBackground'));
    assert.ok(frozen.querySelector('.cardImageIcon.material-icons.movie'));
    assert.ok(series[0].querySelector('.cardPadder .cardImageIcon.tv'));
    // Desktop: hover overlay of the web client on the cards.
    assert.ok(movies[0].classList.contains('card-hoverable'));
    assert.ok(movies[0].querySelector('.cardScalable > a.cardImageContainer + .cardOverlayContainer'));

    // No stylesheet: only the classes of jellyfin-web; inline styles: images, colors and the offset of the home page.
    assertJellyfinWebMarkup(page, ['background-image', 'background-color', 'padding-top']);
});

test('studio page: sorting', async () => {
    const dom = createHomeDom({ hash: '#/home?studiosSection=disney' });
    loadClient(dom, createApiClient(routes()));
    const document = dom.window.document;
    await waitFor(() => document.querySelector('.sss-page .sss-item'), 'items');
    const titles = () => Array.from(document.querySelectorAll('.sss-page-section[data-type="Movie"] .cardText-first a')).map((e) => e.textContent);

    assert.deepEqual(titles(), ['Frozen', 'Toy Story']);
    const select = document.querySelector('.sss-sort-select');
    for (const [value, expected] of [['year', ['Frozen', 'Toy Story']], ['added', ['Frozen', 'Toy Story']], ['rating', ['Toy Story', 'Frozen']], ['name', ['Frozen', 'Toy Story']]]) {
        select.value = value;
        select.dispatchEvent(new dom.window.Event('change'));
        assert.deepEqual(titles(), expected, value);
    }
});

test('studio page: types without items, errors and closing', async () => {
    const dom = createHomeDom({ hash: '#/home?studiosSection=a24' });
    const a24 = { Studio: SECTION.Studios[2], Movies: [DISNEY_ITEMS.Movies[0]], Series: [] };
    loadClient(dom, createApiClient(routes(SECTION, { a24, empty: { Studio: SECTION.Studios[2], Movies: [], Series: [] } })));
    const document = dom.window.document;
    const home = document.getElementById('indexPage');

    // A type without items is not displayed.
    await waitFor(() => document.querySelector('.sss-page .sss-page-section'), 'page');
    assert.deepEqual([...document.querySelectorAll('.sss-page-section')].map((s) => s.getAttribute('data-type')), ['Movie']);

    // Escape closes the page and shows the home page again.
    document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape' }));
    await waitFor(() => !document.querySelector('.sss-page'), 'page closed');
    assert.ok(!hiddenByPlugin(home));
    assert.ok(!home.classList.contains('hide'));
    await waitFor(() => dom.window.location.hash === '#/home', 'back to home');

    // No item at all: message of the library pages.
    dom.window.location.hash = '#/home?studiosSection=empty';
    await waitFor(() => document.querySelector('.sss-page .noItemsMessage.centerMessage.sss-empty'), 'empty');
    assert.equal(document.querySelector('.sss-empty h1').textContent, 'Nothing here.');

    // Unknown studio: error message, the back button returns home.
    dom.window.location.hash = '#/home?studiosSection=unknown';
    await waitFor(() => document.querySelector('.sss-page .sss-error'), 'error');
    assert.ok(hiddenByPlugin(home));
    document.querySelector('.sss-back').click();
    await waitFor(() => !document.querySelector('.sss-page'), 'page closed by back button');
    assert.ok(!hiddenByPlugin(home));
});

test('studio page: follows the home page rendered again by the web client', async () => {
    const dom = createHomeDom({ hash: '#/home?studiosSection=disney' });
    loadClient(dom, createApiClient(routes()));
    const document = dom.window.document;
    const page = await waitFor(() => document.querySelector('.sss-page .sss-item') && document.querySelector('.sss-page'), 'items');

    // The web client replaces its home page (React render): the new one is hidden and the studio page follows it.
    const old = document.getElementById('indexPage');
    const fresh = old.cloneNode(true);
    fresh.classList.remove('hide-desktop', 'hide-mobile', 'hide-tv');
    fresh.removeAttribute('data-sss-hidden');
    old.parentNode.replaceChild(fresh, old);
    await waitFor(() => hiddenByPlugin(fresh) && page.previousSibling === fresh, 'page moved');
    assert.ok(page.querySelector('.sss-item'), 'content kept');
});

test('studio page: navigating to an item closes it, coming back reopens it', async () => {
    const dom = createHomeDom({ hash: '#/home?studiosSection=disney' });
    loadClient(dom, createApiClient(routes()));
    const document = dom.window.document;
    const item = await waitFor(() => document.querySelector('.sss-page .sss-item a.cardImageContainer'), 'items');
    dom.window.location.hash = item.getAttribute('href');
    await waitFor(() => !document.querySelector('.sss-page'), 'closed on details');
    // Leaving the home screen: the home page is no longer hidden by the studio page (the web client hides or removes it).
    const home = document.getElementById('indexPage');
    assert.ok(!hiddenByPlugin(home));
    assert.ok(!home.classList.contains('hide'));
    dom.window.location.hash = item.getAttribute('href');
    await tick();
    dom.window.location.hash = '#/home?studiosSection=disney';
    await waitFor(() => document.querySelector('.sss-page .sss-item'), 'reopened');
});

test('studio page: legacy layout (TV), with one home view per URL', async () => {
    const dom = createHomeDom();
    loadClient(dom, createApiClient(routes()));
    const document = dom.window.document;
    await waitFor(() => document.querySelector('[data-studios-section]'), 'section');
    const first = document.getElementById('indexPage');
    first.classList.add('mainAnimatedPage');

    // The router of the legacy layout creates a new home view for "#/home?studiosSection=..." and hides the previous one.
    const second = first.cloneNode(true);
    second.querySelector('[data-studios-section]').remove();
    first.classList.add('hide');
    first.parentNode.appendChild(second);
    dom.window.location.hash = '#/home?studiosSection=disney';
    const page = await waitFor(() => document.querySelector('.sss-page .sss-item') && document.querySelector('.sss-page'), 'studio page');

    // The studio page replaces the displayed view, positioned as the views of the web client.
    assert.equal(page.previousSibling, second);
    assert.ok(hiddenByPlugin(second));
    assert.ok(!hiddenByPlugin(first), 'the view hidden by the web client is not touched');
    assert.ok(page.classList.contains('mainAnimatedPage'));

    // Back: the router shows the first view again and hides the second one; nothing stays hidden by the studio page.
    second.classList.add('hide');
    first.classList.remove('hide');
    dom.window.location.hash = '#/home';
    await waitFor(() => !document.querySelector('.sss-page'), 'closed');
    assert.equal(document.querySelectorAll('[data-sss-hidden]').length, 0);
    assert.ok(second.classList.contains('hide'), 'the "hide" class of the web client is kept');
    assert.ok(!first.classList.contains('hide'));
});

test('studio page: TV layout, cards are buttons with the focus of the remote', async () => {
    const dom = createHomeDom({ hash: '#/home?studiosSection=disney', layout: 'tv' });
    loadClient(dom, createApiClient(routes()));
    const document = dom.window.document;
    const card = await waitFor(() => document.querySelector('.sss-page .sss-item'), 'items');

    // Cards of the TV layout of jellyfin-web: buttons, focus ring, no links.
    assert.equal(card.tagName, 'BUTTON');
    assert.ok(card.classList.contains('show-focus') && card.classList.contains('portraitCard'));
    assert.ok(!card.classList.contains('card-hoverable'));
    assert.equal(document.querySelectorAll('.sss-page a').length, 0);
    assert.ok(card.querySelector('div.cardImageContainer.coveredImage.cardContent'));

    // The first card gets the focus (the home view, hidden, had it).
    await waitFor(() => document.activeElement === card, 'focus on the first card');

    // The focus does not stay in the hidden home page.
    const homeButton = document.createElement('button');
    document.querySelector('#homeTab .sections').appendChild(homeButton);
    homeButton.focus();
    await waitFor(() => document.activeElement === card, 'focus back in the studio page');

    // OK on the remote (click): item details.
    card.click();
    await waitFor(() => /^#\/details\?id=m2&serverId=server-1$/.test(dom.window.location.hash), 'details');
});

test('TV layout: the home cards are buttons with the focus ring of the remote, the studio page has a back button', async () => {
    const dom = createHomeDom({ layout: 'tv' });
    loadClient(dom, createApiClient(routes()));
    const document = dom.window.document;
    const section = await waitFor(() => document.querySelector('[data-studios-section]'), 'section');

    // Cards of the TV layout of jellyfin-web (cardBuilder): buttons with "show-focus", no hover style, no links.
    const cards = [...section.querySelectorAll('.sss-card')];
    assert.equal(cards.length, 3);
    for (const card of cards) {
        assert.equal(card.tagName, 'BUTTON');
        assert.ok(card.classList.contains('show-focus') && card.classList.contains('overflowBackdropCard'));
        assert.ok(!card.classList.contains('card-hoverable'));
    }
    assert.equal(section.querySelectorAll('a').length, 0);
    assert.ok(cards[0].querySelector(':scope > .cardBox > .cardScalable > div.cardImageContainer.cardContent'));
    assert.equal(section.querySelectorAll('.cardOverlayContainer').length, 0, 'no hover overlay on TV');
    assert.equal(cards[0].getAttribute('title'), 'Disney (2 movies · 1 series)');
    // Title of the "Latest" rows in the TV layout (no text button), no scroll buttons (emby-scroller).
    assert.ok(section.querySelector(':scope > .sectionTitleContainer.sectionTitleContainer-cards.padded-left > h2.sectionTitle.sectionTitle-cards'));
    assert.equal(section.querySelectorAll('.emby-scrollbuttons').length, 0);
    assertJellyfinWebMarkup(section);
    assert.equal(cards[0].getAttribute('aria-label'), cards[0].getAttribute('title'));

    // OK on the remote (click): the studio page, with a back button that has the focus ring of the TV layout.
    cards[0].focus();
    assert.equal(document.activeElement, cards[0]);
    cards[0].click();
    await waitFor(() => dom.window.location.hash === '#/home?studiosSection=disney', 'studio route');
    const back = await waitFor(() => document.querySelector('.sss-page .sss-back'), 'back button');
    assert.equal(back.tagName, 'BUTTON');
    assert.ok(back.classList.contains('show-focus') && back.classList.contains('paper-icon-button-light'));
    assert.ok(back.querySelector('.material-icons.arrow_back'));
});

test('desktop layout: the back button has no focus ring of the TV layout', async () => {
    const dom = createHomeDom({ hash: '#/home?studiosSection=disney' });
    loadClient(dom, createApiClient(routes()));
    const back = await waitFor(() => dom.window.document.querySelector('.sss-page .sss-back'), 'back button');
    assert.ok(!back.classList.contains('show-focus'));
});

test('studio page: never displayed over another view of the web client', async () => {
    const dom = createHomeDom({ hash: '#/home?studiosSection=disney' });
    loadClient(dom, createApiClient(routes()));
    const document = dom.window.document;
    const page = await waitFor(() => document.querySelector('.sss-page .sss-item') && document.querySelector('.sss-page'), 'items');
    assert.ok(!hiddenByPlugin(page));

    // "Back" pressed while an item opens: the router of the web client leaves the details view displayed with the URL of
    // the studio page. The studio page is hidden while this view is displayed (the home page stays hidden).
    const details = document.createElement('div');
    details.id = 'itemDetailPage';
    details.className = 'page libraryPage itemDetailPage mainAnimatedPage';
    document.querySelector('.mainAnimatedPages').appendChild(details);
    await waitFor(() => hiddenByPlugin(page), 'studio page hidden');
    assert.ok(hiddenByPlugin(document.getElementById('indexPage')));

    // The router hides it: the studio page is displayed again.
    details.classList.add('hide');
    await waitFor(() => !hiddenByPlugin(page), 'studio page displayed again');
});
