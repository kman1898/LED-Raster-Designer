"""A group change whose answer never comes, or comes a minute late.

Nothing else the person does may wait for it: an edit is saved, Undo works,
the show is saved to a file with the edit in it, New and Open ask about
unsaved changes and go ahead. Held with a route: the server has the change,
its answer is kept back.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_group_answer_never_comes.py
"""

import json

import pytest
from conftest import open_app, settled
from test_group_save_keeps_edits import GROUP_PUT, SEED_JS

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

SOON = 5000   # what a person would wait


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture()
def page(e2e_server, pw_browser):
    """A page of its own each time: a stuck change stays stuck on it."""
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}"
        "window.__lrdAskUnsaved = true;")
    pg = context.new_page()
    open_app(pg, e2e_server)
    pg.evaluate(SEED_JS)
    # a step before the group, saved; then the group, its answer kept back
    pg.evaluate("""async () => { const a = window.app; const l = a.project.layers.find(x => x.name === 'C');
        l.name = 'C1'; a._putLayer(l.id, { name: 'C1' }); a.saveState('Rename Layer');
        await a._layerSavesSettled(); a.markProjectClean(); }""")
    pg.held = []

    def hold(route):
        pg.held.append((route, route.fetch())) if not pg.held else route.continue_()
    pg.route(GROUP_PUT, hold)
    pg.evaluate("() => { window.app.groupSelectedLayers(); }")
    assert settled(pg, lambda: len(pg.held), lambda n: n == 1) == 1
    yield pg
    pg.unroute_all(behavior='ignoreErrors')
    context.close()


def edit(page, name='NEWER', who='C1'):
    page.evaluate("""([name, who]) => { const a = window.app; const l = a.project.layers.find(x => x.name === who);
        l.name = name; a._putLayer(l.id, { name }); a.saveState('Rename Layer'); }""", [name, who])


def server_names(page):
    return page.evaluate("async () => (await (await fetch('/api/project')).json()).layers.map(l => l.name)")


def page_names(page):
    return page.evaluate("() => window.app.project.layers.map(l => l.name)")


def test_a_later_edit_reaches_the_server(page):
    edit(page)
    assert 'NEWER' in page_names(page)
    assert 'NEWER' in settled(page, lambda: server_names(page), lambda v: 'NEWER' in v, SOON)


def test_undo_works(page):
    page.evaluate("() => { window.app.undo(); }")
    got = settled(page, lambda: page.evaluate("() => window.app.project.groups.length"), lambda n: n == 0, SOON)
    assert got == 0


def test_an_undo_reaches_the_server(page):
    edit(page)
    page.evaluate("() => { window.app.undo(); }")
    assert 'C1' in settled(page, lambda: page_names(page), lambda v: 'C1' in v, SOON)
    assert 'NEWER' not in settled(page, lambda: server_names(page), lambda v: 'NEWER' not in v, SOON)


SAVE_JS = """async () => { const a = window.app; let text = null;
    a.saveBlobWithPicker = async (blob) => { text = await blob().text(); return { saved: true }; };
    a.addToRecentFiles = () => {};
    await Promise.race([a.saveProjectToFile(), new Promise(r => setTimeout(r, 5000))]);
    return text; }"""


def test_the_show_saves_to_a_file_with_the_edit(page):
    edit(page)
    text = page.evaluate(SAVE_JS)
    assert text, 'nothing was saved'
    show = json.loads(text)
    assert 'NEWER' in [l['name'] for l in show['layers']] and len(show['groups']) == 1


def test_an_edit_counts_as_unsaved(page):
    """New and Open ask before they drop it."""
    edit(page)
    assert page.evaluate("() => window.app.projectHasUnsavedChanges()") is True


