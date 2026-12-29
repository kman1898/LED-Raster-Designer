// app-replan-multis: a power change that re-plans a screen's circuits
// unplugs the circuits it changed (owner, 2026-12-01). Attached to
// LEDRasterApp.prototype like every feature module.
//
// THE RULING. "When I change the power value ... my multis changed distro
// order. If the ports change like that they should be clearing, right?"
// Then, the same day: "Only remove circuits it touches." When a change
// re-plans a plugged screen's automatic circuits, only the circuits whose
// cabinets changed are cleared:
//   * they come out of their multi: off the distro, their names back to the
//     template (S1-1 ...), their cable lengths wiped;
//   * every circuit left as it was keeps its multi, its distro box and
//     socket, its number, its name and its cable;
//   * a multi whose circuits all changed comes off its distro; one with
//     some untouched circuits stays plugged where it is;
//   * the screen's own V/H jumpers, and the 2fer and share groups, stay;
//   * one toast names the circuits, every screen in one message.
// Only the amps changing (every circuit keeping its cabinets) clears
// nothing, and nor does a renumber that keeps every circuit's cabinets.
// The triggers are whatever re-plans automatic circuits: panel watts, the
// circuit size, splitters, the voltage, cabinets added or taken away,
// Organized or Max Capacity, 2fer packing, the 2fer and 3fer Screen verbs.
//
// A CIRCUIT LEAVING THE MIDDLE OF A MULTI is taken out the way Unplug
// circuit takes one out (_socaReleaseCircuit): the circuits before it stay
// on the multi, keeping its name, home run, box and number, and the
// circuits after it stay on the SAME box as a second part, each on the
// socket it had. The freed socket stays free; nothing moves up into it.
// Several changed circuits cut the multi the same way, at each one, and a
// part that now crosses the box grid (six circuits, three on an L21-30)
// is two parts on the one box. A part on a box shared with another part
// holds its number as a pin, the shape Unplug circuit leaves. The changed
// circuits sit unplugged in between, waiting to be plugged in again.
//
// HOW A RE-PLAN IS SEEN. Every history entry records, for each screen with
// a multi plugged in, each circuit's cabinets, label, multi and socket and
// each multi's distro, number and name (_replanRecord, after the entry is
// taken). The next entry's saveState compares the live screen with that
// record before its own snapshot (_replanClearMultis), so the clear is part
// of the change's own undo step: one undo puts back the change and the
// multis together. A circuit is the SET of cabinets it holds, so a walk that
// only reorders cabinets within a circuit leaves it untouched.
//
// NEVER CLEARED:
//   * a locked screen; and when unplugging would repack a locked member of
//     the wall or re-deal a locked screen's shared box, nothing is unplugged
//     and the locked error says why;
//   * a screen whose circuits are drawn by hand (custom power), and a
//     circuit taken over with Alt and still drawn by hand: a 2fer or 3fer
//     Screen deals around it, and it keeps its seat;
//   * a change that draws circuits by hand: an Alt override, a redraw and
//     its end, a return to auto, a custom path. The 2fer and 3fer Screen
//     verbs are re-plans although they put an unchanged take-over back to
//     automatic first;
//   * a change to the multis or the distros themselves (plugging,
//     unplugging, numbering, a distro's breakers or system): those re-pack
//     circuits by design, and the plugging is the change;
//   * a screen the change did not touch (its wall and the screens its
//     drawn paths reach), so nothing recorded long ago is acted on;
//   * opening a show, an undo or redo, another page's change: a record is
//     compared only with the project it was taken on.
import { LEDRasterApp, FOLLOWING } from './app-core.js';
import { sendClientLog } from './helpers.js';

const SOCA_STORES = ['powerSocaDistro', 'powerSocaNumber', 'powerSocaPhasePos',
                     'powerSocaPhaseOffset', 'powerSocaNames', 'powerSocaLengths'];
// what a hand-drawn circuit is stored in
// (and what a Clear Circuits left to draw by hand, app-clear-runs.js)
const HAND_FIELDS = ['powerCustomPaths', 'powerCustomOverrides', 'powerCustomIndex', 'powerCleared'];
// what a clear writes, sent with the clear
const CLEAR_FIELDS = SOCA_STORES.concat(['powerSocaSplits', 'powerLabelOverrides',
                                         'powerCircuitCables']);
