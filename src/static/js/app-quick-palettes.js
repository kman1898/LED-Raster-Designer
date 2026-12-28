// app-quick-palettes: the Pixel Map tab's Quick Palettes section - eight
// one-click Color 1 / Color 2 pairs for the selected screens, a style
// switch, Shuffle, and a Hue slider that fine-tunes the set and the
// screens together. The color math is quick-palettes.js; the eight pairs
// a user keeps for themselves are a preference (app-preferences.js,
// quickPaletteSource / quickPaletteColors).
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';
import {
    QUICK_PALETTE_STYLES, generateQuickPalettes, hueOf, normalizeQuickPalettes, rotateHue,
} from './quick-palettes.js';

const STYLE_KEY = 'ledRasterQuickPaletteStyle';

const HUE_STEP = 'Adjust Palette Hue';
const HUE_STEP_KEY = 'quick-palette-hue';
// A run of arrow keys is one undo step however slowly it is tapped, and it
// ends when the person leaves the slider. This only bounds a run that never
// ends that way: a minute's pause closes it too.
const HUE_RUN_MS = 60000;

class _QuickPalettes {
    // ── state ─────────────────────────────────────────────────────────
    // Per session, not per screen: the style the user last picked (kept
    // across launches), the hue the auto set is built around, whether the
    // set was shuffled, and the Hue slider's offset. The set is rebuilt
    // around a screen's own color when the selection changes to another
    // screen, or its colors are changed in the Colors section
    // (_qpColorsEdited), so picking a swatch never moves the set out from
    // under you.
    //
    // The slider is measured against the set on show (`set` numbers it), so
    // 0 always means the colors the screens have now. `anchors` holds, per
    // screen the slider has moved, the pair it started from, the slider
    // position it started at, and the pair last written: every move turns
    // from the start, so many small moves never drift and a reset lands on
    // the first colors exactly. A screen whose colors no longer match the
    // last write was changed some other way, and starts again from there.
    _qpState() {
        if (!this._quickPalette) {
            let style = 'tonal';
            try {
                const saved = localStorage.getItem(STYLE_KEY);
                if (saved && QUICK_PALETTE_STYLES[saved]) style = saved;
            } catch (e) { /* storage blocked: the default style */ }
            this._quickPalette = {
                style, baseHue: null, current: null, shuffled: false,
                shift: 0, selectionKey: null, set: 0, serial: 0, anchors: new Map(),
                moved: null, pressed: false, before: null,
            };
        }
        return this._quickPalette;
    }

    // The selected screens (image and text layers carry no tile colors).
    _qpScreens() {
        return (this.getSelectedLayers() || []).filter(l => l && (l.type || 'screen') === 'screen');
    }

    _qpSelectionKey() {
        return this._qpScreens().map(l => l.id).join(',');
    }

    _qpPairOf(layer) {
        const hex = (c, fallback) => {
            if (c && Number.isFinite(Number(c.r)) && Number.isFinite(Number(c.g)) && Number.isFinite(Number(c.b))) {
                return this.rgbToHex(Number(c.r), Number(c.g), Number(c.b)).toUpperCase();
            }
            return fallback;
        };
        return [hex(layer && layer.color1, '#404680'), hex(layer && layer.color2, '#959CB8')];
    }

    _qpSource() {
        const prefs = this.getPreferences();
        return prefs.quickPaletteSource === 'custom' ? 'custom' : 'auto';
    }

    // The eight pairs as the swatches show them: the user's own set or
    // the one built around the screen's color, turned by the Hue slider.
    getQuickPalettes() {
        const st = this._qpState();
        let pairs;
        if (this._qpSource() === 'custom') {
            pairs = normalizeQuickPalettes(this.getPreferences().quickPaletteColors);
        } else {
            const keepCurrent = !st.shuffled && st.style === 'tonal' && st.current;
            pairs = generateQuickPalettes(st.baseHue, st.style, keepCurrent ? st.current : null);
        }
        return pairs.map(([a, b]) => [rotateHue(a, st.shift), rotateHue(b, st.shift)]);
    }

