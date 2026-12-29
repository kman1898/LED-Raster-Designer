// v0.8.8.x: build a canvas-text font shorthand using the project-wide font
// (preferences.font, defaults to Arial). Use this in place of hardcoded
// 'Arial' literals so the user's chosen font drives every on-canvas label.
function projectFontFamily() {
    return ((window.app && typeof window.app.getProjectFont === 'function')
        ? window.app.getProjectFont() : 'Arial') + paperFontList();
}

// The Japanese, Chinese and Korean faces while a picture for paper is drawn
// (paper-fonts.js), at the end of whatever font a label asks for; '' on
// screen, and on paper without such text.
function paperFontList() {
    return window.lrdPaperFonts ? window.lrdPaperFonts.list() : '';
}

// The cable tags' two families (2026-09-06): power's gold on near-black
// (.cl .tag of cables-mock.html) and the data side's blue on dark (.snake
// .tag of snake-mock.html). One drawer, drawCableTag, takes either.
const POWER_CABLE_TAG_COLORS = { fill: '#1c1c1c', rim: '#c8a04a', ink: '#f0d48a' };
// The gang (2fer / 3fer) tag on the wall: the tray's gang chip, drawn -
// dark pill, white text, gray rim - so it never reads as a label disc.
const NFER_TAG_COLORS = { fill: '#2e2e2e', ink: '#ffffff', rim: '#9aa4b2' };
const DATA_CABLE_TAG_COLORS = { fill: '#10202c', rim: '#8fd0ff', ink: '#cfeaff' };

// The PRINTER palette (binder-mock.html, the "Printer" page): every color
// the power and data passes pick goes through it when printerMode is on -
// cabinets in two grays, every run black and told apart by a dash pattern
// per circuit / port (eleven, cycled), label discs white with black text
// and a black rim, tags white with a black rim, brackets black. ONE flag,
// read where a color is chosen; there is no second drawer.
const PRINTER_INK = '#111111';
const PRINTER_GREYS = ['#d6d6d6', '#e9e9e9'];
const PRINTER_BORDER = '#999999';
const PRINTER_TAG_COLORS = { fill: '#ffffff', rim: '#111111', ink: '#111111' };
// Dash patterns in units of the run's line width; [] is solid.
// The stages a view is drawn in, named the way a Photoshop user reads them,
// top to bottom of the layer stack. The PSD "Elements" export renders each
// one alone (CanvasRenderer.renderStages) and files it as its own layer.
//   Panels        the cabinet fills: checkerboard, palette, gradient, circuit tint
//   Borders       the cabinet borders and the dashed ghost of a hidden cabinet
//   Test pattern  the circle with an X
//   Cabinet IDs   the cabinet numbers (Cabinet ID view)
//   Data          the port runs, arrows and port labels (Data view)
//   Power         the circuits, circuit labels, 2fer brackets and cable tags
//   Screen name   the name plate, sizes, info bar and corner offsets
//   Image         the image layers
//   Text          the text layers
//   Canvas outline the canvas's dashed outline (drawn only when asked for)
//   Background    the solid backdrop (only when the export is not transparent)
const RENDER_STAGES = ['Screen name', 'Power', 'Data', 'Cabinet IDs', 'Test pattern',
    'Borders', 'Panels', 'Image', 'Text', 'Canvas outline', 'Background'];

const PRINTER_DASHES = [
    [], [3, 2], [1.2, 1.5], [5, 2, 1, 2], [2, 1], [6, 2],
    [1, 1], [4, 1, 1, 1], [3, 3], [2, 3], [5, 1],
];

class CanvasRenderer {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        this.ctx = this.canvas.getContext('2d');
        // The page's own canvas. An offscreen pass (a 3D texture, an export,
        // a binder sheet) swaps another in for its render and always draws;
        // only a redraw of this one is ever gathered (batchRender).
        this._mainCanvas = this.canvas;
        this.zoom = 1.0;
        this.panX = 100;
        this.panY = 100;
        // The view as it was built. Nothing but a person (or a guide, or a
        // test's seed) moves it before the opening fit, so the fit can tell
        // from this whether it has been moved at any time since (app-core
        // loadProject).
        this.openingView = this.viewKey();
        this.isDragging = false;
        this.isDraggingLayer = false;
        this.isDraggingScreenName = false;
        // The 'both' name display's group headline drag (see _groupNameMode).
        this.isDraggingGroupName = false;
        this._dragGroupNameGroup = null;
        this.isSelectingPanels = false;
        this.isSelectingLayers = false;
        this.selectionRect = null;
        this.layerSelectionRect = null;
        this.magneticSnap = true; // Magnetic snapping enabled by default
        this.spacePressed = false;
        // Slice 6: rasterWidth/Height (and pixel/show variants) are now
        // accessor properties that read from the *active canvas* (or, during
        // the per-canvas render loop, from `_activeRenderCanvas`, set by
        // render() so each canvas's panels clip against ITS own raster, not
        // the active canvas's). Backing fields below are the legacy
        // single-canvas fallback used only when the project has no canvases
        // array (extremely old / pre-Slice-1 projects).
        this._fallbackPixelRasterWidth = 1920;
        this._fallbackPixelRasterHeight = 1080;
        this._fallbackShowRasterWidth = 1920;
        this._fallbackShowRasterHeight = 1080;
        this._activeRenderCanvas = null;
        // The LABEL REGISTRY (2026-09-09). A screen map reaches a binder
        // sheet as ONE BITMAP: its band pills, its own L ruler, its label
        // discs, its cable tags and its gang tags are pixels inside that
        // image, not ops in the binder's display list, so no audit of the
        // sheet's ops can see the map writing on top of itself. Set this
        // to [] for ONE render (the same one-flag-for-one-render shape
        // hideScreenNames and printerMode use) and every piece of
        // lettering, every pill and the wall's own edges land in it as
        // { kind, text, x, y, w, h } in the bitmap's own pixels; leave it
        // null and the whole registry costs one null test per label.
        this.labelProbe = null;
        this._labelProbeRadii = null;
        // a binder wiring sheet's map: its cable tags noted, not painted - the
        // sheet paints them after its runs (app-binder-wiring.js _bwPaintMap)
        this.binderTagsLater = false;
        // How far past a wall its cable tags may reach on a binder's map
        // sheet, a rect in the canvas's own frame: { x1, y1, x2, y2 }
        // (app-binder.js _bTagRoom, canvas-power.js _tagRoomOf). Null in
        // every other drawing.
        this.tagRoom = null;
        this.showGrid = true;
        this.viewMode = 'pixel-map'; // Default view mode
        this.exportMode = false; // When true, hides grid and raster boundary for clean export
        // Binder pages (app-binder.js) name the screen in the page header
        // and want no name plate over the runs: they set this for the one
        // render and clear it after. The ordinary export leaves it false.
        this.hideScreenNames = false;
        // The binder's printer page: grays, black runs with a dash per
        // circuit, white discs - see PRINTER_* above and _ink / _runDash.
        this.printerMode = false;
        this.exportTransparentBg = false; // When true, export renders with transparent background
        // The PSD "Elements" export renders a view once per stage - the
        // cabinet fills, the borders, the arrows, the labels - each on its
        // own transparent canvas, and files each as its own layer. null (the
        // only value outside that export) paints everything, exactly as it
        // always has. A Set of stage names paints those stages ONLY; nothing
        // else about the render changes. The names are the layer names a
        // Photoshop user reads, see RENDER_STAGES.
        this.renderStages = null;
        // True for a render that paints writing alone, to be laid over a
        // picture that has the images and text layers on it already (the
        // binder's name plates, app-binder.js _bPlatePass): what lies over
        // the writing is cut out of it, in its own shape and strength.
        this.knockOutOverlays = false;
        // The PNG of one screen (app-screen-png.js): { layer, turn, peers,
        // offs, corners }, set for that one render and null outside it. The
        // pass still plans every screen, so the ports, circuits and tags are
        // the tab's own, but paints this one alone, turned back upright
        // (_soloMuted, _soloTurn).
        this.soloScreen = null;

        // Label display settings
        this.showLabelName = true;
        this.showLabelSizePx = false;
        this.showLabelSizeM = false;
        this.showLabelSizeFt = false;
        this.showLabelInfo = false;
        this.labelsColor = '#ffffff';
        this.labelsFontSize = 30;
        
        // Offset display settings
        this.showOffsetTL = false;
        this.showOffsetTR = false;
        this.showOffsetBL = false;
        this.showOffsetBR = false;

        // Slice 6: install raster getters/setters that route to the active
        // canvas. Done in the constructor so every CanvasRenderer instance
        // gets them on its own object (cannot be on the prototype because
        // they shadow plain assignments).
        this._installRasterAccessors();

