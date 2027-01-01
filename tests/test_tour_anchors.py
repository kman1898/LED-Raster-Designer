"""Every guided-tour step acts, and its check says so.

The tours in quickstart.js DEMONSTRATE: each step performs one real action
on a scratch demo show (a ghost cursor travels to the control, the app's own
handlers fire, the result appears) and a check() returns the result note -
or null when the action did not take. This suite drives the Quick Start for
real - startTour(), then #qs-next through every step - and after each act
settles proves two things (each subject guide's tests/test_guide_<name>.py
proves the same of every step of its guide): the step's anchor resolves and is visible in the
view the step shows it in, and the check returned a note (the callout has a
green .qs-result and no .qs-result-fail). A step whose selector rots or
whose act stops taking fails here with its title.

The engine's contract is pinned too: Back restores the previous step's
entry snapshot and replays its act (no duplicate hardware), Skip puts the
user's own project back deep-equal (history, view, cable-sheet flags and
every transient closed), Escape mid-act never corrupts, and every step's
copy is one action in at most two sentences.

Run locally (each session takes its own free port, so it runs beside
any other):
    python -m pytest tests/test_tour_anchors.py -v --browser chromium
"""

import os
import re
import sys
import time

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

pw = pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, replaces_show  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _restore_server_project(server_project_guard):
    """Leave the shared server project exactly as this module found it
    (see conftest.server_project_guard)."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}"
    )
    pg = context.new_page()
    open_app(pg, e2e_server)
    yield pg
    context.close()


# A distinctive project to be put back: two walls on a platform-matched
# processor with a named card, its ports placed on the wall and four of
# them on a snake, plus one 3-phase distro with a multi landed.
SEED_JS = replaces_show("""async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = [];
    proj.groups = [];
    proj.processors = [];
    proj.distros = [];
    delete proj.port_assignments;
    await j('PUT', '/api/project', proj);
    await j('POST', '/api/layer/add', {name: 'TOUR WALL', columns: 10, rows: 5,
                                       cabinet_width: 200, cabinet_height: 200});
    await j('POST', '/api/layer/add', {name: 'TOUR WALL B', columns: 4, rows: 4,
                                       cabinet_width: 200, cabinet_height: 200,
                                       offset_x: 2400});
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9'});
    const pid = st.processors[0].id;
    st = await j('PUT', `/api/processors/${pid}/slots/0`,
                 {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
    const cardId = st.processors[0].slots[0].card.id;
    await j('PUT', `/api/processors/${pid}/cards/${cardId}`, {name: 'SR'});
    const app = window.app;
    const p1 = await j('GET', '/api/project');
    for (const l of p1.layers) {
        // The H9 is Armor-platform gear; since the platform wall a screen
        // only lands on gear its Processing setting matches.
        await j('PUT', `/api/layer/${l.id}`,
                {powerVoltage: 208, powerAmperage: 20, panelWatts: 200,
                 processorType: 'novastar-armor'});
    }
    const p = await j('GET', '/api/project');
    app.project = p;
    app.dedupeProjectLayers('tour_anchor_seed');
    const wall = app.project.layers[0];
    app.selectLayer(wall);
    const d = app.addDistro({name: 'PD'});
    app.setSocaDistro(wall, 1, d.id);
    app.setSocaNumber(wall, 1, 1);
    await app.refreshProcessors();
    await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
                                 {layerId: String(wall.id), cardId});
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    const owner = app._dataCableOwner('card', cardId);
    const snakeId = await app.snakePorts(app.snakeMembersOf(owner, [5, 6, 7, 8]), 100);
    await app.refreshProcessors();
    app.renderLayers();
    app.renderHardwareDock();
    app.resetHistory('Tour Anchor Seed');
    return {layerId: wall.id, cardId, snakeId};
}""")

# The callout's state as the engine stamps it: data-qs-state is 'running'
# while an act runs, 'done' when check() returned a note, 'failed' when it
# returned null, 'idle' on a step with no act.
STATE_JS = """() => {
    const c = document.getElementById('qs-callout');
    const r = c && c.querySelector('.qs-result');
    return {
        state: c ? c.getAttribute('data-qs-state') : null,
        visible: !!c && c.style.display !== 'none',
        title: c && c.querySelector('h3') ? c.querySelector('h3').textContent : '',
        note: r ? r.textContent : '',
        fail: !!(r && r.classList.contains('qs-result-fail')),
        qs: window.QuickStart.state(),
    };
}"""

# A step's anchor, resolved the way quickstart.js resolves it (a target may
# be a function naming hardware the tour minted): found, and not 0x0.
CHECK_TARGET_JS = """([n, i]) => {
    const s = window.QuickStart.tours()[n][i];
    if (s.center || !s.target) return {found: null, visible: null, target: null};
    const t = typeof s.target === 'function' ? s.target() : s.target;
    const el = document.querySelector(t);
    if (!el) return {found: false, visible: false, target: t};
    const r = el.getBoundingClientRect();
    return {found: true, visible: !(r.width === 0 && r.height === 0), target: t};
}"""

# What the ring is round, seen at its center: the element itself, with only
# the guide's own overlay over it, in the visible part of every panel it
# scrolls in, and the ring drawn there, inside those panels. A control
# scrolled under a panel's title bar has a size, so the check above passes
# it, while the ring and the cursor sit on the title bar. An element longer
# than its panel is read at the center of the part the panel shows. Of
# several controls in one ring, one the step has put away (no size) is not
# ringed; one alone is a fault. The ring slides for 0.22 s: it is read when
# it has stopped. One line per fault.
RING_JS = """async () => {
    const name = e => !e ? 'nothing' : e.id ? '#' + e.id : e.dataset && e.dataset.hwdock ? '[data-hwdock=' + e.dataset.hwdock + ']'
        : e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\\s+/).join('.') : '');
    const ring = document.getElementById('qs-spot');
    await Promise.all(ring.getAnimations().map(a => a.finished.catch(() => null)));
    const spot = ring.getBoundingClientRect();
    const out = [];
    const all = window.QuickStart.ringed();
    const sized = all.filter(e => { const r = e.getBoundingClientRect(); return r.width || r.height; });
    if (all.length && !sized.length) out.push(`${all.map(name).join(', ')} has no size`);
    for (const el of sized) {
        const r = el.getBoundingClientRect();
        let x0 = r.left, x1 = r.right, y0 = r.top, y1 = r.bottom;
        const panels = [[{left: 0, top: 0, right: innerWidth, bottom: innerHeight}, 'the window']];
        for (let p = el; p && p !== document.body; p = p.parentElement) {
            const cs = getComputedStyle(p);
            if (p !== el && cs.overflowY !== 'visible') panels.push([p.getBoundingClientRect(), name(p), p]);
            if (cs.position === 'fixed') break;
        }
        for (const [b] of panels) {
            if (r.width > b.right - b.left) { x0 = Math.max(x0, b.left); x1 = Math.min(x1, b.right); }
            if (r.height > b.bottom - b.top) { y0 = Math.max(y0, b.top); y1 = Math.min(y1, b.bottom); }
        }
        const x = (x0 + x1) / 2, y = (y0 + y1) / 2;
        const at = `${name(el)} at ${Math.round(x)},${Math.round(y)}`;
        const outOf = panels.find(([b]) => x < b.left || x > b.right || y < b.top || y > b.bottom);
        if (outOf) { out.push(`${at} is scrolled out of ${outOf[1]}`); continue; }
        if (x < spot.left || x > spot.right || y < spot.top || y > spot.bottom) out.push(`${at} is outside the ring`);
        // the ring stands 6 px clear of what it is round, in the panels
        // that hold all of it
        const past = panels.find(([b, , p]) => (!p || sized.every(e => p.contains(e))) && (spot.left < b.left - 7 || spot.right > b.right + 7 || spot.top < b.top - 7 || spot.bottom > b.bottom + 7));
        if (past) out.push(`the ring round ${name(el)} runs past ${past[1]}`);
        const top = document.elementsFromPoint(x, y).find(e => !e.closest('[id^="qs-"]'));
        if (top !== el && !el.contains(top)) out.push(`${at} is under ${name(top)}`);
    }
    return out;
}"""
# Steps that ring something with other things drawn over its middle, on
# purpose: a location of the Fiber Plan is a zone, and its fibers and
# barrels are drawn on it, each an element of its own beside the zone.
RINGS_COVERED = ('fiberPlanLocation', 'fiberPlanBarrel', 'fiberPlanChain', 'fiberPlanAddBarrel')


def ring_faults(page, key):
    """The faults of the ring round step `key`, on screen now (RING_JS)."""
    return [line for line in page.evaluate(RING_JS)
            if not (key in RINGS_COVERED and ' is under ' in line)]


# The user's world, canonical: the project (order-insensitive, underscore
# caches dropped), history, view, the cable-sheet flags and what is open.
WORLD_JS = """() => {
    const app = window.app;
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k.startsWith('lrd_data_cable_sheet_') || k.startsWith('lrd_cable_sheet_')) keys.push(k);
    }
    const pop = document.getElementById('hw-gear-popover');
    const menu = document.getElementById('context-menu');
    const exp = document.getElementById('export-modal');
    const tab = document.querySelector('.view-tab.active[data-mode]');
    return {
        project: app._canonicalJson(app.project),
        historyLength: app.history.length,
        historyIndex: app.historyIndex,
        mode: tab ? tab.dataset.mode : null,
        sheetKeys: keys.sort(),
        popover: !!pop && pop.style.display === 'block',
        menu: !!menu && menu.style.display === 'block',
        exportOpen: !!exp && exp.style.display === 'block',
        sweep: !!(app._traySweep || app._sweepSelection),
        editing: !!app._overrideEditing,
        layers: (app.project.layers || []).map(l => l.name),
    };
}"""

QUICKSTART_JS = os.path.join(os.path.dirname(__file__), '..', 'src', 'static',
                             'js', 'quickstart.js')

# Words the app no longer says, and where each was retired:
#   tails            - circuits, not tails (user ruling, 2026-08-30)
#   Signal + Power   - the export checkbox is Wiring; Power Wiring and Data
#                      Wiring are sheets of their own (2026-09-12)
#   N-way            - a snake is an "N channel snake" (2026-09-12)
#   Halves           - the port shape reads OPT Split / Split (2026-09-11)
#   Tru-1, True1     - the connector is TRUE1, capitals, as Neutrik
#                      spells it (owner ruling, 2026-10-21)
#   Ether-con        - the data connector is etherCON (2026-10-21)
#   Data Cable       - a data run is Cat6 or etherCON by its connector
#                      (2026-10-21)
#   tail             - also the Edison adapter: "Edison → TRUE1 cable"
#                      (2026-10-21); the tails? rule below catches it
#
# The tray's circuit chips carry the app's own `tail-<distro>-<n>-<t>` key
# (app-dock.js _dockBuildCircuitChip), and a demonstrating step drags one
# by that key; a hyphenated identifier is code, not copy, so the word
# followed by a hyphen is exempt. Prose - "tails", "the tail" - still fails.
RETIRED_WORDING = [
    (r'\btails?\b(?!-)', 'circuits, not tails'),
    (r'Signal \+ Power', 'the wiring sheets are Power Wiring and Data Wiring; '
                         'the checkbox is Wiring'),
    (r'-way\b', 'a snake is an N channel snake, never N-way'),
    (r'\bhalves\b', 'the port shape is OPT Split / Split, never Halves'),
    (r'\bgangs?\b|un-gang', 'shared circuits, never gangs (Matt, 2026-09-15)'),
    # Case matters for these three: TRUE1 is right, True1 is not, and a
    # lower-case "data cable" in a sentence is plain English. The ids
    # ('soca-true1', 'true1') are lower case and a camelCase key
    # (powerJumpNameTrue1) has no word boundary, so neither matches.
    (r'(?-i:\bTrue1\b)|\bTru-1\b', 'the connector is TRUE1, never True1 or Tru-1'),
    (r'\bEther-con\b', 'the data connector is etherCON, never Ether-con'),
    (r'(?-i:\bData Cable\b)', 'a data run is Cat6 or etherCON, never Data Cable'),
]


def _retired_wording_hits(src):
    hits = []
    for pattern, rule in RETIRED_WORDING:
        for m in re.finditer(pattern, src, re.I):
            line = src.count('\n', 0, m.start()) + 1
            hits.append('line %d: %r (%s)' % (line, m.group(0), rule))
    return hits


def test_tour_copy_never_says_retired_words():
    """Every step body must say what the app says today. quickstart.js is
    tour copy plus machinery that never uses these words, so the whole
    file must stay clean of them - a step still saying "Signal + Power",
    "4-way", "Halves" or "tails" fails here with its line."""
    with open(QUICKSTART_JS, encoding='utf-8') as f:
        src = f.read()
    hits = _retired_wording_hits(src)
    assert not hits, 'quickstart.js still says:\n' + '\n'.join(hits)


def test_retired_wording_guard_catches_each_word():
    """The guard itself: each retired word, in a sentence shaped like a
    step body, is caught - so a silently broken pattern cannot pass."""
    for sample in ('one Signal + Power sheet', 'a 4-way snake',
                   'Halves the ports', 'circuits, not tails',
                   'Gang runs through a 2fer', 'Undo un-gangs it',
                   'Multi to True1', 'a Tru-1 Power Jump', 'an Ether-con run',
                   'one Data Cable per port', 'one Edison tail per circuit'):
        assert _retired_wording_hits(sample), sample
    assert not _retired_wording_hits(
        'SNAKE A · 4 channel; OPT Split; Power Wiring and Data Wiring')
    assert not _retired_wording_hits(
        "Multi to TRUE1, 'soca-true1', powerJumpNameTrue1, powerCON, etherCON, Cat6, the data cable")


# US spelling and no dashes as punctuation, in everything a user reads as
# prose: the guide copy, What's New, the release being shipped (the top
# entry of VERSION.txt, which becomes the GitHub release post) and the
# README (owner rulings, 2026-10-18 and 2026-10-22). Commas, colons and
# periods do the job a " - " or an em dash was doing.
#
# Only text a user sees is checked: in a .js file that is its string
# literals, never its comments. "metre" and "metres" are also unit words
# the length parser accepts (app-cable-units.js), so a string that is
# nothing but that unit word is exempt; in a sentence they fail.
VERSION_TXT = os.path.join(os.path.dirname(__file__), '..', 'src', 'VERSION.txt')
README_MD = os.path.join(os.path.dirname(__file__), '..', 'README.md')
WHATS_NEW_JS = os.path.join(os.path.dirname(__file__), '..', 'src', 'static',
                            'js', 'whatsnew_content.js')
INDEX_HTML = os.path.join(os.path.dirname(__file__), '..', 'src', 'templates', 'index.html')

PLAIN_US_WORDING = [
    (r'\blabell(?:ed|ing)\b', 'US spelling: labeled, labeling'),
    (r'\bneighbour', 'US spelling: neighbor'),
    (r'\bcolour', 'US spelling: color'),
    (r'\bcentr(?:e|es|ed|ing)\b', 'US spelling: center'),
    (r'\b(?:milli|centi|kilo)?metres?\b', 'US spelling: meter, meters'),
    (r'\bbehaviour', 'US spelling: behavior'),
    (r'\bfavourite', 'US spelling: favorite'),
    (r'\bcancell(?:ed|ing)\b', 'US spelling: canceled, canceling'),
    (r'\btravell(?:ed|ing|er)\b', 'US spelling: traveled, traveling'),
    (r'\bmodell(?:ed|ing)\b', 'US spelling: modeled, modeling'),
    (r'\bfibres?\b', 'US spelling: fiber'),
    (r'\bcatalogue', 'US spelling: catalog'),
    (r'\bgrey\b', 'US spelling: gray'),
    (r'\blicence\b', 'US spelling: license'),
    (r'\b(?:organ|optim|minim|maxim|custom|recogn|real|summar|priorit|'
     r'initial|normal|visual|synchron|author|final|categor|apolog|emphas|'
     r'util|standard)is(?:e|es|ed|ing|ation|ations)\b', 'US spelling: -ize, not -ise'),
    # "analyses" is also the plural of analysis, so only the verb forms
    (r'\b(?:anal|paral|catal)ys(?:e|ed|ing)\b', 'US spelling: -yze, not -yse'),
    # An en dash in a numeric range ("8–16") is allowed (owner ruling,
    # 2026-10-22); anywhere else it is a dash, like an em dash.
    (r'—|(?<!\d)–|–(?!\d)', 'no em dashes, and en dashes only in a range like 8–16; '
                             'use a comma, colon or period'),
    (r'(?<=\S) - (?=\S)', 'no " - " as a dash; use a comma, colon or period'),
    # the same dash where the text wraps: "on -" ending a line of
    # VERSION.txt or the README, its sentence going on below
    (r'(?<=\S) -[ \t]*(?=\n)', 'no " - " as a dash at a line end; use a comma, colon or period'),
]

# Words a string may be on its own without being prose (see above).
_UNIT_WORDS = {'metre', 'metres'}


def _plain_wording_hits(text, first_line=1):
    hits = []
    # CSS arithmetic in a style string is not punctuation
    text = re.sub(r'calc\([^)]*\)', lambda m: ' ' * len(m.group(0)), text)
    for pattern, rule in PLAIN_US_WORDING:
        for m in re.finditer(pattern, text, re.I):
            line = first_line + text.count('\n', 0, m.start())
            hits.append('line %d: %r (%s)' % (line, m.group(0), rule))
    return hits


def _js_string_literals(src):
    """[(line, text)] for every string literal in a JS source, comments
    skipped. A template literal gives one piece per run of text between
    its ${...} parts; a regex literal is skipped."""
    out, i, n = [], 0, len(src)
    templates = []          # brace depth at each open ${ of a template
    depth = 0
    prev = ''               # last significant character, '' at the start
    while i < n:
        c = src[i]
        if src.startswith('//', i):
            j = src.find('\n', i)
            i = n if j < 0 else j
            continue
        if src.startswith('/*', i):
            j = src.find('*/', i + 2)
            i = n if j < 0 else j + 2
            continue
        if c == '/' and (prev == '' or prev in '(,=:[!&|?{};+-*%<>~^'):
            j, in_class = i + 1, False
            while j < n and src[j] != '\n':
                ch = src[j]
                if ch == '\\':
                    j += 2
                    continue
                if ch == '[':
                    in_class = True
                elif ch == ']':
                    in_class = False
                elif ch == '/' and not in_class:
                    break
                j += 1
            i, prev = j + 1, 'r'
            continue
        if c in '\'"':
            j, buf = i + 1, []
            while j < n and src[j] != c and src[j] != '\n':
                if src[j] == '\\':
                    buf.append(src[j + 1:j + 2])
                    j += 2
                    continue
                buf.append(src[j])
                j += 1
            out.append((src.count('\n', 0, i) + 1, ''.join(buf)))
            i, prev = j + 1, 's'
            continue
        if c == '`' or (c == '}' and templates and templates[-1] == depth):
            if c == '}':
                templates.pop()
            j, buf = i + 1, []
            while j < n:
                if src[j] == '\\':
                    buf.append(src[j + 1:j + 2])
                    j += 2
                    continue
                if src[j] == '`':
                    j += 1
                    break
                if src.startswith('${', j):
                    templates.append(depth)
                    j += 2
                    break
                buf.append(src[j])
                j += 1
            out.append((src.count('\n', 0, i) + 1, ''.join(buf)))
            i, prev = j, 's'
            continue
        if c == '{':
            depth += 1
        elif c == '}':
            depth -= 1
        if not c.isspace():
            prev = 'a' if (c.isalnum() or c in '_$') else c
        i += 1
    return out


def _js_copy_hits(path):
    with open(path, encoding='utf-8') as f:
        src = f.read()
    hits = []
    for line, text in _js_string_literals(src):
        if text.strip().lower() in _UNIT_WORDS:
            continue
        hits.extend(_plain_wording_hits(text, line))
    return hits


def _top_version_entry():
    """The top entry of VERSION.txt below its header and underline, and the
    file line it starts on."""
    with open(VERSION_TXT, encoding='utf-8') as f:
        lines = f.read().split('\n')
    starts = [i for i, l in enumerate(lines) if re.match(r'^v\d[\w.]* - ', l)]
    assert starts, 'VERSION.txt has no version entry'
    end = starts[1] if len(starts) > 1 else len(lines)
    return '\n'.join(lines[starts[0] + 2:end]), starts[0] + 3


def test_guide_copy_is_us_spelling_without_dashes():
    hits = _js_copy_hits(QUICKSTART_JS)
    assert not hits, 'quickstart.js copy says:\n' + '\n'.join(hits)


def test_whats_new_is_us_spelling_without_dashes():
    hits = _js_copy_hits(WHATS_NEW_JS)
    assert not hits, 'whatsnew_content.js says:\n' + '\n'.join(hits)


def test_top_release_notes_are_us_spelling_without_dashes():
    body, first = _top_version_entry()
    hits = _plain_wording_hits(body, first)
    assert not hits, 'the top entry of VERSION.txt says:\n' + '\n'.join(hits)


def test_readme_is_us_spelling_without_dashes():
    with open(README_MD, encoding='utf-8') as f:
        hits = _plain_wording_hits(f.read())
    assert not hits, 'README.md says:\n' + '\n'.join(hits)


def test_release_copy_never_says_retired_words():
    """What's New, the release being shipped (the top entry of
    VERSION.txt) and the README say what the app says today, the same as
    the guide: never "tail", "True1", "Ether-con" and the rest."""
    body, first = _top_version_entry()
    with open(WHATS_NEW_JS, encoding='utf-8') as f:
        whats_new = f.read()
    with open(README_MD, encoding='utf-8') as f:
        readme = f.read()
    problems = []
    for name, text in (("What's New", whats_new), ('the top entry of VERSION.txt', body),
                       ('README.md', readme)):
        hits = _retired_wording_hits(text)
        if hits:
            problems.append(name + ' says:\n' + '\n'.join(hits))
    assert not problems, '\n'.join(problems)


def test_shortcuts_dialog_has_no_dashes():
    """The Shortcuts dialog is read as prose too: colons and commas, no
    " - " and no em dash (owner ruling, 2026-10-22)."""
    with open(INDEX_HTML, encoding='utf-8') as f:
        html = f.read()
    start = html.index('<div id="shortcuts-modal"')
    end = html.index('id="shortcuts-close"', start)
    text = re.sub(r'<[^>]+>', ' ', html[start:end])
    hits = [h for h in _plain_wording_hits(text) if 'dash' in h]
    assert not hits, 'the Shortcuts dialog says:\n' + '\n'.join(hits)


def test_plain_wording_guard_catches_each_word():
    """The guard itself: each spelling and dash is caught in a sentence,
    and the things that only look like them are not."""
    for sample in ('Snakes are labelled by their ports', 'joining its neighbours',
                   'a default colour', 'centred on the wall', 'lengths in metres',
                   'the behaviour', 'cancelling the chooser', 'organise the binder',
                   'a fibre link', 'the catalogue', 'a grey bar',
                   'the socket it sits on - 6, 7, 8, 9 - the same',
                   'a breaker — over the limit', 'the limit – over it',
                   'the socket it sits on -\n6, 7, 8 or 9', 'analyse the load',
                   'it paralysed the run', 'the -yse words: catalysing'):
        assert _plain_wording_hits(sample), sample
    # an en dash in a numeric range is allowed (owner ruling, 2026-10-22)
    assert not _plain_wording_hits('8–16 panels a circuit, pages 1–2, 110–120V')
    assert not _plain_wording_hits(
        "labeled, neighbors, color, centered, meters, millimeter, canceling, "
        "organize, fiber, catalog, SR-1 … SR-6, L21-30, Edison → TRUE1, "
        "analyze, analyses, analysis, max-width:calc(100vw - 32px)")
    # the bar part names take a comma (the owner, 2026-12-03), so the old
    # " - " spelling is a dash like any other
    assert not _plain_wording_hits('a Header Bar, Corner (1 panel) and a Footer Bar, Double')
    assert _plain_wording_hits('a Header Bar - Corner (1 panel)')
    # markdown bullets and indented sub points are not dashes
    assert not _plain_wording_hits('- FIX: one\n  - a sub point\n   - **The first time**')
    # a .js file is checked by its strings: a comment or a unit word passes
    src = ("// centred, labelled - a comment\n"
           "const u = new Set(['m', 'metre', 'metres']);\n"
           "const t = `${n} labelled ${m}`; /* travelling */ const r = /a - b/;\n")
    texts = [t for _, t in _js_string_literals(src)]
    assert ' labelled ' in texts and 'metre' in texts, texts
    assert not any('centred' in t or 'travelling' in t or 'a - b' in t for t in texts), texts


# The guides under Help > Guides, in menu order (owner, 2026-11-11: the
# one Advanced Guide split into seven by subject).
GUIDES = ['pixelMap', 'data', 'power', 'headerFooter', 'threeD', 'idm', 'binder']


def test_tour_registry_exposes_all_tours(page):
    names = page.evaluate("Object.keys(window.QuickStart.tours())")
    assert names == ['quick'] + GUIDES, names
    assert [g['name'] for g in page.evaluate("window.QuickStart.guides()")] == GUIDES
    # What's New is built from the guide steps on the fly, never a tour of
    # its own (the What's New in 1.0 guide is gone), and the Advanced
    # Guide is gone with the split.
    assert 'whatsNew' not in names and 'advanced' not in names, names
    assert page.evaluate("typeof window.QuickStart.startAdvanced") == "undefined"
    for name in names:
        count = page.evaluate(
            "(n) => window.QuickStart.tours()[n].length", name)
        assert count > 0, f"tour {name} has no steps"


def _strip_html(s):
    s = re.sub(r'<[^>]+>', '', s)
    s = re.sub(r'&[a-z]+;|&#\d+;', 'x', s)
    return s


def test_step_copy_is_one_action(page):
    """Every step that is not an intro/outro has an act and a check, and
    its body is one or two sentences of at most 220 characters - the
    single action, in the user's terms."""
    shapes = page.evaluate("""() => {
        const out = {};
        const tours = window.QuickStart.tours();
        for (const n of Object.keys(tours)) {
            out[n] = tours[n].map(s => ({
                title: s.title, body: s.body, center: !!s.center,
                act: typeof s.act === 'function',
                check: typeof s.check === 'function',
            }));
        }
        return out;
    }""")
    problems = []
    for name, steps in shapes.items():
        for i, s in enumerate(steps):
            where = f"{name} step {i + 1} ({s['title']!r})"
            # (as it reads: a name of the app stands in braces, quickstart.js said)
            body = re.sub(r'\{([^{}]+?)(?: @@ [^{}]+)?\}', r'\1', _strip_html(s['body']))
            if len(body) > 220:
                problems.append(f"{where}: body is {len(body)} chars")
            sentences = len(re.findall(r'[.!?](\s|$)', body))
            if sentences > 2:
                problems.append(f"{where}: body has {sentences} sentences")
            if s['center']:
                continue
            if not s['act']:
                problems.append(f"{where}: no act")
            if not s['check']:
                problems.append(f"{where}: no check")
    assert not problems, "\n".join(problems)


