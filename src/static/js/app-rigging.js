// app-rigging: the Header/Footer tab's left column. A Header | Footer choice
// (which side of the selected screens carries bars), an Auto | Custom
// choice, a row of bar sizes (1 to 6 panels wide and any other size typed; 3
// and up sit behind a + button), and in Auto an Auto button that fits bars of
// the lit sizes across every selected screen's width; in Custom one size is picked
// and the person clicks or drags in the bar strip outside the wall on the
// canvas (canvas-input.js) to lay bars of it. The sizes and the bars ride on each
// screen; the bars draw in this view (canvas-rigging.js), and
// riggingPullRows hands them to the pull list (app-pull-list.js).
//
// ONE SIDE PER SCREEN (owner, 2026-11-08: "it can only be one or the
// other"): a screen has header bars OR footer bars. The Header | Footer
// buttons set the selected screens' side; switching moves the bars over
// unchanged, one undo step. A show saved with both on one screen opens
// unchanged: the tab's warning box lists the screen with Keep Header and
// Keep Footer, and until one is pressed everything shows what is stored.
//
// STORED SHAPE: riggingBars (header) / riggingFooterBars (footer) are the
// bar sizes left to right, as always. A row that does not run end to end
// from the wall's left edge (a gap in a custom row, or the second screen of
// a row that crosses a group's seam) also stores riggingBarStarts /
// riggingFooterBarStarts: the panel each bar starts on. Null otherwise, so
// an older show reads exactly as it did (RiggingMath.placedOf).
// riggingSide remembers the side of a screen with no bars yet, and
// riggingCustom marks a row laid by hand (gaps allowed).
//
// GROUPS CROSS (owner, 2026-11-08: "they need to cross"): the members of a
// group that stand edge to edge in Show Look, the same panel width and
// their bar edges lined up, form ONE row (riggingRow). Auto fits across the
// whole row, a bar may straddle the seam, Custom works across it. Each bar
// is STORED ON THE MEMBER IT STARTS ON (that member's own panels; a
// straddling bar runs past its edge), so it is counted once wherever bars
// are counted per screen (the totals, the pull list, the binder tables),
// undo and the lock keep working screen by screen, and an old group whose
// members already have bars reads as one row with nothing changed.
//
// A LOCKED SCREEN STAYS UNCHANGED: the buttons go through _writableLayers
// (or refuse a whole row, which cannot change half way), which names the
// locked screens on every press; the colors, which stream while the picker
// is dragged, go through the applyToSelectedLayers hold.
//
// BARS THAT NO LONGER FIT (owner, 2026-11-06: "the bars no longer fit and
// offer Auto again, rather than changing them silently"): an Auto row still
// has to cover its wall edge to edge; a custom row may have gaps, and only a
// bar past the wall's edge (or two on one panel) is wrong. Nothing here
// touches such a row until the person says. riggingMisfits finds them; the
// tab's warning box names them and offers Auto, a toast says so the moment
// the edit lands (riggingFitCheck), the canvas draws them at their true
// width (canvas-rigging.js), and the pull rows, the binder and every export
// say so too.
//
// THE BARS FOLLOW THE WALL AS BUILT (owner, 2026-11-10): one panel of bar
// to each of its columns, along its real bottom. A rotation
// turns only the picture: the bars, their count, the pull list and the
// binder are what they are at 0 degrees, the tab draws them turned with
// the picture (canvas-rigging.js), a turned screen stands alone in its
// row, and the 3D tab builds the wall unturned. A bar is always its full
// stock length: over a half column it hangs past the wall, never cut
// (riggingBarSpan), and the tab's box says so (riggingOverhangs).
//
// A ROW SPLITS AT A CORNER (owner, 2026-11-09): a screen's corners (the
// Corners under the Curve, app-corners.js, every one 90 degrees) each
// take a corner piece over the panels touching the corner (rigging-math.js
// cornerPieces): the folded panel of a corner down a panel's middle, the
// "Header Bar, Corner (1 panel)", or one panel either side of a corner
// on a seam, the "Header Bar, Corner (2 panel)"; two different parts,
// each its own line wherever bars are counted (owner, 2026-11-10).
// Regular bars fill each side; none crosses a corner. Auto lays every corner's piece and fits each side on its own; Clear
// takes them off with the bars. In Custom, a click or drag over a
// corner's panels lays its piece, a bar that would run onto a corner
// stops at it (or is refused, said, when it no longer fits there), and a
// picked piece comes off with Delete. A piece is kept on its corner
// (`bar`), so it is counted once, on its screen, everywhere bars are: the
// tab's totals, the pull list and the binder's Header/Footer and pull
// sheets. A curved screen's Curve lays its bars on each side up to its
// corners, and the pieces with them, each side curved as its own wall
// right up to the fold, the piece's arm on that side included
// (app-curve.js). A corner on the seam between two screens of a group
// standing edge to edge (owner, 2026-12-04) takes the 2 panel piece across
// that seam, kept and counted on the screen on the left
// (riggingSeamCornerOf).
import { LEDRasterApp } from './app-core.js';
import { setupColorPickerWithHex, sendClientLog } from './helpers.js';
import { s3dCleanCorners, s3dCornersOn } from './app-stage3d.js';
import { formatSmall, MAX_PANELS } from './curve-math.js';

const DEFAULT_SIZES = [1, 2];
const DEFAULT_CUSTOM_SIZE = 2;
const DEFAULT_BAR_COLOR = '#000000';
const DEFAULT_TEXT_COLOR = '#FFFFFF';
// The layer fields each row of bars lives in.
const BAR_FIELD = { header: 'riggingBars', footer: 'riggingFooterBars' };
const START_FIELD = { header: 'riggingBarStarts', footer: 'riggingFooterBarStarts' };
const KIND_WORD = { header: _tk('Header'), footer: _tk('Footer') };
const KINDS = ['header', 'footer'];

const plain = (placed) => (placed || []).map(b => ({ start: b.start, size: b.size }));


class _Rigging {
    _wireRigging() {
        const picker = document.getElementById('rigging-size-picker');
        const clear = document.getElementById('rigging-clear-btn');
        if (!picker || !clear) return;

        document.querySelectorAll('#rigging-mode-picker .rigging-mode-btn').forEach(btn => {
            btn.addEventListener('click', () => this.setRiggingSide(btn.dataset.mode === 'footer' ? 'footer' : 'header'));
        });
        document.querySelectorAll('#rigging-tool-picker .rigging-tool-btn').forEach(btn => {
            btn.addEventListener('click', () => this.pickRiggingTool(btn.dataset.tool === 'custom' ? 'custom' : 'auto'));
        });
        // (a size typed in is a button made later, so the picker listens)
        picker.addEventListener('click', (e) => {
            const btn = e.target && e.target.closest ? e.target.closest('.rigging-size-btn[data-size]') : null;
            if (btn) this.toggleRiggingSize(parseInt(btn.dataset.size, 10));
        });
        this._wireRiggingSizeBox();
        // 3 and up stay behind the + until it is pressed.
        const more = document.getElementById('rigging-size-more');
        if (more) more.addEventListener('click', () => {
            this._riggingMoreOpen = !this._riggingMoreOpen;
            this.refreshRiggingPanel();
        });
        const selectAll = document.getElementById('rigging-select-all-btn');
        if (selectAll) selectAll.addEventListener('click', () => this.selectAllRiggingScreens());
        clear.addEventListener('click', () => this.clearRiggingBars());
        const fitAuto = document.getElementById('rigging-fit-auto');
        if (fitAuto) fitAuto.addEventListener('click', () => this.fitMisfitRigging());
        // Keep Header / Keep Footer, one pair per screen that has both.
        const both = document.getElementById('rigging-both-list');
        if (both) both.addEventListener('click', (e) => {
            const btn = e.target && e.target.closest ? e.target.closest('[data-keep]') : null;
            if (btn) this.keepRiggingSide(Number(btn.dataset.layerId), btn.dataset.keep);
        });

        // Bar color: live while dragging, saved (and undoable) on release.
        // One color pair per screen, for its header and footer bars alike.
        setupColorPickerWithHex('rigging-color', 'rigging-color-hex', (val, isFinal) => {
            this._setRiggingColor('riggingColor', val, isFinal, 'Bar Color');
        });
        setupColorPickerWithHex('rigging-text-color', 'rigging-text-color-hex', (val, isFinal) => {
            this._setRiggingColor('riggingTextColor', val, isFinal, 'Bar Text Color');
        });
        // The Curve's checkbox and form (app-curve.js).
        if (typeof this._wireRiggingCurve === 'function') this._wireRiggingCurve();
        // The Corners under it (app-corners.js).
        if (typeof this._wireRiggingCorners === 'function') this._wireRiggingCorners();
        // The Bends between them (app-bends.js).
        if (typeof this._wireRiggingBends === 'function') this._wireRiggingBends();
    }

