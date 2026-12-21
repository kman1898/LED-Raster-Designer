// Which strands a link may take and where a bad one sends it
// (fiber-strands.js, owner 2026-12-16).
import { test, expect, report } from './harness.mjs';
import { fiberPlugIsDuplex, fiberStrandPairs, fiberGoodFree, fiberNextFree, badStrandMove,
    fiberLinkLegs, fiberStrandRoles, fiberCableEnd, fiberBarrelJoin, fiberLegIndex, fiberBarrelMap,
    fiberBarrelCount, fiberBarrelTotals, fiberBarrelShares }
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

// Runs over several cables (the Fiber Plan's barrels): the server's twins
// agree with these, and tests/test_fiber_barrels.py pins the two together.
test('a run reads its legs from the processor to the box through the barrels', () => {
    const show = {
        fiberCables: [{ id: 'trunk', kind: 'tac', strands: 24 }, { id: 'tail', kind: 'tac', strands: 4 },
                      { id: 'vw', kind: 'tac', strands: 12 }],
        fiberPlan: { barrels: [
            { id: 'bar1', from: 'trunk', to: 'tail', beachId: 'b4', fromStrands: [5, 6, 7, 8] },
            { id: 'bar2', from: 'vw', to: 'trunk', beachId: 'b1' },
            { id: 'bar3', from: 'vw', to: null, beachId: 'b2', fromStrands: [11, 12] }],
            patched: { trunk: { processor: [7, 8] } } },
    };
    const index = fiberLegIndex(show);
    const legs = fiberLinkLegs({ cable: 'tail', strands: [3, 4] }, index);
    expect(legs.map(l => [l.cable, l.strands, l.at || null])).toEqual([['vw', [7, 8], 'b1'], ['trunk', [7, 8], 'b4'], ['tail', [3, 4], null]]);
    expect(legs[1].patched).toEqual({ processor: true, breakout: false });
    expect(legs[0].patched).toBe(undefined);
    // a strand no barrel joins ends the run there
    expect(fiberLinkLegs({ cable: 'tail', strands: [1, 2] }, index).map(l => l.cable)).toEqual(['vw', 'trunk', 'tail']);
    expect(fiberLinkLegs({ cable: 'vw', strands: [1, 2] }, index).map(l => l.cable)).toEqual(['vw']);
    // without the index a link is its box leg alone
    expect(fiberLinkLegs({ cable: 'tac', strands: [1, 2] })).toEqual([{ cable: 'tac', strands: [1, 2] }]);
    expect(fiberLinkLegs({ copper: 'Cat6A' })).toEqual([]);
    expect(fiberLinkLegs({ type: 'sdi', legs: [] })).toEqual([]);
    // a plain barrel maps strand n to strand n as far as the far fiber goes
    expect(fiberBarrelMap({ id: 'x', from: 'a', to: 'b' }, { kind: 'tac', strands: 4 })).toEqual([1, 2, 3, 4]);
    expect(fiberBarrelMap({ id: 'x', from: 'a', to: 'b', toStart: 3 }, { kind: 'tac', strands: 4 })).toEqual([1, 2]);
    expect(fiberBarrelMap({ id: 'x', from: 'a', to: null, fromStrands: [3] }, null)).toEqual([3]);
});

test('barrels are counted by one rule: one for every strand, a coupler only for two whole-cable plugs', () => {
    // owner, 2026-12-21: "barrels are one per strand, always", LC duplex included
    const lc = (id, strands) => ({ id, kind: 'tac', strands, connector: 'LC duplex' });
    const st = (id, strands) => ({ id, kind: 'tac', strands, connector: 'ST' });
    const mtp = (id) => ({ id, kind: 'mtp', strands: 12 });
    const bar = { id: 'b', from: 'h', to: 't', fromStrands: [1, 2, 3, 4] };
    const four = fiberBarrelCount(bar, lc('h', 24), lc('t', 4));
    expect([four.qty, four.type, four.per]).toEqual([4, 'LC duplex barrel', 'strand']);
    expect(fiberBarrelCount(bar, st('h', 24), st('t', 4)).qty).toBe(4);
    const cp = fiberBarrelCount(bar, mtp('h'), mtp('t'));
    expect([cp.qty, cp.type, cp.per]).toEqual([1, 'MTP coupler', 'cable']);
    // an MTP meeting a TAC has single strands at the join: a barrel a strand
    expect(fiberBarrelCount(bar, mtp('h'), lc('t', 4)).qty).toBe(4);
    expect(fiberBarrelCount({ ...bar, to: null }, lc('h', 24), null).qty).toBe(0);
    // two BiDi runs on one pair at one place: two strands, two barrels, and
    // the tab's record-by-record count adds up to the pull list's
    const show = { fiberCables: [lc('h', 24), lc('t', 4)], fiberPlan: { barrels: [
        { id: 'b1', from: 'h', to: 't', beachId: 'x', fromStrands: [1] },
        { id: 'b2', from: 'h', to: 't', beachId: 'x', fromStrands: [2], toStart: 2 }] } };
    expect(fiberBarrelTotals(show).map(r => [r.at, r.qty, r.type, r.barrels])).toEqual([['x', 2, 'LC duplex barrel', ['b1', 'b2']]]);
    const shares = fiberBarrelShares(show);
    expect([shares.get('b1').qty, shares.get('b1').shared, shares.get('b2').qty, shares.get('b2').shared]).toEqual([1, 0, 1, 0]);
    // two records joining the same two MTPs at one place share one coupler
    const whole = { fiberCables: [mtp('h'), mtp('t')], fiberPlan: { barrels: [
        { id: 'c1', from: 'h', to: 't', beachId: 'x', fromStrands: [1, 2] },
        { id: 'c2', from: 'h', to: 't', beachId: 'x', fromStrands: [3, 4], toStart: 3 }] } };
    const ws = fiberBarrelShares(whole);
    expect([ws.get('c1').qty, ws.get('c2').qty, ws.get('c2').shared, ws.get('c2').sharedWith]).toEqual([1, 0, 1, ['c1']]);
    expect(fiberBarrelTotals(whole).map(r => r.qty)).toEqual([1]);
});

test('every leg reads TX at its processor end and RX at its box end', () => {
    expect(fiberStrandRoles('duplex', 2)).toEqual([{ near: 'TX', far: 'RX' }, { near: 'RX', far: 'TX' }]);
    expect(fiberStrandRoles('bidi', 1)).toEqual([{ near: 'TX/RX', far: 'TX/RX' }]);
    expect(fiberStrandRoles('one-way', 1)).toEqual([{ near: 'TX', far: 'RX' }]);
    expect(fiberStrandRoles('straight', 2)).toEqual([{ near: 'A', far: 'A' }, { near: 'B', far: 'B' }]);
});

test('a barrel is named and counted by the two ends it joins', () => {
    const lc = { kind: 'tac', strands: 12, connector: 'LC duplex' };
    const st = { kind: 'tac', strands: 12, connector: 'ST' };
    expect(fiberCableEnd(lc)).toEqual({ name: 'LC duplex', per: 'pair' });
    expect(fiberBarrelJoin(lc, lc)).toEqual({ type: 'LC duplex', hybrid: false, per: 'pair', ends: ['LC duplex', 'LC duplex'] });
    expect(fiberBarrelJoin(st, lc)).toEqual({ type: 'ST / LC duplex hybrid', hybrid: true, per: 'strand', ends: ['ST', 'LC duplex'] });
    expect(fiberBarrelJoin({ kind: 'mtp', strands: 12 }, { kind: 'mtp', strands: 24 }).per).toBe('cable');
});

report();
