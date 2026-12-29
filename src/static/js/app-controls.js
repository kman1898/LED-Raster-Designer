// app-controls: the keys and the 3D mouse as the person has set them, for
// LEDRasterApp (the owner's rulings, 2026-11-18).
//
//   controlMatches(e, id)   is this key press the action's key? Every key
//                           handler asks this instead of naming a key.
//   the Controls tab        Preferences > Controls: every rebindable action
//                           by area, each key a chip to click and record,
//                           Esc cancels a recording, a key in use asks to
//                           swap, Reset per action and Reset all, a search
//                           box, the 3D mouse presets and per action
//                           buttons, and the fixed keys listed.
//   the labels              Help > Keyboard Shortcuts, the menus' printed
//                           keys and every tooltip that names a key say
//                           the person's keys.
//
// The keys live in the Preferences record (preferences.controls), saved
// with the dialog's Save like every other tab: on the computer running the
// app, never with the show. Every page that opens the designer from it (a
// joined laptop too) shares them, and the tab says so (owner, 2026-11-18);
// touch never follows them. The registry, the matching and the names are
// controls.js.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

const C = () => window.Controls;

// "A and B and C", "A or B or C".
const bothOf = (names) => names.reduce((a, b) => _t('{a} and {b}', { a, b }));
const eitherOf = (names) => names.reduce((a, b) => _t('{a} or {b}', { a, b }));

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g,
    ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

// The menu items whose printed key is an action's (data-action -> id).
const MENU_CONTROLS = {
    open: 'open', save: 'save', 'export-png': 'exportPng', 'export-psd': 'exportPsd',
    preferences: 'preferences', undo: 'undo', redo: 'redo', copy: 'copy', paste: 'paste',
    duplicate: 'duplicate', 'prev-port': 'prevPort', 'next-port': 'nextPort',
    fit: 'fitToView', 'actual-size': 'zoomToSelection', 'toggle-snap': 'toggleSnap',
    delete: 'deleteScreen',
};

// A recording takes every key first: on the window, capturing, registered
// as this module loads, so ahead of every handler the app adds later
// (Esc closing Preferences, the 3D view's keys, the canvas's shortcuts).
if (typeof window !== 'undefined') {
    window.addEventListener('keydown', (e) => {
        const app = window.app;
        if (!app || !app._controlsRecording) return;
        app._controlsRecordKey(e);
    }, true);
    window.addEventListener('mousedown', (e) => {
        const app = window.app;
        const rec = app && app._controlsRecording;
        if (!rec || (rec.chip && rec.chip.contains(e.target))) return;
        app._controlsStopRecording('');
    }, true);
}

class _Controls {
    // ── reading what is set ───────────────────────────────────────────────

    // The person's controls record: read straight off the cached
    // preferences, since every key press asks.
    controlsSet() {
        const sp = this._serverPreferences;
        if (sp && Object.keys(sp).length > 0) return sp.controls || null;
        try {
            return (JSON.parse(localStorage.getItem('appPreferences') || '{}') || {}).controls || null;
        } catch (_) {
            return null;
        }
    }

    _controlsMac() {
        return typeof this._isMacPlatform === 'function' && this._isMacPlatform();
    }

    controlMatches(e, id) {
        const lib = C();
        return !!(lib && e && lib.matches(e, id, this.controlsSet(), this._controlsMac()));
    }

    controlKeys(id) {
        return C().keysFor(this.controlsSet(), id);
    }

    // The action's keys in words ('Ctrl+Z'; two keys 'Delete or
    // Backspace'; none 'no key').
    controlKeyText(id, set) {
        const keys = C().keysFor(set === undefined ? this.controlsSet() : set, id);
        if (!keys.length) return _t('no key');
        return eitherOf(keys.map(k => _tKeys(C().format(k, this._controlsMac()))));
    }

    controlMouseMap() {
        return C().mouseMap(this.controlsSet());
    }

    // ── the labels: menus, tooltips, the 3D hint ─────────────────────────

