// app-stage3d-panel: the 3D Placement panel's figures, and the corner
// picker in the view (owner, 2026-11-10: "we need these to be like real 3D
// software not just text boxes").
//
// THE FIGURES. Position (X, Y, Z) and Rotation (pitch, yaw, roll) sit on
// one row each, three compact fields, each with its axis tag colored as the
// view's move arrows and rings are (X and pitch red, Y and yaw green, Z and
// roll blue). Each field works the way fields in 3D software do:
//   press and drag sideways   changes the figure (the cursor says so), the
//                             view following live; Shift for fine steps,
//                             Ctrl (Cmd on a Mac) snaps to 1 in or 1 cm, or
//                             15 degrees. The whole drag is ONE undo step;
//                             Esc during it puts everything back.
//   press, drag down, then    gathers the next fields of the row (a field
//   sideways                  height of travel each, up gathers the ones
//                             before), and the sideways drag moves them all
//                             by the same amount, one undo step
//   < > on hover              step the figure by 1 in, 1 cm or 1 degree;
//                             they have their own room beside the figure,
//                             never over it, so a field too narrow for both
//                             (the panel's default width) has none
//   the figure                always reads whole: one too long for its
//                             field steps its font down until it fits
//   click without dragging    puts the caret where you clicked, to type;
//                             a double-click selects the whole figure
//   typing                    Math OK (16.4+2), *2 and /2 scale the figure,
//                             and a length takes its own unit: 6' 6", 6ft
//                             6in, 2m, 250mm, whatever the ft | m switch
//                             says. A figure that is not one goes back, and
//                             a short note under the row says so
//   Enter / Esc               keeps it and lets go / puts it back
//   Tab / Shift+Tab           X, Y, Z, Pitch, Yaw, Roll and back
//   Up / Down                 nudge 1 in, 1 cm or 1 degree (Shift a tenth,
//                             Ctrl / Cmd a snap step); the run of nudges is
//                             one undo step, saved when the field lets go
//   the wheel                 does nothing (too easy to do by accident)
//   right-click               Reset, Copy value, Paste value, Copy all
//                             three, Paste all three; Pitch, Yaw and Roll
//                             also +90 and -90
// Each section has a reset icon: Position goes back to the Show Look place,
// Rotation to upright and facing the audience.
//
// GROUP | THIS SCREEN (owner, 2026-12-11), at the top for a grouped screen:
// on Group every figure is the whole wall's, measured from and turned about
// the middle of its bottom edge (app-stage3d.js _s3dGroupFrame); on This
// screen they are that screen's own and the rest stay put.
//
// THE CURVE is the Header/Footer tab's (the owner's calculator): shown here
// as it stands, read-only, with a link to its settings. CORNERS are 90
// degrees only, Interior or Exterior: with Add corners on (the switch in
// this panel's Corners, off by default), a click on a seam, or on a panel's
// middle, of the selected screen (or on the seam at its end with a screen
// of its group standing beside it, owner 2026-12-04, marked on both
// screens) opens a small picker beside the cursor,
// None / Interior 90 / Exterior 90, written through app-corners.js
// setRiggingCornerAt, the same riggingCorners the Header/Footer tab
// writes, so the two tabs always agree.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, escapeCovered } from './helpers.js';
import {
    DEG, round, wrap180, s3dBuild, s3dCornersOn, s3dCornerSeams, s3dCurveOn, s3dParseLength,
} from './app-stage3d.js';
import { cornerSpotLabel } from './app-corners.js';
import { runOn } from './app-curve.js';

const LENGTH_KEYS = ['x', 'y', 'z'];
const ANGLE_KEYS = ['pitch', 'yaw', 'roll'];
const KEYS = LENGTH_KEYS.concat(ANGLE_KEYS);
const DRAG_PX = 3;               // a press that travels this far sideways is a drag
const GATHER_PX = 8;             // ...or this far down (or up) first gathers fields
const GATHER_STEP = 22;          // px of downward travel per field gathered
// A drag's step per page pixel, and the snap and nudge steps, in mm or
// degrees: feet move an inch a pixel, meters a centimeter.
const PX_STEP = { ft: 25.4, m: 10, deg: 0.5 };
const SNAP = { ft: 25.4, m: 10, deg: 15 };
const NUDGE = { ft: 25.4, m: 10, deg: 1 };
const FINE = 0.1;
const NOTE_MS = 3500;
const FIT_MIN_PX = 8;            // a long figure's font steps down no further

const isLength = (key) => LENGTH_KEYS.includes(key);

// A typed sum as a number, or null when it is not one: only figures, + - *
// / and brackets, at least one figure, and a finite answer ("abc" and "2+"
// are not figures; the app's lenient evaluator would read them as 0).
function strictMath(text) {
    const t = String(text == null ? '' : text).trim();
    if (!t || !/\d/.test(t) || !/^[\d\s.+\-*/()]+$/.test(t)) return null;
    try {
        const v = new Function(`return (${t});`)();
        return typeof v === 'number' && Number.isFinite(v) ? v : null;
    } catch (e) {
        return null;
    }
}
const rowOf = (key) => (isLength(key) ? LENGTH_KEYS : ANGLE_KEYS);

class _Stage3DPanel {
    // ── wiring ────────────────────────────────────────────────────────────

