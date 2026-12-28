// fiber-strands: which strands a link may take, and where it goes when one
// of them is bad (owner, 2026-12-16). A plain module with no DOM, so any
// page can read it and its rules run under node too
// (tests/js/fiber_strands.test.mjs). The server owns the rules
// (processor_catalog's bad-strand section, the same functions by the same
// names); this is the page's copy, so a window can say what a change will do
// before it is made. A test pins that the two agree.
//
//   * a cable's bad strands are cable.badStrands, sorted;
//   * a bad strand is never offered, picked or counted as a spare;
//   * a duplex plug moves a link's whole pair to the next good pair, and the
//     partner is left a spare;
//   * single plugs replace only the bad strand, and its partner stays;
//   * an opticalCON and an MTP are duplex; a TAC is single, and can be set
//     to duplex (cable.duplex), whatever its ends say (owner, 2026-12-17).
//
// `taken` below is the strands of THIS cable links hold: a Set or a Map keyed
// by strand.
import { fiberPositionsFor, fiberStrandPositions, MTP_BASE8_POSITIONS } from './mtp-polarity.js';

export function fiberBadStrands(cable) {
    const have = new Set(fiberStrandPositions(cable));
    const raw = cable && Array.isArray(cable.badStrands) ? cable.badStrands : [];
    return [...new Set(raw.filter(s => have.has(s)))].sort((a, b) => a - b);
}

// Whether a link's pair moves together on this cable.
export function fiberPlugIsDuplex(cable) {
    const kind = cable && cable.kind;
    if (kind === 'tac') return cable.duplex === true;
    return ['mtp', 'opticalcon-duo', 'opticalcon-quad'].includes(kind);
}

// The strands two by two, as they sit in a duplex plug. An odd last strand
// is in no pair.
export function fiberStrandPairs(cable) {
    const have = fiberStrandPositions(cable);
    const out = [];
    for (let i = 0; i + 1 < have.length; i += 2) out.push([have[i], have[i + 1]]);
    return out;
}

// Every strand no link holds and nobody marked bad: the spares.
export function fiberGoodFree(cable, taken) {
    const bad = new Set(fiberBadStrands(cable));
    return fiberStrandPositions(cable).filter(s => !bad.has(s) && !taken.has(s));
}

// The lowest whole pair with both strands good and free, else null.
export function fiberNextGoodPair(cable, taken) {
    const free = new Set(fiberGoodFree(cable, taken));
    return fiberStrandPairs(cable).find(p => p.every(s => free.has(s))) || null;
}

// The strands a link needing `need` would take, else null.
export function fiberNextFree(cable, taken, need) {
    if (need === 2 && fiberPlugIsDuplex(cable)) {
        const pair = fiberNextGoodPair(cable, taken);
        if (pair) return pair;
    }
    const out = fiberGoodFree(cable, taken).slice(0, need);
    return out.length === need ? out : null;
}

// Where a link on `strands` goes when its strand `n` is bad: its new
// strands in its own order, or null where no good ones are left and it
// stays.
export function badStrandMove(cable, strands, n, taken) {
    const probe = { ...cable, badStrands: [...fiberBadStrands(cable), n] };
    const held = new Set([...taken.keys(), ...strands]);
    if (strands.length === 2 && fiberPlugIsDuplex(cable)) return fiberNextGoodPair(probe, held);
    const free = fiberGoodFree(probe, held);
    return free.length ? strands.map(s => (s === n ? free[0] : s)) : null;
}

