// app-idm-locator: the IDM Locator tab. A cabinet is built from modules
// (2, 4, 16 ...); when one goes bad the crew marks it here, and Output to
// Display puts the marks on a second monitor so the module can be found on
// the real wall. The view draws each canvas exactly like the Pixel Map, with
// every cabinet's module grid and the marks over it (canvas-idm.js).
//
// Each screen keeps its block on the layer:
//   idm: {modulesX, modulesY, marks: {"col,row,mx,my": {style, color}},
//         swapped: {"col,row,mx,my": {style, color, n}}}
// modulesX / modulesY are one cabinet's modules across and down (1 x 1 by
// default - the whole cabinet one module); a mark is keyed by the cabinet's
// grid column and row and the module's column and row inside the full
// cabinet, and keeps its own style ('color' fills the module, 'x' draws an
// X corner to corner) and color. `swapped` holds the modules checked
// Swapped on the swap list (owner, 2026-11-24): the mark as it was, off the
// wall, with its order number `n` (newest the highest); unchecked, it is a
// mark again. It is there only when something is swapped. The server's
// app.sanitize_idm holds the shape (and drops marks a geometry change leaves on nothing); idmSanitize
// below is its twin, so a restore never comes back "repaired".
//
// Every edit - a click, a drag stroke, a module count, a clear - goes
// through updateLayers like any other layer edit: it saves, reaches the
// other machines on the LAN as layer_updated, and is one undo step. Copies
// keep the module layout but never the marks (a copy is another physical
// wall: idmCopyLayout, app-clipboard stripScreenFeeds, the server's
// strip_copied_idm_marks); a preset keeps the layout and never the marks.
// Nothing here exports, prints or reaches the 3D view.
//
// The FIELD: the tab draws every screen in one solid color (the crew puts it
// on the real wall to spot dead pixels and bad modules) with a border style
// drawn into the raster - project.idmField = {color, border, moduleIds},
// canvas-idm.js draws it. moduleIds (the Module ID switch) labels every
// module in the screen's Cabinet ID style over its cabinet's module grid
// (A1, B1 ... starting again in every cabinet), in the app and on the wall,
// placed where the screen's Cabinet ID labels are. View state, not an edit: it saves with the
// show and reaches every client on the LAN (PUT /api/project/idm-field,
// `idm_field_updated`), but it is never an undo step - every history entry
// is stamped with the field as it changes, so an undo never puts an older
// one back.
//
// The COLORS ride in the same block, one set for the show: the Module ID
// label color, the module and cabinet edge colors, the shade level (a
// color or a percent of the field) and the saved mark colors beside the
// toolbar's mark swatch (labelColor, moduleEdgeColor, cabinetEdgeColor,
// shade, markPresets). Each key is there only when the crew set it: missing
// is Auto, drawn exactly as before (canvas-idm idmBorderInks). A chosen
// color is drawn as chosen; pure black gets a note in the panel. The
// field itself is never pure black (owner, 2026-11-24): the Black field
// color went when Swap mode came, and a show saved with it opens on the
// default field (idm-core idmFieldSanitize, app.sanitize_idm_field).
//
// SWAP MODE (owner, 2026-11-24): a switch at the top of the swap list, on
// the computer and on the phone, with the quick colors (white, red, green,
// blue) and a custom swatch under it (owner, 2026-11-30; the app's color
// picker opens on the swatch). On, the wall goes black and only the
// modules still to swap - marked and not checked Swapped - are lit, filled
// solid in its one color (white unless picked); a check turns that module
// dark, an uncheck lights it again. Whole wall beside the switch lights
// every module of every screen in that color instead, to check a new
// module against its neighbors; neither switch ever moves the other.
// Nothing else draws in Swap mode (canvas-idm.js idmSwapSpec):
// no field, borders, labels, highlight or mouse arrow, and the arrows, the
// pad, a controller, a click and Space move and mark nothing - they say
// so instead. Whole wall works with Swap mode off too (owner,
// 2026-12-02): every module lit in the color and nothing else, and moves
// and marks wait the same way, saying Whole wall is on (_idmSwapLit);
// switched off, the wall, its marks and the highlight are as they were.
// Each stays on until it is switched off, wherever the app goes, with a
// tag at the top of this panel (a click takes you to the switch). The
// project keeps both as idmSwap = {on, color, whole}, saved with the
// show and sent to every page (PUT /api/project/idm-swap,
// `idm_swap_updated`). Unlike the field it is an edit: switching it and
// picking its color are undo steps, here and (as another page's change)
// on every other computer.
//
// The LIVE HIGHLIGHT: the module the crew is pointing at - by mouse (hover),
// by the arrow keys, or from a tablet at the wall (a tap, or the arrow pad in
// the panel). It lives on the project as project.idmHighlight = {layerId,
// key} (or null) like the field: view state, never an undo step (every
// history entry is stamped with it as it moves). It goes to every client
// over Socket.IO (`idm_highlight`, throttled, the last mover wins) and the
// server keeps it, so the machine driving the wall shows a highlight moved
// from a tablet, a client that connects or reloads later shows it at once,
// and a saved show opens with it. It is a steady outline round the module,
// in the view and on the wall, never a blink (canvas-idm.js
// renderIdmHighlight); a move refreshes the output window by laying the
// highlight over its last frame (app-output-display.js), not by rendering
// it again, and nothing redraws while it stands still. A highlight the mouse put there goes when the mouse
// leaves the modules (off every module, or out of the view), so the wall
// shows nothing while the mouse is not on a panel; the next arrow key, pad
// step or Mark button picks up from the module it left. A highlight from
// the keys, the pad, a controller or a tablet stays until Esc or Clear
// highlight. Any highlight goes when its screen or module does. A tap of Space marks it; Space held with a
// drag pans the view like every other tab and marks nothing. A held arrow
// key repeats, faster the longer it is held, and stops the moment it is
// let go, another key is pressed or the window loses focus (_idmHoldKey).
//
// The MOUSE ON THE WALL: while the mouse is over a canvas of this view, an
// arrow sits at the same point on every IDM output of that canvas, laid on
// with the highlight (never a render). Per viewer, on unless Show mouse on
// wall is off; the tablet's tap is the highlight, so it sends no arrow.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, isTypingTarget } from './helpers.js';
import {
    idmCount, idmColor, idmKey, idmMarkOf, idmShadeLevel, idmFieldSanitize, idmHighlightOf,
    idmMarkCount as markCount, idmTargetOf, idmStepFrom, idmStartModule, idmDescribe, idmMarkGroups,
    idmBlockOf, idmApplyMark, idmApplySwapped, idmApplyUnswapped, idmCanvasIdOf,
    idmSwappedGroups, idmSwappedOf, idmSwappedCount as swappedCount, idmRowsFromPicks, ROWS_FROM, idmClearListPlan,
    DEFAULT_COLOR, FIELD_BORDERS, COLOUR_KEYS, PRESETS_MAX, ARROWS, idmSwapOf, idmRowsFrom, idmRowsFromPeers,
    FIELD_NO_BLACK,
} from './idm-core.js';
import { idmHoldStart } from './idm-pad.js';

// The tests and the other modules read these from here, as they always have.
export { idmColor, idmFieldSanitize };

const STYLE_KEY = 'lrdIdmMarkStyle';
const COLOR_KEY = 'lrdIdmMarkColor';
// Show the mouse on the wall (per viewer, on unless turned off).
const POINTER_KEY = 'lrdIdmPointer';
// The swap list's Front / Back switch (per viewer, Front unless turned).
export const SIDE_KEY = 'lrdIdmListSide';
// A Space press held longer than this, or with a press of the mouse in it,
// is a pan (or nothing), never a mark: only a tap marks.
const SPACE_TAP_MS = 500;
const FIELD_PUT_MS = 150;
// The saved mark colors a show starts with.
const PRESETS_DEFAULT = ['#ff1a1a', '#ffff00', '#00ffff', '#ff00ff', '#ff8000'];
// The live highlight: the least time between two sends to the other
// clients (25 a second).
const SEND_MS = 40;
// Swap mode's color, dragged in the picker: the save waits this long
// after the last move, and the drag is one undo step.
const SWAP_PUT_MS = 150;
// Swap mode and Whole wall refuse a move or a mark with a note, at most
// this often.
const SWAP_NOTE_MS = 2500;
// How often a black field pick says why it is refused (_idmPickField).
const BLACK_NOTE_MS = 3000;
// The tag's tooltip: Swap mode on (with or without Whole wall), or Whole
// wall on alone (_idmSyncSwap). index.html carries the first.
const SWAP_TAG_TIP = _tk('Swap mode is on, The wall is black but for the modules still to swap. Click to go to the switch above the swap list and turn it off.');
const WHOLE_TAG_TIP = _tk('Whole wall is on, Every module is lit in one color and nothing else shows, so the highlight and marking wait. Click to go to the Whole wall switch above the swap list and turn it off.');
// A held arrow key (owner, 2026-11-24): the hold steps on its own timer,
// speeding up (idm-pad.js idmHoldStart), not at the system's key repeat.
// The system repeats a held key at least every second or so, so a hold
// that hears nothing of its key for this long was let go where the page
// could not see it, and stops.
const HOLD_LOST_MS = 1250;
// The tablet layout: the IDM Locator tab on a narrow window or a touch
// screen (style.css carries the same query).
const COMPACT_QUERY = '(max-width: 1100px), (pointer: coarse)';

function idmValidKeys(layer, modulesX, modulesY) {
    const r = window.canvasRenderer;
    const keys = new Set();
    if (!r || typeof r.idmModuleCells !== 'function') return keys;
    const seen = r._idmVisibleLookup(layer);
    for (const panel of (layer.panels || [])) {
        if (!panel) continue;
        for (const c of r.idmModuleCells(layer, panel, modulesX, modulesY, seen)) {
            keys.add(r.idmCellKey(panel, c));
        }
    }
    return keys;
}

// The client's copy of app.sanitize_idm: the same block for the same input
// against the same screen. null when `value` is not a block or the layer is
// not a screen.
export function idmSanitize(value, layer) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    if (!layer || (layer.type || 'screen') !== 'screen') return null;
    const out = { modulesX: idmCount(value.modulesX), modulesY: idmCount(value.modulesY), marks: {} };
    const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0;
    let valid = null;
    const raw = value.marks;
    if (isMap(raw)) {
        valid = idmValidKeys(layer, out.modulesX, out.modulesY);
        Object.keys(raw).forEach(key => {
            const k = idmKey(key);
            const mark = raw[key];
            if (!k || !valid.has(k) || !mark || typeof mark !== 'object' || Array.isArray(mark)) return;
            out.marks[k] = idmMarkOf(mark);
        });
    }
    const rawS = value.swapped;
    if (isMap(rawS)) {
        if (!valid) valid = idmValidKeys(layer, out.modulesX, out.modulesY);
        const swapped = {};
        Object.keys(rawS).forEach(key => {
            const k = idmKey(key);
            const entry = rawS[key];
            if (!k || !valid.has(k) || out.marks[k] || !entry || typeof entry !== 'object' || Array.isArray(entry)) return;
            swapped[k] = idmSwappedOf(entry);
        });
        if (Object.keys(swapped).length) out.swapped = swapped;
    }
    return out;
}

// What a copy of `layer` carries: its module layout, no marks. Undefined
// when the screen never had a block (the copy then has none either).
export function idmCopyLayout(layer) {
    if (!layer || !layer.idm || typeof layer.idm !== 'object' || Array.isArray(layer.idm)) return undefined;
    return { modulesX: idmCount(layer.idm.modulesX), modulesY: idmCount(layer.idm.modulesY), marks: {} };
}