def _wait_step(page, index, timeout=90):
    """Until the engine is on `index` and its act has settled."""
    deadline = time.time() + timeout
    st = None
    while time.time() < deadline:
        st = page.evaluate(STATE_JS)
        if st['qs']['index'] == index and st['state'] in ('done', 'failed', 'idle'):
            return st
        time.sleep(0.1)
    return st


# The drive runs the shipped gestures three times faster (every pace in
# quickstart.js scales with setSpeed; the waits on the app do not).
DRIVE_SPEED = 3


def _start(page, tour, speed=DRIVE_SPEED):
    page.evaluate("(s) => window.QuickStart.setSpeed(s)", speed)
    page.evaluate("(n) => { window.QuickStart.startTour(n); }", tour)
    return _wait_step(page, 0)


def _skip(page):
    """Skip, and wait until the guide says the person's world is back.
    Skip puts it back over the network (preferences, then the project)
    and only then the panels and the tray, so the restore takes as long
    as those round trips: 0.2 to 0.9 s under a CPU burner (2026-11-04),
    against the fixed 1.5 s this used to sleep. end() keeps the guide
    running until the restore is done, so a restore that went wrong still
    fails the reads after this."""
    page.locator('#qs-skip').click()
    page.wait_for_function(
        "() => !window.QuickStart.state().visible && !window.QuickStart.state().running",
        timeout=30000)


