// app-power-sources: ONE screen fed from different kinds of power source
// (owner rulings, 2026-11-11).
//
// "we need a way to combine different cable types and voltages if need
// be": a wall can run a Multi 208 and an L6-20 208, or a Multi 110 and an
// L6-20 208, or (his show) 110V Socapex beside L21-30 Edison boxes. How a
// circuit is fed follows the drag ("however they are dragged to via the
// distro"): dropping an output of another type or voltage onto a screen is
// allowed, where it used to be refused, and "the circuits after will need
// redrawing in the same [way] that the screen is set to": the circuits it
// takes over and every one after it are laid again with the screen's own
// draw setting (its pattern and Organized / Max Capacity), packed to THAT
// source's circuit (its voltage and breaker). The circuits before it keep
// the screen's own setting.
//
// THE MODEL - the smallest that does it. `layer.powerSources` is a list
// of where another kind of source takes over, by circuit ORDINAL (the
// circuit's place in the screen's circuit order, the same count the multi
// splits use):
//     [{ from: 25, type: 'l2130e', distroId, breakout: 'l2130-edison',
//        volts: 120, amps: 15 },
//      { from: 37, own: true }]
// Circuits 1..24 ride the screen's own setting (its breakout, voltage
// and Amperage), 25..36 the L21-30 Edison box, 37 on the screen's own
// again. A face output (1.5 distro rows) also names its row (`rowId`), so
// a direct output's breaker follows the row. No list - every show before
// this - is a screen of one kind, exactly as it always read: nothing here
// runs, nothing is written on open.
//
// A source is a FEED, so a copy of the screen never carries it (copies
// never carry feeds), and when the last multi on it is unplugged it goes
// (pruneDormantPowerSources, at the save that unplugs it) and the
// circuits fall back to the screen's own.
import { LEDRasterApp } from './app-core.js';
import { isZFlowPattern, isVerticalFlowPattern, sendClientLog } from './helpers.js';

// The power rules a show this build writes is laid out by (keepOldPowerRules):
// 2, the owner's rulings of 2026-11-12; 3, the owner's ruling of 2026-12-04
// that the 110V screen voltage is 120V ("120v on all. Set 110 to 120v"); 4,
// the owner's ruling of 2026-12-17 that a screen on no distro packs to its
// full Amperage ("if I choose 20 amp, it should be drawn as 20 amp"); 5,
// the owner's ruling of 2026-12-27 that the Amperage holds on a distro too.
// A show is older than every rule past its number, one without it than all.
const POWER_RULES = 5;
// The screen voltage the Voltage list offered until 2026-12-04, and the
// figure it reads as since: every line-to-neutral circuit of a 120/208,
// 120/240 or 120V service is 120V.
const OLD_LOW_VOLTS = 110;
const LOW_VOLTS = 120;

class _PowerSources {

    // The stored list, cleaned: a numeric `from` of 1 or more, the last
    // record for one `from` winning, in circuit order.
    _powerSourceRecords(layer) {
        const raw = layer && layer.powerSources;
        if (!Array.isArray(raw) || !raw.length) return [];
        const byFrom = new Map();
        for (const r of raw) {
            if (!r || typeof r !== 'object') continue;
            const from = parseInt(r.from, 10);
            if (!Number.isFinite(from) || from < 1) continue;
            byFrom.set(from, r);
        }
        return [...byFrom.entries()].sort((a, b) => a[0] - b[0])
            .map(([from, r]) => Object.assign({}, r, { from }));
    }

    // What a screen's own circuits are: its breakout, voltage and breaker.
    //   { own, breakout, volts, breakerA, boxSize, feedLegA, typeId, conn,
    //     tailA, plugged }
    // The breaker is what the circuits are really on (owner, 2026-11-12:
    // "it should be what a real one would be plugged into"): the breaker
    // of the distro outputs the screen's own multis are plugged into, the
    // strictest where they differ (_pluggedBreaker), and the screen's
    // Amperage only while none is plugged in. The Amperage is still the
    // most a circuit carries when it is plugged in (owner, 2026-12-27: a
    // 10 A screen on 20 A outputs was laid out at 20 A): `heldA`, read by
    // circuitCapacity and specUsableA. `tailA` is the Amperage box
    // as typed, which picks an Edison breakout's outlet (screenEdisonType).
    // A screen an older show keeps as it was saved (oldPowerRulesHold)
    // stays on its Amperage, as it was laid out.
    ownPowerSpec(layer) {
        const spec = this._ownSpecBase(layer);
        if (!(Number(spec.breakout.circuitA) > 0) && !this.oldPowerRulesHold(layer)) {
            const plugged = this._pluggedBreaker(layer, null);
            if (plugged.amps > 0) {
                spec.breakerA = plugged.amps;
                spec.plugged = plugged;
                if (!this.keptAtBreaker(layer)) spec.heldA = spec.tailA;
                // Every own multi on a distro's Edison output: its circuits
                // plug into that outlet, the 5-15 or 5-20 picked on the
                // row (the strictest where they differ), never the one the
                // Amperage picks for the screen's own breakout (QA
                // 2026-12-03: a 15 A screen on a 5-20 output packed at the
                // 12 A of a 5-15 it is not on).
                const outs = plugged.hits.map(h => h.outlet);
                if (outs.length && outs.every(Boolean)) {
                    spec.outlet = outs.reduce((m, o) => (o.ratingA < m.ratingA ? o : m));
                }
            }
        }
        return spec;
    }

    // The screen's own spec as its sidebar says it, no distro read.
    _ownSpecBase(layer) {
        const bt = this.getPowerBreakout(layer);
        const fixed = Number(bt.circuitA) || 0;
        const size = Number(bt.boxSize);
        const typed = parseFloat(layer && layer.powerAmperage) || 0;
        return {
            own: true, breakout: bt, volts: this.voltageNumber(layer && layer.powerVoltage),
            breakerA: fixed > 0 ? fixed : typed,
            boxSize: Number.isFinite(size) && size >= 1 ? size : 6,
            feedLegA: Number(bt.feedLegA) || 0, typeId: null, conn: null,
            tailA: typed, plugged: null,
        };
    }

    // ---- an older show keeps its circuits (owner, 2026-11-14) ------------
    //
    // "Old shows must not repack on open": the rules of 2026-11-11 and
    // 2026-11-12 (the output's breaker wins over the Amperage, an Edison
    // breakout's outlet follows the Amperage, an L21-30's circuits are held
    // to 13.86 A, a 240 V or 277 V screen on no distro packs to 80%) apply to a screen from the next edit of ITS power, never because
    // a show saved before them was opened.
    //
    // THE MARKS. A show this build writes carries `powerRules` (POWER_RULES)
    // on the project; a show without it was saved before these rules. When
    // one opens (keepOldPowerRules, from _openProjectData before anything
    // reads a circuit), each screen these rules would lay out differently
    // gets
    //     layer.powerOldRules = { sig }
    // and the project is marked as this build's. `sig` is the screen's
    // power as it was opened (_oldRulesSig): its voltage, Amperage,
    // breakout, panel input, watts, pattern, Organized and Max Capacity,
    // splitters, splits, sources, drawn circuits, group, the outputs its
    // multis (and its wall's) are plugged into and those outputs' rows.
    //
    // While a screen's mark holds (oldPowerRulesHold: the sig still reads
    // the screen as it is, or the screen is locked) it packs as the build
    // that saved it did: on its Amperage, no Edison outlet held, an L21-30
    // breakout's circuits not held to its feed (80% of the breaker, not
    // 13.86 A), and a screen on no distro above 208 V to its breaker
    // (_noDistroPct). The
    // checks keep telling the truth (OVER on a breaker or a two-fer pair
    // past its limit), and the sidebar says the circuits are kept
    // (oldPowerRulesText).
    //
    // Any change to the screen's power - a plug or unplug, its Amperage,
    // voltage, breakout or panel input, a redraw, a reset, a row breaker
    // or Edison pick on an output it is on - leaves the sig behind, and
    // from that moment the screen packs by today's rules. The next commit
    // writes the mark off as null (pruneOldPowerRules: null, so the layer
    // PUT carries it), and a member of a wall takes the wall's marks with
    // it, so the wall packs as one. A locked screen never changes: its
    // mark holds whatever moves under it, and the prune takes the new
    // reading as its own. Undo puts a mark back with the state it belongs
    // to. A copy never carries one (the layer POST and strip_copied_feeds
    // leave it behind).
    //
    // NO DISTRO IS THE FULL AMPERAGE (owner, 2026-12-17: "if I choose 20
    // amp, it should be drawn as 20 amp"). A show saved before it (powerRules
    // 1 to 3) packed a US screen on no distro to 80% of its breaker. Its
    // circuits are kept as they were packed, the same way: the screen (and
    // its wall) whose circuits the full Amperage would pack differently
    // (how many circuits, how many cabinets each) gets a mark with
    // `newRules: true, at80: true`, and while it holds the
    // screen packs to 80% on no distro (keptNoDistroAt80, _noDistroPct). The
    // next edit of the screen's power lets it go like any other mark, and it
    // packs to its full Amperage. A show saved before 2026-11-12 (no
    // powerRules) needs no `at80`: its marks hold those rules whole, 80% at
    // 208 V and under included.
    //
    // THE AMPERAGE HOLDS ON A DISTRO TOO (owner, 2026-12-27). A show saved
    // before it (powerRules 2 to 4) filled a plugged screen's circuits to
    // the output's breaker whatever its Amperage said. Such a screen, where
    // the Amperage would lay it out differently, is kept the same way with
    // `newRules: true, atBreaker: true` (keptAtBreaker) - unless its saved
    // wiring was made for the circuits its Amperage gives
    // (_wiredAtAmperage): that screen was laid out again behind its owner's
    // back, so it opens on its Amperage, and the app says so.
    //
    // 110V IS 120V (owner, 2026-12-04: "They will all use 120v then" /
    // "120v on all. Set 110 to 120v"). A show saved before it (powerRules
    // under 3) opens with every screen at 110V on 120V, and every source
    // record at 110V too (_voltsTo120): its circuits' amps, its legs, the
    // 3φ figure and the totals all read 120V from the first frame. Its
    // circuits are kept as they were packed, at 110V, the same way: the
    // screen whose circuits 120V would pack differently gets a mark with
    // `at110: true`, and while it holds, a 120V circuit of the screen packs
    // the watts it held at 110V (circuitCapacity's `watts`, keptPackVolts).
    // The next edit of the screen's power lets it go like any other mark,
    // and the screen packs at 120V. A show saved after the 2026-11-12 rules
    // (powerRules 2) keeps those rules on its new marks (`newRules: true`:
    // only the voltage is held); a mark such a show already carries keeps
    // holding what it held. A Custom voltage typed in this build, 110
    // included, is a figure like any other: the show it is saved in reads
    // 3 and is never moved.

    // Whether `layer`'s mark holds (see above): the screen packs as the
    // show it came from was saved, by the old breaker rules (unless the
    // mark says `newRules`) and at 110V (where it says `at110`).
    _oldMarkHolds(layer) {
        if (this._ignoreOldRules) return false;
        const mark = layer && layer.powerOldRules;
        if (!mark || typeof mark !== 'object' || typeof mark.sig !== 'string') return false;
        if ((layer.type || 'screen') !== 'screen') return false;
        if (typeof this._layerLocked === 'function' && this._layerLocked(layer)) return true;
        // memoized for the naming burst, as _multiCountAt is
        const cache = this._circuitTailCache;
        if (cache && this._oldRulesMemoFor !== cache) {
            this._oldRulesMemoFor = cache;
            this._oldRulesMemo = new Map();
        }
        const memo = cache ? this._oldRulesMemo : null;
        if (memo && memo.has(layer)) return memo.get(layer);
        const holds = this._oldRulesSig(layer) === mark.sig;
        if (memo) memo.set(layer, holds);
        return holds;
    }

