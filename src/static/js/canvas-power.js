// canvas.js mixin: The power pass: circuit colors and keys, the run arrows, soca brackets, cable tags and gang (Nfer) pills, the power error overlay.
// Classic script. Loads after canvas.js (which declares class CanvasRenderer)
// and before main.js; every method here lands on CanvasRenderer.prototype by
// name, so a name defined in two canvas-*.js files is a silent overwrite -
// tests/test_js_modules.py fails on that.

// Line to line in a breakout box tag on two lines, in text sizes.
const BOX_TAG_LEAD = 1.2;
// The small gap between a wall and a box tag outside it, and how far off
// the wall's edge the line runs that says what a box feeds, in text sizes.
const BOX_TAG_GAP = 0.65;
const BOX_SPAN_OFF = 0.16;

Object.assign(CanvasRenderer.prototype, {
    getPowerCircuitPalette() {
        return ['#FF0000', '#FF8C00', '#FFE600', '#00CC00', '#1E4CFF', '#8A2BE2'];
    },

    getPowerCircuitColor(layer, circuitNum) {
        if (window.app && typeof window.app.getPowerCircuitColor === 'function') {
            return window.app.getPowerCircuitColor(layer, circuitNum);
        }
        const palette = this.getPowerCircuitPalette();
        return palette[(Math.max(1, circuitNum) - 1) % palette.length];
    },

    getPowerCircuitLetter(circuitNum) {
        let n = Math.max(1, parseInt(circuitNum, 10) || 1);
        let out = '';
        while (n > 0) {
            n -= 1;
            out = String.fromCharCode(65 + (n % 26)) + out;
            n = Math.floor(n / 26);
        }
        return out;
    },

    getPowerPanelKey(panel) {
        return `${panel.row},${panel.col}`;
    },

    // _powerCircuitOwners rows as LAYER IDS - one row per circuit, null for a
    // circuit that never leaves `layer`, and null overall when nothing crosses.
    //
    // IDS, NOT LAYER OBJECTS. These rows are cached on the layer, and the
    // layer lives inside app.project - a row holding the layer itself (which
    // every stay-home cabinet of a grouped plan does) makes the project
    // CIRCULAR, and the first JSON.stringify of it throws instead of saving.
    // That is not a corner case: saveState deep-copies the project on every
    // edit, updateLayers PUTs each layer, and the group commit PUTs the whole
    // project - so one power render of a grouped wall silently broke undo and
    // persistence everywhere. The automatic DATA crossing already ships plain
    // layerIds on its items (_autoCrossMemberHits) for exactly this reason.
    //
    // Accepts rows of layers or of ids, so both the custom builder (which can
    // hand ids straight through) and calculatePowerAssignments' object rows
    // funnel through one conversion.
    _powerOwnerIdRows(layer, ownerRows) {
        if (!Array.isArray(ownerRows)) return null;
        let crossesAnywhere = false;
        const rows = ownerRows.map(row => {
            if (!Array.isArray(row)) return null;
            const ids = row.map(o => (o == null) ? null
                : (o.id !== undefined ? o.id : o));
            // An all-home row reads as "does not cross", the same shape the
            // hand-drawn side has always used, so the crossing tests downstream
            // stay a plain truthiness check.
            if (ids.every(id => id == null || id === layer.id)) return null;
            crossesAnywhere = true;
            return ids;
        });
        return crossesAnywhere ? rows : null;
    },

    preparePowerLayerRenderData(layer) {
        if (!window.app) return;
        // A pass that only moves the view (canvas.js renderView) keeps the
        // maps this screen was given since the plan last changed: they are
        // stamped as this frame's and nothing is worked out again.
        if (!this._powerPrepFrame) this._powerPrepFrame = new WeakMap();
        if (!this._powerPrepEpoch) this._powerPrepEpoch = new WeakMap();
        if (this._planReuse && this._powerPrepEpoch.get(layer) === this._planEpoch) {
            this._powerPrepFrame.set(layer, this._renderSeq || 0);
            return;
        }
        const isCustom = (layer.powerFlowPattern || 'tl-h') === 'custom';
        let error = null;
        let circuits = [];
        let circuitNumKeys = null;

        // v0.11.0: which LAYER each cabinet of each circuit came from, parallel
        // to `circuits`. Every entry is this layer for an automatic map and for
        // any custom circuit that stays home; only a circuit reaching into a
        // group peer differs, and only that case needs the scoped keys below.
        let circuitOwners = null;

        // Per-circuit branch panel counts (splitter circuits only) - null
        // when nothing on this screen shares a circuit.
        let circuitRuns = null;

        if (isCustom && layer.powerCustomPaths) {
            const circuitNums = Object.keys(layer.powerCustomPaths)
                .map(n => parseInt(n, 10))
                .filter(n => (layer.powerCustomPaths[n] || []).length > 0)
                .sort((a, b) => a - b);
            const entries = circuitNums.map(circuitNum => {
                const path = layer.powerCustomPaths[circuitNum] || [];
                if (!this._pathCrossesMembers(layer, path)) {
                    return { num: circuitNum, owners: null,   // all this layer's own cabinets
                        panels: path
                            .map(pos => window.app.getPanelByRowCol(layer, pos.row, pos.col))
                            .filter(p => p && !p.hidden) };
                }
                // Ids, not the layers themselves - see _powerOwnerIdRows.
                const hits = this._resolvePathPanels(layer, path);
                return { num: circuitNum, owners: hits.map(h => h.layer.id),
                    panels: hits.map(h => h.panel) };
            });
            // Manual splitter merges collapse drawn circuits into ONE shared
            // circuit keyed (and labeled) by the first member's number, so
            // every tile of the group tints and reads as the one circuit.
            const groups = (window.app && typeof window.app.appliedSplitterGroups === 'function')
                ? window.app.appliedSplitterGroups(layer, circuitNums).merge : [];
            let merged = entries;
            if (groups.length) {
                const inG = new Map();
                groups.forEach(g => g.forEach(n => inG.set(n, g)));
                const byNum = new Map(entries.map(e => [e.num, e]));
                const done = new Set();
                merged = [];
                circuitRuns = [];
                for (const e of entries) {
                    if (done.has(e.num)) continue;
                    const g = inG.get(e.num);
                    if (!g) {
                        merged.push(e);
                        circuitRuns.push([e.panels.length]);
                        continue;
                    }
                    const ms = g.filter(n => byNum.has(n)).map(n => byNum.get(n));
                    ms.forEach(m => done.add(m.num));
                    merged.push({
                        num: ms[0].num,
                        owners: ms.some(m => m.owners)
                            ? ms.flatMap(m => m.owners || m.panels.map(() => layer.id))
                            : null,
                        panels: ms.flatMap(m => m.panels),
                    });
                    circuitRuns.push(ms.map(m => m.panels.length));
                }
            }
            circuitNumKeys = merged.map(e => e.num);
            circuitOwners = merged.map(e => e.owners);
            circuits = merged.map(e => e.panels);
        } else {
            const assignments = window.app.calculatePowerAssignments(layer);
            error = assignments.error;
            circuits = assignments.circuits || [];
            circuitRuns = assignments.runs || null;
            // Per-run overrides: the engine numbers the rows itself (auto rows
            // skip the overridden numbers, override rows keep theirs). Null on
            // every screen without overrides, so idx + 1 stays the number.
            circuitNumKeys = assignments.nums || null;
            // v0.12: an automatic circuit that crosses into a group peer names
            // the screen each cabinet is on. Null for every non-crossing plan,
            // which keeps the unscoped `${row},${col}` map below - and therefore
            // the color-coded tinting of every ungrouped screen - exactly as it
            // was. Without it a crossing circuit tints the OWNER's R3C4 instead
            // of the peer's, because that key cannot tell the two apart.
            circuitOwners = this._powerOwnerIdRows(layer, assignments.layers);
        }

        layer._powerError = error;
        layer._powerCircuits = circuits;
        layer._powerCircuitRuns = circuitRuns;
        layer._powerCircuitNumKeys = circuitNumKeys;
        layer._powerCircuitOwners = circuitOwners;

        const panelCircuitMap = new Map();
        const panelIndexMap = new Map();
        // v0.11.0: the same two maps keyed by `${layerId}:${row},${col}` so a
        // circuit that reaches into a group peer can still tint the cabinets it
        // claimed over there. It has to be a SECOND map rather than a change of
        // key: the unscoped one is read by renderPower for this layer's own
        // cabinets and cannot tell member A's R0C0 from member B's, so filing a
        // peer's cabinet in it would paint the owner's own R0C0 instead.
        const panelCircuitScopedMap = new Map();
        const panelIndexScopedMap = new Map();
        if (!error) {
            circuits.forEach((circuitPanels, idx) => {
                const circuitNum = circuitNumKeys ? circuitNumKeys[idx] : idx + 1;
                const owners = circuitOwners ? circuitOwners[idx] : null;
                (circuitPanels || []).forEach((panel, panelIdx) => {
                    const ownerId = (owners && owners[panelIdx] != null)
                        ? owners[panelIdx] : layer.id;
                    if (ownerId === layer.id) {
                        const key = this.getPowerPanelKey(panel);
                        panelCircuitMap.set(key, circuitNum);
                        panelIndexMap.set(key, panelIdx + 1);
                    }
                    if (window.app && typeof window.app.getScopedPanelKey === 'function') {
                        const scopedKey = window.app.getScopedPanelKey(ownerId, panel);
                        panelCircuitScopedMap.set(scopedKey, circuitNum);
                        panelIndexScopedMap.set(scopedKey, panelIdx + 1);
                    }
                });
            });
        }
        layer._powerPanelCircuitMap = panelCircuitMap;
        layer._powerPanelIndexMap = panelIndexMap;
        layer._powerPanelCircuitScopedMap = panelCircuitScopedMap;
        layer._powerPanelIndexScopedMap = panelIndexScopedMap;
        // Which frame these maps belong to. Kept off the layer object (a
        // WeakMap on the renderer) so it is not one more transient key the
        // preset, file-load and history code has to remember to strip.
        this._powerPrepFrame.set(layer, this._renderSeq || 0);
        this._powerPrepEpoch.set(layer, this._planEpoch || 0);
    },

    renderPowerArrows(layer) {
        const pattern = layer.powerFlowPattern || 'tl-h';
        const baseLineWidth = layer.powerLineWidth || 8;
        const lineWidth = this.exportMode ? Math.max(1, Math.round(baseLineWidth)) : baseLineWidth;
        const labelSize = layer.powerLabelSize || 14;
        // The printer page: white discs with black text and a black rim,
        // black runs and arrows (dashed per circuit in drawDaisyLines).
        const printer = this.printerMode;
        const powerLabelBgColor = printer ? '#ffffff' : (layer.powerLabelBgColor || '#D95000');
        const powerLabelTextColor = printer ? PRINTER_INK : (layer.powerLabelTextColor || '#000000');
        const lineColor = this._ink(layer.powerLineColor || '#FF0000');
        const arrowColor = this._ink(layer.powerArrowColor || '#0042AA');
        const useRandomColors = (layer.powerRandomColors || false) && !printer;
        const useColorCodedView = !!layer.powerColorCodedView;
        const isCustom = pattern === 'custom';
        if (isCustom) {
            layer._powerError = null;
        }
        const visiblePanels = layer.panels.filter(p => !p.hidden);
        if (visiblePanels.length === 0) return;

        this.ctx.save();
        this._clipToActiveRaster();
        // The panels a Clear Circuits left unwired (app-clear-runs.js) wear
        // the dashed ring a redraw's freed cabinets wear: what is left to
        // draw is on the wall.
        if (!this.exportMode && !this._crossMemberPass && window.app
                && typeof window.app.clearedRingPanels === 'function') {
            const cleared = window.app.clearedRingPanels(layer, 'power');
            if (cleared.length) this._drawMergeFreedRings(cleared);
        }
        this.ctx.lineCap = 'round';
        this.ctx.lineJoin = 'round';

        // A circuit's color and dash go by the number the user reads - a
        // shared custom circuit counted once (app-naming.js
        // powerCircuitDisplayNum), so a custom wall of 3fers colors like
        // the same wall in auto.
        const shownNum = (n) => ((window.app && typeof window.app.powerCircuitDisplayNum === 'function')
            ? window.app.powerCircuitDisplayNum(layer, n) : n);
        const randomColors = [
            '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4',
            '#FFEAA7', '#DDA0DD', '#98D8C8', '#F7DC6F',
            '#BB8FCE', '#85C1E9', '#F8B500', '#00CED1'
        ];

        // v0.8.7.4: layer bounds in panel-local coords, used to shift
        // labels inward when they'd overflow the screen edge.
        // v0.11.0: the cross-member overlay pass keeps its labels inside the
        // whole wall instead, in the overlay's frame - see renderDataFlowArrows.
        const layerBounds = this._crossMemberPass
            ? this._crossMemberBounds(layer)
            : this.getLayerBounds(layer);
        const layerLeft = layerBounds.x;
        const layerTop = layerBounds.y;
        const layerRight = layerBounds.x + layerBounds.width;
        const layerBottom = layerBounds.y + layerBounds.height;

        // v0.8.7.4: render at the user's labelSize directly (no
        // fit-to-panel cap, that was overriding the size slider).
        // Circle grows to fit text width so labels never get clipped.
        // If the label would overflow the screen edge, shift the
        // CENTER inward so the label stays fully inside the screen
        // bounds. Long labels overflow into neighboring panels but
        // never beyond the screen.
        // v0.12.0: placement split from drawing so the splitter fan-out can
        // place ONE bubble centered over its run heads (see
        // drawCircuitBranches); the single-run path is unchanged.
        // A spaced label ("SR A1") stacks at the spaces instead of
        // inflating the circle - see _layoutCircleLabel. The layout (lines
        // + radius) travels together so the bubble and its text agree.
        const labelLayout = (label) => {
            this.ctx.font = `bold ${labelSize}px ${projectFontFamily()}`;
            const padding = Math.max(6, labelSize * 0.25);
            return this._layoutCircleLabel(
                label, labelSize, Math.max(labelSize * 0.7, lineWidth * 1.4), padding);
        };
        const clampLabelCenter = (px, py, circleRadius) => {
            // Shift to keep circle fully within screen bounds.
            if (px - circleRadius < layerLeft) px = layerLeft + circleRadius;
            if (px + circleRadius > layerRight) px = layerRight - circleRadius;
            if (py - circleRadius < layerTop) py = layerTop + circleRadius;
            if (py + circleRadius > layerBottom) py = layerBottom - circleRadius;
            return { px: this.snap(px), py: this.snap(py) };
        };
        // The cable tags are drawn AFTER every circuit's label is placed,
        // so a tag can be kept off the other labels of the screen - "the
        // cables added to the power or data sometimes go under labels and
        // overlap" (2026-09-09: a "10' True1" beside S1-1-1 lay across
        // S1-1-2, the circuits a panel apart). drawLabelBubble collects
        // the discs and the tags it wants; drawCableTags places and paints
        // them (placeCableTag: the run's side first, then beside its label,
        // the other side, below, above - the first that covers no other
        // disc and stays inside the screen). THE RUN'S SIDE (owner's
        // ruling, 2026-09-25): a run that leaves its disc going DOWN,
        // RIGHT or LEFT - or a one-cabinet circuit - hangs its tags ABOVE
        // the disc; one going UP hangs them UNDER it (_tagRunSide). The
        // data map's port tags go by the same rule.
        // THE 2FER / 3FER PILL RIDES WITH THE CABLE TAG (2026-09-15). It
        // used to float on the gang bracket under the runs' feet, and on a
        // wall of row runs that line is a row seam nowhere near the runs'
        // heads: "when two fers or similar are enabled on the screen to be
        // seen, the drawing isn't obvious what it is connected to". Now it
        // hangs off the shared circuit's own label disc, a second row of
        // the cable tag's stack - "it should just connect to 10' True1 for
        // example. just put it right above that or under it" - so a head
        // reads "S1-1 · 10' True1 · 2fer". With the cable tags off the pill
        // takes the tag's place beside the disc; with the Nfer tags off
        // there is no pill (OVER alone excepted, and the circuit's amps
        // with Show Circuit Amps on, _nferTagText). Every disc
        // a shared circuit gets carries it - the one label at the fan-out,
        // or a disc per member where a member run draws its own.
        const labelDiscs = [];
        const pendingTags = [];
        // Every run line this pass draws (layer frame), so a pill is not
        // hung across one (_placeCableTag).
        const runSegs = [];
        // LONG JUMPS (2026-09-25): the data map's rule on the power side -
        // with the cable tags on, a link between two cabinets that do not
        // touch wears its jumper's length at the middle of its segment; a
        // short link wears nothing (app-jumpers jumperLongLinkMap, keyed by
        // the real cabinets, a cross-member shim through its srcPanel).
        // (worked out once a pass, app-power.js _planMemoCall: the map is
        // only read here)
        const jumpMap = (layer.showPowerCableTags === true && window.app
                && typeof window.app.jumperLongLinkMap === 'function')
            ? window.app._planMemoCall('jumperLongLinkMap', layer, 'power',
                () => window.app.jumperLongLinkMap(layer, 'power')) : null;
        const pendingJumps = [];
        const collectJumps = (panels) => {
            if (!jumpMap || !jumpMap.size) return;
            for (let i = 0; i < panels.length - 1; i++) {
                const a = panels[i], b = panels[i + 1];
                const inner = jumpMap.get(a.srcPanel || a);
                const ft = inner ? inner.get(b.srcPanel || b) : null;
                if (ft == null) continue;
                pendingJumps.push({
                    // in the show's unit: "10'" / "3 m"
                    text: window.app.cableLengthText(ft),
                    x: (a.x + a.width / 2 + b.x + b.width / 2) / 2,
                    y: (a.y + a.height / 2 + b.y + b.height / 2) / 2,
                });
            }
        };
        // The gang a disc's circuit number names. A shared circuit's own
        // number is its key on every path; its run ids are keys only on a
        // custom-routed screen, where they ARE drawn circuit numbers (a
        // merged member keeps its number and, crossing into a peer, draws
        // its own disc). On an auto screen a run id is a RUN ordinal in a
        // different space - the 2fer of runs [1, 2] is circuit 1, and run
        // 2 is nobody's circuit number - so keying those would hang a
        // "2fer" off the plain circuit 2 next door.
        const gangByRun = new Map();
        const customIds = typeof window.app.isCustomPower === 'function'
            && window.app.isCustomPower(layer);
        for (const g of this._nferGangs(layer)) {
            gangByRun.set(g.num, g);
            if (customIds) g.runIds.forEach(id => gangByRun.set(id, g));
        }
        // A circuit of one run past its limit carries the same pill, OVER
        // alone, and with Show Circuit Amps on every circuit its amps
        // (_circuitFlags).
        for (const g of this._circuitFlags(layer)) {
            if (!gangByRun.has(g.num)) gangByRun.set(g.num, g);
        }
        const drawCableTags = () => {
            // The pills are placed in the UPRIGHT frame (_tagFrame): on a
            // rotated screen "right of the disc" means right on the page,
            // not right along the rotated wall, and the stack under a tag
            // is a stack on the page. Unrotated, the frame is the layer's
            // own and every number below is what it always was.
            const F = this._tagFrame();
            const corners = [[layerLeft, layerTop], [layerRight, layerTop],
                             [layerLeft, layerBottom], [layerRight, layerBottom]]
                .map(([x, y]) => F.toU(x, y));
            const bounds = { left: Math.min(...corners.map(c => c.x)),
                             top: Math.min(...corners.map(c => c.y)),
                             right: Math.max(...corners.map(c => c.x)),
                             bottom: Math.max(...corners.map(c => c.y)) };
            if (pendingTags.length) bounds.room = this._tagRoomOf(layer, F, bounds);
            const discsU = labelDiscs.map(d => Object.assign(F.toU(d.x, d.y), { r: d.r }));
            const ownU = (d) => discsU[labelDiscs.indexOf(d)];
            const paint = (text, at, colors, kind) => {
                const pivot = F.fromU(at.x, at.y);
                this.drawCableTag(text, at.x, at.y, labelSize, colors,
                                  Object.assign({ pivot }, at.opts), kind);
            };
            // The pills already down: a tag is placed clear of them as
            // well as of the discs - see placeCableTag.
            const taken = [];
            // The jump tags first, centered on their segment's midpoint in
            // the upright frame (a 'right' hang whose gap is taken back off
            // x); the label tags then move off them.
            for (const j of pendingJumps) {
                const u = F.toU(j.x, j.y);
                const w = this.cableTagLayout(j.text, labelSize).width;
                const at = { x: u.x - labelSize * 0.25 - w / 2, y: u.y, opts: { side: 'right' } };
                taken.push(this.cableTagRect(j.text, at.x, at.y, labelSize, at.opts));
                paint(j.text, at, undefined, 'jump');
            }
            pendingJumps.length = 0;
            // Every head's stack - its cable pill, the 2fer / 3fer pill
            // centered under it - on ONE side of the discs for the whole
            // screen (placeTagHeads, owner 2026-10-30): the side the owner
            // ruled for the run (_tagRunSide) when every head fits there,
            // else the other side when they all fit there, else the side
            // most of them fit, the rest falling back. Hung ABOVE the disc
            // the cable pill stands a pill higher, so the 3fer lands
            // between it and the disc; a 3fer with no cable pill takes the
            // cable pill's slot.
            const heads = pendingTags.map(t => ({
                text: t.text,
                nfer: t.gang ? this._nferTagText(layer, t.gang) : null,
                own: ownU(t.disc),
                prefer: this._tagRunSide(t.step, F),
                run: this._tagRunDir(t.step, F),
                line: this._tagRunLine(t.step, F),
                segs: this._tagRunSegs(runSegs.filter(g => g[4] === t.run), F),
                gang: t.gang,
            })).filter(h => h.text || h.nfer);
            const fixed = taken.slice();
            const sideKey = this._tagSideKey('power', layer);
            // Placed once a plan (canvas.js render's plan memo): a pass that
            // only moves the view finds the same heads, discs, runs and frame
            // and takes the places the pass before worked out.
            const memo = !this._tagJobs && !this.exportMode && window.app ? window.app._planMemo : null;
            const places = memo ? (memo.get('tagPlaces') || memo.set('tagPlaces', new Map()).get('tagPlaces')) : null;
            const sig = places ? this._tagPlaceKey(layer, heads, labelSize, bounds, discsU, taken, runSegs, lineWidth, sideKey) : null;
            const had = places ? places.get(sig) : null;
            let placed;
            if (had) {
                placed = had.placed;
                if (sideKey && this._tagSideMemo && had.side) this._tagSideMemo.set(sideKey, had.side);
            } else {
                placed = this.placeTagHeads(heads, labelSize, bounds, discsU, taken, sideKey);
                this._clearTags({ layer, heads, placed, labelSize, bounds, discs: discsU, fixed, badges: [], runs: runSegs, lineW: lineWidth, F });
                if (places) places.set(sig, { placed, side: sideKey && this._tagSideMemo ? this._tagSideMemo.get(sideKey) : null });
            }
            heads.forEach((h, i) => {
                const { tag, pill } = placed[i];
                if (tag) paint(h.text, tag, undefined, undefined);
                if (pill) paint(h.nfer, pill, this._nferTagColors(h.gang), 'gang');
            });
            pendingTags.length = 0;
        };
        const drawLabelBubble = (layout, px, py, circuitNum, step) => {
            this._drawLabelDisc({ x: px, y: py, r: layout.radius, lines: layout.lines, size: labelSize,
                                  font: this.ctx.font, fill: powerLabelBgColor, ink: powerLabelTextColor,
                                  rim: printer ? Math.max(1, labelSize * 0.1) : 0 });
            const disc = { x: px, y: py, r: layout.radius };
            labelDiscs.push(disc);
            // The circuit's cable, as a small gold tag beside the label -
            // option D of cables-mock.html, "an option when doing the docs
            // per screen" (2026-09-06): per screen, default OFF, and the
            // same test in exportMode so the PDF is what was asked for.
            // Placed and drawn by drawCableTags once every label is down:
            // inside the screen, right of the label when that fits, else
            // left of it, and off any other label's disc. A wrapped tag is
            // taller than its label circle, so it carries the screen's top
            // and bottom too and shifts inside them the way the circle's
            // center was shifted.
            let cableText = null;
            if (layer.showPowerCableTags === true && circuitNum != null
                    && window.app
                    && typeof window.app.powerCircuitCable === 'function') {
                // A cable on a circuit no distro feeds draws nowhere, the
                // working view included (printedCircuitCable): no distro, no
                // extension. The owner, 2026-10-20: "i have no circuits on a
                // distro but it shows extensions on my screen" - leftovers
                // whose circuits were renumbered under them. Before, only an
                // exported map left them off.
                // A circuit alone on a DIRECT output (1.5): its one cable,
                // distro to screen - its own when typed, else the output's -
                // from the direct-output stock, as the pull sheet and the
                // tray write it (directCircuitCable). A crowded output's
                // home run is no one circuit's cable.
                const direct = typeof window.app.directCircuitCable === 'function'
                    ? window.app.directCircuitCable(layer, circuitNum) : null;
                const cable = direct || (typeof window.app.printedCircuitCable === 'function'
                    ? window.app.printedCircuitCable(layer, circuitNum)
                    : window.app.powerCircuitCable(layer, circuitNum));
                if (cable) cableText = cable.text;
            }
            const gang = circuitNum != null ? gangByRun.get(circuitNum) || null : null;
            if (cableText || gang) pendingTags.push({ text: cableText, disc, gang, step, run: circuitNum });
        };
        // The run's first step - its first cabinet to its second, center
        // to center, in the frame the daisy is drawn in (a custom path's
        // own order; drawCableTags turns it upright). Null for a circuit
        // of one cabinet. The tags' side is read off it (2026-09-25).
        const firstStep = (a, b) => (a && b)
            ? { dx: (b.x + b.width / 2) - (a.x + a.width / 2),
                dy: (b.y + b.height / 2) - (a.y + a.height / 2),
                ax: a.x + a.width / 2, ay: a.y + a.height / 2 }
            : null;
        const drawCircuitLabel = (panelStart, panelNext, circuitNum) => {
            const label = window.app ? window.app.getPowerCircuitLabel(layer, circuitNum) : `S1-${circuitNum}`;
            const layout = labelLayout(label);
            const { px, py } = clampLabelCenter(
                panelStart.x + panelStart.width / 2,
                panelStart.y + panelStart.height / 2, layout.radius);
            drawLabelBubble(layout, px, py, circuitNum, firstStep(panelStart, panelNext));
        };

        if (useColorCodedView) {
            if (!Array.isArray(layer._powerCircuits) && window.app) {
                const assignments = window.app.calculatePowerAssignments(layer);
                layer._powerError = assignments.error;
                layer._powerCircuits = assignments.circuits || [];
                layer._powerCircuitNumKeys = assignments.nums || null;
            }
            if (layer._powerError || !Array.isArray(layer._powerCircuits)) {
                this.ctx.restore();
                return;
            }
            const colorViewKeys = layer._powerCircuitNumKeys;
            // v0.11.0: `circuits` can now hold a peer's cabinets, and the label
            // is parked on the circuit's FIRST cabinet - which may be one of
            // them. Its raw x/y mean nothing inside this layer's transform, so
            // a crossing circuit's label is deferred to the overlay pass with
            // the lines, and there it is rebuilt from overlay-frame shims.
            const colorViewOwners = layer._powerCircuitOwners;
            layer._powerCircuits.forEach((circuitPanels, idx) => {
                if (!circuitPanels || circuitPanels.length === 0) return;
                const circuitNum = colorViewKeys ? colorViewKeys[idx] : idx + 1;
                const path = (isCustom && layer.powerCustomPaths)
                    ? (layer.powerCustomPaths[circuitNum] || []) : [];
                const crosses = !!(colorViewOwners && colorViewOwners[idx]);
                if (this._crossMemberPass) {
                    if (!crosses) return;
                    const shims = this._crossMemberDrawPanels(layer, path);
                    if (shims.length === 0) return;
                    drawCircuitLabel(shims[0], shims[1], circuitNum);
                    return;
                }
                if (crosses) {
                    this._deferCrossMemberPath(layer, path);
                    return;
                }
                // dock drag: color-coded view draws no daisy, so the
                // underlay is the whole of the run highlight here
                this._dockRunUnderlay(circuitPanels, layer, circuitNum);
                drawCircuitLabel(circuitPanels[0], circuitPanels[1], circuitNum);
            });
            drawCableTags();
            this.ctx.restore();
            return;
        }

        // The daisy polyline + direction arrows for ONE run of panels -
        // shared by the whole-circuit path and the per-branch splitter path.
        const drawDaisyLines = (circuitPanels, currentLineColor, circuitNum) => {
            this.ctx.strokeStyle = currentLineColor;
            this.ctx.lineWidth = lineWidth;
            // Printer page: this circuit's own dash, butt-capped so a fine
            // pattern stays a pattern instead of fusing into a solid line.
            const dash = this._runDash(shownNum(circuitNum), lineWidth);
            this.ctx.save();
            this.ctx.setLineDash(dash);
            if (dash.length) this.ctx.lineCap = 'butt';

            for (let i = 0; i < circuitPanels.length - 1; i++) {
                const current = circuitPanels[i];
                const next = circuitPanels[i + 1];
                const cx = this.snap(current.x + current.width / 2);
                const cy = this.snap(current.y + current.height / 2);
                const nx = this.snap(next.x + next.width / 2);
                const ny = this.snap(next.y + next.height / 2);
                this.ctx.beginPath();
                this.ctx.moveTo(cx, cy);
                this.ctx.lineTo(nx, ny);
                this.ctx.stroke();
                runSegs.push([cx, cy, nx, ny, circuitNum]);
            }
            this.ctx.restore();

            this.ctx.fillStyle = arrowColor;
            for (let i = 0; i < circuitPanels.length - 1; i++) {
                const current = circuitPanels[i];
                const next = circuitPanels[i + 1];
                const cx = this.snap(current.x + current.width / 2);
                const cy = this.snap(current.y + current.height / 2);
                const nx = this.snap(next.x + next.width / 2);
                const ny = this.snap(next.y + next.height / 2);
                const midX = this.snap((cx + nx) / 2);
                const midY = this.snap((cy + ny) / 2);
                const angle = Math.atan2(ny - cy, nx - cx);
                const arrowLen = lineWidth * 3;
                this.ctx.beginPath();
                this.ctx.moveTo(
                    midX + arrowLen * Math.cos(angle),
                    midY + arrowLen * Math.sin(angle)
                );
                this.ctx.lineTo(
                    midX - arrowLen * Math.cos(angle - Math.PI / 5),
                    midY - arrowLen * Math.sin(angle - Math.PI / 5)
                );
                this.ctx.lineTo(
                    midX - arrowLen * Math.cos(angle + Math.PI / 5),
                    midY - arrowLen * Math.sin(angle + Math.PI / 5)
                );
                this.ctx.closePath();
                this.ctx.fill();
            }
            collectJumps(circuitPanels);
        };

        const drawCircuit = (circuitPanels, circuitNum) => {
            if (circuitPanels.length === 0) return;
            // dock drag: the circuit under the cursor lights up first
            this._dockRunUnderlay(circuitPanels, layer, circuitNum);
            const currentLineColor = useRandomColors ? randomColors[(shownNum(circuitNum) - 1) % randomColors.length] : lineColor;
            drawDaisyLines(circuitPanels, currentLineColor, circuitNum);
            drawCircuitLabel(circuitPanels[0], circuitPanels[1], circuitNum);
        };

        // A splitter circuit: each branch is its own short daisy, and the
        // ONE circuit label sits at the FAN-OUT - centered across the span
        // of the run-head panels (between the two heads of a 2fer, over the
        // middle of a 3fer) - with the dashed stubs radiating from the
        // bubble to every run head. v0.12.0: it used to sit on run 1's first
        // panel with the stubs crossing to the other heads, which read as
        // clutter on a real wall; a single-branch circuit keeps the plain
        // first-panel label.
        const drawCircuitBranches = (branches, circuitNum) => {
            const live = (branches || []).filter(b => b && b.length > 0);
            if (!live.length) return;
            // dock drag: every branch of the circuit lights together
            live.forEach(b => this._dockRunUnderlay(b, layer, circuitNum));
            const currentLineColor = useRandomColors ? randomColors[(shownNum(circuitNum) - 1) % randomColors.length] : lineColor;
            live.forEach(b => drawDaisyLines(b, currentLineColor, circuitNum));
            if (live.length === 1) {
                drawCircuitLabel(live[0][0], live[0][1], circuitNum);
                return;
            }
            const heads = live.map(b => b[0]);
            const hx = heads.map(h => h.x + h.width / 2);
            const hy = heads.map(h => h.y + h.height / 2);
            const label = window.app ? window.app.getPowerCircuitLabel(layer, circuitNum) : `S1-${circuitNum}`;
            const layout = labelLayout(label);
            const { px, py } = clampLabelCenter(
                (Math.min(...hx) + Math.max(...hx)) / 2,
                (Math.min(...hy) + Math.max(...hy)) / 2, layout.radius);
            this.ctx.save();
            this.ctx.strokeStyle = currentLineColor;
            this.ctx.lineWidth = Math.max(1, lineWidth * 0.6);
            this.ctx.setLineDash([lineWidth * 1.5, lineWidth]);
            for (const h of heads) {
                this.ctx.beginPath();
                this.ctx.moveTo(px, py);
                this.ctx.lineTo(this.snap(h.x + h.width / 2), this.snap(h.y + h.height / 2));
                this.ctx.stroke();
            }
            this.ctx.restore();
            // The fan-out disc names every branch; its tags go by the
            // first branch that has a step (the runs of one splitter leave
            // their heads the same way on an organized wall).
            const lead = live.find(b => b.length > 1);
            drawLabelBubble(layout, px, py, circuitNum, lead ? firstStep(lead[0], lead[1]) : null);
        };

        if (isCustom && layer.powerCustomPaths) {
            const circuitNums = Object.keys(layer.powerCustomPaths)
                .map(n => parseInt(n, 10))
                .filter(n => (layer.powerCustomPaths[n] || []).length > 0)
                .sort((a, b) => a - b);
            // Manual splitter merges: the group's member paths draw as the
            // BRANCHES of one shared circuit - one label (the first member's
            // number), dashed stubs to the other runs. A share with a leg on
            // a group peer draws the same way, whole, in the overlay pass:
            // drawn leg by leg, every leg past the first printed its own raw
            // number as a circuit of its own - a grouped custom wall of 3fers
            // read S2-2, S2-2, S2-3 ... and S3-4 on a 15-circuit wall
            // (2026-10-20).
            const groups = (window.app && typeof window.app.appliedSplitterGroups === 'function')
                ? window.app.appliedSplitterGroups(layer, circuitNums).merge : [];
            const inG = new Map();
            groups.forEach(g => g.forEach(n => inG.set(n, g)));
            const homePanelsOf = (circuitNum) => (layer.powerCustomPaths[circuitNum] || [])
                .map(pos => window.app.getPanelByRowCol(layer, pos.row, pos.col))
                .filter(p => p && !p.hidden);
            const done = new Set();
            circuitNums.forEach(circuitNum => {
                if (done.has(circuitNum)) return;
                const g = inG.get(circuitNum);
                if (g) {
                    const members = g.filter(n => circuitNums.includes(n));
                    const crosses = members.some(n =>
                        this._pathCrossesMembers(layer, layer.powerCustomPaths[n] || []));
                    members.forEach(n => done.add(n));
                    if (!crosses) {
                        if (!this._crossMemberPass) drawCircuitBranches(members.map(homePanelsOf), members[0]);
                        return;
                    }
                    if (this._deferCrossMember(layer, true, (id) => members.some(n =>
                        this._resolvePathPanels(layer, layer.powerCustomPaths[n] || [])
                            .some(h => h.layer && h.layer.id === id)))) return;
                    drawCircuitBranches(members.map(n =>
                        this._crossMemberDrawPanels(layer, layer.powerCustomPaths[n] || [])), members[0]);
                    return;
                }
                const path = layer.powerCustomPaths[circuitNum] || [];
                // v0.11.0: same split as the data-flow custom branch, and it has
                // to stay in step with preparePowerLayerRenderData above - the
                // two read the same paths and a divergence would show up as a
                // circuit that is tinted but not wired, or wired twice.
                if (this._deferCrossMemberPath(layer, path)) return;
                if (this._crossMemberPass) {
                    drawCircuit(this._crossMemberDrawPanels(layer, path), circuitNum);
                    return;
                }
                drawCircuit(homePanelsOf(circuitNum), circuitNum);
            });
            drawCableTags();
            this.ctx.restore();
            return;
        }

        // v0.12: an automatic circuit CAN leave its layer - same change as the
        // one in renderDataFlowArrows above, and the same reason for the overlay
        // pass. A circuit that stays home draws here exactly as it did.
        if (!Array.isArray(layer._powerCircuits) && window.app) {
            const assignments = window.app.calculatePowerAssignments(layer);
            layer._powerError = assignments.error;
            layer._powerCircuits = assignments.circuits || [];
            layer._powerCircuitRuns = assignments.runs || null;
            layer._powerCircuitNumKeys = assignments.nums || null;
            layer._powerCircuitOwners = this._powerOwnerIdRows(layer, assignments.layers);
        }
        if (layer._powerError) {
            this.ctx.restore();
            return;
        }

        // The cached owner rows hold ids (_powerOwnerIdRows); resolve them
        // through the same scope authority the ids were minted from.
        const ownerById = (window.app && typeof window.app.getPathScopeLayers === 'function')
            ? new Map(window.app.getPathScopeLayers(layer).map(l => [l.id, l]))
            : null;
        const autoNumKeys = layer._powerCircuitNumKeys;
        layer._powerCircuits.forEach((circuitPanels, idx) => {
            if (!circuitPanels || circuitPanels.length === 0) return;
            const circuitNum = autoNumKeys ? autoNumKeys[idx] : idx + 1;
            const owners = layer._powerCircuitOwners && layer._powerCircuitOwners[idx];
            const crosses = Array.isArray(owners)
                && owners.some(id => id != null && id !== layer.id);
            if (this._deferCrossMember(layer, crosses,
                (id) => circuitPanels.some((p, i) => (owners[i] == null ? layer.id : owners[i]) === id))) return;
            // A crossing circuit is drawn through each cabinet's own member's
            // frame; a cabinet on a member this view does not draw is left off
            // the line rather than run onto blank paper.
            const ownerOf = (i) => (owners && owners[i] != null && ownerById
                && ownerById.get(owners[i])) || layer;
            const drawPanels = crosses
                ? circuitPanels
                    .map((p, i) => ((ownerOf(i).visible !== false)
                        ? this._crossMemberPanelShim(ownerOf(i), p) : null))
                    .filter(Boolean)
                : circuitPanels;
            // Splitter circuit: break the daisy at run boundaries and fan
            // dashed stubs out from the feed - one label either way. The run
            // counts index the same list either way, so a crossing splitter
            // circuit keeps its branches instead of collapsing into one daisy.
            const counts = layer._powerCircuitRuns && layer._powerCircuitRuns[idx];
            if (counts && counts.length > 1) {
                let off = 0;
                drawCircuitBranches(
                    counts.map(n => drawPanels.slice(off, off += n)), circuitNum);
                return;
            }
            drawCircuit(drawPanels, circuitNum);
        });

        drawCableTags();
        this.ctx.restore();
    },

    // Soca/multi brackets above the wall on the power map: one bracket per
    // multi spanning the columns its 6 legs feed, labeled with the multi
    // name and home-run length (Binder convention). Brackets stack upward
    // when their spans overlap (row-major circuits usually span full width).
    //
    // Style B (2026-08-31): each pill carries a darker text badge with the
    // box's connector type - SOCA 208 / SOCA 120 / L21-30, read off the
    // screen's effective breakout - beside the name · length; a breakout
    // the type table does not name gets no badge. Stacking is unchanged
    // and exports draw the same path, so the badge prints when the
    // checkbox is on.
    //
    // Mid plug-drag, the multi the drop would feed draws DASHED under the
    // name the box would get ("SL3", the naming index's own derivation, so
    // it reads exactly as the committed bracket will): the pending
    // bracket. `pendingOnly`
    // is the brackets-off pass, which draws that one bracket and nothing
    // else.
    // The stacking rows of a screen's multi bands: each bracket on the
    // first row its x-span is free on (a hair of clearance either side),
    // so two that overlap or meet end to end stand one over the other.
    // [{ s, r }] in the plan's order, brackets with no span left out.
    _socaBandRows(plan) {
        const rows = [];   // per row: list of [x1, x2]
        return plan.map(s => {
            if (!Number.isFinite(s.x1) || !Number.isFinite(s.x2)) return null;
            let r = 0;
            for (; ; r++) {
                const row = rows[r] || (rows[r] = []);
                if (row.every(([a, b]) => s.x2 + 12 < a || s.x1 - 12 > b)) { row.push([s.x1, s.x2]); break; }
            }
            return { s, r };
        }).filter(Boolean);
    },

    // How far a screen's multi bands stand over the first row's, in world
    // units: a row pitch for each row stacked over it (renderSocaBrackets),
    // 0 where the bands are off or all on one row. The binder frames a
    // power map with this much more room over the wall, so a stacked pill
    // is not cut off the top of the map. Not on a screen hung turned a
    // quarter (its Show Look rotation), where the rows step out by their widest pill instead.
    socaBandLift(layer) {
        if (!layer || layer.showSocaBrackets !== true || (layer.type || 'screen') !== 'screen') return 0;
        if (!window.app || typeof window.app.getSocaPlan !== 'function') return 0;
        // the turn the power map draws: the screen as it hangs
        const deg = this._soloTurn(layer, this.showLookTurnDeg(layer));
        if (deg === 90 || deg === 270) return 0;
        const placed = this._socaBandRows(window.app.getSocaPlan(layer) || []);
        const rows = Math.max(0, ...placed.map(p => p.r));
        const labelSize = Math.max(11, (layer.powerLabelSize || 14) * 0.9);
        return rows * (labelSize + 14);
    },

    renderSocaBrackets(layer, pendingOnly) {
        if (!window.app || typeof window.app.getSocaPlan !== 'function') return;
        if ((layer.type || 'screen') !== 'screen') return;
        const pend = this._pendingPlugFor(layer);
        if (pendingOnly && !pend) return;
        let plan = window.app.getSocaPlan(layer);
        if (pendingOnly) plan = plan.filter(s => s.soca === pend.socaIndex);
        if (!plan.length) return;
        const badge = typeof window.app.outputTypeForBreakout === 'function'
            && typeof window.app.getPowerBreakout === 'function'
            ? window.app.outputTypeForBreakout(window.app.getPowerBreakout(layer), layer.powerVoltage)
            : null;
        const badgeText = badge ? badge.badge : null;
        const bounds = this.getLayerBounds(layer);
        const top = bounds.y;
        const labelSize = Math.max(11, (layer.powerLabelSize || 14) * 0.9);
        const legFont = Math.max(8, labelSize * 0.62);
        const pillH = labelSize + 6;
        // THE BAND'S OWN STRIP (2026-09-09). The pill used to straddle the
        // bracket line - and the bracket line is also where the leg ruler
        // hangs from, so every leg tick under the pill ran through it and
        // the ruler broke off wherever a band stood. On the user's own
        // export "S1-1 · 250 · 65.8A" read "S1-4". The pill now sits ON
        // the line, its bottom edge the line itself, and the ruler keeps
        // the strip beneath: two strips, never a shared pixel, and every
        // tick of the ruler reads at its full length.
        // The assembly gets exactly the height it has always had: the
        // binder's map gutter was cut for that, and a taller stack is not
        // clipped politely - it is simply lost off the top of the map's
        // bitmap, band and all. So the band's strip comes OUT of that
        // height and the ruler takes what is left, SHRINKING to fit it
        // where it must. The spacing gives way before the layout does,
        // the same instinct as the wiring sheet's adaptive pitch.
        // The row pitch is untouched for the same reason. A bracket only
        // draws a ruler when its legs sit on DISTINCT column groups (see
        // `distinct` below), and brackets that share a row's columns
        // outright draw none at all, so a stacked bracket's ruler and the
        // band under it do not meet in practice - and the map's label
        // registry (tests/test_map_label_collisions.py) is what says so
        // on real shows rather than this comment.
        const stack = 12 + legFont * 1.9 + pillH / 2;   // the room, as always
        const baseGap = Math.max(pillH * 0.4, stack - pillH);
        // The ruler shares out what is left under the line, and it does
        // not share it evenly: the L LABEL is the reading, so it keeps
        // its size as long as it can, and the TICK - which only points
        // at the columns - gives way first, down to a third of its
        // length. Both stop a pad short of the cabinets: a ruler label
        // with the wall's own edge line through it is the fault this
        // work is about, one strip further down.
        const legPad = Math.max(1, legFont * 0.15);
        const fullTick = labelSize * 0.45;
        const legTick = Math.max(fullTick * 0.35,
                                 Math.min(fullTick, (baseGap - legPad - legFont) / 1.5));
        const legSize = Math.min(legFont,
                                 Math.max(legFont * 0.7, baseGap - legPad - legTick * 1.5));
        const rowH = labelSize + 14;
        // assign stacking rows: first bracket whose x-span is free on a row
        const placed = this._socaBandRows(plan);

        this.ctx.save();
        // Printer page: the bracket and its pill in black on white.
        const orange = this._ink(layer.powerLabelBgColor || '#D95000');
        this.ctx.lineWidth = Math.max(1.5, labelSize * 0.12);
        this.ctx.strokeStyle = orange;
        this.ctx.fillStyle = orange;
        this.ctx.font = `bold ${labelSize}px ${projectFontFamily()}`;
        // A box on a distro's FACE (1.5) wears its own connector's badge
        // ("SOCAPEX 208V", "TRUE1 208V") - the face says what it is, not
        // the screen's breakout.
        const app = window.app;
        const faceBadge = (s) => {
            if (!s.distroId || typeof app.faceBox !== 'function') return null;
            const d = app.getDistros().find(x => x.id === s.distroId);
            const box = d ? app.faceBox(d, s.number) : null;
            return box ? app.faceBoxType(d, box).badge : null;
        };
        const sharedBadge = badgeText;
        // A box on a distro wears its label on paper: two boxes typed the
        // same name read "-1" / "-2", as the pull sheet and the binder
        // say them (app.distroBoxLabels).
        const boxLabels = plan.some(s => s.distroId) && typeof app.distroBoxLabels === 'function'
            ? app.distroBoxLabels() : null;
        const boxName = (s) => (s.distroId && boxLabels && boxLabels.get(`${s.distroId}|${s.number}`)) || s.name;
        // A turned screen's band and leg ruler read upright (owner,
        // 2026-12-01: edge text reads upright too): the bracket and its
        // ticks turn with the screen, each pill stands upright resting on
        // its bracket line and each L label hangs upright off its tick,
        // laid out by their turned sides (canvas.js _uprightCentre). A
        // quarter turn lays a pill's width across the strip, so the rows
        // step out by the widest pill in the row below.
        const turn = this._uprightRad();
        const swap = this._uprightSwap(turn);
        // the type badge: a darker sub-pill before the text, in the mono
        // register the chips and the LEGS line use
        const badgeFont = `bold ${Math.max(7, labelSize * 0.68)}px `
            + 'ui-monospace, Menlo, Consolas, monospace';
        const badgePad = labelSize * 0.3;
        const padX = labelSize * 0.4;
        // Each band's text and size, measured once at the band's font.
        const bandOf = (s) => {
            const badgeText = faceBadge(s) || sharedBadge;
            const dashed = !!(pend && pend.socaIndex === s.soca);
            // Home-run lengths are paperwork: they print on exported maps
            // (like the Binder's power diagram) but stay off the working view.
            // A circuit alone on a DIRECT output prints its one cable - the
            // circuit's own when typed - as the tag and the pull sheet do.
            const lone = this.exportMode && s.distroId && (s.legs || []).length === 1
                && typeof app.directCircuitCable === 'function'
                ? app.directCircuitCable(layer, s.legs[0].circuit) : null;
            // A multi on no distro has no feed and so no home run to print
            // (owner, 2026-10-17), whatever an older file left stored.
            // Written as the show's cable stock pieces ("100'+25'"): a
            // direct output's one cable from the direct-output stock, a
            // box's home run from its own kind's (multi, L21-30, Harting).
            const homeRun = this.exportMode && s.distroId
                ? this._homeRunText(lone ? lone.ft : s.length,
                                    lone ? 'direct' : (typeof app.socaHomeRunKind === 'function'
                                        ? app.socaHomeRunKind(s) : 'multi')) : '';
            // (with the breakout boxes on its open circuits)
            const fedA = typeof app.boxPowerBandAmps === 'function' ? app.boxPowerBandAmps(layer, s) : 0;
            const label = (dashed ? pend.boxName : boxName(s))
                + (homeRun ? ` · ${homeRun}` : '')
                + ` · ${(s.amps + fedA).toFixed(1)}A`;
            const tw = this.ctx.measureText(label).width;
            let bw = 0;
            if (badgeText) {
                this.ctx.save();
                this.ctx.font = badgeFont;
                bw = this.ctx.measureText(badgeText).width + badgePad * 2;
                this.ctx.restore();
            }
            const gap = badgeText ? labelSize * 0.3 : 0;
            return { badgeText, dashed, label, tw, bw, gap, pillW: tw + bw + gap + padX * 2 };
        };
        const bands = placed.map(p => ({ ...p, band: bandOf(p.s) }));
        // How far each row's line stands out from the first row's: one row
        // pitch a row, or on a quarter turn the widest pill below it.
        const lift = [];
        if (swap) {
            const rowsN = Math.max(0, ...bands.map(p => p.r + 1));
            let at = 0;
            for (let r = 0; r < rowsN; r++) {
                lift.push(at);
                const widest = Math.max(pillH, ...bands.filter(p => p.r === r).map(p => p.band.pillW));
                at += widest + (rowH - pillH);
            }
        }
        for (const { s, r, band } of bands) {
            const { badgeText, dashed, label, tw, bw, gap, pillW } = band;
            const y = top - baseGap - (swap ? lift[r] : r * rowH);
            const tick = labelSize * 0.45;
            this.ctx.save();
            if (dashed) this.ctx.setLineDash([tick * 0.7, tick * 0.5]);
            this.ctx.beginPath();
            this.ctx.moveTo(s.x1, y + tick);
            this.ctx.lineTo(s.x1, y);
            this.ctx.lineTo(s.x2, y);
            this.ctx.lineTo(s.x2, y + tick);
            this.ctx.stroke();
            this.ctx.restore();
            // Leg ticks: drop a short mark from the bracket to the columns
            // each leg feeds, labeled L1..L6 (Binder power-diagram detail).
            // Only meaningful when the legs sit on DISTINCT column groups -
            // row-based circuits all span the same columns, so their ticks
            // would pile up on one x; skip them rather than draw a smear.
            const legs = (s.legs || [])
                .filter(l => Number.isFinite(l.x1) && Number.isFinite(l.x2))
                .map(l => ({ ...l, cx: (l.x1 + l.x2) / 2 }))
                .sort((a, b) => a.cx - b.cx);
            const minGap = legFont * 2.2;
            const distinct = legs.length > 1 &&
                legs.every((l, i) => i === 0 || (l.cx - legs[i - 1].cx) >= minGap);
            if (distinct) {
                this.ctx.save();
                this.ctx.lineWidth = Math.max(1, labelSize * 0.07);
                this.ctx.font = `600 ${legSize}px ${projectFontFamily()}`;
                this.ctx.textAlign = 'center';
                this.ctx.textBaseline = 'top';
                const lw = this.ctx.lineWidth;
                // Upright on a quarter turn the label's width lies across
                // the strip: it gives way to the room under the line.
                let legPx = legSize;
                if (swap) {
                    const room = Math.max(1, baseGap - legPad - legTick * 1.6);
                    const widest = Math.max(...legs.map(l => this.ctx.measureText('L' + l.leg).width));
                    if (widest > room) {
                        legPx = legSize * room / widest;
                        this.ctx.font = `600 ${legPx}px ${projectFontFamily()}`;
                    }
                }
                for (const l of legs) {
                    this.ctx.beginPath();
                    this.ctx.moveTo(l.cx, y);
                    this.ctx.lineTo(l.cx, y + legTick * 1.5);
                    this.ctx.stroke();
                    this._noteLabelBox('rulerTick', 'L' + l.leg,
                                       l.cx - lw / 2, y, lw, legTick * 1.5);
                    const lwid = this.ctx.measureText('L' + l.leg).width;
                    if (turn) {
                        const c = this._uprightCentre(l.cx, y + legTick * 1.6, lwid, legPx, 0.5, 0, turn);
                        this._drawUprightAt(c.x, c.y, () => {
                            this._noteLabelBox('rulerLabel', 'L' + l.leg, -lwid / 2, -legPx / 2, lwid, legPx);
                            this.ctx.fillText('L' + l.leg, 0, -legPx / 2);
                        }, turn);
                        continue;
                    }
                    if (this.labelProbe) {
                        this._noteLabelBox('rulerLabel', 'L' + l.leg,
                                           l.cx - lwid / 2, y + legTick * 1.6, lwid, legSize);
                    }
                    this._fillText('L' + l.leg, l.cx, y + legTick * 1.6);
                }
                this.ctx.restore();
            }
            const cx = (s.x1 + s.x2) / 2;
            // The band's own strip: the pill RESTS on the bracket line
            // (its bottom edge IS the line) instead of straddling it, so
            // the leg ruler hanging under the line keeps a clear strip -
            // see baseGap above. On a turned screen it is drawn upright
            // about its middle, resting on the line by its turned side.
            // (px0, pillY): the pill's top-left; yText: its middle.
            const pillFont = this.ctx.font;
            const paint = (px0, pillY, yText) => {
                this._noteLabelBox('band', label, px0, pillY, pillW, pillH);
                // (the dashed pill of a plug being dragged is gone when it
                // is let go: no name steps off it)
                if (!dashed) this._nameMark('band', label, px0, pillY, pillW, pillH, this._markMatrix(), () => {
                    this.ctx.font = pillFont;
                    this.ctx.textAlign = 'center';
                    this.ctx.textBaseline = 'middle';
                    paint(px0, pillY, yText);
                });
                this.ctx.fillStyle = dashed ? 'rgba(0, 0, 0, 0.6)' : (this.printerMode ? '#ffffff' : orange);
                this.ctx.beginPath();
                if (this.ctx.roundRect) this.ctx.roundRect(px0, pillY, pillW, pillH, pillH / 2);
                else this.ctx.rect(px0, pillY, pillW, pillH);
                this.ctx.fill();
                if (this.printerMode && !dashed) {
                    this.ctx.strokeStyle = PRINTER_INK;
                    this.ctx.lineWidth = Math.max(1, labelSize * 0.08);
                    this.ctx.stroke();
                }
                if (dashed) {
                    // the pending pill: dark, dashed orange rim, orange text
                    this.ctx.strokeStyle = orange;
                    this.ctx.lineWidth = Math.max(1, labelSize * 0.08);
                    this.ctx.setLineDash([tick * 0.6, tick * 0.4]);
                    this.ctx.stroke();
                    this.ctx.setLineDash([]);
                }
                const ink = dashed ? orange
                    : (this.printerMode ? PRINTER_INK : (layer.powerLabelTextColor || '#000000'));
                let cursor = px0 + padX;
                if (badgeText) {
                    const bh = pillH - 6;
                    this.ctx.fillStyle = dashed
                        ? 'rgba(217, 80, 0, 0.22)'
                        : (this.printerMode ? '#e9e9e9' : 'rgba(0, 0, 0, 0.28)');
                    this.ctx.beginPath();
                    if (this.ctx.roundRect) this.ctx.roundRect(cursor, yText - bh / 2, bw, bh, bh / 2);
                    else this.ctx.rect(cursor, yText - bh / 2, bw, bh);
                    this.ctx.fill();
                    this.ctx.save();
                    this.ctx.font = badgeFont;
                    this.ctx.fillStyle = ink;
                    this._fillText(badgeText, cursor + bw / 2, yText + 0.5);
                    this.ctx.restore();
                    cursor += bw + gap;
                }
                this.ctx.fillStyle = ink;
                this._fillText(label, cursor + tw / 2, yText);
            };
            this.ctx.save();
            this.ctx.textAlign = 'center';
            this.ctx.textBaseline = 'middle';
            this.ctx.globalCompositeOperation = 'source-over';
            if (turn) {
                const c = this._uprightCentre(cx, y, pillW, pillH, 0.5, 1, turn);
                this._drawUprightAt(c.x, c.y, () => paint(-pillW / 2, -pillH / 2, 0), turn);
            } else {
                paint(cx - pillW / 2, y - pillH, y - pillH / 2);
            }
            this.ctx.restore();
        }
        this.ctx.restore();
    },

    // A multi's typed home run as the exported map's bracket prints it,
    // in the show's unit ("100'" / "30 m"): the pull sheet's own reading
    // (app-cable-units.js parseCableLength - a number, or one with the
    // show's unit), '' for no length. `kind` writes it as the show's cable
    // stock pieces (cableStockText).
    _homeRunText(raw, kind = 'multi') {
        if (window.app && typeof window.app.cableStockText === 'function') {
            return window.app.cableStockText(raw, kind);
        }
        if (window.app && typeof window.app.cableLengthText === 'function') {
            return window.app.cableLengthText(raw);
        }
        return String(raw == null ? '' : raw).trim();
    },

    // The plug drag's pending box on this screen, off the dock's live drop
    // target (app-dock.js _dockScreenTarget stamps `plug` on it, and so
    // does the hit test for a typed spare box over a circuit - a `run`
    // target): the multi index the drop would feed and the name the box
    // would get. Null when no plug drag targets this screen, or the drop
    // would be refused.
    _pendingPlugFor(layer) {
        const t = window.app && window.app._dockDropTarget;
        if (!t || (t.kind !== 'screen' && t.kind !== 'run')
                || t.layerId !== layer.id) {
            return null;
        }
        return (t.plug && t.plug.ok) ? t.plug : null;
    },

    // The shared circuits of a screen, resolved for drawing: one entry per
    // circuit that gangs more than one run - its number, the run ids it
    // joins, how many ways the splitter is, and whether the shared load is
    // past the screen's amps figure (the soca plan's per-leg amps against
    // powerAmperage - the same `over` the tray's gang tag reads). Read by
    // the bracket under the runs' feet AND by the label pass, which hangs
    // the Nfer pill off every disc the shared circuit gets - so the two
    // never disagree about which circuits are shared. Empty off a
    // non-screen layer, or when the app is not up (a unit render).
    _nferGangs(layer) {
        if (!window.app || typeof window.app.screenCircuits !== 'function') return [];
        if ((layer.type || 'screen') !== 'screen') return [];
        const shared = window.app.screenCircuits(layer)
            .filter(c => Array.isArray(c.runIds) && c.runIds.length > 1);
        if (!shared.length) return [];
        // 80% of the breaker on a US screen (app circuitCapacity).
        const cap = typeof window.app.circuitCapacity === 'function'
            ? window.app.circuitCapacity(layer).amps : (parseFloat(layer.powerAmperage) || 0);
        const specs = new Map();
        const byNum = this._circuitLegs(layer, specs);
        return shared.map(c => {
            const leg = byNum.get(c.num);
            const amps = leg ? leg.amps || 0 : 0;
            const ampsAvg = leg ? leg.ampsAvg : null;
            // judged on the figure it reads: its average where planned by
            // average (owner, 2026-12-14; app circuitLoadState)
            const state = this._circuitStateAt(cap, amps, ampsAvg, !!(leg && leg.readsAvg));
            return { num: c.num, runIds: c.runIds.slice(), ways: c.runIds.length,
                     over: state === 'over', amps, ampsAvg,
                     ...this._circuitAmpsReading(layer, leg, specs.get(c.num)),
                     panels: c.panels, layers: c.layers };
        });
    },

    // circuit number -> its soca plan leg ({ amps, ampsAvg, ... }).
    // `specs`, when given, is filled with circuit number -> the source
    // spec of its multi (a screen fed from several kinds of source).
    _circuitLegs(layer, specs) {
        const byNum = new Map();
        if (window.app && typeof window.app.getSocaPlan === 'function') {
            (window.app.getSocaPlan(layer) || []).forEach(s =>
                (s.legs || []).forEach(l => {
                    byNum.set(l.circuit, l);
                    if (specs && s.spec) specs.set(l.circuit, s.spec);
                }));
        }
        return byNum;
    },

    // SHOW CIRCUIT AMPS (owner, 2026-12-18). "the tags don't need to show
    // how much amps per two fer or three fer. maybe we add a check box for
    // that?", then "the show amps should be just for any power circuit",
    // "but again only when checked". Per screen (showPowerCircuitAmps),
    // default OFF, saved shows included, and the same test in exportMode
    // so the PDF matches the screen. Off, no tag wears amps. On, EVERY
    // circuit's tag reads its amps against its breaker, `ampsText`
    // "16.2 A of 20 A" (app circuitAvgText): at average on a circuit that
    // reads at average (app circuitReadsAverage, owner 2026-12-14), at max
    // on every other one. The breaker is the one the plan reads it against:
    // its own multi's source on a screen fed from several, else the
    // screen's (app getSocaPlan).
    _circuitAmpsReading(layer, leg, spec) {
        if (!layer || layer.showPowerCircuitAmps !== true) return {};
        const app = window.app;
        if (!leg || !app || typeof app.circuitAvgText !== 'function') return {};
        if (leg.readsAvg) return { ampsText: app.circuitAvgText(leg.ampsAvg, leg.breakerA) };
        const breakerA = spec && Number(spec.breakerA) > 0 ? app.circuitReadA(spec.breakerA, spec.heldA)
            : (typeof app.circuitCapacity === 'function' ? Number(app.circuitCapacity(layer).circuitA) || 0 : 0);
        if (!(breakerA > 0)) return {};
        return { ampsText: app.circuitAvgText(leg.amps || 0, breakerA) };
    },

    // 'over' or null for a circuit against `cap`, on the figure it reads.
    _circuitStateAt(cap, amps, ampsAvg, readsAvg = false) {
        if (window.app && typeof window.app.circuitLoadState === 'function') {
            return window.app.circuitLoadState(cap, amps, ampsAvg, readsAvg);
        }
        return cap > 0 && amps > cap + 1e-9 ? 'over' : null;
    },

    // The circuits of ONE run past their limit, as pill entries of their
    // own ({ num, ways: 1, over }): a hand-drawn or redrawn circuit can
    // carry more than an automatic one ever packs, and the wall says OVER.
    // A circuit read at average (owner, 2026-12-14) is OVER only past its
    // limit at average. With Show Circuit Amps on (owner, 2026-12-18)
    // every circuit wears its figure (ampsText, _circuitAmpsReading); off,
    // only an OVER one has a pill. Shared circuits are _nferGangs'.
    _circuitFlags(layer) {
        if (!window.app || typeof window.app.screenCircuits !== 'function') return [];
        if ((layer.type || 'screen') !== 'screen') return [];
        if (typeof window.app.circuitCapacity !== 'function') return [];
        const app = window.app;
        const cap = app.circuitCapacity(layer).amps;
        if (!(cap > 0)) return [];
        const single = app.screenCircuits(layer)
            .filter(c => !(Array.isArray(c.runIds) && c.runIds.length > 1));
        if (!single.length) return [];
        // The plan is read only for a screen with a circuit past its limit
        // at max (the soca plan's own sum, _circuitWatts and the boxes on
        // it, at the screen's voltage): every frame of every other screen
        // stays as cheap as it was. A screen fed from several kinds of
        // source draws at each source's voltage, so it always reads it.
        // A screen planned by average reads it too (it is judged at
        // average), and so does one with Show Circuit Amps on: every one
        // of its circuits wears its figure (_circuitAmpsReading).
        const volts = parseFloat(layer.powerVoltage) || 0;
        const mixed = Array.isArray(layer.powerSources) && layer.powerSources.length > 0;
        const byAverage = typeof app.plansByAverage === 'function' && app.plansByAverage(layer);
        const amps = layer.showPowerCircuitAmps === true;
        if (!mixed && !byAverage && !amps && typeof app._circuitWatts === 'function' && volts > 0) {
            const boxW = (c) => (typeof app.boxPowerCircuitWatts === 'function'
                ? app.boxPowerCircuitWatts(layer, c.num, volts) : 0);
            const past = single.some(c => (app._circuitWatts(layer, c.panels, c.layers) + boxW(c)) / volts
                > cap + 1e-9);
            if (!past) return [];
        }
        const specs = new Map();
        const legs = this._circuitLegs(layer, specs);
        const out = [];
        for (const c of single) {
            const leg = legs.get(c.num);
            if (!leg) continue;
            const state = this._circuitStateAt(cap, leg.amps || 0, leg.ampsAvg, !!leg.readsAvg);
            const reading = this._circuitAmpsReading(layer, leg, specs.get(c.num));
            if (!state && !reading.ampsText) continue;
            out.push({ num: c.num, runIds: [c.num], ways: 1, over: state === 'over',
                       amps: leg.amps || 0, ampsAvg: leg.ampsAvg,
                       ...reading, panels: c.panels, layers: c.layers });
        }
        return out;
    },

    // The Nfer pill's text for one circuit's pill, or null for no pill.
    // "2fer" / "3fer", "· OVER" appended when the shared load is past the
    // circuit's amps. The tag is text the user may not want on the wall -
    // "i need a way to disable the twofer/3fer text on the screen if i
    // dont want it there" (2026-09-06): per screen (showPowerNferTags,
    // default on), and the same test in exportMode so the PDF matches the
    // screen. An OVER gang is a warning, not decoration: with the tags off
    // it still prints OVER alone, because a red stroke by itself is easy
    // to miss on a busy wall.
    // With Show Circuit Amps on (owner, 2026-12-18) the circuit's amps
    // against its breaker follow the 2fer / 3fer, "3fer · 16.2 A of 20 A",
    // and stand alone on a circuit of one run or with the 2fer / 3fer tags
    // off; OVER after them past the limit. Off, no amps: a shared circuit
    // reads "3fer", a circuit of one run has no pill unless it is OVER.
    _nferTagText(layer, gang) {
        const tagsOff = layer.showPowerNferTags === false;
        if (gang.over && this._rlFrame) {
            this._rlError(`over:${layer.id}:${gang.num}`,
                `${layer.name || 'Screen'} (#${layer.id}): circuit ${gang.num} is OVER`
                + (gang.ways > 1 ? ` (${gang.ways}fer)` : ''));
        }
        const flag = gang.over ? _t('OVER') : '';
        // the 2fer / 3fer (a shared circuit, the tags on), its amps (Show
        // Circuit Amps on, _circuitAmpsReading: at average where it reads
        // at average, else at max), its OVER - whichever it has
        const fer = gang.ways >= 2 && !tagsOff ? `${gang.ways}fer` : '';
        const said = [fer, gang.ampsText || '', flag].filter(Boolean).join(' · ');
        return said || null;
    },

    // The Nfer pill's colors: the tray's gang tag is the model - a dark
    // pill, white text, a gray rim - and red with a white rim when OVER.
    // Its own color, never the label's: a gang tag in the power label's
    // orange sat on the wall as one more orange disc - "when two fer is
    // shown it should not be the same color as the power label due to it
    // being hard to read" (2026-09-06). The printer page swaps the family
    // for black on white in drawCableTag itself, OVER saying so in text.
    _nferTagColors(gang) {
        if (gang.over) return { fill: '#d05a52', rim: '#ffffff', ink: NFER_TAG_COLORS.ink };
        return NFER_TAG_COLORS;
    },

    // The cable tag: "10' True1" in the mock's gold on near-black with a
    // gold rim (.cl .tag of cables-mock.html), hung off the right edge of
    // the label circle in the label's own size register - a reading beside
    // the label, never a second label. `x` is the circle's right edge.
    // `colors` swaps the family - the data side's snake / home-run tag
    // wears the data cable's blue (DATA_CABLE_TAG_COLORS) through this
    // same drawer rather than a second one.
    //
    // `opts.flip` hangs the tag off the LEFT edge instead (x is then the
    // circle's left edge): a label on the wall's right edge would push
    // its tag off the screen and under the next one - "there are no tags
    // for SR 1-1 and so on. they are to the right behind the other screen.
    // they should be on the inside of the screen" (2026-09-06). The
    // callers measure with cableTagWidth and flip when the right side
    // would leave the screen.
    //
    // A long tag wraps at its spaces the way a port label does - "also we
    // should add wrapping like we did to port labels on cable extensions
    // such as Snake 1 SR A would be / Snake 1 / SR A" (2026-09-07). The
    // rule, in cableTagLayout: a tag wider than 4.5 x labelSize on one
    // line splits at whitespace into the fewest lines (at most 3) whose
    // widest line fits that cap. 4.5 x labelSize is about the label
    // marker's own diameter plus one: past that a pill stops reading as a
    // tag beside its label and starts covering cabinets. A tag that fits,
    // or has no space to break at, stays on one line.
    //
    // A power cable's tag, a length and a connector, is on two lines
    // whatever its width: the length over the connector (owner, 2026-12-16:
    // "we should probably have most, if not all, cable tag text wrap
    // because it saves more space and kind of looks cleaner").
    cableTagWidth(text, labelSize, wrap) {
        return labelSize * 0.25 + this.cableTagLayout(text, labelSize, wrap).width;   // gap + pill
    },

    // The words a cable tag may break between. A bare number or a single
    // character is a name's suffix, not a word of its own - "Snake 1",
    // "SR A", "SNAKE A" - so it stays with the word before it and a wrap
    // never strands it at the head of a line: the user's own split of
    // "Snake 1 SR A" is "Snake 1" / "SR A", where a purely width-balanced
    // break would have given "Snake" / "1 SR A". (The port label keeps its
    // raw tokens: its wrap is about circle size, and "SR" over "A1" is the
    // shape it was built for.) A length in meters, one piece or a stock
    // split ("30 m+8 m"), is one word too.
    _cableTagUnits(text) {
        const tokens = String(text).trim().split(/\s+/).filter(t => t.length > 0);
        const units = [];
        for (const t of tokens) {
            const suffix = units.length > 0 && (t.length === 1 || /^\d+$/.test(t)
                || (/^m\+/.test(t) && /\d$/.test(units[units.length - 1])));
            if (suffix) units[units.length - 1] += ' ' + t;
            else units.push(t);
        }
        return units;
    },

    // A cable tag's length and its connector, [length, connector] ("25'"
    // and "TRUE1", "30 m+8 m" and "powerCON"), or null for any other tag.
    _cableTagParts(text) {
        const m = /^([\d.,]+(?:'| m)(?:\+[\d.,]+(?:'| m))*) (\S.*)$/.exec(String(text));
        return m ? [m[1], m[2]] : null;
    },

    // Where a tag of the Power map may break in two, [top, bottom], or null:
    // a cable's length over its connector ("25'" over "TRUE1", "100'+25'"
    // over "TRUE1"), and any other tag at one of its " · " joints ("2fer"
    // over "OVER"), the joint that leaves the narrower pill. Never inside a
    // name or a length. `widthOf` measures a string in the tag's font.
    _tagJoint(text, widthOf) {
        const str = String(text);
        const parts = str.split(' · ');
        if (parts.length > 1) {
            let best = null, least = Infinity;
            for (let i = 1; i < parts.length; i++) {
                const two = [parts.slice(0, i).join(' · '), parts.slice(i).join(' · ')];
                const w = Math.max(...two.map(widthOf));
                if (w < least - 1e-6) { least = w; best = two; }
            }
            return best;
        }
        return this._cableTagParts(str);
    },

    /**
     * Lay a cable tag out: { lines, width, height } plus the register it
     * was measured in (size, padX, lineHeight). `width` and `height` are
     * the pill's: the widest line plus the side padding, and
     * lines x lineHeight + 4. The leading is the tag's own text size, so
     * one line gives exactly the old size + 4 pill and a stack stays as
     * tight as one tag should. When even three lines cannot meet the cap
     * the three-line split stands - it is as narrow as the tag gets.
     *
     * A cable's length and connector are two lines (_cableTagParts), each
     * centered in the pill (`centered`); a connector past the cap on its own
     * takes two of the three. `wrap` says otherwise where a tag has no clear
     * place as it is (_clearTags): false puts a cable on one line, true any
     * other tag on two at its joint (_tagJoint; "2fer" over "OVER").
     * A circuit's own pill (_nferTagText: "3fer", "16.2 A of 20 A",
     * "OVER" and their joins) is centered on every line too (owner,
     * 2026-12-18: "it should be centered not left adjusted"). So is every
     * other tag of more than one line, a snake over its extension
     * (2026-12-23). `stands`: a tag that keeps off the discs round it by its
     * one-line height, however many lines it is on (_tagMore) - a cable, a
     * circuit's pill, a tag broken at its joint. A data tag past the cap
     * keeps off by its whole height, as it always has. `wrap` 'two' puts a
     * data tag on two lines at its words, for a place one line would leave
     * off its port's center (_placeCableTag).
     */
    cableTagLayout(text, labelSize, wrap) {
        // The tag's text is 85% of the map's label size (owner, 2026-09-26,
        // picked from rendered sizes on his show: at 70% "the cable length
        // text is a bit small").
        const size = Math.max(8, labelSize * 0.85);
        const padX = size * 0.45;
        const lineHeight = size;
        const str = String(text);
        // (measured once a frame: every place a tag is tried at asks again;
        // a frame that only moves the view keeps the measures of the frame
        // before, canvas.js render's _planEpoch)
        const seq = this._planEpoch || 0;
        if (!this._tagLayouts || this._tagLayouts.seq !== seq) this._tagLayouts = { seq, done: new Map() };
        const cable = wrap === false ? null : this._cableTagParts(str);
        const key = `${projectFontFamily()}|${size}|${wrap === 'two' ? 'w' : cable || wrap ? 2 : 1}|${str}`;
        const had = this._tagLayouts.done.get(key);
        if (had) return had;
        this.ctx.save();
        this.ctx.font = `bold ${size}px ${projectFontFamily()}`;
        const widthOf = (s) => this.ctx.measureText(s).width;
        // The wrap cap grows with the text (4.5 labels at the old 70%
        // register), so a bigger tag wraps exactly where it used to.
        const cap = size * (4.5 / 0.7);
        let lines = [str];
        let widest = widthOf(str);
        if (cable) {
            lines = cable;
            const units = this._cableTagUnits(cable[1]);
            if (units.length > 1 && widthOf(cable[1]) > cap) {
                lines = [cable[0], ...this._balancedSplit(units, 2, widthOf)];
            }
            widest = Math.max(...lines.map(widthOf));
        } else if (wrap === 'two' || widest > cap) {
            const units = this._cableTagUnits(str);
            for (let n = 2; n <= Math.min(units.length, 3); n++) {
                lines = this._balancedSplit(units, n, widthOf);
                widest = Math.max(...lines.map(widthOf));
                if (widest <= cap) break;
            }
        }
        const joint = !cable && (wrap || lines.length === 2) ? this._tagJoint(str, widthOf) : null;
        if (joint && lines.length === 1) {
            lines = joint;
            widest = Math.max(...lines.map(widthOf));
        }
        this.ctx.restore();
        const stands = !!cable || wrap === 'two' || this._isCircuitTagText(str)
            || (!!joint && lines[0] === joint[0] && lines[1] === joint[1]);
        const out = {
            lines, size, padX, lineHeight, stands,
            centered: stands || lines.length > 1,
            width: widest + padX * 2,
            height: lines.length * lineHeight + 4,
        };
        this._tagLayouts.done.set(key, out);
        return out;
    },

    // Whether `text` is a circuit's own pill (_nferTagText): its parts,
    // joined by " · ", each a "2fer" / "3fer", an "OVER" or an amps
    // reading "16.2 A of 20 A". No cable tag reads that way - a cable is a
    // length and a connector, a data tag a name.
    _isCircuitTagText(text) {
        const parts = String(text).split(' · ');
        const over = _t('OVER');
        return parts.every(p => /^\d+fer$/.test(p) || p === over
            || /^\d+(?:\.\d+)? A .*\d+(?:\.\d+)? A$/.test(p));
    },

    // The pill a cable tag draws, before anything is painted: its rect in
    // the caller's frame and the layout it was measured with - the drawer
    // and the placement read the same rect, so a placement tested clear
    // of a label is the pill that lands. `opts.side` says where the pill
    // hangs off the anchor (x, y):
    //   'right' (the default) - x is the circle's RIGHT edge, y its center
    //   'left'  (opts.flip)   - x is the circle's LEFT edge, y its center
    //   'below' / 'above'     - x is the circle's CENTER, y its bottom /
    //                           top edge; the pill is centered under / over
    // `opts.top` / `opts.bottom` are the screen's edges: a pill taller than
    // the room shifts inside them the way the circle's center was shifted
    // inside the screen. `opts.left` / `opts.right` do the same for a
    // below / above pill, which is centered on its label rather than hung
    // off its edge and so has no side of its own to keep: they are how far
    // it may reach (_tagSpan: past the screen's edge where the space beside
    // is empty), and it slides rather than pass them. A pill hung LEFT or
    // RIGHT is never slid - it would leave the label it names.
    // `opts.wrap`: its lines (cableTagLayout). `more` is the height its
    // lines past the first add: a pill stands off a disc by its one-line
    // height, however many lines it is on (_tagCover).
    cableTagRect(text, x, y, labelSize, opts) {
        const tag = this.cableTagLayout(text, labelSize, opts && opts.wrap);
        const side = (opts && opts.side) || ((opts && opts.flip) ? 'left' : 'right');
        const stacked = side === 'below' || side === 'above';
        // A pill hung off a label's SIDE stands a quarter-label away, as
        // it always has. One hung UNDER or OVER stands further off
        // (2026-09-09): a disc is at its widest exactly where a stacked
        // pill is centered, so the quarter-label that reads as a gap
        // beside a label read as a pill welded to it on a dense wall -
        // "the label discs and their cable tags are jammed into each
        // other". More than the pill's own corner radius, so the two
        // rounded rims never look joined.
        const gap = labelSize * (stacked ? 0.6 : 0.25);
        // the rim is stroked on the pill's edge, half of it outside the
        // rect: a pill slid against the screen's edge stops that half
        // short of it, so no ink lands past the wall (QA 1.6.0: "10'
        // TRUE1" on a wall's last column printed over its border)
        const rim = this._tagRim(tag) / 2;
        let left, top;
        if (side === 'left') left = x - gap - tag.width;
        else if (side === 'right') left = x + gap;
        else left = x - tag.width / 2;
        if (side === 'below') top = y + gap;
        else if (side === 'above') top = y - gap - tag.height;
        else top = y - tag.height / 2;
        if (opts && Number.isFinite(opts.top) && Number.isFinite(opts.bottom)) {
            if (top + tag.height + rim > opts.bottom) top = opts.bottom - tag.height - rim;
            if (top - rim < opts.top) top = opts.top + rim;
        }
        if (stacked && opts && Number.isFinite(opts.left) && Number.isFinite(opts.right)) {
            if (left + tag.width + rim > opts.right) left = opts.right - tag.width - rim;
            if (left - rim < opts.left) left = opts.left + rim;
        }
        return { x: left, y: top, w: tag.width, h: tag.height, side, layout: tag, gap, rim, more: this._tagMore(tag) };
    },

    _tagMore(layout) {
        return layout.stands ? (layout.lines.length - 1) * layout.lineHeight : 0;
    },

    // A point of the frame drawCableTag notes its box in, carried where the
    // registry's boxes are (_noteLabelBox): the bitmap's own pixels.
    _tagAnchor(x, y) {
        if (!this.labelProbe) return null;
        let m = null;
        try { m = this.ctx.getTransform(); } catch (e) { m = null; }
        return m ? { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f } : { x, y };
    },

    // The width of a pill's rim (drawCableTag strokes it on the pill's
    // edge, half inside, half out), from the layout it was measured with.
    _tagRim(layout) {
        return Math.max(1, layout.size * 0.1);
    },

    // THE TAG OVER ITS PORT (owner, 2026-12-23: "we have non centered cable
    // tags"). A pill over or under a disc on a wall's first or last column
    // is centered on it wherever the part past the wall's edge lands on
    // empty space; it used to slide back inside the wall every time. Empty
    // is: no cabinet of another screen, no multi band, text or image there,
    // and inside the picture (the canvas's raster; a binder drawing's own
    // room, `tagRoom`; in any other drawing the raster does not bound, one
    // screen's own picture among them, the screen itself). Between two
    // screens that both have tags the room is shared, so their tags never
    // meet. And a pill keeps off another screen's cabinets where that
    // screen stands in this one's blank corner, inside the box round it.
    //
    // This is that room for one pass, in its upright frame `F` and set on
    // its `bounds` as `room`: { x1, x2 (the picture's edges), step (_tagStep), own (rects of
    // the screen's cabinets), walls (rects to keep off, `b1` and `b2` the
    // edges of the screen each is part of, `tags` whether that screen has
    // tags of its own) }, each rect { x1, y1, x2, y2 }.
    _tagRoomOf(layer, F, bounds) {
        const cross = !!this._crossMemberPass;
        const fr = cross ? null : this._layerDrawFrame(layer);
        const point = (x, y) => {
            if (!fr) return F.toU(x, y);
            const dx = x - fr.off.dx - (fr.rot ? fr.cx : 0), dy = y - fr.off.dy - (fr.rot ? fr.cy : 0);
            return fr.rot ? F.toU(fr.cx + dx * fr.cos + dy * fr.sin, fr.cy - dx * fr.sin + dy * fr.cos) : F.toU(dx, dy);
        };
        const carry = (r) => {
            const a = point(r.x1, r.y1), b = point(r.x2, r.y2);
            return { x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) };
        };
        const box = { x1: bounds.left, y1: bounds.top, x2: bounds.right, y2: bounds.bottom };
        const meets = (a, b) => Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > 0.01
            && Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > 0.01;
        let edge = null;
        if (this.tagRoom) edge = this.tagRoom;
        else if (!this.ignoreRasterBounds && this.rasterWidth > 0 && this.rasterHeight > 0) {
            edge = { x1: 0, y1: 0, x2: this.rasterWidth, y2: this.rasterHeight };
        }
        const pic = edge ? carry(edge) : box;
        const room = { x1: pic.x1, x2: pic.x2, own: [], walls: [], step: this._tagStep(layer) };
        if (this.soloScreen) return room;
        const mine = new Set(cross ? this._groupDrawnMembers(layer) : [layer]);
        const all = this._tagWallsOn(this._effectiveLayerCanvasId(layer));
        const at = all.findIndex(w => w.layer === layer);
        for (const w of all) if (mine.has(w.layer)) room.own.push(...w.cells.map(carry));
        all.forEach((w, i) => {
            if (mine.has(w.layer)) return;
            const whole = carry(w.box);
            const keep = (r, tags) => {
                if (Math.min(r.y2, box.y2) - Math.max(r.y1, box.y1) > 0) {
                    room.walls.push({ ...r, b1: whole.x1, b2: whole.x2, step: w.step, tags });
                }
            };
            // a text or an image over this screen is as it was
            if (!w.cells.length) { if (!meets(whole, box)) keep(whole, false); return; }
            // a screen drawn later cuts this one's writing off where the
            // boxes round the two meet (canvas.js _clipOutLaterLayers)
            if (!cross && i > at && meets(whole, box)) {
                keep({ x1: Math.max(whole.x1, box.x1), y1: Math.max(whole.y1, box.y1),
                       x2: Math.min(whole.x2, box.x2), y2: Math.min(whole.y2, box.y2) }, false);
            }
            for (const [list, tags] of [[w.cells, w.tags], [w.over, false]]) {
                for (const c of list) {
                    const r = carry(c);
                    if (i > at || !room.own.some(o => meets(o, r))) { keep(r, tags); continue; }
                    // (under this screen: only what of it stands out beside)
                    if (r.x1 < box.x1) keep({ ...r, x2: box.x1 }, tags);
                    if (r.x2 > box.x2) keep({ ...r, x1: box.x2 }, tags);
                }
            }
        });
        return room;
    },

    // What stands on a canvas, in draw order and in the canvas's own frame:
    // [{ layer, box, cells (a screen's cabinets, joined into as few rects as
    // they make; none for a text or an image), over (its multi bands on the
    // Power tab), tags (whether it has cable tags on this tab) }]. Worked
    // out once a plan (canvas.js render's _planEpoch), for every tag.
    _tagWallsOn(canvasId) {
        const key = `${this._planEpoch || 0}|${this.viewMode}`;
        if (!this._tagWalls || this._tagWalls.key !== key) this._tagWalls = { key, on: new Map() };
        const had = this._tagWalls.on.get(canvasId);
        if (had) return had;
        const layers = (window.app && window.app.project && window.app.project.layers) || [];
        const rect = (b) => ({ x1: b.x, y1: b.y, x2: b.x + b.width, y2: b.y + b.height });
        const power = this.viewMode === 'power';
        const out = [];
        for (const layer of layers) {
            if (!layer || layer.visible === false || this._effectiveLayerCanvasId(layer) !== canvasId) continue;
            const box = rect(this.getLayerFootprintInActiveView(layer));
            if ((layer.type || 'screen') !== 'screen') { out.push({ layer, box, cells: [], over: [], step: 0, tags: false }); continue; }
            const fr = this._layerDrawFrame(layer);
            const shown = (layer.panels || []).filter(p => p && !p.hidden);
            if (!shown.length) continue;
            const over = [];
            if (power && layer.showSocaBrackets === true) {
                // the bands' height as renderSocaBrackets stacks them
                const size = Math.max(11, (layer.powerLabelSize || 14) * 0.9);
                const h = 12 + Math.max(8, size * 0.62) * 1.9 + (size + 6) / 2 + size + (this.socaBandLift(layer) || 0);
                const b = this.getLayerBounds(layer);
                over.push(rect(this._drawnPanelRect(fr, { x: b.x, y: b.y - h, width: b.width, height: h })));
            }
            out.push({ layer, box, over, step: this._tagStep(layer), tags: power || layer.showDataCableTags === true,
                       cells: shown.length === layer.panels.length ? [box]
                           : this._tagJoined(shown.map(p => rect(this._drawnPanelRect(fr, p)))) });
        }
        this._tagWalls.on.set(canvasId, out);
        return out;
    },

    // The shorter side of a screen's cabinet, in pixels.
    _tagStep(layer) {
        return Math.min(Number(layer.cabinet_width) || 0, Number(layer.cabinet_height) || 0);
    },

    // Cabinets' rects joined along their rows, then down where the rows
    // under them reach as far.
    _tagJoined(rects) {
        const near = (a, b) => Math.abs(a - b) < 0.01;
        const rows = [];
        for (const r of rects.slice().sort((a, b) => a.y1 - b.y1 || a.y2 - b.y2 || a.x1 - b.x1)) {
            const last = rows[rows.length - 1];
            if (last && near(last.y1, r.y1) && near(last.y2, r.y2) && r.x1 <= last.x2 + 0.01) last.x2 = Math.max(last.x2, r.x2);
            else rows.push({ ...r });
        }
        const out = [];
        for (const r of rows) {
            const up = out.find(o => near(o.y2, r.y1) && near(o.x1, r.x1) && near(o.x2, r.x2));
            if (up) up.y2 = r.y2; else out.push(r);
        }
        return out;
    },

    // How far a pill `w` wide (its rim in) over or under the disc at `x` may
    // reach, { left, right }, where it stands from `y1` to `y2` on the page:
    // to the nearest thing on each side, or half way there where that is a
    // screen with tags of its own (_tagShare). Too narrow for the pill that way: right
    // up to what is there. Too narrow still, or no `room` known
    // (_tagRoomOf): the screen's own edges.
    _tagSpan(bounds, x, y1, y2, w) {
        const room = bounds.room;
        const edges = { left: bounds.left, right: bounds.right };
        if (!room || !(x > room.x1 && x < room.x2)) return edges;
        let near1 = room.x1, near2 = room.x2, left = room.x1, right = room.x2;
        for (const o of room.walls) {
            const a = Math.max(y1, o.y1), b = Math.min(y2, o.y2);
            if (b - a <= 0.01 || (o.x1 < x && o.x2 > x)) continue;
            const after = o.x1 >= x, at = after ? o.x1 : o.x2;
            if (after) near2 = Math.min(near2, at); else near1 = Math.max(near1, at);
            // (the wall beside the disc is what is shared the room with)
            const to = o.tags ? this._tagShare(bounds, o, at, after, a, b) : at;
            if (after) right = Math.min(right, to); else left = Math.max(left, to);
        }
        if (left < x && right > x && right - left >= w - 1e-6) return { left, right };
        if (near2 - near1 >= w - 1e-6) return { left: near1, right: near2 };
        return edges;
    },

    // Where the room between this screen and the edge `at` of another one,
    // `o` (to the right of it: `after`), is shared, for a pill from `a` to
    // `b`: half way between the two screens where they stand apart by half
    // a cabinet or more; else, between two stepped edges, half way between
    // their cabinets row by row, the nearest of those. Worked out alike
    // from both sides, so the two never both reach a spot.
    _tagShare(bounds, o, at, after, a, b) {
        const mine = after ? bounds.right : bounds.left, theirs = after ? o.b1 : o.b2;
        const hairOff = (to) => {
            // a hair between the two tags, where there is room to give
            const hair = Math.min(1, Math.abs(at - to));
            return after ? to - hair : to + hair;
        };
        const apart = after ? theirs - mine : mine - theirs;
        if (apart > 0 && apart >= Math.min(bounds.room.step, o.step) / 2) return hairOff((mine + theirs) / 2);
        const own = bounds.room.own.filter(r => r.y1 < b - 0.01 && r.y2 > a + 0.01 && (after ? r.x2 <= at + 0.01 : r.x1 >= at - 0.01));
        const ys = [a, b, ...own.flatMap(r => [r.y1, r.y2]).filter(y => y > a && y < b)].sort((p, q) => p - q);
        let to = null;
        for (let i = 0; i + 1 < ys.length; i++) {
            if (ys[i + 1] - ys[i] <= 0.01) continue;
            const y = (ys[i] + ys[i + 1]) / 2;
            const here = own.filter(r => r.y1 < y && r.y2 > y).map(r => (after ? r.x2 : r.x1));
            const last = !here.length ? mine : after ? Math.max(...here) : Math.min(...here);
            const half = (last + at) / 2;
            to = to === null ? half : after ? Math.min(to, half) : Math.max(to, half);
        }
        return to === null ? at : hairOff(to);
    },

    // Whether a pill `rc` stands where one may: between the screen's top and
    // bottom and, over or under its disc `own`, in the room _tagSpan gives
    // it; else inside the screen's sides, and beside its disc on no other
    // screen's cabinets. `rim` past its rect counts; `by` is let go.
    _tagInside(bounds, rc, own, rim, by) {
        const x1 = rc.x - rim, x2 = rc.x + rc.w + rim, y1 = rc.y - rim, y2 = rc.y + rc.h + rim;
        if (y1 < bounds.top - by || y2 > bounds.bottom + by) return false;
        const hung = rc.side === 'above' || rc.side === 'below';
        const span = hung && own ? this._tagSpan(bounds, own.x, y1, y2, x2 - x1) : bounds;
        if (x1 < span.left - by || x2 > span.right + by) return false;
        if (hung || !rc.side || !bounds.room) return true;
        return !bounds.room.walls.some(o => Math.min(x2, o.x2) - Math.max(x1, o.x1) > by + 0.5
            && Math.min(y2, o.y2) - Math.max(y1, o.y1) > by + 0.5);
    },

    // How a tag goes on two lines where one would stand off its port's
    // center (cableTagLayout's `wrap`): a data tag at its words ("SNAKE E"
    // over "+10'"), a circuit's pill at its joint. Undefined where it has no
    // second line to go on, or is on more than one already.
    _tagTwoLines(text, labelSize) {
        const str = String(text);
        if (this.cableTagLayout(str, labelSize).lines.length > 1) return undefined;
        const wrap = this._isCircuitTagText(str) ? true : 'two';
        return this.cableTagLayout(str, labelSize, wrap).lines.length > 1 ? wrap : undefined;
    },

    // Where a cable tag goes so it covers no OTHER label of its screen -
    // "the cables added to the power or data sometimes go under labels and
    // overlap" (2026-09-09): a tag beside one label landed on the next
    // label when two runs began a panel apart. The label circle is at
    // (cx, cy) with `radius`; `bounds` is the screen ({ left, top, right,
    // bottom }); `discs` every label circle of the same pass ({ x, y, r }),
    // the tag's own among them (it is skipped by identity, and a pill
    // never touches the circle it hangs off anyway - the gap is between
    // them). Tried in order: the side the tag always took (right, or left
    // when right would leave the screen and left would not), the other
    // side, below the label, above it - a below / above pill slides along
    // the screen's edge rather than hang over it (cableTagRect); the first
    // pill inside the screen that meets no other disc AND NO PILL ALREADY
    // PLACED wins. `taken` is those pills, in the order they were placed:
    // without it a tag hung right off one label and a tag hung left off
    // the next printed clean through each other, each of them clear of
    // every DISC and neither of them aware of the other (show A, SL ·
    // POWER, 2026-09-09: "5' True1" and "10' True1" overprinted by 185 x
    // 51 pixels of the map).
    // When no side is clear the spacing gives way before the layout does:
    // the candidate that covers the LEAST of anything else wins, rather
    // than a flat fall back to below that could have been the worst of
    // the four. Returns the anchor and opts for drawCableTag, with the
    // pill.
    //
    // BOTH MAPS LEAD WITH THE RUN'S SIDE (owner's ruling, 2026-09-25,
    // chosen from rendered options on his show; the power map first, the
    // data map's port tags the same day - "we need to make the cable tag
    // in the top correct not on the side like it is"). A head's tags go by
    // the way its run LEAVES the disc (_tagRunSide): a run that goes DOWN,
    // RIGHT or LEFT hangs them ABOVE the disc, a run that goes UP hangs
    // them UNDER it, and a one-cabinet run hangs them above.
    // `place.prefer` names that side; it is tried FIRST, then the OTHER
    // side of the disc (above <-> under: a top-row head with no room over
    // it hangs its tags under the disc, not beside it - the owner, same
    // day), then beside it (right-or-left, the other), with the same
    // clear-first / least-bad scoring. Called with no `place` the order is
    // the old one (beside first) - no map calls it that way any more.
    // Both maps call it through placeTagHeads, which picks the side for
    // the whole screen first (2026-10-30) and hands it in as `prefer`.
    // `place.stack` ({ w, h, gap }, _stackReserve)
    // is a pill that will stack with this one (a head's 2fer / 3fer): the
    // column is judged whole, and the splitter pill is always the one next
    // to the disc (the owner's ruling, 2026-11-03: "2fer" lines up with
    // every other splitter pill on the screen, the cable pill on the far
    // side). Hung ABOVE the disc the tag stands that pill higher, so the
    // stack reads tag, pill, disc top to bottom; hung UNDER it the tag
    // stands that pill lower, so it reads disc, pill, tag (it read disc,
    // tag, pill until then, and an under-the-disc 2fer with a cable sat a
    // pill lower than the 2fers without one). An above / under pill is centered
    // on the disc's x. With `place` given, a candidate that the screen's
    // edge has slid back onto its OWN disc counts as covering it - a head
    // on the wall's top row whose tag cannot stand over it moves on rather
    // than print across its own label.
    // The result carries `clear`: true when the pill landed where it
    // covers nothing (the first clear candidate), false when every side
    // was blocked and the least bad one was taken. placeTagHeads counts
    // a head as fitting its screen's side by it.
    // `place.only` names one side: the pill there, clear or not; and
    // `place.wrap` says its lines (cableTagLayout, _tagSpots).
    placeCableTag(text, cx, cy, radius, labelSize, bounds, discs, own, taken, place) {
        return this._placeCableTag(text, cx, cy, radius, labelSize, bounds, discs, own, taken, place);
    },

    // placeCableTag's body. placeTagHeads tries a whole screen's tags on
    // each side through this one, as a dry run, and then places the side
    // it picked through placeCableTag: only the placements that are drawn
    // go through the public name.
    _placeCableTag(text, cx, cy, radius, labelSize, bounds, discs, own, taken, place) {
        const wrap = place ? place.wrap : undefined;
        const w = this.cableTagWidth(text, labelSize, wrap);
        const rightFits = cx + radius + w <= bounds.right;
        const leftFits = cx - radius - w >= bounds.left;
        const first = (!rightFits && leftFits) ? 'left' : 'right';
        let order = [first, first === 'right' ? 'left' : 'right', 'below', 'above'];
        const prefer = place && place.prefer;
        if (prefer && order.includes(prefer)) {
            // the run-side fallback is the OTHER side of the disc, then
            // beside it (owner, 2026-09-25: a top-row head with no room
            // above hangs its tags under the disc, not beside it)
            const other = prefer === 'above' ? 'below' : prefer === 'below' ? 'above' : null;
            const head = other ? [prefer, other] : [prefer];
            order = [...head, ...order.filter(o => !head.includes(o))];
        }
        if (place && place.only) order = [place.only];
        const stack = (place && place.stack) || null;
        const lift = stack ? stack.h + stack.gap : 0;
        // Beside the disc on the side its run leaves by, the pill sat on
        // the run's own line ("150'" across port 2's arrow, a "2fer ·
        // OVER" across its row's run, QA 1.6.0): it stays beside its disc
        // and stands just above the line, in the disc's own row - with the
        // splitter pill that stacks under it, the whole column does.
        // Only where the line really runs through the pill: a disc set
        // off its first cabinet (a share's disc between its legs) has its
        // run's line clear of the pill already, and it stays put.
        const run = place && place.run;
        const lineY = place && place.line ? place.line.y : null;
        const offLine = (side) => {
            if (run !== side || lineY == null) return cy;
            const h = this.cableTagLayout(text, labelSize, wrap).height;
            // clear of the arrowheads on the line too, not just the line
            const clear = Math.max(1.5, labelSize * 0.3);
            const top = cy - h / 2, bottom = cy + h / 2 + lift;
            if (lineY < top - clear || lineY > bottom + clear) return cy;
            return Math.min(cy, lineY - clear - lift - h / 2);
        };
        const anchor = (side) => side === 'right' ? { x: cx + radius, y: offLine('right') }
            : side === 'left' ? { x: cx - radius, y: offLine('left') }
            : side === 'below' ? { x: cx, y: cy + radius + lift }
            : { x: cx, y: cy - radius - lift };
        const candidate = (side, lines = wrap) => {
            const a = anchor(side);
            const opts = { side, flip: side === 'left', top: bounds.top, bottom: bounds.bottom };
            if (lines !== undefined) opts.wrap = lines;
            // centered on the disc, then how far it had to slide off it
            const free = this.cableTagRect(text, a.x, a.y, labelSize, opts);
            const span = side === 'above' || side === 'below'
                ? this._tagSpan(bounds, cx, free.y - free.rim, free.y + free.h + free.rim, free.w + 2 * free.rim) : bounds;
            opts.left = span.left;
            opts.right = span.right;
            const rect = this.cableTagRect(text, a.x, a.y, labelSize, opts);
            const off = Math.abs(rect.x - free.x);
            // the column the cost is read over: the pill, and the one
            // stacked centered with it when there is one - over it when the
            // pill hangs under the disc (the splitter next to the disc),
            // under it everywhere else
            let cover = rect;
            if (stack && side === 'below') {
                const sx = rect.x + rect.w / 2 - stack.w / 2;
                const sy = rect.y - stack.gap - stack.h;
                const x0 = Math.min(rect.x, sx), x1 = Math.max(rect.x + rect.w, sx + stack.w);
                cover = { x: x0, y: sy, w: x1 - x0, h: rect.y + rect.h - sy, gap: rect.gap, rim: rect.rim,
                          more: rect.more + (stack.more || 0),
                          parts: [rect, { x: sx, y: sy, w: stack.w, h: stack.h, side }] };
            } else if (stack) {
                const sx = rect.x + rect.w / 2 - stack.w / 2;
                const sy = rect.y + rect.h + stack.gap;
                const x0 = Math.min(rect.x, sx), x1 = Math.max(rect.x + rect.w, sx + stack.w);
                cover = { x: x0, y: rect.y, w: x1 - x0, h: sy + stack.h - rect.y, gap: rect.gap, rim: rect.rim,
                          more: rect.more + (stack.more || 0),
                          parts: [rect, { x: sx, y: sy, w: stack.w, h: stack.h, side }] };
            }
            return { x: a.x, y: a.y, opts, rect, cover, off };
        };
        const eps = 1e-6;
        const cover = this._tagCover(bounds, discs, own, taken, !!place);
        // The head's OWN run lines (`place.segs`, page frame - every leg of
        // a share): a pill hung beside its disc along one is a pill on
        // ink, like one on a disc. The other sides are tried before one is
        // taken; it costs the length of line it covers. Other runs' lines,
        // and lines that only cross a pill, are left to the sides the
        // rulings give (_tagRunSide).
        const segs = (place && place.segs) || [];
        const lineCost = (r) => {
            if (!segs.length) return 0;
            const pad = Math.max(1, labelSize * 0.08);
            const x0 = r.x - pad, x1 = r.x + r.w + pad, y0 = r.y - pad, y1 = r.y + r.h + pad;
            let k = 0;
            for (const [ax, ay, bx, by] of segs) {
                // the part of the segment inside the rect (Liang-Barsky)
                const dx = bx - ax, dy = by - ay;
                // Only a line the pill lies ALONG: a pill hides a run it
                // runs with, arrows and all. A run crossing a pill's middle
                // is the owner's own placement - a top-row head's tags
                // hang under its disc, across the run going down
                // (2026-09-25) - and is left to the rulings.
                if (Math.abs(dy) > Math.abs(dx) * 0.2) continue;
                let t0 = 0, t1 = 1;
                const clip = (p, q) => {
                    if (Math.abs(p) < 1e-9) return q >= 0;
                    const t = q / p;
                    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
                    else { if (t < t0) return false; if (t < t1) t1 = t; }
                    return true;
                };
                if (clip(-dx, ax - x0) && clip(dx, x1 - ax) && clip(-dy, ay - y0) && clip(dy, y1 - ay)
                        && t1 > t0) {
                    k += (t1 - t0) * Math.hypot(dx, dy) * pad;
                }
            }
            return k;
        };
        // Beside the disc only: over or under it the rulings decide, and
        // they hang a share's column over its disc even where its other
        // leg runs there (2026-09-25; test_power_tag_placement).
        const cost = (r, side) => cover(r)
            + (side === 'left' || side === 'right' ? lineCost(r) : 0);
        const strip = (c, clear) => ({ x: c.x, y: c.y, opts: c.opts, rect: c.rect, clear });
        // Off its disc's center for want of room, and nearer to it on two
        // lines (owner, 2026-12-15: "we can wrap text"): on two, unless
        // that would cover something one line does not.
        const nearest = (side) => {
            const c = candidate(side);
            if (wrap !== undefined || !(c.off > eps)) return c;
            const lines = this._tagTwoLines(text, labelSize);
            const two = lines === undefined ? null : candidate(side, lines);
            if (!two || two.off > c.off - labelSize * 0.25) return c;
            return cost(two.cover, side) <= Math.max(eps, cost(c.cover, side)) ? two : c;
        };
        let best = null, bestCost = Infinity;
        for (const side of order) {
            const c = nearest(side);
            const k = cost(c.cover, side);
            if (k <= eps) return strip(c, true);
            if (k < bestCost) { bestCost = k; best = c; }
        }
        return strip(best || candidate('below'), false);
    },

    // ONE SIDE PER SCREEN (owner, 2026-10-30). The run's side above is a
    // head's own preference; placed head by head, the heads of one wall
    // landed on different sides of their discs - on a wall run down from
    // its top row, the heads whose tag and 3fer stack was too tall for the
    // room over the disc went under it while the heads with one pill (a
    // 3fer with no length typed, a lone "25' True1") stayed over it: "all
    // the cable lengths should realistically be on the same side so that
    // they match - only in extenuating circumstances should they be
    // different". So the side is picked ONCE for the screen's heads and
    // every head hangs there; only a head that cannot fit there deviates,
    // falling back the way placeCableTag always has (the other side of
    // its disc, then beside it, least bad when nothing is clear).
    //
    // `heads`, in drawing order: { text (the cable pill, or null), nfer
    // (the splitter pill stacked with it, or null), own (the disc), prefer
    // ('above' / 'below', _tagRunSide) }. Heads that prefer the same side
    // (their runs leave the same way) decide together: each such class
    // hangs on its preferred side or on the other, and the plan whose
    // heads fit most - a head fits when its first pill lands clear on its
    // class's side (a splitter pill with no cable pill is placed in the
    // cable pill's slot, judged alike) - is the one drawn; a tie keeps
    // the ruled side. A wall whose runs all leave one way is one class,
    // so all its heads go one way. Each plan is tried as a dry run through
    // _placeCableTag, the pills placed in order against the discs, the
    // screen's edges, the pills already down (`taken`) and the plan's
    // earlier pills; the winner is then placed for real through
    // placeCableTag, which lands every pill exactly where the dry run did.
    // `memoKey` (_tagSideKey) names a grouped wall: its heads are drawn in
    // more than one pass (each member's own, the cross-member overlay),
    // and a pass after the first leans to the side the first one took
    // where its own heads fit there as well as anywhere else.
    //
    // ONE LOOK PER SCREEN (owner, 2026-12-16: a cable's length over its
    // connector, on two lines, wherever it can be). Two lines are taller:
    // between the discs of a top row and the screen's edge they may not fit
    // where one line does. Where that is so for half the cables or more,
    // and on one line every head fits its ruled side, the whole screen's
    // cables go on one line there rather than all leave that side. Where it
    // is only a few, the two lines stay and the side is picked as above.
    // `one` asks for one line outright (_solveTags).
    // Returns [{ tag, pill }] per head - each a placement for
    // drawCableTag, or null - and pushes every pill onto `taken`; `side` on
    // the returned list is the plan drawn, { ruled side: side hung on },
    // and `one` says the cables are on one line.
    placeTagHeads(heads, labelSize, bounds, discs, taken, memoKey, one = false) {
        if (!heads || !heads.length) return [];
        const other = (s) => (s === 'below' ? 'above' : 'below');
        const classes = [...new Set(heads.map(h => h.prefer))];
        const memo = (memoKey && this._tagSideMemo) ? this._tagSideMemo.get(memoKey) : null;
        const plans = [];
        for (let m = 0; m < (1 << classes.length); m++) {
            const side = {};
            let flips = 0;
            classes.forEach((c, i) => {
                const flip = !!((m >> i) & 1);
                side[c] = flip ? other(c) : c;
                if (flip) flips++;
            });
            const agree = memo ? classes.filter(c => memo[c] === side[c]).length : 0;
            plans.push({ side, flips, agree });
        }
        // the memo's plan first, then the ruled side before a flipped one
        plans.sort((a, b) => (b.agree - a.agree) || (a.flips - b.flips));
        const layOut = (plan, place, placed) => {
            let fits = 0;
            const out = heads.map(h => {
                const side = plan.side[h.prefer];
                let tag = null, pill = null, clear = false;
                if (h.text) {
                    // the column is judged whole: a pill that will stack
                    // under this one is reserved with it (_stackReserve)
                    const stack = h.nfer ? this._stackReserve(h.nfer, labelSize) : null;
                    tag = place.call(this, h.text, h.own.x, h.own.y, h.own.r, labelSize,
                                     bounds, discs, h.own, placed, { prefer: side, stack, run: h.run, line: h.line, segs: h.segs,
                                                                     ...(plan.one ? { wrap: false } : {}) });
                    placed.push(tag.rect);
                    clear = !!tag.clear && tag.opts.side === side;
                }
                if (h.nfer) {
                    pill = tag
                        ? this.placeStackedTag(h.nfer, tag.rect, labelSize, bounds, discs, h.own, placed)
                        : place.call(this, h.nfer, h.own.x, h.own.y, h.own.r, labelSize,
                                     bounds, discs, h.own, placed, { prefer: side, run: h.run, line: h.line, segs: h.segs });
                    placed.push(pill.rect);
                    if (!tag) clear = !!pill.clear && pill.opts.side === side;
                }
                if (clear) fits++;
                return { tag, pill };
            });
            return { out, fits };
        };
        const fitsOn = (plan) => layOut(plan, this._placeCableTag, taken.slice()).fits;
        const cables = heads.filter(h => this._cableTagParts(h.text || '')).length;
        let best = null, bestFits = -1;
        for (const plan of plans.map(p => ({ ...p, one }))) {
            const fits = fitsOn(plan);
            if (fits > bestFits) { best = plan; bestFits = fits; }
            if (fits === heads.length) break;
            // the ruled side first: on one line, where two are too tall
            if (plan.flips || one || !cables) continue;
            if ((heads.length - fits) * 2 >= cables || (memo && memo.one)) {
                const low = { ...plan, one: true };
                if (fitsOn(low) === heads.length) { best = low; break; }
            }
        }
        if (memoKey && this._tagSideMemo) {
            const kept = Object.assign({ one: best.one }, best.side, memo || {});
            this._tagSideMemo.set(memoKey, kept);
        }
        const out = layOut(best, this.placeCableTag, taken).out;
        this._lonePillsBesideTheOthers(heads, out, labelSize, bounds, discs, taken);
        out.side = best.side;
        out.one = best.one;
        return out;
    },

    // NO PILL OVER A PILL OR A DISC (owner, 2026-12-15: "cable tags are on
    // top of each other ... remember we can wrap text"). placeTagHeads
    // places the heads one after the other, each clear of the ones before
    // it, and takes the least bad spot where none is clear: on a wall of
    // 2fers run down column pairs, the last circuit a single column, the
    // lone "25' TRUE1" is wider than its column and lay over the end of the
    // "2fer" next door. So what it placed is looked over once the whole
    // pass is down, and where a pill covers another pill, a label disc or
    // a jump's tag, hangs past the screen, or pushed a 2fer pill off its
    // disc to the far side of its cable tag, the heads that could get in
    // each other's way are laid out again together. In this order of
    // preference:
    //   1. a pill stays exactly where it is;
    //   2. a splitter pill goes on two lines at its joint ("2fer" over
    //      "OVER");
    //   3. a head hangs on the other side of its disc;
    //   4. or beside it;
    //   5. or its cable tag stands a row further off its disc, on its own
    //      side (columns narrower than a tag);
    //   6. or its cable tag goes on one line: a screen's tags look the same
    //      wherever they can (owner, 2026-12-16), so this is the last thing
    //      tried, for a place two lines are too tall for.
    // Of two heads the later one gives way.
    // A pass where nothing is covered comes back untouched.
    //
    // `job`: { layer, heads, placed (placeTagHeads'), labelSize, bounds,
    // discs, fixed (pills that cannot move: the jump tags), badges (the
    // data map's port loads, [{ badge, own, rect }]) }, all in the pass's
    // upright frame (_tagFrame); on the power map also { runs (the run lines
    // it drew, in the screen's own frame), lineW, F (that frame) }, for the
    // box tags (_boxPowerInk). `placed` and `badges` are updated in place.
    _clearTags(job) {
        if (this._tagJobs) {            // a dry pass (_planGroupTags)
            this._tagJobs.push(job);
            return;
        }
        // a group with runs across its members is laid out whole
        const plan = this._groupTagPlan
            && this._groupTagPlan.get(`${job.layer.id}|${this._crossMemberPass ? 1 : 0}`);
        const old = !!(this._groupTagKept && this._groupTagKept.old);
        const known = !!plan && (old ? plan.key === this._tagJobKey(job)
            : plan.placed.length === job.placed.length && plan.badges.length === job.badges.length);
        // the plan is from before an edit: planned afresh for the next frame
        if (old && !known && (plan || this._crossMemberPass) && !this._groupTagAgain) {
            this._groupTagAgain = requestAnimationFrame(() => {
                this._groupTagAgain = this._groupTagKept = null;
                if (!this.exportMode) this.render();
            });
        }
        const done = known ? plan : this._solveTags([job])[0];
        if (!done) return;
        done.placed.forEach((p, i) => { job.placed[i] = p; });
        done.badges.forEach((b, i) => { job.badges[i].rect = b; });
    },

    // Every place one head's pills may take: its side first, then the other
    // side of the disc, then beside it, then its cable tag a row further
    // out (the splitter pill never leaves the disc), each with its tags'
    // own lines and the other way. `cost` orders them (_clearTags); `home`
    // is the side its screen's heads hang on. A place that stands against
    // its own disc or along its own run (`clear` false) comes after every
    // clear one.
    _tagSpots(head, home, job) {
        const { labelSize, bounds, discs } = job;
        const count = (t, wrap) => this.cableTagLayout(t, labelSize, wrap).lines.length;
        const ways = (t, wrap) => (t && count(t) !== count(t, wrap) ? [undefined, wrap] : [undefined]);
        // (the cables' other look: one line, or two on a screen of one)
        const odd = (wrap) => (head.text && count(head.text) !== count(head.text, false) && (wrap === false) !== !!job.placed.one ? 20000 : 0);
        const other = home === 'above' ? 'below' : 'above';
        const w = this.cableTagWidth(head.text || head.nfer, labelSize);
        const left = head.own.x + head.own.r + w > bounds.right && head.own.x - head.own.r - w >= bounds.left;
        const spots = [];
        const add = (tag, pill, beside, cost) => spots.push({ tag, pill, beside,
            rects: [tag, pill].filter(Boolean).map(p => p.rect),
            cost: cost + ((tag || pill).clear ? 0 : 40000) + (this._pillOffDisc({ tag, pill }) ? 500 : 0) });
        // (a pill beside its disc keeps off its own run's line where it can,
        // and stands on it before it stands on another pill)
        const sides = [home, other, ...(left ? ['left', 'right'] : ['right', 'left'])];
        sides.push(sides[2], sides[3]);
        sides.forEach((only, i) => {
            for (const tagWrap of ways(head.text, false)) {
                for (const pillWrap of ways(head.nfer, true)) {
                    const at = { prefer: only, only, ...(i < 4 ? { run: head.run, line: head.line, segs: head.segs } : {}) };
                    const put = (text, wrap, stack) => this._placeCableTag(text, head.own.x, head.own.y, head.own.r,
                        labelSize, bounds, discs, head.own, [], { ...at, wrap, stack });
                    const cost = odd(tagWrap) + (pillWrap ? 1.5 : 0);
                    const under = head.nfer ? this._stackReserve(head.nfer, labelSize, pillWrap) : null;
                    const tag = head.text ? put(head.text, tagWrap, under) : null;
                    const pill = !head.nfer ? null : tag
                        ? this.placeStackedTag(head.nfer, tag.rect, labelSize, bounds, discs, head.own, [tag.rect], pillWrap)
                        : put(head.nfer, pillWrap, null);
                    add(tag, pill, i > 1, i * 1000 + cost);
                    if (!tag || i > 1) continue;
                    for (const row of ways(head.text, false)) {
                        const past = this._stackReserve(head.text, labelSize, row);
                        add(put(head.text, tagWrap, { w: 0, h: past.h + (under ? under.gap + under.h : 0), gap: past.gap,
                                                      more: past.more + (under ? under.more : 0) }),
                            head.nfer ? put(head.nfer, pillWrap, null) : null, false, 8000 + i * 1000 + (row === false ? 0 : 100) + cost);
                    }
                }
            }
        });
        return spots;
    },

    // A head's splitter pill on the far side of its cable tag: the place
    // next to its disc was taken (it stands there in every other head of
    // the screen; the owner, 2026-11-03).
    _pillOffDisc({ tag, pill }) {
        if (!tag || !pill) return false;
        return (tag.opts.side === 'below' && pill.rect.y > tag.rect.y)
            || (tag.opts.side === 'above' && pill.rect.y < tag.rect.y);
    },

    // Lays the pills of `jobs` (_clearTags; more than one is a group's
    // passes, each with its `page`: its frame carried onto the page) out
    // together. Returns one { placed, badges } per job, or null for a job
    // none of whose pills moved.
    _solveTags(jobs) {
        const HAIR = 0.5;                       // a touch is not a cover
        const overlap = (a, b, by) => {
            const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + 2 * by;
            const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + 2 * by;
            return w > 0 && h > 0 ? w * h : 0;
        };
        // what two pills cost together: the area one covers of the other
        // and, far less, standing closer than their rims allow (`room`)
        const covers = (a, b, room) => overlap(a, b, -HAIR / 2) * 1000 + (room ? overlap(a, b, room / 2) : 0);
        const onDisc = (r, d, room) => {
            const qx = Math.max(r.x, Math.min(d.x, r.x + r.w)), qy = Math.max(r.y, Math.min(d.y, r.y + r.h));
            const meets = (k) => k > 0 && (qx - d.x) ** 2 + (qy - d.y) ** 2 < k * k;
            const box = { x: d.x - d.r, y: d.y - d.r, w: 2 * d.r, h: 2 * d.r };
            return (meets(d.r - HAIR) ? Math.max(1, overlap(r, box, 0)) * 1000 : 0)
                + (room && meets(d.r + room) ? overlap(r, box, room) : 0);
        };
        const pages = jobs.map(job => job.page || (r => r));
        const discs = jobs.flatMap((job, j) => job.discs.map(d => {
            const b = pages[j]({ x: d.x - d.r, y: d.y - d.r, w: 2 * d.r, h: 2 * d.r });
            return { x: b.x + b.w / 2, y: b.y + b.h / 2, r: d.r };
        }));
        const fixed = jobs.flatMap((job, j) => job.fixed.map(pages[j]));
        const spot = (j, s, room, own) => {
            const { bounds } = jobs[j];
            const out = s.rects.some(r => !this._tagInside(bounds, r, own, 0, HAIR));
            const rects = s.rects.map(pages[j]);
            let bad = rects.length > 1 ? covers(rects[0], rects[1], 0) : 0;
            for (const r of rects) {
                for (const d of discs) bad += onDisc(r, d, room);
                for (const f of fixed) bad += covers(r, f, room);
            }
            return { ...s, rects, out, bad, cost: s.cost + (out ? 1e6 : 0) };
        };
        // every head's pills, and every badge, as they stand
        const items = [];
        jobs.forEach((job, j) => {
            const room = Math.max(1, Math.max(8, job.labelSize * 0.85) * 0.1) + 1;
            job.heads.forEach((head, i) => {
                const p = job.placed[i];
                const rects = [p.tag, p.pill].filter(Boolean).map(q => q.rect);
                items.push({ j, i, head, room, spots: [spot(j, { ...p, rects, cost: this._pillOffDisc(p) ? 500 : 0 }, 0, head.own)] });
            });
            job.badges.forEach((b, i) => {
                items.push({ j, i, badge: b, room: b.badge.gap, spots: [spot(j, { badge: b.rect, rects: [b.rect], cost: 0 }, 0)] });
            });
        });
        const both = (a, b, room) => {
            let bad = 0;
            for (const p of a.rects) for (const q of b.rects) bad += covers(p, q, room);
            return bad;
        };
        const wrong = new Set(items.filter(it => it.spots[0].bad > 0 || it.spots[0].cost > 0));
        for (let a = 0; a < items.length; a++) {
            for (let b = a + 1; b < items.length; b++) {
                if (both(items[a].spots[0], items[b].spots[0], 0) > 0) { wrong.add(items[a]); wrong.add(items[b]); }
            }
        }
        if (!wrong.size) return jobs.map(() => null);
        // the same picture as a moment ago is not worked out again
        const key = jobs.map((job, j) => this._tagJobKey(job) + JSON.stringify(pages[j]({ x: 0, y: 0, w: 1, h: 2 }))).join();
        const memo = this._tagMemo || (this._tagMemo = new Map());
        if (memo.has(key)) return memo.get(key);

        for (const it of items) {
            const job = jobs[it.j];
            const spots = it.head
                ? this._tagSpots(it.head, (job.placed.side || {})[it.head.prefer] || it.head.prefer, job)
                : Object.values(this._portLoadSpots(it.badge.badge, it.badge.own, job.bounds))
                    .map((at, i) => ({ badge: at(), cost: 10 + i, beside: i > 1 })).map(s => ({ ...s, rects: [s.badge] }));
            // (of two heads the later one wraps)
            const late = 1 + (items.length - it.i) * 1e-4;
            it.spots.push(...spots.map(s => spot(it.j, { ...s, cost: s.cost * late + 1e-3 }, it.room, it.head && it.head.own))
                .filter(s => !(s.beside && s.out)));
            const all = it.spots.flatMap(s => s.rects);
            const x = Math.min(...all.map(r => r.x)) - it.room, y = Math.min(...all.map(r => r.y)) - it.room;
            it.hull = { x, y, w: Math.max(...all.map(r => r.x + r.w)) + it.room - x,
                        h: Math.max(...all.map(r => r.y + r.h)) + it.room - y };
        }
        // who can get in whose way: those are laid out, the rest stay
        const near = new Map(items.map(it => [it, items.filter(o => o !== it && overlap(it.hull, o.hull, 0) > 0)]));
        const live = new Set(wrong);
        for (const it of live) near.get(it).forEach(o => live.add(o));
        // One after the other along the row, keeping the best way to reach
        // every arrangement of the pills somebody still to come can touch:
        // exact while those are few, the KEEP best of them where not.
        const KEEP = 120;
        const mid = (it, k) => it.hull[k] + it.hull[k === 'x' ? 'w' : 'h'] / 2;
        const spread = (k) => {
            const at = [...live].map(it => mid(it, k));
            return Math.max(...at) - Math.min(...at);
        };
        const [u, v] = spread('x') >= spread('y') ? ['x', 'y'] : ['y', 'x'];
        const row = [...live].sort((a, b) => mid(a, u) - mid(b, u) || mid(a, v) - mid(b, v));
        const order = new Map(row.map((it, i) => [it, i]));
        const last = row.map((it, i) => Math.max(i, ...near.get(it).map(o => order.get(o))));
        const pairs = new Map();
        const pair = (a, s, b, t) => {
            const k = ((a * 4096 + b) * 64 + s) * 64 + t;
            let bad = pairs.get(k);
            if (bad === undefined) {
                // (two that both stay are judged as they were drawn)
                const room = s || t ? Math.max(row[a].room, row[b].room) : 0;
                pairs.set(k, bad = both(row[a].spots[s], row[b].spots[t], room));
            }
            return bad;
        };
        const ahead = (a, b) => (a.bad < b.bad - 1e-6 ? -1 : a.bad > b.bad + 1e-6 ? 1 : a.cost - b.cost);
        let states = [{ bad: 0, cost: 0, open: [], picks: null }];
        row.forEach((it, t) => {
            const next = new Map();
            const mine = new Set(near.get(it).map(o => order.get(o)));
            for (const st of states) {
                it.spots.forEach((s, n) => {
                    let bad = st.bad + s.bad;
                    for (const [o, k] of st.open) if (mine.has(o)) bad += pair(o, k, t, n);
                    const to = { bad, cost: st.cost + s.cost, open: [...st.open, [t, n]].filter(([o]) => last[o] > t),
                                 picks: { n, prev: st.picks } };
                    const id = to.open.join('|');
                    const had = next.get(id);
                    if (!had || ahead(to, had) < -1e-9) next.set(id, to);
                });
            }
            states = [...next.values()];
            if (states.length > KEEP) states = states.sort(ahead).slice(0, KEEP);
        });
        const best = states.reduce((a, b) => (ahead(b, a) < -1e-9 ? b : a));
        const out = jobs.map(job => ({ placed: job.placed.slice(), badges: job.badges.map(b => b.rect), moved: false }));
        for (let t = row.length - 1, p = best.picks; p; t--, p = p.prev) {
            if (!p.n) continue;
            const it = row[t], s = it.spots[p.n], to = out[it.j];
            to.moved = true;
            if (it.head) to.placed[it.i] = { tag: s.tag, pill: s.pill };
            else to.badges[it.i] = s.badge;
        }
        let done = out.map(o => (o.moved ? o : null));
        done.bad = best.bad;
        // Some cables on one line and some on two: all on one, where that
        // covers no more.
        const count = (job, h, wrap) => this.cableTagLayout(h.text, job.labelSize, wrap).lines.length;
        const lines = (list) => new Set(list.flatMap((o, j) => jobs[j].heads
            .map((h, i) => (h.text && count(jobs[j], h) !== count(jobs[j], h, false) ? o.placed[i].tag.rect.layout.lines.length : 0)))
            .filter(Boolean));
        if (!jobs.some(job => job.placed.one) && lines(out).has(1)) {
            const low = jobs.map(job => ({ ...job, placed: this.placeTagHeads(job.heads, job.labelSize, job.bounds, job.discs,
                job.fixed.slice(), null, true) }));
            const got = this._solveTags(low);
            const all = low.map((job, j) => got[j] || { placed: job.placed, badges: job.badges.map(b => b.rect) });
            if (lines(all).size === 1 && (got.bad || 0) <= best.bad + 1e-6) {
                done = all;
                done.bad = got.bad || 0;
            }
        }
        if (memo.size > 60) memo.clear();
        memo.set(key, done);
        return done;
    },

    // Everything a power pass's tag places are worked out from (its heads,
    // discs, the jump tags already down, its runs, the frame it draws in,
    // the side its group's earlier passes took and the group's own plan),
    // as a string: the key the plan memo keeps them under.
    _tagPlaceKey(layer, heads, labelSize, bounds, discs, taken, runs, lineW, sideKey) {
        const group = this._groupTagPlan
            && this._groupTagPlan.get(`${layer.id}|${this._crossMemberPass ? 1 : 0}`);
        return JSON.stringify([layer.id, this._crossMemberPass ? 1 : 0, labelSize, bounds, discs, taken,
            runs, lineW, this._mirror ? 1 : 0, this._layerRotating ? this._activeRotationRad || 0 : 0,
            this._keepTextUpright ? 1 : 0, sideKey, sideKey && this._tagSideMemo ? this._tagSideMemo.get(sideKey) || null : null,
            group ? group.key : null,
            heads.map(h => [h.text, h.nfer, h.own, h.prefer, h.run, h.line, h.segs])]);
    },

    // Everything a job's layout is worked out from, as a string.
    _tagJobKey(job) {
        return JSON.stringify([projectFontFamily(), job.labelSize, job.bounds, job.discs, job.fixed, job.placed.side, job.placed.one,
            job.heads.map((h, i) => [h.text, h.nfer, h.own, h.prefer, h.run, h.line, h.segs,
                [job.placed[i].tag, job.placed[i].pill].map(p => p && [p.rect.x, p.rect.y])]),
            job.badges.map(b => [b.own, b.rect]), job.runs]);
    },

    // A grouped wall's circuits are drawn in more than one pass: each
    // member's own, then the ones that run from one member to the next
    // (_renderCrossMemberPaths). Each pass knew only its own pills, so a
    // crossing circuit's tags could land on those of the circuit beside
    // it. Before the frame's writing is drawn, every group with such a run
    // is gone through once on a renderer of its own that paints nothing,
    // its passes' pills are laid out together, on the page, and each pass
    // then draws its share (_clearTags). The plan is kept from frame to
    // frame while the canvas is panned and zoomed: a pass that finds its
    // pills no longer as they were planned asks for a new one. A file, a
    // page and anything read off the map are always planned afresh. With a
    // breakout box at the end of a run on the map every screen is gone
    // through, grouped or not: its tag stands on the wall, clear of what is
    // planned here (_boxPowerOnPanels).
    _planGroupTags(layers) {
        const boxes = this.viewMode === 'power' && !this.boxPowerOff && window.app && window.app.project && window.app.project.boxPower;
        const every = !!boxes && Object.values(boxes).some(r => r && r.at && r.at.kind === 'end');
        const kept = this._groupTagKept;
        this._groupTagKept = null;
        const live = !this.exportMode && !this.labelProbe;
        if (live && kept && kept.view === this.viewMode && kept.every === every) {
            this._groupTagKept = { ...kept, old: true };
            this._groupTagPlan = kept.plan;
            return;
        }
        this._groupTagPlan = null;
        const groups = new Map();
        for (const l of layers || []) {
            if (!l || l.visible === false || (l.type || 'screen') !== 'screen' || (!l.group_id && !every)) continue;
            const key = l.group_id ? `${l.group_id}|${this._effectiveLayerCanvasId(l)}` : `|${l.id}`;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(l);
        }
        for (const members of groups.values()) {
            if (members.length < 2 && !every) continue;
            const jobs = this._groupTagJobs(members);
            if (!every && (!jobs.some(job => job.cross) || jobs.length < 2)) continue;
            this._solveTags(jobs).forEach((done, i) => {
                const job = jobs[i];
                if (!this._groupTagPlan) this._groupTagPlan = new Map();
                this._groupTagPlan.set(`${job.layer.id}|${job.cross ? 1 : 0}`,
                                       { key: this._tagJobKey(job), job, ...(done || { placed: job.placed, badges: job.badges.map(b => b.rect) }) });
            });
        }
        if (live && groups.size) this._groupTagKept = { view: this.viewMode, every, plan: this._groupTagPlan };
    },

    // The tag jobs (_clearTags) of one group's passes, each with its frame
    // carried onto the page: the passes themselves, run on a copy of this
    // renderer with a canvas of its own, so nothing is painted, noted or
    // remembered.
    _groupTagJobs(members) {
        const dry = Object.create(Object.getPrototypeOf(this));
        Object.keys(this).forEach(k => { if (typeof this[k] !== 'function') dry[k] = this[k]; });
        const c = document.createElement('canvas');
        c.width = 1;
        c.height = 1;
        const jobs = [];
        const canvases = (window.app && window.app.project && window.app.project.canvases) || [];
        const cid = this._effectiveLayerCanvasId(members[0]);
        const canvas = canvases.find(x => x && x.id === cid) || null;
        const mirror = !!(canvas && this._isCanvasMirrored(canvas));
        Object.assign(dry, { canvas: c, ctx: c.getContext('2d'), labelProbe: null, _labelProbeRadii: null, _rlFrame: null,
                             _tagSideMemo: new Map(), _crossMemberOwners: [], _crossMemberPass: false, _tagJobs: jobs, _marks: null,
                             _activeRenderCanvas: canvas, _mirror: mirror });
        // `frame`: a member's own (its turn, its Show Look offset); none in
        // the pass over the members, whose points carry both already
        const run = (layer, frame) => {
            const turned = !!(frame && frame.rot);
            Object.assign(dry, { _layerRotating: turned, _keepTextUpright: turned && this._layerLabelsUpright(layer),
                                 _activeRotationRad: turned ? frame.deg * Math.PI / 180 : 0 });
            const from = jobs.length;
            if (this.viewMode === 'power') dry.renderPowerArrows(layer);
            else dry.renderDataFlowArrows(layer);
            const F = dry._tagFrame();
            const at = (x, y) => {
                const p = F.fromU(x, y);
                const q = frame ? this._drawnPoint(frame, p.x, p.y) : p;
                return { x: (mirror ? -1 : 1) * (q.x + (frame ? frame.off.dx : 0)), y: q.y + (frame ? frame.off.dy : 0) };
            };
            jobs.slice(from).forEach(job => Object.assign(job, { cross: !frame, page: (r) => {
                const a = at(r.x, r.y), b = at(r.x + r.w, r.y + r.h);
                return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
            } }));
        };
        members.forEach(layer => run(layer, this._layerDrawFrame(layer)));
        const owners = dry._crossMemberOwners;
        Object.assign(dry, { _crossMemberPass: true, _crossMemberOwners: [] });
        owners.forEach(layer => { if (layer && layer.visible) run(layer, null); });
        return jobs;
    },

    // A 2fer / 3fer pill with no length tag over it sits where the
    // screen's other heads sit (the owner's ruling, 2026-11-03, on a
    // return wall whose tagged heads all hung left of their discs while
    // the one lone "2fer · OVER" stood over its disc, across its upper
    // leg's run line: "It needs to go to the left like the others").
    // Where the tagged heads mostly hang beside their discs, a lone pill
    // that landed elsewhere is tried on that side, and moves when it is
    // clear there - off its own run's line too (_placeCableTag). `out`
    // and `taken` are updated in place.
    _lonePillsBesideTheOthers(heads, out, labelSize, bounds, discs, taken) {
        const sides = out.filter(o => o && o.tag && o.tag.opts).map(o => o.tag.opts.side);
        if (!sides.length) return;
        const count = (s) => sides.filter(x => x === s).length;
        const side = ['left', 'right', 'above', 'below']
            .reduce((a, b) => (count(b) > count(a) ? b : a), 'left');
        if ((side !== 'left' && side !== 'right') || count(side) * 2 <= sides.length) return;
        heads.forEach((h, i) => {
            const o = out[i];
            if (h.text || !h.nfer || !o || !o.pill || o.pill.opts.side === side) return;
            const others = taken.filter(r => r !== o.pill.rect);
            const moved = this._placeCableTag(h.nfer, h.own.x, h.own.y, h.own.r, labelSize,
                bounds, discs, h.own, others,
                { prefer: side, run: h.run, line: h.line, segs: h.segs });
            if (!moved.clear || moved.opts.side !== side) return;
            const at = taken.indexOf(o.pill.rect);
            if (at >= 0) taken[at] = moved.rect;
            o.pill = moved;
        });
    },

    // The key a grouped wall's tag side is remembered under for the frame
    // (placeTagHeads): the map, the group and the canvas its members share
    // (a member on another canvas is another drawing, getPathScopeLayers).
    // Null for a screen on its own - its heads are all in one pass.
    _tagSideKey(kind, layer) {
        const app = window.app;
        if (!layer || !layer.group_id || !app || typeof app.getGroupOfLayer !== 'function'
                || !app.getGroupOfLayer(layer)) return null;
        const cid = typeof this._effectiveLayerCanvasId === 'function'
            ? this._effectiveLayerCanvasId(layer) : null;
        return `${kind}|${layer.group_id}|${cid == null ? '' : cid}`;
    },

    // The room a head's second pill (its 2fer / 3fer) takes under the
    // first: its width and height and the hair between the two - what
    // placeCableTag reserves and placeStackedTag then fills. The hair is
    // between the RIMS: each pill's rim is stroked half outside its rect,
    // and a gap of the hair alone left the two rims touching, a 2fer
    // reading as printed into its TRUE1 (QA 1.6.0).
    _stackReserve(text, labelSize, wrap) {
        const tag = this.cableTagLayout(text, labelSize, wrap);
        const rims = this._tagRim(tag);
        return { w: tag.width, h: tag.height, gap: Math.max(1, labelSize * 0.08) + rims, more: this._tagMore(tag) };
    },

    // What a pill at a candidate rect would cover, as a function of the
    // rect: the discs it meets (`discs`, its own `own` skipped unless
    // `withOwn`), the pills already down (`taken`), and any part of it
    // outside the screen (`bounds`). Zero is a clear placement. Shared by
    // placeCableTag and placeStackedTag so the two rows of a head's stack
    // are judged alike. `withOwn` (the run-side placement, both maps)
    // counts the own disc too - a pill never meets the disc it hangs off
    // unless the screen's edge slid it there - and holds the pill half its
    // height, as on one line (`rc.more`), off the other discs above and
    // under it. Off its OWN disc it
    // is held the lesser of that and the stand-off cableTagRect gave it
    // (`rc.gap`): a pill where cableTagRect hung it is clear, one the
    // screen's edge slid in toward its disc is not - a head on the top
    // row of a short wall (show A's DJ Booth, data, 2026-09-25) had its tag
    // pushed down to a third of its height off the disc, the rims reading
    // as one; it goes to the other side instead.
    _tagCover(bounds, discs, own, taken, withOwn) {
        const eps = 1e-6;
        // (with its rim, half of which is stroked outside the rect; a column
        // pill by pill)
        const inside = (rc) => (rc.parts || [rc]).every(p => this._tagInside(bounds, p, own, rc.rim || 0, eps));
        const meets = (rc, d) => {
            const qx = Math.max(rc.x, Math.min(d.x, rc.x + rc.w));
            const qy = Math.max(rc.y, Math.min(d.y, rc.y + rc.h));
            return (qx - d.x) * (qx - d.x) + (qy - d.y) * (qy - d.y) < d.r * d.r - eps;
        };
        const others = (discs || []).filter(d => d && d !== own);
        const placed = (taken || []).filter(Boolean);
        const overlaps = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
            * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
        return (rc) => {
            let c = 0;
            // On the run-side path a pill also keeps half its own height
            // off any OTHER disc above or under it - the stand-off a pill
            // keeps from the disc it hangs off (cableTagRect), so a tag
            // hung over its disc never jams against the disc of the circuit
            // a cabinet up the column.
            const tall = rc.h - (rc.more || 0);
            const m = withOwn ? tall / 2 : 0;
            const probe = m ? { x: rc.x, y: rc.y - m, w: rc.w, h: rc.h + 2 * m } : rc;
            for (const d of others) {
                if (!meets(probe, d)) continue;
                c += overlaps(probe, { x: d.x - d.r, y: d.y - d.r, w: d.r * 2, h: d.r * 2 });
            }
            if (withOwn && own) {
                const mo = Math.min(tall / 2, rc.gap || 0);
                const near = mo ? { x: rc.x, y: rc.y - mo, w: rc.w, h: rc.h + 2 * mo } : rc;
                if (meets(near, own)) {
                    c += overlaps(near, { x: own.x - own.r, y: own.y - own.r, w: own.r * 2, h: own.r * 2 });
                }
            }
            for (const t of placed) c += overlaps(rc, t);
            if (!inside(rc)) c += rc.w * rc.h;
            return c;
        };
    },

    // Where a second pill goes in a head's tag stack: directly UNDER the
    // pill already there (`base`, a rect placeCableTag returned), CENTERED
    // on the base's x - "3fer etc needs to be centered under the True1
    // extension" (owner, 2026-09-25; until then it sat flush with the
    // base's edge nearest the disc) - and a hair of a gap between them, so
    // the two read as one column: "SR 5-5 · 10' True1 · 3fer". A base hung
    // ABOVE its disc was lifted by placeCableTag to leave exactly this
    // slot, so there the pill sits between the tag and the disc. Above the
    // base instead when under it would leave the screen or cover a disc
    // (its own included) or a pill already down; when neither is clear the
    // one that covers less wins, the same give as placeCableTag. Same
    // return shape: the anchor and opts drawCableTag takes (a 'right' hang
    // whose gap is the quarter label cableTagRect adds, so the pill lands
    // exactly on `rect`).
    // A base hung UNDER its disc (base.side 'below') was pushed down by
    // placeCableTag to leave the slot between it and the disc: the pill
    // tries that slot (over the base) first, so the splitter pill sits
    // next to the disc there too. `wrap`: its lines (cableTagLayout).
    placeStackedTag(text, base, labelSize, bounds, discs, own, taken, wrap) {
        const tag = this.cableTagLayout(text, labelSize, wrap);
        const gap = this._stackReserve(text, labelSize, wrap).gap;
        const left = base.x + base.w / 2 - tag.width / 2;
        const candidate = (top) => {
            const rect = { x: left, y: top, w: tag.width, h: tag.height, rim: this._tagRim(tag) / 2,
                           more: this._tagMore(tag), side: base.side };
            return { x: rect.x - labelSize * 0.25, y: rect.y + rect.h / 2,
                     opts: wrap === undefined ? { side: 'right' } : { side: 'right', wrap }, rect };
        };
        const cost = this._tagCover(bounds, discs, own, taken, true);
        const below = candidate(base.y + base.h + gap);
        const above = candidate(base.y - gap - tag.height);
        const [first, second] = base.side === 'below' ? [above, below] : [below, above];
        const k1 = cost(first.rect);
        if (k1 <= 1e-6) return first;
        const k2 = cost(second.rect);
        return k2 < k1 ? second : first;
    },

    // The side the owner ruled for a head's cable tags (2026-09-25; power
    // and data maps alike), read off the run's first step AS DRAWN
    // ({ dx, dy } in the layer's frame, or null): the step is carried into
    // `F`, the upright frame of _tagFrame, so "down" is down on the sheet
    // whatever the screen's rotation or Back-view mirror. A run that
    // leaves its disc going UP hangs its tags under the disc ('below');
    // down, right, left - and a one-cabinet run, which has no step - hang
    // them above it. A diagonal step goes by its larger axis (a tie by the
    // vertical one).
    // The way the run leaves its disc on the page: 'right', 'left', 'up'
    // or 'down', null with no step. A pill hung beside the disc on the
    // side the run leaves by is lifted off the run's line (_placeCableTag).
    _tagRunDir(step, F) {
        if (!step) return null;
        const o = F.toU(0, 0), e = F.toU(step.dx, step.dy);
        const dx = e.x - o.x, dy = e.y - o.y;
        if (!dx && !dy) return null;
        if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'right' : 'left';
        return dy > 0 ? 'down' : 'up';
    },

    // Run lines a map pass drew ([x1, y1, x2, y2, run], layer frame) in
    // the page frame the pills are placed in.
    _tagRunSegs(segs, F) {
        return (segs || []).map(([ax, ay, bx, by]) => {
            const a = F.toU(ax, ay), b = F.toU(bx, by);
            return [a.x, a.y, b.x, b.y];
        });
    },

    // Where the run's line starts on the page - its first cabinet's center,
    // { x, y } - or null (no step, or a step that does not carry it).
    _tagRunLine(step, F) {
        if (!step || !Number.isFinite(step.ax) || !Number.isFinite(step.ay)) return null;
        return F.toU(step.ax, step.ay);
    },

    _tagRunSide(step, F) {
        if (!step) return 'above';
        const o = F.toU(0, 0), e = F.toU(step.dx, step.dy);
        const dx = e.x - o.x, dy = e.y - o.y;
        return (Math.abs(dy) >= Math.abs(dx) && dy < 0) ? 'below' : 'above';
    },

    // The frame a tag is placed in: the layer's own, turned by the
    // screen's active rotation (and mirrored on a Back view) so that its
    // axes are the PAGE's. `toU` carries a layer-frame point into it,
    // `fromU` brings one back; `active` says whether the two differ at
    // all. A pill placed in this frame is placed the way it will be read
    // - beside its disc on the page - and drawCableTag paints it upright
    // about `opts.pivot`, the layer-frame point its anchor came from.
    _tagFrame() {
        const rad = (this._keepTextUpright && this._activeRotationRad) || 0;
        const mirror = !!this._mirror;
        const cos = Math.cos(rad), sin = Math.sin(rad);
        return {
            active: !!(rad || mirror),
            toU: (x, y) => {
                const ux = x * cos - y * sin, uy = x * sin + y * cos;
                return { x: mirror ? -ux : ux, y: uy };
            },
            fromU: (ux, uy) => {
                const x = mirror ? -ux : ux, y = uy;
                return { x: x * cos + y * sin, y: -x * sin + y * cos };
            },
        };
    },

    // Draws the pill cableTagRect describes at (x, y) - see it for the
    // anchor and `opts.side` / `opts.flip` / `opts.top` / `opts.bottom`.
    // `opts.pivot`: (x, y) are then in the upright frame of _tagFrame and
    // the pivot is the layer-frame point they came from; the pill (rim,
    // fill, text and the registry's box) is painted about the pivot under
    // the same counter-rotation _fillText keeps a label upright with, so
    // the pill stands up WITH its text. Without it, or on an unrotated
    // screen, the pill draws where it always has.
    // `kind` is the registry kind the pill is noted under: 'tag' (a cable
    // tag) unless the caller says otherwise - the Nfer pill notes itself
    // as 'gang', the name the collision guards and the binder's ink price
    // have always known the 2fer / 3fer pill by.
    drawCableTag(text, x, y, labelSize, colors, opts, kind) {
        const c = this.printerMode ? PRINTER_TAG_COLORS : (colors || POWER_CABLE_TAG_COLORS);
        const rc = this.cableTagRect(text, x, y, labelSize, opts);
        const tag = rc.layout;
        const { size, padX, lineHeight } = tag;
        const under = this._markMatrix();
        this.ctx.save();
        this.ctx.font = `bold ${size}px ${projectFontFamily()}`;
        const pillW = rc.w;
        const pillH = rc.h;
        // The corner radius of a ONE-line pill: a taller box keeps a
        // modest rounding rather than turning into a capsule.
        const corner = (size + 4) / 2;
        const left = rc.x;
        // The anchor as given: the pivot is the layer-frame point it came
        // from, so the counter-rotation below is taken about IT - not about
        // the pill's center, which an above / under hang (or a pill slid
        // inside the screen's edge) puts somewhere else (2026-09-25: a
        // 3fer stacked under a tag hung over its disc printed across the
        // tag on a 90-degree screen).
        const anchorY = y;
        y = rc.y + pillH / 2;
        // THE PILL STANDS UP WITH ITS TEXT (2026-09-15). On a rotated
        // screen the text is kept upright by _fillText, counter-rotated
        // about its anchor - and the pill was not, so a 90-degree screen
        // drew a vertical capsule with "10' Edison" lying across it. With
        // a pivot the whole pill is painted under that same counter-
        // rotation about the pivot, text included (raw fillText: the
        // frame is already upright, so _fillText's own turn would be one
        // too many), and the registry notes the box under it - which is
        // where the ink lands. Without a pivot, or unrotated: no
        // transform, the same rect, the same _fillWrappedLabel as ever.
        const pivot = opts && opts.pivot;
        const upright = this._keepTextUpright && this._activeRotationRad;
        const turned = !!(pivot && (this._mirror || upright));
        if (turned) {
            this.ctx.translate(pivot.x, pivot.y);
            if (upright) this.ctx.rotate(-this._activeRotationRad);
            if (this._mirror) this.ctx.scale(-1, 1);
            this.ctx.translate(-x, -anchorY);
        }
        // (its rim is half outside the box)
        const rimOut = this._tagRim(tag) / 2;
        this._nameMark(kind || 'tag', text, left - rimOut, y - pillH / 2 - rimOut, pillW + 2 * rimOut, pillH + 2 * rimOut, under,
            () => this.drawCableTag(text, x, anchorY, labelSize, colors, opts, kind), turned ? this._markMatrix() : under);
        // `pill`: how it is painted, in this frame's units against its own
        // height, so a binder wiring sheet can paint the very pill itself,
        // on top of the runs it draws over the map (app-binder-wiring.js
        // _bwTagsOnTop: "all the cable tags are covered", 2026-12-02)
        this._noteLabelBox(kind || 'tag', text, left, y - pillH / 2, pillW, pillH,
                           { rim: this._tagRim(tag) / 2,
                             pill: { h: pillH, lines: tag.lines.slice(), centered: tag.centered,
                                     size, padX, lineHeight: tag.lineHeight,
                                     corner, rimW: this._tagRim(tag), fill: c.fill, rimColor: c.rim, ink: c.ink,
                                     // the side of its label it hangs on, how far off,
                                     // and the label's edge it hangs from (x, y as
                                     // given: a stacked pill's anchor is its disc's
                                     // center and its bottom or top), where the
                                     // registry notes the box
                                     side: rc.side, gap: rc.gap, anchor: this._tagAnchor(x, anchorY) } });
        // ...and on that sheet's map the pill is noted and not painted: the
        // sheet paints it once, after its runs (binderTagsLater, set while
        // _bwPaintMap renders), so no copy of it is left under a run
        if (this.binderTagsLater) {
            this.ctx.restore();
            return;
        }
        this.ctx.beginPath();
        if (this.ctx.roundRect) {
            this.ctx.roundRect(left, y - pillH / 2, pillW, pillH, corner);
        } else {
            this.ctx.rect(left, y - pillH / 2, pillW, pillH);
        }
        this.ctx.fillStyle = c.fill;
        this.ctx.fill();
        this.ctx.lineWidth = this._tagRim(tag);
        this.ctx.strokeStyle = c.rim;
        this.ctx.stroke();
        this.ctx.fillStyle = c.ink;
        // (every line of a tag on more than one is centered in the pill)
        const textX = tag.centered ? left + pillW / 2 : left + padX;
        this.ctx.textAlign = tag.centered ? 'center' : 'left';
        this.ctx.textBaseline = 'middle';
        if (turned) {
            const n = tag.lines.length;
            for (let i = 0; i < n; i++) {
                this.ctx.fillText(tag.lines[i], textX, y + (i - (n - 1) / 2) * lineHeight);
            }
        } else {
            // One line is _fillText, the same call as before the wrap; a
            // stack is centered on y.
            this._fillWrappedLabel(tag.lines, textX, y, size, lineHeight);
        }
        this.ctx.restore();
    },

    // POWERED BREAKOUT BOXES (owner, 2026-11-18; 2026-12-16). Each box is a
    // tag with its name:
    //   * at the END of a run, ON the panel whose power out it takes, the
    //     run's last one ("on top of the port too to be more obvious where
    //     it goes"), in as many lines as keep it in that panel's column
    //     (_boxPowerOnPanels). Boxes chained off it stand outside the wall,
    //     on a line from it. Where the panel has no clear room the tag goes
    //     outside too, on its own line.
    //   * at the START of a circuit, just outside the edge nearest the
    //     circuit's first cabinet, on a line in the circuit's color.
    //   * on a FREE CIRCUIT of a distro, over the edge of the first screen
    //     its ports feed: its name over its circuit as a disc reads it
    //     ("XD USR A" / "VX3-2"), a chained one its name over the box it is
    //     fed from ("XD USR C" / "from A"), side by side with a short line
    //     between. The first of a chain has a line down to the wall's edge,
    //     where a line runs along the edge over what it sends data to
    //     (_boxPowerRow).
    // Each tag drawn on the working canvas is noted with its frame for the
    // right-click.
    //
    // ONE LAYOUT FOR THE WHOLE FRAME (owner, 2026-12-15: side by side walls
    // covered each other's tags). _planBoxPower lays every tag out before
    // the label pass, in PAGE coordinates (the workspace, screens where
    // they are drawn), against every screen's cabinets, every screen name
    // and multi band, and each other, whichever screen or canvas they
    // belong to. Both passes draw from that one plan: the lines first
    // ('feeds'), under every circuit and disc, so a disc covers a line's
    // end and no line is drawn over a disc's label; the tags and the links
    // between them after the writing ('boxes').
    //
    // How a tag outside the walls finds its place:
    //   * A fed tag goes straight out from its cabinet, its first pill over
    //     the line, as close to the wall as it can. Where a row is taken it
    //     goes one row further out, never far along. Tags are placed from
    //     the far end of an edge back, and none ever stands in the way of a
    //     feed line still to come, so the lines run clear of other tags.
    //   * The tags off free circuits share one row along their screen's top
    //     edge, each chain near what its first box feeds (another edge,
    //     where a wall stands on top); only where one row cannot hold them
    //     do some go a row further out. A box that feeds nothing here takes
    //     the first free place.
    //   * A box that feeds several screens standing side by side (owner,
    //     2026-12-16) has the whole run of them for its row, and its line
    //     runs over every one it feeds: screens of one canvas, in no group,
    //     fed by a box on a free circuit, touching, their edges on one line
    //     (_boxPowerRuns). The boxes of all of them share the one row. A
    //     screen it feeds that stands apart, higher or lower has a line of
    //     its own along the same edge.
    //   * A group's members standing so are one wall to its boxes, whichever
    //     of them each box feeds: every box on the group is in the one row,
    //     over the columns it feeds. A member that stands apart, higher or
    //     lower has the boxes that feed it over itself.
    //   * A chain longer than its edge folds back on itself, a row further
    //     out, and stays one block.
    //   * Where nothing fits that way (cabinets far smaller than the
    //     lettering), a line may cross a tag; a tag never covers another or
    //     a cabinet.
    // The cable to each box, a chained box's own link included, is on its
    // tag where Show Cable Tags is on for the screen whose circuit it is on
    // (the screen it is drawn by, off a distro): "10' TRUE1" (owner,
    // 2026-12-15). Part of the pill's text, so it is measured, laid out and
    // clicked with it. Where the cables push a tag at a circuit's start a
    // row out, fold its chain or leave a line crossing a tag, the tags they
    // are on are tried on two lines ("can wrap any of those tags if need
    // be", same day), broken at a " · " joint, and stay so only where the
    // layout ends up closer to the walls.
    // It depends on the show alone: not on the zoom, nor on what is
    // selected, nor on the order the boxes were powered in.
    //
    // `boxPowerOff`: a binder wiring sheet draws each box as a block of its
    // own. `boxPowerOnly` (a Set of layer ids): a member's own sheet draws
    // that member's boxes and no peer's, one on a free circuit on the sheet
    // of the member its data comes in on. `boxTagGap` (null, a number, or
    // { top, bottom, left, right }, in the wall's own units): the room to
    // leave between a wall and the tags outside it, where a sheet draws
    // something of its own there (the column ruler); the tags' own small
    // gap where it is less. `boxTagClear` ({ top: [[x1, x2], ...], ... }):
    // the stretches along an edge no line down to the wall may pass
    // through (the ruler's numbers), in the wall's units from the left (or
    // top) corner, as drawn, of the wall the sheet is of: a group's whole
    // wall on the group's sheet, one screen's on its own.
    _planBoxPower(layers, inFrame) {
        this._boxPowerPlan = null;
        const app = window.app;
        if (this.boxPowerOff || !app || typeof app.boxPowerPlacements !== 'function'
                || !app.project || !app.project.boxPower) return;
        const here = new Map((layers || []).filter(l => l && l.visible !== false && (l.type || 'screen') === 'screen')
            .map(l => [String(l.id), l]));
        const frames = new Map();
        const frameOf = (l) => {
            if (!frames.has(l)) frames.set(l, this._boxPageFrame(l));
            return frames.get(l);
        };
        const items = [];
        for (const p of app.boxPowerPlacements()) {
            // Drawn with the screen its cabinet is on - on a grouped wall
            // that can be a member other than the one carrying the circuit.
            const a = p.layer ? app.boxPowerAnchor(p) : null;
            const id = p.layer ? (a && a.panel ? a.layerId : null) : app.boxPowerHomeLayerId(p.head.box);
            const home = id == null ? null : here.get(String(id));
            const layer = home && !p.layer && this.boxPowerOnly ? this._boxPowerStandsOn(p.head.box, home, here, frameOf) : home;
            if (!layer || (this.boxPowerOnly && !this.boxPowerOnly.has(layer.id))) continue;
            items.push({ p, layer, panel: a ? a.panel : null });
        }
        if (!items.length) return;

        const walls = [...here.values()].map(l => frameOf(l).wall);
        const avoid = this._boxPowerAvoid([...here.values()], inFrame);

        const EDGES = ['top', 'bottom', 'left', 'right'];
        const isH = (e) => e === 'top' || e === 'bottom';
        // a rect as { a1, a2, o1, o2 } of `edge` of `w`: along the edge, and
        // out from it
        const seen = (edge, w, r) => {
            const a = isH(edge) ? [r.x, r.x + r.w] : [r.y, r.y + r.h];
            const o = edge === 'top' ? [w.y - (r.y + r.h), w.y - r.y]
                : edge === 'bottom' ? [r.y - (w.y + w.h), r.y + r.h - (w.y + w.h)]
                : edge === 'left' ? [w.x - (r.x + r.w), w.x - r.x]
                : [r.x - (w.x + w.w), r.x + r.w - (w.x + w.w)];
            return { a1: a[0], a2: a[1], o1: o[0], o2: o[1] };
        };
        const back = (edge, w, s) => {
            const along = s.a2 - s.a1, out = s.o2 - s.o1;
            if (edge === 'top') return { x: s.a1, y: w.y - s.o2, w: along, h: out };
            if (edge === 'bottom') return { x: s.a1, y: w.y + w.h + s.o1, w: along, h: out };
            if (edge === 'left') return { x: w.x - s.o2, y: s.a1, w: out, h: along };
            return { x: w.x + w.w + s.o1, y: s.a1, w: out, h: along };
        };
        const raised = this.boxTagGap;
        const gapOf = (it, edge) => Math.max(it.size * BOX_TAG_GAP,
            Number(raised && typeof raised === 'object' ? raised[edge] : raised) || 0);

        this.ctx.save();
        for (const it of items) {
            const { p, layer } = it;
            const f = it.f = frameOf(layer);
            const together = (this.boxPowerOnly ? [] : this._groupDrawnMembers(layer)).filter(l => here.has(String(l.id)));
            const ws = [layer, ...together].map(l => frameOf(l).wall);
            it.corner = { x: Math.min(...ws.map(w => w.x)), y: Math.min(...ws.map(w => w.y)) };
            const size = it.size = Math.max(12, layer.powerLabelSize || 14);
            it.font = `bold ${size}px ${projectFontFamily()}`;
            it.free = !p.layer;
            it.step = size * (it.free ? 0.45 : 1.2);
            // a box at a circuit's start says how it is wired in: "on a
            // TRUE1 2fer" (2026-11-19, every box since 2026-11-20)
            it.wiring = p.layer && typeof app.boxPowerStartWiring === 'function' ? app.boxPowerStartWiring(p) : null;
            this.ctx.font = it.font;
            const cables = (p.layer || layer).showPowerCableTags === true;
            const widthOf = (t) => this.ctx.measureText(t).width;
            const boxed = (o, lines, pad, lead, tall) => {
                const long = Math.max(...lines.map(widthOf)) + size * pad, high = size * (tall + lead * lines.length);
                return { ...o, lines, lead, w: f.swap ? high : long, h: f.swap ? long : high };
            };
            const pillOf = (o, lines) => boxed(o, lines, 1.1, BOX_TAG_LEAD, 2 - BOX_TAG_LEAD);
            const snug = (o, lines) => boxed({ ...o, text: lines.join(' · ') }, lines, 0.8, 1.12, 0.34);
            const chain = p.chain.map((e, i) => {
                const cable = cables ? app.boxPowerCable(e.box.id) : null;
                const length = cable && (cable.ft != null || cable.bad) ? cable.text : '';
                const say = (cable) => app.boxPowerTitle(e.box)
                    + (cable ? ` · ${cable}` : '')
                    + (i === 0 && it.wiring ? ` · ${it.wiring.tag}` : '');
                // the snug tag's lines: the box, what feeds it, its cable
                const name = [app.boxPowerTitle(e.box), i ? app.boxPowerFromText(p.chain[i - 1].box, e.box)
                    : it.free ? app.boxPowerCircuitName(p.d, p.at) : ''].filter(Boolean);
                return { boxId: e.box.id, text: say(length), length, bare: say(''), name };
            });
            const small = (with_) => chain.map(q => snug(q, with_ && q.length ? [...q.name, q.length] : q.name));
            // the pills on one line, on two (only those with a cable), and
            // as they would be with no cable on them
            it.forms = it.free ? { one: small(true), two: small(true), bare: small(false) } : {
                one: chain.map(q => pillOf(q, [q.text])),
                two: chain.map(q => pillOf(q, (q.length && this._tagJoint(q.text, widthOf)) || [q.text])),
                bare: chain.map(q => pillOf(q, [q.bare])),
            };
            it.pills = it.forms.one;
            if (it.free) {
                it.feeds = this._boxPowerGroupFeeds(p.head.box, layer, here, frameOf);
                continue;
            }
            it.anchor = f.at(it.panel.x + it.panel.width / 2, it.panel.y + it.panel.height / 2);
            if (p.at.kind === 'end') {
                // on its panel: the lines it may break in, and the boxes
                // chained off it as a block of their own outside
                const parts = app.boxPowerTitleParts(p.chain[0].box), cable = chain[0].length;
                const split = cable ? this._cableTagParts(cable) || [cable] : [];
                it.onPanel = [[chain[0].name[0]], parts].flatMap(t => (cable ? [[...t, cable], [...t, ...split]] : [t]))
                    .filter((t, i, all) => all.findIndex(o => o.join('|') === t.join('|')) === i)
                    .map(lines => ({ ...snug(chain[0], lines), text: chain[0].text }));
                it.rest = { one: small(true).slice(1), two: small(true).slice(1), bare: small(false).slice(1) };
            }
            // The edge it leaves by: the nearest, counting the walls the
            // line would have to run across to get clear.
            const w = f.wall, q = it.anchor;
            const inner = { top: q.y - w.y, bottom: w.y + w.h - q.y, left: q.x - w.x, right: w.x + w.w - q.x };
            const cost = (e) => {
                const at = isH(e) ? q.x : q.y;
                return inner[e] + walls.reduce((far, r) => {
                    const s = seen(e, w, r);
                    return r !== w && s.a1 < at && s.a2 > at && s.o1 > -1 ? Math.max(far, s.o2) : far;
                }, 0);
            };
            it.edges = EDGES.map((e, i) => [e, cost(e) + i * 1e-6]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
            it.edge = it.edges[0];
        }
        this.ctx.restore();

        this._boxPowerRuns(items.filter(it => it.free), here, frameOf, seen);
        // the wall `it` is laid out along on `edge`: its screen's, or the
        // run of screens its box feeds there; and what of it the box feeds.
        // The screen it stands on: its own, or on a group the member its
        // box feeds.
        const wallOn = (it, edge) => (it.run && it.run[edge] ? it.run[edge].wall : it.f.wall);
        const feedsOn = (it, edge) => (it.run && it.run[edge] ? it.run[edge].feeds : it.feeds);
        const screenOf = (it) => (it.run ? it.run.on : it.layer);
        const idOf = (it) => String(it.p.head.box.id);
        const byId = (a, b) => idOf(a).localeCompare(idOf(b), undefined, { numeric: true });
        this._boxPowerOnPanels(items.filter(it => it.onPanel).sort(byId), frameOf, avoid);
        // what is laid out round the walls: a box on its panel is down, the
        // boxes chained off it are a block of their own
        const units = items.flatMap(it => (!it.on ? [it]
            : it.rest.one.length ? [it.tail = { ...it, on: null, forms: it.rest, pills: it.rest.one,
                                                step: it.size * 0.45, anchor: { ...it.anchor }, tailOf: it }] : []));
        const panels = items.filter(it => it.on);

        // Several tags fed at one cabinet (a one panel run's start and end)
        // leave it side by side, not on one line.
        const sameSpot = new Map();
        units.filter(it => !it.free).sort(byId).forEach(it => {
            const k = `${it.layer.id}:${it.panel.row}:${it.panel.col}:${isH(it.edge)}`;
            if (!sameSpot.has(k)) sameSpot.set(k, []);
            sameSpot.get(k).push(it);
        });
        for (const list of sameSpot.values()) {
            const r = list[0].f.rect(list[0].panel);
            list.forEach((it, i) => {
                const shift = (i + 1) / (list.length + 1) - 0.5;
                if (isH(it.edge)) it.anchor.x += shift * r.w; else it.anchor.y += shift * r.h;
            });
        }

        // A chain as a block of rows along `edge`, `dir` its first row's
        // way: where each pill and each row stands in the block's own along
        // (u) and out (v) coordinates, and its length. Rows fold back on
        // themselves, each starting where the one before it ended.
        const blockOf = (it, edge, dir) => {
            const H = isH(edge), step = it.step, rowGap = it.size * 0.9;
            const A = (q) => (H ? q.w : q.h), C = (q) => (H ? q.h : q.w);
            const wall = wallOn(it, edge);
            const room = Math.max(H ? wall.w : wall.h, ...it.pills.map(A));
            const rows = [];
            let cur = null;
            it.pills.forEach((q, i) => {
                if (!cur || cur.len + step + A(q) > room + 1e-6) rows.push(cur = { len: A(q), at: [i] });
                else { cur.len += step + A(q); cur.at.push(i); }
            });
            const L = Math.max(...rows.map(r => r.len));
            const out = { spots: [], rows: [], L };
            let v = 0, end = 0, way = 1;
            for (const r of rows) {
                let u = way > 0 ? Math.min(end, L - r.len) : Math.max(end, r.len);
                const deep = Math.max(...r.at.map(i => C(it.pills[i])));
                const row = { u1: way > 0 ? u : u - r.len, u2: way > 0 ? u + r.len : u, v1: v, v2: v + deep };
                for (const i of r.at) {
                    const a = A(it.pills[i]);
                    out.spots[i] = { u1: way > 0 ? u : u - a, u2: way > 0 ? u + a : u, v1: v, v2: v + C(it.pills[i]) };
                    u += way * (a + step);
                }
                end = way > 0 ? row.u2 : row.u1;
                way = -way;
                out.rows.push(row);
                v += deep + rowGap;
            }
            if (dir < 0) {
                for (const s of [...out.spots, ...out.rows]) [s.u1, s.u2] = [L - s.u2, L - s.u1];
            }
            return out;
        };

        const tags = [];        // the rows of every tag placed, page rects
        const lines = [];       // the feed lines placed, page rects
        const THIN = 0.5;
        const barsOn = (edge, w, rays, loose) => {
            const look = (r, kind) => ({ ...seen(edge, w, r), kind });
            return [...walls.filter(r => r !== w && !(w.of && w.of.includes(r))).map(r => look(r, 'wall')), ...avoid.map(r => look(r, 'label')),
                    ...tags.map(r => look(r, 'tag')),
                    ...(loose ? [] : lines.map(r => look(r, 'line'))),
                    ...(loose ? [] : rays.map(r => look(r, 'ray')))].filter(s => s.o2 > 0);
        };
        // The place of `it` on `edge`, or null. `rays`: the feed lines still
        // to come. `loose`: lines and tags may cross.
        const findOn = (it, edge, rays, loose) => {
            const w = wallOn(it, edge), H = isH(edge), pad = it.size * 0.3;
            const from = H ? w.x : w.y, len = H ? w.w : w.h;
            const bars0 = barsOn(edge, w, rays, loose);
            const anc = it.anchor ? (H ? it.anchor.x : it.anchor.y) : null;
            // (its line from its cabinet to the edge runs through no tag on
            // a panel but its own)
            if (anc != null && !loose && panels.some(o => o !== it.tailOf && (() => {
                const s = seen(edge, w, o.on), a = seen(edge, w, { x: it.anchor.x, y: it.anchor.y, w: 0, h: 0 });
                return s.a1 < anc && s.a2 > anc && s.o2 > a.o1 && s.o1 < 0;
            })())) return null;
            const first = H && it.f.mirror ? -1 : 1;
            let best = null;
            for (const dir of [first, -first]) {
                const block = blockOf(it, edge, dir);
                const s0 = block.spots[0];
                let lo, hi, want;
                if (anc != null) {
                    const inset = Math.min(it.size * 0.6, (s0.u2 - s0.u1) / 2);
                    lo = anc - s0.u2 + inset;
                    hi = anc - s0.u1 - inset;
                    want = anc - (s0.u1 + s0.u2) / 2;
                } else {
                    const rim = it.size * 0.07;
                    lo = Math.min(from + rim, from + len - block.L - rim);
                    hi = Math.max(from + rim, from + len - block.L - rim);
                    want = dir > 0 ? lo : hi;
                }
                let o = gapOf(it, edge);
                for (let k = 0; k < 500; k++) {
                    // its own line out to here runs through a tag: so it
                    // does any further out
                    if (anc != null && !loose && bars0.some(s => s.kind === 'tag' && s.o1 < o
                            && s.a1 - THIN < anc && s.a2 + THIN > anc)) break;
                    const bars = [];
                    let next = Infinity;
                    for (const s of bars0) {
                        for (const r of block.rows) {
                            if (s.o2 + pad <= o + r.v1 || s.o1 - pad >= o + r.v2) continue;
                            bars.push([s.a1 - pad - r.u2, s.a2 + pad - r.u1]);
                            // (a line still to come has no far end)
                            const past = s.o2 + pad - r.v1;
                            if (s.kind !== 'ray' && past > o) next = Math.min(next, past);
                        }
                    }
                    const spots = [want, lo, hi, ...bars.flat()].filter(t => t >= lo - 1e-6 && t <= hi + 1e-6
                        && !bars.some(([a, b]) => t > a + 1e-6 && t < b - 1e-6));
                    if (spots.length) {
                        const t = spots.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) - 1e-6 ? b : a));
                        // how far out, how far along, and what of it hangs
                        // past the ends of its own wall
                        const past = Math.max(0, from - t) + Math.max(0, t + block.L - (from + len));
                        const cost = o + Math.abs(t - want) * 0.25 + (anc != null ? past * 0.5 : 0);
                        if (!best || cost < best.cost - 1e-6) best = { edge, t, o, block, cost };
                        break;
                    }
                    if (!Number.isFinite(next)) break;
                    o = next + 1e-3;
                }
            }
            return best;
        };
        const rayOf = (it) => {
            const at = isH(it.edge) ? it.anchor.x : it.anchor.y;
            return back(it.edge, wallOn(it, it.edge), { a1: at - THIN, a2: at + THIN, o1: 0, o2: 1e7 });
        };
        const put = (it, hit, loose) => {
            const { edge, t, o, block } = hit, w = wallOn(it, edge);
            // (a tag over a side edge reaches as far as it is long: only
            // what pushed it out from there, and its folds, count)
            const deep = Math.max(...block.rows.map(r => r.v2));
            it.came = { edge, loose, rows: block.rows.length, off: o, out: o + deep - (isH(edge) ? 0 : block.rows[0].v2) };
            const toPage = (s) => back(edge, w, { a1: t + s.u1, a2: t + s.u2, o1: o + s.v1, o2: o + s.v2 });
            it.edge = edge;
            it.rects = block.spots.map(toPage);
            tags.push(...block.rows.map(toPage));
            it.feed = null;
            if (it.anchor) {
                const a = it.anchor, r = it.rects[0];
                it.feed = isH(edge) ? [a.x, a.y, a.x, edge === 'top' ? r.y + r.h : r.y]
                    : [a.x, a.y, edge === 'left' ? r.x + r.w : r.x, a.y];
                const [x1, y1, x2, y2] = it.feed;
                lines.push({ x: Math.min(x1, x2) - THIN, y: Math.min(y1, y2) - THIN,
                             w: Math.abs(x2 - x1) + 2 * THIN, h: Math.abs(y2 - y1) + 2 * THIN });
            }
        };
        const fed = units.filter(it => !it.free).sort((a, b) => EDGES.indexOf(a.edge) - EDGES.indexOf(b.edge)
            || (isH(a.edge) ? b.anchor.x - a.anchor.x : b.anchor.y - a.anchor.y) || byId(a, b));
        // the free circuits' chains, screen by screen (a run of screens
        // together), in their circuits' order
        const order = new Map([...here.keys()].map((id, i) => [id, i]));
        const free = new Map();
        units.filter(it => it.free)
            .sort((a, b) => order.get(String(a.layer.id)) - order.get(String(b.layer.id))
                || Number(a.p.at.number) - Number(b.p.at.number) || Number(a.p.at.tail) - Number(b.p.at.tail) || byId(a, b))
            .forEach(it => {
                const key = it.run ? it.run.key : it.layer;
                if (!free.has(key)) free.set(key, []);
                free.get(key).push(it);
            });
        // a row holds the boxes of one wall: those of several screens share
        // it along an edge that runs over them all
        const oneWall = (list, e) => list.every(it => wallOn(it, e) === wallOn(list[0], e));
        const rowOf = (list) => {
            const wired = list.filter(it => it.feeds.length), size = Math.max(...list.map(it => it.size));
            // one row of them on one edge: the top unless another is a
            // good deal closer in
            const on = EDGES.filter(e => oneWall(list, e)).map(e => {
                const w = wallOn(list[0], e);
                return [this._boxPowerRow(wired, e, { seen, w, size, feedsOn, bars: barsOn(e, w, [], false),
                                                     gap: Math.max(...list.map(it => gapOf(it, e))),
                                                     partOf: list[0].layer.group_id && list[0].run ? screenOf : null,
                                                     wallOf: (l) => frameOf(l).wall }),
                        EDGES.indexOf(e) * size * 4];
            }).filter(x => x[0]);
            return on.length ? on.reduce((a, b) => (b[0].out + b[1] < a[0].out + a[1] - 1e-6 ? b : a))[0] : null;
        };
        // every tag laid out, each with its pills as `form` (it) says
        const layOut = (form) => {
            tags.length = 0;
            lines.length = 0;
            units.forEach(it => { it.pills = it.forms[form(it)]; });
            fed.forEach(it => { it.edge = it.edges[0]; });
            fed.forEach((it, i) => {
                const rays = fed.slice(i + 1).map(rayOf);
                let hit = null;
                for (const e of it.edges) {
                    hit = findOn(it, e, rays, false);
                    if (hit) break;
                }
                put(it, hit || findOn(it, it.edges[0], [], true), !hit);
            });
            const placeFree = (list, row) => {
                (row ? row.places : []).forEach(({ it, t, dir, o, up, span }) => {
                    const w = wallOn(it, row.edge);
                    it.anchor = back(row.edge, w, { a1: up, a2: up, o1: 0, o2: 0 });
                    put(it, { edge: row.edge, t, o, block: blockOf(it, row.edge, dir) }, false);
                    it.span = { edge: row.edge, a1: span[0], a2: span[1], up };
                });
                // the rest one by one: on a line from the middle of what it
                // feeds, or, feeding nothing here, in the first free place
                const left = list.filter(it => !row || !it.feeds.length);
                const anchorOn = (it, e) => {
                    if (!it.feeds.length) return null;
                    const [a1, a2] = this._boxPowerTarget(feedsOn(it, e), e, seen);
                    const up = this._boxPowerClearAt(it, e, (a1 + a2) / 2, a1, a2);
                    return { ...back(e, wallOn(it, e), { a1: up, a2: up, o1: 0, o2: 0 }), a1, a2, up };
                };
                left.forEach((it, i) => {
                    const found = EDGES.map((e, k) => {
                        it.anchor = anchorOn(it, e);
                        const rays = left.slice(i + 1).map(o => ({ o, at: anchorOn(o, e) })).filter(x => x.at)
                            .map(x => rayOf({ edge: e, anchor: x.at, f: x.o.f, run: x.o.run }));
                        return [findOn(it, e, rays, false) || (rays.length ? findOn(it, e, [], false) : null), k * it.size * 4, it.anchor];
                    }).filter(x => x[0]);
                    const hit = found.length ? found.reduce((a, b) => (b[0].cost + b[1] < a[0].cost + a[1] - 1e-6 ? b : a)) : null;
                    it.anchor = hit ? hit[2] : anchorOn(it, 'top');
                    const at = hit ? hit[0] : findOn(it, 'top', [], true);
                    put(it, at, !hit);
                    if (it.anchor) it.span = { edge: at.edge, a1: it.anchor.a1, a2: it.anchor.a2, up: it.anchor.up };
                });
            };
            for (const list of free.values()) {
                list.forEach(it => { it.anchor = null; it.span = null; });
                const row = rowOf(list);
                const each = [...new Set(list.map(screenOf))];
                // where one row cannot hold a run's boxes, screen by screen
                if (row || each.length < 2) placeFree(list, row);
                else each.forEach(l => { const own = list.filter(it => screenOf(it) === l); placeFree(own, rowOf(own)); });
            }
            return new Map(units.map(it => [it, it.came]));
        };
        const twos = this._boxPowerWraps(units, layOut);
        layOut(it => (twos.has(it) ? 'two' : 'one'));
        this._boxPowerSpans(units.filter(it => it.span), { back, seen, wallOn, walls });
        for (const it of panels) {
            const t = it.tail;
            it.pills = [it.onPill, ...(t ? t.pills : [])];
            it.rects = [it.on, ...(t ? t.rects : [])];
            it.feed = t ? t.feed : null;
            it.edge = t ? t.edge : 'panel';
            it.came = t ? t.came : { edge: 'panel', loose: false, rows: 1, off: 0, out: 0 };
        }

        let m = null;
        try { m = this.ctx.getTransform(); } catch (_) { m = null; }
        // what the tags cover in all, for a page that must hold them (an
        // image export, the binder's map)
        const all = items.flatMap(it => it.rects.map(r => ({ r, rim: Math.max(0.75, it.size * 0.07) })));
        const x1 = Math.min(...all.map(x => x.r.x - x.rim)), y1 = Math.min(...all.map(x => x.r.y - x.rim));
        this._boxPowerPlan = { items, base: m, bounds: {
            x: x1, y: y1, w: Math.max(...all.map(x => x.r.x + x.r.w + x.rim)) - x1,
            h: Math.max(...all.map(x => x.r.y + x.r.h + x.rim)) - y1 } };
    },

    // A screen's frame on the page: its turn, its Show Look offset, its
    // canvas's mirror and place (render()'s _inLayerFrame). `over` carries
    // a point of the pass over a group's members (_crossMemberPass), whose
    // points have the turn and the offset in them already.
    _boxPageFrame(l) {
        const app = window.app;
        const cid = this._effectiveLayerCanvasId(l);
        const c = cid ? (app.project.canvases || []).find(x => x && x.id === cid) : null;
        const { dx, dy } = this.getLayerRenderOffset(l);
        const { wx, wy } = this._layerCanvasOffset(l);
        const mirror = !!(c && this._isCanvasMirrored(c));
        const axis = mirror ? ((this.isShowLookView() && c.show_raster_width) || c.raster_width || 0) : 0;
        const turn = this._layerDrawFrame(l);
        const over = (x, y) => ({ x: wx + (mirror ? axis - x : x), y: wy + y });
        const at = (x, y) => {
            const q = this._drawnPoint(turn, x, y);
            return over(q.x + dx, q.y + dy);
        };
        const rect = (b) => {
            const a = at(b.x, b.y), z = at(b.x + b.width, b.y + b.height);
            return { x: Math.min(a.x, z.x), y: Math.min(a.y, z.y), w: Math.abs(z.x - a.x), h: Math.abs(z.y - a.y) };
        };
        // the lettering turns with the screen only where its "Turn labels
        // with the screen" checkbox is on
        const turns = turn.rot && !this._layerLabelsUpright(l);
        return { at, over, rect, mirror, wall: rect(this.getLayerBounds(l)), swap: turns && turn.swap,
                 rot: turns ? (mirror ? -1 : 1) * turn.deg * Math.PI / 180 : 0 };
    },

    // Where a box sends data on its screen: the ports of it that feed the
    // screen, each as { into (the page rect of the cabinet its run enters
    // by), step (the way the run leaves that cabinet on the page, 'x', 'y'
    // or null for a run of one), all (the page rect of every cabinet of the
    // run), over (the screen each of those is on) }. A run over a group's
    // members counts on the ones drawn here.
    _boxPowerFeeds(box, layer, here, frameOf) {
        const app = window.app;
        const ports = app.boxPowerDataPorts(box).filter(o => String(o.layerId) === String(layer.id));
        if (!ports.length) return [];
        const runs = new Map();
        const add = (n, l, panel) => {
            if (!panel || panel.hidden || !l || !here.has(String(l.id))) return;
            if (!runs.has(n)) runs.set(n, []);
            runs.get(n).push([frameOf(l).rect(panel), here.get(String(l.id))]);
        };
        if (typeof app.isCustomFlow === 'function' && app.isCustomFlow(layer) && layer.customPortPaths) {
            for (const o of ports) {
                this._resolvePathPanels(layer, layer.customPortPaths[o.port] || [], 'data').forEach(h => add(o.port, h.layer, h.panel));
            }
        } else {
            const peers = new Map([...here.values()].map(l => [String(l.id), l]));
            for (const i of app.calculatePortAssignments(layer)) {
                if (i) add(i.port, i.layerId == null ? layer : peers.get(String(i.layerId)), i.panel);
            }
        }
        const wall = frameOf(layer).wall;
        return ports.map(o => {
            const run = (runs.get(o.port) || []).slice();
            if (o.back) run.reverse();
            if (!run.length) return null;
            const [a, b] = run.map(x => x[0]);
            return { wall, into: a, all: run.map(x => x[0]), over: run.map(x => x[1]), step: !b ? null
                : Math.abs((b.x + b.w / 2) - (a.x + a.w / 2)) > Math.abs((b.y + b.h / 2) - (a.y + a.h / 2)) ? 'x' : 'y' };
        }).filter(Boolean);
    },

    // Where a box sends data on its screen (_boxPowerFeeds), and on a group
    // whichever member its ports name: `layer` first, then the group's
    // other members drawn here.
    _boxPowerGroupFeeds(box, layer, here, frameOf) {
        const peers = this._groupDrawnMembers(layer).filter(m => m !== layer && here.has(String(m.id)));
        return [layer, ...peers].flatMap(l => this._boxPowerFeeds(box, l, here, frameOf));
    },

    // The screen a box on a free circuit stands on: its own, or on a group
    // the member its first run comes in on.
    _boxPowerStandsOn(box, layer, here, frameOf) {
        const [first] = this._boxPowerGroupFeeds(box, layer, here, frameOf);
        return first ? first.over[0] : layer;
    },

    // What of `edge` the line of a box with these `feeds` runs over, [from,
    // to] along it, read screen by screen: every column its runs take where they enter along that edge or the one
    // across from it, and where they come in from a side the column they
    // enter by (rows, for a tag at a side of the wall).
    _boxPowerTarget(feeds, edge, seen) {
        const H = edge === 'top' || edge === 'bottom';
        const at = [...new Set(feeds.map(r => r.wall))].flatMap(w => {
            const on = feeds.filter(r => r.wall === w);
            const along = on.every(({ into, step }) => step !== (H ? 'x' : 'y')
                && (H ? Math.abs(into.y - w.y) < 1 || Math.abs(into.y + into.h - w.y - w.h) < 1
                    : Math.abs(into.x - w.x) < 1 || Math.abs(into.x + into.w - w.x - w.w) < 1));
            return on.flatMap(r => (along ? r.all : [r.into])).map(r => seen(edge, w, r));
        });
        return [Math.min(...at.map(s => s.a1)), Math.max(...at.map(s => s.a2))];
    },

    // THE RUNS OF SCREENS THE BOXES ON FREE CIRCUITS FEED (owner,
    // 2026-12-16: four screens side by side off one box are one wall to it).
    // On each edge, the screens of one canvas a box or its chain feeds, none
    // in a group, that touch end to end with that edge on one line, where
    // one box feeds more than one of them. A group's drawn members that
    // stand so are one run whatever feeds them, and one that does not is a
    // run by itself, so no box added to the group moves another's wall; not
    // on a member's own sheet, which is of that member alone.
    // Sets, on the boxes of such a screen, `it.run`: { key (the boxes that
    // share a row have the same), on (the screen the box stands on: its own,
    // on a group the member its first run enters by, the lead screen being
    // all its ports name where the group's data is routed as one), and
    // for each edge { wall (the run's, a page rect, `of` its screens'), feeds (what the box
    // feeds without a gap from its own screen on) } }; and on every box
    // that feeds more than its own screen `it.apart`, { edge: [[feeds of a
    // screen its line does not reach]] } (on a group, of the same run).
    // Neither on any other box.
    _boxPowerRuns(list, here, frameOf, seen) {
        const app = window.app;
        const alone = (l) => l && this._groupDrawnMembers(l).length === 0 && !l.group_id;
        const canvasOf = (l) => String(this._effectiveLayerCanvasId(l) || '');
        const membersOf = (l) => (this.boxPowerOnly ? [l]
            : this._groupDrawnMembers(l).map(m => here.get(String(m.id))).filter(Boolean));
        const fed = new Set();
        const wide = [];
        const feeds = new Map();
        const feedsOf = (box, l) => {
            const k = `${box.id}:${l.id}`;
            if (!feeds.has(k)) feeds.set(k, this._boxPowerFeeds(box, l, here, frameOf));
            return feeds.get(k);
        };
        for (const it of list) {
            it.run = it.apart = null;
            const box = it.p.head.box;
            if (!alone(it.layer)) {
                const members = membersOf(it.layer);
                if (!members.length) continue;
                members.forEach(l => fed.add(l));
                // each run by the member it enters on, and as far as it is
                // on these
                const own = it.feeds.filter(f => members.includes(f.over[0])).map(f => ({ ...f,
                    all: f.all.filter((r, i) => members.includes(f.over[i])), over: f.over.filter(l => members.includes(l)) }));
                it.feeds = own;
                it.head = new Set(own.flatMap(f => f.over));
                wide.push([it, it.head, own.length ? own[0].over[0] : it.layer,
                           (l) => own.filter(f => f.over[0] === l).map(f => ({ ...f, wall: frameOf(l).wall }))]);
                continue;
            }
            const on = (e) => new Set(app.boxPowerDataPorts(e.box).map(o => here.get(String(o.layerId)))
                .filter(l => alone(l) && canvasOf(l) === canvasOf(it.layer)));
            it.head = on(it.p.head);
            const all = new Set(it.p.chain.flatMap(e => [...on(e)]));
            all.forEach(l => fed.add(l));
            wide.push([it, all, it.layer, (l) => (l === it.layer ? it.feeds : feedsOf(box, l))]);
        }
        const groupOf = (l) => (alone(l) ? '' : String(l.group_id));
        if (!wide.some(([it, all]) => all.size > 1 || groupOf(it.layer))) return;
        const H = (e) => e === 'top' || e === 'bottom';
        const runs = {};
        for (const e of ['top', 'bottom', 'left', 'right']) {
            runs[e] = new Map();
            const level = (w) => ({ top: w.y, bottom: w.y + w.h, left: w.x, right: w.x + w.w })[e];
            const left = [...fed].map(l => { const w = frameOf(l).wall; return { l, w, a1: H(e) ? w.x : w.y, a2: H(e) ? w.x + w.w : w.y + w.h }; })
                .sort((a, b) => a.a1 - b.a1);
            while (left.length) {
                const run = [left.shift()], group = groupOf(run[0].l);
                for (let k; (k = left.findIndex(s => canvasOf(s.l) === canvasOf(run[0].l) && groupOf(s.l) === group
                    && Math.abs(level(s.w) - level(run[0].w)) < 1
                    && Math.abs(s.a1 - run[run.length - 1].a2) < 1)) >= 0;) run.push(...left.splice(k, 1));
                if (group && run.length < 2) { runs[e].set(run[0].l, { wall: run[0].w, layers: [run[0].l] }); continue; }
                if (!group && (run.length < 2 || !wide.some(([, all]) => run.filter(s => all.has(s.l)).length > 1))) continue;
                const w = { ...run[0].w, of: run.map(s => s.w) }, a1 = run[0].a1, a2 = run[run.length - 1].a2;
                // (no deeper than its shallowest screen)
                const deep = Math.min(...run.map(s => (H(e) ? s.w.h : s.w.w)));
                if (H(e)) Object.assign(w, { x: a1, w: a2 - a1, y: e === 'top' ? w.y : w.y + w.h - deep, h: deep });
                else Object.assign(w, { y: a1, h: a2 - a1, x: e === 'left' ? w.x : w.x + w.w - deep, w: deep });
                run.forEach(s => runs[e].set(s.l, { wall: w, layers: run.map(q => q.l) }));
            }
        }
        // the boxes whose screens any edge runs over together share a key
        const keys = new Map([...fed].map(l => [l, l]));
        for (const e of Object.keys(runs)) {
            for (const { layers } of runs[e].values()) {
                for (const l of layers) {
                    const a = keys.get(layers[0]), b = keys.get(l);
                    if (a !== b) keys.forEach((k, x) => { if (k === b) keys.set(x, a); });
                }
            }
        }
        for (const [it, , from, of] of wide) {
            if (Object.values(runs).some(r => r.has(from))) it.run = { key: keys.get(from), on: from };
            if (it.head.size > 1) it.apart = {};
            for (const e of Object.keys(runs)) {
                const r = runs[e].get(from);
                const mine = new Set([from]);
                if (r) {
                    const at = r.layers.indexOf(from);
                    for (const way of [-1, 1]) {
                        for (let i = at + way; r.layers[i] && it.head.has(r.layers[i]); i += way) mine.add(r.layers[i]);
                    }
                    it.run[e] = { wall: r.wall, feeds: r.layers.filter(l => mine.has(l)).flatMap(of) };
                }
                if (it.apart) {
                    it.apart[e] = [...it.head].filter(l => !mine.has(l) && (!groupOf(l) || r.layers.includes(l)))
                        .map(of).filter(f => f.length);
                }
            }
        }
    },

    // The place along `edge` nearest `want`, from `a1` to `a2`, where a line
    // to the wall passes beside what stands there (`boxTagClear`), and off
    // `taken` ([[x1, x2], ...]); null where there is none, or without `taken`
    // `want` itself.
    _boxPowerClearAt(it, edge, want, a1, a2, taken) {
        const no = [...this._boxTagClearOn(it, edge),
                    ...(taken || [])];
        const spots = [Math.min(Math.max(want, a1), a2), a1, a2, ...no.flat()]
            .filter(t => t >= a1 - 1e-6 && t <= a2 + 1e-6 && !no.some(([x, z]) => t > x + 1e-6 && t < z - 1e-6));
        if (!spots.length) return taken ? null : want;
        return spots.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) - 1e-6 ? b : a));
    },

    // `boxTagClear` along `edge` on the page, a little wider each way.
    _boxTagClearOn(it, edge) {
        const from = edge === 'top' || edge === 'bottom' ? it.corner.x : it.corner.y, pad = it.size * 0.2;
        return ((this.boxTagClear && this.boxTagClear[edge]) || []).map(([a, b]) => [from + a - pad, from + b + pad]);
    },

    // THE FREE CIRCUITS' ROW (owner, 2026-12-16): the chains of `list`, one
    // screen's or one run of screens', along `edge` of `w` in one row, each over or beside what its first
    // box feeds, the way its chain runs picked so no two meet: { edge, out,
    // places: [{ it, t (where it starts along the edge), dir, o (how far
    // out), up (its line's place), span }] }. Where one row cannot hold
    // them, the fewest go to a second row, their lines down between the
    // tags of the first; null where that does not fit either, or a wall is
    // in the way. `partOf`, on a group: the member each stands on, of the
    // wall `wallOf` says.
    _boxPowerRow(list, edge, { seen, w, size, feedsOn, gap, bars, partOf, wallOf }) {
        if (!list.length) return null;
        const H = edge === 'top' || edge === 'bottom';
        // (over the wall with its rim)
        const rim = size * 0.07, from = (H ? w.x : w.y) + rim, len = (H ? w.w : w.h) - 2 * rim;
        const pad = size * 0.6, side = size * 0.3, post = size * 0.6;
        const blocks = list.map((it, i) => {
            const ls = it.pills.map(q => (H ? q.w : q.h));
            const [a1, a2] = this._boxPowerTarget(feedsOn(it, edge), edge, seen);
            const trim = Math.min(size * 0.2, (a2 - a1) / 2);
            return { it, i, n: ls.length, L: ls.reduce((a, b) => a + b, 0) + it.step * (ls.length - 1), first: ls[0],
                     deep: Math.max(...it.pills.map(q => (H ? q.h : q.w))), a1: a1 + trim, a2: a2 - trim, full: [a1, a2] };
        }).sort((a, b) => (a.a1 + a.a2) - (b.a1 + b.a2) || a.i - b.i);
        if (blocks.some(b => b.L > len + 1e-6)) return null;
        const barsAt = (o, deep) => bars.filter(s => s.o2 > o - side && s.o1 < o + deep + side)
            .map(s => [s.a1 - (s.kind === 'tag' ? pad : side), s.a2 + (s.kind === 'tag' ? pad : side)]);
        const hit = (no, t, L) => no.find(([x, z]) => t < z - 1e-6 && t + L > x + 1e-6);
        const right = (no, t, L) => { for (let b, k = 0; k < 200 && (b = hit(no, t, L)); k++) t = b[1]; return t; };
        const left = (no, t, L) => { for (let b, k = 0; k < 200 && (b = hit(no, t, L)); k++) t = b[0] - L; return t; };
        // `seq` in order along the edge, each { L, lo, hi, want, no }: where
        // each starts, as near its `want` as the others let it, or null.
        // `apart`: the room between two lines to the second row, where it is
        // more than the tags keep.
        const pack = (seq, apart = pad) => {
            const room = (a, b) => (a && b && a.line && b.line ? apart : pad);
            const last = [];
            let next = Infinity;
            for (let i = seq.length - 1; i >= 0; i--) {
                const s = seq[i], t = left(s.no, Math.min(s.hi, next - room(s, seq[i + 1]) - s.L), s.L);
                if (t < s.lo - 1e-6) return null;
                last[i] = t;
                next = t;
            }
            const at = [];
            let prev = -Infinity, cost = 0;
            for (let i = 0; i < seq.length; i++) {
                const s = seq[i], min = right(s.no, Math.max(s.lo, prev + room(seq[i - 1], s)), s.L);
                if (min > last[i] + 1e-6) return null;
                let t = Math.min(Math.max(s.want, min), last[i]);
                if (hit(s.no, t, s.L)) {
                    const a = left(s.no, t, s.L), b = right(s.no, t, s.L);
                    t = a < min - 1e-6 || (b <= last[i] + 1e-6 && b - t < t - a) ? b : a;
                }
                at.push(t);
                cost += Math.abs(t - s.want);
                prev = t + s.L;
            }
            return { at, cost };
        };
        const inset = (b) => Math.min(size * 0.5, b.first / 2);
        // a chain's reach with its first tag over some of [x1, x2]
        const reach = (b, dir, x1, x2, no) => {
            const lead = dir > 0 ? 0 : b.L - b.first;       // where its first tag starts in it
            const mid = (b.full[0] + b.full[1]) / 2;
            const wide = b.full[1] - b.full[0] >= b.L;
            return { L: b.L, no, lo: Math.max(from, x1 - lead - b.first + inset(b)), hi: Math.min(from + len - b.L, x2 - lead - inset(b)),
                     want: wide ? mid - b.L / 2 : mid - lead - b.first / 2 };
        };
        // (seen from behind, the front's way round first: a chain that can
        // run either way reads from the right there)
        const first = H && list[0].f.mirror ? -1 : 1;
        const ways = (some) => {
            const many = some.filter(b => b.n > 1).slice(0, 6);
            if (first < 0) many.reverse();
            return Array.from({ length: 1 << many.length }, (_, m) => new Map(some.map(b => {
                const k = many.indexOf(b);
                return [b, k < 0 ? 1 : (m >> k) & 1 ? -first : first];
            })));
        };
        const low = (o, deep) => barsAt(o, deep);
        const clear = this._boxTagClearOn(list[0], edge);
        const between = bars.filter(s => s.o1 < gap).map(s => [s.a1, s.a2]);
        const tryWith = (up, apart) => {
            const row1 = blocks.filter(b => !up.has(b)), row2 = blocks.filter(b => up.has(b));
            const deep1 = Math.max(0, ...row1.map(b => b.deep));
            const no1 = low(gap, Math.max(deep1, 1));
            let best = null;
            for (const dirs of ways(row1)) {
                const got = pack(blocks.map(b => (up.has(b)
                    ? { line: true, L: post, lo: Math.max(b.a1, from + inset(b)) - post / 2, hi: Math.min(b.a2, from + len - inset(b)) - post / 2, want: (b.a1 + b.a2) / 2 - post / 2,
                        no: [...no1, ...clear.map(([x, z]) => [x + post / 2, z - post / 2]).filter(([x, z]) => z > x)] }
                    : reach(b, dirs.get(b), b.a1, b.a2, no1))), apart);
                if (!got || (best && got.cost >= best.cost - 1e-6)) continue;
                const places = blocks.map((b, i) => ({ b, t: got.at[i], dir: dirs.get(b), o: gap })).filter(x => !up.has(x.b));
                let cost = got.cost, out = gap + deep1;
                if (row2.length) {
                    const o = gap + deep1 + size * 0.35, deep2 = Math.max(...row2.map(b => b.deep)), no2 = low(o, deep2);
                    let two = null;
                    for (const d2 of ways(row2)) {
                        const g = pack(row2.map(b => {
                            const p = got.at[blocks.indexOf(b)] + post / 2;
                            return reach(b, d2.get(b), p, p, no2);
                        }));
                        if (g && (!two || g.cost < two.cost - 1e-6)) two = { ...g, d2 };
                    }
                    if (!two) continue;
                    cost += two.cost;
                    out = o + deep2;
                    row2.forEach((b, i) => places.push({ b, t: two.at[i], dir: two.d2.get(b), o, up: got.at[blocks.indexOf(b)] + post / 2 }));
                    if (best && cost >= best.cost - 1e-6) continue;
                }
                best = { cost, out, places };
            }
            if (!best) return null;
            // each line down from its first tag: over what it feeds, beside
            // what stands between, off the others' lines, and where another
            // chain feeds the same columns, over its own if it has any
            const ups = best.places.filter(x => x.up !== undefined).map(x => x.up);
            for (const x of best.places.sort((a, b) => a.t - b.t)) {
                if (x.up !== undefined) continue;
                const lead = x.dir > 0 ? 0 : x.b.L - x.b.first;
                const x1 = Math.max(x.b.a1, x.t + lead + inset(x.b)), x2 = Math.min(x.b.a2, x.t + lead + x.b.first - inset(x.b));
                const others = blocks.filter(b => b !== x.b).map(b => [b.full[0], b.full[1]]);
                const mine = ups.map(u => [u - size * 0.45, u + size * 0.45]);
                const want = (x.b.a1 + x.b.a2) / 2;
                for (const taken of [[...between, ...mine, ...others], [...between, ...mine], mine, []]) {
                    const at = this._boxPowerClearAt(x.b.it, edge, want, Math.min(x1, x2), Math.max(x1, x2), taken);
                    if (at != null) { x.up = at; break; }
                }
                if (x.up === undefined) return null;
                ups.push(x.up);
            }
            return { edge, out: best.out, places: best.places.map(x => ({ it: x.b.it, t: x.t, dir: x.dir, o: x.o, up: x.up, span: x.b.full })) };
        };
        const one = tryWith(new Set());
        if (one) return one;
        for (let n = 1, tries = 0; n <= Math.max(1, blocks.length >> 1) && blocks.length > 1; n++) {
            let best = null;
            const pick = (at, some) => {
                if (some.length === n) {
                    if (tries++ > 120) return;
                    const got = tryWith(new Set(some));
                    if (got && (!best || got.out < best.out - 1e-6)) best = got;
                    return;
                }
                for (let i = at; i < blocks.length; i++) pick(i + 1, [...some, blocks[i]]);
            };
            pick(0, []);
            if (best) return best;
        }
        // (too many of them to try every way: the ones that go a row out
        // where each member's boxes keep to their own member, all at once)
        const parts = partOf ? [...new Set(list.map(partOf))] : [];
        if (parts.length > 1) {
            const rows = parts.map(p => this._boxPowerRow(list.filter(it => partOf(it) === p), edge, { seen, w: wallOf(p), size, feedsOn, gap, bars }));
            const out = rows.every(Boolean) ? rows.flatMap(r => r.places.filter(x => x.o > gap).map(x => x.it)) : [];
            // (two lines side by side with room for a tag over each)
            if (out.length) return tryWith(new Set(blocks.filter(b => out.includes(b.it))), size + pad - post);
        }
        return null;
    },

    // The lines along the walls' edges (`it.span`), one per chain, page
    // coordinates: a hair outside the edge, off the cabinets and the
    // selection outline. Where a chain feeds columns another's line runs
    // over, its own is cut back to the rest of them; where nothing is left
    // round its upright, it has none, and the upright meets the other's
    // line, which is the truth: both feed those columns. Then, with no
    // upright, a line along each screen a box feeds that its own does not
    // reach (`it.apart`), where that edge of it is open and no other line
    // runs (`it.spansApart`).
    _boxPowerSpans(list, { back, seen, wallOn, walls }) {
        const kept = [];
        const keyOf = (edge, w) => `${edge}|${Math.round({ top: w.y, bottom: w.y + w.h, left: w.x, right: w.x + w.w }[edge])}`;
        for (const it of list) {
            const s = it.span, w = wallOn(it, s.edge), trim = it.size * 0.1;
            const key = keyOf(s.edge, w);
            let a1 = s.a1 + trim, a2 = s.a2 - trim;
            for (const k of kept.filter(o => o.key === key)) {
                if (k.a2 <= a1 || k.a1 >= a2) continue;
                if (k.a1 - trim > s.up) a2 = Math.min(a2, k.a1 - 2 * trim);
                else if (k.a2 + trim < s.up) a1 = Math.max(a1, k.a2 + 2 * trim);
                else a2 = a1;
            }
            it.spanLine = null;
            if (a2 - a1 < it.size * 0.5) continue;
            kept.push({ key, a1, a2 });
            const o = it.size * BOX_SPAN_OFF;
            const r = back(s.edge, w, { a1, a2, o1: o, o2: o });
            it.spanLine = [r.x, r.y, r.x + r.w, r.y + r.h];
        }
        for (const it of list) {
            it.spansApart = [];
            const edge = it.span.edge, trim = it.size * 0.1, o = it.size * BOX_SPAN_OFF;
            for (const feeds of (it.apart && it.apart[edge]) || []) {
                const w = feeds[0].wall, key = keyOf(edge, w);
                let [a1, a2] = this._boxPowerTarget(feeds, edge, seen);
                a1 += trim;
                a2 -= trim;
                if (kept.some(k => k.key === key && k.a1 < a2 && k.a2 > a1)
                    || walls.some(r => { const q = seen(edge, w, r); return r !== w && q.a1 < a2 && q.a2 > a1 && q.o1 < 2 * o && q.o2 > 1; })) continue;
                kept.push({ key, a1, a2 });
                const r = back(edge, w, { a1, a2, o1: o, o2: o });
                it.spansApart.push([r.x, r.y, r.x + r.w, r.y + r.h]);
            }
        }
    },

    // A box at the end of a run, on the run's last panel (owner,
    // 2026-12-16): centered on it, inside the wall, in the lines that keep
    // it closest to the panel's own column. It covers its own run's last
    // arrow and nothing else: no disc, no cable or splitter tag, no screen
    // name or band, no other box, and no other run beyond a sliver of its
    // arrows. `it.on` is its page rect and `it.onPill` its pill; neither
    // where it has no such place, and it goes outside the wall as before.
    _boxPowerOnPanels(list, frameOf, avoid) {
        if (!list.length) return;
        const ink = this._boxPowerInk(frameOf);
        const names = avoid.filter(r => !r.wiring);
        const down = [];
        const over = (a, b, by) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > -by
            && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > -by;
        const through = ([x1, y1, x2, y2], r) => {
            let t0 = 0, t1 = 1;
            for (const [d, a, lo, hi] of [[x2 - x1, x1, r.x, r.x + r.w], [y2 - y1, y1, r.y, r.y + r.h]]) {
                if (Math.abs(d) < 1e-9) { if (a <= lo || a >= hi) return false; continue; }
                const p = [(lo - a) / d, (hi - a) / d].sort((m, n) => m - n);
                t0 = Math.max(t0, p[0]);
                t1 = Math.min(t1, p[1]);
            }
            return t1 > t0;
        };
        for (const it of list) {
            const at = it.f.rect(it.panel), cx = at.x + at.w / 2, cy = at.y + at.h / 2, rim = it.size * 0.07;
            const peers = (typeof this._groupDrawnMembers === 'function' && !this.boxPowerOnly
                ? this._groupDrawnMembers(it.layer) : []).map(l => frameOf(l).wall);
            const ws = [it.f.wall, ...peers];
            const x1 = Math.min(...ws.map(w => w.x)), x2 = Math.max(...ws.map(w => w.x + w.w));
            const y1 = Math.min(...ws.map(w => w.y)), y2 = Math.max(...ws.map(w => w.y + w.h));
            // its own run: the lines that lead to the panel
            const own = new Set();
            const tips = [[cx, cy]];
            while (tips.length) {
                const [x, y] = tips.pop();
                for (const l of ink.lines) {
                    if (own.has(l)) continue;
                    const [ax, ay, bx, by] = l.at;
                    const a = Math.abs(ax - x) < 1.5 && Math.abs(ay - y) < 1.5, b = Math.abs(bx - x) < 1.5 && Math.abs(by - y) < 1.5;
                    if (!a && !b) continue;
                    own.add(l);
                    tips.push(a ? [bx, by] : [ax, ay]);
                }
            }
            let best = null;
            for (const pill of it.onPanel) {
                const { w, h } = pill;
                if (w + 2 * rim > x2 - x1 || h + 2 * rim > y2 - y1) continue;
                const r = { x: Math.min(Math.max(cx - w / 2, x1 + rim), x2 - rim - w),
                            y: Math.min(Math.max(cy - h / 2, y1 + rim), y2 - rim - h), w, h };
                const clear = cx > r.x && cx < r.x + w && cy > r.y && cy < r.y + h
                    && !names.some(n => over(r, n, rim)) && !down.some(n => over(r, n, 3 * rim))
                    && !ink.pills.some(n => over(r, n, rim))
                    && !ink.discs.some(d => {
                        const qx = Math.max(r.x, Math.min(d.x, r.x + w)), qy = Math.max(r.y, Math.min(d.y, r.y + h));
                        return (qx - d.x) ** 2 + (qy - d.y) ** 2 < (d.r + rim) ** 2;
                    })
                    && !ink.lines.some(l => !own.has(l) && through(l.at, { x: r.x - l.w, y: r.y - l.w, w: w + 2 * l.w, h: h + 2 * l.w }));
                if (!clear) continue;
                const cost = Math.max(0, w - at.w) + Math.max(0, h - at.h) + pill.lines.length * it.size * 0.1;
                if (!best || cost < best.cost - 1e-6) best = { cost, r, pill };
            }
            if (!best) continue;
            it.on = best.r;
            it.onPill = best.pill;
            down.push(best.r);
        }
    },

    // What the circuits draw on the walls this frame, in page coordinates:
    // { discs: [{ x, y, r }], pills: [rect], lines: [{ at: [x1, y1, x2, y2],
    // w }] }, off the tags' plan (_planGroupTags), which holds every pass.
    _boxPowerInk(frameOf) {
        const out = { discs: [], pills: [], lines: [] };
        for (const plan of (this._groupTagPlan || new Map()).values()) {
            const { job, placed } = plan;
            if (!job || !job.runs) continue;
            const f = frameOf(job.layer), at = job.cross ? f.over : f.at;
            const page = (p) => { const q = job.F.fromU(p.x, p.y); return at(q.x, q.y); };
            const rect = (r) => {
                const a = page(r), z = page({ x: r.x + r.w, y: r.y + r.h });
                return { x: Math.min(a.x, z.x), y: Math.min(a.y, z.y), w: Math.abs(z.x - a.x), h: Math.abs(z.y - a.y) };
            };
            job.discs.forEach(d => out.discs.push({ ...page(d), r: d.r }));
            out.pills.push(...job.fixed.map(rect), ...placed.flatMap(p => [p.tag, p.pill]).filter(Boolean).map(p => rect(p.rect)));
            for (const [x1, y1, x2, y2] of job.runs) {
                const a = at(x1, y1), b = at(x2, y2);
                out.lines.push({ at: [a.x, a.y, b.x, b.y], w: job.lineW });
            }
        }
        return out;
    },

    // Which box tags go on two lines (_planBoxPower): a Set of its items.
    // `layOut(form)` lays them all out and says how each one came out: its
    // edge, its rows, how far off the wall it stands (`off`) and reaches
    // (`out`), and whether a line had to cross a tag (`loose`). Only where the cables written on the tags made
    // that worse than it is without them are tags wrapped: the ones it
    // happened to, then the others with a cable along the same edges; and
    // only where fewer lines cross or the tags end up closer in all told.
    _boxPowerWraps(items, layOut) {
        const none = new Set();
        const can = items.filter(it => it.forms.two.some((q, i) => q.lines.length > it.forms.one[i].lines.length));
        if (!can.length) return none;
        const one = layOut(() => 'one');
        // the same tags in the same places were looked at before
        const round = (r) => [r.x, r.y, r.w, r.h].map(Math.round);
        const key = JSON.stringify(items.map(it => [it.size, round(it.f.wall), it.pills.map(q => [q.text, Math.round(q.w)]),
                                                    it.rects.map(round)]));
        const memo = this._boxWrapMemo;
        if (memo && memo.key === key) return new Set(memo.at.map(i => items[i]));
        const bare = layOut(() => 'bare');
        const pushed = items.filter(it => {
            const a = one.get(it), b = bare.get(it);
            return a.loose || a.rows > b.rows || a.off > b.off + it.size * 0.5 || a.edge !== b.edge;
        });
        const score = (came) => {
            const all = [...came.values()];
            return { loose: all.filter(c => c.loose).length, out: all.reduce((n, c) => n + c.out, 0) };
        };
        const size = Math.max(...items.map(it => it.size));
        const closer = (a, b) => a.loose < b.loose || (a.loose === b.loose && a.out < b.out - size * 0.5);
        const edges = new Set(pushed.map(it => one.get(it).edge));
        let best = none, least = score(one);
        if (pushed.length) {
            for (const set of [can.filter(it => pushed.includes(it)), can.filter(it => edges.has(one.get(it).edge))]) {
                const got = score(layOut(it => (set.includes(it) ? 'two' : 'one')));
                if (closer(got, least)) { best = new Set(set); least = got; }
            }
            // and one line again for each that does not need two
            for (const it of [...best]) {
                const less = new Set([...best].filter(o => o !== it));
                const got = score(layOut(o => (less.has(o) ? 'two' : 'one')));
                if (!closer(least, got)) { best = less; least = got; }
            }
        }
        this._boxWrapMemo = { key, at: [...best].map(it => items.indexOf(it)) };
        return best;
    },

    // What the box tags keep off besides the cabinets and each other: the
    // page rects of every screen name and the lines under it, and every
    // multi band with its bracket - drawn onto a scratch context that only
    // notes where the ink goes, the same whatever stages this render
    // paints. A screen no bigger than its own lettering has its circuits'
    // discs and tags noted too, marked `wiring`; on any other they stay on
    // the cabinets, but for a tag over its port at the wall's edge, noted
    // where it reaches past it (_tagRoomOf).
    _boxPowerAvoid(layers, inFrame) {
        if (typeof inFrame !== 'function') return [];
        const out = [];
        const c = document.createElement('canvas');
        c.width = 1;
        c.height = 1;
        const cx = c.getContext('2d');
        const note = (pts) => {
            const m = cx.getTransform();
            const xs = pts.map(([x, y]) => m.a * x + m.c * y + m.e), ys = pts.map(([x, y]) => m.b * x + m.d * y + m.f);
            if (![...xs, ...ys].every(Number.isFinite)) return null;
            const x = Math.min(...xs), y = Math.min(...ys);
            return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
        };
        const box = (x, y, w, h) => note([[x, y], [x + w, y], [x, y + h], [x + w, y + h]]);
        let wiring = false;
        const keep = (r) => { if (r) out.push(wiring ? { ...r, wiring } : r); };
        let path = [];
        const ink = () => {
            const p = path.filter(Boolean);
            if (!p.length) return;
            const x = Math.min(...p.map(r => r.x)), y = Math.min(...p.map(r => r.y));
            keep({ x, y, w: Math.max(...p.map(r => r.x + r.w)) - x, h: Math.max(...p.map(r => r.y + r.h)) - y });
        };
        Object.assign(cx, {
            fillRect: (x, y, w, h) => keep(box(x, y, w, h)),
            strokeRect: (x, y, w, h) => keep(box(x, y, w, h)),
            fillText: (t, x, y) => {
                const k = cx.measureText(String(t));
                const left = k.actualBoundingBoxLeft || 0, up = k.actualBoundingBoxAscent || 0;
                keep(box(x - left, y - up, left + (k.actualBoundingBoxRight || k.width),
                         up + (k.actualBoundingBoxDescent || 0)));
            },
            strokeText: () => {},
            drawImage: () => {},
            clip: () => {},
            beginPath: () => { path = []; },
            moveTo: (x, y) => { path.push(note([[x, y]])); },
            lineTo: (x, y) => { path.push(note([[x, y]])); },
            rect: (x, y, w, h) => { path.push(box(x, y, w, h)); },
            roundRect: (x, y, w, h) => { path.push(box(x, y, w, h)); },
            arc: (x, y, r) => { path.push(box(x - r, y - r, 2 * r, 2 * r)); },
            fill: ink,
            stroke: ink,
        });
        const R = Object.getPrototypeOf(this);
        const held = ['ctx', 'labelProbe', '_labelProbeRadii', '_rlFrame', '_crossMemberOwners', '_deferredMemberLabels',
                      'renderStages'];
        const saved = held.map(k => [k, this[k]]);
        try {
            this.ctx = cx;
            this.labelProbe = null;
            this._labelProbeRadii = null;
            this._rlFrame = null;
            this._crossMemberOwners = [];
            this._deferredMemberLabels = [];
            this.renderStages = null;
            for (const l of layers) {
                const b = this.getLayerBounds(l);
                inFrame(l, null, () => {
                    if (l.showSocaBrackets === true) R.renderSocaBrackets.call(this, l);
                    wiring = true;
                    const small = Math.min(b.width, b.height) < 6 * (l.powerLabelSize || 14);
                    const from = out.length;
                    if (small || l.showPowerCableTags === true || l.showPowerCircuitAmps === true) R.renderPowerArrows.call(this, l);
                    wiring = false;
                    if (!small) {
                        const w = this._boxPageFrame(l).wall;
                        out.push(...out.splice(from).filter(r => r.x < w.x - 1 || r.x + r.w > w.x + w.w + 1));
                    }
                    R.renderLayerLabels.call(this, l);
                });
            }
        } finally {
            saved.forEach(([k, v]) => { this[k] = v; });
        }
        return out;
    },

    // One screen's tags off the frame's plan, drawn on the page (render()
    // calls it outside every screen's own frame). `pass`: 'feeds' the lines
    // from the cabinets and down to the walls, 'boxes' the pills and their
    // links, over every circuit.
    renderBoxPower(layer, pass = 'boxes') {
        const plan = this._boxPowerPlan;
        if (!this.exportMode && this._boxPowerHitsSeq !== (this._renderSeq || 0)) {
            this._boxPowerHits = [];
            this._boxPowerHitsSeq = this._renderSeq || 0;
        }
        const mine = plan ? plan.items.filter(it => it.layer === layer) : [];
        if (!mine.length) return;
        const app = window.app;
        const feeds = pass === 'feeds';
        // gold: a chain past its rating (its links) and the box a warning
        // names (its pill: the chain's head, or an XD past its own thru)
        const checks = app.boxPowerChainChecks() || [];
        const over = new Set(checks.map(w => w.head.box.id));
        const overBox = new Set(checks.map(w => (w.box || w.head).box.id));
        const rimColor = '#2fb3a3';
        const drawn = [];
        let inv = null;
        try { inv = plan.base ? plan.base.inverse() : null; } catch (_) { inv = null; }
        this.ctx.save();
        for (const it of mine) {
            const { p, size, rects } = it;
            const line = ([x1, y1, x2, y2]) => {
                this.ctx.beginPath();
                this.ctx.moveTo(x1, y1);
                this.ctx.lineTo(x2, y2);
                this.ctx.stroke();
            };
            const teal = this.printerMode ? PRINTER_INK : (over.has(p.head.box.id) ? '#c8963a' : rimColor);
            if (feeds) {
                // a box at a circuit's start is on the circuit's own color;
                // a free circuit's, and the chain off a box on its panel,
                // on the tags'
                const own = !it.free && !it.on;
                this.ctx.lineWidth = own ? Math.max(1.5, (layer.powerLineWidth || 8) * 0.35) : Math.max(1.5, size * 0.12);
                this.ctx.strokeStyle = !own || this.printerMode ? teal
                    : this._ink(this.getPowerCircuitColor(p.layer, Number(p.at.circuit)) || rimColor);
                if (it.feed) line(it.feed);
                this.ctx.strokeStyle = this.printerMode ? PRINTER_INK : rimColor;
                this.ctx.lineWidth = Math.max(2, size * 0.17);
                [it.spanLine, ...(it.spansApart || [])].filter(Boolean).forEach(line);
                continue;
            }
            // the chain's TRUE1 links, pill edge to pill edge (the one off a
            // box on its panel is its line outside, drawn with the feeds)
            this.ctx.lineWidth = Math.max(1.5, size * 0.12);
            this.ctx.strokeStyle = teal;
            it.links = rects.slice(it.on ? 2 : 1).map((z, i) => this._boxPowerLink(rects[i + (it.on ? 1 : 0)], z));
            it.links.forEach(line);
            it.pills.forEach((q, i) => {
                const { x, y, w, h } = rects[i];
                this.ctx.beginPath();
                if (this.ctx.roundRect) this.ctx.roundRect(x, y, w, h, size * 0.5);
                else this.ctx.rect(x, y, w, h);
                this.ctx.fillStyle = this.printerMode ? '#ffffff' : '#10202a';
                this.ctx.fill();
                this.ctx.lineWidth = Math.max(1.5, size * 0.14);
                // gold: past its TRUE1 thru's rating (boxPowerChainChecks)
                this.ctx.strokeStyle = this.printerMode ? PRINTER_INK : (overBox.has(q.boxId) ? '#c8963a' : rimColor);
                this.ctx.stroke();
                this.ctx.fillStyle = this.printerMode ? PRINTER_INK : '#ffffff';
                this.ctx.font = it.font;
                this.ctx.textAlign = 'center';
                this.ctx.textBaseline = 'middle';
                const say = (cx, cy) => q.lines.forEach((line, n) =>
                    this._fillText(line, cx, cy + (n - (q.lines.length - 1) / 2) * size * q.lead));
                if (it.f.rot) {
                    this.ctx.save();
                    this.ctx.translate(x + w / 2, y + h / 2);
                    this.ctx.rotate(it.f.rot);
                    say(0, 0);
                    this.ctx.restore();
                } else say(x + w / 2, y + h / 2);
                if (typeof this._noteLabelBox === 'function') this._noteLabelBox('box', q.text, x, y, w, h, { lines: q.lines });
                if (!this.exportMode && inv) this._boxPowerHits.push({ boxId: q.boxId, x, y, w, h, inv });
            });
            drawn.push({ boxes: p.chain.map(e => e.box.id), at: p.at.kind,
                         circuit: p.layer ? p.at.circuit : null, edge: it.edge,
                         wiring: it.wiring ? it.wiring.tag : null,
                         ...(it.pills.some(q => q.length) ? { cables: it.pills.map(q => q.length) } : {}),
                         over: p.chain.filter(e => overBox.has(e.box.id)).map(e => e.box.id) });
        }
        this.ctx.restore();
        // what this redraw drew, logged when it changes (never per frame)
        if (!feeds && !this.exportMode && typeof app._boxPowerLogDrawn === 'function') app._boxPowerLogDrawn(layer.id, drawn);
    },

    // The line between two pills of a chain: side to side in a row, or
    // across the fold where the chain turns back, down the width they share.
    _boxPowerLink(a, z) {
        const share = (p, q, r, s) => [Math.max(p, r), Math.min(p + q, r + s)];
        const [y1, y2] = share(a.y, a.h, z.y, z.h);
        if (y2 - y1 > Math.min(a.h, z.h) / 2) {
            const y = (y1 + y2) / 2;
            return z.x > a.x ? [a.x + a.w, y, z.x, y] : [a.x, y, z.x + z.w, y];
        }
        const [x1, x2] = share(a.x, a.w, z.x, z.w);
        const x = (x1 + x2) / 2;
        return z.y > a.y ? [x, a.y + a.h, x, z.y] : [x, a.y, x, z.y + z.h];
    },

    renderPowerErrorOverlay(layer) {
        if (!layer._powerError) return;
        const err = layer._powerError;
        if (this._rlFrame) this._rlError(`power:${layer.id}`, `${layer.name || 'Screen'} (#${layer.id}): ${lrdI18n.english(() => err.message) || 'power error'}`);
        // Same as renderCapacityErrorOverlay: this is called from the third
        // render pass outside the per-layer translate, so we need the layer's
        // active-view bounds (show offset already baked in), using raw
        // processor bounds parks the badge at the wrong screen position when
        // the layer is moved in Show Look.
        const bounds = this.getLayerBoundsInActiveView(layer);
        const layerCenterX = bounds.x + (bounds.width / 2);
        const layerCenterY = bounds.y + (bounds.height / 2);
        const layerWidth = bounds.width;
        const layerHeight = bounds.height;

        this.ctx.fillStyle = 'rgba(255, 0, 0, 0.5)';
        this.ctx.fillRect(bounds.x, bounds.y, layerWidth, layerHeight);

        const titleText = err.message || _t('POWER ERROR');
        this.ctx.font = `bold 42px ${projectFontFamily()}`;
        const titleWidth = this.ctx.measureText(titleText).width;
        const textBoxWidth = titleWidth + 40;
        const textBoxHeight = 90;

        this.ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
        this.ctx.fillRect(
            layerCenterX - textBoxWidth / 2,
            layerCenterY - textBoxHeight / 2,
            textBoxWidth,
            textBoxHeight
        );
        this.ctx.strokeStyle = '#FF0000';
        this.ctx.lineWidth = 3;
        this.ctx.strokeRect(
            layerCenterX - textBoxWidth / 2,
            layerCenterY - textBoxHeight / 2,
            textBoxWidth,
            textBoxHeight
        );

        this.ctx.fillStyle = '#FF4444';
        this.ctx.font = `bold 42px ${projectFontFamily()}`;
        this.ctx.textAlign = 'center';
        this.ctx.textBaseline = 'middle';
        this._fillText(titleText, layerCenterX, layerCenterY);
    },
    
    renderPower(panel, layer) {
        // If panel is hidden, render as ghost outline only - scales with zoom
        if (panel.hidden) {
            if (!this._stageOn('Borders')) return;
            this._svgGroup('Borders', layer);
            this.ctx.strokeStyle = this.printerMode ? 'rgba(0, 0, 0, 0.3)' : 'rgba(255, 255, 255, 0.3)';
            this.ctx.lineWidth = 1;
            this.ctx.setLineDash([5, 5]);
            this.ctx.strokeRect(panel.x, panel.y, panel.width, panel.height);
            this.ctx.setLineDash([]);
            return;
        }

        const paintFill = this._stageOn('Panels');
        let fillHex = null;
        // The printer page has no color to code with: the cabinets stay
        // gray and the circuits are told apart by their dashes.
        if (layer.powerColorCodedView && !layer._powerError && !this.printerMode) {
            // v0.11.0: the circuit tinting this cabinet is usually one of this
            // layer's own, but a group peer's circuit can have claimed it - and
            // then the COLOR is the peer's, because the palette and the circuit
            // number both belong to the layer that owns the circuit. Without
            // this a cross-member circuit tinted only the half of itself that
            // happened to sit on the layer being drawn.
            const hit = this._powerCircuitForPanel(layer, panel);
            if (hit && hit.circuitNum) {
                fillHex = this.getPowerCircuitColor(hit.owner, hit.circuitNum);
            }
        }

        if (!paintFill) {
            // The Borders stage of the Elements export: no fill at all.
        } else if (fillHex) {
            // Circuit color-coded view: keep the flat circuit color readable
            // (no gradient on top).
            this.ctx.fillStyle = fillHex;
            this.ctx.fillRect(panel.x, panel.y, panel.width, panel.height);
        } else if (!layer.transparentFill) {
            // Base cabinet fill: checkerboard / palette, same as Pixel Map,
            // with the gradient overlay on top (below borders and circuit
            // lines). These used to hard-code the plain checkerboard, so
            // gradients, palette modes, and Transparent (no fill) were all
            // ignored on the Power view. Circuit color-coding above is data,
            // not decoration, so it still paints on a transparent screen.
            this.ctx.fillStyle = this._panelBaseFill(panel, layer);
            this.ctx.fillRect(panel.x, panel.y, panel.width, panel.height);
            this._applyGradientOverlay(panel, layer);
        }

        if (layer.show_panel_borders && this._stageOn('Borders')) {
            this._svgGroup('Borders', layer);
            const bw = Math.max(1, Number(layer.panel_border_width) || 2);
            this.ctx.strokeStyle = this.getLayerBorderColor(layer, 'power');
            this.ctx.lineWidth = bw;
            const inset = bw / 2;
            this.ctx.strokeRect(panel.x + inset, panel.y + inset, panel.width - bw, panel.height - bw);
        }
    },
});
