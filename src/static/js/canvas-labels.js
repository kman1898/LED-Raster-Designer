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
// the cabinet's color under it (5 px until 2026-10-17, when the owner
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
    // labeled A1 - a tech reading the map cannot tell them apart.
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
    // whole group in favor of the wall's sequential numbers (one consistent
    // map, every cabinet distinct) rather than drawing two A1s or inventing a
    // sub-number.
    //
    // Hidden and blank cabinets keep today's treatment exactly: both consume a
    // number (panel.number counts every grid cell), blank ones are labeled,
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
    // to today's behavior rather than throwing mid-render or returning NaN.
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
        // the whole group in favor of the wall's sequential numbers -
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
        // Centered, the anchor is the cabinet's center, so the taller of the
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
        // (a half-tile's, where there is one) - so neighboring cabinets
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
            // a language written without spaces: where a line may end
            // (i18n.js pieces; any other word is one piece)
            { parts: lrdI18n.pieces, keep: '', join: '' },
        ];
        const wrap = (t, level) => {
            if (fits(t) || level >= LEVELS.length) return [t];
            const { sep, keep, join, parts } = LEVELS[level];
            const raw = parts ? parts(t) : t.split(sep);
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
            return _t('{mains} Mains, {backups} Backups | {ports} Ports', { mains, backups, ports: mains + backups });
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
            if (unset > 0 && unset >= (Number(groupTotals.memberCount) || 0)) return _t('No power figure');
            const tail = unset > 0
                ? ` ${_tn('(+{n} screen with no power figure)', '(+{n} screens with no power figure)', unset)}` : '';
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
                return _t('{multis} Multi, {circuits} Circuits | Mixed voltage: {volts} V', { multis, circuits, volts }) + tail;
            }
            const amps1 = groupTotals.amps1ph || 0;
            const amps3 = groupTotals.amps3ph || 0;
            // both figures, as a screen's own label reads (owner, 2026-12-15)
            return _t('{multis} Multi, {circuits} Circuits | {single}A 1φ / {three}A 3φ',
                { multis, circuits, single: amps1.toFixed(2), three: amps3.toFixed(2) }) + tail;
        }
        return null;
    },

    // ---- NAMES KEEP OFF THE CIRCUITS' OWN WRITING ----------------------------
    //
    // On Data and Power a screen's name stands in the middle of the wall
    // unless it was dragged, and the middle of the wall is where circuits
    // run: the name's plate hid the cable tag a tech needs to read. A name at
    // its automatic place steps the least distance to where it covers no
    // bubble, no cable tag, no 2fer or 3fer pill, no port load and no multi
    // band. A name somebody dragged is never moved: whatever it covers is
    // drawn over it (_marksOverNames). The step is worked out as the map is
    // drawn and never stored, so opening a show changes nothing in it.
    //
    // A `mark` is one of those pieces as it was painted this frame:
    //   kind, text, owner (its screen), cross (a run over a group's members)
    //   x, y, w, h   its box on the page, the pan and zoom taken off
    //   m            the transform it is painted under, the same way
    //   paint        paints it again
    // this._marks holds a frame's, { list, cuts, at, rec, frozen }: `rec` while
    // the label pass is painting them, `cuts` how many were down when a
    // screen's name was drawn, `frozen` for a list already whole (a pass that
    // only moves the view keeps the last one's; _dryNameMarks makes one).

    _newMarks(rec) {
        return { list: [], cuts: new Map(), at: new Map(), rec, frozen: false, owner: null };
    },

    // A frame starts, at the pan (x, y): on Data and Power its marks are taken
    // down as the runs are painted, or are the last frame's where only the
    // view moved. Where the runs are not in this pass there are none yet.
    _startNameMarks(x, y) {
        this._marks = null;
        this._dryMarks = null;
        this._namesPlaced = [];
        this._markBase = { z: this.zoom || 1, x, y };
        const runs = this.viewMode === 'data-flow' ? 'Data' : this.viewMode === 'power' ? 'Power' : null;
        const kept = this._marksKept;
        if (!runs || this._idmPass) return;
        if (this._planReuse && !this.exportMode && !this.renderStages && kept
                && kept.view === this.viewMode && kept.epoch === this._planEpoch) {
            this._marks = kept.marks;
        } else if (this._stageOn(runs)) {
            this._marks = this._newMarks(false);
        }
    },

    // The label pass is over: its marks serve the frames that only move the
    // view, and nothing more is taken down.
    _keepNameMarks() {
        const marks = this._marks;
        this._dryMarks = null;
        if (!marks) return;
        marks.rec = false;
        marks.frozen = true;
        marks.owner = null;
        if (!this.exportMode && !this.renderStages) {
            this._marksKept = { marks, view: this.viewMode, epoch: this._planEpoch };
        }
    },

    // The transform in force, for a mark about to be painted; null when
    // nobody is taking them down.
    _markMatrix() {
        return this._marks && this._marks.rec ? this.ctx.getTransform() : null;
    },

    // `layer`'s runs are drawn next, in the frame in force: the marks taken
    // down from here are its own.
    _marksOf(layer) {
        const m = this._markMatrix();
        if (!m) return;
        this._marks.owner = layer;
        this._marks.at.set(layer, this._markRelative(m));
    },

    // A transform with the pan and zoom taken off.
    _markRelative(m) {
        const b = this._markBase;
        return [m.a / b.z, m.b / b.z, m.c / b.z, m.d / b.z, (m.e - b.x) / b.z, (m.f - b.y) / b.z];
    },

    // Take a mark down: its box (x, y, w, h) in the transform `boxM`, and
    // `paint` under `m` (both from _markMatrix; `m` alone where the two are
    // the same).
    _nameMark(kind, text, x, y, w, h, m, paint, boxM = m) {
        const marks = this._marks;
        if (!marks || !marks.rec || !m) return;
        const b = this._markBase;
        const at = (px, py) => [(boxM.a * px + boxM.c * py + boxM.e - b.x) / b.z,
                                (boxM.b * px + boxM.d * py + boxM.f - b.y) / b.z];
        const [ax, ay] = at(x, y), [bx, by] = at(x + w, y + h);
        if (![ax, ay, bx, by].every(Number.isFinite)) return;
        marks.list.push({
            kind, text, owner: marks.owner || null, cross: !!this._crossMemberPass,
            x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay),
            m: this._markRelative(m),
            mirror: this._mirror, upright: this._keepTextUpright, turn: this._activeRotationRad, paint,
        });
    },

    // A circuit's or port's bubble: { x, y, r, lines, size, font, fill, ink,
    // rim } (`rim` the printer page's line width, 0 for none), painted and
    // taken down as a mark.
    _drawLabelDisc(d) {
        this._nameMark('disc', d.lines.join(' '), d.x - d.r, d.y - d.r, d.r * 2, d.r * 2,
            this._markMatrix(), () => this._paintLabelDisc(d));
        this._paintLabelDisc(d);
    },

    _paintLabelDisc(d) {
        this.ctx.fillStyle = d.fill;
        this.ctx.beginPath();
        this.ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        this.ctx.fill();
        if (d.rim) {
            this.ctx.save();
            this.ctx.setLineDash([]);
            this.ctx.lineWidth = d.rim;
            this.ctx.strokeStyle = PRINTER_INK;
            this.ctx.stroke();
            this.ctx.restore();
        }
        this.ctx.fillStyle = d.ink;
        this.ctx.font = d.font;
        this.ctx.textAlign = 'center';
        this.ctx.textBaseline = 'middle';
        this._fillWrappedLabel(d.lines, d.x, d.y, d.size);
    },

    // This frame's marks, as far as a name can ask for them: the ones the
    // label pass has painted, or - where the runs are not painted before the
    // name is (a stage drawn alone, the breakout boxes laying out round the
    // names) - the ones it would paint.
    _nameMarks() {
        const marks = this._marks;
        if (marks && (marks.rec || marks.frozen)) return marks;
        this._marks = this._dryMarks ? this._dryMarks() : null;
        return this._marks;
    },

    // The frame's runs drawn onto a scratch canvas, in the label pass's own
    // order and frames, for the marks alone. `turns`: _labelPasses' own;
    // `inFrame`: the pass's _inLayerFrame.
    _dryNameMarks(turns, inFrame) {
        const c = document.createElement('canvas');
        c.width = 1;
        c.height = 1;
        const marks = this._newMarks(true);
        const app = window.app;
        const power = this.viewMode === 'power';
        // (asked for from inside a screen's own frame too, which the pass
        // below leaves as it enters others: all of it is put back)
        const held = ['ctx', 'labelProbe', '_labelProbeRadii', '_rlFrame', '_crossMemberOwners', '_crossMemberPass',
                      '_tagSideMemo', '_marks', '_markBase', '_activeRenderCanvas', '_mirror', '_renderDx', '_renderDy',
                      '_layerRotating', '_keepTextUpright', '_activeRotationRad', '_inPageFrame', '_labelTurn',
                     ].map(k => [k, this[k]]);
        const quiet = app ? app._binderQuietPass : undefined;
        try {
            Object.assign(this, { ctx: c.getContext('2d'), labelProbe: null, _labelProbeRadii: null, _rlFrame: null,
                                  _crossMemberOwners: [], _crossMemberPass: false, _tagSideMemo: new Map(),
                                  _marks: marks, _markBase: { z: 1, x: 0, y: 0 }, _activeRenderCanvas: null,
                                  _mirror: false, _renderDx: 0, _renderDy: 0, _layerRotating: false,
                                  _keepTextUpright: false, _activeRotationRad: 0, _inPageFrame: false, _labelTurn: 0 });
            // (a binder wiring sheet watching for bubbles looks away)
            if (app) app._binderQuietPass = true;
            turns.forEach(turn => {
                const drawn = turn.layers.filter(l => l && l.visible && !this._soloApart(l));
                drawn.forEach(layer => inFrame(layer, null, () => {
                    this._marksOf(layer);
                    if (power) {
                        this.renderPowerArrows(layer);
                        if (layer.showSocaBrackets === true) this.renderSocaBrackets(layer);
                    } else {
                        this.renderDataFlowArrows(layer);
                    }
                    marks.cuts.set(layer.id, marks.list.length);
                }));
                this._renderCrossMemberPaths(power ? 'power' : 'data');
                drawn.forEach(l => { if (this._memberLabelsDeferred(l)) marks.cuts.set(l.id, marks.list.length); });
            });
        } finally {
            held.forEach(([k, v]) => { this[k] = v; });
            if (app) app._binderQuietPass = quiet;
        }
        marks.rec = false;
        marks.frozen = true;
        marks.owner = null;
        return marks;
    },

    // The frame a name is laid out in, against the marks' own: { to(box) a
    // page box in the name's frame, from(box) the other way }.
    _nameFrame() {
        const t = this.ctx.getTransform(), b = this._markBase;
        const a = t.a / b.z, bb = t.b / b.z, c = t.c / b.z, d = t.d / b.z;
        const e = (t.e - b.x) / b.z, f = (t.f - b.y) / b.z;
        const det = a * d - bb * c;
        if (!det) return null;
        const hull = (p, q) => ({ x1: Math.min(p[0], q[0]), y1: Math.min(p[1], q[1]),
                                  x2: Math.max(p[0], q[0]), y2: Math.max(p[1], q[1]) });
        const inv = (x, y) => [(d * (x - e) - c * (y - f)) / det, (a * (y - f) - bb * (x - e)) / det];
        const fwd = (x, y) => [a * x + c * y + e, bb * x + d * y + f];
        return { to: (r) => hull(inv(r.x1, r.y1), inv(r.x2, r.y2)),
                 from: (r) => hull(fwd(r.x1, r.y1), fwd(r.x2, r.y2)) };
    },

    // The marks a name of `layer` could meet inside `area` (a box in the
    // name's frame), as { box, mark }. Its own screen's and its group's; of
    // another screen's only what hangs off that screen (a multi's band under
    // the wall above), since the rest lies under this one.
    _marksNear(layer, frame, area) {
        const marks = this._nameMarks();
        if (!marks || !frame) return [];
        const cut = marks.cuts.has(layer.id) ? marks.cuts.get(layer.id) : marks.list.length;
        const page = frame.from(area);
        const ours = new Set([layer, ...((window.app && window.app.groupMembersOf(layer)) || [])]);
        const walls = new Map();
        const hangsOff = (k) => {
            const t = marks.at.get(k.owner);
            if (!t) return true;
            if (!walls.has(k.owner)) {
                const w = this.getLayerBounds(k.owner);
                const at = (x, y) => [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]];
                walls.set(k.owner, [at(w.x, w.y), at(w.x + w.width, w.y + w.height)]);
            }
            const [p, q] = walls.get(k.owner), x = k.x + k.w / 2, y = k.y + k.h / 2;
            return x < Math.min(p[0], q[0]) || x > Math.max(p[0], q[0]) || y < Math.min(p[1], q[1]) || y > Math.max(p[1], q[1]);
        };
        const out = [];
        for (let i = 0; i < cut; i++) {
            const k = marks.list[i];
            if (k.x >= page.x2 || k.x + k.w <= page.x1 || k.y >= page.y2 || k.y + k.h <= page.y1) continue;
            if (!ours.has(k.owner) && !hangsOff(k)) continue;
            out.push({ box: frame.to({ x1: k.x, y1: k.y, x2: k.x + k.w, y2: k.y + k.h }), mark: k });
        }
        return out;
    },

    // The cabinets a name of `layer` lies over, as boxes in its frame: its
    // own, or every member's of the group it is the name of.
    _nameCabinets(layer, gplan) {
        const upright = !!gplan || this._inPageFrame;
        const host = this.getLayerRenderOffset(layer);
        const out = [];
        (gplan ? gplan.members : [layer]).forEach(m => {
            const fr = upright ? this._layerDrawFrame(m) : null;
            (m.panels || []).forEach(p => {
                if (p.hidden) return;
                let a = { x: p.x, y: p.y }, b = { x: p.x + p.width, y: p.y + p.height };
                if (fr) {
                    a = this._drawnPoint(fr, a.x, a.y);
                    b = this._drawnPoint(fr, b.x, b.y);
                }
                const dx = fr ? fr.off.dx - host.dx : 0, dy = fr ? fr.off.dy - host.dy : 0;
                out.push({ x1: Math.min(a.x, b.x) + dx, y1: Math.min(a.y, b.y) + dy,
                           x2: Math.max(a.x, b.x) + dx, y2: Math.max(a.y, b.y) + dy });
            });
        });
        return out;
    },

    // The nearest place to (hx, hy) for the middle of a w by h box inside
    // `lim` where it lies over none of `obs`, `gap` off each: { x, y, cost },
    // or null. Near a tie a seam between two rows of cabinets (`wall.seams`)
    // wins over a place across a row, where the runs are, and a place on the
    // cabinets over one off them. Exact: going across at any height, the
    // nearest clear place is where it stands or beside an obstacle; going up
    // and down only the heights where one starts or ends can be nearest.
    _nearestClearSpot(w, h, hx, hy, lim, obs, gap, wall) {
        const lo = (a, b, s) => (b - a < s ? (a + b) / 2 : a + s / 2);
        const hi = (a, b, s) => (b - a < s ? (a + b) / 2 : b - s / 2);
        const x1 = lo(lim.x1, lim.x2, w), x2 = hi(lim.x1, lim.x2, w);
        const y1 = lo(lim.y1, lim.y2, h), y2 = hi(lim.y1, lim.y2, h);
        const seams = new Set((wall.seams || []).filter(y => y >= y1 && y <= y2));
        const ys = new Set([Math.min(Math.max(hy, y1), y2), y1, y2, ...seams]);
        for (const o of obs) {
            for (const y of [o.y1 - gap - h / 2, o.y2 + gap + h / 2]) if (y >= y1 && y <= y2) ys.add(y);
        }
        const onSeam = (y) => [...seams].some(s => Math.abs(s - y) < 1);
        const step = wall.step || h;
        const off = (x, y) => {
            if (!wall.cabinets.length) return 0;
            let on = 0;
            for (const c of wall.cabinets) {
                on += Math.max(0, Math.min(c.x2, x + w / 2) - Math.max(c.x1, x - w / 2))
                    * Math.max(0, Math.min(c.y2, y + h / 2) - Math.max(c.y1, y - h / 2));
            }
            return Math.max(0, 1 - on / (w * h));
        };
        let best = null;
        for (const y of [...ys].sort((a, b) => Math.abs(a - hy) - Math.abs(b - hy) || a - b)) {
            if (best && Math.abs(y - hy) >= best.cost) break;
            const shut = obs.filter(o => o.y1 - gap - h / 2 < y - 1e-6 && o.y2 + gap + h / 2 > y + 1e-6)
                .map(o => [o.x1 - gap - w / 2, o.x2 + gap + w / 2]).sort((a, b) => a[0] - b[0]);
            const blocked = (x) => shut.some(([a, b]) => x > a + 1e-6 && x < b - 1e-6);
            const at = [Math.min(Math.max(hx, x1), x2)];
            for (const [a, b] of shut) at.push(a, b);
            for (const x of at) {
                if (x < x1 || x > x2 || blocked(x)) continue;
                const d = Math.hypot(x - hx, y - hy);
                let cost = d + (d > 0.5 && !onSeam(y) ? step * 0.15 : 0);
                if (best && cost >= best.cost - 0.25) continue;
                cost += off(x, y) * step * 0.5;
                if (!best || cost < best.cost - 0.25) best = { x, y, cost };
            }
        }
        return best;
    },

    // Nowhere is clear: the place for the box that covers the least of `obs`,
    // the nearest one of those.
    _leastCoveringSpot(w, h, hx, hy, lim, obs) {
        const span = (a, b, s, home, edges) => {
            if (b - a <= s) return [(a + b) / 2];
            const lo = a + s / 2, hi = b - s / 2;
            const out = new Set([Math.min(Math.max(home, lo), hi), lo, hi]);
            for (let i = 1; i < 24; i++) out.add(lo + (hi - lo) * i / 24);
            edges.forEach(v => { if (v >= lo && v <= hi) out.add(v); });
            return [...out];
        };
        const near = obs.slice(0, 40);
        const xs = span(lim.x1, lim.x2, w, hx, near.flatMap(o => [o.x1 - w / 2, o.x2 + w / 2]));
        const ys = span(lim.y1, lim.y2, h, hy, near.flatMap(o => [o.y1 - h / 2, o.y2 + h / 2]));
        let best = null;
        for (const y of ys) {
            for (const x of xs) {
                let over = 0;
                for (const o of obs) {
                    over += Math.max(0, Math.min(o.x2, x + w / 2) - Math.max(o.x1, x - w / 2))
                        * Math.max(0, Math.min(o.y2, y + h / 2) - Math.max(o.y1, y - h / 2));
                }
                const d = Math.hypot(x - hx, y - hy);
                if (!best || over < best.over - 1 || (over <= best.over + 1 && d < best.d - 0.25)) best = { x, y, over, d };
            }
        }
        return best;
    },

    // How far the name and the lines under it step off the circuits' marks:
    // { name: { dx, dy, k }, lines: { dx, dy } } in the label's own frame,
    // `k` the size the name is drawn at (1, less only where it is clear
    // nowhere at its own size). `o`: { layer, cfg, gplan, headline, lim (the
    // box both are kept in), name, lines (their boxes as laid out; null
    // where there is none, or where it is not this pass's to move), avoid
    // (more boxes to stay off) }.
    // Name and lines move as one; where they fit nowhere together, or only
    // much further off, each finds its own place.
    // The place is kept (_nameSpots) while what it was worked out from holds
    // still to within half a pixel, so a name does not flicker between two
    // equal places, and paper, picture and screen show the same one.
    _nameStep(o) {
        const { layer, cfg, gplan, headline, lim, name, lines } = o;
        const still = { name: { dx: 0, dy: 0, k: 1 }, lines: { dx: 0, dy: 0 } };
        if (!name && !lines) return still;
        const spots = this._nameSpots || (this._nameSpots = new Map());
        const key = `${(headline ? (gplan.group && gplan.group.id) : layer.id)}|${headline ? 1 : 0}|${gplan ? 1 : 0}|${this.viewMode}`
            + `|${this._mirror ? 1 : 0}|${this._inPageFrame ? 1 : 0}|${name ? 1 : 0}`;
        const had = spots.get(key);
        // a line block being dragged off the name leaves the name where it is
        if (had && this.isDraggingLabelBlock && this._labelDrag && this._labelDrag.owner === cfg) return had.step;
        const frame = this._nameFrame();
        const marks = this._marksNear(layer, frame, lim).map(k => k.box);
        const avoid = (o.avoid || []).filter(Boolean);
        const sig = [lim.x2 - lim.x1, lim.y2 - lim.y1];
        [name, lines, ...marks, ...avoid].forEach(b => {
            if (b) sig.push(b.x1 - lim.x1, b.y1 - lim.y1, b.x2 - lim.x1, b.y2 - lim.y1);
        });
        if (had && had.sig.length === sig.length && had.both === !!(name && lines)
                && sig.every((v, i) => Math.abs(v - had.sig[i]) <= 0.5)) return had.step;
        const step = this._workOutNameStep({ layer, gplan, lim, name, lines, marks, avoid }) || still;
        if (spots.size > 4000) spots.clear();
        spots.set(key, { sig, both: !!(name && lines), step });
        return step;
    },

    _workOutNameStep({ layer, gplan, lim, name, lines, marks, avoid }) {
        const obs = [...marks, ...avoid];
        const size = (b) => ({ w: b.x2 - b.x1, h: b.y2 - b.y1, x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 });
        const clear = (b) => !obs.some(o => Math.min(b.x2, o.x2) - Math.max(b.x1, o.x1) > 0.5
            && Math.min(b.y2, o.y2) - Math.max(b.y1, o.y1) > 0.5);
        const parts = [name, lines].filter(Boolean);
        if (!parts.length || parts.every(clear)) return null;
        const cabinets = this._nameCabinets(layer, gplan);
        const edges = new Map();
        cabinets.forEach(c => [c.y1, c.y2].forEach(y => { const r = Math.round(y); if (!edges.has(r)) edges.set(r, y); }));
        const seams = [...edges.values()].sort((a, b) => a - b).slice(1, -1);
        const tall = cabinets.length ? Math.min(...cabinets.map(c => c.y2 - c.y1)) : 0;
        const wall = { cabinets, seams, step: tall || size(parts[0]).h };
        const find = (s, more = []) => {
            const all = more.length ? obs.concat(more) : obs;
            const gap = Math.max(2, Math.min(8, wall.step * 0.04));
            return this._nearestClearSpot(s.w, s.h, s.x, s.y, lim, all, gap, wall)
                || this._nearestClearSpot(s.w, s.h, s.x, s.y, lim, all, 0, wall);
        };
        const boxAt = (p, w, h) => ({ x1: p.x - w / 2, y1: p.y - h / 2, x2: p.x + w / 2, y2: p.y + h / 2 });
        // the lines on their own: under the name (at `at`), or as near that
        // as they can be
        const linesBy = (at) => {
            if (!lines) return { dx: 0, dy: 0, cost: 0 };
            const s = size(lines);
            const home = at ? { ...s, x: s.x + at.dx, y: at.box.y2 + (lines.y1 - name.y2) + s.h / 2 } : s;
            const taken = at ? [at.box] : [];
            const p = find(home, taken) || this._leastCoveringSpot(s.w, s.h, home.x, home.y, lim, obs.concat(taken));
            return { dx: p.x - s.x, dy: p.y - s.y, cost: Math.hypot(p.x - home.x, p.y - home.y) + (p.over ? 1e6 : 0) };
        };
        if (!name) {
            const l = linesBy(null);
            return { name: { dx: 0, dy: 0, k: 1 }, lines: { dx: l.dx, dy: l.dy } };
        }
        const n = size(name);
        const apart = (p, k) => {
            const at = { dx: p.x - n.x, dy: p.y - n.y, box: boxAt(p, n.w * k, n.h * k) };
            const l = linesBy(lines ? at : null);
            return { cost: p.cost + l.cost, step: { name: { dx: at.dx, dy: at.dy, k }, lines: { dx: l.dx, dy: l.dy } } };
        };
        const alone = find(n);
        const own = alone ? apart(alone, 1) : null;
        if (lines) {
            const both = size({ x1: Math.min(name.x1, lines.x1), y1: Math.min(name.y1, lines.y1),
                                x2: Math.max(name.x2, lines.x2), y2: Math.max(name.y2, lines.y2) });
            const p = find(both);
            if (p && (!own || p.cost <= own.cost + n.h)) {
                const dx = p.x - both.x, dy = p.y - both.y;
                return { name: { dx, dy, k: 1 }, lines: { dx, dy } };
            }
        }
        if (own) return own.step;
        // Clear nowhere at its size: a little smaller, down to 60%, and past
        // that its own size where it covers the least.
        for (const k of [0.9, 0.8, 0.7, 0.6]) {
            const p = find({ ...n, w: n.w * k, h: n.h * k });
            if (p) return apart(p, k).step;
        }
        const p = this._leastCoveringSpot(n.w, n.h, n.x, n.y, lim, obs);
        return apart({ ...p, cost: p.d }, 1).step;
    },

    // What a drawn plate (`box`, the label's frame) covers is drawn over it
    // again once the names are down (_marksOverNames).
    _noteOverName(layer, box) {
        if (!this._overNames) return;
        const frame = this._nameFrame();
        const marks = this._marksNear(layer, frame, box).map(k => k.mark);
        if (marks.length) this._overNames.push({ box, m: this.ctx.getTransform(), marks });
    },

    // The names of one screen (renderLayerLabels), then every bubble, tag
    // and pill they cover once more over them, inside the plate and a hair
    // past it: a name where somebody put it never hides one.
    _namesWithMarks(layer) {
        this._overNames = (this.viewMode === 'data-flow' || this.viewMode === 'power') ? [] : null;
        this.renderLayerLabels(layer);
        const over = this._overNames;
        this._overNames = null;
        if (over && over.length) this._marksOverNames(over);
    },

    _marksOverNames(over) {
        const b = this._markBase, app = window.app;
        const held = ['labelProbe', '_labelProbeRadii', '_rlFrame', '_marks', '_mirror', '_keepTextUpright',
                      '_activeRotationRad', 'binderTagsLater'].map(k => [k, this[k]]);
        const quiet = app ? app._binderQuietPass : undefined;
        // a wiring sheet paints the tags itself, last (_bwTagsOnTop)
        const sheet = this.binderTagsLater;
        this.ctx.save();
        this._clipToActiveRaster();
        try {
            Object.assign(this, { labelProbe: null, _labelProbeRadii: null, _rlFrame: null, _marks: null,
                                  binderTagsLater: false, _markReplay: true });
            if (app) app._binderQuietPass = true;
            over.forEach(({ box, m, marks }) => {
                const hair = 1 / Math.max(1e-6, Math.hypot(m.a, m.b));
                marks.forEach(k => {
                    if (sheet && (k.kind === 'tag' || k.kind === 'gang' || k.kind === 'jump')) return;
                    if (k.owner && !k.cross && this._soloMuted(k.owner)) return;
                    this.ctx.save();
                    this.ctx.setTransform(m);
                    this.ctx.beginPath();
                    this.ctx.rect(box.x1 - hair, box.y1 - hair, box.x2 - box.x1 + 2 * hair, box.y2 - box.y1 + 2 * hair);
                    this.ctx.clip();
                    this._mirror = k.mirror;
                    this._keepTextUpright = k.upright;
                    this._activeRotationRad = k.turn;
                    const t = k.m;
                    this.ctx.setTransform(t[0] * b.z, t[1] * b.z, t[2] * b.z, t[3] * b.z,
                                          t[4] * b.z + b.x, t[5] * b.z + b.y);
                    k.paint();
                    this.ctx.restore();
                });
            });
        } finally {
            held.forEach(([k, v]) => { this[k] = v; });
            this._markReplay = false;
            if (app) app._binderQuietPass = quiet;
            this.ctx.restore();
        }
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
        // wherever the union's center and bottom edge happened to fall: over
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
        // member's own center, so cancel that before the label is positioned -
        // otherwise the wall's center is thrown wherever one member's rotation
        // sends it. The ctx.save above pops it.
        // A turned screen's own label is laid out the same way, on the page
        // over the screen as drawn (2026-11-27: the labels stay upright), so
        // the name, the lines under it and the info bar read the right way
        // up and wrap to the width the screen has on the page. Its stored
        // places stay in the screen's frame (_labelTurn, canvas.js
        // _labelOffsetToFrame), so a dragged label keeps its spot on the
        // screen; a group's label is the wall's and stored as the page
        // reads it. With the screen's "Turn labels with the screen" checkbox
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
        // The canvas being drawn is passed through: a group is labeled once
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
            ? window.app.noWeightText(noWeightIds) : _t('No weight figure');
        const weightFigure = `${weightText(totalWeightKg)} kg / ${weightText(totalWeightLb)} lb`;
        const leftOut = noWeightIds.length && !weighedNone ? ` (${noWeightNamed})` : '';
        // the screen itself: "No weight figure"; a group with none weighed
        // names its screens
        const noneLine = groupTotals ? noWeightNamed : _t('No weight figure');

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
                centerLines.push(_t('W {width} X H {height}', { width: figWidth, height: figHeight }));
            }
            if (cfg.showLabelSizeM) {
                centerLines.push(_t('W {width} X H {height}', { width: `${widthM.toFixed(2)}(m)`, height: `${heightM.toFixed(2)}(m)` }));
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
                    centerLines.push(_t('W {width} X H {height}', { width: feetInches(widthMM), height: feetInches(heightMM) }));
                } else {
                    // DECIMAL MODE, to the 0.1": e.g., 2' 2.5"
                    const feetInches = (mm) => {
                        const tenths = Math.round(mm / 25.4 * 10);
                        const feet = Math.floor(tenths / 120);
                        const inches = (tenths - feet * 120) / 10;
                        return `${feet}' ${inches.toFixed(1)}"`;
                    };
                    centerLines.push(_t('W {width} X H {height}', { width: feetInches(widthMM), height: feetInches(heightMM) }));
                }
            }
            if (cfg.showLabelWeight) {
                centerLines.push(weighedNone ? noneLine : _t('Weight {weight}', { weight: weightFigure }) + leftOut);
            }
        } else if (this.viewMode === 'show-look') {
            // Show Look's Screen Size (#124): the Pixel Map's size line on
            // the Show Look's own switch, so a Show Look export can serve
            // as a content template. A group's label reads the whole
            // wall's size, the way it does on Pixel Map.
            if (cfg.showLabelSizePxShowLook) {
                const text = _t('W {width} X H {height}', { width: figWidth, height: figHeight });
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
                    centerLines.push(_t('{mains} Mains, {backups} Backups | {ports} Ports', { mains, backups, ports: mains + backups }));
                }
            }
        } else if (this.viewMode === 'power') {
            if (cfg.showPowerCircuitInfo && groupTotals) {
                // The wall's circuit line, from the roll-up (_groupCenterInfoLine).
                const line = this._groupCenterInfoLine(gplan, groupTotals);
                if (line) centerLines.push(line);
                // the wall below 100% brightness: its figures are an
                // estimate (owner, 2026-12-25)
                const bright = line && window.app && typeof window.app.brightnessNoteForAll === 'function'
                    && gplan && Array.isArray(gplan.members) ? window.app.brightnessNoteForAll(gplan.members, true) : '';
                if (bright) centerLines.push(bright);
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
                // (with the breakout boxes its circuits power, as every other
                // figure of the screen has them, app-box-power.js)
                // each panel at the screen's brightness (panelDrawWatts)
                const drawWatts = typeof window.app.panelDrawWatts === 'function'
                    ? window.app.panelDrawWatts(layer) : panelWatts;
                const totalWatts = drawWatts * equivalentPanels
                    + (typeof window.app.boxPowerScreenWatts === 'function' ? window.app.boxPowerScreenWatts(layer) : 0);
                let amps1 = voltage > 0 ? (totalWatts / voltage) : 0;
                // the service's line-to-line voltage (1.5, bug fix 3), each
                // leg's on line-to-neutral circuits (threePhaseAmpsFor)
                let amps3 = voltage > 0 ? (typeof window.app.threePhaseAmpsFor === 'function'
                    ? window.app.threePhaseAmpsFor(totalWatts, layer) : totalWatts / (voltage * 1.73)) : 0;
                // A group member labeling itself (the 'screens' display)
                // reads the same circuit authority the roll-up does, and on a
                // crossing wall that authority hands the wall's ONE combined
                // walk to the first member and zero to every peer. The amps
                // must say the same thing the circuits do: a peer-served
                // member draws no line at all (its cabinets are on the
                // neighbor's circuits, counted there - exactly what the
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
                    centerLines.push(_t('No power figure'));
                } else if (!peerServed) {
                    // Both figures, whatever distro the screen is on (owner,
                    // 2026-12-15: "Show both everywhere").
                    centerLines.push(_t('{multis} Multi, {circuits} Circuits | {single}A 1φ / {three}A 3φ',
                        { multis, circuits, single: amps1.toFixed(2), three: amps3.toFixed(2) }));
                    // below 100% brightness the amps are an estimate, and
                    // the map (and its export) says so (owner, 2026-12-25)
                    const bright = typeof window.app.brightnessNoteFor === 'function'
                        ? window.app.brightnessNoteFor(layer, true) : '';
                    if (bright) centerLines.push(bright);
                }
            } else {
                // With the circuit figures switched off, a screen with no
                // power figure still says so: it has no circuits to draw,
                // and nothing else on the tab tells why. (A group's own
                // label keeps to the switch: its line is measured ahead by
                // _groupCenterInfoLine.)
                if (!groupTotals && !(parseFloat(layer.panelWatts) > 0)) centerLines.push(_t('No power figure'));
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
                infoParts.push(_tn('{n} Screens', '{n} Screens', groupTotals.memberCount));
            } else {
                infoParts.push(_t('{columns} Columns X {rows} Rows', { columns: layer.columns, rows: layer.rows }));
            }
            infoParts.push(_tn('{n} Cabinets Total', '{n} Cabinets Total', activePanels));
            infoParts.push(_t('Resolution: {width} X {height}', { width: figWidth, height: figHeight }));
            infoParts.push(_t('Aspect Ratio: {ratio}', { ratio: aspectRatioStr }));
            infoParts.push(weighedNone ? noneLine : _t('Weight: {weight}', { weight: weightFigure }) + leftOut);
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
        // The center lines' lead, from the font they are DRAWN in - on Data
        // and Power that is the screen-name size the branch above just put
        // in fontSize, not the Pixel Map slider. Taken before that branch,
        // a 150 px port line was spaced (and boxed) as 30 px type; one line
        // hid it, the wrapped second line landed on the first.
        const lineHeight = fontSize + 4;

        // 2026-09-23: the room a label line has - the screen's drawn width
        // (the whole wall's, for a group) less a pad each side, in the same
        // world units the text is measured in, so zoom cancels out. Every
        // line wider than this is wrapped (_wrapLabelLine) at its own size:
        // the port/circuit and size/weight lines here at the center-line
        // font, the name below at its own font. The wrapped lines replace
        // the originals in place, so everything downstream - the block's
        // height, its vertical centering, the plate and the text - counts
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

        // Pixel Map and Show Look center the name and the lines under it as
        // one stack; the other tabs center the name and hang their line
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
        // ('both') where the group's headline stands over this screen's name
        let _headBox = null;
        

        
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
            // each other - the wall's main section centers exactly where the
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
                _headBox = gBox;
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
            // (sx, sy): the stack's slide onto the canvas where the screen
            // hangs past its edge, and the name's step off the circuits'
            // writing (`step`, _nameStep: drawn `step.k` its size); 0, 0 on
            // any other.
            drawName = (sx, sy, step) => {
                const plateX = nameX + sx;
                const plateY = nameY + sy;
                const textX = screenNameX + sx;
                const k = step ? step.k : 1;
                const midX = plateX + nameWidth / 2;
                const midY = plateY + nameHeight / 2;
                const drawn = { x1: midX - nameWidth * k / 2, y1: midY - nameHeight * k / 2,
                                x2: midX + nameWidth * k / 2, y2: midY + nameHeight * k / 2 };
                if (!this.exportMode) {
                    // v0.11.0: cached on `cfg`, so a group's single label has a
                    // single owner for the plain-click drag hit-test. The 'both'
                    // headline gets its own key on the same owner: the ordinary
                    // key belongs to that member's own name in that display.
                    // In workspace coordinates, round the plate as drawn
                    // (canvas.js _labelWorkspaceRect).
                    const _nameRect = this._labelWorkspaceRect(layer, drawn.x1, drawn.y1, nameWidth * k, nameHeight * k);
                    // the step it was drawn with, as an offset: a drag starts
                    // from there (canvas-input.js _nameDragFrom)
                    if (step && (step.dx || step.dy)) _nameRect.step = this._labelOffsetToStored(step.dx, step.dy);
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
                if (k !== 1) {
                    this.ctx.translate(midX, midY);
                    this.ctx.scale(k, k);
                    this.ctx.translate(-midX, -midY);
                }

                // Draw WHITE background
                this.ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
                const snappedNameRect = this.snapRect(plateX, plateY, nameWidth, nameHeight);
                this.ctx.fillRect(snappedNameRect.x, snappedNameRect.y, snappedNameRect.width, snappedNameRect.height);
                // the render log's color read leaves out what this covers
                if (this._rlCover) this._rlCover(snappedNameRect.x, snappedNameRect.y, snappedNameRect.width, snappedNameRect.height);

                // Draw BLACK text - each of the name's lines centered on the
                // plate; a single line sits at the plate's center exactly as
                // before the wrap existed.
                this.ctx.fillStyle = '#000000';
                let nameLineY = plateY + padding + screenNameLineHeight / 2;
                nameLines.forEach(line => {
                    this._fillText(line, this.snap(textX), this.snap(nameLineY));
                    nameLineY += screenNameLineHeight;
                });

                this.ctx.restore();
                this.ctx.font = `bold ${fontSize}px ${projectFontFamily()}`;
                this._noteOverName(layer, drawn);
                return drawn;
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
            // drawn (2026-09-23) it is centered on the wall on its own
            // instead of hanging its top edge from the center.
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
        // On Data and Power a name nobody dragged, and the lines under it,
        // step off the bubbles and tags (_nameStep). As drawn, never healed
        // into the stored place; not while that name is on the pointer.
        let _step = null;
        if ((this.viewMode === 'data-flow' || this.viewMode === 'power') && (nameBox || linesBox)) {
            const dragged = this._nameDragMoved && (groupLabelPass
                ? this.isDraggingGroupName
                : (this.isDraggingScreenName && window.app && window.app.currentLayer
                    && window.app.currentLayer.id === cfg.id));
            const auto = !dragged && !screenNameOffsetX && !screenNameOffsetY;
            const at = (b, dx, dy) => ({ x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy });
            const ownLines = !!(linesBox && linesBox.own);
            const both = nameMode === 'both' && !!plan;
            const placed = both && this._namesPlaced ? this._namesPlaced.filter(p => p.group === plan.group) : [];
            const frame = both ? this._nameFrame() : null;
            _step = this._nameStep({
                layer, cfg, gplan, headline: groupLabelPass,
                lim: _hang ? _hang.v : { x1: bounds.x, y1: bounds.y, x2: bounds.x + layerWidth, y2: bounds.y + layerHeight },
                name: nameBox && auto ? at(nameBox, _stackDx, _stackDy) : null,
                lines: linesBox && !ownLines && (auto || !nameBox) ? at(linesBox, _linesDx, _linesDy) : null,
                avoid: [ownLines && nameBox ? at(linesBox, _linesDx, _linesDy) : null, _headBox,
                        ...(frame ? placed.map(p => frame.to(p.box)) : [])],
            });
            _stackDx += _step.name.dx;
            _stackDy += _step.name.dy;
            _linesDx += _step.lines.dx;
            _linesDy += _step.lines.dy;
        }
        if (drawName) {
            const drawn = drawName(_stackDx, _stackDy, _step && _step.name);
            if (_step && plan && nameMode === 'both' && this._namesPlaced) {
                const frame = this._nameFrame();
                if (frame) this._namesPlaced.push({ group: plan.group, box: frame.from(drawn) });
            }
        }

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
            if (this._rlCover) this._rlCover(snappedBgRect.x, snappedBgRect.y, snappedBgRect.width, snappedBgRect.height);

            // Draw white text
            this.ctx.fillStyle = cfg.labelsColor || '#ffffff';
            let yPos = bgY + padding + lineHeight / 2;
            centerLines.forEach(line => {
                this._fillText(line, this.snap(bgX + bgWidth / 2), this.snap(yPos));
                yPos += lineHeight;
            });

            this.ctx.restore();
            this._noteOverName(layer, { x1: bgX, y1: bgY, x2: bgX + bgWidth, y2: bgY + bgHeight });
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
            if (this._rlCover) this._rlCover(snappedInfoRect.x, snappedInfoRect.y, snappedInfoRect.width, snappedInfoRect.height);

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
    // where it is bigger than the screen it is centered), and a stored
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

    // Drop a layer's label-block grab rects (renderLayerLabels' hygiene).
    _clearLabelBlockRects(o) {
        if (!o) return;
        if (o._labelLinesHitRect) o._labelLinesHitRect = null;
        if (o._labelInfoHitRect) o._labelInfoHitRect = null;
    },

    // A label is never cut by the canvas edge (2026-11-20). When a screen
    // hangs past the edge of the canvas it is drawn on, its centered labels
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
        // first member's choice of corners, size and color. Both: each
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
            // (one screen's own picture, turned back upright, still reads
            // the corners it has on the tab: soloScreen.corners)
            this._renderCornerReadouts(layer, this.getLayerFootprintBounds(layer),
                null, null, null, off(layer), this.soloScreen ? this.soloScreen.corners : null);
        }
        if (plan && plan.host === layer) {
            const shown = mode !== 'both' ? [] : plan.members.flatMap(m =>
                this._cornerReadouts(m, this.getLayerFootprintBounds(m), off(m))
                    .filter(c => c.show).map(c => c.align + c.baseline + c.text));
            this._renderCornerReadouts(plan.cfg, this._groupUnionBounds(plan.members, layer),
                plan, layer, c => shown.includes(c.align + c.baseline + c.text), off(layer));
        }
    },

    // The corner readouts of `bounds`, with `cfg`'s checkboxes. `off` is the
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

    // The turn, in degrees, a screen's corner readouts are drawn under: its
    // own quarter turn while its "Turn X/Y with the screen" checkbox (rotateXY,
    // owner 2026-12-05) is on, 0 otherwise (they read level, whatever its
    // "Turn labels with the screen" checkbox says). A wall's readouts (`plan`)
    // turn only when every screen in it is turned the same quarter with
    // its checkbox on: otherwise the wall has no one turn to take.
    _cornerReadoutTurn(cfg, plan = null) {
        const list = plan ? plan.members : [cfg];
        const deg = this._layerRotationDeg(list[0]);
        if (deg !== 90 && deg !== 180 && deg !== 270) return 0;
        return list.every(l => l && l.rotateXY && this._layerRotationDeg(l) === deg) ? deg : 0;
    },

    // Draws `cfg`'s checked readouts at the corners of `bounds`, leaving out
    // any corner `skip` picks. A group's (`plan`, drawn by `host`) goes under
    // whatever covers the wall. `off`: the frame's render offset.
    //
    // A turned readout (_cornerReadoutTurn) is the level one turned with
    // the screen: the same plate and the same figures, the plate grown
    // inward from the same footprint corner (its width and height swapped
    // on a quarter turn) and the text turned about the plate's middle. So
    // it is the readout the unturned screen has in that corner of its own,
    // carried round with the screen: never off the screen, and two plates
    // share an edge only where they would on the screen unturned.
    _renderCornerReadouts(cfg, bounds, plan = null, host = null, skip = null, off = null, reads = null) {
        const corners = this._cornerReadouts(cfg, bounds, off)
            .map((c, i) => (reads ? { ...c, text: reads[i] } : c))
            .filter(c => c.show && !(skip && skip(c)));
        if (!corners.length) return;
        const turn = this._cornerReadoutTurn(cfg, plan);
        const swap = turn === 90 || turn === 270;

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
            // the plate as the page holds it: turned a quarter, on its side
            const plateW = swap ? textHeight + padding * 2 : textWidth + padding * 2;
            const plateH = swap ? textWidth + padding * 2 : textHeight + padding * 2;

            let bgX, bgY;
            if (corner.align === 'left') {
                bgX = worldX;
            } else {
                bgX = worldX - plateW;
            }

            if (corner.baseline === 'top') {
                bgY = worldY;
            } else {
                bgY = worldY - plateH;
            }
            let slideX = 0;
            let slideY = 0;
            if (hang) {
                const shift = this._labelHangShift(hang, { x1: bgX, y1: bgY,
                    x2: bgX + plateW, y2: bgY + plateH });
                slideX = shift.dx;
                slideY = shift.dy;
                bgX += slideX;
                bgY += slideY;
            }

            // Draw background
            this.ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
            const snappedCornerRect = this.snapRect(bgX, bgY, plateW, plateH);
            this.ctx.fillRect(snappedCornerRect.x, snappedCornerRect.y, snappedCornerRect.width, snappedCornerRect.height);
            if (this._rlCover) this._rlCover(snappedCornerRect.x, snappedCornerRect.y, snappedCornerRect.width, snappedCornerRect.height);

            // Draw text
            this.ctx.fillStyle = cfg.labelsColor || '#ffffff';
            if (turn) {
                // turned with the screen about the plate's middle, set in
                // it the way the level text is set in a level plate
                this.ctx.save();
                this.ctx.translate(bgX + plateW / 2, bgY + plateH / 2);
                this.ctx.rotate(turn * Math.PI / 180);
                this.ctx.textAlign = 'left';
                this.ctx.textBaseline = 'top';
                this._fillText(corner.text, -textWidth / 2, -textHeight / 2);
                this.ctx.restore();
                return;
            }
            this.ctx.textAlign = corner.align;
            this.ctx.textBaseline = corner.baseline;
            
            const textX = (corner.align === 'left' ? worldX + padding : worldX - padding) + slideX;
            const textY = (corner.baseline === 'top' ? worldY + padding : worldY - padding) + slideY;

            this._fillText(corner.text, this.snap(textX), this.snap(textY));
        });
        
        this.ctx.restore();
    },
});