    // Whether `layer` packs by the breaker rules of the build that saved
    // its show (before 2026-11-12): on its Amperage, no Edison outlet
    // held, an L21-30 to its breaker, no distro above 208 V to its breaker.
    oldPowerRulesHold(layer) {
        return this._oldMarkHolds(layer) && !layer.powerOldRules.newRules;
    }

    // Whether `layer` packs on no distro to 80% of its breaker, as a show
    // saved before 2026-12-17 did (its mark's `at80`, see above).
    keptNoDistroAt80(layer) {
        return !!(layer && layer.powerOldRules && layer.powerOldRules.at80) && this._oldMarkHolds(layer);
    }

    // Whether `layer`'s plugged circuits fill to the output's breaker past
    // its Amperage, as a show saved before 2026-12-27 packed them (its
    // mark's `atBreaker`, see above).
    keptAtBreaker(layer) {
        return !!(layer && layer.powerOldRules && layer.powerOldRules.atBreaker) && this._oldMarkHolds(layer);
    }

    // Whether the wiring saved on `layer` (its circuits' cables, its multis'
    // distros and lengths) was made for the circuits its Amperage gives and
    // not for the fewer it is kept at: it reaches past the kept circuits,
    // and never past the Amperage's. Read while the screen's mark holds.
    _wiredAtAmperage(layer) {
        const shape = () => {
            this._circuitTailCache = null;
            return { circuits: (this.screenCircuits(layer) || []).length,
                     multis: (typeof this.getSocaPlan === 'function' ? this.getSocaPlan(layer) : []).length };
        };
        const kept = shape();
        const now = this._withTodaysPowerRules(shape);
        this._circuitTailCache = null;
        const last = (...maps) => Math.max(0, ...maps.flatMap(m => Object.keys(m || {})
            .filter(k => m[k]).map(Number).filter(Number.isFinite)));
        const circuits = last(layer.powerCircuitCables);
        const multis = last(layer.powerSocaDistro, layer.powerSocaLengths);
        return now.circuits > kept.circuits
            && (circuits > kept.circuits || multis > kept.multis)
            && circuits <= now.circuits && multis <= now.multis;
    }

    // The volts a circuit of `volts` on `layer` packs its watts at: 110
    // where the screen is kept as a show from before 120V was saved (see
    // above) and the circuit is a 120V one, else `volts` itself.
    keptPackVolts(layer, volts) {
        const v = Number(volts) || 0;
        if (Math.abs(v - LOW_VOLTS) > 1e-9 || !layer || !layer.powerOldRules) return v;
        return this._oldMarkHolds(layer) && layer.powerOldRules.at110 ? OLD_LOW_VOLTS : v;
    }

    // A panel preset saved before 110V became 120V (no `powerVoltage120`
    // on it) makes a screen at 120V where it says 110V, as an older show
    // opens (see above). A copy, so the preset itself is untouched; one
    // saved since keeps a typed 110.
    presetAt120(presetData) {
        if (!presetData || typeof presetData !== 'object' || presetData.powerVoltage120) return presetData;
        const is110 = (v) => Math.abs(this.voltageNumber(v) - OLD_LOW_VOLTS) < 1e-9;
        if (!is110(presetData.powerVoltage) && !is110(presetData.powerVoltageCustom)) return presetData;
        const out = Object.assign({}, presetData);
        if (is110(out.powerVoltage)) out.powerVoltage = LOW_VOLTS;
        if (is110(out.powerVoltageCustom)) out.powerVoltageCustom = LOW_VOLTS;
        sendClientLog('older_preset_110v_to_120v', { preset: presetData._presetName || null });
        return out;
    }

    // An older show's screens and source records at 110V, read as 120V
    // (see above). The voltage goes through setScreenVoltage, so the
    // breakout rule runs on it as on any write (both figures are in the
    // same class, so nothing moves); a cached Custom figure of 110 goes
    // with it. Returns the screens that moved.
    _voltsTo120(project) {
        const moved = new Set();
        const is110 = (v) => Math.abs(this.voltageNumber(v) - OLD_LOW_VOLTS) < 1e-9;
        for (const l of (project && project.layers) || []) {
            if (!l || (l.type || 'screen') !== 'screen') continue;
            if (is110(l.powerVoltage)) {
                this.setScreenVoltage(l, LOW_VOLTS);
                moved.add(l);
            }
            if (is110(l.powerVoltageCustom)) l.powerVoltageCustom = LOW_VOLTS;
            if (Array.isArray(l.powerSources)) {
                l.powerSources.forEach(r => {
                    if (r && typeof r === 'object' && is110(r.volts)) {
                        r.volts = LOW_VOLTS;
                        moved.add(l);
                    }
                });
            }
        }
        if (moved.size) {
            sendClientLog('older_show_110v_to_120v', {
                layers: [...moved].map(l => ({ id: l.id, name: l.name })) });
        }
        return moved;
    }

    // The screen's power as the old rules hold it to (see above), hashed
    // short enough to save (FNV-1a, as _keptShareSig).
    _oldRulesSig(layer) {
        const num = (v) => {
            const n = parseFloat(v);
            return Number.isFinite(n) ? n : null;
        };
        const group = layer.group_id && typeof this.groupMembersOf === 'function'
            ? this.groupMembersOf(layer) : [];
        const screens = group.length ? group : [layer];
        const distros = typeof this.getDistros === 'function' ? (this.getDistros() || []) : [];
        const rows = new Map();
        const plugs = (s) => {
            const map = (s && s.powerSocaDistro) || {};
            const pins = (s && s.powerSocaNumber) || {};
            return Object.keys(map).filter(k => map[k])
                .sort((a, b) => Number(a) - Number(b))
                .map(k => {
                    const id = map[k];
                    if (!rows.has(id)) {
                        const d = distros.find(x => x && x.id === id);
                        rows.set(id, d ? (Array.isArray(d.outputRows) ? d.outputRows : []).map(r => [
                            r && r.id, r && r.connector, num(r && r.count), num(r && r.breakerA),
                            (r && r.edisonType) || null, (r && r.pairedWith) || null]) : null);
                    }
                    return [k, id, num(pins[k])];
                });
        };
        const sp = layer.powerSplitters || {};
        const manual = sp.manual || {};
        const paths = layer.powerCustomPaths || {};
        const own = [
            num(layer.powerVoltage), num(layer.powerAmperage), this.getPowerBreakout(layer).id,
            typeof this.panelInput === 'function' ? this.panelInput(layer).id : null,
            num(layer.panelWatts),
            typeof this.autoPowerPattern === 'function' ? this.autoPowerPattern(layer) : null,
            typeof this.isCustomPower === 'function' ? !!this.isCustomPower(layer) : null,
            layer.powerOrganized !== false, !!layer.powerMaximize,
            // (a size only counts while the splitters are on: a screen read
            // without them gets their defaults on a reload)
            !!sp.enabled, sp.enabled ? num(sp.maxWays) : null, manual.merge || [], manual.split || [],
            (Array.isArray(layer.powerSocaSplits) ? layer.powerSocaSplits : []).map(Number),
            Array.isArray(layer.powerSources) ? layer.powerSources : [],
            Object.keys(paths).filter(k => Array.isArray(paths[k]) && paths[k].length)
                .sort((a, b) => Number(a) - Number(b)).map(k => [k, paths[k].length]),
            layer.group_id || null,
            // planned by average power (owner, 2026-12-01), only when on,
            // so a show saved before the switch keeps its mark
            ...(layer.powerPlanAverage ? [['avg', num(layer.panelWattsAvg)]] : []),
            // planned below 100% brightness (owner, 2026-12-25), only then,
            // so a show saved before the field keeps its mark
            ...(typeof this.screenBrightnessPct === 'function' && this.screenBrightnessPct(layer) < 100
                ? [['bright', this.screenBrightnessPct(layer), num(layer.panelWattsIdle)]] : []),
        ];
        const wall = screens.map(s => [String(s.id), plugs(s),
            Array.isArray(s.powerSources) ? s.powerSources : []]);
        const text = JSON.stringify([own, wall, [...rows.entries()]
            .sort((a, b) => String(a[0]).localeCompare(String(b[0])))]);
        let h = 0x811c9dc5;
        for (let i = 0; i < text.length; i += 1) {
            h ^= text.charCodeAt(i);
            h = Math.imul(h, 0x01000193) >>> 0;
        }
        return `${screens.length}:${h.toString(16).padStart(8, '0')}`;
    }

    // `fn()` read by today's rules, whatever a screen's mark says: the
    // naming burst set aside so nothing it caches crosses the two readings.
    _withTodaysPowerRules(fn) {
        const cache = this._circuitTailCache;
        const outer = this._ignoreOldRules;
        this._circuitTailCache = null;
        this._ignoreOldRules = true;
        try {
            return fn();
        } finally {
            this._ignoreOldRules = outer;
            this._circuitTailCache = cache;
        }
    }

