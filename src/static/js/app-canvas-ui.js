// app-canvas-ui: feature methods for LEDRasterApp (verbatim from the old
// monolithic app.js), attached to the prototype via the carrier class.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, holdDragOff, nameFieldEnter, escapeCovered } from './helpers.js';

class _CanvasUi {
    regroupLayersByCanvas(container) {
        const project = this.project;
        if (!project || !Array.isArray(project.canvases) || project.canvases.length === 0) return;
        const activeId = project.active_canvas_id;

        // Snapshot the existing rendered layer items, keyed by id, then clear.
        const layerNodes = new Map();
        container.querySelectorAll('.layer-item').forEach(el => {
            const lid = parseInt(el.dataset.layerId, 10);
            if (Number.isFinite(lid)) layerNodes.set(lid, el);
        });
        container.innerHTML = '';

        // v0.8.6.1: pick the layer's view-effective canvas so the sidebar
        // grouping matches what the canvas is rendering. Show Look / Data /
        // Power group by `show_canvas_id || canvas_id`; Pixel Map / Cabinet
        // ID group by `canvas_id`.
        const isShowView = !!(window.canvasRenderer && window.canvasRenderer.isShowLookView
            && window.canvasRenderer.isShowLookView());
        const layerCanvasId = (l) => (isShowView && l.show_canvas_id) ? l.show_canvas_id : l.canvas_id;

        // Sidebar shows canvases in array order, with each canvas's
        // (reverse-ordered) layers underneath, matches the existing
        // newest-on-top convention.
        project.canvases.forEach(canvas => {
            const group = this.buildCanvasGroupEl(canvas, activeId === canvas.id);
            container.appendChild(group);
            const body = group.querySelector('.canvas-group-body');

            // Append matching layer nodes in reverse render order
            // (standard, newest on top).
            const reversed = [...project.layers].reverse();
            reversed.forEach(layer => {
                if (layerCanvasId(layer) !== canvas.id) return;
                const node = layerNodes.get(layer.id);
                if (node) body.appendChild(node);
            });
        });
    }

    buildCanvasGroupEl(canvas, isActive) {
        const wrap = document.createElement('div');
        wrap.className = 'canvas-group' + (isActive ? ' active' : '');
        if (canvas.visible === false) wrap.classList.add('hidden');
        wrap.dataset.canvasId = canvas.id;
        wrap.style.setProperty('--canvas-color', canvas.color || '#4A90E2');

        wrap.innerHTML = `
            <div class="canvas-group-header" draggable="true" title="${_h('Click to activate · Drag to reorder')}">
                <span class="canvas-drag-handle" title="${_h('Drag to reorder')}">⋮⋮</span>
                <span class="canvas-color-swatch" style="background:${canvas.color || '#4A90E2'};"></span>
                <input class="canvas-name-input" type="text" value="${this._escapeAttr(canvas.name || 'Canvas')}" readonly>
                <button class="canvas-vis-btn" title="${_h('Toggle canvas visibility')}">${canvas.visible === false ? '👁‍🗨' : '👁'}</button>
                <button class="canvas-menu-btn" title="${_h('Canvas actions')}">⋮</button>
            </div>
            <div class="canvas-group-body"></div>
            <div class="canvas-group-footer">
                <button class="btn btn-secondary canvas-add-btn" title="${_h('Add a screen, image or text label to this canvas')}">${_h('+ Add')}</button>
            </div>
        `;
        this._wireCanvasGroupEl(wrap, canvas);
        return wrap;
    }

    // A canvas dropped on the Screens list outside every canvas block: the
    // space under the last block (the list fills the panel, so it is most of
    // an empty list), and the gaps between blocks. Nothing took a drop there,
    // so a canvas let go under the last block stayed put and said nothing
    // (1.6.0 QA, beta.6; owner: canvases drag to a new place, to the end too).
    // It goes before the first block below the drop, or last when there is
    // none. A drop on a block is the block's own (_wireCanvasGroupEl). The
    // list element outlives its contents, so this is wired once.
    _canvasDropSpot(list, y) {
        const blocks = [...list.querySelectorAll('.canvas-group')];
        const below = blocks.find(el => y < el.getBoundingClientRect().top);
        if (below) return { el: below, after: false };
        return blocks.length ? { el: blocks[blocks.length - 1], after: true } : null;
    }

    _wireCanvasListDrop() {
        const list = document.getElementById('layers-list');
        if (!list) return;
        const clear = () => list.querySelectorAll('.canvas-group.drag-before, .canvas-group.drag-after')
            .forEach(el => el.classList.remove('drag-before', 'drag-after'));
        const onABlock = (e) => !!(e.target.closest && e.target.closest('.canvas-group'));
        list.addEventListener('dragover', (e) => {
            if (!this._dragCanvasId || onABlock(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            clear();
            const spot = this._canvasDropSpot(list, e.clientY);
            if (spot && spot.el.dataset.canvasId !== this._dragCanvasId) {
                spot.el.classList.add(spot.after ? 'drag-after' : 'drag-before');
            }
        });
        list.addEventListener('dragleave', (e) => {
            if (e.target === list) clear();
        });
        list.addEventListener('drop', (e) => {
            if (!this._dragCanvasId || onABlock(e)) return;
            e.preventDefault();
            clear();
            const spot = this._canvasDropSpot(list, e.clientY);
            if (spot) this.reorderCanvasBeforeTarget(this._dragCanvasId, spot.el.dataset.canvasId, spot.after);
        });
    }

    _escapeAttr(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
            .replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    _wireCanvasGroupEl(wrap, canvas) {
        const header = wrap.querySelector('.canvas-group-header');
        const nameInput = wrap.querySelector('.canvas-name-input');
        const visBtn = wrap.querySelector('.canvas-vis-btn');
        const menuBtn = wrap.querySelector('.canvas-menu-btn');
        const addBtn = wrap.querySelector('.canvas-add-btn');

        // Click header anywhere except on inputs/buttons => activate canvas.
        header.addEventListener('click', (e) => {
            if (e.target.closest('button') || e.target.closest('input')) return;
            this.setActiveCanvas(canvas.id);
        });

        // Double-click name to rename inline. The second click opens the
        // edit as well as the dblclick: the list can be rebuilt between the
        // two clicks (the rename just ended on another canvas re-renders it
        // when the server answers), and Firefox sends no dblclick when the
        // two clicks land on different elements. Whichever comes first
        // opens it; the other finds it open.
        //
        // The read-only name fills most of the header, so it is draggable
        // itself and its dragstart reaches the header's (below), as on the
        // screen rows. WebKit may not start an ancestor's drag from a press
        // on a text field, even a read-only one, which would leave only the
        // small handle to grab (owner's report, Mac app, 1.6.0 beta.5:
        // canvases would not reorder; WebKit cannot be run on the test PC).
        // While the name is edited neither the field nor the header is
        // draggable, so a drag in the field selects text (helpers.js
        // holdDragOff).
        nameInput.draggable = true;
        let releaseDrag = null;
        const startRename = () => {
            if (!nameInput.readOnly) return;
            nameInput.readOnly = false;
            releaseDrag = holdDragOff(nameInput, header);
            nameInput.focus();
            nameInput.select();
        };
        nameInput.addEventListener('click', (e) => {
            if (nameInput.readOnly && e.detail >= 2) startRename();
        });
        nameInput.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            startRename();
        });
        // Enter commits here and the blur after it finds the edit closed
        // (the read-only check): one rename, one PUT, one undo step.
        const commitName = () => {
            if (nameInput.readOnly) return;
            nameInput.readOnly = true;
            if (releaseDrag) { releaseDrag(); releaseDrag = null; }
            const newName = nameInput.value.trim();
            if (newName && newName !== canvas.name) {
                this.updateCanvas(canvas.id, { name: newName });
            } else {
                nameInput.value = canvas.name || '';
            }
        };
        nameInput.addEventListener('blur', commitName);
        const endsEdit = nameFieldEnter(nameInput);
        nameInput.addEventListener('keydown', (e) => {
            if (endsEdit(e)) { e.preventDefault(); commitName(); nameInput.blur(); }
            else if (e.key === 'Escape') { nameInput.value = canvas.name || ''; nameInput.blur(); }
            if (!nameInput.readOnly) e.stopPropagation();
        });

        visBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.updateCanvas(canvas.id, { visible: canvas.visible === false });
        });

        menuBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openCanvasMenu(canvas, menuBtn);
        });

        addBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openCanvasAddMenu(canvas, addBtn);
        });

        // -- Drag & drop --
        // Drag canvas header => reorder canvases.
        header.addEventListener('dragstart', (e) => {
            // A drag from the read-only name field is a canvas reorder too
            // (it bubbles here). One from a name being edited is not.
            if (!nameInput.readOnly) { e.preventDefault(); return; }
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('application/x-canvas-id', canvas.id);
            e.dataTransfer.setData('text/plain', `canvas:${canvas.id}`);
            this._dragCanvasId = canvas.id;
            wrap.classList.add('dragging');
        });
        header.addEventListener('dragend', () => {
            wrap.classList.remove('dragging');
            this._dragCanvasId = null;
            document.querySelectorAll('.canvas-group.drag-before, .canvas-group.drag-after')
                .forEach(el => el.classList.remove('drag-before', 'drag-after'));
        });

        // Where a canvas dropped on this one goes: before it on the upper
        // half of this canvas's block, after it on the lower half (the screen
        // rows' midpoint rule). Dropping always meant "before", so a canvas
        // could never reach the end of the list, and with two canvases
        // dragging the first onto the second changed nothing.
        const dropsAfter = (e) => {
            const r = wrap.getBoundingClientRect();
            return e.clientY >= r.top + r.height / 2;
        };

        // Drop target: canvas header accepts canvas-reorder OR layer drop.
        wrap.addEventListener('dragover', (e) => {
            // Layer being dragged onto this canvas => indicate cross-canvas drop.
            const isCanvas = !!this._dragCanvasId;
            // A group dragged onto another canvas => the whole group goes
            // there (moveGroupToCanvas). Its own canvas takes no drop: a
            // reorder there is made on the rows.
            if (!isCanvas && this.dragGroupId != null) {
                if (this._groupListCanvasId(this.dragGroupId) === canvas.id) return;
                e.preventDefault();
                const copies = (e.metaKey || e.altKey) && !(window.canvasRenderer
                    && window.canvasRenderer.isShowLookView && window.canvasRenderer.isShowLookView());
                e.dataTransfer.dropEffect = copies ? 'copy' : 'move';
                if (typeof this._clearListDropMarks === 'function') this._clearListDropMarks();
                wrap.classList.add('drag-target');
                return;
            }
            const isLayer = this.dragLayerId != null && !isCanvas;
            if (!isCanvas && !isLayer) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = (isLayer && (e.metaKey || e.altKey)) ? 'copy' : 'move';
            wrap.classList.add('drag-target');
            if (isCanvas && this._dragCanvasId !== canvas.id) {
                const after = dropsAfter(e);
                wrap.classList.toggle('drag-before', !after);
                wrap.classList.toggle('drag-after', after);
            }
        });
        wrap.addEventListener('dragleave', (e) => {
            // Only clear the highlight when leaving the wrap entirely.
            if (!wrap.contains(e.relatedTarget)) {
                wrap.classList.remove('drag-target', 'drag-before', 'drag-after');
            }
        });
        wrap.addEventListener('drop', (e) => {
            wrap.classList.remove('drag-target', 'drag-before', 'drag-after');
            // Canvas reorder?
            const draggedCanvasId = this._dragCanvasId
                || e.dataTransfer.getData('application/x-canvas-id');
            if (draggedCanvasId && draggedCanvasId !== canvas.id) {
                e.preventDefault();
                this.reorderCanvasBeforeTarget(draggedCanvasId, canvas.id, dropsAfter(e));
                return;
            }
            // A group from another canvas, dropped anywhere on this block:
            // the whole group comes here, in the view's own canvas (Show
            // Look, Data, Power: the Show Look canvas; Pixel Map, Cabinet
            // ID: the canvas), Alt/Option copying it where a screen copies.
            if (this.dragGroupId != null) {
                const groupId = this.dragGroupId;
                if (typeof this._endListDrag === 'function') this._endListDrag();
                if (this._groupListCanvasId(groupId) === canvas.id) return;
                e.preventDefault();
                const mode = (e.metaKey || e.altKey) ? 'duplicate' : 'move';
                this.moveGroupToCanvas(groupId, canvas.id, mode);
                return;
            }
            // Cross-canvas layer drop?
            // Only handle when the drop landed on the canvas header / footer
            // (not on an existing layer-item inside this canvas), otherwise
            // we would double-fire alongside the within-list reorder handler.
            if (this.dragLayerId != null) {
                const onLayerItem = e.target.closest && e.target.closest('.layer-item');
                if (onLayerItem) return;
                const draggedLayer = (this.project.layers || []).find(l => l.id === this.dragLayerId);
                if (!draggedLayer) return;
                // v0.8.6.1: in Show Look / Data / Power, dropping onto a
                // canvas group rewrites show_canvas_id (Show Look layer
                // membership) so Pixel Map's canvas_id stays untouched.
                // Pixel Map / Cabinet ID drops still rewrite canvas_id.
                const _isShowView = !!(window.canvasRenderer
                    && window.canvasRenderer.isShowLookView
                    && window.canvasRenderer.isShowLookView());
                const effCid = _isShowView
                    ? (draggedLayer.show_canvas_id || draggedLayer.canvas_id)
                    : draggedLayer.canvas_id;
                if (effCid !== canvas.id) {
                    e.preventDefault();
                    if (_isShowView) {
                        if (typeof this.moveLayerShowCanvas === 'function') {
                            this.moveLayerShowCanvas(draggedLayer.id, canvas.id);
                        }
                    } else {
                        const mode = (e.metaKey || e.altKey) ? 'duplicate' : 'move';
                        this.moveLayerToCanvas(draggedLayer.id, canvas.id, mode);
                    }
                }
            }
        });
    }

    // -------------------------------------------------------------------
    // Canvas API helpers (Slice 2). All call backend endpoints introduced
    // in /api/canvas* and update this.project from the response.
    // -------------------------------------------------------------------

    // A canvas whose size on the page differs from the copy the page is
    // about to take in: one log line each, naming the canvas, both sizes
    // and where the copy came from. Canvas sizes change only when the
    // person sets them, so a line here that no setting explains is the
    // trail to follow (2026-11-18: Canvas 1 went from 3840 x 2160 to
    // 1920 x 1080 on + Add Canvas, and nothing in the log said so).
    _logCanvasSizesTaken(before, after, source) {
        const list = (p) => (p && Array.isArray(p.canvases) ? p.canvases : []);
        const size = (c) => `${Number(c.raster_width) || 0}x${Number(c.raster_height) || 0}`;
        const show = (c) => `${Number(c.show_raster_width) || Number(c.raster_width) || 0}x`
            + `${Number(c.show_raster_height) || Number(c.raster_height) || 0}`;
        const was = new Map(list(before).filter(c => c && c.id).map(c => [c.id, c]));
        list(after).forEach(c => {
            const old = c && c.id ? was.get(c.id) : null;
            if (!old || (size(old) === size(c) && show(old) === show(c))) return;
            sendClientLog('canvas_size_changed', {
                id: c.id, from: size(old), to: size(c),
                show_from: show(old), show_to: show(c), reason: source,
            });
        });
    }

    // `sent`: the show as the request went (_showAsSent), so an edit made
    // before the answer came stays (_keepEditsSince).
    _applyProjectUpdate(data, sent = null) {
        // Undo audit: same shape guard _adoptRepairedProject applies. The
        // canvas/layer routes return {'error': ...} bodies on a stale id, and
        // callers reach here without checking r.ok - adopting one as
        // this.project let the very next saveState record an empty project.
        if (!data || !Array.isArray(data.layers)) return;
        this._logCanvasSizesTaken(this.project, data, 'server_answer');
        data = this._keepEditsSince(data, sent);
        // Preserve client-side properties that may be on existing layers
        // before we overwrite the project reference.
        const savedClientProps = {};
        if (this.project && this.project.layers) {
            this.project.layers.forEach(l => {
                savedClientProps[l.id] = this.extractClientSideProps
                    ? this.extractClientSideProps(l) : null;
            });
        }
        this.project = data;
        // v0.8.7.2.1: actually re-apply the in-memory client-side props
        // collected above. The previous code referenced a non-existent
        // `applyClientSideProperties` method, so the if-branch was always
        // false and client-side fields (screen-name offsets, label sizes,
        // power voltage, custom port paths, etc.) silently reverted to
        // whatever the server response carried. Repro: drag a screen-name
        // label, toggle Front<->Back perspective, label snaps back to its
        // pre-drag position because the perspective PUT response wipes the
        // layer object and nothing restores the just-dragged offset.
        if (data.layers && Object.keys(savedClientProps).length > 0) {
            data.layers.forEach(layer => {
                const props = savedClientProps[layer.id];
                if (!props) return;
                Object.keys(props).forEach(key => {
                    if (props[key] !== undefined) layer[key] = props[key];
                });
            });
        }
        // Also re-run the localStorage restore for the "Untitled Project"
        // boot path (shouldUseSavedClientProps gate handles the rest).
        try { this.loadClientSideProperties && this.loadClientSideProperties({ skipPreferences: true }); } catch (_) {}
        // A layer the server no longer has must not stay current or selected:
        // the next edit would PUT /api/layer/<dead id> and 404. delete_canvas
        // takes every screen with nowhere else to go, and the deleted one was
        // often the very screen being looked at. Keep the survivors of the
        // selection (the current one if it lived, else the last picked, else
        // the first), or select nothing.
        const pruned = this._pruneSelectionToProject(data.layers);
        // If the active canvas's properties changed, sync raster size for
        // the workspace toolbar (Slice 4 will deepen this, Slice 2 just
        // keeps the sidebar consistent).
        if (data.raster_width && data.raster_height && this.syncRasterFromProject) {
            try { this.syncRasterFromProject(); } catch (_) {}
        }
        this.renderLayers();
        // Rebind currentLayer to the fresh object in the new project payload
        // (same id, new reference) and refresh the settings panel inputs so
        // post-mutation values (offset_x snapped to 0,0 after a cross-canvas
        // move, raster size after a resize, etc.) propagate without forcing
        // the user to deselect+reselect to see the change.
        if (this.currentLayer && data.layers) {
            const refreshed = data.layers.find(l => l.id === this.currentLayer.id);
            if (refreshed) {
                this.currentLayer = refreshed;
                if (typeof this.loadLayerToInputs === 'function') {
                    try { this.loadLayerToInputs(); } catch (_) {}
                }
            }
        } else if (pruned) {
            // Every selected screen went with the canvas. loadLayerToInputs
            // returns early with nothing selected, so the Screen Info panel
            // kept showing the dead screen's columns, rows and offsets - and
            // the next Update Properties would have read them back. Same
            // refresh deleteCurrentLayer makes when nothing is left to
            // promote (updateUI), plus the panel's own "no single value"
            // idiom (blank field, '-' placeholder) for the screen inputs.
            if (typeof this.updateUI === 'function') {
                try { this.updateUI(); } catch (_) {}
            }
            this._showScreenInfoEmpty();
        }
        // Slice 8: re-sync perspective toggles after any canvas mutation
        // (perspective edited on a sibling canvas, active canvas swapped on
        // server, etc.).
        if (typeof this.refreshPerspectiveButtons === 'function') {
            try { this.refreshPerspectiveButtons(); } catch (_) {}
        }
        // Re-render the workspace canvas. The previous `if (this.render)`
        // check was always false (app has no .render method), so the
        // workspace pixels never refreshed after a canvas CRUD response,
        // most visibly: toggling a canvas's visibility updated state but
        // never repainted the workspace, so the canvas appeared not to hide.
        if (window.canvasRenderer && typeof window.canvasRenderer.render === 'function') {
            try { window.canvasRenderer.render(); } catch (_) {}
        }
    }

    // Returns true when the selection lost a screen the server no longer has.
    _pruneSelectionToProject(layers) {
        const alive = new Set(layers.map(l => l.id));
        const selected = [...(this.selectedLayerIds || [])];
        const staleCurrent = !!(this.currentLayer && !alive.has(this.currentLayer.id));
        if (!staleCurrent && selected.every(id => alive.has(id))) return false;
        const keep = selected.filter(id => alive.has(id));
        let primaryId = null;
        if (this.currentLayer && alive.has(this.currentLayer.id)) primaryId = this.currentLayer.id;
        else if (this.lastSelectedLayerId && keep.includes(this.lastSelectedLayerId)) primaryId = this.lastSelectedLayerId;
        else primaryId = keep.length ? keep[0] : null;
        this.selectedLayerIds = new Set(keep);
        this.currentLayer = primaryId === null ? null : (layers.find(l => l.id === primaryId) || null);
        if (this.currentLayer) {
            this.lastSelectedLayerId = this.currentLayer.id;
            this.selectionAnchorLayerId = this.currentLayer.id;
        } else {
            this.lastSelectedLayerId = null;
            this.selectionAnchorLayerId = null;
        }
        if (staleCurrent) {
            // Cabinet selections are addressed against the screen that was
            // current when they were made (see selectLayer).
            if (this.customSelection) this.customSelection.clear();
            if (this.powerCustomSelection) this.powerCustomSelection.clear();
            if (this.pixelMapSelection) this.pixelMapSelection.clear();
        }
        // The selection changed under the cabinets: prune them with it.
        this._screenSelectionChanged();
        return true;
    }

    // The Screen Info panel with no screen to show: the text inputs
    // loadLayerToInputs fills from the selected screen are blanked with the
    // '-' placeholder it uses for a mixed selection.
    _showScreenInfoEmpty() {
        const anchor = document.getElementById('screen-columns');
        const panel = anchor && anchor.closest('.panel');
        if (!panel) return;
        panel.querySelectorAll('input[type="text"]').forEach(el => {
            el.value = '';
            el.placeholder = '-';
        });
    }

    addCanvas() {
        // Seed new canvases from the user's preferred default canvas size so
        // every "+ Add Canvas" click matches the same baseline as a brand-new
        // project, not whatever the currently active canvas happens to be.
        const prefs = (typeof this.getPreferences === 'function') ? this.getPreferences() : null;
        const body = {};
        if (prefs && Number.isFinite(prefs.rasterWidth) && prefs.rasterWidth > 0) {
            body.raster_width = prefs.rasterWidth;
            body.show_raster_width = prefs.rasterWidth;
        }
        if (prefs && Number.isFinite(prefs.rasterHeight) && prefs.rasterHeight > 0) {
            body.raster_height = prefs.rasterHeight;
            body.show_raster_height = prefs.rasterHeight;
        }
        const sent = this._showAsSent();
        return fetch('/api/canvas', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        }).then(r => r.json()).then(data => {
            this._applyProjectUpdate(data, sent);
            // saveState AFTER mutation so the snapshot captures the new canvas.
            // One Cmd+Z then reverts exactly this Add.
            if (typeof this.saveState === 'function') this.saveState('Add Canvas');
            this._saveShowAgain(sent);
        });
    }

    // Canvas mutation routed through one helper so every mutating call
    // gets one (and only one) post-mutation undo entry.
    updateCanvas(canvasId, patch, { skipHistory = false } = {}) {
        // Pick the most informative undo label from the patch keys.
        const keys = patch ? Object.keys(patch) : [];
        let label = 'Update Canvas';
        if (keys.includes('name')) label = 'Rename Canvas';
        else if (keys.includes('color')) label = 'Change Canvas Color';
        else if (keys.includes('visible')) label = 'Toggle Canvas Visibility';
        else if (keys.includes('workspace_x') || keys.includes('workspace_y')
            || keys.includes('show_workspace_x') || keys.includes('show_workspace_y')) label = 'Move Canvas';
        else if (keys.includes('raster_width') || keys.includes('raster_height')
            || keys.includes('show_raster_width') || keys.includes('show_raster_height')) label = 'Resize Canvas';
        else if (keys.includes('data_flow_perspective') || keys.includes('power_perspective')) label = 'Change Perspective';
        const picks = this._canvasPicks || 0;
        return fetch(`/api/canvas/${canvasId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch || {})
        }).then(r => r.json()).then(data => {
            // Another canvas picked while this was being saved stays the
            // active one: the answer still names the one before it, and the
            // Canvas Size boxes and list then read that one's size.
            const now = this.project && this.project.active_canvas_id;
            if (picks !== (this._canvasPicks || 0) && data && Array.isArray(data.canvases)
                    && data.canvases.some(c => c.id === now)) data.active_canvas_id = now;
            this._applyProjectUpdate(data);
            // skipHistory lets a continuous edit (e.g. dragging the native
            // canvas color picker) persist every frame while a single coalesced
            // snapshot is recorded by the caller once the drag settles.
            if (!skipHistory && typeof this.saveState === 'function') this.saveState(label);
        });
    }

    /**
     * Slice 7: reassign a layer to a different canvas via the existing
     * Slice-2 endpoint. ``mode`` is "move" or "duplicate".
     * - "move": same layer id, offsets reset to 0,0; selection follows.
     * - "duplicate": new layer id appended in target canvas; original
     *   stays put and remains selected.
     */
    /**
     * v0.8.5: Reassign a layer's Show Look canvas membership. Used by
     * cross-canvas drops on the Show Look / Data / Power tabs. Does not
     * touch canvas_id, offset_x/y, or panel geometry, so the layer's
     * Pixel Map / Cabinet ID position and processor membership stay
     * exactly where they were. Pass null to clear the override and let
     * Show Look fall back to mirroring canvas_id.
     */
    // A locked screen stays on its canvas (the owner's ruling, 2026-10-16):
    // every move verb below lets the unlocked ones go and names the locked
    // ones. A DUPLICATE leaves the original where it is, so it is not a
    // change to it and is never refused.
    //
    // A move to another PROCESSOR canvas (canvas_id) also takes a grouped
    // screen out of its wall when the rest of the wall stays behind
    // (_detach_from_cross_canvas_group on the server): the group shrinks, a
    // group of one is dissolved, and the hand-drawn path steps that crossed
    // between the members are cut. A wall with a locked member is changed by
    // that, so a member of one does not leave it - the same rule Delete keeps
    // (_deletableLayerIds) - and the locked member is named. A Show Look
    // canvas move (opts.show) leaves the walls alone.
    //
    // Returns { ids, locked }: the screens that may go, and the locked
    // screens that held something back (a locked screen already on the
    // target canvas would not change, so it is not named).
    _canvasMovePlan(layerIds, targetCanvasId, opts = {}) {
        const show = !!opts.show;
        const layers = (this.project && this.project.layers) || [];
        const byId = new Map(layers.map(l => [l.id, l]));
        const where = (l) => (show ? (l.show_canvas_id || l.canvas_id) : l.canvas_id);
        const locked = new Map();
        let ids = (layerIds || []).filter(id => {
            const l = byId.get(id);
            if (l && this._layerLocked(l)) {
                if (targetCanvasId == null || where(l) !== targetCanvasId) locked.set(l.id, l);
                return false;
            }
            return true;
        });
        if (!show && targetCanvasId != null) {
            const held = new Set();
            ids.forEach(id => {
                const l = byId.get(id);
                if (!l || !l.group_id || l.canvas_id === targetCanvasId) return;
                const members = typeof this.groupMembersOf === 'function'
                    ? this.groupMembersOf(l)
                    : layers.filter(m => m && m.group_id === l.group_id);
                const lockedStaying = (members || []).filter(m => m && m.id !== l.id
                    && this._layerLocked(m) && m.canvas_id !== targetCanvasId);
                if (lockedStaying.length === 0) return;
                held.add(id);
                lockedStaying.forEach(m => locked.set(m.id, m));
            });
            if (held.size) ids = ids.filter(id => !held.has(id));
        }
        return { ids, locked: [...locked.values()] };
    }

    // _canvasMovePlan's screens that may go, with the locked ones named in
    // the one error.
    _unlockedLayerIds(layerIds, targetCanvasId = null, opts = {}) {
        const plan = this._canvasMovePlan(layerIds, targetCanvasId, opts);
        this._showLockedError(plan.locked);
        return plan.ids;
    }

    moveLayerShowCanvas(layerId, targetCanvasId) {
        if (this._unlockedLayerIds([layerId], targetCanvasId, { show: true }).length === 0) return Promise.resolve(null);
        return fetch(`/api/layer/${layerId}/show_canvas`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ show_canvas_id: targetCanvasId })
        }).then(r => r.json()).then(data => {
            this._applyProjectUpdate(data);
            if (typeof this.renderLayers === 'function') this.renderLayers();
            if (window.canvasRenderer && typeof window.canvasRenderer.render === 'function') {
                window.canvasRenderer.render();
            }
            if (typeof this.saveState === 'function') {
                this.saveState('Move Layer (Show Look) to Canvas');
            }
            return data;
        });
    }

    /**
     * v0.8.5: Multi-layer Show Look canvas reassign (mirrors moveLayersCrossCanvas).
     */
    async moveLayersShowCanvas(layerIds, targetCanvasId) {
        if (!Array.isArray(layerIds) || layerIds.length === 0) return;
        layerIds = this._unlockedLayerIds(layerIds, targetCanvasId, { show: true });
        if (layerIds.length === 0) return;
        let lastData = null;
        for (const id of layerIds) {
            const r = await fetch(`/api/layer/${id}/show_canvas`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ show_canvas_id: targetCanvasId })
            });
            lastData = await r.json();
        }
        if (lastData) {
            this._applyProjectUpdate(lastData);
            if (typeof this.renderLayers === 'function') this.renderLayers();
            if (window.canvasRenderer && typeof window.canvasRenderer.render === 'function') {
                window.canvasRenderer.render();
            }
            if (typeof this.saveState === 'function') {
                this.saveState(`Move ${layerIds.length} Layers (Show Look) to Canvas`);
            }
        }
        return lastData;
    }

    moveLayerCrossCanvas(layerId, targetCanvasId, mode) {
        const wantMove = (mode !== 'duplicate');
        if (wantMove && this._unlockedLayerIds([layerId], targetCanvasId).length === 0) return Promise.resolve(null);
        return fetch(`/api/layer/${layerId}/canvas`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ canvas_id: targetCanvasId, mode: wantMove ? 'move' : 'duplicate' })
        }).then(r => r.json()).then(data => {
            this._applyProjectUpdate(data);
            // After move: the same layer id now lives in the target canvas;
            // make sure it stays the current layer so the sidebar follows.
            if (wantMove && this.project && Array.isArray(this.project.layers)) {
                const moved = this.project.layers.find(l => l.id === layerId);
                if (moved) {
                    this.currentLayer = moved;
                    if (this.project) this.project.active_canvas_id = targetCanvasId;
                    if (typeof this.renderLayers === 'function') this.renderLayers();
                    if (window.canvasRenderer && typeof window.canvasRenderer.render === 'function') {
                        window.canvasRenderer.render();
                    }
                }
            }
            // saveState AFTER server applies the cross-canvas move so the
            // snapshot includes the canvas_id swap + the snap-to-(0,0) offset
            // reset. Single Cmd+Z reverts the whole operation.
            if (typeof this.saveState === 'function') {
                this.saveState(wantMove ? 'Move Layer to Canvas' : 'Duplicate Layer to Canvas');
            }
            // For duplicate: leave selection on the original (default behavior).
            return data;
        });
    }

    /**
     * Multi-select cross-canvas drag: PUT each selected layer's canvas
     * sequentially (avoids server race), then sync state so all moved
     * layers stay selected and the active canvas follows. Mode applies
     * to ALL layers in the batch (move OR duplicate, not mixed).
     */
    async moveLayersCrossCanvas(layerIds, targetCanvasId, mode) {
        const wantMove = (mode !== 'duplicate');
        if (!Array.isArray(layerIds) || layerIds.length === 0) return;
        if (wantMove) {
            layerIds = this._unlockedLayerIds(layerIds, targetCanvasId);
            if (layerIds.length === 0) return;
        }
        // The whole walls inside this batch, snapshotted BEFORE the first PUT
        // because the loop below is what destroys them. /api/layer/<id>/canvas
        // can only ever see ONE layer, so it has to assume the rest of the
        // wall is staying where it is: the move branch takes the member out of
        // its group (_detach_from_cross_canvas_group) and the duplicate branch
        // hands back a loose clone. Run over three members that is three
        // detaches, and a group of one is dissolved - so dragging a whole wall
        // onto another canvas delivered three loose screens, and copying one
        // delivered three loose copies. Only THIS call knows the batch, so it
        // is where the wall is put back together, once, after every PUT lands.
        const wholeGroups = this._wholeGroupsInBatch(layerIds);
        const seenLayerIds = new Set(
            ((this.project && this.project.layers) || []).map(l => l.id));
        const cloneOf = new Map();   // source layer id -> its clone's id
        let lastData = null;
        for (const id of layerIds) {
            const r = await fetch(`/api/layer/${id}/canvas`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ canvas_id: targetCanvasId, mode: wantMove ? 'move' : 'duplicate' })
            });
            lastData = await r.json();
            if (!wantMove && lastData && Array.isArray(lastData.layers)) {
                // The response is the whole project, so the clone this PUT
                // made is whatever layer is in it that was not there before.
                const created = lastData.layers.filter(l => l && !seenLayerIds.has(l.id));
                created.forEach(l => seenLayerIds.add(l.id));
                if (created.length === 1) cloneOf.set(id, created[0].id);
            }
        }
        if (lastData) {
            this._applyProjectUpdate(lastData);
            if (wholeGroups.length > 0) {
                return this._restoreGroupsAfterCrossCanvas({
                    snapshots: wholeGroups,
                    wantMove,
                    cloneOf,
                    targetCanvasId,
                    layerIds,
                    lastData,
                });
            }
            if (wantMove && this.project && Array.isArray(this.project.layers)) {
                // Re-select all moved layers (same ids); set active canvas
                // to target so the sidebar reflects the destination.
                this.project.active_canvas_id = targetCanvasId;
                this.selectedLayerIds = new Set(layerIds);
                const primary = this.project.layers.find(l => l.id === layerIds[0]);
                if (primary) this.currentLayer = primary;
                this._screenSelectionChanged();
                if (typeof this.renderLayers === 'function') this.renderLayers();
                if (window.canvasRenderer && typeof window.canvasRenderer.render === 'function') {
                    window.canvasRenderer.render();
                }
            }
            // saveState AFTER all PUTs settle so one Cmd+Z reverts the whole
            // multi-layer cross-canvas move/duplicate.
            if (typeof this.saveState === 'function') {
                this.saveState(this._crossCanvasHistoryLabel(layerIds.length, wantMove));
            }
        }
        return lastData;
    }

    /**
     * The Undo entry a cross-canvas batch leaves behind. A batch of one is a
     * batch (the context menu's Move to Canvas... sends a single screen
     * through this same call), so it gets the singular wording the one-layer
     * path has always used rather than "Move 1 Layers to Canvas".
     */
    _crossCanvasHistoryLabel(count, wantMove) {
        const what = count === 1 ? 'Layer' : `${count} Layers`;
        return `${wantMove ? 'Move' : 'Duplicate'} ${what} to Canvas`;
    }

    /**
     * The groups every one of whose members is in `layerIds`, as plain
     * snapshots taken before anything moves.
     *
     * HALF A WALL IS NOT A WALL: a group only partly inside the batch is left
     * alone, so its members detach exactly as they do today and the copies
     * land loose - the same ruling the server keeps for a canvas duplicate
     * that catches only some of a group (test_cross_layer_paths.py::
     * test_canvas_duplicate_leaves_a_half_group_loose).
     */
    _wholeGroupsInBatch(layerIds) {
        const inBatch = new Set(layerIds || []);
        const out = [];
        ((this.project && this.project.groups) || []).forEach(group => {
            if (!group || !group.id) return;
            const members = (typeof this.getGroupMembers === 'function')
                ? this.getGroupMembers(group).map(l => l.id) : [];
            if (members.length < 2) return;
            if (!members.every(id => inBatch.has(id))) return;
            const snapshot = { id: group.id, name: group.name, layer_ids: members };
            // The routing switch describes the wall, and this is the same wall
            // arriving somewhere else (or again) - so it keeps its answer.
            if ('routeDataAsOne' in group) snapshot.routeDataAsOne = group.routeDataAsOne;
            // Its Names values too (per group since 2026-11-04).
            if (group.nameDisplayByView && typeof group.nameDisplayByView === 'object') {
                snapshot.nameDisplayByView = { ...group.nameDisplayByView };
            }
            // A move keeps the wall's power answer; a duplicate is a new
            // group and walks as one (decidePowerPerMemberOnOpen).
            if ('powerPerMember' in group) snapshot.powerPerMember = group.powerPerMember;
            out.push(snapshot);
        });
        return out;
    }

    /**
     * Put the walls back together after a whole-group cross-canvas batch, and
     * commit the lot as ONE undo step.
     *
     * A MOVE keeps the group it had: same id, same name, same member order -
     * the wall was never split, the per-layer route just could not see that.
     * A DUPLICATE gets a new group holding the copies in the same order, named
     * by the same trailing-number increment duplicateGroup uses ("Wall 1" ->
     * "Wall 2", _nextDuplicateName), and its wiring
     * re-derived from the sources onto the COPIES' own peers: the clones came
     * back loose, so the server pruned every path step naming a peer, and
     * remapCopiedLayerPaths is what writes them again now that the copies are
     * one wall.
     *
     * Commits through _commitGroupChange - the /api/project funnel that runs
     * _enforce_group_integrity and records a single history entry - so the
     * caller's own saveState is deliberately skipped.
     */
    _restoreGroupsAfterCrossCanvas({ snapshots, wantMove, cloneOf, targetCanvasId,
                                     layerIds, lastData }) {
        const layers = (this.project && this.project.layers) || [];
        const byId = new Map(layers.map(l => [l.id, l]));
        if (!Array.isArray(this.project.groups)) this.project.groups = [];
        snapshots.forEach(snapshot => {
            if (wantMove) {
                const members = snapshot.layer_ids.map(id => byId.get(id)).filter(Boolean);
                if (members.length < 2) return;
                let group = this.project.groups.find(g => g && g.id === snapshot.id);
                if (!group) {
                    group = { id: snapshot.id, name: snapshot.name, layer_ids: [] };
                    if ('routeDataAsOne' in snapshot) group.routeDataAsOne = snapshot.routeDataAsOne;
                    if (snapshot.nameDisplayByView) group.nameDisplayByView = { ...snapshot.nameDisplayByView };
                    if ('powerPerMember' in snapshot) group.powerPerMember = snapshot.powerPerMember;
                    this.project.groups.push(group);
                }
                group.layer_ids = members.map(m => m.id);
                members.forEach(m => { m.group_id = group.id; });
                return;
            }
            const pairs = snapshot.layer_ids
                .map(sourceId => ({
                    source: byId.get(sourceId),
                    clone: byId.get(cloneOf.get(sourceId)),
                }))
                .filter(p => p.source && p.clone);
            if (pairs.length < 2) return;   // nothing to call a wall
            const group = {
                id: this._nextGroupId(),
                name: this._nextDuplicateName(snapshot.name),
                layer_ids: pairs.map(p => p.clone.id),
            };
            if ('routeDataAsOne' in snapshot) group.routeDataAsOne = snapshot.routeDataAsOne;
            if (snapshot.nameDisplayByView) group.nameDisplayByView = { ...snapshot.nameDisplayByView };
            group.powerPerMember = false;
            this.project.groups.push(group);
            pairs.forEach(p => { p.clone.group_id = group.id; });
            this.remapCopiedLayerPaths(pairs);
        });
        // A group is ONE row in the Screens list, so its members have to be
        // one block in the layer order before that row can be drawn.
        if (typeof this._reflowGroupBlocks === 'function') this._reflowGroupBlocks();
        // Same bookkeeping the ungrouped path does, and the same restraint:
        // a MOVE follows the wall to its new canvas and keeps it selected, a
        // DUPLICATE leaves the user where they were, on the original.
        if (wantMove) {
            this.project.active_canvas_id = targetCanvasId;
            this.selectedLayerIds = new Set(layerIds);
            const primary = byId.get(layerIds[0]);
            if (primary) this.currentLayer = primary;
        }
        return Promise.resolve(this._commitGroupChange(
            this._crossCanvasHistoryLabel(layerIds.length, wantMove))).then(() => lastData);
    }

    /**
     * Slice 5: after a canvas-drag drop, warn (non-blocking) if the
     * dragged canvas's workspace bounds intersect any other visible
     * canvas's bounds. Does NOT auto-snap or reject, just toasts.
     * Bounds use the active view's raster (pixel-map vs show-look),
     * matching what the user sees in `_drawCanvasOutline`.
     */
    _checkCanvasOverlapAndToast(canvasId) {
        if (!this.project || !Array.isArray(this.project.canvases)) return;
        const useShow = !!(window.canvasRenderer && typeof window.canvasRenderer.isShowLookView === 'function'
            && window.canvasRenderer.isShowLookView());
        const bounds = (c) => {
            const w = (useShow && c.show_raster_width) || c.raster_width || 0;
            const h = (useShow && c.show_raster_height) || c.raster_height || 0;
            // v0.8.5.3: in Show Look use the canvas's show workspace
            // position (falls back to workspace_x/y when null). The check
            // was reading workspace_x/y in both views, which gave false
            // overlap toasts when only the show position had moved.
            let x, y;
            if (useShow) {
                x = (c.show_workspace_x == null ? (c.workspace_x || 0) : (c.show_workspace_x || 0));
                y = (c.show_workspace_y == null ? (c.workspace_y || 0) : (c.show_workspace_y || 0));
            } else {
                x = c.workspace_x || 0;
                y = c.workspace_y || 0;
            }
            return { x, y, w, h };
        };
        const dragged = this.project.canvases.find(c => c && c.id === canvasId);
        if (!dragged || dragged.visible === false) return;
        const a = bounds(dragged);
        if (a.w <= 0 || a.h <= 0) return;
        const intersects = (a, b) =>
            a.x < b.x + b.w && a.x + a.w > b.x &&
            a.y < b.y + b.h && a.y + a.h > b.y;
        for (const other of this.project.canvases) {
            if (!other || other.id === canvasId || other.visible === false) continue;
            const b = bounds(other);
            if (b.w <= 0 || b.h <= 0) continue;
            if (intersects(a, b)) {
                this._toast(_t('Canvases overlapping, visual rendering may be confusing.'), true);
                return;
            }
        }
    }

    deleteCanvas(canvasId) {
        // Deleting a canvas deletes the screens on it: a locked one keeps
        // the canvas (the owner's ruling, 2026-10-16), and is named.
        const onCanvas = ((this.project && this.project.layers) || [])
            .filter(l => l && l.canvas_id === canvasId);
        if (this._lockedRefused(onCanvas)) return Promise.resolve(null);
        // A pull-sheet edit on a row that goes with the canvas's screens
        // goes too (owner, 2026-10-17): read now, dropped before the
        // snapshot so undo brings the edits back.
        const pullBefore = onCanvas.length && typeof this._pullLiveRowKeys === 'function'
            ? this._pullLiveRowKeys() : null;
        return fetch(`/api/canvas/${canvasId}`, this._deleteInit())
            .then(r => r.json().then(body => ({ ok: r.ok, body })))
            .then(({ ok, body }) => {
                if (!ok) {
                    this._toast(_tError(body, _t('Cannot delete canvas')), true);
                    return;
                }
                this._applyProjectUpdate(body);
                if (pullBefore) this._dropPullEditsGoneWith(pullBefore);
                if (typeof this.saveState === 'function') this.saveState('Delete Canvas');
            });
    }

    duplicateCanvas(canvasId) {
        return fetch(`/api/canvas/${canvasId}/duplicate`, { method: 'POST' })
            .then(r => r.json()).then(data => {
                this._applyProjectUpdate(data);
                if (typeof this.saveState === 'function') this.saveState('Duplicate Canvas');
            });
    }

    setActiveCanvas(canvasId, opts = {}) {
        // Optimistic UI update so the highlight feels instant; backend
        // confirms.
        if (!this.project) return Promise.resolve();
        if (this.project.active_canvas_id === canvasId && !opts.force) {
            // No-op: already active. Skip the network round-trip and
            // re-render to avoid spamming PUTs from layer-selection paths.
            return Promise.resolve();
        }
        this.project.active_canvas_id = canvasId;
        const pick = this._canvasPicks = (this._canvasPicks || 0) + 1;
        // Slice 5: active canvas constrains selection. Drop any selected
        // layer ids that don't belong to the new active canvas, and clear
        // currentLayer if it's now in a different canvas. Layers without a
        // canvas_id (legacy / orphan) are kept on the safe side. This keeps
        // the user's mental model consistent ("the active canvas is what
        // I'm working in") and prevents stale highlights on the inactive
        // canvas after a click.
        // Slice 13 escape hatch: callers performing an explicit cross-canvas
        // multi-select (shift-click toggle / shift-click range) pass
        // preserveSelection:true to keep their full selection alive, so the
        // user can bulk-edit screens across canvases at once.
        // v0.8.6.3: in show views, prune by show_canvas_id || canvas_id so
        // a layer reassigned to a different Show Look canvas is kept when
        // its Show Look home becomes active (and dropped when something
        // else does), matching what's drawn and grouped in the sidebar.
        const _isShowView = !!(window.canvasRenderer && window.canvasRenderer.isShowLookView
            && window.canvasRenderer.isShowLookView());
        const _effCid = (l) => (_isShowView && l.show_canvas_id) ? l.show_canvas_id : l.canvas_id;
        if (!opts.preserveSelection
                && Array.isArray(this.project.layers)
                && this.selectedLayerIds && this.selectedLayerIds.size > 0) {
            const layerById = {};
            for (const l of this.project.layers) layerById[l.id] = l;
            const filtered = new Set();
            for (const id of this.selectedLayerIds) {
                const l = layerById[id];
                if (!l) continue;
                const cid = _effCid(l);
                if (!cid || cid === canvasId) filtered.add(id);
            }
            this.selectedLayerIds = filtered;
        }
        if (!opts.preserveSelection
                && this.currentLayer && _effCid(this.currentLayer)
                && _effCid(this.currentLayer) !== canvasId) {
            // Promote the most-recently-selected layer in the new active
            // canvas (if any) to currentLayer, otherwise null.
            let next = null;
            if (this.selectedLayerIds && this.selectedLayerIds.size > 0
                && Array.isArray(this.project.layers)) {
                const lastId = this.lastSelectedLayerId;
                if (lastId && this.selectedLayerIds.has(lastId)) {
                    next = this.project.layers.find(l => l.id === lastId) || null;
                }
                if (!next) {
                    const firstId = this.selectedLayerIds.values().next().value;
                    next = this.project.layers.find(l => l.id === firstId) || null;
                }
            }
            this.currentLayer = next;
            if (!next) this.lastSelectedLayerId = null;
        }
        // The canvas switch narrowed the selection: the cabinets follow. (A
        // preserveSelection switch leaves it alone, and its caller is part
        // way through a selection change that prunes when it is done.)
        if (!opts.preserveSelection && typeof this._screenSelectionChanged === 'function') {
            this._screenSelectionChanged();
        }
        // Slice 6: toolbar raster reflects the active canvas's raster.
        // syncRasterFromProject reads straight from the active canvas now,
        // so no project-root mirror needed.
        try { this.syncRasterFromProject(); } catch (_) {}
        // Slice 8: per-canvas perspective, sync the Front/Back toggle state
        // when the active canvas changes so the sidebar reflects the canvas
        // the user is now editing.
        if (typeof this.refreshPerspectiveButtons === 'function') {
            try { this.refreshPerspectiveButtons(); } catch (_) {}
        }
        if (!opts.silent) {
            this.renderLayers();
            if (window.canvasRenderer) window.canvasRenderer.render();
        }
        // A page following another page's change, or joining the show,
        // shows the canvas its screen is on and tells the server nothing
        // (app-core FOLLOWING).
        if (typeof this._followingHolds === 'function'
                && this._followingHolds('active_canvas', { canvasId })) return Promise.resolve();
        return fetch(`/api/canvas/${canvasId}/active`, { method: 'PUT' })
            .then(r => r.json()).then(data => {
                // v0.8.7: previously did `this.project = data` here, which
                // wiped client-side-only properties (screenNameOffsetX/Y
                // per view, etc.) every time the user activated a different
                // canvas, visible as the screen-name label snapping back
                // to its previous spot the moment you clicked away after
                // dragging it. The PUT only changes active_canvas_id; just
                // sync that one field instead of clobbering the whole
                // project. _applyProjectUpdate-style merges aren't needed
                // because we already optimistically updated this.project
                // before the fetch.
                // Only the last pick's answer counts, and where another
                // answer put the canvas before it back meanwhile, all that
                // reads the active canvas is filled again.
                if (!data || !data.active_canvas_id || pick !== this._canvasPicks) return;
                if (this.project.active_canvas_id === data.active_canvas_id) return;
                this.project.active_canvas_id = data.active_canvas_id;
                try { this.syncRasterFromProject(); } catch (_) {}
                if (typeof this.refreshPerspectiveButtons === 'function') {
                    try { this.refreshPerspectiveButtons(); } catch (_) {}
                }
                this.renderLayers();
                if (window.canvasRenderer) window.canvasRenderer.render();
            });
    }

    /**
     * Slice 4: when a layer becomes the user-selected layer, also activate
     * its canvas (if different). Idempotent, setActiveCanvas short-circuits
     * when already active, so we won't spam PUTs from re-selecting the same
     * layer or selecting siblings inside the already-active canvas.
     */
    _activateCanvasForLayer(layer, opts) {
        if (!layer) return;
        if (!this.project) return;
        // v0.8.6.3: in show views, activate the layer's Show Look canvas
        // (show_canvas_id || canvas_id) so clicking a Show-Look-reassigned
        // layer activates the canvas it actually lives in on screen.
        const isShowView = !!(window.canvasRenderer && window.canvasRenderer.isShowLookView
            && window.canvasRenderer.isShowLookView());
        const targetCid = (isShowView && layer.show_canvas_id)
            ? layer.show_canvas_id
            : layer.canvas_id;
        if (!targetCid) return;
        if (targetCid === this.project.active_canvas_id) return;
        this.setActiveCanvas(targetCid, opts);
    }

    /**
     * The screen a show opens with selected: the first one on the canvas it
     * was saved on. Selecting a screen activates its canvas, so picking
     * layers[0] opened a multi-canvas show on whichever canvas that screen
     * sat on - and, before the project PUT, asked the server to activate a
     * canvas only the incoming show has (a 404). A saved canvas with no
     * screens opens with none selected. A project with no canvases, or one
     * whose saved canvas is missing, keeps the old first-screen pick.
     * Returns the screen selected, or null.
     */
    _selectOpeningScreen() {
        const layers = (this.project && Array.isArray(this.project.layers)) ? this.project.layers : [];
        let pick = null;
        if (layers.length) {
            const canvas = this._activeCanvas();
            if (!canvas || canvas.id !== this.project.active_canvas_id) {
                pick = layers[0];
            } else {
                const isShowView = !!(window.canvasRenderer && window.canvasRenderer.isShowLookView
                    && window.canvasRenderer.isShowLookView());
                const cidOf = (l) => (isShowView && l.show_canvas_id) ? l.show_canvas_id : l.canvas_id;
                pick = layers.find(l => cidOf(l) === canvas.id) || null;
            }
        }
        if (pick) {
            this.selectLayer(pick);
        } else {
            this.currentLayer = null;
            this.selectedLayerIds = new Set();
            this.lastSelectedLayerId = null;
            this.selectionAnchorLayerId = null;
        }
        return pick;
    }

    // `draggedId` goes just before `targetId`, or just after it when
    // `insertAfter` (a drop on the lower half of the target). A move that
    // leaves the order as it is sends nothing and records no undo step.
    reorderCanvasBeforeTarget(draggedId, targetId, insertAfter = false) {
        if (!this.project || !this.project.canvases) return;
        const before = this.project.canvases.map(c => c.id);
        const ids = before.slice();
        const from = ids.indexOf(draggedId);
        const to = ids.indexOf(targetId);
        if (from < 0 || to < 0 || from === to) return;
        ids.splice(from, 1);
        ids.splice(ids.indexOf(targetId) + (insertAfter ? 1 : 0), 0, draggedId);
        if (ids.every((id, i) => id === before[i])) return;
        return fetch('/api/canvas/reorder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ canvas_ids: ids })
        }).then(r => r.json()).then(data => {
            this._applyProjectUpdate(data);
            if (typeof this.saveState === 'function') this.saveState('Reorder Canvases');
        });
    }

    moveLayerToCanvas(layerId, canvasId, mode = 'move') {
        if (mode !== 'duplicate' && this._unlockedLayerIds([layerId], canvasId).length === 0) {
            return Promise.resolve(null);
        }
        return fetch(`/api/layer/${layerId}/canvas`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ canvas_id: canvasId, mode })
        }).then(r => r.json()).then(data => {
            this._applyProjectUpdate(data);
            if (typeof this.saveState === 'function') {
                this.saveState(mode === 'duplicate' ? 'Duplicate Layer to Canvas' : 'Move Layer to Canvas');
            }
        });
    }

    // v0.8 Slice 2.5: per-canvas "+ Add" chooser (Screen / Image / Text).
    // Routes to the existing add flows after activating the target canvas
    // so the new layer always lands in the canvas whose "+ Add" was clicked
    // (mirrors the Slice 2 add-screen pattern, server uses active_canvas_id
    // when assigning new layers).
    openCanvasAddMenu(canvas, anchor) {
        document.querySelectorAll('.canvas-add-popup, .canvas-menu-popup, .canvas-color-popup').forEach(el => el.remove());
        const menu = document.createElement('div');
        menu.className = 'canvas-menu-popup canvas-add-popup';
        menu.innerHTML = `
            <button data-action="screen">${_h('Screen…')}</button>
            <button data-action="image">${_h('Image / Logo…')}</button>
            <button data-action="text">${_h('Text')}</button>
        `;
        document.body.appendChild(menu);
        const r = anchor.getBoundingClientRect();
        menu.style.position = 'fixed';
        menu.style.top = `${r.bottom + 4}px`;
        menu.style.left = `${Math.max(8, r.left)}px`;
        menu.style.zIndex = '12000';

        const close = () => {
            menu.remove();
            document.removeEventListener('mousedown', onOutside, true);
            document.removeEventListener('keydown', onKey, true);
        };
        const onOutside = (e) => { if (!menu.contains(e.target)) close(); };
        const onKey = (e) => { if (e.key === 'Escape' && !escapeCovered(menu, e)) close(); };
        setTimeout(() => {
            document.addEventListener('mousedown', onOutside, true);
            document.addEventListener('keydown', onKey, true);
        }, 0);

        menu.querySelectorAll('button').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const act = btn.dataset.action;
                close();
                this._handleCanvasAddAction(canvas, act);
            });
        });
    }

    _handleCanvasAddAction(canvas, action) {
        // Activate the target canvas so the existing add flows (which look
        // at active_canvas_id server-side) place the layer correctly.
        const after = () => {
            if (action === 'screen') {
                this.openPresetPicker();
            } else if (action === 'image') {
                this.imageFileAction = 'add';
                const input = document.getElementById('add-image-input');
                if (input) input.click();
            } else if (action === 'text') {
                this.addTextLayer();
            }
        };
        Promise.resolve(this.setActiveCanvas(canvas.id, { silent: true })).then(after);
    }

    openCanvasMenu(canvas, anchor) {
        // Close any pre-existing menu.
        document.querySelectorAll('.canvas-menu-popup').forEach(el => el.remove());
        const menu = document.createElement('div');
        menu.className = 'canvas-menu-popup';
        menu.innerHTML = `
            <button data-action="rename">${_h('Rename')}</button>
            <button data-action="duplicate">${_h('Duplicate')}</button>
            <button data-action="color">${_h('Change Color…')}</button>
            <button data-action="delete" class="danger">${_h('Delete')}</button>
        `;
        document.body.appendChild(menu);
        const r = anchor.getBoundingClientRect();
        menu.style.position = 'fixed';
        menu.style.top = `${r.bottom + 4}px`;
        menu.style.left = `${Math.max(8, r.right - 160)}px`;
        menu.style.zIndex = '12000';

        const close = () => {
            menu.remove();
            document.removeEventListener('mousedown', onOutside, true);
            document.removeEventListener('keydown', onKey, true);
        };
        const onOutside = (e) => { if (!menu.contains(e.target)) close(); };
        const onKey = (e) => { if (e.key === 'Escape' && !escapeCovered(menu, e)) close(); };
        // Defer to avoid catching the click that opened us.
        setTimeout(() => {
            document.addEventListener('mousedown', onOutside, true);
            document.addEventListener('keydown', onKey, true);
        }, 0);

        menu.querySelectorAll('button').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const act = btn.dataset.action;
                close();
                this._handleCanvasMenuAction(canvas, act);
            });
        });
    }

    _handleCanvasMenuAction(canvas, action) {
        if (action === 'rename') {
            const input = document.querySelector(`.canvas-group[data-canvas-id="${canvas.id}"] .canvas-name-input`);
            if (input) {
                input.readOnly = false;
                input.focus();
                input.select();
            }
        } else if (action === 'duplicate') {
            this.duplicateCanvas(canvas.id);
        } else if (action === 'color') {
            this.openCanvasColorPicker(canvas);
        } else if (action === 'delete') {
            this.appConfirm(this._deleteCanvasConfirmText(canvas),
                { id: 'canvas-delete-modal', title: _t('Delete canvas'), okLabel: _t('Delete'), danger: true })
                .then(yes => { if (yes) this.deleteCanvas(canvas.id); });
        }
    }

    // Issue 112: a screen shown on another canvas (dragged there on the Show
    // Look, Data or Power tab) is kept and moves house to that canvas; only
    // screens with nowhere else to go are deleted. The text names where the
    // kept screens go - one canvas, or each its own - and warns which of them
    // will land on top of a screen already homed there. Their position is
    // NOT changed (Matt's ruling, 2026-09-22: keep the offsets, warn), so
    // the warning is the only notice the user gets before two walls sit on
    // the same pixels.
    _deleteCanvasConfirmText(canvas) {
        const canvases = this.project.canvases || [];
        const byCanvas = new Map(canvases.map(c => [c.id, c]));
        const layers = this.project.layers || [];
        const onCanvas = layers.filter(l => l.canvas_id === canvas.id);
        const kept = onCanvas.filter(l => l.show_canvas_id && l.show_canvas_id !== canvas.id
            && byCanvas.has(l.show_canvas_id));
        const layerCount = onCanvas.length - kept.length;

        const nameOf = (id) => `'${(byCanvas.get(id) || {}).name || id}'`;
        // No "cannot be undone": undo restores a deleted canvas and its
        // screens (the Delete Canvas history entry is a full snapshot).
        let msg = layerCount > 0
            ? _tn("Delete canvas '{name}' and its {n} screen?", "Delete canvas '{name}' and its {n} screens?", layerCount, { name: canvas.name })
            : _t("Delete canvas '{name}'?", { name: canvas.name });
        if (kept.length === 0) return msg;
        const targets = [...new Set(kept.map(l => l.show_canvas_id))];
        if (targets.length === 1) {
            msg += ` ${_tn('{n} screen shown on {canvas} will move to that canvas instead.',
                '{n} screens shown on {canvas} will move to that canvas instead.', kept.length, { canvas: nameOf(targets[0]) })}`;
        } else {
            msg += ` ${_t('{n} screens shown on other canvases ({canvases}) will move to their other canvas instead.',
                { n: kept.length, canvases: targets.map(nameOf).join(', ') })}`;
        }
        // The DRAWN footprint of each screen - the axis-aligned box a 90/270
        // rotation puts on the canvas - against the screens already homed on
        // the target. getLayerBounds is the unrotated box (see the note in
        // centerSelectedLayers), so a 4x1 turned on its side warned about a
        // screen 400px to its right and missed the one under its foot.
        const cr = window.canvasRenderer;
        const bounds = (l) => {
            if (cr && typeof cr.getLayerFootprintBounds === 'function') {
                const f = cr.getLayerFootprintBounds(l);
                return f ? { x1: f.x, y1: f.y, x2: f.x + f.width, y2: f.y + f.height } : null;
            }
            return (typeof this.getLayerBounds === 'function') ? this.getLayerBounds(l) : null;
        };
        const overlaps = (a, b) => !!(a && b && a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1);
        const warnings = [];
        kept.forEach(l => {
            const r = bounds(l);
            const hits = layers
                .filter(o => o.id !== l.id && o.canvas_id === l.show_canvas_id && overlaps(r, bounds(o)))
                .map(o => o.name || _t('Screen {n}', { n: o.id }));
            if (hits.length === 0) return;
            warnings.push(_t('{name} will overlap {others} on {canvas}',
                { name: l.name || _t('Screen {n}', { n: l.id }), others: _tList(hits), canvas: nameOf(l.show_canvas_id) }));
        });
        if (warnings.length) msg += ` ${_t('Warning: {warnings}.', { warnings: warnings.join('; ') })}`;
        return msg;
    }

    openCanvasColorPicker(canvas) {
        // Clean up any stray popup from the previous implementation.
        document.querySelectorAll('.canvas-color-popup').forEach(el => el.remove());

        // Hidden color input the picker commits to; its change updates the canvas.
        let proxy = document.getElementById('canvas-color-proxy');
        if (!proxy) {
            proxy = document.createElement('input');
            proxy.type = 'color';
            proxy.id = 'canvas-color-proxy';
            proxy.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;border:0;padding:0;z-index:12000;';
            document.body.appendChild(proxy);
        }
        // Anchor it near the canvas's menu button so the native picker pops up there.
        const anchor = document.querySelector(`.canvas-group[data-canvas-id="${canvas.id}"] .canvas-menu-btn`);
        if (anchor) {
            const r = anchor.getBoundingClientRect();
            proxy.style.left = `${Math.round(r.left)}px`;
            proxy.style.top = `${Math.round(r.bottom)}px`;
        }
        proxy.value = canvas.color || '#4A90E2';
        // Split preview from commit like every other color control: dragging
        // the picker only repaints locally, and the single server PUT + undo
        // step happens once on change. Bound to both events it used to fire a
        // full PUT + saveState per drag frame — dozens of history entries for
        // one color pick.
        proxy.oninput = (e) => {
            canvas.color = (e.target.value || '').toLowerCase();
            if (window.canvasRenderer) window.canvasRenderer.render();
        };
        proxy.onchange = (e) => {
            // Native <input type=color> fires 'change' continuously while the
            // macOS system picker is dragged. Persist each frame WITHOUT its own
            // undo entry, then coalesce a single snapshot once the drag settles.
            this.updateCanvas(canvas.id, { color: (e.target.value || '').toLowerCase() }, { skipHistory: true })
                .then(() => this.debouncedSaveState('Change Canvas Color', 400, 'canvas-color'));
        };

        // Same rule as every other color control: custom wheel on PC, native OS
        // picker on macOS. Either way it opens directly on "Change Color".
        const useCustom = window.LRDColorPicker && window.LRDColorPicker.isEnabled();
        if (useCustom && window.LRDColorWindow && typeof window.LRDColorWindow.open === 'function') {
            window.LRDColorWindow.open(proxy, proxy.value);
        } else {
            proxy.click(); // native OS color picker (macOS wheel)
        }
    }

    updateLayerOrderControls() {
        // v0.8 Slice 2.5: per-layer ▲▼ arrows. Disable the up arrow on the
        // top-most layer of each canvas group, the down arrow on the
        // bottom-most. Display order in the sidebar is reverse of the layer
        // array (newest on top), so within a canvas the FIRST displayed
        // layer is the LAST one in the array, the up arrow on that one is
        // disabled, etc.
        if (!this.project || !this.project.canvases) return;
        // v0.8.6.3: group by view-effective canvas (show_canvas_id ||
        // canvas_id in show views) so the ▲▼ arrow enable/disable matches
        // the sidebar group the layer is currently shown in.
        const isShowView = !!(window.canvasRenderer && window.canvasRenderer.isShowLookView
            && window.canvasRenderer.isShowLookView());
        const effCid = (l) => (isShowView && l.show_canvas_id) ? l.show_canvas_id : l.canvas_id;
        // Group layer ids by canvas, in display order (reverse-array).
        const reversed = [...(this.project.layers || [])].reverse();
        const byCanvas = new Map();
        reversed.forEach(l => {
            const cid = effCid(l);
            if (!byCanvas.has(cid)) byCanvas.set(cid, []);
            byCanvas.get(cid).push(l.id);
        });
        document.querySelectorAll('#layers-list .layer-item').forEach(el => {
            const lid = parseInt(el.dataset.layerId, 10);
            const layer = (this.project.layers || []).find(l => l.id === lid);
            if (!layer) return;
            const ids = byCanvas.get(effCid(layer)) || [];
            const idx = ids.indexOf(lid);
            const up = el.querySelector('.layer-move-up');
            const down = el.querySelector('.layer-move-down');
            if (up) up.disabled = idx <= 0;
            if (down) down.disabled = idx < 0 || idx >= ids.length - 1;
        });
    }

    // v0.8 Slice 2.5: reorder a layer up/down by one slot, but only within
    // its own canvas group. Display order is reverse of array order, so
    // delta=-1 (visual up) corresponds to a HIGHER array index swap.
    moveLayerWithinCanvas(layerId, delta) {
        if (!this.project || !this.project.layers) return;
        const layer = this.project.layers.find(l => l.id === layerId);
        if (!layer) return;
        // v0.8.6.3: route through view-effective canvas so reorder
        // operates on the same group the sidebar shows in show views.
        const isShowView = !!(window.canvasRenderer && window.canvasRenderer.isShowLookView
            && window.canvasRenderer.isShowLookView());
        const effCid = (l) => (isShowView && l.show_canvas_id) ? l.show_canvas_id : l.canvas_id;
        const ownCid = effCid(layer);
        // Build the within-canvas display-order id list.
        const reversed = [...this.project.layers].reverse();
        const sameCanvasIds = reversed.filter(l => effCid(l) === ownCid).map(l => l.id);
        const localIdx = sameCanvasIds.indexOf(layerId);
        const nextLocal = localIdx + delta;
        if (localIdx < 0 || nextLocal < 0 || nextLocal >= sameCanvasIds.length) return;
        const swapWithId = sameCanvasIds[nextLocal];
        // Build the full display-order id list and swap just those two.
        const displayIds = reversed.map(l => l.id);
        const a = displayIds.indexOf(layerId);
        const b = displayIds.indexOf(swapWithId);
        if (a < 0 || b < 0) return;
        [displayIds[a], displayIds[b]] = [displayIds[b], displayIds[a]];
        this.applyDisplayOrder(displayIds, 'Reorder Layers');
    }

    reorderLayersByDrag(draggedId, targetId, insertAfter = false) {
        const displayIds = [...document.querySelectorAll('#layers-list .layer-item')].map(el => parseInt(el.dataset.layerId, 10));
        const from = displayIds.indexOf(draggedId);
        const to = displayIds.indexOf(targetId);
        if (from < 0 || to < 0) return;
        const [moved] = displayIds.splice(from, 1);
        let insertIndex = to;
        if (insertAfter && to >= 0) {
            insertIndex = to + 1;
        }
        if (from < to && insertAfter) {
            insertIndex -= 1;
        }
        displayIds.splice(insertIndex, 0, moved);
        this.applyDisplayOrder(displayIds, 'Reorder Layers');
    }

    applyDisplayOrder(displayIds, historyAction) {
        if (!this.project || !this.project.layers) return;
        // v0.11.0: a screen group is one screen, so its members move as one
        // block and can never be left separated by an unrelated layer. Every
        // reorder path (the ▲▼ arrows and sidebar drag alike) funnels through
        // here, so this is the one place that has to enforce it.
        if (typeof this.normalizeGroupBlocks === 'function') {
            displayIds = this.normalizeGroupBlocks(displayIds);
        }
        const layerMap = new Map(this.project.layers.map(l => [l.id, l]));
        const newDisplay = displayIds.map(id => layerMap.get(id)).filter(Boolean);
        const newOrder = [...newDisplay].reverse();
        sendClientLog('reorder_layers', {
            action: historyAction,
            newOrder: newOrder.map(l => ({ id: l.id, name: l.name }))
        });
        // v0.10.5: snapshot AFTER the reorder. Taken before, the entry held
        // the pre-reorder order, so Undo-then-Redo silently lost the reorder
        // (same bug class as the v0.10.0 "Add Layer" fix).
        this.project.layers = newOrder;
        // v0.11.0: this save goes out as POST /api/project, which merges the
        // payload with NO group integrity pass - so anything stale in the
        // client's copy becomes the canonical project. Drop the cross-member
        // steps the server's own rule would have pruned BEFORE the snapshot,
        // so the history entry and the server end up holding the same thing.
        // No-op on a project with no cross-member wiring.
        if (typeof this.pruneStaleCrossLayerPaths === 'function') {
            this.pruneStaleCrossLayerPaths();
        }
        this.saveState(historyAction);
        this.updateUI();
        this.saveProject();
    }
    
    /**
     * Slice 6: write a toolbar Raster: W x H change to the active canvas via
     * PUT /api/canvas/<id>. Source-of-truth lives on the canvas object, no
     * project-root mirror. `axis` is 'width' or 'height'; `value` is the new
     * dimension; `isShow` selects show_raster_* vs raster_*.
     *
     * v0.8.5.2 made the two rasters fully independent, so a Pixel Map edit
     * never touched Show Look. That left a screen sized before Show Look was
     * ever opened stuck at the old raster: set 4K, change to 8K, switch to
     * Show Look, still 4K, with no hint why.
     *
     * v0.10.5.1 restores the v0.7.6.1 link using the same rule the per-layer
     * show offsets already use: Show Look FOLLOWS Pixel Map while the two
     * still match, and stops the moment the user sets a different Show Look
     * raster. Independence is preserved once it actually means something;
     * until then the two track. The link is one-way, editing the Show Look
     * raster never rewrites the Pixel Map raster.
     */
    _writeToolbarRasterToActiveCanvas(axis, value, isShow) {
        return this._writeToolbarRasterSize({ [axis]: value }, isShow);
    }

    // The same write for both axes at once ({width, height}, either may be
    // left out): one PUT, so one undo step. Match Screens and the list of
    // common sizes write through here; a typed W or H comes in through the
    // one-axis call above.
    _writeToolbarRasterSize(size, isShow) {
        if (!this.project || !Array.isArray(this.project.canvases)) return Promise.resolve(null);
        const canvasId = this.project.active_canvas_id;
        const c = this.project.canvases.find(x => x.id === canvasId);
        if (!c) return Promise.resolve(null);
        const patch = {};
        ['width', 'height'].forEach(axis => {
            const value = size ? size[axis] : undefined;
            if (value === undefined || value === null) return;
            if (isShow) {
                patch[axis === 'width' ? 'show_raster_width' : 'show_raster_height'] = value;
                return;
            }
            const key = axis === 'width' ? 'raster_width' : 'raster_height';
            const showKey = axis === 'width' ? 'show_raster_width' : 'show_raster_height';
            const pixelBefore = Number(c[key]) || 0;
            const showBefore = Number(c[showKey]) || 0;
            // Linked while equal, or while Show Look has no size of its own yet.
            const linked = showBefore === 0 || showBefore === pixelBefore;
            patch[key] = value;
            if (linked) patch[showKey] = value;
        });
        if (!Object.keys(patch).length) return Promise.resolve(null);
        // Optimistic local update so the renderer (which reads from the
        // canvas object via getters) repaints immediately, before the PUT
        // round-trip. The server response will overwrite this with the
        // canonical state.
        Object.assign(c, patch);
        this.syncCanvasSizeList();
        this.saveRasterSize();
        if (typeof sendClientLog === 'function') {
            ['width', 'height'].forEach(axis => {
                if (!size || size[axis] === undefined || size[axis] === null) return;
                sendClientLog('raster_change', {
                    axis, value: size[axis], isShow,
                    view: window.canvasRenderer && window.canvasRenderer.viewMode,
                    canvas_id: canvasId,
                });
            });
        }
        if (typeof this.updateCanvas === 'function') {
            return this.updateCanvas(canvasId, patch);
        }
        return Promise.resolve(null);
    }

    // A size picked in the list beside the Canvas Size boxes: both numbers
    // typed at once, on the active canvas and for the size this tab shows.
    // A size the canvas already has writes nothing.
    pickCanvasSize(width, height) {
        const r = window.canvasRenderer;
        if (!this.project || !r || !(width > 0) || !(height > 0)
                || (width === Number(r.rasterWidth) && height === Number(r.rasterHeight))) {
            this.syncCanvasSizeList();
            return Promise.resolve(false);
        }
        const done = this._writeToolbarRasterSize({ width, height }, r.isShowLookView());
        this.syncRasterFromProject();
        r.render();
        return Promise.resolve(done).then(() => true);
    }

    // Match Screens (owner, 2026-11-18): the toolbar button right of the
    // Canvas Size fields. The active canvas takes the furthest right edge
    // and the furthest bottom edge of its VISIBLE screens as its width and
    // height; its origin stays 0,0 and no screen moves. A screen counts only
    // where the renderer draws it (render()'s own `l.visible` test, so a
    // screen with no visible flag at all does not count either); text and
    // image layers never count. "On the canvas" and "where it is" are the
    // view's own, as the toolbar fields are: Pixel Map and Cabinet ID size
    // the Pixel Map canvas from each screen's canvas_id and position, Show
    // Look, Data and Power the Show Look canvas from its show canvas and
    // show position (the renderer's _effectiveLayerCanvasId and its draw
    // frame). A screen is measured by the cabinets that carry pixels, as
    // the processor span is (_canvasFields): hidden and blank cabinets are
    // left out, so the canvas ends at the last cabinet with pixels. Each
    // cabinet is its own drawn rectangle (half columns and rows at their
    // real size), turned for a 90 or 270 rotation and moved by the Show
    // Look offset (canvas.js _layerDrawFrame / _drawnPanelRect).
    //
    // Returns {width, height, screens, pastOrigin} or null when no visible
    // screen has a cabinet with pixels. pastOrigin names the screens that
    // start left of or above 0,0 (the canvas cannot show all of them).
    _matchScreensDrawnBox(layer) {
        const r = window.canvasRenderer;
        const panels = Array.isArray(layer.panels) ? layer.panels : [];
        if (!panels.length || typeof r._layerDrawFrame !== 'function'
                || typeof r._drawnPanelRect !== 'function') {
            // A screen with no cabinet list is drawn from its grid.
            return panels.length ? null : r.getLayerFootprintInActiveView(layer);
        }
        const frame = r._layerDrawFrame(layer);
        let box = null;
        panels.forEach(panel => {
            if (!panel || panel.hidden || panel.blank) return;
            const q = r._drawnPanelRect(frame, panel);
            if (!q || !(q.width > 0) || !(q.height > 0)) return;
            const x1 = q.x + q.width;
            const y1 = q.y + q.height;
            box = box ? { x: Math.min(box.x, q.x), y: Math.min(box.y, q.y),
                          x1: Math.max(box.x1, x1), y1: Math.max(box.y1, y1) }
                : { x: q.x, y: q.y, x1, y1 };
        });
        return box ? { x: box.x, y: box.y, width: box.x1 - box.x, height: box.y1 - box.y } : null;
    }

    _matchScreensSize() {
        const p = this.project;
        const r = window.canvasRenderer;
        if (!p || !r || typeof r.getLayerFootprintInActiveView !== 'function') return null;
        const activeId = p.active_canvas_id || null;
        const onCanvas = (l) => (typeof r._effectiveLayerCanvasId === 'function'
            ? r._effectiveLayerCanvasId(l) : (l.canvas_id || null)) === activeId;
        const screens = (p.layers || []).filter(l => l && (l.type || 'screen') === 'screen'
            && l.visible && onCanvas(l));
        let right = 0;
        let bottom = 0;
        let counted = 0;
        const pastOrigin = [];
        screens.forEach(l => {
            const b = this._matchScreensDrawnBox(l);
            if (!b) return;
            counted += 1;
            right = Math.max(right, b.x + b.width);
            bottom = Math.max(bottom, b.y + b.height);
            if (b.x < -1e-6 || b.y < -1e-6) pastOrigin.push(l.name || _t('Screen {n}', { n: l.id }));
        });
        if (!counted) return null;
        // Whole pixels, the way the canvas check rounds a span (canvasExtent).
        const whole = (v) => (typeof this.canvasExtent === 'function'
            ? this.canvasExtent(v) : Math.ceil((Number(v) || 0) - 1e-6));
        return { width: whole(right), height: whole(bottom), screens: counted, pastOrigin };
    }

    matchCanvasToScreens() {
        const r = window.canvasRenderer;
        if (!this.project || !r) return Promise.resolve(false);
        const size = this._matchScreensSize();
        const say = (msg) => { if (typeof this._toast === 'function') this._toast(msg, false); };
        if (!size) {
            say(_t('Match Screens: there are no visible screens on this canvas.'));
            return Promise.resolve(false);
        }
        if (size.width < 1 || size.height < 1) {
            say(_t('Match Screens: the visible screens all sit above or left of 0,0.'));
            return Promise.resolve(false);
        }
        // The canvas starts at 0,0 and no screen moves, so a screen that
        // starts left of or above it stays partly off the canvas: say which.
        const warnPastOrigin = () => {
            const names = size.pastOrigin || [];
            if (!names.length) return;
            say(_tn('Match Screens: {names} starts left of or above 0,0 and stays there, so the canvas does not show all of it.',
                'Match Screens: {names} start left of or above 0,0 and stay there, so the canvas does not show all of them.',
                names.length, { names: _tList(names) }));
        };
        const isShow = r.isShowLookView();
        if (size.width === Number(r.rasterWidth) && size.height === Number(r.rasterHeight)) {
            say(_t('The canvas already fits its screens: {size}.', { size: `${size.width} × ${size.height}` }));
            warnPastOrigin();
            return Promise.resolve(false);
        }
        if (typeof sendClientLog === 'function') {
            sendClientLog('match_screens', {
                from: [r.rasterWidth, r.rasterHeight], to: [size.width, size.height],
                screens: size.screens, isShow, canvas_id: this.project.active_canvas_id,
                past_origin: size.pastOrigin,
            });
        }
        const done = this._writeToolbarRasterSize({ width: size.width, height: size.height }, isShow);
        if (typeof this.syncRasterFromProject === 'function') this.syncRasterFromProject();
        r.render();
        warnPastOrigin();
        return Promise.resolve(done).then(() => true);
    }

    renameLayer(layer, nameElement) {
        const currentName = layer.name;
        let renameFinished = false;
        const input = document.createElement('input');
        input.type = 'text';
        input.value = currentName;
        // v0.11.0: the edit cue rides on .editing (styled in theme.css); an
        // inline border/background loses to the themed field rule's !important.
        input.className = 'layer-name-input editing';
        input.style.cssText = 'color: #e0e0e0; padding: 2px 4px; border-radius: 3px; font-size: 13px; font-weight: 600; width: 100%;';
        
        nameElement.textContent = '';
        nameElement.appendChild(input);
        input.focus();
        input.select();
        
        const finishRename = () => {
            if (renameFinished) return;
            renameFinished = true;
            let newName = input.value.trim() || currentName;
            // A locked screen keeps its name, and the error says why.
            if (newName !== currentName && this._layerLocked(layer)) {
                this._showLockedError([layer]);
                newName = currentName;
            }
            layer.name = newName;

            if (newName !== currentName) {
                this.saveState('Rename Layer');
                if (typeof sendClientLog === 'function') {
                    sendClientLog('rename_layer', { id: layer.id, from: currentName, to: newName });
                }
            }
            
            // _putLayer: a rename is a hand on the screen (the `edited`
            // marker rides the PUT).
            this._putLayer(layer.id, { name: newName })
            .then(() => {
                this.renderLayers();
            });
        };
        
        input.addEventListener('blur', finishRename);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                finishRename();
            } else if (e.key === 'Escape') {
                // Undo audit: mark finished BEFORE tearing down, or the blur
                // this re-render fires commits the typed name the user just
                // canceled - PUT, history entry and all.
                renameFinished = true;
                layer.name = currentName;
                this.renderLayers();
            }
        });
    }
    
}

for (const k of Object.getOwnPropertyNames(_CanvasUi.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_CanvasUi.prototype, k));
    }
}