def _end(page):
    page.evaluate("() => window.QuickStart.end()")
    page.wait_for_timeout(300)


def _step_index(page, tour, title_part):
    titles = page.evaluate(
        "(n) => window.QuickStart.tours()[n].map(s => s.title)", tour)
    hits = [i for i, t in enumerate(titles) if title_part in t]
    assert hits, f'{tour}: no step titled like {title_part!r} in {titles}'
    return hits[0]


def _drive_to(page, tour, index, speed=DRIVE_SPEED):
    _start(page, tour, speed)
    for i in range(index):
        page.locator('#qs-next').click()
        _wait_step(page, i + 1)
    return page.evaluate(STATE_JS)


def test_every_step_acts_and_checks(page):
    """The Quick Start, driven to the end: every step's anchor resolves and
    is visible once its act settled, and its check returned a note. Every
    failing step is named in one message. (Each subject guide has its own
    module that drives it the same way: tests/test_guide_<name>.py.)"""
    problems = []
    for name in ['quick']:
        n = page.evaluate("(n) => window.QuickStart.tours()[n].length", name)
        # The engine records every placement of the callout (where and by
        # whom) when this hook is armed - see quickstart.js place().
        page.evaluate("window.__qsTrace = []")
        st = _start(page, name, speed=DRIVE_SPEED)
        for i in range(n):
            st = _wait_step(page, i)
            where = f"{name} step {i + 1} ({st['title']!r})"
            if not st or st['qs']['index'] != i:
                problems.append(f"{where}: the engine never settled on this step ({st})")
                break
            res = page.evaluate(CHECK_TARGET_JS, [name, i])
            if res['found'] is False:
                problems.append(f"{where}: selector {res['target']!r} matches nothing")
            elif res['found'] and not res['visible']:
                problems.append(f"{where}: {res['target']!r} is 0x0 in this step's view")
            problems += [f'{where}: the ring: {line}'
                         for line in ring_faults(page, st['qs']['steps'][i])]
            if st['state'] == 'failed' or st['fail']:
                problems.append(f"{where}: check() returned null - {st['note']!r}")
            elif st['state'] == 'done' and not st['note'].strip():
                problems.append(f"{where}: no result note")
            if i < n - 1:
                page.locator('#qs-next').click()
        # The callout holds still: placed once as the step opens, and moved
        # at most once more - only when something the act opened (a
        # popover, a menu, a dialog) or the cursor's destination came to
        # sit under it. A callout that leapt to a corner after every action
        # was the complaint of 2026-09-14 ("too much jumping after an
        # action is done").
        trace = page.evaluate("window.__qsTrace || []")
        titles = page.evaluate("(n) => window.QuickStart.tours()[n].map(s => s.title)", name)
        moves = {}
        for e in trace:
            pos = (e['x'], e['y'])
            seq = moves.setdefault(e['step'], [])
            if not seq or seq[-1][0] != pos:
                seq.append((pos, e['by'].split('(')[0].strip()))
        for step, seq in sorted(moves.items()):
            if len(seq) > 2:
                problems.append(f"{name} step {step + 1} ({titles[step]!r}): the callout "
                                f"moved {len(seq) - 1} times after it was placed: {seq}")
        _end(page)
    assert not problems, "\n".join(problems)


