// app-binder-combine: COMBINED PAGES (owner, 2026-12-25: a show of six
// small towers takes twelve landscape sheets, a power and a data sheet a
// tower, each a tiny drawing on a big page - several sheets on ONE page).
//
// In View > Show Paperwork the pages picked are put on one page with
// Combine (binderCombinePages) and back on pages of their own with Split
// (splitBinderPages). The show keeps them next to its page order,
// project.binder.pages.combined: [{ id, units: [unit, ...], shrink }] - the
// units of the sheets on the page (app-binder.js _bUnitOf) in the order
// they are laid, and whether they were shrunk to fit. The combined page is
// a unit of its own, "combined:<id>": it moves, comes out and numbers as
// one page, and the CONTENTS lists it once.
//
// WHAT COMBINES: a screen's DRAWINGS - its Power and Data sheets, its Power
// Wiring and Data Wiring sheets and its Header/Footer sheet (COMBINE_KINDS),
// a mix of them too. The overview, the CONTENTS and the FACTS, the pull
// sheets, the hardware sheets, the Fiber pages, the Cat snake page and the
// Network page are tables that already lay out their own pages: Combine
// leaves them out and says why, and so a sheet that runs on to a "(cont.)"
// page. Full and Simple alike (owner, 2026-12-26: "simple needs to support
// combine since it is most useful with it"): a Simple drawing is laid out
// in its cell by its own code too (app-binder.js _bSimplePrint), never
// turned to portrait there, its lines (notes, fiber, bar totals) with it.
// A sheet's unit is the same in Full and in Simple, so a show's combined
// pages carry over a switch: the sheets the other mode prints combine
// there, one it does not print drops out (and a page left with one sheet
// prints as a normal page), and nothing saved changes.
//
// HOW IT LAYS OUT: the drawing area in an even grid of cells under one view
// band, the cells as large as the page allows with an even gap between
// them, and each sheet drawn in its cell by its own code, the cell as its
// drawing area - its map or wiring, its tables, its legend and notes and
// its view bubble heading it, laid out the way it is on any sheet of that
// size (leftover room goes to the drawing). The grid is the one where every
// sheet fits and the smallest drawing is largest: tall narrow screens come
// out side by side, wide short ones stacked. Screens of the same size (the
// same panel grid and panel size) draw at the same size: each takes the
// smallest wall of its size on the page.
//
// FITS AT ITS NORMAL SIZE: in its cell nothing runs on to a "(cont.)"
// page, the tables sit beside or under the map at their own type size or
// larger (never the "tons of info" layout), and a wiring drawing's type is
// no smaller than a Full sheet prints it on Letter (or than on its own
// page). A SIMPLE drawing has no tables: it fits where its drawing and its
// lines are laid out whole in the cell (nothing left out or cut off), its
// lines at the set's own type size, and its wall at a zoom of at least 1
// (the map's labels then print at least at the binder's smallest type, 14
// units) or, for a wall already drawn smaller on a page of its own, no
// smaller than there (SIMPLE_LEAST_ZOOM). Where no grid holds every sheet so, the pages are not combined:
// Combine says so and offers to shrink them to fit (each cell laid out
// that much larger and drawn smaller), never shrinking on its own. A page
// saved shrunk stays shrunk; one saved at its normal size that no longer
// fits prints its sheets apart and the export says so.
//
// The set is planned twice where it has a combined page: the first pass
// builds every sheet on its own and weighs each combined page's grids by
// laying its sheets out in the cells (_bCombineTrial, undone after), the
// second builds the set with the pages laid (book.memo 'combine').
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

export const COMBINE_KINDS = ['power', 'data', 'wiring', 'rigging'];
const KINDS = new Set(COMBINE_KINDS);
// the gap between two drawings on the page, in page units (0.3 in)
const GAP = 60;
// a wiring drawing's least type scale at its normal size: a Full wiring
// sheet's on Letter, its drawing area 1600 units across (app-binder-wiring.js K)
const WIRING_LEAST_K = 1.6;
// a Simple drawing's least wall zoom at its normal size: the map's labels
// (14 units on the wall at zoom 1) no smaller than the binder's smallest type
const SIMPLE_LEAST_ZOOM = 1;
// the scales Shrink to fit tries, largest first
const SHRINK = [0.9, 0.8, 0.7, 0.6, 0.5, 0.42, 0.35, 0.3, 0.25, 0.2];
// two grids whose smallest drawings are this close are as good as each other
const SAME = 0.02;
// a sheet's kind as a combined page's title names it (_t where it prints:
// the binder has a language of its own)
const KIND_WORDS = {
    power: _tk('Power'), data: _tk('Data'), rigging: _tk('Header/Footer'),
    'power-wiring': _tk('Power Wiring'), 'data-wiring': _tk('Data Wiring'),
};