    // A tooltip written with {key:<id>} where it names a key: the
    // person's key goes in.
    // While every key it names is shipped, the template's own words stand
    // (data-tooltip as written, say "Ctrl/Cmd+Shift+1").
    controlTipText(el) {
        if (el.dataset.shippedTip === undefined) el.dataset.shippedTip = el.getAttribute('data-tooltip') || '';
        const tpl = el.getAttribute('data-control-tip') || '';
        const ids = [...tpl.matchAll(/\{key:([A-Za-z0-9]+)\}/g)].map(m => m[1]);
        const set = this.controlsSet();
        if (ids.every(id => C().isDefault(set, id))) return el.dataset.shippedTip;
        return tpl.replace(/\{key:([A-Za-z0-9]+)\}/g, (m, id) => this.controlKeyText(id));
    }

    // The person's changes as a small object for the log: the keys they
    // set, and the 3D preset and any action moved off it.
    controlsLogSummary(set) {
        const c = C().clone(set === undefined ? this.controlsSet() : set);
        return { keys: c.keys, mouse3d: c.mouse3d };
    }

    refreshControlLabels() {
        if (!C() || typeof document === 'undefined') return;
        document.querySelectorAll('[data-control-tip]').forEach(el => {
            el.setAttribute('data-tooltip', this.controlTipText(el));
        });
        if (typeof this.updateShortcutLabels === 'function') this.updateShortcutLabels();
        this._controlsRefreshHint();
    }

    // The printed key of a menu item: the template's own while the action
    // keeps its shipped keys (the words the menus always printed), else
    // the person's first key. Null: the item names no action.
    controlMenuShortcut(option, isMac) {
        const id = MENU_CONTROLS[option.getAttribute('data-action')];
        const tpl = option.getAttribute(isMac ? 'data-shortcut-mac' : 'data-shortcut-win');
        if (!id || !C()) return tpl;
        const set = this.controlsSet();
        if (C().isDefault(set, id)) return tpl;
        const keys = C().keysFor(set, id);
        return keys.length ? C().format(keys[0], isMac) : null;
    }

    // The 3D view's corner hint and its tooltip say the mouse as set; the
    // Standard preset keeps the words the template has.
    _controlsRefreshHint() {
        const hint = document.getElementById('s3d-hint');
        if (!hint) return;
        if (hint.dataset.shippedText === undefined) {
            hint.dataset.shippedText = hint.textContent;
            hint.dataset.shippedTip = hint.getAttribute('data-tooltip') || '';
        }
        const map = this.controlMouseMap();
        if (map.preset === 'standard' && !map.custom) {
            hint.textContent = hint.dataset.shippedText;
            hint.setAttribute('data-tooltip', hint.dataset.shippedTip);
            return;
        }
        const g = this._controlsMouseWords(map);
        // (an action set to no button says nothing, never "Not set pans")
        const plain = g.orbit && g.pan;
        const acts = (last) => {
            const all = [g.orbit && _t('{orbit} orbits', g), g.pan && _t('{pan} pans', g), last].filter(Boolean);
            return all.length > 1 ? all.join(', ') : _t('The wheel zooms');
        };
        const zooms = g.zoom ? _t('{zoom} or the wheel zooms', g) : _t('the wheel zooms');
        hint.textContent = !plain ? `${g.orbit || g.pan || !g.zoom ? acts(zooms) : zooms}. ${_t('Trackpad: two fingers orbit, pinch zooms.')}` : g.zoom
            ? _t('{orbit} orbits, {pan} pans, {zoom} or the wheel zooms. Trackpad: two fingers orbit, pinch zooms.', g)
            : _t('{orbit} orbits, {pan} pans, the wheel zooms. Trackpad: two fingers orbit, pinch zooms.', g);
        const key = _tKeys(this._controlsMac() ? 'Cmd' : 'Ctrl');
        const picks = [g.select && _t('{select} selects a screen, with Shift or {key} to add one', { ...g, key }),
                       g.box && _t('{box} across empty space box-selects', g),
                       g.move && _t('{move} on a selected screen moves it', g)].filter(Boolean);
        hint.setAttribute('data-tooltip', [
            !plain ? `${_t('Getting around')}, ${[g.orbit && _t('{orbit} orbits', g), g.pan && _t('{pan} pans', g), zooms].filter(Boolean).join('; ')}.` : g.zoom
                ? _t('Getting around, {orbit} orbits; {pan} pans; {zoom} or the wheel zooms, and the wheel and a trackpad pinch always zoom toward the cursor.', g)
                : _t('Getting around, {orbit} orbits; {pan} pans; the wheel zooms, and the wheel and a trackpad pinch always zoom toward the cursor.', g),
            _t('On a trackpad, drag with two fingers to orbit and add Shift to pan.'),
            picks.length === 3
                ? _t('{select} selects a screen, with Shift or {key} to add one; {box} across empty space box-selects; {move} on a selected screen moves it.', { ...g, key })
                : picks.length ? `${picks.join('; ')}.` : '',
            _t('Right-click, or Control+click on a Mac, opens the screen menu.'),
            _t('The arrow keys nudge the selection, Page Up and Page Down raise and lower it, and Shift makes the step bigger.'),
            _t('Preferences > Controls sets the mouse; Help > Keyboard Shortcuts lists every gesture.'),
        ].filter(Boolean).join(' '));
    }

