// app-wiring: the DOM event wiring for LEDRasterApp's sidebars, toolbar
// and export modal - the body of what was one 2,000-line
// setupEventListeners in app-core.js, cut into one _wire* method per
// area of the page. Each method is a verbatim, contiguous slice of the
// old body and setupEventListeners (app-core.js) calls them in the old
// order, so every listener registers in exactly the sequence it always
// did. Nothing here is shared between blocks: every handle and closure
// a block uses is declared inside it.
import { LEDRasterApp } from './app-core.js';
import { evaluateMathExpression, sendClientLog, setupColorPickerWithHex, commitEditOnPress,
    showLookMatchesPixelMap } from './helpers.js';

// How long after one custom-mode box change a REVERSED change with no
// pointer or key press in between is read as the same click firing twice
// (_customToggleEcho). v0.8.2 measured the WKWebView echo at about 370 ms.
const CUSTOM_TOGGLE_ECHO_MS = 600;

class _Wiring {
    // Project name field (and its illegal-character warning), the Project
    // Notes textarea and the Notes / Help panel collapse toggles.
    _wireProjectChrome() {
        // Project name editing
        const projectNameInput = document.getElementById('project-name');
        const projectNameWarning = document.getElementById('project-name-warning');
        const updateProjectNameWarning = () => {
            if (!projectNameWarning) return;
            const v = projectNameInput.value || '';
            const bad = v.match(/[\\/:*?"<>|]/g);
            if (bad && bad.length > 0) {
                const unique = [...new Set(bad)].join(' ');
                projectNameWarning.textContent = _t('Note: {marks} will be replaced with _ in exported filenames.', { marks: unique });
                projectNameWarning.style.display = 'block';
            } else {
                projectNameWarning.style.display = 'none';
            }
        };
        if (projectNameInput) {
            projectNameInput.addEventListener('input', updateProjectNameWarning);
            projectNameInput.addEventListener('change', () => {
                if (this.project) {
                    this.project.name = projectNameInput.value.trim() || 'Untitled Project';
                    this.saveProject();
                    this.saveState('Rename Project');
                }
                updateProjectNameWarning();
            });
            // Run once on init in case a loaded project has illegal chars
            updateProjectNameWarning();
        }
        
        // Project Notes
        const notesTextarea = document.getElementById('project-notes');
        const notesToggle = document.getElementById('notes-toggle');
        const notesPanel = document.getElementById('notes-panel');
        if (notesTextarea) {
            notesTextarea.addEventListener('input', () => {
                if (this.project) {
                    this.project.notes = notesTextarea.value;
                    this.saveProject();
                    this.debouncedSaveState('Edit Notes', 500, 'project-notes');
                }
            });
        }
        // The checklist under the notes (app-notes-checklist.js).
        this._notesChecklistWire();
        if (notesToggle && notesPanel) {
            const NOTES_COLLAPSE_KEY = 'ledRasterPanelCollapsed_notes';
            const applyNotes = (collapsed) => {
                notesPanel.classList.toggle('collapsed', collapsed);
                notesToggle.textContent = collapsed ? '▶' : '▼';
            };
            const toggleNotes = () => {
                const collapsed = !notesPanel.classList.contains('collapsed');
                applyNotes(collapsed);
                localStorage.setItem(NOTES_COLLAPSE_KEY, collapsed ? '1' : '0');
            };
            // Restore last session's state so a refresh keeps the panel as
            // the user left it (defaults to collapsed via the HTML class).
            if (localStorage.getItem(NOTES_COLLAPSE_KEY) === '0') applyNotes(false);
            notesToggle.addEventListener('click', (e) => { e.stopPropagation(); toggleNotes(); });
            document.getElementById('notes-panel-header').addEventListener('click', toggleNotes);
        }

        // Help panel, same collapse pattern as Notes. Defaults to collapsed
        // so the layer-groups list above gets the spare space; user can
        // expand on demand via the header.
        const helpPanel = document.getElementById('help-tooltip-panel');
        const helpHeader = document.getElementById('help-tooltip-header');
        const helpToggle = document.getElementById('help-tooltip-toggle');
        if (helpPanel && helpHeader && helpToggle) {
            const HELP_COLLAPSE_KEY = 'ledRasterPanelCollapsed_help';
            const applyHelp = (collapsed) => {
                helpPanel.classList.toggle('collapsed', collapsed);
                helpToggle.textContent = collapsed ? '▶' : '▼';
            };
            const toggleHelp = () => {
                const collapsed = !helpPanel.classList.contains('collapsed');
                applyHelp(collapsed);
                localStorage.setItem(HELP_COLLAPSE_KEY, collapsed ? '1' : '0');
            };
            // Restore last session's state so a refresh keeps the panel as
            // the user left it.
            if (localStorage.getItem(HELP_COLLAPSE_KEY) === '0') applyHelp(false);
            helpToggle.addEventListener('click', (e) => { e.stopPropagation(); toggleHelp(); });
            helpHeader.addEventListener('click', toggleHelp);
        }

    }

    // A pattern tile applied to a selection hands the keyboard back to the
    // canvas. Chrome keeps focus on a button after a mouse click (Safari
    // does not), and canvas-input's Tab shortcut yields to a focused
    // control - so in Chrome "select, press serpentine, press Tab" walked
    // the pattern tiles instead of stepping to the next circuit, while the
    // same gesture in Safari stepped (user, 2026-09-22: "it is tabbing the
    // serpentine not the circuits"). Only a MOUSE click drops the focus
    // (e.detail is 0 for Enter / Space on a focused tile): a keyboard user
    // who tabbed to the tile keeps their place. The Next / Prev buttons
    // keep theirs on purpose - see the 2026-09-03 ruling in canvas-input.
    //
    // The four Clear buttons take the same treatment (found by an
    // end-to-end pass, 2026-09-23): after a mouse click on Clear Circuit /
    // Clear All (power) or Clear Port / Clear All (data), Tab walked from
    // one Clear button to the next instead of stepping the run. A Clear
    // drops its focus even when it cleared nothing - the user's next
    // gesture is the same either way.
    _dropPatternTileFocus(btn, e) {
        if (!btn || !e || !e.detail) return;
        if (document.activeElement === btn && typeof btn.blur === 'function') btn.blur();
    }

    // Counts every pointer and key press, in the capture phase so nothing
    // can stop it first - the "input in between" _customToggleEcho asks
    // about. Armed once, when the custom boxes are wired.
    _armCustomToggleInput() {
        if (this._customToggleInputWired || typeof document === 'undefined') return;
        this._customToggleInputWired = true;
        const bump = () => { this._customToggleInputSeq = (this._customToggleInputSeq || 0) + 1; };
        ['pointerdown', 'mousedown', 'touchstart', 'keydown']
            .forEach(type => document.addEventListener(type, bump, true));
    }

    // THE MAC DOUBLE-FIRE (v0.8.2, commit 4d8b156b): on macOS WKWebView one
    // click on a custom-mode box could fire `change` twice, about 370 ms
    // apart, and the second event carried the REVERSED state - so the click
    // turned custom mode on and straight back off. v0.8.2 dropped every
    // change for 600 ms after the first, which also dropped a genuine second
    // click and left the box showing the opposite of the model; 1.5 removed
    // that guard (2026-10-16) and with it the protection.
    //
    // Told apart now by what came BETWEEN the two: a real click or key press
    // brings its own pointer or keyboard event, an echo brings none. So a
    // change is ignored only when it reverses the last applied change of the
    // same box, arrives inside the window, and no pointerdown, mousedown,
    // touchstart or keydown has happened since. An ignored change re-syncs
    // the box to the model (the caller does), so the box never shows a mode
    // the screen is not in. Returns true when the change must be ignored.
    //
    // The decision rests on the input events, not on how fast a machine
    // is: two real clicks are applied however close together they land,
    // and an echo is ignored however slowly it arrives inside the window.
    // `_customToggleClock` (a function returning ms) stands in for Date.now
    // so a test can hold the clock still or step it past the window.
    _customToggleEcho(kind, state) {
        this._armCustomToggleInput();
        const now = (typeof this._customToggleClock === 'function')
            ? this._customToggleClock() : Date.now();
        const seq = this._customToggleInputSeq || 0;
        if (!this._customToggleLast) this._customToggleLast = {};
        const last = this._customToggleLast[kind];
        if (last && (now - last.at) < CUSTOM_TOGGLE_ECHO_MS
                && !!state !== last.state && seq === last.seq) {
            return true;
        }
        this._customToggleLast[kind] = { at: now, state: !!state, seq };
        return false;
    }

    // The eight view tabs: switch the renderer, swap the sidebar panels,
    // and refresh whichever panel the new view owns.
    _wireViewTabs() {
        // View tabs - the top strip's only. The Preferences dialog's tab
        // strip reuses the .view-tab class (data-key, no data-mode) and has
        // its own handler (app-preferences showPreferencesTab); binding it
        // here called setViewMode(undefined), which hid the hardware dock
        // and every sidebar panel until a top view button was clicked.
        const viewTabs = () => document.querySelectorAll('#view-tabs .view-tab[data-mode]');
        viewTabs().forEach(tab => {
            tab.addEventListener('click', () => {
                const mode = tab.getAttribute('data-mode');
                // One redraw for the whole switch (render coalescing, 2026-12-19):
                // the switch drew the wall four times - itself, then three
                // re-measures - and the tray up to four. The canvas is drawn
                // once as the handler ends, at the size the new view's panels
                // leave it, and every tray rebuild the switch asks for is
                // counted from before its own tray draw (updateViewSidebars),
                // so none of them draws it again (app-naming
                // _rebuildAfterGesture).
                const renderer = window.canvasRenderer;
                const dockAt = this._dockDraws || 0;
                renderer.batchRender(() => this._askRebuildsFrom(dockAt, () => {
                    // A bar picked on the Header/Footer tab, and Custom's
                    // see-through bar, stay on that tab.
                    this._riggingPicked = null;
                    this._riggingGhost = null;
                    // The patch bay opens over the workspace from Data Settings;
                    // switching to any view closes it and shows that view.
                    if (this.closePatchBay) this.closePatchBay();
                    viewTabs().forEach(t => t.classList.remove('active'));
                    tab.classList.add('active');

                    // Show/hide appropriate sidebar panels
                    document.querySelectorAll('.tab-panel').forEach(panel => {
                        if (panel.getAttribute('data-tab') === mode) {
                            panel.style.display = 'block';
                        } else {
                            panel.style.display = 'none';
                        }
                    });
                
                    // The 3D tab draws in its own viewport over the canvas
                    // (app-stage3d.js); every other tab puts the canvas back.
                    if (typeof this._s3dSetActive === 'function') this._s3dSetActive(mode === '3d');
                    // The Fiber Plan tab draws in its own view the same way
                    // (app-fiber-plan.js).
                    if (typeof this._fpSetActive === 'function') this._fpSetActive(mode === 'fiber-plan');
                    // Show Paperwork, while open, shows the new tab's pages
                    // (app-paperwork.js).
                    if (typeof this._paperworkOnTab === 'function') this._paperworkOnTab();
                    // The IDM Locator's marking tools join the canvas strip
                    // while its tab is open (app-idm-locator.js).
                    if (typeof this._idmSetActive === 'function') this._idmSetActive(mode === 'idm');
                    window.canvasRenderer.setViewMode(mode);
                    // The Signal and Power panels each belong to one view, so they
                    // join or leave layout with the tab, not with the selection.
                    this.updateViewSidebars(mode);
                    // v0.8.6.1: re-render the Screens sidebar so groups reflect
                    // the view-effective canvas (Show Look groups by
                    // show_canvas_id; Pixel Map groups by canvas_id).
                    if (typeof this.renderLayers === 'function') {
                        try { this.renderLayers(); } catch (_) {}
                    }
                    // Recompute the Data/Power Totals now that the view (and thus
                    // the show-canvas grouping) has changed. Without this the
                    // per-canvas totals keep the previous tab's grouping and
                    // collapse every screen onto its processor canvas (canvas_id),
                    // so canvases that only host screens via show_canvas_id read 0.
                    if (typeof this.refreshTotalsSidebar === 'function') {
                        try { this.refreshTotalsSidebar(); } catch (_) {}
                    }
                    sendClientLog('tab_switch', {
                        tab: mode,
                        currentLayer: this.currentLayer ? { id: this.currentLayer.id, name: this.currentLayer.name } : null,
                        selectedLayers: this.selectedLayerIds ? [...this.selectedLayerIds] : []
                    });
                    this.updateLayerPanelVisibility(
                        !!this.currentLayer && (this.currentLayer.type || 'screen') === 'image',
                        !!this.currentLayer && (this.currentLayer.type || 'screen') === 'text'
                    );
                    this.loadLayerToInputs();
                    this.loadTextLayerToInputs();
                    if (mode === 'data-flow' && this.currentLayer) {
                        this.updatePortCapacityDisplay();
                        this.updatePortLabelEditor();
                        this.updateCustomFlowUI();
                        // Defer a second refresh to ensure DOM is fully painted
                        setTimeout(() => this._askRebuildsFrom(dockAt, () => {
                            if (this.currentLayer) {
                                this.updatePortCapacityDisplay();
                                this.updatePortLabelEditor();
                            }
                        }), 50);
                    } else if (mode === 'power' && this.currentLayer) {
                        this.updatePowerCapacityDisplay();
                        this.updateCustomPowerUI();
                        this.updatePowerLabelEditor();
                        setTimeout(() => this._askRebuildsFrom(dockAt, () => {
                            if (this.currentLayer) {
                                this.updatePowerCapacityDisplay();
                                this.updatePowerLabelEditor();
                            }
                        }), 50);
                    }
                    // the size the switch left the canvas: the redraw above is
                    // at it, and the settles after find nothing to change
                    renderer.setupCanvas({ ifResized: true });
                }));
            });
        });

    }

    // + Canvas, Save Preset (and the preset modals), the image file input
    // and Replace Image, the text-layer controls, and Lock Selected.
    _wireLayerToolbar() {
        // v0.8 Slice 2.5: the global "+ Add Screen / + Add Image / + Add Text"
        // and "▲ Up / ▼ Down" buttons were removed. Per-canvas "+ Add" chooser
        // (built in buildCanvasGroupEl) and per-layer ▲▼ arrows now own those
        // affordances. We still wire the file-input change handler because
        // the per-canvas "Image / Logo" chooser entry reuses it.
        const addCanvasBtn = document.getElementById('btn-add-canvas');
        if (addCanvasBtn) {
            addCanvasBtn.addEventListener('click', () => this.addCanvas());
        }
        this._wireCanvasListDrop();
        const savePresetBtn = document.getElementById('btn-save-preset');
        if (savePresetBtn) {
            savePresetBtn.addEventListener('click', () => this.openPresetSaveModal());
        }
        this.setupPresetModals();
        const addImageInput = document.getElementById('add-image-input');
        if (addImageInput) {
            addImageInput.addEventListener('change', (e) => {
                this.handleImageFileSelection(e);
            });
        }
        const replaceImageBtn = document.getElementById('btn-replace-image');
        if (replaceImageBtn && addImageInput) {
            replaceImageBtn.addEventListener('click', () => {
                if (!this.currentLayer || this.currentLayer.type !== 'image') return;
                // A locked image keeps its picture: refused before the file
                // picker opens.
                if (this._lockedRefused(this.currentLayer)) return;
                this.imageFileAction = 'replace';
                addImageInput.click();
            });
        }

        // Text layer sidebar controls
        this.setupTextLayerControls();

        const toggleLockBtn = document.getElementById('toggle-lock-selected');
        if (toggleLockBtn) {
            toggleLockBtn.addEventListener('click', () => {
                this.toggleLockOnSelected();
            });
            // The words beside the button are part of the control: a click
            // on them is a click on the button.
            const toggleLockLabel = document.getElementById('toggle-lock-selected-label');
            if (toggleLockLabel) {
                toggleLockLabel.addEventListener('click', () => toggleLockBtn.click());
            }
        }
        
    }

    // Zoom in / out / fit / actual, the typed zoom percentage, and the
    // magnetic-snap checkbox.
    _wireCanvasControls() {
        document.getElementById('btn-zoom-in').addEventListener('click', () => {
            window.canvasRenderer.zoomIn();
        });
        document.getElementById('btn-zoom-out').addEventListener('click', () => {
            window.canvasRenderer.zoomOut();
        });
        document.getElementById('btn-fit').addEventListener('click', () => {
            window.canvasRenderer.fitToView();
        });
        document.getElementById('btn-zoom-actual').addEventListener('click', () => {
            window.canvasRenderer.zoomActual();
        });
        
        // Zoom level input - allow typing a percentage
        const zoomInput = document.getElementById('zoom-level');
        zoomInput.addEventListener('change', () => {
            let value = zoomInput.value.replace('%', '').trim();
            let percent = parseFloat(value);
            if (!isNaN(percent) && percent > 0) {
                // Convert displayed percent (1:1 device-pixel based) into the
                // internal raster→CSS scale used by canvasRenderer.
                const targetZoom = (typeof window.canvasRenderer._percentToZoom === 'function')
                    ? window.canvasRenderer._percentToZoom(percent)
                    : percent / 100;
                window.canvasRenderer.setZoom(targetZoom);
            }
            const displayed = (typeof window.canvasRenderer._zoomToPercent === 'function')
                ? window.canvasRenderer._zoomToPercent(window.canvasRenderer.zoom)
                : Math.round(window.canvasRenderer.zoom * 100);
            zoomInput.value = `${displayed}%`;
        });
        zoomInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                zoomInput.blur();
            }
        });
        