// ---- Runs over several cables: the Fiber Plan's barrels -------------------
// processor_catalog's Fiber Plan section owns the model; these are its
// twins by the same names, and a test pins that they agree.
//
// The ONE barrel record is the Fiber Plan tab's (owner, 2026-12-20):
// project.fiberPlan.barrels = [{ id, from, to, beachId, fromStrands?,
// toStart?, name? }]. A barrel at a location (beachId) joins fiber `from`
// (the processor side) to fiber `to` (the box side): strand fromStrands[i]
// of `from` meets the i-th strand of `to` from toStart on (toStart 1 and
// strands 1 up where they are not given), each fiber by its own strand
// numbers: an 8 fiber MTP's fifth is 9 (fiberBarrelLands). `to` null is an open barrel: a fiber's far end
// let go at a location, nothing on from it yet. A box's link names only its
// box leg; the legs before it are read back through the barrels whose `to`
// is that leg's fiber (fiberLinkLegs). A signal keeps its own legs.

// How many strands a cable has: an opticalCON's by its connector, else the
// stored count (processor_catalog fiber_cable_strand_count).
export function fiberCableStrandCount(cable) {
    const kind = cable && cable.kind;
    if (kind === 'opticalcon-duo') return 2;
    if (kind === 'opticalcon-quad') return 4;
    const n = Number(cable && cable.strands);
    return Number.isInteger(n) && n > 0 ? n : 0;
}

// Where a barrel's first strand lands on its `to` fiber.
export function fiberBarrelStart(bar) {
    return Math.max(1, Number(bar && bar.toStart) || 1);
}

// The strands of `to` a barrel may land on: from its first to the fiber's
// last, by the fiber's own numbers.
function barrelRows(bar, toCable) {
    const start = fiberBarrelStart(bar);
    const have = fiberPositionsFor(toCable && toCable.kind, fiberCableStrandCount(toCable));
    const i = have.indexOf(start);
    return i < 0 ? [start] : i ? have.slice(i) : have;
}

// A barrel's strands: [i] is the `from` fiber's strand that meets strand
// fiberBarrelLands(...)[i] of `to`. An open barrel's are the strands that
// end at it.
export function fiberBarrelMap(bar, toCable, fromCable = null) {
    if (!bar) return [];
    if (!bar.to) return (Array.isArray(bar.fromStrands) ? bar.fromStrands : []).map(Number);
    const n = barrelRows(bar, toCable).length;
    if (Array.isArray(bar.fromStrands) && bar.fromStrands.length) return bar.fromStrands.slice(0, n).map(Number);
    if (fromCable && fromCable.kind === 'mtp' && Number(fromCable.strands) === 8) return MTP_BASE8_POSITIONS.slice(0, n);
    return Array.from({ length: n }, (_, i) => i + 1);
}

// The strands of `to` a barrel's strands (fiberBarrelMap) meet, one for
// each; [] for an open barrel.
export function fiberBarrelLands(bar, toCable, fromCable = null) {
    if (!bar || !bar.to) return [];
    return barrelRows(bar, toCable).slice(0, fiberBarrelMap(bar, toCable, fromCable).length);
}

// An output taken off a run that still reaches its box (Just this jump on
// the Fiber Plan tab) is a record among the plan's `ends`, under this and
// the output's name: nothing is plugged into those strands' processor end.
// The server's twin is processor_catalog FIBER_LIFTED.
export const FIBER_LIFTED = 'open:';

// What every run reads its legs through, built once per read of the show:
// the barrels by the fiber they run into, and the checks on legs before a
// barrel (project.fiberPlan.patched = { cableId: { processor: [strands],
// breakout: [strands] } }), and the strands an output was taken off
// (`lifted`, `cable#strand`).
export function fiberLegIndex(project) {
    const cables = new Map();
    for (const c of (project && project.fiberCables) || []) if (c && c.id) cables.set(c.id, c);
    const plan = project && project.fiberPlan && typeof project.fiberPlan === 'object' ? project.fiberPlan : {};
    const into = new Map();
    const order = new Map();
    for (const bar of Array.isArray(plan.barrels) ? plan.barrels : []) {
        if (bar && bar.id && !order.has(bar.id)) order.set(bar.id, order.size);
        if (!bar || !bar.to || bar.to === bar.from || !cables.has(bar.from) || !cables.has(bar.to)) continue;
        if (!into.has(bar.to)) into.set(bar.to, []);
        const to = cables.get(bar.to), from = cables.get(bar.from);
        into.get(bar.to).push({ bar, map: fiberBarrelMap(bar, to, from), lands: fiberBarrelLands(bar, to, from) });
    }
    const patched = plan.patched && typeof plan.patched === 'object' ? plan.patched : {};
    const lifted = new Set();
    for (const e of Array.isArray(plan.ends) ? plan.ends : []) {
        if (e && String(e.out || '').startsWith(FIBER_LIFTED)) for (const s of e.strands || []) lifted.add(`${e.cable}#${Number(s)}`);
    }
    return { into, cables, patched, order, lifted };
}


