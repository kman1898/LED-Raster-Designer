// app-phase-balance: the 3-phase balancing engine for LEDRasterApp - the
// search over partly-filled multis, the suggest/apply pair, the Balance
// dialog and the phasing help sheet. It also owns the phasing schemes,
// leg phasors and per-soca circuit positions / phase offsets the engine
// and the distro panel both read.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

// The exhaustive search's ceiling, in arrangements - the product of every
// partly-filled multi's tail subsets on one distro. A multi has at most
// C(6,3) = 20 subsets and the largest real distro measured 540
// arrangements, so this is far past anything a show builds; past it the
// search falls back to a bounded descent and the dialog says its answer
// is the best FOUND, not the best there is.
const BALANCE_EXHAUSTIVE_CAP = 50000;
// What is not worth an unplug: of the arrangements no further than
// BALANCE_GAIN_PCT and BALANCE_GAIN_A from the best, the one that moves the
// fewest plugs is offered, then the one that moves the fewest screen
// circuits (owner, 2026-12-16).
// Past that ceiling, arrangements that put the same amps on every leg are
// counted once (_balanceMergedSearch), and all of them are still covered as
// long as no more than this many different loads are left to carry on with.
const BALANCE_MERGED_LOADS = 12000;
// Two scores within these are a tie: imbalance in points, busiest leg in
// amps. Ties keep the arrangement found first, and the current one is
// always tried first.
const BALANCE_TIE_PCT = 1e-7;
const BALANCE_TIE_A = 1e-6;
// What a result must beat to be offered at all: a hundredth of a point of
// imbalance, or (at equal imbalance) a thousandth of an amp off the
// busiest leg. Anything smaller is rounding, not a better arrangement.
const BALANCE_GAIN_PCT = 0.01;
const BALANCE_GAIN_A = 0.001;

class _PhaseBalance {

    // Every PARTLY-FILLED multi that lands on a 3-phase distro, with the
    // tail set it currently occupies. The unit of balancing is the multi,
    // so this is what the balancer searches over. Full multis are excluded:
    // under the wall-order rule the only lever is WHICH tails a multi uses,
    // and a 6-circuit multi uses all six - there is nothing to choose.
    //
    // `distroId` scopes the walk to one distro. Balancing is per distro now
    // (each Balance button lives on its distro's row): legs never interact
    // across services, so a show-wide pass was only ever N independent
    // problems solved at once - and it moved multis on distros the user was
    // not looking at. No argument keeps the show-wide walk for the callers
    // that genuinely want every distro (clearPhaseBalance's preview, tests).
    //
    // Each target carries `fromFlat` - the tail every circuit sits on NOW,
    // in walk order - and `circuits`, the plan records the leg math books
    // them from. A target on a LOCKED screen (any member of a shared box)
    // is flagged `locked`: the search holds it exactly where it is.
    //
    // THE BOXES ON A MULTI'S OWN CIRCUITS MOVE WITH IT (owner, 2026-12-16:
    // "balancing can change ports on XD's connected directly on a circuit
    // too"). `boxes` are the breakout boxes fed straight off the output
    // (app-box-power.js boxPowerOnDistros), [{ p, tail }], placed together
    // with the multi's circuits: a multi of five with a box on the sixth is
    // six arrangements, though every one of its circuits is taken. An
    // output that carries boxes and no screen is a target of its own, with
    // no layer. A box never leaves its output: its cable run is there. A
    // box that cannot be placed so is left out, and is held
    // (_balanceHeldBoxes).
    _balanceTargets(distroId) {
        const out = [];
        // the outputs a multi lands on, whatever becomes of it here
        const landed = new Set();
        const distros = this.getDistros();
        const seenBoxes = new Set();
        const layers = this.project.layers || [];
        for (const layer of layers) {
            if ((layer.type || 'screen') !== 'screen') continue;
            const assign = layer.powerSocaDistro || {};
            const circuitV = parseFloat(layer.powerVoltage) || 0;
            for (const s of this.getSocaPlan(layer)) {
                const d = distros.find(x => x.id === assign[s.soca]);
                if (!d || this.distroLegNames(d).length < 2) continue;
                if (distroId && d.id !== distroId) continue;
                landed.add(`${d.id}:${Number(s.number)}`);
                // A face box (1.5) is as big as its connector: a direct
                // output is one circuit and always full, and nothing on a
                // box can move past its own tails.
                const faceBox = this.faceBox(d, s.number);
                const share = this.getSocaShare(layer, s.soca);
                if (share) {
                    // A shared box is ONE multi to the balancer: its
                    // used-tail set spans every member, and moving tails
                    // re-deals the whole box - member order (layer order),
                    // ascending within each member, the same rule
                    // _resolveSharedSocas states. Emitted once, at the
                    // first member; a box already in clash or overflow has
                    // no legal arrangement to search, so it is left alone
                    // until the clash is resolved.
                    if (seenBoxes.has(share.key)) continue;
                    seenBoxes.add(share.key);
                    if (share.clash || share.overflow) continue;
                    const total = share.members.reduce((t, m) => t + m.legs, 0);
                    const members = share.members.map(m => {
                        const ml = layers.find(l => l.id === m.layerId);
                        const ms = ml && this.getSocaPlan(ml).find(x => x.soca === m.soca);
                        return ml && ms && ms.legs.length === m.legs
                            ? { layer: ml, soca: m.soca, legs: m.legs,
                                tails: m.tails.slice(), s: ms }
                            : null;
                    }).filter(Boolean);
                    if (members.length !== share.members.length) continue;
                    // Full is full against the BOX's fan - the smallest
                    // member breakout's size, the same capacity the shared
                    // deal answers to. Six for socas, three for an L21-30.
                    const boxSize = Math.min(...members
                        .map(m => this.socaBoxSize(m.layer, m.soca)),
                        faceBox ? faceBox.size : Infinity);
                    // per circuit, member order - index k of from/to is the
                    // k-th circuit of this walk
                    const circuits = members.flatMap(m => m.s.legs
                        .map((leg, li) => ({ layer: m.layer, s: m.s, li, leg })));
                    out.push({
                        layer, soca: s.soca, name: s.name, distroId: d.id, number: s.number,
                        legs: total, members, boxSize,
                        locked: members.some(m => !!this._layerLocked(m.layer)),
                        hidden: members.every(m => m.layer.visible === false),
                        layerName: members.map(m => m.layer.name).join(' + '),
                        positions: members.flatMap(m => m.tails)
                            .sort((a, b) => a - b),
                        fromFlat: members.flatMap(m => m.tails),
                        circuits,
                        // each circuit at the figure it counts at (its
                        // average where it reads at average), its max beside
                        amps: circuits.map(c => this.circuitReadAmps(c.leg.amps, c.leg.ampsAvg, c.leg.readsAvg)),
                        ampsMax: circuits.map(c => c.leg.amps),
                        labels: circuits.map(c => c.leg.label),
                        scheme: this._circuitSchemeFor(d, s.spec ? s.spec.volts : circuitV).id
                    });
                    continue;
                }
                const ownSize = Math.min(this.socaBoxSize(layer, s.soca),
                                         faceBox ? faceBox.size : Infinity);
                const positions = this.socaCircuitPositions(layer, s.soca, s.legs.length);
                out.push({
                    layer, soca: s.soca, name: s.name, distroId: d.id, number: s.number,
                    legs: s.legs.length,
                    boxSize: ownSize,
                    locked: !!this._layerLocked(layer),
                    hidden: layer.visible === false,
                    positions,
                    fromFlat: positions.slice(),
                    circuits: s.legs.map((leg, li) => ({ layer, s, li, leg })),
                    // each circuit at the figure it counts at (its average
                    // where it reads at average, owner 2026-12-14), its max
                    // beside it for the dialog's hover
                    amps: s.legs.map(l => this.circuitReadAmps(l.amps, l.ampsAvg, l.readsAvg)),
                    ampsMax: s.legs.map(l => l.amps),
                    // The circuits' CURRENT labels through the one authority -
                    // the balance dialog names each moved circuit by the
                    // bubble on the canvas, never by a re-derived ordinal.
                    labels: s.legs.map(l => l.label),
                    scheme: this._circuitSchemeFor(d, s.spec ? s.spec.volts : circuitV).id
                });
            }
        }
        for (const d of distros) {
            if (this.distroLegNames(d).length < 2 || (distroId && d.id !== distroId)) continue;
            const byOutput = new Map();
            for (const p of this._balanceBoxes(d)) {
                const n = Number(p.at.number);
                if (!byOutput.has(n)) byOutput.set(n, []);
                byOutput.get(n).push({ p, tail: Number(p.at.tail) });
            }
            for (const [number, all] of byOutput) {
                const t = out.find(x => x.distroId === d.id && Number(x.number) === number);
                const size = t ? t.boxSize : this._balanceOutputSize(d, number);
                // more than the output holds: nothing to place them by
                if (all.some(b => b.tail > size) || (t ? t.legs : 0) + all.length > size) continue;
                const boxes = all.filter(b => !this._balanceBoxLockedBy(d, b.p).length);
                if (t) t.boxes = boxes;
                else if (size > 1 && boxes.length && !landed.has(`${d.id}:${number}`)) {
                    out.push({
                        layer: null, soca: null, name: this.distroBoxName(d, number), distroId: d.id, number,
                        legs: 0, boxSize: size, locked: false, hidden: false, layerName: '',
                        positions: [], fromFlat: [], circuits: [], amps: [], labels: [], boxes,
                    });
                }
            }
        }
        // a multi with every circuit taken has nothing to choose but where
        // its boxes go
        return out.filter(t => t.legs < t.boxSize).map(t => ({
            ...t, boxes: t.boxes || [], layerName: this._balanceScreenNames(t.circuits) || t.layerName }));
    }

    // The screens `circuits` (a target's) feed, each named once: "WALL A",
    // or "WALL A + WALL B" where a circuit of the one carries cabinets
    // of the other, as on a grouped wall.
    _balanceScreenNames(circuits) {
        const plans = new Map();
        const on = new Set();
        for (const { layer, leg } of circuits) {
            if (!plans.has(layer)) plans.set(layer, new Map(this.screenCircuits(layer).map(c => [c.num, c])));
            const c = plans.get(layer).get(leg.circuit);
            ((c && c.layers) || [layer]).forEach(l => on.add((l || layer).name));
        }
        return [...on].join(' + ');
    }

    // How many circuits output `number` of `d` carries.
    _balanceOutputSize(d, number) {
        const fb = this.faceBox(d, number);
        if (fb) return Number(fb.size) || 1;
        const type = typeof this.distroBoxType === 'function' ? this.distroBoxType(d, number) : null;
        return Number(type && type.type && type.type.boxSize) || 6;
    }

    // The locked screens that box `p` cannot move without changing: one
    // whose circuits were dealt beside the box and are not stored, through
    // its output or a paired connector of it, closes up as the box goes.
    _balanceBoxLockedBy(d, p) {
        const keyOf = this._balanceCircuitKeyFn(d);
        const key = keyOf(Number(p.at.number), Number(p.at.tail));
        return (this.project.layers || []).filter(l => (l.type || 'screen') === 'screen' && this._layerLocked(l)
            && [...this._powerNaming(l).socas.values()].some(r => r.distroId === d.id && r.moved
                && !Array.isArray((l.powerSocaPhasePos || {})[r.index])
                && Array.from({ length: this._balanceOutputSize(d, r.number) }, (_, i) => i + 1)
                    .some(t => keyOf(r.number, t) === key)));
    }

    // The boxes fed straight off a circuit of `d` that Balance leaves where
    // they are, and why: those not among `free`, the targets searched.
    // [{ text (the chain), at ("D1 circuit 2"), why (a sentence) }]
    _balanceHeldBoxes(d, free) {
        if (!d) return [];
        const placed = new Set(free.flatMap(t => t.boxes.map(b => b.p.head.box.id)));
        const out = [];
        for (const p of this._balanceBoxes(d)) {
            if (placed.has(p.head.box.id)) continue;
            const number = Number(p.at.number);
            const name = this.distroBoxName(d, number);
            const on = (this.project.layers || []).filter(l => (l.type || 'screen') === 'screen'
                && this.getSocaPlan(l).some(s => (l.powerSocaDistro || {})[s.soca] === d.id && Number(s.number) === number));
            const locked = [...new Set([...on.filter(l => this._layerLocked(l)), ...this._balanceBoxLockedBy(d, p)])];
            const size = this._balanceOutputSize(d, number);
            const why = () => (locked.length ? this._balanceLockedText(this._lockedErrorNames(locked))
                : size === 1 ? _t('{output} has one circuit.', { output: name })
                : on.length && on.every(l => l.visible === false) ? this._balanceHiddenText(on.map(l => l.name))
                : _t('{output} has no free circuit for it.', { output: name }));
            out.push({ text: this.boxPowerChainShort(p.chain), number, tail: Number(p.at.tail),
                       at: size === 1 ? name : _t('{output} circuit {n}', { output: name, n: p.at.tail }),
                       get why() { return why(); } });
        }
        return out.sort((a, b) => a.number - b.number || a.tail - b.tail);
    }

    // Why something stays where it is, naming the screens that hold it.
    _balanceLockedText(names) {
        return names.length === 1 ? _t('{screen} is locked.', { screen: names[0] })
            : _t('{screens} are locked.', { screens: _tList(names) });
    }

    _balanceHiddenText(names) {
        return names.length === 1 ? _t('{screen} is hidden.', { screen: names[0] })
            : _t('{screens} are hidden.', { screens: _tList(names) });
    }

