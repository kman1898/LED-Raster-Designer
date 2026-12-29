// app-clear-runs: Clear circuits (Power) and Clear panels of ports (Data) on
// an AUTOMATIC screen, for LEDRasterApp: the cabinets of the picked
// circuits or ports come off them and are left unwired, every other run
// keeps exactly what it had, and the circuits drawn on the cleared panels
// after it take the cleared numbers back in order.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

// Where a screen keeps what was cleared on it.
const CLEARED_KEY = { power: 'powerCleared', data: 'customPortCleared' };

class _ClearRuns {

    // ── The rulings (the owner, 2026-12-24) ───────────────────────────────
    //
    // "I do not want to draw them as one, but I cannot draw over ones that
    // are already drawn. So maybe we add a clear drawn panels and then I can
    // manually add this section just like we can with custom mode." It
    // reverses the 2026-10-20 ruling that an automatic circuit is never
    // emptied; a redraw on an automatic screen still refuses a cabinet
    // another circuit carries.
    //
    //   picking    the picks the Alt gestures already make: right-click on a
    //              circuit offers "Clear circuit S3-4"; with several picked
    //              (Alt+drag sweep, Shift+click, Shift+drag box) "Clear
    //              circuits S3-4 to S4-2". Data the same: "Clear panels of
    //              port P10" (the menu's "Clear port P10" already takes a
    //              port off its card), "Clear panels of ports P10 to P14".
    //   cleared    the cabinets carry no circuit (no port): unwired, the
    //              way a custom screen shows a cabinet nobody drew, ringed
    //              on the wall, counted in a toast, warned in the binder.
    //   the rest   "So they should rewrite. Let's say I have three circuits,
    //              can I rewrite the first two to combine them? The third
    //              circuit should become two." The circuits not cleared
    //              stay automatic: the walk lays them around the cleared and
    //              the drawn panels as it always does, and a later amps or
    //              limit change lays them again.
    //   numbers    the cleared numbers stay held while their panels are not
    //              drawn: the first circuit drawn on them is the first
    //              cleared number, the next the next. Once every cleared
    //              panel is drawn, the numbers left over close up the way
    //              Redraw as one closes them: later circuits move down,
    //              each typed name and cable with its cabinets.
    //   labels     a cleared circuit not drawn yet keeps its place on its
    //              multi (_clearedSocaSegments): every other circuit reads
    //              the label it had until the close-up, and the cleared
    //              number reads its old label too ("Draw S3-4" names the
    //              place S3-4 had, which no other circuit shows). A circuit
    //              drawn there takes that place, on a distro its old
    //              socket.
    //   drawing    Clear opens the first cleared number for drawing. Click
    //              the cleared panels in order; Enter ends that circuit and
    //              opens the next cleared number, Esc stops. Alt+click a
    //              cleared panel to start the next one later. A drawn
    //              circuit keeps every rule a redraw has: one circuit's
    //              limit, a cabinet on another circuit refused.
    //   rules      a locked screen never changes (the locked error says
    //              why); a circuit across a grouped wall clears on every
    //              member; ONE undo step, 'Clear Circuits' / 'Clear Ports'.
    //              Whole-screen custom keeps its own Clear Circuit. A data
    //              port keeps its card pin on its number.
    //
    // THE STORE. `powerCleared` / `customPortCleared` on the screen that
    // owns the numbering (the wall's walker): { nums, cells }. `nums` are
    // the cleared numbers still held; `cells` the cleared cabinets, as path
    // steps ({row, col[, layerId]}). Both walks read it: the cells are
    // claimed (the walk lays over every other cabinet) and the numbers are
    // reserved (the walk numbers around them), exactly as a taken-over run
    // with nothing drawn would be - so it rides every save, undo, redo and
    // file the overrides ride. It goes when the last cleared panel is drawn.
    // While a cleared circuit is not drawn, the multi segmentation reads the
    // screen's places with its place held (_clearedHeldOrdinals): the
    // stored splits and tails stay in that full count until the close-up
    // takes the unused places out (_dropHeldPlaces).

    // The cleared store of `layer` for `kind`, cleaned: { nums, cells }, or
    // null where nothing is cleared (and always on whole-screen custom).
    getClearedRuns(layer, kind) {
        if (!layer) return null;
        if (kind === 'power' ? this.isCustomPower(layer) : this.isCustomFlow(layer)) return null;
        const raw = layer[CLEARED_KEY[kind]];
        if (!raw || typeof raw !== 'object') return null;
        const nums = [];
        (Array.isArray(raw.nums) ? raw.nums : []).forEach(v => {
            const n = parseInt(v, 10);
            if (Number.isFinite(n) && n >= 1 && !nums.includes(n)) nums.push(n);
        });
        if (!nums.length) return null;
        const cells = (Array.isArray(raw.cells) ? raw.cells : [])
            .filter(e => e && typeof e === 'object'
                && Number.isFinite(Number(e.row)) && Number.isFinite(Number(e.col)));
        return { nums: nums.sort((a, b) => a - b), cells };
    }

    clearedRunNums(layer, kind) {
        const st = this.getClearedRuns(layer, kind);
        return st ? st.nums : [];
    }

    isClearedRunNum(layer, kind, num) {
        return this.clearedRunNums(layer, kind).includes(parseInt(num, 10));
    }

    // The numbers the automatic walk of `layer` skips: the runs taken over
    // by hand and the cleared numbers still held, ascending.
    _reservedRunNums(layer, kind) {
        const out = new Set(this.getOverrideNums(layer, kind));
        this.clearedRunNums(layer, kind).forEach(n => out.add(n));
        return [...out].sort((a, b) => a - b);
    }

    // The cleared cabinets of `owner`, resolved: [{ layer, panel }].
    _clearedHits(owner, kind) {
        const st = this.getClearedRuns(owner, kind);
        if (!st) return [];
        return this.getResolvedPathPanels(owner, st.cells, kind === 'data' ? 'data' : null);
    }

    // The cleared cabinets among `scope` (the walking screen's path scope)
    // as the panel objects the walks lay over (_overrideClaims).
    _clearedClaimPanels(scope, kind) {
        const out = [];
        (scope || []).forEach(m => {
            if (!m || !m[CLEARED_KEY[kind]]) return;
            this._clearedHits(m, kind).forEach(h => out.push(h.panel));
        });
        return out;
    }

    // The scoped keys of `owner`'s cleared cabinets.
    _clearedKeySet(owner, kind) {
        const st = this.getClearedRuns(owner, kind);
        if (!st) return new Set();
        return new Set(st.cells.map(e => this.getScopedPanelKey(this.getPathEntryLayerId(owner, e), e)));
    }

    // The scoped keys of every cabinet on `owner`'s drawn (taken-over) runs.
    _drawnRunKeys(owner, kind) {
        const out = new Set();
        const paths = (owner && owner[kind === 'power' ? 'powerCustomPaths' : 'customPortPaths']) || {};
        this.getOverrideNums(owner, kind).forEach(n => (paths[n] || []).forEach(e => {
            if (e) out.add(this.getScopedPanelKey(this.getPathEntryLayerId(owner, e), e));
        }));
        return out;
    }