    // Each 3D mouse action in words ('Middle-drag', 'Shift+drag'). `zoom`
    // is what zooms besides the wheel, which always does; '' for nothing.
    _controlsMouseWords(map) {
        const mac = this._controlsMac();
        const out = {};
        C().MOUSE_ACTIONS.forEach(a => {
            out[a.id] = map.actions[a.id].button === 'none' ? ''
                : C().mouseName(map.actions[a.id], mac, a.id === 'select' ? 'click' : 'drag');
        });
        if (map.actions.zoom.button === 'wheel') out.zoom = '';
        return out;
    }

    // ── Help > Keyboard Shortcuts ─────────────────────────────────────────

    // A chord as the modal writes it: the command key in a [data-sc-mod]
    // span (the modal's rule), the rest as text.
    _controlChordHtml(chord, mac) {
        const lib = C();
        const parts = lib.format(chord, mac).split('+').map(_tKeys);
        const hasMod = chord.split('+')[0] === 'mod';
        return parts.map((p, i) => (hasMod && i === 0
            ? `<span data-sc-mod>${esc(p)}</span>` : esc(p))).join('+');
    }

    // The cells that hold keys alone ("+Shift+Z", "Tab") come from the
    // template in English: named as this keyboard prints them, once.
    _shortcutKeysSaid(modal) {
        if (lrdI18n.lang() === 'en' || modal.dataset.keysSaid) return;
        modal.dataset.keysSaid = '1';
        modal.querySelectorAll('.sc-key').forEach(cell => {
            const walk = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
            while (walk.nextNode()) {
                const words = walk.currentNode.data.match(/\p{L}+/gu) || [];
                if (words.every(w => w.length === 1 || /^(Shift|Alt|Ctrl|Cmd|Tab|Esc|Enter|Backspace|Del)$/.test(w))) {
                    walk.currentNode.data = walk.currentNode.data.replace(/[A-Z][a-z]+/g, w => _tKeys(w));
                }
            }
        });
    }