def test_a_show_opens(page):
    page.evaluate("""() => { const a = window.app; const show = JSON.parse(JSON.stringify(a.history[0].project));
        show.name = 'OTHER SHOW'; window.__opened = null;
        a._openProjectData(show, {source: 'file'}).then(ok => { window.__opened = ok; }); }""")
    assert settled(page, lambda: page.evaluate("() => window.__opened"), bool, SOON) is True
    assert page.evaluate("async () => (await (await fetch('/api/project')).json()).name") == 'OTHER SHOW'


def test_a_new_show_starts(page):
    page.evaluate("() => { window.app.createNewProject(); }")
    assert 'A' not in settled(page, lambda: page_names(page), lambda v: 'A' not in v, SOON)


def test_the_next_group_change_is_saved(page):
    page.evaluate("() => { const a = window.app; a.renameGroup(a.project.groups[0].id, 'MAIN'); }")
    got = settled(page, lambda: page.evaluate(
        "async () => (await (await fetch('/api/project')).json()).groups.map(g => g.name)"),
        lambda v: v == ['MAIN'], SOON)
    assert got == ['MAIN']


def test_an_answer_a_minute_late_takes_nothing_back(page):
    """Edits and an undo made meanwhile stand once it comes, on the page
    and on the server, and the group with them."""
    edit(page, 'FIRST')
    page.evaluate("""() => { const a = window.app; const l = a.project.layers.find(x => x.name === 'FIRST');
        l.name = 'SECOND'; a._putLayer(l.id, { name: 'SECOND' }); a.saveState('Rename Layer'); a.undo(); }""")
    page.wait_for_timeout(60000)
    page.held[0][0].fulfill(response=page.held[0][1])
    page.wait_for_timeout(1500)
    page.evaluate("() => window.app._layerSavesSettled()")
    for names in (page_names(page), server_names(page)):
        assert 'FIRST' in names and 'SECOND' not in names, names
    groups = page.evaluate("async () => [window.app.project.groups.length,"
                           " (await (await fetch('/api/project')).json()).groups.length]")
    assert groups == [1, 1]


# ── the answer comes, a name is open for typing in the Screens list ──────

@pytest.fixture()
def naming(page):
    page.evaluate("""() => { const a = window.app; a.renderLayers();
        const l = a.project.layers.find(x => x.name === 'C1');
        const f = document.querySelector(`.layer-name-input[data-layer-id="${l.id}"]`);
        f.dispatchEvent(new MouseEvent('dblclick', {bubbles: true})); f.focus(); }""")
    assert page.evaluate("() => document.activeElement.classList.contains('editing')")
    page.held[0][0].fulfill(response=page.held[0][1])
    page.wait_for_timeout(500)
    return page


def test_naming_an_edit_reaches_the_server(naming):
    edit(naming, who='B')
    assert 'NEWER' in settled(naming, lambda: server_names(naming), lambda v: 'NEWER' in v, SOON)


def test_naming_undo_works(naming):
    naming.evaluate("() => { window.app.undo(); }")
    got = settled(naming, lambda: naming.evaluate("() => window.app.project.groups.length"), lambda n: n == 0, SOON)
    assert got == 0


def test_naming_the_show_saves_to_a_file(naming):
    edit(naming, who='B')
    show = json.loads(naming.evaluate(SAVE_JS))
    assert 'NEWER' in [l['name'] for l in show['layers']]


def test_naming_an_edit_counts_as_unsaved(naming):
    edit(naming, who='B')
    assert naming.evaluate("() => window.app.projectHasUnsavedChanges()") is True


def test_naming_the_saves_settle(naming):
    naming.evaluate("""() => { window.__settled = false;
        window.app._layerSavesSettled().then(() => { window.__settled = true; }); }""")
    assert settled(naming, lambda: naming.evaluate("() => window.__settled"), bool, SOON) is True


def test_naming_the_name_typed_is_kept(naming):
    naming.keyboard.type('TYPED')
    naming.wait_for_timeout(300)
    naming.keyboard.press('Enter')
    for read in (page_names, server_names):
        assert 'TYPED' in settled(naming, lambda: read(naming), lambda v: 'TYPED' in v, SOON)
