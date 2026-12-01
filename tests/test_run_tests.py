"""scripts/run_tests.py, the one command that runs the tests locally.

CI never runs the command itself, so these keep its parts working: the
picking of modules from a changed-file list, the summary read from a
JUnit file, the lock, and the rules it shares with the suite."""

import importlib.util
import os
import re
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location('run_tests', ROOT / 'scripts' / 'run_tests.py')
rt = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(rt)


@pytest.fixture
def fake_tests(tmp_path):
    tests = tmp_path / 'tests'
    tests.mkdir()
    files = {
        'test_idm_phone_swap.py': 'def test_a(): pass\n',
        'test_phone_page.py': 'URL = "/static/js/idm-phone.js"\n',
        'test_routes.py': 'import routes_project\n',
        'test_other.py': 'x = "app-idm-phone.js"  # another file\n',
        'test_app_word.py': 'import app\n',
        'test_app_file.py': 'SOURCE = "src/app.py"\n',
        'test_version.py': '',
        'test_release_notes.py': '',
        'test_js_modules.py': '',
        'test_private_fixtures_stay_private.py': '',
        'test_run_tests.py': '',
        'test_tour_anchors.py': 'def test_x(e2e_server): pass\n',
    }
    for name, text in files.items():
        (tests / name).write_text(text, encoding='utf-8')
    return tests


def test_a_changed_source_file_picks_the_modules_that_name_it(fake_tests):
    picks, notes = rt.select_modules(['src/static/js/idm-phone.js'], tests_dir=fake_tests)
    assert 'tests/test_idm_phone_swap.py' in picks          # by its own name
    assert 'tests/test_phone_page.py' in picks              # by what it says
    assert 'tests/test_other.py' not in picks               # app-idm-phone is another file
    assert 'tests/test_routes.py' not in picks
    assert picks['tests/test_phone_page.py'][0] == 'names idm-phone (src/static/js/idm-phone.js)'
    # a page change also runs the guide steps; the quick checks always run
    assert 'tests/test_tour_anchors.py' in picks
    for module in rt.QUICK_CHECKS:
        assert picks[module] == ['quick check, always runs']
    assert notes == []


def test_changed_test_modules_and_python_modules(fake_tests):
    picks, _ = rt.select_modules(['tests/test_routes.py', 'src/routes_project.py',
                                  'tests/test_gone.py'], tests_dir=fake_tests)
    assert picks['tests/test_routes.py'][0] == 'changed'
    assert 'names routes_project (src/routes_project.py)' in picks['tests/test_routes.py']
    assert 'tests/test_tour_anchors.py' not in picks        # no page file changed
    assert not any('gone' in m for m in picks)               # a deleted module is not run


def test_a_common_word_name_is_looked_for_by_its_file_name(fake_tests):
    picks, _ = rt.select_modules(['src/app.py'], tests_dir=fake_tests)
    assert 'tests/test_app_file.py' in picks
    assert 'tests/test_app_word.py' not in picks


def test_changes_no_name_search_covers_are_noted(fake_tests):
    picks, notes = rt.select_modules(['tests/conftest.py', 'src/nobody_names_this.py'],
                                     tests_dir=fake_tests)
    assert any('conftest.py' in n and '--all' in n for n in notes)
    assert any('nobody_names_this' in n for n in notes)
    assert set(picks) == set(rt.QUICK_CHECKS)


def test_the_quick_checks_are_real_modules():
    for module in rt.QUICK_CHECKS + rt.UI_CHECKS:
        assert (ROOT / module).is_file(), module


def test_the_python_rule_is_the_suites():
    conftest = (ROOT / 'tests' / 'conftest.py').read_text(encoding='utf-8')
    m = re.search(r'^MIN_PYTHON = \((\d+), (\d+)\)', conftest, re.M)
    assert m and (int(m.group(1)), int(m.group(2))) == rt.MIN_PYTHON


def test_the_venv_path_comes_from_the_home_folder(tmp_path):
    assert rt.expected_python(tmp_path, windows=True) == \
        tmp_path / '.venvs' / 'led-raster' / 'Scripts' / 'python.exe'
    assert rt.expected_python(tmp_path, windows=False) == \
        tmp_path / '.venvs' / 'led-raster-designer' / 'bin' / 'python'


