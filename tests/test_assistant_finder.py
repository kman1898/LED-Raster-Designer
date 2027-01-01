"""The short list of tools and the way to the others (assistant_finder.py):
find_tools, and the three that run what it found.
"""
import json
import re

import pytest

import assistant_finder as finder
import assistant_link
import assistant_rig as rig
import assistant_schema as schema
import assistant_tools
from assistant_searches import SEARCHES
from conftest import open_app

RUNNERS = tuple(finder.RUNS)


def find(**args):
    out = assistant_tools.call('find_tools', args)
    assert not out['isError'], out
    return out['structuredContent']


def refused(name, /, **args):
    out = assistant_tools.call(name, args)
    assert out['isError'], out
    return out['content'][0]['text']


@pytest.fixture(autouse=True)
def fresh():
    rig.reset()
    was = assistant_link.every_tool()
    yield
    rig.reset()
    if assistant_link.every_tool() != was:
        assistant_link.set_every_tool(was)


# ── The list ──────────────────────────────────────────────────────────────

def test_the_short_list():
    short = assistant_tools.listed()
    assert not assistant_link.every_tool()
    assert [t['name'] for t in short] == [*finder.EVERYDAY, 'find_tools', *RUNNERS]
    assert set(finder.EVERYDAY) <= set(assistant_tools.all_tools())
    # about 4 bytes a token
    size = len(json.dumps({'tools': short}, ensure_ascii=False, separators=(',', ':')).encode())
    assert size < 20000, size
    for t in finder.TOOLS.values():
        assert schema.check_schema(t.input) == [] and not t.batch, t.name
        assert not re.search('[–—]|colour|centre|grey', json.dumps(t.listed(), ensure_ascii=False))
    hints = {t['name']: t['annotations'] for t in short}
    assert hints['find_tools']['readOnlyHint'] and hints['use_read_tool']['readOnlyHint']
    assert hints['use_change_tool'] == {'readOnlyHint': False, 'openWorldHint': False, 'destructiveHint': False}
    assert hints['use_delete_tool']['destructiveHint'] is True


def test_every_tool_is_listed_when_the_person_wants_that():
    assistant_link.set_every_tool(True)
    assert [t['name'] for t in assistant_tools.listed()] == list(assistant_tools.all_tools())


def test_it_is_told_how():
    import assistant_guide
    assert 'find_tools' in assistant_guide.INSTRUCTIONS and '`call`' in assistant_guide.INSTRUCTIONS


# ── Finding ───────────────────────────────────────────────────────────────

def test_three_plain_searches_find_every_tool():
    assert set(SEARCHES) == set(assistant_tools.all_tools())
    assert all(len(set(three)) == 3 for three in SEARCHES.values())
    whole = missed = 0
    for name, three in SEARCHES.items():
        for words in three:
            got = find(words=words)
            rig.reset()
            names = [t['name'] for t in got['tools']]
            # by its name and title at least, in the first answer; and whole, nearly always
            assert len(names) <= 3 and (name in names or name in got.get('more', ())), (name, words, names)
            whole += name in names
            missed += name not in names
    assert whole > 15 * missed, missed


def test_tools_are_had_by_their_names():
    got = find(words='draw_circuits, list_snakes set_looks unsnake')
    assert [t['name'] for t in got['tools']] == ['draw_circuits', 'list_snakes', 'set_looks', 'unsnake'] and 'more' not in got


@pytest.mark.parametrize('words, name', [
    ('tail', 'list_circuits'), ('power distro', 'list_distros'), ('soca', 'list_multis'), ('home run', 'list_cables'),
    ('tag', 'set_data_look'), ('header', 'set_header_footer'), ('two-fer', 'share_circuits'), ('Circut names', 'name_circuits'),
    ('name_circuits', 'name_circuits'), ('pull list', 'get_pull_sheet')])