    // Why nothing on this distro is movable, said in the balancer's own
    // terms. The reference show pressed Balance and read silence: the DJ
    // booths' three multis were assigned to C2 but the grouped wall's auto
    // plan errors out, so the multis do not EXIST - and the dialog computed
    // to a no-op without saying why. Every reason a multi is passed over is
    // collected here so the no-targets dialog can state them instead:
    //   full     multis (and shared boxes) with every circuit of their
    //            connector taken - nothing to choose
    //   crowded  multis with more circuits than their connector holds - a
    //            several-circuit multi left on a one-circuit direct output
    //   clashed  shared boxes left alone until their tail clash/overflow is
    //            resolved
    //   phantom  screens whose powerSocaDistro names this distro for a multi
    //            the current circuit plan does not produce - an empty plan
    //            (power error, peer-served member) or one that shrank
    // Sizes are the CONNECTOR's (the face box's), never the screen's six.
    _balanceBlockers(distroId) {
        const out = { full: [], crowded: [], clashed: [], phantom: [] };
        if (!distroId) return out;
        const d = this.getDistros().find(x => x.id === distroId) || null;
        const layers = this.project.layers || [];
        const seenBoxes = new Set();
        for (const layer of layers) {
            if ((layer.type || 'screen') !== 'screen') continue;
            const assign = layer.powerSocaDistro || {};
            const plan = this.getSocaPlan(layer);
            for (const s of plan) {
                if (assign[s.soca] !== distroId) continue;
                const fbox = d ? this.faceBox(d, s.number) : null;
                const share = this.getSocaShare(layer, s.soca);
                if (share) {
                    if (seenBoxes.has(share.key)) continue;
                    seenBoxes.add(share.key);
                    // deduped: a box whose members are two multis of ONE
                    // screen should not name the screen twice
                    const names = [...new Set(share.members
                        .map(m => m.layerName))].join(' + ');
                    const size = Math.min(...share.members.map(m => {
                        const ml = layers.find(l => l.id === m.layerId);
                        return ml ? this.socaBoxSize(ml, m.soca) : Infinity;
                    }), this.socaBoxSize(layer, s.soca), fbox ? fbox.size : Infinity);
                    if (share.clash || share.overflow) {
                        out.clashed.push({ name: s.name, layers: names,
                            overflow: !!share.overflow, size });
                    } else if (share.members.reduce((t, m) => t + m.legs, 0) >= size) {
                        out.full.push({ name: s.name, layers: names });
                    }
                    continue;
                }
                const size = Math.min(this.socaBoxSize(layer, s.soca),
                                      fbox ? fbox.size : Infinity);
                if (s.legs.length > size) {
                    out.crowded.push({ name: s.name, layers: layer.name,
                        legs: s.legs.length, size,
                        conn: fbox ? fbox.conn.short : '' });
                } else if (s.legs.length >= size) {
                    out.full.push({ name: s.name, layers: layer.name });
                }
            }
            // Assignments pointing past the plan: the multi the user set up
            // is not in the drawing any more. Say so - this is exactly the
            // state that reads as "balancing won't calculate".
            const have = new Set(plan.map(s => s.soca));
            const missing = Object.keys(assign)
                .filter(k => assign[k] === distroId
                    && !have.has(parseInt(k, 10)));
            if (missing.length) {
                out.phantom.push({
                    layers: layer.name, count: missing.length,
                    reason: plan.length
                        ? _t('the circuit plan no longer reaches that multi')
                        : (this._socaPlanEmptyReason(layer)
                            || _t('the screen routes no circuits')),
                });
            }
        }
        return out;
    }

    // Worst imbalance across every 3-phase distro show-wide, or over the
    // one distro a scoped balance is working.
    _worstImbalance(distroId) {
        return this.getDistroLoads()
            .filter(b => b.id && b.legs && (!distroId || b.id === distroId))
            .reduce((m, b) => Math.max(m, b.imbalancePct), 0);
    }

    // The real figures of one distro as it stands: imbalance and the
    // busiest leg, read off getDistroLoads itself. Null for a distro with
    // no legs.
    _balanceRealFigures(distroId) {
        this._circuitTailCache = null;
        const L = this.getDistroLoads().find(b => b.id === distroId);
        if (!L || !L.legs) return null;
        return Object.assign({ imb: L.imbalancePct, busiest: L.legs.worstAmps },
                             this._balanceTwoferOver(distroId));
    }

    // The amps past their limits on a distro's Soca two-fer breakers, as
    // twoferPairs reads them: { over (summed), overBy (breaker key ->
    // amps past), outputs (output -> amps past) }. All zero and empty on
    // a distro with no two-fer.
    _balanceTwoferOver(distroId) {
        const out = { over: 0, overBy: new Map(), outputs: new Map() };
        const d = this.getDistros().find(x => x.id === distroId);
        if (!d || typeof this.twoferPairs !== 'function') return out;
        for (const r of this.twoferPairs(d)) {
            const v = Math.max(0, r.amps - r.limitA);
            out.overBy.set(`${r.output}:${r.tail}`, v);
            out.outputs.set(r.output, (out.outputs.get(r.output) || 0) + v);
            out.over += v;
        }
        return out;
    }

    // The physical circuit of `d` that circuit `tail` of output `number`
    // is, as a function (number, tail) -> key. Paired connectors' twins are
    // one circuit. A Soca two-fer's leg B (app-soca-twofer.js) is its
    // output's box under its own number, so its circuits key to leg A's:
    // circuit N of each leg on breaker N is the two-fer working as built,
    // never one circuit patched twice, so leg B keys apart.
    _balanceCircuitKeyFn(d) {
        const face = this.distroFace(d);
        return (number, tail) => {
            const box = face ? this.faceBox(d, number) : null;
            if (!box) return `${number}:${tail}`;
            const key = this._facePhysical(face, box, tail).key;
            return box.twoferLeg === 'B' ? `${key}:B` : key;
        };
    }

    // The breakout boxes fed straight off a circuit of `d` by itself
    // (app-box-power.js placements), each with its whole daisy chain. No
    // screen's circuit is ever dealt onto theirs.
    _balanceBoxes(d) {
        return typeof this.boxPowerOnDistros === 'function'
            ? this.boxPowerOnDistros().filter(p => String(p.d.id) === String(d.id)) : [];
    }

    // The leg phasor ONE circuit adds when it sits on `tail`, as
    // [Xre, Xim, Yre, Yim, Zre, Zim] - booked through the same authority
    // getDistroLoads books with (distroCircuitLegs, _bookCircuitOnLegs), so
    // the search scores exactly what the dock will print.
    _balanceCircuitPhasor(d, c, tail) {
        // A hidden screen loads no leg (getDistroLoads leaves it out), so
        // the balancer weighs it as the LEGS line reads it: nothing.
        if (c && c.layer && c.layer.visible === false) return [0, 0, 0, 0, 0, 0];
        return this._balanceBooked((store) => {
            const info = this.distroCircuitLegs(d, c.layer, c.s, 0, [tail]);
            // a multi on its own source (a screen fed from several kinds)
            // draws at that source's voltage; a circuit at the figure it
            // counts at on the LEGS line (circuitLoadWatts: its average
            // where it reads at average)
            this._bookCircuitOnLegs(store, d, info, this.circuitLoadWatts(c.leg),
                                    c.s && c.s.spec ? c.s.spec.volts
                                        : (parseFloat(c.layer.powerVoltage) || 0));
        });
    }

    // The leg phasor `book` puts on an empty store, as the six above.
    _balanceBooked(book) {
        const store = {
            legWatts: { X: 0, Y: 0, Z: 0 },
            legPhasor: { X: { re: 0, im: 0 }, Y: { re: 0, im: 0 }, Z: { re: 0, im: 0 } },
            pairWatts: {},
        };
        book(store);
        const p = store.legPhasor;
        return [p.X.re, p.X.im, p.Y.re, p.Y.im, p.Z.re, p.Z.im];
    }

    // Imbalance (NEMA-style, as getDistroLoads states it) and the busiest
    // leg of a summed phasor vector over the distro's legs.
    _balanceFigures(v, names) {
        const at = { X: 0, Y: 2, Z: 4 };
        const amps = names.map(k => Math.hypot(v[at[k]], v[at[k] + 1]));
        const avg = amps.reduce((t, x) => t + x, 0) / amps.length;
        return {
            imb: avg > 0 ? (Math.max(...amps.map(x => Math.abs(x - avg))) / avg) * 100 : 0,
            busiest: Math.max(...amps),
        };
    }

    // The objective, lexicographic: fewer amps past a Soca two-fer's shared
    // breakers first (`over`, none on a distro without one), then lower
    // imbalance, then the lighter busiest leg, then the fewer circuits and
    // boxes to re-plug (`moved`). (A result whose busiest leg
    // is heavier than before is never a candidate at all - see
    // _balanceSolve.)
    _balanceBetter(a, b) {
        const ao = a.over || 0;
        const bo = b.over || 0;
        if (ao < bo - BALANCE_TIE_A) return true;
        if (ao > bo + BALANCE_TIE_A) return false;
        if (a.imb < b.imb - BALANCE_TIE_PCT) return true;
        if (Math.abs(a.imb - b.imb) > BALANCE_TIE_PCT) return false;
        if (a.busiest < b.busiest - BALANCE_TIE_A) return true;
        return a.busiest <= b.busiest + BALANCE_TIE_A && (a.moved || 0) < (b.moved || 0);
    }

    // Whether a REAL result is worth offering over the REAL current
    // figures: the busiest leg no heavier, and either the imbalance
    // clearly lower or - at the same imbalance - the busiest leg clearly
    // lighter. On a Soca two-fer: no shared breaker further past its limit
    // than now (`overBy`), and fewer amps past the limits in all is worth
    // offering on its own.
    _balanceGains(after, before) {
        if (!after || !before) return false;
        if (after.busiest > before.busiest + BALANCE_TIE_A) return false;
        const by = after.overBy || new Map();
        for (const [k, v] of by) {
            if (v > ((before.overBy && before.overBy.get(k)) || 0) + BALANCE_TIE_A) return false;
        }
        const ao = after.over || 0;
        const bo = before.over || 0;
        if (ao > bo + BALANCE_TIE_A) return false;
        if (ao < bo - BALANCE_TIE_A) return true;
        if (after.imb < before.imb - BALANCE_GAIN_PCT) return true;
        return after.imb <= before.imb + BALANCE_TIE_PCT
            && after.busiest < before.busiest - BALANCE_GAIN_A;
    }

    // Every k-subset of tails 1..n, ascending, in lexicographic order.
    _balanceSubsets(n, k) {
        const out = [];
        const cur = [];
        const walk = (start) => {
            if (cur.length === k) { out.push(cur.slice()); return; }
            for (let t = start; t <= n - (k - cur.length) + 1; t++) {
                cur.push(t);
                walk(t + 1);
                cur.pop();
            }
        };
        if (k >= 0 && k <= n) walk(1);
        return out;
    }