class _BinderCombine {

    // ---- the build ----------------------------------------------------------

    // The book's combined pages (_binderBook): null where the show has none
    // (Full or Simple alike). Where the memo already holds how each is laid
    // (a later pass, a painting), { apply, decisions, byUnit: unit ->
    // { d, i }, open }; else { probe, combos, byUnit: unit -> combo, found:
    // unit -> the sheet as built on its own, with the call that builds it }.
    _bCombineStart(book) {
        const saved = this.getBinderPageEdits();
        const combos = saved.combined || [];
        if (!combos.length) return null;
        const known = book.run && book.run.memo ? book.run.memo.get('combine') : null;
        const byUnit = new Map();
        if (known) {
            for (const d of known.values()) {
                if (d.combine) d.members.forEach((m, i) => byUnit.set(m.unit, { d, i }));
            }
            return { apply: true, decisions: known, byUnit, open: new Map(), closed: new Set() };
        }
        for (const c of combos) for (const u of c.units) byUnit.set(u, c);
        return { apply: false, combos, byUnit, found: new Map() };
    }

    // The unit a screen sheet will have, before it is built: as _bPage
    // keys it (_bScreenPage, _bWiringPage, _bRiggingPage name their sheets so).
    _bUnitFor(kind, target, sides) {
        const s = this._bSubject(target);
        return this._bUnitOf({ kind, sides, layerId: s.id,
                               ...(s.groupId != null ? { groupId: s.groupId, layerIds: s.layers.map(l => l.id) } : {}) });
    }

    // Screens of one size draw at one size: the panel grid and the panel
    // size of every screen the sheet draws, and whether it is a map or a
    // wiring drawing (their walls are sized apart).
    _bCombineSizeKey(kind, target) {
        const s = this._bSubject(target);
        const dims = s.layers.map(l => [l.columns, l.rows, l.cabinet_width, l.cabinet_height].join('x')).join('+');
        return `${kind === 'wiring' ? 'wiring' : 'map'}|${dims}`;
    }

    // ONE SCREEN SHEET (_binderBook's emit and rig): `build` makes it.
    // On a page of its own as always, or, where it is on a combined page
    // being laid, drawn in its cell there.
    _bSheet(book, kind, target, sides, build) {
        const C = book.combine;
        if (!C) return build();
        const unit = this._bUnitFor(kind, target, sides);
        if (C.apply) {
            const hit = C.byUnit.get(unit);
            return hit ? this._bCombineMember(book, hit.d, hit.i, build) : build();
        }
        if (!book.dry || !C.byUnit.has(unit)) return build();
        const from = book.pages.length;
        const out = build();
        const pages = book.pages.slice(from).filter(p => p.unitBase === unit);
        if (pages.length) {
            C.found.set(unit, { unit, build, kind, sides: sides || null, cls: this._bCombineSizeKey(kind, target), pages });
        }
        return out;
    }

    // The set built: a combined page still open closed; on a first dry
    // pass, each combined page worked out and kept for the passes after
    // (book.combineAgain: build the set again with them).
    _bCombineFinish(book) {
        const C = book.combine;
        if (!C) return;
        if (C.apply) {
            for (const entry of [...C.open.values()]) this._bCombineClose(book, entry);
            return;
        }
        if (!book.dry || !book.run || !book.run.memo) return;
        const decisions = new Map();
        for (const c of C.combos) decisions.set(c.id, this._bCombineDecide(book, c));
        book.run.memo.set('combine', decisions);
        book.combineAgain = [...decisions.values()].some(d => d.combine);
        const log = [...decisions.values()].map(d => ({ id: d.id, sheets: d.members.length, combine: d.combine,
            ...(d.combine ? { cols: d.cols, rows: d.rows, k: d.k } : { why: d.why }) }));
        sendClientLog('binder_combine_planned', { pages: log }, { level: 'debug', area: 'binder' });
    }

