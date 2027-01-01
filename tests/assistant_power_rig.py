"""What the tests of the assistant's power tools share: a show with two open
screens and a locked one, its power as the page and the server hold it, and
a call that changes nothing."""
import assistant_rig as rig

ROWS = [{'id': 'r1', 'connector': 'soca', 'count': 4, 'coupling': 'll', 'breakerA': 20, 'connectorA': None, 'pairedWith': None},
        {'id': 'r2', 'connector': 'edison', 'count': 6, 'coupling': 'ln', 'breakerA': 20, 'connectorA': None,
         'pairedWith': None, 'edisonType': '5-20'}]


def distro(n, name, **more):
    return {'id': f'd{n}', 'name': name, 'ratingA': 200, 'system': '120/208', 'voltage': 208, 'phase': 3, **more}


POWER = {'powerVoltage': 208, 'powerAmperage': 20, 'panelWatts': 300, 'powerOrganized': False, 'powerMaximize': True}


def build(page, plugged=False, rows=True, rated=False):
    """SL and SR, 8 x 6 at 300 W, and Roof, locked on PD 3. `plugged` puts
    SL on PD 1. PD 1 has four Socapex and six Edison outputs, PD 2 none of
    its own. `rated`: their breakers are 100% rated."""
    rig.reset()
    page.bring_to_front()
    more = {'breakers100': True} if rated else {}
    ids = rig.make_screens(page, [
        {'name': 'SL', 'columns': 8, 'rows': 6, **POWER}, {'name': 'SR', 'columns': 8, 'rows': 6, 'offset_x': 1200, **POWER},
        {'name': 'Roof', 'columns': 4, 'rows': 3, 'offset_y': 1000, 'locked': True, 'powerSocaDistro': {'1': 'd3'}, **POWER},
    ], [distro(1, 'PD 1', **({'outputRows': ROWS} if rows else {}), **more), distro(2, 'PD 2', **more), distro(3, 'PD 3')])
    if plugged:
        page.evaluate("""(id) => {
            const app = window.app, l = app.project.layers.find(x => x.id === id);
            app._plug80Again(() => (app.distroFace(app.getDistros()[0])
                ? app._dockDropPlug({type: 'plug', distroId: 'd1', output: 'face:r1', title: 'PD 1'}, {kind: 'screen', layerId: id})
                : app._dockDropDistro({type: 'distro', distroId: 'd1', title: 'PD 1'}, {kind: 'screen', layerId: id})));
            app.resetHistory('Initial State');
        }""", ids[0])
    page.evaluate("() => window.app._assistantSettled()")
    return ids


# Everything the page holds, and what the server does: a dry run may move
# neither, nor leave the app's own fields other than they were.
WHOLE = """async () => {
    const app = window.app;
    await app._assistantSettled();
    const drop = (k, v) => (k.length > 1 && k[0] === '_' ? undefined : v);
    const own = {};
    for (const k of ['historyIndex', '_overrideEditing', 'powerCustomSelection', 'selectedLayerIds']) {
        const v = app[k];
        own[k] = v instanceof Set ? [...v] : v === undefined ? null : JSON.parse(JSON.stringify(v));
    }
    return { page: JSON.stringify(app.project, drop), own, steps: app.history.length,
             server: JSON.stringify(await fetch('/api/project').then(r => r.json()), drop) };
}"""


def whole(page):
    return page.evaluate(WHOLE)


def circuits(page, screen):
    """The screen's circuits as the app has them: [[label, cabinets, 'PD 1 2.3' or None]]."""
    return page.evaluate("""(id) => {
        const app = window.app, l = app.project.layers.find(x => x.id === id);
        app._circuitTailCache = null;
        const at = new Map();
        for (const s of app.getSocaPlan(l)) {
            const pos = app.socaCircuitPositions(l, s.soca, s.legs.length);
            const d = app.getDistros().find(x => x.id === s.distroId);
            s.legs.forEach((g, i) => at.set(g.circuit, d ? `${d.name} ${s.number}.${pos[i]}` : null));
        }
        return app.screenCircuits(l).map(c => [app.getPowerCircuitLabel(l, c.num), c.panels.length, at.get(c.num)]);
    }""", screen)


def same_after_undo(page, before):
    """One undo puts back every power record of every screen and distro."""
    page.evaluate("() => window.app.undo()")
    now = whole(page)
    import json
    was_page, is_page = json.loads(before['page']), json.loads(now['page'])
    empty = (None, {}, [], '')

    def records(p):
        return [{k: v for k, v in x.items() if v not in empty and k != 'multiNumbers'}
                for x in p.get('distros', []) + p.get('services', []) + p['layers']]
    assert records(is_page) == records(was_page)
    assert (is_page.get('boxPower') or {}) == (was_page.get('boxPower') or {})


def allow(page, future, button='Allow', says=None):
    """Press a button of the question an assistant asks; the call's answer."""
    page.wait_for_selector('#assistant-ask', timeout=20000)
    text = page.locator('#assistant-ask').inner_text()
    if says:
        assert says in text, text
    page.locator('#assistant-ask button', has_text=button).last.click()
    return future.result(timeout=90)