class _IdmLocator {
    _idmState() {
        if (!this._idmS) {
            let style = 'color';
            let color = DEFAULT_COLOR;
            let pointerOn = true;
            let side = 'front';
            try {
                style = localStorage.getItem(STYLE_KEY) === 'x' ? 'x' : 'color';
                color = idmColor(localStorage.getItem(COLOR_KEY)) || DEFAULT_COLOR;
                pointerOn = localStorage.getItem(POINTER_KEY) !== '0';
                side = localStorage.getItem(SIDE_KEY) === 'back' ? 'back' : 'front';
            } catch (_) { /* storage blocked: the defaults */ }
            this._idmS = {
                active: false, wired: false, style, color, side,
                stroke: null,
                fieldsKey: '', listKey: '', fieldUiKey: '', readoutKey: '', presetsKey: '',
                // Swap mode: what its switch shows, its color's save held
                // back while it is dragged, its last note (_idmSwapRefuses)
                swapUiKey: '', swapTimer: null, swapPending: null, swapNoteAt: 0,
                // the field's PUT, held back while a color is dragged
                fieldTimer: null, fieldPending: null,
                // the one-off look that drops a highlight whose module has
                // gone (the highlight itself is project.idmHighlight - _idmHl)
                dropTimer: null,
                sendTimer: null, lastSend: 0, cabinetJump: false,
                // the last pointer's kind ('mouse', 'touch', 'pen') and when
                lastPointer: '', lastPointerAt: 0,
                // a Space press that may yet be a tap (_idmKeyDown): {at}
                spaceTap: null,
                // the mouse on the wall: {canvasId, x, y} in workspace
                // coordinates or null, its switch, the frame it waits for
                // and the canvases that frame redraws
                pointer: null, pointerOn, pointerFrame: 0, pointerCanvases: null, leaveBound: false,
                origin: 'idm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
            };
        }
        return this._idmS;
    }

    // ── wiring ────────────────────────────────────────────────────────────