    // ── wiring ────────────────────────────────────────────────────────
    setupQuickPalettes() {
        const $ = (id) => document.getElementById(id);
        if (!$('quick-palettes-panel')) return;
        // Handlers read the state each time, never a copy taken here.
        const S = () => this._qpState();

        document.querySelectorAll('#quick-palette-styles .qp-style').forEach(btn => {
            btn.addEventListener('click', () => {
                S().style = btn.dataset.style;
                try { localStorage.setItem(STYLE_KEY, S().style); } catch (e) { /* storage blocked */ }
                this.renderQuickPalettes();
                sendClientLog('quick_palette_style', { style: S().style, colors: this._qpLogSet() },
                    { area: 'pixelmap', msg: `Quick Palettes style ${S().style}` });
            });
        });

        $('quick-palette-shuffle').addEventListener('click', () => {
            // Shuffle builds a fresh set from a random hue and puts the
            // slider back to 0, so the eight it shows are the new set.
            this._qpNewSet();
            const st = S();
            st.baseHue = Math.floor(Math.random() * 360);
            st.shuffled = true;
            this.renderQuickPalettes();
            sendClientLog('quick_palette_shuffled', { baseHue: st.baseHue, style: st.style, colors: this._qpLogSet() },
                { area: 'pixelmap', msg: `Quick Palettes shuffled around hue ${st.baseHue}` });
        });

        // The slider follows `input`. Nothing starts until the thumb really
        // moves, so a press that moves nothing leaves nothing open. An undo
        // step lands when the adjustment ends: a press of the mouse when it
        // is let go (the browser need not fire `change`, say after a drag
        // back to where it began), a run of arrow keys when the person
        // leaves the slider, undoes, or does anything else that takes a
        // step: each tap is a degree, too small to be worth an Undo of its
        // own, so a run is one adjustment like a drag.
        const hue = $('quick-palette-hue');
        const follow = () => {
            const st = S();
            const to = Math.max(-180, Math.min(180, parseInt(hue.value, 10) || 0));
            if (to === st.shift) return;
            const screens = this._qpScreens();
            if (screens.length && screens.every(l => this._layerLocked(l))) {
                // Nothing changes, so the slider goes back and no step is
                // taken. A mixed selection goes to the funnel, which holds
                // the locked screens back and turns the others.
                hue.value = String(st.shift);
                this._reportLockedEdit(screens);
                return;
            }
            // The pairs this adjustment began on, to tell a real change.
            if (!st.moved) st.moved = new Map(screens.map(l => [l.id, this._qpPairOf(l).join('|')]));
            this._qpTurn(to);
        };
        const commit = (run) => {
            const st = S();
            const began = st.moved;
            if (!began) return;
            st.moved = null;
            // Out and back to where it began: nothing to record.
            if (this._qpScreens().every(l => began.get(l.id) === this._qpPairOf(l).join('|'))) return;
            // One line per adjustment; a run of arrow-key taps folds into
            // one on the server (2026-11-19).
            const turned = this._qpScreens();
            sendClientLog('quick_palette_hue', {
                shift: st.shift, screens: turned.map(l => ({ name: l.name, colors: this._qpPairOf(l) })).slice(0, 8),
            }, {
                area: 'pixelmap', fold: 'quick-palette-hue',
                msg: `Palette hue ${st.shift > 0 ? '+' : ''}${st.shift} deg: `
                    + turned.slice(0, 6).map(l => `${l.name} ${this._qpPairOf(l).join(' / ')}`).join(', '),
            });
            this.updateLayers(this.getSettingsLayers());
            if (run) this.debouncedSaveState(HUE_STEP, HUE_RUN_MS, HUE_STEP_KEY);
            else this.saveState(HUE_STEP);
        };
        // One adjustment made in one go: a double-click, or the readout.
        const resetHue = () => {
            this._qpEndKeyRun();
            hue.value = '0';
            follow();
            commit(false);
        };
        const release = () => {
            const st = S();
            if (!st.pressed) return;
            st.pressed = false;
            commit(false);
            // A refused drag ends here: the next one says its error again.
            this._reportLockedEdit([]);
        };
        hue.addEventListener('pointerdown', () => {
            this._qpEndKeyRun();
            commit(false);
            S().pressed = true;
        });
        window.addEventListener('pointerup', release, true);
        window.addEventListener('pointercancel', release, true);
        hue.addEventListener('input', follow);
        hue.addEventListener('change', () => {
            follow();
            if (S().pressed) return;
            commit(true);
            this._reportLockedEdit([]);
        });
        hue.addEventListener('blur', () => {
            commit(false);
            this._qpEndKeyRun();
        });
        hue.addEventListener('dblclick', resetHue);
        $('quick-palette-hue-reset').addEventListener('click', () => {
            if (S().shift !== 0) resetHue();
        });

        this.renderQuickPalettes();
    }

