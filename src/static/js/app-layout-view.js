// app-layout-view: the Layout View tab (1.8): the show's fiber at a glance,
// read only. Its processors on the left in their gear drawings
// (layout-gear-art.js), the locations where barrels join cables in the
// middle, and the screens with their breakout boxes on the right. Every
// fiber cable is a white bubble ("TAC A / TAC 24 · LC duplex / 1000'"), and
// every strand a curve in its own color from a processor's dot, through its
// cable's bubble (and through a barrel), to a box's dot. Editing comes later
// (P3); here a click on a bubble or a strand shows that fiber in the
// "Selected fiber" panel, whose buttons open the windows the Data tab
// already has: the Strands window, the phone patch code and the cable's
// own editor (the tray's, _dockBuildFiberEditor).
//
//   * THE LAYOUT IS WORKED OUT ONCE PER CHANGE (_lvBuild), never per frame:
//     positions, curves (Path2D), dot states and words all go into a plan.
//     A pan or a zoom only paints the plan again under a new transform
//     (_lvPaint), so moving around costs what a Pixel Map frame does. A
//     change is seen by what the plan was built from (_lvSignature): the
//     resolved processor tree, the show's cables, signals, locations and
//     screens; any of them replaced builds it again.
//   * POSITIONS ARE COMPUTED, NOT STORED. Columns left to right: the
//     processors grouped by where they sit, the bubbles of cables that end
//     at a location, the locations with their barrels (and the bubbles of
//     cables that run straight across), the bubbles of cables from a
//     location on, and the screens with their boxes. The two outer columns
//     keep the show's own order; everything in between sits at the average
//     height of what it joins, packed so nothing overlaps.
//   * THE VIEW IS ONE CANVAS. Gear art is pixel art kept per scale
//     (artCanvas), drawn at the scale nearest the zoom, so it stays crisp;
//     the words and curves are drawn at the zoom itself.
//   * LIVE LIGHT draws an end green once it is checked off (the patched
//     state the phone page and the Strands window set). A phone's check
//     reaches the page as a new processor tree, which redraws the tray
//     (renderHardwareDock) and with it this view (layoutViewRefresh).
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';
import LayoutGearArt from './layout-gear-art.js';
import { fiberLinkLegs, fiberBarrelJoin, fiberBadStrands, fiberSignalTypeName } from './fiber-strands.js';
import { fiberStrandSwatch, fiberStrandName, TAC_CONNECTORS } from './app-fiber.js';
import { fiberStrandPositions } from './mtp-polarity.js';

const FONT = '"Segoe UI", system-ui, -apple-system, Helvetica, Arial, sans-serif';
const SCALE = 3;            // gear art scale on the tab: "3x, as on the tab"
const MARGIN = 48;
const PAD = 16;             // inside a group's dashed box
const HEAD = 48;            // a processor group's title and subtitle
const HEAD_RIGHT = 26;      // a screen group's title
const HEAD_LOC = 34;        // a location's title
const NODE_GAP = 20;
const GROUP_GAP = 34;
const STACK_GAP = 22;
const COL_GAP = 130;
const BARREL_SCALE = 2;
const BARREL_PITCH = 30;
const FAN = 52;             // a fan-out's run from its end to the box's dot
const RIBBON = 2.3;         // the gap between the strands of one link
const ZMIN = 0.1;
const ZMAX = 6;
const WHEEL = 1.025;        // the other tabs' wheel step (canvas-input handleWheel)
const STEP = 1.2;           // the other tabs' - and + step
const PREFS_KEY = 'lrd_layout_view';

const C = {
    bg: '#1c1d20',
    grid: 'rgba(255, 255, 255, 0.035)',
    text: '#f2f3f5',
    muted: '#9aa0a6',
    group: '#5d6169',
    loc: '#e8b230',
    locFill: 'rgba(232, 178, 48, 0.05)',
    screen: '#e5484d',
    bubble: '#ffffff',
    bubbleText: '#141518',
    sel: '#e22330',
    cable: '#c9ccd1',
    live: '#3fd35a',
    chip: '#2a2c31',
    chipEdge: '#4a4e56',
    copper: '#8d9096',
};

const font = (weight, size) => `${weight} ${size}px ${FONT}`;

class _LayoutView {
    // ── state ──────────────────────────────────────────────────────────

    _lvState() {
        if (!this._lv) {
            let prefs = {};
            try { prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {}; } catch (_) { prefs = {}; }
            this._lv = {
                active: false, wired: false, plan: null, sig: null,
                zoom: 1, panX: 0, panY: 0, fittedFor: null,
                sel: null, editing: null,
                show: prefs.show === 'cables' ? 'cables' : 'strands',
                live: prefs.live === true,
                raf: 0, drag: null, hover: null, hoverRaf: 0,
                stats: { builds: 0, paints: 0, paintMs: [], buildMs: 0 },
            };
        }
        return this._lv;
    }

    _lvSavePrefs() {
        const st = this._lvState();
        try { localStorage.setItem(PREFS_KEY, JSON.stringify({ show: st.show, live: st.live })); } catch (_) { /* private mode */ }
    }

    // The tab opened or closed (app-wiring's tab switch).
    _lvSetActive(on) {
        const st = this._lvState();
        st.active = !!on;
        const container = document.getElementById('canvas-container');
        if (container) container.classList.toggle('lv-on', st.active);
        const view = document.getElementById('lv-view');
        if (view) view.hidden = !st.active;
        if (!st.active) {
            st.drag = null;
            return;
        }
        this._lvWire();
        // the plan first: whether the show has fiber decides how wide the
        // canvas is (the Selected fiber panel goes with an empty view)
        this._lvSync(true);
        this._lvResize();
        if (st.fittedFor !== this.project) this._lvFit();
        sendClientLog('layout_view_open', {
            cables: this.getFiberCables().length,
            runs: st.plan ? st.plan.runs.length : 0,
            barrels: st.plan ? st.plan.barrels.length : 0,
        });
    }

    // canvas.js render(): every edit, undo and selection ends in one. On this
    // tab nothing is drawn on the 2D canvas; the view catches up instead.
    _lvOnRender() {
        if (this._lvState().active) this._lvSync(false);
    }

    // The tray was drawn again (renderHardwareDock): the processor tree, a
    // cable or a check may have changed, here or on a phone.
    layoutViewRefresh() {
        if (this._lv && this._lv.active) this._lvSync(false);
    }

    // What the plan is built from. Each is replaced, never changed in place,
    // when the show changes (a new tree from the server, a new cable list,
    // an undo's project), so comparing them is enough; the screens' and the
    // locations' names are read as words.
    _lvSignature() {
        const p = this.project || {};
        const layers = (Array.isArray(p.layers) ? p.layers : [])
            .map(l => (l ? `${l.id}:${l.name}:${l.visible === false ? 0 : 1}:${l.beachId || ''}` : '')).join('|');
        const beaches = (Array.isArray(p.beaches) ? p.beaches : [])
            .map(b => (b ? `${b.id}:${b.name}` : '')).join('|');
        return [this._processorsResolved, p.fiberCables, p.fiberSignals, this._processorCatalog,
                this._assignment, this.project, layers, beaches, this.cableUnit ? this.cableUnit() : ''];
    }

    _lvSync(force) {
        const st = this._lvState();
        const sig = this._lvSignature();
        const same = !force && st.sig && st.sig.length === sig.length && st.sig.every((v, i) => v === sig[i]);
        if (!same) {
            st.sig = sig;
            this._lvBuild();
            this._lvRenderSide();
            this._lvRenderLists();
            this._lvShowEmpty(st.plan ? st.plan.empty : 'none');
            // a view nobody has moved shows the whole drawing as it grows
            // (the tree comes in after a reload into the tab, a fiber is
            // added on a phone); a moved one stays where it was put
            if (st.active && (!st.moved || st.fittedFor !== this.project)) {
                this._lvResize();
                this._lvFit();
            }
        }
        this._lvRequestPaint();
    }

    // ── the plan ───────────────────────────────────────────────────────

    _lvMeasure() {
        if (!this._lvMeasureCtx) {
            const c = document.createElement('canvas');
            c.width = 4;
            c.height = 4;
            this._lvMeasureCtx = c.getContext('2d');
        }
        return this._lvMeasureCtx;
    }

    _lvTextW(text, f) {
        const g = this._lvMeasure();
        g.font = f;
        return g.measureText(String(text || '')).width;
    }

    _lvPlaceName(place) {
        if (!place) return '';
        const text = String(place);
        if (text.startsWith('screen:')) {
            const layer = ((this.project && this.project.layers) || []).find(l => l && String(l.id) === text.slice(7));
            return layer ? String(layer.name || '').trim() : '';
        }
        const beach = ((this.project && Array.isArray(this.project.beaches)) ? this.project.beaches : [])
            .find(b => b && b.id === text);
        return beach ? String(beach.name || '').trim() : '';
    }

    _lvDevice(id, kind, name) {
        const d = typeof this._processorDevice === 'function' ? this._processorDevice(id) : null;
        return d || { id: id || '?', kind, name: name || id || '' };
    }

