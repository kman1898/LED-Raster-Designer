// Which strands a link may take and where a bad one sends it
// (fiber-strands.js, owner 2026-12-16).
import { test, expect, report } from './harness.mjs';
import { fiberPlugIsDuplex, fiberStrandPairs, fiberGoodFree, fiberNextFree, badStrandMove }
    from '../../src/static/js/fiber-strands.js';

// 'duplex' a TAC set to duplex, 'single' one left as it starts
const tac = (plugs, strands = 12, badStrands = []) => ({ kind: 'tac', strands, connector: 'LC duplex', badStrands,
    ...(plugs === 'duplex' ? { duplex: true } : {}) });

test('the plug says whether a pair moves together', () => {
    expect(fiberPlugIsDuplex(tac('duplex'))).toBe(true);
    expect(fiberPlugIsDuplex(tac('single'))).toBe(false);
    expect(fiberPlugIsDuplex({ kind: 'mtp', strands: 12 })).toBe(true);
    expect(fiberPlugIsDuplex({ kind: 'opticalcon-quad', strands: 4 })).toBe(true);
});

test('an 8 fiber MTP pairs by position, and an odd strand is in no pair', () => {
    expect(fiberStrandPairs({ kind: 'mtp', strands: 8 })).toEqual([[1, 2], [3, 4], [9, 10], [11, 12]]);
    expect(fiberStrandPairs(tac('single', 5))).toEqual([[1, 2], [3, 4]]);
});

test('a bad strand is no spare, and a duplex link takes a whole pair', () => {
    const taken = new Set([1, 2]);
    expect(fiberGoodFree(tac('single', 6, [3]), taken)).toEqual([4, 5, 6]);
    expect(fiberNextFree(tac('duplex', 6, [3]), taken, 2)).toEqual([5, 6]);
    expect(fiberNextFree(tac('single', 6, [3]), taken, 2)).toEqual([4, 5]);
    expect(fiberNextFree(tac('single', 4, [3]), taken, 2)).toBe(null);
});

test('a duplex plug moves the pair, single plugs the one strand', () => {
    const taken = new Set([1, 2]);
    expect(badStrandMove(tac('duplex', 8), [3, 4], 3, taken)).toEqual([5, 6]);
    expect(badStrandMove(tac('single', 8), [3, 4], 3, taken)).toEqual([5, 4]);
    expect(badStrandMove(tac('single', 8), [3], 3, taken)).toEqual([4]);
    expect(badStrandMove(tac('duplex', 5), [3, 4], 3, taken)).toBe(null);
    expect(badStrandMove(tac('single', 5), [3, 4], 4, taken)).toEqual([3, 5]);
});

report();
