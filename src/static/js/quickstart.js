/*
 * quickstart.js: in-app guided tours that DEMONSTRATE.
 *
 * Every step performs ONE real action, live, on a scratch demo show: a ghost
 * cursor travels to the control, the action happens through the app's own
 * handlers (a real click, a real mousedown/mousemove/mouseup drag, typed
 * characters), the result appears on the wall or in the tray, and a one-line
 * result note under the body confirms it. The user's own project is
 * snapshotted when a tour starts and put back when it ends.
 *
 *   - Quick Start: short first-run tour, auto-shows on the first run only,
 *     skippable. Reopen from Help -> Guides -> Quick Start.
 *   - The seven subject guides (GUIDES: Pixel Map, Data, Power,
 *     Header/Footer and Curves, 3D and Output, IDM, Binder and Exports),
 *     each from Help -> Guides. Each starts from a demo show of its own:
 *     the scratch show with the steps its subject builds on already done
 *     (its `prep`), so it stands alone (owner, 2026-11-11).
 *   - What's New: only the guide steps added since a version (each step's
 *     `since`), each started from its own guide's entry snapshot. The
 *     What's New window's Show me runs it (whatsnew.js, also Help -> What's
 *     New).
 *
 * Fully self-contained and offline (no CDN).
 *
 * A step is { target, place, title, body, center?, before?, after?, act?,
 * check? }. Title and body are in _tk('...'), a check's note in _t('...',
 * { values }), and the name of a button, tab or menu in {braces}, as the app
 * writes it: {Auto}, {Top @@ view} (said, below). Then run
 * scripts/collect_strings.py. `act(t)` is the demonstration and `t` the toolkit (moveTo, hover,
 * click, type, select, drag, rightClick, pickMenu, cabinetPoint, wait, pause,
 * say, spot; `t.pace` is the timing table). `check(mem)` returns the result note when the action took, or null
 * when it did not. The tours are composed from ONE step library (STEPS)
 * so copy lives once; tests/test_tour_anchors.py drives the Quick Start and
 * tests/test_guide_<name>.py each guide, proving each step's anchor
 * resolves AND its check returns a note.
 */
(function () {
    'use strict';

    // '1' once the first-run guide has had its launch, '0' before
    // (maybeAutoShow).
    var FIRST_RUN_KEY = 'lrd_quickstart_first_run_done';

    // ── small helpers ────────────────────────────────────────────────────
    // The app log's lines for a guide (2026-11-19 logging audit, phase 3):
    // started, each step passed (with how long it took) or failed (with
    // what it looked for and where the app stood), and ended. Guides never
    // fail, so a step that does not take must be plain in the log.
    function glog(action, details, level, msg) {
        try {
            if (typeof window.sendClientLog === 'function') {
                window.sendClientLog(action, details, { area: 'guide', level: level || 'info', msg: msg });
            }
        } catch (e) { /* the log never stops a guide */ }
    }
    function A() { return window.app; }
    function R() { return window.canvasRenderer; }
    function $(sel, root) { return (root || document).querySelector(sel); }
    function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
    // A text in the page's language with the app's own words for the names
    // in it ({Auto}, {Show Logs}): what a button says is what the guide says.
    function said(text, values) { return lrdI18n.names(_t(text, values)); }
    // What the page shows, in English: a check that reads a text the app
    // wrote compares this, so a step passes in every language.
    function inEnglish(text) { return lrdI18n.toEnglish(String(text || '').trim()); }
    // Names in a sentence: English says "A and B and C", as it always did.
    function andSaid(names) {
        return names.length < 3 || lrdI18n.lang() !== 'en' ? _tList(names) : names.join(' and ');
    }
    // (titles and bodies are written with entities, &rsquo;)
    function plain(html) {
        var t = document.createElement('textarea');
        t.innerHTML = String(html == null ? '' : html);
        return t.value;
    }
    // A guide's name, as Help > Guides has it.
    function guideSaid(title) { return lrdI18n.names('{' + title + '}'); }
    function tourSaid(tour) {
        return tour.version ? _t('What’s New in {version}', { version: tour.version }) : guideSaid(plain(tour.title));
    }
    // A step's title and body as they are read. Its `title` stays English:
    // the shipped snapshots are signed with it, and the log names it.
    function stepValues(step) {
        return { key: _tKeys(MOD_KEY), alt: _tKeys(IS_MAC ? 'Option' : 'Alt'), place: FP_LOCATION,
                 // (the menu item a step picks, whole, as the menu has it)
                 item: step.item ? step.item() : '',
                 guide: step.guide ? guideSaid(step.guide) : '',
                 next: step.next ? guideSaid(step.next) : '' };
    }
    function titleSaid(step) { return said(step.says || plain(step.title), stepValues(step)); }
    function bodySaid(step) { return said(plain(step.body), stepValues(step)); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
        });
    }
    function j(method, url, body) {
        return fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body)
        }).then(function (r) { return r.json(); });
    }
    function sleep(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }

    // Playback speed. 1 is the shipped pace (a step's act takes 3-10 s);
    // QuickStart.setSpeed(3) runs the same gestures three times faster for
    // an automated drive. Every wait scales with it.
    var speed = 1;
    // While Go to applies the steps between here and the target, every
    // pace is zero: the hand does not travel, rest or type a character at
    // a time, it just does the thing.
    // Polls for the app to respond (T.wait, a step's check) are never
    // scaled: they are how long a slow machine may take, not a pace. A
    // limit halved by the speed timed out on a CPU-starved run and the
    // step "did not take" a quarter second before it would have (1.6.0
    // QA, Clear the whole processor).
    function ms(n) { return S.jumping ? 0 : Math.max(0, Math.round(n / speed)); }

    // How long the engine waits on the app, in real milliseconds whatever
    // the speed. A step reports "did not take" only once its check has
    // been asked again and again for CHECK_LIMIT after the app settled
    // (Matt, 2026-11-03: every guide step passes first time, every time).
    var CHECK_LIMIT = 10000;   // a step's check, asked every CHECK_EVERY ms
    var CHECK_EVERY = 100;
    var SETTLE_LIMIT = 15000;  // the app's queued saves, PUTs and their echoes
    var ACT_LIMIT = 120000;    // an act that never ends fails, so the guide cannot hang

    // The pace of the ghost hand at speed 1: the pace a person works at,
    // not a script's (Matt, 2026-09-15: "make sure all the animations are
    // at a normal pace that a user might do"). Every figure goes through
    // ms(), so setSpeed scales the lot.
    var PACE = {
        travel: 450,        // px/s of cursor travel, with the easing
        travelMin: 350,     // ms: the shortest hop still reads as a move
        hover: 300,         // ms on the control, badge shown, before a press
        rest: 450,          // ms after a click, a select, a drop, a typed value
        key: 90,            // ms per typed character
        typed: 300,         // ms after the last character, before Enter/change
        dragPress: 200,     // ms held before the chip starts to move
        dragTravel: 350,    // px/s while dragging
        dragHover: 700,     // ms over the drop target, so the pending bracket reads
        dragRest: 400,      // ms after the release
        menuHold: 800,      // ms with a context menu open before the hand moves
        menuTravel: 350,    // px/s onto the menu item
        menuHover: 400,     // ms on the item before the click
        sweep: 220,         // px/s across chips or cabinets with Alt held
        sweepRest: 400,     // ms at the end of a sweep before the right-click
        view: 500,          // ms after a view tab lands
        opened: 800,        // ms after a popover, sheet, menu or dialog opens
        acted: 800          // ms after the action inside it, before the step settles
    };

    // ── live lookups (never hold references: the tray rebuilds wholesale) ──
    function screens() {
        var a = A();
        return ((a && a.project && a.project.layers) || []).filter(function (l) {
            return (l.type || 'screen') === 'screen';
        });
    }
    function wall() {
        var ls = screens();
        return ls.find(function (l) { return l.name === 'DEMO WALL'; }) || ls[0] || null;
    }
    function wall2() {
        var ls = screens();
        return ls.find(function (l) { return l.name === 'DEMO WALL 2'; }) || null;
    }
    // A screen the guide puts in for a step. initializeLayerDefaults gives
    // it the person's Preferences, and their bit depth, frame rate and Low
    // Latency change how many cabinets a port carries: a 10-bit, 50 Hz or
    // Low Latency preference cut the practice screens into other ports and
    // the steps that count them did not take (1.6.0 QA). The guide's
    // screens are always 8-bit, 60 Hz, Low Latency off. (The guide runs
    // on the shipped Preferences - guidePreferences - so this holds even
    // where that switch could not be made.)
    var PRACTICE_PROCESSING = { bitDepth: 8, frameRate: 60, lowLatency: false };
    // What the demo screen is given of what a new one lacks (the server makes
    // it bare, and picking it writes nothing). The shipped entry snapshots
    // (tour_snapshots.json) hold these fields.
    var SEED_FILLED = ['processorType', 'lowLatency', 'bitDepth', 'frameRate',
        'portLabelTemplatePrimary', 'portLabelTemplateReturn',
        'portLabelOverridesPrimary', 'portLabelOverridesReturn',
        'customPortPaths', 'customPortIndex',
        'showDataFlowPortInfo', 'showDataFlowPortLoad', 'showDataCableTags',
        'showPowerCircuitInfo', 'showPowerNferTags', 'showPowerCircuitAmps', 'showPowerCableTags'];
    // The distro the Two kinds of power step adds (VX).
    function mixedDistro() {
        return ((A() && A().getDistros && A().getDistros()) || []).find(function (d) { return d.name === 'VX'; }) || null;
    }
    // Pick box `boxId` off the open menu's first box-power submenu
    // (app-box-power.js). The submenu opens on its item's CSS :hover, which
    // the ghost hand cannot raise, so the act holds it open while the hand
    // rests on the item, as Put on beach does, then moves onto the box's
    // row, clicks it and lets the submenu go.
    function pickBoxPowerEntry(t, boxId) {
        var a = A();
        var item = $('#context-menu [data-action="hw-bp-s0"]');
        var sub = item ? item.querySelector('.menu-submenu') : null;
        var letGo = function () { if (sub) sub.style.display = ''; };
        if (!item || item.style.display === 'none' || !sub) throw new Error('the box-power item is not on the menu');
        var hit = a.boxPowerBoxes().find(function (b) { return b.box.id === boxId; });
        var slot = a._boxPowerMenuActions && a._boxPowerMenuActions.slots[0];
        var i = hit && slot ? slot.entries.findIndex(function (e) { return e.label === a.boxPowerTitle(hit.box); }) : -1;
        if (i < 0) throw new Error('the box is not on the submenu');
        return t.hover(item, { speed: PACE.menuTravel, hover: 600 }).then(function () {
            sub.style.display = 'block';
            var row = sub.querySelector('[data-action="hw-bp-s0-' + i + '"]');
            if (!row) throw new Error('the box is not on the submenu');
            return t.hover(row, { speed: PACE.menuTravel, hover: PACE.menuHover }).then(function (p) {
                ripple(p.x, p.y);
                row.click();
                return t.pause(PACE.rest);
            });
        }).then(letGo, function (e) { letGo(); throw e; });
    }

    // A practice wall of the Power guide's own, of cabinets `px` pixels
    // square, in a free spot of the canvas (canvasSpot), set by `setup`
    // (voltage, breaker, breakout...), selected with the Power tab's fields
    // showing it and framed. Resolves the live layer.
    function practiceWall(name, cols, rows, px, setup) {
        var a = A(), spot = canvasSpot(cols * px, rows * px);
        return j('POST', '/api/layer/add', {
            name: name, columns: cols, rows: rows, cabinet_width: px, cabinet_height: px,
            offset_x: spot.x, offset_y: spot.y
        }).then(function (layer) {
            practiceScreen(layer);
            setup(layer);
            layer.powerMaximize = false;
            layer.powerOrganized = false;
            layer.powerFlowPattern = 'tl-h';
            a.upsertProjectLayer(layer);
            a.updateLayers([layer]);
            var l = (a.project.layers || []).find(function (x) { return x.id === layer.id; }) || layer;
            a.selectLayer(l);
            frameLayers([l]);
            a.saveState('Add Layer');
            if (a.loadLayerToInputs) a.loadLayerToInputs();
            if (a.updatePowerCapacityDisplay) a.updatePowerCapacityDisplay();
            return l;
        });
    }
    // The line beside the selected screen's Amperage ("20 A breaker · 16 A
    // usable · Edison 5-20"), and the one under it that names the output
    // the circuits are on ('' while hidden).
    function usableText() { var el = $('#power-amperage-usable'); return el ? el.textContent.trim() : ''; }
    // (the Edison outlet it ends with)
    function usableOutlet(name) { return inEnglish(usableText()).slice(-('Edison ' + name).length) === 'Edison ' + name; }
    function sourceLine() {
        var el = $('#power-amperage-source');
        return el && el.style.display !== 'none' ? el.textContent.trim() : '';
    }
    // A free Socapex output of the guide's distro (no multi on it, not a
    // two-fer): the first, or with `last` the last. Picked once, as the
    // step that uses it begins (pluggedOut, twoferOut), so its callout
    // stays on the one it acts on.
    function freeSoca(last) {
        var a = A(), d = distro();
        var face = d && a.distroFace ? a.distroFace(d) : null;
        if (!face) return null;
        var used = a._distroMultiNumbers ? a._distroMultiNumbers(d.id) : new Map();
        var free = face.boxes.filter(function (b) {
            return b.conn && b.conn.id === 'soca' && !b.paired && !(used.get(b.number) || []).length
                && !(a.twoferOf && a.twoferOf(d, b.number));
        }).map(function (b) { return b.number; });
        return free.length ? free[last ? free.length - 1 : 0] : null;
    }
    var pluggedOut = null, twoferOut = null;
    // The two-fer the guide added, and how many multis ride box `number`
    // of the guide's distro (a leg's number for a leg).
    function twoferOutput() {
        var a = A(), d = distro();
        var outs = d && a.distroTwoferOutputs ? a.distroTwoferOutputs(d) : [];
        return outs.length ? outs[0] : null;
    }
    function legHeld(number) {
        var a = A(), d = distro();
        return d && a._distroMultiNumbers ? (a._distroMultiNumbers(d.id).get(number) || []).length : 0;
    }
    function practiceScreen(layer) {
        A().initializeLayerDefaults(layer);
        Object.keys(PRACTICE_PROCESSING).forEach(function (k) { layer[k] = PRACTICE_PROCESSING[k]; });
        return layer;
    }
    function proc() { return ((A() && A()._processorsResolved) || [])[0] || null; }
    // The H9 the Mixed redundancy step puts beside the guide's own unit.
    function chassis() {
        return ((A() && A()._processorsResolved) || []).find(function (p) { return p.deviceId === 'novastar-h9'; }) || null;
    }
    function card() {
        var p = proc();
        var s = ((p && p.slots) || []).find(function (x) { return x && x.card; });
        return s ? s.card : null;
    }
    function distro() {
        var a = A();
        return (a && typeof a.getDistros === 'function' ? a.getDistros() : [])[0] || null;
    }
    function pins() {
        var a = A();
        return ((a && a.project && a.project.port_assignments) || {}).pins || [];
    }
    function wallPins() {
        var w = wall();
        return w ? pins().filter(function (p) { return String(p.layerId) === String(w.id); }) : [];
    }
    function owner() {
        var c = card();
        return c && A()._dataCableOwner ? A()._dataCableOwner('card', c.id) : null;
    }
    function snake() {
        var a = A();
        return (a && typeof a.getShowSnakes === 'function' ? a.getShowSnakes() : [])[0] || null;
    }
    function beach() { var a = A(); return (a && a.getBeaches ? a.getBeaches() : [])[0] || null; }
    function service() { var a = A(); return (a && a.getServices ? a.getServices() : [])[0] || null; }
    // A screen's row in the Screens panel (app-layers-panel.js renderLayers).
    function layerRow(l) { return '#layers-list .layer-item[data-layer-id="' + l.id + '"]'; }
    // The add-to-selection key: ⌘ on a Mac, Ctrl elsewhere (index.html
    // stamps the server's platform; the browser's own is the fallback).
    var IS_MAC = /^darwin/i.test(String(window.LRD_PLATFORM || '')) || (!window.LRD_PLATFORM && /Mac/i.test(navigator.platform || ''));
    var MOD_KEY = IS_MAC ? '\u2318' : 'Ctrl';
    var MOD_INIT = IS_MAC ? { metaKey: true } : { ctrlKey: true };
    // The first breakout box on the card (the resolved tree's `cvts`).
    function box() { var c = card(); return ((c && c.cvts) || [])[0] || null; }

    // What the pull sheet calls the home run on one card socket, typed or
    // not: "Cat6" or "etherCON", by the connector it plugs into.
    function runWord(cardId, socket) {
        var a = A(), own = a._dataPortOwner(cardId, socket);
        var rec = own && own.rec && (own.rec.portCables || {})[String(socket)];
        return own ? a.pullDataConnectorWord(a.dataPortConnectorId(own, rec && rec.connector)) : '';
    }
    // The MTP polarity step's box: a CVT10 with nothing on its OPT 1 yet,
    // one of the four the mirror step put in on the H9, never the demo
    // wall's own box, whose TAC stays as the Data guide laid it.
    function box2() {
        var own = box(), hit = null;
        ((A() && A()._processorsResolved) || []).some(function (p) {
            return (p.slots || []).some(function (s) {
                return ((s && s.card && s.card.cvts) || []).some(function (b) {
                    var free = !(b.fiberLinks && b.fiberLinks.p1 && b.fiberLinks.p1.cable);
                    if (b !== own && /^novastar-cvt10/.test(b.deviceId || '') && free) { hit = b; return true; }
                    return false;
                });
            });
        });
        return hit;
    }
    // The box the MTP polarity step is working on, once it has picked one:
    // after its MTP lands that box's OPT 1 is no longer free.
    var mtpBoxId = null;
    function mtpBox() {
        var a = A();
        return (mtpBoxId && a && a.fiberBoxById && a.fiberBoxById(mtpBoxId)) || box2();
    }
    // What the distro's tray header prints: the load against the rating
    // ("0.0/400 A"), the supply ("208V·3φ").
    function distroUnit(d) { return d ? $('[data-lrd-distro="' + d.id + '"]') : null; }
    function distroUse(d) { var u = distroUnit(d); var e = u && u.querySelector('.hw-dock-unit-use'); return e ? e.textContent.trim() : ''; }
    function distroInfo(d) { var u = distroUnit(d); var e = u && u.querySelector('.hw-dock-unit-info'); return e ? e.textContent.trim() : ''; }
    function distroLegs(d) { var u = distroUnit(d); return !!(u && u.querySelector('.hw-dock-legs')); }
    // Where the header says the limit came from ("· 80% of 200 A"), empty
    // where the limit is the rating itself (app-dock.js _dockDistroGlance).
    function distroLim(d) { var u = distroUnit(d); var e = u && u.querySelector('.hw-dock-unit-lim'); return e ? e.textContent.trim() : ''; }
    // The circuits a screen shares through a 2fer or 3fer, as the wall
    // draws them (the canvas's own registry, the one the bracket and the
    // pill read): [{ num, ways, over, runIds }].
    function sharedCircuits(l) {
        var r = R();
        if (!l || !r || !r._nferGangs) return [];
        A()._circuitTailCache = null;
        return r._nferGangs(l).filter(function (s) { return (s.runIds || []).length > 1; });
    }
    // The connectors a distro's output rows put on its face (1.5), or 0
    // for a distro with no rows.
    function faceCount(d) { var f = d && A().distroFace ? A().distroFace(d) : null; return f ? f.boxes.length : 0; }
    // The distro's first Socapex output row, or null.
    function socaRow(d) {
        return (d && A().distroRows ? A().distroRows(d) : []).find(function (r) { return r.connector === 'soca' && !r.pairedWith; }) || null;
    }
    // The ⚙ popovers as a step's window (windowsOf): the guide's own
    // processor's, and its distro's.
    function procGearWindow() { var p = proc(); return p ? 'gear:proc-' + p.id : null; }
    function distroGearWindow() { var d = distro(); return d ? 'gear:distro-' + d.id : null; }
    // The distro's first Edison output row, or null.
    function edisonRow(d) {
        return (d && A().distroRows ? A().distroRows(d) : []).find(function (r) { return r.connector === 'edison' && !r.pairedWith; }) || null;
    }
    // The power in's neutral of distro `d` as the Power tab reads it
    // (app-neutral.js), or null where it carries none.
    function distroNeutralNow(d) {
        var L = d && A().getDistroLoads().find(function (x) { return x.id === d.id; });
        return (L && L.neutral) || null;
    }
    // What The neutral step changed to show one (its wall's voltage and
    // the distro's rows), put back as the step is left; null otherwise.
    var neutralDemo = null;
    // Open the distro's gear popover and ring it: the opening every gear
    // step makes before its one change (the press skipped when the step
    // before left it up for this one).
    function openDistroGear(t, d) {
        return openGear(t, 'distro-' + d.id).then(function (pop) {
            if (!pop) throw new Error('the distro\'s gear popover did not open');
            return t.spot(pop).then(function () { return t.pause(900); });
        });
    }
    // The Pixel Map's selected cabinets counted per screen, by layer id
    // (app-pixel-select.js _pixelMapSelectionHits).
    function pickedByScreen() {
        var a = A(), out = {};
        var hits = a && a._pixelMapSelectionHits ? a._pixelMapSelectionHits() : [];
        hits.forEach(function (h) { out[h.layer.id] = (out[h.layer.id] || 0) + 1; });
        return out;
    }
    // The index of a wall's cabinet at (row, col), counted from 0.
    function cabinetIndex(l, row, col) {
        var ps = (l && l.panels) || [];
        var i = ps.findIndex(function (p) { return Number(p.row) === row && Number(p.col) === col; });
        return i >= 0 ? i : row * (Number(l.columns) || 1) + col;
    }
    // The open gear popover, or null.
    function popover() { var pop = $('#hw-gear-popover'); return pop && pop.style.display === 'block' ? pop : null; }
    function mode() { var t = $('.view-tab.active[data-mode]'); return t ? t.dataset.mode : null; }
    function switchView(m) {
        if (mode() === m) return;
        var t = $('[data-mode="' + m + '"]');
        if (t) t.click();
    }
    // The client point (and panels-to-pixels scale) of the wall's n-th
    // header bar, read from the renderer's hit list - the same place the
    // mouse is tested against - or null when none is drawn.
    function barPoint(n) {
        var r = R();
        var w = wall();
        if (!r || !w || !r._riggingHits) return null;
        var hit = r._riggingHits.find(function (h) { return h.layerId === w.id && h.index === n; });
        if (!hit) return null;
        var box = r.canvas.getBoundingClientRect();
        return { x: box.left + (hit.x0 + hit.x1) / 2, y: box.top + (hit.y0 + hit.y1) / 2, unitPx: hit.unitPx };
    }
    // The client point of the edge between the wall's n-th and next header
    // bar, from the renderer's edge list, or null when none is drawn.
    function barEdgePoint(n) {
        var r = R();
        var w = wall();
        if (!r || !w || !r._riggingEdges) return null;
        var e = r._riggingEdges.find(function (h) { return h.layerId === w.id && h.row !== 'footer' && h.boundary === n; });
        if (!e) return null;
        var box = r.canvas.getBoundingClientRect();
        return { x: box.left + e.x, y: box.top + (e.y0 + e.y1) / 2, unitPx: e.unitPx, dir: e.dir };
    }
    // Custom on the Header/Footer tab: the client point over the wall's
    // panel n in its bar strip (outside the wall, where Custom lays bars),
    // out past the bars already there (a press on a bar picks it up), from
    // the renderer's zone list, or null when none is drawn.
    function barEdgePanelPoint(n) {
        var r = R();
        var w = wall();
        if (!r || !w || !r._riggingZones) return null;
        var z = r._riggingZones.find(function (q) { return q.layerId === w.id; });
        if (!z) return null;
        var box = r.canvas.getBoundingClientRect();
        return { x: box.left + z.x0 + z.dir * (n + 0.5) * z.unitPx, y: box.top + (z.kind === 'footer' ? z.y1 - 4 : z.y0 + 4) };
    }
    // Add angle on the Header/Footer tab: the client point on the seam after
    // the wall's panel n, just inside the wall, from the renderer's zone
    // list, or null when none is drawn.
    function bendSeamPoint(n) {
        var r = R();
        var w = wall();
        if (!r || !w || !r._riggingZones) return null;
        var z = r._riggingZones.find(function (q) { return q.layerId === w.id; });
        if (!z) return null;
        var box = r.canvas.getBoundingClientRect();
        return { x: box.left + z.x0 + z.dir * n * z.unitPx, y: box.top + (z.kind === 'footer' ? z.y0 - 30 : z.y1 + 30) };
    }
    // The client point at the middle of the demo wall's Pixel Map info bar,
    // read from the box the renderer drew it in (canvas-labels.js
    // _cacheLabelBlockRect) - the same box a press is tested against - or
    // null when none is drawn.
    function infoBarPoint() {
        var r = R(), w = wall();
        if (!r || !w || typeof r._labelBlockOwner !== 'function') return null;
        var owner = r._labelBlockOwner(w);
        var h = owner && owner._labelInfoHitRect;
        if (!h || h.viewMode !== r.viewMode) return null;
        var box = r.canvas.getBoundingClientRect();
        return { x: box.left + (h.x1 + h.x2) / 2 * r.zoom + r.panX, y: box.top + (h.y1 + h.y2) / 2 * r.zoom + r.panY };
    }
    function headerBars() {
        var w = wall();
        return w && Array.isArray(w.riggingBars) ? w.riggingBars.join(',') : '';
    }
    // The Curve's Builds readout as the Header/Footer tab shows it:
    // "27.4° of arc, 7.6%", or '' when it shows none.
    function sweepShown() {
        var row = $('#rigging-curve-readouts > [data-row="builds"]');
        return row ? row.children[1].textContent : '';
    }
    // Each side's Builds on a screen with corners, as the tab shows it:
    // [{ side: 'left side', builds: '10° of arc, 2.8%' }, ...], or []
    // without sides.
    function sideSweepsShown() {
        return $$('#rigging-curve-readouts > [data-row="builds"]')
            .filter(function (row) { return row.dataset.side; })
            .map(function (row) { return { side: row.dataset.side, builds: row.children[1].textContent }; });
    }
    // Those in words: "the left side builds 10°, 2.8% of a circle and the
    // right side 10°, 2.8% of a circle".
    function sideSweepsSaid(sides) {
        return _tList(sides.map(function (s, i) {
            return i ? _t('the {side} {curve}', { side: s.side, curve: s.builds }) : _t('the {side} builds {curve}', { side: s.side, curve: s.builds });
        }));
    }
    // The Header/Footer tab's Curve with nothing to warn of: laid and drawn
    // from its answer, no "Out of range" and no "Off the drawing" warning,
    // and the build in use on every side inside Close enough (no orange
    // "over" on it in Ways to build it). A guide step that leaves the
    // Curve short of the drawing must not pass (QA, 2026-11-11: a corner
    // down a panel's middle left the shorter side Out of range while the
    // step said done).
    function curveTabClean() { return curveTabCleanFor(wall()); }
    // The same for the screen `w` the tab shows (a grouped row's: the
    // answer is the row's, app-curve.js).
    // The middle screen of the group the Curve a group step makes.
    function curveMiddle() {
        return screens().find(function (l) { return l.name === 'CURVE MIDDLE'; }) || null;
    }
    // ...and its left screen, the seam corner step's.
    function curveLeft() {
        return screens().find(function (l) { return l.name === 'CURVE LEFT'; }) || null;
    }
    function curveTabCleanFor(w) {
        var a = A();
        if (!w || !w.riggingCurve || !w.riggingCurve.on || a.riggingCurveBusy()) return false;
        var out = a.riggingCurveCached(w);
        if (!out || out.errors.length || !a._curveLaidMatches(w, out)) return false;
        var err = $('#rigging-curve-errors');
        if (err && err.style.display !== 'none' && err.textContent.trim()) return false;
        // each row of Ways to build it (app-curve.js _curveDrawWays) is
        // marked with its build's id (dataset.way), and with inUse and
        // over: a build in use that is over is what both warnings tell of
        var ways = $$('#rigging-curve-ways *').filter(function (e) { return e.dataset.way; });
        return ways.length > 0 && !ways.some(function (e) { return e.dataset.inUse && e.dataset.over; });
    }
    function portsNeeded() {
        var w = wall();
        if (!w || !A().calculatePortAssignments) return 0;
        var seen = {};
        A().calculatePortAssignments(w).forEach(function (i) { seen[i.port] = 1; });
        return Object.keys(seen).length;
    }
    function lastPinnedSocket() {
        return wallPins().reduce(function (m, p) { return Math.max(m, Number(p.port) || 0); }, 0);
    }
    // The screen port (1-based) of the wall with no pin, lowest first.
    function unpinnedScreenPort() {
        var have = {};
        wallPins().forEach(function (p) { have[Number(p.index) + 1] = 1; });
        var n = portsNeeded();
        for (var i = 1; i <= n; i++) if (!have[i]) return i;
        return null;
    }
    // A spare MAIN socket from 20 up: free, and not claimed by role as
    // another socket's return (under sequential pairing the evens are).
    // The highest free socket the card actually lists - a bare MX40 Pro is
    // its 20 RJ45s (2026-09-30), so no fixed range is assumed.
    function sparePinSocket() {
        var c = card();
        if (!c) return 20;
        var prefix = 'port-' + c.id + '-';
        var nums = $$('[data-hwdock^="' + prefix + '"]')
            .map(function (f) { return Number(f.getAttribute('data-hwdock').slice(prefix.length)); })
            .filter(function (n) { return n > 0; })
            .sort(function (a, b) { return b - a; });
        for (var i = 0; i < nums.length; i++) {
            var face = $('[data-hwdock="' + prefix + nums[i] + '"]');
            var tile = face && face.closest('.lrd-tile');
            if (tile && (tile.classList.contains('lrd-tile-occupied') || tile.classList.contains('lrd-tile-gold'))) continue;
            var port = A()._dockResolvedPort(c.id, nums[i]);
            if (port && port.backsUp) continue;
            return nums[i];
        }
        return 20;
    }
    // The lowest pinned socket that is not on the snake (sockets 1-4).
    function loosePinnedSocket() {
        var sn = snake();
        var on = {};
        ((sn && sn.members) || []).forEach(function (m) { on[m.socket] = 1; });
        var list = wallPins().map(function (p) { return Number(p.port); })
            .filter(function (s) { return !on[s]; }).sort(function (a, b) { return a - b; });
        return list[0] || 5;
    }
    // The screen port pinned by hand: the wall pin on the highest socket
    // (Pin a port by hand parks one on the card's highest free socket).
    function handPinnedScreenPort() {
        var top = null;
        wallPins().forEach(function (p) { if (!top || Number(p.port) > Number(top.port)) top = p; });
        return top ? Number(top.index) + 1 : null;
    }
    function flagOk() { var f = $('#hw-dock-flag'); return !!f && f.classList.contains('hw-dock-flag-ok'); }
    function flagCount() { var b = $('#hw-dock-flag .hw-dock-flag-n'); return b ? b.textContent.trim() : ''; }
    // The Clear item's label as the open menu prints it ("Clear port SR-20",
    // "Clear SR", "Clear SL 1"): it names the thing under the cursor.
    function clearLabel() { var i = $('#context-menu [data-action="hw-clear"]'); return i ? i.textContent.trim() : ''; }
    // The circuits landed on multi `n` of distro `d`, read off its chips.
    function multiHeld(d, n) {
        if (!d) return 0;
        return $$('[data-hwdock^="tail-' + d.id + '-' + n + '-"]').filter(function (f) {
            var x = f.closest('.lrd-tile'); return x && x.classList.contains('lrd-tile-occupied');
        }).length;
    }
    function flagRows() { return $$('#hw-dock-attach .hw-dock-attach-row'); }
    function sheetButton() { return $('#hardware-dock-body .hw-dock-cablebtn-data'); }
    function sheetOpen() { return !!$('#hardware-dock-body .hw-dock-cablebtn-data.hw-dock-cablebtn-on'); }
    function openSheet() {
        var o = owner();
        if (!o || sheetOpen()) return;
        A()._setDataCableSheetOpen(o, true);
        A().renderHardwareDock();
    }
    function closeSheet() {
        var o = owner();
        if (!o) return;
        A()._setDataCableSheetOpen(o, false);
        if (mode() === 'data-flow') A().renderHardwareDock();
    }
    // The breakout box's own ≡ sheet (its Fiber section is the first block).
    function boxOwner() { var b = box(); return b ? { kind: 'cvt', id: b.id } : null; }
    function boxSheetOpen() { var b = box(); return !!(b && $('[data-lrd-fiber-row="' + b.id + '"]')); }
    function openBoxSheet() {
        var o = boxOwner();
        if (!o || boxSheetOpen()) return;
        A()._setDataCableSheetOpen(o, true);
        A().renderHardwareDock();
    }
    // The XD A of the SX40 the Cat snake step puts in, or null.
    function catSnakeXd() {
        var p = ((A() && A()._processorsResolved) || []).find(function (x) { return x.deviceId === 'brompton-sx40'; });
        var c = p && p.slots && p.slots[0] && p.slots[0].card;
        return (c && c.cvts && c.cvts[0]) || null;
    }
    function closeBoxSheet() {
        var o = boxOwner();
        if (!o) return;
        A()._setDataCableSheetOpen(o, false);
        if (mode() === 'data-flow') A().renderHardwareDock();
    }
    // The processor's own ≡ (app-dock.js _dockBuildProcCableSheetButton):
    // a class of its own, hw-dock-cablebtn-proc, so sheetButton() and the
    // box and card steps (hw-dock-cablebtn-data) never find it, and its
    // list (data-lrd-proc-sheet) carries every field key prefixed, so the
    // box sheet's [data-lrd-...="..."] selectors never match inside it.
    function procListButton() {
        var p = proc();
        return p ? $('#hardware-dock-body .hw-dock-cablebtn-proc[data-lrd-field="data-cable-sheet-' + p.id + '"]') : null;
    }
    function procList() { var p = proc(); return p ? $('[data-lrd-proc-sheet="' + p.id + '"]') : null; }
    // Every processor's list at once (1.7.0, app-dock.js
    // _setAllProcSheetsOpen): the tray header's ≡ beside Add. Closed here
    // by each processor's own key, the way each one's ≡ would close it.
    function closeAllProcLists() {
        var a = A();
        if (!a || typeof a._procSheetOwners !== 'function') return;
        a._procSheetOwners().forEach(function (o) { a._setDataCableSheetOpen(o, false); });
        if (mode() === 'data-flow') a.renderHardwareDock();
    }
    // The distro's ≡ (1.7.0, app-dock-cable-sheets.js
    // _dockBuildDistroList): one list of every cable on the distro.
    function distroList() { var d = distro(); return d ? $('[data-lrd-distro-list="' + d.id + '"]') : null; }
    function closeDistroList() {
        var d = distro(), a = A();
        if (!d || !a || typeof a._setDistroListOpen !== 'function') return;
        a._setDistroListOpen(d.id, false);
        if (mode() === 'power') a.renderHardwareDock();
    }
    function closeProcList() {
        var p = proc();
        if (!p || !A()._setDataCableSheetOpen) return;
        A()._setDataCableSheetOpen({ kind: 'proc', id: p.id }, false);
        if (mode() === 'data-flow') A().renderHardwareDock();
    }
    // The Strands window (app-strands.js) on the box's own cable.
    function strandsOpen() { var m = $('#strands-modal'); return !!m && m.style.display !== 'none' && !!A()._strands; }
    function closeStrandsWindow() {
        if (held('strands')) return;
        var a = A();
        if (a && typeof a.closeStrands === 'function') a.closeStrands();
    }
    function strandRow(n) {
        return $$('#strands-modal .strands-row').find(function (r) { return r.dataset.strands.split(',').indexOf(String(n)) >= 0; }) || null;
    }
    // The window up from the link's own button: skipped where the step
    // before left it up.
    function openStrandsWindow(t) {
        var b = box();
        if (!b) return Promise.reject(new Error('no breakout box on the processor'));
        var button = '[data-lrd-field="fiber-strands-' + b.id + '-p1"]';
        return (strandsOpen() ? Promise.resolve() : t.wait(function () { return $(button); }).then(function () {
            return t.click(button);
        }).then(function () { return t.wait(strandsOpen); }).then(function (up) {
            if (!up) throw new Error('the Strands window did not open');
        })).then(function () { return t.spot($('#strands-modal .strands-dialog')); })
            .then(function () { return t.pause(PACE.opened); });
    }
    // The box's Primary 1 link and its cable, or null.
    function boxLink() {
        var b = box(), a = A();
        var l = b && b.fiberLinks && b.fiberLinks.p1;
        var c = l && a.getFiberCable ? a.getFiberCable(l.cable) : null;
        // The link by the box's own port name - "OPT 1" on a CVT10.
        var title = a.fiberLinkTitle ? a.fiberLinkTitle('p1', b) : 'OPT 1';
        return c ? { link: l, cable: c, title: title } : null;
    }
    function boxStrandsText(bl) {
        var a = A();
        return _tList(bl.link.strands.map(function (n) { return a.fiberStrandName(n, bl.cable); }));
    }
    // ── the Fiber Plan tab (1.8.0, app-fiber-plan.js) ────────────────────
    // The tab listens for pointer events: pointerdown on its canvas (a
    // port's dot), pointermove and pointerup on the window. It reads what
    // lies under the pointer (document.elementFromPoint) and where on its
    // stage the pointer is.
    function fpState() { var a = A(); return a && a._fp ? a._fp : null; }
    function fpModal() { return $('#fp-modal-host .fp-modal'); }
    function fpOn() { var st = fpState(); return !!st && st.active && mode() === 'fiber-plan'; }
    // The tab drawn from the show as it stands: its pictures loaded, its
    // last drawing made from this very show, and no gesture, drag, window
    // or undo step under way.
    function fpReady() {
        var a = A(), st = fpState();
        if (!fpOn() || !st.manifest || !st.model || !st.layout || st.gesture || st.drag || fpModal()) return null;
        if ((a._historyWritesOut || 0) > 0) return null;
        try { if (st.sig !== a._fpSignature()) return null; } catch (e) { return null; }
        return $('#fp-stage .fp-proc') ? st : null;
    }
    function openFiberPlan() {
        var a = A();
        closePopover(); hideMenus(); fpCloseMenu();
        if (a && a._fpCloseModal) a._fpCloseModal();
        switchView('fiber-plan');
    }
    // Past the run of Fiber Plan steps: no window of the tab left up, and
    // the Data tab back, so nothing of the tab runs on into what comes
    // next (the person's own show, when the guide ends there).
    function leaveFiberPlan() {
        var a = A();
        if (a && a._fpCloseModal) a._fpCloseModal();
        if (mode() === 'fiber-plan') switchView('data-flow');
    }
    function fpCenter(target) {
        var el = typeof target === 'string' ? $(target) : target;
        var r = el ? el.getBoundingClientRect() : null;
        return r && (r.width || r.height) ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    }
    // The way from point to point round every other fiber's bubble: a drag
    // takes the ones it passes over. Where the bubbles stand depends on how
    // wide the plan's words are, so on the language.
    function fpRound(pts) {
        var rects = $$('#fp-stage .fp-bubble').map(function (el) { return el.getBoundingClientRect(); });
        var on = function (p, r, pad) { return p.x > r.left - pad && p.x < r.right + pad && p.y > r.top - pad && p.y < r.bottom + pad; };
        var over = function (a, b) {
            return rects.filter(function (r) {
                if (on(a, r, 0) || on(b, r, 0)) return false;
                for (var k = 1; k < 200; k++) {
                    if (on({ x: a.x + (b.x - a.x) * k / 200, y: a.y + (b.y - a.y) * k / 200 }, r, 5)) return true;
                }
                return false;
            });
        };
        var far = function (a, b) { return Math.hypot(a.x - b.x, a.y - b.y); };
        return pts.reduce(function (out, b) {
            var a = out[out.length - 1], hit = a ? over(a, b) : [];
            if (hit.length) {
                var ways = [{ x: a.x, y: b.y }, { x: b.x, y: a.y }];
                hit.forEach(function (r) {
                    [r.left - 14, r.right + 14].forEach(function (x) {
                        ways.push({ x: x, y: r.top - 14 }, { x: x, y: r.bottom + 14 });
                    });
                });
                ways = ways.filter(function (p) { return !over(a, p).length && !over(p, b).length; })
                    .sort(function (p, q) { return far(a, p) + far(p, b) - far(a, q) - far(q, b); });
                if (ways.length) out.push(ways[0]);
            }
            out.push(b);
            return out;
        }, []);
    }
    function fpDot(id) { return '#fp-stage [data-fp-dot="' + CSS.escape(id) + '"]'; }
    // The tab's points for `targets`, each inside the canvas: the whole
    // plan fitted in view first when one is not.
    function fpInView(targets) {
        var a = A();
        var c = $('#fp-canvas') ? $('#fp-canvas').getBoundingClientRect() : null;
        var read = function () {
            var pts = targets.map(fpCenter);
            var ok = c && pts.every(function (p) {
                return p && p.x > c.left + 4 && p.x < c.right - 4 && p.y > c.top + 4 && p.y < c.bottom - 4;
            });
            return ok ? pts : null;
        };
        var pts = read();
        if (!pts && a && a._fpFit) { a._fpFit(); pts = read(); }
        return pts;
    }
    // A way from one point to another that passes over no fiber: a drag
    // from an output that crosses a fiber's bubble picks that fiber up
    // (_fpTrackVia), so the hand goes round the column of bubbles, through
    // the gap nearest to where it is going.
    function fpRoute(from, to) {
        var lo = Math.min(from.x, to.x), hi = Math.max(from.x, to.x);
        var obs = $$('#fp-stage [data-fp-kind="cable"], #fp-stage [data-fp-dot^="cab:"]').map(function (el) {
            var r = el.getBoundingClientRect();
            return { l: r.left - 12, r: r.right + 12, t: r.top - 12, b: r.bottom + 12 };
        }).filter(function (o) { return o.r > lo && o.l < hi; });
        if (!obs.length) return [to];
        var left = Math.min.apply(null, obs.map(function (o) { return o.l; }));
        var right = Math.max.apply(null, obs.map(function (o) { return o.r; }));
        var c = $('#fp-canvas').getBoundingClientRect();
        var y = c.top + 8, bottom = c.bottom - 8, bands = [];
        obs.sort(function (p, q) { return p.t - q.t; }).forEach(function (o) {
            if (o.t > y) bands.push([y, o.t]);
            y = Math.max(y, o.b);
        });
        if (bottom > y) bands.push([y, bottom]);
        var best = null;
        bands.forEach(function (b) {
            if (b[1] - b[0] < 8) return;
            var yc = Math.max(b[0] + 4, Math.min(b[1] - 4, to.y));
            if (best == null || Math.abs(yc - to.y) < Math.abs(best - to.y)) best = yc;
        });
        if (best == null) return [to];
        return [{ x: left - 4, y: best }, { x: right + 4, y: best }, to];
    }
    // A drag on the tab from a port's dot along `path()` (read once the
    // dot is pressed), let go at its last point.
    function fpDrag(t, fromSel, path) {
        var start = fpCenter(fromSel);
        if (!start) return Promise.reject(new Error('the Fiber Plan has no ' + fromSel));
        var ev = function (x, y, held, button) {
            return { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y,
                     button: button, buttons: held, pointerId: 1, pointerType: 'mouse', isPrimary: true };
        };
        var move = function (x, y) { window.dispatchEvent(new PointerEvent('pointermove', ev(x, y, 1, -1))); };
        var pts = null;
        return t.hover(start, { badge: 'Drag' }).then(function () {
            // the dot as it is when the hand arrives
            var el = $(fromSel), p = fpCenter(el);
            if (!el || !p) throw new Error('the Fiber Plan has no ' + fromSel);
            press(true);
            el.dispatchEvent(new PointerEvent('pointerdown', ev(p.x, p.y, 1, 0)));
            pts = path();
            if (!pts || !pts.length) throw new Error('no way to drag from ' + fromSel);
            return t.pause(PACE.dragPress);
        }).then(function () {
            return pts.reduce(function (chain, pt) {
                return chain.then(function () {
                    keepClear(pt);
                    return animateTo(pt.x, pt.y, move, PACE.dragTravel);
                }).then(function () { move(pt.x, pt.y); });
            }, Promise.resolve());
        }).then(function () {
            return t.pause(PACE.dragHover);
        }).then(function () {
            var end = pts[pts.length - 1];
            window.dispatchEvent(new PointerEvent('pointerup', ev(end.x, end.y, 0, 0)));
            press(false);
            ripple(end.x, end.y);
            return t.pause(PACE.dragRest);
        });
    }
    // The tab's window up (a new one: not `was`), rung, and its main
    // button pressed.
    function fpAnswer(t, was) {
        return t.wait(function () { var m = fpModal(); return m && m !== was ? m : null; }, 8000).then(function (m) {
            if (!m) throw new Error('the Fiber Plan window did not open');
            return t.spot(m).then(function () { return t.pause(PACE.opened); }).then(function () {
                return t.click(m.querySelector('[data-fp-m="ok"]'));
            }).then(function () { return m; });
        });
    }
    // A plain press on the tab (a unit's arrow): it takes the pointer's own
    // events, not a click's.
    function fpPress(t, sel) {
        return t.hover(sel).then(function () {
            var el = $(sel), p = fpCenter(el);
            if (!el || !p) throw new Error('the Fiber Plan has no ' + sel);
            var at = { bubbles: true, cancelable: true, view: window, clientX: p.x, clientY: p.y, button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true };
            press(true);
            el.dispatchEvent(new PointerEvent('pointerdown', Object.assign({ buttons: 1 }, at)));
            window.dispatchEvent(new PointerEvent('pointerup', Object.assign({ buttons: 0 }, at)));
            ripple(p.x, p.y);
            press(false);
            return t.pause(PACE.rest);
        });
    }
    // A right-click on the tab: its own menu (_fpOpenUnpatchMenu), up when
    // the promise ends.
    function fpRightClick(t, sel) {
        return t.hover(sel, { badge: 'Right-click' }).then(function () {
            var el = $(sel), p = fpCenter(el);
            if (!el || !p) throw new Error('the Fiber Plan has no ' + sel);
            var at = { bubbles: true, cancelable: true, view: window, clientX: p.x, clientY: p.y, button: 2, pointerId: 1, pointerType: 'mouse', isPrimary: true };
            press(true);
            el.dispatchEvent(new PointerEvent('pointerdown', Object.assign({ buttons: 2 }, at)));
            window.dispatchEvent(new PointerEvent('pointerup', Object.assign({ buttons: 0 }, at)));
            // the port as it is drawn after the press
            ($(sel) || el).dispatchEvent(new MouseEvent('contextmenu', at));
            press(false);
            return t.wait(function () { return $('#fp-ctx'); }, 4000);
        }).then(function (m) {
            if (!m) throw new Error('the Fiber Plan menu did not open');
            return t.spot(m).then(function () { return t.pause(PACE.menuHold); });
        });
    }
    function fpCloseMenu() { var a = A(); if (a && a._fpCloseUnpatchMenu) a._fpCloseUnpatchMenu(); }
    // The bare backup input of the guide's breakout box, and the output
    // that feeds it, on the tab: {out, inId, key, inp, box}.
    function fpBackupLink() {
        var st = fpState(), b = box();
        var mb = st && st.model && b ? st.model.byBox.get(b.id) : null;
        var inp = mb ? mb.inputs.filter(function (i) { return i.backup && i.from; })[0] : null;
        return inp ? { out: inp.from.out.id, inId: b.id + ':' + inp.key, key: inp.key, inp: inp, box: mb } : null;
    }
    function fpLinkCable(boxId, key) {
        var a = A(), b = a.fiberBoxById ? a.fiberBoxById(boxId) : null;
        var l = b && b.fiberLinks && b.fiberLinks[key];
        return l && l.cable && a.getFiberCable ? a.getFiberCable(l.cable) : null;
    }
    // View > Show Paperwork's panel (app-paperwork.js).
    function paperworkOpen() { var m = $('#paperwork-modal'); return !!m && m.style.display !== 'none'; }
    function closePaperworkPanel() { var a = A(); if (paperworkOpen() && a && a.closePaperwork) a.closePaperwork(); }
    // The location the guide adds on the tab.
    var FP_LOCATION = 'Truss';
    function fpLocation() {
        var a = A();
        return (a && a.getBeaches ? a.getBeaches() : []).filter(function (b) { return b.name === FP_LOCATION; })[0] || null;
    }
    // ── a window shared from one step to the next ────────────────────────
    // A step's `window` names the windows it works in: a key, a list of
    // keys, or a function returning either (read live, so a key can carry
    // the id of the hardware the guide put in). 'export:<format>' is the
    // Export dialog on that format, 'prefs:<tab>' Preferences on that tab,
    // 'prefs' Preferences on whatever tab the steps take it to,
    // 'pull-sheet' the pull sheet editor, 'gear:<id>' the ⚙ popover of the
    // header whose data-hwpop is <id>, 'picker:<mode>' the panel library,
    // 'output' the Output to Display dialog, 'strands' a fiber cable's
    // Strands window.
    // On Next and Back, a window both steps name stays up (S.keep, which
    // every close below reads): the step left does not close it, the step
    // entered does not open it again, and a restore between the two
    // refills it in place (refreshHeld). Matt, 2026-11-04, What's New
    // steps 11 to 15: each step "collapses the window and then reopens the
    // exact same window". A step jumped to, replayed or run on its own
    // keeps nothing and sets its window up from scratch, as before.
    function windowsOf(step) {
        var w = step && step.window;
        if (typeof w === 'function') { try { w = w(); } catch (e) { w = null; } }
        if (!w) return [];
        return (Array.isArray(w) ? w : [w]).filter(function (k) { return typeof k === 'string' && !!k; });
    }
    // The windows both steps name, in the order the step left names them.
    function sharedWindows(from, to) {
        var b = windowsOf(to);
        return windowsOf(from).filter(function (k) { return b.indexOf(k) >= 0; });
    }
    // Whether a window of this kind ('export', 'prefs', 'gear:proc-1') is
    // held open through the step change under way.
    function held(kind) {
        var keep = S.keep;
        if (!keep || !keep.length) return false;
        return keep.some(function (k) { return k === kind || k.indexOf(kind + ':') === 0; });
    }
    function prefsOpen() { var m = $('#preferences-modal'); return !!m && m.style.display === 'block'; }
    // A held window after the show under it was restored (Back, or the
    // entry snapshot a What's New step starts from): its fields read the
    // restored show, the way they would on a fresh open, without the
    // window ever leaving the screen. Each refill is the app's own open,
    // run on a window already up: it sets display to what it already is.
    function refreshHeld() {
        var a = A();
        (S.keep || []).forEach(function (k) {
            try {
                if (k.indexOf('export:') === 0) {
                    if (exportOpen()) a.openExportModal(k.slice('export:'.length));
                } else if (k.indexOf('prefs:') === 0) {
                    if (prefsOpen()) { a.openPreferencesModal(); a.showPreferencesTab(k.slice('prefs:'.length)); }
                } else if (k === 'pull-sheet') {
                    if (pullSheetOpen() && a.renderPullSheetEditor) a.renderPullSheetEditor();
                } else if (k.indexOf('gear:') === 0) {
                    if (a._hwPopoverRefresh) a._hwPopoverRefresh(true);
                }
            } catch (e) { console.warn('QuickStart: a shared window was not refilled', e); }
        });
    }
    // The ⚙ popover of header `id` open, the gear pressed only when it is
    // not up already: on a step that shares it with the one before, the
    // popover is there and a press would toggle it shut.
    function openGear(t, id) {
        var a = A();
        if (a && a._hwPopover && a._hwPopover.id === id && popover()) return Promise.resolve(popover());
        return t.click('[data-hwpop="' + id + '"]').then(function () { return t.wait(popover); });
    }
    function exportOpen() { var m = $('#export-modal'); return !!m && m.style.display === 'block'; }
    function openExport() {
        var a = A();
        if (!a || typeof a.openExportModal !== 'function') return;
        if (!exportOpen() || ($('#export-format') && $('#export-format').value !== 'binder')) {
            a.openExportModal('binder');
        }
    }
    function closeExport() {
        if (held('export')) return;
        var m = $('#export-modal'); if (m) m.style.display = 'none';
    }
    // The screen chooser (app-presets.js openPresetPicker), closed with its
    // library search cleared so the next person to open it sees every panel.
    // AVG_ROW is the library row the average power step reads: a panel
    // whose sheet gives both a max and an average.
    var AVG_ROW = '#panel-catalog-list .panel-catalog-row[data-name="Black Pearl BP2V2"]';
    function pickerOpen() { var m = $('#preset-picker-modal'); return !!m && m.style.display === 'block'; }
    // The library up as Add Screen opens it (not File > New's chooser).
    function addPickerOpen() { var a = A(); return pickerOpen() && !!a && (a._pickerMode || 'add') === 'add'; }
    // Add Screen pressed, the library opened: skipped when the step
    // before left it up for this one (window 'picker:add').
    function openAddPicker(t) {
        if (addPickerOpen()) return Promise.resolve();
        return t.hover('#layers-list .canvas-add-btn').then(function (p) {
            press(true); ripple(p.x, p.y);
            return t.pause(200);
        }).then(function () {
            press(false);
            A().openPresetPicker();
        });
    }
    // The start page a launch opens on (app-start-page.js).
    function startPageUp() { var m = $('#start-page-modal'); return !!m && m.style.display === 'block'; }
    function closePicker() {
        var s = $('#panel-catalog-search'), a = A();
        if (s && s.value) { s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); }
        // Held for the next step: the search is cleared, the window stays.
        if (held('picker')) return;
        if (a && typeof a.closePresetPicker === 'function') a.closePresetPicker();
        else { var m = $('#preset-picker-modal'); if (m) m.style.display = 'none'; }
    }
    // The pull sheet editor (app-pull-sheet-editor.js), opened from the
    // Export dialog's Edit rows; closed here without the editor's own trip
    // back to the Export dialog.
    var PANEL_ROW = '#pull-sheet-board tr.pull-row[data-side="panel"]';
    function pullSheetOpen() { var m = $('#pull-sheet-modal'); return !!m && m.style.display === 'block'; }
    function closePullSheet() {
        if (held('pull-sheet')) return;
        var a = A(), m = $('#pull-sheet-modal');
        if (a) a._pullSheetReturnToExport = false;
        if (m) m.style.display = 'none';
    }
    // The Cable Labels window (app-cable-labels.js), closed here without the
    // window's own keeping of its choices.
    function labelsOpen() { var m = $('#cable-labels-modal'); return !!m && m.style.display === 'block'; }
    function closeLabels() {
        var a = A(), m = $('#cable-labels-modal');
        if (a) a._cableLabels = null;
        if (m) m.style.display = 'none';
    }
    // The Connect an assistant window (app-assistant-window.js).
    function assistantOpen() { var m = $('#assistant-modal'); return !!m && m.style.display === 'block'; }
    function closeAssistant() { var m = $('#assistant-modal'); if (m) m.style.display = 'none'; }
    function hideMenus() {
        // Leaving a guide takes every menu down at once (end). One up while
        // the world goes back is the person's own.
        if (S.exiting) return;
        $$('.menu-dropdown').forEach(function (m) { m.style.display = 'none'; });
        $$('#menu-bar .menu-item.active').forEach(function (i) { i.classList.remove('active'); });
    }
    function closePrefs() {
        if (held('prefs')) return;
        var m = $('#preferences-modal');
        if (m) m.style.display = 'none';
    }
    // The log viewer (Help > Show Logs, app-logs-recent.js) as a step's
    // window, 'logs'. The guide reads it on the viewer's first filters
    // (errors, warnings and info, every area, no search, not Raw); the
    // person's own filters, which the viewer keeps in localStorage, are
    // captured with the world and put back on exit (captureWorld).
    var LOG_VIEW_KEY = 'lrd_logs_viewer';   // app-logs-recent.js
    function logsOpen() { var m = $('#logs-modal'); return !!m && m.style.display === 'block'; }
    function closeLogs() {
        if (held('logs')) return;
        var a = A();
        if (logsOpen() && a && typeof a.closeLogsModal === 'function') a.closeLogsModal();
    }
    function guideLogView() {
        var a = A();
        if (!a || typeof a._logView !== 'function') return;
        var v = a._logView();
        v.levels = ['error', 'warn', 'info'];
        v.areas = [];
        v.q = '';
        v.raw = false;
        v.thisScreen = false;
        v.expanded = new Set();
        var s = $('#logs-search'); if (s) s.value = '';
        var only = $('#logs-this-screen'); if (only) only.checked = false;
        // The lines a last opening left in the viewer are not this one's:
        // a step waits for the rows the opening fetches, so its gesture
        // never lands before them and is never overwritten by them.
        var el = $('#logs-readable'); if (el) el.textContent = '';
        a._logEntriesShown = null;
    }
    // The viewer up on the guide's filters, opened only when it is not up
    // already (a step that shares it with the one before finds it as that
    // step left it).
    function openLogs() {
        var a = A();
        if (!a || logsOpen() || typeof a.openLogsModal !== 'function') return;
        guideLogView();
        a.openLogsModal();
    }
    function logRows() { return $$('#logs-readable .logs-row'); }
    function logEntries() { var a = A(); return (a && a._logEntriesShown) || []; }
    // A line the search for "guide" keeps: the server matches the word
    // anywhere in the line as written (routes_logs.py _content_filter).
    function logHasGuide(e) {
        try { return JSON.stringify(e).toLowerCase().indexOf('guide') >= 0; } catch (err) { return false; }
    }
    // The details a row opened to, found by the row's key (the rows are
    // built again on every fetch), or null.
    function logDetails(key) {
        var row = logRows().find(function (r) { return r.dataset.key === key; });
        return row ? row.querySelector('.logs-row-details') : null;
    }
    // The person's filters back, in localStorage and in the viewer's own
    // state object, changed in place: the viewer's chips, search and boxes
    // were wired to that object when it first opened (app-logs-recent.js
    // _wireLogViewFilters), so a new one would leave them writing to the
    // old one and a later search would never reach the server.
    function restoreLogView(v) {
        var a = A();
        lsPut(LOG_VIEW_KEY, v);
        var st = a && a._logViewState;
        if (!st) return;
        var saved = null;
        try { saved = JSON.parse(v || 'null'); } catch (e) { saved = null; }
        st.levels = saved && Array.isArray(saved.levels) ? saved.levels.slice() : ['error', 'warn', 'info'];
        st.areas = saved && Array.isArray(saved.areas) ? saved.areas.slice() : [];
        st.raw = !!(saved && saved.raw);
        st.q = saved && typeof saved.q === 'string' ? saved.q : '';
        st.thisScreen = false;
        st.expanded = new Set();
        var s = $('#logs-search'); if (s) s.value = st.q;
    }
    // Preferences on `tab`, opened only when it is not up on that tab
    // already: on a step that shares it with the one before (S.keep), the
    // window stays exactly as the earlier step left it.
    function openPrefsTab(tab) {
        var a = A();
        if (!a) return;
        if (held('prefs:' + tab) && prefsOpen() && a._prefsTab === tab) return;
        a.openPreferencesModal();
        a.showPreferencesTab(tab);
    }
    function closeFlag() {
        var a = A();
        if (!a || !a._dockFlagOpen) return;
        a._dockFlagOpen = false;
        if (typeof a._renderDockFlag === 'function') a._renderDockFlag(mode() || '');
        if (typeof a.settleLayout === 'function') a.settleLayout();
    }
    function closePopover() {
        var a = A();
        if (!a || !a._hwPopoverClose) return;
        if (a._hwPopover && held('gear:' + a._hwPopover.id)) return;
        a._hwPopoverClose();
    }
    function dockDropPoint() {
        // Anywhere inside the tray is the release (app-dock.js _dockHitTest
        // tests the tray's rectangle, not the element): the header bar's
        // middle is a spot no chip ever occupies. `again` re-measures it at
        // release time - revealing the chip may have grown the tray.
        var dock = $('#hardware-dock');
        var r = dock.getBoundingClientRect();
        var head = $('#hw-dock-head') || dock;
        var hr = head.getBoundingClientRect();
        return { x: r.left + r.width * 0.5, y: hr.top + Math.min(14, hr.height / 2), again: dockDropPoint };
    }

    // ── the tray, normalized for the demo ────────────────────────────────
    // The person's tray is theirs: folded to nothing, dragged to any
    // height, every unit and strip folded as they left it (Matt, 2026-09-15,
    // testing on his own machine with the tray folded and a multi strip
    // minimized: the chip the step dragged had no size, and the drag began
    // from the wrong element). The tour records that state, sets the tray
    // up for the demo - open, at a working height, every section unfolded -
    // and puts it all back on exit. Mid-tour, every gesture on a tray
    // element goes through revealInTray first, so a fold the person makes
    // while watching cannot send the hand to the wrong place either.
    var DOCK_COLLAPSE_KEY = 'ledRasterSidebarCollapsed_dock';   // app-core.js initSidebarToggles
    var DOCK_HEIGHT_KEY = 'lrd_dock_h';                          // theme.js PANELS 'dock'
    var DOCK_FOLD_PREFIX = 'ledRasterPanelCollapsed_hwdock-';   // app-core.js _setSectionCollapsed
    var DOCK_MIN = 100, DOCK_FLOOR = 120;                        // theme.js's clamp for the dock
    // The tray height the demo works at: a distro's header, LEGS and
    // OUTPUTS rows, a multi strip's header and its two rows of chips, with
    // the strip in view without a scroll.
    var TOUR_DOCK_H = 250;
    function dock() { return $('#hardware-dock'); }
    function dockCollapsed() { var d = dock(); return !!d && d.classList.contains('collapsed'); }
    function dockHeightNow() {
        return parseInt(getComputedStyle(document.documentElement).getPropertyValue('--lrd-dock-h'), 10) || 172;
    }
    function dockCeiling() {
        var d = dock(), col = d && d.parentElement;
        var h = col ? col.clientHeight : 0;
        if (!(h > 0)) h = window.innerHeight || 0;
        return Math.max(DOCK_MIN, Math.round(h - DOCK_FLOOR));
    }
    // A drag-resize's move (theme.js startDrag): the size onto the CSS var
    // under .lrd-resizing so no transition runs, then the canvas re-measured
    // at once. Nothing written to localStorage - the person's saved height
    // stays theirs.
    function setDockHeight(px) {
        var a = A(), app = $('#app'), d = dock();
        var v = Math.max(DOCK_MIN, Math.min(dockCeiling(), Math.round(px)));
        if (app) app.classList.add('lrd-resizing');
        document.documentElement.style.setProperty('--lrd-dock-h', v + 'px');
        if (d) void d.offsetHeight;   // the new height is in layout now
        if (app) app.classList.remove('lrd-resizing');
        if (a && a.remeasureCanvas) a.remeasureCanvas();
        if (a && a.settleLayout) a.settleLayout();
    }
    // The tray's own toggle (app-core.js initSidebarToggles owns the class,
    // the body class and the settle), instant: the height transition is
    // suppressed while it flips so the canvas can be re-measured now.
    function setDockCollapsed(v) {
        var a = A(), app = $('#app'), d = dock();
        if (dockCollapsed() === !!v) return;
        var btn = $('#hardware-dock-toggle');
        if (!btn) return;
        if (app) app.classList.add('lrd-resizing');
        btn.click();
        if (d) void d.offsetHeight;
        if (app) app.classList.remove('lrd-resizing');
        if (a && a.remeasureCanvas) a.remeasureCanvas();
    }
    // The node a gesture aims at, alive: the app restates a panel whenever
    // its model moves - the tray rebuilds on the page's own late
    // layer_updated echo, between any two of a step's moves - and the node
    // found before is then a detached copy. Its successor is found by the
    // stable key the app itself restores focus by: a chip's data-hwdock, a
    // field's data-lrd-field, else its id.
    function live(el) {
        if (!el || el.isConnected || !el.dataset) return el;
        var key = el.dataset.hwdock ? '[data-hwdock="' + CSS.escape(el.dataset.hwdock) + '"]'
            : (el.dataset.lrdField ? '[data-lrd-field="' + CSS.escape(el.dataset.lrdField) + '"]'
                : (el.id ? '#' + CSS.escape(el.id) : null));
        return (key && $(key)) || el;
    }
    function trayName(el) {
        if (!el) return 'nothing';
        if (el.dataset && el.dataset.hwdock) return el.dataset.hwdock;
        if (el.dataset && el.dataset.lrdField) return el.dataset.lrdField;
        if (el.id) return '#' + el.id;
        var c = String(el.className || '').split(' ')[0];
        return c ? '.' + c : el.tagName.toLowerCase();
    }
    // Before any gesture on a tray element: the tray open, tall enough,
    // every folded section above the element unfolded (the app's own fold
    // machinery, so the state it persists follows), the element scrolled
    // into the tray's view, then measured - and an element that still has
    // no size or lies outside the tray is a thrown Error naming it, never
    // a gesture aimed at whatever sized ancestor was nearest.
    function revealInTray(el) {
        var a = A(), d = dock();
        if (!a || !d || !el || !d.contains(el)) return Promise.resolve(el);
        var name = trayName(el);
        if (dockCollapsed()) setDockCollapsed(false);
        if (dockHeightNow() < TOUR_DOCK_H) setDockHeight(TOUR_DOCK_H);
        return sleep(0).then(function () {
            // A rebuild between the query and now (the flip settles the
            // layout, or a late echo restates the tray) replaces every node
            // in the tray; the element's stable key finds its successor.
            el = live(el);
            if (!el || !el.isConnected) throw new Error(name + ' is not in the tray');
            if (typeof a._dockRevealSections === 'function') a._dockRevealSections(el);
            var r = el.getBoundingClientRect();
            if (r.width === 0 && r.height === 0) {
                // A field inside a closed chip: the editor opens for it.
                var tile = el.closest('.lrd-tile');
                if (tile && !tile.classList.contains('lrd-tile-open') && el.closest('.lrd-tile-body')
                        && typeof a._setTileOpen === 'function') {
                    a._setTileOpen(tile, true);
                }
            }
            intoView(el);
            r = el.getBoundingClientRect();
            if (r.width === 0 && r.height === 0) throw new Error(name + ' has no size in the tray');
            var dr = d.getBoundingClientRect();
            var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
            if (cx < dr.left || cx > dr.right || cy < dr.top || cy > dr.bottom) {
                throw new Error(name + ' is outside the tray');
            }
            return el;
        });
    }
    function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function lsPut(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} }
    // The person's tray: open or folded, its height (live and saved), and
    // every unit's, box's, distro's and strip's fold.
    function captureTray() {
        return {
            collapsed: dockCollapsed(),
            collapsedSaved: lsGet(DOCK_COLLAPSE_KEY),
            height: dockHeightNow(),
            heightSaved: lsGet(DOCK_HEIGHT_KEY),
            folds: lsKeys(DOCK_FOLD_PREFIX)
        };
    }
    // The demo's tray: open, at the working height, no fold remembered for
    // any unit - the units the tour mints come up open, whatever the person
    // had folded under the same ids on their own show.
    function seedTray() {
        lsKeys(DOCK_FOLD_PREFIX).forEach(function (e) { lsPut(e.k, null); });
        if (dockCollapsed()) setDockCollapsed(false);
        if (dockHeightNow() < TOUR_DOCK_H) setDockHeight(TOUR_DOCK_H);
    }
    function restoreTray(t) {
        var a = A();
        if (!t) return;
        lsKeys(DOCK_FOLD_PREFIX).forEach(function (e) { lsPut(e.k, null); });
        (t.folds || []).forEach(function (e) { lsPut(e.k, e.v); });
        if (t.height) setDockHeight(t.height);
        lsPut(DOCK_HEIGHT_KEY, t.heightSaved);
        setDockCollapsed(!!t.collapsed);
        lsPut(DOCK_COLLAPSE_KEY, t.collapsedSaved);
        // The folds re-apply on the next build (app-core.js
        // _wireSectionCollapse reads them back).
        try { if (a && a.renderHardwareDock) a.renderHardwareDock(); } catch (e) {}
    }

    // ── the side panels, normalized for the demo ─────────────────────────
    // The same rule as the tray, for the two sidebars and the sections in
    // them (a friend of Matt's, 2026-09-16, Firefox on Windows: Screen Info
    // folded and the right panel folded away - step 3 reported
    // "#cabinet-width has no size" and the callout sat in the middle of
    // the window, because the field was display:none under its fold and
    // the callout's home in the right sidebar was not there). The tour
    // records both panels' state and every section fold, opens what a step
    // is about to use - the panel a target lives in, every fold that hides
    // it - through the app's own toggles, keeps the right sidebar open so
    // the callout's spot exists, and puts it all back on exit.
    var SIDE_COLLAPSE_KEYS = {                                  // app-core.js initSidebarToggles
        left: 'ledRasterSidebarCollapsed_left', right: 'ledRasterSidebarCollapsed_right'
    };
    var PANEL_FOLD_PREFIX = 'ledRasterPanelCollapsed_';        // app-core.js _setSectionCollapsed
    function sidebar(side) { return $('#' + side + '-sidebar'); }
    function sidebarCollapsed(side) { var s = sidebar(side); return !!s && s.classList.contains('collapsed'); }
    // The panel's own toggle (app-core.js owns the class, the body class
    // and the settle), instant: the width transition is suppressed while
    // it flips so the canvas can be re-measured now - setDockCollapsed
    // turned on its side.
    function setSidebarCollapsed(side, v) {
        var a = A(), app = $('#app'), s = sidebar(side);
        if (!s || sidebarCollapsed(side) === !!v) return;
        var btn = $('#' + side + '-sidebar-toggle');
        if (!btn) return;
        if (app) app.classList.add('lrd-resizing');
        btn.click();
        void s.offsetWidth;
        if (app) app.classList.remove('lrd-resizing');
        if (a && a.remeasureCanvas) a.remeasureCanvas();
        S.home = null;   // the sidebar's room changed; measure the spot again
    }
    function sideOf(el) {
        if (!el) return null;
        var l = sidebar('left'), r = sidebar('right');
        if (l && l.contains(el)) return 'left';
        if (r && r.contains(el)) return 'right';
        return null;
    }
    // Every fold above `el` that hides it, undone through the app's own
    // fold machinery (so the state it persists follows and the restore on
    // exit can put the person's fold back). Only a fold that hides the
    // element: a control on a folded section's header is visible folded.
    function unfoldAbove(el) {
        var a = A();
        for (var n = el && el.parentElement; n; n = n.parentElement) {
            if (!n.classList || !n.classList.contains('lrd-sec-collapsed')) continue;
            if (a && typeof a._sectionFoldHides === 'function' && !a._sectionFoldHides(n, el)) continue;
            if (a && typeof a._setSectionCollapsed === 'function') a._setSectionCollapsed(n, false);
            else n.classList.remove('lrd-sec-collapsed');
        }
    }
    // `el` scrolled into sight in every panel it stands in. The browser
    // calls an element in sight once it is inside the panel's edges, and a
    // header that stays put as the panel scrolls (the Settings title bar)
    // lies over the top of that: a control scrolled up to the edge stood
    // under it, and the ring and the cursor sat on the header. So the panel
    // then goes back far enough to clear the header.
    var CLEAR_OF_HEAD = 8;
    function intoView(el) {
        try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { return; }
        for (var p = el.parentElement; p; p = p.parentElement) {
            if (p.scrollHeight <= p.clientHeight || !p.scrollTop) continue;
            for (var h = p.firstElementChild; h; h = h.nextElementSibling) {
                if (h.contains(el) || getComputedStyle(h).position !== 'sticky') continue;
                var hr = h.getBoundingClientRect(), r = el.getBoundingClientRect();
                if (r.top < hr.bottom + CLEAR_OF_HEAD && r.bottom > hr.top) p.scrollTop -= hr.bottom + CLEAR_OF_HEAD - r.top;
            }
        }
    }
    // Before any gesture on, or ring around, an element in a sidebar: the
    // sidebar open, every fold that hides the element undone, the element
    // scrolled into its panel's view. Synchronous - both toggles are.
    function revealInSidebar(el) {
        var side = sideOf(el);
        if (!side) return false;
        if (sidebarCollapsed(side)) setSidebarCollapsed(side, false);
        unfoldAbove(el);
        intoView(el);
        return true;
    }
    // Everything a step shows: its target, every control it rings, every
    // control its act will visit (`avoid`). Revealed as the step opens, so
    // the ring measures the control where it is and the callout's spot is
    // measured against a panel that is there.
    function revealStep(step) {
        if (!step || step.center) return;
        [step.target].concat(step.ring || [], step.avoid || []).forEach(function (q) {
            if (typeof q === 'function') { try { q = q(); } catch (e) { q = null; } }
            var el = null;
            try { el = typeof q === 'string' ? $(q) : (q && q.nodeType === 1 ? q : null); } catch (e) {}
            if (el) revealInSidebar(el);
        });
    }
    // The callout's home is in the right sidebar; a tour with that sidebar
    // folded away would have the callout in the middle of the window.
    function ensureCalloutHome() {
        if (sidebarCollapsed('right')) setSidebarCollapsed('right', false);
    }
    function sidebarFoldKeys() {
        return lsKeys(PANEL_FOLD_PREFIX).filter(function (e) { return e.k.indexOf(DOCK_FOLD_PREFIX) !== 0; });
    }
    // The person's panels: each sidebar open or folded (live and saved),
    // and every section fold in either sidebar (live, and every saved key
    // outside the tray's - the tray is captureTray's).
    function capturePanels() {
        return {
            left: sidebarCollapsed('left'), leftSaved: lsGet(SIDE_COLLAPSE_KEYS.left),
            right: sidebarCollapsed('right'), rightSaved: lsGet(SIDE_COLLAPSE_KEYS.right),
            folded: $$('#left-sidebar .lrd-sec-collapsed, #right-sidebar .lrd-sec-collapsed')
                .map(function (n) { return n.dataset.lrdSecId; }).filter(Boolean),
            folds: sidebarFoldKeys()
        };
    }
    // The demo's panels: the right sidebar open with its sections unfolded
    // (the callout's spot is measured off the Screens list), the left one
    // opened as steps reach into it.
    function seedPanels() {
        ensureCalloutHome();
        $$('#right-sidebar .lrd-sec-collapsed').forEach(function (n) {
            var a = A();
            if (a && typeof a._setSectionCollapsed === 'function') a._setSectionCollapsed(n, false);
        });
    }
    // The panels where the guides expect them: a guide's steps point at the
    // default places (Screens down the right, the tray under the canvas), so
    // a person's own arrangement is set aside for the guide - not saved over,
    // the screen's saved arrangement stays as it was - and given back at the
    // end, or on the next launch if the guide never ended.
    function seedLayout() {
        var L = window.LRD_LAYOUT;
        if (L && !L.isDefault()) L.reset({ save: false });
    }
    function restoreLayout(rings) {
        var L = window.LRD_LAYOUT;
        if (L && Array.isArray(rings)) L.apply(rings);
    }
    function restorePanels(p) {
        var a = A();
        if (!p) return;
        var folded = {};
        (p.folded || []).forEach(function (id) { folded[id] = 1; });
        $$('#left-sidebar [data-lrd-sec-id], #right-sidebar [data-lrd-sec-id]').forEach(function (n) {
            var want = !!folded[n.dataset.lrdSecId];
            if (n.classList.contains('lrd-sec-collapsed') === want) return;
            if (a && typeof a._setSectionCollapsed === 'function') a._setSectionCollapsed(n, want);
            else n.classList.toggle('lrd-sec-collapsed', want);
        });
        // The saved keys exactly as they were: the fold machinery wrote its
        // own on the way, and a key that was absent goes back to absent.
        sidebarFoldKeys().forEach(function (e) { lsPut(e.k, null); });
        (p.folds || []).forEach(function (e) { lsPut(e.k, e.v); });
        setSidebarCollapsed('left', !!p.left);
        lsPut(SIDE_COLLAPSE_KEYS.left, p.leftSaved);
        setSidebarCollapsed('right', !!p.right);
        lsPut(SIDE_COLLAPSE_KEYS.right, p.rightSaved);
    }

    // ── the canvas: every drop lands on what is visible ──────────────────
    // The canvas's backing store follows #canvas-wrapper (canvas.js
    // setupCanvas), and only on a resize or a staged settle: a frame set
    // while the wrapper was taller (the tray hidden in Pixel Map, or
    // folded) centers the wall on a height the wrapper no longer has, and
    // the bottom rows end up under the tray - where a release reads as a
    // clear (app-dock.js _dockHitTest tests the tray's rectangle first).
    // Matt, 2026-09-15: "the first part of this step is to clear the
    // circuit" - the multi drop, on a shorter window with a taller tray.
    function canvasWrapper() { return $('#canvas-wrapper'); }
    function canvasFresh() {
        var r = R(), w = canvasWrapper();
        if (!r || !w || typeof r.setupCanvas !== 'function') return;
        if (r.canvas.width !== w.clientWidth || r.canvas.height !== w.clientHeight) r.setupCanvas();
    }
    function insideCanvas(p, margin) {
        var w = canvasWrapper() || (R() && R().canvas);
        if (!w || !p) return false;
        var rc = w.getBoundingClientRect();
        return p.x >= rc.left + margin && p.x <= rc.right - margin
            && p.y >= rc.top + margin && p.y <= rc.bottom - margin;
    }
    function describeEl(el) {
        if (!el) return 'nothing';
        return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '')
            + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/)[0] : '');
    }
    // A canvas point a gesture is about to use: inside the visible
    // wrapper, clear of the tray's tab and its resize strip, and the
    // canvas itself under it (the overlay passes through during an act).
    function guardCanvasPoint(p) {
        if (!p || typeof p.worldX !== 'number') return p;
        if (!insideCanvas(p, 24)) {
            throw new Error('the cabinet at ' + Math.round(p.x) + ',' + Math.round(p.y) + ' is off the visible canvas');
        }
        var hit = document.elementFromPoint(p.x, p.y);
        var cv = R() && R().canvas;
        if (hit !== cv) throw new Error('the canvas is covered at ' + Math.round(p.x) + ',' + Math.round(p.y) + ' by ' + describeEl(hit));
        return p;
    }
    function snapshot() {
        var a = A();
        return JSON.parse(JSON.stringify(a.project, a._snapshotReplacer));
    }

    // ── styles ───────────────────────────────────────────────────────────
    function injectStyles() {
        if (document.getElementById('qs-styles')) return;
        var css = ''
            + '#qs-catch{position:fixed;inset:0;z-index:2000000;}'
            + '#qs-spot{position:fixed;z-index:2000001;border-radius:8px;pointer-events:none;'
            + 'box-shadow:0 0 0 3px #e22330,0 0 0 9999px rgba(10,10,12,.62);transition:all .22s cubic-bezier(.4,0,.2,1);}'
            + '#qs-spot.qs-spot-none{box-shadow:0 0 0 0 transparent,0 0 0 9999px rgba(10,10,12,.62);}'
            + '#qs-cursor{position:fixed;left:0;top:0;z-index:2000002;pointer-events:none;width:22px;height:22px;'
            + 'transition:opacity .18s;opacity:0;filter:drop-shadow(0 2px 3px rgba(0,0,0,.6));}'
            + '#qs-cursor.qs-show{opacity:1;}'
            + '#qs-cursor svg{display:block;width:22px;height:22px;overflow:visible;}'
            + '#qs-cursor .qs-dot{position:absolute;left:-3px;top:-3px;width:8px;height:8px;border-radius:50%;'
            + 'background:#e22330;box-shadow:0 0 6px #e22330;display:none;}'
            + '#qs-cursor.qs-press .qs-dot{display:block;}'
            + '#qs-cursor .qs-badge{position:absolute;left:24px;top:20px;white-space:nowrap;display:none;'
            + 'font:600 11px -apple-system,"Segoe UI",system-ui,sans-serif;color:#111;background:#f4f4f4;'
            + 'border:1px solid #888;border-bottom-width:3px;border-radius:5px;padding:2px 7px;box-shadow:0 2px 6px rgba(0,0,0,.5);}'
            + '#qs-cursor .qs-badge.qs-on{display:inline-block;}'
            + '.qs-ripple{position:fixed;z-index:2000002;pointer-events:none;width:28px;height:28px;margin:-14px 0 0 -14px;'
            + 'border-radius:50%;border:2px solid #e22330;background:rgba(226,35,48,.25);animation:qs-rip .45s ease-out forwards;}'
            + '@keyframes qs-rip{from{transform:scale(.4);opacity:1;}to{transform:scale(1.6);opacity:0;}}'
            + '#qs-callout{position:fixed;z-index:2000003;width:334px;max-width:calc(100vw - 32px);background:#2e2e2e;'
            + 'color:#f0f0f0;border:1px solid #3a3a3a;border-top:3px solid #e22330;border-radius:12px;'
            + 'box-shadow:0 14px 44px rgba(0,0,0,.55);font-family:-apple-system,"Segoe UI",system-ui,sans-serif;'
            + 'padding:16px 18px 13px;transition:left .22s cubic-bezier(.4,0,.2,1),top .22s cubic-bezier(.4,0,.2,1);}'
            + '#qs-callout h3{margin:0 0 7px;font-size:16px;font-weight:700;color:#fff;}'
            + '#qs-callout p{margin:0;font-size:13.5px;line-height:1.46;color:#d6d6d6;}'
            + '#qs-callout p b{color:#fff;font-weight:600;}'
            + '#qs-callout .qs-result{margin:9px 0 0;font-size:12.5px;line-height:1.4;color:#5fd08a;min-height:0;}'
            + '#qs-callout .qs-result:empty{display:none;}'
            + '#qs-callout .qs-result.qs-result-fail{color:#f06a6a;}'
            + '#qs-callout .qs-result.qs-result-wait{color:#b6b6b6;}'
            + '#qs-callout .qs-prog{margin:13px 0 11px;font-size:11px;color:#9a9a9a;letter-spacing:.02em;display:flex;align-items:center;gap:10px;flex-wrap:wrap;white-space:nowrap;}'
            + '#qs-callout .qs-hint{color:#777;}'
            + '#qs-callout .qs-jump{margin-left:auto;display:flex;align-items:center;gap:5px;color:#9a9a9a;}'
            + '#qs-callout .qs-jump input{width:46px;background:#1f1f1f;color:#f0f0f0;border:1px solid #4a4a4a;border-radius:5px;'
            + 'padding:2px 5px;font:600 11.5px -apple-system,"Segoe UI",sans-serif;text-align:center;}'
            + '#qs-callout .qs-jump input:focus{outline:none;border-color:#e22330;}'
            // The Go-to shade: the window is covered while the steps between
            // here and the target are applied, so nothing of the run is seen
            // - the person asked to land on step N with the show as step N
            // finds it, not to watch a speed run. pointer-events:none keeps
            // it out of every elementFromPoint the gestures rely on.
            + '#qs-fast{display:none;position:fixed;inset:0;z-index:2000004;pointer-events:none;'
            + 'background:rgba(14,14,14,.86);color:#fff;font:600 15px -apple-system,"Segoe UI",system-ui,sans-serif;'
            + 'align-items:center;justify-content:center;flex-direction:column;gap:10px;}'
            + '#qs-fast .qs-fast-sub{font-size:12px;font-weight:500;color:#9a9a9a;}'
            + '#qs-fast .qs-fast-bar{width:260px;height:4px;background:#333;border-radius:2px;overflow:hidden;}'
            + '#qs-fast .qs-fast-bar i{display:block;height:100%;background:#e22330;width:0;}'
            + 'body.qs-jumping #qs-callout,body.qs-jumping #qs-spot,body.qs-jumping #qs-cursor{visibility:hidden;}'
            + '#qs-callout .qs-cta{display:block;width:100%;margin:0 0 9px;background:#3c3c3c;color:#fff;'
            + 'border:1px solid #555;border-radius:7px;padding:8px;font:600 12.5px inherit;cursor:pointer;}'
            + '#qs-callout .qs-cta:hover{background:#474747;}'
            + '#qs-callout .qs-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 10px;}'
            + '#qs-callout .qs-btns{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;margin-left:auto;}'
            + '#qs-callout button{font:600 12.5px -apple-system,"Segoe UI",sans-serif;border-radius:7px;padding:7px 11px;cursor:pointer;border:1px solid #4a4a4a;}'
            + '#qs-callout .qs-skip{background:transparent;color:#9a9a9a;border-color:transparent;padding:7px 6px;}'
            + '#qs-callout .qs-skip:hover{color:#e0e0e0;}'
            + '#qs-callout .qs-back,#qs-callout .qs-replay{background:#3c3c3c;color:#e0e0e0;}'
            + '#qs-callout .qs-replay{padding:7px 9px;}'
            + '#qs-callout .qs-next{background:#e22330;color:#fff;border-color:#8f1218;}'
            + '#qs-callout .qs-next:hover{background:#ef3340;}'
            + '#qs-callout[data-qs-state="running"] .qs-next,#qs-callout[data-qs-state="running"] .qs-back,'
            + '#qs-callout[data-qs-state="running"] .qs-replay,#qs-callout[data-qs-moving] .qs-next,'
            + '#qs-callout[data-qs-moving] .qs-back,#qs-callout[data-qs-moving] .qs-replay{opacity:.45;cursor:progress;}'
            + '#qs-callout .qs-arrow{position:absolute;width:14px;height:14px;background:#2e2e2e;border:1px solid #3a3a3a;transform:rotate(45deg);}'
            + '.qs-pass{pointer-events:none !important;}';
        var s = document.createElement('style');
        s.id = 'qs-styles';
        s.textContent = css;
        document.head.appendChild(s);
    }

    // ── the overlay, the spotlight, the callout, the ghost cursor ────────
    var els = null;
    var cur = { x: 0, y: 0, shown: false };

    function build() {
        injectStyles();
        var c = document.createElement('div'); c.id = 'qs-catch';
        var spot = document.createElement('div'); spot.id = 'qs-spot';
        var call = document.createElement('div'); call.id = 'qs-callout';
        var cursor = document.createElement('div'); cursor.id = 'qs-cursor';
        cursor.innerHTML =
            '<svg viewBox="0 0 22 22" aria-hidden="true">'
            + '<path d="M2 1.5 L2 17.5 L6.3 13.6 L9.4 20.6 L12.6 19.2 L9.6 12.4 L15.2 12.4 Z" '
            + 'fill="#ffffff" stroke="#1a1a1a" stroke-width="1.4" stroke-linejoin="round"/></svg>'
            + '<span class="qs-dot"></span><span class="qs-badge"></span>';
        document.body.appendChild(c);
        document.body.appendChild(spot);
        document.body.appendChild(cursor);
        document.body.appendChild(call);
        c.addEventListener('click', function (e) { e.stopPropagation(); });
        // A press on the callout (Next, Back, the Go to box) is the
        // guide's, never the app's click-away: the gear popover closes on
        // any document mousedown outside it, and Next would shut the
        // popover the next step shares.
        ['mousedown', 'pointerdown', 'touchstart'].forEach(function (type) {
            call.addEventListener(type, function (e) { e.stopPropagation(); });
        });
        var fast = document.createElement('div'); fast.id = 'qs-fast';
        document.body.appendChild(fast);
        els = { catch: c, spot: spot, callout: call, cursor: cursor, fast: fast };
        cur.x = window.innerWidth / 2; cur.y = window.innerHeight / 2;
        setCursor(cur.x, cur.y);
        window.addEventListener('resize', reposition);
        document.addEventListener('keydown', onKey, true);
    }


    function setCursor(x, y) {
        cur.x = x; cur.y = y;
        if (els) els.cursor.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
    }
    function showCursor() { if (S.fast) return; if (els) els.cursor.classList.add('qs-show'); cur.shown = true; }
    function hideCursor() { if (els) els.cursor.classList.remove('qs-show'); cur.shown = false; badge(''); press(false); }
    // (the others are keys)
    var BADGES = [_tk('Drag'), _tk('Right-click'), _tk('Double-click'), _tk('Wheel')];
    function badge(text) {
        if (!els) return;
        var b = els.cursor.querySelector('.qs-badge');
        b.textContent = BADGES.indexOf(text) >= 0 ? _t(text) : _tKeys(text || '');
        b.classList.toggle('qs-on', !!text);
    }
    function press(on) { if (els) els.cursor.classList.toggle('qs-press', !!on); }
    function ripple(x, y) {
        var r = document.createElement('div');
        r.className = 'qs-ripple';
        r.style.left = x + 'px'; r.style.top = y + 'px';
        document.body.appendChild(r);
        setTimeout(function () { r.remove(); }, 480);
    }
    // Eased travel at PACE.travel px/s (or `pxPerSec`), never shorter than
    // PACE.travelMin, resolved on arrival; `onFrame` sees every
    // intermediate point (a drag dispatches its mousemoves from it).
    function animateTo(x, y, onFrame, pxPerSec) {
        return new Promise(function (resolve) {
            var x0 = cur.x, y0 = cur.y;
            var dist = Math.hypot(x - x0, y - y0);
            var dur = ms(Math.max(PACE.travelMin, dist / (pxPerSec || PACE.travel) * 1000));
            var t0 = performance.now();
            function frame(now) {
                var k = dur <= 0 ? 1 : Math.min(1, (now - t0) / dur);
                var e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
                var px = x0 + (x - x0) * e, py = y0 + (y - y0) * e;
                setCursor(px, py);
                if (onFrame) { try { onFrame(px, py); } catch (err) { /* keep traveling */ } }
                if (k < 1) requestAnimationFrame(frame);
                else resolve();
            }
            requestAnimationFrame(frame);
        });
    }

    // While an act runs, nothing of the tour's may sit under a hit-test:
    // document.elementFromPoint (the tray's drop hit-test, the sweeps, every
    // context-menu builder) would otherwise return the overlay.
    function passthrough(on) {
        if (!els) return;
        [els.catch, els.spot, els.cursor, els.callout].forEach(function (el) {
            el.classList.toggle('qs-pass', !!on);
        });
    }

    // ── the input shield ─────────────────────────────────────────────────
    // While a step runs (its act, the wait on the app, its check) the
    // person's own mouse and keys never reach the app. The overlay passes
    // through during an act, so without this a hand resting on the mouse
    // moved the tray's drag (it follows every document mousemove) off its
    // target, and a second click on Next fell through the callout and shut
    // the popover or dialog the act had opened (1.6.0 QA: a dozen drag
    // steps and a dozen popover steps). Only real input is swallowed: the
    // guide's own gestures are dispatched events (isTrusted false) and go
    // through. Back, Next and the replay button do nothing while a step
    // runs; Skip and Escape end the guide once the step settles.
    // Registered on the window, capturing, when this file loads - before
    // the app's own window listeners - so nothing of the app's sees the
    // event first.
    var SHIELD_EVENTS = [
        'pointerdown', 'pointerup', 'pointermove', 'pointerover', 'pointerout',
        'pointerenter', 'pointerleave', 'pointercancel',
        'mousedown', 'mouseup', 'mousemove', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave',
        'click', 'dblclick', 'auxclick', 'contextmenu', 'wheel',
        'touchstart', 'touchmove', 'touchend', 'touchcancel', 'dragstart',
        'keydown', 'keyup', 'keypress'
    ];
    function shielding() { return !!(S && S.visible && S.running); }
    function hitsEl(el, x, y) {
        if (!el) return false;
        var r = el.getBoundingClientRect();
        return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    }
    var SHIELD_KEYS = { keydown: 1, keyup: 1, keypress: 1 };
    // A press on one of the callout's buttons is the guide's, wherever the
    // box is by the time the button comes up. A box that slid away under
    // a held press (a window resize re-places it) left the release on the
    // overlay: the browser clicked nothing and the shield swallowed the
    // rest, so Next was lost with no sign. The button pressed is kept, and
    // a release after it moved is its click once the box is still.
    var PRESS_DOWN = { pointerdown: 1, mousedown: 1, touchstart: 1 };
    var PRESS_UP = { pointerup: 1, mouseup: 1, touchend: 1 };
    var pressed = null;
    function notePress(e) {
        var btn = e.target.closest ? e.target.closest('button') : null;
        if (!btn || btn.disabled) { pressed = null; return; }
        var r = btn.getBoundingClientRect();
        pressed = { btn: btn, x: r.left, y: r.top, at: Date.now() };
    }
    function releaseMoved() {
        var p = pressed;
        pressed = null;
        if (!p || !p.btn.isConnected || Date.now() - p.at > 5000) return false;
        var r = p.btn.getBoundingClientRect();
        if (Math.abs(r.left - p.x) <= 2 && Math.abs(r.top - p.y) <= 2) return false;
        whenStill().then(function () {
            // Not when the press already did its work (the step moved on,
            // the guide ended) or a step now runs: Next never skips.
            if (!p.btn.isConnected || !S.visible || S.running || p.btn.disabled) return;
            p.btn.click();
        });
        return true;
    }
    // Every press the shield swallows on a settled step is in the log:
    // where it landed and where the box was. One gesture (pointerdown,
    // mousedown, click) is one line; further presses within LOG_FOLD_MS of
    // a line are counted into the next.
    var LOG_PRESSES = { pointerdown: 1, mousedown: 1, touchstart: 1, click: 1, dblclick: 1, auxclick: 1, contextmenu: 1 };
    var LOG_FOLD_MS = 700;
    var swallowLog = { at: 0, folded: 0, taken: 0 };
    function rectList(r) {
        return r ? [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] : null;
    }
    function nodeName(el) {
        if (!el || el.nodeType !== 1) return String(el && el.nodeName || 'nothing');
        var cls = typeof el.className === 'string' && el.className.trim()
            ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
        return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + cls;
    }
    function logSwallowed(e) {
        var now = Date.now();
        // The click that ends a press already taken (releaseMoved) is not
        // a lost press.
        if (now - swallowLog.taken < 1000 && (e.type === 'click' || e.type === 'dblclick')) return;
        if (now - swallowLog.at < LOG_FOLD_MS) {
            if (e.type === 'pointerdown' || e.type === 'touchstart') swallowLog.folded += 1;
            return;
        }
        var folded = swallowLog.folded;
        swallowLog.at = now;
        swallowLog.folded = 0;
        var pt = e.touches && e.touches[0] ? e.touches[0] : e;
        var x = Math.round(pt.clientX), y = Math.round(pt.clientY);
        var box = els ? rectList(els.callout.getBoundingClientRect()) : null;
        var next = els ? els.callout.querySelector('#qs-next') : null;
        var nextAt = next ? rectList(next.getBoundingClientRect()) : null;
        var key = (S.keys && S.keys[S.idx]) || null;
        var where = { guide: S.name, step: key, n: S.idx + 1, event: e.type, x: x, y: y, on: nodeName(e.target),
                      box: box, boxTo: S.boxAt ? [Math.round(S.boxAt.x), Math.round(S.boxAt.y)] : null,
                      next: nextAt, moving: !!S.moving, folded: folded };
        glog('guide_press_swallowed', where, 'warn',
             'Guide ' + S.name + ' step ' + (S.idx + 1) + ': a ' + e.type + ' at ' + x + ',' + y + ' on ' + where.on
             + ' was outside the guide box (box ' + (box ? box.join(',') : 'not shown')
             + (nextAt ? '; Next ' + nextAt.join(',') : '') + (S.moving ? '; box still sliding' : '')
             + ') and was not passed on' + (folded ? ' (' + folded + ' more folded in)' : ''));
    }
    function onShield(e) {
        if (!e.isTrusted || !S || !S.visible) return;
        if (!S.running) {
            // A settled step: the callout is the person's (its buttons, the
            // Go to box), and Enter and Escape go to onKey. Nothing else
            // reaches the app: the overlay is only the click's target, and
            // a key went straight to the app (Delete on the selected demo
            // wall broke the next step).
            var inCallout = !!(els && e.target && e.target.nodeType === 1 && els.callout.contains(e.target));
            if (PRESS_DOWN[e.type]) {
                if (inCallout) notePress(e); else pressed = null;
            } else if (PRESS_UP[e.type] && pressed) {
                if (releaseMoved()) swallowLog.taken = Date.now();
            }
            if (inCallout) return;
            if (SHIELD_KEYS[e.type] && (e.key === 'Enter' || e.key === 'Escape')) return;
            e.stopImmediatePropagation();
            if (e.cancelable) e.preventDefault();
            if (LOG_PRESSES[e.type]) logSwallowed(e);
            return;
        }
        if (e.type === 'keydown' && e.key === 'Escape' && !e.repeat) end();
        else if (e.type === 'click' && els && hitsEl(els.callout.querySelector('#qs-skip'), e.clientX, e.clientY)) end();
        e.stopImmediatePropagation();
        if (e.cancelable) e.preventDefault();
    }
    SHIELD_EVENTS.forEach(function (type) {
        window.addEventListener(type, onShield, { capture: true, passive: false });
    });

    // ── placement ────────────────────────────────────────────────────────
    var spotRect = null;   // the rectangle the spotlight rings right now

    function rectNow(el) {
        if (!el) return null;
        var r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return null;
        return inSight(el, r);
    }
    // The part of `el`'s rectangle its panels show: a cable sheet longer
    // than the tray was ringed down past the foot of the window. One that
    // is scrolled right out of sight keeps its whole rectangle.
    function inSight(el, r) {
        var x0 = Math.max(r.left, 0), y0 = Math.max(r.top, 0);
        var x1 = Math.min(r.right, window.innerWidth), y1 = Math.min(r.bottom, window.innerHeight);
        for (var n = el; n && n !== document.body; n = n.parentElement) {
            var cs = getComputedStyle(n);
            if (n !== el && cs.overflowY !== 'visible') {
                var b = n.getBoundingClientRect();
                x0 = Math.max(x0, b.left); y0 = Math.max(y0, b.top);
                x1 = Math.min(x1, b.right); y1 = Math.min(y1, b.bottom);
            }
            if (cs.position === 'fixed') break;   // no panel above clips it
        }
        if (x1 <= x0 || y1 <= y0) return r;
        return { left: x0, top: y0, right: x1, bottom: y1, width: x1 - x0, height: y1 - y0 };
    }
    function rectOf(el) {
        if (!el) return null;
        intoView(el);
        return rectNow(el);
    }
    function stepTargetEl(step) {
        if (!step) return null;
        var sel = typeof step.target === 'function' ? step.target() : step.target;
        if (!sel) return null;
        try { return $(sel); } catch (e) { return null; }
    }
    function ringList(step) {
        return (step.ring || []).map(function (q) {
            if (typeof q === 'function') { try { q = q(); } catch (e) { q = null; } }
            return typeof q === 'string' ? $(q) : q;
        }).filter(Boolean);
    }
    // The elements the ring is round right now, as settle() picks them.
    function ringed() {
        var step = S.list[S.idx];
        if (!step || step.center) return [];
        if (S.spotEl && S.spotEl.isConnected && rectNow(S.spotEl)) return [S.spotEl];
        var list = ringList(step), el = stepTargetEl(step);
        return list.length ? list : (el ? [el] : []);
    }
    // The ring for a step: its target's rectangle, or - when the step names
    // several controls in `ring` (the two fields of a size, the columns and
    // the rows) - the one rectangle that holds them all. `measure` is how
    // each is read: rectOf, which scrolls it into view, unless told.
    function stepRect(step, el, measure) {
        if (!step) return null;
        var read = measure || rectOf;
        var list = ringList(step);
        if (!list.length) return read(el);
        var u = null;
        list.forEach(function (e) {
            var r = read(e);
            if (!r) return;
            u = u ? { left: Math.min(u.left, r.left), top: Math.min(u.top, r.top),
                      right: Math.max(u.right, r.right), bottom: Math.max(u.bottom, r.bottom) } : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        });
        if (!u) return read(el);
        return { left: u.left, top: u.top, right: u.right, bottom: u.bottom, width: u.right - u.left, height: u.bottom - u.top };
    }
    function setSpot(r) {
        var spot = els.spot;
        spotRect = r;
        spot.style.display = 'block';
        if (r) {
            var pad = 6;
            spot.style.left = (r.left - pad) + 'px';
            spot.style.top = (r.top - pad) + 'px';
            spot.style.width = (r.width + pad * 2) + 'px';
            spot.style.height = (r.height + pad * 2) + 'px';
        } else {
            spot.style.left = '50%'; spot.style.top = '50%';
            spot.style.width = '0px'; spot.style.height = '0px';
        }
        // A step that points at nothing (an intro, an outro) dims the page
        // and draws no red ring: a ring round no rectangle is a 6 px red
        // square in the middle of the page.
        spot.classList.toggle('qs-spot-none', !r);
    }
    // The callout's home when it points at nothing: inside the right
    // sidebar, below its last button (Save as Preset) and above the Notes
    // panel. Null when the sidebar is folded or the room is not there.
    function dockWidth() {
        var side = $('#right-sidebar');
        if (!side) return null;
        var w = side.getBoundingClientRect().width;
        return w >= 200 ? Math.min(334, Math.round(w) - 16) : null;
    }
    // The one spot the callout keeps for the whole tour (Matt, 2026-09-15:
    // "it needs to stay in the same spot at all times"): the sidebar home,
    // measured once when the tour first leaves the intro, then held. Only
    // when that spot would cover the control a step is showing does the
    // box slide along the same column - below the control, or above it -
    // and it comes back to the spot on the next step.
    function lockedBox(cw, ch, r, keep) {
        if (!S.home) {
            var h = homeBox(cw, ch);
            // No spot because the right sidebar is folded away (the person
            // folded it mid-tour): open it - the spot is the rule.
            if (!h && sidebarCollapsed('right')) { ensureCalloutHome(); h = homeBox(cw, ch); }
            if (!h) return null;
            S.home = { x: h.x, y: h.y };
        }
        var box = { x: S.home.x, y: S.home.y, p: null };
        var blockers = (keep || []).slice();
        if (r) blockers.push(r);
        var inWay = blockers.filter(function (b) { return hits(box, cw, ch, b, 8); });
        if (!inWay.length) { box.clear = true; return box; }
        var side = $('#right-sidebar');
        var sr = side ? side.getBoundingClientRect() : { top: 12, bottom: window.innerHeight - 12 };
        var notes = $('#notes-panel');
        var floor = (notes ? notes.getBoundingClientRect().top : sr.bottom) - 10;
        var below = Math.max.apply(null, inWay.map(function (b) { return b.bottom; })) + 12;
        var above = Math.min.apply(null, inWay.map(function (b) { return b.top; })) - ch - 12;
        var tryY = function (y) {
            if (y < sr.top + 8 || y + ch > floor) return null;
            var cand = { x: box.x, y: y, p: null };
            return blockers.some(function (b) { return hits(cand, cw, ch, b, 8); }) ? null : cand;
        };
        var slid = tryY(below) || tryY(above);
        if (slid) { slid.clear = true; return slid; }
        box.clear = false;
        return box;
    }
    function homeBox(cw, ch) {
        var side = $('#right-sidebar');
        if (!side) return null;
        var sr = side.getBoundingClientRect();
        if (sr.width < 200 || sr.height < 200) return null;
        var x = Math.max(12, Math.min(sr.left + (sr.width - cw) / 2, window.innerWidth - cw - 12));
        // First choice: the room under the canvas list, above BEACHES - the
        // sidebar's open middle on a show with a few screens. Second: under
        // Save as Preset, above Notes, on a tall window.
        var list = $('#layers-list'), beaches = $('#beaches-panel');
        if (list && beaches) {
            // The list box stretches to fill the panel; its last card is
            // where the content actually ends.
            var lastCard = list.lastElementChild;
            var lt = (lastCard ? lastCard.getBoundingClientRect().bottom : list.getBoundingClientRect().top) + 14;
            var lf = beaches.getBoundingClientRect().top - 10;
            if (lf - lt >= ch) return { x: x, y: lt, p: null };
        }
        var below = $('#btn-save-preset') || $('#btn-add-canvas') || beaches;
        var notes = $('#notes-panel');
        var top = below ? below.getBoundingClientRect().bottom + 14 : sr.top + 12;
        var floor = notes ? notes.getBoundingClientRect().top - 10 : sr.bottom - 12;
        if (floor - top >= ch) return { x: x, y: top, p: null };
        // A short window (1366 x 768 is a laptop) has neither room: the
        // spot is still in this column, under the canvas list and over
        // whatever the sidebar has below - the callout is an overlay, and
        // lockedBox slides it off any control a step rings there. Never
        // null for a sidebar that is open: null sends the box to the
        // middle of the window, and the spot is the rule.
        var lt2 = list && list.lastElementChild ? list.lastElementChild.getBoundingClientRect().bottom + 14 : sr.top + 12;
        var y = Math.min(lt2, sr.bottom - ch - 12);
        return { x: x, y: Math.max(sr.top + 8, y), p: null };
    }
    function layoutFor(placement, r, cw, ch) {
        var gap = 18, vw = window.innerWidth, vh = window.innerHeight;
        var x, y;
        if (placement === 'right') { x = r.right + gap; y = r.top; }
        else if (placement === 'left') { x = r.left - cw - gap; y = r.top; }
        else if (placement === 'top') { x = r.left + r.width / 2 - cw / 2; y = r.top - ch - gap; }
        else { x = r.left + r.width / 2 - cw / 2; y = r.bottom + gap; }
        x = Math.max(12, Math.min(x, vw - cw - 12));
        y = Math.max(12, Math.min(y, vh - ch - 12));
        return { x: x, y: y, p: placement };
    }
    function hits(box, cw, ch, r, pad) {
        if (!r) return false;
        pad = pad || 0;
        return !(box.x + cw < r.left - pad || box.x > r.right + pad
            || box.y + ch < r.top - pad || box.y > r.bottom + pad);
    }
    // Over `r` in earnest: a ring the size of the canvas may reach a few
    // pixels under the card, and a few pixels are a fifth of a button.
    function stands(box, cw, ch, r) {
        if (!r) return false;
        var x = Math.min(box.x + cw, r.right) - Math.max(box.x, r.left);
        var y = Math.min(box.y + ch, r.bottom) - Math.max(box.y, r.top);
        return x > Math.min(12, (r.right - r.left) / 10) && y > Math.min(12, (r.bottom - r.top) / 10);
    }
    function pointRect(p, pad) { return { left: p.x - pad, right: p.x + pad, top: p.y - pad, bottom: p.y + pad }; }

    // Everything the callout must keep clear of: the cursor's destination
    // (`avoid`, a client point) and every control the step declares in its
    // `avoid` list (selectors or points) - an act that types into two
    // fields visits both, and the callout must cover neither.
    function avoidRects(step, avoid) {
        var out = [];
        if (avoid) out.push(pointRect(avoid, 24));
        ((step && step.avoid) || []).forEach(function (a) {
            // A function computes its point or element at placement time
            // (a cabinet's client point depends on the zoom of the moment).
            if (typeof a === 'function') { try { a = a(); } catch (e) { a = null; } }
            var el = typeof a === 'string' ? $(a) : a;
            if (el && el.nodeType === 1) {
                var rr = el.getBoundingClientRect();
                if (rr.width || rr.height) out.push(rr);
            } else if (el && typeof el.x === 'number') {
                out.push(pointRect(el, 24));
            }
        });
        return out;
    }

    // Place the callout beside the spotlight, clear of every avoid rect.
    // The preferred side is tried first, then the opposite side, then the
    // rest; when nothing is clear the callout goes to the corner farthest
    // from the cursor's destination.
    // The callout is placed ONCE per step, before the cursor moves, and holds
    // still through the act: room for the result line that lands when the
    // act is done is reserved now, so the box grows in place instead of
    // being re-placed (a re-placement after every action sent it to the far
    // corner - Matt, 2026-09-14: "too much jumping after an action is done").
    var RESULT_RESERVE = 48;
    function resultEmpty() {
        var box = els && els.callout.querySelector('.qs-result');
        return !box || !box.textContent;
    }
    // `dry` computes the box and returns it without moving the callout;
    // the box carries `clear` - whether it sits clear of the ring and every
    // avoid rect - so a caller can decline to move when nothing better
    // exists (a wall that fills the screen leaves no clear corner).
    function place(step, avoid, dry) {
        var call = els.callout;
        var r = spotRect;
        // Docked in the sidebar the callout takes the sidebar's width, so
        // it never overhangs the wall; beside a control it has its own.
        var dockW = dockWidth();
        call.style.width = dockW ? dockW + 'px' : '';
        var cw = call.offsetWidth || 334, ch = call.offsetHeight || 170;
        // (another language's result line takes up to twice the lines)
        if (step && step.act && resultEmpty()) ch += lrdI18n.page() === 'en' ? RESULT_RESERVE : 2 * RESULT_RESERVE;
        var vw = window.innerWidth, vh = window.innerHeight;
        var arrow = call.querySelector('.qs-arrow');
        if (arrow) arrow.style.display = 'none';
        var keep = avoidRects(step, avoid);
        var clear = function (b) {
            return !keep.some(function (ar) { return hits(b, cw, ch, ar, 8); });
        };
        var corner = function (ax, ay) {
            return { x: ax < vw / 2 ? vw - cw - 12 : 12, y: ay < vh / 2 ? vh - ch - 12 : 12, p: null };
        };
        // The locked spot is measured once, for the box of its first step;
        // a taller step held there ran off the bottom of a short window
        // and took Next with it (1.6.0: the start page step on a 720 px
        // window). The box keeps the spot's column and rises only as far
        // as the window needs.
        var inWindow = function (b) {
            var y = Math.max(12, Math.min(b.y, vh - ch - 12));
            if (y === b.y) return b;
            var moved = { x: b.x, y: y, p: b.p };
            moved.clear = clear(moved) && !(r && hits(moved, cw, ch, r, 8));
            return moved;
        };
        // Where no height in the sidebar's column is left for the card (the
        // control is as wide as the column, a popover hangs over it, or
        // another language's card is taller), it stands just left of the
        // sidebar for the step rather than over what the step points at.
        var besideColumn = function (at) {
            var side = $('#right-sidebar');
            if (!side) return null;
            var x = side.getBoundingClientRect().left - cw - 12;
            if (x < 12) return null;
            var ys = [at.y, 12, vh - ch - 12];
            if (r) ys.push(r.bottom + 12, r.top - ch - 12);
            for (var xs = [x, r ? r.left - cw - 12 : x, 12], i = 0; i < xs.length; i++) {
                if (xs[i] < 12 || xs[i] > x) continue;
                for (var j = 0; j < ys.length; j++) {
                    var b = { x: xs[i], y: ys[j], p: null, clear: true };
                    if (b.y >= 12 && b.y + ch <= vh - 12 && !(r && hits(b, cw, ch, r, 8)) && clear(b)) return b;
                }
            }
            return null;
        };
        // No clear spot in the whole window (a dialog as wide as it is):
        // the spot over the fewest buttons and fields of what is ringed,
        // and then the least of the places the step works in. The column
        // wins a tie.
        var leastOver = function (at) {
            var share = function (b, q) {
                return Math.max(0, Math.min(b.x + cw, q.right) - Math.max(b.x, q.left))
                     * Math.max(0, Math.min(b.y + ch, q.bottom) - Math.max(b.y, q.top));
            };
            var part = function (b, q) { return share(b, q) / Math.max(1, (q.right - q.left) * (q.bottom - q.top)); };
            var controls = [];
            ringed().forEach(function (e) {
                $$('button, input, select, a', e).forEach(function (c) {
                    var q = c.getBoundingClientRect();
                    if (q.width && q.height) controls.push(q);
                });
            });
            var cost = function (b) {
                return controls.filter(function (q) { return share(b, q) > 0; }).length
                    + keep.reduce(function (sum, q) { return sum + 10 * part(b, q); }, 0) + (r ? part(b, r) : 0);
            };
            var best = at, least = cost(at);
            if (least < 0.05) return at;      // the edge of a dialog, and nothing on it
            [at.x, vw - cw - 12, 12, (vw - cw) / 2].forEach(function (x) {
                [at.y, 12, vh - ch - 12, (vh - ch) / 2].forEach(function (y) {
                    var b = { x: x, y: y, p: null }, c = cost(b);
                    if (x < 12 || y < 12 || x + cw > vw - 12 + 0.5 || y + ch > vh - 12 + 0.5) return;
                    if (c < least * 0.8) { best = b; least = c; }
                });
            });
            best.less = best !== at;
            return best;
        };
        var box;
        if (!r || step.center) {
            // The intro sits in the middle of the window; the first Next
            // moves the callout to its locked spot and it stays there. A
            // later step with nothing to ring yet (a control that appears
            // after its first click, the outro) uses the locked spot too.
            box = S.idx > 0 ? lockedBox(cw, ch, null, keep) : null;
            if (box) box = inWindow(box);
            if (!box || !clear(box)) box = { x: (vw - cw) / 2, y: (vh - ch) / 2, p: null };
            if (!clear(box)) {
                var c0 = keep[0];
                box = corner((c0.left + c0.right) / 2, (c0.top + c0.bottom) / 2);
            }
            box.clear = clear(box);
            if (dry) return box;
        } else {
            // The locked spot, for every step after the intro. The arrow
            // stays off - the ring is what points. Beside-the-control
            // placement below is only for a window whose sidebar cannot
            // hold the box at all.
            var locked = lockedBox(cw, ch, r, keep);
            if (locked) {
                locked = inWindow(locked);
                if (!locked.clear) {
                    if ([r].concat(keep).some(function (q) { return stands(locked, cw, ch, q); })) locked = besideColumn(locked) || leastOver(locked);
                    else locked.clear = true;      // (so a card that stepped aside comes home)
                }
                if (dry) return locked;
                moveBox(locked.x, locked.y);
                return;
            }
            call.style.width = '';
            cw = call.offsetWidth || 334;
            var pref = step.place || 'bottom';
            var opp = { bottom: 'top', top: 'bottom', left: 'right', right: 'left' }[pref];
            var order = [pref, opp].concat(['bottom', 'top', 'right', 'left'].filter(function (p) {
                return p !== pref && p !== opp;
            }));
            // An element a step spotted itself (a popover, a menu) is still
            // growing when it is first measured; keep well clear of it so
            // its final size never reaches the callout.
            var ringPad = S.spotEl ? 56 : 4;
            for (var i = 0; i < order.length; i++) {
                var b = layoutFor(order[i], r, cw, ch);
                if (hits(b, cw, ch, r, ringPad)) continue;
                if (!clear(b)) continue;
                box = b; break;
            }
            if (!box) {
                var ax = avoid ? avoid.x : r.left + r.width / 2;
                var ay = avoid ? avoid.y : r.top + r.height / 2;
                box = corner(ax, ay);
                if (!clear(box)) box = corner(vw - ax, vh - ay);
                box.clear = clear(box) && !hits(box, cw, ch, r, 4);
            } else {
                box.clear = true;
            }
            if (dry) return box;
            if (arrow && box.p) {
                var p = box.p, x = box.x, y = box.y;
                arrow.style.display = 'block';
                arrow.style.borderTop = ''; arrow.style.borderLeft = ''; arrow.style.borderRight = ''; arrow.style.borderBottom = '';
                if (p === 'right') { arrow.style.left = '-8px'; arrow.style.top = Math.max(14, Math.min(r.top + r.height / 2 - y - 7, ch - 28)) + 'px'; arrow.style.borderRight = 'none'; arrow.style.borderBottom = 'none'; }
                else if (p === 'left') { arrow.style.left = (cw - 7) + 'px'; arrow.style.top = Math.max(14, Math.min(r.top + r.height / 2 - y - 7, ch - 28)) + 'px'; arrow.style.borderLeft = 'none'; arrow.style.borderTop = 'none'; }
                else if (p === 'top') { arrow.style.top = (ch - 7) + 'px'; arrow.style.left = Math.max(14, Math.min(r.left + r.width / 2 - x - 7, cw - 28)) + 'px'; arrow.style.borderLeft = 'none'; arrow.style.borderTop = 'none'; }
                else { arrow.style.top = '-8px'; arrow.style.left = Math.max(14, Math.min(r.left + r.width / 2 - x - 7, cw - 28)) + 'px'; arrow.style.borderRight = 'none'; arrow.style.borderBottom = 'none'; }
            }
        }
        // A trace hook for the placement tests: who moved the callout, where.
        if (window.__qsTrace) {
            var rr = function (q) { return q ? [q.left, q.top, q.right, q.bottom].map(Math.round) : null; };
            window.__qsTrace.push({ step: S.idx, x: Math.round(box.x), y: Math.round(box.y), clear: !!box.clear,
                                    spot: rr(r), avoid: keep.map(rr), size: [cw, ch],
                                    by: String(new Error().stack || '').split('\n').slice(2, 5).join(' < ') });
        }
        moveBox(box.x, box.y);
    }
    // The callout slides 0.22 s to each new spot (its CSS transition). A
    // step is settled, and its Next live, only once the box is still: a
    // press aimed at Next mid-slide lands where Next no longer is, on the
    // overlay, and the shield swallows it (a snapshot build waited 120 s
    // on a Next that never came). A box that moves on a settled step (a
    // window resize re-places it) grays its buttons for the slide.
    var STILL_LIMIT = 3000;   // ms: a slide that never ends is let go, and said
    var slideSeq = 0;
    function moveBox(x, y) {
        var call = els.callout;
        S.boxAt = { x: x, y: y };
        call.style.left = x + 'px';
        call.style.top = y + 'px';
        var seq = ++slideSeq;
        if (S.jumping || !boxSliding()) {
            if (S.moving) { S.moving = false; syncButtons(); }
            return;
        }
        S.moving = true;
        syncButtons();
        whenStill().then(function () {
            if (seq !== slideSeq) return;
            S.moving = false;
            syncButtons();
        });
    }
    // Whether the callout is on its way somewhere: a transition of its own
    // still playing, or not yet at the spot it was given.
    function boxSliding() {
        if (!els) return false;
        var call = els.callout;
        if (call.style.display === 'none') return false;
        try {
            if (call.getAnimations && call.getAnimations().some(function (a) {
                return a.playState === 'running' || a.playState === 'pending';
            })) return true;
        } catch (e) { /* the position below still tells */ }
        var x = parseFloat(call.style.left), y = parseFloat(call.style.top);
        if (isNaN(x) || isNaN(y)) return false;
        var r = call.getBoundingClientRect();
        return Math.abs(r.left - x) > 0.5 || Math.abs(r.top - y) > 0.5;
    }
    // Resolves once the callout is still: nothing of its own playing, and
    // at its spot (or where it was a look ago). At zero pace (Go to behind
    // the shade) the box is hidden and nothing waits on it.
    function whenStill() {
        var t0 = Date.now(), last = null;
        return new Promise(function (res) {
            (function look() {
                if (!els || S.jumping || els.callout.style.display === 'none') return res(true);
                var r = els.callout.getBoundingClientRect();
                if (!boxSliding()) return res(true);
                var anims = false;
                try { anims = !!(els.callout.getAnimations && els.callout.getAnimations().length); } catch (e) {}
                if (!anims && last && Math.abs(r.left - last.left) <= 0.5 && Math.abs(r.top - last.top) <= 0.5) return res(true);
                if (Date.now() - t0 > STILL_LIMIT) {
                    glog('guide_box_slow', { guide: S.name, n: S.idx + 1, box: rectList(r),
                                             boxTo: S.boxAt ? [Math.round(S.boxAt.x), Math.round(S.boxAt.y)] : null },
                         'warn', 'Guide ' + S.name + ' step ' + (S.idx + 1) + ': the guide box was still moving after '
                         + STILL_LIMIT + ' ms; going on');
                    return res(false);
                }
                last = r;
                setTimeout(look, 16);
            })();
        });
    }
    // Where the callout IS or is on its way to: the box slides over 0.22 s,
    // and a check that read its rectangle mid-slide saw it covering things
    // it had already left.
    function calloutBox() {
        var c = els.callout.getBoundingClientRect();
        if (!S.boxAt) return c;
        return { left: S.boxAt.x, top: S.boxAt.y, right: S.boxAt.x + c.width, bottom: S.boxAt.y + c.height,
                 width: c.width, height: c.height };
    }
    // Ring the step's own target (or `el`) and place the callout beside it.
    // An element a step spotted itself (a popover, a menu, a dialog) stays
    // the ring for the rest of the step while it is on screen, measured
    // fresh each time - a popover grows after its first paint.
    function respot(el, avoid) {
        var step = S.list[S.idx];
        if (!step) return;
        var keep = S.spotEl && S.spotEl.isConnected && rectOf(S.spotEl) ? S.spotEl : null;
        var target = el || keep || stepTargetEl(step);
        setSpot(step.center ? null : (el || keep ? rectOf(target) : stepRect(step, target)));
        // Whether the callout was placed beside a real target: a step whose
        // target only exists after its first click (a view tab, a menu)
        // starts centered and earns ONE move beside the target when it appears.
        S.placedWithTarget = !!spotRect;
        place(step, avoid);
    }
    // The callout must never cover the point the cursor is heading for. It
    // moves only when that point is actually under the box - a near miss
    // is not interference, and every move is a jump the person watches.
    function keepClear(p) {
        if (!els || !p) return;
        var c = calloutBox();
        var pad = 2;
        if (p.x >= c.left - pad && p.x <= c.right + pad && p.y >= c.top - pad && p.y <= c.bottom + pad) {
            place(S.list[S.idx] || {}, p);
        }
    }
    // After an act (or when a step spots a popover, a menu or a dialog it
    // opened): ring the current target, measured fresh, but leave the
    // callout where it is unless it now covers the ring or has grown off
    // the screen.
    function settle() {
        var step = S.list[S.idx];
        if (!step || !els) return;
        var keep = S.spotEl && S.spotEl.isConnected && rectOf(S.spotEl) ? S.spotEl : null;
        var target = keep || stepTargetEl(step);
        var r = step.center ? null : (keep ? rectOf(target) : stepRect(step, target));
        setSpot(r);
        if (!S.placedWithTarget && r) {
            S.placedWithTarget = true;
            place(step);
            return;
        }
        var c = calloutBox();
        var off = c.right > window.innerWidth - 12 || c.bottom > window.innerHeight - 12;
        if (!off && !(r && hits({ x: c.left, y: c.top }, c.width, c.height, r, 4))) return;
        // Move only to a spot that is actually clear, and only when it is a
        // real move; when none exists the box stays put rather than trading
        // one overlap for another, and a nudge of a few pixels is not worth
        // the slide.
        var better = place(step, null, true);
        // A box past the window's edge always moves (its Next may be out of
        // reach); a box over the ring moves only to a clear spot (or, in
        // a window with none, one that covers less), and only for a real
        // move - any move, when it stands over the ring in earnest.
        var least = stands({ x: c.left, y: c.top }, c.width, c.height, r) ? 1 : 40;
        var inside = better.x + c.width <= window.innerWidth - 12 + 0.5 && better.y + c.height <= window.innerHeight - 12 + 0.5;
        if (off ? inside && (better.x !== c.left || better.y !== c.top)
                : (better.clear || better.less) && (Math.abs(better.x - c.left) > least || Math.abs(better.y - c.top) > least)) place(step);
    }
    // The ring through an act. It used to be measured when the act began
    // and again when it ended, and an act changes what is under it: "Mirror
    // a screen" puts its hardware in and names the box only once the act
    // runs, so the ring sat for the whole drag where it landed before there
    // was a box, over whatever the tray then scrolled there (1.6.0 QA,
    // every run). Each look puts the ring where settle() would. A target
    // that is another element now is settled for, which brings it into
    // view and moves the callout off it if it must; the same one that only
    // moved is followed without scrolling anything, because the act owns
    // the scroll and its gestures reveal what they reach for. No target to
    // point at, or one the tray has scrolled out of sight, leaves the ring
    // where it is.
    var FOLLOW_EVERY = 50;     // ms between looks
    function followRing() {
        var named = null, seen = 0;
        function look() {
            var step = S.list[S.idx];
            if (!step || step.center || !els) return;
            var keep = S.spotEl && S.spotEl.isConnected && rectNow(S.spotEl) ? S.spotEl : null;
            var el = keep || stepTargetEl(step);
            if (!el) return;
            var name = keep ? null : trayName(el);
            if (name !== null && named !== null && name !== named) {
                named = name;
                settle();
                return;
            }
            if (name !== null) named = name;
            var r = keep ? rectNow(keep) : stepRect(step, el, rectNow);
            if (!r) return;
            var body = $('#hardware-dock-body');
            var tray = body && body.contains(el) ? body.getBoundingClientRect() : null;
            if (tray && (r.bottom <= tray.top || r.top >= tray.bottom)) return;
            var s = spotRect;
            if (s && Math.abs(s.left - r.left) < 1 && Math.abs(s.top - r.top) < 1
                  && Math.abs(s.width - r.width) < 1 && Math.abs(s.height - r.height) < 1) return;
            setSpot(r);
        }
        var token = S.token;
        requestAnimationFrame(function frame(now) {
            if (token !== S.token || S.phase !== 'act') return;
            if (now - seen >= FOLLOW_EVERY) {
                seen = now;
                try { look(); } catch (e) { /* the next look measures again */ }
            }
            requestAnimationFrame(frame);
        });
    }
    // A window resize (the app fires one after a view switch re-lays the
    // canvas out) re-measures the ring but moves the callout only if it
    // must - the same rule as after an act.
    function reposition() {
        if (!els || els.callout.style.display === 'none' || S.idx < 0) return;
        S.home = null;   // the sidebar moved with the window; measure the spot again
        settle();
    }

    // ── events the app's handlers understand ─────────────────────────────
    function mouse(type, el, x, y, init) {
        init = init || {};
        var ev = new MouseEvent(type, {
            bubbles: true, cancelable: true, view: window,
            clientX: x, clientY: y, screenX: x, screenY: y,
            button: init.button || 0,
            buttons: init.buttons != null ? init.buttons : (type === 'mousedown' ? 1 : 0),
            altKey: !!init.altKey, shiftKey: !!init.shiftKey,
            metaKey: !!init.metaKey, ctrlKey: !!init.ctrlKey
        });
        el.dispatchEvent(ev);
        return ev;
    }
    var KEY_CODES = { Escape: 'Escape', Enter: 'Enter', Tab: 'Tab', ' ': 'Space' };
    function keyEvent(type, el, key, init) {
        init = init || {};
        var ev = new KeyboardEvent(type, {
            bubbles: true, cancelable: true, key: key, code: KEY_CODES[key] || key,
            altKey: !!init.altKey, shiftKey: !!init.shiftKey, metaKey: !!init.metaKey, ctrlKey: !!init.ctrlKey
        });
        (el || document).dispatchEvent(ev);
        return ev;
    }
    function centerOf(el) {
        var r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    function describe(target) {
        if (!target) return 'nothing';
        if (typeof target === 'string') return target;
        if (target.nodeType === 1) return '<' + target.tagName.toLowerCase() + '>';
        return JSON.stringify(target);
    }
    function resolve(target) {
        if (!target) return null;
        if (typeof target === 'string') target = $(target);
        if (!target) return null;
        if (target.nodeType === 1) {
            intoView(target);
            // The element's own center, or nothing: an element with no
            // size (folded away, hidden) is reported by moveTo, never
            // stood in for by an ancestor that happens to have one - a
            // drag begun from the wrong element is worse than no drag.
            var rr = target.getBoundingClientRect();
            var c = centerOf(target);
            return { el: target, x: c.x, y: c.y, aimed: true, empty: rr.width === 0 && rr.height === 0 };
        }
        if (typeof target.x === 'number' && typeof target.y === 'number') {
            return { el: target.el || null, x: target.x, y: target.y, worldX: target.worldX, worldY: target.worldY };
        }
        return null;
    }
    function setValue(el, v) {
        el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    // What every gesture does before it aims: a tray element is revealed
    // (revealInTray), a canvas point is guarded (guardCanvasPoint), and a
    // point that knows how to re-measure itself (`again`) is measured now.
    // A target that is not on the page yet, or not laid out yet, is waited
    // for (up to 2.5 s) before the gesture gives up: on a slow machine the
    // tray or a sheet is still being drawn when the step reaches for it.
    // Behind the shade (What's New's fallback, Go to) every pace is zero,
    // and CI's slower runners failed "<input> has no size" and "moveTo:
    // nothing at [data-lrd-field^=power-soca-length-1-]" there - the steps
    // after it then found no distro (2026-10-21).
    // An element the tray rebuilt away under the step (a save restates the
    // tray) is found again by the name it was drawn with - its field, its
    // tray tile, its popover, its id: a detached copy never gains a size,
    // so the gesture would wait on it for nothing. ("The snake's home run"
    // hovered its length field, and "Add a breakout box" moved to the new
    // box's header, just after a save redrew the tray.)
    var RELIVE_ATTRS = ['data-lrd-field', 'data-hwdock', 'data-hwpop', 'data-lrd-distro', 'data-lrd-service'];
    function relive(el) {
        if (!el || el.nodeType !== 1 || el.isConnected) return el;
        var esc = function (v) { return window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/"/g, '\\"'); };
        for (var i = 0; i < RELIVE_ATTRS.length; i++) {
            var v = el.getAttribute(RELIVE_ATTRS[i]);
            if (v) return $('[' + RELIVE_ATTRS[i] + '="' + esc(v) + '"]') || el;
        }
        if (el.id) return document.getElementById(el.id) || el;
        return el;
    }
    function prepare(target) {
        if (!target) return Promise.resolve(null);
        if (typeof target.again === 'function') target = target.again();
        target = relive(target);
        var find = function () {
            return typeof target === 'string' ? $(target) : (target.nodeType === 1 ? target : null);
        };
        var appear = (typeof target === 'string' && !$(target)) ? T.wait(find, 2500) : Promise.resolve(find());
        return appear.then(function (el) {
            var chain;
            if (el && dock() && dock().contains(el)) chain = revealInTray(el);
            else {
                // A sidebar element: the panel opened and every fold above it
                // undone now - a fold the person made while watching cannot
                // send the hand to a field that has no size.
                if (el) revealInSidebar(el);
                chain = Promise.resolve();
            }
            return chain;
        }).then(function () {
            var p = resolve(target);
            if (p && p.el && p.empty) {
                return T.wait(function () {
                    target = relive(target);
                    var q = resolve(target);
                    return q && !q.empty ? q : null;
                }, 2500).then(function (q) {
                    if (!q) throw new Error(describe(target) + ' has no size');
                    return guardCanvasPoint(q);
                });
            }
            return guardCanvasPoint(p);
        });
    }

    // The hand has arrived: the element it set off for may not be where it
    // was then. A save's echo restates the tray while the hand travels, the
    // scroll or a column moves, and the press landed on the old spot with
    // the ring on the new one. One short hop puts the hand on the element.
    function reaim(p, o) {
        if (!p || !p.aimed) return Promise.resolve(p);
        var el = live(p.el);
        if (!el || !el.isConnected) return Promise.resolve(p);
        var reveal = dock() && dock().contains(el) ? revealInTray(el).catch(function () { return el; })
            : Promise.resolve(el);
        return reveal.then(function (now) {
            var e = live(now) || el;
            var r = e.getBoundingClientRect();
            if (r.width === 0 && r.height === 0) return p;
            var c = centerOf(e);
            if (Math.hypot(c.x - p.x, c.y - p.y) < 2) return p;
            p.el = e; p.x = c.x; p.y = c.y;
            return animateTo(p.x, p.y, null, o && o.speed).then(function () { return p; });
        });
    }

    // ── the toolkit a step's act(t) receives ─────────────────────────────
    var T = {
        pause: function (n) { return sleep(ms(n)); },
        // Poll a predicate until it returns something truthy (that value is
        // resolved) or the timeout passes (null). The timeout is real time
        // at every speed. A wait that runs out is not the step's verdict:
        // the step's check is polled after the act (pollCheck).
        wait: function (fn, timeout) {
            var limit = timeout == null ? 4000 : timeout;
            var t0 = Date.now();
            return new Promise(function (res) {
                (function poll() {
                    var v = null;
                    try { v = fn(); } catch (e) { v = null; }
                    if (v) return res(v);
                    if (Date.now() - t0 > limit) return res(null);
                    setTimeout(poll, 40);
                })();
            });
        },
        say: function (note) { showResult(note, null, 'wait'); },
        // Ring an element the act opened (a popover, a sheet, a dialog).
        // The ring waits a beat for the element to finish laying out - a
        // dialog measured on its first paint is a fraction of its size, and
        // a callout placed clear of that fraction is under the dialog a
        // moment later. Resolves once the ring is set; chain the next
        // gesture on it.
        spot: function (target) {
            var el = typeof target === 'string' ? $(target) : target;
            if (!el) return Promise.resolve();
            S.spotEl = el;
            // Wait until the element's rectangle has held still across two
            // measurements (a dialog fills in its sections after a fetch;
            // a popover grows past its first paint), up to about a second.
            // The step's avoid list (the controls the act will visit inside
            // the element) must have held still too, or the box is placed
            // clear of where a control was, not where it ends up.
            var step = S.list[S.idx];
            var last = null, tries = 0;
            return new Promise(function (res) {
                (function tick() {
                    var rects = [rectOf(el)].concat(avoidRects(step, null));
                    var key = rects.map(function (r) {
                        return r ? [r.left, r.top, r.width, r.height].map(Math.round).join(',') : '';
                    }).join('|');
                    if (key === last || ++tries > 8) return res();
                    last = key;
                    setTimeout(tick, ms(120));
                })();
            }).then(function () { settle(); });
        },
        mem: {},
        moveTo: function (target, o) {
            o = o || {};
            return prepare(target).then(function (p) {
                if (!p) throw new Error('moveTo: nothing at ' + describe(target));
                keepClear(p);
                showCursor();
                badge(o.badge || '');
                return animateTo(p.x, p.y, null, o.speed).then(function () { return reaim(p, o); });
            });
        },
        // Open the tray around an element before a gesture on it: the tray
        // expanded and tall enough, every fold above it undone, the element
        // scrolled into view. Every hover does this itself; a step that
        // reads a chip before touching it can call it first.
        reveal: function (target) {
            var el = typeof target === 'string' ? $(target) : target;
            return el ? revealInTray(el) : Promise.resolve(null);
        },
        // Arrive on the control and hold there a beat (badge shown) before
        // the press - the hover every click, select, type and drag opens
        // with. `o.hover` overrides the beat.
        hover: function (target, o) {
            o = o || {};
            return T.moveTo(target, o).then(function (p) {
                return T.pause(o.hover == null ? PACE.hover : o.hover).then(function () { return p; });
            });
        },
        // A real click: the hover, the press (mousedown/mouseup at the
        // point, so the app's mousedown-driven handlers see the gesture),
        // the click, then the rest before the next gesture. `init` carries
        // modifiers; with a modifier the click is dispatched as an event so
        // the handler reads the keys. `o.rest` overrides the rest.
        click: function (target, o) {
            o = o || {};
            return T.hover(target, o).then(function (p) {
                var el = live(p.el) || document.elementFromPoint(p.x, p.y);
                if (!el) throw new Error('click: nothing at ' + describe(target));
                press(true);
                mouse('mousedown', el, p.x, p.y, o.init);
                return T.pause(70).then(function () {
                    // The press lasts long enough for the tray to rebuild
                    // under it, and a click on the copy it took out does
                    // nothing: the release lands on what is there now.
                    el = live(el);
                    mouse('mouseup', el, p.x, p.y, Object.assign({}, o.init || {}, { buttons: 0 }));
                    ripple(p.x, p.y);
                    press(false);
                    if (!o.noClick) {
                        var m = o.init || {};
                        if (m.shiftKey || m.metaKey || m.altKey || m.ctrlKey) mouse('click', el, p.x, p.y, m);
                        else el.click();
                    }
                    var tab = el.matches && el.matches('.view-tab[data-mode]');
                    return T.pause(tab ? PACE.view : (o.rest == null ? PACE.rest : o.rest)).then(function () {
                        if (tab) settle();
                        return el;
                    });
                });
            });
        },
        // Focus, clear, type the characters one by one so the value visibly
        // builds, then commit with `change` (and Enter first when asked).
        type: function (target, text, o) {
            o = o || {};
            return T.hover(target).then(function (p) {
                var el = live(p.el);
                if (!el) throw new Error('type: nothing at ' + describe(target));
                ripple(p.x, p.y);
                el.focus();
                if (typeof el.select === 'function') el.select();
                setValue(el, '');
                var chars = String(text).split('');
                var i = 0;
                var typed = '';
                // Each key lands in the live field, carrying everything typed
                // so far: a rebuild between keys hands the field to its
                // successor (app-naming.js _preserveEditorFocus carries the
                // draft and the focus across), and the hand follows it.
                return new Promise(function (res) {
                    (function next() {
                        if (i >= chars.length) return res();
                        el = live(el);
                        typed += chars[i++];
                        setValue(el, typed);
                        setTimeout(next, ms(PACE.key));
                    })();
                }).then(function () {
                    return T.pause(PACE.typed);
                }).then(function () {
                    el = live(el);
                    if (o.enter) {
                        keyEvent('keydown', el, 'Enter');
                        keyEvent('keyup', el, 'Enter');
                    }
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                    return T.pause(PACE.rest);
                }).then(function () { return el; });
            });
        },
        select: function (target, value) {
            return T.hover(target).then(function (p) {
                var el = live(p.el);
                if (!el) throw new Error('select: nothing at ' + describe(target));
                ripple(p.x, p.y);
                el.focus();
                el.value = value;
                el.dispatchEvent(new Event('change', { bubbles: true }));
                return T.pause(PACE.rest).then(function () { return el; });
            });
        },
        // The tray's drag engine is mousedown on the chip, then mousemove /
        // mouseup on the DOCUMENT (app-dock.js _dockArmDrag): one move past
        // the 4 px threshold, then the path, then the release at the target
        // - so the app's own ghost chip, pending bracket and pill appear.
        drag: function (from, to, o) {
            o = o || {};
            if (!to) return Promise.reject(new Error('drag: no destination'));
            var dest = null;
            return T.hover(from, o).then(function (p) {
                var el = live(p.el);
                if (!el) throw new Error('drag: nothing at ' + describe(from));
                // The destination is measured AFTER the source is revealed:
                // opening the tray for the chip moves the canvas (and the
                // tray's own header) under the point.
                return prepare(to).then(function (d) {
                    dest = d;
                    if (!dest) throw new Error('drag: no destination');
                    return p;
                });
            }).then(function (p) {
                var el = live(p.el);
                press(true);
                mouse('mousedown', el, p.x, p.y, { buttons: 1 });
                return T.pause(PACE.dragPress).then(function () {
                    mouse('mousemove', document, p.x + 6, p.y + 6, { buttons: 1 });
                    keepClear(dest);
                    return animateTo(dest.x, dest.y, function (x, y) {
                        mouse('mousemove', document, x, y, { buttons: 1 });
                    }, PACE.dragTravel);
                }).then(function () {
                    // Over the target, held: the app's pending bracket and
                    // pill are what the person reads before the release.
                    mouse('mousemove', document, dest.x, dest.y, { buttons: 1 });
                    return T.pause(o.dropHover == null ? PACE.dragHover : o.dropHover);
                }).then(function () {
                    mouse('mouseup', document, dest.x, dest.y, { buttons: 0 });
                    press(false);
                    ripple(dest.x, dest.y);
                    return T.pause(PACE.dragRest);
                }).then(function () {
                    // A plug onto a standard US distro that lays the
                    // circuits out again asks first (app-distros.js
                    // _plug80Gate): the guide answers Allow, the plug the
                    // step set out to make.
                    if (!document.getElementById('plug80-modal')) return;
                    return T.click('#plug80-modal .app-ask-buttons .btn-primary').then(function () {
                        return T.pause(PACE.dragRest);
                    });
                });
            });
        },
        // A drag in the Screens list. The rows move by the browser's own
        // drag and drop (dragstart on the row, dragover and drop where it is
        // let go, dragend), not by mouse moves, so those are the events the
        // hand sends: dragstart on the row it pressed, dragover on the rows
        // it passes and on the target, then drop on the target and dragend
        // on the row. `o.half` 'top' or 'bottom' lets go on that half of
        // the target (the list's above / below rule); `o.init` carries
        // modifier keys.
        listDrag: function (from, to, o) {
            o = o || {};
            var dt = null, src = null, dest = null;
            var fire = function (type, el, x, y) {
                if (!el) return;
                el.dispatchEvent(new DragEvent(type, Object.assign({
                    bubbles: true, cancelable: true, view: window,
                    clientX: x, clientY: y, dataTransfer: dt
                }, o.init || {})));
            };
            var list = function () { return document.getElementById('layers-list'); };
            var under = function (x, y) {
                var el = document.elementFromPoint(x, y);
                return el && list() && list().contains(el) ? el : null;
            };
            return T.hover(from, o).then(function (p) {
                src = live(p.el);
                if (!src) throw new Error('listDrag: nothing at ' + describe(from));
                return prepare(to).then(function (d) {
                    if (!d || !d.el) throw new Error('listDrag: no destination');
                    dest = d;
                    if (o.half) {
                        var r = d.el.getBoundingClientRect();
                        dest.y = r.top + r.height * (o.half === 'top' ? 0.25 : 0.75);
                    }
                    return p;
                });
            }).then(function (p) {
                press(true);
                mouse('mousedown', src, p.x, p.y, { buttons: 1 });
                dt = new DataTransfer();
                return T.pause(PACE.dragPress).then(function () {
                    fire('dragstart', src, p.x, p.y + 6);
                    keepClear(dest);
                    return animateTo(dest.x, dest.y, function (x, y) {
                        fire('dragover', under(x, y), x, y);
                    }, PACE.dragTravel);
                }).then(function () {
                    fire('dragover', under(dest.x, dest.y) || live(dest.el), dest.x, dest.y);
                    return T.pause(o.dropHover == null ? PACE.dragHover : o.dropHover);
                }).then(function () {
                    fire('drop', under(dest.x, dest.y) || live(dest.el), dest.x, dest.y);
                    fire('dragend', src, dest.x, dest.y);
                    press(false);
                    ripple(dest.x, dest.y);
                    return T.pause(PACE.dragRest);
                });
            });
        },
        // The app's own menu at the point, with the ghost parked there: the
        // hover, the press, then the menu held open long enough to read
        // before pickMenu moves onto an item.
        rightClick: function (point, o) {
            o = o || {};
            return T.hover(point, { badge: 'Right-click' }).then(function (p) {
                press(true);
                ripple(p.x, p.y);
                // The menu is built from what is under the point
                // (showContextMenu reads elementFromPoint). A toast a step
                // before left at the foot of the window can lie over a tray
                // row there (a short window puts the tray's last rows under
                // it), and the menu then offered the toast's nothing: it
                // goes, as it would have a moment later.
                $$('#app-toast-host > *').forEach(function (n) {
                    var r = n.getBoundingClientRect();
                    if (p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom) n.remove();
                });
                A().showContextMenu(p.x, p.y);
                press(false);
                return T.pause(120).then(function () {
                    badge('');
                    var m = $('#context-menu');
                    if (m && m.style.display === 'block') { S.spotEl = m; settle(); }
                    return T.pause(PACE.menuHold).then(function () { return m; });
                });
            });
        },
        pickMenu: function (action) {
            return T.wait(function () {
                var m = $('#context-menu');
                var item = m && m.querySelector('[data-action="' + action + '"]');
                return (m && m.style.display === 'block' && item && item.style.display !== 'none') ? item : null;
            }, 1500).then(function (item) {
                if (!item) throw new Error('pickMenu: ' + action + ' is not on the menu');
                return T.hover(item, { speed: PACE.menuTravel, hover: PACE.menuHover }).then(function (p) {
                    ripple(p.x, p.y);
                    item.click();
                    return T.pause(PACE.rest);
                });
            });
        },
        key: function (k, init, el) {
            keyEvent('keydown', el || document.activeElement || document, k, init);
            keyEvent('keyup', el || document.activeElement || document, k, init);
        },
        // Canvas gestures: the renderer listens for mousedown/mousemove on
        // the canvas and mouseup on the window (canvas.js setupEventListeners).
        canvasDown: function (p, init) { mouse('mousedown', R().canvas, p.x, p.y, Object.assign({ buttons: 1 }, init || {})); },
        canvasMove: function (p, init) { mouse('mousemove', R().canvas, p.x, p.y, Object.assign({ buttons: 1 }, init || {})); },
        canvasUp: function (p, init) { mouse('mouseup', R().canvas, p.x, p.y, Object.assign({ buttons: 0 }, init || {})); },
        // Travel while pressed at a drag's pace (or `pxPerSec`), dispatching
        // a canvas mousemove per frame.
        canvasGlide: function (to, init, pxPerSec) {
            keepClear(to);
            return animateTo(to.x, to.y, function (x, y) {
                mouse('mousemove', R().canvas, x, y, Object.assign({ buttons: 1 }, init || {}));
            }, pxPerSec || PACE.dragTravel);
        },
        // The pace table, for an act that dispatches its own press (a canvas
        // Alt+click, a Shift+drag) and keeps the same hover-press-rest shape.
        pace: PACE,
        // The client point of a cabinet on the wall - the same world-to-
        // client walk every canvas gesture makes (tests/test_hardware_dock.py
        // PANEL_POINT_JS). {port: n} the first cabinet of screen port n,
        // {circuit: i} the first cabinet of the i-th circuit, {index: i} the
        // i-th cabinet of the layer.
        // The point is INSIDE the visible #canvas-wrapper (with a margin) or
        // the walls are re-framed to the wrapper as it is now and the point
        // read again; a cabinet that still lies outside is a thrown Error.
        // {raw: true} skips that (a check that asks whether the wall IS in
        // view must not be answered by framing it). `again` re-measures the
        // same cabinet later - after a reveal has moved the canvas.
        cabinetPoint: function (layer, which) {
            var pt = cabinetPointRaw(layer, which);
            if (!pt || which.raw) return pt;
            if (!insideCanvas(pt, 24)) {
                canvasFresh();
                frameWalls();
                pt = cabinetPointRaw(layer, which);
                if (!pt || !insideCanvas(pt, 24)) {
                    throw new Error('the cabinet' + (pt ? ' at ' + Math.round(pt.x) + ',' + Math.round(pt.y) : '')
                        + ' is off the visible canvas');
                }
            }
            pt.again = function () { return T.cabinetPoint(layer, which); };
            return pt;
        },
        // Frame the wall (or several): zoom so the union spans ~60% of the
        // canvas width, then center it. fitToView frames the raster, and on
        // the scratch show's 5K raster the wall would be a patch in a corner.
        frame: function (layers) { frameLayers(layers); }
    };

    // The index of a wall's last cabinet - where a card or processor drop
    // lands every unplaced port (the drop grows to the cursor).
    function lastCabinet(layer) {
        var n = (layer && layer.panels || []).length;
        return n ? n - 1 : 0;
    }

    // The id of the box on a card's copy OPT that copies its first OPT
    // (the resolved copyTrunkList), or null: the box a mirror drop drags.
    function mirrorCopyBox(card) {
        var entry = ((card && card.copyTrunkList) || []).find(function (t) {
            return t && t.copiesTrunk === 0 && t.boxId && t.role === 'mirror';
        });
        return entry ? entry.boxId : null;
    }

    function cabinetPointRaw(layer, which) {
        var a = A(), r = R();
        if (!layer || !r) return null;
        // The LIVE layer: a commit mid-act (an override's PUT, a resize)
        // replaces the layer and its panel objects, and getPanelAt walks
        // the live project - a stale reference would miss by identity.
        layer = (a.project.layers || []).find(function (l) { return l.id === layer.id; }) || layer;
        var p = null;
        if (which.port !== undefined) {
            var items = a.calculatePortAssignments(layer);
            var it = items.find(function (i) { return i.port === which.port; });
            p = it && it.panel;
        } else if (which.circuit !== undefined) {
            var c = a.screenCircuits(layer)[which.circuit];
            // `mid`: the run's middle cabinet rather than its first, which
            // carries the label disc - a drop aimed at the disc's pixel
            // can miss the run on a dense wall.
            p = c && c.panels && c.panels[which.mid ? Math.floor(c.panels.length / 2) : 0];
        } else {
            p = (layer.panels || [])[which.index || 0];
        }
        if (!p) return null;
        var off1 = r.getLayerRenderOffset(layer);
        var off2 = r._layerCanvasOffset(layer);
        var wx = p.x + p.width / 2 + off1.dx + off2.wx;
        var wy = p.y + p.height / 2 + off1.dy + off2.wy;
        var rect = r.canvas.getBoundingClientRect();
        var pt = { x: rect.left + wx * r.zoom + r.panX, y: rect.top + wy * r.zoom + r.panY,
                   worldX: wx, worldY: wy, panel: p };
        try {
            var hit = r.getPanelAt(wx, wy);
            if (!hit || String(hit.layerId) !== String(layer.id) || hit.panel.id !== p.id) {
                console.warn('QuickStart: cabinetPoint round trip missed', which);
            }
        } catch (e) { /* the assert is advisory */ }
        return pt;
    }

    // Frames within the wrapper as it IS: the backing store is brought up
    // to the wrapper's size first, so a tray that just grew or a view that
    // just hid it cannot leave the wall centered on a stale height.
    function frameLayers(layers) {
        var a = A(), r = R();
        layers = (layers || []).filter(Boolean);
        if (!r || !layers.length) return;
        canvasFresh();
        var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        layers.forEach(function (l) {
            var b = r.getLayerBoundsInActiveView(l);
            var ws = r._layerCanvasOffset(l);
            x0 = Math.min(x0, b.x + ws.wx); y0 = Math.min(y0, b.y + ws.wy);
            x1 = Math.max(x1, b.x + ws.wx + b.width); y1 = Math.max(y1, b.y + ws.wy + b.height);
        });
        var w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
        r.zoom = Math.min(r.canvas.width * 0.6 / w, r.canvas.height * 0.62 / h);
        r.panX = r.canvas.width / 2 - (x0 + w / 2) * r.zoom;
        r.panY = r.canvas.height / 2 - (y0 + h / 2) * r.zoom;
        var zl = document.getElementById('zoom-level');
        if (zl && typeof r._zoomToPercent === 'function') zl.value = r._zoomToPercent(r.zoom) + '%';
        r.render();
    }
    function frameWalls() { frameLayers([wall(), wall2()]); }
    // Where a practice screen of `width` x `height` pixels stands: whole on
    // the canvas, clear of every screen there is, wherever each of them
    // stands on Pixel Map and in Show Look. The Data and Power tabs draw
    // nothing past the canvas's edge. The highest free spot, or with `low`
    // the lowest, leftmost first. The guides' canvas has room for each of
    // them; on one that has none the screen goes under the others.
    function canvasSpot(width, height, low) {
        var r = R(), gap = 40, taken = [];
        screens().forEach(function (l) {
            var w = (Number(l.columns) || 0) * (Number(l.cabinet_width) || 0);
            var h = (Number(l.rows) || 0) * (Number(l.cabinet_height) || 0);
            var x = Number(l.offset_x) || 0, y = Number(l.offset_y) || 0;
            taken.push({ l: x, t: y, r: x + w, b: y + h });
            var s = r.getLayerBoundsInActiveView(l);
            taken.push({ l: s.x, t: s.y, r: s.x + s.width, b: s.y + s.height });
        });
        var up = function (a, b) { return a - b; };
        var xs = [0].concat(taken.map(function (q) { return Math.ceil(q.r) + gap; })).sort(up);
        var ys = [0, r.rasterHeight - height - gap].concat(taken.map(function (q) { return Math.ceil(q.b) + gap; })).sort(up);
        if (low) ys.reverse();
        for (var i = 0; i < ys.length; i++) {
            for (var k = 0; k < xs.length; k++) {
                var x = xs[k], y = ys[i];
                if (y >= 0 && x + width <= r.rasterWidth && y + height <= r.rasterHeight
                    && taken.every(function (q) {
                        return x >= q.r + gap || x + width + gap <= q.l || y >= q.b + gap || y + height + gap <= q.t;
                    })) return { x: x, y: y };
            }
        }
        return { x: 0, y: taken.reduce(function (m, q) { return Math.max(m, Math.ceil(q.b)); }, 0) + 200 };
    }
    // The text label the Rotation step puts on the demo wall (turnLayer).
    function turnLabel() {
        var a = A();
        return ((a && a.project && a.project.layers) || []).find(function (l) {
            return (l.type || 'screen') === 'text' && l.name === 'DEMO LABEL';
        }) || null;
    }
    // Where a multi is dropped: the LAST circuit's middle cabinet, so the
    // span grows across the whole wall - when that cabinet can be brought
    // into the visible canvas; the first circuit's middle otherwise.
    function multiDropPoint() {
        var w = wall(), a = A();
        if (!w) return null;
        var last = Math.max(0, a.screenCircuits(w).length - 1);
        try { return T.cabinetPoint(w, { circuit: last, mid: true }); }
        catch (e) { return T.cabinetPoint(w, { circuit: 0, mid: true }); }
    }

    // ── the engine ───────────────────────────────────────────────────────
    var S = {
        name: null, list: [], idx: -1,
        running: false, pendingEnd: null,
        // The callout sliding to a new spot (moveBox): its buttons are
        // grayed until it is still.
        moving: false,
        // The restore a guide's end is making, until it lands (show waits).
        ending: null,
        // The window keys held open through the step change under way
        // (sharedWindows), or null: set as Next or Back leaves a step,
        // cleared once the step entered has set itself up.
        keep: null,
        // Where the step on screen is: 'enter' (leaving the last, its
        // restore, its before), 'act', or 'settled'. The tests read it to
        // tell a window the act closed from one the change closed.
        phase: null,
        // Each step's UI at its entry (the view tab), beside S.snaps: Back
        // and the replay button put it back with the project.
        ui: [],
        snaps: [], saved: null, token: 0, visible: false, spotEl: null,
        // How the last Go to ahead landed: 'snapshot' (one restore of the
        // shipped entry snapshot) or 'apply' (the steps between were run).
        // On What's New, how the step on screen got its entry state.
        jumpedVia: null,
        // The step keys on screen, in order.
        keys: [],
        // What's New only: for each step, its guide and its index there
        // ({tour, k}: the guide's entry snapshot it starts from), and the
        // guide step whose entry state the show holds right now ({tour, k},
        // null: unknown).
        entries: null, entryAt: null,
        // How the guide on screen got its demo show: 'scratch' (a guide
        // with nothing to build on), 'snapshot' (one restore of its shipped
        // first entry snapshot) or 'apply' (its prep steps applied).
        startedVia: null,
        // Why the demo show did not build, when it did not.
        startError: null
    };

    // Next, Back and the replay button are disabled, and look it, while
    // the step runs (the input shield swallows the click anyway, onShield)
    // and while the box slides (moveBox): a button that looks live always
    // takes its click.
    function setState(v) {
        if (!els) return;
        els.callout.setAttribute('data-qs-state', v);
        syncButtons();
    }
    function syncButtons() {
        if (!els) return;
        var off = els.callout.getAttribute('data-qs-state') === 'running' || !!S.moving;
        if (S.moving) els.callout.setAttribute('data-qs-moving', '');
        else els.callout.removeAttribute('data-qs-moving');
        ['#qs-next', '#qs-back', '#qs-replay'].forEach(function (sel) {
            var b = els.callout.querySelector(sel);
            if (b) b.disabled = off;
        });
    }
    function showResult(note, err, kind) {
        if (!els) return;
        var box = els.callout.querySelector('.qs-result');
        if (!box) return;
        box.classList.remove('qs-result-fail', 'qs-result-wait');
        if (kind === 'wait') { box.classList.add('qs-result-wait'); box.textContent = lrdI18n.names(note || ''); return; }
        if (note) { box.textContent = lrdI18n.names(note); }
        else {
            box.classList.add('qs-result-fail');
            // (why is for the log, in English: logVerdict)
            box.textContent = _t('This step did not take.')
                + (err && lrdI18n.lang() === 'en' ? ' (' + (err.message || err) + ')' : '');
        }
    }

    function render() {
        var step = S.list[S.idx];
        var last = S.idx === S.list.length - 1;
        var offerFull = last && S.name === 'quick';
        els.callout.innerHTML =
            '<div class="qs-arrow"></div>'
            + '<h3>' + esc(titleSaid(step)) + '</h3>'
            + '<p>' + esc(bodySaid(step)) + '</p>'
            + '<div class="qs-result"></div>'
            + '<div class="qs-prog"><span>' + _h('Step {n} of {total}', { n: S.idx + 1, total: S.list.length }) + '</span>'
            + '<span class="qs-hint">' + esc(said(_tk('Enter = {Next}'))) + '</span>'
            + '<label class="qs-jump">' + _h('Go to') + ' <input id="qs-jump" type="number" min="1" max="' + S.list.length
            + '" inputmode="numeric" title="' + _h('Type a step number and press Enter') + '"></label></div>'
            + (offerFull ? '<button class="qs-cta" id="qs-full">'
                + _h('Next: the {guide} guide ›', { guide: guideSaid(TOURS[GUIDES[0]].title) }) + '</button>' : '')
            + '<div class="qs-row">'
            + '  <div class="qs-btns">'
            + '    <button class="qs-skip" id="qs-skip">' + _h('Skip') + '</button>'
            + (S.idx > 0 ? '    <button class="qs-back" id="qs-back">' + esc(_tc('Back', 'guide step')) + '</button>' : '')
            + (step.act ? '    <button class="qs-replay" id="qs-replay" title="' + _h('Play this step again') + '">&#8635;</button>' : '')
            + '    <button class="qs-next" id="qs-next">' + (last ? _h('Done') : _h('Next')) + '</button>'
            + '  </div>'
            + '</div>';
        els.callout.querySelector('#qs-skip').onclick = function () { end(); };
        els.callout.querySelector('#qs-next').onclick = function () {
            // A step that is still running takes no Next: a second click
            // waits for nothing and skips nothing.
            if (S.running) return;
            last ? end() : go(S.idx + 1, { carry: true });
        };
        var back = els.callout.querySelector('#qs-back');
        if (back) back.onclick = function () { if (!S.running) goBack(); };
        var rep = els.callout.querySelector('#qs-replay');
        if (rep) rep.onclick = function () { if (!S.running) replay(); };
        var full = els.callout.querySelector('#qs-full');
        // The Quick Start's last step leads on to the first subject guide.
        if (full) full.onclick = function () { end().then(function () { show(GUIDES[0]); }); };
        // (Go to jumps on Enter alone, onKey: a click on the box's own
        // arrows changes its number, and in an empty box that is step 1)
        // Drawn while the step is still being entered: its buttons stay
        // grayed until it settles (go, runAct).
        setState(S.running ? 'running' : step.act ? 'pending' : 'idle');
        respot();
    }

    // ── shipped snapshots: Go to ahead in one restore ────────────────────
    // src/static/data/tour_snapshots.json (scripts/build_tour_snapshots.py)
    // holds every step's ENTRY snapshot - the scratch show as the step finds
    // it - for each tour, so a Go to ahead is one restore, exactly like Back,
    // and never a run of the steps between (Matt, 2026-09-16: "it needs to
    // just jump straight to it and when it gets there all steps before it
    // have been done ... an instant skip to step, not any waiting"). The
    // file is fetched once, on the first jump ahead, and kept in memory.
    // A tour whose steps changed since the file was built must never land
    // on a stale show: the file carries each tour's signature (see
    // signature()) and is only used when it matches; otherwise the steps
    // between are applied behind the shade (applyAhead).
    var SNAPSHOTS_URL = '/static/data/tour_snapshots.json';
    var fixture = null, fixtureLoad = null;
    function loadSnapshots() {
        if (fixture) return Promise.resolve(fixture);
        if (!fixtureLoad) {
            fixtureLoad = fetch(SNAPSHOTS_URL).then(function (r) { return r.ok ? r.json() : null; })
                .then(function (d) {
                    fixture = d && d.tours && typeof d.tours === 'object' ? d : null;
                    if (!fixture) fixtureLoad = null;
                    return fixture;
                })
                .catch(function () { fixtureLoad = null; return null; });
        }
        return fixtureLoad;
    }
    // FNV-1a over the string, as eight hex digits - small, stable across
    // engines, and the same arithmetic tests/test_tour_snapshots.py can redo.
    function fnv1a(str) {
        var h = 0x811c9dc5;
        for (var i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 0x01000193) >>> 0;
        }
        return ('0000000' + h.toString(16)).slice(-8);
    }
    function appVersion() {
        var m = /\bv(\d+(?:\.\d+)+)/.exec(document.title || '');
        return m ? m[1] : '?';
    }
    // 'v<app version>:<step count>:<fnv1a of "key|title" per step>' - a
    // step added, removed, renamed or reordered, or a new app version,
    // gives a new signature and retires the shipped file for that tour. A
    // guide's prep steps (its demo show) come first, as "prep:key|title":
    // a change to them changes the show every entry snapshot holds.
    function signature(name) {
        var tour = TOURS[name];
        if (!tour) return null;
        var line = function (k) { var s = STEPS[k]; return k + '|' + (s ? s.title : ''); };
        var lines = (tour.prep || []).map(function (k) { return 'prep:' + line(k); })
            .concat(tour.steps.map(line));
        return 'v' + appVersion() + ':' + tour.steps.length + ':' + fnv1a(lines.join('\n'));
    }
    // The shipped entry snapshot of step k of the current tour, or null. An
    // entry is the project itself or an integer into the tour's `unique`
    // list (identical consecutive projects are stored once).
    function shippedSnapshot(t, k) {
        var e = t && Array.isArray(t.steps) ? t.steps[k] : null;
        if (typeof e === 'number') e = Array.isArray(t.unique) ? t.unique[e] : null;
        return e && typeof e === 'object' && Array.isArray(e.layers) ? e : null;
    }
    function shippedSnapshots(name, upTo) {
        return loadSnapshots().then(function (fx) {
            var t = fx && fx.tours ? fx.tours[name] : null;
            if (!t || t.signature !== signature(name)) return null;
            var out = [];
            for (var k = 0; k <= upTo; k++) {
                var s = shippedSnapshot(t, k);
                if (!s) return null;
                out.push(s);
            }
            return out;
        });
    }

    // Go straight to step n (1-based). Back is a restore of that step's
    // entry snapshot. Ahead is the same one restore when the shipped file
    // has this tour: the entry snapshots of every step up to n are adopted
    // as if the steps had been played (so Back from there works the same
    // way), the restore PUT re-seeds the server's id counters above
    // everything in the show, and step n's own before() and act then run
    // at normal pace. Without a matching file (a changed tour, a build
    // whose file was not regenerated, no network) the steps between are
    // APPLIED behind the shade instead - see applyAhead. `opts.apply`
    // forces that path; the snapshot builder drives it.
    function jumpTo(n, opts) {
        opts = opts || {};
        if (!S.visible || S.running) return Promise.resolve();
        n = Math.round(n);
        if (!(n >= 1 && n <= S.list.length) || n === S.idx + 1) return Promise.resolve();
        var i = n - 1;
        if (i < S.idx) return go(i, { restore: S.snaps[i] });
        // A What's New step enters from its own entry state (enterStep).
        if (S.entries) return go(i);
        if (opts.apply) { S.jumpedVia = 'apply'; return applyAhead(n, i); }
        var name = S.name, tokenAt = S.token;
        // Next, Back, Enter and a second Go to wait for the file, and the
        // buttons say so: a Next that looked live here took no click.
        var was = els ? els.callout.getAttribute('data-qs-state') : null;
        S.running = true;
        setState('running');
        return shippedSnapshots(name, i).catch(function () { return null; }).then(function (snaps) {
            S.running = false;
            if (!S.visible || S.token !== tokenAt || S.name !== name) {
                if (S.visible && was) setState(was);
                return;
            }
            if (snaps) {
                for (var k = 0; k <= i; k++) S.snaps[k] = snaps[k];
                S.jumpedVia = 'snapshot';
                return go(i, { restore: snaps[i], frame: true });
            }
            S.jumpedVia = 'apply';
            return applyAhead(n, i);
        });
    }
    // The steps between here and step n are APPLIED, not played: the
    // window is shaded, every pace is zero (ms() is 0 while S.jumping), the
    // callout, ring and hand are hidden, and only the app's own responses
    // are waited for. A step that fails on the way ends the jump there,
    // with its failure shown, so the shade never hides a broken show.
    function applyAhead(n, i) {
        var from = S.idx + 1, total = i - from;
        S.jumping = true;
        S.fast = true;
        document.body.classList.add('qs-jumping');
        hideCursor();
        var chain = Promise.resolve();
        var stopped = false;
        for (var k = from; k < i; k++) {
            (function (k) {
                chain = chain.then(function () {
                    if (!S.visible || stopped) return;
                    fastBanner(_t('Going to step {n}', { n: n }), _t('applying step {n} of {total}', { n: k + 1, total: S.list.length }),
                        (k - from) / Math.max(1, total));
                    return go(k).then(function () {
                        if (els && els.callout.getAttribute('data-qs-state') === 'failed') stopped = true;
                    });
                });
            })(k);
        }
        return chain.then(function () {
            S.jumping = false;
            S.fast = false;
            document.body.classList.remove('qs-jumping');
            fastBanner('');
            if (!S.visible) return;
            if (stopped) { settle(); return; }   // land on the step that failed, its result showing
            return go(i);
        });
    }
    function fastBanner(text, sub, frac) {
        if (!els) return;
        els.fast.innerHTML = '';
        if (text) {
            els.fast.appendChild(document.createTextNode(text));
            var s2 = document.createElement('div'); s2.className = 'qs-fast-sub'; s2.textContent = sub || '';
            var bar = document.createElement('div'); bar.className = 'qs-fast-bar';
            var fill = document.createElement('i'); fill.style.width = Math.round(Math.max(0, Math.min(1, frac || 0)) * 100) + '%';
            bar.appendChild(fill);
            els.fast.appendChild(s2); els.fast.appendChild(bar);
        }
        els.fast.style.display = text ? 'flex' : 'none';
    }

    // ── What's New: guide steps on their own ─────────────────────────────
    // A What's New step runs WITHOUT the steps before it, so it starts from
    // its guide's entry snapshot of that step in the shipped file: the show
    // exactly as the guide hands it to the step, restored the way Go to
    // restores one. Without a matching file (a changed guide, a build whose
    // file was not regenerated, no network) the guide's demo show and its
    // steps before it are applied behind the shade instead (applyEntry), as
    // Go to does.
    function enterStep(i) {
        var e = S.entries[i];
        return shippedSnapshots(e.tour, e.k).catch(function () { return null; }).then(function (snaps) {
            if (snaps) {
                S.jumpedVia = 'snapshot';
                return restoreProject(snaps[e.k], 'Tutorial Step').then(function () { S.entryAt = e; });
            }
            S.jumpedVia = 'apply';
            return applyEntry(e);
        }).catch(function (err) {
            // The step still plays; if its entry state is not there its
            // check says so. The show's state is unknown from here on.
            S.entryAt = null;
            console.warn('QuickStart: entry state failed', err);
        });
    }
    // A guide's whole build, in order: its prep (the demo show), then its
    // own steps. Entry k of the guide is position prep.length + k here.
    function buildList(tour) { return (tour.prep || []).concat(tour.steps); }
    // The guide `e.tour` applied up to its step e.k's entry: from where the
    // show already is when that is the same guide at or before e.k (the
    // step before took), else from a fresh scratch show through the guide's
    // prep. Every pace is zero and only the app's own responses are waited
    // for, as in applyAhead.
    function applyEntry(e) {
        var tour = TOURS[e.tour];
        var list = buildList(tour), base = (tour.prep || []).length;
        var at = S.entryAt;
        var from = at && at.tour === e.tour && at.k <= e.k ? base + at.k : null;
        return applyBehind(list, from, base + e.k, _t('Getting the step ready'), tour.seed)
            .then(function () { S.entryAt = e; },
                  function (err) { S.entryAt = null; throw err; });
    }
    // The steps keys[from..to) applied behind the shade, unseen: from a
    // fresh scratch show built on `seed` first when `from` is null. Every
    // pace is zero (ms() while S.jumping) and only the app's own responses
    // are waited for; a step that does not take stops the apply there.
    function applyBehind(keys, from, to, what, seed) {
        // The steps applied behind the shade open and close their own
        // windows: nothing is held through them.
        S.keep = null;
        S.jumping = true;
        S.fast = true;
        document.body.classList.add('qs-jumping');
        hideCursor();
        var done = function () {
            S.jumping = false;
            S.fast = false;
            document.body.classList.remove('qs-jumping');
            fastBanner('');
        };
        var start = from == null
            ? buildScratch(seed).then(function () { return 0; })
            : Promise.resolve(from);
        return start.then(function (j0) {
            var chain = Promise.resolve();
            for (var j = j0; j < to; j++) {
                (function (j) {
                    chain = chain.then(function () {
                        if (!S.visible) throw new Error('the guide was closed');
                        fastBanner(what, _t('applying step {n} of {total}', { n: j - j0 + 1, total: to - j0 }),
                                   (j - j0) / Math.max(1, to - j0));
                        return applyStep(STEPS[keys[j]]);
                    });
                })(j);
            }
            return chain;
        }).then(done, function (err) { done(); throw err; });
    }
    // ── a guide's own demo show ──────────────────────────────────────────
    // Each subject guide starts from a demo show of its own (owner,
    // 2026-11-11: "each starts from its own demo show, so it stands
    // alone"): the scratch show with its prep applied, the steps of the
    // guides before it that its subject builds on. The shipped file holds
    // that show as the guide's first entry snapshot, so the start is one
    // restore, the way Go to lands; without a matching file the prep is
    // applied behind the shade. A guide with no prep starts on the scratch
    // show itself.
    function enterGuide(name, tour) {
        var prep = tour.prep || [];
        if (!prep.length) { S.startedVia = 'scratch'; return Promise.resolve(); }
        return shippedSnapshots(name, 0).catch(function () { return null; }).then(function (snaps) {
            if (snaps) {
                S.startedVia = 'snapshot';
                return restoreProject(snaps[0], 'Tutorial Start');
            }
            S.startedVia = 'apply';
            return applyBehind(prep, 0, prep.length, _t('Setting up the demo show')).catch(function (e) {
                // Said as what it is: the steps still play, and the first
                // one its demo show is short of fails with its own note.
                S.startedVia = 'failed';
                S.startError = String((e && e.message) || e);
                console.warn('QuickStart: the demo show did not build', e);
            });
        }).then(function () {
            // The demo show is where the guide starts: Undo never takes
            // it back to the scratch show, and nothing its prep opened is
            // left up.
            closeTransients();
            var a = A();
            try { a.resetHistory('Tutorial'); } catch (e) {}
            try { frameWalls(); } catch (e) {}
        });
    }
    // One step applied, unseen: before, the act, its check, after. A step
    // whose check returns no note stops the apply.
    function applyStep(step) {
        var leave = function () {
            passthrough(false);
            if (step.after) { try { step.after(null); } catch (e) { console.warn('QuickStart after()', e); } }
        };
        // From a known state and to a polled verdict, as a played step.
        resetModes();
        return appSettled().then(function () {
            if (step.before) return step.before();
        }).then(function () {
            ensureCalloutHome();
            revealStep(step);
            if (!step.act) return 'idle';
            T.mem = {};
            passthrough(true);
            var failed = null;
            return appSettled().then(function () { return actOf(step); }).catch(function (e) {
                failed = e;
            }).then(function () {
                return appSettled();
            }).then(function () {
                return pollCheck(step, T.mem, null);
            }).then(function (note) {
                if (!note && failed) throw failed;
                return note;
            });
        }).then(function (note) {
            leave();
            if (!note) throw new Error('"' + step.title + '" did not take');
        }, function (e) { leave(); throw e; });
    }

    // "1.5.2" / "v1.5" -> [1, 5, 2] / [1, 5]; null when unparseable.
    function versionParts(v) {
        var m = /^v?(\d+(?:\.\d+)*)/.exec(String(v == null ? '' : v).trim());
        return m ? m[1].split('.').map(Number) : null;
    }
    // Like a sort comparator; a missing part reads as 0 (1.5 = 1.5.0).
    function versionCmp(a, b) {
        var n = Math.max(a.length, b.length);
        for (var i = 0; i < n; i++) {
            var d = (a[i] || 0) - (b[i] || 0);
            if (d) return d;
        }
        return 0;
    }
    // Every guide step key, in guide order: the guides in GUIDES order,
    // each guide's steps in its own order.
    function guideSteps() {
        var out = [];
        GUIDES.forEach(function (g) {
            TOURS[g].steps.forEach(function (k) { if (out.indexOf(k) < 0) out.push(k); });
        });
        return out;
    }
    // Where step `key` plays: its guide and its index there ({tour, k}),
    // or null for a step no guide shows.
    function locate(key) {
        for (var i = 0; i < GUIDES.length; i++) {
            var k = TOURS[GUIDES[i]].steps.indexOf(key);
            if (k >= 0) return { tour: GUIDES[i], k: k };
        }
        return null;
    }
    // The guide step keys, in guide order, whose `since` is newer than
    // `after` and not newer than `upTo` (null: no bound there).
    function newSteps(after, upTo) {
        var lo = after == null ? null : versionParts(after);
        var hi = upTo == null ? null : versionParts(upTo);
        if ((after != null && !lo) || (upTo != null && !hi)) return [];
        return guideSteps().filter(function (k) {
            var s = versionParts(STEPS[k] && STEPS[k].since);
            return !!s && (!lo || versionCmp(s, lo) > 0) && (!hi || versionCmp(s, hi) <= 0);
        });
    }
    // Run guide steps on their own, in guide order: What's New. Each
    // starts from its own guide's entry snapshot (enterStep).
    function startSteps(keys) {
        keys = keys || [];
        var picked = guideSteps().filter(function (k) { return keys.indexOf(k) >= 0; });
        if (!picked.length) return Promise.resolve();
        // Headed by the newest feature version among them: What's New in 1.6.
        var newest = picked.reduce(function (m, k) {
            var p = versionParts(STEPS[k].since);
            return p && (!m || versionCmp(p, m) > 0) ? p : m;
        }, null);
        var entries = picked.map(locate);
        return show('whatsNew', {
            title: 'What&rsquo;s New' + (newest && newest.length >= 2 ? ' in ' + newest[0] + '.' + newest[1] : ''),
            version: newest && newest.length >= 2 ? newest[0] + '.' + newest[1] : null,
            seed: TOURS[entries[0].tour].seed, steps: picked,
            entries: entries
        });
    }

    function leaveCurrent(next) {
        var step = S.idx >= 0 && S.idx < S.list.length ? S.list[S.idx] : null;
        if (step && step.after) { try { step.after(next); } catch (e) { console.warn('QuickStart after()', e); } }
    }

    // ── waiting on the app ───────────────────────────────────────────────
    // `p`, or `onLimit` (a value, or an Error to reject with) once `limit`
    // real milliseconds have passed.
    function withLimit(p, limit, onLimit) {
        var timer = null;
        var cap = new Promise(function (res, rej) {
            timer = setTimeout(function () { onLimit instanceof Error ? rej(onLimit) : res(onLimit); }, limit);
        });
        return Promise.race([Promise.resolve(p), cap]).then(function (v) { clearTimeout(timer); return v; },
                                                            function (e) { clearTimeout(timer); throw e; });
    }
    // Two frames, so what the app just drew is on the page - or 100 ms,
    // where frames are not running (a hidden window).
    function painted() {
        return withLimit(new Promise(function (res) {
            requestAnimationFrame(function () { requestAnimationFrame(function () { res(); }); });
        }), 100, null);
    }
    // Until the app has done what the step asked of it: a debounced undo
    // step landed, every screen PUT and restore PUT answered (their socket
    // echoes follow them), the pull sheet's queue drained, and a frame
    // drawn. Never longer than SETTLE_LIMIT.
    function appSettled() {
        var a = A();
        if (!a) return Promise.resolve();
        // a group change on its way first: its answer brings its undo step
        var p = Promise.resolve(a._groupCommitChain).then(function () {
            if (a._flushPendingSaveState) a._flushPendingSaveState();
            try { if (a._s3dFlushCamera) a._s3dFlushCamera(); } catch (e) {}
            return a._layerSavesSettled ? a._layerSavesSettled() : null;
        });
        return withLimit(p.catch(function () {}), SETTLE_LIMIT, null).then(painted);
    }
    // The step's act, held to ACT_LIMIT: an act that never ends is a step
    // that failed, never a guide that hangs with the input shield up.
    function actOf(step) {
        return withLimit(Promise.resolve().then(function () { return step.act(T); }), ACT_LIMIT,
                         new Error('the step did not finish'));
    }
    // A step's check asked every CHECK_EVERY ms until it returns its note
    // or CHECK_LIMIT passes (null: the step did not take). Asked once was
    // asked too soon on a busy machine: the check that failed at the end
    // of the act passed a quarter second later (1.6.0 QA). Stops early when
    // the guide is ending (Skip or Escape while the step ran).
    function pollCheck(step, mem, token) {
        if (!step.check) return Promise.resolve('Done.');
        var t0 = Date.now();
        return new Promise(function (res) {
            (function poll() {
                var note = null, err = null;
                try { note = step.check(mem); } catch (e) { err = e; }
                if (note) return res(note);
                var over = Date.now() - t0 >= CHECK_LIMIT;
                if (over || S.pendingEnd || !S.visible || (token != null && token !== S.token)) {
                    if (err) console.warn('QuickStart check()', err);
                    return res(null);
                }
                setTimeout(poll, CHECK_EVERY);
            })();
        });
    }

    // Whatever a step can leave ARMED, put down: the right-click menu and
    // the menu bar's menus, the hardware gear popover, a tray sweep, port
    // picks and an unfinished redraw as one, an override edit, the canvas
    // add and menu pop-ups. Dialogs, sheets and the export window are the
    // steps' own business (their before and after hooks), so a step that
    // follows on in the same dialog finds it still up.
    function resetModes() {
        var a = A(), r = R();
        if (!a) return;
        try { a.hideContextMenu(); } catch (e) {}
        hideMenus();
        closePopover();
        try { if (a._traySweepClear) a._traySweepClear(false); } catch (e) {}
        a._sweepSelection = null;
        if (r) { r._sweepPending = null; if (r._removeSweepHud) { try { r._removeSweepHud(); } catch (e) {} } }
        // Ports picked for a redraw as one, and an unfinished one: the
        // step's own snapshot (or the state the step before it handed on)
        // is what stands, so they are just dropped.
        a._portPicks = null;
        a._mergeRedraw = null;
        if (r) r._portPickPending = null;
        // The Header/Footer tab starts each step on Auto, nothing picked.
        a._riggingPicked = null;
        a._riggingGhost = null;
        if (a._riggingToolNow && a._riggingToolNow() === 'custom' && a.setRiggingTool) { try { a.setRiggingTool('auto'); } catch (e) {} }
        if (a._overrideEditing && a.endOverrideEdit) { try { a.endOverrideEdit(); } catch (e) {} }
        if (a.updateOverrideHover) { try { a.updateOverrideHover(false, 0, 0); } catch (e) {} }
        $$('.canvas-add-popup, .canvas-menu-popup').forEach(function (el) { el.remove(); });
    }

    // Enter step i: before(), the callout, the entry snapshot (Back and
    // Replay restore it), then after a beat the act and its check.
    function go(i, opts) {
        opts = opts || {};
        if (i < 0 || i >= S.list.length || S.running) return Promise.resolve();
        var step = S.list[i];
        // Next and Back (opts.carry) hold the windows the step left and
        // the step entered both work in: nothing below closes them, and
        // the step's own before() finds them up (windowsOf).
        var from = S.idx >= 0 && S.idx < S.list.length ? S.list[S.idx] : null;
        S.keep = opts.carry && from && from !== step ? sharedWindows(from, step) : null;
        if (S.keep && !S.keep.length) S.keep = null;
        S.phase = 'enter';
        leaveCurrent(step);
        S.idx = i;
        S.spotEl = null;
        S.running = true;
        setState('running');
        // Every step starts from a known state: nothing armed that a step
        // before it (or this step's own first try) left behind - a redraw
        // or a port pick, an override edit, a sweep - and no menu or
        // popover up. A redraw left armed by a step that failed made the
        // next two steps fail, and the replay button never got it back
        // (1.6.0 QA).
        resetModes();
        var ui = opts.restore ? S.ui[i] : null;
        var chain = Promise.resolve();
        var entered = false;
        if (opts.restore) {
            chain = chain.then(function () { return restoreProject(opts.restore, 'Tutorial Back'); }).then(function () {
                if (S.entries) S.entryAt = S.entries[i];
            });
        } else if (S.entries) {
            entered = true;
            chain = chain.then(function () { return enterStep(i); });
        }
        return chain.then(function () {
            return appSettled();
        }).then(function () {
            // A held window reads the show the restore put back.
            if (S.keep && (opts.restore || entered)) refreshHeld();
            // Back and the replay button put the step's view tab back with
            // its project; before() then sets what the step itself needs.
            if (ui && ui.mode && ui.mode !== mode()) switchView(ui.mode);
            if (step.before) { try { return step.before(); } catch (e) { console.warn('QuickStart before()', e); } }
        }).then(function () {
            return step.before ? sleep(ms(260)) : null;
        }).then(function () {
            // The step is set up: from here its act, and the next change,
            // close what they close.
            S.keep = null;
            // A show restored from the shipped file is framed the way the
            // steps before this one would have left it: the walls in the
            // view the step just switched to (buildScratch frames the same
            // way at the start; a Back keeps the framing the person had).
            if (opts.frame || entered) { try { frameWalls(); } catch (e) {} }
            // What this step shows is on screen before it is rung: the
            // panel its target lives in open, every fold above it undone,
            // and the right sidebar open so the callout has its spot.
            ensureCalloutHome();
            revealStep(step);
            render();
            S.snaps[i] = snapshot();
            S.ui[i] = { mode: mode() };
            if (!step.act) {
                hideCursor();
                // Settled once the box has slid to its spot (whenStill).
                return whenStill().then(function () {
                    S.running = false;
                    S.phase = 'settled';
                    setState('idle');
                    return afterStep();
                });
            }
            return runAct(step);
        });
    }

    function runAct(step) {
        var actAt = Date.now();
        S.running = true;
        T.mem = {};
        setState('running');
        passthrough(true);
        showCursor();
        var token = ++S.token;
        var err = null;
        return appSettled().then(function () {
            return sleep(ms(500));
        }).then(function () {
            // The canvas may have re-framed a beat after the callout was
            // placed (a view switch resizes it); ring the target where it is
            // now and move the box only if it has come to cover it - once,
            // before the cursor starts, so the act itself never shoves it.
            settle();
            S.phase = 'act';
            followRing();
            return actOf(step);
        }).catch(function (e) {
            err = e;
            console.warn('QuickStart: step "' + step.title + '" failed:', e);
        }).then(function () {
            if (token !== S.token) return null;   // the tour ended under us
            badge('');
            press(false);
            // The verdict waits for the app (its saves, their echoes, a
            // frame) and then asks the check until it answers or
            // CHECK_LIMIT passes: never once, at the instant the act ends.
            return appSettled().then(function () { return pollCheck(step, T.mem, token); });
        }).then(function (note) {
            if (token !== S.token) return;   // the tour ended under us
            passthrough(false);
            badge('');
            press(false);
            showResult(note, err);
            settle();
            // The verdict is in; the step is settled, and Next live, once
            // the box has slid to wherever settle() put it.
            return whenStill().then(function () { return note; });
        }).then(function (note) {
            if (token !== S.token) return;   // the tour ended under us
            S.running = false;
            S.phase = 'settled';
            setState(note ? 'done' : 'failed');
            logVerdict(step, note, err, Date.now() - actAt);
            // The step took on its own entry state: the show holds the next
            // step's entry in the same guide. A step that took on an entry that was
            // NOT reached (applyEntry stopped on the way, the step played
            // anyway) proves nothing about the show: the next What's New
            // step must not carry on from it. It did, and "Put the distro
            // on the service" then found no distro (1.6.0 QA: the apply
            // fallback failed 3 runs in 4).
            if (S.entries) {
                var e = S.entries[S.idx], at = S.entryAt;
                S.entryAt = note && at && at.tour === e.tour && at.k === e.k ? { tour: e.tour, k: e.k + 1 } : null;
            }
            return afterStep();
        });
    }

    // One line per step that ran: passed, or failed with the step's key,
    // what it looks for, whether that is on the page, the view and the
    // error, so a failing guide step is found in the log without a rerun.
    function logVerdict(step, note, err, took) {
        var key = (S.keys && S.keys[S.idx]) || null;
        var where = { guide: S.name, step: key, n: S.idx + 1, of: S.list.length, ms: took };
        if (S.logStats) S.logStats[note ? 'passed' : 'failed'] += 1;
        if (note) {
            glog('guide_step_passed', where, 'info',
                 'Guide ' + S.name + ' step ' + (S.idx + 1) + ' (' + key + ') passed in ' + took + ' ms');
            return;
        }
        var sel = null;
        try { sel = typeof step.target === 'function' ? step.target() : step.target; } catch (e) { sel = null; }
        var found = false;
        try { found = !!stepTargetEl(step); } catch (e) { found = false; }
        var box = els && els.callout ? els.callout.querySelector('.qs-result') : null;
        var why = err ? String(err.message || err).slice(0, 200) : 'its check never answered';
        where.title = String(step.title || '').replace(/<[^>]*>/g, '').slice(0, 80);
        where.target = sel ? String(sel).slice(0, 120) : null;
        where.targetFound = found;
        where.view = mode();
        where.error = why;
        if (box && box.textContent) where.shown = lrdI18n.toEnglish(box.textContent).slice(0, 160);
        glog('guide_step_failed', where, 'error',
             'Guide ' + S.name + ' step ' + (S.idx + 1) + ' (' + key + ') FAILED after ' + took + ' ms: ' + why
             + (sel ? '; looked for ' + String(sel).slice(0, 80) + (found ? ' (on the page)' : ' (not on the page)') : '')
             + '; view ' + where.view);
    }

    function afterStep() {
        if (S.pendingEnd) { var e = S.pendingEnd; S.pendingEnd = null; return end().then(e.resolve); }
    }

    function goBack() {
        if (S.idx <= 0) return;
        var i = S.idx - 1;
        return go(i, { restore: S.snaps[i], carry: true });
    }
    function replay() {
        return go(S.idx, { restore: S.snaps[S.idx] });
    }

    // Escape leaves the tour - only while no act is running (the app's own
    // Escape cancels drags, sweeps and popovers, and an act must never lose
    // its gesture to the tour).
    // Enter is Next once a step has settled (Done on the last step); in the
    // Go-to box it jumps to the typed step. Escape leaves the tour. Neither
    // does anything while an act runs, so an act's own Enter (typing a name
    // and committing it) is never mistaken for the person's.
    function onKey(e) {
        if (!S.visible || S.running) return;
        if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            var jump = els && els.callout.querySelector('#qs-jump');
            if (jump && e.target === jump) {
                if (jump.value) jumpTo(Number(jump.value));
                else jump.blur();
                return;
            }
            S.idx === S.list.length - 1 ? end() : go(S.idx + 1, { carry: true });
            return;
        }
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        end();
    }

    // ── the scratch show and the way back ────────────────────────────────
    function lsKeys(prefix) {
        var out = [];
        try {
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (k && k.indexOf(prefix) === 0) out.push({ k: k, v: localStorage.getItem(k) });
            }
        } catch (e) {}
        return out;
    }
    var SHEET_PREFIXES = ['lrd_data_cable_sheet_', 'lrd_cable_sheet_'];
    // While a tour runs the SERVER holds the scratch show, so the captured
    // world is also stashed here: a reload or a crash mid-tour must not cost
    // the user their project. Cleared on a clean exit; read back on boot.
    var STASH_KEY = 'lrd_tour_saved_world';

    // Whose stash it is. Every tab of this browser shares the stash
    // (localStorage), but only one of them runs the guide. The app is a
    // live service (owner, 2026-11-09): a second tab joins the show as it
    // stands, and while a guide ran in the first, the second found the
    // stash at boot and put the person's project back on the server in
    // the middle of that guide. So the guide's page keeps a pulse beside
    // its stash while it holds it, and marks it gone as the page goes. A
    // page that finds a stash with a live pulse not its own leaves it
    // alone and watches: the guide that owns it puts the world back when
    // it ends. Only when that page is gone (closed, or crashed and quiet
    // past STASH_QUIET_MS) does a watching page put it back, after
    // STASH_HAND_ON_MS, so the owning tab's own reload takes it back first.
    // A page loading after the owner went puts it back at once: it may be
    // that reload, or the next launch, and either is the person's page now.
    var STASH_BEAT_KEY = 'lrd_tour_saved_world_beat';
    var STASH_TAB_KEY = 'lrd_tour_tab';
    var STASH_BEAT_MS = 1000;
    // A browser slows the timers of a tab left in the background to one a
    // minute, so a quiet pulse means a dead page only well past that.
    var STASH_QUIET_MS = 90000;
    var STASH_HAND_ON_MS = 4000;
    var stashPage = 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    var stashTabMem = null;
    var stashBeatTimer = null;
    var stashWatchTimer = null;
    // This tab's mark: it outlives the tab's own reload (sessionStorage).
    function stashTab() {
        try {
            var t = sessionStorage.getItem(STASH_TAB_KEY);
            if (!t) { t = stashPage; sessionStorage.setItem(STASH_TAB_KEY, t); }
            return t;
        } catch (e) {
            if (!stashTabMem) stashTabMem = stashPage;
            return stashTabMem;
        }
    }
    function readStashBeat() {
        try {
            var raw = localStorage.getItem(STASH_BEAT_KEY);
            var b = raw ? JSON.parse(raw) : null;
            return b && typeof b.page === 'string' && typeof b.at === 'number' ? b : null;
        } catch (e) { return null; }
    }
    function writeStashBeat(gone) {
        try {
            localStorage.setItem(STASH_BEAT_KEY, JSON.stringify({
                tab: stashTab(), page: stashPage, at: Date.now(), gone: !!gone
            }));
        } catch (e) { /* no storage: no stash either */ }
    }
    function startStashBeat() {
        writeStashBeat(false);
        if (stashBeatTimer) return;
        stashBeatTimer = setInterval(function () { writeStashBeat(false); }, STASH_BEAT_MS);
    }
    function stopStashBeat() {
        if (stashBeatTimer) { clearInterval(stashBeatTimer); stashBeatTimer = null; }
        var b = readStashBeat();
        if (b && b.page === stashPage) {
            try { localStorage.removeItem(STASH_BEAT_KEY); } catch (e) {}
        }
    }
    // The page holding the stash goes (closed, reloaded, navigated away).
    window.addEventListener('pagehide', function () { if (stashBeatTimer) writeStashBeat(true); });
    // and comes back from the browser's page cache, its guide still up
    window.addEventListener('pageshow', function (e) { if (e.persisted && stashBeatTimer) writeStashBeat(false); });
    // Is the stash another page's, still in use? A pulse of this page's
    // own is never another's. A page that was already up when the owner
    // went (`watching`) gives the owner's tab its moment to reload first.
    function stashHeldElsewhere(watching) {
        var b = readStashBeat();
        if (!b || b.page === stashPage) return false;
        var age = Date.now() - b.at;
        if (!b.gone) return age < STASH_QUIET_MS;
        return !!watching && b.tab !== stashTab() && age < STASH_HAND_ON_MS;
    }
    // A page that left another page's stash alone: once that page is gone
    // with the stash still there, put the world back here.
    function watchHeldStash() {
        if (stashWatchTimer) return;
        stashWatchTimer = setInterval(function () {
            if (S.visible || S.running || S.saved) return;
            if (!readStash()) { clearInterval(stashWatchTimer); stashWatchTimer = null; return; }
            if (stashHeldElsewhere(true)) return;
            clearInterval(stashWatchTimer);
            stashWatchTimer = null;
            recoverStash();
        }, 1000);
    }

    // Preferences are shared state a step can write (the binder's title
    // block checkbox, screen order, sheet size are preferences), so the tour
    // carries the server's copy and the app's caches and puts them back.
    function capturePrefs() {
        var a = A();
        var local = null;
        try { local = localStorage.getItem('appPreferences'); } catch (e) {}
        return j('GET', '/api/preferences').catch(function () { return null; }).then(function (server) {
            return {
                server: server,
                cache: a._serverPreferences ? JSON.parse(JSON.stringify(a._serverPreferences)) : null,
                local: local
            };
        });
    }
    function restorePrefs(p) {
        var a = A();
        if (!p) return Promise.resolve();
        try {
            if (p.local == null) localStorage.removeItem('appPreferences');
            else localStorage.setItem('appPreferences', p.local);
        } catch (e) {}
        a._serverPreferences = p.cache ? JSON.parse(JSON.stringify(p.cache)) : a._serverPreferences;
        a._binderLogoImage = null;
        if (!p.server || typeof p.server !== 'object') return Promise.resolve();
        return j('GET', '/api/preferences').catch(function () { return null; }).then(function (now) {
            if (now && a._canonicalJson(now) === a._canonicalJson(p.server)) return null;
            return j('PUT', '/api/preferences', p.server);
        }).then(function () {
            // The cache the app reads through getPreferences() follows the
            // server's copy, whatever a step's write left in it.
            a._serverPreferences = JSON.parse(JSON.stringify(p.server));
        });
    }
    // The guide runs on the SHIPPED Preferences, never the person's. A new
    // screen (initializeLayerDefaults), service (addService), distro
    // (addDistro), a screen's breakout on the server and a new show's
    // cable stock all start from Preferences, and the guide's walls,
    // service and distros are new: a 10-bit, 50 Hz, 30 Hz or Low Latency
    // preference cut the practice screens into other ports, and a 230/400
    // distro system gave the guide's service a system its 120/208 distro
    // could not join (1.6.0 QA). One switch covers every object the guide
    // makes, by hand or through the app's own buttons. The person's own
    // were captured with the world (capturePrefs) and go back first thing
    // when the guide ends (restoreWorld) or after a reload (recoverStash).
    function guidePreferences() {
        var a = A();
        // Only what can be put back is switched: no captured copy, no switch.
        var held = S.saved && S.saved.prefs;
        if (!held || !held.server || typeof held.server !== 'object') return Promise.resolve();
        var shipped = a.getPreferencesDefaults();
        a._serverPreferences = JSON.parse(JSON.stringify(shipped));
        return j('PUT', '/api/preferences', shipped).catch(function (e) {
            console.warn('QuickStart: the shipped preferences were not set', e);
        });
    }

    function captureWorld() {
        var a = A(), r = R();
        if (a._flushPendingSaveState) a._flushPendingSaveState();
        var w = {
            project: snapshot(),
            history: a.history, historyIndex: a.historyIndex,
            mode: mode(),
            sheets: SHEET_PREFIXES.reduce(function (acc, p) { return acc.concat(lsKeys(p)); }, []),
            exportOpen: exportOpen(),
            currentLayerId: a.currentLayer ? a.currentLayer.id : null,
            zoom: r ? r.zoom : null, panX: r ? r.panX : 0, panY: r ? r.panY : 0,
            tray: captureTray(),
            panels: capturePanels(),
            layout: window.LRD_LAYOUT ? window.LRD_LAYOUT.rings() : null,
            notes: notesCollapsed(),
            idm: captureIdm(),
            logView: lsGet(LOG_VIEW_KEY),
            output: outputChoice(),
            // the Preferences tab the person had: the guide's steps open
            // other tabs, and the window reopened on the guide's last one
            prefsTab: a._prefsTab || null,
            prefs: null
        };
        return capturePrefs().then(function (p) {
            w.prefs = p;
            stashWorld(w);
            return w;
        });
    }
    function stashWorld(w) {
        try {
            localStorage.setItem(STASH_KEY, JSON.stringify({
                project: w.project, mode: w.mode, sheets: w.sheets, prefs: w.prefs,
                tray: w.tray, panels: w.panels, layout: w.layout, currentLayerId: w.currentLayerId,
                notes: w.notes, idm: w.idm, logView: w.logView, at: Date.now()
            }));
            startStashBeat();
        } catch (e) { /* a project too big for the stash still restores on exit */ }
    }
    function clearStash() {
        try { localStorage.removeItem(STASH_KEY); } catch (e) {}
        stopStashBeat();
    }
    function readStash() {
        try {
            var raw = localStorage.getItem(STASH_KEY);
            var w = raw ? JSON.parse(raw) : null;
            return w && w.project && Array.isArray(w.project.layers) ? w : null;
        } catch (e) { return null; }
    }

    // Boot: a stash means a tour never ended - the server still holds its
    // scratch show. Put the user's project back before anything else.
    function recoverStash() {
        var w = readStash();
        if (!w) return Promise.resolve(false);
        // This page's own guide is up and the stash is its own: a guide
        // started before the boot got here (Help opened at once) stashed
        // it a moment ago, and putting it back now would pull the
        // person's project in under the running guide.
        if (S.visible || S.saved) return Promise.resolve(false);
        if (stashHeldElsewhere()) {
            // Another page's guide is running on it: that guide puts the
            // world back when it ends. Watch, in case that page dies first.
            watchHeldStash();
            return Promise.resolve(false);
        }
        var a = A();
        // A guide running on a page in another browser or on a tablet
        // holds the show (routes_project): this stash goes back once it
        // has ended, never over its demo show.
        return j('GET', '/api/guide').catch(function () { return null; }).then(function (g) {
            var mine = a && typeof a.launchPageId === 'function' ? a.launchPageId() : null;
            if (g && g.page && g.page !== mine) {
                watchHeldStash();
                return false;
            }
            return putStashBack(w);
        });
    }
    function putStashBack(w) {
        var a = A();
        // a guide of this page's own came up while the server was asked
        if (S.visible || S.saved) return Promise.resolve(false);
        // This page puts it back now: its pulse tells any other page that
        // looks meanwhile to leave it alone.
        startStashBeat();
        // The person's Preferences first: the guide ran on the shipped
        // ones (guidePreferences), and their project comes back under
        // their own.
        return restorePrefs(w.prefs).then(function () {
            return restoreProject(w.project, 'Tour Recovery');
        }).then(function () {
            try {
                SHEET_PREFIXES.forEach(function (p) { lsKeys(p).forEach(function (e) { localStorage.removeItem(e.k); }); });
                (w.sheets || []).forEach(function (e) { localStorage.setItem(e.k, e.v); });
            } catch (e) {}
            restore3d();
            if (w.mode) switchView(w.mode);
            if (w.currentLayerId != null) {
                var l = a.project.layers.find(function (x) { return x.id === w.currentLayerId; });
                if (l) a.selectLayer(l);
            }
            restoreLayout(w.layout);
            restoreTray(w.tray);
            if (typeof w.notes === 'boolean') setNotesCollapsed(w.notes);
            restorePanels(w.panels);
            restoreIdm(w.idm);
            if ('logView' in w) restoreLogView(w.logView);
            a.resetHistory('Recovered');
            // compared with what the person last saved, not the demo show
            if (typeof a._readSavedShow === 'function') a._readSavedShow();
            try { a.updateUI(); } catch (e) {}
            try { a.renderHardwareDock(); } catch (e) {}
            if (R()) { R().fitToView(); }
            clearStash();
            if (typeof a._toast === 'function') {
                a._toast(_t('Your project was put back after an interrupted guide.'), false, 6000);
            }
            return true;
        }).catch(function (e) {
            console.warn('QuickStart: recovery failed', e);
            // left for the next page to try
            stopStashBeat();
            return false;
        });
    }

    // Everything transient a step may have left standing: its armed modes
    // (resetModes) and every dialog, sheet and window.
    function closeTransients() {
        var a = A();
        if (!a) return;
        resetModes();
        a._dockFlagOpen = false;
        var bal = $('#balance-modal'); if (bal) bal.remove();
        closePrefs();
        var pp = $('#preset-picker-modal'); if (pp) pp.style.display = 'none';
        if (typeof a.closeStartPage === 'function') a.closeStartPage();
        hideMenus();
        closePullSheet();
        closeLabels();
        closeAssistant();
        closeExport();
        closeOutput();
        closeLogs();
        closeStrandsWindow();
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    }

    // Adopt `saved` as the project, the way undo does: locally first, then
    // the restore PUT (sequenced behind in-flight layer PUTs), then the
    // hardware tree and the assignment re-read from the server.
    function restoreProject(saved, label) {
        var a = A(), r = R();
        if (a._flushPendingSaveState) a._flushPendingSaveState();
        a.project = JSON.parse(JSON.stringify(saved));
        a.dedupeProjectLayers('tutorial_restore');
        // The restored world's multi numbers are the ones in force again.
        try { if (a._resetMultiBaseline) a._resetMultiBaseline(); } catch (e) {}
        // The Hue slider is measured from the colors being replaced.
        try { if (a._qpProjectChanged) a._qpProjectChanged(); } catch (e) {}
        var cur = a.currentLayer ? a.project.layers.find(function (l) { return l.id === a.currentLayer.id; }) : null;
        a.currentLayer = cur || a.project.layers[0] || null;
        a.selectedLayerIds = new Set(a.currentLayer ? [a.currentLayer.id] : []);
        try { a.updateCustomFlowUI(); } catch (e) {}
        try { a.updateCustomPowerUI(); } catch (e) {}
        try { a._refreshPowerPanelsAfterRestore(); } catch (e) {}
        try { a.loadLayerToInputs(); } catch (e) {}
        try { a.syncRasterFromProject(); } catch (e) {}
        var entry = { project: a.project, action: label };
        // keepPristine: the world going back is the user's own, taken before
        // the guide touched anything. A guide run on the fresh startup
        // project (the first-run guide) must hand it back still pristine,
        // or the startup screen stops following Preferences after the guide.
        return Promise.resolve(a._syncRestoredProject(entry, label, { keepPristine: true })).then(function () {
            return a.refreshProcessors();
        }).then(function () {
            return a.refreshPortAssignment();
        }).then(function () {
            a._circuitTailCache = null;
            try { a.renderLayers(); } catch (e) {}
            try { if (a.renderBeaches) a.renderBeaches(); } catch (e) {}
            try { a.renderHardwareDock(); } catch (e) {}
            try { a.loadLayerToInputs(); } catch (e) {}
            if (r) r.render();
        });
    }

    function restoreWorld(w) {
        var a = A(), r = R();
        closeTransients();
        // The person's Preferences first: the guide ran on the shipped
        // ones (guidePreferences), and their project comes back under
        // their own.
        return restorePrefs(w.prefs).then(function () {
            return restoreProject(w.project, 'Tutorial Exit');
        }).then(function () {
            a.history = w.history;
            a.historyIndex = w.historyIndex;
            a._prefsTab = w.prefsTab || null;
            // The person's own "unsaved" again, on the server too.
            if (typeof a._noteUnsavedState === 'function') a._noteUnsavedState();
            try {
                SHEET_PREFIXES.forEach(function (p) { lsKeys(p).forEach(function (e) { localStorage.removeItem(e.k); }); });
                w.sheets.forEach(function (e) { localStorage.setItem(e.k, e.v); });
            } catch (e) {}
            restore3d();
            if (w.mode) switchView(w.mode);
            if (w.currentLayerId != null) {
                var l = a.project.layers.find(function (x) { return x.id === w.currentLayerId; });
                if (l) a.selectLayer(l);
            }
            if (r && w.zoom) { r.zoom = w.zoom; r.panX = w.panX; r.panY = w.panY; }
            restoreLayout(w.layout);
            restoreTray(w.tray);
            setNotesCollapsed(w.notes);
            restorePanels(w.panels);
            restoreIdm(w.idm);
            restoreLogView(w.logView);
            setOutputChoice(w.output || { view: 'pixel-map' });
            closeTransients();
            var em = $('#export-modal');
            if (em) em.style.display = w.exportOpen ? 'block' : 'none';
            try { a.updateUI(); } catch (e) {}
            try { a.renderHardwareDock(); } catch (e) {}
            if (r) r.render();
            clearStash();
        });
    }

    // The scratch show: a blank project through the real API (the PUT
    // repairs; its returned body is what the app adopts), one screen, the
    // tour's own prerequisites stamped on it, history reset.
    function buildScratch(seed) {
        var a = A(), r = R();
        seed = seed || {};
        closeTransients();
        if (a._flushPendingSaveState) a._flushPendingSaveState();
        // A cable sheet left up on the person's own multi (per distro id
        // and number, in localStorage) would come up on the demo's strip of
        // the same id - a strip with its sheet up has no chips to drag. The
        // flags are captured (SHEET_PREFIXES) and go back on exit.
        SHEET_PREFIXES.forEach(function (p) { lsKeys(p).forEach(function (e) { lsPut(e.k, null); }); });
        return j('GET', '/api/project').then(function (proj) {
            proj.name = seed.name || 'Demo Show';
            // The guides are written in feet - the lengths they type and
            // the words they say - so the scratch show is a feet show
            // whatever the person's own is (it goes back on exit).
            proj.cableUnit = 'ft';
            proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
            proj.beaches = []; proj.snakes = [];
            delete proj.services;
            delete proj.fiberCables;
            delete proj.port_assignments;
            delete proj.binder;
            delete proj.next_processor_seq;
            proj.next_group_seq = 1; proj.next_beach_seq = 1;
            // A 12 x 6 wall of 200 px cabinets beside a second one needs a
            // raster wider than 1080p; a 5K raster holds the whole show.
            proj.raster_width = 5120; proj.raster_height = 2880;
            proj.show_raster_width = 5120; proj.show_raster_height = 2880;
            // ONE canvas, the scratch show's own. The person's canvases
            // stayed in the scratch show until 1.6.0 QA: on a show with
            // four, the demo walls sat inside canvases stacked over each
            // other and "Cabinets across screens" dragged on one of the
            // person's canvases instead of the walls.
            var c1 = (proj.canvases || [])[0] || {};
            proj.canvases = [{
                id: c1.id || 'c1', name: 'Canvas 1', color: c1.color || '#4A90E2',
                workspace_x: 0, workspace_y: 0,
                raster_width: 5120, raster_height: 2880,
                show_raster_width: 5120, show_raster_height: 2880,
                data_flow_perspective: 'front', power_perspective: 'front',
                visible: true
            }];
            proj.active_canvas_id = proj.canvases[0].id;
            proj.data_flow_perspective = 'front';
            proj.power_perspective = 'front';
            // the other pages follow it onto the demo show (app-core
            // _onProjectReplaced) and say a guide is running here
            return j('PUT', '/api/project?reason=guide', proj);
        }).then(function () {
            return j('POST', '/api/layer/add', Object.assign({
                name: 'DEMO WALL', offset_x: 0, offset_y: 0,
                columns: 8, rows: 5, cabinet_width: 128, cabinet_height: 128
            }, seed.wall || {}));
        }).then(function () {
            return j('GET', '/api/project');
        }).then(function (p) {
            // the person's saves before the guide were of their own show:
            // an echo of one landing now is dropped (app-core
            // _noteShowReplaced)
            if (a._noteShowReplaced) a._noteShowReplaced();
            a.project = p;
            a.dedupeProjectLayers('tutorial_seed');
            var full = JSON.parse(JSON.stringify(a.project.layers[0]));
            a._fillLayerDefaults(full);
            SEED_FILLED.forEach(function (k) {
                if (a.project.layers[0][k] === undefined) a.project.layers[0][k] = full[k];
            });
            a.selectLayer(a.project.layers[0]);
            // The tour's prerequisites, stamped AFTER what is unset was
            // filled in from the preferences (SEED_FILLED) and written through
            // so the server holds the same screen. Its processing is the
            // practice screens' (PRACTICE_PROCESSING), not the preferences'.
            var fields = Object.assign({ powerVoltage: 208, powerAmperage: 20, panelWatts: 200 },
                                       PRACTICE_PROCESSING, seed.layer || {});
            var l = a.project.layers[0];
            Object.keys(fields).forEach(function (k) { l[k] = fields[k]; });
            // A screen always carries a breakout its voltage allows.
            if (typeof a.normalizePowerBreakout === 'function') a.normalizePowerBreakout(l);
            a.updateLayers([l]);
            return a.refreshProcessors();
        }).then(function () {
            return a.refreshPortAssignment();
        }).then(function () {
            a._circuitTailCache = null;
            try { a.syncRasterFromProject(); } catch (e) {}
            try { a.updateUI(); } catch (e) {}
            try { if (a.refreshSocaRuns) a.refreshSocaRuns(); } catch (e) {}
            try { a.renderLayers(); } catch (e) {}
            try { if (a.renderBeaches) a.renderBeaches(); } catch (e) {}
            try { a.renderHardwareDock(); } catch (e) {}
            try { a.loadLayerToInputs(); } catch (e) {}
            a.resetHistory('Tutorial');
            // The tray and the side panels for the demo, then the walls
            // framed in the canvas they leave.
            seedLayout();
            seedTray();
            seedPanels();
            try { a.renderHardwareDock(); } catch (e) {}
            frameWalls();
        });
    }

    // ── show / end ───────────────────────────────────────────────────────
    // `custom` is a tour built on the fly ({ title, seed, steps, entries }):
    // What's New (startSteps).
    function show(name, custom) {
        var tour = custom || TOURS[name];
        if (!tour) return Promise.resolve();
        // A guide started while the last one is still putting the person's
        // world back waits for it: started at once, its scratch show was
        // overwritten by that restore, and it captured the scratch show as
        // the world to put back, so leaving it lost the person's project.
        if (S.ending) return S.ending.then(function () { return show(name, custom); });
        // A guide running on another page, in any browser or on a tablet,
        // holds the show (the server says which page: app-core
        // _guideRunningElsewhere). One guide at a time.
        var a0 = A();
        if (!S.visible && a0 && typeof a0._refuseWhileGuideElsewhere === 'function'
                && a0._refuseWhileGuideElsewhere('guide')) {
            return Promise.resolve();
        }
        // A stash this page does not hold is the person's world from a
        // guide in another tab. Started over it, this guide would stash
        // that guide's scratch show in its place, and the person's project
        // would be lost. A guide running elsewhere is finished there; one
        // whose page is gone is put back first.
        if (!S.saved && readStash()) {
            if (stashHeldElsewhere()) {
                var a1 = A();
                if (a1 && typeof a1._toast === 'function') {
                    a1._toast(_t('A guide is running in another window. Finish it there first.'), true, 5000);
                }
                watchHeldStash();
                return Promise.resolve();
            }
            return recoverStash().then(function (back) {
                // Not put back (the server refused it): no guide over it.
                if (!back && readStash()) return;
                return show(name, custom);
            });
        }
        if (!els) build();
        // The ghost cursor starts from the middle of the window, not from
        // the corner it is born in, so the first act's travel reads as a
        // hand reaching from where a person would be looking.
        if (!cur.shown) setCursor(window.innerWidth / 2, window.innerHeight / 2);
        if (S.visible) leaveCurrent(null);
        S.name = name;
        S.list = tour.steps.map(function (k) {
            var s = STEPS[k];
            if (!s) throw new Error('QuickStart: no step "' + k + '"');
            return s;
        });
        S.snaps = [];
        S.ui = [];
        S.idx = -1;
        S.home = null;
        S.jumpedVia = null;
        S.keys = tour.steps.slice();
        S.entries = tour.entries ? tour.entries.slice() : null;
        S.entryAt = null;
        S.startedVia = null;
        S.startError = null;
        S.visible = true;
        S.logStats = { passed: 0, failed: 0, at: Date.now() };
        glog('guide_started', { guide: name, steps: S.list.length }, 'info',
             'Guide started: ' + String(tour.title || name).replace(/&[a-z]+;/g, "'") + ', ' + S.list.length + ' steps');
        els.catch.style.display = 'block';
        els.spot.style.display = 'block';
        els.callout.style.display = 'block';
        els.callout.innerHTML = '<h3>' + esc(tourSaid(tour)) + '</h3><p>' + _h('Setting up a scratch show…') + '</p>';
        setState('running');
        setSpot(null);
        place({ center: true });
        S.running = true;
        var seeded = (S.saved ? Promise.resolve(S.saved) : captureWorld()).then(function (w) {
            S.saved = w;
            return guidePreferences();
        }).then(function () {
            return buildScratch(tour.seed || {});
        }).then(function () {
            // A subject guide's own demo show (What's New's steps each
            // enter their own, enterStep).
            if (!custom) return enterGuide(name, tour);
        });
        return seeded.catch(function (e) {
            console.warn('QuickStart: scratch show failed', e);
        }).then(function () {
            S.running = false;
            return go(0);
        });
    }

    function end() {
        if (!els || !S.visible) return Promise.resolve();
        if (S.running) {
            if (S.pendingEnd) return S.pendingEnd.promise;
            var p = {};
            p.promise = new Promise(function (res) { p.resolve = res; });
            S.pendingEnd = p;
            return p.promise;
        }
        S.token++;
        S.keep = null;
        S.phase = null;
        var stats = S.logStats || { passed: 0, failed: 0, at: Date.now() };
        S.logStats = null;
        glog('guide_ended', { guide: S.name, at: S.idx + 1, of: S.list.length, passed: stats.passed,
                              failed: stats.failed, finished: S.idx === S.list.length - 1,
                              ms: Date.now() - stats.at },
             stats.failed ? 'warn' : 'info',
             'Guide ended: ' + S.name + ' at step ' + (S.idx + 1) + ' of ' + S.list.length + ', '
             + stats.passed + ' passed, ' + stats.failed + ' failed');
        leaveCurrent(null);
        S.visible = false;
        S.running = true;   // no re-entry while the world goes back
        hideCursor();
        els.catch.style.display = 'none';
        els.spot.style.display = 'none';
        els.callout.style.display = 'none';
        passthrough(false);
        // The menus go now, not when the world goes back: that lands a beat
        // later and again after the restore, and shut the menu a person
        // had just opened (Skip, then Help straight away).
        hideMenus();
        S.exiting = true;
        var saved = S.saved;
        S.saved = null;
        S.idx = -1;
        S.list = [];
        S.snaps = [];
        S.ui = [];
        S.keys = [];
        S.entries = null;
        S.entryAt = null;
        var chain = saved ? sleep(ms(300)).then(function () { return restoreWorld(saved); }) : Promise.resolve();
        var ending = chain.catch(function (e) {
            console.warn('QuickStart: restore failed', e);
        }).then(function () {
            S.running = false;
            S.exiting = false;
            if (S.ending === ending) S.ending = null;
        });
        S.ending = ending;
        return ending;
    }

    // ── 1.6: the 3D tab, Output to Display, the IDM Locator, the checklist ──
    // The person's own state these steps touch that is NOT on the project
    // (the project itself comes back whole on exit): the Notes panel's
    // fold, the IDM Locator's next-mark style and color (kept per viewer
    // in localStorage), the Output to Display dialog's view (the
    // dialog keeps them between openings), and the 3D view's camera, which
    // is this machine's within one project - restore3d makes the next 3D
    // sync take the restored project's own camera, units and grid again.
    var IDM_STYLE_KEY = 'lrdIdmMarkStyle', IDM_COLOR_KEY = 'lrdIdmMarkColor';   // app-idm-locator.js
    var IDM_POINTER_KEY = 'lrdIdmPointer', IDM_SIDE_KEY = 'lrdIdmListSide';
    function notesCollapsed() { var n = $('#notes-panel'); return !n || n.classList.contains('collapsed'); }
    // The panel's own toggle (app-wiring.js), so its arrow follows.
    function setNotesCollapsed(v) {
        if (notesCollapsed() === !!v) return;
        var b = $('#notes-toggle');
        if (b) b.click();
    }
    function idmState() { var a = A(); return a && typeof a._idmState === 'function' ? a._idmState() : null; }
    function captureIdm() {
        var st = idmState();
        return { style: st ? st.style : null, color: st ? st.color : null,
                 pointerOn: st ? st.pointerOn : null, side: st ? st.side : null,
                 lsStyle: lsGet(IDM_STYLE_KEY), lsColor: lsGet(IDM_COLOR_KEY), lsPointer: lsGet(IDM_POINTER_KEY),
                 lsSide: lsGet(IDM_SIDE_KEY) };
    }
    function restoreIdm(v) {
        var a = A(), st = idmState();
        if (!v) return;
        if (st && v.style) st.style = v.style;
        if (st && v.color) st.color = v.color;
        if (st && typeof v.pointerOn === 'boolean') st.pointerOn = v.pointerOn;
        if (st && v.side) { st.side = v.side; st.listKey = ''; }
        lsPut(IDM_STYLE_KEY, v.lsStyle);
        lsPut(IDM_COLOR_KEY, v.lsColor);
        lsPut(IDM_POINTER_KEY, v.lsPointer);
        lsPut(IDM_SIDE_KEY, v.lsSide);
        if (a && typeof a._idmSyncToolbar === 'function') { try { a._idmSyncToolbar(); } catch (e) {} }
        if (a && typeof a._idmSyncPad === 'function') { try { a._idmSyncPad(); } catch (e) {} }
    }
    function restore3d() {
        var a = A(), st = a && a._s3d;
        if (st) { a._s3dDropPendingCamera(); st.epoch = null; if (a._s3dPickCorner) a._s3dPickCorner(null); }
    }
    function outputModal() { return $('#output-display-modal'); }
    function outputOpen() { var m = outputModal(); return !!m && m.style.display !== 'none'; }
    function closeOutput() {
        if (held('output')) return;
        var a = A();
        if (outputOpen() && a && typeof a.closeOutputDisplayDialog === 'function') a.closeOutputDisplayDialog();
    }
    function outputChoice() {
        var m = outputModal();
        if (!m) return null;
        var v = m.querySelector('#output-display-view');
        return { view: v ? v.value : 'pixel-map' };
    }
    function setOutputChoice(c) {
        var m = outputModal(), a = A();
        if (!m || !c) return;
        var v = m.querySelector('#output-display-view');
        if (v) v.value = c.view;
        if (a && typeof a._outputDisplayUpdateNote === 'function') { try { a._outputDisplayUpdateNote(); } catch (e) {} }
    }
    // Only this screen selected (the 3D panel and the IDM Locator's module
    // fields edit the selection), the Screens list and the views told.
    function only(l) {
        var a = A();
        if (!a || !l) return;
        var sel = a.selectedLayerIds;
        if (!a.currentLayer || a.currentLayer.id !== l.id || !sel || sel.size !== 1) {
            a.selectLayer(l);
            try { a.renderLayers(); } catch (e) {}
        }
        if (typeof a._s3dRefreshPanel === 'function') { try { a._s3dRefreshPanel(); } catch (e) {} }
        if (R()) R().render();
    }
    function s3dDebug() { var a = A(); try { return a && a._s3dDebug ? a._s3dDebug() : null; } catch (e) { return null; } }
    // The 3D view is up: the drawing library in and every screen on the
    // stage (or the library in without WebGL - the panel still places).
    function s3dReady() {
        var d = s3dDebug();
        if (!d || !d.active || !d.loaded) return null;
        if (!d.webgl) return d;
        return d.screens.length >= screens().length ? d : null;
    }
    function open3d() {
        switchView('3d');
        return T.wait(s3dReady, 10000).then(function () { return T.pause(120); });
    }
    function placed(l) { return (l && l.stage3d) || {}; }
    // The height the Y field shows for a screen: its bottom edge, or its
    // footer's (app-stage3d.js _s3dShownOf).
    function s3dShownY(l) {
        var a = A();
        if (!l || !a || !a._s3dShownOf) return null;
        try { return a._s3dShownOf(l, a._s3dPlacementOf(l)).y; } catch (e) { return null; }
    }
    // The client point of a screen's center on the stage, as drawn now.
    function stagePoint(l) {
        var d = s3dDebug();
        var e = d && l ? d.screens.find(function (s) { return s.id === l.id; }) : null;
        return e && e.at ? { x: e.at[0], y: e.at[1] } : null;
    }
    // A press in the 3D viewport: the view listens for pointer events
    // (app-stage3d.js _s3dWireViewport), on its own canvas and the window.
    function stagePress(t, pt) {
        var cv = $('#s3d-canvas');
        if (!cv || !pt) return Promise.reject(new Error('the 3D view is not drawn'));
        var init = { bubbles: true, cancelable: true, view: window, clientX: pt.x, clientY: pt.y,
                     button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true };
        return t.hover(pt).then(function (p) {
            press(true);
            cv.dispatchEvent(new PointerEvent('pointerdown', Object.assign({ buttons: 1 }, init)));
            return t.pause(70).then(function () {
                cv.dispatchEvent(new PointerEvent('pointerup', Object.assign({ buttons: 0 }, init)));
                ripple(p.x, p.y);
                press(false);
                return t.pause(PACE.rest);
            });
        });
    }
    // A drag in the 3D viewport with any button (0 left, 1 middle) and
    // modifiers: pointerdown on its canvas, the moves and the release
    // reaching the window as a mouse's do (app-stage3d-nav.js).
    function stageDrag(t, from, to, init, badgeText) {
        var cv = $('#s3d-canvas');
        if (!cv || !from || !to) return Promise.reject(new Error('the 3D view is not drawn'));
        init = init || {};
        var button = init.button || 0;
        var held = button === 1 ? 4 : (button === 2 ? 2 : 1);
        var ev = function (x, y, b, btn) {
            return { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y,
                     button: btn, buttons: b, pointerId: 1, pointerType: 'mouse', isPrimary: true,
                     shiftKey: !!init.shiftKey, ctrlKey: !!init.ctrlKey, altKey: !!init.altKey, metaKey: !!init.metaKey };
        };
        return t.hover(from, { badge: badgeText || '' }).then(function (p) {
            press(true);
            cv.dispatchEvent(new PointerEvent('pointerdown', ev(p.x, p.y, held, button)));
            return t.pause(PACE.dragPress).then(function () {
                return animateTo(to.x, to.y, function (x, y) {
                    cv.dispatchEvent(new PointerEvent('pointermove', ev(x, y, held, -1)));
                }, PACE.dragTravel);
            }).then(function () {
                cv.dispatchEvent(new PointerEvent('pointerup', ev(to.x, to.y, 0, button)));
                press(false);
                ripple(to.x, to.y);
                return t.pause(PACE.dragRest);
            });
        });
    }
    // A press on a 3D panel figure dragged `dx` px sideways and let go, as
    // a mouse does it (app-stage3d-panel.js listens on the field).
    function fieldDrag(t, sel, dx, badgeText) {
        var input = $(sel);
        var f = input && input.closest('.s3d-field');
        if (!f) return Promise.reject(new Error('fieldDrag: no field ' + sel));
        var ev = function (x, y, b, btn) {
            return { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y,
                     button: btn, buttons: b, pointerId: 1, pointerType: 'mouse', isPrimary: true };
        };
        return t.hover(sel, { badge: badgeText || 'Drag' }).then(function (p) {
            press(true);
            f.dispatchEvent(new PointerEvent('pointerdown', ev(p.x, p.y, 1, 0)));
            return t.pause(PACE.dragPress).then(function () {
                return animateTo(p.x + dx, p.y, function (x, y) {
                    f.dispatchEvent(new PointerEvent('pointermove', ev(x, y, 1, -1)));
                }, PACE.dragTravel);
            }).then(function () {
                f.dispatchEvent(new PointerEvent('pointerup', ev(p.x + dx, p.y, 0, 0)));
                press(false);
                ripple(p.x + dx, p.y);
                return t.pause(PACE.dragRest);
            });
        });
    }
    // The camera has landed: no glide (a view button, F, Home, a
    // double-click) still under way.
    function s3dLanded() { var a = A(), st = a && a._s3d; return !!st && !st.glide; }
    function s3dHandles() { var a = A(); try { return a && a._s3dHandlesDebug ? a._s3dHandlesDebug() : null; } catch (e) { return null; } }
    function camAngle(c) {
        return c ? Math.atan2(c.position[0] - c.target[0], c.position[2] - c.target[2]) * 180 / Math.PI : null;
    }
    function camDist(c) {
        return c ? Math.hypot(c.position[0] - c.target[0], c.position[1] - c.target[1], c.position[2] - c.target[2]) : null;
    }
    function idmField() { var a = A(); return (a && a.project && a.project.idmField) || {}; }
    function idmMarks(l) { return (l && l.idm && l.idm.marks) || {}; }
    function idmText(l, key) {
        var a = A(), d = a && a._idmDescribe ? a._idmDescribe(l, key) : null;
        return d ? d.text : (l ? l.name : _t('the screen'));
    }
    function openIdm() {
        switchView('idm');
        only(wall2());
        frameWalls();
    }
    // The client point of one module's center (key "col,row,mx,my"): the
    // module's workspace rectangle (canvas-idm.js idmModuleRects) through
    // the view's zoom and pan, the walk cabinetPoint makes for a cabinet.
    function modulePoint(l, key) {
        var r = R();
        if (!r || !l || typeof r.idmModuleRects !== 'function') return null;
        var m = r.idmModuleRects(function (x) { return x.id === l.id; }).find(function (x) { return x.key === key; });
        if (!m) return null;
        var wx = m.x + m.w / 2, wy = m.y + m.h / 2;
        var rect = r.canvas.getBoundingClientRect();
        return { x: rect.left + wx * r.zoom + r.panX, y: rect.top + wy * r.zoom + r.panY, worldX: wx, worldY: wy };
    }
    // A click on a module of the IDM Locator's view: the press and release
    // the canvas hears (canvas-input.js), so the app's own marking runs.
    function clickModule(t, l, key) {
        var pt = modulePoint(l, key);
        if (!pt) return Promise.reject(new Error('module ' + key + ' is not on the view'));
        return t.hover(pt).then(function () {
            press(true);
            t.canvasDown(pt);
            return t.pause(90);
        }).then(function () {
            t.canvasUp(pt);
            press(false);
            ripple(pt.x, pt.y);
            return t.wait(function () {
                var live = screens().find(function (x) { return x.id === l.id; });
                return !!idmMarks(live)[key];
            });
        }).then(function () { return t.pause(PACE.rest); });
    }
    // The modules the IDM steps mark: one in color, one with an X, and the
    // one the arrow keys reach (right three times, then down) and Space marks.
    var MARK_COLOR = '1,1,0,0', MARK_X = '3,2,1,1', MARK_KEYS = '1,0,0,1';
    function idmRows() { return $$('#idm-list .idm-row'); }
    // The rows on the Swapped list under it (owner, 2026-11-24).
    function idmSwappedRows() { return $$('#idm-swapped-list .idm-row'); }
    // A screen's Rows from, as its heading's switch shows it.
    function idmRowsOn(layerId) {
        var b = $('#idm-list [data-idm-rows][data-idm-layer="' + layerId + '"][aria-pressed="true"]');
        return b ? b.dataset.idmRows : null;
    }
    function idmPhoneOpen() { var m = $('#idm-phone-modal'); return !!m && m.style.display !== 'none'; }
    function closeIdmPhone() {
        var a = A();
        if (idmPhoneOpen() && a && typeof a.closeIdmPhoneDialog === 'function') a.closeIdmPhoneDialog();
    }
    // Swap mode, as the project holds it (app-idm-locator.js _idmSwapNow).
    function idmSwap() { var a = A(); return a && typeof a._idmSwapNow === 'function' ? a._idmSwapNow() : { on: false }; }
    // The swap list's Front / Back switch, read off the tab.
    function idmSide() { var st = idmState(); return st ? st.side : 'front'; }
    function checklist() { var a = A(); return (a && a.project && a.project.notesChecklist) || []; }

    // ── the step library ─────────────────────────────────────────────────
    // ONE action per step. `target` is the selector the spotlight rings (a
    // function when it names hardware minted during the tour); `place` the
    // callout's side; `body` one or two sentences in the user's terms.
    // `since` names the app version that brought the feature a step shows
    // ('1.5.0', '1.5.2'); steps older than 1.5 carry none.
    // Each guide's intro and outro are made with the guides (GUIDE_DEFS).
    var STEPS = {
        introQuick: {
            title: _tk('Welcome to LED Raster Designer'), center: true,
            body: _tk('Watch a wall get built, wired and exported on a scratch project. Your own project is put back when you leave, and you can skip at any time.'),
            before: function () { switchView('pixel-map'); }
        },
        projectName: {
            target: '#project-name', place: 'bottom', title: _tk('Name the project'),
            body: _tk('Type the show&rsquo;s name here. It names every export and the binder&rsquo;s title block.'),
            before: function () { switchView('pixel-map'); },
            act: function (t) { return t.type('#project-name', 'Demo Show', { enter: true }); },
            check: function () { return A().project.name === 'Demo Show' ? _t('The project is called Demo Show.') : null; }
        },
        cabinetSize: {
            target: '#cabinet-width', ring: ['#cabinet-width', '#cabinet-height'], place: 'right', title: _tk('Cabinet size'),
            avoid: ['#cabinet-width', '#cabinet-height'],
            body: _tk('The pixel size of one cabinet, width then height. Every cabinet on the wall takes it.'),
            before: function () { switchView('pixel-map'); },
            act: function (t) {
                return t.type('#cabinet-width', '200').then(function () {
                    return t.type('#cabinet-height', '200');
                }).then(function () {
                    return t.wait(function () {
                        var w = wall();
                        return w && Number(w.cabinet_width) === 200 && Number(w.cabinet_height) === 200
                            && w.panels && w.panels[0] && Number(w.panels[0].width) === 200;
                    });
                }).then(function (ok) {
                    // Said in full when it does not take (1.7.0 CI: once, with
                    // nothing to go on): what the screen holds, what the fields
                    // show, and how many saves are still on their way.
                    if (!ok) {
                        var w = wall(), a = A();
                        var pending = (a && a._inflightLayerPuts ? a._inflightLayerPuts.size : 0)
                            + (a && a._layerPutChains ? a._layerPutChains.size : 0);
                        var f = function (id) { var el = document.getElementById(id); return el ? el.value : '?'; };
                        throw new Error('the screen holds ' + (w ? w.cabinet_width + ' x ' + w.cabinet_height
                            + ', first panel ' + (w.panels && w.panels[0] ? w.panels[0].width : '?') : 'no screen')
                            + '; the fields show ' + f('cabinet-width') + ' x ' + f('cabinet-height')
                            + '; ' + pending + ' saves on their way');
                    }
                    frameWalls();
                });
            },
            check: function () {
                var w = wall();
                return w && Number(w.cabinet_width) === 200 && Number(w.cabinet_height) === 200
                    ? _t('Each cabinet is 200 × 200 px.') : null;
            }
        },
        // The panel saved on the screen (1.6.0, app-screen-info.js
        // updateLayerFromInputs, app-presets.js catalogPanelModelFields): a
        // pick from the panel library fills Screen Info's Panel field, and
        // a typed name names a panel of your own. The cabinet step just
        // typed its pixels by hand, which forgets any saved panel, so the
        // demo wall names its own here; the pull sheet's panel rows print it.
        panelName: {
            since: '1.6.0',
            target: '#panel-model-name', place: 'right', title: _tk('Name the panel'),
            avoid: ['#panel-model-name'],
            body: _tk('{Panel} is the cabinet as the pull sheet names it. A pick from the panel library fills it in; for a panel of your own, type its name.'),
            before: function () { switchView('pixel-map'); },
            act: function (t) {
                return t.type('#panel-model-name', 'Demo Panel', { enter: true }).then(function () {
                    return t.wait(function () { var w = wall(); return w && w.panelModelName === 'Demo Panel'; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the screen did not take the panel name');
                    return t.pause(PACE.rest);
                });
            },
            check: function () {
                var w = wall();
                if (!w || w.panelModelName !== 'Demo Panel') return null;
                var types = A().pullPanelTypes(w);
                return _t('{screen} hangs {panel}: the pull sheet counts its cabinets by that name, and a half tile as {half}.',
                    { screen: w.name || _t('The screen'), panel: types.none, half: types.height });
            }
        },
        // The start page a launch opens on (1.6.0, app-start-page.js):
        // New project, Open file… and the Recent Files list. A recent file
        // with a known path is read from disk again (app-logs-recent.js), so
        // it opens as last saved. The step opens the page over the scratch
        // show, points at New project, and closes it with nothing chosen.
        startPage: {
            since: '1.6.0',
            target: function () { return startPageUp() ? '#start-page-modal .start-page-content' : '#btn-open'; },
            place: 'right', title: _tk('The start page'),
            body: _tk('The app opens on a start page: {New project}, {Open file&hellip;}, or a show from your recent files. A recent show is read from its file, so it opens as you last saved it.'),
            // Opened before the callout is placed, so the callout sits
            // beside the page rather than under it.
            before: function () {
                switchView('pixel-map');
                var a = A();
                if (a && a.openStartPage && !startPageUp()) a.openStartPage('guide');
            },
            act: function (t) {
                return t.wait(function () { return startPageUp() && $('#start-page-new'); }, 4000).then(function (btn) {
                    if (!btn) throw new Error('the start page did not open');
                    return null;
                }).then(function () {
                    return t.pause(PACE.opened);
                });
            },
            check: function () {
                var n = $('#start-page-new'), o = $('#start-page-open');
                return startPageUp() && n && o && n.textContent === _t('New project')
                    ? _t('{New project} opens the panel library, {Open file…} is {File} > Open, and {Recent} lists the shows you saved or opened, newest first.') : null;
            },
            after: function () { var a = A(); if (a && a.closeStartPage) a.closeStartPage(); }
        },
        // The panel a new project starts with (1.6.0, app-presets.js
        // maybeOpenStartupPicker): File > New, and New on the start page,
        // open the panel library first, and the pick makes the first
        // screen, its name in the Panel field. The step opens the same
        // chooser over the scratch show to show it, and closes it with
        // nothing changed.
        startPanel: {
            since: '1.6.0',
            target: '#btn-new', place: 'bottom', title: _tk('Pick a panel to start'),
            body: _tk('A new project opens the panel library first. The panel you pick makes the first screen and names it in {Panel}; {Cancel} starts with no screens.'),
            before: function () { switchView('pixel-map'); },
            act: function (t) {
                return t.hover('#btn-new').then(function (p) {
                    ripple(p.x, p.y);
                    A().openPresetPicker({ mode: 'startup' });
                    return t.wait(function () { return pickerOpen() && $('#panel-catalog-list .panel-catalog-row'); }, 6000);
                }).then(function (row) {
                    if (!row) throw new Error('the panel library did not load');
                    return t.spot($('#preset-picker-modal .modal-content')).then(function () {
                        return t.pause(PACE.opened);
                    });
                });
            },
            check: function () {
                var title = $('#preset-picker-title');
                return pickerOpen() && A()._pickerMode === 'startup' && title && title.textContent === _t('Choose a panel')
                    ? _t('{File} > New opens this: pick a panel, and {Use Panel} makes Screen1 of it.') : null;
            },
            after: function () { closePicker(); }
        },
        // Add Screen with nothing picked (1.6.0, app-presets.js
        // _lastScreenPanelData): the new screen hangs the last screen's
        // panel, and the line at the chooser's foot names it. The step
        // opens Add Screen over the demo wall the Panel step named and
        // closes it with nothing added.
        sameAsLast: {
            since: '1.6.0',
            target: function () { return pickerOpen() ? '#preset-picker-summary' : '#layers-list .canvas-add-btn'; },
            place: 'top', title: _tk('Add Screen copies the last panel'),
            body: _tk('{Add Screen} with nothing picked makes a screen of the last screen&rsquo;s panel. The line at the foot says which panel that is.'),
            window: 'picker:add',
            before: function () { switchView('pixel-map'); },
            act: function (t) {
                return openAddPicker(t).then(function () {
                    return t.wait(function () {
                        var s = $('#preset-picker-summary');
                        return pickerOpen() && s && s.dataset.copies === 'last' ? s : null;
                    }, 6000);
                }).then(function (s) {
                    if (!s) throw new Error('Add Screen did not offer the last screen panel');
                    return t.spot(s).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                var s = pickerOpen() ? $('#preset-picker-summary') : null;
                var last = s && s.dataset.copies === 'last' ? A()._lastScreenLayer() : null;
                return last ? _t('With nothing picked, the new screen hangs {panel}, the panel on {screen}.',
                    { panel: A()._lastScreenPanelText(last), screen: last.name || _t('the last screen') }) : null;
            },
            after: function () { closePicker(); }
        },
        // Average power in the panel library (1.6.0, app-presets.js
        // _panelWattsText): the max every power figure is planned on, and
        // the sheet's average beside it where the sheet gives one. The step
        // opens the screen chooser, finds a panel whose sheet gives both,
        // and closes the chooser with nothing added.
        avgPower: {
            since: '1.6.0',
            target: function () { return $(AVG_ROW) ? AVG_ROW : '#layers-list .canvas-add-btn'; },
            place: 'left', title: _tk('Average power in the library'),
            avoid: ['#panel-catalog-search'],
            body: _tk('The panel library shows a panel&rsquo;s average power beside its max where the spec sheet gives one. Power is still planned on the max.'),
            window: 'picker:add',
            before: function () { switchView('pixel-map'); },
            act: function (t) {
                return openAddPicker(t).then(function () {
                    return t.wait(function () { return pickerOpen() && $('#panel-catalog-list .panel-catalog-row'); }, 6000);
                }).then(function (row) {
                    if (!row) throw new Error('the panel library did not load');
                    return t.type('#panel-catalog-search', 'BP2V2');
                }).then(function () {
                    return t.wait(function () { return $(AVG_ROW); }, 4000);
                }).then(function (row) {
                    if (!row) throw new Error('the library has no Black Pearl BP2V2');
                    return t.spot(row).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                var row = pickerOpen() ? $(AVG_ROW) : null;
                var m = row && /(\d+(?:\.\d+)?)W max · (\d+(?:\.\d+)?)W avg/.exec(inEnglish(row.textContent));
                return m ? _t('The BP2V2 reads {max}W max · {avg}W avg; a screen of them is planned at {max} W a panel.', { max: m[1], avg: m[2] }) : null;
            },
            after: function () { closePicker(); }
        },
        gridSize: {
            target: '#screen-columns', ring: ['#screen-columns', '#screen-rows'], place: 'right', title: _tk('Columns and rows'),
            avoid: ['#screen-columns', '#screen-rows'],
            body: _tk('How many cabinets wide and tall the wall is. The wall redraws as each number lands.'),
            before: function () { switchView('pixel-map'); },
            act: function (t) {
                return t.type('#screen-columns', '12').then(function () {
                    return t.type('#screen-rows', '6');
                }).then(function () {
                    return t.wait(function () { var w = wall(); return w && w.panels && w.panels.length === 72; });
                }).then(function () { frameWalls(); });
            },
            check: function () {
                var w = wall();
                return w && w.panels && w.panels.length === 72 ? _t('{columns} × {rows} = {n} cabinets.', { columns: 12, rows: 6, n: 72 }) : null;
            }
        },
        fit: {
            target: '#btn-fit', place: 'bottom', title: _tk('Fit'),
            body: _tk('{Fit} frames the whole canvas in the window. Scroll to zoom and Space+drag to pan from there.'),
            before: function () { switchView('pixel-map'); },
            act: function (t) { return t.click('#btn-fit').then(function () { return t.pause(300); }); },
            check: function () {
                var w = wall(), r = R();
                if (!w || !r) return null;
                var a = T.cabinetPoint(w, { index: 0, raw: true });
                var b = T.cabinetPoint(w, { index: w.panels.length - 1, raw: true });
                var rect = r.canvas.getBoundingClientRect();
                var inside = function (p) { return p && p.x >= rect.left && p.x <= rect.right && p.y >= rect.top && p.y <= rect.bottom; };
                return inside(a) && inside(b) ? _t('The whole wall is in view.') : null;
            }
        },
        blankCabinet: {
            target: '#main-canvas', place: 'top', title: _tk('Blank a cabinet'),
            body: _tk('Alt+click a cabinet on the {Pixel Map} and it goes blank: a hole in the wall for a non-rectangular shape.'),
            // Fit just framed the whole raster; the wall comes back to
            // working size for the steps that read its cabinets.
            before: function () { switchView('pixel-map'); frameWalls(); },
            act: function (t) {
                var w = wall();
                var pt = t.cabinetPoint(w, { index: 14 });
                return t.hover(pt, { badge: 'Alt' }).then(function () {
                    press(true);
                    t.canvasDown(pt, { altKey: true });
                    return t.pause(90);
                }).then(function () {
                    t.canvasUp(pt, { altKey: true });
                    press(false);
                    ripple(pt.x, pt.y);
                    return t.wait(function () { var l = wall(); return l && l.panels.some(function (p) { return p.hidden; }); });
                }).then(function () { return t.pause(PACE.rest); });
            },
            check: function () {
                var w = wall();
                var n = w ? w.panels.filter(function (p) { return p.hidden; }).length : 0;
                return n === 1 ? _t('One cabinet is blanked; the wall keeps its numbering around it.') : null;
            }
        },
        // Quick Palettes (1.7.0, app-quick-palettes.js): a pair on the wall,
        // then a press on the Hue slider. A native slider does not move for
        // the guide's mouse events, so the press plays the slider's own:
        // the pointer down, the value as the cursor glides, the release.
        quickPalettes: {
            since: '1.7.0',
            target: '#quick-palettes-panel', place: 'right', title: _tk('Quick Palettes'),
            avoid: ['#quick-palette-swatches', '#quick-palette-hue'],
            body: _tk('Click a pair to color the selected screens, and drag {Hue} to turn the pairs and the screens together. {Preferences} &gt; {Palettes} keeps eight of your own.'),
            before: function () {
                switchView('pixel-map');
                var a = A(), w = wall();
                if (w && (!a.currentLayer || a.currentLayer.id !== w.id)) a.selectLayer(w);
            },
            act: function (t) {
                return t.click('#quick-palette-4').then(function () {
                    return t.hover('#quick-palette-hue');
                }).then(function (p) {
                    var s = $('#quick-palette-hue');
                    var from = parseInt(s.value, 10) || 0;
                    var to = t.mem.hue = from + 60;
                    var box = s.getBoundingClientRect();
                    var dx = (box.width - 10) * 60 / 360;
                    var moveTo = function (v) {
                        if (String(v) === s.value) return;
                        s.value = String(v);
                        s.dispatchEvent(new Event('input', { bubbles: true }));
                    };
                    press(true);
                    s.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
                    return t.pause(PACE.dragPress).then(function () {
                        return animateTo(p.x + dx, p.y, function (x) {
                            moveTo(from + Math.round((x - p.x) / dx * 60));
                        }, PACE.dragTravel);
                    }).then(function () {
                        moveTo(to);
                        s.dispatchEvent(new Event('change', { bubbles: true }));
                        s.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
                        press(false);
                        return t.pause(PACE.dragRest);
                    });
                }).then(function () {
                    return t.wait(function () { return STEPS.quickPalettes.check(t.mem); });
                }).then(function (ok) {
                    // Said in full when it does not take (once in a demo
                    // show built behind the shade under heavy load, with
                    // nothing to go on): the slider, the wall's pair and
                    // the pair the panel shows pressed.
                    if (ok) return;
                    var s = $('#quick-palette-hue'), w = wall();
                    var on = $('#quick-palette-swatches [aria-pressed="true"]');
                    throw new Error('Hue reads ' + (s ? s.value : '?') + ' against ' + t.mem.hue
                        + '; the wall is ' + (w ? JSON.stringify([w.color1, w.color2]) : 'gone')
                        + '; pressed: ' + (on ? on.title : 'none'));
                });
            },
            check: function (mem) {
                var s = $('#quick-palette-hue');
                return s && Number(s.value) === mem.hue && $('#quick-palette-swatches [aria-pressed="true"]')
                    ? _t('The wall took a pair, and {Hue} turned it and the eight by {n}°.', { n: mem.hue }) : null;
            }
        },
        cabinetIdStyle: {
            target: 'input[name="cabinet-id-style"][value="row-col"]', place: 'right', title: _tk('Cabinet ID view'),
            avoid: ['[data-mode="cabinet-id"]', 'input[name="cabinet-id-style"][value="row-col"]'],
            body: _tk('{Cabinet ID} numbers every cabinet for the install crew. Pick the numbering style the crew reads.'),
            act: function (t) {
                return t.click('[data-mode="cabinet-id"]').then(function () {
                    return t.click('input[name="cabinet-id-style"][value="row-col"]');
                }).then(function () {
                    return t.wait(function () { var w = wall(); return w && w.cabinetIdStyle === 'row-col'; });
                });
            },
            check: function () {
                var w = wall();
                return mode() === 'cabinet-id' && w && w.cabinetIdStyle === 'row-col'
                    ? _t('Cabinets now read 1,1  1,2  1,3 across each row.') : null;
            }
        },
        showLook: {
            target: '#main-canvas', place: 'top', title: _tk('Show Look view'),
            avoid: ['[data-mode="show-look"]'],
            body: _tk('{Show Look} is the real stage layout. Shift+drag a screen to put it where it stands; {Data} and {Power} follow this layout.'),
            act: function (t) {
                return t.click('[data-mode="show-look"]').then(function () {
                    var w = wall();
                    t.mem.x = Number(w.showOffsetX != null ? w.showOffsetX : w.offset_x) || 0;
                    var pt = t.cabinetPoint(w, { index: 0 });
                    // 150 px of the canvas at any zoom: past 200 the wall
                    // stands on the second screen, which goes 200 px beside
                    // it on Pixel Map (addScreen)
                    var c = R().canvas, scale = R().zoom * c.getBoundingClientRect().width / c.width;
                    var dx = Math.max(24, Math.round(150 * scale));
                    return t.hover(pt, { badge: 'Shift' }).then(function () {
                        press(true);
                        t.canvasDown(pt, { shiftKey: true });
                        return t.pause(PACE.dragPress);
                    }).then(function () {
                        return t.canvasGlide({ x: pt.x + dx, y: pt.y }, { shiftKey: true });
                    }).then(function () {
                        return t.pause(PACE.dragHover);
                    }).then(function () {
                        t.canvasUp({ x: pt.x + dx, y: pt.y }, { shiftKey: true });
                        press(false);
                        return t.wait(function () { var l = wall(); return l && Number(l.showOffsetX) !== t.mem.x; });
                    }).then(function () { return t.pause(PACE.dragRest); });
                });
            },
            check: function (mem) {
                var w = wall();
                return w && Number(w.showOffsetX) !== mem.x
                    ? _t('DEMO WALL moved stage right; its {Pixel Map} position is untouched.') : null;
            }
        },
        processing: {
            target: '#processor-type', place: 'right', title: _tk('Data view and processing'),
            avoid: ['[data-mode="data-flow"]', '#processor-type'],
            body: _tk('{Data} plans the signal. {Processing} sets the pixels a port carries and the ports required, and it is the platform wall: a screen lands only on gear it matches.'),
            act: function (t) {
                return t.click('[data-mode="data-flow"]').then(function () {
                    return t.select('#processor-type', 'novastar-coex-1g');
                }).then(function () {
                    return t.wait(function () { var w = wall(); return w && w.processorType === 'novastar-coex-1g'; });
                });
            },
            check: function () {
                var w = wall();
                if (!w || w.processorType !== 'novastar-coex-1g') return null;
                var sel = $('#processor-type');
                var name = sel && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent.trim() : 'NovaStar COEX 1G';
                var req = $('#ports-required') ? $('#ports-required').textContent.trim() : '?';
                return _t('{processing}. Ports required: {n}.', { processing: name, n: req });
            }
        },
        flowPattern: {
            target: '.flow-pattern-btn[data-pattern="tl-v"]:not(.power-flow-pattern-btn)', place: 'right', title: _tk('Flow pattern'),
            body: _tk('The top row of patterns are snakes: each row or column runs back the other way. This one starts top-left and runs down each column.'),
            before: function () { switchView('data-flow'); },
            act: function (t) {
                return t.click('.flow-pattern-btn[data-pattern="tl-v"]:not(.power-flow-pattern-btn)').then(function () {
                    return t.wait(function () { var w = wall(); return w && w.flowPattern === 'tl-v'; });
                });
            },
            check: function () {
                var w = wall();
                return w && w.flowPattern === 'tl-v' ? _t('Ports now run top-left, vertical first.') : null;
            }
        },
        // The Z patterns (tl-h-z ...), the row under the snakes. The step
        // picks the Z twin of the wall's top-left vertical snake, reads the
        // walk (every column a port moves into starts again at the top),
        // and puts the wall back on the snake so the rest of the guide runs
        // on the map it always has.
        zPattern: {
            since: '1.6.0',
            target: '.flow-pattern-btn[data-pattern="tl-v-z"]:not(.power-flow-pattern-btn)', place: 'right', title: _tk('Z patterns'),
            body: _tk('The row under the snakes holds the Z patterns: every row or column starts again from the same side, the way a cable goes back to the start. This one starts top-left and reads every column from the top.'),
            before: function () { switchView('data-flow'); },
            act: function (t) {
                var sel = function (p) { return '.flow-pattern-btn[data-pattern="' + p + '"]:not(.power-flow-pattern-btn)'; };
                return t.click(sel('tl-v-z')).then(function () {
                    return t.wait(function () { var w = wall(); return w && w.flowPattern === 'tl-v-z'; });
                }).then(function () {
                    // Every cabinet that opens a new column inside a port is
                    // on the top row: no column ran back up.
                    var w = wall();
                    var a = (A().calculatePortAssignments(w) || []);
                    t.mem.zTop = a.every(function (x, i) {
                        var prev = a[i - 1];
                        return !prev || prev.port !== x.port || prev.panel.col === x.panel.col || x.panel.row === 0;
                    });
                    return t.click(sel('tl-v'));
                }).then(function () {
                    return t.wait(function () { var w = wall(); return w && w.flowPattern === 'tl-v'; });
                });
            },
            check: function (mem) {
                var w = wall();
                if (!mem.zTop || !w || w.flowPattern !== 'tl-v') return null;
                return _t('On the Z pattern every column started at the top. The wall is back on top-left, vertical first.');
            }
        },
        // Port order (layer.portNumberOrder): shown only where Organized
        // cuts a row into more than one port, so the step adds a screen
        // whose rows are 8 cabinets of 512 x 256 on NovaStar Armor, 5 to a
        // port: each row is a port of 5 and a port of 3.
        portNumbers: {
            since: '1.6.0',
            target: '#port-number-order-row', place: 'right', title: _tk('Port order'),
            avoid: ['#port-number-down'],
            body: _tk('A row too long for one port is cut into ports of whole cabinets. {Across first} numbers them along each row; {Down first} numbers down one section, so port 2 sits under port 1, then starts the next section.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('data-flow'); },
            act: function (t) {
                var a = A();
                // low on the canvas: LEFTOVERS (redrawAsOne) stands between
                // it and the demo wall
                var spot = canvasSpot(8 * 512, 2 * 256, true);
                var find = function () {
                    return (a.project.layers || []).find(function (x) { return x.id === t.mem.layer; }) || null;
                };
                return j('POST', '/api/layer/add', {
                    name: 'LONG ROWS', columns: 8, rows: 2,
                    cabinet_width: 512, cabinet_height: 256,
                    offset_x: spot.x, offset_y: spot.y
                }).then(function (layer) {
                    practiceScreen(layer);
                    layer.processorType = 'novastar-armor';
                    layer.flowPattern = 'tl-h';
                    layer.portMappingMode = 'organized';
                    a.upsertProjectLayer(layer);
                    a.updateLayers([layer]);
                    t.mem.layer = layer.id;
                    var l = find();
                    a.selectLayer(l);
                    frameLayers([l]);
                    a.saveState('Add Layer');
                    a.updatePortCapacityDisplay();
                    return t.wait(function () {
                        var row = $('#port-number-order-row');
                        return row && row.style.display !== 'none' ? row : null;
                    });
                }).then(function (row) {
                    if (!row) throw new Error('Port order is not shown for LONG ROWS');
                    return t.click('#port-number-down');
                }).then(function () {
                    return t.wait(function () { var l = find(); return l && l.portNumberOrder === 'down'; });
                });
            },
            check: function (mem) {
                var a = A();
                var l = (a.project.layers || []).find(function (x) { return x.id === mem.layer; });
                if (!l || l.portNumberOrder !== 'down') return null;
                var start = (a.calculatePortAssignments(l) || []).find(function (x) { return x.port === 2 && x.isPortStart; });
                return start ? _t('Port 2 now starts row {row} of LONG ROWS, under port 1.', { row: start.panel.row + 1 }) : null;
            }
        },
        // Ports required is the minimum (1.6.0, app-screen-info.js
        // getLayerPortsMinimum): on a custom data path it reads the fewest
        // ports the screen needs in its Organized or Max Capacity setting,
        // never the ports drawn so far. LONG ROWS goes into custom mode,
        // which starts it empty, and the readout holds.
        portsMinimum: {
            since: '1.6.0',
            target: '#ports-required', place: 'right', title: _tk('Ports required is the minimum'),
            avoid: ['#custom-flow-toggle'],
            body: _tk('Ports required is the fewest ports the screen needs in its {Organized} or {Max Capacity} setting. In custom mode it still reads that, however many ports you&rsquo;ve drawn.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('data-flow'); },
            act: function (t) {
                var a = A();
                var l = (a.project.layers || []).find(function (x) { return x.name === 'LONG ROWS'; });
                if (!l) throw new Error('LONG ROWS is missing');
                t.mem.layer = l.id;
                if (!a.currentLayer || a.currentLayer.id !== l.id) a.selectLayer(l);
                a.updatePortCapacityDisplay();
                t.mem.before = $('#ports-required') ? $('#ports-required').textContent.trim() : '';
                return t.click('#custom-flow-toggle').then(function () {
                    return t.wait(function () {
                        var x = (a.project.layers || []).find(function (y) { return y.id === t.mem.layer; });
                        return x && a.isCustomFlow(x);
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('LONG ROWS did not go into custom mode');
                    return t.spot($('#ports-required')).then(function () { return t.pause(PACE.rest); });
                });
            },
            check: function (mem) {
                var a = A();
                var l = (a.project.layers || []).find(function (x) { return x.id === mem.layer; });
                if (!l || !a.isCustomFlow(l)) return null;
                var paths = l.customPortPaths || {};
                var drawn = Object.keys(paths).filter(function (k) { return (paths[k] || []).length; }).length;
                var req = $('#ports-required') ? $('#ports-required').textContent.trim() : '';
                if (drawn || !req || req !== mem.before || !(Number(req) > 0)) return null;
                return _t('LONG ROWS is in custom mode with no ports drawn, and Ports required still reads {n}.', { n: req });
            }
        },
        addProcessor: {
            target: '#hw-dock-data-controls', place: 'top', title: _tk('Add a processor'),
            avoid: ['#processor-add-device', '#processor-add-btn'],
            body: _tk('Pick a model in the tray&rsquo;s header and press {Add}. Its ports appear in the tray, ready to drag onto screens.'),
            before: function () { switchView('data-flow'); },
            act: function (t) {
                return t.select('#processor-add-device', 'novastar-mx40-pro').then(function () {
                    return t.click('#processor-add-btn');
                }).then(function () {
                    return t.wait(function () { return proc() && $('[data-hwdock^="processor-"]'); });
                });
            },
            check: function () {
                var p = proc(), c = card();
                if (!p) return null;
                var n = c && c.ports ? c.ports.length : null;
                var name = p.deviceName || _t('The processor');
                return n ? _t('{processor} is in the tray with {n} ports.', { processor: name, n: n })
                    : _t('{processor} is in the tray.', { processor: name });
            }
        },
        nameProcessor: {
            target: function () { var p = proc(); return p ? '[data-lrd-field="processor-name-' + p.id + '"]' : '[data-lrd-field^="processor-name-"]'; },
            place: 'top', title: _tk('Name it on its header'),
            body: _tk('Every header holds its own name box. Name the processor SR and its ports read SR-1, SR-2 on the wall.'),
            before: function () { switchView('data-flow'); },
            act: function (t) {
                var p = proc();
                return t.type('[data-lrd-field="processor-name-' + p.id + '"]', 'SR', { enter: true }).then(function () {
                    return t.wait(function () { var q = proc(); return q && q.name === 'SR'; });
                });
            },
            check: function () { var p = proc(); return p && p.name === 'SR' ? _t('Its ports now read SR-1, SR-2 …') : null; }
        },
        dropProcessor: {
            target: function () { var p = proc(); return p ? '[data-hwdock="processor-' + p.id + '"]' : '[data-hwdock^="processor-"]'; },
            place: 'top', title: _tk('Drag it onto the wall'),
            avoid: [function () { var w = wall(); return w ? T.cabinetPoint(w, { index: lastCabinet(w) }) : null; }],
            body: _tk('Drag the processor onto the screen: its unplaced ports fill in order up to the port under your cursor, so a drop on the last cabinet takes them all. Nothing lands on hardware by itself.'),
            before: function () { switchView('data-flow'); },
            act: function (t) {
                var p = proc();
                t.mem.before = wallPins().length;
                // The drop lands the unplaced ports up to the port under the
                // cursor (2026-09-24), so the guide drops on the LAST cabinet
                // to take the whole wall the way it always did.
                return t.drag('[data-hwdock="processor-' + p.id + '"]', t.cabinetPoint(wall(), { index: lastCabinet(wall()) })).then(function () {
                    return t.wait(function () { return wallPins().length > t.mem.before; });
                });
            },
            check: function (mem) {
                var ps = wallPins();
                if (ps.length <= mem.before) return null;
                var socks = ps.map(function (p) { return Number(p.port); }).sort(function (a, b) { return a - b; });
                var name = proc() && proc().name ? proc().name : '';
                var odd = proc() && proc().redundancy && socks.every(function (s) { return s % 2 === 1; });
                var v = { n: ps.length, first: socks[0], last: socks[socks.length - 1], name: name };
                return odd && name ? _t('{n} ports on the odd sockets {first} to {last}, labeled {name}-{first} … Their returns ride the even sockets.', v)
                    : odd ? _t('{n} ports on the odd sockets {first} to {last}. Their returns ride the even sockets.', v)
                    : name ? _t('{n} ports on sockets {first} to {last}, labeled {name}-{first} ….', v)
                    : _t('{n} ports on sockets {first} to {last}.', v);
            }
        },
        releasePort: {
            target: function () {
                var c = card(); var n = lastPinnedSocket();
                return c && n ? '[data-hwdock="port-' + c.id + '-' + n + '"]' : '#hardware-dock-body .hw-dock-tile';
            },
            place: 'top', title: _tk('Release a port'),
            body: _tk('Drag a port chip back onto the tray and its run comes off the socket. Nothing is ever unpinned silently.'),
            before: function () { switchView('data-flow'); },
            act: function (t) {
                var c = card(); var n = lastPinnedSocket();
                t.mem.socket = n;
                t.mem.before = wallPins().length;
                return t.drag('[data-hwdock="port-' + c.id + '-' + n + '"]', dockDropPoint()).then(function () {
                    return t.wait(function () { return wallPins().length < t.mem.before; });
                });
            },
            check: function (mem) {
                if (wallPins().length !== mem.before - 1) return null;
                var flag = $('#hw-dock-flag');
                var red = flag && !flag.classList.contains('hw-dock-flag-ok');
                return red ? _t('Socket {n} is free again; the flag turns red: one screen not all attached.', { n: mem.socket })
                    : _t('Socket {n} is free again.', { n: mem.socket });
            }
        },
        attachmentFlag: {
            target: '#hw-dock-flag', place: 'top', title: _tk('The attachment flag'),
            body: _tk('Red with a screen count while any port is off the hardware, green when everything is held. Click it to list the screens.'),
            before: function () { switchView('data-flow'); },
            act: function (t) {
                return t.click('#hw-dock-flag').then(function () {
                    return t.wait(function () { return flagRows().length ? flagRows() : null; }, 2500);
                }).then(function () { return t.spot($('#hw-dock-attach')); })
                .then(function () { return t.pause(PACE.opened); });
            },
            check: function () {
                var rows = flagRows();
                if (!rows.length) return null;
                var name = rows[0].querySelector('.hw-dock-attach-name');
                var cnt = rows[0].querySelector('.hw-dock-attach-cnt');
                return _t('{screen}: {state}.', { screen: name ? name.textContent : _t('One screen'), state: cnt ? cnt.textContent : _t('not all attached') });
            },
            after: function () { closeFlag(); }
        },
        pinPort: {
            target: function () { var c = card(); return c ? '[data-hwdock="port-' + c.id + '-' + sparePinSocket() + '"]' : '#hardware-dock-body .hw-dock-tile'; },
            place: 'top', title: _tk('Pin a port by hand'),
            avoid: [function () { var w = wall(); return w ? T.cabinetPoint(w, { port: unpinnedScreenPort() }) : null; }],
            body: _tk('Drag a spare port chip onto the run that lost its port and that screen port is pinned to this socket, wherever it is on the processor.'),
            before: function () { switchView('data-flow'); },
            act: function (t) {
                var c = card();
                var num = unpinnedScreenPort();
                var sock = sparePinSocket();
                t.mem.num = num;
                t.mem.sock = sock;
                return t.drag('[data-hwdock="port-' + c.id + '-' + sock + '"]', t.cabinetPoint(wall(), { port: num })).then(function () {
                    return t.wait(function () { return wallPins().some(function (p) { return Number(p.port) === sock; }); });
                });
            },
            check: function (mem) {
                if (!wallPins().some(function (p) { return Number(p.port) === mem.sock; })) return null;
                var flag = $('#hw-dock-flag');
                var ok = flag && flag.classList.contains('hw-dock-flag-ok');
                var v = { port: mem.num, socket: mem.sock };
                return ok ? _t('Screen port {port} is pinned to socket {socket}; the flag is green again.', v)
                    : _t('Screen port {port} is pinned to socket {socket}.', v);
            }
        },
        // The right-click clears (Matt, 2026-09-15: "Release port also
        // needs to have a right click function in the tutorial ... clear
        // the entire breakout or breakout box or sending card/processor").
        // The app's own context menu (app-dock-menus.js _prepareClearMenu)
        // offers one Clear per target: a run on the wall clears that screen
        // port; a card or a breakout box header clears every port on it;
        // a circuit chip clears that circuit; a multi header clears the
        // multi; a distro header clears every multi on it.
        clearPortByMenu: {
            target: '#main-canvas', place: 'top', title: _tk('Clear a port with a right-click'),
            avoid: [function () { var w = wall(), n = handPinnedScreenPort(); return w && n ? T.cabinetPoint(w, { port: n }) : null; }],
            body: _tk('Right-click a run on the wall and pick Clear port: that screen port comes off its socket and the flag turns red. {Undo} puts it back.'),
            before: function () { switchView('data-flow'); },
            act: function (t) {
                var w = wall(), n = handPinnedScreenPort();
                if (!n) throw new Error('no pinned port to clear');
                t.mem.num = n;
                t.mem.before = wallPins().length;
                return t.rightClick(t.cabinetPoint(w, { port: n })).then(function () {
                    t.mem.label = clearLabel();
                    return t.pickMenu('hw-clear');
                }).then(function () {
                    return t.wait(function () { return wallPins().length < t.mem.before; });
                });
            },
            check: function (mem) {
                var still = wallPins().some(function (p) { return Number(p.index) + 1 === mem.num; });
                if (still || wallPins().length !== mem.before - 1) return null;
                var v = { item: mem.label || _t('Clear Port'), port: mem.num, n: flagCount() };
                return flagOk() ? _t('{item}: screen port {port} is off its socket.', v)
                    : _tn('{item}: screen port {port} is off its socket; the flag is red, {n} screen not all attached.',
                        '{item}: screen port {port} is off its socket; the flag is red, {n} screens not all attached.', v.n, v);
            }
        },
        clearCard: {
            target: function () { var c = card(); return c ? '[data-hwdock="card-' + c.id + '"]' : '[data-hwdock^="card-"]'; },
            place: 'top', title: _tk('Clear the whole processor'),
            avoid: [function () { var c = card(); return c ? '[data-hwdock="card-' + c.id + '"]' : null; }],
            body: _tk('Right-click the header over the processor&rsquo;s ports and pick {Clear}: every port on it comes off in one undoable step, and the flag counts what is unattached.'),
            before: function () { switchView('data-flow'); },
            act: function (t) {
                var c = card();
                t.mem.before = wallPins().length;
                return t.rightClick('[data-hwdock="card-' + c.id + '"]').then(function () {
                    t.mem.label = clearLabel();
                    return t.pickMenu('hw-clear');
                }).then(function () {
                    return t.wait(function () { return wallPins().length === 0; });
                });
            },
            check: function (mem) {
                if (!mem.before || wallPins().length) return null;
                var v = { item: mem.label || _t('Clear'), ports: mem.before, n: flagCount() };
                return flagOk() ? _t('{item}: {ports} ports came off; the wall holds none.', v)
                    : _tn('{item}: {ports} ports came off; the wall holds none, and the flag reads {n} screen not all attached.',
                        '{item}: {ports} ports came off; the wall holds none, and the flag reads {n} screens not all attached.', v.n, v);
            }
        },
        snakePorts: {
            target: '#hardware-dock-body .hw-dock-grid', place: 'top', title: _tk('Snake the ports'),
            body: _tk('Hold Alt (Option on a Mac) and drag across port chips, then let go. Pick {Snake} from the menu that opens, and the four ports ride one home run.'),
            before: function () { switchView('data-flow'); closeSheet(); },
            act: function (t) {
                var c = card();
                var face = function (n) { return $('[data-hwdock="port-' + c.id + '-' + n + '"]'); };
                var last;
                // The press on the first chip, then a slow pass across the
                // next three with a mousemove per frame (app-dock-sweep.js
                // _traySweepExtend lights each chip as the cursor crosses
                // it), a rest with the four lit, then the release, which
                // opens the snake menu under the cursor.
                return t.hover(face(1), { badge: 'Alt' }).then(function (p) {
                    press(true);
                    mouse('mousedown', face(1), p.x, p.y, { altKey: true, buttons: 1 });
                    return t.pause(PACE.dragPress);
                }).then(function () {
                    return [2, 3, 4].reduce(function (chain, n) {
                        return chain.then(function () {
                            var q = centerOf(face(n));
                            last = q;
                            return animateTo(q.x, q.y, function (x, y) {
                                mouse('mousemove', document, x, y, { altKey: true, buttons: 1 });
                            }, PACE.sweep);
                        });
                    }, Promise.resolve());
                }).then(function () {
                    mouse('mousemove', document, last.x, last.y, { altKey: true, buttons: 1 });
                    return t.pause(PACE.sweepRest);
                }).then(function () {
                    mouse('mouseup', document, last.x, last.y, { altKey: true, buttons: 0 });
                    press(false);
                    badge('');
                    return t.spot('#context-menu');
                }).then(function () {
                    return t.pause(PACE.menuHold);
                }).then(function () {
                    return t.pickMenu('hw-snake-n0');
                }).then(function () {
                    return t.wait(function () { var s = snake(); return s && s.members && s.members.length === 4 ? s : null; });
                });
            },
            check: function () {
                var s = snake();
                if (!s || !s.members || s.members.length !== 4) return null;
                var tag = A().snakeTagText ? A().snakeTagText(s, false) : (s.name || 'SNAKE A');
                return _t('{snake} carries four ports on one home run.', { snake: tag });
            }
        },
        cableSheet: {
            target: '#hardware-dock-body .hw-dock-cablebtn-data', place: 'top', title: _tk('The cable sheet'),
            body: _tk('The &#8801; over the processor&rsquo;s ports flips its chips into a cable sheet: checkbox, port, screen, home run and snake, one row per port.'),
            before: function () { switchView('data-flow'); },
            act: function (t) {
                return t.click('#hardware-dock-body .hw-dock-cablebtn-data').then(function () {
                    return t.wait(sheetOpen);
                }).then(function () { return t.spot($('#hardware-dock-body .hw-dock-cablesheet-data')); })
                .then(function () { return t.pause(PACE.opened); });
            },
            check: function () { return sheetOpen() ? _t('The chips are a sheet now; the snake reads as one folded row.') : null; },
            after: function (next) { if (!next || !next.sheetStep) closeSheet(); }
        },
        snakeHomeRun: {
            sheetStep: true,
            target: function () { var o = owner(), s = snake(); return o && s ? '[data-lrd-field="data-snake-ft-' + o.id + '-' + s.id + '"]' : '[data-lrd-field^="data-snake-ft-"]'; },
            place: 'top', title: _tk('The snake&rsquo;s home run'),
            body: _tk('Type the snake&rsquo;s home run on its row, in the show&rsquo;s cable unit. Tab walks down the column to the next length.'),
            before: function () { switchView('data-flow'); openSheet(); },
            act: function (t) {
                var o = owner(), s = snake();
                var key = 'data-snake-ft-' + o.id + '-' + s.id;
                return t.type('[data-lrd-field="' + key + '"]', '100').then(function () {
                    return t.wait(function () { var q = snake(); return q && Number(q.ft) === 100; });
                }).then(function () {
                    return t.wait(function () { return $('[data-lrd-field="' + key + '"]'); }, 2000);
                }).then(function (el) {
                    if (!el) return;
                    el.focus();
                    return t.hover(el, { badge: 'Tab' }).then(function () {
                        t.key('Tab', {}, el);
                        return t.pause(PACE.rest);
                    });
                });
            },
            check: function () {
                var s = snake();
                return s && Number(s.ft) === 100 ? _t('{snake} has a 100 ft home run; Tab moved to the next length.', { snake: s.name || 'SNAKE A' }) : null;
            }
        },
        // A snake picked per port, like a TAC (1.8.0; owner, 2026-12-21:
        // "Pick a snake per port, like TAC"): the first loose pinned port
        // picks SNAKE A in its Snake list and becomes its fifth channel,
        // under its name and home run. Ports apart from each other share a
        // snake this way, which one sweep never allowed.
        pickSnake: {
            sheetStep: true,
            since: '1.8.0',
            target: function () { var o = owner(); return o ? '[data-lrd-field="data-snake-pick-' + o.id + '-' + loosePinnedSocket() + '"]' : '[data-lrd-field^="data-snake-pick-"]'; },
            place: 'top', title: _tk('Add a port to a snake'),
            body: _tk('Every port has a {Snake} list, like a TAC: pick a snake and the port joins it with its name and home run, or pick {New snake}. Click a port chip open in the tray, or right-click it, for the same list.'),
            before: function () { switchView('data-flow'); openSheet(); },
            act: function (t) {
                var o = owner(), s = snake(), n = loosePinnedSocket();
                t.mem.socket = n;
                return t.select('[data-lrd-field="data-snake-pick-' + o.id + '-' + n + '"]', s.id).then(function () {
                    return t.wait(function () {
                        var q = snake();
                        return q && (q.members || []).some(function (m) { return m.socket === n; }) ? q : null;
                    });
                });
            },
            check: function (mem) {
                var s = snake();
                if (!s || !(s.members || []).some(function (m) { return m.socket === mem.socket; })) return null;
                return _t('Port {n} joined {snake}, which is {size} now on one home run.',
                    { n: mem.socket, snake: s.name || 'SNAKE A', size: A().snakeSizeText(s.name, s.members.length) });
            }
        },
        loosePortLength: {
            sheetStep: true,
            target: function () { var o = owner(); return o ? '[data-lrd-field="data-cable-ft-' + o.id + '-' + loosePinnedSocket() + '"]' : '[data-lrd-field^="data-cable-ft-"]'; },
            place: 'top', title: _tk('A loose port&rsquo;s length'),
            body: _tk('A port off the snake carries its own home run: type its length on its row and the chip wears it.'),
            before: function () { switchView('data-flow'); openSheet(); },
            act: function (t) {
                var o = owner(); var n = loosePinnedSocket();
                t.mem.socket = n;
                return t.type('[data-lrd-field="data-cable-ft-' + o.id + '-' + n + '"]', '50').then(function () {
                    return t.wait(function () {
                        var q = owner(); var c = q && q.rec && q.rec.portCables && q.rec.portCables[String(n)];
                        return c && Number(c.ft) === 50;
                    });
                });
            },
            check: function (mem) {
                var q = owner(); var c = q && q.rec && q.rec.portCables && q.rec.portCables[String(mem.socket)];
                return c && Number(c.ft) === 50 ? _t('Port {n} carries its own 50 ft home run.', { n: mem.socket }) : null;
            },
            after: function (next) { if (!next || !next.sheetStep) closeSheet(); }
        },
        dataCableTags: {
            target: '#show-data-cable-tags', place: 'right', title: _tk('Show Cable Tags'),
            body: _tk('Per screen, off by default: check it and every port prints its snake or its length beside the port on the wall and in the export.'),
            before: function () { switchView('data-flow'); },
            act: function (t) {
                return t.click('#show-data-cable-tags').then(function () {
                    return t.wait(function () { var w = wall(); return w && w.showDataCableTags === true; });
                });
            },
            check: function () {
                var w = wall();
                return w && w.showDataCableTags === true ? _t('The snake and the 50 ft run print as tags beside the ports.') : null;
            }
        },
        redundancy: {
            target: function () { var p = proc(); return p ? '[data-hwpop="proc-' + p.id + '"]' : '#hardware-dock-body .hw-dock-gear'; },
            place: 'top', title: _tk('Redundancy, one bar'),
            body: _tk('Behind the processor&rsquo;s &#9881; one bar under {REDUNDANCY} sets it. {Per port} pairs the sockets, 1 backed by 2, and the header wears a gold pill that reads the shape.'),
            window: procGearWindow,
            before: function () { switchView('data-flow'); },
            act: function (t) {
                var p = proc();
                return openGear(t, 'proc-' + p.id).then(function (pop) {
                    if (!pop) throw new Error('the gear popover did not open');
                    // The bar as it stands, read before anything moves.
                    return t.spot(pop).then(function () { return t.pause(1000); });
                }).then(function () {
                    var bar = '[data-lrd-field="processor-redundancy-' + p.id + '"]';
                    var seg = $(bar + ' [data-level="port"]') || $$(bar + ' [data-level]').filter(function (b) { return b.dataset.level !== 'off'; }).pop();
                    if (!seg) throw new Error('no redundancy bar on this unit');
                    t.mem.level = seg.dataset.level;
                    // Then the lit segment, the Sequential / Split / Manual
                    // chips and the gold pill, all seen before the step settles.
                    return t.click(seg, { hover: 400, rest: 1200 });
                }).then(function () {
                    return t.wait(function () { var q = proc(); return q && q.redundancy; });
                });
            },
            check: function (mem) {
                var p = proc();
                if (!p || !p.redundancy) return null;
                var pill = $('#hardware-dock-body .hw-dock-redpill');
                var per = mem.level === 'port', v = { pill: pill ? pill.textContent.trim() : '' };
                return per && pill ? _t('Redundancy is on, per port: the even sockets back up the odd ones; the pill reads {pill}.', v)
                    : per ? _t('Redundancy is on, per port: the even sockets back up the odd ones.')
                    : pill ? _t('Redundancy is on; the pill reads {pill}.', v) : _t('Redundancy is on.');
            },
            after: function () { closePopover(); }
        },
        // The backup processor (2026-09-25): an option ON the unit, named
        // and otherwise automatic - no second unit is added to the tray.
        backupProcessor: {
            target: function () { var p = proc(); return p ? '[data-hwpop="proc-' + p.id + '"]' : '#hardware-dock-body .hw-dock-gear'; },
            place: 'top', title: _tk('A backup processor'),
            body: _tk('Under {REDUNDANCY}, switch {BACKUP PROCESSOR} on: a second unit of this model mirrors this one on the boxes&rsquo; backup inputs. Name it here; everything else follows the main.'),
            window: procGearWindow,
            before: function () { switchView('data-flow'); },
            act: function (t) {
                var p = proc();
                return openGear(t, 'proc-' + p.id).then(function (pop) {
                    if (!pop) throw new Error('the gear popover did not open');
                    return t.spot(pop);
                }).then(function () {
                    var seg = $('[data-lrd-field="processor-backup-' + p.id + '"] [data-level="on"]');
                    if (!seg) throw new Error('no backup processor switch on this unit');
                    return t.click(seg, { hover: 400, rest: 1200 });
                }).then(function () {
                    return t.wait(function () { var q = proc(); return q && q.backupUnit; });
                });
            },
            check: function () {
                var p = proc();
                if (!p || !p.backupUnit) return null;
                return _t('{backup} backs up {main} output for output; the header reads Backup: {backup}.',
                    { backup: p.backupUnit.name, main: p.name || p.deviceName });
            },
            after: function () { closePopover(); }
        },
        // IP addresses (owner, 2026-11-09): each unit's IP, subnet, gateway
        // and note under NETWORK on the same gear, the backup unit's under
        // the main's - the gear the step before left open. One IP typed,
        // Enter commits it; the binder's Network page lists every unit.
        processorIp: {
            since: '1.7.0',
            target: function () { var p = proc(); return p ? '[data-hwpop="proc-' + p.id + '"]' : '#hardware-dock-body .hw-dock-gear'; },
            place: 'top', title: _tk('IP addresses'),
            body: _tk('Under {NETWORK}, type each unit&rsquo;s IP, and its backup&rsquo;s; a bad address turns red. The show&rsquo;s subnet and gateway fill any left blank, and every unit prints on the binder&rsquo;s {Network} page.'),
            window: procGearWindow,
            before: function () { switchView('data-flow'); },
            act: function (t) {
                var p = proc();
                return openGear(t, 'proc-' + p.id).then(function (pop) {
                    if (!pop) throw new Error('the gear popover did not open');
                    return t.spot(pop);
                }).then(function () {
                    return t.type('[data-lrd-field="processor-net-ip-' + p.id + '"]', '10.0.0.10', { enter: true });
                }).then(function () {
                    return t.wait(function () { var q = proc(); return q && q.network && q.network.ip === '10.0.0.10'; });
                });
            },
            check: function () {
                var p = proc();
                if (!p || !p.network || p.network.ip !== '10.0.0.10') return null;
                return _t('{processor} is at 10.0.0.10. Its header shows the IP, and the binder prints it.', { processor: p.name || p.deviceName });
            },
            after: function () { closePopover(); }
        },
        // Mixed (owner, 2026-10-29: "on say H series i have 3 16 port
        // cards. and i want card 1 and 2 to be primary and backup but then
        // card 3 i want port level backup"). The guide's own processor is a
        // one-box unit, which has nothing to mix, so an H9 with three
        // 16-port cards goes in the tray beside it (the Add button pressed,
        // the chassis and its cards put in for you, the way the second
        // screen is), then the bar's Mixed, card 1's partner and card 3's
        // split are each pressed for real.
        mixedRedundancy: {
            since: '1.6.0',
            target: function () { var h = chassis(); return h ? '[data-hwpop="proc-' + h.id + '"]' : '#hw-dock-data-controls'; },
            // the bar and the third card's own row, once its window is up:
            // ringed whole, the window left the guide's box nowhere to
            // stand but over these rows
            ring: [function () { var h = chassis(); return h ? '#hw-gear-popover [data-lrd-field="processor-redundancy-' + h.id + '"]' : null; },
                   function () {
                       var c = ((chassis() || {}).slots || []).filter(function (s) { return s.card; })[2];
                       return c ? '#hw-gear-popover [data-lrd-field="processor-card-shape-' + c.card.id + '"]' : null;
                   }],
            place: 'top', title: _tk('Mixed redundancy on a chassis'),
            avoid: ['#processor-add-btn'],
            body: _tk('On a chassis like an H9 the bar adds {Mixed}, and each card picks its own. Here card 1 is backed up 1:1 by card 2, and card 3 splits its own ports.'),
            before: function () { switchView('data-flow'); closePopover(); },
            act: function (t) {
                var a = A(), pid = null;
                var bar = function () { return '[data-lrd-field="processor-redundancy-' + pid + '"]'; };
                var cards = function () { var h = chassis(); return h ? h.slots.filter(function (s) { return s.card; }).map(function (s) { return s.card; }) : []; };
                return t.hover('#processor-add-btn').then(function (p) {
                    press(true); ripple(p.x, p.y);
                    return t.pause(200);
                }).then(function () {
                    press(false);
                    return j('POST', '/api/processors', { deviceId: 'novastar-h9' });
                }).then(function (st) {
                    pid = st.resolved[st.resolved.length - 1].id;
                    return [0, 1, 2].reduce(function (chain, i) {
                        return chain.then(function () {
                            return j('PUT', '/api/processors/' + pid + '/slots/' + i, { deviceId: 'novastar-card-h-16xrj45-2xfiber' });
                        });
                    }, Promise.resolve());
                }).then(function () {
                    return a.refreshProcessors();
                }).then(function () {
                    a.saveState('Add Processor');
                    return t.wait(function () { return $('[data-hwpop="proc-' + pid + '"]'); });
                }).then(function (gear) {
                    if (!gear) throw new Error('the H9 did not land in the tray');
                    return t.click('[data-hwpop="proc-' + pid + '"]');
                }).then(function () {
                    return t.wait(function () { var pop = $('#hw-gear-popover'); return pop && pop.style.display === 'block' && $(bar() + ' [data-level="mixed"]'); });
                }).then(function (seg) {
                    if (!seg) throw new Error('no Mixed on the H9 bar');
                    return t.click(bar() + ' [data-level="mixed"]', { hover: 400, rest: 600 });
                }).then(function () {
                    return t.wait(function () { var h = chassis(); return h && h.redundancyMixed && $('[data-lrd-field="processor-card-backup-' + cards()[0].id + '"]'); });
                }).then(function (pick) {
                    if (!pick) throw new Error('the Mixed rows did not come up');
                    var cs = cards();
                    t.mem.cards = cs.map(function (c) { return c.id; });
                    return t.select('[data-lrd-field="processor-card-backup-' + cs[0].id + '"]', cs[1].id);
                }).then(function () {
                    return t.wait(function () { var cs = cards(); return cs[1] && cs[1].backupFor ? cs : null; });
                }).then(function (cs) {
                    if (!cs) throw new Error('card 2 did not take card 1');
                    // The chip the card's face calls OPT Split.
                    var split = $$('[data-lrd-field="processor-card-shape-' + cs[2].id + '"] [data-mode]')
                        .filter(function (c) { return c.textContent === window.app._portShapeSplitLabel(cs[2]); })[0];
                    if (!split) throw new Error('no Split chip on card 3');
                    t.mem.split = split.dataset.mode;
                    return t.click(split, { hover: 400, rest: 1200 });
                }).then(function () {
                    return t.wait(function () { var cs = cards(); return cs[2] && cs[2].redundancyShape && cs[2].redundancyShape.mode === t.mem.split; });
                });
            },
            check: function () {
                var h = chassis();
                if (!h || !h.redundancyMixed) return null;
                var cs = h.slots.filter(function (s) { return s.card; }).map(function (s) { return s.card; });
                // card 3 at the split: a port shape that is neither of the others
                var mode = cs[2] && cs[2].redundancyShape ? cs[2].redundancyShape.mode : null;
                if (cs.length < 3 || cs[0].backupCardId !== cs[1].id || !cs[1].backupFor
                        || !mode || ['1to1', 'sequential', 'manual'].indexOf(mode) >= 0) return null;
                return _t('{processor} runs {Mixed}: card 2 backs up card 1 port for port, and card 3 brings its own returns back on ports 9 to 16.',
                    { processor: h.name || h.deviceName });
            },
            after: function () { closePopover(); }
        },
        // Card N (1.6.0): a card nobody named, in an H series, MX2000 or
        // MX6000, reads Card 1, Card 2, Card 3 by its slot everywhere, and
        // its model stays where gear is pulled and in its own settings. The
        // H9 the step before put in has three unnamed cards.
        cardNames: {
            since: '1.6.0',
            target: function () {
                var h = chassis();
                var s = h && (h.slots || []).find(function (x) { return x && x.card; });
                return s ? '[data-hwdock="card-' + s.card.id + '"] .hw-dock-unit-name' : '#hw-dock-data-controls';
            },
            place: 'top', title: _tk('Cards by slot'),
            body: _tk('A card you haven&rsquo;t named reads Card 1, Card 2, Card 3 by its slot, in the tray, its settings and the binder. Its &#9881; still shows the model under the name.'),
            before: function () { switchView('data-flow'); closePopover(); },
            act: function (t) {
                var h = chassis();
                var s = h && (h.slots || []).find(function (x) { return x && x.card; });
                if (!s) throw new Error('there is no chassis card to read');
                t.mem.card = s.card.id;
                return t.click('[data-hwpop="card-' + s.card.id + '"]').then(function () {
                    return t.wait(popover);
                }).then(function (pop) {
                    if (!pop) throw new Error('the card settings did not open');
                    return t.spot(pop).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function (mem) {
                var name = $('[data-hwdock="card-' + mem.card + '"] .hw-dock-unit-name');
                var pop = popover();
                var found = A()._dockFindCard ? A()._dockFindCard(mem.card) : null;
                var model = found ? found.card.deviceName : '';
                if (!name || inEnglish(name.textContent) !== 'Card 1' || !pop || !model
                        || pop.textContent.indexOf(model) < 0) return null;
                return _t('Slot 1 reads Card 1, and its settings name the model, {model}. A name you type still wins.', { model: model });
            },
            after: function () { closePopover(); }
        },
        overrideRun: {
            target: '#main-canvas', place: 'top', title: _tk('Take over one run'),
            body: _tk('Hold Alt and the run under the cursor lights up. Alt+click takes that port over: click its first cabinet to start again there, then the rest in a new order, and Esc when done.'),
            before: function () { switchView('data-flow'); closePopover(); },
            act: function (t) {
                var w = wall();
                var pt = t.cabinetPoint(w, { port: 2 });
                // Port 2 redrawn in a new order: a click on its first
                // cabinet cuts the run back to it, and its other cabinets
                // are clicked again as a snake row by row (column by column
                // where the walk already ran it row by row).
                var seed = A().calculatePortAssignments(w).filter(function (i) { return i.port === 2; })
                    .map(function (i) { return i.panel; });
                var snake = function (major, minor) {
                    return seed.slice(1).sort(function (a, b) {
                        if (a[major] !== b[major]) return a[major] - b[major];
                        return (a[major] - seed[0][major]) % 2 ? b[minor] - a[minor] : a[minor] - b[minor];
                    });
                };
                var key = function (p) { return p.row + ',' + p.col; };
                var rest = snake('row', 'col');
                if (rest.map(key).join(' ') === seed.slice(1).map(key).join(' ')) rest = snake('col', 'row');
                var clicks = seed.length ? [seed[0]].concat(rest) : [];
                t.mem.clicked = clicks.map(key);
                return t.moveTo(pt, { badge: 'Alt' }).then(function () {
                    A().updateOverrideHover(true, pt.worldX, pt.worldY);
                    return t.pause(PACE.hover + 150);   // the lit run, read
                }).then(function () {
                    press(true);
                    t.canvasDown(pt, { altKey: true });
                    return t.pause(80);
                }).then(function () {
                    t.canvasUp(pt, { altKey: true });
                    press(false);
                    ripple(pt.x, pt.y);
                    return t.wait(function () { return A()._overrideEditing; }, 2500);
                }).then(function () {
                    badge('');
                    return t.pause(PACE.rest);
                }).then(function () {
                    return clicks.reduce(function (chain, panel) {
                        return chain.then(function () {
                            var live = (A().project.layers || []).find(function (l) { return l.id === w.id; }) || w;
                            var q = t.cabinetPoint(live, { index: live.panels.findIndex(function (p) {
                                return p.row === panel.row && p.col === panel.col; }) });
                            if (!q) return;
                            return t.hover(q).then(function () {
                                press(true);
                                t.canvasDown(q, {});
                                return t.pause(70);
                            }).then(function () {
                                t.canvasUp(q, {});
                                press(false);
                                ripple(q.x, q.y);
                                return t.pause(PACE.rest);
                            });
                        });
                    }, Promise.resolve());
                }).then(function () {
                    t.key('Escape', {}, document);
                    return t.pause(PACE.rest);
                });
            },
            // Passes only when the clicks landed: port 2 is taken over and
            // its path is the cabinets clicked, in the order clicked.
            check: function (mem) {
                var w = wall();
                var ov = (w && w.customPortOverrides) || [];
                if (!ov.includes(2) || !mem.clicked || !mem.clicked.length) return null;
                var path = ((w.customPortPaths || {})[2] || []).map(function (e) { return e.row + ',' + e.col; });
                if (path.join(' ') !== mem.clicked.join(' ')) return null;
                return _t('Port 2 is redrawn: its {n} cabinets run in the order they were clicked, and the rest of the screen keeps its runs.', { n: path.length });
            }
        },
        // A breakout box (Matt, 2026-09-15: "show how to set breakout
        // boxes"). Behind the CARD's gear (app-processors.js
        // _buildCardGearContent): a picker of the boxes that fit its trunks
        // and a + that adds one. On the demo MX40 Pro a CVT10 takes ports
        // 1-10 onto its own strip in the tray, so the box lands AFTER the
        // data steps that read those ports off the card - see TOURS.
        addBreakoutBox: {
            target: function () { var c = card(); return c ? '[data-hwpop="card-' + c.id + '"]' : '#hardware-dock-body .hw-dock-gear'; },
            place: 'top', title: _tk('Add a breakout box'),
            avoid: [function () { var c = card(); return c ? '[data-lrd-field="processor-cvt-add-' + c.id + '"]' : null; },
                    function () { var c = card(); var p = c && $('[data-lrd-field="processor-cvt-add-' + c.id + '"]'); return p ? p.nextElementSibling : null; }],
            body: _tk('Behind the &#9881; over the processor&rsquo;s ports the picker lists only the boxes that fit its trunks. Pick a CVT10-S and press +: the box appears in the tray with its ten sockets, numbered as its face reads.'),
            before: function () { switchView('data-flow'); closePopover(); },
            act: function (t) {
                var c = card();
                var picker = '[data-lrd-field="processor-cvt-add-' + c.id + '"]';
                return t.click('[data-hwpop="card-' + c.id + '"]').then(function () {
                    return t.wait(popover);
                }).then(function (pop) {
                    if (!pop) throw new Error('the processor\'s gear popover did not open');
                    return t.spot(pop).then(function () { return t.pause(900); });
                }).then(function () {
                    var sel = $(picker);
                    if (!sel) throw new Error('no box picker on this processor');
                    t.mem.offered = Array.prototype.slice.call(sel.options).filter(function (o) { return o.value; }).length;
                    return t.select(sel, 'novastar-cvt10');
                }).then(function () {
                    return t.pause(400);
                }).then(function () {
                    var sel = $(picker);
                    var add = sel && sel.nextElementSibling;
                    if (!add) throw new Error('no + beside the picker');
                    return t.click(add);
                }).then(function () {
                    return t.wait(box, 6000);
                }).then(function (b) {
                    // The box's strip lands at the tray's fold: the hand
                    // goes to its header (moveTo scrolls it into view), the
                    // popover follows its gear, and the ring is measured
                    // again where it now stands.
                    if (!b) return;
                    var head = $('[data-hwdock="box-' + b.id + '"]');
                    if (!head) return;
                    return t.moveTo(head).then(function () {
                        if (A()._hwPopoverReflow) A()._hwPopoverReflow();
                        var pop = popover();
                        return pop ? t.spot(pop) : null;
                    });
                }).then(function () { return t.pause(1000); });
            },
            check: function (mem) {
                var b = box(), p = proc();
                if (!b) return null;
                var n = (b.ports || []).length;
                var locals = (b.ports || []).map(function (q) { return q.localNumber || q.number; });
                var span = locals.length ? _t('{first} to {last}', { first: Math.min.apply(null, locals), last: Math.max.apply(null, locals) }) : '';
                var v = { box: b.displayTitle || b.deviceName, processor: p && p.name ? p.name : _t('the unit'), n: n, span: span, offered: mem.offered };
                return span ? _t('{box} is on {processor} with {n} sockets, {span} on its face; the picker offered {offered} boxes that fit this unit.', v)
                    : _t('{box} is on {processor} with {n} sockets; the picker offered {offered} boxes that fit this unit.', v);
            },
            after: function () { closePopover(); }
        },
        // Single mode or multimode (1.6.0; owner, 2026-11-04: "We need to add
        // single mode and multi mode for the fiber ... if the M variants are
        // selected then the fiber will be multimode yes"). The CVT10 the
        // step above added is the CVT10-S; its tray header says Single mode
        // (app-dock.js _dockPlaceBoxModeTag). Nothing changes: the hand goes
        // to the tag, and the check reads the picker's order off the same
        // list the gear builds (_cardBoxFits).
        fiberMode: {
            since: '1.6.0',
            target: function () { var b = box(); return b ? '[data-lrd-field="box-fiber-mode-' + b.id + '"]' : '#hardware-dock-body .hw-dock-fiber-mode'; },
            place: 'top', title: _tk('Single mode or multimode'),
            body: _tk('NovaStar makes the CVT10, CVT10 Pro and CVT4K in single mode and multimode, and the picker lists the single mode boxes first. Each box says which on its header, and the two never share a fiber cable.'),
            before: function () { switchView('data-flow'); closePopover(); closeSheet(); },
            act: function (t) {
                var b = box();
                if (!b) throw new Error('no breakout box on the processor');
                var sel = '[data-lrd-field="box-fiber-mode-' + b.id + '"]';
                return t.wait(function () { return $(sel); }, 6000).then(function (tag) {
                    if (!tag) throw new Error('the box\'s header shows no fiber mode');
                    return t.moveTo(tag);
                }).then(function () { return t.pause(PACE.rest); });
            },
            check: function () {
                var b = box(), c = card(), a = A();
                if (!b || !c || a.boxFiberMode(b) !== 'single') return null;
                if (!$('[data-lrd-field="box-fiber-mode-' + b.id + '"]')) return null;
                var fits = a._cardBoxFits(c).filter(function (d) { return d.fiberMode; });
                var singles = fits.filter(function (d) { return d.fiberMode === 'single'; }).map(function (d) { return d.name; });
                var multis = fits.filter(function (d) { return d.fiberMode === 'multi'; }).map(function (d) { return d.name; });
                var order = fits.map(function (d) { return d.fiberMode; }).join(' ');
                if (!singles.length || !multis.length || order !== singles.map(function () { return 'single'; })
                        .concat(multis.map(function () { return 'multi'; })).join(' ')) return null;
                return _t('{box} takes single mode fiber. The picker lists {single}, then {multi}.',
                    { box: b.displayTitle || b.deviceName, single: singles.join(', '), multi: multis.join(', ') });
            }
        },
        // A processor as a fiber converter (1.7.0; owner, 2026-12-01: "per
        // the list here we can use processors as CVT's in fiber extender
        // mode"). The demo's MX40 Pro has OPTs free behind its CVT10, so
        // "+ Box" lists the processors that work as fiber converters behind
        // it (app-processors.js _cardBoxFits, converterPorts) and not the
        // ones that do not, the NovaPro UHD Jr among them. Nothing is added:
        // the hand opens the list and points at one.
        fiberConverter: {
            since: '1.7.0',
            target: function () { var c = card(); return c ? '[data-lrd-field="dock-addbox-' + c.id + '"]' : '#hardware-dock-body .hw-dock-addbox'; },
            place: 'top', title: _tk('A processor as a fiber converter'),
            body: _tk('Some NovaStar processors run as fiber converters, so {+ Box} also lists the ones that work behind this processor, like the VX1000 Pro (fiber converter). One works just like a CVT and counts as that processor.'),
            before: function () { switchView('data-flow'); closePopover(); closeSheet(); },
            act: function (t) {
                var c = card();
                if (!c) throw new Error('no card on the processor');
                var item = '[data-lrd-field="dock-addbox-' + c.id + '-novastar-vx1000-pro-converter"]';
                return t.click('[data-lrd-field="dock-addbox-' + c.id + '"]').then(function () {
                    return t.wait(function () { return $(item); }, 6000);
                }).then(function (el) {
                    if (!el) throw new Error('the + Box list shows no fiber converter');
                    return t.moveTo(el);
                }).then(function () { return t.pause(PACE.rest); });
            },
            check: function () {
                var c = card(), p = proc(), a = A();
                if (!c || !a) return null;
                var names = a._cardBoxFits(c).filter(function (d) { return d.converterOf; })
                    .map(function (d) { return d.name; });
                if (names.indexOf('VX1000 Pro (fiber converter)') < 0
                        || names.indexOf('NovaPro UHD Jr (fiber converter)') >= 0) return null;
                if (!$('[data-lrd-field="dock-addbox-' + c.id + '-novastar-vx1000-pro-converter"]')) return null;
                return _t('Behind {processor} the {+ Box} list offers {n} processors as fiber converters: {names}.',
                    { processor: (p && (p.name || p.deviceName)) || _t('the processor'), n: names.length, names: names.join(', ') });
            },
            after: function () { closePopover(); }
        },
        // Fiber to the box (2026-09-25: "after we get it all working we need
        // to add to advanced guide"): the CVT10 the step above added gets a
        // TAC through its sheet's Fiber section - New TAC, 12 strands, 1000
        // ft, ST - and the next step moves its link onto other strands.
        boxFiber: {
            target: function () { var b = box(); return b ? '[data-lrd-field="data-cable-sheet-' + b.id + '"]' : '#hardware-dock-body .hw-dock-cablebtn-data'; },
            place: 'top', title: _tk('Fiber to the box'),
            body: _tk('A box&rsquo;s fiber is a TAC, an MTP or an opticalCON, set at the top of its &#8801; sheet. A TAC, MTP or opticalCON is shared by the strand: the next box that picks it takes the next free strands.'),
            before: function () { switchView('data-flow'); closePopover(); closeSheet(); },
            act: function (t) {
                var b = box();
                if (!b) throw new Error('no breakout box on the processor');
                var base = 'fiber-new-' + b.id + '-p1';
                var go = function (key) {
                    return function () { return t.wait(function () { return $('[data-lrd-field="' + key + '"]'); }); };
                };
                var chain = boxSheetOpen() ? Promise.resolve()
                    : t.click('[data-lrd-field="data-cable-sheet-' + b.id + '"]').then(function () { return t.wait(boxSheetOpen); });
                return chain.then(function () {
                    return t.spot($('[data-lrd-fiber-row="' + b.id + '"]'));
                }).then(function () { return t.pause(PACE.opened); })
                .then(go('fiber-link-cable-' + b.id + '-p1'))
                .then(function () { return t.select('[data-lrd-field="fiber-link-cable-' + b.id + '-p1"]', 'new:tac'); })
                .then(go(base + '-strands-12'))
                .then(function () { return t.click('[data-lrd-field="' + base + '-strands-12"]'); })
                .then(go(base + '-ft'))
                .then(function () { return t.type('[data-lrd-field="' + base + '-ft"]', '1000', { enter: true }); })
                .then(go(base + '-conn-ST'))
                .then(function () { return t.click('[data-lrd-field="' + base + '-conn-ST"]'); })
                .then(function () { return t.wait(boxLink, 6000); });
            },
            check: function () {
                var bl = boxLink();
                if (!bl) return null;
                var c = bl.cable;
                var v = { cable: c.name || 'TAC A', n: c.strands, ft: c.ft, connector: c.connector || '', link: bl.title, strands: boxStrandsText(bl) };
                return c.ft ? _t("{cable} · {n} strands · {ft}' · {connector}. {link} rides {strands}.", v)
                    : _t('{cable} · {n} strands · {connector}. {link} rides {strands}.', v);
            },
            after: function (next) { if (!next || !next.fiberStep) closeBoxSheet(); }
        },
        fiberStrands: {
            fiberStep: true,
            target: function () { var b = box(); return b ? '[data-lrd-field="fiber-strand-' + b.id + '-p1-0"]' : '#hardware-dock-body .hw-dock-fiber-strand'; },
            place: 'top', title: _tk('Pick the strands'),
            body: _tk('Click a strand to move the link, here onto 3 {Green} and 4 {Brown}. {Edit} reads a cable by color, number or sub-unit, NovaStar and Megapixel boxes have BiDi for one strand a link, and the binder maps every strand.'),
            before: function () { switchView('data-flow'); closePopover(); openBoxSheet(); },
            act: function (t) {
                var b = box();
                // A tray rebuild no longer costs the hand anything here:
                // an open pick rides the rebuild (_fiberPickOpenKey), the
                // click lands on the chip that is there at the release
                // (T.click), and the select finds the pick that is there
                // when it arrives. Rebuilds used to take the pick every
                // time they beat the hand to it ("the strand pick did not
                // open", 1.6.0 QA; a steady 500 ms redraw failed every
                // replay). What is left for another try is a pick really
                // closed: the window losing focus blurs it.
                var move = function (i, to, tries) {
                    tries = tries || 1;
                    var chip = '[data-lrd-field="fiber-strand-' + b.id + '-p1-' + i + '"]';
                    var pick = '[data-lrd-field="fiber-strand-pick-' + b.id + '-p1-' + i + '"]';
                    var moved = function () { var bl = boxLink(); return bl && bl.link.strands[i] === to; };
                    return t.wait(function () { return $(chip) || $(pick); }).then(function () {
                        return $(pick) ? null : t.click(chip).catch(function () {});
                    }).then(function () {
                        return t.wait(function () { return $(pick); }, 1500);
                    }).then(function (el) {
                        if (!el) return null;
                        return t.select(pick, String(to)).then(function () {
                            return t.wait(moved, 3000);
                        }, function () { return null; });
                    }).then(function (ok) {
                        if (ok || moved()) return true;
                        if (tries >= 3) throw new Error('the strand pick did not open');
                        return move(i, to, tries + 1);
                    });
                };
                return move(0, 3).then(function () { return move(1, 4); })
                    .then(function () { return t.pause(PACE.rest); });
            },
            check: function () {
                var bl = boxLink();
                if (!bl || bl.link.strands.join() !== '3,4') return null;
                return _t('{link} rides {strands} of {cable}; 1 and 2 are spare for the next box.',
                    { link: bl.title, strands: boxStrandsText(bl), cable: bl.cable.name || 'TAC A' });
            },
            after: function (next) { if (!next || !next.fiberStep) closeBoxSheet(); }
        },
        // An extension at the box end (2026-11-02: "MTP cant run direct to
        // X1 for example it would need an extension beyond that ... same
        // goes for Tac cable"): + Extension on the box's OPT 1 link, which
        // starts as a fan-out from the TAC's ST to LC duplex (a TAC's first
        // pick), then 10 ft typed. The length is the guide's pick, not a fact
        // about the box. An MTP needs no + Extension (owner, 2026-12-24): it
        // always has an MTP breakout and a patch cable at each end.
        fiberExtension: {
            fiberStep: true,
            since: '1.6.0',
            // the link's row: there before + Extension and after it
            target: function () { var b = box(); return b ? '[data-lrd-fiber-link="' + b.id + ':p1"]' : '#hardware-dock-body .hw-dock-cable-fiber'; },
            place: 'top', title: _tk('Extend a TAC or MTP'),
            body: _tk('On a link, {+ Extension} adds a fan-out to LC duplex off a TAC; give its length for the pull sheet and the binder. An MTP needs none: it always has an MTP breakout at each end, and a patch cable where you type its length.'),
            before: function () { switchView('data-flow'); closePopover(); openBoxSheet(); },
            act: function (t) {
                var b = box();
                if (!b) throw new Error('no breakout box on the processor');
                var base = b.id + '-p1';
                var ext = function () { var bl = boxLink(); return bl && bl.link.extension ? bl.link.extension : null; };
                var add = '[data-lrd-field="fiber-ext-add-' + base + '"]';
                return t.wait(function () { return $(add); }).then(function () {
                    return t.click(add);
                }).then(function () {
                    // a TAC's extension starts as a fan-out to LC duplex
                    return t.wait(function () { var e = ext(); return e && e.boxEnd === 'LC duplex'; }, 6000);
                }).then(function () {
                    return t.wait(function () { return $('[data-lrd-field="fiber-ext-ft-' + base + '"]'); });
                }).then(function () {
                    return t.type('[data-lrd-field="fiber-ext-ft-' + base + '"]', '10', { enter: true });
                }).then(function () {
                    return t.wait(function () { var e = ext(); return e && Number(e.ft) === 10; }, 6000);
                }).then(function () { return t.pause(PACE.rest); });
            },
            check: function () {
                var bl = boxLink(), a = A();
                var e = bl && bl.link.extension;
                if (!e || e.boxEnd !== 'LC duplex' || Number(e.ft) !== 10) return null;
                return _t('{link} on {cable} now has its extension: {extension}.',
                    { link: bl.title, cable: bl.cable.name || 'TAC A', extension: a.fiberExtensionText(e, bl.cable) });
            },
            after: function (next) { if (!next || !next.fiberStep) closeBoxSheet(); }
        },
        // The Strands window (1.8.0, app-strands.js): opened from the link's
        // Strands button, its row dragged off 3 and 4 onto the spares 1 and
        // 2. The next step marks one of them bad, in the same window.
        strandsMove: {
            fiberStep: true,
            since: '1.8.0',
            window: 'strands',
            target: function () { var b = box(); return b ? '[data-lrd-field="fiber-strands-' + b.id + '-p1"]' : '#hardware-dock-body .hw-dock-cable-fiber'; },
            place: 'bottom', title: _tk('Swap or move strands'),
            avoid: ['#strands-modal .strands-list'],
            body: _tk('{Strands} lists every strand of a cable and what is on it. Drag a row onto another to swap them, or onto a spare to move it, here to 1 {Blue} and 2 {Orange}.'),
            before: function () {
                switchView('data-flow'); closePopover(); openBoxSheet();
                var bl = boxLink(), a = A();
                // (the window is on this box's own cable)
                if (strandsOpen() && bl && a._strands.cableId !== bl.cable.id) a.closeStrands();
            },
            act: function (t) {
                var on = function () { var bl = boxLink(); return bl && bl.link.strands.join() === '1,2' ? bl : null; };
                return openStrandsWindow(t).then(function () {
                    if (on()) return null;
                    var bl = boxLink();
                    return t.drag(strandRow(bl.link.strands[0]), strandRow(1));
                }).then(function () { return t.wait(on, 6000); })
                    .then(function () { return t.pause(PACE.rest); });
            },
            check: function () {
                var bl = boxLink();
                if (!bl || !strandsOpen() || bl.link.strands.join() !== '1,2') return null;
                return _t('{link} rides {strands} of {cable} now, and the strands it left are spares.',
                    { link: bl.title, strands: boxStrandsText(bl), cable: bl.cable.name || 'TAC A' });
            },
            after: function (next) {
                closeStrandsWindow();
                if (!next || !next.fiberStep) closeBoxSheet();
            }
        },
        // A bad strand (1.8.0): a TAC is single strands until it is set to
        // duplex, so only the strand marked is replaced, by the next good one.
        strandBad: {
            fiberStep: true,
            since: '1.8.0',
            window: 'strands',
            target: '#strands-modal .strands-dialog', place: 'bottom', title: _tk('Mark a bad strand'),
            avoid: ['#strands-modal .strands-list', '#strands-menu'],
            body: _tk('Click or right-click a strand to mark it bad, and its link moves to the next good one. Set {Plugs} to {Duplex} and the whole pair moves, as it does on opticalCON and MTP.'),
            before: function () {
                switchView('data-flow'); closePopover(); openBoxSheet();
                var bl = boxLink(), a = A();
                if (bl && (!strandsOpen() || a._strands.cableId !== bl.cable.id)) a.openStrands(bl.cable.id);
            },
            act: function (t) {
                var bl = boxLink();
                if (!bl) throw new Error('no fiber on the box');
                var bad = function () { var l = boxLink(); return l && (l.cable.badStrands || []).indexOf(1) >= 0 ? l : null; };
                return openStrandsWindow(t).then(function () {
                    if (bad()) return null;
                    return t.click('#strands-modal [data-strand="1"]').then(function () {
                        return t.wait(function () { return $('#strands-menu [data-lrd-field="strand-mark-1"]'); });
                    }).then(function (item) {
                        if (!item) throw new Error('the strand\'s menu did not open');
                        return t.click('#strands-menu [data-lrd-field="strand-mark-1"]');
                    });
                }).then(function () { return t.wait(bad, 6000); })
                    .then(function () { return t.pause(PACE.rest); });
            },
            check: function () {
                var bl = boxLink();
                if (!bl || !strandsOpen() || (bl.cable.badStrands || []).join() !== '1' || bl.link.strands.join() !== '3,2') return null;
                return _t('1 {Blue} is bad, so {link} rides {strands}. Nothing is offered a bad strand again.', { link: bl.title, strands: boxStrandsText(bl) });
            },
            after: function () { closeStrandsWindow(); closeBoxSheet(); }
        },
        // The processor's ≡ (1.6.0, app-dock.js _dockBuildProcCableSheet):
        // one cable list of every box on the processor, and the card's own
        // ports, a section each, folded or open, built by the box sheet's
        // own builder from the same rows. A length typed in it is the box
        // sheet's stored entry. It lives in the tray, not in a window the
        // runner holds, so it names no `window`; the steps around it are
        // the box sheet's and close their own.
        procCableList: {
            since: '1.6.0',
            target: function () { var p = proc(); return p ? '#hardware-dock-body .hw-dock-cablebtn-proc[data-lrd-field="data-cable-sheet-' + p.id + '"]' : '#hardware-dock-body .hw-dock-cablebtn-proc'; },
            place: 'top', title: _tk('Every box in one list'),
            body: _tk('The &#8801; on the processor&rsquo;s own header opens one cable list of every box on it, a section per box, folded or open. A length typed here is the one the box&rsquo;s own list holds.'),
            before: function () { switchView('data-flow'); closePopover(); closeBoxSheet(); closeProcList(); },
            act: function (t) {
                var b = box();
                if (!b) throw new Error('no breakout box on the processor');
                return t.wait(procListButton).then(function (btn) {
                    if (!btn) throw new Error('the processor has no list button');
                    return t.click(btn);
                }).then(function () {
                    return t.wait(function () {
                        var l = procList();
                        return l && l.querySelector('[data-lrd-proc-sheet-sec="cvt:' + b.id + '"]') ? l : null;
                    }, 4000);
                }).then(function (l) {
                    if (!l) throw new Error('the list did not open with the box in it');
                    return t.spot(l).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                var p = proc(), b = box(), l = procList();
                if (!p || !b || !l || !l.querySelector('[data-lrd-proc-sheet-sec="cvt:' + b.id + '"]')) return null;
                var n = l.querySelectorAll('[data-lrd-proc-sheet-sec^="cvt:"]').length;
                var v = { processor: p.name || _t('this processor'), n: n };
                return n > 1 ? _t('One list holds every box’s cables on {processor} ({n} boxes); a length typed here is the same one the box’s own list shows.', v)
                    : _t('One list holds every box’s cables on {processor}; a length typed here is the same one the box’s own list shows.', v);
            },
            after: function () { closeProcList(); }
        },
        // Every processor's list at once (1.7.0, owner 2026-11-24): the
        // tray header's ≡ beside Add opens each processor's list as its own
        // ≡ would, and pressed in it closes them all.
        allProcLists: {
            since: '1.7.0',
            target: '#hw-dock-proc-sheets', place: 'bottom', title: _tk('Every processor at once'),
            body: _tk('The &#8801; at the top of the tray, beside {Add}, opens every processor&rsquo;s cable list at once. Pressed in, it closes them all.'),
            before: function () { switchView('data-flow'); closePopover(); closeBoxSheet(); closeAllProcLists(); },
            act: function (t) {
                return t.click('#hw-dock-proc-sheets').then(function () {
                    return t.wait(function () { return A()._allProcSheetsOpen() ? procList() : null; }, 4000);
                }).then(function (l) {
                    if (!l) throw new Error('the lists did not open');
                    return t.spot(l).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                var a = A();
                if (!a._allProcSheetsOpen()) return null;
                var n = a._procSheetOwners().length;
                return n > 1 ? _t('Every processor’s cable list is open ({n}); each one’s own ≡ still opens or closes it alone.', { n: n })
                    : _t('Every processor’s cable list is open; each one’s own ≡ still opens or closes it alone.');
            },
            after: function () { closeAllProcLists(); }
        },
        // Change a model in place (owner, 2026-12-01: "the ability to change
        // CVT or processor type on any hardware item"): the MODEL list at
        // the top of the box's gear (app-model-swap.js). The box keeps its
        // name, OPT and sockets; the CVT10 Pro-S is picked where it is
        // offered, else the first model that is. The guide's last step on
        // the Data tab: the new box is etherCON, and the practice steps
        // before it plug a CVT10's RJ45 ports.
        boxModel: {
            since: '1.7.0',
            target: function () { var b = box(); return b ? '[data-hwpop="box-' + b.id + '"]' : '#hardware-dock-body .hw-dock-gear'; },
            place: 'top', title: _tk('Change a model'),
            body: _tk('Behind a box&rsquo;s or processor&rsquo;s &#9881;, {MODEL} changes it to another model and keeps its name, screens and cables. Anything the new model cannot hold is unplugged and listed.'),
            before: function () { switchView('data-flow'); closePopover(); closeBoxSheet(); closeAllProcLists(); },
            act: function (t) {
                var b = box();
                if (!b) throw new Error('no breakout box on the processor');
                t.mem.from = b.deviceId;
                t.mem.fromName = b.deviceName;
                var sel = '[data-lrd-field="processor-cvt-model-' + b.id + '"]';
                return openGear(t, 'box-' + b.id).then(function (pop) {
                    if (!pop) throw new Error('the box gear popover did not open');
                    return t.spot(pop);
                }).then(function () {
                    return t.wait(function () { var s = $(sel); return s && s.dataset.loaded === '1' ? s : null; }, 6000);
                }).then(function (s) {
                    if (!s) throw new Error('the model list did not load');
                    var open = Array.prototype.slice.call(s.options)
                        .filter(function (o) { return !o.disabled && o.value !== t.mem.from; });
                    var pick = open.filter(function (o) { return o.value === 'novastar-cvt10-pro'; })[0] || open[0];
                    if (!pick) throw new Error('no other model is offered for this box');
                    t.mem.to = pick.value;
                    return t.select(s, pick.value);
                }).then(function () {
                    return t.wait(function () { var q = box(); return q && q.deviceId === t.mem.to ? q : null; }, 6000);
                }).then(function (q) {
                    if (!q) throw new Error('the box did not change model');
                    return t.pause(PACE.rest);
                });
            },
            check: function (mem) {
                var b = box();
                if (!b || !mem.to || b.deviceId !== mem.to) return null;
                return _t('{box} was a {before} and is a {model} now, on the same OPT with its name and fiber kept. {Undo} puts the old model back.',
                    { box: b.displayTitle || b.name || _t('The box'), before: mem.fromName, model: b.deviceName });
            },
            after: function () { closePopover(); }
        },
        // Jumpers, link by link (1.3.4, app-jumpers.js): the screen's own
        // vertical and horizontal lengths on the Data sidebar, and the same
        // pair on the Power sidebar.
        dataJumpers: {
            target: '#data-jump-v', place: 'right', title: _tk('Jumpers, link by link'),
            avoid: ['#data-jump-h'],
            body: _tk('The next cabinet above or below takes a vertical jumper, the one beside a horizontal one; blank means the panels link themselves. One not touching takes a long jumper, rounded up to 3, 6, 10, 15 or 25 ft, and a tag.'),
            before: function () { switchView('data-flow'); closeSheet(); },
            act: function (t) {
                return t.type('#data-jump-v', '2').then(function () {
                    return t.type('#data-jump-h', '3');
                }).then(function () {
                    return t.wait(function () { var w = wall(); return w && Number(w.dataJumpV) === 2 && Number(w.dataJumpH) === 3; });
                });
            },
            check: function () {
                var w = wall();
                if (!w || Number(w.dataJumpV) !== 2 || Number(w.dataJumpH) !== 3) return null;
                return _t('{screen} takes 2 ft vertical and 3 ft horizontal data jumpers.', { screen: w.name || _t('The screen') });
            }
        },
        powerJumpers: {
            target: '#power-jump-v', place: 'right', title: _tk('Power jumpers'),
            avoid: ['#power-jump-h'],
            body: _tk('The same two lengths for the power runs, per screen. The defaults for a new screen live in {Preferences}.'),
            before: function () { switchView('power'); },
            act: function (t) {
                return t.type('#power-jump-v', '2').then(function () {
                    return t.type('#power-jump-h', '3');
                }).then(function () {
                    return t.wait(function () { var w = wall(); return w && Number(w.powerJumpV) === 2 && Number(w.powerJumpH) === 3; });
                });
            },
            check: function () {
                var w = wall();
                if (!w || Number(w.powerJumpV) !== 2 || Number(w.powerJumpH) !== 3) return null;
                return _t('{screen} takes 2 ft vertical and 3 ft horizontal power jumpers.', { screen: w.name || _t('The screen') });
            }
        },
        // One power jumper name per connector (1.6.0, app-pull-list.js
        // pullPowerJumpName): the show's names live in the Export dialog's
        // Pull Sheet section (project.pullSheet, one undo step each); the
        // Preferences hold the names a new show starts with. The wall is
        // TRUE1 here, so the TRUE1 name is the one its rows print.
        jumperNames: {
            since: '1.6.0',
            window: 'export:pull-sheet',
            target: '#export-pull-sheet-power-jump-name-true1', place: 'left', title: _tk('A name for each jumper'),
            avoid: ['#export-pull-sheet-power-jump-name-true1', '#export-pull-sheet-power-jump-name-powercon'],
            body: _tk('The pull sheet names TRUE1 and powerCON jumpers apart. Type what your shop calls them in the {Export} dialog; {Preferences} holds the names a new show starts with.'),
            before: function () {
                switchView('power');
                var a = A();
                if (!exportOpen() || ($('#export-format') && $('#export-format').value !== 'pull-sheet')) {
                    a.openExportModal('pull-sheet');
                }
            },
            act: function (t) {
                return t.type('#export-pull-sheet-power-jump-name-true1', 'TRUE1 Jumper').then(function () {
                    return t.wait(function () {
                        return A().getPullSheetSettings().powerJumpNameTrue1 === 'TRUE1 Jumper';
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the show did not take the jumper name');
                    return t.pause(PACE.rest);
                });
            },
            check: function () {
                var s = A().getPullSheetSettings();
                if (s.powerJumpNameTrue1 !== 'TRUE1 Jumper') return null;
                return _t("TRUE1 jumpers print as TRUE1 Jumper, one row per length; a powerCON screen's print as {name}.", { name: s.powerJumpNamePowercon });
            },
            after: function () { closeExport(); }
        },
        // Panel counts on the pull sheet (1.6.0, app-pull-list.js
        // pullPanelCounts): the Export dialog's Edit rows opens the pull
        // sheet editor, and each screen's position has a row per panel type
        // it hangs, named by the panel saved on it (the Name the panel
        // step), blank and hidden cabinets left out. A screen with no panel
        // name has no row.
        pullPanels: {
            since: '1.6.0',
            target: function () { return pullSheetOpen() ? PANEL_ROW : '#export-pull-sheet-edit-rows'; },
            place: 'left', title: _tk('Panels on the pull sheet'),
            avoid: ['#export-pull-sheet-edit-rows'],
            window: ['export:pull-sheet', 'pull-sheet'],
            body: _tk('{Edit rows} opens the pull sheet. Each screen with a named panel gets a row for every panel type it hangs, half tiles on rows of their own, and a blank cabinet isn&rsquo;t counted.'),
            before: function () {
                closePullSheet();
                var a = A();
                if (!exportOpen() || ($('#export-format') && $('#export-format').value !== 'pull-sheet')) {
                    a.openExportModal('pull-sheet');
                }
            },
            act: function (t) {
                return t.click('#export-pull-sheet-edit-rows').then(function () {
                    return t.wait(function () { return pullSheetOpen() && $(PANEL_ROW); }, 6000);
                }).then(function (row) {
                    if (!row) throw new Error('the pull sheet did not list the panels');
                    return t.spot(row).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                var w = wall(), row = pullSheetOpen() ? $(PANEL_ROW) : null;
                if (!w || !row) return null;
                var counts = A().pullPanelCounts(w);
                var full = counts[0];
                var blank = (w.panels || []).filter(function (p) { return p && (p.blank || p.hidden); }).length;
                if (!full) return null;
                var v = { n: blank, count: full.qty, type: full.type, screen: w.name || _t('the screen') };
                return blank ? _tn('The pull sheet lists {count} {type} for {screen}, the blank cabinet left out, and TOTALS adds up every screen.',
                    'The pull sheet lists {count} {type} for {screen}, the {n} blank cabinets left out, and TOTALS adds up every screen.', blank, v)
                    : _t('The pull sheet lists {count} {type} for {screen}, and TOTALS adds up every screen.', v);
            },
            after: function () { closePullSheet(); closeExport(); }
        },
        panelWatts: {
            target: '#power-panel-watts', place: 'right', title: _tk('Power view and the math'),
            avoid: ['[data-mode="power"]', '#power-panel-watts', '#power-amperage-usable'],
            body: _tk('{Voltage}, amperage and watts per cabinet set the cabinets a circuit carries and the circuits required. Beside {Amperage} you see the amps you can use: the whole breaker on no distro, 80% on a standard US distro.'),
            act: function (t) {
                return t.click('[data-mode="power"]').then(function () {
                    return t.type('#power-panel-watts', '150', { enter: true });
                }).then(function () {
                    return t.wait(function () { var w = wall(); return w && Number(w.panelWatts) === 150; });
                });
            },
            check: function () {
                var w = wall();
                if (!w || Number(w.panelWatts) !== 150) return null;
                var req = $('#power-circuits-required') ? $('#power-circuits-required').textContent.trim() : '?';
                var usable = $('#power-amperage-usable') ? $('#power-amperage-usable').textContent.trim() : '';
                if (!usable) return null;
                return _t('150 W per cabinet at 208 V, {usable}. Circuits required: {n}.', { usable: usable, n: req });
            }
        },
        // The panel input (1.6.0, app-power.js panelInput): a TRUE1 or
        // powerCON breakout IS the panels' connector; an Edison or L6-20
        // one leaves it to the screen. The demo wall is 208V, so the L6-20
        // breakout is the one that offers the choice. The breakout step
        // after it puts the wall on Multi to TRUE1 for the rest of the tour.
        panelInput: {
            since: '1.6.0',
            target: '#power-breakout-type', place: 'right', title: _tk('The panel input'),
            avoid: ['#power-breakout-type', '#power-panel-input'],
            body: _tk('Pick Multi to L6-20 and {Panel input} appears: the connector your panels take. Pick powerCON and the cables, jumpers and splitters all say powerCON.'),
            before: function () { switchView('power'); },
            act: function (t) {
                return t.select('#power-breakout-type', 'soca-l620').then(function () {
                    return t.wait(function () {
                        var w = wall(), row = $('#power-panel-input-row');
                        return w && w.powerBreakoutType === 'soca-l620' && row && row.style.display !== 'none';
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the Panel input did not come up');
                    return t.select('#power-panel-input', 'powercon');
                }).then(function () {
                    return t.wait(function () { var w = wall(); return w && w.powerPanelInput === 'powercon'; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the screen did not take powerCON');
                    return t.pause(PACE.rest);
                });
            },
            check: function () {
                var w = wall();
                if (!w || w.powerBreakoutType !== 'soca-l620' || A().panelInput(w).id !== 'powercon') return null;
                return _t('{screen} takes powerCON at the panels: each circuit gets an L6-20 → powerCON cable, and its jumpers and splitters are powerCON.',
                    { screen: w.name || _t('The screen') });
            }
        },
        breakoutType: {
            target: '#power-breakout-type', place: 'right', title: _tk('The breakout'),
            body: _tk('How each multi fans out to the cabinets. Multi to TRUE1 is six circuits a box; the choice drives the gear list.'),
            before: function () { switchView('power'); },
            act: function (t) {
                return t.select('#power-breakout-type', 'soca-true1').then(function () {
                    return t.wait(function () { var w = wall(); return w && w.powerBreakoutType === 'soca-true1'; });
                });
            },
            check: function () {
                var w = wall();
                return w && w.powerBreakoutType === 'soca-true1' ? _t('Each multi fans out to TRUE1: six circuits a box.') : null;
            }
        },
        // A breaker larger than what it feeds (1.7.0, owner 2026-11-11,
        // app-distro-systems.js breakerOverChecks): the wall is on Multi to
        // TRUE1 and no distro, so its Amperage box is its breaker. 30 A on
        // a TRUE1 rated 20 A reads OVER under the box and in the tray's
        // strip; back on the breaker it started on, it clears.
        breakerOver: {
            since: '1.7.0',
            target: '#power-amperage-select', place: 'right', title: _tk('A breaker past its connector'),
            avoid: ['#power-amperage-select', '#power-amperage-custom', '#power-amperage-over'],
            body: _tk('A breaker bigger than the connector it feeds, like 30 A on a TRUE1 rated 20 A, reads {OVER} here and in the {Power} tray. It is allowed but can&rsquo;t be missed; back on 20 A it clears.'),
            before: function () { switchView('power'); },
            act: function (t) {
                var w = wall();
                if (!w) throw new Error('there is no screen');
                t.mem.start = String(parseFloat(w.powerAmperage) || 20);
                var back = ['15', '16', '20'].indexOf(t.mem.start) >= 0 ? t.mem.start : '20';
                var over = function () {
                    var el = $('#power-amperage-over');
                    return el && el.style.display !== 'none' && el.textContent.trim() ? el : null;
                };
                return t.select('#power-amperage-select', 'custom').then(function () {
                    return t.type('#power-amperage-custom', '30', { enter: true });
                }).then(function () {
                    return t.wait(function () { var q = wall(); return q && Number(q.powerAmperage) === 30 && over(); });
                }).then(function (el) {
                    if (!el) throw new Error('30 A on TRUE1 did not read OVER');
                    t.mem.over = el.textContent.trim();
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.select('#power-amperage-select', back);
                }).then(function () {
                    return t.wait(function () { var q = wall(); return q && String(Number(q.powerAmperage)) === back && !over(); });
                }).then(function (ok) {
                    if (!ok) throw new Error('the breaker did not go back to ' + back + ' A');
                    t.mem.back = back;
                    return t.pause(PACE.rest);
                });
            },
            check: function (mem) {
                var w = wall();
                var el = $('#power-amperage-over');
                if (!w || !mem.over || String(Number(w.powerAmperage)) !== mem.back
                        || (el && el.style.display !== 'none')) return null;
                return _t('At 30 A it read {warning}. Back on {amps} A, it clears.', { warning: mem.over, amps: mem.back });
            }
        },
        // Average power (owner, 2026-12-01; 2026-12-14). The demo panel
        // gets an average of half its watts; Plan circuits by average power
        // packs the wall at that, and each circuit then reads its average
        // amps against its breaker, OVER only past its limit at average
        // (on its map tag with Show Circuit Amps checked, 2026-12-18).
        // Both go back as they were. The two controls sit far apart in the
        // sidebar (Watts per Panel near the top, the checkbox under Circuits),
        // too far for one ring at 1280 x 800, so the ring is on Average
        // Watts while it is typed and moves to the checkbox (t.spot) for the
        // two clicks.
        avgCircuits: {
            since: '1.7.0',
            target: '#power-panel-watts-avg',
            place: 'right', title: _tk('Average power'),
            avoid: ['#power-panel-watts-avg', '#power-plan-average-row'],
            body: _tk('{Average Watts} is the panel&rsquo;s average draw. {Plan circuits by average power} reads each circuit at its average, like 17.1 A of 20 A with {Show Circuit Amps} checked, and {OVER} only past its limit at average.'),
            before: function () { switchView('power'); },
            act: function (t) {
                var w = wall();
                if (!w) throw new Error('there is no screen');
                var max = parseFloat(w.panelWatts) || 0;
                if (!(max > 0)) throw new Error('the screen has no Watts per Panel');
                var avg = Math.round(max / 2);
                // the wall's circuits that read at average (getSocaPlan)
                var atAvg = function () {
                    var q = wall();
                    if (!q) return 0;
                    return (A().getSocaPlan(q) || []).reduce(function (n, s) {
                        return n + (s.legs || []).filter(function (l) { return l.readsAvg; }).length;
                    }, 0);
                };
                return t.type('#power-panel-watts-avg', String(avg), { enter: true }).then(function () {
                    return t.wait(function () { var q = wall(); return q && Number(q.panelWattsAvg) === avg; });
                }).then(function (ok) {
                    if (!ok) throw new Error('Average Watts did not take ' + avg);
                    return t.spot('#power-plan-average-row');
                }).then(function () {
                    return t.click('#power-plan-average');
                }).then(function () {
                    return t.wait(function () { var q = wall(); return q && q.powerPlanAverage === true && atAvg() > 0; });
                }).then(function (ok) {
                    if (!ok) throw new Error('no circuit read its average');
                    t.mem.avg = avg;
                    t.mem.atAvg = atAvg();
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.click('#power-plan-average');
                }).then(function () {
                    return t.wait(function () { var q = wall(); return q && !q.powerPlanAverage && atAvg() === 0; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the circuits did not pack at max again');
                    return t.pause(PACE.rest);
                });
            },
            check: function (mem) {
                var w = wall();
                if (!w || !mem.atAvg || w.powerPlanAverage) return null;
                return _tn('At {watts} W average, {n} circuit read their average amps. Off again, the circuits pack at max.',
                    'At {watts} W average, {n} circuits read their average amps. Off again, the circuits pack at max.', mem.atAvg, { watts: mem.avg });
            }
        },
        // Brightness (owner, 2026-12-25, #133). The demo wall goes to 60%:
        // its power is planned lower and its automatic circuits fit more
        // panels each, with a note that it is an estimate. Back to 100%
        // after, so the wall is as it was.
        brightness: {
            since: '1.8.0',
            target: '#power-brightness',
            place: 'right', title: _tk('Brightness'),
            avoid: ['#power-brightness-row', '#power-panel-watts-idle-row'],
            body: _tk('Type a screen&rsquo;s {Brightness} and the app plans its power lower, with more panels on each circuit. It is an estimate, not verified: Idle power per panel makes it closer.'),
            before: function () { switchView('power'); },
            act: function (t) {
                var w = wall();
                if (!w) throw new Error('there is no screen');
                if (!(parseFloat(w.panelWatts) > 0)) throw new Error('the screen has no Watts per Panel');
                var pct = function () { var q = wall(); return q ? A().screenBrightnessPct(q) : null; };
                var count = function () { var q = wall(); return q ? A().screenCircuits(q).length : 0; };
                t.mem.before = count();
                return t.type('#power-brightness', '60', { enter: true }).then(function () {
                    return t.wait(function () { return pct() === 60; });
                }).then(function (ok) {
                    if (!ok) throw new Error('Brightness did not take 60%');
                    t.mem.after = count();
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.type('#power-brightness', '100', { enter: true });
                }).then(function () {
                    return t.wait(function () { return pct() === 100; });
                }).then(function (ok) {
                    if (!ok) throw new Error('Brightness did not go back to 100%');
                    return t.pause(PACE.rest);
                });
            },
            check: function (mem) {
                var w = wall();
                if (!w || A().screenBrightnessPct(w) !== 100 || !(mem.after <= mem.before)) return null;
                return _tn('At 60% the wall took {n} circuit, and {before} at 100%.', 'At 60% the wall took {n} circuits, and {before} at 100%.',
                    mem.after, { before: mem.before });
            }
        },
        addDistro: {
            target: '#power-distro-add', place: 'top', title: _tk('Add a distro'),
            body: _tk('{Add distro} puts a power source in the tray. Its multis appear below it, ready to drag onto circuits.'),
            before: function () { switchView('power'); },
            act: function (t) {
                return t.click('#power-distro-add').then(function () {
                    return t.wait(function () { return distro() && $('[data-hwdock^="distro-"]'); });
                });
            },
            check: function () {
                var d = distro();
                return d ? _t('{distro} is in the tray: {volts} V, {phase}, {amps} A.', { distro: d.name || _t('The distro'), volts: d.voltage,
                    phase: Number(d.phase) === 3 ? '3φ' : '1φ', amps: d.ratingA }) : null;
            }
        },
        nameDistro: {
            target: function () { var d = distro(); return d ? '[data-lrd-field="distro-name-' + d.id + '"]' : '[data-lrd-field^="distro-name-"]'; },
            place: 'top', title: _tk('Name the distro'),
            body: _tk('Name it on its header. A distro named SL feeds SL1, SL2, and every circuit label on the wall follows.'),
            before: function () { switchView('power'); },
            act: function (t) {
                var d = distro();
                return t.type('[data-lrd-field="distro-name-' + d.id + '"]', 'SL', { enter: true }).then(function () {
                    return t.wait(function () { var q = distro(); return q && q.name === 'SL'; });
                });
            },
            check: function () { var d = distro(); return d && d.name === 'SL' ? _t('Its multis are SL1, SL2 …') : null; }
        },
        // The distro's gear (Matt, 2026-09-15: "setting the capacity of
        // the distro and different things like that") - app-power.js
        // _buildDistroGearContent, whose supply rows are 1.5's TYPE, SYSTEM,
        // INPUT and RATING per leg (app-distro-systems.js
        // _buildDistroSupplySection). Each step opens the gear again: one
        // action per step.
        // Input: only the inputs that can feed the distro's system are
        // listed, and picking one sets the rating per leg to its figure.
        distroRating: {
            since: '1.5.0',
            target: function () { var d = distro(); return d ? '[data-hwpop="distro-' + d.id + '"]' : '#hardware-dock-body .hw-dock-gear'; },
            place: 'top', title: _tk('The distro&rsquo;s input'),
            window: distroGearWindow,
            avoid: [function () { var d = distro(); return d ? '[data-lrd-field="distro-input-' + d.id + '"]' : null; }],
            body: _tk('Behind the distro&rsquo;s &#9881;, {Input} lists only what can power its {System}: cams by their amps, L21-30, CEE or Powerlock. Pick 200 A and {Rating} fills in 200 {A per leg}.'),
            before: function () { switchView('power'); closePopover(); },
            act: function (t) {
                var d = distro();
                t.mem.before = distroUse(d);
                return openDistroGear(t, d).then(function () {
                    var sel = $('[data-lrd-field="distro-input-' + d.id + '"]');
                    if (!sel) throw new Error('the distro has no Input list');
                    // 200 A cams on a US distro; on a distro whose system no
                    // cam can feed, the first input its list offers.
                    var opts = Array.prototype.slice.call(sel.options).filter(function (o) { return o.value; });
                    var pick = opts.find(function (o) { return o.value === 'cam200'; }) || opts[0];
                    if (!pick) throw new Error('the Input list offers nothing');
                    t.mem.pick = pick.value;
                    t.mem.name = pick.textContent.trim();
                    t.mem.rating = Number((/(\d+)\s*A\b/.exec(t.mem.name) || [])[1]) || null;
                    return t.select(sel, pick.value);
                }).then(function () {
                    return t.wait(function () {
                        var q = distro();
                        if (!q || q.input !== t.mem.pick) return false;
                        if (t.mem.rating && Number(q.ratingA) !== t.mem.rating) return false;
                        var lim = A().distroMainLimit(q).limitA;
                        return new RegExp('/' + (+lim.toFixed(1)) + ' A$').test(distroUse(q));
                    });
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function (mem) {
                var d = distro();
                if (!d || !mem.pick || d.input !== mem.pick) return null;
                var use = distroUse(d);
                var lim = A().distroMainLimit(d).limitA;
                if (!new RegExp('/' + (+lim.toFixed(1)) + ' A$').test(use)) return null;
                return _t('{distro} takes {input}: {amps} A per leg, and the header read {before}, now {now}.',
                    { distro: d.name || _t('The distro'), input: mem.name, amps: d.ratingA, before: mem.before, now: use });
            },
            after: function () { closePopover(); }
        },
        // The main's continuous limit (1.5, 2026-10-18): a US distro's
        // busiest leg is held to 80% of its rating unless Main 100% rated
        // is checked. Shown on the setting, not by overloading the demo:
        // checked the header reads the full rating, unchecked 80% again, so
        // the steps after find the distro as it was.
        distroMain: {
            since: '1.5.0',
            target: function () { var d = distro(); return d ? '[data-hwpop="distro-' + d.id + '"]' : '#hardware-dock-body .hw-dock-gear'; },
            place: 'top', title: _tk('The 80% limit'),
            window: distroGearWindow,
            avoid: [function () { var d = distro(); return d ? '[data-lrd-field="distro-main100-' + d.id + '"]' : null; }],
            body: _tk('A US distro is held to 80% of its rating, so 200 A reads as 160 A. {Main 100% rated} lifts that; over the limit the header shows a red {OVER}, and {Accept overload} turns it amber.'),
            before: function () { switchView('power'); closePopover(); },
            act: function (t) {
                var d = distro();
                var box = '[data-lrd-field="distro-main100-' + d.id + '"]';
                var reads = function (pct) {
                    var q = distro();
                    if (!q) return false;
                    var lim = (Number(q.ratingA) || 0) * pct;
                    return new RegExp('/' + (+lim.toFixed(1)) + ' A$').test(distroUse(q));
                };
                t.mem.start = distroUse(d);
                t.mem.note = distroLim(d);
                return openDistroGear(t, d).then(function () {
                    var cb = $(box);
                    if (!cb) throw new Error('Main 100% rated is not on this distro');
                    if (cb.checked) throw new Error('Main 100% rated is already checked');
                    return t.click(cb, { rest: PACE.acted });
                }).then(function () {
                    return t.wait(function () { var q = distro(); return q && q.main100 && reads(1); });
                }).then(function (on) {
                    if (!on) throw new Error('the header did not read the full rating');
                    t.mem.full = distroUse(distro());
                    // The popover was rebuilt with the change; the checkbox is
                    // found again by its key.
                    return t.click(box, { rest: PACE.rest });
                }).then(function () {
                    return t.wait(function () { var q = distro(); return q && !q.main100 && reads(0.8); });
                }).then(function () { return t.pause(PACE.rest); });
            },
            check: function (mem) {
                var d = distro();
                if (!d || d.main100 || !mem.full) return null;
                var use = distroUse(d);
                var lim = (Number(d.ratingA) || 0) * 0.8;
                if (!new RegExp('/' + (+lim.toFixed(1)) + ' A$').test(use)) return null;
                return _t('{Main 100% rated} read {full}; unchecked, {distro} is held to {load}.',
                    { full: mem.full, distro: d.name || _t('the distro'), load: use + (distroLim(d) ? ' ' + distroLim(d) : '') });
            },
            after: function () { closePopover(); }
        },
        distroPhase: {
            since: '1.5.0',
            target: function () { var d = distro(); return d ? '[data-hwpop="distro-' + d.id + '"]' : '#hardware-dock-body .hw-dock-gear'; },
            place: 'top', title: _tk('The distro\'s system'),
            window: distroGearWindow,
            avoid: [function () { var d = distro(); return d ? '[data-lrd-field="distro-system-' + d.id + '"]' : null; }],
            body: _tk('{System} is the service the distro runs on, US or EU, and the header wears it. Pick 120V 1&phi; and the {LEGS} line and {Balance} leave; back on 120/208V 3&phi; they return, with the phasing row under it.'),
            before: function () { switchView('power'); closePopover(); },
            act: function (t) {
                var d = distro();
                var system = '[data-lrd-field="distro-system-' + d.id + '"]';
                t.mem.start = distroInfo(d);
                return openDistroGear(t, d).then(function () {
                    return t.select(system, '120');
                }).then(function () {
                    return t.wait(function () { var q = distro(); return q && Number(q.phase) === 1 && /1φ/.test(distroInfo(q)); });
                }).then(function () {
                    return t.pause(800);
                }).then(function () {
                    // Read while the supply stands at 1φ: the header's tag,
                    // and whether the LEGS line is there.
                    var q = distro();
                    t.mem.mid = distroInfo(q);
                    t.mem.midLegs = distroLegs(q);
                    // The popover was rebuilt with the change; the select is
                    // found again by its key.
                    return t.select(system, '120/208');
                }).then(function () {
                    return t.wait(function () { var q = distro(); return q && Number(q.phase) === 3 && /3φ/.test(distroInfo(q)); });
                }).then(function () { return t.pause(800); });
            },
            check: function (mem) {
                var d = distro();
                if (!d || Number(d.phase) !== 3 || !mem.mid || !/1φ/.test(mem.mid)) return null;
                var now = distroInfo(d);
                if (!/3φ/.test(now)) return null;
                var v = { before: mem.mid, now: now }, metered = !!distroLegs(d);
                if (mem.midLegs) {
                    return metered ? _t('At 120V 1φ the header read {before}; back on 120/208V it reads {now} and the legs are metered again.', v)
                        : _t('At 120V 1φ the header read {before}; back on 120/208V it reads {now}.', v);
                }
                return metered ? _t('At 120V 1φ the header read {before} with no {LEGS} line; back on 120/208V it reads {now} and the legs are metered again.', v)
                    : _t('At 120V 1φ the header read {before} with no {LEGS} line; back on 120/208V it reads {now}.', v);
            },
            after: function () { closePopover(); }
        },
        dropMulti: {
            target: function () { var d = distro(); return d ? '[data-hwdock="slot-' + d.id + '-1"]' : '[data-hwdock^="slot-"]'; },
            place: 'top', title: _tk('Drag a multi onto the wall'),
            avoid: [function () { return multiDropPoint(); }],
            body: _tk('Drag multi 1 over the screen: the span starts at the first circuit and grows to the one under your cursor, capped at what is free. If a power change later moves a circuit, that circuit comes off again.'),
            before: function () { switchView('power'); },
            act: function (t) {
                var d = distro();
                // The circuits on multi 1, read off its chips - the count the
                // header prints (n/6) and the user sees.
                var landed = function () {
                    return $$('[data-hwdock^="tail-' + d.id + '-1-"]').filter(function (f) {
                        var x = f.closest('.lrd-tile'); return x && x.classList.contains('lrd-tile-occupied');
                    }).length;
                };
                t.mem.landed = landed;
                var onWall = function () {
                    var w = wall(); var m = (w && w.powerSocaDistro) || {};
                    return Object.keys(m).some(function (k) { return m[k] === d.id; });
                };
                t.mem.onWall = onWall;
                var slot = '[data-hwdock="slot-' + d.id + '-1"]';
                return t.drag(slot, multiDropPoint()).then(function () {
                    return t.wait(function () { return landed() > 0 || onWall(); }, 8000);
                }).then(function (ok) {
                    // A drop that did not take (a refused hit, a slow commit):
                    // once more, onto the first circuit's middle cabinet.
                    if (ok) return ok;
                    return t.drag(slot, t.cabinetPoint(wall(), { circuit: 0, mid: true })).then(function () {
                        return t.wait(function () { return landed() > 0 || onWall(); }, 8000);
                    });
                });
            },
            check: function (mem) {
                var n = mem.landed ? mem.landed() : 0;
                var d = distro();
                if (!n && mem.onWall && mem.onWall()) return _t('{distro} multi 1 is on the wall.', { distro: d.name || 'SL' });
                if (!n) return null;
                var size = A().socaBoxSize ? A().socaBoxSize(wall()) : 6;
                var v = { distro: d.name || 'SL', n: n, size: size };
                return n < size ? _t('{distro} multi 1 took {n} of {size} circuits, all the wall needs.', v) : _t('{distro} multi 1 took {n} of {size} circuits.', v);
            }
        },
        clearCircuit: {
            target: function () { var d = distro(); return d ? '[data-hwdock="tail-' + d.id + '-1-3"]' : '[data-hwdock^="tail-"]'; },
            place: 'top', title: _tk('Clear one circuit'),
            body: _tk('Drag one circuit chip back onto the tray and that one circuit comes off; the others stay put.'),
            before: function () { switchView('power'); },
            act: function (t) {
                var d = distro();
                var occupied = function () {
                    var tile = $('[data-hwdock="tail-' + d.id + '-1-3"]');
                    tile = tile && tile.closest('.lrd-tile');
                    return tile && tile.classList.contains('lrd-tile-occupied');
                };
                t.mem.wasOccupied = !!occupied();
                return t.drag('[data-hwdock="tail-' + d.id + '-1-3"]', dockDropPoint()).then(function () {
                    return t.wait(function () { return !occupied(); });
                });
            },
            check: function (mem) {
                var d = distro();
                var tile = $('[data-hwdock="tail-' + d.id + '-1-3"]');
                tile = tile && tile.closest('.lrd-tile');
                if (!mem.wasOccupied || !tile || tile.classList.contains('lrd-tile-occupied')) return null;
                var held = $$('[data-hwdock^="tail-' + d.id + '-1-"]').filter(function (f) {
                    var x = f.closest('.lrd-tile'); return x && x.classList.contains('lrd-tile-occupied');
                }).length;
                return _t('Circuit 3 is free; {n} circuits stay on {distro} 1.', { n: held, distro: d.name || 'SL' });
            }
        },
        clearMultiByMenu: {
            target: function () { var d = distro(); return d ? '[data-hwdock="slot-' + d.id + '-1"]' : '[data-hwdock^="slot-"]'; },
            place: 'top', title: _tk('Clear the whole multi'),
            avoid: [function () { var d = distro(); return d ? '[data-hwdock="slot-' + d.id + '-1"]' : null; }],
            item: function () { var d = distro(); return _t('Unplug {name}', { name: ((d && d.name) || 'SL') + '1' }); },
            body: _tk('Right-click the multi&rsquo;s header and pick {item}: every circuit on it comes off at once, one undoable step. The multi keeps its number and its type.'),
            before: function () { switchView('power'); },
            act: function (t) {
                var d = distro();
                t.mem.before = multiHeld(d, 1);
                return t.rightClick('[data-hwdock="slot-' + d.id + '-1"]').then(function () {
                    t.mem.label = clearLabel();
                    return t.pickMenu('hw-clear');
                }).then(function () {
                    return t.wait(function () { return multiHeld(distro(), 1) === 0; });
                });
            },
            check: function (mem) {
                var d = distro();
                if (!mem.before || multiHeld(d, 1)) return null;
                return _t('{item}: {n} circuits came off {distro} 1; it is free again.', { item: mem.label || _t('Clear'), n: mem.before, distro: d.name || 'SL' });
            }
        },
        multiCableSheet: {
            target: function () { var d = distro(); return d ? '[data-lrd-field="power-cable-sheet-' + d.id + '-1"]' : '#hardware-dock-body .hw-dock-cablebtn'; },
            place: 'top', title: _tk('The multi&rsquo;s cable sheet'),
            body: _tk('The &#8801; on an occupied multi flips its chips into a sheet: a length and connector per circuit, Tab down the column.'),
            before: function () { switchView('power'); },
            act: function (t) {
                var d = distro();
                return t.click('[data-lrd-field="power-cable-sheet-' + d.id + '-1"]').then(function () {
                    return t.wait(function () { return $('#hardware-dock-body [data-lrd-field^="power-cable-ft-"]'); });
                }).then(function (ft) {
                    if (!ft) throw new Error('the sheet did not open');
                    var m = ft.dataset.lrdField.match(/^power-cable-ft-(\d+)-(\d+)$/);
                    t.mem.circuit = m ? Number(m[2]) : null;
                    return t.spot(ft.closest('.hw-dock-cablesheet') || ft).then(function () {
                        return t.pause(PACE.opened);
                    }).then(function () { return t.type(ft, '25'); });
                }).then(function () {
                    return t.wait(function () {
                        var w = wall(); var c = w && w.powerCircuitCables && w.powerCircuitCables[t.mem.circuit];
                        return c && Number(c.ft) === 25;
                    });
                });
            },
            check: function (mem) {
                var w = wall(); var c = w && w.powerCircuitCables && w.powerCircuitCables[mem.circuit];
                if (!c || Number(c.ft) !== 25) return null;
                var text = A().powerCircuitCable ? A().powerCircuitCable(w, mem.circuit) : null;
                return _t('The first circuit carries {cable}.', { cable: text && text.text ? text.text : _t('a 25 ft cable') });
            },
            after: function () {
                var d = distro();
                if (d && A()._setCableSheetOpen) { A()._setCableSheetOpen(d.id, 1, false); if (mode() === 'power') A().renderHardwareDock(); }
            }
        },
        // The distro's cable list (1.7.0, owner 2026-11-24: "the distro
        // thing is just a window that allows the lists of all cable lengths
        // and extensions"): the processor's list on the power side, one
        // section per cable the distro carries; the tray header's ≡ opens
        // every distro's at once.
        distroCableList: {
            since: '1.7.0',
            target: function () { var d = distro(); return d ? '[data-lrd-field="power-distro-list-' + d.id + '"]' : '#hardware-dock-body .hw-dock-cablebtn-distro'; },
            place: 'top', title: _tk('Every cable on the distro'),
            body: _tk('The &#8801; on the distro&rsquo;s header opens one list of its cables: power in, home runs and circuit cables. The &#8801; at the top of the tray opens every distro&rsquo;s list at once.'),
            before: function () { switchView('power'); closePopover(); closeDistroList(); },
            act: function (t) {
                var d = distro();
                return t.click('[data-lrd-field="power-distro-list-' + d.id + '"]').then(function () {
                    return t.wait(function () {
                        var l = distroList();
                        return l && l.querySelector('[data-lrd-distro-list-sec="multi:1"]') ? l : null;
                    }, 4000);
                }).then(function (l) {
                    if (!l) throw new Error('the list did not open with the multi in it');
                    return t.spot(l).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                var d = distro(), l = distroList();
                if (!d || !l || !l.querySelector('[data-lrd-distro-list-sec="multi:1"]')) return null;
                var n = l.querySelectorAll('[data-lrd-distro-list-sec^="multi:"]').length;
                var v = { distro: d.name || 'SL', n: n };
                return n > 1 ? _t('One list holds the power in and every multi’s cables on {distro} ({n} multis).', v)
                    : _t('One list holds the power in and every multi’s cables on {distro}.', v);
            },
            after: function () { closeDistroList(); }
        },
        // Feet or meters (1.5, app-cable-units.js): the Unit select beside
        // the jumper fields sets the show's one cable unit. Its own change
        // handler asks first when lengths are typed - a native confirm the
        // guide's hand cannot answer - so the act sets the unit through
        // setCableUnit(unit, false), the path an answered Yes takes. It goes
        // to m and back to ft: the steps after are written in feet.
        cableUnit: {
            since: '1.5.0',
            target: '#power-jump-unit', place: 'right', title: _tk('Feet or meters'),
            avoid: ['#power-jump-unit'],
            body: _tk('{Unit}, under the jumper fields, switches the whole show between ft and m, and every cable length follows. Here it goes to m and back to ft.'),
            before: function () { switchView('power'); },
            act: function (t) {
                var label = function () {
                    var v = $('#power-jump-v'), s = v && v.nextElementSibling;
                    return s && s.hasAttribute('data-cable-unit') ? s.textContent.trim() : '';
                };
                var pick = function (unit) {
                    return t.hover('#power-jump-unit').then(function (p) {
                        press(true);
                        ripple(p.x, p.y);
                        return t.pause(90);
                    }).then(function () {
                        press(false);
                        A().setCableUnit(unit, false);
                        return t.wait(function () {
                            var sel = $('#power-jump-unit');
                            return A().cableUnit() === unit && sel && sel.value === unit && label() === unit;
                        });
                    });
                };
                return pick('m').then(function (ok) {
                    if (!ok) throw new Error('the show did not switch to meters');
                    t.mem.mid = label();
                    return t.pause(PACE.acted);
                }).then(function () {
                    return pick('ft');
                }).then(function (ok) {
                    if (!ok) throw new Error('the show did not switch back to feet');
                    return t.pause(PACE.rest);
                });
            },
            check: function (mem) {
                var w = wall();
                if (mem.mid !== 'm' || A().cableUnit() !== 'ft' || !w) return null;
                var v = Number(w.powerJumpV), h = Number(w.powerJumpH);
                return _t('In meters the power jumpers read {v} m and {h} m; back in feet they read {v} ft and {h} ft again.', { v: v, h: h });
            }
        },
        // Cable stock (1.5.3, app-cable-stock.js): the cable lengths the
        // show has on hand, in Preferences > Cable stock. The lists are the
        // show's and Save gives them to it. The guide never stores the
        // person's preferences, so its hand presses Save and the act gives
        // the lists to the show through applyCableStockPreferences, the
        // path Save takes for them; the dialog closes on the way out.
        cableStock: {
            since: '1.5.3',
            // Preferences on Cable stock stays up into the next step, A
            // list for each kind of cable (owner, 2026-11-04).
            window: 'prefs:stock',
            target: '#pref-cable-stock-all-ft', place: 'bottom', title: _tk('Cable stock'),
            avoid: ['#pref-cable-stock-all-ft', '#preferences-save'],
            body: _tk('In {Preferences}, {Cable stock}, type the lengths this show has on hand: 25, 50, 100. Each run is then written as the stock pieces that make it, and a preset keeps the list for the next show.'),
            before: function () {
                switchView('power');
                openPrefsTab('stock');
            },
            act: function (t) {
                return t.type('#pref-cable-stock-all-ft', '25, 50, 100').then(function () {
                    return t.hover('#preferences-save');
                }).then(function (p) {
                    press(true);
                    ripple(p.x, p.y);
                    return t.pause(90);
                }).then(function () {
                    press(false);
                    A().applyCableStockPreferences();
                    return t.wait(function () { return A().cableStockList('multi', 'ft').join(',') === '25,50,100'; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the show did not take the cable stock');
                    return t.pause(PACE.rest);
                });
            },
            check: function () {
                if (A().cableStockList('multi', 'ft').join(',') !== '25,50,100') return null;
                return _t('This show has 25, 50 and 100 ft cables on hand. A 125 ft run is written {pieces}.', { pieces: A().cableStockText(125, 'multi') });
            },
            after: function () { closePrefs(); }
        },
        // The breakdown (app-cable-units.js breakCableLength): the least
        // extra length, then the fewest pieces. The typed 125 stays in the
        // field; the tags, the pull sheet and the binder write 100'+25',
        // and the pull sheet counts one of each.
        cableStockPieces: {
            since: '1.5.3',
            target: function () { var w = wall(); return w ? '[data-lrd-field^="power-soca-length-' + w.id + '-"]' : '[data-lrd-field^="power-soca-length-"]'; },
            place: 'top', title: _tk('A run made of stock pieces'),
            body: _tk('Type 125 as the multi&rsquo;s home run. The field keeps 125; the pull sheet and the binder write it as 100&rsquo;+25&rsquo; and count one of each.'),
            before: function () { switchView('power'); closePrefs(); },
            act: function (t) {
                var w = wall();
                var sel = '[data-lrd-field^="power-soca-length-' + w.id + '-"]';
                return t.type(sel, '125').then(function () {
                    return t.wait(function () {
                        var l = wall(); var m = (l && l.powerSocaLengths) || {};
                        return Object.keys(m).some(function (k) { return Number(m[k]) === 125; });
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the home run did not take');
                    return t.pause(PACE.rest);
                });
            },
            check: function () {
                var a = A();
                var multi = (a.buildPullSheet().totals || []).filter(function (r) { return r.type === 'Multi'; });
                var lengths = multi.map(function (r) { return r.length + ' x' + r.qty; });
                if (lengths.indexOf("100' x1") < 0 || lengths.indexOf("25' x1") < 0) return null;
                return _t('The 125 ft home run is written {pieces}: the pull sheet lists one 100 ft and one 25 ft multi.', { pieces: a.cableStockText(125, 'multi') });
            }
        },
        // A list per kind (1.6.0, app-cable-stock.js): multis, data, power,
        // L21-30 and Harting home runs, direct-output cables and feeders.
        // The kinds' lists are kept apart from the one shared list, so the
        // multis get theirs again and the feeders a list of their own; the
        // Feeder step types a length this list makes. Save is pressed the
        // way the Cable stock step presses it.
        cableStockPerKind: {
            since: '1.6.0',
            // Right after Cable stock, in the Preferences it left up; the
            // stock pieces step after it types into the tray, so this
            // step's after() closes Preferences.
            window: 'prefs:stock',
            target: '#pref-cable-stock-per-kind', place: 'bottom', title: _tk('A list for each kind of cable'),
            avoid: ['#pref-cable-stock-per-kind', '#pref-cable-stock-multi-ft', '#pref-cable-stock-feeder-ft', '#preferences-save'],
            body: _tk('Turn on {A list for each kind of cable} and each kind gets its own lengths. Here the multis keep 25, 50 and 100, and the power in cables come in 50 and 100.'),
            before: function () {
                switchView('power');
                openPrefsTab('stock');
                // Held up from Cable stock, the dialog was never opened
                // again, and the Save that step pressed spent the lists it
                // opened with (applyCableStockPreferences). They are the
                // fields as they stand, the show's lists since that Save:
                // what an open of the dialog would read now.
                var a = A();
                if (a._prefsCableStockAtOpen === undefined && a.readCableStockUI) {
                    a._prefsCableStockAtOpen = JSON.stringify(a.readCableStockUI());
                }
            },
            act: function (t) {
                return t.click('#pref-cable-stock-per-kind').then(function () {
                    return t.wait(function () {
                        var c = $('#pref-cable-stock-per-kind'), f = $('#pref-cable-stock-feeder-ft');
                        return c && c.checked && f && f.offsetParent !== null;
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the lists for each kind did not come up');
                    return t.type('#pref-cable-stock-multi-ft', '25, 50, 100');
                }).then(function () {
                    return t.type('#pref-cable-stock-feeder-ft', '50, 100');
                }).then(function () {
                    return t.hover('#preferences-save');
                }).then(function (p) {
                    press(true);
                    ripple(p.x, p.y);
                    return t.pause(90);
                }).then(function () {
                    press(false);
                    A().applyCableStockPreferences();
                    return t.wait(function () { return A().cableStockList('feeder', 'ft').join(',') === '50,100'; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the show did not take the lists');
                    return t.pause(PACE.rest);
                });
            },
            check: function () {
                var a = A();
                if (a.cableStockList('feeder', 'ft').join(',') !== '50,100'
                        || a.cableStockList('multi', 'ft').join(',') !== '25,50,100') return null;
                return _t('Multis come in 25, 50 and 100 ft, power in cables in 50 and 100 ft: a 150 ft power in cable is written {pieces}.', { pieces: a.cableStockText(150, 'feeder') });
            },
            after: function () { closePrefs(); }
        },
        powerCableTags: {
            target: '#show-power-cable-tags', place: 'right', title: _tk('Show Cable Tags (power)'),
            body: _tk('Check it and each circuit&rsquo;s cable prints as a gold tag beside its label on the wall and in the export.'),
            before: function () { switchView('power'); },
            act: function (t) {
                return t.click('#show-power-cable-tags').then(function () {
                    return t.wait(function () { var w = wall(); return w && w.showPowerCableTags === true; });
                });
            },
            check: function () {
                var w = wall();
                if (!w || w.showPowerCableTags !== true) return null;
                var has = w.powerCircuitCables && Object.keys(w.powerCircuitCables).length;
                return has ? _t('The 25 ft cable prints as a gold tag beside its circuit.') : _t('Each circuit’s cable prints as a gold tag beside its label.');
            }
        },
        // 2fers and 3fers, straight through (the owner's rulings,
        // 2026-10-19). At 150 W a cabinet a row of the demo wall (1,800 W)
        // is more than half a circuit, so no two rows ever share; a column
        // (900 W) is under a third of one (a 208V / 20A circuit packs to
        // 80%, 3,328 W, 2026-10-22; the owner kept the 3fer story with
        // lighter demo panels). So the section turns the circuits down the
        // columns, shares them in automatic mode, takes one 3fer over by
        // hand (it stays a 3fer), turns custom mode on (it starts empty),
        // fills the wall as custom runs (the same 3fers as automatic) and
        // re-deals two of them as 2fers with a sweep.
        powerColumns: {
            target: '.power-flow-pattern-btn[data-pattern="tl-v"]', place: 'right', title: _tk('Circuits down the columns'),
            avoid: ['.power-flow-pattern-btn[data-pattern="tl-v"]'],
            body: _tk('Under {Flow Pattern}, press {Top-left, vertical first}, so each circuit runs down whole columns. A wall cabled across shares rows the same way; on this wall a row is too much load to share.'),
            before: function () { switchView('power'); },
            act: function (t) {
                return t.click('.power-flow-pattern-btn[data-pattern="tl-v"]').then(function () {
                    return t.wait(function () { var w = wall(); return w && w.powerFlowPattern === 'tl-v'; });
                });
            },
            check: function () {
                var w = wall();
                if (!w || w.powerFlowPattern !== 'tl-v') return null;
                var circuits = A().screenCircuits(w);
                if (!circuits.length) return null;
                var cols = {};
                (circuits[0].panels || []).forEach(function (p) { cols[p.col] = true; });
                return _t('{n} circuits now run down the columns, {columns} columns to a circuit.', { n: circuits.length, columns: Object.keys(cols).length });
            }
        },
        splitters: {
            target: '#power-splitters-enabled', place: 'right', title: _tk('Share runs through 3fers'),
            avoid: ['#power-splitters-enabled', '#main-canvas'],
            body: _tk('Turn on {Share circuits via splitters} and each column, or each row on a wall cabled across, becomes a run of its own, with neighbors sharing one circuit through a 2fer or 3fer while the load fits.'),
            before: function () { switchView('power'); },
            act: function (t) {
                return t.click('#power-splitters-enabled').then(function () {
                    return t.wait(function () { return A().getPowerSplitters(wall()).enabled && sharedCircuits(wall()).length; });
                });
            },
            check: function () {
                var w = wall();
                var shared = sharedCircuits(w);
                if (!w || A().isCustomPower(w) || !shared.length) return null;
                if (shared.some(function (s) { return s.over; })) return null;
                var load = A().shareLoad(w, shared[0].runIds);
                var cap = A().circuitCapacity(w);
                return _t('{n} circuits, each a {ways}fer of {ways} column runs: {amps} A against {usable} A usable on a {breaker} A breaker.',
                    { n: shared.length, ways: shared[0].ways, amps: load.amps.toFixed(1), usable: +load.cap.toFixed(1), breaker: +cap.breakerA.toFixed(1) });
            }
        },
        // A take-over in automatic mode (canvas.js Alt+click): the shared
        // circuit keeps its runs, each run head after the first marked on
        // the drawn path, so it still draws, tags and counts as a 3fer.
        takeOver: {
            since: '1.5.3',
            target: '#main-canvas', place: 'top', title: _tk('Take over a 3fer'),
            avoid: [function () { var w = wall(); return w ? T.cabinetPoint(w, { circuit: 1, mid: true, raw: true }) : null; }],
            body: _tk('Hold Alt and click a circuit to take it over and redraw it by hand. A 3fer you take over keeps its three runs, so it stays a 3fer.'),
            before: function () { switchView('power'); },
            act: function (t) {
                var w = wall();
                var c = A().screenCircuits(w)[1];
                if (!c || (c.runIds || []).length < 2) throw new Error('the second circuit is not shared');
                t.mem.num = c.num;
                var pt = t.cabinetPoint(w, { circuit: 1, mid: true });
                return t.moveTo(pt, { badge: 'Alt' }).then(function () {
                    A().updateOverrideHover(true, pt.worldX, pt.worldY);
                    return t.pause(PACE.hover);   // the lit circuit, read
                }).then(function () {
                    press(true);
                    t.canvasDown(pt, { altKey: true });
                    t.canvasUp(pt, { altKey: true });
                    press(false);
                    ripple(pt.x, pt.y);
                    return t.wait(function () { return A()._overrideEditing && A().isRunOverridden(wall(), 'power', t.mem.num); });
                }).then(function (ok) {
                    if (!ok) throw new Error('the circuit was not taken over');
                    badge('');
                    // left open for redrawing: a take-over that ends
                    // unchanged goes back to automatic (2026-11-03), so
                    // the step reads it while it is open and `after` ends it
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                var w = wall();
                if (!w || mem.num == null || !A().isRunOverridden(w, 'power', mem.num)) return null;
                var c = A().screenCircuits(w).find(function (x) { return x.num === mem.num; });
                var runs = c ? (c.runIds || []).length : 0;
                var shared = sharedCircuits(w).find(function (s) { return s.num === mem.num; });
                if (runs < 2 || !shared || shared.ways !== runs) return null;
                return _t('Circuit {num} is now drawn by hand and is still a {runs}fer of {runs} runs.', { num: mem.num, runs: runs });
            },
            after: function () {
                var a = A();
                if (a && a._overrideEditing && a.endOverrideEdit) { try { a.endOverrideEdit(); } catch (e) {} }
            }
        },
        // Custom mode ON starts empty (the owner's ruling, 2026-10-19):
        // every circuit on the screen, take-overs and typed circuit labels
        // included, is wiped in the toggle's one history entry.
        customPower: {
            since: '1.5.3',
            target: '#power-custom-toggle', place: 'right', title: _tk('Custom mode for power'),
            body: _tk('Custom mode hands you the runs: turn it on and the screen starts empty. Every circuit, take-over and typed circuit label is wiped.'),
            before: function () { switchView('power'); },
            act: function (t) {
                var w = wall();
                t.mem.taken = !!(w && (w.powerCustomOverrides || []).length);
                return t.click('#power-custom-toggle').then(function () {
                    return t.wait(function () { var l = wall(); return l && A().isCustomPower(l); });
                });
            },
            check: function (mem) {
                var w = wall();
                if (!w || !A().isCustomPower(w)) return null;
                var paths = w.powerCustomPaths || {};
                var drawn = Object.keys(paths).filter(function (k) { return (paths[k] || []).length; }).length;
                if (drawn || (w.powerCustomOverrides || []).length) return null;
                return mem.taken ? _t('Custom mode is on and nothing is drawn: the taken-over 3fer went with the rest.')
                    : _t('Custom mode is on and nothing is drawn yet.');
            }
        },
        // The fill: drag across the wall (custom mode's own drag selects
        // cabinets), press a pattern button. With sharing on the fill cuts
        // the way automatic mode does (app-custom-runs.js
        // _chunkPicksIntoShares): a run per column, neighbors on one
        // circuit while the load fits.
        customDraw: {
            since: '1.5.3',
            target: '.power-flow-pattern-btn[data-pattern="tl-v"]', place: 'right', title: _tk('Draw the circuits'),
            avoid: ['.power-flow-pattern-btn[data-pattern="tl-v"]', '#main-canvas'],
            body: _tk('Drag across the cabinets, then press {Top-left, vertical first}. With sharing on you get what automatic mode makes: a run per column (or per row on a wall cabled across), neighbors sharing a 3fer while the load fits.'),
            before: function () { switchView('power'); },
            act: function (t) {
                var w = wall();
                if (!w || !A().isCustomPower(w)) throw new Error('custom mode is not on');
                var p0 = t.cabinetPoint(w, { index: 0 });
                var p1 = t.cabinetPoint(w, { index: w.panels.length - 1 });
                return t.hover(p0).then(function () {
                    press(true);
                    t.canvasDown(p0);
                    return t.pause(PACE.dragPress);
                }).then(function () {
                    t.canvasMove({ x: p0.x + 6, y: p0.y + 6 });
                    return t.canvasGlide(p1, null, PACE.dragTravel);
                }).then(function () {
                    t.canvasMove(p1);
                    return t.pause(PACE.hover);
                }).then(function () {
                    t.canvasUp(p1);
                    press(false);
                    return t.wait(function () { return A().powerCustomSelection && A().powerCustomSelection.size > 0; }, 1500);
                }).then(function (sel) {
                    if (!sel) throw new Error('the drag selected no cabinets');
                    return t.pause(PACE.sweepRest);
                }).then(function () {
                    return t.click('.power-flow-pattern-btn[data-pattern="tl-v"]');
                }).then(function () {
                    return t.wait(function () { return A().usesCustomCircuits(wall()) && sharedCircuits(wall()).length; });
                });
            },
            check: function () {
                var w = wall();
                if (!w || !A().usesCustomCircuits(w)) return null;
                var shared = sharedCircuits(w);
                if (!shared.length || shared.some(function (s) { return s.over; })) return null;
                var runs = A().screenCircuits(w).reduce(function (n, c) { return n + ((c.runIds || []).length || 1); }, 0);
                return _t('{n} column runs drawn by hand, shared as {sizes}, the same as automatic mode.',
                    { n: runs, sizes: A()._nferSizesLabel(shared.map(function (s) { return s.ways; })) });
            },
            // The fill leaves the selection standing (a person may press
            // another pattern); the app's own Esc drops it. Dropped here on
            // the way out, the way a sheet a step opened is closed, so the
            // wall the next step sweeps is not dimmed under 72 lit cabinets.
            after: function () {
                var a = A();
                if (a && a.powerCustomSelection && a.powerCustomSelection.size) {
                    a.powerCustomSelection.clear();
                    a.updateCustomPowerUI();
                    if (R()) R().render();
                }
            }
        },
        // The batch verb on runs picked by hand (canvas.js Alt+drag arms
        // the sweep, app-dock-menus.js _prepareBatchMenu deals it): it
        // works in automatic mode, in custom mode and across a group, and
        // never deals a circuit past its amps; runs that do not fit
        // together stay on circuits of their own.
        sweepShare: {
            since: '1.5.3',
            target: '#main-canvas', place: 'top', title: _tk('2fer the runs you pick'),
            avoid: [function () { var w = wall(); return w ? T.cabinetPoint(w, { circuit: 0, mid: true, raw: true }) : null; },
                    function () { var w = wall(); return w ? T.cabinetPoint(w, { circuit: 1, mid: true, raw: true }) : null; }],
            body: _tk('Hold Alt and drag across circuits to pick them, then right-click and pick 2fer them. It works in either mode and across a group, and runs that do not fit together stay plain.'),
            before: function () { switchView('power'); },
            act: function (t) {
                var w = wall();
                var circuits = A().screenCircuits(w);
                if (circuits.length < 2) throw new Error('fewer than two circuits to sweep');
                var c0 = t.cabinetPoint(w, { circuit: 0, mid: true });
                var c1 = t.cabinetPoint(w, { circuit: 1, mid: true });
                return t.hover(c0, { badge: 'Alt' }).then(function () {
                    press(true);
                    t.canvasDown(c0, { altKey: true });
                    return t.pause(PACE.dragPress);
                }).then(function () {
                    t.canvasMove({ x: c0.x + 6, y: c0.y + 6 }, { altKey: true });
                    return t.canvasGlide(c1, { altKey: true }, PACE.sweep);
                }).then(function () {
                    t.canvasMove(c1, { altKey: true });
                    return t.pause(PACE.hover);
                }).then(function () {
                    t.canvasUp(c1, { altKey: true });
                    press(false);
                    return t.wait(function () { var s = A()._sweepSelection; return s && (s.nums || []).length >= 2; });
                }).then(function (sel) {
                    if (!sel) throw new Error('the sweep picked no circuits');
                    return t.pause(PACE.sweepRest);
                }).then(function () {
                    return t.rightClick(c1);
                }).then(function () {
                    var item = $('#context-menu [data-action="hw-batch-n0"]');
                    t.mem.label = item ? item.textContent.trim() : '';
                    if (!/^2fer them/.test(inEnglish(t.mem.label))) throw new Error('the menu offers no 2fer them');
                    return t.pickMenu('hw-batch-n0');
                }).then(function () {
                    return t.wait(function () {
                        return !A()._sweepSelection && sharedCircuits(wall()).some(function (s) { return s.ways === 2; });
                    });
                });
            },
            check: function (mem) {
                var w = wall();
                var shared = sharedCircuits(w);
                var pairs = shared.filter(function (s) { return s.ways === 2; });
                if (!pairs.length || shared.some(function (s) { return s.over; })) return null;
                var ids = pairs.reduce(function (all, s) { return all.concat(s.runIds); }, []);
                return _t('{item}: runs {first} to {last} now share in pairs, each within its amps.',
                    { item: mem.label || '2fer', first: Math.min.apply(null, ids), last: Math.max.apply(null, ids) });
            }
        },
        balance: {
            target: function () { var d = distro(); return d ? '[data-lrd-field="distro-balance-' + d.id + '"]' : '#hardware-dock-body .hw-dock-btn'; },
            place: 'top', title: _tk('Balance the legs'),
            body: _tk('A 3-phase distro carries live leg meters. {Balance} proposes which breakers a short multi should land on; nothing moves until {Apply}.'),
            before: function () { switchView('power'); },
            act: function (t) {
                var d = distro();
                return t.click('[data-lrd-field="distro-balance-' + d.id + '"]').then(function () {
                    return t.wait(function () { return $('#balance-modal'); }, 2500);
                }).then(function (m) {
                    if (!m) throw new Error('the Balance dialog did not open');
                    t.mem.opened = true;
                    t.mem.apply = !!m.querySelector('.balance-apply');
                    return t.spot(m.querySelector('.modal-content') || m).then(function () { return t.pause(1000); });
                }).then(function () {
                    var m = $('#balance-modal');
                    if (!m) return;
                    var btn = m.querySelector('.balance-apply') || $$('.balance-close', m).pop();
                    return t.click(btn, { rest: PACE.acted });
                });
            },
            check: function (mem) {
                if (!mem.opened) return null;
                return mem.apply ? _t('{Balance} moved the short multi onto evener breakers.')
                    : _t('{Balance} opened; nothing to move on this distro yet, so it closed.');
            },
            after: function () { var m = $('#balance-modal'); if (m) m.remove(); }
        },
        // The power in's neutral (2026-11-11, app-neutral.js): N on the
        // LEGS line is what the neutral carries with the LED supplies'
        // harmonics, and Neutral behind the gear says 100% or 200%. It
        // follows Land it again, with multi 1 on the demo wall. The wall is
        // a 208V screen on a 208V multi output, line to line, so nothing
        // returns on the neutral; for this step the guide puts it on 120V
        // and the output on 120V, line to neutral (before), and puts both
        // back as the step is left (after), so the steps after find the
        // show as it was. The one action is the setting: 200% doubles the
        // neutral's rating, and 100% again.
        distroNeutral: {
            since: '1.7.0',
            target: function () { var d = distro(); return d ? '[data-hwpop="distro-' + d.id + '"]' : '#hardware-dock-body .hw-dock-gear'; },
            place: 'top', title: _tk('The neutral'),
            window: distroGearWindow,
            avoid: [function () { var d = distro(); return d ? '[data-lrd-field="distro-neutral-' + d.id + '"]' : null; },
                    function () { var d = distro(); return d ? '[data-lrd-neutral="' + d.id + '"]' : null; }],
            body: _tk('On 120V here, N on the {LEGS} line is the neutral&rsquo;s current: LED supplies add harmonics even legs cannot cancel. Set a 100% or 200% neutral behind the &#9881;; past it, the {Power} tab warns.'),
            before: function () {
                switchView('power'); closePopover();
                var a = A(), w = wall(), d = distro();
                if (w && a.currentLayer !== w) a.selectLayer(w);
                neutralDemo = null;
                if (!w || !d || distroNeutralNow(d)) return;
                // The distro's 208V multi rows, on 120V for the step.
                var sys = a.distroSystem(d);
                var rows = a.distroRows(d).map(function (r) { return Object.assign({}, r); });
                var moved = rows.filter(function (r) {
                    var conn = a.distroConnector(r.connector);
                    return r.coupling === 'll' && conn && conn.kind === 'multi' && conn.id !== 'l2130'
                        && a.connectorCouplings(conn, sys).some(function (o) { return o.coupling === 'ln'; });
                });
                if (!moved.length) return;
                neutralDemo = { d: d.id, rows: a.distroRows(d).map(function (r) { return Object.assign({}, r); }),
                                volts: w.powerVoltage, breakout: w.powerBreakoutType, layer: w.id };
                moved.forEach(function (r) { r.coupling = 'ln'; });
                a.updateDistro(d.id, { outputRows: rows }, 'Tutorial');
                a.setScreenVoltage(w, 120);
                a.updateLayers([w]);
                if (a.loadLayerToInputs) a.loadLayerToInputs();
                if (a.renderHardwareDock) a.renderHardwareDock();
            },
            act: function (t) {
                var d = distro();
                if (!d) throw new Error('there is no distro');
                var sel = '[data-lrd-field="distro-neutral-' + d.id + '"]';
                var reads = function () { var e = $('[data-lrd-neutral-reads="' + d.id + '"]'); return e ? e.textContent.trim() : ''; };
                var chip = function () { var e = $('[data-lrd-neutral="' + d.id + '"]'); return e ? e.textContent.trim() : ''; };
                return t.wait(function () { return distroNeutralNow(d) && chip(); }, 4000).then(function (ok) {
                    if (!ok) throw new Error('the distro carries no 120V circuits to read a neutral from');
                    t.mem.chip = chip();
                    t.mem.amps = distroNeutralNow(d).amps;
                    return t.spot('[data-lrd-neutral="' + d.id + '"]').then(function () { return t.pause(900); });
                }).then(function () {
                    return openDistroGear(t, d);
                }).then(function () {
                    if (!$(sel)) throw new Error('the distro has no Neutral setting');
                    return t.select(sel, '200');
                }).then(function () {
                    return t.wait(function () { var q = distro(); return q && q.neutral200 && /^\d/.test(inEnglish(reads())); });
                }).then(function (on) {
                    if (!on) throw new Error('the distro did not take a 200% neutral');
                    t.mem.at200 = inEnglish(reads());
                    return t.pause(PACE.acted);
                }).then(function () {
                    // The popover was rebuilt with the change; the select is
                    // found again by its key.
                    return t.select(sel, '100');
                }).then(function () {
                    return t.wait(function () { var q = distro(); return q && !q.neutral200; });
                }).then(function () {
                    t.mem.at100 = inEnglish(reads());
                    return t.pause(PACE.rest);
                });
            },
            check: function (mem) {
                var d = distro();
                if (!d || d.neutral200 || !mem.at200 || !mem.at100 || !(mem.amps > 0)) return null;
                var v = { amps: Math.round(mem.amps), chip: mem.chip, wide: mem.at200.split(',')[0], plain: mem.at100.split(',')[0] };
                return mem.chip ? _t('On 120V the neutral carries about {amps} A with the LED supplies’ harmonics ({chip} on the {LEGS} line). A 200% neutral is rated {wide}; back at 100%, {plain}.', v)
                    : _t('On 120V the neutral carries about {amps} A with the LED supplies’ harmonics. A 200% neutral is rated {wide}; back at 100%, {plain}.', v);
            },
            after: function () {
                closePopover();
                // The wall and its output back as the step found them.
                var s = neutralDemo, a = A();
                neutralDemo = null;
                if (!s || !a) return;
                var w = screens().find(function (l) { return l.id === s.layer; });
                if (w) {
                    // The breakout first, then the voltage through the one
                    // writer, which keeps it since it suits the voltage.
                    w.powerBreakoutType = s.breakout;
                    a.setScreenVoltage(w, s.volts);
                    a.updateLayers([w]);
                }
                if (a.getDistros().some(function (x) { return x.id === s.d; })) {
                    a.updateDistro(s.d, { outputRows: s.rows }, 'Tutorial');
                }
                if (a.loadLayerToInputs) a.loadLayerToInputs();
                if (a.renderHardwareDock) a.renderHardwareDock();
            }
        },
        // Header/Footer (app-rigging.js): the bars above and below each
        // wall. Seven steps - the tab, the sizes, Auto, dragging a bar,
        // Custom, the side, the totals - and the binder's Header/Footer
        // checkbox (riggingSheet) with the exports.
        riggingTab: {
            since: '1.7.0',
            target: '.view-tab[data-mode="rigging"]', place: 'bottom', title: _tk('The Header/Footer tab'),
            body: _tk('{Header/Footer} sits right of {Power}. Its panel on the left builds the header bars (above the wall) and footer bars (below it) for each screen.'),
            before: function () { switchView('power'); },
            act: function (t) {
                return t.click('.view-tab[data-mode="rigging"]').then(function () { return t.pause(PACE.rest); });
            },
            check: function () {
                return mode() === 'rigging' ? _t('{Header/Footer}: the wall stands in its {Show Look} place, with no bars yet.') : null;
            }
        },
        riggingSizes: {
            since: '1.7.0',
            target: '#rigging-size-picker', place: 'right', title: _tk('Pick the bar sizes'),
            body: _tk('Light the bar sizes you have; the + opens 3 to 6 and a box for any other size. Say the truck holds only doubles and triples: switch the single off, open the + and light the 3.'),
            before: function () {
                switchView('rigging');
                var w = wall();
                // The + is a toggle kept on the app, not in the show: an
                // earlier run left open would close here and hide the 3.
                A()._riggingMoreOpen = false;
                if (w) A().setSelectedLayersByIds([w.id], w.id);
                A().refreshRiggingPanel();
            },
            act: function (t) {
                var picks = ['1', '#rigging-size-more', '3'];
                return picks.reduce(function (chain, size) {
                    return chain.then(function () {
                        var sel = size.charAt(0) === '#' ? size : '#rigging-size-picker [data-size="' + size + '"]';
                        return t.click(sel).then(function () { return t.pause(250); });
                    });
                }, Promise.resolve());
            },
            check: function () {
                var w = wall();
                var s = w && w.riggingSizes;
                return s && s.join(',') === '2,3' ? _t('Lit: the double and the triple. {Auto} will use only these.') : null;
            }
        },
        riggingAuto: {
            since: '1.7.0',
            target: '#rigging-tool-picker', place: 'right', title: _tk('Auto'),
            body: _tk('{Auto} fits the fewest bars of the lit sizes across the screen, mirrored when it can be, with no extra singles, and picking it again lays them again. {Select All Screens} lines up every screen so one {Auto} does the lot.'),
            before: function () { switchView('rigging'); },
            act: function (t) {
                return t.click('.rigging-tool-btn[data-tool="auto"]').then(function () {
                    return t.wait(function () { var w = wall(); return w && w.riggingBars && w.riggingBars.length; });
                }).then(function () { return t.pause(PACE.rest); });
            },
            check: function () {
                var w = wall();
                var bars = (w && w.riggingBars) || [];
                var sum = bars.reduce(function (a, b) { return a + b; }, 0);
                return bars.length && sum === w.columns
                    ? _t('DEMO WALL: {bars} across {n} panels, the same bars either side of the middle.', { bars: bars.join(' + '), n: w.columns }) : null;
            }
        },
        riggingDrag: {
            since: '1.7.0',
            target: '#main-canvas', place: 'top', title: _tk('Drag a header bar'),
            avoid: [function () { return barPoint(0); }, function () { return barPoint(1); }],
            body: _tk('Drag the edge between two header bars and one takes a panel from the other. Drag a bar&rsquo;s middle to move it past its neighbor, and undo steps either back.'),
            before: function () { switchView('rigging'); },
            act: function (t) {
                var from = barEdgePoint(0);
                var w = wall();
                if (!from || !w || !w.riggingBars || w.riggingBars.length < 2) throw new Error('no header bars to drag');
                t.mem.before = w.riggingBars.join(',');
                // one panel toward the first bar: it gives the panel to the second
                var to = { x: from.x - from.dir * from.unitPx, y: from.y };
                return t.hover(from).then(function () {
                    press(true);
                    t.canvasDown(from);
                    return t.pause(PACE.dragPress);
                }).then(function () {
                    t.canvasMove({ x: from.x + 6, y: from.y });
                    return t.canvasGlide(to);
                }).then(function () {
                    t.canvasMove(to);
                    return t.pause(PACE.hover);
                }).then(function () {
                    t.canvasUp(to);
                    press(false);
                    return t.wait(function () { var q = wall(); return q && q.riggingBars.join(',') !== t.mem.before; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the header bar did not move');
                    return t.pause(PACE.dragRest);
                });
            },
            check: function (mem) {
                var w = wall();
                var now = w && w.riggingBars ? w.riggingBars.join(',') : '';
                return mem.before && now && now !== mem.before
                    ? _t('The bars read {now} now; they were {before}.', { now: now.split(',').join(' + '), before: mem.before.split(',').join(' + ') }) : null;
            }
        },
        riggingCustom: {
            since: '1.7.0',
            target: '#rigging-tool-picker', place: 'right', title: _tk('Lay bars by hand'),
            avoid: [function () { return barEdgePanelPoint(0); }, function () { return barEdgePanelPoint(5); }],
            body: _tk('{Custom} lays one size at a time: pick it, then click in the bar strip outside the wall to drop a bar or drag along it to lay a row. Gaps are fine, and a clicked bar goes with Delete.'),
            before: function () {
                switchView('rigging');
                var w = wall();
                if (w) A().setSelectedLayersByIds([w.id], w.id);
                A().refreshRiggingPanel();
            },
            act: function (t) {
                t.mem.before = headerBars();
                return t.click('.rigging-tool-btn[data-tool="custom"]').then(function () {
                    return t.click('#rigging-size-picker [data-size="2"]');
                }).then(function () {
                    var from = barEdgePanelPoint(0);
                    var to = barEdgePanelPoint(5);
                    if (!from || !to) throw new Error('no bar edge to lay bars on');
                    return t.hover(from).then(function () {
                        press(true);
                        t.canvasDown(from);
                        return t.pause(PACE.dragPress);
                    }).then(function () {
                        t.canvasMove({ x: from.x + 6, y: from.y });
                        return t.canvasGlide(to);
                    }).then(function () {
                        t.canvasMove(to);
                        return t.pause(PACE.hover);
                    }).then(function () {
                        t.canvasUp(to);
                        press(false);
                        return t.wait(function () { return headerBars() !== t.mem.before; });
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('no bars were laid');
                    return t.pause(PACE.dragRest);
                });
            },
            check: function (mem) {
                var now = headerBars();
                return mem.before && now === '2,2,2,3,3'
                    ? _t('Three doubles laid along panels 1 to 6 took the place of {before}: {now}.',
                        { before: mem.before.split(',').slice(0, 2).join(' + '), now: now.split(',').join(' + ') }) : null;
            }
        },
        riggingSide: {
            since: '1.7.0',
            target: '#rigging-mode-picker', place: 'right', title: _tk('Header or footer'),
            body: _tk('A screen carries bars on one side. {Footer} moves them under the wall as they are and {Header} brings them back; a group switches together, its bars one row along the group&rsquo;s outer edge.'),
            before: function () {
                switchView('rigging');
                var w = wall();
                if (w) A().setSelectedLayersByIds([w.id], w.id);
                A().refreshRiggingPanel();
            },
            act: function (t) {
                t.mem.before = headerBars();
                return t.click('#rigging-mode-picker [data-mode="footer"]').then(function () {
                    return t.wait(function () {
                        var w = wall();
                        return w && Array.isArray(w.riggingFooterBars) && w.riggingFooterBars.join(',') === t.mem.before
                            && !headerBars();
                    });
                }).then(function (ok) {
                    t.mem.under = !!ok;
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.click('#rigging-mode-picker [data-mode="header"]');
                }).then(function () {
                    return t.wait(function () { return headerBars() === t.mem.before; });
                });
            },
            check: function (mem) {
                var w = wall();
                var foot = w && Array.isArray(w.riggingFooterBars) ? w.riggingFooterBars.length : 0;
                return mem.under && mem.before && headerBars() === mem.before && !foot
                    ? _t('{Footer} took {bars} under the wall; {Header} brought the same bars back up.', { bars: mem.before.split(',').join(' + ') }) : null;
            }
        },
        riggingTotals: {
            since: '1.7.0',
            target: '#rigging-total-count', place: 'right', title: _tk('Total header bars'),
            body: _tk('The box at the foot of the panel counts the header bars on every shown screen by size. The same counts go to the pull sheet.'),
            before: function () { switchView('rigging'); },
            act: function (t) {
                var box = $('#rigging-total-count');
                return t.spot((box && box.closest('[data-tooltip]')) || box).then(function () { return t.pause(PACE.opened); });
            },
            check: function () {
                var n = $('#rigging-total-count');
                var list = $('#rigging-total-breakdown');
                return n && Number(n.textContent) > 0
                    ? _t('{n} header bars in the show: {list}.', { n: n.textContent, list: String((list && list.textContent) || '').replace(/\n/g, ', ') }) : null;
            }
        },
        // A panel's curve lock positions (1.7.0, app-curve.js): the only
        // angles the Curve lays. The demo wall's panel is named by hand, so
        // the library has none for it: Edit sets them for the show, and the
        // next step curves the wall with them.
        riggingCurveLocks: {
            since: '1.7.0',
            target: '#rigging-curve-locks', place: 'right', title: _tk('Lock positions'),
            body: _tk('The {Curve} lays only the angles a panel\'s curve locks set at. {Edit} sets them for every screen of this panel in the show; the panel library fills them in where it knows them.'),
            before: function () {
                switchView('rigging');
                var w = wall();
                if (w) A().setSelectedLayersByIds([w.id], w.id);
                A().refreshRiggingPanel();
            },
            act: function (t) {
                return t.click('#rigging-curve-lock-edit').then(function () {
                    return t.type('#rigging-curve-lock-input', '-7.5, -5, 5, 7.5');
                }).then(function () {
                    return t.click('#rigging-curve-lock-save');
                }).then(function () {
                    return t.wait(function () { var w = wall(); return w && A().curveLocksOf(w).source === 'user'; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the lock positions were not saved');
                    return t.pause(PACE.rest);
                });
            },
            check: function () {
                var w = wall();
                var locks = w && A().curveLocksOf(w);
                return locks && locks.source === 'user' && (locks.list || []).join(',') === '-7.5,-5,0,5,7.5'
                    ? _t("{screen}'s panel locks at {angles}, set by you.", { screen: w.name || _t('The wall'), angles: Array.prototype.map.call(
                        document.querySelectorAll('#rigging-curve-lock-chips [data-lock]'),
                        function (c) { return c.textContent; }).join(', ') }) : null;
            }
        },
        // A bend on one seam (1.8.0, app-bends.js): Add angle, a click on the
        // seam after panel 6, where two of the wall's bars already meet, and
        // an angle from the lock positions the step before set. Taken off
        // again, so the Curve step finds the wall flat.
        riggingBend: {
            since: '1.8.0',
            target: '#rigging-bends', place: 'right', title: _tk('Bend one seam'),
            avoid: [function () { return bendSeamPoint(6); }],
            body: _tk('Press {Add angle}, click a seam on the wall and pick a lock position. The bars move so two meet there, and the angle shows on the drawing and in the binder.'),
            before: function () {
                switchView('rigging');
                var w = wall();
                if (w) A().setSelectedLayersByIds([w.id], w.id);
                A().refreshRiggingPanel();
            },
            act: function (t) {
                var bends = function () { var w = wall(); return w ? A().riggingBendsOf(w) : {}; };
                return t.click('#rigging-bend-add').then(function () {
                    var at = bendSeamPoint(6);
                    if (!at) throw new Error('no seam to click on the wall');
                    return t.hover(at).then(function () {
                        t.canvasMove(at, { buttons: 0 });
                        return t.pause(PACE.hover);
                    }).then(function () {
                        t.canvasDown(at);
                        t.canvasUp(at);
                        return t.wait(function () {
                            var pop = $('#rigging-bend-pop');
                            return pop && !pop.hidden && pop.querySelector('[data-bend-angle="5"]');
                        });
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the angles did not open at the seam');
                    return t.click('#rigging-bend-pop [data-bend-angle="5"]');
                }).then(function () {
                    return t.wait(function () { return bends()['5'] === 5; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the bend was not set');
                    var line = $('#rigging-bend-head');
                    t.mem.said = (line && line.textContent) || '';
                    return t.spot('#rigging-bends').then(function () { return t.pause(PACE.opened); });
                }).then(function () {
                    return t.click('#rigging-bend-list [data-bend-remove="5"]');
                }).then(function () {
                    return t.wait(function () { return !Object.keys(bends()).length; });
                });
            },
            check: function (mem) {
                var w = wall();
                return w && mem.said && !Object.keys(A().riggingBendsOf(w)).length
                    ? _t('{bend}, after panel 6 of {screen}. × took it off and the wall is flat again.', { bend: mem.said, screen: w.name || _t('the wall') }) : null;
            }
        },
        // The Header/Footer tab's Curve (1.7.0, app-curve.js): checked, the
        // curve calculator lays the wall's bars from the lit sizes and sets
        // the angle at every join between them. Left on, so the 3D steps
        // show the wall curved. The curve asked for is one the demo's
        // locks reach cleanly (QA, 2026-11-10: the default 20% asked
        // doubles and triples locking at most 7.5 degrees for more than
        // they bend, and the tab said Out of range while the note said
        // 20%), on the whole wall AND on each side of the corner the
        // corner steps fold it at (QA, 2026-11-11: with a corner each side
        // curves as its own wall at the Curve's %, and the 7.5% this step
        // asked was Out of range and Off the drawing on a six panel side).
        // 4% of a circle lands inside Close enough and within half a
        // percent of what was asked, whole (4.2%, two joints at 5) and
        // folded on the seam in its middle (4.2% each side, one joint at
        // 7.5). (3.5% also builds 4.2% whole, more than half a percent
        // over what it asks.) The note reads
        // what was built off the tab itself.
        riggingCurve: {
            since: '1.7.0',
            target: '#rigging-curve', place: 'right', title: _tk('Curve a wall'),
            body: _tk('Turn on {Curve this wall}, pick {Concave} or {Convex}, type how much and pick where the build starts. The card says how to lock each joint; drag the red dot on the plan to start anywhere.'),
            before: function () {
                switchView('rigging');
                var w = wall();
                if (w) A().setSelectedLayersByIds([w.id], w.id);
                A().refreshRiggingPanel();
            },
            act: function (t) {
                var asked = 4;
                var curve = function () { var w = wall(); return (w && w.riggingCurve) || {}; };
                // the questions show once the Curve is on
                return Promise.resolve(curve().on ? null : t.click('#rigging-curve-on')).then(function () {
                    return t.wait(function () { return curve().on && !A().riggingCurveBusy(); }, 10000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the Curve did not go on');
                    if (curve().entry !== 'percent') A().setRiggingCurveField('entry', 'percent');
                    return t.type('#rigging-curve-value', String(asked), { enter: true });
                }).then(function () {
                    return t.wait(function () { return Number(curve().value) === asked; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the curve asked for was not kept');
                    // laid, and the tab drawn from the answer it laid
                    return t.wait(function () {
                        var a = A(), w = wall();
                        var out = w && curve().on && !a.riggingCurveBusy() && a.riggingCurveCached(w);
                        if (!out || out.errors.length || !out.result || !a._curveLaidMatches(w, out)) return false;
                        return sweepShown().indexOf(', ' + out.result.achieved.percent_circle.toFixed(1) + '%') >= 0;
                    }, 10000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the curve was not laid');
                    return t.spot($('#rigging-curve-result')).then(function () { return t.pause(PACE.opened); });
                });
            },
            // What the tab says it built: its Builds row, its headline and
            // the bars, and no warning that the build falls short.
            check: function () {
                var w = wall();
                var c = (w && w.riggingCurve) || {};
                var head = $('#rigging-curve-head');
                var sweep = sweepShown();
                if (!w || !c.on || !headerBars() || !sweep || !curveTabClean()) return null;
                return _t('DEMO WALL asked for {n}% of a circle and builds {curve} on {bars}: {how}.',
                    { n: c.value, curve: sweep, bars: headerBars().split(',').join(' + '), how: (head && head.textContent) || '' });
            }
        },
        // The Header/Footer tab's Corners (1.7.0, app-corners.js): Add
        // corner folds the wall 90 degrees in its middle (every corner is
        // 90), on the seam between panels 6 and 7 of the demo's 12. It
        // stays there: with the Curve on, each side curves as its own wall
        // at the Curve's %, and two even sides of 6 reach the Curve step's
        // % cleanly where a corner down panel 6's middle left the left
        // side Out of range (QA, 2026-11-11). The note reads where the
        // corner went and what each side builds off the tab, and the step
        // does not pass while the tab warns. A later step turns it
        // Exterior and takes it off again, so the 3D steps find the wall
        // as it was.
        riggingCorner: {
            since: '1.7.0',
            target: '#rigging-corners', place: 'right', title: _tk('Bend a corner'),
            body: _tk('{Add corner} folds the screen 90 degrees, on a seam or down a panel&rsquo;s middle, and the side where the build starts stays put in {3D}. Every corner is 90&deg;, so use {Add angle} or the {Curve} for a gentler one.'),
            before: function () {
                switchView('rigging');
                var w = wall();
                if (w) A().setSelectedLayersByIds([w.id], w.id);
                A().refreshRiggingPanel();
            },
            act: function (t) {
                var corners = function () { var w = wall(); return (w && Array.isArray(w.riggingCorners)) ? w.riggingCorners : []; };
                return t.click('#rigging-corner-add').then(function () {
                    return t.wait(function () { return corners().length === 1 ? corners()[0] : null; });
                }).then(function (c) {
                    if (!c) throw new Error('the corner was not added');
                    t.mem.at = c.at;
                    // a curved wall's Curve is laid again around the corner
                    return t.wait(curveTabClean, 10000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the Curve does not reach the drawing on each side of the corner');
                    return t.spot($('#rigging-corners')).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function (mem) {
                var w = wall();
                var c = (w && w.riggingCorners) || [];
                var sides = sideSweepsShown();
                if (c.length !== 1 || c[0].at !== mem.at || c[0].angle !== 90 || c[0].side !== 'interior') return null;
                if (sides.length !== 2 || !curveTabClean()) return null;
                var at = c[0].at;
                var v = { screen: w.name || _t('The wall'), panel: at, a: at - 0.5, b: at + 0.5, sides: sideSweepsSaid(sides) };
                return Number.isInteger(at)
                    ? _t('{screen} folds 90° {Interior} down the middle of panel {panel}. Each side curves as its own wall: {sides}.', v)
                    : _t('{screen} folds 90° {Interior} on the seam between panels {a} and {b}. Each side curves as its own wall: {sides}.', v);
            }
        },
        // Bars split at a corner (1.7.0): Auto lays the corner's own Header
        // Bar, Corner over the panels touching it and fills each side. The
        // Curve the Curve step left on stays on, so Auto lays the Curve
        // again: each side curved as its own wall right up to the fold. The
        // step waits for the Curve before Auto and after it, so the bars it
        // names are the ones the tab shows (the Curve used to be turned off
        // and on again here, and its second laying landed after the note).
        riggingCornerBars: {
            since: '1.7.0',
            target: '#rigging-total-count', place: 'right', title: _tk('Corner bars'),
            body: _tk('{Auto} splits the bars at a corner: a {Header Bar, Corner} (1 panel), or (2 panel) on a seam, covers the panels touching it and bars fill each side. With the {Curve} on, each side curves as its own wall up to the fold.'),
            before: function () {
                switchView('rigging');
                var w = wall();
                if (!w) return;
                A().setSelectedLayersByIds([w.id], w.id);
                // Played alone: the corner the step before adds, where
                // Add corner puts it (the wall's middle), the Curve laid
                // again around it.
                if (!(Array.isArray(w.riggingCorners) && w.riggingCorners.length)) A().addRiggingCorner();
                A().refreshRiggingPanel();
            },
            act: function (t) {
                var pieces = function () { var w = wall(); return w ? A().riggingCornerPiecesOf(w).length : 0; };
                var idle = function () { return !A().riggingCurveBusy(); };
                return t.wait(idle, 10000).then(function () {
                    return t.click('.rigging-tool-btn[data-tool="auto"]');
                }).then(function () {
                    // Auto, and a curved wall's Curve laid again, all landed
                    return t.wait(function () { return pieces() === 1 && idle(); }, 10000);
                }).then(function (ok) {
                    if (!ok) throw new Error('no corner bar was laid');
                    return t.wait(curveTabClean, 10000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the Curve does not reach the drawing on each side of the corner');
                    var box = $('#rigging-total-count');
                    return t.spot((box && box.closest('[data-tooltip]')) || box).then(function () { return t.pause(PACE.opened); });
                }).then(function () {
                    if (custom) return t.click('.rigging-tool-btn[data-tool="custom"]');
                });
            },
            // Read as the tab stands when the note is written.
            check: function () {
                var w = wall();
                var laid = w ? A().riggingCornerPiecesOf(w) : [];
                var part = laid.length ? RiggingMath.cornerName(laid[0].size, 'header') : '';
                var list = $('#rigging-total-breakdown');
                var totals = String((list && list.textContent) || '').replace(/\n/g, ', ');
                var bars = headerBars();
                var sides = sideSweepsShown();
                if (laid.length !== 1 || !part || !bars || totals.indexOf(RiggingMath.cornerWord(laid[0].size) + ': 1') < 0) return null;
                if (sides.length !== 2 || !curveTabClean()) return null;
                var said = sideSweepsSaid(sides);
                return _t('{Auto} split DEMO WALL at its corner: {bars} and a {corner}. The totals read {totals}, and {sides}.',
                    { bars: bars.split(',').join(' + '), corner: part, totals: totals, sides: said });
            }
        },
        riggingCornerSide: {
            since: '1.7.0',
            target: '#rigging-corners', place: 'right', title: _tk('Interior or Exterior'),
            body: _tk('{Interior} folds the two sides 90&deg; toward the audience, {Exterior} away from them. The &times; takes the corner off and the screen is one wall again.'),
            before: function () {
                switchView('rigging');
                var w = wall();
                if (!w) return;
                A().setSelectedLayersByIds([w.id], w.id);
                // Played alone: the corner the step before adds, where
                // Add corner puts it (the wall's middle), the Curve laid
                // again around it.
                if (!(Array.isArray(w.riggingCorners) && w.riggingCorners.length)) A().addRiggingCorner();
                A().refreshRiggingPanel();
            },
            act: function (t) {
                var corners = function () { var w = wall(); return (w && Array.isArray(w.riggingCorners)) ? w.riggingCorners : []; };
                return t.click('#rigging-corner-list [data-corner] [data-corner-side="exterior"]').then(function () {
                    return t.wait(function () { return corners().length === 1 && corners()[0].side === 'exterior'; });
                }).then(function (ok) {
                    t.mem.out = !!ok;
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.click('#rigging-corner-list [data-corner] [data-corner-remove]');
                }).then(function () {
                    return t.wait(function () { return corners().length === 0; });
                }).then(function (ok) {
                    // a curved wall's Curve is laid again without the corner
                    return t.wait(function () { return !A().riggingCurveBusy(); }, 10000).then(function () { return ok; });
                });
            },
            check: function (mem) {
                var w = wall();
                var c = (w && w.riggingCorners) || [];
                var sweep = sweepShown();
                return mem.out && !c.length && sweep && curveTabClean()
                    ? _t('{Exterior} turned the fold away from the audience; × took it off and DEMO WALL is one wall again, curved {curve}.', { curve: sweep }) : null;
            }
        },
        // A grouped wall curves as one (1.7.0, owner's report 2026-11-16:
        // "groups arent allowing curve which is not correct"). Three
        // screens of the demo's panel, four columns each, stand edge to
        // edge under everything and are grouped; Curve checked with the
        // middle one picked lays one curve across all twelve columns, the
        // seams between the screens joints like any other. They take DEMO
        // WALL's panel, lit sizes and Curve settings (its Curve checked
        // off), so the row asks the calculator what the Curve a wall step
        // asked of the demo's twelve columns, which the demo's lock
        // positions reach cleanly; the step does not pass while the tab
        // warns. A practice step: it closes its guide, so its screens reach
        // no later run.
        groupCurve: {
            since: '1.7.0',
            target: '#rigging-curve', place: 'right', title: _tk('Curve a group'),
            body: _tk('A group whose screens stand together, side by side or stacked, curves as one wall. Turn on {Curve this wall} on any of its screens: one curve runs across them all and the seams bend like any joint.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('rigging'); },
            act: function (t) {
                var a = A(), w = wall();
                if (!w) return Promise.reject(new Error('the demo wall is missing'));
                var names = ['CURVE LEFT', 'CURVE MIDDLE', 'CURVE RIGHT'];
                var cols = 4;
                var cw = Number(w.cabinet_width) || 128;
                var bottom = screens().reduce(function (m, l) {
                    return Math.max(m, (Number(l.offset_y) || 0) + (Number(l.rows) || 0) * (Number(l.cabinet_height) || 0));
                }, 0);
                var find = function (id) { return screens().find(function (l) { return l.id === id; }) || null; };
                var made = [];
                var add = function (i) {
                    return j('POST', '/api/layer/add', {
                        name: names[i], columns: cols, rows: 2,
                        cabinet_width: w.cabinet_width, cabinet_height: w.cabinet_height,
                        offset_x: (Number(w.offset_x) || 0) + i * cols * cw, offset_y: bottom + 200
                    }).then(function (layer) {
                        practiceScreen(layer);
                        ['processorType', 'bitDepth', 'frameRate', 'lowLatency', 'panel_width_mm', 'panel_height_mm',
                         'panelModelId', 'panelModelName'].forEach(function (k) {
                            if (w[k] !== undefined) layer[k] = w[k];
                        });
                        if (Array.isArray(w.riggingSizes)) layer.riggingSizes = w.riggingSizes.slice();
                        layer.riggingCurve = Object.assign({}, w.riggingCurve || {}, { on: false, pick: null });
                        delete layer.riggingCurve.sidePicks;
                        a.upsertProjectLayer(layer);
                        a.updateLayers([layer]);
                        made.push(layer.id);
                    });
                };
                return add(0).then(function () { return add(1); }).then(function () { return add(2); }).then(function () {
                    t.mem.ids = made.slice();
                    a.setSelectedLayersByIds(made, made[1]);
                    frameLayers(made.map(find));
                    a.saveState('Add Layer');
                    return a.groupSelectedLayers();
                }).then(function () {
                    return Promise.resolve(a._groupCommitChain);
                }).then(function () {
                    return t.wait(function () {
                        var m = find(made[1]);
                        return m && m.group_id && made.every(function (id) { var l = find(id); return l && l.group_id === m.group_id; });
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the three screens were not grouped');
                    a.setSelectedLayersByIds([made[1]], made[1]);
                    a.refreshRiggingPanel();
                    return t.pause(PACE.rest);
                }).then(function () {
                    return t.click('#rigging-curve-on');
                }).then(function () {
                    // one curve laid across the three, and the tab drawn
                    // from it with nothing to warn of
                    return t.wait(function () {
                        var ls = made.map(find);
                        if (!ls.every(function (l) { return l && l.riggingCurve && l.riggingCurve.on; })) return false;
                        return curveTabCleanFor(ls[1]);
                    }, 10000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the group was not curved as one wall');
                    return t.spot($('#rigging-curve-result')).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function (mem) {
                var a = A();
                var ls = ((mem && mem.ids) || []).map(function (id) {
                    return screens().find(function (l) { return l.id === id; }) || null;
                });
                if (ls.length !== 3 || !ls.every(function (l) { return l && l.riggingCurve && l.riggingCurve.on; })) return null;
                var g = a.getGroupOfLayer(ls[1]);
                var head = $('#rigging-curve-head');
                var sweep = sweepShown();
                if (!g || !sweep || !curveTabCleanFor(ls[1])) return null;
                return _t('{group} curves as one wall across its three screens, {curve}: {how}.',
                    { group: g.name, curve: sweep, how: (head && head.textContent) || '' });
            }
        },
        // Custom on a curve (owner, 2026-11-18: "i need to be able to do
        // custom curve just like header"): on the group the step before
        // curved, a joint of the build sheet strip clicked and set by hand
        // to a lock position, the Curve fitting the other joints around it.
        // The joint is the one nearest the middle of the wall with no bar
        // across it, the angle the panel's largest it does not have now.
        curveCustom: {
            since: '1.7.0',
            target: '#rigging-curve-result', place: 'right', title: _tk('Curve by hand'),
            body: _tk('With the {Curve} on, lay bars in {Custom} or click a joint on the strip to set its angle, and the {Curve} fits the rest. What you set shows in blue, and {Undo mine} hands it back.'),
            before: function () {
                closePrefs(); hideMenus(); closePopover(); switchView('rigging');
                var m = curveMiddle();
                if (m) A().setSelectedLayersByIds([m.id], m.id);
                A().refreshRiggingPanel();
            },
            act: function (t) {
                var a = A(), m = curveMiddle();
                if (!m) return Promise.reject(new Error('the curved group is missing'));
                return t.wait(function () { return curveTabCleanFor(curveMiddle()); }, 10000).then(function (ok) {
                    if (!ok) throw new Error('the group was not curved');
                    var row = a._curveRow(curveMiddle());
                    var out = a.riggingCurveCached(curveMiddle());
                    var bars = row.placed || [];
                    var free = [];
                    for (var j = 0; j < out.joints.length; j++) {
                        if (!bars.some(function (b) { return b.start <= j && j + 1 < b.start + b.size; })) free.push(j);
                    }
                    var mid = (out.joints.length - 1) / 2;
                    free.sort(function (x, y) { return Math.abs(x - mid) - Math.abs(y - mid) || x - y; });
                    if (!free.length) throw new Error('no joint to set');
                    t.mem.j = free[0];
                    var choices = a._curveJointChoices(row).filter(function (v) { return Math.abs(v - (Number(out.joints[t.mem.j]) || 0)) > 1e-6; });
                    if (!choices.length) throw new Error('no other angle to set');
                    t.mem.angle = choices[choices.length - 1];
                    return t.click('#rigging-curve-sheet [data-joint="' + t.mem.j + '"]', { noClick: true });
                }).then(function (el) {
                    // an SVG joint takes its click as an event
                    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
                    return t.wait(function () { return !!$('#rigging-curve-joint [data-joint-angle="' + t.mem.angle + '"]'); });
                }).then(function (ok) {
                    if (!ok) throw new Error('the joint did not open its angles');
                    return t.pause(PACE.hover);
                }).then(function () {
                    return t.click('#rigging-curve-joint [data-joint-angle="' + t.mem.angle + '"]');
                }).then(function () {
                    return t.wait(function () {
                        var w = curveMiddle();
                        var hand = w && w.riggingCurve && w.riggingCurve.handJoints;
                        if (!hand || hand[String(t.mem.j)] !== t.mem.angle || a.riggingCurveBusy()) return false;
                        var out = a.riggingCurveCached(w);
                        return !!out && !out.errors.length && a._curveLaidMatches(w, out)
                            && Math.abs(out.joints[t.mem.j] - t.mem.angle) < 1e-6
                            && !!$('#rigging-curve-sheet [data-hand-angle="' + t.mem.j + '"]');
                    }, 10000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the joint was not set by hand');
                    return t.spot($('#rigging-curve-result')).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function (mem) {
                var a = A(), w = curveMiddle();
                var hand = w && w.riggingCurve && w.riggingCurve.handJoints;
                if (!mem || mem.j == null || !hand || hand[String(mem.j)] !== mem.angle) return null;
                if (!$('#rigging-curve-sheet [data-hand-angle="' + mem.j + '"]')) return null;
                var g = a.getGroupOfLayer(w);
                return _t('The joint after panel {panel} of {group} is set by hand to {angle} degrees, drawn in blue, and the {Curve} fits the other joints around it.',
                    { panel: mem.j + 1, group: (g && g.name) || _t('the group'), angle: Math.abs(mem.angle) });
            }
        },
        // A corner on the seam between two screens of a group (1.7.1, the
        // owner, 2026-12-04: "Like a seam inside one screen"): on the group
        // the steps before curved, CURVE LEFT picked alone, Add corner puts
        // a corner in its middle and its Where list moves it onto the seam
        // with CURVE MIDDLE (app-corners.js _cornerSpotsOf). The corner is
        // kept on CURVE LEFT, one Corner (2 panel) bar runs across the seam,
        // and the Curve is laid again on each side of it. A practice step:
        // its guide closes after it.
        groupSeamCorner: {
            since: '1.7.1',
            target: '#rigging-corners', place: 'right', title: _tk('A corner between two screens'),
            body: _tk('Two screens of a group standing side by side take a corner on the seam between them. {Add corner} on the left one, then pick Seam with the screen beside it in the list.'),
            before: function () {
                closePrefs(); hideMenus(); closePopover(); switchView('rigging');
                var l = curveLeft();
                if (l) A().setSelectedLayersByIds([l.id], l.id);
                A().refreshRiggingPanel();
            },
            act: function (t) {
                var a = A(), l = curveLeft();
                if (!l) return Promise.reject(new Error('the curved group is missing'));
                var seam = (Number(l.columns) || 0) + 0.5;
                var corners = function () { var w = curveLeft(); return (w && Array.isArray(w.riggingCorners)) ? w.riggingCorners : []; };
                var idle = function () { return !a.riggingCurveBusy(); };
                return t.wait(idle, 10000).then(function () {
                    return t.click('#rigging-corner-add');
                }).then(function () {
                    return t.wait(function () { return corners().length === 1 && idle(); }, 10000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the corner was not added');
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.select('#rigging-corner-list [data-corner-at]', String(seam));
                }).then(function () {
                    return t.wait(function () {
                        var c = corners();
                        return c.length === 1 && c[0].at === seam && idle() && a.riggingCornerPiecesOf(curveLeft()).length === 1;
                    }, 10000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the corner did not go onto the seam');
                    return t.spot($('#rigging-corners')).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                var a = A(), l = curveLeft();
                var c = (l && l.riggingCorners) || [];
                var seam = l ? a.riggingSeamCornerOf(l) : null;
                var laid = l ? a.riggingCornerPiecesOf(l) : [];
                if (c.length !== 1 || !seam || c[0].side !== 'interior' || laid.length !== 1 || !laid[0].seam) return null;
                var row = $('#rigging-corner-list [data-corner-at]');
                var shown = row && row.options[row.selectedIndex] ? row.options[row.selectedIndex].textContent : '';
                if (inEnglish(shown) !== 'Seam with ' + seam.partner.name) return null;
                return _t('{left} and {right} fold 90° {Interior} on the seam between them, and one {corner} runs across it.',
                    { left: l.name, right: seam.partner.name, corner: RiggingMath.cornerName(laid[0].size, a.riggingSideOf(l)) });
            }
        },
        // Services (1.5.3, app-services.js): the house power several
        // distros are fed from. One step adds the Service card, the next
        // drags the distro's header bar onto it.
        addService: {
            since: '1.5.3',
            target: '#power-service-add', place: 'top', title: _tk('Add a service'),
            body: _tk('{Add service} puts a {Service} card above the distros: the house power they draw from. It starts at 400 {A per leg}, and its rating and system sit behind its &#9881;.'),
            before: function () { switchView('power'); closePopover(); },
            act: function (t) {
                return t.click('#power-service-add').then(function () {
                    return t.wait(function () { return service() && $('[data-lrd-service]'); });
                }).then(function (ok) {
                    if (!ok) throw new Error('no Service card came up');
                    return t.pause(PACE.rest);
                });
            },
            check: function () {
                var s = service();
                return s && $('[data-lrd-service="' + s.id + '"]') ? _t('{service} is in the tray, feeding nothing yet.', { service: A().serviceLabel(s) }) : null;
            }
        },
        // The house size: a service starts at 400 A, and the gear's Rating
        // makes it the 600 A the walkthrough's distros share.
        serviceRating: {
            since: '1.5.3',
            target: function () { var s = service(); return s ? '[data-hwpop="service-' + s.id + '"]' : '#power-service-add'; },
            place: 'top', title: _tk('Set the service size'),
            avoid: [function () { var s = service(); return s ? '[data-lrd-field="service-rating-' + s.id + '"]' : null; }],
            body: _tk('Open the service&rsquo;s &#9881; and type the house power into {Rating}, in amps per leg. Make this one 600 A, enough for a 400 A and a 200 A distro to share.'),
            before: function () { switchView('power'); closePopover(); },
            act: function (t) {
                var s = service();
                if (!s) throw new Error('there is no service to size');
                return t.click('[data-hwpop="service-' + s.id + '"]').then(function () {
                    return t.wait(popover);
                }).then(function (pop) {
                    if (!pop) throw new Error('the service\'s gear popover did not open');
                    return t.spot(pop).then(function () { return t.pause(900); });
                }).then(function () {
                    return t.type('[data-lrd-field="service-rating-' + s.id + '"]', '600');
                }).then(function () {
                    return t.wait(function () { var q = service(); return q && Number(q.ratingA) === 600; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the service did not take 600 A');
                    return t.pause(PACE.acted);
                });
            },
            check: function () {
                var s = service();
                return s && Number(s.ratingA) === 600 ? _t('{service} is the house power now.', { service: A().serviceLabel(s) }) : null;
            },
            after: function () { closePopover(); }
        },
        serviceDistro: {
            since: '1.5.3',
            target: function () { var d = distro(); return d ? '[data-lrd-distro="' + d.id + '"] > .hw-dock-head-row' : '[data-lrd-distro] > .hw-dock-head-row'; },
            place: 'top', title: _tk('Put the distro on the service'),
            avoid: [function () { var s = service(); return s ? '[data-lrd-service="' + s.id + '"]' : null; }],
            body: _tk('Drag the distro by the top of its card onto the {Service} card. The card adds up its distros&rsquo; leg loads against the service, held to 80% of its rating unless it is {100% rated}.'),
            before: function () { switchView('power'); closePopover(); },
            act: function (t) {
                var d = distro(), s = service();
                if (!d || !s) throw new Error('there is no distro or no service to put it on');
                return t.drag('[data-lrd-distro="' + d.id + '"] > .hw-dock-head-row', '[data-lrd-service="' + s.id + '"]').then(function () {
                    return t.wait(function () {
                        var q = distro();
                        return q && q.serviceId === s.id && $('[data-lrd-service="' + s.id + '"] [data-lrd-svc-distro="' + d.id + '"]');
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the distro did not go on the service');
                    return t.pause(PACE.rest);
                });
            },
            check: function () {
                var d = distro(), s = service();
                if (!d || !s || d.serviceId !== s.id) return null;
                var u = $('[data-lrd-service="' + s.id + '"] .hw-dock-unit-use');
                var v = { distro: d.name || _t('The distro'), service: s.name || _t('the service'), load: u ? u.textContent.trim() : '' };
                return u ? _t('{distro} is on {service}: its busiest leg reads {load}.', v) : _t('{distro} is on {service}.', v);
            }
        },
        // The feeder (1.6.0, app-services.js _buildDistroFeederRow): the
        // cable that powers the distro, behind its gear. A length, written
        // from the feeders' stock list, and where it is fed from: the
        // service, or thru another distro. It is always on the pull sheet,
        // "no length" until one is typed.
        feederLength: {
            since: '1.6.0',
            target: function () { var d = distro(); return d ? '[data-hwpop="distro-' + d.id + '"]' : '#hardware-dock-body .hw-dock-gear'; },
            place: 'top', title: _tk('The distro&rsquo;s power in'),
            avoid: [function () { var d = distro(); return d ? '[data-lrd-field="distro-feeder-ft-' + d.id + '"]' : null; },
                    function () { var d = distro(); return d ? '[data-lrd-field="distro-feeder-from-' + d.id + '"]' : null; }],
            body: _tk('Open the distro&rsquo;s &#9881; and type its power in length. Beside it you pick where it&rsquo;s powered from: the service, or thru another distro, whose card then counts both loads against its own limit.'),
            before: function () { switchView('power'); closePopover(); },
            act: function (t) {
                var d = distro();
                if (!d) throw new Error('there is no distro to power');
                return t.click('[data-hwpop="distro-' + d.id + '"]').then(function () {
                    return t.wait(popover);
                }).then(function (pop) {
                    if (!pop) throw new Error('the distro\'s gear popover did not open');
                    return t.spot(pop).then(function () { return t.pause(900); });
                }).then(function () {
                    return t.type('[data-lrd-field="distro-feeder-ft-' + d.id + '"]', '150');
                }).then(function () {
                    return t.wait(function () { var q = distro(); return q && q.feeder && Number(q.feeder.ft) === 150; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the power in did not take 150');
                    return t.wait(function () { return $('[data-lrd-field="distro-feeder-from-' + d.id + '"]'); });
                }).then(function (sel) {
                    if (!sel) throw new Error('the powered-from choice did not come up');
                    return t.hover('[data-lrd-field="distro-feeder-from-' + d.id + '"]');
                }).then(function () {
                    return t.pause(PACE.acted);
                });
            },
            check: function () {
                var d = distro(), a = A();
                if (!d || !d.feeder || Number(d.feeder.ft) !== 150) return null;
                var f = a.distroFeeder(d);
                // said once, lower case mid-sentence: "SL's power in: 150'",
                // never "SL's power in: Power in 150'" (the binder's rule)
                var text = String(lrdI18n.english(function () { return a.feederText(d, true); })).replace(/^Power in(?:,\s*|\s+)(?=\S)/, '')
                    .replace(/^(\S.*?) power in(?=,? |$)/, '$1');
                var v = { distro: d.name || _t('The distro'), cable: text, other: f.from ? f.from.name || f.from.id : '',
                    service: f.service && f.service.name ? f.service.name : _t('the service') };
                return f.from ? _t("{distro}'s power in: {cable}, powered thru {other}. The pull sheet lists it where the distro sits.", v)
                    : _t("{distro}'s power in: {cable}, powered from {service}. The pull sheet lists it where the distro sits.", v);
            },
            after: function () { closePopover(); }
        },
        // Distros built from their outputs (1.5, app-distro-systems.js
        // _buildDistroOutputRows): a preset lays the system, input, rating,
        // output rows and Type on the distro in one undo step. They run
        // before the multi steps: the preset's first row is Socapex at 208V,
        // the multi every power step after drags onto the wall. A distro
        // with rows IS its face, so its type chips only read the row; the
        // guide has no type chip step.
        distroPreset: {
            since: '1.5.0',
            target: function () { var d = distro(); return d ? '[data-hwpop="distro-' + d.id + '"]' : '#hardware-dock-body .hw-dock-gear'; },
            place: 'top', title: _tk('Start from a preset'),
            window: distroGearWindow,
            avoid: [function () { var d = distro(); return d ? '[data-lrd-field="distro-preset-' + d.id + '"]' : null; }],
            body: _tk('{Start from a preset&hellip;} sets {System}, {Input}, {Rating} and the output rows in one step. It fills in {Type} too, the name the pull sheet lists the distro by.'),
            before: function () { switchView('power'); closePopover(); },
            act: function (t) {
                var d = distro();
                var value = 'b:us-200-4soca-3dup';
                return openDistroGear(t, d).then(function () {
                    var sel = $('[data-lrd-field="distro-preset-' + d.id + '"]');
                    var opt = sel && Array.prototype.slice.call(sel.options).find(function (o) { return o.value === value; });
                    if (!opt) throw new Error('the preset is not on the list');
                    t.mem.name = inEnglish(opt.textContent);
                    return t.select(sel, value);
                }).then(function () {
                    return t.wait(function () {
                        var q = distro();
                        return q && faceCount(q) > 0 && q.typeName === t.mem.name
                            && $('[data-lrd-field="distro-type-' + q.id + '"]');
                    });
                }).then(function (type) {
                    if (!type) throw new Error('the preset did not take');
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                var d = distro(), a = A();
                if (!d || !faceCount(d) || d.typeName !== mem.name) return null;
                var rows = a.distroRows(d).map(function (r) { return r.count + ' × ' + a.distroConnector(r.connector).short; });
                return _t('{distro} now has {outputs} on its face, and its {Type} reads {type}.',
                    { distro: d.name || _t('The distro'), outputs: andSaid(rows), type: d.typeName });
            },
            after: function () { closePopover(); }
        },
        distroRows: {
            since: '1.5.0',
            target: function () { var d = distro(); return d ? '[data-hwpop="distro-' + d.id + '"]' : '#hardware-dock-body .hw-dock-gear'; },
            place: 'top', title: _tk('Output rows'),
            window: distroGearWindow,
            avoid: [function () {
                var d = distro(), r = d ? socaRow(d) : null;
                return r ? '[data-lrd-field="distro-row-count-' + d.id + '-' + r.id + '"]' : null;
            }],
            body: _tk('Each output row is a connector and a count, and rows can mix on one distro. Make the Socapex row 6 and two more multis join the distro in the tray.'),
            before: function () { switchView('power'); closePopover(); },
            act: function (t) {
                var d = distro();
                var r = socaRow(d);
                if (!r) throw new Error('the distro has no Socapex row');
                t.mem.before = faceCount(d);
                t.mem.row = r.id;
                return openDistroGear(t, d).then(function () {
                    return t.type('[data-lrd-field="distro-row-count-' + d.id + '-' + r.id + '"]', '6');
                }).then(function () {
                    return t.wait(function () {
                        var q = distro(), row = q && A().distroRows(q).find(function (x) { return x.id === t.mem.row; });
                        return row && Number(row.count) === 6 && faceCount(q) === t.mem.before + (6 - r.count)
                            && $('[data-hwdock="slot-' + q.id + '-6"]');
                    });
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function (mem) {
                var d = distro();
                var row = d && A().distroRows(d).find(function (x) { return x.id === mem.row; });
                if (!row || Number(row.count) !== 6 || !$('[data-hwdock="slot-' + d.id + '-6"]')) return null;
                return _t('The Socapex row reads 6: {distro} 5 and 6 are new multis in the tray, {n} outputs on its face in all.',
                    { distro: d.name || _t('the distro'), n: faceCount(d) });
            },
            after: function () { closePopover(); }
        },
        // Edison outputs (1.7.0, owner 2026-11-11): each Edison row is
        // 5-15 or 5-20, 5-15 by default, and the screens on it pack to 80%
        // of the receptacle. The preset laid two steps back has a duplex
        // row; this one is made 5-20.
        edisonType: {
            since: '1.7.0',
            target: function () { var d = distro(); return d ? '[data-hwpop="distro-' + d.id + '"]' : '#hardware-dock-body .hw-dock-gear'; },
            place: 'top', title: _tk('Edison outputs: 5-15 or 5-20'),
            window: distroGearWindow,
            avoid: [function () {
                var d = distro(), r = d ? edisonRow(d) : null;
                return r ? '[data-lrd-field="distro-row-edison-' + d.id + '-' + r.id + '"]' : null;
            }],
            body: _tk('Each Edison row is 5-15 or 5-20, 12 A or 16 A continuous, and the screens on it pack to that. New rows start at 5-15; make this one 5-20.'),
            before: function () { switchView('power'); closePopover(); },
            act: function (t) {
                var d = distro();
                var r = edisonRow(d);
                if (!r) throw new Error('the distro has no Edison row');
                t.mem.row = r.id;
                return openDistroGear(t, d).then(function () {
                    return t.select('[data-lrd-field="distro-row-edison-' + d.id + '-' + r.id + '"]', '5-20');
                }).then(function () {
                    return t.wait(function () {
                        var q = distro(), row = q && A().distroRows(q).find(function (x) { return x.id === t.mem.row; });
                        return row && row.edisonType === '5-20';
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the Edison row did not take 5-20');
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                var d = distro();
                var row = d && A().distroRows(d).find(function (x) { return x.id === mem.row; });
                if (!row || row.edisonType !== '5-20') return null;
                return _t("{distro}'s {n} Edison outputs are 5-20 now: each circuit carries 16 A continuous.", { distro: d.name || _t('The distro'), n: row.count });
            },
            after: function () { closePopover(); }
        },
        addBeach: {
            target: '#beaches-panel .beaches-add', place: 'left', title: _tk('Beaches'),
            body: _tk('A beach is a position the show is pulled to. {Add beach} asks for a name; here it is filled in as Stage Left.'),
            act: function (t) {
                return t.hover('#beaches-panel .beaches-add').then(function (p) {
                    press(true); ripple(p.x, p.y);
                    return t.pause(200);
                }).then(function () {
                    press(false);
                    return A().createBeach('Stage Left');
                }).then(function () {
                    return t.wait(function () { return beach(); });
                }).then(function () { return t.pause(PACE.rest); });
            },
            check: function () {
                var b = beach();
                return b ? _t('{beach} is the first beach; screens, distros and boxes can stand on it.', { beach: b.name }) : null;
            }
        },
        screenBeach: {
            target: '#layer-beach', place: 'right', title: _tk('The screen&rsquo;s beach'),
            body: _tk('Each screen picks its beach in {Screen Info}. The pull sheet groups by beach and the binder runs the screens in beach order.'),
            before: function () { switchView('pixel-map'); },
            act: function (t) {
                var b = beach();
                return t.select('#layer-beach', b.id).then(function () {
                    return t.wait(function () { var w = wall(); return w && w.beachId === b.id; });
                });
            },
            check: function () {
                var w = wall(), b = beach();
                return w && b && w.beachId === b.id ? _t('DEMO WALL is pulled to {beach}.', { beach: b.name }) : null;
            }
        },
        addScreen: {
            target: '#layers-list .canvas-add-btn', place: 'left', title: _tk('A second screen'),
            body: _tk('{Add} opens the screen chooser. Here a second wall, matched to the first, is added beside it for you.'),
            before: function () { switchView('pixel-map'); },
            act: function (t) {
                var a = A(), w = wall();
                return t.hover('#layers-list .canvas-add-btn').then(function (p) {
                    press(true); ripple(p.x, p.y);
                    return t.pause(200);
                }).then(function () {
                    press(false);
                    return j('POST', '/api/layer/add', {
                        name: 'DEMO WALL 2', columns: w.columns, rows: w.rows,
                        cabinet_width: w.cabinet_width, cabinet_height: w.cabinet_height,
                        offset_x: (Number(w.offset_x) || 0) + w.columns * w.cabinet_width + 200,
                        offset_y: Number(w.offset_y) || 0
                    });
                }).then(function (layer) {
                    practiceScreen(layer);
                    ['processorType', 'bitDepth', 'frameRate', 'lowLatency', 'powerVoltage',
                     'powerAmperage', 'panelWatts', 'powerBreakoutType', 'flowPattern'].forEach(function (k) {
                        if (w[k] !== undefined) layer[k] = w[k];
                    });
                    a.upsertProjectLayer(layer);
                    a.updateLayers([layer]);
                    a.selectLayer(layer);
                    frameWalls();
                    a.saveState('Add Layer');
                    a.saveClientSideProperties();
                    return t.wait(function () { return wall2(); });
                }).then(function () { return t.pause(PACE.rest); });
            },
            check: function () { return wall2() ? _t('DEMO WALL 2 stands beside the first: same size, same processing.') : null; }
        },
        // "Put on beach" on the right-click menu (app-beaches.js
        // _prepareBeachMenu, 2026-09-15): every selected screen onto one
        // beach in one undoable step. The submenu opens on the item's CSS
        // :hover, which the ghost hand cannot raise, so the act opens it
        // while the hand rests on the item and lets it go on the way out.
        // The selection is the real gesture (Matt, 2026-09-15: the step
        // "does not show the action of selecting multiple screens"): a
        // click on one row of the Screens panel, then a ⌘-click (Ctrl on
        // Windows - app-layers-panel.js reads metaKey || ctrlKey) on the
        // other, both rows lit, then the right-click on the wall.
        beachByMenu: {
            target: function () { var w = wall(); return w ? layerRow(w) : '#layers-list'; },
            ring: [function () { var w = wall(); return w ? layerRow(w) : null; },
                   function () { var w2 = wall2(); return w2 ? layerRow(w2) : null; }],
            place: 'left', title: _tk('Put screens on a beach together'),
            avoid: [function () { var w = wall(); return w ? layerRow(w) : null; },
                    function () { var w2 = wall2(); return w2 ? layerRow(w2) : null; },
                    function () { var w2 = wall2(); return w2 ? T.cabinetPoint(w2, { index: 0 }) : null; }],
            body: _tk('Select two screens: click one row, then {key}-click the other. Right-click a selected screen on the wall and {Put on beach} lands them all on one beach in a single step.'),
            before: function () { switchView('pixel-map'); frameWalls(); },
            act: function (t) {
                var a = A(), w = wall(), w2 = wall2(), b = beach();
                if (!w2 || !b) throw new Error('two screens and a beach are needed');
                var sub = $('#beach-submenu');
                var letGo = function () { if (sub) sub.style.display = ''; };
                return t.click(layerRow(w)).then(function () {
                    return t.click(layerRow(w2), { init: MOD_INIT, badge: MOD_KEY });
                }).then(function () {
                    return t.wait(function () { return a.selectedLayerIds && a.selectedLayerIds.size === 2; }, 1500);
                }).then(function (both) {
                    if (!both) throw new Error('the second screen did not join the selection');
                    // Both rows lit: seen before the hand leaves the panel.
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.rightClick(t.cabinetPoint(w2, { index: 0 }));
                }).then(function () {
                    var item = $('#context-menu [data-action="beach-menu"]');
                    if (!item || item.style.display === 'none') throw new Error('Put on beach is not on the menu');
                    return t.hover(item, { speed: PACE.menuTravel, hover: 600 });
                }).then(function () {
                    if (sub) sub.style.display = 'block';
                    var rows = $$('#beach-submenu .menu-option');
                    var row = rows.find(function (r) { return r.dataset.action !== 'beach-new' && r.textContent.trim() === b.name; })
                        || $('#beach-submenu [data-action="beach-0"]');
                    if (!row) { letGo(); throw new Error('the beach is not on the submenu'); }
                    return t.hover(row, { speed: PACE.menuTravel, hover: PACE.menuHover }).then(function (p) {
                        ripple(p.x, p.y);
                        row.click();
                        return t.pause(PACE.rest);
                    });
                }).then(function () {
                    return t.wait(function () {
                        var l1 = wall(), l2 = wall2();
                        return l1 && l2 && l1.beachId === b.id && l2.beachId === b.id;
                    });
                }).then(letGo, function (e) { letGo(); throw e; });
            },
            check: function () {
                var a = A(), w = wall(), w2 = wall2(), b = beach();
                if (!w || !w2 || !b || w.beachId !== b.id || w2.beachId !== b.id) return null;
                var sel = a.selectedLayerIds;
                if (!sel || sel.size !== 2 || !sel.has(w.id) || !sel.has(w2.id)) return null;
                var cnt = $('#beaches-panel .beach-row[data-beach-id="' + b.id + '"] .beach-count');
                if (!cnt || cnt.textContent.trim() !== '2') return null;
                return _t('{one} and {two} stand on {beach}, both still selected; the {Beaches} panel counts 2.', { one: w.name, two: w2.name, beach: b.name });
            },
            after: function () { var sub = $('#beach-submenu'); if (sub) sub.style.display = ''; }
        },
        // Cabinets across screens (1.5, app-pixel-select.js): with several
        // screens selected, a Pixel Map drag that starts on any of them
        // picks cabinets on every one. The two screens are selected by the
        // step before; a Go to that lands here (a restore selects one
        // screen) selects them the same way first.
        crossScreens: {
            since: '1.5.0',
            target: '#main-canvas', place: 'top', title: _tk('Cabinets across screens'),
            avoid: [function () { var w = wall(); return w ? T.cabinetPoint(w, { index: cabinetIndex(w, 2, w.columns - 2), raw: true }) : null; },
                    function () { var w2 = wall2(); return w2 ? T.cabinetPoint(w2, { index: cabinetIndex(w2, 3, 1), raw: true }) : null; }],
            body: _tk('With both screens selected, drag across them on the {Pixel Map} and you pick cabinets on each one. {Set Blank} or {Set Half-tile} then changes them all at once.'),
            before: function () { switchView('pixel-map'); frameWalls(); },
            act: function (t) {
                var a = A(), w = wall(), w2 = wall2();
                if (!w || !w2) throw new Error('two screens are needed');
                var both = function () { return a.selectedLayerIds && a.selectedLayerIds.has(w.id) && a.selectedLayerIds.has(w2.id); };
                var select = both() ? Promise.resolve(true) : t.click(layerRow(w)).then(function () {
                    return t.click(layerRow(w2), { init: MOD_INIT, badge: MOD_KEY });
                }).then(function () {
                    return t.wait(both, 1500);
                });
                return select.then(function (ok) {
                    if (!ok) throw new Error('the two screens are not both selected');
                    // From the first wall's third row, two cabinets in from
                    // its right edge, to the second wall's fourth row, second
                    // cabinet: two rows of two cabinets on each screen.
                    var p0 = t.cabinetPoint(wall(), { index: cabinetIndex(wall(), 2, w.columns - 2) });
                    var p1 = t.cabinetPoint(wall2(), { index: cabinetIndex(wall2(), 3, 1) });
                    return t.hover(p0).then(function () {
                        press(true);
                        t.canvasDown(p0);
                        return t.pause(PACE.dragPress);
                    }).then(function () {
                        t.canvasMove({ x: p0.x + 6, y: p0.y + 6 });
                        return t.canvasGlide(p1, null, PACE.dragTravel);
                    }).then(function () {
                        t.canvasMove(p1);
                        return t.pause(PACE.hover);
                    }).then(function () {
                        t.canvasUp(p1);
                        press(false);
                        return t.wait(function () { return Object.keys(pickedByScreen()).length === 2; });
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the drag did not pick cabinets on both screens');
                    return t.pause(PACE.acted);
                });
            },
            check: function () {
                var w = wall(), w2 = wall2(), by = pickedByScreen();
                if (!w || !w2 || !by[w.id] || !by[w2.id]) return null;
                return _t('One drag picked {n} cabinets on {one} and {m} on {two}.', { n: by[w.id], one: w.name, m: by[w2.id], two: w2.name });
            },
            after: function () { var a = A(); if (a && a.clearPixelMapSelection) a.clearPixelMapSelection(); }
        },
        groupScreens: {
            target: '#layers-list', place: 'left', title: _tk('Group the screens'),
            avoid: ['#layers-list'],
            body: _tk('Select both screens ({key}-click the second), right-click and pick {Group Screens}. A group moves and routes as one wall.'),
            before: function () { switchView('pixel-map'); },
            act: function (t) {
                var rows = function () { return $$('#layers-list .layer-item'); };
                var w = wall(), w2 = wall2();
                var row = function (l) { return rows().find(function (r) { return String(r.dataset.layerId) === String(l.id); }); };
                return t.click(row(w)).then(function () {
                    return t.click(row(w2), { init: MOD_INIT, badge: MOD_KEY });
                }).then(function () {
                    return t.wait(function () { return A().selectedLayerIds && A().selectedLayerIds.size === 2; }, 1500);
                }).then(function () {
                    return t.rightClick(t.cabinetPoint(wall(), { index: 0 }));
                }).then(function () {
                    return t.pickMenu('group-screens');
                }).then(function () {
                    return t.wait(function () { return (A().project.groups || []).length === 1; });
                });
            },
            check: function () {
                var g = (A().project.groups || [])[0];
                return g ? _t('{group}: two screens that move and route as one wall.', { group: g.name }) : null;
            }
        },
        // The Names switch is per group, per tab (2026-11-04): it acts on
        // the selected group, so picking one member of the wall shows it,
        // and Screens on Pixel Map gives this wall its screens' names back
        // on that tab alone. Other groups and the other tabs keep theirs.
        groupNames: {
            since: '1.6.0',
            target: '#name-display-row-pixel-map', place: 'right', title: _tk('Name each group'),
            avoid: ['#name-display-row-pixel-map'],
            body: _tk('{Names} sets how the selected group is named on this tab: {Screens}, {Group} or {Both}. Each group keeps its own choice on every tab.'),
            before: function () {
                closePrefs(); hideMenus(); closePopover(); switchView('pixel-map');
                var a = A(), w = wall();
                if (w && a.getGroupOfLayer(w)) a.selectLayer(w);
                if (a.refreshNameDisplayButtons) a.refreshNameDisplayButtons();
            },
            act: function (t) {
                var a = A();
                var group = function () { var w = wall(); return w ? a.getGroupOfLayer(w) : null; };
                return t.wait(function () {
                    var row = $('#name-display-row-pixel-map');
                    return group() && row && row.style.display !== 'none' ? row : null;
                }).then(function (row) {
                    if (!row) throw new Error('Names is not shown for the group');
                    t.mem.group = group().id;
                    return t.click('.name-display-btn[data-name-view="pixel-map"][data-name-display="screens"]');
                }).then(function () {
                    return t.wait(function () {
                        var g = a.resolveGroup(t.mem.group);
                        return g && a.groupNameDisplayFor('pixel-map', g) === 'screens';
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the group did not take Screens');
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                var a = A(), g = mem && a.resolveGroup(mem.group);
                if (!g || a.groupNameDisplayFor('pixel-map', g) !== 'screens') return null;
                return _t('{group} now names each screen on {Pixel Map}; the other tabs and groups keep their own.', { group: g.name });
            }
        },
        // A group's row drags like a screen's (1.7.0, owner's report: a
        // group could not be dragged onto another canvas nor up and down
        // the list). + Add Canvas gives the wall somewhere to go, its row is
        // dragged onto the new canvas and back, and the canvas goes again,
        // so the steps after this one find the show as it was.
        groupDrag: {
            since: '1.7.0',
            target: '#layers-list', place: 'left', title: _tk('Drag a group'),
            avoid: ['#layers-list', '#btn-add-canvas'],
            body: _tk('Drag a group\'s row onto another canvas to move the whole wall there, or up and down the list to change its order. Here it goes to a new canvas and back.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('pixel-map'); },
            act: function (t) {
                var a = A();
                var w = wall(), g = w ? a.getGroupOfLayer(w) : null;
                if (!g) return Promise.reject(new Error('the demo walls are not grouped'));
                t.mem.group = g.id;
                t.mem.home = w.canvas_id;
                var canvases = function () { return (a.project && a.project.canvases) || []; };
                var before = canvases().map(function (c) { return c.id; });
                var on = function (cid) {
                    return function () {
                        var ms = a.getGroupMembers(a.resolveGroup(t.mem.group));
                        return ms.length > 1 && !a._groupCommitDepth
                            && ms.every(function (l) { return l.canvas_id === cid; })
                            && $('#layers-list .canvas-group[data-canvas-id="' + cid + '"] .screen-group[data-group-id="' + t.mem.group + '"]');
                    };
                };
                var row = function () { return '#layers-list .screen-group[data-group-id="' + t.mem.group + '"] .screen-group-row'; };
                var header = function (cid) { return '#layers-list .canvas-group[data-canvas-id="' + cid + '"] .canvas-group-header'; };
                return t.click('#btn-add-canvas').then(function () {
                    return t.wait(function () {
                        var made = canvases().find(function (c) { return before.indexOf(c.id) < 0; });
                        return made && $(header(made.id)) ? made : null;
                    });
                }).then(function (made) {
                    if (!made) throw new Error('+ Add Canvas made no canvas');
                    t.mem.second = made.id;
                    return t.listDrag(row(), header(t.mem.second));
                }).then(function () {
                    return t.wait(on(t.mem.second), 6000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the group did not move to the new canvas');
                    t.mem.went = true;
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.listDrag(row(), header(t.mem.home));
                }).then(function () {
                    return t.wait(on(t.mem.home), 6000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the group did not come back');
                    return a.deleteCanvas(t.mem.second);
                }).then(function () {
                    return t.wait(function () {
                        return canvases().every(function (c) { return c.id !== t.mem.second; });
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the new canvas was not removed');
                    a.setActiveCanvas(t.mem.home);
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                var a = A(), g = mem && a.resolveGroup(mem.group);
                if (!g || !mem.went) return null;
                var ms = a.getGroupMembers(g);
                if (ms.length < 2 || !ms.every(function (l) { return l.canvas_id === mem.home; })) return null;
                if (((a.project && a.project.canvases) || []).some(function (c) { return c.id === mem.second; })) return null;
                return _t('{group} went to the new canvas whole and came back as one group.', { group: g.name });
            }
        },
        // One screen of a group moves on its own when it is picked in the
        // Screens list (1.7.0, #125; the owner: "these offsets should be
        // allowed if they manually select the screen via the side tab
        // specifically"). The group opens in the list, its second screen's
        // row is clicked, and Offset Y takes that screen down and back, so
        // the steps after this one find the wall as it was.
        groupMove: {
            since: '1.7.0',
            target: '#offset-y', place: 'right', title: _tk('Move one screen of a group'),
            avoid: ['#layers-list', '#offset-x', '#offset-y'],
            body: _tk('Open a group in the {Screens} list and click one of its screens: {Offset X} and Y then move that screen alone. Picked any other way, the whole group moves.'),
            before: function () {
                closePrefs(); hideMenus(); closePopover(); switchView('pixel-map');
                var a = A(), w = wall();
                if (w && a.getGroupOfLayer(w)) a.selectLayer(w);
            },
            act: function (t) {
                var a = A();
                var w = wall(), w2 = wall2(), g = w2 ? a.getGroupOfLayer(w2) : null;
                if (!w || !g) return Promise.reject(new Error('the demo walls are not grouped'));
                var byId = function (id) { return screens().find(function (l) { return l.id === id; }) || null; };
                var at = function (l) { return l ? [Number(l.offset_x) || 0, Number(l.offset_y) || 0] : null; };
                t.mem.group = g.id;
                t.mem.one = w2.id;
                t.mem.other = w.id;
                t.mem.otherAt = at(w);
                t.mem.home = at(w2);
                var picked = function () {
                    var l = a._listPickedMember ? a._listPickedMember() : null;
                    return l && l.id === t.mem.one;
                };
                var open = a.isGroupExpanded(g.id) ? Promise.resolve()
                    : t.click('#layers-list .screen-group[data-group-id="' + g.id + '"] .screen-group-toggle');
                return open.then(function () {
                    return t.wait(function () { return $(layerRow(byId(t.mem.one))); });
                }).then(function (row) {
                    if (!row) throw new Error('the group did not open in the list');
                    return t.click(layerRow(byId(t.mem.one)));
                }).then(function () {
                    return t.wait(picked);
                }).then(function (ok) {
                    if (!ok) throw new Error('the screen was not picked on its own');
                    t.mem.field = Number($('#offset-y').value) || 0;
                    return t.type('#offset-y', String(t.mem.field + 200));
                }).then(function () {
                    return t.wait(function () {
                        var l = at(byId(t.mem.one));
                        return l && l[1] === t.mem.home[1] + 200;
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the screen did not move');
                    t.mem.moved = String(at(byId(t.mem.other))) === String(t.mem.otherAt);
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.type('#offset-y', String(t.mem.field));
                }).then(function () {
                    return t.wait(function () { return String(at(byId(t.mem.one))) === String(t.mem.home); });
                }).then(function (ok) {
                    if (!ok) throw new Error('the screen did not go back');
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                var a = A(), g = mem && a.resolveGroup(mem.group);
                if (!g || !mem.moved) return null;
                var one = screens().find(function (l) { return l.id === mem.one; });
                var other = screens().find(function (l) { return l.id === mem.other; });
                if (!one || !other || one.group_id !== g.id || other.group_id !== g.id) return null;
                if (String([Number(other.offset_x) || 0, Number(other.offset_y) || 0]) !== String(mem.otherAt)) return null;
                return _t('{one} moved down and back on its own; {other} stayed, and both are still in {group}.', { one: one.name, other: other.name, group: g.name });
            }
        },
        // Show Look's Screen Size and Coordinates (1.7.0, #124): a Show Look
        // export handed to content designers as a template carries each
        // screen's size and its Show Look X, Y. Both boxes are checked on the
        // grouped demo wall, which reads them the way its Names choice on
        // Show Look says. Plays in the Pixel Map guide only, outside every
        // BUILD run, so no other guide's demo show carries the labels.
        showLookLabels: {
            since: '1.7.0',
            target: '#show-offset-show-look', place: 'right', title: _tk('Show Look size and coordinates'),
            ring: ['#show-label-size-show-look', '#show-offset-show-look'],
            avoid: ['[data-mode="show-look"]', '#show-label-size-show-look', '#show-offset-show-look'],
            body: _tk('{Screen Size} and {Coordinates} put each screen\'s size and its {Show Look} X, Y (top-left) on the canvas and in every {Show Look} export, a template for content. A group follows its {Names} choice.'),
            before: function () {
                closePrefs(); hideMenus(); closePopover(); switchView('show-look'); frameWalls();
                var a = A(), w = wall();
                if (w) a.selectLayer(w);
            },
            act: function (t) {
                var drawn = function (kind) {
                    return ((R() && R().showLookLabelsDrawn) || []).some(function (d) { return d.kind === kind; });
                };
                var tick = function (sel, field) {
                    var box = $(sel);
                    var go = box && box.checked && !box.indeterminate ? Promise.resolve() : t.click(sel);
                    return go.then(function () {
                        return t.wait(function () {
                            return [wall(), wall2()].every(function (l) { return l && l[field] === true; });
                        });
                    }).then(function (ok) {
                        if (!ok) throw new Error(sel + ' did not reach both screens of the wall');
                    });
                };
                return tick('#show-label-size-show-look', 'showLabelSizePxShowLook').then(function () {
                    return tick('#show-offset-show-look', 'showOffsetTLShowLook');
                }).then(function () {
                    R().render();
                    return t.wait(function () { return drawn('size') && drawn('coords'); });
                }).then(function (ok) {
                    if (!ok) throw new Error('the Show Look did not draw the size and coordinates');
                    return t.pause(PACE.acted);
                });
            },
            check: function () {
                if (mode() !== 'show-look') return null;
                if (![wall(), wall2()].every(function (l) { return l && l.showLabelSizePxShowLook && l.showOffsetTLShowLook; })) return null;
                var d = (R() && R().showLookLabelsDrawn) || [];
                var size = d.find(function (x) { return x.kind === 'size'; });
                var at = d.find(function (x) { return x.kind === 'coords'; });
                if (!size || !at) return null;
                return _t('The {Show Look} now prints “{size}” and “{place}” on the wall, and its export carries the same.', { size: size.text, place: at.text });
            }
        },
        // A screen's Show Look rotation (1.7.1, app-look-turn.js): mapped one
        // way in the processor, hung another. The demo wall is turned 90 on
        // Show Look alone (its Pixel Map stays as it is), then put back to
        // Same as Pixel Map, as the step found it. Plays in the Pixel Map
        // guide only, outside every BUILD run.
        showLookTurn: {
            since: '1.7.1',
            target: '#show-rotation', place: 'right', title: _tk('Turn a screen on the Show Look tab'),
            ring: ['#show-rotation'],
            avoid: ['[data-mode="show-look"]', '#show-rotation'],
            body: _tk('{Rotation} here turns a screen on {Show Look} alone, apart from its {Pixel Map} turn: {Show Look}, {Data}, {Power} and {Header/Footer} draw it this way. {Same as Pixel Map} follows the {Pixel Map} tab\'s {Rotation}.'),
            before: function () {
                closePrefs(); hideMenus(); closePopover(); switchView('show-look');
                var a = A(), w = wall();
                if (w) a.setSelectedLayersByIds([w.id], w.id);
                frameWalls();
            },
            act: function (t) {
                var w0 = wall();
                if (!w0) return Promise.reject(new Error('no demo wall'));
                t.mem.pm = Number(w0.rotation) || 0;
                var hung = function (deg) {
                    return function () { var q = wall(); return !!q && !!R() && R().showLookTurnDeg(q) === deg; };
                };
                var turn = (t.mem.pm + 90) % 360;
                return t.select('#show-rotation', String(turn)).then(function () {
                    return t.wait(hung(turn));
                }).then(function (ok) {
                    if (!ok) throw new Error('the demo wall did not turn on Show Look');
                    var q = wall();
                    t.mem.apart = !!q && R().pixelMapTurnDeg(q) === t.mem.pm && Number(q.showRotation) === turn;
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.select('#show-rotation', '');
                }).then(function () {
                    return t.wait(function () { var q = wall(); return !!q && q.showRotation == null; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the demo wall did not go back to Same as Pixel Map');
                    t.mem.back = true;
                    return t.pause(PACE.rest);
                });
            },
            check: function (mem) {
                var w = wall();
                if (mode() !== 'show-look' || !mem || !mem.apart || !mem.back || !w) return null;
                if (w.showRotation != null || (Number(w.rotation) || 0) !== mem.pm) return null;
                return _t('DEMO WALL turned on {Show Look} while its {Pixel Map} stayed put, and it follows the {Pixel Map} again.');
            }
        },
        // The lines under the name and the info bar drag on their own
        // (1.7.0, owner 2026-11-27: "move the labels like resolution etc
        // with click and drag, not just screen name"). Info is checked on the
        // demo wall, its bar is dragged up on its own, and the right-click's
        // Reset position puts it back, so the steps after this one find the
        // bar where it was. Plays in the Pixel Map guide only, outside every
        // BUILD run, so no other guide's demo show carries the bar.
        moveLabels: {
            since: '1.7.0',
            target: '#main-canvas', place: 'top', title: _tk('Move the labels'),
            avoid: [function () { return infoBarPoint(); }],
            body: _tk('Drag the info bar or the lines under the name to put each one where you want it, on each tab on its own. Right-click one you moved and {Reset position} puts it back.'),
            before: function () {
                closePrefs(); hideMenus(); closePopover(); switchView('pixel-map');
                var a = A(), w = wall();
                if (w) a.setSelectedLayersByIds([w.id], w.id);
                frameWalls();
            },
            act: function (t) {
                var w = wall();
                if (!w) return Promise.reject(new Error('no demo wall'));
                var box = $('#show-label-info');
                var tick = box && box.checked && !box.indeterminate ? Promise.resolve() : t.click('#show-label-info');
                return tick.then(function () {
                    return t.wait(function () { var q = wall(); return q && q.showLabelInfo === true; });
                }).then(function (ok) {
                    if (!ok) throw new Error('Info did not reach the demo wall');
                    R().render();
                    return t.wait(infoBarPoint);
                }).then(function (from) {
                    if (!from) throw new Error('the info bar is not drawn');
                    var to = { x: from.x, y: from.y - 110 };
                    return t.hover(from).then(function () {
                        press(true);
                        t.canvasDown(from);
                        return t.pause(PACE.dragPress);
                    }).then(function () {
                        t.canvasMove({ x: from.x, y: from.y - 6 });
                        return t.canvasGlide(to);
                    }).then(function () {
                        t.canvasMove(to);
                        return t.pause(PACE.hover);
                    }).then(function () {
                        t.canvasUp(to);
                        press(false);
                        return t.wait(function () {
                            var q = wall(), r = R(), o = q && r ? r._labelBlockOwner(q) : null;
                            return o && typeof o.labelInfoOffsetYPixelMap === 'number';
                        });
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the info bar did not move');
                    t.mem.moved = true;
                    return t.pause(PACE.dragRest);
                }).then(function () {
                    var at = infoBarPoint();
                    if (!at) throw new Error('the moved info bar is not drawn');
                    return t.rightClick(at);
                }).then(function () {
                    return t.pickMenu('label-reset');
                }).then(function () {
                    return t.wait(function () {
                        var q = wall(), r = R(), o = q && r ? r._labelBlockOwner(q) : null;
                        return o && o.labelInfoOffsetYPixelMap == null;
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('Reset position did not put the info bar back');
                    t.mem.back = true;
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                var w = wall(), r = R(), o = w && r ? r._labelBlockOwner(w) : null;
                if (mode() !== 'pixel-map' || !mem || !mem.moved || !mem.back || !o) return null;
                if (o.labelInfoOffsetYPixelMap != null || !infoBarPoint()) return null;
                return _t('The info bar moved up on its own, the name stayed put, and {Reset position} put the bar back.');
            }
        },
        // A dragged label locks onto the center of the other labels with
        // Snap on (1.7.0, owner 2026-12-01: "magnetic lock with other
        // labels ... to the center point"). The demo wall's info bar is
        // dragged out to the side and back onto the column of the label
        // nearest it: it locks there and the guide line shows while the
        // press is held. Reset position then puts the bar back, so the
        // steps after this one find it where it was.
        lineUpLabels: {
            since: '1.7.0',
            target: '#main-canvas', place: 'top', title: _tk('Line labels up'),
            avoid: [function () { return infoBarPoint(); }],
            body: _tk('With Snap on, a label you drag locks onto the center row or column of any other label, and a thin line shows it. It still slides along that line.'),
            before: function () {
                closePrefs(); hideMenus(); closePopover(); switchView('pixel-map');
                var a = A(), w = wall();
                if (w) a.setSelectedLayersByIds([w.id], w.id);
                frameWalls();
            },
            act: function (t) {
                var w = wall();
                if (!w) return Promise.reject(new Error('no demo wall'));
                // Snap on, the way a person turns it on: the toolbar's box
                // (checked again if it shows checked while Snap is off).
                var snap = $('#magnetic-snap');
                var on = R().magneticSnap || !snap ? Promise.resolve()
                    : snap.checked ? t.click('#magnetic-snap').then(function () { return t.click('#magnetic-snap'); })
                    : t.click('#magnetic-snap');
                var box = $('#show-label-info');
                return on.then(function () {
                    if (!R().magneticSnap) throw new Error('Snap did not turn on');
                    return box && box.checked && !box.indeterminate ? null : t.click('#show-label-info');
                }).then(function () {
                    return t.wait(function () { var q = wall(); return q && q.showLabelInfo === true; });
                }).then(function (ok) {
                    if (!ok) throw new Error('Info did not reach the demo wall');
                    R().render();
                    return t.wait(infoBarPoint);
                }).then(function (from) {
                    if (!from) throw new Error('the info bar is not drawn');
                    // The column it locks onto: the label drawn nearest the
                    // bar's own center column (the name, or the lines under it).
                    // Each label's column as seen, in client pixels.
                    var r = R(), owner = r._labelBlockOwner(wall()), box = r.canvas.getBoundingClientRect();
                    var seenX = function (rect) {
                        var c = r.labelDrawnCenter(rect);
                        return box.left + r._labelLockSeen(c.x, c.y).x * r.zoom + Math.round(r.panX);
                    };
                    var near = r._labelLockPieces().filter(function (q) {
                        return !(q.owner === owner && q.key === '_labelInfoHitRect');
                    }).map(function (q) { return seenX(q.rect); }).sort(function (a, b) {
                        return Math.abs(a - from.x) - Math.abs(b - from.x);
                    })[0];
                    var colX = typeof near === 'number' ? near : from.x;
                    var aside = { x: colX + 90, y: from.y - 70 };
                    var to = { x: colX, y: from.y - 110 };
                    return t.hover(from).then(function () {
                        press(true);
                        t.canvasDown(from);
                        return t.pause(PACE.dragPress);
                    }).then(function () {
                        t.canvasMove({ x: from.x + 6, y: from.y - 6 });
                        return t.canvasGlide(aside);
                    }).then(function () {
                        return t.canvasGlide(to);
                    }).then(function () {
                        t.canvasMove(to);
                        var g = R()._labelLockGuides;
                        t.mem.locked = !!(g && g.guides.some(function (x) { return x.axis === 'x'; }));
                        return t.pause(PACE.hover);
                    }).then(function () {
                        t.canvasUp(to);
                        press(false);
                        return t.wait(function () {
                            var q = wall(), r2 = R(), o = q && r2 ? r2._labelBlockOwner(q) : null;
                            return o && typeof o.labelInfoOffsetYPixelMap === 'number';
                        });
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the info bar did not move');
                    if (!t.mem.locked) throw new Error('the info bar did not lock onto the column');
                    return t.pause(PACE.dragRest);
                }).then(function () {
                    var at = infoBarPoint();
                    if (!at) throw new Error('the moved info bar is not drawn');
                    return t.rightClick(at);
                }).then(function () {
                    return t.pickMenu('label-reset');
                }).then(function () {
                    return t.wait(function () {
                        var q = wall(), r = R(), o = q && r ? r._labelBlockOwner(q) : null;
                        return o && o.labelInfoOffsetYPixelMap == null;
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('Reset position did not put the info bar back');
                    t.mem.back = true;
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                var w = wall(), r = R(), o = w && r ? r._labelBlockOwner(w) : null;
                if (mode() !== 'pixel-map' || !mem || !mem.locked || !mem.back || !o) return null;
                if (o.labelInfoOffsetYPixelMap != null || !infoBarPoint()) return null;
                return _t('The info bar locked onto the column of the label above it, then {Reset position} put it back.');
            }
        },
        // Labels on a turned screen (1.7.0, canvas.js _layerLabelsUpright):
        // the wall turned upside down keeps its writing upright, and the
        // checkbox turns the writing with it. A half turn keeps the wall's
        // footprint, and the step puts the wall back as it found it.
        turnLabels: {
            since: '1.7.0',
            target: '#screen-rotate-labels', place: 'right', title: _tk('Labels on a turned screen'),
            ring: ['#screen-rotation', '#screen-rotate-labels'],
            avoid: ['#screen-rotation', '#screen-rotate-labels'],
            body: _tk('Turn a screen with {Rotation} and its labels still read the right way up. Check {Turn labels with the screen} to turn them with it.'),
            before: function () {
                closePrefs(); hideMenus(); closePopover(); switchView('pixel-map');
                var a = A(), w = wall();
                if (w) a.setSelectedLayersByIds([w.id], w.id);
                frameWalls();
            },
            act: function (t) {
                if (!wall()) return Promise.reject(new Error('no demo wall'));
                var turned = function (deg) {
                    return function () { var q = wall(); return q && ((Number(q.rotation) || 0) % 360) === deg; };
                };
                var ticked = function (on) {
                    return function () { var q = wall(); return q && !!q.rotateLabels === on; };
                };
                return t.select('#screen-rotation', '180').then(function () {
                    return t.wait(turned(180));
                }).then(function (ok) {
                    if (!ok) throw new Error('the demo wall did not turn');
                    t.mem.upright = !!(R() && R()._layerLabelsUpright(wall()));
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.click('#screen-rotate-labels');
                }).then(function () {
                    return t.wait(ticked(true));
                }).then(function (ok) {
                    if (!ok) throw new Error('the checkbox did not reach the demo wall');
                    t.mem.turnedWith = !(R() && R()._layerLabelsUpright(wall()));
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.click('#screen-rotate-labels');
                }).then(function () {
                    return t.wait(ticked(false));
                }).then(function (ok) {
                    if (!ok) throw new Error('the checkbox did not come off the demo wall');
                    return t.select('#screen-rotation', '0');
                }).then(function () {
                    return t.wait(turned(0));
                }).then(function (ok) {
                    if (!ok) throw new Error('the demo wall did not turn back');
                    t.mem.back = true;
                    return t.pause(PACE.rest);
                });
            },
            check: function (mem) {
                var w = wall();
                if (mode() !== 'pixel-map' || !mem || !mem.upright || !mem.turnedWith || !mem.back || !w) return null;
                if ((Number(w.rotation) || 0) % 360 !== 0 || w.rotateLabels) return null;
                return _t('Turned upside down, DEMO WALL kept its labels upright until the checkbox turned them with it, and it is back as it was.');
            }
        },
        // The corner X,Y readouts on a turned screen (1.7.1, canvas-labels.js
        // _cornerReadoutTurn): level on the wall turned upside down, turned
        // with it by their own checkbox. The Top Left readout is shown for the
        // step, and the step puts the wall back as it found it.
        turnXY: {
            since: '1.7.1',
            target: '#screen-rotate-xy', place: 'right', title: _tk('X and Y on a turned screen'),
            ring: ['#screen-rotation', '#screen-rotate-xy'],
            avoid: ['#screen-rotation', '#screen-rotate-xy', '#show-offset-tl'],
            body: _tk('The X and Y readouts in a turned screen\'s corners read level. Check {Turn X/Y with the screen} to turn them with it, the numbers stay the same.'),
            before: function () {
                closePrefs(); hideMenus(); closePopover(); switchView('pixel-map');
                var a = A(), w = wall();
                if (w) a.setSelectedLayersByIds([w.id], w.id);
                frameWalls();
            },
            act: function (t) {
                if (!wall()) return Promise.reject(new Error('no demo wall'));
                var field = function (k, v) {
                    return function () { var q = wall(); return q && !!q[k] === v; };
                };
                var turned = function (deg) {
                    return function () { var q = wall(); return q && ((Number(q.rotation) || 0) % 360) === deg; };
                };
                var box = $('#show-offset-tl');
                t.mem.hadReadout = !!(wall().showOffsetTL);
                return t.select('#screen-rotation', '180').then(function () {
                    return t.wait(turned(180));
                }).then(function (ok) {
                    if (!ok) throw new Error('the demo wall did not turn');
                    return t.mem.hadReadout ? null : t.click('#show-offset-tl');
                }).then(function () {
                    return t.wait(field('showOffsetTL', true));
                }).then(function (ok) {
                    if (!ok) throw new Error('the Top Left readout did not reach the demo wall');
                    t.mem.level = !!(R() && R()._cornerReadoutTurn(wall()) === 0);
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.click('#screen-rotate-xy');
                }).then(function () {
                    return t.wait(field('rotateXY', true));
                }).then(function (ok) {
                    if (!ok) throw new Error('the checkbox did not reach the demo wall');
                    t.mem.turnedWith = !!(R() && R()._cornerReadoutTurn(wall()) === 180);
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.click('#screen-rotate-xy');
                }).then(function () {
                    return t.wait(field('rotateXY', false));
                }).then(function (ok) {
                    if (!ok) throw new Error('the checkbox did not come off the demo wall');
                    return t.mem.hadReadout || !box ? null : t.click('#show-offset-tl');
                }).then(function () {
                    return t.wait(field('showOffsetTL', t.mem.hadReadout));
                }).then(function (ok) {
                    if (!ok) throw new Error('the Top Left readout did not go back');
                    return t.select('#screen-rotation', '0');
                }).then(function () {
                    return t.wait(turned(0));
                }).then(function (ok) {
                    if (!ok) throw new Error('the demo wall did not turn back');
                    t.mem.back = true;
                    return t.pause(PACE.rest);
                });
            },
            check: function (mem) {
                var w = wall();
                if (mode() !== 'pixel-map' || !mem || !mem.level || !mem.turnedWith || !mem.back || !w) return null;
                if ((Number(w.rotation) || 0) % 360 !== 0 || w.rotateXY || !!w.showOffsetTL !== !!mem.hadReadout) return null;
                return _t('Turned upside down, DEMO WALL kept its X and Y level until the checkbox turned them with it, and it is back as it was.');
            }
        },
        exportBinder: {
            window: 'export:binder',
            target: '#btn-export', place: 'bottom', title: _tk('Export the binder'),
            avoid: ['#btn-export', '#export-format'],
            body: _tk('{Export} saves maps as PNG, SVG, PSD, PDF or XML, the stage as OBJ or a {3D} PNG, the pull sheet, or the Binder: a drawing set with a wiring sheet behind every map.'),
            before: function () { closeExport(); },
            act: function (t) {
                var open = exportOpen() ? Promise.resolve() : t.click('#btn-export').then(function () {
                    return t.wait(exportOpen);
                });
                return open.then(function () {
                    var mc = $('#export-modal .modal-content');
                    return t.spot(mc).then(function () { return t.pause(PACE.opened); })
                        .then(function () { return t.select('#export-format', 'binder'); });
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function () {
                var f = $('#export-format');
                var sec = $('#export-binder-section');
                return exportOpen() && f && f.value === 'binder' && sec && sec.style.display !== 'none'
                    ? _t('Binder (PDF): numbered sheets with a title block, on Tabloid by default.') : null;
            },
            after: closeExport
        },
        screenOrder: {
            window: 'export:binder',
            target: '#export-binder-screen-order', place: 'right', title: _tk('Screen order'),
            body: _tk('Beaches come first, in the {Beaches} panel&rsquo;s order; this sorts the screens within one, and the contents follow.'),
            before: openExport,
            act: function (t) {
                var sel = $('#export-binder-screen-order');
                var opts = Array.prototype.slice.call(sel.options).map(function (o) { return o.value; });
                var pick = opts.find(function (v) { return v !== sel.value; });
                t.mem.pick = pick;
                return t.select(sel, pick).then(function () {
                    return t.wait(function () { var b = A().project.binder; return b && b.screenOrder === pick; });
                });
            },
            check: function (mem) {
                var b = A().project.binder;
                if (!b || b.screenOrder !== mem.pick) return null;
                var sel = $('#export-binder-screen-order');
                var label = sel && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent.trim() : mem.pick;
                return _t('{Screen order} reads {choice}: the screens in each beach print in that order, saved with the project.', { choice: label });
            },
            after: closeExport
        },
        wiringTick: {
            window: 'export:binder',
            target: '#export-binder-wiring', place: 'left', title: _tk('The wiring sheets'),
            body: _tk('One {Wiring} checkbox puts a {Power Wiring} sheet after each {Power} map and a {Data Wiring} sheet after each {Data} map.'),
            before: openExport,
            act: function (t) {
                var box = $('#export-binder-wiring');
                t.mem.start = box.checked;
                return (box.checked ? t.click(box).then(function () { return t.pause(500); }) : Promise.resolve()).then(function () {
                    t.mem.mid = $('#export-binder-wiring').checked;
                    return t.click('#export-binder-wiring');
                }).then(function () { return t.pause(200); });
            },
            check: function (mem) {
                var box = $('#export-binder-wiring');
                return box && box.checked && !mem.mid ? _t('{Wiring} is on: every circuit to its breakout, every port to its socket.') : null;
            },
            after: closeExport
        },
        // Full or Simple (1.7.0, app-binder.js _bSimplePrint): Simple gives
        // each screen its maps, its wiring drawings or both (the Maps and
        // Wiring checkboxes) to hand a stagehand, and no FACTS sheet (owner, 2026-11-30: the Facts checkbox
        // hidden there). Simple is picked, the set planned until its simple
        // sheets are in it, and Full picked back; nothing is saved until an
        // export.
        binderMode: {
            since: '1.7.0',
            window: 'export:binder',
            target: '#export-binder-mode-simple-label', place: 'left', title: _tk('Full or Simple'),
            body: _tk('{Simple} prints each screen as large drawings with rulers and no tables, to hand a stagehand: check {Maps}, {Wiring} or both under {Sheets}. {Full} keeps every sheet.'),
            before: openExport,
            act: function (t) {
                return t.click('#export-binder-mode-simple').then(function () {
                    return t.wait(function () {
                        var a = A();
                        if (!$('#export-binder-mode-simple').checked) return null;
                        var maps = $('#export-binder-simpleMaps-label');
                        if (!maps || maps.offsetParent === null) return null;
                        var plan = a.planBinder(a.readBinderOptions());
                        var n = plan.filter(function (p) { return p.layout === 'simple'; }).length;
                        var label = $('#export-binder-facts-label');
                        if (!n || plan.some(function (p) { return p.kind === 'facts'; })) return null;
                        if (label && label.offsetParent !== null) return null;
                        t.mem.simple = n;
                        return n;
                    }, 4000);
                }).then(function (n) {
                    if (!n) throw new Error('the binder planned no simple sheet, or a FACTS sheet in Simple');
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.click('#export-binder-mode-full');
                }).then(function () { return t.pause(200); });
            },
            check: function (mem) {
                var full = $('#export-binder-mode-full');
                return full && full.checked && mem.simple
                    ? _t('{Simple} planned {n} sheets for the screens and no FACTS sheet; {Full} is picked again.', { n: mem.simple }) : null;
            },
            after: closeExport
        },
        // The view band (1.7.0, app-binder.js _bViewBand and _bStageLine;
        // owner, 2026-11-19: stage hands missed the small REAR VIEW in a
        // sheet's heading): every map sheet wears a red REAR VIEW or blue
        // FRONT VIEW band over its drawing and the stage line under it. Rear
        // is picked, the first map sheet painted and its band and stage line
        // read off what it drew, and Front picked back.
        binderView: {
            since: '1.7.0',
            window: 'export:binder',
            target: '#export-binder-view-row', place: 'left', title: _tk('Front or Rear view'),
            body: _tk('Pick {Rear} and every map sheet names its side in a band over the drawing, REAR VIEW in red or FRONT VIEW in blue, with stage left and stage right under it.'),
            before: openExport,
            act: function (t) {
                var a = A();
                var view = function (v) { return function () { return a.getBinderInfo().view === v; }; };
                return t.click('#export-binder-view-rear').then(function () {
                    return t.wait(view('rear'));
                }).then(function (ok) {
                    if (!ok) throw new Error('the binder did not take Rear');
                    var opts = a.readBinderOptions();
                    var plan = a.planBinder(opts);
                    var i = plan.findIndex(function (p) { return p.kind === 'power' || p.kind === 'data'; });
                    if (i < 0) throw new Error('the binder planned no map sheet');
                    var r = a.renderBinderPage(opts, i);
                    if (!r.viewBand || r.viewBand.side !== 'rear' || !r.stage) throw new Error('the map sheet wore no rear band');
                    t.mem.rear = { number: plan[i].number, side: r.viewBand.side, words: r.viewBand.words,
                                   left: r.stage.left.text, right: r.stage.right.text };
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.click('#export-binder-view-front');
                }).then(function () {
                    return t.wait(view('front'));
                });
            },
            check: function (mem) {
                var front = $('#export-binder-view-front'), b = mem.rear;
                if (!exportOpen() || !front || !front.checked || A().getBinderInfo().view !== 'front') return null;
                if (!b || b.side !== 'rear' || !b.words) return null;
                return _t('On {Rear}, sheet {n} reads {words} over its drawing, with {left} and {right} under it. {Front} is picked again.',
                    { n: b.number, words: b.words, left: b.left, right: b.right });
            },
            after: closeExport
        },
        // The FACTS sheet's POWER IN and its notes (1.7.0, app-binder.js
        // _bFactsPage; owner, 2026-11-18): each screen's distro and the legs
        // it draws on, then each service's load against its limit and a
        // grouped wall's load. The Power guide's custom circuits took the
        // wall off SL (custom on wipes its feeds), so the step's one action
        // is the distro's header bar dragged onto the wall, its multis all
        // landing on SL; the FACTS sheet is then painted and read off what
        // it drew. It follows the Export dialog's run, and the sheets after
        // it print the wall on SL.
        factsSheet: {
            since: '1.7.0',
            target: function () { var d = distro(); return d ? '[data-lrd-distro="' + d.id + '"] > .hw-dock-head-row' : '[data-lrd-distro] > .hw-dock-head-row'; },
            place: 'top', title: _tk('The FACTS sheet'),
            avoid: [function () { return multiDropPoint(); }],
            body: _tk('Drag the SL distro by the top of its card onto the wall. The FACTS sheet after the overview then names SL and its legs under POWER IN, and its notes give the service&rsquo;s load and a grouped wall&rsquo;s load.'),
            before: function () { closeExport(); closePrefs(); hideMenus(); closePopover(); switchView('power'); frameWalls(); },
            act: function (t) {
                var a = A(), d = distro();
                if (!d) throw new Error('there is no distro to drag');
                var fed = function () {
                    var list = a.buildPullSheet();
                    return screens().some(function (l) {
                        return ((list.byScreen[l.id] || {}).boxes || []).some(function (b) { return b.distroId === d.id; });
                    });
                };
                t.mem.distro = d.id;
                return t.drag('[data-lrd-distro="' + d.id + '"] > .hw-dock-head-row', multiDropPoint()).then(function () {
                    return t.wait(fed, 8000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the wall did not go on ' + (d.name || 'the distro'));
                    // (the sheet asked for whatever the Facts checkbox or
                    // Full or Simple was last left at: this step shows
                    // the sheet, which only Full prints)
                    var opts = Object.assign(a.readBinderOptions(), { facts: true, mode: 'full' });
                    var plan = a.planBinder(opts);
                    var i = plan.findIndex(function (p) { return p.kind === 'facts'; });
                    if (i < 0) throw new Error('the binder planned no FACTS sheet');
                    var texts = a.renderBinderPage(opts, i).texts || [];
                    var name = a.distroLabel(d);
                    var all = texts.map(inEnglish).join(' ');
                    t.mem.facts = {
                        number: plan[i].number,
                        powerIn: texts.find(function (x) { return x === name || x.indexOf(name + ' · ') === 0; }) || null,
                        service: all.indexOf('Service: ') >= 0,
                        wall: all.indexOf('Wall load: ') >= 0
                    };
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                var f = mem.facts, a = A();
                if (!f || !f.powerIn || !f.service) return null;
                var list = a.buildPullSheet();
                var on = screens().some(function (l) {
                    return ((list.byScreen[l.id] || {}).boxes || []).some(function (b) { return b.distroId === mem.distro; });
                });
                if (!on) return null;
                var v = { n: f.number, name: f.powerIn };
                return f.wall ? _t('FACTS prints as sheet {n}: POWER IN reads {name}, and the notes give the service’s load and the wall load.', v)
                    : _t('FACTS prints as sheet {n}: POWER IN reads {name}, and the notes give the service’s load.', v);
            }
        },
        // The Facts checkbox (1.7.0; owner, 2026-11-29: "Facts needs to be a box
        // we can uncheck on binder export"): off, the binder plans no FACTS
        // sheet and the overview's series numbers on without it; on again,
        // it is back. Two clicks from wherever the checkbox stands, so it ends
        // checked; nothing is saved until an export. Simple never prints the
        // sheet and hides the checkbox (owner, 2026-11-30), so Full is picked
        // first where Simple is.
        factsTick: {
            since: '1.7.0',
            window: 'export:binder',
            target: '#export-binder-facts-label', place: 'left', title: _tk('Leave out the FACTS sheet'),
            body: _tk('Uncheck {Facts} and the binder prints no FACTS sheet, its contents and sheet numbers closing up. The show keeps the choice, a new show starts from {Preferences}, and {Simple} never prints it.'),
            before: function () {
                openExport();
                var full = $('#export-binder-mode-full');
                if (full && !full.checked) {
                    full.checked = true;
                    full.dispatchEvent(new Event('change', { bubbles: true }));
                }
            },
            act: function (t) {
                var a = A();
                var box = $('#export-binder-facts');
                if (!box) return Promise.reject(new Error('no Facts checkbox'));
                var factsAt = function () {
                    var hit = a.planBinder(a.readBinderOptions()).find(function (p) { return p.kind === 'facts'; });
                    return hit ? hit.number : null;
                };
                return (box.checked ? Promise.resolve() : t.click(box).then(function () { return t.pause(200); })).then(function () {
                    return t.click('#export-binder-facts');
                }).then(function () {
                    return t.wait(function () { return !$('#export-binder-facts').checked && !factsAt(); }, 4000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the binder still planned a FACTS sheet with Facts unchecked');
                    t.mem.off = true;
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.click('#export-binder-facts');
                }).then(function () {
                    return t.wait(function () {
                        if (!$('#export-binder-facts').checked) return null;
                        var n = factsAt();
                        if (n) t.mem.number = n;
                        return n;
                    }, 4000);
                }).then(function (n) {
                    if (!n) throw new Error('the binder planned no FACTS sheet with Facts checked');
                    return t.pause(200);
                });
            },
            check: function (mem) {
                var box = $('#export-binder-facts');
                return box && box.checked && mem.off && mem.number
                    ? _t('Unchecked, the binder had no FACTS sheet; checked again, it prints as sheet {n}.', { n: mem.number }) : null;
            },
            after: closeExport
        },
        // The Cat snake page (1.7.0, app-binder-fiber.js binderCatSnakePage;
        // owner, 2026-11-18): XD links on a Cat snake print a page of their
        // own, after the Fiber pages, and the export dialog's checkbox names it.
        // The guide's show has no XD, so an SX40 of its own feeding a small
        // screen of its own, XD WALL, goes in, and XD A's X1 rides a 4
        // channel Cat6A snake, 150 ft (the guide's picks, as in A Cat snake
        // to the XDs). It closes the guide, so nothing it adds reaches
        // another step. The checkbox goes off and on, and the set is planned
        // until the page is in it.
        catSnakePage: {
            since: '1.7.0',
            window: 'export:binder',
            target: '#export-binder-fiber-label', place: 'left', title: _tk('The Cat snake page'),
            body: _tk('An XD on a {Cat snake}, put in here with a screen of its own, gets a {Cat snake} page after the {Fiber} pages: a row per channel with its output and breakout box input. The checkbox now reads {Fiber}, {Cat snake}.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); closeExport(); },
            act: function (t) {
                var a = A(), w = wall(), cardId = null, xd = null, layer = null;
                return j('POST', '/api/processors', { deviceId: 'brompton-sx40' }).then(function (st) {
                    var sx = st.resolved[st.resolved.length - 1];
                    cardId = sx.slots[0].card.id;
                    xd = sx.slots[0].card.cvts[0].id;
                    t.mem.xd = xd;
                    var bottom = screens().reduce(function (m, l) {
                        return Math.max(m, (Number(l.offset_y) || 0) + l.rows * l.cabinet_height);
                    }, 0);
                    return j('POST', '/api/layer/add', {
                        name: 'XD WALL', columns: 4, rows: 3,
                        cabinet_width: w.cabinet_width, cabinet_height: w.cabinet_height,
                        offset_x: Number(w.offset_x) || 0, offset_y: bottom + 200
                    });
                }).then(function (l) {
                    practiceScreen(l);
                    l.processorType = 'brompton';
                    layer = l;
                    // the platform on the server before the ports are placed
                    return j('PUT', '/api/layer/' + l.id, { processorType: 'brompton', bitDepth: 8, frameRate: 60, lowLatency: false });
                }).then(function () {
                    a.upsertProjectLayer(layer);
                    a.updateLayers([layer]);
                    return a.refreshProcessors();
                }).then(function () {
                    return a._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
                        { layerId: String(layer.id), cardId: cardId }, null, 'Place Ports');
                }).then(function () {
                    return t.wait(function () {
                        var scr = ((a._assignment && a._assignment.screens) || []).find(function (s) { return s.layerId === String(layer.id); });
                        return scr && scr.ports.some(function (p) { return p.cardId === cardId; });
                    });
                }).then(function (placed) {
                    if (!placed) throw new Error('XD WALL did not go on the SX40');
                    a.saveState('Add Layer');
                    return a.createFiberCable({ kind: 'cat-snake', copper: 'Cat6A', strands: 4, ft: 150,
                                                link: { boxId: xd, key: 'p1' } }, 'New Cat snake');
                }).then(function () {
                    return a.refreshProcessors();
                }).then(function () {
                    a._circuitTailCache = null;
                    return t.wait(function () { return a.binderUsesCatSnake(); }, 6000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the Cat snake did not reach the binder');
                    a.openExportModal('binder');
                    return t.wait(function () {
                        var l = $('#export-binder-fiber-label');
                        return exportOpen() && l && l.style.display !== 'none' && l.textContent.indexOf(_t('Cat snake')) >= 0 ? l : null;
                    });
                }).then(function (l) {
                    if (!l) throw new Error('the checkbox does not read Cat snake');
                    return t.spot($('#export-modal .modal-content')).then(function () { return t.pause(PACE.opened); });
                }).then(function () {
                    var box = $('#export-binder-fiber');
                    return box.checked ? t.click(box).then(function () { return t.pause(500); }) : null;
                }).then(function () {
                    t.mem.mid = $('#export-binder-fiber').checked;
                    return t.click('#export-binder-fiber');
                }).then(function () {
                    return t.wait(function () {
                        if (!$('#export-binder-fiber').checked) return null;
                        var plan = a.planBinder(a.readBinderOptions());
                        var snake = plan.find(function (p) { return p.kind === 'catsnake'; });
                        var fiber = plan.find(function (p) { return p.kind === 'fiber'; });
                        if (snake) t.mem.pages = { snake: snake.number, fiber: fiber ? fiber.number : null };
                        return snake || null;
                    }, 4000);
                }).then(function (hit) {
                    if (!hit) throw new Error('the binder planned no Cat snake page');
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                var box = $('#export-binder-fiber'), l = $('#export-binder-fiber-label');
                if (!exportOpen() || !box || !box.checked || mem.mid || !mem.pages) return null;
                if (!l || l.textContent.indexOf(_t('Cat snake')) < 0) return null;
                var v = { label: l.textContent.trim(), n: mem.pages.snake, fiber: mem.pages.fiber };
                return v.fiber ? _t('The checkbox reads {label}, and the {Cat snake} page prints as sheet {n}, right after the {Fiber} pages, {fiber} on.', v)
                    : _t('The checkbox reads {label}, and the {Cat snake} page prints as sheet {n}.', v);
            },
            after: closeExport
        },
        // The Fiber pages (1.6.0, as they are since 1.8, app-binder-fiber.js):
        // right after the screens, before the pull sheets, for a show that
        // uses fiber - the guide's breakout box took a TAC in Fiber to the
        // box - a drawing with a bubble per cable, every link fanning into
        // it, then a strand map per cable. The checkbox shows only on a show with fiber; it goes off
        // and on, and the set is planned until the page is in it.
        fiberPage: {
            since: '1.8.0',
            window: 'export:binder',
            target: '#export-binder-fiber-label', place: 'left', title: _tk('The Fiber pages'),
            body: _tk('A show with fiber gets a drawing of each cable, every strand pair from processor to breakout box, then a map of its strands. With {Patch fiber by phone} checked, the sheets carry a QR code to check plugs off on a phone.'),
            before: openExport,
            act: function (t) {
                var box = $('#export-binder-fiber');
                if (!box) return Promise.reject(new Error('no Fiber checkbox'));
                return (box.checked ? t.click(box).then(function () { return t.pause(500); }) : Promise.resolve()).then(function () {
                    t.mem.mid = $('#export-binder-fiber').checked;
                    return t.click('#export-binder-fiber');
                }).then(function () {
                    return t.wait(function () {
                        var a = A();
                        if (!$('#export-binder-fiber').checked) return null;
                        var hits = a.planBinder(a.readBinderOptions()).filter(function (p) { return p.kind === 'fiber'; });
                        if (hits.length) { t.mem.number = hits[0].number; t.mem.last = hits[hits.length - 1].number; }
                        return hits[0] || null;
                    }, 4000);
                }).then(function (hit) {
                    if (!hit) throw new Error('the binder planned no Fiber pages');
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                var box = $('#export-binder-fiber');
                return box && box.checked && !mem.mid && mem.number
                    ? _t('{Fiber} is on: the {Fiber} pages print as sheets {first} to {last}, right after the screens.', { first: mem.number, last: mem.last }) : null;
            },
            after: closeExport
        },
        riggingSheet: {
            since: '1.7.0',
            window: 'export:binder',
            target: '#export-binder-rigging', place: 'left', title: _tk('The header/footer sheets'),
            body: _tk('The {Header/Footer} checkbox adds a sheet for each screen or group with bars: the wall with its bars, and a table of what to pull. The PNG, SVG, PSD and PDF exports have a {Header/Footer} view too.'),
            before: openExport,
            act: function (t) {
                var box = $('#export-binder-rigging');
                t.mem.start = box.checked;
                return (box.checked ? t.click(box).then(function () { return t.pause(500); }) : Promise.resolve()).then(function () {
                    t.mem.mid = $('#export-binder-rigging').checked;
                    return t.click('#export-binder-rigging');
                }).then(function () { return t.pause(200); });
            },
            check: function (mem) {
                var box = $('#export-binder-rigging');
                return box && box.checked && !mem.mid ? _t('{Header/Footer} is on: a sheet for DEMO WALL, with its header bars drawn above it.') : null;
            },
            after: closeExport
        },
        titleBlock: {
            window: 'export:binder',
            target: '#export-binder-title-block', place: 'left', title: _tk('Border and title block'),
            body: _tk('Off, the drawing takes the whole sheet inside a small margin; on, every sheet wears its border and the title block column.'),
            before: openExport,
            act: function (t) {
                // Two clicks from wherever the preference stands: the checkbox
                // goes over and back, and the note reads where it landed.
                t.mem.start = $('#export-binder-title-block').checked;
                return t.click('#export-binder-title-block').then(function () {
                    t.mem.mid = $('#export-binder-title-block').checked;
                    return t.pause(650);
                }).then(function () {
                    return t.click('#export-binder-title-block');
                }).then(function () { return t.pause(200); });
            },
            check: function (mem) {
                var box = $('#export-binder-title-block');
                if (!box || mem.mid === mem.start || box.checked !== mem.start) return null;
                return box.checked ? _t('{Border and title block} are back on for every sheet; remembered as a preference.')
                    : _t('{Border and title block} are off again: the drawing takes the whole sheet; remembered as a preference.');
            },
            after: closeExport
        },
        // Every export in the File menu (1.5.2, app-menubar.js): Export
        // SVG, Export PDF and Export Resolume XML open the Export dialog
        // with that format picked. Opened and canceled; nothing is saved.
        fileExports: {
            since: '1.5.2',
            target: '[data-menu="file"]', place: 'bottom', title: _tk('Exports in the File menu'),
            avoid: ['#menu-file [data-action="export-svg"]', '#export-cancel'],
            body: _tk('{Export SVG}, {Export PDF} and {Export Resolume XML} sit in the {File} menu with the other exports. Each opens the {Export} dialog with that format picked; {Cancel} closes it.'),
            before: function () { closeExport(); hideMenus(); },
            act: function (t) {
                return t.click('[data-menu="file"]').then(function () {
                    return t.wait(function () { var m = $('#menu-file'); return m && m.style.display === 'block' ? m : null; });
                }).then(function (m) {
                    if (!m) throw new Error('the File menu did not open');
                    return t.spot(m).then(function () { return t.pause(PACE.opened); });
                }).then(function () {
                    return t.click('#menu-file [data-action="export-svg"]');
                }).then(function () {
                    return t.wait(function () { var f = $('#export-format'); return exportOpen() && f && f.value === 'svg'; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the Export dialog did not open on SVG');
                    t.mem.svg = true;
                    return t.spot($('#export-modal .modal-content')).then(function () { return t.pause(PACE.opened); });
                }).then(function () {
                    return t.click('#export-cancel');
                }).then(function () {
                    return t.wait(function () { return !exportOpen(); });
                });
            },
            check: function (mem) {
                return mem.svg && !exportOpen() ? _t('{Export SVG} opened the {Export} dialog with SVG picked; {Cancel} closed it and nothing was saved.') : null;
            },
            after: function () { hideMenus(); closeExport(); }
        },
        // Export OBJ (1.7.0, app-obj-export.js): the File menu opens the
        // Export dialog on OBJ, and its preview lists every file.
        objExport: {
            since: '1.7.0',
            target: '[data-menu="file"]', place: 'bottom', title: _tk('Export a 3D model'),
            avoid: ['#menu-file [data-action="export-obj"]', '#export-preview', '#export-cancel'],
            body: _tk('{Export OBJ} saves each screen as it stands on the {3D} stage, in meters, mapped to its canvas, with the {Pixel Map} PNG beside it. The dialog lists every file it writes.'),
            before: function () { closeExport(); hideMenus(); },
            act: function (t) {
                return t.click('[data-menu="file"]').then(function () {
                    return t.wait(function () { var m = $('#menu-file'); return m && m.style.display === 'block' ? m : null; });
                }).then(function (m) {
                    if (!m) throw new Error('the File menu did not open');
                    return t.click('#menu-file [data-action="export-obj"]');
                }).then(function () {
                    return t.wait(function () {
                        var f = $('#export-format'), p = $('#export-preview');
                        return exportOpen() && f && f.value === 'obj' && p && /\.obj/.test(p.textContent);
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the Export dialog did not open on OBJ');
                    t.mem.files = ($('#export-preview').innerText || '').split(/\s+/).filter(Boolean);
                    return t.spot($('#export-preview')).then(function () { return t.pause(PACE.opened); });
                }).then(function () {
                    return t.click('#export-cancel');
                }).then(function () {
                    return t.wait(function () { return !exportOpen(); });
                });
            },
            check: function (mem) {
                var objs = (mem.files || []).filter(function (f) { return /\.obj$/.test(f); });
                return objs.length && !exportOpen()
                    ? _tn('OBJ would write {files} files, {n} model among them; {Cancel} closed it and nothing was saved.',
                        'OBJ would write {files} files, {n} models among them; {Cancel} closed it and nothing was saved.', objs.length, { files: mem.files.length }) : null;
            },
            after: function () { hideMenus(); closeExport(); }
        },
        // Export PNG of this screen (1.8.0, app-screen-png.js): the item on
        // a screen's right-click menu, pointed at and put away again. A
        // click on it would open the save dialog, so the guide stops short.
        screenPng: {
            since: '1.8.0',
            target: '#main-canvas', place: 'left', title: _tk('A picture of one screen'),
            avoid: ['#context-menu', function () { var w = wall(); return w ? T.cabinetPoint(w, { index: 0 }) : null; }],
            body: _tk('Right-click a screen on any tab and pick {Export PNG of this screen}. The file is that screen alone, as the tab draws it, at the screen&rsquo;s own pixel size.'),
            before: function () { closeExport(); hideMenus(); switchView('pixel-map'); only(wall()); frameWalls(); },
            act: function (t) {
                return t.rightClick(t.cabinetPoint(wall(), { index: 0 })).then(function () {
                    var item = $('#context-menu [data-action="export-screen-png"]');
                    if (!item || item.style.display === 'none') throw new Error('Export PNG of this screen is not on the menu');
                    t.mem.item = item.title;
                    return t.hover(item, { speed: PACE.menuTravel, hover: PACE.opened });
                }).then(function () { hideMenus(); });
            },
            check: function (mem) {
                return mem.item ? _t('The item reads "{tip}" The menu closed and nothing was saved.', { tip: mem.item }) : null;
            },
            after: function () { hideMenus(); }
        },
        // View > Show Paperwork (1.8.0, app-paperwork.js): the binder's
        // pages for the tab that is open, painted as they export, in a
        // panel over the app, where a page drags to another place or comes
        // out of the binder (the show keeps the order). Opened on the Pixel
        // Map tab, whose overview and facts sheets every show has, then
        // closed; the step moves no page, so nothing is saved.
        showPaperwork: {
            since: '1.8.0',
            target: '[data-menu="view"]', place: 'bottom', title: _tk('See all the paperwork'),
            avoid: ['#menu-view [data-action="show-paperwork"]', '#paperwork-close'],
            body: _tk('{View @@ menu} &rsaquo; {Show Paperwork} lays out the binder&rsquo;s pages as they will export. Drag a page to move it or click its X to leave it out, and the show keeps the order.'),
            before: function () { closeExport(); hideMenus(); closePaperworkPanel(); switchView('pixel-map'); },
            act: function (t) {
                return t.click('[data-menu="view"]').then(function () {
                    return t.wait(function () { var m = $('#menu-view'); return m && m.style.display === 'block' ? m : null; });
                }).then(function (m) {
                    if (!m) throw new Error('the View menu did not open');
                    return t.click('#menu-view [data-action="show-paperwork"]');
                }).then(function () {
                    // painted once the count says how many pages
                    return t.wait(function () {
                        var c = $('#paperwork-count');
                        return paperworkOpen() && c && c.textContent && c.dataset.painting !== '1' ? c : null;
                    }, 30000);
                }).then(function (c) {
                    if (!c) throw new Error('the paperwork was not painted');
                    t.mem.count = c.textContent;
                    t.mem.pages = $$('#paperwork-grid figure').length;
                    return t.spot($('#paperwork-modal .paperwork-dialog')).then(function () { return t.pause(PACE.opened); });
                }).then(function () {
                    return t.click('#paperwork-close');
                }).then(function () {
                    return t.wait(function () { return !paperworkOpen(); });
                });
            },
            check: function (mem) {
                if (!mem.count || !mem.pages || paperworkOpen()) return null;
                return _t('{pages}, painted as they export. {Close} put the panel away and nothing was saved.', { pages: mem.count });
            },
            after: function () { hideMenus(); closePaperworkPanel(); }
        },
        // Show Paperwork's Combine (1.8.0, app-binder-combine.js): pages
        // picked with a click and a Ctrl-click (Cmd on a Mac) go on one page,
        // in a Full or a Simple binder, from the right-click menu. Opened on
        // Whole binder, two drawings picked, the menu opened on the second
        // and the hand rested on Combine, then the menu and the panel close:
        // nothing is combined or saved.
        combinePages: {
            since: '1.8.0',
            target: '[data-menu="view"]', place: 'bottom', title: _tk('Put several sheets on one page'),
            avoid: ['#paperwork-ctx', '#paperwork-combine', '#paperwork-close'],
            body: _tk('In {Show Paperwork}, click a page and {key}-click more, then right-click and pick {Combine} to put them on one page, in a {Full} or {Simple} binder. The red {Export Binder} button saves the binder as you see it.'),
            before: function () { closeExport(); hideMenus(); closePaperworkPanel(); switchView('pixel-map'); },
            act: function (t) {
                var painted = function () {
                    var m = $('#paperwork-modal'), c = $('#paperwork-count');
                    return paperworkOpen() && m && m.dataset.busy === '0' && c && c.dataset.painting !== '1' ? c : null;
                };
                var drawings = function () {
                    return $$('#paperwork-grid .paperwork-unit').filter(function (el) {
                        return /^(power|data|rigging|power-wiring|data-wiring):/.test(el.dataset.unit || '');
                    });
                };
                return t.click('[data-menu="view"]').then(function () {
                    return t.wait(function () { var m = $('#menu-view'); return m && m.style.display === 'block' ? m : null; });
                }).then(function (m) {
                    if (!m) throw new Error('the View menu did not open');
                    return t.click('#menu-view [data-action="show-paperwork"]');
                }).then(function () {
                    return t.wait(painted, 30000);
                }).then(function (c) {
                    if (!c) throw new Error('the paperwork was not painted');
                    return t.click('#paperwork-view-all');
                }).then(function () {
                    return t.wait(function () { return painted() && drawings().length >= 2 ? drawings() : null; }, 30000);
                }).then(function (units) {
                    if (!units) throw new Error('the binder has fewer than two drawings to pick');
                    t.mem.pages = [units[0].dataset.unit, units[1].dataset.unit];
                    return t.click(units[0].querySelector('figcaption')).then(function () {
                        return t.click(units[1].querySelector('figcaption'), { init: MOD_INIT });
                    });
                }).then(function () {
                    t.mem.picked = $$('#paperwork-grid .paperwork-picked').length;
                    // the right-click on the second page: its menu (app-paperwork.js _paperworkMenu)
                    var cap = $('#paperwork-grid .paperwork-unit[data-unit="' + CSS.escape(t.mem.pages[1]) + '"] figcaption');
                    return t.hover(cap, { badge: 'Right-click' }).then(function (p) {
                        ripple(p.x, p.y);
                        cap.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: p.x, clientY: p.y }));
                        badge('');
                        return t.wait(function () { return $('#paperwork-ctx [data-pw-act="combine"]'); }, 4000);
                    });
                }).then(function (row) {
                    if (!row) throw new Error('the right-click menu did not open');
                    t.mem.row = row.firstChild ? row.firstChild.textContent : '';
                    t.mem.ready = !row.classList.contains('menu-disabled');
                    return t.hover(row, { hover: PACE.opened });
                }).then(function () {
                    var a = A();
                    if (a && a._paperworkMenuClose) a._paperworkMenuClose();
                    return t.click('#paperwork-close');
                }).then(function () {
                    return t.wait(function () { return !paperworkOpen(); });
                });
            },
            check: function (mem) {
                if (mem.picked !== 2 || !mem.ready || paperworkOpen()) return null;
                return _t('Two pages picked, and the right-click menu offered "{item}". {Close} put the panel away and nothing was combined.', { item: mem.row });
            },
            after: function () { hideMenus(); closePaperworkPanel(); }
        },
        // File > Cable Labels (1.8.0, app-cable-labels.js): the window opens
        // on the show's sheets; a click on a label leaves its cable out, a
        // click under Left out puts it back, and Close leaves the show as it
        // was. The two buttons would open the save dialog, so the guide
        // stops short of them.
        cableLabels: {
            since: '1.8.0',
            target: '[data-menu="file"]', place: 'bottom', title: _tk('Print labels for your cables'),
            avoid: ['#menu-file [data-action="cable-labels"]', '#cable-labels-sheets .cl-sheet', '#cable-labels-out', '#cable-labels-close'],
            body: _tk('{File} &rsaquo; {Cable Labels} puts two stickers for every cable on sheets you can buy, with the show&rsquo;s own names. Click a label to leave its cable out, then save a PDF or a spreadsheet.'),
            before: function () { closeExport(); hideMenus(); closeLabels(); },
            act: function (t) {
                var drawn = function (find) {
                    var m = $('#cable-labels-modal');
                    return labelsOpen() && m.dataset.busy === '0' ? $(find) : null;
                };
                return t.click('[data-menu="file"]').then(function () {
                    return t.wait(function () { var m = $('#menu-file'); return m && m.style.display === 'block' ? m : null; });
                }).then(function (m) {
                    if (!m) throw new Error('the File menu did not open');
                    return t.click('#menu-file [data-action="cable-labels"]');
                }).then(function () {
                    return t.wait(function () { return drawn('#cable-labels-sheets .cl-label'); }, 30000);
                }).then(function (label) {
                    if (!label) throw new Error('the labels were not drawn');
                    t.mem.count = $('#cable-labels-count').textContent;
                    t.mem.cable = label.dataset.cable;
                    return t.spot($('#cable-labels-modal .modal-content')).then(function () { return t.pause(PACE.opened); });
                }).then(function () {
                    // (a label is drawn, not a button: the click is sent to it)
                    return t.hover('#cable-labels-sheets .cl-label');
                }).then(function (p) {
                    press(true); ripple(p.x, p.y);
                    return t.pause(200);
                }).then(function () {
                    press(false);
                    $('#cable-labels-sheets .cl-label').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
                    return t.wait(function () { return drawn('#cable-labels-out .cl-out'); });
                }).then(function (out) {
                    if (!out || out.dataset.cable !== t.mem.cable) throw new Error('the cable was not left out');
                    t.mem.name = out.querySelector('b').textContent;
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.click('#cable-labels-out .cl-out');
                }).then(function () {
                    return t.wait(function () { return !$('#cable-labels-out .cl-out') && drawn('#cable-labels-sheets .cl-label'); });
                }).then(function (back) {
                    if (!back) throw new Error('the cable was not put back');
                    t.mem.back = $('#cable-labels-count').textContent;
                    return t.click('#cable-labels-close');
                }).then(function () {
                    return t.wait(function () { return !labelsOpen(); });
                });
            },
            check: function (mem) {
                if (!mem.name || mem.back !== mem.count || labelsOpen()) return null;
                return _t('{labels}. {cable} was left out and put back; {Close} put the window away and nothing was saved.', { labels: mem.count, cable: mem.name });
            },
            after: function () { hideMenus(); closeLabels(); }
        },
        preferences: {
            // Preferences stays up into the next step, Controls.
            window: 'prefs',
            target: '#btn-preferences', place: 'bottom', title: _tk('Preferences'),
            avoid: ['#btn-preferences', '#preferences-modal .pm-tabstrip'],
            body: _tk('App-wide defaults in ten tabs. The {Binder} tab holds the sheet size, the screen order, the sheets a new show prints and the title block default.'),
            before: function () { closeExport(); },
            act: function (t) {
                // Up already when this step is jumped back to from Controls.
                return (prefsOpen() ? Promise.resolve() : t.click('#btn-preferences')).then(function () {
                    return t.wait(function () { var m = $('#preferences-modal'); return m && m.style.display === 'block' ? m : null; });
                }).then(function (m) {
                    if (!m) throw new Error('Preferences did not open');
                    return t.spot(m.querySelector('.modal-content') || m).then(function () {
                        return t.pause(PACE.opened);
                    }).then(function () {
                        return t.click('#preferences-modal .pm-tabstrip .view-tab[data-key="binder"]', { rest: PACE.acted });
                    });
                });
            },
            check: function () {
                var tab = $('#preferences-modal .pm-tabstrip .view-tab[data-key="binder"]');
                return tab && tab.classList.contains('active') ? _t('The {Binder} tab: a default applies to what you create next.') : null;
            },
            after: function () { closePrefs(); }
        },
        // Preferences > Controls (owner, 2026-11-18): every key by area,
        // the 3D mouse presets, a search box. The guide only finds an
        // action: it runs on the shipped keys and records none.
        controls: {
            since: '1.7.0',
            window: 'prefs',
            target: '#pref-controls-list', place: 'left', title: _tk('Controls'),
            avoid: ['#preferences-modal .pm-tabstrip', '#pref-controls-search', '#pref-controls-list'],
            body: _tk('{Preferences}, {Controls} lists every key by area and the {3D} mouse presets. Click a key and press a new one; the search box finds an action.'),
            before: function () {
                closeExport();
                var a = A();
                if (!prefsOpen()) a.openPreferencesModal();
            },
            act: function (t) {
                return t.click('#preferences-modal .pm-tabstrip .view-tab[data-key="controls"]').then(function () {
                    return t.wait(function () { var l = $('#pref-controls-list'); return l && l.offsetParent ? l : null; });
                }).then(function (l) {
                    if (!l) throw new Error('the Controls tab did not open');
                    return t.type('#pref-controls-search', lrdI18n.names('{Duplicate}').toLowerCase());
                }).then(function () {
                    return t.wait(function () {
                        var row = $('#pref-controls-list .pm-control-row[data-control="duplicate"]');
                        return row && !row.hidden ? row : null;
                    });
                }).then(function (row) {
                    if (!row) throw new Error('the search did not find Duplicate');
                    return t.spot(row).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                var row = $('#pref-controls-list .pm-control-row[data-control="duplicate"]');
                var chip = row && row.querySelector('.pm-key-chip');
                var tab = $('#preferences-modal .pm-tabstrip .view-tab[data-key="controls"]');
                return tab && tab.classList.contains('active') && row && !row.hidden && chip
                    ? _t('{Duplicate} is {keys}. Click it and press another key to change it.', { keys: chip.textContent }) : null;
            },
            after: function () {
                var box = $('#pref-controls-search');
                if (box && box.value) { box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); }
                closePrefs();
            }
        },
        // File > Quit LED Raster Designer (1.7.0, routes_version
        // can_quit_here): on the computer running the app, under the
        // launcher, the File menu ends with it. The step opens the menu and
        // points at it, never clicks it. A page with no Quit (a tablet, or
        // a server started without the launcher) points at the menu's foot
        // and says where Quit is.
        fileQuit: {
            since: '1.7.0',
            target: '[data-menu="file"]', place: 'bottom', title: _tk('Quit the app'),
            avoid: ['#menu-file'],
            body: _tk('{File} &rsaquo; {Quit LED Raster Designer}, at the foot of the {File} menu on the computer running the app, quits it. It asks first, and offers to save unsaved changes.'),
            before: function () { closePrefs(); closeExport(); hideMenus(); },
            act: function (t) {
                return t.click('[data-menu="file"]').then(function () {
                    return t.wait(function () { var m = $('#menu-file'); return m && m.style.display === 'block' ? m : null; });
                }).then(function (m) {
                    if (!m) throw new Error('the File menu did not open');
                    t.mem.quit = !!$('#menu-quit-app');
                    return t.spot($('#menu-quit-app') || m).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function (mem) {
                var m = $('#menu-file');
                if (!m || m.style.display !== 'block') return null;
                return mem.quit ? _t('{Quit LED Raster Designer} ends the {File} menu; it asks before it quits.')
                    : _t('Quit is on the {File} menu only on the computer running the app, so it isn’t on this one.');
            },
            after: function () { hideMenus(); }
        },
        // Mirror a screen by dragging its copy box (owner, 2026-11-01:
        // "Mirroring is driven by the card's existing Copy setting plus
        // dragging, NOT by a Screen Info picker"; 2026-11-04: "breakout is
        // the only way mirror works aka copy"). NovaStar's H_4xfiber in
        // Copy mode: "OPT 3 copies the output on OPT 1, while OPT 4 copies
        // the output on OPT 2". The guide's own MX40 Pro stays as the steps
        // before left it, so an H9 with an H_4xfiber in Copy and four
        // CVT10s, and two matched IMAG screens with IMAG L already on the
        // box on OPT 1, are put in for you; the drag of the box on OPT 3
        // onto IMAG R is made for real.
        mirrorScreen: {
            since: '1.6.0',
            target: function () {
                var a = A();
                var hit = null;
                (a._processorsResolved || []).some(function (p) {
                    return (p.slots || []).some(function (s) {
                        if (s && s.card && s.card.copyTrunks === 'mirror') { hit = s.card; return true; }
                        return false;
                    });
                });
                var copy = hit ? mirrorCopyBox(hit) : null;
                return copy ? '[data-hwdock="box-' + copy + '"]'
                    : (hit ? '[data-hwdock="card-' + hit.id + '"]' : '[data-hwdock^="card-"]');
            },
            place: 'top', title: _tk('Mirror a screen'),
            body: _tk('An H_4xfiber in {Copy} mode sends OPT 1 and 2 out again on OPT 3 and 4, and IMAG L is already on the box on OPT 1. Drag the box on OPT 3 onto IMAG R and IMAG R becomes its copy, with its runs off that box.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('data-flow'); },
            act: function (t) {
                var a = A(), w = wall(), pid = null, cid = null, left = null, right = null;
                var addImag = function (name, dx) {
                    return j('POST', '/api/layer/add', {
                        name: name, columns: 4, rows: 3,
                        cabinet_width: w.cabinet_width, cabinet_height: w.cabinet_height,
                        offset_x: (Number(w.offset_x) || 0) + dx,
                        offset_y: (Number(w.offset_y) || 0) + w.rows * w.cabinet_height + 200
                    }).then(function (layer) {
                        practiceScreen(layer);
                        layer.processorType = 'novastar-armor';
                        a.upsertProjectLayer(layer);
                        a.updateLayers([layer]);
                        return layer;
                    });
                };
                return j('POST', '/api/processors', { deviceId: 'novastar-h9' }).then(function (st) {
                    pid = st.resolved[st.resolved.length - 1].id;
                    return j('PUT', '/api/processors/' + pid + '/slots/0', { deviceId: 'novastar-card-h-4xfiber' });
                }).then(function (st) {
                    var h = st.resolved.find(function (p) { return p.id === pid; });
                    cid = h.slots[0].card.id;
                    return j('PUT', '/api/processors/' + pid + '/cards/' + cid, { mode: 'copy' });
                }).then(function () {
                    return [0, 1, 2, 3].reduce(function (chain) {
                        return chain.then(function () {
                            return j('POST', '/api/processors/' + pid + '/cards/' + cid + '/cvts', { deviceId: 'novastar-cvt10', pair: false });
                        });
                    }, Promise.resolve());
                }).then(function () {
                    return addImag('IMAG L', 0);
                }).then(function (l) {
                    left = l;
                    return addImag('IMAG R', 4 * w.cabinet_width + 200);
                }).then(function (r) {
                    right = r;
                    t.mem.left = left.id; t.mem.right = right.id; t.mem.card = cid;
                    return a.refreshProcessors();
                }).then(function () {
                    return a._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
                        { layerId: String(left.id), cardId: cid }, null, 'Place Ports');
                }).then(function () {
                    // A request that never got an answer resolves all the
                    // same, and the drag then read as a refusal of the
                    // gesture ("Put a screen on CVT10-S A first"). The
                    // setup not taking is said as what it is.
                    return t.wait(function () {
                        var scr = ((a._assignment && a._assignment.screens) || []).find(function (s) { return s.layerId === String(left.id); });
                        return scr && scr.ports.some(function (p) { return p.cardId === cid; });
                    });
                }).then(function (placed) {
                    if (!placed) throw new Error('IMAG L did not go on the box');
                    frameLayers([a.project.layers.find(function (l) { return l.id === t.mem.left; }),
                                 a.project.layers.find(function (l) { return l.id === t.mem.right; })]);
                    a.saveState('Add Layer');
                    return t.wait(function () {
                        var found = a._dockFindCard ? a._dockFindCard(cid) : null;
                        var copy = found ? mirrorCopyBox(found.card) : null;
                        return copy ? $('[data-hwdock="box-' + copy + '"] .hw-dock-grip') : null;
                    });
                }).then(function (grip) {
                    if (!grip) throw new Error('the copy box on OPT 3 is not in the tray');
                    var copy = mirrorCopyBox(a._dockFindCard(cid).card);
                    t.mem.box = copy;
                    var r = a.project.layers.find(function (l) { return l.id === t.mem.right; });
                    return t.drag('[data-hwdock="box-' + copy + '"] .hw-dock-grip', t.cabinetPoint(r, { index: lastCabinet(r) }));
                }).then(function () {
                    return t.wait(function () {
                        var scr = ((a._assignment && a._assignment.screens) || []).find(function (s) { return s.layerId === String(t.mem.right); });
                        return scr && scr.ports.length && scr.ports.every(function (p) { return p.source === 'mirror'; }) ? scr : null;
                    });
                });
            },
            check: function (mem) {
                var a = A();
                var r = (a.project.layers || []).find(function (l) { return l.id === mem.right; });
                if (!r || String(r.dataMirrorOf) !== String(mem.left)) return null;
                var scr = ((a._assignment && a._assignment.screens) || []).find(function (s) { return s.layerId === String(mem.right); });
                if (!scr || !scr.ports.length || !scr.ports.every(function (p) { return p.source === 'mirror'; })) return null;
                var found = a._dockFindCard ? a._dockFindCard(mem.card) : null;
                var box = found ? (found.card.cvts || []).find(function (b) {
                    return (b.ports || []).some(function (p) { return p.number === scr.ports[0].port; });
                }) : null;
                if (!box || box.id !== mem.box) return null;
                return _tn('IMAG R mirrors IMAG L: its {n} port comes off {box}.', 'IMAG R mirrors IMAG L: its {n} ports come off {box}.', scr.ports.length,
                    { box: _t('{box} on {output}', { box: box.displayTitle, output: box.trunkTitle }) });
            },
            after: function () { closePopover(); }
        },
        // Where a port plugs in (1.6.0, app-mirror-screens.js
        // _buildCardPlugRows): on an MX40 Pro each port an OPT also carries
        // plugs in at the unit's own RJ45 or at the box, never both. The
        // CVT10 on OPT 1 is plain RJ45 and the MX40 Pro's own outputs are
        // etherCON, so a port's run is named by where it plugs in: Cat6 at
        // the box, etherCON at the unit (the pull sheet's word for it).
        portPlug: {
            since: '1.6.0',
            target: function () { var c = card(); return c ? '[data-hwpop="card-' + c.id + '"]' : '#hardware-dock-body .hw-dock-gear'; },
            place: 'top', title: _tk('RJ45 or the box'),
            avoid: [function () { var c = card(), b = box(); return c && b ? '[data-lrd-field="processor-card-plug-' + c.id + '-' + b.id + '"]' : null; }],
            body: _tk('A port an OPT carries plugs in at one place, the MX40 Pro&rsquo;s own RJ45 or the box. Pick it in the &#9881; and its cable is named for that connector: Cat6 at the CVT10, etherCON at the MX40 Pro.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('data-flow'); },
            act: function (t) {
                var a = A(), c = card(), b = box();
                if (!c || !b) throw new Error('there is no breakout box on the processor');
                var seg = '[data-lrd-field="processor-card-plug-' + c.id + '-' + b.id + '"] [data-level="card"]';
                // The first of the box's ports with no length typed and no
                // snake, at the box or on the unit's own record (the loose
                // port's 50 ft run sits there), its cable's word read
                // before the move ("Cat6").
                var own = owner();
                var kept = (own && own.rec && own.rec.portCables) || {};
                var socket = null;
                var nums = b.portNumbers || [];
                for (var i = 0; i < nums.length && !socket; i++) {
                    var n = nums[i];
                    if (!a.dataPortCable(c.id, n) && !kept[String(n)]) socket = n;
                }
                if (!socket) throw new Error('every port on ' + (b.displayTitle || 'the box') + ' has a cable');
                t.mem.socket = socket;
                t.mem.box = b.displayTitle || 'the box';
                t.mem.before = runWord(c.id, socket);
                return t.click('[data-hwpop="card-' + c.id + '"]').then(function () {
                    return t.wait(function () { return popover() && $(seg); });
                }).then(function (el) {
                    if (!el) throw new Error('the card has no RJ45 or box choice for ' + t.mem.box);
                    return t.spot(popover());
                }).then(function () {
                    return t.click(seg, { hover: 400, rest: 1200 });
                }).then(function () {
                    return t.wait(function () {
                        var q = card();
                        var port = q && (q.ports || []).find(function (p) { return p.number === socket; });
                        return port && port.plug === 'card';
                    });
                });
            },
            check: function (mem) {
                var c = card();
                var port = c && (c.ports || []).find(function (p) { return p.number === mem.socket; });
                var now = c ? runWord(c.id, mem.socket) : '';
                if (!port || port.plug !== 'card' || !/etherCON/.test(now) || !/Cat6/.test(mem.before || '')) return null;
                return _t('Port {n} plugs in at the MX40 Pro now, so its cable is etherCON instead of Cat6.', { n: mem.socket });
            },
            after: function () { closePopover(); }
        },
        // Z flow patterns for power (the owner's ruling, 2026-11-01): the
        // picker's bottom row, where every row starts again from the same
        // side. The step adds WIDE WALL under the other screens, 24 x 4 of
        // the wall's cabinets at 60 W on 208V / 20A, on no distro: a circuit
        // carries 4,160 W, so two rows (2,880 W) share one, and with Top-left Z the
        // second row starts at the left again instead of running back.
        powerZPattern: {
            since: '1.6.0',
            target: '.power-flow-pattern-btn[data-pattern="tl-h-z"]', place: 'right', title: _tk('Z patterns for power'),
            avoid: ['.power-flow-pattern-btn[data-pattern="tl-h-z"]'],
            body: _tk('The bottom row of {Flow Pattern} holds the Z patterns. Each row starts again from the same side as the first instead of running back, with a diagonal return between rows.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('power'); },
            act: function (t) {
                var a = A();
                // low on the canvas: the practice walls after it stand
                // between it and the demo wall
                var spot = canvasSpot(24 * 200, 4 * 200, true);
                var find = function () {
                    return (a.project.layers || []).find(function (x) { return x.id === t.mem.layer; }) || null;
                };
                return j('POST', '/api/layer/add', {
                    name: 'WIDE WALL', columns: 24, rows: 4,
                    cabinet_width: 200, cabinet_height: 200,
                    offset_x: spot.x, offset_y: spot.y
                }).then(function (layer) {
                    practiceScreen(layer);
                    a.setScreenVoltage(layer, 208);
                    layer.powerAmperage = 20;
                    layer.powerAmperageCustom = 20;
                    layer.panelWatts = 60;
                    layer.powerMaximize = false;
                    layer.powerOrganized = true;
                    layer.powerFlowPattern = 'tl-h';
                    a.upsertProjectLayer(layer);
                    a.updateLayers([layer]);
                    t.mem.layer = layer.id;
                    var l = find();
                    a.selectLayer(l);
                    frameLayers([l]);
                    a.saveState('Add Layer');
                    return t.click('.power-flow-pattern-btn[data-pattern="tl-h-z"]');
                }).then(function () {
                    return t.wait(function () { var l = find(); return l && l.powerFlowPattern === 'tl-h-z'; });
                });
            },
            check: function (mem) {
                var l = (A().project.layers || []).find(function (x) { return x.id === mem.layer; });
                if (!l || l.powerFlowPattern !== 'tl-h-z') return null;
                var c = (A().calculatePowerAssignments(l).circuits || [])[0] || [];
                var next = c[l.columns];
                if (!next || next.row !== 1 || next.col !== 0) return null;
                return _t('Circuit 1 runs row 1 left to right, then row 2 starts again at the left.');
            }
        },
        // Circuit order (powerNumberOrder): shown only where Organized
        // cuts a row too long for one circuit. WIDE WALL goes to 200 W a
        // cabinet, so a row (4,800 W) is over a circuit (4,160 W, the full
        // 20 A on no distro) and is cut into circuits of 20 and 4; Down
        // numbers them down the stacks.
        circuitNumbers: {
            since: '1.6.0',
            target: '#power-number-order-row', place: 'right', title: _tk('Circuit order'),
            avoid: ['#power-number-down'],
            body: _tk('A row too long for one circuit is cut into circuits of whole panels. {Across first} numbers them along each row; {Down first} numbers down one section, so circuit 2 sits under circuit 1, then starts the next section.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('power'); },
            act: function (t) {
                var a = A();
                var l = (a.project.layers || []).find(function (x) { return x.name === 'WIDE WALL'; });
                if (!l) throw new Error('WIDE WALL is missing');
                t.mem.layer = l.id;
                a.selectLayer(l);
                frameLayers([l]);  // a Go to lands framed on the demo wall
                l.panelWatts = 200;
                a.updateLayers([l]);
                a.saveState('Change Panel Watts');
                a.loadLayerToInputs();
                a.updatePowerCapacityDisplay();
                return t.wait(function () {
                    var row = $('#power-number-order-row');
                    return row && row.style.display !== 'none' ? row : null;
                }).then(function (row) {
                    if (!row) throw new Error('Circuit order is not shown for WIDE WALL');
                    return t.click('#power-number-down');
                }).then(function () {
                    return t.wait(function () {
                        var x = (a.project.layers || []).find(function (y) { return y.id === t.mem.layer; });
                        return x && x.powerNumberOrder === 'down';
                    });
                });
            },
            check: function (mem) {
                var l = (A().project.layers || []).find(function (x) { return x.id === mem.layer; });
                if (!l || l.powerNumberOrder !== 'down') return null;
                var c = A().calculatePowerAssignments(l).circuits || [];
                if (!c[1] || !c[1][0] || c[1][0].row !== 1) return null;
                return _t('Circuit 2 now starts row 2 of WIDE WALL, under circuit 1.');
            }
        },
        // One screen fed from two kinds of power source (1.7.0,
        // app-power-sources.js; the owner, 2026-11-11). TWO SOURCES is a
        // 208V TRUE1 wall of 12 x 6 cabinets at 400 W: on VX's standard
        // breakers its circuit is 208 V x 20 A x 80% = 3,328 W, 8
        // cabinets, so 9 circuits. VX's
        // Socapex 208 takes circuits 1-6; the L21-30 Edison output dragged
        // on takes over at circuit 7, and circuits 7 on are laid again at
        // the Edison box's circuit, 120 V x 15 A x 80% = 1,440 W, 3
        // cabinets each. Circuits 1-6 stay as they were.
        mixedSources: {
            since: '1.7.0',
            target: function () { var d = mixedDistro(); return d ? '[data-hwdock="plug-' + d.id + '-l2130e"]' : '#hardware-dock-body'; },
            place: 'top', title: _tk('Two kinds of power on one screen'),
            avoid: [function () { var d = mixedDistro(); return d ? '[data-hwdock="plug-' + d.id + '-l2130e"]' : null; }],
            body: _tk('Drag the L21-30 Edison output onto TWO SOURCES, a 208V TRUE1 wall on a Socapex: the circuits from there on ride the box at 120V, laid again at 12 A each, and the ones before stay put.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('power'); },
            act: function (t) {
                var a = A();
                var spot = canvasSpot(12 * 200, 6 * 200);
                var find = function () {
                    return (a.project.layers || []).find(function (x) { return x.id === t.mem.layer; }) || null;
                };
                return j('POST', '/api/layer/add', {
                    name: 'TWO SOURCES', columns: 12, rows: 6,
                    cabinet_width: 200, cabinet_height: 200,
                    offset_x: spot.x, offset_y: spot.y
                }).then(function (layer) {
                    practiceScreen(layer);
                    a.setScreenVoltage(layer, 208);
                    layer.powerAmperage = 20;
                    layer.powerAmperageCustom = 20;
                    layer.panelWatts = 400;
                    layer.powerBreakoutType = 'soca-true1';
                    a.normalizePowerBreakout(layer);
                    layer.powerMaximize = false;
                    layer.powerOrganized = false;
                    layer.powerFlowPattern = 'tl-h';
                    a.upsertProjectLayer(layer);
                    a.updateLayers([layer]);
                    t.mem.layer = layer.id;
                    var l = find();
                    a.selectLayer(l);
                    frameLayers([l]);
                    var d = a.addDistro({ name: 'VX', system: '120/208', ratingA: 400 });
                    t.mem.distro = d.id;
                    // it offers a Socapex 208 and the L21-30 Edison box
                    d.outputs = ['soca208', 'l2130e'];
                    a._persistDistros();
                    a.renderHardwareDock();
                    // its Socapex 208 on circuits 1-6, as the earlier steps drag one
                    // (VX's standard breakers lay the wall out again at
                    // 80%, the plug this step makes: no question asked)
                    a._plug80Again(function () {
                        a._dockDropPlug({ type: 'plug', distroId: d.id, output: 'soca208', title: _tk('VX · Multi 208') },
                                        { kind: 'screen', layerId: l.id });
                    });
                    return t.wait(function () { return $('[data-hwdock="plug-' + d.id + '-l2130e"]'); });
                }).then(function () {
                    var chip = '[data-hwdock="plug-' + t.mem.distro + '-l2130e"]';
                    return t.drag(chip, t.cabinetPoint(find(), { circuit: 7, mid: true }));
                }).then(function () {
                    return t.wait(function () {
                        var l = find();
                        return l && Array.isArray(l.powerSources) && l.powerSources.length;
                    }, 8000);
                });
            },
            check: function (mem) {
                var a = A();
                var l = (a.project.layers || []).find(function (x) { return x.id === mem.layer; });
                var src = l && l.powerSources && l.powerSources[0];
                if (!src || src.from !== 7) return null;
                var c = a.screenCircuits(l);
                if (!c[6] || c[6].panels.length !== 3 || c[0].panels.length !== 8) return null;
                return _t('Circuits 7 on ride the L21-30 Edison box at 120V, 3 panels each; circuits 1 to 6 keep 8 on the Socapex.');
            }
        },
        // A gap, and closing it (1.7.0, app-power-sources.js; the owner,
        // 2026-11-12). TWO SOURCES from the step before: the Socapex 208
        // on circuits 1-6 (8 cabinets each), the L21-30 Edison box on 7-12
        // and 13-14 (3 each). Unseen, VX's Socapex is dropped once more and
        // takes over at circuit 13 (the 6 cabinets left, one circuit), and
        // the box is unplugged: its circuits 7-12 stay where they were, a
        // gap with fed circuits after it. Reset lays the gap alone again
        // with the screen's own setting, its 18 cabinets at 8, circuits 7-9
        // (8, 8, 2), and the Socapex circuit after it keeps its 6 as 10.
        resetHole: {
            since: '1.7.0',
            target: '#main-canvas', place: 'top', title: _tk('Closing a gap'),
            body: _tk('Unplug one kind of power in the middle of a screen and its circuits stay put, so nothing after them moves. Right-click the gap and pick {Reset these circuits} to close it; one undo puts it back.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('power'); },
            act: function (t) {
                var a = A(), d = mixedDistro();
                var find = function () {
                    return (a.project.layers || []).find(function (x) { return x.name === 'TWO SOURCES'; }) || null;
                };
                var l = find();
                if (!l || !d) throw new Error('TWO SOURCES and VX are missing');
                t.mem.layer = l.id;
                a._plug80Again(function () {
                    a._dockDropPlug({ type: 'plug', distroId: d.id, output: 'soca208', title: _tk('VX · Multi 208') },
                                    { kind: 'screen', layerId: l.id });
                });
                return t.wait(function () {
                    var q = find();
                    return q && (q.powerSources || []).length >= 2;
                }).then(function (ok) {
                    if (!ok) throw new Error('the Socapex did not take the last circuits');
                    var q = find();
                    a._circuitTailCache = null;
                    var num = a.screenCircuits(q)[6].num;
                    var box = Array.from(a._powerNaming(q).socas.values()).find(function (r) {
                        return r.circuits.indexOf(num) >= 0;
                    });
                    if (!box) throw new Error('no multi holds circuit 7');
                    a.setSocaDistro(q, box.index, null);
                    return t.wait(function () { var x = find(); return x && a.powerSourceHoles(x).length ? x : null; });
                }).then(function (q) {
                    if (!q) throw new Error('unplugging the box left no gap');
                    frameLayers([q]);
                    return t.rightClick(t.cabinetPoint(q, { circuit: 8, mid: true }));
                }).then(function () {
                    return t.pickMenu('hw-reset-hole');
                }).then(function () {
                    return t.wait(function () { var x = find(); return x && !a.powerSourceHoles(x).length; });
                });
            },
            check: function (mem) {
                var a = A();
                var l = (a.project.layers || []).find(function (x) { return x.id === mem.layer; });
                if (!l || a.powerSourceHoles(l).length) return null;
                a._circuitTailCache = null;
                var c = a.screenCircuits(l);
                if (!c[6] || c[6].panels.length !== 8) return null;
                return _t("The gap is closed: its circuits are laid again with TWO SOURCES' own setting, 8 panels a circuit, and the circuit after it stays on its Socapex.");
            }
        },
        // An Edison breakout's outlet follows the Amperage (1.7.0; the
        // owner, 2026-11-12: "if I choose 20 amps, then it should be 5-20.
        // If I choose 15, it should be 5-15"). EDISON WALL is a 120V wall
        // on Multi to Edison at 15 A: a 5-15, 12 A. 20 A makes it a 5-20,
        // 16 A, and the line beside the Amperage says so.
        edisonOutlet: {
            since: '1.7.0',
            target: '#power-amperage-select', place: 'right', title: _tk('Edison outlets'),
            avoid: ['#power-amperage-select', '#power-amperage-usable'],
            body: _tk('On an Edison breakout the {Amperage} picks the outlet: 15 A is a 5-15 that carries 12 A, 20 A is a 5-20 that carries 16 A. The outlet shows beside the {Amperage}, on the circuit cables, the pull sheet and the binder.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('power'); },
            act: function (t) {
                var a = A();
                var find = function () {
                    return (a.project.layers || []).find(function (x) { return x.id === t.mem.layer; }) || null;
                };
                return practiceWall('EDISON WALL', 6, 3, 200, function (layer) {
                    a.setScreenVoltage(layer, 120);
                    layer.powerAmperage = 15;
                    layer.powerAmperageCustom = 15;
                    layer.panelWatts = 200;
                    layer.powerBreakoutType = 'soca-edison';
                    a.normalizePowerBreakout(layer);
                }).then(function (l) {
                    t.mem.layer = l.id;
                    return t.wait(function () { return usableOutlet('5-15'); });
                }).then(function (ok) {
                    if (!ok) throw new Error('EDISON WALL does not read 5-15');
                    return t.select('#power-amperage-select', '20');
                }).then(function () {
                    return t.wait(function () {
                        var l = find();
                        return l && Number(l.powerAmperage) === 20 && usableOutlet('5-20');
                    });
                });
            },
            check: function (mem) {
                var l = (A().project.layers || []).find(function (x) { return x.id === mem.layer; });
                var text = usableText();
                if (!l || Number(l.powerAmperage) !== 20 || !usableOutlet('5-20')) return null;
                return _t("EDISON WALL's outlet is a 5-20 now: {outlet}.", { outlet: text });
            }
        },
        // The Amperage holds on a distro (the owner, 2026-12-27).
        // PLUGGED WALL is 6 x 4 cabinets of 400 W on 208V TRUE1 at 15 A.
        // Dragged onto a free Socapex of the distro (20 A breakers, 16 A
        // usable) it keeps the circuits it had, and the line under the
        // Amperage names the output and says what holds them. Its cabinets are 128 px: at 200 it is too tall for the
        // room between the demo wall and WIDE WALL.
        pluggedBreaker: {
            since: '1.7.0',
            target: function () { var n = pluggedOut; var d = distro(); return d && n ? '[data-hwdock="slot-' + d.id + '-' + n + '"]' : '#hardware-dock-body'; },
            place: 'top', title: _tk('Plugged in'),
            avoid: [function () { var n = pluggedOut; var d = distro(); return d && n ? '[data-hwdock="slot-' + d.id + '-' + n + '"]' : null; }],
            body: _tk('Plug a screen into a distro and its circuits stay at the {Amperage} you set, or lower on a smaller breaker. The line under the {Amperage} names the output and what holds them.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('power'); pluggedOut = freeSoca(false); },
            act: function (t) {
                var a = A(), d = distro();
                var n = pluggedOut;
                if (!d || !n) throw new Error('the distro has no free Socapex output');
                t.mem.output = n;
                var find = function () {
                    return (a.project.layers || []).find(function (x) { return x.id === t.mem.layer; }) || null;
                };
                return practiceWall('PLUGGED WALL', 6, 4, 128, function (layer) {
                    a.setScreenVoltage(layer, 208);
                    layer.powerAmperage = 15;
                    layer.powerAmperageCustom = 15;
                    layer.panelWatts = 400;
                    layer.powerBreakoutType = 'soca-true1';
                    a.normalizePowerBreakout(layer);
                }).then(function (l) {
                    t.mem.layer = l.id;
                    a._circuitTailCache = null;
                    t.mem.circuits = a.screenCircuits(l).length;
                    return t.drag('[data-hwdock="slot-' + d.id + '-' + n + '"]', t.cabinetPoint(l, { circuit: 0, mid: true }));
                }).then(function () {
                    return t.wait(function () {
                        var l = find(), m = (l && l.powerSocaDistro) || {};
                        return Object.keys(m).some(function (k) { return m[k] === d.id; }) && sourceLine() ? true : null;
                    }, 8000);
                }).then(function (ok) {
                    if (!ok) throw new Error('PLUGGED WALL did not take the multi');
                    return t.spot('#power-amperage-source').then(function () { return t.pause(PACE.acted); });
                });
            },
            check: function (mem) {
                var a = A();
                var l = (a.project.layers || []).find(function (x) { return x.id === mem.layer; });
                if (!l) return null;
                a._circuitTailCache = null;
                var c = a.screenCircuits(l);
                var line = sourceLine();
                if (c.length !== mem.circuits || !/15 A Amperage/.test(inEnglish(line))) return null;
                return _t('PLUGGED WALL keeps its {n} circuits at 15 A on 20 A breakers.', { n: c.length });
            }
        },
        // The Soca two-fer (1.7.0, app-soca-twofer.js; the owner,
        // 2026-11-12): right-click a free Socapex output of the distro,
        // Add Soca two-fer, and it shows as one pair of legs A and B.
        socaTwofer: {
            since: '1.7.0',
            target: function () { var n = twoferOut; var d = distro(); return d && n ? '[data-hwdock="slot-' + d.id + '-' + n + '"]' : '#hardware-dock-body'; },
            place: 'top', title: _tk('Soca two-fer'),
            avoid: [function () { var n = twoferOut; var d = distro(); return d && n ? '[data-hwdock="slot-' + d.id + '-' + n + '"]' : null; }],
            body: _tk('Split an output with a {Soca two-fer}: right-click a Socapex output in the {Power} tray and pick {Add Soca two-fer}. The output becomes a pair, leg A and leg B, each with six circuits of its own.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('power'); twoferOut = freeSoca(true); },
            act: function (t) {
                var a = A(), d = distro();
                var n = twoferOut;
                if (!d || !n) throw new Error('the distro has no free Socapex output');
                t.mem.output = n;
                return t.rightClick('[data-hwdock="slot-' + d.id + '-' + n + '"]').then(function () {
                    return t.pickMenu('hw-twofer');
                }).then(function () {
                    return t.wait(function () {
                        var q = distro();
                        return q && a.twoferOf(q, n) && $('[data-lrd-twofer="' + q.id + '-' + n + '"]');
                    });
                }).then(function (strip) {
                    if (!strip) throw new Error('the two-fer did not take');
                    return t.spot(strip).then(function () { return t.pause(PACE.acted); });
                });
            },
            check: function (mem) {
                var a = A(), d = distro();
                var tw = d && a.twoferOf(d, mem.output);
                if (!tw || !$('[data-lrd-twofer="' + d.id + '-' + mem.output + '"]')) return null;
                return _t('{pair} is a {Soca two-fer}: {one} and {two}, six circuits each.',
                    { pair: a.twoferName(d, mem.output), one: a.distroBoxName(d, tw.a), two: a.distroBoxName(d, tw.b) });
            }
        },
        // A leg of the two-fer onto a screen of its own: TWO-FER WALL, 6 x
        // 2 cabinets of 400 W on 208V TRUE1 at 20 A, 8 a circuit, so 2
        // circuits on leg B.
        socaTwoferLeg: {
            since: '1.7.0',
            target: function () { var d = distro(), n = twoferOutput(); return d && n ? '[data-hwdock="slot-' + d.id + '-' + A().twoferLegBNumber(n) + '"]' : '#hardware-dock-body'; },
            place: 'top', title: _tk('Drag a two-fer leg'),
            avoid: [function () { var d = distro(), n = twoferOutput(); return d && n ? '[data-hwdock="slot-' + d.id + '-' + A().twoferLegBNumber(n) + '"]' : null; }],
            body: _tk('Drag each leg onto a screen like any multi. Circuit 1 of both legs shares breaker 1, so the two together stay within 80% of it; past that, both read {OVER}.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('power'); },
            act: function (t) {
                var a = A(), d = distro(), n = twoferOutput();
                if (!d || !n) throw new Error('the distro has no two-fer');
                var leg = a.twoferLegBNumber(n);
                t.mem.leg = leg;
                return practiceWall('TWO-FER WALL', 6, 2, 200, function (layer) {
                    a.setScreenVoltage(layer, 208);
                    layer.powerAmperage = 20;
                    layer.powerAmperageCustom = 20;
                    layer.panelWatts = 400;
                    layer.powerBreakoutType = 'soca-true1';
                    a.normalizePowerBreakout(layer);
                }).then(function (l) {
                    t.mem.layer = l.id;
                    return t.drag('[data-hwdock="slot-' + d.id + '-' + leg + '"]', t.cabinetPoint(l, { circuit: 1, mid: true }));
                }).then(function () {
                    return t.wait(function () { return legHeld(leg) > 0; }, 8000);
                });
            },
            check: function (mem) {
                var a = A(), d = distro();
                if (!d || !mem.leg || !legHeld(mem.leg)) return null;
                return _t("TWO-FER WALL is on {leg}: its circuits share {pair}'s breakers with leg A.",
                    { leg: a.distroBoxName(d, mem.leg), pair: a.twoferName(d, a.twoferOutputOf(mem.leg)) });
            }
        },
        // The two-fer's home run, typed on the pair's header.
        socaTwoferHomeRun: {
            since: '1.7.0',
            target: function () { var d = distro(), n = twoferOutput(); return d && n ? '[data-lrd-field="twofer-home-run-' + d.id + '-' + n + '"]' : '#hardware-dock-body'; },
            place: 'top', title: _tk('The two-fer&rsquo;s lengths'),
            avoid: [function () { var d = distro(), n = twoferOutput(); return d && n ? '[data-lrd-field="twofer-home-run-' + d.id + '-' + n + '"]' : null; }],
            body: _tk('Type the home run to the splitter on the pair&rsquo;s header, and each leg&rsquo;s own length on its row. Right-click the pair to remove it.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('power'); },
            act: function (t) {
                var a = A(), d = distro(), n = twoferOutput();
                if (!d || !n) throw new Error('the distro has no two-fer');
                t.mem.output = n;
                t.mem.value = a.cableUnit && a.cableUnit() === 'm' ? '30' : '100';
                return t.type('[data-lrd-field="twofer-home-run-' + d.id + '-' + n + '"]', t.mem.value, { enter: true }).then(function () {
                    return t.wait(function () {
                        var tw = a.twoferOf(distro(), n);
                        return tw && String(tw.rec.homeRun) === t.mem.value;
                    });
                });
            },
            check: function (mem) {
                var a = A(), d = distro();
                var tw = d && a.twoferOf(d, mem.output);
                if (!tw || String(tw.rec.homeRun) !== mem.value) return null;
                return _t("{pair}'s home run to the splitter is {length}.",
                    { pair: a.twoferName(d, mem.output), length: mem.value + (mem.value === '30' ? ' m' : ' ft') });
            }
        },
        // Powering a breakout box (1.7.0, app-box-power.js; the owner,
        // 2026-11-18): right-click a circuit's first panel on the Power tab
        // and pick a box from the submenu. A practice SX40 brings its four
        // XDs, so the next step has boxes to daisy chain.
        boxPower: {
            since: '1.7.0',
            target: '#main-canvas', place: 'top', title: _tk('Power a breakout box'),
            body: _tk('Right-click a circuit&rsquo;s first or last panel, or a free circuit in the {Power} tray, and pick the box. At a circuit&rsquo;s start it is fed from a TRUE1 2fer, as its pill says, and the pull sheet lists that 2fer.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('power'); },
            act: function (t) {
                var a = A(), w = wall();
                if (!w) throw new Error('DEMO WALL is missing');
                t.mem.layer = w.id;
                return j('POST', '/api/processors', { deviceId: 'brompton-sx40' }).then(function (st) {
                    var p = st.resolved[st.resolved.length - 1];
                    t.mem.boxes = p.slots[0].card.cvts.map(function (b) { return b.id; });
                    return a.refreshProcessors();
                }).then(function () {
                    a.saveState('Add Processor');
                    frameLayers([w]);
                    return t.rightClick(t.cabinetPoint(w, { circuit: 0 }));
                }).then(function () {
                    return pickBoxPowerEntry(t, t.mem.boxes[0]);
                }).then(function () {
                    return t.wait(function () { return a.boxPowerOf(t.mem.boxes[0]); });
                }).then(function (ok) {
                    if (!ok) throw new Error('the box did not take its power');
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                var a = A();
                var e = mem.boxes && a.boxPowerOf(mem.boxes[0]);
                if (!e || e.at.kind !== 'start') return null;
                // a box at the start rides its own 2fer at the head of the
                // circuit: the pill's "on a TRUE1 2fer" (app-box-power.js
                // boxPowerStartWiring). The pull sheet lists that 2fer once
                // the box's processor feeds a screen; the practice SX40
                // here feeds none, so its rows stay off the pull sheet.
                var p = a._boxPowerPlacementOf(mem.boxes[0]);
                var w = p && a.boxPowerStartWiring(p);
                if (!w) return null;
                return _t('{box} is powered from {place}, {how}.', { box: a.boxPowerTitle(e.box), place: a.boxPowerWhereText(e), how: w.tag });
            },
            after: function () { $$('#context-menu .hw-bp-slot .menu-submenu').forEach(function (s) { s.style.display = ''; }); }
        },
        // The daisy chain: right-click the powered XD's pill, Daisy chain to.
        boxChain: {
            since: '1.7.0',
            target: '#main-canvas', place: 'top', title: _tk('Daisy chain boxes'),
            body: _tk('An XD or XD-T passes power on through its TRUE1 thru: right-click the powered box and pick {Daisy chain to}. Past 5 boxes in a chain, or past 2 A through an XD\'s thru, reads in gold.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('power'); },
            act: function (t) {
                var a = A();
                var ids = (a.boxPowerBoxes() || []).filter(function (b) { return b.box.deviceId === 'brompton-xd'; })
                    .map(function (b) { return b.box.id; });
                var head = ids.find(function (id) { return a.boxPowerOf(id) && !a.boxPowerChild(id); });
                var next = ids.find(function (id) { return !a.boxPowerOf(id); });
                if (!head || !next) throw new Error('no powered XD and free XD to chain');
                t.mem.head = head; t.mem.next = next;
                var point = function () {
                    var r = R();
                    r.render();
                    var h = (r._boxPowerHits || []).find(function (x) { return x.boxId === head; });
                    if (!h) return null;
                    var p = h.inv.inverse().transformPoint(new DOMPoint(h.x + h.w / 2, h.y + h.h / 2));
                    var rect = r.canvas.getBoundingClientRect();
                    return { x: rect.left + p.x * rect.width / r.canvas.width,
                             y: rect.top + p.y * rect.height / r.canvas.height };
                };
                var pt = point();
                if (!pt) throw new Error('the powered box is not drawn');
                return t.rightClick(pt).then(function () {
                    return pickBoxPowerEntry(t, next);
                }).then(function () {
                    return t.wait(function () { var e = a.boxPowerOf(next); return e && e.at.kind === 'chain'; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the chain did not take');
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                var a = A();
                var e = mem.next && a.boxPowerOf(mem.next);
                if (!e || e.at.kind !== 'chain' || e.at.from !== mem.head) return null;
                var up = a.boxPowerOf(mem.head);
                return _t('{box} is daisy chained from {other} on a TRUE1 jumper.', { box: a.boxPowerTitle(e.box), other: a.boxPowerTitle(up.box) });
            },
            after: function () { $$('#context-menu .hw-bp-slot .menu-submenu').forEach(function (s) { s.style.display = ''; }); }
        },
        // Redraw several circuits as one (1.7.0, app-merge-circuits.js; the
        // owner, 2026-11-12: "Redraw should work just like data"). CUT
        // COLUMNS is 4 x 5 cabinets of 128 px (at the wall's 200 it is too
        // tall for the room under it) at 900 W on 208V / 20A, cabled down
        // the columns, Organized, numbered Across: a column (4,500 W) is
        // past one circuit (4,160 W, the full 20 A on no distro), so each is
        // cut into its top four cabinets and a one-cabinet leftover,
        // circuits 1-4 the tops and 5-8 the leftovers. An Alt+drag along the bottom row
        // picks 5-7, the menu redraws them as one, and three clicks draw
        // it: 8 circuits become 6.
        redrawCircuits: {
            since: '1.7.0',
            target: '#main-canvas', place: 'top', title: _tk('Redraw several circuits as one'),
            body: _tk('{alt}+drag across circuits, or Shift+click them, to pick them. Right-click and pick Redraw circuits as one, then click the cabinets in order: the new circuit keeps the first number and the circuits after it close up.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('power'); },
            act: function (t) {
                var a = A();
                var spot = canvasSpot(4 * 128, 5 * 128);
                var find = function () {
                    return (a.project.layers || []).find(function (x) { return x.id === t.mem.layer; }) || null;
                };
                var at = function (row, col) {
                    var l = find();
                    var i = l.panels.findIndex(function (p) { return p.row === row && p.col === col; });
                    return t.cabinetPoint(l, { index: i });
                };
                return j('POST', '/api/layer/add', {
                    name: 'CUT COLUMNS', columns: 4, rows: 5,
                    cabinet_width: 128, cabinet_height: 128,
                    offset_x: spot.x, offset_y: spot.y
                }).then(function (layer) {
                    practiceScreen(layer);
                    a.setScreenVoltage(layer, 208);
                    layer.powerAmperage = 20;
                    layer.powerAmperageCustom = 20;
                    layer.panelWatts = 900;
                    layer.powerMaximize = false;
                    layer.powerOrganized = true;
                    layer.powerFlowPattern = 'tl-v';
                    layer.lastPowerFlowPattern = 'tl-v';
                    layer.powerNumberOrder = 'across';
                    layer.powerSplitters = { enabled: false, maxWays: 3, manual: { merge: [], split: [] } };
                    a.upsertProjectLayer(layer);
                    a.updateLayers([layer]);
                    t.mem.layer = layer.id;
                    var l = find();
                    a.selectLayer(l);
                    frameLayers([l]);
                    a.saveState('Add Layer');
                    a._circuitTailCache = null;
                    t.mem.before = a.screenCircuits(l).length;
                    return t.pause(PACE.rest);
                }).then(function () {
                    // Alt+drag along the bottom row: circuits 5-7 light.
                    var from = at(4, 0), to = at(4, 2);
                    return t.hover(from, { badge: IS_MAC ? 'Option' : 'Alt' }).then(function () {
                        press(true);
                        t.canvasDown(from, { altKey: true });
                        return t.pause(PACE.dragPress);
                    }).then(function () {
                        t.canvasMove({ x: from.x + 6, y: from.y + 6 }, { altKey: true });
                        return t.canvasGlide(to, { altKey: true }, PACE.sweep);
                    }).then(function () {
                        t.canvasMove(to, { altKey: true });
                        return t.pause(PACE.hover);
                    }).then(function () {
                        t.canvasUp(to, { altKey: true });
                        press(false);
                        badge('');
                        return t.pause(PACE.sweepRest);
                    });
                }).then(function () {
                    t.mem.picks = a.circuitPicksFor(find());
                    return t.rightClick(at(4, 1));
                }).then(function () {
                    var item = $('[data-action="ovr-merge"]');
                    t.mem.label = item ? item.textContent : '';
                    return t.pickMenu('ovr-merge');
                }).then(function () {
                    return t.wait(function () { return a._mergeRedraw && a._mergeRedraw.ready; }, 2500);
                }).then(function (ready) {
                    if (!ready) throw new Error('the redraw did not open');
                    return [[4, 0], [4, 1], [4, 2]].reduce(function (chain, rc) {
                        return chain.then(function () {
                            var q = at(rc[0], rc[1]);
                            return t.hover(q).then(function () {
                                press(true);
                                t.canvasDown(q, {});
                                return t.pause(70);
                            }).then(function () {
                                t.canvasUp(q, {});
                                press(false);
                                ripple(q.x, q.y);
                                return t.pause(PACE.rest);
                            });
                        });
                    }, Promise.resolve());
                }).then(function () {
                    return t.wait(function () { return !a._mergeRedraw; }, 2500);
                });
            },
            check: function (mem) {
                var a = A();
                var l = (a.project.layers || []).find(function (x) { return x.id === mem.layer; });
                if (!l || a._mergeRedraw || (mem.picks || []).join() !== '5,6,7') return null;
                a._circuitTailCache = null;
                var c = a.screenCircuits(l);
                var five = c.find(function (x) { return x.num === 5; });
                if (c.length !== 6 || !five || five.panels.length !== 3) return null;
                return _t('{item}: circuit 5 runs along the bottom row, and CUT COLUMNS has {n} circuits instead of {before}.',
                    { item: mem.label || _t('Redraw circuits {circuits} as one', { circuits: '5-7' }), n: c.length, before: mem.before });
            }
        },
        // Redraw several ports as one (1.6.0, app-merge-runs.js; the owner,
        // 2026-11-02: "redraw all of those as one port"). LEFTOVERS is six
        // 512 x 256 cabinets wide on NovaStar Legacy, five to a port, drawn
        // by hand the way a show drawn before 2026-11-04 was: every row a
        // port of five and a leftover of one; numbered Down, the four
        // leftovers are ports 5-8. (Organized now stacks those leftovers
        // into one port by itself, the owner's ruling of 2026-11-04, so an
        // automatic screen would have nothing to redraw.) Shift+drag picks
        // them, the menu redraws them as one, and four clicks draw it: 8
        // ports become 5.
        redrawAsOne: {
            since: '1.6.0',
            target: '#main-canvas', place: 'top', title: _tk('Redraw several ports as one'),
            body: _tk('Shift+click runs, or Shift+drag a box across them, to pick their ports. Right-click and pick Redraw ports as one, then click the cabinets in order: the new port keeps the first number and the ports after it close up.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('data-flow'); },
            act: function (t) {
                var a = A(), spot = canvasSpot(6 * 512, 4 * 256);
                var find = function () {
                    return (a.project.layers || []).find(function (x) { return x.id === t.mem.layer; }) || null;
                };
                var at = function (row, col) {
                    var l = find();
                    var i = l.panels.findIndex(function (p) { return p.row === row && p.col === col; });
                    return t.cabinetPoint(l, { index: i });
                };
                return j('POST', '/api/layer/add', {
                    name: 'LEFTOVERS', columns: 6, rows: 4,
                    cabinet_width: 512, cabinet_height: 256,
                    offset_x: spot.x, offset_y: spot.y
                }).then(function (layer) {
                    practiceScreen(layer);
                    layer.processorType = 'novastar-armor';
                    layer.portMappingMode = 'organized';
                    layer.portNumberOrder = 'down';
                    var paths = {};
                    [0, 1, 2, 3].forEach(function (row) {
                        paths[row + 1] = [0, 1, 2, 3, 4].map(function (col) { return { row: row, col: col }; });
                        paths[row + 5] = [{ row: row, col: 5 }];
                    });
                    layer.lastFlowPattern = 'tl-h';
                    layer.flowPattern = 'custom';
                    layer.customPortPaths = paths;
                    layer.customPortIndex = 8;
                    layer.customPortOverrides = [];
                    a.upsertProjectLayer(layer);
                    a.updateLayers([layer]);
                    t.mem.layer = layer.id;
                    var l = find();
                    a.selectLayer(l);
                    frameLayers([l]);
                    a.saveState('Add Layer');
                    a.updatePortCapacityDisplay();
                    t.mem.before = a.getLayerPortsRequired(l);
                    return t.pause(PACE.rest);
                }).then(function () {
                    // Shift+drag down the leftover column: ports 5-8 light.
                    var from = at(0, 5), to = at(3, 5);
                    return t.moveTo(from, { badge: 'Shift' }).then(function () {
                        press(true);
                        t.canvasDown(from, { shiftKey: true });
                        return t.pause(PACE.dragPress);
                    }).then(function () {
                        return t.canvasGlide(to, { shiftKey: true });
                    }).then(function () {
                        t.canvasUp(to, { shiftKey: true });
                        press(false);
                        badge('');
                        return t.pause(PACE.rest);
                    });
                }).then(function () {
                    t.mem.picks = a.portPicksFor(find());
                    return t.rightClick(at(1, 5));
                }).then(function () {
                    var item = $('[data-action="ovr-merge"]');
                    t.mem.label = item ? item.textContent : '';
                    return t.pickMenu('ovr-merge');
                }).then(function () {
                    return t.wait(function () { return a._mergeRedraw && a._mergeRedraw.ready; }, 2500);
                }).then(function () {
                    return [[0, 5], [1, 5], [2, 5], [3, 5]].reduce(function (chain, rc) {
                        return chain.then(function () {
                            var q = at(rc[0], rc[1]);
                            return t.hover(q).then(function () {
                                press(true);
                                t.canvasDown(q, {});
                                return t.pause(70);
                            }).then(function () {
                                t.canvasUp(q, {});
                                press(false);
                                ripple(q.x, q.y);
                                return t.pause(PACE.rest);
                            });
                        });
                    }, Promise.resolve());
                }).then(function () {
                    return t.wait(function () { return !a._mergeRedraw; }, 2500);
                });
            },
            check: function (mem) {
                var a = A();
                var l = (a.project.layers || []).find(function (x) { return x.id === mem.layer; });
                if (!l || a._mergeRedraw || (mem.picks || []).join() !== '5,6,7,8') return null;
                var five = (l.customPortPaths || {})[5] || [];
                var n = a.getLayerPortsRequired(l);
                if (five.length !== 4 || !five.every(function (e) { return e && e.col === 5; }) || n !== 5) return null;
                return _t('{item}: port 5 runs down the last column, and LEFTOVERS needs {n} ports instead of {before}.',
                    { item: mem.label || _t('Redraw ports {list} as one', { list: '5-8' }), n: n, before: mem.before });
            }
        },
        // Copy cable pattern from <screen> (1.8.0, app-cable-copy.js): two
        // screens alike, SIDE L drawn by hand as two ports and SIDE R
        // on its automatic pattern; the menu on SIDE R gives it SIDE L's
        // ports.
        copyPattern: {
            since: '1.8.0',
            target: '#main-canvas', place: 'top', title: _tk('Copy cabling from a screen just like it'),
            item: function () { return _t('Copy cable pattern from {screen}', { screen: 'SIDE L' }); },
            body: _tk('Right-click a screen and pick {item}, and it is cabled like the other one. It shows only when the show has another screen of the same size and layout, and works on the {Power} tab too.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('data-flow'); },
            act: function (t) {
                var a = A(), spot = canvasSpot(2 * 4 * 256 + 150, 3 * 256);
                var find = function (id) {
                    return (a.project.layers || []).find(function (x) { return x.id === id; }) || null;
                };
                var add = function (name, x, wired) {
                    return j('POST', '/api/layer/add', {
                        name: name, columns: 4, rows: 3, cabinet_width: 256, cabinet_height: 256,
                        offset_x: x, offset_y: spot.y
                    }).then(function (layer) {
                        practiceScreen(layer);
                        layer.processorType = 'novastar-armor';
                        layer.flowPattern = 'tl-h';
                        if (wired) {
                            layer.lastFlowPattern = 'tl-h';
                            layer.flowPattern = 'custom';
                            layer.customPortPaths = {
                                1: [[0, 0], [1, 0], [2, 0], [2, 1], [1, 1], [0, 1]].map(function (q) { return { row: q[0], col: q[1] }; }),
                                2: [[0, 3], [1, 3], [2, 3], [2, 2], [1, 2], [0, 2]].map(function (q) { return { row: q[0], col: q[1] }; })
                            };
                            layer.customPortIndex = 3;
                        }
                        a.upsertProjectLayer(layer);
                        a.updateLayers([layer]);
                        return layer.id;
                    });
                };
                return add('SIDE L', spot.x, true).then(function (id) {
                    t.mem.from = id;
                    return add('SIDE R', spot.x + 4 * 256 + 150, false);
                }).then(function (id) {
                    t.mem.to = id;
                    a.selectLayer(find(id));
                    frameLayers([find(t.mem.from), find(id)]);
                    a.saveState('Add Layer');
                    a.updatePortCapacityDisplay();
                    return t.pause(PACE.rest);
                }).then(function () {
                    return t.rightClick(t.cabinetPoint(find(t.mem.to), { index: 5 }));
                }).then(function () {
                    return t.pickMenu('cable-copy-one');
                }).then(function () {
                    return t.wait(function () { return find(t.mem.to).flowPattern === 'custom'; });
                });
            },
            check: function (mem) {
                var a = A();
                var of = function (id) { return (a.project.layers || []).find(function (x) { return x.id === id; }); };
                var from = of(mem.from), to = of(mem.to);
                if (!from || !to || to.flowPattern !== 'custom'
                    || JSON.stringify(to.customPortPaths) !== JSON.stringify(from.customPortPaths)) return null;
                return _t('SIDE R now runs the same {n} ports as SIDE L. One undo puts it back.', { n: a.getLayerPortsRequired(to) });
            }
        },
        // Alt+drag picks ports in Data the way it picks circuits in Power
        // (1.6.0, canvas-input.js's armed Alt+press, app-merge-runs.js
        // sweepPortPicks; the owner, 2026-11-02: "Data should match
        // Power"). On LEFTOVERS after the redraw, ports 1-4 are its rows
        // and port 5 its last column, so a drag down the first column
        // crosses ports 1-3 and the right-click names them. Picking is all
        // the step does: the menu closes and the picks drop at its end.
        sweepPorts: {
            since: '1.6.0',
            target: '#main-canvas', place: 'top', title: _tk('Pick ports with Alt'),
            body: _tk('Hold Alt and drag across runs to pick every port the drag crosses, then right-click to redraw them as one. Alt+click alone still redraws one port.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('data-flow'); },
            act: function (t) {
                var a = A();
                var l = (a.project.layers || []).find(function (x) { return x.name === 'LEFTOVERS'; });
                if (!l) throw new Error('LEFTOVERS is missing');
                t.mem.layer = l.id;
                a.selectLayer(l);
                frameLayers([l]);
                a.clearPortPicks();
                var at = function (row, col) {
                    var i = l.panels.findIndex(function (p) { return p.row === row && p.col === col; });
                    return t.cabinetPoint(l, { index: i });
                };
                var from = at(0, 0), to = at(2, 0);
                return t.hover(from, { badge: 'Alt' }).then(function () {
                    press(true);
                    t.canvasDown(from, { altKey: true });
                    return t.pause(PACE.dragPress);
                }).then(function () {
                    t.canvasMove({ x: from.x + 6, y: from.y + 6 }, { altKey: true });
                    return t.canvasGlide(to, { altKey: true }, PACE.sweep);
                }).then(function () {
                    t.canvasMove(to, { altKey: true });
                    return t.pause(PACE.hover);
                }).then(function () {
                    t.canvasUp(to, { altKey: true });
                    press(false);
                    badge('');
                    t.mem.picks = a.portPicksFor(l);
                    return t.pause(PACE.sweepRest);
                }).then(function () {
                    return t.rightClick(at(1, 0));
                }).then(function () {
                    var item = $('[data-action="ovr-merge"]');
                    t.mem.label = (item && item.style.display !== 'none') ? item.textContent : '';
                    return t.pause(PACE.rest);
                }).then(function () {
                    a.hideContextMenu();
                    a.clearPortPicks();
                });
            },
            check: function (mem) {
                if ((mem.picks || []).join() !== '1,2,3' || inEnglish(mem.label) !== 'Redraw ports P1-P3 as one') return null;
                return _t('One Alt+drag down LEFTOVERS picked ports 1-3; the menu offered {item}.', { item: mem.label });
            }
        },
        // The list of common sizes beside the Canvas Size boxes (1.8.0,
        // app-canvas-ui.js pickCanvasSize): the scratch show's 5K canvas
        // becomes a 4K one, and Match Screens after it sizes it again. In
        // the Pixel Map guide only, for the reason given there.
        canvasSizes: {
            since: '1.8.0',
            target: '#canvas-size-pick', place: 'bottom', title: _tk('Pick a canvas size'),
            ring: ['#toolbar-raster-width', '#toolbar-raster-height', '#canvas-size-pick'],
            body: _tk('The list beside the {Canvas Size} boxes holds the common sizes, from 720p to 8K, wide and portrait too. Pick one and the canvas takes it, and the screens stay where they are.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('pixel-map'); frameWalls(); },
            act: function (t) {
                t.mem.at = screens().map(function (l) { return [l.id, l.offset_x, l.offset_y]; });
                return t.select('#canvas-size-list', '3840x2160').then(function () {
                    return t.wait(function () { return R().rasterWidth === 3840 && R().rasterHeight === 2160; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the canvas did not take the size');
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                if ($('#toolbar-raster-width').value !== '3840' || $('#toolbar-raster-height').value !== '2160'
                    || $('#canvas-size-list').value !== '3840x2160') return null;
                var still = screens().map(function (l) { return [l.id, l.offset_x, l.offset_y]; });
                if (JSON.stringify(still) !== JSON.stringify(mem.at || [])) return null;
                return _t('The canvas is now 3840 × 2160, 4K UHD, and no screen moved.');
            }
        },
        // Match Screens (1.7.0, app-canvas-ui.js matchCanvasToScreens; the
        // owner, 2026-11-18): the toolbar button beside Canvas Size. The
        // scratch show's canvas comes in to the demo walls' right and
        // bottom edges, and the walls stay where they are. It plays in the
        // Pixel Map guide only, after the groups and outside every BUILD
        // run, so no other guide's demo show is built on the smaller canvas.
        matchScreens: {
            since: '1.7.0',
            target: '#btn-match-screens', place: 'bottom', title: _tk('Match Screens'),
            ring: ['#toolbar-raster-width', '#toolbar-raster-height', '#btn-match-screens'],
            body: _tk('{Match Screens} sizes the canvas so every visible screen on it fits, from 0,0: the width reaches the furthest right edge and the height the lowest bottom edge. The screens stay where they are.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('pixel-map'); frameWalls(); },
            act: function (t) {
                var r = R();
                t.mem.before = [r.rasterWidth, r.rasterHeight];
                t.mem.at = screens().map(function (l) { return [l.id, l.offset_x, l.offset_y]; });
                return t.click('#btn-match-screens').then(function () {
                    return t.wait(function () {
                        var r2 = R();
                        return r2.rasterWidth !== t.mem.before[0] || r2.rasterHeight !== t.mem.before[1];
                    });
                }).then(function (ok) {
                    if (!ok) throw new Error('the canvas did not change size');
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                var a = A(), r = R();
                var want = a._matchScreensSize ? a._matchScreensSize() : null;
                if (!want || r.rasterWidth !== want.width || r.rasterHeight !== want.height) return null;
                if ($('#toolbar-raster-width').value !== String(want.width)
                    || $('#toolbar-raster-height').value !== String(want.height)) return null;
                var still = screens().map(function (l) { return [l.id, l.offset_x, l.offset_y]; });
                if (JSON.stringify(still) !== JSON.stringify(mem.at || [])) return null;
                return _t('The canvas is now {w} × {h}, and no screen moved.', { w: want.width, h: want.height });
            }
        },
        // Rotation of an image or text layer (1.7.1, app-layer-turn.js): any
        // angle about its center. The step puts a text label on DEMO WALL
        // (the one it made before, on a replay), types 30 into its Rotation,
        // then turns it to 90 with a quick button. The label stays on the
        // wall for the steps after it, which only open menus and windows.
        turnLayer: {
            since: '1.7.1',
            target: '#text-layer-rotation', place: 'right', title: _tk('Turn a logo or a label'),
            ring: ['#text-layer-rotation', '[data-layer-turn-for="text-layer-rotation"]'],
            avoid: ['#text-layer-rotation', '[data-layer-turn-for="text-layer-rotation"]'],
            body: _tk('{Rotation} turns an image or a text label to any angle around its center: type the degrees, or pick 0, 90, 180 or 270. It turns the same on every tab and in every export.'),
            before: function () {
                closePrefs(); hideMenus(); closePopover(); switchView('pixel-map');
                var a = A(), w = wall();
                var shown = function (l) {
                    a.selectLayer(l);
                    frameLayers([wall(), wall2(), l]);
                    return l;
                };
                var have = turnLabel();
                if (have) return shown(have);
                if (!w) return null;
                var b = R().getLayerBounds(w);
                return j('POST', '/api/layer/add-text', {
                    name: 'DEMO LABEL', textContent: 'DEMO LABEL',
                    textWidth: 400, textHeight: 100,
                    offset_x: Math.round(b.x + b.width / 2 - 200),
                    offset_y: Math.round(b.y + b.height / 2 - 50),
                    canvas_id: w.canvas_id
                }).then(function (layer) {
                    layer.fontSize = 48;
                    layer.textAlign = 'center';
                    a.upsertProjectLayer(layer);
                    a.updateLayers([layer]);
                    a.saveState('Add Text Layer');
                    return shown(layer);
                });
            },
            act: function (t) {
                if (!turnLabel()) return Promise.reject(new Error('no demo label'));
                var turned = function (deg) {
                    return function () { var q = turnLabel(); return q && Number(q.layerAngle) === deg; };
                };
                return t.type('#text-layer-rotation', '30', { enter: true }).then(function () {
                    return t.wait(turned(30));
                }).then(function (ok) {
                    if (!ok) throw new Error('the demo label did not turn to 30');
                    t.mem.typed = true;
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.click('[data-layer-turn-for="text-layer-rotation"] [data-layer-turn="90"]');
                }).then(function () {
                    return t.wait(turned(90));
                }).then(function (ok) {
                    if (!ok) throw new Error('the demo label did not turn to 90');
                    t.mem.quick = true;
                    return t.pause(PACE.rest);
                });
            },
            check: function (mem) {
                var l = turnLabel(), f = $('#text-layer-rotation');
                if (mode() !== 'pixel-map' || !mem || !mem.typed || !mem.quick || !l) return null;
                if (Number(l.layerAngle) !== 90 || !f || f.value !== '90') return null;
                return _t('DEMO LABEL turned to 30 degrees, then to 90 with one click, writing and all.');
            }
        },
        // An MTP's polarity (1.7.0; owner, 2026-11-18): Type A, B or C,
        // picked with its length in New MTP. The step makes an MTP 24 Type B
        // on OPT 1 of a CVT10 the mirror step put in (box2), so the demo
        // wall's TAC stays as it was; the box's Fiber section then reads
        // the legs it delivers there by that polarity (fiberStrandsAtBox).
        // The count, the length and Type B are the guide's picks.
        mtpPolarity: {
            since: '1.7.0',
            target: function () { var b = mtpBox(); return b ? '[data-lrd-field="data-cable-sheet-' + b.id + '"]' : '#hardware-dock-body .hw-dock-cablebtn-data'; },
            place: 'top', title: _tk('MTP polarity'),
            body: _tk('An MTP is Type A, B or C, picked with its length in {New MTP} or changed in its {Edit}. The box&rsquo;s {Fiber} section and the binder print the legs it delivers by that polarity.'),
            before: function () { mtpBoxId = null; closePrefs(); hideMenus(); closePopover(); switchView('data-flow'); closeBoxSheet(); },
            act: function (t) {
                var a = A(), b = box2();
                if (!b) throw new Error('there is no CVT10 with a free OPT 1');
                var id = b.id, base = 'fiber-new-' + id + '-p1';
                mtpBoxId = id;
                var field = function (key) { return function () { return t.wait(function () { return $('[data-lrd-field="' + key + '"]'); }); }; };
                var link = function () {
                    var q = a.fiberBoxById(id);
                    var l = q && q.fiberLinks && q.fiberLinks.p1;
                    var c = l ? a.getFiberCable(l.cable) : null;
                    return c && c.kind === 'mtp' && a.fiberMtpPolarity(c) === 'B' ? l : null;
                };
                t.mem.box = id;
                var open = $('[data-lrd-fiber-row="' + id + '"]') ? Promise.resolve()
                    : t.click('[data-lrd-field="data-cable-sheet-' + id + '"]').then(function () {
                        return t.wait(function () { return $('[data-lrd-fiber-row="' + id + '"]'); }, 6000);
                    });
                return open.then(function () {
                    if (!$('[data-lrd-fiber-row="' + id + '"]')) throw new Error('the box\'s sheet did not open');
                    return t.spot($('[data-lrd-fiber-row="' + id + '"]'));
                }).then(field('fiber-link-cable-' + id + '-p1'))
                .then(function () { return t.select('[data-lrd-field="fiber-link-cable-' + id + '-p1"]', 'new:mtp'); })
                .then(field(base + '-strands-24'))
                .then(function () { return t.click('[data-lrd-field="' + base + '-strands-24"]'); })
                .then(field(base + '-polarity'))
                // the polarity first: Enter in the length makes the MTP
                .then(function () { return t.select('[data-lrd-field="' + base + '-polarity"]', 'B'); })
                .then(function () { return t.type('[data-lrd-field="' + base + '-ft"]', '300'); })
                .then(function () { return t.click('[data-lrd-field="' + base + '-ft-next"]'); })
                .then(function () { return t.wait(link, 6000); })
                .then(function (l) {
                    if (!l) throw new Error('the MTP did not take Type B');
                    var row = $('[data-lrd-fiber-link="' + id + ':p1"]') || $('[data-lrd-fiber-row="' + id + '"]');
                    return t.spot(row).then(function () { return t.pause(PACE.rest); });
                });
            },
            check: function (mem) {
                var a = A(), b = mem.box ? a.fiberBoxById(mem.box) : null;
                var l = b && b.fiberLinks && b.fiberLinks.p1;
                var c = l ? a.getFiberCable(l.cable) : null;
                if (!c || c.kind !== 'mtp' || a.fiberMtpPolarity(c) !== 'B') return null;
                var legs = a.fiberStrandsAtBox(l.strands, c);
                var at = (b.displayTitle || 'the box') + ' ' + a.fiberLinkTitle('p1', b);
                var v = { cable: c.name, n: c.strands, type: a.fiberMtpPolarityWord(c), strands: _tList(l.strands), place: at, legs: legs ? _tList(legs) : '' };
                return legs ? _t('{cable} is an MTP {n} {type}: its strands {strands} plug in at {place} as legs {legs}.', v)
                    : _t('{cable} is an MTP {n} {type}: {place} reads its legs off the cable map.', v);
            },
            after: function () {
                var b = mtpBox();
                mtpBoxId = null;
                if (b && A()._setDataCableSheetOpen) {
                    A()._setDataCableSheetOpen({ kind: 'cvt', id: b.id }, false);
                    if (mode() === 'data-flow') A().renderHardwareDock();
                }
            }
        },
        // A Cat snake to the XDs (1.7.0; owner, 2026-11-18: "We need to be
        // able to use a Cat snake for XD boxes. Since those accept cat
        // cables"): an SX40 of its own goes in beside the guide's unit, and
        // its XD A's X1 makes a 4 channel Cat6A snake, 150 ft, through New
        // Cat snake in its list. The kind, the count and the length are
        // the guide's picks, not facts about the box.
        catSnake: {
            since: '1.7.0',
            target: function () {
                var xd = catSnakeXd();
                return xd ? '[data-lrd-fiber-link="' + xd.id + ':p1"]' : '#hardware-dock-body';
            },
            place: 'top', title: _tk('A Cat snake to the XDs'),
            body: _tk('An XD can run on a shared {Cat snake}: pick {New Cat snake} in its X1 list, then the kind, channels and length. Each XD that picks the snake takes its next free channel.'),
            before: function () { closePrefs(); hideMenus(); closePopover(); switchView('data-flow'); },
            act: function (t) {
                var a = A(), xd = null;
                return j('POST', '/api/processors', { deviceId: 'brompton-sx40' }).then(function (st) {
                    var sx = st.resolved[st.resolved.length - 1];
                    xd = sx.slots[0].card.cvts[0].id;
                    t.mem.xd = xd;
                    return a.refreshProcessors();
                }).then(function () {
                    a.saveState('Add Processor');
                    a._setDataCableSheetOpen({ kind: 'cvt', id: xd }, true);
                    a.renderHardwareDock();
                    return t.wait(function () { return $('[data-lrd-field="fiber-link-cable-' + xd + '-p1"]'); }, 6000);
                }).then(function (sel) {
                    if (!sel) throw new Error('the XD\'s sheet did not open');
                    return t.select('[data-lrd-field="fiber-link-cable-' + xd + '-p1"]', 'new:cat-snake');
                }).then(function () {
                    return t.wait(function () { return $('[data-lrd-field="fiber-new-' + xd + '-p1-strands-4"]'); });
                }).then(function () {
                    return t.click('[data-lrd-field="fiber-new-' + xd + '-p1-strands-4"]');
                }).then(function () {
                    return t.wait(function () { return $('[data-lrd-field="fiber-new-' + xd + '-p1-ft"]'); });
                }).then(function () {
                    return t.type('[data-lrd-field="fiber-new-' + xd + '-p1-ft"]', '150', { enter: true });
                }).then(function () {
                    return t.wait(function () {
                        var b = a.fiberBoxById(xd);
                        var l = b && b.fiberLinks && b.fiberLinks.p1;
                        return l && a.fiberCableIsSnake(a.getFiberCable(l.cable)) ? l : null;
                    }, 6000);
                }).then(function (l) {
                    if (!l) throw new Error('the Cat snake did not take');
                    return t.spot($('[data-lrd-fiber-link="' + xd + ':p1"]'));
                }).then(function () { return t.pause(PACE.rest); });
            },
            check: function (mem) {
                var a = A(), b = mem.xd ? a.fiberBoxById(mem.xd) : null;
                var l = b && b.fiberLinks && b.fiberLinks.p1;
                var c = l ? a.getFiberCable(l.cable) : null;
                if (!a.fiberCableIsSnake(c) || c.copper !== 'Cat6A' || c.strands !== 4) return null;
                return _t('{box} {link} rides {cable} ({kind}) on {channel}.', { box: b.displayTitle || b.deviceName, link: a.fiberLinkTitle('p1', b),
                    cable: c.name, kind: a.fiberCableShortKind(c, c.name), channel: a.fiberStrandName(l.strands[0], c) });
            },
            after: function () {
                var xd = catSnakeXd();
                if (xd && A()._setDataCableSheetOpen) {
                    A()._setDataCableSheetOpen({ kind: 'cvt', id: xd.id }, false);
                    if (mode() === 'data-flow') A().renderHardwareDock();
                }
            }
        },
        // Help > Guides (owner, 2026-11-11): every guide is on the one
        // submenu. It opens on the item's CSS :hover, which the ghost hand
        // cannot raise, so the act opens it while the hand rests on the
        // item and lets it go on the way out (as beachByMenu does).
        helpMenu: {
            target: '[data-menu="help"]', place: 'bottom', title: _tk('Help'),
            avoid: ['#menu-help', '#guides-submenu'],
            body: _tk('{Help} &rsaquo; {Guides} holds every guide: {Quick Start}, {What&rsquo;s New} and one for each part of the app. The keyboard shortcuts are under {Help} too.'),
            before: function () { closePrefs(); hideMenus(); },
            act: function (t) {
                var sub = $('#guides-submenu');
                return t.click('[data-menu="help"]').then(function () {
                    return t.wait(function () { var m = $('#menu-help'); return m && m.style.display === 'block' ? m : null; });
                }).then(function (m) {
                    if (!m) throw new Error('the Help menu did not open');
                    var item = $('#menu-help [data-action="guides"]');
                    if (!item || !sub) throw new Error('Guides is not on the Help menu');
                    return t.hover(item, { speed: PACE.menuTravel, hover: 600 });
                }).then(function () {
                    sub.style.display = 'block';
                    return t.spot(sub).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                var m = $('#menu-help'), sub = $('#guides-submenu');
                if (!m || m.style.display !== 'block' || !sub || sub.style.display !== 'block') return null;
                var n = $$('#guides-submenu .menu-option[data-action^="guide-"]').length;
                return n ? _t('{Guides}: {Quick Start}, {What’s New} and {n} guides, one for each part of the app.', { n: n }) : null;
            },
            after: function () { var sub = $('#guides-submenu'); if (sub) sub.style.display = ''; hideMenus(); }
        },
        // Help > Language (1.8.0, app-language.js). The list opens as
        // Guides' does. The step points at it and picks nothing: a pick
        // loads the page again, which would end the guide.
        language: {
            since: '1.8.0',
            target: '[data-menu="help"]', place: 'bottom', title: _tk('Change the language'),
            avoid: ['#menu-help', '#language-submenu'],
            body: _tk('{Help} &rsaquo; {Language} shows the app in another language, in this browser only. The binder and the pull sheet have a {Language} of their own when you export them.'),
            before: function () { closePrefs(); hideMenus(); },
            act: function (t) {
                var sub = $('#language-submenu');
                return t.click('[data-menu="help"]').then(function () {
                    return t.wait(function () { var m = $('#menu-help'); return m && m.style.display === 'block' ? m : null; });
                }).then(function (m) {
                    if (!m) throw new Error('the Help menu did not open');
                    var item = $('#menu-language');
                    if (!sub || !item || item.style.display === 'none') throw new Error('Language is not on the Help menu');
                    return t.hover(item, { speed: PACE.menuTravel, hover: 600 });
                }).then(function () {
                    sub.style.display = 'block';
                    return t.spot(sub).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                var m = $('#menu-help'), sub = $('#language-submenu');
                if (!m || m.style.display !== 'block' || !sub || sub.style.display !== 'block') return null;
                var n = $$('.menu-option', sub).length;
                return n > 1 && $('.menu-checked', sub)
                    ? _t('{n} languages, each by its own name. {New @@ a language} marks one nobody has checked yet.', { n: n }) : null;
            },
            after: function () { var sub = $('#language-submenu'); if (sub) sub.style.display = ''; hideMenus(); }
        },
        // Help > Connect an assistant (1.8.0, app-assistant-window.js): the
        // window opens and Close puts it away. The guide never touches the
        // switch. The app opens the window only on its own computer, so a
        // page on another one is shown where the option is and told that.
        assistant: {
            since: '1.8.0',
            target: '[data-menu="help"]', place: 'bottom', title: _tk('Let an assistant work on the show'),
            avoid: ['#menu-help [data-action="connect-assistant"]', '#assistant-modal .modal-content', '#assistant-close'],
            body: _tk('{Help} &rsaquo; {Connect an assistant} lets a program on this computer read and change the open show when you ask it to. Every change is one undo, and locked screens stay locked.'),
            before: function () { closePrefs(); hideMenus(); closeAssistant(); },
            act: function (t) {
                var option = '#menu-help [data-action="connect-assistant"]';
                return A()._assistantState(null, true).then(function (state) {
                    t.mem.here = !!state;
                    return t.click('[data-menu="help"]');
                }).then(function () {
                    return t.wait(function () { var m = $('#menu-help'); return m && m.style.display === 'block' ? m : null; });
                }).then(function (m) {
                    if (!m) throw new Error('the Help menu did not open');
                    if (!t.mem.here) return t.hover(option, { speed: PACE.menuTravel, hover: 600 });
                    return t.click(option).then(function () {
                        return t.wait(assistantOpen, 30000);
                    }).then(function (open) {
                        if (!open) throw new Error('the window did not open');
                        t.mem.says = $('#assistant-status').textContent;
                        return t.spot($('#assistant-modal .modal-content'));
                    }).then(function () {
                        return t.pause(PACE.opened);
                    }).then(function () {
                        return t.click('#assistant-close');
                    }).then(function () {
                        return t.wait(function () { return !assistantOpen(); });
                    });
                });
            },
            check: function (mem) {
                if (mem.here === false) return _t('{Connect an assistant} is on the {Help} menu. Open it on the computer the app runs on.');
                return mem.says && !assistantOpen()
                    ? _t('It read "{text}" {Close} put the window away and nothing was changed.', { text: mem.says }) : null;
            },
            after: function () { hideMenus(); closeAssistant(); }
        },
        // Help > Check for Updates (1.7.0, updater.js; owner, 2026-11-08):
        // a copy installed with the Windows setup updates itself from the
        // banner. The step points at the option and never clicks it, which
        // would ask GitHub.
        checkUpdates: {
            since: '1.7.0',
            target: '[data-menu="help"]', place: 'bottom', title: _tk('Update in one click'),
            avoid: ['#menu-help [data-action="check-updates"]'],
            body: _tk('{Help} &rsaquo; {Check for Updates} offers {Update} when a new version is out. Installed on Windows, it downloads, checks and installs it, then reopens the app.'),
            before: function () { closePrefs(); hideMenus(); },
            act: function (t) {
                return t.click('[data-menu="help"]').then(function () {
                    return t.wait(function () {
                        var m = $('#menu-help');
                        return m && m.style.display === 'block' ? $('#menu-help [data-action="check-updates"]') : null;
                    });
                }).then(function (opt) {
                    if (!opt) throw new Error('the Help menu did not open');
                    return t.spot(opt).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                var m = $('#menu-help');
                return m && m.style.display === 'block' && $('#menu-help [data-action="check-updates"]')
                    ? _t('{Check for Updates} is here; the banner it opens says {Update} when one is out.') : null;
            },
            after: function () { hideMenus(); }
        },
        // The app log's viewer (1.7.0, app-logs-recent.js; the 2026-11-19
        // logging audit): Help > Show Logs, one readable line an event. The
        // three steps share the window ('logs'). The guide reads it on the
        // viewer's first filters (guideLogView); the person's own come back
        // on exit (captureWorld). Nothing is copied or cleared: Copy for a
        // bug report is pointed at, never pressed, so the clipboard is the
        // person's own.
        logViewer: {
            since: '1.7.0',
            window: 'logs',
            target: '[data-menu="help"]', place: 'bottom', title: _tk('Show Logs'),
            avoid: ['#logs-modal .modal-content'],
            body: _tk('{Help} &rsaquo; {Show Logs} opens the app log: one plain line for each thing the app did, with its time, level and area. Warnings read amber and errors red.'),
            before: function () { closePrefs(); hideMenus(); closeLogs(); },
            act: function (t) {
                // Up already on a Back from the next step, which shares it.
                var open = logsOpen() ? Promise.resolve() : t.click('[data-menu="help"]').then(function () {
                    return t.wait(function () {
                        var m = $('#menu-help');
                        return m && m.style.display === 'block' ? $('#menu-help [data-action="show-logs"]') : null;
                    });
                }).then(function (opt) {
                    if (!opt) throw new Error('the Help menu did not open');
                    guideLogView();
                    return t.click('#menu-help [data-action="show-logs"]');
                }).then(function () {
                    return t.wait(logsOpen);
                }).then(function (up) {
                    if (!up) throw new Error('Show Logs did not open');
                });
                return open.then(function () {
                    return t.wait(function () { return logRows().length && logEntries().length ? true : null; }, 6000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the log showed no lines');
                    return t.spot($('#logs-modal .modal-content')).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                var e = logEntries();
                if (!logsOpen() || !e.length || !logRows().length) return null;
                var last = e[e.length - 1];
                return _t('{n} lines, the newest at the bottom: {line}.',
                    { n: e.length, line: String(last.msg || last.action || '').slice(0, 90).replace(/\.$/, '') });
            },
            after: closeLogs
        },
        logSearch: {
            since: '1.7.0',
            window: 'logs',
            target: '#logs-view-filters', place: 'left', title: _tk('Find a line'),
            avoid: ['#logs-view-filters', '#logs-readable'],
            body: _tk('The level and area chips, the search box and {Only this screen} narrow the lines down. Type guide in the search to find the lines this guide wrote.'),
            before: openLogs,
            act: function (t) {
                var a = A();
                return t.wait(function () { return logsOpen() && logRows().length ? true : null; }, 6000).then(function (ok) {
                    if (!ok) throw new Error('the log viewer is not up');
                    return t.spot($('#logs-view-filters')).then(function () { return t.pause(PACE.opened); });
                }).then(function () {
                    return t.type('#logs-search', 'guide');
                }).then(function () {
                    // the search goes to the server (GET /api/logs q=):
                    // every line shown now carries the word
                    return t.wait(function () {
                        var v = a._logView(), e = logEntries();
                        return v.q === 'guide' && e.length && e.every(logHasGuide) ? true : null;
                    }, 6000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the search found no lines with guide in them');
                    return t.pause(PACE.acted);
                });
            },
            check: function () {
                var a = A(), v = a && a._logView ? a._logView() : null, e = logEntries(), box = $('#logs-search');
                if (!logsOpen() || !v || v.q !== 'guide' || !box || box.value !== 'guide') return null;
                if (!e.length || !e.every(logHasGuide)) return null;
                var last = e[e.length - 1];
                return _tn('The search leaves {n} line, the newest: {line}.', 'The search leaves {n} lines, the newest: {line}.', e.length,
                    { line: String(last.msg || last.action || '').slice(0, 90).replace(/\.$/, '') });
            },
            after: closeLogs
        },
        logLine: {
            since: '1.7.0',
            window: 'logs',
            target: '#logs-copy-report', place: 'left', title: _tk('Details, and a copy for a bug report'),
            avoid: ['#logs-readable', '#logs-copy-report'],
            body: _tk('Click a line to open its details. {Copy for a bug report} copies the lines shown with emails, phone numbers, addresses and your user name hidden.'),
            before: openLogs,
            act: function (t) {
                return t.wait(function () { var r = logRows(); return logsOpen() && r.length ? r[r.length - 1] : null; }, 6000).then(function (row) {
                    if (!row) throw new Error('the log showed no lines');
                    t.mem.key = row.dataset.key;
                    return t.click(row.querySelector('.logs-row-head') || row);
                }).then(function () {
                    return t.wait(function () { return logDetails(t.mem.key); });
                }).then(function (det) {
                    if (!det) throw new Error('the line did not open to its details');
                    return t.hover('#logs-copy-report', { hover: 700 });
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function (mem) {
                var det = logsOpen() ? logDetails(mem.key) : null;
                var d = null;
                try { d = det ? JSON.parse(det.textContent) : null; } catch (e) { d = null; }
                if (!d || !d.action) return null;
                return _t('The line opened to its details, {action}. {Copy for a bug report} sits beside {Copy}; nothing was copied.', { action: d.action });
            },
            after: closeLogs
        },
        // The 1.7 tabs and windows, shown after Cabinets across screens: the
        // steps need the second wall and run before the two are grouped.
        // Each sets up the view and the selection it needs in before(), so
        // a Go to, a Back, a replay or What's New lands ready.
        s3dOpen: {
            since: '1.7.0',
            target: '[data-mode="3d"]', place: 'bottom', title: _tk('The 3D tab'),
            body: _tk('The {3D} tab stands every {Show Look} screen on a stage, built from its cabinets with its {Pixel Map} on the front.'),
            before: function () { switchView('pixel-map'); },
            act: function (t) {
                return t.click('[data-mode="3d"]').then(function () {
                    return t.wait(s3dReady, 10000);
                }).then(function () { return t.pause(PACE.opened); });
            },
            check: function () {
                var d = s3dDebug();
                if (mode() !== '3d' || !d || !d.loaded) return null;
                if (!d.webgl) return _t('The {3D} tab is open; without WebGL here, the panel still places each screen.');
                return _t('{n} screens stand on the stage. Middle-drag orbits, Shift+middle-drag pans, the wheel zooms.', { n: d.screens.length });
            }
        },
        s3dSelect: {
            since: '1.7.0',
            target: '#s3d-view', place: 'left', title: _tk('Pick a screen'),
            avoid: [function () { return stagePoint(wall2()); }],
            body: _tk('Click a screen in the view to select it. The {3D Placement} panel shows where it stands and how it turns.'),
            before: function () { return open3d().then(function () { only(wall()); }); },
            act: function (t) {
                var w2 = wall2();
                var d = s3dDebug();
                var go = d && d.webgl ? stagePress(t, stagePoint(w2)) : t.click(layerRow(w2));
                return go.then(function () {
                    return t.wait(function () { var a = A(); return a.currentLayer && a.currentLayer.id === w2.id; }, 2000);
                });
            },
            check: function () {
                var a = A(), w2 = wall2();
                var name = $('#s3d-screen-name');
                return w2 && a.currentLayer && a.currentLayer.id === w2.id && name && name.textContent === w2.name
                    ? _t('{screen} is selected; its position, rotation and curve fill the panel.', { screen: w2.name }) : null;
            }
        },
        // Y is the bottom edge's height (2026-11-09), and the ft | m switch
        // beside Position is the 3D panel's own: DEMO WALL 2 typed 0.5 m
        // up in meters, then the panel back in feet.
        s3dHeight: {
            since: '1.7.0',
            target: '#s3d-y', ring: ['#s3d-y', '.s3d-seg'], place: 'right', title: _tk('Height and units'),
            body: _tk('Y is the height of the screen&rsquo;s bottom edge, or of its footer when it has one, so 0 stands it on the floor. The ft | m switch sets this panel&rsquo;s units only.'),
            before: function () {
                return open3d().then(function () {
                    only(wall2());
                    var a = A();
                    if (a._s3dUnits && a._s3dUnits() !== 'ft') a._s3dSetUnits('ft');
                });
            },
            act: function (t) {
                return t.click('#s3d-units-m', { rest: PACE.acted }).then(function () {
                    return t.type('#s3d-y', '0.5');
                }).then(function () {
                    return t.wait(function () { var y = s3dShownY(wall2()); return y != null && Math.abs(y - 500) < 0.01; });
                }).then(function () {
                    return t.click('#s3d-units-ft', { rest: PACE.acted });
                }).then(function () {
                    return t.wait(function () { return A()._s3dUnits() === 'ft'; });
                });
            },
            check: function () {
                var y = s3dShownY(wall2());
                if (y == null || Math.abs(y - 500) > 0.01 || A()._s3dUnits() !== 'ft') return null;
                return _t("{screen}'s bottom edge stands 0.5 m up, {y} ft with the panel back in feet.", { screen: wall2().name, y: $('#s3d-y').value });
            }
        },
        // The figures work as fields in 3D software do (app-stage3d-panel.js):
        // DEMO WALL 2's X dragged 48 px to the right, an inch a pixel.
        s3dDrag: {
            since: '1.7.0',
            target: '#s3d-x', ring: ['#s3d-y', '#s3d-z'], place: 'right', title: _tk('Drag a figure'),
            body: _tk('Press on a figure and drag sideways to change it: Shift for fine steps, Ctrl (Cmd on a Mac) to snap. A click types instead, and Up and Down nudge.'),
            before: function () { return open3d().then(function () { only(wall2()); }); },
            act: function (t) {
                var a = A(), w2 = wall2();
                t.mem.x = a._s3dShownOf(w2, a._s3dPlacementOf(w2)).x;
                return fieldDrag(t, '#s3d-x', 48).then(function () {
                    return t.wait(function () {
                        var x = Number(placed(wall2()).x);
                        return Number.isFinite(x) && Math.abs(x - t.mem.x - 48 * 25.4) < 0.5;
                    }, 2000);
                });
            },
            check: function (mem) {
                var a = A(), w2 = wall2();
                var x = w2 ? a._s3dShownOf(w2, a._s3dPlacementOf(w2)).x : null;
                if (x == null || mem.x == null || Math.abs(x - mem.x - 48 * 25.4) > 0.5) return null;
                return _t('{screen} slid 4 ft along X in one drag, one step to undo.', { screen: w2.name });
            }
        },
        // Getting around with standard 3D navigation: a middle drag
        // round DEMO WALL 2, then the wheel toward it.
        s3dLook: {
            since: '1.7.0',
            target: '#s3d-view', place: 'left', title: _tk('Look around'),
            avoid: [function () { return stagePoint(wall2()); }],
            body: _tk('Middle-drag orbits around the point under the cursor, Shift+middle-drag pans and the wheel zooms toward the cursor. On a trackpad, drag with two fingers to orbit and pinch to zoom.'),
            before: function () { return open3d().then(function () { only(wall2()); }); },
            act: function (t) {
                var d = s3dDebug();
                if (!d || !d.webgl) return t.pause(PACE.rest);
                var at = stagePoint(wall2());
                if (!at) throw new Error('the 3D view is not drawn');
                t.mem.from = camAngle(A()._s3dCameraState());
                return stageDrag(t, at, { x: at.x - 140, y: at.y }, { button: 1 }, 'Middle').then(function () {
                    var cv = $('#s3d-canvas'), p = stagePoint(wall2());
                    t.mem.dist = camDist(A()._s3dCameraState());
                    return t.hover(p, { badge: 'Wheel' }).then(function (q) {
                        var i = 0;
                        return new Promise(function (res) {
                            (function spin() {
                                if (i++ >= 3) return res();
                                cv.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true,
                                    view: window, clientX: q.x, clientY: q.y, deltaY: -100, deltaMode: 0 }));
                                setTimeout(spin, 150);
                            })();
                        });
                    });
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function (mem) {
                var d = s3dDebug();
                if (d && !d.webgl) return _t('Without WebGL here, the panel still places each screen.');
                var c = A()._s3dCameraState && A()._s3dCameraState();
                if (!c || mem.from == null || mem.dist == null) return null;
                var turned = Math.abs(camAngle(c) - mem.from);
                return turned > 5 && camDist(c) < mem.dist
                    ? _t('The camera turned around {screen}, then the wheel zoomed in toward it.', { screen: wall2().name }) : null;
            }
        },
        // The handles on the selected screen: the X arrow dragged with Ctrl
        // held, two 6 in steps along the stage.
        s3dHandles: {
            since: '1.7.0',
            target: '#s3d-tool-move', ring: ['#s3d-tool-move', '#s3d-tool-rotate'], place: 'bottom', title: _tk('Move with the handles'),
            avoid: [function () { var h = s3dHandles(); return h && h.grips && h.grips.x ? { x: h.grips.x[0], y: h.grips.x[1] } : null; }],
            body: _tk('Drag a colored arrow to slide the screen along one axis, or a square between two to move it on that plane; Ctrl (Cmd on a Mac) snaps to 6 in. E shows rings that turn it, W the arrows again.'),
            before: function () {
                return open3d().then(function () {
                    only(wall2());
                    var a = A();
                    if (a._s3dSetTool) a._s3dSetTool('move');
                    return T.wait(function () {
                        var h = s3dHandles(), w2 = wall2();
                        return h && h.shown && w2 && h.ids.indexOf(w2.id) >= 0 && h.grips.x ? h : null;
                    }, 4000);
                });
            },
            act: function (t) {
                var d = s3dDebug();
                if (!d || !d.webgl) return t.pause(PACE.rest);
                var h = s3dHandles(), a = A();
                if (!h || !h.grips || !h.grips.x) throw new Error('the handles are not drawn');
                t.mem.x = Number(a._s3dPlacementOf(wall2()).x);
                // two 6 in steps past the point of the arrow gripped
                var reach = h.perPx * h.gripPx + 2 * 152.4;
                var end = a._s3dDebugWhere([h.pivot[0] + reach, h.pivot[1], h.pivot[2]]);
                return stageDrag(t, { x: h.grips.x[0], y: h.grips.x[1] }, { x: end[0], y: end[1] },
                                 { ctrlKey: true }, 'Ctrl').then(function () {
                    return t.wait(function () {
                        var x = placed(wall2()).x;
                        return x != null && x !== t.mem.x;
                    }, 2000);
                });
            },
            check: function (mem) {
                var d = s3dDebug();
                if (d && !d.webgl) return _t('Without WebGL here, the X, Y and Z fields move the screen the same way.');
                var x = placed(wall2()).x;
                if (x == null || Math.abs(x - mem.x - 304.8) > 0.01) return null;
                return _t('{screen} slid 1 ft along X, in two snapped steps of 6 in.', { screen: wall2().name });
            }
        },
        // G and R from the keyboard (app-stage3d-handles.js): G, Z to lock
        // the move toward the audience, 1 typed, Enter. DEMO WALL 2 steps
        // 1 ft downstage in one undo step.
        s3dKeys: {
            since: '1.7.0',
            target: '#s3d-view', place: 'left', title: _tk('Move from the keyboard'),
            avoid: [function () { return stagePoint(wall2()); }],
            body: _tk('Press G to move the selected screens with the mouse, or R to turn them. X, Y or Z locks an axis, a typed figure sets it, Enter keeps it and Esc puts it back.'),
            before: function () {
                return open3d().then(function () {
                    only(wall2());
                    var a = A();
                    if (a._s3dUnits && a._s3dUnits() !== 'ft') a._s3dSetUnits('ft');
                });
            },
            act: function (t) {
                var d = s3dDebug();
                if (!d || !d.webgl) return t.pause(PACE.rest);
                var a = A(), w2 = wall2();
                t.mem.z = a._s3dShownOf(w2, a._s3dPlacementOf(w2)).z;
                var press = function (key) {
                    keyEvent('keydown', window, key);
                    keyEvent('keyup', window, key);
                    return t.pause(PACE.acted);
                };
                var at = stagePoint(w2);
                return (at ? t.hover(at, { badge: 'G' }) : Promise.resolve()).then(function () {
                    return press('g');
                }).then(function () { return press('z'); }).then(function () {
                    return press('1');
                }).then(function () { return press('Enter'); }).then(function () {
                    return t.wait(function () {
                        var w = wall2();
                        return Math.abs(a._s3dShownOf(w, a._s3dPlacementOf(w)).z - t.mem.z - 304.8) < 0.01;
                    }, 2000);
                });
            },
            check: function (mem) {
                var d = s3dDebug();
                if (d && !d.webgl) return _t('Without WebGL here, the X, Y and Z fields move the screen the same way.');
                var a = A(), w2 = wall2();
                var z = w2 ? a._s3dShownOf(w2, a._s3dPlacementOf(w2)).z : null;
                if (z == null || mem.z == null || Math.abs(z - mem.z - 304.8) > 0.01) return null;
                return _t('G, Z, 1, Enter: {screen} stepped 1 ft toward the audience in one undo step.', { screen: w2.name });
            }
        },
        // The gentle bends come from the Header/Footer tab, by hand or, as
        // here, from the Curve (the riggingCurve step left
        // DEMO WALL curved): the 3D panel shows it as it stands, read only,
        // with a link to its settings on the Header/Footer tab.
        s3dCurve: {
            since: '1.7.0',
            target: '#s3d-curve-info', ring: ['#s3d-curve-info', '#s3d-curve-edit'], place: 'right', title: _tk('The Curve in 3D'),
            body: _tk('The bends set on the {Header/Footer} tab, by the {Curve} or by hand, show here as they stand. Curve settings opens it for this screen.'),
            before: function () { return open3d().then(function () { only(wall()); }); },
            act: function (t) {
                return t.spot($('#s3d-curve-info')).then(function () { return t.pause(PACE.opened); });
            },
            check: function () {
                var a = A(), w = wall(), info = $('#s3d-curve-info');
                var text = info ? info.textContent : '';
                if (!w || !a.currentLayer || a.currentLayer.id !== w.id || !/\d/.test(text)) return null;
                return _t('{screen} stands curved by its {curve}', { screen: w.name, curve: text });
            }
        },
        // A rotation field's right-click: +90 turns DEMO WALL 2 a quarter,
        // Reset stands it square again, so the steps after find it as it was.
        s3dYaw: {
            since: '1.7.0',
            target: '#s3d-yaw', ring: ['#s3d-pitch', '#s3d-roll'], place: 'right', title: _tk('Turn the screen'),
            avoid: ['#s3d-field-menu'],
            body: _tk('Drag {Pitch}, {Yaw} or {Roll}, or type an angle; their colors match the rings in the view. Right-click one for +90, -90 and {Reset}.'),
            before: function () { return open3d().then(function () { only(wall2()); }); },
            act: function (t) {
                var yaw = function () { return Number(placed(wall2()).yaw) || 0; };
                t.mem.yaw = yaw();
                var menu = function () {
                    return t.hover('#s3d-yaw', { badge: 'Right-click' }).then(function (p) {
                        var f = $('#s3d-yaw').closest('.s3d-field');
                        ripple(p.x, p.y);
                        f.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window,
                            clientX: p.x, clientY: p.y, button: 2 }));
                        return t.wait(function () { return $('#s3d-field-menu'); }, 2000);
                    });
                };
                return menu().then(function (m) {
                    if (!m) throw new Error('the rotation menu did not open');
                    return t.click('#s3d-field-menu [data-s3d-menu="+90"]');
                }).then(function () {
                    return t.wait(function () { return Math.abs(yaw() - t.mem.yaw - 90) < 0.01; }, 2000);
                }).then(function (ok) {
                    t.mem.turned = !!ok;
                    return t.pause(PACE.acted).then(menu);
                }).then(function (m) {
                    if (!m) throw new Error('the rotation menu did not open');
                    return t.click('#s3d-field-menu [data-s3d-menu="reset"]');
                }).then(function () {
                    return t.wait(function () { return Math.abs(yaw()) < 0.01; }, 2000);
                });
            },
            check: function (mem) {
                var yaw = Number(placed(wall2()).yaw) || 0;
                return mem.turned && Math.abs(yaw) < 0.01
                    ? _t('{screen} turned a quarter with +90, and {Reset} stood it square again.', { screen: wall2().name }) : null;
            }
        },
        s3dCamera: {
            since: '1.7.0',
            target: '#s3d-toolbar', place: 'bottom', title: _tk('Camera views'),
            avoid: ['[data-s3d-view="top"]', '[data-s3d-view="iso"]'],
            body: _tk('The bar over the view looks from the {Front}, {Back}, {Left}, {Right}, {Top @@ view} or {Iso} (keys 1 to 6), in {Perspective} or {Orthographic}. {Home} goes back to the starting view.'),
            before: function () { return open3d().then(function () { only(wall2()); }); },
            act: function (t) {
                return t.click('[data-s3d-view="top"]', { rest: PACE.acted }).then(function () {
                    return t.wait(s3dLanded, 3000);
                }).then(function () {
                    var c = A()._s3dCameraState();
                    t.mem.top = !!c && c.position[1] - c.target[1] > Math.abs(c.position[2] - c.target[2]) * 10;
                    return t.click('[data-s3d-view="iso"]', { rest: PACE.acted });
                }).then(function () {
                    return t.wait(s3dLanded, 3000);
                });
            },
            check: function (mem) {
                var c = A()._s3dCameraState && A()._s3dCameraState();
                if (!c || !mem.top) return null;
                var iso = c.position[0] > c.target[0] && c.position[1] > c.target[1] && c.position[2] > c.target[2];
                return iso ? _t('{Top @@ view}, then {Iso}: the stage seen from above and to one side.') : null;
            }
        },
        // Frame and focus: a double-click on DEMO WALL 2 turns the camera
        // to it and fills the view with it.
        s3dFocus: {
            since: '1.7.0',
            target: '#s3d-view', place: 'left', title: _tk('Frame and focus'),
            avoid: [function () { return stagePoint(wall2()); }],
            body: _tk('Double-click a screen to focus the camera on it, or press F to frame the selected screens. {Home} goes back to the starting view.'),
            before: function () { return open3d().then(function () { only(wall2()); }); },
            act: function (t) {
                var d = s3dDebug();
                if (!d || !d.webgl) return t.pause(PACE.rest);
                var at = stagePoint(wall2()), cv = $('#s3d-canvas');
                if (!at || !cv) throw new Error('the 3D view is not drawn');
                return t.hover(at, { badge: 'Double-click' }).then(function (p) {
                    ripple(p.x, p.y);
                    cv.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window,
                        clientX: p.x, clientY: p.y, button: 0, detail: 2 }));
                    return t.wait(function () { return s3dLanded() && A()._s3dCameraState(); }, 3000);
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function () {
                var d = s3dDebug();
                if (d && !d.webgl) return _t('Without WebGL here, the panel still places each screen.');
                var c = A()._s3dCameraState && A()._s3dCameraState();
                var me = d && d.screens.find(function (s) { return s.id === wall2().id; });
                if (!c || !me || !me.world || !s3dLanded()) return null;
                var mid = [0, 1, 2].map(function (i) { return (me.world.min[i] + me.world.max[i]) / 2; });
                var off = Math.hypot(c.target[0] - mid[0], c.target[1] - mid[1], c.target[2] - mid[2]);
                return off < 1 ? _t('The camera turned to {screen} and framed it.', { screen: wall2().name }) : null;
            }
        },
        // The Header/Footer tab's bars stand over DEMO WALL on the stage
        // (its header bars came from the Auto step); Bars hides and shows
        // them. The switch is set on first, so a Go to finds them up.
        s3dBars: {
            since: '1.7.0',
            target: '#s3d-bars', place: 'bottom', title: _tk('Header and footer bars'),
            avoid: ['#s3d-bars', function () { return stagePoint(wall()); }],
            body: _tk('The bars from the {Header/Footer} tab stand over each wall here too, in its colors, each with its size. {Bars} hides them and shows them again.'),
            before: function () {
                return open3d().then(function () {
                    var a = A();
                    if (a._s3dState().bars === false) a._s3dSetBars(true);
                });
            },
            act: function (t) {
                return t.click('#s3d-bars', { rest: PACE.acted }).then(function () {
                    t.mem.hid = A()._s3dState().bars === false;
                    return t.click('#s3d-bars', { rest: PACE.acted });
                }).then(function () {
                    return t.wait(function () { return A()._s3dState().bars === true; });
                });
            },
            check: function (mem) {
                var d = s3dDebug(), w = wall();
                var me = d && w ? d.screens.find(function (s) { return s.id === w.id; }) : null;
                var head = me ? me.bars.find(function (r) { return r.row === 'header'; }) : null;
                if (!mem.hid || !head || !head.shown || !d.bars) return null;
                return _t('DEMO WALL carries {n} header bars on the stage, {bars} panels. {Bars} hid them and brought them back.',
                    { n: head.bars.length, bars: head.bars.join(' + ') });
            }
        },
        // Corners on the 3D tab are 90 degrees, Interior or Exterior (owner,
        // 2026-11-10), the Header/Footer tab's own riggingCorners. Add
        // corners is off until turned on (owner, 2026-11-18), so the step
        // turns it on first; then a click on the seam between panels 3 and
        // 4 of DEMO WALL 2 sets an Interior corner, and None takes it off
        // again, so the wall is as it was.
        s3dCorner: {
            since: '1.7.0',
            target: '#s3d-view', place: 'left', title: _tk('90&deg; corners'),
            avoid: ['#s3d-corner-pop', '#s3d-corners', function () {
                var w2 = wall2(), at = w2 && A()._s3dDebugSpot ? A()._s3dDebugSpot(w2.id, 3.5) : null;
                return at ? { x: at[0], y: at[1] } : null;
            }],
            body: _tk('Turn on {Add corners}, then click a seam or the middle of a panel on the selected screen for a 90&deg; corner, {Interior} or {Exterior}. It is the same corner the {Header/Footer} tab sets.'),
            before: function () {
                return open3d().then(function () {
                    only(wall2());
                    // off, so the step shows the switch being turned on
                    var a = A();
                    if (a._s3dState().corners) a._s3dSetCorners(false);
                });
            },
            act: function (t) {
                var d = s3dDebug();
                if (!d || !d.webgl) return t.pause(PACE.rest);
                var corners = function () { var w = wall2(); return (w && Array.isArray(w.riggingCorners)) ? w.riggingCorners : []; };
                var popUp = function () { var p = $('#s3d-corner-pop'); return p && !p.hidden ? p : null; };
                var pick = function () {
                    var at = A()._s3dDebugSpot(wall2().id, 3.5);
                    if (!at) throw new Error('the seam is not in the view');
                    return stagePress(t, { x: at[0], y: at[1] }).then(function () { return t.wait(popUp, 2000); });
                };
                var turnOn = A()._s3dState().corners ? Promise.resolve()
                    : t.click('#s3d-corners', { rest: PACE.acted });
                return turnOn.then(function () {
                    return t.wait(function () { return A()._s3dState().corners === true; }, 2000);
                }).then(function (on) {
                    t.mem.on = !!on;
                    return pick();
                }).then(function (pop) {
                    if (!pop) throw new Error('the corner picker did not open');
                    return t.click('#s3d-corner-pop [data-s3d-corner="interior"]');
                }).then(function () {
                    return t.wait(function () {
                        var c = corners();
                        return c.length === 1 && c[0].at === 3.5 && c[0].side === 'interior';
                    }, 4000);
                }).then(function (ok) {
                    t.mem.corner = !!ok;
                    // the stage folds the wall, then the seam is found again
                    return t.wait(function () {
                        var e = (s3dDebug() || { screens: [] }).screens.find(function (s) { return s.id === wall2().id; });
                        return e && e.world && e.world.max[2] - e.world.min[2] > 100;
                    }, 3000);
                }).then(function () {
                    return t.pause(PACE.acted).then(pick);
                }).then(function (pop) {
                    if (!pop) throw new Error('the corner picker did not open');
                    return t.click('#s3d-corner-pop [data-s3d-corner="none"]');
                }).then(function () {
                    return t.wait(function () { return corners().length === 0; }, 4000);
                }).then(function () {
                    // off again, so the guides after this one start with it off
                    A()._s3dSetCorners(false);
                });
            },
            check: function (mem) {
                var d = s3dDebug();
                if (d && !d.webgl) return _t('Without WebGL here, corners are set under {Corners} on the {Header/Footer} tab.');
                var w2 = wall2();
                var none = !w2 || !Array.isArray(w2.riggingCorners) || !w2.riggingCorners.length;
                return mem.on && mem.corner && none
                    ? _t('With {Add corners} on, {screen} took an {Interior} 90° corner between panels 3 and 4, and {None} took it off again.', { screen: w2.name }) : null;
            }
        },
        // One screen of a group moves alone in 3D when it is picked in the
        // Screens list, as on Pixel Map (1.7.0, #125; the owner, 2026-11-24:
        // "3D follows the list pick"). The demo walls are grouped for the
        // step, DEMO WALL 2's row is clicked and Z takes it 2 ft toward the
        // audience and back while DEMO WALL stays. The walls stay grouped,
        // the note in view: only Output to Display follows in this guide,
        // and no later guide's demo show is built with this step
        // (THREED_ONLY).
        s3dGroupMember: {
            since: '1.7.0',
            target: '#s3d-scope', ring: ['#s3d-scope', '#s3d-z'], place: 'right', title: _tk('Move one screen of a group'),
            avoid: ['#layers-list', '#s3d-z'],
            body: _tk('Press {This screen}, or click one screen of the group in the {Screens} list, and X, Y, Z, the turn and a drag move that screen alone. Press {Group} and they move the whole wall from its middle.'),
            before: function () {
                return open3d().then(function () {
                    var a = A(), w = wall(), w2 = wall2();
                    if (!w || !w2) return null;
                    if (a.getGroupOfLayer(w2) && a.getGroupOfLayer(w2) === a.getGroupOfLayer(w)) return null;
                    a.setSelectedLayersByIds([w.id, w2.id], w.id);
                    return a.groupSelectedLayers();
                }).then(function () {
                    only(wall());
                });
            },
            act: function (t) {
                var a = A();
                var w = wall(), w2 = wall2(), g = w2 ? a.getGroupOfLayer(w2) : null;
                if (!w || !g) return Promise.reject(new Error('the demo walls are not grouped'));
                var byId = function (id) { return screens().find(function (l) { return l.id === id; }) || null; };
                var z = function (l) { return l ? a._s3dShownOf(l, a._s3dPlacementOf(l)).z : null; };
                t.mem.group = g.id;
                t.mem.one = w2.id;
                t.mem.other = w.id;
                t.mem.otherAt = JSON.stringify(a._s3dPlacementOf(w));
                t.mem.home = z(w2);
                var picked = function () {
                    var l = a._listPickedMember ? a._listPickedMember() : null;
                    return l && l.id === t.mem.one;
                };
                var open = a.isGroupExpanded(g.id) ? Promise.resolve()
                    : t.click('#layers-list .screen-group[data-group-id="' + g.id + '"] .screen-group-toggle');
                return open.then(function () {
                    return t.wait(function () { return $(layerRow(byId(t.mem.one))); });
                }).then(function (row) {
                    if (!row) throw new Error('the group did not open in the list');
                    return t.click(layerRow(byId(t.mem.one)));
                }).then(function () {
                    return t.wait(function () {
                        var n = $('#s3d-group-note');
                        return picked() && n && !n.hidden && n.dataset.groupMove === 'one';
                    }, 2000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the screen was not picked on its own');
                    // the switch over the figures makes the same pick
                    return t.click('#s3d-scope-group');
                }).then(function () {
                    return t.wait(function () { return !picked() && $('#s3d-group-note').dataset.groupMove === 'group'; }, 2000);
                }).then(function (ok) {
                    if (!ok) throw new Error('Group did not take the whole wall');
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.click('#s3d-scope-one');
                }).then(function () {
                    return t.wait(function () { return picked() && $('#s3d-group-note').dataset.groupMove === 'one'; }, 2000);
                }).then(function (ok) {
                    if (!ok) throw new Error('This screen did not pick the screen');
                    t.mem.note = $('#s3d-group-note').textContent;
                    t.mem.text = $('#s3d-z').value;
                    return t.type('#s3d-z', (Number(t.mem.text) + 2).toFixed(2));
                }).then(function () {
                    return t.wait(function () { return Math.abs(z(byId(t.mem.one)) - t.mem.home - 609.6) < 2; }, 2000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the screen did not move');
                    t.mem.moved = JSON.stringify(a._s3dPlacementOf(byId(t.mem.other))) === t.mem.otherAt;
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.type('#s3d-z', t.mem.text);
                }).then(function () {
                    return t.wait(function () { return Math.abs(z(byId(t.mem.one)) - t.mem.home) < 2; }, 2000);
                }).then(function (ok) {
                    if (!ok) throw new Error('the screen did not go back');
                    return t.pause(PACE.acted);
                });
            },
            check: function (mem) {
                var a = A();
                var one = screens().find(function (l) { return l.id === mem.one; });
                var other = screens().find(function (l) { return l.id === mem.other; });
                if (!one || !other || !mem.moved || !mem.note) return null;
                if (JSON.stringify(a._s3dPlacementOf(other)) !== mem.otherAt) return null;
                return _t('{one} moved 2 ft toward the audience and back on its own; {other} stayed where it stood.', { one: one.name, other: other.name });
            }
        },
        // Export pressed on the 3D tab (1.7.0, app-stage3d-png.js): the
        // Export dialog on 3D PNG, Front picked, the file named in the
        // preview, then Cancel. Nothing is saved.
        s3dPng: {
            since: '1.7.0',
            target: '#btn-export', place: 'bottom', title: _tk('A picture of the stage'),
            avoid: ['#btn-export', '#export-3d-png-section', '#export-preview', '#export-cancel'],
            body: _tk('On the {3D} tab, {Export} opens on {3D} PNG: a picture of the stage from the current view or a preset like {Front} or {Top @@ view}, at the size you pick. The selection and the handles are left out.'),
            before: function () { closeExport(); return open3d(); },
            act: function (t) {
                return t.click('#btn-export').then(function () {
                    return t.wait(function () { var f = $('#export-format'); return exportOpen() && f && f.value === 'png-3d'; });
                }).then(function (ok) {
                    if (!ok) throw new Error('the Export dialog did not open on 3D PNG');
                    return t.spot($('#export-3d-png-section')).then(function () { return t.pause(PACE.opened); });
                }).then(function () {
                    return t.select('#export-3d-png-view', 'front');
                }).then(function () {
                    return t.wait(function () { var p = $('#export-preview'); return p && /_3D_Front\.png/.test(p.textContent) ? p : null; });
                }).then(function (p) {
                    if (!p) throw new Error('the preview did not name the Front picture');
                    t.mem.file = p.textContent;
                    return t.spot(p).then(function () { return t.pause(PACE.opened); });
                }).then(function () {
                    return t.click('#export-cancel');
                }).then(function () {
                    return t.wait(function () { return !exportOpen(); });
                });
            },
            check: function (mem) {
                return mem.file && !exportOpen()
                    ? _t('The {Front} view would save as {file}; {Cancel} closed the dialog and nothing was saved.', { file: mem.file.replace(/\s*\([^)]*\)\s*$/, '') }) : null;
            },
            after: function () { closeExport(); }
        },
        outputOpen: {
            since: '1.7.0',
            window: 'output',
            // The button beside Preferences (Matt, 2026-11-17); View >
            // Output to Display does the same.
            target: '#btn-output-display', place: 'bottom', title: _tk('Output to Display'),
            avoid: ['#btn-output-display'],
            body: _tk('{Output to Display}, next to {Preferences}, sends a canvas full screen to another display, live. Pick the canvas, view and display, then {Open output}; open one for each display you need.'),
            before: function () { closeOutput(); },
            act: function (t) {
                // Up already on a Back from the next step, which shares it.
                var open = outputOpen() ? Promise.resolve() : t.click('#btn-output-display').then(function () {
                    return t.wait(outputOpen);
                }).then(function (up) {
                    if (!up) throw new Error('Output to Display did not open');
                });
                return open.then(function () {
                    return t.spot($('#output-display-modal .modal-content')).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                if (!outputOpen()) return null;
                var note = $('#output-display-note');
                return _t('Pick the canvas and the view, then {Open output}.') + (note && note.textContent ? ' ' + note.textContent : '');
            },
            after: closeOutput
        },
        outputChoices: {
            since: '1.7.0',
            window: 'output',
            target: '#output-display-view', ring: ['#output-display-view', '#output-display-note'],
            place: 'right', title: _tk('The view, at 1:1'),
            avoid: ['#output-display-view', '#output-display-note'],
            body: _tk('Every tab but {3D} can go out, at 1:1: one canvas pixel per display pixel from the top-left corner. Unused canvas stays black, and a canvas bigger than the display is not sent.'),
            before: function () {
                var a = A();
                if (!outputOpen() && a && typeof a.openOutputDisplayDialog === 'function') a.openOutputDisplayDialog();
            },
            act: function (t) {
                return t.spot($('#output-display-modal .modal-content')).then(function () {
                    return t.select('#output-display-view', 'idm');
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function () {
                var c = outputChoice();
                if (!outputOpen() || !c || c.view !== 'idm') return null;
                var note = $('#output-display-note');
                return _t('The {IDM Locator} is picked.') + (note && note.textContent ? ' ' + note.textContent : '');
            },
            after: closeOutput
        },
        idmOpen: {
            since: '1.7.0',
            target: '[data-mode="idm"]', place: 'bottom', title: _tk('The IDM Locator tab'),
            body: _tk('The {IDM Locator} fills every screen with one solid color, so a dead pixel or a bad module stands out on the wall.'),
            before: function () { closeOutput(); },
            act: function (t) {
                return t.click('[data-mode="idm"]').then(function () {
                    only(wall2());
                    frameWalls();
                    return t.pause(PACE.opened);
                });
            },
            check: function () {
                var bar = $('#idm-toolbar');
                return mode() === 'idm' && bar && !bar.hidden
                    ? _t('Every screen is one solid field; the marking tools sit over the view.') : null;
            }
        },
        idmModules: {
            since: '1.7.0',
            target: '#idm-modules-x', ring: ['#idm-modules-x', '#idm-modules-y'], place: 'right', title: _tk('Modules in a cabinet'),
            avoid: ['#idm-modules-x', '#idm-modules-y'],
            body: _tk('Type how many modules make up one cabinet, across and down. Here each cabinet of DEMO WALL 2 is 2 &times; 2.'),
            before: openIdm,
            act: function (t) {
                return t.type('#idm-modules-x', '2').then(function () {
                    return t.type('#idm-modules-y', '2');
                }).then(function () {
                    return t.wait(function () { var i = wall2().idm; return i && i.modulesX === 2 && i.modulesY === 2; });
                });
            },
            check: function () {
                var i = wall2().idm;
                if (!i || i.modulesX !== 2 || i.modulesY !== 2) return null;
                var size = $('#idm-module-size');
                return _t('Four modules a cabinet.') + (size && size.textContent ? ' ' + size.textContent + '.' : '');
            }
        },
        idmMarkColor: {
            since: '1.7.0',
            target: '#idm-style-color', place: 'bottom', title: _tk('Mark a bad module'),
            avoid: ['#idm-style-color', function () { return modulePoint(wall2(), MARK_COLOR); }],
            body: _tk('With the color mark picked in the toolbar, click a module to fill it with the mark color. Click it again to clear it.'),
            before: openIdm,
            act: function (t) {
                return t.click('#idm-style-color').then(function () {
                    return clickModule(t, wall2(), MARK_COLOR);
                });
            },
            check: function () {
                var m = idmMarks(wall2())[MARK_COLOR];
                return m && m.style === 'color' ? _t('Marked: {module}.', { module: idmText(wall2(), MARK_COLOR) }) : null;
            }
        },
        idmMarkX: {
            since: '1.7.0',
            target: '#idm-style-x', place: 'bottom', title: _tk('Mark with an X'),
            avoid: ['#idm-style-x', function () { return modulePoint(wall2(), MARK_X); }],
            body: _tk('Pick X and the next mark draws an X corner to corner instead. Each mark keeps its own style and color.'),
            before: openIdm,
            act: function (t) {
                return t.click('#idm-style-x').then(function () {
                    return clickModule(t, wall2(), MARK_X);
                });
            },
            check: function () {
                var m = idmMarks(wall2())[MARK_X];
                return m && m.style === 'x' ? _t('An X on {module}.', { module: idmText(wall2(), MARK_X) }) : null;
            }
        },
        idmField: {
            since: '1.7.0',
            target: '.idm-swatches', ring: ['.idm-swatches', '.idm-seg'], place: 'right', title: _tk('The field and its borders'),
            avoid: ['[data-idm-field="#ff0000"]', '[data-idm-border="lines"]'],
            body: _tk('Pick the field: white, red, green, blue or your own. {Lines} draws every module edge as a thin line in the field&rsquo;s own color, never black.'),
            before: openIdm,
            act: function (t) {
                return t.click('[data-idm-field="#ff0000"]').then(function () {
                    return t.click('[data-idm-border="lines"]');
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function () {
                var f = idmField();
                return f.color === '#ff0000' && f.border === 'lines'
                    ? _t('A red field with {Lines} borders, in the app and on the wall output.') : null;
            }
        },
        idmModuleIds: {
            since: '1.7.0',
            target: '#idm-module-ids', place: 'right', title: _tk('Module ID'),
            body: _tk('{Module ID} labels every module in the {Cabinet ID} style, A1 B1 / A2 B2, starting again in each cabinet.'),
            before: openIdm,
            act: function (t) {
                return t.click('#idm-module-ids').then(function () {
                    return t.wait(function () { return idmField().moduleIds === true; });
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function () {
                return idmField().moduleIds === true ? _t('Every module carries its label; the list names marks the same way.') : null;
            }
        },
        idmColors: {
            since: '1.7.0',
            target: '.idm-colors', place: 'right', title: _tk('Your own colors'),
            avoid: ['#idm-label-color', '[data-idm-auto="labelColor"]'],
            body: _tk('Each color that is on the wall right now has a row: pick a color by hand, and {Default} puts back the field&rsquo;s own color at a lower level.'),
            before: openIdm,
            act: function (t) {
                return t.select('#idm-label-color', '#ffff00').then(function () {
                    t.mem.set = idmField().labelColor;
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.click('[data-idm-auto="labelColor"]');
                }).then(function () {
                    var el = document.activeElement;
                    if (el && el.blur) el.blur();
                    return t.wait(function () { return !idmField().labelColor; });
                });
            },
            check: function (mem) {
                return mem.set === '#ffff00' && !idmField().labelColor
                    ? _t('The {Module ID} labels went yellow, then back to {Default}.') : null;
            }
        },
        idmHighlight: {
            since: '1.7.0',
            target: '#idm-hl-readout', ring: ['#idm-hl-readout', '#idm-pad'], place: 'right', title: _tk('Point with the arrow keys'),
            avoid: [function () { return modulePoint(wall2(), MARK_KEYS); }],
            body: _tk('The arrow keys move an outline from module to module, in the view and on the wall; hold one to speed along. Tap Space to mark it; hold Space and drag to pan.'),
            before: function () {
                openIdm();
                var a = A();
                if (a && a._idmHl && a._idmHl()) a._idmClearHighlight();
            },
            act: function (t) {
                var a = A(), w2 = wall2();
                var el = document.activeElement;
                if (el && el.blur) el.blur();
                var keys = [['ArrowRight', 'Right arrow'], ['ArrowRight', 'Right arrow'],
                            ['ArrowRight', 'Right arrow'], ['ArrowDown', 'Down arrow'], [' ', 'Space']];
                return keys.reduce(function (chain, k) {
                    return chain.then(function () {
                        var hl = a._idmHl();
                        var at = hl ? modulePoint(w2, hl.key) : modulePoint(w2, '0,0,0,0');
                        return t.hover(at, { badge: k[1] });
                    }).then(function () {
                        t.key(k[0], {}, document.body);
                        return t.pause(PACE.rest);
                    });
                }, Promise.resolve()).then(function () {
                    return t.wait(function () { return !!idmMarks(wall2())[MARK_KEYS]; });
                }).then(function () { return t.pause(PACE.rest); });
            },
            check: function () {
                var a = A(), hl = a._idmHl && a._idmHl();
                if (!hl || hl.key !== MARK_KEYS || !idmMarks(wall2())[MARK_KEYS]) return null;
                return _t('Highlighted and marked: {module}.', { module: idmText(wall2(), MARK_KEYS) });
            }
        },
        idmPointer: {
            since: '1.7.0',
            target: '#idm-pointer', place: 'right', title: _tk('Your mouse on the wall'),
            avoid: ['#idm-pointer', function () { return modulePoint(wall2(), MARK_COLOR); }],
            body: _tk('With {Show mouse on wall} on, your mouse shows as an arrow on the wall output, so the crew sees where you point. Turn it off to keep the wall clean.'),
            before: openIdm,
            act: function (t) {
                var a = A();
                var on = a && a._idmState().pointerOn ? Promise.resolve() : t.click('#idm-pointer');
                return on.then(function () {
                    var pt = modulePoint(wall2(), MARK_COLOR);
                    if (!pt) throw new Error('the module is not on the view');
                    return t.hover(pt).then(function () {
                        // the mouse travels over the canvas, as a real one does
                        return t.canvasGlide({ x: pt.x + 6, y: pt.y + 4 }, { buttons: 0 }, 120);
                    });
                }).then(function () {
                    return t.wait(function () { var st = A()._idmState(); return st.pointerOn && st.pointer; });
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function () {
                var st = A()._idmState();
                return st.pointerOn && st.pointer ? _t('The arrow follows your mouse on the wall output of this canvas.') : null;
            }
        },
        idmController: {
            since: '1.7.0',
            target: '#idm-pad-help', place: 'right', title: _tk('Walk the wall with a controller'),
            body: _tk('Pair a PlayStation or Xbox controller with this computer: the D-pad steps one module at a time, A or Cross marks and a PlayStation touchpad glides the highlight. This list of its buttons shows while one is connected.'),
            // No controller in a guide: the list is shown as it shows with one.
            before: function () {
                openIdm();
                var a = A();
                if (a && typeof a._idmPadPreviewHelp === 'function') a._idmPadPreviewHelp(true);
            },
            act: function (t) {
                return t.wait(function () { var c = $('#idm-pad-help'); return c && !c.hidden ? c : null; }).then(function (c) {
                    return t.spot(c).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                var c = $('#idm-pad-help');
                return c && !c.hidden ? _t('B or Circle undoes, Y or Triangle goes to the next screen on this canvas and View or Share to the next canvas; the touchpad speed is set here.') : null;
            },
            after: function () {
                var a = A();
                if (a && typeof a._idmPadPreviewHelp === 'function') a._idmPadPreviewHelp(false);
            }
        },
        // The fiber patch page's QR code (1.8.0, app-fiber-phone.js): from
        // the box's Fiber section, the code goes to the fiber its link is on.
        fiberPhone: {
            since: '1.8.0',
            target: function () { var b = box(); return b ? '[data-lrd-field="fiber-phone-' + b.id + '"]' : '#hardware-dock-body .hw-dock-fiber-phone'; },
            place: 'top', title: _tk('Patch fiber with a phone'),
            avoid: ['#hardware-dock-body .hw-dock-fiber-phone', '#idm-phone-modal .modal-content'],
            body: _tk('{Patch on a phone}, here or on the {Fiber Plan} tab, shows a QR code to scan on the same network. A phone at each end checks off every plug, live on both phones and here, and holding a row marks a strand bad.'),
            before: function () { switchView('data-flow'); closePopover(); closeIdmPhone(); openBoxSheet(); },
            act: function (t) {
                var b = box();
                if (!b) throw new Error('no breakout box on the processor');
                var open = '[data-lrd-field="fiber-phone-' + b.id + '"]';
                return t.wait(function () { return $(open); }).then(function (el) {
                    if (!el) throw new Error('the box is on no fiber');
                    return t.click(open);
                }).then(function () {
                    // the address comes from the server: the code shows once it is in
                    return t.wait(function () {
                        var body = $('#idm-phone-modal .idm-phone-body');
                        return idmPhoneOpen() && body && !body.hasAttribute('aria-busy') ? body : null;
                    });
                }).then(function () {
                    return t.spot($('#idm-phone-modal .modal-content')).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                var bl = boxLink();
                if (!bl || !idmPhoneOpen() || $('#idm-phone-title').textContent !== _t('Patch on a phone')) return null;
                var url = $('#idm-phone-url'), note = $('#idm-phone-note');
                if (url && url.textContent) {
                    return _t('The code opens {cable} on a phone, at {address}.', { cable: bl.cable.name || 'TAC A', address: url.textContent });
                }
                return note && !note.hidden && note.textContent ? note.textContent : null;
            },
            after: function () { closeIdmPhone(); closeBoxSheet(); }
        },
        // The Fiber Plan tab (1.8.0, app-fiber-plan.js): the show's LED
        // fiber drawn from the Data tab's hardware. The Data guide's last
        // practice steps, on the demo show as the steps before hand it over:
        // the tab opened, the breakout box's bare backup input given a
        // fiber by a drag, a location added and a run dragged through it
        // (a barrel there), then Auto patch for every input left bare.
        // Each step names `fpStep`; the last of the run puts the Data tab
        // back (leaveFiberPlan).
        fiberPlanTab: {
            fpStep: true,
            since: '1.8.0',
            target: '.view-tab[data-mode="fiber-plan"]', place: 'bottom', title: _tk('The Fiber Plan tab'),
            body: _tk('{Fiber Plan} draws the show&rsquo;s LED fiber from the {Data} tab&rsquo;s hardware: the processors on the left, a bubble for each fiber cable, and the boxes and screens they feed on the right.'),
            before: function () { closePopover(); hideMenus(); leaveFiberPlan(); },
            act: function (t) {
                return t.click('.view-tab[data-mode="fiber-plan"]').then(function () {
                    return t.wait(fpReady, 8000);
                }).then(function (st) {
                    if (!st) throw new Error('the Fiber Plan did not draw');
                    return t.spot($('#fp-canvas')).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                var st = fpReady(), a = A();
                if (!st) return null;
                var m = st.model;
                var procs = m.procs.filter(function (p) { return !p.backup; }).length;
                var bare = a._fpUnpatched().length;
                var v = { n: procs, boxes: m.boxes.length, cables: a.getFiberCables().length, bare: bare };
                return bare ? _t('{n} processors, {boxes} breakout boxes and {cables} cables, drawn live; {bare} box inputs have no fiber yet.', v)
                    : _t('{n} processors, {boxes} breakout boxes and {cables} cables, drawn live.', v);
            },
            after: function (next) { if (!next || !next.fpStep) leaveFiberPlan(); }
        },
        // A drag from an output to the box input it feeds opens Add fiber
        // with the show's first fiber that has the strands picked (_fpConnect,
        // _fpOpenAddFiber): the breakout box's backup input, bare since the
        // backup processor went in, goes on TAC A beside the main link. The
        // hand goes round the fibers' bubbles: crossing one would take that
        // fiber as the run's (_fpTrackVia).
        fiberPlanPatch: {
            fpStep: true,
            since: '1.8.0',
            target: function () { var l = fpBackupLink(); return l ? fpDot(l.out) : '#fp-canvas'; },
            place: 'right', title: _tk('Give a link its fiber'),
            avoid: ['#fp-modal-host .fp-modal'],
            body: _tk('Drag from an output to the box input it feeds, then pick the fiber: here the backup&rsquo;s OPT 1 goes on TAC A, beside the main link. A red link has its two ends on different strands: click it to see why.'),
            before: openFiberPlan,
            act: function (t) {
                var l = null;
                return t.wait(fpReady, 8000).then(function (st) {
                    if (!st) throw new Error('the Fiber Plan did not draw');
                    l = fpBackupLink();
                    if (!l || l.inp.cable) throw new Error('the box has no bare backup input');
                    t.mem.link = { boxId: box().id, key: l.key, out: l.inp.from.proc.name + ' ' + l.inp.from.out.title,
                                   into: l.box.title + ' ' + l.inp.title };
                    if (!fpInView([fpDot(l.out), fpDot(l.inId)])) throw new Error('the ports are not in view');
                    return fpDrag(t, fpDot(l.out), function () {
                        var from = fpCenter(fpDot(l.out)), to = fpCenter(fpDot(l.inId));
                        return from && to ? fpRoute(from, to) : null;
                    });
                }).then(function () {
                    return fpAnswer(t, null);
                }).then(function () {
                    return t.wait(function () { return fpReady() && fpLinkCable(t.mem.link.boxId, t.mem.link.key); }, 8000);
                }).then(function (c) {
                    if (!c) throw new Error('the link took no fiber');
                    return t.pause(PACE.rest);
                });
            },
            check: function (mem) {
                var k = mem.link, c = k ? fpLinkCable(k.boxId, k.key) : null;
                if (!c || !fpReady()) return null;
                return _t('{out} feeds {input} on {cable} now, the fiber the main link rides.', { out: k.out, input: k.into, cable: c.name || _t('its fiber') });
            },
            after: function (next) { if (!next || !next.fpStep) leaveFiberPlan(); }
        },
        // + Add location (_fpAddLocation): a location the guide names, drawn
        // in the middle of the plan for runs to break at.
        fiberPlanLocation: {
            fpStep: true,
            since: '1.8.0',
            target: '[data-fp-tool="add-location"]', place: 'right', title: _tk('Add a location'),
            avoid: ['#fp-modal-host .fp-modal'],
            body: _tk('+ {Add location} names a place a fiber run breaks, such as a truss or front of house. It is drawn in the middle of the plan, here as {place}.'),
            before: openFiberPlan,
            act: function (t) {
                return t.wait(fpReady, 8000).then(function (st) {
                    if (!st) throw new Error('the Fiber Plan did not draw');
                    if (fpLocation()) throw new Error('the show has ' + FP_LOCATION + ' already');
                    return t.click('[data-fp-tool="add-location"]');
                }).then(function () {
                    return t.wait(function () { return $('#fp-modal-host #fp-prompt'); }, 6000);
                }).then(function (f) {
                    if (!f) throw new Error('Add location did not ask for a name');
                    return t.type('#fp-modal-host #fp-prompt', FP_LOCATION);
                }).then(function () {
                    return t.click('#fp-modal-host [data-fp-m="ok"]');
                }).then(function () {
                    return t.wait(function () {
                        var b = fpLocation();
                        return b && fpReady() && $('#fp-stage [data-fp-mid="' + CSS.escape(b.id) + '"]') ? b : null;
                    }, 8000);
                }).then(function (b) {
                    if (!b) throw new Error('the location was not drawn');
                    return t.spot($('#fp-stage [data-fp-mid="' + CSS.escape(b.id) + '"]')).then(function () { return t.pause(PACE.rest); });
                });
            },
            check: function () {
                var b = fpLocation();
                if (!b || !fpReady() || !$('#fp-stage [data-fp-mid="' + CSS.escape(b.id) + '"]')) return null;
                return _t('{place} is a location of the show now, in the middle of the plan. A fiber run dragged across it breaks there.', { place: b.name });
            },
            after: function (next) { if (!next || !next.fpStep) leaveFiberPlan(); }
        },
        // A drag through a location (_fpDragThrough): the first bare input
        // left, from its output across the location onto the box input.
        // No fiber in the show is open for it, so the tab asks the size of
        // the run to the location and of the one on to the box; the guide
        // takes the sizes it offers.
        fiberPlanBarrel: {
            fpStep: true,
            since: '1.8.0',
            target: function () { var b = fpLocation(); return b ? '#fp-stage [data-fp-mid="' + CSS.escape(b.id) + '"]' : '#fp-canvas'; },
            place: 'right', title: _tk('Run fiber through a barrel'),
            avoid: ['#fp-modal-host .fp-modal'],
            body: _tk('Drag from an output across a location and let go on its box. A barrel goes in there, with a fiber to it from the processor and one on from it to the box.'),
            before: openFiberPlan,
            act: function (t) {
                var a = A(), loc = fpLocation(), k = null, first = null;
                return t.wait(fpReady, 8000).then(function (st) {
                    if (!st) throw new Error('the Fiber Plan did not draw');
                    if (!loc) throw new Error('the show has no ' + FP_LOCATION);
                    var own = box() ? box().id : null;
                    var bare = a._fpUnpatched().filter(function (u) { return u.b.id !== own; })[0];
                    if (!bare) throw new Error('every box input has a fiber');
                    k = { out: bare.inp.from.out.id, inId: bare.b.id + ':' + bare.inp.key, boxId: bare.b.id, key: bare.inp.key,
                          from: bare.inp.from.proc.name + ' ' + bare.inp.from.out.title, into: bare.b.title + ' ' + bare.inp.title,
                          beach: loc.id };
                    t.mem.run = k;
                    var mid = '#fp-stage [data-fp-mid="' + CSS.escape(loc.id) + '"]';
                    if (!fpInView([fpDot(k.out), mid, fpDot(k.inId)])) throw new Error('the ports and the location are not in view');
                    return fpDrag(t, fpDot(k.out), function () {
                        var at = fpCenter(mid), to = fpCenter(fpDot(k.inId));
                        return at && to ? [at].concat(fpRoute(at, to)) : null;
                    });
                }).then(function () {
                    return fpAnswer(t, null);
                }).then(function (m) {
                    first = m;
                    // the fiber on from the barrel: asked for too when no
                    // fiber in the show is open for it
                    return t.wait(function () {
                        var w = fpModal();
                        if (w && w !== first) return 'ask';
                        return fpReady() && fpLinkCable(k.boxId, k.key) ? 'done' : null;
                    }, 8000);
                }).then(function (s) {
                    if (s === 'ask') return fpAnswer(t, first);
                    return null;
                }).then(function () {
                    return t.wait(function () {
                        // and the new fibers' places on the plan kept with the show
                        var c = fpLinkCable(k.boxId, k.key), lay = a.project.fiberPlan && a.project.fiberPlan.layout;
                        return fpReady() && c && lay && lay['cab:' + c.id] ? c : null;
                    }, 8000);
                }).then(function (c) {
                    if (!c) throw new Error('the run did not reach the box');
                    return t.spot($('#fp-stage [data-fp-mid="' + CSS.escape(loc.id) + '"]')).then(function () { return t.pause(PACE.rest); });
                });
            },
            check: function (mem) {
                var a = A(), k = mem.run;
                if (!k || !fpReady()) return null;
                var end = a.fiberPlanEnds().filter(function (e) { return e.out === k.out; })[0];
                var bar = end ? a._fpAllBarrels().filter(function (b) { return b.from === end.cable && b.to && b.beachId === k.beach; })[0] : null;
                var down = fpLinkCable(k.boxId, k.key), home = end ? a.getFiberCable(end.cable) : null;
                if (!bar || !down || !home || bar.to !== down.id) return null;
                return _t('{out} runs on {first} to {place}, through a barrel there, and on {second} to {input}.',
                    { out: k.from, first: home.name || _t('a new fiber'), place: FP_LOCATION, second: down.name || _t('a new fiber'), input: k.into });
            },
            after: function (next) { if (!next || !next.fpStep) leaveFiberPlan(); }
        },
        // A drag over fibers that are there (_fpTrackVia, _fpDragThrough):
        // a TAC 4 added for it, then the next bare input over the run to
        // the location, the location and that TAC 4. Both have strands
        // free, so nothing is asked.
        fiberPlanChain: {
            fpStep: true,
            since: '1.8.0',
            target: function () { var b = fpLocation(); return b ? '#fp-stage [data-fp-mid="' + CSS.escape(b.id) + '"]' : '#fp-canvas'; },
            place: 'right', title: _tk('Drag through several fibers'),
            avoid: ['#fp-modal-host .fp-modal'],
            body: _tk('With a TAC 4 added, drag from an output over each fiber and location on its way to its box: the whole run is patched at once. Hold still on a strand to pick that one.'),
            before: openFiberPlan,
            act: function (t) {
                var a = A(), loc = fpLocation(), k = null, had = [];
                return t.wait(fpReady, 8000).then(function (st) {
                    if (!st) throw new Error('the Fiber Plan did not draw');
                    had = a.getFiberCables().map(function (c) { return c.id; });
                    return t.click('[data-fp-tool="tac-4"]');
                }).then(function () {
                    return t.wait(function () {
                        var c = a.getFiberCables().filter(function (x) { return had.indexOf(x.id) < 0; })[0];
                        return c && fpReady() && $('#fp-stage .fp-bubble[data-fp-id="' + CSS.escape(c.id) + '"]') ? c : null;
                    }, 8000);
                }).then(function (added) {
                    if (!added) throw new Error('the TAC 4 was not drawn');
                    var bar = loc ? a.fiberPlanBarrels().filter(function (b) { return b.beachId === loc.id; })[0] : null;
                    if (!bar) throw new Error('no run goes through ' + FP_LOCATION);
                    var own = box() ? box().id : null;
                    var bare = a._fpUnpatched().filter(function (u) { return u.b.id !== own; })[0];
                    if (!bare) throw new Error('every box input has a fiber');
                    k = { out: bare.inp.from.out.id, inId: bare.b.id + ':' + bare.inp.key, boxId: bare.b.id, key: bare.inp.key,
                          from: bare.inp.from.proc.name + ' ' + bare.inp.from.out.title, into: bare.b.title + ' ' + bare.inp.title,
                          beach: loc.id, up: bar.from, down: added.id };
                    t.mem.chain = k;
                    var mid = '#fp-stage [data-fp-mid="' + CSS.escape(loc.id) + '"]';
                    var bubble = function (id) { return '#fp-stage .fp-bubble[data-fp-id="' + CSS.escape(id) + '"]'; };
                    if (!fpInView([fpDot(k.out), bubble(k.up), mid, bubble(k.down), fpDot(k.inId)])) throw new Error('the ports, the fibers and the location are not in view');
                    return fpDrag(t, fpDot(k.out), function () {
                        var way = [bubble(k.up), mid, bubble(k.down)].map(fpCenter), to = fpCenter(fpDot(k.inId));
                        if (!to || way.some(function (p) { return !p; })) return null;
                        // off the last fiber's far edge, level past every
                        // other one on the way, then to the box
                        var past = $$('#fp-stage .fp-bubble').map(function (el) { return el.getBoundingClientRect(); })
                            .filter(function (r) { return r.left < to.x; })
                            .reduce(function (x, r) { return Math.max(x, r.right + 14); }, 0);
                        return fpRound([fpCenter(fpDot(k.out))].concat(way, [{ x: past, y: way[2].y }, to])).slice(1);
                    });
                }).then(function () {
                    return t.wait(function () { return fpReady() && fpLinkCable(k.boxId, k.key); }, 8000);
                }).then(function (c) {
                    if (!c) throw new Error('the run did not reach the box');
                    return t.spot($('#fp-stage [data-fp-mid="' + CSS.escape(loc.id) + '"]')).then(function () { return t.pause(PACE.rest); });
                });
            },
            check: function (mem) {
                var a = A(), k = mem.chain;
                if (!k || !fpReady()) return null;
                var end = a.fiberPlanEnds().filter(function (e) { return e.out === k.out; })[0];
                var down = fpLinkCable(k.boxId, k.key), up = end ? a.getFiberCable(end.cable) : null;
                if (!up || up.id !== k.up || !down || down.id !== k.down) return null;
                return _t('{out} runs on {first}, through a barrel at {place}, and on {second} to {input}, in one drag.',
                    { out: k.from, first: up.name || _t('its fiber'), place: FP_LOCATION, second: down.name || _t('its fiber'), input: k.into });
            },
            after: function (next) { if (!next || !next.fpStep) leaveFiberPlan(); }
        },
        // The location's one "+ barrel" (_fpPlaceAdds, _fpOpenBarrelAt): the
        // far end of the run's next free strand let go on it, its spares
        // shown first.
        fiberPlanAddBarrel: {
            fpStep: true,
            since: '1.8.0',
            target: function () { var b = fpLocation(); return b ? '#fp-stage [data-fp-barrel-add="' + CSS.escape(b.id) + '"]' : '#fp-canvas'; },
            place: 'right', title: _tk('Put one more barrel in'),
            avoid: ['#fp-modal-host .fp-modal'],
            body: _tk('Drag a strand&rsquo;s far end onto {+ barrel} in a location and it has a barrel there, ready to drag on to the next fiber. Let go on a barrel instead, it takes the place of the strand on it.'),
            before: openFiberPlan,
            act: function (t) {
                var a = A(), loc = fpLocation(), up = null, strand = 0, dot = '';
                var add = loc ? '#fp-stage [data-fp-barrel-add="' + CSS.escape(loc.id) + '"]' : '';
                var made = function () {
                    return a._fpOpenBarrels().filter(function (b) { return b.beachId === loc.id && b.from === up && b.fromStrands.map(Number).indexOf(strand) >= 0; })[0] || null;
                };
                return t.wait(fpReady, 8000).then(function (st) {
                    if (!st) throw new Error('the Fiber Plan did not draw');
                    var bar = loc ? a.fiberPlanBarrels().filter(function (b) { return b.beachId === loc.id; })[0] : null;
                    if (!bar) throw new Error('no run goes through ' + FP_LOCATION);
                    up = bar.from;
                    strand = Array.from(a._fpDownFree(up))[0];
                    if (!strand) throw new Error('the run to ' + FP_LOCATION + ' has no strand free');
                    dot = fpDot('cab:' + up + ':r:' + (strand - 1));
                    if ($(dot)) return null;
                    return fpPress(t, '#fp-stage [data-fp-more="' + CSS.escape('cab:' + up) + '"]').then(function () {
                        return t.wait(function () { return fpReady() && $(dot); }, 6000);
                    });
                }).then(function () {
                    if (!$(dot) || !fpInView([dot, add])) throw new Error('the strand and + barrel are not in view');
                    return fpDrag(t, dot, function () { var to = fpCenter(add); return to ? [to] : null; });
                }).then(function () {
                    return t.wait(function () { return fpReady() && made(); }, 8000);
                }).then(function (b) {
                    if (!b) throw new Error('no barrel went in');
                    t.mem.barrel = { id: b.id, up: up, strand: strand };
                    return t.spot($('#fp-stage [data-fp-mid="' + CSS.escape(loc.id) + '"]')).then(function () { return t.pause(PACE.rest); });
                });
            },
            check: function (mem) {
                var a = A(), k = mem.barrel, b = k ? a._fpOpenBarrels().filter(function (x) { return x.id === k.id; })[0] : null;
                var up = b ? a.getFiberCable(b.from) : null;
                if (!up || !fpReady()) return null;
                return _t('Strand {n} of {cable} is at a barrel in {place} now, with nothing on from it yet.',
                    { n: k.strand, cable: up.name || _t('the run'), place: FP_LOCATION });
            },
            after: function (next) { if (!next || !next.fpStep) leaveFiberPlan(); }
        },
        // Auto patch (_fpTool 'auto-on', _fpAutoPatchAll): turned on, it
        // runs every output that feeds a box to it, on the fiber its output,
        // its box, its card or its processor is on where that has the
        // strands, else on a new one named for the processor, in one undo
        // step, and stays on for the boxes that arrive later.
        fiberPlanAuto: {
            fpStep: true,
            since: '1.8.0',
            target: '#fp-auto-on', place: 'right', title: _tk('Patch every input at once'),
            body: _tk('Turn on {Auto patch} and every output that feeds a box runs to it, on its processor&rsquo;s fiber or a new one. Left on, it patches each box that arrives.'),
            before: openFiberPlan,
            act: function (t) {
                var a = A();
                return t.wait(fpReady, 8000).then(function (st) {
                    if (!st) throw new Error('the Fiber Plan did not draw');
                    if (a.fiberPlanSettings().autoPatch.on) throw new Error('Auto patch is on already');
                    var bare = a._fpUnpatched();
                    if (!bare.length) throw new Error('every box input has a fiber');
                    t.mem.links = bare.map(function (u) { return { boxId: u.b.id, key: u.inp.key }; });
                    return t.click('#fp-auto-on');
                }).then(function () {
                    return t.wait(function () {
                        return fpReady() && a.fiberPlanSettings().autoPatch.on && !a._fpUnpatched().length
                            && t.mem.links.every(function (l) { return fpLinkCable(l.boxId, l.key); });
                    }, 10000);
                }).then(function (ok) {
                    if (!ok) throw new Error('Auto patch left inputs with no fiber');
                    return t.pause(PACE.rest);
                });
            },
            check: function (mem) {
                var a = A(), links = mem.links || [];
                if (!links.length || !fpReady() || !a.fiberPlanSettings().autoPatch.on || a._fpUnpatched().length) return null;
                var names = [];
                for (var i = 0; i < links.length; i++) {
                    var c = fpLinkCable(links[i].boxId, links[i].key);
                    if (!c) return null;
                    if (names.indexOf(c.name) < 0) names.push(c.name);
                }
                return _t('{Auto patch} put {n} bare inputs on fiber, on {cables}. It stays on for the boxes that arrive.',
                    { n: links.length, cables: andSaid(names) });
            },
            after: function (next) { if (!next || !next.fpStep) leaveFiberPlan(); }
        },
        // Change fiber (_fpChangeRows, _fpChangeFiber): the backup's output
        // right-clicked, and the first fiber its list offers with room, or a
        // new one where none has. Both ends of the link go.
        fiberPlanChange: {
            fpStep: true,
            since: '1.8.0',
            target: function () { var l = fpBackupLink(); return l ? fpDot(l.out) : '#fp-canvas'; },
            place: 'right', title: _tk('Change the fiber'),
            avoid: ['#fp-ctx', '#fp-ctx .menu-submenu-pinned > .menu-submenu', '#fp-modal-host .fp-modal'],
            body: _tk('Right-click an output, a processor, a box or a screen\'s heading and pick {Change fiber}: the list says how many strands each fiber has free. Both ends move, and {Auto patch} leaves them there.'),
            before: openFiberPlan,
            act: function (t) {
                var a = A(), l = null, to = null;
                return t.wait(fpReady, 8000).then(function (st) {
                    if (!st) throw new Error('the Fiber Plan did not draw');
                    l = fpBackupLink();
                    if (!l || !l.inp.cable) throw new Error('the backup link has no fiber');
                    t.mem.link = { boxId: box().id, key: l.key, out: l.inp.from.proc.name + ' ' + l.inp.from.out.title, was: l.inp.cable.name || _t('its fiber') };
                    if (!fpInView([fpDot(l.out)])) throw new Error('the port is not in view');
                    return fpRightClick(t, fpDot(l.out));
                }).then(function () {
                    return t.click('#fp-ctx [data-fp-change="0"] > .menu-label-text');
                }).then(function () {
                    return t.wait(function () { return $('#fp-ctx [data-fp-change="0"].menu-submenu-pinned'); }, 4000);
                }).then(function (row) {
                    if (!row) throw new Error('the list of fibers did not open');
                    var pick = row.querySelector('[data-fp-to]:not(.menu-disabled)');
                    to = pick.getAttribute('data-fp-to');
                    return t.pause(PACE.menuHold).then(function () { return t.click(pick); });
                }).then(function () {
                    return to === 'new' ? fpAnswer(t, null) : null;
                }).then(function () {
                    return t.wait(function () {
                        var c = fpReady() && fpLinkCable(t.mem.link.boxId, t.mem.link.key);
                        return c && c.id !== l.inp.cable.id ? c : null;
                    }, 8000);
                }).then(function (c) {
                    if (!c) throw new Error('the link did not change its fiber');
                    t.mem.link.now = c.id;
                    return t.pause(PACE.rest);
                });
            },
            check: function (mem) {
                var k = mem.link, c = k ? fpLinkCable(k.boxId, k.key) : null;
                if (!c || c.id !== k.now || !fpReady()) return null;
                return _t('{out} went from {before} to {now}, and its box with it.', { out: k.out, before: k.was, now: c.name || _t('its new fiber') });
            },
            after: function (next) { fpCloseMenu(); if (!next || !next.fpStep) leaveFiberPlan(); }
        },
        // + Cat snake (app-fiber-cat.js _fpOpenNewSnake): one made with what
        // its window offers, drawn on nothing yet beside the fibers.
        fiberPlanCat: {
            fpStep: true,
            since: '1.8.0',
            target: '[data-fp-tool="cat-snake"]', place: 'right', title: _tk('Make a Cat snake'),
            avoid: ['#fp-modal-host .fp-modal'],
            body: _tk('+ {Cat snake} adds a Cat6A, Cat6 or Cat5e snake for the XDs. Drag an output to it and one of its channels to an XD input: each link takes one channel.'),
            before: openFiberPlan,
            act: function (t) {
                var a = A(), had = [];
                return t.wait(fpReady, 8000).then(function (st) {
                    if (!st) throw new Error('the Fiber Plan did not draw');
                    had = a.getFiberCables().map(function (c) { return c.id; });
                    return t.click('[data-fp-tool="cat-snake"]');
                }).then(function () {
                    return fpAnswer(t, null);
                }).then(function () {
                    return t.wait(function () {
                        var c = a.getFiberCables().filter(function (x) { return had.indexOf(x.id) < 0; })[0];
                        return c && fpReady() && $('#fp-stage [data-fp-kind="cable"][data-fp-id="' + CSS.escape(c.id) + '"]') ? c : null;
                    }, 8000);
                }).then(function (c) {
                    if (!c) throw new Error('the Cat snake was not drawn');
                    t.mem.snake = c.id;
                    return t.spot($('#fp-stage [data-fp-kind="cable"][data-fp-id="' + CSS.escape(c.id) + '"]')).then(function () { return t.pause(PACE.rest); });
                });
            },
            check: function (mem) {
                var c = mem.snake ? A().getFiberCable(mem.snake) : null;
                if (!c || !fpReady()) return null;
                return _t('{cable} is on the plan with {n} channels free, ready to patch.', { cable: c.name, n: c.strands });
            },
            after: function (next) { if (!next || !next.fpStep) leaveFiberPlan(); }
        },
        idmPhone: {
            since: '1.7.0',
            target: '#idm-phone-open', place: 'right', title: _tk('Walk the wall with a phone'),
            avoid: ['#idm-phone-open', '#idm-phone-modal .modal-content'],
            body: _tk('{Use a phone} shows a QR code to scan on the same network. Big buttons move and mark, {Menu} holds {Next screen}, the colors and the clears, and {Swap list} keeps {Swap mode} and {Front} or {Back} behind {Options}.'),
            before: function () { openIdm(); closeIdmPhone(); },
            act: function (t) {
                return t.click('#idm-phone-open').then(function () {
                    // the address comes from the server: the code shows once it is in
                    return t.wait(function () {
                        var body = $('#idm-phone-modal .idm-phone-body');
                        return idmPhoneOpen() && body && !body.hasAttribute('aria-busy') ? body : null;
                    });
                }).then(function () {
                    return t.spot($('#idm-phone-modal .modal-content')).then(function () { return t.pause(PACE.opened); });
                });
            },
            check: function () {
                if (!idmPhoneOpen()) return null;
                var url = $('#idm-phone-url'), note = $('#idm-phone-note');
                if (url && url.textContent) return _t('The phone opens {address}.', { address: url.textContent });
                return note && !note.hidden && note.textContent ? note.textContent : null;
            },
            after: closeIdmPhone
        },
        idmList: {
            since: '1.7.0',
            target: '#idm-list', place: 'right', title: _tk('The marked modules'),
            avoid: [function () { return idmRows()[0] || null; }],
            body: _tk('Every mark is listed by screen and where it is, with its {Cabinet ID} and {Module ID} under it. Click one and the highlight moves to that module, in the view and on the wall, and stays there.'),
            before: openIdm,
            act: function (t) {
                var row = idmRows()[0];
                if (!row) throw new Error('no marks in the list');
                t.mem.text = row.title || row.textContent.trim();
                t.mem.here = row.dataset.idmLayer + ':' + row.dataset.idmKey;
                return t.click(row, { rest: PACE.acted });
            },
            check: function (mem) {
                var n = idmRows().length;
                // the click moved the live highlight there, and it stays
                // (app-idm-locator.js _idmGoToRow)
                var a = A();
                if (!(n >= 3 && mem.text) || !a || a._idmListHere() !== mem.here) return null;
                return _t('{n} marks. The highlight is on {module}, in the view and on the wall.', { n: n, module: mem.text });
            }
        },
        idmSwap: {
            since: '1.7.0',
            target: '#idm-list', ring: ['#idm-list', '.idm-side-bar'], place: 'right', title: _tk('Check off the swaps'),
            avoid: [function () { return idmRows()[0] || null; }, '[data-idm-side="back"]'],
            body: _tk('{Back} names each module from behind the wall: its left and right swap, the Col numbers stay. Check {Swapped} once a module is replaced: its mark leaves the wall and the row moves down to {Swapped}.'),
            before: function () {
                openIdm();
                var a = A();
                if (a && idmSide() !== 'front' && typeof a._idmSetSide === 'function') a._idmSetSide('front');
            },
            act: function (t) {
                var row = idmRows()[0];
                if (!row) throw new Error('no marks in the list');
                var layerId = Number(row.dataset.idmLayer), key = row.dataset.idmKey;
                t.mem.key = key;
                t.mem.layerId = layerId;
                t.mem.before = idmRows().length;
                var marked = function () {
                    var l = screens().find(function (x) { return x.id === layerId; });
                    return !!idmMarks(l)[key];
                };
                // the box by its id: found again if the list is rebuilt on the way
                var boxId = row.querySelector('input[data-idm-swap]').id;
                return t.click('[data-idm-side="back"]').then(function () {
                    return t.wait(function () { return idmSide() === 'back'; });
                }).then(function () {
                    var back = $('#idm-list .idm-row[data-idm-key="' + key + '"] .idm-row-text');
                    t.mem.back = back ? back.textContent : '';
                    return t.pause(PACE.acted);
                }).then(function () {
                    return t.click('[data-idm-side="front"]');
                }).then(function () {
                    return t.wait(function () { return idmSide() === 'front'; });
                }).then(function () {
                    if (!marked()) return null;
                    return t.click('#' + CSS.escape(boxId)).then(function () {
                        return t.wait(function () { return !marked(); });
                    });
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function (mem) {
                var l = screens().find(function (x) { return x.id === mem.layerId; });
                if (!l || idmMarks(l)[mem.key] || $('#idm-list .idm-row[data-idm-key="' + mem.key + '"]')) return null;
                if (!$('#idm-swapped-list .idm-row[data-idm-key="' + mem.key + '"]')) return null;
                if (idmSide() !== 'front' || !mem.back || idmRows().length !== mem.before - 1) return null;
                return _t('{Swapped}: {n} marks left to swap. From behind the wall it was {module}.', { n: idmRows().length, module: mem.back });
            }
        },
        idmUnswap: {
            since: '1.7.0',
            // the row lands back on the open list, and the Swapped list
            // goes once it is empty: the ring holds both
            target: '#idm-list', ring: ['#idm-list', '#idm-swapped'], place: 'right', title: _tk('Put a swap back'),
            avoid: [function () { return idmSwappedRows()[0] || null; }],
            body: _tk('Uncheck a row on the {Swapped} list if that module still needs swapping. Its mark goes back on the wall and the row back on the list above.'),
            before: openIdm,
            act: function (t) {
                var row = idmSwappedRows()[0];
                if (!row) throw new Error('nothing on the Swapped list');
                var layerId = Number(row.dataset.idmLayer), key = row.dataset.idmKey;
                t.mem.key = key;
                t.mem.layerId = layerId;
                // the box by its id: found again if the list is rebuilt on the way
                var boxId = row.querySelector('input[data-idm-swap]').id;
                return t.click('#' + CSS.escape(boxId)).then(function () {
                    return t.wait(function () {
                        var l = screens().find(function (x) { return x.id === layerId; });
                        return !!idmMarks(l)[key];
                    });
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function (mem) {
                var l = screens().find(function (x) { return x.id === mem.layerId; });
                if (!l || !idmMarks(l)[mem.key] || !$('#idm-list .idm-row[data-idm-key="' + mem.key + '"]')) return null;
                if ($('#idm-swapped-list .idm-row[data-idm-key="' + mem.key + '"]')) return null;
                return _t('Back on the list and the wall: {n} marks to swap.', { n: idmRows().length });
            }
        },
        idmRowsFrom: {
            since: '1.7.0',
            target: '#idm-list .idm-rows', place: 'right', title: _tk('Count rows from the floor'),
            avoid: ['#idm-list .idm-rows', function () { return idmRows()[0] || null; }],
            body: _tk('{Rows from} beside each screen counts its rows from the top, or up from the bottom for a wall stacked on the ground. A screen with a footer starts on {Bottom}.'),
            before: openIdm,
            act: function (t) {
                var row = idmRows()[0];
                if (!row) throw new Error('no marks in the list');
                var layerId = row.dataset.idmLayer, key = row.dataset.idmKey;
                var was = idmRowsOn(layerId) || 'top';
                var to = was === 'bottom' ? 'top' : 'bottom';
                t.mem.layerId = layerId;
                t.mem.to = to;
                t.mem.before = row.querySelector('.idm-row-text').textContent;
                t.mem.key = key;
                return t.click('#idm-list [data-idm-rows="' + to + '"][data-idm-layer="' + layerId + '"]').then(function () {
                    return t.wait(function () { return idmRowsOn(layerId) === to; });
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function (mem) {
                if (!mem.to || idmRowsOn(mem.layerId) !== mem.to) return null;
                var text = $('#idm-list .idm-row[data-idm-key="' + mem.key + '"][data-idm-layer="' + mem.layerId + '"] .idm-row-text');
                var v = { before: mem.before, now: text ? text.textContent : '' };
                return mem.to === 'bottom' ? _t('Rows counted from the bottom: {before} now reads {now}.', v) : _t('Rows counted from the top: {before} now reads {now}.', v);
            }
        },
        idmSwapMode: {
            since: '1.7.0',
            target: '.idm-swapmode-bar', ring: ['.idm-swapmode-bar', '#idm-list'], place: 'right', title: _tk('Swap mode'),
            avoid: ['#idm-swap-mode'],
            body: _tk('Turn on {Swap mode} and the wall goes black but for the modules still to swap, lit in one color; check one {Swapped} and it goes dark. It stays on until you turn it off, and a tag at the top of the panel says so.'),
            before: openIdm,
            act: function (t) {
                return t.click('#idm-swap-mode').then(function () {
                    return t.wait(function () { return idmSwap().on; });
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function () {
                var tag = $('#idm-swap-tag');
                if (!idmSwap().on || !tag || tag.hidden) return null;
                var n = idmRows().length;
                return _tn('{Swap mode} is on: {n} module still to swap, lit on a black wall.', '{Swap mode} is on: {n} modules still to swap, lit on a black wall.', n);
            }
        },
        idmSwapColors: {
            since: '1.7.0',
            target: '.idm-swap-swatches', ring: ['.idm-swapmode-bar', '.idm-swap-swatches'], place: 'right',
            title: _tk('Each color, or the whole wall'),
            avoid: ['[data-idm-swap-color="#ff0000"]', '#idm-swap-whole'],
            body: _tk('{White}, {Red}, {Green} and {Blue}, or the swatch, pick the color {Swap mode} and {Whole wall} light in. {Whole wall} lights every module in it, with {Swap mode} on or off, to check a new module against the ones around it.'),
            before: openIdm,
            act: function (t) {
                return t.click('[data-idm-swap-color="#ff0000"]').then(function () {
                    return t.wait(function () { return idmSwap().color === '#ff0000'; });
                }).then(function () {
                    // Whole wall switched on, never off again on a second run
                    if (idmSwap().whole) return null;
                    return t.click('#idm-swap-whole').then(function () {
                        return t.wait(function () { return idmSwap().whole === true; });
                    });
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function () {
                var sw = idmSwap(), whole = $('#idm-swap-whole');
                if (!sw.on || sw.color !== '#ff0000' || !sw.whole) return null;
                if (!whole || whole.getAttribute('aria-pressed') !== 'true') return null;
                return _t('{Whole wall} lights every module in red with nothing else on the wall. {Mark @@ verb} and the arrows wait until you turn it off.');
            }
        },
        idmSwapModeOff: {
            since: '1.7.0',
            target: '#idm-swap-mode', ring: ['#idm-swap-mode', '#idm-swap-whole', '#idm-swap-tag'], place: 'right', title: _tk('Turn Swap mode off'),
            avoid: ['#idm-swap-mode', '#idm-swap-whole'],
            body: _tk('Click {Whole wall} and {Swap mode} again when the swaps are done: the field, the marks and the highlight come back, and the tag goes. {Clear list} under the swap list empties it for the next job.'),
            before: openIdm,
            // Whole wall first, then Swap mode: each only while it is on,
            // so a second run never turns one back on (owner, 2026-12-02:
            // Whole wall stays on with Swap mode off).
            act: function (t) {
                var whole = idmSwap().whole ? t.click('#idm-swap-whole').then(function () {
                    return t.wait(function () { return !idmSwap().whole; });
                }) : Promise.resolve();
                return whole.then(function () {
                    if (!idmSwap().on) return null;
                    return t.click('#idm-swap-mode').then(function () {
                        return t.wait(function () { return !idmSwap().on; });
                    });
                }).then(function () { return t.pause(PACE.acted); });
            },
            check: function () {
                var tag = $('#idm-swap-tag');
                if (idmSwap().on || idmSwap().whole || !tag || !tag.hidden) return null;
                return _t('{Swap mode} and {Whole wall} are off: the wall shows the field and the marks again.');
            }
        },
        notesChecklist: {
            since: '1.7.0',
            target: '#notes-panel', place: 'left', title: _tk('A checklist in the Notes'),
            avoid: ['#notes-checklist-add'],
            body: _tk('Under the notes, {+ Add item} starts a to-do and its box checks it off. The list saves with the show.'),
            // The panel folds again, so the steps after it find the Screens
            // list the height they know.
            after: function () { setNotesCollapsed(true); },
            act: function (t) {
                var open = notesCollapsed() ? t.click('#notes-toggle') : Promise.resolve();
                return open.then(function () {
                    return t.click('#notes-checklist-add');
                }).then(function () {
                    return t.wait(function () { return checklist().length ? checklist()[checklist().length - 1] : null; });
                }).then(function (item) {
                    if (!item) throw new Error('no item was added');
                    t.mem.id = item.id;
                    var row = '#notes-checklist-list .notes-checklist-row[data-item-id="' + item.id + '"]';
                    return t.type(row + ' .notes-checklist-text', 'Walk the wall').then(function () {
                        return t.click(row + ' .notes-checklist-done');
                    });
                }).then(function () {
                    return t.wait(function () {
                        var it = checklist().find(function (i) { return i.id === t.mem.id; });
                        return it && it.done;
                    });
                });
            },
            check: function (mem) {
                var it = checklist().find(function (i) { return i.id === mem.id; });
                var title = $('#notes-checklist .notes-checklist-title');
                return it && it.done && it.text === 'Walk the wall'
                    ? _t('{list}: Walk the wall is checked off.', { list: title ? title.textContent : _t('Checklist') }) : null;
            }
        },
        outroQuick: {
            title: _tk('You&rsquo;re all set'), center: true,
            body: _tk('{Done} puts your own project back. {Help} &rsaquo; {Guides} opens this guide again and one for each part of the app, starting with the {Pixel Map} guide below.'),
            before: function () { hideMenus(); closeExport(); closePrefs(); }
        }
    };
    // The recoveries after a clear: the same drags as the first landing,
    // told as the way back. The act is shared; the check asks for the
    // whole unit, since the clear left nothing to build on.
    STEPS.dropProcessorAgain = Object.assign({}, STEPS.dropProcessor, {
        title: _tk('Put it all back'),
        body: _tk('Drag the processor onto the wall again and every port lands from the first free socket. A cleared processor is one drag from whole.'),
        check: function (mem) {
            var ps = wallPins();
            if (ps.length <= mem.before || ps.length !== portsNeeded()) return null;
            var socks = ps.map(function (p) { return Number(p.port); }).sort(function (a, b) { return a - b; });
            var v = { n: ps.length, first: socks[0], last: socks[socks.length - 1] };
                return flagOk() ? _t('All {n} ports are back on sockets {first} to {last}; the flag is green.', v)
                    : _t('All {n} ports are back on sockets {first} to {last}.', v);
        }
    });
    STEPS.dropMultiAgain = Object.assign({}, STEPS.dropMulti, {
        title: _tk('Land it again'),
        body: _tk('Drag multi 1 over the screen once more and its circuits fill from the first. A cleared multi is one drag from whole.'),
        check: function (mem) {
            var n = mem.landed ? mem.landed() : 0;
            var d = distro();
            var size = A().socaBoxSize ? A().socaBoxSize(wall()) : 6;
            if (!n || n < Math.min(size, A().screenCircuits(wall()).length)) return null;
            return _t('{distro} multi 1 holds {n} of {size} circuits again.', { distro: d.name || 'SL', n: n, size: size });
        }
    });

    // ── the tours: ordered step keys, plus what each seeds silently ──────
    // A tour that skips a step another depends on seeds that prerequisite
    // before it starts, so every visible step is still one action.
    //
    // The subject guides (owner, 2026-11-11: the one Advanced Guide split
    // into seven, by subject, under Help > Guides). A show is built in the
    // order below, one run of steps per subject; a guide plays its own runs
    // and starts from a demo show with the runs before them already done
    // (its prep, enterGuide), so it stands alone, and every step finds the
    // show as the whole build hands it over. A new step goes into the run
    // of its subject (feedback-features-get-guide-steps).
    var BUILD = {
        // Pixel Map: the wall itself
        pixelWall: ['projectName', 'cabinetSize', 'panelName', 'startPage', 'startPanel', 'sameAsLast', 'avgPower',
                    'gridSize', 'fit', 'blankCabinet', 'quickPalettes', 'cabinetIdStyle', 'showLook'],
        // Data: the processor, its ports, snakes, the box and its fiber
        data: ['processing', 'flowPattern', 'zPattern', 'addProcessor', 'nameProcessor', 'redundancy',
               'backupProcessor', 'processorIp', 'mixedRedundancy', 'cardNames', 'dropProcessor', 'releasePort',
               'attachmentFlag', 'pinPort', 'clearPortByMenu', 'clearCard', 'dropProcessorAgain',
               'snakePorts', 'cableSheet', 'snakeHomeRun', 'pickSnake', 'loosePortLength', 'dataJumpers', 'dataCableTags',
               'overrideRun', 'addBreakoutBox', 'fiberMode', 'fiberConverter', 'boxFiber', 'fiberStrands', 'fiberExtension', 'strandsMove', 'strandBad',
               'procCableList',
               'allProcLists'],
        // Power: the distro, its multis, jumpers, cable stock, custom
        // circuits, balance and the service
        power: ['panelWatts', 'panelInput', 'breakoutType', 'breakerOver', 'avgCircuits', 'brightness', 'addDistro', 'nameDistro',
                'distroPhase', 'distroRating', 'distroMain', 'distroPreset', 'distroRows', 'edisonType',
                'dropMulti', 'clearCircuit', 'clearMultiByMenu', 'dropMultiAgain', 'distroNeutral',
                'multiCableSheet', 'distroCableList', 'powerJumpers', 'jumperNames', 'pullPanels', 'cableUnit', 'cableStock', 'cableStockPerKind',
                'cableStockPieces', 'powerCableTags', 'powerColumns', 'splitters', 'takeOver', 'customPower', 'customDraw',
                'sweepShare', 'balance', 'addService', 'serviceRating', 'serviceDistro', 'feederLength'],
        // Header/Footer and Curves
        headerFooter: ['riggingTab', 'riggingSizes', 'riggingAuto', 'riggingDrag', 'riggingCustom', 'riggingSide',
                       'riggingTotals', 'riggingCurveLocks', 'riggingBend', 'riggingCurve', 'riggingCorner', 'riggingCornerBars',
                       'riggingCornerSide'],
        // Pixel Map: beaches and a second screen
        pixelScreens: ['addBeach', 'screenBeach', 'addScreen', 'beachByMenu', 'crossScreens'],
        // 3D and Output
        threeD: ['s3dOpen', 's3dSelect', 's3dHeight', 's3dDrag', 's3dLook', 's3dHandles', 's3dKeys', 's3dCurve', 's3dYaw',
                 's3dCamera', 's3dFocus', 's3dBars', 's3dCorner', 's3dPng', 'outputOpen', 'outputChoices'],
        // IDM, and the checklist in the Notes
        idm: ['idmOpen', 'idmModules', 'idmMarkColor', 'idmMarkX', 'idmField', 'idmModuleIds',
              'idmColors', 'idmHighlight', 'idmPointer', 'idmController', 'idmPhone', 'idmList', 'idmSwap',
              'idmUnswap', 'idmRowsFrom', 'idmSwapMode', 'idmSwapColors', 'idmSwapModeOff', 'notesChecklist'],
        // Pixel Map: groups
        pixelGroups: ['groupScreens', 'groupNames', 'groupDrag', 'groupMove'],
        // Binder and Exports
        binder: ['exportBinder', 'screenOrder', 'wiringTick', 'binderMode', 'binderView', 'riggingSheet',
                 'fiberPage', 'titleBlock', 'factsSheet', 'factsTick', 'fileExports', 'objExport', 'screenPng', 'showPaperwork', 'combinePages', 'cableLabels', 'preferences',
                 'controls', 'fileQuit']
    };
    // Steps that put in practice hardware or screens of their own: they
    // close their guide, after its runs, so nothing they add reaches a
    // later run or another guide's demo show. The Fiber Plan steps come
    // last, on every processor and box the others put in.
    var DATA_PRACTICE = ['fiberPhone', 'mirrorScreen', 'portPlug', 'portNumbers', 'portsMinimum', 'redrawAsOne', 'sweepPorts', 'copyPattern',
                         'mtpPolarity', 'catSnake', 'boxModel',
                         'fiberPlanTab', 'fiberPlanPatch', 'fiberPlanLocation', 'fiberPlanBarrel', 'fiberPlanChain',
                         'fiberPlanAddBarrel', 'fiberPlanAuto', 'fiberPlanChange',
                         'fiberPlanCat'];
    var HEADER_PRACTICE = ['groupCurve', 'curveCustom', 'groupSeamCorner'];
    var POWER_PRACTICE = ['powerZPattern', 'circuitNumbers', 'mixedSources', 'resetHole', 'redrawCircuits',
                          'edisonOutlet', 'pluggedBreaker', 'socaTwofer', 'socaTwoferLeg', 'socaTwoferHomeRun',
                          'boxPower', 'boxChain'];
    var BINDER_PRACTICE = ['catSnakePage'];
    // The 3D guide's own steps that no later guide's demo show is built
    // with: s3dGroupMember groups the demo walls, and the IDM
    // and Binder demo shows take BUILD.threeD without it. It plays after
    // the corner, before Output to Display opens its window.
    var THREED_ONLY = ['s3dGroupMember'];
    var GUIDE_SEED = { name: 'New Show', layer: { panelWatts: 100, powerBreakoutType: 'soca-powercon' } };
    // Help > Guides, in this order. `prep` is the guide's demo show, `own`
    // its steps between its intro and its outro.
    var GUIDE_DEFS = [
        { name: 'pixelMap', title: 'Pixel Map', prep: [],
          own: BUILD.pixelWall.concat(['turnLabels', 'turnXY'], BUILD.pixelScreens, BUILD.pixelGroups, ['showLookLabels', 'showLookTurn', 'moveLabels', 'lineUpLabels', 'canvasSizes', 'matchScreens', 'turnLayer', 'helpMenu', 'language', 'assistant', 'checkUpdates',
                                                                              'logViewer', 'logSearch', 'logLine']),
          intro: _tk('This guide builds a wall on a scratch show: its cabinets, blanking and colors, {Show Look}, a second screen, beaches and groups. Your own project is put back when you leave.') },
        { name: 'data', title: 'Data', prep: BUILD.pixelWall,
          own: BUILD.data.concat(DATA_PRACTICE),
          intro: _tk('On a demo show with one wall, this guide wires its data: processors, redundancy, ports, snakes, a breakout box, fiber and the data cables. Your own project is put back when you leave.') },
        { name: 'power', title: 'Power', prep: BUILD.pixelWall.concat(BUILD.data),
          own: BUILD.power.concat(POWER_PRACTICE),
          intro: _tk('On a demo show with its data wired, this guide powers the wall: distros, multis, jumpers, cable stock, custom circuits, balance, a service and two kinds of power. Your own project is put back when you leave.') },
        { name: 'headerFooter', title: 'Header/Footer and Curves', prep: BUILD.pixelWall.concat(BUILD.data, BUILD.power),
          own: BUILD.headerFooter.concat(HEADER_PRACTICE),
          intro: _tk('On a demo show with a wired wall, this guide lays its header and footer bars, then curves the wall and bends a corner. Your own project is put back when you leave.') },
        { name: 'threeD', title: '3D and Output', prep: BUILD.pixelWall.concat(BUILD.data, BUILD.power, BUILD.headerFooter, BUILD.pixelScreens),
          own: BUILD.threeD.slice(0, BUILD.threeD.indexOf('outputOpen'))
              .concat(THREED_ONLY, BUILD.threeD.slice(BUILD.threeD.indexOf('outputOpen'))),
          intro: _tk('On a demo show with two screens, this guide stands them on a stage in {3D} and sends a canvas full screen to a second display. Your own project is put back when you leave.') },
        { name: 'idm', title: 'IDM', prep: BUILD.pixelWall.concat(BUILD.data, BUILD.power, BUILD.headerFooter, BUILD.pixelScreens, BUILD.threeD),
          own: BUILD.idm,
          intro: _tk('On a demo show with two screens, this guide marks bad modules with the {IDM Locator}, points at them on the wall and keeps a checklist in the {Notes}. Your own project is put back when you leave.') },
        { name: 'binder', title: 'Binder and Exports',
          prep: BUILD.pixelWall.concat(BUILD.data, BUILD.power, BUILD.headerFooter, BUILD.pixelScreens, BUILD.threeD, BUILD.idm, BUILD.pixelGroups),
          own: BUILD.binder.concat(BINDER_PRACTICE),
          intro: _tk('On a finished demo show, this guide exports the binder and its sheets, then the other exports and {Preferences}, and ends on a {Cat snake} page. Your own project is put back when you leave.') }
    ];
    var GUIDES = GUIDE_DEFS.map(function (g) { return g.name; });
    var TOURS = {
        quick: {
            title: 'Quick Start',
            seed: { name: 'Demo Show' },
            steps: ['introQuick', 'cabinetSize', 'gridSize', 'processing', 'addProcessor',
                    'dropProcessor', 'addDistro', 'dropMulti', 'exportBinder', 'outroQuick']
        }
    };
    // Each guide's intro and outro: its own two steps, named for it.
    GUIDE_DEFS.forEach(function (g, i) {
        var key = g.name.charAt(0).toUpperCase() + g.name.slice(1);
        var next = GUIDE_DEFS[i + 1];
        STEPS['intro' + key] = {
            title: 'The ' + g.title + ' guide', says: _tk('The {guide} guide'), guide: g.title, center: true, body: g.intro,
            before: function () { hideMenus(); closeExport(); closePrefs(); switchView('pixel-map'); }
        };
        STEPS['outro' + key] = {
            title: 'That&rsquo;s the ' + g.title + ' guide', says: _tk('That’s the {guide} guide'), guide: g.title, center: true,
            body: next ? _tk('{Done} puts your own project back. Next in {Help} &rsaquo; {Guides}: {next}.')
                : _tk('{Done} puts your own project back. Every guide is under {Help} &rsaquo; {Guides}.'),
            next: next ? next.title : null,
            before: function () { hideMenus(); closeExport(); closePrefs(); }
        };
        TOURS[g.name] = {
            title: g.title, seed: GUIDE_SEED, prep: g.prep,
            steps: ['intro' + key].concat(g.own, ['outro' + key])
        };
    });

    function toursAsLists() {
        var out = {};
        Object.keys(TOURS).forEach(function (name) {
            out[name] = TOURS[name].steps.map(function (k) { return STEPS[k]; });
        });
        return out;
    }

    window.QuickStart = {
        start: function () { return show('quick'); },
        // Help > Guides: the subject guides in menu order ({name, title}).
        guides: function () { return GUIDES.map(function (n) { return { name: n, title: TOURS[n].title }; }); },
        // Where step `key` plays: {tour, index} in its guide, or null.
        guideOf: function (key) { var e = locate(key); return e ? { tour: e.tour, index: e.k } : null; },
        // A guide's prep: the step keys its demo show is built from.
        prepOf: function (name) { return TOURS[name] ? (TOURS[name].prep || []).slice() : null; },
        // What's New: the guide steps whose `since` is newer than `after`
        // and not newer than `upTo` (keys, guide order), and a run of just
        // those steps, each from its own guide's entry snapshot.
        newSteps: newSteps,
        startSteps: startSteps,
        startTour: function (name) { return TOURS[name] ? show(name) : Promise.resolve(); },
        tours: toursAsLists,
        steps: function () { return STEPS; },
        // The windows step `key` works in, read now (its `window`).
        windowsOf: function (key) { return windowsOf(STEPS[key]); },
        end: end,
        setSpeed: function (n) { speed = Math.max(0.25, Number(n) || 1); },
        // Go to step n (1-based); {apply: true} runs the steps between
        // instead of restoring the shipped snapshot.
        jumpTo: jumpTo,
        // The entry snapshots taken so far this run, by step index.
        snaps: function () { return S.snaps; },
        // The elements the ring is round now (tests).
        ringed: ringed,
        // The tour's signature, as the shipped snapshot file carries it.
        signature: signature,
        state: function () {
            return { tour: S.name, index: S.idx, running: S.running, visible: S.visible,
                     jumpedVia: S.jumpedVia, startedVia: S.startedVia, startError: S.startError, steps: S.keys.slice(), phase: S.phase,
                     moving: !!S.moving };
        }
    };

    // The boot's own business, from load until the stash is recovered and
    // the first-run guide has either shown or decided not to. The startup
    // panel picker (app-presets.js maybeOpenStartupPicker) waits it out, so
    // the guide never opens over the picker and closes it.
    var autoPending = true;
    window.QuickStart.autoPending = function () { return autoPending; };

    // FIRST RUN ONLY (the owner, 2026-11-04): the first-run guide shows on
    // the first launch, and every launch after it opens on the start page.
    // Nothing used to record a first run: only an opt-out box in the
    // guide's callout kept it away, so it came back every launch, and a
    // launch quit in the middle of it opened on the start page next (the
    // guide's recovery skips it), so the two took turns. The first run is
    // marked as the guide opens. The opt-out box is gone (owner,
    // 2026-11-04: "Remove it"): after the first run the guide opens only
    // from Help. The key it wrote (lrd_quickstart_disabled) is never read;
    // an older browser that still holds it is treated like any other.
    //
    // The mark is '0' while the first run is still to come, '1' after.
    // A browser that ran the app before the mark existed has none, and a
    // What's New stamp (whatsnew.js writes one every launch, silently on
    // the first), so its first run is behind it. Settled here, as the page
    // loads: whatsnew.js loads after this file and writes its stamp only
    // once a fetch answers, so a first launch has none yet. A first launch
    // whose guide never got to open keeps '0' and shows it next time.
    function firstRunDone() { return lsGet(FIRST_RUN_KEY) === '1'; }
    if (lsGet(FIRST_RUN_KEY) == null) lsPut(FIRST_RUN_KEY, lsGet('lrd_whatsnew_seen') != null ? '1' : '0');

    function maybeAutoShow() {
        // Never auto-show inside an automated browser (Playwright/Selenium set
        // navigator.webdriver). The tour's click-catcher would otherwise block
        // E2E tests. Real users are unaffected; they can still open it manually.
        if (navigator.webdriver) { autoPending = false; return; }
        if (firstRunDone()) { autoPending = false; return; }
        // Only on the launch (owner, 2026-11-09): a page joining the live
        // show (another tab, a tablet at the computer's address) lands in
        // the show. Its browser's first run stays to come, for the day it
        // opens the app itself, and Help still offers the guide.
        var a0 = window.app;
        var claim = a0 && a0._launchClaim && typeof a0._launchClaim.then === 'function'
            ? a0._launchClaim : Promise.resolve(true);
        claim.then(function (launch) {
            if (launch === false) { autoPending = false; return; }
            autoShowWhenReady();
        }, function () { autoPending = false; });
    }

    function autoShowWhenReady() {
        var tries = 0;
        var t = setInterval(function () {
            tries++;
            if (document.querySelector('#view-tabs') && document.querySelector('#right-sidebar')
                    && window.app && window.app.project && window.canvasRenderer) {
                clearInterval(t);
                setTimeout(function () {
                    try { lsPut(FIRST_RUN_KEY, '1'); show('quick'); } finally { autoPending = false; }
                }, 400);
            } else if (tries > 40) {
                clearInterval(t);
                autoPending = false;
            }
        }, 150);
    }

    // Boot order: first the stash (a tour that never ended), then - never
    // under automation - the first-run tour.
    function onReady() {
        var tries = 0;
        var t = setInterval(function () {
            tries++;
            var a = window.app;
            if (document.querySelector('#view-tabs') && a && a.project
                    && Array.isArray(a.project.layers) && window.canvasRenderer
                    && typeof a._syncRestoredProject === 'function') {
                clearInterval(t);
                recoverStash().then(function (recovered) {
                    if (!recovered) maybeAutoShow();
                    else autoPending = false;
                }, function () { autoPending = false; });
            } else if (tries > 80) {
                clearInterval(t);
                autoPending = false;
            }
        }, 150);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', onReady);
    } else {
        onReady();
    }
})();