    // The words in a cable's bubble: its name, what it is, its length.
    _lvBubbleLines(cable) {
        const snake = this.fiberCableIsSnake(cable);
        const kind = snake ? this.catSnakeKindText(cable)
            : this.fiberCableIsStranded(cable)
                ? `${this.fiberKindWord(cable.kind)} ${cable.strands}`
                  + (cable.kind === 'mtp' ? ` ${this.fiberMtpPolarityWord(cable)}` : '')
                : this.fiberKindWord(cable.kind);
        const ends = cable.kind === 'tac' ? String(cable.connector || '').trim() : '';
        const type = [kind, ends].filter(Boolean).join(' · ');
        const ft = this.parseCableLength(cable.ft);
        const length = Number.isFinite(ft) && ft > 0 ? this.pullLengthText(ft) : 'no length';
        const name = String(cable.name || '').trim();
        return name && name !== type ? [name, type, length] : [type, length];
    }

    _lvBuild() {
        const st = this._lvState();
        const t0 = performance.now();
        st.stats.builds += 1;
        const plan = {
            groups: [], nodes: [], bubbles: [], barrels: [], runs: [], strandSegs: [], cableSegs: [],
            rings: [], fanouts: [], bounds: null, empty: null, nodeById: new Map(), bubbleByCable: new Map(),
        };
        st.plan = plan;
        const cables = this.getFiberCables().filter(c => c && c.id);
        const cableById = new Map(cables.map(c => [c.id, c]));
        const procs = (this._processorsResolved || []).filter(Boolean);

        // ---- the processors: one drawing each, a dot per fiber output
        const procNode = new Map();
        const backupNode = new Map();
        const portsOfProc = (proc) => {
            const cards = (proc.slots || []).filter(s => s && s.card);
            const several = cards.length > 1;
            const ports = [];
            for (const slot of cards) {
                const card = slot.card;
                if (card.linkHost) {
                    const title = slot.name || `Slot ${(slot.index || 0) + 1}`;
                    ports.push({ key: `${card.id}:host`, title, label: title });
                    continue;
                }
                const cdev = this._lvDevice(card.deviceId, 'card', card.deviceName);
                const face = LayoutGearArt.fiberPorts(cdev);
                const titles = Array.isArray(card.trunkTitles) ? card.trunkTitles : [];
                const count = titles.length || face.length;
                const short = several && typeof this.cardShortName === 'function' ? this.cardShortName(proc, card) : '';
                for (let i = 0; i < count; i++) {
                    const title = titles[i] || (face[i] && face[i].title) || `trunk ${i + 1}`;
                    const own = face[i] && face[i].title === title ? face[i].label : title;
                    ports.push({ key: `${card.id}:${i}`, title, label: short ? `${short} ${own}` : own });
                }
            }
            return ports;
        };
        const addNode = (node) => {
            node.dots = new Map();
            plan.nodes.push(node);
            plan.nodeById.set(node.id, node);
            return node;
        };
        for (const proc of procs) {
            const ports = portsOfProc(proc);
            if (!ports.length) continue;
            const name = String(proc.name || '').trim() || proc.deviceName || 'Processor';
            procNode.set(proc.id, addNode({
                id: `proc:${proc.id}`, kind: 'proc', proc, side: 'left',
                device: this._lvDevice(proc.deviceId, 'processor', proc.deviceName),
                name, model: proc.deviceName && proc.deviceName !== name ? proc.deviceName : '',
                ports: ports.map(p => ({ ...p, state: 'free', color: null })),
                place: proc.beachId || '',
            }));
        }
        const backupOf = (proc) => {
            if (backupNode.has(proc.id)) return backupNode.get(proc.id);
            const main = procNode.get(proc.id);
            const bu = proc.backupUnit && String(proc.backupUnit.name || '').trim();
            if (!main || !bu) return main || null;
            const node = addNode({
                id: `proc:${proc.id}:backup`, kind: 'proc', proc, side: 'left', device: main.device,
                name: bu, model: main.model, backup: true,
                ports: main.ports.map(p => ({ ...p, state: 'free', color: null })), place: main.place,
            });
            backupNode.set(proc.id, node);
            return node;
        };

        // ---- the breakout boxes, each with its link ports
        const boxes = typeof this._fiberAllBoxes === 'function' ? this._fiberAllBoxes() : [];
        const boxNode = new Map();
        for (const { box, proc, card } of boxes) {
            const host = box === card;
            const dev = this._lvDevice(box.deviceId, host ? 'card' : 'cvt', box.deviceName);
            const face = LayoutGearArt.fiberPorts(dev);
            const keys = Array.isArray(box.fiberLinkKeys) && box.fiberLinkKeys.length
                ? box.fiberLinkKeys : face.map(p => p.key);
            const titles = box.linkTitles || {};
            const ports = keys.map(key => {
                const title = titles[key] || (typeof this.fiberLinkTitle === 'function' ? this.fiberLinkTitle(key, box) : key);
                return { key, title, label: title, state: 'free', color: null };
            });
            const note = !host && typeof this._bfBoxNote === 'function' ? this._bfBoxNote(box) : '';
            const name = String(box.name || '').trim() || box.displayTitle || box.deviceName || 'Box';
            const model = note.startsWith('backup of ') ? note
                : (box.deviceName && !name.toLowerCase().startsWith(String(box.deviceName).toLowerCase()) ? box.deviceName : '');
            boxNode.set(box.id, addNode({
                id: `box:${box.id}`, kind: 'box', box, proc, card, side: 'right', device: dev,
                name, model, note, ports, place: box.beachId || '',
            }));
        }

        // ---- the runs: every box link on a cable, then every signal
        const legsOf = (raw, last) => {
            const legs = fiberLinkLegs(raw).map(g => ({
                cable: cableById.get(g.cable) || null,
                strands: (g.strands || []).map(Number).filter(Number.isFinite),
                at: g.at || null,
                patched: g.patched || {},
            }));
            if (legs.some(g => !g.cable)) {
                const own = last && cableById.get(last.cable);
                return own ? [{ cable: own, strands: (last.strands || []).map(Number), at: null, patched: last.patched || {} }] : [];
            }
            return legs;
        };
        const copperPorts = [];
        for (const { box, proc, card } of boxes) {
            const node = boxNode.get(box.id);
            for (const l of this.fiberBoxLinks(box)) {
                if (l.copper) { copperPorts.push({ node, key: l.key }); continue; }
                if (!l.cable || !l.link) continue;
                const legs = legsOf(l.link, l.link);
                if (!legs.length) continue;
                const n = Number(l.key.slice(1)) || 1;
                const start = l.backup ? backupOf(proc) : procNode.get(proc.id);
                const startKey = box === card ? `${card.id}:host` : `${card.id}:${(box.trunkIndex || 0) + n - 1}`;
                const ext = this.fiberLinkExtension(l);
                const extFt = ext ? this.parseCableLength(ext.ft) : null;
                plan.runs.push({
                    id: `${box.id}:${l.key}`, kind: 'link', box, key: l.key, legs,
                    title: `${node.name} · ${l.title}`,
                    dashed: !!(l.backup || box.backupOf),
                    start: start ? { node: start, key: startKey } : null,
                    end: { node, key: l.key },
                    fan: ext ? { text: Number.isFinite(extFt) && extFt > 0 ? this.pullLengthText(extFt) : '' } : null,
                    patchedStart: legs[0].patched.processor === true,
                    patchedEnd: legs[legs.length - 1].patched.breakout === true,
                });
            }
        }
        const chipFor = (signal, end) => {
            const e = signal[end] || {};
            const type = fiberSignalTypeName(signal.type);
            const name = String(signal.name || '').trim();
            const where = [String(e.device || '').trim(), String(e.port || '').trim()].filter(Boolean).join(' · ');
            return addNode({
                id: `sig:${signal.id}:${end}`, kind: 'chip', signal, end,
                text1: name ? `${name} · ${type}` : type,
                text2: where || this._lvPlaceName(e.place) || 'No place set',
                place: e.place || '', ports: [{ key: 'end', state: 'free', color: null }],
            });
        };
        for (const signal of (this.project && Array.isArray(this.project.fiberSignals)) ? this.project.fiberSignals : []) {
            if (!signal || !signal.id) continue;
            const legs = legsOf({ legs: signal.legs }, null);
            if (!legs.length) continue;
            const patched = signal.patched || {};
            plan.runs.push({
                id: `sig:${signal.id}`, kind: 'signal', signal, legs,
                title: String(signal.name || '').trim() || fiberSignalTypeName(signal.type),
                dashed: false,
                start: { node: chipFor(signal, 'from'), key: 'end' },
                end: { node: chipFor(signal, 'to'), key: 'end' },
                fan: null,
                patchedStart: patched.from === true,
                patchedEnd: patched.to === true,
            });
        }
        const usedCables = new Set();
        plan.runs.forEach(r => r.legs.forEach(g => usedCables.add(g.cable.id)));
        plan.usedCables = usedCables;
        if (!cables.length || !usedCables.size) {
            plan.empty = cables.length ? 'unused' : 'none';
            st.stats.buildMs = performance.now() - t0;
            return plan;
        }

        // ---- the dots each run lights
        const colorOf = (leg, j = 0) => (this.fiberCableIsSnake(leg.cable) ? C.copper
            : fiberStrandSwatch(leg.strands[j], leg.cable).base);
        const badOn = (leg) => {
            const bad = new Set(fiberBadStrands(leg.cable));
            return leg.strands.some(s => bad.has(s));
        };
        const light = (node, key, leg) => {
            const port = node && node.ports.find(p => p.key === key);
            if (!port) return;
            port.state = badOn(leg) ? 'bad' : 'used';
            port.color = colorOf(leg);
        };
        for (const run of plan.runs) {
            if (run.start) light(run.start.node, run.start.key, run.legs[0]);
            light(run.end.node, run.end.key, run.legs[run.legs.length - 1]);
        }
        copperPorts.forEach(({ node, key }) => {
            const port = node.ports.find(p => p.key === key);
            if (port) { port.state = 'used'; port.color = C.copper; }
        });

        // ---- the groups: processors by place, locations with barrels,
        // screens with their boxes; a signal's end joins the group of its place
        const beachName = (id) => this._lvPlaceName(id);
        const left = new Map();
        const groupOf = new Map();          // node id -> group
        const join = (g, node) => { g.nodes.push(node); groupOf.set(node.id, g); };
        const leftGroup = (place) => {
            const key = place || '';
            if (!left.has(key)) {
                const name = place ? beachName(place) : '';
                left.set(key, { key: `left:${key}`, col: 0, kind: 'procs', place: key,
                                title: name || 'Processors', sub: name || !place ? 'Processors from the show' : '',
                                nodes: [], barrels: [] });
            }
            return left.get(key);
        };
        // backups right after their mains, in the tree's order
        for (const node of plan.nodes.filter(n => n.kind === 'proc' && !n.backup)) {
            join(leftGroup(node.place && beachName(node.place) ? node.place : ''), node);
            const bu = backupNode.get(node.proc.id);
            if (bu) join(groupOf.get(node.id), bu);
        }
        const ats = new Set();
        plan.runs.forEach(r => r.legs.slice(0, -1).forEach(g => { if (g.at) ats.add(g.at); }));
        const mid = new Map();
        const midGroup = (at) => {
            if (!mid.has(at)) {
                mid.set(at, { key: `loc:${at}`, col: 2, kind: 'loc', place: at,
                              title: beachName(at) || 'Location', nodes: [], barrels: [] });
            }
            return mid.get(at);
        };
        ats.forEach(at => midGroup(at));
        const right = new Map();
        const rightGroup = (key, title) => {
            if (!right.has(key)) right.set(key, { key: `right:${key}`, col: 4, kind: 'screen', title, nodes: [], barrels: [] });
            return right.get(key);
        };
        const nodeGroupKey = new Map();
        for (const node of plan.nodes.filter(n => n.kind === 'box')) {
            const box = node.box;
            let key, title;
            const pair = box.backupOf && typeof this.fiberLoopPair === 'function' ? this.fiberLoopPair(box) : null;
            const near = pair && pair.near ? boxNode.get(pair.near.id) : null;
            if (box.beachId && beachName(box.beachId)) {
                key = `beach:${box.beachId}`;
                title = beachName(box.beachId);
            } else if (near && nodeGroupKey.has(near.id)) {
                [key, title] = nodeGroupKey.get(near.id);
            } else if (node.note && !node.note.startsWith('backup of ')) {
                key = `screens:${node.note}`;
                title = node.note;
            } else {
                key = 'none';
                title = 'Not on a screen';
            }
            nodeGroupKey.set(node.id, [key, title]);
            join(rightGroup(key, title), node);
        }
        for (const node of plan.nodes.filter(n => n.kind === 'chip')) {
            const p = node.place;
            if (p && left.has(p)) { join(left.get(p), node); continue; }
            if (p && mid.has(p)) { join(mid.get(p), node); continue; }
            if (p && p.startsWith('screen:')) {
                const name = this._lvPlaceName(p);
                const hit = [...right.entries()].find(([k]) => k.startsWith('screens:')
                    && k.slice(8).split(',').map(s => s.trim()).includes(name));
                join(hit ? hit[1] : rightGroup(`place:${p}`, name || 'Screen'), node);
                continue;
            }
            if (p && beachName(p)) { join(rightGroup(`beach:${p}`, beachName(p)), node); continue; }
            join(rightGroup('place:none', 'No place set'), node);
        }
        const leftGroups = [...left.values()];
        const midGroups = [...mid.values()];
        const rightGroups = [...right.values()];
        plan.groups.push(...leftGroups, ...midGroups, ...rightGroups);

        // ---- sizes
        for (const node of plan.nodes) {
            if (node.kind === 'chip') {
                node.w = Math.ceil(Math.max(this._lvTextW(node.text1, font(700, 12)), this._lvTextW(node.text2, font(400, 11)))) + 40;
                node.h = 38;
                continue;
            }
            const sz = LayoutGearArt.size(node.device, SCALE, { ports: node.ports, name: node.name, model: node.model || '', side: node.side });
            node.w = sz.width;
            node.h = sz.height;
        }
        const widest = (list) => list.reduce((w, n) => Math.max(w, n.w), 0);
        const leftW = Math.max(220, ...leftGroups.map(g => Math.max(widest(g.nodes),
            this._lvTextW(g.title.toUpperCase(), font(700, 15)), this._lvTextW(g.sub, font(400, 12))) + 2 * PAD));
        const rightW = Math.max(200, ...rightGroups.map(g => Math.max(widest(g.nodes),
            this._lvTextW(g.title.toUpperCase(), font(700, 13)))));

        // ---- the barrels, per location (processor_catalog fiber_barrels'
        // count: one per strand, per pair, or per cable pair for a whole-cable
        // coupler)
        const whole = new Map();
        for (const run of plan.runs) {
            run.barrelAt = run.legs.map(() => []);
            for (let i = 0; i < run.legs.length - 1; i++) {
                const a = run.legs[i], b = run.legs[i + 1];
                if (!a.at || !mid.has(a.at)) continue;
                const g = mid.get(a.at);
                const j = fiberBarrelJoin(a.cable, b.cable);
                if (j.per === 'cable') {
                    const key = `${a.at}|${a.cable.id}|${b.cable.id}`;
                    let row = whole.get(key);
                    if (!row) {
                        row = { group: g, join: j, runs: [] };
                        whole.set(key, row);
                        g.barrels.push(row);
                    }
                    row.runs.push(run);
                    a.strands.forEach((_, k) => { run.barrelAt[i][k] = row; });
                    continue;
                }
                const step = j.per === 'pair' ? 2 : 1;
                for (let k = 0; k < a.strands.length; k += step) {
                    const row = { group: g, join: j, runs: [run] };
                    g.barrels.push(row);
                    for (let q = k; q < k + step && q < a.strands.length; q++) run.barrelAt[i][q] = row;
                }
            }
        }
        plan.barrels = midGroups.flatMap(g => g.barrels);

        // ---- the bubbles: a cable's column is between the columns its ends are in
        const colOfNode = (node) => (groupOf.get(node.id) || { col: 0 }).col;
        const ends = new Map();     // cable id -> [min col, max col]
        for (const run of plan.runs) {
            run.legs.forEach((leg, i) => {
                const a = i === 0 ? (run.start ? colOfNode(run.start.node) : 0) : 2;
                const b = i === run.legs.length - 1 ? colOfNode(run.end.node) : 2;
                const was = ends.get(leg.cable.id) || [9, -1];
                ends.set(leg.cable.id, [Math.min(was[0], a, b), Math.max(was[1], a, b)]);
            });
        }
        for (const cable of cables) {
            if (!ends.has(cable.id)) continue;
            const [lo, hi] = ends.get(cable.id);
            const midCol = (lo + hi) / 2;
            const col = midCol <= 1 ? 1 : midCol >= 3 ? 3 : 2;
            const lines = this._lvBubbleLines(cable);
            const w = Math.max(120, Math.ceil(Math.max(this._lvTextW(lines[0], font(700, 15)),
                ...lines.slice(1).map(t => this._lvTextW(t, font(600, 12))))) + 32);
            const h = 14 + 18 + 16 * (lines.length - 1) + 10;
            const bubble = { cable, col, lines, w, h, slots: [] };
            plan.bubbles.push(bubble);
            plan.bubbleByCable.set(cable.id, bubble);
        }

        // ---- columns across
        const midItems = [...midGroups, ...plan.bubbles.filter(b => b.col === 2)];
        for (const g of midGroups) {
            g.w = Math.max(170, Math.ceil(this._lvTextW(g.title.toUpperCase(), font(700, 13))) + 2 * PAD,
                widest(g.nodes) + 2 * PAD);
        }
        const colW = [leftW, widest(plan.bubbles.filter(b => b.col === 1)),
            widest(midItems), widest(plan.bubbles.filter(b => b.col === 3)), rightW];
        const colX = [];
        let x = MARGIN;
        for (let c = 0; c < 5; c++) {
            colX[c] = x;
            if (colW[c] > 0 || c === 0) x += colW[c] + COL_GAP;
        }

        // ---- the two outer columns, top down, in the show's order
        const dotsOf = (node) => {
            if (node.kind === 'chip') {
                const onRight = node.side === 'left';
                const cx = onRight ? node.x + node.w - 12 : node.x + 12;
                const cy = node.y + node.h / 2;
                node.dots.set('end', { x: cx, y: cy, r: 5, ax: onRight ? cx + 5 : cx - 5, ay: cy, side: onRight ? 'right' : 'left' });
                return;
            }
            const at = LayoutGearArt.portPositions(node.device, { x: node.x, y: node.y, scale: SCALE, ports: node.ports,
                                                              name: node.name, model: node.model || '', side: node.side });
            at.forEach((p, i) => node.dots.set(node.ports[i].key, p));
            const sz = LayoutGearArt.size(node.device, SCALE, { ports: node.ports, name: node.name, model: node.model || '', side: node.side });
            node.art = { x: node.x + sz.art.x, y: node.y + sz.art.y, w: sz.art.w, h: sz.art.h };
        };
        let y = MARGIN;
        for (const g of leftGroups) {
            g.x = colX[0];
            g.w = leftW;
            g.y = y;
            let ny = y + HEAD;
            for (const node of g.nodes) {
                node.side = 'left';
                node.x = g.x + g.w - PAD - node.w;
                node.y = ny;
                ny += node.h + NODE_GAP;
                dotsOf(node);
            }
            g.h = Math.max(ny - NODE_GAP + PAD, y + HEAD + PAD) - y;
            y += g.h + GROUP_GAP;
        }
        y = MARGIN;
        for (const g of rightGroups) {
            g.x = colX[4];
            g.w = rightW;
            g.y = y;
            let ny = y + HEAD_RIGHT;
            for (const node of g.nodes) {
                node.side = 'right';
                node.x = g.x;
                node.y = ny;
                ny += node.h + NODE_GAP;
                dotsOf(node);
            }
            g.h = ny - NODE_GAP - y;
            y += g.h + GROUP_GAP;
        }

        // ---- the middle: each item at the average height of the run ends
        // it joins, packed so none overlaps
        const dotY = (end) => {
            if (!end || !end.node || end.node.y == null) return null;
            const d = end.node.dots.get(end.key);
            return d ? d.y : null;
        };
        const avg = (list) => {
            const ok = list.filter(v => v != null && Number.isFinite(v));
            return ok.length ? ok.reduce((s, v) => s + v, 0) / ok.length : null;
        };
        for (const g of midGroups) {
            for (const row of g.barrels) row.want = avg(row.runs.map(r => dotY(r.end)));
            g.barrels.sort((a, b) => (a.want == null ? 1e9 : a.want) - (b.want == null ? 1e9 : b.want));
            const chipsH = g.nodes.reduce((s, n) => s + n.h + 10, 0);
            g.h = HEAD_LOC + g.barrels.length * BARREL_PITCH + (chipsH ? chipsH + 4 : 0) + 12;
            const runs = plan.runs.filter(r => r.legs.some(l => l.at === g.place) || g.nodes.some(n => (r.start && n === r.start.node) || n === r.end.node));
            g.want = avg(runs.flatMap(r => [dotY(r.start), dotY(r.end)]));
        }
        const bubbleWant = (bubble) => avg(plan.runs.flatMap(r => r.legs.some(l => l.cable === bubble.cable)
            ? [dotY(r.start), dotY(r.end)] : []));
        const pack = (items, colIndex, wantOf) => {
            items.forEach(it => { it.wantY = wantOf(it); });
            items.sort((a, b) => (a.wantY == null ? 1e9 : a.wantY) - (b.wantY == null ? 1e9 : b.wantY));
            let bottom = MARGIN - STACK_GAP;
            for (const it of items) {
                const want = it.wantY == null ? bottom + STACK_GAP : it.wantY - it.h / 2;
                it.y = Math.max(want, bottom + STACK_GAP, MARGIN);
                it.x = colX[colIndex] + (colW[colIndex] - it.w) / 2;
                bottom = it.y + it.h;
            }
        };
        pack(midItems, 2, it => (it.barrels ? it.want : bubbleWant(it)));
        for (const g of midGroups) {
            g.barrels.forEach((row, k) => {
                row.cx = g.x + g.w / 2;
                row.cy = g.y + HEAD_LOC + k * BARREL_PITCH + BARREL_PITCH / 2;
                row.half = 8 * BARREL_SCALE;
            });
            let ny = g.y + HEAD_LOC + g.barrels.length * BARREL_PITCH + 6;
            for (const node of g.nodes) {
                node.side = 'left';
                node.x = g.x + (g.w - node.w) / 2;
                node.y = ny;
                ny += node.h + 10;
                dotsOf(node);
            }
        }

        // ---- where each leg of each strand starts and ends
        const point = (end) => {
            const d = end && end.node && end.node.dots.get(end.key);
            return d ? { x: d.ax, y: d.ay, dot: d } : null;
        };
        const barrelSide = (row, towardX) => (towardX < row.cx
            ? { x: row.cx - row.half, y: row.cy } : { x: row.cx + row.half, y: row.cy });
        for (const run of plan.runs) {
            const p0 = run.start ? point(run.start) : null;
            const p1 = point(run.end);
            run.p0 = p0;
            run.p1 = p1;
        }
        // the barrels' heights are in: the two inner columns of bubbles now
        const legEndsY = (bubble) => avg(plan.runs.flatMap(r => r.legs.flatMap((leg, i) => {
            if (leg.cable !== bubble.cable) return [];
            const a = i === 0 ? (r.p0 && r.p0.y) : (r.barrelAt[i - 1][0] && r.barrelAt[i - 1][0].cy);
            const b = i === r.legs.length - 1 ? (r.p1 && r.p1.y) : (r.barrelAt[i][0] && r.barrelAt[i][0].cy);
            return [a, b];
        })));
        pack(plan.bubbles.filter(b => b.col === 1), 1, legEndsY);
        pack(plan.bubbles.filter(b => b.col === 3), 3, legEndsY);
        plan.bubbles.forEach(b => { b.cx = b.x + b.w / 2; b.cy = b.y + b.h / 2; });

        // ---- the strands: per leg, from its start to the bubble and on
        // to its end; each strand of a link a little beside the other
        const legPoints = (run, i, k) => {
            const leg = run.legs[i];
            const bubble = plan.bubbleByCable.get(leg.cable.id);
            const back = i > 0 ? run.barrelAt[i - 1][k] : null;
            const next = i < run.legs.length - 1 ? run.barrelAt[i][k] : null;
            const a = i === 0 ? run.p0 : back ? barrelSide(back, bubble.cx) : null;
            let b = i === run.legs.length - 1 ? run.p1 : next ? barrelSide(next, bubble.cx) : null;
            let fan = null;
            if (b && i === run.legs.length - 1 && run.fan && b.dot) {
                fan = { x: b.x + (b.dot.side === 'left' ? -FAN : FAN), y: b.y, to: { x: b.x, y: b.y } };
                b = { x: fan.x, y: fan.y };
            }
            return { a, b, fan, bubble };
        };
        const slotKey = (run, i, k) => `${run.id}|${i}|${k}`;
        for (const bubble of plan.bubbles) {
            const list = [];
            for (const run of plan.runs) {
                run.legs.forEach((leg, i) => {
                    if (leg.cable !== bubble.cable) return;
                    leg.strands.forEach((s, k) => list.push({ key: slotKey(run, i, k), s, y: legPoints(run, i, k).a }));
                });
            }
            list.sort((p, q) => ((p.y && p.y.y) || 0) - ((q.y && q.y.y) || 0) || p.s - q.s);
            const n = list.length;
            const sp = n > 1 ? Math.min(3.2, (bubble.h - 14) / (n - 1)) : 0;
            bubble.slot = new Map(list.map((it, idx) => [it.key, (idx - (n - 1) / 2) * sp]));
        }
        const curve = (path, a, b) => {
            const dir = b.x >= a.x ? 1 : -1;
            const dx = Math.max(24, Math.abs(b.x - a.x) * 0.5) * dir;
            path.moveTo(a.x, a.y);
            path.bezierCurveTo(a.x + dx, a.y, b.x - dx, b.y, b.x, b.y);
        };
        const box = (pts, pad = 4) => {
            const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
            return { x0: Math.min(...xs) - pad, y0: Math.min(...ys) - pad, x1: Math.max(...xs) + pad, y1: Math.max(...ys) + pad };
        };
        const cableEnds = new Map();
        for (const run of plan.runs) {
            run.legs.forEach((leg, i) => {
                const width = leg.strands.length;
                leg.strands.forEach((s, k) => {
                    const { a, b, fan, bubble } = legPoints(run, i, k);
                    const off = (k - (width - 1) / 2) * RIBBON;
                    const sw = this.fiberCableIsSnake(leg.cable) ? { base: C.copper, tracer: null } : fiberStrandSwatch(s, leg.cable);
                    const yIn = bubble.cy + (bubble.slot.get(slotKey(run, i, k)) || 0);
                    const seg = (from, to, extra = {}) => {
                        const path = new Path2D();
                        curve(path, from, to);
                        plan.strandSegs.push({ path, color: sw.base, tracer: sw.tracer, dashed: run.dashed,
                                               cableId: leg.cable.id, runId: run.id, a: from, b: to,
                                               bbox: box([from, to]), ...extra });
                    };
                    if (a) {
                        const e = { x: a.x <= bubble.cx ? bubble.x : bubble.x + bubble.w, y: yIn };
                        seg({ x: a.x, y: a.y + off }, e);
                    }
                    if (b) {
                        const e = { x: b.x >= bubble.cx ? bubble.x + bubble.w : bubble.x, y: yIn };
                        seg(e, { x: b.x, y: b.y + off });
                    }
                    if (fan) {
                        const path = new Path2D();
                        path.moveTo(fan.x, fan.y + off);
                        path.lineTo(fan.to.x, fan.to.y + off);
                        plan.strandSegs.push({ path, color: sw.base, tracer: null, dashed: false, fan: true,
                                               cableId: leg.cable.id, runId: run.id, bbox: box([fan, fan.to]) });
                    }
                    if (k === 0) {
                        const set = cableEnds.get(leg.cable.id) || new Map();
                        for (const p of [a, b]) if (p) set.set(`${Math.round(p.x)}:${Math.round(p.y)}`, p);
                        cableEnds.set(leg.cable.id, set);
                        if (fan && k === 0) {
                            plan.fanouts.push({ x: fan.x, y: fan.y, text: run.fan.text, cableId: leg.cable.id, color: sw.base });
                            const fpath = new Path2D();
                            fpath.moveTo(fan.x, fan.y);
                            fpath.lineTo(fan.to.x, fan.to.y);
                            plan.cableSegs.push({ path: fpath, cableId: leg.cable.id, runId: run.id, bbox: box([fan, fan.to]), fan: true });
                        }
                    }
                });
                // Live light: a leg's two plugs, at a box or processor dot,
                // or at a barrel's side
                const first = legPoints(run, i, 0);
                if (i === 0 && run.patchedStart && run.p0) {
                    plan.rings.push({ x: run.p0.dot.x, y: run.p0.dot.y, r: run.p0.dot.r + 4, runId: run.id, end: 'start', leg: i });
                } else if (i > 0 && leg.patched.processor === true && first.a) {
                    plan.rings.push({ x: first.a.x, y: first.a.y, r: 6, runId: run.id, end: 'start', leg: i });
                }
                if (i === run.legs.length - 1 && run.patchedEnd && run.p1) {
                    plan.rings.push({ x: run.p1.dot.x, y: run.p1.dot.y, r: run.p1.dot.r + 4, runId: run.id, end: 'end', leg: i });
                } else if (i < run.legs.length - 1 && leg.patched.breakout === true && first.b) {
                    plan.rings.push({ x: first.b.x, y: first.b.y, r: 6, runId: run.id, end: 'end', leg: i });
                }
            });
        }
        // Cables: one line from each place a cable plugs in to its bubble
        for (const bubble of plan.bubbles) {
            for (const p of (cableEnds.get(bubble.cable.id) || new Map()).values()) {
                const e = { x: p.x <= bubble.cx ? bubble.x : bubble.x + bubble.w, y: bubble.cy };
                const path = new Path2D();
                curve(path, p.x <= bubble.cx ? p : e, p.x <= bubble.cx ? e : p);
                plan.cableSegs.push({ path, cableId: bubble.cable.id, a: p, b: e, bbox: box([p, e]) });
            }
        }

        // ---- the whole drawing's extent
        const rects = [...plan.groups, ...plan.bubbles, ...plan.nodes].filter(r => r.x != null);
        plan.bounds = {
            x0: Math.min(...rects.map(r => r.x)) - MARGIN / 2, y0: Math.min(...rects.map(r => r.y)) - MARGIN / 2,
            x1: Math.max(...rects.map(r => r.x + r.w)) + MARGIN / 2, y1: Math.max(...rects.map(r => r.y + r.h)) + MARGIN / 2,
        };
        st.stats.buildMs = performance.now() - t0;
        if (st.sel && !cableById.has(st.sel.cableId)) st.sel = null;
        return plan;
    }