    // Where a screen's colors start from for the slider (see _qpState).
    _qpAnchor(layer) {
        const st = this._qpState();
        const pair = this._qpPairOf(layer);
        const held = st.anchors.get(layer.id);
        if (held && held.shown === pair.join('|')) return held;
        return { pair, from: st.shift, shown: pair.join('|') };
    }

    // Move the slider to `to`, turning the selected screens with it. The
    // anchors are written after the funnel: a screen it held back did not
    // move, so it starts again from where it is when it next can.
    _qpTurn(to) {
        const st = this._qpState();
        const plan = new Map(this._qpScreens().map(l => {
            const anchor = this._qpAnchor(l);
            return [l.id, { anchor, pair: anchor.pair.map(c => rotateHue(c, to - anchor.from)) }];
        }));
        st.shift = to;
        this.applyToSelectedLayers(layer => {
            const turn = plan.get(layer.id);
            if (!turn) return;
            // Over the old object, keeping its key order, so a screen
            // turned back to where it began reads as unchanged in history.
            layer.color1 = { ...layer.color1, ...this.hexToRgb(turn.pair[0]) };
            layer.color2 = { ...layer.color2, ...this.hexToRgb(turn.pair[1]) };
        });
        this._qpScreens().forEach(l => {
            const turn = plan.get(l.id);
            const shown = this._qpPairOf(l).join('|');
            if (turn && shown === turn.pair.join('|')) st.anchors.set(l.id, { ...turn.anchor, shown });
            else st.anchors.delete(l.id);
        });
        if (window.canvasRenderer) window.canvasRenderer.render();
        this.renderQuickPalettes();
        this._qpSyncColorInputs();
    }

    // A run of arrow keys still waiting on its step lands now.
    _qpEndKeyRun() {
        if (this._pendingSaveKey === HUE_STEP_KEY) this._flushPendingSaveState();
    }

    // A new set on show: the slider starts at 0 from the colors the
    // screens have now. What it was doing lands first, on the old set.
    _qpNewSet() {
        this._qpEndKeyRun();
        const st = this._qpState();
        // Never a number used before, though undo can put an older set
        // back on show: a step's slider belongs to its own set only.
        st.serial = Math.max(st.serial, st.set) + 1;
        st.set = st.serial;
        st.shift = 0;
        st.anchors = new Map();
    }

    // ── undo and redo ─────────────────────────────────────────────────
    // A history entry carries the slider as it stood (saveState), so undo
    // and redo put it back with the colors it was measured from. An entry
    // taken on another set says nothing about this one: the slider reads 0.
    //
    // It carries the eight too: `build`, the set on show as the step lands,
    // and `before`, the set on show before it. Only a color typed in the
    // Colors section builds the set again inside a step (_qpColorsEdited
    // keeps the set it replaced), so for any other step the two are the
    // same. Undo puts back the undone step's `before`, redo the step's
    // `build`: an undone color brings back the eight it was picked from,
    // not the eight built around the color taken away. Another page's step
    // (`foreign`) leaves a typed color's set for the step it is waiting on.
    _qpHistoryRecord(foreign = false) {
        const st = this._qpState();
        const build = this._qpBuild();
        const before = !foreign && st.before && st.before.key === st.selectionKey ? st.before : build;
        if (!foreign) st.before = null;
        return { set: st.set, shift: st.shift, anchors: [...st.anchors], build, before };
    }

    // The set on show, as a history entry keeps it.
    _qpBuild() {
        const st = this._qpState();
        return {
            set: st.set, key: st.selectionKey, current: st.current ? [...st.current] : null,
            baseHue: st.baseHue, shuffled: st.shuffled,
        };
    }

    // `build` is the set to show again (see _qpHistoryRecord). It is only
    // put back on the screens it was built for; with others selected, the
    // set on show stays theirs.
    _qpRestoreHistory(record, build) {
        const st = this._qpState();
        st.moved = null;
        st.before = null;
        if (build && build.key != null && build.key === this._qpSelectionKey()) {
            st.set = build.set;
            st.selectionKey = build.key;
            st.current = build.current ? [...build.current] : null;
            st.baseHue = build.baseHue;
            st.shuffled = build.shuffled;
            st.shift = 0;
            st.anchors = new Map();
        } else {
            this.loadQuickPalettes();
        }
        const same = !!record && record.set === st.set;
        st.shift = same ? record.shift : 0;
        st.anchors = new Map(same ? record.anchors : []);
        this.renderQuickPalettes();
    }

