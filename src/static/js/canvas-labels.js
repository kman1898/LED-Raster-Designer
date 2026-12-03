// canvas.js mixin: Layer labels and offsets, cabinet-ID numbers, and the group numbering plan / position lattice they read.
// Classic script. Loads after canvas.js (which declares class CanvasRenderer)
// and before main.js; every method here lands on CanvasRenderer.prototype by
// name, so a name defined in two canvas-*.js files is a silent overwrite -
// tests/test_js_modules.py fails on that.

// A cabinet id lives inside ITS OWN cabinet, whatever the label size says -
// "cabinet ids should not be able to extend to the panel next to it even if
// the text is too large" (2026-09-15). The id's box is the cabinet inset by
// this share of its smaller side (never less than one raster px); at the
// top-left position the corner keeps its old 5 px stand-off where that is
// smaller than the pad, so a big cabinet's corner id sits where it always
// did. An id that would paint smaller than CABINET_ID_FLOOR_PX on the
// bitmap it lands on is not drawn: a 2 px smear reads as nothing, and hides
// the cabinet's colour under it (5 px until 2026-10-17, when the owner
// asked for the ids to stay longer on a zoom-out). The floor is judged at
// the DRAW scale (read off the ctx), not the working view's zoom, so an
// export at scale 1 still prints the ids a zoomed-out workspace does not
// show. The workspace logs each screen's switch between shown and hidden
// (cabinet_ids_hidden / cabinet_ids_shown), once per switch, not per frame.
const CABINET_ID_PAD = 0.12;
const CABINET_ID_CORNER = 5;
const CABINET_ID_FLOOR_PX = 3;