def test_back_replays_the_previous_step(page):
    """Back restores the snapshot taken at the previous step's entry and
    replays its act: from the step after "Name it on its header", Back
    shows that step's note again, and the project holds exactly one
    processor named SR - no duplicate from the replay."""
    i = _step_index(page, 'data', 'Name it on its header')
    st = _drive_to(page, 'data', i + 1)
    assert st['qs']['index'] == i + 1, st
    page.locator('#qs-back').click()
    st = _wait_step(page, i)
    assert 'Name it' in st['title'], st
    assert st['state'] == 'done' and not st['fail'], st
    assert 'SR-1' in st['note'], st['note']
    procs = page.evaluate(
        "() => (window.app._processorsResolved || []).map(p => p.name)")
    assert procs == ['SR'], procs
    _end(page)


def test_enter_is_next_and_a_typed_step_jumps(page):
    """Enter advances a settled step (Matt: "hit enter aka next on each
    step so i dont have to keep clicking"), and a number typed into the
    Go-to box jumps: ahead, the step's shipped entry snapshot is restored
    in one move (src/static/data/tour_snapshots.json; Matt, 2026-09-16:
    "it needs to just jump straight to it"), so the show is in the right
    state when it lands and nothing ran behind a shade; back, the step's
    snapshot is restored and replayed - and nothing is duplicated either
    way. tests/test_tour_snapshots.py jumps to every step."""
    st = _start(page, 'data', speed=3)
    assert st['qs']['index'] == 0, st
    page.keyboard.press('Enter')
    st = _wait_step(page, 1)
    assert st['qs']['index'] == 1 and st['state'] == 'done', st
    # ahead: to "Name it on its header", past the add-processor step
    i = _step_index(page, 'data', 'Name it on its header')
    page.fill('#qs-jump', str(i + 1))
    page.press('#qs-jump', 'Enter')
    page.wait_for_function(
        "(i) => window.QuickStart.state().index === i", arg=i, timeout=240000)
    st = _wait_step(page, i)
    assert st['state'] == 'done' and not st['fail'], st
    assert 'SR-1' in st['note'], st['note']
    # one restore, no shade, and the callout is there
    assert page.evaluate("window.QuickStart.state().jumpedVia") == 'snapshot'
    assert page.evaluate("getComputedStyle(document.getElementById('qs-fast')).display") == 'none'
    assert not page.evaluate("document.body.classList.contains('qs-jumping')")
    assert page.evaluate("getComputedStyle(document.getElementById('qs-callout')).visibility") == 'visible'
    procs = page.evaluate("() => (window.app._processorsResolved || []).map(p => p.name)")
    assert procs == ['SR'], procs
    # back: to the add-processor step, restored and replayed, still one
    page.fill('#qs-jump', str(i))
    page.press('#qs-jump', 'Enter')
    st = _wait_step(page, i - 1)
    assert st['state'] == 'done' and not st['fail'], st
    procs = page.evaluate("() => (window.app._processorsResolved || []).length")
    assert procs == 1, procs
    # Enter in an empty Go-to box only blurs it; Enter on the callout is Next
    page.fill('#qs-jump', '')
    page.press('#qs-jump', 'Enter')
    page.wait_for_timeout(300)
    assert page.evaluate("window.QuickStart.state().index") == i - 1
    page.keyboard.press('Enter')
    st = _wait_step(page, i)
    assert st['qs']['index'] == i, st
    _end(page)


