"""Run the tests on this machine and print a short summary.

    <venv python> scripts/run_tests.py              what this branch changed
    <venv python> scripts/run_tests.py --all        the whole suite, like CI
    <venv python> scripts/run_tests.py --files tests/test_x.py -k name

The venv python is ~/.venvs/led-raster/Scripts/python.exe on Windows and
~/.venvs/led-raster-designer/bin/python on a Mac. Any other interpreter is
refused: a result from another Python does not count.

Modes
  (default)  Runs what this branch touches compared with origin/dev/draft
             (from where the branch left it, plus uncommitted and new
             files): every changed test module, every test module that
             names a changed file (a change to src/static/js/idm-phone.js
             picks the modules that say idm-phone or idm_phone), and the
             quick checks that always run. Each picked module is printed
             with the reason, one line each.
  --all      Every test module, browser tests included, the way CI runs
             them.
  --files    Everything after it goes to pytest as it is: paths, -k, -x.

Only the summary reaches the screen. pytest's own output goes to
test-results/last-run.log and its results to test-results/junit.xml; the
summary is also saved as test-results/summary.txt. The exit code is 0 only
when nothing failed.

One run that can open a browser holds a lock (in the system temp folder),
so two runs never drive browsers at once; the second one waits and says
for whom. A lock whose run has ended, or that is older than three hours, is
taken over.

Private show fixtures (tests/fixtures-local, never committed) are used when
they are there, or found in the main checkout when this is a worktree; the
summary gives only how many there are.

On Windows the run also watches the closed connections waiting to be freed
(TIME_WAIT): it waits for them to drain before it starts when there are
too many, and the summary gives the highest count seen.

It does not replace CI: CI also runs on Mac, Windows and Linux, and checks
the builds. tests/test_run_tests.py keeps the picking and the summary
working.
"""

import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TESTS = ROOT / 'tests'
RESULTS = ROOT / 'test-results'
LOG = RESULTS / 'last-run.log'
JUNIT = RESULTS / 'junit.xml'
SUMMARY = RESULTS / 'summary.txt'

# The same rule as MIN_PYTHON in tests/conftest.py (test_run_tests pins it).
MIN_PYTHON = (3, 11)

BASE_REF = 'origin/dev/draft'

# Cheap modules that run in the default mode whatever changed: the version
# and release notes checks, the front end's module layout, the private
# fixtures staying private, and this command's own test.
QUICK_CHECKS = (
    'tests/test_version.py',
    'tests/test_release_notes.py',
    'tests/test_js_modules.py',
    'tests/test_private_fixtures_stay_private.py',
    'tests/test_run_tests.py',
)
# The guides' steps act on the page, so any change to the page runs them.
UI_CHECKS = ('tests/test_tour_anchors.py',)
UI_PREFIXES = ('src/static/', 'src/templates/')

# A file whose bare name is a common word is looked for by its full name:
# "app", "index" or "canvas" alone would pick most of the suite.
GENERIC_STEMS = frozenset({
    'app', 'index', 'main', 'style', 'styles', 'helpers', 'layout',
    'controls', 'canvas', 'theme', 'updater', 'version', 'readme',
    'requirements', 'license', 'makefile', 'start', 'data', 'test',
})
# Changes that every module depends on: no name search can find them all.
EVERYTHING = frozenset({'tests/conftest.py'})

BROWSER_MARKERS = ('e2e_server', 'pw_browser', 'server_project_guard',
                   'sync_playwright', 'guide_suite')
PRIVATE_MARKERS = ('private_fixture', 'fixtures-local')

LOCK_STALE_S = 3 * 3600
TIME_WAIT_START_LIMIT = 8000      # wait before starting when above this
TIME_WAIT_RESUME = 3000           # ... until it drops below this
FAILURES_SHOWN = 8


# ── The interpreter ──────────────────────────────────────────────────────

def expected_python(home=None, windows=None):
    home = Path(home) if home else Path.home()
    windows = (os.name == 'nt') if windows is None else windows
    if windows:
        return home / '.venvs' / 'led-raster' / 'Scripts' / 'python.exe'
    return home / '.venvs' / 'led-raster-designer' / 'bin' / 'python'