    // The combined page's frame: the sheet's own, under the one view band
    // every drawing on it shares.
    _bCombineFrame(book, geo) {
        return this._bViewBandGeo(geo, this._bBandSide(book));
    }

    // The grids for `n` drawings: every column count with the fewest rows
    // that hold them, and only where no fewer columns hold them in as
    // many rows (a column more would only make every cell narrower).
    _bCombineShapes(n) {
        const out = [];
        for (let cols = 1; cols <= n; cols++) {
            const rows = Math.ceil(n / cols);
            if (Math.ceil(n / rows) !== cols) continue;
            out.push({ cols, rows });
        }
        return out;
    }

    // The cells of a grid in the drawing area `da`, in reading order: as
    // large as the area allows with GAP between them, a short last row
    // centered.
    _bCombineCells(da, shape, n) {
        const w = (da.w - (shape.cols - 1) * GAP) / shape.cols;
        const h = (da.h - (shape.rows - 1) * GAP) / shape.rows;
        const cells = [];
        for (let i = 0; i < n; i++) {
            const row = Math.floor(i / shape.cols), col = i % shape.cols;
            const inRow = Math.min(shape.cols, n - row * shape.cols);
            const shift = (shape.cols - inRow) * (w + GAP) / 2;
            cells.push({ x: da.x + shift + col * (w + GAP), y: da.y + row * (h + GAP), w, h });
        }
        return cells;
    }

    // A cell as a sheet's frame: its drawing area the cell, laid out `1/k`
    // as large where the page is shrunk to fit (drawn at k: _bCombinePage).
    // The frame's view band stays on it, so the sheet draws none of its own.
    _bCombineCellGeo(frame, cell, k) {
        return { ...frame, da: { x: cell.x, y: cell.y, w: cell.w / k, h: cell.h / k }, cell: { ...cell, k } };
    }

    // One sheet laid out in a cell to see how it comes out - and undone:
    // the set's pages, numbers and views as they were. { fits, size: the
    // wall's zoom or the wiring's type scale }.
    _bCombineTrial(book, frame, member, cell, k, cache) {
        const key = `${member.unit}|${Math.round(cell.x)},${Math.round(cell.y)},${Math.round(cell.w)}x${Math.round(cell.h)}|${k}`;
        if (cache.has(key)) return cache.get(key);
        const keep = { n: book.pages.length, series: { ...book.series }, seriesOf: { ...book.seriesOf }, views: book.views,
                       unitSeen: { ...book.unitSeen }, geo: book.geo, page: book.page, ctx: book.ctx, fill: book.fill };
        let made = null;
        book.geo = this._bCombineCellGeo(frame, cell, k);
        try {
            member.build();
            this._bClosePage(book);
            made = book.pages.slice(keep.n);
        } catch (err) {
            sendClientLog('binder_combine_trial_failed', { unit: member.unit, error: String(err && err.message || err) },
                          { level: 'warn', area: 'binder' });
        } finally {
            book.pages.length = keep.n;
            Object.assign(book, { series: keep.series, seriesOf: keep.seriesOf, views: keep.views, unitSeen: keep.unitSeen,
                                  geo: keep.geo, page: keep.page, ctx: keep.ctx, fill: keep.fill });
        }
        const p = made && made.length === 1 ? made[0] : null;
        let out = { fits: false, size: 0 };
        if (p && p.kind === 'wiring') {
            const K = p.scale || 0;
            out = { fits: K >= Math.min(WIRING_LEAST_K, member.ownK || WIRING_LEAST_K) - 1e-6, size: K };
        } else if (p && p.layout === 'simple') {
            const least = Math.min(SIMPLE_LEAST_ZOOM, member.ownZoom > 0 ? member.ownZoom : SIMPLE_LEAST_ZOOM);
            out = { fits: p.zoom > 0 && p.zoom >= least * 0.999, size: p.zoom || 0 };
        } else if (p) {
            out = { fits: !p.crowded && p.zoom > 0, size: p.zoom || 0 };
        }
        cache.set(key, out);
        return out;
    }