def test_exit_puts_the_users_project_back(page):
    """Skip mid-tour: the user's own project comes back deep-equal, with
    the same history, view and cable-sheet flags, and nothing the tour
    opened left standing."""
    page.evaluate(SEED_JS)
    page.wait_for_timeout(600)
    page.locator('[data-mode="data-flow"]').click()
    page.wait_for_timeout(300)
    before = page.evaluate(WORLD_JS)
    assert 'TOUR WALL' in before['layers'], before['layers']

    i = _step_index(page, 'data', 'loose port')
    _drive_to(page, 'data', i)
    mid = page.evaluate(WORLD_JS)
    assert 'DEMO WALL' in mid['layers'], mid['layers']
    _skip(page)

    after = page.evaluate(WORLD_JS)
    assert after['project'] == before['project'], 'the project did not come back deep-equal'
    assert after['historyLength'] == before['historyLength']
    assert after['historyIndex'] == before['historyIndex']
    assert after['mode'] == before['mode']
    assert after['sheetKeys'] == before['sheetKeys']
    assert not after['popover'] and not after['menu'] and not after['exportOpen']
    assert not after['sweep'] and not after['editing']
    assert not page.evaluate("window.QuickStart.state().visible")
    page.locator('[data-mode="pixel-map"]').click()
    page.wait_for_timeout(200)