        // Magnetic snap toggle
        document.getElementById('magnetic-snap').addEventListener('change', (e) => {
            window.canvasRenderer.magneticSnap = e.target.checked;
        });
        
    }

    // Reset Selected to Pixel Map is off while it has nothing to do: no
    // screen selected, or every selected screen already matches the Pixel
    // Map (its Show Look place, rotation and canvas, and its canvas's Show
    // Look size and place). The tooltip says which. Called with the
    // selection on every Screen Info refresh (loadLayerToInputs) and on
    // every redraw of the Show Look tab (_showLookResetOnRender).
    _refreshShowLookReset(layers) {
        const btn = document.getElementById('show-look-reset');
        if (!btn) return;
        const list = (layers || []).filter(Boolean);
        const canvases = (this.project && this.project.canvases) || [];
        const canvasMatches = (l) => {
            const c = canvases.find(x => x && x.id === l.canvas_id);
            if (!c) return true;
            const rw = Number(c.raster_width) || 0;
            const rh = Number(c.raster_height) || 0;
            if (rw && rw !== (Number(c.show_raster_width) || 0)) return false;
            if (rh && rh !== (Number(c.show_raster_height) || 0)) return false;
            return c.show_workspace_x == null && c.show_workspace_y == null;
        };
        const matching = list.every(l => showLookMatchesPixelMap(l) && canvasMatches(l));
        const off = list.length === 0 || matching;
        if (btn.disabled !== off) btn.disabled = off;
        const tip = list.length === 0
            ? _t('Reset Selected to Pixel Map, Select a screen to put its Show Look position back on its Pixel Map position.')
            : matching
                ? (list.length === 1
                    ? _t('Reset Selected to Pixel Map, This screen already matches the Pixel Map. Its Show Look position, rotation and canvas are its Pixel Map ones, and it follows every Pixel Map move.')
                    : _t('Reset Selected to Pixel Map, The selected screens already match the Pixel Map. Their Show Look positions, rotations and canvases are their Pixel Map ones, and they follow every Pixel Map move.'))
                : _t("Reset Selected to Pixel Map, Put every selected screen's Show Look position back on its Pixel Map position, and its Rotation back to Same as Pixel Map, as one undo step. Its canvas's Show Look size goes back to its Pixel Map size too. From then on it follows the Pixel Map again.");
        if (btn.dataset.tooltip !== tip) btn.dataset.tooltip = tip;
    }

    // After every redraw of the Show Look tab (canvas.js render): whatever
    // moved a screen redrew it, a typed offset, a drag, Center on Canvas,
    // undo, redo or another computer, so the button never waits for the
    // next Screen Info refresh. The selection is read as it is, with no
    // cleanup of the screen list (getSelectedLayers) in a redraw.
    _showLookResetOnRender() {
        const r = window.canvasRenderer;
        if (!r || r.viewMode !== 'show-look' || !this.project || !this.project.layers) return;
        const ids = this.selectedLayerIds;
        this._refreshShowLookReset(ids && ids.size
            ? this.project.layers.filter(l => l && ids.has(l.id))
            : (this.currentLayer ? [this.currentLayer] : []));
    }

    // Screen Info: the numeric geometry inputs, the Show Look resets,
    // Image Scale, Drop Shadow, Show Numbers and the weight unit.
    _wireScreenInfo() {
        ['offset-x', 'offset-y', 'cabinet-width', 'cabinet-height', 'panel-model-name',
         'screen-columns', 'screen-rows', 'number-size', 'panel-width-mm', 'panel-height-mm', 'panel-weight-kg', 'image-scale', 'image-scale-range',
         'show-offset-x', 'show-offset-y',
         'size-by-dimensions', 'target-width', 'target-height', 'target-unit'].forEach(id => {
            const input = document.getElementById(id);
            if (input) {
                input.addEventListener('change', () => {
                    if (this.currentLayer) {
                        this._lastChangedInputId = id;
                        this.updateLayerFromInputs();
                        this._lastChangedInputId = null;
                    }
                });
            }
        });

        // Show Look "Reset Selected to Pixel Map" button (the owner, 2026-12-21:
        // "Reset selected screen to pixel map and reset all should be the
        // options"; it read "Reset to Pixel Map Position"): EVERY selected
        // screen, as one undo step. It is off, and its tooltip says why,
        // while every selected screen already matches the Pixel Map
        // (_refreshShowLookReset), so a click never does nothing silently.
        const showResetBtn = document.getElementById('show-look-reset');
        if (showResetBtn) {
            showResetBtn.addEventListener('click', () => {
                const layers = this.getSelectedLayers ? this.getSelectedLayers() : (this.currentLayer ? [this.currentLayer] : []);
                if (layers.length === 0) return;
                sendClientLog('show_look_reset', {
                    screens: layers.length,
                    differ: layers.filter(l => !showLookMatchesPixelMap(l)).map(l => l.id),
                });
                // v0.10.5: snapshot AFTER the reset (see applyDisplayOrder);
                // taken before, Undo-then-Redo lost the reset.
                // Through the edit funnel: a locked screen keeps its Show
                // Look place and is named.
                this.applyToSelectedLayers(l => {
                    l.showOffsetX = l.offset_x;
                    l.showOffsetY = l.offset_y;
                    // following the Pixel Map again (helpers.js showLookOwn)
                    l.showLookMoved = false;
                    // and its turn: Same as Pixel Map (app-look-turn.js)
                    if (l.showRotation != null) l.showRotation = null;
                    // v0.8.5: also clear the Show Look canvas override so
                    // the layer falls back to mirroring its Pixel Map
                    // canvas membership (canvas_id).
                    if (l.show_canvas_id != null) l.show_canvas_id = null;
                }, { everyType: true });
                this.updateLayers(layers, false);
                // v0.8.5.2: also re-link the Show Look raster of every
                // canvas touched by these layers back to its Pixel Map
                // raster, so a single Reset click fully restores Show Look
                // to mirror Pixel Map (position + canvas membership +
                // raster size). Pushed via the canvas PUT endpoint.
                if (this.project && Array.isArray(this.project.canvases)
                        && typeof this.updateCanvas === 'function') {
                    const canvasIds = new Set();
                    layers.forEach(l => { if (l && l.canvas_id) canvasIds.add(l.canvas_id); });
                    canvasIds.forEach(cid => {
                        const c = this.project.canvases.find(x => x && x.id === cid);
                        if (!c) return;
                        const rw = Number(c.raster_width) || 0;
                        const rh = Number(c.raster_height) || 0;
                        const sw = Number(c.show_raster_width) || 0;
                        const sh = Number(c.show_raster_height) || 0;
                        const patch = {};
                        if (rw && rw !== sw) patch.show_raster_width = rw;
                        if (rh && rh !== sh) patch.show_raster_height = rh;
                        // v0.8.5.3: also re-link show workspace position to
                        // the Pixel Map workspace position (clear override).
                        if (c.show_workspace_x != null) {
                            c.show_workspace_x = null;
                            patch.show_workspace_x = null;
                        }
                        if (c.show_workspace_y != null) {
                            c.show_workspace_y = null;
                            patch.show_workspace_y = null;
                        }
                        if (Object.keys(patch).length === 0) return;
                        Object.assign(c, patch);
                        // Undo audit: skipHistory, or every touched canvas's
                        // PUT recorded its own async entry on top of the one
                        // below - one click cost 2..N+1 Ctrl+Z presses.
                        this.updateCanvas(cid, patch, { skipHistory: true });
                    });
                }
                this.saveState('Reset Selected to Pixel Map');
                this.loadLayerToInputs();
                if (window.canvasRenderer) window.canvasRenderer.render();
            });
        }
        // v0.8.5.2: project-wide Show Look reset. Resets EVERY layer's
        // showOffset to its offset_x/y, clears every show_canvas_id, and
        // re-links every canvas's show_raster_* to its raster_*, one
        // click puts the entire Show Look (and Data + Power, which render
        // at the show layout) back to mirroring Pixel Map.
        const showResetAllBtn = document.getElementById('show-look-reset-all');
        if (showResetAllBtn) {
            showResetAllBtn.addEventListener('click', () => {
                if (!this.project) return;
                // v0.10.5: snapshot AFTER the reset (see applyDisplayOrder);
                // taken before, Undo-then-Redo lost the reset.
                const allLayers = (this.project.layers || []).filter(
                    l => (l.type || 'screen') === 'screen'
                );
                // Every screen but a locked one, which keeps its Show Look
                // place and is named when the reset would have moved it.
                const resetHold = this._holdLockedLayers(allLayers);
                allLayers.forEach(l => {
                    l.showOffsetX = l.offset_x;
                    l.showOffsetY = l.offset_y;
                    l.showLookMoved = false;
                    l.show_canvas_id = null;
                    // every Show Look rotation back to Same as Pixel Map
                    if (l.showRotation != null) l.showRotation = null;
                });
                const resetLocked = resetHold.release();
                if (resetLocked.length) this._showLockedError(resetLocked);
                if (allLayers.length > 0) this.updateLayers(allLayers, false);
                if (Array.isArray(this.project.canvases)
                        && typeof this.updateCanvas === 'function') {
                    this.project.canvases.forEach(c => {
                        if (!c) return;
                        const rw = Number(c.raster_width) || 0;
                        const rh = Number(c.raster_height) || 0;
                        const sw = Number(c.show_raster_width) || 0;
                        const sh = Number(c.show_raster_height) || 0;
                        const patch = {};
                        if (rw && rw !== sw) patch.show_raster_width = rw;
                        if (rh && rh !== sh) patch.show_raster_height = rh;
                        // v0.8.5.3: clear the Show Look workspace override
                        // so canvases visually re-pin to their Pixel Map
                        // positions in Show Look / Data / Power.
                        if (c.show_workspace_x != null) {
                            c.show_workspace_x = null;
                            patch.show_workspace_x = null;
                        }
                        if (c.show_workspace_y != null) {
                            c.show_workspace_y = null;
                            patch.show_workspace_y = null;
                        }
                        if (Object.keys(patch).length === 0) return;
                        Object.assign(c, patch);
                        // Undo audit: same skipHistory as the single reset
                        // above - one click, one entry.
                        this.updateCanvas(c.id, patch, { skipHistory: true });
                    });
                }
                this.saveState('Reset All to Pixel Map');
                this.loadLayerToInputs();
                if (window.canvasRenderer) window.canvasRenderer.render();
            });
        }
        const imageScaleInput = document.getElementById('image-scale');
        const imageScaleRange = document.getElementById('image-scale-range');
        if (imageScaleInput && imageScaleRange) {
            const applyLiveScale = (value, typed = false) => {
                if (!this.currentLayer || (this.currentLayer.type || 'screen') !== 'image') return;
                const pct = Math.max(10, Math.min(500, parseFloat(value) || 100));
                // A locked image keeps its scale, named only when the value
                // would change it; the field snaps back on the commit. A
                // keystroke is not the value yet ("1" on the way to "100"):
                // the typed field is judged on its commit, by the Screen
                // Info funnel (updateLayerFromInputs) - the slider names it
                // as it moves.
                if (this._layerLocked(this.currentLayer)) {
                    const cur = Number(this.currentLayer.imageScale) || 1;
                    if (!typed && Math.abs(cur - pct / 100) > 1e-9) {
                        this._reportLockedEdit([this.currentLayer]);
                    }
                    return;
                }
                this.currentLayer.imageScale = pct / 100;
                window.canvasRenderer.render();
            };
            const commitScale = () => {
                if (!this.currentLayer || (this.currentLayer.type || 'screen') !== 'image') return;
                // A locked image wrote nothing: the commit only ends the
                // attempt and lets the field snap back.
                if (this._layerLocked(this.currentLayer)) {
                    this._lockedEditSettled();
                    return;
                }
                this.updateLayers([this.currentLayer]);
                this.debouncedSaveState('Image Scale');
            };
            imageScaleInput.addEventListener('input', () => {
                const val = parseFloat(imageScaleInput.value);
                if (!Number.isNaN(val)) {
                    imageScaleRange.value = String(Math.max(10, Math.min(500, val)));
                    applyLiveScale(val, true);
                }
            });
            imageScaleInput.addEventListener('change', () => {
                commitScale();
            });
            imageScaleRange.addEventListener('input', () => {
                imageScaleInput.value = imageScaleRange.value;
                applyLiveScale(imageScaleRange.value);
            });
            imageScaleRange.addEventListener('change', () => {
                commitScale();
            });
        }

        // Opacity (image layers). Same shape as Image Scale: the slider's
        // `input` mutates the layer and re-renders as it moves, `change`
        // pushes to the server and records ONE history entry, debounced.
        const imageOpacityRange = document.getElementById('image-opacity-range');
        const imageOpacityValue = document.getElementById('image-opacity-value');
        if (imageOpacityRange) {
            const readOpacity = () => {
                const n = Math.round(parseFloat(imageOpacityRange.value));
                if (Number.isNaN(n)) return 100;
                return Math.max(0, Math.min(100, n));
            };
            const imageTargets = () => (this.getSelectedLayers ? this.getSelectedLayers() : [])
                .filter(l => (l.type || 'screen') === 'image');
            const applyLiveOpacity = () => {
                const pct = readOpacity();
                if (imageOpacityValue) imageOpacityValue.textContent = `${pct}%`;
                const targets = imageTargets();
                if (targets.length === 0) return;
                // The edit funnel holds a locked image as it is, and names it.
                this.applyToSelectedLayers(l => {
                    if ((l.type || 'screen') === 'image') l.imageOpacity = pct;
                }, { everyType: true });
                window.canvasRenderer.render();
            };
            imageOpacityRange.addEventListener('input', applyLiveOpacity);
            imageOpacityRange.addEventListener('change', () => {
                applyLiveOpacity();
                const targets = imageTargets();
                if (targets.length === 0) return;
                this.updateLayers(targets);
                this.debouncedSaveState('Change Image Opacity');
            });
        }

        // Drop Shadow (image layers). Same shape as the Image Scale wiring
        // above: mutate the layer, re-render live, then push to the server and
        // record one history entry on commit.
        const applyImageShadow = (mutate, label, isFinal) => {
            const targets = (this.getSelectedLayers ? this.getSelectedLayers() : [])
                .filter(l => (l.type || 'screen') === 'image');
            if (targets.length === 0) return;
            // The edit funnel holds a locked image as it is, and names it.
            this.applyToSelectedLayers(l => {
                if ((l.type || 'screen') === 'image') mutate(l);
            }, { everyType: true });
            window.canvasRenderer.render();
            if (isFinal) {
                this.updateLayers(targets);
                this.debouncedSaveState(label);
            }
        };
        const shadowEnabledCheck = document.getElementById('image-shadow-enabled');
        if (shadowEnabledCheck) {
            shadowEnabledCheck.addEventListener('change', () => {
                const on = shadowEnabledCheck.checked;
                applyImageShadow(l => {
                    l.imageShadowEnabled = on;
                    // First time on, stamp Photoshop's own defaults so the
                    // user sees a shadow immediately instead of nothing.
                    if (on) {
                        if (l.imageShadowColor == null) l.imageShadowColor = '#000000';
                        if (l.imageShadowOpacity == null) l.imageShadowOpacity = 75;
                        if (l.imageShadowAngle == null) l.imageShadowAngle = 120;
                        if (l.imageShadowDistance == null) l.imageShadowDistance = 10;
                        if (l.imageShadowSpread == null) l.imageShadowSpread = 0;
                        if (l.imageShadowSize == null) l.imageShadowSize = 10;
                    }
                }, 'Drop Shadow', true);
                this.loadLayerToInputs();
            });
        }
        setupColorPickerWithHex('image-shadow-color', 'image-shadow-color-hex', (val, isFinal) => {
            applyImageShadow(l => { l.imageShadowColor = val; }, 'Shadow Color', isFinal);
        });
        [
            ['image-shadow-opacity', 'imageShadowOpacity', 0, 100, 75, 'Shadow Opacity'],
            ['image-shadow-angle', 'imageShadowAngle', 0, 360, 120, 'Shadow Angle'],
            ['image-shadow-distance', 'imageShadowDistance', 0, 250, 10, 'Shadow Distance'],
            ['image-shadow-spread', 'imageShadowSpread', 0, 100, 0, 'Shadow Spread'],
            ['image-shadow-size', 'imageShadowSize', 0, 250, 10, 'Shadow Size'],
        ].forEach(([id, key, lo, hi, dflt, label]) => {
            const el = document.getElementById(id);
            if (!el) return;
            const read = () => {
                const n = parseFloat(el.value);
                if (Number.isNaN(n)) return dflt;
                return Math.max(lo, Math.min(hi, n));
            };
            el.addEventListener('input', () => {
                applyImageShadow(l => { l[key] = read(); }, label, false);
            });
            el.addEventListener('change', () => {
                const v = read();
                el.value = String(v);
                applyImageShadow(l => { l[key] = v; }, label, true);
            });
        });


        const showNumbersCheck = document.getElementById('show-numbers');
        if (showNumbersCheck) {
            showNumbersCheck.addEventListener('change', () => {
                if (this.currentLayer) {
                    this.updateLayerFromInputs();
                }
            });
        }
        const panelWeightUnitInput = document.getElementById('panel-weight-unit');
        if (panelWeightUnitInput) {
            // A unit change converts EACH selected screen's OWN weight from
            // its own unit. It used to convert the field (blank when the
            // weights differ, so currentLayer's figure stood in) and write
            // that one figure to every selected screen: 28.66 lb and
            // 29.98 lb both came out 13 kg. A locked screen is left alone
            // here; updateLayerFromInputs' lock hold keeps its unit and
            // names it.
            panelWeightUnitInput.addEventListener('change', () => {
                if (!this.currentLayer) return;
                const newUnit = panelWeightUnitInput.value || 'kg';
                const screens = this.getSettingsLayers()
                    .filter(l => l && (l.type || 'screen') === 'screen');
                screens.forEach(layer => {
                    const oldUnit = layer.weight_unit || 'kg';
                    if (this._layerLocked(layer) || oldUnit === newUnit) return;
                    // A panel with no weight figure keeps none in either
                    // unit (owner, 2026-11-16); only the unit changes.
                    if (!this.hasPanelWeight(layer)) {
                        layer.weight_unit = newUnit;
                        return;
                    }
                    const value = this.panelWeightValue(layer);
                    const converted = (oldUnit === 'kg' && newUnit === 'lb')
                        ? (value * 2.20462)
                        : (oldUnit === 'lb' && newUnit === 'kg')
                            ? (value / 2.20462)
                            : value;
                    layer.panel_weight = Math.round(converted * 100) / 100;
                });
                // The field shows the selection's common weight, else
                // blank - and a blank field writes nothing.
                const weightInput = document.getElementById('panel-weight-kg');
                if (weightInput && screens.length) {
                    const weights = new Set(screens.map(l => (this.hasPanelWeight(l) ? this.panelWeightValue(l) : '')));
                    weightInput.value = weights.size === 1 ? String([...weights][0]) : '';
                }
                this.updateLayerFromInputs();
            });
        }

        // (legacy half-* checkboxes removed; per-panel halfTile editing
        // replaces them via Alt+Shift+Click and the bulk action sidebar.)
        
    }

    // Cabinet ID style / position / color, the per-tab border colors,
    // border width and visibility (mirrored across the four tabs), the
    // label / offset checkboxes, info label size and per-tab screen names.
    _wireLabelsAndBorders() {
        // Cabinet ID style radio buttons
        const cabinetIdStyleRadios = document.querySelectorAll('input[name="cabinet-id-style"]');
        cabinetIdStyleRadios.forEach(radio => {
            radio.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.cabinetIdStyle = radio.value;
                });
                this.updateLayers(this.getSettingsLayers());
                window.canvasRenderer.render();
                this.saveState('Change Cabinet ID Style');
            });
        });

        // Cabinet ID position radio buttons
        const cabinetIdPositionRadios = document.querySelectorAll('input[name="cabinet-id-position"]');
        cabinetIdPositionRadios.forEach(radio => {
            radio.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.cabinetIdPosition = radio.value;
                });
                this.updateLayers(this.getSettingsLayers());
                window.canvasRenderer.render();
                this.saveState('Change Cabinet ID Position');
            });
        });
        
        // Cabinet ID color with hex sync
        setupColorPickerWithHex('cabinet-id-color', 'cabinet-id-color-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => {
                layer.cabinetIdColor = val;
            });
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Cabinet ID Color', 400, 'cabinet-id-color');
            }
            window.canvasRenderer.render();
        });
        
        // Border settings (Pixel Map tab)
        //
        // #show-panel-borders is NOT wired here. It is one of the four
        // cross-tab border-visibility checkboxes wired further down (search
        // "Sync border visibility checkboxes across tabs"), and that handler
        // already mirrors the state to the other three tabs AND calls
        // updateLayerFromInputs(). A second listener here called
        // updateLayerFromInputs() as well, so one click pushed two identical
        // snapshots and the first Ctrl+Z appeared to do nothing.
        const showCircleWithXCheck = document.getElementById('show-circle-with-x');
        if (showCircleWithXCheck) {
            showCircleWithXCheck.addEventListener('change', () => {
                if (this.currentLayer) {
                    this.updateLayerFromInputs();
                }
            });
        }
        
        // Border color with hex sync (Pixel Map)
        setupColorPickerWithHex('border-color', 'border-color-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => {
                layer.border_color_pixel = val;
            });
            window.canvasRenderer.render();
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Border Color', 400, 'border-color');
            }
        });
        
        // Labels color with hex sync
        setupColorPickerWithHex('labels-color', 'labels-color-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => { layer.labelsColor = val; });
            window.canvasRenderer.render();
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Label Color', 400, 'labels-color');
            }
        });
        
        // Tab-specific border controls - Cabinet ID
        setupColorPickerWithHex('border-color-cabinet', 'border-color-cabinet-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => {
                layer.border_color_cabinet = val;
            });
            window.canvasRenderer.render();
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Border Color', 400, 'border-color-cabinet');
            }
        });
        
        // Tab-specific border controls - Data Flow
        setupColorPickerWithHex('border-color-data', 'border-color-data-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => {
                layer.border_color_data = val;
            });
            window.canvasRenderer.render();
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Border Color', 400, 'border-color-data');
            }
        });
        
        // Tab-specific border controls - Power
        setupColorPickerWithHex('border-color-power', 'border-color-power-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => {
                layer.border_color_power = val;
            });
            window.canvasRenderer.render();
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Border Color', 400, 'border-color-power');
            }
        });
        
        // v0.8.8.x: per-layer panel border width, in LED pixels. One value
        // per layer; mirror it across the four tab inputs so editing it on
        // any tab updates the others.
        const BORDER_WIDTH_IDS = ['panel-border-width', 'panel-border-width-cabinet',
            'panel-border-width-data', 'panel-border-width-power'];
        BORDER_WIDTH_IDS.forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            el.addEventListener('change', () => {
                let v = Math.round(Number(el.value));
                if (!Number.isFinite(v) || v < 1) v = 1;
                if (v > 20) v = 20;
                BORDER_WIDTH_IDS.forEach(otherId => {
                    const o = document.getElementById(otherId);
                    if (o) o.value = v;
                });
                this.applyToSelectedLayers(layer => { layer.panel_border_width = v; });
                window.canvasRenderer.render();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Border Width');
            });
        });

        // Sync border visibility checkboxes across tabs
        ['show-panel-borders', 'show-panel-borders-cabinet', 'show-panel-borders-data', 'show-panel-borders-power'].forEach(id => {
            const checkbox = document.getElementById(id);
            if (checkbox) {
                checkbox.addEventListener('change', () => {
                    if (this.currentLayer) {
                        const checked = checkbox.checked;
                        // Update all border checkboxes
                        ['show-panel-borders', 'show-panel-borders-cabinet', 'show-panel-borders-data', 'show-panel-borders-power'].forEach(otherId => {
                            const other = document.getElementById(otherId);
                            if (other) other.checked = checked;
                        });
                        // its own redraw and the edit's are one (canvas.js batchRender)
                        window.canvasRenderer.batchRender(() => {
                            this.updateLayerFromInputs();
                            window.canvasRenderer.render();
                        });
                    }
                });
            }
        });
        
        // Per-layer label checkboxes
        const labelCheckboxes = ['show-label-name', 'show-label-size-px', 'show-label-size-m', 'show-label-size-ft', 'show-label-info', 'show-label-weight', 'use-fractional-inches'];
        labelCheckboxes.forEach(id => {
            const checkbox = document.getElementById(id);
            if (checkbox) {
                checkbox.addEventListener('change', () => {
                    if (this.currentLayer) {
                        // one redraw for the edit and this (canvas.js batchRender)
                        window.canvasRenderer.batchRender(() => {
                            this.updateLayerFromInputs();
                            window.canvasRenderer.render();
                        });
                    }
                });
            }
        });

        const infoLabelSizeInput = document.getElementById('info-label-size');
        const infoLabelSizeValue = document.getElementById('info-label-size-value');
        if (infoLabelSizeInput) {
            const syncValue = () => {
                if (infoLabelSizeValue) infoLabelSizeValue.textContent = `${infoLabelSizeInput.value}`;
            };
            infoLabelSizeInput.addEventListener('input', () => {
                syncValue();
                this.applyToSelectedLayers(layer => {
                    layer.infoLabelSize = parseInt(infoLabelSizeInput.value, 10) || 14;
                });
                window.canvasRenderer.render();
            });
            infoLabelSizeInput.addEventListener('change', () => {
                syncValue();
                this.applyToSelectedLayers(layer => {
                    layer.infoLabelSize = parseInt(infoLabelSizeInput.value, 10) || 14;
                });
                this.updateLayers(this.getSettingsLayers(), true, 'Change Info Label Size');
                this.saveClientSideProperties();
                window.canvasRenderer.render();
            });
            syncValue();
        }
        
        // Per-layer offset checkboxes
        const offsetCheckboxes = ['show-offset-tl', 'show-offset-tr', 'show-offset-bl', 'show-offset-br'];
        offsetCheckboxes.forEach(id => {
            const checkbox = document.getElementById(id);
            if (checkbox) {
                checkbox.addEventListener('change', () => {
                    if (this.currentLayer) {
                        // one redraw for the edit and this (canvas.js batchRender)
                        window.canvasRenderer.batchRender(() => {
                            this.updateLayerFromInputs();
                            window.canvasRenderer.render();
                        });
                    }
                });
            }
        });
        
        // Screen Name checkboxes on other tabs, each writes its own per-tab property
        const tabLabelMap = {
            'show-label-name-cabinet': 'showLabelNameCabinet',
            'show-label-name-data': 'showLabelNameDataFlow',
            'show-label-name-power': 'showLabelNamePower',
            'show-label-name-rigging': 'showLabelNameRigging'
        };
        Object.entries(tabLabelMap).forEach(([id, prop]) => {
            const checkbox = document.getElementById(id);
            if (checkbox) {
                checkbox.addEventListener('change', () => {
                    if (this.currentLayer) {
                        this.applyToSelectedLayers(layer => {
                            layer[prop] = checkbox.checked;
                        });
                        this.updateLayers(this.getSettingsLayers());
                        window.canvasRenderer.render();
                        this.saveState('Toggle Screen Name');
                    }
                });
            }
        });

        // Show Look's Screen Size and Coordinates (#124): each writes its
        // own field on the selected screens (a group's peers follow, as
        // they do for the Pixel Map's), one undo step per click.
        const showLookLabelMap = {
            'show-label-size-show-look': ['showLabelSizePxShowLook', 'Toggle Show Look Screen Size'],
            'show-offset-show-look': ['showOffsetTLShowLook', 'Toggle Show Look Coordinates']
        };
        Object.entries(showLookLabelMap).forEach(([id, [prop, action]]) => {
            const checkbox = document.getElementById(id);
            if (!checkbox) return;
            checkbox.addEventListener('change', () => {
                if (!this.currentLayer) return;
                const on = checkbox.checked;
                this.applyToSelectedLayers(layer => {
                    if ((layer.type || 'screen') === 'screen') layer[prop] = on;
                });
                this.updateLayers(this.getSettingsLayers(), true, action);
                window.canvasRenderer.render();
            });
        });

    }

    // Data Settings: processor / bit depth / frame rate / low latency,
    // route-group-as-one, port mapping mode, the flow-pattern tiles (data
    // AND power - the power tiles register here, in the original order),
    // arrow width / size, port label templates, custom flow editing and
    // random data colors.
    _wireDataPanel() {
        // Processor Type, Bit Depth and Frame Rate controls for port capacity
        const processorSelect = document.getElementById('processor-type');
        const bitDepthSelect = document.getElementById('bit-depth');
        const frameRateSelect = document.getElementById('frame-rate');
        
        if (processorSelect) {
            processorSelect.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.processorType = processorSelect.value;
                });
                // Update bit depth options based on processor
                this.updateBitDepthOptions();
                this.updateFrameRateOptions();
                this.saveClientSideProperties();
                this.updatePortCapacityDisplay();
                this.updatePortLabelEditor();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Processor Type');
                window.canvasRenderer.render();
            });
        }

        // THE LINK CAP GUARD (owner, 2026-09-28): a bit depth, frame rate or
        // ULL change that would push a box behind a QD-S past its 10G link
        // is REFUSED, and the setting stays as it was. `apply` writes the
        // change the way each handler always did; the server is asked
        // (_guardLinkCaps) before anything commits, and a refusal puts
        // every layer's three fields - group peers included - and the
        // three controls back. With no capped box nothing is asked.
        const lowLatencyCheckbox = document.getElementById('low-latency');
        const guardProcessing = (apply, commit) => {
            const keys = ['bitDepth', 'frameRate', 'lowLatency'];
            const was = ((this.project && this.project.layers) || []).map(l =>
                [l, keys.map(k => [k, Object.prototype.hasOwnProperty.call(l, k), l[k]])]);
            const revert = () => {
                was.forEach(([l, fields]) => fields.forEach(([k, had, v]) => {
                    if (had) l[k] = v;
                    else delete l[k];
                }));
                const cur = this.currentLayer || {};
                if (bitDepthSelect) bitDepthSelect.value = cur.bitDepth || 8;
                this.updateFrameRateOptions();
                if (lowLatencyCheckbox) lowLatencyCheckbox.checked = !!cur.lowLatency;
                if (typeof this.updateLowLatencyUI === 'function') this.updateLowLatencyUI();
                this.updatePortCapacityDisplay();
            };
            return this._guardLinkCaps(apply, revert, commit);
        };

        // v0.11.0: Low Latency mirrors the Processor Type handler above - same
        // capacity + port-label refresh, and a single updateLayers(..., true)
        // so the toggle records exactly ONE undo step.
        if (lowLatencyCheckbox) {
            lowLatencyCheckbox.addEventListener('change', () => {
                guardProcessing(() => this.applyToSelectedLayers(layer => {
                    layer.lowLatency = lowLatencyCheckbox.checked;
                }), () => {
                    this.saveClientSideProperties();
                    this.updatePortCapacityDisplay();
                    this.updatePortLabelEditor();
                    this.updateLayers(this.getSettingsLayers(), true, 'Change Low Latency');
                    window.canvasRenderer.render();
                });
            });
        }

        // "Route <group> as one screen" (Data Settings). Unlike its
        // neighbors this writes the GROUP, not the selected layers, so it
        // goes through the group commit funnel - one history entry labeled
        // 'Toggle Group Data Routing', and the commit's own renderLayers /
        // loadLayerToInputs pass re-syncs the row. The row is only visible
        // while the shown screen belongs to a group (updateGroupRouteControl),
        // so the guard here is belt and braces.
        const routeGroupAsOneBox = document.getElementById('route-group-as-one');
        if (routeGroupAsOneBox) {
            routeGroupAsOneBox.addEventListener('change', () => {
                const group = this.currentLayer
                    ? this.getGroupOfLayer(this.currentLayer) : null;
                if (!group) return;
                this.toggleGroupRouteDataAsOne(group.id);
            });
        }

        if (bitDepthSelect) {
            bitDepthSelect.addEventListener('change', () => {
                guardProcessing(() => {
                    this.applyToSelectedLayers(layer => {
                        layer.bitDepth = parseInt(bitDepthSelect.value);
                    });
                    // Inside the change: a depth that does not publish the
                    // current rate moves the rate too, and the guard must
                    // weigh the pair.
                    this.updateFrameRateOptions();
                }, () => {
                    this.saveClientSideProperties();
                    this.updatePortCapacityDisplay();
                    this.updatePortLabelEditor();
                    this.updateLayers(this.getSettingsLayers(), true, 'Change Bit Depth');
                    window.canvasRenderer.render();
                });
            });
        }

        if (frameRateSelect) {
            frameRateSelect.addEventListener('change', () => {
                guardProcessing(() => this.applyToSelectedLayers(layer => {
                    layer.frameRate = parseFloat(frameRateSelect.value);
                }), () => {
                    this.saveClientSideProperties();
                    this.updatePortCapacityDisplay();
                    this.updatePortLabelEditor();
                    this.updateLayers(this.getSettingsLayers(), true, 'Change Frame Rate');
                    window.canvasRenderer.render();
                });
            });
        }
        
        // Port Mapping mode buttons (Organized vs Max Capacity)
        const mappingOrganizedBtn = document.getElementById('mapping-organized');
        const mappingMaxCapBtn = document.getElementById('mapping-max-capacity');
        
        const setMappingMode = (mode) => {
            this.applyToSelectedLayers(layer => {
                layer.portMappingMode = mode;
            });
            
            // v0.11.0: highlight via the .active CLASS, not inline styles. The
            // theme's .mapping-mode-btn rules are !important, so inline
            // background/color writes were painted over and the highlight
            // never moved off Organized.
            if (mappingOrganizedBtn && mappingMaxCapBtn) {
                mappingOrganizedBtn.classList.toggle('active', mode === 'organized');
                mappingMaxCapBtn.classList.toggle('active', mode !== 'organized');
            }

            this.saveClientSideProperties();
            this.updatePortCapacityDisplay();
            this.updatePortLabelEditor();
            this.updateLayers(this.getSettingsLayers(), true, 'Change Port Mapping Mode');
            window.canvasRenderer.render();
        };
        
        if (mappingOrganizedBtn) {
            mappingOrganizedBtn.addEventListener('click', () => setMappingMode('organized'));
        }
        if (mappingMaxCapBtn) {
            mappingMaxCapBtn.addEventListener('click', () => setMappingMode('max-capacity'));
        }

        // Port order (Across first / Down first): how Organized numbers the ports it
        // cuts from a row or column too long for one port. Only the numbers
        // move; every port keeps its cabinets.
        const setPortNumberOrder = (order) => {
            this.applyToSelectedLayers(layer => {
                layer.portNumberOrder = order;
            });
            this.saveClientSideProperties();
            this.updatePortCapacityDisplay();
            this.updatePortLabelEditor();
            this.updateLayers(this.getSettingsLayers(), true, 'Change Port Order');
            window.canvasRenderer.render();
        };
        const portNumberAcrossBtn = document.getElementById('port-number-across');
        const portNumberDownBtn = document.getElementById('port-number-down');
        if (portNumberAcrossBtn) {
            portNumberAcrossBtn.addEventListener('click', () => setPortNumberOrder('across'));
        }
        if (portNumberDownBtn) {
            portNumberDownBtn.addEventListener('click', () => setPortNumberOrder('down'));
        }
        
        // Flow Pattern buttons
        document.querySelectorAll('.flow-pattern-btn:not(.power-flow-pattern-btn)').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const pattern = btn.getAttribute('data-pattern');
                // Custom mode, or an overridden port open with a selection
                // made: the tile fills runs and never touches the screen's
                // pattern (applyPatternTileInCustom says how). Falling
                // through here used to set flowPattern on the selection and
                // its group - the screen silently left custom mode while
                // the box stayed checked (2026-10-16).
                this._logPatternTile('data', pattern);
                if (this.applyPatternTileInCustom('data', pattern)) {
                    this._dropPatternTileFocus(btn, e);
                    return;
                }
                
                // The automatic pattern write, on the selected screens and
                // their groups less two kinds (_patternTileTargets): a screen
                // in custom data mode, which a tile never takes out of custom
                // mode (the owner's ruling, 2026-10-16), and a locked screen,
                // which stays as it is and is named. With nothing to write -
                // no layer selected at all, or every target skipped - nothing
                // happens, and the highlight stays on the shown screen's own
                // pattern.
                const { change, locked } = this._patternTileTargets('data', pattern);
                this._showLockedError(locked);
                if (change.length === 0) return;
                if (change.includes(this.currentLayer)) {
                    // Scoped to the Data grid - the Power tiles carry BOTH
                    // classes (v0.11.0).
                    document.querySelectorAll('.flow-pattern-btn:not(.power-flow-pattern-btn)').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                }
                change.forEach(layer => { layer.flowPattern = pattern; });
                this.saveClientSideProperties();
                this.updatePortCapacityDisplay();  // Update port calculation with new pattern
                this.updatePortLabelEditor();
                this.updateLayers(this._persistWith(change), true, 'Change Data Flow Pattern');
                this.syncCustomModeControls();
                window.canvasRenderer.render();
            });
        });

        // Power Flow Pattern buttons
        document.querySelectorAll('.power-flow-pattern-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const pattern = btn.getAttribute('data-pattern');
                // Same rule as the data tiles above.
                this._logPatternTile('power', pattern);
                if (this.applyPatternTileInCustom('power', pattern)) {
                    this._dropPatternTileFocus(btn, e);
                    return;
                }
                // Same targets and the same skips as the data tiles above.
                const { change, locked } = this._patternTileTargets('power', pattern);
                this._showLockedError(locked);
                if (change.length === 0) return;
                if (change.includes(this.currentLayer)) {
                    document.querySelectorAll('.power-flow-pattern-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                }
                change.forEach(layer => { layer.powerFlowPattern = pattern; });
                this.saveClientSideProperties();
                this.updatePowerCapacityDisplay();
                this.syncCustomModeControls();
                this.updateLayers(this._persistWith(change), true, 'Change Power Flow Pattern');
                window.canvasRenderer.render();
            });
        });
        
        // Data Flow controls
        const arrowLineWidthInput = document.getElementById('arrow-line-width');
        if (arrowLineWidthInput) {
            arrowLineWidthInput.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.arrowLineWidth = parseInt(arrowLineWidthInput.value) || 6;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Arrow Line Width');
                window.canvasRenderer.render();
            });
        }

        const portTemplatePrimaryInput = document.getElementById('port-label-template-primary');
        const portTemplateReturnInput = document.getElementById('port-label-template-return');
        const portBulkPrimaryInput = document.getElementById('port-label-bulk-primary');
        const portBulkReturnInput = document.getElementById('port-label-bulk-return');
        const portApplySelectedBtn = document.getElementById('port-label-apply-selected');
        const portClearSelectedBtn = document.getElementById('port-label-clear-selected');
        const customModeToggle = document.getElementById('custom-flow-toggle');
        const customPrevPortBtn = document.getElementById('custom-prev-port');
        const customNextPortBtn = document.getElementById('custom-next-port');
        const customClearPortBtn = document.getElementById('custom-clear-port');
        const customClearAllBtn = document.getElementById('custom-clear-all');
        const customClearSelectionBtn = document.getElementById('custom-clear-selection');
        const customActivePortInput = document.getElementById('custom-active-port-input');

        if (portTemplatePrimaryInput) {
            portTemplatePrimaryInput.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.portLabelTemplatePrimary = portTemplatePrimaryInput.value || 'P#';
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Port Label Template');
                window.canvasRenderer.render();
            });
        }
        if (portTemplateReturnInput) {
            portTemplateReturnInput.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.portLabelTemplateReturn = portTemplateReturnInput.value || 'R#';
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Port Label Template');
                window.canvasRenderer.render();
            });
        }

        // The per-port list died with the Signal panel, and its checkboxes
        // were the only selection there was - so Apply Style restyles the
        // WHOLE run now: every port the shown screen needs, in order. One
        // port is renamed on its chip in the hardware dock instead.
        const getSelectedPortNumbers = () => {
            const layer = this.currentLayer;
            if (!layer || (layer.type || 'screen') !== 'screen') return [];
            const count = layer._portsRequired
                || (typeof this.getLayerPortsRequired === 'function'
                    ? this.getLayerPortsRequired(layer) : 0) || 0;
            return Array.from({ length: count }, (_, i) => i + 1);
        };

        if (portApplySelectedBtn) {
            portApplySelectedBtn.addEventListener('click', () => {
                const targetLayers = this.getSettingsLayers();
                if (targetLayers.length === 0) return;
                const selectedPorts = getSelectedPortNumbers();
                if (selectedPorts.length === 0) return;
                const orderedPorts = [...selectedPorts].sort((a, b) => a - b);

                const bulkPrimary = portBulkPrimaryInput ? portBulkPrimaryInput.value.trim() : '';
                const bulkReturn = portBulkReturnInput ? portBulkReturnInput.value.trim() : '';

                // Through the edit funnel: a locked screen is held as it
                // is and named (applyToSelectedLayers).
                this.applyToSelectedLayers(layer => {
                    if (!layer.portLabelOverridesPrimary) layer.portLabelOverridesPrimary = {};
                    if (!layer.portLabelOverridesReturn) layer.portLabelOverridesReturn = {};
                    orderedPorts.forEach((portNum, index) => {
                        const groupIndex = index + 1;
                        if (bulkPrimary) {
                            layer.portLabelOverridesPrimary[portNum] = bulkPrimary.replace('#', groupIndex);
                        }
                        if (bulkReturn) {
                            layer.portLabelOverridesReturn[portNum] = bulkReturn.replace('#', groupIndex);
                        }
                    });
                });

                this.saveClientSideProperties();
                this.updatePortLabelEditor();
                this.updateLayers(targetLayers, true, 'Apply Port Labels');
                window.canvasRenderer.render();
            });
        }

        if (portClearSelectedBtn) {
            portClearSelectedBtn.addEventListener('click', () => {
                const targetLayers = this.getSettingsLayers();
                if (targetLayers.length === 0) return;
                const selectedPorts = getSelectedPortNumbers();
                if (selectedPorts.length === 0) return;

                // Through the edit funnel: a locked screen is held as it
                // is and named (applyToSelectedLayers).
                this.applyToSelectedLayers(layer => {
                    selectedPorts.forEach(portNum => {
                        if (layer.portLabelOverridesPrimary) {
                            delete layer.portLabelOverridesPrimary[portNum];
                        }
                        if (layer.portLabelOverridesReturn) {
                            delete layer.portLabelOverridesReturn[portNum];
                        }
                    });
                });

                this.saveClientSideProperties();
                this.updatePortLabelEditor();
                this.updateLayers(targetLayers, true, 'Clear Port Labels');
                window.canvasRenderer.render();
            });
        }

        if (customModeToggle) {
            this._armCustomToggleInput();
            customModeToggle.addEventListener('change', () => {
                if (!this.currentLayer) {
                    this.syncCustomModeControls();
                    return;
                }
                // The model follows the box's ACTUAL state, and
                // toggleCustomFlowMode is idempotent, so a repeated event
                // with the same state is a no-op. A reversed echo of one
                // click (mac WKWebView, v0.8.2) is ignored and the box put
                // back to the model; a real second click is applied
                // (_customToggleEcho).
                if (this._customToggleEcho('data', customModeToggle.checked)) {
                    this.syncCustomModeControls();
                    return;
                }
                this.toggleCustomFlowMode(customModeToggle.checked);
            });
        }
        // Routed through stepCustomPort so there is ONE stepping rule shared
        // with Tab and the brackets: it saves, PUTs (v0.8.2 - without that,
        // local mutations accumulate only on the client until some other PUT
        // contradicts them), and while an overridden port is open for
        // redrawing it walks the layer's override list instead of the open
        // number line.
        // Mouse controls that must not answer Enter/Space - see
        // _armStepButton (app-power.js) for the skipped-number trap.
        this._armStepButton(customPrevPortBtn);
        this._armStepButton(customNextPortBtn);
        if (customPrevPortBtn) {
            customPrevPortBtn.addEventListener('click', () => {
                if (!this.currentLayer) return;
                // No ensure* here: stepCustomPort makes the state itself,
                // after its lock check - a locked screen took a `{}` write
                // from this line before the check ran.
                this.stepCustomPort(-1);
            });
        }
        if (customNextPortBtn) {
            customNextPortBtn.addEventListener('click', () => {
                if (!this.currentLayer) return;
                // No ensure* here: stepCustomPort makes the state itself,
                // after its lock check - a locked screen took a `{}` write
                // from this line before the check ran.
                this.stepCustomPort(1);
            });
        }
        if (customClearPortBtn) {
            customClearPortBtn.addEventListener('click', (e) => {
                // Mouse click: hand the keyboard back to the canvas so the
                // Tab that follows steps the port - see _dropPatternTileFocus.
                this._dropPatternTileFocus(customClearPortBtn, e);
                if (!this.currentLayer) return;
                // No ensure* here: it wrote `{}` and 1 onto a screen with
                // nothing, and a Clear that clears nothing must change
                // nothing - no undo step, no PUT (touched is empty).
                const portNum = this.currentLayer.customPortIndex || 1;
                // This screen's port, and - whole - any peer's port of the
                // same number that lands here - see clearCustomRun.
                const { touched, skipped } = this.clearCustomRun(this.currentLayer, 'data', portNum);
                if (touched.length) {
                    const snakes = this._clearSnakesOffRuns(touched, portNum);
                    this.saveState('Custom Clear Port');
                    this.saveClientSideProperties();
                    this.updateLayers(this._persistWith(touched));
                    snakes();
                }
                this._showLockedError(skipped);
                this.updateCustomFlowUI();
                this.updatePortLabelEditor();
                window.canvasRenderer.render();
            });
        }
        if (customClearAllBtn) {
            customClearAllBtn.addEventListener('click', (e) => {
                this._dropPatternTileFocus(customClearAllBtn, e);
                if (!this.currentLayer) return;
                // The per-run overrides go with their paths: a reserved number
                // whose path was just wiped would leave an invisible gap in
                // the automatic numbering with nothing on the wall to show
                // for it. Clear All means back to auto, all of it - and on a
                // grouped screen, all of the wall (clearAllCustomRuns).
                const { touched, skipped } = this.clearAllCustomRuns(this.currentLayer, 'data');
                this.customSelection.clear();
                if (touched.length) {
                    const snakes = this._clearSnakesOffRuns(touched);
                    this.saveState('Custom Clear All');
                    this.saveClientSideProperties();
                    this.updateLayers(this._persistWith(touched));
                    snakes();
                }
                this._showLockedError(skipped);
                this.updateCustomFlowUI();
                this.updatePortLabelEditor();
                window.canvasRenderer.render();
            });
        }
        if (customClearSelectionBtn) {
            customClearSelectionBtn.addEventListener('click', () => {
                this.customSelection.clear();
                this.updateCustomFlowUI();
                window.canvasRenderer.render();
            });
        }
        if (customActivePortInput) {
            customActivePortInput.addEventListener('change', () => {
                if (!this.currentLayer) return;
                // The number already active is no change, so no error.
                const typedPort = parseInt(customActivePortInput.value, 10);
                if (this._layerLocked(this.currentLayer)
                        && typedPort === (this.currentLayer.customPortIndex || 1)) return;
                if (this._lockedStepRefused(this.currentLayer)) {
                    customActivePortInput.value = `${this.currentLayer.customPortIndex || 1}`;
                    return;
                }
                this.ensureCustomFlowState(this.currentLayer);
                const nextVal = parseInt(customActivePortInput.value, 10);
                // With an overridden port open, the editable ports ARE the
                // layer's overrides - typing a number outside that list would
                // aim the next click at a port the user never took over.
                if (this._isOverrideEditing(this.currentLayer, 'data')
                        && !this.getOverrideNums(this.currentLayer, 'data').includes(nextVal)) {
                    customActivePortInput.value = `${this.currentLayer.customPortIndex || 1}`;
                    return;
                }
                if (Number.isFinite(nextVal) && nextVal >= 1) {
                    this.currentLayer.customPortIndex = nextVal;
                    if (this._overrideEditing && this._overrideEditing.kind === 'data'
                            && this._overrideEditing.layerId === this.currentLayer.id) {
                        this._overrideEditing.num = nextVal;
                    }
                    this.saveState('Custom Port Change');
                    this.saveClientSideProperties();
                    this.updateLayers(this.getSettingsLayers());
                    this.updateCustomFlowUI();
                    this.updatePortLabelEditor();
                    window.canvasRenderer.render();
                }
            });
        }
        
        const arrowSizeInput = document.getElementById('arrow-size');
        if (arrowSizeInput) {
            arrowSizeInput.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.arrowSize = parseInt(arrowSizeInput.value) || 12;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Arrow Size');
                window.canvasRenderer.render();
            });
        }
        
        const randomColorsCheck = document.getElementById('random-colors');
        if (randomColorsCheck) {
            randomColorsCheck.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.randomDataColors = randomColorsCheck.checked;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Toggle Random Data Colors');
                window.canvasRenderer.render();
            });
        }

    }

    // Power Settings: voltage / amperage / watts, line and label sizes,
    // maximize / organized, random and color-coded circuits, the port /
    // circuit / cable tag switches, power label templates and custom
    // power editing.
    _wirePowerPanel() {
        // Power settings
        const powerVoltageSelect = document.getElementById('power-voltage-select');
        const powerVoltageCustomInput = document.getElementById('power-voltage-custom');
        const powerAmperageSelect = document.getElementById('power-amperage-select');
        const powerAmperageCustomInput = document.getElementById('power-amperage-custom');
        const powerPanelWattsInput = document.getElementById('power-panel-watts');
        const powerLineWidthInput = document.getElementById('power-line-width');
        const powerLabelSizeInput = document.getElementById('power-label-size');
        const powerMaximizeCheckbox = document.getElementById('power-maximize');
        const powerOrganizedCheckbox = document.getElementById('power-organized');
        const powerCustomToggle = document.getElementById('power-custom-toggle');
        const powerCustomPrev = document.getElementById('power-custom-prev');
        const powerCustomNext = document.getElementById('power-custom-next');
        const powerCustomClearCircuit = document.getElementById('power-custom-clear-circuit');
        const powerCustomClearAll = document.getElementById('power-custom-clear-all');
        const powerCustomClearSelection = document.getElementById('power-custom-clear-selection');
        const powerCustomActive = document.getElementById('power-custom-active');
        const powerRandomColorsCheckbox = document.getElementById('power-random-colors');
        const powerColorCodedViewCheckbox = document.getElementById('power-color-coded-view');
        const powerCircuitColorSection = document.getElementById('power-circuit-color-section');
        const powerCircuitColorList = document.getElementById('power-circuit-color-list');
        const powerCircuitColorPreset = document.getElementById('power-circuit-color-preset');
        const powerCircuitColorCustom = document.getElementById('power-circuit-color-custom');
        const powerCircuitColorCustomHex = document.getElementById('power-circuit-color-custom-hex');
        const powerCircuitColorApply = document.getElementById('power-circuit-color-apply');
        const powerCircuitColorSelectAll = document.getElementById('power-circuit-color-select-all');
        const powerCircuitColorDeselectAll = document.getElementById('power-circuit-color-deselect-all');
        const powerLabelTemplateInput = document.getElementById('power-label-template');
        const powerLabelBulkInput = document.getElementById('power-label-bulk');
        const powerLabelApplyBtn = document.getElementById('power-label-apply-selected');
        const powerLabelClearBtn = document.getElementById('power-label-clear-selected');
        const showDataFlowPortInfoEl = document.getElementById('show-data-flow-port-info');
        const showDataFlowPortLoadEl = document.getElementById('show-data-flow-port-load');
        const showPowerCircuitInfoEl = document.getElementById('show-power-circuit-info');
        const showPowerNferTagsEl = document.getElementById('show-power-nfer-tags');
        const showPowerCircuitAmpsEl = document.getElementById('show-power-circuit-amps');
        const showPowerCableTagsEl = document.getElementById('show-power-cable-tags');
        const showDataCableTagsEl = document.getElementById('show-data-cable-tags');

        const updatePowerVoltageUI = () => {
            if (!powerVoltageSelect || !powerVoltageCustomInput) return;
            if (powerVoltageSelect.value === 'custom') {
                powerVoltageCustomInput.style.display = 'inline-block';
            } else {
                powerVoltageCustomInput.style.display = 'none';
            }
        };

        const updatePowerAmperageUI = () => {
            if (!powerAmperageSelect || !powerAmperageCustomInput) return;
            if (powerAmperageSelect.value === 'custom') {
                powerAmperageCustomInput.style.display = 'inline-block';
            } else {
                powerAmperageCustomInput.style.display = 'none';
            }
        };

        const getSelectedPowerCircuitLetters = () => {
            if (!powerCircuitColorList) return [];
            const selected = [];
            powerCircuitColorList.querySelectorAll('input[type="checkbox"][data-circuit-letter]').forEach(cb => {
                if (cb.checked) selected.push(cb.getAttribute('data-circuit-letter'));
            });
            return selected;
        };

        const setPowerCircuitLetterSelection = (checked) => {
            if (!powerCircuitColorList) return;
            powerCircuitColorList.querySelectorAll('input[type="checkbox"][data-circuit-letter]').forEach(cb => {
                cb.checked = checked;
            });
        };

        // There used to be a second copy of the circuit-color row builder
        // here, identical to updatePowerCircuitColorEditor() except that its
        // rows carried no data-lrd-field and it did not preserve focus. Both
        // wrote the same container, so whichever ran last won - and this one
        // ran on the color-coded-view toggle, which quietly undid the keys
        // the other one had just set. One builder now, in app-power.js beside
        // the other two editors.
        const updatePowerCircuitColorSection = () => {
            if (powerCircuitColorSection) {
                powerCircuitColorSection.style.display = (this.currentLayer && this.currentLayer.powerColorCodedView) ? 'block' : 'none';
            }
            this.updatePowerCircuitColorEditor();
        };

        if (powerVoltageSelect && powerVoltageCustomInput) {
            // One 'Change Power Voltage' entry per REAL change. A figure
            // equal to what every selected screen already holds commits
            // nothing - no rewrite, no PUT, no history entry. The
            // breakout rides along: a stored choice the new voltage
            // cannot run is rewritten by normalizePowerBreakout in the
            // same step (L21-30 at 208 -> 110 becomes Edison).
            const commitVoltage = (val, custom) => {
                const selected = this.getSettingsLayers();
                const changed = selected.some(
                    l => (parseFloat(l.powerVoltage) || 0) !== val);
                if (!changed) return;
                this.applyToSelectedLayers(layer => {
                    // setScreenVoltage writes the figure and normalizes
                    // the breakout in one step.
                    this.setScreenVoltage(layer, val);
                    if (custom) layer.powerVoltageCustom = val;
                });
                this.saveClientSideProperties();
                this.updatePowerCapacityDisplay();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Power Voltage');
                window.canvasRenderer.render();
            };
            powerVoltageSelect.addEventListener('change', () => {
                updatePowerVoltageUI();
                if (powerVoltageSelect.value === 'custom') {
                    // Picking "Custom" commits NOTHING: the box used to
                    // hold its stock 110 and was committed on the pick,
                    // so a 208V L21-30 screen was written 110V + Edison
                    // before the user had typed a figure. The box is
                    // seeded with the screen's CURRENT voltage - so a
                    // commit of the seed is the no-op above - and the
                    // typed figure's own change event is the commit.
                    const cur = parseFloat(this.currentLayer
                        && this.currentLayer.powerVoltage) || 0;
                    if (cur > 0) powerVoltageCustomInput.value = cur;
                    powerVoltageCustomInput.focus();
                    if (typeof powerVoltageCustomInput.select === 'function') {
                        powerVoltageCustomInput.select();
                    }
                    return;
                }
                commitVoltage(parseFloat(powerVoltageSelect.value) || 0, false);
            });
            powerVoltageCustomInput.addEventListener('change', () => {
                // A custom voltage is whole volts, 1 or more, up to the
                // box's max (1000, index.html). An emptied box, 0, a
                // negative figure, a fraction (0.5, 1e-9), text or 100000
                // is not a screen voltage: the figure in force goes back
                // in the box and nothing is committed.
                const raw = String(powerVoltageCustomInput.value || '').trim();
                const val = raw === '' ? NaN : Number(raw);
                const max = parseFloat(powerVoltageCustomInput.getAttribute('max')) || Infinity;
                if (!Number.isInteger(val) || val < 1 || val > max) {
                    const cur = parseFloat(this.currentLayer
                        && this.currentLayer.powerVoltage) || 0;
                    if (cur > 0) powerVoltageCustomInput.value = cur;
                    return;
                }
                commitVoltage(val, true);
                // The box shows the figure that was COMMITTED, not the
                // text that was typed: "120.0" commits 120 and used to
                // sit in the box as "120.0" until the sidebar redrew.
                powerVoltageCustomInput.value = val;
            });
        }

        if (powerAmperageSelect && powerAmperageCustomInput) {
            powerAmperageSelect.addEventListener('change', () => {
                updatePowerAmperageUI();
                const val = powerAmperageSelect.value === 'custom'
                    ? parseFloat(powerAmperageCustomInput.value) || 0
                    : parseFloat(powerAmperageSelect.value) || 0;
                this.applyToSelectedLayers(layer => {
                    layer.powerAmperage = val;
                    if (powerAmperageSelect.value === 'custom') {
                        layer.powerAmperageCustom = val;
                    }
                });
                this.saveClientSideProperties();
                this.updatePowerCapacityDisplay();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Power Amperage');
                window.canvasRenderer.render();
            });
            powerAmperageCustomInput.addEventListener('change', () => {
                const val = parseFloat(powerAmperageCustomInput.value) || 0;
                this.applyToSelectedLayers(layer => {
                    layer.powerAmperage = val;
                    layer.powerAmperageCustom = val;
                });
                this.saveClientSideProperties();
                this.updatePowerCapacityDisplay();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Power Amperage');
                window.canvasRenderer.render();
            });
        }

        if (powerPanelWattsInput) {
            powerPanelWattsInput.addEventListener('change', () => {
                const parsed = this.evaluateNumericExpression(powerPanelWattsInput.value);
                // An emptied field is no power (owner, 2026-11-16: "panels
                // with no power have no power"), the way a library panel
                // with none published lands; it is not a typing mistake.
                const emptied = String(powerPanelWattsInput.value || '').trim() === '';
                // A 0 (or less) is the same as an empty box (owner,
                // 2026-11-17: "type 0 is same as blank"), as Weight per
                // Panel reads it: no power figure, and the box empties.
                const none = emptied || (parsed !== null && !(parsed > 0));
                const val = none ? null : (parsed === null ? 0 : parsed);
                // Write the resolved number back so the field shows the result
                if (none) powerPanelWattsInput.value = '';
                else if (parsed !== null) powerPanelWattsInput.value = this._formatEvaluatedNumber(parsed);
                // v0.11.0: class, not an inline outline - Enter fires `change`
                // while the field still has focus and theme.css forces
                // `input:focus { outline:none !important }`, so the cue never showed.
                powerPanelWattsInput.classList.toggle('invalid', parsed === null && !emptied);
                this.applyToSelectedLayers(layer => {
                    layer.panelWatts = val;
                });
                this.saveClientSideProperties();
                this.updatePowerCapacityDisplay();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Panel Watts');
                window.canvasRenderer.render();
            });
        }

        // A panel's AVERAGE watts (owner, 2026-12-01): typed, or filled
        // from the library on a pick. Empty or 0 is none, as Watts per
        // Panel reads it. Screens planned by average repack on it.
        const powerPanelWattsAvgInput = document.getElementById('power-panel-watts-avg');
        if (powerPanelWattsAvgInput) {
            powerPanelWattsAvgInput.addEventListener('change', () => {
                const parsed = this.evaluateNumericExpression(powerPanelWattsAvgInput.value);
                const emptied = String(powerPanelWattsAvgInput.value || '').trim() === '';
                const none = emptied || (parsed !== null && !(parsed > 0));
                powerPanelWattsAvgInput.classList.toggle('invalid', parsed === null && !emptied);
                if (parsed === null && !emptied) return;
                const val = none ? null : parsed;
                powerPanelWattsAvgInput.value = none ? '' : this._formatEvaluatedNumber(parsed);
                const carry = this._cableCarryBegin(this.getSettingsLayers());
                this.applyToSelectedLayers(layer => {
                    layer.panelWattsAvg = val;
                });
                this._cableCarryApply(carry);
                this.saveClientSideProperties();
                this.updatePowerCapacityDisplay();
                this.updateLayers([...new Set([...this.getSettingsLayers(), ...carry.changed])],
                    true, 'Change Average Watts');
                this._cableCarrySay(carry);
                window.canvasRenderer.render();
            });
        }

        // Brightness (owner, 2026-12-25, #133): the screen's brightness,
        // whole percent 0 to 100. It lowers the power planned
        // (brightnessWatts), so an automatic screen repacks on it the way
        // it does on its watts; a hand-drawn one keeps its circuits. A
        // figure every picked screen already has commits nothing; blank,
        // text or past 0 to 100 puts back the figure in force. Locked
        // screens are held by the funnel and named in its error.
        const powerBrightnessInput = document.getElementById('power-brightness');
        if (powerBrightnessInput) {
            powerBrightnessInput.addEventListener('change', () => {
                const raw = String(powerBrightnessInput.value || '').trim().replace(/%$/, '').trim();
                const n = raw === '' ? NaN : Number(raw);
                const ok = Number.isFinite(n) && n >= 0 && n <= 100;
                powerBrightnessInput.classList.toggle('invalid', !ok && raw !== '');
                const picked = this.getSettingsLayers()
                    .filter(l => l && (l.type || 'screen') === 'screen');
                if (!ok) {
                    const first = picked.length ? this.screenBrightnessPct(picked[0]) : 100;
                    const same = picked.every(l => this.screenBrightnessPct(l) === first);
                    powerBrightnessInput.value = same ? String(first) : '';
                    return;
                }
                const val = Math.round(n);
                powerBrightnessInput.value = String(val);
                if (!picked.some(l => this.screenBrightnessPct(l) !== val)) return;
                const carry = this._cableCarryBegin(this.getSettingsLayers());
                this.applyToSelectedLayers(layer => {
                    if ((layer.type || 'screen') !== 'screen') return;
                    layer.powerBrightness = val;
                });
                this._cableCarryApply(carry);
                this.saveClientSideProperties();
                this.updatePowerCapacityDisplay();
                this.updateLayers([...new Set([...this.getSettingsLayers(), ...carry.changed])],
                    true, 'Change Brightness');
                this._cableCarrySay(carry);
                window.canvasRenderer.render();
            });
        }

        // Idle power per panel (owner, 2026-12-25): the panel's draw lit at
        // 0%, in watts, blank by default and never guessed. It is the
        // PANEL's, so a figure typed here goes to every screen hanging the
        // same panel (samePanelScreens), the picked ones and the rest; an
        // emptied box or 0 makes it blank again. Locked screens among them
        // are held and named in the one error, as for Watts per Panel.
        const powerPanelWattsIdleInput = document.getElementById('power-panel-watts-idle');
        if (powerPanelWattsIdleInput) {
            powerPanelWattsIdleInput.addEventListener('change', () => {
                const parsed = this.evaluateNumericExpression(powerPanelWattsIdleInput.value);
                const emptied = String(powerPanelWattsIdleInput.value || '').trim() === '';
                const none = emptied || (parsed !== null && !(parsed > 0));
                powerPanelWattsIdleInput.classList.toggle('invalid', parsed === null && !emptied);
                if (parsed === null && !emptied) return;
                const val = none ? null : parsed;
                powerPanelWattsIdleInput.value = none ? '' : this._formatEvaluatedNumber(parsed);
                const picked = this.getSettingsLayers()
                    .filter(l => l && (l.type || 'screen') === 'screen');
                const targets = [...new Set(picked.flatMap(l => this.samePanelScreens(l)))];
                const idleOf = (l) => (parseFloat(l.panelWattsIdle) > 0 ? parseFloat(l.panelWattsIdle) : null);
                if (!targets.some(l => idleOf(l) !== val)) return;
                const carry = this._cableCarryBegin(targets);
                this.applyToSelectedLayers(layer => {
                    layer.panelWattsIdle = val;
                }, { layers: targets });
                this._cableCarryApply(carry);
                this.saveClientSideProperties();
                this.updatePowerCapacityDisplay();
                this.updateLayers([...new Set([...targets, ...carry.changed])],
                    true, 'Change Idle Power');
                this._cableCarrySay(carry);
                window.canvasRenderer.render();
            });
        }

        // Plan circuits by average power (owner, 2026-12-01): per screen,
        // off by default. The automatic circuits repack at the panels'
        // average, and read at it (circuitReadsAverage).
        const powerPlanAverageCheckbox = document.getElementById('power-plan-average');
        if (powerPlanAverageCheckbox) {
            powerPlanAverageCheckbox.addEventListener('change', () => {
                const carry = this._cableCarryBegin(this.getSettingsLayers());
                this.applyToSelectedLayers(layer => {
                    layer.powerPlanAverage = powerPlanAverageCheckbox.checked;
                });
                this._cableCarryApply(carry);
                this.saveClientSideProperties();
                this.updatePowerCapacityDisplay();
                this.updateLayers([...new Set([...this.getSettingsLayers(), ...carry.changed])],
                    true, 'Change Power Mode');
                this._cableCarrySay(carry);
                window.canvasRenderer.render();
            });
        }

        if (powerLineWidthInput) {
            powerLineWidthInput.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.powerLineWidth = parseInt(powerLineWidthInput.value, 10) || 8;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Power Line Width');
                window.canvasRenderer.render();
            });
        }

        if (powerLabelSizeInput) {
            powerLabelSizeInput.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.powerLabelSize = parseInt(powerLabelSizeInput.value, 10) || 14;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Power Label Size');
                window.canvasRenderer.render();
            });
        }

        if (powerMaximizeCheckbox) {
            powerMaximizeCheckbox.addEventListener('change', () => {
                // The circuits renumber: each cable stays with its cabinets
                // (_cableCarryBegin, owner 2026-11-04).
                const carry = this._cableCarryBegin(this.getSettingsLayers());
                this.applyToSelectedLayers(layer => {
                    layer.powerMaximize = powerMaximizeCheckbox.checked;
                    if (powerMaximizeCheckbox.checked) {
                        layer.powerOrganized = false;
                    }
                });
                this._cableCarryApply(carry);
                this.saveClientSideProperties();
                this.updatePowerCapacityDisplay();
                if (powerOrganizedCheckbox && powerMaximizeCheckbox.checked) {
                    powerOrganizedCheckbox.checked = false;
                }
                this.updateLayers([...new Set([...this.getSettingsLayers(), ...carry.changed])],
                    true, 'Change Power Mode');
                this._cableCarrySay(carry);
                window.canvasRenderer.render();
            });
        }

        if (powerOrganizedCheckbox) {
            powerOrganizedCheckbox.addEventListener('change', () => {
                const carry = this._cableCarryBegin(this.getSettingsLayers());
                this.applyToSelectedLayers(layer => {
                    layer.powerOrganized = powerOrganizedCheckbox.checked;
                    if (powerOrganizedCheckbox.checked) {
                        layer.powerMaximize = false;
                    }
                });
                this._cableCarryApply(carry);
                this.saveClientSideProperties();
                this.updatePowerCapacityDisplay();
                if (powerMaximizeCheckbox && powerOrganizedCheckbox.checked) {
                    powerMaximizeCheckbox.checked = false;
                }
                this.updateLayers([...new Set([...this.getSettingsLayers(), ...carry.changed])],
                    true, 'Change Power Mode');
                this._cableCarrySay(carry);
                window.canvasRenderer.render();
            });
        }

        // Circuit order: Across first | Down first (powerNumberOrder). Only the
        // numbers move; which cabinets share a circuit never does.
        document.querySelectorAll('#power-number-order-row [data-order]').forEach(btn => {
            btn.addEventListener('click', () => {
                const order = btn.getAttribute('data-order');
                // Only the numbers move: each cable stays with its cabinets.
                const carry = this._cableCarryBegin(this.getSettingsLayers());
                this.applyToSelectedLayers(layer => {
                    layer.powerNumberOrder = order;
                });
                this._circuitTailCache = null;
                this._cableCarryApply(carry);
                this.saveClientSideProperties();
                this.updatePowerCapacityDisplay();
                this.updateLayers([...new Set([...this.getSettingsLayers(), ...carry.changed])],
                    true, 'Change Circuit Order');
                this._cableCarrySay(carry);
                window.canvasRenderer.render();
            });
        });

        if (powerRandomColorsCheckbox) {
            powerRandomColorsCheckbox.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.powerRandomColors = powerRandomColorsCheckbox.checked;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Toggle Power Random Colors');
                window.canvasRenderer.render();
            });
        }
        if (powerColorCodedViewCheckbox) {
            powerColorCodedViewCheckbox.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.powerColorCodedView = powerColorCodedViewCheckbox.checked;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Toggle Power Color Coding');
                updatePowerCircuitColorSection();
                window.canvasRenderer.render();
            });
        }
        if (powerCircuitColorSelectAll) {
            powerCircuitColorSelectAll.addEventListener('click', () => setPowerCircuitLetterSelection(true));
        }
        if (powerCircuitColorDeselectAll) {
            powerCircuitColorDeselectAll.addEventListener('click', () => setPowerCircuitLetterSelection(false));
        }
        if (powerCircuitColorApply) {
            powerCircuitColorApply.addEventListener('click', () => {
                const selectedLetters = getSelectedPowerCircuitLetters();
                if (!selectedLetters.length) return;
                let colorToApply = (powerCircuitColorPreset && powerCircuitColorPreset.value !== 'custom')
                    ? powerCircuitColorPreset.value
                    : (powerCircuitColorCustomHex ? powerCircuitColorCustomHex.value : '#FF0000');
                colorToApply = this.normalizeHexColor(colorToApply, '#FF0000');
                this.applyToSelectedLayers(layer => {
                    const colors = this.normalizePowerCircuitColors(layer.powerCircuitColors);
                    selectedLetters.forEach(letter => {
                        colors[letter] = colorToApply;
                    });
                    layer.powerCircuitColors = colors;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Circuit Colors');
                updatePowerCircuitColorSection();
                window.canvasRenderer.render();
            });
        }
        if (powerCircuitColorPreset && powerCircuitColorCustomHex) {
            powerCircuitColorPreset.addEventListener('change', () => {
                if (powerCircuitColorPreset.value !== 'custom' && powerCircuitColorCustomHex) {
                    powerCircuitColorCustomHex.value = this.normalizeHexColor(powerCircuitColorPreset.value, '#FF0000');
                    if (powerCircuitColorCustom) powerCircuitColorCustom.value = powerCircuitColorCustomHex.value;
                }
            });
        }
        setupColorPickerWithHex('power-circuit-color-custom', 'power-circuit-color-custom-hex', () => {});
        if (showDataFlowPortInfoEl) {
            showDataFlowPortInfoEl.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.showDataFlowPortInfo = showDataFlowPortInfoEl.checked;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Toggle Port Info Labels');
                window.canvasRenderer.render();
            });
        }
        if (showDataFlowPortLoadEl) {
            showDataFlowPortLoadEl.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.showDataFlowPortLoad = showDataFlowPortLoadEl.checked;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Toggle Port Load Labels');
                window.canvasRenderer.render();
            });
        }
        if (showPowerCircuitInfoEl) {
            showPowerCircuitInfoEl.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.showPowerCircuitInfo = showPowerCircuitInfoEl.checked;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Toggle Circuit Info Labels');
                window.canvasRenderer.render();
            });
        }
        // Same shape as Show Circuit Info: one checkbox writes every selected
        // screen, one history step. It hides only the tag text - the
        // bracket stays, since the user wanted the TEXT gone, not the
        // share ("disable the twofer/3fer text", 2026-09-06).
        if (showPowerNferTagsEl) {
            showPowerNferTagsEl.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.showPowerNferTags = showPowerNferTagsEl.checked;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Toggle 2fer / 3fer Tags');
                window.canvasRenderer.render();
            });
        }
        // The circuit amps switch, same shape: every selected screen, one
        // history step. Default off (owner, 2026-12-18): "the show amps
        // should be just for any power circuit ... but again only when
        // checked". Checked, every circuit's tag reads its amps against
        // its breaker (canvas-power _circuitAmpsReading).
        if (showPowerCircuitAmpsEl) {
            showPowerCircuitAmpsEl.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.showPowerCircuitAmps = showPowerCircuitAmpsEl.checked;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Toggle Circuit Amps');
                window.canvasRenderer.render();
            });
        }
        // The cable tag switch, same shape: every selected screen, one
        // history step. Default off - the tag is for "the docs per
        // screen" (2026-09-06), so it is turned on for the export.
        if (showPowerCableTagsEl) {
            showPowerCableTagsEl.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.showPowerCableTags = showPowerCableTagsEl.checked;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Toggle Cable Tags');
                window.canvasRenderer.render();
            });
        }
        // The data side's switch, the same shape: a port's snake name or
        // its own cable beside its label, off by default ("the same option
        // for data homeruns", 2026-09-06).
        if (showDataCableTagsEl) {
            showDataCableTagsEl.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.showDataCableTags = showDataCableTagsEl.checked;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Toggle Data Tags');
                window.canvasRenderer.render();
            });
        }
        // The Jumpers rows under both switches (per-screen jumper lengths,
        // app-jumpers.js).
        if (typeof this.initJumperControls === 'function') this.initJumperControls();

        // Same rule as the ports side: the per-circuit list died with the
        // Power sidebar, so Apply Style restyles every circuit the shown
        // screen has. One circuit is renamed on its chip in the dock.
        const getSelectedPowerCircuits = () => {
            const layer = this.currentLayer;
            if (!layer || (layer.type || 'screen') !== 'screen') return [];
            const count = (typeof this.getLayerCircuitsRequired === 'function'
                ? this.getLayerCircuitsRequired(layer) : 0) || 0;
            return Array.from({ length: count }, (_, i) => i + 1);
        };

        if (powerLabelTemplateInput) {
            powerLabelTemplateInput.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.powerLabelTemplate = powerLabelTemplateInput.value || 'S1-#';
                });
                this.saveClientSideProperties();
                // The template is the bottom rung of the naming ladder, so it
                // renames every multi still on it - and the multis are what
                // name the circuits. Restating drops the prepared index first;
                // rendering the wall off a stale one is how this last showed
                // up as labels that were a frame behind.
                this._restateNaming();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Power Label Template');
            });
        }

        if (powerLabelApplyBtn) {
            powerLabelApplyBtn.addEventListener('click', () => {
                const targetLayers = this.getSettingsLayers();
                if (targetLayers.length === 0) return;
                const selectedCircuits = getSelectedPowerCircuits();
                if (selectedCircuits.length === 0) return;
                const ordered = [...selectedCircuits].sort((a, b) => a - b);
                const bulk = powerLabelBulkInput ? powerLabelBulkInput.value.trim() : '';
                if (!bulk) return;
                // Through the edit funnel: a locked screen is held as it
                // is and named (applyToSelectedLayers).
                this.applyToSelectedLayers(layer => {
                    if (!layer.powerLabelOverrides) layer.powerLabelOverrides = {};
                    ordered.forEach((circuitNum, index) => {
                        const groupIndex = index + 1;
                        layer.powerLabelOverrides[circuitNum] = bulk.replace('#', groupIndex);
                    });
                });
                this.saveClientSideProperties();
                this.updatePowerLabelEditor();
                this.updateLayers(targetLayers, true, 'Apply Power Labels');
                window.canvasRenderer.render();
            });
        }

        if (powerLabelClearBtn) {
            powerLabelClearBtn.addEventListener('click', () => {
                const targetLayers = this.getSettingsLayers();
                if (targetLayers.length === 0) return;
                const selectedCircuits = getSelectedPowerCircuits();
                if (selectedCircuits.length === 0) return;
                // Through the edit funnel: a locked screen is held as it
                // is and named (applyToSelectedLayers).
                this.applyToSelectedLayers(layer => {
                    selectedCircuits.forEach(circuitNum => {
                        if (layer.powerLabelOverrides) {
                            delete layer.powerLabelOverrides[circuitNum];
                        }
                    });
                });
                this.saveClientSideProperties();
                this.updatePowerLabelEditor();
                this.updateLayers(targetLayers, true, 'Clear Power Labels');
                window.canvasRenderer.render();
            });
        }

        if (powerCustomToggle) {
            this._armCustomToggleInput();
            powerCustomToggle.addEventListener('change', () => {
                if (!this.currentLayer) {
                    this.syncCustomModeControls();
                    return;
                }
                // Idempotent, and a reversed echo is ignored - see the data
                // toggle above.
                if (this._customToggleEcho('power', powerCustomToggle.checked)) {
                    this.syncCustomModeControls();
                    return;
                }
                this.toggleCustomPowerMode(powerCustomToggle.checked);
            });
        }
        // Routed through stepCustomPort - see the matching comment on the
        // data-flow Prev/Next above. It carries the v0.8.2 PUT (without it a
        // Mode Toggle would PUT a single-circuit collapsed view of
        // layer.powerCustomPaths) and the override-list pinning.
        this._armStepButton(powerCustomPrev);
        this._armStepButton(powerCustomNext);
        if (powerCustomPrev) {
            powerCustomPrev.addEventListener('click', () => {
                if (!this.currentLayer) return;
                // No ensure* here: stepCustomPort makes the state itself,
                // after its lock check - a locked screen took a `{}` write
                // from this line before the check ran.
                this.stepCustomPort(-1);
            });
        }
        if (powerCustomNext) {
            powerCustomNext.addEventListener('click', () => {
                if (!this.currentLayer) return;
                // No ensure* here: stepCustomPort makes the state itself,
                // after its lock check - a locked screen took a `{}` write
                // from this line before the check ran.
                this.stepCustomPort(1);
            });
        }
        if (powerCustomClearCircuit) {
            powerCustomClearCircuit.addEventListener('click', (e) => {
                // Mouse click drops focus - see the data Clear Port.
                this._dropPatternTileFocus(powerCustomClearCircuit, e);
                if (!this.currentLayer) return;
                // No ensure* here - see the data Clear Port.
                // A custom group's circuits are the wall owner's
                // (powerPathOwner) - the active one is cleared there.
                const owner = this.powerPathOwner(this.currentLayer);
                const circuitNum = owner.powerCustomIndex || 1;
                // This screen's circuit, and - whole - any peer's circuit of
                // the same number that lands here - see clearCustomRun. A
                // custom 2fer / 3fer is one circuit: every leg goes, in one
                // entry (clearCustomCircuit).
                // A clear that would move a locked screen's circuits on a
                // multi box it shares is put back whole (_lockedPowerTrial).
                const shared = this._lockedPowerTrial();
                const { touched, skipped } = this.clearCustomCircuit(owner, circuitNum);
                if (touched.length && !shared()) {
                    this.saveState('Power Custom Clear Circuit');
                    this.saveClientSideProperties();
                    this.updateLayers(this._persistWith(touched));
                }
                this._showLockedError(skipped);
                this.updateCustomPowerUI();
                window.canvasRenderer.render();
            });
        }
        if (powerCustomClearAll) {
            powerCustomClearAll.addEventListener('click', (e) => {
                this._dropPatternTileFocus(powerCustomClearAll, e);
                if (!this.currentLayer) return;
                // Overrides go with their paths - see the data Clear All. On a
                // grouped screen the whole wall clears (clearAllCustomRuns).
                const shared = this._lockedPowerTrial();
                const { touched, skipped } = this.clearAllCustomRuns(this.currentLayer, 'power');
                this.powerCustomSelection.clear();
                if (touched.length && !shared()) {
                    this.saveState('Power Custom Clear All');
                    this.saveClientSideProperties();
                    this.updateLayers(this._persistWith(touched));
                }
                this._showLockedError(skipped);
                this.updateCustomPowerUI();
                window.canvasRenderer.render();
            });
        }
        if (powerCustomClearSelection) {
            powerCustomClearSelection.addEventListener('click', () => {
                this.powerCustomSelection.clear();
                this.updateCustomPowerUI();
                window.canvasRenderer.render();
            });
        }
        if (powerCustomActive) {
            powerCustomActive.addEventListener('change', () => {
                if (!this.currentLayer) return;
                // The active circuit of a custom group is the wall owner's
                // (powerPathOwner).
                const owner = this.powerPathOwner(this.currentLayer);
                // The field reads and takes the CIRCUIT on a custom wall:
                // 5 is the fifth circuit, a 3fer's legs counted once
                // (customCircuitRun), never the drawn run numbered 5.
                const shownNow = () => `${this.customCircuitShown(owner, owner.powerCustomIndex || 1)}`;
                const typed = parseInt(powerCustomActive.value, 10);
                const typedCircuit = (Number.isFinite(typed) && typed >= 1
                        && !this._isOverrideEditing(owner, 'power'))
                    ? this.customCircuitRun(owner, typed) : typed;
                // The number already active is no change, so no error.
                if (this._layerLocked(owner)
                        && typedCircuit === (owner.powerCustomIndex || 1)) return;
                if (this._lockedStepRefused(owner)) {
                    powerCustomActive.value = shownNow();
                    return;
                }
                this.ensureCustomPowerState(owner);
                const nextVal = typedCircuit;
                // Pinned to the override list while one is open - see the
                // data-flow input above.
                if (this._isOverrideEditing(owner, 'power')
                        && !this.getOverrideNums(owner, 'power').includes(nextVal)) {
                    powerCustomActive.value = shownNow();
                    return;
                }
                if (Number.isFinite(nextVal) && nextVal >= 1) {
                    owner.powerCustomIndex = nextVal;
                    if (this._overrideEditing && this._overrideEditing.kind === 'power'
                            && this._overrideEditing.layerId === owner.id) {
                        this._overrideEditing.num = nextVal;
                    }
                    this.saveState('Power Custom Circuit Change');
                    this.saveClientSideProperties();
                    this.updateLayers(this._pathPersistLayers(owner));
                    this.updateCustomPowerUI();
                    window.canvasRenderer.render();
                }
            });
        }
        // power custom debug removed
        
    }

    // The color pickers (data flow, arrows, ports, power lines / labels,
    // fill colors), label and screen-name sizes, transparent fill,
    // rotation, the beach picker and the gradient / palette editors.
    _wireColorsAndSizes() {
        // Data Flow Color
        setupColorPickerWithHex('data-flow-color', 'data-flow-color-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => {
                layer.dataFlowColor = val;
            });
            this.saveClientSideProperties();
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Data Flow Color', 400, 'data-flow-color');
            }
            window.canvasRenderer.render();
        });
        
        // Arrow Color
        setupColorPickerWithHex('arrow-color', 'arrow-color-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => {
                layer.arrowColor = val;
            });
            this.saveClientSideProperties();
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Arrow Color', 400, 'arrow-color');
            }
            window.canvasRenderer.render();
        });
        
        // Primary Color
        setupColorPickerWithHex('primary-color', 'primary-color-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => {
                layer.primaryColor = val;
            });
            this.saveClientSideProperties();
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Primary Port Color', 400, 'primary-color');
            }
            window.canvasRenderer.render();
        });

        // Primary Label Text Color
        setupColorPickerWithHex('primary-text-color', 'primary-text-color-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => {
                layer.primaryTextColor = val;
            });
            this.saveClientSideProperties();
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Primary Text Color', 400, 'primary-text-color');
            }
            window.canvasRenderer.render();
        });
        
        // Backup/Redundant Color
        setupColorPickerWithHex('backup-color', 'backup-color-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => {
                layer.backupColor = val;
            });
            this.saveClientSideProperties();
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Backup Port Color', 400, 'backup-color');
            }
            window.canvasRenderer.render();
        });

        // Backup/Redundant Label Text Color
        setupColorPickerWithHex('backup-text-color', 'backup-text-color-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => {
                layer.backupTextColor = val;
            });
            this.saveClientSideProperties();
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Backup Text Color', 400, 'backup-text-color');
            }
            window.canvasRenderer.render();
        });

        setupColorPickerWithHex('power-line-color', 'power-line-color-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => {
                layer.powerLineColor = val;
            });
            this.saveClientSideProperties();
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Power Line Color', 400, 'power-line-color');
            }
            window.canvasRenderer.render();
        });

        setupColorPickerWithHex('power-arrow-color', 'power-arrow-color-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => {
                layer.powerArrowColor = val;
            });
            this.saveClientSideProperties();
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Power Arrow Color', 400, 'power-arrow-color');
            }
            window.canvasRenderer.render();
        });

        setupColorPickerWithHex('power-label-bg-color', 'power-label-bg-color-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => {
                layer.powerLabelBgColor = val;
            });
            this.saveClientSideProperties();
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Power Label Background', 400, 'power-label-bg-color');
            }
            window.canvasRenderer.render();
        });

        setupColorPickerWithHex('power-label-text-color', 'power-label-text-color-hex', (val, isFinal) => {
            this.applyToSelectedLayers(layer => {
                layer.powerLabelTextColor = val;
            });
            this.saveClientSideProperties();
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Power Label Text Color', 400, 'power-label-text-color');
            }
            window.canvasRenderer.render();
        });
        
        const labelSizeInput = document.getElementById('label-size');
        if (labelSizeInput) {
            labelSizeInput.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.dataFlowLabelSize = parseInt(labelSizeInput.value) || 12;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Data Flow Label Size');
                window.canvasRenderer.render();
            });
        }
        
        // Screen Name Size - Data Flow tab (uses screen-name-size id)
        const screenNameSizeInput = document.getElementById('screen-name-size');
        if (screenNameSizeInput) {
            screenNameSizeInput.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.screenNameSizeDataFlow = parseInt(screenNameSizeInput.value) || 30;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Screen Name Size');
                window.canvasRenderer.render();
            });
        }
        
        // Screen Name Size - Cabinet ID tab
        const screenNameSizeCabinetInput = document.getElementById('screen-name-size-cabinet');
        if (screenNameSizeCabinetInput) {
            screenNameSizeCabinetInput.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.screenNameSizeCabinet = parseInt(screenNameSizeCabinetInput.value) || 30;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Screen Name Size');
                window.canvasRenderer.render();
            });
        }
        
        // Screen Name Size - Header/Footer tab
        const screenNameSizeRiggingInput = document.getElementById('screen-name-size-rigging');
        if (screenNameSizeRiggingInput) {
            screenNameSizeRiggingInput.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.screenNameSizeRigging = parseInt(screenNameSizeRiggingInput.value) || 30;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Screen Name Size');
                window.canvasRenderer.render();
            });
        }

        // Screen Name Size - Power tab
        const screenNameSizePowerInput = document.getElementById('screen-name-size-power');
        if (screenNameSizePowerInput) {
            screenNameSizePowerInput.addEventListener('change', () => {
                this.applyToSelectedLayers(layer => {
                    layer.screenNameSizePower = parseInt(screenNameSizePowerInput.value) || 30;
                });
                this.saveClientSideProperties();
                this.updateLayers(this.getSettingsLayers(), true, 'Change Screen Name Size');
                window.canvasRenderer.render();
            });
        }
        
        // Labels color and font size
        //
        // #labels-color is NOT wired here. setupColorPickerWithHex already
        // owns it (search "Labels color with hex sync"), the way it owns every
        // other color picker in the sidebar: write the value, render, and on
        // a COMMIT record one debounced undo step. A plain change listener
        // here called updateLayerFromInputs() -> saveState() as well, and
        // saveState() flushes the pending debounce first - so one color
        // commit landed two snapshots that BOTH already held the new color,
        // and the first Ctrl+Z did nothing.
        const labelsFontSizeInput = document.getElementById('labels-fontsize');
        if (labelsFontSizeInput) {
            labelsFontSizeInput.addEventListener('change', () => {
                if (this.currentLayer) {
                    this.updateLayerFromInputs();
                }
            });
        }
        
        // Color pickers with hex input sync
        setupColorPickerWithHex('color1-picker', 'color1-hex', (val, isFinal) => {
            const rgb = this.hexToRgb(val);
            const qpBefore = this._qpColorsSig ? this._qpColorsSig() : null;
            this.applyToSelectedLayers(layer => {
                layer.color1 = rgb;
            });
            window.canvasRenderer.render();
            // Quick Palettes are built around the screen's colors: a
            // color changed here builds the eight again around it.
            if (this._qpColorsEdited) this._qpColorsEdited(qpBefore);
            // Native <input type=color> fires 'change' continuously while the
            // system picker is dragged, so record ONE coalesced undo step per
            // drag (debounced) instead of one per frame - the latter buries the
            // real history under dozens of 1-value color steps.
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Fill Color', 400, 'color1-picker');
            }
        });
        setupColorPickerWithHex('color2-picker', 'color2-hex', (val, isFinal) => {
            const rgb = this.hexToRgb(val);
            const qpBefore = this._qpColorsSig ? this._qpColorsSig() : null;
            this.applyToSelectedLayers(layer => {
                layer.color2 = rgb;
            });
            window.canvasRenderer.render();
            if (this._qpColorsEdited) this._qpColorsEdited(qpBefore);
            if (isFinal) {
                this.updateLayers(this.getSettingsLayers());
                this.debouncedSaveState('Change Fill Color', 400, 'color2-picker');
            }
        });

        // Transparent (no fill) override: render cabinets see-through so only
        // borders and labels draw. Applies to Pixel Map / Show Look fills.
        const transparentFillEl = document.getElementById('transparent-fill');
        if (transparentFillEl) {
            transparentFillEl.addEventListener('change', () => {
                const checked = transparentFillEl.checked;
                this.applyToSelectedLayers(layer => { layer.transparentFill = checked; });
                window.canvasRenderer.render();
                this.updateLayers(this.getSettingsLayers(), true, 'Toggle Transparent Fill');
            });
        }

        // v0.9.3: screen rotation (Pixel Map / Cabinet ID). 0/90/180/270.
        const screenRotationEl = document.getElementById('screen-rotation');
        if (screenRotationEl) {
            screenRotationEl.addEventListener('change', () => {
                const deg = parseInt(screenRotationEl.value, 10) || 0;
                this.applyToSelectedLayers(layer => { layer.rotation = deg; });
                window.canvasRenderer.render();
                // X and Y show the turned footprint's top-left, which a turn
                // moves: Screen Info shows where the screen sits now, not
                // where it sat before the turn.
                this.loadLayerToInputs();
                this.updateLayers(this.getSettingsLayers(), true, 'Rotate Screen');
            });
        }

        // Turn labels with the screen (owner, 2026-12-01): off, a turned
        // screen's writing reads upright; on, it turns with the screen.
        // Written to every selected screen, that field alone; a locked one
        // is held and named (applyToSelectedLayers).
        const rotateLabelsEl = document.getElementById('screen-rotate-labels');
        if (rotateLabelsEl) {
            rotateLabelsEl.addEventListener('change', () => {
                const on = !!rotateLabelsEl.checked;
                rotateLabelsEl.indeterminate = false;
                this.applyToSelectedLayers(layer => { layer.rotateLabels = on; });
                window.canvasRenderer.render();
                this.updateLayers(this.getSettingsLayers(), true, 'Turn Labels With Screen');
            });
        }

        // Turn X/Y with the screen (owner, 2026-12-05): the corner X,Y
        // readouts' own checkbox, apart from the labels'. Off, they read level
        // on a turned screen; on, they turn with it (canvas-labels.js
        // _cornerReadoutTurn). The same one field to every selected screen,
        // a locked one held and named.
        const rotateXYEl = document.getElementById('screen-rotate-xy');
        if (rotateXYEl) {
            rotateXYEl.addEventListener('change', () => {
                const on = !!rotateXYEl.checked;
                rotateXYEl.indeterminate = false;
                this.applyToSelectedLayers(layer => { layer.rotateXY = on; });
                window.canvasRenderer.render();
                this.updateLayers(this.getSettingsLayers(), true, 'Turn X/Y With Screen');
            });
        }

        // Beaches (2026-09-08): the Screen Info picker - pick one of the
        // project's beaches or make one; one 'Set Beach' entry either way.
        if (typeof this.setupBeachPicker === 'function') this.setupBeachPicker();

        // v0.8.7.8: gradient overlay editor (standard multi-stop).
        this.setupGradientEditor();
        // v0.8.7.8: multi-color cabinet palette editor.
        this.setupPaletteEditor();
        // Quick Palettes: eight one-click pairs and the Hue slider.
        if (typeof this.setupQuickPalettes === 'function') this.setupQuickPalettes();
        
    }

    // The toolbar Canvas Size: W x H fields, written to the active canvas,
    // the list of common sizes and the Match Screens button beside them.
    _wireToolbarRaster() {
        const rasterWidthInput = document.getElementById('toolbar-raster-width');
        const rasterHeightInput = document.getElementById('toolbar-raster-height');
        
        if (rasterWidthInput) {
            rasterWidthInput.addEventListener('change', () => {
                const width = evaluateMathExpression(rasterWidthInput.value) || 1920;
                rasterWidthInput.value = width;
                // Slice 6: the toolbar Raster: W x H field is the active
                // canvas's raster (Pixel Map raster on pixel-map / cabinet-id;
                // Show Look raster on show-look / data / power). Writes go
                // straight to the active canvas via PUT /api/canvas/<id>,
                // no project-root mirror, no _mirrorRasterToActiveCanvas hack.
                //
                // While show raster equals pixel raster ("linked"), changing
                // the pixel raster also updates the show raster, Show Look
                // tracks Pixel Map by default until the user splits them.
                const renderer = window.canvasRenderer;
                const isShow = renderer.isShowLookView();
                this._writeToolbarRasterToActiveCanvas('width', width, isShow);
                renderer.render();
            });
        }

        if (rasterHeightInput) {
            rasterHeightInput.addEventListener('change', () => {
                const height = evaluateMathExpression(rasterHeightInput.value) || 1080;
                rasterHeightInput.value = height;
                const renderer = window.canvasRenderer;
                const isShow = renderer.isShowLookView();
                this._writeToolbarRasterToActiveCanvas('height', height, isShow);
                renderer.render();
            });
        }
        
        const sizeList = document.getElementById('canvas-size-list');
        if (sizeList) {
            sizeList.addEventListener('change', () => {
                const [width, height] = sizeList.value.split('x').map(Number);
                this.pickCanvasSize(width, height);
            });
            // On Windows and Linux an arrow key in a closed list takes the
            // next choice at once, so the canvas would be resized, saved and
            // given an undo step at every size passed. The arrow opens the
            // list instead, as it does on a Mac; Enter takes one.
            sizeList.addEventListener('keydown', (e) => {
                if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                if (e.altKey || typeof sizeList.showPicker !== 'function') return;
                try {
                    sizeList.showPicker();
                    e.preventDefault();
                } catch (_) { /* the browser's own way */ }
            });
        }

        // Match Screens: the canvas takes its visible screens' right and
        // bottom edges, written through the same path as the fields.
        const matchBtn = document.getElementById('btn-match-screens');
        if (matchBtn) {
            matchBtn.addEventListener('click', () => { this.matchCanvasToScreens(); });
        }

        // Note: loadRasterSize() is called in init() before setupEventListeners

    }

    // New / Open / Save / Preferences / Export buttons and the whole
    // export modal: option preview, format-specific rows, confirm, and
    // the backdrop close.
    _wireExportAndPrefs() {
        // New asks about unsaved changes, as File > New does
        // (app-project-io requestNewProject).
        document.getElementById('btn-new').addEventListener('click', () => {
            this.requestNewProject();
        });
        
        document.getElementById('btn-open').addEventListener('click', () => {
            this.loadProjectFromFile();
        });
        
        document.getElementById('btn-save').addEventListener('click', () => {
            this.saveProjectToFile();
        });
        
        document.getElementById('btn-preferences').addEventListener('click', () => {
            this.openPreferencesModal();
        });

        // Output to Display beside Preferences (Matt, 2026-11-17): the View
        // menu item's action, and that item's state. Whatever hides or
        // disables the item hides or disables the button with it.
        const outBtn = document.getElementById('btn-output-display');
        const outItem = document.querySelector('#menu-view [data-action="output-to-display"]');
        if (outBtn && outItem) {
            const sync = () => {
                outBtn.hidden = outItem.style.display === 'none' || outItem.hidden;
                outBtn.disabled = outItem.classList.contains('menu-disabled');
            };
            sync();
            new MutationObserver(sync).observe(outItem, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
            outBtn.addEventListener('click', () => {
                sync();
                if (outBtn.hidden || outBtn.disabled) return;
                this.handleMenuAction('output-to-display');
            });
        }

        document.getElementById('btn-export').addEventListener('click', () => {
            this.openExportModal();
        });
        
        // Update preview when options change
        ['export-name', 'export-format', 'export-pixel-map', 'export-cabinet-id', 'export-show-look', 'export-data-flow', 'export-power', 'export-rigging',
         'export-suffix-pixel-map', 'export-suffix-cabinet-id', 'export-suffix-show-look', 'export-suffix-data-flow', 'export-suffix-power', 'export-suffix-rigging'].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.addEventListener('change', () => {
                    this.saveExportSuffixesFromUI();
                    this.updateExportPreview();
                });
                el.addEventListener('input', () => {
                    this.saveExportSuffixesFromUI();
                    this.updateExportPreview();
                });
            }
        });

        // v0.8.7: PSD-only Resolution Scale row. Hide it for any other
        // format so the option only surfaces when it actually applies.
        const _toggleScaleRow = () => {
            const formatEl = document.getElementById('export-format');
            const scaleRow = document.getElementById('export-scale-row');
            if (!formatEl || !scaleRow) return;
            scaleRow.style.display = (formatEl.value === 'psd') ? '' : 'none';
            // The PSD layers row (one per screen / elements) shows with it.
            const psdLayersRow = document.getElementById('export-psd-layers-row');
            if (psdLayersRow) psdLayersRow.style.display = (formatEl.value === 'psd') ? '' : 'none';
        };
        const _formatEl = document.getElementById('export-format');
        if (_formatEl) {
            _formatEl.addEventListener('change', _toggleScaleRow);
            _toggleScaleRow();
            // The pull-sheet format swaps the picture sections for its own
            // (jumper names, engineer, rev) - app-pull-list.js.
            if (typeof this.syncPullSheetControls === 'function') {
                _formatEl.addEventListener('change', () => this.syncPullSheetControls());
            }
        }
        if (typeof this.initPullSheetControls === 'function') this.initPullSheetControls();
        // The pull-sheet editor modal (File > Pull Sheet…, and the dialog's
        // "Edit rows…") - app-pull-sheet-editor.js.
        if (typeof this.initPullSheetEditor === 'function') this.initPullSheetEditor();
        // The Cable Labels window (File > Cable Labels…) - app-cable-labels.js.
        if (typeof this.initCableLabels === 'function') this.initCableLabels();
        // The binder's own section (scope, palette, maps, pages) - app-binder.js.
        if (typeof this.initBinderControls === 'function') this.initBinderControls();
        // 3D PNG's own section (view, size, background) and the 3D tab's
        // Export PNG button - app-stage3d-png.js. After the binder's, so its
        // sync has the last word on which sections show.
        if (typeof this.initStage3dPngControls === 'function') this.initStage3dPngControls();
        
        document.getElementById('export-cancel').addEventListener('click', () => {
            document.getElementById('export-modal').style.display = 'none';
        });
        
        // A Rev (or any field) still being typed in commits before the
        // export reads it (helpers.js commitEditOnPress).
        commitEditOnPress(document.getElementById('export-confirm'));
        document.getElementById('export-confirm').addEventListener('click', async () => {
            const projectName = document.getElementById('export-name').value.trim() || 'Project';
            const format = document.getElementById('export-format').value;
            sendClientLog('export_capabilities', {
                hasSaveFilePicker: this.supportsFilePickerAPIs(),
                hasDirectoryPicker: this.supportsDirectoryPickerAPIs(),
                format
            });
            
            // Pull sheet: no rendered views - the list is built from the
            // project and the workbook comes back from the server. Saved
            // through the same picker path the PDF uses.
            if (format === 'pull-sheet') {
                document.getElementById('export-modal').style.display = 'none';
                document.getElementById('status-message').textContent = _t('Exporting pull sheet...');
                try {
                    await this.exportPullSheet(projectName);
                    document.getElementById('status-message').textContent = _t('Export complete!');
                    setTimeout(() => { document.getElementById('status-message').textContent = _t('Ready'); }, 3000);
                } catch (error) {
                    console.error('Pull sheet export error:', error);
                    document.getElementById('status-message').textContent = _t('Export failed!');
                    sendClientLog('export_failed', { message: error.message, format: 'pull-sheet' });
                    if (typeof this._toast === 'function') this._toast(error.message, true, 6000);
                }
                return;
            }

            // Binder: pages laid out on the client from the pull list and the
            // renderer's own maps, bound into one PDF (app-binder.js). Saved
            // through the same picker path every export takes.
            if (format === 'binder') {
                // A QR code with no good address: the dialog stays up and
                // says so beside the box (app-fiber-code.js)
                if (this.fiberCodePrints(this.readBinderOptions()) && !(await this.fiberCodeReady())) return;
                document.getElementById('export-modal').style.display = 'none';
                document.getElementById('status-message').textContent = _t('Exporting binder...');
                try {
                    // the dialog's own export: a whole-show one keeps its
                    // palette, maps and sheet checkboxes on the show
                    await this.exportBinder(projectName, { remember: true });
                    document.getElementById('status-message').textContent = _t('Export complete!');
                    setTimeout(() => { document.getElementById('status-message').textContent = _t('Ready'); }, 3000);
                } catch (error) {
                    console.error('Binder export error:', error);
                    document.getElementById('status-message').textContent = _t('Export failed!');
                    sendClientLog('export_failed', { message: error.message, format: 'binder' });
                    if (typeof this._toast === 'function') this._toast(error.message, true, 6000);
                }
                return;
            }

            // OBJ: one model per physical screen off the 3D stage, with the
            // .mtl and the Pixel Map PNGs it points at (app-obj-export.js).
            if (format === 'obj') {
                document.getElementById('export-modal').style.display = 'none';
                document.getElementById('status-message').textContent = _t('Exporting OBJ...');
                try {
                    await this.exportObj(projectName);
                    document.getElementById('status-message').textContent = _t('Export complete!');
                    setTimeout(() => { document.getElementById('status-message').textContent = _t('Ready'); }, 3000);
                } catch (error) {
                    console.error('OBJ export error:', error);
                    document.getElementById('status-message').textContent = _t('Export failed!');
                    sendClientLog('export_failed', { message: error.message, format: 'obj' });
                    if (typeof this._toast === 'function') this._toast(error.message, true, 6000);
                }
                return;
            }

            // 3D PNG: a picture of the 3D stage (app-stage3d-png.js). A size
            // the graphics card cannot draw is refused with the dialog up.
            if (format === 'png-3d') {
                await this.exportStage3dPngFromDialog(projectName);
                return;
            }

            // Resolume XML export, no views needed, just geometry
            if (format === 'resolume-xml') {
                document.getElementById('export-modal').style.display = 'none';
                document.getElementById('status-message').textContent = _t('Exporting Resolume XML...');
                try {
                    await this.exportResolumeXml(projectName);
                    document.getElementById('status-message').textContent = _t('Export complete!');
                    setTimeout(() => { document.getElementById('status-message').textContent = _t('Ready'); }, 3000);
                } catch (error) {
                    console.error('Resolume export error:', error);
                    document.getElementById('status-message').textContent = _t('Export failed!');
                    sendClientLog('export_failed', { message: error.message, format: 'resolume-xml' });
                }
                return;
            }

            // Get selected views
            const views = [];
            if (document.getElementById('export-pixel-map').checked) views.push('pixel-map');
            if (document.getElementById('export-cabinet-id').checked) views.push('cabinet-id');
            if (document.getElementById('export-show-look') && document.getElementById('export-show-look').checked) views.push('show-look');
            if (document.getElementById('export-data-flow').checked) views.push('data-flow');
            if (document.getElementById('export-power').checked) views.push('power');
            if (document.getElementById('export-rigging') && document.getElementById('export-rigging').checked) views.push('rigging');

            if (views.length === 0) {
                this._toast(_t('Pick at least one view to export.'), true);
                return;
            }
            if (views.includes('rigging')) {
                const misfit = this.riggingFitWarning();
                if (misfit) this._toast(misfit, true, 12000);
            }

            // Slice 11: collect selected canvas IDs from the dynamic
            // checklist. If the project has no canvases array (legacy /
            // pre-Slice-1 fallback), pass [null] so performExport treats it
            // as a single synthetic canvas using project-root raster dims,
            // matching v0.7 export behavior exactly.
            const canvasIds = this.getSelectedExportCanvasIds();
            if (canvasIds.length === 0) {
                this._toast(_t('Pick at least one canvas to export.'), true);
                return;
            }

            if (!this.supportsFilePickerAPIs() && !this.supportsDirectoryPickerAPIs() && !this._warnedNoFilePickerExport) {
                this._warnedNoFilePickerExport = true;
                sendClientLog('export_picker_apis_unavailable_warning', {});
            }

            document.getElementById('export-modal').style.display = 'none';
            document.getElementById('status-message').textContent = _t('Exporting...');

            try {
                await this.performExport(projectName, format, views, canvasIds);
                
                document.getElementById('status-message').textContent = _t('Export complete!');
                setTimeout(() => {
                    document.getElementById('status-message').textContent = _t('Ready');
                }, 3000);
            } catch (error) {
                console.error('Export error:', error);
                document.getElementById('status-message').textContent = _t('Export failed!');
                sendClientLog('export_failed', { message: error.message });
            }
        });
        
        // Close export modal only when press+release both happen on backdrop
        const exportModal = document.getElementById('export-modal');
        const exportModalContent = exportModal ? exportModal.querySelector('.modal-content') : null;
        let exportBackdropDown = false;
        if (exportModal) {
            exportModal.addEventListener('mousedown', (e) => {
                exportBackdropDown = e.target === exportModal;
            });
            exportModal.addEventListener('click', (e) => {
                if (e.target === exportModal && exportBackdropDown) {
                    exportModal.style.display = 'none';
                }
                exportBackdropDown = false;
            });
        }
        if (exportModalContent) {
            exportModalContent.addEventListener('mousedown', () => {
                exportBackdropDown = false;
            });
            exportModalContent.addEventListener('click', (e) => e.stopPropagation());
        }

    }
}

for (const k of Object.getOwnPropertyNames(_Wiring.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Wiring.prototype, k));
    }
}
