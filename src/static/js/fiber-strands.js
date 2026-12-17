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
//   * a duplex plug (LC duplex, opticalCON, MTP / MPO) moves a link's whole
//     pair to the next good pair, and the partner is left a spare;
//   * single plugs (ST, plain LC, any end nobody says is duplex) replace
//     only the bad strand, and its partner stays.
//
// `taken` below is the strands of THIS cable links hold: a Set or a Map keyed
// by strand.
import { fiberStrandPositions } from './mtp-polarity.js';

export function fiberBadStrands(cable) {
    const have = new Set(fiberStrandPositions(cable));
    const raw = cable && Array.isArray(cable.badStrands) ? cable.badStrands : [];
    return [...new Set(raw.filter(s => have.has(s)))].sort((a, b) => a - b);
}

// Whether one plug of this cable carries a pair.
export function fiberPlugIsDuplex(cable) {
    const kind = cable && cable.kind;
    if (['mtp', 'opticalcon-duo', 'opticalcon-quad'].includes(kind)) return true;
    if (kind !== 'tac') return false;
    return /duplex|opticalcon|\b(mtp|mpo)\b/i.test(String(cable.connector || ''));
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