    // The cleared cabinets of `owner` no drawn run carries yet.
    clearedUnwiredHits(owner, kind) {
        const hits = this._clearedHits(owner, kind);
        if (!hits.length) return [];
        const drawn = this._drawnRunKeys(owner, kind);
        return hits.filter(h => !drawn.has(this.getScopedPanelKey(h.layer.id, h.panel)));
    }

    // The unwired cleared cabinets that sit on `layer` (for the canvas's
    // dashed ring), whichever screen of its wall holds them.
    clearedRingPanels(layer, kind) {
        if (!layer || !this.project) return [];
        const out = [];
        (this.project.layers || []).forEach(owner => {
            if (!owner || !owner[CLEARED_KEY[kind]]) return;
            this.clearedUnwiredHits(owner, kind).forEach(h => {
                if (h.layer.id === layer.id) out.push(h.panel);
            });
        });
        return out;
    }

    // The cleared numbers of `owner` nothing is drawn on yet, ascending.
    _clearedOpenNums(owner, kind) {
        const st = this.getClearedRuns(owner, kind);
        if (!st) return [];
        const drawn = new Set(this._ownOverrideRuns(owner, kind).map(o => o.num));
        return st.nums.filter(n => !drawn.has(n));
    }

    // One run as the menus and toasts name it: "circuit S3-4", "port P10".
    _clearRunNoun(owner, kind, num) {
        return kind === 'power' ? `circuit ${this.getPowerCircuitLabel(owner, num)}`
            : `port ${this._portNumberText(num)}`;
    }

    // "P10 to P14" for three or more in a row, "P10, P12 and P13" otherwise.
    _clearPortsText(nums) {
        const s = nums.slice().sort((a, b) => a - b);
        const names = s.map(n => this._portNumberText(n));
        const consecutive = s.every((n, i) => i === 0 || n === s[i - 1] + 1);
        if (consecutive && s.length > 2) {
            return _t('{first} to {last}', { first: names[0], last: names[names.length - 1] });
        }
        return _tList(names);
    }

    _clearRunsText(owner, kind, nums, labels = null) {
        return kind === 'power' ? this._circuitNumbersText(owner, nums, labels)
            : this._clearPortsText(nums);
    }

    // ── The menu ──────────────────────────────────────────────────────────

    // The right-click entry, armed on a run of an automatic screen in the
    // Power or Data view: the picks of that run's screen when two or more
    // are picked, else the run under the cursor. Null everywhere else, and
    // on whole-screen custom, which has its own Clear Circuit.
    _prepareClearRunsMenu(x, y) {
        const r = window.canvasRenderer;
        if (!r || !r.canvas || (r.viewMode !== 'power' && r.viewMode !== 'data-flow')) return null;
        if (this._mergeRedraw) return null;
        const rect = r.canvas.getBoundingClientRect();
        if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return null;
        const worldY = ((y - rect.top) - r.panY) / r.zoom;
        const worldX = r._unmirrorWorldX(((x - rect.left) - r.panX) / r.zoom, worldY);
        const run = this.runAtPoint(worldX, worldY);
        if (!run) return null;
        const { kind, layer: owner } = run;
        if (kind === 'power' ? this.isCustomPower(owner) : this.isCustomFlow(owner)) return null;
        const picked = kind === 'power' ? this.circuitPicksFor(owner) : this.portPicksFor(owner, 'data');
        const nums = picked.length >= 2 ? picked : [run.num];
        const list = this._clearRunsText(owner, kind, nums);
        const power = kind === 'power';
        const label = power
            ? _tn('Clear circuit {list}', 'Clear circuits {list}', nums.length, { list })
            : _tn('Clear panels of port {list}', 'Clear panels of ports {list}', nums.length, { list });
        const first = kind === 'power' ? this.getPowerCircuitLabel(owner, nums[0])
            : this._portNumberText(nums[0]);
        return {
            kind, label,
            title: power
                ? _tn('Take the panels off this circuit and leave them unwired; every other one stays as it is. '
                        + 'Then click the cleared panels to draw {name} again in your own shape, and '
                        + 'press Enter for the next one. Undo puts it all back.',
                    'Take the panels off these circuits and leave them unwired; every other one stays as it is. '
                        + 'Then click the cleared panels to draw {name} again in your own shape, and '
                        + 'press Enter for the next one. Undo puts it all back.', nums.length, { name: first })
                : _tn('Take the panels off this port and leave them unwired; every other one stays as it is. '
                        + 'Then click the cleared panels to draw {name} again in your own shape, and '
                        + 'press Enter for the next one. Undo puts it all back.',
                    'Take the panels off these ports and leave them unwired; every other one stays as it is. '
                        + 'Then click the cleared panels to draw {name} again in your own shape, and '
                        + 'press Enter for the next one. Undo puts it all back.', nums.length, { name: first }),
            run: () => this.clearRuns(owner, kind, nums),
        };
    }

    // ── Clearing ──────────────────────────────────────────────────────────

    // Every run of `owner` now, as the walk feeds it: Map(number -> hits
    // [{ layer, panel, branch? }]) in feed order, a shared circuit's run
    // heads after the first marked `branch` (the seed overrideRun takes).
    _allRunSeeds(owner, kind) {
        const out = new Map();
        const scope = this.getPathScopeLayers(owner);
        const byId = new Map(scope.map(l => [l.id, l]));
        if (kind === 'data') {
            (this.calculatePortAssignments(owner) || []).forEach(item => {
                if (!item || !item.port || !item.panel || item.panel.hidden) return;
                const lid = item.layerId;
                const layer = (lid === undefined || lid === null) ? owner : (byId.get(lid) || owner);
                if (!out.has(item.port)) out.set(item.port, []);
                out.get(item.port).push({ layer, panel: item.panel });
            });
            return out;
        }
        this._circuitTailCache = null;
        const res = this.calculatePowerAssignments(owner) || { circuits: [] };
        (res.circuits || []).forEach((panels, idx) => {
            const num = res.nums ? res.nums[idx] : idx + 1;
            const owners = res.layers ? res.layers[idx] : null;
            const heads = new Set();
            let at = 0;
            ((res.runs && res.runs[idx]) || []).forEach((n, k) => { if (k > 0) heads.add(at); at += n; });
            out.set(num, (panels || []).map((panel, i) => {
                const hit = { layer: (owners && owners[i]) || owner, panel };
                if (heads.has(i)) hit.branch = true;
                return hit;
            }));
        });
        return out;
    }

    // One run's hits as a comparable text: each cabinet in order, a run
    // head marked.
    _seedText(hits) {
        return (hits || []).map(h => `${h.branch ? '|' : ''}${this.getScopedPanelKey(h.layer.id, h.panel)}`)
            .join(' ');
    }

