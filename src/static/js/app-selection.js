// app-selection: the multi-select model for LEDRasterApp - which layers
// are selected (getSelectedLayers, setSelectedLayersByIds,
// toggleLayerSelection, selectLayerRange), applying an edit to all of
// them (applyToSelectedLayers), and the project-layer list hygiene the
// selection depends on (upsertProjectLayer, dedupeProjectLayers).
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

class _Selection {
    getSelectedLayers() {
        if (!this.project || !this.project.layers) return [];
        this.dedupeProjectLayers('get_selected_layers');
        if (!this.selectedLayerIds || this.selectedLayerIds.size === 0) {
            return this.currentLayer ? [this.currentLayer] : [];
        }
        return this.project.layers.filter(l => this.selectedLayerIds.has(l.id));
    }

    upsertProjectLayer(layer) {
        if (!this.project || !this.project.layers || !layer) return;
        const index = this.project.layers.findIndex(l => l.id === layer.id);
        if (index >= 0) {
            this.project.layers[index] = layer;
        } else {
            this.project.layers.push(layer);
            // A screen added is a screen somebody made: the server's add
            // clears the project's pristine flag, and this copy says so at
            // once, so the new screen is never taken for the startup
            // stand-in and kept out of view (app-start-page.js
            // _standInOutOfView, owner 2026-12-01).
            this.project.is_pristine = false;
        }
    }

    dedupeProjectLayers(reason = 'unknown') {
        if (!this.project || !Array.isArray(this.project.layers)) return;
        const seen = new Set();
        const deduped = [];
        const dropped = [];
        this.project.layers.forEach(layer => {
            if (!layer || layer.id === undefined || layer.id === null) return;
            if (seen.has(layer.id)) {
                dropped.push(layer.id);
                return;
            }
            seen.add(layer.id);
            deduped.push(layer);
        });
        if (dropped.length > 0) {
            this.project.layers = deduped;
            this.selectedLayerIds = new Set([...this.selectedLayerIds].filter(id => seen.has(id)));
            if (this.currentLayer && !seen.has(this.currentLayer.id)) {
                this.currentLayer = this.project.layers.length > 0 ? this.project.layers[0] : null;
            } else if (this.currentLayer) {
                this.currentLayer = this.project.layers.find(l => l.id === this.currentLayer.id) || this.currentLayer;
            }
            if (typeof sendClientLog === 'function') {
                sendClientLog('project_layers_deduped', { reason, droppedIds: dropped });
            }
        }
        // A screen the page has no note of yet is noted as it came in
        // (app-core _noteLayersKnown): what its first save changes.
        if (typeof this._noteLayersKnown === 'function') this._noteLayersKnown();
    }

    applyToSelectedLayers(fn) {
        const layers = this.getSelectedLayers();
        // v0.11.0: a screen group is ONE screen, so an edit to a member is an
        // edit to the wall. Rather than teach ~70 control handlers about
        // groups, snapshot the shareable fields here, let `fn` do its existing
        // work, then copy across only what actually changed (see
        // GROUP_SHARED_LAYER_FIELDS in app-screen-groups.js). Diffing is what
        // keeps an unrelated edit from silently repainting a peer.
        //
        // A LOCKED SCREEN STAYS UNCHANGED (the owner's ruling, 2026-10-16):
        // `fn` runs over every selected screen as before, and the hold puts
        // each locked one back exactly as it was, so the unlocked ones take
        // the edit and the locked ones - and locked group peers the edit
        // would have reached - are named in one error, with the fields
        // repainted so the locked values snap back (_reportLockedEdit).
        // Holding rather than skipping keeps the handlers untouched and
        // reports a locked screen only when the edit would really change it.
        const hold = this._holdLockedLayers ? this._holdLockedLayers(layers) : null;
        const snapshot = this._snapshotSharedFields
            ? this._snapshotSharedFields(layers) : null;
        // NOR IS A LOCKED SCREEN REPACKED THROUGH ANOTHER (the owner's
        // ruling, 2026-10-23): a power setting written onto an unlocked
        // member of a locked screen's group (its panel watts, say) can move
        // the group's packing % (circuitCapacity). The edit is checked once
        // it is written; when it moves a locked screen's %, every screen it
        // reached is put back and the locked screen is named, so the
        // caller's commit records nothing. The same for a locked screen
        // whose circuits the edit would move on a multi box it shares with
        // a screen the edit reached (the list marked why: 'shared').
        const repack = this._repackEditTrial ? this._repackEditTrial(layers) : null;
        layers.forEach(fn);
        let refused = hold ? hold.release() : [];
        if (snapshot && this._propagateChangedSharedFields) {
            this._propagateChangedSharedFields(layers, snapshot, { lockedOut: refused });
        }
        const repacked = repack ? repack() : [];
        if (repacked.length) refused = repacked;
        // Called with nothing refused too: a commit that reaches the funnel
        // ends the attempt and lets a waiting snap-back repaint run.
        if (this._reportLockedEdit) {
            this._reportLockedEdit(refused, repacked.length ? (repacked.why || 'repack') : null);
        }
    }

