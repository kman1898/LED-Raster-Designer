// app-history: feature methods for LEDRasterApp (verbatim from the old
// monolithic app.js), attached to the prototype via the carrier class.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, clientLogLastAction, isSingleLineField } from './helpers.js';

// Two values parsed from JSON hold the same figures, whatever order their
// keys come in (an array's order counts).
function sameJsonValue(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (!sameJsonValue(a[i], b[i])) return false;
        return true;
    }
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    for (const k of ka) {
        if (!Object.prototype.hasOwnProperty.call(b, k) || !sameJsonValue(a[k], b[k])) return false;
    }
    return true;
}

// The server's answer `got` to a request made when a value was `was`, with
// what the page changed since (`now`) kept: a list of records with ids record
// by record, a record key by key, anything else whole. Only what the page did
// not touch is the server's, and a record either side took out stays out.
function mergeNewer(was, now, got) {
    if (sameJsonValue(was, now)) return got;
    if (sameJsonValue(was, got)) return now;
    const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    if (plain(now) && plain(got)) {
        const old = plain(was) ? was : {};
        const out = {};
        new Set([...Object.keys(got), ...Object.keys(now)]).forEach(k => {
            const v = mergeNewer(old[k], now[k], got[k]);
            if (v !== undefined) out[k] = v;
        });
        return out;
    }
    const records = (v) => Array.isArray(v) && v.every(x => plain(x) && x.id !== undefined);
    if (records(was) && records(now) && records(got)) {
        const byId = (list) => new Map(list.map(x => [x.id, x]));
        const w = byId(was), n = byId(now), g = byId(got);
        const ids = got.map(x => x.id).filter(id => n.has(id) || !w.has(id))
            .concat(now.map(x => x.id).filter(id => !g.has(id) && !w.has(id)));
        if (!sameJsonValue(was.map(x => x.id), now.map(x => x.id))) {
            const at = (id) => (n.has(id) ? now.findIndex(x => x.id === id) : now.length);
            ids.sort((a, b) => at(a) - at(b));
        }
        return ids.map(id => mergeNewer(w.get(id), n.get(id), g.get(id)));
    }
    return now;
}

// Per-screen settings that change only what the canvas draws - labels,
// tags, borders - and nothing the tray, the Power and Data figures or the
// naming read (each one searched for, 2026-12-19). An undo step that
// changed nothing else leaves the tray as it was drawn
// (_stepOnlyChangedDisplay, app-naming _rebuildAfterGesture).
const DISPLAY_ONLY_LAYER_KEYS = new Set([
    'show_panel_borders', 'showLabelName', 'showLabelSizePx', 'showLabelSizeM',
    'showLabelSizeFt', 'showLabelInfo', 'showLabelWeight', 'useFractionalInches',
    'showDataFlowPortInfo', 'showDataFlowPortLoad', 'showDataCableTags',
    'showPowerCircuitInfo', 'showPowerNferTags', 'showPowerCircuitAmps', 'showPowerCableTags',
]);

// Two snapshots of the show hold the same figures apart from the display
// settings above.
function sameApartFromDisplay(a, b) {
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
        if (k === 'layers') continue;
        if (!sameJsonValue(a[k], b[k])) return false;
    }
    const la = Array.isArray(a.layers) ? a.layers : null;
    const lb = Array.isArray(b.layers) ? b.layers : null;
    if (!la || !lb) return sameJsonValue(a.layers, b.layers);
    if (la.length !== lb.length) return false;
    for (let i = 0; i < la.length; i++) {
        const x = la[i], y = lb[i];
        if (!x || !y || typeof x !== 'object' || typeof y !== 'object') {
            if (!sameJsonValue(x, y)) return false;
            continue;
        }
        const lk = new Set([...Object.keys(x), ...Object.keys(y)]);
        for (const k of lk) {
            if (DISPLAY_ONLY_LAYER_KEYS.has(k)) continue;
            if (!sameJsonValue(x[k], y[k])) return false;
        }
    }
    return true;
}

class _History {
    // ===== HISTORY SYSTEM =====
    // An 'Initial State' history is the project as it was loaded, opened
    // or made new: nothing unsaved (app-project-io markProjectClean). A
    // guide's 'Tutorial' and 'Recovered' are not: the recovered project
    // was never saved as it stands.
    resetHistory(initialAction = 'Initial State') {
        // Every project load and new project comes through here: the 3D
        // view takes the opened project's saved camera when this moves
        // (app-stage3d.js _s3dAdoptViewState).
        this._projectEpoch = (this._projectEpoch || 0) + 1;
        // a group change or a delete still on its way was of the show going away
        this._groupOut = null;
        this._deleteStep = undefined;
        // A held number's step so far belonged to the history going away;
        // the hold goes on, and what it changes from here is a step of the
        // new one (_wireNumberHold).
        if (this._numberHold) { this._numberHold.action = null; this._numberHold.json = null; }
        this.history = [];
        this.historyIndex = -1;
        // A new project's numbers are what it prints as opened: the commit
        // in saveState below takes them as the baseline and writes nothing
        // (app-naming _commitMultiNumbers).
        this._multiBaseline = null;
        this._multiHoldsDirty = false;
        if (typeof this._qpProjectChanged === 'function') this._qpProjectChanged();
        this.saveState(initialAction);
        if (initialAction === 'Initial State' && typeof this.markProjectClean === 'function') {
            this.markProjectClean();
        }
        sendClientLog('history_reset', { action: initialAction });
    }
    
    // Snapshot serializer: leading-underscore keys are runtime caches by
    // convention (the preset serializer skips them, file load deletes them),
    // and they have no business in an undo entry. This is not only hygiene:
    // the power render caches per-frame data on the layers, and one of those
    // caches held references back into project.layers - which made the whole
    // project CIRCULAR, so the plain JSON.stringify here THREW on every edit
    // made after a grouped wall rendered in Power view. History silently
    // stopped recording, and Ctrl+Z then restored whatever stale entry was
    // last - which is how a power edit "undid" the user's screen groups.
    // The cache itself now stores ids (canvas.js _powerOwnerIdRows), but the
    // snapshot must stay immune to the next cache someone parks on a layer.
    _snapshotReplacer(key, value) {
        return (typeof key === 'string' && key.length > 1 && key.charAt(0) === '_')
            ? undefined : value;
    }

    // True when undo step i changed only display settings since step i - 1
    // (DISPLAY_ONLY_LAYER_KEYS), the open circuit redraw it holds included.
    _stepOnlyChangedDisplay(i) {
        const step = this.history[i], prev = this.history[i - 1];
        if (!step || !prev) return false;
        return sameJsonValue(step.redo || null, prev.redo || null)
            && sameApartFromDisplay(prev.project, step.project);
    }

    // The show's binder logo (project.binder.logo, app-binder.js) rides
    // every snapshot. A parse makes a new string each time, so fifty
    // entries of an unchanged logo held fifty copies of it; this points
    // `into`'s logo at `from`'s when the two are equal, so they share one
    // (strings are immutable: sharing is safe).
    _shareBinderLogo(into, from) {
        const a = into && into.binder, b = from && from.binder;
        if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return;
        if (typeof a.logo === 'string' && a.logo.length > 256 && a.logo === b.logo) a.logo = b.logo;
    }

    // The name a screen save goes to the server's log under (_putLayer's
    // X-LRD-Action): the undo step being made, else the field or button
    // the person last touched, when either is under 1.5 s old.
    _noteLogAction(action) {
        if (action && action !== 'Update Layers') this._logAction = { what: String(action), at: Date.now() };
    }