    // A project opened or made new (resetHistory): whatever the ids say,
    // these are other screens, so they get their own set.
    _qpProjectChanged() {
        if (!this._quickPalette) return;
        this._quickPalette.moved = null;
        this._quickPalette.before = null;
        this._quickPalette.selectionKey = null;
        this.loadQuickPalettes();
    }

    // The set on show, for the log: eight "#c1/#c2" pairs.
    _qpLogSet() {
        try { return this.getQuickPalettes().map(p => `${p[0]}/${p[1]}`); } catch (e) { return null; }
    }

    // Color the selected screens with pair `index` of the set on show.
    applyQuickPalette(index) {
        const pair = this.getQuickPalettes()[index];
        if (!pair) return;
        const onto = this.getSelectedLayers().filter(l => (l.type || 'screen') === 'screen');
        sendClientLog('quick_palette_applied', { index: index + 1, colors: pair, screens: onto.map(l => l.name).slice(0, 12) }, {
            area: 'pixelmap',
            msg: `Quick Palette ${index + 1} (${pair[0]} / ${pair[1]}) on ${onto.map(l => l.name).slice(0, 6).join(', ') || 'nothing selected'}`,
        });
        const c1 = this.hexToRgb(pair[0]);
        const c2 = this.hexToRgb(pair[1]);
        this.applyToSelectedLayers(layer => {
            if ((layer.type || 'screen') !== 'screen') return;
            layer.color1 = { ...c1 };
            layer.color2 = { ...c2 };
            // A pair is a checkerboard: a screen on a multi-color pattern
            // or drawn see-through would not show it, so both go back to
            // the plain checkerboard.
            if (layer.panelColorMode && layer.panelColorMode !== 'checker') layer.panelColorMode = 'checker';
            if (layer.transparentFill) layer.transparentFill = false;
        });
        if (window.canvasRenderer) window.canvasRenderer.render();
        this.updateLayers(this.getSettingsLayers());
        this.saveState('Apply Quick Palette');
        this._qpSyncColorInputs();
        if (typeof this.loadPaletteEditor === 'function') this.loadPaletteEditor();
        const tf = document.getElementById('transparent-fill');
        if (tf && this.currentLayer) tf.checked = !!this.currentLayer.transparentFill;
        this.renderQuickPalettes();
    }

    // The Colors section's two pickers show the current screen's pair.
    _qpSyncColorInputs() {
        const layer = this.currentLayer;
        if (!layer || (layer.type || 'screen') !== 'screen') return;
        const [h1, h2] = this._qpPairOf(layer);
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
        set('color1-picker', h1.toLowerCase());
        set('color2-picker', h2.toLowerCase());
        set('color1-hex', h1);
        set('color2-hex', h2);
        const s1 = document.getElementById('color1-picker-swatch');
        const s2 = document.getElementById('color2-picker-swatch');
        if (s1) s1.style.background = h1;
        if (s2) s2.style.background = h2;
        // These fields now show what the screen holds; the Screen Info
        // baseline must agree or the next edit reads them as user edits.
        if (typeof this._captureScreenInfoBaseline === 'function') this._captureScreenInfoBaseline();
    }

    // Called when Screen Info fills for a selection (loadLayerToInputs). A
    // selection of other screens rebuilds the auto set around the first
    // one's color, slider at 0; the same selection only repaints.
    loadQuickPalettes() {
        const st = this._qpState();
        const key = this._qpSelectionKey();
        if (key !== st.selectionKey) {
            this._qpNewSet();
            st.selectionKey = key;
            const screens = this._qpScreens();
            const pair = screens.length ? this._qpPairOf(screens[0]) : null;
            st.current = pair;
            st.baseHue = hueOf(pair ? pair[0] : null);
            st.shuffled = false;
        }
        this.renderQuickPalettes();
    }

    // The selected screens' colors, to tell whether an edit changed them.
    _qpColorsSig() {
        return this._qpScreens().map(l => this._qpPairOf(l).join('|')).join(',');
    }

    // Color 1 or Color 2 was changed in the Colors section (`before` is
    // _qpColorsSig from just before): the auto set is built again around
    // the screen's new colors, as for a new selection, so in Tonal Palette
    // 1 is the colors the screen has now. An edit that changed nothing (a
    // locked screen, the same color again) leaves the set alone. A swatch
    // or the Hue slider never comes here, so they never move the set.
    // The set it replaces is kept for the step the edit takes (the first
    // one, when a drag in the picker builds it again and again).
    _qpColorsEdited(before) {
        if (before == null || before === this._qpColorsSig()) return;
        const st = this._qpState();
        if (!st.before) st.before = this._qpBuild();
        st.selectionKey = null;
        this.loadQuickPalettes();
    }

