// app-cable-copy: "Copy cable pattern from <screen>" on the right-click menu
// of the Data and Power tabs. A second wall the same as one already cabled
// takes its cabling in one click. Attached to LEDRasterApp.prototype like
// every feature module.
//
// WHERE IT IS OFFERED. On the screen under the pointer, and only when the
// show has another one IDENTICAL to it (cableLayoutKey): the same columns and
// rows, the same cabinet in pixels and in millimeters, the same half edges
// and hidden, blank and half cabinets, turned the same way. The panel's watts
// and weight are not part of it: two walls of one size and two models are
// cabled alike where the loads allow it, and the copy checks that.
//
// A GROUP IS ONE WALL. Its runs cross from screen to screen, so a group is
// copied whole, screen by screen in the group's order, and is offered only
// against another group of the same screens standing the same way. A screen
// of a group is never offered a loose screen, nor its own group's.
//
// WHAT IS COPIED is what decides where the cables run, for the tab on screen:
//   Data   the pattern, Organized or Max, the port order, the ports drawn or
//          redrawn by hand
//   Power  the pattern, Organized or Max, the circuit order, the circuits
//          drawn or redrawn by hand, the 2fers and 3fers
// WHAT IS NOT: feeds of any kind (processor ports, distro outputs, names,
// cable lengths, snakes, box cuts), jumpers and connectors, colors, and the
// settings the wall itself stands on (processor, bit depth, voltage, amps,
// watts). Where those settings differ:
//   * a run drawn by hand that would be past the limit on the screen it is
//     copied to, and is not on the one it comes from, refuses the copy and
//     says why;
//   * otherwise the copy is made, and a message says so when the runs do not
//     come out the same.
//
// THE FEEDS THE SCREEN ALREADY HAS go the way a pattern tile leaves them.
// Data: each port that still exists keeps its processor port, and one past
// the last lets go (_releasePinsOffPorts). Power: a circuit that still holds
// the same cabinets keeps its multi, output, name and cable, and only the
// circuits that changed are unplugged (app-replan-multis.js), for circuits
// drawn by hand too.
//
// A locked screen, or a group with one, is never written: the error says so.
// One undo step, one save.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

const SPECS = {
    data: {
        pattern: 'flowPattern', last: 'lastFlowPattern', paths: 'customPortPaths',
        index: 'customPortIndex', overrides: 'customPortOverrides',
        settings: [['portMappingMode', 'organized'], ['portNumberOrder', null]],
        undo: 'Copy Data Cable Pattern',
    },
    power: {
        pattern: 'powerFlowPattern', last: 'lastPowerFlowPattern', paths: 'powerCustomPaths',
        index: 'powerCustomIndex', overrides: 'powerCustomOverrides',
        settings: [['powerOrganized', false], ['powerMaximize', false],
                   ['powerNumberOrder', null], ['powerCustomPath', false]],
        undo: 'Copy Power Cable Pattern',
    },
};

const isScreen = (l) => !!l && (l.type || 'screen') === 'screen';
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// A value as text, nothing stored reading the same however it is written.
const text = (v) => (v === undefined || v === null || v === ''
    || (typeof v === 'object' && !Object.keys(v).length) ? 'null' : JSON.stringify(v));
const mm = (v) => Math.round((Number(v) || 0) * 10);

// What two screens must share for one to take the other's cabling, as a
// string. The cabinets are listed in row, column order, whatever order they
// are stored in.
export function cableLayoutKey(layer) {
    if (!isScreen(layer)) return null;
    const half = (p) => (p.halfTile && p.halfTile !== 'none' ? p.halfTile : '');
    const cabinets = (Array.isArray(layer.panels) ? layer.panels : [])
        .filter(p => p && (p.hidden || p.blank || half(p)))
        .map(p => [p.row, p.col, half(p), p.hidden ? 1 : 0, p.blank ? 1 : 0])
        .sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
    return JSON.stringify([
        Number(layer.columns) || 0, Number(layer.rows) || 0,
        Number(layer.cabinet_width) || 0, Number(layer.cabinet_height) || 0,
        mm(layer.panel_width_mm), mm(layer.panel_height_mm),
        !!layer.halfFirstColumn, !!layer.halfLastColumn,
        !!layer.halfFirstRow, !!layer.halfLastRow,
        window.canvasRenderer.showLookTurnDeg(layer),
        cabinets,
    ]);
}