def test_escape_mid_act_does_not_corrupt(page):
    """Escape while an act runs never reaches the app (the input shield
    swallows it, so the app's own Escape cannot cancel the act's drag or
    popover): the guide finishes the step and then exits cleanly, and the
    user's project is back once the tour ends."""
    page.evaluate(SEED_JS)
    page.wait_for_timeout(600)
    before = page.evaluate(WORLD_JS)
    page.evaluate("() => window.QuickStart.setSpeed(1)")
    page.evaluate("() => { window.QuickStart.startTour('pixelMap'); }")
    _wait_step(page, 0)
    page.locator('#qs-next').click()
    deadline = time.time() + 10
    while time.time() < deadline:
        st = page.evaluate(STATE_JS)
        if st['qs']['index'] == 1 and st['state'] == 'running':
            break
        time.sleep(0.05)
    assert st['state'] == 'running', st
    page.keyboard.press('Escape')
    # The step settles, then the guide ends (Escape queued the exit).
    deadline = time.time() + 60
    while time.time() < deadline:
        st = page.evaluate(STATE_JS)
        if not st['qs']['visible'] and not st['qs']['running']:
            break
        assert st['qs']['index'] in (1, -1), st
        time.sleep(0.1)
    assert not st['qs']['visible'], st
    page.wait_for_timeout(1200)
    after = page.evaluate(WORLD_JS)
    assert after['project'] == before['project']
    assert not page.evaluate("window.QuickStart.state().visible")


PREFS_JS = """async (patch) => {
    const r = await fetch('/api/preferences');
    const prefs = await r.json();
    if (patch) {
        Object.assign(prefs, patch);
        await fetch('/api/preferences', {method: 'PUT',
            headers: {'Content-Type': 'application/json'}, body: JSON.stringify(prefs)});
        window.app._serverPreferences = prefs;
    }
    return prefs;
}"""


def test_tour_leaves_preferences_alone(page):
    """A step that writes a PREFERENCE (the binder's title block checkbox is
    one) must not leave it changed: a user whose title block was off ends
    the tour with it off, on the server and in the dialog."""
    original = page.evaluate(PREFS_JS, None)
    page.evaluate(PREFS_JS, {'binderTitleBlock': False})
    page.wait_for_timeout(300)
    try:
        i = _step_index(page, 'binder', 'Border and title block')
        st = _drive_to(page, 'binder', i)
        assert st['state'] == 'done' and not st['fail'], st
        _skip(page)
        prefs = page.evaluate(PREFS_JS, None)
        assert prefs.get('binderTitleBlock') is False, prefs.get('binderTitleBlock')
        assert page.evaluate("window.app.getPreferences().binderTitleBlock") is False
        page.evaluate("window.app.openExportModal('binder')")
        page.wait_for_timeout(300)
        assert not page.evaluate(
            "document.getElementById('export-binder-title-block').checked"
        ), 'the export dialog checks the title block the tour turned on'
        page.evaluate("document.getElementById('export-modal').style.display = 'none'")
    finally:
        page.evaluate(PREFS_JS, {'binderTitleBlock': original.get('binderTitleBlock', True)})
        page.wait_for_timeout(200)


def test_reload_mid_tour_recovers_the_project(page):
    """While a tour runs the server holds the scratch show. A reload
    mid-tour (or a crash) must not cost the user their project: the world
    stashed at tour start is put back on boot and the stash is cleared."""
    page.evaluate(SEED_JS)
    page.wait_for_timeout(600)
    before = page.evaluate(WORLD_JS)
    assert 'TOUR WALL' in before['layers']
    i = _step_index(page, 'data', 'Name it on its header')
    _drive_to(page, 'data', i)
    assert page.evaluate("!!localStorage.getItem('lrd_tour_saved_world')")
    assert 'DEMO WALL' in page.evaluate(WORLD_JS)['layers']

    page.reload(wait_until='domcontentloaded')
    deadline = time.time() + 20
    while time.time() < deadline:
        ready = page.evaluate("""() => !!(window.app && window.app.project
            && !localStorage.getItem('lrd_tour_saved_world')
            && (window.app.project.layers || []).some(l => l.name === 'TOUR WALL'))""")
        if ready:
            break
        time.sleep(0.2)
    page.wait_for_timeout(800)
    after = page.evaluate(WORLD_JS)
    assert after['layers'] == before['layers'], after['layers']
    assert after['project'] == before['project'], 'the recovered project is not the seeded one'
    assert not page.evaluate("!!localStorage.getItem('lrd_tour_saved_world')")
    assert not page.evaluate("window.QuickStart.state().visible")
    page.locator('[data-mode="pixel-map"]').click()
    page.wait_for_timeout(200)


