// app-screen-groups: feature methods for LEDRasterApp, attached to the
// prototype via the carrier class.
//
// ── Screen groups (v0.11.0), step 3: the Screens sidebar ─────────────────
//
// A group IS A SINGLE LAYER. It is one wall that happens to be built from two
// cabinet sizes: the per-layer grid is uniform, so a wall of 1m JP5 cabinets
// AND 0.5m standard cabinets HAS to be two layers - but the user built one
// wall, and everything they do to it should treat it as one.
//
// That is why the sidebar shows ONE ROW per group, carrying the group's name
// and its combined figures (from getGroupTotals, step 2), with a disclosure
// arrow to expand to the members when one of them actually needs editing.
// Collapsed is the default, because the members are an implementation detail
// of how the wall was built, not the thing the user is managing.
//
// The same rule drives the rest of the file:
//   * visibility, lock, delete, duplicate and z-order act on the WHOLE group
//   * Screen Info edits propagate to every member for the settings a wall can
//     share (see GROUP_SHARED_LAYER_FIELDS below - the per-member fields are
//     the ones that describe an individual cabinet grid: its cabinet size,
//     columns, rows, position and per-cabinet weight/watts)
//   * a group's members can never end up separated in the layer list by an
//     unrelated screen
//
// Inline rename, the ⋮ actions menu and the popup wiring still follow the
// canvas-group precedent in app-canvas-ui.js (buildCanvasGroupEl /
// _wireCanvasGroupEl / openCanvasMenu), because that is how this app already
// names and acts on a thing in the Screens list.
//
// Persistence: every mutation writes BOTH sides of the relationship
// (project.groups[n].layer_ids and layer.group_id) and then PUTs the whole
// project. /api/project (restore_project) is the one funnel that runs
// _enforce_group_integrity, so the SERVER decides what a membership that
// disagrees with itself repairs to - none of that logic is repeated here.
import { LEDRasterApp, LIVE_WRITES, liveWritesOut, liveWritesLanded } from './app-core.js';
import { sendClientLog, holdDragOff, nameFieldEnter, escapeCovered, showLookOwn } from './helpers.js';
import { stripScreenFeeds, SCREEN_FEED_KEYS } from './app-clipboard.js';
import { s3dCopyPlacement } from './app-stage3d.js';

// What the grayed "Route <group> as one screen" switch says when the
// members' cabinet sizes differ (updateGroupRouteControl).
const ROUTE_SIZES_DIFFER_TEXT =
    'Cabinet sizes differ, so runs stay per screen. Use Custom to run across.';

// How many times a group change sends the show while edits keep coming in
// under its answer (_commitGroupChange).
const GROUP_SENDS = 10;

class _ScreenGroups {

    // The settings every member must agree on BEFORE it can be a group.
    // A group is one screen, so a port crossing a member boundary needs a
    // single rule set to be checked against. These are what the mismatch
    // dialog resolves.
    //
    // lowLatency is here for the same reason bit depth is: it is a
    // PROCESSOR-WIDE mode, not a per-cabinet dressing. Two Brompton members
    // that disagree about it sit at 525,000 and 262,500 px/port, and a port
    // drawn across the boundary is then judged at whichever figure the owning
    // member happens to carry - one wall, two capacities, no error. It is also
    // in GROUP_SHARED_LAYER_FIELDS below, but that list only propagates on an
    // EDIT; without an entry here nothing checks it at creation.
    //
    // app.py's GROUP_SHARED_SETTINGS is the server's copy of this list. It is
    // only read by validate_group_settings, which no route calls today; it is
    // kept in step with this one, the same normalization included.
    // powerVoltage is here because a GROUP is one wall, and one wall runs on
    // one supply. Two sections of the same wall on 110 V and 208 V is a wiring
    // error, not a configuration - so it is resolved at the point of grouping
    // like bit depth, rather than reported forever as "Mixed voltage" with no
    // way to answer it. (A PROJECT may legitimately span voltages: two walls,
    // two supplies. That case is handled the other way round - getPowerCounts
    // refuses to blend them and reports each voltage separately.)
    // powerAmperage joins it for the same reason (QA 1.6.0-beta.4): the
    // circuits of one wall are cut on one breaker size, and a 20 A member
    // grouped with a 15 A one used to group without a word, each member
    // packing its own circuits while Power Settings showed whichever
    // member was current. powerAmperageCustom is not here: it is only the
    // cache of the last typed figure, and the figure a screen RUNS on is
    // powerAmperage (_writeGroupSettings keeps the cache in step).
    get GROUP_SHARED_SETTINGS() {
        return ['processorType', 'bitDepth', 'frameRate', 'lowLatency', 'powerVoltage',
                'powerAmperage'];
    }

    // Fields a Screen Info edit propagates to every member, because they
    // describe THE WALL rather than one cabinet grid inside it.
    //
    // Everything NOT in this list stays per member, and the omissions are
    // deliberate:
    //   columns / rows / cabinet_width / cabinet_height / panel_width_mm /
    //   panel_height_mm   the grid itself - the whole reason the wall needed
    //                     more than one layer
    //   panel_weight / panelWatts   per-CABINET figures. A 1m JP5 and a 0.5m
    //                     standard cabinet do not weigh or draw the same, and
    //                     getGroupTotals sums each member's own figure
    //   weight_unit       half of panel_weight: the unit says what the
    //                     number means. Shared, a kg picked on one member
    //                     relabeled every peer's lb figure as kg (45.19 lb
    //                     read 45.19 kg, and the wall's total jumped by
    //                     half again). Each member keeps its own unit;
    //                     getGroupTotals converts each one before it sums
    //   offset_x / offset_y / showOffsetX / showOffsetY / rotation   position.
    //                     The members sit at different places BY DESIGN; the
    //                     canvas already drags them as one
    //   sizeByDimensions / targetWidth / targetHeight / targetUnit   these
    //                     derive columns/rows, so they are grid, not wall
    //   panels            per-panel blank / hidden / half-tile state
    //   customPortPaths / customPortIndex / powerCustomPath /
    //   customPortOverrides / powerCustomOverrides /
    //   portLabelOverrides*   hand-drawn per-grid paths and the per-run
    //                     overrides that reserve their numbers - a redrawn
    //                     port is one physical cable on ONE member
    //   screenName*Offset*   label POSITIONS. The canvas draws one label per
    //                     group from the first member's config, so a peer's
    //                     stored offset must not be overwritten
    //   name / visible / locked / group_id / canvas_id   identity, and the
    //                     whole-group actions below own the rest
    get GROUP_SHARED_LAYER_FIELDS() {
        return [
            // Processor / data
            'processorType', 'lowLatency', 'bitDepth', 'frameRate',
            'portMappingMode', 'portNumberOrder', 'flowPattern',
            'portLabelTemplatePrimary', 'portLabelTemplateReturn',
            'showDataFlowPortInfo', 'showDataFlowPortLoad',
            'showDataCableTags',
            'dataFlowColor', 'dataFlowLabelSize',
            'arrowColor', 'arrowLineWidth', 'arrowSize',
            'primaryColor', 'primaryTextColor', 'backupColor',
            'backupTextColor', 'randomDataColors',
            // Power
            'powerVoltage', 'powerVoltageCustom', 'powerAmperage',
            'powerAmperageCustom', 'powerMaximize', 'powerOrganized',
            'powerPlanAverage',
            'powerNumberOrder',
            'powerFlowPattern', 'powerLineWidth', 'powerLineColor',
            'powerArrowColor', 'powerRandomColors', 'powerColorCodedView',
            'powerCircuitColors', 'powerLabelBgColor', 'powerLabelTextColor',
            'powerLabelSize', 'powerLabelTemplate', 'showPowerCircuitInfo',
            'showPowerNferTags', 'showPowerCircuitAmps', 'showPowerCableTags',
            // Cabinet fill / borders
            'color1', 'color2', 'transparentFill',
            'gradientEnabled', 'gradientType', 'gradientScope',
            'gradientPanelAlternate', 'gradientAngle', 'gradientOpacity',
            'gradientBlend', 'gradientStops', 'gradientRadialCenterX',
            'gradientRadialCenterY', 'gradientRadialRadius',
            'panelColorMode', 'panelColors',
            'show_panel_borders', 'show_circle_with_x', 'panel_border_width',
            'border_color', 'border_color_pixel', 'border_color_cabinet',
            'border_color_data', 'border_color_power',
            // Labels and readouts
            'showLabelName', 'showLabelSizePx', 'showLabelSizeM',
            'showLabelSizeFt', 'showLabelInfo', 'showLabelWeight',
            'labelsColor', 'labelsFontSize', 'infoLabelSize',
            'useFractionalInches',
            'showOffsetTL', 'showOffsetTR', 'showOffsetBL', 'showOffsetBR',
            'showLabelSizePxShowLook', 'showOffsetTLShowLook',
            'screenNameSize', 'screenNameSizeCabinet',
            'screenNameSizeDataFlow', 'screenNameSizePower',
            'show_numbers', 'number_size',
            'cabinetIdColor', 'cabinetIdPosition', 'cabinetIdStyle',
            // The beach: a group is ONE pull-sheet position (2026-10-01:
            // "the group screens should be in the same section"), so a
            // beach picked on a member is the wall's
            'beachId',
        ];
    }

    // ── selection helpers ────────────────────────────────────────────────

    // Screen layers in the current selection. Images and text can never be
    // group members - the totals roll-up already counts them as skipped.
    getSelectedScreenLayers() {
        return (this.getSelectedLayers() || [])
            .filter(l => l && (l.type || 'screen') === 'screen');
    }

    // Group ids the current selection touches, first-seen order.
    getSelectedGroupIds() {
        const ids = [];
        this.getSelectedScreenLayers().forEach(layer => {
            if (!layer.group_id || ids.includes(layer.group_id)) return;
            if (this.resolveGroup(layer.group_id)) ids.push(layer.group_id);
        });
        return ids;
    }

    getGroupOfLayer(layer) {
        if (!layer || !layer.group_id) return null;
        return this.resolveGroup(layer.group_id);
    }

    // The members of a layer's group as layer objects, the layer itself
    // included; [] for an ungrouped layer.
    groupMembersOf(layer) {
        const group = this.getGroupOfLayer(layer);
        if (!group) return [];
        const ids = new Set(group.layer_ids || []);
        return (this.project.layers || []).filter(l => ids.has(l.id) && (l.type || 'screen') === 'screen');
    }

    // ONE SCREEN OF A GROUP, PICKED IN THE SCREENS LIST (the owner's ruling,
    // 2026-11-11, #125: "these offsets should be allowed if they manually
    // select the screen via the side tab specifically"). Expanding a group
    // in the Screens list and clicking one member's row is the way to
    // move that member on its own: its Offset X / Y (Pixel Map) and Show
    // Offset X / Y (Show Look) then show and edit that screen alone, and
    // on the 3D tab (the owner, 2026-11-24) its X / Y / Z, its turn, a drag
    // and the arrow keys carry it alone too (app-stage3d.js _s3dMovesAlone;
    // a screen of a group that curves as one wall is refused there). Every
    // other way of getting there still moves the whole group as one, as
    // ruled 2026-09-22: the group's own row, a click on the canvas (which
    // selects the whole group, canvas.js _selectLayerFromCanvas) and a
    // canvas drag (_addGroupPeersToDrag). The 3D tab has a switch for the
    // same pick, Group | This screen (the owner, 2026-12-11; app-stage3d.js
    // _s3dSetScope); while it is on This screen a click on a grouped screen
    // in the 3D view picks that one alone too.
    //
    // The row click marks the screen (app-layers-panel.js); every other way
    // of selecting clears the mark (selectLayer for another screen, the
    // canvas, Ctrl/Shift in the list, setSelectedLayersByIds for anything
    // but this one screen). The mark counts only while that screen is still
    // the one and only selection, so a selection that has grown since, by
    // any route, is the whole group again.
    //
    // "Cabinet click is whole group" (the owner, 2026-11-12): after a list
    // pick, a press on a cabinet of that group on any tab's canvas ends the
    // pick and selects the group (canvas.js _endListPickOnCabinet; the IDM
    // Locator press ends it the same way).
    _listPickedMember() {
        const id = this._listPickedLayerId;
        if (id == null) return null;
        const layer = this.currentLayer;
        const sel = this.selectedLayerIds;
        if (!layer || layer.id !== id) return null;
        if (!sel || sel.size !== 1 || !sel.has(id)) return null;
        if ((layer.type || 'screen') !== 'screen') return null;
        if (this.groupMembersOf(layer).length < 2) return null;
        return layer;
    }

    // The words under the offset fields, so it is plain what a typed value
    // moves: "Moves only <name> in its group" for a screen picked in the
    // list, "Moves the whole group" for a group (or a member picked any
    // other way), nothing for loose screens.
    _refreshGroupMoveNote(layers) {
        const notes = document.querySelectorAll('[data-group-move-note]');
        if (!notes.length) return;
        const picked = this._listPickedMember();
        const grouped = !picked && (layers || []).some(l => l && (l.type || 'screen') === 'screen'
            && this.groupMembersOf(l).length > 1);
        const text = picked ? this._groupMoveOneWords(picked)
            : (grouped ? 'Moves the whole group' : '');
        notes.forEach(el => {
            el.textContent = text;
            el.hidden = !text;
            el.dataset.groupMove = picked ? 'one' : (grouped ? 'group' : '');
        });
        // The 3D panel says the same under its figures (app-stage3d.js
        // _s3dRefreshPanel); a list click that changes no selection (so
        // draws nothing) still has to reach it.
        if (typeof this._s3dSchedule === 'function') this._s3dSchedule();
    }

    // The words for a screen picked alone in the Screens list, the same on
    // Pixel Map, Show Look and 3D.
    _groupMoveOneWords(layer) {
        return `Moves only ${(layer && layer.name) || 'this screen'} in its group`;
    }

    // Where a grouped screen's group STANDS: the top-left of its members'
    // footprints on the Pixel Map (x, y) and in Show Look (showX, showY),
    // rounded like the Screen Info fields. Null for an ungrouped screen. The
    // Screen Info X / Y show this for every member (loadLayerToInputs) and a
    // typed value moves the whole group to it (_groupOffsetMoves); a member
    // picked in the Screens list shows and moves its own (_listPickedMember).
    _groupOrigin(layer) {
        const members = this.groupMembersOf(layer);
        if (!members.length) return null;
        const r = window.canvasRenderer;
        let x = Infinity, y = Infinity, showX = Infinity, showY = Infinity;
        members.forEach(m => {
            const fp = r && r.getLayerFootprintOffset ? r.getLayerFootprintOffset(m) : { dx: 0, dy: 0 };
            // Show Look: the footprint its Show Look rotation draws
            const sfp = r && r.getLayerFootprintOffset ? r.getLayerFootprintOffset(m, 'show') : { dx: 0, dy: 0 };
            x = Math.min(x, (Number(m.offset_x) || 0) + fp.dx);
            y = Math.min(y, (Number(m.offset_y) || 0) + fp.dy);
            showX = Math.min(showX, (Number(m.showOffsetX ?? m.offset_x) || 0) + sfp.dx);
            showY = Math.min(showY, (Number(m.showOffsetY ?? m.offset_y) || 0) + sfp.dy);
        });
        return { x: Math.round(x), y: Math.round(y), showX: Math.round(showX), showY: Math.round(showY), members };
    }