    // Solve one distro. Wall-order rule: circuits always map to the chosen
    // tails ascending in wall order, so a multi's options are its tail
    // SUBSETS (C(6,L) - at most 20) plus where it sits now; a shared box's
    // options are the subsets dealt across its members, plus where it sits
    // now (which need not be a deal - a stored member can sit below an
    // earlier one). The breakout boxes on the multi's own circuits are
    // placed with them (owner, 2026-12-16), on the tails each subset leaves
    // (_balanceBoxDeals). Every combination is scored when the product is
    // within BALANCE_EXHAUSTIVE_CAP. Past it, which boxes soon take it, the
    // ones that load the legs alike are scored once (_balanceMergedSearch);
    // where that cannot be done, or there are no boxes, a bounded descent
    // (best single-multi change, repeated) runs instead and the result says
    // so.
    //
    // Held fixed, booked where they sit: every circuit that is not a
    // searched target - full multis, locked screens' multis (a shared box
    // with a locked member whole), clashed boxes - and every breakout box
    // not placed with one (_balanceHeldBoxes).
    // Never offered: a tail whose circuit something else on the distro
    // already holds - a paired connector's twin is one circuit, and two
    // loads on it is a double patch. Two searched multis on paired
    // connectors are kept apart the same way. And nothing is moved onto a
    // breakout box's circuit, nor a box onto another load's, not even where
    // two share one now.
    // Never accepted: a result whose busiest leg is heavier than now.
    //
    // Nothing is written; the score is the summed phasors.
    _balanceSolve(distroId) {
        const d = this.getDistros().find(x => x.id === distroId) || null;
        const names = d ? this.distroLegNames(d) : [];
        const all = this._balanceTargets(distroId);
        // A multi on a hidden screen loads no leg and keeps its sockets
        // (round 6), so it is held where it sits like a locked one - never
        // searched, never counted among the multis searched (round 7).
        const free = all.filter(t => !t.locked && !t.hidden);
        const res = {
            distroId, targets: free, locked: all.filter(t => t.locked),
            hidden: all.filter(t => !t.locked && t.hidden),
            options: [], choice: free.map(() => 0),
            before: this._balanceRealFigures(distroId), model: null,
            searched: 0, total: 0, exhaustive: true, blockedByBusiest: false,
        };
        if (!d || names.length < 2 || !res.before || !free.length) return res;

        // (a two-fer's pair is held to its breaker by the amps below)
        const circuitKey = this._balanceCircuitKeyFn(d);
        const keyOf = (s, tail) => circuitKey(s.number, tail);
        // THE TWO-FER'S SHARED BREAKERS (owner ruling, 2026-11-14). Every
        // circuit on a two-fer leg books its amps on breaker `${output}:N`,
        // and the circuits on one breaker stay within its limit together
        // (twoferPairs reads the same limit, so Balance holds a pair to
        // exactly what reads OVER). A breaker within its limit now stays
        // within it; one already over is never left further over. The
        // amps past the limits, summed, come first in the objective, so an
        // OVER is fixed when an arrangement can fix it. A distro with no
        // two-fer books nothing here and balances as it always did.
        const twofers = typeof this.distroTwoferOutputs === 'function'
            && this.distroTwoferOutputs(d).length > 0;
        const twLimit = twofers ? this._twoferLimitFn(d) : null;
        const twHidden = (layer) => (typeof this._screenHidden === 'function'
            ? this._screenHidden(layer) : layer.visible === false);
        // [{ key, amps, cap }] for circuit `leg` of multi `s` on `tail`, or
        // null off a two-fer (a hidden screen is left out, as twoferPairs
        // leaves it out).
        const twEntry = (layer, s, leg, tail) => {
            if (!twofers || twHidden(layer)) return null;
            const tw = this.twoferOf(d, s.number);
            if (!tw) return null;
            return { key: `${tw.output}:${tail}`, amps: Number(leg.amps) || 0,
                     cap: twLimit(layer, s, tw.output) };
        };
        // breaker key -> { amps, caps } (a breaker's limit is its smallest cap)
        const twAdd = (st, e, sign) => {
            let r = st.get(e.key);
            if (!r) { r = { amps: 0, caps: [] }; st.set(e.key, r); }
            r.amps += sign * e.amps;
            if (sign > 0) r.caps.push(e.cap); else r.caps.pop();
        };
        const twExcess = (amps, caps) => (caps.length ? Math.max(0, amps - Math.min(...caps)) : 0);
        const twFixed = [];
        const twNow = new Map();
        const searchedMulti = new Set();
        free.forEach(t => t.circuits.forEach(c => searchedMulti.add(`${c.layer.id}:${c.s.soca}`)));
        // Everything on the distro that is not searched, where it sits now;
        // and how many circuits each physical circuit carries now.
        const base = [0, 0, 0, 0, 0, 0];
        const fixed = new Map();
        const now = new Map();
        const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
        for (const layer of this.project.layers || []) {
            if ((layer.type || 'screen') !== 'screen') continue;
            const assign = layer.powerSocaDistro || {};
            for (const s of this.getSocaPlan(layer)) {
                if (assign[s.soca] !== d.id) continue;
                const pos = this.socaCircuitPositions(layer, s.soca, s.legs.length);
                const searched = searchedMulti.has(`${layer.id}:${s.soca}`);
                s.legs.forEach((leg, li) => {
                    const tail = pos[li] || li + 1;
                    const key = keyOf(s, tail);
                    bump(now, key);
                    const tw = twEntry(layer, s, leg, tail);
                    if (tw) twAdd(twNow, tw, 1);
                    if (searched) return;
                    if (tw) twFixed.push(tw);
                    bump(fixed, key);
                    const v = this._balanceCircuitPhasor(d, { layer, s, leg }, tail);
                    for (let i = 0; i < 6; i++) base[i] += v[i];
                });
            }
        }
        // The breakout boxes fed straight off the distro: their legs, their
        // circuits and their amps on a two-fer's breakers, on any tail of
        // their output.
        const boxVec = (p, tail) => this._balanceBooked((store) => this._boxPowerBookLegs(store,
            { ...p, at: { ...p.at, tail } }));
        const boxAmps = (p) => (p.volts > 0 ? this._boxPowerChainWatts(p.chain, p.volts) / p.volts : 0);
        const face = twofers ? this.distroFace(d) : null;
        const twBox = (p, tail) => {
            const tw = twofers ? this.twoferOf(d, Number(p.at.number)) : null;
            if (!tw) return null;
            const out = face ? face.byNumber.get(tw.output) : null;
            const breakerA = out ? Number(out.breakerA) || 0 : 0;
            return { key: `${tw.output}:${tail}`, amps: boxAmps(p),
                     cap: breakerA > 0 ? breakerA * twLimit.pct : Infinity };
        };
        const boxKeys = new Set();
        const searchedBox = new Set(free.flatMap(t => t.boxes.map(b => b.p.head.box.id)));
        for (const p of this._balanceBoxes(d)) {
            const tail = Number(p.at.tail);
            const key = circuitKey(Number(p.at.number), tail);
            bump(now, key);
            const tw = twBox(p, tail);
            if (tw) twAdd(twNow, tw, 1);
            if (searchedBox.has(p.head.box.id)) continue;
            boxKeys.add(key);
            if (tw) twFixed.push(tw);
            bump(fixed, key);
            const v = boxVec(p, tail);
            for (let i = 0; i < 6; i++) base[i] += v[i];
        }
        // A physical circuit may carry what it carries now (a double patch
        // already on the drawing is the distro check's to say), never more.
        const limit = (k) => Math.max(1, now.get(k) || 0);
        // How far past its limit a two-fer breaker may be: as far as it is
        // now, so none within it goes over and none over goes further.
        const twAllowed = new Map([...twNow].map(([k, r]) => [k, twExcess(r.amps, r.caps)]));
        const twState = new Map();
        twFixed.forEach(e => twAdd(twState, e, 1));
        // Whether option `o` fits on the two-fer breakers of `st` as it is.
        const twFits = (o, st) => o.tw.every(e => {
            const r = st.get(e.key) || { amps: 0, caps: [] };
            return twExcess(r.amps + e.amps, [...r.caps, e.cap])
                <= (twAllowed.get(e.key) || 0) + BALANCE_TIE_A;
        });
        const twTotal = (st) => {
            let t = 0;
            st.forEach(r => { t += twExcess(r.amps, r.caps); });
            return t;
        };

        const options = free.map(t => {
            const here = t.boxes.map(b => b.tail);
            const name = (tails, at) => `${tails.join(',')}|${at.join(',')}`;
            const opts = [{ keep: true, tails: t.fromFlat.slice(), boxTails: here.slice() }];
            const seen = new Set([name(opts[0].tails, here)]);
            const sigs = t.boxes.map(b => `${this._boxPowerChainWatts(b.p.chain, b.p.volts)}:${b.p.volts}`);
            for (const set of this._balanceSubsets(t.boxSize, t.legs)) {
                for (const at of this._balanceBoxDeals(here, sigs, set, t.boxSize)) {
                    if (seen.has(name(set, at))) continue;
                    seen.add(name(set, at));
                    opts.push({ keep: false, tails: set, boxTails: at });
                }
            }
            // what each circuit and each box adds on each tail, once
            const memo = new Map();
            const on = (what, tail, make) => {
                const k = `${what}:${tail}`;
                if (!memo.has(k)) memo.set(k, make());
                return memo.get(k);
            };
            for (const o of opts) {
                o.keys = t.circuits.map((c, k) => ({ k: keyOf(c.s, o.tails[k]), box: 0 }))
                    .concat(t.boxes.map((b, k) => ({ k: circuitKey(t.number, o.boxTails[k]), box: 1 })));
                o.tw = t.circuits.map((c, k) => twEntry(c.layer, c.s, c.leg, o.tails[k]))
                    .concat(t.boxes.map((b, k) => twBox(b.p, o.boxTails[k]))).filter(Boolean);
                // (plugs first, then the screens' circuits among them)
                o.moved = t.fromFlat.filter((x, k) => x !== o.tails[k]).length * 1001
                    + here.filter((x, k) => x !== o.boxTails[k]).length * 1000;
                o.vec = [0, 0, 0, 0, 0, 0];
                const add = (v) => { for (let i = 0; i < 6; i++) o.vec[i] += v[i]; };
                t.circuits.forEach((c, k) => add(on(`c${k}`, o.tails[k],
                    () => this._balanceCircuitPhasor(d, c, o.tails[k]))));
                t.boxes.forEach((b, k) => add(on(`b${k}`, o.boxTails[k], () => boxVec(b.p, o.boxTails[k]))));
            }
            return opts.filter(o => o.keep
                || (o.keys.every(({ k, box }) => !boxKeys.has(k)
                        && (fixed.get(k) || 0) + 1 <= (box ? 1 : limit(k)))
                    && twFits(o, twState)));
        });
        res.options = options;
        res.total = options.reduce((p, o) => p * o.length, 1);

        // What is on each physical circuit as an arrangement is built:
        // { n, boxes, moved (on it by an option that is not where it sits
        // now) }. A box shares one only where both are as they are now.
        const used = new Map();
        const clean = () => {
            used.clear();
            fixed.forEach((n, k) => used.set(k, { n, boxes: boxKeys.has(k) ? 1 : 0, moved: 0 }));
        };
        clean();
        const fits = (o) => o.keys.every(({ k, box }) => {
            const on = used.get(k);
            if (!on || !on.n) return true;
            if (on.n + 1 > limit(k)) return false;
            return !(box || on.boxes) || (o.keep && !on.moved);
        }) && twFits(o, twState);
        const take = (o, sign) => {
            o.keys.forEach(({ k, box }) => {
                const on = used.get(k) || { n: 0, boxes: 0, moved: 0 };
                used.set(k, { n: on.n + sign, boxes: on.boxes + sign * box, moved: on.moved + (o.keep ? 0 : sign) });
            });
            o.tw.forEach(e => twAdd(twState, e, sign));
        };
        const plus = (a, b) => a.map((x, i) => x + b[i]);
        const movedBy = (choice) => choice.reduce((n, i, t) => n + options[t][i].moved, 0);
        const scored = (vec, choice) => Object.assign(this._balanceFigures(vec, names),
                                                      { over: twTotal(twState), moved: movedBy(choice) });

        // where everything sits now: every option 0, on the breakers as now
        options.forEach(o => o[0].tw.forEach(e => twAdd(twState, e, 1)));
        const current = scored(options.reduce((v, o) => plus(v, o[0].vec), base), free.map(() => 0));
        options.forEach(o => o[0].tw.forEach(e => twAdd(twState, e, -1)));
        res.model = current;
        let best = current;
        let bestChoice = free.map(() => 0);
        // every one seen close enough to the best so far to be the answer
        const near = [];
        const close = (f) => f.over <= best.over + BALANCE_TIE_A && f.imb <= best.imb + BALANCE_GAIN_PCT;
        const consider = (f, choice) => {
            res.searched += 1;
            if (f.busiest > current.busiest + BALANCE_TIE_A) {
                if (f.imb < current.imb - BALANCE_GAIN_PCT) res.blockedByBusiest = true;
                return false;
            }
            const better = this._balanceBetter(f, best);
            if (better) {
                best = f;
                bestChoice = typeof choice === 'function' ? choice() : choice.slice();
            }
            if (close(f)) near.push({ f, choice: better ? bestChoice : typeof choice === 'function' ? choice : choice.slice() });
            return better;
        };

        // Score every arrangement of the options `may` lets through.
        const walkAll = (may) => {
            const cur = free.map(() => 0);
            const walk = (t, vec) => {
                if (t === options.length) {
                    consider(scored(vec, cur), cur);
                    return;
                }
                for (let i = 0; i < options[t].length; i++) {
                    const o = options[t][i];
                    if (!may(o, t) || !fits(o)) continue;
                    take(o, 1);
                    cur[t] = i;
                    walk(t + 1, plus(vec, o.vec));
                    take(o, -1);
                }
                cur[t] = 0;
            };
            walk(0, base);
        };
        if (res.total <= BALANCE_EXHAUSTIVE_CAP) {
            walkAll(() => true);
        } else if (!twofers && searchedBox.size && this._balanceMergedSearch(options, fixed, base, (vec, moved, choice) =>
            consider(Object.assign(this._balanceFigures(vec, names), { over: 0, moved }), choice))) {
            res.searched = res.total;
        } else {
            res.exhaustive = false;
            // The boxes make the arrangements too many. With every box held
            // where it is they may not be: then all of those are tried
            // first, so the answer is never worse than with the boxes held,
            // and the descent goes on from the best of them too.
            const asIs = (o, t) => o.boxTails.every((x, k) => x === free[t].boxes[k].tail);
            const held = options.reduce((p, o, t) => p * o.filter(x => asIs(x, t)).length, 1);
            const valid = (choice) => {
                clean();
                twState.clear();
                twFixed.forEach(e => twAdd(twState, e, 1));
                for (let t = 0; t < options.length; t++) {
                    const o = options[t][choice[t]];
                    if (!fits(o)) return false;
                    take(o, 1);
                }
                return true;
            };
            const vecOf = (choice) => choice.reduce((v, i, t) => plus(v, options[t][i].vec), base);
            const descend = (from) => {
                let choice = from.slice();
                for (let pass = 0; pass < 100; pass++) {
                    let moved = false;
                    for (let t = 0; t < options.length; t++) {
                        for (let i = 0; i < options[t].length; i++) {
                            if (i === choice[t]) continue;
                            const next = choice.slice();
                            next[t] = i;
                            if (!valid(next)) continue;
                            if (consider(scored(vecOf(next), next), next)) {
                                choice = next;
                                moved = true;
                            }
                        }
                    }
                    if (!moved) break;
                }
            };
            descend(free.map(() => 0));
            if (held < res.total && held <= BALANCE_EXHAUSTIVE_CAP) {
                clean();
                twState.clear();
                twFixed.forEach(e => twAdd(twState, e, 1));
                const was = bestChoice;
                walkAll(asIs);
                if (bestChoice !== was) descend(bestChoice);
            }
        }
        // The fewest plugs among those as good as the best, and worth it.
        let pick = { f: best, choice: bestChoice };
        for (const n of near) {
            if (close(n.f) && n.f.busiest <= best.busiest + BALANCE_GAIN_A && this._balanceGains(n.f, current)
                    && (n.f.moved < pick.f.moved || (n.f.moved === pick.f.moved && this._balanceBetter(n.f, pick.f)))) pick = n;
        }
        res.choice = typeof pick.choice === 'function' ? pick.choice() : pick.choice;
        return res;
    }

    // Every arrangement of `options` scored without trying each: they are
    // added up one multi at a time, and of the sums that put the same amps
    // on every leg only the one with the fewest re-plugs is carried on, so
    // a show of a hundred million arrangements is a few thousand loads.
    // `score(vec, moved, choice)` is called with each load reached and what
    // gives it. False, nothing scored, where two multis can meet on one
    // circuit (paired connectors: then what one may take depends on
    // another), or where more than BALANCE_MERGED_LOADS loads are left.
    _balanceMergedSearch(options, fixed, base, score) {
        const owner = new Map();
        for (let t = 0; t < options.length; t++) {
            for (const o of options[t]) {
                for (const { k } of o.keys) {
                    if (fixed.has(k) || (owner.has(k) && owner.get(k) !== t)) return false;
                    owner.set(k, t);
                }
            }
        }
        const sig = (v) => v.map(x => Math.round(x * 1e4)).join(',');
        let loads = [{ vec: base, moved: 0, i: 0, from: null }];
        for (const opts of options) {
            const alike = new Map();
            opts.forEach((o, i) => {
                const k = sig(o.vec);
                if (!alike.has(k) || o.moved < alike.get(k).o.moved) alike.set(k, { o, i });
            });
            const next = new Map();
            for (const at of loads) {
                for (const { o, i } of alike.values()) {
                    const vec = at.vec.map((x, n) => x + o.vec[n]);
                    const k = sig(vec), had = next.get(k), moved = at.moved + o.moved;
                    if (!had || moved < had.moved) next.set(k, { vec, moved, i, from: at });
                }
                if (next.size > BALANCE_MERGED_LOADS) return false;
            }
            loads = [...next.values()];
        }
        for (const at of loads) {
            score(at.vec, at.moved, () => {
                const choice = [];
                for (let s = at; s.from; s = s.from) choice.unshift(s.i);
                return choice;
            });
        }
        return true;
    }

    // The circuits `set` leaves free of an output of `size`, dealt to its
    // boxes every way there is: [tail per box], for boxes standing on `here`
    // now. Boxes that draw alike (`sigs`) are interchangeable, so each set
    // of circuits is dealt to them once, the ones already on one of them
    // staying put.
    _balanceBoxDeals(here, sigs, set, size) {
        const open = [];
        for (let t = 1; t <= size; t++) if (!set.includes(t)) open.push(t);
        const out = [];
        const cur = [];
        const walk = (k) => {
            if (k === here.length) { out.push(cur.slice()); return; }
            // alike boxes take their circuits in ascending order
            const alike = sigs.lastIndexOf(sigs[k], k - 1);
            for (const t of open) {
                if (cur.includes(t) || (k > 0 && alike >= 0 && t < cur[alike])) continue;
                cur.push(t);
                walk(k + 1);
                cur.pop();
            }
        };
        walk(0);
        return out.map(at => {
            const now = at.slice();
            for (const sig of new Set(sigs)) {
                const mine = sigs.map((s, k) => (s === sig ? k : -1)).filter(k => k >= 0);
                const took = new Set(mine.map(k => at[k]));
                const stay = mine.filter(k => took.has(here[k]));
                stay.forEach(k => { now[k] = here[k]; took.delete(here[k]); });
                const rest = [...took].sort((a, b) => a - b);
                mine.filter(k => !stay.includes(k)).forEach((k, i) => { now[k] = rest[i]; });
            }
            return now;
        });
    }

    // The moves one solve proposes: every target whose chosen option is not
    // where it sits now. `from`/`to` are per circuit, walk order; `boxes`
    // the breakout boxes that move with it, [{ boxId, text, from, to, amps }]
    // (an output that carries nothing else has no layer and no circuits).
    _balanceMovesOf(res) {
        return res.targets.map((t, i) => {
            const o = res.options[i] && res.options[i][res.choice[i]];
            if (!o || o.keep) return null;
            return {
                number: t.number,
                boxes: t.boxes.map((b, k) => ({
                    boxId: b.p.head.box.id, text: this.boxPowerChainShort(b.p.chain), from: b.tail, to: o.boxTails[k],
                    amps: b.p.volts > 0 ? this._boxPowerChainWatts(b.p.chain, b.p.volts) / b.p.volts : 0,
                })).filter(b => b.from !== b.to),
                layerId: t.layer ? t.layer.id : null, layerName: t.layerName || (t.layer ? t.layer.name : ''),
                soca: t.soca, distroId: t.distroId,
                name: t.name, legs: t.legs,
                members: t.members ? t.members.map(m => ({
                    layerId: m.layer.id, soca: m.soca, legs: m.legs })) : null,
                from: t.fromFlat.slice(), to: o.tails.slice(),
                amps: t.amps, ampsMax: t.ampsMax, labels: t.labels,
            };
        }).filter(m => m && (m.boxes.length || m.from.some((p, k) => p !== m.to[k])));
    }