// the verbs that deal the whole screen's circuits again
const BATCH_DEAL = /^\d+fer Screen$/;

class _ReplanMultis {
    // A screen with at least one multi on a distro.
    _replanPlugged(layer) {
        return !!layer && (layer.type || 'screen') === 'screen'
            && Object.values(layer.powerSocaDistro || {}).some(Boolean);
    }

    // One circuit's cabinets as a key: the sorted keys of its cabinets.
    _replanCircuitKey(layer, c) {
        return (c.panels || []).map((p, i) => (p
            ? this.getScopedPanelKey(((c.layers && c.layers[i]) || layer).id, p) : ''))
            .filter(Boolean).sort().join(' ');
    }

    // The screen's circuits as cabinets, in walk order: [{ key, num }], and
    // the whole screen as the sorted list of keys.
    _replanCircuits(layer) {
        const list = (this.screenCircuits(layer) || [])
            .map(c => ({ key: this._replanCircuitKey(layer, c), num: c.num }));
        return { list, sig: list.map(c => c.key).sort().join('|') };
    }

    // The record the entry just taken carries: per plugged screen, every
    // circuit (cabinets, number, label, multi, socket) and every multi
    // (distro, number, pinned, name, sockets). Run after every saveState's
    // _takeStep, on the project the entry holds.
    _replanRecord() {
        if (!Array.isArray(this.history) || this.historyIndex < 0) return;
        const tip = this.history[this.historyIndex];
        if (!tip || !this.project) return;
        tip.replan = this._replanRead();
        // the show it was taken on: a record is compared only with that
        // show, never one an open, a reload or another page put in its place
        tip.replanProject = this.project;
        // taken with a circuit redraw open: the plan it holds sets the
        // redraw's cabinets aside, and the change that ends the redraw is
        // drawing by hand, never a re-plan
        tip.replanRedraw = !!this._overrideEditing;
    }

    // The record itself, read off the show as it is now. `all`: every
    // screen, plugged in or not and drawn by hand too, each circuit known by
    // its cabinets alone - what a copied cable pattern compares with
    // (app-cable-copy.js), which replaces a circuit drawn by hand like any
    // other.
    _replanRead(all = false) {
        const out = new Map();
        for (const l of (this.project.layers || [])) {
            if (all ? (!l || (l.type || 'screen') !== 'screen')
                : (!this._replanPlugged(l) || this.isCustomPower(l))) continue;
            const { list, sig } = this._replanCircuits(l);
            const multis = {};
            const seat = new Map();
            for (const rec of this._powerNaming(l).socas.values()) {
                multis[rec.index] = {
                    distroId: rec.distroId || null, number: rec.number,
                    pinned: !!rec.pinned, name: rec.name,
                    positions: Array.isArray(rec.positions) ? rec.positions.slice() : null,
                };
                rec.circuits.forEach((num, i) => seat.set(num, {
                    multi: rec.index,
                    tail: Array.isArray(rec.positions) ? rec.positions[i] : i + 1,
                }));
            }
            const circuits = list.map(c => ({
                key: c.key, num: c.num,
                label: this.getPowerCircuitLabel(l, c.num),
                hand: !all && this.isRunOverridden(l, 'power', c.num),
                ...(seat.get(c.num) || { multi: null, tail: null }),
            }));
            out.set(l.id, { sig, circuits, multis });
        }
        return out;
    }

    // Undo and redo put the entry's own show back as a new object: its
    // record describes it, so it stands for it (app-history undo, redo).
    _replanAdopt() {
        const tip = Array.isArray(this.history) ? this.history[this.historyIndex] : null;
        if (tip && tip.replan instanceof Map) tip.replanProject = this.project;
    }

    // Did the change between the entry `tip` and now touch `layers`?
    // `pick` narrows each screen to some fields; none compares it whole.
    _replanTouched(tip, layers, pick = null) {
        const was = new Map(((tip.project && tip.project.layers) || []).map(l => [l.id, l]));
        const text = (l) => {
            if (!l) return 'null';
            if (!pick) return JSON.stringify(l, this._snapshotReplacer);
            const o = {};
            pick.forEach(k => { o[k] = l[k] === undefined ? null : l[k]; });
            o.custom = l.powerFlowPattern === 'custom';
            return JSON.stringify(o);
        };
        return layers.some(l => text(was.get(l.id)) !== text(l));
    }