    // Clear runs `nums` of `owner` ('power' circuits or 'data' ports): the
    // cabinets come off them and stay unwired, the numbers stay held, and
    // the first one opens for drawing. ONE undo step. True when it stood.
    clearRuns(owner, kind, nums) {
        owner = this._liveLayer(owner);
        if (!owner || !this.project) return false;
        if (kind === 'power' ? this.isCustomPower(owner) : this.isCustomFlow(owner)) return false;
        const what = kind === 'power' ? 'Clear Circuits' : 'Clear Ports';
        if (kind === 'data' && this._overrideMirrorRefused(owner, 'data')) {
            sendClientLog('clear_runs_refused', { kind, layerId: owner.id, why: 'mirror' }, {
                area: 'data', level: 'warn',
                msg: `${what} refused on ${owner.name} (#${owner.id}): a mirror screen's map is its source's` });
            return false;
        }
        // A redraw open now ends first: the walk it holds is the one the
        // runs are read on.
        if (typeof this._mergeRedrawLive === 'function' && this._mergeRedrawLive()) this.finishMergeRedraw();
        if (this._overrideEditing) this.endOverrideEdit();
        owner = this._liveLayer(owner);
        const seeds = this._allRunSeeds(owner, kind);
        const want = [...new Set((nums || []).map(n => parseInt(n, 10)).filter(n => seeds.has(n)))]
            .sort((a, b) => a - b);
        if (!want.length) return false;
        const labels = want.map(n => (kind === 'power' ? this.getPowerCircuitLabel(owner, n)
            : this._portNumberText(n)));
        const list = this._clearRunsText(owner, kind, want, kind === 'power' ? labels : null);
        const hits = want.flatMap(n => seeds.get(n));
        // A locked screen stays unchanged (the owner's standing rule): the
        // numbering's owner, and every screen a cleared cabinet sits on.
        const locked = new Map();
        if (this._layerLocked(owner)) locked.set(owner.id, owner);
        hits.forEach(h => { if (this._layerLocked(h.layer)) locked.set(h.layer.id, h.layer); });
        if (locked.size) {
            this._showLockedError([...locked.values()]);
            sendClientLog('clear_runs_refused', { kind, layerId: owner.id, nums: want,
                why: 'locked', screens: [...locked.keys()] }, {
                area: kind, level: 'warn',
                msg: `${what} refused on ${owner.name} (#${owner.id}): ${list} sit on locked `
                    + `screen ${[...locked.values()].map(l => l.name).join(', ')}` });
            return false;
        }
        this._flushPendingSaveState();
        const pullBefore = kind === 'power' && typeof this._pullLiveRowKeys === 'function'
            ? this._pullLiveRowKeys() : null;
        const shared = kind === 'power' ? this._lockedPowerTrial() : () => false;
        const pathsKey = kind === 'power' ? 'powerCustomPaths' : 'customPortPaths';
        const ovrKey = kind === 'power' ? 'powerCustomOverrides' : 'customPortOverrides';
        // where each cleared circuit stands on its multi, read before
        // anything moves (_clearedPlaceFacts)
        const facts = kind === 'power' ? this._clearedPlaceFacts(owner, want) : null;
        const write = () => {
            if (kind === 'power') this.ensureCustomPowerState(owner);
            else this.ensureCustomFlowState(owner);
            // The cleared runs taken over by hand let go of their drawing.
            owner[ovrKey] = this.getOverrideNums(owner, kind).filter(n => !want.includes(n));
            want.forEach(n => { delete owner[pathsKey][n]; });
            // A cleared circuit's typed name and cable go with it, as Clear
            // Circuit forgets them on a custom screen. A data port keeps its
            // names on its number, as the menu's other Clear port does.
            if (kind === 'power') {
                want.forEach(n => {
                    if (owner.powerLabelOverrides) delete owner.powerLabelOverrides[n];
                    this._forgetRunCable(owner, 'power', n);
                });
            }
            const was = this.getClearedRuns(owner, kind) || { nums: [], cells: [] };
            const cells = was.cells.slice();
            const have = new Set(cells.map(e => this.getScopedPanelKey(this.getPathEntryLayerId(owner, e), e)));
            hits.forEach(h => {
                const k = this.getScopedPanelKey(h.layer.id, h.panel);
                if (have.has(k)) return;
                have.add(k);
                cells.push(this.makePathEntry(owner, h.layer, h.panel));
            });
            owner[CLEARED_KEY[kind]] = { ...(owner[CLEARED_KEY[kind]] || {}),
                nums: [...new Set([...was.nums, ...want])].sort((a, b) => a - b), cells,
            };
            if (facts) this._clearedTakeOut(owner, facts);
            this._circuitTailCache = null;
        };
        write();
        if (shared()) {
            sendClientLog('clear_runs_refused', { kind, layerId: owner.id, nums: want, why: 'shared' }, {
                area: kind, level: 'warn',
                msg: `${what} refused on ${owner.name} (#${owner.id}): clearing ${list} would move `
                    + 'a locked screen on a shared multi' });
            if (window.canvasRenderer) window.canvasRenderer.render();
            return false;
        }
        if (pullBefore) this._dropPullEditsGoneWith(pullBefore);
        this._portPicks = null;
        this._sweepSelection = null;
        if (this.powerCustomSelection) this.powerCustomSelection.clear();
        if (this.customSelection) this.customSelection.clear();
        const unwired = this.clearedUnwiredHits(owner, kind).length;
        sendClientLog(kind === 'power' ? 'clear_circuits' : 'clear_ports', {
            layerId: owner.id, nums: want, cleared: hits.length,
        }, {
            area: kind,
            msg: `${what} on ${owner.name} (#${owner.id}): ${list} (${hits.length} panels) cleared; `
                + `the other ${kind === 'power' ? 'circuits' : 'ports'} stay automatic around them`,
        });
        // The first cleared number opens for drawing, in the same step.
        const first = this._clearedOpenNums(owner, kind)[0] || want[0];
        this._openClearedRun(owner, kind, first, what);
        const about = { list, unwired: this._clearedUnwiredText(unwired) };
        const said = [kind === 'power'
            ? _tn('Circuit {list} is cleared: {unwired}', 'Circuits {list} are cleared: {unwired}', want.length, about)
            : _tn('Port {list} is cleared: {unwired}', 'Ports {list} are cleared: {unwired}', want.length, about)];
        said.push(this._clearedNextText(owner, kind, first));
        if (typeof this._toast === 'function') this._toast(said.join(' '), false, 9000);
        return true;
    }

    // "21 panels are", "1 panel is".
    _clearedUnwiredText(n) {
        return _tn('{n} panel is unwired.', '{n} panels are unwired.', n);
    }

    // What to do next, said plainly: "Draw S3-4 on the cleared panels:
    // click them in order. Enter ends it and starts the next."
    _clearedNextText(owner, kind, num) {
        const name = kind === 'power' ? this.getPowerCircuitLabel(owner, num) : this._portNumberText(num);
        return _t('Draw {name} on the cleared panels: click them in order. '
            + 'Enter ends it and starts the next, Esc stops.', { name });
    }

    // Open cleared number `num` of `owner` for drawing: taken over with
    // nothing drawn yet. `undoLabel`: the step this opening is part of
    // (null: the open is its own, an index change). `touched`: other
    // screens the step wrote.
    _openClearedRun(owner, kind, num, undoLabel, touched = []) {
        const pathsKey = kind === 'power' ? 'powerCustomPaths' : 'customPortPaths';
        const ovrKey = kind === 'power' ? 'powerCustomOverrides' : 'customPortOverrides';
        if (kind === 'power') this.ensureCustomPowerState(owner);
        else this.ensureCustomFlowState(owner);
        const ovr = this.getOverrideNums(owner, kind);
        const fresh = !ovr.includes(num);
        if (fresh) {
            owner[pathsKey][num] = [];
            owner[ovrKey] = [...ovr, num].sort((a, b) => a - b);
        }
        this._activateRunForEdit(owner, kind, num, undoLabel || (fresh
            ? (kind === 'power' ? 'Draw Cleared Circuit' : 'Draw Cleared Port') : null));
        const extra = (touched || []).filter(l => l && l !== owner);
        if (extra.length) this.updateLayers(extra);
    }

