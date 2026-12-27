import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { configPageHtml, tick, track, closeAll, waitFor } from './helpers.mjs';

afterEach(closeAll);

/** Classes of jellyfin-web used by the settings page (dashboard pages, forms, list views, banners, layout utilities). */
const CONFIG_PAGE_CLASSES = new Set(['page', 'type-interior', 'pluginConfigurationPage', 'content-primary', 'verticalSection',
    'verticalSection-extrabottompadding', 'sectionTitle', 'infoBanner', 'checkboxContainer', 'checkboxContainer-withDescription',
    'emby-checkbox-label', 'inputContainer', 'inputLabel', 'inputLabelUnfocused', 'fieldDescription', 'selectContainer', 'selectLabel',
    'emby-select-withcolor', 'emby-select', 'raised', 'emby-button', 'button-submit', 'block', 'paperList', 'listItem',
    'listItem-border', 'listItemIcon', 'listItemBody', 'listItemBodyText', 'secondary', 'paper-icon-button-light', 'autoSize',
    'material-icons', 'business', 'arrow_upward', 'arrow_downward', 'delete', 'inlineForm', 'padded-left', 'padded-right',
    'padded-bottom', 'flex', 'flex-wrap-wrap', 'align-items-center', 'hide']);

const PLUGIN_ID = '5f8e3c1a-4b7d-4e2a-9c6f-1d3b8a7e2f40';

const DEFAULT_STUDIOS = [
    { Id: 'disney', Name: 'Disney', Patterns: 'Walt Disney Pictures;Disney', LogoUrl: '', Color: '#0b1f6b', Enabled: true },
    { Id: 'netflix', Name: 'Netflix', Patterns: 'Netflix', LogoUrl: '', Color: '#e50914', Enabled: true },
    { Id: 'a24', Name: 'A24', Patterns: 'A24', LogoUrl: '', Color: '#000000', Enabled: true }
];

function storedConfiguration() {
    return {
        Enabled: true,
        SectionTitle: 'Studios',
        SectionPosition: 0,
        HideEmptyStudios: true,
        ShowItemCounts: true,
        InjectionMode: 'Auto',
        Studios: DEFAULT_STUDIOS.map((s) => ({ ...s }))
    };
}

/**
 * Loads the configuration page like the dashboard does, with the globals of jellyfin-web
 * (ApiClient, Dashboard), then fires "pageshow".
 */
async function openConfigPage(configuration = storedConfiguration()) {
    const calls = { updates: [], ajax: [], getJSON: [], loading: [] };
    const dom = track(new JSDOM(configPageHtml(), {
        url: 'http://localhost/web/#/configurationpage?name=Studios%20Section',
        runScripts: 'dangerously',
        pretendToBeVisual: true,
        beforeParse(window) {
            window.confirm = () => true;
            window.Dashboard = {
                showLoadingMsg: () => calls.loading.push('show'),
                hideLoadingMsg: () => calls.loading.push('hide'),
                processPluginConfigurationUpdateResult: (result) => calls.loading.push('saved:' + result)
            };
            window.ApiClient = {
                getUrl: (path) => 'http://localhost/' + path,
                getPluginConfiguration: (id) => {
                    assert.equal(id, PLUGIN_ID);
                    return Promise.resolve(JSON.parse(JSON.stringify(configuration)));
                },
                updatePluginConfiguration: (id, config) => {
                    assert.equal(id, PLUGIN_ID);
                    calls.updates.push(JSON.parse(JSON.stringify(config)));
                    configuration = config;
                    return Promise.resolve('ok');
                },
                getJSON: (url) => {
                    calls.getJSON.push(url);
                    if (url.endsWith('StudiosSection/Status')) {
                        return Promise.resolve({ Method: 'FileTransformation', Message: 'Injected with the File Transformation plugin.', FileTransformationAvailable: true });
                    }
                    if (url.endsWith('StudiosSection/DefaultStudios')) {
                        return Promise.resolve(DEFAULT_STUDIOS.map((s) => ({ ...s })));
                    }
                    if (url.endsWith('StudiosSection/LibraryStudios')) {
                        return Promise.resolve([{ Name: 'Pixar', ItemCount: 3, StudioIds: ['disney'] }, { Name: 'Gaumont', ItemCount: 1, StudioIds: [] }]);
                    }
                    return Promise.reject(new Error('unexpected ' + url));
                },
                ajax: (request) => {
                    calls.ajax.push(request);
                    return Promise.resolve({ MatchedStudioNames: ['Walt Disney Pictures', 'Disney+'], ItemCount: 7 });
                }
            };
        }
    }));
    const page = dom.window.document.querySelector('#StudiosSectionConfigPage');
    page.dispatchEvent(new dom.window.Event('pageshow'));
    await waitFor(() => page.querySelectorAll('.sss-cfg-studio').length > 0 || configuration.Studios.length === 0, 'studios rendered');
    await tick(20);
    return { dom, page, calls, document: dom.window.document };
}