    // Every key cell that names actions ([data-sc-control="a b"]) says the
    // person's keys; a cell whose actions all keep their shipped keys
    // keeps the template's words. The 3D section's mouse rows follow the
    // mouse map the same way.
    fillShortcutsHelp(modal) {
        if (!modal || !C()) return;
        this._shortcutKeysSaid(modal);
        const set = this.controlsSet();
        const mac = this._controlsMac();
        modal.querySelectorAll('[data-sc-control]').forEach(cell => {
            if (cell.dataset.shipped === undefined) cell.dataset.shipped = cell.innerHTML;
            const ids = cell.getAttribute('data-sc-control').split(/\s+/).filter(Boolean);
            if (ids.every(id => C().isDefault(set, id))) {
                cell.innerHTML = cell.dataset.shipped;
                return;
            }
            const one = ids.length === 1;
            cell.innerHTML = ids.map(id => {
                const keys = C().keysFor(set, id);
                if (!keys.length) return _h('no key');
                return keys.map(k => this._controlChordHtml(k, mac)).join(one ? ' / ' : ', ');
            }).join(' / ');
        });
        const rows = modal.querySelector('[data-sc-mouse-rows]');
        if (rows) {
            if (rows.dataset.shipped === undefined) rows.dataset.shipped = rows.innerHTML;
            const map = C().mouseMap(set);
            if (map.preset === 'standard' && !map.custom) {
                rows.innerHTML = rows.dataset.shipped;
            } else {
                const g = this._controlsMouseWords(map);
                const row = (k, v) => `<tr><td class="sc-key">${esc(k)}</td><td>${esc(v)}</td></tr>`;
                rows.innerHTML = [
                    g.orbit && row(g.orbit, map.actions.orbit.button === 'left' && map.actions.orbit.mod === 'none'
                        ? _t('Orbit around the middle of the view (from empty space)') : _t('Orbit the view')),
                    g.pan && row(g.pan, _t('Pan the view')),
                    row(_t('Scroll wheel / pinch'), g.zoom
                        ? _t('Zoom toward the cursor; {gesture} zooms too', { gesture: g.zoom }) : _t('Zoom toward the cursor')),
                    row(_t('Two-finger drag / Shift+two-finger drag'), _t('Orbit / pan on a trackpad')),
                    g.select && row(_t('{gesture} a screen', { gesture: g.select }),
                        _t('Select it; with Shift or {key} it adds or takes out', { key: _tKeys(mac ? 'Cmd' : 'Ctrl') })),
                    g.box && row(_t('{gesture} across empty space', { gesture: g.box }), _t('Box-select the screens it touches')),
                    g.move && row(_t('{gesture} a selected screen', { gesture: g.move }), _t('Move it across the floor; with Shift, up or down')),
                    row(_t('Right-click (Control+click on a Mac)'), _t('Open the screen menu')),
                ].filter(Boolean).join('');
            }
        }
    }

    // ── the Controls tab ──────────────────────────────────────────────────

    // Called by fillPreferencesUI: the tab edits a copy (the draft) until
    // the dialog's Save.
    fillControlsTab(controls) {
        this._controlsDraft = C().clone(controls);
        this._controlsStopRecording('');
        this._controlsNote('');
        this._controlsRender();
    }

    // What Save stores.
    readControlsTab() {
        return C().clone(this._controlsDraft);
    }

    setupControlsTab() {
        const search = document.getElementById('pref-controls-search');
        if (search) search.addEventListener('input', () => this._controlsFilter());
        const all = document.getElementById('pref-controls-reset-all');
        if (all) all.addEventListener('click', () => this._controlsResetAll());
        const list = document.getElementById('pref-controls-list');
        if (!list) return;
        list.addEventListener('click', (e) => {
            const t = e.target.closest('button');
            if (!t || !list.contains(t)) return;
            if (t.classList.contains('pm-key-chip')) {
                this._controlsStartRecording(t.dataset.control, Number(t.dataset.index), t);
            } else if (t.classList.contains('pm-key-add')) {
                this._controlsStartRecording(t.dataset.control, -1, t);
            } else if (t.classList.contains('pm-key-remove')) {
                const id = t.dataset.control;
                const keys = C().keysFor(this._controlsDraft, id);
                keys.splice(Number(t.dataset.index), 1);
                this._controlsSet(C().withKeys(this._controlsDraft, id, keys));
                this._controlsNote('');
            } else if (t.classList.contains('pm-control-reset')) {
                this._controlsReset(t.dataset.control, t.dataset.mouse);
            }
        });
        list.addEventListener('change', (e) => {
            const t = e.target;
            if (t.id === 'pref-controls-preset') {
                this._controlsSet(C().withPreset(this._controlsDraft, t.value));
                sendClientLog('controls_preset', { preset: t.value });
                this._controlsNote('');
            } else if (t.dataset && t.dataset.mouse) {
                this._controlsMouseChange(t.dataset.mouse);
            }
        });
    }