    _s3dWirePanel() {
        document.querySelectorAll('#s3d-fields [data-s3d-key]').forEach(input => {
            const key = input.dataset.s3dKey;
            const field = input.closest('.s3d-field') || input;
            field.addEventListener('mousedown', (ev) => {
                if (ev.button === 0 && document.activeElement !== input) ev.preventDefault();
            });
            field.addEventListener('pointerdown', (ev) => this._s3dFieldPress(input, field, ev));
            field.addEventListener('pointermove', (ev) => this._s3dFieldMove(ev));
            field.addEventListener('pointerup', (ev) => this._s3dFieldRelease(ev, false));
            field.addEventListener('pointercancel', (ev) => this._s3dFieldRelease(ev, true));
            field.addEventListener('lostpointercapture', (ev) => this._s3dFieldRelease(ev, true));
            field.addEventListener('contextmenu', (ev) => this._s3dFieldMenu(key, ev));
            input.addEventListener('keydown', (ev) => this._s3dFieldKey(input, ev));
            input.addEventListener('change', () => this._s3dFieldFinish(input));
            input.addEventListener('blur', () => this._s3dFieldFinish(input));
            input.addEventListener('dblclick', () => input.select());
            field.querySelectorAll('[data-s3d-nudge]').forEach(btn => {
                const stop = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
                btn.addEventListener('pointerdown', stop);
                btn.addEventListener('mousedown', stop);
                btn.addEventListener('click', (ev) => {
                    stop(ev);
                    this._s3dFieldStep(key, Number(btn.dataset.s3dNudge), ev.shiftKey);
                });
            });
        });
        const on = (id, fn) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('click', fn);
        };
        // A figure fits its field again whenever the field's width changes:
        // the panel shown, its edge dragged, the step arrows given room.
        const vecs = document.querySelectorAll('#s3d-fields .s3d-vec');
        if (vecs.length && typeof ResizeObserver === 'function') {
            const fit = new ResizeObserver(() => this._s3dFitFigures());
            vecs.forEach(v => fit.observe(v));
        }
        on('s3d-reset-position', () => this._s3dResetPosition());
        on('s3d-reset-rotation', () => this._s3dResetRotation());
        on('s3d-curve-edit', () => this._s3dOpenCurve());
        // Where the pointer last was over the view: G and R start there.
        const view = document.getElementById('s3d-view');
        if (view) {
            view.addEventListener('pointermove', (ev) => {
                this._s3dState().pointer = { x: ev.clientX, y: ev.clientY };
            });
        }
        document.querySelectorAll('#s3d-corner-pop [data-s3d-corner]').forEach(btn => {
            btn.addEventListener('click', () => this._s3dCornerChoose(btn.dataset.s3dCorner));
        });
    }

    // ── what a field shows ────────────────────────────────────────────────

    _s3dFieldUnit(key) {
        return isLength(key) ? this._s3dUnits() : 'deg';
    }

    _s3dFieldText(key, value) {
        return isLength(key) ? this._s3dFormatLength(value) : String(round(wrap180(Number(value) || 0), 2));
    }

    // A figure always reads whole. One wider than its field (a long figure
    // such as -120.750 in a narrow panel, or a wider fallback font) steps
    // its font down until it fits, never below FIT_MIN_PX; one that fits
    // keeps the field's own size. Measured on a hidden copy of the text in
    // the field's own font (tabular figures included). A field not laid
    // out yet is fitted when it is (_s3dWirePanel's ResizeObserver).
    _s3dFitFigure(el) {
        if (!el || !el.isConnected) return;
        el.style.fontSize = '';
        const cs = getComputedStyle(el);
        const room = el.getBoundingClientRect().width - (parseFloat(cs.paddingLeft) || 0)
            - (parseFloat(cs.paddingRight) || 0) - (parseFloat(cs.borderLeftWidth) || 0)
            - (parseFloat(cs.borderRightWidth) || 0);
        if (!el.value || room <= 0) return;
        let probe = this._s3dFitProbe;
        if (!probe || !probe.isConnected) {
            probe = this._s3dFitProbe = document.createElement('span');
            probe.setAttribute('aria-hidden', 'true');
            Object.assign(probe.style, {
                position: 'fixed', left: '0', top: '0', whiteSpace: 'pre', visibility: 'hidden', pointerEvents: 'none',
            });
            document.body.appendChild(probe);
        }
        ['fontFamily', 'fontWeight', 'fontStyle', 'fontStretch', 'fontVariantNumeric', 'fontFeatureSettings',
            'fontKerning', 'letterSpacing', 'wordSpacing'].forEach(k => { probe.style[k] = cs[k]; });
        const base = parseFloat(cs.fontSize) || 12;
        probe.style.fontSize = `${base}px`;
        probe.textContent = el.value;
        const wide = probe.getBoundingClientRect().width;
        if (wide <= room) return;
        let size = Math.max(FIT_MIN_PX, Math.floor(base * room / wide * 4) / 4);
        probe.style.fontSize = `${size}px`;
        while (size > FIT_MIN_PX && probe.getBoundingClientRect().width > room) {
            size -= 0.25;
            probe.style.fontSize = `${size}px`;
        }
        el.style.fontSize = `${size}px`;
    }

    // Every figure fitted again (the panel's width or the units changed).
    // The one being typed in is left as it is.
    _s3dFitFigures() {
        for (const key of KEYS) {
            const el = document.getElementById(`s3d-${key}`);
            if (el && document.activeElement !== el) this._s3dFitFigure(el);
        }
    }

    // A typed figure in mm or degrees, or null. A leading * or / scales the
    // figure the field holds (`current`): *2 doubles it, /2 halves it.
    _s3dFieldParse(key, text, current = null) {
        const t = String(text == null ? '' : text).trim();
        const scale = t.match(/^([*/])\s*(.+)$/);
        if (scale) {
            if (current === null || !Number.isFinite(current)) return null;
            const k = strictMath(scale[2]);
            if (k === null || (scale[1] === '/' && k === 0)) return null;
            return scale[1] === '*' ? current * k : current / k;
        }
        if (isLength(key)) return s3dParseLength(t, this._s3dUnits(), strictMath);
        return strictMath(t.replace(/°/g, ''));
    }

    // The figure as the panel shows it (X, Y and Z at the datum): the
    // group's on Group, else the screen's.
    _s3dFieldModel(layer, key) {
        return this._s3dPanelShown(layer)[key];
    }

    // ── several screens picked ────────────────────────────────────────────
    //
    // ALL TAKE THE FIGURE (the owner, 2026-12-24). With several screens
    // picked, a figure typed in the panel goes to every one of them: three
    // towers all at Z 35.85, all at pitch 9. A field shows its figure when
    // they all have it and is blank ("Mixed") when they differ. The < >
    // arrows, Up and Down, a drag on a field, the right-click items and the
    // reset icons step or set each one the same way, each from its own
    // figure (Reset puts each back to its own Show Look place).
    //
    // What moves is what the handles move (app-stage3d.js _s3dMoveSet): a
    // picked screen of a group carries its whole group, its figures the
    // group's own (_s3dGroupFrame), and two picked screens of one group are
    // that group once. A locked one stays put and is named in the locked
    // error, the rest still take the figure, as with the handles. The whole
    // edit is one undo step and one stage3d edit log line. A hidden picked
    // screen takes nothing, as the handles only carry screens drawn on the
    // stage: it is not counted, and it never makes a field read Mixed.

    // The picked screens as the units that take a figure, each { layer,
    // all, shown }: `layer` the picked screen whose figures the unit shows,
    // `all` every screen that moves with it, `shown` how many of those are
    // drawn on the stage. A unit with none drawn (a hidden screen picked on
    // its own) is left out. Null for a pick of one unit, or when nothing
    // picked is drawn: the panel then works on the current screen alone,
    // as it always has.
    _s3dMultiUnits() {
        const sel = this._s3dSelectedIds();
        if (sel.size < 2) return null;
        const layers = (this.project && this.project.layers) || [];
        const onStage = new Set(this._s3dLayout().items.map(i => i.layer.id));
        const cur = this._s3dCurrentScreen();
        // the current screen first, so its group is shown through it
        const ids = cur && sel.has(cur.id) ? [cur.id, ...[...sel].filter(id => id !== cur.id)] : [...sel];
        const units = [];
        const taken = new Set();
        let picked = 0;
        for (const id of ids) {
            const layer = layers.find(l => l.id === id);
            if (!this._s3dIsScreen(layer) || taken.has(layer.id)) continue;
            const all = [layer, ...this._s3dMovesWith(layer)];
            all.forEach(l => taken.add(l.id));
            picked++;
            const shown = all.filter(l => onStage.has(l.id)).length;
            if (shown) units.push({ layer, all, shown });
        }
        // Two units picked, one hidden: the one drawn still takes the
        // figure, never the hidden one even when it is the current screen.
        return picked > 1 && units.length ? units : null;
    }

    // The units a change may move: the locked ones left out and named in
    // the locked error (`say`), the way the handles do it.
    _s3dMultiWritable(units, say = true) {
        const held = [];
        const free = units.filter(u => {
            const stuck = u.all.filter(l => this._s3dHeld(l));
            held.push(...stuck);
            return !stuck.length;
        });
        if (held.length && say) this._s3dShowHeld(held);
        return free;
    }

    // What the six fields show for several units: a figure they all share
    // (as the field writes it), null where they differ.
    _s3dMultiShown(units) {
        const all = units.map(u => this._s3dPanelShown(u.layer));
        const out = {};
        for (const key of KEYS) {
            const texts = new Set(all.map(s => this._s3dFieldText(key, s[key])));
            out[key] = texts.size === 1 ? all[0][key] : null;
        }
        return out;
    }

    // The text a field shows for figures by unit: the one they share, or
    // blank when they differ.
    _s3dMultiText(key, values) {
        const texts = new Set([...values].map(v => this._s3dFieldText(key, v)));
        return texts.size === 1 ? [...texts][0] : '';
    }

    // Figures saved to several units together: `valuesOf(unit, shown)`
    // gives each one's figures in the panel's terms (null for none). Every
    // edit is planned before any is written, so each starts from where it
    // stands; one updateLayers call, one undo step, one log line. A locked
    // unit the edit would change stays put and is named in the locked
    // error; the rest still take it.
    _s3dCommitUnits(units, valuesOf, action = null) {
        const keys = new Set();
        const plans = [];
        const held = [];
        for (const u of units) {
            const shown = this._s3dPanelShown(u.layer);
            const values = valuesOf(u, shown) || {};
            const changed = Object.keys(values).filter(k => Number.isFinite(values[k])
                && Math.abs((Number(shown[k]) || 0) - values[k]) >= 1e-9);
            if (!changed.length) continue;
            const stuck = u.all.filter(l => this._s3dHeld(l));
            if (stuck.length) {
                held.push(...stuck);
                continue;
            }
            const next = { ...shown };
            changed.forEach(k => { next[k] = values[k]; keys.add(k); });
            plans.push(this._s3dPlanShown(u.layer, next));
        }
        if (held.length) this._s3dShowHeld(held);
        if (!plans.length) {
            this._s3dRefreshPanel(true);
            return;
        }
        const all = new Map();
        plans.forEach(plan => plan.forEach((v, id) => all.set(id, v)));
        const changed = [];
        for (const { layer: l, placed } of all.values()) {
            l.stage3d = placed;
            changed.push(l);
        }
        const list = [...keys];
        const act = action || (list.every(isLength) ? 'Move Screen (3D)'
            : (list.some(isLength) ? 'Place Screen (3D)' : 'Rotate Screen (3D)'));
        sendClientLog('stage3d_edit', { action: act, ids: changed.map(l => l.id), keys: list });
        this.updateLayers(changed, true, act);
        this._s3dSchedule();
        this._s3dRefreshPanel();
    }

    // The six figures written into their fields: the one being typed in or
    // dragged keeps its own (`force` rewrites it too). A figure that is
    // null (several screens picked, differing) leaves its field blank.
    _s3dPanelFigures(shown, force = false) {
        const st = this._s3dState();
        const dragging = st.field && st.field.moved ? st.field.keys : [];
        for (const key of KEYS) {
            const el = document.getElementById(`s3d-${key}`);
            if (!el) continue;
            const mixed = shown[key] === null;
            const text = mixed ? '' : this._s3dFieldText(key, shown[key]);
            if (!force && (document.activeElement === el || dragging.includes(key))) continue;
            if (el.value !== text) el.value = text;
            el.dataset.text = text;
            el.placeholder = mixed ? _t('Mixed') : '';
            if (mixed) el.dataset.mixed = '1';
            else delete el.dataset.mixed;
            delete el.dataset.pending;
            this._s3dFitFigure(el);
        }
    }

    // A short note under the field's row, gone after a moment.
    _s3dFieldNote(key, text) {
        const el = document.querySelector(`[data-s3d-note="${isLength(key) ? 'position' : 'rotation'}"]`);
        if (!el) return;
        const st = this._s3dState();
        el.textContent = text || '';
        el.hidden = !text;
        clearTimeout(st.noteTimer);
        if (text) st.noteTimer = setTimeout(() => { el.hidden = true; el.textContent = ''; }, NOTE_MS);
    }

    // ── press and drag ────────────────────────────────────────────────────

    _s3dFieldPress(input, field, ev) {
        if (ev.button !== 0 || document.activeElement === input) return;
        if (ev.target && ev.target.closest && ev.target.closest('[data-s3d-nudge]')) return;
        const layer = this._s3dCurrentScreen();
        if (!layer) return;
        ev.preventDefault();
        const st = this._s3dState();
        const key = input.dataset.s3dKey;
        st.field = {
            key, keys: [key], input, field, layerId: layer.id, pointerId: ev.pointerId,
            x0: ev.clientX, y0: ev.clientY, lastX: ev.clientX, moved: false, gather: false, refused: false,
            starts: { [key]: this._s3dFieldModel(layer, key) }, raw: 0, values: null,
            // several picked: each unit steps from its own figures
            units: this._s3dMultiUnits(), unitStarts: null, unitValues: null,
        };
        try { field.setPointerCapture(ev.pointerId); } catch (e) { /* a dispatched press */ }
    }

    // The fields a gather has crossed: from the pressed one, one more per
    // field height of travel down (or up, the ones before it), in its row.
    _s3dGatherKeys(f, dy) {
        const row = rowOf(f.key);
        const i0 = row.indexOf(f.key);
        const n = Math.trunc(dy / GATHER_STEP + (dy >= 0 ? 0.5 : -0.5));
        const i1 = Math.max(0, Math.min(row.length - 1, i0 + n));
        return row.slice(Math.min(i0, i1), Math.max(i0, i1) + 1);
    }

    _s3dGatherShow(keys) {
        KEYS.forEach(k => {
            const el = document.getElementById(`s3d-${k}`);
            const f = el && el.closest('.s3d-field');
            if (f) f.classList.toggle('s3d-gathered', !!keys && keys.length > 1 && keys.includes(k));
        });
    }

    _s3dFieldMove(ev) {
        const st = this._s3dState();
        const f = st.field;
        if (!f || ev.pointerId !== f.pointerId || f.refused) return;
        const dx = ev.clientX - f.x0, dy = ev.clientY - f.y0;
        if (!f.moved) {
            if (!f.gather && Math.abs(dy) >= GATHER_PX && Math.abs(dx) < DRAG_PX) {
                f.gather = true;
                f.gx = ev.clientX;
            }
            if (f.gather) {
                // down (or up) picks the fields; sideways from here drags them
                if (Math.abs(ev.clientX - f.gx) < DRAG_PX) {
                    f.keys = this._s3dGatherKeys(f, dy);
                    this._s3dGatherShow(f.keys);
                    return;
                }
                f.x0 = f.gx;
            } else if (Math.abs(dx) < DRAG_PX) {
                return;
            }
            const layer = this._s3dFieldLayer(f);
            if (f.units && layer) f.units = this._s3dMultiWritable(f.units);
            if (!layer || (f.units ? !f.units.length : this._s3dRefused(layer))) {
                f.refused = true;
                this._s3dGatherShow(null);
                return;
            }
            f.moved = true;
            f.lastX = f.x0;
            f.keys.forEach(k => { f.starts[k] = this._s3dFieldModel(layer, k); });
            if (f.units) {
                f.unitStarts = new Map(f.units.map(u => {
                    const shown = this._s3dPanelShown(u.layer);
                    return [u.layer.id, Object.fromEntries(f.keys.map(k => [k, shown[k]]))];
                }));
            }
            document.body.classList.add('s3d-scrubbing');
            f.esc = (e) => {
                if (e.key !== 'Escape') return;
                e.preventDefault();
                e.stopPropagation();
                this._s3dFieldCancel();
            };
            window.addEventListener('keydown', f.esc, true);
        }
        const unit = this._s3dFieldUnit(f.key);
        const fine = ev.shiftKey ? FINE : 1;
        f.raw += (ev.clientX - f.lastX) * PX_STEP[unit] * fine;
        f.lastX = ev.clientX;
        const snap = ev.ctrlKey || ev.metaKey;
        const step = (v) => (snap ? Math.round(v / SNAP[unit]) * SNAP[unit] : v);
        if (f.units) {
            // every unit carried the same way from its own figures
            f.unitValues = new Map();
            for (const [id, starts] of f.unitStarts) {
                f.unitValues.set(id, Object.fromEntries(f.keys.map(k => [k, step(starts[k] + f.raw)])));
            }
            f.values = f.unitValues.get(f.layerId) || null;
            for (const k of f.keys) {
                const el = document.getElementById(`s3d-${k}`);
                if (el) {
                    el.value = this._s3dMultiText(k, [...f.unitValues.values()].map(v => v[k]));
                    this._s3dFitFigure(el);
                }
            }
            this._s3dFieldPreviewUnits(f.units, f.unitValues);
            return;
        }
        f.values = {};
        for (const k of f.keys) {
            const v = f.starts[k] + f.raw;
            f.values[k] = snap ? Math.round(v / SNAP[unit]) * SNAP[unit] : v;
            const el = document.getElementById(`s3d-${k}`);
            if (el) {
                el.value = this._s3dFieldText(k, f.values[k]);
                this._s3dFitFigure(el);
            }
        }
        this._s3dFieldPreview(this._s3dFieldLayer(f), f.values);
    }

    _s3dFieldRelease(ev, cancelled) {
        const st = this._s3dState();
        const f = st.field;
        if (!f || (ev && ev.pointerId !== undefined && ev.pointerId !== f.pointerId)) return;
        st.field = null;
        document.body.classList.remove('s3d-scrubbing');
        this._s3dGatherShow(null);
        if (f.esc) window.removeEventListener('keydown', f.esc, true);
        try { f.field.releasePointerCapture(f.pointerId); } catch (e) { /* not held */ }
        if (f.refused) {
            this._s3dRefreshPanel(true);
            return;
        }
        if (!f.moved) {
            // A click: the caret goes in where it was clicked, to type.
            if (!cancelled && !f.gather) this._s3dFieldCaret(f.input, ev ? ev.clientX : null);
            return;
        }
        const layer = this._s3dFieldLayer(f);
        this._s3dFieldEndPreview(cancelled || !layer);
        if (cancelled || !layer || !(f.units ? f.unitValues : f.values)) {
            this._s3dRefreshPanel(true);
            return;
        }
        if (f.units) {
            sendClientLog('stage3d_field_drag', { keys: f.keys, ids: f.units.map(u => u.layer.id), by: f.raw });
            this._s3dCommitUnits(f.units, (u) => f.unitValues.get(u.layer.id));
            return;
        }
        sendClientLog('stage3d_field_drag', { keys: f.keys, from: f.starts, to: f.values });
        this._s3dFieldCommitValues(layer, f.values);
    }

    // Focus the field with the caret at the page x clicked (the figure is
    // right-aligned, so the text's left edge is measured from the right).
    _s3dFieldCaret(input, clientX) {
        input.focus();
        const text = input.value || '';
        let at = text.length;
        if (clientX !== null && text) {
            const cs = getComputedStyle(input);
            const ctx = (this._s3dMeasure || (this._s3dMeasure = document.createElement('canvas').getContext('2d')));
            ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
            const r = input.getBoundingClientRect();
            const right = r.right - (parseFloat(cs.paddingRight) || 0) - (parseFloat(cs.borderRightWidth) || 0);
            const left = right - ctx.measureText(text).width;
            const x = clientX - left;
            at = 0;
            while (at < text.length && ctx.measureText(text.slice(0, at + 1)).width - ctx.measureText(text[at]).width / 2 < x) at++;
        }
        try { input.setSelectionRange(at, at); } catch (e) { /* not a text field */ }
    }

    _s3dFieldLayer(f) {
        const layer = this._s3dCurrentScreen();
        return layer && f && layer.id === f.layerId ? layer : null;
    }

    // Esc during a drag: the screen goes back and nothing is saved.
    _s3dFieldCancel() {
        const st = this._s3dState();
        const f = st.field;
        if (!f) return false;
        this._s3dFieldRelease({ pointerId: f.pointerId }, true);
        return true;
    }

    // ── the view follows ──────────────────────────────────────────────────

    // The screen (and its group) drawn where the figures put them, without
    // saving anything: the stage keeps the preview until the drag ends
    // (app-stage3d.js _s3dUpdateEntry leaves a screen in st.drag alone).
    _s3dFieldPreview(layer, values) {
        if (!layer) return;
        const st = this._s3dState();
        const held = st.drag && st.drag.kind === 'field' ? st.drag : null;
        const frame = held ? held.frame : this._s3dGroupFrame(layer);
        const shown = { ...(frame || this._s3dShownOf(layer, this._s3dPlacementOf(layer))), ...values };
        const plan = this._s3dPlanShown(layer, shown, frame);
        if (!held) {
            const layout = this._s3dLayout();
            st.drag = {
                kind: 'field', active: true, frame,
                starts: new Map([...plan.values()].map(({ layer: l }) => [l.id, this._s3dPlacementOf(l, layout)])),
            };
        }
        for (const [id, { placed }] of plan) {
            const e = st.entries.get(id);
            if (!e) continue;
            e.obj.position.set(placed.x, placed.y, placed.z);
            e.obj.rotation.set(placed.pitch * DEG, placed.yaw * DEG, placed.roll * DEG, 'YXZ');
        }
        this._s3dRequestRender();
    }

    // The same for several units: `values` by the id of each unit's picked
    // screen. Each unit's group is held as it stood when the preview began.
    _s3dFieldPreviewUnits(units, values) {
        const st = this._s3dState();
        let held = st.drag && st.drag.kind === 'field' && st.drag.frames ? st.drag : null;
        if (!held) {
            if (st.drag && st.drag.kind === 'field') this._s3dFieldEndPreview(true);
            const layout = this._s3dLayout();
            const frames = new Map(units.map(u => [u.layer.id, this._s3dGroupFrame(u.layer)]));
            const starts = new Map();
            units.forEach(u => u.all.forEach(l => starts.set(l.id, this._s3dPlacementOf(l, layout))));
            held = st.drag = { kind: 'field', active: true, frame: null, frames, starts };
        }
        for (const u of units) {
            const id = u.layer.id;
            if (!held.frames.has(id) || !values.has(id)) continue;
            const frame = held.frames.get(id);
            const shown = { ...(frame || this._s3dShownOf(u.layer, this._s3dPlacementOf(u.layer))), ...values.get(id) };
            for (const [lid, { placed }] of this._s3dPlanShown(u.layer, shown, frame)) {
                const e = st.entries.get(lid);
                if (!e) continue;
                e.obj.position.set(placed.x, placed.y, placed.z);
                e.obj.rotation.set(placed.pitch * DEG, placed.yaw * DEG, placed.roll * DEG, 'YXZ');
            }
        }
        this._s3dRequestRender();
    }

    _s3dFieldEndPreview(revert) {
        const st = this._s3dState();
        const d = st.drag;
        if (!d || d.kind !== 'field') return;
        st.drag = null;
        if (revert) this._s3dRevertPreview(d);
    }

    // ── typing and the keys ───────────────────────────────────────────────

    _s3dFieldKey(input, ev) {
        const key = input.dataset.s3dKey;
        if (ev.key === 'Escape') {
            ev.preventDefault();
            ev.stopPropagation();
            // (a blank field of several differing screens goes back to blank)
            input.value = input.dataset.text || (input.dataset.mixed ? '' : input.value);
            delete input.dataset.pending;
            this._s3dState().fieldPending = null;
            this._s3dFitFigure(input);
            this._s3dFieldEndPreview(true);
            input.blur();
            return;
        }
        if (ev.key === 'Tab' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
            // X, Y, Z, Pitch, Yaw, Roll, and back: past either end, the
            // page's own order takes over.
            const next = KEYS[KEYS.indexOf(key) + (ev.shiftKey ? -1 : 1)];
            const el = next ? document.getElementById(`s3d-${next}`) : null;
            if (!el) return;
            ev.preventDefault();
            el.focus();
            el.select();
            return;
        }
        if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
        ev.preventDefault();
        ev.stopPropagation();
        const layer = this._s3dCurrentScreen();
        if (!layer) return;
        const units = this._s3dMultiUnits();
        if (units) {
            this._s3dFieldKeyUnits(input, key, ev, units);
            return;
        }
        if (this._s3dRefused(layer)) {
            this._s3dRefreshPanel(true);
            return;
        }
        const unit = this._s3dFieldUnit(key);
        const dir = ev.key === 'ArrowUp' ? 1 : -1;
        const model = this._s3dFieldModel(layer, key);
        const pending = input.dataset.pending !== undefined && input.value === input.dataset.pendingText
            ? Number(input.dataset.pending) : null;
        const typed = pending === null && input.value !== input.dataset.text
            ? this._s3dFieldParse(key, input.value, model) : null;
        const base = pending !== null ? pending : (typed !== null ? typed : model);
        let value;
        if (ev.ctrlKey || ev.metaKey) {
            value = (Math.round(base / SNAP[unit]) + dir) * SNAP[unit];
        } else {
            value = base + dir * NUDGE[unit] * (ev.shiftKey ? FINE : 1);
        }
        input.value = this._s3dFieldText(key, value);
        this._s3dFitFigure(input);
        input.dataset.pending = String(value);
        input.dataset.pendingText = input.value;
        this._s3dFieldPreview(layer, { [key]: value });
    }

    // The field lets go (Enter, Tab, a click elsewhere) or its text
    // changed: the figure it holds is saved, once. Unchanged text saves
    // nothing; text that is no figure puts the old one back, with a note.
    _s3dFieldFinish(input) {
        const key = input.dataset.s3dKey;
        const layer = this._s3dCurrentScreen();
        const units = layer ? this._s3dMultiUnits() : null;
        if (units) {
            this._s3dFieldFinishUnits(input, key, units);
            return;
        }
        const text = String(input.value || '').trim();
        let value = null;
        if (input.dataset.pending !== undefined && input.value === input.dataset.pendingText) {
            value = Number(input.dataset.pending);
        } else if (text !== (input.dataset.text || '')) {
            value = layer ? this._s3dFieldParse(key, text, this._s3dFieldModel(layer, key)) : null;
            if (value === null) {
                delete input.dataset.pending;
                this._s3dFieldEndPreview(true);
                const was = input.dataset.text || '';
                this._s3dRefreshPanel(true);
                const name = input.getAttribute('aria-label') || key;
                this._s3dFieldNote(key, _t('"{text}" is not a figure; {name} is back to {was}.', { text, name, was }));
                return;
            }
        }
        delete input.dataset.pending;
        if (value === null || !layer) {
            this._s3dFieldEndPreview(true);
            return;
        }
        this._s3dFieldEndPreview(false);
        input.dataset.text = input.value;
        this._s3dFieldCommitValues(layer, { [key]: value });
    }

    // One step of a field's < or > (Shift a tenth): one undo step.
    _s3dFieldStep(key, dir, fine) {
        const layer = this._s3dCurrentScreen();
        if (!layer || !(dir === 1 || dir === -1)) return;
        const unit = this._s3dFieldUnit(key);
        const by = dir * NUDGE[unit] * (fine ? FINE : 1);
        const units = this._s3dMultiUnits();
        if (units) {
            // each picked screen (or group) the same step from its own figure
            this._s3dCommitUnits(units, (u, shown) => ({ [key]: shown[key] + by }));
            return;
        }
        const now = this._s3dFieldModel(layer, key);
        this._s3dFieldCommitValues(layer, { [key]: now + by });
    }

    // Up or Down in a field with several screens picked: each one stepped
    // from its own figure (or from a figure typed first, which they all
    // take), shown live and saved when the field lets go, as one undo step.
    _s3dFieldKeyUnits(input, key, ev, units) {
        const st = this._s3dState();
        const live = this._s3dMultiWritable(units, false);
        if (!live.length) {
            this._s3dMultiWritable(units);
            this._s3dRefreshPanel(true);
            return;
        }
        const unit = this._s3dFieldUnit(key);
        const dir = ev.key === 'ArrowUp' ? 1 : -1;
        const p = st.fieldPending && st.fieldPending.key === key && input.value === st.fieldPending.text
            ? st.fieldPending : null;
        const typed = !p && input.value !== (input.dataset.text || '') ? input.value : null;
        const values = new Map();
        for (const u of live) {
            const model = this._s3dFieldModel(u.layer, key);
            let base = p && p.values.has(u.layer.id) ? p.values.get(u.layer.id) : model;
            const t = typed !== null ? this._s3dFieldParse(key, typed, model) : null;
            if (t !== null) base = t;
            values.set(u.layer.id, ev.ctrlKey || ev.metaKey
                ? (Math.round(base / SNAP[unit]) + dir) * SNAP[unit]
                : base + dir * NUDGE[unit] * (ev.shiftKey ? FINE : 1));
        }
        input.value = this._s3dMultiText(key, values.values());
        this._s3dFitFigure(input);
        st.fieldPending = { key, text: input.value, values };
        this._s3dFieldPreviewUnits(live, new Map([...values].map(([id, v]) => [id, { [key]: v }])));
    }

    // A field lets go with several screens picked: Up and Down's figures,
    // or the typed one, which every one takes (a leading * or / scales each
    // one's own). Unchanged text saves nothing; text that is no figure
    // puts the field back, with a note.
    _s3dFieldFinishUnits(input, key, units) {
        const st = this._s3dState();
        const text = String(input.value || '').trim();
        const p = st.fieldPending && st.fieldPending.key === key && input.value === st.fieldPending.text
            ? st.fieldPending : null;
        st.fieldPending = null;
        delete input.dataset.pending;
        let values = null;
        if (p) {
            values = p.values;
        } else if (text !== (input.dataset.text || '')) {
            values = new Map();
            for (const u of units) {
                const v = this._s3dFieldParse(key, text, this._s3dFieldModel(u.layer, key));
                if (v === null) {
                    values = null;
                    break;
                }
                values.set(u.layer.id, v);
            }
            if (!values) {
                this._s3dFieldEndPreview(true);
                const was = input.dataset.text || '';
                this._s3dRefreshPanel(true);
                const name = input.getAttribute('aria-label') || key;
                this._s3dFieldNote(key, was ? _t('"{text}" is not a figure; {name} is back to {was}.', { text, name, was })
                    : _t('"{text}" is not a figure; {name} is unchanged.', { text, name }));
                return;
            }
        }
        if (!values) {
            this._s3dFieldEndPreview(true);
            return;
        }
        this._s3dFieldEndPreview(false);
        input.dataset.text = input.value;
        this._s3dCommitUnits(units, (u) => (values.has(u.layer.id) ? { [key]: values.get(u.layer.id) } : null));
    }

    // Figures saved together: one undo step, the group following.
    _s3dFieldCommitValues(layer, values) {
        const shown = this._s3dPanelShown(layer);
        const keys = Object.keys(values).filter(k => Number.isFinite(values[k]));
        const changed = keys.filter(k => Math.abs((Number(shown[k]) || 0) - values[k]) >= 1e-9);
        if (!changed.length) {
            this._s3dRefreshPanel(true);
            return;
        }
        const next = { ...shown };
        changed.forEach(k => { next[k] = values[k]; });
        this._s3dCommitShown(layer, next, changed.every(isLength) ? 'Move Screen (3D)'
            : (changed.some(isLength) ? 'Place Screen (3D)' : 'Rotate Screen (3D)'));
    }

    // ── reset icons and the right-click menu ──────────────────────────────

    // Back to the Show Look place, the rotation kept.
    _s3dResetPosition() {
        const layer = this._s3dCurrentScreen();
        if (!layer) return;
        const units = this._s3dMultiUnits();
        if (units) {
            // each picked screen (or group) back to its own Show Look place
            this._s3dCommitUnits(units, (u) => Object.fromEntries(LENGTH_KEYS.map(k => [k, this._s3dFieldHome(u.layer, k)])),
                'Reset Position (3D)');
            return;
        }
        const frame = this._s3dGroupFrame(layer);
        if (frame) {
            // the whole wall's point back where Show Look has it
            const back = this._s3dGroupFrame(layer, null, true);
            if (LENGTH_KEYS.every(k => Math.abs(frame[k] - back[k]) < 0.005)) return;
            this._s3dCommitShown(layer, { ...frame, x: back.x, y: back.y, z: back.z }, 'Reset Position (3D)');
            return;
        }
        const p = this._s3dPlacementOf(layer);
        const home = this._s3dShowLookPlacement(layer);
        if (['x', 'y', 'z'].every(k => Math.abs(p[k] - home[k]) < 1e-6)) return;
        this._s3dCommitPlan(layer, () => this._s3dPlanEdit(layer, { ...p, x: home.x, y: home.y, z: home.z }), 'Reset Position (3D)');
    }

    // Upright and facing the audience, the point X, Y and Z show kept.
    _s3dResetRotation() {
        const layer = this._s3dCurrentScreen();
        if (!layer) return;
        const units = this._s3dMultiUnits();
        if (units) {
            this._s3dCommitUnits(units, () => ({ pitch: 0, yaw: 0, roll: 0 }), 'Reset Rotation (3D)');
            return;
        }
        const shown = this._s3dPanelShown(layer);
        if (!shown.pitch && !shown.yaw && !shown.roll) return;
        this._s3dCommitShown(layer, { ...shown, pitch: 0, yaw: 0, roll: 0 }, 'Reset Rotation (3D)');
    }

    // The figure Reset gives one field: X, Y or Z as Reset position would
    // put them, an angle 0.
    _s3dFieldHome(layer, key) {
        if (!isLength(key)) return 0;
        const group = this._s3dGroupFrame(layer, null, true);
        if (group) return group[key];
        const p = this._s3dPlacementOf(layer);
        const home = this._s3dShowLookPlacement(layer);
        return this._s3dShownOf(layer, { ...p, x: home.x, y: home.y, z: home.z })[key];
    }

    // Copied figures: kept here (and put on the system clipboard as text
    // too), so Paste works whatever the browser allows.
    _s3dCopy(kind, texts) {
        const st = this._s3dState();
        st.clip = { kind, texts };
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texts.join(', ')).catch(() => {});
        } catch (e) { /* no clipboard here */ }
    }

    _s3dFieldMenu(key, ev) {
        ev.preventDefault();
        ev.stopPropagation();
        const layer = this._s3dCurrentScreen();
        if (!layer) return;
        this._s3dCloseFieldMenu();
        const st = this._s3dState();
        const kind = isLength(key) ? 'length' : 'angle';
        const row = rowOf(key);
        const label = (k) => (document.getElementById(`s3d-${k}`) || {}).getAttribute?.('aria-label') || k;
        const textOf = (k) => {
            const v = this._s3dFieldModel(layer, k);
            return isLength(k) ? `${this._s3dFormatLength(v)} ${this._s3dUnits()}` : `${round(wrap180(v), 2)}°`;
        };
        const clip = st.clip && st.clip.kind === kind ? st.clip : null;
        const live = () => this._s3dCurrentScreen();
        // Each item's figures, for every picked screen (or group) when
        // several are picked, else for the one: `valuesOf(unit, shown)`.
        const apply = (valuesOf) => {
            const units = this._s3dMultiUnits();
            if (units) {
                this._s3dCommitUnits(units, valuesOf);
                return;
            }
            const l = live();
            if (l) this._s3dFieldCommitValues(l, valuesOf({ layer: l, all: [l] }, this._s3dPanelShown(l)) || {});
        };
        // Several picked whose figures differ have no one figure to copy.
        const multi = this._s3dMultiUnits();
        const mixed = multi ? this._s3dMultiShown(multi) : null;
        const isMixed = (k) => !!mixed && mixed[k] === null;
        const items = [
            ['reset', _t('Reset'), () => apply((u) => ({ [key]: this._s3dFieldHome(u.layer, key) }))],
            ['copy', _t('Copy value'), () => this._s3dCopy(kind, [textOf(key)]), isMixed(key)],
            ['paste', _t('Paste value'), () => {
                const v = this._s3dFieldParse(key, clip.texts[0]);
                if (v !== null) apply(() => ({ [key]: v }));
            }, !clip],
            ['copy-all', _t('Copy all three'), () => this._s3dCopy(kind, row.map(textOf)), row.some(isMixed)],
            ['paste-all', _t('Paste all three'), () => {
                const values = {};
                row.forEach((k, i) => { const v = this._s3dFieldParse(k, clip.texts[i]); if (v !== null) values[k] = v; });
                apply(() => values);
            }, !clip || clip.texts.length !== 3],
        ];
        if (!isLength(key)) {
            items.push(['+90', '+90°', () => apply((u, shown) => ({ [key]: wrap180(shown[key] + 90) }))]);
            items.push(['-90', '-90°', () => apply((u, shown) => ({ [key]: wrap180(shown[key] - 90) }))]);
        }
        const menu = document.createElement('div');
        menu.id = 's3d-field-menu';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', label(key));
        for (const [id, text, act, off] of items) {
            const b = document.createElement('button');
            b.type = 'button';
            b.setAttribute('role', 'menuitem');
            b.dataset.s3dMenu = id;
            b.textContent = text;
            b.disabled = !!off;
            b.addEventListener('click', () => {
                this._s3dCloseFieldMenu();
                if (live()) act();
            });
            menu.appendChild(b);
        }
        document.body.appendChild(menu);
        const w = menu.offsetWidth, h = menu.offsetHeight;
        menu.style.left = `${Math.max(4, Math.min(ev.clientX, window.innerWidth - w - 4))}px`;
        menu.style.top = `${Math.max(4, Math.min(ev.clientY, window.innerHeight - h - 4))}px`;
        st.fieldMenuClose = (e) => {
            if (e.type === 'keydown' && (e.key !== 'Escape' || escapeCovered(menu, e))) return;
            if (e.type === 'pointerdown' && menu.contains(e.target)) return;
            this._s3dCloseFieldMenu();
        };
        window.addEventListener('pointerdown', st.fieldMenuClose, true);
        window.addEventListener('keydown', st.fieldMenuClose, true);
        window.addEventListener('blur', st.fieldMenuClose);
    }

    _s3dCloseFieldMenu() {
        const st = this._s3dState();
        const menu = document.getElementById('s3d-field-menu');
        if (menu) menu.remove();
        if (st.fieldMenuClose) {
            window.removeEventListener('pointerdown', st.fieldMenuClose, true);
            window.removeEventListener('keydown', st.fieldMenuClose, true);
            window.removeEventListener('blur', st.fieldMenuClose);
            st.fieldMenuClose = null;
        }
    }

    // ── the Curve and the corners, as they stand ──────────────────────────

    // "Curve: 7.5° per joint, concave, 45° in all." The Curve is the
    // Header/Footer tab's; a corner's seam takes no curve angle, so it is
    // left out.
    _s3dCurveText(layer, p) {
        if (!s3dCurveOn(layer)) {
            // (bends set by hand at picked seams, app-bends.js)
            const wall = typeof this.riggingBentWall === 'function' ? this.riggingBentWall(layer) : null;
            if (wall) return `${_t('Bent by hand on the Header/Footer tab.')} ${this.riggingCrewLine(wall)}`;
            return _t('No curve. The Curve on the Header/Footer tab bends the column joints.');
        }
        const cannot = typeof this._curveCannot === 'function' ? this._curveCannot(layer) : '';
        if (cannot) return _t('The Curve is on but cannot be laid: {why}.', { why: cannot });
        // The calculator's answer for the screen as it stands: one it
        // refused (QA, 2026-12-03: a 20% curve needing 24° a joint) lays
        // nothing, and with no angle laid the readout says so in the
        // tab's own words rather than reading angles off where the
        // screens happen to stand. Angles laid before stay, and are what
        // the readout then describes. Not worked out yet: asked for, and
        // the readout is drawn again when it lands.
        const solved = this._s3dCurveAnswer(layer);
        if (solved && solved.errors && solved.errors.length && !this._s3dCurveLaid(layer, p)) {
            return `${_t('The Curve is on but cannot be laid.')} ${solved.errors[0]} ${_t('Every joint stands flat.')}`;
        }
        // A grouped row's Curve runs across its screens: every joint of
        // the row, the seams between them too (app-curve.js).
        const row = typeof this.riggingCurveAcross === 'function' ? this.riggingCurveAcross(layer) : null;
        const tail = row ? ` ${_t('It runs across {name}.', { name: row.name })}` : '';
        let angles = row ? row.angles : null;
        if (!angles) {
            const cols = this._s3dGridCounts(layer).cols;
            const seams = s3dCornerSeams(layer, cols);
            angles = [];
            for (let j = 0; j < cols - 1; j++) {
                if (!seams.has(j)) angles.push(Number((p.jointsCol || {})[String(j)]) || 0);
            }
        }
        const bent = angles.filter(a => Math.abs(a) > 1e-9);
        if (!bent.length) return _t('Curve on, every joint flat.') + tail;
        const deg = (a) => `${round(Math.abs(a), 2)}°`;
        const mags = [...new Set(bent.map(a => round(Math.abs(a), 2)))].sort((a, b) => a - b);
        const convex = (layer.riggingCurve && layer.riggingCurve.bend) === 'convex';
        const v = { angle: deg(mags[0]), most: deg(mags[mags.length - 1]), n: bent.length, total: angles.length,
            all: `${round(Math.abs(bent.reduce((s, a) => s + a, 0)), 1)}°` };
        let said;
        if (mags.length === 1 && bent.length === angles.length) {
            said = convex ? _t('Curve: {angle} per joint, convex, {all} in all.', v) : _t('Curve: {angle} per joint, concave, {all} in all.', v);
        } else if (mags.length === 1) {
            said = convex ? _t('Curve: {angle} at {n} of {total} joints, convex, {all} in all.', v)
                : _t('Curve: {angle} at {n} of {total} joints, concave, {all} in all.', v);
        } else {
            said = convex ? _t('Curve: {angle} to {most} at {n} of {total} joints, convex, {all} in all.', v)
                : _t('Curve: {angle} to {most} at {n} of {total} joints, concave, {all} in all.', v);
        }
        return said + tail;
    }

    // The Curve's answer for `layer` as it stands (app-curve.js), or null
    // while it is worked out in the background; when it lands the panel's
    // readouts are drawn again.
    _s3dCurveAnswer(layer) {
        if (typeof this.riggingCurveCached !== 'function') return null;
        const hit = this.riggingCurveCached(layer);
        if (hit || typeof this.riggingCurveRequest !== 'function') return hit;
        const id = layer.id;
        this.riggingCurveRequest(this._curveInput(layer)).then(() => {
            const now = this._s3dCurrentScreen();
            if (now && now.id === id) this._s3dPanelReadouts(now, this._s3dPlacementOf(now));
        }, () => {});
        return null;
    }

    // Does the screen (every screen of its grouped wall) stand at any curve
    // angle the Curve laid: a column joint of its own not flat.
    _s3dCurveLaid(layer, p) {
        const bent = (table) => Object.values(table || {}).some(a => Math.abs(Number(a) || 0) > 1e-9);
        const row = typeof this._curveRow === 'function' ? this._curveRow(layer) : null;
        const all = row && this._curveMulti(row) ? this._curveAll(row) : [layer];
        return all.some(m => bent(m === layer ? p.jointsCol : (this._s3dPlacementOf(m) || {}).jointsCol));
    }

    _s3dPanelReadouts(layer, p) {
        const curve = document.getElementById('s3d-curve-info');
        if (curve) {
            const text = this._s3dCurveText(layer, p);
            if (curve.textContent !== text) curve.textContent = text;
        }
        const host = document.getElementById('s3d-corner-info');
        if (host) {
            // its own corners and the ones on the seams at its ends
            const list = typeof this._cornerListOf === 'function' ? this._cornerListOf(layer)
                : s3dCornersOn(layer, this._s3dGridCounts(layer).cols);
            const words = (at) => (typeof this.cornerSpotWords === 'function' ? this.cornerSpotWords(layer, at) : cornerSpotLabel(at));
            const lines = list.length
                ? list.map(c => (c.side === 'exterior' ? _t('{place}: Exterior 90°', { place: words(c.at) })
                    : _t('{place}: Interior 90°', { place: words(c.at) })))
                : [_t('None.')];
            const sig = lines.join('\n');
            if (host.dataset.sig !== sig) {
                host.dataset.sig = sig;
                host.innerHTML = '';
                lines.forEach(t => {
                    const row = document.createElement('div');
                    row.textContent = t;
                    host.appendChild(row);
                });
            }
        }
        const st = this._s3dState();
        if (st.corner && st.corner.layerId !== layer.id) this._s3dPickCorner(null);
        else if (st.corner) this._s3dFillCornerPop();
    }

    // The Curve's settings, on the Header/Footer tab, for this screen.
    _s3dOpenCurve() {
        const tab = document.querySelector('#view-tabs .view-tab[data-mode="rigging"]');
        if (!tab) return;
        sendClientLog('stage3d_open_curve', {});
        tab.click();
        requestAnimationFrame(() => {
            const box = document.getElementById('rigging-curve');
            if (!box) return;
            box.scrollIntoView({ block: 'nearest' });
            box.classList.remove('s3d-flash');
            void box.offsetWidth;
            box.classList.add('s3d-flash');
            setTimeout(() => box.classList.remove('s3d-flash'), 1400);
            const check = document.getElementById('rigging-curve-on');
            if (check) check.focus({ preventScroll: true });
        });
    }

    // ── corners picked in the view ────────────────────────────────────────

    // The corner spot a click on the picked screen lands on, in half steps
    // (3 the middle of panel 3, 3.5 the seam between 3 and 4), or null: a
    // seam between two columns, or the middle of a panel, within a short
    // reach. COLUMNS ONLY (owner, 2026-11-10: "it is allowing me to make
    // horizontal joints which is not right"): a click on or near a seam
    // between two rows picks nothing.
    _s3dSpotAt(hit) {
        if (!hit || !hit.entry || !hit.entry.built) return null;
        const built = hit.entry.built;
        const q = built.quads[hit.quad];
        if (!q) return null;
        const local = hit.entry.obj.worldToLocal(hit.point.clone());
        const p = [local.x, local.y, local.z];
        const ax = [q.tr[0] - q.tl[0], q.tr[1] - q.tl[1], q.tr[2] - q.tl[2]];
        const W = Math.hypot(ax[0], ax[1], ax[2]);
        const H = Math.hypot(q.bl[0] - q.tl[0], q.bl[1] - q.tl[1], q.bl[2] - q.tl[2]);
        if (!W || !H) return null;
        const u = ((p[0] - q.tl[0]) * ax[0] + (p[1] - q.tl[1]) * ax[1] + (p[2] - q.tl[2]) * ax[2]) / W;
        const across = q.u0 + u * ((q.u1 - q.u0) / W);
        const len = built.colLen[q.ci];
        const n = built.colLen.length;
        const near = Math.min(120, 0.18 * Math.min(len, H));
        const cands = [];
        if (q.ci > 0) cands.push([across, q.ci + 0.5]);
        if (q.ci < n - 1) cands.push([len - across, q.ci + 1.5]);
        cands.push([Math.abs(across - len / 2), q.ci + 1]);
        // the seam at either end, with a screen of its group standing
        // beside it there (app-corners.js _cornerSpotsOf, owner 2026-12-04)
        const layer = ((this.project && this.project.layers) || []).find(l => l.id === hit.entry.id);
        const ends = layer && typeof this._cornerSpotsOf === 'function' ? this._cornerSpotsOf(layer) : [];
        if (q.ci === 0 && ends.includes(0.5)) cands.push([across, 0.5]);
        if (q.ci === n - 1 && ends.includes(n + 0.5)) cands.push([len - across, n + 0.5]);
        const best = cands.filter(c => c[0] < near).sort((a, b) => a[0] - b[0])[0];
        if (!best) return null;
        // nearer a seam between two rows than to the column spot: nothing
        const down = ((p[0] - q.tl[0]) * (q.bl[0] - q.tl[0]) + (p[1] - q.tl[1]) * (q.bl[1] - q.tl[1])
            + (p[2] - q.tl[2]) * (q.bl[2] - q.tl[2])) / H;
        const nRows = built.rowLen.length;
        const rowLen = built.rowLen[q.ri] || H;
        const along = q.w0 + down;
        const rowSeam = Math.min(q.ri > 0 ? along : Infinity, q.ri < nRows - 1 ? rowLen - along : Infinity);
        if (rowSeam < near && rowSeam <= best[0]) return null;
        return best[1];
    }

    // Pick spot `at` of screen `layerId` for a corner (null lets go): the
    // spot is marked on the screen and the picker opens beside the click.
    // With Add corners off (app-stage3d.js _s3dSetCorners) nothing is
    // picked: no spot is marked and no picker opens.
    _s3dPickCorner(layerId, at = null, clientX = null, clientY = null) {
        const st = this._s3dState();
        const pop = document.getElementById('s3d-corner-pop');
        const was = st.corner;
        if (!st.corners) at = null;
        if (layerId == null || at === null) {
            st.corner = null;
            if (pop) pop.hidden = true;
            this._s3dCornerPopListen(false);
        } else {
            st.corner = { layerId, at };
            // a seam with the screen beside it is marked on both screens
            const layer = ((this.project && this.project.layers) || []).find(l => l.id === layerId);
            const mirror = layer && typeof this._cornerMirror === 'function' ? this._cornerMirror(layer, at) : null;
            if (mirror) st.corner.mirror = { layerId: mirror.layer.id, at: mirror.at };
            this._s3dFillCornerPop();
            if (pop) {
                pop.hidden = false;
                this._s3dPlaceCornerPop(pop, clientX, clientY);
            }
            this._s3dCornerPopListen(true);
            sendClientLog('stage3d_corner_pick', { id: layerId, at, drawnMm: this._s3dSpotMm(layerId, at) });
        }
        if ((was || st.corner) && st.T && st.renderer) {
            this._s3dHighlight(this._s3dTokens());
            this._s3dRequestRender();
        }
    }

    _s3dFillCornerPop() {
        const st = this._s3dState();
        const c = st.corner;
        const pop = document.getElementById('s3d-corner-pop');
        if (!c || !pop) return;
        const layer = ((this.project && this.project.layers) || []).find(l => l.id === c.layerId);
        if (!layer) return;
        // the corners it shows, the ones on the seams at its ends too
        const list = typeof this._cornerListOf === 'function' ? this._cornerListOf(layer) : [];
        const had = list.find(x => x.at === c.at) || null;
        const free = had || typeof this._cornerFreeAt !== 'function' || this._cornerFreeAt(layer, c.at);
        const title = document.getElementById('s3d-corner-pop-title');
        const words = typeof this.cornerSpotWords === 'function' ? this.cornerSpotWords(layer, c.at) : cornerSpotLabel(c.at);
        if (title) title.textContent = _t('Corner, {place}', { place: runOn(words) });
        pop.querySelectorAll('[data-s3d-corner]').forEach(b => {
            const side = b.dataset.s3dCorner;
            b.classList.toggle('active', side === (had ? had.side : 'none'));
            b.disabled = side !== 'none' && !free;
        });
        const note = document.getElementById('s3d-corner-pop-note');
        if (note) {
            note.hidden = !!free;
            note.textContent = free ? '' : _t('Too close to another corner. Corners need a panel of their own for their corner bars.');
        }
    }

    // Beside the click, inside the view.
    _s3dPlaceCornerPop(pop, clientX, clientY) {
        const host = pop.offsetParent || pop.parentElement;
        if (!host) return;
        const r = host.getBoundingClientRect();
        const w = pop.offsetWidth, h = pop.offsetHeight;
        const x = clientX === null ? r.width / 2 - w / 2 : clientX - r.left + 14;
        const y = clientY === null ? r.height / 2 - h / 2 : clientY - r.top + 14;
        pop.style.left = `${Math.max(6, Math.min(x, r.width - w - 6))}px`;
        pop.style.top = `${Math.max(6, Math.min(y, r.height - h - 6))}px`;
    }

    // While the picker is up, a press anywhere else or Esc closes it.
    _s3dCornerPopListen(on) {
        const st = this._s3dState();
        if (st.cornerPopClose) {
            window.removeEventListener('pointerdown', st.cornerPopClose, true);
            window.removeEventListener('keydown', st.cornerPopClose, true);
            st.cornerPopClose = null;
        }
        if (!on) return;
        st.cornerPopClose = (e) => {
            const pop = document.getElementById('s3d-corner-pop');
            if (e.type === 'keydown') {
                if (e.key !== 'Escape' || escapeCovered(pop, e)) return;
                e.preventDefault();
                e.stopPropagation();
            } else if (pop && pop.contains(e.target)) {
                return;
            }
            this._s3dPickCorner(null);
        };
        window.addEventListener('pointerdown', st.cornerPopClose, true);
        window.addEventListener('keydown', st.cornerPopClose, true);
    }

    // A choice in the picker: written as the Header/Footer tab writes it.
    _s3dCornerChoose(side) {
        const st = this._s3dState();
        const c = st.corner;
        if (!c) return;
        const layer = ((this.project && this.project.layers) || []).find(l => l.id === c.layerId);
        this._s3dPickCorner(null);
        if (!layer || typeof this.setRiggingCornerAt !== 'function') return;
        const drawnMm = this._s3dSpotMm(layer.id, c.at);
        const set = this.setRiggingCornerAt(layer, c.at, side === 'none' ? null : side);
        if (set && side !== 'none') {
            // where the fold now stands, read off the screen as built, beside
            // where the mark was drawn: the two must be the same spot
            const foldMm = this._s3dFoldMm(layer, drawnMm);
            const off = drawnMm !== null && foldMm !== null && Math.abs(foldMm - drawnMm) > 1;
            sendClientLog('stage3d_corner_set', { id: layer.id, at: c.at, side, drawnMm, foldMm,
                ...(off ? { level: 'warning', note: 'the fold is not where the mark was drawn' } : {}) });
        }
        this._s3dSchedule();
        this._s3dRefreshPanel();
    }

    // Where corner spot `at` of a screen is marked, in mm along the screen
    // from its left end (as built now), or null.
    _s3dSpotMm(layerId, at) {
        const e = this._s3dState().entries.get(layerId);
        if (!e || !e.built || typeof this._s3dSpotColumn !== 'function') return null;
        const where = this._s3dSpotColumn(e.built, at);
        if (!where) return null;
        let g = where.u;
        for (let k = 0; k < where.i; k++) g += e.built.colLen[k];
        return round(g, 1);
    }

    // Where `layer` turns 90 degrees nearest `nearMm` along its width, in mm
    // from its left end, read off the cabinets of the top row as built with
    // its corners: the edge where one cabinet's heading meets another's
    // a quarter turn away. Null when there is no such turn.
    _s3dFoldMm(layer, nearMm) {
        const placement = this._s3dPlacementOf(layer);
        const built = s3dBuild(layer, placement);
        const top = built.quads.filter(q => q.ri === 0)
            .sort((a, b) => a.ci - b.ci || (a.fold || 0) - (b.fold || 0));
        let g = 0, best = null;
        for (let k = 0; k < top.length; k++) {
            const q = top[k];
            const w = Math.hypot(q.tr[0] - q.tl[0], q.tr[1] - q.tl[1], q.tr[2] - q.tl[2]);
            if (k > 0) {
                const p = top[k - 1];
                const h0 = Math.atan2(p.tr[2] - p.tl[2], p.tr[0] - p.tl[0]);
                const h1 = Math.atan2(q.tr[2] - q.tl[2], q.tr[0] - q.tl[0]);
                const turn = Math.abs(wrap180((h1 - h0) / DEG));
                if (turn > 45 && (best === null || nearMm === null || Math.abs(g - nearMm) < Math.abs(best - nearMm))) best = g;
            }
            g += w;
        }
        return best === null ? null : round(best, 1);
    }

    // Where on the page a corner spot is drawn (client px): a point on the
    // screen 20 mm left of the seam or of the panel's middle, a third of
    // the way down the middle row, so a test can click it the way a person
    // would. Changes nothing.
    _s3dDebugSpot(layerId, at) {
        const st = this._s3dState();
        const e = st.entries.get(layerId);
        if (!e || !e.built || !st.renderer) return null;
        const b = e.built;
        const where = this._s3dSpotColumn(b, at);
        if (!where) return null;
        const k = Math.floor(b.rowLen.length / 2);
        // the seam at its left end: 20 mm right of it, on this screen
        const local = where.u > 0
            ? b.point(where.i, where.u - 20, k, b.rowLen[k] / 3)
            : where.i === 0 ? b.point(0, 20, k, b.rowLen[k] / 3)
                : b.point(where.i - 1, b.colLen[where.i - 1] - 20, k, b.rowLen[k] / 3);
        e.obj.updateMatrixWorld(true);
        const v = new st.T.Vector3(local[0], local[1], local[2]).applyMatrix4(e.obj.matrixWorld).project(st.camera);
        const rect = st.renderer.domElement.getBoundingClientRect();
        return [rect.left + (v.x + 1) / 2 * rect.width, rect.top + (1 - v.y) / 2 * rect.height];
    }
}

for (const k of Object.getOwnPropertyNames(_Stage3DPanel.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Stage3DPanel.prototype, k));
    }
}