    setSelectedLayersByIds(ids, primaryId = null) {
        // Not a pick in the Screens list: a grouped screen moves with its
        // group again (#125, _listPickedMember).
        this._listPickedLayerId = null;
        this.selectedLayerIds = new Set(ids);
        if (primaryId && this.selectedLayerIds.has(primaryId)) {
            this.currentLayer = this.project.layers.find(l => l.id === primaryId) || this.currentLayer;
        } else if (this.selectedLayerIds.size > 0) {
            const firstId = this.selectedLayerIds.values().next().value;
            this.currentLayer = this.project.layers.find(l => l.id === firstId) || this.currentLayer;
        } else {
            this.currentLayer = null;
        }
        if (this.currentLayer) {
            this.lastSelectedLayerId = this.currentLayer.id;
            this.selectionAnchorLayerId = this.currentLayer.id;
        }
        // The primary screen's canvas becomes the active one, as for every
        // other way of selecting: a click on a group's header on another
        // canvas left the toolbar's Raster W x H on the canvas before it
        // (owner's report, 1.6.0 beta.5). preserveSelection: the ids given
        // are the selection, whatever canvases they sit on.
        if (typeof this._activateCanvasForLayer === 'function') {
            this._activateCanvasForLayer(this.currentLayer, { preserveSelection: true });
        }
        this._screenSelectionChanged();
        this.renderLayers();
        this.loadLayerToInputs();
        window.canvasRenderer.render();
    }

    // The screen selection just changed (and currentLayer agrees with it):
    // the Pixel Map cabinet selection lets go of cabinets on screens that
    // left it, and the bulk bar recounts. The render path only reads the
    // selection (_pixelMapSelectionHits); this is where it is pruned.
    _screenSelectionChanged() {
        if (typeof this._prunePixelMapSelection === 'function') this._prunePixelMapSelection();
        if (typeof this.updatePixelMapBulkActionUI === 'function') this.updatePixelMapBulkActionUI();
    }

    toggleLayerSelection(layer) {
        if (!layer) return;
        this._listPickedLayerId = null;   // (#125, _listPickedMember)
        if (!this.selectedLayerIds || this.selectedLayerIds.size === 0) {
            this.selectedLayerIds = new Set([layer.id]);
            this.currentLayer = layer;
        } else if (this.selectedLayerIds.has(layer.id)) {
            this.selectedLayerIds.delete(layer.id);
            if (this.currentLayer && this.currentLayer.id === layer.id) {
                const nextId = this.selectedLayerIds.values().next().value;
                this.currentLayer = nextId ? this.project.layers.find(l => l.id === nextId) : null;
            }
        } else {
            this.selectedLayerIds.add(layer.id);
            this.currentLayer = layer;
        }
        this.lastSelectedLayerId = layer.id;
        if (!this.selectionAnchorLayerId) {
            this.selectionAnchorLayerId = layer.id;
        }
        // Slice 4 + Slice 13: auto-activate this layer's canvas, but PRESERVE
        // any existing cross-canvas multi-selection. Without this flag,
        // setActiveCanvas would drop selected layers in other canvases - which
        // breaks the "select layers across canvases and bulk-edit them" flow
        // (e.g. shift-click SR in c1, then DJ in c2, then change panel size on
        // both at once).
        this._activateCanvasForLayer(this.currentLayer, { preserveSelection: true });
        this._screenSelectionChanged();
        this.renderLayers();
        this.loadLayerToInputs();
        window.canvasRenderer.render();
    }

    selectLayerRange(layer) {
        if (!layer || !this.project || !this.project.layers) return;
        this._listPickedLayerId = null;   // (#125, _listPickedMember)
        const order = this.layerListOrder || [...this.project.layers].reverse().map(l => l.id);
        const anchorId = this.selectionAnchorLayerId || (this.currentLayer ? this.currentLayer.id : layer.id);
        const startIndex = order.indexOf(anchorId);
        const endIndex = order.indexOf(layer.id);
        if (startIndex === -1 || endIndex === -1) {
            this.selectLayer(layer);
            return;
        }
        const [from, to] = startIndex <= endIndex ? [startIndex, endIndex] : [endIndex, startIndex];
        const rangeIds = order.slice(from, to + 1);
        this.selectedLayerIds = new Set(rangeIds);
        this.currentLayer = layer;
        this.lastSelectedLayerId = layer.id;
        // Slice 4 + Slice 13: same preserveSelection trick as
        // toggleLayerSelection so a shift-click range selection that crosses
        // canvas boundaries doesn't get its other-canvas members culled
        // when the active canvas auto-switches.
        this._activateCanvasForLayer(layer, { preserveSelection: true });
        this._screenSelectionChanged();
        this.renderLayers();
        this.loadLayerToInputs();
        window.canvasRenderer.render();
    }