ENGINES = ['chromium', 'firefox']


def _in_engine(engine, browser_name, pw_browser, body):
    """Run `body(browser)` in `engine`. The session's browser (--browser)
    is used as it is; another engine gets a driver of its own on a worker
    thread - a second sync_playwright() cannot start inside the session
    driver's loop, and a thread has a loop of its own. An engine that is
    not installed skips the test, it never fails it (a friend of Matt's ran
    the tour in Firefox on Windows, 2026-09-16; the suite must be able to
    say what Firefox does wherever Firefox is)."""
    if engine == browser_name:
        return body(pw_browser)
    import threading
    outcome = {}

    def run():
        try:
            with pw.sync_playwright() as p:
                try:
                    browser = getattr(p, engine).launch(headless=True)
                except Exception as e:      # playwright's Error, on a missing build
                    if "Executable doesn't exist" in str(e) or 'not installed' in str(e).lower():
                        outcome['skip'] = f'{engine} is not installed (python3 -m playwright install {engine})'
                        return
                    raise
                try:
                    outcome['value'] = body(browser)
                finally:
                    browser.close()
        except BaseException as e:          # pytest's Skipped/Failed ride along
            outcome['error'] = e

    t = threading.Thread(target=run, daemon=True)
    t.start()
    t.join(600)
    if t.is_alive():
        pytest.fail(f'{engine}: the test did not finish in 600 s')
    if 'skip' in outcome:
        pytest.skip(outcome['skip'])
    if 'error' in outcome:
        raise outcome['error']
    return outcome.get('value')