def interpreter_problem():
    """None when this is the project venv on Python 3.11+, else the
    message saying which interpreter to use."""
    want = expected_python()
    venv = want.parent.parent
    try:
        same = Path(sys.prefix).resolve() == venv.resolve()
    except OSError:
        same = False
    if same and sys.version_info[:2] >= MIN_PYTHON:
        return None
    return (f'This must run under the project venv, not {sys.executable} '
            f'(Python {sys.version.split()[0]}).\nRun it as:\n  "{want}" '
            f'scripts/run_tests.py\n(the venv needs Python '
            f'{MIN_PYTHON[0]}.{MIN_PYTHON[1]} or newer, the same as CI).')


# ── What changed, and which modules that picks ───────────────────────────

def git(*args):
    out = subprocess.run(['git', *args], cwd=ROOT, capture_output=True,
                         text=True, encoding='utf-8', errors='replace')
    if out.returncode != 0:
        raise RuntimeError(f'git {" ".join(args)}: {out.stderr.strip()}')
    return out.stdout


def changed_files(base_ref=BASE_REF):
    """(base sha, [paths]) this branch touches against BASE_REF: committed
    since the merge-base, uncommitted, and new untracked files."""
    base = git('merge-base', 'HEAD', base_ref).strip()
    paths = set(git('diff', '--name-only', base).split('\n'))
    paths |= set(git('ls-files', '--others', '--exclude-standard').split('\n'))
    return base, sorted(p.strip() for p in paths if p.strip())


def name_keys(path):
    """The names a test would use for PATH: idm-phone.js gives idm-phone
    and idm_phone; a common-word name (app.py) only its file name."""
    name = path.rsplit('/', 1)[-1]
    stem = name.split('.', 1)[0] if not name.startswith('.') else name
    if not stem or stem.lower() in GENERIC_STEMS or len(stem) < 4:
        return [name]
    keys = [stem]
    for alt in (stem.replace('-', '_'), stem.replace('_', '-')):
        if alt not in keys:
            keys.append(alt)
    return keys


def _mentions(text, key):
    return re.search(r'(?<![\w-])' + re.escape(key) + r'(?![\w-])', text) is not None


def _named_by_module(module_name, key):
    """test_idm_phone_swap names idm_phone: the key as whole words of the
    module's own name."""
    words = module_name[len('test_'):] if module_name.startswith('test_') else module_name
    key = key.replace('-', '_').lower()
    return re.search(r'(?<![a-z0-9])' + re.escape(key) + r'(?![a-z0-9])', words) is not None


def test_modules(tests_dir=TESTS):
    return sorted(p for p in Path(tests_dir).glob('test_*.py'))


def select_modules(changed, tests_dir=TESTS, texts=None):
    """Pick the test modules for CHANGED (repo-relative paths, forward
    slashes). Returns (picks, notes): picks is an ordered {module path:
    [reasons]} with module paths like tests/test_x.py, notes are lines to
    print (a change no name search covers)."""
    tests_dir = Path(tests_dir)
    modules = test_modules(tests_dir)
    if texts is None:
        texts = {}
    def text_of(p):
        if p not in texts:
            try:
                texts[p] = p.read_text(encoding='utf-8', errors='replace')
            except OSError:
                texts[p] = ''
        return texts[p]

    rel = {p: f'tests/{p.name}' for p in modules}
    picks = {}
    notes = []

    def pick(module, reason):
        picks.setdefault(module, [])
        if reason not in picks[module]:
            picks[module].append(reason)

    existing = set(rel.values())
    for path in changed:
        if path in existing:
            pick(path, 'changed')
    for path in changed:
        if path in EVERYTHING:
            notes.append(f'{path} changed: every module uses it, run --all to cover them all')
            continue
        if path in existing:
            continue
        if path.startswith('tests/test_') and path.endswith('.py'):
            continue                      # a test module this branch deleted
        keys = name_keys(path)
        found = False
        for p in modules:
            if p.name == path.rsplit('/', 1)[-1]:
                continue
            for key in keys:
                if _named_by_module(p.stem, key) or _mentions(text_of(p), key):
                    pick(rel[p], f'names {key} ({path})')
                    found = True
                    break
        if not found and path.startswith(('src/', 'tests/')):
            notes.append(f'{path} changed: no test module names it')
    if any(p.startswith(UI_PREFIXES) for p in changed):
        for module in UI_CHECKS:
            if module in existing:
                pick(module, 'the page changed (guide steps act on it)')
    for module in QUICK_CHECKS:
        if module in existing:
            pick(module, 'quick check, always runs')
    return picks, notes


