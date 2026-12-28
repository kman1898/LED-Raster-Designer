// app-box-power: POWERING A BREAKOUT BOX (owner rulings, 2026-11-18) - a
// CVT or XD box fed from the walls' power circuits, and the XD / XD-T
// daisy chained box to box through their TRUE1 thru.
//
// THE RULINGS, in the owner's terms:
//   * A box is powered from one of, picked per box: (a) the START of a
//     circuit - the circuit goes to the box first, then on to its panels;
//     (b) the END of a circuit - the last panel's power out jumps to the
//     box; (c) an OPEN circuit on a distro - the box gets that circuit or
//     output by itself; (d) a spare leg on a fan-out (2fer / 3fer): the box
//     rides a shared circuit's splitter.
//   * "a right click and add on power page": right-click a circuit's first
//     or last cabinet (the circuit's tag sits on its first), a free circuit
//     or output chip in the Power tray, or a shared circuit, and pick a box.
//     Removing it is a right-click too. Every gesture is one undo step and
//     reaches the other pages like any other power edit. A locked screen
//     refuses any change with the locked-screen dialog.
//   * DAISY CHAIN: only boxes with a power thru, the original XD and the
//     XD-T (TRUE1 in and thru). A powered one chains to another. Each link
//     is a TRUE1 jumper with a length. The thru is for daisy chaining boxes
//     ONLY, never panels (owner, 2026-11-20, on Brompton's XD data sheet of
//     Mar 2026 and its processor manual V3.5 Rev F of Sep 2026): a chain
//     past the 5 units both are rated for is WARNED in gold, never refused;
//     an XD anywhere in a chain is warned too past its own thru's 2 A, the
//     draw of the boxes after it. The XD-T publishes no amp figure, so none
//     is used (catalog `thruUnits` / `thruAmps`).
//   * WATTS: each box adds its published figure to the circuit it rides
//     (catalog `power`, processor_catalog.box_power_watts is the server's
//     twin): its circuit's amps, the distro legs, the neutral at the
//     circuit's LED supply harmonics and every total. A box with no figure
//     adds nothing and is named where a figure is missing.
//   * CABLE follows the box's inlet (the catalog's `cables`), its typed
//     length written from the show's cable stock like a circuit cable, and
//     it goes on the pull sheet. A chain link is a TRUE1 jumper.
//   * A box removed, or moved to another card, takes its feed with it (the
//     record names the card it was powered on). Copies never carry feeds.
//
// THE WIRING AT A CIRCUIT'S START (owner rulings, 2026-11-19, 2026-11-20):
//   * EVERY box at the start of a circuit, an XD or XD-T included, gets a
//     2fer at the head of the circuit, of the panels' own connector (TRUE1
//     on a TRUE1 wall): one leg to the box, one to the panels. No box sits
//     in line: nothing official runs panels off a thru. An older show that
//     had an XD in line just reads this way. The 2fer is on the pull sheet.
//   * On a circuit already shared by a 2fer (or wider): the box's own 2fer
//     comes first, its other leg into the circuit's 2fer. So a box on a
//     shared circuit is a box at its START, offered on the first panel of
//     any of its runs. (An older file's 'fanout' record reads as 'start'.)
//   * Off a distro: only a direct output, or a spare circuit of a multi
//     that already runs to a screen, is offered.
//   * Any change that renumbers a circuit or takes it away: the box follows
//     its panel (the first for the start, the last for the end) to the
//     circuit that panel now starts (or ends) a run of; a panel that no
//     longer does leaves the box with no power, named in gold until it is
//     powered again. In the change's own undo step (_boxPowerFollowPanels).
//   * A shared circuit has a run per 2fer leg, and each run's last panel has
//     a free power out: a box goes at the END of the run clicked, one box a
//     run (owner, 2026-12-15). Its record's `panel` says which.
//   * A box's own 2fer counts wherever 2fers do: the pull sheet, the
//     binder's Shared circuits table and the screens' 2fer totals
//     (boxPowerExtraTwofers).
//
// THE MODEL. `project.boxPower = { [boxId]: rec }`, persisted on POST
// /api/project like the distros:
//   rec = { cardId, at, cable?, ft?, panel?, lost? }
//   (`panel`: the scoped cabinet key a box at a start or end follows;
//   `lost`: that panel stopped starting or ending a run, no power)
//   at  = { kind: 'start' | 'end' | 'fanout', layerId, circuit }
//       | { kind: 'distro', distroId, number, tail }
//       | { kind: 'chain', from: <boxId upstream> }
// A record whose box is gone, whose card changed, whose screen or distro is
// gone, or whose chain is broken, reads as no feed at all (and is dropped
// the next time a box is removed or the store is written).
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

// The cables a box's one feed can take, by id, as every surface says them.
// NovaStar never names the powerCON type, so it is plain "powerCON".
export const BOX_POWER_CABLES = {
    true1: 'TRUE1',
    powercon: 'powerCON',
    'true1-iec': 'TRUE1 → IEC',
    'edison-iec': 'Edison → IEC',
};
// The units a TRUE1 thru chain is rated for where a catalog entry with a
// thru says none (each XD and XD-T says its own `thruUnits`: 5).
export const BOX_CHAIN_MAX_BOXES = 5;

const CIRCUIT_KINDS = ['start', 'end', 'fanout'];

class _BoxPower {

    // ---- the catalog --------------------------------------------------------

    // The catalog `power` block of a box (its deviceId), or null: a box
    // with none is never offered.
    boxPowerSpec(box) {
        const id = box && (box.deviceId || box.id);
        if (!id) return null;
        const devices = (this._processorCatalog && this._processorCatalog.devices) || [];
        const dev = devices.find(d => d.id === (box.deviceId || id));
        // a processor in fiber converter mode: its processor's own figure
        const of = dev && !dev.power && dev.converterOf
            ? devices.find(d => d.id === dev.converterOf) : null;
        const p = dev && (dev.power || (of && of.power));
        return p && typeof p === 'object' ? p : null;
    }

    // What a box of `spec` draws at `volts`, in watts, or null with no
    // figure. The original XD publishes amps only (0.4 A at 100 V, 0.2 A at
    // 240 V): the owner ruled "use whatever the voltage works it out to
    // be" - amps on the straight line between the two points at the
    // circuit's voltage, held to the end figure outside 100-240 V, and
    // watts = volts x amps: 110 V 42.4 W, 120 V 44.6 W, 208 V 51.1 W,
    // 230 V 49.3 W, 240 V 48.0 W.
    boxPowerWattsAt(spec, volts) {
        if (!spec) return null;
        const w = Number(spec.watts);
        if (Number.isFinite(w) && w > 0) return w;
        const pts = Array.isArray(spec.ampsAt) ? spec.ampsAt : null;
        const v = Number(volts);
        if (!pts || pts.length !== 2 || !(v > 0)) return null;
        const [[v1, a1], [v2, a2]] = pts.map(p => [Number(p[0]), Number(p[1])])
            .sort((a, b) => a[0] - b[0]);
        const at = Math.min(Math.max(v, v1), v2);
        return v * (a1 + (a2 - a1) * (at - v1) / (v2 - v1));
    }

    // Whether a box has the TRUE1 thru a daisy chain needs (XD, XD-T).
    boxPowerHasThru(box) {
        const s = this.boxPowerSpec(box);
        return !!(s && s.thru === 'true1');
    }

    // The box as every power surface names it: "XD SR A".
    boxPowerTitle(box) {
        if (!box) return _t('a breakout box');
        return typeof this.pullBoxTitle === 'function'
            ? this.pullBoxTitle(box) : (box.displayTitle || box.name || box.deviceName || _t('a breakout box'));
    }

    // A box's title in the parts a narrow tag breaks it in, its model and
    // the name typed on it, ["XD", "SL B"]; the title alone where it is one
    // word.
    boxPowerTitleParts(box) {
        const title = this.boxPowerTitle(box), name = String((box && box.name) || '').trim();
        const cut = name && title.endsWith(` ${name}`) ? title.length - name.length - 1 : title.indexOf(' ');
        return cut > 0 ? [title.slice(0, cut), title.slice(cut + 1)] : [title];
    }

    // What a chained box's tag says it is fed from, `prev` the box before it
    // in the chain: "from A" where the two names differ in their last word
    // alone ("XD USR A", "XD USR C"), else its whole name.
    boxPowerFromText(prev, box) {
        const a = this.boxPowerTitle(prev).split(' '), b = this.boxPowerTitle(box).split(' ');
        const same = a.length > 1 && a.length === b.length && a.slice(0, -1).every((w, i) => w === b[i]);
        return _t('from {box}', { box: same ? a[a.length - 1] : a.join(' ') });
    }

    // A free circuit of a distro's output as its disc would read it were a
    // screen on it: "VX3-2", the name typed on the multi included; a direct
    // output's circuit by the output's name alone.
    boxPowerCircuitName(d, at) {
        if (!d) return _t('a free circuit');
        const fb = typeof this.faceBox === 'function' ? this.faceBox(d, at.number) : null;
        const direct = !!(fb && fb.kind === 'direct');
        for (const layer of (this.project && this.project.layers) || []) {
            if ((layer.type || 'screen') !== 'screen' || typeof this._powerNaming !== 'function') continue;
            const nm = this._powerNaming(layer);
            if (!nm || !nm.slots || !nm.tpl || !nm.tpl.ok) continue;
            for (const slot of nm.slots.values()) {
                if (!slot || !slot.name || String(slot.number) !== String(at.number)
                        || String((layer.powerSocaDistro || {})[slot.multi]) !== String(d.id)) continue;
                return direct ? `${slot.name}${nm.tpl.suffix}` : `${slot.name}${nm.tpl.sep}${at.tail}${nm.tpl.suffix}`;
            }
        }
        const name = this.distroBoxName(d, at.number);
        return direct ? name : `${name}-${at.tail}`;
    }

    // The screens' ports a box feeds: [{ layerId, port (the screen's own
    // number), back (it feeds the run's far end, a backup) }].
    boxPowerDataPorts(box) {
        const hit = this.boxPowerBoxes().find(b => b.box.id === (box && box.id));
        const occ = this._assignment && this._assignment.occupancy;
        if (!hit || !occ || !occ[hit.card.id]) return [];
        return (hit.box.ports || []).flatMap(p => (occ[hit.card.id][String(p.number)] || [])
            .filter(o => o && o.layerId != null && o.number != null)
            .map(o => ({ layerId: o.layerId, port: Number(o.number), back: o.role === 'return' })));
    }

    // Every real box in the tree, in tray order: [{ box, card, proc }]. A
    // card cabled on links of its own (a QD-S) is not a box here.
    boxPowerBoxes() {
        const all = typeof this._fiberAllBoxes === 'function' ? this._fiberAllBoxes() : [];
        return all.filter(b => b.box !== b.card);
    }

    // The boxes a feed can be given: those whose catalog lists power.
    boxPowerOffered() {
        return this.boxPowerBoxes().filter(b => this.boxPowerSpec(b.box));
    }

    // ---- the store ------------------------------------------------------------

    _boxPowerStore() {
        const s = this.project && this.project.boxPower;
        return s && typeof s === 'object' ? s : {};
    }

