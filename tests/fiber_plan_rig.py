"""A show for the Fiber Plan tab's tests, made through the app's own routes,
and the hand that works the tab: real pointer drags, never a direct call.

`build(page, spec)` replaces the show by `spec`:

    {'beaches': ['Truss'],
     'procs': [{'name': 'MAIN', 'device': 'novastar-h5', 'beach': 0,
                'cards': [{'device': CARD, 'boxes': [{'device': CVT}, ...]}]}],
     'cables': [{'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}],
     'links': [[box number, 'p1', cable number, [1]]],
     'bidi': [box numbers]}

and returns the ids: {procs: [{id, cards}], boxes: [...], cables: [...],
beaches: [...]}. A processor with no `cards` keeps the ones it is made with
(its first card's boxes are listed). `load(page, path)` opens a saved show.
"""
import json

from conftest import replaces_show

H5 = 'novastar-h5'
H4F = 'novastar-card-h-4xfiber'
CVT = 'novastar-cvt4k-s'
SX40 = 'brompton-sx40'
HELIOS = 'megapixel-helios-8k'
RS12 = 'megapixel-rs12'


BUILD_JS = replaces_show("""async (spec) => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(async r => {
            const out = await r.json();
            if (!r.ok) throw new Error(`${method} ${url}: ${out.error || r.status}`);
            return out;
        });
    const last = (list) => list[list.length - 1];
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    for (const k of ['port_assignments', 'pullSheet', 'fiberCables', 'fiberSignals', 'fiberPlan', 'pullSheetEdits', 'binder', 'next_processor_seq']) delete proj[k];
    await j('PUT', '/api/project', proj);
    const out = {procs: [], boxes: [], cables: [], beaches: []};
    for (const name of spec.beaches || []) out.beaches.push((await j('POST', '/api/beaches', {name})).beach.id);
    for (const p of spec.procs) {
        const made = last((await j('POST', '/api/processors', {deviceId: p.device, name: p.name})).processors);
        const rec = {id: made.id, cards: []};
        if (p.beach != null) await j('PUT', `/api/processors/${made.id}`, {beachId: out.beaches[p.beach]});
        const cards = p.cards || [{}];
        for (let s = 0; s < cards.length; s++) {
            const c = cards[s];
            const proc = () => j('GET', '/api/processors').then(d => d.processors.find(x => x.id === made.id));
            if (c.device) await j('PUT', `/api/processors/${made.id}/slots/${s}`, {deviceId: c.device});
            let card = (await proc()).slots[s].card;
            rec.cards.push(card.id);
            for (const b of card.cvts || []) out.boxes.push({id: b.id, proc: made.id, card: card.id});
            for (const b of c.boxes || []) {
                const {device, inputs, ...rest} = b;
                await j('POST', `/api/processors/${made.id}/cards/${card.id}/cvts`, {deviceId: device, ...rest});
                card = (await proc()).slots[s].card;
                const box = last(card.cvts);
                if (inputs) await j('PUT', `/api/processors/${made.id}/cvts/${box.id}`, {inputs});
                out.boxes.push({id: box.id, proc: made.id, card: card.id});
            }
        }
        if (p.backup) await j('PUT', `/api/processors/${made.id}`, {backupUnit: {name: p.backup}});
        out.procs.push(rec);
    }
    for (const c of spec.cables || []) out.cables.push(last((await j('POST', '/api/fiber-cables', {...(c.kind === 'tac' ? {connector: 'LC duplex'} : {}), ...c})).fiberCables).id);
    for (const n of spec.bidi || []) await j('PUT', `/api/processors/${out.boxes[n].proc}/cvts/${out.boxes[n].id}/fiber`, {bidi: true});
    for (const [n, key, c, strands] of spec.links || []) await j('PUT', `/api/processors/${out.boxes[n].proc}/cvts/${out.boxes[n].id}/fiber-links/${key}`, {cable: out.cables[c], strands});
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('fiber_plan_rig');
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    app.resetHistory('Initial State');
    return out;
}""")

LOAD_JS = replaces_show("""async (project) => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    await j('PUT', '/api/project', project);
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('fiber_plan_rig');
    app.selectLayer(app.project.layers.find(l => (l.type || 'screen') === 'screen'));
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    app.resetHistory('Initial State');
}""")


def new_page(pw_browser, open_app, url, width=1700, height=1000):
    """(context, page): a browser of its own with the app open."""
    context = pw_browser.new_context(viewport={'width': width, 'height': height})
    context.add_init_script("""try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}
        window.__lost = []; window.addEventListener('unhandledrejection', e => window.__lost.push(String(e.reason && e.reason.stack || e.reason)));""")
    pg = context.new_page()
    pg.errors = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    open_app(pg, url)
    return context, pg


def open_tab(page):
    page.evaluate("""() => { const st = window.app._fp;
        if (st) { st.expanded.clear(); st.multi.clear(); st.picks.clear(); st.selected = null; } }""")
    page.click('[data-mode="pixel-map"]')
    page.click('[data-mode="fiber-plan"]')
    page.wait_for_function("""() => { const a = window.app, st = a._fp;
        return st && st.active && st.manifest && st.model && st.sig === a._fpSignature()
            && document.querySelectorAll('#fp-stage .fp-proc').length === st.model.procs.length; }""")
    quiet(page)
    page.evaluate("() => window.app._fpFit()")


def build(page, spec, tab=True):
    page.errors.clear()
    page.evaluate("() => window.app._fpSaveSettings({ autoPatch: { on: false, mode: 'auto' } })")
    ids = page.evaluate(BUILD_JS, spec)
    if tab:
        open_tab(page)
    return ids


