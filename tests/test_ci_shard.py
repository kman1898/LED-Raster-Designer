"""The CI shard split (ci_shard.py) runs every module exactly once, by
expected time, and stays put when a module is added."""

import json
import os
import re
import subprocess
import sys
import warnings

import pytest

import ci_shard
from ci_shard import (assign_shards, is_browser_test, load_timings,
                      module_seconds, parse_shard, read_junit, shard_minutes,
                      write_timings)

TESTS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(TESTS)
SHARDS = 5
# The browser job's timeout-minutes is 60; a shard expected past this is
# one bad run from being cut off.
SHARD_MINUTES_LIMIT = 40
# Modules on default seconds, as a share of the suite, before the timings
# file must be refreshed (ci_shard.py refresh).
DEFAULTED_SHARE_LIMIT = 0.15


def test_parse_shard():
    assert parse_shard('2/4') == (2, 4)
    for bad in ('0/4', '5/4', '4', 'a/b', ''):
        with pytest.raises(ValueError):
            parse_shard(bad)


def test_browser_tests_are_told_apart():
    assert is_browser_test(['pw_browser', 'request'])
    assert is_browser_test(['server_project_guard'])
    assert not is_browser_test(['client'])


def test_a_module_weighs_its_recorded_seconds_scaled_to_its_tests_now():
    timings = {'tests/test_a.py': (600.0, 20), 'tests/test_empty.py': (5.0, 0)}
    assert module_seconds('tests/test_a.py', 20, 20, timings) == 600
    assert module_seconds('tests/test_a.py', 30, 30, timings) == 900
    # Missing, or recorded with no tests: the default for its tests.
    default = 4 * ci_shard.DEFAULT_SECONDS['browser'] + 6 * ci_shard.DEFAULT_SECONDS['other']
    assert module_seconds('tests/test_new.py', 10, 4, timings) == pytest.approx(default)
    assert module_seconds('tests/test_empty.py', 10, 4, timings) == pytest.approx(default)


def _weights(count=540):
    # Heavy tailed like the real suite: most modules small, a few large.
    return {f'tests/test_{i:03}.py': float((i * 37) % 50 + 1) * (20 if i % 97 == 0 else 1)
            for i in range(count)}


def test_every_module_lands_in_exactly_one_shard_and_the_split_is_stable():
    weights = _weights()
    a = assign_shards(weights, SHARDS)
    assert set(a) == set(weights) and set(a.values()) == set(range(1, SHARDS + 1))
    assert a == assign_shards(dict(reversed(list(weights.items()))), SHARDS)
    share = sum(weights.values()) / SHARDS
    for k in range(1, SHARDS + 1):
        load = sum(w for m, w in weights.items() if a[m] == k)
        assert abs(load - share) <= max(weights.values()), (k, load, share)


def test_adding_a_module_moves_only_the_modules_next_to_the_cuts():
    """A new module of weight w shifts each cut by less than w, so only
    modules whose midpoints lie within w of a cut can move: per cut, at
    most w plus one module's weight. The old split moved most modules."""
    weights = _weights()
    before = assign_shards(weights, SHARDS)
    for new_weight in (1.0, 60.0, 900.0):
        after = assign_shards({**weights, 'tests/test_new_module.py': new_weight}, SHARDS)
        moved = [m for m in before if before[m] != after[m]]
        assert sum(weights[m] for m in moved) <= (SHARDS - 1) * (new_weight + max(weights.values()))
        assert len(moved) < len(weights) / 10, (new_weight, len(moved))
    tiny = assign_shards({**weights, 'tests/test_new_module.py': 0.5}, SHARDS)
    assert sum(1 for m in before if before[m] != tiny[m]) <= SHARDS - 1


def test_no_weight_at_all_still_assigns_every_module():
    assert assign_shards({'tests/test_a.py': 0, 'tests/test_b.py': 0}, 3) == {
        'tests/test_a.py': 1, 'tests/test_b.py': 1}
    assert assign_shards({}, 3) == {}


def test_shard_minutes_divide_by_the_workers():
    minutes = shard_minutes({'a': 240.0, 'b': 120.0}, {'a': 1, 'b': 2}, 2)
    assert minutes == [240 / ci_shard.WORKERS / 60, 120 / ci_shard.WORKERS / 60]


def test_timings_refresh_from_junit_and_read_back(tmp_path):
    (tmp_path / 'junit-shard-1.xml').write_text(
        '<testsuites><testsuite>'
        '<testcase file="tests/test_a.py" classname="tests.test_a" name="t1" time="2.5"/>'
        '<testcase file="tests/test_a.py" classname="tests.test_a" name="t2" time="1.5"/>'
        '<testcase classname="tests.test_b.TestB" name="t3" time="0.31"/>'
        '</testsuite></testsuites>', encoding='utf-8')
    timings = read_junit([tmp_path / 'junit-shard-1.xml'])
    assert timings == {'tests/test_a.py': (4.0, 2), 'tests/test_b.py': (0.31, 1)}
    path = tmp_path / 'ci_timings.json'
    write_timings(timings, path)
    assert load_timings(path) == {'tests/test_a.py': (4.0, 2), 'tests/test_b.py': (0.3, 1)}
    assert load_timings(tmp_path / 'missing.json') == {}