    // The store's records that stand, memoized on the store and the tree:
    // Map boxId -> { box, card, proc, rec, at }. Every reader goes through
    // it, so a record left behind by a removed box or a moved card reads as
    // no feed anywhere.
    _boxPowerLive() {
        const store = this._boxPowerStore();
        const keys = Object.keys(store);
        if (!keys.length) return new Map();
        const layers = (this.project && this.project.layers) || [];
        const distros = typeof this.getDistros === 'function' ? this.getDistros() : [];
        // the distros by id: an id a removed distro leaves can come back on
        // a new one, and a record must not ride it
        const sig = JSON.stringify(store) + '|' + layers.map(l => l.id).join(',')
            + '|' + distros.map(d => d.id).join(',');
        const memo = this._boxPowerMemo;
        if (memo && memo.sig === sig && memo.tree === this._processorsResolved
                && memo.layers === layers && memo.catalog === this._processorCatalog) {
            return memo.live;
        }
        const boxes = new Map(this.boxPowerBoxes().map(b => [b.box.id, b]));
        const raw = new Map();
        for (const id of keys) {
            const rec = store[id];
            const hit = boxes.get(id);
            // (a box whose panel stopped starting or ending a run has no
            // power: boxPowerLost names it)
            if (!rec || typeof rec !== 'object' || !hit || !rec.at || rec.lost) continue;
            if (rec.cardId != null && String(rec.cardId) !== String(hit.card.id)) continue;
            if (!this.boxPowerSpec(hit.box)) continue;
            // a box on a shared circuit is a box at its start (2026-11-19)
            const at = rec.at.kind === 'fanout' ? { ...rec.at, kind: 'start' } : rec.at;
            if (CIRCUIT_KINDS.includes(at.kind)) {
                if (!layers.some(l => String(l.id) === String(at.layerId))) continue;
            } else if (at.kind === 'distro') {
                if (!distros.some(d => String(d.id) === String(at.distroId))) continue;
            } else if (at.kind !== 'chain') continue;
            raw.set(id, { ...hit, rec, at });
        }
        // A chain stands while its links lead up to a fed head through
        // boxes with a thru, never round in a loop.
        const live = new Map();
        for (const [id, e] of raw) {
            let cur = e;
            const seen = new Set([id]);
            let ok = true;
            while (cur.at.kind === 'chain') {
                const up = raw.get(cur.at.from);
                if (!up || seen.has(cur.at.from) || !this.boxPowerHasThru(up.box)
                        || !this.boxPowerHasThru(cur.box)) { ok = false; break; }
                seen.add(cur.at.from);
                cur = up;
            }
            if (ok) live.set(id, e);
        }
        this._boxPowerMemo = { sig, tree: this._processorsResolved, layers,
                               catalog: this._processorCatalog, live };
        return live;
    }

    // Whether the spot a head record names is there NOW: a screen's
    // circuit of that number (a renumber the box's panel is followed
    // across moves the record, _boxPowerCarryApply; a repack that takes
    // the number away leaves the box with no feed anywhere until it is
    // powered again), or an output and circuit the distro has.
    _boxPowerSpotStands(at) {
        if (CIRCUIT_KINDS.includes(at.kind)) {
            const layer = ((this.project && this.project.layers) || [])
                .find(l => String(l.id) === String(at.layerId));
            return !!layer && this.screenCircuits(layer).some(c => Number(c.num) === Number(at.circuit));
        }
        if (at.kind === 'distro') {
            const d = (typeof this.getDistros === 'function' ? this.getDistros() : [])
                .find(x => String(x.id) === String(at.distroId));
            if (!d) return false;
            const n = Number(at.number), t = Number(at.tail);
            if (!(n >= 1) || !(t >= 1)) return false;
            if (typeof this.distroFace === 'function' && this.distroFace(d)) {
                const fb = this.faceBox(d, n);
                return !!fb && t <= (Number(fb.size) || 1);
            }
            return t <= 6;
        }
        return true;
    }

    // The records that stand AND whose feed is there now (live, less every
    // head whose circuit or output is gone, and the chains off them).
    // Every reader of a feed reads this; held for the burst it is read in
    // (dropped on the next microtask and by every box-power edit), since a
    // repack moves circuits without touching the store.
    _boxPowerStanding() {
        const live = this._boxPowerLive();
        if (!live.size) return live;
        const memo = this._boxPowerStandMemo;
        if (memo && memo.live === live) return memo.map;
        const ok = new Map();
        const stands = (id, seen = new Set()) => {
            if (ok.has(id)) return ok.get(id);
            const e = live.get(id);
            if (!e || seen.has(id)) return false;
            seen.add(id);
            const yes = e.at.kind === 'chain' ? stands(e.at.from, seen) : this._boxPowerSpotStands(e.at);
            ok.set(id, yes);
            return yes;
        };
        const map = new Map();
        for (const [id, e] of live) if (stands(id)) map.set(id, e);
        this._boxPowerStandMemo = { live, map };
        Promise.resolve().then(() => { this._boxPowerStandMemo = null; });
        return map;
    }

    // One box's standing record, or null.
    boxPowerOf(boxId) {
        return this._boxPowerStanding().get(boxId) || null;
    }

    // The box chained straight after `boxId` in `map` (standing by
    // default), or null (one link out).
    boxPowerChild(boxId, map = null) {
        for (const e of (map || this._boxPowerStanding()).values()) {
            if (e.at.kind === 'chain' && e.at.from === boxId) return e;
        }
        return null;
    }

    // The head a box draws through: its own record, or the first record up
    // its chain that is not a link. Null for an unpowered box.
    boxPowerHead(boxId) {
        const live = this._boxPowerStanding();
        let cur = live.get(boxId);
        while (cur && cur.at.kind === 'chain') cur = live.get(cur.at.from);
        return cur || null;
    }

    // The boxes up the chain from `boxId`, nearest first (itself excluded).
    _boxPowerUpstream(boxId) {
        const live = this._boxPowerStanding();
        const out = [];
        let cur = live.get(boxId);
        while (cur && cur.at.kind === 'chain') {
            cur = live.get(cur.at.from);
            if (cur) out.push(cur);
        }
        return out;
    }

    // A head's whole chain, head first: [entry, ...], read off `map`
    // (standing by default).
    boxPowerChain(headId, map = null) {
        const m = map || this._boxPowerStanding();
        const head = m.get(headId);
        if (!head) return [];
        const out = [head];
        const seen = new Set([headId]);
        let next = this.boxPowerChild(headId, m);
        while (next && !seen.has(next.box.id)) {
            out.push(next);
            seen.add(next.box.id);
            next = this.boxPowerChild(next.box.id, m);
        }
        return out;
    }

    // Every fed head with its chain and where it is fed:
    //   [{ head, chain, at, layer|null, d|null, volts }]
    boxPowerPlacements() {
        const out = [];
        const layers = (this.project && this.project.layers) || [];
        const distros = typeof this.getDistros === 'function' ? this.getDistros() : [];
        for (const e of this._boxPowerStanding().values()) {
            if (e.at.kind === 'chain') continue;
            const at = e.at;
            const layer = CIRCUIT_KINDS.includes(at.kind)
                ? layers.find(l => String(l.id) === String(at.layerId)) || null : null;
            const d = at.kind === 'distro'
                ? distros.find(x => String(x.id) === String(at.distroId)) || null : null;
            out.push({ head: e, chain: this.boxPowerChain(e.box.id), at, layer, d,
                       volts: layer ? this.boxPowerCircuitVolts(layer, at.circuit)
                           : this.boxPowerDistroVolts(d, at.number) });
        }
        return out;
    }

    // The screen a distro-fed box is drawn beside: the first screen its
    // ports feed (the port map's occupants), or null.
    boxPowerHomeLayerId(box) {
        const hit = this.boxPowerBoxes().find(b => b.box.id === (box && box.id));
        const occ = this._assignment && this._assignment.occupancy;
        if (!hit || !occ || !occ[hit.card.id]) return null;
        for (const port of hit.box.ports || []) {
            const here = occ[hit.card.id][String(port.number)] || [];
            const o = here.find(x => x && x.layerId != null);
            if (o) return o.layerId;
        }
        return null;
    }

    // The voltage a screen's circuit runs at: its own source's on a screen
    // fed from several kinds, else the screen's.
    boxPowerCircuitVolts(layer, num) {
        if (!layer) return 0;
        if (typeof this._powerSourceRecords === 'function' && this._powerSourceRecords(layer).length
                && typeof this.circuitPowerSpec === 'function') {
            const spec = this.circuitPowerSpec(layer, num);
            if (spec && Number(spec.volts) > 0) return Number(spec.volts);
        }
        return parseFloat(layer.powerVoltage) || 0;
    }

    // The voltage of a distro output's circuits: the face row's, else the
    // output type's, else the distro's line to neutral.
    boxPowerDistroVolts(d, number) {
        if (!d) return 0;
        const fb = typeof this.faceBox === 'function' ? this.faceBox(d, number) : null;
        if (fb && Number(fb.volts) > 0) return Number(fb.volts);
        const t = typeof this.distroBoxType === 'function' ? this.distroBoxType(d, number) : null;
        const v = t && t.type && Array.isArray(t.type.volts) ? Number(t.type.volts[0]) : 0;
        if (v > 0) return v;
        return typeof this.distroNeutralVolts === 'function' ? (this.distroNeutralVolts(d) || 0) : 0;
    }

    // The watts every box of a chain draws at `volts`, summed; a box with
    // no figure adds nothing.
    _boxPowerChainWatts(chain, volts) {
        return (chain || []).reduce((t, e) => t + (this.boxPowerWattsAt(this.boxPowerSpec(e.box), volts) || 0), 0);
    }

    // What the boxes riding circuit `num` of `layer` add to it at `volts`
    // (start, end or fan-out, their chains with them). 0 where none ride it
    // - the common case, read without building anything.
    boxPowerCircuitWatts(layer, num, volts) {
        if (!layer || !this.project || !this.project.boxPower) return 0;
        const list = this.boxPowerOnCircuit(layer, num);
        if (!list.length) return 0;
        const v = volts != null ? volts : this.boxPowerCircuitVolts(layer, num);
        return list.reduce((t, p) => t + this._boxPowerChainWatts(p.chain, v), 0);
    }

    // The placements riding circuit `num` of `layer`, start first:
    // [{ head, chain, at, layer }]. Read off an index built once per
    // store, so the soca plan can ask it for every circuit. Only a circuit
    // that is there is ever asked about, so a record whose circuit a
    // repack took away adds nothing here either.
    boxPowerOnCircuit(layer, num) {
        if (!layer || !this.project || !this.project.boxPower) return [];
        const live = this._boxPowerLive();
        if (!live.size) return [];
        let idx = this._boxPowerCircuitIdx;
        if (!idx || idx.live !== live) {
            const map = new Map();
            const order = { start: 0, fanout: 1, end: 2 };
            for (const e of live.values()) {
                if (!CIRCUIT_KINDS.includes(e.at.kind)) continue;
                const key = `${e.at.layerId}:${Number(e.at.circuit)}`;
                const arr = map.get(key) || [];
                arr.push({ head: e, chain: this.boxPowerChain(e.box.id, live), at: e.at });
                arr.sort((a, b) => order[a.at.kind] - order[b.at.kind]);
                map.set(key, arr);
            }
            idx = this._boxPowerCircuitIdx = { live, map };
        }
        return (idx.map.get(`${layer.id}:${Number(num)}`) || []).map(p => ({ ...p, layer }));
    }

    // The placements fed straight off a distro output.
    boxPowerOnDistros() {
        if (!this.project || !this.project.boxPower) return [];
        return this.boxPowerPlacements().filter(p => p.d);
    }

    // The box fed straight from circuit `tail` of output `number` on `d`.
    boxPowerAtTail(d, number, tail) {
        return this.boxPowerOnDistros().find(p => String(p.d.id) === String(d.id)
            && Number(p.at.number) === Number(number) && Number(p.at.tail) === Number(tail)) || null;
    }

    // The boxes fed straight off circuits of output `number` of `d`, by
    // circuit: [{ tail, p, watts, amps }]. Each is ONE circuit of that
    // multi in use, however many boxes are chained on it (owner,
    // 2026-12-15: they count in the load of the multi).
    boxPowerOnOutput(d, number) {
        if (!d) return [];
        return this.boxPowerOnDistros()
            .filter(p => String(p.d.id) === String(d.id) && Number(p.at.number) === Number(number))
            .map(p => {
                const watts = this._boxPowerChainWatts(p.chain, p.volts);
                return { tail: Number(p.at.tail), p, watts, amps: p.volts > 0 ? watts / p.volts : 0 };
            })
            .sort((a, b) => a.tail - b.tail);
    }

