// canvas.js mixin: The header/footer pass: the bars drawn above (header) and below (footer) a wall in the Header/Footer view.
// Classic script. Loads after canvas.js (which declares class CanvasRenderer)
// and before main.js; every method here lands on CanvasRenderer.prototype by
// name, so a name defined in two canvas-*.js files is a silent overwrite -
// tests/test_js_modules.py fails on that.
// The live Header/Footer view's floor at any zoom, in screen pixels: the
// bar strip's height, the gap between it and the wall, its numbers, and how
// far past the bars a Custom press still lays them.
const RIGGING_MIN_BAR_PX = 18;
const RIGGING_MIN_GAP_PX = 4;
const RIGGING_MIN_FONT_PX = 11;
const RIGGING_ZONE_PAD = 12;
// The angle at a seam that bends, on its tag: its size as a share of the bar
// strip's height, and the rows its tags may stand in before they shrink.
const RIGGING_TAG_SHARE = 0.42;
const RIGGING_TAG_ROWS = 2;

Object.assign(CanvasRenderer.prototype, {
    // Every bar, edge and strip the mouse can find is kept in its wall's
    // own frame (`f`: the inverse of the drawing transform, and `s`, screen
    // pixels per unit of that frame), so a wall whose picture is turned by
    // its rotation as it hangs is found where its bars are drawn: along its
    // real bottom (owner, 2026-11-10). x0..y1 stay the screen box around it.
    _riggingLocal(f, mouseX, mouseY) {
        const p = f.inv.transformPoint(new DOMPoint(mouseX, mouseY));
        return { x: p.x, y: p.y };
    },

    // The bar under a point on the canvas (canvas pixels), or null. The hit
    // carries its screen (the one it is stored on), its row ('header' or
    // 'footer'), its index on that screen, its index in the whole row
    // (runIndex: a row may cross a group's seam) and its start.
    riggingBarAt(mouseX, mouseY) {
        const hits = this._riggingHits || [];
        // A zoomed-out bar can be a few pixels tall: the grab area is never
        // thinner than this, centered on the bar.
        const MIN_GRAB = 18;
        for (let i = hits.length - 1; i >= 0; i--) {
            const h = hits[i];
            const p = this._riggingLocal(h.f, mouseX, mouseY);
            const pad = Math.max(0, (MIN_GRAB / h.f.s - (h.ly1 - h.ly0)) / 2);
            if (p.x >= h.lx0 && p.x <= h.lx1 && p.y >= h.ly0 - pad && p.y <= h.ly1 + pad) return h;
        }
        return null;
    },

    // The edge between two bars under a point, or null: within a few
    // pixels of the line they share, and the same grab height as a bar.
    // Checked before the bars, so the edge wins over the bar it borders.
    riggingEdgeAt(mouseX, mouseY) {
        const EDGE_GRAB = 6;
        const MIN_GRAB = 18;
        const edges = this._riggingEdges || [];
        for (let i = edges.length - 1; i >= 0; i--) {
            const e = edges[i];
            const p = this._riggingLocal(e.f, mouseX, mouseY);
            const pad = Math.max(0, (MIN_GRAB / e.f.s - (e.ly1 - e.ly0)) / 2);
            if (Math.abs(p.x - e.lx) <= EDGE_GRAB / e.f.s && p.y >= e.ly0 - pad && p.y <= e.ly1 + pad) return e;
        }
        return null;
    },

    // Custom: the strip where a screen's bars go under a point, with the
    // panel the point is over (the screen's own), or null. The strip runs
    // from the wall's edge out past the bars' outer edge (RIGGING_ZONE_PAD
    // on screen); the wall itself is never in it, so a press on the wall
    // selects the screen and drags as it does with Auto (owner,
    // 2026-11-08). A bar already in the strip is checked first (a press on
    // it picks or moves it), so a new bar over an old one is laid from the
    // band past the bars' outer edge or the gap at the wall. `kind` is
    // 'both' on a screen an older show left with a header and a footer.
    riggingZoneAt(mouseX, mouseY) {
        const zones = this._riggingZones || [];
        for (let i = zones.length - 1; i >= 0; i--) {
            const z = zones[i];
            const p = this._riggingLocal(z.f, mouseX, mouseY);
            if (p.x < z.lx0 || p.x > z.lx1 || p.y < z.ly0 || p.y > z.ly1) continue;
            const panel = Math.max(0, Math.min(z.panels - 1, this._riggingPanelAt(z.geo, p.x)));
            return { ...z, panel };
        }
        return null;
    },

    // The angle tag under a point: { layerId, key, j } of its seam, or null.
    riggingTagAt(mouseX, mouseY) {
        const tags = this._riggingTags || [];
        for (let i = tags.length - 1; i >= 0; i--) {
            const t = tags[i];
            const p = this._riggingLocal(t.f, mouseX, mouseY);
            const pad = 3 / t.f.s;
            if (p.x >= t.lx0 - pad && p.x <= t.lx1 + pad && p.y >= t.ly0 - pad && p.y <= t.ly1 + pad) return t;
        }
        return null;
    },

    // While Add angle waits for its click: the seam nearest a point on a wall
    // or its bar strip (app-bends.js riggingBendAt), or null off the walls.
    riggingSeamAt(mouseX, mouseY) {
        const app = window.app;
        const walls = this._riggingWalls || [];
        for (let i = walls.length - 1; i >= 0; i--) {
            const w = walls[i];
            const p = this._riggingLocal(w.f, mouseX, mouseY);
            if (p.x < w.lx0 || p.x > w.lx1 || p.y < w.ly0 || p.y > w.ly1) continue;
            const layer = app.project.layers.find(l => l.id === w.layerId);
            let edge = 0;
            for (let e = 1; e <= w.panels; e++) {
                if (Math.abs(this._riggingEdgeX(w.geo, e) - p.x) < Math.abs(this._riggingEdgeX(w.geo, edge) - p.x)) edge = e;
            }
            return layer ? app.riggingBendAt(layer, edge) : null;
        }
        return null;
    },

    // The panel of a zone's ROW under a canvas point (may run onto a
    // neighbor in a group's row, or past either end: the caller clamps).
    riggingZoneRowPanel(zone, mouseX, mouseY) {
        const p = this._riggingLocal(zone.f, mouseX, mouseY == null ? 0 : mouseY);
        return zone.offset + this._riggingPanelAt(zone.geo, p.x);
    },

    // The wall's panel under x (in its own frame): the column x falls in,
    // a half column as wide as it is; off the wall, whole panels on.
    _riggingPanelAt(geo, x) {
        const rel = (x - geo.x) / geo.k;
        const { lefts, widths, total, full } = geo.cols;
        const n = widths.length;
        if (rel < 0) return Math.floor(rel / full);
        if (rel >= total) return n + Math.floor((rel - total) / full);
        for (let i = n - 1; i >= 0; i--) if (rel >= lefts[i]) return i;
        return 0;
    },

    // Where a bar stands in the wall's own frame (canvas units):
    // { x, w }. `start` is the wall's own panel (a row's panel less this
    // wall's offset in it); app-rigging riggingBarSpan says where.
    _riggingSpan(geo, start, size) {
        const [a, b] = window.app.riggingBarSpan(geo.cols, start, size);
        return { x: geo.x + a * geo.k, w: (b - a) * geo.k };
    },

    // The x of the wall's own panel edge `p` (0 its left edge), whole
    // panels off the wall.
    _riggingEdgeX(geo, p) {
        const { lefts, widths, total, full } = geo.cols;
        const n = widths.length;
        const rel = p <= 0 ? p * full : p >= n ? total + (p - n) * full : lefts[p];
        return geo.x + rel * geo.k;
    },

    // The header row above the wall and the footer row below it (only the
    // screen's own side; both on an older show that has both). Each bar is
    // drawn by the screen it is stored on (the one it starts on), at its
    // place in the row, so a bar across a group's seam runs on over the
    // neighbor. Called inside the layer's show-position translate, so the
    // footprint from getLayerFootprintInActiveView is where the wall sits.
    //
    // riggingSolo (the binder's sheet of one screen): the screen draws every
    // bar of its row over it, its neighbor's too, and the part of a bar
    // that carries on over a neighbor is drawn as a dashed outline, so the
    // crew sees it continues there.
    renderRiggingBars(layer) {
        const app = window.app;
        if (!app || typeof app.riggingRowsOf !== 'function') return;
        // Text and image layers carry no bars.
        if ((layer.type || 'screen') !== 'screen') return;
        const interactive = !this.exportMode && this.viewMode === 'rigging';
        const solo = !!this.riggingSolo;
        const side = app.riggingSideOf(layer);
        const rows = app.riggingRowsOf(layer);
        const shows = (row) => (solo ? app.riggingSliceOf(layer, row.kind).length > 0
            : row.placed.some(b => b.owner === layer) || (row.pieces || []).some(p => p.owner === layer));
        const bent = this._riggingBentOf(layer);
        if (!interactive && !rows.some(shows) && !bent) return;

        // The wall as built, unturned: its own columns along its own bottom.
        // A rotation turns only the picture (owner, 2026-11-10),
        // so the bars are drawn in the wall's own frame and turned with the
        // picture about its middle: each bar stays by the cabinets it is
        // under on the wall, and the numbers stay upright.
        const raw = this.getLayerBoundsInActiveView(layer);
        const box = { x: raw.x, y: raw.y, width: raw.width, height: raw.height };
        const deg = this._soloTurn(layer, typeof app.riggingTurn === 'function' ? app.riggingTurn(layer) : 0);
        const wall = app.riggingWallPanels(layer);
        const cols = app.riggingColumns(layer);
        // the wall's columns in this frame: a half column half as wide
        const geo = { x: box.x, cols, k: cols.total > 0 ? box.width / cols.total : 1 };
        const unit = cols.full * geo.k;            // one whole panel
        const ctx = this.ctx;
        // The screen's own colors (black bar, white text unless changed). A
        // printed page (the binder's printer palette) is always a white bar
        // with black text, so it costs no ink and stays readable.
        const hex = /^#[0-9a-f]{6}$/i;
        let fill = hex.test(layer.riggingColor || '') ? layer.riggingColor : '#000000';
        let textColor = hex.test(layer.riggingTextColor || '') ? layer.riggingTextColor : '#ffffff';
        if (this.printerMode) { fill = '#ffffff'; textColor = PRINTER_INK; }
        const style = { fill, textColor };

        ctx.save();
        const upright = { keep: this._keepTextUpright, rad: this._activeRotationRad };
        if (deg) {
            const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
            ctx.translate(cx, cy);
            ctx.rotate(deg * Math.PI / 180);
            ctx.translate(-cx, -cy);
            // the bar numbers stand upright unless the screen's "Turn
            // labels with the screen" checkbox is on (canvas.js
            // _layerLabelsUpright)
            this._keepTextUpright = !layer.rotateLabels;
            this._activeRotationRad = deg * Math.PI / 180;
        }
        // The binder's sheet leaves a fixed strip above and below the wall
        // (in sheet units); it sets riggingTopRoom / riggingBottomRoom to
        // those strips in canvas units so the bars fit whatever the zoom,
        // or riggingSideRooms ({ top, right, bottom, left }), when a
        // turned picture puts the bars beside the wall.
        const fit = (room, baseH) => {
            let gap = 6;
            let h = baseH;
            if (Number.isFinite(room)) {
                gap = Math.min(gap, room * 0.1);
                h = Math.min(h, Math.max(8, room - gap));
            }
            return { gap, h };
        };
        // A picture of the raster (PNG export) ends at the raster's edges: a
        // wall too near one takes its bars over its own edge row instead of
        // losing them off the image.
        const clipToRaster = this.exportMode && !this.ignoreRasterBounds && !deg;
        const m = ctx.getTransform();
        // What the mouse reads in this wall's own frame (canvas-rigging
        // _riggingLocal): the inverse of the drawing, and screen pixels per
        // unit of it.
        const f = { inv: m.inverse(), s: Math.hypot(m.a, m.b) || 1 };
        // On this tab the bars stay readable however far out the view is
        // zoomed (owner, 2026-11-08: "bars are thin when zoomed out"): the
        // strip is never shorter than RIGGING_MIN_BAR_PX on screen, nor
        // its numbers smaller than RIGGING_MIN_FONT_PX. Only the live view:
        // the binder, an export and the 3D stage draw the real sizes.
        const perPx = 1 / f.s;     // canvas units per screen pixel
        const lift = interactive && !solo;
        style.minFont = lift ? RIGGING_MIN_FONT_PX * perPx : 10;
        style.line = lift ? perPx : 0;
        for (const row of rows) {
            // One height along a row that crosses a seam: the shortest
            // member's, so the bars line up.
            const minH = row.layers.length > 1
                ? Math.min(...row.layers.map(l => app._riggingRect(l).h)) : box.height;
            const baseH = Math.max(36, Math.min(96, minH * 0.18));
            const header = row.kind === 'header';
            const sides = this.riggingSideRooms;
            const room = sides ? sides[app.riggingPictureSide(layer, header ? 'top' : 'bottom')]
                : (header ? this.riggingTopRoom : this.riggingBottomRoom);
            let { gap, h } = fit(room, baseH);
            if (lift && !Number.isFinite(room)) {
                h = Math.max(h, RIGGING_MIN_BAR_PX * perPx);
                gap = Math.max(gap, RIGGING_MIN_GAP_PX * perPx);
            }
            let top = header ? box.y - gap - h : box.y + box.height + gap;
            if (clipToRaster && header && top < 0) top = 0;
            if (clipToRaster && !header && Number.isFinite(this.rasterHeight) && top + h > this.rasterHeight) {
                top = Math.max(0, this.rasterHeight - h);
            }
            if (interactive && this._riggingZones) {
                // The bar strip, from the wall's edge out past the bars:
                // where a Custom click or drag lays bars. Never the wall.
                const inner = header ? box.y : box.y + box.height;
                const outer = (header ? top : top + h) + (header ? -1 : 1) * RIGGING_ZONE_PAD / f.s;
                this._riggingZones.push({
                    layerId: layer.id, kind: side === 'both' ? 'both' : row.kind, rowKey: row.key,
                    offset: app.riggingOffsetIn(row, layer), rowWidth: row.width, panels: wall, f, geo,
                    lx0: box.x, lx1: box.x + box.width, ly0: Math.min(inner, outer), ly1: Math.max(inner, outer),
                    ...this._riggingScreenBox(m, box.x, Math.min(inner, outer), box.x + box.width, Math.max(inner, outer)),
                    unitPx: unit * f.s || 1, dir: m.a < 0 ? -1 : 1,
                });
            }
            if (shows(row)) this._drawRiggingRow(layer, row, box, top, h, style, geo, solo, f);
            if (bent && bent.row.kind === row.kind) {
                const tags = this.riggingTagRooms;
                this._drawRiggingAngles(layer, bent, { box, top, h, gap, header, geo, f, m, solo, clip: clipToRaster, lift,
                    room: tags ? tags[app.riggingPictureSide(layer, header ? 'top' : 'bottom')] : Infinity });
            }
            if (interactive) this._drawRiggingSeam(layer, { box, top, h, header, geo, f, panels: wall });
            if (interactive) this._drawRiggingGhost(layer, row, top, h, style, geo);
        }
        this._keepTextUpright = upright.keep;
        this._activeRotationRad = upright.rad;
        ctx.restore();
    },

    // The screen box (canvas pixels) round a rectangle of the wall's own
    // frame drawn through `m`: { x0, x1, y0, y1 }.
    _riggingScreenBox(m, ax, ay, bx, by) {
        const pts = [[ax, ay], [bx, ay], [bx, by], [ax, by]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
        const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
        return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    },

    // One row of bars, and the mouse's view of it. A panel of bar is a
    // panel of wall: a row that no longer fits its wall stops short of it
    // or runs past it at its true width, never stretched to look as if it
    // fits, and is marked.
    //
    // A bar is drawn at its full stock length in this wall's own frame
    // (`geo`, _riggingSpan): over a half column it hangs past the wall
    // (owner, 2026-11-10). `f` is what the mouse reads (renderRiggingBars).
    _drawRiggingRow(layer, row, box, top, barH, style, geo, solo, f) {
        const ctx = this.ctx;
        const app = window.app;
        const k = row.layers.indexOf(layer);
        // a member whose edge is inside a group's wall (row.inside) is in
        // the row with no bars of its own (app-rigging riggingOffsetIn)
        const off = app.riggingOffsetIn(row, layer);
        const last = row.layers.length - 1;
        const unit = geo.cols.full * geo.k;        // one whole panel
        const crossing = solo && row.layers.length > 1;
        // its sheet: its own bars, and its neighbors' over the columns
        // where it is the wall's edge (app-rigging _riggingBarOnEdgeOf)
        const list = crossing
            ? row.placed.filter(b => b.owner === layer || app._riggingBarOnEdgeOf(row, k, b))
            : row.placed.filter(b => b.owner === layer);
        // Where each bar and edge sits on the screen (canvas pixels), for
        // the mouse: read through the current transform, so the layer's
        // workspace offset and a mirrored canvas are already in it. A
        // picture being exported has no mouse and records nothing.
        const m = ctx.getTransform();
        const hits = (!this.exportMode && this._riggingHits) || null;
        const edges = (!this.exportMode && this._riggingEdges) || null;
        const unitPx = unit * f.s;
        const dir = m.a < 0 ? -1 : 1;
        // A hit's place: in the wall's own frame for the mouse, and the box
        // round it on the screen (the guides read that).
        const place = (x, w) => ({ f, unit, lx0: x, lx1: x + w, ly0: top, ly1: top + barH,
                                    ...this._riggingScreenBox(m, x, top, x + w, top + barH) });
        // The bars lit: the one picked (Delete takes it off), the one being
        // moved, the two either side of the edge being dragged, the ones a
        // Custom click or drag is laying.
        const lit = new Set();
        const d = this._riggingDrag;
        if (d && d.rowObj && d.rowObj.key === row.key) {
            if (d.kind === 'edge') { lit.add(d.boundary); lit.add(d.boundary + 1); }
            else if (d.kind === 'move') lit.add(Number.isInteger(d.current) ? d.current : d.index);
        }
        const adds = d && d.kind === 'place' && d.rowObj && d.rowObj.key === row.key
            ? new Set((d.adds || []).map(b => b.start)) : null;
        const p = app && app._riggingPicked;
        const isLit = (b) => !this.exportMode && (lit.has(b.runIndex) || (adds && adds.has(b.start))
            || (!this.exportMode && p && p.kind === row.kind && p.layerId === b.owner.id
                && row.offsets[row.layers.indexOf(b.owner)] + p.start === b.start));
        const line = (on) => {
            ctx.strokeStyle = on ? '#4A90E2' : style.textColor;
            ctx.lineWidth = Math.max(on ? 4 : 2, (on ? 2 : 1) * (style.line || 0));
        };
        // A bar in hand, picked or being laid fills blue, so it reads at
        // any zoom; an exported picture never shows it.
        const fillOf = (on) => (on ? '#4A90E2' : style.fill);
        const label = (span, x, w) => {
            const fontPx = this._riggingSizeFont(span, w, barH, style);
            ctx.fillStyle = style.textColor;
            ctx.font = `bold ${fontPx}px sans-serif${paperFontList()}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            this._fillText(String(span), x + w / 2, top + barH / 2);
        };
        for (const b of list) {
            const { x, w } = this._riggingSpan(geo, b.start - off, b.size);
            const on = isLit(b);
            if (crossing) {
                // Over this wall: the bar. Over a neighbor: a dashed outline.
                const lo = k > 0 ? Math.max(x, box.x) : x;
                const hi = k < last ? Math.min(x + w, box.x + box.width) : x + w;
                if (hi > lo) {
                    ctx.fillStyle = fillOf(on);
                    ctx.fillRect(lo, top, hi - lo, barH);
                    line(on);
                    ctx.strokeRect(lo, top, hi - lo, barH);
                }
                ctx.save();
                // On the paper around the wall, in the bar's own color (its
                // text color when the bar is too pale to show on white).
                ctx.strokeStyle = this.printerMode ? PRINTER_INK : this._riggingInkOnPaper(style);
                ctx.lineWidth = 2;
                ctx.setLineDash([Math.max(4, barH * 0.2), Math.max(3, barH * 0.12)]);
                if (lo > x) ctx.strokeRect(x, top, lo - x, barH);
                if (hi < x + w) ctx.strokeRect(Math.max(hi, x), top, x + w - Math.max(hi, x), barH);
                ctx.restore();
                if (hi > lo) label(b.size, lo, hi - lo);
            } else {
                ctx.fillStyle = fillOf(on);
                ctx.fillRect(x, top, w, barH);
                line(on);
                ctx.strokeRect(x, top, w, barH);
                label(b.size, x, w);
            }
            if (b.owner !== layer) continue;
            if (hits) {
                hits.push({ layerId: layer.id, row: row.kind, rowKey: row.key, index: b.ownerIndex,
                            runIndex: b.runIndex, start: b.start - off, span: b.size,
                            ...place(x, w),
                            // screen pixels per panel, and which way the wall runs
                            unitPx, dir });
            }
            // The edge this bar shares with the next one, when they touch
            // (not the row's own two ends, nor a gap, which have no
            // neighbor to give or take a panel).
            const next = row.placed[b.runIndex + 1];
            if (edges && next && next.start === b.start + b.size) {
                const at = this._riggingSpan(geo, next.start - off, next.size).x;
                const sb = this._riggingScreenBox(m, at, top, at, top + barH);
                edges.push({ layerId: layer.id, row: row.kind, rowKey: row.key, boundary: b.ownerIndex,
                             runBoundary: b.runIndex, x: (sb.x0 + sb.x1) / 2, y0: sb.y0, y1: sb.y1,
                             f, unit, lx: at, ly0: top, ly1: top + barH, unitPx, dir });
            }
        }
        // Its corner pieces (app-rigging.js), each over the panels touching
        // its corner, "Corner" on it and a dashed line where it folds. A
        // click picks one (Delete takes it off); it never moves.
        // A corner on the seam with the screen beside it (app-rigging.js
        // riggingSeamCornerOf) is drawn by the screen on the left, over both;
        // on the binder's sheet of one screen each draws its own half and
        // a dashed outline over the other, as a bar across the seam is.
        for (const pc of (row.pieces || [])) {
            const theirs = crossing && pc.seam && pc.partner === layer;
            if (pc.owner !== layer && !theirs) continue;
            const { x, w } = this._riggingSpan(geo, pc.start - off, pc.size);
            const on = !this.exportMode && pc.owner === layer
                && ((p && p.kind === row.kind && p.layerId === layer.id && p.corner === pc.at)
                || (d && d.kind === 'place' && d.rowObj && d.rowObj.key === row.key
                    && (d.cornerAdds || []).includes(pc.at)));
            if (crossing && pc.seam) {
                const lo = Math.max(x, box.x), hi = Math.min(x + w, box.x + box.width);
                if (hi > lo) {
                    ctx.fillStyle = fillOf(on);
                    ctx.fillRect(lo, top, hi - lo, barH);
                    line(on);
                    ctx.strokeRect(lo, top, hi - lo, barH);
                }
                ctx.save();
                ctx.strokeStyle = this.printerMode ? PRINTER_INK : this._riggingInkOnPaper(style);
                ctx.lineWidth = 2;
                ctx.setLineDash([Math.max(4, barH * 0.2), Math.max(3, barH * 0.12)]);
                if (lo > x) ctx.strokeRect(x, top, lo - x, barH);
                if (hi < x + w) ctx.strokeRect(Math.max(hi, x), top, x + w - Math.max(hi, x), barH);
                ctx.restore();
                this._drawRiggingFold(x + w / 2, top, barH, style.textColor);
                if (hi > lo) this._riggingCornerLabel(lo, hi - lo, top, barH, style);
            } else {
                ctx.fillStyle = fillOf(on);
                ctx.fillRect(x, top, w, barH);
                line(on);
                ctx.strokeRect(x, top, w, barH);
                // the fold stopped short of the word, never through it
                // (release QA, 2026-12-03: the dashes struck "Corner")
                const word = this._riggingCornerLabelSize(w, barH, style);
                this._drawRiggingFold(x + w / 2, top, barH, style.textColor, word * 0.6);
                this._riggingCornerLabel(x, w, top, barH, style);
            }
            if (hits && pc.owner === layer) {
                hits.push({ layerId: layer.id, row: row.kind, rowKey: row.key, index: -1, runIndex: -1,
                            start: pc.start - off, span: pc.size, corner: pc.at,
                            ...place(x, w), unitPx, dir });
            }
        }
        // The mark, drawn once per row, by the screen holding its last bar.
        if (row.problem && row.placed.length) {
            const end = row.placed.reduce((a, b) => (b.start + b.size >= a.start + a.size ? b : a));
            if (end.owner === layer) {
                const x0 = this._riggingEdgeX(geo, -off);
                const x1 = this._riggingEdgeX(geo, row.width - off);
                const endSpan = this._riggingSpan(geo, end.start - off, end.size);
                this._drawRiggingMisfit(x0, x1 - x0, top, barH, endSpan.x + endSpan.w, style.minFont);
            }
        }
    },

    // The wall `layer` is on with its angles (app-bends.js riggingBentWall),
    // where its bar row runs over `layer`; null for a flat one. Worked out
    // once a frame for the whole wall.
    _riggingBentOf(layer) {
        const app = window.app;
        if (typeof app.riggingBentWall !== 'function') return null;
        const live = !this.exportMode;
        const kept = live ? (this._riggingBent || (this._riggingBent = new Map())) : new Map();
        if (!kept.has(layer.id)) {
            const wall = app.riggingBentWall(layer);
            kept.set(layer.id, wall);
            if (wall) wall.row.layers.forEach(m => kept.set(m.id, wall));
        }
        const wall = kept.get(layer.id);
        return wall && wall.row.layers.includes(layer) ? wall : null;
    },

    // THE ANGLES (owner, 2026-12-22: "have it represented on the
    // header/footer"): at every seam that bends, bent by hand or by the
    // Curve, its angle on a tag past the bars, clear of their sizes, with a
    // line down to the seam: "5°", and the way it goes, "5° toward", on a
    // wall that bends both ways. Each screen draws the ones on its own seams
    // and the one on the seam with the screen on its right; the binder's
    // sheet of one screen the one on its left too. The tags stand in one
    // row, two where they would run into each other, and shrink after that;
    // a wall that bends with no bars has them against the wall.
    _drawRiggingAngles(layer, bent, o) {
        const app = window.app;
        const { row, angles, both } = bent;
        const off = row.offsets[row.layers.indexOf(layer)], n = row.panels[row.layers.indexOf(layer)];
        const plan = this._riggingTagPlan(layer, bent, o);
        const ctx = this.ctx;
        const bars = row.placed.length > 0 || row.pieces.length > 0;
        const { box, top, h, header, geo } = o;
        let at = header ? (bars ? top : box.y) : (bars ? top + h : box.y + box.height);
        let dir = header ? -1 : 1;
        // A picture of the raster ends at its edges: the tags of a wall too
        // near one stand over the wall instead of being cut off.
        if (o.clip && (header ? at - plan.reach < 0
            : Number.isFinite(this.rasterHeight) && at + plan.reach > this.rasterHeight)) {
            dir = -dir;
            at = header ? Math.max(box.y, bars ? top + h : box.y) : Math.min(box.y + box.height, bars ? top : box.y + box.height);
        }
        const ink = this.printerMode ? PRINTER_INK : '#111111';
        const lw = Math.max(plan.font * 0.07, o.lift ? 1 / o.f.s : 0.5);
        const mine = plan.tags.filter(t => t.j + 1 > off && t.j + 1 <= off + n || (o.solo && t.j + 1 === off));
        ctx.save();
        ctx.setLineDash([]);
        const xOf = (t) => this._riggingEdgeX(geo, t.j + 1 - off);
        const yOf = (t) => at + dir * (plan.lead + t.tier * plan.step + plan.out / 2);
        for (const t of mine) {
            for (const [color, w] of [['#ffffff', lw * 3], [ink, lw * 1.4]]) {
                ctx.strokeStyle = color;
                ctx.lineWidth = w;
                ctx.beginPath();
                ctx.moveTo(xOf(t), at);
                ctx.lineTo(xOf(t), yOf(t));
                ctx.stroke();
            }
        }
        ctx.font = `bold ${plan.font}px sans-serif${paperFontList()}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const t of mine) {
            const x = xOf(t), y = yOf(t);
            const w = plan.sideways ? plan.high : t.wide, hh = plan.sideways ? t.wide : plan.high;
            const r = Math.min(w, hh) * 0.28;
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = ink;
            ctx.lineWidth = lw;
            ctx.beginPath();
            ctx.moveTo(x - w / 2 + r, y - hh / 2);
            ctx.arcTo(x + w / 2, y - hh / 2, x + w / 2, y + hh / 2, r);
            ctx.arcTo(x + w / 2, y + hh / 2, x - w / 2, y + hh / 2, r);
            ctx.arcTo(x - w / 2, y + hh / 2, x - w / 2, y - hh / 2, r);
            ctx.arcTo(x - w / 2, y - hh / 2, x + w / 2, y - hh / 2, r);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = ink;
            this._fillText(app.riggingBendTag(angles[t.j], both), x, y + plan.font * 0.05);
            if (!this.exportMode && this._riggingTags) {
                this._riggingTags.push({ layerId: layer.id, key: row.key, j: t.j, text: app.riggingBendTag(angles[t.j], both), f: o.f,
                                         lx0: x - w / 2, lx1: x + w / 2, ly0: y - hh / 2, ly1: y + hh / 2,
                                         ...this._riggingScreenBox(o.m, x - w / 2, y - hh / 2, x + w / 2, y + hh / 2) });
            }
        }
        ctx.restore();
    },

    // How the tags of a whole wall stand, the same for every screen of it:
    // { font, high, out (how far a tag stands off the wall), lead (its line's
    // least length), step (one row of tags to the next), reach, sideways,
    // tags: [{ j, wide, tier }] }. The largest type that stands them clear of
    // each other, and of each other's lines, in the room; on the live view,
    // too far out to read them all, the ones that fit.
    _riggingTagPlan(layer, bent, o) {
        const app = window.app;
        const { row, angles, both } = bent;
        // where each seam stands along the whole wall, in this screen's units
        const scale = (m) => { const c = app.riggingColumns(m); return c.total > 0 ? app._riggingRect(m).w / c.total : 1; };
        const own = o.geo.k / (scale(layer) || 1);
        const seam = new Map();
        const origin = [];
        row.layers.forEach((m, i) => {
            const c = app.riggingColumns(m), s = scale(m) * own;
            const from = i ? origin[i - 1] : 0;
            for (let p = 1; p <= row.panels[i]; p++) seam.set(row.offsets[i] + p, from + (p < c.widths.length ? c.lefts[p] : c.total) * s);
            origin[i] = from + c.total * s;
        });
        const ctx = this.ctx;
        ctx.save();
        ctx.font = `bold 100px sans-serif${paperFontList()}`;
        const list = angles.map((a, j) => ({ j, a })).filter(b => b.a).map(b => ({
            j: b.j, x: seam.get(b.j + 1), len: ctx.measureText(app.riggingBendTag(b.a, both)).width / 100,
        }));
        ctx.restore();
        // (a picture turned a quarter, its letters kept upright: the tags
        // stand along the wall by their height)
        const sideways = !!this._keepTextUpright && Math.abs(Math.sin(this._activeRotationRad || 0)) > 0.7;
        const longest = Math.max(...list.map(t => t.len));
        const lay = (font, tiers, drop = false) => {
            const high = font * 1.35, air = font * 0.25;
            const out = sideways ? (longest + 0.6) * font : high;
            const lead = font * 0.4, step = out + font * 0.2;
            const right = new Array(tiers).fill(-Infinity);
            const line = new Array(tiers).fill(-Infinity);   // the last line up to a tag of each row
            const tags = [];
            for (const t of list) {
                const wide = (t.len + 0.6) * font;
                const half = (sideways ? high : wide) / 2;
                let tier = -1;
                for (let k = 0; k < tiers && tier < 0; k++) {
                    if (t.x - half < right[k] + air) continue;
                    if (line.slice(k + 1).some(l => t.x - half < l + air * 0.5)) continue;
                    if (right.slice(0, k).some(r => t.x < r + air * 0.5)) continue;
                    tier = k;
                }
                if (tier < 0) { if (drop) continue; return null; }
                right[tier] = t.x + half;
                line[tier] = t.x;
                tags.push({ j: t.j, wide, tier });
            }
            const rows = 1 + Math.max(0, ...tags.map(t => t.tier));
            const reach = lead + rows * step;
            return { font, high, out, lead, step, reach, sideways, tags };
        };
        const room = Number.isFinite(o.room) ? o.room : Infinity;
        const min = o.lift ? RIGGING_MIN_FONT_PX / o.f.s : Number.isFinite(room) ? room * 0.1 : 6;
        // (on a sheet the room says it, whatever the wall's own scale)
        const base = Math.max(min, (Number.isFinite(room) ? room : o.h) * RIGGING_TAG_SHARE);
        const fits = (font, most) => {
            for (let k = 1; k <= most; k++) {
                const p = lay(font, k);
                if (p && p.reach <= room + 1e-6) return p;
            }
            return null;
        };
        for (let font = base; font > min * 1.0001; font *= 0.95) {
            const p = fits(font, RIGGING_TAG_ROWS);
            if (p) return p;
        }
        return fits(min, 3) || lay(min, o.lift ? 2 : 3, true);
    },

    // The seam Add angle would pick, or the one its angles are open for: a
    // dashed line down the whole wall and across its bar strip.
    _drawRiggingSeam(layer, o) {
        const app = window.app;
        const { box, top, h, geo, f, panels } = o;
        if (app._bendArm && this._riggingWalls) {
            this._riggingWalls.push({ layerId: layer.id, f, geo, panels, lx0: box.x, lx1: box.x + box.width,
                                      ly0: Math.min(top, box.y), ly1: Math.max(top + h, box.y + box.height) });
        }
        const mark = app._bendHover || app._bendPop;
        if (!mark) return;
        const row = app._curveRow(layer);
        if (!row || row.key !== mark.key) return;
        const low = (row.below || []).find(b => b.layer === layer);
        const edge = mark.j + 1 - (low ? low.at : app.riggingOffsetIn(row, layer));
        if (edge < 0 || edge > panels) return;
        const x = this._riggingEdgeX(geo, edge);
        const strip = !low && (row.placed.length || row.pieces.length);
        const ctx = this.ctx;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x, strip ? Math.min(top, box.y) : box.y);
        ctx.lineTo(x, strip ? Math.max(top + h, box.y + box.height) : box.y + box.height);
        for (const [color, w] of [['rgba(0, 0, 0, 0.65)', 6], ['#4fc3f7', 3]]) {
            ctx.strokeStyle = color;
            ctx.lineWidth = w / f.s;
            ctx.setLineDash(w === 3 ? [9 / f.s, 5 / f.s] : []);
            ctx.stroke();
        }
        ctx.restore();
    },

    // The fold down a corner piece: a dashed line across the bar, with a
    // gap `half` either side of the bar's middle where its "Corner" word
    // stands (0: the whole height).
    _drawRiggingFold(x, top, barH, color, half = 0) {
        const ctx = this.ctx;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1, barH * 0.04);
        ctx.setLineDash([Math.max(2, barH * 0.12), Math.max(2, barH * 0.08)]);
        const mid = top + barH / 2;
        const gap = Math.min(barH / 2, Math.max(0, half));
        ctx.beginPath();
        if (gap > 0) {
            // each stub from its own end of the bar, so a dash starts there
            if (mid - gap > top) { ctx.moveTo(x, top); ctx.lineTo(x, mid - gap); }
            if (mid + gap < top + barH) { ctx.moveTo(x, top + barH); ctx.lineTo(x, mid + gap); }
        } else {
            ctx.moveTo(x, top);
            ctx.lineTo(x, top + barH);
        }
        ctx.stroke();
        ctx.restore();
    },

    // How big a bar's number is lettered on a bar (or the part of one shown)
    // `w` wide. One of two digits or more never runs past the bar's ends.
    _riggingSizeFont(span, w, barH, style) {
        const fontPx = Math.max(style.minFont || 10, Math.min(barH * 0.6, w * 0.5));
        const text = String(span);
        if (text.length < 2) return fontPx;
        const ctx = this.ctx;
        ctx.save();
        ctx.font = `bold 100px sans-serif${paperFontList()}`;
        const wide = ctx.measureText(text).width / 100;
        ctx.restore();
        return Math.min(fontPx, (w * 0.85) / wide);
    },

    // The size "Corner" is lettered at on a piece `w` wide: as big as fits.
    _riggingCornerLabelSize(w, barH, style) {
        const ctx = this.ctx;
        let fontPx = Math.max(style.minFont || 10, barH * 0.5);
        ctx.save();
        ctx.font = `bold ${fontPx}px sans-serif${paperFontList()}`;
        // never wider than the piece
        const fit = (w * 0.85) / Math.max(1, ctx.measureText(_tc('Corner', 'bar')).width) * fontPx;
        ctx.restore();
        return Math.max(4, Math.min(fontPx, fit));
    },

    // "Corner" on a corner piece, as big as fits.
    _riggingCornerLabel(x, w, top, barH, style, color = null) {
        const ctx = this.ctx;
        const text = _tc('Corner', 'bar');
        const fontPx = this._riggingCornerLabelSize(w, barH, style);
        ctx.fillStyle = color || style.textColor;
        ctx.font = `bold ${fontPx}px sans-serif${paperFontList()}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        this._fillText(text, x + w / 2, top + barH / 2);
    },

    // A color that shows on white paper: the bar's fill, or its text
    // color when the fill is pale.
    _riggingInkOnPaper(style) {
        const hex = String(style.fill || '#000000');
        const n = parseInt(hex.slice(1), 16);
        const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
        return lum > 0.8 ? style.textColor : hex;
    },

    // Custom: the bar a click would drop, under the mouse, before the
    // button goes down: the picked size, see-through, in a dashed blue
    // outline (app._riggingGhost, set as the mouse moves).
    _drawRiggingGhost(layer, row, top, barH, style, geo) {
        const g = window.app && window.app._riggingGhost;
        if (!g || g.layerId !== layer.id || g.rowKey !== row.key) return;
        const ctx = this.ctx;
        const off = window.app.riggingOffsetIn(row, layer);
        const { x, w } = this._riggingSpan(geo, g.start - off, g.size);
        ctx.save();
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = style.fill;
        ctx.fillRect(x, top, w, barH);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#4A90E2';
        ctx.lineWidth = 3;
        ctx.setLineDash([Math.max(4, barH * 0.2), Math.max(3, barH * 0.12)]);
        ctx.strokeRect(x, top, w, barH);
        ctx.setLineDash([]);
        if (g.corner != null) {
            // a click here lays the corner's own piece
            this._riggingCornerLabel(x, w, top, barH, style, '#4A90E2');
            ctx.restore();
            return;
        }
        const fontPx = this._riggingSizeFont(g.size, w, barH, style);
        ctx.fillStyle = '#4A90E2';
        ctx.font = `bold ${fontPx}px sans-serif${paperFontList()}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        this._fillText(String(g.size), x + w / 2, top + barH / 2);
        ctx.restore();
    },

    // The mark on a row that no longer fits: a dashed outline where the
    // bars should reach (x0, width: the wall, or a group's whole row), and
    // the words beside the bars' own end, inside the gap on a short row and
    // past the bars on a long one.
    _drawRiggingMisfit(x0, width, top, barH, barsEnd, minFont = 10) {
        const ctx = this.ctx;
        const ink = this.printerMode ? PRINTER_INK : '#ff5a4f';
        ctx.save();
        ctx.strokeStyle = ink;
        ctx.lineWidth = 3;
        ctx.setLineDash([barH * 0.25, barH * 0.15]);
        ctx.strokeRect(x0, top, width, barH);
        ctx.setLineDash([]);
        const fontPx = Math.max(minFont, Math.min(barH * 0.4, 28));
        ctx.font = `bold ${fontPx}px sans-serif${paperFontList()}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = ink;
        const word = _t('No longer fits');
        const half = ctx.measureText(word).width / 2;
        const gap = x0 + width - barsEnd;
        const x = gap > half * 2 ? barsEnd + gap / 2 : barsEnd + half + fontPx / 2;
        this._fillText(word, x, top + barH / 2);
        ctx.restore();
    },
});