        this.setupCanvas();
        this.setupEventListeners();
    }

    /**
     * Slice 6 (multi-canvas v0.8): rasterWidth / rasterHeight and the
     * pixel/show variants used to be plain instance fields. They are now
     * computed from the active canvas (or the canvas currently being rendered
     * in the per-canvas loop). Reads return the right value for the current
     * view tab; writes route to the active canvas via the project model so
     * the toolbar Raster: W x H field edits the active canvas's raster.
     *
     * Fallback behavior (no canvases array, legacy / pre-Slice-1 project):
     * read/write the _fallback* backing fields. Single-canvas behavior is
     * preserved exactly.
     */
    _installRasterAccessors() {
        const self = this;
        const active = () => {
            const proj = (window.app && window.app.project) || null;
            if (!proj || !Array.isArray(proj.canvases) || proj.canvases.length === 0) return null;
            // Per-canvas render loop sets _activeRenderCanvas so each canvas's
            // panels clip against ITS OWN raster, not the active canvas's.
            if (self._activeRenderCanvas) return self._activeRenderCanvas;
            return proj.canvases.find(c => c.id === proj.active_canvas_id) || proj.canvases[0];
        };
        const isShow = () => self.isShowLookView();
        const def = (name, read, write) => Object.defineProperty(self, name, {
            configurable: true,
            enumerable: true,
            get: read,
            set: write,
        });
        def('pixelRasterWidth',
            () => { const c = active(); return c ? (Number(c.raster_width) || 0) : self._fallbackPixelRasterWidth; },
            (v) => { const c = active(); if (c) c.raster_width = Number(v) || 0; else self._fallbackPixelRasterWidth = Number(v) || 0; });
        def('pixelRasterHeight',
            () => { const c = active(); return c ? (Number(c.raster_height) || 0) : self._fallbackPixelRasterHeight; },
            (v) => { const c = active(); if (c) c.raster_height = Number(v) || 0; else self._fallbackPixelRasterHeight = Number(v) || 0; });
        def('showRasterWidth',
            () => { const c = active(); return c ? (Number(c.show_raster_width) || Number(c.raster_width) || 0) : self._fallbackShowRasterWidth; },
            (v) => { const c = active(); if (c) c.show_raster_width = Number(v) || 0; else self._fallbackShowRasterWidth = Number(v) || 0; });
        def('showRasterHeight',
            () => { const c = active(); return c ? (Number(c.show_raster_height) || Number(c.raster_height) || 0) : self._fallbackShowRasterHeight; },
            (v) => { const c = active(); if (c) c.show_raster_height = Number(v) || 0; else self._fallbackShowRasterHeight = Number(v) || 0; });
        def('rasterWidth',
            () => isShow() ? self.showRasterWidth : self.pixelRasterWidth,
            (v) => { if (isShow()) self.showRasterWidth = v; else self.pixelRasterWidth = v; });
        def('rasterHeight',
            () => isShow() ? self.showRasterHeight : self.pixelRasterHeight,
            (v) => { if (isShow()) self.showRasterHeight = v; else self.pixelRasterHeight = v; });
    }
    
    // Sizes the backing store to the wrapper and redraws. With
    // { ifResized: true } it does nothing when the size is already right:
    // the picture on the canvas is current (every change redraws), and only
    // a new size clears it. Returns whether it resized.
    setupCanvas(opts) {
        const wrapper = this.canvas.parentElement;
        const w = wrapper.clientWidth, h = wrapper.clientHeight;
        if (opts && opts.ifResized === true
                && this.canvas.width === w && this.canvas.height === h) {
            return false;
        }
        this.canvas.width = w;
        this.canvas.height = h;
        this.render();
        return true;
    }

    // ---- several redraws in a row are one (render coalescing) ----------
    //
    // A gesture used to draw the wall several times over: a tab switch
    // four times (the switch, then three re-measures), a checkbox up to
    // four. Two ways to ask for one redraw instead:
    //
    // batchRender(fn): inside fn, render() of the page's canvas only notes
    // that a redraw is wanted; ONE redraw is drawn, synchronously, as the
    // outermost batch ends. The picture is never a frame late, and code
    // after the batch reads the canvas as drawn.
    //
    // requestRender(): a redraw before this task's script is done - drawn
    // by the next render() call if one comes (it draws everything up to
    // then), else on a microtask, still before the frame is painted.
    batchRender(fn) {
        this._renderBatchDepth = (this._renderBatchDepth || 0) + 1;
        try {
            return fn();
        } finally {
            this._renderBatchDepth -= 1;
            if (this._renderBatchDepth === 0 && this._renderBatchWanted) {
                this._renderBatchWanted = false;
                this.render();
            }
        }
    }

    requestRender() {
        if (this._renderSoon) return;
        this._renderSoon = true;
        queueMicrotask(() => {
            if (!this._renderSoon) return;
            this._renderSoon = false;
            this.render();
        });
    }

    // True when this render() is a redraw of the page's canvas that a batch
    // gathers (see batchRender); it is noted, and drawn as the batch ends.
    _renderGathered() {
        if (this.exportMode || this._idmPass || this.canvas !== this._mainCanvas) return false;
        // whatever draws now draws everything a requestRender wanted
        this._renderSoon = false;
        if (!(this._renderBatchDepth > 0)) return false;
        this._renderBatchWanted = true;
        return true;
    }
    
    setupEventListeners() {
        this.canvas.addEventListener('mousedown', this.handleMouseDown.bind(this));
        this.canvas.addEventListener('mousemove', this.handleMouseMove.bind(this));
        // mouseup listens on the WINDOW, not the canvas. A drag that starts
        // on the canvas routinely ends over the sidebar, a toolbar, or
        // outside the browser window entirely; a canvas-scoped listener
        // never heard that release, so whichever flag the mousedown had
        // armed (space/middle pan, shift layer drag, shift screen-name
        // drag, alt paint, canvas drag, the marquees) stayed latched, and
        // the next time the cursor crossed the raster mousemove resumed the
        // drag with no button held. Every branch of handleMouseUp is gated
        // on state only a canvas mousedown can set, so hearing every
        // release in the document is safe: with nothing in flight it falls
        // straight through. This also retires the old window-level
        // "clear stuck selection box" fallback, which knew how to CANCEL
        // the two marquee flags but nothing else - the full finalizer now
        // runs for off-canvas releases, so a marquee released past the
        // edge commits exactly like one released on the canvas.
        window.addEventListener('mouseup', this.handleMouseUp.bind(this));
        this.canvas.addEventListener('wheel', this.handleWheel.bind(this));
        this.canvas.addEventListener('contextmenu', this.handleContextMenu.bind(this));
        // Custom on the Header/Footer tab: the see-through bar under the
        // mouse goes when the mouse leaves the canvas.
        this.canvas.addEventListener('mouseleave', () => { if (typeof this._riggingHover === 'function') this._riggingHover(null); });
        document.addEventListener('keydown', this.handleKeyDown.bind(this));
        document.addEventListener('keyup', this.handleKeyUp.bind(this));
        // Focus loss (cmd-tab, window switch, tab hide) delivers the
        // matching keyup/mouseup to some OTHER app, never to us - see
        // _releaseTransientInput.
        window.addEventListener('blur', () => this._releaseTransientInput());
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this._releaseTransientInput();
        });
        window.addEventListener('resize', () => this.setupCanvas());
    }

    snap(value) {
        return this.exportMode ? Math.round(value) : value;
    }

    snapRect(x, y, width, height) {
        if (!this.exportMode) {
            return { x, y, width, height };
        }
        return {
            x: Math.round(x),
            y: Math.round(y),
            width: Math.round(width),
            height: Math.round(height)
        };
    }

    /**
     * Returns true when the current view uses the Show Look position
     * (showOffsetX/Y) instead of the processor position (offset_x/y).
     * Show Look itself, plus Data Flow and Power, all render at the
     * real-world stage layout per the Show Look feature spec.
     */
    isShowLookView(mode = this.viewMode) {
        // 3D stands the screens Show Look shows (app-stage3d.js), so the
        // Screens list and the totals group by the Show Look canvas there.
        if (mode === 'show-look' || mode === 'data-flow' || mode === 'power' || mode === 'rigging' || mode === '3d') return true;
        // Cabinet ID and the IDM Locator with Match Show Look checked lay the screens out
        // the way Show Look does, their places and their turns (owner,
        // 2026-12-05: "so nothing overlaps"); on Pixel Map, as the Pixel Map.
        if (mode === 'cabinet-id' || mode === 'idm' || (mode === 'pixel-map' && this._idmPass)) {
            return this._turnSource(mode) === 'hung';
        }
        return false;
    }

    /**
     * True when the active view is one of the wiring views (Data Flow /
     * Power) AND the project's perspective for that view is 'back'. In that
     * case render() horizontally mirrors the canvas around the right edge
     * of the raster so techs working behind the wall see the layout from
     * their perspective. Labels are un-mirrored at draw time via _fillText
     * / _strokeText so they stay readable.
     */
    isMirroredView() {
        // v0.8.6: perspective is fully per-canvas. The legacy global-mirror
        // path is gone (each canvas applies its own mirror inside the render
        // loop). This now answers "is ANY visible canvas mirrored in the
        // current view", used to gate the BACK VIEW badge layer and to
        // short-circuit hit-test unmirror when nothing is mirrored.
        if (this.viewMode !== 'data-flow' && this.viewMode !== 'power' && this.viewMode !== 'rigging') return false;
        if (!window.app || !window.app.project) return false;
        const proj = window.app.project;
        const arr = Array.isArray(proj.canvases) ? proj.canvases : [];
        if (arr.length === 0) {
            // Pre-Slice-1 legacy projects: read project-root field.
            const key = { 'data-flow': 'data_flow_perspective', power: 'power_perspective',
                          rigging: 'rigging_perspective' }[this.viewMode];
            return proj[key] === 'back';
        }
        return arr.some(c => c && c.visible !== false && this._isCanvasMirrored(c));
    }

    /**
     * v0.8.6: per-canvas perspective check. Each canvas can independently
     * be in Front or Back view. Used by the per-canvas mirror transform
     * applied during render and by hit-testing.
     */
    _isCanvasMirrored(canvas) {
        if (!canvas) return false;
        if (this.viewMode === 'data-flow') return canvas.data_flow_perspective === 'back';
        if (this.viewMode === 'power') return canvas.power_perspective === 'back';
        // Header/Footer has no Front / Back toggle: the key is only ever set
        // for the length of a binder paint (_bWithPerspective), so a Rear
        // binder's sheet mirrors and the tab itself never does.
        if (this.viewMode === 'rigging') return canvas.rigging_perspective === 'back';
        return false;
    }

    /**
     * fillText that auto-un-mirrors when the canvas is in a mirrored
     * (back-view) render so label glyphs stay right-side-up. Anchor
     * position is the same as ctx.fillText, pass the position you would
     * have used in normal rendering. Text alignment ('center' is the most
     * common in this codebase) keeps its visual centering. Edge-aligned
     * text ('left'/'right') will flip its anchor side, which is the right
     * behavior for a back view (the cabinet's left edge becomes its right
     * in the tech's view).
     */
    // The printer palette's answers. `_ink` is the color a run, an arrow, a
    // bracket or a rim takes: black on the printer page, the given color
    // otherwise. `_runDash` is the dash pattern the Nth circuit / port
    // draws with on the printer page (scaled to the line width so a thin
    // run and a thick one read alike), and [] - solid - everywhere else.
    _ink(colour) {
        return this.printerMode ? PRINTER_INK : colour;
    }

    _runDash(num, lineWidth) {
        if (!this.printerMode) return [];
        const n = Math.max(1, parseInt(num, 10) || 1);
        const unit = Math.max(1, Number(lineWidth) || 1);
        return PRINTER_DASHES[(n - 1) % PRINTER_DASHES.length].map(v => v * unit);
    }

    // ---- writing on a turned screen stays upright ----------------------
    //
    // ONE RULE (owner, 2026-12-01: "by default we want them to not rotate
    // but we should have the option to rotate them"): a screen's picture
    // turns with its rotation, its writing does not, unless the screen's
    // "Turn labels with the screen" checkbox (layer.rotateLabels) is on. Every
    // view's label pass draws a turned screen's writing with
    // _keepTextUpright set from _layerLabelsUpright (render()'s
    // _inLayerFrame), and each piece of writing keeps its anchor on the
    // turned screen - it rides with its cabinet - while its own type
    // stands upright on the page:
    //   - a single label is counter-turned about its anchor (_fillText);
    //   - a label set in a box (a cabinet's id, a module's id, a multi's
    //     band) is placed from the box's corner AS DRAWN and fitted to the
    //     box as drawn (_uprightOffset, _uprightSwap, _uprightCentre);
    //   - writing laid out against the whole screen (the name plate and
    //     the lines under it, the breakout box pills) is laid out on the
    //     page, against the screen's drawn footprint (_enterPageFrame).
    // The label registry notes each box where its upright ink lands
    // (_noteUprightBox). Rotations are quarter turns: any other angle a
    // file holds draws the screen unturned (render()). The corner X,Y
    // readouts are drawn on the page and have their own checkbox, "Turn X/Y
    // with the screen" (layer.rotateXY, canvas-labels.js
    // _cornerReadoutTurn).
    //
    // A label's dragged place is stored in the screen's own frame, so it
    // keeps its spot on the screen whatever the turn and the checkbox:
    // _labelOffsetToFrame / _labelOffsetToStored carry it to the frame the
    // label is laid out in and back, and labelStoredDelta turns a drag on
    // the page into the stored change (canvas-input.js).

    // Does `layer`'s writing stand upright on a turned screen: a quarter
    // turn with the checkbox off. False on an unturned screen.
    _layerLabelsUpright(layer) {
        const deg = this._layerRotationDeg(layer);
        return (deg === 90 || deg === 180 || deg === 270) && !(layer && layer.rotateLabels);
    }

    // The turn writing is held upright against: the screen's rotation
    // while a turned screen's writing is drawn, 0 otherwise.
    _uprightRad() {
        return (this._keepTextUpright && this._activeRotationRad) || 0;
    }

    // The center, in the layer frame, of an upright box of `w` x `h` (as
    // the page reads it) hung from the layer-frame point (ax, ay) the way
    // an unturned box hangs from it: (fx, fy) is the point of the box at
    // the anchor, as fractions of the box along the screen's own axes (0.5,
    // 1: the middle of its foot). A quarter turn lays the box's width
    // along the screen's own height, so it hangs by its turned sides.
    // The box itself is drawn about the center (_drawUprightAt).
    _uprightCentre(ax, ay, w, h, fx, fy, rad = this._uprightRad()) {
        const swap = this._uprightSwap(rad);
        const sw = swap ? h : w, sh = swap ? w : h;
        return { x: ax + (0.5 - fx) * sw, y: ay + (0.5 - fy) * sh };
    }

    // Draw `fn` in a frame upright on the page about the layer-frame point
    // (cx, cy): its origin at that point, its axes the page's, never
    // mirrored. _fillText adds no turn of its own there.
    _drawUprightAt(cx, cy, fn, rad = this._uprightRad()) {
        const keep = this._keepTextUpright, mirror = this._mirror;
        this.ctx.save();
        this.ctx.translate(cx, cy);
        if (rad) this.ctx.rotate(-rad);
        if (mirror) this.ctx.scale(-1, 1);
        this._keepTextUpright = false;
        this._mirror = false;
        try { fn(); } finally {
            this._keepTextUpright = keep;
            this._mirror = mirror;
            this.ctx.restore();
        }
    }

    // ---- a label's place: stored in the screen's frame -----------------
    //
    // renderLayerLabels sets _labelTurn to the screen's turn while it lays
    // a turned screen's own label out on the page (0 for an unturned
    // screen, a label turning with its screen, or a group's label, whose
    // place is the wall's and stored as the page reads it). A stored
    // offset (sx, sy) - in the screen's frame, X as the viewer reads it on
    // a Back view - is the frame offset R(turn) (m sx, sy), m = -1 on a
    // mirrored canvas: the same spot on the screen the label turning with
    // it would take.
    _labelOffsetToFrame(sx, sy) {
        const x = this._mirror ? -(Number(sx) || 0) : (Number(sx) || 0);
        const y = Number(sy) || 0;
        const t = this._labelTurn || 0;
        if (!t) return { x, y };
        const c = Math.cos(t), s = Math.sin(t);
        return { x: x * c - y * s, y: x * s + y * c };
    }

    _labelOffsetToStored(fx, fy) {
        const t = this._labelTurn || 0;
        let x = fx, y = fy;
        if (t) {
            const c = Math.cos(t), s = Math.sin(t);
            x = fx * c + fy * s;
            y = -fx * s + fy * c;
        }
        return { x: this._mirror ? -x : x, y };
    }

    // A drag of (dx, dy) on the page, as the stored offset's change: the
    // label's hit rect (_labelWorkspaceRect) carries the turn it was drawn
    // under, and `mirrored` (the canvas-input.js reading of a Back view;
    // the rect's own when not given) turns X round, as it always did.
    labelStoredDelta(rect, dx, dy, mirrored) {
        const t = (rect && Number(rect.turn)) || 0;
        const m = typeof mirrored === 'boolean' ? mirrored : !!(rect && rect.mirror);
        let x = dx, y = dy;
        if (t) {
            const c = Math.cos(t), s = Math.sin(t);
            x = dx * c + dy * s;
            y = -dx * s + dy * c;
        }
        return { x: m ? -x : x, y };
    }

    // THE DRAWN CENTER of a label piece, in workspace coordinates (the
    // frame the pointer is read in): the middle of where its ink was drawn
    // this frame, whatever the screen's turn, the checkbox and a Back view.
    // `rect` is a piece's hit rect - layer._screenNameHitRect,
    // cfg._groupNameHitRect, cfg._labelLinesHitRect or
    // cfg._labelInfoHitRect - or null. The rect is the drawn box itself on
    // an upright label and the box round the turned plate on one turning
    // with its screen, so its middle is the plate's middle either way.
    labelDrawnCenter(rect) {
        if (!rect) return null;
        return { x: (rect.x1 + rect.x2) / 2, y: (rect.y1 + rect.y2) / 2 };
    }

    // Does upright writing run across the screen's own grid (a 90 or 270
    // turn), so a label's width lies along a cabinet's height?
    _uprightSwap(rad = this._uprightRad()) {
        return !!rad && Math.abs(Math.sin(rad)) > 0.5;
    }

    // The layer-frame point that lands (vx, vy) away from the layer-frame
    // point (x, y) ON THE PAGE: right and down as the page reads, whatever
    // the screen's turn and a Back view's mirror. Identity offset with no
    // turn, so an unturned screen places every label exactly as before.
    _uprightOffset(x, y, vx, vy, rad = this._uprightRad()) {
        if (!rad) return { x: x + vx, y: y + vy };
        const ux = this._mirror ? -vx : vx;
        const c = Math.cos(rad), s = Math.sin(rad);
        return { x: x + ux * c + vy * s, y: y - ux * s + vy * c };
    }

    // Note in the label registry a box of upright writing: (bx, by, w, h)
    // is the ink's box about its anchor (ax, ay) as the page reads it,
    // turned back into the layer frame the registry is noted in. On an
    // unturned screen it is the plain box at the anchor.
    _noteUprightBox(kind, text, ax, ay, bx, by, w, h, extra, rad = this._uprightRad()) {
        if (!this.labelProbe) return;
        if (!rad) {
            this._noteLabelBox(kind, text, ax + bx, ay + by, w, h, extra);
            return;
        }
        const a = this._uprightOffset(ax, ay, bx, by, rad);
        const b = this._uprightOffset(ax, ay, bx + w, by + h, rad);
        this._noteLabelBox(kind, text, Math.min(a.x, b.x), Math.min(a.y, b.y),
                           Math.abs(b.x - a.x), Math.abs(b.y - a.y), extra);
    }

    // Lay writing out on the page rather than on the turned screen: the
    // layer's own turn is canceled about its center (the caller's
    // ctx.save() / restore() brackets it) and _fillText's counter-turn is
    // held off, since the frame is upright already. The caller lays out
    // against getLayerFootprintBounds - the screen as drawn - and maps a
    // cabinet's point with _drawnPoint. Returns what puts the upright
    // switch back; a no-op on an unturned screen.
    _enterPageFrame(layer) {
        const keep = this._keepTextUpright;
        const inPage = this._inPageFrame;
        if (this._unrotateLayerInPlace(layer)) {
            this._keepTextUpright = false;
            this._inPageFrame = true;
        }
        return () => { this._keepTextUpright = keep; this._inPageFrame = inPage; };
    }

    // A label box drawn at (x, y, w, h) in the frame the label pass draws
    // in, as the axis-aligned rect it covers in workspace coordinates (the
    // frame the pointer is read in): the layer's canvas offset and the
    // Show Look shift added and, for a label turning with its screen (drawn
    // in the screen's turned frame, not on the page), the box round the
    // turned plate. `turn` and `mirror` ride along for labelStoredDelta.
    _labelWorkspaceRect(layer, x, y, w, h) {
        const ws = (typeof this._layerCanvasOffset === 'function')
            ? this._layerCanvasOffset(layer) : { wx: 0, wy: 0 };
        const dx = (typeof this._renderDx === 'number') ? this._renderDx : 0;
        const dy = (typeof this._renderDy === 'number') ? this._renderDy : 0;
        let x1 = x, y1 = y, x2 = x + w, y2 = y + h;
        if (this._layerRotating && !this._inPageFrame) {
            const fr = this._layerDrawFrame(layer);
            const pts = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]].map(([px, py]) => this._drawnPoint(fr, px, py));
            x1 = Math.min(...pts.map(p => p.x)); x2 = Math.max(...pts.map(p => p.x));
            y1 = Math.min(...pts.map(p => p.y)); y2 = Math.max(...pts.map(p => p.y));
        }
        // the turn a stored place is read through: the label's own frame
        // turn on the page (_labelTurn), or the screen's turn for one
        // drawn turning with it
        const turn = this._labelTurn
            || ((this._layerRotating && !this._inPageFrame) ? (this._activeRotationRad || 0) : 0);
        return {
            x1: ws.wx + dx + x1, y1: ws.wy + dy + y1,
            x2: ws.wx + dx + x2, y2: ws.wy + dy + y2,
            viewMode: this.viewMode, turn, mirror: !!this._mirror,
        };
    }

    _fillText(text, x, y, maxWidth) {
        // A turned screen keeps its text upright by counter-rotating each
        // label about its anchor (see the rule above).
        const upright = this._keepTextUpright && this._activeRotationRad;
        if (this._mirror || upright) {
            this.ctx.save();
            this.ctx.translate(x, y);
            if (upright) this.ctx.rotate(-this._activeRotationRad);
            if (this._mirror) this.ctx.scale(-1, 1);
            if (maxWidth !== undefined) this.ctx.fillText(text, 0, 0, maxWidth);
            else this.ctx.fillText(text, 0, 0);
            this.ctx.restore();
        } else {
            if (maxWidth !== undefined) this.ctx.fillText(text, x, y, maxWidth);
            else this.ctx.fillText(text, x, y);
        }
    }

    _strokeText(text, x, y, maxWidth) {
        const upright = this._keepTextUpright && this._activeRotationRad;
        if (this._mirror || upright) {
            this.ctx.save();
            this.ctx.translate(x, y);
            if (upright) this.ctx.rotate(-this._activeRotationRad);
            if (this._mirror) this.ctx.scale(-1, 1);
            if (maxWidth !== undefined) this.ctx.strokeText(text, 0, 0, maxWidth);
            else this.ctx.strokeText(text, 0, 0);
            this.ctx.restore();
        } else {
            if (maxWidth !== undefined) this.ctx.strokeText(text, x, y, maxWidth);
            else this.ctx.strokeText(text, x, y);
        }
    }

    // ---- the label registry -------------------------------------------
    //
    // Start collecting for ONE render, then read what the map wrote.
    // `startLabelProbe()` / `endLabelProbe()` bracket a render the way
    // hideScreenNames brackets a binder map; nothing else in the renderer
    // changes, so what the registry reports IS what the bitmap got.
    startLabelProbe() {
        this.labelProbe = [];
        this._labelProbeRadii = new WeakMap();
        return this.labelProbe;
    }

    endLabelProbe() {
        const out = this.labelProbe || [];
        this.labelProbe = null;
        this._labelProbeRadii = null;
        return out;
    }

    /**
     * Note one box the map drew, in the BITMAP's pixels. The renderer
     * paints in world units under a zoom/pan transform and, inside a
     * layer, under that layer's own translate (and a mirror on a Back
     * view), so the box is carried through ctx.getTransform() rather than
     * multiplied by this.zoom - a Back view's boxes would otherwise land
     * on the wrong side of the wall from the ink they describe. The
     * corners are transformed and the axis-aligned hull kept, which is
     * the box a rotated screen's label really covers.
     * A no-op, and no allocation at all, when the probe is off.
     */
    _noteLabelBox(kind, text, x, y, w, h, extra) {
        const probe = this.labelProbe;
        if (!probe) return;
        if (!Number.isFinite(x) || !Number.isFinite(y)
                || !Number.isFinite(w) || !Number.isFinite(h)) return;
        let m = null;
        try { m = this.ctx.getTransform(); } catch (e) { m = null; }
        const at = (px, py) => (m
            ? { x: m.a * px + m.c * py + m.e, y: m.b * px + m.d * py + m.f }
            : { x: px, y: py });
        const pts = [at(x, y), at(x + w, y), at(x, y + h), at(x + w, y + h)];
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        for (const p of pts) {
            x1 = Math.min(x1, p.x); x2 = Math.max(x2, p.x);
            y1 = Math.min(y1, p.y); y2 = Math.max(y2, p.y);
        }
        // `extra`: fields the caller adds beside the box - a cabinet id's
        // font size, so a test can hold a screen to one size.
        probe.push(Object.assign({ kind, text: (text === undefined || text === null) ? '' : String(text),
                                   x: x1, y: y1, w: x2 - x1, h: y2 - y1 }, extra || null));
    }

    /**
     * The wall's own edges, as the four lines the cabinets' outline draws
     * (zero thickness on the axis they run along). A pill or a tag that
     * STRADDLES one of these is a label sitting on the wall's boundary
     * rather than clear of it - the 2fer pills' fault, 2026-09-09.
     */
    _noteWallEdges(layer) {
        if (!this.labelProbe) return;
        if ((layer.type || 'screen') !== 'screen') return;
        const b = this.getLayerBounds(layer);
        if (!b || !(b.width > 0) || !(b.height > 0)) return;
        this._noteLabelBox('wallEdge', 'top', b.x, b.y, b.width, 0);
        this._noteLabelBox('wallEdge', 'bottom', b.x, b.y + b.height, b.width, 0);
        this._noteLabelBox('wallEdge', 'left', b.x, b.y, 0, b.height);
        this._noteLabelBox('wallEdge', 'right', b.x + b.width, b.y, 0, b.height);
    }

    // Leading for a label stacked inside a circular marker. Kept as one
    // definition because _layoutCircleLabel sizes the circle from it and
    // _fillWrappedLabel places the lines with it - if the two disagreed a
    // wrapped label would poke out of its circle. Same fontPx + 4 leading
    // the screen-label info block uses.
    _circleLabelLineHeight(fontPx) {
        return fontPx + 4;
    }

    /**
     * Lay a port/circuit label out for its circular marker. The marker
     * grows to fit its text (labels are never clipped), so a renamed port
     * like "SR A1" used to inflate the circle until it swallowed the
     * neighboring cabinets. A label with spaces may instead stack at the
     * spaces ("SR" over "A1"), keeping the text at the user's label size
     * AND the circle near its natural size. Rules:
     *   - break at whitespace when the label has any; a label with none
     *     may break at a hyphen instead, the hyphen staying at the end of
     *     the upper line the way a hyphenated word breaks ("SR3-" over
     *     "12"), or where a run of letters meets the digit after it
     *     ("SR" over "3-5") - "also SR3-5 can be stacked like data if it
     *     fits better" and, on how: "what about / SR / 3-5" (2026-09-07).
     *     Spaces win when present, so "SR A-1" still breaks only at its
     *     space. A label with none of these keeps the old grow-to-fit
     *     behavior unchanged;
     *   - a label that fits the natural radius on one line never wraps;
     *   - among the candidate splits the smallest circle wins, and only
     *     beats the single line by a clear margin, so line count balances
     *     itself (a tall narrow stack needs a bigger circle than a
     *     slightly wider pair, and loses).
     * The caller must have ctx.font set to the label font already (widths
     * are measured with it). `minRadius` is the site's natural radius and
     * `padding` its text padding, so the no-wrap result reproduces the
     * site's old max(minRadius, textWidth/2 + padding) exactly.
     * Returns { lines, radius }; draw the lines via _fillWrappedLabel.
     */
    _layoutCircleLabel(label, fontPx, minRadius, padding) {
        const text = String(label);
        const widthOf = (s) => this.ctx.measureText(s).width;
        // The registry rides the pair the way app-binder-wiring.js's own
        // probe does: the SAME `lines` array travels from here to
        // _fillWrappedLabel, so noting the radius against it there reports
        // every disc's real center and size without a word of the
        // placement being guessed. Free when the probe is off.
        const keep = (out) => {
            if (this._labelProbeRadii) {
                // the label as the CALLER wrote it: the wrap's own spaces
                // are the split's, not the name's
                this._labelProbeRadii.set(out.lines, { r: out.radius, text });
            }
            return out;
        };
        const oneLine = {
            lines: [text],
            radius: Math.max(minRadius, widthOf(text) / 2 + padding)
        };
        // Fits already, or nowhere legal to break: keep the single line.
        // The break units are the whitespace-separated tokens, rejoined
        // with a space; with no whitespace to break at, the pieces cut at
        // the hyphens and letter-digit seams, rejoined with nothing (a
        // piece keeps its own hyphen, so the joined lines are the label
        // exactly).
        const tokens = text.trim().split(/\s+/).filter(t => t.length > 0);
        const spaced = tokens.length >= 2;
        const units = spaced ? tokens : this._unspacedUnits(text.trim());
        const joiner = spaced ? ' ' : '';
        if (units.length < 2 || oneLine.radius <= minRadius) return keep(oneLine);

        const lineHeight = this._circleLabelLineHeight(fontPx);
        // Smallest circle containing every line's text box: each line is a
        // fontPx-tall box centered on its slot, and the box corner farthest
        // from the circle center is what the radius must reach.
        const radiusOfLines = (lines) => {
            const n = lines.length;
            let r = 0;
            for (let i = 0; i < n; i++) {
                const halfW = widthOf(lines[i]) / 2;
                const yEdge = Math.abs(i - (n - 1) / 2) * lineHeight + fontPx / 2;
                r = Math.max(r, Math.hypot(halfW, yEdge));
            }
            return Math.max(minRadius, r + padding);
        };
        // The whole label's width sets the split's target, not the joined
        // tokens' - the two differ on a label with doubled spaces, and the
        // no-wrap result must reproduce the old layout exactly.
        const totalWidth = widthOf(text);
        let best = oneLine;
        // 4 stacked lines is already a tall circle; more never reads well
        // and the radius math would reject it anyway.
        for (let n = 2; n <= Math.min(units.length, 4); n++) {
            const lines = this._balancedSplit(units, n, widthOf, totalWidth, joiner);
            const r = radiusOfLines(lines);
            // Strictly-better only (half-px margin): ties keep fewer lines,
            // and a wrap that doesn't shrink the circle isn't worth reading
            // the label in pieces.
            if (r < best.radius - 0.5) best = { lines, radius: r };
        }
        return keep(best);
    }

    /**
     * Greedy width-balanced split of `tokens` into `n` lines, breaking
     * only between tokens: each line takes tokens until adding the next
     * would carry it past an equal share of the whole width, and the last
     * line takes whatever is left. Optimal-enough for the handful of
     * tokens a port name or a cable tag has, without enumerating every
     * partition of a pathological label. ONE implementation for the
     * port/circuit label (_layoutCircleLabel) and the cable tag
     * (cableTagLayout), so the two wrap the same way. `widthOf` measures
     * a string in the caller's font (ctx.font must already be set);
     * `totalWidth` is the unsplit text's width when the caller has it
     * (a label with doubled spaces measures wider than its joined tokens).
     * `joiner` is what sits between two tokens on one line: a space
     * (the default) for word tokens, nothing for the hyphen pieces of an
     * unspaced label, which carry their own hyphen.
     */
    _balancedSplit(tokens, n, widthOf, totalWidth, joiner) {
        if (joiner === undefined) joiner = ' ';
        const total = totalWidth !== undefined ? totalWidth
            : widthOf(tokens.join(joiner));
        const target = total / n;
        const lines = [];
        let cur = tokens[0];
        for (let i = 1; i < tokens.length; i++) {
            const joined = cur + joiner + tokens[i];
            if (lines.length < n - 1 && widthOf(joined) > target) {
                lines.push(cur);
                cur = tokens[i];
            } else {
                cur = joined;
            }
        }
        lines.push(cur);
        return lines;
    }

    /**
     * The pieces an unspaced label may break between, cut at two kinds
     * of seam:
     *   - after a hyphen that sits between two non-empty parts; the
     *     hyphen stays on the piece before it, the way a hyphenated word
     *     breaks. A leading or trailing hyphen, or one of a doubled pair,
     *     is part of the name, not a seam: "-5", "SR-" and "A--B" stay
     *     whole there;
     *   - between a letter and the digit right after it ("SR" | "3"), so
     *     a side-and-number label can stack as its side over its number:
     *     "what about / SR / 3-5" (2026-09-07). A digit followed by a
     *     letter is NOT a seam ("3A" stays whole - the user rules only
     *     on the letters-then-number shape), and nothing cuts inside a
     *     run of one class.
     * So "SR3-5" gives ["SR", "3-", "5"], "S1-12-3" gives ["S", "1-",
     * "12-", "3"] and "A3B4" gives ["A", "3B", "4"]; the balanced split
     * then picks which seams actually break. Joining the pieces with
     * nothing reproduces the label exactly.
     */
    _unspacedUnits(text) {
        const isLetter = (c) => /[A-Za-z]/.test(c);
        const isDigit = (c) => /[0-9]/.test(c);
        const units = [];
        let start = 0;
        for (let i = 1; i < text.length; i++) {
            const prev = text[i - 1];
            const cur = text[i];
            // The hyphen at i-1 ends a piece when the characters either
            // side of it are both present and neither is another hyphen.
            const afterHyphen = prev === '-' && i >= 2
                && text[i - 2] !== '-' && cur !== '-';
            const letterToDigit = isLetter(prev) && isDigit(cur);
            if (afterHyphen || letterToDigit) {
                units.push(text.slice(start, i));
                start = i;
            }
        }
        units.push(text.slice(start));
        return units;
    }

    /**
     * Draw the lines from _layoutCircleLabel centered on (x, y). One line
     * delegates to _fillText so an unwrapped label renders exactly as it
     * always has. A stack applies the mirror/upright un-transform ONCE for
     * the whole block: per-line _fillText would counter-rotate each line
     * about its own anchor and stagger the stack diagonally on a rotated
     * screen, while the block belongs upright around the circle center.
     * The leading defaults to the circle label's; the cable tag passes
     * its own (its lines are left-aligned at x, through ctx.textAlign).
     */
    _fillWrappedLabel(lines, x, y, fontPx, lineHeight) {
        // A disc: lines _layoutCircleLabel sized, drawn at their circle's
        // center. The cable tag's lines come from cableTagLayout instead
        // and are noted by drawCableTag with the pill they land in.
        if (this._labelProbeRadii && this._labelProbeRadii.has(lines)) {
            const k = this._labelProbeRadii.get(lines);
            this._noteLabelBox('disc', k.text, x - k.r, y - k.r, k.r * 2, k.r * 2);
        }
        if (lines.length === 1) {
            this._fillText(lines[0], x, y);
            return;
        }
        if (lineHeight === undefined) {
            lineHeight = this._circleLabelLineHeight(fontPx);
        }
        const n = lines.length;
        const upright = this._keepTextUpright && this._activeRotationRad;
        if (this._mirror || upright) {
            this.ctx.save();
            this.ctx.translate(x, y);
            if (upright) this.ctx.rotate(-this._activeRotationRad);
            if (this._mirror) this.ctx.scale(-1, 1);
            for (let i = 0; i < n; i++) {
                this.ctx.fillText(lines[i], 0, (i - (n - 1) / 2) * lineHeight);
            }
            this.ctx.restore();
        } else {
            for (let i = 0; i < n; i++) {
                this.ctx.fillText(lines[i], x, y + (i - (n - 1) / 2) * lineHeight);
            }
        }
    }

    // Does this render paint the named stage? Always yes outside the PSD
    // Elements export (renderStages null); inside it, only the stages named.
    _stageOn(name) {
        return !this.renderStages || this.renderStages.has(name);
    }

    // The SVG export's group for what draws next (app-export-svg.js): the
    // recording context the export paints through takes the name and files
    // every op after it under it - `layer` names the screen the element
    // belongs to (an image or text layer files under Images / Text). A
    // real context has no __lrdGroup, so outside that export this is a no-op.
    // Whether a layer's name plate waits for the post pass after the
    // cross-member overlay: a screen in a group of two or more, in the Data or
    // Power view, where a run crossing into a peer is drawn after every
    // member's own pass. Everything else draws its labels in its own pass.
    _memberLabelsDeferred(layer) {
        if (this.viewMode !== 'data-flow' && this.viewMode !== 'power') return false;
        if (!layer || (layer.type || 'screen') !== 'screen') return false;
        const app = window.app;
        if (!app || typeof app.groupMembersOf !== 'function') return false;
        const members = app.groupMembersOf(layer);
        return Array.isArray(members) && members.length >= 2;
    }

    _svgGroup(name, layer) {
        const ctx = this.ctx;
        if (ctx && typeof ctx.__lrdGroup === 'function') ctx.__lrdGroup(name, layer || null);
    }

    // One screen's writing for render()'s label pass, drawn in the screen's
    // own frame turned with it (`rotating`): the Cabinet IDs, the IDM
    // Locator's module IDs, the data or power runs with their discs, tags
    // and brackets, and the name plate with its sizes. On a turned screen
    // every piece of it stands upright on the page unless the screen's
    // "Turn labels with the screen" checkbox is on (_keepTextUpright, set by
    // the pass: see _layerLabelsUpright). The corner readouts are drawn
    // upright, by the pass itself.
    _renderLayerWriting(layer, rotating) {
        // Cabinet ID numbers in world space (scales with zoom)
        if (this.viewMode === 'cabinet-id' && this._stageOn('Cabinet IDs')) {
            this._svgGroup('Cabinet IDs', layer);
            this.renderCabinetIDNumbers(layer);
        }
        // IDM Locator: the module IDs over the field's grid and edges.
        if (this._idmPass) this.renderIdmModuleIds(layer);

        // Data/Power flow arrows rotate with the panels, but their
        // labels (P1/R1, port/circuit info) stay upright.
        if (this.viewMode === 'data-flow' && this._stageOn('Data')) {
            this._svgGroup('Data', layer);
            this._marksOf(layer);
            this.renderDataFlowArrows(layer);
            if (this._marks && this._marks.rec) this._marks.cuts.set(layer.id, this._marks.list.length);
        }
        if (this.viewMode === 'power' && this._stageOn('Power')) {
            this._svgGroup('Power', layer);
            this._marksOf(layer);
            this.renderPowerArrows(layer);
            // No line under a ganged circuit's feet: the gray Nfer
            // bracket (2026-08-30) lost its "2fer" pill to the label
            // disc on 2026-09-15 and then read as an unexplained mark
            // ("i have no idea what this is", 2026-11-20). The pill
            // by the label and the binder's Shared circuits table say
            // which runs share.
            // Brackets draw only when explicitly checked (=== true,
            // matching the soca panel's checkbox): the user asked
            // for them off by default.
            if (layer.showSocaBrackets === true) this.renderSocaBrackets(layer);
            // A plug drag over this screen previews its box as
            // a dashed bracket even with brackets off: gesture
            // feedback, not paperwork, so it needs no checkbox -
            // and with no drag on, an unchecked screen draws no
            // bracket at all (the multiselect suite pins it).
            else if (this._pendingPlugFor(layer)) this.renderSocaBrackets(layer, true);
            if (this._marks && this._marks.rec) this._marks.cuts.set(layer.id, this._marks.list.length);
        }

        // The screen name stands upright on a turned screen, laid out on
        // the page over the screen as drawn (renderLayerLabels,
        // _enterPageFrame). A group member's labels in the Data and Power views wait
        // for a pass of their own after the crossing runs: a port or circuit
        // run that crosses into a peer is drawn in the overlay after every
        // member, and it was painting over the member names (Matt,
        // 2026-09-22: "the screen 2 name on power and data tab is under the
        // cables when grouped").
        this._svgGroup('Screen name', layer);
        if (!this._idmPass && this._stageOn('Screen name')) {
            if (this._memberLabelsDeferred(layer)) this._deferredMemberLabels.push(layer);
            else this._namesWithMarks(layer);
        }
    }

    // The label pass draws a screen's writing after every screen, so a
    // screen drawn LATER that lies over this one must still cover it there,
    // as it did when the writing was drawn in the screen's own pass. Clips
    // away, in the canvas's frame (render()'s _withLayerWs), where each of
    // `later` overlaps this layer. An image or text layer is no such cover:
    // it is see-through in part, so it is painted over the writing instead
    // (_planOverlays); only its own pixel grid is clipped with it. Writing
    // that hangs OUTSIDE the screen (a bracket under it, a tag) is never
    // clipped: on a stacked wall it sits over its neighbor's cabinets.
    // `off` is the render offset of the frame the clip is made in, when
    // that frame is one screen's own (a group's writing, drawn in its host's
    // frame); null in the canvas's frame.
    _clipOutLaterLayers(layer, later, off = null) {
        if (!Array.isArray(later) || !later.length) return;
        const ox = off ? off.dx : 0, oy = off ? off.dy : 0;
        // One footprint per layer per frame: render() empties the memo.
        const memo = this._labelPassRects || (this._labelPassRects = new Map());
        const rectOf = (l) => {
            let b = memo.get(l);
            if (!b) {
                b = (l.type || 'screen') === 'screen'
                    ? this.getLayerFootprintInActiveView(l)
                    : this.getLayerBoundsInActiveView(l);
                memo.set(l, b);
            }
            return b;
        };
        const own = rectOf(layer);
        const BIG = 1e7;
        later.forEach(other => {
            if (!other || other === layer || !other.visible) return;
            // A turned image or text layer covers its turned shape, not the
            // box around it: the part of it over this screen is clipped.
            if (this._layerTurnDeg(other)) {
                const poly = this._clipPolygonToBox(
                    this._layerTurnCorners(other, this.getLayerBoundsInActiveView(other)), own);
                if (poly.length < 3) return;
                this.ctx.beginPath();
                this.ctx.rect(-BIG, -BIG, 2 * BIG, 2 * BIG);
                this.ctx.moveTo(poly[0].x - ox, poly[0].y - oy);
                for (let i = 1; i < poly.length; i++) this.ctx.lineTo(poly[i].x - ox, poly[i].y - oy);
                this.ctx.closePath();
                this.ctx.clip('evenodd');
                return;
            }
            const b = rectOf(other);
            const x0 = Math.max(own.x, b.x), y0 = Math.max(own.y, b.y);
            const x1 = Math.min(own.x + own.width, b.x + b.width);
            const y1 = Math.min(own.y + own.height, b.y + b.height);
            if (!(x1 - x0 > 1e-6 && y1 - y0 > 1e-6)) return;
            this.ctx.beginPath();
            this.ctx.rect(-BIG, -BIG, 2 * BIG, 2 * BIG);
            this.ctx.rect(x0 - ox, y0 - oy, x1 - x0, y1 - y0);
            this.ctx.clip('evenodd');
        });
    }

    // The screens the label pass saw drawn after `layer` on its canvas,
    // leaving out `skip` (a group's own members). Empty outside the label
    // pass.
    _layersDrawnAfter(layer, skip = []) {
        // (one screen's own picture: nothing else is in it to cover it)
        if (this.soloScreen) return [];
        const drawn = this._labelPassDrawn || [];
        const at = drawn.findIndex(d => d.layer === layer);
        if (at < 0) return [];
        return drawn.slice(at + 1)
            .filter(d => d.canvasId === drawn[at].canvasId && this._isScreen(d.layer) && !skip.includes(d.layer))
            .map(d => d.layer);
    }

    _isScreen(layer) {
        return (layer.type || 'screen') === 'screen';
    }

    // IMAGES AND TEXT LAYERS OVER THE WRITING. The writing is drawn after
    // every cabinet, so an image painted at its turn in the layer loop
    // would end up under the writing of the screens it lies over. It waits
    // instead and is painted in the label pass, once, after the writing of
    // the screens under it: a clear part of it shows them, a solid part
    // covers them, at its own opacity and with its own shadow, as it does
    // the cabinets.
    //
    // Two things drawn before the label pass must not end up under it:
    //   - a later screen lying over it. Inside that screen's footprint (and
    //     inside a later canvas's raster) the image is painted at its own
    //     turn in the loop, so that screen's cabinets, blank ones and
    //     see-through ones fall over it as they are; only the rest (`free`)
    //     waits. The writing of the screens below never shows in there
    //     (_clipOutLaterLayers).
    //   - the canvas outline, the selection boxes and the Header/Footer
    //     bars: inside `free` they go down after the image (render()'s
    //     _overImages).
    // `free` is whole canvas pixels, so the two parts meet with no seam.
    //
    // An image clear of every screen below it waits only while no later
    // screen stands near: what that one hangs outside itself (a tag, a
    // bracket) is over the image. `near` has the label pass draw that
    // screen's writing after the image (_labelPasses).
    //
    // Called in the canvas's frame with its layers in draw order; `covers`:
    // the later canvases' rasters, in canvas pixels. Gives a Map, layer ->
    // { layer, free, whole, near }.
    _planOverlays(layers, covers) {
        const plan = new Map();
        const m = this.ctx.getTransform();
        const boxOf = (pts) => {
            const xs = pts.map(p => m.a * p.x + m.c * p.y + m.e);
            const ys = pts.map(p => m.b * p.x + m.d * p.y + m.f);
            return { x1: Math.floor(Math.min(...xs)), y1: Math.floor(Math.min(...ys)),
                     x2: Math.ceil(Math.max(...xs)), y2: Math.ceil(Math.max(...ys)) };
        };
        const meets = (a, b) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
        const footprint = (l, grow) => {
            const b = this.getLayerFootprintInActiveView(l);
            return boxOf([{ x: b.x - grow, y: b.y - grow }, { x: b.x + b.width + grow, y: b.y + b.height + grow }]);
        };
        const under = [];
        layers.forEach((layer, at) => {
            if (this._isScreen(layer)) { under.push(footprint(layer, 0)); return; }
            if (!under.length) return;
            const image = layer.type === 'image';
            if (!this.knockOutOverlays && !this._stageOn(image ? 'Image' : 'Text')) return;
            const b = this.getLayerBoundsInActiveView(layer);
            if (!(b.width > 0 && b.height > 0)) return;     // (an image saved with no size)
            // past the box: a drop shadow, or the half of a text layer's
            // border that stands outside it
            const shadow = image ? this._imageDropShadowParams(layer) : null;
            const reach = shadow ? shadow.size + shadow.distance + 2 : 1;
            const box = boxOf(this._layerTurnCorners(layer,
                { x: b.x - reach, y: b.y - reach, width: b.width + 2 * reach, height: b.height + 2 * reach }));
            const later = layers.slice(at + 1).filter(l => this._isScreen(l));
            // (writing hangs out about two cabinets at most)
            const near = later.some(l => meets(box,
                footprint(l, 2 * Math.max(Number(l.cabinet_width) || 0, Number(l.cabinet_height) || 0))));
            if (near && !under.some(u => meets(u, box))) return;
            const cuts = later.map(l => footprint(l, 0)).concat(covers).filter(c => meets(box, c));
            let free = [box];
            cuts.forEach(c => {
                free = free.flatMap(f => (!meets(f, c) ? [f] : [
                    { x1: f.x1, y1: f.y1, x2: f.x2, y2: Math.max(f.y1, c.y1) },
                    { x1: f.x1, y1: Math.min(f.y2, c.y2), x2: f.x2, y2: f.y2 },
                    { x1: f.x1, y1: Math.max(f.y1, c.y1), x2: Math.max(f.x1, c.x1), y2: Math.min(f.y2, c.y2) },
                    { x1: Math.min(f.x2, c.x2), y1: Math.max(f.y1, c.y1), x2: f.x2, y2: Math.min(f.y2, c.y2) },
                ].filter(r => r.x2 > r.x1 && r.y2 > r.y1)));
            });
            if (!free.length) return;
            under.push(box);        // an image over this one waits with it
            plan.set(layer, { layer, free, whole: !cuts.length, near });
        });
        return plan;
    }

    // Clip to `boxes` (canvas pixels, _planOverlays), or to all but them.
    _clipToBoxes(boxes, inside) {
        const ctx = this.ctx;
        const m = ctx.getTransform();
        const BIG = 1e7;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.beginPath();
        if (!inside) ctx.rect(-BIG, -BIG, 2 * BIG, 2 * BIG);
        boxes.forEach(b => ctx.rect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1));
        ctx.clip(inside ? 'nonzero' : 'evenodd');
        ctx.setTransform(m);
    }

    // The label pass in turns, [{ layers, overlays }]: the writing of
    // `layers`, then the images and text layers over it. One turn, unless
    // an image has a screen standing near that is drawn after it (`near`):
    // that screen's writing takes the next turn. A group's writing is one
    // piece of work (runs cross its members, one label spans them), so its
    // members share the first one's turn.
    _labelPasses(labelLayers, plan) {
        if (!plan.size) return [{ layers: labelLayers, overlays: [] }];
        const passes = [{ layers: [], overlays: [] }];
        const turnOf = new Map();
        let next = false;
        (this._labelPassDrawn || []).forEach(({ layer }) => {
            const o = plan.get(layer);
            if (o) {
                passes[passes.length - 1].overlays.push(o);
                next = next || o.near;
                return;
            }
            if (!this._isScreen(layer)) return;
            if (next) passes.push({ layers: [], overlays: [] });
            next = false;
            const peers = (passes.length > 1 && window.app.groupMembersOf(layer)) || [];
            const peer = peers.find(p => turnOf.has(p));
            const turn = peer ? turnOf.get(peer) : passes[passes.length - 1];
            turn.layers.push(layer);
            turnOf.set(layer, turn);
        });
        return passes;
    }

    // One image or text layer of the plan, painted in the label pass (in
    // its own frame): what of it waited.
    _paintOverlay({ layer, free, whole }) {
        const image = layer.type === 'image';
        this._svgGroup(image ? 'Images' : 'Text', layer);
        if (!whole) this._clipToBoxes(free, true);
        if (this.knockOutOverlays) this.ctx.globalCompositeOperation = 'destination-out';
        if (image) this.renderImageLayer(layer);
        else this.renderTextLayer(layer);
    }

    // A group's own writing (its label, its corner readouts) belongs to the
    // wall, so it goes under whatever covers the wall: wherever a screen
    // that is not a member was drawn after a member and lies over it, that
    // member's part of the writing is clipped away, the same as its
    // cabinets. Members never cover their own group's writing.
    // Called in the host's frame (renderLayerLabels, renderLayerOffsets).
    _clipOutGroupCovers(plan, host) {
        const off = this.getLayerRenderOffset(host);
        plan.members.forEach(m => {
            this._clipOutLaterLayers(m, this._layersDrawnAfter(m, plan.members), off);
        });
    }

    /**
     * Build a clip path that constrains drawing to the active raster bounds
     * in *screen* space, even when the caller is currently inside a per-layer
     * ctx.translate(dx, dy). Without this, a naive `ctx.rect(0,0,rasterWidth,
     * rasterHeight); ctx.clip()` ends up clipping in local (translated)
     * coords, which means screen coords [dx, dx+rasterWidth], and lops off
     * any content drawn at low screen-x when the layer is shifted right (or
     * vice versa). All renderers that paint within the per-layer translate
     * (renderLayerLabels, renderDataFlowArrows, renderPowerArrows, etc.)
     * should use this instead of the raw raster rect.
     */
    _clipToActiveRaster() {
        // v0.9.3: while a screen is rotated (Pixel Map / Cabinet ID) the raster
        // rect would be repositioned in the rotated space and would trim the
        // rotated content; skip it (the export canvas edge still bounds output).
        // Nor where the render is told the raster bounds nothing (a binder
        // sheet's one screen, ignoreRasterBounds): its panels are drawn
        // wherever they stand, so its runs, discs and labels are too - a
        // screen further down the canvas than the raster reached printed
        // its cabinets with no circuit on them.
        if (this._layerRotating || this.ignoreRasterBounds) return;
        const dx = this._renderDx || 0;
        const dy = this._renderDy || 0;
        this.ctx.beginPath();
        this.ctx.rect(-dx, -dy, this.rasterWidth, this.rasterHeight);
        this.ctx.clip();
    }

    // TWO TURNS (owner, 2026-12-05: "maybe the pixel map is rotated but
    // maybe the show output is not. And all cabling is normal"): a screen
    // has its Pixel Map rotation (layer.rotation, the processor's turn)
    // and its Show Look rotation (layer.showRotation, how it hangs). A
    // screen whose Show Look rotation was never set (null or absent)
    // follows its Pixel Map rotation, so an older show draws as it did.
    // Which one a view draws (_turnSource):
    //   - Pixel Map and 3D: the Pixel Map rotation;
    //   - Show Look, Data, Power and Header/Footer: the Show Look
    //     rotation, as it hangs;
    //   - Cabinet ID and IDM Locator: their own switch, Pixel Map look
    //     (the default) or, with their Match Show Look checkbox, the Show Look
    //     rotation (project.cabinetIdLook,
    //     project.idmField.look, 'hung' when checked). Checked also
    //     lays the screens out where Show Look puts them (isShowLookView).
    //     The IDM Locator's Output to Display is always the Pixel Map
    //     look: the wall is mapped the processor's way
    //     (app-output-display.js).
    // _withTurn runs a measure under one source, whatever the view; on
    // Cabinet ID and the IDM Locator it names their layout too.
    static quarterTurn(v) {
        const d = ((((Number(v) || 0) % 360) + 360) % 360);
        return (d === 90 || d === 180 || d === 270) ? d : 0;
    }

    // The Pixel Map rotation, 0/90/180/270 (any other angle draws unturned).
    // A screen's only: an edit of screens selected with a logo or a text
    // label once wrote the screens' rotation on those too, and a show saved
    // then still carries it. They turn by layerAngle (canvas-images.js).
    pixelMapTurnDeg(layer) {
        if (layer && (layer.type || 'screen') !== 'screen') return 0;
        return CanvasRenderer.quarterTurn(layer && layer.rotation);
    }

    // The Show Look rotation: its own when set, the Pixel Map's otherwise.
    showLookTurnDeg(layer) {
        if (layer && (layer.type || 'screen') === 'screen'
                && layer.showRotation !== null && layer.showRotation !== undefined) {
            return CanvasRenderer.quarterTurn(layer.showRotation);
        }
        return this.pixelMapTurnDeg(layer);
    }

    // Does any screen in the show draw differently on the two looks: the
    // Cabinet ID and IDM Locator switches show only then.
    anyLookTurnDiffers(project) {
        const p = project || (window.app && window.app.project);
        const layers = (p && Array.isArray(p.layers)) ? p.layers : [];
        return layers.some(l => l && (l.type || 'screen') === 'screen'
            && this.pixelMapTurnDeg(l) !== this.showLookTurnDeg(l));
    }

    // 'hung' (the Show Look rotation) or 'pixel' (the Pixel Map rotation):
    // the turn `mode` draws. A _withTurn measure overrides it.
    _turnSource(mode = this.viewMode) {
        if (this._turnOverride === 'hung' || this._turnOverride === 'pixel') return this._turnOverride;
        if (mode === 'show-look' || mode === 'data-flow' || mode === 'power' || mode === 'rigging') return 'hung';
        const p = window.app && window.app.project;
        if (mode === 'cabinet-id') return (p && p.cabinetIdLook === 'hung') ? 'hung' : 'pixel';
        if (mode === 'idm' || (mode === 'pixel-map' && this._idmPass)) {
            const f = p && p.idmField;
            return (f && typeof f === 'object' && f.look === 'hung') ? 'hung' : 'pixel';
        }
        return 'pixel';
    }

    // `fn` with every turn read as `source` ('hung' / 'pixel'), then put back.
    _withTurn(source, fn) {
        const was = this._turnOverride;
        this._turnOverride = source;
        try { return fn(); } finally { this._turnOverride = was; }
    }

    // The screen's rotation for the CURRENT view, 0/90/180/270: the turn
    // the view draws (_turnSource). The panels and arrows turn; the
    // writing stands upright unless checked (see ONE RULE above).
    _layerRotationDeg(layer) {
        const deg = this._turnSource() === 'hung' ? this.showLookTurnDeg(layer) : this.pixelMapTurnDeg(layer);
        return this._turnOverride ? deg : this._soloTurn(layer, deg);
    }

    // ONE SCREEN ALONE (soloScreen, the PNG of one screen). A plan's own
    // measures (_withTurn) read the show as it is; only the drawing changes.
    //
    // Is `layer` some other screen, planned but not painted?
    _soloMuted(layer) {
        return !!this.soloScreen && this.soloScreen.layer !== layer;
    }

    // ...and not even in the screen's group, so nothing of the screen's is
    // drawn in its pass either.
    _soloApart(layer) {
        return this._soloMuted(layer) && !this.soloScreen.peers.has(layer);
    }

    // The turn a screen is drawn at: the screen stands upright, and its
    // group turns back with it, so a run crossing to a neighbor still leaves
    // over the edge the neighbor is on.
    _soloTurn(layer, deg) {
        const s = this.soloScreen;
        if (!s || !s.turn || (layer !== s.layer && !s.peers.has(layer))) return deg;
        return (deg - s.turn + 360) % 360;
    }

    // v0.9.3: rotation geometry for a screen. Rotates AROUND THE SCREEN CENTER
    // (rotate "in place"), then clamps the rotated footprint back inside the
    // raster so it never renders off-canvas. `bounds` lets callers pass the
    // active-view bounds; defaults to processor bounds. Every rotation consumer
    // (render transform, footprint bounds, hit-test) goes through this so they
    // always agree.
    _layerRotationGeom(layer, bounds) {
        const deg = this._layerRotationDeg(layer);
        const b = bounds || this.getLayerBounds(layer);
        const w = b.width, h = b.height;
        const cx = b.x + w / 2, cy = b.y + h / 2;        // pivot = screen center
        const swap = (deg === 90 || deg === 270);
        let fw = swap ? h : w;                            // footprint dims
        let fh = swap ? w : h;
        // An image or text layer turns by any angle (layerAngle,
        // canvas-images.js): its footprint is the box around it turned,
        // about the same center. `deg` stays the screen's own quarter turn
        // (0 here), which only the screen paths read.
        if (typeof this._layerTurnDeg === 'function' && this._layerTurnDeg(layer)) {
            const t = this._layerTurnSize(layer, w, h);
            fw = t.w;
            fh = t.h;
        }
        // Rotate in place, the footprint may extend off-canvas; off-canvas
        // content is clipped at render time, never repositioned.
        return { deg, cx, cy, fw, fh, x: cx - fw / 2, y: cy - fh / 2 };
    }

    // Apply the screen's rotation (Pixel Map / Cabinet ID): rotate in place
    // about the screen center.
    // Returns true if a rotation was applied, the caller MUST ctx.restore().
    _beginLayerRotation(layer) {
        const g = this._layerRotationGeom(layer);
        if (g.deg !== 90 && g.deg !== 180 && g.deg !== 270) return false;
        this.ctx.save();
        this.ctx.translate(g.cx, g.cy);
        this.ctx.rotate(g.deg * Math.PI / 180);
        this.ctx.translate(-g.cx, -g.cy);
        return true;
    }

    // Axis-aligned footprint of a (possibly rotated) screen after the in-raster
    // clamp; width/height swap for 90/270. Equals the bounds when unrotated.
    getLayerFootprintBounds(layer) {
        const g = this._layerRotationGeom(layer);
        return { x: g.x, y: g.y, width: g.fw, height: g.fh };
    }

    getLayerFootprintInActiveView(layer) {
        const g = this._layerRotationGeom(layer, this.getLayerBoundsInActiveView(layer));
        return { x: g.x, y: g.y, width: g.fw, height: g.fh };
    }

    // v0.9.3: how far the rotated footprint's top-left sits from the screen's
    // stored offset (0 unless rotated 90/270). Screen Info shows offset + this so
    // the displayed X,Y matches the rotated screen's actual top-left; edits are
    // converted back. Not the current view's turn: `look` names the one,
    // 'pixel' (the Pixel Map rotation, for X / Y) or 'show' (the Show Look
    // rotation, for Show Offset X / Y).
    getLayerFootprintOffset(layer, look = 'pixel') {
        // A turned image or text layer: its bounding box shares its center.
        if (typeof this._layerTurnDeg === 'function' && this._layerTurnDeg(layer)) {
            const b = this.getLayerBounds(layer);
            const t = this._layerTurnSize(layer, b.width, b.height);
            return { dx: (b.width - t.w) / 2, dy: (b.height - t.h) / 2 };
        }
        const deg = look === 'show' ? this.showLookTurnDeg(layer) : this.pixelMapTurnDeg(layer);
        if (deg !== 90 && deg !== 270) return { dx: 0, dy: 0 };
        const b = this.getLayerBounds(layer);
        return { dx: (b.width - b.height) / 2, dy: (b.height - b.width) / 2 };
    }

    // Map a point from rotated display space back to the screen's unrotated
    // content space, for panel hit-testing under rotation. Identity if unrotated.
    _unrotatePointForLayer(px, py, layer) {
        const g = this._layerRotationGeom(layer);
        if (g.deg !== 90 && g.deg !== 180 && g.deg !== 270) return { x: px, y: py };
        // inverse of the in-place center rotation
        const dx = px - g.cx;
        const dy = py - g.cy;
        const rad = -g.deg * Math.PI / 180;
        const cos = Math.cos(rad), sin = Math.sin(rad);
        return { x: g.cx + (dx * cos - dy * sin), y: g.cy + (dx * sin + dy * cos) };
    }

    // v0.11.0: the forward direction of _unrotatePointForLayer - a point in the
    // screen's own unrotated content space, mapped to where the rotated render
    // actually puts it. The per-layer render pass never needs this (it rotates
    // the whole ctx and keeps drawing in unrotated coords), but the cross-member
    // path overlay does: it draws OUTSIDE any one member's transform, so it has
    // to bake each member's own rotation into the points it hands the renderer.
    // Identity if unrotated, so an unrotated project pays nothing for it.
    _rotatePointForLayer(px, py, layer) {
        return this._drawnPoint(this._layerDrawFrame(layer), px, py);
    }

    // ── THE ONE MAPPING: a member's own grid -> where that member DRAWS ──────
    //
    // v0.11.0: rotation used to be applied at draw time only - the per-layer
    // render pass rotates the whole ctx and keeps drawing in unrotated coords -
    // so anything that RANKED or BOUNDED a member (the wall lattice, the group's
    // union bounds, the drag-select highlight) silently worked in unrotated
    // space and was then drawn inside somebody's rotation transform. On a
    // rotated member that puts the answer a cabinet - or a whole wall - away
    // from the thing it names.
    //
    // `_layerDrawFrame` is that member's draw frame computed ONCE (its rotation
    // pivot and its Show Look render offset); `_drawnPanelRect` maps one cabinet
    // through it. Every consumer goes through this pair so they cannot drift,
    // and it is a strict identity for an unrotated screen with no show offset -
    // which is why an ungrouped, unrotated project pays nothing and changes by
    // nothing.
    //
    // Computing the frame once matters: _layerRotationGeom calls getLayerBounds,
    // which is O(panels), so a per-panel call would make any whole-screen sweep
    // quadratic.
    _layerDrawFrame(layer) {
        const g = this._layerRotationGeom(layer);
        const rot = (g.deg === 90 || g.deg === 180 || g.deg === 270);
        const rad = g.deg * Math.PI / 180;
        return {
            deg: g.deg,
            rot,
            swap: (g.deg === 90 || g.deg === 270),
            cx: g.cx,
            cy: g.cy,
            // Kept exact (not Math.cos of a right angle) when there is no
            // rotation, so the unrotated path is bit-for-bit the identity.
            cos: rot ? Math.cos(rad) : 1,
            sin: rot ? Math.sin(rad) : 0,
            off: this.getLayerRenderOffset(layer),
        };
    }

    // A point in the member's own unrotated content space, rotated the way the
    // render pass rotates it. Does NOT add the render offset - callers that draw
    // inside the per-layer translate must not have it added twice.
    _drawnPoint(frame, px, py) {
        if (!frame.rot) return { x: px, y: py };
        const dx = px - frame.cx;
        const dy = py - frame.cy;
        return {
            x: frame.cx + (dx * frame.cos - dy * frame.sin),
            y: frame.cy + (dx * frame.sin + dy * frame.cos),
        };
    }

    // One cabinet as the {x, y, width, height} rect it is actually DRAWN at,
    // including that member's own rotation and its own Show Look offset.
    //
    // Under a 90/270 rotation the cabinet's footprint swaps width and height;
    // the rect is rebuilt around the ROTATED CENTER so `x + width / 2` - the
    // thing the arrow code and the lattice both ask for - still names the middle
    // of the cabinet as drawn.
    _drawnPanelRect(frame, panel) {
        const pw = Number(panel.width) || 0;
        const ph = Number(panel.height) || 0;
        const w = frame.swap ? ph : pw;
        const h = frame.swap ? pw : ph;
        const c = this._drawnPoint(frame,
            (Number(panel.x) || 0) + pw / 2,
            (Number(panel.y) || 0) + ph / 2);
        return {
            x: c.x + frame.off.dx - w / 2,
            y: c.y + frame.off.dy - h / 2,
            width: w,
            height: h,
            hidden: false,
            row: panel.row,
            col: panel.col,
        };
    }

    // Which of a member's grid axes runs along the DRAWN x axis, and which along
    // the drawn y. A 90/270 turn trades them: that member's rows become the
    // wall's columns. Used to group cabinets into drawn columns/rows before
    // their positions are ranked, so a half-tile still shares its slot with the
    // full cabinets beside it.
    _drawnColKey(frame, panel) { return frame.swap ? panel.row : panel.col; }
    _drawnRowKey(frame, panel) { return frame.swap ? panel.col : panel.row; }

    // A wall's columns ('x') or rows ('y') as a group's rulers number them
    // (the binder's _bRulersAcross, the swap list's Col and Row on a
    // grouped screen): its members' cabinets where they draw on `view` -
    // each member's render offset on that view (its Show Look place)
    // included - gathered by their centers, in the front's order.
    // { bands: [{ c, a, b, tol }], offs: Map(layer -> { dx, dy }),
    // drawn(layer, panel) -> { a, s } }. `turned`: each member's cabinets
    // where `view`'s turn draws them (the rulers' places), not where they
    // stand unturned; 'pixel' or 'hung' names the turn instead (the IDM
    // Locator's switch, _turnSource). The view is borrowed for the
    // measuring and put back.
    wallBands(layers, view, axis, turned = false) {
        const offs = new Map(), frames = new Map();
        const was = this.viewMode;
        try {
            this.viewMode = view;
            for (const l of layers) {
                offs.set(l, typeof this.getLayerRenderOffset === 'function' ? this.getLayerRenderOffset(l) : { dx: 0, dy: 0 });
                if (turned && typeof this._layerDrawFrame === 'function') {
                    frames.set(l, (turned === 'pixel' || turned === 'hung') && typeof this._withTurn === 'function'
                        ? this._withTurn(turned, () => this._layerDrawFrame(l)) : this._layerDrawFrame(l));
                }
            }
        } finally { this.viewMode = was; }
        const drawn = (l, p) => {
            const fr = frames.get(l);
            if (fr && fr.rot) {
                const d = this._drawnPanelRect(fr, p);
                return axis === 'x' ? { a: d.x, s: d.width } : { a: d.y, s: d.height };
            }
            const off = offs.get(l) || { dx: 0, dy: 0 };
            return axis === 'x' ? { a: p.x + off.dx, s: p.width || 0 } : { a: p.y + off.dy, s: p.height || 0 };
        };
        const spans = [];
        for (const l of layers) {
            for (const p of (l.panels || [])) {
                if (!p || p.hidden) continue;
                spans.push(drawn(l, p));
            }
        }
        if (!spans.length) return { bands: [], offs, drawn };
        const tol = Math.max(1, Math.min(...spans.map(x => x.s || 1)) / 2);
        const bands = [];
        for (const x of spans.slice().sort((u, v) => (u.a + u.s / 2) - (v.a + v.s / 2))) {
            const c = x.a + x.s / 2, last = bands[bands.length - 1];
            if (last && c - last.c <= tol) { last.a = Math.min(last.a, x.a); last.b = Math.max(last.b, x.a + x.s); }
            else bands.push({ c, a: x.a, b: x.a + x.s, tol });
        }
        return { bands, offs, drawn };
    }

    // The screens of `layers` that touch on `view`, as pieces: each piece
    // the screens whose edges meet (side by side or one above another,
    // sharing some length of edge; a corner alone is not touching), the
    // ones touching those, and on, the way a group's stacked wall is found
    // for its curve (app-curve _curveStack). Each screen is where its shown
    // cabinets draw (wallBands' drawn: its place on `view`, and its turn
    // there when `turned`). [[layer, ...], ...], every piece in the
    // order `layers` gives, the pieces by their first screen. A screen
    // with no cabinets shown is a piece of its own.
    wallPieces(layers, view, turned = false) {
        const xs = this.wallBands(layers, view, 'x', turned);
        const ys = this.wallBands(layers, view, 'y', turned);
        const rects = new Map();
        for (const l of layers) {
            let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
            for (const p of (l.panels || [])) {
                if (!p || p.hidden) continue;
                const dx = xs.drawn(l, p), dy = ys.drawn(l, p);
                x0 = Math.min(x0, dx.a); x1 = Math.max(x1, dx.a + dx.s);
                y0 = Math.min(y0, dy.a); y1 = Math.max(y1, dy.a + dy.s);
            }
            rects.set(l, x0 <= x1 ? { x0, x1, y0, y1 } : null);
        }
        // edges meeting within a pixel, along a shared length of more than one
        const touch = (a, b) => {
            if (!a || !b) return false;
            const alongY = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1;
            const alongX = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1;
            const meetX = a.x0 <= b.x1 + 1 && b.x0 <= a.x1 + 1;
            const meetY = a.y0 <= b.y1 + 1 && b.y0 <= a.y1 + 1;
            return (alongY && meetX) || (alongX && meetY);
        };
        const pieces = [], placed = new Set();
        for (const l of layers) {
            if (placed.has(l)) continue;
            const piece = [l];
            placed.add(l);
            for (let k = 0; k < piece.length; k++) {
                const r = rects.get(piece[k]);
                for (const m of layers) {
                    if (!placed.has(m) && touch(r, rects.get(m))) { piece.push(m); placed.add(m); }
                }
            }
            pieces.push(layers.filter(m => piece.includes(m)));
        }
        return pieces;
    }

    // Undo a layer's own rotation for the duration of `fn`, WITHOUT its own
    // save/restore - the caller's surrounding ctx.save() pops it. Returns true
    // if anything was applied.
    //
    // The render loop wraps each member's pass in _beginLayerRotation, which
    // turns the ctx about THAT member's center. Anything measured in the WALL's
    // frame (a group's union bounds) must not be turned about one member's
    // center, so it cancels the rotation first and draws in the same space it
    // measured in.
    _unrotateLayerInPlace(layer) {
        if (!this._layerRotating) return false;
        const g = this._layerRotationGeom(layer);
        if (g.deg !== 90 && g.deg !== 180 && g.deg !== 270) return false;
        this.ctx.translate(g.cx, g.cy);
        this.ctx.rotate(-g.deg * Math.PI / 180);
        this.ctx.translate(-g.cx, -g.cy);
        return true;
    }

    /**
     * Layer bounds in the *currently active view's* coordinate space.
     * For pixel-map / cabinet-id this matches getLayerBounds (processor
     * coords). For show-look / data-flow / power it shifts by the layer's
     * showOffset - offset_x/y delta so selection rects, hit-tests, and
     * magnetic snap line up with the rendered position.
     */
    /**
     * Multi-canvas (v0.8 Slice 3): draw a single canvas's dashed outline at
     * the origin of the current ctx (caller is expected to have already
     * translated to canvas.workspace_x/y). The outline color matches
     * canvas.color; the active canvas gets a 1.5x bolder stroke. Skipped in
     * exportMode by the caller.
     *
     * Uses the canvas's own raster_width/raster_height (not the renderer's
     * project-level rasterWidth) so each canvas's rect reflects its own
     * size, even though Slice 3 keeps the source-of-truth at project root
     * for the active canvas; per-canvas raster sizes are read straight from
     * the canvas object here.
     */
    _drawCanvasOutline(canvas, isActive) {
        if (!canvas) return;
        // For Slice 3, pixel-map / cabinet-id views use raster_width/height;
        // show-look / data-flow / power use show_raster_width/height. Falls
        // back to raster_width/height if the show-raster fields are missing.
        const useShow = this.isShowLookView();
        const w = (useShow && canvas.show_raster_width) || canvas.raster_width || 0;
        const h = (useShow && canvas.show_raster_height) || canvas.raster_height || 0;
        if (w <= 0 || h <= 0) return;
        const color = canvas.color || '#ff0000';
        const isCrossDropTarget = !!(this._crossCanvasDropTarget
            && this._crossCanvasDropTarget.id === canvas.id);
        this.ctx.save();
        if (isCrossDropTarget) {
            // Slice 7 hint: brighten outline + faint fill so the user sees
            // where their shift+drag will land.
            this.ctx.fillStyle = color + '22';
            this.ctx.fillRect(0, 0, w, h);
        }
        this.ctx.strokeStyle = color;
        const baseLW = Math.max(3, 5 / this.zoom);
        this.ctx.lineWidth = isCrossDropTarget ? baseLW * 2.2
            : (isActive ? baseLW * 1.5 : baseLW);
        this.ctx.setLineDash([10, 5]);
        this.ctx.strokeRect(0, 0, w, h);
        this.ctx.setLineDash([]);
        this.ctx.restore();
    }

    /**
     * Faint background tint for the active canvas. Painted BEFORE layers
     * (so layers paint over it) so the tint is visible only in empty
     * regions of the active canvas's raster.
     */
    _drawActiveCanvasTint(canvas) {
        if (!canvas) return;
        const useShow = this.isShowLookView();
        const w = (useShow && canvas.show_raster_width) || canvas.raster_width || 0;
        const h = (useShow && canvas.show_raster_height) || canvas.raster_height || 0;
        if (w <= 0 || h <= 0) return;
        const color = canvas.color || '#ff0000';
        // ~6% alpha (0F in 8-digit hex). Caller already translated to canvas
        // origin, so fill at (0, 0).
        this.ctx.save();
        this.ctx.fillStyle = color + '0F';
        this.ctx.fillRect(0, 0, w, h);
        this.ctx.restore();
    }

    getLayerBoundsInActiveView(layer) {
        const b = this.getLayerBounds(layer);
        const { dx, dy } = this.getLayerRenderOffset(layer);
        return { x: b.x + dx, y: b.y + dy, width: b.width, height: b.height };
    }

    /**
     * Render-time translation to apply to a layer's geometry so it appears
     * at its show position in show-look / data-flow / power. Returns
     * {dx: 0, dy: 0} for pixel-map / cabinet-id (no shift).
     */
    getLayerRenderOffset(layer) {
        // (one screen's own picture, turned back upright: its group's other
        // screens stand round it as they do on the tab, _soloTurn)
        const solo = !this._turnOverride && this.soloScreen && this.soloScreen.offs.get(layer);
        if (solo) return solo;
        if (!layer || !this.isShowLookView()) return { dx: 0, dy: 0 };
        const procX = Number(layer.offset_x) || 0;
        const procY = Number(layer.offset_y) || 0;
        const showX = (layer.showOffsetX !== null && layer.showOffsetX !== undefined)
            ? Number(layer.showOffsetX) : procX;
        const showY = (layer.showOffsetY !== null && layer.showOffsetY !== undefined)
            ? Number(layer.showOffsetY) : procY;
        return { dx: showX - procX, dy: showY - procY };
    }

    getLayerBounds(layer) {
        // NOTE: returns RAW processor-coords bounds (not shifted by Show Look
        // offset). Most callers use this for things drawn INSIDE the per-layer
        // ctx.translate(dx, dy) block in render(), so adding dx here would
        // double-shift them. Callers that operate OUTSIDE the per-layer
        // translate (selection bounding box, hit-test, magnetic snap, layer
        // drag overlay) should use getLayerBoundsInActiveView(layer) instead,
        // which adds the active view's render offset.
        if (layer && (layer.type || 'screen') === 'text') {
            return {
                x: Number(layer.offset_x) || 0,
                y: Number(layer.offset_y) || 0,
                width: Number(layer.textWidth) || 400,
                height: Number(layer.textHeight) || 100
            };
        }
        if (layer && (layer.type || 'screen') === 'image') {
            const scale = Number(layer.imageScale) || 1;
            const width = (Number(layer.imageWidth) || 0) * scale;
            const height = (Number(layer.imageHeight) || 0) * scale;
            return {
                x: Number(layer.offset_x) || 0,
                y: Number(layer.offset_y) || 0,
                width,
                height
            };
        }
        if (layer && Array.isArray(layer.panels) && layer.panels.length > 0) {
            let minX = Infinity;
            let minY = Infinity;
            let maxX = -Infinity;
            let maxY = -Infinity;
            layer.panels.forEach(panel => {
                const x1 = Number(panel.x) || 0;
                const y1 = Number(panel.y) || 0;
                const x2 = x1 + (Number(panel.width) || 0);
                const y2 = y1 + (Number(panel.height) || 0);
                if (x1 < minX) minX = x1;
                if (y1 < minY) minY = y1;
                if (x2 > maxX) maxX = x2;
                if (y2 > maxY) maxY = y2;
            });
            return {
                x: minX,
                y: minY,
                width: maxX - minX,
                height: maxY - minY
            };
        }
        const width = (Number(layer.columns) || 0) * (Number(layer.cabinet_width) || 0);
        const height = (Number(layer.rows) || 0) * (Number(layer.cabinet_height) || 0);
        return {
            x: Number(layer.offset_x) || 0,
            y: Number(layer.offset_y) || 0,
            width,
            height
        };
    }
    
    // When the canvas under the cursor is in Back perspective, its content
    // is flipped horizontally for display only. Mouse coordinates are still
    // in un-mirrored screen space, so we have to flip them back into layer
    // coordinates before any hit-testing / drag math. v0.8.6: per-canvas
    //, find the canvas under the cursor and mirror around its own right
    // edge. Points outside any canvas (or over an unmirrored canvas) pass
    // through unchanged.
    _unmirrorWorldX(worldX, worldY) {
        if (!this.isMirroredView()) return worldX;
        // Legacy single-canvas projects: keep the old workspace-bbox mirror.
        const arr = (window.app && window.app.project && window.app.project.canvases) || [];
        if (!Array.isArray(arr) || arr.length === 0) {
            const k = this._mirrorAxisX();
            return k - worldX;
        }
        if (worldY == null) {
            // Caller didn't pass worldY (legacy callsite). Fall back to the
            // active canvas, since most interactions happen in it.
            const active = (window.app && typeof window.app._activeCanvas === 'function')
                ? window.app._activeCanvas() : null;
            if (active && this._isCanvasMirrored(active)) {
                const ws = this._canvasWorkspace(active);
                const useShow = this.isShowLookView();
                const w = (useShow && active.show_raster_width) || active.raster_width || 0;
                return 2 * ws.wx + w - worldX;
            }
            return worldX;
        }
        const c = this._canvasAtPoint(worldX, worldY);
        if (!c || !this._isCanvasMirrored(c)) return worldX;
        const ws = this._canvasWorkspace(c);
        const useShow = this.isShowLookView();
        const w = (useShow && c.show_raster_width) || c.raster_width || 0;
        return 2 * ws.wx + w - worldX;
    }

    /**
     * Legacy mirror axis for pre-Slice-1 single-canvas projects only.
     * Multi-canvas projects (v0.8+) mirror per-canvas around each canvas's
     * own right edge, see _unmirrorWorldX and the per-canvas mirror block
     * inside the render loop.
     */
    _mirrorAxisX() {
        const bb = this._workspaceBounds();
        return 2 * (bb.x || 0) + (bb.width || this.rasterWidth);
    }

    /**
     * Slice 4: hit-test a workspace point against the visible canvases.
     * Returns the first canvas (in array order, earlier wins on overlap)
     * whose rect contains (worldX, worldY), or null. Uses the same per-mode
     * raster fields _drawCanvasOutline does, including the workspace_x/y
     * offset so the rect is in workspace coords (matching worldX/worldY).
     */
    _canvasAtPoint(worldX, worldY) {
        if (!window.app || !window.app.project) return null;
        const arr = window.app.project.canvases;
        if (!Array.isArray(arr) || arr.length === 0) return null;
        const useShow = this.isShowLookView();
        for (const c of arr) {
            if (!c || c.visible === false) continue;
            const w = (useShow && c.show_raster_width) || c.raster_width || 0;
            const h = (useShow && c.show_raster_height) || c.raster_height || 0;
            if (w <= 0 || h <= 0) continue;
            // v0.8.5.3: Show Look uses its own workspace position when set.
            const ws = this._canvasWorkspace(c);
            const x = ws.wx;
            const y = ws.wy;
            if (worldX >= x && worldX <= x + w && worldY >= y && worldY <= y + h) {
                return c;
            }
        }
        return null;
    }

    /**
     * Slice 5: hit-test a workspace point against the dashed outline edges
     * of visible canvases. Returns the first canvas whose outline edge is
     * within EDGE_HIT_PX (screen pixels, converted to world units via
     * /this.zoom) of (worldX, worldY), or null.
     *
     * "Edge" = within `tol` of any of the four edges of the canvas rect,
     * but the point must also be inside the rect-with-tolerance overall
     * (so corners count). Inside the canvas body (more than `tol` away
     * from every edge) does NOT count, that's reserved for body-click
     * activate / panel selection.
     */
    _canvasEdgeAtPoint(worldX, worldY) {
        if (!window.app || !window.app.project) return null;
        const arr = window.app.project.canvases;
        if (!Array.isArray(arr) || arr.length === 0) return null;
        const EDGE_HIT_PX = 6;
        const tol = EDGE_HIT_PX / Math.max(this.zoom, 0.0001);
        const useShow = this.isShowLookView();
        for (const c of arr) {
            if (!c || c.visible === false) continue;
            const w = (useShow && c.show_raster_width) || c.raster_width || 0;
            const h = (useShow && c.show_raster_height) || c.raster_height || 0;
            if (w <= 0 || h <= 0) continue;
            // v0.8.5.3: Show Look uses its own workspace position when set.
            const ws = this._canvasWorkspace(c);
            const x = ws.wx;
            const y = ws.wy;
            // Outer bounds (rect + tol on every side)
            if (worldX < x - tol || worldX > x + w + tol) continue;
            if (worldY < y - tol || worldY > y + h + tol) continue;
            // Inside any of the four edge bands?
            const nearLeft   = Math.abs(worldX - x)       <= tol;
            const nearRight  = Math.abs(worldX - (x + w)) <= tol;
            const nearTop    = Math.abs(worldY - y)       <= tol;
            const nearBottom = Math.abs(worldY - (y + h)) <= tol;
            if (nearLeft || nearRight || nearTop || nearBottom) {
                return c;
            }
        }
        return null;
    }
    
    /**
     * v0.8 multi-canvas: return the workspace translate ({wx, wy}) for the
     * canvas a layer belongs to. Layers without a canvas_id (legacy / orphan)
     * and projects with no canvases array fall back to (0, 0) so single-canvas
     * behavior is unchanged.
     */
    /**
     * v0.8.5.3: which workspace position does this canvas use in the active
     * view? Show Look (and Data + Power, which render at the show layout)
     * use `show_workspace_x/y` when set; otherwise mirror `workspace_x/y`.
     * Pixel Map / Cabinet ID always use `workspace_x/y`. Returns {wx, wy}.
     */
    _canvasWorkspace(canvas) {
        if (!canvas) return { wx: 0, wy: 0 };
        if (this.isShowLookView()) {
            const swx = canvas.show_workspace_x;
            const swy = canvas.show_workspace_y;
            return {
                wx: (swx == null ? (canvas.workspace_x || 0) : (swx || 0)),
                wy: (swy == null ? (canvas.workspace_y || 0) : (swy || 0)),
            };
        }
        return { wx: canvas.workspace_x || 0, wy: canvas.workspace_y || 0 };
    }

    /**
     * v0.8.5: which canvas does this layer "live in" for the active view?
     * Pixel Map / Cabinet ID always use the processor canvas (canvas_id).
     * Show Look / Data / Power use the layer's `show_canvas_id` override
     * (set by Show Look cross-canvas drops); when null/missing, falls back
     * to canvas_id so the layer mirrors its Pixel Map canvas.
     */
    _effectiveLayerCanvasId(layer) {
        if (!layer) return null;
        if (this.isShowLookView() && layer.show_canvas_id) {
            return layer.show_canvas_id;
        }
        return layer.canvas_id || null;
    }

    _layerCanvasOffset(layer) {
        if (!layer || !window.app || !window.app.project) return { wx: 0, wy: 0 };
        const arr = window.app.project.canvases;
        if (!Array.isArray(arr) || arr.length === 0) return { wx: 0, wy: 0 };
        const cid = this._effectiveLayerCanvasId(layer);
        if (!cid) return { wx: 0, wy: 0 };
        for (const c of arr) {
            if (c && c.id === cid) {
                // v0.8.5.3: Show Look uses its own canvas workspace position.
                return this._canvasWorkspace(c);
            }
        }
        return { wx: 0, wy: 0 };
    }

    // ── Screen groups (v0.11.0): the canvas half ──────────────────────────
    //
    // Step 2 built the roll-up (app-screen-info.js getGroupTotals). A group is
    // ONE screen that had to be built from more than one layer, because the
    // per-layer grid is uniform: a wall of 1m JP5 cabinets AND 0.5m standard
    // cabinets is two layers no matter how it reads on site. The geometry has
    // always been right; what was wrong is that it DREW, SELECTED and MOVED as
    // two screens. So: one label over the group's bounding box, clicking any
    // member selects them all, and dragging any member moves the whole group
    // in one undo step. Members still draw their own cabinets - only the label
    // consolidates.
    //
    // Every helper here returns null / [] / false for an ungrouped layer, so a
    // project without groups takes exactly the paths it took before.

    _groupForLayer(layer) {
        if (!layer || !layer.group_id) return null;
        if (!window.app || typeof window.app.resolveGroup !== 'function') return null;
        return window.app.resolveGroup(layer.group_id);
    }

    // The members of `layer`'s group that this view actually draws: screens,
    // not hidden, and on the same effective canvas as `layer` (a group split
    // across canvases would otherwise union bounds across two workspaces).
    // Returned in the group's own order, which is the order the user built it.
    _groupDrawnMembers(layer) {
        const g = this._groupForLayer(layer);
        if (!g || !window.app || typeof window.app.getGroupMembers !== 'function') return [];
        const cid = this._effectiveLayerCanvasId(layer);
        return window.app.getGroupMembers(g).filter(m => m
            && (m.type || 'screen') === 'screen'
            && m.visible !== false
            && this._effectiveLayerCanvasId(m) === cid);
    }

    // Which name a grouped wall carries on the canvas. 'group' (the default,
    // and the v0.11.0 behavior): ONE name - the group's - over the whole
    // wall. 'screens': every member keeps its own name, the way the wall
    // read before it was grouped. 'both': the group's name headlines the
    // wall AND every member keeps its own. Stored on the GROUP, per tab
    // (2026-11-04: "individually change screens, group or both per group"),
    // and the exports simply bake whatever the canvas draws: the value of
    // `layer`'s group for the view being drawn (app.groupNameDisplayFor, the
    // one reader, which falls back to the show-wide value). No layer given
    // (the headline drag's hit test): the current layer's group.
    _groupNameMode(layer) {
        const app = window.app;
        const subject = layer === undefined ? (app && app.currentLayer) : layer;
        const group = subject ? this._groupForLayer(subject) : null;
        const m = app && app.project && (typeof app.groupNameDisplayFor === 'function'
            ? app.groupNameDisplayFor(this.viewMode, group) : app.project.groupNameDisplay);
        return (m === 'screens' || m === 'both') ? m : 'group';
    }

    // The per-view screen-name offset field pair for the CURRENT view. One
    // authority for the mapping the drag handlers and the group-name drag
    // both need; the field names are the same whether they sit on a layer
    // (a screen's own name) or on a group (the group's headline).
    _screenNameOffsetFields() {
        switch (this.viewMode) {
            case 'cabinet-id': return { x: 'screenNameOffsetXCabinet', y: 'screenNameOffsetYCabinet' };
            case 'data-flow': return { x: 'screenNameOffsetXDataFlow', y: 'screenNameOffsetYDataFlow' };
            case 'power': return { x: 'screenNameOffsetXPower', y: 'screenNameOffsetYPower' };
            case 'rigging': return { x: 'screenNameOffsetXRigging', y: 'screenNameOffsetYRigging' };
            case 'show-look': return { x: 'screenNameOffsetXShowLook', y: 'screenNameOffsetYShowLook' };
            default: return { x: 'screenNameOffsetXPixelMap', y: 'screenNameOffsetYPixelMap' };
        }
    }

    // Who draws the group's single label, and whose label settings it uses.
    // Null unless `layer` is in a group with at least two drawn members - a
    // group of one has nothing to consolidate and keeps its own label.
    //   cfg   the group's FIRST member. Members can disagree on the label
    //         toggles, sizes and colors; the first member wins, the same way
    //         the group's name replaces the members' names.
    //   host  the LAST member in render order. The label is drawn in that
    //         member's pass so it lands on top of every member's cabinets.
    //         Hosted on the first member, the bottom info bar - which sits
    //         over the LAST member of a stacked wall - would be painted over
    //         by that member's panels a moment later.
    _groupLabelPlan(layer) {
        const members = this._groupDrawnMembers(layer);
        if (members.length < 2) return null;
        const order = (window.app.project && window.app.project.layers) || [];
        const drawn = members.slice().sort((a, b) => order.indexOf(a) - order.indexOf(b));
        return {
            group: this._groupForLayer(layer),
            members,
            cfg: members[0],
            host: drawn[drawn.length - 1],
        };
    }

    // THE WALL'S OWN RECTANGLE - the union of where its members are DRAWN,
    // expressed in the space the HOST layer draws in: renderCircleWithX and
    // renderLayerLabels both run inside the host's per-layer ctx.translate, so
    // each member's footprint is brought back by the host's own render offset.
    //
    // v0.11.0: the footprint, not the bounds. A member carrying a screen
    // rotation is drawn turned about its own center, so its unrotated bounds
    // name a rectangle that is nowhere on the wall - and a 90/270 turn changes
    // the wall's width and height, which is what sizes the circle-and-X.
    // getLayerFootprintInActiveView is exactly "where this member draws", and
    // equals the bounds for an unrotated member, so an unrotated group is
    // unchanged.
    //
    // The two callers must therefore also DRAW in this frame: both cancel the
    // host's rotation (_unrotateLayerInPlace) before using these bounds. Measure
    // the wall, then rotate it about one member's center, and the wall's own
    // center lands off the wall.
    _groupUnionBounds(members, host) {
        const off = this.getLayerRenderOffset(host);
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        members.forEach(m => {
            const b = this.getLayerFootprintInActiveView(m);
            x1 = Math.min(x1, b.x - off.dx);
            y1 = Math.min(y1, b.y - off.dy);
            x2 = Math.max(x2, b.x + b.width - off.dx);
            y2 = Math.max(y2, b.y + b.height - off.dy);
        });
        if (!isFinite(x1)) return this.getLayerBounds(host);
        return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
    }

    // Where the 'both' name display's group headline will land, in `member`'s
    // own drawing frame - the box a member's name must keep clear of. The
    // member passes draw BEFORE the host draws the headline, so the box is
    // predicted with a lean restatement of renderLayerLabels' name layout
    // rather than read back from a previous frame (a stale read would come
    // apart in exports, which render each view exactly once). Null when the
    // headline is not drawn at all on this tab.
    _bothModeGroupNameBox(plan, member) {
        const cfg = plan.cfg;
        const group = plan.group || {};
        // Per-tab name visibility, the same fallback chain the label uses.
        let shown;
        if (this.viewMode === 'cabinet-id') {
            shown = cfg.showLabelNameCabinet !== undefined ? cfg.showLabelNameCabinet
                : (cfg.showLabelName !== undefined ? cfg.showLabelName : true);
        } else if (this.viewMode === 'data-flow') {
            shown = cfg.showLabelNameDataFlow !== undefined ? cfg.showLabelNameDataFlow
                : (cfg.showLabelName !== undefined ? cfg.showLabelName : true);
        } else if (this.viewMode === 'power') {
            shown = cfg.showLabelNamePower !== undefined ? cfg.showLabelNamePower
                : (cfg.showLabelName !== undefined ? cfg.showLabelName : true);
        } else if (this.viewMode === 'rigging') {
            shown = cfg.showLabelNameRigging !== undefined ? cfg.showLabelNameRigging
                : (cfg.showLabelName !== undefined ? cfg.showLabelName : true);
        } else {
            shown = cfg.showLabelName !== undefined ? cfg.showLabelName : true;
        }
        if (!shown) return null;
        const name = group.name || cfg.name || '';
        if (!name) return null;

        const bounds = this._groupUnionBounds(plan.members, member);
        const padding = 6;
        const fontSize = cfg.labelsFontSize || 30;
        let nameSize = fontSize;
        if (this.viewMode === 'cabinet-id') nameSize = cfg.screenNameSizeCabinet || 14;
        else if (this.viewMode === 'data-flow') nameSize = cfg.screenNameSizeDataFlow || 14;
        else if (this.viewMode === 'power') nameSize = cfg.screenNameSizePower || 14;
        else if (this.viewMode === 'rigging') nameSize = cfg.screenNameSizeRigging || 30;
        // 2026-09-23: the same wrap the draw applies (_wrapLabelLine) -
        // the name's plate is as wide as its widest line and as tall as all
        // of them, measured against the wall's inner width.
        const maxLabelWidth = Math.max(bounds.width - padding * 2, 1);
        const prevFont = this.ctx.font;
        this.ctx.font = `bold ${nameSize}px ${projectFontFamily()}`;
        const nameLines = this._wrapLabelLine(name, maxLabelWidth);
        let nameTextWidth = 0;
        nameLines.forEach(line => {
            nameTextWidth = Math.max(nameTextWidth, this.ctx.measureText(line).width);
        });
        const nameWidth = nameTextWidth + padding * 2;
        const nameHeight = nameLines.length * (nameSize + 4) + padding * 2;
        // The port / circuit line under the headline, wrapped the same way,
        // so the dodge clears every line of it and not just the first.
        let infoLines = 0;
        if (this.viewMode === 'data-flow' || this.viewMode === 'power') {
            const gt = (window.app && typeof window.app.getGroupTotals === 'function')
                ? window.app.getGroupTotals(plan.group, this._effectiveLayerCanvasId(member))
                : null;
            const line = this._groupCenterInfoLine(plan, gt);
            if (line) infoLines = this._wrapLabelLine(line, maxLabelWidth).length;
        }
        this.ctx.font = prevFont;

        const f = this._screenNameOffsetFields();
        const offX = this._mirror ? -(group[f.x] || 0) : (group[f.x] || 0);
        const offY = group[f.y] || 0;
        const centerX = bounds.x + bounds.width / 2;
        const centerY = bounds.y + bounds.height / 2;

        // The dodge must clear the headline's WHOLE center stack - the name
        // plus whatever rides under it (the size/weight lines on Pixel Map,
        // the port/circuit line on Data and Power) - or a member name pushed
        // past the name box just lands behind the next line down.
        let stackBelow = 0;   // stack height below the name box's own bottom
        if (this.viewMode === 'pixel-map') {
            let lines = 0;
            if (cfg.showLabelSizePx) lines++;
            if (cfg.showLabelSizeM) lines++;
            if (cfg.showLabelSizeFt) lines++;
            if (cfg.showLabelWeight) lines++;
            if (lines > 0) stackBelow = 5 + lines * (fontSize + 4) + padding * 2;
        } else if (this.viewMode === 'show-look') {
            // Show Look's Screen Size line (#124), stacked as on Pixel Map.
            if (cfg.showLabelSizePxShowLook) stackBelow = 5 + (fontSize + 4) + padding * 2;
        } else if (infoLines > 0) {
            stackBelow = 5 + infoLines * (nameSize + 4) + padding * 2;
        }
        // Pixel Map (and Show Look) center name + lines as one stack, so the
        // name box sits above center by half the lines' height. Every other
        // tab centers the name itself and hangs the info line beneath it.
        let boxCenterY = centerY;
        if (this.viewMode === 'pixel-map' || this.viewMode === 'show-look') {
            boxCenterY = centerY - (nameHeight + stackBelow) / 2 + nameHeight / 2;
        }

        // The same edge clamp the real draw applies, against the union.
        const _clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi));
        const cx = _clamp(centerX + offX, bounds.x + nameWidth / 2, bounds.x + bounds.width - nameWidth / 2);
        const cy = _clamp(boxCenterY + offY, bounds.y + nameHeight / 2, bounds.y + bounds.height - nameHeight / 2);
        return {
            x1: cx - nameWidth / 2, y1: cy - nameHeight / 2,
            x2: cx + nameWidth / 2, y2: cy + nameHeight / 2 + stackBelow,
        };
    }

    // Pull every selected layer's group peers into the selection. This extends
    // the existing multi-select Set - the same one the marquee fills - rather
    // than adding a second selection path, so the sidebar, the selection
    // bounding boxes and the layer drag all keep reading one source of truth.
    // Returns true when it actually added something.
    _extendSelectionToGroups() {
        if (!window.app || !window.app.selectedLayerIds) return false;
        const layers = (window.app.project && window.app.project.layers) || [];
        const selected = layers.filter(l => window.app.selectedLayerIds.has(l.id));
        let added = false;
        selected.forEach(l => {
            const g = this._groupForLayer(l);
            if (!g || typeof window.app.getGroupMembers !== 'function') return;
            window.app.getGroupMembers(g).forEach(m => {
                if (!m || m.visible === false) return;
                if (window.app.selectedLayerIds.has(m.id)) return;
                window.app.selectedLayerIds.add(m.id);
                added = true;
            });
        });
        // Screen Info was filled for the screen clicked alone; refill it for
        // the whole group. Left stale it showed one member's columns as if
        // every member shared them, and the next edit of any field wrote them
        // to all (2026-10-02: a cabinet height change turned a 20-wide member
        // into 21).
        if (added && typeof window.app.loadLayerToInputs === 'function') window.app.loadLayerToInputs();
        return added;
    }

    // Click-select from the canvas: selects the layer exactly as before, then
    // widens to its group so a grouped wall selects - and therefore drags - as
    // the one screen it is.
    _selectLayerFromCanvas(layer) {
        if (!window.app || !layer || typeof window.app.selectLayer !== 'function') return;
        // A screen picked on the canvas moves with its group, even one picked
        // in the Screens list a moment ago (#125, _listPickedMember).
        window.app._listPickedLayerId = null;
        window.app.selectLayer(layer);
        if (!this._extendSelectionToGroups()) return;
        // selectLayer already refreshed for the single-layer selection; repeat
        // the cheap parts so the sidebar and the selection boxes show the peers.
        if (typeof window.app.renderLayers === 'function') window.app.renderLayers();
        this.render();
    }

    // A press on a cabinet of the group whose one screen was picked in the
    // Screens list (#125, app _listPickedMember) is a canvas pick of the
    // group (the owner's ruling, 2026-11-12: "Cabinet click is whole
    // group"). The paths that select on a press skip the screen that is
    // already current - the list-picked one - so this ends the pick and
    // widens the selection to the group, as _selectLayerFromCanvas does,
    // keeping the current screen (it may own the run being drawn). The list
    // stays the one way to move a member alone. True when it did.
    _endListPickOnCabinet(layer) {
        const app = window.app;
        if (!app || !layer || typeof app._listPickedMember !== 'function') return false;
        const picked = app._listPickedMember();
        if (!picked || layer.group_id == null || layer.group_id !== picked.group_id) return false;
        app._listPickedLayerId = null;
        // The fields and the note follow the group even when no peer joins
        // (a hidden one stays out of the selection).
        if (!this._extendSelectionToGroups() && typeof app.loadLayerToInputs === 'function') app.loadLayerToInputs();
        if (typeof app.renderLayers === 'function') app.renderLayers();
        this.render();
        return true;
    }

    // Cmd/Ctrl+click from the canvas: toggle the clicked layer in/out of the
    // multi-selection (the same selectedLayerIds Set the sidebar's Ctrl-click
    // uses, so bulk edits / group actions / totals downstream see one model).
    // The toggle UNIT is whatever a plain click would select: the whole group
    // when the clicked layer is a grouped member, the single layer otherwise.
    // So toggling an unselected member brings its whole group in, and toggling
    // a selected member takes the whole group out. Ungrouped layers delegate
    // to the app's own toggleLayerSelection so canvas and sidebar stay one
    // behavior. Selection is view state - no saveState anywhere on this path.
    _toggleLayerSelectionFromCanvas(layer) {
        const app = window.app;
        if (!app || !layer) return;
        app._listPickedLayerId = null;   // (#125, _listPickedMember)
        let unit = null;
        const g = this._groupForLayer(layer);
        if (g && typeof app.getGroupMembers === 'function') {
            const members = app.getGroupMembers(g)
                .filter(m => m && m.visible !== false);
            if (members.length > 1 && members.some(m => m.id === layer.id)) {
                unit = members;
            }
        }
        if (!unit) {
            if (typeof app.toggleLayerSelection === 'function') {
                app.toggleLayerSelection(layer);
            }
            return;
        }
        if (!app.selectedLayerIds) app.selectedLayerIds = new Set();
        const sel = app.selectedLayerIds;
        if (sel.has(layer.id)) {
            // Toggling a selected member OUT removes its whole group.
            unit.forEach(m => sel.delete(m.id));
            if (app.currentLayer && !sel.has(app.currentLayer.id)) {
                const nextId = app._firstSelectedId();
                app.currentLayer = nextId
                    ? (app.project.layers.find(l => l.id === nextId) || null)
                    : null;
                app.lastSelectedLayerId = app.currentLayer ? app.currentLayer.id : null;
            }
        } else {
            unit.forEach(m => sel.add(m.id));
            app.currentLayer = layer;
            app.lastSelectedLayerId = layer.id;
            if (!app.selectionAnchorLayerId) app.selectionAnchorLayerId = layer.id;
            // Same preserveSelection contract as toggleLayerSelection, so a
            // cross-canvas multi-selection survives the canvas activation.
            if (typeof app._activateCanvasForLayer === 'function') {
                app._activateCanvasForLayer(layer, { preserveSelection: true });
            }
        }
        if (typeof app._screenSelectionChanged === 'function') app._screenSelectionChanged();
        if (typeof app.renderLayers === 'function') app.renderLayers();
        if (typeof app.loadLayerToInputs === 'function') app.loadLayerToInputs();
        this.render();
    }

    // Add the group peers of everything in `layers` (in place), and to the
    // app's selection, so a drag started on one member moves the whole group
    // AND mouseup's updateLayers persists every layer the drag actually moved.
    _addGroupPeersToDrag(layers) {
        if (!window.app || !Array.isArray(layers)) return layers;
        const seen = new Set(layers.map(l => l && l.id));
        let added = false;
        layers.slice().forEach(l => {
            const g = this._groupForLayer(l);
            if (!g || typeof window.app.getGroupMembers !== 'function') return;
            window.app.getGroupMembers(g).forEach(m => {
                if (!m || seen.has(m.id) || m.visible === false) return;
                if ((m.type || 'screen') !== 'screen') return;
                seen.add(m.id);
                layers.push(m);
                if (window.app.selectedLayerIds) window.app.selectedLayerIds.add(m.id);
                added = true;
            });
        });
        // As _extendSelectionToGroups: the peers joined the selection, so
        // Screen Info must show the group, not the member pressed on. A
        // member picked alone in the Screens list is the group again (#125):
        // left marked, an undo that narrowed back to it moved it alone.
        if (added) window.app._listPickedLayerId = null;
        if (added && typeof window.app.loadLayerToInputs === 'function') window.app.loadLayerToInputs();
        return layers;
    }

    // ── Screen groups (v0.11.0): paths that cross from member to member ───
    //
    // To the user a group IS one wall, so a hand-drawn port or circuit has to
    // be allowed to run off one member and onto the next. The path still
    // BELONGS to the layer that owns the port/circuit; only the individual
    // step learns where it landed, as `{row, col, layerId}`. app-power.js owns
    // the resolution helpers (resolvePathEntry, getResolvedPathPanels,
    // pathCrossesMembers, ...); everything here CALLS them and degrades to
    // plain single-layer behavior when they are absent, so the renderer never
    // depends on load order.
    //
    // WHY A SEPARATE PASS. renderDataFlowArrows / renderPowerArrows run INSIDE
    // one layer's ctx transform: the canvas workspace translate, the canvas
    // mirror, that layer's Show Look offset and that layer's rotation. Two
    // members with different showOffsetX/Y or different rotation cannot both be
    // correct under one of those, and drawing the line during the OWNER's pass
    // would also let a peer drawn later paint its cabinets over it. So a
    // crossing path is skipped in the per-layer pass, its owner is queued, and
    // after the whole canvas loop has finished we re-enter the same renderers
    // with `_crossMemberPass` set - reusing every line of the drawing code
    // rather than growing a second copy of it that can drift.
    //
    // A path with NO cross-layer entry never reaches any of this: it takes the
    // per-layer branch it always took, expression for expression. That is the
    // whole point - the overwhelming majority of projects have no groups at
    // all, and none of them may change by a pixel.

    // Is a press on `hitLayer` a DRAWING gesture aimed at the current layer,
    // rather than a request to switch to that screen?
    //
    // It is exactly when the user is hand-drawing a port or a circuit and the
    // press landed on a peer member of the owner's group. Without this, the
    // generic "click a panel, that panel's layer becomes currentLayer" step in
    // handleMouseDown fires FIRST and quietly moves the ownership of the path
    // being drawn onto the peer: the click-to-add gate step 6 relaxed with
    // canPathReachLayer would then never see a peer at all (currentLayer would
    // already BE that peer), and a marquee started over the next screen of the
    // wall would fill the peer's port instead of the one the user has open.
    //
    // The currentLayer promotion is suppressed, and so is the canvas
    // activation above it (1.5): a peer is only reachable on the owner's own
    // show canvas, so activating the peer's PROCESSOR canvas could only cull
    // the selection - and the owner with it - when the peer is driven from
    // another processor canvas. Everything outside custom mode is untouched,
    // so clicking a peer to select it works exactly as before whenever the
    // user is not mid-draw.
    _isCustomPathGesture(hitLayer) {
        const app = window.app;
        if (!app || !hitLayer) return false;
        const owner = app.currentLayer;
        if (!owner || owner.id === hitLayer.id) return false;
        // The EDITING predicate, not the pattern: an overridden port open for
        // redrawing draws with exactly the gestures whole-screen custom does.
        const drawing = (this.viewMode === 'data-flow' && app.isCustomFlowEditing && app.isCustomFlowEditing(owner))
            || (this.viewMode === 'power' && app.isCustomPowerEditing && app.isCustomPowerEditing(owner));
        if (!drawing) return false;
        if (typeof app.canPathReachLayer !== 'function') return false;
        return !!app.canPathReachLayer(owner, hitLayer);
    }

    // Is a press on `hitLayer` a Pixel Map CABINET gesture on another selected
    // screen, rather than a request to switch to that screen?
    //
    // The owner's ruling (2026-10-16): with several screens selected, a
    // marquee, a click or a Cmd/Ctrl-click on Pixel Map selects cabinets on
    // any of them. Promoting the pressed screen to currentLayer runs
    // selectLayer, which narrows the selection to that one screen (and its
    // group) and drops the cabinet selection - so the second screen of a
    // selection could never be reached. Only a screen already in the Pixel
    // Map scope (app getPixelMapScopeLayers) counts; pressing an unselected
    // screen still selects it exactly as before. A plain CLICK on another
    // selected screen with no cabinet selection open still picks that screen
    // - decided at mouse-up (canvas-input.js), once a drag is ruled out.
    _isPixelMapCabinetGesture(hitLayer) {
        const app = window.app;
        if (!app || !hitLayer || this.viewMode !== 'pixel-map') return false;
        const current = app.currentLayer;
        if (!current || current.id === hitLayer.id) return false;
        if (typeof app.isPixelMapScopeLayer !== 'function') return false;
        return !!app.isPixelMapScopeLayer(hitLayer);
    }

    // Does a press at this point belong to the custom path being drawn?
    //
    // True only inside a screen the gesture can actually draw on: the screen
    // whose port/circuit is open, or a group peer the path can reach. Anywhere
    // else - empty canvas, an unrelated screen, an image on top - the press is
    // an ordinary layer-level press and mousedown must fall through to the
    // layer marquee below.
    //
    // getLayerAt is the bounds test, and it is the topmost layer at that point,
    // so a text or image layer sitting over the screen takes the press rather
    // than the marquee underneath it - the same occlusion rule Pixel Map's
    // panel drag already follows.
    _customDrawStartsInScope(worldX, worldY) {
        const app = window.app;
        if (!app || !app.currentLayer) return false;
        const hitLayer = this.getLayerAt(worldX, worldY);
        if (!hitLayer) return false;                       // empty canvas
        if (hitLayer.id === app.currentLayer.id) return true;
        return this._isCustomPathGesture(hitLayer);        // reachable peer
    }

    // Is this path one of the crossing ones? False whenever app-power.js has
    // not defined the helper, which is also the honest answer for a project
    // that has never had a group.
    _pathCrossesMembers(ownerLayer, path) {
        const app = window.app;
        if (!app || typeof app.pathCrossesMembers !== 'function') return false;
        return !!app.pathCrossesMembers(ownerLayer, path);
    }

    // A path resolved to {layer, panel} pairs, hidden cabinets dropped, in path
    // order. Falls back to owner-only resolution so this is safe before
    // app-power.js grows getResolvedPathPanels.
    _resolvePathPanels(ownerLayer, path, kind = null) {
        const app = window.app;
        if (!app || !Array.isArray(path)) return [];
        if (typeof app.getResolvedPathPanels === 'function') {
            return app.getResolvedPathPanels(ownerLayer, path, kind) || [];
        }
        return path
            .map(pos => {
                const panel = app.getPanelByRowCol(ownerLayer, pos && pos.row, pos && pos.col);
                return panel && !panel.hidden ? { layer: ownerLayer, panel } : null;
            })
            .filter(Boolean);
    }

    // One resolved cabinet as the geometry the arrow renderers actually read:
    // an {x, y, width, height} rect in the frame the cross-member overlay draws
    // in. That frame is the canvas workspace AFTER the mirror, so it carries
    // the entry layer's OWN rotation and its OWN Show Look offset - the two
    // things that differ between members - and nothing else. The workspace
    // translate and the mirror are identical for every member (a group member
    // on another effective canvas is not reachable at all, see
    // _groupDrawnMembers), so the caller applies those once as a ctx transform.
    //
    // Under a 90/270 rotation the cabinet's footprint swaps width and height;
    // the rect is rebuilt around the ROTATED CENTER so `x + width / 2` - the
    // only thing the arrow code ever asks for - still names the middle of the
    // cabinet as drawn.
    //
    // v0.11.0: this is _drawnPanelRect with the member's frame computed on the
    // spot. It stays as a named entry point because it reads at the call sites
    // as "put this peer's cabinet where it is drawn", and because the audit
    // helpers and tests address it by name; a caller mapping MANY cabinets of
    // one member should hoist _layerDrawFrame itself rather than pay for it per
    // cabinet.
    // `srcPanel` names the real cabinet the shim stands for, so a drawn pair
    // can look up what the model says about it (a long jump's tag,
    // app-jumpers jumperLongLinkMap) - the rect itself is a fresh object.
    _crossMemberPanelShim(entryLayer, panel) {
        const rect = this._drawnPanelRect(this._layerDrawFrame(entryLayer), panel);
        rect.srcPanel = panel;
        return rect;
    }

    // v0.11.0: a cabinet on a member this view does not draw is not on the
    // drawing, so no cable may be drawn onto it. getResolvedPathPanels
    // deliberately KEEPS entries pointing at a hidden member (app-power.js) so
    // that hiding a member and showing it again does not destroy wiring already
    // drawn onto it - that is the model's job. The DRAWING side has the opposite
    // duty: a printed map must not carry a data cable running off the wall onto
    // blank paper. So the line stops at the last cabinet that is actually drawn,
    // which is the same way the circle-and-X shrinks to what is lit.
    _crossMemberDrawPanels(ownerLayer, path, kind = null) {
        return this._resolvePathPanels(ownerLayer, path, kind)
            .filter(hit => hit && hit.layer && hit.layer.visible !== false)
            .map(hit => this._crossMemberPanelShim(hit.layer, hit.panel));
    }

    // The cabinets a crossing port is SCORED on, which is a different frame
    // from the one it is drawn in.
    //
    // Port load and capacity are processor facts: the NovaStar Armor rectangle
    // constraint is about the pixel rectangle the processor has to push, and
    // the NovaStar low-latency (1 - Y/H) derate measures Y down the processor
    // canvas. panel.x/panel.y are ALREADY canvas-relative - _build_panels lays
    // each column out from layer.offset_x (app.py) - so two members of the same
    // processor canvas already share one frame and their raw coords union
    // correctly with no conversion at all. Adding the Show Look offset here,
    // which is what the DRAWING frame carries, would silently move a port's Y
    // and hand the low-latency derate a number about where the screen was
    // dragged for the show file rather than where the processor sees it.
    //
    // The one case that genuinely cannot be scored: Show Look can move a member
    // onto a different canvas (show_canvas_id), so two members can share an
    // EFFECTIVE canvas - which is all a cross-member path requires - while
    // their panels are laid out against different processor rasters. There is
    // no honest union across two rasters and no honest H for the derate, so
    // this returns null and the caller draws no badge rather than a number
    // nobody can act on.
    _crossMemberLoadPanels(ownerLayer, path) {
        // a data port's load: a blank cabinet counts nothing (isPanelDataDark)
        const hits = this._resolvePathPanels(ownerLayer, path, 'data');
        if (hits.length === 0) return [];
        const rasterId = ownerLayer && ownerLayer.canvas_id;
        for (const hit of hits) {
            if (hit.layer && hit.layer.canvas_id !== rasterId) return null;
        }
        return hits.map(hit => hit.panel);
    }

    // Union of the drawn members' footprints in the overlay frame, so the port
    // and circuit labels are nudged inside THE WALL rather than inside whichever
    // member happens to own the port. getLayerFootprintInActiveView is already
    // exactly this frame: bounds + that member's render offset, rotated.
    _crossMemberBounds(ownerLayer) {
        const members = this._groupDrawnMembers(ownerLayer);
        if (members.length === 0) return this.getLayerBoundsInActiveView(ownerLayer);
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        members.forEach(m => {
            const b = this.getLayerFootprintInActiveView(m);
            x1 = Math.min(x1, b.x);
            y1 = Math.min(y1, b.y);
            x2 = Math.max(x2, b.x + b.width);
            y2 = Math.max(y2, b.y + b.height);
        });
        if (!isFinite(x1)) return this.getLayerBoundsInActiveView(ownerLayer);
        return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
    }

    // The one decision every custom-path branch asks: is this path mine to draw?
    // In the ordinary per-layer pass a crossing path is skipped and its owner
    // remembered; in the overlay pass only crossing paths draw. Returns true
    // when the caller should skip.
    _deferCrossMemberPath(ownerLayer, path) {
        return this._deferCrossMember(ownerLayer, this._pathCrossesMembers(ownerLayer, path),
            (id) => this._resolvePathPanels(ownerLayer, path).some(h => h.layer && h.layer.id === id));
    }

    // The same decision for a run whose crossing is already known - an
    // AUTOMATIC port or circuit, where the answer comes from the assignment's
    // own layer ids rather than from a stored path. Split out so the two kinds
    // of crossing run cannot drift into two queueing rules. `reaches(id)` says
    // whether the run stands on that screen: one screen's own picture
    // (soloScreen) leaves out a run between two of its neighbors.
    _deferCrossMember(ownerLayer, crosses, reaches = null) {
        if (this._crossMemberPass) {
            return !crosses || !!(this.soloScreen && reaches && !reaches(this.soloScreen.layer.id));
        }
        if (crosses) {
            if (!this._crossMemberOwners) this._crossMemberOwners = [];
            if (!this._crossMemberOwners.includes(ownerLayer)) {
                this._crossMemberOwners.push(ownerLayer);
            }
            return true;
        }
        return false;
    }

    // An automatic assignment list resolved to {layer, panel} pairs, the same
    // shape _resolvePathPanels hands the hand-drawn side, with cabinets on a
    // member this view does not draw dropped: a printed map must not carry a
    // cable running off the wall onto blank paper.
    _autoCrossMemberHits(ownerLayer, items) {
        const app = window.app;
        const scope = (app && typeof app.getPathScopeLayers === 'function')
            ? app.getPathScopeLayers(ownerLayer) : [ownerLayer];
        const byId = new Map(scope.map(l => [l.id, l]));
        return (items || [])
            .map(item => {
                const l = (item.layerId === undefined || item.layerId === null)
                    ? ownerLayer : byId.get(item.layerId);
                return (l && l.visible !== false) ? { layer: l, panel: item.panel } : null;
            })
            .filter(Boolean);
    }

    // The overlay frame: the canvas workspace translate and the canvas mirror,
    // and deliberately NOT the per-layer Show Look offset or rotation - those
    // are per member and are already baked into the points. `_mirror` is raised
    // for the duration for the same reason the main loop raises it, so port and
    // circuit labels come out readable on a Back-perspective canvas instead of
    // written backwards.
    _withCrossMemberCanvasTransform(ownerLayer, fn) {
        const wsOff = this._layerCanvasOffset(ownerLayer);
        const cid = this._effectiveLayerCanvasId(ownerLayer);
        const arr = (window.app && window.app.project && window.app.project.canvases) || [];
        const c = Array.isArray(arr) ? arr.find(x => x && x.id === cid) : null;
        const mirrorActive = !!(c && this._isCanvasMirrored(c));
        const prevMirror = this._mirror;
        this.ctx.save();
        if (wsOff.wx || wsOff.wy) this.ctx.translate(wsOff.wx, wsOff.wy);
        if (mirrorActive) {
            const crw = (this.isShowLookView() && c.show_raster_width) || c.raster_width || 0;
            this.ctx.translate(crw, 0);
            this.ctx.scale(-1, 1);
            this._mirror = true;
        }
        try {
            fn();
        } finally {
            this._mirror = prevMirror;
            this.ctx.restore();
        }
    }

    // The post-loop pass. Runs once per owner that queued a crossing path, in
    // the order the layers were drawn, so a crossing line lands on top of every
    // member's cabinets - which is what "one wall" has to look like.
    //
    // `_activeRenderCanvas` is restored to the owner's own canvas for the
    // duration: the loop cleared it, and without it _clipToActiveRaster would
    // clip a group living on a background canvas against the ACTIVE canvas's
    // raster and quietly trim the line.
    _renderCrossMemberPaths(kind) {
        const owners = this._crossMemberOwners;
        if (!Array.isArray(owners) || owners.length === 0) return;
        const canvases = (window.app && window.app.project && window.app.project.canvases) || [];
        this._crossMemberOwners = [];
        this._crossMemberPass = true;
        try {
            owners.forEach(layer => {
                if (!layer || !layer.visible || this._soloApart(layer)) return;
                const cid = this._effectiveLayerCanvasId(layer);
                const canvas = Array.isArray(canvases) ? canvases.find(c => c && c.id === cid) : null;
                const prevCanvas = this._activeRenderCanvas;
                this._activeRenderCanvas = canvas || null;
                try {
                    this._withCrossMemberCanvasTransform(layer, () => {
                        this._svgGroup(kind === 'power' ? 'Power' : 'Data', layer);
                        if (this._marks && this._marks.rec) this._marks.owner = layer;
                        if (kind === 'power') this.renderPowerArrows(layer);
                        else this.renderDataFlowArrows(layer);
                    });
                } finally {
                    this._activeRenderCanvas = prevCanvas;
                }
            });
        } finally {
            this._crossMemberPass = false;
            // Re-entering the renderers re-queued nothing legitimate (the
            // overlay pass never defers), but clear it so a helper that threw
            // mid-pass cannot leave an owner queued for the NEXT frame.
            this._crossMemberOwners = [];
        }
    }

    // The circuit tinting a cabinet in the color-coded power view, and the
    // layer that OWNS that circuit (its palette and its label are the owner's).
    //
    // The fast path is the layer's own unscoped map, byte for byte the lookup
    // this has always done. Only if that misses, and only for a grouped layer,
    // do we ask the peers: a circuit owned by member A can legally contain a
    // cabinet of member B, and B's own map knows nothing about it. Peer maps
    // are keyed by getScopedPanelKey - `${layerId}:${row},${col}` - because the
    // unscoped key cannot tell A's R0C0 from B's R0C0, and putting a peer's
    // cabinet into an unscoped map would tint the owner's OWN cabinet at that
    // row and column instead. (getPowerPanelKey itself stays `${row},${col}`,
    // one map per layer keyed by that layer's own grid; the SCOPED twin lives
    // beside it rather than replacing it, so every existing per-layer lookup is
    // untouched. The two custom-selection overlays moved to scoped keys in
    // v0.11.0 - see _resolveSelectionKey - and pixelMapSelection in 1.5.)
    _powerCircuitForPanel(layer, panel) {
        if (layer._powerPanelCircuitMap instanceof Map) {
            const n = layer._powerPanelCircuitMap.get(this.getPowerPanelKey(panel));
            if (n) return { owner: layer, circuitNum: n };
        }
        if (!layer.group_id) return null;
        const app = window.app;
        if (!app || typeof app.getScopedPanelKey !== 'function') return null;
        const key = app.getScopedPanelKey(layer.id, panel);
        const members = this._groupDrawnMembers(layer);
        for (const peer of members) {
            if (!peer || peer === layer || peer.id === layer.id) continue;
            // The peer may not have had its render pass yet - preparation runs
            // at the top of each layer's pass - so build its maps on demand.
            // The function is a pure derivation of the layer's own state, so
            // its own pass will simply produce the same maps again. Keyed on
            // the frame counter rather than "does a map exist", because a map
            // left over from the previous frame is exactly the stale tint this
            // is here to avoid; the check also keeps this to once per peer per
            // frame instead of once per cabinet.
            const prepared = this._powerPrepFrame
                && this._powerPrepFrame.get(peer) === (this._renderSeq || 0);
            if (!prepared) this.preparePowerLayerRenderData(peer);
            const scoped = peer._powerPanelCircuitScopedMap;
            if (!(scoped instanceof Map)) continue;
            if (peer._powerError) continue;
            const n = scoped.get(key);
            if (n) return { owner: peer, circuitNum: n };
        }
        return null;
    }

    // The hardware dock's live drop highlight, drawn UNDER a run's own lines
    // from inside the pass that draws them - so it inherits every transform
    // the run itself gets (canvas workspace, mirror, rotation, cross-member
    // shims) instead of re-deriving them and disagreeing on the wall that
    // matters. `num` is the port number in Data view and the circuit number
    // in Power view; a screen-wide target lights every run of the screen.
    //
    // The preview must light the drop's WHOLE reach before release: a multi
    // slot takes every circuit of the multi (or the split-off tail), a
    // distro takes every unassigned multi - lighting only the hovered run
    // made those drops look like one circuit. `t.nums` is that reach where
    // the hit test computed one; without it the target stays what it says
    // (one run, or the whole screen).
    _dockRunUnderlay(panels, layer, num) {
        if (!this._runUnderlayLit(layer, num)) return;
        if (!panels || !panels.length) return;
        this.ctx.save();
        this.ctx.strokeStyle = this._accentUnderlayColor();
        this.ctx.lineWidth = Math.max(10, 14 / Math.max(this.zoom, 0.01));
        this.ctx.lineCap = 'round';
        this.ctx.lineJoin = 'round';
        this.ctx.beginPath();
        panels.forEach((p, i) => {
            const x = p.x + p.width / 2;
            const y = p.y + p.height / 2;
            if (i === 0) this.ctx.moveTo(x, y);
            else this.ctx.lineTo(x, y);
        });
        if (panels.length === 1) {
            // a one-panel run has no line to widen; ring the panel instead
            const p = panels[0];
            this.ctx.arc(p.x + p.width / 2, p.y + p.height / 2,
                         Math.min(p.width, p.height) * 0.4, 0, Math.PI * 2);
        }
        this.ctx.stroke();
        this.ctx.restore();
    }

    // The underlay's color is the app's accent - the same "target of the
    // gesture" the dock's drop outline and the selected tiles wear - read
    // from the theme's variable at paint time so it follows the accent
    // picker. Translucent so it stays an underlay, not a line; the old
    // fixed blue remains the fallback for a themeless page.
    _accentUnderlayColor() {
        try {
            const hex = getComputedStyle(document.documentElement)
                .getPropertyValue('--ps-accent-hi').trim();
            const m = /^#?([0-9a-f]{6})$/i.exec(hex);
            if (m) {
                const v = parseInt(m[1], 16);
                return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, `
                    + `${v & 255}, 0.55)`;
            }
        } catch (e) { /* fall through to the fixed color */ }
        return 'rgba(120, 180, 255, 0.55)';
    }

    // Should this run's underlay light up? Two askers share the one paint:
    // the dock drag's drop target, exactly as before, and the held-Alt
    // override hover (app.updateOverrideHover), which names one run in one
    // view - the same highlight for both because they mean the same thing,
    // "this is the run the gesture lands on".
    // Extend the sweep to the run under the cursor: the selection is the
    // CONTIGUOUS range of the owner's plan between the anchor run and the
    // hovered run - adjacency by construction, the reason the gesture needs
    // no refusal. A cursor over another screen (or over nothing) keeps the
    // last range; the sweep never jumps walls. A custom group is ONE wall
    // (app-power.js, "custom mode: a group is ONE wall"): the range runs
    // along the wall's circuits whichever member owns them, and `refs`
    // names each one ({layerId, num}); `layerId` / `nums` keep the wall
    // owner's own share of it, the shape every other reader knows.
    _sweepExtend(worldX, worldY, clientX, clientY) {
        const p = this._sweepPending;
        const app = window.app;
        if (!p || !p.anchor || !app) return;
        const anchorLayer = (app.project.layers || [])
            .find(l => l.id === p.anchor.ownerId);
        if (!anchorLayer) return;
        const owner = app.powerPathOwner(anchorLayer);
        const circuits = app._wallCircuits(anchorLayer);
        const at = (layerId, num) => circuits.findIndex(x => x.layer.id === layerId
            && x.c.num === num);
        const ai = at(p.anchor.ownerId, p.anchor.num);
        if (ai < 0) return;
        let ci = ai;
        const run = typeof app.runAtPoint === 'function'
            ? app.runAtPoint(worldX, worldY) : null;
        if (run && run.kind === 'power') {
            const k = at(run.layer.id, run.num);
            if (k >= 0) ci = k;
        }
        const lo = Math.min(ai, ci);
        const hi = Math.max(ai, ci);
        const refs = circuits.slice(lo, hi + 1)
            .map(x => ({ layerId: x.layer.id, num: x.c.num }));
        const nums = refs.filter(r => r.layerId === owner.id).map(r => r.num);
        const key = refs.map(r => `${r.layerId}:${r.num}`).join(',');
        const prev = app._sweepSelection;
        const same = prev && prev.layerId === owner.id && prev._key === key;
        app._sweepSelection = { layerId: owner.id, nums, refs, _key: key };
        this._sweepHud(clientX, clientY, owner, nums, refs);
        if (!same) this.render();
    }

    // Data's sweep (the owner, 2026-11-02: "Data should match Power"): the
    // armed Alt+press, past the threshold, picks every port it crosses into
    // the picks Shift makes (app-merge-runs.js sweepPortPicks), ready for
    // "Redraw ports N-M as one". Crossed means under any point of the
    // cursor's way since the last move, read every few screen pixels, so a
    // fast drag skips no port. A port of another screen is passed over:
    // like the Power sweep, it never jumps walls.
    _portSweepExtend(worldX, worldY) {
        const p = this._sweepPending;
        const app = window.app;
        if (!p || !p.anchor || !app || typeof app.runAtPoint !== 'function'
                || typeof app.sweepPortPicks !== 'function') return;
        const x0 = Number.isFinite(p.lastX) ? p.lastX : worldX;
        const y0 = Number.isFinite(p.lastY) ? p.lastY : worldY;
        const step = 4 / (this.zoom || 1);
        const n = Math.min(400, Math.max(1,
            Math.ceil(Math.hypot(worldX - x0, worldY - y0) / step)));
        const nums = [];
        for (let i = 0; i <= n; i++) {
            const t = i / n;
            const run = app.runAtPoint(x0 + (worldX - x0) * t, y0 + (worldY - y0) * t);
            if (run && run.kind === 'data' && run.layer.id === p.anchor.ownerId
                    && !nums.includes(run.num)) nums.push(run.num);
        }
        p.lastX = worldX;
        p.lastY = worldY;
        app.sweepPortPicks(p.anchor, nums);
    }

    // The counter pill riding the cursor mid-sweep: "3 circuits · 24.5 A".
    // Plain facts only - the OVER story belongs to the menu's deal and the
    // committed brackets, where a GROUP has a load to answer for.
    _sweepHud(clientX, clientY, owner, nums, refs) {
        let hud = document.getElementById('power-sweep-hud');
        if (!hud) {
            hud = document.createElement('div');
            hud.id = 'power-sweep-hud';
            hud.style.cssText = 'position:fixed; z-index:10000;'
                + 'pointer-events:none; font-size:11px; padding:2px 9px;'
                + 'border-radius:10px; background:#2e2e2e;'
                + 'border:1px solid #666; color:#eee;'
                + 'box-shadow:0 3px 10px rgba(0,0,0,.5); white-space:nowrap;';
            document.body.appendChild(hud);
        }
        const app = window.app;
        // Each circuit's amps off its own screen's plan - on a custom wall
        // the swept circuits can belong to several members.
        const picked = refs || nums.map(num => ({ layerId: owner.id, num }));
        const byKey = new Map();
        if (app && typeof app.getSocaPlan === 'function') {
            new Set(picked.map(r => r.layerId)).forEach(id => {
                const l = (app.project.layers || []).find(x => x.id === id);
                (l ? app.getSocaPlan(l) || [] : []).forEach(s =>
                    (s.legs || []).forEach(g => byKey.set(`${id}:${g.circuit}`, g.amps)));
            });
        }
        const amps = picked.reduce((t, r) => t + (byKey.get(`${r.layerId}:${r.num}`) || 0), 0);
        const count = picked.length;
        hud.textContent = _tn('{n} circuit', '{n} circuits', count)
            + ` · ${amps.toFixed(1)} A`;
        hud.style.left = (clientX + 14) + 'px';
        hud.style.top = (clientY - 26) + 'px';
    }

    _removeSweepHud() {
        const hud = document.getElementById('power-sweep-hud');
        if (hud) hud.remove();
    }

    _runUnderlayLit(layer, num) {
        // The sweep selection wears the same underlay the dock drop and the
        // held-Alt hover wear - one grammar for "this run is the gesture's
        // target", drawn from inside the run's own pass so every transform
        // rides along.
        const sw = window.app && window.app._sweepSelection;
        if (sw && this.viewMode === 'power' && (Array.isArray(sw.refs)
            ? sw.refs.some(r => r.layerId === layer.id && r.num === num)
            : (sw.layerId === layer.id && Array.isArray(sw.nums)
                && sw.nums.includes(num)))) {
            return true;
        }
        // Data ports picked for "Redraw ports ... as one" (app-merge-runs.js)
        // wear it while picked, the box being dragged lights what it will
        // pick, and the one port such a redraw is drawing stays lit until it
        // is kept or put back.
        // Power circuits picked for "Redraw circuits ... as one"
        // (app-merge-circuits.js) wear it the same way.
        if ((this.viewMode === 'data-flow' || this.viewMode === 'power') && window.app) {
            const kind = this.viewMode === 'power' ? 'power' : 'data';
            const pk = window.app._portPicks;
            if (pk && (pk.kind || 'data') === kind && pk.layerId === layer.id
                    && pk.nums.includes(num)) return true;
            const box = this._portPickPending;
            if (box && box.run && (box.run.kind || 'data') === kind && box.run.layerId === layer.id
                    && Array.isArray(box.preview) && box.preview.includes(num)) return true;
            const mr = window.app._mergeRedraw;
            if (mr && mr.ready && (mr.kind || 'data') === kind && mr.layerId === layer.id
                    && mr.num === num) return true;
        }
        // The run open for redrawing stays lit until the redraw ends (Esc,
        // or another run picked): the owner, 2026-10-20, "it stays
        // highlighted until after it has been redrawn". The Alt hover that
        // picked it goes out the moment Alt is let go.
        const ed = window.app && window.app._overrideEditing;
        if (ed && ed.layerId === layer.id && ed.num === num
                && ((ed.kind === 'power') === (this.viewMode === 'power'))
                && typeof window.app._isOverrideEditing === 'function'
                && window.app._isOverrideEditing(layer, ed.kind)) {
            return true;
        }
        const hov = window.app && window.app._overrideHover;
        if (hov && hov.layerId === layer.id && hov.num === num
                && ((hov.kind === 'power') === (this.viewMode === 'power'))) {
            return true;
        }
        const t = window.app && window.app._dockDropTarget;
        if (!t || t.layerId !== layer.id) return false;
        if (t.kind !== 'run' && t.kind !== 'screen') return false;
        const nums = Array.isArray(t.nums) ? t.nums : null;
        if (t.kind === 'run'
                && !(nums ? nums.includes(num) : t.num === num)) return false;
        if (t.kind === 'screen' && nums && !nums.includes(num)) return false;
        return true;
    }

    // ── One plan a frame (the Power view's speed, 2026-12-19) ───────────
    //
    // Every pass opens the app's plan memo (app-power.js _planMemoCall): a
    // screen's circuits, multi plan, circuit names and long jumpers are
    // worked out once a pass however many times the drawing asks, and only
    // while it draws.
    // A pass that only moves the view (renderView: a pan, a wheel zoom, the
    // zoom buttons) keeps the memo of the pass before it, so the plan, the
    // circuit maps, the cable tags' measures and places are not worked out
    // again for a picture that only moved - unless the project, its screen
    // list, its undo history or the tab changed since (_planStamp), when it
    // starts afresh like any other pass. An export or offscreen pass reads
    // the plan as it stands.
    render() {
        // a redraw a batch gathers is drawn once as the batch ends
        // (batchRender); a pass under way draws on
        if (!this._planPassDepth && this._renderGathered()) return;
        if (this._planPassDepth) return this._renderFrame();
        const viewOnly = this._viewOnlyNext === true;
        this._viewOnlyNext = false;
        const app = window.app;
        // Each pass reads the preferences fresh once, then from the cache
        // (app-preferences.js _cachedPreferences); a pass that only moves
        // the view keeps the last pass's, as it keeps its plan. A write
        // between bumps _preferencesVersion, which _planStamp holds.
        if (!viewOnly && app && typeof app._preferencesChanged === 'function') app._preferencesChanged();
        if (!app || this.exportMode || typeof app._planMemoCall !== 'function') {
            // no memo: an export, or a pass before the app is built
            this._planEpoch = (this._planEpoch || 0) + 1;
            this._planReuse = false;
            return this._renderFrame();
        }
        const stamp = this._planStamp(app);
        const kept = this._planMemoKept;
        const reuse = !!(viewOnly && kept && kept.stamp.length === stamp.length
            && kept.stamp.every((v, i) => v === stamp[i]));
        if (!reuse) {
            this._planEpoch = (this._planEpoch || 0) + 1;
            this._planMemoKept = { memo: new Map(), stamp, epoch: this._planEpoch };
        }
        const memo = this._planMemoKept.memo;
        const was = app._planMemo;
        this._planReuse = reuse;
        this._planPassDepth = 1;
        app._planMemo = memo;
        try {
            return this._renderFrame();
        } finally {
            app._planMemo = was || null;
            this._planPassDepth = 0;
            this._planReuse = false;
        }
    }

    // A pass that only moves the view: the plan memo of the pass before
    // carries over (see render).
    renderView() {
        this._viewOnlyNext = true;
        try {
            return this.render();
        } finally {
            this._viewOnlyNext = false;
        }
    }

    // What a carried-over memo must still match: the project, its screen
    // list, distros and groups, the undo history's place and the tab.
    _planStamp(app) {
        const p = app.project || null;
        const h = Array.isArray(app.history) ? app.history : null;
        return [p, p && p.layers, p && p.layers ? p.layers.length : -1,
            p && p.distros, p && p.groups, h, h ? h.length : -1, app.historyIndex,
            h ? h[app.historyIndex] : null, this.viewMode, app.currentLayer || null,
            app._serverPreferences || null, app._preferencesVersion || 0, lrdI18n.lang()];
    }

    _renderFrame() {
        // The stand-in screen under a launch's start page or the startup
        // picker is never drawn (owner, 2026-12-01): the pass reads the
        // project as empty while it stands (app-start-page.js
        // _standInOutOfView).
        const _app = window.app;
        if (_app && typeof _app._standInOutOfView === 'function' && _app._standInOutOfView()) {
            return _app._withStandInOutOfView(() => this.render());
        }
        // Output to Display (app-output-display.js): a main render may mean
        // the picture changed, so the open output windows get a look. It only
        // schedules; the output's own offscreen pass runs in exportMode and
        // never comes back through here.
        if (!this.exportMode && !this._idmPass && window.app && typeof window.app._outputDisplayOnRender === 'function') {
            window.app._outputDisplayOnRender();
        }
        // The Cabinet ID and IDM Locator tabs' Match Show Look checkbox shows only
        // while a screen's two turns differ (app-look-turn.js).
        if (!this.exportMode && !this._idmPass && window.app && typeof window.app._lookTurnOnRender === 'function') {
            window.app._lookTurnOnRender();
        }
        // Show Look's Reset Selected to Pixel Map is on only while a selected
        // screen differs from its Pixel Map place (app-wiring.js).
        if (!this.exportMode && !this._idmPass && window.app && typeof window.app._showLookResetOnRender === 'function') {
            window.app._showLookResetOnRender();
        }
        // The IDM Locator tab (canvas-idm.js, app-idm-locator.js) stands
        // the cabinets where the Pixel Map does - the same raster positions,
        // the picture Output to Display puts on the wall - but draws every
        // screen in the tab's one field color with its border style and the
        // marked modules, and the live highlight over everything. The Pixel
        // Map pass runs with _idmPass set; the per-layer loop below draws
        // the field inside each screen's own frame instead of the Pixel
        // Map's cabinets, labels and test pattern. An Output to Display of
        // this view comes through here too (exportMode), and so carries the
        // field and the marks; nothing else ever renders this view.
        if (this.viewMode === 'idm' && !this._idmPass) {
            // (render-log.js: the IDM Locator's own line, after its pass)
            const _rlIdm = this._rlBegin ? this._rlBegin() : 0;
            this._idmPass = true;
            this.viewMode = 'pixel-map';
            // Swap mode's count of what it lit, screen by screen
            // (canvas-idm.js _idmRenderSwapLayer): this pass's, kept as
            // _idmSwapDrawn for the output's log line.
            this._idmSwapStat = null;
            try {
                this.render();
            } finally {
                this.viewMode = 'idm';
                this._idmPass = false;
                this._idmSwapDrawn = this._idmSwapStat;
                this._idmSwapStat = null;
            }
            if (_rlIdm) this._rlEnd(_rlIdm, 'idm');
            if (!this.exportMode && window.app && typeof window.app._idmOnRender === 'function') {
                window.app._idmOnRender();
            }
            return;
        }
        // The 3D tab has its own viewport over this canvas (app-stage3d.js):
        // nothing is drawn here, and the redraw - which every edit, selection
        // change, undo and LAN update ends in - tells the stage to catch up.
        // An export or a 3D texture paint sets its own view first.
        if (this.viewMode === '3d' && !this.exportMode) {
            if (window.app && typeof window.app._s3dOnRender === 'function') window.app._s3dOnRender();
            return;
        }
        // The Fiber Plan tab draws in its own view over this canvas
        // (app-fiber-plan.js), which follows the show by itself.
        if (this.viewMode === 'fiber-plan' && !this.exportMode) return;
        // What a main pass drew goes to the log once the view is quiet
        // (render-log.js); an export or offscreen pass starts nothing.
        const _rlT0 = this._rlBegin ? this._rlBegin() : 0;
        // v0.8.7.8: bump a per-render token so screen-fill gradients are built
        // at most once per layer per frame (cached on the layer keyed by this).
        this._renderPass = (this._renderPass || 0) + 1;
        if (this.layerSelectionRect && !this.isSelectingLayers && !this.isSelectingPanels && !this.isDraggingLayer) {
            this.layerSelectionRect = null;
        }
        this._svgGroup('Background');
        // In export mode with transparent bg, clear to transparent; otherwise fill
        if ((this.exportMode && this.exportTransparentBg) || !this._stageOn('Background')) {
            this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        } else {
            this.ctx.fillStyle = this.exportMode ? '#000000' : '#0a0a0a';
            this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        }
        
        // Skip grid in export mode
        if (this.showGrid && !this.exportMode) {
            this.ctx.strokeStyle = '#1a1a1a';
            this.ctx.lineWidth = 1;
            const gridSpacing = 50 * this.zoom;
            const offsetX = this.panX % gridSpacing;
            const offsetY = this.panY % gridSpacing;
            for (let x = offsetX; x < this.canvas.width; x += gridSpacing) {
                this.ctx.beginPath();
                this.ctx.moveTo(x, 0);
                this.ctx.lineTo(x, this.canvas.height);
                this.ctx.stroke();
            }
            for (let y = offsetY; y < this.canvas.height; y += gridSpacing) {
                this.ctx.beginPath();
                this.ctx.moveTo(0, y);
                this.ctx.lineTo(this.canvas.width, y);
                this.ctx.stroke();
            }
        }
        
        this.ctx.save();
        // Round pan values to prevent sub-pixel anti-aliasing seams between panels
        // (one screen's own picture stands exactly at its corner instead)
        const _snap = (v) => (this.soloScreen ? v : Math.round(v));
        this.ctx.setTransform(this.zoom, 0, 0, this.zoom, _snap(this.panX), _snap(this.panY));

        // v0.8.6: Wiring-view perspective is per-canvas. Each canvas
        // independently applies its own mirror transform inside the
        // per-canvas render loop below (around its own right edge), so c1
        // can show Front while c2 shows Back simultaneously. The legacy
        // global-mirror block here used to flip the entire workspace
        // around the bbox right edge, which forced every canvas into the
        // same perspective. _fillText / _strokeText still key off
        // this._mirror, that flag is now toggled on/off per canvas as the
        // loop enters/exits each canvas's draw scope.
        this._mirror = false;
        // v0.11.0: the per-layer passes below queue any manual path that
        // crosses into a group peer; _renderCrossMemberPaths drains the queue
        // once every layer has been drawn. Cleared here so a frame that threw
        // part way through cannot carry an owner into the next one.
        this._crossMemberOwners = [];
        this._crossMemberPass = false;
        // The side a grouped wall's cable tags took this frame
        // (canvas-power.js placeTagHeads): a group's heads are drawn in
        // more than one pass, and later passes lean to the first one's.
        this._tagSideMemo = new Map();
        // Group members' name plates in the wiring views are drawn AFTER the
        // cross-member overlay pass, not in the member's own pass (see
        // _memberLabelsDeferred). Cleared here for the same reason as above.
        this._deferredMemberLabels = [];
        this._startNameMarks(_snap(this.panX), _snap(this.panY));
        // The label pass (Matt, 2026-11-09: "screen labels and stuff to be
        // overtop of borders"): every screen the loop below draws is queued
        // here, and its writing - name plate, sizes, corner readouts,
        // Cabinet IDs, module IDs, the data and power runs with their discs
        // and tags - is drawn once every border, outline and selection box
        // is down, and the pixel grid after it. `_labelPassDrawn` is the
        // loop's draw order, so a screen's writing and grid can still go
        // under a screen drawn over it.
        this._labelPassLayers = [];
        this._labelPassDrawn = [];
        this._labelPassRects = new Map();
        // What the Show Look's Screen Size and Coordinates (#124) wrote this
        // frame, [{layerId, kind: 'size' | 'coords', text}]: the record a
        // guide or a test reads to say what the template carries.
        this.showLookLabelsDrawn = [];
        // v0.11.0: frame counter, so _powerCircuitForPanel can tell a peer's
        // circuit maps it built itself THIS frame from ones left over from the
        // last one. Without it a peer drawn after its owner would keep tinting
        // from a stale map for one frame after every edit.
        this._renderSeq = (this._renderSeq || 0) + 1;
        // Legacy single-canvas projects (no canvases array) keep the old
        // global mirror so v0.7 fallbacks render correctly.
        const _legacyNoCanvases = !window.app || !window.app.project
            || !Array.isArray(window.app.project.canvases)
            || window.app.project.canvases.length === 0;
        if (_legacyNoCanvases && this.isMirroredView()) {
            this._mirror = true;
            this.ctx.translate(this._mirrorAxisX(), 0);
            this.ctx.scale(-1, 1);
        }

        // Disable image smoothing to prevent anti-aliasing artifacts (seams between panels)
        this.ctx.imageSmoothingEnabled = false;
        
        // Multi-canvas (v0.8 Slice 3): build a lookup so per-layer post-passes
        // (selection overlays, error badges, pixel grid) can translate to
        // the layer's own canvas's workspace position. For pre-v0.8 projects
        // that haven't been migrated yet, fall back to a synthetic canvas at
        // (0, 0) so single-canvas behavior is unchanged.
        const _canvasesArr = (window.app && window.app.project && Array.isArray(window.app.project.canvases))
            ? window.app.project.canvases
            : [];
        const _canvasById = {};
        _canvasesArr.forEach(c => { if (c && c.id) _canvasById[c.id] = c; });
        const _activeCanvasId = (window.app && window.app.project)
            ? window.app.project.active_canvas_id : null;
        // Helper: returns the workspace translate for a layer (or 0,0 for
        // legacy / orphan layers). Used by the post-pass wrappers below.
        const _layerWs = (layer) => {
            const cid = this._effectiveLayerCanvasId(layer);
            const c = cid ? _canvasById[cid] : null;
            // v0.8.5.3: pick the right workspace position per view.
            return this._canvasWorkspace(c);
        };
        // Helper: returns true if this layer's canvas is hidden (canvas-level
        // eye toggle off). Used to skip every per-layer post-pass for hidden
        // canvases, without this, hiding a canvas removed only its outline
        // while its layers continued to render at the canvas's workspace
        // offset.
        const _layerCanvasHidden = (layer) => {
            const cid = this._effectiveLayerCanvasId(layer);
            const c = cid ? _canvasById[cid] : null;
            return c && c.visible === false;
        };
        // Helper: wraps a per-layer drawing callback with the layer's
        // canvas-workspace translate. Skips entirely if the layer's canvas
        // is hidden. Applies translate only when wx/wy are non-zero so
        // single-canvas projects emit no extra ctx ops.
        const _withLayerWs = (layer, fn) => {
            if (_layerCanvasHidden(layer)) return;
            const { wx, wy } = _layerWs(layer);
            // v0.8.6: post-passes (capacity error overlay, selection
            // bounds) run AFTER the per-canvas render loop popped its
            // mirror, so re-apply the layer's canvas mirror here too -
            // otherwise overlays render in un-mirrored space and float
            // detached from the layer they're badging.
            const _cid = this._effectiveLayerCanvasId(layer);
            const _c = _cid ? _canvasById[_cid] : null;
            const _layerMirror = _c && this._isCanvasMirrored(_c);
            if (wx || wy || _layerMirror) {
                this.ctx.save();
                if (wx || wy) this.ctx.translate(wx, wy);
                if (_layerMirror) {
                    const _crw = (this.isShowLookView() && _c.show_raster_width)
                        || _c.raster_width || 0;
                    this.ctx.translate(_crw, 0);
                    this.ctx.scale(-1, 1);
                    this._mirror = true;
                }
                fn();
                if (_layerMirror) this._mirror = false;
                this.ctx.restore();
            } else {
                fn();
            }
        };

        // The images and text layers waiting for the label pass
        // (_planOverlays), and what is drawn before that pass but goes over
        // them: `fn` runs now everywhere else, and again after them inside
        // the pixels they waited with. With none waiting it just runs.
        const _overlays = new Map();
        const _again = [];
        const _overImages = (fn) => {
            if (!_overlays.size) { fn(); return; }
            const free = [..._overlays.values()].map(o => o.free);
            _again.push({ fn, boxes: free.flat(), m: this.ctx.getTransform() });
            this.ctx.save();
            free.forEach(boxes => this._clipToBoxes(boxes, false));
            fn();
            this.ctx.restore();
        };

        if (window.app && window.app.project && window.app.project.layers) {
            // Per-canvas loop (Slice 3): translate to each canvas's
            // workspace position, render that canvas's layers (existing
            // per-layer body, unmodified), then draw the canvas's dashed
            // outline ON TOP. Empty + hidden canvases are skipped.
            // Pre-Slice-1 projects with no `canvases` array fall back to a
            // synthetic single canvas using project root raster fields so
            // legacy single-canvas behavior is identical to v0.7.7.4.
            const canvasesToRender = (_canvasesArr.length > 0)
                ? _canvasesArr
                : [{
                    id: null,
                    workspace_x: 0,
                    workspace_y: 0,
                    raster_width: this.rasterWidth,
                    raster_height: this.rasterHeight,
                    color: '#ff0000',
                    visible: true,
                }];
            canvasesToRender.forEach((canvas, canvasAt) => {
                if (canvas.visible === false) return;
                const layersInCanvas = window.app.project.layers.filter(l => {
                    if (!l.visible) return false;
                    if (_canvasesArr.length === 0) return true; // legacy fallback
                    // v0.8.5: in Show Look / Data / Power, group by the
                    // layer's effective show canvas (show_canvas_id ||
                    // canvas_id). Pixel Map / Cabinet ID still group by
                    // canvas_id, the helper handles the view-mode pick.
                    return this._effectiveLayerCanvasId(l) === canvas.id;
                });
                // Empty canvases (no layers) still get drawn, outline +
                // active tint, so the user can see the canvas exists and can
                // drag layers into it. Slice 7 cross-canvas drag depends on
                // this being a valid drop target. Originally Slice 3 skipped
                // empty canvases entirely, but that hid them from the
                // workspace which broke the drop-into-empty-canvas flow.
                // v0.8.5.3: in Show Look use the canvas's show workspace pos.
                const _ws = this._canvasWorkspace(canvas);
                const wx = _ws.wx;
                const wy = _ws.wy;
                const needsCanvasShift = (wx !== 0 || wy !== 0);
                const hasOverlays = !this._idmPass && !this.soloScreen && layersInCanvas.some(l => !this._isScreen(l));
                // the rasters of the canvases drawn after this one, in
                // canvas pixels
                const _covers = !hasOverlays ? [] : canvasesToRender.slice(canvasAt + 1)
                    .filter(c => c.visible !== false).map(c => {
                        const m = this.ctx.getTransform();
                        const p = this._canvasWorkspace(c);
                        const show = this.isShowLookView();
                        const x1 = m.a * p.wx + m.e, y1 = m.d * p.wy + m.f;
                        return { x1: Math.floor(x1), y1: Math.floor(y1),
                                 x2: Math.ceil(x1 + m.a * ((show && c.show_raster_width) || c.raster_width || 0)),
                                 y2: Math.ceil(y1 + m.d * ((show && c.show_raster_height) || c.raster_height || 0)) };
                    });
                if (needsCanvasShift) {
                    this.ctx.save();
                    this.ctx.translate(wx, wy);
                }
                // Slice 6: scope rasterWidth/Height (via the getter) to THIS
                // canvas during its render pass so per-panel clipping uses
                // this canvas's raster, not the active canvas's. Cleared at
                // the end of the pass.
                this._activeRenderCanvas = canvas.id ? canvas : null;
                // Active-canvas tint (BEFORE layers so layers paint over it
                // but the tint shows through in empty regions).
                if (!this.exportMode && canvas.id && canvas.id === _activeCanvasId) {
                    this._drawActiveCanvasTint(canvas);
                }
                // v0.8.6: per-canvas mirror. Each canvas applies its own
                // Front/Back transform around its own right edge so other
                // canvases are unaffected. _mirror flag drives label
                // un-mirroring inside _fillText / _strokeText for the
                // duration of this canvas's layer pass.
                const _canvasMirror = this._isCanvasMirrored(canvas);
                if (_canvasMirror) {
                    this.ctx.save();
                    const _crw = (this.isShowLookView() && canvas.show_raster_width)
                        || canvas.raster_width || 0;
                    this.ctx.translate(_crw, 0);
                    this.ctx.scale(-1, 1);
                    this._mirror = true;
                }
                if (hasOverlays) this._planOverlays(layersInCanvas, _covers).forEach((o, l) => _overlays.set(l, o));
                // First pass: render all panels and mode-specific content (except labels)
                layersInCanvas.forEach(layer => {
                if (layer.visible) {
                    if (this.viewMode === 'power') {
                        this.preparePowerLayerRenderData(layer);
                    }
                    // Show Look / Data / Power render at the layer's show
                    // position rather than its processor position. We apply
                    // that as a per-layer ctx translate so all the existing
                    // panel.x/y math stays in processor coords.
                    const { dx, dy } = this.getLayerRenderOffset(layer);
                    const needsShift = dx !== 0 || dy !== 0;
                    if (needsShift) {
                        this.ctx.save();
                        this.ctx.translate(dx, dy);
                    }
                    // The IDM Locator puts the field alone on the wall: no
                    // images, no text.
                    // Nor does one screen's own picture (soloScreen).
                    if ((this._idmPass || this.soloScreen) && (layer.type || 'screen') !== 'screen') {
                        if (needsShift) this.ctx.restore();
                        return;
                    }
                    // Drawn in this order on this canvas: the label pass
                    // keeps a screen's writing under whatever comes later
                    // and covers it (_clipOutLaterLayers, _labelPasses).
                    this._labelPassDrawn.push({ layer, canvasId: canvas.id || null });
                    // An image or text layer over a screen's writing waits
                    // for the label pass, all but what a later screen lies
                    // over (_planOverlays).
                    const _waits = _overlays.get(layer);
                    if (_waits) {
                        if (!_waits.whole && !this.knockOutOverlays) {
                            this.ctx.save();
                            this._clipToBoxes(_waits.free, false);
                            this._svgGroup(layer.type === 'image' ? 'Images' : 'Text', layer);
                            if (layer.type === 'image') this.renderImageLayer(layer);
                            else this.renderTextLayer(layer);
                            this.ctx.restore();
                        }
                        if (needsShift) this.ctx.restore();
                        return;
                    }
                    if ((layer.type || 'screen') === 'image') {
                        this._svgGroup('Images', layer);
                        if (this._stageOn('Image')) this.renderImageLayer(layer);
                        if (needsShift) this.ctx.restore();
                        return;
                    }
                    if ((layer.type || 'screen') === 'text') {
                        this._svgGroup('Text', layer);
                        if (this._stageOn('Text')) this.renderTextLayer(layer);
                        if (needsShift) this.ctx.restore();
                        return;
                    }
                    // Note: We don't fill the layer background anymore
                    // Each panel fills its own area, and hidden panels show as outlines
                    // This allows hidden panels to be transparent instead of black

                    // Stash the per-layer render offset so renderPanel() can
                    // clip against raster bounds *in this layer's translated
                    // space*. Without this, the per-panel clip in renderPanel
                    // uses raw panel.x vs rasterWidth and silently drops
                    // panels that sit beyond rasterWidth in processor coords
                    // even when the show-offset places them inside the
                    // visible raster, caused panels to "vanish" in Show
                    // Look after a temporary raster shrink.
                    this._renderDx = dx;
                    this._renderDy = dy;

                    // v0.9.3: screen rotation (the turn this view draws, _turnSource). Rotate
                    // the cabinets and all labels around the screen's center. The
                    // corner X,Y readouts are drawn after the restore, level unless the
                    // screen's Turn X/Y checkbox turns them (_cornerReadoutTurn).
                    const _rotDeg = this._layerRotationDeg(layer);
                    const _rotating = (_rotDeg === 90 || _rotDeg === 180 || _rotDeg === 270);
                    if (_rotating) {
                        // Clip to the raster in UNROTATED (screen) space first, so any
                        // rotated content that falls off-canvas simply isn't drawn -
                        // the same clip rule unrotated screens have always had.
                        // A drawing the raster does not bound (the binder's
                        // sheet of one screen, ignoreRasterBounds) keeps the
                        // whole turned picture, as it keeps an unturned one.
                        this.ctx.save();
                        if (!this.ignoreRasterBounds) {
                            this.ctx.beginPath();
                            this.ctx.rect(-dx, -dy, this.rasterWidth, this.rasterHeight);
                            this.ctx.clip();
                        }
                        this._layerRotating = true;
                        // The turn every piece of writing is kept upright
                        // against, see _uprightRad.
                        this._keepTextUpright = this._layerLabelsUpright(layer);
                        this._activeRotationRad = _rotDeg * Math.PI / 180;
                        this._beginLayerRotation(layer);   // rotate in place (own save)
                    }

                    // IDM Locator: the field, its borders and the marks in
                    // place of the cabinets (canvas-idm.js).
                    if (this._idmPass) this.renderIdmLayer(layer);
                    else if (!this._soloMuted(layer)) layer.panels.forEach(panel => {
                        // One screen's own picture leaves a blank cabinet
                        // out whole, its dashed ghost too.
                        if (this.soloScreen && panel.hidden) return;
                        // Cheap early skip for panels entirely outside the raster.
                        // Skip this optimization while rotating, a rotated panel
                        // may land inside the view even if its unrotated pos is out
                        // - and skip it for a drawing the raster does not bound,
                        // see ignoreRasterBounds in renderPanel.
                        if (!_rotating && !this.ignoreRasterBounds
                            && (panel.x + dx >= this.rasterWidth
                                || panel.y + dy >= this.rasterHeight)) return;

                        // Render all panels - visible and hidden (hidden as ghost outlines)
                        this.renderPanel(panel, layer);
                    });

                    // The wall's own edges, for the label registry: noted
                    // in the very frame the cabinets were drawn in.
                    if (this.labelProbe) this._noteWallEdges(layer);

                    // Render Circle with X test pattern. Every condition lives
                    // inside, because a group draws ONE pattern across its
                    // members and the decision about which member draws it
                    // cannot be made from this layer alone.
                    this._svgGroup('Test pattern', layer);
                    if (!this._idmPass && this._stageOn('Test pattern') && !this._soloApart(layer)) this.renderCircleWithX(layer);

                    // The screen's writing waits for the label pass, after
                    // every border, outline and grid line (_renderLayerWriting).
                    this._labelPassLayers.push(layer);

                    // v0.9.3: end the rotation.
                    if (_rotating) {
                        this.ctx.restore();          // pop the rotation transform
                        this._layerRotating = false;
                        this._keepTextUpright = false;
                        this._activeRotationRad = 0;
                        this.ctx.restore();          // pop the raster clip
                    }

                    if (needsShift) this.ctx.restore();
                }
                });
                // v0.8.6: pop per-canvas mirror so the outline draws in
                // un-mirrored space (and so the next canvas's mirror
                // decision is independent).
                if (_canvasMirror) {
                    this.ctx.restore();
                    this._mirror = false;
                }
                // Canvas outline drawn LAST so it sits on top of any
                // layer content that bleeds outside the raster bounds.
                // Never part of a picture export - unless the Elements
                // export asks for it by name, as its own layer to keep or bin.
                if (this.renderStages
                        ? this.renderStages.has('Canvas outline')
                        : !this.exportMode) {
                    _overImages(() => this._drawCanvasOutline(canvas, canvas.id === _activeCanvasId));
                }
                if (needsCanvasShift) this.ctx.restore();
            });
            // Per-layer translates have been restored, clear the cached
            // render offset so any later renderers (selection overlays,
            // error badges) that happen to call _clipToActiveRaster get
            // raster bounds in real screen space, not in the last layer's
            // translated space.
            this._renderDx = 0;
            this._renderDy = 0;
            // Slice 6: clear the per-canvas raster scope so any post-pass
            // (overlays, badges, hit-testing during this render) sees the
            // active canvas's raster via the getter again.
            this._activeRenderCanvas = null;

            // The Rigging view's header bars sit above each wall.
            if (this.viewMode === 'rigging') {
                this._riggingHits = [];     // refilled by renderRiggingBars: what the mouse can grab
                this._riggingEdges = [];    // ... and the edges between bars
                this._riggingZones = [];    // ... and where a Custom click or drag lays bars
                this._riggingTags = [];     // ... and the angles at the seams that bend
                this._riggingWalls = [];    // ... and the walls Add angle picks a seam on
                this._riggingBent = null;   // (the bent walls, worked out once a frame)
                _overImages(() => window.app.project.layers.forEach(layer => {
                    if (layer.visible && !this._soloMuted(layer)) {
                        this._svgGroup('Rigging', layer);
                        _withLayerWs(layer, () => this.renderRiggingBars(layer));
                    }
                }));
            }

            // The interaction chrome: the selected screens' outlines, the
            // Shift+drag box, the screen marquee, the port pick box and the
            // landing pulse. None of it is part of the picture, so while the
            // pixel grid is drawn (1000% and past it) it goes on after the grid
            // and stays clear of it; with no grid it goes here, under the
            // writing (the label pass below).
            const _gridOn = this.zoom >= 10 && !this.exportMode;
            const _drawChrome = () => {
                // Draw bounding boxes around selected layers (skip during export)
                // These render OUTSIDE the per-layer ctx.translate, so use the
                // active-view bounds.
                if (!this.exportMode && window.app && window.app.selectedLayerIds && window.app.selectedLayerIds.size > 0) {
                    const selectedIds = window.app.selectedLayerIds;
                    window.app.project.layers.forEach(layer => {
                        if (!layer.visible) return;
                        if (!selectedIds.has(layer.id)) return;
                        _withLayerWs(layer, () => {
                            const bounds = this.getLayerFootprintInActiveView(layer);
                            const layerWidth = bounds.width;
                            const layerHeight = bounds.height;
                            this.ctx.strokeStyle = (window.app.currentLayer && window.app.currentLayer.id === layer.id) ? '#00ccff' : '#4A90E2';
                            this.ctx.lineWidth = 2 / this.zoom;
                            this.ctx.setLineDash([8 / this.zoom, 4 / this.zoom]);
                            this._strokeLayerOutline(layer, bounds);
                            this.ctx.setLineDash([]);
                        });
                    });
                }

                // Draw bounding box around selected layer ONLY during Shift+Drag (skip during export)
                if (!this.exportMode && this.isDraggingLayer && window.app && window.app.currentLayer) {
                    const selectedLayer = window.app.currentLayer;
                    if (selectedLayer.visible) {
                        _withLayerWs(selectedLayer, () => {
                            const bounds = this.getLayerFootprintInActiveView(selectedLayer);
                            const layerWidth = bounds.width;
                            const layerHeight = bounds.height;

                            this.ctx.strokeStyle = '#4A90E2';  // Blue highlight color
                            this.ctx.lineWidth = 3 / this.zoom;  // Scale with zoom
                            this.ctx.setLineDash([10 / this.zoom, 5 / this.zoom]);
                            this._strokeLayerOutline(selectedLayer, bounds);
                            this.ctx.setLineDash([]);
                        });
                    }
                }

                // Draw selection rectangle + highlight for layer multi-select (skip during export)
                if (!this.exportMode && this.isSelectingLayers && this.layerSelectionRect) {
                    const minX = Math.min(this.layerSelectionRect.x1, this.layerSelectionRect.x2);
                    const maxX = Math.max(this.layerSelectionRect.x1, this.layerSelectionRect.x2);
                    const minY = Math.min(this.layerSelectionRect.y1, this.layerSelectionRect.y2);
                    const maxY = Math.max(this.layerSelectionRect.y1, this.layerSelectionRect.y2);

                    this.ctx.save();
                    // Darken selected layers while dragging
                    if (window.app && window.app.project) {
                        window.app.project.layers.forEach(layer => {
                            if (!layer.visible) return;
                            // Active-view bounds, selection rect is in world coords
                            // matching the rendered (possibly show-shifted) layout.
                            // For multi-canvas, shift bounds into workspace coords
                            // so the intersection test compares apples-to-apples
                            // with the selection rect (which is in workspace coords
                            //, captured from world-space mouse events).
                            const { wx, wy } = _layerWs(layer);
                            // A turned image or text layer: the box around it.
                            const bounds = this._layerTurnDeg(layer)
                                ? this.getLayerFootprintInActiveView(layer)
                                : this.getLayerBoundsInActiveView(layer);
                            const layerWidth = bounds.width;
                            const layerHeight = bounds.height;
                            const x1 = bounds.x + wx;
                            const y1 = bounds.y + wy;
                            const x2 = x1 + layerWidth;
                            const y2 = y1 + layerHeight;
                            const intersects = x1 <= maxX && x2 >= minX && y1 <= maxY && y2 >= minY;
                            if (intersects) {
                                this.ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
                                this.ctx.fillRect(x1, y1, layerWidth, layerHeight);
                            }
                        });
                    }

                    this.ctx.strokeStyle = '#4A90E2';
                    this.ctx.lineWidth = 2 / this.zoom;
                    this.ctx.setLineDash([6 / this.zoom, 4 / this.zoom]);
                    this.ctx.strokeRect(minX, minY, maxX - minX, maxY - minY);
                    this.ctx.setLineDash([]);
                    this.ctx.restore();
                }

                // The Shift+drag box picking data ports (app-merge-runs.js): the
                // same dashed outline the screen marquee draws; the ports it
                // will pick light up under it (_runUnderlayLit).
                const pickBox = this._portPickPending && this._portPickPending.rect;
                if (!this.exportMode && pickBox) {
                    this.ctx.save();
                    this.ctx.strokeStyle = '#4A90E2';
                    this.ctx.lineWidth = 2 / this.zoom;
                    this.ctx.setLineDash([6 / this.zoom, 4 / this.zoom]);
                    this.ctx.strokeRect(Math.min(pickBox.x1, pickBox.x2), Math.min(pickBox.y1, pickBox.y2),
                        Math.abs(pickBox.x2 - pickBox.x1), Math.abs(pickBox.y2 - pickBox.y1));
                    this.ctx.setLineDash([]);
                    this.ctx.restore();
                }

                // The landing pulse (pulseLayer): a transient outline that grows
                // and fades over the pulsed layer for ~1.2s, so "center on this
                // screen" ends with the eye on the right wall. Pure view state -
                // it self-clears by time, never touches the project, and skips
                // exports entirely. The animation rides ONE queued frame at a
                // time rather than a timer: render() is called from everywhere,
                // and a second scheduler would double-draw.
                if (!this.exportMode && this._pulse) {
                    const now = performance.now();
                    if (now >= this._pulse.until) {
                        this._pulse = null;
                    } else {
                        const layer = window.app.project.layers.find(
                            l => String(l.id) === String(this._pulse.layerId));
                        if (layer && layer.visible) {
                            _withLayerWs(layer, () => {
                                const b = this.getLayerFootprintInActiveView(layer);
                                // 0 at the click, 1 at the fade's end.
                                const t = 1 - (this._pulse.until - now)
                                    / this._pulse.span;
                                const grow = (4 + 16 * t) / this.zoom;
                                this.ctx.save();
                                this.ctx.strokeStyle =
                                    `rgba(255, 85, 85, ${0.85 * (1 - t)})`;
                                this.ctx.lineWidth = 3 / this.zoom;
                                this.ctx.strokeRect(b.x - grow, b.y - grow,
                                                    b.width + grow * 2,
                                                    b.height + grow * 2);
                                this.ctx.restore();
                            });
                        }
                        if (!this._pulseFrame) {
                            this._pulseFrame = requestAnimationFrame(() => {
                                this._pulseFrame = null;
                                this.render();
                            });
                        }
                    }
                }
            };
            if (!_gridOn) _overImages(_drawChrome);

            // The Pixel Map's cabinet selection: a tint and an outline on
            // each picked cabinet, under the writing (its count badge is
            // drawn after it).
            if (!this.exportMode && this.viewMode === 'pixel-map' && !this._idmPass) {
                _overImages(() => this.renderPixelMapSelectionOverlay());
            }

            // ── The label pass ──────────────────────────────────────────
            // Every screen's writing, in the order the screens were drawn,
            // now that every border, outline and selection box is down,
            // with the pixel grid after it (Matt, 2026-11-09: "on any
            // screen or canvas ... we need to have screen labels and stuff
            // to be overtop of borders etc."). Each screen is put back in
            // the frame its own pass used: its canvas's workspace and Front/Back mirror
            // (_withLayerWs), its Show Look offset and its rotation with
            // the raster clip that goes with it. A screen drawn LATER over
            // this one still covers its writing where the two overlap
            // (_clipOutLaterLayers): only lines went under, never another
            // screen. An image or text layer over it is painted after it
            // (_planOverlays), so it covers the writing where it is solid.
            //
            // _inLayerFrame(layer, later, rotated, upright): `rotated`
            // runs turned with the screen, `upright` after the turn is
            // popped (the corner readouts). `later` is the draw-order list
            // whose layers after this one cover it, or null.
            const _inLayerFrame = (layer, later, rotated, upright) => {
                const _cid = this._effectiveLayerCanvasId(layer);
                const _prevCanvas = this._activeRenderCanvas;
                this._activeRenderCanvas = (_cid && _canvasById[_cid]) || null;
                try {
                    _withLayerWs(layer, () => {
                        this.ctx.save();
                        // Another screen of the group one screen's own
                        // picture is drawn from: its pass runs (the runs it
                        // owns that cross into the screen are queued in
                        // it), and nothing of it is painted.
                        if (this._soloMuted(layer)) {
                            this.ctx.beginPath();
                            this.ctx.rect(0, 0, 0, 0);
                            this.ctx.clip();
                        }
                        if (later) this._clipOutLaterLayers(layer, later);
                        const { dx, dy } = this.getLayerRenderOffset(layer);
                        if (dx || dy) this.ctx.translate(dx, dy);
                        this._renderDx = dx;
                        this._renderDy = dy;
                        const _deg = this._layerRotationDeg(layer);
                        const _rot = (_deg === 90 || _deg === 180 || _deg === 270);
                        if (_rot) {
                            this.ctx.save();
                            if (!this.ignoreRasterBounds) {
                                this.ctx.beginPath();
                                this.ctx.rect(-dx, -dy, this.rasterWidth, this.rasterHeight);
                                this.ctx.clip();
                            }
                            this._layerRotating = true;
                            // the screen's writing stands upright (_uprightRad)
                            this._keepTextUpright = this._layerLabelsUpright(layer);
                            this._activeRotationRad = _deg * Math.PI / 180;
                            this._beginLayerRotation(layer);
                        }
                        try {
                            rotated(_rot);
                        } finally {
                            if (_rot) {
                                this.ctx.restore();
                                this._layerRotating = false;
                                this._keepTextUpright = false;
                                this._activeRotationRad = 0;
                                this.ctx.restore();
                            }
                        }
                        if (upright) upright();
                        this._renderDx = 0;
                        this._renderDy = 0;
                        this.ctx.restore();
                    });
                } finally {
                    this._activeRenderCanvas = _prevCanvas;
                }
            };
            // _labelPassDrawn is read through the member labels and the
            // pixel grid below (_layersDrawnAfter) and emptied after them.
            const _labelLayers = this._labelPassLayers || [];
            this._labelPassLayers = [];
            const _turns = this._labelPasses(_labelLayers, _overlays);
            this._dryMarks = () => this._dryNameMarks(_turns, _inLayerFrame);
            // The powered breakout boxes (app-box-power.js), in exports too:
            // every tag of the frame laid out together first, then drawn on
            // the page, outside any screen's own frame - the feed lines
            // under every screen's writing, so none crosses a disc's label,
            // the tags after it (canvas-power.js _planBoxPower).
            this._boxPowerPlan = null;
            // The tags of a group whose runs cross from member to member
            // are laid out together before any of its passes is drawn
            // (canvas-power.js _planGroupTags).
            this._groupTagPlan = null;
            if ((this.viewMode === 'data-flow' && this._stageOn('Data'))
                    || (this.viewMode === 'power' && this._stageOn('Power'))) {
                this._planGroupTags(_labelLayers);
            }
            const _boxPower = this.viewMode === 'power' && this._stageOn('Power');
            const _boxPowerPass = (pass, layers) => layers.forEach(layer => {
                if (!layer || !layer.visible) return;
                this._svgGroup('Power', layer);
                this.renderBoxPower(layer, pass);
            });
            if (_boxPower) {
                this._planBoxPower(_labelLayers, _inLayerFrame);
                _boxPowerPass('feeds', _labelLayers);
            }
            // the bubbles and tags are taken down as they are painted, for
            // the names (canvas-labels.js, `mark`)
            if (this._marks && !this._marks.frozen) this._marks.rec = true;
            _turns.forEach(turn => {
                turn.layers.forEach(layer => {
                    if (!layer || !layer.visible || this._soloApart(layer)) return;
                    _inLayerFrame(layer, this._layersDrawnAfter(layer),
                        (rotating) => this._renderLayerWriting(layer, rotating),
                        () => {
                            // The corner X,Y readouts (Pixel Map and Show Look), on the
                            // page: level, or turned by their own checkbox
                            // (canvas-labels.js _cornerReadoutTurn).
                            this._svgGroup('Screen name', layer);
                            if (!this._idmPass && this._stageOn('Screen name')) this.renderLayerOffsets(layer);
                        });
                });
                // v0.11.0 screen groups: the manual paths that cross from one member
                // to the next, drawn now that every member's cabinets are down.
                // Deliberately NOT gated on exportMode - a wall wired across two
                // members has to appear on the printed map too, and drawing it here
                // is also the only way it survives being covered by a peer that
                // renders after its owner.
                if ((this.viewMode === 'data-flow' && this._stageOn('Data'))
                        || (this.viewMode === 'power' && this._stageOn('Power'))) {
                    this._renderCrossMemberPaths(this.viewMode === 'power' ? 'power' : 'data');
                }
                // (over the crossing runs too: a box at the end of a run has its
                // tag on the run's last panel)
                if (_boxPower) _boxPowerPass('boxes', turn.layers);

                // Group members' name plates, held back from the loop above so
                // they sit on top of the crossing runs the overlay just drew,
                // each in the frame its own pass used. Still under any screen
                // drawn over the member later, other than its own group's
                // members.
                const _deferredLabels = this._deferredMemberLabels || [];
                this._deferredMemberLabels = [];
                if (this._marks && this._marks.rec) {
                    _deferredLabels.forEach(l => l && this._marks.cuts.set(l.id, this._marks.list.length));
                }
                _deferredLabels.forEach(layer => {
                    if (!layer || !layer.visible) return;
                    const peers = (window.app && window.app.groupMembersOf(layer)) || [];
                    _inLayerFrame(layer, this._layersDrawnAfter(layer, peers), () => {
                        this._svgGroup('Screen name', layer);
                        this._namesWithMarks(layer);
                    });
                });

                // The images and text layers over what was just written.
                turn.overlays.forEach(o => _inLayerFrame(o.layer, null, () => this._paintOverlay(o)));
            });
            this._keepNameMarks();

            // The lines that go over those, inside the pixels they waited
            // with (_overImages). What a drawing leaves for the mouse and
            // the label registry was left the first time.
            if (_again.length) {
                const left = ['_riggingHits', '_riggingEdges', '_riggingZones', '_riggingTags', '_riggingWalls', 'labelProbe']
                    .map(k => [k, this[k]]);
                left.forEach(([k]) => { this[k] = k === 'labelProbe' ? null : []; });
                _again.forEach(({ fn, boxes, m }) => {
                    this.ctx.save();
                    this._clipToBoxes(boxes, true);
                    this.ctx.setTransform(m);
                    fn();
                    this.ctx.restore();
                });
                left.forEach(([k, v]) => { this[k] = v; });
            }

            // The cabinets picked for a custom data or power run: a dark
            // tint on each, over the writing and, like the Pixel Map's
            // cabinet selection, under the pixel grid.
            if (!this.exportMode && this.viewMode === 'data-flow') this.renderCustomSelectionOverlay();
            if (!this.exportMode && this.viewMode === 'power') this.renderPowerSelectionOverlay();

            // IDM Locator: the live highlight, over every screen. The output
            // window's frame is drawn without it (_idmNoHighlight) and has
            // it laid on by app-output-display.js, so a move costs that
            // window one copy, not a render.
            if (this._idmPass && !this._idmNoHighlight) this.renderIdmHighlight();

            // The custom-run readout in the canvas strip follows this frame:
            // whichever view is up, if no badge call fired (not custom mode,
            // another view, no layer) the readout hides. An export render
            // never touches it - the strip is not on paper and the next
            // interactive frame is the one that decides.
            if (!this.exportMode) this._activeBadgeShown = false;
            if (!this.exportMode && this.viewMode === 'data-flow') this.renderCustomActivePortBadge();
            if (!this.exportMode && this.viewMode === 'power') this.renderPowerActiveCircuitBadge();
            if (!this.exportMode && !this._activeBadgeShown) this._syncCustomRunReadout(null);
            // Always show the perspective badge (BACK VIEW) in wiring views
            // when in back perspective. Renders in both interactive view and
            // export so the printed map is unambiguous.
            // The badge and the error overlays belong to the wiring they
            // annotate: the Data stage on the Data view, Power on Power.
            const _wiringStageOn = this.viewMode === 'data-flow' ? this._stageOn('Data')
                : this.viewMode === 'power' ? this._stageOn('Power') : true;
            if ((this.viewMode === 'data-flow' || this.viewMode === 'power') && _wiringStageOn) {
                this._svgGroup('Back view');
                this.renderPerspectiveBadge();
            }

            // Third pass: the capacity error overlays, on top of the labels and
            // under the pixel grid (Data Flow mode only)
            if (this.viewMode === 'data-flow' && _wiringStageOn) {
                window.app.project.layers.forEach(layer => {
                    if (layer.visible && !this._soloMuted(layer)) {
                        this._svgGroup('Data', layer);
                        _withLayerWs(layer, () => this.renderCapacityErrorOverlay(layer));
                    }
                });
            }
            if (this.viewMode === 'power' && _wiringStageOn) {
                window.app.project.layers.forEach(layer => {
                    if (layer.visible && !this._soloMuted(layer)) {
                        this._svgGroup('Power', layer);
                        _withLayerWs(layer, () => this.renderPowerErrorOverlay(layer));
                    }
                });
            }

            // The pixel grid (all view modes, 1000%+ zoom, never on paper),
            // over everything drawn on the screens: every cabinet, every
            // screen's writing (name plates, group names, corner readouts,
            // Cabinet IDs, the data and power runs with their discs and
            // tags), the picked cabinets' tint, the IDM Locator highlight,
            // the BACK badge and the red error boxes, the way a photo
            // editor lays its pixel grid over the whole picture (the owner,
            // 2026-11-16: "labels should not cover the grid i need to be
            // able to see the pixels"; 2026-11-17: "i still want to see
            // the grid"). Each screen's grid is drawn in the frame its
            // cabinets were: its canvas's workspace and Front/Back mirror,
            // its Show Look offset, its rotation and its own canvas's
            // raster. A screen drawn later over this one covers its grid
            // there, as it covers its cabinets (_clipOutLaterLayers): only
            // the upper screen's grid shows. The pixels are the screens',
            // so a screen's grid runs on under an image or text layer, seen
            // through its clear parts and over its solid ones, and such a
            // layer has a grid of its own only where no screen stands.
            if (_gridOn) {
                const drawn = this._labelPassDrawn || [];
                drawn.forEach((d, at) => {
                    const layer = d.layer;
                    if (!layer || !layer.visible) return;
                    const over = this._isScreen(layer) ? this._layersDrawnAfter(layer)
                        : drawn.filter((o, i) => o.canvasId === d.canvasId && (i > at || this._isScreen(o.layer))).map(o => o.layer);
                    _inLayerFrame(layer, over, () => this.renderPixelGrid(layer));
                });
            }
            this._labelPassDrawn = [];

            // The interaction chrome, over the grid (see _drawChrome).
            if (_gridOn) _drawChrome();

            // The Pixel Map's "N panels selected" count: a readout fixed to
            // the frame's corner, not part of any screen, so it is drawn
            // last, over the grid and the chrome.
            if (!this.exportMode && this.viewMode === 'pixel-map' && !this._idmPass) {
                this.renderPixelMapSelectionBadge();
            }
        }
        
        this.ctx.restore();
        // The label lock's guide lines, over everything, only while a
        // label is being dragged (canvas-input.js).
        if (!this.exportMode) this._drawLabelLockGuides();
        if (_rlT0) this._rlEnd(_rlT0);
    }
    
    // The parts of a circle that stand on the active raster, as [from, to]
    // angles of the space it is drawn in: one whole turn when all of it does,
    // none when none does. `turn` is the rotation the layer is being drawn
    // in (_layerRotationGeom), since the raster does not turn with it.
    _arcsOnCanvas(cx, cy, r, turn = null) {
        const TAU = Math.PI * 2;
        if (this.ignoreRasterBounds) return [[0, TAU]];
        const rad = turn ? turn.deg * Math.PI / 180 : 0;
        const x = turn ? turn.cx + (cx - turn.cx) * Math.cos(rad) - (cy - turn.cy) * Math.sin(rad) : cx;
        const y = turn ? turn.cy + (cx - turn.cx) * Math.sin(rad) + (cy - turn.cy) * Math.cos(rad) : cy;
        const left = -(this._renderDx || 0);
        const top = -(this._renderDy || 0);
        const right = left + this.rasterWidth;
        const bottom = top + this.rasterHeight;
        const on = (a) => {
            const px = x + r * Math.cos(a);
            const py = y + r * Math.sin(a);
            return px >= left && px <= right && py >= top && py <= bottom;
        };
        // where the circle crosses the line of each edge
        const cuts = [];
        [left, right].forEach((edge) => {
            const c = (edge - x) / r;
            if (Math.abs(c) < 1) cuts.push(Math.acos(c), TAU - Math.acos(c));
        });
        [top, bottom].forEach((edge) => {
            const c = (edge - y) / r;
            if (Math.abs(c) < 1) cuts.push((Math.asin(c) + TAU) % TAU, Math.PI - Math.asin(c));
        });
        if (!cuts.length) return on(0) ? [[0, TAU]] : [];
        cuts.sort((a, b) => a - b);
        const arcs = [];
        cuts.forEach((from, i) => {
            const to = i + 1 < cuts.length ? cuts[i + 1] : cuts[0] + TAU;
            if (to - from > 1e-9 && on((from + to) / 2)) arcs.push([from - rad, to - rad]);
        });
        return arcs;
    }

    // The circle-and-X is a test pattern for THE WALL - you look at it to see
    // the wall is whole and square. A group is one wall, so it gets ONE
    // pattern spanning its members, not a circle per screen: two half-meter
    // sections beside a one-meter section would otherwise show three separate
    // circles on a wall that is meant to read as one.
    //
    // Drawn in the HOST's pass (the last member in render order) so it lands
    // on top of every member's cabinets, and sized from the union of their
    // bounds - the same host/union pair renderLayerLabels already uses for the
    // group's single name label, expressed in the host's own draw space.
    //
    // An ungrouped screen, or a group with only one drawn member, takes the
    // untouched original path.
    renderCircleWithX(layer) {
        if (this.viewMode !== 'pixel-map' || (layer.type || 'screen') === 'image') return;
        const plan = this._groupLabelPlan(layer);
        // show_circle_with_x is a shared group field, but read it off the same
        // member that supplies the label config so the group has ONE answer
        // even in a project saved before that field was shared.
        const cfg = plan ? plan.cfg : layer;
        if (!cfg.show_circle_with_x) return;
        // Peers bow out; only the host draws, exactly once for the group.
        if (plan && layer !== plan.host) return;

        const bounds = plan
            ? this._groupUnionBounds(plan.members, plan.host)
            : this.getLayerBounds(layer);
        const layerWidth = bounds.width;
        const layerHeight = bounds.height;
        const centerX = bounds.x + layerWidth / 2;
        const centerY = bounds.y + layerHeight / 2;

        // Circle radius is about 40% of the smaller dimension (based on professional LED software reference)
        const radius = Math.min(layerWidth, layerHeight) * 0.40;

        // Save context and clip to active raster bounds (translate-aware)
        this.ctx.save();
        this._clipToActiveRaster();

        // v0.11.0: the group's pattern is measured across the whole wall
        // (_groupUnionBounds), so it must not be turned about the HOST member's
        // center - the render loop is inside _beginLayerRotation(host) here.
        // Cancel that for the pattern only; the ctx.save above pops it. A lone
        // screen keeps rotating with its own pattern, as it always has.
        if (plan) this._unrotateLayerInPlace(layer);

        this.ctx.strokeStyle = this.getLayerBorderColor(cfg, 'pixel-map');
        this.ctx.lineWidth = 2;
        
        // Draw perfect circle, only what of it stands on the canvas: Safari
        // drew a whole circle's stroke past the clip, so one on a screen
        // hanging off the canvas stood below its cabinets (the owner's
        // picture, 2026-12-16).
        const turn = !plan && this._layerRotating ? this._layerRotationGeom(layer) : null;
        this._arcsOnCanvas(centerX, centerY, radius, turn).forEach(([from, to]) => {
            this.ctx.beginPath();
            this.ctx.arc(centerX, centerY, radius, from, to);
            this.ctx.stroke();
        });
        
        // Draw X from corner to corner of entire layer
        this.ctx.beginPath();
        // Top-left to bottom-right
        this.ctx.moveTo(bounds.x, bounds.y);
        this.ctx.lineTo(bounds.x + layerWidth, bounds.y + layerHeight);
        // Top-right to bottom-left
        this.ctx.moveTo(bounds.x + layerWidth, bounds.y);
        this.ctx.lineTo(bounds.x, bounds.y + layerHeight);
        this.ctx.stroke();
        
        // Restore context (remove clipping)
        this.ctx.restore();
    }
    
    // The displayed zoom percentage is 1 raster-pixel-to-1-device-pixel based,
    // so "100%" truly means actual size. Internally `this.zoom` still maps
    // raster pixels to CSS pixels; on a Retina display devicePixelRatio is 2,
    // so 100% displayed == this.zoom == 0.5 (1 raster px → 0.5 CSS px → 1
    // device px). This keeps render math unchanged and only adjusts the I/O
    // boundary with the zoom-level input.
    _displayDpr() { return window.devicePixelRatio || 1; }
    viewKey() { return `${this.zoom}|${this.panX}|${this.panY}`; }
    _zoomToPercent(z) { return Math.round(z * this._displayDpr() * 100); }
    _percentToZoom(p) { return p / 100 / this._displayDpr(); }

    zoomIn() {
        this.zoom = Math.min(500.0, this.zoom * 1.2);  // Max 50000% for pixel-level zoom
        document.getElementById('zoom-level').value = `${this._zoomToPercent(this.zoom)}%`;
        this.renderView();
    }

    zoomOut() {
        this.zoom = Math.max(0.01, this.zoom / 1.2);
        document.getElementById('zoom-level').value = `${this._zoomToPercent(this.zoom)}%`;
        this.renderView();
    }

    setZoom(zoomLevel) {
        this.zoom = Math.max(0.01, Math.min(500.0, zoomLevel));
        document.getElementById('zoom-level').value = `${this._zoomToPercent(this.zoom)}%`;
        this.renderView();
    }
    
    /**
     * Compute the workspace bounding box of all visible canvases. Returns
     * {x, y, width, height} of the union. Falls back to a synthetic box at
     * (0, 0, rasterWidth, rasterHeight) for projects with no canvases array
     * (pre-Slice-1) or when no canvases are visible.
     */
    _workspaceBounds() {
        const proj = window.app && window.app.project;
        const canvases = (proj && Array.isArray(proj.canvases)) ? proj.canvases : [];
        const visible = canvases.filter(c => c && c.visible !== false);
        if (visible.length === 0) {
            return { x: 0, y: 0, width: this.rasterWidth, height: this.rasterHeight };
        }
        const useShow = this.isShowLookView();
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        visible.forEach(c => {
            // v0.8.5.3: workspace bbox uses the active view's canvas position.
            const ws = this._canvasWorkspace(c);
            const wx = ws.wx;
            const wy = ws.wy;
            const w = (useShow && c.show_raster_width) || c.raster_width || 0;
            const h = (useShow && c.show_raster_height) || c.raster_height || 0;
            if (wx < minX) minX = wx;
            if (wy < minY) minY = wy;
            if (wx + w > maxX) maxX = wx + w;
            if (wy + h > maxY) maxY = wy + h;
        });
        return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    }

    fitToView(byUser = false) {
        // Fit on the 3D tab frames the stage instead (app-stage3d.js), when
        // the person asks for it (the shortcut, View > Fit). The fits the
        // app makes by itself - at launch, on a load, on a new screen -
        // leave the 3D camera where it is: a reload into the tab kept its
        // saved camera only when the fit happened to look the same way,
        // and the camera never moves by surprise. The tab frames itself the
        // first time a show with no saved camera opens it.
        // The Fiber Plan frames its own drawing on every fit, the app's
        // own too (a show opened while it is showing).
        if (this.viewMode === 'fiber-plan') {
            if (window.app && typeof window.app._fpFit === 'function') window.app._fpFit();
            return;
        }
        if (this.viewMode === '3d') {
            if (byUser && window.app && typeof window.app._s3dFit === 'function') {
                window.app._s3dFit(true, null, { animate: true });
            }
            return;
        }
        // Multi-canvas (v0.8 Slice 3): fit to the union bbox of all visible
        // canvases instead of just the active canvas's raster.
        const bb = this._workspaceBounds();
        const w = bb.width || this.rasterWidth;
        const h = bb.height || this.rasterHeight;
        const zoomX = (this.canvas.width * 0.9) / w;
        const zoomY = (this.canvas.height * 0.9) / h;
        this.zoom = Math.min(zoomX, zoomY);
        this.panX = (this.canvas.width - w * this.zoom) / 2 - bb.x * this.zoom;
        this.panY = (this.canvas.height - h * this.zoom) / 2 - bb.y * this.zoom;
        document.getElementById('zoom-level').value = `${this._zoomToPercent(this.zoom)}%`;
        this.render();
    }

    /**
     * Arm the landing pulse on a layer for ~1.2s and kick a frame; the
     * render pass draws (and eventually clears) it. View state only - the
     * caller centering the canvas (app-dock.js centerCanvasOnLayer) has
     * already moved the pan, and neither half earns an undo entry.
     */
    pulseLayer(layerId) {
        const span = 1200;
        this._pulse = { layerId, span, until: performance.now() + span };
        this.render();
    }

    // What 1:1 (Zoom to Selection) frames: every screen in the selection, as
    // drawn. A grouped screen stands for its whole wall - every member this
    // view draws (shown, on a shown canvas), wherever its canvas sits - the
    // way a canvas click selects it; a screen picked on its own in the
    // Screens list (#125, app _listPickedMember) stands for itself. Empty
    // when nothing selected is drawn; the caller then frames the current
    // screen alone, as before.
    _zoomSelectionLayers() {
        const app = window.app;
        if (!app || !app.project) return [];
        const layers = app.project.layers || [];
        const sel = app.selectedLayerIds;
        const chosen = layers.filter(l => (sel && sel.has(l.id)) || l === app.currentLayer);
        const picked = typeof app._listPickedMember === 'function' ? app._listPickedMember() : null;
        const canvases = Array.isArray(app.project.canvases) ? app.project.canvases : [];
        const drawn = l => {
            if (!l || l.visible === false) return false;
            const cid = this._effectiveLayerCanvasId(l);
            const c = cid ? canvases.find(cv => cv && cv.id === cid) : null;
            return !(c && c.visible === false);
        };
        const out = new Set();
        chosen.forEach(l => {
            const g = l === picked ? null : this._groupForLayer(l);
            const members = g && typeof app.getGroupMembers === 'function'
                ? app.getGroupMembers(g).filter(m => m && (m.type || 'screen') === 'screen') : [];
            (members.length ? members : [l]).forEach(m => { if (drawn(m)) out.add(m); });
        });
        return layers.filter(l => out.has(l));
    }

    zoomActual() {
        if (!window.app || !window.app.currentLayer) {
            // 1:1 sizing: 1 raster px == 1 device px (so on Retina, halve the
            // CSS-pixel scale).
            this.zoom = 1.0 / this._displayDpr();
            this.panX = 100;
            this.panY = 100;
        } else {
            // Zoom to the selection in the active view, so it matches what's
            // rendered: the union of each screen's footprint (where a rotated
            // screen actually draws) moved by its own canvas's workspace
            // position in this view (_layerCanvasOffset: show_canvas_id in
            // Show Look / Data / Power). A group can span canvases, so the
            // union is taken in workspace coordinates.
            let layers = this._zoomSelectionLayers();
            if (!layers.length) layers = [window.app.currentLayer];
            let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
            layers.forEach(layer => {
                const b = this.getLayerFootprintInActiveView(layer);
                const ws = this._layerCanvasOffset(layer);
                x1 = Math.min(x1, b.x + ws.wx);
                y1 = Math.min(y1, b.y + ws.wy);
                x2 = Math.max(x2, b.x + ws.wx + b.width);
                y2 = Math.max(y2, b.y + ws.wy + b.height);
            });
            const width = x2 - x1;
            const height = y2 - y1;
            const zoomX = (this.canvas.width * 0.9) / width;
            const zoomY = (this.canvas.height * 0.9) / height;
            this.zoom = Math.min(zoomX, zoomY);
            this.panX = this.canvas.width / 2 - (x1 + width / 2) * this.zoom;
            this.panY = this.canvas.height / 2 - (y1 + height / 2) * this.zoom;
        }
        document.getElementById('zoom-level').value = `${this._zoomToPercent(this.zoom)}%`;
        this.render();
    }

    /**
     * v0.8 Slice 9: snap a dragged canvas's edges to abut (or align with)
     * neighboring canvases. Threshold scales with current zoom so the snap
     * "feels" the same physical distance regardless of zoom level, ~14
     * device px on screen.
     *
     * Returns the (possibly snapped) {x, y} workspace position. Each axis is
     * checked independently so you can snap one side without locking the
     * other.
     */
    _snapCanvasToNeighbors(dragged, proposedX, proposedY) {
        if (!window.app || !window.app.project || !Array.isArray(window.app.project.canvases)) {
            return { x: proposedX, y: proposedY };
        }
        const useShow = this.isShowLookView();
        const draggedW = (useShow && dragged.show_raster_width) || dragged.raster_width || 0;
        const draggedH = (useShow && dragged.show_raster_height) || dragged.raster_height || 0;
        if (draggedW <= 0 || draggedH <= 0) return { x: proposedX, y: proposedY };
        // Snap threshold in workspace coords (zoom-corrected so on-screen
        // feel is consistent at any zoom).
        const threshold = 14 / Math.max(this.zoom, 0.0001);
        const draggedLeft = proposedX;
        const draggedRight = proposedX + draggedW;
        const draggedTop = proposedY;
        const draggedBottom = proposedY + draggedH;
        let bestDx = null, bestDy = null;
        const consider = (delta, current) => {
            if (Math.abs(delta) > threshold) return current;
            if (current === null || Math.abs(delta) < Math.abs(current)) return delta;
            return current;
        };
        for (const other of window.app.project.canvases) {
            if (!other || other.id === dragged.id || other.visible === false) continue;
            // v0.8.5.3: snap-to-neighbor in Show Look uses each canvas's
            // show workspace position (falls back to workspace_x/y when
            // null). Without this, snapping in Show Look targeted Pixel
            // Map positions and the just-dropped canvas could trigger a
            // false "overlap" toast against a neighbor's stale pixel-map
            // bounds that no longer reflects its show position.
            const _ws = this._canvasWorkspace(other);
            const ox = _ws.wx;
            const oy = _ws.wy;
            const ow = (useShow && other.show_raster_width) || other.raster_width || 0;
            const oh = (useShow && other.show_raster_height) || other.raster_height || 0;
            if (ow <= 0 || oh <= 0) continue;
            const otherLeft = ox, otherRight = ox + ow;
            const otherTop = oy, otherBottom = oy + oh;
            // X-axis snap candidates: abut (left-to-right, right-to-left)
            // plus aligned edges (left↔left, right↔right, centerline).
            bestDx = consider(otherRight - draggedLeft, bestDx);   // dragged.left snaps to other.right (abut)
            bestDx = consider(otherLeft - draggedRight, bestDx);   // dragged.right snaps to other.left (abut)
            bestDx = consider(otherLeft - draggedLeft, bestDx);    // align lefts
            bestDx = consider(otherRight - draggedRight, bestDx);  // align rights
            // Y-axis snap candidates
            bestDy = consider(otherBottom - draggedTop, bestDy);   // dragged.top snaps to other.bottom (abut)
            bestDy = consider(otherTop - draggedBottom, bestDy);   // dragged.bottom snaps to other.top (abut)
            bestDy = consider(otherTop - draggedTop, bestDy);      // align tops
            bestDy = consider(otherBottom - draggedBottom, bestDy);// align bottoms
        }
        return {
            x: proposedX + (bestDx || 0),
            y: proposedY + (bestDy || 0),
        };
    }

    calculateMagneticSnap(offsetX, offsetY, currentLayer) {
        // Zoom-consistent snap zone (~14 screen px, same feel as the canvas
        // snap), capped at 60 raster px so a zoomed-out view can't grab the
        // screen from a whole cabinet-width away.
        const snapDistance = Math.min(14 / (this.zoom || 1), 60);

        // v0.9.3: snap by the rotated FOOTPRINT. It's centered on the screen, so
        // its top-left sits at offset + fpD (fpD = 0 when unrotated). We snap the
        // footprint edges, then convert the result back to the layer offset.
        // A turned image or text layer snaps by the box around it, the same
        // way: its outermost points meet the edge.
        const b = this.getLayerBounds(currentLayer);
        const fpGeom = this._layerRotationGeom(currentLayer, b);
        const layerWidth = fpGeom.fw;
        const layerHeight = fpGeom.fh;
        const fpDx = (b.width - layerWidth) / 2;
        const fpDy = (b.height - layerHeight) / 2;

        const currentLeft = offsetX + fpDx;
        const currentRight = currentLeft + layerWidth;
        const currentTop = offsetY + fpDy;
        const currentBottom = currentTop + layerHeight;

        // v0.11.0: a screen group snaps as ONE object. The edges offered to the
        // snap are the UNION of the group's footprints (so the wall's left edge
        // is its left-most member's), and the peers are dropped as snap TARGETS
        // - they travel with the drag, so snapping to one would only ever pin
        // the group to itself. Every member takes the same delta during a drag,
        // so a peer's proposed edges are its current edges shifted by whatever
        // the primary is proposing.
        const peerIds = new Set();
        let groupLeft = currentLeft;
        let groupRight = currentRight;
        let groupTop = currentTop;
        let groupBottom = currentBottom;
        const groupMembers = this._groupDrawnMembers(currentLayer);
        if (groupMembers.length > 1) {
            const selfNow = this.getLayerFootprintInActiveView(currentLayer);
            groupMembers.forEach(m => {
                peerIds.add(m.id);
                if (m.id === currentLayer.id) return;
                const mb = this.getLayerFootprintInActiveView(m);
                const relX = mb.x - selfNow.x;
                const relY = mb.y - selfNow.y;
                groupLeft = Math.min(groupLeft, currentLeft + relX);
                groupRight = Math.max(groupRight, currentLeft + relX + mb.width);
                groupTop = Math.min(groupTop, currentTop + relY);
                groupBottom = Math.max(groupBottom, currentTop + relY + mb.height);
            });
        }

        // v0.10.1: the NEAREST candidate wins on each axis. The old code let
        // whichever candidate was checked last overwrite the rest, so dragging
        // toward the raster's left edge could land at a far layer's edge
        // instead (e.g. -40 rather than 0). Raster edges are seeded first so
        // they win exact ties (strict < keeps the earlier candidate).
        let bestX = null;
        let bestY = null;
        const considerX = (edgePos, target, resultOffset) => {
            const dist = Math.abs(edgePos - target);
            if (dist <= snapDistance && (!bestX || dist < bestX.dist)) bestX = { value: resultOffset, dist };
        };
        const considerY = (edgePos, target, resultOffset) => {
            const dist = Math.abs(edgePos - target);
            if (dist <= snapDistance && (!bestY || dist < bestY.dist)) bestY = { value: resultOffset, dist };
        };

        // Snap to raster boundaries, HARD EDGES ONLY.
        // v0.11.0: every candidate below is now written as "the offset that
        // puts THIS edge on THAT target" - offsetX + (target - edge). For an
        // ungrouped layer the group edges ARE the layer's edges, so each of
        // these still evaluates to exactly what it did before.
        considerX(groupLeft, 0, offsetX + (0 - groupLeft));
        considerX(groupRight, this.rasterWidth, offsetX + (this.rasterWidth - groupRight));
        considerY(groupTop, 0, offsetY + (0 - groupTop));
        considerY(groupBottom, this.rasterHeight, offsetY + (this.rasterHeight - groupBottom));

        // Snap to other layers' footprints, HARD EDGES ONLY.
        // v0.10.1: only layers that are neighbors on the perpendicular axis
        // (ranges overlap, or nearly touch within the snap zone) attract a
        // snap. A screen far above shouldn't grab a screen dragged along the
        // raster's bottom just because their widths line up.
        if (window.app && window.app.project) {
            window.app.project.layers.forEach(layer => {
                if (layer.id === currentLayer.id || !layer.visible) return;
                if (peerIds.has(layer.id)) return;   // travels with the drag

                const otherBounds = this.getLayerFootprintInActiveView(layer);
                const otherLeft = otherBounds.x;
                const otherRight = otherBounds.x + otherBounds.width;
                const otherTop = otherBounds.y;
                const otherBottom = otherBounds.y + otherBounds.height;

                const nearVertically = groupTop <= otherBottom + snapDistance &&
                    groupBottom >= otherTop - snapDistance;
                const nearHorizontally = groupLeft <= otherRight + snapDistance &&
                    groupRight >= otherLeft - snapDistance;

                if (nearVertically) {
                    // Left edge snaps
                    considerX(groupLeft, otherLeft, offsetX + (otherLeft - groupLeft));
                    considerX(groupLeft, otherRight, offsetX + (otherRight - groupLeft));
                    // Right edge snaps
                    considerX(groupRight, otherLeft, offsetX + (otherLeft - groupRight));
                    considerX(groupRight, otherRight, offsetX + (otherRight - groupRight));
                }
                if (nearHorizontally) {
                    // Top edge snaps
                    considerY(groupTop, otherTop, offsetY + (otherTop - groupTop));
                    considerY(groupTop, otherBottom, offsetY + (otherBottom - groupTop));
                    // Bottom edge snaps
                    considerY(groupBottom, otherTop, offsetY + (otherTop - groupBottom));
                    considerY(groupBottom, otherBottom, offsetY + (otherBottom - groupBottom));
                }
            });
        }

        // A turned image or text layer's box sits a fraction of a pixel off
        // its offset, so a whole-pixel offset would leave the snapped edge
        // up to half a pixel short: its snapped offset is kept exact.
        const exact = typeof this._layerTurnDeg === 'function' && !!this._layerTurnDeg(currentLayer);
        const keep = (best, v) => (best && exact ? best.value : Math.round(best ? best.value : v));
        return {
            x: keep(bestX, offsetX),
            y: keep(bestY, offsetY)
        };
    }
    
    setViewMode(mode) {
        // Ports picked on the wall belong to the Data view; a tab switch
        // drops them. A redraw of several ports as one keeps its drawing,
        // the way a single redraw does (finishMergeRedraw).
        if (window.app && window.app._portPicks && mode !== this.viewMode) {
            window.app._portPicks = null;
        }
        if (window.app && window.app._mergeRedraw && mode !== this.viewMode
                && typeof window.app.finishMergeRedraw === 'function') {
            window.app.finishMergeRedraw();
        }
        // An open override edit is a gesture of the view it began in; a tab
        // switch closes it (the override itself stays). The hover highlight
        // goes with it. The exception is coming back to Power to a circuit
        // redraw that undo opened on another tab: it waits there, the one
        // place it can go on.
        const openEdit = window.app && window.app._overrideEditing;
        const backToRedraw = !!openEdit && openEdit.kind === 'power'
            && mode === 'power' && this.viewMode !== 'power';
        if (openEdit && !backToRedraw && typeof window.app.endOverrideEdit === 'function') {
            window.app.endOverrideEdit();
        }
        if (window.app && window.app._overrideHover
                && typeof window.app.updateOverrideHover === 'function') {
            window.app.updateOverrideHover(false, 0, 0);
        }
        this.viewMode = mode;
        // Slice 6: rasterWidth/Height now read view-aware from the active
        // canvas via getters (pixel raster on pixel-map/cabinet-id, show
        // raster on show-look/data-flow/power), so no manual swap needed.
        // Refresh the toolbar inputs so the user sees the right numbers when
        // switching tabs.
        const rw = document.getElementById('toolbar-raster-width');
        const rh = document.getElementById('toolbar-raster-height');
        if (rw) rw.value = this.rasterWidth;
        if (rh) rh.value = this.rasterHeight;
        if (window.app && typeof window.app.syncCanvasSizeList === 'function') window.app.syncCanvasSizeList();
        this.render();
    }

    getLayerBorderColor(layer, mode = this.viewMode) {
        if (this.printerMode) return PRINTER_BORDER;
        if (!layer) return '#ffffff';
        if (mode === 'cabinet-id') return layer.border_color_cabinet || layer.border_color || '#ffffff';
        if (mode === 'data-flow') return layer.border_color_data || layer.border_color || '#ffffff';
        if (mode === 'power') return layer.border_color_power || layer.border_color || '#ffffff';
        return layer.border_color_pixel || layer.border_color || '#ffffff';
    }
    
    renderPanel(panel, layer) {
        // The outer render() loop applies ctx.translate(dx, dy) per layer for
        // Show Look / Data / Power so the panel's processor coords land at
        // their show position. The clip rect we set up here lives in that
        // *translated* space, so the raster boundary (in screen-relative
        // coords [0, rasterWidth]) maps to local coords [-dx, rasterWidth-dx].
        // Computing the clip without that shift drops panels whenever
        // panel.x >= rasterWidth in processor space, even when the show
        // offset places them inside the visible raster.
        const dx = this._renderDx || 0;
        const dy = this._renderDy || 0;
        // v0.9.3: while the layer is rotated, skip the raster clip (its rect would
        // be wrong in rotated space); the panel still draws inside its own bounds.
        //
        // `ignoreRasterBounds` skips it for the same reason from the other
        // direction: the binder draws ONE screen on its own sheet, where the
        // processor's raster is not what bounds the drawing. Clipping to it
        // there silently cut the wall - a screen standing 1900 units down the
        // canvas printed no cabinets at all on its sheet while its outline,
        // its rulers and its labels drew, and one at 800 lost every row past
        // the raster's height (2026-09-11). A Pixel Map export still clips,
        // because there a panel outside the raster really is outside the
        // picture.
        if (this._layerRotating || this.ignoreRasterBounds) {
            this.ctx.save();
        } else {
            const rasterLeft = -dx;
            const rasterTop = -dy;
            const rasterRight = this.rasterWidth - dx;
            const rasterBottom = this.rasterHeight - dy;
            const clipX = Math.max(rasterLeft, panel.x);
            const clipY = Math.max(rasterTop, panel.y);
            const clipRight = Math.min(rasterRight, panel.x + panel.width);
            const clipBottom = Math.min(rasterBottom, panel.y + panel.height);
            const clipWidth = clipRight - clipX;
            const clipHeight = clipBottom - clipY;

            if (clipWidth <= 0 || clipHeight <= 0) return;

            this.ctx.save();
            this.ctx.beginPath();
            this.ctx.rect(clipX, clipY, clipWidth, clipHeight);
            this.ctx.clip();
        }

        // Render based on view mode
        this._svgGroup('Panels', layer);
        switch (this.viewMode) {
            case 'pixel-map':
                this.renderPixelMap(panel, layer);
                break;
            case 'cabinet-id':
                this.renderCabinetID(panel, layer);
                break;
            case 'show-look':
                // Show Look uses the same checkerboard look as Pixel Map so
                // the user can see the screen arrangement; only the layout
                // (positions) differs.
                this.renderPixelMap(panel, layer);
                break;
            case 'data-flow':
                this.renderDataFlow(panel, layer);
                break;
            case 'power':
                this.renderPower(panel, layer);
                break;
            case 'rigging':
                // The wall as it stands on stage; the bars draw on top later.
                this.renderPixelMap(panel, layer);
                break;
        }

        this.ctx.restore();
    }
    
    // v0.8.7.8: build a CanvasGradient spanning the layer's bounding box in
    // the current ctx coordinate space. Because canvas gradients live in user
    // space, the SAME gradient used as the fill for each panel rect renders as
    // one continuous gradient across the whole screen (and naturally skips
    // blank/half/hidden panels, which never fill).
    // v0.8.7.8: base cabinet fill. Default is the legacy 2-color checkerboard
    // (color1/color2 via panel.is_color1). When panelColorMode selects a
    // palette distribution and panelColors has entries, each cabinet samples a
    // color from the palette by its grid position.
    _panelBaseFill(panel, layer) {
        if (this.printerMode) {
            return PRINTER_GREYS[((Number(panel.row) || 0) + (Number(panel.col) || 0)) % 2];
        }
        const mode = layer.panelColorMode || 'checker';
        const pal = Array.isArray(layer.panelColors) ? layer.panelColors : [];
        if (mode !== 'checker' && pal.length >= 1) {
            const cols = Math.max(1, Number(layer.columns) || 1);
            const r = Number(panel.row) || 0;
            const c = Number(panel.col) || 0;
            let idx;
            switch (mode) {
                case 'diagonal': idx = (r + c) % pal.length; break;        // ORACLE wave
                case 'cycle': idx = (r * cols + c) % pal.length; break;
                case 'row': idx = r % pal.length; break;
                case 'column': idx = c % pal.length; break;
                default: idx = 0;
            }
            return pal[((idx % pal.length) + pal.length) % pal.length] || '#000000';
        }
        // v0.11.0: a layer with no color1/color2 used to throw here, and because
        // this runs per panel it took the WHOLE render down - one malformed
        // layer blanked the canvas rather than just itself. create_layer always
        // sets both, but a hand-built or hand-edited layer need not, and that
        // was reliably breaking 31 browser tests. Fall back to the other color,
        // then to a neutral gray, rather than letting a missing field crash.
        const rgb = (c) => (c && Number.isFinite(Number(c.r)) && Number.isFinite(Number(c.g))
            && Number.isFinite(Number(c.b))) ? c : null;
        const color = rgb(panel.is_color1 ? layer.color1 : layer.color2)
            || rgb(panel.is_color1 ? layer.color2 : layer.color1)
            || { r: 128, g: 128, b: 128 };
        return `rgb(${color.r}, ${color.g}, ${color.b})`;
    }

    _buildGradientForRect(layer, x, y, w, h, invert) {
        const ctx = this.ctx;
        let stops = Array.isArray(layer.gradientStops) ? layer.gradientStops.slice() : [];
        if (stops.length < 2) {
            stops = [{ pos: 0, color: '#000000' }, { pos: 1, color: '#ffffff' }];
        }
        // invert = mirror the gradient (pos → 1-pos); used to flip alternating
        // cabinets in per-panel mode so adjacent panels mirror each other.
        if (invert) stops = stops.map(s => ({ pos: 1 - (Number(s.pos) || 0), color: s.color }));
        stops.sort((a, b) => (Number(a.pos) || 0) - (Number(b.pos) || 0));
        let grad;
        if ((layer.gradientType || 'linear') === 'radial') {
            // Center is a fraction of the rect (0.5 = middle); radius is a
            // multiplier of the rect's base radius (max(w,h)/2).
            const fx = (layer.gradientRadialCenterX != null) ? layer.gradientRadialCenterX : 0.5;
            const fy = (layer.gradientRadialCenterY != null) ? layer.gradientRadialCenterY : 0.5;
            const rs = (layer.gradientRadialRadius != null) ? layer.gradientRadialRadius : 1;
            const cx = x + w * fx;
            const cy = y + h * fy;
            const r = Math.max(1, (Math.max(w, h) / 2) * rs);
            grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        } else {
            // angle: 0 = left→right, 90 = top→bottom (canvas +y is down).
            const angle = ((Number(layer.gradientAngle) || 0) * Math.PI) / 180;
            const dx = Math.cos(angle);
            const dy = Math.sin(angle);
            const cx = x + w / 2;
            const cy = y + h / 2;
            // Project the box half-extent onto the gradient direction so the
            // 0 and 1 stops land on the bounding edges along that angle.
            const half = (Math.abs(dx) * w + Math.abs(dy) * h) / 2 || 1;
            grad = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
        }
        stops.forEach(s => {
            const p = Math.min(1, Math.max(0, Number(s.pos) || 0));
            try { grad.addColorStop(p, s.color || '#000000'); } catch (_) {}
        });
        return grad;
    }

    // Memoized per-layer-per-render gradient spanning the whole screen. Safe to
    // call once per panel. (Per-panel spread builds its own gradient per rect.)
    _screenGradientFor(layer) {
        if (layer._gradPass !== this._renderPass) {
            const b = this.getLayerBounds(layer);
            layer._gradObj = this._buildGradientForRect(layer, b.x, b.y, b.width, b.height);
            layer._gradPass = this._renderPass;
        }
        return layer._gradObj;
    }

    // Map a friendly gradient blend name to a canvas globalCompositeOperation.
    _gradientCompositeOp(name) {
        if (!name || name === 'normal') return 'source-over';
        // The remaining names match canvas composite operations 1:1.
        return name;
    }

    // Composite the gradient over a single panel rect (called after the
    // checkerboard fill, before borders). No-op unless the layer opts in.
    // gradientScope 'screen' = one continuous gradient across the whole screen;
    // 'panel' = the gradient is mapped to each cabinet individually.
    _applyGradientOverlay(panel, layer) {
        if (!layer || !layer.gradientEnabled) return;
        let grad;
        if (layer.gradientScope === 'panel') {
            // Mirror the gradient on alternating COLUMNS (a whole column shares
            // one orientation; every other column flips), the SUPERTASK wave.
            const invert = !!layer.gradientPanelAlternate
                && ((Number(panel.col) || 0) % 2 === 1);
            grad = this._buildGradientForRect(layer, panel.x, panel.y, panel.width, panel.height, invert);
        } else {
            grad = this._screenGradientFor(layer);
        }
        if (!grad) return;
        this.ctx.save();
        this.ctx.globalAlpha = (layer.gradientOpacity != null) ? layer.gradientOpacity : 0.6;
        this.ctx.globalCompositeOperation = this._gradientCompositeOp(layer.gradientBlend);
        this.ctx.fillStyle = grad;
        this.ctx.fillRect(panel.x, panel.y, panel.width, panel.height);
        this.ctx.restore();
    }

    renderPixelMap(panel, layer) {
        // If panel is hidden, render as ghost outline only - scales with zoom like text
        if (panel.hidden) {
            if (!this._stageOn('Borders')) return;
            this._svgGroup('Borders', layer);
            this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)'; // Semi-transparent white
            this.ctx.lineWidth = 1; // Thinner line for ghost, scales with zoom
            this.ctx.setLineDash([5, 5]); // Dashed line, scales with zoom
            this.ctx.strokeRect(panel.x, panel.y, panel.width, panel.height);
            this.ctx.setLineDash([]); // Reset dash
            return; // Don't fill, just outline
        }
        
        // Base cabinet fill: 2-color checkerboard or multi-color palette.
        // transparentFill = render cabinets see-through (no fill / no gradient);
        // borders and labels still draw on top.
        if (!layer.transparentFill && this._stageOn('Panels')) {
            this.ctx.fillStyle = this._panelBaseFill(panel, layer);
            this.ctx.fillRect(panel.x, panel.y, panel.width, panel.height);
            if (this._rlFrame) this._rlPanel(panel, layer);
            // v0.8.7.8: gradient overlay on top of the checkerboard, below borders.
            this._applyGradientOverlay(panel, layer);
        }

        // Panel borders, per-layer width in LED pixels, drawn INSIDE the
        // panel. Where two panels meet, you get 2× the width total.
        if (layer.show_panel_borders && this._stageOn('Borders')) {
            this._svgGroup('Borders', layer);
            const bw = Math.max(1, Number(layer.panel_border_width) || 2);
            this.ctx.strokeStyle = this.getLayerBorderColor(layer, 'pixel-map');
            this.ctx.lineWidth = bw;
            const inset = bw / 2;
            this.ctx.strokeRect(panel.x + inset, panel.y + inset, panel.width - bw, panel.height - bw);
        }
    }

    renderPixelGrid(layer) {
        // The LED pixel boundaries over the whole screen (1 world unit = 1 LED
        // pixel). Called inside the screen's own frame (render()'s
        // _inLayerFrame): its canvas's workspace and mirror, its Show Look
        // offset and its rotation are already on the context, so the grid
        // is drawn in the screen's own processor coordinates, like its
        // cabinets.

        // Only when pixels are large enough to see (3+ screen px per LED pixel)
        if (this.zoom < 3) return;

        const bounds = this.getLayerBounds(layer);
        let left = bounds.x;
        let top = bounds.y;
        let right = bounds.x + bounds.width;
        let bottom = bounds.y + bounds.height;

        // The raster, in this frame: renderPanel's clip. A rotated screen
        // has its raster clip on the context already (in unrotated space),
        // and a drawing the raster does not bound skips it.
        if (!this._layerRotating && !this.ignoreRasterBounds) {
            const dx = this._renderDx || 0;
            const dy = this._renderDy || 0;
            left = Math.max(left, -dx);
            top = Math.max(top, -dy);
            right = Math.min(right, this.rasterWidth - dx);
            bottom = Math.min(bottom, this.rasterHeight - dy);
        }
        if (right <= left || bottom <= top) return;

        // What part of this frame is on screen: the canvas's corners carried
        // back through the context's transform (zoom, pan, workspace,
        // mirror, Show Look offset, rotation).
        const inv = this.ctx.getTransform().invertSelf();
        const W = this.canvas.width;
        const H = this.canvas.height;
        let vl = Infinity, vt = Infinity, vr = -Infinity, vb = -Infinity;
        [[0, 0], [W, 0], [0, H], [W, H]].forEach(([px, py]) => {
            const x = inv.a * px + inv.c * py + inv.e;
            const y = inv.b * px + inv.d * py + inv.f;
            if (x < vl) vl = x;
            if (x > vr) vr = x;
            if (y < vt) vt = y;
            if (y > vb) vb = y;
        });
        const x0 = Math.max(left, vl);
        const x1 = Math.min(right, vr);
        const y0 = Math.max(top, vt);
        const y1 = Math.min(bottom, vb);
        if (x1 < x0 || y1 < y0) return;

        this.ctx.save();
        this.ctx.beginPath();
        this.ctx.rect(left, top, right - left, bottom - top);
        this.ctx.clip();

        // Each line is drawn on whole canvas pixels (the owner, 2026-11-16:
        // the grid must be clearly visible on every cell color). The edge's
        // place on the canvas is worked out through the context's transform
        // and rounded, and the line filled there with no transform, so it is
        // never smeared half and half over two pixels at any zoom, mirror or
        // turn. The canvas's backing store is one pixel per CSS pixel
        // (devicePixelRatio is applied to the zoom readout, not the store),
        // so a canvas pixel is a whole number of the display's pixels and
        // stays crisp. Every edge is a pair: a dark pixel just after it
        // and a light one just before it, so one of the two stands out on
        // any color under it (a dark or light cabinet, white, mid gray,
        // black, or the writing).
        const m = this.ctx.getTransform();
        const dev = (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
        const dark = new Path2D();
        const light = new Path2D();
        const edge = (ax, ay, bx, by) => {
            const [px0, py0] = dev(ax, ay);
            const [px1, py1] = dev(bx, by);
            if (Math.abs(px1 - px0) < Math.abs(py1 - py0)) {
                // upright on the canvas: columns e (dark) and e - 1 (light)
                const e = Math.round(px0);
                const s = Math.round(Math.min(py0, py1));
                const len = Math.round(Math.max(py0, py1)) - s;
                dark.rect(e, s, 1, len);
                light.rect(e - 1, s, 1, len);
            } else {
                const e = Math.round(py0);
                const s = Math.round(Math.min(px0, px1));
                const len = Math.round(Math.max(px0, px1)) - s;
                dark.rect(s, e, len, 1);
                light.rect(s, e - 1, len, 1);
            }
        };

        // Lines on the screen's own pixel edges (bounds.x + n, bounds.y + n)
        const c0 = Math.max(0, Math.floor(x0 - bounds.x));
        const c1 = Math.ceil(x1 - bounds.x);
        for (let col = c0; col <= c1; col++) {
            const x = bounds.x + col;
            if (x < left || x > right) continue;
            edge(x, y0, x, y1);
        }
        const r0 = Math.max(0, Math.floor(y0 - bounds.y));
        const r1 = Math.ceil(y1 - bounds.y);
        for (let row = r0; row <= r1; row++) {
            const y = bounds.y + row;
            if (y < top || y > bottom) continue;
            edge(x0, y, x1, y);
        }
        // The clip above stays where it was set; only the drawing is in
        // canvas pixels.
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        this.ctx.fill(dark);
        this.ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
        this.ctx.fill(light);
        this.ctx.restore();
    }
    
    renderCabinetID(panel, layer) {
        // If panel is hidden, render as ghost outline only - scales with zoom
        if (panel.hidden) {
            if (!this._stageOn('Borders')) return;
            this._svgGroup('Borders', layer);
            this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
            this.ctx.lineWidth = 1;
            this.ctx.setLineDash([5, 5]);
            this.ctx.strokeRect(panel.x, panel.y, panel.width, panel.height);
            this.ctx.setLineDash([]);
            return;
        }
        
        // Base cabinet fill: 2-color checkerboard or multi-color palette.
        // transparentFill = render cabinets see-through (no fill / no gradient).
        if (!layer.transparentFill && this._stageOn('Panels')) {
            this.ctx.fillStyle = this._panelBaseFill(panel, layer);
            this.ctx.fillRect(panel.x, panel.y, panel.width, panel.height);
            if (this._rlFrame) this._rlPanel(panel, layer);
            // v0.8.7.8: gradient overlay on top of the checkerboard, below borders.
            this._applyGradientOverlay(panel, layer);
        }

        // Panel borders, per-layer width, drawn INSIDE the panel.
        if (layer.show_panel_borders && this._stageOn('Borders')) {
            this._svgGroup('Borders', layer);
            const bw = Math.max(1, Number(layer.panel_border_width) || 2);
            this.ctx.strokeStyle = this.getLayerBorderColor(layer, 'cabinet-id');
            this.ctx.lineWidth = bw;
            const inset = bw / 2;
            this.ctx.strokeRect(panel.x + inset, panel.y + inset, panel.width - bw, panel.height - bw);
        }

        // Cabinet ID numbers rendered separately in screen space - see renderCabinetIDNumbers()
    }
}

// The PSD Elements export (app-export-io.js) renders these one at a time.
CanvasRenderer.RENDER_STAGES = RENDER_STAGES;

window.CanvasRenderer = CanvasRenderer;