    // Write one move onto the layers it names; returns the layers written.
    // A shared box re-deals its whole set - ascending tails to members in
    // member order, each member's slice on its own layer. A lone multi
    // stores its sorted set, or drops the store when the set is the natural
    // 1..L - and either way drops a legacy block offset under it, which
    // would otherwise come back the moment the store is gone.
    _balanceWriteMove(m) {
        const layers = this.project.layers || [];
        const out = [];
        if (!m.to || !m.to.length) return out;      // boxes alone
        if (m.members && m.members.length) {
            const sorted = m.to.slice().sort((a, b) => a - b);
            let off = 0;
            for (const mem of m.members) {
                const layer = layers.find(l => l.id === mem.layerId);
                if (!layer) { off += mem.legs; continue; }
                const store = layer.powerSocaPhasePos
                    || (layer.powerSocaPhasePos = {});
                store[mem.soca] = sorted.slice(off, off + mem.legs);
                off += mem.legs;
                out.push(layer);
            }
            return out;
        }
        const layer = layers.find(l => l.id === m.layerId);
        if (!layer) return out;
        const sorted = m.to.slice().sort((a, b) => a - b);
        const store = layer.powerSocaPhasePos || (layer.powerSocaPhasePos = {});
        if (sorted.every((p, k) => p === k + 1)) delete store[m.soca];
        else store[m.soca] = sorted;
        const offs = layer.powerSocaPhaseOffset;
        if (offs && Object.prototype.hasOwnProperty.call(offs, m.soca)) delete offs[m.soca];
        out.push(layer);
        return out;
    }

    // Write `moves`, circuits and breakout boxes: { layers (a Set of the
    // screens written), boxes (how many boxes moved) }. A multi dealt round
    // a box through a paired connector has nothing stored and would close
    // up as the box goes, so its sockets are stored first
    // (app-box-power.js _boxPowerKeepSockets does the same).
    _balanceWriteMoves(moves) {
        const out = { layers: new Set(), boxes: 0 };
        const withBoxes = moves.filter(m => m.boxes && m.boxes.length);
        const ours = new Set(moves.map(m => `${m.distroId}:${m.number}`));
        for (const id of new Set(withBoxes.map(m => m.distroId))) {
            const dealt = new Set((this.project.layers || []).filter(l => (l.type || 'screen') === 'screen')
                .flatMap(l => [...this._powerNaming(l).socas.values()].filter(r => r.distroId === id && r.moved
                    && !Array.isArray((l.powerSocaPhasePos || {})[r.index])
                    && this.boxPowerTailsOn(id, r.number).size).map(r => Number(r.number))));
            for (const n of dealt) {
                if (!ours.has(`${id}:${n}`)) this._materializeSocaBox(id, n).forEach(l => out.layers.add(l));
            }
        }
        moves.forEach(m => this._balanceWriteMove(m).forEach(l => out.layers.add(l)));
        out.boxes = withBoxes.length ? this.boxPowerMoveTails(withBoxes.flatMap(m => m.boxes)) : 0;
        this._circuitTailCache = null;
        return out;
    }

    // Write `moves`, read the real loads of every distro, put every layer
    // and every box back exactly as it was. Returns distro id -> real
    // figures after.
    _balanceDryRun(moves) {
        const layers = this.project.layers || [];
        const fields = ['powerSocaPhasePos', 'powerSocaPhaseOffset', 'powerSocaNumber'];
        const boxPower = this.project.boxPower;
        const saved = layers.filter(l => (l.type || 'screen') === 'screen').map(layer => ({
            layer,
            f: fields.map(k => {
                const had = Object.prototype.hasOwnProperty.call(layer, k);
                const ref = layer[k];
                return { k, had, ref,
                         json: ref && typeof ref === 'object' ? JSON.stringify(ref) : null };
            }),
        }));
        const out = new Map();
        try {
            // (the boxes are moved on a copy of their store)
            if (boxPower) this.project.boxPower = JSON.parse(JSON.stringify(boxPower));
            this._balanceWriteMoves(moves);
            for (const L of this.getDistroLoads()) {
                if (L.id && L.legs) {
                    out.set(L.id, Object.assign({ imb: L.imbalancePct, busiest: L.legs.worstAmps,
                                                  neutral: L.neutral ? L.neutral.amps : null },
                                                this._balanceTwoferOver(L.id)));
                }
            }
        } finally {
            for (const { layer, f } of saved) {
                for (const { k, had, ref, json } of f) {
                    if (!had) { delete layer[k]; continue; }
                    layer[k] = ref;
                    if (json !== null) {
                        Object.keys(ref).forEach(x => delete ref[x]);
                        Object.assign(ref, JSON.parse(json));
                    }
                }
            }
            if (boxPower) this.project.boxPower = boxPower;
            this._boxPowerForget();
            this._circuitTailCache = null;
        }
        return out;
    }

    // What Balance offers. Per distro (`distroId`), or every distro when
    // none is named - legs never interact across services, so the show-wide
    // call is each distro solved on its own.
    //
    // The figures are REAL: `before` is getDistroLoads on the drawing as it
    // stands, `after` is getDistroLoads on the proposal, written for a dry
    // run and put back. A distro's moves are offered only when that real
    // result strictly beats the real current one under the lexicographic
    // objective (imbalance, then the busiest leg) with the busiest leg no
    // heavier - so Apply is never worse than leaving it.
    //
    // Nothing is persisted.
    suggestPhaseBalance(distroId) {
        const ids = distroId ? [distroId]
            : [...new Set(this._balanceTargets().map(t => t.distroId))];
        const solved = ids.map(id => this._balanceSolve(id));
        const proposed = solved.map(r => this._balanceMovesOf(r));
        const flat = proposed.flat();
        const afterReal = flat.length ? this._balanceDryRun(flat) : new Map();
        const kept = new Set();
        solved.forEach((r, i) => {
            if (proposed[i].length
                    && this._balanceGains(afterReal.get(r.distroId), r.before)) {
                kept.add(r.distroId);
            }
        });
        const moves = proposed.filter((p, i) => kept.has(solved[i].distroId)).flat();

        // Each Soca two-fer on a distro solved (app-soca-twofer.js), for the
        // dialog's line about it: { name, before, after (amps past its
        // breakers' limits), moved (a multi on one of its legs moves) }.
        const twofers = [];
        solved.forEach(r => {
            const d = this.getDistros().find(x => x.id === r.distroId);
            if (!d || !r.before || typeof this.distroTwoferOutputs !== 'function') return;
            const after = kept.has(r.distroId) ? afterReal.get(r.distroId) : null;
            const moved = new Set();
            if (kept.has(r.distroId)) {
                r.targets.forEach((t, k) => {
                    const o = r.options[k] && r.options[k][r.choice[k]];
                    if (o && !o.keep && this.twoferOf(d, t.number)) moved.add(this.twoferOutputOf(t.number));
                });
            }
            for (const output of this.distroTwoferOutputs(d)) {
                const before = r.before.outputs.get(output) || 0;
                twofers.push({ name: this.twoferName(d, output), before,
                               after: after ? (after.outputs.get(output) || 0) : before,
                               moved: moved.has(output) });
            }
        });

        // The headline figures. Scoped: that distro's. Show-wide: the worst
        // distro, before and after, the busiest leg likewise.
        this._circuitTailCache = null;
        const loads = this.getDistroLoads()
            .filter(b => b.id && b.legs && (!distroId || b.id === distroId));
        const beforeOf = (b) => ({ imb: b.imbalancePct, busiest: b.legs.worstAmps,
                                   neutral: b.neutral ? b.neutral.amps : null });
        const afterOf = (b) => (kept.has(b.id) && afterReal.get(b.id)) || beforeOf(b);
        const worst = (f) => loads.reduce((m, b) => ({
            imb: Math.max(m.imb, f(b).imb), busiest: Math.max(m.busiest, f(b).busiest),
        }), { imb: 0, busiest: 0 });
        const before = worst(beforeOf);
        const after = worst(afterOf);
        // The power in's neutral (2026-11-11, app-neutral.js), before and
        // after: the busiest neutral show-wide, the distro's own when
        // scoped. Balancing moves only the part that cancels; the LED
        // supplies' harmonics stay on the neutral wherever a circuit lands.
        const withN = loads.filter(b => b.neutral);
        const nOf = (f) => (withN.length
            ? Math.max(...withN.map(b => (f(b).neutral == null ? b.neutral.amps : f(b).neutral))) : null);
        const nRec = withN.length === 1 ? withN[0].neutral : null;
        const targets = solved.flatMap(r => r.targets);
        return {
            before: before.imb, after: after.imb,
            beforeBusiest: before.busiest, afterBusiest: after.busiest,
            beforeNeutral: nOf(beforeOf), afterNeutral: nOf(afterOf),
            neutral: nRec ? { ratingA: nRec.ratingA, size: nRec.size, checked: nRec.checked } : null,
            searched: solved.reduce((t, r) => t + r.searched, 0),
            total: solved.reduce((t, r) => t + r.total, 0),
            exhaustive: solved.every(r => r.exhaustive),
            blockedByBusiest: solved.some(r => r.blockedByBusiest && !kept.has(r.distroId)),
            // The breakout boxes on circuits of their own that Balance may
            // not move, with why (_balanceHeldBoxes).
            heldBoxes: solved.flatMap(r =>
                this._balanceHeldBoxes(this.getDistros().find(x => x.id === r.distroId) || null, r.targets)),
            // no partly-filled multi has another arrangement open to it
            stuck: solved.length > 0 && solved.every(r => r.total <= 1),
            targets: targets.map(t => (t.layer
                ? `${t.name} (${t.layerName || t.layer.name}, ${t.legs} circuits)` : `${t.name} (breakout boxes)`)),
            // whether any of them has a breakout box to place
            withBoxes: targets.some(t => t.boxes.length > 0),
            // Partly-filled multis held where they are because a screen
            // they sit on is locked - the dialog names them. `layers` are
            // the LOCKED screens (round 7): an unlocked member of a
            // half-locked group is held by its group's locked members, and
            // those are named, as the locked error names them
            // (_lockedErrorNames).
            locked: solved.flatMap(r => r.locked).map(t => ({
                name: t.name, layerName: t.layerName || t.layer.name,
                layers: this._lockedErrorNames((t.members ? t.members.map(m => m.layer) : [t.layer])
                    .filter(l => this._layerLocked(l))),
            })),
            // Partly-filled multis on hidden screens: held where they are
            // (a hidden screen keeps its slots and loads no leg), so they
            // are not among the multis searched (round 7).
            // `layers` are the hidden screens, once each: a shared box only
            // hidden screens fill says "WALL A and WALL B are hidden".
            hidden: solved.flatMap(r => r.hidden || []).map(t => ({
                name: t.name, layerName: t.layerName || t.layer.name,
                layers: [...new Set((t.members ? t.members.map(m => m.layer) : [t.layer])
                    .map(l => l.name))],
            })),
            twofers,
            moves,
        };
    }

    // Each 3-phase distro's leg amps, for the log's before and after
    // (2026-11-19): { name: { X, Y, Z, imb } } with amps to a tenth and the
    // imbalance %, for `ids` (every distro with legs when null).
    _balanceLegsForLog(ids = null) {
        const out = {};
        this._circuitTailCache = null;
        let loads = [];
        try { loads = this.getDistroLoads(); } catch (e) { return out; }
        for (const b of loads) {
            if (!b.id || !b.legs || (ids && !ids.has(b.id))) continue;
            const legs = {};
            (b.legs.names || []).forEach((k, i) => {
                const label = (b.legs.labels && b.legs.labels[i]) || k;
                legs[label] = Math.round(((b.legs[k] && b.legs[k].amps) || 0) * 10) / 10;
            });
            legs.imb = Math.round((b.imbalancePct || 0) * 10) / 10;
            // a distro carrying screens planned by average reads at
            // average (owner, 2026-12-17): the legs at max beside them
            if (b.max && b.max.legs) {
                const atMax = {};
                (b.legs.names || []).forEach((k, i) => {
                    const label = (b.legs.labels && b.legs.labels[i]) || k;
                    atMax[label] = Math.round(((b.max.legs[k] && b.max.legs[k].amps) || 0) * 10) / 10;
                });
                legs.atMax = atMax;
            }
            out[b.name] = legs;
        }
        return out;
    }

    _balanceLegsText(legs) {
        return Object.entries(legs || {}).map(([name, l]) => {
            const parts = Object.entries(l).filter(([k]) => k !== 'imb' && k !== 'atMax').map(([k, a]) => `${k} ${a} A`);
            const atMax = l.atMax
                ? ` (at max ${Object.entries(l.atMax).map(([k, a]) => `${k} ${a} A`).join(', ')})` : '';
            return `${name} ${parts.join(', ')} (${l.imb}% off even)${atMax}`;
        }).join('; ');
    }

    applyPhaseBalance(moves) {
        const logIds = new Set((moves || []).map(m => m && m.distroId).filter(Boolean));
        const legsBefore = this._balanceLegsForLog(logIds.size ? logIds : null);
        const done = (n) => {
            // The log's line (2026-11-19): what moved, and every leg before
            // and after, so an Apply that changed nothing says so.
            const legsAfter = this._balanceLegsForLog(logIds.size ? logIds : null);
            const tails = (xs) => (Array.isArray(xs) ? xs.join(',') : '?');
            sendClientLog('phase_balance_applied', {
                moves: (moves || []).length, screens: n,
                multis: (moves || []).slice(0, 12).filter(Boolean).map(m => `${m.name || `multi ${m.soca}`} `
                    + `(${m.layerName || (m.layerId != null ? `#${m.layerId}` : 'breakout boxes')})`
                    + (m.to && m.to.length ? ` breakers ${tails(m.from)} to ${tails(m.to)}` : '')
                    + (m.boxes || []).map(b => `, ${b.text} circuit ${b.from} to ${b.to}`).join('')),
                before: legsBefore, after: legsAfter,
            }, {
                area: 'power',
                msg: `Balance applied: ${(moves || []).length} multis moved on ${n} screens. `
                    + `Before: ${this._balanceLegsText(legsBefore)}. After: ${this._balanceLegsText(legsAfter)}`,
            });
            return n;
        };
        const touched = new Set();
        // A locked screen keeps its breakers (the owner's ruling,
        // 2026-10-16): a move that would write one is left out - a shared
        // box's move whole - and the locked screens are named once. The
        // search already holds locked screens fixed, so this only meets a
        // move from somewhere else.
        const byId = (id) => (this.project.layers || []).find(l => l.id === id);
        const lockedMet = new Map();
        // And a move on a box a locked screen shares is put back whole with
        // the rest when it would deal the locked screen's tails again
        // (_lockedPowerTrial).
        const shared = this._lockedPowerTrial();
        const boxStore = this.project.boxPower;
        const boxesWere = boxStore ? JSON.stringify(boxStore) : null;
        const open = [];
        for (const m of moves || []) {
            const ids = (m.members && m.members.length)
                ? m.members.map(mem => mem.layerId) : [m.layerId];
            const locked = ids.map(byId).filter(l => l && this._layerLocked(l));
            if (locked.length) {
                locked.forEach(l => lockedMet.set(l.id, l));
                continue;
            }
            open.push(m);
        }
        const wrote = this._balanceWriteMoves(open);
        wrote.layers.forEach(l => touched.add(l));
        this._showLockedError([...lockedMet.values()]);
        this._circuitTailCache = null;
        if (shared()) {
            if (wrote.boxes) {
                this.project.boxPower = JSON.parse(boxesWere);
                this._boxPowerForget();
            }
            sendClientLog('phase_balance_refused', {
                moves: (moves || []).length,
                why: 'a locked screen shares a box the moves would deal again',
            }, { area: 'power', level: 'warn' });
            return 0;
        }
        if (lockedMet.size) {
            sendClientLog('phase_balance_held', {
                why: 'locked screens keep their breakers',
                screens: [...lockedMet.values()].map(l => l.name),
            }, { area: 'power', level: 'warn' });
        }
        // One undo step, the boxes with the circuits. (The boxes' store is
        // in it before it is taken, and is saved with the distros.)
        if (touched.size) this.updateLayers([...touched], true, 'Balance Phase Legs');
        else if (wrote.boxes) this.saveState('Balance Phase Legs');
        if (wrote.boxes) {
            this._persistBoxPower();
            this.boxPowerRefreshViews();
        }
        return done(touched.size);
    }