class _CableCopy {
    // The wall `layer` is cabled as: { name, members, group }, the group's
    // screens in its own order, or the screen alone.
    _cableCopyWall(layer) {
        if (!isScreen(layer)) return null;
        const group = this.getGroupOfLayer(layer) || null;
        const members = group ? this.getGroupMembers(group).filter(isScreen) : [layer];
        const name = group ? (group.name || _t('Group')) : (layer.name || `Screen ${layer.id}`);
        return { group, members, name };
    }

    // The wall's identity: every screen's own (cableLayoutKey), which of them
    // share a canvas, and where each stands among those that do.
    _cableCopyWallKey(wall) {
        const { members, group } = wall;
        const keys = members.map(cableLayoutKey);
        if (!group) return JSON.stringify(['screen', keys]);
        const canvases = [];
        const at = members.map(m => {
            const id = this._pathCanvasIdOf(m);
            if (!canvases.includes(id)) canvases.push(id);
            const lattice = window.canvasRenderer.getPositionLattice(
                members.filter(o => this._pathCanvasIdOf(o) === id));
            const panels = m.panels || [];
            return [canvases.indexOf(id), ...[panels[0], panels[panels.length - 1]]
                .map(p => (p ? [lattice.rowOf(m, p), lattice.colOf(m, p)] : null))];
        });
        return JSON.stringify(['group', keys, at]);
    }

    // May this wall's cabling be copied, to it or from it? A mirror has no
    // data runs of its own.
    _cableCopyUsable(kind, wall) {
        return !!wall && wall.members.length > 0
            && !(kind === 'data' && wall.members.some(m => this.mirrorSourceOf(m)));
    }

    // Every other wall of the show identical to `wall`, in the show's own
    // order. Any canvas; a hidden screen, or one on a hidden canvas, is not
    // on the drawing to copy from.
    cableCopySources(kind, wall) {
        const canvases = this.project.canvases || [];
        const shown = (m) => {
            const c = canvases.find(x => x && x.id === this._pathCanvasIdOf(m));
            return m.visible !== false && !(c && c.visible === false);
        };
        const key = this._cableCopyWallKey(wall);
        const seen = new Set(wall.members.map(m => m.id));
        const out = [];
        (this.project.layers || []).forEach(l => {
            if (!isScreen(l) || seen.has(l.id)) return;
            const other = this._cableCopyWall(l);
            other.members.forEach(m => seen.add(m.id));
            if (!!other.group === !!wall.group && other.members.length === wall.members.length
                    && this._cableCopyUsable(kind, other) && other.members.every(shown)
                    && this._cableCopyWallKey(other) === key) out.push(other);
        });
        return out;
    }

    // Armed by showContextMenu: { kind, entries: [{ label, title, run }] },
    // or null on any other tab, off every screen, or with no identical one.
    _prepareCableCopyMenu(x, y) {
        const view = window.canvasRenderer && window.canvasRenderer.viewMode;
        if (view !== 'data-flow' && view !== 'power') return null;
        const kind = view === 'power' ? 'power' : 'data';
        const target = this.screenUnderPointer(x, y);
        const wall = target && this._cableCopyWall(target);
        if (!this._cableCopyUsable(kind, wall)) return null;
        const sources = this.cableCopySources(kind, wall);
        if (!sources.length) return null;
        const here = this._pathCanvasIdOf(wall.members[0]);
        return {
            kind,
            entries: sources.map(src => {
                const id = this._pathCanvasIdOf(src.members[0]);
                const canvas = id === here ? null
                    : (this.project.canvases || []).find(c => c && c.id === id);
                return {
                    label: canvas && canvas.name ? `${src.name} (${canvas.name})` : src.name,
                    title: _t('Cable {target} the way {source} is cabled on this tab. Processors, distros and cable lengths are not copied.',
                        { target: wall.name, source: src.name }),
                    run: () => this.copyCablePattern(kind, src.members[0].id, target.id),
                };
            }),
        };
    }