    // HOW A COMBINED PAGE LAYS OUT: its sheets as built on their own, the
    // grid and the scale. { id, combine, why ('few': fewer than two sheets
    // left; 'tooBig': no grid holds them at their normal size, or shrunk),
    // k, cols, rows, cells, members, title, sheetTitle }.
    _bCombineDecide(book, c) {
        const members = c.units.map(u => book.combine.found.get(u)).filter(Boolean).map(f => {
            const p = f.pages[0];
            const wiring = p.kind === 'wiring';
            return { ...f, title: p.title, sheetTitle: p.sheetTitle, subject: p.subject || null,
                     layerId: p.layerId != null ? p.layerId : null,
                     word: wiring ? (p.sides && p.sides.data && !p.sides.power ? 'data-wiring' : 'power-wiring') : p.kind,
                     ownK: wiring ? p.scale || 0 : 0, ownZoom: p.zoom || 0 };
        });
        const base = { id: c.id, shrink: !!c.shrink, members: members.map(m => ({ unit: m.unit })) };
        if (members.length < 2) return { ...base, combine: false, why: 'few' };
        const frame = this._bCombineFrame(book, book.geo);
        const cache = new Map();
        const shapes = this._bCombineShapes(members.length);
        // every sheet of the page in its cell of `shape` at `k`, or null
        const lay = (shape, k) => {
            const cells = this._bCombineCells(frame.da, shape, members.length);
            const out = [];
            for (let i = 0; i < members.length; i++) {
                const t = this._bCombineTrial(book, frame, members[i], cells[i], k, cache);
                if (!t.fits) return null;
                out.push(t);
            }
            return { shape, k, cells, trials: out };
        };
        let fits = shapes.map(s => lay(s, 1)).filter(Boolean);
        if (!fits.length && c.shrink) {
            // the largest scale each grid holds them at (fewer sheets fit
            // the smaller the scale is: halved in on the list)
            for (const s of shapes) {
                if (!lay(s, SHRINK[SHRINK.length - 1])) continue;
                let lo = SHRINK.length - 1, hi = 0;
                while (hi < lo) {
                    const mid = Math.floor((hi + lo) / 2);
                    if (lay(s, SHRINK[mid])) lo = mid; else hi = mid + 1;
                }
                fits.push(lay(s, SHRINK[lo]));
            }
            const top = Math.max(0, ...fits.map(f => f.k));
            fits = fits.filter(f => f.k >= top - 1e-9);
        }
        if (!fits.length) return { ...base, combine: false, why: 'tooBig' };
        // the grid whose smallest drawing, against that drawing at its
        // largest in any grid, is largest; then the fewest empty cells
        const best = members.map((m, i) => Math.max(...fits.map(f => f.trials[i].size)));
        const score = (f) => Math.min(...f.trials.map((t, i) => (best[i] > 0 ? t.size / best[i] : 1)));
        const empty = (f) => f.shape.cols * f.shape.rows - members.length;
        fits.sort((a, b) => (Math.abs(score(b) - score(a)) > SAME ? score(b) - score(a) : empty(a) - empty(b)));
        const pick = fits[0];
        // screens of one size at one size: each at the smallest of its size
        const least = new Map();
        members.forEach((m, i) => {
            const v = pick.trials[i].size;
            least.set(m.cls, least.has(m.cls) ? Math.min(least.get(m.cls), v) : v);
        });
        const shared = new Map();
        for (const m of members) shared.set(m.cls, (shared.get(m.cls) || 0) + 1);
        const view = this._bViewName(book);
        const names = members.map(m => m.subject || m.title).filter((n, i, a) => n && a.indexOf(n) === i);
        const words = members.map(m => m.word).filter((w, i, a) => a.indexOf(w) === i)
            .map(w => (KIND_WORDS[w] ? _t(KIND_WORDS[w]) : w));
        return {
            ...base, combine: true, k: pick.k, cols: pick.shape.cols, rows: pick.shape.rows, cells: pick.cells,
            members: members.map((m, i) => {
                const cap = shared.get(m.cls) > 1 && least.get(m.cls) < pick.trials[i].size * 0.999 ? least.get(m.cls) : 0;
                return { unit: m.unit, kind: m.kind, word: m.word, sides: m.sides, title: m.title, sheetTitle: m.sheetTitle,
                         subject: m.subject, layerId: m.layerId,
                         ...(cap ? (m.kind === 'wiring' ? { wiringK: cap } : { zoomCap: cap }) : {}) };
            }),
            title: `${names.join(', ')} - ${words.join(', ')} - ${view}`,
            sheetTitle: `${names.join(', ')} · ${words.join(' · ').toUpperCase()} · ${view.toUpperCase()}`,
        };
    }