    // The distros as the change found them and leaves them, less the held
    // multi numbers (the commit writes those on every entry).
    _replanDistrosText(distros) {
        return JSON.stringify((distros || []).map(d => {
            if (!d || typeof d !== 'object') return d;
            const { multiNumbers, ...rest } = d;
            return rest;
        }));
    }

    // Called by saveState before the multi numbers are committed and the
    // entry is taken: unplug the circuits the change re-planned, on every
    // screen it re-planned. Returns the screens written.
    _replanClearMultis(action) {
        // a copied cable pattern has done this itself (app-cable-copy.js)
        if (this._replanDone) return [];
        // the screens the last change cleared (_cableCarrySay reads them)
        this._replanCleared = [];
        if (!Array.isArray(this.history) || this.historyIndex < 0 || !this.project) return [];
        if (FOLLOWING.depth > 0) return [];
        const batch = BATCH_DEAL.test(String(action || ''));
        // a circuit redraw open is drawing by hand
        if (this._overrideEditing && !batch) return [];
        const tip = this.history[this.historyIndex];
        const rec = tip && tip.replan;
        if (!(rec instanceof Map) || !rec.size) return [];
        // A record is compared only with the project it was taken on (undo
        // and redo re-stamp theirs, _replanAdopt). Opening a show resets
        // history on the show going away, and the open's own repairs can
        // commit before the new show's reset; another page's open or undo
        // puts a new project in place with no entry here. Neither is read
        // against the old record, so opening clears nothing. A change that
        // itself swaps the project in (a group change, a screen deleted, a
        // canvas added) is not compared either: it records afresh.
        if (tip.replanProject !== this.project) return [];
        // the end of a redraw is drawing by hand
        if (tip.replanRedraw && !batch) return [];
        const distrosSame = this._replanDistrosText(tip.project && tip.project.distros)
            === this._replanDistrosText(this.project.distros);
        if (!distrosSame) return [];
        const hits = [];
        for (const l of (this.project.layers || [])) {
            const was = rec.get(l.id);
            if (!was || !this._replanPlugged(l) || this.isCustomPower(l)) continue;
            if (this._layerLocked(l)) continue;
            const scope = this._cableCarryScope([l]);
            if (!this._replanTouched(tip, scope)) continue;
            if (!batch && this._replanTouched(tip, scope, HAND_FIELDS)) continue;
            if (this._replanTouched(tip, [l], ['powerSocaDistro', 'powerSocaNumber'])) continue;
            const now = this._replanCircuits(l);
            // the same circuits, at most renumbered: nothing to unplug
            if (now.sig === was.sig) continue;
            hits.push({ layer: l, was, now });
        }
        if (!hits.length) return [];
        return this._replanStrip(hits, tip, action);
    }

    // Take the changed circuits of each hit screen out of their multis and
    // seat every untouched one where it was. No history entry of its own:
    // the caller's saveState takes the change and the clear as one.
    _replanStrip(hits, tip, action) {
        const was = new Map(((tip.project && tip.project.layers) || []).map(l => [l.id, l]));
        const recs = tip.replan;
        // A locked screen never changes: one the clear would repack (a
        // member of the wall, whose packing % follows its distros) or re-deal
        // (a multi box it shares) keeps everything, so nothing is unplugged,
        // and the error says why, as Clear multis says it (_repackTrial).
        const shared = this._repackTrial(hits.map(h => h.layer), (screens, why) => {
            sendClientLog('replan_clear_held', { action, why, screens: screens.map(s => s.id) },
                { area: 'power', level: 'warn',
                  msg: `Circuits changed on ${hits.map(h => h.layer.name).join(', ')}, but they `
                     + `stay plugged in: unplugging them would change locked screen `
                     + `${screens.map(s => s.name).join(', ')} (${why})` });
            this._showLockedError(screens, why);
        });
        const pullBefore = this._pullLiveRowKeys();
        const touched = new Set();
        hits.forEach(h => {
            this._replanBoxesHold(h, recs).forEach(l => touched.add(l));
            this._replanSeat(h, was.get(h.layer.id) || {});
            touched.add(h.layer);
        });
        this._circuitTailCache = null;
        if (shared()) return [];
        this._dropPullEditsGoneWith(pullBefore);
        const label = (id) => {
            const d = this.getDistros().find(x => x.id === id);
            return d ? this.distroLabel(d) : String(id);
        };
        hits.forEach(h => {
            const l = h.layer;
            sendClientLog('replan_cleared_multis', {
                action, id: l.id, name: l.name,
                circuits: h.gone.map(c => c.label),
                multis: h.goneMultis, distros: h.goneDistros,
                kept: h.kept, circuitsBefore: h.was.circuits.length, circuitsAfter: h.now.list.length,
            }, { area: 'power',
                 msg: `Circuits unplugged on ${l.name} (#${l.id}) on ${action || 'a change'}: `
                    + (h.gone.length
                        ? `${h.gone.map(c => c.label).join(', ')} from `
                          + `${h.goneMultis.join(', ')} (${h.goneDistros.map(label).join(', ')})`
                        : 'none')
                    + `; ${h.kept} kept their seats; ${h.was.circuits.length} to `
                    + `${h.now.list.length} circuits` });
        });
        touched.forEach(l => {
            const body = {};
            CLEAR_FIELDS.forEach(f => { if (l[f] !== undefined) body[f] = l[f]; });
            this._putLayer(l.id, body);
        });
        this._replanSay(hits);
        this._restateNaming();
        this._replanCleared = hits.filter(h => h.gone.length).map(h => h.layer);
        return [...touched];
    }