    // The menu's rows: one match is a plain row naming it, several a list.
    _fillCableCopyMenu(menu, armed) {
        const entries = (armed && armed.entries) || [];
        const one = menu.querySelector('.cable-copy-one');
        const many = menu.querySelector('.cable-copy-many');
        const sub = menu.querySelector('#cable-copy-submenu');
        one.style.display = entries.length === 1 ? '' : 'none';
        many.style.display = entries.length > 1 ? '' : 'none';
        sub.innerHTML = '';
        if (entries.length === 1) {
            one.textContent = _t('Copy cable pattern from {screen}', { screen: entries[0].label });
            one.title = `${entries[0].label}: ${entries[0].title}`;
            return;
        }
        entries.forEach((en, i) => {
            const item = document.createElement('div');
            item.className = 'menu-option';
            item.dataset.action = `cable-copy-${i}`;
            item.textContent = en.label;
            item.title = `${en.label}: ${en.title}`;
            sub.appendChild(item);
        });
    }

    // The click: 'one', or row n of the list.
    runCableCopyMenu(which) {
        const armed = this._cableCopyMenuAction;
        this._cableCopyMenuAction = null;
        this.hideContextMenu();
        const en = armed && armed.entries[which === 'one' ? 0 : Number(which)];
        if (en) en.run();
    }

    // Cable the wall of `targetId` the way the wall of `sourceId` is, for one
    // tab ('data' or 'power'). True when it was written.
    copyCablePattern(kind, sourceId, targetId) {
        const spec = SPECS[kind];
        const find = (id) => this._cableCopyWall((this.project.layers || []).find(l => l.id === id));
        const src = find(sourceId);
        const tgt = find(targetId);
        if (!spec || !this._cableCopyUsable(kind, src) || !this._cableCopyUsable(kind, tgt)) return false;
        if (src.members.some(m => tgt.members.includes(m))) return false;
        if (this._cableCopyWallKey(src) !== this._cableCopyWallKey(tgt)) {
            this._toast(_t('{target} and {source} are not the same size and layout, so the cable pattern was not copied.',
                { target: tgt.name, source: src.name }), true, 5000);
            return false;
        }
        const locked = tgt.members.filter(m => this._layerLocked(m));
        if (locked.length) {
            this._showLockedError(locked);
            return false;
        }
        // A run open for redrawing on either wall is finished first, as Esc
        // finishes it, so what is copied (and undone to) is what is drawn.
        const ed = this._overrideEditing;
        if (ed && [...src.members, ...tgt.members].some(m => m.id === ed.layerId)) this.endOverrideEdit();

        const isPower = kind === 'power';
        const members = tgt.members;
        const byHand = () => members.some(m => m[spec.pattern] === 'custom'
            || this.getOverrideNums(m, kind).length > 0);
        const wasByHand = byHand();
        const putBack = this._holdLayerFields(members);
        const refused = isPower ? this._repackTrial(members) : null;
        const before = isPower ? this._cableCopyPowerBefore(members) : null;
        const undoWrite = () => {
            putBack();
            this._circuitTailCache = null;
            return false;
        };
        const changed = this._cableCopyWrite(spec, kind, src, tgt);
        this._circuitTailCache = null;
        if (!changed) {
            this._toast(_t('{target} already has the cable pattern of {source}.', { target: tgt.name, source: src.name }));
            return undoWrite();
        }
        const over = this._cableCopyOver(kind, src, tgt);
        if (over) {
            sendClientLog('cable_pattern_refused', {
                kind, from: src.members.map(m => m.id), to: members.map(m => m.id),
                over: lrdI18n.within('en', () => this._cableCopyOver(kind, src, tgt)) });
            this._toast(over, true, 8000);
            return undoWrite();
        }
        let carry = null;
        if (isPower) {
            if (refused()) return undoWrite();
            carry = this._cableCopyFeeds(before, members, wasByHand || byHand(), spec.undo);
        }
        // read once the changed circuits are unplugged: a screen off its
        // distro packs by its own breaker again
        const differs = this._cableCopyDiffers(kind, src, tgt);
        sendClientLog('cable_pattern_copied', {
            kind, from: src.members.map(m => m.id), to: members.map(m => m.id),
            pattern: members[0][spec.pattern], differs: differs ? lrdI18n.within('en', () => this._cableCopyDiffers(kind, src, tgt)) : null,
        });
        this._cableCopyCommit(spec, isPower, members, carry);
        if (differs) this._toast(differs, false, 8000);
        return true;
    }