    // What those boxes add to the amps multi `s` of `layer` prints on the
    // power map. A multi several screens share prints a band on each with
    // its own share, so the boxes go on the first one showing, once.
    boxPowerBandAmps(layer, s) {
        if (!s || !s.distroId || !this.project || !this.project.boxPower) return 0;
        const d = this.getDistros().find(x => String(x.id) === String(s.distroId));
        const fed = this.boxPowerOnOutput(d, s.number);
        if (!fed.length) return 0;
        const share = typeof this.getSocaShare === 'function' ? this.getSocaShare(layer, s.soca) : null;
        if (share) {
            const layers = (this.project && this.project.layers) || [];
            const first = share.members.find(m => {
                const l = layers.find(x => x.id === m.layerId);
                return l && l.visible !== false;
            });
            if (first && (first.layerId !== layer.id || Number(first.soca) !== Number(s.soca))) return 0;
        }
        return fed.reduce((t, f) => t + f.amps, 0);
    }

    // A chain in a few words, for a chip or a band: one or two boxes by
    // name, a longer chain by its first and how many follow ("XD SR A + 15
    // more"). The hover and the paper's own tables list every box.
    boxPowerChainShort(chain) {
        const list = chain || [];
        if (list.length <= 2) return list.map(e => this.boxPowerTitle(e.box)).join(' + ');
        return _t('{box} + {n} more', { box: this.boxPowerTitle(list[0].box), n: list.length - 1 });
    }

    // Book the distro-fed boxes onto getDistroLoads' buckets: watts, the
    // single-hot amps, and their circuit's legs and neutral at the show's
    // LED supply harmonics (no screen to read one from).
    _boxPowerBookDistros(buckets) {
        for (const p of this.boxPowerOnDistros()) {
            const b = buckets.get(p.d.id);
            if (!b) continue;
            const watts = this._boxPowerChainWatts(p.chain, p.volts);
            b.watts += watts;
            if (typeof this._bookLineToNeutral3 === 'function') this._bookLineToNeutral3(b, watts, p.volts);
            (b.boxes || (b.boxes = [])).push({ boxId: p.head.box.id, name: this.boxPowerTitle(p.head.box),
                                               watts, chain: p.chain.length });
            const own = this._singleHotAmps(p.d, watts, p.volts);
            if (own != null) b.ownAmps = (b.ownAmps || 0) + own;
            if (this.distroLegNames(p.d).length) this._boxPowerBookLegs(b, p);
        }
    }

    // Book one distro-fed placement, its whole chain, on its circuit's legs
    // in `store`. getDistroLoads and Balance (app-phase-balance.js) both
    // book through it, so Balance scores what the LEGS line reads.
    _boxPowerBookLegs(store, p) {
        const info = this.distroCircuitLegs(p.d, null,
            { number: p.at.number, spec: { volts: p.volts, boxSize: 6, breakout: null } },
            Math.max(0, (Number(p.at.tail) || 1) - 1), null);
        const triplen = typeof this.supplyTriplenFraction === 'function' ? this.supplyTriplenFraction(null) : 0;
        this._bookCircuitOnLegs(store, p.d, info, this._boxPowerChainWatts(p.chain, p.volts), p.volts, triplen);
    }

    // The boxes fed straight off a circuit of one of `d`'s Soca two-fers:
    // [{ output, leg, tail, amps, label }]. They share breaker N with both
    // legs' circuit N like a screen's circuit does (twoferPairs, Balance).
    boxPowerTwoferLoads(d) {
        if (!d || typeof this.twoferOf !== 'function') return [];
        const out = [];
        for (const p of this.boxPowerOnDistros()) {
            if (String(p.d.id) !== String(d.id)) continue;
            const tw = this.twoferOf(d, Number(p.at.number));
            if (!tw) continue;
            const watts = this._boxPowerChainWatts(p.chain, p.volts);
            out.push({ output: tw.output, leg: tw.leg, tail: Number(p.at.tail),
                       amps: p.volts > 0 ? watts / p.volts : 0,
                       label: p.chain.length > 1 ? _t('breakout box {box} and its chain', { box: this.boxPowerTitle(p.head.box) })
                           : _t('breakout box {box}', { box: this.boxPowerTitle(p.head.box) }) });
        }
        return out;
    }

    // ---- words ----------------------------------------------------------------

    // Where a box gets its power, in a user's words: "the start of S1-1
    // (WALL)", "the 2fer of S1-1 (WALL)", "D1 3 circuit 2", "XD SR A (daisy
    // chain)".
    boxPowerWhereText(entry) {
        if (!entry) return _t('nothing');
        const at = entry.at;
        if (at.kind === 'chain') {
            const up = this.boxPowerOf(at.from);
            return _t('{box} (daisy chain)', { box: up ? this.boxPowerTitle(up.box) : _t('another box') });
        }
        if (at.kind === 'distro') {
            const d = this.getDistros().find(x => String(x.id) === String(at.distroId));
            if (!d) return _t('a distro');
            const fb = typeof this.faceBox === 'function' ? this.faceBox(d, at.number) : null;
            const name = this.distroBoxName(d, at.number);
            return fb && fb.kind === 'direct' ? name : _t('{output} circuit {n}', { output: name, n: at.tail });
        }
        const layer = ((this.project && this.project.layers) || []).find(l => String(l.id) === String(at.layerId));
        const label = layer ? this.getPowerCircuitLabel(layer, at.circuit) : _t('circuit {n}', { n: at.circuit });
        const circuit = layer ? `${label} (${layer.name})` : label;
        const n = this.boxPowerEndRun(entry);
        if (at.kind !== 'end') return _t('the start of {circuit}', { circuit });
        return n ? _t('the end of run {n} of {circuit}', { n, circuit }) : _t('the end of {circuit}', { circuit });
    }

    // Which run of its circuit a box at the end stands on, counted from 1,
    // on a circuit a 2fer (or wider) splits into several; null on a circuit
    // of one run, and for a box anywhere else.
    boxPowerEndRun(entry) {
        if (!entry || !entry.at || entry.at.kind !== 'end') return null;
        const layer = ((this.project && this.project.layers) || [])
            .find(l => String(l.id) === String(entry.at.layerId));
        const runs = layer ? this._boxPowerCircuitRuns(layer, entry.at.circuit) : [];
        if (runs.length < 2) return null;
        const i = runs.findIndex(r => r.tail === this._boxPowerEndKey(entry));
        return i >= 0 ? i + 1 : null;
    }

    // "the start", "the end", or "the end of run 2" for the binder.
    boxPowerSpotWords(entry) {
        const n = this.boxPowerEndRun(entry);
        if (entry.at.kind !== 'end') return _t('the start');
        return n ? _t('the end of run {n}', { n }) : _t('the end');
    }

    // How a box (or a daisy chain) at the START of a circuit is wired in,
    // or null for any other placement (owner, 2026-11-19, 2026-11-20):
    //   { ways, plug, splitter, words, tag }
    // EVERY box at a start, an XD or XD-T as much as the rest, is fed from
    // a 2fer at the head of the circuit, of the panels' own connector
    // (`splitter`, "TRUE1 2fer"): one leg to the box, the other to the
    // panels or into the circuit's own Nfer. A thru never feeds panels.
    // `ways` is the circuit's own splitter (1 for none). `words` is what
    // paper prints ("on a TRUE1 2fer, other leg to the 2fer"), `tag` the
    // canvas pill's short form ("on a TRUE1 2fer").
    boxPowerStartWiring(p) {
        if (!p || !p.layer || !p.at || !['start', 'fanout'].includes(p.at.kind) || !p.head) return null;
        const c = this.screenCircuits(p.layer).find(x => Number(x.num) === Number(p.at.circuit)) || null;
        const ways = c && Array.isArray(c.runIds) && c.runIds.length > 1 ? c.runIds.length : 1;
        const on = (c && c.layers && c.layers[0]) || p.layer;
        const plug = (typeof this.panelInput === 'function' && this.panelInput(on).name) || 'TRUE1';
        return { ways, plug, splitter: `${plug} 2fer`,
                 words: ways > 1 ? _t('on a {plug} 2fer, other leg to the {ways}fer', { plug, ways })
                     : _t('on a {plug} 2fer, other leg to the panels', { plug }),
                 line: ways > 1 ? _t('On a {plug} 2fer, other leg to the {ways}fer', { plug, ways })
                     : _t('On a {plug} 2fer, other leg to the panels', { plug }),
                 tag: _t('on a {plug} 2fer', { plug }) };
    }

    // The placement box `boxId` is part of (its own, or its chain head's),
    // or null.
    _boxPowerPlacementOf(boxId) {
        return this.boxPowerPlacements().find(x => x.chain.some(c => c.box.id === boxId)) || null;
    }

    // The cables box `box`'s feed can take: [{ id, name }]. A chain link is
    // a TRUE1 jumper.
    boxPowerCableOptions(box, chained = false) {
        if (chained) return [{ id: 'true1', name: BOX_POWER_CABLES.true1 }];
        const s = this.boxPowerSpec(box);
        return ((s && s.cables) || []).filter(id => BOX_POWER_CABLES[id])
            .map(id => ({ id, name: BOX_POWER_CABLES[id] }));
    }

    // The connector a box's cable leaves from, by id (cableConnectorName):
    // the TRUE1 thru of the box before it in a chain; the 2fer at a
    // circuit's start, of its first panel's connector; the power out of the
    // last panel of a run; a distro output's breakout or outlet. Null where
    // the screens on one multi break out to more than one.
    _boxPowerSourcePlug(e) {
        const at = e && e.at;
        if (!at) return null;
        if (at.kind === 'chain') return 'true1';
        if (at.kind === 'distro') {
            const d = this.getDistros().find(x => String(x.id) === String(at.distroId));
            if (!d) return null;
            const n = Number(at.number);
            const layers = (this.project && this.project.layers) || [];
            const plugs = new Set((this._distroMultiNumbers(d.id).get(n) || []).map(m =>
                this.boxTailConnector(d, n, layers.find(l => String(l.id) === String(m.layerId)) || null, m.soca)));
            return plugs.size > 1 ? null : ([...plugs][0] || this.boxTailConnector(d, n, null));
        }
        const layer = ((this.project && this.project.layers) || []).find(l => String(l.id) === String(at.layerId));
        const c = layer && this.screenCircuits(layer).find(x => Number(x.num) === Number(at.circuit));
        if (!c) return null;
        if (at.kind !== 'end') return this.panelInput((c.layers && c.layers[0]) || layer).id;
        const spot = this.boxPowerAnchor({ at, layer, head: { rec: { panel: this._boxPowerEndKey(e) } } });
        const on = spot && this.project.layers.find(l => String(l.id) === String(spot.layerId));
        return this.panelInput(on || layer).id;
    }

    // A powered box's cable: { id, name, ft (or null), bad, text } - text
    // as the chips, the canvas and the paper print it ("10' TRUE1"), the
    // length written from the show's cable stock like a circuit cable.
    // `bad`: a length is stored that is no length (a hand-edited file), and
    // every surface says so rather than reading it as none.
    // `plugs`: the cable has the same connector on both ends, TRUE1 or
    // powerCON. Left blank there it is no cable at all (`direct`): the box
    // plugs straight in, and nothing is listed anywhere (owner, 2026-12-15:
    // "Blank always means nothing gets added"). A cable from one connector
    // to another is needed whatever its length, so blank reads "no length".
    boxPowerCable(boxId) {
        const e = this.boxPowerOf(boxId);
        if (!e) return null;
        const opts = this.boxPowerCableOptions(e.box, e.at.kind === 'chain');
        const pick = opts.find(o => o.id === e.rec.cable) || opts[0] || { id: null, name: '' };
        const raw = e.rec.ft;
        const ft = this.parseCableLength(raw);
        const bad = ft === null && raw != null && String(raw).trim() !== '';
        const plugs = (pick.id === 'true1' || pick.id === 'powercon') && this._boxPowerSourcePlug(e) === pick.id;
        return { id: pick.id, name: pick.name, ft, bad, raw: bad ? String(raw) : null,
                 plugs, direct: plugs && ft === null && !bad,
                 text: bad ? _t('{cable}, length unreadable', { cable: pick.name })
                     : (ft === null ? pick.name : this.cableText(ft, pick.name, 'circuit')) };
    }