    // A sheet of a combined page being laid (_bSheet): the page opened at
    // its first sheet, this one drawn in its cell, the page closed after
    // its last.
    _bCombineMember(book, d, i, build) {
        const C = book.combine;
        if (C.closed.has(d.id)) return build();
        const entry = C.open.get(d.id) || this._bCombineOpen(book, d);
        const m = d.members[i];
        const keep = { geo: book.geo, zoomCap: book.zoomCap, wiringK: book.wiringK };
        book.geo = this._bCombineCellGeo(entry.frame, d.cells[i], d.k);
        book.zoomCap = m.zoomCap || 0;
        book.wiringK = m.wiringK || 0;
        book.combineCur = { entry, i, done: false };
        try {
            return build();
        } finally {
            book.combineCur = null;
            Object.assign(book, keep);
            entry.left -= 1;
            if (entry.left <= 0) this._bCombineClose(book, entry);
        }
    }

    // The combined page itself: a page of the set (its number, its unit,
    // its place), and on a painting pass its own canvas with the frame,
    // the view band and the title block naming every screen and kind on it.
    _bCombineOpen(book, d) {
        const frame = this._bCombineFrame(book, book.geo);
        const page = this._bNewPage(book, {
            kind: 'combined', unit: `combined:${d.id}`, title: d.title, sheetTitle: d.sheetTitle,
            layout: 'combined', cols: d.cols, rows: d.rows, scale: d.k,
            // (its drawings' view bubbles number on from its first)
            view: book.views + 1, viewCount: d.members.length,
            combined: { id: d.id, k: d.k, shrunk: d.k < 1, cols: d.cols, rows: d.rows,
                        members: d.members.map(m => ({ unit: m.unit, kind: m.kind, title: m.title, sheetTitle: m.sheetTitle,
                                                       subject: m.subject, layerId: m.layerId, sides: m.sides || null })) },
        });
        // (no body: the page stays open while its sheets come, between the
        // other sheets of the set)
        book.page = null;
        const painting = !book.dry && !!book.realCtx
            && (book.only == null ? !page.removed : this._bOnly(book, page.index));
        const entry = { d, page, frame, left: d.members.length, painting };
        if (painting) {
            const canvas = document.createElement('canvas');
            canvas.width = book.geo.W * book.scale;
            canvas.height = book.geo.H * book.scale;
            const keep = { canvas: book.canvas, realCtx: book.realCtx, geo: book.geo, ctx: book.ctx };
            page.painting = true;
            page.ops = [];
            page.images = {};
            book.canvas = canvas;
            book.realCtx = canvas.getContext('2d');
            book.geo = frame;
            try {
                entry.ctx = this._bRecCtx(book, page);
                book.ctx = entry.ctx;
                book.page = page;
                this._bPageFrame(book, page);
            } finally {
                entry.canvas = canvas;
                entry.realCtx = book.realCtx;
                Object.assign(book, keep);
                book.page = null;
            }
        }
        book.combine.open.set(d.id, entry);
        return entry;
    }

    // A sheet's _bPage while it is laid on a combined page: its body drawn
    // in its cell of the page (through the shrink where there is one), its
    // view bubble numbered in the page's turn. Not a page of the set: the
    // combined page is. A "(cont.)" sheet after it draws nothing - a sheet
    // that runs on is never laid on a combined page (_bCombineTrial).
    _bCombinePage(book, spec, body) {
        const cur = book.combineCur;
        const { entry, i } = cur;
        const host = entry.page;
        if (cur.done) return host;
        cur.done = true;
        const page = { index: host.index, number: host.number, w: host.w, h: host.h, ...spec,
                       sheetTitle: this._bCaps(spec.sheetTitle || spec.title || ''), painting: false,
                       unitKey: host.unitKey, pageKey: host.pageKey, at: host.at, removed: host.removed,
                       combinedOn: host.unitKey,
                       viewNumber: host.viewNumber != null ? host.viewNumber + i : null };
        if (!entry.painting) return page;
        page.painting = true;
        page.ops = host.ops;
        page.images = host.images;
        const keep = { canvas: book.canvas, realCtx: book.realCtx };
        book.canvas = entry.canvas;
        book.realCtx = entry.realCtx;
        book.ctx = entry.ctx;
        book.page = page;
        const cell = book.geo.cell;
        entry.ctx.save();
        try {
            if (cell && cell.k !== 1) {
                entry.ctx.translate(cell.x, cell.y);
                entry.ctx.scale(cell.k, cell.k);
                entry.ctx.translate(-cell.x, -cell.y);
            }
            body(page, this._bScaled(book, page));
        } finally {
            entry.ctx.restore();
            Object.assign(book, keep);
            book.page = null;
            book.ctx = null;
            book.fill = null;
        }
        return page;
    }