def test_the_words_of_a_crew(words, name):
    got = find(words=words)
    assert name in [*(t['name'] for t in got['tools']), *got.get('more', ())], words


def test_what_is_found_is_whole():
    """Every field and limit, and no other tool to look a field up in."""
    for name, tool in assistant_tools.all_tools().items():
        got = [t for t in find(words=name, limit=20)['tools'] if t['name'] == name][0]
        rig.reset()
        assert got['description'] == tool.description and got['title'] == tool.title
        text = json.dumps(got['inputSchema'], ensure_ascii=False)
        assert not re.search('"same_as"|"short"|has these fields|fields of set too', text), name

        def same(whole, given, at):
            left = {k: v for k, v in whole.items() if k not in ('same_as', 'short', 'properties', 'items', 'anyOf')}
            assert left == {k: v for k, v in given.items() if k not in ('properties', 'items', 'anyOf')}, (name, at)
            assert set(whole.get('properties', ())) == set(given.get('properties', ())), (name, at)
            for k, sub in whole.get('properties', {}).items():
                same(sub, given['properties'][k], f'{at}.{k}')
            if 'items' in whole:
                same(whole['items'], given['items'], f'{at}[]')
            for sub, other in zip(whole.get('anyOf', ()), given.get('anyOf', ()), strict=True):
                same(sub, other, at)
        same(tool.input, got['inputSchema'], '')


def test_nothing_is_out_of_reach():
    """Asked nothing, it names every area and every tool; and a list goes on."""
    areas = find()['areas']
    assert {a['area'] for a in areas} == set(finder.AREAS) == {t.area for t in assistant_tools.all_tools().values()}
    assert sorted(n for a in areas for n in a['tools']) == sorted(assistant_tools.all_tools())
    assert all(10 < len(a['about']) < 120 and not re.search('[–—]', a['about']) for a in areas)
    for area in finder.AREAS:
        got = find(area=area, limit=3)
        names = [t['name'] for t in got['tools']]
        while 'next_cursor' in got:
            assert set(got['more'])
            got = find(area=area, limit=3, cursor=got['next_cursor'])
            names += [t['name'] for t in got['tools']]
        assert names == [t.name for t in assistant_tools.all_tools().values() if t.area == area]


def test_no_match_says_so_and_where_to_look():
    got = find(words='zzqx')
    assert got['tools'] == [] and "No tool fits 'zzqx'" in got['note'] and len(got['areas']) == len(finder.AREAS)
    assert 'there is no area called nope; these are: show,' in refused('find_tools', area='nope')
    assert 'cursor' in refused('find_tools', words='tail', cursor='at999') and 'cursor' in refused('find_tools', words='tail', cursor='x')


# ── Running ───────────────────────────────────────────────────────────────

def least(piece):
    """The least a schema takes."""
    if 'anyOf' in piece:
        return least(piece['anyOf'][0])
    if 'enum' in piece:
        return piece['enum'][0]
    kind = piece['type'] if isinstance(piece['type'], str) else piece['type'][0]
    if kind == 'object':
        return {k: least(piece['properties'][k]) for k in piece.get('required', ())}
    if kind == 'array':
        return [least(piece['items'])] * piece.get('minItems', 0)
    return {'string': 'x' * max(1, piece.get('minLength', 1)), 'boolean': True, 'null': None,
            'integer': max(1, piece.get('minimum', 1)), 'number': max(1, piece.get('minimum', 1))}[kind]