// Whether a run's output is off it: `legs` from fiberLinkLegs, `index` the
// one they were read through.
export function fiberRunOutputOff(legs, index) {
    const leg = legs && legs[0];
    return !!(leg && leg.cable && index && index.lifted && (leg.strands || []).some(s => index.lifted.has(`${leg.cable}#${Number(s)}`)));
}

// The leg before strands `strands` of fiber `cableId`: { cable, strands, at,
// barrels } where every strand runs back through a barrel onto one fiber,
// else null.
export function fiberLegBack(index, cableId, strands) {
    const list = (index && index.into && index.into.get(cableId)) || [];
    if (!list.length || !strands || !strands.length) return null;
    let from = null, at, out = [], bars = [];
    for (const s of strands.map(Number)) {
        const hit = list.find(k => k.lands.includes(s));
        if (!hit) return null;
        if (from === null) { from = hit.bar.from; at = hit.bar.beachId || null; } else if (hit.bar.from !== from) return null;
        out.push(hit.map[hit.lands.indexOf(s)]);
        if (!bars.includes(hit.bar.id)) bars.push(hit.bar.id);
    }
    return { cable: from, strands: out, at, barrels: bars };
}

// Which ends of a leg before a barrel are checked off: every strand of it.
export function fiberLegPatched(index, cableId, strands) {
    const rec = (index && index.patched && index.patched[cableId]) || {};
    const all = (end) => Array.isArray(rec[end]) && strands.length > 0 && strands.every(s => rec[end].includes(Number(s)));
    return { processor: all('processor'), breakout: all('breakout') };
}

// The legs of a run in order from where it starts: the legs a box link's
// fiber runs back through barrels to (`index`, fiberLegIndex), then its box
// leg (the link itself); or a signal's legs. [] for a copper link or none.
// Each leg before a barrel carries `at` (the barrel's location), `barrels`
// (their ids) and its checks where one is on.
export function fiberLinkLegs(link, index = null) {
    if (!link || typeof link !== 'object') return [];
    if ('legs' in link) return (link.legs || []).filter(l => l && typeof l === 'object' && l.cable);
    if (!link.cable) return [];
    const out = [link];
    if (!index) return out;
    const seen = new Set([link.cable]);
    let cur = { cable: link.cable, strands: (link.strands || []).map(Number) };
    for (;;) {
        const back = fiberLegBack(index, cur.cable, cur.strands);
        if (!back || seen.has(back.cable)) break;
        seen.add(back.cable);
        const leg = { cable: back.cable, strands: back.strands, at: back.at, barrels: back.barrels };
        const p = fiberLegPatched(index, back.cable, back.strands);
        if (p.processor || p.breakout) leg.patched = p;
        out.unshift(leg);
        cur = leg;
    }
    return out;
}