    renderQuickPalettes() {
        const panel = document.getElementById('quick-palettes-panel');
        const host = document.getElementById('quick-palette-swatches');
        if (!panel || !host) return;
        const st = this._qpState();
        const custom = this._qpSource() === 'custom';
        panel.classList.toggle('qp-custom', custom);
        document.querySelectorAll('#quick-palette-styles .qp-style').forEach(btn => {
            btn.setAttribute('aria-pressed', String(btn.dataset.style === st.style));
        });
        const hue = document.getElementById('quick-palette-hue');
        if (hue && String(st.shift) !== hue.value) hue.value = String(st.shift);
        // Paint the track with the screen's Color 1 as each slider position
        // would turn it (relative to where the slider sits now).
        if (hue) {
            const lead = this.currentLayer && (this.currentLayer.type || 'screen') === 'screen'
                ? this._qpPairOf(this.currentLayer)[0] : '#404680';
            const stops = [];
            for (let d = -180; d <= 180; d += 30) stops.push(rotateHue(lead, d - st.shift));
            hue.style.background = `linear-gradient(90deg, ${stops.join(', ')})`;
        }
        const readout = document.getElementById('quick-palette-hue-reset');
        if (readout) readout.textContent = `${st.shift > 0 ? '+' : ''}${st.shift}°`;

        const pairs = this.getQuickPalettes();
        const layer = this.currentLayer && (this.currentLayer.type || 'screen') === 'screen' ? this.currentLayer : null;
        const on = layer ? this._qpPairOf(layer).join('|') : null;
        const disabled = this._qpScreens().length === 0;
        let active = -1;
        // The same eight already drawn: only their pressed and disabled
        // states change. The page redraws this panel with everything else
        // (updateUI), at any moment a save comes back, and a button made
        // again between the press and the release of a click loses it.
        const drawn = host.querySelectorAll('.qp-swatch');
        const sig = JSON.stringify(pairs);
        if (this._qpDrawn && this._qpDrawn.host === host && this._qpDrawn.sig === sig
                && drawn.length === pairs.length) {
            drawn.forEach((b, i) => {
                const isOn = on === pairs[i].join('|') && active < 0;
                if (isOn) active = i;
                b.setAttribute('aria-pressed', String(isOn));
                b.disabled = disabled;
            });
            this._qpNote(custom, disabled, active, st);
            return;
        }
        this._qpDrawn = { host, sig };
        host.innerHTML = '';
        pairs.forEach((pair, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'qp-swatch';
            b.id = `quick-palette-${i + 1}`;
            b.dataset.index = String(i);
            b.title = `${pair[0]} / ${pair[1]}`;
            b.setAttribute('aria-label', _t('Palette {n}: {a} and {b}', { n: i + 1, a: pair[0], b: pair[1] }));
            const isOn = on === pair.join('|') && active < 0;
            if (isOn) active = i;
            b.setAttribute('aria-pressed', String(isOn));
            b.disabled = disabled;
            for (let r = 0; r < 3; r++) {
                for (let c = 0; c < 3; c++) {
                    const cell = document.createElement('i');
                    cell.style.background = (r + c) % 2 === 0 ? pair[0] : pair[1];
                    b.appendChild(cell);
                }
            }
            b.addEventListener('click', () => this.applyQuickPalette(i));
            host.appendChild(b);
        });
        this._qpNote(custom, disabled, active, st);
    }

    // The line under the swatches.
    _qpNote(custom, disabled, active, st) {
        const note = document.getElementById('quick-palette-note');
        if (note) {
            if (disabled) note.textContent = _t('Select a screen to color it.');
            else if (custom) note.textContent = _t('Your palettes, from Preferences.');
            else if (active === 0 && !st.shuffled && st.style === 'tonal' && st.shift === 0) note.textContent = _t('Palette 1 is this screen’s colors.');
            else note.textContent = active >= 0 ? _t('Palette {n}', { n: active + 1 }) : '';
        }
    }
}

for (const k of Object.getOwnPropertyNames(_QuickPalettes.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_QuickPalettes.prototype, k));
    }
}