    // The group moves a Screen Info edit asks for: one entry per group any
    // of `layers` belongs to, with the distance every member travels so the
    // group's top-left lands on the typed value (null = that field was not
    // edited). Ungrouped layers are the caller's as before.
    _groupOffsetMoves(layers, typed) {
        const moves = [];
        const seen = new Set();
        const picked = this._listPickedMember();
        layers.forEach(layer => {
            if (!layer.group_id || seen.has(layer.group_id)) return;
            if (layer === picked) return;   // moves on its own, as a loose screen does
            const o = this._groupOrigin(layer);
            if (!o) return;
            seen.add(layer.group_id);
            moves.push({
                groupId: layer.group_id, members: o.members,
                dx: typed.offsetX == null ? 0 : typed.offsetX - o.x,
                dy: typed.offsetY == null ? 0 : typed.offsetY - o.y,
                sdx: typed.showOffsetX == null ? 0 : typed.showOffsetX - o.showX,
                sdy: typed.showOffsetY == null ? 0 : typed.showOffsetY - o.showY,
            });
        });
        return moves;
    }

    // Is a whole-layer action aimed at A WHOLE WALL, or at one member picked
    // out of it? Returns the group when `layer` is a screen in a resolvable
    // group and EVERY member of that group is currently selected - which is
    // exactly what clicking the group's row in the Screens list does
    // (_wireScreenGroupEl: "select the whole wall, which is what every
    // downstream edit then acts on"). Expanding the group and clicking one
    // member row selects that member alone, and gets the per-screen
    // behavior.
    //
    // This is the difference Duplicate was missing. The reported bug
    // (2026-09-09, v0.11.2): "when he duplicated grouped screens they only
    // copy 1 screen" - Cmd/Ctrl+J and the context menu both call
    // duplicateLayer(currentLayer), which knew nothing about groups, so a
    // three-screen wall came back as one loose screen with its cross-member
    // wiring pruned. Duplicating ONE member deliberately still does that
    // (test_cross_layer_paths_lifecycle.py::
    // test_duplicating_one_member_drops_its_cross_member_entries); what was
    // missing is that a selected WALL is one screen and copies as one.
    selectedWholeGroupFor(layer) {
        if (!layer || (layer.type || 'screen') !== 'screen') return null;
        const group = this.getGroupOfLayer(layer);
        if (!group) return null;
        const members = this.getGroupMembers(group);
        if (members.length < 2) return null;  // a group of one is not a group
        const selected = this.selectedLayerIds;
        if (!selected || !members.every(m => selected.has(m.id))) return null;
        return group;
    }

    // Grouping needs 2+ screens (a group of one is not a group - the same
    // rule _enforce_group_integrity applies server-side), and there is
    // nothing to make when the selection is already exactly one whole group.
    canGroupSelection() {
        const screens = this.getSelectedScreenLayers();
        if (screens.length < 2) return false;
        const groupIds = this.getSelectedGroupIds();
        if (groupIds.length === 1 && screens.every(l => l.group_id === groupIds[0])) {
            const group = this.resolveGroup(groupIds[0]);
            if (group && (group.layer_ids || []).length === screens.length) return false;
        }
        return true;
    }

    // ── shared-settings propagation ──────────────────────────────────────
    //
    // A group is one screen, so a Screen Info edit to any member is an edit to
    // the wall. Rather than teach ~70 individual control handlers about
    // groups, both edit funnels (applyToSelectedLayers and
    // updateLayerFromInputs) snapshot the shared fields, run their existing
    // work, and then copy across only the fields that ACTUALLY CHANGED.
    //
    // Diffing rather than blanket-copying matters: nudging one member's offset
    // must not silently repaint its peers just because the two happened to
    // disagree on a color before they were ever grouped.

    _snapshotSharedFields(layers) {
        const snapshot = new Map();
        (layers || []).forEach(layer => {
            if (!layer || !layer.group_id || !this.resolveGroup(layer.group_id)) return;
            const values = {};
            this.GROUP_SHARED_LAYER_FIELDS.forEach(field => {
                values[field] = JSON.stringify(
                    layer[field] === undefined ? null : layer[field]);
            });
            snapshot.set(layer.id, values);
        });
        return snapshot;
    }

    _cloneFieldValue(value) {
        if (value === null || value === undefined || typeof value !== 'object') return value;
        return JSON.parse(JSON.stringify(value));
    }

    // Returns the peer layers that were written to, and remembers them so the
    // next updateLayers() carries them to the server in the SAME request and
    // the SAME undo step.
    //
    // A LOCKED PEER stays unchanged (the owner's ruling, 2026-10-16): it is
    // skipped and pushed onto `opts.lockedOut` for the caller's one error;
    // without that list the error is said here.
    _propagateChangedSharedFields(layers, snapshot, opts = {}) {
        if (!snapshot || snapshot.size === 0) return [];
        const lockedPeers = new Map();
        const edited = new Set((layers || []).map(l => l && l.id));
        const touched = new Map();
        (layers || []).forEach(layer => {
            const previous = snapshot.get(layer && layer.id);
            if (!previous) return;
            const group = this.getGroupOfLayer(layer);
            if (!group) return;
            const changed = this.GROUP_SHARED_LAYER_FIELDS.filter(field => (
                JSON.stringify(layer[field] === undefined ? null : layer[field])
                !== previous[field]
            ));
            if (changed.length === 0) return;
            this.getGroupMembers(group).forEach(peer => {
                if (!peer || peer.id === layer.id || edited.has(peer.id)) return;
                if (this._layerLocked(peer)) {
                    const differs = changed.some(field => JSON.stringify(
                        peer[field] === undefined ? null : peer[field])
                        !== JSON.stringify(layer[field] === undefined ? null : layer[field]));
                    if (differs) lockedPeers.set(peer.id, peer);
                    return;
                }
                changed.forEach(field => {
                    // A peer handed a voltage takes it through
                    // setScreenVoltage, exactly as the edited screen did:
                    // powerVoltageCustom follows a custom figure, and the
                    // peer carries a breakout that voltage allows. The
                    // breakout itself is NOT a shared field - the user
                    // chooses it per screen - so an eligible choice on
                    // the peer stands and only an ineligible one is
                    // rewritten. The peer is in `touched`, so the rewrite
                    // rides the same PUT.
                    if (field === 'powerVoltage') {
                        this.setScreenVoltage(peer, this._cloneFieldValue(layer[field]));
                        return;
                    }
                    peer[field] = this._cloneFieldValue(layer[field]);
                });
                touched.set(peer.id, peer);
            });
        });
        if (lockedPeers.size) {
            if (Array.isArray(opts.lockedOut)) {
                lockedPeers.forEach(p => { if (!opts.lockedOut.includes(p)) opts.lockedOut.push(p); });
            } else if (typeof this._reportLockedEdit === 'function') {
                this._reportLockedEdit([...lockedPeers.values()]);
            }
        }
        if (touched.size === 0) return [];
        if (!this._pendingGroupPeerIds) this._pendingGroupPeerIds = new Set();
        touched.forEach((peer, id) => this._pendingGroupPeerIds.add(id));
        sendClientLog('screen_group_shared_edit', { peers: [...touched.keys()] });
        return [...touched.values()];
    }

    // Called by updateLayers() so peers just written by the propagation ride
    // along on the same PUT. Clears the pending set: one edit, one carry.
    _withPendingGroupPeers(layers) {
        const pending = this._pendingGroupPeerIds;
        if (!pending || pending.size === 0) return layers;
        const out = [...(layers || [])];
        const have = new Set(out.map(l => l && l.id));
        pending.forEach(id => {
            if (have.has(id)) return;
            const layer = ((this.project && this.project.layers) || [])
                .find(l => l.id === id);
            if (layer) out.push(layer);
        });
        pending.clear();
        return out;
    }

    // ── model helpers ────────────────────────────────────────────────────

    // Mirrors app._next_group_id: the counter lives ON THE PROJECT, never
    // scans for the highest existing id, so deleting a group can never hand
    // its id back out to a different group. Writing next_group_seq here keeps
    // the server's sync_next_group_seq (which only ever raises it) in step.
    _nextGroupId() {
        if (!this.project) return 'g1';
        let highest = 0;
        ((this.project.groups) || []).forEach(g => {
            const m = /^g(\d+)$/.exec((g && g.id) || '');
            if (m) highest = Math.max(highest, parseInt(m[1], 10));
        });
        const stored = parseInt(this.project.next_group_seq, 10);
        const seq = Math.max(Number.isFinite(stored) ? stored : 0, highest + 1);
        this.project.next_group_seq = seq + 1;
        return `g${seq}`;
    }

    // "Group N" above the highest N already used, so a rename-then-add never
    // produces two groups with the same default name (same shape as the
    // canvas namer in app.py).
    _nextGroupName() {
        let maxN = 0;
        (((this.project) || {}).groups || []).forEach(g => {
            const m = /^Group\s+(\d+)$/.exec(((g && g.name) || '').trim());
            if (m) maxN = Math.max(maxN, parseInt(m[1], 10));
        });
        return `Group ${maxN + 1}`;
    }

    // The smart increment Duplicate and Paste use, so a duplicated group reads
    // like a duplicated screen ("Main Wall" -> "Main Wall 1", "Wall2" -> "Wall3").
    // The name is never one already in use: `taken` is the names to step past
    // (the project's screen names when left out), compared case-blind, and
    // the number keeps climbing until it is free - Screen1 duplicated beside
    // a Screen2 is Screen3, not a second Screen2.
    _nextDuplicateName(baseName, taken) {
        const used = new Set();
        const names = taken || (((this.project || {}).layers) || []).map(l => l && l.name);
        for (const n of names) if (n != null) used.add(String(n).trim().toLowerCase());
        const step = (name) => {
            const match = String(name || '').match(/^(.*?)(\d+)$/);
            if (match) return `${match[1]}${parseInt(match[2], 10) + 1}`;
            return `${name || 'Copy'} 1`;
        };
        let next = step(baseName);
        while (used.has(next.trim().toLowerCase())) next = step(next);
        return next;
    }

    // Take a layer out of whatever group holds it, writing both sides.
    //
    // `onlyGroupId` scopes the detach to ONE group: the layer is removed from
    // that group's layer_ids and loses its group_id only if that is the group
    // it claimed. Every action driven from a specific group's menu passes it,
    // so an action aimed at one wall can never quietly rearrange another.
    _detachLayerFromGroups(layer, onlyGroupId = null) {
        if (!layer) return;
        (((this.project) || {}).groups || []).forEach(group => {
            if (!group || !Array.isArray(group.layer_ids)) return;
            if (onlyGroupId && group.id !== onlyGroupId) return;
            group.layer_ids = group.layer_ids.filter(id => id !== layer.id);
        });
        if (onlyGroupId && layer.group_id !== onlyGroupId) return;
        layer.group_id = null;
    }

    // Take the repaired project the PUT handed back as the new truth.
    //
    // The response is what the SERVER holds after _enforce_group_integrity and
    // _rebuild_layer_geometry_from_panel_states - and every field in it came
    // from the body this client just sent, so nothing client-only is lost by
    // adopting it whole. Adopting only PART of it is what made three separate
    // things wrong at once:
    //   * ungroup kept a cross-member path step the server had already pruned,
    //     and the snapshot taken right after held the client's version;
    //   * so ungroup -> regroup KEPT the wiring with no reload and LOST it
    //     with one - same actions, two outcomes;
    //   * duplicateGroup nudged offset_x/offset_y but deep-copied `panels`
    //     verbatim, and panel x/y are ABSOLUTE. The server re-anchors them;
    //     the client never adopted that, so Duplicate Group drew the copy
    //     exactly on top of the original and looked like it had done nothing.
    //
    // Selection and the current layer are ids, not object identity, so they
    // are re-pointed here rather than left aimed at the discarded copy.
    _adoptRepairedProject(repaired) {
        if (!repaired || !Array.isArray(repaired.layers) || !Array.isArray(repaired.groups)) {
            return false;
        }
        delete repaired._migration_notice;   // transient, response-only
        delete repaired._fiber_plan_notice;  // the same
        const currentId = this.currentLayer ? this.currentLayer.id : null;
        this.project = repaired;
        if (typeof this.dedupeProjectLayers === 'function') {
            this.dedupeProjectLayers('screen_group_commit');
        }
        const layers = this.project.layers || [];
        const byId = new Map(layers.map(l => [l.id, l]));
        this.currentLayer = (currentId !== null && byId.has(currentId))
            ? byId.get(currentId)
            : (layers[layers.length - 1] || null);
        if (this.selectedLayerIds) {
            const kept = [...this.selectedLayerIds].filter(id => byId.has(id));
            this.selectedLayerIds = new Set(
                kept.length ? kept : (this.currentLayer ? [this.currentLayer.id] : []));
        }
        if (this.lastSelectedLayerId != null && !byId.has(this.lastSelectedLayerId)) {
            this.lastSelectedLayerId = this.currentLayer ? this.currentLayer.id : null;
        }
        if (this.selectionAnchorLayerId != null && !byId.has(this.selectionAnchorLayerId)) {
            this.selectionAnchorLayerId = this.lastSelectedLayerId;
        }
        return true;
    }