    // Once, from setupEventListeners (app-core).
    _idmWire() {
        const st = this._idmState();
        if (st.wired) return;
        st.wired = true;
        const on = (id, ev, fn) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener(ev, fn);
        };
        document.querySelectorAll('[data-idm-style]').forEach(btn => {
            btn.addEventListener('click', () => this._idmSetStyle(btn.dataset.idmStyle));
        });
        on('idm-color', 'input', (e) => this._idmSetColor(e.target.value));
        on('idm-color', 'change', (e) => this._idmSetColor(e.target.value));
        on('idm-clear-screen', 'click', () => this._idmClearSelected());
        on('idm-clear-all', 'click', () => this._idmClearAll());
        on('idm-clear-list', 'click', (e) => {
            this._idmBlurButton(e.currentTarget);
            this._idmClearList();
        });
        on('idm-modules-x', 'change', () => this._idmCommitModules());
        on('idm-modules-y', 'change', () => this._idmCommitModules());
        // The swap list and the Swapped list under it: a row's words find
        // the module, its checkbox moves it from one list to the other.
        ['idm-list', 'idm-swapped-list'].forEach(id => {
            on(id, 'click', (e) => {
                // a screen's Rows from switch, in its heading
                const rows = e.target.closest('[data-idm-rows]');
                if (rows) {
                    this._idmSetRowsFrom(Number(rows.dataset.idmLayer), rows.dataset.idmRows);
                    this._idmBlurButton(rows);
                    return;
                }
                // the Swapped checkbox is its own (the change below)
                if (e.target.closest('.idm-swap')) return;
                const row = e.target.closest('[data-idm-key]');
                if (!row) return;
                this._idmGoToRow(Number(row.dataset.idmLayer), row.dataset.idmKey);
            });
            on(id, 'change', (e) => {
                const box = e.target.closest('[data-idm-swap]');
                const row = box && box.closest('[data-idm-key]');
                if (!row) return;
                this._idmSetSwapped(Number(row.dataset.idmLayer), row.dataset.idmKey, box.checked);
                this._idmBlurButton(box);
            });
        });
        document.querySelectorAll('[data-idm-side]').forEach(btn => {
            btn.addEventListener('click', () => {
                this._idmSetSide(btn.dataset.idmSide);
                this._idmBlurButton(btn);
            });
        });
        // Swap mode: its switch, its swatch (the app's color picker opens
        // on it) and the tag at the top of the panel, which takes you to
        // the switch.
        on('idm-swap-mode', 'click', (e) => {
            this._idmSetSwap({ on: !this._idmSwapNow().on });
            this._idmBlurButton(e.currentTarget);
        });
        on('idm-swap-whole', 'click', (e) => {
            this._idmSetSwap({ whole: !this._idmSwapNow().whole });
            this._idmBlurButton(e.currentTarget);
        });
        document.querySelectorAll('[data-idm-swap-color]').forEach(btn => {
            btn.addEventListener('click', () => {
                this._idmSetSwap({ color: btn.dataset.idmSwapColor });
                this._idmBlurButton(btn);
            });
        });
        on('idm-swap-color', 'input', (e) => this._idmSetSwap({ color: e.target.value }, { soon: true }));
        on('idm-swap-color', 'change', (e) => this._idmSetSwap({ color: e.target.value }));
        on('idm-swap-tag', 'click', (e) => {
            this._idmBlurButton(e.currentTarget);
            this._idmShowSwapSwitch();
        });
        // The field: the quick colors, the custom swatch (the app's color
        // picker opens on it), the border styles.
        document.querySelectorAll('[data-idm-field]').forEach(btn => {
            btn.addEventListener('click', () => {
                this._idmSetField({ color: btn.dataset.idmField });
                this._idmBlurButton(btn);
            });
        });
        on('idm-field-custom', 'input', (e) => this._idmPickField(e.target, true));
        on('idm-field-custom', 'change', (e) => this._idmPickField(e.target, false));
        document.querySelectorAll('[data-idm-border]').forEach(btn => {
            btn.addEventListener('click', () => {
                this._idmSetField({ border: btn.dataset.idmBorder });
                this._idmBlurButton(btn);
            });
        });
        on('idm-module-ids', 'click', (e) => {
            this._idmSetField({ moduleIds: !this._idmFieldNow().moduleIds });
            this._idmBlurButton(e.currentTarget);
        });
        // The Colors: each row's Default button and swatch (the app's color
        // picker opens on it), the shade's percent.
        document.querySelectorAll('[data-idm-auto]').forEach(btn => {
            btn.addEventListener('click', () => {
                this._idmSetField({ [btn.dataset.idmAuto]: null });
                this._idmBlurButton(btn);
            });
        });
        document.querySelectorAll('input[data-idm-color]').forEach(input => {
            const key = input.dataset.idmColor;
            input.addEventListener('input', () => this._idmSetField({ [key]: input.value }, { soon: true }));
            input.addEventListener('change', () => this._idmSetField({ [key]: input.value }));
        });
        on('idm-shade-percent', 'change', () => this._idmCommitShadePercent());
        // The saved mark colors beside the mark swatch: a click picks one,
        // its x or a right-click removes it, + saves the mark color.
        const presets = document.getElementById('idm-mark-presets');
        if (presets) {
            presets.addEventListener('click', (e) => {
                const del = e.target.closest('[data-idm-preset-del]');
                if (del) {
                    this._idmRemovePreset(del.dataset.idmPresetDel);
                    return;
                }
                const pick = e.target.closest('[data-idm-preset]');
                if (pick) {
                    this._idmSetColor(pick.dataset.idmPreset);
                    this._idmBlurButton(pick);
                }
            });
            presets.addEventListener('contextmenu', (e) => {
                const pick = e.target.closest('[data-idm-preset]');
                if (!pick) return;
                // This right-click is the preset's: the app's own menu
                // never hears it.
                e.preventDefault();
                e.stopPropagation();
                if (typeof this.hideContextMenu === 'function') this.hideContextMenu();
                this._idmRemovePreset(pick.dataset.idmPreset);
            });
        }
        on('idm-preset-add', 'click', (e) => {
            this._idmAddPreset();
            this._idmBlurButton(e.currentTarget);
        });
        // The highlight pad: arrows, the cabinet jump, Mark, Clear.
        document.querySelectorAll('[data-idm-step]').forEach(btn => {
            btn.addEventListener('click', () => {
                this._idmStep(btn.dataset.idmStep, this._idmState().cabinetJump);
                this._idmBlurButton(btn);
            });
        });
        on('idm-pad-cabinet', 'click', (e) => {
            st.cabinetJump = !st.cabinetJump;
            this._idmSyncPad();
            this._idmBlurButton(e.currentTarget);
        });
        on('idm-pad-mark', 'click', (e) => {
            this._idmMarkHighlight();
            this._idmBlurButton(e.currentTarget);
        });
        on('idm-pad-clear', 'click', (e) => {
            this._idmClearHighlight();
            this._idmBlurButton(e.currentTarget);
        });
        on('idm-pointer', 'click', (e) => {
            this._idmSetPointerOn(!this._idmState().pointerOn);
            this._idmBlurButton(e.currentTarget);
        });
        // A held arrow key (_idmHoldKey): its release, any other key, the
        // window losing focus or the page hidden ends the hold at once.
        window.addEventListener('keyup', (e) => {
            const h = st.hold;
            if (h && (e.key === h.key || e.code === h.code)) this._idmHoldStop();
        }, true);
        window.addEventListener('keydown', (e) => {
            const h = st.hold;
            if (!h) return;
            if (e.key === h.key && e.repeat) h.seen = Date.now();
            else if (e.key !== h.key) this._idmHoldStop();
        }, true);
        window.addEventListener('blur', () => this._idmHoldStop());
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') this._idmHoldStop();
        });
        // What kind of pointer pressed last: a tap on a touch screen moves
        // the highlight, it never marks (_idmPointerDown).
        document.addEventListener('pointerdown', (e) => {
            st.lastPointer = e.pointerType || '';
            st.lastPointerAt = Date.now();
        }, true);
        if (this.socket && typeof this.socket.on === 'function') {
            this.socket.on('idm_field_updated', (data) => {
                if (!data || data.origin === st.origin) return;
                this._idmAdoptField(idmFieldSanitize(data.field));
            });
            this.socket.on('idm_swap_updated', (data) => {
                if (!data || data.origin === st.origin) return;
                this._idmAdoptSwap(data.swap);
            });
            this.socket.on('idm_highlight', (data) => {
                if (!data || data.origin === st.origin) return;
                const id = data.layerId;
                this._idmSetHighlight(id === null || id === undefined ? null : Number(id),
                    typeof data.key === 'string' ? data.key : null, { send: false });
            });
        }
        if (typeof window.matchMedia === 'function') {
            const mq = window.matchMedia(COMPACT_QUERY);
            if (mq.addEventListener) mq.addEventListener('change', () => { if (st.active) this._idmRelayout(true); });
        }
        this._idmSyncToolbar();
        this._idmSyncPad();
        // A game controller (app-idm-gamepad.js).
        if (typeof this._idmPadWire === 'function') this._idmPadWire();
        // The phone page's QR code (app-idm-phone.js).
        if (typeof this._idmPhoneWire === 'function') this._idmPhoneWire();
    }

    // A button that took focus from a click lets it go, so Space and the
    // arrows keep driving the highlight instead of pressing it again.
    _idmBlurButton(btn) {
        if (btn && document.activeElement === btn && typeof btn.blur === 'function') btn.blur();
    }

    // The view-tab click (app-wiring _wireViewTabs).
    _idmSetActive(on) {
        const st = this._idmState();
        st.active = !!on;
        const bar = document.getElementById('idm-toolbar');
        if (bar) bar.hidden = !st.active;
        // The tablet layout (style.css) keys off this class.
        const was = document.body.classList.contains('idm-tab');
        document.body.classList.toggle('idm-tab', st.active);
        if (was !== st.active) this._idmRelayout();
        if (!st.active) {
            this._idmHoldStop();
            st.stroke = null;
            st.spaceTap = null;
            if (window.canvasRenderer) window.canvasRenderer.isIdmPainting = false;
            this._idmPointerAt(null);
            this._idmRefreshReadout();
            // a controller is read only on this tab
            if (typeof this._idmPadRun === 'function') this._idmPadRun();
            return;
        }
        st.fieldsKey = '';
        st.listKey = '';
        st.fieldUiKey = '';
        st.readoutKey = '';
        st.swapUiKey = '';
        this._idmSyncToolbar();
        this._idmSyncPad();
        if (typeof this._idmPadRun === 'function') this._idmPadRun();
    }

    // The tablet layout hides the side panels it does not need, so the
    // canvas is sized again once the page has laid out - only when that
    // layout is (or was) in play, or `force` says the window crossed it.
    _idmRelayout(force = false) {
        const r = window.canvasRenderer;
        if (!r || typeof r.setupCanvas !== 'function') return;
        const compact = typeof window.matchMedia === 'function' && window.matchMedia(COMPACT_QUERY).matches;
        if (!force && !compact) return;
        const entering = compact && this._idmState().active;
        requestAnimationFrame(() => {
            try {
                r.setupCanvas();
                // On a tablet the wall fills the room the panels left.
                if (entering && typeof r.fitToView === 'function') r.fitToView();
            } catch (_) { /* no canvas yet */ }
        });
    }

    // canvas.js render() calls this after every designer redraw of the tab:
    // any edit, selection change, undo, load or LAN update ends in one. The
    // panel only touches the DOM when what it shows has changed.
    _idmOnRender() {
        this._idmRefreshPanel();
    }

    // ── the field ─────────────────────────────────────────────────────────

    _idmFieldNow() {
        return idmFieldSanitize(this.project && this.project.idmField);
    }

    // A change of color, border, the Module ID switch or one of the
    // Colors from this client: drawn at once, sent to the server (which
    // tells every other client). A Colors key set to null goes back to
    // Auto. `soon` holds the send back while a color is being dragged in
    // the picker.
    _idmSetField(patch, { soon = false } = {}) {
        const st = this._idmState();
        if (!this.project) return;
        const p = (patch && typeof patch === 'object') ? patch : {};
        const cur = this._idmFieldNow();
        const next = { ...cur };
        if (idmColor(p.color)) next.color = idmColor(p.color);
        if (FIELD_BORDERS.includes(p.border)) next.border = p.border;
        if (typeof p.moduleIds === 'boolean') next.moduleIds = p.moduleIds;
        COLOUR_KEYS.forEach(k => {
            if (!(k in p)) return;
            const c = idmColor(p[k]);
            if (c) next[k] = c;
            else if (p[k] === null) delete next[k];
        });
        if ('shade' in p) {
            const v = idmShadeLevel(p.shade);
            if (v !== null) next.shade = v;
            else if (p.shade === null) delete next.shade;
        }
        if (Array.isArray(p.markPresets)) next.markPresets = p.markPresets;
        if (p.rowsFrom && typeof p.rowsFrom === 'object') next.rowsFrom = p.rowsFrom;
        // the Match Show Look checkbox (app-look-turn.js): 'hung' or the Pixel Map look
        if (p.look === 'hung') next.look = 'hung';
        else if (p.look === 'pixel') delete next.look;
        const clean = idmFieldSanitize(next);
        const stored = this.project.idmField;
        const same = !!stored && JSON.stringify(idmFieldSanitize(stored)) === JSON.stringify(clean);
        if (same && !st.fieldPending) return;
        if (!same) this._idmAdoptField(clean);
        st.fieldPending = clean;
        clearTimeout(st.fieldTimer);
        st.fieldTimer = null;
        const send = () => {
            st.fieldTimer = null;
            const field = st.fieldPending;
            st.fieldPending = null;
            if (!field) return;
            sendClientLog('idm_field', field);
            fetch('/api/project/idm-field', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ field, origin: st.origin }),
            }).catch(() => {});
        };
        if (soon) st.fieldTimer = setTimeout(send, FIELD_PUT_MS);
        else send();
    }

    // A field color from the custom swatch: its input (`soon`) and its
    // change (the color picker sends both for every color it commits).
    // Pure black is never the field (owner, 2026-11-24: Swap mode is for a
    // black wall; 1.7.0 QA found the pick did nothing and said nothing): a
    // note says why, and the swatch goes back to the color the field has.
    _idmPickField(input, soon) {
        if (idmColor(input && input.value) !== FIELD_NO_BLACK) {
            this._idmSetField({ color: input.value }, { soon });
            return;
        }
        if (soon) return;
        const st = this._idmState();
        const kept = this._idmFieldNow().color;
        input.value = kept;
        // a slider held at black commits it on every move: one note
        const now = Date.now();
        if (st.blackNoteAt && now - st.blackNoteAt < BLACK_NOTE_MS) return;
        st.blackNoteAt = now;
        sendClientLog('idm_field_black_refused', { kept });
        this._toast(_t("Black can't be the field color: the modules would not show. Pick another color."));
    }

    // The field onto this window's project - and onto every history entry,
    // so no undo or redo ever brings an older field back (it is view state,
    // not an edit) and the next snapshot does not count it as a change.
    _idmAdoptField(field) {
        if (!this.project) return;
        const clean = idmFieldSanitize(field);
        this.project.idmField = { ...clean };
        (Array.isArray(this.history) ? this.history : []).forEach(entry => {
            if (entry && entry.project && typeof entry.project === 'object') {
                entry.project.idmField = { ...clean };
            }
        });
        this._idmSyncField(true);
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    // The panel's swatches, border buttons and Module ID switch say what
    // the project holds.
    _idmSyncField(force = false) {
        const st = this._idmState();
        const f = this._idmFieldNow();
        const key = JSON.stringify(f);
        if (!force && key === st.fieldUiKey) return;
        st.fieldUiKey = key;
        this._idmSyncColours(f);
        this._idmRenderPresets();
        let quick = false;
        document.querySelectorAll('[data-idm-field]').forEach(btn => {
            const on = btn.dataset.idmField === f.color;
            quick = quick || on;
            btn.classList.toggle('active', on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        const custom = document.getElementById('idm-field-custom');
        if (custom) {
            if (custom.value.toLowerCase() !== f.color) custom.value = f.color;
            const wrap = custom.closest('.idm-swatch-custom');
            if (wrap) wrap.classList.toggle('active', !quick);
        }
        document.querySelectorAll('[data-idm-border]').forEach(btn => {
            const on = btn.dataset.idmBorder === f.border;
            btn.classList.toggle('active', on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        const ids = document.getElementById('idm-module-ids');
        if (ids) {
            ids.classList.toggle('active', f.moduleIds);
            ids.setAttribute('aria-pressed', f.moduleIds ? 'true' : 'false');
        }
    }

    // ── the Colors ───────────────────────────────────────────────────────

    // The Colors rows say what the project holds: Auto pressed, or the
    // swatch outlined with the chosen color in it. On Auto a swatch shows
    // the color Auto draws in on this field (so the picker opens on it),
    // and a chosen color that comes out pure black carries the note.
    _idmSyncColours(f) {
        const r = window.canvasRenderer;
        if (!r || typeof r.idmBorderInks !== 'function') return;
        const rgb = r._idmRgb(f.color);
        const spec = { ...f, rgb, labelColor: null, moduleEdgeColor: null, cabinetEdgeColor: null, shade: null };
        const auto = r.idmBorderInks(spec);
        const used = r.idmBorderInks({ ...spec, shade: r._idmShadeOrNull(f.shade) });
        const autoLabel = r.idmInkLevels(rgb).cabinet;
        const hex = (c) => '#' + c.map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
        const rows = {
            labelColor: { set: !!f.labelColor, value: f.labelColor || hex(autoLabel) },
            moduleEdgeColor: { set: !!f.moduleEdgeColor, value: f.moduleEdgeColor || hex(auto.module) },
            cabinetEdgeColor: {
                set: !!f.cabinetEdgeColor,
                value: f.cabinetEdgeColor || hex(f.border === 'shade' ? auto.ring : auto.cabinet),
            },
            // the shade: Auto, a color (the swatch outlined) or a percent
            // (the percent box outlined, the swatch showing what it makes)
            shade: {
                set: f.shade !== undefined,
                value: hex(used.alt),
                swatch: typeof f.shade === 'string',
            },
        };
        // A row shows only while what it colors is drawn: the labels with
        // Module ID on, module edges in Lines and Ticks, the Border color
        // (cabinetEdgeColor: Lines and Ticks cabinet edges, Shade's module
        // edges) in every border but None, the shade level in Shade.
        const applies = {
            labelColor: f.moduleIds,
            moduleEdgeColor: f.border === 'lines' || f.border === 'ticks',
            cabinetEdgeColor: f.border !== 'none',
            shade: f.border === 'shade',
        };
        Object.keys(applies).forEach(k => {
            const el = document.querySelector(`[data-idm-row="${k}"]`);
            if (el) el.hidden = !applies[k];
        });
        const none = document.getElementById('idm-colors-none');
        if (none) none.hidden = Object.values(applies).some(Boolean);
        Object.keys(rows).forEach(k => {
            const row = rows[k];
            const btn = document.querySelector(`[data-idm-auto="${k}"]`);
            if (btn) {
                btn.classList.toggle('active', !row.set);
                btn.setAttribute('aria-pressed', row.set ? 'false' : 'true');
            }
            const input = document.querySelector(`input[data-idm-color="${k}"]`);
            if (input) {
                if (input.value.toLowerCase() !== row.value) input.value = row.value;
                const wrap = input.closest('.idm-swatch-custom');
                if (wrap) wrap.classList.toggle('active', row.swatch !== undefined ? row.swatch : row.set);
            }
            const note = document.querySelector(`[data-idm-black="${k}"]`);
            if (note) note.hidden = !(applies[k] && row.set && row.value === '#000000');
        });
        const pct = document.getElementById('idm-shade-percent');
        if (pct) {
            if (document.activeElement !== pct) pct.value = typeof f.shade === 'number' ? String(f.shade) : '';
            pct.classList.toggle('active', typeof f.shade === 'number');
        }
    }

    // The shade percent typed in: a whole 0..100 (Enter or Tab ends the
    // edit). Empty or not a number puts the box back.
    _idmCommitShadePercent() {
        const el = document.getElementById('idm-shade-percent');
        if (!el) return;
        const text = String(el.value).trim().replace(/%$/, '').trim();
        const n = Number(text);
        if (text === '' || !Number.isFinite(n)) {
            const f = this._idmFieldNow();
            el.value = typeof f.shade === 'number' ? String(f.shade) : '';
            return;
        }
        const pct = Math.max(0, Math.min(100, Math.round(n)));
        el.value = String(pct);
        this._idmSetField({ shade: pct });
    }

    // The show's saved mark colors (the defaults until the crew changes
    // them).
    _idmPresets() {
        const f = this._idmFieldNow();
        return Array.isArray(f.markPresets) ? f.markPresets.slice() : PRESETS_DEFAULT.slice();
    }

    _idmAddPreset() {
        const st = this._idmState();
        const list = this._idmPresets();
        if (list.includes(st.color)) {
            this._toast(_t('That color is already a preset.'));
            return false;
        }
        if (list.length >= PRESETS_MAX) {
            this._toast(_t('Up to {n} presets. Remove one first.', { n: PRESETS_MAX }));
            return false;
        }
        sendClientLog('idm_preset_add', { color: st.color });
        this._idmSetField({ markPresets: [...list, st.color] });
        return true;
    }

    _idmRemovePreset(hex) {
        const c = idmColor(hex);
        const list = this._idmPresets();
        if (!c || !list.includes(c)) return false;
        sendClientLog('idm_preset_remove', { color: c });
        this._idmSetField({ markPresets: list.filter(x => x !== c) });
        return true;
    }

    // The preset buttons beside the mark swatch, rebuilt only when the
    // list or the mark color changed; the one that is the mark color is
    // outlined.
    _idmRenderPresets() {
        const st = this._idmState();
        const host = document.getElementById('idm-mark-presets');
        if (!host) return;
        const list = this._idmPresets();
        const key = `${list.join(',')}|${st.color}`;
        if (key === st.presetsKey) return;
        st.presetsKey = key;
        host.innerHTML = '';
        list.forEach(c => {
            const on = c === st.color;
            const wrap = document.createElement('span');
            wrap.className = 'idm-preset';
            const pick = document.createElement('button');
            pick.type = 'button';
            pick.className = 'idm-preset-pick' + (on ? ' active' : '');
            pick.dataset.idmPreset = c;
            pick.style.setProperty('--idm-sw', c);
            pick.setAttribute('aria-label', _t('Mark color {color}', { color: c }));
            pick.setAttribute('aria-pressed', on ? 'true' : 'false');
            pick.dataset.tooltip = _t("Mark color {color}, Use this color for the next mark. Right-click it, or press its x, to remove it from the show's presets.", { color: c });
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'idm-preset-del';
            del.dataset.idmPresetDel = c;
            del.setAttribute('aria-label', _t('Remove preset {color}', { color: c }));
            del.dataset.tooltip = _t("Remove preset, Take {color} off the show's mark color presets.", { color: c });
            del.textContent = '\u00d7';
            wrap.appendChild(pick);
            wrap.appendChild(del);
            host.appendChild(wrap);
        });
        const add = document.getElementById('idm-preset-add');
        if (add) add.disabled = list.length >= PRESETS_MAX;
    }

    // ── Swap mode ─────────────────────────────────────────────────────────

    // Swap mode as the project holds it: {on, color, whole when it is on}.
    _idmSwapNow() {
        return idmSwapOf(this.project && this.project.idmSwap);
    }

    _idmSwapOn() {
        return this._idmSwapNow().on;
    }

    // Swap mode or Whole wall on (owner, 2026-12-02: Whole wall works with
    // Swap mode off too): the wall is the one color alone, and moves and
    // marks wait (_idmSwapRefuses).
    _idmSwapLit() {
        const sw = this._idmSwapNow();
        return sw.on || sw.whole === true;
    }

    // The switch, Whole wall, a quick color or the swatch from this page
    // (`patch` {on, whole, color}): drawn at once, one undo
    // step (a color dragged in the picker is one step, and its save waits
    // for the drag to rest: `soon`), sent to the server, which tells every
    // other page.
    _idmSetSwap(patch, { soon = false } = {}) {
        const st = this._idmState();
        if (!this.project) return;
        const p = (patch && typeof patch === 'object') ? patch : {};
        const cur = this._idmSwapNow();
        const next = idmSwapOf({
            on: typeof p.on === 'boolean' ? p.on : cur.on,
            color: idmColor(p.color) || cur.color,
            whole: typeof p.whole === 'boolean' ? p.whole : cur.whole === true,
        });
        const stored = this.project.idmSwap;
        const same = !!stored && JSON.stringify(idmSwapOf(stored)) === JSON.stringify(next);
        if (same && !st.swapPending) return;
        if (!same) {
            this.project.idmSwap = next;
            const colour = next.color !== cur.color;
            const whole = !!next.whole !== !!cur.whole;
            const action = colour ? 'Swap Mode Color'
                : whole ? (next.whole ? 'Whole Wall On' : 'Whole Wall Off')
                    : (next.on ? 'Swap Mode On' : 'Swap Mode Off');
            if (colour && typeof this.debouncedSaveState === 'function') {
                this.debouncedSaveState(action, 500, 'idm-swap-color');
            } else if (typeof this.saveState === 'function') {
                this.saveState(action);
            }
            this._idmSwapChanged();
        }
        // a color let go: the drag's one step is taken now
        if (!soon && typeof this._flushPendingSaveState === 'function') this._flushPendingSaveState();
        st.swapPending = next;
        clearTimeout(st.swapTimer);
        st.swapTimer = null;
        const send = () => {
            st.swapTimer = null;
            const swap = st.swapPending;
            st.swapPending = null;
            if (!swap) return;
            sendClientLog('idm_swap', swap, {
                area: 'idm',
                msg: `Swap mode ${swap.on ? 'on' : 'off'}, ${swap.whole ? 'the whole wall' : 'modules to swap'} lit in ${swap.color}`,
            });
            const put = fetch('/api/project/idm-swap', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ swap, origin: st.origin }),
            }).catch(() => {});
            // an undo's restore waits for it, so it never lands after one
            if (typeof this._trackProjectSync === 'function') this._trackProjectSync(put);
        };
        if (soon) st.swapTimer = setTimeout(send, SWAP_PUT_MS);
        else send();
    }

    // Another page's Swap mode (a phone, another computer): taken in, and
    // kept here as one undo step of its own, the way another page's edit
    // of a screen is (app-core _recordForeignStep).
    _idmAdoptSwap(value) {
        if (!this.project || !value || typeof value !== 'object') return;
        const next = idmSwapOf(value);
        const stored = this.project.idmSwap;
        if (stored && JSON.stringify(idmSwapOf(stored)) === JSON.stringify(next)) {
            this._idmSyncSwap();
            return;
        }
        if (typeof this._flushPendingSaveState === 'function') this._flushPendingSaveState();
        if (typeof this._numberHoldCheckpoint === 'function') this._numberHoldCheckpoint();
        this.project.idmSwap = next;
        sendClientLog('idm_swap_followed', next, {
            area: 'idm',
            msg: `Swap mode ${next.on ? 'on' : 'off'} from another device, ${next.whole ? 'the whole wall' : 'modules to swap'} lit in ${next.color}`,
        });
        if (typeof this._recordForeignStep === 'function') this._recordForeignStep();
        this._idmSwapChanged();
    }

    // Swap mode changed: the panel says so, the view and the wall redraw.
    _idmSwapChanged() {
        const st = this._idmState();
        if (this._idmSwapLit()) {
            // nothing of the hold or a paint goes on under it
            this._idmHoldStop();
            if (st.stroke) this._idmCancelStroke();
        }
        this._idmSyncSwap();
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    // The switch, Whole wall, the colors and the tag say what the project
    // holds.
    _idmSyncSwap() {
        const st = this._idmState();
        const sw = this._idmSwapNow();
        const key = JSON.stringify(sw);
        if (key === st.swapUiKey) return;
        st.swapUiKey = key;
        const btn = document.getElementById('idm-swap-mode');
        if (btn) {
            btn.classList.toggle('active', sw.on);
            btn.setAttribute('aria-pressed', sw.on ? 'true' : 'false');
            const word = btn.querySelector('.idm-swap-state');
            if (word) word.textContent = sw.on ? _t('On') : _t('Off');
        }
        const whole = document.getElementById('idm-swap-whole');
        if (whole) {
            whole.classList.toggle('active', !!sw.whole);
            whole.setAttribute('aria-pressed', sw.whole ? 'true' : 'false');
        }
        let quick = false;
        document.querySelectorAll('[data-idm-swap-color]').forEach(b => {
            const on = b.dataset.idmSwapColor === sw.color;
            quick = quick || on;
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        const input = document.getElementById('idm-swap-color');
        if (input) {
            if (input.value.toLowerCase() !== sw.color) input.value = sw.color;
            const wrap = input.closest('.idm-swatch-custom');
            if (wrap) wrap.classList.toggle('active', !quick);
        }
        const tag = document.getElementById('idm-swap-tag');
        if (tag) {
            tag.hidden = !sw.on && !sw.whole;
            tag.textContent = !sw.on ? _t('Whole wall is on')
                : sw.whole ? _t('Swap mode is on · Whole wall') : _t('Swap mode is on');
            tag.dataset.tooltip = _t(sw.on ? SWAP_TAG_TIP : WHOLE_TAG_TIP);
        }
    }

    // The tag at the top of the panel: the switch it stands for (Swap mode,
    // or Whole wall when it is on alone) brought into view and given the
    // focus, so turning it off is one more click.
    _idmShowSwapSwitch() {
        const sw = this._idmSwapNow();
        const btn = document.getElementById(!sw.on && sw.whole ? 'idm-swap-whole' : 'idm-swap-mode');
        if (!btn) return;
        try { btn.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) { btn.scrollIntoView(); }
        try { btn.focus({ preventScroll: true }); } catch (_) { /* no focus */ }
        btn.classList.remove('idm-flash');
        void btn.offsetWidth;
        btn.classList.add('idm-flash');
    }

    // A move or a mark tried while Swap mode or Whole wall is on: refused
    // (true), with a note that names which, at most every SWAP_NOTE_MS.
    _idmSwapRefuses() {
        if (!this._idmSwapLit()) return false;
        const st = this._idmState();
        const now = Date.now();
        if (!st.swapNoteAt || now - st.swapNoteAt > SWAP_NOTE_MS) {
            st.swapNoteAt = now;
            const which = this._idmSwapOn() ? 'Swap mode' : 'Whole wall';
            this._toast(this._idmSwapOn() ? _t('Swap mode is on. Turn it off to move the highlight or mark modules.')
                : _t('Whole wall is on. Turn it off to move the highlight or mark modules.'));
            sendClientLog('idm_swap_refused', { by: this._idmSwapOn() ? 'swapMode' : 'wholeWall' },
                { area: 'idm', msg: `${which} is on: a move or a mark was refused` });
        }
        return true;
    }

    // ── the live highlight ────────────────────────────────────────────────

    // The highlight as the project holds it: {layerId, key} or null.
    _idmHl() {
        return idmHighlightOf(this.project && this.project.idmHighlight);
    }

    // The highlight onto this window's project - and onto every history
    // entry, so it is never an undo step and the next snapshot does not
    // count a move as a change (the field's way, _idmAdoptField).
    _idmPutHighlight(next) {
        if (!this.project) return;
        const value = next ? { layerId: next.layerId, key: next.key } : null;
        this.project.idmHighlight = value;
        (Array.isArray(this.history) ? this.history : []).forEach(entry => {
            if (entry && entry.project && typeof entry.project === 'object') {
                entry.project.idmHighlight = value ? { ...value } : null;
            }
        });
    }

    // The highlighted module as the canvas draws it: {layer, panel, cell,
    // key}, or null. A highlight on a screen or module that is gone answers
    // null, and is dropped once the caller is done (_idmDropGone).
    _idmHighlightTarget() {
        const hl = this._idmHl();
        const t = idmTargetOf(window.canvasRenderer, this.project, hl);
        if (hl && !t) this._idmDropGone();
        return t;
    }

    // A highlight whose screen or module has gone, found by whatever looked
    // for it (a redraw, the readout, an output's frame), is dropped once
    // that is done - on every client alike; the server clears its own copy
    // when the screen changes. One look, then nothing: no timer runs while
    // a highlight stands still.
    _idmDropGone() {
        const st = this._idmState();
        if (st.dropTimer) return;
        st.dropTimer = setTimeout(() => {
            st.dropTimer = null;
            const hl = this._idmHl();
            if (!hl || idmTargetOf(window.canvasRenderer, this.project, hl)) return;
            this._idmPutHighlight(null);
            this._idmRefreshReadout();
            this._idmSyncListHere();
            this._idmRepaint();
        }, 0);
    }

    // Move the highlight (null clears it). `send`: tell the other clients
    // (false for a move that came from one of them).
    _idmSetHighlight(layerId, key, { send = true } = {}) {
        const next = idmHighlightOf({ layerId, key });
        // Swap mode and Whole wall move no highlight from here (a glide, a
        // guide, a script): it is not drawn, and stays where it was for
        // after.
        if (send && next && this._idmSwapLit()) return;
        const cur = this._idmHl();
        const same = (!next && !cur)
            || (next && cur && cur.layerId === next.layerId && cur.key === next.key);
        if (same) return;
        this._idmPutHighlight(next);
        if (send) this._idmSendHighlight();
        this._idmRefreshReadout();
        this._idmSyncListHere();
        this._idmRepaint();
    }

    _idmClearHighlight() {
        const st = this._idmState();
        st.hover = null;
        st.hoverLast = null;
        this._idmSetHighlight(null, null);
    }

    // Throttled: at most one send per SEND_MS, the newest position last.
    _idmSendHighlight() {
        const st = this._idmState();
        if (!this.socket || typeof this.socket.emit !== 'function') return;
        if (st.sendTimer) return;
        const flush = () => {
            st.sendTimer = null;
            st.lastSend = Date.now();
            const hl = this._idmHl();
            this.socket.emit('idm_highlight', {
                layerId: hl ? hl.layerId : null, key: hl ? hl.key : null, origin: st.origin,
            });
        };
        const wait = SEND_MS - (Date.now() - st.lastSend);
        if (wait <= 0) flush();
        else st.sendTimer = setTimeout(flush, wait);
    }

    // The highlight changed and nothing else: the designer redraws (when it
    // shows this tab) without asking the outputs to compare the whole
    // project, and each IDM output lays the highlight over its last frame.
    _idmRepaint() {
        const r = window.canvasRenderer;
        if (r && r.viewMode === 'idm' && document.visibilityState !== 'hidden') {
            this._idmQuietRender = true;
            try { r.render(); } finally { this._idmQuietRender = false; }
        }
        if (typeof this._outputDisplayOverlay === 'function') this._outputDisplayOverlay();
    }

    // The mouse over the view: the module under it is highlighted. Off every
    // module the highlight the mouse put there goes (_idmHoverOff).
    _idmHover(worldX, worldY) {
        const st = this._idmState();
        const r = window.canvasRenderer;
        if (!st.active || !r || st.stroke || this._idmSwapLit()) return;
        const hit = r.idmHitAt(worldX, worldY);
        if (!hit || !hit.cell) {
            this._idmHoverOff();
            return;
        }
        const key = r.idmCellKey(hit.panel, hit.cell);
        this._idmSetHighlight(hit.layer.id, key);
        // a finger's tap is a highlight that stays, never a hover
        st.hover = this._idmTouchPress() ? null : { layerId: hit.layer.id, key };
    }

    // The mouse left the modules: the highlight it put there leaves the
    // wall. The module is remembered (st.hoverLast) so the next arrow key,
    // pad step or Mark button carries on from it.
    _idmHoverOff() {
        const st = this._idmState();
        // Swap mode leaves the hidden highlight where it is
        if (this._idmSwapLit()) return;
        const h = st.hover;
        st.hover = null;
        if (!h) return;
        const cur = this._idmHl();
        if (!cur || cur.layerId !== h.layerId || cur.key !== h.key) return;
        this._idmClearHighlight();
        st.hoverLast = h;
        this._idmSyncPad();
    }

    // The module the mouse last left, while it is still on the wall; it
    // becomes the highlight again (true), or there is none (false).
    _idmResumeHover() {
        const st = this._idmState();
        const h = st.hoverLast;
        st.hoverLast = null;
        if (!h || this._idmHl()) return false;
        this._idmSetHighlight(h.layerId, h.key);
        if (this._idmHighlightTarget()) return true;
        this._idmClearHighlight();
        return false;
    }

    // A press that came from a finger (a touch screen's tap): it moves the
    // highlight and never marks.
    _idmTouchPress() {
        const st = this._idmState();
        return st.lastPointer === 'touch' && Date.now() - st.lastPointerAt < 1000;
    }

    // The arrow keys and the pad: one module in `dir` ('left', 'right', 'up',
    // 'down' or an Arrow key name), or with `cabinet` one whole cabinet. The
    // step is taken on the wall as drawn (a turned screen steps the way it
    // looks), carries on across cabinet edges and onto the next screen in
    // that row of the same canvas, and stops at the last module. With no
    // highlight it starts on the first module of the selected screen.
    _idmStep(dir, cabinet = false, { canvasId = null } = {}) {
        const r = window.canvasRenderer;
        if (!r || !this.project) return false;
        if (this._idmSwapRefuses()) return false;
        let t = this._idmHighlightTarget();
        if (!t) {
            // the module the mouse left, one step on; else the first one
            if (!this._idmResumeHover()) return this._idmStartHighlight({ canvasId });
            t = this._idmHighlightTarget();
        }
        const pick = idmStepFrom(r, t, dir, cabinet);
        if (!pick) return false;
        this._idmSetHighlight(pick.layerId, pick.key);
        return true;
    }

    // The first module (top-left as drawn) of the selected screen, or of
    // the topmost-leftmost screen; on `canvasId` alone when one is given
    // (the controller and the phone keep to their canvas).
    _idmStartHighlight({ canvasId = null } = {}) {
        const r = window.canvasRenderer;
        if (!r) return false;
        const sel = this.currentLayer && (this.currentLayer.type || 'screen') === 'screen' ? this.currentLayer : null;
        const start = idmStartModule(r, { layer: sel, canvasId });
        if (!start) return false;
        this._idmSetHighlight(start.layerId, start.key);
        return true;
    }

    // A Space tap or the Mark button: the highlighted module marked or cleared,
    // the same rules and the same single undo step a click makes.
    _idmMarkHighlight() {
        if (this._idmSwapRefuses()) return true;
        if (!this._idmHighlightTarget()) this._idmResumeHover();
        const t = this._idmHighlightTarget();
        if (!t) {
            this._toast(_t('Move the highlight onto a module first.'));
            return false;
        }
        const layer = t.layer;
        if (this._layerLocked(layer)) {
            this._showLockedError([layer]);
            return true;
        }
        const st = this._idmState();
        const before = JSON.stringify(layer.idm || null);
        const block = this._idmEnsureBlock(layer);
        st.stroke = { layerId: layer.id, mode: block.marks[t.key] ? 'clear' : 'mark', touched: new Set(), before };
        this._idmApply(layer, t.key);
        this._idmPointerUp();
        if (window.canvasRenderer) window.canvasRenderer.render();
        return true;
    }

    // canvas-input.js handleKeyDown, in this view: arrows move the
    // highlight (Shift: a whole cabinet), Space marks the highlighted
    // module, Esc clears the highlight. Never while a field is typed in or
    // a dialog is open. True when the key was this view's.
    _idmKeyDown(e) {
        const st = this._idmState();
        if (!st.active) return false;
        if (isTypingTarget(document.activeElement)) return false;
        // Delete and Backspace clear the mark under the highlight (the
        // owner's ruling, 2026-11-08) and never delete a screen on this tab,
        // with or without a modifier; other tabs keep their Delete. The
        // keys are the person's Clear The Mark (Preferences > Controls),
        // shipped as Delete and Backspace; either of those two is taken
        // here whatever it is set to, so it never reaches a screen.
        const modalOpen = Array.from(document.querySelectorAll('.modal'))
            .some(m => getComputedStyle(m).display !== 'none');
        const clearKey = typeof this.controlMatches === 'function' && this.controlMatches(e, 'clearMark');
        if (clearKey || e.code === 'Delete' || e.code === 'Backspace') {
            if (clearKey && !modalOpen && !e.repeat && !st.stroke) this._idmDeleteMark();
            return true;
        }
        if (e.metaKey || e.ctrlKey || e.altKey) return false;
        if (modalOpen) return false;
        if (ARROWS[e.key]) {
            // Swap mode: the arrows move nothing, and say so.
            if (this._idmSwapRefuses()) return true;
            // The system's own repeat of a held key: the hold steps on its
            // own timer instead. A repeat with no hold (one ended by a
            // dialog, say, with the key still down) is one step, as before.
            if (e.repeat && st.hold && st.hold.key === e.key) return true;
            if (e.repeat) {
                this._idmStep(e.key, e.shiftKey);
                return true;
            }
            this._idmHoldKey(e);
            return true;
        }
        // Space is the pan every tab has: held with a drag it moves the
        // view. Only a tap - let go within SPACE_TAP_MS with no press of
        // the mouse in it - marks the highlighted module, on the release
        // (_idmSpaceUp), so a press never marks and pans at once. The key
        // goes on to canvas-input, which arms the pan.
        if (e.code === 'Space') {
            const el = document.activeElement;
            const owned = !!(el && el.tagName === 'INPUT');
            if (!e.repeat && !st.spaceTap && !owned && !st.stroke && (this._idmHl() || st.hoverLast)) {
                st.spaceTap = { at: Date.now() };
            }
            return false;
        }
        if (e.key === 'Escape') {
            // Esc in the middle of a drag puts every module it touched
            // back and makes no edit.
            if (st.stroke) {
                this._idmCancelStroke();
                return true;
            }
            if (!this._idmHl()) return false;
            this._idmClearHighlight();
            return true;
        }
        return false;
    }

    // An arrow key pressed: one step at once, the way it always was, then
    // while it is held a repeat that speeds up (idm-pad.js idmHoldStart),
    // each repeat the same single step (_idmStep), so the highlight, the
    // wall and the other devices follow it step by step (the sends are
    // throttled, _idmSendHighlight). Shift as pressed: a cabinet a step.
    _idmHoldKey(e) {
        const st = this._idmState();
        this._idmHoldStop();
        const key = e.key;
        const cabinet = !!e.shiftKey;
        const hold = { key, code: e.code || '', seen: Date.now(), run: null };
        st.hold = hold;
        hold.run = idmHoldStart(() => this._idmStep(key, cabinet), {
            still: () => st.hold === hold && st.active && Date.now() - hold.seen < HOLD_LOST_MS
                && !isTypingTarget(document.activeElement)
                && !Array.from(document.querySelectorAll('.modal')).some(m => getComputedStyle(m).display !== 'none'),
        });
    }

    _idmHoldStop() {
        const st = this._idmS;
        const hold = st && st.hold;
        if (!hold) return;
        st.hold = null;
        if (hold.run) hold.run.stop();
    }

    // Delete / Backspace: the highlighted module's mark cleared, one undo
    // step. Nothing when no module is highlighted or it has no mark.
    _idmDeleteMark() {
        if (this._idmSwapRefuses()) return true;
        if (!this._idmHighlightTarget()) this._idmResumeHover();
        const t = this._idmHighlightTarget();
        const marks = t && t.layer.idm && t.layer.idm.marks;
        if (!t || !marks || !marks[t.key]) return false;
        if (this._layerLocked(t.layer)) {
            this._showLockedError([t.layer]);
            return true;
        }
        const st = this._idmState();
        const before = JSON.stringify(t.layer.idm || null);
        this._idmEnsureBlock(t.layer);
        st.stroke = { layerId: t.layer.id, mode: 'clear', touched: new Set(), before };
        this._idmApply(t.layer, t.key);
        this._idmPointerUp();
        if (window.canvasRenderer) window.canvasRenderer.render();
        return true;
    }

    // Space let go (canvas-input handleKeyUp): a tap marks or clears the
    // highlighted module, the same single undo step a click makes.
    _idmSpaceUp() {
        const st = this._idmState();
        const tap = st.spaceTap;
        st.spaceTap = null;
        if (!tap || !st.active || Date.now() - tap.at > SPACE_TAP_MS) return false;
        if (isTypingTarget(document.activeElement)) return false;
        return this._idmMarkHighlight();
    }

    // A press of the mouse while Space is down is a pan: no tap.
    _idmSpacePan() {
        if (this._idmS) this._idmS.spaceTap = null;
    }

    // Esc during a drag: the screen's modules as they were before it.
    _idmCancelStroke() {
        const st = this._idmState();
        const stroke = st.stroke;
        st.stroke = null;
        const r = window.canvasRenderer;
        if (r) r.isIdmPainting = false;
        if (!stroke || !this.project) return;
        const layer = (this.project.layers || []).find(l => l.id === stroke.layerId);
        if (layer) {
            const before = JSON.parse(stroke.before);
            if (before) layer.idm = before;
            else delete layer.idm;
        }
        sendClientLog('idm_mark_cancel', { id: stroke.layerId, modules: [...stroke.touched] });
        if (r) r.render();
    }

    // A right-click on a marked module clears that mark (one undo step);
    // anywhere else the app's own menu opens. True when it was this view's.
    _idmContextClear(worldX, worldY) {
        const st = this._idmState();
        const r = window.canvasRenderer;
        if (!st.active || st.stroke || !r || this._idmTouchPress()) return false;
        const hit = r.idmHitAt(worldX, worldY);
        if (!hit || !hit.cell) return false;
        const layer = hit.layer;
        const key = r.idmCellKey(hit.panel, hit.cell);
        if (!(layer.idm && layer.idm.marks && layer.idm.marks[key])) return false;
        if (this._idmSwapRefuses()) return true;
        if (this._layerLocked(layer)) {
            this._showLockedError([layer]);
            return true;
        }
        const before = JSON.stringify(layer.idm || null);
        this._idmEnsureBlock(layer);
        st.stroke = { layerId: layer.id, mode: 'clear', touched: new Set(), before };
        this._idmApply(layer, key);
        this._idmPointerUp();
        this._idmSetHighlight(layer.id, key);
        r.render();
        return true;
    }

    // The cursor over the view: the plain mouse, no-entry on a locked
    // screen or a blanked cabinet.
    _idmCursorAt(worldX, worldY) {
        const r = window.canvasRenderer;
        const hit = r && typeof r.idmHitAt === 'function' ? r.idmHitAt(worldX, worldY) : null;
        if (hit && (!hit.cell || this._layerLocked(hit.layer))) return 'not-allowed';
        return 'default';
    }

    // ── the mouse on the wall ─────────────────────────────────────────────

    // canvas-input handleMouseMove, in this view: the point under the
    // mouse in workspace coordinates; null, or a point off every canvas,
    // takes it off the wall. Every IDM output of the canvas it is on, and
    // of the one it left, lays it over its last frame on the next animation
    // frame (_outputDisplayOverlay): a copy, never a render.
    _idmPointerAt(worldX, worldY) {
        const st = this._idmState();
        const r = window.canvasRenderer;
        this._idmBindLeave();
        let next = null;
        if (st.active && st.pointerOn && r && Number.isFinite(worldX) && Number.isFinite(worldY)
                && typeof r._turnSource === 'function' && r._turnSource('idm') === 'hung') {
            // The view matches the Show Look, the wall is the Pixel Map look: the
            // mouse goes where the same spot of the same screen is on the
            // wall, and off the wall between screens.
            const m = typeof r.idmPointToPixelLook === 'function' ? r.idmPointToPixelLook(worldX, worldY) : null;
            const canvases = (this.project && Array.isArray(this.project.canvases)) ? this.project.canvases : [];
            if (m) next = { canvasId: canvases.length ? m.canvasId : '', x: m.x, y: m.y };
        } else if (st.active && st.pointerOn && r && Number.isFinite(worldX) && Number.isFinite(worldY)) {
            const canvases = (this.project && Array.isArray(this.project.canvases)) ? this.project.canvases : [];
            if (canvases.length) {
                const c = typeof r._canvasAtPoint === 'function' ? r._canvasAtPoint(worldX, worldY) : null;
                if (c) next = { canvasId: c.id, x: worldX, y: worldY };
            } else if (worldX >= 0 && worldY >= 0
                    && worldX <= (Number(r.rasterWidth) || 0) && worldY <= (Number(r.rasterHeight) || 0)) {
                next = { canvasId: '', x: worldX, y: worldY };
            }
        }
        const cur = st.pointer;
        if (!next && !cur) return;
        if (next && cur && next.canvasId === cur.canvasId && next.x === cur.x && next.y === cur.y) return;
        st.pointer = next;
        if (!st.pointerCanvases) st.pointerCanvases = new Set();
        if (cur) st.pointerCanvases.add(cur.canvasId);
        if (next) st.pointerCanvases.add(next.canvasId);
        if (st.pointerFrame) return;
        const flush = () => {
            st.pointerFrame = 0;
            const ids = st.pointerCanvases;
            st.pointerCanvases = null;
            if (ids && typeof this._outputDisplayOverlay === 'function') this._outputDisplayOverlay(ids);
        };
        // A hidden designer gets no animation frames: a timer then.
        st.pointerFrame = (document.visibilityState !== 'hidden' && typeof requestAnimationFrame === 'function')
            ? requestAnimationFrame(flush) : setTimeout(flush, 16);
    }

    // The mouse leaving the view takes the pointer, and the highlight the
    // mouse put there, off the wall.
    _idmBindLeave() {
        const st = this._idmState();
        const r = window.canvasRenderer;
        if (st.leaveBound || !r || !r.canvas) return;
        st.leaveBound = true;
        r.canvas.addEventListener('mouseleave', () => {
            this._idmPointerAt(null);
            if (this._idmState().active) this._idmHoverOff();
        });
    }

    // The pointer an IDM output of `canvasId` draws: {x, y} in workspace
    // coordinates, or null (app-output-display.js _outputDisplayCompose).
    _idmPointerFor(canvasId) {
        const st = this._idmS;
        const p = st && st.active && st.pointerOn && !this._idmSwapLit() ? st.pointer : null;
        if (!p) return null;
        const canvases = (this.project && Array.isArray(this.project.canvases)) ? this.project.canvases : [];
        if (canvases.length && p.canvasId !== canvasId) return null;
        return { x: p.x, y: p.y };
    }

    // The Show mouse on wall switch (per viewer).
    _idmSetPointerOn(on) {
        const st = this._idmState();
        st.pointerOn = !!on;
        try { localStorage.setItem(POINTER_KEY, st.pointerOn ? '1' : '0'); } catch (_) { /* per-viewer only */ }
        sendClientLog('idm_pointer', { on: st.pointerOn });
        if (!st.pointerOn) this._idmPointerAt(null);
        this._idmSyncPad();
    }

    // Screen · Cabinet ID · Module label for one module - the locator list's
    // own naming (_idmMarkGroups), the module label the Module ID labels
    // draw (canvas-idm idmModuleLabeler). Null when the module is not there.
    // Its place counts a grouped screen's Col across the grouped screens it
    // touches, as the swap list does.
    _idmDescribe(layer, key, opts = {}) {
        return idmDescribe(window.canvasRenderer, layer, key, { project: this.project, ...opts });
    }

    // The project was replaced with no redraw to follow yet (a delete's
    // reply, with the rest of the delete still to land; an undo or redo
    // before its restore lands): the readout, the status bar, the pad and
    // the mark list say what the project holds now. Without it they named
    // the deleted screen's module, with no highlight left, until the
    // redraw (1.7.0 CI). The canvas is left to its own timing.
    _idmFollowProject() {
        this._idmSyncSwap();
        this._idmRefreshReadout();
        if (this._idmState().active) this._idmRenderList();
    }

    // The readout in the pad and in the status bar, in the swap list's and
    // the phone's words and order (1.7.0 QA): where the module is first,
    // read from the side Front / Back picks and its screen's Rows from
    // ("Col 1, Row 1 · Top right module"), then its screen, Cabinet ID and
    // Module ID, the way the phone's readout puts them.
    _idmRefreshReadout() {
        const st = this._idmState();
        const t = st.active ? this._idmHighlightTarget() : null;
        const back = st.side === 'back';
        const bottom = !!t && idmRowsFrom(this.project, t.layer, window.canvasRenderer) === 'bottom';
        const d = t ? this._idmDescribe(t.layer, t.key, { back, bottom }) : null;
        const marked = !!(t && t.layer.idm && t.layer.idm.marks && t.layer.idm.marks[t.key]);
        // The pad's Mark and Clear too: a highlight on a module that is gone
        // reads as none, and dropping it a moment later changes only them.
        const padOn = !!this._idmHl() || !!st.hoverLast;
        const ids = d
            ? `${back ? `${_t('From the back')} · ` : ''}${bottom ? `${_t('Rows from the bottom')} · ` : ''}${d.screen} · ${d.ids}${marked ? ` · ${_t('marked')}` : ''}`
            : '';
        const key = JSON.stringify([st.active, d && d.place, ids, padOn]);
        if (key === st.readoutKey) return;
        st.readoutKey = key;
        const out = document.getElementById('idm-hl-readout');
        const where = document.getElementById('idm-hl-where');
        const status = document.getElementById('idm-status-readout');
        if (out) {
            out.textContent = d ? d.place : _t('No module highlighted');
            out.classList.toggle('idm-hl-none', !d);
        }
        if (where) where.textContent = d ? ids : _t('Point at a module, tap it, or use the arrows.');
        if (status) {
            status.textContent = d ? `${d.screen} · ${d.place}` : '';
            status.hidden = !d;
        }
        this._idmSyncPad();
    }

    _idmSyncPad() {
        const st = this._idmState();
        const cab = document.getElementById('idm-pad-cabinet');
        if (cab) {
            cab.classList.toggle('active', !!st.cabinetJump);
            cab.setAttribute('aria-pressed', st.cabinetJump ? 'true' : 'false');
        }
        const ptr = document.getElementById('idm-pointer');
        if (ptr) {
            ptr.classList.toggle('active', !!st.pointerOn);
            ptr.setAttribute('aria-pressed', st.pointerOn ? 'true' : 'false');
        }
        const has = !!this._idmHl() || !!st.hoverLast;
        ['idm-pad-mark', 'idm-pad-clear'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.disabled = !has;
        });
    }

    _idmSetStyle(style) {
        const st = this._idmState();
        st.style = style === 'x' ? 'x' : 'color';
        try { localStorage.setItem(STYLE_KEY, st.style); } catch (_) { /* per-viewer only */ }
        this._idmSyncToolbar();
    }

    _idmSetColor(value) {
        const st = this._idmState();
        const c = idmColor(value);
        if (!c) return;
        st.color = c;
        try { localStorage.setItem(COLOR_KEY, c); } catch (_) { /* per-viewer only */ }
        this._idmSyncToolbar();
    }

    _idmSyncToolbar() {
        const st = this._idmState();
        document.querySelectorAll('[data-idm-style]').forEach(btn => {
            const active = btn.dataset.idmStyle === st.style;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        const colour = document.getElementById('idm-color');
        if (colour && colour.value.toLowerCase() !== st.color) colour.value = st.color;
        this._idmRenderPresets();
    }

    // ── marking ───────────────────────────────────────────────────────────

    // A press on the canvas in this view (canvas-input.js). True when the
    // press is this view's own - a module was marked or cleared and the
    // stroke begun, or the press landed on a screen that cannot be marked
    // (locked, or a blanked cabinet) - so the canvas does nothing else
    // with it. False off every screen: the press then selects as usual.
    _idmPointerDown(worldX, worldY) {
        const r = window.canvasRenderer;
        if (!r || typeof r.idmHitAt !== 'function') return false;
        const hit = r.idmHitAt(worldX, worldY);
        if (!hit) return false;
        // Swap mode or Whole wall: a press on a screen selects it and
        // marks nothing.
        if (this._idmSwapLit()) {
            if (!this._idmTouchPress() && (!this.currentLayer || this.currentLayer.id !== hit.layer.id)) {
                r._selectLayerFromCanvas(hit.layer);
            }
            this._idmSwapRefuses();
            return true;
        }
        // A finger on a touch screen (a tablet at the wall) moves the
        // highlight; the pad's Mark button marks.
        if (this._idmTouchPress()) {
            if (hit.cell) this._idmSetHighlight(hit.layer.id, r.idmCellKey(hit.panel, hit.cell));
            return true;
        }
        const layer = hit.layer;
        if (!this.currentLayer || this.currentLayer.id !== layer.id) r._selectLayerFromCanvas(layer);
        // A member picked alone in the Screens list: the whole group again.
        else if (typeof r._endListPickOnCabinet === 'function') r._endListPickOnCabinet(layer);
        if (this._layerLocked(layer)) {
            this._showLockedError([layer]);
            return true;
        }
        if (!hit.cell) {
            this._toast(_t('A blanked cabinet has no modules to mark.'));
            return true;
        }
        const st = this._idmState();
        const key = r.idmCellKey(hit.panel, hit.cell);
        const before = JSON.stringify(layer.idm || null);
        const block = this._idmEnsureBlock(layer);
        st.stroke = {
            layerId: layer.id,
            mode: block.marks[key] ? 'clear' : 'mark',
            touched: new Set(),
            before,
            last: { x: worldX, y: worldY },
        };
        this._idmApply(layer, key);
        r.render();
        return true;
    }

    // The drag: every module the pointer crosses on the stroke's screen
    // takes the stroke's mode - the first module decided paint or clear.
    // The line from the last point is walked in steps of half a module, so
    // a quick drag leaves no module out between two mouse moves.
    _idmPointerMove(worldX, worldY) {
        const st = this._idmState();
        const stroke = st.stroke;
        const r = window.canvasRenderer;
        if (!stroke || !r) return;
        const last = stroke.last || { x: worldX, y: worldY };
        stroke.last = { x: worldX, y: worldY };
        const layer = ((this.project && this.project.layers) || []).find(l => l.id === stroke.layerId);
        let stepLen = 1;
        if (layer) {
            const counts = r.idmCounts(layer);
            const mw = (Number(layer.cabinet_width) || 1) / counts.x;
            const mh = (Number(layer.cabinet_height) || 1) / counts.y;
            stepLen = Math.max(1, Math.min(mw, mh) / 2);
        }
        const n = Math.min(4000, Math.max(1, Math.ceil(Math.hypot(worldX - last.x, worldY - last.y) / stepLen)));
        let changed = false;
        for (let i = 1; i <= n; i++) {
            const hit = r.idmHitAt(last.x + (worldX - last.x) * i / n, last.y + (worldY - last.y) * i / n);
            if (!hit || !hit.cell || hit.layer.id !== stroke.layerId) continue;
            const key = r.idmCellKey(hit.panel, hit.cell);
            if (stroke.touched.has(key)) continue;
            this._idmApply(hit.layer, key);
            changed = true;
        }
        if (changed) r.render();
    }

    // The stroke ends: one layer edit, one undo step.
    _idmPointerUp() {
        const st = this._idmState();
        const stroke = st.stroke;
        st.stroke = null;
        if (!stroke || !this.project) return;
        const layer = (this.project.layers || []).find(l => l.id === stroke.layerId);
        if (!layer || JSON.stringify(layer.idm || null) === stroke.before) return;
        const action = stroke.mode === 'clear'
            ? (stroke.touched.size > 1 ? 'Clear Module Marks' : 'Clear Module Mark')
            : (stroke.touched.size > 1 ? 'Mark Modules' : 'Mark Module');
        sendClientLog('idm_mark', { id: layer.id, mode: stroke.mode, modules: [...stroke.touched], style: st.style, color: st.color });
        this.updateLayers([layer], true, action);
    }

    // `layer.idm` as a fresh, whole block (its own marks object), so an
    // edit never writes into an object an earlier state still holds.
    _idmEnsureBlock(layer) {
        layer.idm = idmBlockOf(window.canvasRenderer, layer);
        return layer.idm;
    }

    _idmApply(layer, key) {
        const st = this._idmState();
        const stroke = st.stroke;
        if (!stroke) return;
        stroke.touched.add(key);
        idmApplyMark(layer.idm, key, stroke.mode, st.style, st.color);
    }

    // ── module counts and clears ──────────────────────────────────────────

    _idmSelectedScreens() {
        const list = typeof this.getSelectedLayers === 'function' ? this.getSelectedLayers() : [];
        return list.filter(l => l && (l.type || 'screen') === 'screen');
    }

    // The two fields, committed together (Enter or Tab ends the edit and
    // fires change - helpers.js installEnterEndsEdit). A field left empty
    // (a mixed selection's) keeps each screen's own figure. A change of
    // count on a screen with marks clears them, after the app's own dialog
    // says how many.
    async _idmCommitModules() {
        const r = window.canvasRenderer;
        const read = (id) => {
            const el = document.getElementById(id);
            const text = el ? String(el.value).trim() : '';
            if (text === '') return { keep: true };
            const n = Number(text);
            if (!Number.isFinite(n)) return { bad: true };
            return { value: idmCount(n) };
        };
        const ax = read('idm-modules-x');
        const ay = read('idm-modules-y');
        if (ax.bad || ay.bad || !r) {
            this._idmRevertFields();
            return;
        }
        const screens = this._idmSelectedScreens();
        const held = [];
        const changes = [];
        screens.forEach(layer => {
            const cur = r.idmCounts(layer);
            const nx = ax.keep ? cur.x : ax.value;
            const ny = ay.keep ? cur.y : ay.value;
            if (nx === cur.x && ny === cur.y) return;
            if (this._layerLocked(layer)) held.push(layer);
            else changes.push({ layer, nx, ny });
        });
        this._showLockedError(held);
        if (!changes.length) {
            this._idmRevertFields();
            return;
        }
        const losing = changes.filter(c => markCount(c.layer) > 0);
        const lost = losing.reduce((n, c) => n + markCount(c.layer), 0);
        if (lost > 0) {
            const yes = await this.appConfirm(this._idmModulesQuestion(losing.map(c => c.layer), lost), {
                id: 'idm-modules-confirm', title: _t('Change the modules'), okLabel: _t('Change'), danger: true,
            });
            if (!yes) {
                this._idmRevertFields();
                return;
            }
        }
        this._idmSetModules(changes, lost);
    }

    // What a change of count asks before it clears `lost` marks.
    _idmModulesQuestion(losing, lost) {
        return losing.length === 1
            ? _tn('Changing the modules on {screen} clears its {n} mark. Continue?', 'Changing the modules on {screen} clears its {n} marks. Continue?', lost,
                { screen: losing[0].name || _t('this screen') })
            : _tn('Changing the modules clears {n} mark on {screens} screens. Continue?', 'Changing the modules clears {n} marks on {screens} screens. Continue?', lost,
                { screens: losing.length });
    }

    // [{ layer, nx, ny }]: a new module grid starts with no marks and an
    // empty Swapped list.
    _idmSetModules(changes, lost = 0) {
        changes.forEach(c => {
            c.layer.idm = { modulesX: c.nx, modulesY: c.ny, marks: {} };
        });
        sendClientLog('idm_modules', { ids: changes.map(c => c.layer.id), counts: changes.map(c => [c.nx, c.ny]).slice(0, 12), cleared: lost });
        this.updateLayers(changes.map(c => c.layer), true, 'Set Modules');
        this._idmState().fieldsKey = '';
        window.canvasRenderer.render();
    }

    // A screen's marks and its Swapped list cleared together (owner,
    // 2026-11-24: Clear clears both lists).
    _idmClearLayers(layers, action) {
        const open = this._writableLayers(layers.filter(l => markCount(l) + swappedCount(l) > 0));
        if (!open.length) return 0;
        open.forEach(layer => {
            this._idmEnsureBlock(layer);
            layer.idm.marks = {};
            delete layer.idm.swapped;
        });
        sendClientLog('idm_clear', { action, ids: open.map(l => l.id) });
        this.updateLayers(open, true, action);
        if (window.canvasRenderer) window.canvasRenderer.render();
        return open.length;
    }

    _idmClearSelected() {
        const screens = this._idmSelectedScreens();
        if (!screens.some(l => markCount(l) + swappedCount(l) > 0)) {
            this._toast(screens.length ? _t('The selected screens have no marks.') : _t('Select a screen first.'));
            return;
        }
        this._idmClearLayers(screens, 'Clear Screen Marks');
    }

    // Clear all marks: every screen's marks and Swapped list, after a
    // confirm that counts only the screens it clears and says what a lock
    // keeps, in the words the phone's Menu uses (idmClearListPlan, owner
    // 2026-11-30). With only locked screens marked, the locked error.
    async _idmClearAll() {
        const plan = idmClearListPlan(this.project, window.canvasRenderer);
        if (!plan.free.length) {
            this._toast(plan.locked || _t('There are no marks to clear.'));
            return;
        }
        const yes = await this.appConfirm(plan.allText, {
            id: 'idm-clear-all-confirm', title: _t('Clear all marks'), okLabel: _t('Clear'), danger: true,
        });
        if (!yes) return;
        // the screens as they are now, a lock taken since kept out
        this._idmClearLayers(idmClearListPlan(this.project, window.canvasRenderer).free, 'Clear All Marks');
    }

    // Clear list under the swap list (owner, 2026-11-30): the swap list
    // emptied when the job is done, its open marks and its Swapped list on
    // every screen, after a confirm that says how many of each; one undo
    // step. A locked screen keeps its rows and the confirm says so.
    async _idmClearList() {
        const plan = idmClearListPlan(this.project, window.canvasRenderer);
        if (!plan.free.length) {
            if (plan.locked) this._toast(plan.locked);
            return;
        }
        const yes = await this.appConfirm(plan.text, {
            id: 'idm-clear-list-confirm', title: _t('Clear the swap list'), okLabel: _t('Clear'), danger: true,
        });
        if (!yes) return;
        // the screens as they are now, a lock taken since kept out
        const now = idmClearListPlan(this.project, window.canvasRenderer);
        sendClientLog('idm_clear_list', { swapped: now.swapped, open: now.open, held: now.held.map(l => l.id) }, {
            area: 'idm',
            msg: `Swap list cleared: ${now.swapped} swapped, ${now.open} still to swap`
                + (now.held.length ? `, ${now.held.length} locked screen${now.held.length === 1 ? '' : 's'} kept` : ''),
        });
        this._idmClearLayers(now.free, 'Clear Swap List');
    }

    // ── echoes, presets ───────────────────────────────────────────────────

    // updateLayers merges each PUT's echo onto the layer; the marks the
    // browser holds NOW are the newest (a second click can land while the
    // first PUT is out), held to the screen the server sent back - so a
    // mark the server dropped with a column stays dropped.
    _idmMergeEcho(live, updated) {
        if (!live || !updated || live.idm === undefined) return;
        const clean = idmSanitize(live.idm, updated);
        if (clean) updated.idm = clean;
        else delete updated.idm;
    }

    // A preset keeps the module layout, never the marks.
    _idmPresetLayout(layer) {
        const copy = idmCopyLayout(layer);
        return copy ? { modulesX: copy.modulesX, modulesY: copy.modulesY } : undefined;
    }

    // A preset's layout onto a screen: the screen's marks stay when the
    // layout is the one it already has, and go when it is not.
    _idmApplyPresetLayout(layer, given) {
        if (!layer || !given || typeof given !== 'object' || Array.isArray(given)) return;
        const nx = idmCount(given.modulesX);
        const ny = idmCount(given.modulesY);
        const r = window.canvasRenderer;
        const cur = r ? r.idmCounts(layer) : { x: 1, y: 1 };
        const keep = cur.x === nx && cur.y === ny && layer.idm && layer.idm.marks;
        // the Swapped list stays with the marks, and goes with them
        const swapped = keep && swappedCount(layer) ? idmBlockOf(r, layer).swapped : undefined;
        layer.idm = { modulesX: nx, modulesY: ny, marks: keep ? { ...layer.idm.marks } : {} };
        if (swapped) layer.idm.swapped = swapped;
    }

    // ── the panel ─────────────────────────────────────────────────────────

    _idmRefreshPanel() {
        const st = this._idmState();
        if (!st.active) return;
        this._idmRefreshFields();
        this._idmRenderList();
        this._idmSyncField();
        this._idmSyncSwap();
        this._idmRefreshReadout();
    }

    // The fields back to what the screens hold, even the one with the
    // caret (a refused or unusable entry).
    _idmRevertFields() {
        const st = this._idmState();
        st.fieldsKey = '';
        this._idmRefreshFields(true);
    }

    _idmRefreshFields(force = false) {
        const st = this._idmState();
        const r = window.canvasRenderer;
        const screens = this._idmSelectedScreens();
        const none = document.getElementById('idm-none');
        const fields = document.getElementById('idm-fields');
        if (!fields || !r) return;
        const counts = screens.map(l => r.idmCounts(l));
        const key = JSON.stringify([screens.map(l => [l.id, l.name, l.cabinet_width, l.cabinet_height, l.locked]), counts]);
        if (key === st.fieldsKey) return;
        st.fieldsKey = key;
        if (none) none.hidden = screens.length > 0;
        fields.hidden = screens.length === 0;
        if (!screens.length) return;
        const name = document.getElementById('idm-screen-name');
        if (name) name.textContent = screens.length === 1 ? (screens[0].name || _t('Screen')) : _tn('{n} screen', '{n} screens', screens.length);
        const put = (id, values) => {
            const el = document.getElementById(id);
            if (!el) return;
            const mixed = values.some(v => v !== values[0]);
            if (!force && document.activeElement === el) return;
            el.value = mixed ? '' : String(values[0]);
            el.placeholder = mixed ? '-' : '';
        };
        put('idm-modules-x', counts.map(c => c.x));
        put('idm-modules-y', counts.map(c => c.y));
        const size = document.getElementById('idm-module-size');
        if (size) {
            const span = (total, n) => {
                const w = [];
                for (let k = 0; k < n; k++) w.push(Math.floor(total * (k + 1) / n) - Math.floor(total * k / n));
                const lo = Math.min(...w), hi = Math.max(...w);
                return lo === hi ? String(lo) : `${lo}-${hi}`;
            };
            const sizes = new Set(screens.map((l, i) => {
                const W = Math.round(Number(l.cabinet_width) || 0), H = Math.round(Number(l.cabinet_height) || 0);
                if (W <= 0 || H <= 0) return '';
                return `${span(W, counts[i].x)} × ${span(H, counts[i].y)} px`;
            }));
            size.textContent = sizes.size === 1 && [...sizes][0] ? _t('Each module: {size}', { size: [...sizes][0] }) : '';
        }
    }

    // Every mark, screen by screen: Screen · Cabinet ID · Module label, and
    // the module's row and column inside its cabinet. A module's label is
    // the screen's Cabinet ID style over the cabinet's module grid
    // (canvas-idm idmModuleLabeler - what the Module ID labels draw), read
    // from the front, or from behind the wall when the list's switch is on
    // Back; Cabinet IDs are the Cabinet ID view's own (canvas-labels
    // cabinetIdLabeler). Rows run column by column from stage right, down
    // each column or up it with Rows from Bottom, cabinet by cabinet
    // (idm-core.js idmMarkGroups, the phone page's list too).
    _idmMarkGroups() {
        return idmMarkGroups(window.canvasRenderer, this.project, { back: this._idmState().side === 'back' });
    }

    // The Swapped list (owner, 2026-11-24): every module checked Swapped,
    // newest first, under the open list (idm-core idmSwappedGroups).
    _idmSwappedGroups() {
        return idmSwappedGroups(window.canvasRenderer, this.project, { back: this._idmState().side === 'back' });
    }

    // The swap list: one row per mark with its Swapped checkbox, and under it
    // the Swapped list. A check moves the row down there and takes the mark
    // off the wall, and the count (what is left to swap) goes down; an
    // uncheck down there puts the row and the mark back.
    _idmRenderList() {
        const st = this._idmState();
        const host = document.getElementById('idm-list');
        const count = document.getElementById('idm-count');
        this._idmSyncSide();
        if (!host) return;
        const groups = this._idmMarkGroups();
        const done = this._idmSwappedGroups();
        const here = this._idmListHere();
        // The highlighted module's row is a class on the rows as they
        // stand: the highlight moving never rebuilds the list, so a check
        // box being reached for is never swapped out from under the pointer.
        const shape = (list) => list.map(g => [g.layer.id, g.name, g.rowsFrom,
            g.rows.map(x => [x.layer.id, x.key, x.place, x.ids, x.style, x.color, x.n])]);
        const key = JSON.stringify([st.side, shape(groups), shape(done)]);
        if (key === st.listKey) {
            this._idmSyncListHere();
            return;
        }
        st.listKey = key;
        const total = groups.reduce((n, g) => n + g.rows.length, 0);
        const swapped = done.reduce((n, g) => n + g.rows.length, 0);
        if (count) count.textContent = total ? `(${total})` : '';
        host.innerHTML = '';
        // with every row checked, "All swapped" and Clear list say it all
        if (!groups.length && !swapped) {
            const empty = document.createElement('div');
            empty.className = 'idm-empty';
            empty.textContent = _t('No marks. Click a module in the view to mark it.');
            host.appendChild(empty);
        }
        groups.forEach(g => this._idmListGroup(host, g, here, false));
        // Clear list: there while the list has a row; with nothing left
        // to swap it is the next step, beside "All swapped"
        const bar = document.getElementById('idm-clear-bar');
        if (bar) {
            const done = !!swapped && !total;
            bar.hidden = !(total + swapped);
            bar.classList.toggle('idm-done', done);
            const all = document.getElementById('idm-all-swapped');
            if (all) all.hidden = !done;
        }
        const box = document.getElementById('idm-swapped');
        const list = document.getElementById('idm-swapped-list');
        const n = document.getElementById('idm-swapped-count');
        if (n) n.textContent = swapped ? `(${swapped})` : '';
        if (box) box.hidden = !swapped;
        if (list) {
            list.innerHTML = '';
            done.forEach(g => this._idmListGroup(list, g, here, true));
        }
    }

    // One heading's rows in a list: its name (a screen's, or the group's
    // for grouped screens that touch, one joined wall; idm-core
    // listHeadings) and its Rows from switch, then a row per module, each
    // with its Swapped checkbox (checked on the Swapped list).
    _idmListGroup(host, g, here, swapped) {
        const name = g.name || g.layer.name || _t('Screen');
        const head = document.createElement('div');
        head.className = 'idm-group';
        const label = document.createElement('span');
        label.className = 'idm-group-name';
        label.textContent = `${name} · ${swapped ? _t('{n} swapped', { n: g.rows.length }) : _tn('{n} mark', '{n} marks', g.rows.length)}`;
        head.appendChild(label);
        head.appendChild(this._idmRowsSwitch(g));
        host.appendChild(head);
        g.rows.forEach(x => {
            const words = `${name} · ${x.place}`;
            const row = document.createElement('div');
            row.className = 'idm-row' + (swapped ? ' idm-row-swapped' : '');
            if (here === `${x.layer.id}:${x.key}`) row.classList.add('active');
            row.dataset.idmLayer = String(x.layer.id);
            row.dataset.idmKey = x.key;
            row.title = `${words} (${x.ids})`;
            const go = document.createElement('button');
            go.type = 'button';
            go.className = 'idm-row-go';
            const chip = document.createElement('span');
            chip.className = 'idm-chip' + (x.style === 'x' ? ' idm-chip-x' : '');
            if (x.style === 'x') chip.style.setProperty('--idm-chip', x.color);
            else chip.style.background = x.color;
            // where it is first (from the side the switch reads), then
            // the Cabinet ID and Module ID as a hint
            const words2 = document.createElement('span');
            words2.className = 'idm-row-words';
            const text = document.createElement('span');
            text.className = 'idm-row-text';
            text.textContent = x.place;
            const ids = document.createElement('span');
            ids.className = 'idm-row-id';
            ids.textContent = x.ids;
            words2.appendChild(text);
            words2.appendChild(ids);
            go.appendChild(chip);
            go.appendChild(words2);
            const tick = document.createElement('label');
            tick.className = 'idm-swap';
            tick.dataset.tooltip = swapped
                ? _t('Swapped, Uncheck it if this module still needs swapping: its mark goes back on the wall and the row back on the list above.')
                : _t('Swapped, Check it when this module has been replaced: its mark leaves the wall and the row moves to Swapped below. Uncheck it there to bring it back.');
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.checked = swapped;
            box.dataset.idmSwap = '1';
            // its own id, so a rebuild hands a pointer on its way to it
            // the new box (the guides find it again by id)
            box.id = `idm-${swapped ? 'swapped' : 'swap'}-${x.layer.id}-${x.key.replace(/,/g, '-')}`;
            box.setAttribute('aria-label', _t('Swapped: {place}', { place: words }));
            tick.appendChild(box);
            tick.appendChild(document.createTextNode(_t('Swapped')));
            row.appendChild(go);
            row.appendChild(tick);
            host.appendChild(row);
        });
    }

    // A screen's Rows from switch (owner, 2026-11-24): its rows counted
    // from the top, or up from the bottom for a ground-stacked wall.
    _idmRowsSwitch(g) {
        const wrap = document.createElement('span');
        wrap.className = 'idm-rows';
        const word = document.createElement('span');
        word.className = 'idm-rows-label';
        word.textContent = _t('Rows from');
        wrap.appendChild(word);
        const seg = document.createElement('span');
        seg.className = 'idm-seg idm-rows-seg';
        seg.setAttribute('role', 'group');
        seg.setAttribute('aria-label', _t('{screen}: rows counted from the', { screen: g.name || g.layer.name || _t('Screen') }));
        ROWS_FROM.forEach(v => {
            const on = g.rowsFrom === v;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn idm-seg-btn' + (on ? ' active' : '');
            btn.dataset.idmRows = v;
            btn.dataset.idmLayer = String(g.layer.id);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
            btn.textContent = v === 'bottom' ? _t('Bottom') : _t('Top');
            btn.dataset.tooltip = v === 'bottom'
                ? _t("Bottom, Count this screen's rows up from the bottom row, as for a wall stacked on the ground. A screen with a footer starts here.")
                : _t("Top, Count this screen's rows down from the top row, as for a flown wall.");
            seg.appendChild(btn);
        });
        wrap.appendChild(seg);
        return wrap;
    }

    // A screen's Rows from picked here: kept with the show for that screen,
    // on every device at once, never an undo step (it rides in the field,
    // project.idmField.rowsFrom). Grouped screens touching it count as one
    // screen and take the same pick (owner, 2026-12-03; idmRowsFromPeers).
    _idmSetRowsFrom(layerId, value) {
        if (!this.project || !Number.isInteger(layerId) || !ROWS_FROM.includes(value)) return;
        const layer = (this.project.layers || []).find(l => l && l.id === layerId);
        const ids = layer ? idmRowsFromPeers(window.canvasRenderer, this.project, layer).map(l => l.id) : [layerId];
        const picks = { ...(idmRowsFromPicks(this._idmFieldNow().rowsFrom) || {}) };
        ids.forEach(id => { picks[String(id)] = value; });
        sendClientLog('idm_rows_from', { id: layerId, ids, rowsFrom: value });
        this._idmSetField({ rowsFrom: picks });
        this._idmRenderList();
        this._idmRefreshReadout();
    }

    // A row's Swapped checkbox (`on`) or uncheck: the module moves to the
    // Swapped list and its mark leaves the wall, or back, on every device;
    // one undo step either way. A locked screen refuses it.
    _idmSetSwapped(layerId, key, on = true) {
        const st = this._idmState();
        const layer = ((this.project && this.project.layers) || []).find(l => l && l.id === layerId);
        const map = layer && layer.idm && (on ? layer.idm.marks : layer.idm.swapped);
        if (!layer || !map || !map[key]) return false;
        if (this._layerLocked(layer)) {
            this._showLockedError([layer]);
            // the checkbox goes back to what the screen holds
            st.listKey = '';
            this._idmRenderList();
            return false;
        }
        const block = idmBlockOf(window.canvasRenderer, layer);
        if (!(on ? idmApplySwapped(block, key) : idmApplyUnswapped(block, key))) return false;
        layer.idm = block;
        sendClientLog(on ? 'idm_swapped' : 'idm_unswapped', { id: layer.id, key });
        this.updateLayers([layer], true, on ? 'Module Swapped' : 'Module Not Swapped');
        if (window.canvasRenderer) window.canvasRenderer.render();
        return true;
    }

    // The list's Front / Back switch (per viewer): how the module names
    // read, from the front of the wall or from behind it.
    _idmSetSide(side) {
        const st = this._idmState();
        st.side = side === 'back' ? 'back' : 'front';
        try { localStorage.setItem(SIDE_KEY, st.side); } catch (_) { /* per-viewer only */ }
        sendClientLog('idm_list_side', { side: st.side });
        this._idmRenderList();
        this._idmRefreshReadout();
    }

    _idmSyncSide() {
        const st = this._idmState();
        document.querySelectorAll('[data-idm-side]').forEach(btn => {
            const on = btn.dataset.idmSide === st.side;
            btn.classList.toggle('active', on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    }

    // A row of the list: the live highlight goes to its module and stays
    // there, in the view, on the wall and on every other device, the way a
    // tap on a row of the phone page's list moves it (idm-phone.js
    // setHighlight; owner, 2026-11-18). Its screen is selected too. The
    // mouse did not put it there, so the mouse leaving the modules never
    // takes it away; Esc or Clear highlight does, and the next arrow key or
    // pad step carries on from it.
    _idmGoToRow(layerId, key) {
        const st = this._idmState();
        const layer = ((this.project && this.project.layers) || []).find(l => l && l.id === layerId);
        if (!layer || typeof key !== 'string') return;
        // Swap mode: the module is lit on the wall already; the highlight
        // stays where it is.
        if (this._idmSwapRefuses()) return;
        if (!this.currentLayer || this.currentLayer.id !== layer.id
                || (this.selectedLayerIds && this.selectedLayerIds.size > 1)) {
            this.selectLayer(layer);
        }
        st.hover = null;
        st.hoverLast = null;
        this._idmSetHighlight(layer.id, key);
        sendClientLog('idm_locate', { id: layer.id, key });
        this._idmSyncListHere();
    }

    // The swap list row of the highlighted module, as "layerId:key", or ''.
    _idmListHere() {
        const hl = this._idmHl();
        return hl ? `${hl.layerId}:${hl.key}` : '';
    }

    // The row of the highlighted module is marked, on either list (the
    // phone's lists mark it the same way); the lists are not rebuilt.
    _idmSyncListHere() {
        if (!this._idmState().active) return;
        const here = this._idmListHere();
        document.querySelectorAll('#idm-list .idm-row, #idm-swapped-list .idm-row').forEach(row => {
            row.classList.toggle('active', here === `${row.dataset.idmLayer}:${row.dataset.idmKey}`);
        });
    }
}

for (const k of Object.getOwnPropertyNames(_IdmLocator.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_IdmLocator.prototype, k));
    }
}
