// The Rigging tab's bar-fitting math: how a wall `total` panels wide is
// covered by header bars of the sizes the user picked. Plain functions, no
// DOM, so tests/test_rigging_math.py can run the file under node.
// Classic script: defines the global RiggingMath, loads before the app.
const RiggingMath = (() => {
    function cleanSizes(sizes) {
        const ok = (Array.isArray(sizes) ? sizes : []).filter(n => Number.isInteger(n) && n > 0);
        return Array.from(new Set(ok)).sort((a, b) => a - b);
    }

    // The sizes laid out left to right as symmetric as they can be: sizes
    // that appear an even number of times become mirrored pairs (largest
    // nearest the middle); one leftover size sits dead center; two or more
    // leftovers become the outer bookends.
    function arrangeSymmetric(sizes) {
        const counts = new Map();
        for (const s of sizes) counts.set(s, (counts.get(s) || 0) + 1);

        const pairSizes = [];
        const leftoverSizes = [];
        for (const [size, count] of counts.entries()) {
            for (let i = 0; i < Math.floor(count / 2); i++) pairSizes.push(size);
            if (count % 2 === 1) leftoverSizes.push(size);
        }
        pairSizes.sort((a, b) => b - a);
        leftoverSizes.sort((a, b) => b - a);

        const coreLeft = [];
        const coreRight = [];
        for (const size of pairSizes) {
            coreLeft.unshift(size);
            coreRight.push(size);
        }

        let center = [];
        const outerLeft = [];
        const outerRight = [];
        const remaining = [...leftoverSizes];
        while (remaining.length >= 2) {
            outerLeft.unshift(remaining.shift());
            outerRight.push(remaining.shift());
        }
        if (remaining.length === 1) center = remaining;

        return [...outerLeft, ...coreLeft, ...center, ...coreRight, ...outerRight];
    }

    // A single (a 1-panel bar) costs this much more than any other bar, so
    // the tables below minimize singles first and bars second.
    const SINGLE_COST = 10000;

    // Coin-change tables for 0..total: the cheapest way to make each width
    // (fewest singles, then fewest bars) and the last bar of that answer.
    // Greedy fails here (sizes 3,4,5,6 and a width of 7 would take a 6 and
    // strand a 1).
    function _fewestBarsTable(total, valid) {
        const cost = new Array(total + 1).fill(Infinity);
        const lastSize = new Array(total + 1).fill(0);
        cost[0] = 0;
        for (let n = 1; n <= total; n++) {
            for (const size of valid) {
                const step = size === 1 ? SINGLE_COST + 1 : 1;
                if (size <= n && cost[n - size] + step < cost[n]) {
                    cost[n] = cost[n - size] + step;
                    lastSize[n] = size;
                }
            }
        }
        const singles = (n) => Math.floor(cost[n] / SINGLE_COST);
        const bars = (n) => cost[n] % SINGLE_COST;
        return { cost, lastSize, singles, bars };
    }

    function _barsFor(n, table) {
        const bars = [];
        for (let left = n; left > 0; left -= table.lastSize[left]) bars.push(table.lastSize[left]);
        return bars;
    }

    function isSymmetric(bars) {
        return bars.every((b, i) => b === bars[bars.length - 1 - i]);
    }

    // The header bars for a wall `total` panels wide, left to right, or null
    // when the sizes cannot make that width at all. In order of priority:
    //   1. as few singles (1-panel bars) as the width allows - a mirror
    //      layout is never worth extra singles (19 wide with 1s and 2s takes
    //      one single, not three);
    //   2. a mirror image where one exists at that many singles: the same
    //      bars either side of the middle, at most one dead center (8 wide
    //      with every size is 4 + 4, not 6 + 2);
    //   3. the fewest bars.
    // When no mirror exists the singles stand at the left, then the rest in
    // the most balanced order (19 wide with 1s and 2s is 1, then nine 2s).
    function fitBars(total, sizes) {
        const valid = cleanSizes(sizes);
        if (!Number.isInteger(total) || total <= 0 || valid.length === 0) return null;

        const table = _fewestBarsTable(total, valid);
        if (table.cost[total] === Infinity) return null;
        const fewestSingles = table.singles(total);

        // A mirror: each side is `half` panels wide, plus an optional center
        // bar (an odd width needs one of an odd size).
        let best = null;
        for (const centre of [0, ...valid]) {
            const rest = total - centre;
            if (rest < 0 || rest % 2 !== 0) continue;
            const half = rest / 2;
            if (table.cost[half] === Infinity) continue;
            const singles = 2 * table.singles(half) + (centre === 1 ? 1 : 0);
            if (singles !== fewestSingles) continue;
            const count = 2 * table.bars(half) + (centre ? 1 : 0);
            if (!best || count < best.count) best = { count, centre, half };
        }

        if (best) {
            // Smallest bar outermost, largest nearest the middle.
            const side = _barsFor(best.half, table).sort((a, b) => a - b);
            const mirrored = [...side].reverse();
            return [...side, ...(best.centre ? [best.centre] : []), ...mirrored];
        }
        const bars = _barsFor(total, table);
        const singles = bars.filter(b => b === 1);
        return [...singles, ...arrangeSymmetric(bars.filter(b => b !== 1))];
    }

    // Dragging bar `index` by `deltaPanels` panels (negative = left): the
    // bars keep their sizes and only change places, so the wall stays
    // covered edge to edge. The dragged bar swaps with a neighbor once its
    // leading edge passes that neighbor's middle, so a long bar can still
    // reach either end of the wall.
    function moveBar(bars, index, deltaPanels) {
        return moveBarWithSlot(bars, index, deltaPanels).bars;
    }

    // The same, with where the dragged bar ended up: { bars, slot }.
    function moveBarWithSlot(bars, index, deltaPanels) {
        if (!Array.isArray(bars) || !Number.isInteger(index) || index < 0 || index >= bars.length) {
            return { bars, slot: index };
        }
        const span = bars[index];
        let left = 0;
        for (let i = 0; i < index; i++) left += bars[i];
        const dragLeft = left + deltaPanels;
        const dragRight = dragLeft + span;
        let slot = 0;
        let pos = 0;
        for (let i = 0; i < bars.length; i++) {
            const mid = pos + bars[i] / 2;
            pos += bars[i];
            if (i === index) continue;
            // a bar to the left stays left until the dragged bar's left edge
            // crosses its middle; a bar to the right joins the left once the
            // dragged bar's right edge crosses its middle
            if (i < index ? dragLeft >= mid : dragRight > mid) slot++;
        }
        const rest = bars.filter((_, i) => i !== index);
        return { bars: [...rest.slice(0, slot), span, ...rest.slice(slot)], slot };
    }

    // How many bars in all, and how many of each size, across any number of
    // screens' bar lists: { total, bySize: { 4: 6, 2: 2 } }.
    function tally(barLists) {
        const bySize = {};
        let total = 0;
        for (const bars of barLists || []) {
            for (const size of Array.isArray(bars) ? bars : []) {
                if (!Number.isInteger(size) || size <= 0) continue;
                bySize[size] = (bySize[size] || 0) + 1;
                total++;
            }
        }
        return { total, bySize };
    }

    // How many panels wide the wall stands: its columns, whatever its Pixel
    // Map rotation (owner, 2026-11-10): the rotation only turns the picture,
    // the bars follow the wall as built along its real bottom, and how the
    // wall stands is set on the 3D tab. `rows` and `rotation` are ignored.
    function wallPanels(columns, rows, rotation) {
        return Number(columns) || 0;
    }

    // How many panels a row of bars covers.
    function barPanels(bars) {
        return (Array.isArray(bars) ? bars : []).reduce((sum, n) => sum + (Number(n) || 0), 0);
    }

    // Do these bars cover a wall this many panels wide, edge to edge? An
    // empty row is no claim on the wall, so it never fails.
    function barsFit(bars, width) {
        const panels = barPanels(bars);
        return panels === 0 || panels === width;
    }

    // Dragging the edge between bars[boundary] and bars[boundary + 1] by
    // `deltaPanels` (positive = to the right): the bar the edge belongs to
    // grows and the one beside it shrinks by the same whole number of
    // panels, so the wall stays covered. Both bars stay one of `sizes`, the
    // ones on the show's list: the move stops at the last panel that leaves
    // two of them.
    function resizeBoundary(bars, boundary, deltaPanels, sizes = BASE_SIZES) {
        if (!Array.isArray(bars) || !Number.isInteger(boundary) || boundary < 0 || boundary >= bars.length - 1) return bars;
        const a = bars[boundary];
        const b = bars[boundary + 1];
        const want = Math.max(1 - a, Math.min(b - 1, Math.round(deltaPanels) || 0));
        const step = Math.sign(want);
        let d = want;
        while (d && !(sizes.includes(a + d) && sizes.includes(b - d))) d -= step;
        if (!d) return bars;
        const out = bars.slice();
        out[boundary] = a + d;
        out[boundary + 1] = b - d;
        return out;
    }

    // ---- the sizes on the list -------------------------------------------
    //
    // ANY SIZE (owner, 2026-12-23: "we need to be able to add whatever sized
    // header bars that we want. Some companies use 123456"): 1 to 6 are on
    // every show's list, and any other whole number of panels joins it.
    const BASE_SIZES = [1, 2, 3, 4, 5, 6];

    // The list a show offers: 1 to 6 and every size in `lists` (the sizes
    // lit and the bars laid anywhere in it), smallest first.
    function sizeList(...lists) {
        return cleanSizes([...BASE_SIZES, ...lists.flatMap(l => (Array.isArray(l) ? l : []))]);
    }

    // A size as typed: { size }, or { why } saying why it is not one.
    // `most` is the widest wall there can be: no bar is wider than that.
    function readSize(text, most) {
        const said = String(text == null ? '' : text).trim();
        const n = /^\d+$/.test(said) ? Number(said) : NaN;
        if (!(n >= 1)) return { why: _t('Type a whole number of panels, 1 or more, like 8.') };
        if (n > most) return { why: _t('A wall is up to {n} panels across, so a bar cannot be wider. Type a smaller number.', { n: most }) };
        return { size: n };
    }

    // What a bar of this many panels is called: single, double, triple,
    // quad, and from 5 up its panels, "5 wide".
    // CORNER is the corner piece (below), the owner's own name for it.
    function sizeWord(size) {
        return size === CORNER ? _tc('Corner', 'bar') : size === 1 ? _tc('Single', 'bar') : size === 2 ? _tc('Double', 'bar')
            : size === 3 ? _tc('Triple', 'bar') : size === 4 ? _tc('Quad', 'bar') : _tc('{n} wide', 'bar', { n: size });
    }

    // The same inside a sentence: "double", "6 wide", and with no "bar"
    // after it (sizeNoun): "double", "6 wide bar".
    function sizeLow(size) {
        return size === CORNER ? _tc('corner', 'bar') : size === 1 ? _tc('single', 'bar') : size === 2 ? _tc('double', 'bar')
            : size === 3 ? _tc('triple', 'bar') : size === 4 ? _tc('quad', 'bar') : _tc('{n} wide', 'bar', { n: size });
    }
    function sizeNoun(size) {
        return size === CORNER || size <= 4 ? sizeLow(size) : _t('{n} wide bar', { n: size });
    }

    // "A" or "An" before a size's word: a double, a 6 wide, an 8 wide, an
    // 11 wide, an 18 wide, an 80 wide.
    function sizeArticle(size) {
        return size > 4 && /^(8|11$|18$)/.test(String(size)) ? 'An' : 'A';
    }

    // The bar's name wherever it is listed: the pull list (whose rows keep
    // the English, app-pull-list.js pullType), the binder.
    function barName(size, kind) {
        const footer = kind === 'footer';
        if (size === CORNER) return footer ? _t('Footer Bar, Corner') : _t('Header Bar, Corner');
        switch (Number(size)) {
            case 1: return footer ? _t('Footer Bar, Single') : _t('Header Bar, Single');
            case 2: return footer ? _t('Footer Bar, Double') : _t('Header Bar, Double');
            case 3: return footer ? _t('Footer Bar, Triple') : _t('Header Bar, Triple');
            case 4: return footer ? _t('Footer Bar, Quad') : _t('Header Bar, Quad');
            default: return footer ? _t('Footer Bar, {n} wide', { n: size }) : _t('Header Bar, {n} wide', { n: size });
        }
    }

    // A corner piece's own word, by the panels it covers: "Corner (1 panel)"
    // for a corner down a panel's middle, "Corner (2 panel)" for one on a
    // seam. Two different parts (owner, 2026-11-10), each its own line
    // wherever bars are counted.
    function cornerWord(panels) {
        return _t('Corner ({n} panel)', { n: panels });
    }

    // "Header Bar, Corner (1 panel)", "Footer Bar, Corner (2 panel)".
    function cornerName(panels, kind) {
        return kind === 'footer' ? _t('Footer Bar, Corner ({n} panel)', { n: panels })
            : _t('Header Bar, Corner ({n} panel)', { n: panels });
    }

    // ---- corner pieces --------------------------------------------------------
    //
    // A ROW OF BARS SPLITS AT A CORNER (owner, 2026-11-09): the corner's
    // own piece covers the panels touching the corner, folded with them,
    // and regular bars fill each side. A corner down the middle of panel n
    // covers that one panel (its two halves either side of the fold), the
    // "Header Bar, Corner (1 panel)"; a corner on the seam between panels
    // n and n + 1 covers both of them, one either side, the "Header Bar,
    // Corner (2 panel)". Two different parts (owner, 2026-11-10).
    // The piece is not stored with the bars: it rides on the corner itself
    // (riggingCorners[i].bar, app-corners.js), so it moves and goes with
    // the corner, and the stored bars stay sizes as they always were.
    // Every corner is 90 degrees and takes its piece (owner, 2026-11-10).
    const CORNER = 'corner';

    // The panels (0-based, in the screen's own columns) a corner's piece
    // covers: { start, size }. `at` counts as the Curve's build-from point
    // does: 3 is the middle of panel 3, 3.5 the seam between 3 and 4.
    function cornerSlots(at) {
        return Number.isInteger(at) ? { start: at - 1, size: 1 } : { start: Math.round(at - 1.5), size: 2 };
    }

    // The pieces of `corners` (each { at, bar }) on a screen `cols` panels
    // wide, left to right, as { at, start, size, bar }: every corner that
    // lands on the screen, `bar` true where its piece is laid. Two corners
    // whose pieces would share a panel cannot both have one: the one on
    // the left keeps it (the Corners rows never let a second one that
    // close; this only reads an older list). `mirror` reads the panels
    // right to left (a screen turned half way round).
    function cornerPieces(corners, cols, mirror = false) {
        const out = [];
        const taken = new Set();
        const list = (Array.isArray(corners) ? corners : []).filter(c => c && Number.isFinite(c.at))
            .slice().sort((a, b) => a.at - b.at);
        for (const c of list) {
            const s = cornerSlots(c.at);
            if (s.start < 0 || s.start + s.size > cols) continue;
            let clash = false;
            for (let p = s.start; p < s.start + s.size; p++) if (taken.has(p)) clash = true;
            if (clash) continue;
            for (let p = s.start; p < s.start + s.size; p++) taken.add(p);
            const start = mirror ? cols - s.start - s.size : s.start;
            out.push({ at: c.at, start, size: s.size, bar: c.bar === true });
        }
        return out.sort((a, b) => a.start - b.start);
    }

    // Do two corner spots' pieces share a panel?
    function cornersClash(a, b) {
        const p = cornerSlots(a), q = cornerSlots(b);
        return p.start < q.start + q.size && q.start < p.start + p.size;
    }

    // The runs of a row `width` panels wide left free by `blocked`
    // ({ start, size } each): [[from, to)] left to right.
    function freeRuns(width, blocked) {
        const out = [];
        const hit = (p) => (blocked || []).some(b => p >= b.start && p < b.start + b.size);
        let from = null;
        for (let p = 0; p <= width; p++) {
            const free = p < width && !hit(p);
            if (free && from === null) from = p;
            if (!free && from !== null) { out.push([from, p]); from = null; }
        }
        return out;
    }

    // The same within a wall's edge (`segs`, each [from, to) a stretch of
    // the row that stands at one height, unbroken): a run never crosses
    // from one stretch to the next, nor onto the panels between them.
    // Without `segs` the whole row is one stretch, as it always was.
    function edgeRuns(width, blocked, segs) {
        if (!Array.isArray(segs)) return freeRuns(width, blocked);
        const out = [];
        for (const [a, b] of segs) {
            for (const [r0, r1] of freeRuns(b, blocked)) {
                const s0 = Math.max(r0, a);
                if (r1 > s0) out.push([s0, r1]);
            }
        }
        return out;
    }

    // ---- bends ---------------------------------------------------------------
    //
    // A BAR HOLDS ITS JOINTS STRAIGHT, so two bars meet at every seam that
    // bends (owner, 2026-12-22). `joints` are the bending seams of a row,
    // 0-based: joint j is the seam between panels j and j + 1 (0-based).

    // The stretches of a row cut at its bending seams, for edgeRuns: a run
    // never crosses one. The stretches as they are with no bend.
    function cutSegs(width, segs, joints) {
        const list = Array.isArray(segs) ? segs : [[0, width]];
        const at = (joints || []).map(j => j + 1).sort((a, b) => a - b);
        if (!at.length) return list;
        const out = [];
        for (const [a, b] of list) {
            let from = a;
            for (const p of at) if (p > from && p < b) { out.push([from, p]); from = p; }
            if (b > from) out.push([from, b]);
        }
        return out;
    }

    // Does a bar run across joint j?
    function crossesJoint(b, j) {
        return !!b && b.start <= j && j + 1 < b.start + b.size;
    }

    // The bar of `placed` running across joint j, or null.
    function barOverJoint(placed, j) {
        return (placed || []).find(b => crossesJoint(b, j)) || null;
    }

    // A row laid by hand with a bend put at joint j: the bar in the way is
    // replaced by bars of `sizes` on each side of the seam, every other bar
    // stays where it is. { placed, moved, short }: `placed` null when the
    // sizes cannot make a side, `short` that side's panels.
    function openJoint(placed, j, sizes) {
        const over = barOverJoint(placed, j);
        const list = (placed || []).map(b => ({ start: b.start, size: b.size }));
        if (!over) return { placed: list, moved: false, short: 0 };
        const left = j + 1 - over.start;
        const right = over.start + over.size - (j + 1);
        const out = list.filter(b => !(b.start === over.start && b.size === over.size));
        for (const [from, n] of [[over.start, left], [j + 1, right]]) {
            const bars = fitBars(n, sizes);
            if (!bars) return { placed: null, moved: false, short: n };
            let at = from;
            for (const size of bars) { out.push({ start: at, size }); at += size; }
        }
        return { placed: out.sort((a, b) => a.start - b.start), moved: true, short: 0 };
    }

    // The first free run of a row the sizes cannot cover, in panels, or 0
    // when every one can be (fitAround gives null for the first).
    function shortRun(width, sizes, pieces, segs = null) {
        for (const [a, b] of edgeRuns(width, pieces, segs)) if (!fitBars(b - a, sizes)) return b - a;
        return 0;
    }

    // Auto across a row with corner pieces: each free run between the
    // pieces (and the row's ends) fitted on its own, so no bar crosses a
    // corner. Placed bars left to right, or null when a run cannot be made
    // with these sizes. `segs`: the stretches of the wall's edge
    // (edgeRuns), each fitted on its own.
    function fitAround(width, sizes, pieces, segs = null) {
        const out = [];
        for (const [a, b] of edgeRuns(width, pieces, segs)) {
            const bars = fitBars(b - a, sizes);
            if (!bars) return null;
            let at = a;
            for (const size of bars) { out.push({ start: at, size }); at += size; }
        }
        return out;
    }

    // Custom by hand across a row with corners (`spots`, every corner's
    // panels, laid or not): a click or drag from panel `from` to `to` with
    // bars of `size`. A panel of a corner takes that corner's piece, never
    // a regular bar; the regular bars are laid on each side of it up to
    // the corner, whole bars only, from the side the drag started on. A
    // bar that would run onto a corner is pulled back to end at it, as one
    // at the wall's edge is. { adds, corners: [indexes into `spots` of the
    // corners whose pieces it lays] }. `segs`: the stretches of the wall's
    // edge (edgeRuns); nothing is laid off them.
    function layAround(from, to, size, width, spots, segs = null) {
        const list = spots || [];
        const spotOf = (p) => list.find(s => p >= s.start && p < s.start + s.size) || null;
        const a = Math.max(0, Math.min(width - 1, Math.round(from)));
        const b = Math.max(0, Math.min(width - 1, Math.round(to)));
        const lo = Math.min(a, b), hi = Math.max(a, b);
        const corners = [];
        list.forEach((s, i) => {
            if (s.start <= hi && s.start + s.size - 1 >= lo) corners.push(i);
        });
        const adds = [];
        for (const [r0, r1] of edgeRuns(width, list, segs)) {
            const s0 = Math.max(r0, lo), s1 = Math.min(r1 - 1, hi);
            if (s0 > s1) continue;
            const room = r1 - r0;
            if (!Number.isInteger(size) || size <= 0 || size > room) continue;
            if (s0 === s1 && lo === hi) {
                // a click: one bar, kept inside its run
                const start = Math.max(r0, Math.min(s0, r1 - size));
                adds.push({ start, size });
                continue;
            }
            // a drag over this run: whole bars from the end it came in at
            const fwd = b >= a;
            const span = s1 - s0 + 1;
            let n = Math.floor(span / size);
            if (n < 1) {
                // shorter than a bar: one, kept inside the run
                const start = fwd ? Math.max(r0, Math.min(s0, r1 - size)) : Math.max(r0, Math.min(s1 + 1 - size, r1 - size));
                adds.push({ start, size });
                continue;
            }
            for (let k = 0; k < n; k++) {
                adds.push(fwd ? { start: s0 + k * size, size } : { start: s1 + 1 - (k + 1) * size, size });
            }
        }
        // a click on a corner's own panel lays its piece and nothing else
        if (lo === hi && spotOf(lo)) return { adds: [], corners };
        return { adds: adds.sort((x, y) => x.start - y.start), corners };
    }

    // ---- placed bars --------------------------------------------------------
    //
    // A row of bars is stored as its sizes (riggingBars) and, only when the
    // bars do not run end to end from the wall's left edge, the panel each
    // one starts at (riggingBarStarts, the same length). A show saved before
    // Custom has no starts, so it reads exactly as it did. In here a row is
    // a list of { start, size }, start in panels from the row's left edge,
    // sorted left to right.

    // The stored arrays as placed bars. Starts that do not match the sizes
    // (missing, the wrong length, not whole panels) are ignored: the bars
    // then run end to end from panel 0, as every row did before.
    function placedOf(bars, starts) {
        const sizes = Array.isArray(bars) ? bars : [];
        const ok = Array.isArray(starts) && starts.length === sizes.length
            && starts.every(s => Number.isInteger(s) && s >= 0);
        let at = 0;
        const out = [];
        sizes.forEach((raw, i) => {
            const size = Number(raw);
            const start = ok ? starts[i] : at;
            at = start + (Number.isFinite(size) ? size : 0);
            if (Number.isInteger(size) && size > 0) out.push({ start, size });
        });
        return out.sort((a, b) => a.start - b.start);
    }

    // Placed bars as the two stored arrays: { bars, starts }, starts null
    // when the bars run end to end from panel 0 (the shape every older show
    // has, so it saves the way it always did).
    function storeOf(placed) {
        const list = (placed || []).filter(b => b && Number.isInteger(b.size) && b.size > 0)
            .map(b => ({ start: Math.round(b.start), size: b.size }))
            .sort((a, b) => a.start - b.start);
        let at = 0;
        let flush = true;
        for (const b of list) {
            if (b.start !== at) flush = false;
            at = b.start + b.size;
        }
        return { bars: list.map(b => b.size), starts: flush ? null : list.map(b => b.start) };
    }

    // `adds` laid into the row: every bar they overlap goes, the rest stay.
    function placeBars(placed, adds) {
        const fresh = (adds || []).filter(b => Number.isInteger(b.size) && b.size > 0);
        const hits = (b) => fresh.some(n => n.start < b.start + b.size && b.start < n.start + n.size);
        return [...(placed || []).filter(b => !hits(b)), ...fresh.map(b => ({ start: b.start, size: b.size }))]
            .sort((a, b) => a.start - b.start);
    }

    // A click on panel `panel`: one bar of `size` starting there, moved in
    // just far enough to stay on a row `width` panels wide. None when the
    // bar is wider than the row.
    function barsForClick(panel, size, width) {
        if (!Number.isInteger(size) || size <= 0 || !(width >= size)) return [];
        const start = Math.max(0, Math.min(Math.round(panel), width - size));
        return [{ start, size }];
    }

    // A drag from panel `from` to panel `to`: as many whole bars of `size`
    // as the dragged span holds, laid from the panel the drag started on
    // toward the mouse. A leftover shorter than a bar stays empty. A drag
    // shorter than one bar is a click.
    function barsForDrag(from, to, size, width) {
        if (!Number.isInteger(size) || size <= 0 || !(width >= size)) return [];
        const a = Math.max(0, Math.min(width - 1, Math.round(from)));
        const b = Math.max(0, Math.min(width - 1, Math.round(to)));
        const n = Math.floor((Math.abs(b - a) + 1) / size);
        if (n < 1) return barsForClick(a, size, width);
        const out = [];
        for (let k = 0; k < n; k++) {
            out.push(b >= a ? { start: a + k * size, size } : { start: a + 1 - (k + 1) * size, size });
        }
        return out.sort((x, y) => x.start - y.start);
    }

    // The index of the bar covering panel `panel`, or -1.
    function barAtPanel(placed, panel) {
        return (placed || []).findIndex(b => panel >= b.start && panel < b.start + b.size);
    }

    // The edge between bar i and bar i + 1 dragged by `deltaPanels`: the
    // same trade as resizeBoundary, for two bars that touch. Bars with a
    // gap between them have no shared edge and stay as they are.
    function resizeEdgeAt(placed, i, deltaPanels, sizes = BASE_SIZES) {
        const list = placed || [];
        if (!Number.isInteger(i) || i < 0 || i >= list.length - 1) return list;
        const a = list[i], b = list[i + 1];
        if (a.start + a.size !== b.start) return list;
        const pair = resizeBoundary([a.size, b.size], 0, deltaPanels, sizes);
        if (pair[0] === a.size) return list;
        const out = list.map(x => ({ start: x.start, size: x.size }));
        out[i].size = pair[0];
        out[i + 1] = { start: a.start + pair[0], size: pair[1] };
        return out;
    }

    // Bar i dragged by its middle: it swaps places with its neighbors the
    // way moveBarWithSlot does, among the bars that touch it end to end, so
    // a gap in a custom row stays where it is. { placed, index } with where
    // the bar landed.
    //
    // `room` ({ width, spots, segs }, a custom row's) lets a bar that swaps
    // with nothing SLIDE into the empty panels on the side it is dragged
    // to, whole panels at a time (the changelog's gaps "say over a truss
    // leg": a bar laid by hand on its own moves like any other). It stops
    // at the next bar, a corner's piece, the end of the wall's edge
    // (edgeRuns) and the wall's end, and never covers another bar.
    function moveInBlock(placed, i, deltaPanels, room = null) {
        const list = (placed || []).map(x => ({ start: x.start, size: x.size }));
        if (!Number.isInteger(i) || i < 0 || i >= list.length) return { placed: list, index: i };
        let lo = i, hi = i;
        while (lo > 0 && list[lo - 1].start + list[lo - 1].size === list[lo].start) lo--;
        while (hi < list.length - 1 && list[hi].start + list[hi].size === list[hi + 1].start) hi++;
        const block = list.slice(lo, hi + 1).map(b => b.size);
        const moved = moveBarWithSlot(block, i - lo, deltaPanels);
        if (room && moved.slot === i - lo) return slideBar(list, i, deltaPanels, room);
        let at = list[lo].start;
        moved.bars.forEach((size, k) => { list[lo + k] = { start: at, size }; at += size; });
        return { placed: list, index: lo + moved.slot };
    }

    // Bar i of `list` (left to right) slid `deltaPanels` (rounded to whole
    // panels) into the free panels beside it: { placed, index }.
    function slideBar(list, i, deltaPanels, room) {
        const bar = list[i];
        const step = Math.round(Number(deltaPanels) || 0);
        if (!step) return { placed: list, index: i };
        const width = Math.max(0, Number(room.width) || 0);
        const run = edgeRuns(width, room.spots || [], room.segs || null)
            .find(([a, b]) => bar.start >= a && bar.start + bar.size <= b);
        if (!run) return { placed: list, index: i };
        let min = run[0], max = run[1] - bar.size;
        list.forEach((b, k) => {
            if (k === i) return;
            if (b.start + b.size <= bar.start) min = Math.max(min, b.start + b.size);
            else if (b.start >= bar.start + bar.size) max = Math.min(max, b.start - bar.size);
        });
        const start = Math.max(min, Math.min(max, bar.start + step));
        if (start === bar.start) return { placed: list, index: i };
        const out = list.map((b, k) => (k === i ? { start, size: b.size } : b));
        return { placed: out, index: i };
    }

    // ---- rows across grouped screens -----------------------------------------
    //
    // Members of a group that stand edge to edge in a row, the same panel
    // width, their bar edges lined up (the top edges for a header, the
    // bottom edges for a footer), carry ONE row of bars: a bar may straddle
    // the seam. `rects` are [{ id, x, y, w, h, panels }] in one frame (Show
    // Look workspace pixels). Returns the runs, each left to right:
    // [{ ids, offsets, panels, width }].
    function runsOf(rects, side, tol = 1) {
        const list = (rects || []).filter(r => r && r.panels > 0 && r.w > 0)
            .slice().sort((a, b) => a.x - b.x || a.y - b.y);
        const edgeY = (r) => (side === 'footer' ? r.y + r.h : r.y);
        const runs = [];
        for (const r of list) {
            const unit = r.w / r.panels;
            const run = runs.find(u => {
                const last = u.rects[u.rects.length - 1];
                return Math.abs(last.x + last.w - r.x) <= tol
                    && Math.abs(edgeY(last) - edgeY(r)) <= tol
                    && Math.abs(last.w / last.panels - unit) <= tol;
            });
            if (run) run.rects.push(r); else runs.push({ rects: [r] });
        }
        return runs.map(u => {
            let at = 0;
            const offsets = u.rects.map(r => { const o = at; at += r.panels; return o; });
            return { ids: u.rects.map(r => r.id), offsets, panels: u.rects.map(r => r.panels), width: at };
        });
    }

    // A GROUP IS ONE WALL (owner, 2026-12-01): its footer runs along the
    // wall's outer bottom edge only, its header along its outer top edge.
    // Column by column, the bar sits under the lowest cabinet shown in that
    // column (over the highest, for a header), whichever member owns it; a
    // member whose edge is inside the wall takes no bar there. A blank
    // cabinet is not the edge. Where no other member stands over a column
    // the member's own edge is the edge, as it always was, blank or not.
    //
    // `rects` are [{ id, x, y, w, h, panels, cols }] in one frame (Show
    // Look workspace pixels); `cols`, one per column left to right, are
    // { x0, x1, top, bottom }: the column's span and the top and bottom of
    // its shown cabinets (null when every one is blank). Without `cols` the
    // columns are even and fully shown.
    //
    // Columns on the edge stand in stretches (`segs`): side by side, the
    // same panel width, at one height. A stretch is one row of bars that may
    // cross a seam; a step or a gap breaks it. Members that share a stretch,
    // or stand over one another, are one row. Returns the rows:
    // [{ ids, offsets, panels, inside, insideOffsets, insidePanels, edge,
    //    segs, width, overlap }]
    //   ids/offsets/panels  the members with columns on the edge, each with
    //                       the row panel its column 0 stands at
    //   inside*             members with no column on the edge (no bars)
    //   edge                per row panel, the index (into ids) of the
    //                       member whose column is the edge there, or -1
    //   segs                the stretches, [from, to) in row panels
    //   overlap             members stand over one another
    function wallRows(rects, side, tol = 1) {
        const foot = side === 'footer';
        const list = (rects || []).filter(r => r && r.panels > 0 && r.w > 0);
        const unitOf = (r) => r.w / r.panels;
        const colsOf = (r) => (Array.isArray(r.cols) && r.cols.length === r.panels ? r.cols
            : Array.from({ length: r.panels }, (_, c) => ({
                x0: r.x + c * unitOf(r), x1: r.x + (c + 1) * unitOf(r), top: r.y, bottom: r.y + r.h })));
        const cols = list.map((r, i) => colsOf(r).map((c, k) => ({
            i, c: k, x0: Number(c.x0), x1: Number(c.x1), frame: foot ? r.y + r.h : r.y,
            shown: c.top == null || c.bottom == null ? null : Number(foot ? c.bottom : c.top),
            edge: null,
        })));
        const over = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > tol;
        const further = (a, b) => (foot ? a > b + tol : a < b - tol);
        // members whose frames stand over one another
        const near = list.map((r, i) => list.map((q, j) => j !== i
            && Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x) > tol
            && Math.min(r.y + r.h, q.y + q.h) - Math.max(r.y, q.y) > -tol).map((b, j) => (b ? j : -1)).filter(j => j >= 0));
        for (const own of cols) {
            for (const col of own) {
                const others = near[col.i].flatMap(j => cols[j]).filter(o => o.shown != null && over(o, col));
                if (!others.length) { col.edge = col.frame; continue; }
                if (col.shown == null) continue;
                const beaten = others.some(o => further(o.shown, col.shown)
                    || (Math.abs(o.shown - col.shown) <= tol && o.i < col.i));
                if (!beaten) col.edge = col.shown;
            }
        }
        // the stretches, left to right
        const edgeCols = cols.flat().filter(c => c.edge != null).sort((a, b) => a.x0 - b.x0 || a.i - b.i);
        const segs = [];
        for (const c of edgeCols) {
            const s = segs[segs.length - 1];
            const last = s && s[s.length - 1];
            if (last && Math.abs(last.x1 - c.x0) <= tol && Math.abs(last.edge - c.edge) <= tol
                && Math.abs(unitOf(list[last.i]) - unitOf(list[c.i])) <= tol) s.push(c);
            else segs.push([c]);
        }
        // members in one stretch, or standing over one another, are one row
        const root = list.map((_, i) => i);
        const find = (i) => (root[i] === i ? i : (root[i] = find(root[i])));
        const join = (a, b) => { root[find(a)] = find(b); };
        // how column c' of member j stands against column c of member i:
        // j's column 0 is `d` panels on from i's column 0
        const links = list.map(() => []);
        const link = (a, b, d) => { links[a.i].push([b.i, a.c - b.c + d]); links[b.i].push([a.i, b.c - a.c - d]); };
        for (const s of segs) {
            for (let k = 1; k < s.length; k++) { join(s[k - 1].i, s[k].i); link(s[k - 1], s[k], 1); }
        }
        for (const own of cols) {
            for (const col of own) {
                if (col.edge != null) continue;
                for (const o of edgeCols) {
                    if (o.i === col.i || !over(o, col)) continue;
                    join(col.i, o.i);
                    link(o, col, 0);
                }
            }
        }
        const rows = [];
        const byRoot = new Map();
        list.forEach((r, i) => {
            const k = find(i);
            if (!byRoot.has(k)) byRoot.set(k, []);
            byRoot.get(k).push(i);
        });
        for (const members of byRoot.values()) {
            // every member's column 0 on one grid, from the left-most
            const start = members.slice().sort((a, b) => list[a].x - list[b].x)[0];
            const off = new Map([[start, 0]]);
            const queue = [start];
            while (queue.length) {
                const a = queue.shift();
                for (const [b, d] of links[a]) {
                    if (off.has(b)) continue;
                    off.set(b, off.get(a) + d);
                    queue.push(b);
                }
            }
            members.forEach(i => { if (!off.has(i)) off.set(i, Math.round((list[i].x - list[start].x) / unitOf(list[start]))); });
            const lo = Math.min(...members.map(i => off.get(i)));
            members.forEach(i => off.set(i, off.get(i) - lo));
            const width = Math.max(...members.map(i => off.get(i) + list[i].panels));
            const onEdge = members.filter(i => cols[i].some(c => c.edge != null))
                .sort((a, b) => off.get(a) - off.get(b) || list[a].x - list[b].x);
            const inside = members.filter(i => !onEdge.includes(i))
                .sort((a, b) => off.get(a) - off.get(b) || list[a].x - list[b].x);
            const edge = new Array(width).fill(-1);
            onEdge.forEach((i, k) => cols[i].forEach(c => {
                const p = off.get(i) + c.c;
                if (c.edge != null && p >= 0 && p < width && edge[p] < 0) edge[p] = k;
            }));
            const rowSegs = segs.filter(s => members.includes(s[0].i))
                .map(s => [off.get(s[0].i) + s[0].c, off.get(s[s.length - 1].i) + s[s.length - 1].c + 1])
                .sort((a, b) => a[0] - b[0]);
            rows.push({
                ids: onEdge.map(i => list[i].id), offsets: onEdge.map(i => off.get(i)), panels: onEdge.map(i => list[i].panels),
                inside: inside.map(i => list[i].id), insideOffsets: inside.map(i => off.get(i)), insidePanels: inside.map(i => list[i].panels),
                edge, segs: rowSegs, width, overlap: members.some(i => near[i].some(j => members.includes(j))),
            });
        }
        return rows;
    }

    // The stretches of a row's edge cut where the member owning it changes:
    // [[from, panels]], what an Auto row covers member by member.
    function edgeSpans(row) {
        const out = [];
        for (const [a, b] of row.segs || []) {
            let from = a;
            for (let p = a + 1; p <= b; p++) {
                if (p === b || row.edge[p] !== row.edge[from]) { out.push([from, p - from]); from = p; }
            }
        }
        return out;
    }

    // Which member of a run a bar starting at `start` belongs to (it is
    // stored, and counted, on the member it starts on): the member's index.
    // On a wall's edge (wallRows) the member whose column is the edge there.
    function ownerIndex(run, start) {
        if (Array.isArray(run.edge) && run.edge[start] >= 0) return run.edge[start];
        let k = 0;
        for (let i = 0; i < run.offsets.length; i++) if (start >= run.offsets[i]) k = i;
        return k;
    }

    // A run's placed bars handed back to its members, each in the member's
    // own panels: [placed per member, in run order].
    function distribute(run, placed) {
        const out = run.ids.map(() => []);
        for (const b of placed || []) {
            const k = ownerIndex(run, b.start);
            out[k].push({ start: b.start - run.offsets[k], size: b.size });
        }
        return out;
    }

    // The bars of a row over one of its screens (`offset`, `panels` wide),
    // each cut at that screen's edges, in its own panels: what a copy of
    // the screen alone keeps of a row that crosses a group's seam.
    function clipTo(placed, offset, panels) {
        const lo = Number(offset) || 0;
        const hi = lo + (Number(panels) || 0);
        return (placed || [])
            .filter(b => b && b.size > 0 && b.start < hi && b.start + b.size > lo)
            .map(b => {
                const s = Math.max(b.start, lo);
                return { start: s - lo, size: Math.min(b.start + b.size, hi) - s };
            })
            .sort((a, b) => a.start - b.start);
    }

    // What is wrong with a row, or null when nothing is. `spans` are the
    // members' [offset, panels]; `custom` a row laid by hand.
    //   Auto row    every member with a bar over it is covered edge to edge,
    //               nothing overlaps or runs past the row's end (one screen
    //               alone: the bars add up to the wall, the old rule).
    //   Custom row  gaps are fine; only a bar past the row's end, or two
    //               bars on one panel, is wrong.
    // { have, wall, past, overlap, gap }: `have` the bars' panels, `wall`
    // the panels of the members they claim, `past` panels past the end.
    // `pieces` are the row's laid corner pieces ({ start, size }): they
    // cover their panels like any bar, and a regular bar on a corner's
    // panels (`corner`) is wrong in any row, the bar must split there.
    // `wallEdge` (wallRows: { segs, edge, overlap }): a bar off the wall's edge
    // (`inside`) is wrong in any row: on panels where no member's edge is,
    // across a step or a gap, or, where members stand over one another,
    // stored on a member whose edge is not the wall's there (each placed
    // bar's `k`, its member's index in the row, -1 for one inside).
    // `bends`, the row's bending joints: a bar across one (`bend`, there only
    // when one does) is wrong in any row.
    function rowProblem(placed, width, spans, custom, pieces = [], wallEdge = null, bends = []) {
        const own = (placed || []).slice().sort((a, b) => a.start - b.start);
        const laid = (pieces || []).filter(p => p && p.size > 0);
        const list = [...own, ...laid].sort((a, b) => a.start - b.start);
        if (!list.length) return null;
        const end = Math.max(...list.map(b => b.start + b.size));
        const past = Math.max(0, end - width);
        let overlap = false;
        for (let i = 1; i < own.length; i++) {
            if (own[i].start < own[i - 1].start + own[i - 1].size) overlap = true;
        }
        const corner = own.some(b => laid.some(p => b.start < p.start + p.size && p.start < b.start + b.size));
        const have = list.reduce((s, b) => s + b.size, 0);
        const covers = (p) => list.some(b => p >= b.start && p < b.start + b.size);
        const claimed = (spans && spans.length ? spans : [[0, width]])
            .filter(([o, n]) => list.some(b => b.start < o + n && o < b.start + b.size));
        const wall = claimed.reduce((s, [, n]) => s + n, 0);
        let gap = false;
        if (!custom) {
            for (const [o, n] of claimed) {
                for (let p = o; p < o + n; p++) if (!covers(p)) { gap = true; break; }
            }
        }
        let inside = false;
        if (wallEdge && Array.isArray(wallEdge.segs)) {
            const segAt = (p) => wallEdge.segs.findIndex(([a, b]) => p >= a && p < b);
            for (const b of own) {
                if (b.start < 0 || b.start >= width) continue;
                const s = segAt(b.start);
                if (s < 0) { inside = true; break; }
                for (let p = b.start + 1; p < Math.min(width, b.start + b.size); p++) {
                    if (segAt(p) !== s) { inside = true; break; }
                }
                if (inside) break;
                if (b.k === -1 || (wallEdge.overlap && Number.isInteger(b.k) && Array.isArray(wallEdge.edge)
                        && wallEdge.edge[b.start] !== b.k)) { inside = true; break; }
            }
        }
        const bend = (bends || []).some(j => barOverJoint(own, j));
        if (!past && !overlap && !gap && !corner && !inside && !bend) return null;
        return { have, wall, past, overlap, gap, corner, inside, custom: !!custom, ...(bend ? { bend } : {}) };
    }

    return { cleanSizes, arrangeSymmetric, isSymmetric, fitBars, moveBar, moveBarWithSlot, resizeBoundary, tally, sizeWord, sizeLow, sizeNoun, sizeArticle, sizeList, readSize, barName,
             cornerWord, cornerName, wallPanels, barPanels, barsFit,
             CORNER, cornerSlots, cornerPieces, cornersClash, freeRuns, edgeRuns, fitAround, layAround,
             cutSegs, barOverJoint, openJoint, shortRun,
             placedOf, storeOf, placeBars, barsForClick, barsForDrag, barAtPanel, resizeEdgeAt, moveInBlock,
             runsOf, wallRows, edgeSpans, ownerIndex, distribute, clipTo, rowProblem };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = RiggingMath;