def is_browser_module(text):
    return any(m in text for m in BROWSER_MARKERS)


def is_private_module(text):
    return any(m in text for m in PRIVATE_MARKERS)


# ── Private show fixtures ────────────────────────────────────────────────

def private_fixtures_dir():
    """(folder, where) of the private show fixtures, or (None, None)."""
    env = os.environ.get('LRD_PRIVATE_FIXTURES')
    if env:
        return (Path(env), 'LRD_PRIVATE_FIXTURES') if Path(env).is_dir() else (None, None)
    own = TESTS / 'fixtures-local'
    if own.is_dir() and any(own.iterdir()):
        return own, 'this checkout'
    try:
        common = Path(git('rev-parse', '--path-format=absolute', '--git-common-dir').strip())
        main = common.parent / 'tests' / 'fixtures-local'
        if main.is_dir() and main.resolve() != own.resolve() and any(main.iterdir()):
            return main, 'the main checkout'
    except (RuntimeError, OSError):
        pass
    return None, None


# ── One browser run at a time ────────────────────────────────────────────

def lock_dir():
    return Path(tempfile.gettempdir()) / 'led-raster-designer-test-run.lock'


def pid_alive(pid):
    if not pid or pid <= 0:
        return False
    if os.name == 'nt':
        import ctypes
        kernel32 = ctypes.windll.kernel32
        handle = kernel32.OpenProcess(0x1000, False, int(pid))   # query limited info
        if not handle:
            return kernel32.GetLastError() == 5                   # access denied: it exists
        try:
            code = ctypes.c_ulong()
            if not kernel32.GetExitCodeProcess(handle, ctypes.byref(code)):
                return True
            return code.value == 259                              # STILL_ACTIVE
        finally:
            kernel32.CloseHandle(handle)
    try:
        os.kill(int(pid), 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def read_owner(lock):
    try:
        return json.loads((lock / 'owner.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None


def lock_is_stale(lock, owner, now=None, stale_s=LOCK_STALE_S):
    now = time.time() if now is None else now
    if owner is None:
        # being written right now, or left half-made: give it a moment
        try:
            return now - lock.stat().st_mtime > 60
        except OSError:
            return False
    if now - float(owner.get('since', 0)) > stale_s:
        return True
    return not pid_alive(owner.get('pid'))


class LockTimeout(Exception):
    pass


def acquire_lock(what, wait_s, lock=None, poll_s=5.0, say=print):
    lock = Path(lock) if lock else lock_dir()
    start = time.time()
    told = False
    while True:
        try:
            lock.mkdir()
        except FileExistsError:
            owner = read_owner(lock)
            if lock_is_stale(lock, owner):
                shutil.rmtree(lock, ignore_errors=True)
                continue
            if not told:
                since = datetime.datetime.fromtimestamp(float((owner or {}).get('since', time.time())))
                say(f'waiting for another test run (pid {(owner or {}).get("pid", "?")}, '
                    f'since {since:%H:%M}, {(owner or {}).get("what", "")})')
                told = True
            if time.time() - start > wait_s:
                raise LockTimeout(f'another test run still holds {lock} after '
                                  f'{wait_s // 60} minutes')
            time.sleep(poll_s)
            continue
        (lock / 'owner.json').write_text(json.dumps(
            {'pid': os.getpid(), 'since': time.time(), 'what': what,
             'where': str(ROOT)}), encoding='utf-8')
        return lock


def release_lock(lock):
    owner = read_owner(lock)
    if owner is None or owner.get('pid') == os.getpid():
        shutil.rmtree(lock, ignore_errors=True)


# ── Closed connections on Windows ────────────────────────────────────────

def time_wait_count():
    if os.name != 'nt':
        return None
    try:
        out = subprocess.run(['netstat', '-an', '-p', 'tcp'], capture_output=True,
                             text=True, timeout=60).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    return sum(1 for line in out.splitlines() if 'TIME_WAIT' in line)


def wait_for_ports(say=print, max_wait_s=300):
    count = time_wait_count()
    if count is None or count < TIME_WAIT_START_LIMIT:
        return
    say(f'waiting for {count} closed connections (TIME_WAIT) to drain before starting')
    deadline = time.time() + max_wait_s
    while time.time() < deadline:
        time.sleep(10)
        count = time_wait_count()
        if count is None or count < TIME_WAIT_RESUME:
            return


class PortWatch:
    """Samples the TIME_WAIT count while the run goes, keeps the peak."""

    def __init__(self, every_s=20):
        self.peak = None
        self._stop = threading.Event()
        self._every = every_s
        self._thread = None

    def __enter__(self):
        if os.name == 'nt':
            self._thread = threading.Thread(target=self._run, daemon=True)
            self._thread.start()
        return self

    def _run(self):
        while not self._stop.is_set():
            n = time_wait_count()
            if n is not None:
                self.peak = n if self.peak is None else max(self.peak, n)
            self._stop.wait(self._every)

    def __exit__(self, *exc):
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=70)


# ── CI's cheap build checks ──────────────────────────────────────────────

def build_checks(root=ROOT):
    """The quick checks of CI's Build Integrity and Lint jobs. Returns a
    list of problems (empty when all is well)."""
    problems = []
    src = Path(root) / 'src'
    version_txt = (src / 'VERSION.txt').read_text(encoding='utf-8', errors='replace')
    m = re.search(r'v(\d+\.\d+(?:\.\d+)*)', '\n'.join(version_txt.splitlines()[:20]))
    spec = (src / 'led_raster_designer.spec').read_text(encoding='utf-8', errors='replace')
    s = re.search(r"CFBundleShortVersionString.*?'(\d+\.\d+[^']*)'", spec)
    if not m or not s or m.group(1) != s.group(1):
        problems.append(f'spec version {s.group(1) if s else "?"} is not VERSION.txt '
                        f'{m.group(1) if m else "?"}')
    html = (src / 'templates' / 'index.html').read_text(encoding='utf-8', errors='replace')
    for ref in re.findall(r'(?:href|src)="/static/([^"]*)"', html):
        if not (src / 'static' / ref).is_file():
            problems.append(f'index.html names src/static/{ref}, which is missing')
    for f in sorted(src.glob('*.py')):
        try:
            compile(f.read_text(encoding='utf-8'), str(f), 'exec')
        except SyntaxError as e:
            problems.append(f'{f.relative_to(root).as_posix()} does not compile: {e.msg} (line {e.lineno})')
    try:
        import flake8  # noqa: F401
    except ImportError:
        return problems
    out = subprocess.run(
        [sys.executable, '-m', 'flake8', 'src/app.py', 'src/updater.py',
         'src/launcher_settings.py', '--select=E9,F63,F7,F82'],
        cwd=root, capture_output=True, text=True, encoding='utf-8', errors='replace')
    for line in out.stdout.splitlines()[:5]:
        problems.append(f'flake8: {line.strip()}')
    return problems


# ── The summary ──────────────────────────────────────────────────────────

def _node_id(classname, name, tests_dir=TESTS):
    """tests/test_x.py::Class::name from JUnit's tests.test_x.Class + name."""
    parts = classname.split('.') if classname else []
    for i in range(len(parts), 0, -1):
        candidate = '/'.join(parts[:i]) + '.py'
        if (Path(tests_dir).parent / candidate).is_file() or (
                i >= 2 and parts[0] == 'tests' and parts[i - 1].startswith('test_')):
            return '::'.join([candidate] + parts[i:] + [name])
    return '::'.join([p for p in [classname, name] if p])


def _useful_lines(message, text, limit=2, width=150):
    lines = []
    first = (message or '').strip().splitlines()
    if first:
        lines.append(first[0])
    for line in (text or '').splitlines():
        if line.startswith('E ') and len(lines) < limit:
            line = line[1:].strip()
            if line and line not in lines and not (lines and line in lines[0]):
                lines.append(line)
    if not lines:
        tail = [x.strip() for x in (text or '').strip().splitlines() if x.strip()]
        lines = tail[-1:]
    return [x if len(x) <= width else x[:width - 3] + '...' for x in lines[:limit]]


def read_junit(path, tests_dir=TESTS, private_modules=frozenset()):
    """Counts and failures from a JUnit file. Failures in a module that
    uses private show fixtures carry no detail (client data)."""
    root = ET.parse(path).getroot()
    suites = [root] if root.tag == 'testsuite' else root.findall('testsuite')
    counts = {'passed': 0, 'failed': 0, 'errors': 0, 'skipped': 0, 'private_skips': 0}
    failures = []
    for suite in suites:
        for case in suite.iter('testcase'):
            node = _node_id(case.get('classname', ''), case.get('name', ''), tests_dir)
            module = node.split('::', 1)[0]
            private = module in private_modules
            bad = [(kind, el) for kind in ('failure', 'error') for el in case.findall(kind)]
            if bad:
                for kind, el in bad:
                    counts['failed' if kind == 'failure' else 'errors'] += 1
                    shown = re.sub(r'\[.*\]$', '[...]', node) if private else node
                    detail = (['(private show fixture: see the log)'] if private
                              else _useful_lines(el.get('message'), el.text))
                    failures.append(('FAILED' if kind == 'failure' else 'ERROR', shown, detail))
                continue
            skip = case.find('skipped')
            if skip is not None:
                counts['skipped'] += 1
                if 'private show fixture' in (skip.get('message') or ''):
                    counts['private_skips'] += 1
                continue
            counts['passed'] += 1
    return counts, failures


def _duration(seconds):
    seconds = int(round(seconds))
    if seconds < 60:
        return f'{seconds}s'
    m, s = divmod(seconds, 60)
    if m < 60:
        return f'{m}m {s:02d}s'
    h, m = divmod(m, 60)
    return f'{h}h {m:02d}m'


def format_summary(*, mode, command, started, seconds, counts, failures,
                   returncode, build_problems=(), private_note=None,
                   time_wait_peak=None, log_tail=(), log=LOG, junit=JUNIT,
                   shown=FAILURES_SHOWN):
    """The summary lines: under ~40 whatever happened."""
    ok = (returncode == 0 and counts is not None and not counts['failed']
          and not counts['errors'] and not build_problems)
    out = [f'Tests: {mode}',
           f'Command: {command}',
           f'Started {started:%Y-%m-%d %H:%M}, took {_duration(seconds)}']
    if counts is None:
        out.append(f'Result: FAILED - pytest stopped before writing its results '
                   f'(exit code {returncode})')
        out.extend('    ' + line[:150] for line in list(log_tail)[-8:])
    else:
        skipped = f'skipped {counts["skipped"]}'
        if counts.get('private_skips'):
            skipped += f' ({counts["private_skips"]} need private show fixtures)'
        out.append(f'Result: {"PASSED" if ok else "FAILED"}  (passed {counts["passed"]}, '
                   f'failed {counts["failed"]}, errors {counts["errors"]}, {skipped})')
        if returncode not in (0, 1) and not failures:
            out.append(f'pytest exit code {returncode}: see the log')
    if private_note:
        out.append(f'Private show fixtures: {private_note}')
    if build_problems:
        out.append('Build checks: ' + str(len(build_problems)) + ' problem(s)')
        out.extend('    ' + p[:150] for p in list(build_problems)[:4])
    elif build_problems is not None and mode != 'files':
        out.append('Build checks: ok')
    if time_wait_peak is not None:
        out.append(f'Closed connections waiting (TIME_WAIT) peak: {time_wait_peak} of 16384 ports')
    if failures:
        out.append('Failures:')
        for kind, node, detail in failures[:shown]:
            out.append(f'  {kind} {node}')
            out.extend(f'      {line}' for line in detail)
        if len(failures) > shown:
            out.append(f'  and {len(failures) - shown} more, see the log')
    out.append(f'Log: {log}')
    out.append(f'JUnit: {junit}')
    return out


# ── Running it ───────────────────────────────────────────────────────────

def default_workers():
    return max(1, min(6, (os.cpu_count() or 2) // 2))


def build_command(targets, workers, extra=()):
    cmd = [sys.executable, '-m', 'pytest', *targets, '-q', '--tb=short', '-rfE',
           '-p', 'no:cacheprovider', f'--junitxml={JUNIT}']
    if '--browser' not in extra:
        cmd += ['--browser', 'chromium']
    if workers and workers > 1 and '-n' not in extra:
        cmd += ['-n', str(workers), '--dist', 'loadfile']
    return cmd + list(extra)


def shown_command(cmd, targets):
    args = [a for a in cmd[3:] if a not in targets and not a.startswith('--junitxml')]
    what = f'<{len(targets)} modules>' if len(targets) > 3 else ' '.join(targets)
    return 'python -m pytest ' + ' '.join(([what] if what else []) + args)


def parse_args(argv):
    p = argparse.ArgumentParser(
        prog='run_tests.py',
        description='Run the tests on this machine and print a short summary. '
                    'With no option it runs what this branch changed.',
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=('Modes, in plain words:\n'
                '  (none)    the test modules this branch changed, the ones that\n'
                '            name a changed file, and the quick checks; each one\n'
                '            is listed with why it was picked\n'
                '  --all     the whole suite, browser tests included, like CI\n'
                '  --files   pass everything after it to pytest, e.g.\n'
                '            --files tests/test_binder.py -k pull\n\n'
                'The full output is in test-results/last-run.log, the summary in\n'
                'test-results/summary.txt. Exit code 0 means nothing failed.'))
    mode = p.add_mutually_exclusive_group()
    mode.add_argument('--changed', action='store_true',
                      help='what this branch touches compared with origin/dev/draft (the default)')
    mode.add_argument('--all', action='store_true', help='the whole suite, like CI')
    mode.add_argument('--files', nargs=argparse.REMAINDER, metavar='ARGS',
                      help='run exactly these pytest arguments (paths, -k, ...)')
    p.add_argument('--base', default=BASE_REF,
                   help=f'what "changed" is compared with (default {BASE_REF})')
    p.add_argument('--workers', '-w', type=int, default=None,
                   help=f'parallel workers (default {default_workers()}, from the CPU count)')
    p.add_argument('--list', action='store_true',
                   help='only list the modules the default mode would run')
    p.add_argument('--lock-wait', type=int, default=120, metavar='MINUTES',
                   help='how long to wait for another test run (default 120)')
    return p.parse_args(argv)


def main(argv=None):
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(errors='replace')     # a failure can quote any language
    args = parse_args(sys.argv[1:] if argv is None else argv)
    problem = interpreter_problem()
    if problem:
        print(problem, file=sys.stderr)
        return 2
    os.chdir(ROOT)
    say = lambda line: print(line, flush=True)

    texts = {}
    def text(module):
        p = ROOT / module
        if p not in texts:
            try:
                texts[p] = p.read_text(encoding='utf-8', errors='replace')
            except OSError:
                texts[p] = ''
        return texts[p]

    picks = {}
    if args.files is not None:
        mode = 'files'
        extra = list(args.files)
        targets = []
        paths = [a.split('::', 1)[0] for a in extra if a.split('::', 1)[0].endswith('.py')]
        modules = sorted(set(paths))
        browser = not modules or any(is_browser_module(text(m)) for m in modules)
        workers = args.workers if args.workers is not None else (
            default_workers() if len(modules) != 1 else 0)
        heading = 'files: ' + ' '.join(extra)
    elif args.all:
        mode = 'all'
        extra = []
        targets = ['tests/']
        modules = [f'tests/{p.name}' for p in test_modules()]
        browser = True
        workers = args.workers if args.workers is not None else default_workers()
        heading = f'all ({len(modules)} modules)'
    else:
        mode = 'changed'
        try:
            base, changed = changed_files(args.base)
        except RuntimeError as e:
            print(f'Cannot tell what changed: {e}', file=sys.stderr)
            return 2
        picks, notes = select_modules(changed, texts=texts)
        say(f'Changed against {args.base} ({base[:8]}): {len(changed)} file(s); '
            f'{len(picks)} module(s) picked')
        for module, reasons in picks.items():
            more = f' (+{len(reasons) - 1} more)' if len(reasons) > 1 else ''
            say(f'  {module}: {reasons[0]}{more}')
        for note in notes:
            say(f'  note: {note}')
        if args.list:
            return 0
        extra = []
        targets = list(picks)
        modules = targets
        browser = any(is_browser_module(text(m)) for m in modules)
        workers = args.workers if args.workers is not None else min(default_workers(), len(modules))
        heading = f'changed ({len(modules)} modules against {args.base})'

    private_dir, where = private_fixtures_dir()
    env = dict(os.environ, PYTHONIOENCODING='utf-8')
    if private_dir is not None:
        env['LRD_PRIVATE_FIXTURES'] = str(private_dir)
        n = sum(1 for f in private_dir.iterdir() if f.is_file())
        private_note = f'{n} file(s), from {where}'
    else:
        private_note = 'none here (tests that need them skip, as on CI)'
    private_modules = frozenset(f'tests/{p.name}' for p in test_modules()
                                if is_private_module(text(f'tests/{p.name}')))

    RESULTS.mkdir(exist_ok=True)
    # Two runs in one checkout would write over each other's results.
    try:
        here = acquire_lock('results', 0, lock=RESULTS / 'run.lock', poll_s=0,
                            say=lambda line: None)
    except LockTimeout:
        owner = read_owner(RESULTS / 'run.lock') or {}
        say(f'Another run in this checkout (pid {owner.get("pid", "?")}) is writing '
            f'{RESULTS.name}/; wait for it to finish.')
        return 3
    try:
        return _run(mode, heading, targets, workers, extra, browser, env, private_note,
                    private_modules, picks, args, say)
    finally:
        release_lock(here)


def _run(mode, heading, targets, workers, extra, browser, env, private_note,
         private_modules, picks, args, say):
    for stale in (JUNIT, SUMMARY):
        try:
            stale.unlink()
        except FileNotFoundError:
            pass
    cmd = build_command(targets, workers, extra)
    command = shown_command(cmd, targets)

    lock = None
    if browser:
        try:
            lock = acquire_lock(f'{mode} in {ROOT.name}', args.lock_wait * 60, say=say)
        except LockTimeout as e:
            say(f'Gave up: {e}')
            return 3
    try:
        build_problems = build_checks() if mode != 'files' else None
        wait_for_ports(say=say)
        say(f'Running {heading}, {workers or 1} worker(s); full output in {LOG.relative_to(ROOT).as_posix()}')
        started = datetime.datetime.now()
        t0 = time.time()
        with open(LOG, 'w', encoding='utf-8', errors='replace') as log, PortWatch() as ports:
            log.write(f'# {" ".join(cmd)}\n')
            for module, reasons in picks.items():
                log.write(f'# picked {module}: {"; ".join(reasons)}\n')
            log.flush()
            proc = subprocess.Popen(cmd, cwd=ROOT, env=env, stdout=log,
                                    stderr=subprocess.STDOUT)
            try:
                returncode = proc.wait()
            except KeyboardInterrupt:
                proc.terminate()
                returncode = proc.wait()
        seconds = time.time() - t0
    finally:
        if lock is not None:
            release_lock(lock)

    counts, failures = None, []
    if JUNIT.is_file():
        try:
            counts, failures = read_junit(JUNIT, private_modules=private_modules)
        except ET.ParseError:
            counts = None
    tail = []
    if counts is None:
        tail = [x for x in LOG.read_text(encoding='utf-8', errors='replace').splitlines() if x.strip()]
    lines = format_summary(
        mode=heading, command=command, started=started, seconds=seconds,
        counts=counts, failures=failures, returncode=returncode,
        build_problems=build_problems, private_note=private_note,
        time_wait_peak=ports.peak, log_tail=tail,
        log=str(LOG), junit=str(JUNIT))
    SUMMARY.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print('\n'.join(lines), flush=True)
    passed = (returncode == 0 and counts is not None and not counts['failed']
              and not counts['errors'] and not build_problems)
    return 0 if passed else 1


if __name__ == '__main__':
    sys.exit(main())