    // ── painting ───────────────────────────────────────────────────────

    _lvRequestPaint() {
        const st = this._lvState();
        if (!st.active || st.raf) return;
        st.raf = requestAnimationFrame(() => {
            st.raf = 0;
            this._lvPaint();
        });
    }

    _lvResize() {
        const canvas = document.getElementById('lv-canvas');
        if (!canvas) return false;
        const dpr = window.devicePixelRatio || 1;
        const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
        const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
        if (canvas.width === w && canvas.height === h) return false;
        canvas.width = w;
        canvas.height = h;
        return true;
    }

    _lvPaint() {
        const st = this._lvState();
        const canvas = document.getElementById('lv-canvas');
        if (!st.active || !canvas) return;
        const t0 = performance.now();
        st.stats.paints += 1;
        const ctx = canvas.getContext('2d');
        const dpr = window.devicePixelRatio || 1;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = C.bg;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const plan = st.plan;
        if (!plan || plan.empty) return;
        const z = st.zoom;
        const k = dpr * z;
        ctx.setTransform(k, 0, 0, k, dpr * st.panX, dpr * st.panY);
        const view = {
            x0: -st.panX / z, y0: -st.panY / z,
            x1: (canvas.width / dpr - st.panX) / z, y1: (canvas.height / dpr - st.panY) / z,
        };
        const seen = (r) => r.x1 >= view.x0 && r.x0 <= view.x1 && r.y1 >= view.y0 && r.y0 <= view.y1;
        const seenRect = (r) => seen({ x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h });

        // the grid
        const step = 24;
        if (step * z >= 7) {
            ctx.strokeStyle = C.grid;
            ctx.lineWidth = 1 / z;
            ctx.beginPath();
            for (let gx = Math.floor(view.x0 / step) * step; gx <= view.x1; gx += step) { ctx.moveTo(gx, view.y0); ctx.lineTo(gx, view.y1); }
            for (let gy = Math.floor(view.y0 / step) * step; gy <= view.y1; gy += step) { ctx.moveTo(view.x0, gy); ctx.lineTo(view.x1, gy); }
            ctx.stroke();
        }

        // the groups
        for (const g of plan.groups) {
            if (!seenRect(g)) continue;
            ctx.save();
            if (g.kind === 'procs' || g.kind === 'loc') {
                this._lvRoundRect(ctx, g.x, g.y, g.w, g.h, 10);
                if (g.kind === 'loc') { ctx.fillStyle = C.locFill; ctx.fill(); }
                ctx.setLineDash([6, 5]);
                ctx.lineWidth = 1.5;
                ctx.strokeStyle = g.kind === 'loc' ? C.loc : C.group;
                ctx.stroke();
                ctx.setLineDash([]);
            }
            ctx.textBaseline = 'alphabetic';
            ctx.textAlign = 'left';
            if (g.kind === 'procs') {
                ctx.font = font(700, 15);
                ctx.fillStyle = C.text;
                ctx.fillText(g.title.toUpperCase(), g.x + PAD, g.y + 24);
                if (g.sub) {
                    ctx.font = font(400, 12);
                    ctx.fillStyle = C.muted;
                    ctx.fillText(g.sub, g.x + PAD, g.y + 40);
                }
            } else if (g.kind === 'loc') {
                ctx.font = font(700, 13);
                ctx.fillStyle = C.loc;
                ctx.fillText(g.title.toUpperCase(), g.x + PAD, g.y + 22);
            } else {
                ctx.font = font(700, 13);
                ctx.fillStyle = C.screen;
                ctx.fillText(g.title.toUpperCase(), g.x, g.y + 15);
            }
            ctx.restore();
        }

        // the curves: the selected fiber's last, on top
        const sel = st.sel;
        const lw = Math.max(2, 1.3 / z);
        ctx.lineCap = 'round';
        if (st.show === 'cables') {
            const segs = plan.cableSegs;
            for (const pass of [false, true]) {
                for (const s of segs) {
                    const on = !!sel && s.cableId === sel.cableId;
                    if (on !== pass || !seen(s.bbox)) continue;
                    ctx.globalAlpha = sel && !on ? 0.3 : 1;
                    ctx.setLineDash(s.fan ? [3, 3] : []);
                    ctx.lineWidth = on ? lw * 2.4 : lw * 1.6;
                    ctx.strokeStyle = on ? C.sel : C.cable;
                    ctx.stroke(s.path);
                }
            }
        } else {
            for (const pass of [false, true]) {
                for (const s of plan.strandSegs) {
                    const on = !!sel && s.cableId === sel.cableId;
                    if (on !== pass || !seen(s.bbox)) continue;
                    const run = !!sel && sel.runId && s.runId === sel.runId;
                    ctx.globalAlpha = sel && !on ? 0.22 : 1;
                    const w = run ? lw * 1.9 : on ? lw * 1.35 : lw;
                    ctx.setLineDash(s.fan ? [3, 3] : s.dashed ? [7, 5] : []);
                    // a dark or light casing, so a black strand shows on the
                    // dark ground and a white one keeps its edge
                    ctx.lineWidth = w + 1.6 / z;
                    ctx.strokeStyle = this._lvDark(s.color) ? '#6d7179' : 'rgba(0, 0, 0, 0.55)';
                    ctx.stroke(s.path);
                    ctx.lineWidth = w;
                    ctx.strokeStyle = s.color;
                    ctx.stroke(s.path);
                    if (s.tracer) {
                        ctx.setLineDash([2, 5]);
                        ctx.lineWidth = w * 0.55;
                        ctx.strokeStyle = s.tracer;
                        ctx.stroke(s.path);
                    }
                }
            }
        }
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;

        // the fan-outs' lengths
        ctx.font = font(700, 11);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        for (const f of plan.fanouts) {
            if (!f.text || !seen({ x0: f.x - 30, y0: f.y - 20, x1: f.x + 30, y1: f.y + 4 })) continue;
            ctx.globalAlpha = sel && sel.cableId !== f.cableId ? 0.35 : 1;
            ctx.fillStyle = C.text;
            ctx.fillText(f.text, f.x, f.y - 8);
            ctx.beginPath();
            ctx.arc(f.x, f.y, 2.6, 0, Math.PI * 2);
            ctx.fillStyle = f.color;
            ctx.fill();
        }
        ctx.globalAlpha = 1;

        // the bubbles
        for (const b of plan.bubbles) {
            if (!seenRect(b)) continue;
            const on = !!sel && sel.cableId === b.cable.id;
            ctx.save();
            ctx.globalAlpha = sel && !on ? 0.55 : 1;
            this._lvRoundRect(ctx, b.x, b.y, b.w, b.h, 14);
            ctx.fillStyle = C.bubble;
            ctx.fill();
            ctx.lineWidth = on ? 4 : 1;
            ctx.strokeStyle = on ? C.sel : '#d6d8dc';
            ctx.stroke();
            ctx.fillStyle = C.bubbleText;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'alphabetic';
            let ty = b.y + 14 + 14;
            b.lines.forEach((t, i) => {
                ctx.font = i === 0 ? font(700, 15) : font(600, 12);
                ctx.fillText(t, b.cx, ty);
                ty += i === 0 ? 17 : 16;
            });
            ctx.restore();
        }

        // the barrels
        for (const row of plan.barrels) {
            if (!seen({ x0: row.cx - 20, y0: row.cy - 12, x1: row.cx + 20, y1: row.cy + 12 })) continue;
            ctx.save();
            ctx.globalAlpha = sel && !row.runs.some(r => r.legs.some(l => l.cable.id === sel.cableId)) ? 0.5 : 1;
            LayoutGearArt.drawBarrel(ctx, row.cx, row.cy, BARREL_SCALE);
            ctx.restore();
        }

        // the gear
        const artScale = Math.max(1, Math.min(8, Math.round(SCALE * k)));
        for (const node of plan.nodes) {
            if (node.x == null || !seenRect(node)) continue;
            if (node.kind === 'chip') this._lvPaintChip(ctx, node);
            else this._lvPaintGear(ctx, node, artScale, SCALE * k);
        }

        // Live light: the ends checked off
        if (st.live) {
            ctx.lineWidth = 2.6;
            ctx.strokeStyle = C.live;
            ctx.shadowColor = 'rgba(63, 211, 90, 0.8)';
            ctx.shadowBlur = 6 * k;
            for (const r of plan.rings) {
                if (!seen({ x0: r.x - r.r, y0: r.y - r.r, x1: r.x + r.r, y1: r.y + r.r })) continue;
                ctx.beginPath();
                ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
                ctx.stroke();
            }
            ctx.shadowBlur = 0;
        }
        const ms = performance.now() - t0;
        st.stats.paintMs.push(ms);
        if (st.stats.paintMs.length > 240) st.stats.paintMs.splice(0, 120);
    }