    _putLogLabel() {
        const a = this._logAction;
        if (a && Date.now() - a.at <= 1500) return a.what;
        return clientLogLastAction(1500);
    }

    // What an undo or redo put back, for its log line: the screens it
    // changed and their fields, screens it brought back or took away, and
    // the show-level fields. Names only, never values.
    _historyStepDiff(before, after) {
        const out = { layers: [], added: [], removed: [], project: [] };
        try {
            const str = (v) => JSON.stringify(v === undefined ? null : v);
            const was = new Map(((before && before.layers) || []).map(l => [l.id, l]));
            const now = new Map(((after && after.layers) || []).map(l => [l.id, l]));
            for (const [id, l] of now) {
                const o = was.get(id);
                if (!o) { out.added.push(id); continue; }
                const keys = [...new Set([...Object.keys(o), ...Object.keys(l)])]
                    .filter(k => str(o[k]) !== str(l[k]));
                if (keys.length) out.layers.push({ id, name: l.name, keys: keys.slice(0, 8), n: keys.length });
            }
            for (const id of was.keys()) if (!now.has(id)) out.removed.push(id);
            const top = [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])]
                .filter(k => k !== 'layers' && k !== 'idmField' && k !== 'idmHighlight');
            out.project = top.filter(k => str((before || {})[k]) !== str((after || {})[k])).slice(0, 8);
            out.layers = out.layers.slice(0, 12);
        } catch (e) { /* the log line goes without it */ }
        return out;
    }

    // The Fiber Plan's Auto patch, on or off, and the signal it patches
    // with (project.fiberPlan.autoPatch) are a setting, not an edit
    // (routes_project put_fiber_plan, like the IDM Locator's field): an
    // Undo or a Redo puts back the show's edits and leaves it as it is
    // now, whatever the step's copy of the show held. `_autoPatchNow` the
    // one in force (null for none); `_keepAutoPatch` puts it on the
    // restored project.
    _autoPatchNow() {
        const plan = this.project && this.project.fiberPlan;
        return plan && plan.autoPatch ? JSON.parse(JSON.stringify(plan.autoPatch)) : null;
    }

    _keepAutoPatch(now) {
        const plan = this.project && this.project.fiberPlan;
        if (!this.project || (!now && !(plan && 'autoPatch' in plan))) return;
        const next = { ...(plan && typeof plan === 'object' ? plan : {}) };
        if (now) next.autoPatch = now; else delete next.autoPatch;
        this.project.fiberPlan = next;
    }

    saveState(action) {
        this._noteLogAction(action);
        // v0.10.7.2: history isn't allocated until resetHistory() runs, which is
        // after setupEventListeners(). Guard against any save that fires before
        // then (e.g. a debounced picker commit flushing during setup) rather than
        // throwing on this.history.length and aborting the caller mid-setup.
        if (!Array.isArray(this.history)) return;
        // A layer edit the canvas guard just refused put the screens back;
        // the caller's own step in the same task has nothing to record
        // (app-port-assignment _canvasGuardEdit).
        if (this._canvasRefusedEdit) return;
        // A number spinner held down (or a slider dragged) is one step,
        // taken when it is let go (_wireNumberHold).
        if (this._numberHoldTakes(action)) return;
        // Any other step made during a hold lands after the hold's ticks so
        // far, as their own step: this one carries none of them.
        if (this._numberHold && this._numberHold.action) this._numberHoldCheckpoint();
        // v0.10.5: a debounced snapshot still waiting to fire must land BEFORE
        // this one, or history ends up out of order (and the pending timer
        // would later snapshot a state that already includes this action).
        this._flushPendingSaveState();

        // A cleared circuit drawn or emptied again by any path takes or
        // gives back its held place on its multi (app-clear-runs.js), in
        // this same entry.
        if (typeof this._clearedNormalize === 'function') {
            try {
                this._clearedNormalize();
            } catch (e) {
                sendClientLog('cleared_normalize_failed', { action, error: String(e && e.message || e) });
            }
        }

        // A change that re-planned a screen's circuits unplugs its multis
        // (owner, 2026-12-01), before their numbers are committed, so the
        // clear is in this same entry (app-replan-multis.js).
        if (typeof this._replanClearMultis === 'function') {
            try {
                this._replanClearMultis(action);
            } catch (e) {
                sendClientLog('replan_clear_failed', { action, error: String(e && e.message || e) });
            }
        }

        // Multi numbers do not shift (ruling 2026-10-16): whatever this
        // action would have renumbered is held in the distros' stores
        // before the entry is taken, so undo, redo and save carry it.
        if (typeof this._commitMultiNumbers === 'function') {
            try {
                this._commitMultiNumbers();
            } catch (e) {
                sendClientLog('multi_numbers_commit_failed', { action, error: String(e && e.message || e) });
            }
        }
        // A powered breakout box follows its panel (owner, 2026-11-19): a
        // change that renumbered or took away its circuit moves the box to
        // its panel's circuit now, or leaves it with no power, in this
        // same entry (app-box-power.js _boxPowerFollowPanels).
        if (typeof this._boxPowerFollowPanels === 'function') {
            try {
                this._boxPowerFollowPanels();
            } catch (e) {
                sendClientLog('box_power_follow_failed', { action, error: String(e && e.message || e) });
            }
        }
        // A mirror screen's data map is its source's (2026-10-30): copied
        // onto it before the entry is taken, so undo, redo and save carry
        // the map the canvas draws (app-mirror-screens.js).
        if (typeof this._syncMirrorScreens === 'function') {
            try {
                this._syncMirrorScreens();
            } catch (e) {
                sendClientLog('mirror_sync_failed', { action, error: String(e && e.message || e) });
            }
        }

        // A footer that came or went on a screen already placed in 3D lifts
        // or drops its panels 6 in (app-stage3d.js _s3dFollowFooters), by
        // whatever edit made it: bars, a group made or broken, a screen
        // moved into or out of line with a grouped neighbor, a neighbor
        // shown or hidden. updateLayers has already moved and sent the
        // screens its own edit lifted; any other is moved here, before the
        // entry is taken so the lift undoes with the edit, and sent.
        if (typeof this._s3dFollowFooters === 'function') {
            try {
                const moved = this._s3dFollowFooters();
                if (moved.length && typeof this._putLayer === 'function') {
                    moved.forEach(l => this._putLayer(l.id, { stage3d: l.stage3d }));
                }
            } catch (e) {
                sendClientLog('stage3d_footer_follow_failed', { action, error: String(e && e.message || e) });
            }
        }

        this._takeStep(action, JSON.stringify(this.project, this._snapshotReplacer));
        // The circuits the entry now in force holds, for the next change to
        // be compared with (app-replan-multis.js).
        if (typeof this._replanRecord === 'function') {
            try {
                this._replanRecord();
            } catch (e) {
                sendClientLog('replan_record_failed', { action, error: String(e && e.message || e) });
            }
        }
    }

    // The entry for `action`, from the project serialized as `json`
    // (saveState's own, or a held number's tick, _numberHoldCheckpoint).
    _takeStep(action, json) {
        // Undo audit: an action that changed nothing must not grow a step.
        // Several commit handlers snapshot unconditionally (blurring an
        // untouched field fires 'Update Properties', a locked selection skips
        // its own writes), and each no-op entry makes one Ctrl+Z that visibly
        // does nothing - and shifts a real step off the front once history is
        // full. Comparing serialized forms is exact: both sides went through
        // the same stringify with the same replacer. The same figures in
        // another key order are the same show too: a screen read back from
        // the server (its keys sorted) and the same screen rebuilt in the
        // page read alike, and a refused edit on a locked screen used to
        // leave an empty 'Update Properties' step on that alone (QA
        // 2026-12-03). Only a string of the very same length can be that.
        const current = this.history[this.historyIndex];
        let snapshot = null;
        if (current) {
            const was = JSON.stringify(current.project);
            let same = was === json;
            if (!same && was.length === json.length) {
                snapshot = JSON.parse(json);
                same = sameJsonValue(current.project, snapshot);
            }
            if (same) {
                sendClientLog('save_state_skipped_noop', {
                    action, historyIndex: this.historyIndex,
                });
                return;
            }
        }

        // Save current project state
        if (!snapshot) snapshot = JSON.parse(json);
        // The show's binder logo (a data URL up to a few hundred KB) is
        // one string shared by every entry that holds the same logo, not
        // a fresh copy per entry (_shareBinderLogo).
        this._shareBinderLogo(snapshot, current ? current.project : this.project);
        const state = {
            action: action,
            project: snapshot,
            timestamp: Date.now(),
            // A circuit redraw open as this entry is taken: the project reads
            // right only with its hold (app-run-overrides _powerRedrawRecord).
            redraw: typeof this._powerRedrawRecord === 'function' ? this._powerRedrawRecord() : null,
            // The Hue slider as this entry leaves it (app-quick-palettes).
            quickPalette: typeof this._qpHistoryRecord === 'function' ? this._qpHistoryRecord() : null
        };


        // Remove any future states if we're not at the end
        if (this.historyIndex < this.history.length - 1) {
            this.history = this.history.slice(0, this.historyIndex + 1);
        }
        
        // Add new state
        this.history.push(state);
        
        // Limit history size
        if (this.history.length > this.maxHistory) {
            this.history.shift();
        } else {
            this.historyIndex++;
        }
        sendClientLog('save_state', {
            action,
            historyIndex: this.historyIndex,
            historyLength: this.history.length,
            layers: this.project.layers ? this.project.layers.length : 0,
            tab: window.canvasRenderer ? window.canvasRenderer.viewMode : '?',
            selectedLayers: this.selectedLayerIds ? [...this.selectedLayerIds] : [],
            currentLayerId: this.currentLayer ? this.currentLayer.id : null
        });
        // The server keeps "unsaved" across a reload (app-project-io).
        if (typeof this._noteUnsavedState === 'function') this._noteUnsavedState();
    }

    /**
     * Coalesce a continuous stream of edits (dragging a slider, typing in a
     * text field) into ONE undo step.
     *
     * `key` identifies what is being edited. When it changes, the pending
     * snapshot is flushed first so switching controls always starts a new undo
     * step instead of folding both edits together. Discrete, committed edits
     * should call saveState() directly rather than coming through here.
     */
    debouncedSaveState(action, delay = 500, key = null) {
        // A held number's own step waits for its release (_wireNumberHold).
        this._noteLogAction(action);
        if (this._numberHoldTakes(action)) return;
        const k = key || action;
        if (this._saveStateTimer && this._pendingSaveKey !== k) {
            this._flushPendingSaveState();
        }
        this._pendingSaveAction = action;
        this._pendingSaveKey = k;
        if (this._saveStateTimer) clearTimeout(this._saveStateTimer);
        this._saveStateTimer = setTimeout(() => {
            this._saveStateTimer = null;
            const pending = this._pendingSaveAction || action;
            this._pendingSaveAction = null;
            this._pendingSaveKey = null;
            this.saveState(pending);
        }, delay);
    }

    /**
     * Commit a pending debounced snapshot immediately. Clearing the timer
     * first keeps saveState()'s own flush call from recursing.
     */
    _flushPendingSaveState() {
        // A group change the server has not answered was made before
        // whatever comes now: its step is taken first (app-screen-groups).
        if (this._groupOut) this._takeGroupStep();
        this._takeDeleteStep();
        if (!this._saveStateTimer) return;
        clearTimeout(this._saveStateTimer);
        this._saveStateTimer = null;
        const pending = this._pendingSaveAction;
        this._pendingSaveAction = null;
        this._pendingSaveKey = null;
        if (pending) this.saveState(pending);
    }

    // The step of a delete the server has answered (`_deleteStep`, the show
    // without the screen) and whose last read is still on its way, taken
    // before the step of an edit made meanwhile. null: taken.
    _takeDeleteStep() {
        const json = this._deleteStep;
        if (!json) return;
        this._deleteStep = null;
        this._takeStep('Delete Layer', json);
    }

    // ONE STEP PER HELD NUMBER (owner, 2026-11-18). Holding a number
    // field's spinner, holding an arrow key in one, or dragging a slider
    // changes the value on every tick, and where the browser fires a
    // change per tick (the Mac app does) every tick's handler took a step:
    // thirty steps for one hold. Like a canvas drag, the whole hold is one
    // step now, from the value it started at to the one it ended on. The
    // canvas and the saves still follow every tick; only the history
    // waits. A separate click is its own hold, so its own step, and a
    // typed value committed with Enter never starts one.
    //
    // A hold starts on a trusted press of the field (or an arrow key in
    // it). It holds back only the steps the field's own input and change
    // handlers ask for, while those events are dispatched: anything else
    // (another field's commit on the blur the press causes, a late step of
    // an earlier action, a show opened on another page) keeps its own
    // step. It ends a task after the release, so a change the browser
    // fires with the release is still in it; a release the page never saw
    // (let go outside the window) ends it on the next move with no button
    // down, or on the window losing focus.
    _wireNumberHold() {
        if (this._numberHoldWired) return;
        this._numberHoldWired = true;
        // A field marked data-own-undo takes its own steps and is left alone:
        // the palette Hue slider makes a run of arrow taps one step however
        // slowly they come (app-quick-palettes.js), which a hold per tap
        // would split.
        const held = (el) => el && el.tagName === 'INPUT'
            && (el.type === 'number' || el.type === 'range') && !el.disabled && !el.readOnly
            && !el.hasAttribute('data-own-undo');
        const KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown']);
        const start = (field, how, key) => {
            if (this._numberHold) return;
            // An edit still waiting to be recorded is its own step.
            this._flushPendingSaveState();
            this._numberHold = { field, how, key, action: null, json: null, ticks: 0, dispatching: 0, releasing: false };
        };
        const release = () => {
            const h = this._numberHold;
            if (!h || h.releasing) return;
            h.releasing = true;
            setTimeout(() => {
                if (this._numberHold === h) this._endNumberHold();
            }, 0);
        };
        document.addEventListener('pointerdown', (e) => {
            if (!e.isTrusted || e.button !== 0 || !held(e.target)) return;
            start(e.target, 'pointer');
        }, true);
        const pointerLetGo = () => {
            if (this._numberHold && this._numberHold.how === 'pointer') release();
        };
        window.addEventListener('pointerup', pointerLetGo, true);
        window.addEventListener('pointercancel', pointerLetGo, true);
        window.addEventListener('pointermove', (e) => {
            if (e.buttons === 0) pointerLetGo();
        }, true);
        document.addEventListener('keydown', (e) => {
            if (!e.isTrusted || !KEYS.has(e.key) || !held(e.target)) return;
            start(e.target, 'key', e.key);
        }, true);
        window.addEventListener('keyup', (e) => {
            const h = this._numberHold;
            if (h && h.how === 'key' && e.key === h.key) release();
        }, true);
        window.addEventListener('blur', () => release());
        // The held field's own input / change, from the first listener
        // (window, capture) to the last (window, bubble). A handler that
        // stops the event short of the bubble is caught by the timeout.
        const enter = (e) => {
            const h = this._numberHold;
            if (!h || e.target !== h.field) return;
            h.dispatching += 1;
            setTimeout(() => { h.dispatching = 0; }, 0);
        };
        const leave = (e) => {
            const h = this._numberHold;
            if (h && e.target === h.field && h.dispatching > 0) h.dispatching -= 1;
        };
        ['input', 'change'].forEach((type) => {
            window.addEventListener(type, enter, true);
            window.addEventListener(type, leave, false);
        });
    }

    // saveState and debouncedSaveState ask: is this step the held field's?
    // Then it is kept for the hold's end (the newest label wins) and not
    // taken now.
    _numberHoldTakes(action) {
        const h = this._numberHold;
        if (!h || !h.dispatching) return false;
        h.action = action;
        h.ticks += 1;
        // The show as this tick left it: a step made before the release
        // (another action's, an undo) takes the hold's ticks so far from
        // here, never from a project that already carries its own change.
        h.json = JSON.stringify(this.project, this._snapshotReplacer);
        return true;
    }

    // The hold's step so far, taken now; the hold goes on, and what it
    // changes from here is its next step. Undo and redo take it first, so
    // they step over it whole, and so does another page's change, so its
    // step carries none of this page's ticks.
    _numberHoldCheckpoint() {
        const h = this._numberHold;
        if (!h || !h.action) return;
        const action = h.action;
        h.action = null;
        sendClientLog('number_hold_step', {
            field: h.field.id || h.field.getAttribute('data-lrd-field') || '',
            action, ticks: h.ticks, how: h.how, partial: true,
        });
        h.ticks = 0;
        const json = h.json;
        h.json = null;
        if (json) this._takeStep(action, json);
        else this.saveState(action);
    }

    // The hold is over: its one step, if anything changed.
    _endNumberHold() {
        const h = this._numberHold;
        if (!h) return;
        this._numberHold = null;
        if (!h.action) return;
        sendClientLog('number_hold_step', {
            field: h.field.id || h.field.getAttribute('data-lrd-field') || '', action: h.action, ticks: h.ticks, how: h.how,
        });
        this.saveState(h.action);
    }

    undo() {
        // A field typed in and not yet committed commits first, so Ctrl+Z
        // steps back over that edit like any other (see below).
        this._commitFieldBeingTyped();
        // A delete still landing has not taken its step yet: the screen is
        // gone from the page as soon as the server answers the DELETE, and
        // its 'Delete Layer' entry is taken only once the project read that
        // follows comes back. An undo in that gap stepped back over the edit
        // before the delete (or did nothing), and the delete's entry then
        // cut the redo off. Held, it plays once the delete has its step
        // (1.7.0 CI, caught on a Linux runner with the page's log). An edit
        // the server is still answering (_processorRequest) is the same
        // gap: its step is taken when the reply lands, so an undo before
        // then stepped over the edit before it, and the reply then took
        // its step on top of the undo.
        if (this._holdHistoryKey('undo')) return;
        // A guide running on another page holds the show (routes_project).
        if (typeof this._refuseWhileGuideElsewhere === 'function' && this._refuseWhileGuideElsewhere('undo')) return;
        // Land any in-flight debounced snapshot first, so Ctrl+Z steps back
        // over the edit the user just made instead of skipping past it (and
        // so the timer can't overwrite the restored state a moment later).
        // A held number's step so far is taken first: Ctrl+Z steps over
        // it whole, and the hold goes on as one step of its own.
        this._numberHoldCheckpoint();
        this._flushPendingSaveState();

        if (this.historyIndex > 0) {
            this.historyIndex--;
            const state = this.history[this.historyIndex];
            
            
            // The IDM Locator's field color and live highlight are view
            // state, never an undo step (app-idm-locator.js): the restored
            // project keeps the ones on screen now, whatever the snapshot
            // held. So does the Fiber Plan's Auto patch (_keepAutoPatch).
            // And the show's code, on paper by now (app-fiber-code.js).
            const idmField = this.project ? this.project.idmField : undefined;
            const idmHighlight = this.project ? this.project.idmHighlight : undefined;
            const showCode = this.project ? this.project.showCode : undefined;
            const autoPatch = this._autoPatchNow();
            const undone = this._historyStepDiff(this.project, state.project);
            this.project = JSON.parse(JSON.stringify(state.project));
            this._shareBinderLogo(this.project, state.project);
            if (idmField !== undefined) this.project.idmField = JSON.parse(JSON.stringify(idmField));
            if (idmHighlight !== undefined) this.project.idmHighlight = JSON.parse(JSON.stringify(idmHighlight));
            if (showCode) this.project.showCode = showCode;
            this._keepAutoPatch(autoPatch);
            this.dedupeProjectLayers('undo_restore');
            // The restored entry's numbers are the ones in force now.
            if (typeof this._resetMultiBaseline === 'function') this._resetMultiBaseline();
            // ...and its circuits are the ones a re-plan is compared with.
            if (typeof this._replanAdopt === 'function') this._replanAdopt();
            // The step undone is the one after the entry put back.
            const undoneStep = this.history[this.historyIndex + 1];
            sendClientLog('undo', {
                action: undoneStep ? undoneStep.action : state.action,
                restored: state.action,
                historyIndex: this.historyIndex,
                historyLength: this.history.length,
                layers: this.project.layers ? this.project.layers.length : 0,
                changed: undone
            });
            
            this._reconcileSelectionAfterRestore();
            this._activeCanvasFollowsSelection(state);
            // The circuit redraw this entry had open comes back with it, and
            // one it did not have closes (app-run-overrides).
            if (typeof this._restorePowerRedraw === 'function') this._restorePowerRedraw(state.redraw);
            // The Hue slider stays true of the colors put back, and Quick
            // Palettes shows the eight on show before the undone step.
            if (typeof this._qpRestoreHistory === 'function') {
                const undoneQp = undoneStep ? undoneStep.quickPalette : null;
                this._qpRestoreHistory(state.quickPalette, undoneQp ? undoneQp.before : null);
            }
            // The tray is drawn once, below (_refreshPowerPanelsAfterRestore):
            // every rebuild the restore asks for, its PUT's answer's too, is
            // counted from before that draw (app-naming _rebuildAfterGesture).
            const dockAt = this._dockDraws || 0;
            this._askRebuildsFrom(dockAt, () => {
                // Both, not just the data side. loadLayerToInputs() below happens
                // to refresh the power one too, so this was only exposed on its
                // early-return paths - but an undo in Power view has no business
                // depending on that.
                this.updateCustomFlowUI();
                this.updateCustomPowerUI();
                // The restored project can name different distros, multis and
                // splitter groups entirely, so the label ladder's tail cache and
                // the three power hosts all restate from the restored state -
                // the same set every distro/soca edit refreshes on its way in.
                this._refreshPowerPanelsAfterRestore();
                // v0.10.7.2: updateUI() re-renders the canvas but does NOT reload the
                // Screen Info fields or the toolbar Raster inputs, so without this an
                // undo/redo reverts the geometry while the sidebar keeps showing the
                // pre-undo numbers (panel size / columns / rows / raster) - the value
                // and the actual size disagree. Refresh them from the restored state,
                // exactly as deleteCurrentLayer already does for the same reason.
                if (typeof this.loadLayerToInputs === 'function') {
                    try { this.loadLayerToInputs(); } catch (_) {}
                }
                if (typeof this.syncRasterFromProject === 'function') {
                    try { this.syncRasterFromProject(); } catch (_) {}
                }

                // The IDM Locator's panel says what the restored project holds
                // now: a highlighted module the undo took away is not named.
                if (typeof this._idmFollowProject === 'function') this._idmFollowProject();
            });

            // Sync the restored state to the backend - AFTER any layer PUT
            // still in flight has settled. The server is threaded, so a
            // drag's commit PUT racing past this one would re-write the
            // dragged offsets over the restored project server-side, and the
            // funnel's response would faithfully hand the un-undone drag
            // back for adoption. See _syncRestoredProject.
            this._syncRestoredProject(state, 'Undo', { dockAt });
            if (typeof this._noteUnsavedState === 'function') this._noteUnsavedState();
            // Show Paperwork, open over the app, shows the page order put back
            if (typeof this._paperworkAfterHistory === 'function') this._paperworkAfterHistory();
        } else {
        }
    }

    // The restore PUT both undo() and redo() make, sequenced behind the
    // in-flight layer PUTs updateLayers/updateLayer registered.
    // `keepPristine` (the guide's exit and recovery, quickstart
    // restoreProject): the world being put back is the user's own, taken
    // before the guide touched anything; when that snapshot is still
    // pristine the PUT says `keep_pristine` and the server keeps the flag
    // the snapshot carries instead of ending it (restore_project). Undo
    // and redo never pass it: an undone edit is still an edit.
    _syncRestoredProject(entry, label, { keepPristine = false, dockAt = null } = {}) {
        // And behind every write of a screen still on its way, not only the
        // tracked batches: a rename, the eye or the lock (a bare _putLayer)
        // landing after this PUT put its screen back as it was before.
        const inflight = [...(this._inflightLayerPuts || [])]
            .concat([...((this._layerPutChains && this._layerPutChains.values()) || [])]
                .map(p => Promise.resolve(p).catch(() => {})));
        // Every one of those is older than the show put back here, and so
        // is its echo, which can still land after this PUT's answer: it is
        // dropped (app-core _noteShowReplaced). Leaving a guide put the
        // guide's last colors back on the person's show that way.
        if (typeof this._noteShowReplaced === 'function') this._noteShowReplaced();
        // And behind the pull sheet's POST queue (app-pull-list.js): a
        // cable-unit or edits POST still in flight carries the state being
        // undone, and landing after this PUT it would put it back.
        const sheet = typeof this._pullSheetStateSettled === 'function'
            ? this._pullSheetStateSettled() : null;
        if (sheet) inflight.push(sheet);
        const restoresPristine = keepPristine === true
            && !!this.project && this.project.is_pristine === true;
        // While this restore is on its way to the server, layer_updated
        // broadcasts describe the pre-restore server state (usually the very
        // edit being undone) - app-core's socket handler drops them while
        // this counter is up, and the adopted response below reconciles.
        this._restorePutPending = (this._restorePutPending || 0) + 1;
        const done = () => {
            this._restorePutPending = Math.max(0, (this._restorePutPending || 1) - 1);
        };
        // Why the project is replaced, for the other pages that follow it
        // (app-core _onProjectReplaced): an undo or redo stays on the show,
        // a guide's step or its end does not.
        const reason = label === 'Undo' ? 'undo' : label === 'Redo' ? 'redo'
            : (label === 'Tutorial Exit' || label === 'Tour Recovery') ? 'guide_end'
                : /^(Tutorial|Tour)/.test(label) ? 'guide' : 'restore';
        // Another page's replace taken in while this one was out: its
        // answer describes a project the page no longer shows.
        const replacesAtSend = this._foreignReplaces || 0;
        const stale = () => (this._foreignReplaces || 0) !== replacesAtSend;
        // Taken in before this one went: the project it would send is the
        // other page's, and nothing of this page's is left to put back.
        const send = () => stale()
            ? (done(), sendClientLog('restore_dropped_after_other_page', { label }), Promise.resolve())
            : fetch(`/api/project?${this._replaceQuery(reason)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            // Serialized at send time: this.project is exactly the restored
            // snapshot (nothing else mutates it between the restore and the
            // settle - a NEW user edit would snapshot and re-PUT itself).
            // The marker is a request field, never stored (the server pops
            // it) and never on this.project.
            body: JSON.stringify(restoresPristine
                ? { ...this.project, keep_pristine: true } : this.project)
        })
            .then(response => response.json())
            .then(repaired => {
                done();
                if (stale()) {
                    sendClientLog('restore_answer_after_other_page', { label });
                    return;
                }
                // An undo's or redo's tray was drawn when it was made, and a
                // repair taken in here draws it again: the refresh below asks
                // for nothing new (app-naming _rebuildAfterGesture).
                const refresh = () => {
                    this._adoptRestoredProjectRepair(entry, repaired);
                    this.updateUI();
                };
                if (dockAt != null && typeof this._askRebuildsFrom === 'function') this._askRebuildsFrom(dockAt, refresh);
                else refresh();
            })
            .catch(error => {
                done();
                console.error(label + ' backend sync failed:', error);
            });
        // refreshProcessors waits on these and drops a read that was asked
        // before one began.
        this._restoreSeq = (this._restoreSeq || 0) + 1;
        const landed = inflight.length === 0 ? send() : Promise.all(inflight).then(send, send);
        const puts = this._restorePutsInFlight || (this._restorePutsInFlight = new Set());
        puts.add(landed);
        const drop = () => puts.delete(landed);
        landed.then(drop, drop);
        return landed;
    }

    // The PUT above is not a pure store: restore_project re-derives panel
    // geometry, enforces group integrity, re-stocks a boxless SX40's default
    // boxes and re-seeds the id counters - and returns the repaired body.
    // Throwing that body away (as undo/redo did before this) let this.project
    // silently diverge from the server's truth: the next refreshProcessors()
    // adopted the healed tree with no snapshot, and every repeat of the same
    // undo re-healed from scratch, minting fresh box ids each pass.
    // _commitGroupChange already adopts its repaired response for exactly this
    // reason; this is the same move for the restore funnel. The history entry
    // is rewritten too, so restoring it again round-trips to itself and the
    // walk stays deterministic.
    // Order-insensitive serialization for "did the funnel actually change
    // anything": Flask's jsonify sorts object keys, the client's stringify
    // keeps insertion order, so a plain string compare of the two calls every
    // response a repair and adoption would churn on every undo. Underscore
    // caches are dropped here for the same reason _snapshotReplacer drops
    // them from snapshots.
    _canonicalJson(value) {
        const walk = (v) => {
            if (Array.isArray(v)) return '[' + v.map(walk).join(',') + ']';
            if (v && typeof v === 'object') {
                const keys = Object.keys(v).filter(k =>
                    !(k.length > 1 && k.charAt(0) === '_')
                    && v[k] !== undefined).sort();
                return '{' + keys.map(k =>
                    JSON.stringify(k) + ':' + walk(v[k])).join(',') + '}';
            }
            return JSON.stringify(v) === undefined ? 'null' : JSON.stringify(v);
        };
        return walk(value);
    }

    _sameJson(a, b) {
        return sameJsonValue(a, b);
    }

    // The show as JSON, as a history entry holds it.
    _showJson() {
        return JSON.stringify(this.project, this._snapshotReplacer);
    }

    // The edits between two copies of the show (`was` to `now`) put on top
    // of `show`, as a show of its own that shares nothing with the three.
    // A screen is in a group when the group lists it, whatever an older
    // answer said of the screen.
    _mergeEdits(was, now, show) {
        const out = JSON.parse(JSON.stringify(mergeNewer(was, now, show), this._snapshotReplacer));
        const groupOf = new Map();
        (out.groups || []).forEach(g => (g.layer_ids || []).forEach(id => groupOf.set(id, g.id)));
        (out.layers || []).forEach(l => {
            if (groupOf.has(l.id)) l.group_id = groupOf.get(l.id);
            else if (l.group_id) l.group_id = null;
        });
        return out;
    }

    _adoptRestoredProjectRepair(entry, repaired) {
        if (!repaired || !Array.isArray(repaired.layers)) return;  // error body
        // Another undo/redo (or a new edit) moved the index while this PUT was
        // in flight - its own round-trip owns the client state now.
        if (this.history[this.historyIndex] !== entry) return;
        // A number held through the round trip changed the show after the
        // restore and has taken no step yet (its ticks wait for the release,
        // _wireNumberHold): the PUT carried those ticks, and taking the
        // answer into the entry would write them into the step undone to.
        if (this._numberHold && this._numberHold.action) return;
        // An edit sent behind this PUT has not been answered yet, so it has
        // no step: the server may have taken it in before it answered the
        // PUT, and its figures would be written into the step undone to,
        // which undoing the edit then goes back to (1.8.0 CI).
        if ((this._historyWritesOut || 0) > 0) return;
        // No repair -> no adoption. Canonical compare, or the server's sorted
        // key order alone would count as one.
        if (this._canonicalJson(repaired)
                === this._canonicalJson(entry.project)) return;
        const healed = JSON.stringify(repaired, this._snapshotReplacer);
        sendClientLog('restore_repair_adopted', {
            action: entry.action, historyIndex: this.historyIndex,
        });
        this.project = JSON.parse(healed);
        this.dedupeProjectLayers('restore_repair');
        entry.project = JSON.parse(healed);
        this._shareBinderLogo(entry.project, this.project);
        this._reconcileSelectionAfterRestore();
        this._refreshPowerPanelsAfterRestore();
        if (typeof this.loadLayerToInputs === 'function') {
            try { this.loadLayerToInputs(); } catch (_) {}
        }
        if (typeof this.syncRasterFromProject === 'function') {
            try { this.syncRasterFromProject(); } catch (_) {}
        }
    }

    // Re-point the selection at the project that was just swapped in.
    // Undo and redo used to re-resolve currentLayer from its OWN id and
    // leave selectedLayerIds alone. Undo back past a paste drops the pasted
    // layer, so currentLayer resolved to null while the selection kept the
    // id; redo then brought the layer back, but the `if (this.currentLayer)`
    // guard was false by then, so nothing re-pointed it. The app sat with
    // currentLayer null and a live selection, and the next view-tab click
    // threw inside loadLayerToInputs (2026-09-23). Now: ids that no longer
    // exist leave the selection, currentLayer follows its id when it can,
    // and otherwise falls back to the first selected layer that exists.
    _reconcileSelectionAfterRestore() {
        const layers = (this.project && Array.isArray(this.project.layers))
            ? this.project.layers : [];
        const byId = new Map(layers.map(l => [l.id, l]));
        if (this.selectedLayerIds instanceof Set) {
            for (const id of [...this.selectedLayerIds]) {
                if (!byId.has(id)) this.selectedLayerIds.delete(id);
            }
        } else {
            this.selectedLayerIds = new Set();
        }
        this.currentLayer = this.currentLayer
            ? (byId.get(this.currentLayer.id) || null) : null;
        if (!this.currentLayer && this.selectedLayerIds.size > 0) {
            const firstId = [...this.selectedLayerIds][0];
            this.currentLayer = byId.get(firstId) || null;
        }
        if (this.lastSelectedLayerId != null && !byId.has(this.lastSelectedLayerId)) {
            this.lastSelectedLayerId = this.currentLayer ? this.currentLayer.id : null;
        }
        if (this.selectionAnchorLayerId != null && !byId.has(this.selectionAnchorLayerId)) {
            this.selectionAnchorLayerId = this.currentLayer ? this.currentLayer.id : null;
        }
        // The restored project may have dropped or hidden screens the
        // cabinet selection named.
        if (typeof this._screenSelectionChanged === 'function') this._screenSelectionChanged();
    }

    // The active canvas is whichever one the selected screen sits on, however
    // the selection got there. A history entry holds the active canvas of the
    // moment it was taken, and selecting is not a step of its own: click B1 on
    // Canvas 2, change a figure, undo, and the entry from before the click put
    // the active canvas back on Canvas 1 with B1 still selected, so Raster read
    // the wrong canvas (1.6.0 QA, beta.6; owner: the raster size shows the
    // canvas of the screen you select). Called before the restore's PUT, which
    // carries it to the server. The entry takes it too, so the PUT's answer
    // does not read as a repair. Nothing selected: the entry's canvas stands.
    _activeCanvasFollowsSelection(entry) {
        const layer = this.currentLayer;
        if (!layer || !this.project) return;
        const canvases = Array.isArray(this.project.canvases) ? this.project.canvases : [];
        const r = window.canvasRenderer;
        const showView = !!(r && r.isShowLookView && r.isShowLookView());
        const id = (showView && layer.show_canvas_id) ? layer.show_canvas_id : layer.canvas_id;
        if (!id || id === this.project.active_canvas_id) return;
        if (!canvases.some(c => c.id === id)) return;
        this.project.active_canvas_id = id;
        if (entry && entry.project) entry.project.active_canvas_id = id;
    }

    // Undo/redo's half of the power feature's refresh discipline. Every write
    // to the distro list or a soca field drops _circuitTailCache and restates
    // the three hosts; a restore that swaps the whole project out from under
    // them has to do the same or the panels keep narrating the pre-undo state.
    //
    // refreshDistroPanel IS the tray render (app-power), so it is not run
    // here as well as renderHardwareDock: the tray was drawn twice in a row.
    _refreshPowerPanelsAfterRestore() {
        this._circuitTailCache = null;
        ['refreshSocaRuns', 'refreshSplitterPanel',
            'updatePowerLabelEditor', 'renderHardwareDock'].forEach(fn => {
            if (typeof this[fn] === 'function') {
                try { this[fn](); } catch (_) { /* host absent outside Power */ }
            }
        });
    }

    redo() {
        this._commitFieldBeingTyped();
        if (this._holdHistoryKey('redo')) return;
        if (typeof this._refuseWhileGuideElsewhere === 'function' && this._refuseWhileGuideElsewhere('redo')) return;
        this._numberHoldCheckpoint();
        this._flushPendingSaveState();

        if (this.historyIndex < this.history.length - 1) {
            this.historyIndex++;
            const state = this.history[this.historyIndex];
            
            
            // The IDM Locator's field color and live highlight are view
            // state, never an undo step (app-idm-locator.js): the restored
            // project keeps the ones on screen now, whatever the snapshot
            // held. So does the Fiber Plan's Auto patch (_keepAutoPatch).
            // And the show's code, on paper by now (app-fiber-code.js).
            const idmField = this.project ? this.project.idmField : undefined;
            const idmHighlight = this.project ? this.project.idmHighlight : undefined;
            const showCode = this.project ? this.project.showCode : undefined;
            const autoPatch = this._autoPatchNow();
            const redone = this._historyStepDiff(this.project, state.project);
            this.project = JSON.parse(JSON.stringify(state.project));
            this._shareBinderLogo(this.project, state.project);
            if (idmField !== undefined) this.project.idmField = JSON.parse(JSON.stringify(idmField));
            if (idmHighlight !== undefined) this.project.idmHighlight = JSON.parse(JSON.stringify(idmHighlight));
            if (showCode) this.project.showCode = showCode;
            this._keepAutoPatch(autoPatch);
            this.dedupeProjectLayers('redo_restore');
            if (typeof this._resetMultiBaseline === 'function') this._resetMultiBaseline();
            if (typeof this._replanAdopt === 'function') this._replanAdopt();
            sendClientLog('redo', {
                action: state.action,
                historyIndex: this.historyIndex,
                historyLength: this.history.length,
                layers: this.project.layers ? this.project.layers.length : 0,
                changed: redone
            });
            
            this._reconcileSelectionAfterRestore();
            this._activeCanvasFollowsSelection(state);
            // The circuit redraw this entry had open comes back with it, and
            // one it did not have closes (app-run-overrides).
            if (typeof this._restorePowerRedraw === 'function') this._restorePowerRedraw(state.redraw);
            // The Hue slider stays true of the colors put back, and Quick
            // Palettes shows the eight the redone step left on show.
            if (typeof this._qpRestoreHistory === 'function') {
                this._qpRestoreHistory(state.quickPalette, state.quickPalette ? state.quickPalette.build : null);
            }
            // Counted from before the restore's one tray draw, as on undo.
            const dockAt = this._dockDraws || 0;
            this._askRebuildsFrom(dockAt, () => {
                // Both, not just the data side. loadLayerToInputs() below happens
                // to refresh the power one too, so this was only exposed on its
                // early-return paths - but an undo in Power view has no business
                // depending on that.
                this.updateCustomFlowUI();
                this.updateCustomPowerUI();
                // Same restatement undo does - see _refreshPowerPanelsAfterRestore.
                this._refreshPowerPanelsAfterRestore();
                // v0.10.7.2: updateUI() re-renders the canvas but does NOT reload the
                // Screen Info fields or the toolbar Raster inputs, so without this an
                // undo/redo reverts the geometry while the sidebar keeps showing the
                // pre-undo numbers (panel size / columns / rows / raster) - the value
                // and the actual size disagree. Refresh them from the restored state,
                // exactly as deleteCurrentLayer already does for the same reason.
                if (typeof this.loadLayerToInputs === 'function') {
                    try { this.loadLayerToInputs(); } catch (_) {}
                }
                if (typeof this.syncRasterFromProject === 'function') {
                    try { this.syncRasterFromProject(); } catch (_) {}
                }
            
                // The IDM Locator's panel follows the restored project, as on undo.
                if (typeof this._idmFollowProject === 'function') this._idmFollowProject();
            });

            // Same sequenced sync-and-adopt as undo - see _syncRestoredProject.
            this._syncRestoredProject(state, 'Redo', { dockAt });
            if (typeof this._noteUnsavedState === 'function') this._noteUnsavedState();
            // Show Paperwork, open over the app, shows the page order put back
            if (typeof this._paperworkAfterHistory === 'function') this._paperworkAfterHistory();
        } else {
        }
    }
    
    // ===== DELETE LAYER =====
    
    deleteCurrentLayer() {
        // A Delete pressed while the last one is still landing is not
        // dropped: it is held and played once that delete is done, on the
        // screen it left selected - or, with one screen left, says the last
        // screen cannot be deleted. Dropped, two quick Deletes on two
        // screens removed one and said nothing (1.7.0 QA).
        if (this.deletionInProgress) {
            this._deletesQueued = (this._deletesQueued || 0) + 1;
            return;
        }
        if (!this.currentLayer) {
            return;
        }
        
        // Collect all selected layer IDs to delete
        const requested = this.selectedLayerIds && this.selectedLayerIds.size > 1
            ? [...this.selectedLayerIds]
            : [this.currentLayer.id];
        // A locked screen stays until it is unlocked (the owner's ruling,
        // 2026-10-16): Delete removes the unlocked screens of the selection
        // and names the locked ones; with nothing left to remove it is only
        // the error.
        const { ids: idsToDelete, locked } = typeof this._deletableLayerIds === 'function'
            ? this._deletableLayerIds(requested) : { ids: requested, locked: [] };
        if (locked.length) this._showLockedError(locked);
        if (idsToDelete.length === 0) return;
        
        // Don't delete if it would remove ALL layers
        if (idsToDelete.length >= this.project.layers.length) {
            // Keep at least one layer
            if (this.project.layers.length <= 1) {
                this._toast(_t('The last screen cannot be deleted.'), true);
                return;
            }
            idsToDelete.pop(); // Remove last one from delete list to keep it
        }
        
        this.deletionInProgress = true;
        // The 'Delete Layer' snapshot is taken AFTER the deletes land, at the
        // bottom of deleteNext(), not here. Taken here it held the project
        // WITH the screen still in it, so redo restored the screen instead of
        // removing it: Delete -> Ctrl+Z -> Ctrl+Shift+Z left the screen on
        // screen with no way to get the delete back except doing it again.
        // Snapshotting after the mutation is what every other action in the
        // app does, and it leaves the undo side untouched - one Ctrl+Z still
        // lands on the previous entry, which still holds the edit made before
        // the delete.

        // Find index of current layer for post-delete selection
        const currentIndex = this.project.layers.findIndex(l => l.id === this.currentLayer.id);
        // A pull-sheet edit on a row that goes with the screens goes too
        // (owner, 2026-10-17) - the rows as they print before the first
        // request, dropped once the last has landed and before the snapshot.
        const pullBefore = typeof this._pullLiveRowKeys === 'function'
            ? this._pullLiveRowKeys() : null;
        this.currentLayer = null;
        
        // Delete all selected layers sequentially. An edit made while they
        // land stays (_keepEditsSince); a screen the server took out (`gone`)
        // never comes back with it.
        const gone = [];
        const began = this._showAsSent();
        this._deleteStep = undefined;
        const deleteNext = (ids) => {
            const sent = this._showAsSent();
            if (ids.length === 0) {
                // All deletes done - refresh project
                fetch('/api/project')
                    .then(res => res.json())
                    .then(project => {
                        this.project = this._keepEditsSince(project, sent, gone);
                        this.dedupeProjectLayers('delete_layer');
                        
                        if (this.project.layers.length > 0) {
                            const newIndex = Math.min(currentIndex, this.project.layers.length - 1);
                            this.currentLayer = this.project.layers[newIndex];
                            this.selectedLayerIds = new Set([this.currentLayer.id]);
                            this.lastSelectedLayerId = this.currentLayer.id;
                            this.selectionAnchorLayerId = this.currentLayer.id;
                        } else {
                            this.currentLayer = null;
                            this.selectedLayerIds = new Set();
                            this.lastSelectedLayerId = null;
                            this.selectionAnchorLayerId = null;
                        }
                        if (typeof this._screenSelectionChanged === 'function') this._screenSelectionChanged();

                        // v0.8.7.6: refresh the layer-property inputs from
                        // the newly-promoted currentLayer. Without this the
                        // sidebar keeps showing the DELETED layer's
                        // cabinet_width / cabinet_height / columns / rows /
                        // etc., and the next "Update Properties" round-trip
                        // reads those stale values out of the inputs and
                        // writes them onto the surviving layer, clobbering
                        // its actual panel dimensions while the on-canvas
                        // panels stay sized correctly (because the panel
                        // geometry is already baked into layer.panels).
                        // Repro that exposed this: add a VN-8.3 preset
                        // screen (cabinet 60x120), delete the default
                        // Brompton screen (cabinet 192x384), edit the
                        // surviving screen's column count → its cabinet
                        // silently flipped to 192x384.
                        if (this.currentLayer && typeof this.loadLayerToInputs === 'function') {
                            try { this.loadLayerToInputs(); } catch (_) {}
                        }
                        if (pullBefore) this._dropPullEditsGoneWith(pullBefore);
                        // Post-mutation snapshot: this entry is the project
                        // WITHOUT the deleted screen, so redo re-applies the
                        // delete. See the note where deletionInProgress is
                        // set.
                        const taken = this._deleteStep === null;
                        this._deleteStep = undefined;
                        if (!taken) this.saveState('Delete Layer');
                        this._saveShowAgain(began);
                        this.updateUI();
                    })
                    .finally(() => {
                        this.deletionInProgress = false;
                        // Play one held Delete; the rest wait on the delete
                        // it starts. One that starts none (the last screen,
                        // a locked one) says so once and the rest go with
                        // it - never left to fire on a later delete.
                        const held = this._deletesQueued || 0;
                        this._deletesQueued = 0;
                        if (held > 0) {
                            this.deleteCurrentLayer();
                            if (this.deletionInProgress) this._deletesQueued = held - 1;
                        }
                        // Undo and redo pressed meanwhile play now, in the
                        // order pressed, once no delete or edit is left
                        // landing.
                        if (!this._historyStepLanding()) this._playHeldHistoryKeys();
                    });
                return;
            }
            
            const id = ids.shift();
            sendClientLog('delete_layer', { id: id, name: (this.project.layers.find(l => l.id === id) || {}).name });
            
            fetch(`/api/layer/${id}`, this._deleteInit())
                .then(res => res.json())
                .then(project => {
                    // refused: the screen stays, and so does the show
                    if (!project || !Array.isArray(project.layers)) throw new Error(project && project.error);
                    gone.push(id);
                    this.project = this._keepEditsSince(project, sent, gone);
                    this._deleteStep = this._showJson();
                    // The view is drawn again once the last delete lands,
                    // but a highlight on the deleted screen went with this
                    // reply: the IDM Locator's readout follows it now, so
                    // it never names a module of a screen that is gone.
                    if (typeof this._idmFollowProject === 'function') this._idmFollowProject();
                    deleteNext(ids);
                })
                .catch(error => {
                    console.error('DELETE failed:', error);
                    deleteNext(ids); // Continue with remaining deletes
                });
        };
        
        deleteNext([...idsToDelete]);
    }
    
    // A step still on its way: a delete landing, or an edit the server has
    // not answered yet (its step is taken when the reply lands).
    _historyStepLanding() {
        return !!this.deletionInProgress || (this._historyWritesOut || 0) > 0;
    }

    // Undo or redo pressed while a step lands waits for it (see undo()).
    // True when the key was held.
    _holdHistoryKey(key) {
        if (!this._historyStepLanding()) return false;
        (this._heldHistoryKeys || (this._heldHistoryKeys = [])).push(key);
        if (this.deletionInProgress) {
            sendClientLog('history_key_held_for_delete', { key, held: this._heldHistoryKeys.length });
        } else {
            sendClientLog('history_key_held_for_edit', {
                key, held: this._heldHistoryKeys.length, out: this._historyWritesOut,
            });
        }
        return true;
    }

    // Ctrl+Z works in a field too (canvas-input.js). Pressed while text is
    // typed and not yet committed, the restore rebuilt the panel under the
    // field, and the browser commits a removed field's typing as it goes:
    // the stale text was written AFTER the undo, as a new step that cut the
    // redo. So the field lets go first, the way Enter or a click away ends
    // an edit; its write goes out, the undo waits for it (_holdHistoryKey)
    // and then steps back over it.
    _commitFieldBeingTyped() {
        if (typeof document === 'undefined') return;
        const el = document.activeElement;
        const draft = this._editorDraft;
        if (!el || !draft || !el.dataset || el.dataset.lrdField !== draft.key) return;
        if (!isSingleLineField(el)) return;
        el.blur();
    }

    // An edit that takes its step when the server answers (_processorRequest)
    // is out from the request until its reply is applied, or it fails.
    _historyWriteOut() {
        this._historyWritesOut = (this._historyWritesOut || 0) + 1;
    }

    _historyWriteLanded() {
        this._historyWritesOut = Math.max(0, (this._historyWritesOut || 0) - 1);
        if (!this._historyStepLanding()) this._playHeldHistoryKeys();
    }

    _playHeldHistoryKeys() {
        const keys = this._heldHistoryKeys || [];
        this._heldHistoryKeys = [];
        for (const key of keys) {
            if (key === 'redo') this.redo();
            else this.undo();
        }
    }

    hexToRgb(hex) {
        const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        return result ? {
            r: parseInt(result[1], 16),
            g: parseInt(result[2], 16),
            b: parseInt(result[3], 16)
        } : { r: 255, g: 0, b: 0 };
    }

    // Evaluate a simple arithmetic expression using + - * / and parentheses.
    // Returns a finite number, or null if the input is empty/invalid. Used by
    // the Watts per Panel field (and anywhere else we want a "spreadsheet-y"
    // numeric input) so users can type e.g. "200+50" or "1000/3" directly.
    evaluateNumericExpression(raw) {
        if (raw == null) return null;
        const s = String(raw).trim();
        if (s === '') return null;
        // Allow only digits, . , whitespace, and the four operators + - * / plus parentheses
        const cleaned = s.replace(/,/g, '').replace(/\s+/g, '');
        if (!/^[-+*/().\d]+$/.test(cleaned)) return null;
        // Reject dangerous patterns (consecutive operators other than a leading unary minus in a sub-expr)
        if (/[*/]{2,}|\+{2,}|-{3,}|[-+*/]$|^[*/]/.test(cleaned)) return null;
        try {
            // Function constructor with no scope access, still safer than eval(),
            // and the regex above guarantees only arithmetic characters are present.
            // eslint-disable-next-line no-new-func
            const result = Function('"use strict"; return (' + cleaned + ');')();
            if (typeof result !== 'number' || !isFinite(result)) return null;
            return result;
        } catch (e) {
            return null;
        }
    }

    // Format an evaluated number for display in the input: drop trailing zeros
    // but keep reasonable precision for fractional results (e.g. 1000/3).
    _formatEvaluatedNumber(n) {
        if (!isFinite(n)) return '0';
        if (Number.isInteger(n)) return String(n);
        // Up to 4 decimal places, trim trailing zeros
        return parseFloat(n.toFixed(4)).toString();
    }
    
    rgbToHex(r, g, b) {
        return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
    }
}

for (const k of Object.getOwnPropertyNames(_History.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_History.prototype, k));
    }
}