def test_a_runner_is_a_direct_call(monkeypatch):
    """The page is sent the very same for every tool, and its answer and its
    refusals come back the same."""
    sent = []

    def page(payload, seconds):
        sent.append((json.dumps(payload, sort_keys=True), seconds))
        return {'result': {'tool': payload['tool']}}
    monkeypatch.setattr(assistant_tools, 'ask_page', page)
    for name, tool in assistant_tools.all_tools().items():
        if name == 'set_screens_locked':
            continue
        runner = finder.run_with(tool)
        args = {'calls': [{'tool': 'get_show'}]} if name == 'run_batch' else least(tool.input)
        assert schema.problem(args, tool.input) is None, name
        rig.reset()
        direct = assistant_tools.call(name, args)
        assert assistant_tools.call(runner, {'tool': name, 'arguments': args}) == direct and not direct['isError'], name
        assert len(sent) == 2 and sent[0] == sent.pop(), name
        sent.clear()
        odd = {**args, 'no_such': 1}
        assert refused(runner, tool=name, arguments=odd) == refused(name, **odd), name
        assert 'no_such: there is no such field' in refused(name, **odd)
    assert sent == []


def test_each_runs_only_its_own_kind():
    kinds = {'use_read_tool': 0, 'use_change_tool': 0, 'use_delete_tool': 0}
    for name, tool in assistant_tools.all_tools().items():
        rig.reset()
        right = finder.run_with(tool)
        kinds[right] += 1
        hints = tool.listed()['annotations']
        assert (right == 'use_read_tool') == hints['readOnlyHint'] and (right == 'use_delete_tool') == bool(hints.get('destructiveHint'))
        for runner in set(RUNNERS) - {right}:
            said = refused(runner, tool=name, arguments={})
            assert said.endswith(f'Run it with {right}.') or name == 'set_screens_locked', (name, said)
    assert all(kinds.values())


def test_a_lock_is_out_of_their_reach():
    unlock = {'screens': ['Roof'], 'locked': False}
    for runner in RUNNERS:
        assert 'set_screens_locked is only ever called by its own name' in refused(runner, tool='set_screens_locked', arguments=unlock)
    batch = {'calls': [{'tool': 'set_screens_locked', 'arguments': unlock}]}
    said = refused('run_batch', **batch)
    assert 'set_screens_locked cannot be part of a batch' in said
    assert refused(finder.run_with(assistant_tools.find('run_batch')), tool='run_batch', arguments=batch) == said
    # and not by way of each other
    for name in finder.TOOLS:
        assert 'only ever called by its own name' in refused('use_delete_tool', tool=name, arguments={})
        assert 'cannot be part of a batch' in refused('run_batch', calls=[{'tool': name, 'arguments': {}}])


def test_a_name_there_is_not():
    said = refused('use_read_tool', tool='list_circuit')
    assert 'there is no tool called list_circuit.' in said and 'Did you mean list_circuits' in said and 'find_tools' in said
    assert 'tool: missing' in refused('use_read_tool') and 'there is no such field; these are: tool, arguments' in refused(
        'use_change_tool', tool='undo', dry_run=True)


def test_an_error_names_the_field_and_its_limit():
    """What the list leaves out is still said by the error."""
    seen = 0
    for tool in assistant_tools.all_tools().values():
        def walk(piece, name, tool=tool):
            nonlocal seen
            for end, step in (('minimum', -1), ('maximum', 1)):
                if end in piece:
                    said = schema.problem(piece[end] + step, piece, name)
                    assert said.startswith(f'{name}: ') and str(piece[end]) in said, (tool.name, name, said)
                    seen += 1
            for end, sent in (('maxLength', 'x'), ('maxItems', 0)):
                if end in piece:
                    said = schema.problem(sent * (piece[end] + 1) if end == 'maxLength' else [sent] * (piece[end] + 1), piece, name)
                    assert said.startswith(f'{name}: ') and str(piece[end]) in said, (tool.name, name, said)
            for k, sub in (piece.get('properties') or {}).items():
                walk(sub, k)
            if 'items' in piece:
                walk(piece['items'], name + '[0]')
        walk(tool.input, 'input')
    assert seen > 200