    // A powered box's block on the Power Wiring sheet: "XD SR A · breakout
    // box at the start · 10' TRUE1 · on a TRUE1 2fer, other leg to the
    // panels"; a chain "XD-T A + XD-T B · breakout boxes, daisy chain at the
    // start · 15' TRUE1 · on a TRUE1 2fer, other leg to the panels"; at the
    // end "XD A · breakout box at the end · 10' TRUE1".
    boxPowerWiringCaption(p) {
        const wiring = this.boxPowerStartWiring(p);
        return [p.chain.map(e => this.boxPowerTitle(e.box)).join(' + '),
                p.chain.length > 1 ? _t('breakout boxes, daisy chain at {spot}', { spot: this.boxPowerSpotWords(p.head) })
                    : _t('breakout box at {spot}', { spot: this.boxPowerSpotWords(p.head) }),
                this.boxPowerCableText(this.boxPowerCable(p.head.box.id)),
                wiring ? wiring.words : ''].filter(Boolean).join(' · ');
    }

    // The words a surface prints for a box's cable: "10' TRUE1", "TRUE1 →
    // IEC, no length", "TRUE1, length unreadable"; '' for a box plugged
    // straight in.
    boxPowerCableText(cable) {
        if (!cable || cable.direct) return '';
        if (cable.bad || cable.ft != null) return cable.text;
        return _t('{cable}, no length', { cable: cable.name });
    }

    // The boxes of placement `p` as the rows a cable list has them in,
    // the chain in its order: [{ entry, where, title, depth }]. `where` is
    // the head's own words, a box after it "daisy chain from XD SR A";
    // `depth` how far in it stands (0 a circuit of its own).
    _boxPowerRowsOf(p, where) {
        const wiring = this.boxPowerStartWiring(p);
        return p.chain.map((entry, i) => ({
            entry,
            depth: (p.layer ? 1 : 0) + (i > 0 ? 1 : 0),
            where: i > 0 ? _t('daisy chain from {box}', { box: this.boxPowerTitle(p.chain[i - 1].box) }) : where,
            title: i === 0 && wiring
                ? _t('{box}: powered from {place}, {wiring}', { box: this.boxPowerTitle(entry.box),
                                                               place: this.boxPowerWhereText(entry), wiring: wiring.words })
                : _t('{box}: powered from {place}', { box: this.boxPowerTitle(entry.box), place: this.boxPowerWhereText(entry) }),
        }));
    }

    // The rows of the boxes on circuit `num` of `layer`: the start first,
    // then the end of each run in the runs' order.
    boxPowerCircuitRows(layer, num) {
        return this.boxPowerOnCircuit(layer, num)
            .map(p => ({ p, run: this.boxPowerEndRun(p.head) || 0 }))
            .sort((a, b) => a.run - b.run)
            .flatMap(({ p }) => this._boxPowerRowsOf(p, _t('at {spot}', { spot: this.boxPowerSpotWords(p.head) })));
    }

    // The rows of the boxes fed straight off circuit `tail` of output
    // `number` of `d`.
    boxPowerTailRows(d, number, tail) {
        const p = this.boxPowerAtTail(d, number, tail);
        return p ? this._boxPowerRowsOf(p, _t('breakout box')) : [];
    }

    // What the length field of a box's cable holds, and its tooltip: the
    // box's gear and the Power tray's cable sheets read the same. A stored
    // length that is none shows as it is stored, said in the tooltip.
    boxPowerLengthValue(cable) {
        if (!cable) return '';
        return cable.ft != null ? String(cable.ft) : (cable.bad ? cable.raw : '');
    }

    boxPowerLengthTitle(cable) {
        return (cable && cable.bad ? `${_t("\"{text}\" is not a length: type the cable's length again.", { text: cable.raw })} ` : '')
            + `${_t("The cable's length, in {unit}. It goes on the pull sheet.", { unit: this.cableUnitWord() })} `
            + (cable && cable.plugs ? _t('Blank = plugs straight in, no cable.') : _t('Blank = no length.'))
            + (cable && cable.ft != null ? this.cableStockHint(cable.ft, 'circuit') : '');
    }

    // ---- warnings -------------------------------------------------------------

    // The daisy chains past their TRUE1 thru's rating (owner, 2026-11-20,
    // on Brompton's XD data sheet of Mar 2026 and its processor manual V3.5
    // Rev F of Sep 2026): one entry per warning,
    //   { kind: 'units' | 'amps', head, box, layer, count, amps, units,
    //     rated, text }
    // where `box` is the entry the warning names.
    //   * UNITS, per chain: past the boxes the chain is rated for (5 on the
    //     XD and the XD-T; the least of its boxes' `thruUnits`), named by
    //     its head: "XD-T A chain: 6 boxes, rated for 5."
    //   * AMPS, per XD, wherever it stands in the chain (owner, 2026-11-20):
    //     the 2 A is the XD's OWN thru rating (`thruAmps`), so what counts
    //     is the draw of every box after it, down its thru - its own draw
    //     comes in through its input - at the circuit's voltage: "XD B
    //     thru: 2.14 A to the boxes after it, rated for 2 A." The XD-T
    //     publishes no amp figure, so its thru is never checked.
    // Gold, never refused.
    boxPowerChainChecks() {
        const out = [];
        for (const p of this.boxPowerPlacements()) {
            if (p.chain.length < 2) continue;
            const v = p.volts;
            const base = { head: p.head, layer: p.layer || null, count: p.chain.length };
            const units = Math.min(...p.chain.map(e => this.boxPowerThruUnits(e.box) || BOX_CHAIN_MAX_BOXES));
            if (p.chain.length > units) {
                out.push({ ...base, kind: 'units', box: p.head, units, amps: null, rated: null,
                           text: _t('{box} chain: {n} boxes, rated for {units}.',
                                    { box: this.boxPowerTitle(p.head.box), n: p.chain.length, units }) });
            }
            p.chain.forEach((e, i) => {
                const rated = this.boxPowerThruAmps(e.box);
                const after = p.chain.slice(i + 1);
                if (rated == null || !after.length) return;
                const amps = v > 0 ? this._boxPowerChainWatts(after, v) / v : 0;
                if (!(amps > rated + 1e-9)) return;
                out.push({ ...base, kind: 'amps', box: e, units, amps, rated,
                           text: _tn('{box} thru: {amps} A to the box after it, rated for {rated} A.',
                                     '{box} thru: {amps} A to the boxes after it, rated for {rated} A.', after.length,
                                     { box: this.boxPowerTitle(e.box), amps: amps.toFixed(2), rated }) });
            });
        }
        return out;
    }

    // The boxes a box's TRUE1 thru chain is rated for (the catalog's
    // `thruUnits`), or null for a box with no thru.
    boxPowerThruUnits(box) {
        if (!this.boxPowerHasThru(box)) return null;
        const n = Number((this.boxPowerSpec(box) || {}).thruUnits);
        return Number.isFinite(n) && n > 0 ? n : BOX_CHAIN_MAX_BOXES;
    }

    // The amps this box's own thru may carry on to the boxes after it (the
    // catalog's `thruAmps`), or null where none is published: the XD's
    // 2 A; the XD-T has none, and no other box has a thru. Never made up.
    boxPowerThruAmps(box) {
        if (!this.boxPowerHasThru(box)) return null;
        const a = Number((this.boxPowerSpec(box) || {}).thruAmps);
        return Number.isFinite(a) && a > 0 ? a : null;
    }

    // The 2fers boxes add to circuit `num` of `layer` (every box at its
    // start, owner 2026-11-20), as the pull sheet lists them: the
    // placements, less a box off paper. The binder's Shared circuits table
    // and the screens' 2fer counts read the same list (2026-11-19: "count
    // everywhere").
    boxPowerExtraTwofers(layer, num) {
        if (!layer || !this.project || !this.project.boxPower) return [];
        return this.boxPowerOnCircuit(layer, num).filter(p => {
            const w = this.boxPowerStartWiring(p);
            if (!w || !w.splitter) return false;
            const e = p.head;
            if (typeof this._pullHiddenOnlyBox === 'function' && this._pullHiddenOnlyBox(e.box, e.card)) return false;
            return !(typeof this._pullProcOffPaper === 'function' && this._pullProcOffPaper(e.proc));
        });
    }

    // The powered boxes with no power figure (they add nothing): names. A
    // box on a hidden screen's circuit is left out with the screen, and a
    // box whose figure needs a voltage on a circuit with none (the XD) has
    // a figure: its circuit has no voltage, which the screen says itself.
    boxPowerUnfigured() {
        const out = [];
        for (const p of this.boxPowerPlacements()) {
            if (!this.boxPowerShown(p)) continue;
            for (const e of p.chain) {
                const spec = this.boxPowerSpec(e.box);
                if (this.boxPowerWattsAt(spec, p.volts) != null) continue;
                if (spec && Array.isArray(spec.ampsAt) && spec.ampsAt.length === 2 && !(p.volts > 0)) continue;
                out.push(this.boxPowerTitle(e.box));
            }
        }
        return out;
    }

    // The watts the boxes riding `layer`'s circuits draw, chains and all, at
    // their circuits' voltages: what the screen's own load figures add.
    boxPowerScreenWatts(layer) {
        if (!layer || !this.project || !this.project.boxPower) return 0;
        return this.boxPowerPlacements().filter(p => p.layer && String(p.layer.id) === String(layer.id))
            .reduce((t, p) => t + this._boxPowerChainWatts(p.chain, p.volts), 0);
    }

    // The boxes fed straight off a distro, for the show's totals:
    // [{ volts, watts, boxes }], one entry a circuit, `boxes` how many are
    // chained on it.
    boxPowerDistroFedLoads() {
        return this.boxPowerOnDistros().map(p => ({ volts: p.volts, watts: this._boxPowerChainWatts(p.chain, p.volts),
                                                    boxes: p.chain.length }));
    }

    // The outputs of `d` a box is fed straight off: their numbers, held so
    // no multi is dealt onto them (_faceAutoNumber, faceRowFreeBoxes).
    boxPowerHeldNumbers(d) {
        const out = new Set();
        if (!d || !this.project || !this.project.boxPower) return out;
        for (const p of this.boxPowerOnDistros()) {
            if (String(p.d.id) === String(d.id)) out.add(Number(p.at.number));
        }
        return out;
    }

    // The circuits of output `number` of distro `distroId` that power a
    // breakout box by themselves, through it or its paired connector: a Set
    // of circuit numbers. No screen's circuit is dealt, dropped or moved
    // onto one (owner, 2026-12-15); only Balance moves a box off one. Read off the records alone, so the
    // naming index can ask while it is being built.
    boxPowerTailsOn(distroId, number) {
        const out = new Set();
        if (!distroId || !this.project || !this.project.boxPower) return out;
        const fed = [...this._boxPowerLive().values()]
            .filter(e => e.at.kind === 'distro' && String(e.at.distroId) === String(distroId));
        if (!fed.length) return out;
        const d = this.getDistros().find(x => String(x.id) === String(distroId));
        const keyOf = this._balanceCircuitKeyFn(d);
        const held = new Set(fed.map(e => keyOf(Number(e.at.number), Number(e.at.tail))));
        const box = this.faceBox(d, Number(number));
        const size = box ? Number(box.size) || 6 : 6;
        for (let t = 1; t <= size; t++) if (held.has(keyOf(Number(number), t))) out.add(t);
        return out;
    }