    _controlsSet(draft) {
        this._controlsDraft = draft;
        this._controlsRender();
    }

    _controlsNote(text) {
        const el = document.getElementById('pref-controls-note');
        if (!el) return;
        el.textContent = text || '';
        el.hidden = !text;
    }

    _controlsRender() {
        const list = document.getElementById('pref-controls-list');
        if (!list || !C()) return;
        const lib = C();
        const draft = this._controlsDraft || lib.empty();
        const mac = this._controlsMac();
        const scroll = list.scrollTop;
        const html = [];
        lib.AREAS.forEach(area => {
            const acts = lib.ACTIONS.filter(a => a.area === area);
            if (!acts.length) return;
            html.push(`<div class="pm-controls-area" data-area="${esc(area)}"><h4>${esc(_t(area))}</h4>`);
            acts.forEach(a => {
                const label = _t(a.label);
                const keys = lib.keysFor(draft, a.id);
                const named = keys.map(k => _tKeys(lib.format(k, mac)));
                const chips = named.map((name, i) => {
                    return `<span class="pm-key"><button type="button" class="pm-key-chip" data-control="${a.id}" data-index="${i}" `
                        + `title="${_h('Click, then press the new key for {action}', { action: label })}">${esc(name)}</button>`
                        + `<button type="button" class="pm-key-remove" data-control="${a.id}" data-index="${i}" `
                        + `aria-label="${_h('Remove {key} from {action}', { key: name, action: label })}" title="${_h('Remove {key}', { key: name })}">&times;</button></span>`;
                }).join('');
                const none = keys.length ? '' : `<span class="pm-key-none">${_h('No key')}</span>`;
                const shipped = lib.formatList(a.keys, mac);
                const dflt = lib.isDefault(draft, a.id);
                html.push(`<div class="pm-control-row" data-control="${a.id}" data-search="${esc([label, _t(area), named.join(' ')].join(' ').toLowerCase())}">`
                    + `<span class="pm-control-label">${esc(label)}</span>`
                    + `<span class="pm-control-keys">${chips}${none}`
                    + `<button type="button" class="pm-key-add" data-control="${a.id}" aria-label="${_h('Add a key for {action}', { action: label })}" title="${_h('Add another key')}">+</button></span>`
                    + `<button type="button" class="btn pm-control-reset" data-control="${a.id}"${dflt ? ' disabled' : ''} `
                    + `title="${shipped ? _h('Back to {keys}', { keys: shipped }) : _h('Back to no key')}">${_h('Reset')}</button></div>`);
            });
            html.push('</div>');
        });
        // The 3D mouse and trackpad: a preset, then each action.
        const map = lib.mouseMap(draft);
        const names = lib.modNames(mac);
        const presetOpts = Object.keys(lib.PRESETS).map(k =>
            `<option value="${k}"${map.preset === k ? ' selected' : ''}>${esc(_t(lib.PRESETS[k].label))}</option>`).join('');
        // (what the search box finds these rows by, besides their labels)
        const mouseWords = _t('3d mouse'), fixedWord = _t('fixed');
        html.push(`<div class="pm-controls-area" data-area="3D mouse"><h4>${_h('3D mouse and trackpad')}</h4>`);
        html.push(`<div class="pm-control-row" data-search="${_h('3d mouse trackpad preset standard orbit first').toLowerCase()}">`
            + `<span class="pm-control-label">${_h('Preset')}</span><span class="pm-control-keys">`
            + `<select id="pref-controls-preset" aria-label="${_h('3D mouse preset')}">${presetOpts}</select>`
            + `<span class="pm-controls-hint">${map.preset === 'orbitFirst'
                ? _h('A drag on empty space orbits; Shift+drag draws the box.')
                : _h('Middle-drag orbits, right-drag pans, a left drag draws the box.')}</span>`
            + '</span><span></span></div>');
        lib.MOUSE_ACTIONS.forEach(a => {
            const label = _t(a.label);
            const v = map.actions[a.id];
            const buttons = (a.id === 'zoom' ? ['wheel'] : []).concat(['left', 'middle', 'right', 'none']);
            const bLabel = { wheel: _h('Wheel'), left: _h('Left button'), middle: _h('Middle button'), right: _h('Right button'), none: _h('Not set') };
            const bOpts = buttons.map(x => `<option value="${x}"${v.button === x ? ' selected' : ''}>${bLabel[x]}</option>`).join('');
            const mLabel = { none: _t('No key'), shift: _tKeys(names.shift), alt: _tKeys(names.alt), mod: _tKeys(names.mod) };
            const mOpts = lib.MODS.map(x => `<option value="${x}"${v.mod === x ? ' selected' : ''}>${esc(mLabel[x])}</option>`).join('');
            const pv = lib.PRESETS[map.preset].actions[a.id];
            const dflt = pv.button === v.button && pv.mod === v.mod;
            const words = lib.mouseName(v, mac, a.id === 'select' ? 'click' : 'drag');
            html.push(`<div class="pm-control-row" data-mouse-row="${a.id}" data-search="${esc([mouseWords, label, words].join(' ').toLowerCase())}">`
                + `<span class="pm-control-label">${esc(label)}</span><span class="pm-control-keys">`
                + `<select data-mouse="${a.id}" data-part="button" aria-label="${_h('{action} button', { action: label })}">${bOpts}</select>`
                + `<select data-mouse="${a.id}" data-part="mod" aria-label="${_h('{action} key', { action: label })}"${v.button === 'wheel' || v.button === 'none' ? ' disabled' : ''}>${mOpts}</select>`
                + '</span>'
                + `<button type="button" class="btn pm-control-reset" data-mouse="${a.id}"${dflt ? ' disabled' : ''} `
                + `title="${_h('Back to the preset: {gesture}', { gesture: lib.mouseName(pv, mac, a.id === 'select' ? 'click' : 'drag') })}">${_h('Reset')}</button></div>`);
        });
        html.push(`<div class="pm-controls-fine">${_h('The wheel and a trackpad pinch always zoom, and two fingers on a trackpad orbit. A tablet or phone keeps its touch gestures.')}</div>`);
        html.push('</div>');
        // The fixed keys, so nobody looks for them here in vain.
        html.push(`<div class="pm-controls-area" data-area="Fixed"><h4>${_h('Fixed keys')}</h4>`
            + `<div class="pm-controls-fine">${_h('These work the same everywhere and are not changed here.')}</div>`);
        lib.FIXED.forEach(f => {
            const keys = _t(f.keys), what = _t(f.what);
            html.push(`<div class="pm-control-row pm-control-fixed" data-search="${esc([fixedWord, keys, what].join(' ').toLowerCase())}">`
                + `<span class="pm-control-label">${esc(what)}</span>`
                + `<span class="pm-control-keys"><span class="pm-key-fixed">${esc(keys)}</span></span><span></span></div>`);
        });
        html.push('</div>');
        list.innerHTML = html.join('');
        list.scrollTop = scroll;
        this._controlsFilter();
    }

