"""The hardware tray and its windows in another language (app-dock.js,
app-processors.js, app-network.js, app-beaches.js).

The pretend language (?lang=qps, i18n.py) marks every translated text and
lengthens it by two fifths. The tray of a show with each kind of processor
in it, every window behind a gear, the add lists, a port's editor and the
beaches: no text of theirs is left in English, none is cut off or over
another one, none is read too early or missing from the list.

Run:
    <venv python> scripts/run_tests.py --files tests/test_languages_hardware.py
"""
import json
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'src'))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import replaces_show  # noqa: E402
from test_languages_ui import CUT_JS, _left, _open  # noqa: E402

SEED_JS = replaces_show("""async () => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.fiberCables; delete proj.snakes;
    await j('PUT', '/api/project', proj);
    const wall = {columns: 8, rows: 4, cabinet_width: 200, cabinet_height: 200, powerVoltage: 208,
                  powerAmperage: 12.5, panelWatts: 200, powerFlowPattern: 'tl-h', flowPattern: 'tl-h',
                  processorType: 'novastar-armor'};
    const w1 = await j('POST', '/api/layer/add', {...wall, name: 'W1'});
    const w2 = await j('POST', '/api/layer/add', {...wall, name: 'W2', offset_x: 2000});
    const add = async (deviceId, name) => {
        const st = await j('POST', '/api/processors', {deviceId, name});
        return st.processors[st.processors.length - 1];
    };
    const card = 'novastar-card-h-16xrj45-2xfiber';
    const h9 = await add('novastar-h9', 'N1');
    await j('PUT', `/api/processors/${h9.id}/slots/0`, {deviceId: card});
    let st = await j('PUT', `/api/processors/${h9.id}/slots/1`, {deviceId: card});
    const cards = st.processors.find(p => p.id === h9.id).slots.filter(s => s.card).map(s => s.card.id);
    await j('PUT', `/api/processors/${h9.id}/cards/${cards[1]}`, {name: 'N2'});
    await j('POST', `/api/processors/${h9.id}/cards/${cards[0]}/cvts`, {deviceId: 'novastar-cvt10', pair: false});
    await j('PUT', `/api/processors/${h9.id}`, {redundancy: true});
    const sx = await add('brompton-sx40', 'N3');
    await j('PUT', `/api/processors/${sx.id}`, {redundancy: true});
    await add('brompton-sq200', 'N4');
    await add('novastar-mx40-pro', 'N5');
    // a card in copy mode, whose box brings its backup with it
    const h2 = await add('novastar-h9', 'N6');
    st = await j('PUT', `/api/processors/${h2.id}/slots/0`, {deviceId: 'novastar-card-h-4xfiber'});
    const fiber = `/api/processors/${h2.id}/cards/${st.processors.find(p => p.id === h2.id).slots[0].card.id}`;
    await j('PUT', fiber, {mode: 'copy-backup'});
    await j('POST', `${fiber}/cvts`, {deviceId: 'novastar-cvt10'});
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('hardware_languages_seed');
    await app.refreshProcessors();
    for (const l of [w1, w2]) {
        await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
                                     {layerId: String(l.id), cardId: cards[0]});
    }
    await app.createBeach('B1');
    app.addDistro();
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    app.resetHistory('Hardware Languages Seed');
}""")


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def pretend(e2e_server, pw_browser):
    pg = _open(pw_browser, e2e_server + '/?lang=qps')
    # every text the server sends, for what it words itself
    pg.evaluate("""() => {
        const said = window.__serverSaid = new Set(), get = window.fetch;
        const walk = (v) => { if (typeof v === 'string') said.add(v);
            else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
        window.fetch = async (...args) => {
            const res = await get(...args);
            res.clone().json().then(walk, () => {});
            return res;
        };
    }""")
    pg.evaluate(SEED_JS)
    pg.click('.view-tab[data-mode="data-flow"]')
    pg.wait_for_selector('#hardware-dock-body .hw-dock-proc')
    # (a wider face than this machine's: each has its own system font)
    pg.add_style_tag(content='body * { letter-spacing: 0.6px !important; }')
    yield pg
    assert not pg.errors, pg.errors
    pg.context.close()


# Words from the files these windows share with the others: the cable
# sheets and their snake picker, the fiber modes, the copy outputs, the
# folding sections.
SHARED = ('Cable sheet: ', 'Collapse section', 'Expand section', 'Single mode', 'Multimode', 'PLUGS IN AT',
          'Plugs in at', 'Card RJ45', 'Processor RJ45', 'Breakout box', 'One place per port', 'The port plugs in at ', 'OPT 1: ports ', 'OPT 2: ports ', 'New snake', 'None',
          'The snake this port rides', 'Snake: ')