    // Those circuits in a sentence: "Circuit 2 powers breakout box XD SR A"
    // / "Circuits 2 and 4 power breakout boxes XD SR A + 3 more and XD SL A".
    // '' where there are none. `only`: just these circuits of it.
    boxPowerTailsText(distroId, number, only = null) {
        const tails = [...this.boxPowerTailsOn(distroId, number)].filter(t => !only || only.includes(t));
        if (!tails.length) return '';
        const d = this.getDistros().find(x => String(x.id) === String(distroId));
        const keyOf = this._balanceCircuitKeyFn(d);
        const on = tails.map(t => this.boxPowerOnDistros().find(p => String(p.d.id) === String(d.id)
            && keyOf(Number(p.at.number), Number(p.at.tail)) === keyOf(Number(number), t))).filter(Boolean);
        const boxes = _tList(on.map(p => this.boxPowerChainShort(p.chain)));
        const many = on.length > 1 || on.some(p => p.chain.length > 1);
        if (tails.length > 1) {
            const circuits = _tList(tails);
            return many ? _t('Circuits {circuits} power breakout boxes {boxes}', { circuits, boxes })
                : _t('Circuits {circuits} power breakout box {boxes}', { circuits, boxes });
        }
        return many ? _t('Circuit {n} powers breakout boxes {boxes}', { n: tails[0], boxes })
            : _t('Circuit {n} powers breakout box {boxes}', { n: tails[0], boxes });
    }

    // `L` sockets of a fan of `size` for circuits nobody has placed: the
    // ones given (`want`) unless a breakout box is on one of them, then the
    // first that are free of `taken` and of boxes. Where the circuits do
    // not all fit beside the boxes they stay as given, and the distro's
    // checks name the clash.
    _socketsBesideBoxes(distroId, number, want, size, taken = null) {
        const boxes = this.boxPowerTailsOn(distroId, number);
        if (!boxes.size || !want.some(t => boxes.has(t))) return want;
        const free = [];
        for (let t = 1; t <= size; t++) if (!boxes.has(t) && !(taken && taken.has(t))) free.push(t);
        return free.length >= want.length ? free.slice(0, want.length) : want;
    }

    // Why multi `socaIndex` of `layer` cannot be pinned to output `number`
    // of distro `distroId`: it and the multis on it fit the fan, but not
    // beside the breakout boxes. null where it can.
    _boxPowerPinRefusal(layer, socaIndex, distroId, number) {
        const boxes = this.boxPowerTailsOn(distroId, number);
        if (!boxes.size) return null;
        const d = this.getDistros().find(x => String(x.id) === String(distroId));
        const rec = this._powerNaming(layer).socas.get(Number(socaIndex));
        if (!rec) return null;
        const box = this.faceBox(d, Number(number));
        const size = Math.min(this.socaBoxSize(layer, Number(socaIndex)), box ? box.size : Infinity);
        const others = (this._distroMultiNumbers(distroId).get(Number(number)) || [])
            .filter(m => m.pinned && !(m.layerId === layer.id && Number(m.soca) === Number(socaIndex)))
            .reduce((t, m) => t + (m.legs || 0), 0);
        const L = rec.circuits.length;
        if (others + L > size || others + L + boxes.size <= size) return null;
        const left = Math.max(0, size - others - boxes.size);
        const say = { output: this.distroBoxName(d, Number(number)), screen: layer.name, m: L,
                      boxes: this.boxPowerTailsText(distroId, number) };
        return left === 0 ? _t("{output} has no free circuits for {screen}'s {m}. {boxes}.", say)
            : _tn("{output} has {n} free circuit for {screen}'s {m}. {boxes}.",
                  "{output} has {n} free circuits for {screen}'s {m}. {boxes}.", left, say);
    }

    // Run `change` (a box taking or leaving a circuit of a distro) with the
    // multis beside it held where they are: one dealt round the box has
    // nothing stored, and would close up over the gap as the box went. Its
    // sockets are stored first. A locked screen is not written: where the
    // change would move its circuits it is refused, the screen named, and
    // nothing is changed. Returns what `change` returned, or false.
    _boxPowerKeepSockets(spots, change) {
        const on = spots.filter(at => at && at.kind === 'distro');
        if (!on.length) return change();
        const store = this.project.boxPower;
        const was = JSON.stringify(store || {});
        const refused = this._lockedPowerTrial();
        const touched = new Set();
        for (const at of on) {
            const tails = this.boxPowerTailsOn(at.distroId, at.number);
            const dealt = ((this.project && this.project.layers) || []).some(l => (l.type || 'screen') === 'screen'
                && [...this._powerNaming(l).socas.values()].some(r => r.distroId === at.distroId
                    && Number(r.number) === Number(at.number) && r.moved && !((l.powerSocaPhasePos || {})[r.index])));
            if (tails.size && dealt) {
                this._materializeSocaBox(at.distroId, at.number).forEach(l => touched.add(l));
            }
        }
        const out = change();
        if (refused()) {
            this.project.boxPower = JSON.parse(was);
            this._boxPowerMemo = null;
            this._boxPowerStandMemo = null;
            this._boxPowerCircuitIdx = null;
            this._circuitTailCache = null;
            return false;
        }
        if (touched.size) this.updateLayers([...touched], false);
        return out;
    }

    // A screen's circuit on the very circuit of `d` a box is fed straight
    // off: [{ text }] for the distro's checks, red - two loads on one
    // circuit nobody planned for.
    boxPowerDistroClashes(d) {
        const out = [];
        if (!d || !this.project || !this.project.boxPower) return out;
        for (const p of this.boxPowerOnDistros()) {
            if (String(p.d.id) !== String(d.id)) continue;
            const n = Number(p.at.number), t = Number(p.at.tail);
            const held = typeof this._dockTailHolder === 'function' ? this._dockTailHolder(d.id, n, t) : null;
            const paired = !held && typeof this._facePairedHolders === 'function'
                ? this._facePairedHolders(d, n, t)[0] : null;
            if (!held && !paired) continue;
            const say = { box: p.chain.map(e => this.boxPowerTitle(e.box)).join(' + '), place: this.boxPowerWhereText(p.head) };
            out.push({ key: `bpclash:${p.head.box.id}`, layerId: held ? held.layer.id : paired.layerId,
                       text: held
                                  ? _t("Breakout box {box} is powered from {place}, and {screen}'s {circuit} is on that circuit too. Move one of them.",
                                       { ...say, screen: held.layer.name, circuit: this.getPowerCircuitLabel(held.layer, held.circuit) })
                                  : _t('Breakout box {box} is powered from {place}, and {circuit} is on that circuit too. Move one of them.',
                                       { ...say, circuit: paired.label }) });
        }
        return out;
    }

    // Whether a placement prints: a box riding a hidden screen's circuit is
    // left out, the way the screen is.
    boxPowerShown(p) {
        return !p.layer || p.layer.visible !== false;
    }

    // ---- gestures ---------------------------------------------------------------

    // The screens a change to box `boxId`'s feed would change: the screen
    // whose circuit it (or its chain's head) rides now.
    _boxPowerLayersOf(boxId) {
        const head = this.boxPowerHead(boxId);
        if (!head || !CIRCUIT_KINDS.includes(head.at.kind)) return [];
        const l = ((this.project && this.project.layers) || []).find(x => String(x.id) === String(head.at.layerId));
        return l ? [l] : [];
    }

    // The box already at a spot (another one), or null. The ends of a
    // shared circuit's runs are spots of their own: `at.panel` names the
    // run's last panel, the circuit's own last where it is left out.
    _boxPowerAtSpot(at, except = null) {
        const end = at.kind === 'end' ? this._boxPowerEndKey({ at, rec: at }) : null;
        for (const e of this._boxPowerStanding().values()) {
            if (e.box.id === except || e.at.kind !== at.kind) continue;
            if (CIRCUIT_KINDS.includes(at.kind) && String(e.at.layerId) === String(at.layerId)
                    && Number(e.at.circuit) === Number(at.circuit)
                    && (at.kind !== 'end' || this._boxPowerEndKey(e) === end)) return e;
            if (at.kind === 'distro' && String(e.at.distroId) === String(at.distroId)
                    && Number(e.at.number) === Number(at.number) && Number(e.at.tail) === Number(at.tail)) return e;
        }
        return null;
    }

    // Power box `boxId` from `at` - ONE undo step, 'Power Breakout Box'. Its
    // feed so far goes, and its cable and length with it (a new feed starts
    // with none); the boxes chained after it come along. False, nothing
    // written, when the box takes no power, the spot is taken or a screen
    // it would change is locked (named in the dialog). `at.panel`, at an
    // end: the last panel of the run it goes on (kept as the record's
    // `panel`, never in its `at`).
    setBoxPower(boxId, at) {
        // a box on a shared circuit is a box at its start (2026-11-19)
        if (at && at.kind === 'fanout') at = { ...at, kind: 'start' };
        const hit = this.boxPowerBoxes().find(b => b.box.id === boxId);
        if (!hit || !this.boxPowerSpec(hit.box) || !at) return false;
        const layers = [...this._boxPowerLayersOf(boxId)];
        if (CIRCUIT_KINDS.includes(at.kind)) {
            const l = ((this.project && this.project.layers) || []).find(x => String(x.id) === String(at.layerId));
            if (!l) return false;
            layers.push(l);
        }
        if (this._lockedRefused([...new Set(layers)])) return false;
        const taken = this._boxPowerAtSpot(at, boxId);
        if (taken) {
            sendClientLog('box_power_spot_taken', { boxId, at, holder: taken.box.id });
            this._toast(_t('{box} is already powered from {place}. Daisy chain to it, or remove it first.',
                { box: this.boxPowerTitle(taken.box), place: this.boxPowerWhereText(taken) }), true, 6000);
            return false;
        }
        const store = this.project.boxPower && typeof this.project.boxPower === 'object'
            ? this.project.boxPower : (this.project.boxPower = {});
        // a circuit a screen's is on already is no spare one
        if (at.kind === 'distro') {
            const d = this.getDistros().find(x => String(x.id) === String(at.distroId));
            const on = d && this._dockTailHolder(d.id, Number(at.number), Number(at.tail));
            if (on) {
                this._toast(_t("{output} circuit {n} feeds {screen}'s {circuit}. Pick a free circuit.",
                    { output: this.distroBoxName(d, at.number), n: at.tail, screen: on.layer.name,
                      circuit: this.getPowerCircuitLabel(on.layer, on.circuit) }), true, 6000);
                return false;
            }
        }
        const rec = { cardId: hit.card.id, at: { ...at } };
        delete rec.at.panel;
        // the panel it follows (_boxPowerFollowPanels)
        if (CIRCUIT_KINDS.includes(at.kind)) {
            const l = ((this.project && this.project.layers) || []).find(x => String(x.id) === String(at.layerId));
            const key = at.kind === 'end' ? this._boxPowerEndKey({ at, rec: at })
                : this._boxPowerPanelKey(l, at.circuit, 'start');
            if (key) rec.panel = key;
        }
        const opts = this.boxPowerCableOptions(hit.box, at.kind === 'chain');
        if (opts.length) rec.cable = opts[0].id;
        const left = this._boxPowerStore()[boxId];
        if (this._boxPowerKeepSockets([left && left.at], () => {
            this.project.boxPower[boxId] = rec;
            this._boxPowerPrune();
            return true;
        }) === false) return false;
        sendClientLog('box_power_set', { boxId, at: rec.at });
        this._boxPowerCommit(at.kind === 'chain' ? 'Daisy Chain Breakout Box' : 'Power Breakout Box');
        return true;
    }