    // The search box: rows whose action, area or key holds every word.
    _controlsFilter() {
        const box = document.getElementById('pref-controls-search');
        const list = document.getElementById('pref-controls-list');
        if (!list) return;
        const words = String(box ? box.value : '').toLowerCase().split(/\s+/).filter(Boolean);
        let shown = 0;
        list.querySelectorAll('.pm-controls-area').forEach(area => {
            let any = false;
            area.querySelectorAll('.pm-control-row').forEach(row => {
                const hay = row.getAttribute('data-search') || '';
                const ok = words.every(w => hay.includes(w));
                row.hidden = !ok;
                if (ok) any = true;
            });
            area.hidden = !any;
            if (any) shown++;
        });
        let empty = list.querySelector('.pm-controls-empty');
        if (!shown) {
            if (!empty) {
                empty = document.createElement('div');
                empty.className = 'pm-controls-empty';
                list.appendChild(empty);
            }
            empty.textContent = _t('Nothing matches. Try another word or a key, like Ctrl.');
        } else if (empty) {
            empty.remove();
        }
    }

    // ── recording a key ───────────────────────────────────────────────────

    _controlsStartRecording(id, index, chip) {
        if (!C().action(id)) return;
        this._controlsStopRecording('');
        this._controlsRecording = { id, index, chip };
        chip.classList.add('recording');
        chip.dataset.was = chip.textContent;
        chip.textContent = _t('Press a key');
        chip.focus();
        this._controlsNote(_t('Press the new key for {action}. Esc cancels.', { action: _t(C().action(id).label) }));
    }