    // The combined page done: its record (where the page stands in the
    // binder) and its picture, as _bClosePage gives a page's.
    _bCombineClose(book, entry) {
        const C = book.combine;
        C.open.delete(entry.d.id);
        C.closed.add(entry.d.id);
        if (!entry.painting) return;
        const page = entry.page;
        const rec = { name: page.title, width: book.geo.W, height: book.geo.H,
                      page_size: [book.sheet.pt[0], book.sheet.pt[1]], ops: page.ops, images: page.images };
        if (book.bitmaps) rec.dataUrl = entry.canvas.toDataURL('image/png');
        book.records.push(rec);
        book.recordAt.push(Number.isFinite(page.at) ? page.at : page.index);
        book.lastCanvas = entry.canvas;
        if (book.run && typeof book.run.thumb === 'function') book.run.thumb(page, entry.canvas);
        this._bAstray(book, page, rec.ops);
    }

    // ---- combine and split (Show Paperwork) -----------------------------------

    // The plan's pages as the page order works on them (_bPageEdit).
    _bEditPages(all) {
        return all.map(p => ({ unitKey: p.unit, pageKey: p.key, kind: p.kind, view: p.view, viewCount: p.viewCount || 1 }));
    }

    // The set planned with `edits` as the show's page order, the show's own
    // put back after: { all, dry, decision: how combined page `id` lays out }.
    _binderCombineTry(edits, id) {
        const had = this.project.binder;
        const fresh = !had || typeof had !== 'object' || Array.isArray(had);
        if (fresh) this.project.binder = {};
        const b = this.project.binder;
        const owned = Object.prototype.hasOwnProperty.call(b, 'pages');
        const keep = b.pages;
        b.pages = edits;
        try {
            const { all, dry } = this.planBinderPages(this.binderPageOptions());
            const decisions = dry.memo && dry.memo.get('combine');
            return { all, dry, decision: (id && decisions && decisions.get(id)) || { combine: false, why: 'few' } };
        } finally {
            if (fresh && had === undefined) delete this.project.binder;
            else if (fresh) this.project.binder = had;
            else if (owned) b.pages = keep;
            else delete b.pages;
        }
    }

    // What a Combine leaves out, and why, in a sentence or two ('' for none).
    _bCombineLeftOut(tables, runOn) {
        const out = [];
        if (tables.length) {
            out.push(_t('Left out {pages}: only Power, Data, Wiring and Header/Footer drawings combine. Table pages like the pull sheets already fill their own pages.',
                { pages: _tList(tables) }));
        }
        if (runOn.length) {
            out.push(_tn('Left out {pages}: it runs on to a second page.', 'Left out {pages}: they run on to a second page.',
                runOn.length, { pages: _tList(runOn) }));
        }
        return out.join(' ');
    }