// What each strand position of a run does at the two ends of any one of
// its legs, near the end toward the processor (a signal's from). Every leg
// reads the same: a barrel joins strand k to strand k and crosses the
// pair, as each TAC flips it.
export function fiberStrandRoles(flow, count) {
    const out = [];
    for (let i = 0; i < Math.max(Number(count) || 0, 0); i++) {
        let near, far;
        if (flow === 'bidi') near = far = 'TX/RX';
        else if (flow === 'one-way') { near = 'TX'; far = 'RX'; }
        else if (flow === 'straight') near = far = (i % 2 === 0 ? 'A' : 'B');
        else [near, far] = i % 2 === 0 ? ['TX', 'RX'] : ['RX', 'TX'];
        out.push({ near, far });
    }
    return out;
}

// What a cable ends in, for a barrel: { name, per }, per 'strand' (a
// single-fiber plug), 'pair' (a duplex plug) or 'cable' (one plug of every
// strand: an MTP, an opticalCON).
export function fiberCableEnd(cable) {
    const c = cable || {};
    if (c.kind === 'mtp') return { name: 'MTP', per: 'cable' };
    if (c.kind === 'opticalcon-duo') return { name: 'opticalCON DUO', per: 'cable' };
    if (c.kind === 'opticalcon-quad') return { name: 'opticalCON QUAD', per: 'cable' };
    const conn = typeof c.connector === 'string' ? c.connector.trim() : '';
    if (conn) return { name: conn, per: conn.toLowerCase().includes('duplex') ? 'pair' : 'strand' };
    return { name: '', per: fiberPlugIsDuplex(c) ? 'pair' : 'strand' };
}

// The barrel joining two cables' ends: { type, hybrid, per, ends }. An end
// nobody named takes the plug of a named duplex end across from it.
export function fiberBarrelJoin(nearCable, farCable) {
    let a = fiberCableEnd(nearCable), b = fiberCableEnd(farCable);
    if (!a.name && b.name && b.per === 'pair') a = { ...a, per: 'pair' };
    if (!b.name && a.name && a.per === 'pair') b = { ...b, per: 'pair' };
    const pers = [a.per, b.per];
    const per = pers.includes('strand') ? 'strand' : pers.includes('pair') ? 'pair' : 'cable';
    const hybrid = Boolean(a.name && b.name && a.name !== b.name);
    const type = hybrid ? _t('{a} / {b} hybrid', { a: a.name, b: b.name }) : (a.name || b.name);
    return { type, hybrid, per, ends: [a.name, b.name] };
}

// Barrels for these strands of a box-side fiber: one barrel a strand
// (owner, 2026-12-21: "barrels are one per strand, always", LC duplex
// fiber included), or one coupler where both ends are whole-cable plugs.
function barrelQty(per, toStrands) {
    if (!toStrands.length) return 0;
    if (per === 'cable') return 1;
    return new Set(toStrands).size;
}

// How a join is counted: 'cable' (one coupler) only where neither end has
// strands of its own at the join - an MTP or an opticalCON on both sides -
// else 'strand' (one barrel for every strand through the location).
export function fiberBarrelPer(join) {
    return join && join.per === 'cable' ? 'cable' : 'strand';
}

// How many barrels one barrel record takes, by the one rule every count
// reads (the Fiber Plan's drawing and panel, the pull list, the show pull
// sheet, the binder): one barrel for every strand it joins, LC duplex
// included; one coupler where an MTP or an opticalCON meets another on
// both sides. Every strand the barrel joins counts, whether a link is on
// it yet or not. An open barrel joins nothing yet. Records at one place
// that join the same two whole-cable plugs share their coupler:
// fiberBarrelShares counts it once.
//   { qty, type: "LC duplex barrel" | "MTP coupler" | ..., per, join }
export function fiberBarrelCount(bar, fromCable, toCable) {
    if (!bar || !bar.to || !fromCable || !toCable) return { qty: 0, type: '', per: '', join: null };
    const join = fiberBarrelJoin(fromCable, toCable);
    const per = fiberBarrelPer(join);
    const to = fiberBarrelLands(bar, toCable, fromCable);
    return { qty: barrelQty(per, to), type: fiberBarrelType(join, per), per, join };
}

