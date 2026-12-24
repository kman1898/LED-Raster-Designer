// app-cable-copy: "Copy cable pattern from <screen>" on the right-click menu
// of the Data and Power tabs (owner, 2026-12-23: "only applicable to the
// exact same dimension screen ... it will not show up if the screen is not
// identical to another one in the project").
//
// The item is offered on the screen under the cursor (else the shown one)
// only when another screen in the project is IDENTICAL to it: the same
// columns and rows, the same cabinet size, the same half-column / half-row
// edges and the same hidden, blank and half-tile cabinets - the things that
// decide which cabinets a cable visits. One identical screen reads as
// "Copy cable pattern from Screen 2"; several give a list, one row each.
//
// Each tab copies its OWN cabling, and only that tab's:
//   Data   the pattern (flowPattern, and the automatic one a custom screen
//          goes back to), the hand-drawn port runs (customPortPaths and the
//          active port), the ports redrawn by hand (customPortOverrides) and
//          the port numbering order
//   Power  the same five on the circuit side (powerFlowPattern,
//          powerCustomPaths / Index / Overrides, powerNumberOrder)
// Nothing else moves: not the processor, the colors, the labels, the feeds
// (which distro or processor a screen hangs from) or the jumper lengths.
//
// The target takes the source's cabling through the same funnels the
// pattern tiles use: a group's shared fields reach its peers
// (_propagateChangedSharedFields), a locked screen stays as it is and is
// named, and the whole copy is ONE undo step.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

// What each tab's cabling is made of. `paths` is the field copyPathsForNewOwner
// rewrites (a path that reaches a peer screen does not come along: the peer
// id means nothing on another screen); `plain` fields are copied as they are.
const CABLE_FIELDS = {
    data: {
        pattern: 'flowPattern', last: 'lastFlowPattern', paths: 'customPortPaths',
        plain: ['customPortIndex', 'customPortOverrides', 'portNumberOrder'],
        undo: 'Copy Data Cable Pattern', noun: 'data',
    },
    power: {
        pattern: 'powerFlowPattern', last: 'lastPowerFlowPattern', paths: 'powerCustomPaths',
        plain: ['powerCustomIndex', 'powerCustomOverrides', 'powerNumberOrder', 'powerCustomPath'],
        undo: 'Copy Power Cable Pattern', noun: 'power',
    },
};

const isScreen = (l) => !!l && (l.type || 'screen') === 'screen';

// The identity two screens must share for one to take the other's cabling:
// a string, so "identical" is one comparison. Cabinet states are listed in
// row, column order so the order the server happened to store them in does
// not matter.
export function cableLayoutKey(layer) {
    if (!isScreen(layer)) return null;
    const panels = Array.isArray(layer.panels) ? layer.panels : [];
    const states = panels
        .filter(p => p && (p.hidden || p.blank || (p.halfTile && p.halfTile !== 'none')))
        .map(p => [p.row, p.col, p.halfTile && p.halfTile !== 'none' ? p.halfTile : '',
            p.hidden ? 1 : 0, p.blank ? 1 : 0])
        .sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
    return JSON.stringify([
        Number(layer.columns) || 0, Number(layer.rows) || 0,
        Number(layer.cabinet_width) || 0, Number(layer.cabinet_height) || 0,
        !!layer.halfFirstColumn, !!layer.halfLastColumn,
        !!layer.halfFirstRow, !!layer.halfLastRow,
        states,
    ]);
}

class _CableCopy {

    // Every other screen in the project that is identical to `layer`, in the
    // project's own order. Any canvas: a wall copied to another canvas is the
    // usual twin.
    cableCopySources(layer) {
        const key = cableLayoutKey(layer);
        if (key === null) return [];
        return ((this.project && this.project.layers) || [])
            .filter(l => isScreen(l) && l.id !== layer.id && cableLayoutKey(l) === key);
    }

    // The screen the menu is for: the one under the cursor on the canvas
    // (the wiring tabs do not select on right-click), else the shown screen.
    _cableCopyTargetAt(x, y) {
        const r = window.canvasRenderer;
        let layer = null;
        if (r && r.canvas && document.elementFromPoint(x, y) === r.canvas) {
            const rect = r.canvas.getBoundingClientRect();
            const worldY = ((y - rect.top) - r.panY) / r.zoom;
            const worldX = r._unmirrorWorldX(((x - rect.left) - r.panX) / r.zoom, worldY);
            let hit = r.getLayerAt(worldX, worldY);
            if (!isScreen(hit) && typeof r.getPanelAt === 'function') {
                const p = r.getPanelAt(worldX, worldY);
                hit = p ? ((this.project && this.project.layers) || [])
                    .find(l => l.id === p.layerId) || null : null;
            }
            if (isScreen(hit)) layer = hit;
        }
        if (!layer && isScreen(this.currentLayer)) layer = this.currentLayer;
        return layer;
    }

