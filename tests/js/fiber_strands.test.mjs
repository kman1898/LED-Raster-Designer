// Which strands a link may take and where a bad one sends it
// (fiber-strands.js, owner 2026-12-16).
import { test, expect, report } from './harness.mjs';
import { fiberPlugIsDuplex, fiberStrandPairs, fiberGoodFree, fiberNextFree, badStrandMove }
    from '../../src/static/js/fiber-strands.js';

const tac = (connector, strands = 12, badStrands = []) => ({ kind: 'tac', strands, connector, badStrands });

test('the plug says whether a pair moves together', () => {
    for (const c of ['LC duplex', 'lc DUPLEX', 'SC Duplex', 'opticalCON DUO', 'MTP / MPO']) {
        expect(fiberPlugIsDuplex(tac(c))).toBe(true);
    }
    for (const c of ['ST', 'LC', 'SC', 'Simplex', '', undefined]) expect(fiberPlugIsDuplex(tac(c))).toBe(false);
    expect(fiberPlugIsDuplex({ kind: 'mtp', strands: 12 })).toBe(true);
    expect(fiberPlugIsDuplex({ kind: 'opticalcon-quad', strands: 4 })).toBe(true);
});

test('an 8 fiber MTP pairs by position, and an odd strand is in no pair', () => {
    expect(fiberStrandPairs({ kind: 'mtp', strands: 8 })).toEqual([[1, 2], [3, 4], [9, 10], [11, 12]]);
    expect(fiberStrandPairs(tac('ST', 5))).toEqual([[1, 2], [3, 4]]);
});

test('a bad strand is no spare, and a duplex link takes a whole pair', () => {
    const taken = new Set([1, 2]);
    expect(fiberGoodFree(tac('ST', 6, [3]), taken)).toEqual([4, 5, 6]);
    expect(fiberNextFree(tac('LC duplex', 6, [3]), taken, 2)).toEqual([5, 6]);
    expect(fiberNextFree(tac('ST', 6, [3]), taken, 2)).toEqual([4, 5]);
    expect(fiberNextFree(tac('ST', 4, [3]), taken, 2)).toBe(null);
});

test('a duplex plug moves the pair, single plugs the one strand', () => {
    const taken = new Set([1, 2]);
    expect(badStrandMove(tac('LC duplex', 8), [3, 4], 3, taken)).toEqual([5, 6]);
    expect(badStrandMove(tac('LC', 8), [3, 4], 3, taken)).toEqual([5, 4]);
    expect(badStrandMove(tac('LC', 8), [3], 3, taken)).toEqual([4]);
    expect(badStrandMove(tac('LC duplex', 5), [3, 4], 3, taken)).toBe(null);
    expect(badStrandMove(tac('ST', 5), [3, 4], 4, taken)).toEqual([3, 5]);
});

report();
