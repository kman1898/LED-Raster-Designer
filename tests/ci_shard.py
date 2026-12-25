"""Split the test modules into CI shards (2026-10-16, by time 2026-12-25).

CI's browser job runs as several parallel jobs; each sets
LRD_CI_SHARD="k/n" and conftest keeps only the modules that land in shard
k. A module is never split, so the module-scoped project guards still hold,
and every module lands in exactly one shard, so the shards together run the
whole suite.

Each module weighs its expected seconds. Test counts were a poor stand-in:
per browser test, modules ranged from about 1 to 63 seconds (CI timings of
2026-12-25), so a shard could get twice the time of another with the same
weight. ci_timings.json holds each module's measured seconds and test
count from CI. A stored file goes stale, so it is only ever a hint:

- a module missing from it (new, or renamed) gets a default from its
  collected tests, DEFAULT_SECONDS per browser test and per other test;
- a module whose test count changed scales its seconds by the new count;
- an entry for a module that is gone is ignored.

test_ci_shard.py fails when the modules on defaults add up to too much of
the suite, or a shard is expected near the job limit; refresh the file
then (refresh below).

The split itself is stable: the modules are laid out in a fixed order
(a hash of each name, the same on every machine) and cut into n runs of
equal seconds, each module going to the run its midpoint falls in. A new
module only shifts the cuts by its own seconds, so it moves a few modules
next to them; the old split, heaviest first onto the lightest shard,
reshuffled nearly every module whenever one was added (2026-12-25: one new
module put 56 minutes on one shard of a 60 minute job).

Within a shard conftest orders the modules heaviest first and CI passes
--no-loadscope-reorder, so xdist hands them out in that order: a 20 minute
module starts at once instead of last.

A module's time varies from run to run (a binder module took 8 minutes in
one run and 13 in the next, 2026-12-25), so refresh from two runs or more:
each module gets its mean.

    python tests/ci_shard.py refresh DIR...  rewrite ci_timings.json from
                                             the junit-shard-*.xml files,
                                             one DIR per run (gh run
                                             download RUN -p
                                             'browser-timings-*' -D DIR)
    python tests/ci_shard.py plan [N]        the split of the suite as it
                                             is now, minutes per shard
"""

import glob
import hashlib
import json
import os
import sys
import xml.etree.ElementTree as ET

TESTS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(TESTS)
TIMINGS = os.path.join(TESTS, 'ci_timings.json')

BROWSER_FIXTURES = frozenset({'e2e_server', 'pw_browser', 'server_project_guard'})
# Mean seconds per test over the suite in CI (2026-12-25): browser tests
# 1.9, the rest 0.1. Only modules missing from ci_timings.json use them.
DEFAULT_SECONDS = {'browser': 1.9, 'other': 0.1}
# pytest -n in CI's browser job: a shard's minutes are its seconds / WORKERS.
WORKERS = 2


def parse_shard(spec):
    """(k, n) from "k/n" with 1 <= k <= n, else ValueError."""
    try:
        k, n = (int(part) for part in str(spec).split('/'))
    except ValueError:
        raise ValueError(f'LRD_CI_SHARD must look like "2/4", not {spec!r}')
    if not 1 <= k <= n:
        raise ValueError(f'LRD_CI_SHARD {spec!r}: shard must be 1..{n}')
    return k, n


def is_browser_test(fixturenames):
    return bool(BROWSER_FIXTURES.intersection(fixturenames))


def load_timings(path=TIMINGS):
    """{module: (seconds, tests)} from ci_timings.json; {} without it."""
    try:
        with open(path, encoding='utf-8') as f:
            raw = json.load(f)
    except FileNotFoundError:
        return {}
    return {m: (float(v[0]), int(v[1])) for m, v in raw.items()}


def module_seconds(module, tests, browser_tests, timings):
    """Expected seconds of MODULE with TESTS collected tests, BROWSER_TESTS
    of them browser tests: its recorded seconds scaled to its test count
    now, else the default for its tests."""
    recorded = timings.get(module)
    if recorded and recorded[1] > 0:
        return recorded[0] * tests / recorded[1]
    return (browser_tests * DEFAULT_SECONDS['browser']
            + (tests - browser_tests) * DEFAULT_SECONDS['other'])


def _spot(module):
    return hashlib.sha1(module.encode('utf-8')).hexdigest()