    // Write the source's runs on the target, screen by screen. A field is
    // written only where it is not already so, and one with nothing to hold
    // is written empty, never deleted: a missing key is left out of the save
    // and the server would keep the old drawing. True when a run may have
    // moved.
    _cableCopyWrite(spec, kind, src, tgt) {
        const ids = new Map(src.members.map((m, i) => [m.id, tgt.members[i].id]));
        let changed = false;
        src.members.forEach((from, i) => {
            const to = tgt.members[i];
            const put = (field, value, counts = true) => {
                if (text(to[field]) === text(value)) return;
                to[field] = value;
                changed = changed || counts;
            };
            const custom = from[spec.pattern] === 'custom';
            // only the runs that are drawn now: a drawing left behind by an
            // earlier spell of custom mode is no part of the pattern
            const nums = this.getOverrideNums(from, kind);
            const live = {};
            Object.entries(from[spec.paths] || {}).forEach(([n, path]) => {
                if (Array.isArray(path) && path.length && (custom || nums.includes(Number(n)))) live[n] = path;
            });
            put(spec.pattern, from[spec.pattern] || 'tl-h');
            // the pattern a custom screen goes back to
            if (custom && from[spec.last]) put(spec.last, from[spec.last], false);
            put(spec.paths, this.copyPathsForNewOwner(live, from.id, ids));
            put(spec.overrides, custom ? [] : nums);
            if (custom || nums.length) put(spec.index, Number(from[spec.index]) || 1, false);
            spec.settings.forEach(([field, blank]) => {
                const value = from[field] ?? blank;
                if (value !== (to[field] ?? blank)) put(field, value);
            });
            if (kind === 'power') {
                this._cableCopySplitters(from, to, put);
                this.ensureCustomPowerState(to);
            } else {
                this.ensureCustomFlowState(to);
            }
        });
        return changed;
    }

    // The 2fers and 3fers: on or off, how wide, and the shares made by hand
    // that the source draws now. Shares an older show keeps past the limit
    // (`kept`) are packed for that screen alone and stay with it.
    _cableCopySplitters(from, to, put) {
        const read = (l) => {
            const own = this._ownPowerSplitters(l);
            const space = this._splitterIdSpace(l);
            const { merge, split, anchors } = own.manual;
            const live = this._splitterManualSpace(l) === space && (merge.length || split.length);
            return { enabled: own.enabled, maxWays: own.maxWays, manual: live
                ? { merge: clone(merge), split: clone(split), space,
                    ...(anchors ? { anchors: clone(anchors) } : {}) }
                : { merge: [], split: [], space } };
        };
        const next = read(from);
        if (JSON.stringify(next) !== JSON.stringify(read(to))) put('powerSplitters', next);
    }

    // The first run drawn by hand that is past the limit on the target and
    // not on the source, as the sentence that refuses the copy, or ''.
    _cableCopyOver(kind, src, tgt) {
        const spec = SPECS[kind];
        const overOn = (m) => {
            const nums = m[spec.pattern] === 'custom'
                ? Object.keys(m[spec.paths] || {}).map(Number) : this.getOverrideNums(m, kind);
            const out = new Set(nums.filter(n => this.customRunFill(m, kind, n).over));
            if (kind === 'power') {
                // a 2fer or 3fer, all its legs against the one circuit
                const amps = this._splitterRunAmps(m);
                this.screenCircuits(m).forEach(c => {
                    if (!Array.isArray(c.runIds) || c.runIds.length < 2) return;
                    const load = this.shareLoad(m, c.runIds, amps);
                    if (load.cap > 0 && load.amps > load.cap + 1e-9) out.add(c.num);
                });
            }
            return out;
        };
        for (let i = 0; i < src.members.length; i++) {
            const was = overOn(src.members[i]);
            const now = [...overOn(tgt.members[i])].filter(n => !was.has(n)).sort((a, b) => a - b);
            if (!now.length) continue;
            const why = this._cableCopySettings(kind, src, tgt);
            const say = { run: now[0], source: src.name, target: tgt.name, n: now.length - 1 };
            const over = kind === 'power'
                ? (say.n ? _t('Not copied: circuit {run} of {source} (and {n} more) is more than one circuit of {target} can carry.', say)
                    : _t('Not copied: circuit {run} of {source} is more than one circuit of {target} can carry.', say))
                : (say.n ? _t('Not copied: port {run} of {source} (and {n} more) is more than one port of {target} can carry.', say)
                    : _t('Not copied: port {run} of {source} is more than one port of {target} can carry.', say));
            return why ? `${over} ${why}` : over;
        }
        return '';
    }