    // Every cleared number is drawn and panels are still unwired: hold one
    // more number after the last, every run after it moving up one (each
    // typed name and cable with its cabinets). Model only, but for a data
    // port's card pins (the server's): `pins` settles once they are sent.
    // { num, carry, pins }.
    _growClearedRuns(owner, kind) {
        const st = this.getClearedRuns(owner, kind);
        const add = Math.max(...st.nums) + 1;
        if (kind === 'power') {
            owner.powerCleared = { ...owner.powerCleared,
                places: { ...this._clearedPlaces(owner), [add]: { grown: true } } };
        }
        const r = this._shiftRunNumbers(owner, kind, n => (n >= add ? n + 1 : n), () => {
            const now = this.getClearedRuns(owner, kind);
            owner[CLEARED_KEY[kind]] = { ...owner[CLEARED_KEY[kind]],
                nums: [...now.nums.map(n => (n >= add ? n + 1 : n)), add].sort((a, b) => a - b),
                cells: now.cells };
        });
        return { num: add, carry: r.carry, pins: r.pins };
    }

    // Renumber `owner`'s runs by `map` (old number -> new): the taken-over
    // runs and their drawings move, the walk numbers the rest around them,
    // and each typed name and cable (power) or name and card pin (data)
    // follows its cabinets. `alsoWrite` changes the cleared store in the
    // same breath. Model only, except the data pins (the server's, sent
    // here and folded into history by _followPinsIntoHistory).
    _shiftRunNumbers(owner, kind, map, alsoWrite) {
        const pathsKey = kind === 'power' ? 'powerCustomPaths' : 'customPortPaths';
        const ovrKey = kind === 'power' ? 'powerCustomOverrides' : 'customPortOverrides';
        const before = kind === 'power' ? this._circuitCabinetKeys(owner) : this._portCabinetKeys(owner);
        const carry = kind === 'power' ? this._cableCarryBegin([owner]) : null;
        const old = owner[pathsKey] || {};
        const ovr = this.getOverrideNums(owner, kind);
        const next = {};
        // A drawing left from a custom spell stays where it is, unless a
        // live run's number lands on it.
        Object.keys(old).forEach(k => {
            const n = parseInt(k, 10);
            if (!Number.isFinite(n) || !ovr.includes(n)) next[k] = old[k];
        });
        ovr.forEach(n => { next[map(n)] = old[n]; });
        owner[pathsKey] = next;
        owner[ovrKey] = [...new Set(ovr.map(map))].sort((a, b) => a - b);
        const idxKey = kind === 'power' ? 'powerCustomIndex' : 'customPortIndex';
        const idx = parseInt(owner[idxKey], 10);
        if (Number.isFinite(idx)) owner[idxKey] = Math.max(1, map(idx));
        const ed = this._overrideEditing;
        if (ed && ed.layerId === owner.id && ed.kind === kind) ed.num = map(ed.num);
        // A source's first circuit is a place in the numbering
        // (app-power-sources.js _walkOrdinal): it moves with the numbers.
        if (kind === 'power' && Array.isArray(owner.powerSources)) {
            owner.powerSources = owner.powerSources.map(r => {
                const from = r && parseInt(r.from, 10);
                return Number.isFinite(from) ? { ...r, from: Math.max(1, map(from)) } : r;
            });
        }
        if (typeof alsoWrite === 'function') alsoWrite();
        this._circuitTailCache = null;
        if (kind === 'power') {
            const moves = this._portMovesByCabinet(before, this._circuitCabinetKeys(owner));
            this._followCircuitLabelsByCabinet(owner, moves);
            this._cableCarryApply(carry);
            return { carry, moves, pins: Promise.resolve(false) };
        }
        const moves = this._portMovesByCabinet(before, this._portCabinetKeys(owner));
        const pins = this._followPortsByCabinet(owner, moves);
        return { carry: null, moves, pins };
    }

    // ── Drawing after a Clear ─────────────────────────────────────────────

    // Is the run open for redrawing one of the cleared numbers of its
    // screen? { owner, kind, num } or null.
    _clearedRunEditing() {
        const ed = this._overrideEditing;
        if (!ed || !this.project) return null;
        const owner = (this.project.layers || []).find(l => l && l.id === ed.layerId);
        if (!owner || !this.isClearedRunNum(owner, ed.kind, ed.num)) return null;
        return { owner, kind: ed.kind, num: ed.num };
    }

    // Enter while a cleared number is open: end it and open the next one
    // when cleared panels are still unwired. True when it was handled.
    clearedRunEnter() {
        const at = this._clearedRunEditing();
        if (!at) return false;
        this._clearedChaining = true;
        try {
            this.endOverrideEdit();
        } finally {
            this._clearedChaining = false;
        }
        const owner = this._liveLayer(at.owner);
        if (!this.getClearedRuns(owner, at.kind)) return true;
        this._startNextClearedRun(owner, at.kind);
        return true;
    }

    // Open the next cleared number of `owner` for drawing, and say which.
    _startNextClearedRun(owner, kind, firstHit = null) {
        if (this._layerLocked(owner)) {
            this._showLockedError([owner]);
            return false;
        }
        const st = this.getClearedRuns(owner, kind);
        if (!st) return false;
        const open = this._clearedOpenNums(owner, kind);
        let num = open[0];
        let grown = null;
        if (num === undefined) {
            if (!this.clearedUnwiredHits(owner, kind).length) return false;
            this._flushPendingSaveState();
            const taken = new Set(Array.isArray(this.history) ? this.history : []);
            const pinsBefore = JSON.stringify(this.project.port_assignments || null, this._snapshotReplacer);
            // the circuits after it move down a socket: a multi box shared
            // with a locked screen that this would deal again is put back
            // whole, the screen named (_lockedPowerTrial)
            const shared = kind === 'power' ? this._lockedPowerTrial() : () => false;
            grown = this._growClearedRuns(owner, kind);
            if (shared()) {
                sendClientLog('cleared_run_grow_refused', { kind, layerId: owner.id, why: 'shared' }, {
                    area: kind, level: 'warn',
                    msg: `${owner.name} (#${owner.id}): no circuit added after the cleared ones, it would `
                        + 'move a locked screen on a shared multi' });
                return false;
            }
            num = grown.num;
            grown.pins.then(moved => { if (moved) this._followPinsIntoHistory(pinsBefore, taken); },
                () => {});
        }
        this._openClearedRun(owner, kind, num, grown
            ? (kind === 'power' ? 'Draw Cleared Circuit' : 'Draw Cleared Port') : null,
            grown && grown.carry ? grown.carry.changed : []);
        if (grown && grown.carry) this._cableCarrySay(grown.carry);
        sendClientLog('cleared_run_next', { kind, layerId: owner.id, num, grown: !!grown,
            unwired: this.clearedUnwiredHits(owner, kind).length }, {
            area: kind,
            msg: `Drawing cleared ${this._clearRunNoun(owner, kind, num)} on ${owner.name} (#${owner.id})`
                + (grown ? `, one more number after the cleared ones (the ${kind === 'power' ? 'circuits' : 'ports'} after it moved up)` : '') });
        if (firstHit) {
            if (kind === 'power') this.addPanelToCustomPowerPath(firstHit.panel, firstHit.layer, { click: true });
            else this.addPanelToCustomPath(firstHit.panel, firstHit.layer, { click: true });
        }
        const left = this.clearedUnwiredHits(owner, kind).length;
        if (typeof this._toast === 'function' && left) {
            this._toast(`${this._clearedUnwiredText(left)} ${this._clearedNextText(owner, kind, num)}`,
                false, 6000);
        }
        return true;
    }