// The barrel or the coupler a join takes, by name: "LC duplex barrel", "MTP
// coupler", "ST / LC duplex hybrid barrel".
export function fiberBarrelType(join, per) {
    const [a, b] = join.ends, one = per === 'cable';
    return join.hybrid ? (one ? _t('{a} / {b} hybrid coupler', { a, b }) : _t('{a} / {b} hybrid barrel', { a, b }))
        : !join.type ? (one ? _t('Fiber coupler') : _t('Fiber barrel'))
            : one ? _t('{connector} coupler', { connector: join.type }) : _t('{connector} barrel', { connector: join.type });
}

// So many barrels of a join's kind, "2 × LC barrels" (`per` as
// fiberBarrelCount gives it).
export function fiberBarrelQtyText(join, per, n) {
    const [a, b] = join.ends, one = per === 'cable', connector = join.type;
    if (join.hybrid) {
        return one ? _tn('{n} × {a} / {b} hybrid coupler', '{n} × {a} / {b} hybrid couplers', n, { a, b })
            : _tn('{n} × {a} / {b} hybrid barrel', '{n} × {a} / {b} hybrid barrels', n, { a, b });
    }
    if (!connector) return one ? _tn('{n} × Fiber coupler', '{n} × Fiber couplers', n) : _tn('{n} × Fiber barrel', '{n} × Fiber barrels', n);
    return one ? _tn('{n} × {connector} coupler', '{n} × {connector} couplers', n, { connector })
        : _tn('{n} × {connector} barrel', '{n} × {connector} barrels', n, { connector });
}

// The barrels to pull: one row per location and pair of fibers joined,
// [{ at, from, to, qty, type, per, barrels: [ids] }] in the show's barrel
// order (processor_catalog fiber_barrel_totals).
export function fiberBarrelTotals(project) {
    const rows = new Map();
    for (const sh of fiberBarrelShares(project).values()) {
        if (!rows.has(sh.group)) rows.set(sh.group, { at: sh.at, from: sh.from, to: sh.to, type: sh.type, per: sh.per, barrels: [], qty: 0, order: sh.order });
        const row = rows.get(sh.group);
        row.barrels.push(sh.id);
        row.qty += sh.qty;
        row.order = Math.min(row.order, sh.order);
    }
    return [...rows.values()].sort((a, b) => a.order - b.order).map(({ order, ...r }) => r);
}

// The one rule, record by record (the Fiber Plan's drawing and panel read
// this; fiberBarrelTotals adds it up): every barrel a record's strands sit
// in - one a strand, or the whole cable on a coupler - counts once, on the
// first record (in the show's barrel order) at that place joining those two
// fibers (only a coupler can be shared). Map(barrel id -> { id, group, at, from, to, type, per, order,
// qty: the barrels it counts, shared: those another record counts,
// sharedWith: [ids], units: [{ unit, rows: [i...], owner }] }).
export function fiberBarrelShares(project) {
    const index = fiberLegIndex(project);
    const all = [];
    for (const list of index.into.values()) for (const k of list) all.push(k);
    all.sort((a, b) => index.order.get(a.bar.id) - index.order.get(b.bar.id));
    const owners = new Map();      // group|unit -> barrel id
    const out = new Map();
    for (const { bar, lands } of all) {
        const c = fiberBarrelCount(bar, index.cables.get(bar.from), index.cables.get(bar.to));
        const group = `${bar.beachId || ''}|${bar.from}|${bar.to}`;
        const units = new Map();
        lands.forEach((t, i) => {
            const u = c.per === 'cable' ? 0 : t;
            if (!units.has(u)) units.set(u, []);
            units.get(u).push(i);
        });
        const rec = { id: bar.id, group, at: bar.beachId || null, from: bar.from, to: bar.to, type: c.type, per: c.per,
                      order: index.order.get(bar.id), qty: 0, shared: 0, sharedWith: [], units: [] };
        for (const [u, rows] of units) {
            const key = `${group}|${u}`;
            if (!owners.has(key)) owners.set(key, bar.id);
            const owner = owners.get(key);
            if (owner === bar.id) rec.qty += 1;
            else { rec.shared += 1; if (!rec.sharedWith.includes(owner)) rec.sharedWith.push(owner); }
            rec.units.push({ unit: u, rows, owner });
        }
        out.set(bar.id, rec);
    }
    return out;
}