    // Armed by showContextMenu. Null (no item) on any tab but Data and
    // Power, or when no other screen is identical; else
    //   { kind, target, entries: [{ label, title, run }] }
    _prepareCableCopyMenu(x, y) {
        const r = window.canvasRenderer;
        const view = r && r.viewMode;
        if (view !== 'data-flow' && view !== 'power') return null;
        const kind = view === 'power' ? 'power' : 'data';
        const target = this._cableCopyTargetAt(x, y);
        if (!target) return null;
        // A mirror's data cabling is its source's, and its controls are
        // dimmed (app-mirror-screens.js): nothing to give it here.
        if (kind === 'data' && typeof this.mirrorSourceOf === 'function'
                && this.mirrorSourceOf(target)) return null;
        const sources = this.cableCopySources(target);
        if (!sources.length) return null;
        const name = (l) => l.name || `Screen ${l.id}`;
        const noun = CABLE_FIELDS[kind].noun;
        return {
            kind, target,
            entries: sources.map(src => ({
                label: name(src),
                title: `Give ${name(target)} the ${noun} cabling of ${name(src)}: its pattern, drawn runs and numbering. One undoable step.`,
                run: () => this.copyCablePattern(kind, src.id, target.id),
            })),
        };
    }

    // Show or hide the menu's rows from what _prepareCableCopyMenu answered.
    // One match is a plain row naming it; several are a list under one row.
    _fillCableCopyMenu(menu, armed) {
        if (!menu) return;
        const entries = (armed && armed.entries) || [];
        const one = menu.querySelector('[data-action="cable-copy-0"].cable-copy-one');
        const many = menu.querySelector('.cable-copy-many');
        const sub = menu.querySelector('#cable-copy-submenu');
        menu.querySelectorAll('.cable-copy-divider').forEach(el => {
            el.style.display = entries.length ? '' : 'none';
        });
        if (one) {
            one.style.display = entries.length === 1 ? '' : 'none';
            if (entries.length === 1) {
                one.textContent = `Copy cable pattern from ${entries[0].label}`;
                one.title = entries[0].title;
            }
        }
        if (many) many.style.display = entries.length > 1 ? '' : 'none';
        if (sub) {
            sub.innerHTML = '';
            if (entries.length > 1) {
                entries.forEach((en, i) => {
                    const item = document.createElement('div');
                    item.className = 'menu-option';
                    item.dataset.action = `cable-copy-${i}`;
                    item.textContent = en.label;
                    item.title = en.title;
                    sub.appendChild(item);
                });
            }
        }
    }

    // The click: entry `n` of the armed list.
    runCableCopyMenu(n) {
        const armed = this._cableCopyMenuAction;
        this._cableCopyMenuAction = null;
        this.hideContextMenu();
        const en = armed && armed.entries && armed.entries[n];
        if (en && typeof en.run === 'function') en.run();
    }

    // Give `targetId` the cabling of `sourceId` for one tab ('data' or
    // 'power'). Refuses (and says why) when the two are not identical, so a
    // keyboard-driven or stale call cannot wire a screen with cabinets that
    // are not there. Returns true when something was written.
    copyCablePattern(kind, sourceId, targetId) {
        const spec = CABLE_FIELDS[kind];
        const layers = (this.project && this.project.layers) || [];
        const source = layers.find(l => l.id === sourceId);
        const target = layers.find(l => l.id === targetId);
        if (!spec || !isScreen(source) || !isScreen(target) || source.id === target.id) return false;
        if (kind === 'data' && typeof this.mirrorSourceOf === 'function' && this.mirrorSourceOf(target)) {
            return false;
        }
        if (cableLayoutKey(source) !== cableLayoutKey(target)) {
            if (typeof this._toast === 'function') {
                this._toast(`${target.name || 'This screen'} and ${source.name || 'that screen'} are not the same size and layout, so the cable pattern cannot be copied.`, true, 5000);
            }
            return false;
        }
        // A locked screen stays exactly as it is, and is named.
        if (this._layerLocked(target)) {
            this._showLockedError([target]);
            return false;
        }
        // A port still open for redrawing on the target is finished first,
        // the way turning custom mode on finishes it.
        const ed = this._overrideEditing;
        if (ed && ed.layerId === target.id && typeof this.endOverrideEdit === 'function') {
            this.endOverrideEdit();
        }
        const snapshot = typeof this._snapshotSharedFields === 'function'
            ? this._snapshotSharedFields([target]) : null;
        const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
        const put = (field, value) => {
            if (value === undefined) delete target[field];
            else target[field] = value;
        };
        put(spec.pattern, source[spec.pattern] || 'tl-h');
        put(spec.last, source[spec.last]);
        put(spec.paths, this.copyPathsForNewOwner(source[spec.paths], source.id, null));
        spec.plain.forEach(f => put(f, clone(source[f])));
        if (kind === 'data') this.ensureCustomFlowState(target);
        else this.ensureCustomPowerState(target);
        if (snapshot && typeof this._propagateChangedSharedFields === 'function') {
            this._propagateChangedSharedFields([target], snapshot);
        }
        // A copied drawing is a custom screen like any other: numbers with
        // nothing drawn on them let go of the pins the old pattern had.
        if (kind === 'data' && this.isCustomFlow(target)
                && typeof this._releasePinsOffPorts === 'function') {
            this._releasePinsOffPorts([target], { custom: true });
        }
        sendClientLog('cable_pattern_copied', {
            kind, from: source.id, to: target.id,
            pattern: target[spec.pattern],
        });
        this.saveClientSideProperties();
        if (kind === 'data') {
            this.updatePortCapacityDisplay();
            if (typeof this.updatePortLabelEditor === 'function') this.updatePortLabelEditor();
        } else {
            this.updatePowerCapacityDisplay();
        }
        this.updateLayers([target], true, spec.undo);
        this.syncCustomModeControls();
        if (window.canvasRenderer) window.canvasRenderer.render();
        return true;
    }
}

for (const k of Object.getOwnPropertyNames(_CableCopy.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_CableCopy.prototype, k));
    }
}