    // Show what the balancer found and let the user accept or decline it.
    // Advisory by design: this moves a multi to a different set of breakers
    // on paper, and somebody still has to plug it in that way.
    //
    // Scoped to one distro when `distroId` is given - the per-distro
    // Balance button's dialog reports that distro's before/after and moves
    // only its multis. With nothing movable it STATES why (full multis,
    // clashed boxes, assignments the plan no longer produces, locked
    // screens) rather than computing silently to a no-op: the reference
    // show read that silence as "balancing won't calculate".
    showBalanceDialog(distroId) {
        const r = this.suggestPhaseBalance(distroId);
        // The log's line for what the balancer found (2026-11-19): the
        // imbalance and busiest leg before and after, the moves offered,
        // and why there are none when there are none.
        try {
            const d0 = distroId ? this.getDistros().find(d => d.id === distroId) : null;
            const held = [];
            if (!r.targets.length) held.push('no partly-filled multis to move');
            if ((r.locked || []).length) held.push(`${r.locked.length} held by locked screens`);
            if ((r.hidden || []).length) held.push(`${r.hidden.length} on hidden screens`);
            if (r.blockedByBusiest) held.push('a better spread would load the busiest leg more');
            if ((r.heldBoxes || []).length) {
                const whys = lrdI18n.within('en', () => r.heldBoxes.map(b => `${b.text} (${b.at}) ${b.why}`));
                held.push(`breakout boxes held: ${whys.join(', ')}`);
            }
            if (!r.exhaustive) held.push(`best found in ${r.searched} of ${r.total} arrangements`);
            const pct = (x) => `${Math.round((x || 0) * 10) / 10}%`;
            const amps = (x) => `${Math.round((x || 0) * 10) / 10} A`;
            sendClientLog('phase_balance_suggested', {
                distro: d0 ? this.distroLabel(d0) : 'every distro',
                before: { imb: r.before, busiest: r.beforeBusiest, neutral: r.beforeNeutral },
                after: { imb: r.after, busiest: r.afterBusiest, neutral: r.afterNeutral },
                moves: r.moves.length, searched: r.searched, exhaustive: r.exhaustive,
                ...(held.length ? { why: held } : {}),
            }, {
                area: 'power',
                msg: `Balance suggested for ${d0 ? this.distroLabel(d0) : 'every distro'}: `
                    + `${r.moves.length} moves, imbalance ${pct(r.before)} to ${pct(r.after)}, `
                    + `busiest leg ${amps(r.beforeBusiest)} to ${amps(r.afterBusiest)}`
                    + (held.length ? ` (${held.join('; ')})` : ''),
            });
        } catch (e) { /* the log never breaks the dialog */ }
        const ID = 'balance-modal';
        document.getElementById(ID)?.remove();
        const esc = (s) => this._esc ? this._esc(s) : s;
        const gain = r.before - r.after;
        const distro = distroId
            ? this.getDistros().find(d => d.id === distroId) : null;
        const stays = (l) => _h('{multi} ({screen}) stays where it is.', { multi: l.name, screen: l.layerName });
        const lockedLines = (r.locked || []).map(l => `${stays(l)} ${esc(this._balanceLockedText(l.layers))}`)
            .concat((r.hidden || []).map(h => `${stays(h)} ${esc(this._balanceHiddenText(h.layers || [h.layerName]))}`));
        const lockedHtml = lockedLines.length
            ? lockedLines.map(l => `<div style="color:#a6b0bb; margin:6px 0 0; padding-left:10px;">· ${l}</div>`).join('')
            : '';
        let noTargets = `<p style="margin:0; color:#a6b0bb;">${_h('Every multi on a three-phase distro is full, so the legs are already as even as the pattern allows. '
            + 'Imbalance comes from partly-filled multis, and there are none here.')}</p>`;
        if (distroId) {
            const b = this._balanceBlockers(distroId);
            const lines = [];
            if (b.full.length) {
                const multis = b.full.map(f => f.name).join(', ');
                lines.push(b.full.length === 1
                    ? _h('{multis} is full. With every circuit taken the legs are already as even as they get, so there is nothing to choose.', { multis })
                    : _h('{multis} are full. With every circuit taken the legs are already as even as they get, so there is nothing to choose.', { multis }));
            }
            b.crowded.forEach(c => lines.push(this._balanceCrowdedHtml(c)));
            b.clashed.forEach(c => {
                const say = { multi: c.name, screens: c.layers, n: c.size };
                lines.push(!c.overflow ? _h('{multi} ({screens}) is shared with a circuit claimed twice. Resolve the clash first.', say)
                    : Number.isFinite(c.size)
                        ? _h('{multi} ({screens}) is shared with more circuits than the {n} it holds. Resolve the clash first.', say)
                        : _h('{multi} ({screens}) is shared with more circuits than it holds. Resolve the clash first.', say));
            });
            b.phantom.forEach(p => lines.push(esc(_tn('{screen} assigns a multi to this distro but {reason}',
                '{screen} assigns {n} multis to this distro but {reason}', p.count, { screen: p.layers, reason: p.reason }))));
            lines.push(...lockedLines);
            noTargets = `<p style="margin:0 0 6px; color:#a6b0bb;">${lines.length ? _h('Nothing on this distro can move:')
                : _h('Nothing on this distro can move. No partly-filled multi lands on it.')}</p>`
                + lines.map(l => `<div style="color:#a6b0bb; margin:0 0 4px; padding-left:10px;">· ${l}</div>`).join('');
        } else if (lockedLines.length) {
            noTargets += lockedHtml;
        }
        const n = r.targets.length;
        // (one whose last circuits carry breakout boxes is full, and still
        // has a choice)
        const checked = esc(this._balanceCheckedText(r));
        const amps = (a) => `${a.toFixed(1)} A`;
        // A circuit's row reads the figure it counts at; where that is its
        // average (planned by average, owner 2026-12-14), the max is in the
        // row's hover. No mark.
        const atMaxTitle = (m, k) => {
            const mx = m.ampsMax && m.ampsMax[k];
            return mx != null && Math.abs(mx - m.amps[k]) >= 0.05
                ? ` title="${_h('At max: {amps} A. Planned by average power, it counts at its average.', { amps: mx.toFixed(1) })}"` : '';
        };
        // The breakout boxes Balance had to leave, and why; nothing is said
        // of one it could have moved (owner, 2026-12-16).
        const boxes = r.heldBoxes || [];
        const boxAt = boxes.length ? _tList(boxes.map(b => b.at)) : '';
        const boxNote = boxes.length ? `<div class="balance-boxes">${boxes.map(b =>
            `<div style="color:#a6b0bb; margin:6px 0 0; padding-left:10px;">· ${_h('{boxes} ({place}) stays where it is.', { boxes: b.text, place: b.at })} ${esc(b.why)}</div>`).join('')}</div>` : '';
        const boxMoves = r.moves.some(m => (m.boxes || []).length);
        const body = !r.targets.length
            ? `${noTargets}${boxNote}`
            : !r.moves.length && r.stuck && boxes.length
            ? `<p class="balance-boxes" style="margin:0; color:#a6b0bb;">${_h('Nothing can move: the spare circuits power breakout boxes ({places}). The imbalance stays at {pct}%. '
                    + 'Put the boxes on other circuits to free some up.', { places: boxAt, pct: r.before.toFixed(1) })}</p>${boxNote}${lockedHtml}`
            : !r.moves.length
            ? `<p style="margin:0; color:#a6b0bb;">${checked} ${esc(this._balanceNoneText(r))} ${_h('Landing them elsewhere will not help; '
                    + 'filling the short multis or moving circuits between them would.')}</p>${boxNote}${lockedHtml}`
            : `<div style="display:flex; align-items:baseline; gap:10px; margin-bottom:4px;">
                 <span style="font-size:22px; color:#e05050;">${r.before.toFixed(1)}%</span>
                 <span style="color:#7d8894;">→</span>
                 <span style="font-size:22px; color:#5fa85f;">${r.after.toFixed(1)}%</span>
                 <span style="color:#8fa0b2; font-size:11px;">${gain < -0.05
                     ? _h('worst-leg imbalance · {n} points worse', { n: (-gain).toFixed(1) })
                     : _h('worst-leg imbalance · {n} points better', { n: Math.max(0, gain).toFixed(1) })}</span>
               </div>
               <div class="balance-busiest" style="color:#8fa0b2; font-size:11px; margin-bottom:14px;">${_h('Busiest leg {before} A → {after} A', { before: r.beforeBusiest.toFixed(1), after: r.afterBusiest.toFixed(1) })}</div>
               <div style="font-size:11px; color:#8a949f; margin-bottom:6px;">${boxMoves
                   ? _h('Re-plug these circuits and breakout boxes along the same fan, with no rewiring and no re-patching:')
                   : _h('Re-plug these circuits along the same fan, with no rewiring and no re-patching:')}</div>
               ${r.moves.map(m => `
                 <div style="margin-bottom:10px;">
                   <div style="color:#e8eef5; margin-bottom:3px;">${esc(m.name)}
                     ${m.layerName ? `<span style="color:#7d8894; font-weight:400;">· ${esc(m.layerName)}</span>` : ''}</div>
                   <table style="width:100%; border-collapse:collapse; font-size:11px;">
                     ${m.to.map((p, k) => p === m.from[k] ? '' : `<tr class="balance-circuit-move"${atMaxTitle(m, k)}>
                       <td style="padding:2px 8px; color:#a6b0bb; width:40%;">${esc((m.labels || [])[k] || _t('circuit {n}', { n: k + 1 }))}
                         <span style="color:#6d7681;">(${m.amps[k].toFixed(1)} A)</span></td>
                       <td style="padding:2px 8px; color:#a6b0bb;">${_h('socket {n}', { n: m.from[k] })} → <strong style="color:#e8eef5;">${_h('socket {n}', { n: p })}</strong></td>
                     </tr>`).join('')}
                     ${(m.boxes || []).map(b => `<tr class="balance-box-move">
                       <td style="padding:2px 8px; color:#a6b0bb; width:40%;">${esc(b.text)}
                         <span style="color:#6d7681;">(${b.amps.toFixed(1)} A)</span></td>
                       <td style="padding:2px 8px; color:#a6b0bb;">${_h('socket {n}', { n: b.from })} → <strong style="color:#e8eef5;">${_h('socket {n}', { n: b.to })}</strong></td>
                     </tr>`).join('')}
                   </table>
                 </div>`).join('')}
               ${boxNote}
               ${lockedHtml}
               <div style="margin-top:12px; font-size:11px; color:#7d8894;">${r.withBoxes
                   ? _h('Balancing picks WHICH sockets of the fan a partly-filled multi and its breakout boxes use.')
                   : _h('Balancing picks WHICH sockets of the fan a partly-filled multi uses.')}
               ${_h('Skipping one lands the remainder on different legs. Circuits keep wall order across the chosen sockets, '
                   + 'so the labels still read in order across the wall.')}
               ${checked}</div>`;

        // A Soca two-fer (app-soca-twofer.js): one short line where Balance
        // moved one of its legs, fixed an OVER on it, or could not.
        const twoferHtml = (r.twofers || []).map(t => {
            const name = t.name;
            const line = t.after > BALANCE_GAIN_A
                ? _h('Soca two-fer {name} is still over a breaker. Balance found no arrangement that brings it within.', { name })
                : t.before > BALANCE_GAIN_A && r.moves.length
                ? _h('Soca two-fer {name} is back within its breakers.', { name })
                : t.moved ? _h('Soca two-fer {name} stays within its breakers.', { name }) : '';
            return line ? `<div class="balance-twofer" style="color:#a6b0bb; margin:8px 0 0;">${line}</div>` : '';
        }).join('');

        // The power in's neutral (2026-11-11, app-neutral.js): what it
        // carries now and after, against its rating where one distro is
        // read. Balancing only moves the part of it that cancels.
        let neutralHtml = '';
        if (r.beforeNeutral != null) {
            const moved = r.moves.length && r.afterNeutral != null
                && Math.abs(r.afterNeutral - r.beforeNeutral) >= 0.05;
            const checkedN = !!(r.neutral && r.neutral.checked);
            const say = { before: r.beforeNeutral.toFixed(1), after: moved ? r.afterNeutral.toFixed(1) : '',
                          rating: checkedN ? +r.neutral.ratingA.toFixed(1) : '', size: checkedN ? r.neutral.size : '' };
            const reads = moved
                ? (checkedN ? _h('Neutral on the power in: {before} A → {after} A of {rating} A ({size}% neutral).', say)
                    : _h('Neutral on the power in: {before} A → {after} A.', say))
                : (checkedN ? _h('Neutral on the power in: about {before} A of {rating} A ({size}% neutral).', say)
                    : _h('Neutral on the power in: about {before} A.', say));
            neutralHtml = `<div class="balance-neutral" style="color:#8fa0b2; font-size:11px; margin-top:12px;">${reads} `
                + `${_h("Even legs cancel on the neutral, but the LED supplies' third harmonics add up on it wherever the circuits land.")}</div>`;
        }
        const el = document.createElement('div');
        el.id = ID;
        el.className = 'modal';
        el.style.display = 'block';
        el.innerHTML = `
<div class="modal-content" style="background:#252525; border-radius:8px; padding:0; width:540px; max-width:94vw; margin:80px auto; border:1px solid #3a3a3a; overflow:hidden;">
  <div style="display:flex; align-items:center; justify-content:space-between; padding:14px 20px; border-bottom:1px solid #3a3a3a;">
    <h2 style="margin:0; font-size:15px; letter-spacing:0.5px;">${distro ? _h('BALANCE PHASE LEGS: {distro}', { distro: this.distroLabel(distro).toUpperCase() }) : _h('BALANCE PHASE LEGS')}</h2>
    <button class="btn btn-secondary balance-close" style="padding:4px 12px;">✕</button>
  </div>
  <div style="padding:16px 20px; font-size:12px; line-height:1.55;">${body}${twoferHtml}${neutralHtml}</div>
  <div style="display:flex; gap:8px; justify-content:flex-end; padding:0 20px 16px;">
    <button class="btn btn-secondary balance-reset" title="${_h('Put every multi back on its natural breaker position and number the multis again in screen order')}">${_h('Reset offsets')}</button>
    <button id="balance-leave" class="btn btn-secondary balance-close">${r.moves.length ? _h('Leave it') : _h('Close')}</button>
    ${r.moves.length ? `<button class="btn balance-apply">${_h('Apply')}</button>` : ''}
  </div>
</div>`;
        document.body.appendChild(el);
        el.querySelectorAll('.balance-close').forEach(b =>
            b.addEventListener('click', () => el.remove()));
        el.addEventListener('click', (e) => { if (e.target === el) el.remove(); });
        // Balancing renumbers labels (true tails), so refresh EVERY pane
        // that prints them - splitter rows and the label editor included,
        // plus the canvas bubbles - not just the load roll-ups. The server
        // echo would repaint them a round-trip later anyway; doing it here
        // means the left pane and the map agree the moment the dialog
        // closes (same refresh set as _writeSplitterManual).
        const refreshAll = () => {
            this.refreshDistroPanel();
            this.refreshSocaRuns();
            this.refreshSplitterPanel();
            this.updatePowerLabelEditor && this.updatePowerLabelEditor();
            if (window.canvasRenderer) window.canvasRenderer.render();
        };
        const resetBtn = el.querySelector('.balance-reset');
        if (resetBtn) resetBtn.addEventListener('click', () => {
            // A scoped dialog resets only its own distro's multis - the
            // other services' arrangements are not this button's to drop.
            this.clearPhaseBalance(distroId);
            el.remove();
            refreshAll();
        });
        const applyBtn = el.querySelector('.balance-apply');
        if (applyBtn) applyBtn.addEventListener('click', () => {
            this.applyPhaseBalance(r.moves);
            el.remove();
            refreshAll();
        });
    }