    // Chain box `toId` after powered box `fromId` (both with a thru): one
    // undo step. Refused where `from` already has a box after it, where
    // `to` is up its own chain, or where a screen it changes is locked.
    chainBoxPower(fromId, toId) {
        const from = this.boxPowerOf(fromId);
        const to = this.boxPowerBoxes().find(b => b.box.id === toId);
        if (!from || !to || fromId === toId) return false;
        if (!this.boxPowerHasThru(from.box) || !this.boxPowerHasThru(to.box)) return false;
        if (this.boxPowerChild(fromId)) return false;
        if (this._boxPowerUpstream(fromId).some(e => e.box.id === toId)) return false;
        const layers = [...this._boxPowerLayersOf(fromId), ...this._boxPowerLayersOf(toId)];
        if (this._lockedRefused([...new Set(layers)])) return false;
        return this.setBoxPower(toId, { kind: 'chain', from: fromId });
    }

    // Take box `boxId`'s power away - and the boxes chained after it,
    // which have no power without it: one undo step. Their cables and
    // lengths go with the feed.
    removeBoxPower(boxId) {
        const store = this.project && this.project.boxPower;
        if (!store || !store[boxId]) return false;
        if (this._lockedRefused(this._boxPowerLayersOf(boxId))) return false;
        const gone = [boxId];
        const live = this._boxPowerLive();
        let next = this.boxPowerChild(boxId, live);
        while (next && !gone.includes(next.box.id)) {
            gone.push(next.box.id);
            next = this.boxPowerChild(next.box.id, live);
        }
        const wasChain = store[boxId].at && store[boxId].at.kind === 'chain';
        if (this._boxPowerKeepSockets([store[boxId].at], () => {
            gone.forEach(id => { delete store[id]; });
            this._boxPowerPrune();
            return true;
        }) === false) return false;
        sendClientLog('box_power_removed', { boxIds: gone });
        this._boxPowerCommit(wasChain ? 'Remove Daisy Chain' : 'Remove Breakout Box Power');
        return true;
    }

    // Put boxes fed straight off a distro on other circuits of the same
    // output: `list` is [{ boxId, from, to }], written together, so one may
    // take the circuit another leaves (Balance, app-phase-balance.js). Only
    // the circuit changes: the cable, its length and the boxes chained after
    // it stay. One no longer where `from` says is left alone. Returns how
    // many moved; the caller's own undo step and push carry the change.
    boxPowerMoveTails(list) {
        const store = this.project && this.project.boxPower;
        if (!store) return 0;
        let n = 0;
        for (const { boxId, from, to } of list || []) {
            const rec = store[boxId];
            if (!rec || !rec.at || rec.at.kind !== 'distro' || Number(rec.at.tail) !== Number(from)
                    || Number(from) === Number(to)) continue;
            store[boxId] = { ...rec, at: { ...rec.at, tail: Number(to) } };
            n += 1;
        }
        this._boxPowerForget();
        return n;
    }

    // Drop what is remembered of the store: it was edited in place.
    _boxPowerForget() {
        this._boxPowerMemo = null;
        this._boxPowerStandMemo = null;
        this._boxPowerCircuitIdx = null;
        this._circuitTailCache = null;
    }

    // The cable of box `boxId`'s feed: `patch` { cable } or { ft } (typed
    // text reads the way every typed length does). One undo step.
    // `afterGesture`: the views are redrawn a beat later, so the Tab a
    // change rode lands on a real field (_rebuildAfterGesture).
    setBoxPowerCable(boxId, patch, { afterGesture = false } = {}) {
        const e = this.boxPowerOf(boxId);
        if (!e || !patch) return false;
        const rec = this.project.boxPower[boxId];
        const next = { ...rec };
        if (patch.cable !== undefined) {
            const opts = this.boxPowerCableOptions(e.box, e.at.kind === 'chain');
            if (!opts.some(o => o.id === patch.cable)) return false;
            next.cable = patch.cable;
        }
        if (patch.ft !== undefined) {
            const read = typeof patch.ft === 'string' ? this.readTypedLength(patch.ft, 'cable')
                : { ok: true, n: this.parseCableLength(patch.ft) };
            if (!read.ok) return false;
            if (read.n === null || !(read.n > 0)) delete next.ft; else next.ft = read.n;
        }
        if (JSON.stringify(next) === JSON.stringify(rec)) return false;
        if (this._lockedRefused(this._boxPowerLayersOf(boxId))) return false;
        this.project.boxPower[boxId] = next;
        sendClientLog('box_power_cable', { boxId, cable: next.cable || null, ft: next.ft == null ? null : next.ft });
        this._boxPowerCommit('Set Breakout Box Cable', afterGesture);
        return true;
    }

    // Drop the records whose head `match`es (its `at`), and the chains off
    // them: a removed distro, an output edited away. Returns the ids
    // dropped; the caller's own undo step and push carry the change.
    _boxPowerDropWhere(match, why) {
        const store = this.project && this.project.boxPower;
        if (!store || typeof store !== 'object') return [];
        const gone = new Set(Object.keys(store).filter(id => store[id] && store[id].at
            && store[id].at.kind !== 'chain' && match(store[id].at)));
        if (!gone.size) return [];
        for (let grew = true; grew;) {
            grew = false;
            for (const id of Object.keys(store)) {
                const at = store[id] && store[id].at;
                if (!gone.has(id) && at && at.kind === 'chain' && gone.has(at.from)) { gone.add(id); grew = true; }
            }
        }
        gone.forEach(id => { delete store[id]; });
        this._boxPowerMemo = null;
        this._boxPowerStandMemo = null;
        this._boxPowerCircuitIdx = null;
        sendClientLog('box_power_dropped', { why, boxIds: [...gone] });
        this.boxPowerRefreshTotals();
        return [...gone];
    }

    // A distro removed: the boxes fed straight off it go with it.
    boxPowerDropForDistro(distroId) {
        return this._boxPowerDropWhere(at => at.kind === 'distro' && String(at.distroId) === String(distroId),
                                       'distro removed');
    }

    // A distro's outputs edited: a box on an output or circuit the face no
    // longer has goes.
    boxPowerDropStaleOutputs(d) {
        if (!d) return [];
        return this._boxPowerDropWhere(at => at.kind === 'distro' && String(at.distroId) === String(d.id)
            && !this._boxPowerSpotStands(at), 'distro outputs changed');
    }

    // ---- a box follows its panel ----------------------------------------------
    //
    // The owner, 2026-11-19: a powered box follows its PANEL, the way a card
    // pin rides its cabinets across a port renumber - on ANY change that
    // renumbers a circuit or takes it away (a repack, a resize, a redraw,
    // Organized or Max Capacity, 2fer packing, the Circuit order switch,
    // merged circuits, ...). A box at the start notes the circuit's first
    // panel, a box at the end the last of its run (the record's `panel`, a
    // scoped cabinet key). After the change the box rides whatever circuit that
    // panel lands on, as long as the panel still STARTS one of its runs (a
    // box at the start) or ENDS one (a box at the end). Otherwise it loses
    // its power (`lost`): it draws nothing, a toast says so at once and the
    // Power tab and the binder keep naming it until it is powered again or
    // its power is removed. It runs as every undo step is taken
    // (saveState), so it is part of the step that caused it, and with a
    // circuit cable's carry (app-power.js _cableCarryBegin /
    // _cableCarryApply) at the moments a cable follows its cabinet.

    // The scoped key of the panel a box at the start (or end) of circuit
    // `num` of `layer` is on now: the circuit's first (or last) panel.
    _boxPowerPanelKey(layer, num, kind) {
        const runs = this._boxPowerCircuitRuns(layer, num);
        if (!runs.length) return null;
        return kind === 'end' ? runs[runs.length - 1].tail : runs[0].head;
    }

    // The runs of circuit `c` of `layer` (one, or one per leg of its 2fer),
    // each by its first and last panels' scoped keys: [{ head, tail }].
    _boxPowerRunsOf(layer, c) {
        const out = [];
        const panels = c.panels || [];
        const runs = Array.isArray(c.branches) && c.branches.length ? c.branches : [panels];
        const key = (i) => this.getScopedPanelKey(((c.layers && c.layers[i]) || layer).id, panels[i]);
        let off = 0;
        for (const run of runs) {
            const n = (run || []).length;
            // (a blank cabinet is a hole in the wall: nothing plugs in there)
            let a = off, z = off + n - 1;
            while (a <= z && (!panels[a] || panels[a].blank)) a++;
            while (z >= a && (!panels[z] || panels[z].blank)) z--;
            if (a <= z) out.push({ head: key(a), tail: key(z) });
            off += n;
        }
        return out;
    }

    // The same for circuit `num` of `layer`; [] where there is none.
    _boxPowerCircuitRuns(layer, num) {
        if (!layer || typeof this.getScopedPanelKey !== 'function') return [];
        const c = this.screenCircuits(layer).find(x => Number(x.num) === Number(num));
        return c ? this._boxPowerRunsOf(layer, c) : [];
    }

    // The panel a box at the end of a circuit is on: its record's own where
    // that panel ends a run of the circuit, else (an older file, a spot
    // that names none) the circuit's last.
    _boxPowerEndKey(entry) {
        const { at, rec } = entry;
        const layer = ((this.project && this.project.layers) || []).find(l => String(l.id) === String(at.layerId));
        const runs = this._boxPowerCircuitRuns(layer, at.circuit);
        const own = rec && rec.panel;
        if (own && runs.some(r => r.tail === own)) return own;
        return runs.length ? runs[runs.length - 1].tail : null;
    }

    // `layer`'s circuits by the panels that start and end their runs:
    // { heads: Map(key -> num), tails: Map(key -> num) }.
    _boxPowerRunEnds(layer) {
        const heads = new Map(), tails = new Map();
        for (const c of this.screenCircuits(layer)) {
            for (const { head, tail } of this._boxPowerRunsOf(layer, c)) {
                if (!heads.has(head)) heads.set(head, c.num);
                if (!tails.has(tail)) tails.set(tail, c.num);
            }
        }
        return { heads, tails };
    }

    // The panel a placement is drawn from: the record's own panel where it
    // is on the circuit, else the circuit's first (or last) panel.
    // { panel, layerId } or null.
    boxPowerAnchor(p) {
        if (!p || !p.layer) return null;
        const c = this.screenCircuits(p.layer).find(x => Number(x.num) === Number(p.at.circuit));
        if (!c || !(c.panels || []).length) return null;
        const key = p.head && p.head.rec ? p.head.rec.panel : null;
        if (key && typeof this.getScopedPanelKey === 'function') {
            for (let i = 0; i < c.panels.length; i++) {
                const on = (c.layers && c.layers[i]) || p.layer;
                if (c.panels[i] && this.getScopedPanelKey(on.id, c.panels[i]) === key) {
                    return { panel: c.panels[i], layerId: on.id };
                }
            }
        }
        const i = p.at.kind === 'end' ? c.panels.length - 1 : 0;
        return { panel: c.panels[i], layerId: ((c.layers && c.layers[i]) || p.layer).id };
    }