    // Alt+click on the wall where no run is: on an unwired cleared panel it
    // starts the next cleared number with that panel. True when handled.
    clearedRunAltClick(worldX, worldY) {
        const r = window.canvasRenderer;
        if (!r || !this.project) return false;
        const kind = r.viewMode === 'power' ? 'power' : (r.viewMode === 'data-flow' ? 'data' : null);
        if (!kind) return false;
        const hit = r.getPanelAt(worldX, worldY);
        if (!hit) return false;
        const under = (this.project.layers || []).find(l => l.id === hit.layerId);
        if (!under) return false;
        const owner = (this.project.layers || []).find(o => o && o[CLEARED_KEY[kind]]
            && this.clearedUnwiredHits(o, kind).some(h => h.layer.id === under.id && h.panel === hit.panel));
        if (!owner) return false;
        return this._startNextClearedRun(owner, kind, { layer: under, panel: hit.panel });
    }

    // ── The end: every cleared panel drawn ────────────────────────────────

    // A redraw just closed (endOverrideEdit; `ended` its editing state):
    // every screen whose cleared panels are all drawn now settles, and a
    // cleared number left with panels still to draw says how many and how
    // to go on (unless Enter is opening the next one).
    _clearedRedrawEnded(ended) {
        if (!this.project) return;
        (this.project.layers || []).forEach(l => {
            ['power', 'data'].forEach(kind => {
                if (l && l[CLEARED_KEY[kind]]) this._settleClearedRuns(l, kind);
            });
        });
        if (!ended || this._clearedChaining) return;
        const owner = (this.project.layers || []).find(l => l && l.id === ended.layerId);
        if (!owner || !this.isClearedRunNum(owner, ended.kind, ended.num)) return;
        const left = this.clearedUnwiredHits(owner, ended.kind).length;
        if (!left || typeof this._toast !== 'function') return;
        const next = this._clearedOpenNums(owner, ended.kind)[0];
        const how = next !== undefined
            ? _t('Alt+click a cleared panel to draw {name}.', {
                name: ended.kind === 'power' ? this.getPowerCircuitLabel(owner, next) : this._portNumberText(next) })
            : ended.kind === 'power' ? _t('Alt+click a cleared panel to draw the next circuit.')
                : _t('Alt+click a cleared panel to draw the next port.');
        this._toast(`${this._clearedUnwiredText(left)} ${how}`,
            false, 6000);
    }

    // Called whenever a redraw closes. Once no cleared panel of `owner` is
    // left unwired the cleared store goes, and the cleared numbers nothing
    // was drawn on close up (later runs move down, as Redraw as one closes
    // them). ONE undo step of its own. True when it settled.
    _settleClearedRuns(owner, kind) {
        owner = this._liveLayer(owner);
        const st = this.getClearedRuns(owner, kind);
        if (!st || this._layerLocked(owner)) return false;
        if (this._overrideEditing && this._overrideEditing.layerId === owner.id) return false;
        if (this.clearedUnwiredHits(owner, kind).length) return false;
        const drawn = new Set(this._ownOverrideRuns(owner, kind).map(o => o.num));
        const unused = st.nums.filter(n => !drawn.has(n));
        const labels = unused.map(n => (kind === 'power' ? this.getPowerCircuitLabel(owner, n)
            : this._portNumberText(n)));
        const pathsKey = kind === 'power' ? 'powerCustomPaths' : 'customPortPaths';
        const taken = new Set(Array.isArray(this.history) ? this.history : []);
        const pinsBefore = kind === 'data'
            ? JSON.stringify(this.project.port_assignments || null, this._snapshotReplacer) : null;
        // The unused numbers carried nothing: their empty drawings, and a
        // port name kept on one, go before the numbers after them move.
        const ovrKey = kind === 'power' ? 'powerCustomOverrides' : 'customPortOverrides';
        owner[ovrKey] = this.getOverrideNums(owner, kind).filter(n => !unused.includes(n));
        unused.forEach(n => {
            if (owner[pathsKey]) delete owner[pathsKey][n];
            if (kind === 'power') {
                if (owner.powerLabelOverrides) delete owner.powerLabelOverrides[n];
                this._forgetRunCable(owner, 'power', n);
            } else {
                ['portLabelOverridesPrimary', 'portLabelOverridesReturn'].forEach(key => {
                    if (owner[key] && typeof owner[key] === 'object') delete owner[key][n];
                });
            }
        });
        // The places the unused numbers held on their multis go first.
        if (kind === 'power') this._dropHeldPlaces(owner);
        let shift = null;
        if (unused.length) {
            const map = n => n - unused.filter(u => u < n).length;
            // (null, not deleted: a save sends only the fields it holds)
            shift = this._shiftRunNumbers(owner, kind, map, () => { owner[CLEARED_KEY[kind]] = null; });
        } else {
            owner[CLEARED_KEY[kind]] = null;
        }
        this._circuitTailCache = null;
        this.saveState(kind === 'power' ? 'Close Up Circuits' : 'Close Up Ports');
        this.saveClientSideProperties();
        this.updateLayers([...new Set([...this._pathPersistLayers(owner),
            ...((shift && shift.carry) ? shift.carry.changed : [])])]);
        if (shift && shift.carry) this._cableCarrySay(shift.carry);
        if (shift && shift.pins) {
            shift.pins.then(moved => { if (moved) this._followPinsIntoHistory(pinsBefore, taken); },
                () => {});
        }
        sendClientLog(kind === 'power' ? 'cleared_circuits_done' : 'cleared_ports_done', {
            layerId: owner.id, unused,
        }, {
            area: kind,
            msg: `Every cleared panel on ${owner.name} (#${owner.id}) is drawn`
                + (unused.length ? `; ${labels.join(', ')} not used, the ${kind === 'power' ? 'circuits' : 'ports'} `
                    + 'after them closed up' : ''),
        });
        if (kind === 'power') {
            this.updatePowerCapacityDisplay();
            this.updateCustomPowerUI();
        } else {
            this.updatePortCapacityDisplay();
            this.updateCustomFlowUI();
        }
        if (typeof this._toast === 'function') {
            const about = { list: labels.join(', ') };
            const done = _t('Every cleared panel is drawn.');
            this._toast(!unused.length ? done : `${done} ${kind === 'power'
                ? _tn('Number {list} was not used, so the circuits after it moved down.',
                    'Numbers {list} were not used, so the circuits after them moved down.', unused.length, about)
                : _tn('Number {list} was not used, so the ports after it moved down.',
                    'Numbers {list} were not used, so the ports after them moved down.', unused.length, about)}`, false, 6000);
        }
        if (window.canvasRenderer) window.canvasRenderer.render();
        return true;
    }

