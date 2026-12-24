// Bars of any size on the Curve: with only the old sizes lit the answer is
// the one it has always been, pinned joint for joint, and a 5, a 6 or a
// typed 8 is laid like any other bar. Run by tests/test_curve_math.py.
import { describe, it, expect, report } from './harness.mjs';
import { CURVE_DEFAULTS, screenCurve } from '../../src/static/js/curve-math.js';

const solve = (panels, sizes, entry, value, from, goal, locks) => screenCurve({ panels, panelWidthM: 0.5, sizes, locks,
    settings: { ...CURVE_DEFAULTS, on: true, entry, value, from, goal } });

describe('only singles to quads lit: the same bars and angles as ever', () => {
    // panels, sizes, entry, value, built from, goal, locks, bars, joints
    for (const [panels, sizes, entry, value, from, goal, locks, bars, joints] of [
        [30, [1, 2, 3, 4], 'degrees', 90, 'center', 'simplest', [-5, -3, 0, 3, 5],
            '111111111111111111111111111111', '3 3 3 3 3 3 3 3 3 3 3 3 3 3 3 3 3 3 3 3 3 3 3 3 3 3 3 3 3'],
        [30, [1, 2, 3, 4], 'degrees', 40, 'left', 'even', [-5, 0, 5],
            '3333333333', '0 0 5 0 0 5 0 0 5 0 0 5 0 0 5 0 0 5 0 0 5 0 0 5 0 0 5 0 0'],
        [30, [1, 2], 'degrees', 30, 'right', 'tightest', [-5, -2.5, 0, 2.5, 5],
            '1221221221211221221', '2.5 0 2.5 0 0 2.5 0 2.5 0 0 2.5 0 2.5 0 0 2.5 0 0 2.5 2.5 0 0 0 2.5 2.5 0 0 0 2.5'],
        [60, [1, 2, 3, 4], 'degrees', 90, 'center', 'simplest', [-5, 0, 5],
            '223232322442442442441', '0 5 0 5 0 0 0 0 5 0 0 5 0 5 0 0 0 0 5 0 5 0 0 0 5 0 0 0 5 0 5 0 0 0 5 0 0 0 5 0 5 0 0 0 5 0 0 0 5 0 5 0 0 0 5 0 0 0 5'],
        [23, [2, 3], 'degrees', 50, 7, 'simplest', [-7.5, -5, 0, 5, 7.5],
            '233323232', '0 5 0 0 7.5 0 0 7.5 0 0 5 0 5 0 0 5 0 5 0 0 7.5 0'],
        [17, [1, 3, 4], 'percent', 10, 4.5, 'tightest', [-5, -3, 0, 3, 5],
            '11111111111111111', '3 0 5 0 5 0 3 0 5 0 3 3 0 3 3 0'],
    ]) {
        it(`${panels} panels, ${sizes.join()} lit, ${value} ${entry} from ${from}, ${goal}`, () => {
            const out = solve(panels, sizes, entry, value, from, goal, locks);
            expect(out.errors).toEqual([]);
            expect(out.bars.join('')).toBe(bars);
            expect(out.joints.join(' ')).toBe(joints);
        });
    }
});

describe('wider bars on a curve', () => {
    for (const [panels, sizes] of [[12, [6]], [30, [1, 2, 3, 4, 5, 6]], [32, [8]], [60, [1, 2, 3, 4, 5, 6, 8]]]) {
        it(`${panels} panels, ${sizes.join()} lit: covered end to end, bending only between bars`, () => {
            for (const goal of ['simplest', 'even', 'tightest']) {
                const out = solve(panels, sizes, 'degrees', 15, 'center', goal, [-5, -3, 0, 3, 5]);
                expect(out.errors).toEqual([]);
                expect(out.bars.reduce((a, b) => a + b, 0)).toBe(panels);
                expect(out.bars.every((b) => sizes.includes(b))).toBe(true);
                let at = 0;
                const ends = new Set(out.bars.map((b) => (at += b)));
                expect(out.joints.every((a, j) => a === 0 || ends.has(j + 1))).toBe(true);
                expect(out.joints.some((a) => a !== 0)).toBe(true);
            }
        });
    }
});

report();