    // Follow every box at a circuit's start or end to its panel's circuit
    // now, or mark it `lost`. A record with no panel yet (an older file)
    // takes the one its circuit has now. A locked screen is left as it is.
    // Returns { moved, lost } (box ids) and sends the store when it wrote.
    // `say`: a toast names the boxes that lost their power.
    _boxPowerFollowPanels({ say = true } = {}) {
        const out = { moved: [], lost: [] };
        const store = this.project && this.project.boxPower;
        if (!store || typeof store !== 'object' || !Object.keys(store).length) return out;
        const layers = (this.project && this.project.layers) || [];
        const ends = new Map();
        let wrote = false;
        for (const [boxId, rec] of Object.entries(store)) {
            const at = rec && rec.at;
            if (!at || !CIRCUIT_KINDS.includes(at.kind) || rec.lost) continue;
            const layer = layers.find(l => String(l.id) === String(at.layerId));
            if (!layer || (typeof this._layerLocked === 'function' && this._layerLocked(layer))) continue;
            const kind = at.kind === 'end' ? 'end' : 'start';
            if (!rec.panel) {
                const key = this._boxPowerPanelKey(layer, at.circuit, kind);
                if (key) { store[boxId] = { ...rec, panel: key }; wrote = true; }
                continue;
            }
            if (!ends.has(layer)) ends.set(layer, this._boxPowerRunEnds(layer));
            const num = ends.get(layer)[kind === 'end' ? 'tails' : 'heads'].get(rec.panel);
            if (num === undefined) {
                store[boxId] = { ...rec, lost: true };
                out.lost.push(boxId);
                wrote = true;
            } else if (Number(num) !== Number(at.circuit)) {
                store[boxId] = { ...rec, at: { ...at, circuit: Number(num) } };
                out.moved.push(boxId);
                wrote = true;
            }
        }
        if (!wrote) return out;
        this._boxPowerMemo = null;
        this._boxPowerStandMemo = null;
        this._boxPowerCircuitIdx = null;
        if (out.moved.length || out.lost.length) sendClientLog('box_power_followed', out);
        this._persistBoxPower();
        if (out.lost.length) this.boxPowerRefreshTotals();
        if (say && out.lost.length && typeof this._toast === 'function') {
            this._toast(this.boxPowerLost().filter(x => out.lost.includes(x.boxId)).map(x => x.text).join(' '),
                        true, 9000);
        }
        return out;
    }

    // With a circuit cable's carry (app-power.js _cableCarryBegin): every
    // record takes its panel BEFORE the change, an older one included.
    _boxPowerCarryBegin() {
        this._boxPowerFollowPanels({ say: false });
        return true;
    }

    // ... and follows it after the change. True when a record moved or
    // lost its power.
    _boxPowerCarryApply(snap) {
        if (!snap) return false;
        const r = this._boxPowerFollowPanels();
        return !!(r.moved.length || r.lost.length);
    }

    // The boxes that lost their power when their panel stopped starting (or
    // ending) a run: [{ boxId, box, rec, layer, chained, text }], tray
    // order. `chained`: how many boxes daisy chained after it lost theirs
    // with it.
    boxPowerLost() {
        const store = this.project && this.project.boxPower;
        if (!store || typeof store !== 'object') return [];
        const out = [];
        for (const { box, card } of this.boxPowerBoxes()) {
            const rec = store[box.id];
            if (!rec || !rec.lost || !rec.at) continue;
            if (rec.cardId != null && String(rec.cardId) !== String(card.id)) continue;
            const layer = ((this.project && this.project.layers) || [])
                .find(l => String(l.id) === String(rec.at.layerId)) || null;
            let chained = 0;
            const seen = new Set([box.id]);
            for (let from = box.id, more = true; more;) {
                more = false;
                for (const [id, r] of Object.entries(store)) {
                    if (r && r.at && r.at.kind === 'chain' && r.at.from === from && !seen.has(id)) {
                        seen.add(id);
                        chained++;
                        from = id;
                        more = true;
                        break;
                    }
                }
            }
            const title = this.boxPowerTitle(box);
            const end = rec.at.kind === 'end';
            out.push({ boxId: box.id, box, rec, layer, chained,
                       text: [this._boxPowerLostText(title, end, layer && layer.name),
                              chained ? _tn('The box daisy chained after it lost theirs too.',
                                            'The {n} boxes daisy chained after it lost theirs too.', chained) : '',
                              _t('Power it again from the Power tab.')].filter(Boolean).join(' ') });
        }
        return out;
    }

    // Whether a record that does not stand is kept anyway: a box that lost
    // its power (or one chained after it), still on its card, so the
    // warning names it and powering it again brings its chain back.
    _boxPowerKeptLost(id) {
        const store = this.project && this.project.boxPower;
        const boxes = new Map(this.boxPowerBoxes().map(b => [b.box.id, b]));
        const seen = new Set();
        for (let cur = id; cur && !seen.has(cur);) {
            seen.add(cur);
            const rec = store && store[cur];
            const hit = boxes.get(cur);
            if (!rec || !rec.at || !hit) return false;
            if (rec.cardId != null && String(rec.cardId) !== String(hit.card.id)) return false;
            if (rec.at.kind !== 'chain') return !!rec.lost;
            cur = rec.at.from;
        }
        return false;
    }

    // What a renderBoxPower pass drew on one screen, logged when it
    // changes (each redraw draws the same thing; one line per change).
    _boxPowerLogDrawn(layerId, drawn) {
        const sig = JSON.stringify(drawn);
        const seen = this._boxPowerDrawnLog || (this._boxPowerDrawnLog = new Map());
        if (seen.get(String(layerId)) === sig) return;
        seen.set(String(layerId), sig);
        sendClientLog('box_power_drawn', { layerId, boxes: drawn });
    }

    // Drop the records that no longer stand (a box gone, moved to another
    // card, a chain left without its head). Returns true when it dropped
    // any. Never writes a key onto a project that has none.
    _boxPowerPrune() {
        const store = this.project && this.project.boxPower;
        if (!store || typeof store !== 'object') return false;
        this._boxPowerMemo = null;
        this._boxPowerStandMemo = null;
        this._boxPowerCircuitIdx = null;
        const live = this._boxPowerLive();
        let dropped = false;
        for (const id of Object.keys(store)) {
            if (!live.has(id) && !this._boxPowerKeptLost(id)) { delete store[id]; dropped = true; }
        }
        if (dropped) this._boxPowerMemo = null;
        return dropped;
    }

    // After a box removal or a card change (_processorRequest): the feeds
    // that went with it go in the same undo step, and are persisted.
    _boxPowerAfterTreeEdit() {
        if (!this.project || !this.project.boxPower || !this._processorCatalog) return;
        if (this._boxPowerPrune()) this._persistBoxPower();
        this.boxPowerRefreshTotals();
    }

