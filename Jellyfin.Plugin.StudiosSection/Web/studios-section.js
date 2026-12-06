/*
 * Jellyfin Studios Section - client script.
 *
 * Adds a "Studios" section on the home screen of the web client and a studio page listing the
 * movies and the series of a studio separately.
 *
 * The script only relies on the DOM of the home screen (the `.sections` container of the home tab),
 * never on the internals of the web client bundle, so it works:
 *   - on a vanilla Jellyfin,
 *   - with File Transformation (used to load this script when installed),
 *   - with Home Screen Sections, which replaces the content of the `.sections` container and orders the
 *     sections with the CSS `order` property: the section is re-inserted / re-ordered after every render.
 *
 * Written in ES5 on purpose (TV browsers).
 */
(function () {
    'use strict';

    if (window.__studiosSectionLoaded) {
        return;
    }
    window.__studiosSectionLoaded = true;

    var CSS = "__STUDIOS_SECTION_CSS__";
    var SECTION_ATTR = 'data-studios-section';
    var ROUTE_PARAM = 'studiosSection';
    var CACHE_MS = 60 * 1000;
    var RETRY_MS = 10 * 1000;
    var POLL_MS = 400;

    var STRINGS = {
        en: {
            title: 'Studios',
            movies: function (n) { return n + (n > 1 ? ' movies' : ' movie'); },
            series: function (n) { return n + ' series'; },
            moviesHeader: 'Movies',
            seriesHeader: 'Series',
            back: 'Back',
            noItems: 'Nothing here.',
            loading: 'Loading…',
            error: 'Unable to load this studio.',
            sortBy: 'Sort by',
            sortName: 'Name',
            sortYear: 'Release date',
            sortAdded: 'Date added',
            sortRating: 'Rating',
            previous: 'Previous',
            next: 'Next'
        },
        fr: {
            title: 'Studios',
            movies: function (n) { return n + (n > 1 ? ' films' : ' film'); },
            series: function (n) { return n + (n > 1 ? ' séries' : ' série'); },
            moviesHeader: 'Films',
            seriesHeader: 'Séries',
            back: 'Retour',
            noItems: 'Aucun élément.',
            loading: 'Chargement…',
            error: 'Impossible de charger ce studio.',
            sortBy: 'Trier par',
            sortName: 'Nom',
            sortYear: 'Date de sortie',
            sortAdded: "Date d'ajout",
            sortRating: 'Note',
            previous: 'Précédent',
            next: 'Suivant'
        }
    };

    var state = {
        userId: null,
        data: null,
        fetchedAt: 0,
        pending: null,
        sectionEl: null,
        renderedData: null,
        lastHash: null,
        page: null,
        pageStudioId: null,
        pageData: null,
        pageSort: 'name',
        scheduled: false
    };

    // ---------------------------------------------------------------- helpers

    function t(key, value) {
        var lang = ((document.documentElement && document.documentElement.lang) || navigator.language || 'en').toLowerCase().slice(0, 2);
        var table = STRINGS[lang] || STRINGS.en;
        var entry = table[key] !== undefined ? table[key] : STRINGS.en[key];
        return typeof entry === 'function' ? entry(value) : entry;
    }

    function escapeHtml(value) {
        return String(value === null || value === undefined ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function safeUrl(value) {
        var url = String(value === null || value === undefined ? '' : value).trim();
        // Only http(s), protocol relative and relative URLs: no javascript:, data:...
        if (!url || /[\u0000-\u001f\u007f]/.test(url) || (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^https?:/i.test(url))) {
            return '';
        }
        return url;
    }

    function safeColor(value) {
        var color = String(value || '').trim();
        return /^(#[0-9a-f]{3,8}|[a-z]+|rgba?\([0-9.,\s%]+\)|hsla?\([0-9.,\s%deg]+\))$/i.test(color) ? color : '';
    }

    function getApiClient() {
        var apiClient = window.ApiClient;
        if (!apiClient || typeof apiClient.getCurrentUserId !== 'function') {
            return null;
        }
        try {
            return apiClient.getCurrentUserId() ? apiClient : null;
        } catch (e) {
            return null;
        }
    }

    function apiUrl(apiClient, path) {
        return apiClient.getUrl(path);
    }

    function getJson(apiClient, path) {
        return apiClient.getJSON(apiUrl(apiClient, path));
    }

    function imageUrl(apiClient, itemId, options) {
        if (typeof apiClient.getScaledImageUrl === 'function') {
            return apiClient.getScaledImageUrl(itemId, options);
        }
        var query = {};
        for (var key in options) {
            if (Object.prototype.hasOwnProperty.call(options, key) && key !== 'type') {
                query[key] = options[key];
            }
        }
        return apiClient.getUrl('Items/' + itemId + '/Images/' + options.type, query);
    }

    function getServerId(apiClient) {
        try {
            return typeof apiClient.serverId === 'function' ? apiClient.serverId() : (apiClient.serverInfo && apiClient.serverInfo().Id) || '';
        } catch (e) {
            return '';
        }
    }

    function isInHiddenAncestor(element) {
        var current = element;
        while (current && current !== document.body) {
            if (current.classList && current.classList.contains('hide')) {
                return true;
            }
            current = current.parentElement;
        }
        return false;
    }

    // ---------------------------------------------------------------- routing

    /**
     * Parses a location hash. Returns null when the hash is not the home screen,
     * otherwise { studioId: string|null }.
     */
    function parseRoute(hash) {
        var value = String(hash || '');
        var match = /^#!?\/?home(?:\.html)?(?:\?(.*))?$/i.exec(value);
        if (!match) {
            return null;
        }
        var studioId = null;
        var query = match[1] || '';
        var parts = query.split('&');
        for (var i = 0; i < parts.length; i++) {
            var pair = parts[i].split('=');
            if (decodeURIComponent(pair[0] || '') === ROUTE_PARAM && pair.length > 1) {
                studioId = decodeURIComponent(pair.slice(1).join('=').replace(/\+/g, ' ')) || null;
            }
        }
        return { studioId: studioId };
    }

    function studioHref(studioId) {
        return '#/home?' + ROUTE_PARAM + '=' + encodeURIComponent(studioId);
    }

    function itemHref(item, serverId) {
        return '#/details?id=' + encodeURIComponent(item.Id) + (serverId ? '&serverId=' + encodeURIComponent(serverId) : '');
    }

    // ---------------------------------------------------------------- data

    function resetIfUserChanged(apiClient) {
        var userId = apiClient.getCurrentUserId();
        if (userId !== state.userId) {
            state.userId = userId;
            state.data = null;
            state.fetchedAt = 0;
            state.pending = null;
            state.renderedData = null;
            if (state.sectionEl && state.sectionEl.parentNode) {
                state.sectionEl.parentNode.removeChild(state.sectionEl);
            }
            state.sectionEl = null;
        }
    }

    function loadSection(apiClient, force) {
        var now = Date.now();
        if (!force && state.data && now - state.fetchedAt < CACHE_MS) {
            return Promise.resolve(state.data);
        }
        if (state.pending) {
            return state.pending;
        }
        var userId = state.userId;
        state.pending = getJson(apiClient, 'StudiosSection/Studios').then(function (data) {
            if (userId === state.userId) {
                state.data = data || { Enabled: false, Studios: [] };
                state.fetchedAt = Date.now();
            }
            state.pending = null;
            return state.data;
        }, function (error) {
            state.pending = null;
            // Keep the previous data; retry later (not on every DOM mutation).
            state.fetchedAt = Date.now() - CACHE_MS + RETRY_MS;
            if (window.console) {
                console.warn('[StudiosSection] unable to load the studios', error);
            }
            return state.data;
        });
        return state.pending;
    }

    // ---------------------------------------------------------------- home section

    /** Finds the sections container of the visible home tab. */
    function findHomeContainer() {
        var selectors = [
            '#homeTab .sections',
            '.homePage .tabContent[data-index="0"] .sections',
            '#indexPage .sections',
            '.homePage .sections'
        ];
        for (var s = 0; s < selectors.length; s++) {
            var candidates = document.querySelectorAll(selectors[s]);
            for (var i = 0; i < candidates.length; i++) {
                // The container itself can be hidden while Home Screen Sections is loading: only check its ancestors.
                if (!isInHiddenAncestor(candidates[i].parentElement)) {
                    return candidates[i];
                }
            }
        }
        return null;
    }

    function countsText(studio) {
        var parts = [];
        if (studio.MovieCount > 0) {
            parts.push(t('movies', studio.MovieCount));
        }
        if (studio.SeriesCount > 0) {
            parts.push(t('series', studio.SeriesCount));
        }
        return parts.join(' · ');
    }

    function logoHtml(apiClient, studio, maxHeight, className) {
        var name = escapeHtml(studio.Name);
        var custom = safeUrl(studio.LogoUrl);
        if (custom) {
            return '<img class="' + className + ' sss-logo-contain" src="' + escapeHtml(custom) + '" alt="' + name + '" loading="lazy" draggable="false">';
        }
        if (studio.ImageItemId && studio.ImageType) {
            var url = imageUrl(apiClient, studio.ImageItemId, { type: studio.ImageType, tag: studio.ImageTag, maxHeight: maxHeight, quality: 90 });
            var fit = studio.ImageType === 'Thumb' ? 'sss-logo-cover' : 'sss-logo-contain';
            return '<img class="' + className + ' ' + fit + '" src="' + escapeHtml(url) + '" alt="' + name + '" loading="lazy" draggable="false">';
        }
        return '';
    }

    // Card with the markup and classes of the cards of the web client (overflowBackdropCard: 16:9, width of the
    // native rows). The sss-* classes are the hooks of this script (click, logo fallback) and of its CSS.
    function cardHtml(apiClient, studio, showCounts) {
        var color = safeColor(studio.Color);
        var logo = logoHtml(apiClient, studio, 240, 'sss-card-logo');
        var counts = showCounts ? countsText(studio) : '';
        return '<a class="card overflowBackdropCard card-hoverable sss-card" href="' + escapeHtml(studioHref(studio.Id)) + '" data-studio-id="' + escapeHtml(studio.Id) + '" aria-label="' + escapeHtml(studio.Name) + '">'
            + '<div class="cardBox cardBox-bottompadded">'
            + '<div class="cardScalable">'
            + '<div class="cardPadder cardPadder-overflowBackdrop"></div>'
            + '<div class="cardImageContainer cardContent sss-card-box' + (logo ? ' sss-has-logo' : '') + '"' + (color ? ' style="background-color:' + escapeHtml(color) + '"' : '') + '>'
            + logo
            + '<span class="sss-card-fallback">' + escapeHtml(studio.Name) + '</span>'
            + '</div>'
            + '</div>'
            + '<div class="cardText cardTextCentered cardText-first sss-card-title"><bdi>' + escapeHtml(studio.Name) + '</bdi></div>'
            + (counts ? '<div class="cardText cardTextCentered cardText-secondary sss-card-counts"><bdi>' + escapeHtml(counts) + '</bdi></div>' : '')
            + '</div>'
            + '</a>';
    }

    // Section with the markup of the rows of the web client. No "is" attribute: the web client must not upgrade these
    // elements (emby-scroller with data-scroll-mode-x="custom" hides the overflow and expects its own children).
    function buildSection(apiClient, data) {
        var element = document.createElement('div');
        element.className = 'verticalSection emby-scroller-container sss-section';
        element.setAttribute(SECTION_ATTR, '1');
        var title = data.SectionTitle && String(data.SectionTitle).trim() ? data.SectionTitle : t('title');
        var cards = '';
        for (var i = 0; i < data.Studios.length; i++) {
            cards += cardHtml(apiClient, data.Studios[i], data.ShowItemCounts !== false);
        }
        element.innerHTML = '<div class="sectionTitleContainer sectionTitleContainer-cards padded-left">'
            + '<h2 class="sectionTitle sectionTitle-cards">' + escapeHtml(title) + '</h2>'
            + '</div>'
            + '<div class="emby-scrollbuttons padded-right sss-scroll-buttons">'
            + '<button type="button" data-direction="left" class="emby-scrollbuttons-button paper-icon-button-light sss-scroll-button sss-scroll-prev" title="' + escapeHtml(t('previous')) + '" aria-label="' + escapeHtml(t('previous')) + '">'
            + '<span class="material-icons chevron_left" aria-hidden="true"></span></button>'
            + '<button type="button" data-direction="right" class="emby-scrollbuttons-button paper-icon-button-light sss-scroll-button sss-scroll-next" title="' + escapeHtml(t('next')) + '" aria-label="' + escapeHtml(t('next')) + '">'
            + '<span class="material-icons chevron_right" aria-hidden="true"></span></button>'
            + '</div>'
            + '<div class="sss-scroller padded-left padded-right padded-top-focusscale padded-bottom-focusscale">' + cards + '</div>';
        bindImageFallbacks(element);
        return element;
    }

    function bindImageFallbacks(root) {
        var images = root.querySelectorAll('img.sss-card-logo, img.sss-page-logo');
        for (var i = 0; i < images.length; i++) {
            images[i].addEventListener('error', onLogoError);
        }
    }

    function onLogoError(event) {
        var image = event.target;
        var box = image.parentNode;
        if (box && box.classList) {
            box.classList.remove('sss-has-logo');
        }
        if (image.parentNode) {
            image.parentNode.removeChild(image);
        }
    }

    function orderOf(element) {
        var value = parseInt(element.style && element.style.order, 10);
        return isNaN(value) ? 0 : value;
    }

    function isIgnoredSibling(element, section) {
        return element === section
            || element.id === 'hssLoadingIndicator'
            || (element.hasAttribute && element.hasAttribute(SECTION_ATTR))
            || element.tagName === 'SCRIPT'
            || element.tagName === 'STYLE';
    }

    /**
     * Places the section at the wanted visual position in the container. Supports containers ordered with the
     * CSS `order` property (Home Screen Sections) and plain containers (vanilla). Idempotent: nothing is
     * touched when the section is already at the right place, so it cannot loop with the MutationObserver.
     */
    function placeSection(container, section, position) {
        var siblings = [];
        var usesOrder = false;
        for (var i = 0; i < container.children.length; i++) {
            var child = container.children[i];
            if (!isIgnoredSibling(child, section)) {
                siblings.push(child);
                if (child.style && child.style.order !== '') {
                    usesOrder = true;
                }
            }
        }

        var visual = siblings.slice();
        if (usesOrder) {
            var indexes = [];
            for (var k = 0; k < visual.length; k++) {
                indexes.push({ element: visual[k], index: k });
            }
            indexes.sort(function (a, b) {
                return (orderOf(a.element) - orderOf(b.element)) || (a.index - b.index);
            });
            visual = [];
            for (var j = 0; j < indexes.length; j++) {
                visual.push(indexes[j].element);
            }
        }

        var target = position >= 0 && position < visual.length ? visual[position] : null;
        var wantedOrder = '';
        if (usesOrder) {
            if (target) {
                wantedOrder = String(orderOf(target));
            } else {
                var max = 0;
                for (var m = 0; m < siblings.length; m++) {
                    max = Math.max(max, orderOf(siblings[m]));
                }
                wantedOrder = String(max);
            }
        }
        if (section.style.order !== wantedOrder) {
            section.style.order = wantedOrder;
        }

        if (target) {
            if (section.parentNode !== container || section.nextElementSibling !== target) {
                container.insertBefore(section, target);
            }
            return;
        }

        var last = siblings.length ? siblings[siblings.length - 1] : null;
        var isAfterLast = section.parentNode === container && (!last || (last.compareDocumentPosition(section) & 4) !== 0);
        if (!isAfterLast) {
            if (last && last.nextSibling) {
                container.insertBefore(section, last.nextSibling);
            } else {
                container.appendChild(section);
            }
        }
    }

    function removeForeignSections(keep) {
        var sections = document.querySelectorAll('[' + SECTION_ATTR + ']');
        for (var i = 0; i < sections.length; i++) {
            if (sections[i] !== keep && sections[i].parentNode) {
                sections[i].parentNode.removeChild(sections[i]);
            }
        }
    }

    function updateHome(apiClient) {
        var container = findHomeContainer();
        if (!container) {
            return;
        }

        var data = state.data;
        var expired = Date.now() - state.fetchedAt >= CACHE_MS;
        if (expired && !state.pending) {
            loadSection(apiClient, false).then(schedule);
        }
        if (!data) {
            return;
        }

        if (!data.Enabled || !data.Studios || data.Studios.length === 0) {
            removeForeignSections(null);
            return;
        }

        if (!state.sectionEl || state.renderedData !== data) {
            var previous = state.sectionEl;
            var scroll = previous ? previous.querySelector('.sss-scroller') : null;
            var scrollLeft = scroll ? scroll.scrollLeft : 0;
            state.sectionEl = buildSection(apiClient, data);
            state.renderedData = data;
            if (previous && previous.parentNode) {
                previous.parentNode.replaceChild(state.sectionEl, previous);
            }
            var newScroll = state.sectionEl.querySelector('.sss-scroller');
            if (newScroll && scrollLeft) {
                newScroll.scrollLeft = scrollLeft;
            }
        }

        removeForeignSections(state.sectionEl);
        var position = typeof data.SectionPosition === 'number' ? data.SectionPosition : 0;
        placeSection(container, state.sectionEl, position);
    }

    // ---------------------------------------------------------------- studio page

    function sortItems(items, sort) {
        var copy = items.slice();
        function name(item) {
            return String(item.SortName || item.Name || '').toLowerCase();
        }
        function byName(a, b) {
            var x = name(a);
            var y = name(b);
            return x < y ? -1 : (x > y ? 1 : 0);
        }
        function date(value) {
            var time = value ? Date.parse(value) : NaN;
            return isNaN(time) ? 0 : time;
        }
        copy.sort(function (a, b) {
            var result = 0;
            if (sort === 'year') {
                result = (date(b.PremiereDate) || (b.ProductionYear || 0) * 31536000000) - (date(a.PremiereDate) || (a.ProductionYear || 0) * 31536000000);
            } else if (sort === 'added') {
                result = date(b.DateCreated) - date(a.DateCreated);
            } else if (sort === 'rating') {
                result = (b.CommunityRating || 0) - (a.CommunityRating || 0);
            }
            return result || byName(a, b);
        });
        return copy;
    }

    function itemCardHtml(apiClient, item, serverId) {
        var tag = item.ImageTags && item.ImageTags.Primary;
        var image = tag
            ? '<img class="sss-item-image" src="' + escapeHtml(imageUrl(apiClient, item.Id, { type: 'Primary', tag: tag, maxWidth: 360, quality: 90 })) + '" alt="" loading="lazy" draggable="false">'
            : '<span class="sss-item-placeholder">' + escapeHtml(item.Name) + '</span>';
        var year = item.ProductionYear ? String(item.ProductionYear) : '';
        if (item.Type === 'Series' && item.ProductionYear) {
            var end = item.EndDate ? new Date(item.EndDate).getFullYear() : null;
            year = item.Status === 'Continuing' ? item.ProductionYear + ' -' : (end && end !== item.ProductionYear ? item.ProductionYear + ' - ' + end : year);
        }
        var played = item.UserData && item.UserData.Played;
        return '<a class="sss-item" href="' + escapeHtml(itemHref(item, serverId)) + '" data-id="' + escapeHtml(item.Id) + '" data-type="' + escapeHtml(item.Type) + '" title="' + escapeHtml(item.Name) + '">'
            + '<div class="sss-item-box">' + image + (played ? '<span class="sss-item-played" aria-hidden="true">&#10003;</span>' : '') + '</div>'
            + '<div class="sss-item-title">' + escapeHtml(item.Name) + '</div>'
            + '<div class="sss-item-year">' + escapeHtml(year) + '</div>'
            + '</a>';
    }

    function groupHtml(apiClient, type, title, items, serverId) {
        var html = '<section class="sss-group" data-type="' + type + '">'
            + '<h2 class="sss-group-title">' + escapeHtml(title) + ' <span class="sss-group-count">(' + items.length + ')</span></h2>';
        if (!items.length) {
            html += '<div class="sss-empty">' + escapeHtml(t('noItems')) + '</div>';
        } else {
            html += '<div class="sss-grid">';
            for (var i = 0; i < items.length; i++) {
                html += itemCardHtml(apiClient, items[i], serverId);
            }
            html += '</div>';
        }
        return html + '</section>';
    }

    function ensurePage() {
        if (state.page && state.page.parentNode) {
            return state.page;
        }
        var page = document.createElement('div');
        page.className = 'sss-page';
        page.setAttribute('role', 'dialog');
        page.setAttribute('aria-modal', 'true');
        page.innerHTML = '<div class="sss-page-header">'
            + '<button type="button" class="sss-back" aria-label="' + escapeHtml(t('back')) + '" title="' + escapeHtml(t('back')) + '">&#8592;</button>'
            + '<div class="sss-page-brand"></div>'
            + '<label class="sss-sort"><span>' + escapeHtml(t('sortBy')) + '</span>'
            + '<select class="sss-sort-select">'
            + '<option value="name">' + escapeHtml(t('sortName')) + '</option>'
            + '<option value="year">' + escapeHtml(t('sortYear')) + '</option>'
            + '<option value="added">' + escapeHtml(t('sortAdded')) + '</option>'
            + '<option value="rating">' + escapeHtml(t('sortRating')) + '</option>'
            + '</select></label>'
            + '</div>'
            + '<div class="sss-page-body"></div>';
        page.querySelector('.sss-back').addEventListener('click', closePage);
        page.querySelector('.sss-sort-select').addEventListener('change', function (event) {
            state.pageSort = event.target.value;
            renderPageContent();
        });
        document.body.appendChild(page);
        state.page = page;
        return page;
    }

    function renderPageContent() {
        var apiClient = getApiClient();
        var page = state.page;
        if (!apiClient || !page || !state.pageData) {
            return;
        }
        var data = state.pageData;
        var studio = data.Studio || {};
        var color = safeColor(studio.Color);
        var logo = logoHtml(apiClient, studio, 160, 'sss-page-logo');
        var brand = page.querySelector('.sss-page-brand');
        brand.innerHTML = (logo ? '<div class="sss-page-logo-box"' + (color ? ' style="background-color:' + escapeHtml(color) + '"' : '') + '>' + logo + '</div>' : '')
            + '<h1 class="sss-page-title">' + escapeHtml(studio.Name) + '</h1>';
        bindImageFallbacks(brand);
        page.querySelector('.sss-sort-select').value = state.pageSort;
        var serverId = getServerId(apiClient);
        var movies = sortItems(data.Movies || [], state.pageSort);
        var series = sortItems(data.Series || [], state.pageSort);
        page.querySelector('.sss-page-body').innerHTML = groupHtml(apiClient, 'Movie', t('moviesHeader'), movies, serverId)
            + groupHtml(apiClient, 'Series', t('seriesHeader'), series, serverId);
    }

    function openPage(apiClient, studioId) {
        if (state.pageStudioId === studioId && state.page && state.page.parentNode) {
            return;
        }
        state.pageStudioId = studioId;
        state.pageData = null;
        var page = ensurePage();
        document.documentElement.classList.add('sss-page-open');
        page.querySelector('.sss-page-brand').innerHTML = '';
        page.querySelector('.sss-page-body').innerHTML = '<div class="sss-loading">' + escapeHtml(t('loading')) + '</div>';
        page.scrollTop = 0;

        getJson(apiClient, 'StudiosSection/Studios/' + encodeURIComponent(studioId) + '/Items').then(function (data) {
            if (state.pageStudioId !== studioId) {
                return;
            }
            state.pageData = data;
            renderPageContent();
        }, function () {
            if (state.pageStudioId !== studioId) {
                return;
            }
            page.querySelector('.sss-page-body').innerHTML = '<div class="sss-error">' + escapeHtml(t('error')) + '</div>';
        });
    }

    function hidePage() {
        state.pageStudioId = null;
        state.pageData = null;
        document.documentElement.classList.remove('sss-page-open');
        if (state.page && state.page.parentNode) {
            state.page.parentNode.removeChild(state.page);
        }
        state.page = null;
    }

    function closePage() {
        // Go back when the page was opened from the home screen, otherwise go to the home screen.
        var cameFromApp = window.history.length > 1 && state.openedInApp;
        hidePage();
        if (cameFromApp) {
            window.history.back();
        } else {
            window.location.hash = '#/home';
        }
    }

    function onKeyDown(event) {
        if ((event.key === 'Escape' || event.key === 'Esc' || event.keyCode === 27) && state.page) {
            event.preventDefault();
            closePage();
        }
    }

    function onClick(event) {
        var target = event.target;
        while (target && target !== document) {
            if (target.classList && target.classList.contains('sss-card')) {
                state.openedInApp = true;
                return;
            }
            if (target.classList && target.classList.contains('sss-scroll-button')) {
                var section = target.closest ? target.closest('.sss-section') : null;
                var scroller = section ? section.querySelector('.sss-scroller') : null;
                if (scroller) {
                    var delta = scroller.clientWidth * 0.8 * (target.classList.contains('sss-scroll-prev') ? -1 : 1);
                    if (typeof scroller.scrollBy === 'function') {
                        scroller.scrollBy({ left: delta, behavior: 'smooth' });
                    } else {
                        scroller.scrollLeft += delta;
                    }
                }
                return;
            }
            target = target.parentNode;
        }
    }

    function updateRoute(apiClient) {
        var route = parseRoute(window.location.hash);
        if (route && route.studioId) {
            openPage(apiClient, route.studioId);
        } else if (state.page) {
            hidePage();
        }
    }

    // ---------------------------------------------------------------- main loop

    function update() {
        state.scheduled = false;
        if (!window.location || !document.body) {
            return;
        }
        var apiClient = getApiClient();
        if (!apiClient) {
            if (state.page) {
                hidePage();
            }
            return;
        }
        resetIfUserChanged(apiClient);
        updateRoute(apiClient);
        updateHome(apiClient);
    }

    function schedule() {
        if (state.scheduled) {
            return;
        }
        state.scheduled = true;
        var raf = window.requestAnimationFrame || function (callback) { return window.setTimeout(callback, 16); };
        raf(function () {
            try {
                update();
            } catch (e) {
                state.scheduled = false;
                if (window.console) {
                    console.error('[StudiosSection]', e);
                }
            }
        });
    }

    function injectStyle() {
        if (document.getElementById('studios-section-style')) {
            return;
        }
        var style = document.createElement('style');
        style.id = 'studios-section-style';
        style.textContent = CSS && CSS.indexOf('__STUDIOS_SECTION_CSS__') === -1 ? CSS : '';
        (document.head || document.documentElement).appendChild(style);
    }

    function start() {
        injectStyle();
        var observer = new MutationObserver(function (mutations) {
            for (var i = 0; i < mutations.length; i++) {
                var mutation = mutations[i];
                // Ignore our own page and section (the observer would otherwise wake up for every image load).
                if (state.page && state.page.contains(mutation.target)) {
                    continue;
                }
                schedule();
                return;
            }
        });
        observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
        window.addEventListener('hashchange', schedule);
        window.addEventListener('popstate', schedule);
        document.addEventListener('viewshow', schedule);
        document.addEventListener('keydown', onKeyDown);
        document.addEventListener('click', onClick, true);
        window.setInterval(function () {
            if (window.location.hash !== state.lastHash) {
                state.lastHash = window.location.hash;
                schedule();
            }
        }, POLL_MS);
        schedule();
    }

    window.StudiosSection = {
        refresh: function () {
            state.data = null;
            state.fetchedAt = 0;
            schedule();
        },
        update: update,
        _internals: {
            parseRoute: parseRoute,
            placeSection: placeSection,
            findHomeContainer: findHomeContainer,
            sortItems: sortItems,
            escapeHtml: escapeHtml,
            safeUrl: safeUrl,
            safeColor: safeColor,
            studioHref: studioHref,
            state: state
        }
    };

    if (document.body) {
        start();
    } else {
        document.addEventListener('DOMContentLoaded', start);
    }
})();