function rows(page) {
    return Array.from(page.querySelectorAll('.sss-cfg-studio'));
}

async function save(dom, page, calls) {
    const count = calls.updates.length;
    page.querySelector('#StudiosSectionConfigForm').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
    await waitFor(() => calls.updates.length > count, 'configuration saved');
    return calls.updates[calls.updates.length - 1];
}

test('pageshow fills the form with the stored configuration', async () => {
    const { page, calls } = await openConfigPage();
    assert.equal(page.querySelector('#Enabled').checked, true);
    assert.equal(page.querySelector('#SectionTitle').value, 'Studios');
    assert.equal(page.querySelector('#SectionPosition').value, '0');
    assert.equal(page.querySelector('#HideEmptyStudios').checked, true);
    assert.equal(page.querySelector('#ShowItemCounts').checked, true);
    assert.equal(page.querySelector('#InjectionMode').value, 'Auto');

    const studioRows = rows(page);
    assert.equal(studioRows.length, 3);
    assert.equal(studioRows[0].querySelector('.sss-cfg-name').value, 'Disney');
    assert.equal(studioRows[0].querySelector('.sss-cfg-patterns').value, 'Walt Disney Pictures;Disney');
    assert.equal(studioRows[0].querySelector('.sss-cfg-color-text').value, '#0b1f6b');
    assert.equal(studioRows[0].querySelector('.sss-cfg-enabled-input').checked, true);
    assert.ok(studioRows[0].querySelector('.sss-cfg-up').disabled);
    assert.ok(studioRows[2].querySelector('.sss-cfg-down').disabled);

    // Fields of the dashboard forms of jellyfin-web, in a list item panel per studio.
    const disney = studioRows[0];
    assert.ok(disney.classList.contains('paperList'));
    assert.equal(disney.querySelector('.listItem > .listItemBody > .listItemBodyText.sss-cfg-title').textContent, 'Disney');
    assert.equal(disney.querySelector('.sss-cfg-state').textContent, 'Displayed on the home screen');
    for (const [name, icon] of [['up', 'arrow_upward'], ['down', 'arrow_downward'], ['remove', 'delete']]) {
        const button = disney.querySelector('.listItem > button.paper-icon-button-light.sss-cfg-' + name);
        assert.equal(button.getAttribute('is'), 'paper-icon-button-light');
        assert.ok(button.querySelector('.material-icons.' + icon));
    }
    for (const name of ['name', 'patterns', 'logo', 'color-text']) {
        const input = disney.querySelector('.inputContainer > input.sss-cfg-' + name);
        assert.equal(input.getAttribute('is'), 'emby-input');
        assert.ok(input.getAttribute('label'));
    }
    assert.equal(disney.querySelector('.inlineForm .inputContainer > input.sss-cfg-color-picker').getAttribute('type'), 'color');
    assert.equal(disney.querySelector('.checkboxContainer .emby-checkbox-label > input.sss-cfg-enabled-input').getAttribute('is'), 'emby-checkbox');
    assert.ok(disney.querySelector('.sss-cfg-preview.fieldDescription.hide'));
    assert.equal(disney.querySelector('.listItemIcon').style.backgroundColor, 'rgb(11, 31, 107)');

    // No stylesheet: only the classes of jellyfin-web ("sss-cfg-..." classes only mark elements for the script).
    assert.equal(page.querySelectorAll('style').length, 0);
    for (const element of page.querySelectorAll('[class]')) {
        for (const name of element.classList) {
            assert.ok(CONFIG_PAGE_CLASSES.has(name) || name.startsWith('sss-cfg-'), 'class of jellyfin-web: ' + name);
        }
    }
    assert.ok(page.querySelector('#sssInjectionStatus').classList.contains('infoBanner'));

    await waitFor(() => page.querySelector('#sssInjectionStatus').getAttribute('data-method') === 'FileTransformation', 'status');
    assert.match(page.querySelector('#sssInjectionStatus').textContent, /installed/);
    assert.deepEqual(calls.loading.slice(0, 2), ['show', 'hide']);
});