    // The wall's runs in order, each as its number and its cabinets.
    _cableCopyRuns(kind, wall) {
        const at = new Map(wall.members.map((m, i) => [m.id, i]));
        const cell = (id, p) => (p ? `${at.get(id)}:${p.row},${p.col}` : '');
        const runs = [];
        wall.members.forEach((m, i) => {
            if (kind === 'power') {
                this.screenCircuits(m).forEach(c => runs.push(`${i}#${c.num} ${(c.panels || [])
                    .map((p, k) => cell(((c.layers && c.layers[k]) || m).id, p)).join(' ')}`));
                return;
            }
            const ports = new Map();
            const add = (n, step) => (ports.get(n) || ports.set(n, []).get(n)).push(step);
            if (this.isCustomFlow(m)) {
                Object.entries(m.customPortPaths || {}).forEach(([n, path]) => this
                    .getResolvedPathPanels(m, path, 'data')
                    .forEach(h => add(Number(n), cell(h.layer.id, h.panel))));
            } else {
                (this.calculatePortAssignments(m) || []).forEach(a => {
                    if (a && a.port) add(a.port, cell(a.layerId ?? m.id, a.panel));
                });
            }
            [...ports.keys()].sort((a, b) => a - b)
                .forEach(n => runs.push(`${i}#${n} ${ports.get(n).join(' ')}`));
        });
        return runs;
    }

    // The sentence for a copy whose runs do not come out as the source's
    // (the walk packs each wall by its own settings), or ''.
    _cableCopyDiffers(kind, src, tgt) {
        const a = this._cableCopyRuns(kind, src);
        const b = this._cableCopyRuns(kind, tgt);
        if (a.length === b.length && a.every((run, i) => run === b[i])) return '';
        const say = { source: src.name, target: tgt.name, m: a.length };
        const copied = a.length === b.length
            ? (kind === 'power' ? _t('Copied, but the circuits do not all fall the same.')
                : _t('Copied, but the ports do not all fall the same.'))
            : (kind === 'power'
                ? _tn('Copied, but {target} takes {n} circuit where {source} takes {m}.',
                      'Copied, but {target} takes {n} circuits where {source} takes {m}.', b.length, say)
                : _tn('Copied, but {target} takes {n} port where {source} takes {m}.',
                      'Copied, but {target} takes {n} ports where {source} takes {m}.', b.length, say));
        const why = this._cableCopySettings(kind, src, tgt);
        return why ? `${copied} ${why}` : copied;
    }

    // The settings behind it, where they differ: "SR is 208V, 20A and SL is
    // 120V, 15A." '' when none of the plain ones do.
    _cableCopySettings(kind, src, tgt) {
        const optionText = (id, value) => {
            const o = [...document.getElementById(id).options].find(x => x.value === String(value));
            return o ? o.textContent.trim() : String(value);
        };
        const read = (m) => {
            if (kind === 'power') {
                const cap = this.circuitCapacity(m);
                const usable = Math.round(cap.amps * 10) / 10;
                const w = +this.packPanelWatts(m).toFixed(1);
                const pct = typeof this.screenBrightnessPct === 'function' ? this.screenBrightnessPct(m) : 100;
                const watts = this.plansByAverage(m)
                    ? (pct < 100 ? _t('{w}W a cabinet on average at {pct}% brightness', { w, pct }) : _t('{w}W a cabinet on average', { w }))
                    : (pct < 100 ? _t('{w}W a cabinet at {pct}% brightness', { w, pct }) : _t('{w}W a cabinet', { w }));
                return [`${cap.voltage}V`,
                    usable < cap.breakerA ? _t('{breaker}A ({usable}A usable)', { breaker: cap.breakerA, usable }) : `${cap.breakerA}A`,
                    watts];
            }
            return [optionText('processor-type', m.processorType || 'novastar-armor'),
                _t('{n}-bit', { n: m.bitDepth || 8 }), `${m.frameRate || 60} Hz`,
                m.lowLatency ? _t('Low Latency on') : _t('Low Latency off')];
        };
        for (let i = 0; i < src.members.length; i++) {
            const a = read(src.members[i]);
            const b = read(tgt.members[i]);
            const off = a.map((v, k) => k).filter(k => a[k] !== b[k]);
            if (off.length) {
                return _t('{source} is {settings} and {target} is {others}.', {
                    source: src.name, settings: off.map(k => a[k]).join(', '),
                    target: tgt.name, others: off.map(k => b[k]).join(', ') });
            }
        }
        return '';
    }