    _controlsStopRecording(note) {
        const rec = this._controlsRecording;
        this._controlsRecording = null;
        if (rec && rec.chip && rec.chip.isConnected) {
            rec.chip.classList.remove('recording');
            if (rec.chip.dataset.was !== undefined) rec.chip.textContent = rec.chip.dataset.was;
        }
        if (note !== undefined && rec) this._controlsNote(note);
    }

    // Every key goes here while recording, and no further: Esc cancels, a
    // modifier on its own waits for the key, a key the browser or the app
    // keeps is refused with a note, a key in use asks to swap.
    _controlsRecordKey(e) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat || e.isComposing) return;
        const rec = this._controlsRecording;
        const lib = C();
        const mac = this._controlsMac();
        if (e.key === 'Escape' || e.code === 'Escape') {
            if (!e.ctrlKey && !e.metaKey && !e.altKey) {
                this._controlsStopRecording('');
                return;
            }
        }
        const chord = lib.fromEvent(e, mac, !!(lib.action(rec.id) || {}).byKey);
        if (!chord) return;   // a modifier on its own: wait for the key
        const why = lib.refusal(chord, mac);
        if (why) {
            sendClientLog('controls_refused', { id: rec.id, chord });
            this._controlsStopRecording(why);
            return;
        }
        this._controlsStopRecording('');
        this._controlsAssign(rec.id, rec.index, chord);
    }

    // Put `chord` on action `id` (in place of key `index`, or added when
    // -1). A key another action has asks first, in the app's own dialog:
    // Yes moves it (the other action loses it), No changes nothing.
    async _controlsAssign(id, index, chord) {
        const lib = C();
        const mac = this._controlsMac();
        const draft = this._controlsDraft;
        const mine = lib.keysFor(draft, id);
        if (mine.includes(chord)) {
            this._controlsNote(_t('{key} is already {action}.', { key: _tKeys(lib.format(chord, mac)), action: _t(lib.action(id).label) }));
            return;
        }
        let next = draft;
        const taken = lib.conflicts(draft, id, chord);
        if (taken.length) {
            const others = bothOf(taken.map(t => _t(lib.action(t).label)));
            const yes = await this.appConfirm(
                _t('{key} is already {actions}. Use it here and clear {actions}?', { key: _tKeys(lib.format(chord, mac)), actions: others }),
                { id: 'controls-swap-modal', title: _t('Key in use'), okLabel: _t('Yes'), cancelLabel: _t('No') });
            sendClientLog('controls_swap', { id, chord, taken, yes });
            if (!yes) {
                this._controlsNote('');
                return;
            }
            taken.forEach(t => {
                next = lib.withKeys(next, t, lib.keysFor(next, t).filter(k => k !== chord));
            });
        }
        const keys = lib.keysFor(next, id);
        if (index >= 0 && index < keys.length) keys[index] = chord;
        else keys.push(chord);
        next = lib.withKeys(next, id, keys);
        sendClientLog('controls_set', { id, chord });
        this._controlsSet(next);
        this._controlsNote(_t('{action}: {keys}. Save keeps it.', { action: _t(lib.action(id).label), keys: lib.formatList(lib.keysFor(next, id), mac) }));
    }

    async _controlsReset(id, mouseId) {
        const lib = C();
        if (mouseId) {
            sendClientLog('controls_reset', { mouse: mouseId });
            this._controlsSet(lib.withMouse(this._controlsDraft, mouseId, null));
            this._controlsNote('');
            return;
        }
        const a = lib.action(id);
        if (!a) return;
        const mac = this._controlsMac();
        // Its shipped keys come back. Another action now holding one of
        // them where this one acts would answer the same key, so the swap
        // question asks first, the way recording a key in use does: Yes
        // takes the key back from it, No changes nothing.
        let next = this._controlsDraft;
        const taken = [];
        a.keys.forEach(k => {
            lib.conflicts(next, id, k).forEach(t => { if (!taken.some(x => x.t === t && x.k === k)) taken.push({ t, k }); });
        });
        if (taken.length) {
            const keys = [...new Set(taken.map(x => _tKeys(lib.format(x.k, mac))))];
            const others = bothOf([...new Set(taken.map(x => _t(lib.action(x.t).label)))]);
            const yes = await this.appConfirm(keys.length > 1
                ? _t('{keys} are already {actions}. Use it here and clear {actions}?', { keys: bothOf(keys), actions: others })
                : _t('{key} is already {actions}. Use it here and clear {actions}?', { key: keys[0], actions: others }),
                { id: 'controls-swap-modal', title: _t('Key in use'), okLabel: _t('Yes'), cancelLabel: _t('No') });
            sendClientLog('controls_swap', { id, reset: true, taken: taken.map(x => x.t), yes });
            if (!yes) {
                this._controlsNote('');
                return;
            }
            taken.forEach(({ t, k }) => {
                const cid = lib.normalize(k);
                next = lib.withKeys(next, t, lib.keysFor(next, t).filter(x => lib.conflicts(
                    lib.withKeys(lib.empty(), t, [x]), id, cid).indexOf(t) < 0));
            });
        }
        next = lib.withKeys(next, id, null);
        sendClientLog('controls_reset', { id });
        this._controlsSet(next);
        this._controlsNote(_t('{action} is back to {keys}.', { action: _t(a.label), keys: lib.formatList(a.keys, mac) }));
    }

    async _controlsResetAll() {
        const yes = await this.appConfirm(_t('Put every key and the 3D mouse back to their defaults?'),
            { id: 'controls-reset-all-modal', title: _t('Reset all controls'), okLabel: _t('Reset all') });
        if (!yes) return;
        this._controlsSet(C().empty());
        this._controlsNote(_t('Every control is back to its default. Save keeps it.'));
        sendClientLog('controls_reset_all', {});
    }

    async _controlsMouseChange(id) {
        const lib = C();
        const list = document.getElementById('pref-controls-list');
        const sel = (part) => list.querySelector(`select[data-mouse="${id}"][data-part="${part}"]`);
        const button = sel('button').value;
        const mod = button === 'wheel' || button === 'none' ? 'none' : sel('mod').value;
        const binding = { button, mod };
        const mac = this._controlsMac();
        let next = this._controlsDraft;
        const taken = lib.mouseConflicts(next, id, binding);
        if (taken.length) {
            const label = (x) => _t(lib.MOUSE_ACTIONS.find(a => a.id === x).label);
            const others = bothOf(taken.map(label));
            const yes = await this.appConfirm(
                _t('{key} is already {actions}. Use it here and clear {actions}?', { key: lib.mouseName(binding, mac, 'drag'), actions: others }),
                { id: 'controls-swap-modal', title: _t('Already in use'), okLabel: _t('Yes'), cancelLabel: _t('No') });
            if (!yes) {
                this._controlsRender();
                return;
            }
            taken.forEach(t => { next = lib.withMouse(next, t, { button: 'none', mod: 'none' }); });
        }
        sendClientLog('controls_mouse', { id, binding });
        this._controlsSet(lib.withMouse(next, id, binding));
        this._controlsNote('');
    }
}

for (const k of Object.getOwnPropertyNames(_Controls.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Controls.prototype, k));
    }
}
