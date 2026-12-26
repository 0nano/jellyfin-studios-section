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

    var SECTION_ATTR = 'data-studios-section';
    var ROUTE_PARAM = 'studiosSection';
    // The plugin has no stylesheet: its markup only uses the classes of jellyfin-web. A view is hidden with the classes
    // "hide-desktop hide-mobile hide-tv" of the web client (hidden in every layout), not with its "hide" class, which
    // belongs to its router; the attribute tells the views hidden by the plugin.
    var HIDE_CLASSES = ['hide-desktop', 'hide-mobile', 'hide-tv'];
    var HIDDEN_ATTR = 'data-sss-hidden';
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
            nothingHere: 'Nothing here.',
            noItems: 'This studio has no movies or series in your libraries.',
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
            nothingHere: 'Rien ici.',
            noItems: "Ce studio n'a aucun film ni aucune série dans vos médiathèques.",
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
        renderedKey: null,
        lastHash: null,
        page: null,
        pageStudioId: null,
        pageData: null,
        pageSort: 'name',
        hiddenHome: null,
        homeScroll: 0,
        posterObserver: null,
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
            if (current.classList && (current.classList.contains('hide') || isHiddenByPlugin(current))) {
                return true;
            }
            current = current.parentElement;
        }
        return false;
    }

    function isHiddenByPlugin(element) {
        return !!(element && element.hasAttribute && element.hasAttribute(HIDDEN_ATTR));
    }

    /** Hides (or shows again) a view with the classes of the web client, without touching its "hide" class. */
    function setHiddenByPlugin(element, hidden) {
        if (!element || isHiddenByPlugin(element) === hidden) {
            return;
        }
        for (var i = 0; i < HIDE_CLASSES.length; i++) {
            element.classList.toggle(HIDE_CLASSES[i], hidden);
        }
        if (hidden) {
            element.setAttribute(HIDDEN_ATTR, '1');
        } else {
            element.removeAttribute(HIDDEN_ATTR);
        }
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
            state.renderedKey = null;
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

    // Logo of a studio: custom URL, else the image of the Jellyfin studio item. Thumb images fill the card,
    // logos are contained.
    function logoSource(apiClient, studio, maxHeight) {
        var custom = safeUrl(studio.LogoUrl);
        if (custom) {
            return { url: custom, contain: true };
        }
        if (studio.ImageItemId && studio.ImageType) {
            var url = imageUrl(apiClient, studio.ImageItemId, { type: studio.ImageType, tag: studio.ImageTag, maxHeight: maxHeight, quality: 90 });
            return { url: url, contain: studio.ImageType !== 'Thumb' };
        }
        return null;
    }

    // Logo of the studio page: the small image of the list views of jellyfin-web ("listItemImage", "listItemImage-channel":
    // contained, as the logos of the TV channels), on the color of the studio.
    function pageLogoHtml(apiClient, studio) {
        var source = logoSource(apiClient, studio, 160);
        if (!source) {
            return '';
        }
        var color = safeColor(studio.Color);
        var style = 'background-image:' + cssUrl(source.url) + (color ? ';background-color:' + color : '');
        return '<div class="listItemImage listItemImage-channel sss-page-logo" data-sss-page-logo="' + escapeHtml(source.url) + '" style="' + escapeHtml(style) + '" role="img" aria-label="' + escapeHtml(studio.Name) + '"></div>';
    }

    function cssUrl(url) {
        return 'url("' + String(url).replace(/["\\\n\r]/g, function (c) {
            return encodeURIComponent(c);
        }) + '")';
    }

    // Same computation as getDefaultColorIndex of jellyfin-web (defaultCardBackground1..5 of the themes).
    function defaultBackgroundClass(name) {
        var text = String(name || '');
        var code = String(text.charCodeAt(Math.floor(text.length / 2)) || 0);
        var sum = 0;
        for (var i = 0; i < code.length; i++) {
            sum += parseInt(code.charAt(i), 10);
        }
        return 'defaultCardBackground defaultCardBackground' + ((parseInt(String(sum).slice(-1), 10) % 5) + 1);
    }

    // Card built like the cards of the home sections of jellyfin-web (cardBuilder, shape "overflowBackdrop"):
    // same classes, so the same size (overflowBackdropCard), margins, padder (16:9) and texts as the native rows.
    // The logo is the whole card (no text below it, as the library tiles without titles): name and counts are given in
    // the tooltip and to screen readers. Without logo, the name is written on the card (cardDefaultText).
    // Card of cardBuilder (overflowBackdropCard): the logo (cardImage coveredImage, contained for logos, as the TV channel
    // logos) or the name of the studio (cardDefaultText on a defaultCardBackground) on its color.
    function cardHtml(apiClient, studio, showCounts) {
        var color = safeColor(studio.Color);
        var source = logoSource(apiClient, studio, 240);
        var label = escapeHtml(cardLabel(studio, showCounts));
        var imageClass = 'cardImageContainer cardContent' + (source ? '' : ' ' + defaultBackgroundClass(studio.Name));
        var image = source
            ? '<div class="cardImage coveredImage' + (source.contain ? ' coveredImage-contain' : '') + '" data-sss-logo="' + escapeHtml(source.url) + '" style="' + escapeHtml('background-image:' + cssUrl(source.url)) + '"></div>'
            : defaultTextHtml(studio.Name);
        var href = escapeHtml(studioHref(studio.Id));
        var style = color ? ' style="background-color:' + escapeHtml(color) + '"' : '';
        var data = ' data-studio-id="' + escapeHtml(studio.Id) + '" data-studio-name="' + escapeHtml(studio.Name) + '"';
        // TV layout: as the cards of the web client there (cardBuilder), the card is a button with "show-focus", the
        // focus ring of the remote control; it opens the studio page (see onClick). Otherwise the image is a link; in the
        // desktop layout, the card is "card-hoverable" with the overlay of the web client ("cardOverlayContainer"),
        // displayed on hover and on keyboard focus.
        if (isLayout('tv')) {
            return '<button type="button" class="card overflowBackdropCard show-focus itemAction sss-card" data-sss-href="' + href + '"' + data + ' title="' + label + '" aria-label="' + label + '">'
                + '<div class="cardBox cardBox-bottompadded">'
                + '<div class="cardScalable">'
                + '<div class="cardPadder cardPadder-overflowBackdrop"></div>'
                + '<div class="' + imageClass + '"' + style + '>'
                + image
                + '</div>'
                + '</div>'
                + '</div>'
                + '</button>';
        }
        var desktop = isLayout('desktop');
        return '<div class="card overflowBackdropCard' + (desktop ? ' card-hoverable' : '') + ' sss-card"' + data + '>'
            + '<div class="cardBox cardBox-bottompadded">'
            + '<div class="cardScalable">'
            + '<div class="cardPadder cardPadder-overflowBackdrop"></div>'
            + '<a href="' + href + '" class="' + imageClass + '"' + style + ' title="' + label + '" aria-label="' + label + '">'
            + image
            + '</a>'
            + (desktop ? '<div class="cardOverlayContainer"></div>' : '')
            + '</div>'
            + '</div>'
            + '</div>';
    }

    function cardLabel(studio, showCounts) {
        var counts = showCounts ? countsText(studio) : '';
        return studio.Name + (counts ? ' (' + counts + ')' : '');
    }

    // What the markup of the section depends on (the counts are only in the tooltips, updated in place).
    function sectionKey(data) {
        var studios = [];
        for (var i = 0; i < data.Studios.length; i++) {
            var studio = data.Studios[i];
            studios.push([studio.Id, studio.Name, studio.LogoUrl, studio.ImageItemId, studio.ImageType, studio.ImageTag, studio.Color]);
        }
        return JSON.stringify([data.SectionTitle, studios, layoutName(), hasScrollButtons()]);
    }

    function updateLabels(section, data) {
        var cards = section.querySelectorAll('.sss-card');
        var links = [];
        for (var c = 0; c < cards.length; c++) {
            // TV layout: the card (button) has the label; otherwise its image link.
            links.push(cards[c].hasAttribute('data-sss-href') ? cards[c] : cards[c].querySelector('.cardImageContainer'));
        }
        for (var i = 0; i < links.length && i < data.Studios.length; i++) {
            var label = cardLabel(data.Studios[i], data.ShowItemCounts !== false);
            if (links[i].getAttribute('title') !== label) {
                links[i].setAttribute('title', label);
                links[i].setAttribute('aria-label', label);
            }
        }
    }

    function defaultTextHtml(name) {
        return '<div class="cardText cardDefaultText"><bdi>' + escapeHtml(name) + '</bdi></div>';
    }

    // Row with the markup and classes of the home sections of jellyfin-web: emby-scroller-container, emby-scrollbuttons
    // (previous / next buttons at the top right, only in the desktop layout with a mouse, as emby-scroller does),
    // emby-scroller (padding of the rows) and scrollSlider / itemsContainer.
    // The row scrolls natively (scrollX hiddenScrollX), as emby-scroller does on touch screens: the custom elements of
    // the web client ("is" attribute) are not used, they break when the section is moved (Home Screen Sections).
    function buildSection(apiClient, data) {
        var element = document.createElement('div');
        element.className = 'verticalSection emby-scroller-container sss-section';
        element.setAttribute(SECTION_ATTR, '1');
        var title = data.SectionTitle && String(data.SectionTitle).trim() ? data.SectionTitle : t('title');
        var cards = '';
        for (var i = 0; i < data.Studios.length; i++) {
            cards += cardHtml(apiClient, data.Studios[i], data.ShowItemCounts !== false);
        }
        // Title of the "Latest" rows of the home screen: outside the TV layout, in an "a.sectionTitleTextButton" (their link
        // to the library; here without href, nothing to open), which gives the same space around the title as these rows
        // (the rules of jellyfin-web for these titles depend on the element: "div:not(...) > .sectionTitle-cards").
        var heading = '<h2 class="sectionTitle sectionTitle-cards">' + escapeHtml(title) + '</h2>';
        element.innerHTML = '<div class="sectionTitleContainer sectionTitleContainer-cards padded-left">'
            + (isLayout('tv') ? heading : '<a class="sectionTitleTextButton">' + heading + '</a>')
            + '</div>'
            + (hasScrollButtons()
                ? '<div class="emby-scrollbuttons padded-right sss-scroll-buttons">'
                    + scrollButtonHtml('left', 'chevron_left', t('previous'))
                    + scrollButtonHtml('right', 'chevron_right', t('next'))
                    + '</div>'
                : '')
            + '<div class="emby-scroller scrollX hiddenScrollX smoothScrollX padded-top-focusscale padded-bottom-focusscale sss-scroller">'
            + '<div class="itemsContainer scrollSlider focuscontainer-x">' + cards + '</div>'
            + '</div>';
        // The home screen of the web client calls pause() / resume() on every .itemsContainer of its sections
        // (API of emby-itemscontainer): nothing to do for this static row.
        var slider = element.querySelector('.scrollSlider');
        slider.pause = function () {};
        slider.resume = function () {
            return Promise.resolve();
        };
        element.querySelector('.sss-scroller').addEventListener('scroll', function () {
            updateScrollButtons(element);
        }, { passive: true });
        bindImageFallbacks(element);
        return element;
    }

    function scrollButtonHtml(direction, icon, title) {
        return '<button type="button" data-ripple="false" data-direction="' + direction + '" class="emby-scrollbuttons-button paper-icon-button-light sss-scroll-button" title="' + escapeHtml(title) + '" aria-label="' + escapeHtml(title) + '">'
            + '<span class="material-icons ' + icon + '" aria-hidden="true"></span></button>';
    }

    function scrollerInnerWidth(scroller) {
        var style = window.getComputedStyle(scroller);
        return scroller.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
    }

    // Same rules as emby-scrollbuttons: hidden when everything is visible, disabled at the start / end.
    function updateScrollButtons(section) {
        var scroller = section ? section.querySelector('.sss-scroller') : null;
        var buttons = section ? section.querySelectorAll('.sss-scroll-button') : [];
        if (!scroller || buttons.length !== 2) {
            return;
        }
        var position = Math.abs(scroller.scrollLeft);
        var overflow = scroller.scrollWidth > scroller.clientWidth + 20;
        for (var i = 0; i < 2; i++) {
            buttons[i].classList.toggle('hide', !overflow);
        }
        buttons[0].disabled = position <= 0;
        buttons[1].disabled = position + scroller.clientWidth >= scroller.scrollWidth - 1;
    }

    // Like emby-scrollbuttons: scrolls by the number of cards that fit in the row.
    function scrollRow(section, direction) {
        var scroller = section.querySelector('.sss-scroller');
        var card = scroller ? scroller.querySelector('.sss-card') : null;
        if (!card) {
            return;
        }
        var itemWidth = card.offsetWidth || 1;
        var count = Math.max(1, Math.floor(scrollerInnerWidth(scroller) / itemWidth));
        var rtl = window.getComputedStyle(scroller).direction === 'rtl' ? -1 : 1;
        var delta = count * itemWidth * (direction === 'left' ? -1 : 1) * rtl;
        if (typeof scroller.scrollBy === 'function') {
            scroller.scrollBy({ left: delta, behavior: 'smooth' });
        } else {
            scroller.scrollLeft += delta;
        }
    }

    function bindImageFallbacks(root) {
        // Logos are backgrounds (as in the web client): load them to detect errors.
        var logos = root.querySelectorAll('[data-sss-logo]');
        for (var j = 0; j < logos.length; j++) {
            watchCardLogo(logos[j]);
        }
        var pageLogos = root.querySelectorAll('[data-sss-page-logo]');
        for (var k = 0; k < pageLogos.length; k++) {
            watchPageLogo(pageLogos[k]);
        }
    }

    function watchCardLogo(logo) {
        if (typeof window.Image !== 'function') {
            return;
        }
        var probe = new window.Image();
        probe.onerror = function () {
            var container = logo.parentNode;
            if (!container) {
                return;
            }
            var card = container.closest ? container.closest('.sss-card') : null;
            var name = card ? card.getAttribute('data-studio-name') : '';
            container.removeChild(logo);
            container.className += ' ' + defaultBackgroundClass(name);
            container.insertAdjacentHTML('beforeend', defaultTextHtml(name));
        };
        probe.src = logo.getAttribute('data-sss-logo');
    }

    /** The logo of the studio page is removed when it cannot be loaded. */
    function watchPageLogo(logo) {
        if (typeof window.Image !== 'function') {
            return;
        }
        var probe = new window.Image();
        probe.onerror = function () {
            if (logo.parentNode) {
                logo.parentNode.removeChild(logo);
            }
        };
        probe.src = logo.getAttribute('data-sss-page-logo');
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

        // The data is fetched again regularly: the section is only rebuilt when what it displays changed, otherwise
        // it stays as it is (no reload of the logos, scroll position kept).
        var key = sectionKey(data);
        if (state.sectionEl && state.renderedKey === key) {
            if (state.renderedData !== data) {
                updateLabels(state.sectionEl, data);
                state.renderedData = data;
            }
        } else {
            var previous = state.sectionEl;
            var scroll = previous ? previous.querySelector('.sss-scroller') : null;
            var scrollLeft = scroll ? scroll.scrollLeft : 0;
            state.sectionEl = buildSection(apiClient, data);
            state.renderedData = data;
            state.renderedKey = key;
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
        updateScrollButtons(state.sectionEl);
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

    // The studio page is built like the library pages of jellyfin-web (Movies, Shows) and its home screen, with their
    // classes: a "page libraryPage" (same position under the header and same bottom padding as the native pages), a
    // toolbar, one "verticalSection" per type (sectionTitle of the home rows) and a "vertical-wrap" itemsContainer of
    // portrait cards (markup of cardBuilder: card portraitCard, cardBox, cardScalable, cardPadder-portrait,
    // cardImageContainer, cardIndicators, cardText). It replaces the home page while it is open, as a native page does.

    function isLayout(name) {
        return document.documentElement.classList.contains('layout-' + name);
    }

    function layoutName() {
        return isLayout('tv') ? 'tv' : (isLayout('mobile') ? 'mobile' : (isLayout('desktop') ? 'desktop' : ''));
    }

    // As emby-scroller: scroll buttons in the desktop layout, with a mouse (hasFinePointer of jellyfin-web).
    function hasScrollButtons() {
        if (!isLayout('desktop')) {
            return false;
        }
        return typeof window.matchMedia !== 'function' || window.matchMedia('(pointer: fine)').matches;
    }

    function itemYear(item) {
        var year = item.ProductionYear ? String(item.ProductionYear) : '';
        if (item.Type === 'Series' && item.ProductionYear) {
            var end = item.EndDate ? new Date(item.EndDate).getFullYear() : null;
            year = item.Status === 'Continuing' ? item.ProductionYear + ' -' : (end && end !== item.ProductionYear ? item.ProductionYear + ' - ' + end : year);
        }
        return year;
    }

    // indicators.getPlayedIndicatorHtml of jellyfin-web.
    function indicatorsHtml(item) {
        var userData = item.UserData || {};
        if (item.Type === 'Series' && userData.UnplayedItemCount) {
            return '<div class="cardIndicators"><div class="countIndicator indicator">' + (userData.UnplayedItemCount >= 100 ? '99+' : userData.UnplayedItemCount) + '</div></div>';
        }
        if (userData.Played) {
            return '<div class="cardIndicators"><div class="playedIndicator indicator"><span class="material-icons indicatorIcon check" aria-hidden="true"></span></div></div>';
        }
        return '';
    }

    // Card of cardBuilder (portrait shape). With a mouse or a touch screen, the image and the title are links; in the TV
    // layout, as in the web client, the card is a button (focus ring of the TV layout, "show-focus": no zoom animation,
    // the web client disables it on TVs) opening the item (see onPageClick).
    function itemCardHtml(apiClient, item, serverId, index) {
        var tv = isLayout('tv');
        var tag = item.ImageTags && item.ImageTags.Primary;
        var href = escapeHtml(itemHref(item, serverId));
        var name = escapeHtml(item.Name);
        var icon = '<span class="cardImageIcon material-icons ' + (item.Type === 'Series' ? 'tv' : 'movie') + '" aria-hidden="true"></span>';
        var imageClass = 'cardImageContainer coveredImage cardContent' + (tv ? '' : ' itemAction') + (tag ? '' : ' ' + defaultBackgroundClass(item.Name));
        var image = tag ? ' data-sss-src="' + escapeHtml(imageUrl(apiClient, item.Id, { type: 'Primary', tag: tag, maxWidth: 400, quality: 96 })) + '"' : '';
        // As cardBuilder: "card-hoverable" with the overlay in the desktop layout (hover and keyboard focus).
        var desktop = isLayout('desktop');
        var cardClass = 'card portraitCard card-withuserdata sss-item'
            + (tv ? ' show-focus itemAction' : (desktop ? ' card-hoverable' : ''));
        var prefix = String(item.SortName || item.Name || '').slice(0, 3).toUpperCase();
        var tagName = tv ? 'button' : 'div';
        var title = tv ? name : '<a href="' + href + '" class="itemAction textActionButton" title="' + name + '" data-action="link">' + name + '</a>';
        return '<' + tagName + (tv ? ' type="button" data-action="link" data-sss-href="' + href + '" aria-label="' + name + '"' : '')
            + ' data-index="' + index + '" data-isfolder="' + (item.Type === 'Series') + '" data-serverid="' + escapeHtml(serverId) + '" data-id="' + escapeHtml(item.Id)
            + '" data-type="' + escapeHtml(item.Type) + '" data-prefix="' + escapeHtml(prefix) + '" class="' + cardClass + '">'
            + '<div class="cardBox cardBox-bottompadded"><div class="cardScalable">'
            + '<div class="cardPadder cardPadder-portrait">' + (tag ? icon : '') + '</div>'
            + (tv ? '<div class="' + imageClass + '"' + image + '>' : '<a href="' + href + '" data-action="link" class="' + imageClass + '"' + image + ' aria-label="' + name + '" role="img">')
            + indicatorsHtml(item) + (tag ? '' : icon) + (tv ? '</div>' : '</a>')
            + (desktop ? '<div class="cardOverlayContainer"></div>' : '')
            + '</div>'
            + '<div class="cardText cardTextCentered cardText-first"><bdi>' + title + '</bdi></div>'
            + '<div class="cardText cardTextCentered cardText-secondary"><bdi>' + (escapeHtml(itemYear(item)) || '&nbsp;') + '</bdi></div>'
            + '</div></' + tagName + '>';
    }

    /** Opens the item of a TV card (buttons, as the cards of the web client in the TV layout). */
    function onPageClick(event) {
        var target = event.target;
        while (target && target !== state.page) {
            var href = target.getAttribute && target.getAttribute('data-sss-href');
            if (href) {
                event.preventDefault();
                window.location.hash = href.charAt(0) === '#' ? href.slice(1) : href;
                return;
            }
            target = target.parentNode;
        }
    }

    /**
     * Gives the focus to the studio page when no visible element has it (TV remote: the web client focuses its home view,
     * which the studio page hides).
     */
    function focusPage() {
        var page = state.page;
        if (!page || !page.parentNode || !isLayout('tv') || isHiddenByPlugin(page)) {
            return;
        }
        // Only when nothing visible has the focus: the header of the web client stays reachable with the remote.
        var active = document.activeElement;
        if (active && active !== document.body && active !== document.documentElement && active.offsetParent !== null) {
            return;
        }
        // While loading, nothing (the cards get the focus when they are displayed); without cards, the sort select.
        var loaded = !page.querySelector('.sss-loading');
        var first = page.querySelector('.sss-item') || (loaded ? page.querySelector('.sss-sort-select') : null);
        if (first) {
            try {
                first.focus();
            } catch (e) {
                // Ignored.
            }
        }
    }

    function sectionHtml(apiClient, type, title, items, serverId) {
        var html = '<div class="verticalSection sss-page-section" data-type="' + type + '">'
            + '<div class="sectionTitleContainer sectionTitleContainer-cards padded-left flex align-items-center">'
            + '<h2 class="sectionTitle sectionTitle-cards">' + escapeHtml(title) + '</h2>'
            + countHtml(items.length)
            + '</div>'
            + '<div class="itemsContainer vertical-wrap padded-left padded-right">';
        for (var i = 0; i < items.length; i++) {
            html += itemCardHtml(apiClient, items[i], serverId, i);
        }
        return html + '</div></div>';
    }

    // Number of items: the count indicator of the cards of jellyfin-web ("countIndicator indicator", "99+" above 99, as
    // formatCountIndicator), placed as the buttons next to the section titles ("sectionTitleButton").
    function countHtml(count) {
        return '<div class="countIndicator indicator sectionTitleButton sss-count" title="' + count + '">' + (count >= 100 ? '99+' : String(count)) + '</div>';
    }

    // Message of the library pages without items (NoItemsMessage of jellyfin-web).
    function messageHtml(title, text, className) {
        return '<div class="noItemsMessage centerMessage ' + className + '"><h1>' + escapeHtml(title) + '</h1>' + (text ? '<p>' + escapeHtml(text) + '</p>' : '') + '</div>';
    }

    // Posters are loaded when they come near the screen (the "lazy" images of the web client).
    function loadPosters(root) {
        var images = root.querySelectorAll('[data-sss-src]');
        var show = function (element) {
            var url = element.getAttribute('data-sss-src');
            element.removeAttribute('data-sss-src');
            element.style.backgroundImage = cssUrl(url);
        };
        if (state.posterObserver) {
            state.posterObserver.disconnect();
            state.posterObserver = null;
        }
        if (typeof window.IntersectionObserver !== 'function') {
            for (var i = 0; i < images.length; i++) {
                show(images[i]);
            }
            return;
        }
        var observer = new window.IntersectionObserver(function (entries) {
            for (var j = 0; j < entries.length; j++) {
                if (entries[j].isIntersecting || entries[j].intersectionRatio > 0) {
                    observer.unobserve(entries[j].target);
                    show(entries[j].target);
                }
            }
        }, { rootMargin: '50% 0px' });
        for (var k = 0; k < images.length; k++) {
            observer.observe(images[k]);
        }
        state.posterObserver = observer;
    }

    function sortOptionsHtml() {
        var options = [['name', 'sortName'], ['year', 'sortYear'], ['added', 'sortAdded'], ['rating', 'sortRating']];
        var html = '';
        for (var i = 0; i < options.length; i++) {
            html += '<option value="' + options[i][0] + '">' + escapeHtml(t(options[i][1])) + '</option>';
        }
        return html;
    }

    function ensurePage() {
        if (state.page) {
            return state.page;
        }
        var page = document.createElement('div');
        page.id = 'studiosSectionPage';
        page.className = 'page libraryPage sss-page';
        page.innerHTML = '<div class="flex align-items-center flex-wrap-wrap padded-left padded-right padded-top sss-page-toolbar">'
            + '<button type="button" is="paper-icon-button-light" class="paper-icon-button-light autoSize flex-shrink-zero' + (isLayout('tv') ? ' show-focus' : '') + ' sss-back" title="' + escapeHtml(t('back')) + '" aria-label="' + escapeHtml(t('back')) + '">'
            + '<span class="material-icons arrow_back" aria-hidden="true"></span></button>'
            + '<div class="flex align-items-center flex-grow sss-page-brand"></div>'
            + '<div class="selectContainer selectContainer-inline flex-shrink-zero sss-sort">'
            + '<label class="selectLabel" for="studiosSectionSort">' + escapeHtml(t('sortBy')) + '</label>'
            + '<select id="studiosSectionSort" class="emby-select-withcolor emby-select sss-sort-select">' + sortOptionsHtml() + '</select>'
            + '<div class="selectArrowContainer"><div style="visibility:hidden;display:none;">0</div><span class="selectArrow material-icons keyboard_arrow_down" aria-hidden="true"></span></div>'
            + '</div>'
            + '</div>'
            + '<div class="padded-bottom-page sss-page-body"></div>';
        page.querySelector('.sss-back').addEventListener('click', closePage);
        page.addEventListener('click', onPageClick);
        page.querySelector('.sss-sort-select').addEventListener('change', function (event) {
            state.pageSort = event.target.value;
            renderPageContent();
        });
        state.page = page;
        return page;
    }

    /**
     * The home page the studio page replaces: the displayed one. The web client hides the other views with the "hide"
     * class; the studio page hides the displayed home page with other classes (see setHiddenByPlugin), so the views stay
     * managed by the web client. In the legacy layout (TV), every URL has its own view: "#/home?studiosSection=..." is a
     * new home view, the previous one being hidden by the web client.
     */
    function findHomePage() {
        var pages = document.querySelectorAll('.homePage');
        var current = null;
        var hidden = null;
        for (var i = 0; i < pages.length; i++) {
            if (pages[i].classList.contains('hide') || isInHiddenAncestor(pages[i].parentElement)) {
                continue;
            }
            if (isHiddenByPlugin(pages[i])) {
                hidden = pages[i];
            } else {
                current = pages[i];
            }
        }
        return current || hidden;
    }

    /** Shows again the home pages hidden by the studio page (except the one given). */
    function restoreHomePages(keep) {
        var pages = document.querySelectorAll('.homePage[' + HIDDEN_ATTR + ']');
        for (var i = 0; i < pages.length; i++) {
            if (pages[i] !== keep) {
                setHiddenByPlugin(pages[i], false);
            }
        }
        if (state.hiddenHome !== keep) {
            state.hiddenHome = keep || null;
        }
    }

    /**
     * True when the web client displays another view than the home page next to it: when "Back" is pressed while an item
     * opens, its router can leave the details view displayed with the URL of the studio page (it does the same with its
     * own pages). The studio page is never displayed over another view.
     */
    function isOtherViewDisplayed(home) {
        var views = home.parentNode ? home.parentNode.children : [];
        for (var i = 0; i < views.length; i++) {
            var view = views[i];
            if (view === home || view === state.page || !view.classList || !view.classList.contains('page')
                || view.classList.contains('hide') || isHiddenByPlugin(view)) {
                continue;
            }
            if (typeof window.getComputedStyle !== 'function' || window.getComputedStyle(view).display !== 'none') {
                return true;
            }
        }
        return false;
    }

    /** Displays the studio page only while the web client displays the home view it replaces. */
    function setPageActive(active) {
        setHiddenByPlugin(state.page, !active);
    }

    /** Puts the studio page in place of the home page (again when the web client renders a new home page). */
    function attachPage() {
        var page = state.page;
        var home = findHomePage();
        if (!page) {
            return;
        }
        if (!home || !home.parentNode) {
            setPageActive(false);
            return;
        }
        setPageActive(!isOtherViewDisplayed(home));
        if (home !== state.hiddenHome || !isHiddenByPlugin(home)) {
            restoreHomePages(home);
            setHiddenByPlugin(home, true);
            state.hiddenHome = home;
        }
        // Positioned as the views of the web client (absolute "mainAnimatedPage" views, the document scrolls).
        var animated = home.classList.contains('mainAnimatedPage');
        if (page.classList.contains('mainAnimatedPage') !== animated) {
            page.classList.toggle('mainAnimatedPage', animated);
        }
        if (page.parentNode !== home.parentNode || page.previousSibling !== home) {
            home.parentNode.insertBefore(page, home.nextSibling);
        }
        syncPageOffset();
        focusPage();
    }

    /** TV remote: the focus must not stay in (or go to) the home page hidden by the studio page. */
    function onFocusIn(event) {
        var home = state.hiddenHome;
        if (state.page && home && event.target && home.contains(event.target)) {
            focusPage();
        }
    }

    /**
     * The studio page starts where the home page it replaces starts: same space under the header as the home page, whatever
     * the layout (modern, legacy, TV), the app (browser, mobile apps) and the order in which the web client loaded its
     * styles (the padding of "libraryPage" differs between them).
     */
    function syncPageOffset() {
        var page = state.page;
        var home = state.hiddenHome;
        if (!page || !home || typeof window.getComputedStyle !== 'function') {
            return;
        }
        var offset = window.getComputedStyle(home).paddingTop;
        if (offset && page.style.getPropertyValue('padding-top') !== offset) {
            page.style.setProperty('padding-top', offset, 'important');
        }
    }

    function renderPageContent() {
        var apiClient = getApiClient();
        var page = state.page;
        if (!apiClient || !page || !state.pageData) {
            return;
        }
        var data = state.pageData;
        var studio = data.Studio || {};
        var brand = page.querySelector('.sss-page-brand');
        var movies = sortItems(data.Movies || [], state.pageSort);
        var series = sortItems(data.Series || [], state.pageSort);
        // Logo and name of the studio as a list item of jellyfin-web (listItemImage, listItemBody), with the count.
        brand.innerHTML = pageLogoHtml(apiClient, studio)
            + '<div class="listItemBody"><div class="flex align-items-center">'
            + '<h1 class="sectionTitle sss-page-title">' + escapeHtml(studio.Name) + '</h1>'
            + countHtml(movies.length + series.length)
            + '</div></div>';
        bindImageFallbacks(brand);
        page.querySelector('.sss-sort-select').value = state.pageSort;
        var serverId = getServerId(apiClient);
        var body = page.querySelector('.sss-page-body');
        if (!movies.length && !series.length) {
            body.innerHTML = messageHtml(t('nothingHere'), t('noItems'), 'sss-empty');
            return;
        }
        // As the rows of the home screen, a type without items is not displayed.
        body.innerHTML = (movies.length ? sectionHtml(apiClient, 'Movie', t('moviesHeader'), movies, serverId) : '')
            + (series.length ? sectionHtml(apiClient, 'Series', t('seriesHeader'), series, serverId) : '');
        loadPosters(body);
        focusPage();
    }

    function openPage(apiClient, studioId) {
        if (state.pageStudioId === studioId && state.page) {
            attachPage();
            return;
        }
        var opening = !state.page;
        state.pageStudioId = studioId;
        state.pageData = null;
        var page = ensurePage();
        if (opening) {
            state.homeScroll = window.pageYOffset || 0;
        }
        page.querySelector('.sss-page-brand').innerHTML = '';
        page.querySelector('.sss-page-body').innerHTML = '<div class="centerMessage sss-loading">' + escapeHtml(t('loading')) + '</div>';
        attachPage();
        if (typeof window.scrollTo === 'function') {
            try {
                window.scrollTo(0, 0);
            } catch (e) {
                // Not implemented (tests).
            }
        }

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
            page.querySelector('.sss-page-body').innerHTML = messageHtml(t('error'), '', 'sss-error');
            focusPage();
        });
    }

    function hidePage() {
        state.pageStudioId = null;
        state.pageData = null;
        if (state.posterObserver) {
            state.posterObserver.disconnect();
            state.posterObserver = null;
        }
        if (state.page && state.page.parentNode) {
            state.page.parentNode.removeChild(state.page);
        }
        state.page = null;
        var restored = state.hiddenHome;
        restoreHomePages(null);
        // Back to the home screen: its scroll position (not when leaving for another screen).
        if (restored && state.homeScroll && parseRoute(window.location.hash) && typeof window.scrollTo === 'function') {
            var top = state.homeScroll;
            window.setTimeout(function () {
                try {
                    window.scrollTo(0, top);
                } catch (e) {
                    // Not implemented (tests).
                }
            }, 0);
        }
        state.homeScroll = 0;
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
                var href = target.getAttribute('data-sss-href');
                if (href) {
                    event.preventDefault();
                    window.location.hash = href.slice(1);
                }
                return;
            }
            if (target.classList && target.classList.contains('sss-scroll-button')) {
                var section = target.closest ? target.closest('.sss-section') : null;
                if (section && !target.disabled) {
                    scrollRow(section, target.getAttribute('data-direction'));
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
            return;
        }
        if (state.page) {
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

    function start() {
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
        document.addEventListener('focusin', onFocusIn);
        document.addEventListener('click', onClick, true);
        window.addEventListener('resize', function () {
            syncPageOffset();
            updateScrollButtons(state.sectionEl);
        }, { passive: true });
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
