"""A slider's bubble and its colored bar always show the slider's own value.

theme.js turns every range input into a labeled bar: a colored fill and a
bubble with the number. They were painted only when the slider was dragged, so
when the app set the slider (another logo picked, a scale typed in the field
beside it, an undo) the bubble went on showing the old number: Scale (%) read
31 while the bubble read 58, the scale of the logo picked before.

Run locally:
    python -m pytest tests/test_slider_bubbles.py -v -p no:cacheprovider --browser chromium
"""

import pytest

from conftest import open_app, replaces_show

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 1000})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg
    assert errors == [], errors
    context.close()


# Two logos, at 58 % and 31 %, the second at 40 % opacity.
TWO_LOGOS_JS = replaces_show("""async () => {
    const app = window.app;
    const send = (method, url, body) => fetch(url, { method,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
    const project = await (await fetch('/api/project')).json();
    project.layers = [];
    project.groups = [];
    await send('PUT', '/api/project', project);
    await new Promise(k => setTimeout(k, 500));
    const c = document.createElement('canvas');
    c.width = c.height = 40;
    c.getContext('2d').fillRect(0, 0, 40, 40);
    for (const name of ['One', 'Two']) {
        await send('POST', '/api/layer/add-image', { name, imageData: c.toDataURL('image/png'),
            imageWidth: 40, imageHeight: 40, offset_x: 0, offset_y: 0 });
    }
    app.project = await (await fetch('/api/project')).json();
    app.dedupeProjectLayers('slider_bubbles');
    const logos = app.project.layers.filter(l => l.type === 'image');
    logos[0].imageScale = 0.58;
    logos[1].imageScale = 0.31;
    logos[1].imageOpacity = 40;
    app.updateLayers(logos);
    app.renderLayers();
    app.selectLayer(logos[0]);
    app.saveState('Two logos');
    return logos.map(l => l.id);
}""")

READ_JS = """(id) => {
    const r = document.getElementById(id);
    const wrap = r.closest('.ps-slider-wrap');
    const min = parseFloat(r.min), max = parseFloat(r.max);
    const fill = /([\\d.]+)%/.exec(r.style.background);
    return { value: r.value, bubble: wrap.querySelector('.ps-slider-val').textContent,
             fill: Math.round(parseFloat(fill[1])), want: Math.round((r.value - min) / (max - min) * 100) };
}"""


def shows(page, slider, value):
    out = page.evaluate(READ_JS, slider)
    assert out['value'] == str(value), out
    assert out['bubble'] == str(value), f'the bubble shows an old number: {out}'
    assert out['fill'] == out['want'], f'the colored bar shows an old value: {out}'


def pick(page, layer_id):
    page.evaluate("(id) => window.app.selectLayer(window.app.project.layers.find(l => l.id === id))", layer_id)


def test_the_bubble_follows_the_logo_you_pick(page):
    one, two = page.evaluate(TWO_LOGOS_JS)
    shows(page, 'image-scale-range', 58)
    shows(page, 'image-opacity-range', 100)
    pick(page, two)
    shows(page, 'image-scale-range', 31)
    shows(page, 'image-opacity-range', 40)
    pick(page, one)
    shows(page, 'image-scale-range', 58)


def test_the_bubble_follows_a_typed_scale_and_its_undo(page):
    one, _ = page.evaluate(TWO_LOGOS_JS)
    page.wait_for_timeout(300)
    before = page.evaluate("() => window.app.historyIndex")
    field = page.locator('#image-scale')
    field.fill('120')
    shows(page, 'image-scale-range', 120)
    field.press('Enter')
    # the typed scale is its own undo step, with no save left waiting
    page.wait_for_function(
        "(n) => window.app.historyIndex === n + 1 && !window.app._saveStateTimer", arg=before)
    page.evaluate("() => window.app.undo()")
    page.wait_for_function(
        "(id) => window.app.project.layers.find(l => l.id === id).imageScale === 0.58", arg=one)
    page.wait_for_function("() => document.getElementById('image-scale-range').value === '58'")
    shows(page, 'image-scale-range', 58)


def test_every_slider_follows_a_value_the_app_sets_and_no_edit_is_made(page):
    """The gradient sliders and the rest: set from code, painted at once, with
    no event sent, so nothing is saved and nothing lands in the history."""
    out = page.evaluate("""() => {
        const out = [];
        const steps = window.app.history.length;
        let events = 0;
        const count = () => { events++; };
        document.querySelectorAll('input[type="range"][data-ps-slider="1"]').forEach(r => {
            const was = r.value;
            const v = String(Number(r.min) + Number(r.step || 1) * 3);
            ['input', 'change'].forEach(e => r.addEventListener(e, count));
            r.value = v;
            out.push({ id: r.id, value: r.value, want: v,
                       bubble: r.closest('.ps-slider-wrap').querySelector('.ps-slider-val').textContent });
            r.value = was;
            ['input', 'change'].forEach(e => r.removeEventListener(e, count));
        });
        return { out, events, steps: window.app.history.length - steps };
    }""")
    ids = {s['id'] for s in out['out']}
    assert {'image-scale-range', 'image-opacity-range', 'gradient-angle', 'gradient-opacity'} <= ids, ids
    assert [s for s in out['out'] if not s['value'] == s['want'] == s['bubble']] == []
    assert out['events'] == 0 and out['steps'] == 0, out


def test_a_drag_still_paints_the_bubble(page):
    page.evaluate(TWO_LOGOS_JS)
    box = page.locator('#image-scale-range').bounding_box()
    y = box['y'] + box['height'] / 2
    page.mouse.move(box['x'] + box['width'] * 0.3, y)
    page.mouse.down()
    page.mouse.move(box['x'] + box['width'] * 0.6, y, steps=4)
    page.mouse.up()
    out = page.evaluate(READ_JS, 'image-scale-range')
    assert int(out['value']) > 200 and out['bubble'] == out['value'] and out['fill'] == out['want'], out