Object.assign(CanvasRenderer.prototype, {
    // ── Screen groups (v0.11.0): cabinet IDs that run across the group ────
    //
    // A group is ONE screen built from more than one layer, so its cabinet IDs
    // have to read as one screen too. Per layer they are grid indices, so the
    // second member restarts at A1 / 1 and the wall carries two cabinets
    // labelled A1 - a tech reading the map cannot tell them apart.
    //
    // Both families of ID are re-derived from the cabinet's ACTUAL POSITION on
    // the wall, pooled across every member, so the label is what someone
    // standing in front of the wall counting cabinets would say and the member
    // boundaries are invisible:
    //
    //   column-row / row-column / row-col
    //       the column index is the rank of the cabinet's column among the
    //       group's distinct column positions (rows likewise) - not the
    //       member's own grid index, and not that index plus an offset:
    //       members have different cabinet sizes, so "column 3" is a different
    //       place on the wall in each of them.
    //   sequential (panel.number)
    //       reading order over the whole wall, top-to-bottom then
    //       left-to-right, rather than member after member.
    //
    // The position ranked is the cabinet's SLOT origin (the smallest x in its
    // member's column, the smallest y in its member's row), not its own x/y,
    // because a half-tile is anchored inside its slot (_build_panels) and
    // would otherwise rank as a column of its own.
    //
    // The cost of ranking positions: with mixed cabinet sizes the distinct
    // positions do not line up between members. A 128 px member contributes
    // x = 0, 128, 256... and a 64 px member 0, 64, 128..., so the pooled
    // letters advance at every cabinet edge on the wall and the big member's
    // own letters skip (A, C, E...). That is the honest reading - the letters
    // count places on the wall, which is what the person counting counts.
    //
    // Two cabinets can share a column AND a row rank only when they share a
    // slot origin, i.e. when members physically overlap. Uniqueness is a hard
    // requirement, so the plan CHECKS it rather than trusting the geometry: a
    // grid style that cannot label this group uniquely is dropped for the
    // whole group in favour of the wall's sequential numbers (one consistent
    // map, every cabinet distinct) rather than drawing two A1s or inventing a
    // sub-number.
    //
    // Hidden and blank cabinets keep today's treatment exactly: both consume a
    // number (panel.number counts every grid cell), blank ones are labelled,
    // hidden ones are not - so hidden cabinets are ranked too, and their
    // columns and rows still take their place.
    //
    // v0.11.0: positions are ranked where the cabinets DRAW, so a member
    // carrying a screen rotation is numbered in the order the eye follows it
    // across the wall rather than by where its unrotated grid would have sat.
    // See getPositionLattice.
    _groupNumberingMembers(layer) {
        const g = this._groupForLayer(layer);
        if (!g || !window.app || typeof window.app.getGroupMembers !== 'function') return [];
        const cid = this._effectiveLayerCanvasId(layer);
        // Deliberately NOT filtered on `visible`, unlike _groupDrawnMembers:
        // hiding one member must not renumber another member's cabinets. Same
        // canvas only - a position from another canvas's workspace cannot be
        // ranked against these.
        return window.app.getGroupMembers(g).filter(m => m
            && (m.type || 'screen') === 'screen'
            && Array.isArray(m.panels)
            && this._effectiveLayerCanvasId(m) === cid);
    },

    // THE WALL LATTICE - a set of members' separate grids collapsed into one
    // ordered set of column and row POSITIONS. This is the rank-position
    // mapping step 5 built for continuous cabinet numbering, extracted so it
    // has exactly ONE implementation.
    //
    // Two members of one wall do not share a grid: a 1m cabinet's row 1 and a
    // 0.5m cabinet's row 1 are different physical heights, so anything that has
    // to run ACROSS the wall - the cabinet IDs, and now a pattern applied to a
    // selection that starts on one member and finishes on the next - is
    // meaningless if it is ordered by the panels' own row/col indices. It has
    // to be ordered by WHERE EACH CABINET SITS. Every distinct column x and row
    // y any member occupies is pooled and ranked, and each cabinet then reports
    // the rank of its own slot; a cabinet spanning two lattice rows ranks by
    // its own top-left, exactly as step 5 numbers it.
    //
    // WHO CALLS IT. _groupNumberingPlan below (the cabinet IDs) and
    // app-power.js's cross-member flow patterns, through
    // `window.canvasRenderer.getPositionLattice(...)`. It lives on the renderer
    // because the ranking needs getLayerRenderOffset - two members can carry
    // different Show Look offsets, and Data Flow / Power draw at the SHOW
    // position. The canvas workspace translate is shared by every member of a
    // path scope, so it cancels out of a ranking and is deliberately left out.
    // Two copies of this would eventually disagree, and a serpentine that
    // zig-zags the wall in a different order than the IDs read is worse than no
    // serpentine at all.
    //
    //   members                    the ranked members, in the order given
    //   indexOfLayer(layerOrId)    that member's index, or -1
    //   colOfMember(index, panel)  rank by member index, when the caller
    //   rowOfMember(index, panel)  already knows it
    //   colOf(layerOrId, panel)    the cabinet's lattice column rank
    //   rowOf(layerOrId, panel)    the cabinet's lattice row rank
    //   compare(a, b)              reading order over {layer, panel} pairs
    //
    // colOf/rowOf take the panel's OWN layer, because the same {row, col} means
    // a different place on the wall in each member - that is the entire point.
    // The panel's own index is the fallback for a panel whose layer is not in
    // the list, so a caller handing over something outside the scope degrades
    // to today's behaviour rather than throwing mid-render or returning NaN.
    //
    // A single-member list is meaningful and ranks that one screen's own slots:
    // for a uniform grid the ranks then equal the panels' own indices, which is
    // why an ungrouped screen can go through the same code and come out with
    // the order it has always had.
    //
    // ROTATION. Positions are ranked where each cabinet is DRAWN, through that
    // member's own draw frame (_layerDrawFrame / _drawnPanelRect) - the same
    // mapping the marquee, the arrow handoff and the selection highlight use. A
    // wall with one member turned 90 therefore numbers, and serpentines, in the
    // order somebody walking the wall reads it. Ranking in unrotated space (what
    // this did before v0.11.0) produced an order that existed nowhere on site.
    getPositionLattice(members) {
        const list = (members || []).filter(m => m && Array.isArray(m.panels));

        // Slot origins per member, in the space this view DRAWS in: each
        // cabinet's rect through that member's own draw frame, which carries its
        // rotation and its Show Look offset. The render offset is 0 on Cabinet
        // ID today; it matters in the views that DO shift layers (Data Flow /
        // Power carry Show Look offsets), which is where the flow patterns read
        // this from.
        //
        // v0.11.0: a 90/270 turn trades a member's axes - its rows run along the
        // wall's x - so the cabinets are grouped into drawn columns and rows by
        // _drawnColKey / _drawnRowKey before their positions are pooled. Without
        // it a rotated member ranks where its grid sits rather than where it
        // draws, and a serpentine enters it at a corner that is nowhere on site.
        // The frame is hoisted per member: it is O(panels) to build.
        const key = v => Math.round(v * 100);   // pixel coords; kills float noise
        const slots = list.map(m => {
            const frame = this._layerDrawFrame(m);
            const cols = new Map();
            const rows = new Map();
            (m.panels || []).forEach(p => {
                const r = this._drawnPanelRect(frame, p);
                const ck = this._drawnColKey(frame, p);
                const rk = this._drawnRowKey(frame, p);
                const cx = cols.get(ck);
                if (cx === undefined || r.x < cx) cols.set(ck, r.x);
                const ry = rows.get(rk);
                if (ry === undefined || r.y < ry) rows.set(rk, r.y);
            });
            return { cols, rows, frame };
        });

        // Every distinct column position on the wall, in order, then rows.
        // Pooled across all N members, not just a pair.
        const rankPositions = maps => {
            const seen = new Set();
            const values = [];
            maps.forEach(map => map.forEach(v => {
                if (seen.has(key(v))) return;
                seen.add(key(v));
                values.push(v);
            }));
            values.sort((a, b) => a - b);
            const ranks = new Map();
            values.forEach((v, i) => ranks.set(key(v), i));
            return ranks;
        };
        const colRanks = rankPositions(slots.map(s => s.cols));
        const rowRanks = rankPositions(slots.map(s => s.rows));

        // The panel's own index is the fallback for a panel that is not in the
        // member we were handed - what a caller outside the scope wants, and
        // what keeps a stale one from getting NaN.
        const colOfMember = (mi, panel) => {
            const s = slots[mi];
            const x = (s && panel) ? s.cols.get(this._drawnColKey(s.frame, panel)) : undefined;
            const r = (x === undefined) ? undefined : colRanks.get(key(x));
            return (r === undefined) ? (panel ? panel.col : 0) : r;
        };
        const rowOfMember = (mi, panel) => {
            const s = slots[mi];
            const y = (s && panel) ? s.rows.get(this._drawnRowKey(s.frame, panel)) : undefined;
            const r = (y === undefined) ? undefined : rowRanks.get(key(y));
            return (r === undefined) ? (panel ? panel.row : 0) : r;
        };

        // Layer -> member index, by id so a caller holding a stale object
        // reference (or just an id) still lands on the right member.
        const byId = new Map();
        list.forEach((m, i) => byId.set(m.id, i));
        const indexOfLayer = target => {
            if (target === null || target === undefined) return -1;
            const id = (typeof target === 'object') ? target.id : target;
            const i = byId.get(id);
            return (i === undefined) ? -1 : i;
        };

        const colOf = (panelLayer, panel) => colOfMember(indexOfLayer(panelLayer), panel);
        const rowOf = (panelLayer, panel) => rowOfMember(indexOfLayer(panelLayer), panel);

        return {
            members: list,
            indexOfLayer,
            colOfMember,
            rowOfMember,
            colOf,
            rowOf,
            // Reading order over the whole wall. Row rank then column rank IS
            // ranking by slot position; the member index and then the member's
            // own grid position break any remaining tie, so the order is stable
            // and follows the order the members were given in. This is the
            // comparator the cabinet numbers below are assigned with, because
            // it is literally the same one.
            compare: (a, b) => {
                const ra = rowOf(a.layer, a.panel);
                const rb = rowOf(b.layer, b.panel);
                const ca = colOf(a.layer, a.panel);
                const cb = colOf(b.layer, b.panel);
                return (ra - rb) || (ca - cb)
                    || (indexOfLayer(a.layer) - indexOfLayer(b.layer))
                    || (a.panel.row - b.panel.row) || (a.panel.col - b.panel.col);
            },
        };
    },

    // The lattice for `layer`'s GROUP: the members this canvas ranks together,
    // in the group's own order. Null when `layer` is not in a group of two or
    // more here, which is what keeps every single-screen caller - the cabinet
    // numbering below included - on the path it always took.
    getGroupLattice(layer) {
        const members = this._groupNumberingMembers(layer);
        if (members.length < 2) return null;
        return this.getPositionLattice(members);
    },

    // The numbering `layer` should draw with, or null when it is not in a
    // group of two or more here - and then renderCabinetIDNumbers takes
    // exactly the path it always took.
    _groupNumberingPlan(layer) {
        const lattice = this.getGroupLattice(layer);
        if (!lattice) return null;
        const members = lattice.members;
        const mine = members.findIndex(m => m.id === layer.id);
        if (mine < 0) return null;

        // Sequential = reading order over the whole wall, which is exactly the
        // lattice's own comparator.
        const cells = [];
        members.forEach((m, mi) => (m.panels || []).forEach(p => cells.push({
            mi, panel: p, layer: m,
            col: lattice.colOf(m, p), row: lattice.rowOf(m, p),
        })));
        cells.sort(lattice.compare);
        const numbers = new Map();
        cells.forEach((c, i) => numbers.set(`${c.mi}:${c.panel.row},${c.panel.col}`, i + 1));

        // Can a grid style label this group uniquely? Only the cabinets that
        // actually draw a label are checked - a hidden cabinet draws none, so
        // it cannot collide with anything.
        const gridSeen = new Set();
        let gridUnique = true;
        cells.forEach(c => {
            if (!gridUnique || c.panel.hidden) return;
            const k = `${c.col},${c.row}`;
            if (gridSeen.has(k)) gridUnique = false;
            else gridSeen.add(k);
        });

        return {
            gridUnique,
            // One style for the whole wall, the FIRST member's, the same rule
            // _groupLabelPlan uses for the label config. Screen Info already
            // propagates cabinetIdStyle across a group, so this only bites on
            // members that disagreed before they were grouped - and there it
            // matters, because one member drawing A1 as column-row while
            // another draws A1 as row-column is a duplicate ID again.
            style: members[0].cabinetIdStyle || 'column-row',
            colOf: panel => lattice.colOf(layer, panel),
            rowOf: panel => lattice.rowOf(layer, panel),
            numberOf: panel => numbers.get(`${mine}:${panel.row},${panel.col}`) || panel.number,
        };
    },

    // One log line when a screen's cabinet ids switch between shown and
    // hidden in the workspace (owner, 2026-10-17: "i would have thought
    // things being rendered would show in logs") - never per frame, never
    // from an export.
    _noteCabinetIdsShown(layer, shown, screenPx) {
        if (this.exportMode || !layer) return;
        const seen = this._cabinetIdsShown || (this._cabinetIdsShown = new Map());
        if (seen.get(layer.id) === shown) return;
        const first = !seen.has(layer.id);
        seen.set(layer.id, shown);
        if (first && shown) return;
        if (typeof sendClientLog === 'function') {
            sendClientLog(shown ? 'cabinet_ids_shown' : 'cabinet_ids_hidden', {
                layer: { id: layer.id, name: layer.name },
                screenPx: Math.round(screenPx * 10) / 10,
                floorPx: CABINET_ID_FLOOR_PX,
                zoom: Math.round((this.zoom || 0) * 1000) / 1000,
            });
        }
    },

    // The Cabinet ID a screen's cabinet carries, exactly as the Cabinet ID
    // view prints it: the screen's style, and in a screen group the wall's
    // numbering. Returns panel -> text. The IDM Locator's list names
    // cabinets with this too (app-idm-locator.js), so the crew reads the
    // same ID on the list as on the cabinet.
    cabinetIdLabeler(layer) {
        const cabinetIdStyle = layer.cabinetIdStyle || 'column-row';
        // v0.11.0: in a screen group the IDs run across the whole wall - see
        // _groupNumberingPlan. Null for an ungrouped layer, and every line
        // below then reads exactly as it always did.
        const plan = this._groupNumberingPlan(layer);
        // A grid style that cannot label this group uniquely is dropped for
        // the whole group in favour of the wall's sequential numbers -
        // 'sequential' is not a stored style, it is the name of the switch's
        // default arm below.
        const idStyle = plan
            ? (plan.gridUnique ? plan.style : 'sequential')
            : cabinetIdStyle;
        return (panel) => {
            const col = plan ? plan.colOf(panel) : panel.col;  // 0-indexed
            const row = plan ? plan.rowOf(panel) : panel.row;  // 0-indexed
            // Sequential - the wall's reading order in a group, the layer's
            // own panel numbers on their own.
            return this.cabinetIdFormat(idStyle, row, col,
                () => (plan ? plan.numberOf(panel) : panel.number));
        };
    },

    // One Cabinet ID style applied to a grid position (0-indexed row and
    // column). `sequential` is the number a style outside the three grid
    // styles prints (a value or a function giving it). The IDM Locator's
    // Module ID labels run a cabinet's module grid through this too
    // (canvas-idm.js idmModuleLabeler), so a module reads in the same style
    // as the cabinets.
    cabinetIdFormat(style, row, col, sequential) {
        switch (style) {
            case 'column-row':
                // A1, B1, C1... (column letter + row number)
                // Reads top-to-bottom by columns
                return this.getColumnLetter(col) + (row + 1);
            case 'row-column':
                // A1, A2, A3... (row letter + column number)
                // Reads left-to-right by rows
                return this.getColumnLetter(row) + (col + 1);
            case 'row-col':
                // 1,1  1,2  1,3... (row number, column number)
                // Reads left-to-right with comma notation
                return `${row + 1},${col + 1}`;
            default:
                return String(typeof sequential === 'function' ? sequential() : sequential);
        }
    },

    renderCabinetIDNumbers(layer) {
        if (!layer.show_numbers) return;
        
        // Save context and clip to active raster bounds (translate-aware)
        this.ctx.save();
        this._clipToActiveRaster();

        const numberSize = layer.number_size || 24;
        const cabinetIdPosition = layer.cabinetIdPosition || 'center';
        const cabinetIdColor = layer.cabinetIdColor || '#ffffff';
        const labelOf = this.cabinetIdLabeler(layer);

        const ctx = this.ctx;
        ctx.fillStyle = cabinetIdColor;
        const centred = cabinetIdPosition === 'center';

        // Position-based settings
        if (centred) {
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
        } else {
            // top-left
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
        }

        // The font is set per cabinet (each fits its own box), so set it only
        // when the size actually changes - on a wall of equal cabinets and
        // equal-width ids that is once.
        const family = projectFontFamily();
        let fontPx = -1;
        const setFont = (px) => {
            if (px === fontPx) return;
            fontPx = px;
            ctx.font = `bold ${px}px ${family}`;
        };
        // How the id's glyphs stand about their anchor, in world units, at
        // the current font: the extent above the anchor line and below it.
        // Centred, the anchor is the cabinet's centre, so the taller of the
        // two sides decides the fit; at the corner the anchor is the top
        // line and the glyphs hang below it.
        const extentOf = (text, px) => {
            const m = ctx.measureText(text);
            let asc = m.actualBoundingBoxAscent;
            let desc = m.actualBoundingBoxDescent;
            if (!Number.isFinite(asc) || !Number.isFinite(desc)) {
                asc = centred ? px / 2 : 0;
                desc = centred ? px / 2 : px;
            }
            return { w: m.width, asc, desc,
                     h: centred ? 2 * Math.max(asc, desc) : asc + desc };
        };
        // Bitmap pixels per world unit, read off the ctx so the floor is
        // judged where the ink lands: the workspace at its zoom, the export
        // canvas at its export scale.
        let drawScale = 1;
        try {
            const m = ctx.getTransform();
            drawScale = Math.hypot(m.a, m.b) || 1;
        } catch (e) { drawScale = 1; }

        // On a turned screen the id stands upright (_uprightRad): it is
        // fitted to the cabinet as DRAWN - a quarter turn lays its width
        // along the cabinet's own height - and the corner id hangs from
        // the drawn cabinet's top-left.
        const swap = this._uprightSwap();
        // First pass: every drawn cabinet's id and its inner box. The size is
        // ONE per screen - the user's size shrunk until the widest and the
        // tallest id on the layer fit the smallest inner box on the layer
        // (a half-tile's, where there is one) - so neighbouring cabinets
        // never carry two sizes of type. Simpler than a size per cabinet
        // size, and a half-tile is rare enough to pay for.
        const sites = [];
        layer.panels.forEach(panel => {
            if (panel.hidden) return;
            if (!this.ignoreRasterBounds && (panel.x >= this.rasterWidth || panel.y >= this.rasterHeight)) return;
            
            // Calculate label based on style
            const text = labelOf(panel);

            // The id's box: the cabinet as DRAWN (a half-tile is half as
            // wide or tall, and its panel.width/height say so), inset by the
            // pad - the corner id keeps its stand-off from the top-left where
            // that is the smaller.
            const pw = panel.width, ph = panel.height;
            const pad = Math.max(1, CABINET_ID_PAD * Math.min(pw, ph));
            const inset = centred ? pad : Math.min(CABINET_ID_CORNER, pad);
            // The cabinet's own box, for the registry, in the frame the id is
            // drawn in - a rotated screen's box turns with it, exactly as
            // the id's does.
            if (this.labelProbe) this._noteLabelBox('cabinet', text, panel.x, panel.y, pw, ph);
            sites.push({ panel, text, inset,
                         innerW: (swap ? ph : pw) - inset - pad,
                         innerH: (swap ? pw : ph) - inset - pad });
        });

        // The layer's one size.
        // 1. the user's size, shrunk until the widest id fits the narrowest
        //    inner box and the tallest the shortest. Width and height scale
        //    with the font, so one measurement at the user's size gives the
        //    fitting size; a second measurement at that size catches the
        //    hinting a fractional font adds, and pulls the size in once more
        //    if it has to.
        let innerW = Infinity, innerH = Infinity;
        for (const s of sites) {
            innerW = Math.min(innerW, s.innerW);
            innerH = Math.min(innerH, s.innerH);
        }
        if (!sites.length || !(innerW > 0) || !(innerH > 0)) {
            this.ctx.restore();
            return;
        }
        const widest = (px) => {
            setFont(px);
            let w = 0, h = 0, wide = sites[0].text, tall = sites[0].text;
            for (const s of sites) {
                const e = extentOf(s.text, px);
                if (e.w > w) { w = e.w; wide = s.text; }
                if (e.h > h) { h = e.h; tall = s.text; }
            }
            return { w, h, wide, tall };
        };
        let ext = widest(numberSize);
        let px = numberSize;
        if (ext.w > innerW) px = Math.min(px, numberSize * innerW / ext.w);
        if (ext.h > innerH) px = Math.min(px, numberSize * innerH / ext.h);
        ext = widest(px);
        if (ext.w > innerW || ext.h > innerH) {
            px *= Math.min(innerW / ext.w, innerH / ext.h);
            setFont(px);
        }
        // 2. below the legibility floor ON THE BITMAP, draw nothing.
        const hidden = px * drawScale < CABINET_ID_FLOOR_PX;
        this._noteCabinetIdsShown(layer, !hidden, px * drawScale);
        if (hidden) {
            this.ctx.restore();
            return;
        }

        // Second pass: paint every id at the layer's size.
        for (const s of sites) {
            const panel = s.panel;
            const pw = panel.width, ph = panel.height;
            const e = extentOf(s.text, px);
            let textX, textY;
            if (centred) {
                textX = panel.x + pw / 2;
                textY = panel.y + ph / 2;
            } else if (!this._uprightRad()) {
                // top-left with small padding
                textX = panel.x + s.inset;
                textY = panel.y + s.inset;
            } else {
                // a turned screen's: the drawn cabinet's top-left as the
                // page reads it
                const dw = swap ? ph : pw, dh = swap ? pw : ph;
                const at = this._uprightOffset(panel.x + pw / 2, panel.y + ph / 2,
                                               s.inset - dw / 2, s.inset - dh / 2);
                textX = at.x;
                textY = at.y;
            }
            this._noteUprightBox('cabinetId', s.text, textX, textY,
                                 centred ? -e.w / 2 : 0, -e.asc,
                                 e.w, e.asc + e.desc, { size: px });

            // 3. and whatever the measurement said, the ink stops at the
            //    cabinet's edge: the clip is in the frame the cabinet was
            //    drawn in, so a rotated screen's clip turns with it.
            ctx.save();
            ctx.beginPath();
            ctx.rect(panel.x, panel.y, pw, ph);
            ctx.clip();
            this._fillText(s.text, this.snap(textX), this.snap(textY));
            ctx.restore();
        }

        this.ctx.restore();
    },
    
    // Helper function to convert number to letter (0=A, 1=B, ... 25=Z, 26=AA, etc.)
    getColumnLetter(num) {
        let letter = '';
        while (num >= 0) {
            letter = String.fromCharCode(65 + (num % 26)) + letter;
            num = Math.floor(num / 26) - 1;
        }
        return letter;
    },

    // Wrap one line of the screen label onto as many lines as it needs to
    // stay inside `maxWidth`, measured with the font CURRENTLY set on the
    // ctx, without shrinking the type. Owner, 2026-09-23, on a 7x8 wall of
    // 256 px cabinets whose 150 px port line ran off both edges: "in the
    // example where the screen label runs off the screen we need to double
    // stack it or more aka wrap it".
    //
    // The breaks, in order, each tried only on a piece the level above
    // could not fit:
    //   1. " | "  the bar is dropped; the clauses become lines
    //   2. ", "   the comma stays on the piece it closes ("7 Mains,")
    //   3. " · "  the dot is dropped
    //   4. " "    plain words
    // Each level fills greedily: a line takes as many of its pieces as fit,
    // re-joined the way they were written. A single word wider than the
    // room stays on a line of its own - it may still overflow, and there
    // is nothing sensible to do about that. A line that fits comes back as
    // itself, so a label that fits is drawn exactly as before.
    _wrapLabelLine(text, maxWidth) {
        const s = String(text == null ? '' : text);
        const fits = (t) => this.ctx.measureText(t).width <= maxWidth;
        if (fits(s)) return [s];
        const LEVELS = [
            { sep: ' | ', keep: '', join: ' | ' },
            { sep: ', ', keep: ',', join: ' ' },
            { sep: ' · ', keep: '', join: ' · ' },
            { sep: ' ', keep: '', join: ' ' },
        ];
        const wrap = (t, level) => {
            if (fits(t) || level >= LEVELS.length) return [t];
            const { sep, keep, join } = LEVELS[level];
            const raw = t.split(sep);
            if (raw.length < 2) return wrap(t, level + 1);
            const pieces = raw.map((p, i) => (i < raw.length - 1 ? p + keep : p));
            const out = [];
            const flush = (line) => {
                if (line === '') return;
                if (fits(line)) out.push(line);
                else out.push(...wrap(line, level + 1));
            };
            let current = '';
            pieces.forEach(piece => {
                if (current === '') { current = piece; return; }
                const candidate = current + join + piece;
                if (fits(candidate)) { current = candidate; return; }
                flush(current);
                current = piece;
            });
            flush(current);
            return out;
        };
        return wrap(s, 0);
    },

    // The port line (Data) or circuit line (Power) a GROUP's consolidated
    // label carries, straight from the step-2 roll-up. One authority:
    // renderLayerLabels draws it, and _bothModeGroupNameBox measures it to
    // predict how tall the headline's stack is once it wraps. Null when
    // the view carries no such line for this group.
    _groupCenterInfoLine(gplan, groupTotals) {
        if (!gplan || !groupTotals) return null;
        const cfg = gplan.cfg;
        if (this.viewMode === 'data-flow') {
            if (!cfg.showDataFlowPortInfo) return null;
            // A group's ports come straight out of the roll-up, which adds
            // up whatever each member reports. v0.12: on a group whose
            // members are the same panel that is ONE combined walk's figure,
            // carried by the first member with every other member reporting
            // zero - so this label reads the wall's real port count and not
            // the sum of what its sections would have needed apart. On every
            // other group it is still the members' own requirements summed.
            const mains = groupTotals.portsPrimary;
            const backups = groupTotals.portsBackup;
            if (!(mains > 0)) return null;
            return `${mains} Mains, ${backups} Backups | ${mains + backups} Ports`;
        }
        if (this.viewMode === 'power') {
            if (!cfg.showPowerCircuitInfo) return null;
            // Circuits come through the roll-up the same way ports do, and
            // on a crossing group that is one combined walk's figure for the
            // same reason. Amps do NOT:
            // 200 A at 110 V and 200 A at 208 V are not the same load, so
            // when the members disagree on voltage the roll-up hands back
            // null and the label says so instead of printing a blended
            // figure nobody can act on.
            const circuits = groupTotals.circuits;
            // Members whose panel has no power figure (owner, 2026-11-16)
            // are left out of the wall's figures, and the line says so -
            // "(+1 screen with no power figure)", as the group's row says
            // "(+1 on another canvas)". With none counted, it says only
            // that.
            const unset = (groupTotals.wattsUnset || []).length;
            if (unset > 0 && unset >= (Number(groupTotals.memberCount) || 0)) return 'No power figure';
            const tail = unset > 0
                ? ` (+${unset} ${unset === 1 ? 'screen' : 'screens'} with no power figure)` : '';
            // Counted by box across the members (infoMultiCount): the
            // parts of a multi left on one box are one multi, a box two
            // members share is one, a direct output is none, and a part
            // on no box yet counts by the box grid (three tails on an
            // L21-30, six on a soca). A peer-served member has no
            // circuits and so no boxes.
            let multis = 0;
            if (circuits > 0 && window.app
                    && typeof window.app.infoMultiCount === 'function'
                    && typeof window.app.getGroupMembers === 'function') {
                multis = window.app.infoMultiCount(
                    window.app.getGroupMembers(gplan.group) || []);
            } else if (circuits > 0) {
                multis = Math.ceil(circuits / 6);
            }
            if (groupTotals.voltageMismatch) {
                const volts = groupTotals.voltages.filter(v => v > 0).join(' / ');
                return `${multis} Multi, ${circuits} Circuits | Mixed voltage: ${volts} V${tail}`;
            }
            const amps1 = groupTotals.amps1ph || 0;
            const amps3 = groupTotals.amps3ph || 0;
            // every member with circuits on 3-phase distros: the 3φ figure
            // only (owner, 2026-11-11), as a screen's own label reads
            const members = window.app && typeof window.app.getGroupMembers === 'function'
                ? (window.app.getGroupMembers(gplan.group) || []) : [];
            const placed = members.filter(m => Object.values(m.powerSocaDistro || {}).some(Boolean));
            const threeOnly = placed.length > 0 && typeof window.app.screenOnThreePhase === 'function'
                && placed.every(m => window.app.screenOnThreePhase(m));
            if (threeOnly) return `${multis} Multi, ${circuits} Circuits | ${amps3.toFixed(2)}A 3φ${tail}`;
            // and on single-phase distros the 1φ figure only (owner,
            // 2026-12-03, "Match the distro")
            const oneOnly = placed.length > 0 && typeof window.app.screenOnSinglePhase === 'function'
                && placed.every(m => window.app.screenOnSinglePhase(m));
            if (oneOnly) return `${multis} Multi, ${circuits} Circuits | ${amps1.toFixed(2)}A 1φ${tail}`;
            return `${multis} Multi, ${circuits} Circuits | ${amps1.toFixed(2)}A 1φ / ${amps3.toFixed(2)}A 3φ${tail}`;
        }
        return null;
    },

    renderLayerLabels(layer, groupLabelPass = false) {
        // v0.11.0: screen groups draw ONE label for the whole group. The host
        // member draws it (see _groupLabelPlan) and every peer bows out right
        // here - peers keep drawing their own cabinets, only the label
        // consolidates. `plan` is null for an ungrouped layer, so everything
        // below is unchanged for a project without groups.
        // The NAMES switch (_groupNameMode). 'screens' labels the SCREENS:
        // every member draws its whole label - name, sizes, weight, port and
        // circuit figures, info bar - against its own bounds and its own
        // stored offset, byte for byte the ungrouped path, and the group draws
        // no label at all. Drawn the old way (member names, one consolidated
        // figure set at the union) the wall's "W x H" and info bar landed
        // wherever the union's centre and bottom edge happened to fall: over
        // one member's edge, in the gap between sections, in empty raster
        // below the wall - figures that read as nobody's. So a 'screens' wall
        // has no group plan here; only the circle-and-X still spans the group.
        // In 'both' every member draws its own name and the group's
        // consolidated label moves to a separate pass hosted by the last
        // member, carrying the group's name as the wall's headline.
        const nameMode = this._groupNameMode(layer);
        const plan = nameMode === 'screens' ? null : this._groupLabelPlan(layer);
        const memberNamePass = !!plan && nameMode === 'both' && !groupLabelPass;
        // No headline is drawn in 'screens', so no ghost of one may be left
        // to grab from the frame before the switch.
        if (nameMode === 'screens' && layer && layer._groupNameHitRect) {
            layer._groupNameHitRect = null;
        }
        if (memberNamePass && plan.host.id === layer.id) {
            this.renderLayerLabels(layer, true);
        }
        // gplan: the plan the rest of this function acts on. Null during a
        // member's own-name pass, so every line below reads exactly as it
        // does for an ungrouped layer.
        const gplan = memberNamePass ? null : plan;
        if (gplan && gplan.host.id !== layer.id) {
            if (layer._screenNameHitRect) layer._screenNameHitRect = null;
            // A member that is not the label's owner holds no block rects.
            if (layer !== gplan.cfg) this._clearLabelBlockRects(layer);
            return;
        }
        // Where the label's settings come from: the layer itself, or the
        // group's first member. This is also the layer that caches the hit
        // rect and stores the screen-name drag offset, so the one label has
        // exactly one owner no matter which member happens to draw it.
        const cfg = gplan ? gplan.cfg : layer;

        // v0.8.7.7: clear any stale screen-name hit rect from a previous
        // render; the if-block below resets it when the label is actually
        // drawn, but layers with showLabelName off (or tab-specific
        // toggles like showLabelNameCabinet) need a clean slate so a
        // mousedown doesn't catch the ghost.
        // The group label pass must NOT touch it: in 'screens'/'both' the
        // rect on cfg belongs to the first member's OWN name, drawn in that
        // member's earlier pass this same frame.
        if (!groupLabelPass) {
            if (layer && layer._screenNameHitRect) layer._screenNameHitRect = null;
            if (cfg._screenNameHitRect) cfg._screenNameHitRect = null;
        }
        // Same hygiene for the group headline's rect ('both'): cleared on
        // every group-label pass and re-set only when the headline is drawn,
        // so switching away from 'both' leaves no ghost to grab.
        if (gplan && cfg._groupNameHitRect) cfg._groupNameHitRect = null;
        // The label blocks' grab rects (canvas-input.js _labelBlockAt), the
        // same hygiene: cleared by the pass that draws the blocks and set
        // again only where one is drawn. A member drawing only its own name
        // ('both') holds none unless it is the owner, whose rects the
        // group's pass sets.
        if (!memberNamePass) {
            this._clearLabelBlockRects(layer);
            this._clearLabelBlockRects(cfg);
        } else if (plan && layer !== plan.cfg) {
            this._clearLabelBlockRects(layer);
        }
        if ((layer.type || 'screen') === 'image') {
            return;
        }
        // Note: Clipping for layer occlusion is handled in the render() second pass
        // We only clip to raster bounds here (translate-aware), which
        // intersects with the occlusion clip
        this.ctx.save();
        this._clipToActiveRaster();

        // v0.11.0: a group's label belongs to THE WALL, and _groupUnionBounds
        // measures the wall. The render loop has the ctx turned about the host
        // member's own centre, so cancel that before the label is positioned -
        // otherwise the wall's centre is thrown wherever one member's rotation
        // sends it. The ctx.save above pops it.
        // A turned screen's own label is laid out the same way, on the page
        // over the screen as drawn (2026-11-27: the labels stay upright), so
        // the name, the lines under it and the info bar read the right way
        // up and wrap to the width the screen has on the page. Its stored
        // places stay in the screen's frame (_labelTurn, canvas.js
        // _labelOffsetToFrame), so a dragged label keeps its spot on the
        // screen; a group's label is the wall's and stored as the page
        // reads it. With the screen's "Turn labels with the screen" tick
        // on, its label is drawn turned with it, in its own frame.
        const pageFrame = !!gplan || !!this._uprightRad();
        const prevLabelTurn = this._labelTurn;
        this._labelTurn = (!gplan && this._uprightRad()) ? this._activeRotationRad : 0;
        const leavePageFrame = pageFrame ? this._enterPageFrame(layer) : null;
        // It sits over every member, so it goes under whatever covers them.
        if (gplan) this._clipOutGroupCovers(gplan, layer);

        // v0.11.0: a group's label is positioned against the union of its
        // members' drawn footprints - the real shape of the wall - not one
        // member's. A turned screen's against its own drawn footprint; its
        // figures (its size, resolution and aspect) are still its own.
        const ownBounds = this.getLayerBounds(layer);
        const bounds = gplan ? this._groupUnionBounds(gplan.members, layer)
            : (pageFrame ? this.getLayerFootprintBounds(layer) : ownBounds);
        const layerWidth = bounds.width;
        const layerHeight = bounds.height;
        const figWidth = gplan ? layerWidth : ownBounds.width;
        const figHeight = gplan ? layerHeight : ownBounds.height;
        const centerX = bounds.x + layerWidth / 2;
        const centerY = bounds.y + layerHeight / 2;
        const bottomY = bounds.y + layerHeight;

        // v0.11.0: and its figures are the COMBINED figures, straight from the
        // step-2 roll-up. No calculation is repeated here.
        // The canvas being drawn is passed through: a group is labelled once
        // per canvas, and its figures must describe the members ON that canvas
        // rather than every member wherever it sits. Without it the label under
        // a two-section wall could carry the weight of a third section drawn
        // somewhere else entirely.
        const groupTotals = (gplan && window.app && typeof window.app.getGroupTotals === 'function')
            ? window.app.getGroupTotals(gplan.group, this._effectiveLayerCanvasId(layer))
            : null;

        // Calculate physical dimensions. For a group the pixel span is the
        // whole wall's but the mm-per-pixel conversion is the FIRST member's
        // pitch - mixed-pitch members have no single answer, and the first
        // member is the one every other label setting comes from.
        const widthMM = (cfg.panel_width_mm || 500) * (figWidth / (cfg.cabinet_width || 1));
        const heightMM = (cfg.panel_height_mm || 500) * (figHeight / (cfg.cabinet_height || 1));
        const widthM = widthMM / 1000;
        const heightM = heightMM / 1000;
        
        const ownActivePanels = layer.panels.filter(p => !p.blank && !p.hidden);
        const activePanels = groupTotals ? groupTotals.cabinets : ownActivePanels.length;
        const equivalentPanels = groupTotals ? groupTotals.equivalentPanels : ownActivePanels
            .reduce((sum, p) => {
                if (window.app && typeof window.app.getPanelLoadFactor === 'function') {
                    return sum + window.app.getPanelLoadFactor(layer, p);
                }
                return sum + 1;
            }, 0);
        const panelWeightValue = window.app && typeof window.app.panelWeightValue === 'function'
            ? window.app.panelWeightValue(layer) : (parseFloat(layer.panel_weight) || 0);
        const panelWeightUnit = layer.weight_unit || 'kg';
        const panelWeightKg = panelWeightUnit === 'lb' ? (panelWeightValue / 2.20462) : panelWeightValue;
        // The roll-up already weighs each member against its OWN cabinet, so a
        // group's weight can never be one member's per-cabinet figure applied
        // to everybody's cabinets. Each cabinet weighs its own: a half tile
        // the panel library's half where it has one (getPanelWeightKg).
        const totalWeightKg = groupTotals ? groupTotals.weightKg
            : (window.app && typeof window.app.getLayerWeightKg === 'function'
                ? window.app.getLayerWeightKg(layer, ownActivePanels)
                : equivalentPanels * panelWeightKg);
        const totalWeightLb = groupTotals ? groupTotals.weightLb : totalWeightKg * 2.20462;
        // One decimal, with en-US thousands separators ("156,788.9 kg").
        const weightText = (v) => (Number(v) || 0).toLocaleString('en-US',
            { minimumFractionDigits: 1, maximumFractionDigits: 1 });
        // Panels with no weight figure (owner, 2026-11-16: "no weight means
        // no weight"): a screen of them says so in place of a weight; a
        // group weighs the members that have one and names the rest, so
        // the figure never passes for the whole wall.
        const noWeightIds = groupTotals ? (groupTotals.weightUnset || [])
            : (panelWeightValue > 0 ? [] : [layer.id]);
        const weighedNone = noWeightIds.length > 0
            && (!groupTotals || noWeightIds.length >= (Number(groupTotals.memberCount) || 0));
        const noWeightNamed = noWeightIds.length && window.app && typeof window.app.noWeightText === 'function'
            ? window.app.noWeightText(noWeightIds) : 'No weight figure';
        const weightFigure = `${weightText(totalWeightKg)} kg / ${weightText(totalWeightLb)} lb`;
        const leftOut = noWeightIds.length && !weighedNone ? ` (${noWeightNamed})` : '';
        // the screen itself: "No weight figure"; a group with none weighed
        // names its screens
        const noneLine = groupTotals ? noWeightNamed : 'No weight figure';

        // Build labels - Screen Name is separate with white background
        // Per-tab showLabelName: each view mode has its own property, falling back to global → true
        let showLabelName;
        if (this.viewMode === 'cabinet-id') {
            showLabelName = cfg.showLabelNameCabinet !== undefined ? cfg.showLabelNameCabinet
                : (cfg.showLabelName !== undefined ? cfg.showLabelName : true);
        } else if (this.viewMode === 'data-flow') {
            showLabelName = cfg.showLabelNameDataFlow !== undefined ? cfg.showLabelNameDataFlow
                : (cfg.showLabelName !== undefined ? cfg.showLabelName : true);
        } else if (this.viewMode === 'power') {
            showLabelName = cfg.showLabelNamePower !== undefined ? cfg.showLabelNamePower
                : (cfg.showLabelName !== undefined ? cfg.showLabelName : true);
        } else if (this.viewMode === 'rigging') {
            showLabelName = cfg.showLabelNameRigging !== undefined ? cfg.showLabelNameRigging
                : (cfg.showLabelName !== undefined ? cfg.showLabelName : true);
        } else {
            showLabelName = cfg.showLabelName !== undefined ? cfg.showLabelName : true;
        }
        // v0.11.0: the group's name, not the host member's - the wall has one
        // name on site and now one on the drawing.
        // Under the NAMES switch the group label carries its name line only
        // when the group's name is wanted: always in 'group', in 'both' as
        // the wall's headline, never in 'screens' (the members carry their
        // own, in their own passes).
        let screenName = showLabelName
            ? (groupTotals ? (groupTotals.name || cfg.name) : layer.name)
            : null;
        if (groupLabelPass && nameMode === 'screens') screenName = null;
        if (this.hideScreenNames) screenName = null;

        // Other center labels (regular style)
        const centerLines = [];

        // Other labels only in pixel-map mode.
        // A member's own-name pass draws the NAME and nothing else - the
        // sizes, weight, port and circuit figures stay consolidated on the
        // group's single label, exactly where they are in 'group' display.
        if (memberNamePass) {
            // no center lines
        } else if (this.viewMode === 'pixel-map') {
            if (cfg.showLabelSizePx) {
                centerLines.push(`W ${figWidth} X H ${figHeight}`);
            }
            if (cfg.showLabelSizeM) {
                centerLines.push(`W ${widthM.toFixed(2)}(m) X H ${heightM.toFixed(2)}(m)`);
            }
            if (cfg.showLabelSizeFt) {
                const useFractional = cfg.useFractionalInches || false;
                
                // Both modes round the WHOLE length to the precision they
                // print, then split it into feet and inches - so a fraction
                // that rounds up to a whole inch carries into the inches,
                // and 12 inches carry into the feet. Splitting first and
                // rounding the remainder printed 3,200 mm as 10' 51" (10'
                // 5" and a fraction rounded to "1") and 6,400 mm as
                // 20' 12.0". Inches come straight from the millimeters.
                if (useFractional) {
                    // FRACTIONAL MODE, to the 1/16": e.g., 2' 2 7/8"
                    const FRACTIONS = { 2: ' 1/8', 4: ' 1/4', 6: ' 3/8', 8: ' 1/2',
                                        10: ' 5/8', 12: ' 3/4', 14: ' 7/8' };
                    const feetInches = (mm) => {
                        const sixteenths = Math.round(mm / 25.4 * 16);
                        const feet = Math.floor(sixteenths / 192);
                        const rest = sixteenths - feet * 192;
                        const inches = Math.floor(rest / 16);
                        const frac = rest - inches * 16;
                        const fracText = frac === 0 ? '' : (FRACTIONS[frac] || ` ${frac}/16`);
                        return `${feet}' ${inches}${fracText}"`;
                    };
                    centerLines.push(`W ${feetInches(widthMM)} X H ${feetInches(heightMM)}`);
                } else {
                    // DECIMAL MODE, to the 0.1": e.g., 2' 2.5"
                    const feetInches = (mm) => {
                        const tenths = Math.round(mm / 25.4 * 10);
                        const feet = Math.floor(tenths / 120);
                        const inches = (tenths - feet * 120) / 10;
                        return `${feet}' ${inches.toFixed(1)}"`;
                    };
                    centerLines.push(`W ${feetInches(widthMM)} X H ${feetInches(heightMM)}`);
                }
            }
            if (cfg.showLabelWeight) {
                centerLines.push(weighedNone ? noneLine : `Weight ${weightFigure}${leftOut}`);
            }
        } else if (this.viewMode === 'show-look') {
            // Show Look's Screen Size (#124): the Pixel Map's size line on
            // the Show Look's own switch, so a Show Look export can serve
            // as a content template. A group's label reads the whole
            // wall's size, the way it does on Pixel Map.
            if (cfg.showLabelSizePxShowLook) {
                const text = `W ${figWidth} X H ${figHeight}`;
                centerLines.push(text);
                if (this.showLookLabelsDrawn) this.showLookLabelsDrawn.push({ layerId: cfg.id, kind: 'size', text });
            }
        } else if (this.viewMode === 'data-flow') {
            if (cfg.showDataFlowPortInfo && groupTotals) {
                // The wall's port line, from the roll-up (_groupCenterInfoLine).
                const line = this._groupCenterInfoLine(gplan, groupTotals);
                if (line) centerLines.push(line);
            } else if (cfg.showDataFlowPortInfo && window.app) {
                // Always recompute from current layer state. Cached `_portsRequired`
                // is only refreshed for the currently-selected layer by
                // `updatePortCapacityDisplay`, so other layers' labels would go
                // stale until clicked. `renderDataFlowArrows` ran just above and
                // populated fresh `_autoPortsRequired` on this layer.
                // Both sides converged on the same lesson: ONE authority for
                // "how many ports does this screen need". Upstream's
                // getLayerPortsRequired is the group-aware one (a member fully
                // served by a peer's crossing path needs zero of its own), so
                // it is the one the canvas asks; the rack-side screenPortCount
                // is being reconciled onto it rather than kept as a rival.
                let portsRequired = typeof window.app.getLayerPortsRequired === 'function'
                    ? (window.app.getLayerPortsRequired(layer) || 0) : 0;
                if (portsRequired > 0) {
                    const mains = portsRequired;
                    const backups = portsRequired;
                    centerLines.push(`${mains} Mains, ${backups} Backups | ${mains + backups} Ports`);
                }
            }
        } else if (this.viewMode === 'power') {
            if (cfg.showPowerCircuitInfo && groupTotals) {
                // The wall's circuit line, from the roll-up (_groupCenterInfoLine).
                const line = this._groupCenterInfoLine(gplan, groupTotals);
                if (line) centerLines.push(line);
            } else if (cfg.showPowerCircuitInfo && window.app) {
                // Ungrouped: recompute from current layer state rather than
                // trusting `_powerCircuitsRequired` (only refreshed for the
                // currently-selected layer). `screenCircuitCount` is the shared
                // authority, so the badge, the Power tab, the soca plan and the
                // report all say the same number on a custom-routed screen.
                let circuits = typeof window.app.screenCircuitCount === 'function'
                    ? window.app.screenCircuitCount(layer)
                    : 0;
                if (circuits <= 0 && Array.isArray(layer._powerCircuits)) {
                    circuits = layer._powerCircuits.filter(c => Array.isArray(c) && c.length > 0).length;
                }
                const voltage = parseFloat(layer.powerVoltage) || 0;
                const panelWatts = parseFloat(layer.panelWatts) || 0;
                // blank cabinets draw no power, like hidden ones (the
                // totals' and the circuit packer's rule)
                const equivalentPanels = Array.isArray(layer.panels)
                    ? layer.panels
                        .filter(p => !p.hidden && !p.blank)
                        .reduce((sum, p) => {
                            if (typeof window.app.getPanelLoadFactor === 'function') {
                                return sum + window.app.getPanelLoadFactor(layer, p);
                            }
                            return sum + 1;
                        }, 0)
                    : 0;
                const totalWatts = panelWatts * equivalentPanels;
                let amps1 = voltage > 0 ? (totalWatts / voltage) : 0;
                // the service's line-to-line voltage (1.5, bug fix 3)
                const lineV = typeof window.app.threePhaseLineVoltage === 'function'
                    ? window.app.threePhaseLineVoltage(layer) : voltage;
                let amps3 = voltage > 0 ? (totalWatts / (lineV * 1.73)) : 0;
                // A group member labelling itself (the 'screens' display)
                // reads the same circuit authority the roll-up does, and on a
                // crossing wall that authority hands the wall's ONE combined
                // walk to the first member and zero to every peer. The amps
                // must say the same thing the circuits do: a peer-served
                // member draws no line at all (its cabinets are on the
                // neighbour's circuits, counted there - exactly what the
                // Data label already does for ports), and the member that
                // carries every circuit of the wall carries the wall's load,
                // so its amps come from the roll-up rather than from its own
                // cabinets alone. A member whose circuits are its own keeps
                // its own figure.
                let peerServed = false;
                const screensPlan = (nameMode === 'screens') ? this._groupLabelPlan(layer) : null;
                if (screensPlan && typeof window.app.getGroupTotals === 'function') {
                    if (circuits <= 0) {
                        peerServed = true;
                    } else {
                        const gt = window.app.getGroupTotals(
                            screensPlan.group, this._effectiveLayerCanvasId(layer));
                        if (gt && gt.circuits === circuits && !gt.voltageMismatch) {
                            amps1 = gt.amps1ph || 0;
                            amps3 = gt.amps3ph || 0;
                        }
                    }
                }
                // Counted by box (infoMultiCount): the parts of a multi an
                // Unplug circuit left on one box are one multi, and a
                // circuit on a direct output is on none.
                const multis = circuits > 0
                    ? (typeof window.app.infoMultiCount === 'function'
                        ? window.app.infoMultiCount(layer)
                        : Math.ceil(circuits / 6))
                    : 0;
                if (!(panelWatts > 0)) {
                    // A panel with no power figure (owner, 2026-11-16:
                    // "panels with no power have no power"): no circuits
                    // or amps are made up for it, and the screen says so
                    // until watts are typed.
                    centerLines.push('No power figure');
                } else if (!peerServed) {
                    // On a 3-phase distro the 1φ figure describes no wire
                    // (owner, 2026-11-11): the label reads the 3φ one only.
                    // On a single-phase distro the 3φ one describes no
                    // supply (owner, 2026-12-03): the 1φ one only.
                    const phase = typeof window.app.screenSupplyPhase === 'function'
                        ? window.app.screenSupplyPhase(layer) : null;
                    centerLines.push(phase === 'three'
                        ? `${multis} Multi, ${circuits} Circuits | ${amps3.toFixed(2)}A 3φ`
                        : phase === 'one'
                        ? `${multis} Multi, ${circuits} Circuits | ${amps1.toFixed(2)}A 1φ`
                        : `${multis} Multi, ${circuits} Circuits | ${amps1.toFixed(2)}A 1φ / ${amps3.toFixed(2)}A 3φ`);
                }
            } else {
                // With the circuit figures switched off, a screen with no
                // power figure still says so: it has no circuits to draw,
                // and nothing else on the tab tells why. (A group's own
                // label keeps to the switch: its line is measured ahead by
                // _groupCenterInfoLine.)
                if (!groupTotals && !(parseFloat(layer.panelWatts) > 0)) centerLines.push('No power figure');
            }
        }
        
        // Build Info label clauses (separate bar, at bottom) - only in pixel-map
        // mode. v0.10.7: emit discrete clauses instead of one long string so the
        // draw step can pack them into as many lines as the screen width allows,
        // keeping the whole info bar bound inside the layer instead of spilling
        // past both edges on a narrow screen.
        const infoParts = [];
        if (!memberNamePass && this.viewMode === 'pixel-map' && cfg.showLabelInfo) {
            const aspectRatio = figWidth / figHeight;
            const aspectRatioStr = `${aspectRatio.toFixed(2)}`;
            // v0.11.0: a group has no single Columns X Rows - that is the whole
            // reason it is more than one layer - so it reports how many screens
            // it is built from instead of quoting one member's grid.
            if (groupTotals) {
                infoParts.push(`${groupTotals.memberCount} Screens`);
            } else {
                infoParts.push(`${layer.columns} Columns X ${layer.rows} Rows`);
            }
            infoParts.push(`${activePanels} Cabinets Total`);
            infoParts.push(`Resolution: ${figWidth} X ${figHeight}`);
            infoParts.push(`Aspect Ratio: ${aspectRatioStr}`);
            infoParts.push(weighedNone ? noneLine : `Weight: ${weightFigure}${leftOut}`);
        }
        
        // Use absolute pixel sizes - no scaling with zoom
        let fontSize = cfg.labelsFontSize || 30;
        const padding = 6;

        // Info label uses independent slider value
        const infoFontSize = cfg.infoLabelSize || 14;
        const infoLineHeight = infoFontSize + 4;
        
        // Screen name uses tab-specific size and position settings.
        // Where the name's drag offset lives: the cfg layer, except for the
        // group headline in 'both' - there the first member's fields already
        // position the first member's OWN name, and one stored offset cannot
        // place two labels, so the headline's offsets ride the group object
        // under the same field names.
        const nameCfg = (groupLabelPass && nameMode === 'both') ? gplan.group : cfg;
        let screenNameSize = fontSize; // Default for pixel-map
        let screenNameOffsetX = 0;
        let screenNameOffsetY = 0;

        if (this.viewMode === 'pixel-map') {
            // v0.8.7.7: Pixel Map screen-name size stays tied to the
            // legacy labelsFontSize slider (the default for pixel-map),
            // but the X/Y offset is now read from per-view fields so the
            // user can Shift+Alt+drag the name out of the center stack.
            screenNameOffsetX = nameCfg.screenNameOffsetXPixelMap || 0;
            screenNameOffsetY = nameCfg.screenNameOffsetYPixelMap || 0;
        } else if (this.viewMode === 'cabinet-id') {
            screenNameSize = cfg.screenNameSizeCabinet || 14;
            screenNameOffsetX = nameCfg.screenNameOffsetXCabinet || 0;
            screenNameOffsetY = nameCfg.screenNameOffsetYCabinet || 0;
        } else if (this.viewMode === 'data-flow') {
            screenNameSize = cfg.screenNameSizeDataFlow || 14;
            screenNameOffsetX = nameCfg.screenNameOffsetXDataFlow || 0;
            screenNameOffsetY = nameCfg.screenNameOffsetYDataFlow || 0;
            fontSize = screenNameSize;
        } else if (this.viewMode === 'power') {
            screenNameSize = cfg.screenNameSizePower || 14;
            screenNameOffsetX = nameCfg.screenNameOffsetXPower || 0;
            screenNameOffsetY = nameCfg.screenNameOffsetYPower || 0;
            fontSize = screenNameSize;
        } else if (this.viewMode === 'rigging') {
            // Header/Footer: its own name size and dragged position, the
            // way Power has.
            screenNameSize = cfg.screenNameSizeRigging || 30;
            screenNameOffsetX = nameCfg.screenNameOffsetXRigging || 0;
            screenNameOffsetY = nameCfg.screenNameOffsetYRigging || 0;
            fontSize = screenNameSize;
        } else if (this.viewMode === 'show-look') {
            // v0.8.7.7.3: Show Look gets its own grabbable screen-name offset
            // so the label can be repositioned (and edge-clamped) here too.
            screenNameOffsetX = nameCfg.screenNameOffsetXShowLook || 0;
            screenNameOffsetY = nameCfg.screenNameOffsetYShowLook || 0;
        }

        const screenNameLineHeight = screenNameSize + 4;
        // The centre lines' lead, from the font they are DRAWN in - on Data
        // and Power that is the screen-name size the branch above just put
        // in fontSize, not the Pixel Map slider. Taken before that branch,
        // a 150 px port line was spaced (and boxed) as 30 px type; one line
        // hid it, the wrapped second line landed on the first.
        const lineHeight = fontSize + 4;

        // 2026-09-23: the room a label line has - the screen's drawn width
        // (the whole wall's, for a group) less a pad each side, in the same
        // world units the text is measured in, so zoom cancels out. Every
        // line wider than this is wrapped (_wrapLabelLine) at its own size:
        // the port/circuit and size/weight lines here at the centre-line
        // font, the name below at its own font. The wrapped lines replace
        // the originals in place, so everything downstream - the block's
        // height, its vertical centring, the plate and the text - counts
        // real lines. A line that fits comes back unchanged.
        const maxLabelWidth = Math.max(layerWidth - padding * 2, 1);

        this.ctx.font = `bold ${fontSize}px ${projectFontFamily()}`;
        if (centerLines.length > 0) {
            const wrapped = [];
            centerLines.forEach(line => wrapped.push(...this._wrapLabelLine(line, maxLabelWidth)));
            centerLines.splice(0, centerLines.length, ...wrapped);
        }
        let nameLines = [];
        if (screenName) {
            this.ctx.font = `bold ${screenNameSize}px ${projectFontFamily()}`;
            nameLines = this._wrapLabelLine(screenName, maxLabelWidth);
            this.ctx.font = `bold ${fontSize}px ${projectFontFamily()}`;
        }

        // Pixel Map and Show Look centre the name and the lines under it as
        // one stack; the other tabs centre the name and hang their line
        // beneath it.
        const stacked = this.viewMode === 'pixel-map' || this.viewMode === 'show-look';

        // Calculate total height of ALL center labels (screen name + other labels)
        let totalCenterHeight = 0;
        let screenNameHeight = 0;

        if (screenName) {
            screenNameHeight = nameLines.length * screenNameLineHeight + padding * 2;
            totalCenterHeight += screenNameHeight;
            if (centerLines.length > 0) {
                totalCenterHeight += 5; // Gap between screen name and other labels
            }
        }
        
        if (centerLines.length > 0 && stacked) {
            totalCenterHeight += centerLines.length * lineHeight + padding * 2;
        }
        
        // Start Y position so that ALL labels are centered vertically
        let currentY = centerY - totalCenterHeight / 2;

        // A screen hanging past the canvas edge: its labels slide onto the
        // canvas (_labelHangFrame). Null for a screen wholly on the canvas,
        // which draws exactly as it always has.
        const _hang = this._labelHangFrame(bounds, pageFrame);
        // The name plate is drawn with the lines under it, so the stack can
        // slide as one: its box and its drawing, set in the name block.
        let nameBox = null;
        let drawName = null;
        

        
        // Render Screen Name with WHITE background and BLACK text
        let infoAnchorY = null;
        // v0.8.7.7.2: the offset actually *applied* to the screen name after
        // the out-of-bounds clamp below. The center/info label group must use
        // this same value (not the raw stored offset) so it never diverges
        // from the name, otherwise a name that snapped back to center leaves
        // the size/info bar flung off-bounds where it gets clipped away.
        let _appliedNameOffsetX = 0;
        let _appliedNameOffsetY = 0;
        if (screenName) {
            // Set the name font up-front so we can measure the label box and
            // clamp it fully inside the layer before drawing.
            this.ctx.font = `bold ${screenNameSize}px ${projectFontFamily()}`;
            this.ctx.textAlign = 'center';
            this.ctx.textBaseline = 'middle';

            // The plate is as wide as the widest of the name's lines and as
            // tall as all of them: one line, and this is the old geometry.
            let nameTextWidth = 0;
            nameLines.forEach(line => {
                nameTextWidth = Math.max(nameTextWidth, this.ctx.measureText(line).width);
            });
            const nameWidth = nameTextWidth + padding * 2;
            const nameHeight = nameLines.length * screenNameLineHeight + padding * 2;

            // Baseline (un-offset) anchor for this view mode. Pixel Map (and
            // Show Look) stack the name above the size/info lines; the other
            // tabs center it.
            const baseX = centerX;
            const baseY = stacked
                ? (currentY + screenNameHeight / 2)
                : centerY;

            // Desired position = baseline + the user's drag offset. Offsets are
            // stored in *visual* space; on a mirrored (Back-view) canvas the
            // wrapping scale(-1,1) would flip X, so negate offsetX to undo it.
            // On a turned screen laid out on the page the stored offset is
            // the screen's, turned with it (_labelOffsetToFrame).
            const _frameOffset = this._labelOffsetToFrame(screenNameOffsetX, screenNameOffsetY);
            let screenNameX = baseX + _frameOffset.x;
            let screenNameY = baseY + _frameOffset.y;

            // v0.8.7.7.3: clamp the label box to the layer's edges on EVERY tab
            // (Pixel Map, Cabinet ID, Data, Power) instead of snapping back to
            // center when the drag overshoots. Pinning to the edge lets a name
            // sit at the top of a panel (above an overlapping window layer)
            // while keeping the whole label group on-screen. The applied
            // (post-clamp) delta drives the size/info bar so the group never
            // diverges. If the box is larger than the layer, fall back to
            // centering on that axis.
            const _clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi));
            screenNameX = _clamp(screenNameX, bounds.x + nameWidth / 2, bounds.x + layerWidth - nameWidth / 2);
            screenNameY = _clamp(screenNameY, bounds.y + nameHeight / 2, bounds.y + layerHeight - nameHeight / 2);

            _appliedNameOffsetX = screenNameX - baseX;
            _appliedNameOffsetY = screenNameY - baseY;

            // The 'both' display keeps the group's headline AND the member
            // names on the wall at once, and they must never sit on top of
            // each other - the wall's main section centres exactly where the
            // headline does. Resolved the way the label stack already
            // resolves its own collisions: the headline keeps its place and
            // the member name steps BELOW it, with the stack's own 5px gap.
            // Applied after the offset bookkeeping above so the step is a
            // draw-time dodge, never healed into the stored offsets; skipped
            // while this very name is being dragged so it tracks the cursor
            // out from under the headline.
            if (memberNamePass && nameMode === 'both'
                    && !(this.isDraggingScreenName && window.app && window.app.currentLayer
                        && window.app.currentLayer.id === layer.id)) {
                const gBox = this._bothModeGroupNameBox(plan, layer);
                if (gBox
                        && screenNameX + nameWidth / 2 > gBox.x1
                        && screenNameX - nameWidth / 2 < gBox.x2
                        && screenNameY + nameHeight / 2 > gBox.y1
                        && screenNameY - nameHeight / 2 < gBox.y2) {
                    screenNameY = _clamp(gBox.y2 + 5 + nameHeight / 2,
                        bounds.y + nameHeight / 2,
                        bounds.y + layerHeight - nameHeight / 2);
                }
            }

            const nameX = screenNameX - nameWidth / 2;
            const nameY = screenNameY - nameHeight / 2;

            // v0.8.7.7: cache the label rect in workspace (un-mirrored)
            // coords so a plain mousedown can hit-test it and start a
            // screen-name drag without needing a Shift modifier. Includes
            // the layer's canvas workspace offset and the per-layer Show
            // Look translate (this._renderDx / this._renderDy) so the
            // rect lines up with where the label is actually drawn on
            // screen across multi-canvas / Show Look views.
            nameBox = { x1: nameX, y1: nameY, x2: nameX + nameWidth, y2: nameY + nameHeight };
            // (sx, sy): the stack's slide onto the canvas, 0, 0 unless the
            // screen hangs past its edge.
            drawName = (sx, sy) => {
                const plateX = nameX + sx;
                const plateY = nameY + sy;
                const textX = screenNameX + sx;
                if (!this.exportMode) {
                    // v0.11.0: cached on `cfg`, so a group's single label has a
                    // single owner for the plain-click drag hit-test. The 'both'
                    // headline gets its own key on the same owner: the ordinary
                    // key belongs to that member's own name in that display.
                    // In workspace coordinates, round the plate as drawn
                    // (canvas.js _labelWorkspaceRect).
                    const _nameRect = this._labelWorkspaceRect(layer, plateX, plateY, nameWidth, nameHeight);
                    if (groupLabelPass) cfg._groupNameHitRect = _nameRect;
                    else cfg._screenNameHitRect = _nameRect;
                }

                this.ctx.font = `bold ${screenNameSize}px ${projectFontFamily()}`;
                this.ctx.textAlign = 'center';
                this.ctx.textBaseline = 'middle';
                this.ctx.save();
                // Clip to layer bounds so labels don't overflow the screen
                // edge, except on a screen hanging past the canvas: there
                // the plate was slid whole onto the canvas, and may stand
                // past the screen's visible part when wider than it.
                if (!_hang) {
                    this.ctx.beginPath();
                    this.ctx.rect(bounds.x, bounds.y, layerWidth, layerHeight);
                    this.ctx.clip();
                }

                // Draw WHITE background
                this.ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
                const snappedNameRect = this.snapRect(plateX, plateY, nameWidth, nameHeight);
                this.ctx.fillRect(snappedNameRect.x, snappedNameRect.y, snappedNameRect.width, snappedNameRect.height);

                // Draw BLACK text - each of the name's lines centred on the
                // plate; a single line sits at the plate's centre exactly as
                // before the wrap existed.
                this.ctx.fillStyle = '#000000';
                let nameLineY = plateY + padding + screenNameLineHeight / 2;
                nameLines.forEach(line => {
                    this._fillText(line, this.snap(textX), this.snap(nameLineY));
                    nameLineY += screenNameLineHeight;
                });

                this.ctx.restore();
                this.ctx.font = `bold ${fontSize}px ${projectFontFamily()}`;
            };
            
            // Reset font for other labels
            this.ctx.font = `bold ${fontSize}px ${projectFontFamily()}`;
            if (stacked) {
                currentY += screenNameHeight;
                if (centerLines.length > 0) {
                    currentY += 5; // Gap before other labels
                }
            } else {
                infoAnchorY = nameY + nameHeight + 5;
            }
        }

        // v0.8.7.7: when the user has dragged the screen-name label off
        // its default center position, the other identification labels
        // (port/circuit stats above, "Columns × Rows • Cabinets..." info
        // bar at the bottom) shift by the same offset so the whole label
        // group moves as one unit. Falls back to 0/0 when the layer has
        // no offset for the current view OR no screen name is shown.
        // v0.8.7.7.3: the size/info labels follow the name's *applied*
        // (post-clamp) offset on every tab, so the whole label group always
        // moves as a single unit and can never be clipped off-bounds on its
        // own. _appliedNameOffset is already in visual space (it accounts for
        // Back-view mirroring), so no extra mirror compensation is needed.
        let _labelGroupOffsetX = 0;
        let _labelGroupOffsetY = 0;
        if (screenName) {
            _labelGroupOffsetX = _appliedNameOffsetX;
            _labelGroupOffsetY = _appliedNameOffsetY;

            // v0.8.7.7.3: HEAL a runaway stored offset back to the clamped
            // value. The older snap-to-center clamp let the *stored* offset
            // balloon far past the layer (e.g. a name dragged behind a
            // now-hidden window could reach -1200 on an 840px screen) while
            // the label visually stayed put. That corrupt value persisted in
            // saved files and made the label feel unmovable on the next drag.
            // Writing the post-clamp value back here self-corrects those
            // offsets on the very next render, including right after a file
            // load, so re-dragging always starts from where the label
            // actually sits. Skipped while THIS layer's name is being dragged
            // (so we don't fight the live gesture) and in export.
            const _isDraggingThisName = groupLabelPass
                ? this.isDraggingGroupName
                : (this.isDraggingScreenName
                    && window.app && window.app.currentLayer
                    && window.app.currentLayer.id === cfg.id);
            if (!this.exportMode && !_isDraggingThisName) {
                // Stored offsets are in logical space; _appliedNameOffsetX is
                // in visual space (mirror already applied), so convert X back.
                // Healed onto whichever object the offsets were read from -
                // the layer, or the group for the 'both' headline.
                const _healed = this._labelOffsetToStored(_appliedNameOffsetX, _appliedNameOffsetY);
                const _healX = _healed.x;
                const _healY = _healed.y;
                const _heal = (fx, fy) => {
                    if (Math.abs((nameCfg[fx] || 0) - _healX) > 0.5) nameCfg[fx] = _healX;
                    if (Math.abs((nameCfg[fy] || 0) - _healY) > 0.5) nameCfg[fy] = _healY;
                };
                if (this.viewMode === 'pixel-map') _heal('screenNameOffsetXPixelMap', 'screenNameOffsetYPixelMap');
                else if (this.viewMode === 'cabinet-id') _heal('screenNameOffsetXCabinet', 'screenNameOffsetYCabinet');
                else if (this.viewMode === 'data-flow') _heal('screenNameOffsetXDataFlow', 'screenNameOffsetYDataFlow');
                else if (this.viewMode === 'power') _heal('screenNameOffsetXPower', 'screenNameOffsetYPower');
                else if (this.viewMode === 'rigging') _heal('screenNameOffsetXRigging', 'screenNameOffsetYRigging');
                else if (this.viewMode === 'show-look') _heal('screenNameOffsetXShowLook', 'screenNameOffsetYShowLook');
            }
        }
        
        // Render other center labels with dark background (regular style)
        let linesBox = null;
        if (centerLines.length > 0) {
            this.ctx.textAlign = 'center';
            this.ctx.textBaseline = 'middle';
            
            // Measure text for background
            let maxWidth = 0;
            centerLines.forEach(line => {
                const metrics = this.ctx.measureText(line);
                maxWidth = Math.max(maxWidth, metrics.width);
            });
            
            const bgWidth = maxWidth + padding * 2;
            const bgHeight = centerLines.length * lineHeight + padding * 2;
            // Home: where the block sits with the name at its own home. On
            // Pixel Map and Show Look it is the stack under the name; on
            // Data / Power it hangs under the name plate, and with no name
            // drawn (2026-09-23) it is centred on the wall on its own
            // instead of hanging its top edge from the centre.
            const homeX = centerX - bgWidth / 2;
            const homeY = stacked
                ? currentY
                : (infoAnchorY !== null ? infoAnchorY - _labelGroupOffsetY : centerY - bgHeight / 2);
            // v0.8.7.7: a block never dragged follows the name (the name's
            // applied offset); a dragged one keeps its own place.
            const at = this._placeLabelBlock('lines', cfg, homeX, homeY, bgWidth, bgHeight,
                bounds, _labelGroupOffsetX, _labelGroupOffsetY);
            linesBox = { x1: at.x, y1: at.y, x2: at.x + bgWidth, y2: at.y + bgHeight, bgWidth, bgHeight,
                         own: at.own, stored: at.stored };
        }

        // The name and the lines under it slide onto the canvas as one
        // stack when the screen hangs past its edge; lines dragged to a
        // place of their own slide on their own.
        let _stackDx = 0;
        let _stackDy = 0;
        let _linesDx = 0;
        let _linesDy = 0;
        if (_hang && (nameBox || linesBox)) {
            const together = linesBox && !linesBox.own;
            const boxes = [nameBox, together ? linesBox : null].filter(Boolean);
            if (boxes.length) {
                const shift = this._labelHangShift(_hang, {
                    x1: Math.min(...boxes.map(b => b.x1)), y1: Math.min(...boxes.map(b => b.y1)),
                    x2: Math.max(...boxes.map(b => b.x2)), y2: Math.max(...boxes.map(b => b.y2)),
                });
                _stackDx = shift.dx;
                _stackDy = shift.dy;
            }
            if (together) {
                _linesDx = _stackDx;
                _linesDy = _stackDy;
            } else if (linesBox) {
                const shift = this._labelHangShift(_hang, linesBox);
                _linesDx = shift.dx;
                _linesDy = shift.dy;
            }
        }
        // A binder sheet's name plate kept clear of the wall's lettering
        // (_binderNameDodge): the stack slides as one, the lines with it
        // unless they were dragged to a place of their own.
        if (this.binderNameDodge && (nameBox || linesBox)) {
            const together = linesBox && !linesBox.own;
            const at = (b, dx, dy) => ({ x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy });
            const boxes = [nameBox ? at(nameBox, _stackDx, _stackDy) : null,
                           together ? at(linesBox, _linesDx, _linesDy) : null].filter(Boolean);
            const key = `${groupLabelPass ? 'group' : 'screen'}:${cfg.id}:${layer.id}`;
            const d = boxes.length ? this._binderNameDodge(key, boxes, bounds, layerWidth, layerHeight) : null;
            if (d && (d.x || d.y)) {
                _stackDx += d.x;
                _stackDy += d.y;
                if (together) { _linesDx += d.x; _linesDy += d.y; }
            }
        }
        if (drawName) drawName(_stackDx, _stackDy);

        if (linesBox) {
            const bgX = linesBox.x1 + _linesDx;
            const bgY = linesBox.y1 + _linesDy;
            const { bgWidth, bgHeight } = linesBox;
            this._cacheLabelBlockRect(cfg, '_labelLinesHitRect', layer, bgX, bgY, bgWidth, bgHeight,
                linesBox.stored, _linesDx, _linesDy);
            this.ctx.textAlign = 'center';
            this.ctx.textBaseline = 'middle';

            // Clip to layer bounds so labels don't bleed through higher
            // layers (not on a screen hanging past the canvas: its lines
            // were slid whole onto the canvas)
            this.ctx.save();
            if (!_hang) {
                this.ctx.beginPath();
                this.ctx.rect(bounds.x, bounds.y, layerWidth, layerHeight);
                this.ctx.clip();
            }

            // Draw dark background
            this.ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
            const snappedBgRect = this.snapRect(bgX, bgY, bgWidth, bgHeight);
            this.ctx.fillRect(snappedBgRect.x, snappedBgRect.y, snappedBgRect.width, snappedBgRect.height);

            // Draw white text
            this.ctx.fillStyle = cfg.labelsColor || '#ffffff';
            let yPos = bgY + padding + lineHeight / 2;
            centerLines.forEach(line => {
                this._fillText(line, this.snap(bgX + bgWidth / 2), this.snap(yPos));
                yPos += lineHeight;
            });

            this.ctx.restore();
        }
        
        // Render Info label at bottom with background.
        if (infoParts.length > 0) {
            // Use world coordinates directly (transform is already applied)
            this.ctx.font = `${infoFontSize}px ${projectFontFamily()}`;
            this.ctx.textAlign = 'center';
            this.ctx.textBaseline = 'bottom';

            // v0.10.7: greedily pack the clauses into lines that stay within the
            // layer's inner width, joined by " • ", so the info bar wraps and
            // stacks upward from the bottom edge instead of overflowing the
            // sides of a narrow screen. Wide screens still collapse to one line.
            const sep = ' • ';
            const maxLineWidth = Math.max(layerWidth - padding * 2, infoFontSize * 4);
            const infoLines = [];
            let currentLine = '';
            infoParts.forEach(part => {
                const candidate = currentLine ? currentLine + sep + part : part;
                if (currentLine && this.ctx.measureText(candidate).width > maxLineWidth) {
                    infoLines.push(currentLine);
                    currentLine = part;
                } else {
                    currentLine = candidate;
                }
            });
            if (currentLine) infoLines.push(currentLine);

            // Measure text for background
            let maxWidth = 0;
            infoLines.forEach(line => {
                const metrics = this.ctx.measureText(line);
                maxWidth = Math.max(maxWidth, metrics.width);
            });

            const bgWidth = maxWidth + padding * 2;
            const bgHeight = infoLines.length * infoLineHeight + padding * 2;
            // v0.8.7.7: the bottom-anchored info bar follows the
            // screen-name offset, so a name dragged with the bar never
            // dragged takes the bar along; a bar dragged on its own keeps
            // its own place (_placeLabelBlock).
            const at = this._placeLabelBlock('info', cfg, centerX - bgWidth / 2,
                bottomY - bgHeight - padding, bgWidth, bgHeight,
                bounds, _labelGroupOffsetX, _labelGroupOffsetY);
            let bgX = at.x;
            let bgY = at.y;
            const textX = bgX + bgWidth / 2;
            // On a screen hanging past the canvas it slides onto it too.
            let _infoDx = 0;
            let _infoDy = 0;
            if (_hang) {
                const shift = this._labelHangShift(_hang,
                    { x1: bgX, y1: bgY, x2: bgX + bgWidth, y2: bgY + bgHeight });
                _infoDx = shift.dx;
                _infoDy = shift.dy;
                bgX += shift.dx;
                bgY += shift.dy;
            }
            this._cacheLabelBlockRect(cfg, '_labelInfoHitRect', layer, bgX, bgY, bgWidth, bgHeight,
                at.stored, _infoDx, _infoDy);

            // Draw background
            this.ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
            const snappedInfoRect = this.snapRect(bgX, bgY, bgWidth, bgHeight);
            this.ctx.fillRect(snappedInfoRect.x, snappedInfoRect.y, snappedInfoRect.width, snappedInfoRect.height);

            // Draw text
            this.ctx.fillStyle = cfg.labelsColor || '#ffffff';
            let yPos = bgY + padding + infoLineHeight;
            infoLines.forEach(line => {
                this._fillText(line, this.snap(textX + _infoDx), this.snap(yPos));
                yPos += infoLineHeight;
            });
        }
        
        // Restore context (remove clipping, and the page frame's turn)
        this.ctx.restore();
        if (leavePageFrame) leavePageFrame();
        this._labelTurn = prevLabelTurn;
    },

    // Where a label block ('lines' or 'info', canvas-input.js
    // _labelBlockOffsetFields) is drawn: its top-left {x, y} in the drawing
    // frame, whether it has a place of its own (`own`), and the offset it
    // is drawn at in stored, visual space (`stored`: what a drag starts
    // from). (homeX, homeY) is its top-left with the name at its home;
    // (followX, followY) the name's applied offset, which a block never
    // dragged follows exactly as it always has, so a show drawn before
    // the blocks moved on their own draws the same. A block with its own
    // place is kept whole on the screen the way the name is (on an axis
    // where it is bigger than the screen it is centred), and a stored
    // offset past that is healed back to where it is drawn, as the name's
    // is - not while that block is being dragged, nor in an export.
    _placeLabelBlock(block, cfg, homeX, homeY, w, h, bounds, followX, followY) {
        const f = this._labelBlockOffsetFields(block);
        const sx = f ? cfg[f.x] : undefined;
        const sy = f ? cfg[f.y] : undefined;
        const own = typeof sx === 'number' || typeof sy === 'number';
        if (!own) {
            return { x: homeX + followX, y: homeY + followY, own: false,
                     stored: this._labelOffsetToStored(followX, followY) };
        }
        // the stored place, in the frame the block is laid out in
        // (canvas.js _labelOffsetToFrame: a turned screen's turns with it)
        const { x: ox, y: oy } = this._labelOffsetToFrame(sx, sy);
        const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi));
        const x = clamp(homeX + ox, bounds.x, bounds.x + bounds.width - w);
        const y = clamp(homeY + oy, bounds.y, bounds.y + bounds.height - h);
        const appliedX = x - homeX;
        const appliedY = y - homeY;
        const stored = this._labelOffsetToStored(appliedX, appliedY);
        const dragging = !!(this.isDraggingLabelBlock && this._labelDrag
            && this._labelDrag.block === block && this._labelDrag.owner === cfg);
        if (!this.exportMode && !dragging) {
            if (Math.abs((Number(sx) || 0) - stored.x) > 0.5) cfg[f.x] = stored.x;
            if (Math.abs((Number(sy) || 0) - stored.y) > 0.5) cfg[f.y] = stored.y;
        }
        return { x, y, own: true, stored };
    },

    // Cache a drawn label block's box on its owner for the plain-press
    // grab (canvas-input.js _labelBlockAt), in the same workspace frame as
    // the name's rect (canvas.js _labelWorkspaceRect): the layer's canvas
    // offset and the Show Look shift added, un-mirrored, round the block
    // as drawn. `stored` rides along with the slide onto the canvas (sdx,
    // sdy; a screen hanging past its edge) added, so a drag starts from
    // where the block is drawn and never jumps on its first move. Not in
    // an export, as the name's is not.
    _cacheLabelBlockRect(cfg, key, layer, x, y, w, h, stored, sdx = 0, sdy = 0) {
        if (this.exportMode) return;
        const slide = this._labelOffsetToStored(sdx, sdy);
        const at = { x: stored.x + slide.x, y: stored.y + slide.y };
        cfg[key] = { ...this._labelWorkspaceRect(layer, x, y, w, h), at };
    },

    // THE NAME PLATE ON A BINDER SHEET (release QA, 2026-12-03: on a Power
    // Wiring sheet a home run crossed the plate and a circuit's disc and
    // its OVER badge sat on it, so "SR - MAIN" read "· MAIN"; on a rear
    // Power sheet the plate hid a circuit's cable tag). The plate stands
    // where its tab puts it (the 2026-11-21 ruling) wherever that is clear.
    // Where it would cover a disc, a cable tag, a 2fer pill, a load badge
    // or a box tag - or a line the sheet hands it (`avoid`, the bitmap's
    // pixels: a wiring sheet's runs it could not lay round the plate,
    // app-binder-wiring.js _bwDrawHalf) - the plate and the lines under it
    // take the nearest place on the wall that covers none of them, or the
    // least of them where none is clear. The map's own runs count too: an
    // arrowhead or a run's end is never covered where a place will do,
    // and a place on no run line beats one across it, the least line where
    // every place crosses one (_noteRunForDodge). Never hidden: the tab's Screen
    // Name switch stays the only way off. Binder only: the sheet sets
    // binderNameDodge = { shifts, avoid } for one map's paint
    // (app-binder.js _bPaintMap); the canvas never moves a plate. The
    // shift is worked out on the render that carries the label registry
    // and kept by `key`, so the quiet passes that paint the map again (its
    // split pair) put the plate in the same place. `boxes`: the plate (and
    // its lines) in the frame being drawn in, the shift returned in it.
    _binderNameDodge(key, boxes, bounds, layerWidth, layerHeight) {
        const dodge = this.binderNameDodge;
        if (dodge.shifts && dodge.shifts.has(key)) return dodge.shifts.get(key);
        const probe = this.labelProbe;
        if (!probe) return null;
        let m = null;
        try { m = this.ctx.getTransform(); } catch (e) { m = null; }
        if (!m) return null;
        const px = (b) => {
            const pts = [[b.x1, b.y1], [b.x2, b.y1], [b.x1, b.y2], [b.x2, b.y2]]
                .map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
            const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
            return { x: Math.min(...xs), y: Math.min(...ys),
                     w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
        };
        const clearOf = new Set(['disc', 'tag', 'gang', 'load', 'box']);
        const hair = 2;
        const avoid = probe.filter(b => b && clearOf.has(b.kind) && b.w > 0 && b.h > 0)
            .concat((dodge.avoid || []).filter(b => b && b.w >= 0 && b.h >= 0))
            .map(b => ({ x1: b.x - hair, y1: b.y - hair, x2: b.x + b.w + hair, y2: b.y + b.h + hair }));
        // The runs inside the wall (release QA, 2026-12-03: a tall wall's
        // plate hid its row-6 runs, a rear sheet's the end of the row-1
        // run): an arrowhead and a run's end are lettering too, never
        // covered where any place will do; the runs' lines are covered as
        // little as can be - none where a place covers none
        // (_noteRunForDodge, noted as the runs were drawn).
        avoid.push(...(dodge.marks || []));
        const runs = dodge.runs || [];
        const mine = boxes.map(px);
        // the length of run line inside a box (a segment clipped to it)
        const runIn = (x1, y1, x2, y2) => {
            let s = 0;
            for (const [ax, ay, bx, by] of runs) {
                let t0 = 0, t1 = 1;
                const dx = bx - ax, dy = by - ay;
                const clip = (p, q) => {
                    if (p === 0) return q >= 0;
                    const t = q / p;
                    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
                    return true;
                };
                if (clip(-dx, ax - x1) && clip(dx, x2 - ax) && clip(-dy, ay - y1) && clip(dy, y2 - ay) && t1 > t0) {
                    s += (t1 - t0) * Math.hypot(dx, dy);
                }
            }
            return s;
        };
        // how much of the lettering the stack covers, moved (ox, oy)
        // pixels: { hard, run } - the lettering's area, then the run line's
        // length
        const coverOf = (ox, oy) => {
            let hard = 0, run = 0;
            for (const b of mine) {
                const x1 = b.x + ox, y1 = b.y + oy, x2 = x1 + b.w, y2 = y1 + b.h;
                for (const a of avoid) {
                    const w = Math.min(x2, a.x2) - Math.max(x1, a.x1);
                    if (w <= 0) continue;
                    const h = Math.min(y2, a.y2) - Math.max(y1, a.y1);
                    if (h > 0) hard += w * h;
                }
                if (runs.length) run += runIn(x1, y1, x2, y2);
            }
            return { hard, run };
        };
        const keep = (v) => { if (dodge.shifts) dodge.shifts.set(key, v); return v; };
        // clear of every mark and every run: where its tab puts it
        const clearAt = (c) => c.hard <= 0 && c.run <= 0.5;
        if (clearAt(coverOf(0, 0))) return keep({ x: 0, y: 0 });
        // the places the stack can stand inside the wall, a step apart
        const u = { x1: Math.min(...boxes.map(b => b.x1)), y1: Math.min(...boxes.map(b => b.y1)),
                    x2: Math.max(...boxes.map(b => b.x2)), y2: Math.max(...boxes.map(b => b.y2)) };
        const span = (lo, hi) => (lo > hi ? [0, 0] : [Math.min(0, lo), Math.max(0, hi)]);
        const [x0, x1] = span(bounds.x - u.x1, bounds.x + layerWidth - u.x2);
        const [y0, y1] = span(bounds.y - u.y1, bounds.y + layerHeight - u.y2);
        const step = Math.max(1, (u.y2 - u.y1) / 4, (x1 - x0) / 80, (y1 - y0) / 80);
        const along = (lo, hi) => {
            const out = [0, lo, hi];
            for (let v = step; v <= Math.max(-lo, hi); v += step) { if (v <= hi) out.push(v); if (-v >= lo) out.push(-v); }
            return [...new Set(out)];
        };
        const cands = [];
        for (const dx of along(x0, x1)) for (const dy of along(y0, y1)) cands.push([dx, dy, Math.hypot(dx, dy)]);
        cands.sort((a, b) => a[2] - b[2]);
        // the nearest place covering no mark and no run; else the least
        // marks, then the least run line (a pixel either way is a tie, the
        // nearer kept)
        const better = (c, b) => (c.hard < b.hard - 1 || (c.hard <= b.hard + 1 && c.run < b.run - 1));
        let best = null;
        for (const [dx, dy] of cands) {
            const c = coverOf(m.a * dx + m.c * dy, m.b * dx + m.d * dy);
            if (!best || better(c, best.c)) best = { x: dx, y: dy, c };
            if (clearAt(c)) break;
        }
        return keep(best ? { x: best.x, y: best.y } : { x: 0, y: 0 });
    },

    // Drop a layer's label-block grab rects (renderLayerLabels' hygiene).
    _clearLabelBlockRects(o) {
        if (!o) return;
        if (o._labelLinesHitRect) o._labelLinesHitRect = null;
        if (o._labelInfoHitRect) o._labelInfoHitRect = null;
    },

    // A label is never cut by the canvas edge (2026-11-20). When a screen
    // hangs past the edge of the canvas it is drawn on, its centred labels
    // (the name, the lines under it, the info bar) slide inward until they
    // are whole on the canvas, inside the part of the screen on it. Returns
    // that frame, in the current drawing frame (the Show Look shift taken
    // off): `v` the screen's visible part, `c` the canvas, and per axis
    // which edge the screen hangs past (`lo`: left / top, `hi`: right /
    // bottom). Null for a screen wholly on the canvas, wholly off it (it
    // draws nothing there), on a sheet not bounded by the canvas (the
    // binder's one-screen sheets) or turned in its own frame (a rotated
    // screen's frame is not the canvas's). `pageFrame`: the label is laid
    // out on the page (a group's, or a turned screen's upright label), in
    // the canvas's own frame.
    _labelHangFrame(bounds, pageFrame = false) {
        if (this.ignoreRasterBounds) return null;
        if (this._layerRotating && !pageFrame) return null;
        const rw = this.rasterWidth;
        const rh = this.rasterHeight;
        if (!(rw > 0 && rh > 0)) return null;
        const cx1 = -(this._renderDx || 0);
        const cy1 = -(this._renderDy || 0);
        const c = { x1: cx1, y1: cy1, x2: cx1 + rw, y2: cy1 + rh };
        const bx2 = bounds.x + bounds.width;
        const by2 = bounds.y + bounds.height;
        const lo = { x: bounds.x < c.x1, y: bounds.y < c.y1 };
        const hi = { x: bx2 > c.x2, y: by2 > c.y2 };
        if (!lo.x && !lo.y && !hi.x && !hi.y) return null;
        const v = {
            x1: Math.max(bounds.x, c.x1), y1: Math.max(bounds.y, c.y1),
            x2: Math.min(bx2, c.x2), y2: Math.min(by2, c.y2),
        };
        if (v.x2 <= v.x1 || v.y2 <= v.y1) return null;
        return { v, c, lo, hi };
    },

    // How far `box` ({x1, y1, x2, y2}) slides for the frame `h`
    // (_labelHangFrame): into the screen's visible part, or, when wider
    // (taller) than that part, whole from the canvas edge the screen hangs
    // past. Never past the canvas while the box fits on it.
    _labelHangShift(h, box) {
        const axis = (a1, a2, v1, v2, c1, c2, lo, hi) => {
            const size = a2 - a1;
            let s;
            if (size <= v2 - v1) s = a1 < v1 ? v1 - a1 : (a2 > v2 ? v2 - a2 : 0);
            else if (lo && !hi) s = v1 - a1;
            else if (hi && !lo) s = v2 - a2;
            else s = (v1 + v2) / 2 - (a1 + a2) / 2;
            if (size <= c2 - c1) {
                if (a1 + s < c1) s = c1 - a1;
                if (a2 + s > c2) s = c2 - a2;
            }
            return s;
        };
        return {
            dx: axis(box.x1, box.x2, h.v.x1, h.v.x2, h.c.x1, h.c.x2, h.lo.x, h.hi.x),
            dy: axis(box.y1, box.y2, h.v.y1, h.v.y2, h.c.y1, h.c.y2, h.lo.y, h.hi.y),
        };
    },

    renderLayerOffsets(layer) {
        // Pixel Map's corner readouts, and Show Look's Coordinates (#124):
        // the X, Y of each screen's top-left in the Show Look layout.
        if (this.viewMode !== 'pixel-map' && this.viewMode !== 'show-look') {
            return;
        }
        
        // A grouped wall's Names switch decides whose corners are read out
        // (the owner, 2026-11-16: "both shows both"). Screens: each screen
        // its own. Group: the wall's only, at the corners of the outline
        // its label is placed against, drawn once by the host with the
        // first member's choice of corners, size and colour. Both: each
        // screen's and the wall's, the wall leaving out a corner a screen
        // already reads out on the same spot. Show Look follows the same
        // switch, each figure read where its screen stands in the Show
        // Look (its render offset: the frame here is the screen's own).
        const mode = this._groupNameMode(layer);
        const plan = mode === 'screens' ? null : this._groupLabelPlan(layer);
        const off = (l) => this.getLayerRenderOffset(l);
        if (!plan || mode === 'both') {
            // v0.9.3: the rotated footprint, so the readouts sit at the
            // rotated screen's corners and report that orientation's
            // coordinates.
            this._renderCornerReadouts(layer, this.getLayerFootprintBounds(layer),
                null, null, null, off(layer));
        }
        if (plan && plan.host === layer) {
            const shown = mode !== 'both' ? [] : plan.members.flatMap(m =>
                this._cornerReadouts(m, this.getLayerFootprintBounds(m), off(m))
                    .filter(c => c.show).map(c => c.align + c.baseline + c.text));
            this._renderCornerReadouts(plan.cfg, this._groupUnionBounds(plan.members, layer),
                plan, layer, c => shown.includes(c.align + c.baseline + c.text), off(layer));
        }
    },

    // The corner readouts of `bounds`, with `cfg`'s ticks. `off` is the
    // frame's render offset ({dx, dy}, the Show Look shift): `x`/`y` are
    // where a readout is drawn in the frame, `vx`/`vy` where that is on the
    // canvas, and the text reads the canvas figures.
    _cornerReadouts(cfg, bounds, off = null) {
        if (this.viewMode === 'show-look') return this._showLookCoordReadouts(cfg, bounds, off);
        const layerWidth = bounds.width;
        const layerHeight = bounds.height;

        // Calculate actual corner positions
        // Since pixels are zero-indexed:
        // - Top-left starts at offset_x, offset_y (e.g., 0, 0)
        // - Top-right is at offset_x + width - 1 (e.g., 0 + 1024 - 1 = 1023)
        // - Bottom-left is at offset_y + height - 1 (e.g., 0 + 640 - 1 = 639)
        // - Bottom-right is at both -1 (e.g., 1023, 639)
        const tlX = bounds.x;
        const tlY = bounds.y;
        const trX = bounds.x + layerWidth - 1;  // Account for zero-indexing
        const trY = bounds.y;
        const blX = bounds.x;
        const blY = bounds.y + layerHeight - 1;  // Account for zero-indexing
        const brX = bounds.x + layerWidth - 1;   // Account for zero-indexing
        const brY = bounds.y + layerHeight - 1;  // Account for zero-indexing
        
        return [
            { x: tlX, y: tlY, vx: tlX, vy: tlY, text: `X ${tlX}, Y ${tlY}`, show: cfg.showOffsetTL, align: 'left', baseline: 'top', offsetX: 5, offsetY: 5 },
            { x: trX, y: trY, vx: trX, vy: trY, text: `X ${trX}, Y ${trY}`, show: cfg.showOffsetTR, align: 'right', baseline: 'top', offsetX: -5, offsetY: 5 },
            { x: blX, y: blY, vx: blX, vy: blY, text: `X ${blX}, Y ${blY}`, show: cfg.showOffsetBL, align: 'left', baseline: 'bottom', offsetX: 5, offsetY: -5 },
            { x: brX, y: brY, vx: brX, vy: brY, text: `X ${brX}, Y ${brY}`, show: cfg.showOffsetBR, align: 'right', baseline: 'bottom', offsetX: -5, offsetY: -5 }
        ];
    },

    // Show Look's Coordinates (#124): one readout, the X, Y of the top-left
    // of `bounds` where it stands in the Show Look layout, the figure a
    // content designer places artwork at. A screen hanging off the canvas's
    // top or left edge still reads its true (negative) figure; the plate
    // pins to the part of the screen that is on the canvas, so the template
    // never loses it.
    _showLookCoordReadouts(cfg, bounds, off = null) {
        const dx = off ? off.dx : 0;
        const dy = off ? off.dy : 0;
        const vx = bounds.x + dx;
        const vy = bounds.y + dy;
        const ax = Math.max(vx, 0);
        const ay = Math.max(vy, 0);
        // Pinned past the screen's own right or bottom edge, the plate would
        // stand on nothing: the screen is off the canvas, and says nothing.
        const onScreen = ax < vx + bounds.width && ay < vy + bounds.height;
        return [
            { x: ax - dx, y: ay - dy, vx: onScreen ? ax : -1, vy: onScreen ? ay : -1,
              text: `X ${vx}, Y ${vy}`, show: !!cfg.showOffsetTLShowLook,
              align: 'left', baseline: 'top', offsetX: 5, offsetY: 5 }
        ];
    },

    // Draws `cfg`'s ticked readouts at the corners of `bounds`, leaving out
    // any corner `skip` picks. A group's (`plan`, drawn by `host`) goes under
    // whatever covers the wall. `off`: the frame's render offset.
    _renderCornerReadouts(cfg, bounds, plan = null, host = null, skip = null, off = null) {
        const corners = this._cornerReadouts(cfg, bounds, off).filter(c => c.show && !(skip && skip(c)));
        if (!corners.length) return;

        // Save context and clip to active raster bounds (translate-aware)
        this.ctx.save();
        this._clipToActiveRaster();
        if (plan) this._clipOutGroupCovers(plan, host);

        // Use absolute pixel sizes - no scaling with zoom
        const fontSize = cfg.labelsFontSize || 30;
        const padding = 4;
        
        this.ctx.font = `${fontSize}px ${projectFontFamily()}`;
        // A screen hanging past the canvas: each readout's plate slides
        // whole onto the canvas (_labelHangFrame); null otherwise, and the
        // readouts draw exactly as they always have.
        const hang = this._labelHangFrame(bounds, !!plan);
        
        corners.forEach(corner => {
            // Skip if corner is outside raster bounds (where it is on the
            // canvas: the frame may carry a Show Look shift), unless the
            // raster bounds nothing here (a binder sheet's one screen,
            // ignoreRasterBounds)
            if (!this.ignoreRasterBounds
                && (corner.vx < 0 || corner.vx >= this.rasterWidth || corner.vy < 0 || corner.vy >= this.rasterHeight)) {
                return;
            }
            
            if (this.viewMode === 'show-look' && this.showLookLabelsDrawn) {
                this.showLookLabelsDrawn.push({ layerId: cfg.id, kind: 'coords', text: corner.text });
            }

            // Use world coordinates directly (transform is already applied)
            const worldX = corner.x + corner.offsetX;
            const worldY = corner.y + corner.offsetY;
            
            // Measure text for background
            const metrics = this.ctx.measureText(corner.text);
            const textWidth = metrics.width;
            const textHeight = fontSize;
            
            let bgX, bgY;
            if (corner.align === 'left') {
                bgX = worldX;
            } else {
                bgX = worldX - textWidth - padding * 2;
            }
            
            if (corner.baseline === 'top') {
                bgY = worldY;
            } else {
                bgY = worldY - textHeight - padding * 2;
            }
            let slideX = 0;
            let slideY = 0;
            if (hang) {
                const shift = this._labelHangShift(hang, { x1: bgX, y1: bgY,
                    x2: bgX + textWidth + padding * 2, y2: bgY + textHeight + padding * 2 });
                slideX = shift.dx;
                slideY = shift.dy;
                bgX += slideX;
                bgY += slideY;
            }
            
            // Draw background
            this.ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
            const snappedCornerRect = this.snapRect(bgX, bgY, textWidth + padding * 2, textHeight + padding * 2);
            this.ctx.fillRect(snappedCornerRect.x, snappedCornerRect.y, snappedCornerRect.width, snappedCornerRect.height);
            
            // Draw text
            this.ctx.fillStyle = cfg.labelsColor || '#ffffff';
            this.ctx.textAlign = corner.align;
            this.ctx.textBaseline = corner.baseline;
            
            const textX = (corner.align === 'left' ? worldX + padding : worldX - padding) + slideX;
            const textY = (corner.baseline === 'top' ? worldY + padding : worldY - padding) + slideY;

            this._fillText(corner.text, this.snap(textX), this.snap(textY));
        });
        
        this.ctx.restore();
    },
});