    // COMBINE: the pages `keys` picked (units of the plan, a combined page
    // among them adding its sheets) put on one page, laid in the order they
    // stand in the binder, the page standing where the first of them stood.
    // Only drawings combine (COMBINE_KINDS); the rest are left out and the
    // answer says why. Where they do not fit at their normal size nothing
    // changes and the answer offers Shrink to fit (`o.shrink`). One undo
    // step. `all`: the set's pages where the caller has them. `o.look` only
    // answers what would come of it.
    // { ok, key, all, dry, shrunk, message } or { ok: false, message,
    // shrinkOffer }.
    binderCombinePages(keys, o = {}, all = null) {
        const opts = this.binderPageOptions();
        const pages = all || this.planBinderPages(opts).all;
        const saved = this.getBinderPageEdits();
        const E = this._bPageEdit(this._bEditPages(pages), saved, true);
        const shown = E.order.filter(k => !E.removed.has(k));
        const units = this._binderPageUnits(pages);
        const first = new Map();
        for (const p of pages) if (!first.has(p.unit)) first.set(p.unit, p);
        const want = new Set(keys || []);
        const picked = shown.filter(k => want.has(k));
        const members = [], merged = [], tables = [], runOn = [];
        for (const k of picked) {
            const p = first.get(k);
            const name = p.title || p.sheetTitle || p.kind;
            if (p.kind === 'combined' && p.combined) {
                members.push(...p.combined.members.map(m => m.unit));
                merged.push(p.combined.id);
            } else if (!KINDS.has(p.kind)) {
                tables.push(name);
            } else if (units.get(k).pages > 1) {
                runOn.push(name);
            } else {
                members.push(k);
            }
        }
        const leftOut = this._bCombineLeftOut(tables, runOn);
        if (members.length < 2) {
            return { ok: false, message: leftOut ? `${leftOut} ${_t('Pick two or more drawings to combine.')}` : _t('Pick two or more pages to combine.') };
        }
        const ids = new Set((saved.combined || []).map(c => c.id));
        let n = 1;
        while (ids.has(`c${n}`)) n++;
        const id = `c${n}`;
        const key = `combined:${id}`;
        const gone = new Set([...picked, ...members]);
        const mapKey = (k) => (gone.has(k) ? key : k);
        let moves = saved.moves.map(m => (m.after != null ? { key: mapKey(m.key), after: mapKey(m.after) }
            : { key: mapKey(m.key), before: mapKey(m.before) }))
            .filter(m => m.key !== (m.after != null ? m.after : m.before));
        const combined = (saved.combined || []).filter(c => !merged.includes(c.id))
            .map(c => ({ ...c, units: c.units.filter(u => !gone.has(u)) })).filter(c => c.units.length >= 2);
        combined.push({ id, units: members, shrink: false });
        // the page where the first page picked stood: after the page before
        // it, or before the page after it
        const natural = [];
        for (const k of units.keys()) { const m = mapKey(k); if (!natural.includes(m)) natural.push(m); }
        const at = shown.indexOf(picked[0]);
        const prev = shown.slice(0, at).reverse().find(k => !gone.has(k));
        const next = prev ? null : shown.slice(at + 1).find(k => !gone.has(k));
        const order = this._bApplyMoves(natural, moves).filter(k => !saved.removed.includes(k));
        const i = order.indexOf(key);
        if (prev ? order[i - 1] !== prev : next ? order[i + 1] !== next : false) {
            moves.push(prev ? { key, after: prev } : { key, before: next });
        }
        if (this._bApplyMoves(natural, moves).join('\n') === natural.join('\n')) moves = [];
        const edits = { moves, removed: saved.removed, combined };
        let t = this._binderCombineTry(edits, id);
        if (!t.decision.combine && o.shrink && t.decision.why === 'tooBig') {
            combined[combined.length - 1] = { id, units: members, shrink: true };
            t = this._binderCombineTry(edits, id);
        }
        if (!t.decision.combine) {
            const big = t.decision.why === 'tooBig';
            const offer = big && !o.shrink;
            const why = offer ? _t('These {n} pages do not fit on one page at their normal size.', { n: members.length })
                : big ? _t('These {n} pages do not fit on one page, even shrunk.', { n: members.length })
                    : _t('These pages could not be combined.');
            sendClientLog('binder_pages_combine_refused', { pages: members, shrink: !!o.shrink, why: t.decision.why },
                          { area: 'binder', msg: `Binder pages not combined: ${why}` });
            return { ok: false, ...(offer ? { shrinkOffer: true } : {}), message: `${why}${leftOut ? ` ${leftOut}` : ''}` };
        }
        const d = t.decision;
        if (!o.look) this._setBinderPageEdits(edits, 'Combine Binder Pages', 'binder_pages_combined',
            { page: key, pages: members, grid: `${d.cols}x${d.rows}`, scale: d.k, leftOut: tables.length + runOn.length },
            `Binder pages combined: ${members.length} pages on one, ${lrdI18n.lang() === 'en' ? d.title : key}${d.k < 1 ? ` (shrunk to ${Math.round(d.k * 100)}%)` : ''}`);
        return { ok: true, key, all: t.all, dry: t.dry, shrunk: d.k < 1, message: leftOut };
    }