def test_a_range_is_listed_whole_or_not_at_all():
    def walk(piece, at):
        if 'maximum' in piece and piece['maximum'] != 1:
            short = schema.brief(piece)
            low = piece.get('minimum')
            assert 'minimum' in short or 'maximum' not in short or low is None or 0 <= low <= 1, (at, piece)
            assert 'minimum' not in short or 'maximum' in short, (at, piece)
        for k, sub in (piece.get('properties') or {}).items():
            walk(sub, f'{at}.{k}')
        if 'items' in piece:
            walk(piece['items'], at + '[]')
    for tool in assistant_tools.all_tools().values():
        walk(tool.input, tool.name)


# ── On a real show ────────────────────────────────────────────────────────

@pytest.fixture(scope='module')
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope='module')
def a(e2e_server, _guard):
    yield rig.Assistant(e2e_server)
    assistant_link.set_on(False)


@pytest.fixture(scope='module')
def page(pw_browser, e2e_server, a):
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 900})
    p = context.new_page()
    p.errors = []
    p.on('pageerror', lambda e: p.errors.append(str(e)))
    open_app(p, e2e_server)
    yield p
    assert p.errors == []
    context.close()


@pytest.fixture()
def show(page):
    page.bring_to_front()
    ids = rig.make_screens(page, [{'name': 'SL 1'}, {'name': 'SL 2', 'offset_x': 600}, {'name': 'Roof', 'offset_x': 1200}])
    rig.plug_in(page, 'novastar-vx1000', 'FOH', ids)
    return ids


def test_what_reads_answers_the_same(page, a, show):
    for name, tool in assistant_tools.all_tools().items():
        if tool.kind != 'read' or tool.input.get('required') or name == 'get_picture':
            continue
        assert a.call('use_read_tool', tool=name) == a.call(name), name
    got = a.call('use_read_tool', tool='get_cabinets', arguments={'screen': 'SL 1'})
    assert got == a.call('get_cabinets', screen='SL 1')
    out = a.result('use_read_tool', {'tool': 'get_picture', 'arguments': {'screen': 'SL 1', 'width': 200}})
    assert out['content'][0]['type'] == 'image'
    assert rig.steps(page) == []


def test_a_change_is_one_step_and_a_trial_is_none(page, a, show):
    args = {'screens': ['SL 1', 'SL 2'], 'set': {'bit_depth': 10}}
    before = rig.show_json(page)
    dry = a.call('use_delete_tool', tool='set_screen_data', arguments={**args, 'dry_run': True})
    assert dry == a.call('set_screen_data', **args, dry_run=True) and rig.show_json(page) == before
    got = a.call('use_delete_tool', tool='set_screen_data', arguments=args)
    assert got['changed'] == 2 and rig.steps(page) == [got['step']] == ['Assistant: Data settings of 2 screens']
    a.call('undo')
    assert rig.show_json(page) == before


def test_locked_and_asked_the_same(page, a, show):
    a.call('set_screens_locked', screens=['Roof'], locked=True)
    args = {'screens': ['Roof'], 'visible': False}
    said = a.refused('use_change_tool', tool='set_screens_visible', arguments=args)
    assert said == a.refused('set_screens_visible', **args) and 'Roof is locked.' in said
    later = a.start('use_delete_tool', tool='delete_screens', arguments={'screens': ['SL 2']})
    page.locator('#assistant-ask button').get_by_text('Allow', exact=True).click()
    out = later.result(60)
    assert not out['isError'] and [s['name'] for s in a.call('list_screens')['screens']] == ['SL 1', 'Roof']


def test_the_log_says_which_tool_ran(page, a, show, monkeypatch):
    import app
    lines = []
    monkeypatch.setattr(app, 'log_event', lambda action, details=None, **kw: lines.append((action, details)))
    a.call('use_read_tool', tool='list_groups', arguments={})
    a.refused('use_read_tool', tool='ungroup', arguments={})
    assert [(x, d['tool'], d['by']) for x, d in lines if x.startswith('assistant_call')] == [
        ('assistant_call', 'list_groups', 'use_read_tool'), ('assistant_call_refused', 'use_read_tool', 'use_read_tool')]