    _setRiggingColor(field, val, isFinal, action) {
        if (this._riggingScreens().length === 0) return;
        this.applyToSelectedLayers(l => {
            if ((l.type || 'screen') === 'screen') l[field] = val;
        });
        if (isFinal) {
            const screens = this._riggingScreens().filter(l => !this._layerLocked(l));
            if (screens.length) this.updateLayers(screens, true, action);
        }
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    _riggingScreens() {
        return this.getSelectedLayers().filter(l => (l.type || 'screen') === 'screen');
    }

    _riggingPrimary(screens = this._riggingScreens()) {
        return this.currentLayer && screens.includes(this.currentLayer) ? this.currentLayer : screens[0];
    }

    // The screens and every other member of their groups: a group's side and
    // its rows of bars are the group's.
    _riggingWithGroups(screens) {
        const out = [];
        const seen = new Set();
        const add = (l) => { if (l && !seen.has(l.id) && (l.type || 'screen') === 'screen') { seen.add(l.id); out.push(l); } };
        for (const l of screens || []) {
            add(l);
            if (typeof this.groupMembersOf === 'function') this.groupMembersOf(l).forEach(add);
        }
        return out;
    }

    // ---- what is stored -------------------------------------------------

    // The bars of one row on a screen, as sizes (always an array).
    riggingBarsOf(layer, kind) {
        const bars = layer && layer[BAR_FIELD[kind === 'footer' ? 'footer' : 'header']];
        return Array.isArray(bars) ? bars : [];
    }

    // The bars of one row on a screen as { start, size } in its own panels.
    riggingPlaced(layer, kind) {
        const k = kind === 'footer' ? 'footer' : 'header';
        return layer ? RiggingMath.placedOf(layer[BAR_FIELD[k]], layer[START_FIELD[k]]) : [];
    }

    // ---- corner pieces (rigging-math.js cornerPieces) ------------------

    // Can a screen's corners split its row? Any screen's: its bars run
    // along its columns whatever its rotation as it hangs (owner,
    // 2026-11-10: the rotation only turns the picture).
    _riggingCornersApply(layer) {
        return !!layer && (layer.type || 'screen') === 'screen';
    }

    // Every corner of a screen with the panels its piece covers, in the
    // screen's own columns, left to right as the wall is built:
    // [{ at, start, size, bar }], `bar` where the piece is laid. A corner
    // on the seam at its right end (riggingSeamCornerOf) is last: its
    // piece starts on the screen's last panel and runs one panel onto the
    // screen beside it, as a bar across a group's seam does (`seam` true,
    // `partner` that screen). A corner of either screen already on one of
    // those two panels keeps it, and the seam's piece is left out (the
    // Corners rows never let both be set; this only reads an older list).
    riggingCornerSpots(layer) {
        if (!this._riggingCornersApply(layer)) return [];
        const cols = Number(layer.columns) || 0;
        const out = RiggingMath.cornerPieces(s3dCornersOn(layer, cols), cols);
        const seam = this.riggingSeamCornerOf(layer);
        if (!seam || cols < 1) return out;
        const p = seam.partner;
        const pcols = Number(p.columns) || 0;
        const theirs = RiggingMath.cornerPieces(s3dCornersOn(p, pcols), pcols);
        if (out.some(sp => sp.start + sp.size > cols - 1) || theirs.some(sp => sp.start === 0)) return out;
        out.push({ at: seam.at, start: cols - 1, size: 2, bar: seam.bar === true, seam: true, partner: p });
        return out;
    }

    // ---- a corner on the seam between two screens of a group ------------
    //
    // LIKE A SEAM INSIDE ONE SCREEN (owner, 2026-12-04): two screens of a
    // group standing edge to edge in one row of bars (riggingRow, a main
    // wall and its return) are one wall, and the seam between them takes a
    // corner as any seam of one screen does. It is kept on the screen on
    // the left as the spot one past its last seam (`at` columns + 0.5, the
    // seam after its last panel), so it is counted once, on that screen,
    // wherever corners are, as a bar across the seam is counted on the
    // screen it starts on. Its piece is the "Header Bar, Corner (2 panel)",
    // a panel either side. In 3D the group folds there (app-curve.js
    // riggingCornerChain); each screen's Curve runs right up to it on its
    // own side and the corner itself takes no curve angle.
    //
    // It is built only while the two stand that way: ungrouped, moved
    // apart or the right one deleted, the corner is kept on the left one
    // but not built, folded nor counted, and the Corners block says so
    // with a way to remove it, as a corner past a screen's last column is
    // (app-corners.js). Standing beside each other again builds it again.

    // The screen of `layer`'s group standing edge to edge beside it on the
    // `dir` side ('right' or 'left') in its row of bars, or null: the same
    // side of bars, no rotation, the same panel width, their bar
    // edges lined up and touching (riggingRow).
    riggingSeamPartner(layer, dir = 'right') {
        if (!layer || (layer.type || 'screen') !== 'screen') return null;
        const side = this.riggingSideOf(layer);
        if (side === 'both') return null;
        const run = this._riggingRunOf(layer, side);
        const k = run.layers.indexOf(layer);
        if (k < 0 || run.layers.length < 2) return null;
        const left = dir === 'left';
        const j = run.layers.findIndex((m, i) => i !== k && (left
            ? run.offsets[i] + run.panels[i] === run.offsets[k]
            : run.offsets[i] === run.offsets[k] + run.panels[k]));
        if (j < 0) return null;
        const m = run.layers[j];
        if (this.riggingSideOf(m) !== side) return null;
        const [a, b] = left ? [j, k] : [k, j];
        const at = run.offsets[b];
        // where members stand over one another: both columns on the wall's
        // edge, in one unbroken stretch of it
        if (run.overlap && Array.isArray(run.edge) && (run.edge[at - 1] !== a || run.edge[at] !== b)) return null;
        if (Array.isArray(run.segs) && !run.segs.some(([s0, s1]) => s0 <= at - 1 && at < s1)) return null;
        return m;
    }

    // The corner on the seam at `layer`'s right end while the screen
    // beside it stands there: { at, angle, side, bar?, partner }, or null.
    riggingSeamCornerOf(layer) {
        if (!layer || !Array.isArray(layer.riggingCorners) || !layer.riggingCorners.length) return null;
        const at = (Number(layer.columns) || 0) + 0.5;
        const c = s3dCleanCorners(layer.riggingCorners).find(k => k.at === at);
        if (!c) return null;
        const partner = this.riggingSeamPartner(layer, 'right');
        return partner ? { ...c, partner } : null;
    }

    // The corner pieces laid on a screen.
    riggingCornerPiecesOf(layer) {
        return this.riggingCornerSpots(layer).filter(s => s.bar);
    }

    // Lay (on) or take off the pieces of the corners at `ats` on a screen.
    _riggingSetCornerBars(layer, ats, on) {
        const want = new Set(ats);
        const list = s3dCleanCorners(layer && layer.riggingCorners);
        let changed = false;
        const next = list.map(c => {
            if (!want.has(c.at) || (c.bar === true) === on) return c;
            changed = true;
            const out = { at: c.at, angle: c.angle, side: c.side };
            if (on) out.bar = true;
            return out;
        });
        if (changed) layer.riggingCorners = next;
        return changed;
    }

    _riggingWrite(layer, kind, placed) {
        const { bars, starts } = RiggingMath.storeOf(placed);
        layer[BAR_FIELD[kind]] = bars;
        layer[START_FIELD[kind]] = starts;
        layer.riggingSide = kind;
    }

    // The side a screen carries bars on: 'header', 'footer', or 'both' for
    // a show saved before a screen could have only one. A screen with no
    // bars is on the side it was last set to, the header by default.
    riggingSideOf(layer) {
        if (!layer) return 'header';
        const h = this.riggingBarsOf(layer, 'header').length > 0;
        const f = this.riggingBarsOf(layer, 'footer').length > 0;
        if (h && f) return 'both';
        if (h) return 'header';
        if (f) return 'footer';
        return layer.riggingSide === 'footer' ? 'footer' : 'header';
    }

    // The sides a screen's rows are on: one, or two on an old show's 'both'.
    _riggingKindsOf(layer) {
        const side = this.riggingSideOf(layer);
        return side === 'both' ? KINDS : [side];
    }

    // The sizes the Auto picker shows: the current screen's. A screen nobody
    // has picked for starts on 1 and 2; a screen whose picks were all
    // switched off keeps its empty list.
    _riggingSizesOf(layer) {
        if (!layer) return [];
        return Array.isArray(layer.riggingSizes) ? RiggingMath.cleanSizes(layer.riggingSizes) : [...DEFAULT_SIZES];
    }

    // The sizes the picker lists, the same on every screen: 1 to 6, and any
    // other lit or laid somewhere in the show (RiggingMath.sizeList). Read
    // off the show, never stored: a typed size switched off and laid nowhere
    // is gone from the list. One typed in Custom, where nothing is lit until
    // a bar is laid, stays while the show is open (_riggingTypedSizes).
    riggingSizeList() {
        const lists = [];
        for (const l of this._riggingScreensInShow()) lists.push(l.riggingSizes, l.riggingBars, l.riggingFooterBars);
        return RiggingMath.sizeList(...lists, [...this._riggingTypedSizes()]);
    }

    _riggingTypedSizes() {
        const epoch = this._projectEpoch || 0;
        if (!this._riggingTyped || this._riggingTyped.epoch !== epoch) this._riggingTyped = { epoch, sizes: new Set() };
        return this._riggingTyped.sizes;
    }

    // Auto (fit the lit sizes) or Custom (click or drag one size in the
    // bar strip). SAVED WITH THE SHOW, ONE CHOICE FOR THE WHOLE SHOW
    // (project.riggingTool; owner, 2026-11-08: the choice is saved). It is
    // a way of working, not a property of a wall: in Custom every wall's
    // bar strip lays bars, whichever screen is selected, so a per-screen
    // choice would change under the person as they clicked from wall to
    // wall. View state like the IDM Locator's field: never an undo step,
    // and undo, redo and a reload keep it. A show without it opens on Auto.
    _riggingToolNow() {
        return this.project && this.project.riggingTool === 'custom' ? 'custom' : 'auto';
    }

    riggingCustomSize() {
        return this.riggingSizeList().includes(this._riggingCustomSize) ? this._riggingCustomSize : DEFAULT_CUSTOM_SIZE;
    }

    // ---- rows of bars, across a group's seams ---------------------------

    // Where a screen stands in Show Look, in workspace pixels, turned the
    // way it stands: { id, x, y, w, h, panels }.
    _riggingRect(layer) {
        const r = window.canvasRenderer;
        const b = (r && typeof r.getLayerBounds === 'function') ? r.getLayerBounds(layer) : {
            x: Number(layer.offset_x) || 0, y: Number(layer.offset_y) || 0,
            width: (Number(layer.columns) || 0) * (Number(layer.cabinet_width) || 0),
            height: (Number(layer.rows) || 0) * (Number(layer.cabinet_height) || 0),
        };
        const procX = Number(layer.offset_x) || 0;
        const procY = Number(layer.offset_y) || 0;
        const showX = layer.showOffsetX != null ? Number(layer.showOffsetX) : procX;
        const showY = layer.showOffsetY != null ? Number(layer.showOffsetY) : procY;
        let x = b.x + showX - procX, y = b.y + showY - procY, w = b.width, h = b.height;
        const deg = this.riggingTurn(layer);
        if (deg === 90 || deg === 270) {
            const cx = x + w / 2, cy = y + h / 2;
            [w, h] = [h, w];
            x = cx - w / 2; y = cy - h / 2;
        }
        const cid = layer.show_canvas_id || layer.canvas_id || null;
        const c = cid ? ((this.project && this.project.canvases) || []).find(cv => cv && cv.id === cid) : null;
        const wx = c ? (c.show_workspace_x == null ? (c.workspace_x || 0) : (c.show_workspace_x || 0)) : 0;
        const wy = c ? (c.show_workspace_y == null ? (c.workspace_y || 0) : (c.show_workspace_y || 0)) : 0;
        const panels = this.riggingWallPanels(layer);
        const out = { id: layer.id, x: x + wx, y: y + wy, w, h, panels };
        // Its columns as built, each with the top and bottom of the
        // cabinets it shows (a blank one is not the wall's edge): where a
        // group's members stand over one another, the edge is found column
        // by column (RiggingMath.wallRows). Unturned walls only; a turned
        // one stands alone.
        if (!deg) {
            const byCol = new Map();
            for (const p of (Array.isArray(layer.panels) ? layer.panels : [])) {
                const c0 = Number(p.col) || 0;
                const s = byCol.get(c0) || { x0: Infinity, x1: -Infinity, top: null, bottom: null };
                const px = Number(p.x) || 0, py = Number(p.y) || 0;
                s.x0 = Math.min(s.x0, px);
                s.x1 = Math.max(s.x1, px + (Number(p.width) || 0));
                if (!p.hidden && !p.blank) {
                    s.top = s.top == null ? py : Math.min(s.top, py);
                    s.bottom = s.bottom == null ? py + (Number(p.height) || 0) : Math.max(s.bottom, py + (Number(p.height) || 0));
                }
                byCol.set(c0, s);
            }
            if (byCol.size === panels) {
                const dx = out.x - b.x, dy = out.y - b.y;
                out.cols = [...byCol.keys()].sort((a2, b2) => a2 - b2).map(k => {
                    const s = byCol.get(k);
                    return { x0: s.x0 + dx, x1: s.x1 + dx,
                             top: s.top == null ? null : s.top + dy, bottom: s.bottom == null ? null : s.bottom + dy };
                });
            }
        }
        return out;
    }

    // The members of a row with their row offsets: the ones along the
    // wall's edge (row.layers), then the ones whose edge is inside the
    // wall (row.inside), which carry no bars.
    riggingOffsetIn(row, layer) {
        const k = row.layers.indexOf(layer);
        if (k >= 0) return row.offsets[k];
        const j = (row.inside || []).indexOf(layer);
        return j >= 0 ? row.insideOffsets[j] : 0;
    }

    // Is row panel `p` on the wall's edge where `layer` stands: in a
    // stretch of the edge that one of `layer`'s own columns is on? A
    // Custom press anywhere else would lay a bar inside the wall.
    riggingOnEdge(row, layer, p) {
        const k = row.layers.indexOf(layer);
        if (k < 0 || !Array.isArray(row.edge)) return false;
        const seg = (row.segs || []).find(([a, b]) => p >= a && p < b);
        if (!seg) return false;
        for (let q = seg[0]; q < seg[1]; q++) if (row.edge[q] === k) return true;
        return false;
    }

    // The run of screens `layer` shares a row with on one side: itself
    // alone, or the members of its group along the same stretch of the
    // group's wall edge (RiggingMath.wallRows): side by side they carry one
    // row across the seam, as always; standing over one another, the edge
    // is found column by column, and a member whose edge is inside the wall
    // (`inside`) carries no bars on it. { layers, ids, offsets, panels,
    // width, inside, insideOffsets, edge, segs, overlap }.
    //
    // A screen with a rotation stands alone: the rotation turns
    // only its picture, so where its picture stands beside a neighbor's in
    // Show Look says nothing about where its columns run (owner, 2026-11-10).
    _riggingRunOf(layer, kind) {
        const n = this.riggingWallPanels(layer);
        const alone = { layers: [layer], ids: [layer.id], offsets: [0], panels: [n], width: n,
                        inside: [], insideOffsets: [], edge: new Array(n).fill(0), segs: [[0, n]], overlap: false };
        if (!this._riggingKindsOf(layer).includes(kind)) return alone;
        if (this.riggingTurned(layer)) return alone;
        const members = typeof this.groupMembersOf === 'function' ? this.groupMembersOf(layer) : [];
        if (members.length < 2) return alone;
        const peers = members.filter(m => (m === layer || this._riggingKindsOf(m).includes(kind))
            && !this.riggingTurned(m));
        if (peers.length < 2) return alone;
        const run = RiggingMath.wallRows(peers.map(m => this._riggingRect(m)), kind)
            .find(u => u.ids.includes(layer.id) || u.inside.includes(layer.id));
        if (!run || run.ids.length + run.inside.length < 2) return alone;
        const byId = new Map(peers.map(m => [m.id, m]));
        return { ...run, layers: run.ids.map(id => byId.get(id)), inside: run.inside.map(id => byId.get(id)) };
    }

    // One row of bars: the screens it runs across, every bar on it in the
    // row's own panels (with the screen it is stored on), and what is
    // wrong with it, if anything.
    // { key, kind, layers, ids, offsets, panels, width, placed, custom, problem,
    //   inside, insideOffsets, members, edge, segs, overlap }
    // `members` are every screen of the row: `layers` (along the wall's
    // edge) and `inside` (edge inside the wall, no bars: any stored on one
    // are wrong, and Auto takes them off).
    riggingRow(layer, kind) {
        const k = kind === 'footer' ? 'footer' : 'header';
        const run = this._riggingRunOf(layer, k);
        const inside = run.inside || [];
        const insideOffsets = run.insideOffsets || [];
        const members = [...run.layers, ...inside];
        const offsetOf = (m) => {
            const i = run.layers.indexOf(m);
            return i >= 0 ? run.offsets[i] : insideOffsets[inside.indexOf(m)];
        };
        const placed = [];
        members.forEach(m => {
            const at = offsetOf(m);
            this.riggingPlaced(m, k).forEach((b, j) => placed.push({
                start: at + b.start, size: b.size, owner: m, ownerIndex: j, k: run.layers.indexOf(m),
            }));
        });
        placed.sort((a, b) => a.start - b.start || members.indexOf(a.owner) - members.indexOf(b.owner));
        placed.forEach((b, i) => { b.runIndex = i; });
        const custom = members.some(m => m.riggingCustom === true);
        const edge = run.edge || new Array(run.width).fill(0);
        const segs = run.segs || [[0, run.width]];
        // What an Auto row covers, member by member: the stretches of the
        // edge each member's columns are on (its whole width when the
        // members stand side by side, as always).
        const spans = run.overlap ? RiggingMath.edgeSpans({ edge, segs })
            : run.offsets.map((o, i) => [o, run.panels[i]]);
        // Every corner along the row, in the row's panels (`spots`), and
        // the pieces laid on them (`pieces`): only on a screen whose own
        // side this row is, and only on the wall's edge.
        const spots = [];
        const onEdge = (sp) => segs.some(([a, b]) => sp.start >= a && sp.start + sp.size <= b);
        run.layers.forEach((m, i) => {
            if (!this._riggingKindsOf(m).includes(k)) return;
            this.riggingCornerSpots(m).forEach(sp => {
                const spot = { ...sp, start: run.offsets[i] + sp.start, owner: m };
                if (!run.overlap || onEdge(spot)) spots.push(spot);
            });
        });
        spots.sort((a, b) => a.start - b.start);
        const pieces = spots.filter(sp => sp.bar);
        // The seams along it that bend (app-bends.js): no bar crosses one.
        const bends = typeof this.riggingBendsAlong === 'function'
            ? this.riggingBendsAlong({ layers: run.layers, offsets: run.offsets, panels: run.panels, segs, spots }) : [];
        const ins = inside.length ? `|${inside.map(m => m.id).join(',')}` : '';
        return {
            key: `${k}:${run.ids.join(',')}${ins}`, kind: k, layers: run.layers, ids: run.ids,
            offsets: run.offsets, panels: run.panels, width: run.width, placed, custom, spots, pieces,
            inside, insideOffsets, members, edge, segs, overlap: !!run.overlap, bends,
            problem: RiggingMath.rowProblem(placed, run.width, spans, custom, pieces,
                { segs, edge, overlap: !!run.overlap }, bends.map(b => b.j)),
        };
    }

    // The rows a screen is on, one per side it carries.
    riggingRowsOf(layer) {
        return this._riggingKindsOf(layer).map(kind => this.riggingRow(layer, kind));
    }

    // A row's bars written back to its screens, each on the screen it starts
    // on. A screen whose edge is inside the wall keeps none.
    _riggingWriteRow(row, placed) {
        const parts = RiggingMath.distribute(row, placed);
        row.layers.forEach((m, i) => this._riggingWrite(m, row.kind, parts[i]));
        (row.inside || []).forEach(m => this._riggingWrite(m, row.kind, []));
    }

    // Every screen of a row: along the wall's edge and inside it.
    _riggingRowScreens(row) {
        return row.members || row.layers;
    }

    // A row's name: its screen, or its group when it runs across members.
    _riggingRowName(row) {
        const all = this._riggingRowScreens(row);
        if (all.length > 1) {
            const g = typeof this.getGroupOfLayer === 'function' ? this.getGroupOfLayer(all[0]) : null;
            if (g && g.name) return g.name;
            return _tList(all.map(l => l.name || `Screen ${l.id}`));
        }
        return all[0].name || `Screen ${all[0].id}`;
    }

    // ---- the log (2026-11-19 logging audit, phase 3) ---------------------

    // A row as the log says it: "Main Wall: 4 bars (2, 2, 2, 1) on 7 panels",
    // read as it stands now. A group is one wall, its bars along the
    // wall's edge: "CENTER group footer: 16 bars (1, 1, ... panels wide) on
    // 16 columns along the wall's bottom edge", the columns the edge runs
    // along.
    _riggingRowLogText(row) {
        const now = this.riggingRow(row.layers[0], row.kind);
        const sizes = (now.placed || []).map(b => b.size);
        const bars = sizes.length ? `${sizes.length} bars (${sizes.join(', ')} panels wide)` : 'no bars';
        if (this._riggingRowScreens(now).length > 1) {
            const cols = (now.segs || []).reduce((t, [a, b]) => t + b - a, 0);
            return `${this._riggingRowName(now)} group ${KIND_WORD[row.kind].toLowerCase()}: ${bars} on ${cols} columns`
                + ` along the wall's ${row.kind === 'footer' ? 'bottom' : 'top'} edge`;
        }
        return `${this._riggingRowName(row)} ${KIND_WORD[row.kind].toLowerCase()}: ` + bars
            + (Number.isFinite(now.width) ? ` on ${now.width} panels` : '');
    }

    _logRigging(action, details, msg, level = 'info') {
        sendClientLog(action, details, { area: 'rigging', level, msg });
    }

    // ---- the panel's buttons --------------------------------------------

    // The box at the end of the sizes: any other size, typed. Enter (or
    // leaving the box) adds it; one refused stays in the box to be fixed.
    _wireRiggingSizeBox() {
        const box = document.getElementById('rigging-size-other');
        if (!box) return;
        let refused = null;
        const add = () => {
            if (!box.value.trim()) { box.value = ''; return true; }
            const ok = this.addRiggingSize(box.value);
            refused = ok ? null : box.value;
            if (ok) box.value = '';
            return ok;
        };
        box.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (add()) box.blur(); else box.select();
        });
        box.addEventListener('change', () => {
            // (said once already: leaving the box lets it go)
            if (refused !== null && box.value === refused) { refused = null; box.value = ''; return; }
            if (!add()) { refused = null; box.value = ''; }
        });
    }

    // A size typed into the box: on the list and lit, in Auto and in Custom
    // alike. False when refused, said why.
    addRiggingSize(text) {
        const widest = Math.max(MAX_PANELS, ...this._riggingScreensInShow().map(l => this.riggingWallPanels(l)));
        const refuse = (reason) => {
            const why = lrdI18n.english(reason);
            this._logRigging('rigging_size_refused', { typed: String(text).slice(0, 40), why }, `Bar size "${String(text).slice(0, 40)}" not added: ${why}`, 'warn');
            this._toast(reason(), true, 5000);
            return false;
        };
        const { size, why } = RiggingMath.readSize(text, widest);
        if (why) return refuse(() => RiggingMath.readSize(text, widest).why);
        const custom = this._riggingToolNow() === 'custom';
        const screens = this._riggingScreens();
        if (!custom && !screens.length) return refuse(() => _t('Select a screen first, then add the size.'));
        if (size > 2) this._riggingMoreOpen = true;
        if (custom) this._riggingTypedSizes().add(size);
        // (one already lit stays lit)
        if (!custom && this._riggingSizesOf(this._riggingPrimary(screens)).includes(size)) this.refreshRiggingPanel();
        else this.toggleRiggingSize(size);
        return true;
    }

    toggleRiggingSize(size) {
        if (!Number.isInteger(size) || size < 1) return;
        // Custom: the one size the next click or drag lays.
        if (this._riggingToolNow() === 'custom') {
            this._riggingCustomSize = size;
            this._logRigging('rigging_custom_size', { size }, `Header/Footer Custom lays ${size}-panel bars`);
            this.refreshRiggingPanel();
            if (window.canvasRenderer) window.canvasRenderer.render();
            return;
        }
        const selected = this._riggingScreens();
        if (selected.length === 0) return;
        const next = new Set(this._riggingSizesOf(this._riggingPrimary(selected)));
        if (next.has(size)) { next.delete(size); this._riggingTypedSizes().delete(size); } else next.add(size);
        const sizes = [...next].sort((a, b) => a - b);
        // A curved group's row has one stock: a size picked on one of its
        // screens is picked for all of them (app-curve.js).
        const withRows = typeof this.riggingCurveRowMates === 'function' ? this.riggingCurveRowMates(selected) : selected;
        const screens = this._writableLayers(withRows);
        let misses;
        if (screens.length) {
            screens.forEach(l => { l.riggingSizes = [...sizes]; });
            // A plain wall's Auto bars are laid again from the sizes at once
            // (owner, 2026-11-18), in the same undo step.
            const relaid = this._riggingRelayLit(screens, sizes);
            misses = relaid.misses;
            const all = [...new Set([...screens, ...relaid.changed])];
            // The lit sizes are a curved screen's stock: its curve is laid
            // again from them in the background, and the sizes land with it
            // as one undo step (app-curve.js).
            const later = typeof this.riggingCurveRelayLater === 'function'
                && this.riggingCurveRelayLater(screens, 'Bar Sizes', all, { misses });
            if (!later) this.updateLayers(all, true, 'Bar Sizes');
            this._logRigging('rigging_sizes_set', {
                sizes, screens: screens.map(l => l.name), relaid: relaid.changed.length,
                ...(misses && misses.length ? { misses } : {}),
            }, `Bar sizes ${sizes.length ? sizes.join(', ') : 'none'} for ${screens.map(l => l.name).slice(0, 6).join(', ')}`
                + (relaid.changed.length ? `; Auto bars laid again on ${relaid.changed.length} screens` : '')
                + (misses && misses.length ? `; cannot cover ${misses.join(', ')}` : ''));
        }
        this.refreshRiggingPanel(misses && misses.length ? misses : undefined);
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    // A size lit or unlit lays Auto's bars again at once (owner,
    // 2026-11-18: "the same as on a curved wall") on every plain row of
    // `screens` that has bars: across a group's seams and around its
    // corners, the row's screens taking the sizes. A row laid by hand in
    // Custom, a curved one (its Curve lays it), a row with a locked screen,
    // a screen with a header and a footer, and a row with no bars yet are
    // left as they are; with no size lit nothing is laid. { changed,
    // misses }: the screens of the rows laid (or tried), and the rows the
    // sizes cannot cover (left as they were, and said as Auto says it).
    _riggingRelayLit(screens, sizes) {
        const changed = [];
        const misses = [];
        if (!sizes.length) return { changed, misses };
        const seen = new Set();
        for (const l of screens) {
            const side = this.riggingSideOf(l);
            if (side === 'both') continue;
            const row = this.riggingRow(l, side);
            if (seen.has(row.key)) continue;
            seen.add(row.key);
            if (row.custom || (!row.placed.length && !row.pieces.length)) continue;
            if (this._riggingRowScreens(row).some(m => this._layerLocked(m))) continue;
            if (typeof this.riggingCurveOn === 'function' && row.layers.some(m => this.riggingCurveOn(m))) continue;
            this._riggingRowScreens(row).forEach(m => { m.riggingSizes = [...sizes]; if (!changed.includes(m)) changed.push(m); });
            if (!this._riggingFitRow(row, sizes)) misses.push(this._riggingRowName(row));
        }
        return { changed, misses };
    }

    // The Auto / Custom switch as clicked (owner, 2026-11-18: the separate
    // Auto button is gone): Custom picks the way of working; Auto picks it
    // and lays the selected screens' bars from the lit sizes at once, and
    // picked again lays them again (applyAutoRigging: a group's row across
    // its seams, a curved wall's Curve). With nothing selected, or no size
    // lit, it only picks.
    pickRiggingTool(tool) {
        this.setRiggingTool(tool);
        if (tool !== 'custom' && this._riggingScreens().length
            && this._riggingSizesOf(this._riggingPrimary()).length) this.applyAutoRigging();
    }

    setRiggingTool(tool) {
        const next = tool === 'custom' ? 'custom' : 'auto';
        this._riggingGhost = null;
        if (this.project && this._riggingToolNow() !== next) {
            // Onto the project and every history entry, so no undo or redo
            // brings the other choice back and the next snapshot does not
            // count it as an edit; then to the server, which saves it with
            // the show.
            this.project.riggingTool = next;
            this._logRigging('rigging_mode_set', { tool: next }, `Header/Footer mode ${next === 'custom' ? 'Custom' : 'Auto'}`);
            (Array.isArray(this.history) ? this.history : []).forEach(entry => {
                if (entry && entry.project && typeof entry.project === 'object') entry.project.riggingTool = next;
            });
            fetch('/api/project/rigging-tool', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ tool: next }),
            }).catch(() => {});
        }
        if (next === 'custom' && !this.riggingSizeList().includes(this._riggingCustomSize)) {
            // Start on a size the person already lit, the largest.
            const lit = this._riggingSizesOf(this._riggingPrimary());
            this._riggingCustomSize = lit.length ? lit[lit.length - 1] : DEFAULT_CUSTOM_SIZE;
        }
        this.refreshRiggingPanel();
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    // Header or Footer for the selected screens (and the rest of their
    // groups): each screen's bars move to that side unchanged. A screen
    // with both, from an older show, waits for Keep Header or Keep Footer.
    // One undo step.
    setRiggingSide(side) {
        const kind = side === 'footer' ? 'footer' : 'header';
        this._riggingMode = kind;
        const selected = this._riggingScreens();
        if (selected.length === 0) { this.refreshRiggingPanel(); return; }
        const all = this._riggingWithGroups(selected);
        const both = all.filter(l => this.riggingSideOf(l) === 'both');
        const want = all.filter(l => !['both', kind].includes(this.riggingSideOf(l)));
        if (both.length) this._riggingSayBoth(both);
        const screens = this._writableLayers(want);
        if (screens.length) {
            let moved = false;
            screens.forEach(l => {
                const from = this.riggingSideOf(l);
                const placed = this.riggingPlaced(l, from);
                if (placed.length) moved = true;
                this._riggingWrite(l, from, []);
                this._riggingWrite(l, kind, placed);
            });
            this.updateLayers(screens, true, moved ? `Bars to ${KIND_WORD[kind]}` : `${KIND_WORD[kind]} Side`);
            this._logRigging('rigging_side_set', { side: kind, screens: screens.map(l => l.name), moved },
                `${KIND_WORD[kind]} for ${screens.map(l => l.name).slice(0, 6).join(', ')}${moved ? ', bars moved over' : ''}`);
        }
        if (both.length) {
            this._logRigging('rigging_side_refused', { side: kind, screens: both.map(l => l.name), why: 'header and footer both set' },
                `${KIND_WORD[kind]} not set on ${both.map(l => l.name).join(', ')}: it has a header and a footer, pick the side to keep first`, 'warn');
        }
        this.refreshRiggingPanel();
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    _riggingSayBoth(layers) {
        const names = _tList(layers.map(l => l.name || `Screen ${l.id}`));
        this._toast(layers.length === 1
            ? _t('{names} has a header and a footer. Pick the side to keep in the box on the left first.', { names })
            : _t('{names} have a header and a footer. Pick the side to keep in the box on the left first.', { names }), true, 6000);
    }

    // Keep Header / Keep Footer on a screen an older show left with both:
    // the other row goes. One undo step.
    keepRiggingSide(layerId, side) {
        const kind = side === 'footer' ? 'footer' : 'header';
        const layer = ((this.project && this.project.layers) || []).find(l => l.id === layerId);
        if (!layer || this.riggingSideOf(layer) !== 'both') return;
        if (this._lockedRefused([layer])) return;
        this._riggingWrite(layer, kind === 'header' ? 'footer' : 'header', []);
        layer.riggingSide = kind;
        this.updateLayers([layer], true, `Keep ${KIND_WORD[kind]}`);
        this.refreshRiggingPanel();
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    // Every screen in the show, on every canvas, selected - so one Auto or
    // Clear acts on all of them. (Cmd/Ctrl+A stops at the active canvas.)
    selectAllRiggingScreens() {
        const ids = this._riggingScreensInShow().map(l => l.id);
        if (ids.length === 0) return;
        const primaryId = this.currentLayer && ids.includes(this.currentLayer.id)
            ? this.currentLayer.id : ids[ids.length - 1];
        this.setSelectedLayersByIds(ids, primaryId);
        this.refreshRiggingPanel();
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    // The rows `screens` are on, each once, on each screen's side. A screen
    // with both sides is left out (it waits for Keep Header / Keep Footer)
    // and named. { rows, locked }: a row with a locked screen on it cannot
    // change half way, so it is held whole and its locked screens named.
    _riggingRowsToChange(screens) {
        const all = this._riggingWithGroups(screens);
        const both = all.filter(l => this.riggingSideOf(l) === 'both');
        if (both.length) this._riggingSayBoth(both);
        const rows = [];
        const seen = new Set();
        for (const l of all) {
            if (this.riggingSideOf(l) === 'both') continue;
            const row = this.riggingRow(l, this.riggingSideOf(l));
            if (seen.has(row.key)) continue;
            seen.add(row.key);
            rows.push(row);
        }
        const locked = [];
        const open = rows.filter(row => {
            const held = this._riggingRowScreens(row).filter(m => this._layerLocked(m));
            held.forEach(m => { if (!locked.includes(m)) locked.push(m); });
            return held.length === 0;
        });
        if (locked.length) this._showLockedError(locked);
        return open;
    }

    // Bars of the lit sizes, end to end across the row: every corner
    // along it takes its piece and each side between them is fitted on
    // its own (RiggingMath.fitAround), so no bar crosses a corner. A row
    // without corners fits exactly as it always did. Only along the wall's
    // edge (row.segs): a group's members standing over one another take
    // bars where their columns are the wall's outer edge, and each
    // stretch of that edge (a step or a gap breaks it) is fitted on its
    // own; a member whose edge is inside the wall keeps none. Each side of
    // a bend is fitted on its own too, so two bars meet there.
    _riggingFitRow(row, sizes) {
        const placed = RiggingMath.fitAround(row.width, sizes, row.spots || [], this._riggingRunSegs(row));
        if (!placed) return false;
        this._riggingWriteRow(row, placed);
        this._riggingRowScreens(row).forEach(m => {
            m.riggingCustom = false;
            const ats = (row.spots || []).filter(sp => sp.owner === m).map(sp => sp.at);
            if (ats.length) this._riggingSetCornerBars(m, ats, true);
        });
        return true;
    }

    // The stretches of a row a bar may run along: its edge's (row.segs), cut
    // at every seam that bends (row.bends).
    _riggingRunSegs(row) {
        const bends = (row && row.bends) || [];
        return bends.length ? RiggingMath.cutSegs(row.width, row.segs, bends.map(b => b.j)) : (row.segs || null);
    }

    applyAutoRigging() {
        const selected = this._riggingScreens();
        if (selected.length === 0) return;
        const misses = [];
        // The sizes lit in the panel are the ones Auto uses, for every
        // selected screen - not each screen's own last pick.
        const sizes = this._riggingSizesOf(this._riggingPrimary(selected));
        const rows = this._riggingRowsToChange(selected);
        if (rows.length === 0) { this.refreshRiggingPanel(); return; }
        const changed = [];
        const curved = [];
        rows.forEach(row => {
            this._riggingRowScreens(row).forEach(m => { m.riggingSizes = [...sizes]; if (!changed.includes(m)) changed.push(m); });
            // A curved screen's Auto lays its curve again, a curved group's
            // across the whole row (app-curve.js).
            if (typeof this.riggingCurveRowCurved === 'function' && this.riggingCurveRowCurved(row)) {
                // a row laid by hand goes back to the Curve's bars and angles
                this.riggingCurveHandOff(row.layers);
                curved.push(row.layers[0]);
                return;
            }
            // Across the wall's columns, whatever its rotation as it hangs, and
            // across every member of a group in line with it.
            if (!this._riggingFitRow(row, sizes)) misses.push(this._riggingRowName(row));
        });
        const kinds = new Set(rows.map(r => r.kind));
        const action = kinds.size === 1 ? `Auto ${KIND_WORD[rows[0].kind]} Bars` : 'Auto Bars';
        this._logRiggingAuto(action, rows, sizes, misses, curved);
        // With a curved screen among them, everything lands as one step
        // once its curve is worked out (app-curve.js).
        if (curved.length && this.riggingCurveRelayLater(curved, action, changed, { misses })) {
            this.refreshRiggingPanel();
            return;
        }
        this.updateLayers(changed, true, action);
        this.refreshRiggingPanel(misses);
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    // Auto's line: each row laid (its bars as they now stand), the rows the
    // sizes cannot cover, and the curved rows the Curve lays.
    _logRiggingAuto(action, rows, sizes, misses, curved, extra = {}) {
        const curvedIds = new Set((curved || []).map(l => l.id));
        const laid = rows.filter(r => !r.layers.some(l => curvedIds.has(l.id))
            && !(misses || []).includes(this._riggingRowName(r)));
        const said = laid.slice(0, 6).map(r => this._riggingRowLogText(r));
        this._logRigging('rigging_auto_bars', {
            action, sizes, rows: said, ...(misses && misses.length ? { misses } : {}),
            ...(curved && curved.length ? { curved: curved.map(l => l.name) } : {}), ...extra,
        }, `${action} with sizes ${(sizes || []).join(', ') || 'none'}: ${said.join('; ') || 'nothing laid'}`
            + (misses && misses.length ? `; the sizes cannot cover ${misses.join(', ')}` : '')
            + (curved && curved.length ? `; the Curve lays ${curved.map(l => l.name).join(', ')}` : '')
            + (extra.locked ? `; locked, left as they are: ${extra.locked.join(', ')}` : ''),
        misses && misses.length ? 'warn' : 'info');
    }

    // The warning box's Auto: every row that no longer fits, fitted again
    // with its first screen's own lit sizes, whatever is selected. One undo
    // step.
    fitMisfitRigging() {
        const misfits = this.riggingShownMisfits();
        if (misfits.length === 0) return;
        const misses = [];
        const changed = [];
        const locked = [];
        const curved = [];
        misfits.forEach(m => {
            const row = this.riggingRow(m.layers[0], m.kind);
            const held = this._riggingRowScreens(row).filter(l => this._layerLocked(l));
            if (held.length) { held.forEach(l => { if (!locked.includes(l)) locked.push(l); }); return; }
            if (typeof this.riggingCurveRowCurved === 'function' && this.riggingCurveRowCurved(row)) {
                this.riggingCurveHandOff(row.layers);
                curved.push(row.layers[0]);
                return;
            }
            if (!this._riggingFitRow(row, this._riggingSizesOf(row.layers[0]))) {
                misses.push(this._riggingRowName(row));
                return;
            }
            this._riggingRowScreens(row).forEach(l => { if (!changed.includes(l)) changed.push(l); });
        });
        if (locked.length) this._showLockedError(locked);
        this._logRiggingAuto('Auto Bars (fit what no longer fits)',
            misfits.map(m => this.riggingRow(m.layers[0], m.kind)),
            this._riggingSizesOf(misfits[0].layers[0]), misses, curved,
            locked.length ? { locked: locked.map(l => l.name) } : {});
        if (curved.length && this.riggingCurveRelayLater(curved, 'Auto Bars', changed, { misses })) {
            this.refreshRiggingPanel();
            return;
        }
        if (changed.length) this.updateLayers(changed, true, 'Auto Bars');
        this.refreshRiggingPanel(misses);
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    // Clear: every bar on the selected screens (and the rest of their
    // groups), whichever side.
    clearRiggingBars() {
        const withBars = this._riggingWithGroups(this._riggingScreens())
            .filter(l => KINDS.some(k => this.riggingBarsOf(l, k).length) || this.riggingCornerPiecesOf(l).length);
        if (withBars.length === 0) return;
        const screens = this._writableLayers(withBars);
        if (screens.length === 0) return;
        const kinds = new Set();
        const curved = screens.filter(l => typeof this.riggingCurveOn === 'function' && this.riggingCurveOn(l));
        screens.forEach(l => {
            const side = this.riggingSideOf(l);
            KINDS.forEach(k => {
                if (this.riggingBarsOf(l, k).length) kinds.add(k);
                this._riggingWrite(l, k, []);
            });
            l.riggingSide = side === 'footer' ? 'footer' : 'header';
            l.riggingCustom = false;
            // bars kept from before a Curve go too (app-curve.js)
            if (l.riggingCustomSaved) l.riggingCustomSaved = null;
            // The corner pieces come off with the bars.
            const laid = s3dCleanCorners(l.riggingCorners).filter(c => c.bar).map(c => c.at);
            if (laid.length) {
                this._riggingSetCornerBars(l, laid, false);
                kinds.add(side === 'footer' ? 'footer' : 'header');
            }
        });
        // A curve with its bars taken off is a curve no more: Clear turns it
        // off and the joints go back to flat, a curved group's screens back
        // in one straight line (app-curve.js riggingCurveOff).
        if (curved.length) this.riggingCurveOff(curved);
        const word = kinds.size === 1 ? `${KIND_WORD[[...kinds][0]]} ` : '';
        this.updateLayers(screens, true, `Clear ${word}Bars`);
        this._logRigging('rigging_bars_cleared', { screens: screens.map(l => l.name), curveOff: curved.length },
            `Clear ${word}Bars on ${screens.map(l => l.name).slice(0, 6).join(', ')}`
            + (curved.length ? `; Curve turned off on ${curved.length}` : ''));
        this._riggingPicked = null;
        this.refreshRiggingPanel();
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    // ---- the canvas gestures (canvas-input.js) ----------------------------
    //
    // Every gesture works on a ROW: it starts with riggingBeginDrag (the
    // row's lock is checked and its fields kept), writes the row live as
    // the mouse moves, and ends with riggingEndDrag, which saves the row as
    // one undo step or puts it back exactly as it was.

    _riggingFieldsOf(layers) {
        return layers.map(l => ({
            l, side: l.riggingSide, custom: l.riggingCustom, corners: l.riggingCorners,
            f: KINDS.map(k => [l[BAR_FIELD[k]], l[START_FIELD[k]]]),
        }));
    }

    riggingBeginDrag(layer, kind) {
        if (!layer) return null;
        const row = this.riggingRow(layer, kind);
        const locked = this._riggingRowScreens(row).filter(l => this._layerLocked(l));
        if (locked.length) { this._showLockedError(locked); return null; }
        // A curved screen takes Custom too: the Curve fits its angles to
        // the bars laid (app-curve.js), but not off a stacked wall's bar row.
        if (typeof this.riggingCurveRefusesHand === 'function' && this.riggingCurveRefusesHand(row.layers)) return null;
        // Pressing on one member presses on its group: the side and the
        // rows are the group's.
        const ids = this._riggingWithGroups([layer]).map(l => l.id);
        if (!ids.every(id => this.selectedLayerIds && this.selectedLayerIds.has(id))) {
            this.setSelectedLayersByIds(ids, layer.id);
        }
        const original = plain(row.placed);
        return { layerId: layer.id, row: row.kind, rowObj: row, original, placed: original,
                 kept: this._riggingFieldsOf(this._riggingRowScreens(row)), cornersWere: this._riggingCornerSig(row.layers) };
    }

    // Custom: a press on the panel `localPanel` of `layer` along its bar
    // edge. Lays one bar of the picked size there at once (the drag that
    // follows stretches it into a row of them).
    //
    // A GROUP IS ONE WALL (owner, 2026-12-01): bars go along its outer
    // edge only. A press where this screen's edge is inside the wall (a
    // member standing over another, its bottom on the wall for a footer)
    // lays nothing and says why.
    riggingBeginPlace(layer, kind, localPanel) {
        if (kind === 'both') { this._riggingSayBoth([layer]); return null; }
        const probe = this.riggingRow(layer, kind);
        const at = this.riggingOffsetIn(probe, layer) + localPanel;
        if (!this.riggingOnEdge(probe, layer, at)) {
            this._riggingSayInside(probe, layer);
            return null;
        }
        const d = this.riggingBeginDrag(layer, kind);
        if (!d) return null;
        const row = d.rowObj;
        d.kind = 'place';
        d.size = this.riggingCustomSize();
        d.from = at;
        this._riggingRowScreens(row).forEach(l => { l.riggingCustom = true; });
        this.riggingPreviewPlace(d, d.from);
        return d;
    }

    // A Custom press off the wall's edge: refused, said and logged.
    _riggingSayInside(row, layer) {
        const word = KIND_WORD[row.kind];
        const edge = row.kind === 'footer' ? 'bottom' : 'top';
        const name = layer.name || `Screen ${layer.id}`;
        const wall = this._riggingRowName(row);
        this._logRigging('rigging_bar_refused', { row: row.kind, layer: name, why: `inside the wall, off its ${edge} edge` },
            `${word} bar not laid on ${name}: its ${edge} is inside the ${wall} wall there, and ${row.kind} bars run along the wall's ${edge} edge`, 'warn');
        this._toast(row.kind === 'footer'
            ? _t('Footer bars run along the bottom edge of the {wall} wall. The bottom of {name} is inside the wall here.', { wall, name })
            : _t('Header bars run along the top edge of the {wall} wall. The top of {name} is inside the wall here.', { wall, name }), true, 6000);
    }

    // The laid corner pieces of `layers`, for telling a gesture changed them.
    _riggingCornerSig(layers) {
        return JSON.stringify((layers || []).map(l => s3dCleanCorners(l.riggingCorners).filter(c => c.bar).map(c => c.at)));
    }

    // What a Custom click or drag from row panel `from` to `to` lays:
    // bars of `size` on each side of any corner, and the pieces of the
    // corners it covers (RiggingMath.layAround). { adds, spots }.
    riggingCustomLay(row, from, to, size) {
        const spots = row.spots || [];
        const lay = RiggingMath.layAround(from, to, size, row.width, spots, this._riggingRunSegs(row));
        return { adds: lay.adds, spots: lay.corners.map(i => spots[i]) };
    }

    riggingPreviewPlace(d, runPanel) {
        const row = d.rowObj;
        const lay = this.riggingCustomLay(row, d.from, runPanel, d.size);
        d.adds = lay.adds;
        d.refused = !lay.adds.length && !lay.spots.length;
        d.cornerAdds = lay.spots.map(sp => sp.at);
        // A bar on a corner's panels makes way for the corner's piece.
        const pieces = lay.spots;
        const kept = pieces.length
            ? d.original.filter(b => !pieces.some(p => b.start < p.start + p.size && p.start < b.start + b.size))
            : d.original;
        d.placed = RiggingMath.placeBars(kept, d.adds);
        // The corners as the press found them, then the pieces this lays.
        d.kept.forEach(({ l, corners }) => {
            if (corners === undefined) delete l.riggingCorners;
            else l.riggingCorners = corners;
        });
        row.layers.forEach(m => {
            const ats = pieces.filter(p => p.owner === m).map(p => p.at);
            if (ats.length) this._riggingSetCornerBars(m, ats, true);
        });
        this._riggingWriteRow(row, d.placed);
    }

    riggingPreviewEdge(d, panels) {
        d.sizes = d.sizes || this.riggingSizeList();
        d.placed = RiggingMath.resizeEdgeAt(d.original, d.boundary, panels, d.sizes);
        this._riggingWriteRow(d.rowObj, d.placed);
    }

    // A bar dragged by its middle: past its neighbors, or in a custom row
    // (gaps allowed) along into the empty panels beside it.
    riggingPreviewMove(d, panels) {
        const row = d.rowObj;
        const room = row.custom ? { width: row.width, spots: row.spots || [], segs: this._riggingRunSegs(row) } : null;
        const moved = RiggingMath.moveInBlock(d.original, d.index, panels, room);
        d.placed = moved.placed;
        d.current = moved.index;
        this._riggingWriteRow(d.rowObj, d.placed);
    }

    _riggingPutBack(kept) {
        kept.forEach(({ l, side, custom, corners, f }) => {
            KINDS.forEach((k, i) => { l[BAR_FIELD[k]] = f[i][0]; l[START_FIELD[k]] = f[i][1]; });
            l.riggingSide = side;
            l.riggingCustom = custom;
            if (corners === undefined) delete l.riggingCorners;
            else l.riggingCorners = corners;
        });
    }

    // The gesture let go: saved as one undo step when it changed the row
    // (and `keep`), put back exactly as it was otherwise.
    riggingEndDrag(d, keep = true) {
        const cornersMoved = d.cornersWere !== undefined && this._riggingCornerSig(d.rowObj.layers) !== d.cornersWere;
        const changed = JSON.stringify(plain(d.placed)) !== JSON.stringify(d.original) || cornersMoved;
        const word = KIND_WORD[d.row];
        // A click whose bar fits nowhere on its side of a corner says so.
        if (keep && !changed && d.kind === 'place' && d.refused) {
            this._logRigging('rigging_bar_refused', { size: d.size, row: d.row, why: 'no room between the corner and the next corner or edge' },
                `${word} bar of ${d.size} panels not laid on ${this._riggingRowName(d.rowObj)}: it does not fit between the corner and the next corner or edge`, 'warn');
            const v = { bar: RiggingMath.sizeNoun(d.size) }, an = RiggingMath.sizeArticle(d.size) === 'An';
            this._toast((d.rowObj.bends || []).length
                ? (an ? _t('An {bar} does not fit between the corners, bends and edges here. Pick a smaller size.', v)
                    : _t('A {bar} does not fit between the corners, bends and edges here. Pick a smaller size.', v))
                : (an ? _t('An {bar} does not fit between this corner and the next corner or edge. Pick a smaller size.', v)
                    : _t('A {bar} does not fit between this corner and the next corner or edge. Pick a smaller size.', v)), true, 5000);
        }
        // On a curved row, a bar across a joint set by hand to bend is
        // refused and the row put back (app-curve.js).
        const covers = keep && changed && ((typeof this.riggingCurveHandCovers === 'function'
            && this.riggingCurveHandCovers(d.rowObj.layers[0], d.placed))
            // ...and on a wall with bends, one across a bend (app-bends.js)
            || (typeof this.riggingBendCovers === 'function' && this.riggingBendCovers(d.rowObj, d.placed)));
        if (keep && changed && !covers) {
            const n = (d.adds || []).length + (cornersMoved ? 1 : 0);
            const action = d.kind === 'place' ? `Add ${word} Bar${n > 1 ? 's' : ''}`
                : d.kind === 'edge' ? `Resize ${word} Bar` : `Move ${word} Bar`;
            // a curved row is laid by hand now: its angles are fitted to
            // these bars, one undo step with the gesture (app-curve.js)
            const curved = typeof this.riggingCurveHandLaid === 'function' && this.riggingCurveHandLaid(d.rowObj.layers, action);
            if (!curved) this.updateLayers(this._riggingRowScreens(d.rowObj), true, action);
            this._logRigging('rigging_bar_laid', { action, row: this._riggingRowLogText(d.rowObj), curved: !!curved },
                `${action}: ${this._riggingRowLogText(d.rowObj)}${curved ? ', the Curve fits its angles to them' : ''}`);
        } else if (keep && changed && covers) {
            this._logRigging('rigging_bar_refused', { row: d.row, why: 'it would cross a seam set by hand to bend' },
                `${word} bar on ${this._riggingRowName(d.rowObj)} put back: it would cross a seam set by hand to bend`, 'warn');
            this._riggingPutBack(d.kept);
        } else {
            this._riggingPutBack(d.kept);
        }
        this.refreshRiggingPanel();
        if (window.canvasRenderer) window.canvasRenderer.render();
        return keep && changed && !covers;
    }

    // A click on a bar picks it: drawn lit, and Delete (or the right-click
    // menu's Remove Bar) takes it off.
    pickRiggingBar(hit) {
        this._riggingPicked = hit ? { layerId: hit.layerId, kind: hit.row === 'footer' ? 'footer' : 'header',
                                      start: hit.start, corner: hit.corner == null ? null : hit.corner } : null;
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    // Delete or Backspace on this tab (canvas-input.js; Matt, 2026-11-08):
    // the picked bar goes; with none picked, the selected screens' bars go,
    // as Clear takes them (both rows on an older show's screen with both),
    // one undo step, a locked screen named and left as it is. Never a
    // screen.
    riggingDeleteKey() {
        if (this._riggingPicked) return this.removePickedRiggingBar();
        this.clearRiggingBars();
        return true;
    }

    removePickedRiggingBar() {
        const p = this._riggingPicked;
        this._riggingPicked = null;
        const layer = p && ((this.project && this.project.layers) || []).find(l => l.id === p.layerId);
        if (!layer) return false;
        const row = this.riggingRow(layer, p.kind);
        const locked = this._riggingRowScreens(row).filter(l => this._layerLocked(l));
        if (locked.length) { this._showLockedError(locked); return false; }
        if (typeof this.riggingCurveRefusesHand === 'function' && this.riggingCurveRefusesHand(row.layers)) return false;
        const curvedRow = typeof this.riggingCurveOn === 'function' && row.layers.some(l => this.riggingCurveOn(l));
        if (p.corner != null) {
            // a curved wall's corner bars are its corners' (app-curve.js)
            if (curvedRow) {
                this._logRigging('rigging_bar_refused', { row: row.kind, why: 'a curved wall keeps its corner bars' },
                    `Corner bar on ${this._riggingRowName(row)} not removed: a curved wall keeps its corner bars`, 'warn');
                this._toast(_t('A curved wall keeps its corner bars. Take the corner off, or turn Curve off, to take one off.'), true, 6000);
                return false;
            }
            // A corner piece: off its corner, its panels left open.
            if (!this._riggingSetCornerBars(layer, [p.corner], false)) return false;
            row.layers.forEach(l => { l.riggingCustom = true; });
            this.updateLayers(row.layers, true, `Remove ${KIND_WORD[row.kind]} Bar`);
            this.refreshRiggingPanel();
            if (window.canvasRenderer) window.canvasRenderer.render();
            return true;
        }
        const at = this.riggingOffsetIn(row, layer) + p.start;
        const rest = row.placed.filter(b => !(b.owner === layer && b.start === at));
        if (rest.length === row.placed.length) return false;
        this._riggingWriteRow(row, plain(rest));
        // A row with a bar taken out has a gap: it is a custom row now (a
        // curved one has its angles fitted to the bars left).
        this._riggingRowScreens(row).forEach(l => { l.riggingCustom = true; });
        const action = `Remove ${KIND_WORD[row.kind]} Bar`;
        if (!(curvedRow && this.riggingCurveHandLaid(row.layers, action))) this.updateLayers(this._riggingRowScreens(row), true, action);
        this.refreshRiggingPanel();
        if (window.canvasRenderer) window.canvasRenderer.render();
        return true;
    }

    // Right-click on a bar in this view: "Remove Bar" (app-context-menu.js).
    _prepareRiggingBarMenu(x, y) {
        const r = window.canvasRenderer;
        if (!r || r.viewMode !== 'rigging' || !r.canvas || typeof r.riggingBarAt !== 'function') return null;
        if (document.elementFromPoint(x, y) !== r.canvas) return null;
        const rect = r.canvas.getBoundingClientRect();
        const hit = r.riggingBarAt(x - rect.left, y - rect.top);
        if (!hit) return null;
        this.pickRiggingBar(hit);
        return { label: _t('Remove Bar'), title: hit.corner != null ? _t('Take this corner bar off')
            : _t('Take this {size} bar off', { size: RiggingMath.sizeLow(hit.span) }) };
    }

    // ---- the panel --------------------------------------------------------

    // The buttons of the sizes past 6, before the box they are typed in.
    _drawRiggingAddedSizes() {
        const box = document.getElementById('rigging-size-other');
        const host = document.getElementById('rigging-size-extra');
        if (!box || !host) return;
        const added = this.riggingSizeList().filter(s => s > 6);
        const sig = added.join(',');
        if (host.dataset.added === sig) return;
        host.dataset.added = sig;
        host.querySelectorAll('[data-added]').forEach(b => b.remove());
        added.forEach(size => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn btn-secondary rigging-size-btn';
            b.dataset.size = String(size);
            b.dataset.added = '1';
            b.textContent = String(size);
            b.setAttribute('data-tooltip', _t('{n} wide, a size you added. Switched off and on no wall, it leaves the list.', { n: size }));
            host.insertBefore(b, box);
        });
    }

    // Redraws the panel from the current screen. `misses` names rows the
    // last Auto could not fit with the lit sizes.
    refreshRiggingPanel(misses) {
        const picker = document.getElementById('rigging-size-picker');
        if (!picker) return;
        this.refreshRiggingTotals();
        const screens = this._riggingScreens();
        const primary = this._riggingPrimary(screens);
        const side = primary ? this.riggingSideOf(primary) : (this._riggingMode === 'footer' ? 'footer' : 'header');
        const tool = this._riggingToolNow();
        const sizes = this._riggingSizesOf(primary);
        const lit = tool === 'custom' ? [this.riggingCustomSize()] : sizes;

        document.querySelectorAll('#rigging-mode-picker .rigging-mode-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.mode === side);
        });
        document.querySelectorAll('#rigging-tool-picker .rigging-tool-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.tool === tool);
        });
        this._drawRiggingAddedSizes();
        picker.querySelectorAll('.rigging-size-btn[data-size]').forEach(btn => {
            btn.classList.toggle('active', lit.includes(parseInt(btn.dataset.size, 10)));
        });
        const sizeLabel = document.getElementById('rigging-size-label');
        if (sizeLabel) sizeLabel.textContent = tool === 'custom' ? _t('Size to lay') : _t('Sizes Auto uses');
        // 3 and up show once the + is open, or at once when one of them is lit
        // (a lit size is never hidden).
        const extra = document.getElementById('rigging-size-extra');
        const more = document.getElementById('rigging-size-more');
        const open = !!this._riggingMoreOpen || lit.some(s => s >= 3);
        if (extra) extra.style.display = open ? 'flex' : 'none';
        if (more) {
            more.textContent = open ? '−' : '+';
            more.classList.toggle('active', open);
            more.setAttribute('aria-expanded', open ? 'true' : 'false');
        }

        const colorEl = document.getElementById('rigging-color');
        const colorHex = document.getElementById('rigging-color-hex');
        const color = (primary && primary.riggingColor) || DEFAULT_BAR_COLOR;
        if (colorEl) colorEl.value = color.toLowerCase();
        if (colorHex) colorHex.value = color.toUpperCase();
        const textEl = document.getElementById('rigging-text-color');
        const textHex = document.getElementById('rigging-text-color-hex');
        const textColor = (primary && primary.riggingTextColor) || DEFAULT_TEXT_COLOR;
        if (textEl) textEl.value = textColor.toLowerCase();
        if (textHex) textHex.value = textColor.toUpperCase();

        const clear = document.getElementById('rigging-clear-btn');
        const hint = document.getElementById('rigging-custom-hint');
        if (hint) {
            hint.style.display = tool === 'custom' ? '' : 'none';
            const own = this.riggingCustomSize();
            const v = { bar: RiggingMath.sizeNoun(own) }, an = RiggingMath.sizeArticle(own) === 'An';
            hint.textContent = side === 'footer'
                ? (an ? _t('Click in the bar strip below a wall to drop an {bar}, or drag along it to lay a row. Click a bar and press Delete to take it off.', v)
                    : _t('Click in the bar strip below a wall to drop a {bar}, or drag along it to lay a row. Click a bar and press Delete to take it off.', v))
                : (an ? _t('Click in the bar strip above a wall to drop an {bar}, or drag along it to lay a row. Click a bar and press Delete to take it off.', v)
                    : _t('Click in the bar strip above a wall to drop a {bar}, or drag along it to lay a row. Click a bar and press Delete to take it off.', v));
        }
        if (clear) clear.disabled = !this._riggingWithGroups(screens).some(l => KINDS.some(k => this.riggingBarsOf(l, k).length)
            || this.riggingCornerPiecesOf(l).length);
        if (typeof this.refreshRiggingCurve === 'function') this.refreshRiggingCurve();
        if (typeof this.refreshRiggingCorners === 'function') this.refreshRiggingCorners();
        if (typeof this.refreshRiggingBends === 'function') this.refreshRiggingBends();

        const status = document.getElementById('rigging-status');
        if (!status) return;
        // Blank unless the last Auto could not make a row's width: the
        // panel shows the totals and nothing else.
        status.textContent = misses && misses.length
            ? _t('No exact fit with these sizes: {names}', { names: misses.join(', ') }) : '';
    }

    // Every screen in the show, for Select All Screens.
    _riggingScreensInShow() {
        const layers = (this.project && this.project.layers) || [];
        return layers.filter(l => (l.type || 'screen') === 'screen');
    }

    // The wall's real width in panels: what an Auto row has to cover. Its
    // columns, whatever its rotation as it hangs (RiggingMath.wallPanels).
    riggingWallPanels(layer) {
        return layer ? RiggingMath.wallPanels(layer.columns) : 0;
    }

    // How the screen hangs: its Show Look rotation, 0, 90, 180 or 270
    // (owner, 2026-12-05: the Header/Footer tab draws each screen as it
    // hangs, like Data and Power; a screen never set on its own follows
    // its Pixel Map rotation, so this is that). It turns only the picture.
    // The bars stay on the wall's own columns, and on the Header/Footer
    // tab they turn with the picture, so each bar stays by the cabinets it
    // is under on the wall (canvas-rigging.js).
    riggingTurn(layer) {
        const r = window.canvasRenderer;
        if (r && typeof r.showLookTurnDeg === 'function') return r.showLookTurnDeg(layer);
        const deg = (((Number(layer && layer.rotation) || 0) % 360) + 360) % 360;
        return deg === 90 || deg === 180 || deg === 270 ? deg : 0;
    }

    riggingTurned(layer) {
        return this.riggingTurn(layer) !== 0;
    }

    // The side of the picture one of the wall's own sides lands on once the
    // picture is turned: 'top', 'right', 'bottom' or 'left'. Turned 90
    // (clockwise) the wall's top is on the right of the picture.
    riggingPictureSide(layer, side) {
        const order = ['top', 'right', 'bottom', 'left'];
        const i = order.indexOf(side);
        return i < 0 ? side : order[(i + this.riggingTurn(layer) / 90) % 4];
    }

    // The wall's columns in its own pixels from its left edge, as built:
    // { lefts, widths, total, full }, `full` one whole panel. A half column
    // is half as wide; the bars still come in whole panels.
    riggingColumns(layer) {
        const cols = new Map();
        let minX = Infinity, maxX = -Infinity;
        for (const p of (layer && Array.isArray(layer.panels) ? layer.panels : [])) {
            const x = Number(p.x) || 0, w = Number(p.width) || 0, c = Number(p.col) || 0;
            minX = Math.min(minX, x); maxX = Math.max(maxX, x + w);
            const s = cols.get(c) || [Infinity, -Infinity];
            cols.set(c, [Math.min(s[0], x), Math.max(s[1], x + w)]);
        }
        const keys = [...cols.keys()].sort((a, b) => a - b);
        let full = Number(layer && layer.cabinet_width) || 0;
        if (!keys.length) {
            const n = this.riggingWallPanels(layer);
            full = full || 1;
            return { lefts: [...Array(n).keys()].map(i => i * full), widths: new Array(n).fill(full), total: n * full, full };
        }
        const widths = keys.map(c => cols.get(c)[1] - cols.get(c)[0]);
        return {
            lefts: keys.map(c => cols.get(c)[0] - minX),
            widths,
            total: maxX - minX,
            full: full || Math.max(...widths),
        };
    }

    // Where a bar `size` panels long that starts on the wall's panel
    // `start` stands, in the wall's own pixels from its left edge:
    // [x0, x1]. A bar is always its full stock length (owner, 2026-11-10):
    // over a half column it hangs past the wall, never cut to the panels.
    // It lines up with the left edge of its first panel, except one that
    // starts on a half column at the wall's left end, which lines up with
    // the right edge of its last panel and hangs off the left. Off the
    // wall (a neighbor's panels, or past the end) a panel is a whole one.
    riggingBarSpan(cols, start, size) {
        const n = cols.widths.length;
        const len = size * cols.full;
        if (start === 0 && n > 0 && size <= n && cols.widths[0] < cols.full - 1e-6) {
            const last = size - 1;
            const x1 = cols.lefts[last] + cols.widths[last];
            return [x1 - len, x1];
        }
        const x0 = start < 0 ? start * cols.full
            : start >= n ? cols.total + (start - n) * cols.full : cols.lefts[start];
        return [x0, x0 + len];
    }

    // The bars on a screen that hang past its wall because a half column
    // is under them (riggingBarSpan): [{ kind, size, corner, side, mm }],
    // `side` 'left' or 'right' as the wall is built. Only a bar on the
    // wall's own panels counts: one running whole panels past the edge is
    // a row that no longer fits (riggingMisfits).
    riggingOverhangs(layer) {
        if (!layer || (layer.type || 'screen') !== 'screen') return [];
        const cols = this.riggingColumns(layer);
        const n = cols.widths.length;
        if (!n || cols.widths.every(w => Math.abs(w - cols.full) < 1e-6)) return [];
        const mmPerPx = (Number(layer.panel_width_mm) || 500) / (cols.full || 1);
        const out = [];
        for (const kind of this._riggingKindsOf(layer)) {
            for (const b of this.riggingSliceOf(layer, kind)) {
                if (!b.own || b.start < 0 || b.start + b.size > n) continue;
                const [x0, x1] = this.riggingBarSpan(cols, b.start, b.size);
                const base = { kind, size: b.size, corner: b.corner != null };
                if (x0 < -1e-6) out.push({ ...base, side: 'left', mm: -x0 * mmPerPx });
                if (x1 > cols.total + 1e-6) out.push({ ...base, side: 'right', mm: (x1 - cols.total) * mmPerPx });
            }
        }
        return out;
    }

    // "SL: the footer double at the right end hangs 250 mm past the wall."
    riggingOverhangLine(layer, o) {
        const bar = o.corner ? _t('corner bar') : RiggingMath.sizeNoun(o.size);
        const metric = typeof this.cableUnit === 'function' && this.cableUnit() === 'm';
        const length = formatSmall(o.mm / 1000, metric ? 'metric' : 'imperial');
        const name = (layer && layer.name) || `Screen ${layer && layer.id}`;
        const v = { name, bar, length }, left = o.side === 'left';
        return o.kind === 'footer'
            ? (left ? _t('{name}: the footer {bar} at the left end hangs {length} past the wall.', v)
                : _t('{name}: the footer {bar} at the right end hangs {length} past the wall.', v))
            : (left ? _t('{name}: the header {bar} at the left end hangs {length} past the wall.', v)
                : _t('{name}: the header {bar} at the right end hangs {length} past the wall.', v));
    }

    // A show saved when a screen turned a quarter by its rotation as it hangs
    // laid its bars across its rows: as it opens, each such screen's Auto
    // row that no longer covers its columns is laid again along them with
    // its own lit sizes. A custom row is left as it is, and the tab's
    // no-longer-fit box names it (owner, 2026-11-10). Returns what to say,
    // '' when nothing changed.
    riggingRelayTurnedOnOpen() {
        const names = [];
        for (const l of this._riggingScreensInShow()) {
            const deg = this.riggingTurn(l);
            if (deg !== 90 && deg !== 270) continue;
            const side = this.riggingSideOf(l);
            if (side === 'both' || l.riggingCustom === true) continue;
            if (typeof this.riggingCurveOn === 'function' && this.riggingCurveOn(l)) continue;
            // a size past a quad lit in an older show was never used: the
            // bars stay as saved until Auto is pressed (the box offers it)
            if (this._riggingSizesOf(l).some(s => s > 4)) continue;
            const row = this.riggingRow(l, side);
            if (!row.problem || !row.placed.length) continue;
            if (this._riggingFitRow(row, this._riggingSizesOf(l))) names.push(l.name || `Screen ${l.id}`);
        }
        if (!names.length) return '';
        return _t("Header/Footer bars on {names} were laid again along the wall's columns. A rotation turns only the picture.", { names: _tList(names) });
    }

    // Every overhang on the screens the pull list counts, each a line.
    riggingShownOverhangLines() {
        const out = [];
        for (const l of this._pullScreens()) for (const o of this.riggingOverhangs(l)) out.push(this.riggingOverhangLine(l, o));
        return out;
    }

    // ---- bars that no longer fit -----------------------------------------

    _riggingMisfitOf(row) {
        const p = row.problem;
        const first = (row.placed[0] && row.placed[0].owner) || row.layers[0];
        return { layer: first, layers: this._riggingRowScreens(row), key: row.key, kind: row.kind, word: KIND_WORD[row.kind],
                 have: p.have, wall: p.wall, past: p.past, problem: p, name: this._riggingRowName(row) };
    }

    // The rows a screen is on that no longer fit:
    // [{ layer, layers, key, kind, word, have, wall, past, problem, name }].
    riggingMisfits(layer) {
        return this.riggingRowsOf(layer).filter(r => r.problem).map(r => this._riggingMisfitOf(r));
    }

    // The same across the show, each row once: the screens the pull list
    // counts, so a hidden screen, which does not count, does not warn.
    riggingShownMisfits() {
        const seen = new Set();
        const out = [];
        for (const l of this._pullScreens()) {
            for (const m of this.riggingMisfits(l)) {
                if (seen.has(m.key)) continue;
                seen.add(m.key);
                out.push(m);
            }
        }
        return out;
    }

    // "Main Wall: header bars cover 12 panels, the wall is 16."
    riggingMisfitLine(m, named = true) {
        const p = m.problem || { have: m.have, wall: m.wall };
        const footer = m.kind === 'footer', overlap = () => (footer ? _t('Footer bars overlap.') : _t('Header bars overlap.'));
        let said;
        if (p.inside) {
            said = footer ? _t('Footer bars sit inside the wall, off its bottom edge.') : _t('Header bars sit inside the wall, off its top edge.');
        } else if (p.corner) {
            said = footer ? _t('Footer bars cross a corner, where the corner bar goes.') : _t('Header bars cross a corner, where the corner bar goes.');
        } else if (p.bend) {
            said = footer ? _t('Footer bars cross a bend, where two bars have to meet.') : _t('Header bars cross a bend, where two bars have to meet.');
        } else if (p.custom) {
            said = !p.past ? overlap()
                : footer ? _tn("Footer bars run {n} panel past the wall's edge.", "Footer bars run {n} panels past the wall's edge.", p.past)
                    : _tn("Header bars run {n} panel past the wall's edge.", "Header bars run {n} panels past the wall's edge.", p.past);
        } else if (p.have !== p.wall) {
            const v = { have: p.have, wall: p.wall };
            said = footer ? _t('Footer bars cover {have} panels, the wall is {wall}.', v) : _t('Header bars cover {have} panels, the wall is {wall}.', v);
        } else {
            said = p.overlap ? overlap() : footer ? _t('Footer bars leave a gap.') : _t('Header bars leave a gap.');
        }
        if (!named) return said;
        // (only English takes a small letter after the name)
        const name = m.name || (m.layer && m.layer.name) || '';
        return `${name}: ${lrdI18n.lang() === 'en' ? said.charAt(0).toLowerCase() + said.slice(1) : said}`;
    }

    // One message for the toast and the exports, '' when every row fits.
    riggingFitWarning(misfits = this.riggingShownMisfits()) {
        if (!misfits.length) return '';
        const lines = misfits.slice(0, 4).map(m => this.riggingMisfitLine(m));
        if (misfits.length > 4) lines.push(_t('And {n} more.', { n: misfits.length - 4 }));
        return [_t('Header/Footer bars no longer fit.'), ...lines, _t('Press Auto on the Header/Footer tab to fit them.')].join(' ');
    }

    // After a commit (updateLayers): says so once when the edit left a row
    // of bars that no longer fits on a screen it touched, and redraws the
    // tab's box. A row that was already wrong says nothing new.
    // A row on a curved screen whose Curve is being laid again (app-curve.js
    // riggingCurveRelayLater) is checked when the Curve's bars land, in the
    // same step: until then it carries the bars from before the edit, about
    // to be replaced (QA, 2026-11-10: a corner moved on a curved footer said
    // the bars no longer fit, and a moment later the Curve laid bars that
    // did). What was said of it before is kept until then.
    riggingFitCheck(layers) {
        const misfits = this.riggingShownMisfits();
        const key = (m) => `${m.key}:${m.have}:${m.wall}:${m.past}`;
        const said = this._riggingFitSaid || new Set();
        const relaying = this._curveRelaying || new Set();
        const waits = (m) => m.layers.some(l => relaying.has(l.id));
        const touched = new Set((layers || []).map(l => l.id));
        const fresh = misfits.filter(m => !waits(m) && m.layers.some(l => touched.has(l.id)) && !said.has(key(m)));
        this._riggingFitSaid = new Set(misfits.filter(m => !waits(m) || said.has(key(m))).map(key));
        if (fresh.length && typeof this._toast === 'function') {
            // (a warning: the change it follows is made)
            this._toast(this.riggingFitWarning(fresh), true, 8000, { warns: true });
        }
        if (fresh.length) {
            const rows = lrdI18n.english(() => fresh.slice(0, 8).map(m => this.riggingMisfitLine(m)));
            this._logRigging('rigging_bars_no_longer_fit', { rows, offer: 'Auto' },
                `Header/Footer bars no longer fit: ${rows.slice(0, 4).join(' ')} Auto offered.`, 'warn');
        }
        this.refreshRiggingTotals();
    }

    // The screens on show an older file left with a header AND a footer.
    riggingBothScreens() {
        return this._pullScreens().filter(l => this.riggingSideOf(l) === 'both');
    }

    // The tab's warning box: the rows that no longer fit, with Auto for
    // them, and the screens with both a header and a footer, with Keep
    // Header and Keep Footer for each.
    _refreshRiggingFitBox() {
        const box = document.getElementById('rigging-fit-warning');
        const text = document.getElementById('rigging-fit-text');
        if (!box || !text) return;
        const misfits = this.riggingShownMisfits();
        const both = this.riggingBothScreens();
        // Bars that hang past a wall over its half column: said, never cut
        // (owner, 2026-11-10); there is nothing to press.
        const hang = this.riggingShownOverhangLines();
        box.style.display = misfits.length || both.length || hang.length ? '' : 'none';
        const hangPart = document.getElementById('rigging-overhang-section');
        const hangText = document.getElementById('rigging-overhang-text');
        if (hangPart) hangPart.style.display = hang.length ? '' : 'none';
        if (hangText) hangText.textContent = hang.slice(0, 6).concat(hang.length > 6 ? [_t('And {n} more.', { n: hang.length - 6 })] : []).join('\n');
        const fitPart = document.getElementById('rigging-fit-section');
        if (fitPart) fitPart.style.display = misfits.length ? '' : 'none';
        const lines = misfits.slice(0, 6).map(m => this.riggingMisfitLine(m));
        if (misfits.length > 6) lines.push(_t('And {n} more.', { n: misfits.length - 6 }));
        text.textContent = lines.join('\n');
        const bothPart = document.getElementById('rigging-both-section');
        const list = document.getElementById('rigging-both-list');
        if (bothPart) bothPart.style.display = both.length ? '' : 'none';
        if (list) {
            const sig = JSON.stringify(both.map(l => [l.id, l.name]));
            if (list.dataset.sig !== sig) {
                list.dataset.sig = sig;
                list.innerHTML = '';
                both.forEach(l => {
                    // One line per screen at any sidebar width: the name,
                    // then the two sides to keep, one word each (the box
                    // already says "Pick the side to keep").
                    const rowEl = document.createElement('div');
                    rowEl.className = 'rigging-both-row';
                    rowEl.style.cssText = 'margin-top: 6px;';
                    const name = document.createElement('div');
                    name.textContent = l.name || `Screen ${l.id}`;
                    name.style.cssText = 'margin-bottom: 3px; color: #ddd; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;';
                    const btns = document.createElement('div');
                    btns.style.cssText = 'display: flex; gap: 4px;';
                    for (const k of KINDS) {
                        const b = document.createElement('button');
                        b.type = 'button';
                        b.className = 'btn btn-secondary';
                        // The theme's button padding and size win over a
                        // plain inline style; these two must not, or the
                        // word does not fit the narrowest sidebar.
                        b.style.cssText = 'flex: 1 1 0; min-width: 0; white-space: nowrap; overflow: hidden;';
                        b.style.setProperty('padding', '3px 2px', 'important');
                        b.style.setProperty('font-size', '11px', 'important');
                        b.dataset.layerId = String(l.id);
                        b.dataset.keep = k;
                        b.textContent = _t(KIND_WORD[k]);
                        b.setAttribute('data-tooltip', k === 'header'
                            ? _t("Keep Header, keep this screen's header bars and take its footer bars off. A screen has bars on one side.")
                            : _t("Keep Footer, keep this screen's footer bars and take its header bars off. A screen has bars on one side."));
                        btns.appendChild(b);
                    }
                    rowEl.append(name, btns);
                    list.appendChild(rowEl);
                });
            }
        }
    }

    refreshRiggingTotals() {
        this._refreshRiggingFitBox();
        // The pull list's screens: hidden doesn't count (owner, 2026-11-06),
        // so the box and the pull list can never disagree. A bar across a
        // group's seam is stored on one member, so it is counted once.
        const screens = this._pullScreens();
        const fill = (kind, countId, listId) => {
            const count = document.getElementById(countId);
            const list = document.getElementById(listId);
            if (!count || !list) return;
            const { total, bySize } = RiggingMath.tally(screens.map(l => this.riggingBarsOf(l, kind)));
            const corners = this.riggingCornersBySize(screens, kind);
            const pieces = Object.values(corners).reduce((t, n) => t + n, 0);
            count.textContent = String(total + pieces);
            const lines = Object.keys(bySize).map(Number).sort((a, b) => b - a)
                .map(size => `${RiggingMath.sizeWord(size)}: ${bySize[size]}`);
            // each corner part its own line, 1 panel before 2
            Object.keys(corners).map(Number).sort((a, b) => a - b)
                .forEach(size => lines.push(`${RiggingMath.cornerWord(size)}: ${corners[size]}`));
            list.textContent = lines.join('\n');
        };
        fill('header', 'rigging-total-count', 'rigging-total-breakdown');
        fill('footer', 'rigging-footer-total-count', 'rigging-footer-total-breakdown');
    }

    // How many corner pieces `layers` carry on their `kind` side, each
    // counted on the screen whose corner it is.
    riggingCornerCount(layers, kind) {
        return Object.values(this.riggingCornersBySize(layers, kind)).reduce((t, n) => t + n, 0);
    }

    // The same by part, the panels each covers: { 1: n, 2: n }. A 1 panel
    // and a 2 panel corner bar are different parts (owner, 2026-11-10).
    riggingCornersBySize(layers, kind) {
        const by = {};
        for (const l of layers || []) {
            if (!this._riggingKindsOf(l).includes(kind)) continue;
            for (const pc of this.riggingCornerPiecesOf(l)) by[pc.size] = (by[pc.size] || 0) + 1;
        }
        return by;
    }

    // ---- the binder's Screens sheets --------------------------------------

    // The bars a screen's own sheet shows on one side: every bar of its row
    // over this screen, its own and a neighbor's that reaches across the
    // seam, in this screen's panels; `shared` marks one that crosses a seam.
    // [{ start, size, own, shared, owner }]
    //
    // Only over the columns where this screen is the wall's edge: a
    // group's member standing over another shows no bar where its edge is
    // inside the wall (owner, 2026-12-01). Side by side that is all its
    // columns, as always.
    riggingSliceOf(layer, kind) {
        const row = this.riggingRow(layer, kind);
        const k = row.layers.indexOf(layer);
        const o = this.riggingOffsetIn(row, layer);
        const n = k >= 0 ? row.panels[k] : 0;
        const mine = (b) => this._riggingBarOnEdgeOf(row, k, b);
        return row.placed
            .filter(b => b.owner === layer || mine(b))
            .map(b => ({ start: b.start - o, size: b.size, own: b.owner === layer, owner: b.owner,
                         shared: row.layers.length > 1 && (row.overlap
                             ? this._riggingBarCrosses(row, k, b)
                             : ((k > 0 && b.start < o) || (k < row.layers.length - 1 && b.start + b.size > o + n))) }))
            // its corner pieces, which never leave it, and the piece of a
            // corner on the seam with the screen beside it, which runs one
            // panel onto each (shared, counted on the screen on the left)
            .concat((row.pieces || []).filter(p => p.owner === layer || (p.seam && p.partner === layer))
                .map(p => ({ start: p.start - o, size: p.size, own: p.owner === layer, owner: p.owner,
                             shared: !!p.seam, corner: p.at })));
    }

    // Does a bar of the row stand over a column where member `k` is the
    // wall's edge? Side by side, any of its columns.
    _riggingBarOnEdgeOf(row, k, b) {
        if (k < 0) return false;
        if (!row.overlap) {
            const o = row.offsets[k], n = row.panels[k];
            return b.start < o + n && b.start + b.size > o;
        }
        for (let p = Math.max(0, b.start); p < Math.min(row.width, b.start + b.size); p++) if (row.edge[p] === k) return true;
        return false;
    }

    // Does a bar over member `k`'s edge run on over another member's?
    _riggingBarCrosses(row, k, b) {
        for (let p = Math.max(0, b.start); p < Math.min(row.width, b.start + b.size); p++) {
            if (row.edge[p] >= 0 && row.edge[p] !== k) return true;
        }
        return false;
    }

    // The bars across a seam that touch `layer`, for its sheet's note:
    // [{ kind, size, from, to }] ("a double runs from WALL-L onto WALL-R").
    riggingSharedBarsOf(layer) {
        const out = [];
        for (const kind of this._riggingKindsOf(layer)) {
            const row = this.riggingRow(layer, kind);
            if (row.layers.length < 2) continue;
            for (const b of row.placed) {
                const on = row.layers.filter((m, i) => this._riggingBarOnEdgeOf(row, i, b));
                if (on.length > 1 && on.includes(layer)) out.push({ kind, size: b.size, from: on[0], to: on[on.length - 1], owner: b.owner });
            }
        }
        return out;
    }

    // ---- copies --------------------------------------------------------------

    // The bar fields a copy of `layer` alone gets (Copy, Duplicate; Paste
    // takes the copy's: app-clipboard.js), or null when the screen's own
    // fields will do. A copy stands alone, out of the group, so of a row
    // that crosses a seam it keeps the bars over this screen, each cut at
    // its edges: the bar straddling the seam becomes the part of it over
    // this screen, a neighbor's bar reaching onto it included, so the copy
    // is covered edge to edge exactly as the screen is and nothing runs
    // past its edge (owner, 2026-11-08). Every other bar is kept as it is
    // (copies keep their bars, 2026-11-06).
    riggingCopyFields(layer) {
        const layers = (this.project && this.project.layers) || [];
        if (!layer || !layers.includes(layer) || (layer.type || 'screen') !== 'screen') return null;
        let out = null;
        for (const kind of this._riggingKindsOf(layer)) {
            const row = this.riggingRow(layer, kind);
            if (row.layers.length < 2) continue;
            const k = row.layers.indexOf(layer);
            // a screen whose edge is inside the wall carries no bars
            if (k < 0) continue;
            const { bars, starts } = RiggingMath.storeOf(RiggingMath.clipTo(row.placed, row.offsets[k], row.panels[k]));
            out = out || {};
            out[BAR_FIELD[kind]] = bars;
            out[START_FIELD[kind]] = starts;
        }
        // nor the bend on it (app-bends.js), nor the corner: the copy has
        // nothing beside it to fold onto
        const bends = typeof this.riggingBendsAlone === 'function' ? this.riggingBendsAlone(layer) : null;
        if (bends) {
            out = out || {};
            out.riggingBends = bends;
        }
        const seam = this.riggingSeamCornerOf(layer);
        if (seam) {
            out = out || {};
            out.riggingCorners = s3dCleanCorners(layer.riggingCorners).filter(c => c.at !== seam.at);
        }
        return out;
    }

    // ---- the 3D stage ---------------------------------------------------------

    // The bars that stand over a screen on the 3D stage (app-stage3d.js
    // s3dBarRows), one entry per side it carries: the bars of its row over
    // it, a shown neighbor's across a seam too, in its own panels.
    // [{ row, bars: [{ start, size }], end, fits }]; `end` when the screen
    // is the last of its row, so a bar past the row's end stands past its
    // last column.
    //
    // Where a group's members stand over one another (row.overlap), each
    // stands only the bars over the columns where it is the wall's edge
    // (`cols`, its own columns), and a member whose edge is inside the wall
    // stands none of its neighbors' (owner, 2026-12-01).
    riggingStageSlices(layer) {
        return this.riggingRowsOf(layer).map(row => {
            const k = row.layers.indexOf(layer);
            const o = this.riggingOffsetIn(row, layer);
            const n = k >= 0 ? row.panels[k] : 0;
            const end = k >= 0 && k === row.layers.length - 1;
            const over = (b) => (row.overlap ? this._riggingBarOnEdgeOf(row, k, b) : b.start < o + n && b.start + b.size > o)
                || (end && b.start >= o + n);
            const bars = row.placed
                .filter(b => (row.overlap && b.owner === layer)
                    || ((b.owner === layer || b.owner.visible !== false) && over(b)))
                .map(b => ({ start: b.start - o, size: b.size }))
                // its corner pieces, folded with the panels (s3dBarRows); a
                // seam corner's piece stands half on each screen, each half
                // on its own side of the fold
                .concat((row.pieces || []).filter(p => p.owner === layer || (p.seam && p.partner === layer))
                    .map(p => ({ start: p.start - o, size: p.size, corner: true })))
                .sort((a, b) => a.start - b.start);
            const out = { row: row.kind, bars, end, fits: !row.problem };
            if (row.overlap) {
                const cols = new Set();
                for (let p = 0; p < row.width; p++) if (k >= 0 && row.edge[p] === k) cols.add(p - o);
                // its own bars stand where they are stored, even off the
                // edge (a row that no longer fits), never over a column
                // where another member is the edge
                for (const b of row.placed) {
                    if (b.owner !== layer) continue;
                    for (let p = b.start; p < b.start + b.size; p++) {
                        if (k < 0 || !(row.edge[p] >= 0) || row.edge[p] === k) cols.add(p - o);
                    }
                }
                out.cols = [...cols].sort((a, b) => a - b);
            }
            return out;
        }).filter(s => s.bars.length);
    }

    // ---- the pull list ------------------------------------------------------

    // One pull-list row per bar size and row (header or footer) on a screen:
    // the screen's own line in its position, merged into the show totals
    // like any other gear. `side: 'rigging'` keeps it off the Power and Data
    // cable lists (the binder's pull sheet prints it under its own Header
    // bars and Footer bars tables). A bar across a group's seam is listed on
    // the screen it starts on, once. A row of bars that no longer fits keeps
    // its quantities, marked on the label every table prints and with the
    // figures in the notes, so what it asks for is never taken as right.
    riggingPullRows(layer) {
        const rows = [];
        const name = (layer && layer.name) || '';
        const misfits = this.riggingMisfits(layer);
        for (const kind of KINDS) {
            const miss = misfits.find(m => m.kind === kind);
            const bySize = RiggingMath.tally([this.riggingBarsOf(layer, kind)]).bySize;
            const corners = this.riggingCornersBySize([layer], kind);
            const parts = Object.keys(bySize).map(Number).sort((a, b) => b - a)
                .map(size => [this.pullType(() => RiggingMath.barName(size, kind)), bySize[size]]);
            // each corner part its own line, 1 panel before 2
            Object.keys(corners).map(Number).sort((a, b) => a - b)
                .forEach(size => parts.push([this.pullType(() => RiggingMath.cornerName(size, kind)), corners[size]]));
            parts.forEach(([type, qty]) => rows.push({
                type, length: 'EA', qty,
                label: miss ? _t('{name} (bars no longer fit)', { name }) : name,
                notes: miss ? `${this.riggingMisfitLine(miss, false)} ${_t('Press Auto on the Header/Footer tab.')}` : '',
                side: 'rigging',
            }));
        }
        return rows;
    }
}

for (const k of Object.getOwnPropertyNames(_Rigging.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Rigging.prototype, k));
    }
}
