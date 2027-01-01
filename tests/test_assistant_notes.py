"""An assistant's tools for the show's notes (assistant_areas/notes.py)."""
import assistant_rig as rig
from conftest import settled
from test_assistant_bridge import _guard, a, page, show   # noqa: F401 (fixtures)

SAVED = "async () => { const p = await (await fetch('/api/project')).json(); return [p.notes || '', (p.notesChecklist || []).map(i => [i.text, i.done])]; }"


def saved(page, want):
    got = settled(page, lambda: page.evaluate(SAVED), lambda v: v == want)
    assert got == want
    seen = page.evaluate("""() => [document.getElementById('project-notes').value,
        [...document.querySelectorAll('#notes-checklist [data-item-id]')].map(r => [r.querySelector('input:not([type="checkbox"]), textarea').value, r.querySelector('[type="checkbox"]').checked])]""")
    assert seen == want


def test_notes_and_checklist(page, a, show):
    first = a.call('get_notes')
    page.evaluate("t => { const el = document.getElementById('project-notes'); el.value = t; el.dispatchEvent(new Event('input', {bubbles: true})); }",
                  'Load in 8:00')
    n = len(rig.steps(page)) + 1
    got = a.call('edit_notes', add_text='Doors 18:00', add_items=['Label spares', 'Check fiber', 'Tape'])
    assert got['changed'] == 4 and all('id' in i for i in got['items'][1:])
    saved(page, ['Load in 8:00\nDoors 18:00', [['Label spares', False], ['Check fiber', False], ['Tape', False]]])
    assert rig.steps(page)[n:] == ['Assistant: Notes checklist']
    ids = [i['id'] for i in a.call('get_notes')['checklist']]
    a.call('edit_notes', items=[{'id': ids[0], 'done': True}, {'id': 'Check fiber', 'text': 'Test the fiber', 'place': 1},
                                {'id': ids[2], 'remove': True}])
    saved(page, ['Load in 8:00\nDoors 18:00', [['Test the fiber', False], ['Label spares', True]]])
    assert a.call('edit_notes', items=[{'id': ids[0], 'done': True}])['changed'] == 0
    dry = a.call('edit_notes', text='', dry_run=True)
    assert dry['changed'] == 1 and page.evaluate(SAVED)[0]
    a.call('edit_notes', text='')
    saved(page, ['', [['Test the fiber', False], ['Label spares', True]]])
    a.call('undo', steps=3)
    saved(page, ['Load in 8:00', [[i['text'], i['done']] for i in first['checklist']]])
    assert 'no checklist item called "x"' in a.refused('edit_notes', items=[{'id': 'x', 'done': True}])
    assert 'Say what to change' in a.refused('edit_notes')
    assert 'not both' in a.refused('edit_notes', text='a', add_text='b')