    // A group's header in the Screens list, the twins of toggleLayerSelection
    // and selectLayerRange. A group is its members, so the header's Cmd/Ctrl
    // adds them all (or, all selected already, takes them all out), and the
    // anchor stays where the row clicks leave it.
    toggleGroupSelection(group) {
        const ids = this.getGroupMembers(group).map(l => l.id);
        if (ids.length === 0) return;
        const anchor = this.selectionAnchorLayerId;
        const selected = new Set(this.selectedLayerIds || []);
        const whole = ids.every(id => selected.has(id));
        ids.forEach(id => (whole ? selected.delete(id) : selected.add(id)));
        const stays = this.currentLayer && selected.has(this.currentLayer.id);
        this.setSelectedLayersByIds([...selected], whole && stays ? this.currentLayer.id : ids[0]);
        if (anchor) this.selectionAnchorLayerId = anchor;
    }

    // Shift on a group's header: everything from the anchor to the group, in
    // the order selectLayerRange reads, the group whole. A group the anchor
    // was selected with stays whole too, so header to header takes both.
    selectGroupRange(group) {
        const ids = this.getGroupMembers(group).map(l => l.id);
        if (ids.length === 0) return;
        const order = this.layerListOrder || [...this.project.layers].reverse().map(l => l.id);
        const anchorId = this.selectionAnchorLayerId || (this.currentLayer ? this.currentLayer.id : ids[0]);
        if (order.indexOf(anchorId) === -1) {
            this.setSelectedLayersByIds(ids, ids[0]);
            return;
        }
        const anchorLayer = this.project.layers.find(l => l.id === anchorId);
        const anchorGroup = anchorLayer && anchorLayer.group_id ? this.resolveGroup(anchorLayer.group_id) : null;
        const anchorWall = anchorGroup ? this.getGroupMembers(anchorGroup).map(l => l.id) : [];
        const wallSelected = anchorWall.length > 0 && anchorWall.every(id => this.selectedLayerIds.has(id));
        const spots = [...ids, anchorId, ...(wallSelected ? anchorWall : [])]
            .map(id => order.indexOf(id)).filter(i => i !== -1);
        const rangeIds = order.slice(Math.min(...spots), Math.max(...spots) + 1);
        this.setSelectedLayersByIds(rangeIds, ids[0]);
        this.selectionAnchorLayerId = anchorId;
    }

    // Cmd/Ctrl+A (app-menubar's handleMenuShortcut). Selects everything in
    // the current view: on Pixel Map with a cabinet selection already open,
    // every cabinet of the selected screens (selectAllPixelMapPanels); otherwise
    // every visible layer on the ACTIVE canvas - the same set a marquee
    // over the whole canvas would build, so the Screens panel rows follow
    // through setSelectedLayersByIds. Layers on other canvases are left
    // alone, so "all" means the canvas the person is working in. Returns
    // what it selected ('cabinets', 'layers' or 'none') for the caller's
    // log line.
    //
    // Before this existed Ctrl+A fell through to the browser, which
    // selected every label in the app as TEXT; the next drag on the canvas
    // then dragged that text selection instead of marquee-selecting
    // (Windows/Firefox report, 2026-09-16). The keydown is preventDefault'd
    // by the dispatcher, and #app is user-select: none besides.
    selectAllInView() {
        if (!this.project || !this.project.layers) return 'none';
        const renderer = window.canvasRenderer;
        const viewMode = renderer ? renderer.viewMode : 'pixel-map';
        if (viewMode === 'pixel-map' && this.currentLayer
                && this.getPixelMapSelectedPanels().length > 0
                && typeof this.selectAllPixelMapPanels === 'function') {
            this.selectAllPixelMapPanels();
            return 'cabinets';
        }
        const activeId = this.project.active_canvas_id || null;
        const canvasOf = (layer) => (renderer && renderer._effectiveLayerCanvasId)
            ? renderer._effectiveLayerCanvasId(layer)
            : (layer.canvas_id || null);
        const ids = this.project.layers
            .filter(l => l.visible !== false)
            .filter(l => !activeId || canvasOf(l) === activeId)
            .map(l => l.id);
        if (ids.length === 0) return 'none';
        const primaryId = (this.currentLayer && ids.includes(this.currentLayer.id))
            ? this.currentLayer.id : ids[ids.length - 1];
        this.setSelectedLayersByIds(ids, primaryId);
        return 'layers';
    }
}

for (const k of Object.getOwnPropertyNames(_Selection.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Selection.prototype, k));
    }
}