    // A multi on a connector that carries fewer circuits than it has.
    _balanceCrowdedHtml(c) {
        const say = { multi: c.name, screens: c.layers, n: c.legs, connector: c.conn, size: c.size };
        if (!c.conn) {
            return c.size === 1
                ? _h('{multi} ({screens}) has {n} circuits on a connector that carries one circuit. Move it to a multi output.', say)
                : _h('{multi} ({screens}) has {n} circuits on a connector that carries {size} circuits. Move it to a multi output.', say);
        }
        if (this._aAn(c.conn) === 'an') {
            return c.size === 1
                ? _h('{multi} ({screens}) has {n} circuits on an {connector}, which carries one circuit. Move it to a multi output.', say)
                : _h('{multi} ({screens}) has {n} circuits on an {connector}, which carries {size} circuits. Move it to a multi output.', say);
        }
        return c.size === 1
            ? _h('{multi} ({screens}) has {n} circuits on a {connector}, which carries one circuit. Move it to a multi output.', say)
            : _h('{multi} ({screens}) has {n} circuits on a {connector}, which carries {size} circuits. Move it to a multi output.', say);
    }

    // How far the search went.
    _balanceCheckedText(r) {
        const n = r.targets.length;
        const say = { checked: r.searched.toLocaleString('en-US'), all: r.total.toLocaleString('en-US') };
        if (!r.exhaustive) {
            const some = r.withBoxes
                ? _tn('Checked {checked} of {all} arrangements of {n} multi and its breakout boxes.',
                      'Checked {checked} of {all} arrangements of {n} multis and their breakout boxes.', n, say)
                : _tn('Checked {checked} of {all} arrangements of {n} partly-filled multi.',
                      'Checked {checked} of {all} arrangements of {n} partly-filled multis.', n, say);
            return `${some} ${_t('That is too many to try them all, so this is the best found, not necessarily the best there is.')}`;
        }
        if (r.searched === 1) {
            return r.withBoxes
                ? _tn('Checked the only arrangement of {n} multi and its breakout boxes.',
                      'Checked the only arrangement of {n} multis and their breakout boxes.', n)
                : _tn('Checked the only arrangement of {n} partly-filled multi.',
                      'Checked the only arrangement of {n} partly-filled multis.', n);
        }
        return r.withBoxes
            ? _tn('Checked all {checked} arrangements of {n} multi and its breakout boxes.',
                  'Checked all {checked} arrangements of {n} multis and their breakout boxes.', n, say)
            : _tn('Checked all {checked} arrangements of {n} partly-filled multi.',
                  'Checked all {checked} arrangements of {n} partly-filled multis.', n, say);
    }

    // Nothing better was there, or was found.
    _balanceNoneText(r) {
        const say = { pct: r.before.toFixed(1), amps: r.blockedByBusiest ? r.beforeBusiest.toFixed(1) : '' };
        if (r.blockedByBusiest) {
            return r.exhaustive
                ? _t('None beats the current {pct}% imbalance without loading the busiest leg harder than its {amps} A today.', say)
                : _t('None found beats the current {pct}% imbalance without loading the busiest leg harder than its {amps} A today.', say);
        }
        return r.exhaustive ? _t('None beats the current {pct}% imbalance.', say)
            : _t('None found beats the current {pct}% imbalance.', say);
    }

    // Plain-language explanation of what the phasing schemes mean and why the
    // choice changes the leg loads. Built on demand rather than living in
    // index.html so the copy sits next to the math it describes.
    //
    // The scheme table is GENERATED from powerPhasingSchemes and the leg map
    // itself: names come from the same records the select prints, and the
    // circuit row is read out of _circuitLegs. A user asked what the
    // difference between "line-to-line" and "paired" was because the same
    // scheme was named one way here and another way there; nothing here
    // restates a name or a mapping in prose, so they cannot drift apart again.
    showPhasingHelp() {
        const ID = 'phasing-help-modal';
        document.getElementById(ID)?.remove();
        const schemes = this.powerPhasingSchemes();
        const byId = (id) => schemes.find(s => s.id === id);
        // the six positions of the fan, straight out of the leg map
        const spread = (id) => [1, 2, 3, 4, 5, 6]
            .map(i => this._circuitLegs(i, id).join('')).join(' ');
        const el = document.createElement('div');
        el.id = ID;
        el.className = 'modal';
        el.style.display = 'block';
        el.innerHTML = `
<div class="modal-content" style="background:#252525; border-radius:8px; padding:0; width:660px; max-width:94vw; margin:60px auto; border:1px solid #3a3a3a; display:flex; flex-direction:column; max-height:calc(100vh - 120px); overflow:hidden;">
  <div style="display:flex; align-items:center; justify-content:space-between; padding:14px 20px; border-bottom:1px solid #3a3a3a;">
    <h2 style="margin:0; font-size:15px; letter-spacing:0.5px;">${_h('HOW MULTIS LAND ON THE PHASE LEGS')}</h2>
    <button class="btn btn-secondary phasing-help-close" style="padding:4px 12px;">✕</button>
  </div>
  <div class="phasing-help" style="padding:16px 20px; overflow-y:auto; font-size:12px; color:#c3ccd6; line-height:1.6;">

    <p class="phasing-help-lead" style="margin:0 0 14px;">${_h('<strong>A distro powered from camlock is three-phase. Every circuit coming off the breakout is single-phase</strong>, '
        + 'whether it sits on one hot and a neutral, or across two hots with no neutral. Three-phase never reaches a panel. '
        + 'The legs only decide <em>which</em> hots each circuit sits across, and therefore how the load spreads over the service.')}</p>

    <div style="background:#2b2f35; border-left:3px solid #4a6fa5; padding:10px 12px; border-radius:0 4px 4px 0; margin:0 0 14px;">
      <div style="color:#e8eef5; margin-bottom:5px;">${_h('Two things vary, and they are independent')}</div>
      <div style="color:#a6b0bb; margin-bottom:8px;">${_h('Every scheme is named for both, coupling first, order second, so <em>{one}</em> and <em>{other}</em> are the same coupling '
          + 'dealt differently, not two answers to one question.', { one: byId('paired-ll').name, other: byId('rotating-ll').name })}</div>
      <table style="width:100%; border-collapse:collapse;">
        <tr>
          <td style="padding:3px 8px 3px 0; vertical-align:top; color:#e8eef5; white-space:nowrap;">${_h('Coupling')}</td>
          <td style="padding:3px 0; color:#a6b0bb;">${_h('<strong>Line-to-neutral</strong> is one hot and a neutral (X). <strong>Line-to-line</strong> is two hots and no neutral (XY). '
              + 'This is the electrical relationship, and it follows the circuit voltage: line-to-neutral runs at the service divided by √3: '
              + '120 V off a 208 V service, 230 V off a 400 V one.')}</td>
        </tr>
        <tr>
          <td style="padding:3px 8px 3px 0; vertical-align:top; color:#e8eef5; white-space:nowrap;">${_h('Order')}</td>
          <td style="padding:3px 0; color:#a6b0bb;">${_h('<strong>Rotating</strong> advances on every circuit (X Y Z X Y Z). <strong>Paired</strong> puts two consecutive circuits '
              + 'on the same assignment before advancing (X X Y Y Z Z). This is how the distro is wired internally, which is why it is a setting '
              + 'here and not something the voltage can answer.')}</td>
        </tr>
      </table>
    </div>

    <div class="phasing-help-warn" style="background:#3a2626; border-left:3px solid #b34a3a; padding:10px 12px; border-radius:0 4px 4px 0; margin:0 0 14px; color:#e0c0ba;">
      ${_h('<strong>No standard assigns a circuit to a leg.</strong> ANSI E1.80, USITT RP-1 and NEC 520.68 all cover the <em>pinout</em> '
          + "(which pin carries which circuit's conductors), and none of them assigns a circuit to a leg. No major distro manufacturer publishes "
          + "a universal mapping. Motion Laboratories' own maintenance manual says to \"verify the pinout of each output, including that the "
          + 'correct phase is on the correct pin per the pinout. (The pinout is marked on the panel near the output devices.)" '
          + '<strong>Read the unit.</strong>')}
    </div>

    <p style="margin:0 0 14px; color:#a6b0bb;">${_h('What every source does agree on is the <em>balance goal</em>: two circuits per leg line-to-neutral, two circuits per leg-pair line-to-line. '
        + 'Only the order varies, and the order is exactly what decides where a partly-filled multi dumps its remainder. '
        + 'Each pattern below is documented on a real distro or rack, none is a default.')}</p>

    <table class="phasing-scheme-table" style="width:100%; border-collapse:collapse; margin-bottom:10px;">
      <tr style="border-bottom:1px solid #3a3a3a;">
        <th style="text-align:left; padding:6px 8px; font-size:10px; color:#8a949f; text-transform:uppercase;">${_h('Scheme')}</th>
        <th style="text-align:left; padding:6px 8px; font-size:10px; color:#8a949f; text-transform:uppercase;">${_h('Circuits 1-6')}</th>
        <th style="text-align:left; padding:6px 8px; font-size:10px; color:#8a949f; text-transform:uppercase;">${_h('Where it is documented')}</th>
      </tr>
      ${schemes.map(sc => `
      <tr style="border-bottom:1px solid #303030;">
        <td style="padding:8px; vertical-align:top; color:#e8eef5;">${this._esc(sc.name)}<br><span style="color:#7d8894; font-size:11px;">${sc.lineToLine ? _h('two hots, no neutral') : _h('one hot and a neutral')}</span></td>
        <td style="padding:8px; vertical-align:top; font-family:ui-monospace,Menlo,monospace; font-size:11px;">${spread(sc.id)}</td>
        <td style="padding:8px; vertical-align:top; color:#a6b0bb;">${this._esc(_t(sc.where))}</td>
      </tr>`).join('')}
    </table>

    <p style="margin:0 0 16px; color:#a6b0bb;">${_h('The two paired line-to-line schemes differ only in the order the pairs come round: <em>{one}</em> follows the cyclic order X → Y → Z → X, '
        + 'the way AB → BC → CA does, and <em>{other}</em> does not. That is the ordering fact, not a ranking. Neither is a default, '
        + 'and the only way to know which one a given soca uses is to read it.', { one: byId('paired-ll-alt').pattern, other: byId('paired-ll').pattern })}</p>

    <div style="background:#2b2f35; border-left:3px solid #4a6fa5; padding:10px 12px; border-radius:0 4px 4px 0;">
      <div style="color:#e8eef5; margin-bottom:5px;">${_h('Why your legs are uneven')}</div>
      <div style="color:#a6b0bb;">${_h('Imbalance almost always comes from <strong>partly-filled multis</strong>, not from the screens. A full 6-circuit multi balances itself under any scheme. '
          + 'A multi that stops at 4 or 5 circuits dumps its remainder onto whichever legs come first in the pattern. With paired legs that is always X. '
          + 'Fill the multi, move a circuit to another multi, or use the rotating pattern if the distro is wired that way.')}</div>
    </div>

    <div style="margin-top:14px; color:#7d8894; font-size:11px;">
      ${_h("Per-leg current is a phasor sum, not a straight addition: a line-to-line circuit is one load drawing the <em>same</em> current in both its legs, "
          + "sitting ±30° off each leg's line-to-neutral reference. Imbalance is NEMA-style: the largest deviation from the average of the three legs.")}
      </div>
  </div>
</div>`;
        document.body.appendChild(el);
        el.querySelector('.phasing-help-close').addEventListener('click', () => el.remove());
        el.addEventListener('click', (e) => { if (e.target === el) el.remove(); });
    }