    _lvDark(hex) {
        const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
        if (!m) return false;
        const n = parseInt(m[1], 16);
        const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
        return lum < 0.22;
    }

    _lvRoundRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }

    // One processor or box: its name line, its art at the scale nearest the
    // zoom (crisp), and its dots with their labels (the gear art's layout).
    _lvPaintGear(ctx, node, artScale, want) {
        const nameSize = 9 + SCALE;
        const portSize = 7 + SCALE;
        const pad = Math.max(3, SCALE + 2);
        ctx.save();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        const by = node.y + Math.round(nameSize * 1.02);
        ctx.font = font(700, nameSize);
        ctx.fillStyle = C.text;
        ctx.fillText(node.name, node.art.x, by);
        if (node.model) {
            const nx = node.art.x + ctx.measureText(node.name).width;
            ctx.font = font(400, nameSize);
            ctx.fillStyle = C.muted;
            ctx.fillText(` · ${node.model}`, nx, by);
        }
        const art = LayoutGearArt.artCanvas(node.device, artScale);
        if (art) {
            ctx.imageSmoothingEnabled = want < artScale - 0.01 && artScale === 1;
            ctx.drawImage(art, node.art.x, node.art.y, node.art.w, node.art.h);
        }
        ctx.font = font(500, portSize);
        ctx.textBaseline = 'middle';
        node.ports.forEach(p => {
            const d = node.dots.get(p.key);
            if (!d) return;
            ctx.fillStyle = C.muted;
            if (d.side === 'right') {
                ctx.textAlign = 'right';
                ctx.fillText(p.label, d.x - d.r - pad, d.y + 0.5);
            } else {
                ctx.textAlign = 'left';
                ctx.fillText(p.label, d.x + d.r + pad, d.y + 0.5);
            }
            LayoutGearArt.drawPortDot(ctx, d.x, d.y, d.r, p.state, p.color);
        });
        ctx.restore();
    }

    // A signal's end: what it is and where it plugs in, with its dot.
    _lvPaintChip(ctx, node) {
        ctx.save();
        this._lvRoundRect(ctx, node.x, node.y, node.w, node.h, 8);
        ctx.fillStyle = C.chip;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = C.chipEdge;
        ctx.stroke();
        const d = node.dots.get('end');
        const tx = node.side === 'left' ? node.x + 10 : node.x + 26;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.font = font(700, 12);
        ctx.fillStyle = C.text;
        ctx.fillText(node.text1, tx, node.y + 16);
        ctx.font = font(400, 11);
        ctx.fillStyle = C.muted;
        ctx.fillText(node.text2, tx, node.y + 30);
        const p = node.ports[0];
        if (d) LayoutGearArt.drawPortDot(ctx, d.x, d.y, d.r, p.state, p.color);
        ctx.restore();
    }

    // The empty view: what to do to get fiber here.
    _lvShowEmpty(kind) {
        const box = document.getElementById('lv-empty');
        if (!box) return;
        box.hidden = !kind;
        const view = document.getElementById('lv-view');
        if (view) view.classList.toggle('lv-is-empty', !!kind);
        if (!kind) return;
        const head = box.querySelector('.lv-empty-head');
        const text = box.querySelector('.lv-empty-text');
        if (head) head.textContent = kind === 'unused' ? 'No fiber is plugged in yet' : 'No fiber in this show yet';
        if (text) {
            text.textContent = kind === 'unused'
                ? 'The show has fiber cables, but none runs to a breakout box yet. On the Data tab, open a breakout box’s cable sheet with its ≡ in the Hardware tray and pick a fiber for its input. It shows here as soon as it is picked.'
                : 'Fiber is added on the Data tab: open a breakout box’s cable sheet with its ≡ in the Hardware tray and pick New TAC, New MTP or an opticalCON for its input. It shows here as soon as it is made.';
        }
    }

    // ── moving around ──────────────────────────────────────────────────

    _lvViewSize() {
        const canvas = document.getElementById('lv-canvas');
        return canvas ? { w: canvas.clientWidth, h: canvas.clientHeight } : { w: 0, h: 0 };
    }

    _lvFit() {
        const st = this._lvState();
        const plan = st.plan;
        const { w, h } = this._lvViewSize();
        st.fittedFor = this.project;
        st.moved = false;
        if (!plan || !plan.bounds || w < 10 || h < 10) {
            st.zoom = 1;
            st.panX = 0;
            st.panY = 0;
        } else {
            const b = plan.bounds;
            const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
            st.zoom = Math.max(ZMIN, Math.min(1.25, (w * 0.96) / bw, (h * 0.96) / bh));
            st.panX = (w - bw * st.zoom) / 2 - b.x0 * st.zoom;
            st.panY = (h - bh * st.zoom) / 2 - b.y0 * st.zoom;
        }
        this._lvZoomReadout();
        this._lvRequestPaint();
    }

    _lvZoomAt(factor, sx, sy) {
        const st = this._lvState();
        const z = Math.max(ZMIN, Math.min(ZMAX, st.zoom * factor));
        if (sx == null) {
            const { w, h } = this._lvViewSize();
            sx = w / 2;
            sy = h / 2;
        }
        const wx = (sx - st.panX) / st.zoom;
        const wy = (sy - st.panY) / st.zoom;
        st.zoom = z;
        st.panX = sx - wx * z;
        st.panY = sy - wy * z;
        st.moved = true;
        this._lvZoomReadout();
        this._lvRequestPaint();
    }

    _lvZoomReadout() {
        const el = document.getElementById('lv-zoom-level');
        if (el) el.textContent = `${Math.round(this._lvState().zoom * 100)}%`;
    }

    // Center the view on a world point, keeping the zoom.
    _lvCenterOn(x, y) {
        const st = this._lvState();
        const { w, h } = this._lvViewSize();
        st.panX = w / 2 - x * st.zoom;
        st.panY = h / 2 - y * st.zoom;
        st.moved = true;
        this._lvRequestPaint();
    }

    _lvWorld(e) {
        const st = this._lvState();
        const canvas = document.getElementById('lv-canvas');
        const r = canvas.getBoundingClientRect();
        const sx = e.clientX - r.left, sy = e.clientY - r.top;
        return { sx, sy, x: (sx - st.panX) / st.zoom, y: (sy - st.panY) / st.zoom };
    }

    // What is under a world point: a bubble, else a strand (or a cable's
    // line), as { cableId, runId }; null for nothing.
    _lvHit(x, y) {
        const st = this._lvState();
        const plan = st.plan;
        if (!plan || plan.empty) return null;
        for (let i = plan.bubbles.length - 1; i >= 0; i--) {
            const b = plan.bubbles[i];
            if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return { cableId: b.cable.id, runId: null };
        }
        if (!this._lvHitCtx) {
            const c = document.createElement('canvas');
            c.width = 2;
            c.height = 2;
            this._lvHitCtx = c.getContext('2d');
        }
        const g = this._lvHitCtx;
        const tol = 9 / st.zoom;
        g.lineWidth = tol;
        const segs = st.show === 'cables' ? plan.cableSegs : plan.strandSegs;
        for (let i = segs.length - 1; i >= 0; i--) {
            const s = segs[i];
            if (x < s.bbox.x0 - tol || x > s.bbox.x1 + tol || y < s.bbox.y0 - tol || y > s.bbox.y1 + tol) continue;
            if (g.isPointInStroke(s.path, x, y)) return { cableId: s.cableId, runId: s.runId || null };
        }
        return null;
    }

    // What a hover names: the cable, and the run a strand is on.
    _lvHitWords(hit) {
        const cable = this.getFiberCable(hit.cableId);
        const name = cable ? (cable.name || this.fiberCableTypeText(cable)) : '';
        const plan = this._lvState().plan;
        const run = hit.runId && plan ? plan.runs.find(r => r.id === hit.runId) : null;
        return run ? `${run.title} on ${name}` : name;
    }

    _lvWire() {
        const st = this._lvState();
        if (st.wired) return;
        const canvas = document.getElementById('lv-canvas');
        const view = document.getElementById('lv-view');
        if (!canvas || !view) return;
        st.wired = true;
        const renderer = () => window.canvasRenderer || {};
        canvas.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 && e.button !== 1) return;
            e.preventDefault();
            canvas.setPointerCapture(e.pointerId);
            const p = this._lvWorld(e);
            st.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, panX: st.panX, panY: st.panY,
                        moved: false, click: e.button === 0 && !renderer().spacePressed, at: p };
            view.classList.add('lv-panning');
        });
        canvas.addEventListener('pointermove', (e) => {
            const d = st.drag;
            if (d && d.id === e.pointerId) {
                const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
                if (!d.moved && Math.hypot(dx, dy) < 4) return;
                d.moved = true;
                st.moved = true;
                st.panX = d.panX + dx;
                st.panY = d.panY + dy;
                this._lvRequestPaint();
                return;
            }
            // what a click would pick, under the pointer (one test a frame)
            st.hoverAt = e;
            if (st.hoverRaf) return;
            st.hoverRaf = requestAnimationFrame(() => {
                st.hoverRaf = 0;
                const p = this._lvWorld(st.hoverAt);
                const hit = this._lvHit(p.x, p.y);
                canvas.classList.toggle('lv-pointing', !!hit);
                canvas.title = hit ? this._lvHitWords(hit) : '';
            });
        });
        const end = (e) => {
            const d = st.drag;
            if (!d || d.id !== e.pointerId) return;
            st.drag = null;
            view.classList.remove('lv-panning');
            if (d.moved || !d.click || e.type === 'pointercancel') return;
            const hit = this._lvHit(d.at.x, d.at.y);
            this._lvSelect(hit ? hit.cableId : null, hit ? hit.runId : null);
        };
        canvas.addEventListener('pointerup', end);
        canvas.addEventListener('pointercancel', end);
        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const p = this._lvWorld(e);
            if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 1) {
                st.panX -= e.deltaX;
                st.panY -= e.deltaY;
                st.moved = true;
                this._lvRequestPaint();
                return;
            }
            if (Math.abs(e.deltaY) < 1) return;
            this._lvZoomAt(e.deltaY < 0 ? WHEEL : 1 / WHEEL, p.sx, p.sy);
        }, { passive: false });
        // A view nobody has moved yet stays fitted as the window and the
        // panels around it change size; a moved one keeps its place.
        const ro = new ResizeObserver(() => {
            if (!st.active || !this._lvResize()) return;
            if (!st.moved && st.fittedFor === this.project) this._lvFit();
            else this._lvRequestPaint();
        });
        ro.observe(canvas);
        const click = (id, run) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('click', (e) => { e.preventDefault(); run(); });
        };
        click('lv-zoom-out', () => this._lvZoomAt(1 / STEP));
        click('lv-zoom-in', () => this._lvZoomAt(STEP));
        click('lv-fit', () => this._lvFit());
        click('lv-show-strands', () => this._lvSetShow('strands'));
        click('lv-show-cables', () => this._lvSetShow('cables'));
        click('lv-live', () => this._lvSetLive(!st.live));
        click('lv-empty-go', () => {
            const tab = document.querySelector('#view-tabs .view-tab[data-mode="data-flow"]');
            if (tab) tab.click();
        });
        document.addEventListener('keydown', (e) => {
            if (!st.active || e.key !== 'Escape' || !st.sel) return;
            if (typeof window.isTypingTarget === 'function' && window.isTypingTarget(document.activeElement)) return;
            if (document.querySelector('.modal[style*="flex"], .modal[style*="block"]')) return;
            this._lvSelect(null);
        });
        this._lvSyncBar();
    }

    _lvSetShow(show) {
        const st = this._lvState();
        st.show = show === 'cables' ? 'cables' : 'strands';
        this._lvSavePrefs();
        this._lvSyncBar();
        this._lvRequestPaint();
    }

    _lvSetLive(on) {
        const st = this._lvState();
        st.live = !!on;
        this._lvSavePrefs();
        this._lvSyncBar();
        this._lvRequestPaint();
    }

    _lvSyncBar() {
        const st = this._lvState();
        const set = (id, on) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.classList.toggle('active', on);
            el.setAttribute('aria-pressed', on ? 'true' : 'false');
        };
        set('lv-show-strands', st.show === 'strands');
        set('lv-show-cables', st.show === 'cables');
        set('lv-live', st.live);
        this._lvZoomReadout();
    }

    // ── the panels ─────────────────────────────────────────────────────

    // Pick a fiber (null: none). `runId` is the strand's run, drawn bolder.
    _lvSelect(cableId, runId = null, { center = false } = {}) {
        const st = this._lvState();
        const was = st.sel && st.sel.cableId;
        st.sel = cableId ? { cableId, runId } : null;
        if (was !== cableId) st.editing = null;
        if (center && cableId && st.plan) {
            const b = st.plan.bubbleByCable.get(cableId);
            if (b) this._lvCenterOn(b.cx, b.cy);
        }
        this._lvRenderSide();
        this._lvRenderLists();
        this._lvRequestPaint();
        if (cableId && was !== cableId) {
            const cable = this.getFiberCable(cableId);
            sendClientLog('layout_view_select', { cable: cable ? cable.name : cableId, strand: !!runId });
        }
    }

    // "Selected fiber": the cable's figures off the model, its strands, the
    // windows that work on it, and what goes on the pick list for it.
    _lvRenderSide() {
        const side = document.getElementById('lv-side-body');
        if (!side) return;
        const st = this._lvState();
        // a field in the cable's editor keeps its focus through the redraw
        const active = document.activeElement;
        const keep = active && side.contains(active) && active.dataset ? active.dataset.lrdField : null;
        side.innerHTML = '';
        const cable = st.sel ? this.getFiberCable(st.sel.cableId) : null;
        const el = (tag, cls, text) => {
            const n = document.createElement(tag);
            if (cls) n.className = cls;
            if (text != null) n.textContent = text;
            return n;
        };
        if (!cable) {
            side.appendChild(el('p', 'lv-side-none', 'Click a fiber cable or a strand to see it here.'));
            return;
        }
        const snake = this.fiberCableIsSnake(cable);
        const pick = typeof this.fiberPickRows === 'function' ? this.fiberPickRows(cable.id) : null;
        side.appendChild(el('div', 'lv-side-name', cable.name || this.fiberCableTypeText(cable)));
        side.lastChild.dataset.lvField = 'name';
        const ends = this._lvRoute(cable.id);
        const route = ends ? `${ends.from.join(', ') || 'Not placed'} → ${ends.to.join(', ') || 'Not placed'}` : 'Not in use yet';
        side.appendChild(el('div', 'lv-side-route', route));
        side.lastChild.dataset.lvField = 'route';
        const facts = el('dl', 'lv-facts');
        const fact = (key, label, value) => {
            const dt = el('dt', null, label);
            const dd = el('dd', null, value);
            dd.dataset.lvField = key;
            facts.appendChild(dt);
            facts.appendChild(dd);
        };
        const kind = this.fiberCableIsStranded(cable) ? `${this.fiberKindWord(cable.kind)} ${cable.strands}`
            + (cable.kind === 'mtp' ? ` ${this.fiberMtpPolarityWord(cable)}` : '')
            : snake ? this.catSnakeKindText(cable) : this.fiberKindWord(cable.kind);
        fact('fiber', snake ? 'Cable' : 'Fiber', kind);
        if (!snake) {
            fact('ends', 'Ends', this.fiberCableEndText(cable) || 'Not set');
            fact('mode', 'Mode', this.fiberModeWord(this.fiberCableMode(cable)) || 'Not stated');
        }
        const ft = this.parseCableLength(cable.ft);
        fact('length', 'Length', Number.isFinite(ft) && ft > 0 ? this.pullLengthText(ft) : 'No length');
        const positions = fiberStrandPositions(cable);
        const bad = new Set(fiberBadStrands(cable));
        const used = this.fiberStrandHolders(cable.id);
        const spare = positions.filter(s => !bad.has(s) && !used.has(s)).length;
        const words = [`${used.size} used`, `${spare} spare`];
        if (!snake) words.push(`${bad.size} bad`);
        fact('strands', snake ? 'Channels' : 'Strands', words.join(' · '));
        side.appendChild(facts);
        if (!snake) {
            side.appendChild(el('div', 'lv-side-head', 'Strands'));
            const grid = el('div', 'lv-swatches');
            for (const n of positions) {
                const sw = fiberStrandSwatch(n, cable);
                const s = el('span', 'lv-swatch');
                const state = bad.has(n) ? 'bad' : used.has(n) ? 'used' : 'spare';
                s.classList.add(`lv-swatch-${state}`);
                s.dataset.strand = String(n);
                s.dataset.state = state;
                if (state !== 'bad') {
                    s.style.setProperty('--lv-sw', sw.base);
                    if (sw.tracer) s.style.setProperty('--lv-tr', sw.tracer);
                    if (sw.tracer) s.classList.add('lv-swatch-tracer');
                }
                s.title = `${fiberStrandName(n, cable)}: ${state === 'bad' ? 'bad' : state === 'used' ? 'in use' : 'spare'}`;
                grid.appendChild(s);
            }
            side.appendChild(grid);
        }
        const actions = el('div', 'lv-side-actions');
        const button = (key, text, tip, run, cls = '') => {
            const b = el('button', `btn lv-side-btn ${cls}`.trim(), text);
            b.type = 'button';
            b.dataset.lvAction = key;
            b.setAttribute('data-tooltip', tip);
            b.addEventListener('click', (e) => { e.preventDefault(); run(); });
            actions.appendChild(b);
            return b;
        };
        if (!snake) {
            button('strands', 'Strands… (swap, mark bad)',
                `Strands, Every strand of ${cable.name || 'this fiber'}: swap the links on them, or mark one bad.`,
                () => this.openStrands(cable.id));
            button('phone', 'Patch on a phone (QR)',
                'Patch on a phone, Show a QR code. Scan it with a phone to check off each plug at either end and mark bad strands.',
                () => this.openFiberPhoneDialog(cable.id));
        }
        const editing = st.editing === cable.id;
        button('edit', editing ? 'Close the editor' : 'Edit fiber…',
            `Edit fiber, ${cable.name || 'This fiber'}’s name, ${snake ? 'kind, channels' : 'strand count, ends'} and length. Each change is one undo step.`,
            () => { st.editing = editing ? null : cable.id; this._lvRenderSide(); }, editing ? '' : 'btn-primary');
        side.appendChild(actions);
        if (editing && typeof this._dockBuildFiberEditor === 'function') {
            const list = el('datalist');
            list.id = 'hw-fiber-connectors-lv';
            TAC_CONNECTORS.forEach(c => { const o = el('option'); o.value = c; list.appendChild(o); });
            side.appendChild(list);
            const ed = this._dockBuildFiberEditor({ id: 'lv' }, { cable });
            ed.classList.add('lv-editor');
            ed.querySelectorAll(`[data-lrd-field="fiber-edit-done-${cable.id}"]`).forEach(b => {
                b.addEventListener('click', () => { st.editing = null; this._lvRenderSide(); });
            });
            side.appendChild(ed);
        }
        if (pick) {
            const box = el('div', 'lv-pick');
            box.appendChild(el('div', 'lv-pick-head', 'Goes on the pick list'));
            const line = (text) => { const d = el('div', 'lv-pick-row', text); box.appendChild(d); };
            pick.cables.forEach(r => line(`${r.qty} × ${r.type} · ${r.length}`));
            pick.barrels.forEach(r => line(`${r.qty} × ${r.type}${r.where ? ` at ${r.where}` : ''}`));
            pick.breakouts.forEach(r => line(`${r.qty} × ${r.type}`));
            // the pick list is the paper's: a fiber only to boxes no shown
            // screen uses is not on it
            if (!pick.cables.length) {
                box.appendChild(el('div', 'lv-pick-row lv-pick-none',
                    'Nothing yet: no screen that prints uses this fiber’s boxes.'));
            }
            side.appendChild(box);
        }
        if (keep) {
            const again = side.querySelector(`[data-lrd-field="${keep}"]`);
            if (again) again.focus();
        }
    }

    // Where a cable runs, as the pick list says it (app-binder-fiber.js
    // _bfShowRuns): from the place each leg on it starts, a processor's
    // location or name, a barrel's location, a signal's place; to where
    // each ends, a box's location, else its screens, else its name. Read
    // off the drawing's runs, so a fiber the paper leaves out still says
    // where it goes. null where no run takes it.
    _lvRoute(cableId) {
        const plan = this._lvState().plan;
        if (!plan || !plan.runs) return null;
        const from = [], to = [];
        const add = (list, name) => { const n = String(name || '').trim(); if (n && !list.includes(n)) list.push(n); };
        for (const run of plan.runs) {
            run.legs.forEach((leg, i) => {
                if (leg.cable.id !== cableId) return;
                if (i > 0) add(from, this._lvPlaceName(run.legs[i - 1].at));
                else if (run.kind === 'signal') add(from, this._lvPlaceName((run.signal.from || {}).place) || (run.signal.from || {}).device);
                else if (run.start) add(from, this._lvPlaceName(run.start.node.proc.beachId) || run.start.node.name);
                if (i < run.legs.length - 1) add(to, this._lvPlaceName(leg.at));
                else if (run.kind === 'signal') add(to, this._lvPlaceName((run.signal.to || {}).place) || (run.signal.to || {}).device);
                else {
                    const note = run.end.node.note || '';
                    add(to, this.pullLocationOf(run.box) || (note.startsWith('backup of ') ? '' : note)
                        || (typeof this._bBoxTitle === 'function' ? this._bBoxTitle(run.box) : run.end.node.name));
                }
            });
        }
        return from.length || to.length ? { from, to } : null;
    }

    // The left panel's lists: the show's fibers (a click picks one and
    // brings it into view) and its locations, with what is at each.
    _lvRenderLists() {
        const st = this._lvState();
        const fibers = document.getElementById('lv-fibers');
        const places = document.getElementById('lv-locations');
        if (!fibers || !places) return;
        const plan = st.plan;
        const used = plan && plan.usedCables ? plan.usedCables : new Set();
        fibers.innerHTML = '';
        const cables = this.getFiberCables().filter(c => c && c.id);
        if (!cables.length) {
            const p = document.createElement('p');
            p.className = 'lv-note';
            p.textContent = 'None yet.';
            fibers.appendChild(p);
        }
        for (const cable of cables) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'lv-row';
            b.dataset.cable = cable.id;
            if (st.sel && st.sel.cableId === cable.id) b.classList.add('active');
            const name = document.createElement('span');
            name.className = 'lv-row-name';
            name.textContent = cable.name || this.fiberCableTypeText(cable);
            const sub = document.createElement('span');
            sub.className = 'lv-row-sub';
            const lines = this._lvBubbleLines(cable);
            sub.textContent = (lines.length > 2 ? lines.slice(1) : lines.slice(-1)).join(' · ')
                + (used.has(cable.id) ? '' : ' · not in use');
            b.appendChild(name);
            b.appendChild(sub);
            b.addEventListener('click', () => this._lvSelect(cable.id, null, { center: true }));
            fibers.appendChild(b);
        }
        places.innerHTML = '';
        const beaches = (this.project && Array.isArray(this.project.beaches) ? this.project.beaches : []).filter(b => b && b.id);
        if (!beaches.length) {
            const p = document.createElement('p');
            p.className = 'lv-note';
            p.textContent = 'None yet. Locations are the show’s beaches, in the Screens panel.';
            places.appendChild(p);
        }
        for (const beach of beaches) {
            const groups = plan && !plan.empty ? plan.groups.filter(g => g.place === beach.id || g.key === `right:beach:${beach.id}`) : [];
            const procs = groups.filter(g => g.kind === 'procs').reduce((s, g) => s + g.nodes.filter(n => n.kind === 'proc').length, 0);
            const barrels = groups.filter(g => g.kind === 'loc').reduce((s, g) => s + g.barrels.length, 0);
            const boxes = groups.filter(g => g.kind === 'screen').reduce((s, g) => s + g.nodes.filter(n => n.kind === 'box').length, 0);
            const bits = [];
            if (procs) bits.push(`${procs} processor${procs === 1 ? '' : 's'}`);
            if (barrels) bits.push(`${barrels} barrel${barrels === 1 ? '' : 's'}`);
            if (boxes) bits.push(`${boxes} box${boxes === 1 ? '' : 'es'}`);
            const g = groups[0];
            const row = document.createElement(g ? 'button' : 'div');
            row.className = 'lv-row' + (g ? '' : ' lv-row-still');
            row.dataset.beach = beach.id;
            if (g) {
                row.type = 'button';
                row.addEventListener('click', () => this._lvCenterOn(g.x + g.w / 2, g.y + Math.min(g.h, 300) / 2));
            }
            const name = document.createElement('span');
            name.className = 'lv-row-name';
            name.textContent = String(beach.name || '').trim() || 'Location';
            const sub = document.createElement('span');
            sub.className = 'lv-row-sub';
            sub.textContent = bits.join(' · ') || 'No fiber here';
            row.appendChild(name);
            row.appendChild(sub);
            places.appendChild(row);
        }
    }
}

for (const k of Object.getOwnPropertyNames(_LayoutView.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_LayoutView.prototype, k));
    }
}