    // Another screen on a box this screen's multis are on keeps the
    // sockets and number it showed before the change, as every join and
    // split freezes them (_materializeSocaBox), read off its own record.
    _replanBoxesHold(h, recs) {
        const out = [];
        const boxes = new Set(Object.values(h.was.multis)
            .filter(m => m.distroId).map(m => `${m.distroId}|${m.number}`));
        if (!boxes.size) return out;
        for (const l of (this.project.layers || [])) {
            if (l === h.layer || this._layerLocked(l)) continue;
            const r = recs.get(l.id);
            if (!r) continue;
            Object.entries(r.multis).forEach(([idx, m]) => {
                if (!m.distroId || !boxes.has(`${m.distroId}|${m.number}`)) return;
                if (!m.pinned) {
                    (l.powerSocaNumber || (l.powerSocaNumber = {}))[idx] = m.number;
                    if (!out.includes(l)) out.push(l);
                }
                const store = l.powerSocaPhasePos || (l.powerSocaPhasePos = {});
                if (Array.isArray(store[idx]) || !this._replanFan(l, Number(idx), m.positions)) return;
                store[idx] = m.positions.slice();
                if (!out.includes(l)) out.push(l);
            });
        }
        return out;
    }

    // A set of sockets worth holding: distinct, whole, on the box.
    _replanFan(layer, idx, pos) {
        const cap = this.socaBoxSize(layer, idx);
        return Array.isArray(pos) && pos.length > 0
            && pos.every(p => Number.isInteger(p) && p >= 1 && p <= cap)
            && new Set(pos).size === pos.length;
    }