def assign_shards(weights, n):
    """{module: shard 1..n} for WEIGHTS {module: seconds}: the modules in
    hash order, cut into n runs of equal weight by each module's midpoint.
    Every worker and every job computes the same split."""
    total = sum(weights.values())
    out = {}
    done = 0.0
    for module in sorted(weights, key=lambda m: (_spot(m), m)):
        middle = done + weights[module] / 2
        out[module] = min(n, int(middle * n / total) + 1) if total > 0 else 1
        done += weights[module]
    return out


def shard_minutes(weights, shards, n):
    """Expected minutes of each shard 1..n, its seconds over the WORKERS."""
    loads = [0.0] * n
    for module, shard in shards.items():
        loads[shard - 1] += weights[module]
    return [load / WORKERS / 60 for load in loads]


def read_junit(paths):
    """{module: (seconds, tests)} summed over the junit XML files PATHS."""
    out = {}
    for path in paths:
        for case in ET.parse(path).getroot().iter('testcase'):
            module = case.get('file')
            if not module:
                module = '/'.join(case.get('classname', '').split('.')[:2]) + '.py'
            module = module.replace('\\', '/')
            seconds, tests = out.get(module, (0.0, 0))
            out[module] = (seconds + float(case.get('time') or 0), tests + 1)
    return out


def mean_of_runs(runs):
    """{module: (seconds, tests)} from RUNS, a list of read_junit results
    oldest first: each module's mean seconds per test over the runs that
    have it, times its test count in the latest of them."""
    out = {}
    for module in set().union(*runs):
        have = [run[module] for run in runs if module in run and run[module][1]]
        tests = have[-1][1]
        out[module] = (tests * sum(s / t for s, t in have) / len(have), tests)
    return out


def write_timings(timings, path=TIMINGS):
    """One module a line, sorted, so two branches adding modules rarely
    touch the same lines."""
    lines = [f'  {json.dumps(m)}: [{s:.1f}, {t}]'
             for m, (s, t) in sorted(timings.items())]
    with open(path, 'w', encoding='utf-8') as f:
        f.write('{\n' + ',\n'.join(lines) + '\n}\n')


def plan(n, env=None):
    """The split of the suite as collected now: {module: {shard, seconds,
    recorded}} from a collect-only run (conftest writes LRD_CI_SHARD_PLAN)."""
    import subprocess
    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        out_path = os.path.join(tmp, 'plan.json')
        env = dict(os.environ if env is None else env)
        env.update(LRD_CI_SHARD=f'1/{n}', LRD_CI_SHARD_PLAN=out_path)
        run = subprocess.run(
            [sys.executable, '-m', 'pytest', 'tests', '--collect-only', '-q',
             '-p', 'no:cacheprovider', '-p', 'no:xdist'],
            cwd=ROOT, env=env, capture_output=True, text=True, timeout=300)
        if run.returncode != 0:
            raise RuntimeError(run.stdout[-2000:] + run.stderr[-2000:])
        with open(out_path, encoding='utf-8') as f:
            return json.load(f)


def _main(argv):
    if len(argv) >= 2 and argv[0] == 'refresh':
        runs = []
        for folder in argv[1:]:
            found = sorted(glob.glob(os.path.join(folder, '**', 'junit-shard-*.xml'),
                                     recursive=True))
            if not found:
                sys.exit(f'no junit-shard-*.xml under {folder}')
            runs.append(read_junit(found))
        timings = mean_of_runs(runs)
        write_timings(timings)
        print(f'{len(timings)} modules from {len(runs)} runs, '
              f'{sum(s for s, _ in timings.values()) / 60:.1f} worker-minutes')
        return
    if argv and argv[0] == 'plan':
        n = int(argv[1]) if len(argv) > 1 else 5
        p = plan(n)
        weights = {m: v['seconds'] for m, v in p['modules'].items()}
        shards = {m: v['shard'] for m, v in p['modules'].items()}
        for k, minutes in enumerate(shard_minutes(weights, shards, n), 1):
            count = sum(1 for s in shards.values() if s == k)
            print(f'shard {k}/{n}: {count:4} modules, {minutes:5.1f} min')
        guessed = sorted(m for m, v in p['modules'].items() if not v['recorded'])
        print(f'{len(guessed)} modules on defaults: {", ".join(guessed) or "none"}')
        print(f'{len(p["stale"])} entries for modules that are gone: '
              f'{", ".join(p["stale"]) or "none"}')
        return
    sys.exit(__doc__)


if __name__ == '__main__':
    _main(sys.argv[1:])