    // ── Held places: labels and sockets stay until the close-up ───────────
    //
    // A cleared circuit not drawn yet keeps its PLACE on its multi. The
    // screen's circuits stay numbered and stored as always - the stored
    // splits, every multi's stored tails and the sources' first circuits
    // count the real circuits only, so every gesture on the multis (split,
    // unplug, plug, a drag from the tray) writes what it always wrote -
    // and the places are added back only where multis are cut: the box
    // grid counts them, and each place remembers whether its multi started
    // or ended at it and the tail it had (`places` in the store). A place
    // drawn on becomes a circuit there (_clearedPlaceTaken); the close-up
    // takes the unused ones out (_dropHeldPlaces).

    // The held places of `layer`: { held: their places in the full count,
    // open: the numbers, in the same order, real: the real circuits' count
    // }, or null when there is nothing to hold. `force`: a
    // cleared number read as held even where it is drawn (the take of a
    // place drawn by a path that did not stop to take it first). Power.
    _clearedHeldOrdinals(layer, force = null) {
        if (!layer || !layer.powerCleared || this._clearedHolding) return null;
        const st = this.getClearedRuns(layer, 'power');
        if (!st) return null;
        this._clearedHolding = true;
        try {
            let open = this._clearedOpenNums(layer, 'power');
            const f = force == null ? null : parseInt(force, 10);
            if (f != null && st.nums.includes(f) && !open.includes(f)) open = [...open, f].sort((a, b) => a - b);
            if (!open.length) return null;
            const real = (this.screenCircuits(layer) || []).map(c => Number(c.num))
                .filter(n => n !== f);
            const all = [...new Set([...real, ...open])].sort((a, b) => a - b);
            return { held: open.map(n => all.indexOf(n) + 1), open, real: real.length };
        } finally {
            this._clearedHolding = false;
        }
    }

    // The two counts side by side for `count` real circuits: `full` places,
    // `fullOf[o]` the place of real circuit `o`, `realBefore[f]` how many
    // real circuits stand at or before place `f`.
    _clearedMaps(count, info) {
        const n = Math.max(0, Number(count) || 0);
        const held = new Set(info.held);
        const fullOf = [0];
        const realBefore = [0];
        let f = 0;
        while (fullOf.length <= n || held.has(f + 1)) {
            f += 1;
            if (held.has(f)) realBefore[f] = realBefore[f - 1];
            else { fullOf.push(f); realBefore[f] = realBefore[f - 1] + 1; }
            if (f > n + info.held.length + 1) break;
        }
        return { full: f, held, fullOf, realBefore };
    }

    // Where number `num` stands among the real circuits and the held ones.
    _clearedFullOrdinal(layer, num) {
        const open = this._clearedOpenNums(layer, 'power');
        const real = (this.screenCircuits(layer) || []).map(c => Number(c.num));
        return [...new Set([...real, ...open])].filter(n => n < num).length + 1;
    }

    _clearedPlaces(layer) {
        const st = layer && layer.powerCleared;
        return (st && st.places && typeof st.places === 'object') ? st.places : {};
    }

    // The multis of `count` real circuits with the held places in them:
    // the box grid counts every place, the cuts are the stored splits
    // (after real circuits) and each held place's own start or end of its
    // multi. A number held after the last cleared one is a place like any
    // other: the circuits after it move down one socket, onto the next
    // multi where one fills, the way the walk would lay them (the owner,
    // 2026-12-25). Given back in real circuits; a multi whose every place
    // is held keeps its index and comes back empty (end before start).
    // Each carries `tails` (its real circuits' natural tails), `heldAt`
    // (the held places'), `size` and `fullStart` / `fullEnd`. `stored:
    // false` leaves the stored splits out, `cuts: false` the places' own
    // cuts too (the bare box grid).
    _clearedSocaSegments(layer, count, info, { stored = true, cuts = true } = {}) {
        const n = Math.max(0, Number(count) || 0);
        if (!n && !info.held.length) return [];
        const m = this._clearedMaps(n, info);
        const places = this._clearedPlaces(layer);
        const splits = stored ? this._socaSplitPoints(layer, n) : [];
        const bounds = new Set();
        splits.forEach(s => { if (m.fullOf[s]) bounds.add(m.fullOf[s]); });
        if (cuts) {
            info.held.forEach((f, k) => {
                const rec = places[info.open[k]] || {};
                if (rec.grown) return;
                if (rec.start && f > 1) bounds.add(f - 1);
                if (rec.end && f < m.full) bounds.add(f);
            });
        }
        // (a source's first circuit is a place in the numbering: the full
        // count reads it, socaGridRanges inside the segmentation)
        const storedSet = new Set(splits);
        return this._socaSegmentsBase(layer, m.full, bounds).map(s => {
            const tails = [];
            const heldAt = [];
            for (let f = s.start; f <= s.end; f++) (m.held.has(f) ? heldAt : tails).push(f - s.start + 1);
            const start = m.realBefore[s.start - 1] + 1;
            const end = m.realBefore[s.end];
            return { ...s, start, end, userEnd: end >= start && storedSet.has(end),
                     fullStart: s.start, fullEnd: s.end, size: s.end - s.start + 1, tails, heldAt };
        });
    }

    // _socaGridBoundary while places are held: a multi ends after real
    // circuit `i` with no stored split (the grid, or a place's own cut).
    _clearedGridBoundary(layer, i, count) {
        const info = this._clearedHeldOrdinals(layer);
        if (!info || count !== info.real) return null;
        return this._clearedSocaSegments(layer, count, info, { stored: false })
            .some(s => s.end >= s.start && s.end === i);
    }

    // _socaGridCell while places are held: the grid cell real circuit `o`
    // sits in, as real circuits; a held place in it keeps its socket, so
    // the cell's size counts the real circuits only.
    _clearedGridCell(layer, o, count) {
        const info = this._clearedHeldOrdinals(layer);
        if (!info || count !== info.real) return null;
        const cell = this._clearedSocaSegments(layer, count, info, { stored: false, cuts: false })
            .find(s => s.start <= o && o <= s.end);
        if (!cell) return null;
        return { start: cell.start, size: cell.end - cell.start + 1, end: cell.end };
    }

    // The tails of multi `socaNum` of `layer` (its `legs` real circuits)
    // where it holds a place: its stored tails (written for the real
    // circuits when the clear took the others out), or the natural ones,
    // less the held places'. Null where it holds none.
    _clearedSocaTails(layer, socaNum, legs) {
        const info = this._clearedHeldOrdinals(layer);
        if (!info) return null;
        const seg = this._socaSegments(layer, info.real).find(s => s.index === Number(socaNum));
        if (!seg || !seg.heldAt || !seg.heldAt.length || seg.tails.length !== (Number(legs) || 0)) return null;
        const size = this.socaBoxSize(layer, seg.index);
        const saved = ((layer && layer.powerSocaPhasePos) || {})[seg.index];
        if (Array.isArray(saved) && saved.length === seg.tails.length
                && saved.every(p => Number.isInteger(p) && p >= 1 && p <= size)
                && new Set(saved).size === saved.length) {
            return saved.slice().sort((a, b) => a - b);
        }
        return seg.tails.slice();
    }