    // One screen's circuit as it is kept and as today's rules would pack it:
    // { kept, now, amps, watts } (circuitCapacity; `amps` true where the
    // amps it packs to differ, `watts` where the watts do), or null where
    // they agree.
    _oldRulesDiffer(layer) {
        const kept = this.circuitCapacity(layer);
        const now = this._withTodaysPowerRules(() => this.circuitCapacity(layer));
        const same = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) < 1e-9;
        const amps = !(same(kept.breakerA, now.breakerA) && same(kept.pct, now.pct) && same(kept.amps, now.amps));
        const watts = !same(kept.watts, now.watts);
        if (!amps && !watts) return null;
        return { kept, now, amps, watts };
    }

    // Whether a screen kept at 110V (see above) lays its circuits out
    // differently at 120V: how many there are and how many cabinets each
    // one carries, every source of the screen read.
    _keptCircuitsDiffer(layer) {
        const shape = () => {
            this._circuitTailCache = null;
            return JSON.stringify((this.screenCircuits(layer) || [])
                .map(c => (c && Array.isArray(c.panels) ? c.panels.length : 0)));
        };
        const kept = shape();
        const now = this._withTodaysPowerRules(shape);
        this._circuitTailCache = null;
        return kept !== now;
    }

    // Opening `project`: a show saved before these rules keeps each
    // screen's circuits as it was laid out (see above). Marks the screens
    // the rules would move, every member of a wall where any one would,
    // and the project as this build's. A show saved before 120V reads its
    // 110V screens and sources as 120V first (_voltsTo120), and keeps
    // their circuits packed at 110V the same way. Unrecorded: the load's
    // own history reset takes it. Returns the screens marked.
    keepOldPowerRules(project = this.project) {
        if (!project) return [];
        const marked = [];
        const rules = Number(project.powerRules) || 0;
        if (rules < POWER_RULES) {
            const screens = (project.layers || []).filter(l => l && (l.type || 'screen') === 'screen');
            this._circuitTailCache = null;
            this._distroFaceMemo = null;
            // A mark an older open left on a show of the 2026-11-12 rules
            // keeps holding what it held: read before the voltage moves
            // under its sig.
            const held = new Set(rules ? screens.filter(l => this._oldMarkHolds(l)) : []);
            const to120 = rules < 3 ? this._voltsTo120(project) : new Set();
            this._circuitTailCache = null;
            // The screens this open decides: every one of a show from
            // before the 2026-11-12 rules, else those read at 120V now.
            const decide = screens.filter(l => !rules || to120.has(l));
            decide.forEach(l => {
                const before = held.has(l) ? l.powerOldRules : null;
                const mark = { sig: this._oldRulesSig(l) };
                if (rules && !before) mark.newRules = true;
                else if (before && before.newRules) mark.newRules = true;
                if (to120.has(l) || (before && before.at110)) mark.at110 = true;
                l.powerOldRules = mark;
            });
            // A show from before 2026-12-17 (but after 2026-11-12) packed
            // a screen on no distro to 80%: every screen is asked, with
            // `at80` laid on the mark it now has, or on a new one. `prior`
            // is what a screen held before it was asked, put back when the
            // full Amperage moves nothing. One from before 2026-12-27 filled
            // a plugged screen to its breaker past its Amperage: `atBreaker`
            // is asked with it.
            const was = rules < 4 ? { at80: true, atBreaker: true } : { atBreaker: true };
            const was80 = rules ? screens : [];
            const prior = new Map();
            const decided = new Set(decide);
            was80.forEach(l => {
                if (decided.has(l) || held.has(l)) {
                    prior.set(l, 'flag');
                    l.powerOldRules = Object.assign({}, l.powerOldRules, was);
                } else {
                    prior.set(l, { had: Object.prototype.hasOwnProperty.call(l, 'powerOldRules'),
                                   mark: l.powerOldRules });
                    l.powerOldRules = Object.assign({ sig: this._oldRulesSig(l), newRules: true }, was);
                }
            });
            this._circuitTailCache = null;
            const asked = [...new Set([...decide, ...was80])];
            // (`at80` keeps a screen whose circuits the full Amperage would
            // lay out again; one whose cabinets stay where they are takes
            // the new amps)
            const moves = new Set(asked.filter(l => {
                const mark = l.powerOldRules;
                if (!mark.newRules) {
                    const d = this._oldRulesDiffer(l);
                    if (d && d.amps) return true;
                }
                return !!(mark.at110 || mark.at80 || mark.atBreaker) && this._keptCircuitsDiffer(l);
            }));
            // wired for its Amperage: back on it, its whole wall with it
            const wallOf = (l) => {
                const g = l.group_id && typeof this.groupMembersOf === 'function' ? this.groupMembersOf(l) : [];
                return g.length ? g : [l];
            };
            const locked = (l) => typeof this._layerLocked === 'function' && this._layerLocked(l);
            const back = [...moves].filter(l => l.powerOldRules.newRules && !l.powerOldRules.at110
                && !wallOf(l).some(m => locked(m) || held.has(m)) && this._wiredAtAmperage(l));
            back.forEach(l => wallOf(l).forEach(m => moves.delete(m)));
            asked.forEach(l => {
                const wall = l.group_id && typeof this.groupMembersOf === 'function'
                    ? this.groupMembersOf(l) : [];
                if (moves.has(l) || wall.some(m => moves.has(m))) marked.push(l);
            });
            asked.forEach(l => {
                if (marked.includes(l)) return;
                const had = prior.get(l);
                if (had && had !== 'flag') {
                    // nothing it held is lost: a screen that was not
                    // decided keeps what it had
                    if (had.had) l.powerOldRules = had.mark; else delete l.powerOldRules;
                    return;
                }
                if (had === 'flag') Object.keys(was).forEach(k => { delete l.powerOldRules[k]; });
                if (!decided.has(l)) return;
                // a mark an older open left keeps holding the old rules,
                // on the screen's voltage now
                if (held.has(l) && !l.powerOldRules.newRules) delete l.powerOldRules.at110;
                else delete l.powerOldRules;
            });
            this._circuitTailCache = null;
            if (marked.length) {
                sendClientLog('older_show_power_kept', {
                    layers: marked.map(l => ({ id: l.id, name: l.name })) });
            }
            if (back.length) this._sayBackOnAmperage(back);
        }
        this.stampPowerRules(project);
        return marked;
    }

    // The screens an open put back on their Amperage (_wiredAtAmperage),
    // said on screen and in the log.
    _sayBackOnAmperage(layers) {
        const say = () => _t("Circuits are back on each screen's Amperage. {screens}. Check the power pages and export them again.", {
            screens: layers.map(l => _tn('{screen}: {n} circuit at {amps} A', '{screen}: {n} circuits at {amps} A',
                (this.screenCircuits(l) || []).length, { screen: l.name, amps: +Number(l.powerAmperage).toFixed(2) })).join(', ') });
        sendClientLog('older_show_power_back_on_amperage', {
            layers: layers.map(l => ({ id: l.id, name: l.name })) }, { area: 'power', msg: lrdI18n.within('en', say) });
            if (typeof this._toast === 'function') this._toast(say(), false, 15000);
    }

    // The project as this build writes it (the save path and an open).
    stampPowerRules(project = this.project) {
        if (project) project.powerRules = POWER_RULES;
    }

    // Marks whose screen's power has changed go (null, so the PUT carries
    // it), a wall's together; a locked screen's takes its new reading.
    // Run by the layer commits and the distro saves; returns the screens
    // it wrote.
    pruneOldPowerRules() {
        const layers = ((this.project && this.project.layers) || [])
            .filter(l => l && l.powerOldRules && typeof l.powerOldRules === 'object');
        if (!layers.length) return [];
        const outer = this._circuitTailCache;
        this._circuitTailCache = null;
        const out = [];
        const stale = new Set();
        try {
            for (const l of layers) {
                const sig = this._oldRulesSig(l);
                if (sig === l.powerOldRules.sig) continue;
                if (typeof this._layerLocked === 'function' && this._layerLocked(l)) {
                    // (what it holds goes with it: `newRules`, `at110`)
                    l.powerOldRules = Object.assign({}, l.powerOldRules, { sig });
                    out.push(l);
                } else {
                    stale.add(l);
                }
            }
            for (const l of [...stale]) {
                const wall = l.group_id && typeof this.groupMembersOf === 'function'
                    ? this.groupMembersOf(l) : [];
                wall.forEach(m => {
                    if (m && m.powerOldRules && !(typeof this._layerLocked === 'function'
                        && this._layerLocked(m))) stale.add(m);
                });
            }
        } finally {
            this._circuitTailCache = outer;
        }
        stale.forEach(l => {
            l.powerOldRules = null;
            out.push(l);
        });
        if (stale.size) {
            this._circuitTailCache = null;
            sendClientLog('older_show_power_released', {
                layers: [...stale].map(l => ({ id: l.id, name: l.name })) });
        }
        return out;
    }

    // The sidebar's line on a kept screen whose circuits today's rules would
    // pack differently: "Kept as the show was saved: 12.8 A a circuit. Any
    // change to this screen's power packs them to 16 A." A screen kept at
    // 110V whose amps agree says the watts: "Kept as the show was saved at
    // 110V: 1,320 W a circuit. Any change to this screen's power packs them
    // at 120V, 1,440 W." '' otherwise.
    oldPowerRulesText(layer) {
        if (!this._oldMarkHolds(layer)) return '';
        const diff = this._oldRulesDiffer(layer);
        if (!diff) return '';
        if (diff.amps) {
            return _t("Kept as the show was saved: {was} A a circuit. Any change to this screen's power packs them to {now} A.",
                { was: +Number(diff.kept.amps).toFixed(2), now: +Number(diff.now.amps).toFixed(2) });
        }
        const w = (x) => Math.round(Number(x) || 0).toLocaleString('en-US');
        return _t("Kept as the show was saved at {wasV}V: {was} W a circuit. Any change to this screen's power packs them at {nowV}V, {now} W.",
            { wasV: OLD_LOW_VOLTS, was: w(diff.kept.watts), nowV: LOW_VOLTS, now: w(diff.now.watts) });
    }

    // ---- the breaker a run of circuits is on (owner, 2026-11-12) ---------
    //
    // "the side panel amperage for the screen is without the distro
    // attached, but it should be what a real one would be plugged into":
    // a run of one source (the screen's own circuits, or one source's) is
    // packed and checked at the breaker of the distro outputs its multis
    // are plugged into - a Socapex row's breaker, an Edison output's
    // breaker held to its 5-15 or 5-20 receptacle, the L21-30 Edison box's
    // 15 A a circuit - the strictest where they differ, so every circuit
    // of the run fits on every one of them. A run with nothing plugged in
    // keeps its own figure: the screen's Amperage, or the breaker a source
    // was dropped with (so a source unplugged in the middle keeps its
    // circuits as they were: the hole of applySourceDrop's ruling).
    // Read off the stores, never the plan, which is built from this.

    // Each run's multis by their stable index, counted without packing:
    // the box grid of each run from its own first circuit (the way
    // _socaSegments cuts it), plus the stored splits.
    //   [{ start, end, rec, first, last }]   rec null: the screen's own
    // The last run is open-ended (end and last Infinity).
    _sourceSpans(layer) {
        const recs = this._powerSourceRecords(layer);
        const base = this._ownSpecBase(layer);
        const splits = new Set(this._socaSplitPoints(layer, null));
        const bounds = [{ from: 1, rec: null }].concat(recs.map(r => ({ from: r.from, rec: r })));
        const spans = [];
        let idx = 0;
        for (let b = 0; b < bounds.length; b++) {
            const start = bounds[b].from;
            const next = bounds[b + 1];
            if (next && next.from <= start) continue;
            const rec = bounds[b].rec;
            const spec = rec && !rec.own ? this._specFromRecordBase(layer, rec, base) : base;
            const size = spec.boxSize;
            const first = idx + 1;
            if (!next) {
                spans.push({ start, end: Infinity, rec, first, last: Infinity });
                break;
            }
            const end = next.from - 1;
            for (let i = start; i <= end; i++) {
                if (i === end || (i - start + 1) % size === 0 || splits.has(i)) idx++;
            }
            spans.push({ start, end, rec, first, last: idx });
        }
        return spans;
    }

    // The breaker the multis of one run are plugged into: `rec` null for
    // the screen's own circuits (every member of a grouped wall read, the
    // wall packs as one), else that source's. { amps, hits } - amps null
    // with nothing plugged; hits [{ screen, index, d, box, amps }]. Only a
    // multi pinned to an output is read (the face's number); an old
    // distro's outputs have no breaker, and an Edison output from before
    // the 5-15 / 5-20 choice has no say until somebody picks (its show
    // keeps its circuits, distroChecks offers the repack).
    // `amps` is what the circuits pack on (an Edison output held to its
    // 5-15 or 5-20), `breakerA` the lowest breaker itself; hits carry both
    // and the Edison `outlet` picked.
    _pluggedBreaker(layer, rec) {
        const out = { amps: null, breakerA: null, hits: [] };
        const typedA = Number(rec && rec.amps) || parseFloat(layer && layer.powerAmperage) || 0;
        if (!layer || typeof this.getDistros !== 'function' || typeof this.faceBox !== 'function') return out;
        const distros = this.getDistros() || [];
        if (!distros.length) return out;
        let screens = [layer];
        if (!rec && layer.group_id && typeof this.groupMembersOf === 'function') {
            const g = this.groupMembersOf(layer);
            if (g.length) screens = g;
        }
        for (const s of screens) {
            const map = (s && s.powerSocaDistro) || {};
            const keys = Object.keys(map).filter(k => map[k]);
            if (!keys.length) continue;
            const spans = this._sourceSpans(s).filter(sp => (rec
                ? sp.rec && !sp.rec.own && sp.rec.from === rec.from
                : !sp.rec || sp.rec.own));
            if (!spans.length) continue;
            const chosen = s.powerSocaNumber || {};
            for (const key of keys) {
                const index = parseInt(key, 10);
                if (!Number.isFinite(index) || !spans.some(sp => sp.first <= index && index <= sp.last)) continue;
                const d = distros.find(x => x && x.id === map[key]);
                if (!d) continue;
                let n = parseInt(chosen[key], 10);
                if (!(Number.isFinite(n) && n >= 1) && d.multiNumbers && typeof this._multiHoldKey === 'function') {
                    n = parseInt(d.multiNumbers[this._multiHoldKey(s.id, index)], 10);
                }
                if (!(Number.isFinite(n) && n >= 1)) {
                    n = null;
                }
                // on the distro with no output picked yet, or on one with
                // no output rows yet: the breaker such an output has, so
                // picking one never lays the circuits out again (owner,
                // 2026-12-27)
                if (n === null || !this.distroFace(d)) {
                    const at = this.keptAtBreaker(layer) ? 0 : this._unpickedMultiBreaker(d, typedA);
                    if (!(at > 0)) continue;
                    out.hits.push({ screen: s, index, d, box: null, amps: at, breakerA: at, outlet: null });
                    if (out.amps === null || at < out.amps) out.amps = at;
                    if (!(out.breakerA > 0) || at < out.breakerA) out.breakerA = at;
                    continue;
                }
                const box = this.faceBox(d, n);
                if (!box || !box.conn) continue;
                const breakerA = Number(box.conn.circuitA) || Number(box.breakerA) || 0;
                let amps = breakerA;
                let outlet = null;
                if (box.conn.id === 'edison' && typeof this.edisonRowType === 'function') {
                    const et = this.edisonRowType(box.row);
                    if (!et.picked) continue;
                    amps = Math.min(amps, et.ratingA);
                    outlet = et;
                }
                if (!(amps > 0)) continue;
                out.hits.push({ screen: s, index, d, box, amps, breakerA, outlet });
                if (out.amps === null || amps < out.amps) out.amps = amps;
                // the breaker itself, never the outlet behind it: a 5-15
                // on a 20 A breaker is a 20 A breaker (circuitCapacity
                // holds the circuit to the outlet)
                if (!(out.breakerA > 0) || breakerA < out.breakerA) out.breakerA = breakerA;
            }
        }
        return out;
    }

    // The breaker a multi counts on while no output is picked for it, on a
    // screen (or a source) typed `typedA`: the smallest one the distro's
    // multi outputs have that covers those amps, else the largest. A
    // distro with no output rows yet has its system's usual breaker, and
    // one the size of the Amperage where that is larger: the rows it gets
    // when one is added or the show is opened (_inUseFaceRows), so neither
    // lays a circuit out again. 0 where it has no multi output or no system.
    _unpickedMultiBreaker(d, typedA) {
        const typed = Number(typedA) || 0;
        const face = typeof this.distroFace === 'function' ? this.distroFace(d) : null;
        if (!face) return this.demandBreakerA(d, typed);
        const amps = [...face.rowInfo.values()]
            .filter(i => i.size > 1 && !(Number(i.conn.circuitA) > 0) && !i.row.pairedWith)
            .map(i => Number(i.row.breakerA) || 0).filter(a => a > 0).sort((a, b) => a - b);
        if (!amps.length) return 0;
        return amps.find(a => a >= typed - 1e-9) || amps[amps.length - 1];
    }

    // One stored record as the circuits it feeds read it: as dropped
    // (_specFromRecordBase), on the breaker of the outputs its multis are
    // plugged into now (_pluggedBreaker), and never past the screen's
    // Amperage (owner, 2026-12-27), as its own circuits (ownPowerSpec).
    _specFromRecord(layer, rec, own) {
        const spec = this._specFromRecordBase(layer, rec, own);
        if (!rec || rec.own || spec === own || Number(spec.breakout && spec.breakout.circuitA) > 0) return spec;
        const plugged = this._pluggedBreaker(layer, rec);
        const heldA = this.oldPowerRulesHold(layer) || this.keptAtBreaker(layer)
            ? 0 : parseFloat(layer && layer.powerAmperage) || 0;
        return Object.assign({}, spec, plugged.amps > 0 ? { breakerA: plugged.amps, plugged } : null,
                             heldA > 0 ? { heldA } : null);
    }

    // One stored record as the circuits it feeds read it. A box that fixes
    // its circuits' breaker (the L21-30 Edison, 15 A) says so whatever was
    // stored; a face output's breaker is its row's, read live (a multi row
    // or a direct one: the output the source was dropped from), so an
    // Edison output's 5-15 / 5-20 pick carries to the circuit on it.
    _specFromRecordBase(layer, rec, own) {
        if (!rec || rec.own) return own;
        const bt = this.getPowerBreakoutTypes().find(b => b.id === rec.breakout) || own.breakout;
        let breakerA = Number(rec.amps) > 0 ? Number(rec.amps) : own.breakerA;
        let conn = null;
        if (rec.distroId && rec.rowId && typeof this.distroFace === 'function') {
            const d = (this.getDistros() || []).find(x => x.id === rec.distroId);
            const face = d ? this.distroFace(d) : null;
            const info = face ? face.rowInfo.get(rec.rowId) : null;
            if (info) {
                conn = info.conn;
                // the row's breaker, a multi row's as well as a direct
                // one's (owner, 2026-11-12: the output's breaker wins);
                // a paired row is on its primary's
                const primary = info.row.pairedWith && face.rowInfo.get(info.row.pairedWith);
                const rowA = Number(((primary && primary.row) || info.row).breakerA);
                if (rowA > 0) breakerA = rowA;
                // an Edison output picked 5-15 or 5-20 holds its circuit to
                // that receptacle (edisonRowType, where the app has it)
                if (info.conn.id === 'edison' && typeof this.edisonRowType === 'function') {
                    const et = this.edisonRowType(info.row);
                    if (et && et.picked && Number(et.ratingA) > 0) breakerA = Math.min(breakerA, Number(et.ratingA));
                }
            }
        }
        if (Number(bt.circuitA) > 0) breakerA = Number(bt.circuitA);
        const size = Number(bt.boxSize);
        return {
            own: false, breakout: bt,
            volts: Number(rec.volts) > 0 ? Number(rec.volts) : own.volts,
            breakerA, boxSize: Number.isFinite(size) && size >= 1 ? size : 6,
            feedLegA: Number(bt.feedLegA) || 0, typeId: rec.type || null, conn,
            // the Amperage it was dropped with picks an Edison breakout's
            // outlet, as the screen's own box does
            tailA: Number(rec.amps) > 0 ? Number(rec.amps) : (Number(own.tailA) || own.breakerA),
            plugged: null, from: rec.from,
        };
    }

    // ---- an Edison breakout's outlet (owner, 2026-11-12) ------------------
    //
    // "if I choose 20 amps, then it should be 5-20. If I choose 15, it
    // should be 5-15": the screen's Amperage picks its Multi → Edison
    // breakout's outlet. 20 A or more is a 5-20 (16 A continuous), anything
    // under is a 5-15 (12 A). An old show maps from the Amperage it was
    // saved with: 15 and 16 A read 5-15, 20 A reads 5-20, and 30 A reads
    // 5-20 behind a breaker larger than it (breakerOverChecks says OVER).
    // Null for every other breakout - the L21-30 Edison box's outlets are
    // its own 5-20s on 15 A circuits.
    edisonTypeForAmps(amps) {
        const types = typeof this.edisonTypes === 'function' ? this.edisonTypes() : [];
        const want = Number(amps) >= 20 ? '5-20' : '5-15';
        return types.find(t => t.id === want) || null;
    }

    // A spec whose circuits plug into a distro's Edison output
    // (ownPowerSpec `outlet`) is on that output's outlet.
    specEdisonType(spec) {
        if (spec && spec.outlet) return spec.outlet;
        if (!spec || !spec.breakout || spec.breakout.id !== 'soca-edison') return null;
        return this.edisonTypeForAmps(spec.tailA);
    }

    screenEdisonType(layer) {
        if (!layer || (layer.type || 'screen') !== 'screen') return null;
        return this.specEdisonType(this._ownSpecBase(layer));
    }

    // A connector name as one source's circuits say it: "Edison" is the
    // outlet its Amperage picks, "Edison 5-15"; anything else as it is.
    specConnectorText(spec, name) {
        const n = String(name || '');
        if (n !== 'Edison') return n;
        const et = this.specEdisonType(spec);
        return et ? `Edison ${et.name}` : n;
    }

    // What one circuit of `spec` carries: `pct` of its breaker, held to
    // 80% of an Edison breakout's outlet (12 A on a 5-15, 16 A on a 5-20).
    specUsableA(spec, pct) {
        if (!spec) return 0;
        let a = (Number(spec.breakerA) || 0) * pct;
        const et = this.specEdisonType(spec);
        if (et) a = Math.min(a, et.ratingA * 0.8);
        // the screen's own Amperage, on a distro too (ownPowerSpec)
        if (spec.heldA > 0) a = Math.min(a, spec.heldA);
        return a;
    }

    // The screen's power info line (owner, 2026-11-12): where the outputs
    // its circuits are plugged into differ from its Amperage, the output
    // wins and the line says so - "Circuits 4 to 9 use DS1 output 3
    // (Edison 5-20, 20 A)." - and the breaker its own circuits are on. ''
    // where every output agrees with the Amperage.
    powerBreakerSourceText(layer) {
        if (!layer || (layer.type || 'screen') !== 'screen') return '';
        // a screen an older show keeps is on its Amperage still, and says so
        if (this.oldPowerRulesHold(layer)) return this.oldPowerRulesText(layer);
        // one kept at 110V only says so where its outputs agree
        const kept = this.oldPowerRulesText(layer);
        const typed = parseFloat(layer.powerAmperage) || 0;
        const plan = typeof this.getSocaPlan === 'function' ? this.getSocaPlan(layer) : [];
        if (!plan.length) return kept;
        const distros = this.getDistros() || [];
        const groups = new Map();
        let differs = false;
        for (const s of plan) {
            const d = s.distroId ? distros.find(x => x && x.id === s.distroId) : null;
            const box = d && typeof this.faceBox === 'function' ? this.faceBox(d, s.number) : null;
            if (!box) continue;
            // the row's breaker itself; an Edison output's outlet behind
            // it is named apart, never passed off as the breaker (QA
            // 2026-12-03: a 5-15 on a 20 A breaker read "15 A breakers")
            const amps = Number(box.conn.circuitA) || Number(box.breakerA) || 0;
            let name = typeof this._faceConnName === 'function' ? this._faceConnName(box) : box.conn.short;
            let outlet = null;
            if (box.conn.id === 'edison') {
                const et = this.edisonRowType(box.row);
                if (et.picked && et.ratingA < amps) outlet = et;
            }
            if (box.conn.id === 'l2130e') name = 'L21-30 Edison';
            if (Math.abs(amps - typed) > 1e-9 || outlet) differs = true;
            const key = `${d.id}|${box.number}`;
            const g = groups.get(key) || { d, box, name, amps, outlet, circuits: [] };
            s.legs.forEach(l => g.circuits.push(l.circuit));
            groups.set(key, g);
        }
        if (!differs) return kept;
        const ranges = (list) => {
            const nums = [...new Set(list.map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
            const parts = [];
            for (let i = 0; i < nums.length; i++) {
                let j = i;
                while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
                parts.push(j > i ? _t('{first} to {last}', { first: nums[i], last: nums[j] }) : String(nums[i]));
                i = j;
            }
            return { text: parts.join(', '), many: nums.length > 1 };
        };
        const lines = [...groups.values()]
            .sort((a, b) => Math.min(...a.circuits) - Math.min(...b.circuits))
            .map(g => {
                const r = ranges(g.circuits);
                const say = { circuits: r.text, distro: this.distroLabel(g.d), n: g.box.number, connector: g.name, amps: +g.amps.toFixed(1) };
                if (g.outlet) {
                    return r.many ? _t('Circuits {circuits} use {distro} output {n} ({connector} on a {amps} A breaker).', say)
                        : _t('Circuit {circuits} uses {distro} output {n} ({connector} on a {amps} A breaker).', say);
                }
                return r.many ? _t('Circuits {circuits} use {distro} output {n} ({connector}, {amps} A).', say)
                    : _t('Circuit {circuits} uses {distro} output {n} ({connector}, {amps} A).', say);
            });
        // what an outlet behind its breaker holds the circuits to, plainly
        const cap = this.circuitCapacity(layer);
        const outlets = new Map();
        groups.forEach(g => { if (g.outlet) outlets.set(g.outlet.name, g.outlet); });
        [...outlets.values()].sort((a, b) => a.ratingA - b.ratingA).forEach(et => {
            const say = { outlet: et.name, amps: +(et.ratingA * 0.8).toFixed(1), rating: et.ratingA };
            lines.push(Math.abs(cap.amps - say.amps) < 0.05
                ? _t('A {outlet} outlet carries {amps} A continuous (80% of {rating} A), so its circuits are held to {amps} A.', say)
                : _t('A {outlet} outlet carries {amps} A continuous (80% of {rating} A).', say));
        });
        const own = this.ownPowerSpec(layer);
        const ownBreaker = own.plugged && own.plugged.breakerA > 0 ? own.plugged.breakerA : own.breakerA;
        if (own.plugged && typed > 0 && Math.abs(ownBreaker - typed) > 1e-9) {
            // the breaker the circuits are on, and what holds them below it:
            // the Amperage (the most a circuit carries, plugged in or not),
            // or the outlet a Multi -> Edison breakout's Amperage picks
            const et = own.outlet ? null : this.specEdisonType(own);
            const say = { breaker: +ownBreaker.toFixed(1), amps: +typed.toFixed(1) };
            const held = own.heldA > 0 && Math.abs(cap.amps - own.heldA) < 1e-9;
            if (et) {
                lines.push(_t("Its circuits are on {breaker} A breakers. The {amps} A Amperage picks the Edison breakout's {outlet} outlet, {limit} A continuous.",
                    { ...say, outlet: et.name, limit: +(et.ratingA * 0.8).toFixed(1) }));
            } else if (held) {
                lines.push(_t("Its circuits are on {breaker} A breakers, held to the screen's {amps} A Amperage.", say));
            } else if (!kept) {
                lines.push(_t('Its circuits are on {breaker} A breakers and carry {carried} A, below the {amps} A Amperage.',
                    { ...say, carried: +cap.amps.toFixed(1) }));
            }
        }
        if (kept) lines.push(kept);
        return lines.join(' ');
    }

    // Two specs feed alike when breakout, voltage and breaker agree.
    powerSpecKey(spec) {
        return spec ? `${spec.breakout && spec.breakout.id}|${spec.volts}|${spec.breakerA}` : '';
    }

    // The screen's circuits 1..count as runs of one source each:
    // [{ start, end, spec }]. Null on a screen of one kind - every screen
    // with no list, and one whose list says nothing that differs from the
    // screen's own within its circuits - so every reader keeps its old
    // path there, byte for byte.
    powerSourceRanges(layer, count) {
        const recs = this._powerSourceRecords(layer);
        if (!recs.length) return null;
        const n = Math.max(0, Number(count) || 0);
        if (!n) return null;
        const own = this.ownPowerSpec(layer);
        const ownKey = this.powerSpecKey(own);
        const ranges = [];
        let start = 1;
        let spec = own;
        for (const rec of recs) {
            if (rec.from > n) break;
            if (rec.from > start) ranges.push({ start, end: rec.from - 1, spec });
            spec = this._specFromRecord(layer, rec, own);
            start = rec.from;
        }
        if (start <= n) ranges.push({ start, end: n, spec });
        if (ranges.every(r => this.powerSpecKey(r.spec) === ownKey)) return null;
        return ranges;
    }

    // The runs the multis are boxed in (_socaSegments): the sources'
    // ranges, and on a screen of one kind the runs a Reset left (records
    // marked `grid`, resetPowerHole): the closed gap and the circuits after
    // it each keep their own box grid, so the multis after a gap stay on
    // the circuits they fed. Null where neither applies.
    socaGridRanges(layer, count) {
        const ranges = this.powerSourceRanges(layer, count);
        if (ranges) return ranges;
        const recs = this._powerSourceRecords(layer).filter(r => r.grid);
        const n = Math.max(0, Number(count) || 0);
        if (!recs.length || !n) return null;
        const own = this.ownPowerSpec(layer);
        const out = [];
        let start = 1;
        for (const rec of recs) {
            if (rec.from > n) break;
            if (rec.from > start) out.push({ start, end: rec.from - 1, spec: own });
            start = Math.max(start, rec.from);
        }
        if (start <= n) out.push({ start, end: n, spec: own });
        return out.length > 1 ? out : null;
    }

    // Whether a screen is fed from more than one kind of source now.
    isMixedPower(layer) {
        if (!layer || !this._powerSourceRecords(layer).length) return false;
        const held = typeof this._clearedHeldOrdinals === 'function' ? this._clearedHeldOrdinals(layer) : null;
        return !!this.powerSourceRanges(layer, this.screenCircuits(layer).length
            + (held ? held.held.length : 0));
    }

    // The source of one multi (its stable index) - the screen's own on a
    // screen of one kind.
    socaSpec(layer, socaIndex) {
        if (!layer || !this._powerSourceRecords(layer).length) return layer ? this.ownPowerSpec(layer) : null;
        const count = this._sourceCircuitCount(layer);
        const seg = this._socaSegments(layer, count).find(s => s.index === Number(socaIndex));
        return (seg && seg.spec) || this.ownPowerSpec(layer);
    }

    // The source of the circuit at `ordinal` (1-based).
    powerSpecAt(layer, ordinal, count = null) {
        let n = count == null ? this._sourceCircuitCount(layer) : count;
        // A source's first circuit counts the places a Clear Circuits
        // holds (app-clear-runs.js): the real circuit `ordinal` is read at
        // its place among them.
        const held = typeof this._clearedHeldOrdinals === 'function' ? this._clearedHeldOrdinals(layer) : null;
        if (held && n === held.real) {
            const m = this._clearedMaps(n, held);
            ordinal = m.fullOf[ordinal] || (m.full + ordinal - n);
            n = m.full;
        }
        const ranges = this.powerSourceRanges(layer, n);
        if (!ranges) return this.ownPowerSpec(layer);
        const r = ranges.find(x => x.start <= ordinal && ordinal <= x.end);
        return r ? r.spec : (ordinal > n ? ranges[ranges.length - 1].spec : this.ownPowerSpec(layer));
    }

    // The source of circuit number `num`.
    circuitPowerSpec(layer, num) {
        if (!layer || !this._powerSourceRecords(layer).length) return layer ? this.ownPowerSpec(layer) : null;
        const circuits = this.screenCircuits(layer);
        const o = circuits.findIndex(c => Number(c.num) === Number(num)) + 1;
        return o ? this.powerSpecAt(layer, o, circuits.length) : this.ownPowerSpec(layer);
    }

    // The circuit count the box sizes read, held for the naming burst
    // (_circuitTailCache, which every edit that moves circuits drops).
    _sourceCircuitCount(layer) {
        const cache = this._circuitTailCache;
        if (cache && this._sourceCountFor !== cache) {
            this._sourceCountFor = cache;
            this._sourceCountMemo = new WeakMap();
        }
        const memo = cache ? this._sourceCountMemo : null;
        if (memo && memo.has(layer)) return memo.get(layer);
        const n = this.screenCircuits(layer).length;
        if (memo) memo.set(layer, n);
        return n;
    }

    // How a chip or a label names a source: "120V Edison", "208V TRUE1",
    // "120V L21-30 Edison". Said only on a screen fed from several kinds.
    powerSpecText(spec) {
        if (!spec) return '';
        const bt = spec.breakout || {};
        let what = bt.id === 'l2130-edison' ? 'L21-30 Edison'
            : (spec.conn && spec.conn.kind === 'direct' ? spec.conn.short : (bt.connector || ''));
        if (String(bt.id || '').startsWith('l2130-') && bt.id !== 'l2130-edison') what = `L21-30 ${what}`;
        return `${+Number(spec.volts).toFixed(1)}V ${what}`.trim();
    }

    // The circuit's source in words, or '' on a screen of one kind - what
    // the circuit chips and labels add so a mixed wall says which circuit
    // rides which source.
    circuitSourceText(layer, num) {
        if (!this.isMixedPower(layer)) return '';
        return this.powerSpecText(this.circuitPowerSpec(layer, num));
    }

    // ---- packing --------------------------------------------------------

    // The automatic walk of a screen with sources: the screen's own walk,
    // then, from each source's first circuit on, the cabinets those
    // circuits held laid again at that source's circuit - the same
    // pattern, the same Organized / Max Capacity, the same 2fers - with
    // the circuits before it left exactly as they were. Null where the
    // list says nothing (the caller then walks as always).
    _mixedPowerAssignments(layer) {
        const recs = this._powerSourceRecords(layer);
        if (!recs.length) return null;
        const own = this.ownPowerSpec(layer);
        const pct = this.circuitCapacity(layer).pct;
        const wattsOf = (spec) => (Number(spec.volts) || 0) * this.specUsableA(spec, pct);
        const pass = (watts, claimed, only = null) => {
            this._packOverride = { watts, claimed, raw: true, only };
            try {
                return this.calculatePowerAssignments(layer);
            } finally {
                this._packOverride = null;
            }
        };
        // the screen's own circuits pack exactly as a screen of one kind
        // does (circuitCapacity, every limit it knows)
        let res = pass(this.circuitCapacityWatts(layer), null);
        const reserved = (typeof this.getOverrideNums === 'function' && !this.isCustomPower(layer))
            ? this._reservedRunNums(layer, 'power') : [];
        // A gap closed by Reset (resetPowerHole) holds its own cabinets
        // (`cells`), so the run after it starts where it always did; when
        // the gap now makes fewer circuits than the next run's number says,
        // that run starts right after it.
        let held = false;
        for (let r = 0; r < recs.length; r++) {
            const rec = recs[r];
            if (res.error) break;
            const circuits = res.circuits || [];
            // the source's first circuit in the walk's own count (a
            // redrawn circuit holds its number outside the walk)
            let k = this._walkOrdinal(rec.from, reserved, circuits.length);
            if (k == null && held) k = circuits.length + 1;
            if (k == null) break;
            if (k > circuits.length) {
                if (!held) break;
                k = circuits.length + 1;
            }
            const spec = this._specFromRecord(layer, rec, own);
            const keep = circuits.slice(0, k - 1);
            const claimed = new Set(keep.flat());
            const only = Array.isArray(rec.cells) && rec.cells.length && r + 1 < recs.length
                ? new Set(rec.cells) : null;
            held = !!only;
            const sub = pass(wattsOf(spec), claimed, only);
            if (sub.error) { res = sub; break; }
            const subCircuits = sub.circuits || [];
            const out = { circuits: keep.concat(subCircuits), error: null };
            if (res.layers || sub.layers) {
                out.layers = (res.layers || keep.map(() => null)).slice(0, k - 1)
                    .concat(sub.layers || subCircuits.map(() => null));
            }
            if (res.runs || sub.runs) {
                const keptRuns = (res.runs || keep.map(c => [c.length])).slice(0, k - 1);
                const keptIds = (res.runIds || keep.map((_, i) => [i + 1])).slice(0, k - 1);
                const top = Math.max(0, ...keptIds.flat().map(Number).filter(Number.isFinite));
                out.runs = keptRuns.concat(sub.runs || subCircuits.map(c => [c.length]));
                out.runIds = keptIds.concat((sub.runIds || subCircuits.map((_, i) => [i + 1]))
                    .map(ids => ids.map(id => Number(id) + top)));
            }
            if (res.cut || sub.cut) out.cut = true;
            res = out;
        }
        return this._mergeOverrideCircuits(layer, res);
    }

    // A circuit ordinal in the screen's circuit order -> its place in the
    // automatic walk, which skips the numbers a redrawn circuit holds.
    _walkOrdinal(ordinal, reserved, walkCount) {
        if (!reserved || !reserved.length) return ordinal;
        const held = new Set(reserved.map(Number));
        let seen = 0, walk = 0, num = 0;
        while (seen < ordinal - 1) {
            num += 1;
            if (held.has(num)) { seen += 1; continue; }
            if (walk >= walkCount) return null;
            walk += 1;
            seen += 1;
        }
        return walk + 1;
    }

    // A hand-drawn (custom) screen's circuits from `ordinal` on, laid again
    // at `spec`'s circuit with the screen's own fill rule (Organized whole
    // rows, or Max Capacity packed full - _chunkPicksByCapacity) along its
    // flow pattern. The circuits before it are left as drawn. Writes the
    // paths, records nothing. Returns { ok } or { ok: false, why }.
    _relayCustomPowerFrom(layer, ordinal, spec) {
        if (!this.usesCustomCircuits(layer)) return { ok: true };
        const circuits = this.screenCircuits(layer);
        const tail = circuits.slice(ordinal - 1);
        if (!tail.length) return { ok: true };
        const startNum = Number(tail[0].num);
        const picks = [];
        tail.forEach(c => (c.panels || []).forEach((p, i) => {
            if (p && !p.blank) picks.push({ panel: p, layer: (c.layers && c.layers[i]) || layer });
        }));
        if (!picks.length) return { ok: true };
        const pattern = this.autoPowerPattern(layer);
        const lattice = this._latticeGridForPicks(layer, picks);
        const lines = this._patternLines(pattern, lattice.grid, lattice.bucket);
        const vertical = isVerticalFlowPattern(pattern);
        const corner = pattern.split('-')[0] || 'tl';
        const fromEnd = vertical ? corner[0] === 'b' : corner[1] === 'r';
        const posOf = (pick) => {
            const at = (vertical ? lattice.rowOf : lattice.colOf).get(pick.panel);
            return Number.isFinite(at) ? (fromEnd ? -at : at) : undefined;
        };
        let cut;
        this._specProbe = spec;
        try {
            cut = this._chunkPicksByCapacity(layer, 'power', startNum, lines, null,
                { vertical, zigzag: isZFlowPattern(pattern), posOf });
        } finally {
            this._specProbe = null;
        }
        if (!cut || cut.error) return { ok: false, why: (cut && cut.error) || _t('nothing to lay') };
        const paths = layer.powerCustomPaths || (layer.powerCustomPaths = {});
        tail.forEach(c => { delete paths[c.num]; });
        cut.chunks.forEach(c => {
            if (!c.picks.length) return;
            paths[c.num] = c.picks.map(pick => this.makePathEntry(layer, pick.layer, pick.panel));
        });
        this._circuitTailCache = null;
        return { ok: true };
    }

    // ---- the drop -------------------------------------------------------

    // The voltage a source of nominal `nominal` (120 or 208, or an EU
    // figure) puts on this screen's circuits: the screen's own typed
    // figure where it is that nominal, else the nominal itself (a 120V
    // source is 120V, owner 2026-12-04: "120v on all").
    _sourceVoltsFor(layer, nominal) {
        const own = this.voltageNumber(layer && layer.powerVoltage);
        if (own > 0 && this.voltsMatch(own, nominal)) return own;
        return Number(nominal);
    }

    // What a drop of an output puts on circuits that ride `atSpec` now:
    // null when the output feeds them as they are (the ordinary drop),
    // { refuse } when nothing can (a stage pin at 208V, a voltage the
    // distro does not give), else { rec, spec } - the record the drop
    // writes and the source it makes. `box` is the face box (a 1.5 row)
    // the drop lands on, or null for an old distro's typed output `type`.
    sourceForOutput(layer, atSpec, d, type, box = null) {
        const own = this.ownPowerSpec(layer);
        const bts = this.getPowerBreakoutTypes();
        const eligibleAt = (bt, v) => !!bt && this._breakoutEligible(bt, v);
        let rec;
        if (box) {
            const el = this.faceBoxEligible(d, box, layer, atSpec);
            if (el.ok) return null;
            if (!el.mixable) return { refuse: el.why };
            const volts = this.voltsMatch(atSpec.volts, box.volts)
                ? atSpec.volts : this._sourceVoltsFor(layer, box.volts);
            const ftype = this.faceBoxType(d, box);
            let bt;
            if (box.kind === 'multi') {
                const ids = ftype.breakouts || [];
                const pick = [atSpec.breakout, own.breakout].find(b => b && ids.includes(b.id)
                    && eligibleAt(b, volts));
                bt = pick || ids.map(id => bts.find(b => b.id === id))
                    .find(b => eligibleAt(b, volts)) || bts.find(b => b.id === ids[0]);
            } else {
                bt = [atSpec.breakout, own.breakout].find(b => b && b.id !== 'soca-l620'
                    && !String(b.id).startsWith('l2130-') && eligibleAt(b, volts))
                    || this._preferredBreakoutFor(volts);
            }
            if (!bt) return { refuse: el.why };
            rec = { type: 'face', distroId: d.id, rowId: box.rowId, breakout: bt.id, volts,
                    amps: Number(bt.circuitA) || parseFloat(layer.powerAmperage) || atSpec.breakerA };
        } else {
            const feedsV = this._outputFeedsVoltage(type, atSpec.volts);
            if (feedsV && type.breakouts.includes(atSpec.breakout.id)) return null;
            let volts;
            if (feedsV) volts = atSpec.volts;
            else if (this._outputFeedsVoltage(type, own.volts)) volts = own.volts;
            else volts = (type.volts || []).includes(208) ? 208 : LOW_VOLTS;
            const sys = this.distroSystem(d);
            if (sys && this.systemVoltsFor(sys, volts) === null) {
                const say = { distro: this.distroLabel(d), type: type.name, volts,
                              gives: this._orText(this._systemFigures(sys).map(f => `${f}V`)) };
                return { refuse: this._aAn(type.name) === 'an' ? _t('{distro} gives {gives}, and an {type} runs at {volts}V', say)
                    : _t('{distro} gives {gives}, and a {type} runs at {volts}V', say) };
            }
            const pick = [atSpec.breakout, own.breakout].find(b => b && type.breakouts.includes(b.id)
                && eligibleAt(b, volts));
            const bt = pick || type.breakouts.map(id => bts.find(b => b.id === id))
                .find(b => eligibleAt(b, volts)) || bts.find(b => b.id === type.breakouts[0]);
            rec = { type: type.id, distroId: d.id, breakout: bt.id, volts,
                    amps: Number(bt.circuitA) || parseFloat(layer.powerAmperage) || atSpec.breakerA };
        }
        const spec = this._specFromRecord(layer, rec, own);
        if (this.powerSpecKey(spec) === this.powerSpecKey(atSpec)) return null;
        if (this.powerSpecKey(spec) === this.powerSpecKey(own)) rec = { own: true };
        return { rec, spec: rec.own ? own : spec };
    }

    // The circuit a drop of another kind of source starts at: the first
    // unfed circuit of the cell `ordinal` sits in (the take's own anchor),
    // or for a whole-screen drop the first circuit of the first multi
    // nobody feeds. Null when there is none.
    _sourceDropStart(layer, ordinal) {
        const circuits = this.screenCircuits(layer);
        const count = circuits.length;
        if (!count) return null;
        const segs = this._socaSegments(layer, count);
        const assign = layer.powerSocaDistro || {};
        if (ordinal == null) {
            const s = segs.find(x => !assign[x.index]);
            return s ? s.start : null;
        }
        const o = Math.max(1, Math.min(count, ordinal));
        const cell = this._socaGridCell(layer, o, count);
        let start = cell.start;
        for (const s of segs) {
            if (s.end < cell.start || s.start > o) continue;
            if (assign[s.index]) start = Math.max(start, s.end + 1);
        }
        return start <= o ? start : null;
    }

    // Why circuits from `k` on cannot be laid again: one of them is fed
    // already (another box is cabled to it), or null.
    _sourceRelayBlocked(layer, k) {
        const count = this.screenCircuits(layer).length;
        const assign = layer.powerSocaDistro || {};
        const fed = this._socaSegments(layer, count)
            .filter(s => s.end >= k && assign[s.index]);
        if (!fed.length) return null;
        const nm = this._powerNaming(layer);
        const names = [...new Set(fed.map(s => {
            const rec = nm.socas.get(s.index);
            return (rec && rec.name) || _t('multi {n}', { n: s.index });
        }))];
        return _t("{screen}'s circuits after this one are already on {multis}. Another kind of source lays the circuits after it again, so unplug those first.",
            { screen: layer.name, multis: names.join(', ') });
    }

    // The plan of a drop of another kind of source: { ok, mixed, from,
    // rec, spec, nums, text, boxName } or { ok: false, message }. `gate`
    // is the plug gate's pass ({ d, type, faceRow, mixed }); `ordinal`
    // the circuit dropped on, or null for a whole-screen drop.
    sourceDropPlan(payload, layer, gate, ordinal = null) {
        const glyph = gate.glyph;
        const k = this._sourceDropStart(layer, ordinal);
        if (k == null) {
            return { ok: false, glyph,
                     message: this.screenCircuits(layer).length
                        ? _t('Every circuit on {screen} already has a distro.', { screen: layer.name })
                        : _t('{screen} has no circuits to feed.', { screen: layer.name }) };
        }
        const blocked = this._sourceRelayBlocked(layer, k);
        if (blocked) return { ok: false, glyph, message: blocked };
        const atSpec = this.powerSpecAt(layer, k);
        const box = gate.faceRow ? (this.faceRowFreeBoxes(gate.d, gate.faceRow)[0] || null) : null;
        if (gate.faceRow && !box) {
            return { ok: false, glyph,
                     message: _t('Every {type} on {distro} is in use.', { type: gate.type.name, distro: this.distroLabel(gate.d) }) };
        }
        const src = this.sourceForOutput(layer, atSpec, gate.d, gate.type, box);
        if (!src) return null;
        if (src.refuse) return { ok: false, glyph, message: src.refuse };
        const circuits = this.screenCircuits(layer);
        const nums = circuits.slice(k - 1).map(c => c.num);
        const from = this.getPowerCircuitLabel(layer, circuits[k - 1].num);
        const number = box ? box.number : (payload.number != null ? parseInt(payload.number, 10) : null);
        const boxName = number != null ? this.distroBoxName(gate.d, number) : this.distroLabel(gate.d);
        const what = this.powerSpecText(src.spec);
        const usable = +this.specUsableA(src.spec, this.circuitCapacity(layer).pct).toFixed(2);
        return {
            ok: true, mixed: true, glyph, from: k, rec: src.rec, spec: src.spec, nums,
            number, boxName, face: !!box, direct: !!(box && box.kind === 'direct'),
            badge: gate.type.badge, warn: null, amps: 0,
            text: _t('{output} → {circuit} on · {source}, circuits after it re-laid at {amps} A',
                     { output: boxName, circuit: from, source: what, amps: usable }),
        };
    }

    // The drop of another kind of source, in ONE undo step: the source
    // written from its first circuit, the circuits from there laid again
    // (a hand-drawn screen's paths are redrawn; an automatic one re-walks
    // on read), and the first box of them fed from the output dropped.
    applySourceDrop(payload, layer, plan, action = 'Feed From Another Source') {
        if (!plan || !plan.ok || !plan.mixed) return false;
        if (this._lockedRefused(layer)) return false;
        const k = plan.from;
        const before = JSON.stringify(layer.powerSources || null);
        const keep = this._powerSourceRecords(layer).filter(r => r.from < k)
            .map(r => { const c = Object.assign({}, r); return c; });
        const rec = Object.assign({ from: k }, plan.rec);
        // A run that only says "the screen's own" after the screen's own is
        // no source at all.
        const ownKey = this.powerSpecKey(this.ownPowerSpec(layer));
        const prevOwn = k === 1
            || this.powerSpecKey(this.powerSpecAt(layer, k - 1)) === ownKey;
        if (!(rec.own && prevOwn)) keep.push(rec);
        const shared = this._lockedPowerTrial();
        // The splits past the source's first circuit named circuits that
        // are laid again.
        if (Array.isArray(layer.powerSocaSplits)) {
            layer.powerSocaSplits = layer.powerSocaSplits.filter(p => parseInt(p, 10) < k - 1);
        }
        // an emptied list is written as [] (a missing key would leave the
        // server's copy as it was, and a reload would bring it back)
        layer.powerSources = keep;
        this._circuitTailCache = null;
        if (this.usesCustomCircuits(layer)) {
            const relaid = this._relayCustomPowerFrom(layer, k, plan.spec);
            if (!relaid.ok) {
                if (before === 'null') delete layer.powerSources; else layer.powerSources = JSON.parse(before);
                this._circuitTailCache = null;
                this._dockSay && this._dockSay(_t("Cannot lay {screen}'s circuits again: {why}", { screen: layer.name, why: relaid.why }));
                return false;
            }
        }
        // Feed the first box of the new source from the output dropped.
        const count = this.screenCircuits(layer).length;
        if (k > count) {
            if (shared()) return false;
            this.updateLayers([layer], true, action);
            return true;
        }
        const cell = this._socaGridCell(layer, k, count);
        const touched = new Set([layer]);
        let number = plan.number;
        if (number == null) {
            // a whole-screen plug onto an old distro: the number its own
            // sequence deals
            const segs = this._socaSegments(layer, count);
            const seg = segs.find(s => s.start === k);
            if (!seg) {
                if (shared()) return false;
                this.updateLayers([layer], true, action);
                return true;
            }
            (this.setSocaDistro(layer, seg.index, payload.distroId, false) || [])
                .forEach(l => touched.add(l));
            this._circuitTailCache = null;
            const nrec = this._powerNaming(layer).socas.get(seg.index);
            number = nrec ? nrec.number : null;
            if (number != null && plan.rec.type && !plan.face) {
                this._stampBoxType(payload.distroId, number, plan.rec.type);
            }
        } else {
            if (!plan.face && plan.rec.type) this._stampBoxType(payload.distroId, number, plan.rec.type);
            const lastOf = plan.direct ? k : Math.min(cell.start + cell.size - 1, cell.end);
            const take = this._socaTakePlan(layer, lastOf, payload.distroId, number);
            if (take.ok) this._takeSocaApply(layer, take, payload.distroId).forEach(l => touched.add(l));
        }
        if (shared()) return false;
        this.updateLayers([...touched], true, action);
        if (typeof this._restateNaming === 'function') this._restateNaming();
        sendClientLog('power_source_drop', { layerId: layer.id, from: k, rec: plan.rec });
        const spec = plan.spec;
        const usable = +this.specUsableA(spec, this.circuitCapacity(layer).pct).toFixed(2);
        const label = this.getPowerCircuitLabel(layer, (this.screenCircuits(layer)[k - 1] || {}).num);
        this._dockSay && this._dockSay(_t('{screen}: from {circuit} on, circuits ride {source}, laid again at {amps} A a circuit. The circuits before it stay as they were.',
            { screen: layer.name, circuit: label, source: this.powerSpecText(spec), amps: usable }));
        return true;
    }

    // ---- a hole, and closing it (owner, 2026-11-12) -----------------------
    //
    // "Unplugging a source in the middle leaves a hole": a source whose
    // circuits nobody feeds any more, with fed circuits after it, keeps its
    // circuits where they were (pruneDormantPowerSources only lets go of
    // the LAST source, from the end back), so the circuits after it never
    // shift under the boxes they are plugged into. The hole stays until
    // somebody resets it: right-click it on the canvas, "Reset these
    // circuits" (resetPowerHole).

    // The holes on a screen: [{ rec, index, start, end, first, last }] -
    // the source record, its place in the list, its circuits (ordinals)
    // and its multis (stable indexes, first..last; none when its circuits
    // make no whole multi of their own).
    powerSourceHoles(layer) {
        if (!layer || (layer.type || 'screen') !== 'screen') return [];
        const recs = this._powerSourceRecords(layer);
        if (!recs.length) return [];
        const count = this.screenCircuits(layer).length;
        if (!count) return [];
        const segs = this._socaSegments(layer, count);
        const assign = layer.powerSocaDistro || {};
        const fed = (s) => !!assign[s.index];
        const own = this.ownPowerSpec(layer);
        const keyOf = (rec) => this.powerSpecKey(this._specFromRecordBase(layer, rec, own));
        const out = [];
        recs.forEach((rec, i) => {
            const start = rec.from;
            const end = Math.min(count, recs[i + 1] ? recs[i + 1].from - 1 : count);
            if (start > count || end < start) return;
            // a gap Reset closed rides the next run's setting already: its
            // circuits are simply waiting to be plugged in, not a hole
            if (recs[i + 1] && keyOf(rec) === keyOf(recs[i + 1])) return;
            const mine = segs.filter(s => s.end >= start && s.start <= end);
            if (mine.some(fed)) return;
            if (!segs.some(s => s.start > end && fed(s))) return;
            out.push({ rec, index: i, start, end,
                       first: mine.length ? mine[0].index : null,
                       last: mine.length ? mine[mine.length - 1].index : null });
        });
        return out;
    }

    // The hole circuit number `num` of `layer` sits in, or null.
    powerHoleAt(layer, num) {
        if (!layer) return null;
        const circuits = this.screenCircuits(layer);
        const o = circuits.findIndex(c => Number(c.num) === Number(num)) + 1;
        if (!o) return null;
        return this.powerSourceHoles(layer).find(h => h.start <= o && o <= h.end) || null;
    }

    // "Reset these circuits": close the hole, and ONLY the hole (QA
    // 2026-12-03: the boxes after it moved). The hole's cabinets are laid
    // again with the next source's setting (the screen's own where the
    // next is the screen's own), and they alone: the gap's record keeps
    // them by key (`cells`, the walk holds that pass to them,
    // _mixedPowerAssignments), and the next source starts again right
    // after them, so every circuit after the gap keeps its cabinets and
    // every multi after it its distro, number, length, name and phase
    // spots, re-keyed past the gap's own multis. The gap's circuits are
    // left on no distro, boxed on their own (`grid`, socaGridRanges),
    // waiting to be plugged in. A circuit's cable and typed label follow
    // it; the gap's are forgotten (no feed, no cable). ONE undo step; a
    // locked screen (or a locked member of its wall) refuses, saying why.
    resetPowerHole(layer, from) {
        if (!layer) return false;
        const hole = this.powerSourceHoles(layer).find(h => h.rec.from === Number(from));
        if (!hole) return false;
        const group = layer.group_id && typeof this.groupMembersOf === 'function'
            ? this.groupMembersOf(layer) : [];
        if (this._lockedRefused(group.length ? group : [layer])) return false;
        const recs = this._powerSourceRecords(layer);
        const i = hole.index;
        const next = recs[i + 1];
        if (!next) return false;
        const holeN = next.from - hole.start;         // circuits the hole held
        const circuitsBefore = this.screenCircuits(layer);
        const count = circuitsBefore.length;
        const segsBefore = this._socaSegments(layer, count);
        const cellsOf = (list) => list.flatMap(c => (c.panels || []).map((p, k) => (p
            ? this.getScopedPanelKey(((c.layers && c.layers[k]) || layer).id, p) : null)).filter(Boolean));
        const gapCells = cellsOf(circuitsBefore.slice(hole.start - 1, next.from - 1));
        const keyOf = (c) => cellsOf([c]).sort().join(' ');
        const postKeys = circuitsBefore.slice(next.from - 1).map(keyOf);
        const custom = this.usesCustomCircuits(layer);
        const shared = this._lockedPowerTrial();
        const saved = JSON.stringify({ powerSources: layer.powerSources, powerCustomPaths: layer.powerCustomPaths });
        const putBack = () => {
            const was = JSON.parse(saved);
            ['powerSources', 'powerCustomPaths'].forEach(f => {
                if (was[f] === undefined) delete layer[f]; else layer[f] = was[f];
            });
            this._circuitTailCache = null;
        };
        const own = this.ownPowerSpec(layer);
        const before = recs.slice(0, i).map(r => Object.assign({}, r));
        const later = recs.slice(i + 2);
        // the gap's record: the next source's setting, held to its cabinets
        const nextRec = Object.assign({}, next);
        delete nextRec.cells;
        const gapRec = gapCells.length
            ? Object.assign({}, nextRec, { from: hole.start, cells: gapCells, grid: true }) : null;
        const lay = (m) => before.concat(gapRec ? [gapRec] : [],
            [Object.assign({}, nextRec, { from: hole.start + m, grid: true })],
            later.map(r => Object.assign({}, r, { from: r.from - holeN + m })));
        // How many circuits the gap makes now.
        let m = 0;
        if (gapRec && custom) {
            const spec = nextRec.own ? own : this._specFromRecord(layer, nextRec, own);
            const relaid = this._relayCustomGap(layer, hole.start, next.from - 1, spec);
            if (!relaid.ok) {
                putBack();
                this._dockSay && this._dockSay(_t("Cannot lay {screen}'s circuits again: {why}", { screen: layer.name, why: relaid.why }));
                return false;
            }
            m = relaid.count;
        } else if (gapRec) {
            // the gap's own walk: the circuits from its first on that hold
            // its cabinets only
            layer.powerSources = lay(holeN);
            this._circuitTailCache = null;
            const gapSet = new Set(gapCells);
            for (const c of this.screenCircuits(layer).slice(hole.start - 1)) {
                const cells = cellsOf([c]);
                if (!cells.length || !cells.every(k => gapSet.has(k))) break;
                m += 1;
            }
        }
        layer.powerSources = lay(m);
        this._circuitTailCache = null;
        const shift = m - holeN;
        // The splits: the ones before the gap stay, the gap's go, the ones
        // after it move with their circuits.
        const splits = (Array.isArray(layer.powerSocaSplits) ? layer.powerSocaSplits : [])
            .map(p => parseInt(p, 10)).filter(Number.isFinite);
        const nextSplits = [];
        for (const p of splits) {
            if (p < hole.start) nextSplits.push(p);
            else if (p >= next.from) nextSplits.push(p + shift);
        }
        layer.powerSocaSplits = [...new Set(nextSplits)].sort((a, b) => a - b);
        this._circuitTailCache = null;
        // The per-multi stores: the hole's multis go, the gap's new ones
        // stand on no distro in their place, the ones after keep theirs.
        const countAfter = this.screenCircuits(layer).length;
        const segsAfter = this._socaSegments(layer, countAfter);
        const cut = hole.first != null ? hole.last - hole.first + 1 : 0;
        const cutNew = segsAfter.filter(s => s.start >= hole.start && s.end <= hole.start + m - 1).length;
        if (hole.first != null) {
            const indexOf = (n) => (n < hole.first ? n : (n > hole.last ? n - cut + cutNew : null));
            if (typeof this._rekeyMultiHolds === 'function') this._rekeyMultiHolds(layer, indexOf);
            for (const field of ['powerSocaDistro', 'powerSocaLengths', 'powerSocaPhasePos',
                                 'powerSocaPhaseOffset', 'powerSocaNames', 'powerSocaNumber']) {
                const store = layer[field];
                if (!store || typeof store !== 'object') continue;
                const moved = {};
                for (const key of Object.keys(store)) {
                    const n = parseInt(key, 10);
                    if (!Number.isFinite(n)) { moved[key] = store[key]; continue; }
                    const ni = indexOf(n);
                    if (ni != null) moved[ni] = store[key];
                }
                layer[field] = moved;
            }
        }
        // The per-circuit stores: a circuit after the gap keeps its cable
        // and typed label under its number now; the gap's are forgotten.
        for (const field of ['powerCircuitCables', 'powerLabelOverrides']) {
            const store = layer[field];
            if (!store || typeof store !== 'object') continue;
            const moved = {};
            for (const key of Object.keys(store)) {
                const n = parseInt(key, 10);
                if (!Number.isFinite(n)) { moved[key] = store[key]; continue; }
                if (n < hole.start) moved[key] = store[key];
                else if (n >= next.from) moved[n + shift] = store[key];
            }
            layer[field] = moved;
        }
        this._circuitTailCache = null;
        // Every circuit after the gap is the one it was, and every multi
        // after it boxes the circuits it did; said in the log if not.
        const circuitsAfter = this.screenCircuits(layer);
        const kept = circuitsAfter.slice(hole.start - 1 + m).map(keyOf);
        const segsPost = segsBefore.filter(s => s.start >= next.from)
            .map(s => `${s.start + shift}-${s.end + shift}`);
        const segsNow = new Set(segsAfter.map(s => `${s.start}-${s.end}`));
        const held = kept.length === postKeys.length && kept.every((k, j) => k === postKeys[j])
            && segsPost.every(x => segsNow.has(x));
        if (shared()) return false;
        this.updateLayers([layer], true, 'Reset Circuits');
        if (typeof this._restateNaming === 'function') this._restateNaming();
        sendClientLog('power_hole_reset', { layerId: layer.id, from: hole.start, circuits: holeN,
                                            laid: m, after: postKeys.length, held });
        return true;
    }

    // A hand-drawn screen's gap (ordinals `start`..`end`) laid again at
    // `spec`'s circuit with the screen's own fill rule along its flow
    // pattern, its cabinets only (_relayCustomPowerFrom lays the rest of
    // the screen): the circuits after it keep their cabinets and move
    // their numbers by the change in the gap's count. { ok, count } or
    // { ok: false, why }.
    _relayCustomGap(layer, start, end, spec) {
        const circuits = this.screenCircuits(layer);
        const gap = circuits.slice(start - 1, end);
        if (!gap.length) return { ok: true, count: 0 };
        const startNum = Number(gap[0].num);
        const picks = [];
        gap.forEach(c => (c.panels || []).forEach((p, i) => {
            if (p && !p.blank) picks.push({ panel: p, layer: (c.layers && c.layers[i]) || layer });
        }));
        const paths = layer.powerCustomPaths || (layer.powerCustomPaths = {});
        let chunks = [];
        if (picks.length) {
            const pattern = this.autoPowerPattern(layer);
            const lattice = this._latticeGridForPicks(layer, picks);
            const lines = this._patternLines(pattern, lattice.grid, lattice.bucket);
            const vertical = isVerticalFlowPattern(pattern);
            const corner = pattern.split('-')[0] || 'tl';
            const fromEnd = vertical ? corner[0] === 'b' : corner[1] === 'r';
            const posOf = (pick) => {
                const at = (vertical ? lattice.rowOf : lattice.colOf).get(pick.panel);
                return Number.isFinite(at) ? (fromEnd ? -at : at) : undefined;
            };
            let cut;
            this._specProbe = spec;
            try {
                cut = this._chunkPicksByCapacity(layer, 'power', startNum, lines, null,
                    { vertical, zigzag: isZFlowPattern(pattern), posOf });
            } finally {
                this._specProbe = null;
            }
            if (!cut || cut.error) return { ok: false, why: (cut && cut.error) || _t('nothing to lay') };
            chunks = cut.chunks.filter(c => c.picks.length);
        }
        const lastNum = Number(gap[gap.length - 1].num);
        const shift = chunks.length - gap.length;
        const out = {};
        Object.keys(paths).forEach(key => {
            const n = parseInt(key, 10);
            if (!Number.isFinite(n) || n < startNum) out[key] = paths[key];
            else if (n > lastNum) out[n + shift] = paths[key];
        });
        chunks.forEach((c, j) => {
            out[startNum + j] = c.picks.map(pick => this.makePathEntry(layer, pick.layer, pick.panel));
        });
        layer.powerCustomPaths = out;
        this._circuitTailCache = null;
        return { ok: true, count: chunks.length };
    }

    // The canvas right-click on a hole's circuit: { label, title, run } or
    // null where the circuit under the cursor is in no hole.
    _prepareResetHoleMenu(x, y) {
        const renderer = window.canvasRenderer;
        if (!renderer || !renderer.canvas || renderer.viewMode !== 'power') return null;
        const rect = renderer.canvas.getBoundingClientRect();
        if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return null;
        const worldY = ((y - rect.top) - renderer.panY) / renderer.zoom;
        const worldX = renderer._unmirrorWorldX(((x - rect.left) - renderer.panX) / renderer.zoom, worldY);
        const hit = renderer.getPanelAt(worldX, worldY);
        if (!hit) return null;
        const under = (this.project.layers || []).find(l => l.id === hit.layerId);
        const circuit = under ? renderer._powerCircuitForPanel(under, hit.panel) : null;
        if (!circuit || !circuit.owner) return null;
        return this._resetHoleMenuFor(circuit.owner, circuit.circuitNum);
    }

    _resetHoleMenuFor(owner, num) {
        const hole = this.powerHoleAt(owner, num);
        if (!hole) return null;
        const circuits = this.screenCircuits(owner);
        const first = circuits[hole.start - 1];
        const last = circuits[hole.end - 1];
        const a = first ? this.getPowerCircuitLabel(owner, first.num) : hole.start;
        const b = last ? this.getPowerCircuitLabel(owner, last.num) : hole.end;
        const span = a === b ? `${a}` : _t('{first} to {last}', { first: a, last: b });
        return {
            label: _t('Reset these circuits'),
            title: _t("{screen}'s circuits {circuits} are on no distro, and the circuits after them are. Reset lays them again with the next "
                + "source's setting, closing the gap. The circuits after them stay as they are, on the boxes they are plugged into. "
                + 'One undo puts it back.', { screen: owner.name, circuits: span }),
            run: () => this.resetPowerHole(owner, hole.rec.from),
        };
    }

    // At a save: a source whose circuits nobody feeds any more goes, from
    // the last one back, and those circuits fall back to the source before
    // it ("Circuits follow their own source": no source, the screen's
    // own). Returns the layers it changed. `goneIds` (a Set) names
    // distros just removed (removeDistro): a source on one of them feeds
    // nothing, wherever its first circuit lies, since the screen, off
    // every distro, can pack to fewer circuits than the source starts at.
    pruneDormantPowerSources(layers, goneIds = null) {
        const changed = [];
        for (const layer of layers || []) {
            if (!layer || !Array.isArray(layer.powerSources) || !layer.powerSources.length) continue;
            let recs = this._powerSourceRecords(layer);
            let dropped = false;
            while (recs.length) {
                const last = recs[recs.length - 1];
                const gone = !!(goneIds && last.distroId && goneIds.has(last.distroId));
                const count = this.screenCircuits(layer).length;
                const assign = layer.powerSocaDistro || {};
                if (gone) {
                    recs = recs.slice(0, -1);
                    dropped = true;
                    layer.powerSources = recs;
                    this._circuitTailCache = null;
                    continue;
                }
                // A source whose first circuit lies past the screen's
                // circuits (no watts or voltage typed yet, or a wall that
                // shrank) is kept as it is, the way a split past the end is:
                // there is nothing to read it against, so nothing proves it
                // unfed.
                if (last.from > count) break;
                const fed = this._socaSegments(layer, count)
                    .some(s => s.end >= last.from && assign[s.index]);
                if (fed) break;
                recs = recs.slice(0, -1);
                dropped = true;
                layer.powerSources = recs;
                this._circuitTailCache = null;
            }
            if (dropped) changed.push(layer);
        }
        return changed;
    }

    // A screen whose grid changed (its columns or rows: updateLayers
    // rebuilds its cabinets) lets go of the cabinets a Reset held its gap
    // to (`cells`, resetPowerHole), on every screen whose gap holds one of
    // its cabinets (a wall's owner holds its members'). The gap and the
    // runs after it keep their first circuits and their box grid, and lay
    // whole circuits again on the new grid; held to the old cabinets, the
    // new ones fell to an extra circuit after the gap (QA 2026-12-03: 10 x
    // 12, columns 10 to 12 gave circuits 7-9 ten wide and a 2 x 3 circuit
    // 10). `regridIds` names the screens whose grid changed. Returns the
    // screens it changed.
    forgetResetCells(regridIds) {
        const ids = new Set((regridIds || []).map(String));
        if (!ids.size || !this.project || !Array.isArray(this.project.layers)) return [];
        const changed = [];
        for (const layer of this.project.layers) {
            if (!layer || !Array.isArray(layer.powerSources)) continue;
            let hit = false;
            const next = layer.powerSources.map(r => {
                if (!r || !Array.isArray(r.cells) || !r.cells.length) return r;
                const touches = ids.has(String(layer.id))
                    || r.cells.some(k => { const t = String(k); return ids.has(t.slice(0, t.lastIndexOf(':'))); });
                if (!touches) return r;
                hit = true;
                const copy = Object.assign({}, r);
                delete copy.cells;
                return copy;
            });
            if (!hit) continue;
            layer.powerSources = next;
            this._circuitTailCache = null;
            changed.push(layer);
        }
        return changed;
    }
}

for (const k of Object.getOwnPropertyNames(_PowerSources.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_PowerSources.prototype, k));
    }
}