    // Persist the group model and record ONE undo step for the whole action.
    //
    // The PUT goes through /api/project (restore_project), the one funnel
    // that runs _enforce_group_integrity - so the server, not this file,
    // decides what a membership that disagrees with itself repairs to. The
    // whole repaired project is adopted back (see _adoptRepairedProject), and
    // the snapshot is taken AFTER that, so the single history entry holds the
    // repaired state and an undo restores it whole.
    //
    // Two things make that adoption DETERMINISTIC rather than a race:
    //   1. commits are serialized on one promise chain, so a second group
    //      action never has its PUT in flight alongside the first. Without it,
    //      two overlapping commits both send `this.project` and the later
    //      response could be the one built from the STALER body.
    //   2. each issued commit takes a token; a response whose token is no
    //      longer the newest is logged and dropped instead of overwriting a
    //      project a newer commit already adopted.
    // `_groupCommitDepth` is the flag the path sanitizer reads so it cannot
    // prune wiring out of a project that is mid-commit.
    // `releaseScreensPorts` (Delete Group): the screens this commit takes out
    // forget the port cables on the sockets they held, as a released port
    // does (owner, 2026-10-17). A request marker the server pops - the
    // restore funnel prunes the gone screens' pins and forgets on it alone,
    // so undo and a file load, which never send it, change nothing.
    // `pullBefore` (Delete Group): the pull sheet's rows as they printed
    // before the change (_pullLiveRowKeys); an edit on a row that went is
    // dropped once the repaired project is in, before the snapshot.
    //
    // AN EDIT MADE WHILE THE CHANGE IS ON ITS WAY IS KEPT (2026-12-21). The
    // answer holds the show as it was sent, so taking it in over a newer
    // edit threw the edit away: the guide's "Name each group", clicked while
    // the group was still saving on a busy PC, read Screens and went back.
    //   * On the server: a write made meanwhile goes after this one
    //     (app-core LIVE_WRITES.gate).
    //   * On the page: the edits made since are put back on top of the
    //     answer (_takeGroupAnswer), and the show is sent again as it then
    //     stands, up to GROUP_SENDS times.
    //   * In the history: a step asked for meanwhile waits
    //     (_groupHoldsStep) and is taken after this one's, each from the
    //     show as it was made, on top of the answer.
    // An Undo or Redo pressed meanwhile waits for all of them, as for any
    // edit the server has not answered (_holdHistoryKey). A show opened,
    // made new or put back takes this one's place: the change is let go
    // (_letGroupChangesGo).
    _commitGroupChange(actionLabel, { releaseScreensPorts = false, pullBefore = null } = {}) {
        const change = {
            action: actionLabel,
            json: JSON.stringify(this.project, this._snapshotReplacer),
            release: releaseScreensPorts,
            pullBefore,
            // the steps asked for since: {action, json}
            edits: [],
            // a step of an earlier edit still waiting for its own timer
            // was, and is, one step with this one
            earlierEdit: !!this._saveStateTimer,
            taken: false,
            gone: false,
        };
        if (!this._groupChanges) this._groupChanges = [];
        this._groupChanges.push(change);
        this._historyWriteOut();
        const run = async () => {
            try {
                await this._sendGroupChange(change);
            } finally {
                this._groupChanges = this._groupChanges.filter(c => c !== change);
                this._historyWriteLanded();
            }
        };
        const chain = Promise.resolve(this._groupCommitChain || null)
            .catch(() => {})
            .then(run);
        // The stored chain swallows failures so one broken commit cannot wedge
        // every later one; the returned promise still rejects for the caller.
        this._groupCommitChain = chain.catch(() => {});
        return chain;
    }