    // The tail held place `num` keeps: the one it had while its multi
    // keeps the tails written for it, else its place in order (a split or
    // a plug that dealt the multi again dropped those tails, and its other
    // circuits read their places in order too).
    _clearedPlaceTail(layer, num, seg, f) {
        const rec = this._clearedPlaces(layer)[num] || {};
        const saved = ((layer && layer.powerSocaPhasePos) || {})[seg.index];
        const kept = Array.isArray(saved) && saved.length === Math.max(0, seg.end - seg.start + 1);
        return kept && Number.isInteger(rec.tail) && rec.tail >= 1 && !saved.includes(rec.tail)
            ? rec.tail : f - seg.fullStart + 1;
    }

    // The label of cleared circuit `num` not drawn yet: its multi's name
    // and the tail its place holds. Null for any other number.
    _clearedHeldLabel(layer, num, nm, tpl) {
        const info = this._clearedHeldOrdinals(layer);
        const n = parseInt(num, 10);
        if (!info || !info.open.includes(n)) return null;
        const f = info.held[info.open.indexOf(n)];
        const seg = this._socaSegments(layer, info.real).find(s => s.fullStart <= f && f <= s.fullEnd);
        if (!seg) return null;
        const tail = this._clearedPlaceTail(layer, n, seg, f);
        const rec = nm && nm.socas ? nm.socas.get(seg.index) : null;
        const name = (rec && rec.name) || this._multiNameFor(layer, seg.index, (tpl.start || 1) + seg.index - 1,
            (layer.powerSocaDistro || {})[seg.index] || null, tpl, this.getDistros());
        return name ? `${name}${tpl.sep}${tail}${tpl.suffix}` : null;
    }

    // Before circuits `want` of `owner` are cleared: where each stands -
    // its real place (`ords`), whether its multi starts or ends at it and
    // its tail (`places`) - and every multi with the tails it shows now.
    _clearedPlaceFacts(owner, want) {
        const circuits = this.screenCircuits(owner) || [];
        const count = circuits.length;
        const segs = this._socaSegments(owner, count);
        const nm = this._powerNaming(owner);
        const info = this._clearedHeldOrdinals(owner);
        const m = info ? this._clearedMaps(count, info) : null;
        const out = { count, ords: [], places: {}, segs, shown: new Map() };
        segs.forEach(s => {
            const rec = nm.socas.get(s.index);
            if (rec && Array.isArray(rec.positions)) out.shown.set(s.index, rec.positions.slice());
        });
        want.forEach(n => {
            const o = circuits.findIndex(c => Number(c.num) === n) + 1;
            const s = o ? segs.find(x => x.start <= o && o <= x.end) : null;
            if (!s) return;
            out.ords.push(o);
            const f = m ? m.fullOf[o] : o;
            const fs = s.fullStart || s.start;
            const fe = s.fullEnd || s.end;
            const slot = nm.slots.get(n);
            out.places[n] = { start: f === fs, end: f === fe,
                              tail: slot && Number.isInteger(slot.tail) ? slot.tail : null };
        });
        return out;
    }

    // The clear itself, on the multis: the cleared circuits come out of the
    // stored splits and each multi's stored tails (the tails its other
    // circuits show now are written for them, so none moves), and their
    // places are recorded. Model only.
    _clearedTakeOut(owner, facts) {
        const ords = facts.ords.slice().sort((a, b) => a - b);
        const gone = new Set(ords);
        if (Array.isArray(owner.powerSocaSplits)) {
            owner.powerSocaSplits = [...new Set(owner.powerSocaSplits.map(p => parseInt(p, 10))
                .filter(p => Number.isFinite(p) && !gone.has(p))
                .map(p => p - ords.filter(o => o <= p).length).filter(p => p >= 1))]
                .sort((a, b) => a - b);
        }
        facts.segs.forEach(s => {
            const mine = [];
            for (let o = s.start; o <= s.end; o++) mine.push(o);
            if (!mine.some(o => gone.has(o))) return;
            const shown = facts.shown.get(s.index);
            if (!Array.isArray(shown) || shown.length !== mine.length) return;
            const keep = shown.filter((_, k) => !gone.has(mine[k]));
            const pos = owner.powerSocaPhasePos || (owner.powerSocaPhasePos = {});
            if (keep.length) pos[s.index] = keep;
            else delete pos[s.index];
        });
        const st = owner.powerCleared;
        owner.powerCleared = { ...st, places: { ...this._clearedPlaces(owner), ...facts.places } };
        this._circuitTailCache = null;
    }

    // Cleared number `num` of `owner` gets its first cabinet (a click), or
    // already has it (pattern fill, an arrow key, a paste: _clearedNormalize
    // finds it at the next step): the place becomes a circuit right there.
    // Its cuts become stored splits, the stored splits after it move along
    // one circuit, and its tail joins its multi's stored tails, so its
    // multi, its socket and every other circuit's stay as they were. What
    // the take wrote is kept on the place (`taken`), so a circuit emptied
    // again gets its place back (_clearedUntake). Model only.
    _clearedPlaceTaken(owner, num) {
        const n = parseInt(num, 10);
        const rec = this._clearedPlaces(owner)[n];
        if (!rec || rec.taken || !this.isClearedRunNum(owner, 'power', n)) return;
        const info = this._clearedHeldOrdinals(owner, n);
        if (!info || !info.open.includes(n)) return;
        const f = info.held[info.open.indexOf(n)];
        const m = this._clearedMaps(info.real, info);
        const r = m.realBefore[f];
        const seg = this._clearedSocaSegments(owner, info.real, info)
            .find(s => s.fullStart <= f && f <= s.fullEnd);
        const added = [];
        const pts = this._socaSplitPoints(owner, info.real).map(p => (p > r ? p + 1 : p));
        if (!rec.grown) {
            if (rec.start && r >= 1 && !pts.includes(r)) { pts.push(r); added.push(r); }
            if (rec.end && !pts.includes(r + 1)) { pts.push(r + 1); added.push(r + 1); }
        }
        if (pts.length || Array.isArray(owner.powerSocaSplits)) {
            owner.powerSocaSplits = [...new Set(pts)].sort((a, b) => a - b);
        }
        // (a multi reading its tails in order goes on reading them so: the
        // place's own tail is its place in order)
        let wrote = null;
        const L = seg ? Math.max(0, seg.end - seg.start + 1) : 0;
        const pos = owner.powerSocaPhasePos || {};
        if (seg && Array.isArray(pos[seg.index]) && pos[seg.index].length === L) {
            const size = this.socaBoxSize(owner, seg.index);
            const real = pos[seg.index].slice();
            let t = this._clearedPlaceTail(owner, n, seg, f);
            // one more number after the cleared ones: the socket right
            // after the circuit before it, the circuits after it moving
            // down one (their stored sockets read in order)
            if (rec.grown) {
                const sorted = real.slice().sort((a, b) => a - b);
                const before = Math.max(0, r - seg.start + 1);
                t = (before ? sorted[before - 1] : 0) + 1;
            }
            if (real.includes(t) || t > size) {
                const before = real.filter(x => x < t);
                t = (before.length ? Math.max(...before) : 0) + 1;
                while (real.includes(t) && t < size) t += 1;
            }
            pos[seg.index] = [...real, t].sort((a, b) => a - b);
            wrote = t;
        }
        const places = { ...this._clearedPlaces(owner) };
        places[n] = { ...rec, taken: { added, tail: wrote, index: seg ? seg.index : null } };
        owner.powerCleared = { ...owner.powerCleared, places };
        this._circuitTailCache = null;
    }