    // Seat one screen's circuits after the change. `old` is the screen as
    // the entry before the change holds it (its stores, by the old multi
    // indexes and circuit numbers). Fills h.gone, h.goneMultis,
    // h.goneDistros and h.kept.
    _replanSeat(h, old) {
        const l = h.layer;
        const before = h.was.circuits;
        const byKey = new Map(before.filter(c => c.key).map(c => [c.key, c]));
        const handByNum = new Map(before.filter(c => c.hand).map(c => [c.num, c]));
        // each circuit now, and the one it was: the same cabinets, or the
        // same number for a circuit drawn by hand
        const now = h.now.list.map(c => {
            const hand = this.isRunOverridden(l, 'power', c.num);
            const from = (c.key && byKey.get(c.key)) || (hand ? handByNum.get(c.num) : null) || null;
            return { ...c, hand, from };
        });
        const kept = new Set(now.filter(c => c.from).map(c => c.from));
        h.gone = before.filter(c => !kept.has(c) && c.multi != null
            && (h.was.multis[c.multi] || {}).distroId);
        h.goneMultis = [...new Set(h.gone.map(c => h.was.multis[c.multi].name))];
        h.goneDistros = [...new Set(h.gone.map(c => h.was.multis[c.multi].distroId))];
        h.kept = now.filter(c => c.from && c.from.multi != null
            && (h.was.multis[c.from.multi] || {}).distroId).length;
        // A cut wherever the multi a circuit sits in changes along the walk:
        // a changed circuit beside an untouched one, or two untouched ones
        // from different multis. The box grid cuts the rest.
        const group = (c) => (c.from && c.from.multi != null ? `m${c.from.multi}` : 'free');
        const count = now.length;
        const points = [];
        for (let o = 1; o < count; o++) {
            if (group(now[o - 1]) !== group(now[o])) points.push(o);
        }
        // the held numbers follow nothing: this screen's are set again below
        this._rekeyMultiHolds(l, () => null);
        SOCA_STORES.forEach(f => { l[f] = {}; });
        l.powerSocaSplits = this._socaSplitPoints({ powerSocaSplits: points }, count);
        const segs = this._socaSegments(l, count);
        // the parts each old multi's untouched circuits make now
        const parts = new Map();
        segs.forEach(s => {
            const first = now[s.start - 1];
            if (!first || !first.from || first.from.multi == null) return;
            const m = first.from.multi;
            (parts.get(m) || parts.set(m, []).get(m)).push(s);
        });
        const put = (f, i, v) => { if (v !== undefined && v !== null && v !== '') l[f][i] = v; };
        for (const [m, list] of parts) {
            const info = h.was.multis[m] || {};
            const oldOf = (s) => now.slice(s.start - 1, s.end).map(c => c.from);
            const whole = list.length === 1 && (() => {
                const had = before.filter(c => c.multi === m);
                const got = oldOf(list[0]);
                return had.length === got.length && had.every((c, i) => c === got[i]);
            })();
            const typed = (old.powerSocaNames || {})[m];
            list.forEach((s, k) => {
                const i = s.index;
                put('powerSocaNames', i, typed);
                if (k === 0) put('powerSocaLengths', i, (old.powerSocaLengths || {})[m]);
                if (info.distroId) {
                    l.powerSocaDistro[i] = info.distroId;
                    // one part keeps the number the way it had it; parts
                    // sharing one box hold it as a pin, as Unplug circuit
                    // leaves them
                    if (info.pinned || list.length > 1) l.powerSocaNumber[i] = info.number;
                    else this._holdMultiNumber(l, i, info.distroId, info.number);
                }
                if (whole) {
                    put('powerSocaPhasePos', i, (old.powerSocaPhasePos || {})[m]);
                    put('powerSocaPhaseOffset', i, (old.powerSocaPhaseOffset || {})[m]);
                } else {
                    const pos = oldOf(s).map(c => c.tail);
                    if (this._replanFan(l, i, pos)) l.powerSocaPhasePos[i] = pos;
                }
            });
        }
        // Each untouched circuit keeps its cable and its typed label under
        // its number now; a changed circuit's go.
        const carry = (field) => {
            const from = old[field] || {};
            const store = l[field] || (l[field] = {});
            Object.keys(store).forEach(k => { delete store[k]; });
            now.forEach(c => {
                if (c.from && from[c.from.num] !== undefined) {
                    store[c.num] = JSON.parse(JSON.stringify(from[c.from.num]));
                }
            });
        };
        carry('powerCircuitCables');
        carry('powerLabelOverrides');
        this._circuitTailCache = null;
    }

    // One toast for every screen at once, naming the circuits unplugged.
    _replanSay(hits) {
        if (typeof this._toast !== 'function') return;
        const names = (xs) => (xs.length > 8
            ? _t('{names} and {n} more', { names: xs.slice(0, 8).join(', '), n: xs.length - 8 }) : _tList(xs));
        let total = 0;
        const parts = hits.filter(h => h.gone.length).map(h => {
            const screen = h.layer.name || _t('Screen');
            const labels = h.gone.map(c => c.label);
            total += labels.length;
            const from = _tList(h.goneMultis);
            if (labels.length === 1) {
                return _t('{screen}: circuit {circuit} changed, so it was unplugged from {multi}.', { screen, circuit: labels[0], multi: from });
            }
            if (!h.kept) {
                return _t('{screen}: all {n} of its circuits changed, so they were unplugged from {multi}.',
                    { screen, n: labels.length, multi: from });
            }
            return _t('{screen}: circuits {circuits} changed, so they were unplugged from {multi}.',
                { screen, circuits: names(labels), multi: from });
        });
        if (!parts.length) return;
        this._toast(`${parts.join(' ')} ${total === 1 ? _t('Plug it back in.') : _t('Plug them back in.')}`, false, 9000);
    }
}

for (const k of Object.getOwnPropertyNames(_ReplanMultis.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_ReplanMultis.prototype, k));
    }
}