    async _sendGroupChange(change) {
        if (change.gone) return;
        const actionLabel = change.action;
        const token = (this._groupCommitSeq = (this._groupCommitSeq || 0) + 1);
        const superseded = () => change.gone || token !== this._groupCommitSeq;
        const asItStands = () => JSON.stringify(this.project, this._snapshotReplacer);
        // An edit since the change whose step still waits for its timer.
        const flush = () => { if (change.taken || !change.earlierEdit) this._flushPendingSaveState(); };
        this._groupCommitDepth = (this._groupCommitDepth || 0) + 1;
        try {
            for (let sends = 1; ; sends += 1) {
                // A screen's save still on its way lands first: landing
                // after this PUT, it put the screen back as it was before
                // the change, out of the group (2026-11-16).
                await this._screenSavesSettled();
                if (superseded()) break;
                flush();
                // With edits made already, the show as the change left it
                // goes first, so its step holds the change alone.
                const alone = !change.taken && (change.edits.length > 0 || this._groupChanges.length > 1);
                const sent = alone ? change.json : asItStands();
                const show = alone ? JSON.parse(sent) : this.project;
                const req = fetch(`/api/project?${this._replaceQuery('group')}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(change.release && !change.taken
                        ? { ...show, release_screens_ports: true } : show),
                });
                const gate = LIVE_WRITES.gate = req.then(() => {}, () => {});
                let repaired = null;
                try {
                    // read here, not counted as an answer still to take in
                    repaired = JSON.parse(await (await req).text());
                } finally {
                    if (LIVE_WRITES.gate === gate) LIVE_WRITES.gate = null;
                }
                if (superseded() || !repaired || !Array.isArray(repaired.layers)
                    || !Array.isArray(repaired.groups)) break;
                await this._editsLanded(superseded);
                if (superseded()) break;
                flush();
                const edited = change.edits.length > 0 || !this._showStillAs(sent);
                this._takeGroupAnswer(change, repaired, sent, asItStands());
                // Another group change waits: it sends the whole show.
                if (!edited || this._groupChanges.length > 1) break;
                sendClientLog('screen_group_commit_edited_meanwhile', { action: actionLabel, sends });
                if (sends >= GROUP_SENDS) break;
                this._showGroupChange();
            }
        } catch (err) {
            sendClientLog('screen_group_commit_failed', {
                action: actionLabel, error: String(err),
            });
        } finally {
            this._groupCommitDepth -= 1;
        }
        if (change.gone) {
            sendClientLog('screen_group_commit_show_replaced', { action: actionLabel });
            return;
        }
        if (token !== this._groupCommitSeq) {
            sendClientLog('screen_group_commit_superseded', {
                action: actionLabel, token, current: this._groupCommitSeq,
            });
        }
        if (!change.taken) {
            // No answer to take in: the show stays as the page has it.
            if (change.pullBefore && !superseded()) this._dropPullEditsGoneWith(change.pullBefore);
            if (change.edits.length || this._groupChanges.length > 1) this._takeGroupStepsDue(change);
            else this._groupStep(change);
        }
        sendClientLog('screen_group_change', {
            action: actionLabel,
            groups: (this.project.groups || []).map(g => ({
                id: g.id, name: g.name, members: (g.layer_ids || []).length,
            })),
        });
        this._showGroupChange();
    }

    // The change's own step, from the show as it stands.
    _groupStep(change) {
        change.taken = true;
        // Every group verb rewrites the screen selection (hide, delete,
        // duplicate, the cross-canvas regroup, the adopt): the Pixel Map
        // cabinet selection is pruned to match, so keys on a screen that
        // left it cannot come back with it later.
        if (typeof this._screenSelectionChanged === 'function') this._screenSelectionChanged();
        this._saveStepNow(change.action);
    }

    _saveStepNow(action, { fold = false } = {}) {
        const was = this._groupReplaying;
        this._groupReplaying = true;
        this._foldIntoLastStep = fold;
        try {
            this.saveState(action);
        } finally {
            this._groupReplaying = was;
            this._foldIntoLastStep = false;
        }
    }

    // The server's answer to `change`, taken in: `repaired` is the show it
    // was sent (`sent`) as the server repaired it, `now` the show on the
    // page. Its step is taken from the answer as it came. Then every edit
    // made since goes on top, in the order they were made (each the
    // difference between the show before it and after it, _mergeEdits),
    // with its own step; the changes waiting behind this one are moved onto
    // the answer too, their steps still theirs to take.
    _takeGroupAnswer(change, repaired, sent, now) {
        let was = sent;
        const onTop = (json) => {
            if (json !== was) this._adoptRepairedProject(this._mergeEdits(was, json, this.project));
            was = json;
        };
        const held = () => JSON.stringify(this.project, this._snapshotReplacer);
        this._adoptRepairedProject(repaired);
        // every write made so far has landed: its echo is older than this
        // (app-core _noteShowReplaced)
        this._noteShowReplaced(null, { follow: true });
        const waiting = this._groupChanges.filter(c => c !== change);
        const again = change.taken;
        if (!again) {
            if (change.pullBefore) this._dropPullEditsGoneWith(change.pullBefore);
            this._groupStep(change);
            change.edits.forEach(edit => {
                onTop(edit.json);
                this._saveStepNow(edit.action);
            });
            change.edits = [];
        }
        waiting.forEach(c => [c, ...c.edits].forEach(step => {
            onTop(step.json);
            step.json = held();
        }));
        onTop(now);
        // Sent again, its step taken before: what the server repaired this
        // time joins the newest step.
        if (again && !waiting.length) this._saveStepNow(change.action, { fold: true });
    }

    // The list, the fields and the drawing after a group change.
    _showGroupChange() {
        this.renderLayers();
        if (typeof this.loadLayerToInputs === 'function') {
            // a field being typed in keeps its typing
            const typing = this._typingInScreenInfo();
            try { this.loadLayerToInputs(); } catch (_) { /* inputs are optional here */ }
            if (typing && document.activeElement === typing.el) typing.el.value = typing.value;
        }
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    // True while a group change is on its way.
    _groupChangeOut() {
        return !!(this._groupChanges && this._groupChanges.length);
    }

    // saveState asks: does this step wait for a group change made before
    // it? Then it is kept, with the show as it is now, and taken after the
    // change's own (_takeGroupAnswer).
    _groupHoldsStep(action) {
        if (this._groupReplaying || !this._groupChangeOut()) return false;
        const last = this._groupChanges[this._groupChanges.length - 1];
        if (last.taken) return false;
        last.edits.push({ action, json: JSON.stringify(this.project, this._snapshotReplacer) });
        return true;
    }

    // The steps still waiting for an answer, taken now from the show as
    // each edit left it: no answer came, or another page's change is about
    // to take a step. All of them, or those up to `last` and its edits.
    _takeGroupStepsDue(last = null) {
        for (const change of this._groupChanges || []) {
            if (!change.taken) {
                change.taken = true;
                [change, ...change.edits].forEach(step => this._takeStep(step.action, step.json));
                change.edits = [];
            }
            if (change === last) break;
        }
    }

    // Another show takes this one's place: the group changes on their way
    // take no step in it, and their answers are let go.
    _letGroupChangesGo() {
        (this._groupChanges || []).forEach(change => {
            change.gone = change.taken = true;
            change.edits = [];
        });
    }

    // Is the show on the page the one `json` holds (runtime caches aside)?
    _showStillAs(json) {
        const now = JSON.stringify(this.project, this._snapshotReplacer);
        return now === json
            || this._canonicalJson(JSON.parse(now)) === this._canonicalJson(JSON.parse(json));
    }

    // Resolves once every edit made meanwhile is on the page: its write
    // answered, a delete's or a processor's step taken (waited for a few
    // seconds at most), no hand on a gesture, which keeps the screen under
    // it (app-core _holdForGesture), and no name open for typing in the
    // Screens list, which is rebuilt once the answer is in. Over at once
    // when another show has taken this one's place (`superseded`).
    async _editsLanded(superseded) {
        const pause = () => new Promise(resolve => setTimeout(resolve, 20));
        const naming = () => {
            const el = document.activeElement;
            return !!(el && el.matches && !el.readOnly && el.matches(
                '.layer-name-input, .canvas-name-input, .screen-group-name-input, .beach-name-input'));
        };
        for (let waits = 0; ;) {
            await liveWritesLanded();
            if (superseded()) return;
            const landing = this.deletionInProgress
                || (this._historyWritesOut || 0) > this._groupChanges.length;
            if (this._gestureHeld()) {
                await new Promise(resolve => this._holdForGesture('group_commit', resolve));
            } else if (naming()) {
                await pause();
            } else if (landing && waits < 250) {
                waits += 1;
                await pause();
            } else if (!liveWritesOut()) {
                return;
            }
        }
    }

    // ── membership actions ───────────────────────────────────────────────

    async groupSelectedLayers() {
        const screens = this.getSelectedScreenLayers();
        if (screens.length < 2) return null;
        // A group is locked or unlocked as one: locked and unlocked screens
        // together ask which way first (_settleGroupLock); screens that are
        // all locked stay as they are and are named.
        const lock = await this._settleGroupLock(screens);
        if (!lock.ok) return null;
        // Locked screens keep every setting (_lockedGroupSettings).
        const keep = lock.locked === true ? screens.filter(l => l.locked) : [];
        const chosen = keep.length ? this._lockedGroupSettings(screens, keep)
            : await this._resolveGroupSettings(screens, 'create');
        if (!chosen) return null;  // Cancel groups nothing and changes nothing
        // A grouping that would REPACK a locked screen is refused whole
        // (_groupRepacksLocked).
        if (this._groupRepacksLocked(screens, keep, chosen, null, screens)) return null;
        if (lock.locked !== null) screens.forEach(l => { l.locked = lock.locked; });
        this._applyGroupSettings(screens.filter(l => !keep.includes(l)), chosen);
        screens.forEach(layer => this._detachLayerFromGroups(layer));
        const group = {
            id: this._nextGroupId(),
            name: this._nextGroupName(),
            layer_ids: screens.map(l => l.id),
            // A group made now walks its circuits as one wall, across
            // processor canvases too (decidePowerPerMemberOnOpen).
            powerPerMember: false,
        };
        if (!Array.isArray(this.project.groups)) this.project.groups = [];
        this.project.groups.push(group);
        screens.forEach(layer => { layer.group_id = group.id; });
        // One "Share circuits via splitters" for the wall, stored on every
        // member (_shareGroupSplitters).
        this._shareGroupSplitters(group, keep);
        // A group is ONE row in the list, so its members have to be one block
        // in the layer order before that row can be drawn.
        this._reflowGroupBlocks();
        await this._commitGroupChange('Group Screens');
        return group.id;
    }

    async addSelectedToGroup(groupId) {
        const group = this.resolveGroup(groupId);
        if (!group) return false;
        const incoming = this.getSelectedScreenLayers()
            .filter(layer => layer.group_id !== group.id);
        if (incoming.length === 0) return false;
        // The same check runs here as on create: a screen joining a group
        // still has to agree with the screens already in it.
        const all = this.getGroupMembers(group).concat(incoming);
        // The joined group is locked or unlocked as one (_settleGroupLock).
        const lock = await this._settleGroupLock(all);
        if (!lock.ok) return false;
        const keep = lock.locked === true ? all.filter(l => l.locked) : [];
        const chosen = keep.length ? this._lockedGroupSettings(all, keep)
            : await this._resolveGroupSettings(all, 'add');
        if (!chosen) return false;
        if (this._groupRepacksLocked(all, keep, chosen, group, incoming)) return false;
        if (lock.locked !== null) all.forEach(l => { l.locked = lock.locked; });
        this._applyGroupSettings(all.filter(l => !keep.includes(l)), chosen);
        if (!Array.isArray(group.layer_ids)) group.layer_ids = [];
        incoming.forEach(layer => {
            this._detachLayerFromGroups(layer);
            group.layer_ids.push(layer.id);
            layer.group_id = group.id;
        });
        this._shareGroupSplitters(group, keep);
        this._reflowGroupBlocks();
        await this._commitGroupChange('Add to Group');
        return true;
    }

    // A LOCKED SCREEN IS NEVER REPACKED BY GROUPING (the owner's ruling,
    // 2026-10-23): a wall packs as one (_circuitPackRule) and, of matching
    // cabinets, walks its circuits as one (getAutoRoutePlan), so grouping
    // a locked screen under "Lock the whole group" can move its packing %
    // or re-walk its circuits into the wall. The grouping is tried first
    // on the live records - the settings the unlocked screens take, the
    // membership, the shared splitter knobs - and put back; when any
    // locked screen of `keep` would pack at another % or read other
    // circuits, it is refused whole and named, and nothing changes: no
    // write, no history entry. `group` is the group joined (Add to group)
    // or null for a new one; `incoming` the screens joining it.
    _groupRepacksLocked(all, keep, chosen, group, incoming) {
        if (!keep || !keep.length || typeof this.circuitCapacity !== 'function') return false;
        const project = this.project || {};
        const sig = (l) => {
            const pct = this.circuitCapacity(l).pct;
            const circuits = (typeof this.screenCircuits === 'function' ? this.screenCircuits(l) : [])
                .map(c => [c.num, (c.panels || []).map((p, i) => {
                    const on = c.layers && c.layers[i] ? c.layers[i].id : l.id;
                    return `${on}:${p.row}:${p.col}`;
                })]);
            return JSON.stringify([pct, circuits]);
        };
        this._circuitTailCache = null;
        const before = new Map(keep.map(l => [l, sig(l)]));
        // everything the trial writes: the screens' fields, and the group
        // list with each group's members
        const reach = new Set(all);
        (project.groups || []).forEach(g => (g && Array.isArray(g.layer_ids) ? g.layer_ids : [])
            .forEach(id => {
                if (!all.some(l => l.id === id)) return;
                (this.getGroupMembers(g) || []).forEach(m => reach.add(m));
            }));
        const releaseFields = this._holdLayerFields([...reach]);
        const hadGroups = Object.prototype.hasOwnProperty.call(project, 'groups');
        const groupsRef = project.groups;
        const groupsList = Array.isArray(groupsRef) ? groupsRef.slice() : null;
        const memberIds = groupsList ? groupsList.map(g => (g && Array.isArray(g.layer_ids)
            ? g.layer_ids.slice() : (g ? g.layer_ids : undefined))) : null;
        let after;
        try {
            this._writeGroupSettings(all.filter(l => !keep.includes(l)), chosen);
            let target = group;
            if (target) {
                if (!Array.isArray(target.layer_ids)) target.layer_ids = [];
                (incoming || []).forEach(layer => {
                    this._detachLayerFromGroups(layer);
                    target.layer_ids.push(layer.id);
                    layer.group_id = target.id;
                });
            } else {
                all.forEach(layer => this._detachLayerFromGroups(layer));
                target = { id: '__group_repack_trial__', name: '', layer_ids: all.map(l => l.id) };
                if (!Array.isArray(project.groups)) project.groups = [];
                project.groups.push(target);
                all.forEach(layer => { layer.group_id = target.id; });
            }
            this._shareGroupSplitters(target, keep);
            this._circuitTailCache = null;
            after = new Map(keep.map(l => [l, sig(l)]));
        } finally {
            releaseFields();
            if (!hadGroups) delete project.groups;
            else project.groups = groupsRef;
            if (groupsList) {
                groupsRef.length = 0;
                groupsList.forEach(g => groupsRef.push(g));
                groupsList.forEach((g, i) => { if (g) g.layer_ids = memberIds[i]; });
            }
            this._circuitTailCache = null;
        }
        const repacked = keep.filter(l => before.get(l) !== after.get(l));
        if (!repacked.length) return false;
        this._showLockedError(repacked, 'repack');
        return true;
    }

    async ungroupSelectedLayers(groupId = null) {
        const ids = groupId ? [groupId] : this.getSelectedGroupIds();
        if (ids.length === 0) return false;
        // A locked member keeps its wall: nothing is ungrouped, and the
        // error names it.
        if (this._lockedRefused((this.project.layers || [])
            .filter(l => l && ids.includes(l.group_id)))) return false;
        (this.project.layers || []).forEach(layer => {
            if (layer && ids.includes(layer.group_id)) layer.group_id = null;
        });
        this.project.groups = ((this.project.groups) || [])
            .filter(group => !(group && ids.includes(group.id)));
        await this._commitGroupChange('Ungroup Screens');
        return true;
    }

    // `groupId` scopes the removal to ONE group - the group whose ⋮ menu the
    // user actually opened. Without it, a selection that spans two walls had
    // every one of its screens pulled out of whichever group held it, from a
    // menu that belongs to one of them and a menu item enabled by that one
    // group alone. Called with no argument (the keyboard/menu-bar path, where
    // there is no group in hand) it still means "out of whatever holds them".
    async removeSelectedFromGroup(groupId = null) {
        const group = groupId ? this.resolveGroup(groupId) : null;
        if (groupId && !group) return false;
        const layers = this.getSelectedScreenLayers().filter(
            l => l.group_id && (!group || l.group_id === group.id));
        if (layers.length === 0) return false;
        // A locked screen stays in its group; and a group this would leave
        // with one member is dissolved, which would take a locked member
        // out of it too - so either way nothing moves and the error names
        // the locked screens.
        const lockedHit = layers.filter(l => this._layerLocked(l));
        const going = new Set(layers.map(l => l.id));
        new Set(layers.map(l => l.group_id)).forEach(gid => {
            const left = (this.project.layers || []).filter(l => l && l.group_id === gid && !going.has(l.id));
            if (left.length < 2) left.filter(l => this._layerLocked(l)).forEach(l => lockedHit.push(l));
        });
        if (this._lockedRefused(lockedHit)) return false;
        layers.forEach(layer => this._detachLayerFromGroups(
            layer, group ? group.id : null));
        // A group left with a single member is dissolved - by the server, on
        // the PUT inside _commitGroupChange. That rule lives in
        // _enforce_group_integrity and is deliberately not repeated here.
        await this._commitGroupChange('Remove from Group');
        return true;
    }

    async renameGroup(groupId, name) {
        const group = this.resolveGroup(groupId);
        const newName = (name || '').trim();
        if (!group || !newName || newName === group.name) return false;
        group.name = newName;
        await this._commitGroupChange('Rename Group');
        return true;
    }

    // ── whole-group actions ──────────────────────────────────────────────

    // One eye for the wall. If any member is showing, the toggle hides them
    // all, so the group can never be left half-drawn.
    async toggleGroupVisibility(groupId) {
        const group = this.resolveGroup(groupId);
        if (!group) return false;
        const members = this.getGroupMembers(group);
        if (members.length === 0) return false;
        // Visibility is not a change: the eye works on a locked group and
        // on a half-locked one alike (the owner's ruling, round 7), unless
        // it would re-plan a locked screen outside the group
        // (_visibilityRepacksLocked, round 8).
        const anyVisible = members.some(m => m.visible !== false);
        if (typeof this._visibilityRepacksLocked === 'function'
            && this._visibilityRepacksLocked(members, !anyVisible)) return false;
        members.forEach(m => { m.visible = !anyVisible; });
        if (anyVisible) {
            // Same reasoning as toggleLayerVisibility: a hidden layer must
            // leave the selection so nothing can still edit or drag it
            // through a stale reference.
            members.forEach(m => {
                m._screenNameHitRect = null;
                if (this.selectedLayerIds) this.selectedLayerIds.delete(m.id);
            });
            if (this.currentLayer && members.some(m => m.id === this.currentLayer.id)) {
                const promoted = (this.project.layers || [])
                    .find(l => l.visible !== false) || null;
                this.currentLayer = promoted;
                this.lastSelectedLayerId = promoted ? promoted.id : null;
                if (promoted && this.selectedLayerIds && this.selectedLayerIds.size === 0) {
                    this.selectedLayerIds.add(promoted.id);
                }
            }
        }
        await this._commitGroupChange(anyVisible ? 'Hide Group' : 'Show Group');
        return true;
    }

    // "Route data as one screen" - the group's switch on the automatic data
    // crossing (_autoCrossMembers, app-screen-info.js). Off: each screen
    // cables on its own, exactly as it would ungrouped. Stored on the GROUP
    // rather than the members because it describes the wall's one combined
    // route, and absent means on, so every group made before the switch
    // existed keeps crossing. Data only - power keeps its own gate.
    async toggleGroupRouteDataAsOne(groupId) {
        const group = this.resolveGroup(groupId);
        if (!group) return false;
        // The switch re-routes every member's data, so a locked member keeps
        // the wall as it is (the owner's ruling, 2026-10-16) and is named;
        // the box goes back to what the group holds.
        if (this._lockedRefused(this.getGroupMembers(group))) {
            if (typeof this.updateGroupRouteControl === 'function') {
                try { this.updateGroupRouteControl(); } catch (_) {}
            }
            return false;
        }
        group.routeDataAsOne = group.routeDataAsOne === false;
        await this._commitGroupChange('Toggle Group Data Routing');
        return true;
    }

    // ── Power across processor canvases: one wall, or per member ────────
    //
    // A grouped wall walks its automatic circuits as one, even when its
    // members sit on different processor canvases (_autoCrossMembers). A
    // show saved before that walked such a wall per member, and the members
    // after the first may have their own circuits wired up. The owner's
    // ruling (2026-11-04, option C): such a wall walks as one, EXCEPT when a
    // member after the first carries distro feeds (multis or outputs on a
    // distro), typed circuit labels, cables or lengths, or redraws or custom
    // power paths, or when the group is locked. Those keep their per-member
    // circuits.
    //
    // The answer is STORED on the group, `powerPerMember`, decided once:
    // when a show opens (for a group that has no answer yet) or when the
    // group forms (false: a new group always walks as one). It is never
    // read live off the members, because then the wall would flip the
    // moment someone typed a label or plugged a multi, renumbering every
    // circuit under the user. For the same reason a per-member wall that
    // later loses every reason stays per-member. Ungroup and group again
    // makes a new group, which walks as one. Undo carries the field with
    // the group, like any other group field.
    //
    // true:  the processor-raster rule holds for power too (per member when
    //        the members sit on different processor canvases).
    // false: one wall. A group on one processor canvas is one wall either
    //        way; its flag changes nothing.
    decidePowerPerMemberOnOpen(project = this.project) {
        const decided = [];
        const groups = (project && Array.isArray(project.groups)) ? project.groups : [];
        groups.forEach(group => {
            if (!group || typeof group.powerPerMember === 'boolean') return;
            const why = this._powerPerMemberReasons(group);
            group.powerPerMember = why.length > 0;
            decided.push({ id: group.id, perMember: group.powerPerMember, why });
        });
        if (decided.some(d => d.perMember) && typeof sendClientLog === 'function') {
            sendClientLog('group_power_per_member', { groups: decided.filter(d => d.perMember) });
        }
        return decided;
    }

    // Why an undecided group keeps per-member circuits: [] when it walks as
    // one. Only a wall whose members sit on more than one processor canvas
    // can be per member at all.
    _powerPerMemberReasons(group) {
        const members = this.getGroupMembers(group).filter(l => l
            && (l.type || 'screen') === 'screen'
            && Array.isArray(l.panels) && l.panels.length > 0
            && l.visible !== false);
        if (members.length < 2) return [];
        const rasters = new Set(members.map(l => l.canvas_id || null));
        if (rasters.size < 2) return [];
        const why = [];
        if (members.some(l => this._layerLocked(l))) why.push('locked');
        const filled = v => {
            if (v === null || v === undefined || v === false || v === '' || v === 0) return false;
            if (Array.isArray(v)) return v.some(filled);
            if (typeof v === 'object') return Object.values(v).some(filled);
            return true;
        };
        members.slice(1).forEach(m => {
            const own = [];
            if (SCREEN_FEED_KEYS.some(k => filled(m[k]))) own.push('feeds');
            if (filled(m.powerLabelOverrides)) own.push('labels');
            if (filled(m.powerCustomOverrides)) own.push('redraws');
            // a path step is {row, col}: R1C1 is all zeros, so count steps
            const paths = m.powerCustomPaths && typeof m.powerCustomPaths === 'object'
                ? Object.values(m.powerCustomPaths) : [];
            if (m.powerCustomPath === true
                    || paths.some(p => Array.isArray(p) && p.length > 0)) own.push('paths');
            if (own.length) why.push(`${m.id}:${own.join('+')}`);
        });
        return why;
    }

    // Whether the members COULD route as one screen for data - the walk's own
    // gate with the switch held open. Read by the Data Settings switch, so it
    // grays out on a group where crossing is never on offer (mixed
    // resolution, different canvases, a hand-wired member) instead of
    // pretending there is a choice to make.
    _groupCanRouteDataAsOne(group) {
        const member = this._groupRouteGateMember(group);
        return !!(member && this._autoCrossMembers(member, 'data', true));
    }

    // The member the routing gate is asked about: the first visible screen
    // member, as _autoCrossMembers is asked from it. One helper so the
    // switch and the note under it read the same member.
    _groupRouteGateMember(group) {
        const g = this.resolveGroup(group);
        if (!g || typeof this._autoCrossMembers !== 'function') return null;
        return this.getGroupMembers(g).find(l => l
            && (l.type || 'screen') === 'screen' && l.visible !== false) || null;
    }

    // Do the group's members differ in cabinet size (pixel resolution)? Read
    // over the members the routing gate itself compares - the gate member's
    // path scope (one show canvas, getPathScopeLayers), visible screens with
    // cabinets, as _autoCrossMembers filters it - so the note says "sizes
    // differ" only when that is the reason the gate refuses. The audit found
    // this reading EVERY member, so a group split across two show canvases,
    // where the gate never compares the far member, was told its sizes
    // differ. Only mixed sizes stay apart (the owner's ruling, 2026-10-16);
    // same-size groups keep the switch.
    _groupCabinetSizesDiffer(group) {
        const member = this._groupRouteGateMember(group);
        if (!member || typeof this.getPathScopeLayers !== 'function') return false;
        const sizes = new Set(this.getPathScopeLayers(member)
            .filter(l => l && (l.type || 'screen') === 'screen'
                && l.visible !== false
                && Array.isArray(l.panels) && l.panels.length > 0)
            .map(l => `${Number(l.cabinet_width) || 0}x${Number(l.cabinet_height) || 0}`));
        return sizes.size > 1;
    }

    // The switch's face in the UI: the #route-group-as-one row in Data
    // Settings, next to Port Mapping, because a routing decision belongs with
    // the routing controls whose readout it changes. Shown only while the
    // selected screen belongs to a group, and named after the group - "Route
    // SL IMAG as one screen" - so it cannot read as a per-screen setting; an
    // ungrouped screen gets no row at all, because there is no group to
    // describe. With several screens selected the row follows currentLayer,
    // the shown screen, the same way the soca panel and every other Data
    // Settings field resolve a multi-selection. Called from
    // updatePortCapacityDisplay because that pass is the funnel every
    // selection change, group commit and undo already runs through, so the
    // row can never show a stale group.
    updateGroupRouteControl() {
        const row = document.getElementById('route-group-as-one-row');
        const box = document.getElementById('route-group-as-one');
        const label = document.getElementById('route-group-as-one-label');
        const note = document.getElementById('route-group-as-one-note');
        if (!row || !box || !label) return;
        const layer = this.currentLayer;
        const group = (layer && (layer.type || 'screen') === 'screen')
            ? this.getGroupOfLayer(layer) : null;
        if (!group) {
            row.style.display = 'none';
            if (note) note.style.display = 'none';
            return;
        }
        row.style.display = '';
        // The box reads the STORED state even on a group that cannot cross:
        // disabled says "no choice here", the mark says what is remembered,
        // and the tooltip carries the reason.
        box.checked = group.routeDataAsOne !== false;
        const canRoute = this._groupCanRouteDataAsOne(group);
        box.disabled = !canRoute;
        label.textContent = `Route ${group.name} as one screen`;
        // Mixed cabinet sizes are the one reason that is said out loud, in
        // a line under the switch and not only in the tooltip: it is
        // permanent for the group, and the way across (Custom) is not
        // obvious from a grayed box.
        const sizesDiffer = !canRoute && this._groupCabinetSizesDiffer(group);
        row.title = canRoute
            ? 'Off: each screen cables on its own'
            : (sizesDiffer ? ROUTE_SIZES_DIFFER_TEXT
                : 'These screens never route as one: the cabinets differ, or a member is hand-wired');
        if (note) {
            note.textContent = sizesDiffer ? ROUTE_SIZES_DIFFER_TEXT : '';
            note.style.display = sizesDiffer ? '' : 'none';
        }
    }

    // One lock for the wall. A group an old file left half locked asks
    // which way (askGroupLock); otherwise the toggle flips the wall.
    async toggleGroupLock(groupId) {
        const group = this.resolveGroup(groupId);
        if (!group) return false;
        const members = this.getGroupMembers(group);
        if (members.length === 0) return false;
        let locked = members.some(m => !m.locked);
        if (members.some(m => m.locked) && members.some(m => !m.locked)) {
            const pick = await this.askGroupLock(members);
            if (!pick) return false;
            locked = pick === 'lock';
        }
        members.forEach(m => { m.locked = locked; });
        await this._commitGroupChange(locked ? 'Lock Group' : 'Unlock Group');
        return true;
    }

    // ── one lock per group ───────────────────────────────────────────────
    //
    // The owner's ruling, 2026-10-19: "if a screen is locked and becomes part
    // of a group then ask if want to lock the whole thing or unlock it. since
    // cant be both." Grouping (or joining a group) over locked AND unlocked
    // screens asks once - "Lock the whole group" or "Unlock it" - and Cancel
    // groups nothing; the choice lands on every member inside the
    // grouping's one history entry. Locking or unlocking any member does the
    // whole group (setLockOnSelected, toggleGroupLock). A group an old file
    // left half locked opens as it was saved, every locked member still
    // refusing its own changes; the first lock toggle on it asks the same
    // question. Screens that are ALL locked still group nothing: nothing
    // about a locked screen changes, and they are named.

    // { ok, locked }: ok false - nothing may change (the screens are all
    // locked, named, or the question was canceled); locked null - nobody
    // is locked, nothing to settle; true / false - the lock every member
    // takes with the grouping.
    async _settleGroupLock(screens) {
        // A member of a half-locked group (an old file's) is locked until
        // the user picks Lock or Unlock for that group (_layerLocked): no
        // grouping may take it out of its group or add to it.
        const held = (screens || []).filter(l => l && this._halfLockedGroupHolders(l).length);
        if (held.length) {
            this._showLockedError(held);
            return { ok: false, locked: null };
        }
        const locked = (screens || []).filter(l => l && l.locked);
        if (!locked.length) return { ok: true, locked: null };
        if (locked.length === screens.length) {
            this._showLockedError(locked);
            return { ok: false, locked: null };
        }
        const pick = await this.askGroupLock(screens);
        if (!pick) return { ok: false, locked: null };
        return { ok: true, locked: pick === 'lock' };
    }

    // "Share circuits via splitters" - the box and the splitter size - is
    // ONE setting for a wall (app-power.js _splitterWallHost), and grouping
    // stores it on every member (the owner's ruling, 2026-10-22): the
    // locked screen's setting under "Lock the whole group", where the
    // locked screens do not change, else the group's own, which is its
    // first member's (the selection's first screen on a new group, the
    // group's first member on Add to group). Only the two knobs are
    // written; each member's own shares stay its own. Ungrouping or
    // unlocking later reverts nothing: the members keep what they had.
    _shareGroupSplitters(group, keep = []) {
        if (typeof this._ownPowerSplitters !== 'function') return;
        const members = this.getGroupMembers(group)
            .filter(m => m && (m.type || 'screen') === 'screen');
        if (!members.length) return;
        const win = this._ownPowerSplitters(keep.length ? keep[0] : members[0]);
        members.forEach(m => {
            if (keep.includes(m)) return;
            const own = this._ownPowerSplitters(m);
            if (own.enabled === win.enabled && own.maxWays === win.maxWays) return;
            m.powerSplitters = { ...(m.powerSplitters || {}),
                                 enabled: win.enabled, maxWays: win.maxWays };
        });
    }

    // Do locked screens disagree on "Share circuits via splitters"? Under
    // "Lock the whole group" each would have to keep its own.
    _lockedSplittersDisagree(locked) {
        if (typeof this._ownPowerSplitters !== 'function') return false;
        const keys = new Set((locked || []).map(l => {
            const sp = this._ownPowerSplitters(l);
            return `${sp.enabled}:${sp.maxWays}`;
        }));
        return keys.size > 1;
    }

    // "Lock the whole group" over locked and unlocked screens (the owner's
    // ruling, 2026-10-21): the locked screens' settings win, and nothing on
    // a locked screen changes. The settings the group has to share are
    // theirs, so there is nothing to choose and no dialog: the unlocked
    // screens take the locked ones' values. Locked screens that disagree
    // among themselves cannot both keep theirs, so nothing is grouped and
    // they are named. Returns the values to write, or null.
    _lockedGroupSettings(screens, locked) {
        const own = this.validateGroupSettings(locked);
        const splitters = this._lockedSplittersDisagree(locked);
        if (!own.ok || splitters) {
            const n = locked.map(l => l.name || `Screen ${l.id}`);
            const names = n.length <= 1 ? (n[0] || '')
                : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
            const fields = Object.keys(own.conflicts)
                .map(f => this._groupSettingFieldLabel(f))
                .concat(splitters ? ['Share circuits via splitters'] : []);
            const what = fields.length <= 1 ? fields[0]
                : `${fields.slice(0, -1).join(', ')} and ${fields[fields.length - 1]}`;
            const msg = `${names} are locked and disagree on ${what}. A locked `
                + 'screen keeps its settings, so they can\'t share one group. '
                + 'Unlock one of them first.';
            if (typeof this._toast === 'function') this._toast(msg, true, 6000);
            return null;
        }
        const all = this.validateGroupSettings(screens);
        const chosen = {};
        Object.keys(all.conflicts).forEach(f => { chosen[f] = own.values[f][0]; });
        return chosen;
    }

    // The question: resolves 'lock', 'unlock' or null (Cancel, Escape, the
    // backdrop).
    askGroupLock(screens) {
        this._wireGroupLockModal();
        const modal = document.getElementById('group-lock-modal');
        if (!modal) return Promise.resolve(null);
        const names = (ls) => {
            const n = ls.map(l => l.name || `Screen ${l.id}`);
            return n.length <= 1 ? (n[0] || '')
                : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
        };
        const locked = screens.filter(l => l.locked);
        const open = screens.filter(l => !l.locked);
        const text = document.getElementById('group-lock-text');
        if (text) {
            text.textContent = `${names(locked)} ${locked.length === 1 ? 'is' : 'are'} `
                + `locked and ${names(open)} ${open.length === 1 ? 'is' : 'are'} not. `
                + 'A group is locked or unlocked as one: lock the whole group, '
                + 'or unlock it?';
        }
        if (this._groupLockResolve) this._groupLockResolve(null);
        modal.style.display = 'block';
        return new Promise(resolve => { this._groupLockResolve = resolve; });
    }

    closeGroupLockDialog(result = null) {
        const modal = document.getElementById('group-lock-modal');
        if (modal) modal.style.display = 'none';
        const resolve = this._groupLockResolve;
        this._groupLockResolve = null;
        if (resolve) resolve(result);
    }

    _wireGroupLockModal() {
        if (this._groupLockWired) return;
        const modal = document.getElementById('group-lock-modal');
        if (!modal) return;
        const on = (id, result) => {
            const btn = document.getElementById(id);
            if (btn) btn.addEventListener('click', () => this.closeGroupLockDialog(result));
        };
        on('group-lock-cancel', null);
        on('group-lock-unlock', 'unlock');
        on('group-lock-lock', 'lock');
        modal.addEventListener('click', (e) => {
            if (e.target === modal) this.closeGroupLockDialog(null);
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this._groupLockResolve
                    && !escapeCovered(modal, e)) this.closeGroupLockDialog(null);
        });
        this._groupLockWired = true;
    }

    // `layers` with every screen of every group they touch: a lock is the
    // whole group's.
    _withWholeGroups(layers) {
        const out = new Map();
        (layers || []).forEach(l => {
            if (!l) return;
            out.set(l.id, l);
            if (l.group_id) this.groupMembersOf(l).forEach(m => out.set(m.id, m));
        });
        return [...out.values()];
    }

    // Deletes every member AND the group as ONE undoable action. Goes through
    // the whole-project PUT rather than N DELETE calls, so the removal cannot
    // be half-applied and one saveState covers all of it.
    async deleteGroup(groupId) {
        const group = this.resolveGroup(groupId);
        if (!group) return false;
        const memberIds = new Set(this.getGroupMembers(group).map(l => l.id));
        if (memberIds.size === 0) return false;
        // The wall goes whole or not at all: a locked member keeps it (the
        // owner's ruling, 2026-10-16 - a locked screen stays until it is
        // unlocked), and the error names the locked ones.
        if (this._lockedRefused(this.getGroupMembers(group))) return false;
        const remaining = (this.project.layers || []).filter(l => !memberIds.has(l.id));
        if (remaining.length === 0) {
            // Same guard deleteLayer applies: a project keeps at least one layer.
            this._toast('The last screen cannot be deleted.', true);
            return false;
        }
        // A pull-sheet edit on a row that goes with the wall goes too
        // (owner, 2026-10-17) - the rows as they print before the members
        // leave the project.
        const pullBefore = typeof this._pullLiveRowKeys === 'function'
            ? this._pullLiveRowKeys() : null;
        this.project.layers = remaining;
        this.project.groups = ((this.project.groups) || [])
            .filter(g => !(g && g.id === groupId));
        const promoted = remaining[remaining.length - 1] || null;
        this.currentLayer = promoted;
        this.selectedLayerIds = new Set(promoted ? [promoted.id] : []);
        this.lastSelectedLayerId = promoted ? promoted.id : null;
        this.selectionAnchorLayerId = this.lastSelectedLayerId;
        await this._commitGroupChange('Delete Group', { releaseScreensPorts: true, pullBefore });
        // The adopted tree may have lost the members' port cables: the pull
        // sheet and the binder read the resolved copy, so re-resolve when it
        // changed - the compare updateUI makes.
        if (typeof this.refreshProcessors === 'function' && this.project
                && JSON.stringify(this.project.processors || []) !== this._processorsRaw) {
            this.refreshProcessors();
        }
        return true;
    }

    // Copies every member AND creates a new group holding the copies, as ONE
    // undoable action - a duplicated wall is still one wall. Layer ids are
    // minted client-side; restore_project runs sync_next_layer_id on the way
    // in, so the server's counter rebases above them.
    async duplicateGroup(groupId) {
        const group = this.resolveGroup(groupId);
        if (!group) return false;
        const members = this.getGroupMembers(group);
        if (members.length < 2) return false;
        let nextLayerId = (this.project.layers || [])
            .reduce((max, l) => Math.max(max, Number(l.id) || 0), 0) + 1;
        const newGroupId = this._nextGroupId();
        // each copy's name steps past the ones the copies before it took
        const takenNames = (this.project.layers || []).map(l => l && l.name);
        const clones = members.map(src => {
            const clone = JSON.parse(JSON.stringify(src));
            clone.id = nextLayerId++;
            clone.name = this._nextDuplicateName(src.name, takenNames);
            takenNames.push(clone.name);
            clone.group_id = newGroupId;
            // The same 50px nudge duplicateLayer applies, so the copy is
            // visibly its own wall instead of hiding under the original. Every
            // member takes the SAME nudge, so the wall keeps its shape.
            clone.offset_x = (Number(src.offset_x) || 0) + 50;
            clone.offset_y = (Number(src.offset_y) || 0) + 50;
            // A Show Look place set on its own takes the nudge; one that
            // follows the Pixel Map follows the copy's (app-clipboard.js
            // _carryShow).
            const ownShow = showLookOwn(src);
            clone.showOffsetX = ownShow && src.showOffsetX != null ? (Number(src.showOffsetX) || 0) + 50 : clone.offset_x;
            clone.showOffsetY = ownShow && src.showOffsetY != null ? (Number(src.showOffsetY) || 0) + 50 : clone.offset_y;
            clone.showLookMoved = ownShow;
            // Its 3D place takes the same nudge in mm on every member - the
            // first member's 50 px - so the copied wall keeps its shape in
            // the 3D view too (app-stage3d.js).
            const placed = s3dCopyPlacement(src, 50, 50, members[0]);
            if (placed) clone.stage3d = placed;
            else delete clone.stage3d;
            // A copy claims no multi on any distro (2026-09-23) - the same
            // rule Duplicate and Paste follow; see SCREEN_FEED_KEYS.
            stripScreenFeeds(clone);
            return clone;
        });
        this.project.layers.push(...clones);
        // A hand-drawn port or circuit that crosses members names its peer by
        // layer id, and every one of those ids just changed. Remap them onto
        // the clones BEFORE the commit, or the copy's wiring reaches back into
        // the wall it was copied from - and then quietly disappears, because
        // the entry names a layer outside the copy's group and both the client
        // sanitizer and the server prune drop exactly that. Unwired, the user
        // loses the wiring with no error; wired, the copy is a real copy.
        this.remapCopiedLayerPaths(members.map((source, i) => ({ source, clone: clones[i] })));
        if (!Array.isArray(this.project.groups)) this.project.groups = [];
        const copy = {
            id: newGroupId,
            name: this._nextDuplicateName(group.name, (this.project.groups || []).map(g => g && g.name)),
            layer_ids: clones.map(c => c.id),
        };
        // The routing switch describes the wall, and the copy is the same
        // wall again - so it cables the way the original does.
        if ('routeDataAsOne' in group) copy.routeDataAsOne = group.routeDataAsOne;
        // And it is named the way the original is, tab by tab (the Names
        // switch, per group since 2026-11-04).
        if (group.nameDisplayByView && typeof group.nameDisplayByView === 'object') {
            copy.nameDisplayByView = { ...group.nameDisplayByView };
        }
        // The copy is a new group and carries no feeds (stripScreenFeeds),
        // so it walks its circuits as one wall, as every new group does.
        copy.powerPerMember = false;
        this.project.groups.push(copy);
        this.currentLayer = clones[0];
        this.selectedLayerIds = new Set(clones.map(c => c.id));
        this.lastSelectedLayerId = clones[0].id;
        this.selectionAnchorLayerId = clones[0].id;
        await this._commitGroupChange('Duplicate Group');
        return newGroupId;
    }

    // ── z-order: the group moves as one block ────────────────────────────
    //
    // Display order is the reverse of the layers array (newest on top). These
    // helpers work in DISPLAY order and treat each group as a single unit, so
    // the row the user sees moving is the thing that actually moves.

    // The canvas a layer is listed under in the current view: Show Look,
    // Data and Power list by show_canvas_id (falling back to canvas_id),
    // Pixel Map and Cabinet ID by canvas_id (regroupLayersByCanvas).
    _listCanvasIdOf(layer) {
        if (!layer) return null;
        const isShowView = !!(window.canvasRenderer && window.canvasRenderer.isShowLookView
            && window.canvasRenderer.isShowLookView());
        return (isShowView && layer.show_canvas_id) ? layer.show_canvas_id : layer.canvas_id;
    }

    // The canvas a group's row is drawn under: the first canvas in the list
    // holding one of its members (regroupLayersByGroup puts the row with the
    // first member row on the page). Members on one canvas, the usual case,
    // make that their canvas.
    _groupListCanvasId(group) {
        const members = this.getGroupMembers(group);
        if (members.length === 0) return null;
        const here = new Set(members.map(l => this._listCanvasIdOf(l)));
        const canvases = (this.project && this.project.canvases) || [];
        const first = canvases.find(c => c && here.has(c.id));
        return first ? first.id : this._listCanvasIdOf(members[0]);
    }

    _displayUnits() {
        const layers = (this.project && this.project.layers) || [];
        const units = [];
        const byKey = new Map();
        [...layers].reverse().forEach(layer => {
            const group = this.getGroupOfLayer(layer);
            if (group) {
                const key = `group:${group.id}`;
                let unit = byKey.get(key);
                if (!unit) {
                    // The canvas the group's ROW sits under, so the ▲▼
                    // arrows step among the rows they are drawn beside.
                    // Taken from the newest member instead, it named the
                    // wrong canvas once a Show Look move had put that
                    // member on a later canvas than the row.
                    unit = { key, groupId: group.id, ids: [], canvasId: this._groupListCanvasId(group) };
                    byKey.set(key, unit);
                    units.push(unit);
                }
                unit.ids.push(layer.id);
                return;
            }
            units.push({
                key: `layer:${layer.id}`, groupId: null,
                ids: [layer.id], canvasId: this._listCanvasIdOf(layer),
            });
        });
        return units;
    }

    // Move the unit `draggedKey` (a group 'group:<id>' or a loose screen
    // 'layer:<id>') to just before or after the unit `targetKey`, both in
    // the same canvas of the list. The Screens list drag's reorder, in the
    // same units the ▲▼ arrows step through, so a group always moves whole
    // and lands whole. False when nothing would change (no undo step).
    moveUnitBeside(draggedKey, targetKey, after, historyAction) {
        if (!draggedKey || !targetKey || draggedKey === targetKey) return false;
        const units = this._displayUnits();
        const dragged = units.find(u => u.key === draggedKey);
        const target = units.find(u => u.key === targetKey);
        if (!dragged || !target || dragged.canvasId !== target.canvasId) return false;
        const before = units.reduce((acc, u) => acc.concat(u.ids), []);
        const rest = units.filter(u => u !== dragged);
        rest.splice(rest.indexOf(target) + (after ? 1 : 0), 0, dragged);
        const displayIds = rest.reduce((acc, u) => acc.concat(u.ids), []);
        if (displayIds.every((id, i) => id === before[i])) return false;
        this.applyDisplayOrder(displayIds, historyAction);
        return true;
    }

    // Drop a whole group onto another canvas from the Screens list: the
    // group's screens go together, through the same routes a screen dropped
    // on a canvas takes, so the view rule is the screens' own (Show Look,
    // Data and Power move the Show Look canvas, Pixel Map and Cabinet ID the
    // canvas itself) and so is the lock rule. A locked group stays put and
    // says so; it never goes in part. Alt/Option on Pixel Map or Cabinet ID
    // copies the group instead, as it copies a screen: the batch route makes
    // the copies a new group of their own (moveLayersCrossCanvas). Show Look
    // has no copy for a screen, so none for a group. One undo step either way.
    async moveGroupToCanvas(groupId, canvasId, mode = 'move') {
        const group = this.resolveGroup(groupId);
        if (!group || !canvasId) return false;
        const members = this.getGroupMembers(group);
        if (members.length === 0) return false;
        const isShowView = !!(window.canvasRenderer && window.canvasRenderer.isShowLookView
            && window.canvasRenderer.isShowLookView());
        const ids = members.map(l => l.id);
        if (isShowView) {
            if (members.every(l => (l.show_canvas_id || l.canvas_id) === canvasId)) return false;
            if (this._lockedRefused(members)) return false;
            await this.moveLayersShowCanvas(ids, canvasId);
            sendClientLog('group_move_to_canvas', { group: group.id, canvasId, show: true });
            return true;
        }
        const copy = mode === 'duplicate';
        if (!copy && members.every(l => l.canvas_id === canvasId)) return false;
        if (!copy && this._lockedRefused(members)) return false;
        await this.moveLayersCrossCanvas(ids, canvasId, copy ? 'duplicate' : 'move');
        sendClientLog('group_move_to_canvas', { group: group.id, canvasId, mode: copy ? 'duplicate' : 'move' });
        return true;
    }

    // ── the Screens list drag, for groups and beside them ────────────────
    //
    // What is being dragged in the list, as a unit key: a group by its row
    // ('group:<id>'), or a loose screen ('layer:<id>'). A member screen
    // dragged on its own keeps the screen rows' rules and is not a unit
    // here (null), and neither is a canvas.
    _listDragKey() {
        if (this._dragCanvasId) return null;
        if (this.dragGroupId != null) return `group:${this.dragGroupId}`;
        if (this.dragLayerId == null) return null;
        const layer = ((this.project && this.project.layers) || []).find(l => l.id === this.dragLayerId);
        if (!layer || this.getGroupOfLayer(layer)) return null;
        return `layer:${layer.id}`;
    }

    // The unit key the list's drag would move beside `targetKey`, or null
    // when this drop is not a reorder: nothing of ours is dragged, it is
    // dropped on itself, or it comes from another canvas (the canvas block
    // takes that one, and moves it there).
    _listReorderKey(targetKey) {
        const draggedKey = this._listDragKey();
        if (!draggedKey || draggedKey === targetKey) return null;
        const units = this._displayUnits();
        const dragged = units.find(u => u.key === draggedKey);
        const target = units.find(u => u.key === targetKey);
        if (!dragged || !target || dragged.canvasId !== target.canvasId) return null;
        return draggedKey;
    }

    // Where a drop on `el` lands: after it on its lower half (the screen
    // rows' midpoint rule).
    _listDropsAfter(e, el) {
        const r = el.getBoundingClientRect();
        return e.clientY >= r.top + r.height / 2;
    }

    // The insertion line, on one row or group at a time.
    _clearListDropMarks() {
        document.querySelectorAll('#layers-list .drag-over-top, #layers-list .drag-over-bottom, #layers-list .layer-item.drag-over')
            .forEach(el => el.classList.remove('drag-over', 'drag-over-top', 'drag-over-bottom'));
    }

    _markListDrop(el, after) {
        if (!el) return;
        const already = el.classList.contains(after ? 'drag-over-bottom' : 'drag-over-top');
        if (already) return;
        this._clearListDropMarks();
        el.classList.add(after ? 'drag-over-bottom' : 'drag-over-top');
    }

    // A group dragged over a screen row (loose or a member): a reorder
    // beside that screen, or beside the group the member belongs to. The
    // screen rows hand group drags here (app-layers-panel). True when the
    // row took it; false leaves the event to the canvas block.
    _groupDragOverRow(e, layer, rowEl) {
        const group = this.getGroupOfLayer(layer);
        const targetKey = group ? `group:${group.id}` : `layer:${layer.id}`;
        if (!this._listReorderKey(targetKey)) return false;
        const markEl = group ? (rowEl.closest('.screen-group') || rowEl) : rowEl;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        this._markListDrop(markEl, this._listDropsAfter(e, markEl));
        return true;
    }

    _groupDropOnRow(e, layer, rowEl) {
        const group = this.getGroupOfLayer(layer);
        const targetKey = group ? `group:${group.id}` : `layer:${layer.id}`;
        const draggedKey = this._listReorderKey(targetKey);
        if (!draggedKey) return false;
        const markEl = group ? (rowEl.closest('.screen-group') || rowEl) : rowEl;
        e.preventDefault();
        const after = this._listDropsAfter(e, markEl);
        this._endListDrag();
        this.moveUnitBeside(draggedKey, targetKey, after, 'Reorder Group');
        return true;
    }

    // The end of any list drag a group took part in: no drag state is left
    // behind for the next one, and no mark.
    _endListDrag() {
        this.dragGroupId = null;
        this._clearListDropMarks();
        document.querySelectorAll('#layers-list .screen-group.dragging')
            .forEach(el => el.classList.remove('dragging'));
        document.querySelectorAll('#layers-list .canvas-group.drag-target')
            .forEach(el => el.classList.remove('drag-target'));
    }

    // Re-emit a display-order id list with every group's members collected
    // behind the FIRST of them. A drag that dropped an unrelated screen into
    // the middle of a group is undone by this, which is why applyDisplayOrder
    // runs it on every reorder rather than each reorder path guarding itself.
    normalizeGroupBlocks(displayIds) {
        const layers = (this.project && this.project.layers) || [];
        const byId = new Map(layers.map(l => [l.id, l]));
        const out = [];
        const placed = new Set();
        (displayIds || []).forEach(id => {
            if (placed.has(id)) return;
            const layer = byId.get(id);
            const group = this.getGroupOfLayer(layer);
            if (!group) {
                out.push(id);
                placed.add(id);
                return;
            }
            (displayIds || []).forEach(peerId => {
                if (placed.has(peerId)) return;
                const peer = byId.get(peerId);
                if (peer && peer.group_id === group.id) {
                    out.push(peerId);
                    placed.add(peerId);
                }
            });
        });
        return out;
    }

    // Apply the block rule to the CURRENT order without recording history -
    // used right after a membership change, where the caller's own
    // _commitGroupChange already provides the single undo step.
    _reflowGroupBlocks() {
        const layers = (this.project && this.project.layers) || [];
        if (layers.length === 0) return;
        const displayIds = [...layers].reverse().map(l => l.id);
        const normalized = this.normalizeGroupBlocks(displayIds);
        const byId = new Map(layers.map(l => [l.id, l]));
        this.project.layers = normalized.map(id => byId.get(id))
            .filter(Boolean).reverse();
    }

    moveGroupWithinCanvas(groupId, delta) {
        const units = this._displayUnits();
        const index = units.findIndex(u => u.groupId === groupId);
        if (index < 0) return false;
        const unit = units[index];
        const sameCanvas = units.filter(u => u.canvasId === unit.canvasId);
        const localIndex = sameCanvas.indexOf(unit);
        const nextLocal = localIndex + delta;
        if (nextLocal < 0 || nextLocal >= sameCanvas.length) return false;
        const other = sameCanvas[nextLocal];
        const a = units.indexOf(unit);
        const b = units.indexOf(other);
        [units[a], units[b]] = [units[b], units[a]];
        const displayIds = units.reduce((acc, u) => acc.concat(u.ids), []);
        this.applyDisplayOrder(displayIds, 'Reorder Group');
        return true;
    }

    // First / last unit in its canvas => the matching arrow is dead.
    _groupOrderState(groupId) {
        const units = this._displayUnits();
        const unit = units.find(u => u.groupId === groupId);
        if (!unit) return { atTop: true, atBottom: true };
        const sameCanvas = units.filter(u => u.canvasId === unit.canvasId);
        const localIndex = sameCanvas.indexOf(unit);
        return {
            atTop: localIndex <= 0,
            atBottom: localIndex < 0 || localIndex >= sameCanvas.length - 1,
        };
    }

    // ── settings agreement ───────────────────────────────────────────────

    // Client mirror of app.validate_group_settings, same contract: only the
    // fields that actually disagree land in `conflicts`, listing the distinct
    // values in first-seen order, and a field missing from a layer reads as
    // null and is a value like any other. `values` carries EVERY field so the
    // dialog can show the ones that already match as confirmation.
    // One member's value for a shared setting.
    //
    // lowLatency is a MODE, and "absent" is the same mode as "off" - a layer
    // written before the field existed and one with the box unchecked are the
    // same screen, so they must not read as two values and open a dialog over
    // nothing.
    _groupSettingValueOf(layer, field) {
        if (!layer) return null;
        if (field === 'lowLatency') return !!layer.lowLatency;
        // An absent voltage is not a third opinion - it is the default the app
        // would use anyway (create_layer writes 120). Reading it as null made
        // a screen built without the key look like it DISAGREED with one that
        // has it, so grouping two perfectly ordinary screens raised a voltage
        // conflict over nothing. Same normalization lowLatency gets above.
        if (field === 'powerVoltage') {
            const v = parseFloat(layer.powerVoltage);
            return Number.isFinite(v) && v > 0 ? v : 120;
        }
        // The same for the breaker: absent is the 15 A every new screen is
        // made with (create_layer), and '20' from a file is 20.
        if (field === 'powerAmperage') {
            const a = parseFloat(layer.powerAmperage);
            return Number.isFinite(a) && a > 0 ? a : 15;
        }
        return layer[field] === undefined ? null : layer[field];
    }

    validateGroupSettings(layers) {
        const values = {};
        this.GROUP_SHARED_SETTINGS.forEach(field => { values[field] = []; });
        (layers || []).forEach(layer => {
            if (!layer) return;
            this.GROUP_SHARED_SETTINGS.forEach(field => {
                const value = this._groupSettingValueOf(layer, field);
                if (!values[field].includes(value)) values[field].push(value);
            });
        });
        const conflicts = {};
        this.GROUP_SHARED_SETTINGS.forEach(field => {
            if (values[field].length > 1) conflicts[field] = values[field];
        });
        return { ok: Object.keys(conflicts).length === 0, conflicts, values };
    }

    _applyGroupSettings(layers, chosen) {
        if (!chosen) return;
        this._writeGroupSettings(layers, chosen);
        // The processor owns which bit depths and frame rates exist, so the
        // two Screen Info selects have to be rebuilt against what was just
        // written - the same call the single-screen processor handler makes.
        // Without it the sidebar keeps offering the OLD processor's rates.
        if (typeof this.updateBitDepthOptions === 'function') this.updateBitDepthOptions();
        if (typeof this.updateFrameRateOptions === 'function') this.updateFrameRateOptions();
        if (typeof this.updateLowLatencyUI === 'function') this.updateLowLatencyUI();
    }

    // The chosen settings written onto `layers`, and nothing else (the
    // grouping's repack trial writes them too, _groupRepacksLocked).
    _writeGroupSettings(layers, chosen) {
        if (!chosen) return;
        Object.keys(chosen).forEach(field => {
            (layers || []).forEach(layer => {
                if (!layer) return;
                // The mismatch dialog's voltage lands on every member
                // through setScreenVoltage: powerVoltageCustom follows a
                // custom figure and each member keeps a breakout that
                // voltage allows (see _propagateChangedSharedFields).
                if (field === 'powerVoltage') {
                    this.setScreenVoltage(layer, chosen[field]);
                    return;
                }
                // A breaker no stock option names is a Custom one, and
                // the custom box shows it (loadLayerToInputs).
                if (field === 'powerAmperage') {
                    layer.powerAmperage = chosen[field];
                    if (![15, 16, 20].includes(Number(chosen[field]))) {
                        layer.powerAmperageCustom = chosen[field];
                    }
                    return;
                }
                layer[field] = chosen[field];
            });
        });
    }

    // Resolves to the values to write ({} when nothing had to be chosen), or
    // null when the user canceled.
    _resolveGroupSettings(layers, mode) {
        const check = this.validateGroupSettings(layers);
        if (check.ok) return Promise.resolve({});
        return this.openGroupSettingsDialog(layers, check, mode);
    }

    // ── mismatch dialog ──────────────────────────────────────────────────

    _groupSettingFieldLabel(field) {
        return {
            processorType: 'Processor',
            bitDepth: 'Bit Depth',
            frameRate: 'Frame Rate',
            lowLatency: 'Low Latency',
            powerVoltage: 'Voltage',
            powerAmperage: 'Amperage',
        }[field] || field;
    }

    // Read the human label off the Screen Info select that owns the field, so
    // the dialog can never drift from the wording the sidebar already uses.
    _groupSettingValueLabel(field, value) {
        // A boolean field has no <select> to read: it is the Low Latency
        // checkbox, and false is a real answer rather than "not set".
        if (field === 'lowLatency') return value ? 'On' : 'Off';
        if (value === null || value === undefined || value === '') return 'Not set';
        const selectId = {
            processorType: 'processor-type',
            bitDepth: 'bit-depth',
            frameRate: 'frame-rate',
            powerVoltage: 'power-voltage-select',
            powerAmperage: 'power-amperage-select',
        }[field];
        const select = selectId ? document.getElementById(selectId) : null;
        if (select) {
            const match = Array.from(select.options)
                .find(opt => opt.value === String(value));
            if (match) return match.textContent.trim();
        }
        // A custom voltage has no <option> to read - it is typed into
        // power-voltage-custom - so name the unit rather than showing a bare
        // number next to "Voltage".
        if (field === 'powerVoltage') return `${value} V`;
        if (field === 'powerAmperage') return `${value} A`;
        return String(value);
    }

    // ── the combination has to exist ─────────────────────────────────────
    //
    // The dialog used to build one <select> per field independently from the
    // members' distinct values, so picking Processor = Armor next to Frame
    // Rate = 240 produced a screen whose frame rate is off the end of its
    // processor's table - a state the Screen Info panel cannot reach, because
    // there the processor <select> rebuilds (and clamps) the other two. These
    // helpers give the dialog the same clamp, from the same tables.

    // Values `field` may hold on `processorType`, or null when the processor
    // does not constrain it.
    _legalGroupSettingValues(field, processorType) {
        if (field === 'bitDepth') {
            return (typeof this.getSupportedBitDepths === 'function')
                ? this.getSupportedBitDepths(processorType) : null;
        }
        if (field === 'frameRate') {
            return (typeof this.getSelectableFrameRates === 'function')
                ? this.getSelectableFrameRates(processorType) : null;
        }
        if (field === 'lowLatency') {
            const profile = (typeof this.getLowLatencyProfile === 'function')
                ? this.getLowLatencyProfile(processorType) : null;
            // Same rule updateLowLatencyUI applies to the checkbox: a
            // processor with no Low Latency mode can only be off.
            return (profile && profile.supported) ? [false, true] : [false];
        }
        return null;   // the processor itself: every member's value is real
    }

    // Numbers reach here as numbers from the sidebar and as strings from a
    // hand-edited file, and 60 must not read as a different rate from '60'.
    _groupSettingValueMatches(a, b) {
        if (a === b) return true;
        if (typeof a === 'boolean' || typeof b === 'boolean') return !!a === !!b;
        if (a === null || a === undefined || b === null || b === undefined) return false;
        const na = Number(a);
        const nb = Number(b);
        return Number.isFinite(na) && Number.isFinite(nb) && na === nb;
    }

    // The processor the dialog is currently resolving against: whatever the
    // processor chooser shows, or the members' agreed value when there is no
    // chooser because they already agree.
    _chosenGroupSettingProcessor(picked) {
        if (picked && Object.prototype.hasOwnProperty.call(picked, 'processorType')) {
            return picked.processorType;
        }
        const check = this._groupSettingsCheck || { conflicts: {}, values: {} };
        const list = (check.conflicts || {}).processorType
            || (check.values || {}).processorType || [];
        return list.length ? list[0] : null;
    }

    // Which value a rebuilt chooser lands on. Keeping the user's pick comes
    // first. After that it is the same preference the Screen Info selects
    // apply when a processor change invalidates the old value: for a frame
    // rate, fall DOWN to the highest rate this processor publishes below the
    // one the screens were on - never up. Capacity runs as 1/fps, so landing
    // on a HIGHER rate would overstate pixels per port and under-count ports,
    // and that is the direction that leaves a crew short on site. Nothing
    // below it means the lowest published rate, which is index 0 (both
    // candidate lists arrive ascending).
    _preferredGroupSettingIndex(field, candidates, previousValue, fellBack, hint) {
        if (previousValue !== undefined) {
            const kept = candidates.findIndex(
                v => this._groupSettingValueMatches(v, previousValue));
            if (kept >= 0) return kept;
        }
        if (fellBack && field === 'frameRate') {
            const target = Number(hint);
            if (Number.isFinite(target)) {
                let best = -1;
                candidates.forEach((value, index) => {
                    const rate = Number(value);
                    if (!Number.isFinite(rate) || rate >= target) return;
                    if (best < 0 || rate > Number(candidates[best])) best = index;
                });
                if (best >= 0) return best;
            }
        }
        return 0;
    }

    openGroupSettingsDialog(layers, check, mode = 'create') {
        this._wireGroupSettingsModal();
        const modal = document.getElementById('group-settings-modal');
        const conflictsEl = document.getElementById('group-settings-conflicts');
        if (!modal || !conflictsEl) return Promise.resolve(null);

        const count = (layers || []).length;
        const sublabel = document.getElementById('group-settings-sublabel');
        if (sublabel) {
            sublabel.textContent = `A group calculates and exports as one screen, `
                + `so all ${count} screens have to share these settings.`;
        }

        this._groupSettingsCheck = check;
        this._renderGroupSettingsRows();

        const note = document.getElementById('group-settings-note');
        if (note) {
            note.textContent = mode === 'add'
                ? 'Cancel leaves the group and the screens unchanged.'
                : 'Cancel leaves the screens ungrouped and unchanged.';
        }

        // One dialog, one question: an ask still open when another comes is
        // answered Cancel first (askGroupLock does the same). Its resolver
        // was simply overwritten before, so the earlier grouping waited
        // forever on a dialog that now asked about other screens.
        if (this._groupSettingsResolve) {
            sendClientLog('group_settings_superseded', { mode });
            this._groupSettingsResolve(null);
        }
        modal.style.display = 'block';
        return new Promise(resolve => { this._groupSettingsResolve = resolve; });
    }

    // Build (or rebuild) the chooser rows for the settings the group has to
    // agree on. Re-runs whenever the Processor pick changes, because the
    // processor decides which bit depths and frame rates exist at all - the
    // whole point of the rebuild is that a combination the hardware does not
    // have can never be assembled out of three independent dropdowns.
    _renderGroupSettingsRows() {
        const check = this._groupSettingsCheck || { conflicts: {}, values: {} };
        const conflictsEl = document.getElementById('group-settings-conflicts');
        if (!conflictsEl) return;

        // What the user has picked so far, read back as VALUES so a rebuild
        // that changes the option list cannot silently re-point an index.
        const picked = {};
        conflictsEl.querySelectorAll('.group-settings-select').forEach(select => {
            const field = select.dataset.field;
            const list = (this._groupSettingsChoices || {})[field] || [];
            const index = parseInt(select.value, 10);
            if (field && index >= 0 && index < list.length) picked[field] = list[index];
        });

        const processorType = this._chosenGroupSettingProcessor(picked);
        const choices = {};
        const fellBack = {};
        const bases = {};
        const chooserFields = [];
        this.GROUP_SHARED_SETTINGS.forEach(field => {
            const base = ((check.conflicts || {})[field]
                || (check.values || {})[field] || []).slice();
            bases[field] = base;
            const legal = this._legalGroupSettingValues(field, processorType);
            let candidates = legal
                ? base.filter(v => legal.some(l => this._groupSettingValueMatches(l, v)))
                : base;
            // A value the members agreed on but this processor does not have
            // still needs answering, so it becomes a chooser rather than a
            // line of confirmation text.
            const forced = !!legal && candidates.length !== base.length;
            fellBack[field] = candidates.length === 0;
            if (fellBack[field]) candidates = legal ? legal.slice() : base;
            choices[field] = candidates;
            if (candidates.length > 1 || forced) chooserFields.push(field);
        });
        this._groupSettingsChoices = choices;

        conflictsEl.innerHTML = '';
        chooserFields.forEach(field => {
            const row = document.createElement('div');
            row.className = 'info-row group-settings-row';
            row.dataset.field = field;
            const label = document.createElement('label');
            label.textContent = this._groupSettingFieldLabel(field);
            const select = document.createElement('select');
            select.className = 'info-select group-settings-select';
            select.dataset.field = field;
            choices[field].forEach((value, index) => {
                const option = document.createElement('option');
                option.value = String(index);
                option.textContent = this._groupSettingValueLabel(field, value);
                select.appendChild(option);
            });
            select.value = String(this._preferredGroupSettingIndex(
                field, choices[field], picked[field], fellBack[field],
                (bases[field] || [])[0]));
            if (field === 'processorType') {
                select.addEventListener('change', () => this._renderGroupSettingsRows());
            }
            row.appendChild(label);
            row.appendChild(select);
            conflictsEl.appendChild(row);
        });

        // Fields that already agree - and that the chosen processor actually
        // offers - are shown as confirmation, so the user can see what the
        // group inherits without having to check each screen.
        const matchingEl = document.getElementById('group-settings-matching');
        const matchingSection = document.getElementById('group-settings-matching-section');
        if (matchingEl) {
            matchingEl.innerHTML = '';
            const matching = this.GROUP_SHARED_SETTINGS
                .filter(field => !chooserFields.includes(field));
            matching.forEach(field => {
                const row = document.createElement('div');
                row.className = 'group-settings-match';
                row.dataset.field = field;
                const value = choices[field].length
                    ? choices[field][0] : (check.values[field] || [])[0];
                row.textContent = `${this._groupSettingFieldLabel(field)}: `
                    + this._groupSettingValueLabel(field, value);
                matchingEl.appendChild(row);
            });
            if (matchingSection) {
                matchingSection.style.display = matching.length ? 'block' : 'none';
            }
        }
    }

    closeGroupSettingsDialog(result = null) {
        const modal = document.getElementById('group-settings-modal');
        if (modal) modal.style.display = 'none';
        const resolve = this._groupSettingsResolve;
        this._groupSettingsResolve = null;
        if (resolve) resolve(result);
    }

    _confirmGroupSettingsDialog() {
        const chosen = {};
        const choices = this._groupSettingsChoices || {};
        document.querySelectorAll('#group-settings-conflicts .group-settings-select')
            .forEach(select => {
                const field = select.dataset.field;
                const values = choices[field] || [];
                const index = parseInt(select.value, 10);
                if (field && index >= 0 && index < values.length) {
                    chosen[field] = values[index];
                }
            });
        this.closeGroupSettingsDialog(this._coerceGroupSettings(chosen));
    }

    // Last gate before the values are written to every member: whatever the
    // dialog ended up holding has to be a combination the processor actually
    // has. The rows above are built so this is already true; it runs anyway
    // because this is the function whose OUTPUT becomes the group's settings,
    // and a combination that does not exist must not be able to leave here.
    _coerceGroupSettings(chosen) {
        const out = Object.assign({}, chosen || {});
        const check = this._groupSettingsCheck || { conflicts: {}, values: {} };
        const agreed = (field) => {
            if (Object.prototype.hasOwnProperty.call(out, field)) return out[field];
            const list = (check.values || {})[field] || [];
            return list.length === 1 ? list[0] : undefined;
        };
        const processorType = agreed('processorType');
        ['bitDepth', 'frameRate', 'lowLatency'].forEach(field => {
            const legal = this._legalGroupSettingValues(field, processorType);
            if (!legal || legal.length === 0) return;
            const value = agreed(field);
            if (value === undefined) return;
            if (legal.some(l => this._groupSettingValueMatches(l, value))) return;
            const index = this._preferredGroupSettingIndex(
                field, legal, undefined, true, value);
            out[field] = legal[index];
            sendClientLog('group_settings_coerced', {
                field, from: value, to: out[field], processorType,
            });
        });
        return out;
    }

    // Wired on first open rather than at boot: the modal is only ever reached
    // from a group action, and nothing else on the page touches it.
    _wireGroupSettingsModal() {
        if (this._groupSettingsWired) return;
        const modal = document.getElementById('group-settings-modal');
        if (!modal) return;
        const cancel = document.getElementById('group-settings-cancel');
        const apply = document.getElementById('group-settings-apply');
        if (cancel) cancel.addEventListener('click', () => this.closeGroupSettingsDialog(null));
        if (apply) apply.addEventListener('click', () => this._confirmGroupSettingsDialog());
        // Backdrop click and Escape cancel, same as the preset modals.
        modal.addEventListener('click', (e) => {
            if (e.target === modal) this.closeGroupSettingsDialog(null);
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this._groupSettingsResolve && !escapeCovered(modal, e)) {
                this.closeGroupSettingsDialog(null);
            }
        });
        this._groupSettingsWired = true;
    }

    // ── sidebar ──────────────────────────────────────────────────────────

    isGroupExpanded(groupId) {
        return !!(this._expandedGroupIds && this._expandedGroupIds.has(groupId));
    }

    // Expansion is a view cursor, like the active canvas: it is not project
    // data, so it records no undo step and never reaches the server.
    setGroupExpanded(groupId, expanded) {
        if (!this._expandedGroupIds) this._expandedGroupIds = new Set();
        if (expanded) this._expandedGroupIds.add(groupId);
        else this._expandedGroupIds.delete(groupId);
        const wrap = document.querySelector(`.screen-group[data-group-id="${groupId}"]`);
        if (!wrap) return;
        wrap.classList.toggle('collapsed', !expanded);
        const toggle = wrap.querySelector('.screen-group-toggle');
        if (toggle) {
            toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
            toggle.textContent = expanded ? '▾' : '▸';
            toggle.title = expanded
                ? 'Hide the screens this group is built from'
                : 'Show the screens this group is built from';
        }
    }

    // Replace each group's member rows with ONE row for the group, holding the
    // members in a disclosure body. Runs after regroupLayersByCanvas so it can
    // lift the rows that pass has already placed.
    regroupLayersByGroup(container) {
        const groups = (((this.project) || {}).groups) || [];
        if (!Array.isArray(groups) || groups.length === 0) return;
        groups.forEach(group => {
            if (!group || !Array.isArray(group.layer_ids)) return;
            const nodes = group.layer_ids
                .map(id => container.querySelector(`.layer-item[data-layer-id="${id}"]`))
                .filter(Boolean);
            if (nodes.length < 2) return;  // a group of one is not a group
            // Keep the order the list already put the rows in, so grouping
            // never reshuffles the newest-on-top layer order.
            nodes.sort((a, b) => (
                (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1
            ));
            const first = nodes[0];
            const parent = first.parentNode;
            if (!parent) return;
            // A member sitting in a DIFFERENT canvas group stays put: a group
            // lives inside a canvas, and moving the row would misreport which
            // canvas that screen belongs to.
            const own = nodes.filter(node => node.parentNode === parent);
            const wrap = this.buildScreenGroupEl(group, own.length);
            parent.insertBefore(wrap, first);
            const body = wrap.querySelector('.screen-group-body');
            own.forEach(node => {
                node.classList.add('grouped');
                body.appendChild(node);
            });
        });
    }

    // The combined figures the group's single row carries: how many screens
    // the wall is built from, then its cabinets and weight - the two figures
    // read first when a wall is quoted or hung. Both come straight from
    // getGroupTotals (step 2), which already evaluates EACH member against ITS
    // OWN cabinet size and weight before summing, so this is correct for any
    // number of members and any mix of cabinet sizes.
    // The screen count comes from the ROLL-UP, not from getGroupMembers.
    //
    // v0.11.0 audit: the cabinet and weight figures are filtered to the canvas
    // this row is drawn on, but the count was a raw member count - so a group
    // with a member moved to another canvas read "3 screens · 48 cab · 960 kg"
    // above two rows, mixing a count of three walls with the weight of two.
    // The kg on that row is what gets handed to a rigger; the two halves of it
    // have to be counting the same screens.
    formatGroupTotalsLine(group) {
        const totals = this.getGroupTotals(group);
        const members = this.getGroupMembers(group);
        const units = new Set(members.map(l => (l && l.weight_unit) || 'kg'));
        const unit = units.size === 1 ? [...units][0] : 'kg';
        const weight = unit === 'lb' ? totals.weightLb : totals.weightKg;
        const n = (value) => Math.round(Number(value) || 0).toLocaleString('en-US');
        const counted = Number(totals.memberCount) || 0;
        // Members whose panel has no weight figure (owner, 2026-11-16) are
        // left out of the weight and named, so the figure handed to a
        // rigger never passes for the whole wall; with none weighed, the
        // names stand in its place.
        const unset = totals.weightUnset || [];
        const named = unset.length && typeof this.noWeightText === 'function' ? this.noWeightText(unset) : '';
        const weightPart = !unset.length ? `${n(weight)} ${unit}`
            : unset.length >= counted ? named : `${n(weight)} ${unit} (${named})`;
        const line = `${n(counted)} ${counted === 1 ? 'screen' : 'screens'} · ${n(totals.cabinets)} cab `
            + `· ${weightPart}`;
        // Say so rather than quietly counting fewer: a member sitting on
        // another canvas is still in the group, and its absence from these
        // figures is exactly the sort of thing that goes unnoticed.
        const elsewhere = Number(totals.offCanvasCount) || 0;
        return elsewhere > 0 ? `${line} (+${elsewhere} on another canvas)` : line;
    }

    buildScreenGroupEl(group, memberCount) {
        const members = this.getGroupMembers(group);
        const expanded = this.isGroupExpanded(group.id);
        const allHidden = members.length > 0 && members.every(m => m.visible === false);
        const allLocked = members.length > 0 && members.every(m => m.locked);
        const selected = members.length > 0 && this.selectedLayerIds
            && members.every(m => this.selectedLayerIds.has(m.id));
        const order = this._groupOrderState(group.id);

        const wrap = document.createElement('div');
        wrap.className = 'screen-group' + (expanded ? '' : ' collapsed')
            + (allHidden ? ' hidden' : '') + (selected ? ' active' : '');
        wrap.dataset.groupId = group.id;
        wrap.dataset.memberCount = String(memberCount);

        const lockBadge = allLocked
            ? '<span class="screen-group-lock-badge" title="Locked">🔒</span>' : '';
        wrap.innerHTML = `
            <div class="screen-group-row" title="A group built from ${memberCount} screens">
                <div class="layer-header">
                    <div class="screen-group-title">
                        <button class="screen-group-toggle" aria-expanded="${expanded ? 'true' : 'false'}"
                                title="${expanded ? 'Hide the screens this group is built from' : 'Show the screens this group is built from'}">${expanded ? '▾' : '▸'}</button>
                        <input class="screen-group-name-input" type="text" value="${this._escapeAttr(group.name || 'Group')}" readonly>
                        ${lockBadge}
                    </div>
                    <div class="layer-controls">
                        <div class="layer-arrows">
                            <button class="layer-btn screen-group-move-up" title="Move group up within canvas"${order.atTop ? ' disabled' : ''}>▲</button>
                            <button class="layer-btn screen-group-move-down" title="Move group down within canvas"${order.atBottom ? ' disabled' : ''}>▼</button>
                        </div>
                        <button class="layer-btn screen-group-vis-btn ${allHidden ? 'is-hidden' : ''}" title="${allHidden ? 'Hidden, click to show the group' : 'Visible, click to hide the group'}">${allHidden ? '🚫' : '👁'}</button>
                        <button class="layer-btn screen-group-menu-btn" title="Group actions">⋮</button>
                    </div>
                </div>
                <div class="layer-info screen-group-info">
                    ${allHidden ? '<span class="layer-hidden-badge">HIDDEN</span> ' : ''}${this._escapeAttr(this.formatGroupTotalsLine(group))}
                </div>
            </div>
            <div class="screen-group-body"></div>
        `;
        this._wireScreenGroupEl(wrap, group);
        return wrap;
    }

    _wireScreenGroupEl(wrap, group) {
        const row = wrap.querySelector('.screen-group-row');
        const toggle = wrap.querySelector('.screen-group-toggle');
        const nameInput = wrap.querySelector('.screen-group-name-input');
        const visBtn = wrap.querySelector('.screen-group-vis-btn');
        const menuBtn = wrap.querySelector('.screen-group-menu-btn');
        const upBtn = wrap.querySelector('.screen-group-move-up');
        const downBtn = wrap.querySelector('.screen-group-move-down');

        // Click the row anywhere except a control => select the whole wall,
        // which is what every downstream edit then acts on. Cmd/Ctrl adds
        // the wall to the selection and Shift ranges to it, as on the screen
        // rows: the Names switch acts on every selected group, and a plain
        // click was all there was to pick one (1.6.0 QA, beta.6). The
        // read-only name counts for those two; a plain click on it stays a
        // click on the field (the rename's first click).
        row.addEventListener('click', (e) => {
            if (e.target.closest('button')) return;
            const isToggle = e.metaKey || e.ctrlKey;
            const isRange = e.shiftKey;
            const field = e.target.closest('input');
            if (field && !(field.readOnly && (isToggle || isRange))) return;
            if (isRange) {
                this.selectGroupRange(group);
            } else if (isToggle) {
                this.toggleGroupSelection(group);
            } else {
                const ids = this.getGroupMembers(group).map(l => l.id);
                if (ids.length) this.setSelectedLayersByIds(ids, ids[0]);
            }
        });

        toggle.addEventListener('click', (e) => {
            e.stopPropagation();
            this.setGroupExpanded(group.id, !this.isGroupExpanded(group.id));
        });

        // Double-click to rename inline, same convention as canvas and layer
        // names. The edit cue is the `.editing` CLASS, never an inline style -
        // theme.css sets the field background/border with !important, so an
        // inline cue is painted over and the field never looks editable.
        // The second click opens the edit as well as the dblclick: the list
        // can be rebuilt between the two clicks (the rename just ended on
        // another group re-renders it once saved), and Firefox sends no
        // dblclick when the two clicks land on different elements.
        // Whichever comes first opens it; the other finds it open.
        //
        // The row drags the group (below), and the read-only name is most of
        // it, so the name is draggable too and its dragstart reaches the
        // row's, as on the canvas headers. While the name is edited neither
        // is draggable, so a drag in the field selects text (helpers.js
        // holdDragOff).
        row.draggable = true;
        nameInput.draggable = true;
        let releaseDrag = null;
        const endRenameHold = () => {
            if (releaseDrag) { releaseDrag(); releaseDrag = null; }
        };
        const startRename = () => {
            if (!nameInput.readOnly) return;
            nameInput.readOnly = false;
            releaseDrag = holdDragOff(nameInput, row);
            nameInput.classList.add('editing');
            nameInput.focus();
            nameInput.select();
        };
        // The menu's Rename opens the same edit.
        wrap._startRename = startRename;
        nameInput.addEventListener('click', (e) => {
            if (nameInput.readOnly && e.detail >= 2) startRename();
        });
        nameInput.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            startRename();
        });
        const commitName = () => {
            if (nameInput.readOnly) return;
            nameInput.readOnly = true;
            endRenameHold();
            nameInput.classList.remove('editing');
            const newName = nameInput.value.trim();
            if (newName && newName !== group.name) {
                this.renameGroup(group.id, newName);
            } else {
                nameInput.value = group.name || '';
            }
        };
        nameInput.addEventListener('blur', commitName);
        // Enter commits here; the blur after it finds the edit closed.
        const endsEdit = nameFieldEnter(nameInput);
        nameInput.addEventListener('keydown', (e) => {
            if (endsEdit(e)) { e.preventDefault(); commitName(); nameInput.blur(); }
            else if (e.key === 'Escape') {
                nameInput.value = group.name || '';
                nameInput.readOnly = true;
                endRenameHold();
                nameInput.classList.remove('editing');
                nameInput.blur();
            }
            if (!nameInput.readOnly) e.stopPropagation();
        });

        // -- Drag & drop (owner's report, 1.7.0: a group could not be
        // dragged onto another canvas nor up and down the list) --
        // Drag the row => move the whole group. Dropped on another canvas's
        // block it goes to that canvas (the canvas block takes the drop,
        // app-canvas-ui), dropped on a row of its own canvas it moves above
        // or below that row (the rows take it, _groupDragOverRow).
        row.addEventListener('dragstart', (e) => {
            // A drag from a name being edited is not a group drag.
            if (!nameInput.readOnly) { e.preventDefault(); return; }
            e.dataTransfer.effectAllowed = 'copyMove';
            e.dataTransfer.setData('application/x-group-id', group.id);
            e.dataTransfer.setData('text/plain', `group:${group.id}`);
            this.dragGroupId = group.id;
            this.dragLayerId = null;
            wrap.classList.add('dragging');
        });
        row.addEventListener('dragend', () => this._endListDrag());

        // A drop on this group (its row, or the room around its member
        // rows; a member row takes its own): the dragged group or loose
        // screen of the same canvas lands above or below the whole group.
        const onAMember = (e) => !!(e.target.closest && e.target.closest('.layer-item'));
        wrap.addEventListener('dragover', (e) => {
            if (onAMember(e)) return;
            if (!this._listReorderKey(`group:${group.id}`)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            this._markListDrop(wrap, this._listDropsAfter(e, wrap));
        });
        wrap.addEventListener('dragleave', (e) => {
            if (!wrap.contains(e.relatedTarget)) wrap.classList.remove('drag-over-top', 'drag-over-bottom');
        });
        wrap.addEventListener('drop', (e) => {
            if (onAMember(e)) return;
            const targetKey = `group:${group.id}`;
            const draggedKey = this._listReorderKey(targetKey);
            if (!draggedKey) return;
            e.preventDefault();
            const after = this._listDropsAfter(e, wrap);
            const label = draggedKey.startsWith('group:') ? 'Reorder Group' : 'Reorder Layers';
            this._endListDrag();
            this.moveUnitBeside(draggedKey, targetKey, after, label);
        });

        visBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleGroupVisibility(group.id);
        });

        upBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (upBtn.disabled) return;
            this.moveGroupWithinCanvas(group.id, -1);
        });
        downBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (downBtn.disabled) return;
            this.moveGroupWithinCanvas(group.id, 1);
        });

        menuBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openScreenGroupMenu(group, menuBtn);
        });
    }

    openScreenGroupMenu(group, anchor) {
        document.querySelectorAll('.canvas-menu-popup, .canvas-add-popup, .canvas-color-popup')
            .forEach(el => el.remove());
        const selected = this.getSelectedScreenLayers();
        const members = this.getGroupMembers(group);
        const canAdd = selected.some(l => l.group_id !== group.id);
        const canRemove = selected.some(l => l.group_id === group.id);
        const locked = members.length > 0 && members.every(m => m.locked);
        const menu = document.createElement('div');
        menu.className = 'canvas-menu-popup screen-group-menu-popup';
        menu.innerHTML = `
            <button data-action="rename">Rename</button>
            <button data-action="duplicate">Duplicate Group</button>
            <button data-action="lock">${locked ? 'Unlock Group' : 'Lock Group'}</button>
            <button data-action="add"${canAdd ? '' : ' disabled'}>Add Selected Screens</button>
            <button data-action="remove"${canRemove ? '' : ' disabled'}>Remove Selected Screens</button>
            <button data-action="ungroup">Ungroup</button>
            <button data-action="delete" class="danger">Delete Group</button>
        `;
        document.body.appendChild(menu);
        const r = anchor.getBoundingClientRect();
        menu.style.position = 'fixed';
        menu.style.top = `${r.bottom + 4}px`;
        menu.style.left = `${Math.max(8, r.right - 190)}px`;
        menu.style.zIndex = '12000';

        const close = () => {
            menu.remove();
            document.removeEventListener('mousedown', onOutside, true);
            document.removeEventListener('keydown', onKey, true);
        };
        const onOutside = (e) => { if (!menu.contains(e.target)) close(); };
        const onKey = (e) => { if (e.key === 'Escape' && !escapeCovered(menu, e)) close(); };
        // Defer so the click that opened us doesn't immediately close it.
        setTimeout(() => {
            document.addEventListener('mousedown', onOutside, true);
            document.addEventListener('keydown', onKey, true);
        }, 0);

        menu.querySelectorAll('button').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (btn.disabled) return;
                const action = btn.dataset.action;
                close();
                this._handleScreenGroupMenuAction(group, action);
            });
        });
    }

    _handleScreenGroupMenuAction(group, action) {
        if (action === 'rename') {
            // The row's own rename, which also holds the row's drag off
            // while the name is edited.
            const wrap = document.querySelector(
                `#layers-list .screen-group[data-group-id="${group.id}"]`);
            if (wrap && typeof wrap._startRename === 'function') wrap._startRename();
        } else if (action === 'duplicate') {
            this.duplicateGroup(group.id);
        } else if (action === 'lock') {
            this.toggleGroupLock(group.id);
        } else if (action === 'add') {
            this.addSelectedToGroup(group.id);
        } else if (action === 'remove') {
            // Scoped to THIS group: the menu item is enabled by this group's
            // own members (canRemove above), so it has to act on them only.
            this.removeSelectedFromGroup(group.id);
        } else if (action === 'ungroup') {
            this.ungroupSelectedLayers(group.id);
        } else if (action === 'delete') {
            const count = this.getGroupMembers(group).length;
            const msg = `Delete "${group.name}" and the ${count} screens `
                + `it is built from?`;
            this.appConfirm(msg, { id: 'group-delete-modal', title: 'Delete group', okLabel: 'Delete', danger: true })
                .then(yes => { if (yes) this.deleteGroup(group.id); });
        }
    }
}

for (const k of Object.getOwnPropertyNames(_ScreenGroups.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_ScreenGroups.prototype, k));
    }
}