JUNIT = """<?xml version="1.0" encoding="utf-8"?>
<testsuites><testsuite name="pytest" tests="{total}">
<testcase classname="tests.test_a" name="test_ok" time="0.1"/>
<testcase classname="tests.test_a" name="test_skip"><skipped message="nope"/></testcase>
<testcase classname="tests.test_show" name="test_live"><skipped message="private show fixture tests/fixtures-local/x.json not present (client data, never committed; CI skips)"/></testcase>
<testcase classname="tests.test_a.TestThing" name="test_bad[one]"><failure message="AssertionError: assert 3 == 4">def test_bad():
&gt;       assert 3 == 4
E       AssertionError: assert 3 == 4
E        +  where 3 = len([1, 2, 3])</failure></testcase>
<testcase classname="tests.test_b" name="test_setup"><error message="failed on setup with &quot;RuntimeError: no server&quot;">E   RuntimeError: no server</error></testcase>
<testcase classname="tests.test_show" name="test_private[Some Client.json]"><failure message="AssertionError: Some Client binder">E   AssertionError: Some Client binder</failure></testcase>
{more}
</testsuite></testsuites>
"""


def _junit(tmp_path, more_failures=0):
    more = '\n'.join(
        f'<testcase classname="tests.test_c" name="test_{i}"><failure message="boom {i}">E   boom {i}</failure></testcase>'
        for i in range(more_failures))
    path = tmp_path / 'junit.xml'
    path.write_text(JUNIT.format(total=6 + more_failures, more=more), encoding='utf-8')
    return path


def test_the_summary_reads_counts_and_failures(tmp_path):
    counts, failures = rt.read_junit(_junit(tmp_path), private_modules={'tests/test_show.py'})
    assert counts == {'passed': 1, 'failed': 2, 'errors': 1, 'skipped': 2, 'private_skips': 1}
    kinds = [(k, n) for k, n, _ in failures]
    assert ('FAILED', 'tests/test_a.py::TestThing::test_bad[one]') in kinds
    assert ('ERROR', 'tests/test_b.py::test_setup') in kinds
    bad = dict(((k, n), d) for k, n, d in failures)
    assert bad[('FAILED', 'tests/test_a.py::TestThing::test_bad[one]')] == [
        'AssertionError: assert 3 == 4', '+  where 3 = len([1, 2, 3])']
    # a private-fixture module's failure says nothing about the show
    private = [(n, d) for k, n, d in failures if 'test_show' in n]
    assert private == [('tests/test_show.py::test_private[...]',
                        ['(private show fixture: see the log)'])]
    assert 'Some Client' not in repr(failures)


def test_the_summary_stays_short_with_many_failures(tmp_path):
    counts, failures = rt.read_junit(_junit(tmp_path, more_failures=60))
    import datetime
    lines = rt.format_summary(
        mode='all', command='python -m pytest tests/', started=datetime.datetime(2026, 11, 30, 9, 0),
        seconds=1234, counts=counts, failures=failures, returncode=1,
        build_problems=[], private_note='3 file(s), from this checkout', time_wait_peak=900)
    assert len(lines) <= 40
    text = '\n'.join(lines)
    assert 'Result: FAILED  (passed 1, failed 62, errors 1, skipped 2 (1 need private show fixtures))' in text
    assert f'and {len(failures) - rt.FAILURES_SHOWN} more, see the log' in text
    assert 'took 20m 34s' in text
    assert 'Log: ' in text


def test_a_run_that_stopped_early_says_so(tmp_path):
    import datetime
    lines = rt.format_summary(
        mode='changed', command='python -m pytest x', started=datetime.datetime.now(),
        seconds=5, counts=None, failures=[], returncode=3,
        log_tail=['line'] * 50 + ['Exit: The e2e server could not start'])
    assert 'exit code 3' in lines[3]
    assert '    Exit: The e2e server could not start' in lines
    assert len(lines) < 20


def test_the_lock_waits_then_takes_over_an_ended_run(tmp_path):
    lock = tmp_path / 'run.lock'
    held = rt.acquire_lock('first', 10, lock=lock)
    assert rt.read_owner(held)['pid'] == os.getpid()
    # held by a live process (this one): a second taker waits, then gives up
    said = []
    with pytest.raises(rt.LockTimeout):
        rt.acquire_lock('second', 0, lock=lock, poll_s=0.01, say=said.append)
    assert len(said) == 1 and said[0].startswith('waiting for another test run (pid ')
    # an owner whose process has ended, or one far too old, is stale
    owner = rt.read_owner(held)
    assert not rt.lock_is_stale(lock, owner)
    assert rt.lock_is_stale(lock, dict(owner, pid=2 ** 22 + 7))
    assert rt.lock_is_stale(lock, dict(owner, since=time.time() - rt.LOCK_STALE_S - 1))
    rt.release_lock(held)
    assert not lock.exists()