    // Cleared number `num` was drawn (taken) and is empty again (Clear
    // Circuit while it is redrawn): it is a held place once more. Its
    // multi's cuts around it become its own again (a stored split before
    // it or after it), the stored splits after it move back one circuit,
    // and its tail leaves its multi's stored tails. Model only.
    _clearedUntake(owner, num) {
        const n = parseInt(num, 10);
        const rec = this._clearedPlaces(owner)[n];
        if (!rec || !rec.taken) return;
        const real = (this.screenCircuits(owner) || []).map(c => Number(c.num));
        const r = real.filter(x => x < n).length;
        const pre = this._socaSplitPoints(owner, null);
        const start = pre.includes(r) && r >= 1;
        const end = pre.includes(r + 1);
        const next = pre.filter(s => s !== r + 1).map(s => (s > r + 1 ? s - 1 : s)).filter(s => s >= 1);
        if (pre.length || Array.isArray(owner.powerSocaSplits)) {
            owner.powerSocaSplits = [...new Set(next)].sort((a, b) => a - b);
        }
        const t = rec.taken;
        const pos = owner.powerSocaPhasePos;
        if (pos && Number.isInteger(t.tail) && Array.isArray(pos[t.index]) && pos[t.index].includes(t.tail)) {
            pos[t.index] = pos[t.index].filter(x => x !== t.tail);
        }
        const places = { ...this._clearedPlaces(owner) };
        const back = { start: rec.grown ? false : start, end: rec.grown ? false : end,
                       tail: Number.isInteger(t.tail) ? t.tail : (rec.tail != null ? rec.tail : null) };
        if (rec.grown) back.grown = true;
        places[n] = back;
        owner.powerCleared = { ...owner.powerCleared, places };
        this._circuitTailCache = null;
    }

    // Before every history step (saveState): a cleared number drawn by any
    // path takes its place, and one emptied again gets it back, so the
    // multis read the same however its cabinets came or went.
    _clearedNormalize() {
        if (!this.project) return;
        (this.project.layers || []).forEach(l => {
            if (!l || !l.powerCleared || this._layerLocked(l)) return;
            const st = this.getClearedRuns(l, 'power');
            if (!st) return;
            const open = this._clearedOpenNums(l, 'power');
            const places = this._clearedPlaces(l);
            st.nums.forEach(n => {
                const rec = places[n];
                if (!rec) return;
                const drawn = !open.includes(n);
                if (drawn && !rec.taken) this._clearedPlaceTaken(l, n);
                else if (!drawn && rec.taken) this._clearedUntake(l, n);
            });
        });
    }

    // The close-up of `owner`: the places its unused cleared numbers held
    // go. Every multi keeps the circuits it has, its distro, its number and
    // each circuit's socket (_rebuildSocaStores, the Clear Circuit rule); a
    // multi left with none goes. Model only. True when it ran.
    _dropHeldPlaces(owner) {
        const info = this._clearedHeldOrdinals(owner);
        if (!info) return false;
        const segs = this._socaSegments(owner, info.real);
        const nums = (this.screenCircuits(owner) || []).map(c => Number(c.num));
        const nm = this._powerNaming(owner);
        const assign = owner.powerSocaDistro || {};
        const olds = segs.map(s => {
            const circ = s.end >= s.start ? nums.slice(s.start - 1, s.end) : [];
            const rec = nm.socas.get(s.index);
            const tails = new Map();
            if (rec && Array.isArray(rec.positions) && rec.positions.length === circ.length) {
                circ.forEach((c, k) => tails.set(c, rec.positions[k]));
            }
            return { s, circ, keep: circ.slice(), fed: !!assign[s.index],
                     distroId: assign[s.index] || null,
                     number: rec ? parseInt(rec.number, 10) : NaN, tails };
        });
        const FIELDS = ['powerSocaDistro', 'powerSocaLengths', 'powerSocaPhasePos',
                        'powerSocaPhaseOffset', 'powerSocaNames', 'powerSocaNumber'];
        const snap = {};
        FIELDS.forEach(f => { snap[f] = { ...(owner[f] || {}) }; });
        // A multi on no distro reads its tails in order again: the gaps the
        // places left close up with the numbers. One on a distro keeps
        // every circuit on its socket.
        olds.forEach(o => {
            if (o.fed || !o.s.heldAt || !o.s.heldAt.length) return;
            delete snap.powerSocaPhasePos[o.s.index];
            o.tails = new Map();
        });
        // (the multis written read the real circuits alone)
        const st = owner.powerCleared;
        owner.powerCleared = null;
        try {
            this._circuitTailCache = null;
            this._rebuildSocaStores(owner, olds, snap);
        } finally {
            owner.powerCleared = st;
            this._circuitTailCache = null;
        }
        return true;
    }

    // ── Copies ────────────────────────────────────────────────────────────

    // A copied screen's cleared store: its cells re-aimed at the copy's
    // peers the way its drawn paths are (copyPathsForNewOwner). Null when
    // nothing is cleared.
    _copyClearedRuns(raw, sourceOwnerId, idMap) {
        if (!raw || typeof raw !== 'object' || !Array.isArray(raw.nums) || !raw.nums.length) return null;
        const cells = this.copyPathsForNewOwner({ c: Array.isArray(raw.cells) ? raw.cells : [] },
            sourceOwnerId, idMap).c || [];
        const out = { nums: raw.nums.slice(), cells };
        if (raw.places && typeof raw.places === 'object') out.places = JSON.parse(JSON.stringify(raw.places));
        return out;
    }

    // ── The binder ────────────────────────────────────────────────────────

    // The warnings a binder prints for `layers` (one screen, or a wall's
    // members): cleared panels not drawn yet, power or data.
    clearedRunsNotes(layers, kind) {
        const seen = new Set();
        let n = 0;
        (this.project.layers || []).forEach(owner => {
            if (!owner || !owner[CLEARED_KEY[kind]]) return;
            this.clearedUnwiredHits(owner, kind).forEach(h => {
                if (!(layers || []).some(l => l && l.id === h.layer.id)) return;
                const k = this.getScopedPanelKey(h.layer.id, h.panel);
                if (seen.has(k)) return;
                seen.add(k);
                n += 1;
            });
        });
        if (!n) return [];
        return [kind === 'power'
            ? _tn('{n} panel cleared from circuits is not drawn yet, so it carries no power.',
                '{n} panels cleared from circuits are not drawn yet, so they carry no power.', n)
            : _tn('{n} panel cleared from ports is not drawn yet, so it carries no data.',
                '{n} panels cleared from ports are not drawn yet, so they carry no data.', n)];
    }
}

for (const k of Object.getOwnPropertyNames(_ClearRuns.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_ClearRuns.prototype, k));
    }
}
