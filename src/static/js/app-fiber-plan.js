// app-fiber-plan: the FIBER PLAN tab - the show's LED fiber drawn live
// (owner, 2026-12-19, from the approved round 2 mockups).
//
//   LEFT    every processor as a small pixel-art front view
//           (static/img/fiber-plan, tools/fiber_plan_sprites.py), its name
//           above it and a dot for each fiber output, inside the zone of
//           the location (beach) it stands at - "Video World" usually;
//   MIDDLE  one bubble per fiber cable, every link's strand fanning into
//           it from the output and out of it to the box, in the strand's
//           color, light running along it while Live light is on; a
//           link's extension is the dashed line before the box;
//   RIGHT   every breakout box (XD, CVT, RS12 ...) with a dot per input,
//           grouped by the screens it feeds, and at the far right one
//           small tile per screen, split into one part per box that feeds
//           it: a box's wire lands on its own part, its backup's dashed on
//           the same part.
//
// It draws what the Data tab's hardware already holds - the resolved
// processors, their boxes and links (app-fiber.js fiberBoxLinks), the
// show's fiber cables, the beaches - and every link edit is the same
// request the processor panel sends (POST /api/fiber-cables with a link,
// PUT .../fiber-links/<key>, PUT a box's or a processor's beachId). Its own
// record is project.fiberPlan (PUT /api/project/fiber-plan): the barrels,
// the ONE barrel record every reader goes through (fiber-strands.js
// fiberLinkLegs, processor_catalog fiber_link_legs), the outputs patched
// to a fiber's end, and Auto patch. So the binder, the pull list, the
// Strands window and the phone page read the result with nothing else to
// keep in step. Purely LED
// fiber, SFP and network links: no SDI or other signals (owner).
//
// WHO FEEDS WHOM is fixed by the hardware: a box hangs on its card's trunk
// (box.trunkIndex), so output OPT 3 feeds the box covering trunk 3 on its
// link p(3 - trunkIndex + 1), and a backup unit's same output feeds b(k).
// A drag from a dot to a dot therefore never invents a pairing: it picks
// the FIBER that carries one (the Add fiber window), and a drop on the
// wrong box says which box that output feeds.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';
import { FIBER_STRAND_SUGGESTIONS, TAC_CONNECTORS, FIBER_EXTENSION_KINDS, PLAIN_COLOR, MTP_BREAKOUT_CONNECTORS, MTP_END_WORDS } from './app-fiber.js';
import { FIBER_LIFTED, fiberBarrelJoin, fiberBarrelLands, fiberBarrelMap, fiberBarrelQtyText, fiberBarrelShares, fiberBadStrands, fiberGoodFree, fiberLinkLegs, fiberNextGoodPair, fiberPlugIsDuplex, fiberStrandPairs } from './fiber-strands.js';
import { fiberPositionsFor } from './mtp-polarity.js';
import { BINDER_STYLE } from './app-binder.js';
import { idmLockedBy, idmLockedMessage } from './idm-core.js';

const SPRITE_DIR = '/static/img/fiber-plan/';
const SCALE = 3;                 // sprite pixels on screen
const RACK_W = 72 * SCALE;       // a full rack width, 216 px
const TALL_MAX = 216;            // the tallest a processor is drawn (an H15 shrinks to fit)
const STRAND_HOLD = 300;       // ms held still on a strand's dot, in a drag, that picks it
const ADD_H = 18;               // a location's "+ barrel" button
const OPT_SPLIT = 7;            // a duplex port's TX and RX dots sit this far above and below its center
const DOT_GAP = 16;              // between two dots on one device
const PAD = 24;
const COL = { zone: 16, proc: 36, pdot: 336, box: 0, bdot: 0, screen: 0 };   // box columns set per layout
const SCREEN_W = 132;
const POLL_MS = 600;
const ZOOM_MIN = 0.01, ZOOM_MAX = 500;   // as far as the Pixel Map goes either way (owner, 2026-12-22)
// ON PAPER (the binder's run sheets, owner 2026-12-21, "Bigger drawings":
// leftover space goes to the drawing, and a crew reads it at arm's length):
// the words are what matters, so the gear pictures are drawn at PAPER.sprite
// of their size on the tab, no word is set under PAPER.type, the columns
// close up to the words they hold, and the sheet scales the drawing up to
// fill its drawing area. Never on the tab.
const PAPER = { sprite: 0.5, type: 11, wire: 70 };
// The smallest word a run sheet prints, in page units (200 an inch): the
// binder's smallest type on its other Fiber pages, 20 on a letter sheet
// (its room under the title, letterRoom, 1410 high), larger in step with a
// taller room, at most the pull list's 33.6; reached by a type step of at
// most `steps` (_bFiberRunPage).
const RUN_TYPE = { min: 20, letterRoom: 1410, max: 33.6, steps: 3 };
// A wire on paper, in page units at least: its colored core, and the ink
// casing's edge on each side of it, so a white strand reads on white paper
// at any scale a sheet draws at (_fpPaintPass).
const WIRE = { core: 2, edge: 1.2 };

// A processor's name and model on paper end this far short of its ports'
// dots: past them run the wires of the processors over it.
// The fibers a click makes, wherever the plan offers a new one (owner,
// 2026-12-22: "we need all the options that exist"): `kind-strands`, or the
// opticalCON alone, whose count is its connector's. What each one says:
const FIBER_PICKS = ['tac-4', 'tac-8', 'tac-12', 'tac-24', 'mtp-8', 'mtp-12', 'mtp-24', 'opticalcon-duo', 'opticalcon-quad'];
const FIBER_PICK_FIXED = { 'opticalcon-duo': ['opticalCON DUO', 2], 'opticalcon-quad': ['opticalCON QUAD', 4] };
const HEAD_CLEAR = 10;
// Why a fiber on the Change fiber list cannot be picked, beside its name
// (_fpPlanChange `why`).
const CHANGE_WHY = {
    'fiber only': _tk('{n} free, fiber only'), 'this run goes through a barrel': _tk('{n} free, this run goes through a barrel'),
    'the other fiber mode': _tk('{n} free, the other fiber mode'), 'further along this run': _tk('{n} free, further along this run'),
};

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// How many lines a text takes, `per` characters to a line. (A Japanese or
// Chinese character takes the room of about one and a half, and a line may
// end between two of them: i18n.js breaks.)
const charsWide = (s) => { let n = 0; for (const c of s) n += c > '\u2e7f' ? 1.6 : 1; return n; };
const wrapLines = (s, per) => {
    let lines = 1, cur = '';
    for (const word of lrdI18n.breaks(String(s).split(/\s+/).filter(Boolean))) {
        const next = lrdI18n.join(cur, word);
        if (cur && charsWide(next) > per) { lines++; cur = lrdI18n.join('', word); } else cur = next;
    }
    return lines;
};

class _FiberPlan {

    // ---- state -------------------------------------------------------------

    _fpState() {
        if (!this._fp) {
            this._fp = { active: false, wired: false, sig: '', model: null, selected: null, drag: null,
                         zoom: 1, panX: 0, panY: 0, live: true, show: { strands: true, screens: true },
                         manifest: null, timer: null, seen: null, expanded: new Set(), opened: new Map(), kept: new Set(), bare: null, multi: new Set(), picks: new Set(), space: false };
        }
        return this._fp;
    }

    // ---- one gesture, one undo step ---------------------------------------
    //
    // A gesture here can take several requests (a new fiber, an output on
    // it, a barrel, the box's link). Each request inside one passes no
    // action (_fpAct gives null), so it takes no history entry of its own,
    // and the gesture takes ONE at its end when the show changed. Undo and
    // Redo keys wait while it is out (app-history.js _historyWriteOut).
    _fpAct(action) {
        const g = this._fpState().gesture;
        if (!g) return action;
        if (action) g.last = action;
        return null;
    }

    _fpSave(action) {
        if (this._fpAct(action) === null) return;
        this.saveState(action);
    }

    // `action` null: the step takes the name of the last request in it.
    // What stood on the tab when the gesture began stays where it stood
    // (owner, 2026-12-21: "the fiber jumps every time I add it"): its places
    // are held through every request (`at`, _fpPlaces) and saved with the
    // change, so the one step carries both.
    async _fpGesture(action, fn) {
        const st = this._fpState();
        if (st.gesture) return fn();
        const before = this._fpSignature();
        if (st.active && st.manifest && st.sig !== before) this._fpRender();
        const g = st.gesture = { action, last: null, at: st.active && st.manifest && st.layout ? this._fpTakePlaces() : null };
        const hold = typeof this._historyWriteOut === 'function';
        if (hold) this._historyWriteOut();
        try {
            return await fn();
        } finally {
            const changed = this._fpSignature() !== before;
            const last = g.last;       // (the places saved next do not name the step)
            if (changed && g.at) {
                this._fpRender();
                await this._fpSavePositions(this._fpTakePlaces());
            }
            st.gesture = null;
            if (changed) this.saveState(g.action || last || 'Patch Fiber');
            if (hold) this._historyWriteLanded();
            this._fpRender();
        }
    }

    // ---- locked screens ------------------------------------------------------
    //
    // A locked screen never changes (owner, 2026-10-16), and here that holds
    // for the fiber that feeds it: a box that feeds a locked screen keeps
    // its fiber as it is. Every edit that would change a box's fiber asks
    // first, and a refusal is the designer's red locked error.

    // The locked screens that hold these boxes' fiber (box ids), [] for
    // none: each box's screens, hidden ones too, as idmLockedBy reads them.
    _fpLockedFor(boxIds) {
        const st = this._fpState();
        const m = st.model || this._fpModel();
        const out = [];
        for (const id of new Set(boxIds || [])) {
            const b = m.byBox.get(id);
            if (!b) continue;
            for (const layer of this._fpBoxLayers(b.box, true)) {
                for (const by of idmLockedBy(this.project, layer)) if (!out.includes(by)) out.push(by);
            }
        }
        return out;
    }

    // True, with the locked error shown, where any of these boxes feeds a
    // locked screen.
    _fpRefuseLocked(boxIds) {
        const held = this._fpLockedFor(boxIds);
        if (!held.length) return false;
        const msg = idmLockedMessage(held);
        sendClientLog('fiber_plan_locked_refused', { boxes: [...new Set(boxIds)], screens: held.map(l => l.name) }, { area: 'fiber', level: 'warn', msg });
        this._toast(msg, true, 5000);
        return true;
    }

    // The boxes a run on these strands of a fiber reaches (_fpTraceRun).
    _fpBoxesOfRun(cableId, strands) {
        if (!cableId) return [];
        return [...this._fpTraceRun(cableId, strands).links.values()].map(l => l.boxId);
    }

    // The boxes an output feeds (its partner input).
    _fpBoxesOfOut(outId) {
        const p = this._fpPartner(outId);
        return p ? [p.split(':')[0]] : [];
    }

    // The boxes whose runs a change of barrels touches: every strand of
    // every barrel added, taken away or changed, traced both ways.
    _fpBoxesOfBarrels(before, after) {
        const key = (b) => JSON.stringify([b.from, b.to || null, b.beachId || null, b.fromStrands || null, b.toStart || null]);
        const was = new Map(before.map(b => [b.id, b]));
        const now = new Map(after.map(b => [b.id, b]));
        const out = new Set();
        const trace = (b) => {
            this._fpBoxesOfRun(b.from, this._fpBarrelMap(b)).forEach(x => out.add(x));
            if (b.to) this._fpBoxesOfRun(b.to, this._fpBarrelLands(b)).forEach(x => out.add(x));
        };
        for (const [id, b] of was) if (!now.has(id) || key(now.get(id)) !== key(b)) trace(b);
        for (const [id, b] of now) if (!was.has(id) || key(was.get(id)) !== key(b)) trace(b);
        return [...out];
    }

    fiberPlanSettings() {
        const fp = (this.project && this.project.fiberPlan) || {};
        const ap = fp.autoPatch || {};
        return { autoPatch: { on: !!ap.on, mode: ['auto', 'duplex', 'bidi'].includes(ap.mode) ? ap.mode : 'auto' } };
    }

    // The show's barrels (project.fiberPlan.barrels): where a run breaks at
    // a location and goes on on another fiber. One whose fibers are gone
    // (a cable deleted in the Strands window) is not read.
    fiberPlanBarrels() {
        const list = (this.project && this.project.fiberPlan && this.project.fiberPlan.barrels) || [];
        return list.filter(b => b && this.getFiberCable(b.from) && this.getFiberCable(b.to)
            && (!this._fpRunSel || this._fpRunSel.bars.has(b.id)));
    }

    // Every barrel, the open ones too: a fiber's far end patched to a
    // location with nothing on from it yet (owner, 2026-12-20: every hop
    // is its own patch - OPT to a fiber, the fiber to a location, the
    // barrel on to the next fiber, that fiber to the box).
    _fpAllBarrels() {
        const list = (this.project && this.project.fiberPlan && this.project.fiberPlan.barrels) || [];
        return list.filter(b => b && this.getFiberCable(b.from)
            && (b.to ? !!this.getFiberCable(b.to) : Array.isArray(b.fromStrands) && b.fromStrands.length > 0)
            && (!this._fpRunSel || this._fpRunSel.bars.has(b.id)));
    }

    _fpOpenBarrels() { return this._fpAllBarrels().filter(b => !b.to); }

    // Processor outputs patched to one end of a fiber, nothing past it yet:
    // [{out, cable, strands}].
    fiberPlanEnds() {
        const list = (this.project && this.project.fiberPlan && this.project.fiberPlan.ends) || [];
        return list.filter(e => e && e.out && !String(e.out).startsWith(FIBER_LIFTED) && Array.isArray(e.strands) && this.getFiberCable(e.cable)
            && (!this._fpRunSel || this._fpRunSel.ends.has(e.out)));
    }

    // Outputs taken off a run that still reaches its box (Just this jump on
    // the first leg): [{out, cable, strands}], the strands the output came
    // off. A box's link alone says "this output, through to this box", so
    // the first leg being off is a record of its own among the ends, under
    // `open:<output>`: nothing is on those strands' processor end.
    _fpLifted() {
        const list = (this.project && this.project.fiberPlan && this.project.fiberPlan.ends) || [];
        return list.filter(e => e && typeof e.out === 'string' && e.out.startsWith(FIBER_LIFTED) && Array.isArray(e.strands) && this.getFiberCable(e.cable))
            .map(e => ({ ...e, out: e.out.slice(FIBER_LIFTED.length) }));
    }

    // A strand followed back through the barrels to the fiber its run
    // starts on: { cable, strand }.
    _fpFirstStrand(cableId, strand) {
        const bars = this._fpAllBarrels();
        const seen = new Set();
        let cable = cableId, s = Number(strand);
        while (!seen.has(cable)) {
            seen.add(cable);
            const into = bars.find(b => b.to === cable && this._fpBarrelLands(b).map(Number).includes(s));
            if (!into) break;
            s = Number(this._fpBarrelMap(into)[this._fpBarrelLands(into).map(Number).indexOf(s)]);
            cable = into.from;
        }
        return { cable, strand: s };
    }

    // The first leg of a box input's run: { cable, strands }, the strands
    // its output meets; null with no fiber on it.
    _fpRunFirstLeg(inp) {
        const strands = ((inp.link && inp.link.strands) || []).map(Number).filter(n => n > 0);
        if (!inp.cable || inp.copper || !strands.length) return null;
        const at = strands.map(x => this._fpFirstStrand(inp.cable.id, x));
        return { cable: at[0].cable, strands: at.filter(a => a.cable === at[0].cable).map(a => a.strand) };
    }

    // Whether an input's output is drawn on its run: not when it was lifted
    // off it.
    _fpOutputOn(inp) {
        const lifted = inp && inp.from ? this._fpLifted().filter(e => e.out === inp.from.out.id) : [];
        const leg = lifted.length ? this._fpRunFirstLeg(inp) : null;
        if (!leg) return true;
        const out = inp.from.out.id;
        return !lifted.some(e => e.out === out && e.cable === leg.cable && e.strands.some(x => leg.strands.includes(Number(x))));
    }

    // The outputs a run reaches a box from, off the box links: [{ out,
    // cable, strands, link }] - the first leg of each.
    _fpRunOutputs() {
        const out = [];
        for (const b of this._fpModel().boxes) for (const inp of b.inputs) {
            const leg = inp.from ? this._fpRunFirstLeg(inp) : null;
            if (leg) out.push({ out: inp.from.out.id, cable: leg.cable, strands: leg.strands, link: `${b.id}:${inp.key}` });
        }
        return out;
    }

    // The ends as the show keeps them: the outputs on a fiber, and those
    // lifted off one, each on the strands its run starts on now, while it
    // has a run and nothing else is on them (processor_catalog
    // settle_lifted_ends holds them to that after any other change).
    _fpEndsBody(ends, lifted = this._fpLifted()) {
        const body = ends.map(e => ({ out: e.out, cable: e.cable, strands: e.strands.map(Number) }));
        const on = new Set(body.map(e => e.out)), held = new Set(body.flatMap(e => e.strands.map(x => `${e.cable}#${x}`)));
        const runs = lifted.length ? this._fpRunOutputs() : [];
        for (const l of lifted) {
            const r = runs.find(x => x.out === l.out);
            if (!r || on.has(l.out)) continue;
            const at = r.strands.map(x => `${r.cable}#${x}`);
            if (at.some(k => held.has(k))) continue;
            on.add(l.out); at.forEach(k => held.add(k));
            body.push({ out: `${FIBER_LIFTED}${l.out}`, cable: r.cable, strands: r.strands });
        }
        return body;
    }

    // True where a box input's output is saved on another fiber than the
    // input's run starts on, or on other strands of it: a show patched one
    // end at a time, or a box input moved on the Data tab. Its line then goes
    // where it is saved, and the box input's from its own fiber alone.
    _fpOutApart(inp) {
        if (!inp.from || !inp.cable || inp.copper) return false;
        const ends = (this.project && this.project.fiberPlan && this.project.fiberPlan.ends) || [];
        const e = ends.find(x => x && x.out === inp.from.out.id && Array.isArray(x.strands) && this.getFiberCable(x.cable));
        if (!e) return false;
        const leg = fiberLinkLegs({ cable: inp.cable.id, strands: (inp.link && inp.link.strands) || [] }, this.fiberLegIndex())[0];
        const a = e.strands.map(Number), b = leg.strands.map(Number);
        return e.cable !== leg.cable || !(a.every(s => b.includes(s)) || b.every(s => a.includes(s)));
    }

    _fpSaveEnds(list, action, lifted = this._fpLifted()) {
        const typed = list.map(e => ({ out: e.out, cable: e.cable, strands: e.strands.map(Number) }));
        const ends = this._fpEndsBody(typed, lifted);
        // a box that feeds a locked screen keeps its fiber
        const sig = (e) => JSON.stringify([e.cable, e.strands.map(Number)]);
        const old = new Map(this.fiberPlanEnds().map(e => [e.out, e]));
        const now = new Map(typed.map(e => [e.out, e]));   // (lifted records touch no box)
        const touched = [];
        for (const [out, e] of old) if (!now.has(out) || sig(now.get(out)) !== sig(e)) touched.push(e);
        for (const [out, e] of now) if (!old.has(out) || sig(old.get(out)) !== sig(e)) touched.push(e);
        const boxes = touched.flatMap(e => [...this._fpBoxesOfOut(e.out), ...this._fpBoxesOfRun(e.cable, e.strands.map(Number))]);
        if (this._fpRefuseLocked(boxes)) return Promise.resolve(false);
        const was = this.project && this.project.fiberPlan;
        if (this.project) this.project.fiberPlan = { ...(this.project.fiberPlan || {}), ends };
        return fetch('/api/project/fiber-plan', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ends }),
        }).then(r => r.json()).then(d => {
            if (d && d.error) { if (this.project) this.project.fiberPlan = was; this._toast(_tError(d), true, 6000); this._fpRender(); return; }
            if (d && d.fiberPlan && this.project) this.project.fiberPlan = d.fiberPlan;
            this._fpSave(action);
            sendClientLog('fiber_plan_ends', { action, count: ends.length }, { area: 'fiber' });
            this._fpRender();
            return [...new Set(ends.map(e => e.cable))].reduce((pr, id) => pr.then(() => this._fpAutoName(id)), Promise.resolve());
        }).catch(err => sendClientLog('fiber_plan_ends_failed', { error: String(err) }));
    }

    _fpClearEnd(outId) {
        const list = this.fiberPlanEnds();
        if (!list.some(e => e.out === outId)) return Promise.resolve();
        return this._fpGesture(null, () => this._fpSaveEnds(list.filter(e => e.out !== outId), 'Unpatch Output'));
    }

    // A fiber's far end let go on a location: an open barrel there for
    // its strands in use (the ones an output is on), else the strand
    // dragged and its pair. Nothing is patched on from it yet.
    _fpOpenBarrelAt(cable, slot, beachId) {
        if (!cable) return;
        if (this._fpSayNoBarrel(cable)) return;
        const taken = new Set();
        for (const b of this._fpAllBarrels().filter(x => x.from === cable.id)) this._fpBarrelMap(b).forEach(s => taken.add(Number(s)));
        // only the strand dragged - with the other strand of the pair an
        // output is on, if it is on one (owner, 2026-12-20: one barrel per
        // strand patched, never the whole fiber)
        let strands = [];
        if (slot != null) {
            const n = slot + 1;
            const end = this.fiberPlanEnds().find(e => e.cable === cable.id && e.strands.map(Number).includes(n));
            strands = end ? end.strands.map(Number) : [n];
        } else {
            for (const e of this.fiberPlanEnds()) if (e.cable === cable.id) e.strands.forEach(s => strands.push(Number(s)));
        }
        if (!strands.length) return;
        strands = [...new Set(strands)].filter(s => !taken.has(s)).sort((a, b) => a - b);
        if (!strands.length) { this._toast(_t('Those strands of {fiber} are at a barrel already.', { fiber: cable.name || _t('that fiber') }), true, 4500); return; }
        const all = (this.project && this.project.fiberPlan && this.project.fiberPlan.barrels) || [];
        const ids = new Set(all.map(b => b && b.id));
        let i = all.length + 1;
        while (ids.has(`bar${i}`)) i++;
        const bar = { id: `bar${i}`, from: cable.id, to: null, beachId: beachId || null, fromStrands: strands };
        sendClientLog('fiber_plan_open_barrel', { cable: cable.id, beachId, strands }, { area: 'fiber' });
        return this._fpSaveBarrels([...this.fiberPlanBarrels(), bar], 'Fiber to Location').then(() => bar);
    }

    // A fiber's route name, "<left end> ↔ <right end>" (owner,
    // 2026-12-20): the left end is the processor side - the processor's
    // location (or the processor), or the location of the barrel it runs
    // on from; the right end is the location of a barrel it runs into, or
    // the screen its box feeds. Null until both ends are known.
    _fpRouteName(cableId, model) {
        const m = model || this._fpModel();
        const screenOf = (b) => {
            const l = b && b.layers && b.layers[0];
            return l ? String(l.name || '').trim() : (b ? b.title : '');   // the screen's own name in full
        };
        const procPlace = (procKey) => {
            const p = m.procs.find(q => q.key === procKey || q.outputs.some(o => o.id === procKey));
            return p ? (p.beachId ? this._fpBeachName(p.beachId) : p.name) : '';
        };
        let left = '', right = '';
        const end = this.fiberPlanEnds().find(e => e.cable === cableId);
        if (end) left = procPlace(end.out);
        const into = this._fpAllBarrels().find(b => b.to === cableId);
        if (!left && into) left = this._fpBeachName(into.beachId) || '';
        const outOf = this._fpAllBarrels().find(b => b.from === cableId);
        if (outOf) right = this._fpBeachName(outOf.beachId) || '';
        if (!left || !right) {
            for (const b of m.boxes) for (const i of b.inputs) {
                if (!i.cable || i.cable.id !== cableId) continue;
                if (!right) right = screenOf(b);
                if (!left && i.from) left = procPlace(i.from.out.id);
            }
        }
        return left && right && left !== right ? `${left} ↔ ${right}` : null;
    }

    // A fiber keeps the name it was given; the route is drawn under it.
    _fpAutoName(cableId) {
        // The name stays what the app first gave it (TAC A) and is edited
        // in the selected-fiber panel; the route is drawn under it, never
        // stored as the name (owner, 2026-12-20).
        return Promise.resolve(cableId);
    }

    // An open barrel straight on to a box input: ask for the new fiber's
    // size, make it, run the barrel on to it and the box input on its
    // strands - the one hop the person dragged, nothing more.
    _fpBarrelToBox(bar, row, inId) {
        const st = this._fpState();
        const [boxId, key] = inId.split(':');
        const b = st.model.byBox.get(boxId);
        if (!b) return;
        const rows = this._fpBarrelMap(bar).length;
        const need = this._fpTakes(inId).width;
        // (the lower strand of a pair dragged: the pair, from its first)
        row = Math.max(0, Math.min(row, rows - need));
        if (rows < need) { this._toast(_t('{box} takes a pair of strands here, and one comes to this barrel.', { box: b.title }), true, 5000); return; }
        if (this._fpNotItsBox(this._fpOutsAt(bar.from, Number(this._fpBarrelMap(bar)[row])), inId)) return;
        const outs = this._fpOutsInto(bar);
        const sizes = [1, 2, 4, 8, 12, 24];
        const pick = `tac-${sizes.find(n => n >= need) || 24}`;
        const up = this.getFiberCable(bar.from);
        const body = `<p>${_h('A new fiber is needed from {from} to {to}.', { from: this._fpBeachName(bar.beachId) || _t('the barrel'), to: b.title })}</p>`
            + `<div class="fp-h">${_h('Fiber')}</div><div class="fp-qks">` + this._fpFiberPicks('kind', sizes, need, pick) + `</div>`
            + `<div>${this._fpNameField('fp-new-name')}</div>`
            + `<p class="fp-muted">${_h('It takes that many strands of the barrel you dragged; the rest of its {n} stay open.', { n: rows })}</p>`;
        let n = pick;
        if (this._fpRefuseLocked([b.id, ...outs.flatMap(o => this._fpBoxesOfOut(o))])) return;
        const modal = this._fpModal(_t('Add a new fiber?'), body, _t('Make fiber'), (mm) => {
            const name = this._fpNewName(mm);
            sendClientLog('fiber_plan_barrel_to_box', { bar: bar.id, box: b.title, key, fiber: n }, { area: 'fiber' });
            return this._fpMakeFiber(n, name).then((made) => {
                if (!made) return;
                return this._fpSplitBarrel(bar, row, made.id).then(() => {
                    const t = this._fpTakes(inId);
                    return this._fpPutLinks([{ t, cable: made, strands: this.fiberStrandPositions(made).slice(0, t.width), link: true }]);
                }).then(() => this._fpFinish(outs)).then(() => { this._fpRender(); this._fpCenterFibers([made.id]); return this._fpAutoName(made.id); });
            });
        });
        this._fpSuggestName(modal);
        modal.addEventListener('fp-pick', (ev) => { if (ev.detail.group === 'kind') n = ev.detail.value; });
    }

    // An open barrel dragged over a fiber and on to a box input: the barrel
    // goes on that fiber (from the strand picked there, `land`) and the box
    // input on the strands it lands on.
    async _fpBarrelThrough(bar, row, cableId, land, inId) {
        const down = this.getFiberCable(cableId);
        const t = this._fpTakes(inId);
        if (!down || !t.b) return;
        if (bar.from === cableId) { this._toast(_t('A barrel joins two different fibers.'), true, 4000); return; }
        const outs = this._fpOutsInto(bar);
        if (this._fpRefuseLocked([t.b.id, ...outs.flatMap(o => this._fpBoxesOfOut(o))]) || this._fpSayNoBarrel(down) || this._fpSayFiberOnly([t], down)) return;
        const map = this._fpBarrelMap(bar);
        if (map.length < t.width) { this._toast(_t('{box} takes a pair of strands here, and one comes to this barrel.', { box: t.b.title }), true, 5000); return; }
        // (the lower strand of a pair dragged: the pair, from its first)
        row = Math.max(0, Math.min(row, map.length - t.width));
        if (this._fpNotItsBox(this._fpOutsAt(bar.from, Number(map[row])), inId)) return;
        const open = new Set([...this._fpDownFree(cableId, bar.id), ...this._fpLinkedUnfed(cableId, bar, inId)]);
        const have = this._fpPositions(down);
        if (!have.some(s => this._fpPickRun(down, open, s, t.width))) { this._fpSayNoRoom(down, t.width, { free: open.size }); return; }
        sendClientLog('fiber_plan_barrel_through', { bar: bar.id, cable: cableId, strand: land, box: t.b.title, key: t.key }, { area: 'fiber' });
        const first = map[row];
        await this._fpSplitBarrel(bar, row, cableId, land, inId);
        const into = this.fiberPlanBarrels().find(b => b.to === cableId && b.from === bar.from && this._fpBarrelMap(b).includes(first));
        if (!into) return;
        const lands = this._fpBarrelLands(into);
        const at = this._fpBarrelMap(into).indexOf(first);
        const strands = lands.slice(at, at + t.width);
        if (strands.length < t.width) { this._fpSayNoRoom(down, t.width, { free: open.size }); return; }
        await this._fpPutLinks([{ t: this._fpTakes(inId), cable: down, strands, link: true }]);
        await this._fpFinish(outs);
        this._fpRender();
    }

    // An open barrel on to the next fiber: its channels meet that fiber's
    // strands (_fpSplitBarrel), and the box inputs of the outputs on them,
    // from however many fibers back, go on it too (_fpFinish).
    _fpCloseBarrel(barId, cableId, row = 0, land = null) {
        const bar = this._fpAllBarrels().find(b => b.id === barId);
        const down = this.getFiberCable(cableId);
        if (!bar || !down) return;
        if (bar.from === cableId) { this._toast(_t('A barrel joins two different fibers.'), true, 4000); return; }
        if (this._fpSayNoBarrel(down)) return;
        const outs = this._fpOutsInto(bar);
        if (this._fpRefuseLocked(outs.flatMap(o => this._fpBoxesOfOut(o)))) return;
        sendClientLog('fiber_plan_close_barrel', { bar: barId, cable: cableId, row }, { area: 'fiber' });
        return this._fpSplitBarrel(bar, row, cableId, land).then(() => this._fpFinish(outs));
    }

    // An open barrel's channels from `row` on, as many as the next fiber
    // has strands, go on to that fiber; the others stay open where they
    // are. They land from the strand picked (`land`) where it is open, else
    // on the strands of the box they are for (a box on 1 and 2 with nothing
    // feeding it gets them there, not on 3 and 4 where the signal would
    // stop), else on the first free ones. `inId`: the box input this
    // drag goes on to, where it goes on to one.
    _fpSplitBarrel(bar, row, cableId, land = null, inId = null) {
        const down = this.getFiberCable(cableId);
        const map = this._fpBarrelMap(bar);
        const have = this._fpPositions(down);
        const waiting = this._fpLinkedUnfed(cableId, bar, inId);
        const open = new Set([...this._fpDownFree(cableId, bar.id), ...waiting]);
        const need = map.length - row;
        const picked = this._fpPickRun(down, open, land, need, this._fpOneLink(bar, map.slice(row))) || this._fpPickRun(down, open, land, 1);
        // (a pair onto two free strands side by side where there are any)
        const start = picked || have.find(s => waiting.has(s)) || have.find(s => this._fpPickRun(down, open, s, need) === s) || have.find(s => open.has(s));
        const at = have.indexOf(start);
        if (!down || at < 0) {
            this._toast(_t('{fiber} has no free strands left; pick another fiber.', { fiber: down && down.name || _t('That fiber') }), true, 4500);
            return Promise.resolve();
        }
        let run = 0;
        while (open.has(have[at + run])) run++;
        const n = Math.max(1, Math.min(run, need));
        if (land != null && !picked) this._fpSayPick([{ cable: down, pick: land, got: have.slice(at, at + n) }]);
        const takes = map.slice(row, row + n);
        const left = map.filter(s => !takes.includes(s));
        const raw = (this.project && this.project.fiberPlan && this.project.fiberPlan.barrels) || [];
        const ids = new Set(raw.map(b => b && b.id));
        let i = raw.length + 1;
        while (ids.has(`bar${i}`)) i++;
        const closed = { id: left.length ? `bar${i}` : bar.id, from: bar.from, to: cableId, beachId: bar.beachId || null, fromStrands: takes };
        if (start > 1) closed.toStart = start;
        const stay = this._fpOpenBarrels().filter(b => b.id !== bar.id);
        if (left.length) stay.push({ ...bar, fromStrands: left });
        return this._fpSaveBarrels([...this.fiberPlanBarrels(), closed], 'Barrel to Fiber', stay);
    }

    // Where `n` strands side by side go when strand `pick` was picked on a
    // fiber: from it on, else as few before it as it takes, every one of
    // them in `open` and none marked bad. Two of one link go on the pair
    // the strand is of where it is open (`pair` false: two links of one
    // strand each). The first strand, or 0.
    _fpPickRun(cable, open, pick, n, pair = true) {
        if (pick == null || !cable) return 0;
        const have = this._fpPositions(cable), bad = new Set(fiberBadStrands(cable).map(Number));
        const at = have.indexOf(pick);
        if (at < 0) return 0;
        const mine = n === 2 && pair ? fiberStrandPairs(cable).find(p => p.includes(pick)) : null;
        if (mine && mine.every(s => open.has(s) && !bad.has(s))) return mine[0];
        for (let i = at; i > at - n && i >= 0; i--) {
            const run = have.slice(i, i + n);
            if (run.length === n && run.every(s => open.has(s) && !bad.has(s))) return have[i];
        }
        return 0;
    }

    // Whether two strands of a barrel are one link's pair: not where each
    // has an output of its own (BiDi).
    _fpOneLink(bar, strands) {
        const [a, b] = strands.slice(0, 2).map(s => this._fpOutsAt(bar.from, Number(s)));
        return !a || !b || !a.length || !b.length || a.some(o => b.includes(o));
    }

    // The strands picked on the way that something else has already: what
    // was patched in their place, said (nothing there is ever moved).
    // [{ cable, pick, got }]
    _fpSayPick(list) {
        if (!list.length) return;
        const words = list.map(({ cable, pick, got }) => {
            const on = (got || []).map(s => this._fpStrandShort(s, cable)).join(' + ');
            const names = { strand: this._fpStrandShort(pick, cable), fiber: cable.name || _t('that fiber'), other: on };
            return on ? _t('Strand {strand} of {fiber} is not open, so this went on {other}.', names) : _t('Strand {strand} of {fiber} is not open.', names);
        });
        sendClientLog('fiber_plan_pick_taken', { picks: list.map(x => `${x.cable.id}#${x.pick}>${(x.got || []).join('+')}`) }, { area: 'fiber' });
        this._toast(words.join(' '), true, 6000);
    }

    // The barrel a cable runs on from (the box side's cable), or null.
    fiberBarrelInto(cableId) {
        return this.fiberPlanBarrels().find(b => b.to === cableId) || null;
    }

    // Every barrel id the show holds (open ones, and ones whose fibers are
    // gone, too), and those of `list`: a new id is none of them.
    _fpBarrelIds(list = []) {
        const raw = (this.project && this.project.fiberPlan && this.project.fiberPlan.barrels) || [];
        return new Set([...raw, ...list].map(b => b && b.id).filter(Boolean));
    }

    // A barrel edit is data: saved, then one undo step.
    _fpSaveBarrels(list, action, open = null) {
        // the open barrels go along unless the caller says which stay
        const ids = new Set(list.map(b => b.id));
        const keep = (open || this._fpOpenBarrels()).filter(b => !ids.has(b.id));
        const barrels = [...list, ...keep].map(b => ({ ...b }));
        // a box that feeds a locked screen keeps its fiber
        if (this._fpRefuseLocked(this._fpBoxesOfBarrels(this._fpAllBarrels(), barrels))) return Promise.resolve(false);
        const was = this.project && this.project.fiberPlan;
        if (this.project) this.project.fiberPlan = { ...(this.project.fiberPlan || {}), barrels };
        return fetch('/api/project/fiber-plan', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ barrels }),
        }).then(r => r.json()).then(d => {
            if (d && d.error) { if (this.project) this.project.fiberPlan = was; this._toast(_tError(d), true, 6000); this._fpRender(); return; }
            if (d && d.fiberPlan && this.project) this.project.fiberPlan = d.fiberPlan;
            this._fpSave(action);
            sendClientLog('fiber_plan_barrels', { action, count: barrels.length }, { area: 'fiber' });
            this._fpRender();
            const ids = new Set();
            for (const b of barrels) { ids.add(b.from); if (b.to) ids.add(b.to); }
            return [...ids].reduce((pr, id) => pr.then(() => this._fpAutoName(id)), Promise.resolve());
        }).catch(err => sendClientLog('fiber_plan_barrels_failed', { error: String(err) }));
    }

    _fpSaveSettings(patch) {
        const now = this.fiberPlanSettings();
        const next = { autoPatch: { ...now.autoPatch, ...(patch.autoPatch || {}) } };
        if (this.project) this.project.fiberPlan = { ...(this.project.fiberPlan || {}), ...next };
        return fetch('/api/project/fiber-plan', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next),
        }).then(r => r.json()).then(d => {
            if (d && d.fiberPlan && this.project) this.project.fiberPlan = d.fiberPlan;
        }).catch(err => sendClientLog('fiber_plan_settings_failed', { error: String(err) }));
    }

    // ---- the tab -----------------------------------------------------------

    _fpSetActive(on) {
        const st = this._fpState();
        st.active = !!on;
        const container = document.getElementById('canvas-container');
        if (container) container.classList.toggle('fp-on', st.active);
        const view = document.getElementById('fp-view');
        if (view) view.hidden = !st.active;
        if (!st.active) {
            if (st.timer) { clearInterval(st.timer); st.timer = null; }
            this._fpCloseModal();
            return;
        }
        this._fpWire();
        // an arrangement this browser kept before it rode the show: once
        this._fpAdoptLocalLayout();
        this._fpLoadManifest().then(() => { 
            this._fpRender(true);
            if (!st.active) return;
            this._fpKeepOlderMoves();
            // a box the Data tab added while this tab was shut
            this._fpAutoPatchNew();
        });
        if (!st.timer) st.timer = setInterval(() => this._fpTick(), POLL_MS);
        sendClientLog('fiber_plan_open', { processors: (this._processorsResolved || []).length,
                                           cables: this.getFiberCables().length }, { area: 'fiber' });
    }

    _fpLoadManifest() {
        const st = this._fpState();
        if (st.manifest) return Promise.resolve(st.manifest);
        return fetch(SPRITE_DIR + 'manifest.json').then(r => r.json()).then(m => {
            st.manifest = (m && m.devices) || {};
            return st.manifest;
        }).catch(() => { st.manifest = {}; return st.manifest; });
    }

    // What the drawing is drawn from, as one string: a change anywhere in
    // it (another window's edit, an undo) redraws.
    _fpSignature() {
        const p = this.project || {};
        return JSON.stringify([this._processorsRaw || '', p.fiberCables || null, p.beaches || null, p.fiberPlan || null,
                               (p.layers || []).map(l => [l.id, l.name, l.hidden, l.visible !== false]),
                               p.port_assignments ? p.port_assignments.pins : null]);
    }

    _fpTick() {
        const st = this._fpState();
        if (!st.active || st.drag) return;
        if (this._fpSignature() !== st.sig) { this._fpDropVanished(); this._fpRender(); }
        this._fpAutoPatchNew();
    }

    // A link that was selected with a fiber on it, and has none now (an undo
    // took the fiber off, or another window did), is no longer selected: its
    // glow stayed on the dotted line a bare link leaves, which read as a wire
    // left behind. A link unpatched by hand, from the inspector, stays
    // selected: that panel is where it is given its next fiber.
    _fpDropVanished() {
        const st = this._fpState();
        const s = st.selected;
        const was = st.model;
        if (!s || s.kind !== 'link' || !was || !was.byBox) return;
        const [boxId, key] = String(s.id).split(':');
        const onFiber = (m) => {
            const b = m && m.byBox && m.byBox.get(boxId);
            const inp = b && b.inputs.find(x => x.key === key);
            return !!(inp && inp.cable);
        };
        if (onFiber(was) && !onFiber(this._fpModel())) st.selected = null;
    }

    // ---- the model ---------------------------------------------------------

    // Everything the drawing places, in drawing order:
    //   procs:  [{ id, key, name, model, deviceId, beachId, backup, outputs:[out] }]
    //   out:    { id, title, box, linkKey, link, card }   (box null: nothing hangs
    //           there; card the name of the card it is on, null on a unit with none)
    //   boxes:  [{ id, box, title, deviceId, inputs:[{ key, title, backup, link, cable, copper, from }], layers:[layer], far }]
    //   screens:[{ layer, parts:[boxId] }]
    _fpModel() {
        return this._fpWithRuns(() => this._fpModelNow());
    }

    _fpModelNow() {
        const procs = [];
        const boxes = [];
        const byBox = new Map();
        const resolved = this._processorsResolved || [];
        const addBox = (box, proc) => {
            if (byBox.has(box.id)) return byBox.get(box.id);
            const entry = { id: box.id, box, proc, title: this._fpBoxTitle(box), deviceId: box.deviceId,
                            beachId: box.beachId || null, inputs: [], layers: this._fpBoxLayers(box), far: null };
            entry.inputs = (typeof this.fiberBoxLinks === 'function' ? this.fiberBoxLinks(box) : [])
                .map(l => ({ ...l, from: null }));
            byBox.set(box.id, entry);
            boxes.push(entry);
            return entry;
        };
        for (const proc of resolved) {
            if (!proc) continue;
            const slots = (proc.slots || []).filter(s => s && s.card);
            // A processor that takes cards (an H series, an MX6000 Pro)
            // names each port by its card: "Card 1 · OPT 1", "Card 2 · OPT 1"
            // - a quad fiber card is OPT 1-4 on one card (owner,
            // 2026-12-20). A one-box processor (MX40 Pro) keeps OPT 1-4.
            const modular = (proc.slots || []).length > 1;
            const outs = { p: [], b: [] };
            let cardNo = 0;
            for (const slot of slots) {
                const card = slot.card;
                cardNo += 1;
                const cardName = modular ? _t('Card {n}', { n: cardNo }) : null;
                const prefix = modular ? `${cardName} · ` : '';
                if (card.linkHost) {
                    // an SQ200's OUT onto a QD-S's IN 1 (and the backup's onto IN 2)
                    const name = slot.name || _t('Slot {n}', { n: (slot.index || 0) + 1 });
                    addBox(card, proc);
                    outs.p.push({ id: `${proc.id}:${card.id}:p1`, card: name, title: name, boxId: card.id, linkKey: 'p1' });
                    outs.b.push({ id: `${proc.id}:${card.id}:b1`, card: name, title: name, boxId: card.id, linkKey: 'b1' });
                    continue;
                }
                const titles = (card.trunkTitles || []).map(t => this.outputTitle(t));
                const cvts = (card.cvts || []).filter(Boolean);
                const onTrunk = cvts.filter(b => this.fiberBoxOnTrunk(b));
                for (let t = 0; t < titles.length; t++) {
                    const box = onTrunk.find(b => b.trunkIndex <= t && t < b.trunkIndex + (b.trunksIn || 1));
                    const k = box ? t - box.trunkIndex + 1 : 0;
                    if (box) addBox(box, proc);
                    outs.p.push({ id: `${proc.id}:${card.id}:${t}`, card: cardName, title: prefix + titles[t],
                                  short: modular ? `C${cardNo} ${titles[t]}` : titles[t],
                                  boxId: box ? box.id : null, linkKey: box ? `p${k}` : null });
                    outs.b.push({ id: `${proc.id}:${card.id}:${t}:b`, card: cardName, title: prefix + titles[t],
                                  boxId: box ? box.id : null, linkKey: box ? `b${k}` : null });
                }
                // a box past the card's trunks (an old file): still drawn
                for (const box of cvts) if (!onTrunk.includes(box)) addBox(box, proc);
            }
            const name = proc.name || proc.deviceName || proc.deviceId;
            procs.push({ id: proc.id, key: proc.id, proc, name, model: proc.deviceName || '', deviceId: proc.deviceId,
                         beachId: proc.beachId || null, backup: false, outputs: outs.p });
            const bu = proc.backupUnit && proc.backupUnit.name;
            if (bu) {
                // only the outputs whose box takes a backup link
                const keep = outs.b.filter(o => o.boxId && (byBox.get(o.boxId).inputs || []).some(i => i.key === o.linkKey));
                procs.push({ id: proc.id, key: `${proc.id}:backup`, proc, name: bu, model: _t('{model} · backup', { model: proc.deviceName || '' }),
                             deviceId: proc.deviceId, beachId: proc.beachId || null, backup: true, outputs: keep });
            }
        }
        // each output's link, and each input's output
        for (const p of procs) {
            for (const o of p.outputs) {
                const entry = o.boxId ? byBox.get(o.boxId) : null;
                const input = entry ? entry.inputs.find(i => i.key === o.linkKey) : null;
                o.input = input || null;
                if (!input) { o.boxId = null; o.linkKey = null; continue; }
                input.from = { proc: p, out: o };
            }
        }
        // backup pairs: the far box (XD B) is drawn as the backup of the near one
        for (const b of boxes) {
            const pair = typeof this.fiberLoopPair === 'function' ? this.fiberLoopPair(b.box) : null;
            if (pair && pair.far && pair.far.id === b.id && pair.near) b.far = pair.near.id;
        }
        // the screens, each with the boxes that feed it as its parts
        const screens = [];
        const byLayer = new Map();
        for (const b of boxes) {
            for (const layer of b.layers) {
                if (!byLayer.has(layer.id)) {
                    const s = { layer, parts: [], boxes: [] };
                    byLayer.set(layer.id, s);
                    screens.push(s);
                }
                const s = byLayer.get(layer.id);
                s.boxes.push(b.id);
                const part = b.far && byBox.get(b.far) && byBox.get(b.far).layers.some(l => l.id === layer.id) ? b.far : b.id;
                if (!s.parts.includes(part)) s.parts.push(part);
            }
        }
        return { procs, boxes, byBox, screens, cables: this.getFiberCables() };
    }

    _fpCardName(proc, slot) {
        const card = slot.card;
        const named = (typeof this.cardShortName === 'function' && this.cardShortName(proc, card))
            || (typeof this.cardTypedName === 'function' && this.cardTypedName(proc, card)) || '';
        return named || _t('Card {n}', { n: (slot.index || 0) + 1 });
    }

    _fpBoxTitle(box) {
        if (typeof this._bBoxTitle === 'function') return this._bBoxTitle(box);
        return box.displayTitle || box.name || box.deviceName || box.id;
    }

    // The screens whose cabinets the box's ports run to (the binder's
    // _bfBoxNote, as layers): a port crossing two members names both. A
    // hidden screen is left out of the drawing, and kept with `all` (the
    // locked-screen check).
    //
    // Finding them walks a wall's whole port plan, and a redraw asks for
    // every port of every box: on a show of eleven processors one click
    // took half a second, and a unit being dragged did it every frame. So
    // each box's screens are kept (as ids, read back off the show as it is)
    // until something they are read from changes: _fpWithRuns.
    _fpBoxLayers(box, all = false) {
        // (a card that is a unit of its own, a QD-S, is drawn with no screens:
        // its boxes have them. The locked-screen check still reads its ports)
        if (!box || (box.linkHost && !all) || typeof this._portOccupants !== 'function') return [];
        return this._fpWithRuns((kept) => {
            const layers = (this.project && this.project.layers) || [];
            const key = `${all ? 'all' : 'shown'}:${box.id}`;
            if (!kept.has(key)) kept.set(key, this._fpBoxLayersNow(box, all, kept).map(l => l.id));
            return kept.get(key).map(id => layers.find(l => l.id === id)).filter(Boolean);
        });
    }

    // Runs fn(kept) with what is kept of the port plans: a Map that starts
    // empty whenever the show it was read from has changed - a screen, its
    // cabinets, a group, a processor, a port's screen or a preference. The
    // show is compared once, by the outermost call.
    _fpWithRuns(fn) {
        const st = this._fpState();
        if (st.runsOpen) return fn(st.runs);
        const r = window.canvasRenderer;
        const world = r && typeof r._dataPlanWorldKey === 'function'
            ? `${r._dataPlanWorldKey()}\u0001${this._processorsRaw || ''}\u0001${JSON.stringify(this._assignment || null)}` : null;
        if (!st.runs || world === null || st.runsWorld !== world) { st.runs = new Map(); st.runsWorld = world; }
        st.runsOpen = true;
        try { return fn(st.runs); } finally { st.runsOpen = false; }
    }

    _fpBoxLayersNow(box, all, kept) {
        const hit = typeof this._fiberAllBoxes === 'function' ? this._fiberAllBoxes().find(b => b.box.id === box.id) : null;
        const card = hit && hit.card;
        if (!card) return [];
        const layers = (this.project && this.project.layers) || [];
        const out = [];
        const add = (l) => { if (l && (all || (!l.hidden && l.visible !== false)) && !out.includes(l)) out.push(l); };
        // (_bShownOccupants leaves out a screen hidden with its eye button)
        const on = !all && typeof this._bShownOccupants === 'function'
            ? (n) => this._bShownOccupants(card.id, n) : (n) => this._portOccupants(card.id, n) || [];
        for (const port of box.ports || []) {
            for (const o of on(port.number) || []) {
                const carrier = o && layers.find(l => String(l.id) === String(o.layerId));
                if (!carrier) continue;
                const wall = `runs:${carrier.id}`;
                if (!kept.has(wall)) kept.set(wall, typeof this._pullPortRuns === 'function' ? this._pullPortRuns(carrier) : []);
                const runs = kept.get(wall);
                const run = runs.find(r => r.num === o.number);
                if (run && typeof this._bItemLayers === 'function') this._bItemLayers(carrier, run.panels, run.layers).forEach(add);
                else add(carrier);
            }
        }
        return out;
    }

    // ---- layout ------------------------------------------------------------

    _fpSprite(deviceId) {
        const m = (this._fpState().manifest || {})[deviceId];
        const k = this._fpPrint ? PAPER.sprite : 1;
        if (!m) return { src: null, w: RACK_W * k, h: 8 * SCALE * k };
        let w = m.w * SCALE, h = m.h * SCALE;
        if (h > TALL_MAX) { w = Math.round(w * TALL_MAX / h); h = TALL_MAX; }
        return { src: SPRITE_DIR + m.sprite, w: w * k, h: h * k };
    }

    // A word's width as the binder sets it (its font), for the paper
    // layout's columns; `size` raised to PAPER.type as the sheet prints it.
    _fpTextW(str, size, weight = 400) {
        const st = this._fpState();
        if (!st.measure) st.measure = document.createElement('canvas').getContext('2d');
        const ctx = st.measure;
        const s = this._fpType(size);
        ctx.font = typeof this._bFont === 'function' ? this._bFont(s, weight) : `${weight} ${s}px sans-serif`;
        return ctx.measureText(String(str == null ? '' : str)).width;
    }

    // The room a location's name takes on screen beside + Cross-point and the
    // x, with that button as long as another language makes it.
    _fpZoneNameW(name) {
        const word = _t('+ Cross-point'), more = word === '+ Cross-point' ? 0 : Math.max(0, charsWide(word) - 13) * 7 + 26;
        return more ? Math.ceil(charsWide(name) * 14 + 160 + more) : name.length * 11 + 160;
    }

    // A word's size: on paper never under PAPER.type, and all of them
    // times the sheet's type step (_fpU).
    _fpType(size) { return this._fpPrint ? Math.max(size, PAPER.type) * this._fpU() : size; }

    // The type step on paper (_bFiberRunPage picks it per sheet; 1 on the
    // tab): the room the words take grows with it, the pictures and the
    // wires' runs do not, so the words print larger.
    _fpU() { return this._fpPrint ? (this._fpPaperT || 1) : 1; }

    // A fiber's box: 138 wide (158 for 24 strands and up), and on paper as
    // wide as its name and kind need.
    _fpBubbleW(cable) {
        const w = (cable.strands || 2) >= 24 ? 158 : 138;
        // (room beside its dots for the numbers of a cable with no colors)
        if (!this._fpPrint) return this._fpIsSnake(cable) ? this._fpSnakeW(cable, w) : this.fiberCableIsPlain(cable) ? w + 2 * this._fpLanePad(cable) - 12 : w;
        const ft = this.parseCableLength(cable.ft);
        const len = Number.isFinite(ft) && ft > 0 ? this.pullLengthText(ft) : _t('no length');
        return Math.max(w, this._fpTextW(cable.name || '', 12, 800) + 20,
            this._fpTextW(this.fiberCableShortKind(cable), 10, 600) + 20, this._fpTextW(len, 10, 600) + 20);
    }

    // On paper every fiber's box is as wide as the widest the drawing has.
    _fpPaperBubW(model) { return Math.max(158, ...model.cables.map(c => this._fpBubbleW(c))); }

    _fpBeachName(id) {
        const b = typeof this.beachById === 'function' ? this.beachById(id) : null;
        return b ? b.name : '';
    }

    // The ports a device shows: all of them when opened with its arrow,
    // else only those something is on (owner, 2026-12-20: "a little arrow
    // thing to hide those if they're not connected").
    // `folded`: as with the arrow shut, whatever it is now. The automatic
    // places are worked out so, and opening an arrow moves nothing.
    _fpShownOutputs(p, folded = false) {
        const st = this._fpState();
        // a HELIOS shows every trunk to patch from (owner, 2026-12-20: "the
        // Helios needs to show all its trunks")
        const helios = /^megapixel-helios/.test(String(p.deviceId || ''));
        // (on paper, as nobody opened any: _fpPrinting)
        return helios || (!this._fpPrint && !folded && st.expanded.has(`proc:${p.key}`)) ? p.outputs : p.outputs.filter(o => o.boxId);
    }

    _fpShownInputs(b, folded = false) {
        const st = this._fpState();
        // a box no output of its processor is tied to (an RS12 on a Helios
        // trunk) shows its inputs so it can be patched by hand
        const unfed = !b.inputs.some(i => i.from);
        return (!this._fpPrint && !folded && st.expanded.has(`box:${b.id}`)) || unfed ? b.inputs : b.inputs.filter(i => i.from || i.cable || i.copper);
    }

    // A screen tile at the screen's own shape (owner, 2026-12-20), inside
    // a SCREEN_W x 64 box.
    _fpScreenSize(layer) {
        const w = (Number(layer.columns) || 1) * (Number(layer.cabinet_width) || 1);
        const h = (Number(layer.rows) || 1) * (Number(layer.cabinet_height) || 1);
        const a = w / h;
        const MAXH = 64;
        if (!(a > 0)) return { w: SCREEN_W, h: 48 };
        if (a >= SCREEN_W / MAXH) return { w: SCREEN_W, h: Math.max(14, Math.round(SCREEN_W / a)) };
        return { w: Math.max(24, Math.round(MAXH * a)), h: MAXH };
    }

    _fpLayout(model) {
        const st = this._fpState();
        const L = { procs: [], boxes: [], screens: [], zones: [], mids: [], drops: [], dots: new Map(), width: 0, height: 0 };
        // where the units stand (_fpPlaces): `at` null is the automatic
        // arrangement, with the moves an older show holds on top of it
        // (with ports opened, that arrangement as it is with them folded)
        const own = this._fpPlaces();
        const at = own.at || (this._fpPortsOpen() ? this._fpTakePlaces(this._fpFolded(model)) : null);
        const off = at ? {} : own.off;
        L.at = at;
        L.off = off;
        L.taken = [];
        // LEFT: the processors, zone by zone (the location each stands
        // at), in tray order
        const zoneOrder = [];
        for (const p of model.procs) if (!zoneOrder.includes(p.beachId || '')) zoneOrder.push(p.beachId || '');
        const paper = !!this._fpPrint;
        const u = this._fpU();
        // (on paper a processor's model goes under its name where the two
        // would make the column wider than its picture and ports need; a
        // name or a model ends HEAD_CLEAR short of the ports' dots, where
        // the wires of the processors over it run down)
        const twoLine = new Set();
        if (paper) {
            // on paper the processors' column is as wide as its pictures,
            // ports' names, processors' names and locations' names need
            let need = 0;
            for (const p of model.procs) {
                const outs = this._fpShownOutputs(p);
                const lab = Math.max(0, ...outs.map(o => this._fpTextW(o.short || o.title, 9, 700)));
                const body = this._fpSprite(p.deviceId).w + lab + 24;
                const one = this._fpTextW(p.name, 14, 800) + 6 * u + this._fpTextW(`· ${p.model}`, 12, 400) + HEAD_CLEAR;
                if (one > body) twoLine.add(p.key);
                need = Math.max(need, body, one > body ? Math.max(this._fpTextW(p.name, 14, 800), this._fpTextW(p.model, 12, 400)) + HEAD_CLEAR : one);
            }
            for (const z of zoneOrder) need = Math.max(need, this._fpTextW(String(z ? this._fpBeachName(z) : _t('No location')).toUpperCase(), 13, 800) - 6);
            COL.pdot = COL.proc + need;
        }
        let y = PAD;
        for (const z of zoneOrder) {
            const top = y;
            y += 30 * u;
            for (const p of model.procs.filter(q => (q.beachId || '') === z)) {
                const spr = this._fpSprite(p.deviceId);
                const outs = this._fpShownOutputs(p);
                // a Brompton, Megapixel or NovaStar port carries its
                // BiDi / Duplex label above it (owner, 2026-12-20; on the
                // tab only, so paper keeps the plain gap)
                const tagged = !paper && this._fpModeTagged(p);
                const gap = paper ? Math.max(DOT_GAP, this._fpType(9) + 6) : tagged ? 36 : (outs.some(o => this._fpOutDuplex(o, model)) ? 32 : DOT_GAP);   // room for the tag over each port (owner, 2026-12-20: no crowding)
                const dotsH = Math.max(1, outs.length) * gap;
                const h = Math.max(spr.h, dotsH);
                const h0 = Math.max(spr.h, Math.max(1, this._fpShownOutputs(p, true).length) * gap);
                const head = (22 + (twoLine.has(p.key) ? 16 : 0)) * u;
                const block = { p, x: COL.proc, y: y + head, head, two: twoLine.has(p.key), spr, h, h0, hidden: p.outputs.length - outs.length };
                L.procs.push(block);
                const dy0 = block.y + Math.max(0, (spr.h - dotsH) / 2) + gap / 2 + (tagged ? 6 : 0);
                outs.forEach((o, i) => L.dots.set(o.id, { x: COL.pdot, y: dy0 + i * gap, out: o, proc: p }));
                y = block.y + h0 + 26 * u;
            }
            const zone = { beachId: z, name: z ? this._fpBeachName(z) : _t('No location'), x: COL.zone, y: top, w: COL.pdot + 40 - COL.zone, h: y - top };
            L.zones.push(zone);
            L.drops.push({ ...zone, kind: 'zone' });
            y += 16;
        }
        const procBottom = y;

        // MIDDLE: every other location - the truss, FOH, a fiber rack - as
        // a zone between the two sides, holding the barrels and the boxes
        // placed there (owner, 2026-12-20: "a CVT or a FT box could sit
        // there as well as barrels"), and a tile to add one
        const barrels = this._fpAllBarrels();
        const beaches = typeof this.getBeaches === 'function' ? this.getBeaches() : [];
        const midIds = beaches.map(b => b.id).filter(id => !zoneOrder.includes(id));
        if (barrels.some(b => !b.beachId)) midIds.push('');
        const zoneBox = new Map();
        for (const b of model.boxes) if (b.beachId && midIds.includes(b.beachId)) zoneBox.set(b.id, b.beachId);
        // (on paper a location's boxes whose every fiber comes through a
        // barrel stand past the barrels, with the other boxes, in a frame of
        // their location's: each run reads left to right - barrel, next
        // fiber, box - and never back across the barrels and the strands'
        // names. downIds: the locations framed there)
        const downIds = new Set();
        const kept = new Set(barrels.map(b => b.beachId || ''));
        if (paper) {
            const onto = new Set(barrels.map(b => b.to).filter(Boolean));
            for (const k of model.boxes) {
                const id = zoneBox.get(k.id);
                if (id === undefined) continue;
                const fibers = k.inputs.filter(i => i.cable && !i.copper).map(i => i.cable.id);
                if (fibers.length && fibers.every(c => onto.has(c))) { zoneBox.delete(k.id); downIds.add(id); }
            }
        }
        for (const id of zoneBox.values()) kept.add(id);
        // (a location paper has moved every unit of: not drawn between)
        const gone = (id) => downIds.has(id) && !kept.has(id);
        const hasMid = midIds.length > 0;
        const colA = COL.pdot + (paper ? PAPER.wire : 120);
        // (on paper: the widest fiber box, a box's widest input name, a
        // barrel as wide as its word and its strand names)
        const bubW = paper ? this._fpPaperBubW(model) : 158;
        const inLab = (b) => Math.max(0, ...this._fpShownInputs(b).map(i => this._fpTextW(i.title, 9, 700)));
        const boxW = (b) => Math.max(this._fpSprite(b.deviceId).w, paper ? this._fpTextW(b.title, 12, 700) : 0);
        const barW = this._fpBarrelBoxW();
        let barLab = 0;
        if (paper) {
            for (const bar of barrels) {
                const up = this.getFiberCable(bar.from), down = this.getFiberCable(bar.to);
                const lands = this._fpBarrelLands(bar);
                this._fpBarrelMap(bar).forEach((f, i) => {
                    barLab = Math.max(barLab, this._fpTextW(this._fpStrandShort(f, up), 8, 700));
                    if (down) barLab = Math.max(barLab, this._fpTextW(this._fpStrandShort(lands[i], down), 8, 700));
                });
                if (bar.name) barLab = Math.max(barLab, (this._fpTextW(bar.name, 10, 800) - barW) / 2);
            }
        }
        // (on paper a box's fan-out, dashed into its input, is as long as
        // its length's words over it, L.stub)
        let extW = 0;
        if (paper) {
            for (const b of model.boxes) for (const inp of b.inputs) {
                const ext = this.fiberLinkExtension(inp);
                const ft = ext ? this.parseCableLength(ext.ft) : NaN;
                if (Number.isFinite(ft) && ft > 0) extW = Math.max(extW, this._fpTextW(this.pullLengthText(ft), 10, 700));
                // (a Cat cable's name and length stand there too)
                if (inp.copper && inp.from) extW = Math.max(extW, this._fpTextW(this._fpCatTagWords(inp.copper), 10, 700));
            }
        }
        const stub = extW ? Math.max(34, extW + 12) : 34;
        L.stub = stub;
        const inX = paper && extW ? stub : 0;          // a location's boxes' inputs, past their fan-outs
        L.inX = inX;
        const boxIn = (b) => (paper ? inX + 16 + 9 * u + inLab(b) + 12 : 74);
        let zoneW = paper ? 0 : 180;
        for (const b of model.boxes) if (zoneBox.has(b.id)) zoneW = Math.max(zoneW, paper ? boxIn(b) + boxW(b) + 16 : this._fpSprite(b.deviceId).w + 90);
        if (barrels.length) zoneW = Math.max(zoneW, paper ? barW + (barLab + 14) * 2 + 16 : 270);       // a barrel with its strand names on both sides
        // the name in full beside + Cross-point and the x (owner, 2026-12-20: "BACK" cut off)
        for (const id of midIds) {
            if (gone(id)) continue;
            const name = id ? this._fpBeachName(id) : _t('No location');
            zoneW = Math.max(zoneW, paper ? this._fpTextW(name.toUpperCase(), 12, 800) + 30 : this._fpZoneNameW(name));
        }
        // (what one location needs for what it holds now, for one that keeps
        // its place, _fpApplyPlaces)
        L.zoneNeed = (id) => Math.max(180, (barrels.some(b => (b.beachId || '') === id) ? 270 : 0),
            this._fpZoneNameW(id ? this._fpBeachName(id) : _t('No location')),
            ...model.boxes.filter(b => zoneBox.get(b.id) === id).map(b => this._fpSprite(b.deviceId).w + 90));
        L.barW = barW;
        // clear of the widest home-run bubble beside it (158), with a gap:
        // at 150 a big bubble ran into the location's name
        // (a Cat snake's box is as wide as its words, longer in another language)
        const snakeW = paper || lrdI18n.lang() === 'en' ? 0 : Math.max(0, ...model.cables.filter(c => this._fpIsSnake(c)).map(c => this._fpBubbleW(c)));
        const zoneX = colA + (paper ? bubW + 40 : Math.max(180, snakeW + 22));
        const cableX = hasMid ? zoneX + zoneW + (paper ? 40 : 60) : COL.pdot + (paper ? PAPER.wire : 230);
        let my = PAD;
        const boxBlock = (b, x, dx, top) => {
            const spr = this._fpSprite(b.deviceId);
            const ins = this._fpShownInputs(b);
            // a box with one duplex input shows it as two dots, TX over RX
            // (owner, 2026-12-20: the RS12 "needs to have two dots")
            // (on paper an input whose fan-out has a length takes the room
            // for its length's words over its wires, clear of the next)
            const long = paper && ins.length > 1 && ins.some(inp => { const e = this.fiberLinkExtension(inp); const ft = e ? this.parseCableLength(e.ft) : NaN; return Number.isFinite(ft) && ft > 0; });
            const gap = paper ? Math.max(15, this._fpType(9) + 5, long ? 16 * u + 10 : 0) : ins.some(inp => this._fpInRoomy(inp, b)) ? 32 : 15;
            const dotsH = Math.max(1, ins.length) * gap;
            const h = Math.max(spr.h, dotsH);
            const h0 = Math.max(spr.h, Math.max(1, this._fpShownInputs(b, true).length) * gap);
            const block = { b, x, y: top + 20 * u, spr, h, h0, hidden: b.inputs.length - ins.length };
            const dy0 = block.y + Math.max(0, (spr.h - dotsH) / 2) + gap / 2;
            ins.forEach((inp, i) => L.dots.set(`${b.id}:${inp.key}`, { x: dx, y: dy0 + i * gap, input: inp, box: b, duo: this._fpInDuplex(inp, b) }));
            block.mid = { x: x + spr.w, y: block.y + spr.h / 2 };
            return block;
        };
        L.barrels = [];
        // each zone level with the outputs whose fibers run through it
        const outYs = (cableId) => {
            const ys = [];
            for (const b of model.boxes) for (const i of b.inputs) {
                if (i.cable && i.cable.id === cableId && i.from && L.dots.get(i.from.out.id)) ys.push(L.dots.get(i.from.out.id).y);
            }
            return ys;
        };
        for (const id of midIds) {
            if (gone(id)) continue;
            const inZone = barrels.filter(b => (b.beachId || '') === id);
            const boxes = model.boxes.filter(k => zoneBox.get(k.id) === id);
            let need = 32 * u + inZone.length * 66 * u;
            const ys = [];
            for (const bar of inZone) ys.push(...outYs(bar.to));
            for (const b of boxes) {
                const ins = this._fpShownInputs(b, true);
                need += Math.max(this._fpSprite(b.deviceId).h, Math.max(1, ins.length) * 12 * u) + 34 * u;
                for (const i of b.inputs) if (i.from && L.dots.get(i.from.out.id)) ys.push(L.dots.get(i.from.out.id).y);
            }
            const want = ys.length ? ys.reduce((a, c) => a + c, 0) / ys.length - need / 2 : my;
            const top = Math.max(my, want);
            let iy = top + 32 * u;
            for (const bar of inZone) {
                const rows = this._fpBarrelMap(bar).length;
                const nh = Math.max(30 * u, rows * 18 * u + 10);
                L.barrels.push({ bar, node: { x: zoneX + (zoneW - barW) / 2, y: iy + nh / 2, w: barW, h: nh } });
                iy += nh + (bar.name ? 44 : 30) * u;
            }
            if (!paper && inZone.length) iy += ADD_H + 4;   // (room for the + barrel under the last)
            for (const b of boxes) {
                const block = boxBlock(b, zoneX + boxIn(b), zoneX + 16 + inX, iy);
                block.inZone = id;
                L.boxes.push(block);
                iy = block.y + block.h0 + 18 * u;
            }
            const empty = iy === top + 32 * u;
            const h = Math.max(empty ? 86 : 0, iy - top + 4);
            const zone = { beachId: id, name: id ? this._fpBeachName(id) : _t('No location'), x: zoneX, y: top, w: zoneW, h, empty };
            L.mids.push(zone);
            L.drops.push({ ...zone, kind: 'mid' });
            my = top + h + 18;
        }
        let farY = my;
        // no "+ Add location" tile on the canvas (owner, 2026-12-20): the
        // toolbar's Add location button makes one
        L.addTile = null;

        // RIGHT: the boxes not at a middle location, in the order of the
        // outputs that feed them, grouped by the screens they feed
        // (on paper: past the widest fiber box, the wires' bends, the
        // fan-outs' lengths, and as far on as the boxes' input names need)
        const right = model.boxes.filter(b => !zoneBox.has(b.id));
        const bdot = cableX + (paper ? bubW + PAPER.wire + inX : 230);
        const boxX = bdot + (paper ? 9 * u + Math.max(0, ...right.map(inLab)) + 12 : 54);
        // (on paper a long list of screens over the boxes, and a long
        // screen name, breaks after a comma or a dash, on as many lines as
        // it takes, rather than run on past the boxes)
        const hdrRoom = boxX - bdot + 8 + Math.max(0, ...right.map(boxW)) + PAPER.wire - 24;
        // (a screen's own name stays whole where it is no more than a third
        // wider than the room: the column widens to it)
        const fill = (parts, size, room) => {
            const lines = [];
            for (const piece of parts) {
                const cur = lines.length ? lines[lines.length - 1] : null;
                if (cur !== null && this._fpTextW(lrdI18n.join(cur, piece).toUpperCase(), size, 800) <= room) lines[lines.length - 1] = lrdI18n.join(cur, piece);
                else lines.push(lrdI18n.join('', piece));
            }
            return lines;
        };
        const wrap = (text, size, room) => {
            if (!paper) return [text];
            return fill(String(text).split(/(?<=,) /), size, room).flatMap(line => (this._fpTextW(line.toUpperCase(), size, 800) <= room * 1.34
                ? [line] : fill(lrdI18n.breaks(line.split(/(?<= -) /)), size, room)));
        };
        const hdrLines = (text) => wrap(text, 11, hdrRoom);
        // (a group's heading starts over its inputs' dots; on paper just past
        // them, clear of the wires that come in to the dots)
        const hdrIn = paper ? -6 : 8;
        const LH = 15 * u;
        const order = [];
        for (const p of model.procs) for (const o of p.outputs) if (o.boxId && !order.includes(o.boxId)) order.push(o.boxId);
        for (const b of model.boxes) if (!order.includes(b.id)) order.push(b.id);
        // (the boxes paper frames past the barrels, downIds)
        const down = new Set(right.filter(b => b.beachId && downIds.has(b.beachId)).map(b => b.id));
        let by = PAD;
        let lastGroup = null;
        // (each location framed past the barrels, downIds, at the head of the
        // column in the order of the outputs that feed it, its boxes in it on
        // the column's dots, its name over its boxes' names, clear of the
        // wires into its inputs' dots)
        const frame = (id) => {
            const held = order.map(k => model.byBox.get(k)).filter(b => b && down.has(b.id) && b.beachId === id);
            const top = by + (by > PAD ? 12 : 0);
            let iy = top + 32 * u;
            for (const b of held) {
                const k = boxBlock(b, boxX, bdot, iy);
                k.inZone = id; k.down = true;
                L.boxes.push(k);
                iy = k.y + k.h0 + 18 * u;
            }
            const x = bdot - 16 - inX, name = this._fpBeachName(id);
            const w = Math.max(boxX + Math.max(0, ...held.map(boxW)), boxX + this._fpTextW(name.toUpperCase(), 12, 800)) + 16 - x;
            L.mids.push({ beachId: id, name, x, y: top, w, h: iy - top + 4, empty: false, down: true, nameX: boxX });
            by = iy + 22;
        };
        [...new Set(order.filter(id => down.has(id)).map(id => model.byBox.get(id).beachId))].forEach(frame);
        for (const id of order) {
            if (zoneBox.has(id) || down.has(id)) continue;
            const b = model.byBox.get(id);
            const group = b.layers.map(l => l.name).join(', ') || (b.beachId ? this._fpBeachName(b.beachId) : '') || _t('No screen yet');
            if (group !== lastGroup) {
                by += lastGroup === null ? 0 : 12;
                const lines = hdrLines(group);
                L.boxes.push({ header: group, lines, x: bdot - hdrIn, y: by, ids: [] });
                by += 26 * u + (lines.length - 1) * LH;
                lastGroup = group;
            }
            const block = boxBlock(b, boxX, bdot, by);
            [...L.boxes].reverse().find(k => k.header).ids.push(b.id);
            L.boxes.push(block);
            by = block.y + block.h0 + 18 * u;
        }
        // dropping a box back in this column takes it off its location
        L.drops.push({ kind: 'column', beachId: null, x: bdot - 20, y: 0, w: RACK_W + 90, h: Math.max(by, 400) });
        for (const blk of L.boxes) if (blk.b) { const d = L.dots.get(`${blk.b.id}:${blk.b.inputs[0] && blk.b.inputs[0].key}`); blk.dotX = d ? d.x : blk.x - 40; }
        // every unit where it was dragged to (owner, 2026-12-20: "every
        // unit should be able to be moved freely. And aligned")
        if (at) this._fpNoteTaken(L, model);
        farY = Math.max(farY, this._fpApplyPositions(L));
        // a screen's name rides above its boxes: wherever they were
        // dragged to, the header sits over the group's highest box
        {
            let hdr = null, ys = [], xs = [], top = null;
            for (const blk of L.boxes) delete blk.hdr;
            const settle = () => { if (hdr && ys.length) { hdr.y = Math.min(...ys) - 42 * u - (hdr.lines.length - 1) * LH; hdr.x = Math.min(...xs) - hdrIn; if (top) top.hdr = hdr; } };
            for (const blk of L.boxes) {
                if (blk.header) { settle(); hdr = blk; ys = []; xs = []; top = null; }
                else if (blk.b && hdr && !blk.inZone) { if (!top || blk.y < top.y) top = blk; ys.push(blk.y); xs.push(blk.dotX != null ? blk.dotX : blk.x - 40); }
            }
            settle();
        }

        // the screens at the far right, each at its own shape, beside the
        // boxes that feed it
        // (on paper: past the widest box and its name, and the screens'
        // names over the boxes, PAPER.wire on)
        let screenX = boxX + RACK_W + 90;
        if (paper) {
            screenX = boxX + Math.max(0, ...right.map(boxW)) + PAPER.wire;
            for (const blk of L.boxes) if (blk.header) for (const line of blk.lines) screenX = Math.max(screenX, blk.x + this._fpTextW(line.toUpperCase(), 11, 800) + 24);
        }
        let sy = PAD;
        // top to bottom in the order of the boxes that feed them, so the
        // data lines do not cross
        const wanted = model.screens.map((s) => {
            const sz = { ...this._fpScreenSize(s.layer) };
            if (paper) {
                // on paper a narrow screen widens to hold its boxes' names
                const n = Math.max(1, s.parts.length);
                const lab = Math.max(0, ...s.parts.map(id => model.byBox.get(id)).filter(Boolean).map(b => this._fpTextW(this._fpShortBox(b), 10, 800)));
                sz.w = Math.max(sz.w, n * (lab + 12));
                sz.h = Math.max(sz.h, this._fpType(10) + 10);
            }
            const ys = s.boxes.map(id => L.boxes.find(k => k.b && k.b.id === id)).filter(Boolean).map(k => k.mid.y);
            return { s, sz, want: ys.length ? ys.reduce((a, c) => a + c, 0) / ys.length - sz.h / 2 : Infinity };
        }).sort((a, b) => a.want - b.want);
        for (const { s, sz, want: w } of wanted) {
            const want = Number.isFinite(w) ? w : sy;
            // (its name over it, on paper on as many lines as it takes)
            const lines = wrap(s.layer.name, 10, Math.max(sz.w, hdrRoom));
            const top = Math.max(sy + 18 * u + (lines.length - 1) * LH, want);
            L.screens.push({ s, lines, x: screenX, y: top, w: sz.w, h: sz.h });
            sy = top + sz.h + 14 * u;
        }
        // each screen where it stands, or was dragged to
        for (const k of L.screens) {
            const key = `scr:${k.s.layer.id}`, o = off[key];
            if (at) this._fpSettle(L, key, () => this._fpUnitRect('screen', k), (dx, dy) => { k.x += dx; k.y += dy; }, k);
            else if (o) { k.x += o.dx || 0; k.y += o.dy || 0; }
        }

        // the cable bubbles: a barrel's home run, and a fiber whose boxes
        // sit at a middle location, before the locations; the rest after
        const homeRun = new Set(barrels.map(b => b.from));
        const before = new Set();
        for (const b of model.boxes) if (zoneBox.has(b.id)) for (const i of b.inputs) if (i.cable) before.add(i.cable.id);
        for (const id of homeRun) before.add(id);
        const nodeY = new Map(L.barrels.map(k => [k.bar.from, k.node.y]));
        const toY = new Map(L.barrels.map(k => [k.bar.to, k.node.y]));
        L.cables = [
            ...this._fpCableBubbles(model, L, hasMid ? colA : COL.pdot + 110, c => before.has(c.id), nodeY),
            ...this._fpCableBubbles(model, L, cableX, c => !before.has(c.id), toY),
        ];
        // Fibers nothing is on yet (a TAC made with the Add fiber
        // buttons, owner 2026-12-20: "drop in the middle and wire it
        // myself"): stacked in the cable column below the rest, every
        // strand a dot to drag from.
        L.loose = [];
        {
            const drawn = new Set(L.cables.map(c => c.cable.id));
            const lx = hasMid ? colA : COL.pdot + 110;
            // clear of every fiber over them (paper, and a show with moves
            // from before, as they were laid out then: under their own column)
            const asWas = paper || Object.keys(off).length > 0;
            const over = L.cables.filter(c => (asWas ? c.x === lx : c.x < lx + 172 && c.x + c.w > lx - 14));
            let ly = Math.max(PAD + 30, ...over.map(c => c.y + (asWas ? c.h : c.room + 10) + 14));
            for (const cable of model.cables) {
                if (drawn.has(cable.id)) continue;
                if (!L.loose.length) ly += 36;
                const bub = { cable, x: lx, y: ly, ...this._fpCableSize(model, cable, paper ? bubW : null), loose: true };
                L.cables.push(bub);
                L.loose.push(bub);
                // (room for the arrow under one its first link leaves open)
                ly += asWas ? bub.h + 14 : bub.room + 24;
            }
        }
        // a fiber's box where it stands, or was dragged to, like every other
        // unit (owner, 2026-12-20: "move the fiber white box like the
        // barrels")
        for (const c of L.cables) {
            const key = `cab:${c.cable.id}`, o = off[key];
            if (at) this._fpSettle(L, key, () => ({ x: c.x, y: c.y, w: c.w, h: c.room }), (dx, dy) => { c.x += dx; c.y += dy; }, c);
            else if (o) { c.x += o.dx || 0; c.y += o.dy || 0; }
        }
        farY = Math.max(farY, this._fpMakeRoom(L));
        this._fpFitOpen(L);
        if (!paper) farY = Math.max(farY, this._fpPlaceAdds(L));
        {
            if (L.loose.length) {
                const inUse = L.loose.some(c => this.fiberPlanEnds().some(e => e.cable === c.cable.id) || this._fpOpenBarrels().some(b => b.from === c.cable.id));
                const first = L.loose.reduce((a, c) => (c.y < a.y ? c : a));
                L.looseHead = { x: first.x, y: first.y - 20, text: inUse ? _t('Fibers') : _t('Not on anything yet'), of: first };
                // (not where the arrow of the fiber over it is)
                const arrow = (c) => { const n = this._fpUsedStrands(model, c.cable).size; return n > 0 && n < this._fpSlots(c.cable); };
                if (!paper && L.cables.some(c => c !== first && c.x < first.x + 172 && first.x < c.x + c.w && c.y < first.y && c.y + c.h + 20 > first.y - 20 && arrow(c))) L.looseHead = null;
            }
        }
        for (const k of L.barrels) {
            k.up = L.cables.find(c => c.cable.id === k.bar.from) || null;
            k.down = L.cables.find(c => c.cable.id === k.bar.to) || null;
        }
        L.barrels = L.barrels.filter(k => k.up && (k.down || !k.bar.to));
        if (paper) { this._fpCenterColumns(L); this._fpClearOfThrough(model, L); }
        L.cols = { cableX, bdot, boxX, screenX, zoneX, zoneW };
        L.width = screenX + Math.max(SCREEN_W, ...L.screens.map(t => t.w)) + 150 + PAD * 2;
        L.height = Math.max(procBottom, by, sy, my, farY, ...L.cables.map(c => c.y + c.h)) + PAD + 40;
        if (at) {
            // (kept places: the plan reaches as far as what stands on it)
            const rects = [...L.zones, ...L.mids, ...L.screens, ...L.cables, ...L.procs.map(k => this._fpUnitRect('proc', k)),
                ...L.boxes.filter(k => k.b).map(k => this._fpUnitRect('box', k))];
            if (rects.length) {
                L.width = Math.max(...rects.map(r => r.x + r.w)) + 150 + PAD * 2;
                L.height = Math.max(...rects.map(r => r.y + r.h)) + PAD + 40;
            }
        }
        return L;
    }

    // On paper every column rides on one middle line (owner, 2026-12-21: "a
    // lot of up and down"): each column - processors, fibers, locations,
    // boxes, screens - moved as a whole, its order and gaps as they are, so
    // its middle is the tallest column's: the drawing reads across one
    // middle line, not from one column's top to the next.
    _fpCenterColumns(L) {
        const u = this._fpU();
        const cols = new Map();
        const col = (key) => { if (!cols.has(key)) cols.set(key, { items: [], top: Infinity, bot: -Infinity }); return cols.get(key); };
        const take = (c, y, h, fn) => { c.top = Math.min(c.top, y); c.bot = Math.max(c.bot, y + h); c.items.push(fn); };
        const procs = col('proc');
        for (const k of L.procs) {
            const r = this._fpUnitRect('proc', k);
            take(procs, r.y, r.h, (dy) => { k.y += dy; for (const o of k.p.outputs) { const d = L.dots.get(o.id); if (d) d.y += dy; } });
        }
        for (const z of L.zones) take(procs, z.y, z.h, (dy) => { z.y += dy; });
        const mid = col('mid'), right = col('right');
        for (const z of L.mids) {
            const c = z.down ? right : mid;
            take(c, z.y, z.h, (dy) => { z.y += dy; });
        }
        for (const k of L.barrels) take(mid, k.node.y - k.node.h / 2, k.node.h, (dy) => { k.node.y += dy; });
        for (const k of L.boxes) {
            if (k.header) { take(right, k.y - 4, 18, (dy) => { k.y += dy; }); continue; }
            const r = this._fpUnitRect('box', k);
            const c = k.inZone && !k.down ? mid : right;
            take(c, r.y, r.h, (dy) => {
                k.y += dy; k.mid.y += dy;
                for (const inp of k.b.inputs) { const d = L.dots.get(`${k.b.id}:${inp.key}`); if (d) d.y += dy; }
            });
        }
        for (const k of L.screens) {
            const over = 22 * u + ((k.lines || [1]).length - 1) * 15 * u;
            take(col('screen'), k.y - over, k.h + over, (dy) => { k.y += dy; });
        }
        for (const c of L.cables) take(col(`cab:${Math.round(c.x)}`), c.y, c.h, (dy) => { c.y += dy; });
        let mx = null, best = -1;
        for (const c of cols.values()) if (c.items.length && c.bot - c.top > best) { best = c.bot - c.top; mx = (c.top + c.bot) / 2; }
        if (mx === null) return;
        for (const c of cols.values()) {
            if (!c.items.length) continue;
            const dy = Math.round(mx - (c.top + c.bot) / 2);
            if (dy) c.items.forEach(fn => fn(dy));
        }
        // (nothing over the page's top margin: all of it down to PAD where a
        // column would start above it)
        let top = Infinity;
        for (const c of cols.values()) top = Math.min(top, c.top + Math.round(mx - (c.top + c.bot) / 2));
        if (top < PAD && Number.isFinite(top)) {
            const dy = PAD - top;
            for (const c of cols.values()) c.items.forEach(fn => fn(dy));
        }
    }

    // On paper, what stands between (the home runs, the locations and what
    // is in them) keeps out of the way of the wires that run past to the
    // fibers and boxes beyond: on one middle line with them, a wire on its
    // way to another fiber went behind a TAC and through a barrel's names,
    // and read as patched there. All of it moves together, on the side its own outputs are,
    // by as much as clears the wires; where none run past, it stays.
    _fpClearOfThrough(model, L) {
        const mids = L.mids.filter(z => !z.down && !z.empty);
        const x1 = Math.max(-Infinity, ...mids.map(z => z.x + z.w));
        if (!mids.length) return;
        const near = L.cables.filter(c => c.x < x1);
        const x0 = Math.min(...mids.map(z => z.x), ...near.map(c => c.x));
        const bubbleOf = new Map(L.cables.map(c => [c.cable.id, c]));
        const past = [], fed = new Set();          // [[x, y] of the output, [x, y] it runs to]
        const own = [];
        const run = (a, x, y) => { if (x > x1) past.push([a, { x, y }]); else own.push(a.y); };
        const onto = (a, bub, s) => run(a, bub.x, this._fpSlotY(bub, s));
        for (const b of model.boxes) for (const inp of b.inputs) {
            const z = L.dots.get(`${b.id}:${inp.key}`);
            const a = inp.from && !this._fpOutApart(inp) && this._fpOutputOn(inp) ? L.dots.get(inp.from.out.id) : null;
            if (!z || !a) continue;
            // (the faint dots to a box with no fiber yet are no wire)
            if (inp.copper) run(a, z.x, z.y);
            if (inp.copper || !inp.cable) continue;
            fed.add(inp.from.out.id);
            const strands = ((inp.link && inp.link.strands) || []).map(Number).filter(n => n > 0).slice(0, 2);
            for (const s of strands.length ? strands : [1]) {
                const hops = this._fpHops(L, inp.cable.id, s);
                const bub = hops.length ? hops[0].k.up : bubbleOf.get(inp.cable.id);
                if (bub) onto(a, bub, hops.length ? hops[0].up : s);
            }
        }
        for (const e of this.fiberPlanEnds()) {
            const a = L.dots.get(e.out), bub = bubbleOf.get(e.cable);
            if (a && bub && !fed.has(e.out)) e.strands.map(Number).slice(0, 2).forEach(s => onto(a, bub, s));
        }
        if (!past.length) return;
        // how high and how low those wires run on their way past
        let hi = Infinity, lo = -Infinity;
        for (const [a, z] of past) for (let i = 0; i <= 36; i++) {
            const t = i / 36, v = 1 - t, dx = (z.x - a.x) * 0.5;
            const x = v * v * v * a.x + 3 * v * v * t * (a.x + dx) + 3 * v * t * t * (z.x - dx) + t * t * t * z.x;
            if (x < x0 - 12 || x > x1 + 12) continue;
            const y = (v * v * v + 3 * v * v * t) * a.y + (3 * v * t * t + t * t * t) * z.y;
            hi = Math.min(hi, y); lo = Math.max(lo, y);
        }
        const units = [...mids, ...near];
        const gap = 10 + 6 * this._fpU();
        const top = Math.min(...units.map(r => r.y)), bot = Math.max(...units.map(r => r.y + r.h));
        if (!(hi < Infinity) || top >= lo + gap || bot <= hi - gap) return;
        const mean = (list) => list.reduce((t, y) => t + y, 0) / list.length;
        const under = own.length ? mean(own) >= mean(past.map(([a]) => a.y)) : lo + gap - top <= bot - hi + gap;
        const dy = Math.round(under ? lo + gap - top : hi - gap - bot);
        for (const r of units) r.y += dy;
        for (const k of L.barrels) k.node.y += dy;
        for (const k of L.boxes) {
            if (!k.b || !k.inZone || k.down) continue;
            k.y += dy; k.mid.y += dy;
            for (const inp of k.b.inputs) { const d = L.dots.get(`${k.b.id}:${inp.key}`); if (d) d.y += dy; }
        }
    }

    // A fiber's box: the strands it shows, how wide and how high it is, and
    // how high with its spares folded (h0), which is what its automatic
    // place is worked out from: opening the spares grows it downward.
    _fpCableSize(model, cable, width = null) {
        const st = this._fpState();
        const w = width || this._fpBubbleW(cable);
        const least = ((cable.strands || 2) >= 24 ? 64 : 58) * this._fpU();
        // (on paper its name is on one line, the box as wide as it)
        const textW = this.fiberCableIsPlain(cable) ? w + 12 - 2 * this._fpLanePad(cable) : w;
        const extra = this._fpPrint ? 0 : this._fpNameExtra(cable, textW, model);
        const high = (list) => Math.max(least, list.length * 10 + 14) + extra;
        const shown = this._fpShownStrands(model, cable);
        const h0 = high(this._fpShownStrands(model, cable, true));
        // (`room`: what a new unit keeps clear of, for its spares opened or
        // its last link unpatched, up to 24 strands')
        const room = Math.max(h0, high(Array(Math.min(24, this._fpSlots(cable)))));
        // One that stands open is as tall as its strands need (`flat`), the
        // names of its ends beside them. A small one takes the lines they
        // add where there is room under it (_fpFitOpen). One its first link
        // left open is as tall as it was with nothing on it (_fpKeepOpen).
        if (!this._fpPrint && st.expanded.has(`cab:${cable.id}`) && this._fpUsedStrands(model, cable).size) {
            const flat = high(shown) - this._fpRouteExtra(cable, textW, model), h = Math.max(least + extra, flat);
            return this._fpKeptOpen(cable.id) ? { shown, w, h, h0: flat, room: Math.max(room, flat), flat }
                : { shown, w, h: Math.max(h, h0), h0, room, flat: Math.max(flat, h0) };
        }
        return { shown, w, h: high(shown), h0, room };
    }

    // One column of bubbles: each cable `pick` takes, beside the middle of
    // its links' ends (and of `extra`, a barrel it meets), none on another.
    _fpCableBubbles(model, L, x, pick, extra) {
        const list = [];
        const viaOf = new Map();
        for (const b of this.fiberPlanBarrels()) { if (!viaOf.has(b.from)) viaOf.set(b.from, new Set()); viaOf.get(b.from).add(b.to); }
        for (const cable of model.cables) {
            if (!pick(cable)) continue;
            const via = viaOf.get(cable.id);            // a home run: its links are its barrels' fibers'
            const ends = [];
            for (const b of model.boxes) {
                for (const inp of b.inputs) {
                    if (!inp.cable || (via ? !via.has(inp.cable.id) : inp.cable.id !== cable.id)) continue;
                    const a = inp.from ? L.dots.get(inp.from.out.id) : null;
                    const z = L.dots.get(`${b.id}:${inp.key}`);
                    if (a) ends.push(a.y);
                    if (z && !via) ends.push(z.y);
                }
            }
            // a fiber with only an output on it stays where it was in the
            // stack (owner, 2026-12-20: it jumped away and read as a new one)
            if (!ends.length) continue;          // a cable nothing uses is listed in the inspector, not drawn
            if (extra && extra.has(cable.id)) ends.push(extra.get(cable.id), extra.get(cable.id));
            const size = this._fpCableSize(model, cable);
            list.push({ cable, x, y: ends.reduce((a, c) => a + c, 0) / ends.length - size.h0 / 2, ...size });
        }
        // (on paper every fiber's box is as wide as the widest, _fpPaperBubW:
        // the wires leave a column on one edge, and none from a narrow box
        // runs on under a wider one beside it)
        if (this._fpPrint) for (const c of list) c.w = this._fpPaperBubW(model);
        list.sort((a, b) => a.y - b.y);
        if (list.length && list[0].y < PAD + 30) list[0].y = PAD + 30;   // a tall bubble stays on the plan
        for (let i = 1; i < list.length; i++) {
            const prev = list[i - 1];
            if (list[i].y < prev.y + prev.h0 + 14) list[i].y = prev.y + prev.h0 + 14;
        }
        return list;
    }

    // ---- drawing -----------------------------------------------------------

    _fpRender(fit = false) {
        const st = this._fpState();
        const stage = document.getElementById('fp-stage');
        if (!stage) return;
        st.sig = this._fpSignature();
        const model = this._fpModel();
        this._fpKeepOpen(model);
        const L = this._fpLayout(model);
        st.model = model;
        st.layout = L;
        const H = [];
        const wires = [], flows = [], over = [];
        const bez = (x1, y1, x2, y2, k = 0.5) => {
            const dx = (x2 - x1) * k;
            return `M${x1} ${y1} C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}`;
        };
        // each location has an x to delete it (owner, 2026-12-20)
        const delBtn = (z) => `<button type="button" class="fp-loc-del" data-fp-del-loc="${esc(z.beachId)}" title="${_h('Delete the location {name}', { name: z.name })}">×</button>`;
        // zones
        for (const z of L.zones) {
            H.push(`<div class="fp-zone${st.multi.has(`zone:${z.beachId}`) ? ' fp-zone-sel' : ''}" data-fp-zone="${esc(z.beachId)}" style="left:${z.x}px;top:${z.y}px;width:${z.w}px;height:${z.h}px">`
                + `<span class="fp-zone-name${z.beachId ? ' fp-zone-grab' : ''}"${z.beachId ? ` data-fp-zone-move="${esc(z.beachId)}" title="${_h('Drag to move this location')}"` : ''}>${esc(z.name)}</span>${z.beachId ? delBtn(z) : ''}</div>`);
        }
        // the locations between the two sides, and the tile to add one
        for (const z of L.mids) {
            H.push(`<div class="fp-zone fp-mid${z.empty ? ' fp-mid-empty' : ''}${st.multi.has(`zone:${z.beachId}`) ? ' fp-zone-sel' : ''}" data-fp-mid="${esc(z.beachId)}" style="left:${z.x}px;top:${z.y}px;width:${z.w}px;height:${z.h}px">`
                + `<span class="fp-zone-name fp-zone-grab" data-fp-zone-move="${esc(z.beachId)}" title="${_h('Drag to move this location')}">${esc(z.name)}</span>${z.beachId ? delBtn(z) : ''}${z.beachId ? `<button type="button" class="fp-zone-xp" data-fp-xpoint="${esc(z.beachId)}" title="${_h('A barrel for every run here, all on one home run')}">${_h('+ Cross-point')}</button>` : ''}${z.empty ? `<span class="fp-mid-hint">${_h('Drag a barrel or a box here')}</span>` : ''}</div>`);
        }
        if (L.addTile) {
            const a = L.addTile;
            H.push(`<button type="button" class="fp-add-loc" data-fp-kind="add-location" style="left:${a.x}px;top:${a.y}px;width:${a.w}px;height:${a.h}px">${_h('+ Add location')}</button>`);
        }
        const more = (key, hidden) => {
            const open = st.expanded.has(key);
            if (!open && !hidden) return '';
            return `<button type="button" class="fp-more" data-fp-more="${esc(key)}" title="${open ? _h('Hide the ports nothing is on') : _h('Show every port')}">${open ? '▾' : `▸ +${hidden}`}</button>`;
        };
        // processors
        for (const blk of L.procs) {
            const p = blk.p;
            const sel = this._fpIsSelected('proc', p.key) ? ' fp-sel' : '';
            H.push(`<div class="fp-dev fp-proc${sel}" data-fp-kind="proc" data-fp-id="${esc(p.key)}" style="left:${blk.x}px;top:${blk.y - 22}px">`
                + `<div class="fp-dev-name">${esc(p.name)} <span>· ${esc(p.model)}</span>${this._fpProcBoxes(p).some(b => this._fpBoxBidi(b)) ? '<em class="fp-bidi">BiDi</em>' : ''}${more(`proc:${p.key}`, blk.hidden)}</div>`
                + this._fpSpriteHtml(blk.spr, p.model || p.name) + '</div>');
            for (const o of p.outputs) {
                const d = L.dots.get(o.id);
                if (!d) continue;
                if (this._fpModeTagged(p) && !this._fpOutCat(o)) {
                    const box = o.boxId && st.model.byBox.get(o.boxId);
                    const bidi = !!(box && this._fpLinkBidi(box.box, o.linkKey));
                    H.push(`<span class="fp-mode-tag${bidi ? ' fp-mode-bidi' : ''}" style="left:${d.x - 72}px;width:62px;top:${d.y - 24}px">${bidi ? 'BiDi' : _h('Duplex')}</span>`);
                }
                // (a longer word for "trunk A" gets smaller type: its letter shows)
                const label = o.short || o.title, wide = lrdI18n.lang() === 'en' ? 0 : charsWide(label) * 7.6;
                const size = wide > 62 ? `font-size:${Math.max(8.5, 13 * 62 / wide).toFixed(1)}px;` : '';
                H.push(`<span class="fp-port-label fp-out-label" title="${esc(o.title)}" style="left:${d.x - 72}px;width:62px;text-align:right;${size}top:${d.y - 8}px">${esc(label)}</span>`);
            }
        }
        // boxes and their group headers
        for (const blk of L.boxes) {
            if (blk.header) {
                H.push(`<div class="fp-group" data-fp-group="${esc(blk.ids.join(' '))}" title="${_h('Right-click to change the fiber of everything here')}" style="left:${blk.x}px;top:${blk.y}px">${esc(blk.header)}</div>`);
                continue;
            }
            const b = blk.b;
            const sel = this._fpIsSelected('box', b.id) ? ' fp-sel' : '';
            const nearBlk = b.far ? L.boxes.find(k => k.b && k.b.id === b.far) : null;
            const note = nearBlk ? _h('backup of {box}', { box: this._fpBoxTitle(nearBlk.b.box) }) : '';
            H.push(`<div class="fp-dev fp-box${sel}" data-fp-kind="box" data-fp-id="${esc(b.id)}" style="left:${blk.x}px;top:${blk.y - 20}px">`
                + `<div class="fp-dev-name">${esc(b.title)}${note ? ` <span>· ${note}</span>` : ''}${this._fpBoxBidi(b) ? '<em class="fp-bidi">BiDi</em>' : ''}${more(`box:${b.id}`, blk.hidden)}</div>`
                + this._fpSpriteHtml(blk.spr, b.box.deviceName || b.title) + '</div>');
            for (const inp of b.inputs) {
                const d = L.dots.get(`${b.id}:${inp.key}`);
                if (!d) continue;
                H.push(`<span class="fp-port-label" style="left:${d.x + 10}px;top:${d.y - 8}px">${esc(inp.title)}</span>`);
            }
        }
        // links: output -> bubble -> input, or a faint "needs a fiber" line
        const bubbleOf = new Map(L.cables.map(c => [c.cable.id, c]));
        const used = new Set();
        // links whose two ends sit on different strands (_fpApart): red and
        // broken, over every other wire, a ! at each end
        const apart = new Map(this._fpApart().flatMap(x => [[x.linkId, x], [x.out, x]]));
        const redWires = [];
        // which piece of a run a wire is (`leg`: 'out' an output onto a fiber,
        // 'up' a fiber into a barrel, 'down' a barrel onto the next fiber,
        // 'box' a fiber onto a box), so Just this jump cuts that one
        const legAt = (leg, cable, strand, { bar = null, out = null } = {}) => ` data-fp-leg="${leg}" data-fp-cab="${esc(cable.id)}" data-fp-s="${strand}"`
            + (bar ? ` data-fp-bar="${esc(bar.id)}"` : '') + (leg === 'out' && out ? ` data-fp-out="${esc(out)}"` : '');
        const apartMark = (x, left, top) => H.push(`<span class="fp-apart" data-fp-link="${esc(x.linkId)}" title="${esc(this._fpApartWhy(x))}" style="left:${left - 7}px;top:${top - 7}px">!</span>`);
        // AN MTP'S ENDS (owner, 2026-12-24): where an MTP plugs in at a
        // processor or a box, its MTP breakout - a small block where its
        // patch cables start, one block for the ports of one end that stand
        // in one column - and each patch cable, dashed, to its port. Drawn
        // over the wires, so nothing placed on the tab moves.
        const legIdx = this.fiberLegIndex();
        const mtpSpots = new Map();
        const mtpSpot = (cable, end, at, x, y, color) => {
            const k = `${cable.id}|${end}|${at || ''}`;
            if (!mtpSpots.has(k)) mtpSpots.set(k, { cable, end, pts: [] });
            mtpSpots.get(k).pts.push({ x, y, color });
        };
        for (const b of model.boxes) {
            for (const inp of b.inputs) {
                const z = L.dots.get(`${b.id}:${inp.key}`);
                // a box no output is tied to (an RS12 on a Helios trunk) is
                // drawn from its fiber alone: no port end to the run
                // (nor has one whose output is on another fiber: _fpOutApart)
                const a = inp.from && !this._fpOutApart(inp) && this._fpOutputOn(inp) ? L.dots.get(inp.from.out.id) : (inp.cable && !inp.copper ? { x: 0, y: 0, fake: true, out: { id: null } } : null);
                if (!z || !a) continue;
                const linkId = `${b.id}:${inp.key}`;
                const selLink = this._fpIsSelected('link', linkId) || (inp.cable && this._fpIsSelected('cable', inp.cable.id));
                if (inp.copper) {
                    const d = bez(a.x, a.y, z.x, z.y);
                    wires.push(this._fpCatWire(d, `data-fp-link="${esc(linkId)}"`, selLink));
                    flows.push(`<path d="${d}" class="fp-flow"/>`);
                    H.push(this._fpCatTag(inp.copper, linkId, a, selLink));
                    used.add(a.out.id); used.add(linkId);
                    a.color = z.color = PLAIN_COLOR;
                    continue;
                }
                if (!inp.cable) {
                    wires.push(`<path d="${bez(a.x, a.y, z.x, z.y)}" class="fp-wire fp-need${selLink ? ' fp-wire-sel' : ''}" data-fp-link="${esc(linkId)}"/>`);
                    continue;
                }
                const bub = bubbleOf.get(inp.cable.id);
                if (!bub) continue;
                const strands = ((inp.link && inp.link.strands) || []).map(Number);
                const color = this._fpStrandColor(strands[0], inp.cable);
                const broken = apart.get(linkId);     // its output is drawn on its own strand, with the ends below
                const idx = model.boxes.indexOf(b) + inp.key.length;
                const off = ((idx % 7) - 3) * 2;
                const ext = this.fiberLinkExtension ? this.fiberLinkExtension(inp) : null;
                const endX = ext ? z.x - 34 : z.x;
                // a run that starts on an MTP leaves its output on a patch
                // cable to the MTP breakout first
                const procPatch = !a.fake && !broken && inp.cable && !inp.copper ? this.fiberLinkProcessorPatch(inp, legIdx) : null;
                const ax = procPatch ? a.x + 34 : a.x;
                const s0 = strands[0] || 1;
                const cat = this._fpIsSnake(inp.cable);
                // A duplex link is two strands, TX and RX, drawn side by
                // side; just before the box they cross, the rollover where
                // TX meets the box's RX (owner, 2026-12-20).
                const pair = strands.length >= 2 ? [strands[0], strands[1]] : [s0];
                const flipX = endX - 28;
                pair.forEach((s, j) => {
                    const split = z.duo ? OPT_SPLIT : 3;   // a duplex input's own TX / RX dots
                    const o = pair.length > 1 ? (j === 0 ? -split : split) : 0;
                    const oo = pair.length > 1 ? (j === 0 ? -OPT_SPLIT : OPT_SPLIT) : 0;   // the port's own TX / RX dot
                    const c = this._fpStrandColor(s, inp.cable);
                    // segments in their own strand's color: each leg of a
                    // patched run takes its own (owner, 2026-12-20)
                    const segs = [];
                    const seg = (d, color, strand, leg, cable, bar = null) => segs.push({ d, color, strand, at: legAt(leg, cable, strand, { bar, out: a.out && a.out.id }) });
                    // output -> the home run's strand -> each barrel's row
                    // for it -> the next fiber's strand ... -> the box
                    const hops = this._fpHops(L, inp.cable.id, s);
                    let cu = c;   // the first leg is the home run's own strand color
                    if (hops.length) {
                        const h0 = hops[0];
                        cu = this._fpStrandColor(h0.up, h0.k.up.cable);
                        if (!a.fake && !broken) seg(bez(ax, a.y + oo, h0.k.up.x, this._fpSlotY(h0.k.up, h0.up)), cu, h0.up, 'out', h0.k.up.cable);
                        hops.forEach((h, hi) => {
                            const hc = this._fpStrandColor(h.up, h.k.up.cable);
                            const ry = this._fpBarrelRowY(h.k, this._fpBarrelLands(h.k.bar).indexOf(h.s) + 1);
                            seg(bez(h.k.up.x + h.k.up.w, this._fpSlotY(h.k.up, h.up), h.k.node.x, ry), hc, h.up, 'up', h.k.up.cable, h.k.bar);
                            const next = hops[hi + 1] ? hops[hi + 1].k.up : bub;
                            const nc = hops[hi + 1] ? this._fpStrandColor(h.s, next.cable) : c;
                            seg(bez(h.k.node.x + h.k.node.w, ry, next.x, this._fpSlotY(next, h.s)), nc, h.s, 'down', next.cable, h.k.bar);
                        });
                    } else if (!a.fake && !broken) {
                        seg(bez(ax, a.y + oo, bub.x, this._fpSlotY(bub, s)), c, s, 'out', bub.cable);
                    }
                    if (pair.length > 1) {
                        seg(bez(bub.x + bub.w, this._fpSlotY(bub, s), flipX, z.y + o), c, s, 'box', bub.cable);
                        seg(`M${flipX} ${z.y + o} L${endX} ${z.y - o}`, c, s, 'box', bub.cable);
                    } else {
                        seg(bez(bub.x + bub.w, this._fpSlotY(bub, s), endX, z.y), c, s, 'box', bub.cable);
                    }
                    if (!broken) (a.colors = a.colors || [])[j] = cu;
                    // the wires cross at the box: TX lands on the lower dot
                    if (pair.length > 1 && z.duo) (z.colors = z.colors || [])[1 - j] = c;
                    const tip = pair.length > 1 ? ` <title>${j === 0 ? 'TX' : 'RX'} · ${_h('strand {n}', { n: this._fpStrandShort(s, inp.cable) })}</title>` : '';
                    if (broken) {
                        segs.forEach(({ d }) => redWires.push(`<path d="${d}" class="fp-wire fp-apart-wire${selLink ? ' fp-wire-sel' : ''}" data-fp-link="${esc(linkId)}"><title>${esc(this._fpApartWhy(broken))}</title></path>`));
                        return;
                    }
                    segs.forEach(({ d, color: sc, strand, at }) => {
                        if (cat) {
                            wires.push(this._fpCatWire(d, `data-fp-link="${esc(linkId)}"`, selLink, `${inp.cable.name || ''} · ${this._fpStrandShort(strand, inp.cable)}`));
                            flows.push(`<path d="${d}" class="fp-flow"/>`);
                            return;
                        }
                        wires.push(`<path d="${d}" class="fp-wire${pair.length > 1 ? ' fp-duplex' : ''}${selLink ? ' fp-wire-sel' : ''}" stroke="${sc}" data-fp-link="${esc(linkId)}"${at}>${tip}</path>`);
                        if (strand > 12 && sc !== PLAIN_COLOR) wires.push(`<path d="${d}" class="fp-wire fp-tracer${pair.length > 1 ? ' fp-duplex' : ''}" data-fp-link="${esc(linkId)}"${at}/>`);
                        flows.push(`<path d="${d}" class="fp-flow"/>`);
                    });
                });
                if (pair.length > 1) {
                    H.push(`<span class="fp-txrx" style="left:${flipX - 2}px;top:${z.y - 17}px" title="${_h('The pair rolls over here: TX from the processor meets RX on the box')}">TX⇄RX</span>`);
                }
                if (ext) {
                    wires.push(`<path d="M${endX} ${z.y} L${z.x} ${z.y}" class="fp-wire fp-ext" stroke="${color}"/>`);
                    const ft = this.parseCableLength ? this.parseCableLength(ext.ft) : NaN;
                    if (Number.isFinite(ft) && ft > 0) {
                        H.push(`<span class="fp-ext-label" style="left:${endX - 6}px;top:${z.y - 16}px">${esc(this.pullLengthText ? this.pullLengthText(ft) : ft + "'")}</span>`);
                    }
                    if (ext.mtp) mtpSpot(inp.cable, 'box', b.beachId, endX, z.y, color);
                    else H.push(`<span class="fp-ext-dot" style="left:${endX - 3}px;top:${z.y - 3}px;background:${color}"></span>`);
                }
                if (procPatch) {
                    const pc = (a.colors && a.colors[0]) || color;
                    wires.push(`<path d="M${a.x} ${a.y} L${ax} ${a.y}" class="fp-wire fp-ext" stroke="${pc}"/>`);
                    const pft = this.parseCableLength ? this.parseCableLength(procPatch.ft) : NaN;
                    if (Number.isFinite(pft) && pft > 0) {
                        H.push(`<span class="fp-ext-label" style="left:${a.x + 4}px;top:${a.y - 16}px">${esc(this.pullLengthText ? this.pullLengthText(pft) : pft + "'")}</span>`);
                    }
                    mtpSpot(procPatch.cable, 'processor', a.proc && a.proc.beachId, ax, a.y, pc);
                }
                used.add(linkId);
                z.color = color;
                if (broken) { apartMark(broken, endX - 20, z.y); continue; }
                used.add(a.out.id);
                // (the strand on the port itself, not the last fiber's)
                a.color = a.color || (a.colors && a.colors[0]) || color;
            }
        }
        // each MTP breakout: one block over the patch cables of one end where
        // they start in one column, else a block at each
        for (const { cable, end, pts } of mtpSpots.values()) {
            const title = esc(`${cable.name || 'MTP'} · ${this.fiberMtpBreakoutType(cable, end)} · ${end === 'box' ? _t('box end') : _t('processor end')}`);
            const cols = new Map();
            for (const p of pts) {
                const k = Math.round(p.x);
                if (!cols.has(k)) cols.set(k, []);
                cols.get(k).push(p);
            }
            for (const [x, list] of cols) {
                const ys = list.map(p => p.y);
                const top = Math.min(...ys) - 7, h = Math.max(...ys) - Math.min(...ys) + 14;
                H.push(`<span class="fp-mtp-bo" data-fp-mtp-bo="${esc(cable.id)}:${end}" title="${title}" style="left:${x - 4}px;top:${top}px;height:${h}px"></span>`);
            }
        }
        // an output on one end of a fiber, nothing past it yet: the pair
        // runs to that end of the fiber and stops (owner, 2026-12-20)
        for (const e of this.fiberPlanEnds()) {
            const a = L.dots.get(e.out);
            const bub = bubbleOf.get(e.cable);
            if (!a || !bub || used.has(e.out)) continue;
            const sel = this._fpIsSelected('end', e.out) || this._fpIsSelected('cable', e.cable);
            const pair = e.strands.slice(0, 2).map(Number);
            const broken = apart.get(e.out);
            if (broken) apartMark(broken, a.x + 20, a.y);
            pair.forEach((s, j) => {
                const o = pair.length > 1 ? (j === 0 ? -OPT_SPLIT : OPT_SPLIT) : 0;
                const c = this._fpStrandColor(s, bub.cable);
                (a.colors = a.colors || [])[j] = c;
                const d = bez(a.x, a.y + o, bub.x, this._fpSlotY(bub, s));
                if (broken) {
                    redWires.push(`<path d="${d}" class="fp-wire fp-apart-wire${sel ? ' fp-wire-sel' : ''}" data-fp-kind="end" data-fp-id="${esc(e.out)}"><title>${esc(this._fpApartWhy(broken))}</title></path>`);
                    return;
                }
                if (this._fpIsSnake(bub.cable)) {
                    wires.push(this._fpCatWire(d, `data-fp-kind="end" data-fp-id="${esc(e.out)}"${legAt('out', bub.cable, s, { out: e.out })}`, sel, `${bub.cable.name || ''} · ${this._fpStrandShort(s, bub.cable)}`));
                    flows.push(`<path d="${d}" class="fp-flow"/>`);
                    return;
                }
                const tip = `<title>${pair.length > 1 ? (j === 0 ? 'TX' : 'RX') + ' · ' : ''}${_h('strand {n}', { n: this._fpStrandShort(s, bub.cable) })}</title>`;
                wires.push(`<path d="${d}" class="fp-wire${pair.length > 1 ? ' fp-duplex' : ''}${sel ? ' fp-wire-sel' : ''}" stroke="${c}" data-fp-kind="end" data-fp-id="${esc(e.out)}"${legAt('out', bub.cable, s, { out: e.out })}>${tip}</path>`);
                flows.push(`<path d="${d}" class="fp-flow"/>`);
            });
            used.add(e.out);
            a.color = a.color || this._fpStrandColor(pair[0], bub.cable);
        }
        if (L.looseHead) H.push(`<div class="fp-loose-head" style="left:${L.looseHead.x}px;top:${L.looseHead.y}px">${esc(L.looseHead.text || _t('Not on anything yet'))}</div>`);
        // the cable bubbles
        for (const c of L.cables) {
            const cable = c.cable;
            const sel = this._fpIsSelected('cable', cable.id) ? ' fp-sel' : '';
            const kind = this.fiberCableShortKind ? this.fiberCableShortKind(cable) : cable.kind;
            const ft = this.parseCableLength ? this.parseCableLength(cable.ft) : NaN;
            const bare = !(Number.isFinite(ft) && ft > 0);
            const len = bare ? _t('no length') : this.pullLengthText ? this.pullLengthText(ft) : `${ft}'`;
            const over = this.fiberCableOverText(cable);
            H.push(`<button type="button" class="fp-bubble${this._fpIsSnake(cable) ? ' fp-snake' : ''}${sel}${bare || over ? ' fp-warn' : ''}"${over ? ` title="${esc(over)}"` : ''} data-fp-kind="cable" data-fp-id="${esc(cable.id)}" `
                + `style="left:${c.x}px;top:${c.y}px;width:${c.w}px;height:${c.h}px${this.fiberCableIsPlain(cable) ? `;padding:2px ${this._fpLanePad(cable)}px` : ''}">`
                + `<b>${esc(cable.name || kind)}</b>${this._fpRouteHtml(cable, st.model, c.tight)}`
                + (c.tight && cable.name ? `<span class="fp-1line">${esc(kind)} · <span class="fp-len">${esc(len)}</span></span></button>`
                    : `${cable.name ? `<span>${esc(kind)}</span>` : ''}<span class="fp-len">${esc(len)}</span></button>`));
        }
        // one "+ barrel" in each location (_fpPlaceAdds): a strand let go on
        // it makes a new barrel there, where one let go on a barrel itself
        // takes the place of the strand on that row
        for (const z of L.mids) {
            if (z.add) H.push(`<button type="button" class="fp-barrel-add" data-fp-barrel-add="${esc(z.beachId)}" data-fp-beach="${esc(z.beachId)}" title="${_h('Add a barrel here. Let a strand go on it to make a new barrel; let one go on a barrel to swap the strand on that row.')}" style="left:${z.add.x}px;top:${z.add.y}px;width:${z.add.w}px">${_h('+ barrel')}</button>`);
        }
        // barrels, in their locations
        // each with its strands named on both sides (owner, 2026-12-20:
        // "A1 Blue" on the home run's side, the run's strand on the other)
        for (const k of L.barrels) {
            const sel = this._fpIsSelected('barrel', k.bar.id) ? ' fp-sel' : '';
            const up = this.getFiberCable(k.bar.from), down = this.getFiberCable(k.bar.to);
            // the home run's strands into the barrel, and on to the next
            // fiber, drawn whether or not a box is on them yet
            const lands = this._fpBarrelLands(k.bar);
            this._fpBarrelMap(k.bar).forEach((f, i) => {
                const y = this._fpBarrelRowY(k, i + 1);
                const c = this._fpStrandColor(f, up);
                if (k.up) wires.push(`<path d="${bez(k.up.x + k.up.w, this._fpSlotY(k.up, f), k.node.x, y)}" class="fp-wire" stroke="${c}" data-fp-kind="cable" data-fp-id="${esc(k.bar.from)}"${legAt('up', up, f, { bar: k.bar })}/>`);
                if (k.down) wires.push(`<path d="${bez(k.node.x + k.node.w, y, k.down.x, this._fpSlotY(k.down, lands[i]))}" class="fp-wire" stroke="${this._fpStrandColor(lands[i], down)}" data-fp-kind="cable" data-fp-id="${esc(k.bar.to)}"${legAt('down', down, lands[i], { bar: k.bar })}/>`);
            });
            if (k.bar.name) H.push(`<div class="fp-barrel-name" style="left:${k.node.x - 60}px;top:${k.node.y + k.node.h / 2 + 2}px;width:${k.node.w + 120}px">${esc(k.bar.name)}</div>`);
            // each barrel it takes (fiberBarrelShares: one for every strand,
            // one coupler where an MTP or an opticalCON meets another), in a
            // frame that picks and moves the join as one
            const count = this.fiberBarrelPull(k.bar);
            const tip = count ? this.fiberBarrelPullText(k.bar) : _t('Open barrel');
            H.push(`<button type="button" class="fp-barrel fp-barrel-x fp-barrel-set${sel}" data-fp-kind="barrel" data-fp-id="${esc(k.bar.id)}" title="${esc(k.bar.name ? `${k.bar.name} · ${tip}` : tip)}" style="left:${k.node.x}px;top:${k.node.y - k.node.h / 2}px;width:${k.node.w}px;height:${k.node.h}px"></button>`);
            // a coupler another record here counts is drawn as the same
            // coupler, not a second one
            for (const u of this._fpBarrelUnits(k)) {
                H.push(`<span class="fp-barrel-ch${u.shared ? ' fp-barrel-ch-shared' : ''}" style="left:${k.node.x + 6}px;top:${u.y0 - 6}px;width:${k.node.w - 12}px;height:${u.y1 - u.y0 + 12}px;line-height:${u.y1 - u.y0 + 9}px">${esc(u.word)}</span>`);
            }
            this._fpBarrelMap(k.bar).forEach((f, i) => {
                const y = this._fpBarrelRowY(k, i + 1);
                const cu = this._fpStrandColor(f, up);
                H.push(`<span class="fp-xs fp-xs-l" style="left:${k.node.x - 92}px;top:${y - 7}px"><i style="background:${cu}"></i>${esc(this._fpStrandShort(f, up))}</span>`);
                if (down) {
                    const ds = lands[i];
                    const cd = this._fpStrandColor(ds, down);
                    H.push(`<span class="fp-xs fp-xs-r" style="left:${k.node.x + k.node.w + 6}px;top:${y - 7}px"><i style="background:${cd}"></i>${esc(this._fpStrandShort(ds, down))}</span>`);
                }
            });
        }
        // screens, and the copper data from each box to its part
        if (st.show.screens) {
            for (const t of L.screens) {
                const s = t.s;
                const n = Math.max(1, s.parts.length);
                const sel = this._fpIsSelected('screen', s.layer.id) ? ' fp-sel' : '';
                const parts = s.parts.map((id, i) => {
                    const blk = L.boxes.find(k => k.b && k.b.id === id);
                    const label = blk ? this._fpShortBox(blk.b) : '';
                    const roomy = t.w / n >= 52;
                    return `<span class="fp-part" title="${esc(label)}" style="${i ? 'border-left:1px dashed #8a8a8a' : ''}">${roomy ? esc(label) : ''}</span>`;
                }).join('');
                H.push(`<div class="fp-screen-name" style="left:${t.x}px;top:${t.y - 19}px">${esc(s.layer.name)}</div>`
                    + `<div class="fp-screen${sel}" data-fp-kind="screen" data-fp-id="${esc(s.layer.id)}" style="left:${t.x}px;top:${t.y}px;width:${t.w}px;height:${t.h}px">${parts}</div>`);
                for (const id of s.boxes) {
                    const blk = L.boxes.find(k => k.b && k.b.id === id);
                    if (!blk) continue;
                    const part = blk.b.far && s.parts.includes(blk.b.far) ? blk.b.far : id;
                    const i = Math.max(0, s.parts.indexOf(part));
                    const tx = t.x, ty = t.y + t.h / 2;
                    const px = t.x + (t.w / n) * (i + 0.5);
                    const dashed = blk.b.far ? ' fp-data-backup' : '';
                    if (i === 0 || n === 1) {
                        over.push(`<path d="${bez(blk.mid.x, blk.mid.y, tx, ty, 0.6)}" class="fp-data${dashed}"/>`);
                        H.push(`<span class="fp-land" style="left:${tx - 4}px;top:${ty - 4}px"></span>`);
                    } else {
                        const by = blk.mid.y < ty ? t.y : t.y + t.h;
                        over.push(`<path d="M${blk.mid.x} ${blk.mid.y} C${blk.mid.x + 40} ${blk.mid.y} ${px} ${blk.mid.y} ${px} ${by}" class="fp-data${dashed}"/>`);
                        H.push(`<span class="fp-land" style="left:${px - 4}px;top:${by - 4}px"></span>`);
                    }
                }
            }
        }
        // each fiber's links as dots on both its sides (owner, 2026-12-20):
        // filled when a link is on it, open when free; drag one to a port
        L.cdots = new Map();
        const apartOn = new Set([...apart.values()].flatMap(x => [...x.a, ...x.z].map(s => `${x.cable.id}#${s}`)));
        for (const c of L.cables) {
            const usedSet = this._fpUsedStrands(model, c.cable);
            const n = this._fpSlots(c.cable);
            const cat = this._fpIsSnake(c.cable);
            const spare = cat && n <= 6 ? 0 : n - usedSet.size;
            const open = st.expanded.has(`cab:${c.cable.id}`);
            if (spare > 0 && usedSet.size) {
                H.push(`<button type="button" class="fp-more fp-cab-more" data-fp-more="cab:${esc(c.cable.id)}" style="left:${c.x + c.w / 2 - 24}px;top:${c.tagY != null ? c.tagY : c.y + c.h + 3}px" title="${cat ? (open ? _h('Hide the spare channels') : _h('Show the spare channels')) : open ? _h('Hide the spare strands') : _h('Show the spare strands')}">${open ? `▾ ${_h('hide spares')}` : `▸ ${_h('{n} spare', { n: spare })}`}</button>`);
            }
            for (const strand of c.shown) {
                const s = strand - 1;
                const y = this._fpSlotY(c, strand);
                const used = usedSet.has(strand);
                // each strand in its own color (owner, 2026-12-20), filled
                // when a link is on it, a ring when it is free
                const color = this._fpStrandColor(s + 1, c.cable);
                const name = this.fiberStrandName ? this.fiberStrandName(s + 1, c.cable) : _t('strand {n}', { n: s + 1 });
                for (const side of ['l', 'r']) {
                    const id = `cab:${c.cable.id}:${side}:${s}`;
                    const x = side === 'l' ? c.x : c.x + c.w;
                    L.cdots.set(id, { x, y, cable: c.cable, slot: s, side, cdot: true });
                    if (this.fiberCableIsPlain(c.cable)) H.push(this._fpLaneNo(c.cable, strand, side, x, y));
                    H.push(`<span class="fp-cdot${cat ? ' fp-cdot-cat' : ''}${used ? ' fp-cdot-on' : ''}${apartOn.has(`${c.cable.id}#${strand}`) ? ' fp-cdot-apart' : ''}${st.picks.has(id) ? ' fp-port-pick' : ''}" data-fp-dot="${esc(id)}" title="${esc(c.cable.name || '')} · ${cat || name === String(s + 1) ? '' : `${esc(String(s + 1))} `}${used ? _h('{strand} (in use)', { strand: name }) : _h('{strand} (free)', { strand: name })}" style="left:${x - 4}px;top:${y - 4}px;border-color:${color}${used ? `;background:${color}` : ''}"></span>`);
                }
            }
        }
        // an open barrel's far side: a dot per channel to drag on to the
        // next fiber
        for (const k of L.barrels) {
            if (k.bar.to) continue;
            this._fpBarrelMap(k.bar).forEach((f, i) => {
                const id = `barr:${k.bar.id}:${i}`;
                const x = k.node.x + k.node.w, y = this._fpBarrelRowY(k, i + 1);
                L.cdots.set(id, { x, y, barrel: k.bar, row: i, cdot: true });
                H.push(`<span class="fp-cdot fp-barrel-out" data-fp-dot="${esc(id)}" title="${_h('Drag on to the next fiber')}" style="left:${x - 4}px;top:${y - 4}px"></span>`);
            });
        }
        // the dots last, on top
        for (const [id, d] of L.dots) {
            const isOut = !!d.out;
            const linked = used.has(id);
            const cls = `fp-dot${linked ? ' fp-dot-on' : ''}${isOut ? ' fp-dot-out' : ' fp-dot-in'}${(isOut ? d.out.boxId : true) ? '' : ' fp-dot-idle'}${st.picks.has(id) ? ' fp-port-pick' : ''}`;
            const bg = linked && d.color ? `;background:${d.color}` : '';
            if (isOut && this._fpOutDuplex(d.out, model)) {
                // TX over RX: two dots, one port - pull either to patch both
                [-OPT_SPLIT, OPT_SPLIT].forEach((o, j) => {
                    const col = linked && d.colors && (d.colors[j] || d.colors[0]);
                    const sc = col ? `;background:${col}` : bg;
                    H.push(`<span class="${cls} fp-dot-${j ? 'rx' : 'tx'}" data-fp-dot="${esc(id)}" title="${j ? 'RX' : 'TX'}" style="left:${d.x - 6}px;top:${d.y + o - 6}px${sc}"></span>`);
                });
            } else if (!isOut && d.duo) {
                [-OPT_SPLIT, OPT_SPLIT].forEach((o, j) => {
                    const sc = linked && d.colors && d.colors[j] ? `;background:${d.colors[j]}` : bg;
                    H.push(`<span class="${cls} fp-dot-${j ? 'rx' : 'tx'}" data-fp-dot="${esc(id)}" title="${j ? 'RX' : 'TX'}" style="left:${d.x - 6}px;top:${d.y + o - 6}px${sc}"></span>`);
                });
            } else {
                const style = `left:${d.x - 6}px;top:${d.y - 6}px${bg}`;
                H.push(`<span class="${cls}" data-fp-dot="${esc(id)}" style="${style}"></span>`);
            }
        }
        const svg = (cls, inner) => `<svg class="${cls}" width="${L.width}" height="${L.height}" aria-hidden="true">${inner}</svg>`;
        stage.style.width = `${L.width}px`;
        stage.style.height = `${L.height}px`;
        stage.innerHTML = svg('fp-svg-wires', this._fpPlainCores(wires).join('') + redWires.join('') + over.join(''))
            + svg(`fp-svg-flow${st.live ? '' : ' fp-off'}`, flows.join(''))
            + H.join('')
            + (model.procs.length ? '' : `<div class="fp-empty">${_h("No processors yet. Add them in the Data tab's hardware tray, then plan their fiber here.")}</div>`);
        if (fit) this._fpFit();
        else this._fpApplyView();
        this._fpRenderInspector();
        this._fpSyncToolbar();
        this._fpRenderAlignBar();
    }

    _fpSpriteHtml(spr, alt) {
        if (!spr.src) return `<div class="fp-sprite fp-sprite-none" style="width:${spr.w}px;height:${spr.h}px">${esc(alt)}</div>`;
        return `<img class="fp-sprite" src="${spr.src}" alt="${esc(alt)}" width="${spr.w}" height="${spr.h}" draggable="false">`;
    }

    _fpShortBox(b) {
        const t = String(b.title || '');
        const words = t.split(/\s+/);
        return words.length > 1 ? words.slice(-1)[0].length <= 4 ? `${words[0].replace(/-S$/, '')} ${words.slice(-1)[0]}` : t : t;
    }

    _fpStrandColor(n, cable) {
        if (!n || typeof this.fiberStrandSwatch !== 'function') return '#9a9a9a';
        return this.fiberStrandSwatch(n, cable).base;
    }

    _fpIsSelected(kind, id) {
        const st = this._fpState();
        const s = st.selected;
        if (st.multi && (kind === 'proc' || kind === 'box' || kind === 'barrel') && st.multi.has(this._fpUnitKey(kind, id))) return true;
        if (st.multi && (kind === 'cable' || kind === 'screen') && st.multi.has(this._fpUnitKey(kind, id))) return true;
        return !!s && s.kind === kind && String(s.id) === String(id);
    }

    // ---- pan and zoom ------------------------------------------------------

    _fpApplyView() {
        const st = this._fpState();
        const stage = document.getElementById('fp-stage');
        if (stage) stage.style.transform = `translate(${st.panX}px, ${st.panY}px) scale(${st.zoom})`;
        // selection glows grow as the view zooms out, so a pick still shows
        if (stage) stage.style.setProperty('--fp-inv', String(Math.min(4, Math.max(1, 1 / (st.zoom || 1)))));
        const z = document.getElementById('fp-zoom');
        if (z) z.textContent = `${Math.round(st.zoom * 100)}%`;
    }

    // A pan is under way, and the moving light holds still for it: from the
    // drag's press until its button comes up, or from a scroll until it has
    // been still for a moment (fiber-plan.css .fp-panning).
    _fpPanning(on, ms = 0) {
        const st = this._fpState();
        const host = document.getElementById('fp-canvas');
        clearTimeout(st.panTimer);
        st.panTimer = null;
        if (host) host.classList.toggle('fp-panning', !!on);
        if (on && ms) st.panTimer = setTimeout(() => this._fpPanning(false), ms);
    }

    _fpFit() {
        const st = this._fpState();
        const host = document.getElementById('fp-canvas');
        const L = st.layout;
        if (!host || !L) return;
        const w = host.clientWidth || 1000, h = host.clientHeight || 700;
        // (all of it, however big the show)
        st.zoom = Math.max(ZOOM_MIN, Math.min(1.4, Math.min(w / L.width, (h - 40) / L.height)));
        st.panX = Math.max(0, (w - L.width * st.zoom) / 2);
        st.panY = 8;
        this._fpApplyView();
    }

    _fpZoomBy(f, cx, cy) {
        const st = this._fpState();
        const host = document.getElementById('fp-canvas');
        const r = host.getBoundingClientRect();
        const x = cx == null ? r.width / 2 : cx - r.left;
        const y = cy == null ? r.height / 2 : cy - r.top;
        const z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, st.zoom * f));
        st.panX = x - (x - st.panX) * (z / st.zoom);
        st.panY = y - (y - st.panY) * (z / st.zoom);
        st.zoom = z;
        this._fpApplyView();
    }

    _fpStagePoint(e) {
        const st = this._fpState();
        const host = document.getElementById('fp-canvas');
        const r = host.getBoundingClientRect();
        return { x: (e.clientX - r.left - st.panX) / st.zoom, y: (e.clientY - r.top - st.panY) / st.zoom };
    }

    // ---- input -------------------------------------------------------------

    _fpWire() {
        const st = this._fpState();
        if (st.wired) return;
        st.wired = true;
        const host = document.getElementById('fp-canvas');
        const bar = document.getElementById('fp-toolbar');
        // beside the drawing (the side panel, the toolbar) no menu opens:
        // the screens' own is about one picked on another tab
        for (const el of [document.getElementById('fp-view'), bar]) {
            if (el) el.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); if (typeof this.hideContextMenu === 'function') this.hideContextMenu(); });
        }
        host.addEventListener('wheel', (e) => {
            e.preventDefault();
            // owner, 2026-12-20: trackpad zoom and pan as design tools
            // have them - two fingers move the plan with them, a pinch
            // zooms in proportion.
            // A pinch (ctrl) or Cmd+scroll zooms in proportion to the
            // gesture; any other scroll pans.
            const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
            const dx = e.deltaX * unit, dy = e.deltaY * unit;
            if (e.ctrlKey || e.metaKey) {
                const f = Math.exp(-Math.max(-60, Math.min(60, dy)) * 0.01);
                this._fpPanning(false);
                this._fpZoomBy(f, e.clientX, e.clientY);
            } else {
                st.panX -= dx; st.panY -= dy;
                this._fpPanning(true, 200);
                this._fpApplyView();
            }
        }, { passive: false });
        host.addEventListener('pointerdown', (e) => {
            this._fpCloseUnpatchMenu();
            if (e.button === 2) st.rcDown = { x: e.clientX, y: e.clientY };
            this._fpPointerDown(e);
            const k = st.drag && st.drag.kind;
            if (k === 'pan' || k === 'zone' || k === 'move') host.classList.add('fp-grabbing');
            if (k === 'pan') this._fpPanning(true);
        });
        window.addEventListener('pointerup', () => { host.classList.remove('fp-grabbing'); this._fpPanning(false); }, true);
        host.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            // the app's own right-click menu (Pixel Map's) has nothing to do
            // with this tab (owner, 2026-12-20)
            e.stopPropagation();
            if (typeof this.hideContextMenu === 'function') this.hideContextMenu();
            const rc = st.rcDown;
            // a right-button drag pans; only a plain click opens the menu
            if (rc && Math.abs(e.clientX - rc.x) + Math.abs(e.clientY - rc.y) <= 4) this._fpOpenUnpatchMenu(e);
        });
        document.addEventListener('keyup', (e) => { if (e.key === ' ') { st.space = false; const cv = document.getElementById('fp-canvas'); if (cv) cv.classList.remove('fp-space'); } });
        window.addEventListener('pointermove', (e) => this._fpPointerMove(e));
        window.addEventListener('pointerup', (e) => this._fpPointerUp(e));
        host.addEventListener('dblclick', (e) => {
            const hit = e.target.closest('[data-fp-kind="cable"]');
            if (!hit) return;
            // a double click puts the fiber's fields in the side panel and
            // its name ready to type (no window, owner 2026-12-20)
            st.selected = { kind: 'cable', id: hit.getAttribute('data-fp-id') };
            this._fpRender();
            const f = document.querySelector('#fp-inspector [data-fp-cfield="name"]');
            if (f) { f.focus(); f.select(); }
        });
        bar.addEventListener('click', (e) => {
            const b = e.target.closest('[data-fp-tool]');
            if (b) this._fpTool(b.getAttribute('data-fp-tool'), b);
        });
        const chips = document.getElementById('fp-chips');
        if (chips) chips.addEventListener('click', (e) => {
            const b = e.target.closest('[data-fp-chip]');
            if (!b) return;
            const k = b.getAttribute('data-fp-chip');
            if (k === 'live') st.live = !st.live;
            else if (k === 'fit') { this._fpFit(); return; }
            else if (k === 'in') { this._fpZoomBy(1.15); return; }
            else if (k === 'out') { this._fpZoomBy(1 / 1.15); return; }
            else st.show[k] = !st.show[k];
            this._fpRender();
        });
        document.getElementById('fp-inspector').addEventListener('click', (e) => {
            const b = e.target.closest('[data-fp-act]');
            if (b) this._fpInspectorAction(b.getAttribute('data-fp-act'), b);
        });
        document.addEventListener('keydown', (e) => {
            if (!st.active || document.getElementById('fp-modal-host').childElementCount) {
                if (st.active && e.key === 'Escape') this._fpCloseModal();
                return;
            }
            const t = e.target;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
            if (e.key === 'Escape') { st.selected = null; st.multi.clear(); st.picks.clear(); this._fpRender(); }
            if (e.key === ' ') { st.space = true; e.preventDefault(); const cv = document.getElementById('fp-canvas'); if (cv) cv.classList.add('fp-space'); }
            if (e.key === 'f' || e.key === 'F') this._fpFit();
            if (e.key === 'Delete' || e.key === 'Backspace') {
                const ids = [...st.multi].filter(k => k.startsWith('cab:')).map(k => k.slice(4));
                if (st.selected && st.selected.kind === 'cable' && !ids.includes(st.selected.id)) ids.push(st.selected.id);
                if (ids.length) { e.preventDefault(); this._fpDeleteCables(ids); }
                else if (st.selected && st.selected.kind === 'link' && this._fpCatOn(st.selected.id)) { e.preventDefault(); this._fpDeleteCat(st.selected.id); }
                else if (st.selected && st.selected.kind === 'end') { e.preventDefault(); const o = st.selected.id; st.selected = null; this._fpClearEnd(o); }
                else if (st.selected && st.selected.kind === 'barrel' && this._fpOpenBarrels().some(b => b.id === st.selected.id)) {
                    e.preventDefault(); const id = st.selected.id; st.selected = null;
                    this._fpGesture(null, () => this._fpSaveBarrels(this.fiberPlanBarrels(), 'Remove Barrel', this._fpOpenBarrels().filter(b => b.id !== id)));
                }
            }
        });
    }

    _fpPointerDown(e) {
        const st = this._fpState();
        if (e.target.closest('#fp-align')) return;
        // pan: the middle or right button, or Space held (a plain drag on
        // the canvas draws a box to pick units)
        if (e.button === 1 || e.button === 2 || (e.button === 0 && st.space)) {
            e.preventDefault();
            st.drag = { kind: 'pan', x: e.clientX, y: e.clientY, panX: st.panX, panY: st.panY, moved: true };
            return;
        }
        if (e.button !== 0) return;
        // a device's arrow: show or hide the ports nothing is on
        const more = e.target.closest('[data-fp-more]');
        if (more) {
            e.preventDefault();
            const key = more.getAttribute('data-fp-more');
            if (st.expanded.has(key)) { st.expanded.delete(key); st.kept.delete(key); } else st.expanded.add(key);
            st.opened.delete(key);
            this._fpRender();
            return;
        }
        const addBar = e.target.closest('[data-fp-barrel-add]');
        if (addBar) { e.preventDefault(); this._fpOpenAddBarrel(null, addBar.getAttribute('data-fp-beach') || null); return; }
        const grab = e.target.closest('[data-fp-zone-move]');
        if (grab) {
            e.preventDefault();
            const id = grab.getAttribute('data-fp-zone-move');
            const key = `zone:${id}`;
            if (e.shiftKey) { this._fpTogglePick(key); return; }
            const keys = st.multi.has(key) ? [...st.multi] : [key];
            st.drag = { kind: 'zone', id, keys, x: e.clientX, y: e.clientY, el: grab.parentElement };
            return;
        }
        const xp = e.target.closest('[data-fp-xpoint]');
        if (xp) { e.preventDefault(); this._fpOpenCrossPoint(xp.getAttribute('data-fp-xpoint')); return; }
        const del = e.target.closest('[data-fp-del-loc]');
        if (del) {
            e.preventDefault();
            this._fpDeleteLocation(del.getAttribute('data-fp-del-loc'));
            return;
        }
        const dot = e.target.closest('[data-fp-dot]');
        if (dot) {
            e.preventDefault();
            const id = dot.getAttribute('data-fp-dot');
            const d = st.layout.dots.get(id) || (st.layout.cdots && st.layout.cdots.get(id));
            if (!d) return;
            // Shift-click picks ports, or a fiber's strands, to drag
            // together (owner, 2026-12-20: "patch a pair in one drag")
            if (e.shiftKey) {
                const cab = id.startsWith('cab:');
                for (const k of [...st.picks]) if (k.startsWith('cab:') !== cab) st.picks.delete(k);
                if (st.picks.has(id)) st.picks.delete(id); else st.picks.add(id);
                this._fpRender();
                return;
            }
            const group = st.picks.has(id) && st.picks.size > 1 ? [...st.picks] : null;
            if (!group && st.picks.size) { st.picks.clear(); dot.classList.remove('fp-port-pick'); }
            st.drag = { kind: 'link', from: id, group, start: { x: d.x, y: d.y }, px: e.clientX, py: e.clientY, partner: group ? null : this._fpPartner(id), snap: false, width: this._fpDragWidth(id) };
            this._fpShowDragHints(id);
            return;
        }
        if (e.target.closest('[data-fp-kind="add-location"]')) {
            e.preventDefault();
            this._fpAddLocation();
            return;
        }
        const hit = e.target.closest('[data-fp-kind]') || e.target.closest('[data-fp-link]');
        if (hit) {
            const kind = hit.getAttribute('data-fp-kind') || 'link';
            const id = hit.getAttribute('data-fp-id') || hit.getAttribute('data-fp-link');
            // a processor, a box or a barrel can be carried to a location;
            // let go where it was and it is a click
            if (kind === 'proc' || kind === 'box' || kind === 'barrel' || kind === 'cable' || kind === 'screen') {
                e.preventDefault();
                const key = this._fpUnitKey(kind, id);
                if (e.shiftKey) { this._fpTogglePick(key); return; }
                const keys = st.multi.has(key) ? [...st.multi] : [key];
                st.drag = { kind: 'move', what: kind, id, key, keys, x: e.clientX, y: e.clientY, moved: false,
                    label: keys.length > 1 ? _t('{n} units', { n: keys.length }) : hit.textContent.trim().slice(0, 40) };
                return;
            }
            this._fpSelect(kind, id);
            return;
        }
        // empty canvas: a box to pick units with
        const p = this._fpStagePoint(e);
        st.drag = { kind: 'marquee', x: e.clientX, y: e.clientY, sx: p.x, sy: p.y, add: e.shiftKey, moved: false };
    }

    _fpTogglePick(key) {
        const st = this._fpState();
        if (st.multi.has(key)) st.multi.delete(key); else st.multi.add(key);
        this._fpRender();
    }

    // One leg of a run, from the wire clicked: `leg` 'out' (an output onto
    // a fiber), 'up' (a fiber into a barrel), 'down' (a barrel onto the next
    // fiber) or 'box' (a fiber onto a box), the fiber it is a leg of and
    // its strands there - both of a duplex pair, a strand on its own alone.
    _fpLegTarget(el) {
        const leg = el.getAttribute('data-fp-leg'), cable = this.getFiberCable(el.getAttribute('data-fp-cab'));
        const s = Number(el.getAttribute('data-fp-s'));
        if (!cable || !s) return null;
        const strands = [...(this._fpTraceRun(cable.id, [s]).at.get(cable.id) || [s])].sort((a, b) => a - b);
        const name = cable.name || _t('the fiber');
        const bar = this._fpAllBarrels().find(b => b.id === el.getAttribute('data-fp-bar'));
        const place = bar ? this._fpBeachName(bar.beachId) || _t('the barrel') : '';
        const link = el.getAttribute('data-fp-link');
        let ends = name;
        if (leg === 'out') {
            const d = this._fpState().layout.dots.get(el.getAttribute('data-fp-out'));
            ends = `${d && d.proc ? `${d.proc.name} ${d.out.short || d.out.title}` : _t('Output')} → ${name}`;
        } else if (leg === 'up') ends = `${name} → ${place}`;
        else if (leg === 'down') ends = `${place} → ${name}`;
        else if (link) {
            const [boxId, key] = link.split(':');
            const b = this._fpState().model.byBox.get(boxId);
            const inp = b && b.inputs.find(i => i.key === key);
            if (b) ends = `${name} → ${b.title}${inp ? ` ${inp.title}` : ''}`;
        }
        const target = { kind: 'leg', leg, cable: cable.id, strands, label: `${ends} · ${strands.map(n => this._fpStrandShort(n, cable)).join(' + ')}` };
        if (leg === 'out') target.out = el.getAttribute('data-fp-out');
        if (leg === 'box' && link) [target.boxId, target.key] = link.split(':');
        return target;
    }

    // Right-click on a patched thing: Unpatch, the entire run or just this
    // jump. The target is a leg of a run (its wire,
    // _fpLegTarget), a box's fiber link (its input dot), an output patched
    // to a fiber, or a barrel.
    _fpUnpatchTarget(el) {
        const st = this._fpState();
        const m = st.model;
        const legEl = el.closest('[data-fp-leg]');
        if (legEl) { const leg = this._fpLegTarget(legEl); if (leg) return leg; }
        const linkEl = el.closest('[data-fp-link]');
        const dotEl = el.closest('[data-fp-dot]');
        const barEl = el.closest('[data-fp-kind="barrel"]');
        let linkId = linkEl ? linkEl.getAttribute('data-fp-link') : null;
        // one strand dot of a fiber: just that strand's connections
        if (dotEl && st.layout.cdots) {
            const cd = st.layout.cdots.get(dotEl.getAttribute('data-fp-dot'));
            if (cd && cd.cable) {
                const n = cd.slot + 1;
                if (this._fpIsSnake(cd.cable)) return { kind: 'strand', cat: true, cable: cd.cable.id, strands: [n], label: `${cd.cable.name || _t('Cat snake')} · ${this._fpStrandShort(n, cd.cable)}` };
                return { kind: 'strand', cable: cd.cable.id, strands: [n], label: `${cd.cable.name || _t('Fiber')} · ${_t('strand {n}', { n: this._fpStrandShort(n, cd.cable) })}` };
            }
        }
        if (!linkId && dotEl) {
            const d = st.layout.dots.get(dotEl.getAttribute('data-fp-dot'));
            if (d && d.input && !dotEl.getAttribute('data-fp-dot').startsWith('barr:')) linkId = dotEl.getAttribute('data-fp-dot');
            else if (d && d.out) {
                const e = this.fiberPlanEnds().find(x => x.out === dotEl.getAttribute('data-fp-dot'));
                const on = !e && d.out.boxId && m.byBox.get(d.out.boxId);
                const inp = on && on.inputs.find(i => i.key === d.out.linkKey);
                if (inp && this._fpLinkCat(inp)) linkId = `${on.id}:${inp.key}`;
                if (e && this._fpOutCat(d.out)) return this._fpCatTarget(this._fpPartner(e.out), e);
                if (e) return { kind: 'end', out: e.out, cable: e.cable, strands: e.strands.map(Number), label: _t('Output on a fiber') };
            }
        }
        if (linkId) {
            const [boxId, key] = linkId.split(':');
            const b = m.byBox.get(boxId);
            const inp = b && b.inputs.find(i => i.key === key);
            if (inp && this._fpLinkCat(inp)) return this._fpCatTarget(linkId, null);
            if (inp && inp.cable && inp.link && Array.isArray(inp.link.strands) && inp.link.strands.length) {
                return { kind: 'link', boxId, key, cable: inp.cable.id, strands: inp.link.strands.map(Number), label: `${b.title} · ${key}` };
            }
            return null;
        }
        const cabEl = el.closest('[data-fp-kind="cable"]');
        if (cabEl && !barEl) {
            const c = this.getFiberCable(cabEl.getAttribute('data-fp-id'));
            if (c) return { kind: 'cable', cat: this._fpIsSnake(c), cable: c.id, strands: this._fpPositions(c), label: c.name || _t('Fiber') };
        }
        if (barEl) {
            const bar = this._fpAllBarrels().find(x => x.id === barEl.getAttribute('data-fp-id'));
            if (bar) return { kind: 'barrel', bar: bar.id, cable: bar.from, strands: this._fpBarrelMap(bar), label: bar.name || _t('Barrel') };
        }
        return null;
    }

    // Everything the strands run through, both ways: box links, outputs
    // patched on, and each barrel's strands.
    _fpTraceRun(cableId, strands) {
        const m = this._fpState().model;
        const bars = this._fpAllBarrels(), ends = this.fiberPlanEnds();
        const seen = new Set(), q = [];
        // (`at`: the run's strands on each fiber)
        const out = { links: new Map(), ends: new Set(), bars: new Map(), cables: new Set(), at: new Map() };
        const push = (c, s) => { const k = `${c}#${s}`; if (!seen.has(k)) { seen.add(k); q.push([c, s]); } };
        strands.forEach(s => push(cableId, Number(s)));
        const note = (bar, home) => { if (!out.bars.has(bar.id)) out.bars.set(bar.id, new Set()); out.bars.get(bar.id).add(Number(home)); };
        while (q.length) {
            const [c, s] = q.shift();
            out.cables.add(c);
            if (!out.at.has(c)) out.at.set(c, new Set());
            out.at.get(c).add(s);
            for (const e of ends) if (e.cable === c && e.strands.map(Number).includes(s)) { out.ends.add(e.out); e.strands.forEach(x => push(c, Number(x))); }
            for (const b of m.boxes) for (const i of b.inputs) {
                const st = ((i.link && i.link.strands) || []).map(Number);
                if (i.cable && i.cable.id === c && st.includes(s)) { out.links.set(`${b.id}:${i.key}`, { boxId: b.id, key: i.key }); st.forEach(x => push(c, x)); }
            }
            for (const bar of bars) {
                if (bar.from !== c && bar.to !== c) continue;
                const map = this._fpBarrelMap(bar), lands = this._fpBarrelLands(bar);
                if (bar.from === c && map.includes(s)) { note(bar, s); if (bar.to) push(bar.to, lands[map.indexOf(s)]); }
                const up = bar.to === c ? map[lands.indexOf(s)] : null;
                if (up != null) { note(bar, up); push(bar.from, up); }
            }
        }
        return out;
    }

    // Take pieces off in ONE undo step: the box links first (no step of
    // their own), then the outputs and barrels in one save.
    _fpUnpatch(target, mode) {
        const act = mode === 'run' ? 'Unpatch Run' : mode === 'fiber' ? 'Unpatch Fiber' : mode === 'strand' ? 'Unpatch Strand' : 'Unpatch Jump';
        return this._fpGesture(act, () => this._fpUnpatchNow(target, mode));
    }

    async _fpUnpatchNow(target, mode) {
        const st = this._fpState();
        let links = [], dropEnds = new Set();
        const dropStrands = new Map();       // barrel id -> home strands taken off
        const reopen = new Set();            // barrel ids that stay, open
        const reopenRows = new Map();        // barrel id -> home strands cut from the next fiber, still at the barrel
        const lift = [];                     // outputs taken off a run that still reaches its box
        if (mode === 'strand') {
            // one strand of one fiber: what is patched on it comes off (a
            // link or output that holds it goes whole - a half pair is no
            // link); the fiber and its other strands stay
            const id = target.cable, S = new Set(target.strands.map(Number));
            for (const b of st.model.boxes) for (const i of b.inputs) {
                if (i.cable && i.cable.id === id && ((i.link && i.link.strands) || []).some(s => S.has(Number(s)))) links.push({ boxId: b.id, key: i.key });
            }
            for (const e of this.fiberPlanEnds()) if (e.cable === id && e.strands.some(s => S.has(Number(s)))) dropEnds.add(e.out);
            for (const bar of this._fpAllBarrels()) {
                if (bar.from !== id) continue;
                const hit = this._fpBarrelMap(bar).filter(s => S.has(Number(s)));
                if (hit.length) dropStrands.set(bar.id, new Set(hit));
            }
        } else if (mode === 'fiber') {
            // this one fiber only: every link, output and barrel on it comes
            // off; the fiber stays, and a barrel that fed it stays open
            const id = target.cable;
            for (const b of st.model.boxes) for (const i of b.inputs) if (i.cable && i.cable.id === id) links.push({ boxId: b.id, key: i.key });
            for (const e of this.fiberPlanEnds()) if (e.cable === id) dropEnds.add(e.out);
            for (const bar of this._fpAllBarrels()) {
                if (bar.from === id) dropStrands.set(bar.id, new Set(this._fpBarrelMap(bar)));
                else if (bar.to === id) reopen.add(bar.id);
            }
        } else if (mode === 'run') {
            const r = this._fpTraceRun(target.cable, target.strands);
            links = [...r.links.values()]; dropEnds = r.ends;
            for (const [id, set] of r.bars) dropStrands.set(id, set);
        } else if (target.kind === 'leg') {
            // just the leg clicked: both its ends come apart, and every
            // other leg of the run stays as it is
            const id = target.cable, S = new Set(target.strands.map(Number));
            const add = (map, bar, strands) => { if (strands.length) map.set(bar.id, new Set([...(map.get(bar.id) || []), ...strands.map(Number)])); };
            if (target.leg === 'out') {
                for (const e of this.fiberPlanEnds()) if (e.cable === id && e.strands.some(x => S.has(Number(x)))) dropEnds.add(e.out);
                for (const r of this._fpRunOutputs()) {
                    if (r.cable === id && r.strands.some(x => S.has(x))) { lift.push({ out: r.out, cable: r.cable, strands: r.strands }); dropEnds.add(r.out); }
                }
            } else if (target.leg === 'box') links = [{ boxId: target.boxId, key: target.key }];
            else for (const bar of this._fpAllBarrels()) {
                if (target.leg === 'up' && bar.from === id) add(dropStrands, bar, this._fpBarrelMap(bar).filter(x => S.has(Number(x))));
                if (target.leg === 'down' && bar.to === id) {
                    const lands = this._fpBarrelLands(bar).map(Number), map = this._fpBarrelMap(bar);
                    add(reopenRows, bar, map.filter((_, i) => S.has(lands[i])));
                }
            }
        } else if (target.kind === 'link') links = [{ boxId: target.boxId, key: target.key }];
        else if (target.kind === 'end') dropEnds.add(target.out);
        else if (target.kind === 'barrel') {
            const bar = this._fpAllBarrels().find(x => x.id === target.bar);
            if (bar && bar.to) reopen.add(bar.id); else if (bar) dropStrands.set(bar.id, new Set(this._fpBarrelMap(bar)));
        }
        // a box that feeds a locked screen keeps its fiber: refused whole,
        // before anything is sent
        const touched = [...links.map(l => l.boxId), ...[...dropEnds].flatMap(o => this._fpBoxesOfOut(o))];
        for (const bar of this._fpAllBarrels()) {
            if (!dropStrands.has(bar.id) && !reopen.has(bar.id) && !reopenRows.has(bar.id)) continue;
            const map = this._fpBarrelMap(bar);
            touched.push(...this._fpBoxesOfRun(bar.from, map));
            if (bar.to) touched.push(...this._fpBoxesOfRun(bar.to, this._fpBarrelLands(bar)));
        }
        if (this._fpRefuseLocked(touched)) return;
        sendClientLog('fiber_plan_unpatch', { mode, kind: target.kind, links: links.length, ends: dropEnds.size, barrels: dropStrands.size + reopen.size + reopenRows.size, leg: target.leg || null }, { area: 'fiber' });
        for (const l of links) {
            const b = st.model.byBox.get(l.boxId);
            const inp = b && b.inputs.find(i => i.key === l.key);
            if (!b) continue;
            await this._processorRequest(`${this._fiberBoxUrl(b.box)}/fiber-links/${l.key}`, 'PUT', { cable: null });
        }
        const bars = this._fpCutBarrels(dropStrands, reopenRows, reopen);
        const off = [...this._fpLifted().filter(l => !dropEnds.has(l.out)), ...lift];
        const stay = this.fiberPlanEnds().filter(e => !dropEnds.has(e.out));
        const before = new Map(this._fpRunOutputs().filter(r => !off.some(l => l.out === r.out) && !stay.some(e => e.out === r.out)).map(r => [r.out, r]));
        const was = this.project && this.project.fiberPlan;
        if (this.project) this.project.fiberPlan = { ...(this.project.fiberPlan || {}), barrels: bars };
        const cut = this._fpCutOutputs(before, (r, b) => dropEnds.has(r.out) || (mode === 'fiber' && b.cable === target.cable));
        const ends = this._fpEndsBody([...stay, ...cut.stay], [...off, ...cut.off]);
        if (this.project) this.project.fiberPlan = { ...this.project.fiberPlan, ends };
        try {
            const d = await fetch('/api/project/fiber-plan', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ barrels: bars, ends }) }).then(r => r.json());
            // a refusal still leaves the links cleared above in this one step
            if (d && d.error) { if (this.project) this.project.fiberPlan = was; this._toast(_tError(d), true, 6000); this._fpRender(); return; }
            if (d && d.fiberPlan && this.project) this.project.fiberPlan = d.fiberPlan;
        } catch (err) { sendClientLog('fiber_plan_unpatch_failed', { error: String(err) }); }
        st.selected = null; st.multi.clear();
        this._fpRender();
        this._toastUnpatched(target, mode);
    }

    // A run cut from its first fiber still reaches its box from the next
    // one, and must not read as its output's there: the output stays on the
    // fiber it was on, or is off where that end came off too (`isOff`).
    // `before`: out -> what _fpRunOutputs said of it before the cut.
    _fpCutOutputs(before, isOff) {
        const stay = [], off = [];
        for (const r of this._fpRunOutputs()) {
            const b = before.get(r.out);
            if (b && b.cable !== r.cable) { if (isOff(r, b)) off.push(r); else stay.push(b); }
        }
        return { stay, off };
    }

    _toastUnpatched(target, mode) {
        this._toast(target.cat ? _t('Unpatched {name}. Undo brings it back.', { name: target.label }) : mode === 'run' ? _t('Unpatched the entire run. Undo brings it back.') : mode === 'fiber' ? _t('Unpatched that fiber. Undo brings it back.')
            : mode === 'strand' ? _t('Unpatched that strand. Undo brings it back.') : _t('Unpatched that jump. Undo brings it back.'), false, 3500);
    }

    // The barrels as they are after rows are taken off: `drop` (barrel id ->
    // home strands) are cut out whole; `rows` (barrel id -> home strands)
    // are cut from the next fiber and stay at the barrel, open; `all` (ids)
    // reopen whole. A closed barrel keeps the rows left, in runs that stay
    // together.
    _fpCutBarrels(drop, rows = new Map(), all = new Set()) {
        const bars = [];
        const raw = (this.project && this.project.fiberPlan && this.project.fiberPlan.barrels) || [];
        const ids = new Set(raw.map(b => b && b.id));
        let nid = raw.length + 1;
        const freshId = () => { while (ids.has(`bar${nid}`)) nid++; ids.add(`bar${nid}`); return `bar${nid}`; };
        const dropStrands = drop, reopenRows = rows, reopen = all;
        for (const bar of this._fpAllBarrels()) {
            if (reopen.has(bar.id)) { const o = { ...bar, to: null, fromStrands: this._fpBarrelMap(bar) }; delete o.toStart; bars.push(o); continue; }
            const gone = dropStrands.get(bar.id), part = reopenRows.get(bar.id);
            if (!gone && !part) { bars.push({ ...bar }); continue; }
            const map = this._fpBarrelMap(bar), lands = this._fpBarrelLands(bar);
            if (!bar.to) { const keep = map.filter(s => !(gone && gone.has(s))); if (keep.length) bars.push({ ...bar, fromStrands: keep }); continue; }
            // a closed barrel keeps the rows left, in runs that stay together;
            // the rows cut from the next fiber stay at the barrel, open
            let run = null;
            const opened = [];
            const flush = () => { if (run) { const o = { ...bar, id: bars.some(x => x.id === bar.id) ? freshId() : bar.id, fromStrands: run.fs }; if (run.start > 1) o.toStart = run.start; else delete o.toStart; bars.push(o); run = null; } };
            map.forEach((s, i) => {
                if (gone && gone.has(s)) { flush(); return; }
                if (part && part.has(s)) { flush(); opened.push(s); return; }
                if (run) run.fs.push(s); else run = { start: lands[i], fs: [s] };
            });
            flush();
            if (opened.length) { const o = { ...bar, id: bars.some(x => x.id === bar.id) ? freshId() : bar.id, to: null, fromStrands: opened }; delete o.toStart; bars.push(o); }
        }
        return bars;
    }

    _fpOpenUnpatchMenu(e) {
        this._fpCloseUnpatchMenu();
        const target = this._fpUnpatchTarget(e.target);
        const change = this._fpChangeRows(e.target);
        // a screen's drawing: its Pixel Map as a picture too (app-screen-png.js)
        const scrEl = e.target.closest('[data-fp-kind="screen"]');
        const screen = scrEl && ((this.project && this.project.layers) || []).find(l => String(l.id) === scrEl.getAttribute('data-fp-id'));
        if (!target && !change.length && !screen) return;
        const view = document.getElementById('fp-view');
        const r = view.getBoundingClientRect();
        const m = document.createElement('div');
        m.id = 'fp-ctx';
        const items = [];
        if (target && target.cat) items.push(...this._fpCatMenu(target));
        else if (target) {
            const run = this._fpTraceRun(target.cable, target.strands);
            const nameOf = (id) => (this.getFiberCable(id) || {}).name || id;
            if (target.kind === 'strand') {
                items.push(['strand', _t('Unpatch this strand')], ['run', _t('Unpatch entire run')]);
            } else if (target.kind !== 'cable') {
                items.push(['run', _t('Unpatch entire run')], ['jump', _t('Just this jump')]);
                const bar = target.kind === 'barrel' ? this._fpAllBarrels().find(x => x.id === target.bar) : null;
                if (bar) {
                    items.push(['del:' + bar.from, _t('Delete {name} (before the barrel)', { name: nameOf(bar.from) })]);
                    if (bar.to) items.push(['del:' + bar.to, _t('Delete {name} (after the barrel)', { name: nameOf(bar.to) })]);
                } else items.push(['del:' + target.cable, _t('Delete {name} (this jump)', { name: nameOf(target.cable) })]);
            } else {
                items.push(this._fpLabelsItem(target.cable), ['phone', _t('Patch on a phone')], this._fpDuplicateItem(target.cable), ['fiber', _t('Unpatch fiber')], ['run', _t('Unpatch entire run')], ['del:' + target.cable, _t('Delete {name}', { name: nameOf(target.cable) })]);
            }
            if (target.kind !== 'strand' && run.cables.size > 1) items.push(['delrun', _t('Delete every fiber in this run ({n})', { n: run.cables.size })]);
            target.runCables = [...run.cables];
        }
        if (screen) items.push(['screen-png', _t('Export PNG of this screen'), this.screenPngTitle(screen)]);
        // Change fiber: a row for the port and one for its card, its
        // processor or its box, each with the fibers to pick from
        const rows = change.map((c, i) => `<div class="menu-option menu-has-submenu" data-fp-change="${i}" tabindex="0"><span class="menu-label-text">${esc(c.label)}</span><div class="menu-submenu">`
            + this._fpChangeChoices(c.ts).map(x => `<div class="menu-option${x.why ? ' menu-disabled' : ''}" data-fp-to="${esc(x.id)}"${x.why ? ` title="${esc(x.why)}" aria-disabled="true"` : ''}>${esc(x.text)}</div>`).join('')
            + `<div class="menu-divider"></div><div class="menu-option" data-fp-to="new">${_h('New fiber...')}</div>${this._fpCatChangeNew(c.ts)}</div></div>`).join('')
            + this._fpTypeMenuRow(target);
        m.innerHTML = `<div class="fp-ctx-h">${esc(target ? target.label : change.length ? change[0].title : screen.name)}</div>` + rows + (rows && items.length ? '<div class="menu-divider"></div>' : '')
            + items.map(([k, l, tip]) => `<button type="button" data-m="${esc(k)}"${tip ? ` title="${esc(tip)}"` : ''}>${esc(l)}</button>`).join('');
        m.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        m.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); });
        m.addEventListener('click', (ev) => {
            const type = ev.target.closest('[data-fp-type]');
            if (type) {
                this._fpCloseUnpatchMenu();
                if (!type.classList.contains('menu-checked')) this._fpChangeType(target.cable, type.getAttribute('data-fp-type'));
                return;
            }
            const to = ev.target.closest('[data-fp-to]');
            if (to) {
                if (to.classList.contains('menu-disabled')) return;
                const { ts, title } = change[Number(to.closest('[data-fp-change]').getAttribute('data-fp-change'))];
                this._fpCloseUnpatchMenu();
                if (to.getAttribute('data-fp-to').startsWith('new-cat')) this._fpOpenChangeCat(ts, title, to.getAttribute('data-fp-to'));
                else if (to.getAttribute('data-fp-to') === 'new') this._fpOpenChangeNew(ts, title);
                else this._fpChangeFiber(ts, to.getAttribute('data-fp-to'), title);
                return;
            }
            // a click on the row itself holds its list open
            const row = ev.target.closest('[data-fp-change], [data-fp-typerow]');
            if (row) { m.querySelectorAll('.menu-submenu-pinned').forEach(n => { if (n !== row) n.classList.remove('menu-submenu-pinned'); }); row.classList.toggle('menu-submenu-pinned'); return; }
            const b = ev.target.closest('[data-m]');
            if (!b) return;
            this._fpCloseUnpatchMenu();
            const act = b.getAttribute('data-m');
            if (act === 'screen-png') this.exportScreenPng(screen);
            else if (act === 'phone') this._fpPatchOnPhone(target.cable);
            else if (act === 'duplicate') this._fpCopies(this._fpCopySource(target.cable), 'Duplicate Fiber');
            else if (act === 'delcat') this._fpDeleteCat(target.linkId);
            else if (act.startsWith('labels:')) { const all = this._fpPickedFibers(); this._fpSetLabels(all.includes(target.cable) ? all : [target.cable], act.slice(7)); }
            else if (act === 'delrun') this._fpDeleteCables(target.runCables);
            else if (act.startsWith('del:')) this._fpDeleteCables([act.slice(4)]);
            else this._fpUnpatch(target, act);
        });
        view.appendChild(m);
        // on the page whole, its lists too: to the left, or up, where the
        // pointer is near the edge
        const w = m.offsetWidth, h = m.offsetHeight;
        const x = Math.min(e.clientX - r.left, r.width - w - 6), y = Math.max(4, Math.min(e.clientY - r.top, r.height - h - 6));
        m.style.left = `${x}px`; m.style.top = `${y}px`;
        m.querySelectorAll('.menu-submenu').forEach(s => {
            s.style.display = 'block';
            const b = s.getBoundingClientRect();
            s.style.display = '';
            if (b.right > r.right - 6) { s.style.left = 'auto'; s.style.right = '100%'; }
            if (b.bottom > r.bottom - 6) s.style.top = `${r.bottom - 12 - b.bottom}px`;
        });
        if (!this._fpCtxEsc) {
            this._fpCtxEsc = (ev) => { if (ev.key === 'Escape') this._fpCloseUnpatchMenu(); };
            document.addEventListener('keydown', this._fpCtxEsc);
        }
    }

    // ---- change fiber -----------------------------------------------------
    //
    // Right-click a port, its wire, a processor or a box, and pick the fiber
    // it goes on (owner, 2026-12-21: "right click and change which fiber the
    // card is going to"). Everything of each link moves together, BiDi or
    // Duplex as it is, onto the picked fiber's first free strands in OPT
    // order; the strands it was on are free again. One undo step, all of it
    // or none. A run through a location changes its first fiber, processor
    // to location, and goes on from the barrel as it did.

    // The choices for what was clicked: [{ label, title, ts }], `ts` the
    // links (_fpTakes, as each is set). A copper link is not one.
    _fpChangeRows(el) {
        const st = this._fpState();
        const m = st.model;
        const mine = (o) => {
            const t = this._fpTakesOut(o.id, 'auto');
            return (t.b && !t.inp.copper) || this.fiberPlanEnds().some(e => e.out === o.id) ? t : null;
        };
        const all = (list) => list.map(mine).filter(Boolean);
        const rows = [];
        const add = (label, title, ts) => { if (ts.length) rows.push({ label, title, ts }); };
        const wide = (p, card) => {
            const ts = all(p.outputs.filter(o => !card || o.card === card));
            const name = card || p.name;
            add(_tn('Change fiber for {name}, {n} OPT', 'Change fiber for {name}, {n} OPTs', ts.length, { name }), _tn('{name}, {n} OPT', '{name}, {n} OPTs', ts.length, { name }), ts);
        };
        const port = (o, p) => {
            const t = mine(o);
            if (t) add(_t('Change fiber'), `${p.name} ${o.short || o.title}`, [t]);
            if (p.outputs.filter(x => (o.card ? x.card === o.card : true) && mine(x)).length > 1) wide(p, o.card);
        };
        const ofBox = (b) => {
            const ts = b.inputs.filter(i => !i.copper).map(i => this._fpTakes(`${b.id}:${i.key}`, null, 'auto'));
            add(_tn('Change fiber for {name}, {n} input', 'Change fiber for {name}, {n} inputs', ts.length, { name: b.title }), _tn('{name}, {n} input', '{name}, {n} inputs', ts.length, { name: b.title }), ts);
        };
        // Everything of several at once (owner, 2026-12-22: "right click and
        // change fiber to option on the groups themselves"): each link one
        // time, in the order of the outputs that feed them, so the first
        // output lands on the picked fiber's first free strands.
        const order = new Map(m.procs.flatMap(p => p.outputs).map((o, i) => [o.id, i]));
        const together = (name, boxes, procs = []) => {
            const seen = new Map();
            const take = (t) => { const k = t.linkId || t.outId; if (!seen.has(k)) seen.set(k, t); };
            for (const b of boxes) b.inputs.filter(i => !i.copper).forEach(i => take(this._fpTakes(`${b.id}:${i.key}`, null, 'auto')));
            for (const p of procs) all(p.outputs).forEach(take);
            const at = (t) => (order.has(t.outId) ? order.get(t.outId) : Infinity);
            const ts = [...seen.values()].sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
            add(_tn('Change fiber for {name}, {n} link', 'Change fiber for {name}, {n} links', ts.length, { name }), _tn('{name}, {n} link', '{name}, {n} links', ts.length, { name }), ts);
            return ts.length;
        };
        // some screens' boxes, then their whole screen group's where it has more
        const ofScreens = (name, boxes, layers) => {
            const n = together(name, boxes);
            for (const g of new Set(layers.map(l => this.getGroupOfLayer(l)).filter(Boolean))) {
                const ids = new Set(g.layer_ids || []);
                const more = m.boxes.filter(b => b.layers.some(l => ids.has(l.id)));
                if (more.reduce((a, b) => a + b.inputs.filter(i => !i.copper).length, 0) > n) together(g.name ? _t('all of {group}', { group: g.name }) : _t('all of the group'), more);
            }
        };
        const headEl = el.closest('[data-fp-group]');
        if (headEl) {
            const ids = headEl.getAttribute('data-fp-group').split(' ');
            const under = ids.map(k => m.byBox.get(k)).filter(Boolean);
            const layers = [...new Set(under.flatMap(b => b.layers))];
            // (a box of these screens that stands at a location too)
            const boxes = layers.length ? m.boxes.filter(b => ids.includes(b.id) || b.layers.some(l => layers.includes(l))) : under;
            ofScreens(headEl.textContent, boxes, layers);
            return rows;
        }
        const zoneEl = el.closest('[data-fp-zone-move]');
        if (zoneEl) {
            const at = zoneEl.getAttribute('data-fp-zone-move');
            together(zoneEl.textContent, m.boxes.filter(b => b.beachId === at), m.procs.filter(p => p.beachId === at));
            return rows;
        }
        // one of the units picked together: all of them
        const unitEl = el.closest('[data-fp-kind="proc"], [data-fp-kind="box"], [data-fp-kind="screen"]');
        const unit = unitEl && this._fpUnitKey(unitEl.getAttribute('data-fp-kind'), unitEl.getAttribute('data-fp-id'));
        if (unit && st.multi.size > 1 && st.multi.has(unit)) {
            const has = (kind, k) => st.multi.has(this._fpUnitKey(kind, k));
            const scr = new Set(m.screens.filter(s => has('screen', s.layer.id)).flatMap(s => s.boxes));
            const boxes = m.boxes.filter(b => has('box', b.id) || scr.has(b.id)), procs = m.procs.filter(p => has('proc', p.key));
            together(_tn('the {n} unit selected', 'the {n} units selected', boxes.length + procs.length), boxes, procs);
        }
        const scrEl = el.closest('[data-fp-kind="screen"]');
        if (scrEl) {
            const s = m.screens.find(x => String(x.layer.id) === scrEl.getAttribute('data-fp-id'));
            if (s) ofScreens(s.layer.name, m.boxes.filter(b => b.layers.some(l => l.id === s.layer.id)), [s.layer]);
            return rows;
        }
        const dotEl = el.closest('[data-fp-dot]');
        const id = dotEl && dotEl.getAttribute('data-fp-dot');
        const d = id && st.layout.dots.get(id);
        const linkEl = !d && el.closest('path[data-fp-link]');
        const endEl = !d && el.closest('path[data-fp-kind="end"]');
        const find = (outId) => { for (const p of m.procs) { const o = p.outputs.find(x => x.id === outId); if (o) return [o, p]; } return null; };
        if (d && d.out) port(d.out, d.proc);
        else if (endEl) { const f = find(endEl.getAttribute('data-fp-id')); if (f) port(...f); }
        else if (d || linkEl) {
            const [boxId, key] = (d ? id : linkEl.getAttribute('data-fp-link')).split(':');
            const b = m.byBox.get(boxId);
            const inp = b && b.inputs.find(i => i.key === key);
            if (!inp || inp.copper) return rows;
            if (linkEl && inp.from) port(inp.from.out, inp.from.proc);
            else {
                add(_t('Change fiber'), `${b.title} ${inp.title}`, [this._fpTakes(`${boxId}:${key}`, null, 'auto')]);
                if (b.inputs.filter(i => !i.copper).length > 1) ofBox(b);
            }
        } else {
            const dev = el.closest('.fp-proc, .fp-box');
            if (!dev) return rows;
            const key = dev.getAttribute('data-fp-id');
            if (dev.classList.contains('fp-box')) { if (m.byBox.get(key)) ofBox(m.byBox.get(key)); return rows; }
            const p = m.procs.find(q => q.key === key);
            if (!p) return rows;
            const cards = [...new Set(p.outputs.map(o => o.card).filter(Boolean))];
            if (cards.length) cards.forEach(c => wide(p, c)); else wide(p, null);
        }
        return rows;
    }

    // Where a link's fiber starts: { cable, strands, via } - the leg from the
    // processor. `via` where it goes on through a barrel from there.
    _fpFirstLeg(t) {
        const end = this.fiberPlanEnds().find(e => e.out === t.outId) || null;
        const link = t.inp && t.inp.cable ? { cable: t.inp.cable.id, strands: (t.inp.link.strands || []).map(Number) } : null;
        const legs = link ? fiberLinkLegs(link, this.fiberLegIndex()) : [];
        const leg = legs.length ? { cable: legs[0].cable, strands: legs[0].strands.map(Number) } : end ? { cable: end.cable, strands: end.strands.map(Number) } : null;
        if (!leg) return null;
        const via = this._fpAllBarrels().some(b => b.from === leg.cable && this._fpBarrelMap(b).some(s => leg.strands.includes(s)));
        return { ...leg, via, end, link };
    }

    // What moving links `ts` onto a fiber takes: { moves, need, free, jobs,
    // why } - `why` the plain reason it cannot be done, '' where it can.
    _fpPlanChange(ts, cable) {
        ts = ts.map(t => this._fpFor(t, cable));
        const moves = ts.map(t => ({ t, leg: this._fpFirstLeg(t) })).filter(m => !m.leg || m.leg.cable !== cable.id);
        const wide = (m) => (m.leg && m.leg.via ? m.leg.strands.length : m.t.width);
        const need = moves.reduce((a, m) => a + wide(m), 0);
        const out = { moves, need, free: this._fpFreeCount(cable, moves.map(m => m.t), true), jobs: [], why: '' };
        if (!moves.length) return { ...out, why: 'on it now' };
        if (this._fpCatWhy(moves.map(m => m.t), cable)) return { ...out, why: 'fiber only' };
        if (this._fpIsSnake(cable) && moves.some(m => m.leg && m.leg.via)) return { ...out, why: 'this run goes through a barrel' };
        for (const { t, leg } of moves) {
            if (t.b && this.fiberLinkModeRefusal(t.b.box, cable)) return { ...out, why: 'the other fiber mode' };
            if (leg && leg.via && this._fpTraceRun(leg.cable, leg.strands).cables.has(cable.id)) return { ...out, why: 'further along this run' };
        }
        const busy = this._fpBusy(cable, moves.map(m => m.t), true);
        for (const m of moves) {
            const strands = this._fpStrandsFor(cable, wide(m), busy);
            if (!strands) return { ...out, why: out.free ? `needs ${need}` : 'full' };
            strands.forEach(s => busy.add(s));
            out.jobs.push({ ...m, strands });
        }
        return out;
    }

    // The fibers a Change fiber list offers: [{ id, text, why }].
    _fpChangeChoices(ts) {
        // (the show's Cat snakes where every box of it takes Cat)
        const cat = this._fpAllTakeCat(ts);
        return this.getFiberCables().filter(c => cat || !this._fpIsSnake(c)).map(c => {
            const p = this._fpPlanChange(ts, c);
            const name = c.name || this.fiberCableShortKind(c);
            const n = p.free, few = p.why.startsWith('needs');
            const say = !p.why ? _t('{n} free', { n }) : few ? _t('{n} free, needs {need}', { n, need: p.need })
                : p.why === 'full' ? _t('full') : p.why === 'on it now' ? _t('on it now') : _t(CHANGE_WHY[p.why], { n });
            const why = !p.why ? '' : p.why === 'on it now' ? _t('Already on {fiber}.', { fiber: name }) : p.why === 'full' ? this._fpFullText(c, name)
                : p.why === 'this run goes through a barrel' ? _t('{name} is a Cat snake, and a barrel joins fiber.', { name })
                : few ? (this._fpIsSnake(c) ? _tn('{name} has {n} free channel and this needs {need}.', '{name} has {n} free channels and this needs {need}.', n, { name, need: p.need })
                    : _tn('{name} has {n} free strand and this needs {need}.', '{name} has {n} free strands and this needs {need}.', n, { name, need: p.need }))
                    : p.why === 'the other fiber mode' ? this._fpModeWhy(p.moves, c) : _t('{name} is a fiber further along this run.', { name });
            return { id: c.id, text: `${name} · ${say}`, why };
        });
    }

    _fpModeWhy(moves, cable) {
        const m = moves.find(x => x.t.b && this.fiberLinkModeRefusal(x.t.b.box, cable));
        return m ? this.fiberLinkModeRefusal(m.t.b.box, cable) : '';
    }

    _fpChangeFiber(ts, cableId, title) {
        return this._fpGesture('Change Fiber', () => this._fpChangeFiberNow(ts, cableId, title));
    }

    async _fpChangeFiberNow(ts, cableId, title) {
        const cable = this.getFiberCable(cableId);
        if (!cable) return false;
        const boxes = ts.flatMap(t => { const l = this._fpFirstLeg(t); return [...(t.b ? [t.b.id] : []), ...(l ? this._fpBoxesOfRun(l.cable, l.strands) : [])]; });
        if (this._fpRefuseLocked(boxes)) return false;
        const plan = this._fpPlanChange(ts, cable);
        if (plan.why) {
            const x = this._fpChangeChoices(ts).find(c => c.id === cableId);
            this._toast(x ? x.why : plan.why, true, 6000);
            return false;
        }
        sendClientLog('fiber_plan_change_fiber', { cable: cableId, links: plan.jobs.map(j => [j.t.linkId || j.t.outId, j.leg ? j.leg.cable : null, j.strands, !!(j.leg && j.leg.via)]) }, { area: 'fiber' });
        // through a location: the barrels' strands and the outputs' ends, in
        // one request
        const via = plan.jobs.filter(j => j.leg && j.leg.via);
        if (via.length && await this._fpMoveFirstLegs(via, cable) === false) return false;
        // (a run whose box was still bare)
        await this._fpFinish(via.map(j => j.t.outId));
        const jobs = plan.jobs.filter(j => !via.includes(j)).map(({ t, leg, strands }) => ({
            t, cable, strands, end: !!(leg && leg.end), link: !!t.b,
        }));
        if (jobs.length && !await this._fpPutLinks(jobs, 'Change Fiber')) return false;
        this._fpAct('Change Fiber');
        this._fpRender();
        const n = plan.jobs.length;
        this._toast(_t('{what} on {fiber} now.', { what: title || _tn('{n} link', '{n} links', n), fiber: cable.name || _t('that fiber') }), false, 3500);
        return true;
    }

    // The first fiber of runs through a location: the barrel rows their
    // strands are on take the new fiber's strands, and the rest of each
    // barrel stays as it is (a record split where only some of it moves).
    async _fpMoveFirstLegs(jobs, cable) {
        const to = new Map();
        for (const { leg, strands } of jobs) leg.strands.forEach((s, i) => to.set(`${leg.cable}#${s}`, strands[i]));
        const ids = this._fpBarrelIds();
        let n = ids.size + 1;
        const freshId = () => { while (ids.has(`bar${n}`)) n++; ids.add(`bar${n}`); return `bar${n}`; };
        const barrels = [];
        for (const bar of this._fpAllBarrels()) {
            const lands = this._fpBarrelLands(bar);
            const rows = this._fpBarrelMap(bar).map((s, i) => { const at = to.get(`${bar.from}#${s}`); return { from: at ? cable.id : bar.from, s: at || s, row: lands[i] }; });
            if (rows.every(x => x.from === bar.from)) { barrels.push({ ...bar }); continue; }
            const runs = [];
            for (const x of rows) {
                const last = runs[runs.length - 1];
                const same = bar.to ? last && last.from === x.from : runs.find(q => q.from === x.from);
                if (same) (bar.to ? last : same).list.push(x); else runs.push({ from: x.from, list: [x] });
            }
            runs.forEach((q, i) => {
                const o = { ...bar, id: i ? freshId() : bar.id, from: q.from, fromStrands: q.list.map(x => x.s) };
                if (bar.to && q.list[0].row > 1) o.toStart = q.list[0].row; else delete o.toStart;
                barrels.push(o);
            });
        }
        const moved = new Map(jobs.map(j => [j.t.outId, j]));
        const goes = (e) => {
            const j = moved.get(e.out);
            return { out: e.out, cable: j && e.cable === j.leg.cable ? cable.id : e.cable, strands: j && e.cable === j.leg.cable ? j.strands : e.strands.map(Number) };
        };
        // (an output taken off its run stays off it, on the new fiber)
        const ends = [...this.fiberPlanEnds().map(goes), ...this._fpLifted().map(goes).map(e => ({ ...e, out: `${FIBER_LIFTED}${e.out}` }))];
        const was = this.project.fiberPlan;
        const d = await fetch('/api/project/fiber-plan', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ barrels, ends }),
        }).then(r => r.json()).catch(err => ({ error: String(err) }));
        if (!d || d.error) { this.project.fiberPlan = was; this._toast(_tError(d, _t('The fiber was not changed.')), true, 6000); return false; }
        this.project.fiberPlan = d.fiberPlan;
        this._fpAct('Change Fiber');
        this._fpRender();
        return true;
    }

    // New fiber...: its kind, size, name and length, then the links onto it.
    _fpOpenChangeNew(ts, title) {
        const need = ts.reduce((a, t) => { const l = this._fpFirstLeg(t); return a + (l && l.via ? l.strands.length : t.width); }, 0);
        const size = FIBER_STRAND_SUGGESTIONS.find(n => n >= Math.max(need, 12)) || need;
        const boxes = ts.flatMap(t => { const l = this._fpFirstLeg(t); return [...(t.b ? [t.b.id] : []), ...(l ? this._fpBoxesOfRun(l.cable, l.strands) : [])]; });
        if (this._fpRefuseLocked(boxes)) return;
        const modal = this._fpModal(_t('New fiber'), `<p class="fp-muted">${esc(_tn('{title}: {n} strand.', '{title}: {n} strands.', need, { title }))}</p><div class="fp-new">${this._fpNewFiberForm(size)}</div>`, _t('Make fiber'), (mm) => {
            const body = this._fpReadNewFiber(mm);
            const has = body.strands || (body.kind === 'opticalcon-quad' ? 4 : 2);
            if (has < need) { this._toast(_t('{title} needs {n} strands, and that fiber has {has}.', { title, n: need, has }), true, 5000); return true; }
            return this._fpNewFiber(body, 'New Fiber Cable').then(c => (c ? this._fpChangeFiberNow(ts, c.id, title) : null));
        }, true);
        this._fpWireNewFiber(modal);
    }

    _fpCloseUnpatchMenu() { const m = document.getElementById('fp-ctx'); if (m) m.remove(); }

    // The location a unit is at now (null: none).
    _fpUnitBeach(kind, id) {
        const m = this._fpState().model;
        if (kind === 'proc') { const p = m.procs.find(q => q.key === id); return p ? p.beachId || null : null; }
        if (kind === 'box') { const b = m.byBox.get(id); return b ? b.beachId || null : null; }
        if (kind === 'barrel') { const b = this._fpAllBarrels().find(x => x.id === id); return b ? b.beachId || null : null; }
        return null;
    }

    _fpSelect(kind, id) {
        const st = this._fpState();
        st.selected = { kind, id };
        if (kind === 'link') {
            const [boxId, key] = id.split(':');
            const b = st.model.byBox.get(boxId);
            const inp = b && b.inputs.find(i => i.key === key);
            if (inp && !inp.cable && !inp.copper && inp.from) {
                this._fpOpenAddFiber(inp.from.out.id, id);
                return;
            }
        }
        this._fpRender();
    }

    // The drop target under a stage point: a location zone, the + Add
    // location tile, or the box column.
    _fpDropAt(p) {
        const L = this._fpState().layout;
        const inside = (r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
        return (L.drops || []).find(r => r.kind !== 'column' && inside(r))
            || (L.drops || []).find(r => r.kind === 'column' && inside(r)) || null;
    }

    // What of the plan is under the pointer: the fiber, dot, box, processor
    // or barrel there, whatever lies over it (a wire, a label, a window of
    // the app); else what is on top there, a wire or the plan's own ground.
    _fpUnder(e) {
        const on = document.elementsFromPoint(e.clientX, e.clientY).filter(el => el.closest('#fp-stage'));
        return on.find(el => el.closest('.fp-bubble, .fp-dev, [data-fp-dot], [data-fp-kind="barrel"], [data-fp-barrel-add]'))
            || on[0] || document.elementFromPoint(e.clientX, e.clientY);
    }

    // The way of a drag since the pointer was last read, as points close
    // enough together (4 px) that no fiber's box fits between two: a quick
    // hand, or a busy computer, steps right over one. The last is `e`.
    _fpWay(drag, e) {
        const way = [];
        let from = { clientX: drag.px, clientY: drag.py };
        for (const to of [...(e.getCoalescedEvents ? e.getCoalescedEvents() : []), e]) {
            const dx = to.clientX - from.clientX, dy = to.clientY - from.clientY;
            const n = Math.ceil(Math.hypot(dx, dy) / 4);
            for (let i = 1; i < n; i++) way.push({ clientX: from.clientX + dx * i / n, clientY: from.clientY + dy * i / n });
            if (to !== e && n) way.push({ clientX: to.clientX, clientY: to.clientY });
            from = to;
        }
        way.push(e);
        return way;
    }

    _fpPointerMove(e) {
        const st = this._fpState();
        const drag = st.drag;
        if (!drag) return;
        if (drag.kind === 'pan') {
            st.panX = drag.panX + (e.clientX - drag.x);
            st.panY = drag.panY + (e.clientY - drag.y);
            drag.moved = drag.moved || Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 3;
            this._fpApplyView();
            return;
        }
        if (drag.kind === 'zone') {
            const dx = (e.clientX - drag.x) / st.zoom, dy = (e.clientY - drag.y) / st.zoom;
            drag.dx = dx; drag.dy = dy;
            if (drag.el) drag.el.style.transform = `translate(${dx}px, ${dy}px)`;
            return;
        }
        if (drag.kind === 'marquee') {
            const p = this._fpStagePoint(e);
            drag.moved = drag.moved || Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4;
            if (!drag.moved) return;
            let box = document.getElementById('fp-marquee');
            if (!box) { box = document.createElement('div'); box.id = 'fp-marquee'; document.getElementById('fp-stage').appendChild(box); }
            const x = Math.min(drag.sx, p.x), y = Math.min(drag.sy, p.y);
            Object.assign(box.style, { left: `${x}px`, top: `${y}px`, width: `${Math.abs(p.x - drag.sx)}px`, height: `${Math.abs(p.y - drag.sy)}px` });
            drag.rect = { x, y, w: Math.abs(p.x - drag.sx), h: Math.abs(p.y - drag.sy) };
            return;
        }
        const p = this._fpStagePoint(e);
        if (drag.kind === 'move') {
            if (!drag.moved && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 5) return;
            drag.moved = true;
            // the units follow the pointer live, wires and all (owner,
            // 2026-12-20: "exactly the same as the barrel box drag")
            if (!drag.at) { drag.at = this._fpTakePlaces(); drag.room = st.layout.room; drag.latch = this._fpLatchBase(drag.keys); }
            // boxes snap to the ones near them; hold Alt to place one freely
            const to = this._fpLatch(drag, (e.clientX - drag.x) / st.zoom, (e.clientY - drag.y) / st.zoom, !e.altKey);
            drag.ldx = to.dx; drag.ldy = to.dy;
            st.liveMove = { keys: drag.keys, at: drag.at, room: drag.room, dx: to.dx, dy: to.dy };
            if (!st.liveRaf) {
                st.liveRaf = requestAnimationFrame(() => { st.liveRaf = null; if (st.liveMove) { this._fpRender(); this._fpDrawGuides(); } });
            }
            this._fpDrawGuides();
            const drop = this._fpDropAt(p);
            const ok = drop && drag.what !== 'cable' && !(drop.kind === 'column' && drag.what !== 'box');
            document.querySelectorAll('.fp-drop-on').forEach(n => n.classList.remove('fp-drop-on'));
            if (ok) {
                const sel = drop.kind === 'add' ? '[data-fp-kind="add-location"]'
                    : drop.kind === 'mid' ? `[data-fp-mid="${CSS.escape(drop.beachId || '')}"]`
                    : drop.kind === 'zone' ? `[data-fp-zone="${CSS.escape(drop.beachId || '')}"]` : null;
                const el = sel && document.querySelector(sel);
                if (el) el.classList.add('fp-drop-on');
            }
            return;
        }
        // a fiber being drawn: it snaps to the dot it can only go to when
        // the pointer is near it or anywhere over that device
        let end = p;
        drag.snap = false;
        document.querySelectorAll('.fp-drop-on').forEach(n => n.classList.remove('fp-drop-on'));
        this._fpTrackVia(drag, e);
        const partner = drag.partner ? st.layout.dots.get(drag.partner) : null;
        if (partner) {
            const near = Math.hypot(p.x - partner.x, p.y - partner.y) < 46;
            const over = this._fpDeviceAt(p);
            const own = partner.out ? over && over.kind === 'proc' && over.id === partner.proc.key
                : over && over.kind === 'box' && over.id === partner.box.id;
            if (near || own) { end = partner; drag.snap = true; }
        }
        if (!drag.snap) {
            const drop = this._fpDropAt(p);
            if (drop && drop.kind === 'mid') {
                const el = document.querySelector(`[data-fp-mid="${CSS.escape(drop.beachId || '')}"]`);
                if (el) el.classList.add('fp-drop-on');
            }
        }
        // a fiber's strand dragged to a port: as many as that port takes
        if (typeof drag.from === 'string' && drag.from.startsWith('cab:')) {
            const under = this._fpUnder(e);
            const dot = under && under.closest('[data-fp-dot]');
            const id = dot && dot.getAttribute('data-fp-dot');
            const over = id && st.layout.dots.has(id) ? id : drag.from;
            if (over !== drag.over) { drag.over = over; drag.width = this._fpDragWidth(over); }
        }
        this._fpCatDragWidth(drag, e);
        this._fpMarkWill(drag, e);
        let line = document.getElementById('fp-drag-line');
        const stage = document.getElementById('fp-stage');
        if (!line && stage) {
            const ns = 'http://www.w3.org/2000/svg';
            const svg = document.createElementNS(ns, 'svg');
            svg.setAttribute('class', 'fp-svg-drag');
            svg.setAttribute('width', stage.style.width);
            svg.setAttribute('height', stage.style.height);
            line = document.createElementNS(ns, 'path');
            line.id = 'fp-drag-line';
            svg.appendChild(line);
            // a pair of strands is drawn as two wires, TX and RX
            const second = document.createElementNS(ns, 'path');
            second.id = 'fp-drag-line-2';
            svg.appendChild(second);
            stage.appendChild(svg);
        }
        const s = drag.start;
        const dx = (end.x - s.x) * 0.5;
        if (line) {
            const second = document.getElementById('fp-drag-line-2');
            const pair = drag.width === 2;
            [line, second].forEach((el, j) => {
                if (!el) return;
                const o = pair ? (j ? 1 : -1) : 0;
                const y0 = s.y + o * OPT_SPLIT, y1 = end.y + o * (drag.snap ? OPT_SPLIT : 4);
                el.setAttribute('d', j && !pair ? '' : `M${s.x} ${y0} C${s.x + dx} ${y0} ${end.x - dx} ${y1} ${end.x} ${y1}`);
                el.classList.toggle('fp-snap', drag.snap);
            });
        }
    }

    // The output a fiber's far-end dot is on, with its fiber: { out, cable },
    // or null (not a far end, nothing feeding that strand, or a barrel
    // takes it already).
    _fpThruOf(dotId) {
        const m = /^cab:(.+):r:(\d+)$/.exec(String(dotId || ''));
        if (!m) return null;
        const strand = Number(m[2]) + 1;
        const cable = this.getFiberCable(m[1]);
        if (!cable || this._fpIsSnake(cable)) return null;
        if (this._fpAllBarrels().some(b => b.from === cable.id && this._fpBarrelMap(b).map(Number).includes(strand))) return null;
        const end = this.fiberPlanEnds().find(x => x.cable === cable.id && x.strands.map(Number).includes(strand));
        return end ? { out: end.out, cable: cable.id } : null;
    }

    // Drag-through (owner, 2026-12-20): an output's drag, held down, picks
    // up each fiber and each location it passes over, in order; let go on
    // a box input and the whole chain is patched at once.
    _fpTrackVia(drag, e) {
        const st = this._fpState();
        const d0 = st.layout.dots.get(drag.from);
        if (drag.group) return;
        const way = this._fpWay(drag, e);
        drag.px = e.clientX; drag.py = e.clientY;
        // a fiber's far end dragged on is its output's drag through that
        // fiber: over a location it puts a barrel there, and on to a box
        // input it patches the rest
        if (drag.thru === undefined) drag.thru = this._fpThruOf(drag.from);
        const barrel = typeof drag.from === 'string' && drag.from.startsWith('barr:');
        if (!barrel && !(d0 && d0.out) && !drag.thru) return;
        if (!barrel) drag.via = drag.via || (drag.thru ? [{ kind: 'cable', id: drag.thru.cable, seed: true }] : []);
        // (a strand is picked by the pointer resting on it: never on the way)
        for (const at of way) {
            const under = this._fpUnder(at);
            this._fpSaw(drag, under, at);
            if (barrel) this._fpPassBarrel(drag, under, at === e);
            else this._fpPass(drag, under, at, at === e);
        }
        const lit = barrel ? drag.onto && [drag.onto] : drag.via;
        if (lit && lit.length) this._fpMarkVia(lit);
    }

    // An open barrel dragged on: the fiber it passes over, and the strand.
    _fpPassBarrel(drag, under, rest) {
        const c = this._fpStrandAt(under), bub = this._fpBubbleOf(under);
        const id = c ? c.cable.id : bub ? bub.getAttribute('data-fp-id') : null;
        if (!id) { drag.hover = null; return; }
        const next = { kind: 'cable', id };
        if (drag.onto && drag.onto.id !== id && drag.onto.strand != null) {
            this._fpHoverStrand(drag, rest ? c : null, next, () => { drag.onto = next; });
            return;
        }
        if (!drag.onto || drag.onto.id !== id) drag.onto = next;
        this._fpHoverStrand(drag, rest ? c : null, drag.onto);
    }

    // One point of an output's drag: the fiber or the location there joins
    // the path.
    _fpPass(drag, under, at, rest) {
        let wp = null;
        // (a fiber's box, never its wires: a wire crossed on the way is not
        // a fiber passed through)
        const bub = this._fpBubbleOf(under);
        const c = this._fpStrandAt(under);
        if (c) wp = { kind: 'cable', id: c.cable.id };
        else if (bub) wp = { kind: 'cable', id: bub.getAttribute('data-fp-id') };
        else {
            const drop = this._fpDropAt(this._fpStagePoint(at));
            if (drop && drop.kind === 'mid') wp = { kind: 'loc', id: drop.beachId || '' };
        }
        const held = rest ? c : null;
        if (!held) drag.hover = null;
        if (!wp) return;
        const last = drag.via[drag.via.length - 1];
        if (!(last && last.kind === wp.kind && last.id === wp.id)) {
            if (drag.via.some(v => v.kind === wp.kind && v.id === wp.id)) { drag.hover = null; return; }
            // a fiber after a fiber, or a location after a location, replaces it
            // (the fiber the drag began on stays)
            if (last && last.kind === wp.kind && last.strand != null) {
                this._fpHoverStrand(drag, held, wp, () => { drag.via.pop(); drag.via.push(wp); });
                return;
            }
            if (last && last.kind === wp.kind && !last.seed) { drag.via.pop(); }
            drag.via.push(wp);
        }
        this._fpHoverStrand(drag, held, drag.via[drag.via.length - 1]);
    }

    // What lay under the pointer on the way of a drag, for the log: each
    // thing once as the pointer comes onto it, and where, the last 24. A
    // drag that missed a fiber says what was in the way.
    _fpSaw(drag, el, e) {
        const unit = el && el.closest('[data-fp-kind], [data-fp-dot], [id]');
        const name = !unit ? 'nothing' : unit.dataset.fpDot || (unit.dataset.fpKind ? `${unit.dataset.fpKind}:${unit.dataset.fpId || ''}` : `#${unit.id}`);
        const saw = drag.saw = drag.saw || [];
        if (saw.length && saw[saw.length - 1].startsWith(`${name} @`)) return;
        saw.push(`${name} @${Math.round(e.clientX)},${Math.round(e.clientY)}`);
        if (saw.length > 24) saw.shift();
    }

    // A strand the drag is held on for a moment (STRAND_HOLD) is the one
    // picked on that fiber: it lights up, and what is lit is what gets
    // patched when the chain is let go. A dot only swept over on the way to the
    // next box picks nothing, however slow the hand or the computer. The last on the side the drag comes in on
    // counts, or one on the far side where none was picked there. A fiber
    // with a strand picked stays in the path whatever fiber the drag crosses
    // next; a strand held on there takes its place (`take`).
    _fpHoverStrand(drag, c, hop, take = null) {
        if (!c || !hop || hop.seed || hop.id !== c.cable.id || this._fpIsSnake(c.cable)) { drag.hover = null; return; }
        const key = `${c.cable.id}:${c.side}:${c.slot}`;
        const was = drag.hover;
        if (was && was.key === key && Math.hypot(drag.px - was.x, drag.py - was.y) < 3) return;
        const hold = drag.hover = { key, x: drag.px, y: drag.py };
        const wait = () => {
            const due = performance.now() + STRAND_HOLD;
            setTimeout(() => {
                if (this._fpState().drag !== drag || drag.hover !== hold) return;
                // the page was busy: where the hand is by now is not read yet
                if (performance.now() - due > 60) { wait(); return; }
                if (c.side !== 'l' && hop.strand != null && hop.side === 'l') return;
                hop.strand = c.slot + 1; hop.side = c.side;
                if (take) take();
                this._fpMarkVia(drag.onto ? [drag.onto] : drag.via);
            }, STRAND_HOLD);
        };
        wait();
    }

    // A fiber's own box under an element, or null (its wires carry the same
    // marks, and are not it).
    _fpBubbleOf(el) { return (el && el.closest('.fp-bubble[data-fp-kind="cable"]')) || null; }

    // The fiber strand whose dot an element is: { cable, slot, side }, or null.
    _fpStrandAt(el) {
        const dot = el && el.closest('[data-fp-dot^="cab:"]');
        const c = dot && this._fpState().layout.cdots.get(dot.getAttribute('data-fp-dot'));
        return c && c.cable ? c : null;
    }

    // Lights up what a drag has picked up so far: each fiber's box and each
    // location, and the strand picked on a fiber at both its ends. With
    // nothing given, puts it all out.
    _fpMarkVia(via = []) {
        document.querySelectorAll('.fp-via').forEach(n => n.classList.remove('fp-via'));
        document.querySelectorAll('.fp-dot-pick').forEach(n => n.classList.remove('fp-dot-pick', 'fp-dot-mate'));
        for (const v of via) {
            const n = document.querySelector(v.kind === 'cable' ? `.fp-bubble[data-fp-id="${CSS.escape(v.id)}"]` : `[data-fp-mid="${CSS.escape(v.id)}"]`);
            if (n) n.classList.add('fp-via');
            if (v.strand == null) continue;
            this._fpLight('fp-dot-pick', v.id, this._fpHeldStrands(v));
            this._fpLight('fp-dot-mate', v.id, this._fpHeldStrands(v).filter(s => s !== v.strand));
        }
    }

    // Both ends of some strands of a fiber, lit.
    _fpLight(cls, cableId, strands) {
        for (const s of strands) for (const side of ['l', 'r']) {
            const d = document.querySelector(`[data-fp-dot="${CSS.escape(`cab:${cableId}:${side}:${s - 1}`)}"]`);
            if (d) d.classList.add(cls);
        }
    }

    // The strands a hop of a drag takes on the fiber a strand was held on: a
    // Duplex link that strand and the other of its pair.
    _fpHeldStrands(v) {
        const drag = this._fpState().drag, cable = this.getFiberCable(v.id);
        const n = drag && drag.width === 2 ? 2 : 1;
        const seed = drag && (drag.thru ? drag.thru.out : drag.from);
        const t = n === 2 && this._fpState().layout.dots.has(seed) ? this._fpTakesOut(seed) : null;
        const open = t && drag.via && drag.via.find(x => x.kind === 'cable') === v ? new Set(fiberGoodFree(cable, this._fpBusy(cable, [t], true))) : this._fpDownFree(v.id);
        const first = n === 2 ? this._fpPickRun(cable, open, v.strand, 2) : 0;
        const have = this._fpPositions(cable);
        return first ? have.slice(have.indexOf(first), have.indexOf(first) + 2) : [v.strand];
    }

    // The strands this drag takes if it is let go here, lit on the fiber
    // under it (or the one it came from): worked out as the drop works them
    // out, once for each dot the pointer comes onto.
    _fpMarkWill(drag, e) {
        const L = this._fpState().layout;
        const el = e && this._fpUnder(e);
        const c = this._fpStrandAt(el);
        const dot = el && el.closest('[data-fp-dot]');
        const port = dot && L.dots.has(dot.getAttribute('data-fp-dot')) ? dot.getAttribute('data-fp-dot') : null;
        // (a strand drawn on from its output goes through the location, a
        // barrel of its own there: _fpDropLink)
        const at = c || port || drag.thru || drag.group ? null : this._fpRowDrop(drag.from, el, e);
        const key = c ? `${c.cable.id}:${c.slot}` : at ? `row:${at.bar.id}:${at.row}` : port;
        if (key === (drag.will || null)) return;
        drag.will = key || null;
        document.querySelectorAll('.fp-dot-will').forEach(n => n.classList.remove('fp-dot-will'));
        for (const [id, strands] of at ? this._fpWillSwap(at) : key ? this._fpWillTake(drag, c, port) : []) this._fpLight('fp-dot-will', id, strands);
    }

    // [[fiber, strands]] a strand let go on a barrel's row takes: its own,
    // and the ones of the next fiber they run on to ([] where it is refused).
    _fpWillSwap({ bar, row, cable, strand }) {
        if (bar.to === cable.id) return [];
        const { strands, row: r0 } = this._fpOnRows(bar, row, cable, strand);
        const there = (b) => b.from === cable.id && this._fpBarrelMap(b).some(s => strands.includes(Number(s)));
        if (cable.id !== bar.from && this._fpAllBarrels().some(there)) return [];
        return [[cable.id, strands], ...(bar.to ? [[bar.to, this._fpBarrelLands(bar).slice(r0, r0 + strands.length).map(Number)]] : [])];
    }

    // [[fiber, strands]] a drag let go on strand dot `c`, or on `port`,
    // takes ([] where it takes none).
    _fpWillTake(drag, c, port) {
        const L = this._fpState().layout;
        if (drag.group) {
            const outs = drag.group.filter(p => L.dots.get(p) && L.dots.get(p).out);
            if (!c || outs.length !== drag.group.length) return [];
            const jobs = this._fpAllotFrom(c.cable, outs.map(o => this._fpTakesOut(o)), c.slot + 1);
            return (jobs || []).map(j => [j.cable.id, j.strands]);
        }
        const from = L.dots.has(drag.from);
        const cd = from ? c : (L.cdots.get(drag.from) || {});
        const to = from ? drag.from : port;
        if (!cd || !cd.cable || !to || (!from && !port) || this._fpIsSnake(cd.cable)) return [];
        // (a strand's far end drawn on to its own box: the run it is on)
        if (drag.thru) return [];
        const cable = cd.cable, at = cd.slot + 1;
        if (L.dots.get(to).out) {
            const t = this._fpFor(this._fpTakesOut(to), cable);
            const strands = this._fpStrandsFor(cable, t.width, this._fpBusy(cable, [t]), { at });
            return strands ? [[cable.id, strands]] : [];
        }
        const t = this._fpFor(this._fpTakes(to), cable);
        const spot = t.b ? this._fpInputSpot(cable, t, at) : null;
        return spot ? fiberLinkLegs({ cable: spot.cable.id, strands: spot.strands }, this.fiberLegIndex()).map(l => [l.cable, l.strands.map(Number)]) : [];
    }

    // A new fiber's kind, size and name, asked of the person: a promise of
    // { n, name }, n one of FIBER_PICKS, or null if they cancel. `need`: the
    // strands the drag takes. `skip`: names promised to fibers of this drag
    // that are still to be made.
    _fpAskFiber(title, intro, sizes, need, def, skip = []) {
        return new Promise((resolve) => {
            let n = def, done = false;
            const body = `<p>${intro}</p><div class="fp-h">${_h('Fiber')}</div><div class="fp-qks">` + this._fpFiberPicks('kind', sizes, need, def) + `</div>`
                + `<div>${this._fpNameField('fp-new-name')}</div>`;
            const modal = this._fpModal(title, body, _t('Make fiber'), (m) => { done = true; resolve({ n, name: this._fpNewName(m) }); });
            this._fpSuggestName(modal, '#fp-new-name', skip);
            modal.addEventListener('fp-pick', (ev) => { if (ev.detail.group === 'kind') n = ev.detail.value; });
            const host = document.getElementById('fp-modal-host');
            const watch = new MutationObserver(() => { if (!done && !host.querySelector('.fp-modal')) { watch.disconnect(); done = true; resolve(null); } });
            watch.observe(host, { childList: true });
        });
    }

    // A fiber the drag just made sits halfway between what feeds it and
    // what it feeds, level with them (owner, 2026-12-20): the barrel (or
    // output) before it, the box input (or barrel) after - or the nearest
    // clear space to there. Its place is kept with the gesture's.
    _fpCenterFibers(ids) {
        const st = this._fpState();
        const g = st.gesture;
        if (!g || !g.at) return;
        this._fpRender();
        for (const id of ids) {
            const L = st.layout;
            const c = (L.cables || []).find(k => k.cable.id === id);
            if (!c) continue;
            let src = null, dst = null;
            const barIn = L.barrels.find(k => k.bar.to === id);
            if (barIn) src = { x: barIn.node.x + barIn.node.w, y: barIn.node.y };
            else {
                const end = this.fiberPlanEnds().find(e => e.cable === id);
                const d = end && L.dots.get(end.out);
                if (d) src = { x: d.x, y: d.y };
            }
            for (const b of st.model.boxes) for (const i of b.inputs) {
                if (dst || !i.cable || i.cable.id !== id) continue;
                const d = L.dots.get(`${b.id}:${i.key}`);
                if (d) dst = { x: d.x, y: d.y };
            }
            if (!dst) { const barOut = L.barrels.find(k => k.bar.from === id); if (barOut) dst = { x: barOut.node.x, y: barOut.node.y }; }
            if (!src || !dst) continue;
            const rect = { x: (src.x + dst.x) / 2 - c.w / 2, y: Math.max(PAD, (src.y + dst.y) / 2 - c.h / 2), w: c.w, h: c.h0 + 24 };
            const key = `cab:${id}`;
            const others = this._fpUnits().filter(u => u.key !== key && u.kind !== 'zone').map(u => u.rect);
            const [dx, dy] = this._fpClearShift(rect, others);
            g.at.set(key, { x: Math.round(rect.x + dx), y: Math.round(rect.y + dy) });
            this._fpRender();
        }
    }

    _fpMakeFiber(pick, name = '') {
        const { body, label } = this._fpPickFiber(pick);
        return this._fpNewFiber({ ...body, ...(name ? { name } : {}) }, `Add ${label}`);
    }

    // The chain: output -> (fiber | location)... -> box input, one undo
    // step however many fibers, barrels and links it makes.
    // With no box input (null) it goes as far as the last fiber or location
    // it passed: let go there, that hop is the end, and every fiber the drag
    // crossed is in the path.
    _fpDragThrough(outId, via, inId, saw = []) {
        if (this._fpRefuseLocked(inId ? [inId.split(':')[0]] : this._fpBoxesOfOut(outId))) return Promise.resolve();
        return this._fpGesture('Patch Fiber Run', () => this._fpDragThroughNow(outId, via, inId, saw));
    }

    async _fpDragThroughNow(outId, via, inId, saw = []) {
        const st = this._fpState();
        const [boxId, key] = inId ? inId.split(':') : [null, null];
        const bx = boxId ? st.model.byBox.get(boxId) : null;
        const od = st.layout.dots.get(outId);
        if ((inId && !bx) || !od) return;
        // (let go short of a box: a Cat link has no location on its way)
        if (!inId && this._fpSayCatRuns(outId)) return;
        const t = inId ? this._fpTakes(inId) : null;
        const tOut = this._fpTakesOut(outId);
        if (t) t.outId = outId;
        const tt = t || tOut;
        // a duplex port always puts TX and RX on two strands of their own,
        // whatever the box it ends on takes (owner, 2026-12-20)
        const width = Math.max(tt.width, tOut.width);
        if (inId && via.some(v => v.kind === 'cable' && this._fpIsSnake(this.getFiberCable(v.id)))) return this._fpThroughSnake(outId, via, inId);
        if (inId && this._fpNotItsBox([outId], inId)) return;
        const why = bx && via[0].kind === 'cable' && via.length === 1 ? this.fiberLinkModeRefusal(bx.box, this.getFiberCable(via[0].id) || {}) : '';
        if (why) { this._toast(why, true, 6000); return; }
        sendClientLog('fiber_plan_drag_through', { out: outId, via: via.map(v => `${v.kind}:${v.id}`), box: bx ? bx.title : null, key, saw }, { area: 'fiber' });
        let i = 0, fiber = null;
        const madeIds = [];
        if (via[0].kind === 'cable') { fiber = this.getFiberCable(via[0].id); i = 1; }
        else {
            const ask = await this._fpAskFiber(_t('Add a new fiber?'), _h('A new fiber is needed from {from} to {to}.', {
                    from: (od.proc && od.proc.beachId ? this._fpBeachName(od.proc.beachId) : '') || (od.proc ? od.proc.name : _t('the processor')),
                    to: this._fpBeachName(via[0].id) || _t('the location') }), [4, 8, 12, 24, 48], width, 'tac-24');
            if (!ask) return;
            fiber = await this._fpMakeFiber(ask.n, ask.name);
            if (fiber) madeIds.push(fiber.id);
        }
        if (!fiber) return;
        // Settle every fiber the chain needs before anything is patched:
        // the fiber passed over if it is open, else the next open fiber
        // that is already in the show; only if there is none, ask for a
        // new one (so canceling leaves the show as it was).
        // A fiber is reused only when it goes where this drag goes (the same
        // box) or goes nowhere yet; one running to another box is not
        // borrowed (owner, 2026-12-20: it went through TAC A to Screen A
        // when he wanted a new fiber for Screen B).
        const boxesOf = (c) => new Set(st.model.boxes.filter(b => b.inputs.some(i => i.cable && i.cable.id === c.id)).map(b => b.id));
        const open = (c, skip) => c && !skip.has(c.id) && !this.fiberPlanEnds().some(e => e.cable === c.id)
            && !this._fpAllBarrels().some(b => b.from === c.id)
            && (this._fpFreeRun(c.id, width) > 0 || (inId && this._fpLinkedUnfed(c.id, null, inId).size >= width))
            && (() => { const bs = boxesOf(c); return !bs.size || (bs.size === 1 && bs.has(boxId)) || !boxId; })();
        const takesAt = (c, n) => n != null && !!this._fpPickRun(c, new Set([...this._fpDownFree(c.id), ...this._fpLinkedUnfed(c.id, null, inId)]), n, width);
        const skip = new Set([fiber.id]);
        const plan = new Map();
        const missed = [];          // strands picked that something else has
        for (let k = i; k < via.length; k++) {
            if (via[k].kind !== 'loc') continue;
            const nx = via[k + 1];
            if (!nx && !bx) continue;            // let go at this location: nothing on from it yet
            const over = nx && nx.kind === 'cable' ? this.getFiberCable(nx.id) : null;
            // (a strand picked on it that is open is that fiber, whatever
            // else is on its other strands)
            let pick = over && (open(over, skip) || (!skip.has(over.id) && takesAt(over, nx.strand))) ? over : null;
            if (!pick) {
                // (with no box to go to yet, only the one the output feeds)
                const own = (this._fpPartner(outId) || '').split(':')[0];
                pick = this.getFiberCables().filter(c => open(c, skip) && (boxId || [...boxesOf(c)].every(id => id === own)) && !(this.fiberCableIsSnake && this.fiberCableIsSnake(c)))
                    .sort((x, y) => (this._fpAllBarrels().some(b => b.to === x.id) ? 0 : 1) - (this._fpAllBarrels().some(b => b.to === y.id) ? 0 : 1)
                        || (Number(x.strands) || 0) - (Number(y.strands) || 0))[0] || null;
            }
            if (pick) { skip.add(pick.id); plan.set(k, { fiber: pick }); continue; }
            const sizes = [1, 2, 4, 8, 12, 24].filter(x => x >= width);
            const ask = await this._fpAskFiber(_t('Add a new fiber?'), _h('A new fiber is needed from {from} to {to}.', { from: this._fpBeachName(via[k].id) || _t('the barrel'), to: bx ? bx.title : _t('the next location') }), sizes, width, `tac-${sizes[0]}`,
                [...plan.values()].map(x => x.name).filter(Boolean));
            if (!ask) return;
            plan.set(k, ask);
        }
        // the output on the strands it is on already, else the first free.
        // Every strand a barrel already takes off this fiber is held, a box
        // on it or not (a barrel of four with one link on it holds all four)
        // (from the strand picked on the way, where that is open: an output
        // that is on this fiber already stays where it is)
        const busy = this._fpBusy(fiber, [tt], true);
        const pick0 = via[0].kind === 'cable' ? via[0].strand : null;
        const onIt = this.fiberPlanEnds().some(e => e.out === outId && e.cable === fiber.id);
        const from0 = onIt ? 0 : this._fpPickRun(fiber, new Set(fiberGoodFree(fiber, busy)), pick0, width);
        const row0 = this._fpPositions(fiber);
        let strands = from0 ? row0.slice(row0.indexOf(from0), row0.indexOf(from0) + width)
            : this._fpStrandsFor(fiber, width, busy, { prefer: this._fpOwnStrands(fiber, tt, 'end') });
        if (strands && pick0 != null && !strands.includes(pick0)) missed.push({ cable: fiber, pick: pick0, got: strands });
        if (!strands) { this._fpSayNoRoom(fiber, width, { free: this._fpFreeCount(fiber, [tt], true) }); return; }
        await this._fpSetModes([tt], [tt]);
        await this._fpSaveEnds([...this.fiberPlanEnds().filter(e => e.out !== outId), { out: outId, cable: fiber.id, strands }], 'Patch Output to Fiber');
        for (; i < via.length; i++) {
            const v = via[i];
            if (v.kind !== 'loc') continue;
            const bar = await this._fpOpenBarrelAt(fiber, strands[0] - 1, v.id || null);
            if (!bar) return;
            const nxt = via[i + 1];
            if (!nxt && !bx) { fiber = null; break; }
            const step = plan.get(i);
            if (nxt && nxt.kind === 'cable') i++;
            const down = step && step.fiber ? step.fiber : await this._fpMakeFiber((step && step.n) || `tac-${width}`, step && step.name);
            if (!down) return;
            if (!(step && step.fiber)) madeIds.push(down.id);
            const land = nxt && nxt.kind === 'cable' && nxt.id === down.id && nxt.strand != null ? nxt.strand : null;
            const can = land != null && takesAt(down, land);
            await this._fpSplitBarrel(bar, 0, down.id, can ? land : null, inId);
            const into = this._fpAllBarrels().find(b => b.to === down.id && b.from === fiber.id && this._fpBarrelMap(b).includes(strands[0])) || bar;
            const map = this._fpBarrelMap(into), lands = this._fpBarrelLands(into);
            strands = strands.map(s => lands[map.indexOf(s)]).filter(Boolean);
            if (!strands.length) strands = this._fpPositions(down).slice(0, width);
            if (nxt && nxt.kind === 'cable' && nxt.strand != null && !can) missed.push({ cable: this.getFiberCable(nxt.id), pick: nxt.strand, got: nxt.id === down.id ? strands : [] });
            fiber = down;
        }
        if (bx) {
            await this.setFiberLink(bx.box, key, { cable: fiber.id, strands: strands.slice(0, t.width) }, this._fpAct('Set Fiber Link'));
            this._fpSayPlain([t]);
        }
        // (let go on a fiber short of the box: its box comes along)
        if (!bx) await this._fpFinish([outId]);
        this._fpSayPick(missed);
        this._fpRender();
        if (madeIds.length) this._fpCenterFibers(madeIds);
        if (fiber) await this._fpAutoName(fiber.id);
    }

    // The processor or box drawn at a stage point (its picture and name).
    _fpDeviceAt(p) {
        const L = this._fpState().layout;
        for (const blk of L.procs) {
            if (p.x >= blk.x - 4 && p.x <= COL.pdot + 14 && p.y >= blk.y - 20 && p.y <= blk.y + blk.h + 4) return { kind: 'proc', id: blk.p.key };
        }
        for (const blk of L.boxes) {
            if (!blk.b) continue;
            const left = blk.inZone ? blk.x - 60 : L.cols.bdot - 14;
            if (p.x >= left && p.x <= blk.x + blk.spr.w + 4 && p.y >= blk.y - 18 && p.y <= blk.y + blk.h + 4) return { kind: 'box', id: blk.b.id };
        }
        return null;
    }

    _fpPointerUp(e) {
        const st = this._fpState();
        const drag = st.drag;
        if (!drag) return;
        st.drag = null;
        if (drag.kind === 'pan') return;
        if (drag.kind === 'marquee') {
            const box = document.getElementById('fp-marquee');
            if (box) box.remove();
            if (!drag.moved) {
                if (st.selected || st.multi.size) { st.selected = null; st.multi.clear(); this._fpRender(); }
                return;
            }
            const r = drag.rect;
            const hit = this._fpUnits().filter(u => u.rect.x < r.x + r.w && u.rect.x + u.rect.w > r.x && u.rect.y < r.y + r.h && u.rect.y + u.rect.h > r.y
                // a location is picked only when the box takes it whole
                && (u.kind !== 'zone' || (u.rect.x >= r.x && u.rect.y >= r.y && u.rect.x + u.rect.w <= r.x + r.w && u.rect.y + u.rect.h <= r.y + r.h)));
            if (!drag.add) st.multi.clear();
            hit.forEach(u => st.multi.add(u.key));
            st.selected = null;
            this._fpRender();
            return;
        }
        if (drag.kind === 'zone') {
            if (!drag.dx && !drag.dy) { st.multi = new Set([`zone:${drag.id}`]); this._fpRender(); return; }
            this._fpMoveUnits(drag.keys, drag.dx, drag.dy, true);
            return;
        }
        if (drag.kind === 'move') {
            const wasLive = !!st.liveMove;
            st.liveMove = null;
            if (st.liveRaf) { cancelAnimationFrame(st.liveRaf); st.liveRaf = null; }
            // (drawn where it was again: a move is measured from there)
            if (wasLive) this._fpRender();
            document.querySelectorAll('.fp-drop-on').forEach(n => n.classList.remove('fp-drop-on'));
            this._fpClearGuides();
            if (!drag.moved) { st.multi = new Set([drag.key]); this._fpSelect(drag.what, drag.id); return; }
            const dx = drag.ldx != null ? drag.ldx : (e.clientX - drag.x) / st.zoom, dy = drag.ldy != null ? drag.ldy : (e.clientY - drag.y) / st.zoom;
            const drop = drag.keys.length === 1 ? this._fpDropAt(this._fpStagePoint(e)) : null;
            // let go on another location: the unit goes to that location
            // (and loses its own placing); anywhere else it moves there
            const here = this._fpUnitBeach(drag.what, drag.id);
            if (drop && drag.what === 'cable' && (drop.kind === 'mid' || drop.kind === 'zone') && !this._fpIsSnake(this.getFiberCable(drag.id)) && this.fiberPlanEnds().some(x => x.cable === drag.id)) {
                // a fiber's box let go on a location: its far end there
                const cab = this.getFiberCable(drag.id);
                const busy = this.fiberPlanEnds().some(x => x.cable === drag.id);
                if (busy) {
                    // the fiber's box itself stays where it was
                    this._fpRender();
                    this._fpGesture('Fiber to Location', () => this._fpOpenBarrelAt(cab, null, drop.beachId || null));
                    return;
                }
                // nothing on it yet: only a move
            }
            const relocate = drop && drag.what !== 'cable' && drag.what !== 'screen' && (drop.kind === 'add' || ((drop.kind === 'zone' || drop.kind === 'mid' || (drop.kind === 'column' && drag.what === 'box'))
                && (drop.beachId || null) !== here));
            if (relocate) {
                // the unit loses its own placing at the new location (_fpPlace):
                // the placing, the new location and the move to it are one step
                this._fpRender();
                if (drop.kind === 'add') {
                    this._fpAddLocation((beach) => beach && this._fpPlace(drag.what, drag.id, beach.id));
                    return;
                }
                this._fpGesture('Move to Location', () => this._fpPlace(drag.what, drag.id, drop.beachId || null));
                return;
            }
            this._fpMoveUnits(drag.keys, dx, dy, true);
            return;
        }
        const svg = document.querySelector('.fp-svg-drag');
        if (svg) svg.remove();
        document.querySelectorAll('.fp-drop-on').forEach(n => n.classList.remove('fp-drop-on'));
        document.querySelectorAll('.fp-dot-hint, .fp-dot-will').forEach(n => n.classList.remove('fp-dot-hint', 'fp-dot-will'));
        this._fpMarkVia();
        // what the drop does is one gesture, one undo step, however many
        // requests it takes
        this._fpGesture(null, () => this._fpDropLink(drag, e));
    }

    // A drag from a dot let go: what it patches (_fpPointerUp).
    _fpDropLink(drag, e) {
        const st = this._fpState();
        if (drag.via && drag.via.length > (drag.thru ? 1 : 0) && !drag.group) {
            const from = drag.thru ? drag.thru.out : drag.from;
            // let go on a box input after passing over fibers and
            // locations: the whole chain
            const under0 = this._fpUnder(e);
            const dot0 = under0 && under0.closest('[data-fp-dot]');
            let inId = dot0 && st.layout.dots.get(dot0.getAttribute('data-fp-dot')) && st.layout.dots.get(dot0.getAttribute('data-fp-dot')).input ? dot0.getAttribute('data-fp-dot') : null;
            // just off the port, the line already snapped to it: that port
            if (!inId && drag.snap && drag.partner) inId = drag.partner;
            if (!inId) {
                const over = this._fpDeviceAt(this._fpStagePoint(e));
                if (over && over.kind === 'box') inId = this._fpInputOn(over.id, [from]);
            }
            if (inId) return this._fpDragThrough(from, drag.via, inId, drag.saw);
            // let go on the fiber or at the location it passed last, with
            // hops before it: the chain as far as there
            let last = drag.via[drag.via.length - 1];
            const cab0 = dot0 && (st.layout.cdots.get(dot0.getAttribute('data-fp-dot')) || {}).cable;
            const bub1 = this._fpBubbleOf(under0);
            const onto = cab0 ? cab0.id : bub1 ? bub1.getAttribute('data-fp-id') : null;
            // (a fiber with a strand picked was held in the path: the one it
            // is let go on is where it ends)
            if (last.kind === 'cable' && last.strand != null && onto && !drag.via.some(v => v.kind === 'cable' && v.id === onto)) {
                last = drag.via[drag.via.length - 1] = { kind: 'cable', id: onto };
            }
            const drop0 = this._fpDropAt(this._fpStagePoint(e));
            const there = last.kind === 'cable' ? onto === last.id : !onto && drop0 && drop0.kind === 'mid' && (drop0.beachId || '') === last.id;
            // (on one of its strand dots it is that strand alone, the plain
            // drop below - unless the drag came off a fiber's end, or held a
            // strand of a fiber on its way: then it is a chain, to there)
            const hops = drag.via.some(v => v.kind === 'loc') && (!cab0 || !!drag.thru || drag.via.some(v => v !== last && v.strand != null));
            if (there && cab0 && hops) last.strand = st.layout.cdots.get(dot0.getAttribute('data-fp-dot')).slot + 1;
            if (there && (hops || (!cab0 && !drag.thru)) && drag.via.length > 1 && drag.via[0].kind === 'cable') return this._fpDragThrough(from, drag.via, null, drag.saw);
        }
        if (drag.snap && drag.partner) return this._fpConnect(drag.from, drag.partner);
        if (drag.group) return this._fpGroupDrop(drag, e);
        // a strand's far end let go on a barrel: it takes the place of the
        // strand on that row; on a "+ barrel": a new barrel at its location
        if (typeof drag.from === 'string' && drag.from.startsWith('cab:') && drag.from.includes(':r:')) {
            const k = st.layout.cdots.get(drag.from);
            const on = this._fpUnder(e);
            if (k && k.cable && !this._fpIsSnake(k.cable) && on && !on.closest('[data-fp-dot]')) {
                const add = on.closest('[data-fp-barrel-add]');
                if (add) return this._fpOpenBarrelAt(k.cable, k.slot, add.getAttribute('data-fp-beach') || null);
                const hit = this._fpRowDrop(drag.from, on, e);
                if (hit) return this._fpStrandOntoBarrel(hit.bar, hit.row, hit.cable, hit.strand);
            }
        }
        const under = this._fpUnder(e);
        const dot = under && under.closest('[data-fp-dot]');
        let to = dot ? dot.getAttribute('data-fp-dot') : null;
        if (!to) {
            // let go over a device: the port of it this one goes to, or the
            // one the refusal is said with. A strand or a barrel goes to the
            // input the output on it feeds.
            const over = this._fpDeviceAt(this._fpStagePoint(e));
            const L = st.layout;
            const cd = L.cdots && L.cdots.get(drag.from);
            const feeds = !cd ? [drag.from] : cd.barrel ? this._fpOutsAt(cd.barrel.from, Number(this._fpBarrelMap(cd.barrel)[cd.row]))
                : cd.cable ? this._fpOutsAt(cd.cable.id, cd.slot + 1) : [];
            if (over && over.kind === 'box') to = this._fpInputOn(over.id, feeds);
            if (over && over.kind === 'proc') {
                const blk = L.procs.find(k => k.p.key === over.id);
                const keys = blk ? blk.p.outputs.map(o => o.id).filter(k => L.dots.has(k)) : [];
                const taken = new Set(this.fiberPlanEnds().map(x => x.out));
                to = (cd && keys.find(k => !taken.has(k))) || keys[0] || null;
            }
        }
        const isCab = (k) => typeof k === 'string' && k.startsWith('cab:');
        {
            const dd = st.layout.dots.get(drag.from);
            const bubEl = !to && dd && this._fpBubbleOf(under);
            // a port let go on a fiber's box: that fiber, its first free
            // strand (or pair), drawn or folded away - never a new fiber
            const cable = bubEl ? this.getFiberCable(bubEl.getAttribute('data-fp-id')) : null;
            if (cable) return dd.out ? this._fpDropOutput(drag.from, cable) : this._fpDropInput(drag.from, cable);
        }
        if (typeof drag.from === 'string' && drag.from.startsWith('barr:')) {
            // an open barrel on to the next fiber: its dot or its box
            const k = st.layout.cdots.get(drag.from);
            let cable = to && isCab(to) ? (st.layout.cdots.get(to) || {}).cable : null;
            const bubEl = !cable && this._fpBubbleOf(under);
            if (bubEl) cable = this.getFiberCable(bubEl.getAttribute('data-fp-id'));
            const pick = (id) => (drag.onto && drag.onto.id === id && drag.onto.strand) || null;
            if (k && cable) return this._fpCloseBarrel(k.barrel.id, cable.id, k.row, to && isCab(to) ? st.layout.cdots.get(to).slot + 1 : pick(cable.id));
            // straight on to a box input: a new fiber for it (owner,
            // 2026-12-20: "it will ask me to create a new fiber")
            const inId = to && st.layout.dots.get(to) && st.layout.dots.get(to).input ? to : null;
            if (k && inId && drag.onto) return this._fpBarrelThrough(k.barrel, k.row, drag.onto.id, pick(drag.onto.id), inId);
            if (k && inId) return this._fpBarrelToBox(k.barrel, k.row, inId);
            if (k) this._toast(_t('Let go on the next fiber, or on a box input to make a new fiber.'), true, 3500);
            return;
        }
        if (to && to.startsWith('barr:') && isCab(drag.from)) {
            const k = st.layout.cdots.get(to), c = st.layout.cdots.get(drag.from);
            if (k && c && c.cable) return this._fpCloseBarrel(k.barrel.id, c.cable.id, k.row);
            return;
        }
        if (to && (isCab(drag.from) || isCab(to))) {
            if (isCab(drag.from) && isCab(to)) return;
            return isCab(drag.from) ? this._fpCableConnect(drag.from, to) : this._fpCableConnect(to, drag.from);
        }
        if (!to && isCab(drag.from)) {
            // a fiber's end let go on a location: an open barrel there
            const drop = this._fpDropAt(this._fpStagePoint(e));
            const c = st.layout.cdots.get(drag.from);
            if (drop && (drop.kind === 'mid' || drop.kind === 'zone') && c && c.cable) return this._fpOpenBarrelAt(c.cable, c.slot, drop.beachId || null);
        }
        if (!to) {
            // let go on a location in the middle: the fiber lands there
            const drop = this._fpDropAt(this._fpStagePoint(e));
            if (drop && drop.kind === 'mid') return this._fpLandAtLocation(drag.from, drop.beachId || null);
        }
        if (!to || to === drag.from) return;
        return this._fpConnect(drag.from, to);
    }

    // The barrel at a stage point and the row nearest it.
    _fpBarrelAt(p) {
        const L = this._fpState().layout;
        for (const k of L.barrels) {
            const n = k.node;
            if (p.x < n.x - 6 || p.x > n.x + n.w + 6 || p.y < n.y - n.h / 2 - 4 || p.y > n.y + n.h / 2 + 4) continue;
            const rows = this._fpBarrelMap(k.bar).length;
            const ys = Array.from({ length: rows }, (_, i) => Math.abs(this._fpBarrelRowY(k, i + 1) - p.y));
            return { bar: k.bar, row: ys.indexOf(Math.min(...ys)) };
        }
        return null;
    }

    // The strands of the link on strand `n` of a fiber (an output's, or the
    // box input's or signal's whose run crosses it), or null.
    _fpLinkOn(cable, n) {
        const end = this.fiberPlanEnds().find(e => e.cable === cable.id && e.strands.map(Number).includes(n));
        if (end) return end.strands.map(Number);
        const who = this.fiberStrandHolders(cable.id).get(n);
        return who && !who.barrel ? who.strands : null;
    }

    // What strand `strand` of `cable` let go on row `row` of a barrel takes:
    // { strands, row }, the strands and the first row they go on. A Duplex
    // link takes the strand's own pair (owner, 2026-12-31: always 1-2, 3-4;
    // else the free strand beside it, _fpStrandsFor) onto the pair that row
    // is of. BiDi takes the one strand onto the one row, and so does a
    // strand with none beside it, or a row beside another link's.
    _fpOnRows(bar, row, cable, strand) {
        const up = this.getFiberCable(bar.from), down = bar.to ? this.getFiberCable(bar.to) : null;
        const map = this._fpBarrelMap(bar).map(Number), lands = this._fpBarrelLands(bar).map(Number);
        const one = { strands: [strand], row };
        const mine = this._fpLinkOn(cable, strand), held = this._fpLinkOn(up, map[row]);
        const width = mine ? mine.length : held ? held.length : this.fiberPlanSettings().autoPatch.mode === 'bidi' ? 1 : 2;
        if (width !== 2 || map.length < 2) return one;
        // the row's pair: its link's two rows, else its strand's pair, else
        // the pair it lands on
        const pairOf = (c, n) => (c && fiberStrandPairs(c).find(p => p.includes(n))) || [];
        const r0 = [[map, held || []], [map, pairOf(up, map[row])], [lands, pairOf(down, lands[row])]]
            .map(([list, p]) => (p.length === 2 && list.includes(p[0]) && list.indexOf(p[1]) === list.indexOf(p[0]) + 1 ? list.indexOf(p[0]) : -1))
            .find(r => r >= 0);
        if (mine) return { strands: mine, row: r0 != null ? r0 : Math.max(0, Math.min(map.length - 2, row - mine.indexOf(strand))) };
        if (r0 == null) return one;
        const beside = map[row === r0 ? r0 + 1 : r0], other = this._fpLinkOn(up, beside);
        if (other && !(held && held.includes(beside))) return one;
        // taken: a strand with a link on it, or at a barrel this one is not at
        const on = (s) => this._fpAllBarrels().find(b => b.from === cable.id && this._fpBarrelMap(b).map(Number).includes(s)) || null;
        const busy = new Set(this.fiberStrandPositions(cable).filter(s => this._fpLinkOn(cable, s) || on(s) !== on(strand)));
        const got = this._fpStrandsFor(cable, 2, busy, { at: strand });
        return got ? { strands: got, row: r0 } : one;
    }

    // The barrel row a strand's far end is let go on: { bar, row, cable,
    // strand }, or null.
    _fpRowDrop(from, el, e) {
        const k = typeof from === 'string' && from.startsWith('cab:') && from.includes(':r:') ? this._fpState().layout.cdots.get(from) : null;
        if (!k || !k.cable || this._fpIsSnake(k.cable) || !el || el.closest('[data-fp-dot]') || !el.closest('[data-fp-kind="barrel"]')) return null;
        const hit = this._fpBarrelAt(this._fpStagePoint(e));
        return hit ? { ...hit, cable: k.cable, strand: k.slot + 1 } : null;
    }

    // A strand's far end onto a barrel that is there already swaps the
    // strand: it takes the place of the one on that row, and what runs on
    // from the row stays. A strand that was on another row changes places
    // with it; a pair goes onto two rows (_fpOnRows).
    _fpStrandOntoBarrel(bar, row, cable, strand) {
        if (bar.to === cable.id) { this._toast(_t('A barrel joins two different fibers.'), true, 4000); return; }
        const { strands: pair, row: r0 } = this._fpOnRows(bar, row, cable, strand);
        const list = this._fpAllBarrels().map(b => ({ ...b, fromStrands: this._fpBarrelMap(b).map(Number) }));
        const mine = list.find(b => b.id === bar.id);
        return this._fpGesture('Swap Strand', async () => {
            sendClientLog('fiber_plan_swap_strand', { bar: bar.id, cable: cable.id, strands: pair, row: r0 }, { area: 'fiber' });
            if (cable.id !== bar.from) {
                // another fiber's strand: those rows leave this fiber for it
                const taken = list.find(b => b.from === cable.id && b.fromStrands.some(x => pair.includes(x)));
                if (taken) { this._toast(_t('That strand of {fiber} is at a barrel already.', { fiber: cable.name || _t('the fiber') }), true, 4500); return; }
                const rest = this._fpCutBarrels(new Map([[bar.id, new Set(mine.fromStrands.slice(r0, r0 + pair.length))]]));
                const ids = this._fpBarrelIds(rest);      // (the cut can have made one too)
                let i = ids.size + 1;
                while (ids.has(`bar${i}`)) i++;
                const made = { ...bar, id: rest.some(b => b.id === bar.id) ? `bar${i}` : bar.id, from: cable.id, fromStrands: pair };
                delete made.toStart;
                const start = bar.to ? Number(this._fpBarrelLands(bar)[r0]) : 0;
                if (bar.to && start > 1) made.toStart = start;
                await this._fpSaveBarrelRows([...rest, made], 'Swap Strand');
                return;
            }
            pair.forEach((x, j) => {
                const old = mine.fromStrands[r0 + j];
                if (old === x) return;
                const held = list.find(b => b.from === cable.id && b.fromStrands.includes(x));
                if (held) held.fromStrands[held.fromStrands.indexOf(x)] = old;
                mine.fromStrands[r0 + j] = x;
            });
            await this._fpSaveBarrelRows(list, 'Swap Strand');
        });
    }

    // Every barrel, closed and open, saved as given.
    _fpSaveBarrelRows(list, action) {
        return this._fpSaveBarrels(list.filter(b => b.to), action, list.filter(b => !b.to));
    }

    // Strands of one fiber for several links, one after another: jobs for
    // _fpPutLinks, or null where they do not all fit. From strand `from`
    // where given; else each keeps what it is on already.
    _fpAllot(cable, ts, { from = 0, link = false, end = false } = {}) {
        ts = ts.map(t => this._fpFor(t, cable));
        const busy = this._fpBusy(cable, ts, link);
        const jobs = [];
        for (const t of ts) {
            const strands = this._fpStrandsFor(cable, t.width, busy, from ? { from } : { prefer: this._fpOwnStrands(cable, t, link ? 'end' : 'link') });
            if (!strands) return null;
            strands.forEach(s => busy.add(s));
            jobs.push({ t, cable, strands, link, end });
        }
        return jobs;
    }

    // The same for outputs let go on strand `first` of a fiber (0: on its
    // box): from there on, from the start of its pair for a Duplex one, else
    // wherever they fit.
    _fpAllotFrom(cable, ts, first) {
        const one = first && ts.length && this._fpFor(ts[0], cable).width === 2
            ? this._fpStrandsFor(cable, 2, this._fpBusy(cable, ts), { at: first }) : null;
        return this._fpAllot(cable, ts, { from: one && one.includes(first) ? one[0] : first, end: true }) || this._fpAllot(cable, ts, { end: true });
    }

    // Several picked ports, or strands of one fiber, let go together.
    // Ports: their box inputs go on the fiber they are dropped on (its
    // bubble or a dot of it), else on one new TAC sized for them all.
    // Strands: onto the box input they are dropped on (or the box's first
    // free one) - two strands are one duplex link; on a BiDi box each
    // strand takes the next free input.
    _fpGroupDrop(drag, e) {
        const st = this._fpState();
        const L = st.layout;
        const m = st.model;
        const picks = drag.group;
        st.picks.clear();
        const under = this._fpUnder(e);
        const dotEl = under && under.closest('[data-fp-dot]');
        const toDot = dotEl ? dotEl.getAttribute('data-fp-dot') : null;
        const over = this._fpDeviceAt(this._fpStagePoint(e));
        const cabOf = (k) => (L.cdots.get(k) || {}).cable || null;
        if (!picks[0].startsWith('cab:')) {
            // outputs onto a fiber: their links, one after another from
            // the strand dropped on (or the first free) up
            let onto = null, first = 0;
            const bub0 = under && under.closest('[data-fp-kind="cable"]');
            if (bub0) onto = this.getFiberCable(bub0.getAttribute('data-fp-id'));
            else if (toDot && toDot.startsWith('cab:')) { onto = cabOf(toDot); first = (L.cdots.get(toDot).slot || 0) + 1; }
            const outs = picks.filter(p => L.dots.get(p) && L.dots.get(p).out);
            if (onto && outs.length === picks.length) {
                const ts = outs.map(o => this._fpFor(this._fpTakesOut(o), onto));
                if (this._fpSayFiberOnly(ts, onto)) { this._fpRender(); return; }
                const jobs = this._fpAllotFrom(onto, ts, first);
                if (!jobs) {
                    this._fpSayNoRoom(onto, 0, { free: this._fpFreeCount(onto, ts), outputs: outs.length, need: ts.reduce((a, t) => a + t.width, 0) });
                    this._fpRender();
                    return;
                }
                sendClientLog('fiber_plan_group_ends', { outs: outs.length, cable: onto.id, strands: jobs.map(j => j.strands) }, { area: 'fiber' });
                return this._fpPutLinks(this._fpWithInputs(jobs), 'Patch Outputs to Fiber');
            }
            const links = [...new Set(picks.map(p => (L.dots.get(p) && L.dots.get(p).out ? this._fpPartner(p) : p)).filter(Boolean))];
            if (!links.length) { this._toast(_t('None of those ports feeds a box yet.'), true, 4000); this._fpRender(); return; }
            let cable = null;
            const bubEl = under && under.closest('[data-fp-kind="cable"]');
            if (bubEl) cable = this.getFiberCable(bubEl.getAttribute('data-fp-id'));
            else if (toDot && toDot.startsWith('cab:')) cable = cabOf(toDot);
            if (cable) {
                const bar = this.fiberPlanBarrels().find(x => x.from === cable.id);
                if (bar) cable = this.getFiberCable(bar.to) || cable;
            }
            sendClientLog('fiber_plan_group_patch', { links: links.length, cable: cable ? cable.id : 'new' }, { area: 'fiber' });
            if (this._fpRefuseLocked(links.map(l => l.split(':')[0]))) return;
            return this._fpPatchLinks(links, cable ? cable.id : 'new', null, null, true).then(() => this._fpRender());
        }
        // strands of one fiber
        const cabs = picks.map(k => L.cdots.get(k)).filter(Boolean);
        const cable = cabs[0] && cabs[0].cable;
        if (!cable || cabs.some(c => c.cable.id !== cable.id)) { this._toast(_t('Pick strands of one fiber to drag together.'), true, 4000); this._fpRender(); return; }
        let strands = [...new Set(cabs.map(c => c.slot + 1))].sort((a, b) => a - b);
        let target = cable;
        const bars = this.fiberPlanBarrels().filter(x => x.from === cable.id);
        if (bars.length) {
            const bar = bars.find(x => strands.every(s => this._fpBarrelMap(x).includes(s)));
            if (!bar) { this._toast(_t('Those strands go to different barrels; pick strands of one run.'), true, 4500); this._fpRender(); return; }
            target = this.getFiberCable(bar.to) || cable;
            const map = this._fpBarrelMap(bar), lands = this._fpBarrelLands(bar);
            strands = strands.map(s => lands[map.indexOf(s)]);
        }
        let boxId = null, key = null;
        if (toDot && L.dots.get(toDot) && !L.dots.get(toDot).out) [boxId, key] = toDot.split(':');
        else if (over && over.kind === 'box') boxId = over.id;
        if (boxId && !key) key = (this._fpOwnInput(boxId, this._fpOutsAt(target.id, strands[0])) || '').split(':')[1] || null;
        const b = boxId ? m.byBox.get(boxId) : null;
        if (!b) { this._toast(_t('Drop the strands on a box input.'), true, 4000); this._fpRender(); return; }
        const free = b.inputs.filter(i => !i.cable && !i.copper);
        const start = key ? b.inputs.findIndex(i => i.key === key) : b.inputs.indexOf(free[0]);
        if (start < 0) { this._toast(_t('{box} has no free input.', { box: b.title }), true, 4000); this._fpRender(); return; }
        if (this._fpRefuseLocked([b.id])) { this._fpRender(); return; }
        const jobs = [];
        for (let i = start, s = 0; s < strands.length && i < b.inputs.length; i++) {
            if ((b.inputs[i].cable || b.inputs[i].copper) && b.inputs[i].key !== key) continue;
            const t = this._fpFor(this._fpTakes(`${b.id}:${b.inputs[i].key}`), target);
            const mine = strands.slice(s, s + t.width);
            if (mine.length < t.width) {
                // one strand over for a pair: the free one beside it
                const pair = this._fpStrandsFor(target, 2, new Set([...this._fpBusy(target, [t], true), ...jobs.flatMap(j => j.strands)]), { at: mine[0] });
                if (!pair) { this._fpSayNoRoom(target, 2, { at: mine[0] }); this._fpRender(); return; }
                jobs.push({ t, cable: target, strands: pair, link: true });
                break;
            }
            jobs.push({ t, cable: target, strands: mine, link: true });
            s += t.width;
        }
        const both = this._fpWithOutputs(jobs);
        if (!both) { this._fpRender(); return; }
        sendClientLog('fiber_plan_group_strands', { cable: target.id, strands, box: b.title }, { area: 'fiber' });
        return this._fpPutLinks(both).then(() => this._fpRender());
    }

    // A fiber drawn from a port and let go on a location (owner,
    // 2026-12-20): through the barrel there when it has one (the link goes
    // on the barrel's fiber to the box), else a new fiber for the link and
    // then a barrel at that location.
    _fpLandAtLocation(fromId, beachId) {
        const st = this._fpState();
        const L = st.layout;
        const d = L.dots.get(fromId);
        if (!d) return;
        const outId = d.out ? fromId : (d.input && d.input.from ? d.input.from.out.id : null);
        const inId = d.out ? this._fpPartner(fromId) : fromId;
        if (!outId) { this._toast(_t('Drag from a processor output, or from a box input a processor feeds.'), true, 4500); return; }
        if (this._fpSayCatRuns(outId)) return;
        if (!inId) return this._fpOpenRunToLocation(outId, null, beachId);
        const [boxId, key] = inId.split(':');
        const b = st.model.byBox.get(boxId);
        const inp = b && b.inputs.find(i => i.key === key);
        if (!inp) return;
        if (this._fpRefuseLocked([b.id])) return;
        const bar = this.fiberPlanBarrels().find(x => (x.beachId || null) === beachId);
        if (bar) {
            const cable = this.getFiberCable(bar.to);
            sendClientLog('fiber_plan_land_barrel', { box: b.title, key, barrel: bar.id }, { area: 'fiber' });
            const was = JSON.stringify(inp.link || null);
            return Promise.resolve(this._fpDropInput(inId, cable)).then(() => {
                const now = ((this.fiberBoxById(b.id) || {}).fiberLinks || {})[key];
                if (!now || JSON.stringify(now) === was) return;
                this._toast(_t('{input} now runs through {barrel} at {place} on {fiber}.', { input: inp.title, barrel: bar.name || _t('the barrel'),
                place: this._fpBeachName(beachId) || _t('no location'), fiber: (cable && cable.name) || _t('its fiber') }), false, 4000);
                this._fpRender();
            });
        }
        if (inp.cable) {
            this._fpOpenAddBarrel(inp.cable.id, beachId);
            return;
        }
        return this._fpOpenRunToLocation(outId, inId, beachId);
    }

    // A processor output dropped on a location (owner, 2026-12-20): the
    // home run from the processor to there (a TAC 24 by default, or one
    // already running there with strands to spare), a barrel at the
    // location, and the fiber on from it to the box - a TAC 4 unless
    // another size is picked - named the way the show names its TACs
    // ("TAC A", "TAC A home run"). The box's input goes on that fiber
    // where the output feeds one; else the far fiber waits, on nothing.
    async _fpOpenRunToLocation(outId, inId, beachId) {
        const st = this._fpState();
        const m = st.model;
        const proc = m.procs.find(p => p.outputs.some(o => o.id === outId));
        const out = proc ? proc.outputs.find(o => o.id === outId) : null;
        const [boxId, key] = inId ? inId.split(':') : [null, null];
        const b = boxId ? m.byBox.get(boxId) : null;
        const inp = b ? b.inputs.find(i => i.key === key) : null;
        if (b && this._fpRefuseLocked([b.id])) return;
        const takenOf = (id) => { const s = new Set(); for (const x of this._fpAllBarrels().filter(y => y.from === id)) this._fpBarrelMap(x).forEach(n => s.add(n)); return s; };
        const usedBy = new Set();
        for (const bb of m.boxes) for (const i of bb.inputs) if (i.cable) usedBy.add(i.cable.id);
        const into = new Set(this.fiberPlanBarrels().map(x => x.to));
        // a home run here already: one a barrel at this location runs from
        const homes = this.getFiberCables().filter(c => !this._fpIsSnake(c) && !usedBy.has(c.id) && !into.has(c.id)
            && this.fiberPlanBarrels().some(x => x.from === c.id && (x.beachId || null) === beachId));
        const need = inId ? this._fpTakes(inId).width : 1;
        const names = await this._fpNames();
        const base = names.tac || 'TAC';
        const where = this._fpBeachName(beachId) || _t('this location');
        const way = { output: proc ? `${proc.name} ${out ? out.title || '' : ''}` : _t('This output'), place: where, box: b ? b.title : '', input: inp ? inp.title : '' };
        const body = `<p class="fp-muted">${b ? _h('{output} runs to {place}, then on to {box} {input}.', way) : _h('{output} runs to {place}.', way)}</p>`
            + `<div class="fp-h">${_h('Home run, processor to {place}', { place: where })}</div><div class="fp-qks">${homes.map((c, i) => this._fpQk('home', c.id, c.name || c.id, i === 0, `${this.fiberCableShortKind(c)} · ${_t('{n} free', { n: this._fpPositions(c).length - takenOf(c.id).size })}`)).join('')}`
            + this._fpFiberPicks('home', [12, 24, 48], 4, homes.length ? '' : 'tac-24', true) + `</div>`
            + `<div class="fp-h">${_h('Break out at {place} to', { place: where })}</div><div class="fp-qks">${this._fpFiberPicks('out', [4, 8, 12], need, 'tac-4')}${this._fpQk('out', 'none', _t('No breakout'), false, _t('home run straight on'))}</div>`
            + `<div class="fp-grid3"><div><label class="fp-label" for="fp-run-name">${_h('Breakout name')}</label><input id="fp-run-name" type="text" class="fp-input" value="${esc(base)}"></div>`
            + `<div><label class="fp-label" for="fp-run-home">${_h('Home run name')}</label><input id="fp-run-home" type="text" class="fp-input" value="${esc(`${base} home run`)}"></div><div></div></div>`;
        const modal = this._fpModal(_t('Run to {place}', { place: where }), body, _t('Make the run'), (mm) => {
            const home = this._fpPick(mm, 'home') || 'new-tac-24';
            const outPick = this._fpPick(mm, 'out') || 'tac-4';
            const name = mm.querySelector('#fp-run-name').value.trim();
            const homeName = mm.querySelector('#fp-run-home').value.trim();
            const made = (before) => this.getFiberCables().find(c => !before.has(c.id));
            const make = (body2) => { const before = new Set(this.getFiberCables().map(c => c.id)); return this.createFiberCable(body2, this._fpAct('New Fiber Cable')).then(() => made(before)); };
            const link = b && inp && !inp.cable ? `${b.id}:${key}` : null;
            // the box's input on the fiber made for it
            const land = (c) => { const t = link && c && this._fpTakes(link); return t ? this._fpPutLinks([{ t, cable: c, strands: this.fiberStrandPositions(c).slice(0, t.width), link: true }]) : null; };
            sendClientLog('fiber_plan_run_to_location', { beachId, home, out: outPick, box: b ? b.title : null }, { area: 'fiber' });
            const homeP = home.startsWith('new-')
                ? make({ ...this._fpPickFiber(home.slice(4)).body, ...(homeName ? { name: homeName } : {}) })
                : Promise.resolve(this.getFiberCable(home));
            return homeP.then((hc) => {
                if (!hc) return;
                if (outPick === 'none') {
                    return home.startsWith('new-') ? land(hc) : link ? this._fpDropInput(link, hc) : null;
                }
                const { body: outBody, strands: n } = this._fpPickFiber(outPick);
                const taken = takenOf(hc.id), fs = [];
                for (const s of this._fpPositions(hc)) if (fs.length < n && !taken.has(s)) fs.push(s);
                if (fs.length < n) { this._toast(_t('{fiber} has no {n} strands left.', { fiber: hc.name || _t('The home run'), n }), true, 5000); return; }
                return make({ ...outBody, ...(name ? { name } : {}) }).then(async (bc) => {
                    if (!bc) return;
                    await land(bc);
                    const list = [...this.fiberPlanBarrels()];
                    const ids = this._fpBarrelIds(list);
                    let i = ids.size + 1;
                    while (ids.has(`bar${i}`)) i++;
                    const bar = { id: `bar${i}`, from: hc.id, to: bc.id, beachId: beachId || null };
                    if (Number(hc.strands) !== n || taken.size) bar.fromStrands = fs;
                    return this._fpSaveBarrels([...list, bar], 'Add Barrel');
                });
            }).then(() => (link ? this._fpOutputsFollow([link]) : null)).then(() => this._fpRender());
        }, true);
        // the names follow the breakout's kind until they are typed over
        let auto = base;
        modal.addEventListener('fp-pick', (ev) => {
            if (ev.detail.group !== 'out' || ev.detail.value === 'none') return;
            const next = names[this._fpPickFiber(ev.detail.value).body.kind] || auto;
            const out = modal.querySelector('#fp-run-name'), run = modal.querySelector('#fp-run-home');
            if (out.value === auto) out.value = next;
            if (run.value === `${auto} home run`) run.value = `${next} home run`;
            auto = next;
        });
    }

    // Delete fibers (owner, 2026-12-20): the selected one, or every one
    // picked with the box or shift, goes at once - an undo step each, no
    // warning. Each takes its links and its barrels with it.
    _fpDeleteCables(ids) {
        const st = this._fpState();
        const cables = ids.map(id => this.getFiberCable(id)).filter(Boolean);
        if (!cables.length) return;
        const snakes = cables.every(c => this._fpIsSnake(c));
        // a fiber that a locked screen's box runs on stays
        if (this._fpRefuseLocked(cables.flatMap(c => this._fpBoxesOfRun(c.id, this._fpPositions(c))))) return;
        const go = () => {
            sendClientLog('fiber_plan_delete_cables', { cables: cables.map(c => c.name || c.id) }, { area: 'fiber' });
            const act = `Delete ${snakes ? 'Cat Snake' : 'Fiber'}${cables.length > 1 ? 's' : ''}`;
            const saved = new Set(this.fiberPlanEnds().map(e => e.out)), gone = new Set(cables.map(c => c.id));
            const before = new Map(this._fpRunOutputs().filter(r => !saved.has(r.out) || gone.has(r.cable)).map(r => [r.out, r]));
            let chain = Promise.resolve();
            cables.forEach((c, i) => { chain = chain.then(() => this._processorRequest(`/api/fiber-cables/${encodeURIComponent(c.id)}`, 'DELETE', undefined, this._fpAct(act))); });
            return chain.then(() => {
                // (what is left of a run it was in is not its output's)
                const was = this._fpLifted(), { stay, off } = this._fpCutOutputs(before, (r, b) => gone.has(b.cable) || was.some(l => l.out === r.out));
                return stay.length || off.length ? this._fpSaveEnds([...this.fiberPlanEnds(), ...stay], act, [...was, ...off]) : null;
            }).then(() => {
                for (const c of cables) st.multi.delete(`cab:${c.id}`);
                if (st.selected && st.selected.kind === 'cable' && ids.includes(st.selected.id)) st.selected = null;
                this._fpRender();
                this._toast(cables.length > 1 ? (snakes ? _t('{n} Cat snakes deleted. Undo brings them back.', { n: cables.length }) : _t('{n} fibers deleted. Undo brings them back.', { n: cables.length }))
                : _t('{name} deleted. Undo brings it back.', { name: cables[0].name || _t('Fiber') }), false, 4000);
            });
        };
        // no warning, one or many: Undo brings them back;
        // one undo step however many
        return this._fpGesture(null, go);
    }

    // Add fiber (owner, 2026-12-20): a fiber on nothing, named the show's
    // next of its kind, to wire from its dots; a TAC's ends are set in the
    // side panel once it is selected.
    _fpAddLooseFiber(pick) {
        const { body, label } = this._fpPickFiber(pick);
        return this._fpAddLoose(body, label);
    }

    _fpAddLoose(body, label) {
        const st = this._fpState();
        sendClientLog('fiber_plan_add_loose', { kind: body.kind, strands: body.strands || null }, { area: 'fiber' });
        return this._fpGesture(null, () => this._fpNewFiber(body, `Add ${label}`)).then((made) => {
            if (!made) return;
            st.selected = { kind: 'cable', id: made.id };
            st.expanded.add(`cab:${made.id}`);
            this._fpRender();
            this._toast(this._fpAddedText({ ...made, name: made.name || label }), false, 4500);
        });
    }

    // ---- duplicate, copy and paste --------------------------------------------
    //
    // On this tab the three are the fibers' (a fiber moved here and the
    // Duplicate key copied the screen picked on another tab, seen nowhere).
    // A copy is the cable as it is, with nothing of what the original is
    // used for: no link, output or barrel, no bad strand or strand name.

    // Copy, Paste or Duplicate asked for by its key or by the Edit menu:
    // true where this tab is up and so answered it, whatever is picked.
    // `held`: the key's own repeats, which copy nothing more.
    _fpEdit(action, held = false) {
        const st = this._fpState();
        if (!st.active || !['copy', 'paste', 'duplicate'].includes(action)) return false;
        const modal = document.getElementById('fp-modal-host');
        if (held || (modal && modal.childElementCount)) return true;
        if (action === 'paste') {
            if (st.clip && st.clip.from.length) this._fpCopies(() => this._fpClipped(), 'Paste Fiber');
            else this._toast(_t('Copy a fiber first, then paste it.'), false, 4000);
            return true;
        }
        if (action === 'duplicate') {
            // (read when its turn comes: pressed twice, the second copies
            // what the first made)
            this._fpCopies(() => this._fpCopySource(), 'Duplicate Fiber');
            return true;
        }
        const from = this._fpCopySource();
        if (from.length) {
            st.clip = { from, unit: this.cableUnit() };
            sendClientLog('fiber_plan_copy', { cables: from.map(s => s.id) }, { area: 'fiber' });
        } else this._toast(_t('Click a fiber first, then copy it.'), false, 4000);
        return true;
    }

    // What to copy: the fibers picked, or the one right-clicked where it is
    // not one of them. [{ id, body }], the body as the server makes a cable.
    _fpCopySource(cableId = null) {
        const picked = this._fpPickedCables();
        const ids = cableId && !picked.includes(cableId) ? [cableId] : picked;
        return ids.map(id => {
            const c = this.getFiberCable(id), body = { kind: c.kind, copyOf: c.name || '' };
            const keep = this._fpIsSnake(c) ? ['copper', 'strands'] : ['labels', 'subunits', 'connector', 'duplex', 'polarity', 'breakouts', 'mode', 'strands'];
            for (const k of keep) if (c[k] != null) body[k] = c[k];
            if (c.ft != null) body.ft = c.ft;
            return { id, body: JSON.parse(JSON.stringify(body)) };
        });
    }

    // What Paste makes, in a show that may be another than it was copied in:
    // a length in feet means nothing in a show in meters, so it stays behind.
    _fpClipped() {
        const { from, unit } = this._fpState().clip;
        if (unit === this.cableUnit()) return from;
        return from.map(s => { const body = { ...s.body }; delete body.ft; return { id: s.id, body }; });
    }

    _fpDuplicateItem(cableId) {
        const n = this._fpCopySource(cableId).length;
        return ['duplicate', n > 1 ? _t('Duplicate ({n} cables)', { n }) : _t('Duplicate')];
    }

    // Copies of `source` ([{ id, body }], or what gives them), one undo step
    // however many: each under its original, picked as they land. One press
    // after another, never two at once.
    _fpCopies(source, action) {
        const st = this._fpState();
        const go = async () => {
            const from = typeof source === 'function' ? source() : source;
            if (!from.length) { this._toast(_t('Click a fiber first, then duplicate it.'), false, 4000); return; }
            const made = [];
            await this._fpGesture(null, async () => {
                for (const s of from) {
                    const c = await this._fpNewFiber(s.body, action);
                    if (c) made.push({ id: c.id, from: s.id });
                }
                if (made.length) this._fpPlaceCopies(made);
            });
            if (!made.length) return;
            sendClientLog('fiber_plan_duplicate', { action, from: made.map(m => m.from), made: made.map(m => m.id) }, { area: 'fiber' });
            st.picks.clear();
            st.multi.clear();
            st.selected = made.length === 1 ? { kind: 'cable', id: made[0].id } : null;
            if (made.length > 1) made.forEach(m => st.multi.add(`cab:${m.id}`));
            made.forEach(m => st.expanded.add(`cab:${m.id}`));
            this._fpRender();
            const c = this.getFiberCable(made[0].id);
            this._toast(made.length > 1 ? _t('{n} copies added. Nothing is patched to them yet.', { n: made.length }) : this._fpAddedText(c), false, 4500);
        };
        st.copying = (st.copying || Promise.resolve()).then(go, go);
        return st.copying;
    }

    _fpAddedText(c) {
        const name = c.name || _t('Fiber');
        if (!this._fpIsSnake(c)) return _t('{name} added. Drag from one of its dots to a box input to put a link on it.', { name });
        const m = this._fpState().model;
        return (m ? m.boxes : []).some(b => b.box.copperLinks) ? _t('{name} added. Drag from one of its channels to an XD input, or from an output to it.', { name })
            : _t('{name} added. It runs to an XD, and this show has none yet.', { name });
    }

    // Inside the gesture that made them (made: [{ id, from }]): each copy
    // straight under its original, at the first height where it is on
    // nothing. All else keeps its place. One pasted with its original gone
    // stands where any new fiber does.
    _fpPlaceCopies(made) {
        const st = this._fpState(), g = st.gesture;
        if (!g || !g.at) return;
        this._fpRender();
        const F = this._fpFolded(), all = this._fpFieldRects(F);
        const size = new Map((F ? F.cables : []).map(c => [`cab:${c.cable.id}`, c]));
        const GAP = 26;       // (room for the heading over a fiber on nothing)
        const fresh = new Set(made.map(m => `cab:${m.id}`));
        const taken = [...all.values()].filter(r => r.kind !== 'zone' && !fresh.has(r.key));
        for (const m of made) {
            const key = `cab:${m.id}`, over = all.get(`cab:${m.from}`), was = size.get(`cab:${m.from}`), c = size.get(key);
            if (!c) continue;
            let x = c.x, y = c.y;
            if (over && was) {
                x = was.x;
                y = over.y + over.h + GAP;
                for (let hit = true; hit;) {
                    hit = taken.find(r => x < r.x + r.w && r.x < x + c.w && y < r.y + r.h + GAP && r.y < y + c.room + GAP);
                    if (hit) y = hit.y + hit.h + GAP;
                }
            }
            g.at.set(key, { x: Math.round(x), y: Math.round(y) });
            taken.push({ x, y, w: c.w, h: c.room });
        }
    }

    // Other fiber: every kind, strand count and end, with its name and
    // length, for a size the buttons don't have.
    _fpOpenOtherFiber() {
        const modal = this._fpModal(_t('New fiber'), `<div class="fp-new">${this._fpNewFiberForm(12)}</div>`, _t('Make fiber'), (m) => {
            const body = this._fpReadNewFiber(m);
            return this._fpAddLoose(body, this._fpPickLabel(body.kind, body.strands));
        }, true);
        this._fpWireNewFiber(modal);
    }

    // A picked fiber (FIBER_PICKS): what to ask the server for, what it
    // reads as and how many strands it has.
    _fpPickFiber(pick) {
        if (FIBER_PICK_FIXED[pick]) return { body: { kind: pick }, label: FIBER_PICK_FIXED[pick][0], strands: FIBER_PICK_FIXED[pick][1] };
        const [kind, n] = String(pick).split('-');
        const strands = Number(n);
        return { body: { kind, strands, ...(kind === 'tac' ? { connector: 'LC duplex' } : {}) }, label: this._fpPickLabel(kind, strands), strands };
    }

    _fpPickLabel(kind, strands) {
        return FIBER_PICK_FIXED[kind] ? FIBER_PICK_FIXED[kind][0] : `${kind.toUpperCase()} ${strands}`;
    }

    // The buttons of a window that makes a fiber: TACs of `sizes`, then the
    // other kinds, those with at least `need` strands.
    _fpFiberPicks(group, sizes, need, def, make = false) {
        const picks = [...sizes.map(n => `tac-${n}`), ...FIBER_PICKS.filter(p => !p.startsWith('tac-'))];
        return picks.map(p => [p, this._fpPickFiber(p)]).filter(([, f]) => f.strands >= need)
            .map(([p, f]) => this._fpQk(group, make ? `new-${p}` : p, make ? _t('+ New {kind}', { kind: f.label }) : f.label, p === def, '')).join('');
    }

    // Put a processor, a box or a barrel at a location (null: none). It
    // leaves the place it stood in, for one at the new location.
    _fpPlace(what, id, beachId) {
        const st = this._fpState();
        let done = null;
        if (this._fpUnitBeach(what, id) !== (beachId || null)) this._fpUnplace(this._fpUnitKey(what, id), ...(what === 'proc' ? [`proc:${id}:backup`] : []));
        if (what === 'barrel') {
            const list = this.fiberPlanBarrels().map(b => (b.id === id ? { ...b, beachId } : b));
            done = this._fpSaveBarrels(list, 'Move Barrel', this._fpOpenBarrels().map(b => (b.id === id ? { ...b, beachId } : b)));
        } else if (what === 'proc') {
            const p = st.model.procs.find(q => q.key === id);
            if (!p || p.backup) { this._toast(_t('A backup unit stands where its main processor does.'), false, 4000); return; }
            done = this._processorRequest(`/api/processors/${p.id}`, 'PUT', { beachId }, this._fpAct('Set Processor Location'));
        } else if (what === 'box') {
            const b = st.model.byBox.get(id);
            const url = b && this._fiberBoxUrl(b.box);
            if (!url) return;
            if ((b.beachId || null) === beachId) return;
            done = this._processorRequest(url, 'PUT', { beachId }, this._fpAct('Set Box Beach'));
        }
        sendClientLog('fiber_plan_place', { what, id, beachId }, { area: 'fiber' });
        return done;
    }

    // How many strands a drag from this dot takes (_fpTakes): a port's own
    // link, a barrel's one strand, and a fiber's strand as the toolbar says
    // until it is over a port.
    _fpDragWidth(id) {
        const st = this._fpState();
        const d = st.layout.dots.get(id);
        if (d && (d.out ? this._fpOutCat(d.out) : this._fpLinkCat(d.input))) return 1;
        if (d) return d.out ? this._fpTakesOut(id).width : this._fpTakes(id).width;
        if (this._fpIsSnake((st.layout.cdots.get(id) || {}).cable)) return 1;
        return id.startsWith('cab:') && this.fiberPlanSettings().autoPatch.mode === 'duplex' ? 2 : 1;
    }

    // While a dot is dragged, the dot it pairs with glows.
    _fpShowDragHints(id) {
        const partner = this._fpPartner(id);
        if (!partner) return;
        const el = document.querySelector(`[data-fp-dot="${CSS.escape(partner)}"]`);
        if (el) el.classList.add('fp-dot-hint');
    }

    // The dot a dot is fixed to by the hardware: an output's box input,
    // an input's output.
    _fpPartner(id) {
        const st = this._fpState();
        const d = st.layout && st.layout.dots.get(id);
        if (!d) return null;
        if (d.out) return d.out.boxId ? `${d.out.boxId}:${d.out.linkKey}` : null;
        return d.input && d.input.from ? d.input.from.out.id : null;
    }

    _fpConnect(a, b) {
        const st = this._fpState();
        const da = st.layout.dots.get(a), db = st.layout.dots.get(b);
        if (!da || !db) return;
        const outId = da.out ? a : db.out ? b : null;
        const inId = da.input ? a : db.input ? b : null;
        if (!outId || !inId) {
            this._toast(_t('Drag from a processor output to a box input.'), true, 4000);
            return;
        }
        const partner = this._fpPartner(outId);
        if (partner !== inId) {
            const d = st.layout.dots.get(outId);
            const hangs = partner ? st.layout.dots.get(partner) : null;
            const why = hangs
                ? _t("{output} on {processor} feeds {box} {input}. To feed another box from it, move the box onto that output in the Data tab's hardware tray.",
                    { output: d.out.title, processor: d.proc.name, box: hangs.box.title, input: hangs.input.title })
                : _t("No box hangs on {output} of {processor} yet. Put one there in the Data tab's hardware tray first.", { output: d.out.title, processor: d.proc.name });
            this._toast(why, true, 7000);
            return;
        }
        this._fpOpenAddFiber(outId, inId);
    }

    // ---- toolbar -----------------------------------------------------------

    _fpSyncToolbar() {
        const s = this.fiberPlanSettings().autoPatch;
        const sw = document.getElementById('fp-auto-on');
        if (sw) { sw.setAttribute('aria-checked', String(s.on)); sw.classList.toggle('on', s.on); }
        document.querySelectorAll('[data-fp-tool^="mode-"]').forEach(b => {
            b.classList.toggle('on', b.getAttribute('data-fp-tool') === `mode-${s.mode}`);
        });
        const live = document.querySelector('[data-fp-chip="live"]');
        const st = this._fpState();
        if (live) live.classList.toggle('on', st.live);
        ['strands', 'screens'].forEach(k => {
            const c = document.querySelector(`[data-fp-chip="${k}"]`);
            if (c) c.classList.toggle('on', !!st.show[k]);
        });
    }

    _fpTool(tool) {
        const st = this._fpState();
        if (FIBER_PICKS.includes(tool)) { this._fpAddLooseFiber(tool); return; }
        if (tool === 'other-fiber') { this._fpOpenOtherFiber(); return; }
        if (tool === 'cat-snake') { this._fpOpenNewSnake(); return; }
        if (tool === 'add-fiber') {
            const sel = st.selected;
            if (sel && sel.kind === 'link') {
                const [boxId, key] = sel.id.split(':');
                const inp = (st.model.byBox.get(boxId) || { inputs: [] }).inputs.find(i => i.key === key);
                if (inp && inp.from) { this._fpOpenAddFiber(inp.from.out.id, sel.id); return; }
            }
            const first = this._fpUnpatched()[0];
            if (first) this._fpOpenAddFiber(first.inp.from.out.id, `${first.b.id}:${first.inp.key}`);
            else this._toast(_t('Every box input has a fiber. Drag from an output to a box to change one.'), false, 4000);
        } else if (tool === 'patch-screen') {
            this._fpOpenPatchScreen();
        } else if (tool === 'add-location') {
            this._fpAddLocation();
        } else if (tool === 'add-barrel') {
            this._fpOpenAddBarrel(st.selected && st.selected.kind === 'cable' ? st.selected.id : null);
        } else if (tool === 'locations') {
            st.selected = { kind: 'locations', id: 'all' };
            this._fpRender();
        } else if (tool === 'fibers') {
            st.selected = { kind: 'fibers', id: 'all' };
            this._fpRender();
        } else if (tool === 'phone') {
            this._fpPatchOnPhone();
        } else if (tool === 'auto-on') {
            const now = this.fiberPlanSettings().autoPatch;
            this._fpSaveSettings({ autoPatch: { on: !now.on } }).then(() => {
                this._fpSyncToolbar();
                if (!now.on) this._fpAutoPatchAll();
            });
        } else if (tool && tool.startsWith('mode-')) {
            this._fpSaveSettings({ autoPatch: { mode: tool.slice(5) } }).then(() => this._fpSyncToolbar());
        }
    }

    // Patch on a phone (app-fiber-phone.js): the QR code for `cableId`, or
    // the fiber selected, or the show's first, with every other fiber of the
    // show in the dialog's list. A Cat snake has no strands to patch.
    _fpPatchOnPhone(cableId = null) {
        const sel = this._fpState().selected;
        const first = cableId || (sel && sel.kind === 'cable' ? sel.id : null);
        const ids = this.getFiberCables().filter(c => c && !this.fiberCableIsSnake(c)).map(c => c.id);
        if (!ids.length) { this._toast(_t('No fibers yet. Add a fiber first, then patch it from a phone.'), false, 4000); return; }
        this.openFiberPhoneDialog(ids.includes(first) ? [first, ...ids.filter(id => id !== first)] : ids);
    }

    // ---- free placement ---------------------------------------------------

    // Move every unit by the offset it was dragged to: a location carries
    // the units in it, then each unit its own; a location then grows to
    // hold its units wherever they went.
    //
    // Where the show keeps each unit's place (L.at, _fpPlaces), every unit
    // stands there, whatever the automatic arrangement would do with it
    // now, and only one with no place yet gets an automatic one, in clear
    // space (_fpApplyPlaces).
    _fpApplyPositions(L) {
        const pos = L.off || {};
        const off = (k) => pos[k] || null;
        const shiftProc = (blk, dx, dy) => {
            blk.x += dx; blk.y += dy;
            for (const o of blk.p.outputs) { const d = L.dots.get(o.id); if (d) { d.x += dx; d.y += dy; } }
        };
        const shiftBox = (blk, dx, dy) => {
            blk.x += dx; blk.y += dy; blk.mid.x += dx; blk.mid.y += dy; blk.dotX += dx;
            for (const inp of blk.b.inputs) { const d = L.dots.get(`${blk.b.id}:${inp.key}`); if (d) { d.x += dx; d.y += dy; } }
        };
        const shiftBar = (k, dx, dy) => { k.node.x += dx; k.node.y += dy; };
        const members = (z) => ({
            procs: L.procs.filter(k => (k.p.beachId || '') === z.beachId && z.kind === 'zone'),
            boxes: L.boxes.filter(k => k.b && k.inZone === z.beachId && z.kind === 'mid' && !k.down === !z.down),
            bars: L.barrels.filter(k => (k.bar.beachId || '') === z.beachId && z.kind === 'mid' && !z.down),
        });
        const zones = [...L.zones.map(z => Object.assign(z, { kind: 'zone' })), ...L.mids.map(z => Object.assign(z, { kind: 'mid' }))];
        if (L.at) this._fpApplyPlaces(L, zones, members, { shiftProc, shiftBox, shiftBar });
        // (a location paper sets past the barrels, and its boxes, keep where
        // paper puts them: a move on the tab was from where the tab had them)
        for (const z of zones) {
            const o = z.down ? null : off(`zone:${z.beachId || '-'}`) || (z.kind === 'mid' ? off(z.beachId || '-') : null);
            if (!o) continue;
            const dx = o.dx || 0, dy = o.dy || 0;
            z.x += dx; z.y += dy;
            const m = members(z);
            m.procs.forEach(k => shiftProc(k, dx, dy));
            m.boxes.forEach(k => shiftBox(k, dx, dy));
            m.bars.forEach(k => shiftBar(k, dx, dy));
        }
        for (const k of L.procs) { const o = off(`proc:${k.p.key}`); if (o) shiftProc(k, o.dx || 0, o.dy || 0); }
        for (const k of L.boxes) { if (!k.b || k.down) continue; const o = off(`box:${k.b.id}`); if (o) shiftBox(k, o.dx || 0, o.dy || 0); }
        for (const k of L.barrels) { const o = off(`bar:${k.bar.id}`); if (o) shiftBar(k, o.dx || 0, o.dy || 0); }
        // each location holds its units (`base`: the location's own frame,
        // before what stands in it grows it - what its place is kept as)
        let bottom = 0;
        for (const z of zones) {
            const m = members(z);
            z.base = { x: z.x, y: z.y, w: z.w, h: z.h };
            const rects = [
                ...m.procs.map(k => this._fpUnitRect('proc', k)),
                ...m.boxes.map(k => this._fpUnitRect('box', k)),
                ...m.bars.map(k => this._fpUnitRect('barrel', k)),
            ];
            if (rects.length) {
                const x0 = Math.min(z.x, ...rects.map(r => r.x - 14));
                const y0 = Math.min(z.y, ...rects.map(r => r.y - 32));
                const x1 = Math.max(z.x + z.w, ...rects.map(r => r.x + r.w + 14));
                const y1 = Math.max(z.y + z.h, ...rects.map(r => r.y + r.h + 12));
                Object.assign(z, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
                // a location with barrels is centered on them, always
                // (owner, 2026-12-21): grown out to the same reach each side
                if (z.kind === 'mid' && !z.down && m.bars.length) {
                    const cx = m.bars.reduce((t, k) => t + k.node.x + k.node.w / 2, 0) / m.bars.length;
                    const half = Math.max(cx - z.x, z.x + z.w - cx);
                    z.x = cx - half; z.w = half * 2;
                }
            }
            bottom = Math.max(bottom, z.y + z.h + 18);
        }
        L.drops = L.drops.filter(r => r.kind !== 'zone' && r.kind !== 'mid').concat(zones.map(z => ({ ...z })));
        return bottom;
    }

    // The key a location's frame is kept under: its beach, or for the
    // frames of what stands nowhere, one for each side.
    _fpZoneKey(z) { return `zone:${z.beachId || (z.kind === 'mid' ? '-mid' : '-')}`; }

    // Clear space for a new unit: `rect` where it is if nothing taken
    // (`taken`) is there, else moved as little as it takes - up or down,
    // and for a location (`free`) to a side too. [dx, dy].
    _fpClearShift(rect, taken, free = false, GAP = 14) {
        const hits = (x, y) => taken.some(r => x < r.x + r.w + GAP && r.x < x + rect.w + GAP && y < r.y + r.h + GAP && r.y < y + rect.h + GAP);
        if (!hits(rect.x, rect.y)) return [0, 0];
        const ys = [rect.y], xs = [rect.x];
        for (const r of taken) {
            ys.push(r.y + r.h + GAP, r.y - rect.h - GAP);
            if (free) xs.push(r.x + r.w + GAP, r.x - rect.w - GAP);
        }
        let best = null;
        for (const x of new Set(xs)) for (const y of new Set(ys)) {
            if (y < PAD || x < Math.min(COL.zone, rect.x)) continue;
            const cost = Math.abs(x - rect.x) + Math.abs(y - rect.y);
            if ((best && cost >= best.cost) || hits(x, y)) continue;
            best = { cost, dx: x - rect.x, dy: y - rect.y };
        }
        return best ? [best.dx, best.dy] : [0, 0];
    }

    // One unit put where the show keeps it (`node`, with its own x and y,
    // moved by `shift`), or, with no place yet, in clear space near its
    // automatic one. What it takes up is taken for the next.
    _fpSettle(L, key, rect, shift, node) {
        const p = L.at.get(key);
        if (p) { shift(p.x - node.x, p.y - node.y); return; }
        const [dx, dy] = this._fpClearShift(rect(), L.taken);
        if (dx || dy) shift(dx, dy);
        L.taken.push(rect());
    }

    // The room everything with a kept place takes, before any new unit
    // looks for some: each as it is with its arrow shut, so opening one
    // moves no other.
    _fpNoteTaken(L, model) {
        const at = L.at;
        const put = (key, w, h, up = 0, left = 0, right = 0) => {
            const p = at.get(key);
            if (p) L.taken.push({ x: p.x - left, y: p.y - up, w: w + left + right, h: h + up });
        };
        for (const k of L.procs) put(`proc:${k.p.key}`, Math.max(k.spr.w, (COL.pdot - COL.proc) + 8), k.h0, 22);
        for (const k of L.boxes) if (k.b) put(`box:${k.b.id}`, k.spr.w, k.h0, k.inZone ? 20 : 44, 66);
        // (a barrel with its strands' names on both sides)
        for (const k of L.barrels) put(`bar:${k.bar.id}`, k.node.w, k.node.h, 0, 94, 94);
        for (const s of model.screens) { const z = this._fpScreenSize(s.layer); put(`scr:${s.layer.id}`, z.w, z.h, 20); }
        for (const c of model.cables) if (at.has(`cab:${c.id}`)) { const z = this._fpCableSize(model, c); put(`cab:${c.id}`, z.w, z.room + 24); }
    }

    // The show's own places on the processors, the boxes, the barrels and
    // the locations. A location brings the units in it that have no place
    // of their own yet; a new location stands clear of everything.
    _fpApplyPlaces(L, zones, members, { shiftProc, shiftBox, shiftBar }) {
        const at = L.at;
        const fresh = [], frames = [];
        for (const z of zones) {
            const m = members(z);
            const all = (dx, dy) => { z.x += dx; z.y += dy; m.procs.forEach(k => shiftProc(k, dx, dy)); m.boxes.forEach(k => shiftBox(k, dx, dy)); m.bars.forEach(k => shiftBar(k, dx, dy)); };
            const p = at.get(this._fpZoneKey(z));
            if (!p) { fresh.push({ z, all }); continue; }
            all(p.x - z.x, p.y - z.y);
            if (z.kind === 'mid') {
                z.w = Math.max(Number(p.w) || 0, L.zoneNeed(z.beachId));
                for (const k of m.bars) k.node.x = z.x + (z.w - L.barW) / 2;
            }
            frames.push({ x: z.x, y: z.y, w: z.w, h: z.h });
        }
        for (const { z, all } of fresh) {
            const [dx, dy] = this._fpClearShift(z, [...L.taken, ...frames], z.kind === 'mid');
            all(dx, dy);
            frames.push({ x: z.x, y: z.y, w: z.w, h: z.h });
        }
        for (const k of L.procs) this._fpSettle(L, `proc:${k.p.key}`, () => ({ ...this._fpUnitRect('proc', k), h: k.h0 + 22 }), (dx, dy) => shiftProc(k, dx, dy), k);
        for (const k of L.barrels) {
            this._fpSettle(L, `bar:${k.bar.id}`, () => { const r = this._fpUnitRect('barrel', k); return { ...r, x: r.x - 94, w: r.w + 188 }; },
                (dx, dy) => shiftBar(k, dx, dy), { x: k.node.x, y: k.node.y - k.node.h / 2 });
        }
        // (a box on the right leaves room for its screens' names over it)
        for (const k of L.boxes) {
            if (!k.b) continue;
            const up = k.inZone ? 20 : 44;
            this._fpSettle(L, `box:${k.b.id}`, () => ({ ...this._fpUnitRect('box', k), y: k.y - up, h: k.h0 + up }), (dx, dy) => shiftBox(k, dx, dy), k);
        }
    }

    // Where every unit on the tab stands now: Map(unitKey -> {x, y}), whole
    // pixels; a location its frame and width (_fpApplyPositions' base).
    // With ports opened, where it stands with them folded (_fpFolded).
    _fpTakePlaces(L = this._fpFolded()) {
        const at = new Map();
        const put = (key, x, y, w) => at.set(key, { x: Math.round(x), y: Math.round(y), ...(w ? { w: Math.round(w) } : {}) });
        if (!L) return at;
        for (const z of [...L.zones, ...L.mids]) { const b = z.base || z; put(this._fpZoneKey(z), b.x, b.y, z.kind === 'mid' ? b.w : 0); }
        for (const k of L.procs) put(`proc:${k.p.key}`, k.x, k.y);
        for (const k of L.boxes) if (k.b) put(`box:${k.b.id}`, k.x, k.y);
        for (const k of L.barrels) put(`bar:${k.bar.id}`, k.node.x, k.node.y - k.node.h / 2);
        for (const k of L.screens) put(`scr:${k.s.layer.id}`, k.x, k.y);
        for (const c of L.cables) put(`cab:${c.cable.id}`, c.x, c.y);
        return at;
    }

    // ---- room for opened ports ----------------------------------------------
    //
    // A processor, a box or a fiber with its ports opened by its arrow is taller than
    // the place it keeps. All that stands under it moves down by as much as
    // it grew, and is back as they are folded. Nothing of that is a place:
    // the show keeps each unit where it stands with every port folded, so
    // opening saves nothing and takes no undo step.

    // (a fiber its first link left open grew nothing, _fpKeepOpen)
    _fpPortsOpen() {
        const st = this._fpState();
        return !this._fpPrint && [...st.expanded].some(k => !st.kept.has(k));
    }

    // The layout with every opened processor, box and fiber folded.
    _fpFolded(model = this._fpState().model) {
        const st = this._fpState();
        if (!this._fpPortsOpen() || !model) return st.layout;
        const open = st.expanded;
        st.expanded = new Set([...open].filter(k => st.kept.has(k)));
        try { return this._fpLayout(model); } finally { st.expanded = open; }
    }

    // What an opened unit grew by, and how tall it stood folded: as it was
    // when its arrow opened it, till its arrow folds it. A patch on it while
    // it is open fills more of its ports, so it would grow by less - and
    // what stands under it would move. (`n`: its ports; with more or fewer
    // of them it is measured again.)
    _fpOpenedBy(key, blk, n) {
        const st = this._fpState();
        if (!st.expanded.has(key) || st.kept.has(key)) return null;
        const was = st.opened.get(key);
        if (was && was.n === n && was.show === this._projectEpoch) return was;
        if (blk.h <= blk.h0) return null;
        const now = { n, show: this._projectEpoch, h0: blk.h0, px: blk.h - blk.h0 };
        st.opened.set(key, now);
        return now;
    }

    // Every unit of a layout with the location that holds it (`z`).
    _fpRoomUnits(L) {
        const zone = (list, id) => list.find(z => z.beachId === (id || '')) || null;
        const out = [
            ...L.procs.map(k => ({ key: `proc:${k.p.key}`, kind: 'proc', blk: k, z: zone(L.zones, k.p.beachId) })),
            ...L.boxes.filter(k => k.b).map(k => ({ key: `box:${k.b.id}`, kind: 'box', blk: k, z: k.inZone ? zone(L.mids, k.inZone) : null })),
            ...L.barrels.map(k => ({ key: `bar:${k.bar.id}`, kind: 'barrel', blk: k, z: zone(L.mids, k.bar.beachId) })),
            ...L.screens.map(k => ({ key: `scr:${k.s.layer.id}`, kind: 'screen', blk: k, z: null })),
            ...L.cables.map(k => ({ key: `cab:${k.cable.id}`, kind: 'cable', blk: k, z: null })),
        ];
        // (a location with nothing in it stands for itself)
        for (const z of [...L.zones, ...L.mids]) if (!out.some(u => u.z === z)) out.push({ key: this._fpZoneKey(z), kind: 'zone', blk: z, z });
        return out;
    }

    // How far down each unit and location goes: Map(unitKey -> px). `grown`
    // Map(unitKey -> px) is what each opened one grew by, `by` a move
    // tried on some units first, Map(unitKey -> {dx, dy}). A location goes
    // with its units, as far as all of them do.
    _fpRoomFor(L, grown, by = null) {
        const list = this._fpRoomUnits(L).map(u => {
            const r = this._fpUnitRect(u.kind, u.blk), m = (by && by.get(u.key)) || { dx: 0, dy: 0 };
            const was = grown.has(u.key) && this._fpState().opened.get(u.key);
            const more = u.kind === 'proc' || u.kind === 'box' || u.kind === 'cable' ? u.blk.h - (was || u.blk).h0 : 0;
            return { key: u.key, z: u.z, x: r.x + m.dx, w: r.w, y: r.y + m.dy, end: r.y + m.dy + r.h - more, down: 0 };
        }).sort((a, b) => a.y - b.y);
        const out = new Map(), zones = new Map();
        list.forEach((b, i) => {
            for (const a of list.slice(0, i)) {
                const down = a.down + (grown.get(a.key) || 0);
                if (down > b.down && b.y >= a.end - 2 && a.x < b.x + b.w && b.x < a.x + a.w) b.down = down;
            }
            if (b.down) out.set(b.key, b.down);
            if (b.z) zones.set(b.z, Math.min(b.down, zones.has(b.z) ? zones.get(b.z) : Infinity));
        });
        for (const [z, down] of zones) if (down) out.set(this._fpZoneKey(z), down);
        return out;
    }

    // Where each location's one "+ barrel" stands: under its last barrel, or at the head of one
    // with none; under everything there where a box is in the way. The
    // location grows to hold it. How far down they reach.
    _fpPlaceAdds(L) {
        let bottom = 0;
        for (const z of L.mids) {
            const bars = L.barrels.filter(k => (k.bar.beachId || '') === z.beachId);
            const boxes = L.boxes.filter(k => k.b && k.inZone === z.beachId).map(k => this._fpUnitRect('box', k));
            const w = L.barW + 16;
            const last = bars.reduce((a, k) => (!a || k.node.y + k.node.h / 2 > a.node.y + a.node.h / 2 ? k : a), null);
            const add = last ? { x: last.node.x - 8, y: last.node.y + last.node.h / 2 + (last.bar.name ? 22 : 4), w, h: ADD_H }
                : { x: z.x + (z.w - w) / 2, y: z.y + 38, w, h: ADD_H };
            const hit = (r) => add.x < r.x + r.w && r.x < add.x + add.w && add.y < r.y + r.h && r.y < add.y + add.h;
            if (boxes.some(hit)) add.y = Math.max(add.y, ...boxes.map(r => r.y + r.h + 4));
            z.add = add;
            z.h = Math.max(z.h, add.y + add.h + 8 - z.y);
            const drop = L.drops.find(r => r.kind === 'mid' && r.beachId === z.beachId);
            if (drop) drop.h = Math.max(drop.h, z.h);
            bottom = Math.max(bottom, z.y + z.h + 18);
        }
        return bottom;
    }

    // A fiber that stands open covers nothing under it, and nothing under it
    // ever moves for a patch: where the lines its ends' names add have no
    // room, it keeps to its strands' height with the names on one line
    // (`tight`), and its arrow sits as low as it can (`tagY`), over its own
    // edge if it must.
    _fpFitOpen(L) {
        const open = L.cables.filter(c => c.flat != null);
        if (!open.length) return;
        const units = this._fpRoomUnits(L).filter(u => u.kind !== 'zone').map(u => ({ blk: u.blk, r: this._fpUnitRect(u.kind, u.blk) }));
        for (const c of open) {
            // the top of the first unit under it
            const next = Math.min(Infinity, ...units.filter(({ blk, r }) => blk !== c && r.y > c.y + c.flat / 2 && r.x < c.x + c.w && c.x < r.x + r.w).map(u => u.r.y));
            if (c.y + c.h + 22 <= next) continue;
            if (c.h > c.flat) { c.h = c.flat; c.tight = true; }
            c.tagY = Math.min(c.y + c.h + 3, next - 18);
        }
    }

    // Makes the room in a layout just laid out; how far down it reaches.
    // During a drag it stays as it was when the drag began.
    _fpMakeRoom(L) {
        L.room = new Map();
        L.grown = new Map();
        if (this._fpPrint) return 0;
        const grew = (key, blk, n) => { const o = this._fpOpenedBy(key, blk, n); if (o) L.grown.set(key, o.px); };
        for (const k of L.procs) grew(`proc:${k.p.key}`, k, k.p.outputs.length);
        for (const k of L.boxes) if (k.b) grew(`box:${k.b.id}`, k, k.b.inputs.length);
        // (an opened fiber, its spare strands shown, takes more room too)
        for (const c of L.cables) grew(`cab:${c.cable.id}`, c, this._fpSlots(c.cable));
        if (!L.grown.size) return 0;
        const lm = this._fpState().liveMove;
        L.room = lm && lm.room ? lm.room : this._fpRoomFor(L, L.grown);
        const units = this._fpRoomUnits(L);
        for (const { key, kind, blk } of units) {
            const dy = L.room.get(key) || 0;
            if (!dy) continue;
            if (kind === 'barrel') { blk.node.y += dy; continue; }
            blk.y += dy;
            const dots = kind === 'proc' ? blk.p.outputs.map(o => o.id) : kind === 'box' ? blk.b.inputs.map(i => `${blk.b.id}:${i.key}`) : [];
            for (const id of dots) { const d = L.dots.get(id); if (d) d.y += dy; }
            if (kind === 'box') { blk.mid.y += dy; if (blk.hdr) blk.hdr.y += dy; }
        }
        // each location holds its units where they are now
        const zones = [...L.zones, ...L.mids];
        for (const z of zones) {
            const rects = units.filter(u => u.z === z && u.blk !== z).map(u => this._fpUnitRect(u.kind, u.blk));
            if (!rects.length) continue;
            const y = z.base.y + (L.room.get(this._fpZoneKey(z)) || 0);
            z.y = Math.min(y, ...rects.map(r => r.y - 32));
            z.h = Math.max(y + z.base.h, ...rects.map(r => r.y + r.h + 12)) - z.y;
        }
        L.drops = L.drops.filter(r => r.kind !== 'zone' && r.kind !== 'mid').concat(zones.map(z => ({ ...z })));
        return Math.max(...units.map(u => { const r = this._fpUnitRect(u.kind, u.blk); return r.y + r.h; }), ...zones.map(z => z.y + z.h)) + 18;
    }

    // The arrangement with `keys` let go (dx, dy) from where they are drawn.
    // With ports opened, the places that draw them right there: one that
    // still stands under them keeps out of the room they take, one dragged
    // out from under them no longer does.
    _fpLetGo(keys, dx, dy) {
        const L = this._fpState().layout, F = this._fpFolded();
        const at = this._fpTakePlaces(F);
        if (!L || !L.grown.size) return this._fpShifted(at, keys, dx, dy);
        const held = [...this._fpWithMembers(keys)];
        let room = L.room, by = null;
        for (let i = 0; i < 4; i++) {
            const now = i < 3 ? room : new Map();       // (let go on the opened ports: it goes under them)
            by = new Map(held.map(k => [k, { dx, dy: dy + (L.room.get(k) || 0) - (now.get(k) || 0) }]));
            const next = this._fpRoomFor(F, L.grown, by);
            if (held.every(k => (next.get(k) || 0) === (now.get(k) || 0))) break;
            room = next;
        }
        for (const [k, m] of by) { const p = at.get(k); if (p) at.set(k, { ...p, x: p.x + m.dx, y: p.y + m.dy }); }
        return at;
    }

    // Lining up while a unit is dragged: it, or the group moved together,
    // snaps its edges and its middle to those of the units near it, and a
    // thin line shows what it met. Alt (Option on a Mac) places it freely.
    _fpLatchBase(keys) {
        const rects = this._fpFieldRects();
        const held = this._fpWithMembers(keys);
        const mine = [...held].map(k => rects.get(k)).filter(r => r && r.kind !== 'zone');
        if (!mine.length) return null;
        const x0 = Math.min(...mine.map(r => r.x)), y0 = Math.min(...mine.map(r => r.y));
        const x1 = Math.max(...mine.map(r => r.x + r.w)), y1 = Math.max(...mine.map(r => r.y + r.h));
        const others = [...rects.values()].filter(r => r.kind !== 'zone' && !held.has(r.key));
        // the strand dots of the fibers moved and of the fibers and barrel
        // rows near them: strands lock level, so a wire runs straight across
        const ownYs = [], theirs = [];
        const L = this._fpState().layout;
        for (const [, d] of (L && L.cdots) || []) {
            const own = d.cable && held.has(`cab:${d.cable.id}`);
            if (own) ownYs.push(d.y); else if (d.cable || d.barrel) theirs.push({ y: d.y, x: d.x });
        }
        return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, others, strandYs: ownYs, strandTo: theirs };
    }

    _fpLatch(drag, dx, dy, on) {
        const st = this._fpState(), b = drag.latch;
        st.guides = [];
        if (!on || !b || drag.what === 'zone') return { dx, dy };
        const tol = 8 / (st.zoom || 1);
        // (a unit taken back to where it was stays exactly there)
        if (Math.abs(dx) < tol && Math.abs(dy) < tol) return { dx, dy };
        const at = { x: b.x + dx, y: b.y + dy, w: b.w, h: b.h };
        const best = (axis) => {
            const [p, len] = axis === 'x' ? ['x', 'w'] : ['y', 'h'];
            let pick = null;
            for (const o of b.others) {
                for (const m of [at[p], at[p] + at[len] / 2, at[p] + at[len]]) for (const n of [o[p], o[p] + o[len] / 2, o[p] + o[len]]) {
                    const d = n - m;
                    if (Math.abs(d) <= tol && (!pick || Math.abs(d) < Math.abs(pick.d))) pick = { d, at: n, o };
                }
            }
            return pick;
        };
        const px = best('x');
        // strands level with another's first (a wire runs straight across),
        // else edges and middles
        let py = null;
        if (b.strandYs && b.strandYs.length) {
            for (const m of b.strandYs) for (const n of b.strandTo) {
                const d = n.y - (m + dy);
                if (Math.abs(d) <= tol && (!py || Math.abs(d) < Math.abs(py.d))) py = { d, at: n.y, strand: true, x: n.x };
            }
        }
        if (!py) py = best('y');
        const out = { dx: dx + (px ? px.d : 0), dy: dy + (py ? py.d : 0) };
        const g = { x: b.x + out.dx, y: b.y + out.dy, w: b.w, h: b.h };
        if (px) st.guides.push({ x: px.at, y0: Math.min(g.y, px.o.y), y1: Math.max(g.y + g.h, px.o.y + px.o.h) });
        if (py && py.strand) st.guides.push({ y: py.at, x0: Math.min(g.x, py.x), x1: Math.max(g.x + g.w, py.x) });
        else if (py) st.guides.push({ y: py.at, x0: Math.min(g.x, py.o.x), x1: Math.max(g.x + g.w, py.o.x + py.o.w) });
        return out;
    }

    _fpClearGuides() {
        const st = this._fpState();
        st.guides = [];
        document.querySelectorAll('#fp-stage .fp-guide').forEach(n => n.remove());
    }

    _fpDrawGuides() {
        const st = this._fpState(), stage = document.getElementById('fp-stage');
        if (!stage) return;
        stage.querySelectorAll('.fp-guide').forEach(n => n.remove());
        for (const g of st.guides || []) {
            const n = document.createElement('div');
            n.className = 'fp-guide';
            const css = g.x != null ? { left: `${g.x}px`, top: `${g.y0}px`, width: '1px', height: `${g.y1 - g.y0}px` } : { left: `${g.x0}px`, top: `${g.y}px`, width: `${g.x1 - g.x0}px`, height: '1px' };
            Object.assign(n.style, css);
            stage.appendChild(n);
        }
    }

    // What moves with these units: a location takes along everything in it.
    _fpWithMembers(keys) {
        const L = this._fpState().layout;
        const out = new Set(keys);
        for (const z of L ? [...L.zones, ...L.mids] : []) {
            if (!out.has(this._fpZoneKey(z))) continue;
            if (z.kind === 'zone') L.procs.filter(k => (k.p.beachId || '') === z.beachId).forEach(k => out.add(`proc:${k.p.key}`));
            else {
                L.boxes.filter(k => k.b && k.inZone === z.beachId).forEach(k => out.add(`box:${k.b.id}`));
                L.barrels.filter(k => (k.bar.beachId || '') === z.beachId).forEach(k => out.add(`bar:${k.bar.id}`));
            }
        }
        return out;
    }

    // Move `keys` by (dx, dy) on a copy of `at`.
    _fpShifted(at, keys, dx, dy) {
        const out = new Map(at);
        for (const k of this._fpWithMembers(keys)) { const p = at.get(k); if (p) out.set(k, { ...p, x: p.x + dx, y: p.y + dy }); }
        return out;
    }

    // The room each unit takes, with the words drawn over and under it: a
    // fiber's "2 spare" button and the heading over the loose ones, a
    // barrel's strand names. Map unitKey -> {key, kind, x, y, w, h}.
    _fpFieldRects(L = this._fpState().layout, model = this._fpState().model) {
        const out = new Map();
        const put = (key, kind, r) => out.set(key, { key, kind, ...r });
        for (const z of [...L.zones, ...L.mids]) put(this._fpZoneKey(z), 'zone', { x: z.x, y: z.y, w: z.w, h: z.h });
        for (const k of L.procs) put(`proc:${k.p.key}`, 'proc', this._fpUnitRect('proc', k));
        for (const k of L.boxes) if (k.b) put(`box:${k.b.id}`, 'box', this._fpUnitRect('box', k));
        for (const k of L.barrels) {
            const r = this._fpUnitRect('barrel', k);
            put(`bar:${k.bar.id}`, 'barrel', { x: r.x - 92, y: r.y, w: r.w + (k.bar.to ? 184 : 92), h: r.h + (k.bar.name ? 16 : 0) + 22 });
        }
        for (const c of L.cables) {
            const over = L.looseHead && L.looseHead.of === c ? 20 : 0;
            const used = model ? this._fpUsedStrands(model, c.cable) : new Set();
            const n = this._fpSlots(c.cable);
            const spare = this._fpIsSnake(c.cable) && n <= 6 ? 0 : n - used.size;
            put(`cab:${c.cable.id}`, 'cable', { x: c.x, y: c.y - over, w: c.w, h: c.h + over + (spare > 0 && used.size ? 22 : 0) });
        }
        for (const k of L.screens) put(`scr:${k.s.layer.id}`, 'screen', this._fpUnitRect('screen', k));
        return out;
    }

    // Units just let go: one that landed on another settles clear of it
    // (the group goes together by as much as the first needs), and nothing
    // else gives way. `at` is the arrangement they were let go into.
    _fpSettled(at, keys) {

        // (with ports opened the room made for them already keeps units apart)
        const L = this._fpState().layout;
        if (!L || L.grown.size) return at;
        const F = this._fpFolded();
        const was = this._fpTakePlaces(F);
        const rects = this._fpFieldRects(F);
        const moved = this._fpWithMembers(keys);
        const others = [...rects.values()].filter(r => r.kind !== 'zone' && !moved.has(r.key));
        for (const key of keys) {
            const r = rects.get(key), a = at.get(key), b = was.get(key);
            if (!r || r.kind === 'zone' || !a || !b) continue;
            const now = { x: r.x + a.x - b.x, y: r.y + a.y - b.y, w: r.w, h: r.h };
            const [sx, sy] = this._fpClearShift(now, others, false, 0);
            if (!sx && !sy) continue;
            const out = new Map(at);
            for (const k of moved) { const p = out.get(k); if (p) out.set(k, { ...p, x: Math.round(p.x + sx), y: Math.round(p.y + sy) }); }
            return out;
        }
        return at;
    }

    // A unit going to another place in the plan (a location) lets go of
    // where it stood, inside the gesture that takes it there.
    _fpUnplace(...keys) {
        const g = this._fpState().gesture;
        if (g && g.at) keys.forEach(k => g.at.delete(k));
    }

    // A unit's box on the stage (stage px): its picture and name, a
    // processor out to its ports.
    _fpUnitRect(kind, blk) {
        const head = blk.head || 22, u = this._fpU();
        if (kind === 'proc') return { x: blk.x, y: blk.y - head, w: Math.max(blk.spr.w, (COL.pdot - COL.proc) + 8), h: blk.h + head };
        if (kind === 'box') return { x: Math.min(blk.x, blk.dotX - 8), y: blk.y - (blk.hdr ? 44 : 20) * u, w: blk.x + blk.spr.w - Math.min(blk.x, blk.dotX - 8), h: blk.h + (blk.hdr ? 44 : 20) * u };
        if (kind === 'barrel') return { x: blk.node.x, y: blk.node.y - blk.node.h / 2, w: blk.node.w, h: blk.node.h };
        if (kind === 'screen') return { x: blk.x, y: blk.y - 20, w: blk.w, h: blk.h + 20 };
        if (kind === 'cable') return { x: blk.x, y: blk.y, w: blk.w, h: blk.h };
        return { x: blk.x, y: blk.y, w: blk.w, h: blk.h };
    }

    // Every unit drawn now: [{key, kind, id, rect}].
    _fpUnits(L = this._fpState().layout) {
        if (!L) return [];
        const out = [];
        for (const k of L.procs) out.push({ key: `proc:${k.p.key}`, kind: 'proc', id: k.p.key, rect: this._fpUnitRect('proc', k) });
        for (const k of L.boxes) if (k.b) out.push({ key: `box:${k.b.id}`, kind: 'box', id: k.b.id, rect: this._fpUnitRect('box', k) });
        for (const k of L.barrels) out.push({ key: `bar:${k.bar.id}`, kind: 'barrel', id: k.bar.id, rect: this._fpUnitRect('barrel', k) });
        for (const k of (L.screens || [])) out.push({ key: `scr:${k.s.layer.id}`, kind: 'screen', id: String(k.s.layer.id), rect: this._fpUnitRect('screen', k) });
        for (const c of (L.cables || [])) out.push({ key: `cab:${c.cable.id}`, kind: 'cable', id: c.cable.id, rect: this._fpUnitRect('cable', c) });
        for (const z of [...L.zones, ...L.mids]) if (z.beachId) out.push({ key: `zone:${z.beachId}`, kind: 'zone', id: z.beachId, rect: { x: z.x, y: z.y, w: z.w, h: z.h } });
        return out;
    }

    _fpUnitKey(kind, id) {
        return kind === 'proc' ? `proc:${id}` : kind === 'box' ? `box:${id}` : kind === 'barrel' ? `bar:${id}` : kind === 'cable' ? `cab:${id}` : kind === 'screen' ? `scr:${id}` : `zone:${id}`;
    }

    // Move units by (dx, dy) stage px and keep it. Only they move (owner,
    // 2026-12-20: dragging one box must not move the others).
    // `settle`: let go with the pointer, so what it landed on is cleared.
    _fpMoveUnits(keys, dx, dy, settle = false) {
        if (!keys.length || (!dx && !dy)) return;
        const at = this._fpLetGo(keys, dx, dy);
        this._fpSavePositions(settle ? this._fpSettled(at, keys) : at);
        sendClientLog('fiber_plan_move_units', { count: keys.length }, { area: 'fiber' });
        this._fpRender();
    }

    // Line the selected units up on one edge or center, or space them evenly.
    _fpAlign(how) {
        const st = this._fpState();
        // (lined up as they stand with every port folded)
        const units = this._fpUnits(this._fpFolded()).filter(u => st.multi.has(u.key));
        if (units.length < 2) return;
        const picked = new Set(units.map(u => u.key));
        let at = this._fpTakePlaces();
        const r = units.map(u => u.rect);
        const L0 = Math.min(...r.map(q => q.x)), R0 = Math.max(...r.map(q => q.x + q.w));
        const T0 = Math.min(...r.map(q => q.y)), B0 = Math.max(...r.map(q => q.y + q.h));
        const CX = units.reduce((a, u) => a + u.rect.x + u.rect.w / 2, 0) / units.length;
        const CY = units.reduce((a, u) => a + u.rect.y + u.rect.h / 2, 0) / units.length;
        const delta = new Map();
        const move = (u, dx, dy) => {
            const d0 = delta.get(u.key) || { dx: 0, dy: 0 };
            delta.set(u.key, { dx: d0.dx + dx, dy: d0.dy + dy });
            // a location takes along what is in it, less what is picked too
            const keys = [...this._fpWithMembers([u.key])].filter(k => k === u.key || !picked.has(k));
            for (const k of keys) { const p = at.get(k); if (p) at.set(k, { ...p, x: Math.round(p.x + dx), y: Math.round(p.y + dy) }); }
        };
        if (how === 'space-v' || how === 'space-h') {
            const v = how === 'space-v';
            const list = [...units].sort((a, b) => (v ? a.rect.y - b.rect.y : a.rect.x - b.rect.x));
            const total = list.reduce((a, u) => a + (v ? u.rect.h : u.rect.w), 0);
            const gap = ((v ? B0 - T0 : R0 - L0) - total) / (list.length - 1);
            let at = v ? T0 : L0;
            for (const u of list) {
                move(u, v ? 0 : at - u.rect.x, v ? at - u.rect.y : 0);
                at += (v ? u.rect.h : u.rect.w) + Math.max(gap, 12);
            }
        } else {
            for (const u of units) {
                const q = u.rect;
                if (how === 'left') move(u, L0 - q.x, 0);
                if (how === 'right') move(u, R0 - (q.x + q.w), 0);
                if (how === 'center') move(u, CX - (q.x + q.w / 2), 0);
                if (how === 'top') move(u, 0, T0 - q.y);
                if (how === 'bottom') move(u, 0, B0 - (q.y + q.h));
                if (how === 'middle') move(u, 0, CY - (q.y + q.h / 2));
            }
        }
        if (['left', 'right', 'center', 'top', 'bottom', 'middle'].includes(how)) {
            // lined up on one line, units that now sit on each other are
            // set apart along it, with the words drawn over and under them
            // (a middle align must not stack barrels)
            const F = this._fpFieldRects(this._fpFolded());
            const across = how === 'top' || how === 'bottom' || how === 'middle';   // lined in a row: spread them sideways
            const now = units.map(u => {
                const b = F.get(u.key) || { x: u.rect.x, y: u.rect.y, w: u.rect.w, h: u.rect.h };
                const d = delta.get(u.key) || { dx: 0, dy: 0 };
                return { u, x: b.x + d.dx, y: b.y + d.dy, w: b.w, h: b.h };
            }).sort((a, b) => across ? a.x - b.x : a.y - b.y);
            let edge = null;
            for (const n of now) {
                if (edge != null) {
                    const pos = across ? n.x : n.y;
                    if (pos < edge + 14) { const by = edge + 14 - pos; move(n.u, across ? by : 0, across ? 0 : by); n.x += across ? by : 0; n.y += across ? 0 : by; }
                }
                edge = across ? n.x + n.w : n.y + n.h;
            }
            // and clear of the units that were not picked, up or down
            const rest = [...F.values()].filter(r => r.kind !== 'zone' && !this._fpWithMembers(picked).has(r.key));
            for (const n of now) {
                const [, sy] = this._fpClearShift({ x: n.x, y: n.y, w: n.w, h: n.h }, rest, false, 4);
                if (sy) move(n.u, 0, sy);
            }
        }
        if (how === 'reset') {
            // back where the plan puts them; with every unit picked, the
            // plan's own arrangement whole (no place kept at all)
            for (const k of this._fpWithMembers(picked)) at.delete(k);
            if (![...at.keys()].some(k => !k.startsWith('zone:-'))) at = new Map();
        }
        this._fpSavePositions(at, how === 'reset' ? 'Reset Positions' : 'Align in Fiber Plan');
        sendClientLog('fiber_plan_align', { how, count: units.length }, { area: 'fiber' });
        this._fpRender();
    }

    // The bar over the canvas while two or more units are picked.
    _fpRenderAlignBar() {
        const st = this._fpState();
        const host = document.getElementById('fp-canvas');
        if (!host) return;
        let bar = document.getElementById('fp-align');
        const n = st.multi ? st.multi.size : 0;
        if (n < 2) { if (bar) bar.remove(); return; }
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'fp-align';
            host.appendChild(bar);
            bar.addEventListener('click', (e) => {
                const b = e.target.closest('[data-fp-align]');
                if (b) this._fpAlign(b.getAttribute('data-fp-align'));
            });
        }
        const b = (how, label, tip) => `<button type="button" data-fp-align="${how}" title="${tip}">${label}</button>`;
        const space = esc(_tc('Space', 'spread evenly'));
        bar.innerHTML = `<span>${_h('{n} picked', { n })}</span>`
            + b('left', `⇤ ${_h('Left')}`, _h('Line up their left edges')) + b('center', `↔ ${_h('Center')}`, _h('Line up their centers, side to side'))
            + b('right', `${_h('Right')} ⇥`, _h('Line up their right edges')) + b('top', `⤒ ${_h('Top')}`, _h('Line up their tops'))
            + b('middle', `↕ ${_h('Middle')}`, _h('Line up their middles, top to bottom')) + b('bottom', `⤓ ${_h('Bottom')}`, _h('Line up their bottoms'))
            + b('space-v', `☰ ${space}`, _h('Space them evenly, top to bottom')) + b('space-h', `⫼ ${space}`, _h('Space them evenly, side to side'))
            + b('reset', _h('Reset'), _h('Put them back where the plan puts them'));
    }

    // A fiber's dots: one per strand (owner, 2026-12-20).
    _fpSlots(cable) {
        const n = Number(cable && cable.strands) || 2;
        return Math.max(1, Math.min(144, n));
    }

    // The strand numbers the tab draws and patches a fiber by: 1 up, and an
    // 8 fiber MTP's 1-4 and 9-12, as everywhere in the app (mtp-polarity.js
    // MTP_BASE8_POSITIONS). A strand's dot is its number less one,
    // cab:<fiber>:<side>:8 for strand 9.
    _fpPositions(cable) { return cable ? fiberPositionsFor(cable.kind, cable.strands) : []; }

    // The y of a strand's dot on a bubble (its row among the strands shown).
    _fpSlotY(bub, strand) {
        const list = bub.shown || [];
        let i = list.indexOf(strand);
        if (i < 0) i = Math.max(0, list.findIndex(s => s > strand));
        const n = Math.max(1, list.length);
        return bub.y + 7 + (Math.min(i, n - 1) + 0.5) * ((bub.h - 14) / n);
    }

    // The strands of a fiber something is on: its own links', its outputs',
    // and those a barrel is on at either end of it.
    _fpUsedStrands(model, cable) {
        const used = new Set();
        const bars = this.fiberPlanBarrels().filter(b => b.from === cable.id);
        for (const e of this.fiberPlanEnds()) if (e.cable === cable.id) e.strands.forEach(s => used.add(Number(s)));
        // (one run's sheet shows only the strands that run is on)
        for (const b of this._fpRunSel ? this._fpOpenBarrels() : this._fpAllBarrels()) {
            if (b.from === cable.id) this._fpBarrelMap(b).forEach(s => used.add(Number(s)));
            if (b.to === cable.id) this._fpBarrelLands(b).forEach(s => used.add(Number(s)));
        }
        for (const b of model.boxes) {
            for (const inp of b.inputs) {
                if (!inp.cable) continue;
                const st = ((inp.link && inp.link.strands) || []).map(Number);
                if (inp.cable.id === cable.id) st.forEach(s => used.add(s));
                for (const bar of bars) {
                    if (bar.to !== inp.cable.id) continue;
                    const map = this._fpBarrelMap(bar), lands = this._fpBarrelLands(bar);
                    st.forEach(s => { const up = map[lands.indexOf(s)]; if (up) used.add(up); });
                }
            }
        }
        return used;
    }

    // The strands a bubble shows: all, or only those in use while its ▸
    // is shut (owner, 2026-12-20, to save room). A fiber nothing is on
    // shows them all.
    // A long name (a route) wraps in the fiber's box: the extra height its
    // added lines take (owner, 2026-12-20: "Backstage ↔ ..." was cut off).
    _fpNameExtra(cable, w, model) {
        const nameLines = Math.min(4, wrapLines(cable.name || '', Math.max(8, Math.floor((w - 18) / 8.4))));
        return (nameLines - 1) * 17 + this._fpRouteExtra(cable, w, model);
    }

    // The names of its two ends' part of that.
    _fpRouteExtra(cable, w, model) {
        const route = this._fpRouteName(cable.id, model);
        if (!route || route === cable.name) return 0;
        const [a, b] = route.split(' ↔ ');
        const per = Math.max(8, Math.floor((w - 18) / 6.6));
        return (wrapLines(a, per) + 1 + wrapLines(b, per)) * 13 + 6;
    }

    // The route under the fiber's name: one end, a short blocky up/down
    // arrow on its own line, the other end. `flat`: on
    // one line, in a box with no room to grow (_fpFitOpen).
    _fpRouteHtml(cable, model, flat = false) {
        const route = this._fpRouteName(cable.id, model);
        if (!route || route === cable.name) return '';
        if (flat) return `<em class="fp-rline fp-rflat">${esc(route)}</em>`;
        const [a, b] = route.split(' ↔ ');
        const to = _tc('to', 'from one end to the other');
        return `<em class="fp-rline">${esc(a)}<i class="fp-ud" role="img" aria-label="${esc(to)}"></i>${esc(b)}</em>`;
    }

    // A fiber with nothing on it shows every strand, and its first link does
    // not fold it: it is an opened one from then on, till its arrow folds
    // it, and as tall as it was (`kept`, _fpCableSize). One made and patched
    // in one gesture never stood open.
    _fpKeptOpen(id) {
        const st = this._fpState(), key = `cab:${id}`;
        return !this._fpPrint && st.kept.has(key) && st.expanded.has(key);
    }

    _fpKeepOpen(model) {
        const st = this._fpState();
        if (st.bare && st.bare.show !== this._projectEpoch) {
            for (const key of st.kept) st.expanded.delete(key);
            st.kept.clear();
            st.bare = null;
        }
        const was = st.bare ? st.bare.ids : new Set();
        const ids = new Set();
        for (const c of model.cables) {
            const key = `cab:${c.id}`;
            // (a snake that never folds has no arrow to leave open)
            if (this._fpIsSnake(c) && this._fpSlots(c) <= 6) continue;
            const bare = !this._fpUsedStrands(model, c).size;
            if (bare) { if (!st.gesture || was.has(c.id)) ids.add(c.id); }
            else if (was.has(c.id)) { st.expanded.add(key); st.kept.add(key); }
        }
        st.bare = { show: this._projectEpoch, ids };
    }

    _fpShownStrands(model, cable, folded = false) {
        const all = fiberPositionsFor(cable.kind, this._fpSlots(cable));
        if (!this._fpPrint && !folded && this._fpState().expanded.has(`cab:${cable.id}`)) return all;
        // a Cat snake's few channels are all shown, free ones to drag from
        if (all.length <= 6 && this._fpIsSnake(cable)) return all;
        const taken = this._fpUsedStrands(model, cable);
        const used = all.filter(s => taken.has(s));
        return used.length ? used : all;
    }

    // A barrel's strands of its home run, and the strands of the next fiber
    // they meet, one for each ([] for an open barrel): fiber-strands.js. The
    // first lands on strand 1, or further along when another barrel already
    // runs onto the first strands (owner, 2026-12-20: take the open strands
    // of a fiber).
    _fpBarrelMap(bar) { return fiberBarrelMap(bar, this.getFiberCable(bar.to), this.getFiberCable(bar.from)); }

    _fpBarrelLands(bar) { return fiberBarrelLands(bar, this.getFiberCable(bar.to), this.getFiberCable(bar.from)); }

    // The strands of a fiber no barrel runs onto, no output is patched to,
    // no box sits on and no barrel leaves from.
    _fpDownFree(cableId, ignoreBarId) {
        const c = this.getFiberCable(cableId);
        const free = new Set();
        if (!c) return free;
        const taken = new Set();
        for (const b of this._fpAllBarrels()) {
            if (b.id === ignoreBarId) continue;
            if (b.to === cableId) this._fpBarrelLands(b).forEach(s => taken.add(s));
            if (b.from === cableId) this._fpBarrelMap(b).forEach(s => taken.add(Number(s)));
        }
        for (const e of this.fiberPlanEnds()) if (e.cable === cableId) e.strands.forEach(s => taken.add(Number(s)));
        const m = this._fp && this._fp.model;
        if (m) for (const b of m.boxes) for (const i of b.inputs) {
            if (i.cable && i.cable.id === cableId) ((i.link && i.link.strands) || []).forEach(s => taken.add(Number(s)));
        }
        for (const s of this._fpPositions(c)) if (!taken.has(s)) free.add(s);
        return free;
    }

    // The strands of a fiber a box is patched to with nothing feeding them,
    // that open barrel `bar` is for: those of box input `inId` where the
    // drag goes on to one, else those of the boxes its outputs feed (every
    // box waiting there where no output is on it yet). Another box's are
    // never taken.
    _fpLinkedUnfed(cableId, bar = null, inId = null) {
        const out = new Set();
        const m = this._fp && this._fp.model;
        if (!m) return out;
        const fed = new Set();
        for (const b of this._fpAllBarrels()) {
            if (b.to === cableId && !(bar && b.id === bar.id)) this._fpBarrelLands(b).forEach(s => fed.add(Number(s)));
        }
        const ends = this.fiberPlanEnds();
        for (const e of ends) if (e.cable === cableId) e.strands.forEach(s => fed.add(Number(s)));
        const outs = new Set(bar ? this._fpOutsInto(bar) : []);
        for (const b of m.boxes) for (const i of b.inputs) {
            if (!i.cable || i.cable.id !== cableId) continue;
            if (inId ? `${b.id}:${i.key}` !== inId : outs.size && i.from && !outs.has(i.from.out.id)) continue;
            ((i.link && i.link.strands) || []).forEach(s => { if (!fed.has(Number(s))) out.add(Number(s)); });
        }
        return out;
    }

    // The outputs whose signal comes in on a barrel's strands, back through
    // every barrel before it.
    _fpOutsInto(bar) {
        const outs = [];
        let cable = bar.from, strands = this._fpBarrelMap(bar).map(Number);
        for (const seen = new Set(); cable && strands.length && !seen.has(cable);) {
            seen.add(cable);
            for (const e of this.fiberPlanEnds()) if (e.cable === cable && e.strands.some(s => strands.includes(Number(s)))) outs.push(e.out);
            const up = this.fiberPlanBarrels().find(b => b.to === cable && this._fpBarrelLands(b).some(s => strands.includes(Number(s))));
            if (!up) break;
            const map = this._fpBarrelMap(up).map(Number), lands = this._fpBarrelLands(up).map(Number);
            strands = strands.filter(s => lands.includes(s)).map(s => map[lands.indexOf(s)]);
            cable = up.from;
        }
        return outs;
    }

    // First strand of a run of `n` free strands on the fiber, or 0.
    _fpFreeRun(cableId, n, ignoreBarId) {
        const free = this._fpDownFree(cableId, ignoreBarId);
        const have = this._fpPositions(this.getFiberCable(cableId));
        for (let i = 0; i + n <= have.length; i++) {
            if (have.slice(i, i + n).every(x => free.has(x))) return have[i];
        }
        return 0;
    }

    // A strand of a fiber traced back through the drawn barrels to where it
    // starts: [{ k, up, s }] from the processor side, `k` the drawn barrel,
    // `up` the strand of its home run, `s` the strand it meets on the next
    // fiber. [] where no barrel runs into it. (Each hop of a run over two
    // or more barrels is drawn, so the output's wire starts on the first
    // fiber.)
    _fpHops(L, cableId, strand) {
        const hops = [];
        const seen = new Set();
        let cab = cableId, s = strand;
        while (!seen.has(cab)) {
            seen.add(cab);
            const k = L.barrels.find(x => x.bar.to === cab && this._fpBarrelLands(x.bar).includes(s));
            if (!k || !k.up) break;
            const up = this._fpBarrelMap(k.bar)[this._fpBarrelLands(k.bar).indexOf(s)];
            hops.unshift({ k, up, s });
            cab = k.bar.from; s = up;
        }
        return hops;
    }

    // How wide a barrel is drawn: room for the word on it.
    _fpBarrelBoxW() {
        const words = [_t('BARREL'), _t('COUPLER'), _t('SAME BARREL'), _t('SAME COUPLER')];
        if (this._fpPrint) return Math.max(64, ...words.map(w => this._fpTextW(w, 7, 800) + 22));
        return lrdI18n.lang() === 'en' ? 64 : Math.max(64, ...words.map(w => Math.ceil(this._fpTextW(w, 7.5, 800) + w.length * 0.5 + 12)));
    }

    // The barrels a drawn barrel record takes, each over the rows it joins:
    // [{ y0, y1, shared, word }] (fiberBarrelShares' rule: a barrel each
    // row, every row on one coupler where an MTP or opticalCON meets
    // another; `shared` where another record at the place counts it).
    _fpBarrelUnits(k) {
        const count = this.fiberBarrelPull(k.bar);
        if (!count) {
            return this._fpBarrelMap(k.bar).map((f, i) => { const y = this._fpBarrelRowY(k, i + 1); return { y0: y, y1: y, shared: false, word: _t('BARREL') }; });
        }
        return count.units.map(u => {
            const shared = u.owner !== k.bar.id;
            const one = count.per === 'cable';
            return {
                y0: this._fpBarrelRowY(k, Math.min(...u.rows) + 1),
                y1: this._fpBarrelRowY(k, Math.max(...u.rows) + 1),
                shared, word: shared ? (one ? _t('SAME COUPLER') : _t('SAME BARREL')) : one ? _t('COUPLER') : _t('BARREL'),
            };
        });
    }

    _fpBarrelRowY(k, toStrand) {
        const rows = Math.max(1, this._fpBarrelMap(k.bar).length);
        const i = Math.min(rows - 1, Math.max(0, toStrand - 1));
        return k.node.y - k.node.h / 2 + 5 + (i + 0.5) * ((k.node.h - 10) / rows);
    }

    // "A1 Blue": the strand's buffer tube letter past 12 and its color.
    _fpStrandShort(n, cable) {
        const c = cable || {};
        if (this._fpIsSnake(c)) return this.fiberStrandName(n, c);
        const typed = (c.strandNames || {})[String(n)];
        if (typeof typed === 'string' && typed.trim()) return typed.trim();
        if (c.labels === 'numbers') return String(n);
        const color = this.fiberStrandName ? this.fiberStrandName(((n - 1) % 12) + 1, { ...c, subunits: false, strandNames: {}, labels: 'colors' }).replace(/^\d+\s*/, '') : '';
        if ((Number(c.strands) || 0) > 12) return `${'ABCDEFGHIJKL'[Math.floor((n - 1) / 12)] || ''}${((n - 1) % 12) + 1} ${color}`;
        return `${n} ${color}`;
    }

    // A fiber's dot and a port: the port goes on that fiber, on that dot's
    // strands, and the other end of its link with it.
    _fpCableConnect(cdotId, portId) {
        const L = this._fpState().layout;
        const c = L.cdots && L.cdots.get(cdotId);
        const d = L.dots.get(portId);
        if (!c || !d || !c.cable) return;
        return d.out ? this._fpDropOutput(portId, c.cable, c.slot + 1) : this._fpDropInput(portId, c.cable, c.slot + 1);
    }

    // Where the units stand: the show's own arrangement
    // (project.fiberPlan.layout, owner 2026-12-21: saved with the show, so
    // every computer draws the same), as { at, off }.
    //   at:  Map(unitKey -> {x, y}), each unit's own place, kept from the
    //        first edit or move made on the tab on, so no later edit moves
    //        it; null while the show has none, and the plan lays itself out.
    //   off: {unitKey: {dx, dy}}, how a show from before holds it: a move
    //        from the automatic place. Read as it was, and made places of
    //        its own when the tab is opened (_fpKeepOlderMoves).
    _fpPlaces() {
        const none = { at: null, off: {} };
        // (on paper nothing is where a drag left it: the sheet lays itself
        // out - nothing on anything else, every column aligned, owner
        // 2026-12-21)
        if (this._fpPrint) return none;
        const st = this._fp;
        // a drag under way: the units being moved drawn where the pointer
        // has them (never saved - pointerup clears it first; never on paper)
        const lm = st && st.liveMove;
        if (lm && lm.at) return { at: this._fpShifted(lm.at, lm.keys, lm.dx, lm.dy), off: {} };
        if (st && st.gesture && st.gesture.at) return { at: st.gesture.at, off: {} };
        const saved = this.project && this.project.fiberPlan && this.project.fiberPlan.layout;
        if (!saved || typeof saved !== 'object') return none;
        const at = new Map(), off = {};
        for (const [k, v] of Object.entries(saved)) {
            if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) at.set(k, { ...v });
            else if (v && Number.isFinite(v.dx) && Number.isFinite(v.dy)) off[k] = { dx: v.dx, dy: v.dy };
        }
        return at.size ? { at, off: {} } : { at: null, off };
    }

    // Keep an arrangement with the show: one undo step (`action`), or none
    // of its own inside a gesture that takes one (_fpAct). The tab draws it
    // at once; Undo and Redo wait while the save is out.
    _fpSavePositions(at, action = 'Move in Fiber Plan') {
        const layout = this._fpCleanLayout(at instanceof Map ? Object.fromEntries(at) : at);
        const was = this.project && this.project.fiberPlan;
        if (this.project) {
            const next = { ...(this.project.fiberPlan || {}) };
            if (Object.keys(layout).length) next.layout = layout; else delete next.layout;
            this.project.fiberPlan = next;
        }
        const step = this._fpAct(action);
        const hold = !!step && typeof this._historyWriteOut === 'function';
        if (hold) this._historyWriteOut();
        // one save after another, and only the last one's answer is taken up:
        // two quick moves never put the first back
        const st = this._fpState();
        const n = st.layoutSaves = (st.layoutSaves || 0) + 1;
        const put = () => fetch('/api/project/fiber-plan', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ layout }),
        }).then(r => r.json());
        st.layoutPut = (st.layoutPut || Promise.resolve()).then(put, put);
        return st.layoutPut.then(d => {
            if (n !== st.layoutSaves) return;
            if (d && d.error) { if (this.project) this.project.fiberPlan = was; this._toast(_tError(d), true, 6000); this._fpRender(); return; }
            if (d && d.fiberPlan && this.project) this.project.fiberPlan = d.fiberPlan;
        }).then(() => { if (step) this.saveState(step); }).catch(err => sendClientLog('fiber_plan_layout_failed', { error: String(err) }))
            .finally(() => { if (hold) this._historyWriteLanded(); });
    }

    // An arrangement as the show keeps it: whole pixels, places as they
    // are, and of a show from before only real moves.
    _fpCleanLayout(pos) {
        const out = {};
        for (const [k, v] of Object.entries(pos || {})) {
            if (typeof k !== 'string' || !k || k.length > 200 || !v) continue;
            if (Number.isFinite(v.x) && Number.isFinite(v.y)) {
                out[k] = { x: Math.round(v.x), y: Math.round(v.y), ...(v.w ? { w: Math.round(v.w) } : {}) };
                continue;
            }
            const dx = Math.round(Number(v.dx) || 0), dy = Math.round(Number(v.dy) || 0);
            if (Number.isFinite(dx) && Number.isFinite(dy) && (dx || dy)) out[k] = { dx, dy };
        }
        return out;
    }

    // A show arranged before places were kept as they are holds moves from
    // the automatic layout, which a later edit shifts. Opened on the tab,
    // it is drawn just as it was left, and every unit's place is then kept
    // as drawn: into the show and every undo step of it that holds the same
    // moves, with no step of its own and nothing marked unsaved. Logged.
    _fpKeepOlderMoves() {
        const st = this._fpState();
        const was = this.project && this.project.fiberPlan && this.project.fiberPlan.layout;
        if (!st.manifest || !st.layout || !Object.keys(this._fpPlaces().off).length) return;
        const layout = this._fpCleanLayout(Object.fromEntries(this._fpTakePlaces()));
        const same = JSON.stringify(this._fpCleanLayout(was));
        this.project.fiberPlan = { ...this.project.fiberPlan, layout };
        for (const h of Array.isArray(this.history) ? this.history : []) {
            const plan = h && h.project && h.project.fiberPlan;
            if (plan && plan.layout && JSON.stringify(this._fpCleanLayout(plan.layout)) === same) plan.layout = JSON.parse(JSON.stringify(layout));
        }
        st.sig = this._fpSignature();
        sendClientLog('fiber_plan_places_kept', { units: Object.keys(layout).length }, { area: 'fiber' });
        fetch('/api/project/fiber-plan', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ layout }),
        }).then(r => r.json()).then(d => {
            if (d && d.fiberPlan && this.project) this.project.fiberPlan = d.fiberPlan;
        }).catch(err => sendClientLog('fiber_plan_layout_failed', { error: String(err) }));
    }

    // An arrangement this browser kept for the show before it was saved
    // with the show (lrd.fiberPlan.pos:<show name>): taken once, only where
    // the show has none, into the show and every undo step of it, then let
    // go here. Logged.
    _fpAdoptLocalLayout() {
        const plan = this.project && this.project.fiberPlan;
        if (!this.project || (plan && plan.layout && Object.keys(plan.layout).length)) return;
        const key = `lrd.fiberPlan.pos:${this.project.name || ''}`;
        let local = null;
        try { local = JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) { local = null; }
        const layout = this._fpCleanLayout(local);
        try { localStorage.removeItem(key); } catch (_) { /* private mode */ }
        if (!Object.keys(layout).length) return;
        this.project.fiberPlan = { ...(plan || {}), layout };
        for (const h of Array.isArray(this.history) ? this.history : []) {
            const p = h && h.project;
            if (p && !(p.fiberPlan && p.fiberPlan.layout)) p.fiberPlan = { ...(p.fiberPlan || {}), layout: JSON.parse(JSON.stringify(layout)) };
        }
        sendClientLog('fiber_plan_layout_adopted', { units: Object.keys(layout).length }, { area: 'fiber' });
        fetch('/api/project/fiber-plan', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ layout }),
        }).then(r => r.json()).then(d => {
            if (d && d.fiberPlan && this.project) this.project.fiberPlan = d.fiberPlan;
        }).catch(err => sendClientLog('fiber_plan_layout_failed', { error: String(err) }));
    }

    // A duplex port is two dots, TX over RX, each on a strand of its own
    // (owner, 2026-12-20); a BiDi port is one dot.
    _fpOutDuplex(o, model) {
        const m = model || this._fpState().model;
        if (this._fpOutCat(o)) return false;      // a Cat cable is one plug
        if (o && !o.boxId) return true;   // a trunk nothing hangs on yet (a Helios) is a duplex pair
        const bx = o && o.boxId && m && m.byBox.get(o.boxId);
        return !!(bx && !this._fpLinkBidi(bx.box, o.linkKey));
    }

    _fpInDuplex(inp, b) {
        return !!(inp && !this._fpLinkCat(inp) && b && b.box && !this._fpLinkBidi(b.box, inp.key));
    }

    // Whether a box input stands on a row high enough for a pair, on Cat
    // too: a port keeps its place as it goes on Cat and comes off it.
    _fpInRoomy(inp, b) {
        return !!(inp && b && b.box && !this._fpLinkBidi(b.box, inp.key));
    }

    // Every processor's fiber outputs say Duplex or BiDi (every maker in
    // the catalog runs one or the other on its fiber).
    _fpModeTagged(p) {
        return !!(p && p.proc);
    }

    // A processor's boxes: the ones its outputs feed (its own CVTs).
    _fpProcBoxes(p) {
        if (!p) return [];
        const m = this._fpState().model;
        return m.boxes.filter(b => b.proc && (b.proc === p.proc || b.proc.id === p.id));
    }

    // Duplex | BiDi for a processor's or a box's fiber (owner, 2026-12-20:
    // "set each processor to BiDi or duplex"). BiDi takes 1 strand a link,
    // duplex 2; boxes whose maker offers no BiDi stay duplex.
    _fpFiberSeg(boxes, kind, id) {
        if (!boxes.length) return `<span class="fp-muted">${_h('no boxes')}</span>`;
        // (on Cat every one of them: neither Duplex nor BiDi)
        if (boxes.every(b => this._fpBoxAllCat(b))) return `<span class="fp-muted">${_h('on Cat')}</span>`;
        const can = boxes.filter(b => b.box.bidiAllowed);
        if (!can.length) return `${_h('Duplex')} <span class="fp-muted">${_h('(no BiDi on this gear)')}</span>`;
        const all = can.flatMap(b => b.inputs.filter(i => !this._fpLinkCat(i)).map(i => this._fpLinkBidi(b.box, i.key)));
        const on = all.filter(Boolean).length;
        const mode = on === 0 ? 'duplex' : on === all.length ? 'bidi' : 'mixed';
        const b = (m, label) => `<button type="button" class="${mode === m ? 'on' : ''}" data-fp-act="fiber-mode" data-mode="${m}" data-kind="${kind}" data-id="${esc(id)}">${label}</button>`;
        return `<span class="fp-seg fp-seg-sm">${b('duplex', _h('Duplex'))}${b('bidi', 'BiDi')}</span>`;
    }

    // One link's BiDi: its own switch (per OPT) where it has one, else
    // its box's.
    _fpLinkBidi(box, key) {
        const lb = box && box.linkBidi;
        if (lb && key != null && Object.prototype.hasOwnProperty.call(lb, key)) return !!lb[key];
        return !!(box && box.bidi);
    }

    // A box with a link that runs BiDi, by its own switch or the box's.
    _fpBoxBidi(b) { return b.inputs.some(i => !this._fpLinkCat(i) && this._fpLinkBidi(b.box, i.key)); }

    _fpLinkSeg(b, key) {
        if (!b) return '';
        const on = b.inputs.find(i => i.key === key);
        if (this._fpLinkCat(on)) return `<span class="fp-muted">${esc(this._fpCatWords(on))}</span>`;
        if (!b.box.bidiAllowed) return `<span class="fp-muted">${_h('Duplex')} ${_h('(no BiDi on this gear)')}</span>`;
        const mode = this._fpLinkBidi(b.box, key) ? 'bidi' : 'duplex';
        const id = esc(`${b.id}:${key}`);
        const btn = (m, label) => `<button type="button" class="${mode === m ? 'on' : ''}" data-fp-act="link-mode" data-mode="${m}" data-id="${id}">${label}</button>`;
        return `<span class="fp-seg fp-seg-sm">${btn('duplex', _h('Duplex'))}${btn('bidi', 'BiDi')}</span>`;
    }

    // ---- how many strands a link takes, and which -------------------------
    //
    // One rule for every way of patching (owner, 2026-12-21: "I am set to
    // BiDi and when I drag to the MTP it is dragging two ports"): a drop on
    // a fiber or on one of its strands, a drag through, several at once,
    // the windows, Patch LED screen and Auto patch.
    //
    //   * the toolbar's signal: BiDi, the link becomes BiDi and takes one
    //     strand; Duplex, it becomes Duplex and takes a pair; As set, it
    //     stays what its box, or its own switch, says;
    //   * gear with no BiDi stays Duplex, a pair, and says so (_fpSayPlain);
    //   * an output nothing hangs on yet follows the toolbar where its
    //     maker's gear runs BiDi, else it is a pair (a HELIOS always).

    // The link an output and its box input make: { linkId, outId, b, key,
    // bidi, width, set (its switch has to change), plain (BiDi was asked of
    // gear that has none) }. `signal` in place of the toolbar's.
    _fpTakes(linkId, outId = null, signal = null) {
        const m = this._fpModel();
        const want = signal || this.fiberPlanSettings().autoPatch.mode;
        const [boxId, key] = linkId ? linkId.split(':') : [null, null];
        const b = boxId ? m.byBox.get(boxId) : null;
        const inp = b ? b.inputs.find(i => i.key === key) : null;
        const t = { linkId: inp ? linkId : null, outId: outId || (inp && inp.from ? inp.from.out.id : null), b: inp ? b : null, key, inp, set: false, plain: false };
        if (t.b) {
            const now = this._fpLinkBidi(b.box, key);
            t.bidi = want === 'bidi' ? !!b.box.bidiAllowed : want === 'duplex' ? false : now;
            t.set = t.bidi !== now;
            t.plain = want === 'bidi' && !b.box.bidiAllowed;
        } else {
            const p = m.procs.find(q => q.outputs.some(o => o.id === outId));
            t.bidi = want === 'bidi' && !!(p && p.proc && p.proc.vendor === 'NovaStar');
            t.plain = want === 'bidi' && !t.bidi;
        }
        t.width = t.bidi ? 1 : 2;
        return t;
    }

    // The same for an output: with the box input it feeds, where it feeds one.
    _fpTakesOut(outId, signal = null) {
        const m = this._fpModel();
        for (const p of m.procs) for (const o of p.outputs) if (o.id === outId) return this._fpTakes(o.boxId ? `${o.boxId}:${o.linkKey}` : null, outId, signal);
        return this._fpTakes(null, outId, signal);
    }

    // The strands of `cable` something else holds, for links `ts`: another
    // link, on any leg of its run, a signal, another output's end, and an
    // open barrel. `box` true for a box input, which cannot go on a strand
    // a barrel already takes on to another fiber.
    _fpBusy(cable, ts, box = false) {
        const mine = new Set(ts.map(t => t.linkId).filter(Boolean)), outs = new Set(ts.map(t => t.outId).filter(Boolean));
        const own = new Set(this.fiberPlanEnds().filter(e => outs.has(e.out) && e.cable === cable.id).flatMap(e => e.strands.map(Number)));
        const busy = new Set();
        for (const [s, who] of this.fiberStrandHolders(cable.id)) {
            if (who.box && mine.has(`${who.box.id}:${who.key}`)) continue;
            if (who.barrel && !box && (who.barrel.to || own.has(s))) continue;
            busy.add(s);
        }
        for (const e of this.fiberPlanEnds()) if (e.cable === cable.id && !outs.has(e.out)) e.strands.forEach(s => busy.add(Number(s)));
        return busy;
    }

    // The strands of `cable` a link is on already: its box input's (on any
    // leg of its run) and its output's end, `first` the one looked at first.
    _fpOwnStrands(cable, t, first = 'link') {
        const legs = t.inp && t.inp.link && t.inp.cable ? fiberLinkLegs({ cable: t.inp.cable.id, strands: t.inp.link.strands }, this.fiberLegIndex()) : [];
        const leg = legs.find(l => l.cable === cable.id);
        const end = this.fiberPlanEnds().find(e => e.out === t.outId && e.cable === cable.id);
        const a = leg ? leg.strands.map(Number) : [], z = end ? end.strands.map(Number) : [];
        return first === 'link' ? (a.length ? a : z) : (z.length ? z : a);
    }

    // The strands a link of `width` takes on `cable`, or null where it has
    // none for it. From strand `at` where it was let go on one (a pair:
    // that strand's own, 1-2 or 3-4, where both are free; else the free
    // strand beside it), else the strands it is on already (`prefer`), else
    // the first free: one strand, or a free pair.
    // `only` keeps it to some strands (the ones a barrel lands on). `pair`:
    // the pair `at` is of, where it is another fiber's, met through a barrel.
    _fpStrandsFor(cable, width, busy, { at = null, prefer = [], only = null, from = 0, pair: own = null } = {}) {
        const free = new Set(fiberGoodFree(cable, busy).filter(s => (!only || only.has(s)) && s >= from));
        const all = this.fiberStrandPositions(cable);
        const beside = (n) => {
            const i = all.indexOf(n);
            if (free.has(all[i + 1])) return [n, all[i + 1]];
            return i > 0 && free.has(all[i - 1]) ? [all[i - 1], n] : null;
        };
        if (at != null) {
            if (fiberBadStrands(cable).includes(at)) return null;
            if (width === 1) return [at];
            const mine = own || this._fpPairAt(cable, at);
            return mine && mine.every(s => free.has(s)) ? mine : beside(at);
        }
        const kept = prefer.filter(s => free.has(s));
        if (kept.length >= width) return kept.slice(0, width);
        if (kept.length && beside(kept[0])) return beside(kept[0]);
        const list = all.filter(s => free.has(s));
        if (width === 1) return list.length ? [list[0]] : null;
        const pair = fiberPlugIsDuplex(cable) ? fiberNextGoodPair(cable, new Set(all.filter(s => !free.has(s)))) : null;
        if (pair) return pair;
        const n = list.find(s => free.has(all[all.indexOf(s) + 1]));
        if (n != null) return [n, all[all.indexOf(n) + 1]];
        return list.length > 1 ? list.slice(0, 2) : null;
    }

    // The pair a strand sits in, 1-2, 3-4 and on by the fiber's own numbers
    // (owner, 2026-12-31: "Typically, it should always snap to 1 2"), or null:
    // an odd last strand, or two that go on through different barrels.
    _fpPairAt(cable, n) {
        const pair = fiberStrandPairs(cable).find(p => p.includes(n));
        if (!pair) return null;
        const on = (s) => this._fpAllBarrels().find(b => b.from === cable.id && this._fpBarrelMap(b).map(Number).includes(s)) || null;
        return on(pair[0]) === on(pair[1]) ? pair : null;
    }

    // Why a link found no strands on a fiber, said to the person.
    _fpSayNoRoom(cable, width, { at = null, free = null, links = 1, outputs = 0, need = width } = {}) {
        const fiber = cable.name || _t('That fiber');
        const n = free == null ? 0 : free;
        const names = { fiber, need, strand: at == null ? '' : this._fpStrandShort(at, cable) };
        const say = at != null && fiberBadStrands(cable).includes(at) ? _t('{fiber} strand {strand} is bad. Pick another strand.', names)
            : at != null ? _t('No strand beside {strand} on {fiber} is free, and a Duplex link takes two.', names)
                : n === 0 ? this._fpFullText(cable, fiber) : this._fpFewText(cable, n, links, outputs, names);
        sendClientLog('fiber_plan_no_room', { cable: cable.id, width, at, free: n }, { area: 'fiber' });
        this._toast(say, true, 5000);
    }

    // Every strand of a fiber in use, and too few of them free, each said
    // whole.
    _fpFullText(cable, fiber) {
        return this._fpIsSnake(cable) ? _t('{fiber} is full: every channel is in use.', { fiber }) : _t('{fiber} is full: every strand is in use.', { fiber });
    }

    _fpFewText(cable, n, links, outputs, names) {
        const cat = this._fpIsSnake(cable);
        if (outputs) {
            return cat ? _tn('{fiber} has {n} free channel and these {outputs} outputs need {need}.', '{fiber} has {n} free channels and these {outputs} outputs need {need}.', n, { ...names, outputs })
                : _tn('{fiber} has {n} free strand and these {outputs} outputs need {need}.', '{fiber} has {n} free strands and these {outputs} outputs need {need}.', n, { ...names, outputs });
        }
        if (links > 1) {
            return cat ? _tn('{fiber} has {n} free channel and these {links} links need {need}.', '{fiber} has {n} free channels and these {links} links need {need}.', n, { ...names, links })
                : _tn('{fiber} has {n} free strand and these {links} links need {need}.', '{fiber} has {n} free strands and these {links} links need {need}.', n, { ...names, links });
        }
        return cat ? _tn('{fiber} has {n} free channel and this link needs {need}.', '{fiber} has {n} free channels and this link needs {need}.', n, names)
            : _tn('{fiber} has {n} free strand and this link needs {need}.', '{fiber} has {n} free strands and this link needs {need}.', n, names);
    }

    // ---- a link's two ends on different strands ----------------------------

    // The links that cannot work: the output goes in on one strand of a
    // fiber and the box is on another strand of that same fiber (on any leg
    // of its run: through a barrel, the strand its own runs back to). An end
    // not patched, one on another fiber, copper and a Cat snake are never in
    // it, nor a BiDi strand that is one of its output's pair. Worked out
    // once for each drawing of the plan. [{ linkId, out, name, box, cable,
    // a: the output's strands, z: the box's, through: past a barrel }]
    _fpApart() {
        const st = this._fpState(), m = st.model;
        if (!m) return [];
        if (st.apart && st.apart.of === m) return st.apart.list;
        const ends = new Map(this.fiberPlanEnds().map(e => [e.out, e]));
        const list = [];
        let index = null;
        for (const b of ends.size ? m.boxes : []) for (const inp of b.inputs) {
            const e = inp.from && inp.cable && inp.link && !inp.copper ? ends.get(inp.from.out.id) : null;
            if (!e) continue;
            const here = inp.cable.id === e.cable;
            if (!here && !index) index = this.fiberLegIndex();
            const leg = here ? inp.link : fiberLinkLegs({ cable: inp.cable.id, strands: inp.link.strands }, index).find(l => l.cable === e.cable);
            const a = e.strands.map(Number), z = ((leg && leg.strands) || []).map(Number);
            const [few, many] = a.length <= z.length ? [a, z] : [z, a];
            if (few.every(s => many.includes(s))) continue;
            list.push({ linkId: `${b.id}:${inp.key}`, out: e.out, cable: this.getFiberCable(e.cable), a, z, through: !here,
                        name: `${m.procs.length > 1 ? `${inp.from.proc.name} ` : ''}${inp.from.out.short || inp.from.out.title}`, box: `${b.title} ${inp.title}` });
        }
        st.apart = { of: m, list };
        return list;
    }

    // Why, in plain words: the mark's tooltip and the side panel's note.
    _fpApartWhy(x) {
        const cat = this._fpIsSnake(x.cable), several = x.a.length > 1 && x.z.length > 1;
        const say = (list) => this._fpApartUnit(x, cat ? list : list.map(s => this._fpStrandShort(s, x.cable)));
        const names = { output: x.name, strands: say(x.a), fiber: x.cable.name || _t('the fiber'), box: x.box, others: say(x.z) };
        const what = x.through ? _t('{output} goes in on {strands} of {fiber} and {box} runs back to {others}.', names)
            : _t('{output} goes in on {strands} of {fiber} and {box} is on {others}.', names);
        const fix = cat ? (several ? _t('Put both ends on the same channels.') : _t('Put both ends on the same channel.'))
            : several ? _t('Put both ends on the same strands.') : _t('Put both ends on the same strand.');
        return `${what} ${fix}`;
    }

    // "strand 7", "strands 1 and 2", "channel 2" on a Cat snake.
    _fpApartUnit(x, list) {
        const names = { list: _tList(list) };
        return this._fpIsSnake(x.cable) ? _tn('channel {list}', 'channels {list}', list.length, names) : _tn('strand {list}', 'strands {list}', list.length, names);
    }

    // The outputs to move so `x`'s goes on its box's strands: its own, and
    // each one in the way that is itself off its box's. null where one in
    // the way is right where it is.
    _fpApartOuts(x) {
        const all = this._fpApart(), ends = this.fiberPlanEnds(), take = [x];
        for (let i = 0; i < take.length; i++) {
            for (const e of ends) {
                if (e.out === take[i].out || e.cable !== x.cable.id || !e.strands.some(s => take[i].z.includes(Number(s)))) continue;
                const y = all.find(k => k.out === e.out);
                if (!y) return null;
                if (!take.includes(y)) take.push(y);
            }
        }
        return take;
    }

    // Whether the box may come to its output's strands instead: all free,
    // none bad, and no barrel on the way to sort out first.
    _fpApartBoxGoes(x) {
        if (x.through || x.a.length !== x.z.length) return false;
        const t = this._fpTakes(x.linkId, null, 'auto');
        const busy = this._fpBusy(x.cable, [t], true), bad = fiberBadStrands(x.cable);
        return !!t.b && !x.a.some(s => busy.has(s) || bad.includes(s));
    }

    // The side panel's note for each of `list`, with its one click fixes.
    _fpApartNotes(list) {
        return list.map(x => {
            const outs = this._fpApartOuts(x);
            const to = (s) => this._fpApartUnit(x, s);
            const go = (side, text) => `<button type="button" class="fp-insp-btn" data-fp-act="apart-fix" data-side="${side}" data-id="${esc(x.linkId)}">${esc(text)}</button>`;
            return `<div class="fp-note fp-apart-note" data-fp-apart="${esc(x.linkId)}"><b>${this._fpIsSnake(x.cable) ? _h('Ends on different channels') : _h('Ends on different strands')}</b><br>${esc(this._fpApartWhy(x))}`
                + (outs ? go('out', outs.length === 1 ? _t('Move {name} to {place}', { name: x.name, place: to(x.z) })
                    : this._fpIsSnake(x.cable) ? _t("Move {n} outputs to their boxes' channels", { n: outs.length }) : _t("Move {n} outputs to their boxes' strands", { n: outs.length })) : '')
                + (this._fpApartBoxGoes(x) ? go('box', _t('Move {name} to {place}', { name: x.box, place: to(x.a) })) : '') + '</div>';
        }).join('');
    }

    // One of those clicked: one undo step, and a locked screen refuses it
    // (_fpPutLinks).
    _fpApartFix(linkId, side) {
        const x = this._fpApart().find(k => k.linkId === linkId);
        const outs = x && side === 'out' ? this._fpApartOuts(x) : null;
        if (!x || (side === 'out' ? !outs : !this._fpApartBoxGoes(x))) return;
        sendClientLog('fiber_plan_ends_matched', { link: linkId, side, cable: x.cable.id, output: x.a, box: x.z, outputs: outs ? outs.length : 0 }, { area: 'fiber' });
        const jobs = side === 'out' ? outs.map(y => ({ t: this._fpTakesOut(y.out, 'auto'), cable: y.cable, strands: [...y.z], end: true }))
            : [{ t: this._fpTakes(linkId, null, 'auto'), cable: x.cable, strands: [...x.a], link: true }];
        return this._fpGesture('Match Both Ends', () => this._fpPutLinks(jobs, 'Match Both Ends'));
    }

    _fpFreeCount(cable, ts, box = false) { return fiberGoodFree(cable, this._fpBusy(cable, ts, box)).length; }

    // BiDi asked of gear that has none: said once, not refused.
    _fpSayPlain(ts) {
        const n = ts.filter(t => t.plain).length;
        if (!n) return;
        const t = ts.find(x => x.plain);
        const who = t.b ? t.b.title : _t('This output');
        this._toast(ts.length === 1 ? _t('{name} has no BiDi, so this link takes a pair of strands.', { name: who })
            : _tn('{n} link stays Duplex, a pair of strands: that gear has no BiDi.', '{n} links stay Duplex, a pair of strands: that gear has no BiDi.', n), false, 5000);
    }

    // The links' own switches, before their strands change: only the ones
    // being patched - the whole box where that leaves it all one way.
    // `moving` the ones whose output this gesture puts on its strands
    // itself; any other output alone on a fiber takes its pair where it is
    // (processor_catalog widen_fiber_ends).
    async _fpSetModes(ts, moving = []) {
        const byBox = new Map();
        for (const t of ts) if (t.b && t.set) { if (!byBox.has(t.b.id)) byBox.set(t.b.id, []); byBox.get(t.b.id).push(t); }
        for (const list of byBox.values()) for (const want of [true, false]) {
            const some = list.filter(t => t.bidi === want);
            if (!some.length) continue;
            const { b } = some[0];
            const keys = new Set(some.map(t => t.key));
            const whole = b.inputs.every(i => keys.has(i.key) || (i.cable
                ? this._fpLinkBidi(b.box, i.key) === want && ((i.link && i.link.strands) || []).length === (want ? 1 : 2)
                : !i.from));
            const free = moving.filter(t => t.b && t.b.id === b.id).map(t => t.key);
            await this.setBoxFiber(b.box, { ...(whole ? { bidi: want } : { linkBidi: Object.fromEntries([...keys].map(k => [k, want])) }), ...(free.length ? { outputsMoving: free } : {}) },
                this._fpAct(want ? 'Set BiDi' : 'Set Duplex'));
        }
    }

    // Links put on their fibers, all of them or none, inside the gesture
    // that asked: `jobs` [{ t, cable, strands, link, end }] - `link` puts
    // the box input there, `end` the output. The switches first, then the
    // outputs' ends (an output's end follows its link along one fiber and
    // gives back the strand a pair no longer needs), then the box inputs.
    async _fpPutLinks(jobs, action = 'Patch Output to Fiber') {
        if (!jobs.length) return false;
        // onto a Cat snake a link takes one channel, whatever the toolbar
        // says, and only a box that takes Cat goes on it (app-fiber-cat.js)
        jobs = jobs.map(j => ({ ...j, t: this._fpFor(j.t, j.cable) }));
        for (const { t, cable } of jobs) if (this._fpSayFiberOnly([t], cable)) return false;
        const ts = jobs.map(j => j.t);
        const ends = this.fiberPlanEnds();
        const touched = [];
        for (const { t, cable, strands } of jobs) {
            if (t.b) touched.push(t.b.id);
            touched.push(...this._fpBoxesOfRun(cable.id, strands));
            const e = ends.find(x => x.out === t.outId);
            if (e) touched.push(...this._fpBoxesOfRun(e.cable, e.strands));
        }
        if (this._fpRefuseLocked(touched)) return false;
        // a strand carries one link, and a fiber one mode: refused before
        // anything has changed
        for (const { t, cable, strands, link } of jobs) {
            if (!link) continue;
            const why = this.fiberLinkModeRefusal(t.b.box, cable);
            if (why) { this._toast(why, true, 6000); return false; }
            const held = this.fiberStrandHolders(cable.id);
            const own = new Set(jobs.map(j => j.t.linkId));
            const s = strands.find(n => { const w = held.get(n); return w && !(w.box && own.has(`${w.box.id}:${w.key}`)); });
            if (s != null && this._fpIsSnake(cable)) { this._fpSayChannelTaken(cable, s); return false; }
            if (s != null) { this._toast(_t('{fiber} strand {strand} is in use already, and a strand carries one link.', { fiber: cable.name || _t('That fiber'), strand: this._fpStrandShort(s, cable) }), true, 5000); return false; }
        }
        await this._fpSetModes(ts, jobs.filter(j => j.end).map(j => j.t));
        // (one that could not be switched stays where it was: the switch
        // said why)
        jobs = jobs.filter(({ t }) => !t.set || !t.b || this._fpLinkBidi(this.fiberBoxById(t.b.id) || t.b.box, t.key) === t.bidi);
        if (!jobs.length) return false;
        // (a link turned Duplex where the strand beside its own is taken
        // comes off its fiber: said, never silent)
        for (const { t, link } of jobs) {
            const now = t.b && (this.fiberBoxById(t.b.id) || {}).fiberLinks;
            if (t.set && !link && t.inp.cable && !(now && now[t.key])) this._toast(_t('{input} came off {fiber}: no strand beside its own was free there for a pair.', { input: `${t.b.title} ${t.inp.title}`, fiber: t.inp.cable.name || _t('its fiber') }), true, 7000);
        }
        const index = this.fiberLegIndex();
        // (as they are now: a switch to BiDi leaves an output on one strand,
        // processor_catalog settle_bidi_ends)
        const now = this.fiberPlanEnds();
        const out = new Map(now.map(e => [e.out, { ...e, strands: e.strands.map(Number) }]));
        for (const { t, cable, strands, link, end } of jobs) {
            if (!t.outId) continue;
            const e = out.get(t.outId);
            // a link on a Cat snake is one cable end to end: the link says
            // it whole, and no end of the output's own is kept beside it
            if (link && this._fpIsSnake(cable)) { out.delete(t.outId); continue; }
            if (end) { out.set(t.outId, { out: t.outId, cable: cable.id, strands }); continue; }
            if (!e || !link) continue;
            const leg = fiberLinkLegs({ cable: cable.id, strands }, index)[0];
            // (nor does an output stay behind on the Cat snake its link left)
            if (leg.cable !== e.cable && this._fpIsSnake(this.getFiberCable(e.cable))) { out.delete(t.outId); continue; }
            if (leg.cable === e.cable && !now.some(x => x.out !== t.outId && x.cable === e.cable && x.strands.some(s => leg.strands.includes(Number(s))))) e.strands = leg.strands.map(Number);
            else if (t.bidi) e.strands = e.strands.slice(0, 1);
        }
        const list = [...out.values()];
        const sig = (l) => JSON.stringify(l.map(e => [e.out, e.cable, e.strands.map(Number)]));
        if (sig(list) !== sig(now) && await this._fpSaveEnds(list, action) === false) return false;
        for (const { t, cable, strands, link } of jobs) {
            if (!link) continue;
            const l = (this.fiberBoxById(t.b.id) || t.b.box).fiberLinks || {};
            const now = l[t.key];
            if (now && now.cable === cable.id && JSON.stringify(now.strands) === JSON.stringify(strands)) continue;
            await this.setFiberLink(this.fiberBoxById(t.b.id) || t.b.box, t.key, { cable: cable.id, strands }, this._fpAct('Set Fiber Link'));
        }
        this._fpSayPlain(ts);
        this._fpRender();
        return true;
    }

    // An output let go on a fiber, its box input with it: on strand `at` of
    // it, or on its box (then the strands its link is on already, else the
    // first free). `signal` in place of the toolbar's (_fpTakes).
    _fpDropOutput(outId, cable, at = null, signal = null) {
        const t = this._fpFor(this._fpTakesOut(outId, signal), cable);
        if (this._fpSayFiberOnly([t], cable)) return;
        const busy = this._fpBusy(cable, [t]);
        if (at != null && busy.has(at) && this._fpIsSnake(cable)) { this._fpSayChannelTaken(cable, at); return; }
        const strands = this._fpStrandsFor(cable, t.width, busy, { at, prefer: this._fpOwnStrands(cable, t) });
        if (!strands) { this._fpSayNoRoom(cable, t.width, { at, free: this._fpFreeCount(cable, [t]) }); return; }
        const taken = this.fiberPlanEnds().find(e => e.out !== outId && e.cable === cable.id && e.strands.some(s => strands.includes(Number(s))));
        if (taken) { this._toast(_t('Strand {strand} of {fiber} has an output on it already.', { strand: strands.map(s => this._fpStrandShort(s, cable)).join(' + '), fiber: cable.name || _t('that fiber') }), true, 4500); return; }
        sendClientLog('fiber_plan_end', { out: outId, cable: cable.id, strands, bidi: t.bidi }, { area: 'fiber' });
        return this._fpPutLinks(this._fpWithInputs([{ t, cable, strands, end: true }]));
    }

    // ---- both ends of a link together --------------------------------------
    //
    // The Data tab says which box input each output feeds, so the two ends of
    // such a link go on a fiber together, whichever was let go there, with
    // Auto patch on or off (owner, 2026-12-31: "The same goes for any
    // processor paired with breakouts"). An output with no box yet, or an
    // input nothing feeds, goes on it alone.

    // The outputs whose signal comes in on a strand of a fiber, back through
    // the barrels before it.
    _fpOutsAt(cableId, strand) {
        const at = this._fpFirstStrand(cableId, strand);
        return this.fiberPlanEnds().filter(e => e.cable === at.cable && e.strands.some(s => Number(s) === at.strand)).map(e => e.out);
    }

    // The input of a box that one of `outIds` feeds, or null.
    _fpOwnInput(boxId, outIds) {
        return outIds.map(o => this._fpPartner(o)).find(id => id && id.split(':')[0] === boxId) || null;
    }

    // The input a drag let go on a box's picture goes to: the one that one
    // of `outIds` feeds, else its first with no fiber, else its first.
    _fpInputOn(boxId, outIds) {
        const dots = this._fpState().layout.dots;
        const keys = [...dots.keys()].filter(k => k.startsWith(`${boxId}:`));
        return this._fpOwnInput(boxId, outIds) || keys.find(k => !dots.get(k).input.cable) || keys[0] || null;
    }

    // Outputs dragged on to a box input none of them feeds: said why, true
    // where refused. (An output with no box yet may go to an input nothing
    // feeds.)
    _fpNotItsBox(outIds, inId) {
        if (!outIds.length || outIds.some(o => this._fpPartner(o) === inId)) return false;
        const out = outIds.find(o => this._fpPartner(o)) || (this._fpPartner(inId) ? outIds[0] : null);
        if (!out) return false;
        this._fpConnect(out, inId);
        return true;
    }

    // Outputs let go on a fiber, their box inputs with them: onto the same
    // strands, or the strands they run on to past the barrels there. One
    // that stops at an open barrel waits for its next fiber (_fpFinish).
    _fpWithInputs(jobs) {
        const out = [];
        for (const j of jobs) {
            out.push(j);
            const { t } = j;
            if (!t.b) continue;
            const on = this._fpRunOnFrom(j.cable.id, j.strands);
            if (!on) continue;
            // (a barrel there takes on one strand of the pair)
            if (on.strands.length < t.width) { this._toast(_t('{box} takes a pair of strands here, and one comes to this barrel.', { box: t.b.title }), true, 5000); continue; }
            if (on.cable === j.cable.id) j.link = true;
            else out.push({ t: { ...t, set: false, plain: false }, cable: this.getFiberCable(on.cable), strands: on.strands.slice(0, t.width), link: true });
        }
        return out;
    }

    // The outputs of box inputs let go on a fiber, the same way back: each at
    // the start of the run its box is on. `drop`: the inputs were let go
    // there by hand, so every output is put there. Without it only one that
    // is saved on a fiber or off its run now (else the link alone says both
    // ends). null where another output holds the strands such a run starts
    // on: said, and nothing is patched.
    _fpWithOutputs(jobs, drop = false) {
        const index = this.fiberLegIndex(), ends = this.fiberPlanEnds();
        const saved = new Set([...ends, ...this._fpLifted()].map(e => e.out)), going = new Set(jobs.map(j => j.t.outId));
        const out = [];
        for (const j of jobs) {
            out.push(j);
            const { t } = j;
            if (!t.outId) continue;
            const leg = fiberLinkLegs({ cable: j.cable.id, strands: j.strands }, index)[0];
            const strands = leg.strands.map(Number), cable = this.getFiberCable(leg.cable);
            if (ends.some(e => !going.has(e.out) && e.cable === leg.cable && e.strands.some(s => strands.includes(Number(s))))) {
                this._toast(_t('Strand {strand} of {fiber} has an output on it already.', { strand: strands.map(s => this._fpStrandShort(s, cable)).join(' + '), fiber: cable.name || _t('that fiber') }), true, 4500);
                return null;
            }
            if (!drop && !saved.has(t.outId)) continue;
            if (leg.cable === j.cable.id) j.end = true;
            else out.push({ t: { ...t, set: false, plain: false }, cable, strands, end: true });
        }
        return out;
    }

    // The outputs of these links that are saved on a fiber, brought to the
    // start of the run their box is on now (a location just put on its way).
    _fpOutputsFollow(linkIds) {
        const ts = linkIds.map(id => this._fpTakes(id, null, 'auto')).filter(t => t.b && t.inp.cable && !this._fpLinkCat(t.inp));
        const jobs = this._fpWithOutputs(ts.map(t => ({ t, cable: t.inp.cable, strands: t.inp.link.strands.map(Number), link: true })));
        return jobs ? this._fpPutLinks(jobs) : null;
    }

    // Outputs whose run just reached another fiber (a barrel let go on it):
    // their box inputs go on it, wherever on fiber they were before.
    _fpFinish(outIds) {
        const jobs = [];
        for (const id of outIds) {
            const t = this._fpTakesOut(id);
            if (!t.b || this._fpLinkCat(t.inp)) continue;
            const on = this._fpRunOut(id);
            if (!on || on.strands.length < t.width) continue;
            const strands = on.strands.slice(0, t.width);
            if (t.inp.cable && t.inp.cable.id === on.cable && strands.every(s => t.inp.link.strands.map(Number).includes(s))) continue;
            jobs.push({ t, cable: this.getFiberCable(on.cable), strands, link: true });
        }
        if (jobs.length) return this._fpPutLinks(jobs);
    }

    // Where a box input goes on a fiber: { cable, strands }, or null. On a
    // home run it goes on through the barrel there, on the next fiber: a
    // strand of it that meets no barrel is refused, said by the caller.
    // An input an output feeds goes on the strands that output runs on to,
    // and never on another output's.
    _fpInputSpot(cable, t, at = null, depth = 0, pair = null) {
        const bars = this.fiberPlanBarrels().filter(x => x.from === cable.id);
        const run = t.outId ? this._fpRunOut(t.outId) : null;
        const opt = (c, over = {}) => ({ prefer: run && run.cable === c.id ? run.strands : this._fpOwnStrands(c, t, 'end'), ...over });
        const busy = (c) => {
            const held = this._fpBusy(c, [t], true);
            for (const e of t.outId ? this.fiberPlanEnds() : []) {
                const on = e.out === t.outId ? null : this._fpRunOnFrom(e.cable, e.strands.map(Number));
                if (on && on.cable === c.id) on.strands.forEach(s => held.add(s));
            }
            return held;
        };
        if (!bars.length || depth > 20) {
            const strands = this._fpStrandsFor(cable, t.width, busy(cable), opt(cable, { at, pair }));
            return strands ? { cable, strands } : null;
        }
        const homes = at != null ? [at] : this._fpOwnStrands(cable, t, 'end');
        const next = (n) => { const bar = bars.find(x => this._fpBarrelMap(x).includes(n)); return bar ? { bar, s: this._fpBarrelLands(bar)[this._fpBarrelMap(bar).indexOf(n)] } : null; };
        // (the pair of the strand let go on, where the barrel puts it: side
        // by side on the next fiber, and neither marked bad here)
        const over = (n) => {
            const two = at != null && t.width === 2 ? pair || this._fpPairAt(cable, n) : null;
            const lands = two && !two.some(s => fiberBadStrands(cable).includes(s)) ? two.map(s => (next(s) || {}).s) : [];
            const all = this._fpPositions(this.getFiberCable(next(n).bar.to));
            return lands.length === 2 && lands[0] != null && all.indexOf(lands[1]) === all.indexOf(lands[0]) + 1 ? lands : null;
        };
        for (const n of homes) { const k = next(n); if (k) return this._fpInputSpot(this.getFiberCable(k.bar.to), t, k.s, depth + 1, over(n)); }
        if (at != null) return null;
        for (const bar of bars) {
            const down = this.getFiberCable(bar.to);
            const only = new Set(this._fpBarrelLands(bar));
            const strands = this._fpStrandsFor(down, t.width, busy(down), opt(down, { only }));
            if (strands) return { cable: down, strands };
        }
        return null;
    }

    // A box input let go on a fiber, the same way.
    _fpDropInput(inId, cable, at = null, signal = null) {
        const t = this._fpFor(this._fpTakes(inId, null, signal), cable);
        if (!t.b) return;
        if (this._fpRefuseLocked([t.b.id])) return;
        if (this._fpSayFiberOnly([t], cable)) return;
        if (at != null && this._fpIsSnake(cable) && this._fpBusy(cable, [t], true).has(at)) { this._fpSayChannelTaken(cable, at); return; }
        const spot = this._fpInputSpot(cable, t, at);
        if (!spot) {
            const homed = at != null && this.fiberPlanBarrels().some(x => x.from === cable.id);
            if (homed && !this.fiberPlanBarrels().some(x => x.from === cable.id && this._fpBarrelMap(x).includes(at))) {
                this._toast(_t('Strand {strand} of {fiber} goes to no barrel yet.', { strand: this._fpStrandShort(at, cable), fiber: cable.name || _t('this home run') }), true, 4500);
            } else this._fpSayNoRoom(cable, t.width, { at: homed ? null : at, free: this._fpFreeCount(cable, [t], true) });
            return;
        }
        // its output goes along, at the start of the run
        const jobs = this._fpWithOutputs([{ t, cable: spot.cable, strands: spot.strands, link: true }], true);
        if (!jobs) return;
        sendClientLog('fiber_plan_cable_dot', { cable: spot.cable.id, strands: spot.strands, box: t.b.title, key: t.key, bidi: t.bidi }, { area: 'fiber' });
        return this._fpPutLinks(jobs);
    }

    _fpSetLinkMode(linkId, want) {
        const st = this._fpState();
        const [boxId, key] = linkId.split(':');
        const b = st.model.byBox.get(boxId);
        if (!b || this._fpLinkBidi(b.box, key) === want) return;
        if (this._fpRefuseLocked([b.id])) return;
        sendClientLog('fiber_plan_link_mode', { box: b.title, key, bidi: want }, { area: 'fiber' });
        return this._fpGesture(want ? 'Set BiDi' : 'Set Duplex', () => this.setBoxFiber(b.box, { linkBidi: { [key]: want } }, this._fpAct(want ? 'Set BiDi' : 'Set Duplex')));
    }

    // Every box at once, one undo step; a box that feeds a locked screen
    // stays as it is, and says so.
    _fpSetFiberMode(boxes, want) {
        const todo = boxes.filter(b => {
            const mixed = b && Object.keys(b.box.linkBidi || {}).length;
            return b && !((!!b.box.bidi === want && !mixed) || (want && !b.box.bidiAllowed));
        });
        const held = todo.filter(b => this._fpLockedFor([b.id]).length);
        if (held.length) this._fpRefuseLocked(held.map(b => b.id));
        const go = todo.filter(b => !held.includes(b));
        const n = go.length;
        if (!n) return;
        return this._fpGesture(want ? 'Set BiDi' : 'Set Duplex', () => {
            let chain = Promise.resolve();
            for (const b of go) chain = chain.then(() => this.setBoxFiber(b.box, { bidi: want }, this._fpAct(want ? 'Set BiDi' : 'Set Duplex')));
            return chain;
        }).then(() => {
            sendClientLog('fiber_plan_fiber_mode', { bidi: want, boxes: n }, { area: 'fiber' });
            // (a link that stays BiDi, its output with no second strand to
            // take, is said by the switch itself)
            const all = go.every(b => { const x = this.fiberBoxById(b.id) || b.box; return b.inputs.every(i => this._fpLinkCat(i) || this._fpLinkBidi(x, i.key) === want); });
            if (all) this._toast(want ? _tn('{n} box set to BiDi (1 strand a link).', '{n} boxes set to BiDi (1 strand a link).', n)
                : _tn('{n} box set to duplex (2 strands a link).', '{n} boxes set to duplex (2 strands a link).', n), false, 3000);
            this._fpRender();
        });
    }

    // Delete a location (owner, 2026-12-20): warned first, since the
    // fibers patched through it come apart there - its barrels go - and
    // whatever stood there goes back to no location. Undo puts it all back.
    // Processors and boxes are never deleted here: the Signal menu makes them.
    _fpDeleteLocation(id) {
        const beach = typeof this.beachById === 'function' ? this.beachById(id) : null;
        if (!beach) return;
        const n = this._fpAllBarrels().filter(b => b.beachId === id).length;
        const body = `<p>${_h('<b>Warning:</b> this will unpatch all fibers to {name}. Do you want to continue?', { name: beach.name })}</p>`
            + (n ? `<p class="fp-muted">${esc(_tn('{n} barrel there will be removed.', '{n} barrels there will be removed.', n))}</p>` : '');
        this._fpModal(_t('Delete {name}', { name: beach.name }), body, _t('Delete location'), () => this._fpDeleteLocationNow(id, beach));
    }

    // One request, one undo step: the location and every barrel at it go
    // together ({unpatch: true}). A locked screen there refuses it, with
    // the designer's locked error (the server's).
    _fpDeleteLocationNow(id, beach) { return this._fpGesture('Delete Location', () => this._fpDeleteLocationIn(id, beach)); }

    async _fpDeleteLocationIn(id, beach) {
        const gone = this._fpAllBarrels().filter(b => (b.beachId || null) === id);
        if (this._fpRefuseLocked(this._fpBoxesOfBarrels(this._fpAllBarrels(), this._fpAllBarrels().filter(b => !gone.includes(b))))) return;
        const data = await this._beachRequest(`/api/beaches/${encodeURIComponent(id)}`, 'DELETE', { unpatch: true }, this._fpAct('Delete Location'));
        if (!data || data.error) { this._fpRender(); return; }
        sendClientLog('fiber_plan_location_delete', { id, barrels: gone.map(b => b.id) }, { area: 'fiber' });
        this._toast(_t('Deleted {name}. Undo brings it back.', { name: beach.name }), false, 3500);
        this._fpRender();
    }

    _fpAddLocation(then) {
        this._fpPrompt(_t('Add location'), _t('Name, such as HL truss or FOH'), '', (name) => Promise.resolve(this.createBeach(name, this._fpAct('Add Location'))).then((beach) => {
            this._fpRender();
            if (typeof then === 'function') return then(beach);
            return beach;
        }));
    }

    // ---- inspector ---------------------------------------------------------

    // The side panel folds like the Screens panel: a tab on its left edge
    // slides it away and back (owner, 2026-12-20); the choice is kept.
    _fpInitInspectorToggle() {
        const view = document.getElementById('fp-view');
        const insp = document.getElementById('fp-inspector');
        if (!view || !insp || document.getElementById('fp-insp-toggle')) return;
        const btn = document.createElement('button');
        btn.type = 'button'; btn.id = 'fp-insp-toggle'; btn.className = 'sidebar-toggle';
        view.appendChild(btn);
        const KEY = 'lrd.fiberPlan.inspectorFolded';
        const paint = () => {
            const folded = view.classList.contains('fp-insp-folded');
            btn.textContent = folded ? '‹' : '›';
            btn.title = folded ? _t('Show the fiber panel') : _t('Hide the fiber panel');
            btn.setAttribute('aria-label', btn.title);
        };
        try { if (localStorage.getItem(KEY) === '1') view.classList.add('fp-insp-folded'); } catch (_) { /* private mode */ }
        btn.addEventListener('click', () => {
            const f = view.classList.toggle('fp-insp-folded');
            try { localStorage.setItem(KEY, f ? '1' : '0'); } catch (_) { /* private mode */ }
            paint();
        });
        paint();
    }

    _fpRenderInspector() {
        this._fpInitInspectorToggle();
        const host = document.getElementById('fp-inspector');
        if (!host) return;
        const st = this._fpState();
        const sel = st.selected;
        const m = st.model;
        const row = (k, v) => `<div class="fp-row"><span>${esc(k)}</span><span>${v}</span></div>`;
        const head = (t) => `<div class="fp-insp-head">${esc(t)}</div>`;
        const btn = (act, t, primary = false, extra = '') => `<button type="button" class="fp-insp-btn${primary ? ' primary' : ''}" data-fp-act="${act}" ${extra}>${esc(t)}</button>`;
        let html = '';
        if (!sel || !m) {
            const todo = this._fpUnpatched().length;
            html = head(_t('Fiber Plan')) + `<div class="fp-insp-body"><p class="fp-muted">${_h('Drag from an output dot to the box it feeds to give that link a fiber. Click a cable, box or screen to see it here.')}</p>`
                + `<p class="fp-muted">${_h('What you drag lines up with what is near it. Hold {key} to place it freely.', { key: _tKeys(this._isMacPlatform() ? 'Option' : 'Alt') })}</p>`
                + row(_t('Processors'), m ? m.procs.filter(p => !p.backup).length : 0)
                + row(_t('Boxes'), m ? m.boxes.length : 0)
                + row(_t('Fiber cables'), this.getFiberCables().filter(c => !this._fpIsSnake(c)).length)
                + this._fpCatCount(row)
                + row(_t('Inputs with no fiber'), todo ? `<b class="fp-warn-text">${todo}</b>` : '0')
                + (this._fpApart().length ? row(this._fpApart().every(x => this._fpIsSnake(x.cable)) ? _t('Ends on different channels') : _t('Ends on different strands'), `<b class="fp-warn-text">${this._fpApart().length}</b>`) : '')
                + (todo ? `<div class="fp-insp-actions">${btn('auto-now', _t('Patch the {n} now', { n: todo }), true)}</div>` : '')
                + '</div>';
        } else if (sel.kind === 'cable') {
            const cable = this.getFiberCable(sel.id);
            if (!cable) { st.selected = null; return this._fpRenderInspector(); }
            const users = [];
            for (const b of m.boxes) for (const i of b.inputs) if (i.cable && i.cable.id === cable.id) users.push({ b, i });
            const ft = this.parseCableLength ? this.parseCableLength(cable.ft) : NaN;
            const pull = this._fpCablePull(cable, users);
            const snake = this._fpIsSnake(cable);
            // edited right here, no window (owner, 2026-12-20)
            html = head(snake ? _t('Selected Cat snake') : _t('Selected fiber')) + `<div class="fp-insp-body"><div class="fp-big">${esc(cable.name || '')}</div>`
                + `<div class="fp-muted">${esc(this.fiberCableTypeText ? this.fiberCableTypeText(cable) : cable.kind)}</div>`
                + this._fpApartNotes(this._fpApart().filter(x => x.cable.id === cable.id || users.some(u => `${u.b.id}:${u.i.key}` === x.linkId)))
                + this._fpCableEditor(cable)
                + this._fpMtpEndsPanel(cable)
                + row(_t('Length'), Number.isFinite(ft) && ft > 0 ? esc(this.pullLengthText(ft)) : `<b class="fp-warn-text">${_h('no length')}</b>`)
                + (snake ? this._fpSnakeRows(cable, users, row) : row(_t('Links'), users.length))
                + this._fpStrandGrid(cable, users)
                + `<div class="fp-insp-actions">${snake ? '' : btn('strands', _t('Strands… (swap, mark bad)'), false, `data-id="${esc(cable.id)}"`)}`
                + (snake ? '' : btn('phone', _t('Patch on a phone'), false, `data-id="${esc(cable.id)}"`))
                + (!snake && users.length && !this.fiberBarrelInto(cable.id) ? btn('add-barrel', _t('+ Add barrel on this fiber'), false, `data-id="${esc(cable.id)}"`) : '')
                + btn('unpatch-fiber', snake ? _t('Unpatch Cat snake') : _t('Unpatch fiber'), false, `data-id="${esc(cable.id)}"`) + `</div>`
                + `<div class="fp-note"><b>${_h('On the show pull list')}</b><br>${pull.map(esc).join('<br>')}</div></div>`;
        } else if (sel.kind === 'box') {
            const b = m.byBox.get(sel.id);
            if (!b) { st.selected = null; return this._fpRenderInspector(); }
            html = head(_t('Selected box')) + `<div class="fp-insp-body"><div class="fp-big">${esc(b.title)}</div>`
                + `<div class="fp-muted">${esc(b.box.deviceName || '')} · ${_h('on {processor}', { processor: b.proc.name || '' })}</div>`
                + row(_t('Feeds'), esc(b.layers.map(l => l.name).join(', ') || _t('no screen yet')))
                + row(_t('Location'), this._fpBeachSelect('box', b.id, b.beachId))
                + (this._fpBoxAllCat(b) ? '' : row(_t('Fiber'), this._fpFiberSeg([b], 'box', b.id)))
                + b.inputs.map(i => row(i.title, this._fpLinkCat(i) ? esc(this._fpCatWords(i)) : i.cable ? esc(`${i.cable.name || ''} · ${this.fiberStrandRangeText ? this.fiberStrandRangeText((i.link && i.link.strands) || []) : ''}`)
                    : `<button type="button" class="fp-link-btn" data-fp-act="add-link" data-id="${esc(b.id)}:${esc(i.key)}">${b.box.copperLinks ? _h('+ fiber or Cat') : _h('+ fiber')}</button>`)).join('')
                + '</div>';
        } else if (sel.kind === 'proc') {
            const p = m.procs.find(q => q.key === sel.id);
            if (!p) { st.selected = null; return this._fpRenderInspector(); }
            html = head(_t('Selected processor')) + `<div class="fp-insp-body"><div class="fp-big">${esc(p.name)}</div><div class="fp-muted">${esc(p.model)}</div>`
                + row(_t('Location'), p.backup ? esc(this._fpBeachName(p.beachId) || '-') : this._fpBeachSelect('proc', p.id, p.beachId))
                + (this._fpProcBoxes(p).length && this._fpProcBoxes(p).every(b => this._fpBoxAllCat(b)) ? '' : row(_t('All OPTs'), this._fpFiberSeg(this._fpProcBoxes(p), 'proc', p.key)))
                // each OPT its own Duplex | BiDi (owner, 2026-12-20)
                + p.outputs.map(o => `<div class="fp-opt-row"><div class="fp-row"><span>${esc(o.title)}</span><span>${o.input ? esc(`${this._fpBoxTitle(o.input.box)} ${o.input.title}`) : `<span class="fp-muted">${_h('not used')}</span>`}</span></div>`
                    + (o.input ? `<div class="fp-opt-mode">${this._fpLinkSeg(st.model.byBox.get(o.boxId), o.linkKey)}</div>` : '') + `</div>`).join('')
                + '</div>';
        } else if (sel.kind === 'screen') {
            const s = m.screens.find(q => String(q.layer.id) === String(sel.id));
            if (!s) { st.selected = null; return this._fpRenderInspector(); }
            html = head(_t('Selected screen')) + `<div class="fp-insp-body"><div class="fp-big">${esc(s.layer.name)}</div>`
                + s.boxes.map(id => { const b = m.byBox.get(id); return row(b.title, b.far ? _h('backup') : _h('feed')); }).join('')
                + `<div class="fp-insp-actions">${btn('patch-screen', _t('Patch LED screen…'), true, `data-id="${esc(s.layer.id)}"`)}</div></div>`;
        } else if (sel.kind === 'link') {
            const [boxId, key] = sel.id.split(':');
            const b = m.byBox.get(boxId);
            const i = b && b.inputs.find(x => x.key === key);
            if (!i) { st.selected = null; return this._fpRenderInspector(); }
            const other = i.cable ? _t('Change fiber…') : _t('Add fiber…');
            html = this._fpLinkCat(i) ? this._fpCatPanel(b, i, sel.id, { head, row, btn }) : head(_t('Selected link')) + `<div class="fp-insp-body"><div class="fp-big">${esc(!i.from ? '' : this._fpOutputOn(i) ? `${i.from.proc.name} · ${i.from.out.title}` : _t('No output on it'))}</div>`
                + `<div class="fp-muted">${_h('to {box} {input}', { box: b.title, input: i.title })}</div>`
                + this._fpApartNotes(this._fpApart().filter(x => x.linkId === sel.id))
                + row(_t('Fiber'), i.cable ? esc(i.cable.name) : _h('none'))
                + row(_t('Strands'), i.cable ? esc((((i.link && i.link.strands) || []).map(n => this.fiberStrandName(n, i.cable))).join(', ')) : '-')
                + `<div class="fp-insp-actions">${btn('add-link', other, true, `data-id="${esc(sel.id)}"`)}`
                + (i.cable ? btn('clear-link', _t('Unpatch fiber'), false, `data-id="${esc(sel.id)}"`) : '') + '</div></div>';
        } else if (sel.kind === 'barrel') {
            const bar = this._fpAllBarrels().find(b => b.id === sel.id);
            if (!bar) { st.selected = null; return this._fpRenderInspector(); }
            if (!bar.to) {
                const up0 = this.getFiberCable(bar.from);
                html = head(_t('Selected barrel')) + `<div class="fp-insp-body"><div class="fp-big">${esc(bar.name || _t('Open barrel'))}</div>`
                    + `<div class="fp-muted">${_h("The end of {fiber}, nothing on from it yet. Drag a barrel's dot to the next fiber.", { fiber: up0.name || _t('the fiber') })}</div>`
                    + row(_t('Location'), this._fpBeachSelect('barrel', bar.id, bar.beachId))
                    + `<div class="fp-h">${_h('Strands')}</div>` + this._fpBarrelMap(bar).map(f => row(this._fpStrandShort(f, up0), esc(_tc('open', 'not connected')))).join('')
                    + `<div class="fp-insp-actions">${btn('remove-barrel', _t('Remove barrel'), false, `data-id="${esc(bar.id)}"`)}</div></div>`;
                host.innerHTML = html;
                host.querySelectorAll('select[data-fp-beach]').forEach(sel2 => sel2.addEventListener('change', () => this._fpSetBeach(sel2)));
                return;
            }
            const up = this.getFiberCable(bar.from), down = this.getFiberCable(bar.to);
            const lands = this._fpBarrelLands(bar);
            const count = this.fiberBarrelPull(bar) || { qty: 0, shared: 0, sharedWith: [], type: 'barrel', per: 'strand' };
            html = head(_t('Selected barrel')) + `<div class="fp-insp-body"><div class="fp-big">${esc(bar.name || this.fiberBarrelPullText(bar) || _t('Barrel'))}</div>`
                + `<div class="fp-muted">${bar.fromStrands ? _h('{a} meets {b}, a cross-point', { a: up.name || '', b: down.name || '' }) : _h('{a} meets {b}, strand to strand', { a: up.name || '', b: down.name || '' })}</div>`
                + row(_t('Location'), this._fpBeachSelect('barrel', bar.id, bar.beachId))
                + row(_t('Barrels'), `${count.qty} <span class="fp-muted">(${esc(this._fpBarrelPerWords(count.per))})</span>`)
                + (count.shared ? row(_t('Shared'), `${count.shared} <span class="fp-muted">(${_h('in the same barrel as {name}, counted there', { name: this._fpBarrelWho(count.sharedWith) })})</span>`) : '')
                + row(_t('From the processor'), esc(`${up.name || ''} · ${this.fiberCableShortKind(up)}`))
                + row(_t('On to the box'), esc(`${down.name || ''} · ${this.fiberCableShortKind(down)}`))
                + `<div class="fp-h">${_h('Strands')}</div>` + this._fpBarrelMap(bar).map((f, i) => row(this._fpStrandShort(f, up), esc(`→ ${this._fpStrandShort(lands[i], down)}`))).join('')
                + `<div class="fp-insp-actions">${btn('remove-barrel', _t('Remove barrel'), false, `data-id="${esc(bar.id)}"`)}</div>`
                + `<div class="fp-note"><b>${_h('On the show pull list')}</b><br>${esc(this.fiberBarrelPullText(bar))}<br>${bar.beachId ? _h('1 × {cable}, at {place}', { cable: this.fiberCableTypeText(up), place: this._fpBeachName(bar.beachId) }) : _h('1 × {cable}, at the first position', { cable: this.fiberCableTypeText(up) })}</div></div>`;
        } else if (sel.kind === 'end') {
            const e = this.fiberPlanEnds().find(x => x.out === sel.id);
            const dd = st.layout && st.layout.dots.get(sel.id);
            if (!e || !dd) { st.selected = null; return this._fpRenderInspector(); }
            const cable = this.getFiberCable(e.cable);
            if (this._fpIsSnake(cable)) {
                html = head(_t('Output on a Cat snake')) + `<div class="fp-insp-body"><div class="fp-big">${esc(dd.proc ? dd.proc.name : '')} ${esc(dd.out.short || dd.out.title)}</div>`
                    + `<div class="fp-muted">${_h("On one end of {name}. Drag that channel's other end to the box input it feeds.", { name: cable.name || _t('the Cat snake') })}</div>`
                    + row(_t('Cat snake'), esc(cable.name || ''))
                    + row(_t('Channel'), esc(e.strands.map(s => this._fpStrandShort(s, cable)).join(', ')))
                    + `<div class="fp-insp-actions">${btn('clear-end', _t('Unpatch channel'), false, `data-id="${esc(e.out)}"`)}</div></div>`;
            } else html = head(_t('Output on a fiber')) + `<div class="fp-insp-body"><div class="fp-big">${esc(dd.proc ? dd.proc.name : '')} ${esc(dd.out.short || dd.out.title)}</div>`
                + `<div class="fp-muted">${_h("On one end of {name}. Drag the fiber's other end to a location, or to a box input.", { name: cable.name || _t('the fiber') })}</div>`
                + this._fpApartNotes(this._fpApart().filter(x => x.out === e.out))
                + row(_t('Fiber'), esc(cable.name || ''))
                + row(_t('Strands'), esc(e.strands.map(s => this._fpStrandShort(s, cable)).join(' + ')))
                + `<div class="fp-insp-actions">${btn('clear-end', _t('Unpatch fiber'), false, `data-id="${esc(e.out)}"`)}</div></div>`;
        } else if (sel.kind === 'fibers') {
            const cables = this.getFiberCables();
            html = head(_t('Fibers')) + `<div class="fp-insp-body">` + (cables.length ? cables.map(c => `<button type="button" class="fp-list-btn" data-fp-act="select-cable" data-id="${esc(c.id)}"><b>${esc(c.name || c.id)}</b> <span>${esc(this.fiberCableTypeText ? this.fiberCableTypeText(c) : c.kind)}</span></button>`).join('')
                : `<p class="fp-muted">${_h('No fiber cables yet.')}</p>`) + this._fpCatList() + '</div>';
        } else if (sel.kind === 'locations') {
            const beaches = typeof this.getBeaches === 'function' ? this.getBeaches() : [];
            html = head(_t('Locations')) + `<div class="fp-insp-body"><p class="fp-muted">${_h("Locations are the show's beaches: where processors stand, where boxes are pulled to, and where a barrel breaks a run. The pull list is sorted by them.")}</p>`
                + beaches.map(b => row(b.name, `<button type="button" class="fp-link-btn fp-del" data-fp-act="del-location" data-id="${esc(b.id)}">${_h('Delete')}</button>`)).join('') + `<div class="fp-insp-actions">${btn('add-location', _t('+ Add location'), true)}</div></div>`;
        }
        host.innerHTML = html;
        host.querySelectorAll('select[data-fp-beach]').forEach(sel2 => sel2.addEventListener('change', () => this._fpSetBeach(sel2)));
        host.querySelectorAll('[data-fp-cfield]').forEach(el => el.addEventListener('change', () => this._fpCableField(el)));
        host.querySelectorAll('[data-fp-catfield]').forEach(el => el.addEventListener('change', () => this._fpCatField(el)));
        host.querySelectorAll('[data-fp-mtpto], [data-fp-mtpft]').forEach(el => el.addEventListener('change', () => this._fpMtpField(el)));
    }

    // AN MTP'S ENDS on its panel (owner, 2026-12-24: "MTP by itself cannot
    // patch directly into processing"): each end it plugs in at - the
    // processor end, the box end at each location - with what its MTP
    // breakout turns it into (one pick per end, LC duplex first) and its
    // patch cables' length: one field while they are all the same, a field
    // per link where they differ. Each change is one request, one step.
    _fpMtpEndsPanel(cable) {
        if (!cable || cable.kind !== 'mtp') return '';
        const ends = this.fiberMtpEnds(cable.id);
        const id = esc(cable.id);
        const unit = esc(this.cableUnitWord ? this.cableUnitWord() : 'ft');
        const head = `<div class="fp-h">${_h('MTP breakouts')}</div>`;
        if (!ends.length) {
            return head + `<p class="fp-muted fp-mtp-none">${_h('None yet. Each end of an MTP that plugs into a processor or a box gets an MTP breakout and a patch cable to each port. Where it meets another fiber at a barrel, the barrel joins them.')}</p>`;
        }
        const lenOf = (patch) => { const n = this.parseCableLength(patch && patch.ft); return Number.isFinite(n) && n > 0 ? String(n) : ''; };
        let html = head + `<p class="fp-muted">${_h('An MTP cannot plug straight into a processor or a box: each end plugs into an MTP breakout, and a patch cable runs from it to each port.')} ${_h('Blank = plugs straight in, no cable.')}</p>`;
        for (const end of ['processor', 'box']) {
            const mine = ends.filter(e => e.end === end);
            if (!mine.length) continue;
            const to = this.fiberMtpBreakoutTo(cable, end);
            html += `<div class="fp-ced fp-mtp-end" data-fp-mtp-end="${end}"><label class="fp-ced-wide">${esc(_t(MTP_END_WORDS[end]))} · ${_h('MTP breakout to')}`
                + `<select data-fp-mtpto="${end}" data-id="${id}">${MTP_BREAKOUT_CONNECTORS.map(c => `<option${c === to ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>`;
            for (const g of mine) {
                const where = mine.length > 1 || g.at ? `${g.at ? this._fpPlaceWords(g.at) : _t('No location')} · ` : '';
                const fts = g.links.map(l => lenOf(l.patch));
                // the cables as they are: two links share an opticalCON QUAD
                const n = g.patches.length;
                const unitWord = this.cableUnitWord ? this.cableUnitWord() : 'ft';
                const count = n < g.links.length ? _tn('{n} patch cable, {links} links ({unit})', '{n} patch cables, {links} links ({unit})', n, { links: g.links.length, unit: unitWord })
                    : _tn('{n} patch cable ({unit})', '{n} patch cables ({unit})', n, { unit: unitWord });
                if (fts.every(v => v === fts[0])) {
                    html += `<label class="fp-ced-wide">${esc(where)}${esc(count)}<input type="text" inputmode="decimal" data-fp-mtpft="${end}" data-at="${esc(g.at || '')}" data-id="${id}" value="${esc(fts[0])}" placeholder="${_h('length')}"></label>`;
                } else {
                    g.links.forEach((l, i) => {
                        const input = l.signal ? l.title : `${this._fpBoxTitle(l.box)} ${l.title}`;
                        const who = !l.signal && end !== 'box' && l.proc && l.proc.name ? _t('{processor} to {input}', { processor: l.proc.name, input }) : input;
                        const ref = l.signal ? `data-signal="${esc(l.signal.id)}" data-side="${l.side}"` : `data-box="${esc(l.box.id)}" data-key="${esc(l.key)}"`;
                        html += `<label>${esc(where)}${esc(who)} (${unit})<input type="text" inputmode="decimal" data-fp-mtpft="${end}" ${ref} data-id="${id}" value="${esc(fts[i])}" placeholder="${_h('length')}"></label>`;
                    });
                }
            }
            html += `</div>`;
        }
        return html;
    }

    // A location, or a screen a signal ends at, by its name.
    _fpPlaceWords(at) {
        if (String(at).startsWith('screen:')) {
            const layer = ((this.project && this.project.layers) || []).find(l => String(l.id) === String(at).slice(7));
            return layer ? String(layer.name || '') : _t('A screen');
        }
        return this._fpBeachName(at) || _t('No location');
    }

    // A pick or a length on the MTP's panel, sent as one request.
    _fpMtpField(el) {
        const cable = this.getFiberCable(el.getAttribute('data-id'));
        if (!cable) return;
        const boxIds = [...new Set(this.fiberMtpEnds(cable.id).flatMap(e => e.links.filter(l => l.box).map(l => l.box.id)))];
        if (this._fpRefuseLocked(boxIds)) { this._fpRender(); return; }
        const v = String(el.value || '').trim();
        const to = el.getAttribute('data-fp-mtpto');
        if (to) {
            if (v === this.fiberMtpBreakoutTo(cable, to)) return;
            this._fpGesture(null, () => this.setMtpBreakout(cable, to, v, this._fpAct('Change MTP Breakout')));
            return;
        }
        const end = el.getAttribute('data-fp-mtpft');
        const read = v ? this.readTypedLength(v, 'patch cable') : { ok: true, n: '' };
        if (!read.ok) { this._fpRender(); return; }
        const boxId = el.getAttribute('data-box');
        const signalId = el.getAttribute('data-signal');
        sendClientLog('fiber_plan_mtp_patch_length', { cable: cable.name || cable.id, end, box: boxId || null, signal: signalId || null, ft: read.n }, { area: 'fiber' });
        if (signalId) {
            const body = { patches: { [el.getAttribute('data-side')]: read.n === '' ? null : read.n } };
            this._fpGesture(null, () => this._processorRequest(`/api/fiber-signals/${encodeURIComponent(signalId)}`, 'PUT', body, this._fpAct('Set Patch Cable Length')));
            return;
        }
        if (boxId) {
            const box = this.fiberBoxById(boxId);
            if (box) this._fpGesture(null, () => this.setMtpPatchLength(box, el.getAttribute('data-key'), end, read.n, this._fpAct('Set Patch Cable Length')));
            return;
        }
        const at = el.getAttribute('data-at') || null;
        this._fpGesture(null, () => this.setFiberCable(cable.id, { mtpPatch: { end, at, ft: read.n === '' ? null : read.n } }, this._fpAct('Set Patch Cable Length')));
    }

    _fpBeachSelect(kind, id, beachId) {
        const beaches = typeof this.getBeaches === 'function' ? this.getBeaches() : [];
        return `<select class="fp-select" data-fp-beach="${kind}" data-id="${esc(id)}"><option value="">${_h('No location')}</option>`
            + beaches.map(b => `<option value="${esc(b.id)}"${b.id === beachId ? ' selected' : ''}>${esc(b.name)}</option>`).join('') + '</select>';
    }

    _fpSetBeach(sel) {
        return this._fpGesture(null, () => this._fpPlace(sel.getAttribute('data-fp-beach'), sel.getAttribute('data-id'), sel.value || null));
    }

    _fpStrandGrid(cable, users) {
        const n = Math.max(0, Number(cable.strands) || 0);
        if (!n || n > 96 || (this.fiberCableIsSnake && this.fiberCableIsSnake(cable))) return '';
        const taken = new Set();
        users.forEach(u => ((u.i.link && u.i.link.strands) || []).forEach(s => taken.add(Number(s))));
        const bad = new Set(this.fiberBadStrands ? this.fiberBadStrands(cable) : []);
        const cells = [];
        for (const s of this._fpPositions(cable)) {
            const sw = this.fiberStrandSwatch(s, cable);
            const on = taken.has(s);
            const style = on ? `background:${sw.base}${sw.tracer ? `;background-image:linear-gradient(transparent 40%, ${sw.tracer} 40%, ${sw.tracer} 60%, transparent 60%)` : ''}` : '';
            cells.push(`<span class="fp-strand${on ? ' on' : ''}${bad.has(s) ? ' bad' : ''}" title="${esc(this.fiberStrandName(s, cable))}" style="${style}">${bad.has(s) ? '✕' : this.fiberCableIsPlain(cable) ? s : ''}</span>`);
        }
        return `<div class="fp-strands">${cells.join('')}</div>`;
    }

    // What the cable puts on the show pull list: the cable, the
    // extensions at its boxes, counted by kind and length, and an MTP's
    // breakouts with the patch cables at its processor end.
    _fpCablePull(cable, users) {
        const ft = this.parseCableLength ? this.parseCableLength(cable.ft) : NaN;
        const kind = this.fiberCableTypeText ? this.fiberCableTypeText(cable) : cable.kind;
        const out = [`1 × ${kind}${Number.isFinite(ft) && ft > 0 ? ` · ${this.pullLengthText(ft)}` : ''}`];
        const ext = new Map();
        const count = (t) => ext.set(t, (ext.get(t) || 0) + 1);
        if (cable.kind === 'mtp') {
            // its breakouts, and every patch cable at both ends as the
            // cables are (two links share an opticalCON QUAD)
            for (const e of this.fiberMtpEnds(cable.id)) {
                count(`${this.fiberMtpBreakoutType(cable, e.end)} · ${e.end === 'box' ? _t('box end') : _t('processor end')}`);
                for (const g of e.patches) if (this.fiberPatchHasLength(g)) count(this.fiberMtpPatchText(e, g));
            }
        }
        for (const u of users) {
            if (cable.kind === 'mtp') break;
            const e = this.fiberLinkExtension ? this.fiberLinkExtension(u.i) : null;
            if (!e) continue;
            count(this.fiberExtensionText ? this.fiberExtensionText(e, cable) : _t('extension'));
        }
        for (const [t, n] of ext) out.push(`${n} × ${t}`);
        return out;
    }

    _fpInspectorAction(act, el) {
        const st = this._fpState();
        const id = el.getAttribute('data-id');
        if (act === 'del-location') { this._fpDeleteLocation(id); return; }
        if (act === 'strand-labels') { this._fpSetLabels([id], el.getAttribute('data-mode')); return; }
        if (act === 'link-mode') { this._fpSetLinkMode(id, el.getAttribute('data-mode') === 'bidi'); return; }
        if (act === 'fiber-mode') {
            const want = el.getAttribute('data-mode') === 'bidi';
            const m = st.model;
            const boxes = el.getAttribute('data-kind') === 'proc'
                ? this._fpProcBoxes(m.procs.find(q => q.key === id)) : [m.byBox.get(id)].filter(Boolean);
            this._fpSetFiberMode(boxes, want);
            return;
        }
        if (act === 'edit-cable') { this._fpState().selected = { kind: 'cable', id }; this._fpRender(); }
        else if (act === 'strands') {
            if (typeof this.openStrands === 'function') this.openStrands(id);
            else this._fpOpenCableWindow(id);
        } else if (act === 'phone') {
            this._fpPatchOnPhone(id);
        } else if (act === 'add-link') {
            const [boxId, key] = id.split(':');
            const inp = st.model.byBox.get(boxId).inputs.find(i => i.key === key);
            if (inp && inp.from) this._fpOpenAddFiber(inp.from.out.id, id);
        } else if (act === 'clear-link') {
            const [boxId, key] = id.split(':');
            const b = st.model.byBox.get(boxId);
            const inp = b.inputs.find(i => i.key === key);
            if (this._fpRefuseLocked([boxId])) return;
            this._fpGesture(null, () => this.setFiberLink(b.box, key, { cable: null }, this._fpAct(this._fpLinkCat(inp) ? 'Unpatch Cat Snake' : 'Clear Fiber Link')));
        } else if (act === 'delete-cat') this._fpDeleteCat(id);
        else if (act === 'select-link') {
            st.selected = { kind: 'link', id };
            this._fpRender();
        } else if (act === 'select-cable') {
            st.selected = { kind: 'cable', id };
            this._fpRender();
        } else if (act === 'patch-screen') this._fpOpenPatchScreen(id);
        else if (act === 'add-location') this._fpAddLocation();
        else if (act === 'auto-now') this._fpAutoPatchAll(true);
        else if (act === 'add-barrel') this._fpOpenAddBarrel(id);
        else if (act === 'apart-fix') this._fpApartFix(id, el.getAttribute('data-side'));
        else if (act === 'clear-end') { st.selected = null; this._fpClearEnd(id); }
        else if (act === 'unpatch-fiber') this._fpUnpatch({ kind: 'cable', cable: id, strands: [] }, 'fiber');
        else if (act === 'remove-barrel') {
            st.selected = null;
            this._fpGesture(null, () => this._fpSaveBarrels(this.fiberPlanBarrels().filter(b => b.id !== id), 'Remove Barrel', this._fpOpenBarrels().filter(b => b.id !== id)));
        }
    }

    // ---- the windows -------------------------------------------------------

    _fpCloseModal() {
        const host = document.getElementById('fp-modal-host');
        if (host) host.innerHTML = '';
    }

    _fpModal(title, body, ok, onOk, wide = false) {
        const host = document.getElementById('fp-modal-host');
        host.innerHTML = `<div class="fp-dim"></div><div class="fp-modal${wide ? ' wide' : ''}" role="dialog" aria-label="${esc(title)}">`
            + `<div class="fp-modal-head">${esc(title)}</div><div class="fp-modal-body">${body}</div>`
            + `<div class="fp-modal-foot"><button type="button" class="fp-btn" data-fp-m="cancel">${_h('Cancel')}</button>`
            + `<button type="button" class="fp-btn primary" data-fp-m="ok">${esc(ok)}</button></div></div>`;
        const modal = host.querySelector('.fp-modal');
        host.querySelector('.fp-dim').addEventListener('click', () => this._fpCloseModal());
        modal.addEventListener('click', (e) => {
            const q = e.target.closest('[data-fp-q]');
            if (q) {
                const group = q.getAttribute('data-fp-q');
                modal.querySelectorAll(`[data-fp-q="${group}"]`).forEach(b => b.classList.toggle('on', b === q));
                modal.dispatchEvent(new CustomEvent('fp-pick', { detail: { group, value: q.getAttribute('data-v') } }));
                return;
            }
            const m = e.target.closest('[data-fp-m]');
            if (!m) return;
            if (m.getAttribute('data-fp-m') === 'cancel') { this._fpCloseModal(); return; }
            // what the window does is one gesture, one undo step: onOk
            // returns its promise (or true to stay open)
            let keep = false;
            this._fpGesture(null, () => {
                const r = onOk(modal);
                if (r === true) { keep = true; return null; }
                return r;
            });
            if (keep !== true) this._fpCloseModal();
        });
        const first = modal.querySelector('input[type="text"]');
        if (first) first.focus();
        return modal;
    }

    _fpPick(modal, group) {
        const b = modal.querySelector(`[data-fp-q="${group}"].on`);
        return b ? b.getAttribute('data-v') : null;
    }

    _fpQk(group, value, label, on, sub = '') {
        return `<button type="button" class="fp-qk${on ? ' on' : ''}" data-fp-q="${group}" data-v="${esc(value)}"><b>${esc(label)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</button>`;
    }

    // A name asked of the person: a promise of the text, or null when the
    // window is canceled.
    _fpAskText(title, label, value = '') {
        return new Promise((resolve) => {
            let done = false;
            this._fpPrompt(title, label, value, (v) => { done = true; resolve(v); });
            const host = document.getElementById('fp-modal-host');
            const watch = new MutationObserver(() => { if (!done && !host.querySelector('.fp-modal')) { watch.disconnect(); done = true; resolve(null); } });
            watch.observe(host, { childList: true });
        });
    }

    // The links (box:key) whose box feeds no locked screen. With `say`, the
    // ones left out are named in the locked error, once.
    _fpUnlockedLinks(linkIds, say = false) {
        const ok = linkIds.filter(id => !this._fpLockedFor([id.split(':')[0]]).length);
        if (say && ok.length < linkIds.length) this._fpRefuseLocked(linkIds.filter(id => !ok.includes(id)).map(id => id.split(':')[0]));
        return ok;
    }

    _fpPrompt(title, label, value, done) {
        this._fpModal(title, `<label class="fp-label" for="fp-prompt">${esc(label)}</label><input id="fp-prompt" type="text" class="fp-input" value="${esc(value)}">`, _t('Save'), (modal) => {
            const v = modal.querySelector('#fp-prompt').value.trim();
            if (!v) return true;
            return done(v);
        });
    }

    // Add fiber: from a drag (or a click on a link with none). The output
    // and the box are filled in; the fiber is picked - one of the show's
    // cables with strands free, or a new one made and linked in one step.
    _fpOpenAddFiber(outId, inId) {
        const st = this._fpState();
        const a = st.layout.dots.get(outId), z = st.layout.dots.get(inId);
        if (!a || !z) return;
        const b = z.box, inp = z.input;
        if (this._fpRefuseLocked([b.id])) return;
        // a barrel's home run carries its barrel's fiber, never a link of its own
        const homeRuns = new Set(this.fiberPlanBarrels().map(x => x.from));
        const cables = this.getFiberCables().filter(c => !homeRuns.has(c.id)
            && (!(this.fiberCableIsSnake && this.fiberCableIsSnake(c)) || b.box.copperLinks));
        const t = this._fpTakes(inId);
        const fits = cables.map(c => ({ c, free: this._fpFreeCount(c, [t], true) }))
            .filter(x => (inp.cable && inp.cable.id === x.c.id) || x.free >= (this.fiberCableIsSnake && this.fiberCableIsSnake(x.c) ? 1 : t.width));
        const current = inp.cable ? inp.cable.id : null;
        // the fiber it is on, the one its output is on, the box's own, the first
        const near = [(this._fpRunOut(t.outId) || {}).cable, ...b.inputs.filter(i => i.cable).map(i => i.cable.id)].find(id => fits.some(x => x.c.id === id));
        const pick = inp.copper ? 'cat-now' : current || near || (fits[0] ? fits[0].c.id : 'new');
        const cat = !!b.box.copperLinks;
        const procSpr = this._fpSprite(a.proc.deviceId), boxSpr = this._fpSprite(b.deviceId);
        const ext = this.fiberLinkExtension ? this.fiberLinkExtension(inp) : null;
        const body = `<div class="fp-route">`
            + `<div class="fp-end">${this._fpSpriteHtml({ ...procSpr, w: Math.round(procSpr.w / 2), h: Math.round(procSpr.h / 2) }, a.proc.model)}<div><b>${esc(a.proc.name)} · ${esc(a.out.title)}</b><span>${esc(a.proc.model)}</span></div></div>`
            + `<b class="fp-arrow">→</b>`
            + `<div class="fp-end">${this._fpSpriteHtml({ ...boxSpr, w: Math.round(boxSpr.w / 2), h: Math.round(boxSpr.h / 2) }, b.title)}<div><b>${esc(b.title)} · ${esc(inp.title)}</b><span>${esc(b.layers.map(l => l.name).join(', ') || '')}</span></div></div>`
            + `<span class="fp-filled">${_h('Filled in from your drag')}</span></div>`
            + `<div class="fp-h">${cat ? _h('Fiber or Cat') : _h('Fiber')}</div><div class="fp-qks">`
            + (inp.copper ? this._fpQk('cable', 'cat-now', this.copperLinkName(inp.copper), true, _t('on it now')) : '')
            + fits.map(x => this._fpQk('cable', x.c.id, x.c.name || x.c.id, x.c.id === pick,
                x.c.id === current ? _t('on it now') : `${this.fiberCableShortKind ? this.fiberCableShortKind(x.c) : x.c.kind} · ${_t('{n} free', { n: x.free })}`)).join('')
            + this._fpQk('cable', 'new', _t('+ New fiber'), pick === 'new', _t('make one')) + (cat ? this._fpCatNewQks('cable') : '') + `</div>`
            + `<div class="fp-new"${pick === 'new' ? '' : ' hidden'}>`
            + this._fpNewFiberForm(12) + `</div>` + (cat ? this._fpCatForm() : '')
            + `<div class="fp-h fp-for-fiber">${_h('Fan-out at the box')}</div><div class="fp-qks fp-for-fiber">${this._fpQk('ext', 'none', _t('None'), !ext)}${FIBER_EXTENSION_KINDS.map(([v, t]) => this._fpQk('ext', v, _t(t), !!ext && ext.kind === v)).join('')}`
            + `<input id="fp-ext-ft" type="text" class="fp-input fp-input-sm" placeholder="${_h('length')}" value="${esc(ext && ext.ft != null ? ext.ft : '')}" aria-label="${_h('Fan-out length')}"></div>`
            + `<p class="fp-muted fp-for-fiber">${_h("An MTP always gets an MTP breakout at each end, with a patch cable to each port: a length here is its patch cable's at the box.")}</p>`;
        const had = inp.cable || inp.copper;
        const modal = this._fpModal(cat ? (had ? _t('Change cable') : _t('Add fiber or Cat')) : inp.cable ? _t('Change fiber') : _t('Add fiber'), body, had ? _t('Save') : cat ? _t('Add cable') : _t('Add fiber'), (m) => {
            return this._fpCommitAddFiber(m, b, inp, current);
        }, true);
        modal.addEventListener('fp-pick', (e) => { if (e.detail.group === 'cable') modal.querySelector('.fp-new').hidden = e.detail.value !== 'new'; });
        this._fpWireNewFiber(modal);
        if (cat) this._fpWireCat(modal, 'cable', pick);
    }

    // A new fiber's fields - kind, strands, ends, name, length - for every
    // window that makes one, and what they say as the request's body.
    _fpNewFiberForm(strands) {
        return `<div class="fp-h">${_h('Kind')}</div><div class="fp-qks">${[['tac', 'TAC'], ['opticalcon-duo', 'opticalCON DUO'], ['opticalcon-quad', 'opticalCON QUAD'], ['mtp', 'MTP / MPO']].map(([v, t], i) => this._fpQk('kind', v, t, i === 0)).join('')}</div>`
            + `<div class="fp-h fp-for-strands">${_h('Strands')}</div><div class="fp-qks fp-for-strands">${[...new Set([...FIBER_STRAND_SUGGESTIONS, strands])].sort((a, b) => a - b).map(n => this._fpQk('strands', n, String(n), n === strands)).join('')}</div>`
            + `<div class="fp-h fp-for-ends">${_h('Ends')}</div><div class="fp-qks fp-for-ends">${TAC_CONNECTORS.map(c => this._fpQk('ends', c, c, c === 'LC duplex')).join('')}</div>`
            + `<div class="fp-grid3"><div><label class="fp-label" for="fp-new-name">${_h('Name')}</label><input id="fp-new-name" type="text" class="fp-input"></div>`
            + `<div><label class="fp-label" for="fp-new-ft">${_h('Length ({unit})', { unit: this.cableUnitWord ? this.cableUnitWord() : 'ft' })}</label><input id="fp-new-ft" type="text" class="fp-input" inputmode="decimal"></div><div></div></div>`;
    }

    // The name a new fiber gets while the person types none: the show's
    // next one for its kind, TAC B or MTP A, from the one rule that names
    // them (the server's, processor_catalog fiber_default_name). Shown in
    // the empty Name box, it follows the kind picked, comes back when the
    // box is cleared, and is what is saved (_fpNewName).
    _fpNames(skip = []) {
        const q = skip.map(s => `skip=${encodeURIComponent(s)}`).join('&');
        return fetch(`/api/fiber-cables/names${q ? `?${q}` : ''}`).then(r => r.json()).then(d => (d && d.names ? { ...d.names, cat: d.cat || {} } : {})).catch(() => ({}));
    }

    _fpSuggestName(modal, input = '#fp-new-name', skip = []) {
        let names = {};
        // (a pick of a size too: mtp-12 is named as an MTP)
        const show = (kind) => { const el = modal.querySelector(input); if (el) el.placeholder = names[String(kind || this._fpPick(modal, 'kind') || 'tac').replace(/-\d+$/, '')] || ''; };
        modal.addEventListener('fp-pick', (e) => { if (e.detail.group === 'kind') show(e.detail.value); });
        modal._fpNamesIn = this._fpNames(skip).then(n => { names = n; show(); });
        return modal._fpNamesIn;
    }

    _fpNewName(modal, input = '#fp-new-name') {
        const el = modal.querySelector(input);
        return el ? el.value.trim() || el.placeholder || '' : '';
    }

    _fpNameField(id, label = _t('Name')) {
        return `<label class="fp-label" for="${id}">${esc(label)}</label><input id="${id}" type="text" class="fp-input">`;
    }

    _fpWireNewFiber(modal) {
        this._fpSuggestName(modal);
        modal.addEventListener('fp-pick', (e) => {
            const { group, value } = e.detail;
            if (group !== 'kind') return;
            const counted = value === 'tac' || value === 'mtp';
            modal.querySelectorAll('.fp-for-strands').forEach(n => { n.hidden = !counted; });
            modal.querySelectorAll('.fp-for-ends').forEach(n => { n.hidden = value !== 'tac'; });
        });
    }

    _fpReadNewFiber(modal) {
        const kind = this._fpPick(modal, 'kind') || 'tac';
        const body = { kind };
        if (kind === 'tac' || kind === 'mtp') body.strands = Number(this._fpPick(modal, 'strands')) || 12;
        if (kind === 'tac') body.connector = this._fpPick(modal, 'ends') || 'LC duplex';
        const name = this._fpNewName(modal);
        const ft = modal.querySelector('#fp-new-ft').value.trim();
        if (name) body.name = name;
        if (ft) body.ft = ft;
        return body;
    }

    _fpCommitAddFiber(modal, b, inp, current) {
        const cableId = this._fpPick(modal, 'cable');
        if (this._fpCatPick(cableId)) return this._fpMakeCat(modal, cableId, [`${b.id}:${inp.key}`]);
        const extKind = this._fpPick(modal, 'ext');
        const extFt = modal.querySelector('#fp-ext-ft').value.trim();
        // a fiber started by letting go on a location: its barrel next
        const st = this._fpState();
        const land = st.afterFiber && st.afterFiber.inId === `${b.id}:${inp.key}` ? st.afterFiber : null;
        st.afterFiber = null;
        const thenBarrel = () => {
            if (!land) return;
            this._fpRender();
            const nb = st.model.byBox.get(b.id);
            const ni = nb && nb.inputs.find(i => i.key === inp.key);
            if (ni && ni.cable) this._fpOpenAddBarrel(ni.cable.id, land.beachId);
        };
        const afterExt = () => {
            // (Cat plugs straight into the box: no fan-out)
            if (cableId === 'cat-now' || this._fpIsSnake(this.getFiberCable(cableId))) return Promise.resolve();
            // (an MTP's patch cable at the box is always there: its length only)
            const now = this.fiberBoxLinks(this.fiberBoxById(b.box.id) || b.box).find(l => l.key === inp.key);
            if (now && now.cable && now.cable.kind === 'mtp') {
                return extFt ? this.setFiberExtension(b.box, inp.key, { kind: 'patch', ft: extFt }, this._fpAct('Set Patch Cable Length')) : Promise.resolve();
            }
            const had = this.fiberLinkExtension ? this.fiberLinkExtension(inp) : null;
            if (extKind === 'none') return had ? this.setFiberExtension(b.box, inp.key, null, this._fpAct('Remove Fan-out')) : Promise.resolve();
            const body = { kind: extKind };
            if (extFt) body.ft = extFt;
            return this.setFiberExtension(b.box, inp.key, body, this._fpAct('Set Fan-out'));
        };
        if (cableId === 'new') {
            const body = this._fpReadNewFiber(modal);
            sendClientLog('fiber_plan_add_fiber', { box: b.title, key: inp.key, kind: body.kind, strands: body.strands || null }, { area: 'fiber' });
            const linkId = `${b.id}:${inp.key}`;
            return this._fpNewFiber(body, 'Add Fiber').then(c => {
                const spot = c && this._fpInputSpot(c, this._fpTakes(linkId));
                const jobs = spot && this._fpWithOutputs([{ t: this._fpTakes(linkId), ...spot, link: true }]);
                if (jobs) return this._fpPutLinks(jobs).then(() => this._fpAct('Add Fiber'));
                if (c) this._fpSayNoRoom(c, this._fpTakes(linkId).width, { free: this._fpFreeCount(c, [], true) });
            }).then(afterExt).then(thenBarrel);
        } else if (cableId && cableId !== 'cat-now' && cableId !== current) {
            sendClientLog('fiber_plan_link_fiber', { box: b.title, key: inp.key, cable: cableId }, { area: 'fiber' });
            return Promise.resolve(this._fpDropInput(`${b.id}:${inp.key}`, this.getFiberCable(cableId))).then(afterExt).then(thenBarrel);
        }
        return afterExt();
    }

    // A fiber's details as fields in the side panel: each saves on change.
    _fpCableEditor(cable) {
        const id = esc(cable.id);
        const unit = esc(this.cableUnitWord ? this.cableUnitWord() : 'ft');
        const f = (key, label, value, wide = false) => `<label${wide ? ' class="fp-ced-wide"' : ''}>${label}<input type="text" data-fp-cfield="${key}" data-id="${id}" value="${esc(value == null ? '' : value)}"></label>`;
        let ends = '';
        if (cable.kind === 'tac') {
            const list = TAC_CONNECTORS.includes(cable.connector || '') || !cable.connector ? TAC_CONNECTORS : [cable.connector, ...TAC_CONNECTORS];
            ends = `<label>${_h('Ends')}<select data-fp-cfield="connector" data-id="${id}">${list.map(c => `<option${(cable.connector || 'LC duplex') === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>`;
        }
        if (this._fpIsSnake(cable)) return this._fpSnakeEditor(cable, f, unit);
        return `<div class="fp-ced">${f('name', _h('Name'), cable.name || '', true)}${this._fpTypeSelect(cable)}`
            + (cable.kind === 'tac' || cable.kind === 'mtp' ? f('strands', _h('Strands'), cable.strands) : '')
            + f('ft', _h('Length ({unit})', { unit: this.cableUnitWord ? this.cableUnitWord() : 'ft' }), cable.ft)
            + ends + `</div>` + this._fpLabelsRow(cable);
    }

    // A fiber's Type (owner, 2026-12-24): TAC 6 to MTP 24 in place, its
    // patches kept on their strands (app-fiber.js fiberTypeChoices).
    _fpTypeSelect(cable) {
        const now = this.fiberTypeValue(cable);
        return `<label>${_h('Type')}<select data-fp-cfield="type" data-id="${esc(cable.id)}">${this.fiberTypeChoices(cable).map(c => `<option value="${esc(c.value)}"${c.value === now ? ' selected' : ''}>${esc(c.text)}</option>`).join('')}</select></label>`;
    }

    // Change type on a fiber's right-click menu, its type checked: '' for
    // anything but a fiber (a Cat snake has none).
    _fpTypeMenuRow(target) {
        const cable = target && target.kind === 'cable' && !target.cat ? this.getFiberCable(target.cable) : null;
        const list = cable ? this.fiberTypeChoices(cable) : [];
        if (!list.length) return '';
        const now = this.fiberTypeValue(cable);
        return `<div class="menu-option menu-has-submenu" data-fp-typerow="1" tabindex="0"><span class="menu-label-text">${_h('Change type')}</span><div class="menu-submenu menu-checks">`
            + list.map(c => `<div class="menu-option${c.value === now ? ' menu-checked' : ''}" data-fp-type="${esc(c.value)}">${esc(c.text)}</div>`).join('') + `</div></div>`;
    }

    // Change a fiber's type from the panel, the edit window or the
    // right-click menu: one undo step, refused where the fiber feeds a
    // locked screen, nothing on the tab moved.
    _fpChangeType(cableId, value) {
        const cable = this.getFiberCable(cableId);
        if (!cable || !this.fiberTypeBody(cable, value)) return Promise.resolve();
        if (this._fpRefuseLocked(this._fpBoxesOfRun(cable.id, this._fpPositions(cable)))) { this._fpRender(); return Promise.resolve(); }
        return this._fpGesture(null, () => this.changeFiberType(cable, value, this._fpAct('Change Fiber Type'))).then(() => this._fpRender());
    }

    _fpCableField(el) {
        const cable = this.getFiberCable(el.getAttribute('data-id'));
        if (!cable) return;
        let key = el.getAttribute('data-fp-cfield');
        const v = String(el.value || '').trim();
        if (key === 'type') { this._fpChangeType(cable.id, v); return; }
        const snake = this._fpIsSnake(cable);
        const out = snake ? this._fpSnakeField(cable, key, v) : {};
        if (!out) { this._fpRender(); return; }
        if (snake) key = '';      // (read above)
        if (key === 'name') { if (v && v !== cable.name) out.name = v; }
        else if (key === 'ft') { if (v !== String(cable.ft == null ? '' : cable.ft)) out.ft = v || null; }
        else if (key === 'strands') { const n = Number(v); if (n && n !== cable.strands) out.strands = n; }
        else if (key === 'connector') { if (v && v !== cable.connector) out.connector = v; }
        if (!Object.keys(out).length) return;
        sendClientLog('fiber_plan_cable_field', { cable: cable.id, field: Object.keys(out)[0] }, { area: 'fiber' });
        this._fpGesture(null, () => this.setFiberCable(cable.id, out, this._fpAct(snake ? 'Edit Cat Snake' : 'Edit Fiber Cable'))).then(() => {
            // the panel is drawn again: keep the field Tab moved to
            const next = document.activeElement && document.activeElement.getAttribute
                ? document.activeElement.getAttribute('data-fp-cfield') : null;
            this._fpRender();
            const ins = document.getElementById('fp-inspector');
            if (ins) ins.scrollLeft = 0;
            const f = next && document.querySelector(`#fp-inspector [data-fp-cfield="${next}"]`);
            if (f) { f.focus({ preventScroll: true }); if (f.select) f.select(); }
        });
    }

    _fpOpenCableWindow(id) {
        const cable = this.getFiberCable(id);
        if (!cable) return;
        const stranded = cable.kind === 'tac' || cable.kind === 'mtp';
        const now = this.fiberTypeValue(cable);
        const body = `<div class="fp-grid3"><div><label class="fp-label" for="fp-c-name">${_h('Name')}</label><input id="fp-c-name" type="text" class="fp-input" value="${esc(cable.name || '')}"></div>`
            + `<div><label class="fp-label" for="fp-c-type">${_h('Type')}</label><select id="fp-c-type" class="fp-input">${this.fiberTypeChoices(cable).map(c => `<option value="${esc(c.value)}"${c.value === now ? ' selected' : ''}>${esc(c.text)}</option>`).join('')}</select></div>`
            + `<div class="fp-c-strands"${stranded ? '' : ' hidden'}><label class="fp-label" for="fp-c-strands">${_h('Strands')}</label><input id="fp-c-strands" type="text" class="fp-input" value="${esc(stranded ? cable.strands : '')}"></div>`
            + `<div><label class="fp-label" for="fp-c-ft">${_h('Length ({unit})', { unit: this.cableUnitWord ? this.cableUnitWord() : 'ft' })}</label><input id="fp-c-ft" type="text" class="fp-input" value="${esc(cable.ft == null ? '' : cable.ft)}"></div>`
            + `</div>` + (cable.kind === 'tac' ? `<div class="fp-h fp-c-ends">${_h('Ends')}</div><div class="fp-qks fp-c-ends">${TAC_CONNECTORS.map(c => this._fpQk('ends', c, c, (cable.connector || '') === c)).join('')}</div>` : '');
        const modal = this._fpModal(cable.name ? _t('Edit {name}', { name: cable.name }) : _t('Edit fiber'), body, _t('Save'), (m) => {
            const type = m.querySelector('#fp-c-type').value;
            const out = this.fiberTypeBody(cable, type) || {};
            const kind = out.kind || cable.kind;
            const name = m.querySelector('#fp-c-name').value.trim();
            const ft = m.querySelector('#fp-c-ft').value.trim();
            if (name && name !== cable.name) out.name = name;
            if (ft !== String(cable.ft == null ? '' : cable.ft)) out.ft = ft || null;
            const s = m.querySelector('#fp-c-strands');
            if (kind === 'tac' || kind === 'mtp') {
                const n = Number(s.value);
                if (n && (out.kind || n !== cable.strands)) out.strands = n;
                else if (!out.kind) delete out.strands;
            }
            const ends = kind === 'tac' && cable.kind === 'tac' ? this._fpPick(m, 'ends') : null;
            if (ends && ends !== cable.connector) out.connector = ends;
            if (!Object.keys(out).length) return undefined;
            if (out.kind) {
                if (this._fpRefuseLocked(this._fpBoxesOfRun(cable.id, this._fpPositions(cable)))) return true;
                sendClientLog('fiber_type_change', { cable: cable.id, name: cable.name, from: now, to: type }, { area: 'fiber' });
            }
            return this.setFiberCable(cable.id, out, this._fpAct(out.kind ? 'Change Fiber Type' : 'Edit Fiber Cable'));
        });
        // the Strands box follows the type picked; the Ends are a TAC's own
        modal.querySelector('#fp-c-type').addEventListener('change', (e) => {
            const [kind, n] = String(e.target.value).split(':');
            const box = modal.querySelector('.fp-c-strands');
            box.hidden = !(kind === 'tac' || kind === 'mtp');
            if (!box.hidden) modal.querySelector('#fp-c-strands').value = n;
            modal.querySelectorAll('.fp-c-ends').forEach(el => { el.hidden = kind !== 'tac'; });
        });
    }

    // What one barrel record takes, by the one rule the pull list, the show
    // pull sheet and the binder count with (fiber-strands.js
    // fiberBarrelShares): one barrel for every strand (owner, 2026-12-21:
    // "barrels are one per strand, always", LC duplex included), one coupler
    // where an MTP or an opticalCON meets another - and a coupler two
    // records at one place share counted once, on the first. { qty,
    // shared, sharedWith, units, type, per }, null for an open barrel.
    fiberBarrelPull(bar) {
        const r = bar ? this._fpBarrelShares().get(bar.id) : null;
        return r && (r.qty || r.shared) ? r : null;
    }

    // fiberBarrelShares for the show as it is, worked out once per change.
    _fpBarrelShares() {
        const p = this.project || {};
        const c = this._fpShareCache;
        if (c && c.plan === p.fiberPlan && c.cables === p.fiberCables && c.lang === lrdI18n.lang()) return c.shares;
        const shares = fiberBarrelShares(p);
        this._fpShareCache = { plan: p.fiberPlan, cables: p.fiberCables, lang: lrdI18n.lang(), shares };
        return shares;
    }

    // The barrel records a record shares its barrel with, by name: "bar1"
    // reads as its name, else its fiber and first strand.
    _fpBarrelWho(ids) {
        return ids.map(id => {
            const b = this._fpAllBarrels().find(x => x.id === id);
            if (!b) return _t('another barrel');
            if (b.name) return b.name;
            const up = this.getFiberCable(b.from);
            const f = this._fpBarrelMap(b)[0];
            return `${(up && up.name) || _t('the fiber')} ${f ? this._fpStrandShort(f, up) : ''}`.trim();
        }).join(', ');
    }

    // How a barrel record counts, in words: "one for every strand".
    _fpBarrelPerWords(per) {
        return per === 'cable' ? _t('one coupler for the whole cable') : _t('one for every strand');
    }

    fiberBarrelPullText(bar) {
        const r = this.fiberBarrelPull(bar);
        if (!r) return '';
        const own = r.qty ? fiberBarrelQtyText(fiberBarrelJoin(this.getFiberCable(r.from), this.getFiberCable(r.to)), r.per, r.qty) : '';
        if (!r.shared) return own;
        const names = { barrels: own, barrel: r.type, name: this._fpBarrelWho(r.sharedWith) };
        return own ? _t('{barrels}, in the same {barrel} as {name}', names) : _t('In the same {barrel} as {name}', names);
    }

    // Add barrel: a fiber that reaches a box breaks at a location, and a
    // fiber of the same kind runs to it from the processor side.
    _fpOpenAddBarrel(cableId, atBeach) {
        const st = this._fpState();
        const m = st.model;
        const used = new Set();
        for (const b of (m ? m.boxes : [])) for (const i of b.inputs) if (i.cable) used.add(i.cable.id);
        const into = new Set(this.fiberPlanBarrels().map(b => b.to));
        const from = new Set(this.fiberPlanBarrels().map(b => b.from));
        const cables = this.getFiberCables().filter(c => used.has(c.id) && !into.has(c.id)
            && !(this.fiberCableIsSnake && this.fiberCableIsSnake(c)));
        if (!cables.length) { this._toast(_t('Give a box a fiber first; a barrel breaks a fiber that reaches a box.'), true, 5000); return; }
        let down = cables.find(c => c.id === cableId) || cables[0];
        const beaches = typeof this.getBeaches === 'function' ? this.getBeaches() : [];
        // a home run with room: the same size and free, or a bigger one
        // (a cross-point) with enough strands no barrel takes yet
        const takenOf = (id) => { const s = new Set(); for (const b of this._fpAllBarrels().filter(x => x.from === id)) this._fpBarrelMap(b).forEach(n => s.add(n)); return s; };
        const room = (c) => (Number(c.strands) || 0) - takenOf(c.id).size;
        const spare = () => this.getFiberCables().filter(c => !used.has(c.id) && !into.has(c.id) && c.kind === down.kind
            && (from.has(c.id) || Number(c.strands) >= Number(down.strands)) && room(c) >= (Number(down.strands) || 1));
        const build = () => `<div class="fp-h">${_h('Fiber to break')}</div><div class="fp-qks">${cables.map(c => this._fpQk('down', c.id, c.name || c.id, c === down, this.fiberCableShortKind(c))).join('')}</div>`
            + `<div class="fp-h">${_h('Location of the barrel')}</div><div class="fp-qks">${beaches.map((b, i) => this._fpQk('beach', b.id, b.name, atBeach !== undefined ? b.id === atBeach : i === 0)).join('')}${this._fpQk('beach', '', _t('No location'), atBeach !== undefined ? !atBeach : !beaches.length)}</div>`
            + `<div class="fp-h">${_h('Fiber from the processor side')}</div><div class="fp-qks">${spare().map(c => this._fpQk('up', c.id, c.name || c.id, false, `${this.fiberCableShortKind(c)}${Number(c.strands) > Number(down.strands) ? ` · ${_t('{n} free', { n: room(c) })}` : ''}`)).join('')}`
            + `${this._fpQk('up', 'new', _t('+ New {kind}', { kind: this.fiberCableShortKind(down) }), true, _t('same kind and ends'))}</div>`
            + `<div class="fp-grid3 fp-up-new"><div><label class="fp-label" for="fp-bar-name">${_h('Its name')}</label><input id="fp-bar-name" type="text" class="fp-input" value="${esc(`${down.name || 'Fiber'} home run`)}"></div>`
            + `<div><label class="fp-label" for="fp-bar-ft">${_h('Its length ({unit})', { unit: this.cableUnitWord ? this.cableUnitWord() : 'ft' })}</label><input id="fp-bar-ft" type="text" class="fp-input"></div><div></div></div>`
            + `<p class="fp-muted">${_h("Strand 1 meets strand 1, 2 meets 2, all the way through. On a bigger home run already feeding other barrels, this run takes its next free strands. The barrel and the new fiber go on the show pull list at the barrel's location.")}</p>`;
        const modal = this._fpModal(_t('Add barrel'), build(), _t('Add barrel'), (mm) => {
            const beachId = this._fpPick(mm, 'beach') || null;
            const up = this._fpPick(mm, 'up') || 'new';
            if (this._fpRefuseLocked(this._fpBoxesOfRun(down.id, this._fpPositions(down)))) return;
            const nextId = () => {
                const ids = this._fpBarrelIds();
                let n = ids.size + 1;
                while (ids.has(`bar${n}`)) n++;
                return `bar${n}`;
            };
            const add = (fromId) => {
                const up = this.getFiberCable(fromId);
                const bar = { id: nextId(), from: fromId, to: down.id, beachId };
                const want = Number(down.strands) || 1;
                if (takenOf(fromId).size || Number(up && up.strands) !== want) {
                    const taken = takenOf(fromId), fs = [];
                    for (const n of this._fpPositions(up)) if (fs.length < want && !taken.has(n)) fs.push(n);
                    bar.fromStrands = fs;
                }
                return this._fpSaveBarrels([...this.fiberPlanBarrels(), bar], 'Add Barrel');
            };
            if (up !== 'new') return add(up);
            const body = { kind: down.kind };
            if (down.kind === 'tac' || down.kind === 'mtp') body.strands = down.strands;
            if (down.kind === 'tac' && down.connector) body.connector = down.connector;
            const name = mm.querySelector('#fp-bar-name').value.trim();
            const ft = mm.querySelector('#fp-bar-ft').value.trim();
            if (name) body.name = name;
            if (ft) body.ft = ft;
            const before = new Set(this.getFiberCables().map(c => c.id));
            return this.createFiberCable(body, this._fpAct('New Fiber Cable')).then(() => {
                const made = this.getFiberCables().find(c => !before.has(c.id));
                if (made) return add(made.id);
            });
        }, true);
        modal.addEventListener('fp-pick', (e) => {
            if (e.detail.group === 'up') modal.querySelector('.fp-up-new').hidden = e.detail.value !== 'new';
            if (e.detail.group !== 'down') return;
            down = cables.find(c => c.id === e.detail.value) || down;
            modal.querySelector('.fp-modal-body').innerHTML = build();
        });
    }

    // Cross-point (owner, 2026-12-20): at a location, every run gets its
    // own barrel, all fed by one home run - each run takes the next strands
    // of the home run (TAC 24 strands 1-4 to the first TAC 4's 1-4, 5-8
    // to the next...).
    _fpOpenCrossPoint(beachId) {
        const st = this._fpState();
        const m = st.model;
        const bars = this.fiberPlanBarrels();
        const into = new Set(bars.map(b => b.to)), homes = new Set(bars.map(b => b.from));
        const used = new Set();
        for (const b of m.boxes) for (const i of b.inputs) if (i.cable) used.add(i.cable.id);
        const runs = this.getFiberCables().filter(c => used.has(c.id) && !into.has(c.id) && !homes.has(c.id)
            && !(this.fiberCableIsSnake && this.fiberCableIsSnake(c)));
        if (!runs.length) { this._toast(_t('No run is free for a cross-point: give boxes their fibers first (a run already on a barrel is left out).'), true, 5500); return; }
        const sizes = [12, 24, 48, 72, 96, 144];
        const freeOf = (c) => {
            const taken = new Set();
            for (const b of bars.filter(x => x.from === c.id)) this._fpBarrelMap(b).forEach(s => taken.add(s));
            return (Number(c.strands) || 0) - taken.size;
        };
        const homesFree = this.getFiberCables().filter(c => !used.has(c.id) && !into.has(c.id) && c.kind === 'tac');
        const need = (ids) => ids.reduce((a, id) => a + (Number((this.getFiberCable(id) || {}).strands) || 2), 0);
        const body = `<div class="fp-h">${_h('Runs to break here')}</div><div class="fp-xp-runs">${runs.map(c => `<label class="fp-prow"><input type="checkbox" data-fp-run="${esc(c.id)}" checked> <b>${esc(c.name || c.id)}</b> <em>${esc(this.fiberCableShortKind(c))}</em></label>`).join('')}</div>`
            + `<div class="fp-h">${_h('Home run from the processors')}</div><div class="fp-qks">${homesFree.map(c => this._fpQk('home', c.id, c.name || c.id, false, `${this.fiberCableShortKind(c)} · ${_t('{n} free', { n: freeOf(c) })}`)).join('')}${this._fpQk('home', 'new', _t('+ New TAC'), true, _t('sized to fit'))}</div>`
            + `<div class="fp-grid3"><div><label class="fp-label" for="fp-xp-name">${_h('Its name')}</label><input id="fp-xp-name" type="text" class="fp-input" value="${esc(`${this._fpBeachName(beachId) || 'Cross-point'} home run`)}"></div>`
            + `<div><label class="fp-label" for="fp-xp-ft">${_h('Its length ({unit})', { unit: this.cableUnitWord ? this.cableUnitWord() : 'ft' })}</label><input id="fp-xp-ft" type="text" class="fp-input"></div><div></div></div>`
            + `<p class="fp-muted">${_h('Each run takes the next strands of the home run, in order. The barrels show which strand meets which.')}</p>`;
        this._fpModal(_t('Cross-point at {place}', { place: this._fpBeachName(beachId) || _t('this location') }), body, _t('Add barrels'), (mm) => {
            const picked = [...mm.querySelectorAll('[data-fp-run]')].filter(x => x.checked).map(x => x.getAttribute('data-fp-run'));
            if (!picked.length) { this._toast(_t('Pick at least one run.'), true, 3000); return true; }
            if (this._fpRefuseLocked(picked.flatMap(id => this._fpBoxesOfRun(id, this._fpPositions(this.getFiberCable(id)))))) return;
            const home = this._fpPick(mm, 'home') || 'new';
            const total = need(picked);
            const build = (homeId) => {
                const hc = this.getFiberCable(homeId);
                const taken = new Set();
                for (const b of this._fpAllBarrels().filter(x => x.from === homeId)) this._fpBarrelMap(b).forEach(s => taken.add(s));
                const max = Number(hc && hc.strands) || 0;
                let next = 1;
                const list = [...this.fiberPlanBarrels()];
                const ids = this._fpBarrelIds(list);
                let seq = ids.size + 1;
                for (const runId of picked) {
                    const run = this.getFiberCable(runId);
                    const want = Number(run && run.strands) || 2;
                    const fs = [];
                    while (fs.length < want && next <= max) { if (!taken.has(next)) fs.push(next); next++; }
                    if (fs.length < want) { this._toast(_t('{fiber} has no room left for {run}.', { fiber: hc.name || _t('The home run'), run: run.name || _t('a run') }), true, 5000); break; }
                    while (ids.has(`bar${seq}`)) seq++;
                    ids.add(`bar${seq}`);
                    list.push({ id: `bar${seq}`, from: homeId, to: runId, beachId: beachId || null, name: run.name || '', fromStrands: fs });
                }
                sendClientLog('fiber_plan_cross_point', { beachId, runs: picked.length, home: homeId }, { area: 'fiber' });
                return this._fpSaveBarrels(list, 'Add Cross-point');
            };
            if (home !== 'new') return build(home);
            const size = sizes.find(s => s >= total) || 144;
            const b = { kind: 'tac', strands: size, connector: 'LC duplex' };
            const name = mm.querySelector('#fp-xp-name').value.trim();
            const ft = mm.querySelector('#fp-xp-ft').value.trim();
            if (name) b.name = name;
            if (ft) b.ft = ft;
            const before = new Set(this.getFiberCables().map(c => c.id));
            return this.createFiberCable(b, this._fpAct('New Fiber Cable')).then(() => {
                const made = this.getFiberCables().find(c => !before.has(c.id));
                if (made) return build(made.id);
            });
        }, true);
    }

    // Patch LED screen (the beta's window): a screen, how its boxes take
    // light, the inputs of its boxes with what is on each, and the fiber
    // to put the unpatched ones on.
    _fpOpenPatchScreen(layerId) {
        const st = this._fpState();
        const m = st.model;
        if (!m || !m.screens.length) { this._toast(_t('No screen is fed by a box yet. Assign screens to box ports in the Data tab first.'), true, 6000); return; }
        let screen = m.screens.find(s => String(s.layer.id) === String(layerId))
            || (st.selected && st.selected.kind === 'screen' && m.screens.find(s => String(s.layer.id) === String(st.selected.id)))
            || m.screens[0];
        const mode = this.fiberPlanSettings().autoPatch.mode;
        const build = () => {
            const rows = [];
            for (const id of screen.boxes) {
                const b = m.byBox.get(id);
                for (const i of b.inputs) {
                    if (!i.from) continue;
                    const state = i.cable ? `${_t('patched')} · ${i.cable.name}` : i.copper ? `${_t('patched')} · ${this.copperLinkName(i.copper)}` : _t('not patched');
                    const done = !!(i.cable || i.copper);
                    rows.push(`<label class="fp-prow${done ? ' done' : ''}"><input type="checkbox" data-fp-link="${esc(id)}:${esc(i.key)}"${done ? ' checked disabled' : ' checked'}>`
                        + `<b>${esc(i.from.proc.name)} · ${esc(i.from.out.title)}</b><span>→ ${_h('{input} on {box}', { input: i.title, box: b.title })}</span><em>${esc(state)}</em></label>`);
                }
            }
            // (Cat where every input still to patch is on a box that takes it)
            const bare = screen.boxes.map(id => m.byBox.get(id)).filter(b => b.inputs.some(i => i.from && !i.cable && !i.copper));
            const cat = bare.length > 0 && bare.every(b => b.box.copperLinks);
            const fibers = this.getFiberCables().filter(c => !this._fpIsSnake(c));
            const cables = [...fibers, ...(cat ? this.getFiberCables().filter(c => this._fpIsSnake(c) && this._fpFreeCount(c, [], true)) : [])];
            return `<div class="fp-h">${_h('Screen')}</div><div class="fp-qks">${m.screens.map(s => this._fpQk('screen', s.layer.id, s.layer.name, s === screen)).join('')}</div>`
                + `<div class="fp-h fp-for-fiber">${_h('Signal')}</div><div class="fp-qks fp-for-fiber">${this._fpQk('signal', 'auto', _t('As set'), mode === 'auto', _t('what each box is set to'))}${this._fpQk('signal', 'duplex', _t('LED Duplex'), mode === 'duplex', _t('a pair of strands'))}${this._fpQk('signal', 'bidi', _t('LED BiDi'), mode === 'bidi', _t('one strand, sets the link to BiDi'))}</div>`
                + `<div class="fp-h">${_h('Box inputs for this screen')}</div><div class="fp-prows">${rows.join('') || `<p class="fp-muted">${_h('No box input on this screen is fed yet.')}</p>`}</div>`
                + `<div class="fp-h">${cat ? _h('Fiber or Cat') : _h('Fiber')}</div><div class="fp-qks">${cables.map((c, i) => this._fpQk('pcable', c.id, c.name || c.id, i === 0, this.fiberCableShortKind ? this.fiberCableShortKind(c) : c.kind)).join('')}${this._fpQk('pcable', 'new', _t('+ New TAC'), !cables.length, _t('sized to fit'))}${cat ? this._fpCatNewQks('pcable') : ''}</div>`
                + `<div class="fp-new"${cables.length ? ' hidden' : ''}>${this._fpNameField('fp-new-name')}</div>` + (cat ? this._fpCatForm() : '')
                // via a location (owner, 2026-12-20): the fiber runs from a
                // home run through barrels there
                + `<div class="fp-h fp-for-fiber">${_h('Via a location')}</div><div class="fp-qks fp-for-fiber">${this._fpQk('via', '', _t('Direct'), !via, _t('no barrel'))}`
                + `${(this.getBeaches ? this.getBeaches() : []).map(b => this._fpQk('via', b.id, b.name, via === b.id, _t('home run + barrels'))).join('')}`
                + `${this._fpQk('via', 'new', _t('+ New location'), via === 'new', _t('name it next'))}</div>`;
        };
        let via = '';
        const modal = this._fpModal(_t('Patch LED screen'), build(), _t('Patch'), (mm) => {
            const picked = [...mm.querySelectorAll('input[data-fp-link]:checked:not(:disabled)')].map(n => n.getAttribute('data-fp-link'));
            // a box that feeds a locked screen is left as it is, and said
            const links = this._fpUnlockedLinks(picked, true);
            if (!links.length) return false;
            const signal = this._fpPick(mm, 'signal') || 'auto';
            const cable = this._fpPick(mm, 'pcable') || 'new';
            if (this._fpCatPick(cable)) return this._fpMakeCat(mm, cable, links);
            // (Cat runs straight to the box: no location on the way)
            const where = this._fpIsSnake(this.getFiberCable(cable)) ? '' : this._fpPick(mm, 'via') || '';
            const before = new Set(this.getFiberCables().map(c => c.id));
            const done = this._fpPatchLinks(links, cable, signal, cable === 'new' ? this._fpNewName(mm) : null, !where);
            if (!where) return done;
            // a new location is named in a window of its own, once this one
            // has closed; canceling it leaves the run direct
            const viaBeach = where === 'new'
                ? new Promise(res => setTimeout(() => res(this._fpAskText(_t('Add location'), _t('Name, such as HL truss or FOH'))), 0))
                    .then(name => (name ? this.createBeach(name, this._fpAct('Add Location')) : null)).then(b => (b && b.id ? b.id : null))
                : Promise.resolve(where);
            return Promise.all([done, viaBeach]).then(([, beachId]) => {
                if (!beachId) return;
                const made = cable === 'new' ? this.getFiberCables().find(c => !before.has(c.id)) : this.getFiberCable(cable);
                if (made) return this._fpRunViaLocation(made, beachId);
            }).then(() => this._fpOutputsFollow(links));
        }, true);
        this._fpSuggestName(modal);
        this._fpWireCat(modal, 'pcable', this._fpPick(modal, 'pcable'));
        modal.addEventListener('fp-pick', (e) => {
            if (e.detail.group === 'pcable') { modal.querySelector('.fp-new').hidden = e.detail.value !== 'new'; return; }
            if (e.detail.group === 'via') { via = e.detail.value; return; }
            if (e.detail.group !== 'screen') return;
            screen = m.screens.find(s => String(s.layer.id) === e.detail.value) || screen;
            modal.querySelector('.fp-modal-body').innerHTML = build();
            this._fpSuggestName(modal);
            modal._fpCatSync(this._fpPick(modal, 'pcable'));
        });
    }

    // A fiber that reaches boxes runs back to the processor through
    // barrels at a location: onto a home run already there with strands
    // to spare, else a new TAC home run (24, or the next size that holds
    // it), named for the fiber ("TAC A home run").
    _fpRunViaLocation(down, beachId) {
        const bars = this.fiberPlanBarrels();
        if (bars.some(b => b.to === down.id)) { this._toast(_t('{fiber} already runs through barrels.', { fiber: down.name || _t('That fiber') }), true, 4500); return Promise.resolve(); }
        const n = Number(down.strands) || 1;
        const takenOf = (id) => { const s = new Set(); for (const x of bars.filter(y => y.from === id)) this._fpBarrelMap(x).forEach(k => s.add(k)); return s; };
        const homes = this.getFiberCables().filter(c => c.kind === 'tac' && bars.some(x => x.from === c.id && (x.beachId || null) === beachId)
            && (Number(c.strands) || 0) - takenOf(c.id).size >= n);
        const mk = homes.length ? Promise.resolve(homes[0]) : (() => {
            const before = new Set(this.getFiberCables().map(c => c.id));
            const size = [24, 48, 72, 96, 144].find(s => s >= n) || n;
            const name = `${down.name || 'TAC'} home run`;
            const body = { kind: 'tac', strands: size, connector: down.connector || 'LC duplex' };
            if (!this.getFiberCables().some(c => c.name === name)) body.name = name;
            return this.createFiberCable(body, this._fpAct('New Fiber Cable')).then(() => this.getFiberCables().find(c => !before.has(c.id)));
        })();
        return mk.then((hc) => {
            if (!hc) return;
            const taken = takenOf(hc.id), fs = [];
            for (const s of this._fpPositions(hc)) if (fs.length < n && !taken.has(s)) fs.push(s);
            const list = [...this.fiberPlanBarrels()];
            const ids = this._fpBarrelIds(list);
            let i = ids.size + 1;
            while (ids.has(`bar${i}`)) i++;
            const bar = { id: `bar${i}`, from: hc.id, to: down.id, beachId };
            if (fs.some((s, k) => s !== k + 1)) bar.fromStrands = fs;
            sendClientLog('fiber_plan_patch_via', { fiber: down.id, home: hc.id, beachId }, { area: 'fiber' });
            return this._fpSaveBarrels([...list, bar], 'Add Barrel').then(() => {
                const made = this.fiberPlanBarrels().find(x => x.to === down.id);
                const words = made ? this.fiberBarrelPullText(made) : '';
                this._toast(_t('{fiber} runs from {home} through {barrels} at {place}.', { fiber: down.name || _t('The fiber'), home: hc.name || _t('its home run'),
                    barrels: words || _t('a barrel'), place: this._fpBeachName(beachId) || _t('the location') }), false, 4500);
                this._fpRender();
            });
        });
    }

    // Put links (box:key) on one fiber: an existing one's strands, or a new
    // TAC with room for all of them. `signal` null: the toolbar's. All of
    // them or none. `both`: an output saved on a fiber comes along from
    // where it was (_fpWithOutputs).
    async _fpPatchLinks(linkIds, cableId, signal = null, name = null, both = false) {
        const ts = linkIds.map(id => this._fpTakes(id, null, signal)).filter(t => t.b);
        if (!ts.length) return;
        if (this._fpRefuseLocked(ts.map(t => t.b.id))) return;
        sendClientLog('fiber_plan_patch', { links: linkIds.length, cable: cableId, signal: signal || this.fiberPlanSettings().autoPatch.mode }, { area: 'fiber' });
        let cable = cableId === 'new' ? null : this.getFiberCable(cableId);
        const need = ts.reduce((a, t) => a + this._fpFor(t, cable).width, 0);
        if (cable && this._fpSayFiberOnly(ts, cable)) return;
        if (!cable) {
            const body = { kind: 'tac', strands: FIBER_STRAND_SUGGESTIONS.find(n => n >= need) || need, connector: 'LC duplex' };
            if (name && !this.getFiberCables().some(c => String(c.name || '').toLowerCase() === name.toLowerCase())) body.name = name;
            cable = await this._fpNewFiber(body, 'Patch LED Screen');
            if (!cable) return;
        }
        const jobs = this._fpAllot(cable, ts, { link: true });
        if (!jobs) { this._fpSayNoRoom(cable, 0, { free: this._fpFreeCount(cable, ts, true), links: ts.length, need }); return; }
        const all = both ? this._fpWithOutputs(jobs) : jobs;
        if (!all) return;
        await this._fpPutLinks(all);
        this._fpAct('Patch LED Screen');
        this._fpRender();
    }

    // A fiber made inside a gesture: the one made, or null (refused, said).
    async _fpNewFiber(body, action) {
        const before = new Set(this.getFiberCables().map(c => c.id));
        await this.createFiberCable(body, this._fpAct(action));
        return this.getFiberCables().find(c => !before.has(c.id)) || null;
    }

    // ---- auto patch --------------------------------------------------------

    _fpUnpatched() {
        const m = this._fpState().model;
        const out = [];
        if (!m) return out;
        for (const b of m.boxes) for (const inp of b.inputs) if (inp.from && !inp.cable && !inp.copper) out.push({ b, inp });
        return out;
    }

    // Every unpatched input onto a fiber (_fpAutoPatchNow says which).
    // One undo step for the whole patch. A box that feeds a locked screen
    // is left as it is: said once when the person asked (`say`), passed
    // over without a word by the standing half (a box just arrived).
    // `only` (box ids) keeps it to some boxes.
    _fpAutoPatchAll(force = false, say = true, only = null) {
        const s = this.fiberPlanSettings().autoPatch;
        if (!s.on && !force) return Promise.resolve();
        const bare = this._fpUnpatched().filter(t => !only || only.has(t.b.id));
        const keep = new Set(this._fpUnlockedLinks(bare.map(t => `${t.b.id}:${t.inp.key}`), say));
        const todo = bare.filter(t => keep.has(`${t.b.id}:${t.inp.key}`));
        if (!todo.length) return Promise.resolve();
        return this._fpGesture('Auto Patch', () => this._fpAutoPatchNow(todo, s));
    }

    // Where Auto patch puts a bare input, best first (owner, 2026-12-21):
    //   1. the fiber its output is on already, on the output's own strands;
    //   2. a fiber the same box rides;
    //   3. one the boxes on the same card ride, so a backup card with a
    //      fiber of its own stays off the primary's;
    //   4. the rest of a processor's together: the first fiber the
    //      processor's links ride with room for them all, else a new TAC
    //      named for the processor.
    async _fpAutoPatchNow(todo, s) {
        const cardOf = (outId) => String(outId || '').split(':').slice(0, 2).join(':');
        const jobs = [], left = [], busy = new Map();
        const room = (cable, t, over = {}) => {
            const held = new Set([...this._fpBusy(cable, [t], true), ...(busy.get(cable.id) || [])]);
            return this._fpStrandsFor(cable, t.width, held, { prefer: this._fpOwnStrands(cable, t, 'end'), ...over });
        };
        const take = (cable, t, strands) => {
            if (!busy.has(cable.id)) busy.set(cable.id, new Set());
            strands.forEach(n => busy.get(cable.id).add(n));
            jobs.push({ t, cable, strands, link: true });
        };
        // (never onto a Cat snake by itself: only where the person put the
        // output on one, `own`)
        const fits = (id, t, own = false) => {
            const c = this.getFiberCable(id);
            if (!c || (this._fpIsSnake(c) && !(own && t.b.box.copperLinks)) || this.fiberLinkModeRefusal(t.b.box, c)) return null;
            return c;
        };
        const ts = todo.map(x => this._fpTakes(`${x.b.id}:${x.inp.key}`, null, s.mode)).filter(t => t.b);
        const rest = [];
        for (const t of ts) {
            const spot = this._fpRunOut(t.outId);
            const c = spot && fits(spot.cable, t, true);
            const mine = this._fpFor(t, c);
            const strands = c && room(c, mine, { prefer: spot.strands });
            if (strands) take(c, mine, strands); else rest.push(t);
        }
        // (what each box and each card rides: read once what is above is on)
        const rides = (want) => {
            const ids = [];
            const add = (id) => { if (!ids.includes(id)) ids.push(id); };
            for (const j of jobs) if (want(j.t.b.id, j.t.outId)) add(j.cable.id);
            for (const b of this._fpState().model.boxes) for (const i of b.inputs) if (i.cable && i.from && want(b.id, i.from.out.id)) add(i.cable.id);
            return ids;
        };
        for (const t of rest) {
            const near = [...rides((boxId) => boxId === t.b.id), ...rides((boxId, out) => cardOf(out) === cardOf(t.outId))];
            let done = false;
            for (const id of near) {
                const c = fits(id, t);
                const strands = c && room(c, t);
                if (strands) { take(c, t, strands); done = true; break; }
            }
            if (!done) left.push(t);
        }
        sendClientLog('fiber_plan_auto_patch', { links: ts.length, mode: s.mode, near: jobs.map(j => [j.t.linkId, j.cable.id, j.strands]) }, { area: 'fiber' });
        const byProc = new Map();
        for (const t of left) {
            const k = t.inp.from.proc.key;
            if (!byProc.has(k)) byProc.set(k, []);
            byProc.get(k).push(t);
        }
        const fresh = [];
        for (const list of byProc.values()) {
            const proc = list[0].inp.from.proc;
            const need = list.reduce((a, t) => a + t.width, 0);
            const riding = [];
            for (const o of proc.outputs) if (o.input && o.input.cable && !riding.includes(o.input.cable.id)) riding.push(o.input.cable.id);
            const id = riding.find(x => {
                const c = fits(x, list[0]);
                return c && list.every(t => fits(x, t)) && fiberGoodFree(c, new Set([...this._fpBusy(c, list, true), ...(busy.get(x) || [])])).length >= need;
            });
            const c = id ? this.getFiberCable(id) : null;
            const kept = c ? list.map(t => { const n = room(c, t); if (n) take(c, t, n); return n; }) : [];
            const over = list.filter((t, i) => !kept[i]);
            if (over.length) fresh.push({ proc, list: over });
        }
        if (jobs.length) await this._fpPutLinks(jobs);
        // a new fiber is named for its processor: TAC E feeds processor E
        for (const { proc, list } of fresh) await this._fpPatchLinks(list.map(t => t.linkId), 'new', s.mode, `TAC ${proc.name}`);
    }

    // Where the run an output is patched on ends: { cable, strands } of the
    // last fiber it reaches, on through every barrel; null with no output
    // on a fiber, or where it stops at an open barrel.
    _fpRunOut(outId) {
        const e = this.fiberPlanEnds().find(x => x.out === outId);
        return e ? this._fpRunOnFrom(e.cable, e.strands.map(Number)) : null;
    }

    _fpRunOnFrom(cable, strands) {
        for (const seen = new Set(); !seen.has(cable);) {
            seen.add(cable);
            const bar = this._fpAllBarrels().find(b => b.from === cable && this._fpBarrelMap(b).includes(strands[0]));
            if (!bar) return { cable, strands };
            if (!bar.to) return null;
            const map = this._fpBarrelMap(bar), lands = this._fpBarrelLands(bar);
            strands = strands.filter(n => map.includes(n)).map(n => lands[map.indexOf(n)]);
            cable = bar.to;
        }
        return null;
    }

    // Auto patch's standing half: a box that arrives (the hardware tray)
    // with its inputs bare is patched as the setting says.
    //
    // Never after an Undo or a Redo: a box an undo brings back is the show
    // as it was, and a patch then would take a step of its own and cut the
    // Redo off. So a box that is there because the history only moved (to a
    // step that was there before), or while a Redo is still there to take,
    // is only noted; the next patch waits for a box a real edit brings. A
    // show just opened is only noted too.
    _fpAutoPatchNew() {
        const st = this._fpState();
        // (an undo's boxes are still on their way: looked at once it is in)
        if (!st.model || st.gesture || this._restorePutPending > 0 || this._historyWritesOut > 0) return;
        const ids = new Set(st.model.boxes.map(b => b.id));
        const steps = Array.isArray(this.history) ? this.history : [];
        const now = steps[this.historyIndex] || null;
        const was = st.seen;
        const old = !!was && was.show === this._projectEpoch;
        const moved = old && now !== was.step && was.steps.has(now);
        const redo = this.historyIndex < steps.length - 1;
        st.seen = { show: this._projectEpoch, ids, step: now, steps: new Set(steps) };
        if (!old || !this.fiberPlanSettings().autoPatch.on) return;
        // only the boxes that just arrived: an input the person unpatched
        // stays bare until they patch it or run Auto patch again
        const fresh = new Set([...ids].filter(id => !was.ids.has(id)));
        if (!fresh.size) return;
        if (moved || redo) {
            sendClientLog('fiber_plan_auto_patch_held', { reason: moved ? 'history' : 'redo' }, { area: 'fiber' });
            return;
        }
        this._fpAutoPatchAll(false, false, fresh);
    }

    // ---- the binder's run sheet ----------------------------------------------

    // Every sprite the show's devices use, as pixel-crisp canvases the
    // binder can draw (its recorder takes a bitmap: app-binder.js
    // _bRecCtx drawImage). Loaded once; a sheet built before they land
    // draws a box with the model's name in its place.
    _fpPreloadSprites() {
        const st = this._fpState();
        if (!st.spriteCanvas) st.spriteCanvas = new Map();
        return this._fpLoadManifest().then((man) => {
            const ids = new Set();
            for (const p of this._processorsResolved || []) {
                if (!p) continue;
                ids.add(p.deviceId);
                for (const s of p.slots || []) {
                    const c = s && s.card;
                    if (!c) continue;
                    ids.add(c.deviceId);
                    for (const b of c.cvts || []) if (b) ids.add(b.deviceId);
                }
            }
            const waits = [];
            for (const id of ids) {
                const m = man[id];
                if (!m || st.spriteCanvas.has(m.sprite)) continue;
                st.spriteCanvas.set(m.sprite, null);
                const img = new Image();
                waits.push(new Promise((done) => {
                    img.onload = () => {
                        const c = document.createElement('canvas');
                        c.width = m.w * 6; c.height = m.h * 6;
                        const x = c.getContext('2d');
                        x.imageSmoothingEnabled = false;
                        x.drawImage(img, 0, 0, c.width, c.height);
                        st.spriteCanvas.set(m.sprite, c);
                        done();
                    };
                    img.onerror = () => done();
                }));
                img.src = SPRITE_DIR + m.sprite;
            }
            // resolved once every drawing has landed (a binder export
            // awaits it before its sheets are drawn)
            return Promise.all(waits);
        });
    }

    // FIBER RUN SHEETS (owner, 2026-12-21: these are the binder's run and
    // barrel pages): the Fiber Plan drawing of the whole show on one sheet,
    // then every run through a barrel end to end on a sheet of its own
    // (owner, 2026-12-20: "draw each run end to end like this"): output,
    // first fiber, barrel at its location, next fiber, breakout box. Where
    // the show has a barrel, after the cable drawings and before the strand
    // maps, on the Fiber checkbox. Drawn from the arrangement saved with the
    // show (project.fiberPlan.layout) and nothing of one browser's own view,
    // so every computer prints the same sheets; Simple prints them the same.
    _bFiberRunSheet(book) {
        if (typeof this.binderUsesFiber === 'function' && !this.binderUsesFiber()) return;
        this._fpAdoptLocalLayout();
        this._fpPrinting(null, () => {
            if (!this.fiberPlanBarrels().length) return;
            const model = this._fpModel();
            if (!model.procs.length || !model.boxes.length) return;
            this._bFiberRunPage(book, model, null, {
                title: _t('Fiber run sheet'),
                note: [_t('Each fiber in its strand color, through its cable.'), this._fpGrayWords(model),
                    _t('Dashed at a box: its fan-out, with the length. A barrel joins two fibers strand to strand at its location.')].filter(Boolean).join(' '),
                page: 'run-sheet',
            });
            for (const run of this._fpBarrelRuns(model)) {
                const sub = this._fpPrinting(run.sel, () => this._fpRunModel(model, run));
                // (a run whose output was taken off it has no processor)
                if (!sub.boxes.length) continue;
                this._bFiberRunPage(book, sub, run.sel, {
                    title: `${_t('Fiber run')} · ${run.name}`, page: 'barrel-run', unitTitle: run.unitTitle,
                    note: sub.procs.length ? _t('This run end to end: output, first fiber, barrel at its location, next fiber, breakout box. Each leg in its strand color.')
                        : _t('No output is on this run: first fiber, barrel at its location, next fiber, breakout box. Each leg in its strand color.'),
                });
            }
        });
    }

    // Draw for paper: `fn` with every reader of the tab's own view (ports
    // opened with their arrow, a unit dragged right now) set aside, the
    // run `sel` picked where given (fiberPlanBarrels, fiberPlanEnds), and
    // the tab's columns (COL) as they were after; `t` the sheet's type
    // step (_fpU) where given.
    _fpPrinting(sel, fn, t = null) {
        const keep = { ...COL };
        const was = [this._fpPrint, this._fpRunSel, this._fpPaperT];
        this._fpPrint = true;
        if (sel !== undefined && sel !== null) this._fpRunSel = sel;
        if (t) this._fpPaperT = t;
        try { return fn(); } finally {
            [this._fpPrint, this._fpRunSel, this._fpPaperT] = was;
            Object.assign(COL, keep);
        }
    }

    // The whole plan as one picture, in print ink on white, no wider than
    // `width` (an assistant's get_picture), or null where nothing stands on
    // it. Its gear drawings are fetched first (_fpPreloadSprites).
    fiberPlanPicture(width) {
        return this._fpPrinting(null, () => {
            const model = this._fpModel();
            if (!model.procs.length && !model.boxes.length) return null;
            const L = this._fpLayout(model);
            const E = this._fpExtent(L);
            const M = 20;
            const s = Math.min(3, width / (E.w + 2 * M), 2 * width / (E.h + 2 * M));
            const canvas = document.createElement('canvas');
            canvas.width = Math.ceil((E.w + 2 * M) * s);
            canvas.height = Math.ceil((E.h + 2 * M) * s);
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.scale(s, s);
            ctx.translate(M - E.x, M - E.y);
            this._fpPaint({ ctx }, model, L, s);
            return canvas;
        });
    }

    // The fibers a barrel ties together make one run: { sel: {bars, ends,
    // cables} } and a name from its processors and boxes.
    _fpBarrelRuns(model) {
        const bars = this._fpAllBarrels();
        const parent = new Map();
        const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
        const add = (x) => { if (!parent.has(x)) parent.set(x, x); };
        for (const b of bars) { add(b.from); if (b.to) { add(b.to); parent.set(find(b.from), find(b.to)); } }
        const groups = new Map();
        for (const id of parent.keys()) {
            const r = find(id);
            if (!groups.has(r)) groups.set(r, new Set());
            groups.get(r).add(id);
        }
        const out = [];
        for (const cables of groups.values()) {
            const sel = { cables, bars: new Set(bars.filter(b => cables.has(b.from)).map(b => b.id)),
                          ends: new Set(this.fiberPlanEnds().filter(e => cables.has(e.cable)).map(e => e.out)) };
            const run = { sel, cables };
            const sub = this._fpRunModel(model, run);
            // "HL CHAT, HL DELAY to XD A, XD B": each name once, two at most
            // and how many more
            const once = (list) => {
                const u = [...new Set(list.filter(Boolean))];
                return u.length > 2 ? _t('{names} and {n} more', { names: u.slice(0, 2).join(', '), n: u.length - 2 }) : u.join(', ');
            };
            const name = () => {
                const from = once(sub.procs.filter(p => !p.backup).map(p => p.name)), to = once(sub.boxes.map(b => b.title));
                return from && to ? _t('{from} to {to}', { from, to }) : from || to;
            };
            run.name = name();
            // (the page's title in English, which the binder knows it by:
            // app-binder.js _bUnitOf)
            run.unitTitle = lrdI18n.within('en', () => `Fiber run · ${name()}`);
            out.push(run);
        }
        return out;
    }

    // The model cut to one run: the boxes its fibers land on, the
    // processors that feed them or hold an output on them, their screens.
    _fpRunModel(model, run) {
        const cables = run.cables;
        const boxes = model.boxes.filter(b => b.inputs.some(i => i.cable && cables.has(i.cable.id)));
        const boxIds = new Set(boxes.map(b => b.id));
        const ends = this.fiberPlanEnds().filter(e => cables.has(e.cable)).map(e => e.out);
        // (an output lifted off its run, or let go on another fiber, is not
        // on this one: its processor is not drawn on the sheet or named)
        const onIt = (i) => i && i.cable && cables.has(i.cable.id) && this._fpOutputOn(i) && !this._fpOutApart(i);
        const procs = model.procs.filter(p => p.outputs.some(o => ends.includes(o.id) || onIt(o.input)));
        // an output that feeds a box outside this run is another run's
        for (let i = 0; i < procs.length; i++) {
            procs[i] = { ...procs[i], outputs: procs[i].outputs.filter(o => !o.boxId || boxIds.has(o.boxId)) };
        }
        const screens = model.screens.map(s => ({ ...s, boxes: s.boxes.filter(id => boxIds.has(id)), parts: s.parts.filter(id => boxIds.has(id)) }))
            .filter(s => s.boxes.length);
        const byBox = new Map(boxes.map(b => [b.id, b]));
        return { procs, boxes, byBox, screens, cables: model.cables.filter(c => cables.has(c.id)) };
    }

    // The drawing's own extent: where it actually reaches, with a margin, so
    // a sheet fills with the drawing and not with the layout's slack.
    _fpExtent(L) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        const take = (x, y, w = 0, h = 0) => {
            if (!Number.isFinite(x) || !Number.isFinite(y)) return;
            x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h);
        };
        for (const z of L.zones) take(z.x, z.y, z.w, z.h);
        for (const z of L.mids) if (!z.empty) take(z.x, z.y, z.w, z.h);
        // (a screen's name runs on past its box; a box's name past its
        // picture, a heading past its boxes: measured, as the sheet sets them)
        const u = this._fpU();
        for (const s of L.screens) {
            const lines = s.lines || [s.s.layer.name];
            const over = 22 * u + (lines.length - 1) * 15 * u;
            take(s.x, s.y - over, Math.max(s.w, ...lines.map(l => this._fpTextW(l, 10, 800) + 4)), s.h + over);
        }
        for (const d of L.dots.values()) take(d.x - 14, d.y - 14, 28, 28);
        for (const c of L.cables) take(c.x, c.y, c.w, c.h);
        for (const b of L.boxes) {
            if (b.header) take(b.x, b.y - 4, this._fpTextW(String(b.header).toUpperCase(), 11, 800), 18);
            else take(b.x, b.y - 20, Math.max(b.spr.w, this._fpTextW(b.b.title, 12, 700)), b.h + 20);
        }
        if (!Number.isFinite(x0)) return { x: 0, y: 0, w: L.width, h: L.height };
        const M = 24;
        return { x: x0 - M, y: y0 - M, w: x1 - x0 + M * 2, h: y1 - y0 + M * 2 };
    }

    // One run sheet: `model` drawn to fill the sheet (its own extent,
    // _fpExtent), title over it, note under it; `sel` the run it is.
    _bFiberRunPage(book, model, sel, { title, note, page, unitTitle }) {
        const da = book.geo.da;
        // the title over it, and under it the view bubble the binder's other
        // fiber pages close with: its number, its name and the note
        const HEAD = 70, FOOT = BINDER_STYLE.BUBBLE_H + 24;
        const room = { x: da.x, y: da.y + HEAD, w: da.w, h: da.h - HEAD - FOOT };
        // a QR code in the corner of a sheet with no title block
        const code = this._bfCodeFoot(book);
        // The drawing as large as the room under the title holds it (the
        // binder's "Bigger drawings": leftover space goes to the drawing),
        // its words at least the size of the smallest on the binder's other
        // Fiber pages (RUN_TYPE: 0.1 in on a letter sheet, in step with a
        // taller sheet's room up to the pull list's type). The type step
        // (_fpU) widens the columns round the words and not the pictures
        // or the wires' runs, so a larger step prints them larger, if less
        // than in step: each try asks for the step that would reach it at
        // the last one's scale, or further where the last two tries show the
        // type grows slower than that (the line through them), and so climbs
        // to it from under it, up to the most there is (RUN_TYPE.steps).
        const want = Math.min(RUN_TYPE.max, RUN_TYPE.min * Math.max(1, room.h / RUN_TYPE.letterRoom));
        const fitted = () => {
            let fit = null, last = null;
            for (let k = 0, t = 1; k < 12; k++) {
                const L = this._fpPrinting(sel, () => this._fpLayout(model), t);
                const E = this._fpPrinting(sel, () => this._fpExtent(L), t);
                const s = Math.min(room.w / E.w, room.h / E.h);
                fit = { t, L, E, s, type: PAPER.type * t * s };
                if (fit.type >= want || t >= RUN_TYPE.steps) break;
                let next = t * want / fit.type;
                if (last && fit.type > last.type) next = Math.max(next, t + (want - fit.type) * (t - last.t) / (fit.type - last.type));
                last = fit;
                t = Math.min(RUN_TYPE.steps, Math.ceil(next * 20) / 20 + 0.05);
            }
            return fit;
        };
        let fit = fitted();
        // (a drawing that reaches the code's corner stands over it instead)
        if (code.h && room.x + (room.w + fit.E.w * fit.s) / 2 > da.x + da.w - code.w
                && room.y + (room.h + fit.E.h * fit.s) / 2 > da.y + da.h - code.h) {
            room.h = Math.min(room.h, da.h - HEAD - code.h);
            fit = fitted();
        }
        const { t, L, E, s } = fit;
        const names = model.procs.filter(p => !p.backup).map(p => p.name);
        const view = ++book.views;
        this._bPage(book, {
            kind: 'fiber', title, sheetTitle: title, unitTitle, subject: _t('Fiber'), layout: 'fiber',
            cols: 1, names, view, fiber: { page, cables: model.cables.length, barrels: this._fpPrinting(sel, () => this._fpAllBarrels().length) },
        }, () => {
            const ctx = book.ctx;
            this._bText(book, title, da.x, da.y + 38, { size: 38, weight: 700, upper: true, maxWidth: da.w, shrink: true });
            ctx.fillStyle = '#111111';
            ctx.fillRect(da.x, da.y + 50, da.w, 4);
            ctx.save();
            ctx.translate(room.x + (room.w - E.w * s) / 2 - E.x * s, room.y + (room.h - E.h * s) / 2 - E.y * s);
            ctx.scale(s, s);
            this._fpPrinting(sel, () => this._fpPaint(book, model, L, s), t);
            ctx.restore();
            // (what the sheet drew, for the checks: its scale, its type
            // step, its smallest word and the size it was after, its room)
            if (book.log && book.page && book.page.painting) book.log.fiber = { page, scale: s, step: t, type: fit.type, want, room };
            this._bViewBubble(book, view, title, da.x + 20, da.y + da.h - BINDER_STYLE.BUBBLE_H - 8, note, da.w - 20 - code.w);
        });
    }

    // The drawing, in print ink, through the binder's context: straight
    // strokes, rectangles, text and bitmaps only (all its recorder keeps).
    // No wire ever runs through lettering (owner, 2026-12-21): the drawing
    // is laid out so a wire ends at the word that names it (a strand's
    // name by its barrel) and every other word stands clear of the wires.
    // Only as a last resort, where a word still lands on one, the wire
    // breaks under it and goes on past it: the words are set first (a
    // pass on a scratch canvas that only measures them), then the wires.
    // `s` the scale the sheet draws at (page units a drawing unit).
    _fpPaint(book, model, L, s = 1) {
        const words = [];
        const scratch = document.createElement('canvas').getContext('2d');
        const was = this._fpPaperS;
        this._fpPaperS = s;
        try {
            this._fpPaintPass(book, scratch, model, L, words, true);
            this._fpPaintPass(book, book.ctx, model, L, words, false);
        } finally { this._fpPaperS = was; }
    }

    // A drawn barrel's rows on paper, each with its strands' names where
    // the sheet sets them (measured in `ctx` with `font`, the pass's own):
    // [{ f, ds, up, down, y, base, left: { text, x, edge }, right }], `f`
    // the home run's strand, `ds` the next fiber's, `y` the row's middle
    // and `base` its names' baseline, `edge` a name's outer side (where
    // its wire ends), `right` null for an open barrel.
    _fpBarrelRows(k, ctx, font) {
        const up = this.getFiberCable(k.bar.from), down = this.getFiberCable(k.bar.to);
        const size = this._fpType(8);
        font(size, 700);
        const wide = (s) => ctx.measureText(String(s)).width;
        const lands = this._fpBarrelLands(k.bar);
        return this._fpBarrelMap(k.bar).map((f, i) => {
            const y = this._fpBarrelRowY(k, i + 1);
            const ds = lands[i];
            const lt = this._fpStrandShort(f, up);
            const lx = k.node.x - 4, rx = k.node.x + k.node.w + 4;
            const rt = down ? this._fpStrandShort(ds, down) : null;
            // (the baseline set so the name's middle is level with its wire)
            return { f, ds, up, down, y, base: y + size * 0.34,
                     left: { text: lt, x: lx, edge: lx - wide(lt) },
                     right: down ? { text: rt, x: rx, edge: rx + wide(rt) } : null };
        });
    }

    // The pieces of a polyline clear of every box (`clear`, [{x, y, w, h}]):
    // [[[x, y], ...], ...].
    _fpClearRuns(points, clear) {
        const runs = [];
        let run = [];
        const flush = () => { if (run.length > 1) runs.push(run); run = []; };
        for (let k = 0; k + 1 < points.length; k++) {
            const [x0, y0] = points[k], [x1, y1] = points[k + 1];
            const dx = x1 - x0, dy = y1 - y0;
            // the stretches of this segment inside a box (Liang-Barsky)
            const cuts = [];
            for (const b of clear) {
                let t0 = 0, t1 = 1, ok = true;
                const P = [-dx, dx, -dy, dy], Q = [x0 - b.x, b.x + b.w - x0, y0 - b.y, b.y + b.h - y0];
                for (let e = 0; e < 4 && ok; e++) {
                    if (P[e] === 0) { if (Q[e] < 0) ok = false; continue; }
                    const r = Q[e] / P[e];
                    if (P[e] < 0) { if (r > t1) ok = false; else t0 = Math.max(t0, r); } else if (r < t0) ok = false; else t1 = Math.min(t1, r);
                }
                if (ok && t0 < t1) cuts.push([t0, t1]);
            }
            cuts.sort((a, b) => a[0] - b[0]);
            const at = (t) => [x0 + dx * t, y0 + dy * t];
            let t = 0;
            if (!run.length) run.push(at(0));
            for (const [a, b] of cuts) {
                if (b <= t) continue;
                if (a > t) run.push(at(a));
                flush();
                t = Math.max(t, b);
                if (t < 1) run.push(at(t));
            }
            if (t < 1) run.push(at(1)); else flush();
        }
        flush();
        return runs;
    }

    _fpPaintPass(book, ctx, model, L, words, measuring) {
        const INK = '#111111', DIM = '#777777';
        // (the type step: every word's offset from what it labels grows
        // with its size, _fpU)
        const u = this._fpU();
        const font = (size, weight = 400) => { ctx.font = typeof this._bFont === 'function' ? this._bFont(size, weight) : `${weight} ${size}px sans-serif`; };
        // A wire on paper: its colored core and the ink casing round it, in
        // drawing units, never thinner on the page than WIRE says (`ps` the
        // sheet's scale), and the room it keeps from every word (`clear`).
        const ps = this._fpPaperS || 1;
        const core = Math.max(2.4, WIRE.core / ps), casing = core + 2 * Math.max(0.8, WIRE.edge / ps);
        const clear = casing / 2 + 1;
        // (`max`: the room it has; a longer one is set smaller to fit)
        const text = (str, x, y, size, weight, color = INK, align = 'left', max = 0) => {
            size = this._fpType(size);
            font(size, weight);
            if (max > 0) {
                const w0 = ctx.measureText(String(str)).width;
                if (w0 > max) { size = Math.max(5, size * max / w0); font(size, weight); }
            }
            ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
            if (measuring) {
                // (its width as this very font sets it, the same in the
                // scratch pass and on the sheet, and a wire's room round it)
                const w = ctx.measureText(String(str)).width;
                const x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
                words.push({ x: x0 - clear, y: y - size * 0.85 - clear, w: w + clear * 2, h: size * 1.05 + clear * 2 });
                return;
            }
            ctx.fillText(String(str), x, y);
        };
        // a stroke along `points`, broken where it would cross a word
        const stroke = (points, color, width, dash = []) => {
            if (measuring) return;
            ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
            for (const run of this._fpClearRuns(points, words)) {
                ctx.beginPath();
                run.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
                ctx.stroke();
            }
            ctx.setLineDash([]);
        };
        const curve = (x1, y1, x2, y2, color, width, dash = []) => {
            const dx = (x2 - x1) * 0.5;
            const pts = [];
            for (let i = 0; i <= 18; i++) {
                const u = i / 18, v = 1 - u;
                pts.push([v * v * v * x1 + 3 * v * v * u * (x1 + dx) + 3 * v * u * u * (x2 - dx) + u * u * u * x2,
                          v * v * v * y1 + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y2]);
            }
            stroke(pts, color, width, dash);
        };
        const box = (x, y, w, h, lw = 2, dash = []) => {
            ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.setLineDash(dash);
            ctx.strokeRect(x, y, w, h); ctx.setLineDash([]);
        };
        const sprite = (deviceId, x, y, spr, label) => {
            const m = (this._fpState().manifest || {})[deviceId];
            const c = m && this._fpState().spriteCanvas ? this._fpState().spriteCanvas.get(m.sprite) : null;
            if (c) ctx.drawImage(c, x, y, spr.w, spr.h);
            else {
                // (a drawing not loaded yet: its outline, the model's name in
                // it where it fits - the name over it says it anyway)
                box(x, y, spr.w, spr.h, 1.5);
                if (spr.h >= this._fpType(10) * 1.3 + 4) text(label, x + spr.w / 2, y + spr.h / 2 + 4 * u, 10, 600, DIM, 'center', spr.w - 6);
            }
        };
        // zones, the processors' and the locations between
        for (const z of L.zones) {
            box(z.x, z.y, z.w, z.h, 1.5, [8, 6]);
            text(String(z.name).toUpperCase(), z.x + 10, z.y + 19 * u, 13, 800);
        }
        for (const z of L.mids) {
            if (z.empty) continue;
            ctx.strokeStyle = '#b07d00'; ctx.lineWidth = 1.5; ctx.setLineDash([8, 6]);
            ctx.strokeRect(z.x, z.y, z.w, z.h); ctx.setLineDash([]);
            text(String(z.name).toUpperCase(), z.nameX != null ? z.nameX : z.x + 10, z.y + 19 * u, 12, 800, '#8a6200');
        }
        // links first, under everything: a wire for every strand (owner,
        // 2026-12-21), each leg in its own strand's color, cased in ink so a
        // white strand reads on white paper
        const wire = (pts, color, dash = []) => { stroke(pts, INK, casing, dash); stroke(pts, color, core, dash); };
        const bend = (x1, y1, x2, y2) => {
            const dx = (x2 - x1) * 0.5;
            const pts = [];
            for (let i = 0; i <= 18; i++) {
                const t = i / 18, v = 1 - t;
                pts.push([v * v * v * x1 + 3 * v * v * t * (x1 + dx) + 3 * v * t * t * (x2 - dx) + t * t * t * x2,
                          v * v * v * y1 + 3 * v * v * t * y1 + 3 * v * t * t * y2 + t * t * t * y2]);
            }
            return pts;
        };
        const color = (n, cable) => (n ? this._fpStrandColor(n, cable) : '#888888');
        const slot = (bub, n) => this._fpSlotY(bub, n);
        // (the strands of one link part a little at its dots, TX over RX)
        const part = (j, n) => (n > 1 ? (j === 0 ? -2 : 2) : 0);
        const bubbleOf = new Map(L.cables.map(c => [c.cable.id, c]));
        const fed = new Set();
        // an MTP's breakouts, as on the tab: a block where its patch cables
        // start, one for the ports of one end in one column
        const legIdx = this.fiberLegIndex();
        const mtpSpots = new Map();
        const mtpSpot = (cable, end, at, x, y) => {
            const k = `${cable.id}|${end}|${at || ''}|${Math.round(x)}`;
            if (!mtpSpots.has(k)) mtpSpots.set(k, { x, ys: [] });
            mtpSpots.get(k).ys.push(y);
        };
        for (const b of model.boxes) {
            for (const inp of b.inputs) {
                const z = L.dots.get(`${b.id}:${inp.key}`);
                const a = inp.from && !this._fpOutApart(inp) && this._fpOutputOn(inp) ? L.dots.get(inp.from.out.id) : null;
                if (!z) continue;
                if (inp.copper) {
                    // (a Cat cable: its gray wire, its name and length over
                    // it at the box)
                    if (a) wire(bend(a.x, a.y, z.x, z.y), PLAIN_COLOR);
                    if (a) text(this._fpCatTagWords(inp.copper), z.x - 10, z.y - 6 * u - 2, 10, 700, INK, 'right');
                    continue;
                }
                if (!inp.cable) { if (a) curve(a.x, a.y, z.x, z.y, '#bbbbbb', 1.5, [3, 5]); continue; }
                const bub = bubbleOf.get(inp.cable.id);
                if (!bub) continue;
                if (a) fed.add(inp.from.out.id);
                const ext = this.fiberLinkExtension(inp);
                const endX = ext ? z.x - (L.stub || 34) : z.x;
                const procPatch = a ? this.fiberLinkProcessorPatch(inp, legIdx) : null;
                const ax = procPatch ? a.x + 34 : (a ? a.x : 0);
                const pair = ((inp.link && inp.link.strands) || []).map(Number).filter(n => n > 0).slice(0, 2);
                if (!pair.length) pair.push(1);
                pair.forEach((s, j) => {
                    const o = part(j, pair.length);
                    // the output onto the first fiber of the run (a run
                    // through barrels starts on its home run: the legs
                    // through each barrel are the barrel's own, below)
                    const hops = this._fpHops(L, inp.cable.id, s);
                    const first = hops.length ? { bub: hops[0].k.up, s: hops[0].up } : { bub, s };
                    const fc = color(first.s, first.bub.cable);
                    if (a) wire(bend(ax, a.y + o, first.bub.x, slot(first.bub, first.s)), fc);
                    if (procPatch) wire([[a.x, a.y + o], [ax, a.y + o]], fc, [4, 3]);
                    // the last fiber onto the box, its fan-out dashed; where
                    // fan-outs' lengths stand by the inputs, every wire bends
                    // in short of them and runs level into its own input, so
                    // one to a box higher up never crosses another's length
                    const c = color(s, inp.cable);
                    const inX = Math.min(endX, z.x - (L.inX || 0));
                    wire([...bend(bub.x + bub.w, slot(bub, s), inX, z.y + o), ...(inX < endX ? [[endX, z.y + o]] : [])], c);
                    if (ext) wire([[endX, z.y + o], [z.x, z.y + o]], c, [4, 3]);
                });
                if (ext) {
                    const ft = this.parseCableLength(ext.ft);
                    if (Number.isFinite(ft) && ft > 0) text(this.pullLengthText(ft), (endX + z.x) / 2, z.y - 6 * u - 2, 10, 700, INK, 'center');
                    if (ext.mtp) mtpSpot(inp.cable, 'box', b.beachId, endX, z.y);
                }
                if (procPatch) {
                    const ft = this.parseCableLength(procPatch.ft);
                    if (Number.isFinite(ft) && ft > 0) text(this.pullLengthText(ft), (a.x + ax) / 2, a.y - 6 * u - 2, 10, 700, INK, 'center');
                    mtpSpot(procPatch.cable, 'processor', a.proc && a.proc.beachId, ax, a.y);
                }
            }
        }
        if (!measuring) {
            for (const { x, ys } of mtpSpots.values()) {
                const top = Math.min(...ys) - 6 * u, h = Math.max(...ys) - Math.min(...ys) + 12 * u;
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(x - 4 * u, top, 8 * u, h);
                box(x - 4 * u, top, 8 * u, h, 1.5);
            }
        }
        // an output on one end of a fiber with nothing past it yet: its
        // strands run to that end of the fiber and stop, as on the tab
        for (const e of this.fiberPlanEnds()) {
            const a = L.dots.get(e.out), bub = bubbleOf.get(e.cable);
            if (!a || !bub || fed.has(e.out)) continue;
            const pair = (e.strands || []).map(Number).filter(n => n > 0).slice(0, 2);
            pair.forEach((s, j) => wire(bend(a.x, a.y + part(j, pair.length), bub.x, slot(bub, s)), color(s, bub.cable)));
        }
        // Through each barrel, every strand on its own wire, whether or not
        // a box is on it yet: from its home run to its strand's name, and
        // from the name on the far side on to the next fiber. A wire ends
        // at its name's open side, never through it: the names of a column
        // stand in line by the barrels, and each wire bends in clear of the
        // column and runs level into its own name.
        const cols = new Map();
        const rows = L.barrels.map(k => {
            const list = this._fpBarrelRows(k, ctx, font);
            const key = Math.round(k.node.x);
            const col = cols.get(key) || { l: Infinity, r: -Infinity };
            for (const r of list) { col.l = Math.min(col.l, r.left.edge); if (r.right) col.r = Math.max(col.r, r.right.edge); }
            cols.set(key, col);
            return { k, list, col };
        });
        const gap = Math.max(2 + 2 * u, clear + 0.5);
        for (const { k, list, col } of rows) {
            for (const r of list) {
                const lx = r.left.edge - gap, cl = col.l - gap;
                wire([...bend(k.up.x + k.up.w, slot(k.up, r.f), cl, r.y), ...(lx > cl + 0.5 ? [[lx, r.y]] : [])], color(r.f, r.up));
                if (!r.right || !k.down) continue;
                const rx = r.right.edge + gap, cr = col.r + gap;
                wire([...(rx < cr - 0.5 ? [[rx, r.y]] : []), ...bend(cr, r.y, k.down.x, slot(k.down, r.ds))], color(r.ds, r.down));
            }
        }
        // the data from each box to its screen part
        for (const t of L.screens) {
            const n = Math.max(1, t.s.parts.length);
            for (const id of t.s.boxes) {
                const blk = L.boxes.find(k => k.b && k.b.id === id);
                if (!blk) continue;
                const part = blk.b.far && t.s.parts.includes(blk.b.far) ? blk.b.far : id;
                const i = Math.max(0, t.s.parts.indexOf(part));
                const px = t.x + (t.w / n) * (i + 0.5);
                const ty = i === 0 || n === 1 ? t.y + t.h / 2 : (blk.mid.y < t.y ? t.y : t.y + t.h);
                curve(blk.mid.x, blk.mid.y, i === 0 || n === 1 ? t.x : px, ty, DIM, 2, blk.b.far ? [6, 4] : []);
            }
        }
        // processors and their outputs
        for (const blk of L.procs) {
            // (its model under its name where the two would not fit on one line)
            if (blk.two) {
                text(blk.p.name, blk.x, blk.y - 4 - 16 * u, 14, 800);
                text(blk.p.model, blk.x, blk.y - 4 * u, 12, 400, DIM);
            } else {
                text(blk.p.name, blk.x, blk.y - 4 * u, 14, 800);
                font(this._fpType(14), 800);
                const w = ctx.measureText(blk.p.name).width;
                text(`· ${blk.p.model}`, blk.x + w + 6 * u, blk.y - 4 * u, 12, 400, DIM);
            }
            sprite(blk.p.deviceId, blk.x, blk.y, blk.spr, blk.p.model);
            for (const o of blk.p.outputs) {
                const d = L.dots.get(o.id);
                if (!d) continue;
                text(o.short || o.title, d.x - 10, d.y + 3.5 * u, 9, 700, DIM, 'right');
            }
        }
        // boxes and their group headings
        for (const blk of L.boxes) {
            // (a long list of screens set smaller, never past the screens)
            if (blk.header) {
                (blk.lines || [blk.header]).forEach((line, i) => text(String(line).toUpperCase(), blk.x, blk.y + 10 * u + i * 15 * u, 11, 800, INK, 'left', Math.max(60, L.cols.screenX - 16 - blk.x)));
                continue;
            }
            text(blk.b.title, blk.x, blk.y - 4 * u, 12, 700);
            sprite(blk.b.deviceId, blk.x, blk.y, blk.spr, blk.b.title);
            for (const inp of blk.b.inputs) {
                const d = L.dots.get(`${blk.b.id}:${inp.key}`);
                if (!d) continue;
                text(inp.title, d.x + 9 * u, d.y + 3.5 * u, 9, 700, DIM);
            }
        }
        // dots
        for (const [, d] of L.dots) {
            ctx.fillStyle = INK;
            ctx.fillRect(d.x - 4, d.y - 4, 8, 8);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(d.x - 2, d.y - 2, 4, 4);
        }
        // cable bubbles and barrels
        const bubble = (c, x, y, w, h) => {
            ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, w, h);
            box(x, y, w, h, 2.5);
            const ft = this.parseCableLength(c.ft);
            const bare = !(Number.isFinite(ft) && ft > 0), len = bare ? _t('no length') : this.pullLengthText(ft);
            text(c.name || '', x + w / 2, y + h / 2 - 6 * u, 12, 800, INK, 'center');
            text(this.fiberCableShortKind(c), x + w / 2, y + h / 2 + 7 * u, 10, 600, INK, 'center');
            text(len, x + w / 2, y + h / 2 + 19 * u, 10, 600, bare ? '#c0392b' : INK, 'center');
        };
        for (const c of L.cables) bubble(c.cable, c.x, c.y, c.w, c.h);
        for (const k of L.barrels) {
            // each barrel it takes, over the rows it joins (_fpBarrelUnits)
            // (one another record here counts is the same barrel, dashed)
            for (const b of this._fpBarrelUnits(k)) {
                const h = b.y1 - b.y0 + 12 * u, inset = b.shared ? 2 : 6;
                ctx.fillStyle = '#ffffff'; ctx.fillRect(k.node.x + inset, b.y0 - 6 * u, k.node.w - inset * 2, h);
                box(k.node.x + inset, b.y0 - 6 * u, k.node.w - inset * 2, h, 1.5, b.shared ? [3, 2] : []);
                text(b.word, k.node.x + k.node.w / 2, (b.y0 + b.y1) / 2 + 3 * u, 7, 800, b.shared ? DIM : INK, 'center', k.node.w - inset * 2 - 6);
            }
            if (k.bar.name) text(String(k.bar.name), k.node.x + k.node.w / 2, k.node.y - k.node.h / 2 - 5 * u, 10, 800, INK, 'center');
            // each strand's name on both sides, where its wire ends
            for (const r of this._fpBarrelRows(k, ctx, font)) {
                text(r.left.text, r.left.x, r.base, 8, 700, INK, 'right');
                if (r.right) text(r.right.text, r.right.x, r.base, 8, 700, INK, 'left');
            }
        }
        // screens
        for (const t of L.screens) {
            const lines = t.lines || [t.s.layer.name];
            lines.forEach((line, i) => text(line, t.x, t.y - 5 * u - (lines.length - 1 - i) * 15 * u, 10, 800));
            box(t.x, t.y, t.w, t.h, 2);
            const n = Math.max(1, t.s.parts.length);
            t.s.parts.forEach((id, i) => {
                const blk = L.boxes.find(k => k.b && k.b.id === id);
                if (i) stroke([[t.x + (t.w / n) * i, t.y], [t.x + (t.w / n) * i, t.y + t.h]], DIM, 1, [3, 3]);
                if (blk) text(this._fpShortBox(blk.b), t.x + (t.w / n) * (i + 0.5), t.y + t.h / 2 + 4 * u, 10, 800, INK, 'center');
            });
        }
    }
}

for (const k of Object.getOwnPropertyNames(_FiberPlan.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_FiberPlan.prototype, k));
    }
}