    // How a distro lands a multi's 6 circuits on its phase legs.
    //
    // This is a property of the DISTRO's internal bus and breaker
    // arrangement. It is NOT the connector pinout: ANSI E1.80-2024 defines
    // 120V Type U and 208V Types C/D/E, but those describe which PIN carries
    // which circuit's conductors - the standard's own table key is only
    // "L = Ungrounded Circuit Conductor" and it never assigns a circuit to
    // L1, L2 or L3. Two distros with identical E1.80 pinouts can still land
    // their circuits on different legs. Read the distro, not the connector.
    //
    // Every pattern below is documented on a real North American distro or
    // rack. There is no national standard for phase rotation - a search of
    // E1.80, USITT RP-1, NEC 520.68, and the published material from every
    // major distro manufacturer turned up nothing that assigns a circuit to
    // a leg. Motion Laboratories' own maintenance manual says to "verify the
    // pinout of each output, including that the correct phase is on the
    // correct pin per the pinout. (The pinout is marked on the panel near the
    // output devices.)" That is the industry position: read the unit.
    //
    // What IS consistent across every source is the balance goal - two
    // circuits per leg line-to-neutral, two circuits per leg-PAIR
    // line-to-line. Only the order varies, and the order is what changes a
    // partly-filled multi.
    //
    // NAMING. A scheme varies along TWO independent axes and the name gives
    // both, coupling first, order second:
    //   coupling  line-to-neutral (one leg, X) or line-to-line (two, XY)
    //   order     rotating (advance every circuit) or paired (two circuits
    //             on one assignment, then advance)
    // Naming only one axis made two orthogonal things look like alternatives
    // - the same scheme read as "paired" in the list and "line-to-line" on
    // the derived entry, and a user asked what the difference was. `name` is
    // therefore COMPUTED from the axes so no caller can spell it its own way.
    //
    // The volts are deliberately not in the name: line-to-neutral is 120V on
    // a 208V service and 230V on a 400V one, so the figure belongs to the
    // SERVICE, not the scheme. It is derived as V / sqrt(3) where it helps.
    powerPhasingSchemes() {
        // The words are read only where they are shown: this runs in every
        // load sum.
        const named = (s) => ({
            ...s,
            get coupling() { return s.lineToLine ? _t('Line-to-line') : _t('Line-to-neutral'); },
            get name() {
                const say = { pattern: s.pattern };
                if (s.lineToLine) {
                    return s.order === 'paired' ? _t('Line-to-line, paired ({pattern})', say)
                        : _t('Line-to-line, rotating ({pattern})', say);
                }
                return s.order === 'paired' ? _t('Line-to-neutral, paired ({pattern})', say)
                    : _t('Line-to-neutral, rotating ({pattern})', say);
            },
        });
        return [
            { id: 'rotating-ln', lineToLine: false, order: 'rotating',
              pattern: 'X Y Z X Y Z',
              where: _tk('Published phasing sheet for a 36-way house distro. No practitioner source corroborates it, so confirm before relying on it.') },
            { id: 'paired-ln', lineToLine: false, order: 'paired',
              pattern: 'X X Y Y Z Z',
              where: _tk('What several practitioners report as usual.') },
            { id: 'paired-ll', lineToLine: true, order: 'paired',
              pattern: 'XY ZX YZ',
              where: _tk('Two independent rental houses publish this exact map.') },
            { id: 'paired-ll-alt', lineToLine: true, order: 'paired',
              pattern: 'XY YZ ZX',
              where: _tk('Same grouping, other pair order, published as the Strand LightRack module pinout.') },
            { id: 'rotating-ll', lineToLine: true, order: 'rotating',
              pattern: 'XY XZ YZ',
              where: _tk('Reported as a competing family. Spreads a partly-filled multi best.') }
        ].map(named);
    }

    // Default scheme for a distro: line-to-line when the circuit voltage
    // matches the service voltage (208V circuits on a 208V wye), otherwise
    // line-to-neutral.
    // 1.5: on a distro with a SYSTEM, "matches" is which of the system's
    // figures the circuit voltage is, by nominal name (_distroLineToLine)
    // - a 230V circuit on 230/400 is line-to-neutral (bug fix 1). An old
    // record with no system keeps the old test, within a volt of the
    // service voltage. An EU distro can also be wired whole multi on one
    // leg (_distroExtraSchemes).
    powerPhasingFor(distro, circuitVoltage) {
        const schemes = this.powerPhasingSchemes();
        const extra = distro && distro.system && typeof this._distroExtraSchemes === 'function'
            ? this._distroExtraSchemes(distro) : [];
        const explicit = distro && distro.phasing
            && (schemes.find(s => s.id === distro.phasing)
                || extra.find(s => s.id === distro.phasing));
        if (explicit) return explicit;
        const ll = !!distro && circuitVoltage > 0 && this._distroLineToLine(distro, circuitVoltage);
        return schemes.find(s => s.id === (ll ? 'paired-ll' : 'rotating-ln'));
    }

    // The circuit voltage this distro actually sees: whatever the screens
    // feeding it run at, walked in the SAME order getDistroLoads walks them so
    // the select and the leg math can never name two different schemes.
    //
    // A distro with nothing assigned yet has no evidence to read, so it is
    // taken at its word - a service whose circuits sit at the service voltage,
    // which is what choosing 208V means. It is a default like any other here
    // and the moment a multi lands on the distro the real circuit voltage
    // replaces it.
    distroCircuitVoltage(distro) {
        if (!distro || !this.project) return 0;
        let seen = null;
        for (const layer of this.project.layers || []) {
            if ((layer.type || 'screen') !== 'screen') continue;
            const assign = layer.powerSocaDistro || {};
            const plan = this.getSocaPlan(layer);
            const on = plan.filter(s => assign[s.soca] === distro.id);
            if (!on.length) continue;
            seen = on[on.length - 1].spec ? on[on.length - 1].spec.volts
                : (parseFloat(layer.powerVoltage) || 0);
        }
        return seen === null ? (Number(distro.voltage) || 0) : seen;
    }

    // What the phasing control has to say out loud: the scheme in force, and
    // whether it is DERIVED from the voltage or was picked by hand.
    //
    // Two distros can run the same scheme, one because somebody read the box
    // and one because nobody has - and only the first survives a voltage
    // change. Without this distinction on screen "a manual choice overrides
    // the default" is a rule the user cannot see operating.
    distroPhasingState(distro) {
        if (distro && typeof this._ensureDistroSystem === 'function') {
            this._ensureDistroSystem(distro);
        }
        const schemes = this.powerPhasingSchemes();
        const extra = distro && typeof this._distroExtraSchemes === 'function'
            ? this._distroExtraSchemes(distro) : [];
        const chosen = distro && distro.phasing
            && (schemes.find(s => s.id === distro.phasing)
                || extra.find(s => s.id === distro.phasing));
        const circuitV = this.distroCircuitVoltage(distro);
        // Ask for the derived answer explicitly rather than reading it off
        // powerPhasingFor(distro, ...), which would hand back the explicit
        // choice and hide what the voltage would have chosen.
        const derived = this.powerPhasingFor(
            { voltage: distro && distro.voltage, system: distro && distro.system,
              phasing: null }, circuitV);
        return {
            explicit: !!chosen,
            derived,
            circuitVoltage: circuitV,
            scheme: chosen || derived
        };
    }

    // Order a leg pair cyclically (X>Y>Z>X). The first leg of the cyclic pair
    // carries the line-to-line current at +30 deg relative to its own
    // line-to-neutral voltage, the second at -30 deg.
    _cyclicPair(a, b) {
        const C = ['X', 'Y', 'Z'];
        const ia = C.indexOf(a), ib = C.indexOf(b);
        return ib === (ia + 1) % 3 ? [a, b] : [b, a];
    }

    _addLegPhasor(store, leg, amps, degrees) {
        const r = degrees * Math.PI / 180;
        store[leg].re += amps * Math.cos(r);
        store[leg].im += amps * Math.sin(r);
    }

    // `offset` slides the used circuits along the multi's own six positions:
    // a multi with 4 circuits in use can occupy positions 1-4, 2-5 or 3-6.
    // The load does not move to another multi - it is the same 6-way fan,
    // just landed on different legs of it.
    //
    // The offset MUST be bounded by socaPhaseOffsetMax so the last circuit
    // stays within position 6. The modulo below is only a guard; if it ever
    // actually wraps, the offset was invalid and the answer is nonsense -
    // a 5-circuit multi at offset 3 would want positions 4..8, and wrapping
    // 7 and 8 back to 1 and 2 silently invents a plan nobody can patch.
    //
    // `boxSize` is the fan the positions index into. A 3-tail L21-30 box
    // has no order axis to choose - one circuit per assignment - so its
    // line-to-line map is the fixed cyclic pair walk (XY YZ ZX, the box's
    // own internal wiring) whatever paired/rotating scheme the distro
    // runs its socas on, and its line-to-neutral map is one leg per tail.
    _circuitLegs(legIndex, schemeId, offset = 0, boxSize = 6) {
        const size = Number(boxSize) === 3 ? 3 : 6;
        const i = ((legIndex - 1 + (Number(offset) || 0)) % size + size) % size;
        if (size === 3) {
            const ln = schemeId === 'paired-ln' || schemeId === 'rotating-ln';
            if (ln) return [['X'], ['Y'], ['Z']][i];
            return [['X','Y'], ['Y','Z'], ['Z','X']][i];
        }
        if (schemeId === 'paired-ll') return [['X','Y'], ['X','Y'], ['Z','X'], ['Z','X'], ['Y','Z'], ['Y','Z']][i];
        if (schemeId === 'paired-ll-alt') return [['X','Y'], ['X','Y'], ['Y','Z'], ['Y','Z'], ['Z','X'], ['Z','X']][i];
        if (schemeId === 'rotating-ll') return [['X','Y'], ['X','Z'], ['Y','Z'], ['X','Y'], ['X','Z'], ['Y','Z']][i];
        if (schemeId === 'paired-ln') return [['X'], ['X'], ['Y'], ['Y'], ['Z'], ['Z']][i];
        return [['X', 'Y', 'Z'][i % 3]];
    }

    // How far a multi's used circuits can slide as a BLOCK before the last
    // one runs off the end of the fan. Kept for the legacy block model;
    // socaCircuitPositions supersedes it.
    socaPhaseOffsetMax(legsUsed, boxSize = 6) {
        return Math.max(0, (Number(boxSize) || 6) - (Number(legsUsed) || 6));
    }

    // Which position on the multi's 6-way fan each used circuit occupies.
    //
    // WALL-ORDER RULE (user decision, fixed): balancing - or anything else -
    // only ever chooses WHICH tails of the fan are in use (the SET). The
    // assignment of circuits to the chosen tails is always wall order ->
    // ascending tail number, so a wall using tails {1,2,3,5,6} reads
    // S1-1, S1-2, S1-3, S1-5, S1-6 left to right, never a permutation.
    // Stored arrays are therefore sorted ascending ON READ: projects that
    // still carry a permutation from the old balancer ([6,2,5,1,3]) or a
    // rotation ([5,6,1,2,3]) display wall-ordered immediately, keeping the
    // same occupied tails, without a re-balance.
    //
    // Returns a position (1-6) per used circuit, ascending in circuit
    // (wall) order. Falls back to the legacy block offset - which selects
    // the occupied tails off+1..off+L, already ascending - then to the
    // natural 1..L.
    socaCircuitPositions(layer, socaNum, legsUsed) {
        // A multi holding the place of a cleared circuit not drawn yet
        // (app-clear-runs.js): its circuits keep the tails they had.
        const kept = typeof this._clearedSocaTails === 'function'
            ? this._clearedSocaTails(layer, socaNum, legsUsed) : null;
        if (kept) return kept;
        const size = this.socaBoxSize(layer, socaNum);
        const L = Math.max(0, Math.min(size, Number(legsUsed) || 0));
        const saved = ((layer && layer.powerSocaPhasePos) || {})[socaNum];
        if (Array.isArray(saved) && saved.length === L
            && saved.every(p => Number.isInteger(p) && p >= 1 && p <= size)
            && new Set(saved).size === L) {
            return saved.slice().sort((a, b) => a - b);
        }
        // A multi PINNED to a number can be sharing one physical box with a
        // multi on another screen, and then its unstored default is not the
        // natural 1..L - it is the box's NEXT FREE tails, dealt in
        // _resolveSharedSocas with every member on the table. Read the dealt
        // answer rather than re-deriving it here; a pin the naming pass has
        // not resolved (mid-build, an orphan screen) falls through to the
        // legacy default below.
        if (layer && (layer.powerSocaDistro || {})[socaNum]) {
            const pin = parseInt((layer.powerSocaNumber || {})[socaNum], 10);
            if (Number.isFinite(pin) && pin >= 1) {
                const rec = this._powerNaming(layer).socas.get(Number(socaNum));
                if (rec && Array.isArray(rec.positions)
                        && rec.positions.length === (Number(legsUsed) || 0)) {
                    return rec.positions.slice();
                }
            } else if (this.project && this.project.boxPower) {
                // an auto multi dealt beside a breakout box's circuit
                // (_dealAutosBesideBoxes); while the index is being built
                // its natural sockets stand
                if (!this._circuitTailCache) this._powerNaming(layer);
                const entry = this._circuitTailCache && this._circuitTailCache.get(layer);
                const rec = entry ? entry.socas.get(Number(socaNum)) : null;
                if (rec && rec.besideBox && rec.positions.length === (Number(legsUsed) || 0)) return rec.positions.slice();
            }
        }
        const off = this.socaPhaseOffset(layer, socaNum, L);
        return Array.from({ length: L }, (_, i) => i + 1 + off);
    }

    // The scheme ONE CIRCUIT actually lands with: coupling is physics -
    // a 110V Edison circuit needs a hot and a neutral, a 208V circuit two
    // hots - so the circuit's own voltage decides line-to-neutral vs
    // line-to-line, and only the dealing ORDER is the distro's wiring to
    // declare. An explicit distro scheme therefore applies to a circuit
    // only when its coupling matches what that circuit's voltage derives;
    // otherwise the voltage's own derived default takes over for that
    // circuit alone. This is what lets a 110V multi and a 208V multi share
    // one distro without the explicit choice pairing up Edison circuits:
    // the 110V circuits ride one leg each, the 208V circuits their pairs
    // (user ruling, 2026-08-28). The gear select still shows a mismatched
    // explicit choice and says so - paperwork is displayed, never obeyed
    // into an impossible hookup.
    _circuitSchemeFor(distro, circuitVoltage) {
        if (distro && typeof this._ensureDistroSystem === 'function') {
            this._ensureDistroSystem(distro);
        }
        const derived = this.powerPhasingFor(
            { voltage: distro && distro.voltage, system: distro && distro.system,
              phasing: null },
            circuitVoltage);
        const chosen = this.powerPhasingFor(distro, circuitVoltage);
        return chosen.lineToLine === derived.lineToLine ? chosen : derived;
    }

    // Positions must be a set of distinct 1-6 values, one per used circuit -
    // two circuits cannot share a tail. Only the SET matters (wall-order
    // rule): stored sorted ascending, and a permutation of 1..L is the
    // natural arrangement - but only on a multi that owns its whole box.
    // On a SHARED box tails 1..L are one specific claim among six, not a
    // default: dropping the store there hands the member back to the deal,
    // and the deal answers by layer order - which is exactly how "put me
    // back on 1-4" once evaporated and let the joiner keep tail 1.
    setSocaCircuitPositions(layer, socaNum, positions, legsUsed) {
        if (!layer) return false;
        // A locked screen keeps its tails, and so does a locked screen on
        // a box this one shares: a move that would deal them again is put
        // back whole, the screen named (_lockedPowerTrial).
        if (this._lockedRefused(layer)) return false;
        const size = this.socaBoxSize(layer, socaNum);
        const L = Math.max(0, Math.min(size, Number(legsUsed) || 0));
        const ok = Array.isArray(positions) && positions.length === L
            && positions.every(p => Number.isInteger(p) && p >= 1 && p <= size)
            && new Set(positions).size === L;
        if (!ok) return false;
        // never onto a circuit that powers a breakout box
        const rec = this._powerNaming(layer).socas.get(Number(socaNum));
        const onBox = rec && rec.distroId && typeof this.boxPowerTailsOn === 'function'
            ? [...this.boxPowerTailsOn(rec.distroId, rec.number)]
                .filter(t => positions.includes(t) && !(rec.positions || []).includes(t)) : [];
        if (onBox.length) {
            this._toast(_t('{boxes}. Pick another circuit, or remove its power first.',
                { boxes: this.boxPowerTailsText(rec.distroId, rec.number, onBox) }), true, 6000);
            return false;
        }
        const shared = this._lockedPowerTrial();
        const store = layer.powerSocaPhasePos || (layer.powerSocaPhasePos = {});
        const sorted = positions.slice().sort((a, b) => a - b);
        const natural = sorted.every((p, i) => p === i + 1);
        if (natural && !this.getSocaShare(layer, socaNum)) {
            delete store[socaNum];
        } else {
            store[socaNum] = sorted;
        }
        this._circuitTailCache = null;
        if (shared()) return false;
        this.updateLayers([layer], true, 'Move Circuits');
        return true;
    }