    // The show's circuits, multis and cables before the copy.
    _cableCopyPowerBefore(members) {
        return {
            tip: { project: { layers: clone(members) }, replan: this._replanRead(true) },
            pull: this._pullLiveRowKeys(),
            carry: this._cableCarryBegin(members),
        };
    }

    // The feeds the target has, after the copy. Each cable goes with its
    // cabinets (_cableCarryApply), and the circuits that changed are
    // unplugged the way an automatic re-plan does it (_replanStrip): the
    // rest keep their seats. Where circuits were drawn by hand, before or
    // now, a name typed on one goes with it, as turning custom mode on has
    // it: a new circuit under an old number is not the old circuit. Returns
    // the cable carry, to speak for.
    _cableCopyFeeds(before, members, byHand, action) {
        const carry = this._cableCarryApply(before.carry);
        this._replanCleared = [];
        const hits = members
            .map(layer => ({ layer, was: before.tip.replan.get(layer.id), now: this._replanCircuits(layer) }))
            .filter(h => h.now.sig !== h.was.sig);
        const plugged = hits.filter(h => this._replanPlugged(h.layer));
        if (plugged.length) this._replanStrip(plugged, before.tip, action);
        if (byHand) {
            hits.filter(h => !plugged.includes(h)).forEach(({ layer, was, now }) => {
                const typed = layer.powerLabelOverrides || {};
                const numNow = new Map(now.list.map(c => [c.key, c.num]));
                const kept = {};
                was.circuits.forEach(c => {
                    if (typed[c.num] !== undefined && numNow.has(c.key)) kept[numNow.get(c.key)] = typed[c.num];
                });
                if (text(kept) !== text(typed)) layer.powerLabelOverrides = kept;
            });
            this._dropPullEditsGoneWith(before.pull);
        }
        this._circuitTailCache = null;
        return carry;
    }

    // One undo step, one save, and everything on screen that reads the runs.
    _cableCopyCommit(spec, isPower, members, carry) {
        const shown = members.includes(this.currentLayer);
        if (shown) {
            (isPower ? this.powerCustomSelection : this.customSelection).clear();
            if (!isPower && !this.isCustomFlow(this.currentLayer)) this.customSelectMode = false;
        }
        if (!isPower) this._releasePinsOffPorts(members, { custom: true });
        this.saveClientSideProperties();
        if (isPower) {
            this.updatePowerCapacityDisplay();
        } else {
            this.updatePortCapacityDisplay();
            this.updatePortLabelEditor();
        }
        const also = carry ? carry.changed.filter(l => !members.includes(l)) : [];
        // the circuits that changed are unplugged already (_cableCopyFeeds)
        this._replanDone = isPower;
        try {
            this.updateLayers([...members, ...also], true, spec.undo);
        } finally {
            this._replanDone = false;
        }
        if (carry) this._cableCarrySay(carry);
        if (shown) this.loadLayerToInputs();
        this.syncCustomModeControls();
        if (isPower) {
            this._rebuildAfterGesture(() => {
                this.refreshSplitterPanel();
                this.refreshSocaRuns();
                this.refreshDistroPanel();
            });
        }
        window.canvasRenderer.render();
    }
}

for (const k of Object.getOwnPropertyNames(_CableCopy.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_CableCopy.prototype, k));
    }
}
