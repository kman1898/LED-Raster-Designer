// canvas.js mixin: Pointer, wheel and keyboard gestures on the canvas, and the hit-testing they lean on.
// Classic script. Loads after canvas.js (which declares class CanvasRenderer)
// and before main.js; every method here lands on CanvasRenderer.prototype by
// name, so a name defined in two canvas-*.js files is a silent overwrite -
// tests/test_js_modules.py fails on that.

// The stored offset of a name somebody dropped on the very middle of its
// wall (_nameDropped): too small to see, and not the automatic place's none.
const NAME_HELD = 0.01;

Object.assign(CanvasRenderer.prototype, {
    handleMouseDown(e) {
        // Last known cursor position, for the focus-loss finalizer
        // (_releaseTransientInput) which has no event to read it from.
        this._lastClientX = e.clientX;
        this._lastClientY = e.clientY;
        const rect = this.canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;
        const worldY = (mouseY - this.panY) / this.zoom;
        const worldX = this._unmirrorWorldX((mouseX - this.panX) / this.zoom, worldY);
        // Per-press state: where the press came down (the click/drag
        // threshold is measured in screen pixels from here), whether the
        // marquee has gone live, which screen this press picked, and a
        // locked-screen refusal waiting for the press to become a drag.
        this._pressClientX = e.clientX;
        this._pressClientY = e.clientY;
        this._marqueeLive = false;
        this._pressPickedLayerId = null;
        this._lockedDragPending = null;
        this._lockedDragSaid = null;
        this._labelDrag = null;
        this.isDraggingLabelBlock = false;

        // The stand-in under a launch's start page is never drawn (owner,
        // 2026-12-01; app-start-page.js _standInOutOfView), so a press on
        // the canvas finds nothing to pick or move: only a pan goes on.
        if (window.app && typeof window.app._standInOutOfView === 'function'
                && window.app._standInOutOfView()
                && !(e.button === 1 || (e.button === 0 && this.spacePressed))) return;

        // Header/Footer view: a plain left press on a bar picks it up (a
        // drag moves it past its neighbors, a click picks it for Delete);
        // on the edge between two bars it widens one and shortens the
        // other. In Custom, a press in a wall's bar strip (outside the wall)
        // lays bars of the picked size there and the drag that follows lays
        // a row of them; a press on the wall itself selects the screen and
        // drags as it does with Auto.
        // Every one works on the whole row, across a group's seams
        // (app-rigging.js riggingBeginDrag), and the release saves it.
        if (this.viewMode === 'rigging' && e.button === 0 && !this.spacePressed
                && !e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
            const app = window.app;
            // Add angle is waiting for its seam: this press picks it, or
            // calls it off away from the walls. A press on the angle at a
            // seam changes it (app-bends.js openRiggingBend).
            const seam = app && app._bendArm ? this.riggingSeamAt(mouseX, mouseY) : this.riggingTagAt(mouseX, mouseY);
            if (seam || (app && app._bendArm)) {
                const on = seam && app.project.layers.find(l => l.id === seam.layerId);
                if (app._riggingGhost) app._riggingGhost = null;
                if (on) app.openRiggingBend(on, seam.j, e.clientX, e.clientY);
                else app.riggingBendArm(false);
                return;
            }
            // An edge between two bars is checked first.
            const edge = this.riggingEdgeAt(mouseX, mouseY);
            const bar = edge ? null : this.riggingBarAt(mouseX, mouseY);
            const hit = edge || bar;
            const layer = hit && app && app.project
                ? app.project.layers.find(l => l.id === hit.layerId) : null;
            // A corner piece is fixed to its corner: a press picks it
            // (Delete takes it off) and never moves it.
            if (layer && bar && bar.corner != null) {
                if (app._riggingGhost) app._riggingGhost = null;
                app.pickRiggingBar(bar);
                this.render();
                return;
            }
            if (layer) {
                const d = app.riggingBeginDrag(layer, hit.row);
                if (!d) { this.render(); return; }
                Object.assign(d, edge
                    ? { kind: 'edge', boundary: edge.runBoundary }
                    : { kind: 'move', index: bar.runIndex, hit: bar },
                    { startX: mouseX, startY: mouseY, unitPx: hit.unitPx, dir: hit.dir, f: hit.f, unit: hit.unit });
                this._riggingDrag = d;
                if (app._riggingGhost) app._riggingGhost = null;
                this.canvas.style.cursor = edge ? 'ew-resize' : 'grabbing';
                this.render();
                return;
            }
            const zone = app && app._riggingToolNow() === 'custom' ? this.riggingZoneAt(mouseX, mouseY) : null;
            const zoneLayer = zone ? app.project.layers.find(l => l.id === zone.layerId) : null;
            if (zoneLayer) {
                app._riggingGhost = null;
                app._riggingPicked = null;
                const d = app.riggingBeginPlace(zoneLayer, zone.kind, zone.panel);
                if (d) {
                    d.zone = zone;
                    this._riggingDrag = d;
                }
                this.render();
                return;
            }
            // A press anywhere else lets go of a picked bar.
            if (app && app._riggingPicked) {
                app._riggingPicked = null;
                this.render();
            }
        }

        // A plain left press anywhere drops the sweep selection - the same
        // click-away every selection obeys. A RIGHT press keeps it: the
        // selection exists exactly so the right-click can deal it.
        if (e.button === 0 && !e.altKey && window.app
                && window.app._sweepSelection) {
            // A Shift press in Power adds to the circuits the sweep picked
            // (app-merge-circuits.js), so they move into the Shift picks.
            if (e.shiftKey && this.viewMode === 'power'
                    && typeof window.app.adoptSweepAsPicks === 'function') {
                window.app.adoptSweepAsPicks();
            }
            window.app._sweepSelection = null;
            this.render();
        }
        // The data ports picked with Shift go the same way on a plain
        // press; Shift adds to them, and a right press is what deals them.
        this._portPickPending = null;
        if (e.button === 0 && !e.altKey && !e.shiftKey && window.app
                && window.app._portPicks) {
            window.app._portPicks = null;
            this.render();
        }

        // IDM Locator: a press on a module marks or clears it and starts a
        // paint stroke (app-idm-locator.js _idmPointerDown); the first
        // module decides paint or clear, the way Alt-drag blanking does.
        // The view moves nothing: Shift and Alt presses do nothing here.
        // Space / middle-button pan, Cmd/Ctrl toggle-select and a press
        // off every screen (selection marquee) fall through as anywhere.
        // A press while Space is down is a pan, so that Space is no tap
        // and marks nothing when it is let go (_idmSpacePan).
        if (this.viewMode === 'idm' && (this.spacePressed || e.button === 1) && window.app
                && typeof window.app._idmSpacePan === 'function') {
            window.app._idmSpacePan();
        }
        if (this.viewMode === 'idm' && e.button === 0 && !this.spacePressed) {
            if (e.shiftKey || e.altKey) return;
            if (!e.metaKey && !e.ctrlKey && window.app
                    && typeof window.app._idmPointerDown === 'function'
                    && window.app._idmPointerDown(worldX, worldY)) {
                this.isIdmPainting = true;
                return;
            }
        }

        // v0.8.7.7: plain-click directly on a screen-name label starts a
        // screen-name drag (no modifier needed). This is the universal
        // "grab the label" gesture across every tab, Pixel Map, Cabinet
        // ID, Data Flow, Power. The label rect is cached on the layer by
        // renderLayerLabels at draw time so this hit-test stays in sync
        // with what's drawn. Only checks the active currentLayer's label
        //, clicking some other layer's label still needs Shift / etc.
        if (e.button === 0 && !this.spacePressed && !e.altKey && !e.shiftKey
                && !e.metaKey && !e.ctrlKey
                && window.app && window.app.currentLayer
                && (window.app.currentLayer.type || 'screen') === 'screen'
                // v0.8.7.7.1: don't fire on a hidden layer even if the
                // hit-rect cache is stale from before the visibility
                // toggle. toggleLayerVisibility now clears the cache too,
                // but this guard makes the rule explicit.
                && window.app.currentLayer.visible !== false) {
            const _r = window.app.currentLayer._screenNameHitRect;
            if (_r && _r.viewMode === this.viewMode
                    && worldX >= _r.x1 && worldX <= _r.x2
                    && worldY >= _r.y1 && worldY <= _r.y2) {
                // The name's place is part of a locked screen too: the press
                // is held, and if it turns into a drag the error says why
                // the label stays put (a click on it changes nothing).
                if (window.app._layerLocked(window.app.currentLayer)) {
                    this._armLockedDrag([window.app.currentLayer], e);
                    return;
                }
                this.isDraggingScreenName = true;
                this.dragScreenNameStartX = worldX;
                this.dragScreenNameStartY = worldY;
                let currentOffsetX = 0;
                let currentOffsetY = 0;
                const layer = window.app.currentLayer;
                if (this.viewMode === 'pixel-map') {
                    currentOffsetX = layer.screenNameOffsetXPixelMap || 0;
                    currentOffsetY = layer.screenNameOffsetYPixelMap || 0;
                } else if (this.viewMode === 'cabinet-id') {
                    currentOffsetX = layer.screenNameOffsetXCabinet || 0;
                    currentOffsetY = layer.screenNameOffsetYCabinet || 0;
                } else if (this.viewMode === 'data-flow') {
                    currentOffsetX = layer.screenNameOffsetXDataFlow || 0;
                    currentOffsetY = layer.screenNameOffsetYDataFlow || 0;
                } else if (this.viewMode === 'power') {
                    currentOffsetX = layer.screenNameOffsetXPower || 0;
                    currentOffsetY = layer.screenNameOffsetYPower || 0;
                } else if (this.viewMode === 'rigging') {
                    currentOffsetX = layer.screenNameOffsetXRigging || 0;
                    currentOffsetY = layer.screenNameOffsetYRigging || 0;
                } else if (this.viewMode === 'show-look') {
                    currentOffsetX = layer.screenNameOffsetXShowLook || 0;
                    currentOffsetY = layer.screenNameOffsetYShowLook || 0;
                }
                this._nameDragFrom(layer._screenNameHitRect, currentOffsetX, currentOffsetY);
                this.canvas.style.cursor = 'move';
                return;
            }
        }

        // The 'both' name display adds a second grabbable label: the group's
        // headline. Checked AFTER the member-name rect above so the more
        // specific label wins where the two overlap. The rect is cached on
        // the group's cfg member (resolved through the plan, so any selected
        // member can grab it); the offsets ride the group object itself.
        if (e.button === 0 && !this.spacePressed && !e.altKey && !e.shiftKey
                && !e.metaKey && !e.ctrlKey
                && window.app && window.app.currentLayer
                && (window.app.currentLayer.type || 'screen') === 'screen'
                && window.app.currentLayer.visible !== false
                && this._groupNameMode() === 'both') {
            const _plan = this._groupLabelPlan(window.app.currentLayer);
            const _gr = _plan && _plan.cfg._groupNameHitRect;
            if (_gr && _gr.viewMode === this.viewMode
                    && worldX >= _gr.x1 && worldX <= _gr.x2
                    && worldY >= _gr.y1 && worldY <= _gr.y2) {
                // The headline's place is stored on the GROUP record, a
                // project-level setting, not on any member: a locked member
                // does not hold it, so the drag goes ahead.
                this.isDraggingGroupName = true;
                this._dragGroupNameGroup = _plan.group;
                this.dragScreenNameStartX = worldX;
                this.dragScreenNameStartY = worldY;
                const _f = this._screenNameOffsetFields();
                this._nameDragFrom(_gr, _plan.group[_f.x] || 0, _plan.group[_f.y] || 0);
                this.canvas.style.cursor = 'move';
                return;
            }
        }

        // A plain press on one of the current screen's label blocks (the
        // lines under the name, Pixel Map's info bar) is held, not taken:
        // the rest of this handler still arms whatever a press there arms,
        // so a click with no movement does what it always did. Past the
        // click threshold it turns into the block's drag (_labelDragBegin)
        // and whatever else it armed lets go. A locked screen's block is
        // held too, and its drag says why it stays put.
        if (e.button === 0 && !this.spacePressed && !e.altKey && !e.shiftKey
                && !e.metaKey && !e.ctrlKey && window.app && window.app.currentLayer) {
            const hit = this._labelBlockAt(worldX, worldY);
            if (hit) {
                const app = window.app;
                const locked = [app.currentLayer, hit.owner]
                    .filter((l, i, all) => all.indexOf(l) === i && app._layerLocked(l));
                this._labelDrag = {
                    block: hit.block, owner: hit.owner, fields: hit.fields,
                    startX: worldX, startY: worldY,
                    // where the block is drawn now, in stored (visual) space
                    start: { x: Number(hit.rect.at && hit.rect.at.x) || 0, y: Number(hit.rect.at && hit.rect.at.y) || 0 },
                    // what the fields held before, to put back on a no-op
                    pre: { x: hit.owner[hit.fields.x], y: hit.owner[hit.fields.y] },
                    locked,
                };
            }
        }

        // Slice 5: dragging a canvas's dashed outline edge repositions
        // the canvas in the workspace. Must be checked BEFORE the Slice 4
        // panel/canvas-activate block so edge-drag wins over body-click
        // activation. Skipped for pan (space), shift, and alt, those are
        // existing drag/paint behaviors. Inside the canvas body still
        // falls through to Slice 4.
        // v0.8.3: canvas-edge drag is only meaningful on the layout-driving
        // tabs (Pixel Map = processor layout, Show Look = stage layout).
        // On Cabinet ID / Data / Power the canvas position is derived from
        // those two and grabbing the dashed outline there was confusing.
        const canvasDragAllowed = (this.viewMode === 'pixel-map' || this.viewMode === 'show-look');
        // A press on a label block is the block's, not the outline's.
        if (canvasDragAllowed && e.button === 0 && !this.spacePressed && !e.shiftKey && !e.altKey
                && !this._labelDrag) {
            const edgeCanvas = this._canvasEdgeAtPoint(worldX, worldY);
            if (edgeCanvas) {
                this.isDraggingCanvas = true;
                this.draggingCanvasId = edgeCanvas.id;
                this.canvasDragStartX = worldX;
                this.canvasDragStartY = worldY;
                // v0.8.5.3: drag uses the active view's workspace position
                // (Show Look has its own show_workspace_x/y).
                {
                    const _ws = this._canvasWorkspace(edgeCanvas);
                    this.canvasDragStartWX = _ws.wx;
                    this.canvasDragStartWY = _ws.wy;
                }
                // saveState moved to canvas-drag END (in updateCanvas .then())
                // so the snapshot is the POST-drag workspace position. Pre-drag
                // saveState was off-by-one and made undo skip past the drag.
                // Activate the dragged canvas so the sidebar reflects it.
                if (window.app && window.app.project
                    && window.app.project.active_canvas_id !== edgeCanvas.id
                    && typeof window.app.setActiveCanvas === 'function') {
                    window.app.setActiveCanvas(edgeCanvas.id);
                }
                this.canvas.style.cursor = 'grabbing';
                if (typeof sendClientLog === 'function') {
                    sendClientLog('canvas_drag_start', { canvasId: edgeCanvas.id });
                }
                return;
            }
        }

        // Slice 4 (+ multi-canvas hit-test fix): every left click in the
        // workspace either:
        //   (a) hits a panel in some canvas's layer → activate that canvas
        //       and make that layer the currentLayer so the existing
        //       panel-select / layer-action paths can run against it
        //       without the user having to click the layer in the sidebar
        //       first;
        //   (b) hits empty area inside a canvas's rect → activate that
        //       canvas;
        //   (c) hits empty area outside any canvas → no canvas change.
        // Skipped for pan (space) and shift/alt modifiers (existing drag
        // behaviors). Additive, the rest of mouse-down still runs.
        // Also skipped for Cmd/Ctrl: that is the selection-TOGGLE gesture,
        // resolved on mouse-up. Running the plain-click activate/promote here
        // would replace the multi-selection with the clicked layer before the
        // toggle ever read it (selectLayer resets selectedLayerIds), and
        // setActiveCanvas without preserveSelection would cull anything
        // selected on another canvas. The toggle path activates the right
        // canvas itself, with preserveSelection.
        if (e.button === 0 && !this.spacePressed && !e.shiftKey && !e.altKey
                && !e.metaKey && !e.ctrlKey) {
            const hitPanel = this.getPanelAt(worldX, worldY);
            if (hitPanel) {
                // Panel hit: switch to its layer's canvas if needed, and
                // promote its layer to currentLayer if needed. Both gates
                // are no-ops when already in scope, so single-canvas /
                // current-layer flows are unchanged.
                const layer = window.app && window.app.project
                    && window.app.project.layers.find(l => l.id === hitPanel.layerId);
                if (layer) {
                    // A cabinet gesture on a screen the current gesture can
                    // already reach - a group peer while a custom path is
                    // drawn, another selected screen on Pixel Map - leaves
                    // the canvas and the screen selection alone. Activating
                    // the peer's processor canvas here culled the selection
                    // to that canvas (setActiveCanvas without
                    // preserveSelection): a group member on another
                    // processor canvas lost the owner mid-draw, and a
                    // selected screen on another canvas dropped the rest of
                    // the selection before its cabinets could be picked.
                    const reachGesture = this._isCustomPathGesture(layer)
                        || this._isPixelMapCabinetGesture(layer);
                    // A press on a screen that is already selected keeps the
                    // selection through the canvas switch: whatever the
                    // gesture turns out to be narrows it itself (selectLayer
                    // below, or mouse-up's click), and on Pixel Map a click
                    // on the current screen's cabinet is a cabinet click
                    // that keeps every selected screen. Since a cabinet
                    // picked on another selected screen activates that
                    // screen's canvas (mouse-up), the current screen can sit
                    // on a canvas that is not active, and pressing its
                    // cabinet must not cull the others.
                    if (!reachGesture && layer.canvas_id
                        && window.app.project.active_canvas_id !== layer.canvas_id
                        && typeof window.app.setActiveCanvas === 'function') {
                        const pressedSelected = !!(window.app.selectedLayerIds
                            && window.app.selectedLayerIds.has(layer.id));
                        window.app.setActiveCanvas(layer.canvas_id,
                            pressedSelected ? { preserveSelection: true } : {});
                    }
                    if ((!window.app.currentLayer || window.app.currentLayer.id !== layer.id)
                        && !reachGesture
                        && typeof window.app.selectLayer === 'function') {
                        // selectLayer takes the layer OBJECT, not the id
                        // (the !layer.id guard rejects raw integers).
                        this._selectLayerFromCanvas(layer);
                        this._pressPickedLayerId = layer.id;
                    }
                    // A cabinet of a group whose member was picked alone in
                    // the Screens list: the whole group again (2026-11-12).
                    // Skipped above when the press is on that member itself
                    // or is a gesture that keeps the selection.
                    this._endListPickOnCabinet(layer);
                }
            } else {
                const hitCanvas = this._canvasAtPoint(worldX, worldY);
                if (hitCanvas && hitCanvas.id
                    && window.app
                    && window.app.project
                    && hitCanvas.id !== window.app.project.active_canvas_id
                    && typeof window.app.setActiveCanvas === 'function') {
                    window.app.setActiveCanvas(hitCanvas.id);
                }
            }
        }

        if (e.button === 0 && this.spacePressed) {
            this.isDragging = true;
            this.dragStartX = mouseX;
            this.dragStartY = mouseY;
            this.canvas.style.cursor = 'grabbing';
            return;
        }
        
        // Data view: Shift+press on a run PICKS ports for "Redraw ports ...
        // as one" (the owner, 2026-11-02). Released inside the click
        // threshold it toggles that run; dragged past it, it is a box, and
        // every port of that run's screen the box touches is picked
        // (app-merge-runs.js). A Shift+press off every run - empty canvas,
        // or the screen-name label itself - is still the label drag below.
        // Power view the same, for "Redraw circuits ... as one" (the owner,
        // 2026-11-12: "Redraw should work just like data").
        if (e.button === 0 && e.shiftKey && !e.altKey && !this.spacePressed
                && (this.viewMode === 'data-flow' || this.viewMode === 'power') && window.app
                && typeof window.app.runAtPoint === 'function'
                && !this._pressOnScreenName(worldX, worldY)) {
            const run = window.app.runAtPoint(worldX, worldY);
            const kind = this.viewMode === 'power' ? 'power' : 'data';
            if (run && run.kind === kind) {
                this._portPickPending = {
                    worldX, worldY, rect: null, preview: null,
                    run: { layerId: run.layer.id, num: run.num, kind },
                };
                return;
            }
        }

        if (e.button === 0 && e.shiftKey) {
            // Let shift+drag behavior handle screen name move on cabinet-id /
            // data-flow / power. On pixel-map and show-look, fall through so
            // shift+drag moves the entire layer (writing to offset_x/y or
            // showOffsetX/Y respectively).
            // v0.8.3: text and image layers don't have per-tab screen-name
            // labels, so shift+drag on them always moves the whole layer
            // regardless of view mode.
            if (window.app && window.app.currentLayer) {
                const layerType = window.app.pickedLayer().type || 'screen';
                const isScreenLayer = layerType === 'screen';
                if (isScreenLayer && this.viewMode !== 'pixel-map' && this.viewMode !== 'show-look') {
                    if (window.app._layerLocked(window.app.currentLayer)) {
                        this._armLockedDrag([window.app.currentLayer], e);
                        return;
                    }
                    this.isDraggingScreenName = true;
                    this.dragScreenNameStartX = worldX;
                    this.dragScreenNameStartY = worldY;

                    let currentOffsetX = 0;
                    let currentOffsetY = 0;

                    if (this.viewMode === 'pixel-map') {
                        currentOffsetX = window.app.currentLayer.screenNameOffsetXPixelMap || 0;
                        currentOffsetY = window.app.currentLayer.screenNameOffsetYPixelMap || 0;
                    } else if (this.viewMode === 'cabinet-id') {
                        currentOffsetX = window.app.currentLayer.screenNameOffsetXCabinet || 0;
                        currentOffsetY = window.app.currentLayer.screenNameOffsetYCabinet || 0;
                    } else if (this.viewMode === 'data-flow') {
                        currentOffsetX = window.app.currentLayer.screenNameOffsetXDataFlow || 0;
                        currentOffsetY = window.app.currentLayer.screenNameOffsetYDataFlow || 0;
                    } else if (this.viewMode === 'power') {
                        currentOffsetX = window.app.currentLayer.screenNameOffsetXPower || 0;
                        currentOffsetY = window.app.currentLayer.screenNameOffsetYPower || 0;
                    } else if (this.viewMode === 'rigging') {
                        currentOffsetX = window.app.currentLayer.screenNameOffsetXRigging || 0;
                        currentOffsetY = window.app.currentLayer.screenNameOffsetYRigging || 0;
                    }

                    this._nameDragFrom(window.app.currentLayer._screenNameHitRect, currentOffsetX, currentOffsetY);
                    return;
                }
            }
        }

        // Custom data / power: arm the PATH marquee only when the press lands
        // on a cabinet this gesture can actually draw on.
        //
        // These two branches used to arm anywhere on the canvas and then
        // `return`, with no position test at all - so for every plain press
        // while custom mode was on, the layer marquee further down was
        // unreachable. You could not rubber-band several screens without
        // leaving custom mode first. Pixel Map has always done this properly
        // (hit-test, otherwise fall through); this brings custom mode in line.
        // `!e.altKey`: Alt+press is the override gesture (take the run under
        // the cursor over), never a path marquee - see the alt branch below.
        if (e.button === 0 && !e.altKey && window.app && window.app.currentLayer && this.viewMode === 'data-flow') {
            const layer = window.app.currentLayer;
            if (window.app.isCustomFlowEditing(layer) && this._customDrawStartsInScope(worldX, worldY)) {
                this.isSelectingPanels = true;
                this.selectionRect = { x1: worldX, y1: worldY, x2: worldX, y2: worldY };
                if (typeof sendClientLog === 'function') {
                    sendClientLog('panel_selection_start', { viewMode: this.viewMode, layerId: layer.id });
                }
                return;
            }
        }
        if (e.button === 0 && !e.altKey && window.app && window.app.currentLayer && this.viewMode === 'power') {
            const layer = window.app.currentLayer;
            if (window.app.isCustomPowerEditing(layer) && this._customDrawStartsInScope(worldX, worldY)) {
                this.isSelectingPanels = true;
                this.selectionRect = { x1: worldX, y1: worldY, x2: worldX, y2: worldY };
                if (typeof sendClientLog === 'function') {
                    sendClientLog('panel_selection_start', { viewMode: this.viewMode, layerId: layer.id });
                }
                return;
            }
        }

        // Pixel Map: drag-select panels for bulk Set-Blank / Set-Half-tile
        // actions. Falls through to layer selection when the drag starts in
        // empty space (so layer multi-select still works).
        //
        // 1.5: the drag may start on ANY screen in the Pixel Map scope - the
        // current one or another selected screen (the owner's ruling,
        // 2026-10-16) - and the marquee then reaches all of them. It used to
        // require the current screen, so the second screen of a selection
        // could never be dragged from.
        if (e.button === 0 && !this.spacePressed && !e.shiftKey && !e.altKey
                && this.viewMode === 'pixel-map'
                && window.app && window.app.currentLayer) {
            const startPanel = this.getPanelAt(worldX, worldY);
            const layers = (window.app.project && window.app.project.layers) || [];
            const startLayer = startPanel
                ? (layers.find(l => l.id === startPanel.layerId) || null) : null;
            // Allow drag-start on hidden ("blank") panels too, selecting them
            // is the only way to bulk-restore via the sidebar buttons.
            const inScope = !!startLayer
                && (startLayer.id === window.app.currentLayer.id
                    || (typeof window.app.isPixelMapScopeLayer === 'function'
                        && window.app.isPixelMapScopeLayer(startLayer)));
            // Don't capture the click for panel-select if there's a HIGHER-Z
            // layer (image / text / another screen later in project.layers)
            // sitting on top of the pressed screen at this point, the user is
            // clicking the visible top layer, not the panel buried beneath it.
            // Bug: with a text layer over a selected screen, clicks on text
            // were grabbed by the screen's panel-select instead of selecting
            // the text layer.
            const topLayer = this.getLayerAt(worldX, worldY);
            const topIsHigher = !!(topLayer && startLayer
                && layers.indexOf(topLayer) > layers.indexOf(startLayer));
            if (inScope && !topIsHigher) {
                this.isSelectingPixelMapPanels = true;
                this.selectionRect = { x1: worldX, y1: worldY, x2: worldX, y2: worldY };
                // Was a cabinet selection already open when this press came
                // down? Decides what a CLICK (no drag) on another selected
                // screen means at mouse-up - see the click branch there.
                this._pixelMapPressHadCabinets = window.app.getPixelMapSelectedPanels().length > 0;
                if (typeof sendClientLog === 'function') {
                    sendClientLog('panel_selection_start', { viewMode: this.viewMode, layerId: startLayer.id });
                }
                return;
            }
        }

        if (e.button === 0 && !this.spacePressed && !e.shiftKey && !e.altKey) {
            // Falling through to layer-select means the user clicked outside any
            // panel in pixel-map (or in another view). Drop any stale pixel-map
            // panel selection so it doesn't sit around, fresh layer-drag should
            // start without panel-state lingering.
            if (this.viewMode === 'pixel-map' && window.app && window.app.pixelMapSelection
                    && window.app.pixelMapSelection.size > 0) {
                window.app.clearPixelMapSelection();
            }
            // Same for custom data / power: reaching here means the press
            // landed outside every screen this path can draw on, so the panels
            // highlighted for the port or circuit are no longer the subject of
            // what the user is doing. Leaving them lit made the next click
            // inside the screen extend a selection the user thought they had
            // dropped when they clicked away.
            if (this.viewMode === 'data-flow' && window.app
                    && window.app.customSelection && window.app.customSelection.size > 0) {
                window.app.clearCustomSelection();
            }
            if (this.viewMode === 'power' && window.app
                    && window.app.powerCustomSelection && window.app.powerCustomSelection.size > 0) {
                window.app.clearPowerCustomSelection();
            }
            this.isSelectingLayers = true;
            this.layerSelectionRect = { x1: worldX, y1: worldY, x2: worldX, y2: worldY };
            if (typeof sendClientLog === 'function') {
                sendClientLog('layer_selection_start', { viewMode: this.viewMode });
            }
            return;
        }
        
        if (e.button === 1 || (e.button === 0 && this.spacePressed)) {
            this.isDragging = true;
            this.dragStartX = mouseX;
            this.dragStartY = mouseY;
            this.canvas.style.cursor = 'grabbing';
        } else if (e.button === 0 && e.shiftKey && !e.altKey) {
            if (window.app && window.app.currentLayer) {
                // On pixel-map / show-look: drag entire layer.
                //   - pixel-map writes to offset_x/y (the processor position)
                //   - show-look writes to showOffsetX/Y (the show position)
                // On data-flow / power / cabinet-id: drag screen name label only.
                // v0.8.3: text and image layers always do whole-layer move on
                // any tab (they don't have per-tab screen-name labels).
                const layerType = window.app.pickedLayer().type || 'screen';
                const isScreenLayer = layerType === 'screen';
                const wholeLayerMove = !isScreenLayer
                    || this.viewMode === 'pixel-map'
                    || this.viewMode === 'show-look';
                if (wholeLayerMove) {
                    const selected = window.app.getSelectedLayers ? window.app.getSelectedLayers() : [window.app.currentLayer];
                    const uniqueSelected = [];
                    const seenIds = new Set();
                    selected.forEach(layer => {
                        if (!layer || seenIds.has(layer.id)) return;
                        seenIds.add(layer.id);
                        uniqueSelected.push(layer);
                    });
                    // v0.11.0: a group moves as one screen, so any selected
                    // member pulls in its peers (and puts them in the app's
                    // selection, so mouseup persists every layer that moved).
                    // Relative offsets are preserved for free: the drag applies
                    // ONE delta to every entry in dragLayerOffsets below.
                    this._addGroupPeersToDrag(uniqueSelected);
                    const movable = uniqueSelected.filter(layer => !window.app._layerLocked(layer));
                    // A locked screen stays where it is; once the press is
                    // really a drag, the error names it - once per gesture,
                    // not on every move. The unlocked ones still move.
                    const lockedInDrag = uniqueSelected.filter(layer => window.app._layerLocked(layer));
                    if (lockedInDrag.length) this._armLockedDrag(lockedInDrag, e);
                    if (movable.length === 0) {
                        if (typeof sendClientLog === 'function') {
                            sendClientLog('layer_drag_blocked_locked', { viewMode: this.viewMode });
                        }
                        return;
                    }
                    this.isDraggingLayer = true;
                    this.dragLayerMode = (this.viewMode === 'show-look') ? 'show' : 'processor';
                    // saveState moved to drag-END so the snapshot captures the
                    // POST-drag project state. Undo decrements then restores
                    // the previous post-state, which matches the user's
                    // expectation of "one Cmd+Z reverts one drag." Pre-drag
                    // saveState was off-by-one and made undo skip past the
                    // most recent action.
                    this.dragLayerStartX = worldX;
                    this.dragLayerStartY = worldY;
                    const useShow = this.dragLayerMode === 'show';
                    const startX = useShow
                        ? (window.app.currentLayer.showOffsetX ?? window.app.currentLayer.offset_x ?? 0)
                        : (window.app.currentLayer.offset_x ?? 0);
                    const startY = useShow
                        ? (window.app.currentLayer.showOffsetY ?? window.app.currentLayer.offset_y ?? 0)
                        : (window.app.currentLayer.offset_y ?? 0);
                    this.layerStartOffset = { x: startX, y: startY };
                    this.dragLayerOffsets = movable.map(layer => ({
                        id: layer.id,
                        startX: useShow
                            ? (layer.showOffsetX ?? layer.offset_x ?? 0)
                            : (layer.offset_x ?? 0),
                        startY: useShow
                            ? (layer.showOffsetY ?? layer.offset_y ?? 0)
                            : (layer.offset_y ?? 0),
                        // A screen whose Show Look place follows its Pixel
                        // Map place (helpers.js showLookOwn: not set on its
                        // own on Show Look) takes it along on a Pixel Map
                        // drag, on every move and at the drop, so Show Look
                        // / Data / Power track the new position.
                        showLinkedX: !useShow && !window.showLookOwn(layer),
                        showLinkedY: !useShow && !window.showLookOwn(layer),
                        // A Show Look drag: set on its own already, or once
                        // it really moves (a drag that ends where it began
                        // leaves it following).
                        showWasOwn: window.showLookOwn(layer),
                        // Only the processor-position drag mutates panel.x/y
                        // (panels live in processor coords). Show-position
                        // drag is rendered via ctx.translate so panels stay
                        // put.
                        panelStarts: useShow ? null : (layer.panels || []).map(panel => ({
                            id: panel.id,
                            x: panel.x,
                            y: panel.y
                        }))
                    }));
                    if (typeof sendClientLog === 'function') {
                        sendClientLog('layer_drag_start', {
                            viewMode: this.viewMode,
                            mode: this.dragLayerMode,
                            layerIds: movable.map(l => l.id),
                        });
                    }
                } else {
                    // Dragging screen name on cabinet-id, data-flow, power modes
                    if (window.app._layerLocked(window.app.currentLayer)) {
                        this._armLockedDrag([window.app.currentLayer], e);
                        return;
                    }
                    this.isDraggingScreenName = true;
                    this.dragScreenNameStartX = worldX;
                    this.dragScreenNameStartY = worldY;
                    
                    // Get tab-specific screen name offset
                    let currentOffsetX = 0;
                    let currentOffsetY = 0;
                    
                    if (this.viewMode === 'cabinet-id') {
                        currentOffsetX = window.app.currentLayer.screenNameOffsetXCabinet || 0;
                        currentOffsetY = window.app.currentLayer.screenNameOffsetYCabinet || 0;
                    } else if (this.viewMode === 'data-flow') {
                        currentOffsetX = window.app.currentLayer.screenNameOffsetXDataFlow || 0;
                        currentOffsetY = window.app.currentLayer.screenNameOffsetYDataFlow || 0;
                    } else if (this.viewMode === 'power') {
                        currentOffsetX = window.app.currentLayer.screenNameOffsetXPower || 0;
                        currentOffsetY = window.app.currentLayer.screenNameOffsetYPower || 0;
                    } else if (this.viewMode === 'rigging') {
                        currentOffsetX = window.app.currentLayer.screenNameOffsetXRigging || 0;
                        currentOffsetY = window.app.currentLayer.screenNameOffsetYRigging || 0;
                    }
                    
                    this._nameDragFrom(window.app.currentLayer._screenNameHitRect, currentOffsetX, currentOffsetY);
                }
            }
        } else if (e.button === 0 && e.altKey && e.shiftKey) {
            // Alt+Shift+click toggles per-panel half-tile (auto direction).
            // When a multi-selection is active, apply to the entire selection
            // instead of just the clicked panel.
            if (this.viewMode === 'pixel-map') {
                const clickedPanel = this.getPanelAt(worldX, worldY);
                const clickedLayer = (clickedPanel && window.app && window.app.project)
                    ? (window.app.project.layers.find(l => l.id === clickedPanel.layerId) || null)
                    : null;
                // Any screen in the Pixel Map scope (1.5), not only the
                // current one; the verb itself refuses a locked screen.
                if (clickedLayer && window.app.currentLayer
                        && (clickedLayer.id === window.app.currentLayer.id
                            || window.app.isPixelMapScopeLayer(clickedLayer))
                        && !clickedPanel.panel.hidden) {
                    e.preventDefault();
                    const p = clickedPanel.panel;
                    const selected = window.app.getPixelMapSelectedPanels
                        ? window.app.getPixelMapSelectedPanels()
                        : [];
                    const targets = selected.length > 0 ? selected : [p];
                    // Toggle: if any target panel currently has a halfTile, clear all;
                    // otherwise auto-detect per panel and apply.
                    const anyOn = targets.some(t => t.halfTile && t.halfTile !== 'none');
                    const targetMode = anyOn ? 'none' : 'auto';
                    window.app.setPanelsHalfTileBulk(targets, targetMode);
                }
            }
        } else if (e.button === 0 && e.altKey) {
            // POWER: Alt+press ARMS two gestures and the dock drag engine's
            // 4px threshold discriminates (2026-08-30, "B and then right
            // click"): drag past it and the press is a SWEEP - a contiguous
            // run selection collecting under the cursor for the right-click
            // batch menu; release inside it and the press is the takeover
            // click it always was. Selection is session view state - never
            // a history entry (leading-underscore key, so snapshots skip it
            // by the _snapshotReplacer convention).
            // DATA arms the same two (the owner, 2026-11-02: "Data should
            // match Power"): past the threshold the sweep PICKS every port
            // it crosses, into the picks Shift makes, for "Redraw ports N-M
            // as one" (app-merge-runs.js sweepPortPicks); released inside
            // it, the press is the Alt+click that takes one port over for
            // hand-redrawing (or reopens one already taken). The highlight
            // the held Alt paints (see handleMouseMove) is the affordance.
            if (this.viewMode === 'power' || this.viewMode === 'data-flow') {
                const kind = this.viewMode === 'power' ? 'power' : 'data';
                e.preventDefault();
                this._altPressReleasesField();
                const run = window.app
                    && typeof window.app.runAtPoint === 'function'
                    ? window.app.runAtPoint(worldX, worldY) : null;
                this._sweepPending = {
                    kind, sx: e.clientX, sy: e.clientY, worldX, worldY,
                    lastX: worldX, lastY: worldY,
                    active: false,
                    anchor: (run && run.kind === kind)
                        ? { ownerId: run.layer.id, num: run.num } : null,
                };
                return;
            }
            // Alt+click/drag toggles "blank" (hidden) on the panel.
            // When a multi-selection is active, apply to the entire selection
            // in one shot (no drag-painting in that mode, the selection is
            // already explicit).
            if (this.viewMode === 'pixel-map') {
                const clickedPanel = this.getPanelAt(worldX, worldY);
                if (clickedPanel && window.app) {
                    e.preventDefault();
                    const selected = (window.app.getPixelMapSelectedPanels
                        ? window.app.getPixelMapSelectedPanels()
                        : []);
                    if (selected.length > 0) {
                        // Toggle direction: if any selected panel is currently
                        // visible, hide all; otherwise show all. Read off the
                        // UNLOCKED screens' cabinets - a locked screen's are
                        // not going to change, so they do not pick the
                        // direction (and setPanelsBlankBulk names a locked
                        // screen only when it would have changed one). With
                        // only locked cabinets selected they decide it.
                        const split = typeof window.app._pixelMapPanelsByLayer === 'function'
                            ? window.app._pixelMapPanelsByLayer(selected) : null;
                        const unlocked = split
                            ? split.groups.reduce((acc, g) => acc.concat(g.panels), []) : [];
                        const basis = unlocked.length ? unlocked : selected;
                        const anyVisible = basis.some(p => !p.hidden);
                        window.app.setPanelsBlankBulk(selected, anyVisible);
                        return;
                    }
                    // A locked screen stays unchanged until it is unlocked
                    // (the owner's standing rule): no paint, and the error
                    // says why.
                    const paintLayer = window.app.project
                        && window.app.project.layers.find(l => l.id === clickedPanel.layerId);
                    if (paintLayer && window.app._layerLocked(paintLayer)) {
                        if (typeof window.app._showLockedError === 'function') {
                            window.app._showLockedError([paintLayer]);
                        }
                        return;
                    }
                    this.isAltPainting = true;
                    this.altPaintLayerId = clickedPanel.layerId;
                    this.altPaintMode = clickedPanel.panel.hidden ? 'show' : 'hide';
                    this.altPaintedPanelIds = new Set();
                    clickedPanel.panel.hidden = (this.altPaintMode === 'hide');
                    this.altPaintedPanelIds.add(clickedPanel.panel.id);
                    this.render();
                }
            }
        } else if (e.button === 0 && this.viewMode === 'data-flow' && window.app) {
            const layer = this.getLayerAt(worldX, worldY);
            if (layer) {
                this._selectLayerFromCanvas(layer);
            } else {
                const clickedPanel = this.getPanelAt(worldX, worldY);
                if (clickedPanel) {
                    const panelLayer = window.app.project.layers.find(l => l.id === clickedPanel.layerId);
                    if (panelLayer) {
                        this._selectLayerFromCanvas(panelLayer);
                    }
                }
            }
        } else if (e.button === 0) {
            if (window.app) {
                const layer = this.getLayerAt(worldX, worldY);
                if (layer) {
                    this._selectLayerFromCanvas(layer);
                } else {
                    const clickedPanel = this.getPanelAt(worldX, worldY);
                    if (clickedPanel) {
                        const panelLayer = window.app.project.layers.find(l => l.id === clickedPanel.layerId);
                        if (panelLayer) {
                            this._selectLayerFromCanvas(panelLayer);
                        }
                    }
                }
            }
        }
    },
    
    handleMouseMove(e) {
        // The stand-in under the start page is not there to hover (owner,
        // 2026-12-01; app-start-page.js _standInOutOfView). A pan moves.
        const standIn = window.app;
        if (standIn && typeof standIn._standInOutOfView === 'function' && standIn._standInOutOfView()) {
            return standIn._withStandInOutOfView(() => this.handleMouseMove(e));
        }
        this._lastClientX = e.clientX;
        this._lastClientY = e.clientY;
        const rect = this.canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;
        const worldY = (mouseY - this.panY) / this.zoom;
        const worldX = this._unmirrorWorldX((mouseX - this.panX) / this.zoom, worldY);

        // IDM Locator: the mouse shows on the wall output of the canvas it
        // is over (app-idm-locator.js _idmPointerAt), whatever the gesture.
        // Not while the view is panned: the point under the mouse stays the
        // same through a pan (and this one is read before the pan moves).
        if (this.viewMode === 'idm' && !this.isDragging && window.app
                && typeof window.app._idmPointerAt === 'function') {
            window.app._idmPointerAt(worldX, worldY);
        }

        // A bar in hand (see handleMouseDown): the row changes live as the
        // mouse moves - a bar re-orders past its neighbors, an edge trades
        // a panel, a Custom drag lays bars of the picked size along it.
        if (this._riggingDrag) {
            const d = this._riggingDrag;
            const app = window.app;
            if (app) {
                if (d.kind === 'place') {
                    app.riggingPreviewPlace(d, this.riggingZoneRowPanel(d.zone, mouseX, mouseY));
                } else if (d.f && d.unit > 0) {
                    // Along the wall in its own frame, so a bar on a wall
                    // whose picture is turned moves the way it is drawn.
                    const a = this._riggingLocal(d.f, d.startX, d.startY);
                    const b = this._riggingLocal(d.f, mouseX, mouseY);
                    const panels = (b.x - a.x) / d.unit;
                    if (Math.hypot(mouseX - d.startX, mouseY - d.startY) > 3) d.moved = true;
                    if (d.kind === 'edge') app.riggingPreviewEdge(d, panels);
                    else app.riggingPreviewMove(d, panels);
                } else if (d.unitPx > 0) {
                    const panels = d.dir * (mouseX - d.startX) / d.unitPx;
                    if (Math.abs(mouseX - d.startX) > 3) d.moved = true;
                    if (d.kind === 'edge') app.riggingPreviewEdge(d, panels);
                    else app.riggingPreviewMove(d, panels);
                }
                this.render();
            }
            return;
        }

        // A press held on a label block (handleMouseDown) that has now moved
        // past the click threshold is that block's drag.
        if (this._labelDrag && !this.isDraggingLabelBlock && this._pressPastClick(e)) {
            this._labelDragBegin();
            this.render();
        }

        // A press on a locked screen that has now moved past the click
        // threshold is a drag the lock refuses: say so, once.
        if (this._lockedDragPending && this._pressPastClick(e)) {
            const locked = this._lockedDragPending.layers;
            this._lockedDragPending = null;
            this._lockedDragSaid = new Set(locked.map(l => l.id));
            if (window.app && typeof window.app._showLockedError === 'function') {
                window.app._showLockedError(locked);
            }
        }

        // Slice 5: live canvas-drag, update workspace_x/y on every move,
        // but only PUT to the server on mouseup (avoid flooding).
        if (this.isDraggingCanvas && this.draggingCanvasId) {
            if (window.app && window.app.project) {
                const c = window.app.project.canvases.find(c => c.id === this.draggingCanvasId);
                if (c) {
                    const dx = worldX - this.canvasDragStartX;
                    const dy = worldY - this.canvasDragStartY;
                    let nextX = this.canvasDragStartWX + dx;
                    let nextY = this.canvasDragStartWY + dy;
                    // v0.8 Slice 9: snap dragged canvas edges to neighbor
                    // canvas edges (left↔right, right↔left, top↔bottom,
                    // bottom↔top, plus aligned-edge snap). Honors the global
                    // magnetic-snap toggle so users can disable it.
                    if (this.magneticSnap) {
                        const snapped = this._snapCanvasToNeighbors(c, nextX, nextY);
                        nextX = snapped.x;
                        nextY = snapped.y;
                    }
                    // v0.8.5.3: Show Look canvas drag writes show_workspace
                    // so Pixel Map's workspace stays put.
                    if (this.isShowLookView()) {
                        c.show_workspace_x = nextX;
                        c.show_workspace_y = nextY;
                    } else {
                        c.workspace_x = nextX;
                        c.workspace_y = nextY;
                    }
                    this.render();
                }
            }
            return;
        }

        if (this.isIdmPainting) {
            if (window.app && typeof window.app._idmPointerMove === 'function') {
                window.app._idmPointerMove(worldX, worldY);
            }
            return;
        }

        // IDM Locator: the module under the mouse is the live highlight
        // (app-idm-locator.js _idmHover). Not while the view is panned, nor
        // while Space is held for a pan: a tap then marks the module that
        // was highlighted when Space went down.
        if (this.viewMode === 'idm' && !this.isDragging && !this.spacePressed && window.app
                && typeof window.app._idmHover === 'function') {
            window.app._idmHover(worldX, worldY);
        }

        if (this.isAltPainting) {
            const clickedPanel = this.getPanelAt(worldX, worldY);
            if (clickedPanel && clickedPanel.layerId === this.altPaintLayerId && !this.altPaintedPanelIds.has(clickedPanel.panel.id)) {
                clickedPanel.panel.hidden = (this.altPaintMode === 'hide');
                this.altPaintedPanelIds.add(clickedPanel.panel.id);
                this.render();
            }
            return;
        }

        // An armed Shift+press on a data run: past the click threshold it
        // is the pick box, and the ports it touches light as it grows.
        if (this._portPickPending) {
            const p = this._portPickPending;
            if (!p.rect) {
                if (!this._pressPastClick(e)) return;
                p.rect = { x1: p.worldX, y1: p.worldY, x2: worldX, y2: worldY };
            }
            p.rect.x2 = worldX;
            p.rect.y2 = worldY;
            if (window.app && typeof window.app.runsInWorldRect === 'function') {
                p.preview = window.app.runsInWorldRect(p.run, p.rect);
            }
            this.render();
            return;
        }

        // An armed Alt+press in Power or Data: inside the 4px threshold it
        // is still a click-to-be; past it, the press becomes the SWEEP. In
        // Power it collects the contiguous run range between the anchor and
        // the cursor; in Data it picks every port it crosses.
        if (this._sweepPending) {
            const p = this._sweepPending;
            if (!p.active) {
                if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) <= 4) {
                    return;
                }
                if (!p.anchor) { this._sweepPending = null; return; }
                p.active = true;
                // the sweep owns the gesture now - the takeover's held-Alt
                // hover highlight would fight the selection underlay
                if (window.app
                        && typeof window.app.updateOverrideHover === 'function') {
                    window.app.updateOverrideHover(false, 0, 0);
                }
            }
            if (p.kind === 'data') this._portSweepExtend(worldX, worldY);
            else this._sweepExtend(worldX, worldY, e.clientX, e.clientY);
            return;
        }

        if (this.isSelectingPanels && this.selectionRect) {
            this.selectionRect.x2 = worldX;
            this.selectionRect.y2 = worldY;
            // Inside the click threshold the press is still a click: the
            // live marquee must not replace the selection the click is
            // about to read (a 1 px jitter used to turn a click into a
            // one-cabinet marquee).
            if (!this._marqueeLive && !this._pressPastClick(e)) return;
            this._marqueeLive = true;
            // currentLayer is the OWNER of the port/circuit being drawn, not a
            // limit on what the rect may cover: since v0.11.0 these two walk
            // every member the owner's path can legally reach, so a live drag
            // lights up cabinets on the next screen of the wall as it crosses
            // onto it (see the mouse-up twin below).
            // BOTH branches test viewMode. The data branch used to test only
            // isCustomFlow, so in POWER view a screen that was also on a custom
            // DATA pattern took the first branch and filled the data selection
            // instead - and since the power overlay reads the power set, the
            // drag looked like it was doing nothing until mouse-up (which has
            // always gated on viewMode) finally filled the right one. A screen
            // in a group is always in that state, because the flow pattern is
            // shared across members.
            if (window.app && window.app.currentLayer && this.viewMode === 'data-flow'
                && window.app.isCustomFlowEditing(window.app.currentLayer)) {
                window.app.selectPanelsInRect(window.app.currentLayer, this.selectionRect);
            } else if (window.app && window.app.currentLayer && this.viewMode === 'power' && window.app.isCustomPowerEditing(window.app.currentLayer)) {
                window.app.selectPowerPanelsInRect(window.app.currentLayer, this.selectionRect);
            }
            this.render();
            return;
        }

        if (this.isSelectingPixelMapPanels && this.selectionRect) {
            this.selectionRect.x2 = worldX;
            this.selectionRect.y2 = worldY;
            if (!this._marqueeLive && !this._pressPastClick(e)) return;
            this._marqueeLive = true;
            if (window.app && window.app.currentLayer) {
                window.app.selectPixelMapPanelsInRect(window.app.currentLayer, this.selectionRect);
            }
            this.render();
            return;
        }

        if (this.isSelectingLayers && this.layerSelectionRect) {
            this.layerSelectionRect.x2 = worldX;
            this.layerSelectionRect.y2 = worldY;
            if (!this._marqueeLive && !this._pressPastClick(e)) return;
            this._marqueeLive = true;
            this.render();
            return;
        }
        
        document.getElementById('cursor-position').textContent = `X: ${Math.round(worldX)}, Y: ${Math.round(worldY)}`;

        // Held Alt over a wired view: light the run under the cursor, the way
        // a dock drag lights the run it is about to land on. The update is a
        // no-op (no render) unless the lit run actually changes.
        if ((this.viewMode === 'data-flow' || this.viewMode === 'power')
                && window.app && typeof window.app.updateOverrideHover === 'function') {
            window.app.updateOverrideHover(!!e.altKey, worldX, worldY);
        }

        if (this.isDragging) {
            const dx = mouseX - this.dragStartX;
            const dy = mouseY - this.dragStartY;
            this.panX += dx;
            this.panY += dy;
            this.dragStartX = mouseX;
            this.dragStartY = mouseY;
            this.renderView();
        } else if (this.isDraggingLayer) {
            const dx = Math.round(worldX - this.dragLayerStartX);
            const dy = Math.round(worldY - this.dragLayerStartY);
            
            if (window.app && window.app.currentLayer) {
                let snapDx = dx;
                let snapDy = dy;
                let newOffsetX = this.layerStartOffset.x + dx;
                let newOffsetY = this.layerStartOffset.y + dy;
                
                // Magnetic snapping (only if enabled) based on current layer
                if (this.magneticSnap) {
                    const snapResult = this.calculateMagneticSnap(newOffsetX, newOffsetY, window.app.currentLayer);
                    snapDx = snapResult.x - this.layerStartOffset.x;
                    snapDy = snapResult.y - this.layerStartOffset.y;
                }
                
                const selected = this.dragLayerOffsets && this.dragLayerOffsets.length > 0
                    ? this.dragLayerOffsets
                    : [{ id: window.app.currentLayer.id, startX: this.layerStartOffset.x, startY: this.layerStartOffset.y }];
                const movable = selected.filter(item => {
                    const layer = window.app.project.layers.find(l => l.id === item.id);
                    return layer && !window.app._layerLocked(layer);
                });
                if (movable.length === 0) {
                    return;
                }
                const showMode = this.dragLayerMode === 'show';
                movable.forEach(item => {
                    const layer = window.app.project.layers.find(l => l.id === item.id);
                    if (!layer || window.app._layerLocked(layer)) return;
                    const nextX = item.startX + snapDx;
                    const nextY = item.startY + snapDy;
                    if (showMode) {
                        // Show Look drag, only the show position changes;
                        // panels stay at their processor coords. Moved, it
                        // is set on its own and follows the Pixel Map no
                        // more.
                        layer.showOffsetX = nextX;
                        layer.showOffsetY = nextY;
                        layer.showLookMoved = !!item.showWasOwn || nextX !== item.startX || nextY !== item.startY;
                    } else {
                        layer.offset_x = nextX;
                        layer.offset_y = nextY;
                        // While show position was linked to processor position,
                        // keep them in sync so Show Look / Data / Power follow
                        // the pixel-map move.
                        if (item.showLinkedX) layer.showOffsetX = nextX;
                        if (item.showLinkedY) layer.showOffsetY = nextY;
                        const startMap = new Map((item.panelStarts || []).map(p => [p.id, p]));
                        layer.panels.forEach(panel => {
                            const start = startMap.get(panel.id);
                            if (!start) return;
                            panel.x = start.x + snapDx;
                            panel.y = start.y + snapDy;
                        });
                    }
                });

                // Track cross-canvas drop target for visual hint. Match the
                // mouseUp drop logic: hit-test the **mouse cursor**, not the
                // layer center (so wide layers feel responsive).
                const _primary = window.app.currentLayer;
                if (_primary) {
                    const _tgt = this._canvasAtPoint(worldX, worldY);
                    // v0.8.5: in Show Look / Data / Power the cross-canvas
                    // hint compares against the layer's effective show
                    // canvas, matching where it renders.
                    const _primaryCid = this._effectiveLayerCanvasId(_primary);
                    this._crossCanvasDropTarget = (_tgt && _tgt.id !== _primaryCid) ? _tgt : null;
                } else {
                    this._crossCanvasDropTarget = null;
                }

                this.render();
            }
        } else if (this.isDraggingLabelBlock) {
            this._labelDragMove(worldX, worldY);
        } else if (this.isDraggingScreenName) {
            // Screen name dragging with snap positions - tab-specific
            if (window.app && window.app.currentLayer) {
                const layer = window.app.currentLayer;

                // Calculate raw offset from drag
                const dx = worldX - this.dragScreenNameStartX;
                const dy = worldY - this.dragScreenNameStartY;
                if (!dx && !dy && !this._nameDragMoved) return;
                this._nameDragMoved = true;

                // v0.8.7.2: screen-name offsets are stored in *visual* (viewer)
                // space so toggling Front<->Back keeps the label visually in
                // place instead of mirror-jumping across the screen. When the
                // active layer's canvas is mirrored, the mouse delta in world
                // (un-mirrored) space points the opposite direction from what
                // the user sees, so negate X here to keep "drag right = +X
                // visually" regardless of perspective.
                const _mirrorActive = (() => {
                    const layer = window.app && window.app.currentLayer;
                    if (!layer || typeof this._effectiveLayerCanvasId !== 'function') return false;
                    const cid = this._effectiveLayerCanvasId(layer);
                    const arr = window.app.project && window.app.project.canvases;
                    if (!Array.isArray(arr)) return false;
                    const c = arr.find(c => c && c.id === cid);
                    return !!(c && this._isCanvasMirrored && this._isCanvasMirrored(c));
                })();
                // A turned screen's name keeps its place in the screen's
                // frame: the drag is turned back into it (canvas.js
                // labelStoredDelta, the turn its hit rect was drawn under).
                // Snap on: the label lock (_labelLockSnap) moves the
                // pointer's travel onto its own screen's center and edges,
                // its home, and every other label's center column and row.
                // The name's rect is on the layer that draws the label (a
                // grouped wall's first member).
                const _owner = layer._screenNameHitRect ? layer : (this._labelBlockOwner(layer) || layer);
                const _snap = this._labelLockSnap(_owner, '_screenNameHitRect',
                    this.screenNameStartOffset, _mirrorActive, dx, dy);
                const _d = this.labelStoredDelta(layer._screenNameHitRect, _snap.dx, _snap.dy, _mirrorActive);

                let newOffsetX = this.screenNameStartOffset.x + _d.x;
                let newOffsetY = this.screenNameStartOffset.y + _d.y;
                
                // Store in tab-specific properties
                if (this.viewMode === 'pixel-map') {
                    layer.screenNameOffsetXPixelMap = newOffsetX;
                    layer.screenNameOffsetYPixelMap = newOffsetY;
                } else if (this.viewMode === 'cabinet-id') {
                    layer.screenNameOffsetXCabinet = newOffsetX;
                    layer.screenNameOffsetYCabinet = newOffsetY;
                } else if (this.viewMode === 'data-flow') {
                    layer.screenNameOffsetXDataFlow = newOffsetX;
                    layer.screenNameOffsetYDataFlow = newOffsetY;
                } else if (this.viewMode === 'power') {
                    layer.screenNameOffsetXPower = newOffsetX;
                    layer.screenNameOffsetYPower = newOffsetY;
                } else if (this.viewMode === 'rigging') {
                    layer.screenNameOffsetXRigging = newOffsetX;
                    layer.screenNameOffsetYRigging = newOffsetY;
                } else if (this.viewMode === 'show-look') {
                    layer.screenNameOffsetXShowLook = newOffsetX;
                    layer.screenNameOffsetYShowLook = newOffsetY;
                }

                this.render();
            }
        } else if (this.isDraggingGroupName) {
            // The 'both' display's group headline drag: same visual-space
            // delta, mirror compensation and snap (the label lock) as a
            // screen name's, its own edges and center the whole wall's,
            // stored on the group object under the per-view field names.
            const group = this._dragGroupNameGroup;
            const layer = window.app && window.app.currentLayer;
            if (group && layer) {
                const plan = this._groupLabelPlan(layer);

                const dx = worldX - this.dragScreenNameStartX;
                const dy = worldY - this.dragScreenNameStartY;
                if (!dx && !dy && !this._nameDragMoved) return;
                this._nameDragMoved = true;
                const _mirrorActive = (() => {
                    if (typeof this._effectiveLayerCanvasId !== 'function') return false;
                    const cid = this._effectiveLayerCanvasId(layer);
                    const arr = window.app.project && window.app.project.canvases;
                    if (!Array.isArray(arr)) return false;
                    const c = arr.find(c => c && c.id === cid);
                    return !!(c && this._isCanvasMirrored && this._isCanvasMirrored(c));
                })();
                // The headline is drawn by the group's label pass, its rect
                // on the label's owner (the plan's cfg member).
                const _snap = plan
                    ? this._labelLockSnap(plan.cfg, '_groupNameHitRect',
                        this.screenNameStartOffset, _mirrorActive, dx, dy)
                    : { dx, dy };
                const _visualDx = _mirrorActive ? -_snap.dx : _snap.dx;

                let newOffsetX = this.screenNameStartOffset.x + _visualDx;
                let newOffsetY = this.screenNameStartOffset.y + _snap.dy;

                const f = this._screenNameOffsetFields();
                group[f.x] = newOffsetX;
                group[f.y] = newOffsetY;

                this.render();
            }
        }

        if (this.spacePressed && !this.isDragging) {
            this.canvas.style.cursor = 'grab';
        } else if (this.viewMode === 'idm' && !this.isDragging && window.app
                && typeof window.app._idmCursorAt === 'function') {
            // IDM Locator: the plain mouse, no-entry on a locked screen
            // (a canvas edge does not move on this tab).
            this.canvas.style.cursor = window.app._idmCursorAt(worldX, worldY);
        } else if (this.viewMode === 'rigging' && !this.isDragging && window.app && window.app._bendArm) {
            // Add angle: the seam a click would pick, marked down the wall.
            window.app.riggingBendHover(this.riggingSeamAt(mouseX, mouseY));
            this.canvas.style.cursor = window.app._bendHover ? 'pointer' : 'default';
        } else if (this.isDraggingLabelBlock) {
            this.canvas.style.cursor = 'move';
        } else if (!this.isDragging && !this.isDraggingLayer && !this.isDraggingScreenName && !this.isDraggingGroupName && !this.isDraggingCanvas
                && !e.shiftKey && !e.altKey && this.viewMode !== '3d' && this._labelGrabAt(worldX, worldY)) {
            // The current screen's name, its group's headline or one of its
            // label blocks under the mouse: a plain press drags it. On a
            // locked screen it stays put, and the cursor says so.
            // (A group's headline rides the group, which no lock holds.)
            const app = window.app;
            const cur = app.currentLayer;
            const block = this._labelBlockAt(worldX, worldY);
            const onName = this._pressOnScreenName(worldX, worldY);
            const locked = (onName || block)
                && (app._layerLocked(cur) || (block && app._layerLocked(block.owner)));
            this.canvas.style.cursor = locked ? 'not-allowed' : 'move';
        } else if (!this.isDragging && !this.isDraggingLayer && !this.isDraggingScreenName && !this.isDraggingGroupName && !this.isDraggingCanvas) {
            // Slice 5: hovering a canvas's outline edge → show 'move' so
            // the user knows they can grab it. Skip when a modifier is
            // held (other actions own those gestures). Only on the tabs
            // where the press really drags the canvas (handleMouseDown's
            // canvasDragAllowed: Pixel Map and Show Look); on Cabinet ID,
            // Data, Power and Header/Footer the edge does not move.
            if ((this.viewMode === 'pixel-map' || this.viewMode === 'show-look')
                && !e.shiftKey && !e.altKey && !this.isSelectingPanels && !this.isSelectingLayers
                && this._canvasEdgeAtPoint(worldX, worldY)) {
                this.canvas.style.cursor = 'move';
            } else if (this.viewMode === 'rigging' && this.riggingTagAt(mouseX, mouseY)) {
                this._riggingHover(null);
                this.canvas.style.cursor = 'pointer';       // the angle at a seam
            } else if (this.viewMode === 'rigging' && this.riggingEdgeAt(mouseX, mouseY)) {
                this._riggingHover(null);
                this.canvas.style.cursor = 'ew-resize';     // an edge between bars
            } else if (this.viewMode === 'rigging' && this.riggingBarAt(mouseX, mouseY)) {
                this._riggingHover(null);
                this.canvas.style.cursor = 'grab';          // a bar
            } else if (this.viewMode === 'rigging' && this._riggingHover(mouseX, mouseY)) {
                this.canvas.style.cursor = 'copy';          // Custom: where a click drops a bar
            } else {
                this.canvas.style.cursor = 'default';
            }
        }
    },

    handleMouseUp(e) {
        // A label's lock and its guide lines last only as long as its drag.
        this._labelLockEnd();
        // A bar let go (see handleMouseDown): the row is saved as one undo
        // step, like every other edit. A press on a bar that never moved is
        // a click: it picks the bar (Delete or Remove Bar takes it off).
        if (this._riggingDrag) {
            const d = this._riggingDrag;
            this._riggingDrag = null;
            this.canvas.style.cursor = '';
            const app = window.app;
            if (app) {
                if (d.kind === 'move' && !d.moved) {
                    app.riggingEndDrag(d, false);
                    app.pickRiggingBar(d.hit);
                } else {
                    app.riggingEndDrag(d, true);
                }
            }
            this.render();
            return;
        }
        // A label block's drag ends here. A press held on a block that
        // never moved past the click threshold lets go of it, and the
        // release goes on to be whatever click the press also armed.
        if (this._labelDrag || this.isDraggingLabelBlock) {
            const d = this._labelDrag;
            const dragged = this.isDraggingLabelBlock;
            this._labelDrag = null;
            this.isDraggingLabelBlock = false;
            if (dragged) {
                this._lockedDragPending = null;
                this._labelDragEnd(d);
                return;
            }
        }
        // A locked-screen press that never became a drag changed nothing
        // and says nothing.
        this._lockedDragPending = null;
        // Was this press a click? Measured in SCREEN pixels from where it
        // came down (the dock drag's 4 px), never in world units: at zoom
        // 2 or less a 1 px jitter is half a world unit or more, and the old
        // `w < 0.5 && h < 0.5` turned that click into a marquee.
        const pressWasClick = !this._marqueeLive && !this._pressPastClick(e);
        this._marqueeLive = false;
        // Not a click: the marquee ends where the button came up. Every move
        // may have stayed inside the threshold (so none of them applied the
        // rect) while the release itself lands past it - the rect then
        // takes the release point, and the marquee branches below apply it.
        if (!pressWasClick && e && typeof e.clientX === 'number'
                && (this.isSelectingPanels || this.isSelectingPixelMapPanels || this.isSelectingLayers)) {
            const r = this.canvas.getBoundingClientRect();
            const upY = ((e.clientY - r.top) - this.panY) / this.zoom;
            const upX = this._unmirrorWorldX(((e.clientX - r.left) - this.panX) / this.zoom, upY);
            const rect = this.isSelectingLayers ? this.layerSelectionRect : this.selectionRect;
            if (rect) { rect.x2 = upX; rect.y2 = upY; }
        }

        // The armed Shift+press on a data run resolves here: a click toggles
        // the run's pick, a box picks every port it touches.
        if (this._portPickPending) {
            const p = this._portPickPending;
            this._portPickPending = null;
            if (!p.rect && !pressWasClick && e && typeof e.clientX === 'number') {
                p.rect = { x1: p.worldX, y1: p.worldY, x2: p.worldX, y2: p.worldY };
            }
            if (p.rect && e && typeof e.clientX === 'number') {
                const r = this.canvas.getBoundingClientRect();
                p.rect.y2 = ((e.clientY - r.top) - this.panY) / this.zoom;
                p.rect.x2 = this._unmirrorWorldX(((e.clientX - r.left) - this.panX) / this.zoom, p.rect.y2);
            }
            if (window.app) {
                if (p.rect) window.app.pickPortsInRect(p.run, p.rect);
                else window.app.togglePortPick(p.run);
            }
            this.render();
            return;
        }

        // The armed Alt+press resolves here: a release inside the 4px
        // threshold is the takeover click deferred at mousedown; a release
        // after sweeping keeps the selection lit for the right-click menu
        // (the pill leaves with the cursor's gesture, the selection stays;
        // in Data the swept ports stay picked).
        if (this._sweepPending) {
            const p = this._sweepPending;
            this._sweepPending = null;
            this._removeSweepHud();
            if (!p.active && window.app
                    && typeof window.app.handleOverrideClick === 'function') {
                window.app.handleOverrideClick(p.worldX, p.worldY);
            }
            return;
        }

        // Slice 5: commit canvas-drag drop. Live updates already happened
        // during mousemove; here we round to integer (avoid sub-pixel
        // drift), persist with a single PUT, and run an overlap check.
        if (this.isDraggingCanvas) {
            this.isDraggingCanvas = false;
            const id = this.draggingCanvasId;
            this.draggingCanvasId = null;
            this.canvas.style.cursor = 'default';
            if (window.app && window.app.project) {
                const c = window.app.project.canvases.find(c => c.id === id);
                if (c) {
                    // v0.8.5.3: persist to the right field per view.
                    const isShow = this.isShowLookView();
                    const _ws = this._canvasWorkspace(c);
                    const wx = Math.round(_ws.wx);
                    const wy = Math.round(_ws.wy);
                    if (isShow) {
                        c.show_workspace_x = wx;
                        c.show_workspace_y = wy;
                    } else {
                        c.workspace_x = wx;
                        c.workspace_y = wy;
                    }
                    if (typeof window.app.updateCanvas === 'function') {
                        // updateCanvas now snapshots POST-mutation state in
                        // its server-response .then() so a single Cmd+Z reverts
                        // exactly this drag. No skipSaveState needed.
                        const patch = isShow
                            ? { show_workspace_x: wx, show_workspace_y: wy }
                            : { workspace_x: wx, workspace_y: wy };
                        window.app.updateCanvas(id, patch);
                    }
                    if (typeof window.app._checkCanvasOverlapAndToast === 'function') {
                        window.app._checkCanvasOverlapAndToast(id);
                    }
                }
            }
            this.render();
            if (typeof sendClientLog === 'function') {
                sendClientLog('canvas_drag_end', { canvasId: id });
            }
            return;
        }

        // IDM Locator: the stroke ends as one layer edit, one undo step.
        if (this.isIdmPainting) {
            this.isIdmPainting = false;
            if (window.app && typeof window.app._idmPointerUp === 'function') {
                window.app._idmPointerUp();
            }
            return;
        }

        if (this.isAltPainting) {
            this.isAltPainting = false;
            if (window.app && this.altPaintedPanelIds && this.altPaintedPanelIds.size > 0) {
                const layer = window.app.project.layers.find(l => l.id === this.altPaintLayerId);
                if (layer) {
                    // Undo audit: same contract as setPanelsBlankBulk (the
                    // sidebar twin of this gesture). Hiding a panel re-anchors
                    // neighboring half-tiles and that rebuild only happens
                    // server-side, so the snapshot must wait for the rebuilt
                    // layer - taken here it paired the new flags with the old
                    // geometry, and it recorded even when the POST failed.
                    // Merge the response first, snapshot second.
                    const newHidden = this.altPaintMode === 'hide';
                    const panels = [...this.altPaintedPanelIds].map(id => ({ id, hidden: newHidden }));
                    // Showing cabinets can widen a Brompton processor's
                    // canvas span: refused, the painted flags go back and
                    // nothing is sent.
                    const refused = typeof window.app._canvasGuardEdit === 'function'
                        && !window.app._canvasGuardEdit();
                    // In the screen's order of writes (app-core
                    // _postLayerPanels): a save made after it goes after it.
                    if (!refused) window.app._postLayerPanels(layer.id, 'set_hidden', { panels }, data => {
                        if (data && data.layer && window.app) {
                            const applied = window.app.applyServerLayer(
                                data.layer, 'alt_paint_set_hidden');
                            this.render();
                            if (applied) window.app.saveState('Toggle Panel Visibility');
                        }
                    })
                        .catch(err => console.error('Alt-paint set_hidden failed', err));
                    if (typeof sendClientLog === 'function') {
                        sendClientLog('bulk_toggle_panels', {
                            layerId: this.altPaintLayerId,
                            mode: this.altPaintMode,
                            count: this.altPaintedPanelIds.size
                        });
                    }
                }
            }
            this.altPaintLayerId = null;
            this.altPaintMode = null;
            this.altPaintedPanelIds = null;
            this.render();
            return;
        }

        if (this.isSelectingPanels) {
            this.isSelectingPanels = false;
            if (this.selectionRect && window.app && window.app.currentLayer) {
                if (pressWasClick) {
                    if (this.viewMode === 'power' && window.app.isCustomPowerEditing(window.app.currentLayer) && window.app.powerCustomSelection.size > 0) {
                        window.app.powerCustomSelection.clear();
                        window.app.updateCustomPowerUI();
                        this.selectionRect = null;
                        this.render();
                        return;
                    }
                    if (this.viewMode === 'data-flow' && window.app.isCustomFlowEditing(window.app.currentLayer) && window.app.customSelection.size > 0) {
                        window.app.clearCustomSelection();
                        this.selectionRect = null;
                        this.render();
                        return;
                    }
                    const clickedPanel = this.getPanelAt(this.selectionRect.x1, this.selectionRect.y1);
                    if (clickedPanel) {
                        const isPower = this.viewMode === 'power';
                        // v0.11.0 screen groups: the gate used to be a straight
                        // `clickedPanel.layerId === currentLayer.id`, which made
                        // a hand-drawn path physically unable to leave its own
                        // layer. A group is ONE wall, so the path has to be able
                        // to run onto the next member. getPanelAt already
                        // searched every visible layer top-down and told us
                        // which one it hit, applying that layer's own Show Look
                        // offset, canvas translate and rotation, so there is no
                        // geometry to redo here - only the question of whether
                        // the port may legally reach that layer, which
                        // canPathReachLayer answers (same group, same effective
                        // canvas). Without the helper it reduces to the old
                        // identity test, so nothing changes before app-power.js
                        // lands it.
                        const clickedLayer = window.app.project.layers.find(
                            l => l.id === clickedPanel.layerId) || null;
                        const reachable = (typeof window.app.canPathReachLayer === 'function')
                            ? !!(clickedLayer && window.app.canPathReachLayer(
                                window.app.currentLayer, clickedLayer))
                            : clickedPanel.layerId === window.app.currentLayer.id;
                        // This press PICKED a locked screen (mouse-down made
                        // it current): picking is not changing it, so the
                        // click adds no step and says nothing. A click on a
                        // locked screen that was already current is the
                        // draw verb, and that names it.
                        const pickedLocked = !!(clickedLayer && window.app._layerLocked(clickedLayer)
                            && this._pressPickedLayerId === clickedLayer.id);
                        if (pickedLocked) {
                            // nothing to draw - the screen is picked
                        } else if (isPower && window.app.isCustomPowerEditing(window.app.currentLayer) && reachable) {
                            if (window.app.powerCustomSelection.size > 0) {
                                window.app.powerCustomSelection.clear();
                                window.app.updateCustomPowerUI();
                            } else {
                                // The clicked panel's OWN layer goes with it so
                                // makePathEntry can stamp the right layerId;
                                // it is omitted again when that layer is the
                                // owner, which is every pre-group project.
                                window.app.addPanelToCustomPowerPath(clickedPanel.panel, clickedLayer, { click: true });
                            }
                        } else if (!isPower && window.app.isCustomFlowEditing(window.app.currentLayer) && reachable) {
                            if (window.app.customSelection.size > 0) {
                                window.app.clearCustomSelection();
                            } else {
                                window.app.addPanelToCustomPath(clickedPanel.panel, clickedLayer, { click: true });
                            }
                        } else if (!window.app.isCustomFlowEditing(window.app.currentLayer) && !window.app.isCustomPowerEditing(window.app.currentLayer)) {
                            window.app.togglePanelSelection(clickedPanel.panel);
                        }
                    } else {
                        if (this.viewMode === 'power' && window.app.isCustomPowerEditing(window.app.currentLayer) && window.app.powerCustomSelection.size > 0) {
                            window.app.powerCustomSelection.clear();
                            window.app.updateCustomPowerUI();
                        }
                        if (this.viewMode === 'data-flow' && window.app.isCustomFlowEditing(window.app.currentLayer) && window.app.customSelection.size > 0) {
                            window.app.clearCustomSelection();
                        }
                        this.selectionRect = null;
                        this.render();
                        return;
                    }
                } else {
                    // v0.11.0 screen groups: the marquee crosses members too.
                    //
                    // It could not before, and the reason was real:
                    // customSelection / powerCustomSelection were keyed by the
                    // UNSCOPED getPanelKey, `${row},${col}`, so member A's R0C0
                    // and member B's R0C0 were the SAME entry in the Set and a
                    // marquee spanning two members could only ever commit the
                    // OWNER's cabinets under the peer's row and column - a
                    // silently wrong path, not a partly-working one. Those two
                    // Sets are now keyed by getScopedPanelKey,
                    // `${layerId}:${row},${col}`, which is what makes a
                    // cross-member selection expressible at all.
                    // (pixelMapSelection took the same scoped key in 1.5.)
                    //
                    // currentLayer stays the OWNER of the port/circuit being
                    // drawn even when the rect covers a peer; selectPanelsInRect
                    // hit-tests every layer the owner's path may legally reach.
                    // reportLocked: a locked member the rect met is named
                    // once, here, not on every move of the live drag.
                    if (this.viewMode === 'power') {
                        window.app.selectPowerPanelsInRect(window.app.currentLayer, this.selectionRect, { reportLocked: true });
                    } else {
                        window.app.selectPanelsInRect(window.app.currentLayer, this.selectionRect, { reportLocked: true });
                    }
                }
            }
            this.selectionRect = null;
            if (typeof sendClientLog === 'function') {
                sendClientLog('panel_selection_end', { viewMode: this.viewMode });
            }
            this.render();
            return;
        }

        if (this.isSelectingPixelMapPanels) {
            this.isSelectingPixelMapPanels = false;
            const hadCabinets = !!this._pixelMapPressHadCabinets;
            this._pixelMapPressHadCabinets = false;
            if (this.selectionRect && window.app && window.app.currentLayer) {
                if (pressWasClick) {
                    // Click without drag.
                    //  - Plain click on a panel: replace the selection with just that panel
                    //    (resets multi-select instead of confusingly toggling one panel out).
                    //  - Cmd/Ctrl+click: additive, toggle that panel in/out of the selection.
                    //  - Plain click on empty space: clear the selection.
                    // Both work on any screen in the Pixel Map scope; a
                    // cabinet on a locked screen is refused with the error.
                    const clickedPanel = this.getPanelAt(this.selectionRect.x1, this.selectionRect.y1);
                    const additive = e.metaKey || e.ctrlKey;
                    const clickedLayer = clickedPanel
                        ? (window.app.project.layers.find(l => l.id === clickedPanel.layerId) || null)
                        : null;
                    const inScope = !!clickedLayer
                        && (clickedLayer.id === window.app.currentLayer.id
                            || window.app.isPixelMapScopeLayer(clickedLayer));
                    // A cabinet on a locked screen is selected like any other:
                    // selecting is not changing (the verb names the lock).
                    //
                    // A click on ANOTHER selected UNGROUPED screen while no
                    // cabinet selection is open keeps the canvas's
                    // screen-selection meaning (tests/test_canvas_multiselect.py):
                    // a plain click narrows the selection to that screen and
                    // selects the clicked cabinet - what the press used to do
                    // on mouse-down, deferred here so a DRAG from that screen
                    // can still be the cross-screen marquee - and Cmd/Ctrl+click
                    // takes that screen out of the selection. Once cabinets
                    // are selected, a click on any selected screen is a
                    // cabinet click (the owner's ruling, 2026-10-16).
                    //
                    // A GROUP member never takes the screen meaning (the
                    // owner's ruling, 2026-10-16: "when grouped they need to
                    // be treated as 1 screen of sorts"): a click on any
                    // member is always a cabinet click, so a click never
                    // narrows the selection to one member and Cmd/Ctrl+click
                    // never takes a member out of it.
                    const grouped = !!clickedLayer && !!clickedLayer.group_id
                        && typeof window.app.groupMembersOf === 'function'
                        && window.app.groupMembersOf(clickedLayer).length > 1;
                    const screenClick = inScope && !hadCabinets && !grouped
                        && clickedLayer.id !== window.app.currentLayer.id;
                    if (screenClick) {
                        if (additive) {
                            this._toggleLayerSelectionFromCanvas(clickedLayer);
                        } else {
                            if (clickedLayer.canvas_id
                                    && window.app.project.active_canvas_id !== clickedLayer.canvas_id
                                    && typeof window.app.setActiveCanvas === 'function') {
                                window.app.setActiveCanvas(clickedLayer.canvas_id);
                            }
                            this._selectLayerFromCanvas(clickedLayer);
                            // Picking a locked screen is not changing it, so
                            // the screen and its cabinet are picked quietly.
                            window.app.selectOnlyPixelMapPanel(clickedPanel.panel, clickedLayer);
                        }
                    } else if (inScope) {
                        // Allow click-select on hidden panels so they can be
                        // bulk-restored via the sidebar.
                        if (additive) {
                            window.app.togglePixelMapPanelSelection(clickedPanel.panel, clickedLayer);
                        } else {
                            window.app.selectOnlyPixelMapPanel(clickedPanel.panel, clickedLayer);
                        }
                        // A cabinet picked on another selected screen keeps
                        // the selection (mouse-down's reachGesture) but the
                        // canvas it sits on becomes the active one, so the
                        // toolbar's Raster W x H shows the canvas of the
                        // screen just clicked (owner's report, 1.6.0 beta.5).
                        // preserveSelection: nothing is dropped.
                        if (typeof window.app._activateCanvasForLayer === 'function') {
                            window.app._activateCanvasForLayer(clickedLayer, { preserveSelection: true });
                        }
                    } else if (!additive) {
                        window.app.clearPixelMapSelection();
                    }
                } else {
                    window.app.selectPixelMapPanelsInRect(window.app.currentLayer, this.selectionRect, { reportLocked: true });
                }
            }
            this.selectionRect = null;
            if (typeof sendClientLog === 'function') {
                sendClientLog('panel_selection_end', { viewMode: this.viewMode });
            }
            this.render();
            return;
        }
        if (this.isSelectingLayers) {
            this.isSelectingLayers = false;
            if (this.layerSelectionRect && window.app) {
                const isToggle = e.metaKey || e.ctrlKey;
                if (pressWasClick) {
                    let layer = this.getLayerAt(this.layerSelectionRect.x1, this.layerSelectionRect.y1);
                    if (!layer) {
                        const clickedPanel = this.getPanelAt(this.layerSelectionRect.x1, this.layerSelectionRect.y1);
                        if (clickedPanel) {
                            layer = window.app.project.layers.find(l => l.id === clickedPanel.layerId);
                        }
                    }
                    if (layer) {
                        if (isToggle) {
                            this._toggleLayerSelectionFromCanvas(layer);
                        } else {
                            this._selectLayerFromCanvas(layer);
                        }
                        if (typeof sendClientLog === 'function') {
                            sendClientLog('layer_select_click', { viewMode: this.viewMode, layerId: layer.id, toggle: isToggle });
                        }
                    }
                } else {
                    window.app.selectLayersInRect(this.layerSelectionRect, isToggle);
                    // v0.11.0: a marquee that catches one member of a group
                    // catches the group. Skipped for the toggle (Cmd/Ctrl)
                    // marquee, where re-adding what the user just toggled OUT
                    // would fight the gesture.
                    if (!isToggle && this._extendSelectionToGroups()
                            && typeof window.app.renderLayers === 'function') {
                        window.app.renderLayers();
                    }
                    if (typeof sendClientLog === 'function') {
                        sendClientLog('layer_selection_box', { viewMode: this.viewMode, toggle: isToggle });
                    }
                }
            }
            this.layerSelectionRect = null;
            if (typeof sendClientLog === 'function') {
                sendClientLog('layer_selection_end', { viewMode: this.viewMode });
            }
            this.render();
            return;
        }
        if (this.layerSelectionRect) {
            this.layerSelectionRect = null;
            this.render();
        }
        if (this.isDragging) {
            this.isDragging = false;
            this.canvas.style.cursor = this.spacePressed ? 'grab' : 'default';
        } else if (this.isDraggingLayer) {
            this.isDraggingLayer = false;
            this._crossCanvasDropTarget = null;

            if (window.app && window.app.currentLayer) {
                const _dropWY = ((e.clientY - this.canvas.getBoundingClientRect().top) - this.panY) / this.zoom;
                const dx = Math.round(this._unmirrorWorldX(((e.clientX - this.canvas.getBoundingClientRect().left) - this.panX) / this.zoom, _dropWY) - this.dragLayerStartX);
                const dy = Math.round(_dropWY - this.dragLayerStartY);
                
                let snapDx = dx;
                let snapDy = dy;
                let newOffsetX = this.layerStartOffset.x + dx;
                let newOffsetY = this.layerStartOffset.y + dy;
                
                // Apply magnetic snapping to final position (only if enabled)
                if (this.magneticSnap) {
                    const snapResult = this.calculateMagneticSnap(newOffsetX, newOffsetY, window.app.currentLayer);
                    snapDx = snapResult.x - this.layerStartOffset.x;
                    snapDy = snapResult.y - this.layerStartOffset.y;
                }
                
                const selected = this.dragLayerOffsets && this.dragLayerOffsets.length > 0
                    ? this.dragLayerOffsets
                    : [{ id: window.app.currentLayer.id, startX: this.layerStartOffset.x, startY: this.layerStartOffset.y }];
                
                const movable = selected.filter(item => {
                    const layer = window.app.project.layers.find(l => l.id === item.id);
                    return layer && !window.app._layerLocked(layer);
                });
                const showMode = this.dragLayerMode === 'show';
                movable.forEach(item => {
                    const layer = window.app.project.layers.find(l => l.id === item.id);
                    if (!layer || window.app._layerLocked(layer)) return;
                    const nextX = item.startX + snapDx;
                    const nextY = item.startY + snapDy;
                    if (showMode) {
                        layer.showOffsetX = nextX;
                        layer.showOffsetY = nextY;
                        layer.showLookMoved = !!item.showWasOwn || nextX !== item.startX || nextY !== item.startY;
                    } else {
                        layer.offset_x = nextX;
                        layer.offset_y = nextY;
                        // The drop is where the screen lands, and its Show
                        // Look place lands with it while it follows. Only
                        // the moves wrote it before: a release a few pixels
                        // from the last move the page handled (a quick drop
                        // does that) left the two apart, and the screen
                        // never followed again.
                        if (item.showLinkedX) layer.showOffsetX = nextX;
                        if (item.showLinkedY) layer.showOffsetY = nextY;
                        const startMap = new Map((item.panelStarts || []).map(p => [p.id, p]));
                        layer.panels.forEach(panel => {
                            const start = startMap.get(panel.id);
                            if (!start) return;
                            panel.x = start.x + snapDx;
                            panel.y = start.y + snapDy;
                        });
                    }
                });

                // Update Screen Info inputs to reflect current positions (respects mixed values)
                if (window.app.loadLayerToInputs) {
                    window.app.loadLayerToInputs();
                } else {
                    document.getElementById('offset-x').value = window.app.currentLayer.offset_x;
                    document.getElementById('offset-y').value = window.app.currentLayer.offset_y;
                }

                // Slice 7 + multi-select fix: cross-canvas drop check. The
                // hit-test uses the **mouse cursor position** at drop time,
                // not the layer's geometric center, for a wide layer
                // dragged onto a smaller canvas, the cursor lands inside
                // the target rect long before the layer's center does, and
                // the user expects "drop where I'm pointing". (Earlier
                // implementation used layer center and felt unresponsive
                // on big layers.) Layers in OTHER canvases keep their
                // normal within-canvas offset change.
                const primary = window.app.currentLayer;
                // v0.8.5: Pixel Map and Show Look maintain INDEPENDENT canvas
                // membership. The Show Look canvas (used for show-look /
                // data / power rendering) is the layer's `show_canvas_id`,
                // falling back to `canvas_id` when null (the default).
                // Pixel Map / Cabinet ID always use `canvas_id`.
                const isShowMode = (this.dragLayerMode === 'show');
                const primaryCanvasId = isShowMode
                    ? (primary.show_canvas_id || primary.canvas_id)
                    : primary.canvas_id;
                const primaryCanvas = window.app.project && Array.isArray(window.app.project.canvases)
                    ? window.app.project.canvases.find(c => c && c.id === primaryCanvasId)
                    : null;
                let crossCanvasHandled = false;
                let crossRefused = false;
                if (primaryCanvas) {
                    // Mouse cursor world coords at drop (already computed
                    // above for the offset delta).
                    const cursorWY = ((e.clientY - this.canvas.getBoundingClientRect().top) - this.panY) / this.zoom;
                    const cursorWX = this._unmirrorWorldX(((e.clientX - this.canvas.getBoundingClientRect().left) - this.panX) / this.zoom, cursorWY);
                    const targetCanvas = this._canvasAtPoint(cursorWX, cursorWY);
                    // A locked screen stays put (the drag already named it
                    // once); only the unlocked screens cross - a locked
                    // CURRENT screen included: it still says which canvas
                    // the drag came from, but it is not in movedIds.
                    if (targetCanvas && targetCanvas.id !== primaryCanvasId) {
                        const mode = (e.metaKey || e.altKey) ? 'duplicate' : 'move';
                        // v0.8.6.3: in Show Look, include ALL unlocked
                        // selected layers in the multi-canvas drop,
                        // regardless of source canvas. Layers coming from
                        // different source canvases each get their own
                        // showOffset compensation based on their own source
                        // canvas's show_workspace (computed below).
                        // Pixel Map drag still requires same-source-canvas
                        // because Pixel Map reparent rewrites offset_x/y
                        // relative to the new canvas's origin and the bulk
                        // reparent endpoint expects a single source.
                        const peerCanvasId = (l) => isShowMode
                            ? (l.show_canvas_id || l.canvas_id)
                            : l.canvas_id;
                        const movedIds = window.app._layerLocked(primary) ? [] : [primary.id];
                        if (window.app.selectedLayerIds && window.app.selectedLayerIds.size > 1) {
                            window.app.selectedLayerIds.forEach(id => {
                                if (id === primary.id) return;
                                const l = window.app.project.layers.find(x => x.id === id);
                                if (!l || window.app._layerLocked(l)) return;
                                if (peerCanvasId(l) === targetCanvas.id) return; // already there
                                if (isShowMode) {
                                    movedIds.push(id);
                                } else if (peerCanvasId(l) === primaryCanvasId) {
                                    movedIds.push(id);
                                }
                            });
                        }
                        // A member of a wall with a locked member does not
                        // leave it for another processor canvas
                        // (_canvasMovePlan): it goes back where it started,
                        // and the locked member is named - unless this drag
                        // has named it already (one error per gesture).
                        if (!isShowMode && mode === 'move' && movedIds.length
                                && typeof window.app._canvasMovePlan === 'function') {
                            const plan = window.app._canvasMovePlan(movedIds, targetCanvas.id);
                            if (plan.ids.length !== movedIds.length) {
                                const keep = new Set(plan.ids);
                                movedIds.filter(id => !keep.has(id)).forEach(id => {
                                    const item = movable.find(it => it.id === id);
                                    const l = window.app.project.layers.find(x => x.id === id);
                                    if (!item || !l) return;
                                    l.offset_x = item.startX;
                                    l.offset_y = item.startY;
                                    if (item.showLinkedX) l.showOffsetX = item.startX;
                                    if (item.showLinkedY) l.showOffsetY = item.startY;
                                    const startMap = new Map((item.panelStarts || []).map(p => [p.id, p]));
                                    (l.panels || []).forEach(panel => {
                                        const start = startMap.get(panel.id);
                                        if (!start) return;
                                        panel.x = start.x;
                                        panel.y = start.y;
                                    });
                                });
                                movedIds.splice(0, movedIds.length, ...plan.ids);
                                crossRefused = true;
                            }
                            const said = this._lockedDragSaid || new Set();
                            if (plan.locked.some(l => !said.has(l.id))) {
                                window.app._showLockedError(plan.locked);
                            }
                        }
                        if (movedIds.length === 0) {
                            // Nothing unlocked crosses: the within-canvas
                            // save below records the drag as it stands.
                        } else if (isShowMode) {
                            // Show Look drag: persist the freshly-dragged
                            // showOffsetX/Y first (no saveState on this PUT
                            //, the moveLayerShowCanvas .then() will snapshot
                            // post-everything state), then PUT show_canvas_id
                            // so canvas_id, offset_x/y, panels stay put.
                            // Duplicate is not supported here (mode is
                            // forced to 'move') since show-canvas reassign
                            // isn't a clone op.
                            //
                            // v0.8.5 fix: showOffsetX/Y are stored CANVAS-
                            // RELATIVE (renderer adds canvas.workspace_x/y to
                            // them). When we swap the layer's effective show
                            // canvas, we MUST compensate the offsets by
                            // (oldCanvas.workspace - newCanvas.workspace) or
                            // the layer visually JUMPS to a wrong spot
                            // because (newCanvas.workspace + sameOffset) !=
                            // (oldCanvas.workspace + sameOffset). Without
                            // this, dragging a c2 screen into c1's area
                            // looked like the layer was still in c2's space
                            // (or even way off-screen).
                            // v0.8.5.3: compensation must use the SHOW-LOOK
                            // workspace of each canvas (the one the layer is
                            // actually rendered against in this view).
                            // v0.8.6.3: each moved layer might come from a
                            // different source canvas (when the user has a
                            // multi-canvas selection), so compute per-layer
                            // compensation rather than reusing the primary's
                            // source delta for everyone.
                            const _ws2 = this._canvasWorkspace(targetCanvas);
                            const _canvasById = {};
                            (window.app.project.canvases || []).forEach(c => {
                                if (c && c.id) _canvasById[c.id] = c;
                            });
                            movedIds.forEach(id => {
                                const l = window.app.project.layers.find(x => x.id === id);
                                if (!l) return;
                                const srcCid = peerCanvasId(l);
                                const srcCanvas = _canvasById[srcCid];
                                if (!srcCanvas) return;
                                const _ws1 = this._canvasWorkspace(srcCanvas);
                                l.showOffsetX = (Number(l.showOffsetX) || 0) + (_ws1.wx - _ws2.wx);
                                l.showOffsetY = (Number(l.showOffsetY) || 0) + (_ws1.wy - _ws2.wy);
                                // on another Show Look canvas: set on its own
                                l.showLookMoved = true;
                            });
                            const toUpdate = window.app.getSelectedLayers
                                ? window.app.getSelectedLayers()
                                : [window.app.currentLayer];
                            window.app.updateLayers(toUpdate, false);
                            if (movedIds.length > 1 && typeof window.app.moveLayersShowCanvas === 'function') {
                                window.app.moveLayersShowCanvas(movedIds, targetCanvas.id);
                            } else if (movedIds.length === 1 && typeof window.app.moveLayerShowCanvas === 'function') {
                                window.app.moveLayerShowCanvas(movedIds[0], targetCanvas.id);
                            }
                            crossCanvasHandled = true;
                        } else {
                            // Pixel Map drag: full processor reparent
                            // (resets offset_x/y, rebuilds panel geometry
                            // at the new canvas's origin).
                            if (movedIds.length > 1 && typeof window.app.moveLayersCrossCanvas === 'function') {
                                window.app.moveLayersCrossCanvas(movedIds, targetCanvas.id, mode);
                                crossCanvasHandled = true;
                            } else if (movedIds.length === 1 && typeof window.app.moveLayerCrossCanvas === 'function') {
                                window.app.moveLayerCrossCanvas(movedIds[0], targetCanvas.id, mode);
                                crossCanvasHandled = true;
                            }
                        }
                    }
                }

                // A refused crossing put its screens back: when nothing is
                // left moved, there is nothing to save and no undo step.
                if (!crossCanvasHandled && crossRefused) {
                    const stillMoved = movable.some(item => {
                        const l = window.app.project.layers.find(x => x.id === item.id);
                        if (!l || window.app._layerLocked(l)) return false;
                        return showMode
                            ? (l.showOffsetX !== item.startX || l.showOffsetY !== item.startY)
                            : (l.offset_x !== item.startX || l.offset_y !== item.startY);
                    });
                    if (!stillMoved) {
                        crossCanvasHandled = true;
                        if (window.app.loadLayerToInputs) window.app.loadLayerToInputs();
                        this.render();
                    }
                }

                if (!crossCanvasHandled) {
                    // The PUT first, then the snapshot: updateLayers holds a
                    // Brompton processor's canvas (_canvasGuardEdit), and a
                    // refused drag snaps back there - the snapshot taken
                    // after it then records nothing.
                    const toUpdate = window.app.getSelectedLayers ? window.app.getSelectedLayers() : [window.app.currentLayer];
                    window.app.updateLayers(toUpdate, false);
                    // Snapshot POST-drag state so one Cmd+Z reverts this drag.
                    if (typeof window.app.saveState === 'function') {
                        window.app.saveState(this.dragLayerMode === 'show' ? 'Move Layers (Show Look)' : 'Move Layers');
                    }
                }
                this.dragLayerMode = null;
            }
        } else if (this.isDraggingScreenName) {
            this.isDraggingScreenName = false;
            // Persist and snapshot ONLY if the label actually moved
            if (window.app && window.app.currentLayer) {
                const layer = window.app.currentLayer;
                let currentOffsetX = 0;
                let currentOffsetY = 0;

                if (this.viewMode === 'pixel-map') {
                    currentOffsetX = layer.screenNameOffsetXPixelMap || 0;
                    currentOffsetY = layer.screenNameOffsetYPixelMap || 0;
                } else if (this.viewMode === 'cabinet-id') {
                    currentOffsetX = layer.screenNameOffsetXCabinet || 0;
                    currentOffsetY = layer.screenNameOffsetYCabinet || 0;
                } else if (this.viewMode === 'data-flow') {
                    currentOffsetX = layer.screenNameOffsetXDataFlow || 0;
                    currentOffsetY = layer.screenNameOffsetYDataFlow || 0;
                } else if (this.viewMode === 'power') {
                    currentOffsetX = layer.screenNameOffsetXPower || 0;
                    currentOffsetY = layer.screenNameOffsetYPower || 0;
                } else if (this.viewMode === 'rigging') {
                    currentOffsetX = layer.screenNameOffsetXRigging || 0;
                    currentOffsetY = layer.screenNameOffsetYRigging || 0;
                } else if (this.viewMode === 'show-look') {
                    currentOffsetX = layer.screenNameOffsetXShowLook || 0;
                    currentOffsetY = layer.screenNameOffsetYShowLook || 0;
                }

                const _nameF = this._screenNameOffsetFields();
                const moved = this._nameDropped(layer, _nameF)
                    || currentOffsetX !== this._nameDragStored.x || currentOffsetY !== this._nameDragStored.y;
                if (moved && typeof window.app.saveState === 'function') {
                    window.app.saveState('Move Screen Name');
                    // Undo audit: the group-headline drag below persists to
                    // the server; this drag only wrote localStorage, so the
                    // moved label lived on the client until some unrelated
                    // updateLayers carried it up. The offsets are on the
                    // layer-PUT allow-list; send them the same way.
                    if (typeof window.app.updateLayers === 'function') {
                        window.app.updateLayers([layer], false);
                    }
                }
                window.app.saveClientSideProperties();
            }
            this.render();
        } else if (this.isDraggingGroupName) {
            this.isDraggingGroupName = false;
            const group = this._dragGroupNameGroup;
            this._dragGroupNameGroup = null;
            // Persist and snapshot ONLY if the headline actually moved. The
            // offsets live on the group, which rides the project itself, so
            // persistence is a project save rather than a layer PUT.
            if (group && window.app) {
                const f = this._screenNameOffsetFields();
                const moved = this._nameDropped(group, f)
                    || (group[f.x] || 0) !== this._nameDragStored.x
                    || (group[f.y] || 0) !== this._nameDragStored.y;
                if (moved && typeof window.app.saveState === 'function') {
                    window.app.saveState('Move Group Name');
                }
                if (typeof window.app.saveProject === 'function') {
                    window.app.saveProject();
                }
            }
            this.render();
        }
    },
    
    handleWheel(e) {
        e.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        // If horizontal scroll dominates (trackpad swipe), pan instead of zoom
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 1) {
            this.panX -= e.deltaX;
            this.panY -= e.deltaY;
            this.renderView();
            return;
        }

        // Ignore tiny deltaY to avoid accidental zoom during horizontal swipes
        if (Math.abs(e.deltaY) < 1) return;

        // Further reduced sensitivity: 1.025 instead of 1.05 (50% less again)
        const zoomFactor = e.deltaY < 0 ? 1.025 : 0.975;
        const newZoom = Math.max(0.01, Math.min(500.0, this.zoom * zoomFactor));  // Max 50000% for pixel-level zoom
        const worldX = (mouseX - this.panX) / this.zoom;
        const worldY = (mouseY - this.panY) / this.zoom;
        this.zoom = newZoom;
        this.panX = mouseX - worldX * this.zoom;
        this.panY = mouseY - worldY * this.zoom;
        document.getElementById('zoom-level').value = `${this._zoomToPercent(this.zoom)}%`;
        this.renderView();
    },

    // Custom on the Header/Footer tab: the see-through bar a click would
    // drop, under the mouse (canvas-rigging _drawRiggingGhost). No
    // arguments take it away. True when the mouse is over a wall's bar edge.
    _riggingHover(mouseX, mouseY) {
        const app = window.app;
        if (!app) return false;
        let ghost = null;
        let over = false;
        if (mouseX != null && app._riggingToolNow() === 'custom' && !this._riggingDrag) {
            const z = this.riggingZoneAt(mouseX, mouseY);
            over = !!z;
            if (z && z.kind !== 'both') {
                const size = app.riggingCustomSize();
                const layer = app.project && app.project.layers.find(l => l.id === z.layerId);
                const row = layer && typeof app.riggingRow === 'function' ? app.riggingRow(layer, z.kind) : null;
                const panel = z.offset + z.panel;
                // off the wall's edge (a group's member standing over
                // another): a press there lays nothing, so no ghost
                if (row && typeof app.riggingOnEdge === 'function' && !app.riggingOnEdge(row, layer, panel)) {
                    // nothing to drop here
                } else if (row && ((row.spots || []).length || (row.bends || []).length)) {
                    // Around a corner: its own piece on its panels, a bar
                    // stopped at it, or at a bend, beside them (app-rigging
                    // riggingCustomLay).
                    const lay = app.riggingCustomLay(row, panel, panel, size);
                    const spot = lay.spots[0];
                    if (spot) ghost = { layerId: z.layerId, rowKey: z.rowKey, start: spot.start, size: spot.size, corner: spot.at };
                    else if (lay.adds[0]) ghost = { layerId: z.layerId, rowKey: z.rowKey, start: lay.adds[0].start, size };
                } else {
                    const bar = RiggingMath.barsForClick(panel, size, z.rowWidth)[0];
                    if (bar) ghost = { layerId: z.layerId, rowKey: z.rowKey, start: bar.start, size };
                }
            }
        }
        const was = app._riggingGhost;
        const same = (!was && !ghost) || (was && ghost && was.layerId === ghost.layerId
            && was.rowKey === ghost.rowKey && was.start === ghost.start && was.size === ghost.size
            && was.corner === ghost.corner);
        app._riggingGhost = ghost;
        if (!same) this.render();
        return over;
    },

    handleContextMenu(e) {
        e.preventDefault();
        e.stopPropagation();
        if (!window.app) return;
        // Nothing to offer over the stand-in nobody sees (owner,
        // 2026-12-01; app-start-page.js _standInOutOfView).
        if (typeof window.app._standInOutOfView === 'function' && window.app._standInOutOfView()) return;
        // IDM Locator: a right-click on a marked module clears the mark
        // (app-idm-locator.js _idmContextClear); anywhere else the menu.
        if (this.viewMode === 'idm' && typeof window.app._idmContextClear === 'function') {
            const rect = this.canvas.getBoundingClientRect();
            const worldY = ((e.clientY - rect.top) - this.panY) / this.zoom;
            const worldX = this._unmirrorWorldX(((e.clientX - rect.left) - this.panX) / this.zoom, worldY);
            if (window.app._idmContextClear(worldX, worldY)) {
                if (typeof window.app.hideContextMenu === 'function') window.app.hideContextMenu();
                return;
            }
        }
        // In Pixel Map view: if right-click lands on a panel of currentLayer
        // and the panel is not already in the selection, treat it as a
        // single-panel selection so the menu actions target it.
        // In the views where screens can be moved, right-clicking a screen that
        // isn't part of the current selection targets that screen, so "Center
        // on Canvas" acts on what the user actually pointed at.
        if (['pixel-map', 'show-look'].includes(this.viewMode)) {
            const rect = this.canvas.getBoundingClientRect();
            const worldY = ((e.clientY - rect.top) - this.panY) / this.zoom;
            const worldX = this._unmirrorWorldX(((e.clientX - rect.left) - this.panX) / this.zoom, worldY);
            const hit = this.getLayerAt(worldX, worldY);
            // selectedLayerIds is a Set — use .has(), not Array.includes()
            // (which threw a TypeError here and aborted the handler).
            const selectedIds = window.app.selectedLayerIds;
            const alreadySelected = selectedIds
                && (typeof selectedIds.has === 'function'
                    ? selectedIds.has(hit && hit.id)
                    : Array.from(selectedIds).includes(hit && hit.id));
            if (hit && !alreadySelected) {
                this._selectLayerFromCanvas(hit);
            } else if (hit) {
                // The member picked alone in the Screens list: the menu acts
                // on the whole group, as a left click would (2026-11-12).
                this._endListPickOnCabinet(hit);
            }
        }
        if (this.viewMode === 'pixel-map' && window.app.currentLayer) {
            const rect = this.canvas.getBoundingClientRect();
            const worldY = ((e.clientY - rect.top) - this.panY) / this.zoom;
            const worldX = this._unmirrorWorldX(((e.clientX - rect.left) - this.panX) / this.zoom, worldY);
            const clicked = this.getPanelAt(worldX, worldY);
            // Right-click works on hidden panels too, the menu shows
            // "Restore From Blank" so they can be brought back. Any screen
            // in the Pixel Map scope (1.5); a locked one is left out of the
            // selection, so the menu's cabinet items do not offer to change it.
            const clickedLayer = clicked
                ? (window.app.project.layers.find(l => l.id === clicked.layerId) || null)
                : null;
            if (clickedLayer && !window.app._layerLocked(clickedLayer)
                    && (clickedLayer.id === window.app.currentLayer.id
                        || window.app.isPixelMapScopeLayer(clickedLayer))) {
                const key = window.app.getScopedPanelKey(clickedLayer.id, clicked.panel);
                if (!window.app.pixelMapSelection.has(key)) {
                    window.app.pixelMapSelection.clear();
                    window.app.pixelMapSelection.add(key);
                    window.app.updatePixelMapBulkActionUI();
                    this.render();
                }
            }
        }
        window.app.showContextMenu(e.clientX, e.clientY);
    },
    
    handleKeyDown(e) {
        // Is the person typing? ONE predicate for every shortcut guard in
        // the app - helpers.js isTypingTarget, aliased on window for this
        // classic script. It used to be an inline `tagName === 'INPUT'`
        // here, which counted a focused CHECKBOX as typing and swallowed
        // Cmd+J after a check of #power-custom-toggle (end-to-end pass,
        // 2026-09-23). The finding and the rule live on the predicate.
        let isTyping = window.isTypingTarget(document.activeElement);
        // Is this press the action's key? Every key below is the person's,
        // set in Preferences > Controls (app-controls.js controlMatches);
        // shipped, each is the key named in its comment.
        const ctl = (id) => !!(window.app && typeof window.app.controlMatches === 'function'
            && window.app.controlMatches(e, id));

        // The start page or the startup picker is up over the stand-in
        // screen: no shortcut reaches the show behind it (a paste, a
        // delete, a nudge, an undo), so the stand-in never becomes a real
        // screen from here (owner, 2026-11-17). The dialogs' own keys
        // (Esc, Enter in their fields) are theirs. The same from the
        // project's first read, before the start page is up: the stand-in
        // is not shown (owner, 2026-12-01; _standInOutOfView), and a
        // Delete there took out a screen nobody could see.
        if (window.app && typeof window.app.startupQuestionOpen === 'function'
                && window.app.startupQuestionOpen()) return;
        if (window.app && typeof window.app._standInOutOfView === 'function'
                && window.app._standInOutOfView()) return;

        // A dialog, panel or menu is up: its Esc closes it and none of the
        // canvas's Esc steps below (picked ports, a redraw, a sweep, the
        // IDM highlight) reacts to the same press (helpers.js
        // escapeLayerOpen).
        if (e.code === 'Escape' && typeof window.escapeLayerOpen === 'function'
                && window.escapeLayerOpen(e)) return;

        // Esc ends an open redraw (one port taken over, or several redrawn
        // as one) even from a field: a box in the side panel clicked while
        // drawing kept the focus, Escape was that field's own and the
        // redraw could not be left (QA, 1.6.0). The field lets go first,
        // its blur committing it as a click elsewhere would; a field whose
        // own Esc handler took the key (preventDefault) keeps it.
        if (e.code === 'Escape' && isTyping && !e.defaultPrevented && window.app
                && (window.app._mergeRedraw || window.app._overrideEditing)) {
            const el = document.activeElement;
            if (el && typeof el.blur === 'function') el.blur();
            isTyping = window.isTypingTarget(document.activeElement);
        }

        // A focused slider or radio answers the arrow keys itself (a range
        // steps, a radio group moves), so the custom-mode draw yields to
        // it; every other shortcut still fires with one focused.
        const arrowsOwned = (() => {
            const el = document.activeElement;
            if (!el || el.tagName !== 'INPUT') return false;
            const type = String(el.type || '').toLowerCase();
            return type === 'range' || type === 'radio';
        })();

        // IDM Locator: the arrows move the live highlight (Shift a cabinet),
        // Esc ends a drag or clears the highlight, Delete and Backspace
        // clear the highlighted module's mark and never reach the screen
        // delete below (app-idm-locator.js _idmKeyDown). Space is never taken here: it goes on to arm the
        // pan below, and a tap marks the highlighted module on its release
        // (handleKeyUp).
        if (this.viewMode === 'idm' && !isTyping && window.app
                && typeof window.app._idmKeyDown === 'function' && window.app._idmKeyDown(e)) {
            e.preventDefault();
            return;
        }

        // On the Fiber Plan no key works on a screen: the one picked on
        // another tab shows nowhere there, and an arrow drew its next
        // cabinet, Duplicate copied it. Duplicate, Copy and Paste are the
        // fibers' (app-fiber-plan.js _fpEdit).
        const onPlan = this.viewMode === 'fiber-plan';
        if (!isTyping && !arrowsOwned && !onPlan && window.app && window.app.handleCustomArrowKey(e)) {
            e.preventDefault();
            return;
        }

        // Several ports being redrawn as one (app-merge-runs.js): Esc puts
        // every port back as it was, Enter keeps the drawing. Ahead of the
        // single redraw's Esc below, which keeps the drawing instead.
        if (!isTyping && window.app && window.app._mergeRedraw
                && !e.altKey && !e.metaKey && !e.ctrlKey
                && (e.code === 'Escape' || e.code === 'Enter' || e.code === 'NumpadEnter')) {
            e.preventDefault();
            if (e.code === 'Escape') {
                window.app.cancelMergeRedraw(window.app._mergeRedrawBackText());
            } else {
                window.app.finishMergeRedraw();
            }
            return;
        }
        // Esc drops the picked data ports - unless it is closing the
        // right-click menu that was about to deal them.
        const menuEl = document.getElementById('context-menu');
        const menuOpen = !!(menuEl && menuEl.style.display === 'block');
        if (e.code === 'Escape' && !isTyping && menuOpen && window.app && window.app._portPicks) {
            e.preventDefault();
            window.app.hideContextMenu();
            return;
        }
        if (e.code === 'Escape' && !isTyping && !menuOpen && window.app && window.app._portPicks) {
            e.preventDefault();
            // a Data sweep still under way goes with them, or its next
            // move would pick them all over again
            if (this._sweepPending && this._sweepPending.kind === 'data') this._sweepPending = null;
            window.app.clearPortPicks();
            return;
        }

        // Enter on a number a Clear left (app-clear-runs.js): that circuit or
        // port ends and the next cleared number opens for drawing.
        if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !isTyping && !menuOpen
                && window.app && window.app._overrideEditing
                && typeof window.app.clearedRunEnter === 'function' && window.app.clearedRunEnter()) {
            e.preventDefault();
            return;
        }

        // Esc closes an open per-run override edit (the override and its path
        // stay - only the editing session ends). Checked ahead of everything
        // else so a stray Esc cannot fall through to some other consumer while
        // an edit is open.
        if (e.code === 'Escape' && !isTyping && window.app && window.app._overrideEditing) {
            e.preventDefault();
            window.app.endOverrideEdit();
            return;
        }

        // Esc drops the sweep selection (and any half-armed sweep) - the
        // same escape every transient selection answers to.
        if (e.code === 'Escape' && !isTyping && window.app
                && (window.app._sweepSelection || this._sweepPending)) {
            e.preventDefault();
            window.app._sweepSelection = null;
            this._sweepPending = null;
            this._removeSweepHud();
            this.render();
            return;
        }

        // Holding Alt lights the run under the cursor for the override
        // gesture; recompute at the last known cursor position so the
        // highlight appears without waiting for the mouse to move.
        // preventDefault keeps the key from focusing the browser menu bar.
        if (e.key === 'Alt' && !isTyping
                && (this.viewMode === 'data-flow' || this.viewMode === 'power')) {
            e.preventDefault();
            this._overrideHoverFromClient(true);
        }

        // Space - only prevent default and pan if NOT typing, and not
        // when a control that Space ACTIVATES holds focus: a focused
        // checkbox or radio is not typing (the shortcuts above fire past
        // it), but Space is how the keyboard toggles it, and the
        // preventDefault here would swallow that toggle. An INPUT that is
        // not typing is exactly such a control (2026-09-23).
        const spaceOwner = document.activeElement
            && document.activeElement.tagName === 'INPUT';
        if (e.code === 'Space' && !isTyping && !spaceOwner) {
            e.preventDefault();
            this.spacePressed = true;
            if (!this.isDragging) this.canvas.style.cursor = 'grab';
        }
        
        // Delete and Backspace (Matt, 2026-11-08): Pixel Map is the only
        // tab where the key deletes a screen, so a stray key never costs
        // one. On Header/Footer it takes off the picked bar, or with none
        // picked the selected screens' bars (app-rigging.js
        // riggingDeleteKey); the IDM Locator clears its mark before this is
        // reached (app-idm-locator.js _idmKeyDown); every other tab, 3D
        // included, does nothing. The Screens list's right-click Delete
        // Screen works on every tab. A focused field is never reached here,
        // so it keeps its own keys. The keys are the person's: Delete
        // Screen (Pixel Map) and Take Off Bars (Header/Footer), shipped as
        // Delete and Backspace.
        //
        // On Pixel Map a delete clears the selection the moment it starts,
        // so a press while one is landing goes through too:
        // deleteCurrentLayer holds it for when it lands.
        if (!isTyping) {
            const deleteKey = e.code === 'Delete' || e.code === 'Backspace';
            if (this.viewMode === 'pixel-map') {
                if (ctl('deleteScreen') && window.app
                        && (window.app.currentLayer || window.app.deletionInProgress)) {
                    e.preventDefault();
                    window.app.deleteCurrentLayer();
                }
            } else if (this.viewMode === 'rigging' && ctl('removeBars')) {
                e.preventDefault();
                if (window.app && !e.repeat) window.app.riggingDeleteKey();
            } else if (deleteKey) {
                e.preventDefault();
            }
        }
        
        // Cmd/Ctrl+Z - Undo (works everywhere, a field included - but a
        // key set with no Cmd, Ctrl or Alt is typing there, so not then)
        const commandKey = e.ctrlKey || e.metaKey || e.altKey;
        if (ctl('undo') && (commandKey || !isTyping)) {
            if (e.repeat) return;
            e.preventDefault();
            // Undo audit: an undo fired mid-gesture was silently reverted -
            // the next mousemove re-derived positions from offsets captured
            // at mousedown against the pre-undo project, and the eventual
            // mouseup's snapshot truncated the redo stack. Commit whatever is
            // held through the normal finalizer first, so Ctrl+Z steps back
            // over the gesture the user was making - the same rule the
            // debounced-save flush inside undo() applies to typed edits.
            this._releaseTransientInput();
            if (window.app) window.app.undo();
        }

        // Cmd/Ctrl+Shift+Z - Redo (works everywhere, as Undo above)
        if (ctl('redo') && (commandKey || !isTyping)) {
            if (e.repeat) return;
            e.preventDefault();
            // Same mid-gesture commit as undo above.
            this._releaseTransientInput();
            if (window.app) window.app.redo();
        }
        
        // Cmd/Ctrl+C - Copy (only if NOT typing in a text field)
        if (ctl('copy') && !isTyping) {
            e.preventDefault();
            if (window.app && !window.app._fpEdit('copy', e.repeat)) window.app.copyLayer();
        }
        
        // Cmd/Ctrl+V - Paste (only if NOT typing in a text field)
        if (ctl('paste') && !isTyping) {
            e.preventDefault();
            if (window.app && !window.app._fpEdit('paste', e.repeat)) window.app.pasteLayer();
        }
        
        // Cmd/Ctrl+J - Duplicate (standard)
        if (ctl('duplicate') && !isTyping) {
            e.preventDefault();
            // every selected screen, not just the current one
            if (window.app && !window.app._fpEdit('duplicate', e.repeat) && window.app.currentLayer) {
                window.app.duplicateSelection();
            }
        }

        // Cmd/Ctrl+, - Preferences
        if (ctl('preferences') && !isTyping) {
            e.preventDefault();
            if (window.app) {
                window.app.openPreferencesModal();
            }
        }

        // Tab / Shift+Tab - next / previous custom PORT in Data Flow, custom
        // CIRCUIT in Power.
        //
        // These two used to inline their own copy of the step, testing
        // isCustomFlow FIRST with no view check - and isCustomFlow is a pure
        // layer-state predicate (flowPattern === 'custom'), not a view test.
        // So on a screen that had BOTH a custom data pattern and custom power
        // - which every screen in a group has, because the flow pattern is
        // shared across members - Tab in POWER view took the data branch and
        // silently advanced the DATA port. The circuit never moved, so the key
        // looked dead. Data flow worked, which is exactly why it went unseen:
        // there the first branch IS the right one. Same defect the drag-select
        // handler above carries a comment about; this copy was missed.
        //
        // Routed through stepCustomPort now, so there is ONE implementation
        // shared with the on-screen Next/Prev buttons. It checks the VIEW as
        // well as the pattern, and it PUTs the new index to the server -
        // which this handler also never did, so a Tab'd index was lost on the
        // next reload even when it moved the right one.
        //
        // A focused BUTTON owns Tab too. The Next/Prev buttons keep keyboard
        // focus after a mouse click, and this document-level handler used
        // to step AGAIN on the Tab that followed - so "click Next, press
        // Tab" skipped a circuit number, which is how a brand-new show
        // ended up drawn 1-4, 6-23 (user, 2026-09-03). Tab from a focused
        // control moves focus, as the browser intends; the shortcut is for
        // the canvas. (Not folded into isTyping: the arrow keys must keep
        // drawing after a Next click.)
        const onControl = document.activeElement
            && document.activeElement.tagName === 'BUTTON';
        // The person's keys for the step (Preferences > Controls): Next /
        // Previous Port on Data, Next / Previous Circuit on Power, shipped
        // as Tab / Shift+Tab and ] / [. A focused button keeps Tab whatever
        // it is bound to. ] and [ once had a block of their own that moved
        // the index inline with no save, so a reload or any other edit's
        // PUT snapped it back; they ride this one call now, and
        // stepCustomPort does the step, the save, the localStorage write
        // and the PUT.
        const stepIds = this.viewMode === 'data-flow' ? ['nextPort', 'prevPort']
            : (this.viewMode === 'power' ? ['nextCircuit', 'prevCircuit'] : null);
        const stepBy = !stepIds ? 0 : (ctl(stepIds[0]) ? 1 : (ctl(stepIds[1]) ? -1 : 0));
        if (stepBy && !isTyping && !(e.code === 'Tab' && onControl)
                && window.app && window.app.currentLayer) {
            const layer = window.app.currentLayer;
            const handled =
                (this.viewMode === 'data-flow' && window.app.isCustomFlowEditing(layer))
                || (this.viewMode === 'power' && window.app.isCustomPowerEditing(layer));
            if (handled) {
                e.preventDefault();
                window.app.stepCustomPort(stepBy);
            }
        }

        // Cmd/Ctrl+Shift+1 - Fit to view
        if (ctl('fitToView') && !isTyping) {
            e.preventDefault();
            this.fitToView(true);
        }

        // Cmd/Ctrl+Shift+2 - Zoom to selection (actual size 1:1)
        if (ctl('zoomToSelection') && !isTyping) {
            e.preventDefault();
            this.zoomActual();
        }

        // Cmd/Ctrl+Shift+' - Toggle snap (standard: Snap to Grid)
        if (ctl('toggleSnap') && !isTyping) {
            e.preventDefault();
            this.magneticSnap = !this.magneticSnap;
            const snapCheckbox = document.getElementById('magnetic-snap');
            if (snapCheckbox) snapCheckbox.checked = this.magneticSnap;
        }
    },

    // An Alt+press on the canvas (the take-over click, the sweep) calls
    // preventDefault, and that also keeps the browser from moving focus
    // off the field that had it - which a plain press on the canvas does.
    // A select or text box left focused there made Escape that field's
    // own (isTypingTarget), so it could not end the redraw or drop the
    // sweep (owner, 2026-10-30: "when I use alt + click to redraw we need
    // a way to deselect like the escape key"). The press lets go of the
    // field the way any other press on the canvas does; its blur commits
    // the field as a click elsewhere would.
    _altPressReleasesField() {
        const el = document.activeElement;
        if (el && el !== document.body && window.isTypingTarget(el)
                && typeof el.blur === 'function') {
            el.blur();
        }
    },

    handleKeyUp(e) {
        if (e.code === 'Space') {
            this.spacePressed = false;
            if (!this.isDragging) this.canvas.style.cursor = 'default';
            // IDM Locator: a Space tap (no drag, let go at once) marks the
            // highlighted module (app-idm-locator.js _idmSpaceUp).
            if (this.viewMode === 'idm' && window.app && typeof window.app._idmSpaceUp === 'function') {
                if (window.app._idmSpaceUp()) e.preventDefault();
            }
        }
        if (e.key === 'Alt') {
            this._overrideHoverFromClient(false);
        }
    },

    // The run-under-cursor highlight, recomputed from the last known mouse
    // position - for the moment Alt goes down or up without the mouse moving.
    // Same client-to-world walk handleMouseMove makes, mirror included.
    _overrideHoverFromClient(active) {
        if (!window.app || typeof window.app.updateOverrideHover !== 'function') return;
        if (this.viewMode !== 'data-flow' && this.viewMode !== 'power') {
            window.app.updateOverrideHover(false, 0, 0);
            return;
        }
        const rect = this.canvas.getBoundingClientRect();
        const worldY = (((this._lastClientY || 0) - rect.top) - this.panY) / this.zoom;
        const worldX = this._unmirrorWorldX(
            (((this._lastClientX || 0) - rect.left) - this.panX) / this.zoom, worldY);
        window.app.updateOverrideHover(active, worldX, worldY);
    },

    // Focus loss eats the release events that end whatever is held right
    // now: cmd-tab with space down delivers the keyup to the other app, and
    // a mouse button let go over another window is never reported here
    // either. Without this, spacePressed (and any armed drag) stayed
    // latched until the user rediscovered the magic unstick tap. Called on
    // window blur and on tab-hide. Held-key state is dropped outright;
    // an in-flight drag is pushed through the normal mouseup finalizer at
    // the last known cursor position, because layer/canvas drags mutate
    // offsets live during mousemove and just clearing the flag would strand
    // those moves unpersisted with no undo snapshot.
    _releaseTransientInput() {
        this.spacePressed = false;
        // A Space held when the focus went is no IDM Locator tap.
        if (window.app && typeof window.app._idmSpacePan === 'function') window.app._idmSpacePan();
        // A Shift+press picking data ports whose release went elsewhere
        // picks nothing.
        if (this._portPickPending) {
            this._portPickPending = null;
            this.render();
        }
        // The Alt keyup goes with the focus too, so the run highlight would
        // otherwise stay lit until the next mouse move.
        if (window.app && window.app._overrideHover
                && typeof window.app.updateOverrideHover === 'function') {
            window.app.updateOverrideHover(false, 0, 0);
        }
        const armed = this.isDragging || this.isDraggingLayer
            || this.isDraggingScreenName || this.isDraggingGroupName
            || this.isDraggingLabelBlock || this._labelDrag
            || this.isDraggingCanvas || this.isAltPainting || this.isIdmPainting
            || this.isSelectingPanels || this.isSelectingPixelMapPanels
            || this.isSelectingLayers
            || this.selectionRect || this.layerSelectionRect;
        if (armed) {
            this.handleMouseUp({
                button: 0,
                clientX: this._lastClientX || 0,
                clientY: this._lastClientY || 0,
                shiftKey: false,
                altKey: false,
                metaKey: false,
                ctrlKey: false
            });
        }
        this.canvas.style.cursor = 'default';
    },

    // A drag of a screen's name (or a group's headline) starts, stored at
    // (x, y). It moves from where the name is drawn: one at its automatic
    // place may stand a step off the circuits' writing (`rect.step`,
    // canvas-labels.js _nameStep), and would jump back by it otherwise.
    _nameDragFrom(rect, x, y) {
        const step = rect && rect.viewMode === this.viewMode && rect.step ? rect.step : null;
        this._nameDragStored = { x, y };
        this._nameDragStepped = !!step;
        this._nameDragMoved = false;
        this.screenNameStartOffset = { x: x + (step ? step.x : 0), y: y + (step ? step.y : 0) };
    },

    // ...and ends. A name that had stepped aside, dropped on the very middle
    // of its wall, is stored a hair off it: somebody put it there, so it
    // stays there with the tags over it, where no offset at all is the
    // automatic place (Reset position gives that back). True where it did.
    _nameDropped(owner, f) {
        const moved = this._nameDragMoved;
        this._nameDragMoved = false;
        if (!moved || !this._nameDragStepped || owner[f.x] || owner[f.y]) return false;
        owner[f.x] = NAME_HELD;
        return true;
    },

    // Is this point on the current screen's name label in this view? The
    // label is grabbed by a plain press and by Shift+press alike.
    _pressOnScreenName(worldX, worldY) {
        const layer = window.app && window.app.currentLayer;
        const r = layer && layer._screenNameHitRect;
        return !!(r && r.viewMode === this.viewMode
            && worldX >= r.x1 && worldX <= r.x2
            && worldY >= r.y1 && worldY <= r.y2);
    },

    // Has the press moved past the click threshold? 4 screen pixels from
    // where it came down - the dock drag engine's threshold - whatever the
    // zoom. Inside it the press is still a click.
    _pressPastClick(e) {
        if (!e || this._pressClientX === undefined || this._pressClientX === null) return false;
        return Math.hypot((e.clientX || 0) - this._pressClientX,
                          (e.clientY || 0) - this._pressClientY) > 4;
    },

    // A press that would drag a locked screen (or its name label): nothing
    // moves, and the error waits for the press to become a drag - a click
    // that only picks the screen is not a change and says nothing. Said
    // once per gesture (handleMouseMove clears it), never per move.
    _armLockedDrag(layers, e) {
        const locked = (layers || []).filter(l => l && window.app._layerLocked(l));
        if (locked.length === 0) return;
        this._lockedDragPending = { layers: locked };
        if (e && (this._pressClientX === undefined || this._pressClientX === null)) {
            this._pressClientX = e.clientX;
            this._pressClientY = e.clientY;
        }
    },

    // ---- the label blocks ---------------------------------------------
    //
    // Besides its name, a screen's label has two blocks that drag on their
    // own (owner, 2026-11-27: "move the labels like resolution etc with
    // click and drag, not just screen name"): 'lines', the lines under the
    // name (the sizes and weight on Pixel Map, the size on Show Look, the
    // port or circuit line on Data and Power), and 'info', Pixel Map's info
    // bar. Each keeps its own place on each tab, the way the name does, on
    // the layer whose settings draw the label (_labelBlockOwner), in the
    // same visual space as the name's offset (canvas-labels.js). A block
    // never dragged has no place of its own and follows the name.

    // The offset field pair of `block` ('name', 'lines' or 'info') for
    // `view`, or null where that view draws no such block.
    _labelBlockOffsetFields(block, view = this.viewMode) {
        if (block === 'name') return this._screenNameOffsetFields();
        const tab = { 'pixel-map': 'PixelMap', 'show-look': 'ShowLook',
                      'data-flow': 'DataFlow', 'power': 'Power' }[view];
        if (block === 'lines' && tab) {
            return { x: `labelLinesOffsetX${tab}`, y: `labelLinesOffsetY${tab}` };
        }
        if (block === 'info' && view === 'pixel-map') {
            return { x: 'labelInfoOffsetXPixelMap', y: 'labelInfoOffsetYPixelMap' };
        }
        return null;
    },

    // The layer whose settings draw `layer`'s label blocks: a grouped
    // wall's single label comes from its first member (_groupLabelPlan
    // cfg), unless its Names switch gives every screen its own label.
    _labelBlockOwner(layer) {
        if (!layer) return null;
        const plan = this._groupNameMode(layer) === 'screens' ? null : this._groupLabelPlan(layer);
        return plan ? plan.cfg : layer;
    },

    // The current screen's label block under the point, or null:
    // { block, owner, fields, rect }. The info bar is drawn over the lines,
    // so it is tested first. The rects are what renderLayerLabels drew,
    // in the same workspace frame the name's rect is cached in.
    _labelBlockAt(worldX, worldY) {
        const app = window.app;
        const layer = app && app.currentLayer;
        if (!layer || (layer.type || 'screen') !== 'screen' || layer.visible === false) return null;
        const owner = this._labelBlockOwner(layer);
        if (!owner) return null;
        for (const [block, key] of [['info', '_labelInfoHitRect'], ['lines', '_labelLinesHitRect']]) {
            const r = owner[key];
            const fields = this._labelBlockOffsetFields(block);
            if (fields && r && r.viewMode === this.viewMode
                    && worldX >= r.x1 && worldX <= r.x2 && worldY >= r.y1 && worldY <= r.y2) {
                return { block, owner, fields, rect: r };
            }
        }
        return null;
    },

    // Is the press point on something of the current screen's label that a
    // plain press drags - its name, the group's headline ('both') or one of
    // its blocks? For the hover cursor.
    _labelGrabAt(worldX, worldY) {
        const app = window.app;
        const layer = app && app.currentLayer;
        if (!layer || (layer.type || 'screen') !== 'screen' || layer.visible === false) return false;
        if (this._pressOnScreenName(worldX, worldY)) return true;
        if (this._groupNameMode() === 'both') {
            const plan = this._groupLabelPlan(layer);
            const r = plan && plan.cfg._groupNameHitRect;
            if (r && r.viewMode === this.viewMode
                    && worldX >= r.x1 && worldX <= r.x2 && worldY >= r.y1 && worldY <= r.y2) return true;
        }
        return !!this._labelBlockAt(worldX, worldY);
    },

    // Every label piece of every shown screen under the point, for the
    // right-click Reset position: the top one, or null. { kind ('name',
    // 'headline', 'lines' or 'info'), owner (the layer, or the group for
    // the headline), fields, moved }. A piece is "moved" when it is off its
    // default spot: a name or headline with an offset, a block with a
    // place of its own.
    labelPieceAt(worldX, worldY) {
        const app = window.app;
        const layers = (app && app.project && app.project.layers) || [];
        const inside = (r) => !!(r && r.viewMode === this.viewMode
            && worldX >= r.x1 && worldX <= r.x2 && worldY >= r.y1 && worldY <= r.y2);
        const order = layers.slice().reverse();
        const at = order.indexOf(app.currentLayer);
        if (at > 0) {
            order.splice(at, 1);
            order.unshift(app.currentLayer);
        }
        const nameFields = this._screenNameOffsetFields();
        const nonZero = (o, f) => !!(o && f && ((Number(o[f.x]) || 0) !== 0 || (Number(o[f.y]) || 0) !== 0));
        const ownPlace = (o, f) => !!(o && f && (typeof o[f.x] === 'number' || typeof o[f.y] === 'number'));
        for (const l of order) {
            if (!l || (l.type || 'screen') !== 'screen' || l.visible === false) continue;
            if (inside(l._screenNameHitRect)) {
                return { kind: 'name', owner: l, fields: nameFields, moved: nonZero(l, nameFields) };
            }
            if (inside(l._groupNameHitRect)) {
                const group = this._groupForLayer(l);
                if (group) return { kind: 'headline', owner: group, fields: nameFields, moved: nonZero(group, nameFields) };
            }
            for (const [block, key] of [['info', '_labelInfoHitRect'], ['lines', '_labelLinesHitRect']]) {
                const f = this._labelBlockOffsetFields(block);
                if (f && inside(l[key])) return { kind: block, owner: l, fields: f, moved: ownPlace(l, f) };
            }
        }
        return null;
    },

    // Is the canvas of `layer`'s label drawn mirrored (a Back view)? Offsets
    // are stored in visual space, so a drag there turns its X round.
    _labelDragMirrored(layer) {
        if (!layer || typeof this._effectiveLayerCanvasId !== 'function') return false;
        const cid = this._effectiveLayerCanvasId(layer);
        const arr = window.app && window.app.project && window.app.project.canvases;
        if (!Array.isArray(arr)) return false;
        const c = arr.find(c => c && c.id === cid);
        return !!(c && this._isCanvasMirrored && this._isCanvasMirrored(c));
    },

    // The press on a label block has moved past the click threshold: it is
    // the block's drag. Whatever else the same press armed (a cabinet or
    // screen marquee, a custom-path box) lets go, so nothing under the
    // block is selected or moved. A locked screen refuses with its error,
    // once, and the press does nothing more.
    _labelDragBegin() {
        const d = this._labelDrag;
        this.isSelectingPanels = false;
        this.isSelectingPixelMapPanels = false;
        this.isSelectingLayers = false;
        this.selectionRect = null;
        this.layerSelectionRect = null;
        this._marqueeLive = false;
        this._lockedDragPending = null;
        if (d.locked.length) {
            this._labelDrag = null;
            this._lockedDragSaid = new Set(d.locked.map(l => l.id));
            if (window.app && typeof window.app._showLockedError === 'function') {
                window.app._showLockedError(d.locked);
            }
            return;
        }
        this.isDraggingLabelBlock = true;
        this.canvas.style.cursor = 'move';
    },

    // One move of a block's drag: the same visual-space delta and mirror
    // turn as the name's drag, written to the block's own fields. Snap
    // follows the name's rules (_labelLockSnap): its home spot (its place
    // with the name at home), its own screen's center and edges, and every
    // other label's center column and row.
    _labelDragMove(worldX, worldY) {
        const d = this._labelDrag;
        if (!d) return;
        const dx = worldX - d.startX;
        const dy = worldY - d.startY;
        // Snap on: the label lock (_labelLockSnap), the name's rules. Then
        // in the screen's frame on a turned screen (canvas.js labelStoredDelta)
        const key = d.block === 'info' ? '_labelInfoHitRect' : '_labelLinesHitRect';
        const rect = d.owner[key];
        const mirrored = this._labelDragMirrored(d.owner);
        const t = this._labelLockSnap(d.owner, key, d.start, mirrored, dx, dy);
        const step = this.labelStoredDelta(rect, t.dx, t.dy, mirrored);
        d.owner[d.fields.x] = d.start.x + step.x;
        d.owner[d.fields.y] = d.start.y + step.y;
        this.render();
    },

    // The block let go: one undo step and a save, the way the name's drag
    // ends (saveState after the change, then the layer PUT and the
    // client-side copy). A drag that ended where it began leaves the block
    // as it was, following the name if it did.
    _labelDragEnd(d) {
        const app = window.app;
        this.canvas.style.cursor = 'default';
        if (!d || !app) { this.render(); return; }
        const o = d.owner;
        const moved = o[d.fields.x] !== d.pre.x || o[d.fields.y] !== d.pre.y;
        const same = (Number(o[d.fields.x]) || 0) === d.start.x && (Number(o[d.fields.y]) || 0) === d.start.y;
        if (!moved || same) {
            o[d.fields.x] = d.pre.x;
            o[d.fields.y] = d.pre.y;
            this.render();
            return;
        }
        if (typeof app.saveState === 'function') {
            app.saveState(d.block === 'info' ? 'Move Info Label' : 'Move Size Labels');
        }
        if (typeof app.updateLayers === 'function') app.updateLayers([o], false);
        if (typeof app.saveClientSideProperties === 'function') app.saveClientSideProperties();
        this.render();
    },

    // ---- the label lock --------------------------------------------------
    //
    // Owner, 2026-12-01: "when moving a label with click and drag we should
    // have it magnetic lock with other labels and the snap will control it
    // too. it will be to the center point of course". While a label (a
    // name, a group's headline, the lines under a name or Pixel Map's info
    // bar) is dragged with Snap on, its center locks onto the center column
    // of any other label on the tab, and separately onto the center row of
    // any, wherever its screen is; locked on one, it still slides along the
    // other. It also snaps onto its own screen's center and edges, and onto
    // its own home spot. Each axis takes the closest of everything in
    // reach; on a tie another label wins, so its guide line shows. Snap
    // off: free dragging.
    //
    // Every label is matched at its drawn center (canvas.js
    // labelDrawnCenter: where its ink is, whatever the screen's turn, the
    // "Turn labels with the screen" checkbox and a Back view), read as the eye
    // sees it: a Back view's canvas is turned round (_unmirrorWorldX). The
    // reach is 20 screen pixels, whatever the zoom. A drag moves its label
    // under the pointer (canvas.js labelStoredDelta), so the lock moves the
    // pointer's travel and the caller turns that into the stored place as
    // it always does.

    // The labels on the tab now, each { owner, key, rect, follows }: every
    // piece's hit rect (renderLayerLabels sets one where it draws the piece
    // and clears it where it does not) on the shown screens of the shown
    // canvases. `follows` is the key of the name a block never dragged
    // moves with.
    _labelLockPieces() {
        const app = window.app;
        const layers = (app && app.project && app.project.layers) || [];
        const canvases = (app && app.project && app.project.canvases) || [];
        const out = [];
        const seen = new Set();
        for (const l of layers) {
            if (!l || (l.type || 'screen') !== 'screen' || l.visible === false) continue;
            if (typeof this._effectiveLayerCanvasId === 'function') {
                const cid = this._effectiveLayerCanvasId(l);
                const c = canvases.find(x => x && x.id === cid);
                if (c && c.visible === false) continue;
            }
            for (const key of ['_screenNameHitRect', '_groupNameHitRect', '_labelLinesHitRect', '_labelInfoHitRect']) {
                const rect = l[key];
                if (!rect || rect.viewMode !== this.viewMode || seen.has(rect)) continue;
                seen.add(rect);
                let follows = null;
                const block = key === '_labelLinesHitRect' ? 'lines' : key === '_labelInfoHitRect' ? 'info' : null;
                const f = block ? this._labelBlockOffsetFields(block) : null;
                if (f && typeof l[f.x] !== 'number' && typeof l[f.y] !== 'number') {
                    follows = (this._groupNameMode(l) === 'both' && this._groupLabelPlan(l))
                        ? '_groupNameHitRect' : '_screenNameHitRect';
                }
                out.push({ owner: l, key, rect, follows });
            }
        }
        return out;
    },

    // The screen (or, for a group's one label, the whole wall) a label
    // belongs to, as drawn: { x1, y1, x2, y2 } in workspace coordinates.
    _labelLockScreenBox(owner, key) {
        if (!owner) return null;
        const mode = this._groupNameMode(owner);
        const plan = mode === 'screens' ? null : this._groupLabelPlan(owner);
        // in 'both' a member's own name is its own screen's
        const members = plan && !(key === '_screenNameHitRect' && mode === 'both') ? plan.members : [owner];
        let box = null;
        for (const l of members || []) {
            if (!l) continue;
            const b = this.getLayerFootprintInActiveView(l);
            const ws = this._layerCanvasOffset(l);
            const r = { x1: b.x + ws.wx, y1: b.y + ws.wy, x2: b.x + ws.wx + b.width, y2: b.y + ws.wy + b.height };
            box = box ? { x1: Math.min(box.x1, r.x1), y1: Math.min(box.y1, r.y1),
                          x2: Math.max(box.x2, r.x2), y2: Math.max(box.y2, r.y2) } : r;
        }
        return box;
    },

    // A workspace point as the eye sees it (a Back view's canvas turned
    // round about its middle; the same turn takes it back).
    _labelLockSeen(x, y) {
        return { x: typeof this._unmirrorWorldX === 'function' ? this._unmirrorWorldX(x, y) : x, y };
    },

    // Snap one move of a label's drag. `owner` and `key` name the label as
    // its hit rect does (owner[key]); `start` is the stored offset the drag
    // began from and `mirrored` the drag's own Back view reading, both as
    // the caller hands them to labelStoredDelta; (dx, dy) is the pointer's
    // travel in workspace coordinates. Returns the travel to use. Notes the
    // lines to draw for any lock onto another label (_drawLabelLockGuides).
    _labelLockSnap(owner, key, start, mirrored, dx, dy) {
        this._labelLockGuides = null;
        if (!this.magneticSnap) return { dx, dy };
        let L = this._labelLock;
        if (!L || L.owner !== owner || L.key !== key || L.o0.x !== start.x || L.o0.y !== start.y) {
            // The drag's first move: where the label is drawn now, at `start`.
            this._labelLock = null;
            const rect = owner && owner[key];
            const c0 = rect && rect.viewMode === this.viewMode ? this.labelDrawnCenter(rect) : null;
            if (!c0) return { dx, dy };
            // The stored offset to workspace travel: labelStoredDelta's
            // inverse, read off the turn and mirror the rect was drawn under.
            const ex = this.labelStoredDelta(rect, 1, 0, mirrored);
            const ey = this.labelStoredDelta(rect, 0, 1, mirrored);
            const det = ex.x * ey.y - ey.x * ex.y;
            if (!det) return { dx, dy };
            const toTravel = (sx, sy) => ({ x: (ey.y * sx - ey.x * sy) / det, y: (-ex.y * sx + ex.x * sy) / det });
            const home = toTravel(start.x, start.y);
            // A Back view turns X round: k is the turn's axis (seen = k - x).
            const s0 = this._labelLockSeen(c0.x, c0.y);
            const flip = !!mirrored;
            L = this._labelLock = {
                owner, key, o0: { x: start.x, y: start.y }, c0, flip, k: s0.x + c0.x,
                w: rect.x2 - rect.x1, h: rect.y2 - rect.y1,
                home: { x: c0.x - home.x, y: c0.y - home.y },
                box: this._labelLockScreenBox(owner, key),
            };
        }
        const toSeenX = (x) => (L.flip ? L.k - x : x);
        const cx = toSeenX(L.c0.x + dx);
        const cy = L.c0.y + dy;
        const reach = 20 / Math.max(this.zoom || 1, 0.0001);   // 20 screen pixels
        let bestX = null;
        let bestY = null;
        const tryX = (t, piece) => {
            const d = t - cx;
            if (Math.abs(d) < reach && (!bestX || Math.abs(d) < Math.abs(bestX.d))) bestX = { d, piece };
        };
        const tryY = (t, piece) => {
            const d = t - cy;
            if (Math.abs(d) < reach && (!bestY || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, piece };
        };
        // Every other label on the tab, never itself nor a block that
        // moves with it: first, so a tie goes to the label.
        for (const p of this._labelLockPieces()) {
            if (p.owner === owner && (p.key === key || p.follows === key)) continue;
            const c = this.labelDrawnCenter(p.rect);
            const s = this._labelLockSeen(c.x, c.y);
            tryX(s.x, p);
            tryY(s.y, p);
        }
        // Its own screen: the center, and flush with each edge.
        const b = L.box;
        if (b) {
            const xa = toSeenX(b.x1), xb = toSeenX(b.x2);
            const x1 = Math.min(xa, xb), x2 = Math.max(xa, xb);
            tryX((x1 + x2) / 2, null);
            tryY((b.y1 + b.y2) / 2, null);
            if (x2 - x1 > L.w) { tryX(x1 + L.w / 2, null); tryX(x2 - L.w / 2, null); }
            if (b.y2 - b.y1 > L.h) { tryY(b.y1 + L.h / 2, null); tryY(b.y2 - L.h / 2, null); }
        }
        // Its home spot (no offset of its own).
        tryX(toSeenX(L.home.x), null);
        tryY(L.home.y, null);
        if (!bestX && !bestY) return { dx, dy };
        const guides = [];
        if (bestX && bestX.piece) guides.push({ axis: 'x', owner: bestX.piece.owner, key: bestX.piece.key });
        if (bestY && bestY.piece) guides.push({ axis: 'y', owner: bestY.piece.owner, key: bestY.piece.key });
        this._labelLockGuides = guides.length ? { owner, key, guides } : null;
        const ax = bestX ? bestX.d : 0;
        return { dx: dx + (L.flip ? -ax : ax), dy: dy + (bestY ? bestY.d : 0) };
    },

    // The drag is over: no lock, no guide line.
    _labelLockEnd() {
        this._labelLock = null;
        this._labelLockGuides = null;
    },

    // While a dragged label is locked onto another, a thin line runs along
    // the shared column or row from the other label's center to the
    // dragged one's, with a dot at each end: a light line on a dark edge,
    // so it reads over the dark canvas and over light cabinets alike.
    // Drawn on the working canvas only (render() asks), from where both
    // labels were drawn this very frame. Never saved, exported or printed.
    _drawLabelLockGuides() {
        const g = this._labelLockGuides;
        if (!g || this.exportMode || !this.canvas || this.canvas.id !== 'main-canvas') return;
        const at = (o, k) => {
            const r = o && o[k];
            if (!r || r.viewMode !== this.viewMode) return null;
            const c = this.labelDrawnCenter(r);
            const s = this._labelLockSeen(c.x, c.y);
            return { x: s.x * this.zoom + Math.round(this.panX), y: s.y * this.zoom + Math.round(this.panY) };
        };
        const me = at(g.owner, g.key);
        if (!me) return;
        const ctx = this.ctx;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        for (const line of g.guides) {
            const t = at(line.owner, line.key);
            if (!t) continue;
            const x2 = line.axis === 'x' ? t.x : me.x;
            const y2 = line.axis === 'x' ? me.y : t.y;
            for (const [width, color] of [[3, 'rgba(0, 0, 0, 0.6)'], [1, '#ff4fd8']]) {
                ctx.strokeStyle = color;
                ctx.lineWidth = width;
                ctx.beginPath();
                ctx.moveTo(Math.round(t.x) + 0.5, Math.round(t.y) + 0.5);
                ctx.lineTo(Math.round(x2) + 0.5, Math.round(y2) + 0.5);
                ctx.stroke();
            }
            for (const [px, py] of [[t.x, t.y], [x2, y2]]) {
                ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
                ctx.beginPath();
                ctx.arc(px, py, 4, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#ff4fd8';
                ctx.beginPath();
                ctx.arc(px, py, 2.5, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.restore();
    },

    getPanelAt(worldX, worldY) {
        if (!window.app || !window.app.project) return null;
        for (let i = window.app.project.layers.length - 1; i >= 0; i--) {
            const layer = window.app.project.layers[i];
            if (!layer.visible) continue;
            if ((layer.type || 'screen') === 'image') continue;
            // Convert world coords back into the layer's processor space so we
            // can hit-test against panel.x/y (which are stored at processor
            // position; show-look renders with a translate AND, for v0.8
            // multi-canvas, the per-layer render is wrapped in the parent
            // canvas's workspace translate). Subtract both.
            const { dx, dy } = this.getLayerRenderOffset(layer);
            const { wx, wy } = this._layerCanvasOffset(layer);
            // v0.9.3: undo the screen's rotation (Pixel Map / Cabinet ID) so the
            // click maps back to the unrotated panel grid before hit-testing.
            const up = this._unrotatePointForLayer(worldX - dx - wx, worldY - dy - wy, layer);
            const lx = up.x;
            const ly = up.y;
            for (const panel of layer.panels) {
                // Don't skip hidden panels - they need to be clickable to toggle back
                if (lx >= panel.x && lx <= panel.x + panel.width &&
                    ly >= panel.y && ly <= panel.y + panel.height) {
                    return { panel, layerId: layer.id };
                }
            }
        }
        return null;
    },

    // `screensOnly`: the screen there, under any image or text on it.
    getLayerAt(worldX, worldY, screensOnly = false) {
        if (!window.app || !window.app.project) return null;
        for (let i = window.app.project.layers.length - 1; i >= 0; i--) {
            const layer = window.app.project.layers[i];
            if (!layer.visible) continue;
            if (screensOnly && (layer.type || 'screen') !== 'screen') continue;
            // Hit-test against the layer's bounds in the *active view*, since
            // worldX/worldY are in the view's coord space (Show Look / Data /
            // Power render at the show position). v0.8: bounds returned by
            // getLayerBoundsInActiveView are in the canvas's local coord
            // space; shift by the canvas's workspace_x/y so the comparison
            // against worldX/worldY (which are in workspace coords) is right
            // for canvases beyond the first.
            const bounds = this.getLayerFootprintInActiveView(layer);
            const { wx, wy } = this._layerCanvasOffset(layer);
            const bx = bounds.x + wx;
            const by = bounds.y + wy;
            if (worldX >= bx && worldX <= bx + bounds.width &&
                worldY >= by && worldY <= by + bounds.height) {
                // A turned image or text layer is hit on its turned shape:
                // the empty corners of the box around it fall through.
                if (this._layerTurnDeg(layer)) {
                    const own = this.getLayerBoundsInActiveView(layer);
                    if (!this._pointOnTurnedLayer(layer, worldX - wx, worldY - wy, own)) continue;
                }
                return layer;
            }
        }
        return null;
    },
});