def load(page, path, tab=True):
    page.errors.clear()
    with open(path, encoding='utf-8') as fh:
        project = json.load(fh)
    page.evaluate(LOAD_JS, project)
    if tab:
        open_tab(page)
    return project


def quiet(page):
    """Every request of the gesture answered and its step taken."""
    page.wait_for_timeout(60)
    lost = page.evaluate("() => window.__lost.splice(0)")
    assert not lost, lost
    page.wait_for_function("() => { const st = window.app._fp; return !(st && (st.gesture || st.drag)) && !(window.app._historyWritesOut > 0); }")
    page.wait_for_timeout(60)


def mode(page, word):
    """The toolbar's signal: 'auto', 'duplex' or 'bidi', by its button."""
    page.click(f'[data-fp-tool="mode-{word}"]')
    page.wait_for_function("(m) => window.app.fiberPlanSettings().autoPatch.mode === m", arg=word)
    page.wait_for_timeout(80)


def at(page, sel):
    """The middle of what `sel` names, on screen; a point as it is. Found
    and measured in one go: the tab draws the whole plan again when its show
    has changed (app-fiber-plan.js _fpTick, up to 600 ms after a press on
    Duplex or BiDi), and a dot found before that is gone after it."""
    if isinstance(sel, (tuple, list)):
        return tuple(sel)
    spot = page.evaluate("""(sel) => { const e = document.querySelector(sel);
        if (!e || !e.getClientRects().length) return null;
        const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }""", sel)
    assert spot, sel
    return tuple(spot)


def dot(port):
    return f'#fp-stage [data-fp-dot="{port}"]'


def bubble(cable):
    return f'#fp-stage [data-fp-kind="cable"][data-fp-id="{cable}"].fp-bubble'


def strand(cable, n, side='l'):
    return dot(f'cab:{cable}:{side}:{n - 1}')


def drag(page, start, *stops, hold=None):
    """A real drag from `start` over every stop, let go on the last; `hold`
    is called just before the button comes up."""
    x, y = at(page, start)
    page.mouse.move(x, y)
    page.mouse.down()
    for s in stops:
        tx, ty = at(page, s)
        page.mouse.move(tx, ty, steps=8)
    out = hold() if hold else None
    page.mouse.up()
    quiet(page)
    return out


def around(page, start, end):
    """Stops for a drag that passes over no fiber on the way: over the top
    of the plan and down at the other side."""
    top = page.locator('#fp-canvas').bounding_box()['y'] + 6
    (x0, _), (x1, _) = at(page, start), at(page, end)
    return (x0 + 6, top), (x1 - 6, top), end


def suggested(page):
    """The name the window up now suggests in its empty Name box."""
    page.wait_for_function("() => { const n = document.querySelector('#fp-modal-host #fp-new-name'); return n && n.placeholder; }")
    assert page.input_value('#fp-new-name') == ''
    return page.get_attribute('#fp-new-name', 'placeholder')


def ends(page):
    """{output: [cable, strands]} of the show the page holds."""
    return {e['out']: [e['cable'], e['strands']] for e in
            page.evaluate("() => ((window.app.project.fiberPlan || {}).ends || [])")}


def links(page):
    """{box:key: [cable, strands]} of every box link."""
    return page.evaluate("""() => { const out = {};
        for (const p of window.app.project.processors || []) for (const s of p.slots || []) {
            const c = s && s.card; if (!c) continue;
            for (const b of [c, ...(c.cvts || [])]) for (const [k, l] of Object.entries((b && b.fiberLinks) || {})) out[`${b.id}:${k}`] = l.cable ? [l.cable, l.strands] : [l.copper, []];
        } return out; }""")


def bidi(page, port):
    """Whether a box link (box:key) runs BiDi."""
    return page.evaluate("""(id) => { const [b, k] = id.split(':'); const a = window.app;
        return a._fpLinkBidi(a.fiberBoxById(b), k); }""", port)


def outs(page):
    """[[output, its box input or null]] in the order the tab draws them."""
    return page.evaluate("""() => { const a = window.app, m = a._fpModel(); const r = [];
        for (const p of m.procs) for (const o of p.outputs) r.push([o.id, o.boxId ? `${o.boxId}:${o.linkKey}` : null]); return r; }""")


def steps(page):
    return page.evaluate("() => window.app.historyIndex")


def undo(page):
    page.evaluate("() => window.app.undo()")
    page.wait_for_timeout(250)
    quiet(page)
    redrawn(page)


def redo(page):
    page.evaluate("() => window.app.redo()")
    page.wait_for_timeout(250)
    quiet(page)
    redrawn(page)


def redrawn(page):
    page.wait_for_function("() => { const a = window.app; return a._fp.sig === a._fpSignature(); }")


def plan(page, **what):
    """The show's Fiber Plan record as a saved show would bring it."""
    page.evaluate("""(what) => fetch('/api/project/fiber-plan', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(what)})
        .then(x => x.json()).then(d => { if (d.error) throw new Error(d.error); window.app.project.fiberPlan = d.fiberPlan; window.app.resetHistory('Fiber Plan test'); })""", what)
    redrawn(page)


def toast(page):
    return page.evaluate("() => (document.getElementById('app-toast-host') || {}).innerText || ''")


def hush(page):
    page.evaluate("() => { const h = document.getElementById('app-toast-host'); if (h) h.innerHTML = ''; }")


def show(page):
    """What the server holds of the show's fiber."""
    return page.evaluate("""() => fetch('/api/project').then(r => r.json()).then(p => JSON.parse(JSON.stringify(
        [p.fiberPlan || null, p.fiberCables || null, p.processors])))""")