    // SPLIT: each combined page of `keys` back to pages of their own,
    // standing where it stood, in its order. One undo step for them all.
    // { ok, all, dry }.
    splitBinderPages(keys, all = null) {
        const saved = this.getBinderPageEdits();
        const want = new Set(keys || []);
        const split = (saved.combined || []).filter(c => want.has(`combined:${c.id}`));
        if (!split.length) return { ok: false };
        const pages = all || this.planBinderPages(this.binderPageOptions()).all;
        const E = this._bPageEdit(this._bEditPages(pages), saved, true);
        const shown = E.order.filter(k => !E.removed.has(k));
        const first = new Map();
        for (const p of pages) if (!first.has(p.unit)) first.set(p.unit, p);
        const plans = split.map(c => {
            const key = `combined:${c.id}`;
            const p = first.get(key);
            const units = p && p.combined ? p.combined.members.map(m => m.unit) : c.units;
            const at = shown.indexOf(key);
            const prev = at < 0 ? null : shown.slice(0, at).reverse().find(k => k !== key) || null;
            const next = at < 0 || prev ? null : shown[at + 1] || null;
            return { key, units, at, prev, next };
        });
        const to = new Map(plans.map(pl => [pl.key, pl.units[0]]));
        // (a page before it that is split too: after its last sheet)
        const last = new Map(plans.map(pl => [pl.key, pl.units[pl.units.length - 1]]));
        const mapKey = (k) => (to.has(k) ? to.get(k) : k);
        let moves = saved.moves.map(m => (m.after != null ? { key: mapKey(m.key), after: mapKey(m.after) }
            : { key: mapKey(m.key), before: mapKey(m.before) }))
            .filter(m => m.key !== (m.after != null ? m.after : m.before));
        const removed = saved.removed.flatMap(k => (to.has(k) ? plans.find(pl => pl.key === k).units : [k]));
        const combined = (saved.combined || []).filter(c => !split.includes(c));
        // the set's own order with the pages apart, then each page's sheets
        // put together where it stood
        const t = this._binderCombineTry({ moves, removed, combined }, null);
        const natural = t.all.map(p => p.unit).filter((k, i, a) => a.indexOf(k) === i);
        const shownNow = () => this._bApplyMoves(natural, moves).filter(k => !removed.includes(k));
        for (const pl of plans) {
            if (pl.at < 0) continue;
            const units = pl.units.filter(u => natural.includes(u));
            if (!units.length) continue;
            let order = shownNow();
            const i0 = order.indexOf(units[0]);
            const prev = pl.prev ? (last.get(pl.prev) || pl.prev) : null, next = pl.next ? mapKey(pl.next) : null;
            if (prev ? order[i0 - 1] !== prev : next ? order[i0 + 1] !== next : false) {
                moves.push(prev ? { key: units[0], after: prev } : { key: units[0], before: next });
            }
            for (let j = 1; j < units.length; j++) {
                order = shownNow();
                if (order[order.indexOf(units[j - 1]) + 1] !== units[j]) moves.push({ key: units[j], after: units[j - 1] });
            }
        }
        if (this._bApplyMoves(natural, moves).join('\n') === natural.join('\n')) moves = [];
        const sheets = plans.reduce((s, pl) => s + pl.units.length, 0);
        this._setBinderPageEdits({ moves, removed, combined }, 'Split Binder Page', 'binder_page_split',
            { pages: plans.map(pl => pl.key), sheets },
            `Binder page${plans.length === 1 ? '' : 's'} split: ${plans.length} combined page${plans.length === 1 ? '' : 's'} back to ${sheets} pages`);
        return { ok: true, all: t.all, dry: t.dry };
    }

    // The combined pages the show keeps that print their sheets apart, as
    // they no longer fit on one page at their normal size (dry: a settled
    // plan). Their count.
    binderCombinedApart(dry) {
        const decisions = dry && dry.memo && dry.memo.get('combine');
        if (!decisions) return 0;
        return [...decisions.values()].filter(d => !d.combine && d.why === 'tooBig').length;
    }
}

for (const k of Object.getOwnPropertyNames(_BinderCombine.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_BinderCombine.prototype, k));
    }
}
