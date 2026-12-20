"""The preferences cache (app-preferences.js _cachedPreferences): a redraw
asks for the preferences a few thousand times, so the record is built once
and kept until something could change it. Two things hold:

- a preference changed anywhere (the Preferences dialog's Save, the
  server's copy arriving, the stored record changed in place) shows on the
  very next read and the very next render, as it did when every read
  built the record afresh;
- one render builds the record once, however many times it is read.

Counts, never timings.

Run locally (each session takes its own free port, so it runs beside any
other):
    python3 -m pytest tests/test_preferences_cache.py -v --browser chromium
"""

import pytest
from app_dialogs import answer_app_dialog  # noqa: E402
from conftest import open_app


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project (and its preferences) the way this
    module found them."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1440, 'height': 900})
    context.add_init_script("try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg, errors
    context.close()


def _tab(pg, mode):
    pg.evaluate("""(mode) => document.querySelector(
        '#view-tabs .view-tab[data-mode="' + mode + '"]').click()""", mode)
    pg.wait_for_timeout(300)


def _set(pg, field_id, value):
    el = pg.locator(f'#{field_id}')
    if el.evaluate('e => e.tagName') == 'SELECT':
        el.select_option(value)
    else:
        el.fill(str(value))
    el.dispatch_event('input')
    el.dispatch_event('change')


def _save_preferences(pg, fields, section):
    """Open the Preferences dialog, set FIELDS on the SECTION tab, Save."""
    pg.evaluate("() => window.app.openPreferencesModal()")
    pg.wait_for_timeout(300)
    pg.locator(f'#preferences-modal .pm-tabstrip .view-tab[data-key="{section}"]').click()
    pg.wait_for_timeout(150)
    for field_id, value in fields:
        _set(pg, field_id, value)
    pg.locator('#preferences-save').click()
    pg.wait_for_timeout(600)
    if pg.locator('#cable-unit-offer-modal').count():
        answer_app_dialog(pg, accept=False)


# Every canvas font one render sets, read off the 2D context.
FONTS_IN_A_RENDER = """() => {
    const proto = CanvasRenderingContext2D.prototype;
    const d = Object.getOwnPropertyDescriptor(proto, 'font');
    const seen = new Set();
    Object.defineProperty(proto, 'font', { configurable: true, get: d.get,
        set(v) { seen.add(String(v)); d.set.call(this, v); } });
    try { window.canvasRenderer.render(); } finally { Object.defineProperty(proto, 'font', d); }
    return [...seen];
}"""


def test_one_render_builds_the_preferences_once(page):
    """Every read in one render shares one built record: the defaults
    (and the shipped Quick Palettes' color math under them) run once a
    render, not once a read. The next render builds it once again."""
    pg, errors = page
    _tab(pg, 'data-flow')
    out = pg.evaluate("""() => {
        const a = window.app, proto = Object.getPrototypeOf(a);
        const names = ['getPreferences', 'getPreferencesDefaults', 'getProjectFont', '_buildPreferences'];
        const orig = {}, n = {};
        for (const k of names) {
            orig[k] = proto[k]; n[k] = 0;
            proto[k] = function (...args) { n[k]++; return orig[k].apply(this, args); };
        }
        const per = [];
        try {
            for (let i = 0; i < 2; i++) {
                for (const k of names) n[k] = 0;
                window.canvasRenderer.render();
                // and reads outside the render, after it, share it too
                for (let j = 0; j < 50; j++) { a.getPreferences(); a.getProjectFont(); }
                per.push(Object.assign({}, n));
            }
        } finally { for (const k of names) proto[k] = orig[k]; }
        return per;
    }""")
    for counts in out:
        reads = counts['getPreferences'] + counts['getProjectFont']
        assert reads > 100, counts
        assert counts['getPreferencesDefaults'] == 1, counts
        assert counts['_buildPreferences'] == 1, counts
    assert not errors, errors


def test_each_caller_gets_its_own_copy(page):
    """A caller that changes the record it was handed never changes what
    the next caller reads: the cache hands out copies."""
    pg, errors = page
    out = pg.evaluate("""async () => {
        const a = window.app;
        const first = a.getPreferences();
        const font = first.font, width = first.rasterWidth;
        first.font = 'Changed By A Caller';
        first.rasterWidth = 12345;
        const second = a.getPreferences();
        const m = await import('/static/js/quick-palettes.js');
        const pal = m.shippedQuickPalettes();
        const was = pal[0][0];
        pal[0][0] = '#000000';
        pal.length = 2;
        const again = m.shippedQuickPalettes();
        return { same: first === second, font: second.font === font, width: second.rasterWidth === width,
                 projectFont: a.getProjectFont() === (font || 'Arial'),
                 palette: again.length === 8 && again[0][0] === was,
                 defaults: a.getPreferencesDefaults().quickPaletteColors[0][0] === was };
    }""")
    assert out == {'same': False, 'font': True, 'width': True, 'projectFont': True,
                   'palette': True, 'defaults': True}, out
    assert not errors, errors


def test_a_font_saved_in_preferences_draws_on_the_next_render(page):
    pg, errors = page
    _tab(pg, 'pixel-map')
    before = pg.evaluate("() => window.app.getProjectFont()")
    want = pg.evaluate("""(cur) => [...document.querySelectorAll('#pref-font option')]
        .map(o => o.value).find(v => v && v !== cur && v.toLowerCase() !== cur.toLowerCase())""", before)
    if not want:
        pg.evaluate("() => window.app.openPreferencesModal()")
        pg.wait_for_timeout(300)
        want = pg.evaluate("""(cur) => [...document.querySelectorAll('#pref-font option')]
            .map(o => o.value).find(v => v && v.toLowerCase() !== cur.toLowerCase())""", before)
        pg.evaluate("() => document.getElementById('preferences-cancel').click()")
        pg.wait_for_timeout(200)
    assert want, 'no other font to pick'
    pg.evaluate(FONTS_IN_A_RENDER)  # the record is cached now
    _save_preferences(pg, [('pref-font', want)], 'look')
    # straight after Save, before any render: the read is current
    assert pg.evaluate("() => window.app.getProjectFont()") == want
    fonts = pg.evaluate(FONTS_IN_A_RENDER)
    assert any(want in f for f in fonts), (want, fonts)
    assert not any(before in f and want not in f for f in fonts if before != 'Arial'), fonts
    # and back
    _save_preferences(pg, [('pref-font', before)], 'look')
    assert pg.evaluate("() => window.app.getProjectFont()") == before
    fonts = pg.evaluate(FONTS_IN_A_RENDER)
    assert not any(want in f for f in fonts), fonts
    assert not errors, errors


def test_a_palette_saved_in_preferences_shows_at_once(page):
    pg, errors = page
    _tab(pg, 'pixel-map')
    pg.evaluate("() => window.app.getQuickPalettes()")  # cached now
    _save_preferences(pg, [('pref-quick-palette-source', 'custom'),
                           ('pref-quick-palette-1a', '#123456'),
                           ('pref-quick-palette-1b', '#abcdef')], 'palettes')
    got = pg.evaluate("""() => { const s = window.app._qpState(); const shift = s.shift; s.shift = 0;
        try { return window.app.getQuickPalettes()[0]; } finally { s.shift = shift; } }""")
    assert got == ['#123456', '#ABCDEF'], got
    pg.evaluate("() => window.canvasRenderer.render()")
    assert pg.evaluate("() => window.app.getPreferences().quickPaletteColors[0]") == ['#123456', '#ABCDEF']
    _save_preferences(pg, [('pref-quick-palette-source', 'auto')], 'palettes')
    assert pg.evaluate("() => window.app.getPreferences().quickPaletteSource") == 'auto'
    assert not errors, errors


def test_a_jumper_length_saved_in_preferences_reads_at_once(page):
    """A screen with no jumper lengths of its own reads the preference:
    a new length shows on the very next read, render or not."""
    pg, errors = page
    _tab(pg, 'data-flow')
    read = """() => { const a = window.app;
        const s = a.project.layers.find(l => (l.type || 'screen') === 'screen');
        const own = {}; for (const k of Object.keys(s)) if (/Jump/.test(k)) { own[k] = s[k]; delete s[k]; }
        try { return { unit: a.cableUnit(), lengths: a.screenJumperLengths(s) }; }
        finally { Object.assign(s, own); } }"""
    first = pg.evaluate(read)
    metric = first['unit'] == 'm'
    field = 'pref-pull-data-jump-length-m' if metric else 'pref-pull-data-jump-length'
    pg.evaluate("() => window.canvasRenderer.render()")  # cached now
    _save_preferences(pg, [(field, 17)], 'pull')
    after = pg.evaluate(read)
    assert after['lengths']['data']['v'] == 17, (first, after)
    pg.evaluate("() => window.canvasRenderer.render()")
    assert pg.evaluate(read)['lengths']['data']['v'] == 17
    _save_preferences(pg, [(field, first['lengths']['data']['v'])], 'pull')
    assert pg.evaluate(read)['lengths'] == first['lengths']
    assert not errors, errors


def test_the_server_s_copy_and_a_change_in_place_both_show(page):
    """The record the server sends (preferences_updated assigns it) shows
    on the next read with no render between; one changed in place, or the
    browser's stored copy before the server's arrives, shows on the next
    render."""
    pg, errors = page
    out = pg.evaluate("""() => {
        const a = window.app;
        const keep = a._serverPreferences;
        let stored = null;
        try { stored = localStorage.getItem('appPreferences'); } catch (e) {}
        const res = {};
        try {
            a.getProjectFont();
            a._serverPreferences = Object.assign({}, keep || {}, { font: 'Server Font' });
            res.assigned = a.getProjectFont();
            a._serverPreferences.font = 'In Place Font';
            window.canvasRenderer.render();
            res.inPlace = a.getProjectFont();
            a._serverPreferences = {};
            localStorage.setItem('appPreferences', JSON.stringify({ font: 'Stored Font', columns: 3 }));
            window.canvasRenderer.render();
            res.stored = [a.getProjectFont(), a.getPreferences().columns];
        } finally {
            a._serverPreferences = keep;
            if (stored == null) localStorage.removeItem('appPreferences');
            else localStorage.setItem('appPreferences', stored);
        }
        res.back = a.getProjectFont() === ((keep && keep.font) || a.getPreferences().font || 'Arial');
        return res;
    }""")
    assert out == {'assigned': 'Server Font', 'inPlace': 'In Place Font',
                   'stored': ['Stored Font', 3], 'back': True}, out
    assert not errors, errors


def test_a_view_move_keeps_the_record_and_a_write_between_still_shows(page):
    """A pass that only moves the view (renderView: pan, wheel zoom) keeps
    the record the pass before built, as it keeps the Power plan; a
    preference written between still shows on that very pass, and the
    plan stamp moves with it."""
    pg, errors = page
    _tab(pg, 'power')
    out = pg.evaluate("""() => {
        const a = window.app, R = window.canvasRenderer, proto = Object.getPrototypeOf(a);
        const orig = proto._buildPreferences;
        let built = 0;
        proto._buildPreferences = function (...args) { built++; return orig.apply(this, args); };
        const keep = a._serverPreferences;
        const fonts = [];
        const d = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'font');
        const res = {};
        try {
            R.render();
            built = 0;
            R.renderView(); R.renderView();
            res.viewBuilt = built;
            const stamp = R._planStamp(a).slice();
            a._serverPreferences = Object.assign({}, keep || {}, { font: 'View Pass Font' });
            res.stampMoved = R._planStamp(a).some((v, i) => v !== stamp[i]);
            Object.defineProperty(CanvasRenderingContext2D.prototype, 'font', { configurable: true, get: d.get,
                set(v) { fonts.push(String(v)); d.set.call(this, v); } });
            try { R.renderView(); } finally { Object.defineProperty(CanvasRenderingContext2D.prototype, 'font', d); }
            res.font = a.getProjectFont();
        } finally {
            proto._buildPreferences = orig;
            a._serverPreferences = keep;
            R.render();
        }
        res.drawn = fonts.some(f => f.includes('View Pass Font'));
        return res;
    }""")
    assert out == {'viewBuilt': 0, 'stampMoved': True, 'font': 'View Pass Font', 'drawn': True}, out
    assert not errors, errors