    _persistBoxPower() {
        if (typeof this._followingHolds === 'function' && this._followingHolds('boxPower')) {
            return Promise.resolve();
        }
        const send = () => fetch('/api/project', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ boxPower: (this.project && this.project.boxPower) || {} }),
        }).catch(() => {});
        // the distros' queue: two quick POSTs must land in order
        this._distroPushQueue = (this._distroPushQueue || Promise.resolve()).then(send);
        return this._distroPushQueue;
    }

    _boxPowerCommit(action, afterGesture = false) {
        this._boxPowerMemo = null;
        this._boxPowerStandMemo = null;
        this._boxPowerCircuitIdx = null;
        this._circuitTailCache = null;
        this.saveState(action);
        this._persistBoxPower();
        if (afterGesture) this._rebuildAfterGesture(() => this.boxPowerRefreshViews());
        else this.boxPowerRefreshViews();
    }

    // Every surface a feed shows on.
    boxPowerRefreshViews() {
        this._boxPowerMemo = null;
        this._boxPowerStandMemo = null;
        if (typeof this.updatePowerCapacityDisplay === 'function') this.updatePowerCapacityDisplay();
        if (typeof this.refreshDistroPanel === 'function') this.refreshDistroPanel();
        if (typeof this.renderHardwareDock === 'function') this.renderHardwareDock();
        if (typeof this.renderProcessorPanel === 'function') this.renderProcessorPanel();
        this.boxPowerRefreshTotals();
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    // The Totals panel takes the boxes' watts and circuits, so every change
    // to a feed redraws it (owner, 2026-12-15: it kept the old figure until
    // a tab change).
    boxPowerRefreshTotals() {
        if (typeof this.refreshTotalsSidebar === 'function') this.refreshTotalsSidebar();
    }

    // ---- the right-click --------------------------------------------------------

    // The box symbol the canvas drew under client point (x, y), or null
    // (canvas-power.js renderBoxPower records each one with its frame).
    _boxPowerSymbolAt(x, y) {
        const r = window.canvasRenderer;
        if (!r || !r.canvas || r.viewMode !== 'power' || !Array.isArray(r._boxPowerHits)) return null;
        const rect = r.canvas.getBoundingClientRect();
        if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return null;
        const px = (x - rect.left) * (r.canvas.width / Math.max(1, rect.width));
        const py = (y - rect.top) * (r.canvas.height / Math.max(1, rect.height));
        for (let i = r._boxPowerHits.length - 1; i >= 0; i--) {
            const h = r._boxPowerHits[i];
            let p;
            try { p = h.inv.transformPoint(new DOMPoint(px, py)); } catch (_) { continue; }
            if (p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h) return h.boxId;
        }
        return null;
    }

    // A box whose panel moved on: what it was powered from.
    _boxPowerLostText(box, end, screen) {
        if (!screen) {
            return end ? _t('Breakout box {box} has no power: the panel it was powered from no longer ends a circuit.', { box })
                : _t('Breakout box {box} has no power: the panel it was powered from no longer starts a circuit.', { box });
        }
        return end
            ? _t('Breakout box {box} has no power: the panel it was powered from no longer ends a circuit on {screen}.', { box, screen })
            : _t('Breakout box {box} has no power: the panel it was powered from no longer starts a circuit on {screen}.', { box, screen });
    }

    // One power slot: a submenu of the show's boxes for spot `at`. `intro`
    // gives each entry's tip its first sentence, from the box.
    _boxPowerSlot(label, at, intro) {
        const offered = this.boxPowerOffered();
        const here = this._boxPowerAtSpot(at);
        const entries = offered.map(({ box }) => {
            const title = this.boxPowerTitle(box);
            const now = this.boxPowerOf(box.id);
            if (here && here.box.id === box.id) {
                return { label: _t('{box} (here now)', { box: title }), disabled: true,
                title: _t('{box} is powered from here already.', { box: title }) };
            }
            if (here) {
                return { label: title, disabled: true,
                         title: _t('{box} is powered from here already. Daisy chain to it, or remove it first.',
                                   { box: this.boxPowerTitle(here.box) }) };
            }
            return {
                label: now ? _t('{box} (now on {place})', { box: title, place: this.boxPowerWhereText(now) }) : title,
                title: [intro(box),
                    now ? _t('It comes off {place}, its cable and length with it.', { place: this.boxPowerWhereText(now) }) : '',
                    _t('Its watts count on the circuit. One undoable step.')].filter(Boolean).join(' '),
                run: () => this.setBoxPower(box.id, at),
            };
        });
        if (!entries.length) {
            entries.push({ label: _t('No breakout boxes'), disabled: true,
            title: _t('No CVT or XD box in the show lists a power figure. Add one to a processor card in the Data tray first.') });
        }
        return { label, entries };
    }

    // The items for a powered box (its symbol on the canvas, or the box in
    // the Data tray): remove its power, and daisy chain on from it.
    _boxPowerBoxItems(boxId) {
        const e = this.boxPowerOf(boxId);
        // a box that lost its power: its record can still be taken away
        const lost = !e ? this.boxPowerLost().find(x => x.boxId === boxId) : null;
        if (lost) {
            return { slots: [], items: [{
                label: _t('Remove breakout box power'),
                title: lost.rec.at.kind === 'end'
                    ? _t('{box} has no power since its panel stopped ending a circuit. This takes its feed away for good, its cable and '
                        + 'length with it. One undoable step.', { box: this.boxPowerTitle(lost.box) })
                    : _t('{box} has no power since its panel stopped starting a circuit. This takes its feed away for good, its cable and '
                        + 'length with it. One undoable step.', { box: this.boxPowerTitle(lost.box) }),
                run: () => this.removeBoxPower(boxId),
            }] };
        }
        if (!e) return { slots: [], items: [] };
        const title = this.boxPowerTitle(e.box);
        const chained = e.at.kind === 'chain';
        const after = this.boxPowerChain(this.boxPowerHead(boxId).box.id);
        const at = after.findIndex(x => x.box.id === boxId);
        const tail = at >= 0 ? after.length - at - 1 : 0;
        const items = [{
            label: chained ? _t('Remove daisy chain') : _t('Remove breakout box power'),
            title: [_t('{box} stops getting power from {place}; its cable and length go with it.',
                       { box: title, place: this.boxPowerWhereText(e) }),
                tail ? _tn('The box chained after it lose power too.', 'The {n} boxes chained after it lose power too.', tail) : '',
                _t('One undoable step.')].filter(Boolean).join(' '),
            run: () => this.removeBoxPower(boxId),
        }];
        const slots = [];
        // The next box goes on the END of the chain, whichever box of it was
        // clicked (owner, 2026-12-15): four are chained from one spot.
        const last = after.length ? after[after.length - 1] : e;
        if (this.boxPowerHasThru(last.box)) {
            const lastTitle = this.boxPowerTitle(last.box);
            const inChain = new Set([boxId, ...after.map(x => x.box.id)]);
            const entries = this.boxPowerOffered()
                .filter(b => !inChain.has(b.box.id) && this.boxPowerHasThru(b.box))
                .map(({ box }) => {
                    const name = this.boxPowerTitle(box);
                    const now = this.boxPowerOf(box.id);
                    return {
                        label: now ? _t('{box} (now on {place})', { box: name, place: this.boxPowerWhereText(now) }) : name,
                        title: [_t("A TRUE1 jumper from {from}'s thru to {box}.", { from: lastTitle, box: name }),
                            now ? _t('It comes off {place}.', { place: this.boxPowerWhereText(now) }) : '',
                            _t('One undoable step.')].filter(Boolean).join(' '),
                        run: () => this.chainBoxPower(last.box.id, box.id),
                    };
                });
            if (!entries.length) {
                entries.push({ label: _t('No other XD or XD-T'), disabled: true,
                title: _t('Only an XD or an XD-T has the TRUE1 thru a daisy chain needs.') });
            }
            slots.push({ label: last.box.id === boxId ? _t('Daisy chain to') : _t('Daisy chain after {box}', { box: lastTitle }),
                         entries });
        }
        return { slots, items };
    }

    // Whether output `number` of `d` is offered to power a box straight off
    // the distro (owner, 2026-11-19): a direct output, or an output whose
    // multi already runs to a screen (its spare circuits). Never an output
    // with nothing on it, nor a multi that runs nowhere. The circuit itself
    // being free is the caller's check.
    boxPowerDistroOffered(d, number) {
        if (!d) return false;
        const fb = typeof this.faceBox === 'function' ? this.faceBox(d, number) : null;
        if (fb && fb.kind === 'direct') return true;
        const multis = typeof this._distroMultiNumbers === 'function'
            ? (this._distroMultiNumbers(d.id).get(Number(number)) || []) : [];
        const layers = (this.project && this.project.layers) || [];
        return multis.some(m => m.legs > 0 && layers.some(l => String(l.id) === String(m.layerId)
            && (l.type || 'screen') === 'screen'));
    }

    // The right-click's box-power items at client point (x, y):
    //   { slots: [{ label, entries }], items: [{ label, title, run }] }
    // or null where none apply. On the Power tab canvas: a box symbol, or a
    // circuit's first cabinet (its tag sits there: start and end) or its
    // last (end), and on a shared circuit those of every run. In the tray: a free circuit
    // or output chip, or a box.
    _prepareBoxPowerMenu(x, y) {
        if (!this.project) return null;
        const under = document.elementFromPoint(x, y);
        const inDock = !!(under && under.closest && under.closest('#hardware-dock'));
        const out = { slots: [], items: [] };
        const add = (part) => { out.slots.push(...part.slots); out.items.push(...part.items); };
        if (inDock) {
            const payload = typeof this._dockChipPayload === 'function' ? this._dockChipPayload(under) : null;
            if (!payload) return null;
            if (payload.type === 'box' && payload.boxId) add(this._boxPowerBoxItems(payload.boxId));
            if (payload.type === 'tail') {
                const d = this.getDistros().find(z => String(z.id) === String(payload.distroId));
                if (!d) return null;
                const number = parseInt(payload.number, 10);
                const tail = parseInt(payload.tail, 10) || 1;
                const fed = this.boxPowerAtTail(d, number, tail);
                if (fed) add(this._boxPowerBoxItems(fed.head.box.id));
                const held = this._dockTailHolder(d.id, number, tail)
                    || (typeof this._facePairedHolders === 'function' && this._facePairedHolders(d, number, tail).length);
                if (!held && !fed) {
                    const fb = typeof this.faceBox === 'function' ? this.faceBox(d, number) : null;
                    const where = fb && fb.kind === 'direct'
                        ? this.distroBoxName(d, number) : _t('{output} circuit {n}', { output: this.distroBoxName(d, number), n: tail });
                    if (this.boxPowerDistroOffered(d, number)) {
                        out.slots.push(this._boxPowerSlot(_t('Power a breakout box from {output}', { output: where }),
                            { kind: 'distro', distroId: d.id, number, tail },
                            (box) => _t('{output} feeds, by itself, {box}.', { output: where, box: this.boxPowerTitle(box) })));
                    } else {
                        out.items.push({ label: _t('Power a breakout box from {output}', { output: where }), disabled: true,
                        title: _t('A breakout box takes a direct output, or a spare circuit of a multi that already runs to a screen. '
                            + 'Nothing runs from {output} yet.', { output: this.distroBoxName(d, number) }) });
                    }
                }
            }
            return out.slots.length || out.items.length ? out : null;
        }
        const renderer = window.canvasRenderer;
        if (!renderer || !renderer.canvas || renderer.viewMode !== 'power') return null;
        const sym = this._boxPowerSymbolAt(x, y);
        if (sym) {
            add(this._boxPowerBoxItems(sym));
            return out.slots.length || out.items.length ? out : null;
        }
        const rect = renderer.canvas.getBoundingClientRect();
        if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return null;
        const worldY = ((y - rect.top) - renderer.panY) / renderer.zoom;
        const worldX = renderer._unmirrorWorldX(((x - rect.left) - renderer.panX) / renderer.zoom, worldY);
        const hit = renderer.getPanelAt(worldX, worldY);
        if (!hit) return null;
        const layer = (this.project.layers || []).find(l => l.id === hit.layerId);
        const circuit = layer ? renderer._powerCircuitForPanel(layer, hit.panel) : null;
        if (!circuit || !circuit.owner) return null;
        const owner = circuit.owner;
        const c = this.screenCircuits(owner).find(z => Number(z.num) === Number(circuit.circuitNum));
        if (!c || !(c.panels || []).length) return null;
        // A circuit shared by a 2fer (or wider) starts at the first panel of
        // each of its runs: a box there is at the circuit's start, ahead of
        // its splitter (owner, 2026-11-19). And each run ends at a last
        // panel of its own, a box there on that run (owner, 2026-12-15).
        const key = this.getScopedPanelKey(hit.layerId, hit.panel);
        const runs = this._boxPowerRunsOf(owner, c);
        const at = runs.findIndex(r => r.head === key || r.tail === key);
        if (at < 0) return null;
        const run = runs[at];
        const first = run.head === key;
        const label = this.getPowerCircuitLabel(owner, c.num);
        const spot = (kind) => ({ kind, layerId: owner.id, circuit: c.num });
        const ways = Array.isArray(c.runIds) && c.runIds.length > 1 ? c.runIds.length : 1;
        if (first) {
            const plug = this.panelInput((c.layers && c.layers[0]) || owner).name;
            out.slots.push(this._boxPowerSlot(_t('Power a breakout box at the start of {circuit}', { circuit: label }), spot('start'),
                (box) => (ways > 1
                    ? _t("A {plug} 2fer at the head of {circuit}: one leg to {box}, the other to {circuit}'s {ways}fer. The 2fer goes on the pull sheet.",
                         { plug, circuit: label, box: this.boxPowerTitle(box), ways })
                    : _t('A {plug} 2fer at the head of {circuit}: one leg to {box}, the other to its panels. The 2fer goes on the pull sheet.',
                         { plug, circuit: label, box: this.boxPowerTitle(box) }))));
        }
        out.slots.push(this._boxPowerSlot(_t('Power a breakout box at the end of {circuit}', { circuit: label }),
            { ...spot('end'), panel: run.tail },
            (box) => (runs.length > 1
                ? _t('The power out of the last panel of run {n} of {circuit} jumps to {box}.',
                     { n: at + 1, circuit: label, box: this.boxPowerTitle(box) })
                : _t("The power out of {circuit}'s last panel jumps to {box}.", { circuit: label, box: this.boxPowerTitle(box) }))));
        // the boxes already on this circuit's ends, to take off
        for (const p of this.boxPowerOnCircuit(owner, c.num)) {
            if (p.at.kind === 'end' ? this._boxPowerEndKey(p.head) !== run.tail : !first) continue;
            add(this._boxPowerBoxItems(p.head.box.id));
        }
        return out.slots.length || out.items.length ? out : null;
    }

    // ---- the gear: Power in ----------------------------------------------------

    // The box gear's "Power in" block: where it is fed, its cable and
    // length (the chain link's TRUE1 on a chained box). Null for an
    // unpowered box, or one with no power figure in the catalog.
    boxPowerGearBlock(box) {
        const e = this.boxPowerOf(box && box.id);
        if (!e) return null;
        const wrap = document.createElement('div');
        wrap.className = 'hw-box-power';
        wrap.dataset.lrdBoxPower = box.id;
        const head = document.createElement('div');
        head.className = 'hw-pop-head';
        head.textContent = _t('Power in');
        wrap.appendChild(head);
        const where = document.createElement('div');
        where.className = 'hw-box-power-where';
        const p = this._boxPowerPlacementOf(box.id);
        const watts = p ? this.boxPowerWattsAt(this.boxPowerSpec(box), p.volts) : null;
        const place = this.boxPowerWhereText(e);
        where.textContent = watts != null ? _t('From {place} · {watts} W', { place, watts: Math.round(watts) })
            : _t('From {place} · no power figure', { place });
        wrap.appendChild(where);
        // at a circuit's start: how it is wired in, on its 2fer (the head
        // of a daisy chain only; the boxes after it hang off its thru)
        const wiring = p && p.head.box.id === box.id ? this.boxPowerStartWiring(p) : null;
        if (wiring) {
            const how = document.createElement('div');
            how.className = 'hw-box-power-where hw-box-power-wiring';
            how.textContent = wiring.line;
            wrap.appendChild(how);
        }
        const row = document.createElement('div');
        row.className = 'hw-box-power-row';
        const sel = document.createElement('select');
        sel.className = 'hw-box-power-cable';
        const opts = this.boxPowerCableOptions(box, e.at.kind === 'chain');
        const cur = this.boxPowerCable(box.id);
        opts.forEach(o => {
            const op = document.createElement('option');
            op.value = o.id;
            op.textContent = o.name;
            if (cur && cur.id === o.id) op.selected = true;
            sel.appendChild(op);
        });
        sel.disabled = opts.length < 2;
        sel.title = _t("The cable to the box's power inlet.");
        sel.addEventListener('change', () => this.setBoxPowerCable(box.id, { cable: sel.value }));
        row.appendChild(sel);
        const len = document.createElement('input');
        len.type = 'text';
        len.className = 'hw-box-power-ft';
        len.placeholder = this.cableUnit() === 'm' ? '3' : '10';
        len.value = this.boxPowerLengthValue(cur);
        len.title = this.boxPowerLengthTitle(cur);
        const commit = () => this.setBoxPowerCable(box.id, { ft: len.value });
        len.addEventListener('change', commit);
        row.appendChild(len);
        const unit = document.createElement('span');
        unit.className = 'hw-box-power-unit';
        unit.textContent = this.cableUnitAbbr();
        row.appendChild(unit);
        wrap.appendChild(row);
        return wrap;
    }
}

for (const k of Object.getOwnPropertyNames(_BoxPower.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_BoxPower.prototype, k));
    }
}