test('saving keeps the unchanged configuration identical', async () => {
    const { dom, page, calls } = await openConfigPage();
    const saved = await save(dom, page, calls);
    assert.deepEqual(saved, storedConfiguration());
    assert.ok(calls.loading.includes('saved:ok'));
});

test('general settings are saved', async () => {
    const { dom, page, calls } = await openConfigPage();
    page.querySelector('#Enabled').checked = false;
    page.querySelector('#SectionTitle').value = '  Mes studios ';
    page.querySelector('#SectionPosition').value = '-5';
    page.querySelector('#HideEmptyStudios').checked = false;
    page.querySelector('#ShowItemCounts').checked = false;
    page.querySelector('#InjectionMode').value = 'IndexHtml';
    const saved = await save(dom, page, calls);
    assert.equal(saved.Enabled, false);
    assert.equal(saved.SectionTitle, 'Mes studios');
    assert.equal(saved.SectionPosition, -1);
    assert.equal(saved.HideEmptyStudios, false);
    assert.equal(saved.ShowItemCounts, false);
    assert.equal(saved.InjectionMode, 'IndexHtml');
});

test('studios can be edited, added, removed and reordered', async () => {
    const { dom, page, calls } = await openConfigPage();

    // Edit Netflix.
    const netflix = rows(page)[1];
    netflix.querySelector('.sss-cfg-patterns').value = 'Netflix;Netflix Animation';
    netflix.querySelector('.sss-cfg-logo').value = 'https://example.org/netflix.png';
    netflix.querySelector('.sss-cfg-enabled-input').checked = false;
    netflix.querySelector('.sss-cfg-enabled-input').dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    assert.equal(netflix.querySelector('.sss-cfg-state').textContent, 'Not displayed');

    // Remove A24.
    rows(page)[2].querySelector('.sss-cfg-remove').click();
    assert.equal(rows(page).length, 2);

    // Add two studios, one with an id that would collide, and an empty row.
    for (let i = 0; i < 3; i++) {
        page.querySelector('#sssAddStudio').click();
    }
    let all = rows(page);
    assert.equal(all.length, 5);
    all[2].querySelector('.sss-cfg-name').value = 'Gaumont';
    all[2].querySelector('.sss-cfg-name').dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert.equal(all[2].querySelector('.sss-cfg-title').textContent, 'Gaumont');
    all[2].querySelector('.sss-cfg-patterns').value = 'Gaumont;Gaumont Film Company';
    all[2].querySelector('.sss-cfg-color-picker').value = '#ff0000';
    all[2].querySelector('.sss-cfg-color-picker').dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    all[3].querySelector('.sss-cfg-name').value = 'Disney';

    // Move Gaumont first.
    rows(page)[2].querySelector('.sss-cfg-up').click();
    rows(page)[1].querySelector('.sss-cfg-up').click();
    assert.equal(rows(page)[0].querySelector('.sss-cfg-name').value, 'Gaumont');

    const saved = await save(dom, page, calls);
    assert.deepEqual(saved.Studios.map((s) => s.Id), ['gaumont', 'disney', 'netflix', 'disney-2']);
    const [gaumont, disney, netflixSaved, disney2] = saved.Studios;
    assert.deepEqual(gaumont, { Id: 'gaumont', Name: 'Gaumont', Patterns: 'Gaumont;Gaumont Film Company', LogoUrl: '', Color: '#ff0000', Enabled: true });
    assert.equal(disney.Patterns, 'Walt Disney Pictures;Disney');
    assert.equal(netflixSaved.Patterns, 'Netflix;Netflix Animation');
    assert.equal(netflixSaved.LogoUrl, 'https://example.org/netflix.png');
    assert.equal(netflixSaved.Enabled, false);
    // A studio without pattern uses its name as pattern.
    assert.equal(disney2.Patterns, 'Disney');

    // The page shows the saved studios (ids included) and saving again is stable.
    all = rows(page);
    assert.equal(all.length, 4);
    const again = await save(dom, page, calls);
    assert.deepEqual(again.Studios, saved.Studios);
});