def test_a_refresh_from_several_runs_takes_each_modules_mean():
    older = {'tests/test_a.py': (100.0, 10), 'tests/test_gone.py': (5.0, 1)}
    newer = {'tests/test_a.py': (300.0, 20), 'tests/test_new.py': (8.0, 4)}
    # test_a: 10 then 15 seconds a test, 12.5 on average, 20 tests now.
    assert ci_shard.mean_of_runs([older, newer]) == {
        'tests/test_a.py': (250.0, 20), 'tests/test_gone.py': (5.0, 1),
        'tests/test_new.py': (8.0, 4)}


def test_the_ci_job_runs_the_split_as_planned():
    """The browser job's worker count is WORKERS, it keeps conftest's
    heaviest-first order and it saves the timings a refresh reads."""
    with open(os.path.join(ROOT, '.github', 'workflows', 'ci.yml'), encoding='utf-8') as f:
        line = next(line for line in f if 'LRD_CI_SHARD=' in line)
    assert f'/{SHARDS} ' in line
    assert f' -n {ci_shard.WORKERS} ' in line
    assert '--dist loadfile' in line and '--no-loadscope-reorder' in line
    assert '--junitxml=test-results/junit-shard-' in line


def _collected(shard=None, plan_path=None):
    """Module of each collected test, in collection order."""
    env = dict(os.environ)
    env.pop('LRD_CI_SHARD', None)
    env.pop('LRD_CI_SHARD_PLAN', None)
    if shard:
        env['LRD_CI_SHARD'] = shard
    if plan_path:
        env['LRD_CI_SHARD_PLAN'] = str(plan_path)
    out = subprocess.run(
        [sys.executable, '-m', 'pytest', 'tests', '--collect-only', '-q',
         '-p', 'no:cacheprovider', '-p', 'no:xdist'],
        cwd=ROOT, env=env, capture_output=True, text=True, timeout=300)
    assert out.returncode == 0, out.stdout[-2000:] + out.stderr[-2000:]
    return [line.split('::', 1)[0] for line in out.stdout.splitlines()
            if re.match(r'tests/\S+\.py::', line)]


@pytest.fixture(scope='module')
def real_split(tmp_path_factory):
    plan_path = tmp_path_factory.mktemp('plan') / 'plan.json'
    shards = [_collected(f'1/{SHARDS}', plan_path)]
    shards += [_collected(f'{k}/{SHARDS}') for k in range(2, SHARDS + 1)]
    with open(plan_path, encoding='utf-8') as f:
        plan = json.load(f)
    return shards, plan


def test_the_real_suite_splits_into_five_shards_that_cover_it_once(real_split):
    shards, _ = real_split
    sets = [set(s) for s in shards]
    every = set(_collected())
    union = set().union(*sets)
    assert sum(len(s) for s in sets) == len(union), 'a module ran in two shards'
    assert union == every, sorted(every ^ union)


def test_each_shard_runs_its_heaviest_modules_first(real_split):
    shards, plan = real_split
    seconds = {m: v['seconds'] for m, v in plan['modules'].items()}
    for modules in shards:
        order = [m for i, m in enumerate(modules) if i == 0 or modules[i - 1] != m]
        assert len(order) == len(set(modules)), 'a module came in two pieces'
        assert [seconds[m] for m in order] == sorted((seconds[m] for m in order), reverse=True)


def test_the_timings_file_still_fits_the_suite(real_split):
    """Fails when the modules on default seconds are too much of the suite
    or a shard is expected near the job limit: refresh ci_timings.json from
    a green run's browser-timings artifacts (ci_shard.py refresh)."""
    _, plan = real_split
    modules = plan['modules']
    weights = {m: v['seconds'] for m, v in modules.items()}
    shards = {m: v['shard'] for m, v in modules.items()}
    defaulted = sorted(m for m, v in modules.items() if not v['recorded'])
    if defaulted or plan['stale']:
        warnings.warn(f'ci_timings.json: {len(defaulted)} modules on default seconds '
                      f'({", ".join(defaulted)}), {len(plan["stale"])} entries for '
                      f'modules that are gone ({", ".join(plan["stale"])})')
    total = sum(weights.values())
    share = sum(weights[m] for m in defaulted) / total
    assert share <= DEFAULTED_SHARE_LIMIT, (
        f'{share:.0%} of the suite is on default seconds; refresh ci_timings.json')
    minutes = shard_minutes(weights, shards, SHARDS)
    assert max(minutes) <= SHARD_MINUTES_LIMIT, (
        f'a shard is expected to take {max(minutes):.1f} min: {minutes}')