TYPED = {'B1', 'N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'W1', 'W2'}


def _english(pg, root):
    """What is still English under ROOT, a closed list's choices with it."""
    names = pg.evaluate("""() => {
        const out = [];
        const walk = (v) => { if (typeof v === 'string') out.push(v);
            else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
        walk(window.app._processorsResolved); walk(window.app._processorDevices());
        return out;
    }""")
    choices = pg.evaluate("""(root) => [...document.querySelectorAll(`${root} option`)]
        .filter(o => o.closest('select').getClientRects().length)
        .map(o => o.textContent.trim()).filter(t => /\\p{L}/u.test(t) && !t.includes('«'))""", root)
    left = [t.split(': ', 1)[1] if t.split(': ')[0] in ('title', 'placeholder', 'aria-label') else t
            for t in _left(pg, root)]
    # (a model may stand with its inputs, "CVT4K-S (1 OPT)", or a + ahead)
    known = {n.strip() for n in names}
    return sorted({t for t in left + choices
                   if t not in known | TYPED and t.lstrip('+ ').split(' (1 ')[0] not in known
                   and not any(k and t.lstrip('+ ') in k for k in known) and not t.startswith(SHARED)})


def _open_gear(pg, key):
    pg.evaluate("(k) => document.querySelector(`[data-hwpop=\"${CSS.escape(k)}\"]`).click()", key)
    pg.wait_for_selector('#hw-gear-popover', state='visible')


def test_the_tray_is_translated_and_fits(pretend):
    assert _english(pretend, '#hardware-dock') == []
    assert pretend.evaluate(CUT_JS, '#hardware-dock') == []


def test_every_window_behind_a_gear_is_translated_and_fits(pretend):
    keys = pretend.evaluate("() => [...document.querySelectorAll('#hardware-dock-body [data-hwpop]')].map(e => e.dataset.hwpop)")
    assert {k.split('-')[0] for k in keys} >= {'proc', 'card', 'box', 'addbox', 'addslot'}, keys
    found = {}
    for key in keys:
        _open_gear(pretend, key)
        left, cut = _english(pretend, '#hw-gear-popover'), pretend.evaluate(CUT_JS, '#hw-gear-popover')
        if left or cut:
            found[key] = [left, cut]
        pretend.keyboard.press('Escape')
        pretend.wait_for_selector('#hw-gear-popover', state='hidden')
    assert not found, json.dumps(found, ensure_ascii=False, indent=1)


def test_a_port_s_editor_is_translated_and_fits(pretend):
    """One with a screen on it, and one with none."""
    for has in (True, False):
        tile = pretend.evaluate("""(has) => {
            const t = [...document.querySelectorAll('#hardware-dock-body .lrd-tile[data-lrd-tile]')]
                .find(e => /W1/.test(e.textContent) === has);
            t.querySelector('.lrd-tile-face').click();
            return t.dataset.lrdTile;
        }""", has)
        root = f'[data-lrd-tile="{tile}"]'
        pretend.wait_for_selector(f'{root}.lrd-tile-open')
        assert _english(pretend, root) == [], tile
        assert pretend.evaluate(CUT_JS, root) == [], tile


def test_a_box_says_what_backs_it_up_and_a_card_what_it_cannot_do(pretend):
    """Two notes the windows draw only now and then: whole in both."""
    out = pretend.evaluate("""() => {
        const app = window.app, out = {};
        const proc = app._processorsResolved.find(p => p.name === 'N6'), card = proc.slots[0].card;
        const main = card.cvts.find(c => card.cvts.some(b => b.backupOf === c.id));
        const said = () => {
            const box = app._buildBoxGearContent(proc, card, main);
            const by = box.querySelector(`[data-lrd-field="processor-cvt-backedby-${main.id}"]`);
            return [by && by.textContent, app._notSupportedText(proc, card),
                    app._notSupportedText(app._processorsResolved.find(p => p.name === 'N5'), null)];
        };
        out.pretend = said();
        out.english = lrdI18n.within('en', said);
        out.backup = card.cvts.find(b => b.backupOf === main.id).displayTitle;
        return out;
    }""")
    assert out['english'] == [f"backed up by {out['backup']}", 'not supported on this card',
                              'not supported on this processor'], out
    assert all(t.startswith('«') for t in out['pretend']), out


def test_the_beaches_are_translated_and_fit(pretend):
    pretend.click('.view-tab[data-mode="pixel-map"]')
    try:
        assert _english(pretend, '#beaches-panel') == []
        assert pretend.evaluate(CUT_JS, '#beaches-panel') == []
    finally:
        pretend.click('.view-tab[data-mode="data-flow"]')


def test_no_text_of_the_tray_is_read_too_early_or_missing_from_the_list(pretend):
    """Last of the window's tests. What the server words itself (a device's
    notes, a pairing's sentence) is listed by the server's files."""
    seen = pretend.evaluate("""() => ({ early: [...lrdI18n.seen.early],
        unlisted: [...lrdI18n.seen.unlisted].filter(t => !window.__serverSaid.has(t)) })""")
    assert seen == {'early': [], 'unlisted': []}