test('a studio with only a pattern gets a name and an id', async () => {
    const { dom, page, calls } = await openConfigPage({ ...storedConfiguration(), Studios: [] });
    page.querySelector('#sssAddStudio').click();
    rows(page)[0].querySelector('.sss-cfg-patterns').value = 'Canal+;StudioCanal';
    const saved = await save(dom, page, calls);
    assert.deepEqual(saved.Studios, [{ Id: 'canal-plus', Name: 'Canal+', Patterns: 'Canal+;StudioCanal', LogoUrl: '', Color: '', Enabled: true }]);
});

test('every studio can be removed', async () => {
    const { dom, page, calls } = await openConfigPage();
    while (rows(page).length) {
        rows(page)[0].querySelector('.sss-cfg-remove').click();
    }
    const saved = await save(dom, page, calls);
    assert.deepEqual(saved.Studios, []);
});

test('the default studios can be restored', async () => {
    const { dom, page, calls } = await openConfigPage({ ...storedConfiguration(), Studios: [] });
    page.querySelector('#sssResetStudios').click();
    await waitFor(() => rows(page).length === 3, 'default studios');
    const saved = await save(dom, page, calls);
    assert.deepEqual(saved.Studios, DEFAULT_STUDIOS);
});

test('a pattern can be tested against the libraries', async () => {
    const { page, calls } = await openConfigPage();
    const row = rows(page)[0];
    row.querySelector('.sss-cfg-patterns').value = 'Disney;Disney+';
    row.querySelector('.sss-cfg-preview-button').click();
    await waitFor(() => /7 time/.test(row.querySelector('.sss-cfg-preview').textContent), 'preview');
    const request = calls.ajax[0];
    assert.equal(request.type, 'POST');
    assert.equal(request.url, 'http://localhost/StudiosSection/Preview');
    assert.deepEqual(JSON.parse(request.data), { Patterns: 'Disney;Disney+' });
    assert.match(row.querySelector('.sss-cfg-preview').textContent, /Walt Disney Pictures, Disney\+/);
});

test('the studio names of the libraries are listed', async () => {
    const { dom, page } = await openConfigPage();
    const details = page.querySelector('#sssLibraryDetails');
    details.open = true;
    details.dispatchEvent(new dom.window.Event('toggle'));
    await waitFor(() => page.querySelectorAll('#sssLibraryStudios .sss-cfg-library-item').length === 2, 'library studios');
    // List items of jellyfin-web: the name and its number of items, the studios of the section it matches below.
    const items = page.querySelectorAll('#sssLibraryStudios.paperList > .listItem.listItem-border');
    assert.equal(items.length, 2);
    assert.deepEqual([...items[0].querySelectorAll('.listItemBody > .listItemBodyText')].map((e) => e.textContent), ['Pixar (3)', '→ disney']);
    assert.ok(items[1].classList.contains('sss-cfg-unmatched'));
    assert.ok(items[1].querySelector('.listItemBodyText.secondary'));
});

test('studio values are escaped in the form', async () => {
    const evil = { ...storedConfiguration(), Studios: [{ Id: 'x', Name: '"><img src=x onerror="window.pwned=1">', Patterns: '</textarea><img src=x onerror="window.pwned=2">', LogoUrl: '', Color: '', Enabled: true }] };
    const { dom, page, calls } = await openConfigPage(evil);
    await tick(50);
    assert.equal(dom.window.pwned, undefined);
    assert.equal(page.querySelectorAll('#sssStudios img').length, 0);
    const saved = await save(dom, page, calls);
    assert.equal(saved.Studios[0].Name, evil.Studios[0].Name);
    assert.equal(saved.Studios[0].Patterns, evil.Studios[0].Patterns);
});