@pytest.mark.parametrize('engine', ENGINES)
def test_whats_new_launches_from_help_menu(e2e_server, pw_browser, browser_name, engine):
    """Help has ONE What's New entry, under Guides: it opens the What's New
    window, whose Show me runs the guide steps the window is about, in
    Chromium and in Firefox (skipped where Firefox is not installed)."""
    def body(browser):
        context = browser.new_context(viewport={'width': 1700, 'height': 950})
        context.add_init_script(
            "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
        pg = context.new_page()
        try:
            open_app(pg, e2e_server)
            entries = pg.evaluate("""() => [...document.querySelectorAll('#menu-help .menu-option')]
                .map(e => [e.dataset.action, e.dataset.label]).filter(([a, l]) => /new/i.test(l || ''))""")
            assert entries == [['whats-new', 'What’s New…']], entries
            pg.evaluate("window.app.handleMenuAction('whats-new')")
            pg.wait_for_selector('#whatsnew-show-me')
            assert not pg.evaluate("window.QuickStart.state().visible")
            pg.evaluate("window.QuickStart.setSpeed(3)")
            pg.click('#whatsnew-show-me')
            st = _wait_step(pg, 0)
            qs = pg.evaluate("window.QuickStart.state()")
            assert qs['tour'] == 'whatsNew' and qs['steps'], qs
            assert st['state'] == 'done' and not st['fail'], st
            # The callout sits in the right sidebar, in this engine too.
            box = pg.evaluate(CALLOUT_JS)
            assert box['inSidebar'], f'{engine}: the callout is not in the right sidebar: {box}'
            _end(pg)
            assert not pg.evaluate("window.QuickStart.state().visible")
        finally:
            context.close()
    _in_engine(engine, browser_name, pw_browser, body)


# Where the callout is, against the right sidebar's column and the middle
# of the window.
CALLOUT_JS = """() => {
    const c = document.getElementById('qs-callout').getBoundingClientRect();
    const s = document.getElementById('right-sidebar').getBoundingClientRect();
    const cx = c.left + c.width / 2, cy = c.top + c.height / 2;
    return {
        box: [Math.round(c.left), Math.round(c.top), Math.round(c.width), Math.round(c.height)],
        sidebar: [Math.round(s.left), Math.round(s.top), Math.round(s.width), Math.round(s.height)],
        inSidebar: s.width >= 200 && cx >= s.left && cx <= s.right,
        centred: Math.abs(cx - window.innerWidth / 2) < 40 && Math.abs(cy - window.innerHeight / 2) < 60,
    };
}"""


# The person's tray as Matt found it on his own machine (2026-09-15): the
# tray folded to nothing, 100 px tall when open, and a multi strip
# remembered folded under the very id the demo mints (folds persist per
# section id in localStorage, so the demo's SL 1 would come up folded).
TRAY_INIT_JS = """try {
    localStorage.setItem('lrd_quickstart_first_run_done', '1');
    localStorage.setItem('ledRasterSidebarCollapsed_dock', '1');
    localStorage.setItem('lrd_dock_h', '100');
    localStorage.setItem('ledRasterPanelCollapsed_hwdock-multi-d1-1', '1');
} catch (e) {}"""

TRAY_STATE_JS = """() => {
    const dock = document.getElementById('hardware-dock');
    const ls = {};
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (/^(ledRasterSidebarCollapsed_dock|lrd_dock_h|ledRasterPanelCollapsed_hwdock-)/.test(k)) ls[k] = localStorage.getItem(k);
    }
    return {
        collapsed: !!dock && dock.classList.contains('collapsed'),
        height: getComputedStyle(document.documentElement).getPropertyValue('--lrd-dock-h').trim(),
        folded: [...document.querySelectorAll('#hardware-dock .lrd-sec-collapsed')].map(e => e.dataset.lrdSecId),
        ls,
    };
}"""

# Fold SL 1 and its distro through the app's own fold machinery, the way a
# person folds a section mid-tour.
FOLD_SL1_JS = """() => {
    const a = window.app;
    const d = a.getDistros()[0];
    const out = [];
    for (const id of ['hwdock-multi-' + d.id + '-1', 'hwdock-distro-' + d.id]) {
        const sec = document.querySelector('[data-lrd-sec-id="' + id + '"]');
        if (sec) { a._setSectionCollapsed(sec, true); out.push(id); }
    }
    return out;
}"""


def test_a_folded_tray_and_a_small_window_do_not_break_the_tour(e2e_server, pw_browser):
    """A 1440x850 window, the tray folded and 100 px tall, SL 1 remembered
    folded, and - once the distro exists - SL 1 and the distro folded by
    hand: the Power guide's steps from Add a distro through the multi's
    cable sheet still all take. The tray is opened and raised for the
    demo, every fold above a chip is undone before the hand reaches for it,
    both multi drops land all six circuits on a cabinet inside the visible
    canvas (never under the tray, where a release reads as a clear), the
    callout holds its spot - and Skip puts the person's tray back: folded,
    100 px, SL 1's fold remembered."""
    context = pw_browser.new_context(viewport={'width': 1440, 'height': 850})
    context.add_init_script(TRAY_INIT_JS)
    pg = context.new_page()
    try:
        open_app(pg, e2e_server)
        before = pg.evaluate(TRAY_STATE_JS)
        assert before['collapsed'] and before['height'] == '100px', before
        first = _step_index(pg, 'power', 'Add a distro')
        titles = pg.evaluate("(n) => window.QuickStart.tours()[n].map(s => s.title)", 'power')
        # Through the multi's cable sheet: the first cable sheet step after
        # Add a distro, wherever the distro's gear steps leave it.
        last = next((i for i, t in enumerate(titles) if i > first and 'cable sheet' in t), None)
        assert last is not None, titles[first:]
        pg.evaluate("window.__qsTrace = []")
        st = _drive_to(pg, 'power', first)
        assert st['qs']['index'] == first, st
        mid = pg.evaluate(TRAY_STATE_JS)
        assert not mid['collapsed'], mid
        assert int(mid['height'].replace('px', '')) >= 200, mid
        assert mid['folded'] == [], 'the demo strip came up folded: %r' % mid
        problems = []
        notes = {}
        for i in range(first, last + 1):
            st = _wait_step(pg, i)
            where = f"power step {i + 1} ({st['title']!r})"
            if st['qs']['index'] != i:
                problems.append(f"{where}: the engine never settled ({st})")
                break
            if st['state'] != 'done' or st['fail'] or not st['note'].strip():
                problems.append(f"{where}: {st['state']} - {st['note']!r}")
            notes[st['title']] = st['note']
            # The last gear step before the drop: fold SL 1 and the
            # distro by hand, so the drop must undo both folds.
            if st['title'] == 'Output rows':
                folded = pg.evaluate(FOLD_SL1_JS)
                assert len(folded) == 2, folded
            if i < last:
                pg.locator('#qs-next').click()
        assert not problems, '\n'.join(problems)
        for title, want in (('Drag a multi onto the wall', 'took 6 of 6'),
                            ('Clear one circuit', 'Circuit 3 is free; 5 circuits'),
                            ('Land it again', 'holds 6 of 6')):
            note = next((n for t, n in notes.items() if title in t), '')
            assert want in note, (title, note)
        trace = pg.evaluate("window.__qsTrace || []")
        moves = {}
        for e in trace:
            pos = (e['x'], e['y'])
            seq = moves.setdefault(e['step'], [])
            if not seq or seq[-1][0] != pos:
                seq.append((pos, e['by'].split('(')[0].strip()))
        jumpy = [f"step {s + 1} ({titles[s]!r}) moved {len(q) - 1} times: {q}"
                 for s, q in sorted(moves.items()) if len(q) > 2]
        assert not jumpy, '\n'.join(jumpy)
        _skip(pg)
        assert not pg.evaluate("window.QuickStart.state().visible")
        after = pg.evaluate(TRAY_STATE_JS)
        assert after['collapsed'], after
        assert after['height'] == '100px', after
        assert after['ls'] == before['ls'], (before['ls'], after['ls'])
    finally:
        context.close()


# The side panels as a friend of Matt's had them (Firefox on Windows,
# 2026-09-16): both sidebars folded away and Screen Info folded. Step 3
# (Cabinet size) reported "#cabinet-width has no size" - the field was
# display:none under its fold - and the callout sat in the middle of the
# window, because its spot in the right sidebar was not there.
PANELS_INIT_JS = """try {
    localStorage.setItem('lrd_quickstart_first_run_done', '1');
    localStorage.setItem('ledRasterSidebarCollapsed_left', '1');
    localStorage.setItem('ledRasterSidebarCollapsed_right', '1');
    localStorage.setItem('ledRasterPanelCollapsed_pixel-map--screen-info', '1');
} catch (e) {}"""

PANELS_STATE_JS = """() => {
    const ls = {};
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (/^ledRasterSidebarCollapsed_(left|right)$|^ledRasterPanelCollapsed_(?!hwdock-)/.test(k)) ls[k] = localStorage.getItem(k);
    }
    const sec = document.querySelector('[data-lrd-sec-id="pixel-map--screen-info"]');
    const cw = document.getElementById('cabinet-width').getBoundingClientRect();
    return {
        left: document.getElementById('left-sidebar').classList.contains('collapsed'),
        right: document.getElementById('right-sidebar').classList.contains('collapsed'),
        screenInfoFolded: !!sec && sec.classList.contains('lrd-sec-collapsed'),
        cabinetWidth: [Math.round(cw.left), Math.round(cw.top), Math.round(cw.width), Math.round(cw.height)],
        ls,
    };
}"""


def test_folded_sidebars_and_a_folded_section_do_not_break_the_tour(e2e_server, pw_browser):
    """A 1440x850 window, both sidebars folded away and Screen Info folded:
    the Pixel Map guide's first six steps all take. The panel a step reaches
    into is opened and the fold above its field undone before the hand
    reaches for it, the callout is in the right sidebar's column at Cabinet
    size (never the middle of the window) - and Skip puts the person's
    panels back: both folded away, Screen Info folded, every saved key as
    it was."""
    context = pw_browser.new_context(viewport={'width': 1440, 'height': 850})
    context.add_init_script(PANELS_INIT_JS)
    pg = context.new_page()
    try:
        open_app(pg, e2e_server)
        before = pg.evaluate(PANELS_STATE_JS)
        assert before['left'] and before['right'] and before['screenInfoFolded'], before
        assert before['cabinetWidth'][2:] == [0, 0], before
        cab = _step_index(pg, 'pixelMap', 'Cabinet size')
        assert cab == 2, cab
        st = _start(pg, 'pixelMap')
        assert st['qs']['index'] == 0, st
        problems = []
        for i in range(0, 6):
            if i > 0:
                pg.locator('#qs-next').click()
            st = _wait_step(pg, i)
            where = f"pixelMap step {i + 1} ({st['title']!r})"
            if st['qs']['index'] != i:
                problems.append(f"{where}: the engine never settled ({st})")
                break
            if i > 0 and (st['state'] != 'done' or st['fail'] or not st['note'].strip()):
                problems.append(f"{where}: {st['state']} - {st['note']!r}")
            if i == cab:
                mid = pg.evaluate(PANELS_STATE_JS)
                box = pg.evaluate(CALLOUT_JS)
                assert not mid['left'] and not mid['right'] and not mid['screenInfoFolded'], mid
                assert mid['cabinetWidth'][2] > 100 and mid['cabinetWidth'][0] > 0, mid
                assert box['inSidebar'] and not box['centred'], box
        assert not problems, '\n'.join(problems)
        _skip(pg)
        assert not pg.evaluate("window.QuickStart.state().visible")
        after = pg.evaluate(PANELS_STATE_JS)
        assert after['left'] and after['right'] and after['screenInfoFolded'], after
        assert after['ls'] == before['ls'], (before['ls'], after['ls'])
    finally:
        context.close()
