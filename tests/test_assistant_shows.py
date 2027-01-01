"""An assistant opens a show from Recent Files and starts a new one
(assistant-show.js): asked in the app, a save offered of what is not saved,
and nothing touched on any other answer."""
import json

import pytest

import app as app_module
import assistant_link
import assistant_rig as rig
import fiber_plan_rig as fpr
import show_file
from conftest import open_app

ASK = '#assistant-ask'
SAVE = '#unsaved-changes-modal'


@pytest.fixture(scope='module')
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope='module')
def a(e2e_server, _guard):
    yield rig.Assistant(e2e_server)
    assistant_link.set_on(False)


@pytest.fixture()
def page(pw_browser, e2e_server, a):
    context, p = fpr.new_page(pw_browser, open_app, e2e_server)
    yield p
    assert p.errors == []
    context.close()


@pytest.fixture()
def shows(page, tmp_path):
    """The show "Mine" is open from its file, with a change not saved, and
    "Other" is in Recent Files."""
    rig.reset()
    show_file.reset()
    files = {}
    for name in ('Other', 'Mine'):
        rig.make_screens(page, [{'name': f'{name} 1'}])
        show = page.evaluate("async (n) => { const p = await fetch('/api/project').then(r => r.json()); return {...p, name: n}; }", name)
        files[name] = tmp_path / f'{name}.json'
        files[name].write_text(json.dumps(show), encoding='utf-8')
    page.evaluate("""async (paths) => { const app = window.app;
        localStorage.removeItem('ledRasterRecentFiles');
        for (const p of paths) await app.openProjectFromPath(p, {source: 'recent'});
        await app._assistantSettled(); }""", [str(files['Other']), str(files['Mine'])])
    assert page.evaluate("() => window.app.project.name") == 'Mine'
    yield files
    show_file.reset()


def change(a):
    a.call('update_screens', screens=['Mine 1'], set={'columns': 9})


def press(page, dialog, name):
    page.locator(f'{dialog} button').get_by_text(name, exact=True).click()


def columns(path):
    return json.loads(path.read_text(encoding='utf-8'))['layers'][0]['columns']


def test_the_recent_shows(page, a, shows):
    got = a.call('list_recent_shows')['shows']
    assert [(s['name'], s['file'], s['screens']) for s in got] == [('Mine', str(shows['Mine']), 1), ('Other', str(shows['Other']), 1)]


def test_opening_is_asked_and_a_save_offered(page, a, shows):
    change(a)
    later = a.start('open_recent_show', show='Other')
    page.locator(ASK).wait_for()
    assert 'Open Other in place of this show?' in page.locator(ASK).inner_text()
    press(page, ASK, 'Allow')
    page.locator(SAVE).wait_for()
    assert 'Save the changes to Mine before opening another show?' in page.locator(SAVE).inner_text()
    press(page, SAVE, 'Save')
    out = later.result(60)
    assert not out['isError'] and out['structuredContent'] == {'opened': True, 'name': 'Other', 'screens': 1}, out
    assert columns(shows['Mine']) == 9 and columns(shows['Other']) == 4
    now = a.call('get_show')
    assert (now['name'], now['file'], now['unsaved_changes']) == ('Other', str(shows['Other']), False)
    assert app_module.current_project['name'] == 'Other'


@pytest.mark.parametrize('answers, why', [
    ([(ASK, 'Do not allow')], 'did not allow it'), ([(ASK, 'Allow'), (SAVE, 'Cancel')], 'wants to stay with the open show')])
@pytest.mark.parametrize('tool, args', [('open_recent_show', {'show': 'Other'}), ('start_new_show', {})])
def test_any_other_answer_leaves_the_show(page, a, shows, tool, args, answers, why):
    change(a)
    before = rig.show_json(page)
    later = a.start(tool, **args)
    for dialog, name in answers:
        page.locator(dialog).wait_for()
        press(page, dialog, name)
    out = later.result(60)
    assert out['isError'] and why in out['content'][0]['text']
    assert rig.show_json(page) == before and columns(shows['Mine']) == 4
    assert page.evaluate("() => window.app.projectHasUnsavedChanges()") is True


def test_no_answer_to_the_save_is_no(page, a, shows):
    change(a)
    page.evaluate("""() => { const app = window.app; app.appAsk = function (o) {
        return Object.getPrototypeOf(this).appAsk.call(this, o.id === 'assistant-ask' ? o : {...o, timeout: o.timeout / 100}); }; }""")
    later = a.start('start_new_show')
    press(page, ASK, 'Allow')
    out = later.result(30)
    assert out['isError'] and 'did not answer within a minute' in out['content'][0]['text']
    assert page.locator(SAVE).count() == 0 and page.evaluate("() => window.app.project.name") == 'Mine'


def test_a_new_show_without_a_save(page, a, shows):
    page.evaluate("() => { window.__lrdStartupPicker = true; }")    # (held back in tests, File > New's panel picker)
    change(a)
    later = a.start('start_new_show')
    press(page, ASK, 'Allow')
    press(page, SAVE, "Don't Save")
    out = later.result(60)
    assert not out['isError'] and out['structuredContent']['started'] is True and out['structuredContent']['screens'] == 1, out
    assert columns(shows['Mine']) == 4 and app_module.current_project['name'] != 'Mine'
    # the assistant sets the first screen up, so nothing asks the person for its panel
    assert page.evaluate("() => window.app._startupWaiting || null") is None
    a.call('update_screens', where={}, set={'columns': 6})
    assert a.call('get_show')['file'] is None


def test_from_the_start_page(page, a, shows):
    page.evaluate("() => { window.app.openStartPage('launch'); }")
    assert 'open_recent_show' in a.refused('get_show')
    later = a.start('open_recent_show', show=a.call('list_recent_shows')['shows'][1]['id'])
    press(page, ASK, 'Allow')
    out = later.result(60)
    assert not out['isError'], out
    assert page.evaluate("() => window.app.startPageOpen()") is False and a.call('get_show')['name'] == 'Other'


def test_a_file_that_is_gone_is_told(page, a, shows):
    shows['Other'].unlink()
    assert 'moved, renamed or deleted' in a.refused('open_recent_show', show='Other')
    assert 'no show in Recent Files called "Nope"' in a.refused('open_recent_show', show='Nope')
    assert page.locator(ASK).count() == 0 and page.evaluate("() => window.app.project.name") == 'Mine'