// What a signal can be (processor_catalog FIBER_SIGNAL_TYPES): its name,
// the strands it takes and how they run. The page's twin; a test pins that
// the two lists agree.
export const FIBER_SIGNAL_TYPES = [
    { id: 'sdi', name: 'SDI', strands: 1, flow: 'one-way' },
    { id: 'sdi-12g', name: '12G-SDI', strands: 1, flow: 'one-way' },
    { id: 'sdi-3g', name: '3G-SDI', strands: 1, flow: 'one-way' },
    { id: 'sdi-trx', name: 'SDI transceiver', strands: 2, flow: 'duplex' },
    { id: 'sfp', name: 'SFP', strands: 2, flow: 'duplex' },
    { id: 'sfp-bidi', name: 'BiDi SFP', strands: 1, flow: 'bidi' },
    { id: 'qsfp', name: 'QSFP', strands: 8, flow: 'duplex' },
    { id: 'network', name: 'Network', strands: 2, flow: 'duplex' },
    { id: 'dante', name: 'Dante', strands: 2, flow: 'duplex' },
    { id: 'madi', name: 'MADI', strands: 2, flow: 'duplex' },
    { id: 'audio', name: 'Analog audio', strands: 1, flow: 'bidi' },
    { id: 'intercom', name: 'Intercom', strands: 2, flow: 'duplex' },
    { id: 'camera', name: 'Camera / CCU', strands: 2, flow: 'straight' },
    { id: 'led', name: 'LED Duplex', strands: 2, flow: 'duplex' },
    { id: 'led-bidi', name: 'LED BiDi', strands: 1, flow: 'bidi' },
    { id: 'opticalcon-duo', name: 'opticalCON DUO', strands: 2, flow: 'duplex' },
    { id: 'opticalcon-quad', name: 'opticalCON QUAD', strands: 4, flow: 'duplex' },
    { id: 'kvm', name: 'KVM', strands: 2, flow: 'duplex' },
    { id: 'tally', name: 'Tally / GPIO', strands: 2, flow: 'duplex' },
    { id: 'other', name: 'Other', strands: 2, flow: 'duplex' },
];

// A signal type by id; Other for one the list does not have.
export function fiberSignalType(id) {
    return FIBER_SIGNAL_TYPES.find(t => t.id === id) || FIBER_SIGNAL_TYPES[FIBER_SIGNAL_TYPES.length - 1];
}

// A signal's type name by id: "SDI", "Network", Other for one the list does
// not have (the same list as FIBER_SIGNAL_TYPES above).
export const FIBER_SIGNAL_TYPE_NAMES = Object.fromEntries(FIBER_SIGNAL_TYPES.map(t => [t.id, t.name]));

// Those of the names that are words, for another language; the rest (SDI,
// SFP, Dante) are what the gear says.
const SIGNAL_WORDS = {
    'sdi-trx': _tk('SDI transceiver'), network: _tk('Network'), audio: _tk('Analog audio'), intercom: _tk('Intercom'),
    camera: _tk('Camera / CCU'), tally: _tk('Tally / GPIO'), other: _tk('Other'),
    led: _tk('LED Duplex'), 'led-bidi': _tk('LED BiDi'),
};

export function fiberSignalTypeName(id) {
    const t = fiberSignalType(id);
    return SIGNAL_WORDS[t.id] ? _t(SIGNAL_WORDS[t.id]) : t.name;
}
