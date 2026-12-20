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
import { fiberStrandPositions } from './mtp-polarity.js';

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

// ---- Runs over several cables (Layout View, 2026-12-19) -------------------
// processor_catalog's Layout View section owns the model; these are its
// twins by the same names, and a test pins that they agree.
//
// A box's link may reach it over several cables joined by barrels:
// link.via = [{ cable, strands, at }] are the legs before the box leg, in
// order from the processor, `at` the location of the barrel after each. A
// signal keeps its legs in signal.legs.

// The legs of a run in order from where it starts: a box link's via legs
// and then its box leg (the link itself), or a signal's legs. [] for a
// copper link or none.
export function fiberLinkLegs(link) {
    if (!link || typeof link !== 'object') return [];
    if ('legs' in link) return (link.legs || []).filter(l => l && typeof l === 'object' && l.cable);
    if (!link.cable) return [];
    if (!Array.isArray(link.via)) return [link];
    return [...link.via.filter(l => l && typeof l === 'object'), link];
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

// The barrel joining two cables' ends: { type, hybrid, per, ends }.
export function fiberBarrelJoin(nearCable, farCable) {
    const a = fiberCableEnd(nearCable), b = fiberCableEnd(farCable);
    const pers = [a.per, b.per];
    const per = pers.includes('strand') ? 'strand' : pers.includes('pair') ? 'pair' : 'cable';
    const hybrid = Boolean(a.name && b.name && a.name !== b.name);
    const type = hybrid ? `${a.name} / ${b.name} hybrid` : (a.name || b.name);
    return { type, hybrid, per, ends: [a.name, b.name] };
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

export function fiberSignalTypeName(id) {
    return fiberSignalType(id).name;
}