    // Which position within the multi the first used circuit sits on (0-based).
    // Clamped on read as well as on write, so a stored value that is no longer
    // valid - the screen shed a circuit since it was set - degrades to the
    // nearest legal position instead of wrapping off the end.
    socaPhaseOffset(layer, socaNum, legsUsed) {
        const map = (layer && layer.powerSocaPhaseOffset) || {};
        const raw = Math.max(0, Number(map[socaNum]) || 0);
        return Math.min(raw,
            this.socaPhaseOffsetMax(legsUsed, this.socaBoxSize(layer, socaNum)));
    }

    setSocaPhaseOffset(layer, socaNum, offset, legsUsed) {
        if (!layer) return;
        // The same locks as a tail move (setSocaCircuitPositions).
        if (this._lockedRefused(layer)) return;
        const shared = this._lockedPowerTrial();
        // Always leave an object behind, never delete the property itself:
        // an absent key is simply missing from the update payload and the
        // server keeps whatever it had, so "clear this" would silently not
        // clear. An empty object overwrites.
        const map = layer.powerSocaPhaseOffset || (layer.powerSocaPhaseOffset = {});
        const v = Math.min(Math.max(0, Number(offset) || 0),
                           this.socaPhaseOffsetMax(legsUsed,
                               this.socaBoxSize(layer, socaNum)));
        if (v) map[socaNum] = v; else delete map[socaNum];
        this._circuitTailCache = null;
        if (shared()) return;
        this.updateLayers([layer], true, 'Set Breaker Offset');
    }

    // Drop every multi back to its natural breaker position - show-wide, or
    // only the multis assigned to one distro when `distroId` is given (the
    // scoped balance dialog's reset) - and renumber those multis in screen
    // order, the only thing that moves a multi number once it has one.
    //
    // A locked screen stays exactly as it prints. Its own stores are held
    // (_holdLockedLayers), its numbers are held (_releaseMultiNumbers), and
    // on a SHARED box its tails are held too: dropping the other members'
    // stores would re-deal the box around it and move its labels, so those
    // members are dealt, in member order, into the lowest tails the locked
    // members do not hold. Every locked screen the reset would otherwise
    // have changed is named.
    clearPhaseBalance(distroId) {
        const logIds = distroId ? new Set([distroId]) : null;
        const legsBefore = this._balanceLegsForLog(logIds);
        const screens = (this.project.layers || []).filter(l => (l.type || 'screen') === 'screen');
        // Whatever still moves a locked screen after all that holding puts
        // the whole reset back, the screen named (_lockedPowerTrial).
        const shared = this._lockedPowerTrial();
        const lockedBoxes = this._lockedSharedBoxes(screens, distroId);
        // Every screen's stores as they were, for a multi the reset has to
        // leave where it is (_resetAroundPairedRows).
        const preReset = new Map(screens.map(l => [l.id, {
            pos: JSON.stringify(l.powerSocaPhasePos || {}),
            off: JSON.stringify(l.powerSocaPhaseOffset || {}),
        }]));
        const hold = this._holdLockedLayers(screens);
        if (!distroId) {
            screens.forEach(l => { l.powerSocaPhaseOffset = {}; l.powerSocaPhasePos = {}; });
        } else {
            screens.forEach(l => {
                const assign = l.powerSocaDistro || {};
                for (const store of [l.powerSocaPhaseOffset, l.powerSocaPhasePos]) {
                    if (!store) continue;
                    for (const k of Object.keys(store)) {
                        if (assign[k] === distroId) delete store[k];
                    }
                }
            });
        }
        const lockedHit = new Map(hold.release().map(l => [l.id, l]));
        // The reset is also the one gesture that lets the multi numbers move
        // (ruling 2026-10-16): the held numbers on this distro are cleared
        // and its multis deal again in screen order, gaps closed. A locked
        // screen keeps the numbers it prints (_releaseMultiNumbers).
        if (typeof this._releaseMultiNumbers === 'function') {
            this._releaseMultiNumbers(distroId || null);
        }
        this._circuitTailCache = null;
        this._holdLockedBoxTails(lockedBoxes).forEach(l => lockedHit.set(l.id, l));
        this._showLockedError([...lockedHit.values()]);
        this._circuitTailCache = null;
        this._showPairedResetError(this._resetAroundPairedRows(screens, distroId, preReset));
        this._circuitTailCache = null;
        if (shared()) {
            sendClientLog('phase_balance_reset_refused', {
                why: 'a locked screen shares a box the reset would deal again',
            }, { area: 'power', level: 'warn' });
            return 0;
        }
        // Locked screens are not written: nothing on them changed.
        const writable = screens.filter(l => !this._layerLocked(l));
        if (writable.length) this.updateLayers(writable, true, 'Reset Phase Offsets');
        const legsAfter = this._balanceLegsForLog(logIds);
        sendClientLog('phase_balance_reset', {
            distro: distroId || 'every distro', before: legsBefore, after: legsAfter,
            ...(lockedHit.size ? { held: [...lockedHit.values()].map(l => l.name) } : {}),
        }, {
            area: 'power',
            msg: `Phase offsets reset: before ${this._balanceLegsText(legsBefore)}; after ${this._balanceLegsText(legsAfter)}`,
        });
        return screens.length;
    }

    // After a reset re-dealt the multis: on a distro whose face pairs two
    // rows (a Harting carrying the same circuits as a Socapex), no circuit
    // may end up patched through both connectors - Balance never offers
    // that, and neither may Reset. Walked in screen order with the locked
    // screens' circuits held first: a multi whose natural tails land on a
    // circuit something before it already holds is dealt, wall order, into
    // the lowest tails of its connector whose circuits are free (a shared
    // box as one unit, its members in member order). One that cannot fit
    // is left where it was before the reset and returned, to be named.
    // The circuit of a breakout box fed straight off the distro is held the
    // same way, on any distro (owner, 2026-12-15).
    // Returns [{ layer, why: 'paired' | 'box' }].
    _resetAroundPairedRows(screens, distroId, preReset) {
        const named = [];
        for (const d of this.getDistros()) {
            if (distroId && d.id !== distroId) continue;
            const face = typeof this.distroFace === 'function' ? this.distroFace(d) : null;
            const boxes = this._balanceBoxes(d);
            const paired = !!face && face.boxes.some(b => b.paired);
            if (!paired && !boxes.length) continue;
            const circuitKey = this._balanceCircuitKeyFn(d);
            const keyOf = (s, tail) => circuitKey(s.number, tail);
            const boxKeys = new Set(boxes.map(p => circuitKey(Number(p.at.number), Number(p.at.tail))));
            // the units on this distro, screen order: a lone multi, or a
            // shared box once at its first member
            const units = [];
            const seen = new Set();
            for (const layer of screens) {
                const assign = layer.powerSocaDistro || {};
                for (const s of this.getSocaPlan(layer)) {
                    if (assign[s.soca] !== d.id) continue;
                    const share = this.getSocaShare(layer, s.soca);
                    if (!share) {
                        units.push({ members: [{ layer, soca: s.soca, legs: s.legs.length }],
                                     number: s.number, s, shared: false,
                                     locked: !!this._layerLocked(layer) });
                        continue;
                    }
                    if (seen.has(share.key)) continue;
                    seen.add(share.key);
                    const members = share.members.map(m => ({
                        layer: screens.find(l => l.id === m.layerId), soca: m.soca, legs: m.legs,
                    }));
                    if (members.some(m => !m.layer)) continue;
                    units.push({ members, number: s.number, s, shared: true,
                                 locked: members.some(m => !!this._layerLocked(m.layer)) });
                }
            }
            const tailsOf = (u) => {
                this._circuitTailCache = null;
                return u.members.flatMap(m => this.socaCircuitPositions(m.layer, m.soca, m.legs));
            };
            const used = new Set(boxKeys);
            const take = (u, tails) => tails.forEach(t => used.add(keyOf(u.s, t)));
            units.filter(u => u.locked).forEach(u => take(u, tailsOf(u)));
            for (const u of units) {
                if (u.locked) continue;
                const now = tailsOf(u);
                if (now.every(t => !used.has(keyOf(u.s, t)))) { take(u, now); continue; }
                const fbox = this.faceBox(d, u.number);
                const size = Math.min(...u.members.map(m => this.socaBoxSize(m.layer, m.soca)),
                                      fbox ? fbox.size : Infinity);
                const legs = u.members.reduce((t, m) => t + m.legs, 0);
                const free = [];
                for (let t = 1; t <= size; t++) if (!used.has(keyOf(u.s, t))) free.push(t);
                if (free.length >= legs) {
                    let off = 0;
                    for (const m of u.members) {
                        const store = m.layer.powerSocaPhasePos || (m.layer.powerSocaPhasePos = {});
                        store[m.soca] = free.slice(off, off + m.legs);
                        off += m.legs;
                        const offs = m.layer.powerSocaPhaseOffset;
                        if (offs) delete offs[m.soca];
                    }
                    take(u, free.slice(0, legs));
                    continue;
                }
                // No room: back where it was before the reset.
                const why = now.some(t => boxKeys.has(keyOf(u.s, t))) ? 'box' : 'paired';
                for (const m of u.members) {
                    const was = preReset.get(m.layer.id);
                    if (!was) continue;
                    for (const [k, json] of [['powerSocaPhasePos', was.pos], ['powerSocaPhaseOffset', was.off]]) {
                        const old = JSON.parse(json);
                        const store = m.layer[k] || (m.layer[k] = {});
                        if (Object.prototype.hasOwnProperty.call(old, m.soca)) store[m.soca] = old[m.soca];
                        else delete store[m.soca];
                    }
                    named.push({ layer: m.layer, why });
                }
                take(u, tailsOf(u));
            }
        }
        this._circuitTailCache = null;
        return named;
    }

    // Name the screens a reset left where they were because their natural
    // tails would have patched a circuit through two paired connectors, or
    // put one on a breakout box's circuit.
    _showPairedResetError(held) {
        const list0 = (held || []).filter(h => h && h.layer);
        const names = [...new Set(list0.map(h => h.layer.name || `Screen ${h.layer.id}`))];
        if (!names.length || typeof this._toast !== 'function') return;
        const paired = list0.some(h => h.why === 'paired'), box = list0.some(h => h.why === 'box');
        const say = { screens: _tList(names) };
        this._toast(names.length === 1
            ? (paired && box ? _t('{screens} stays where it was: the reset would have patched a circuit through two paired connectors or put a circuit on one that powers a breakout box.', say)
                : paired ? _t('{screens} stays where it was: the reset would have patched a circuit through two paired connectors.', say)
                    : _t('{screens} stays where it was: the reset would have put a circuit on one that powers a breakout box.', say))
            : (paired && box ? _t('{screens} stay where they were: the reset would have patched a circuit through two paired connectors or put a circuit on one that powers a breakout box.', say)
                : paired ? _t('{screens} stay where they were: the reset would have patched a circuit through two paired connectors.', say)
                    : _t('{screens} stay where they were: the reset would have put a circuit on one that powers a breakout box.', say)),
            true, 5000);
    }

    // The shared boxes (on `distroId`, or any distro) with a locked member,
    // as they print now: [{ members: [{ layer, soca, legs, tails, locked,
    // store }] }] in member order. `store` is the member's stored tails as
    // they were, to put back if the box cannot be held.
    _lockedSharedBoxes(screens, distroId) {
        const out = [];
        const seen = new Set();
        for (const layer of screens) {
            const assign = layer.powerSocaDistro || {};
            for (const idx of Object.keys(assign)) {
                if (!assign[idx] || (distroId && assign[idx] !== distroId)) continue;
                const share = this.getSocaShare(layer, idx);
                if (!share || seen.has(share.key)) continue;
                seen.add(share.key);
                const members = share.members.map(m => {
                    const ml = screens.find(l => l.id === m.layerId);
                    if (!ml) return null;
                    const saved = (ml.powerSocaPhasePos || {})[m.soca];
                    return { layer: ml, soca: m.soca, legs: m.legs,
                             tails: m.tails.slice(), locked: !!this._layerLocked(ml),
                             store: Array.isArray(saved) ? saved.slice() : null };
                });
                if (members.some(m => !m)) continue;
                if (members.some(m => m.locked)) out.push({ members });
            }
        }
        return out;
    }

    // After a reset dropped the stores: where a locked member's tails moved,
    // deal the box's unlocked members into the lowest tails the locked
    // members held, so the locked tails come back exactly. Returns the
    // locked screens that needed it. Should even that not bring them back,
    // the unlocked members get their pre-reset stores again - the box is
    // left alone - and the locked screens are still named.
    _holdLockedBoxTails(boxes) {
        const hit = [];
        const tailsNow = (m) => {
            const rec = this._powerNaming(m.layer).socas.get(Number(m.soca));
            return rec && Array.isArray(rec.positions) ? rec.positions : [];
        };
        const same = (a, b) => a.length === b.length && a.every((p, i) => p === b[i]);
        for (const box of boxes) {
            const locked = box.members.filter(m => m.locked);
            this._circuitTailCache = null;
            if (locked.every(m => same(tailsNow(m), m.tails))) continue;
            const held = new Set(locked.flatMap(m => m.tails));
            let t = 1;
            for (const m of box.members) {
                if (m.locked) continue;
                const pos = [];
                while (pos.length < m.legs) {
                    if (!held.has(t)) pos.push(t);
                    t += 1;
                }
                const store = m.layer.powerSocaPhasePos || (m.layer.powerSocaPhasePos = {});
                store[m.soca] = pos;
            }
            this._circuitTailCache = null;
            if (!locked.every(m => same(tailsNow(m), m.tails))) {
                for (const m of box.members) {
                    if (m.locked) continue;
                    const store = m.layer.powerSocaPhasePos || (m.layer.powerSocaPhasePos = {});
                    if (m.store) store[m.soca] = m.store.slice();
                    else delete store[m.soca];
                }
                this._circuitTailCache = null;
            }
            locked.forEach(m => hit.push(m.layer));
        }
        return hit;
    }
}

for (const k of Object.getOwnPropertyNames(_PhaseBalance.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_PhaseBalance.prototype, k));
    }
}
