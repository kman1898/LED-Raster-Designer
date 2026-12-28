// app-preferences: the Preferences modal and its model - the defaults, the
// localStorage-backed getPreferences/getLocalPreferences pair, the tabbed
// modal (setup, open, fill, read back) and the font picker with its
// system-font enumeration. Moved verbatim out of app-export-io.js and
// attached to the prototype via the carrier class.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, FLOW_AUTO_PATTERNS } from './helpers.js';
import { normalizeQuickPalettes, shippedQuickPalettes } from './quick-palettes.js';

// The single power jumper name shipped before the per-connector names: a
// record still holding it never customized it, so nothing carries over.
const LEGACY_POWER_JUMP_NAME = 'Tru-1 Power Jump';

// The six circuit colors that ship, A to F: the Power tab's "Circuit
// colors" default, and what any position of a stored set falls back to.
const SHIPPED_CIRCUIT_COLORS = ['#BC382F', '#CC6B30', '#D2E94D', '#2CF82B', '#2145DC', '#7414F5'];

// The panel preferences retired in 1.6.0 (Panel size px / mm, Panel
// weight). A record saved before then still carries them; getPreferences
// drops them, so nothing can read a stale panel from Preferences.
const RETIRED_PANEL_PREFERENCE_KEYS = ['panelWidth', 'panelHeight', 'panelWidthMM', 'panelHeightMM', 'panelWeight'];

class _Preferences {
    getPreferencesDefaults() {
        return {
            rasterWidth: 1920,
            rasterHeight: 1080,
            columns: 8,
            rows: 5,
            // The panel is no preference (1.6.0, owner 2026-11-02): a new
            // project asks for it from the panel library and Add Screen
            // copies the last screen's (RETIRED_PANEL_PREFERENCE_KEYS).
            // The weight unit stays: a display choice, not a panel spec.
            weightUnit: 'kg',
            cabinetFontSize: 30,
            labelFontSize: 30,
            dataLabelSize: 30,
            powerLabelSize: 14,
            color1: '#404680',
            color2: '#959CB8',
            borderColor: '#FFFFFF',
            // The Pixel Map tab's Quick Palettes (app-quick-palettes.js):
            // 'auto' builds the eight round each screen's own color;
            // 'custom' shows the user's own eight [Color 1, Color 2] pairs.
            quickPaletteSource: 'auto',
            quickPaletteColors: shippedQuickPalettes(),
            // ---- Colors a NEW screen starts with (initializeLayerDefaults,
            // and addLayer for the two the server sets: the info labels and
            // the cabinet ID text). A screen that exists keeps its own; the
            // Screen Info panel changes those. The six circuit colors are
            // A to F in order (getDefaultPowerCircuitColors keys them).
            //
            // screenNameColor is the layer's labelsColor: the Pixel Map
            // size / weight lines and the Data view's port-load plate. It
            // does NOT color the screen name - canvas-labels draws the name
            // black on a white plate on purpose. The key keeps its name so
            // a stored preference still reads; the dialog says "Info labels".
            screenNameColor: '#FFFFFF',
            cabinetIdColor: '#FFFFFF',
            dataLineColor: '#FFFFFF',
            dataArrowColor: '#0042AA',
            dataPrimaryColor: '#00FF00',
            dataPrimaryTextColor: '#000000',
            dataBackupColor: '#FF0000',
            dataBackupTextColor: '#FFFFFF',
            powerLineColor: '#FF0000',
            powerArrowColor: '#0042AA',
            powerLabelBgColor: '#D95000',
            powerLabelTextColor: '#000000',
            powerCircuitColors: SHIPPED_CIRCUIT_COLORS.slice(),
            flowPattern: 'tl-h',
            powerFlowPattern: 'tl-h',
            dataLineWidth: 6,
            powerLineWidth: 8,
            processorType: 'novastar-armor',
            lowLatency: false,
            bitDepth: 8,
            frameRate: 60,
            powerVoltage: 120,
            // A record saved by a build whose list offers 120V, not 110V
            // (owner, 2026-12-04): a 110 in it was typed (getPreferences).
            powerVoltage120: true,
            powerAmperage: 15,
            powerWatts: 200,
            canvasGap: 0,
            // Project-wide canvas font. Applies to every label drawn on the
            // canvas (screen names, cabinet IDs, info bars, port/circuit
            // labels, etc.). The picker is populated from the fonts installed
            // on the machine running the app.
            font: 'Arial',
            // The engineer whose name the pull sheet prints. A preference,
            // not a project field: the same person show after show, and a
            // file handed to another engineer prints theirs (app-pull-list).
            engineerName: '',
            // The binder's sheet size: the same shop show after show, so
            // a preference like the engineer's name.
            binderSheet: 'tabloid',
            // The logo every show printed until 1.7.0 (a PNG / JPEG data
            // URL). Each show keeps its own logo since (app-binder
            // project.binder.logo) and nothing sets this; a show saved
            // before then takes it once as it opens.
            binderLogo: '',
            // Whether a binder sheet wears its border, its title block
            // column and its rev line at all. On: the sheet as it has
            // always been. Off: the drawing takes the whole sheet inside a
            // small margin, named at the foot by its view bubble and
            // subject heading alone.
            binderTitleBlock: true,
            // ---- Distros & multis: what Add distro makes (app-power
            // addDistro), the type a box reads when nothing on the distro
            // says otherwise (distroBoxType's last rung), and what a NEW
            // screen starts with for its breakout and splitter packing
            // (app-core addLayer). Applied at creation only.
            distroRatingA: 400,
            // The system a new distro starts on (the distro gear's own
            // list). Replaced the old voltage + phase pair, which still
            // reads through preferenceDistroSystem.
            distroSystem: '120/208',
            multiType: 'soca208',
            breakoutType: 'soca-true1',
            splittersEnabled: false,
            // ---- Binder: what the export dialog's Binder block opens with
            // where the project has no value of its own (app-binder
            // getBinderInfo fills the blanks; the palette, maps and sheet
            // checkboxes are seeded on open where the show has kept none from a
            // whole-show export, binderChoices).
            binderScreenOrder: 'alpha',
            binderPalette: 'colour',
            binderMaps: 'both',
            binderCover: true,
            binderFacts: true,
            binderPull: true,
            binderHardware: true,
            binderSimpleMaps: true,
            binderWiring: true,
            binderFiber: true,
            binderRigging: true,
            binderNetwork: true,
            binderDesigner: '',
            binderPmName: '',
            binderPmPhone: '',
            binderPmEmail: '',
            binderDrafter: '',
            // ---- Pull sheet & cables: the pull-sheet settings a project
            // starts from (app-pull-list getPullSheetDefaults; the
            // project's own pullSheet wins where set), and the length a
            // NEW snake (app-processors snakePorts), the loose-port quick
            // fill (app-dock) and the power-cable quick fill (app-dock)
            // write. A blank snake length means a new snake starts with
            // none, as it always has.
            // The jumper LENGTHS are what a NEW screen starts with
            // (app-jumpers.js jumperDefaults): *JumpLength is the vertical
            // link, *JumpLengthH the horizontal one - shipped 6 and 6, and
            // a saved record that never held a horizontal reads its own
            // vertical figure (getPreferences). null / blank: no cable.
            // CABLE LENGTHS (2026-10-16, app-cable-units.js): the unit a
            // NEW show starts in ('ft' or 'm'; each show keeps its own),
            // and every length above kept per unit - the feet keys are
            // the ones the app always had, each with a meters twin (M)
            // that a meters show reads. The meters set ships as the feet
            // figures to the nearest whole meter. The two stock ladders a
            // long jumper rounds up to are lists, ascending.
            pullRev: '1.0',
            cableUnit: 'ft',
            // One power jumper name per panel input (owner, 2026-10-21);
            // the old single powerJumpName, where customized, reads as the
            // TRUE1 one (getPreferences).
            powerJumpNameTrue1: 'TRUE1 Power Jump',
            powerJumpNamePowercon: 'powerCON Power Jump',
            powerJumpLength: 6,
            powerJumpLengthH: 6,
            powerJumpLengthM: 2,
            powerJumpLengthHM: 2,
            dataJumpName: 'Data Jump',
            dataJumpLength: 6,
            dataJumpLengthH: 6,
            dataJumpLengthM: 2,
            dataJumpLengthHM: 2,
            snakeHomeRunFt: null,
            snakeHomeRunM: null,
            loosePortCableFt: 100,
            loosePortCableM: 30,
            powerCableFt: 10,
            powerCableM: 3,
            jumperStockFt: [3, 6, 10, 15, 25],
            jumperStockM: [1, 2, 3, 5, 10],
            // ---- Cable stock (2026-10-20, app-cable-stock.js): the name
            // of the saved preset a NEW show takes its cable stock from;
            // '' is none, and a new show writes lengths as typed. The
            // stock itself is the show's (project.cableStock).
            cableStockDefault: '',
            // ---- Controls (2026-11-18, app-controls.js / controls.js): the
            // keys and the 3D mouse the person changed; nothing changed is
            // the shipped set. Per person, never with the show.
            controls: { keys: {}, mouse3d: { preset: 'standard', actions: {} } }
        };
    }

    // The six circuit color picker ids, A to F.
    _circuitColorPrefIds() {
        return ['a', 'b', 'c', 'd', 'e', 'f'].map(l => `pref-power-circuit-color-${l}`);
    }

    // The sixteen Quick Palette picker ids, as eight [Color 1, Color 2] pairs.
    _quickPalettePrefIds() {
        return [1, 2, 3, 4, 5, 6, 7, 8].map(n => [`pref-quick-palette-${n}a`, `pref-quick-palette-${n}b`]);
    }

    // The eight pairs are dimmed while the source is 'auto' (they are only
    // shown then), and changing one switches the source to the user's own.
    _syncQuickPalettePrefsUI() {
        const src = document.getElementById('pref-quick-palette-source');
        const grid = document.getElementById('pref-quick-palette-grid');
        if (grid) grid.classList.toggle('pm-qp-auto', !src || src.value !== 'custom');
        // each pair's little checkerboard, the way the swatch will look
        this._quickPalettePrefIds().forEach(([a, b]) => {
            const ea = document.getElementById(a), eb = document.getElementById(b);
            const prev = ea && ea.parentElement && ea.parentElement.querySelector('.pm-qp-preview');
            if (!prev || !eb) return;
            prev.style.backgroundColor = ea.value;
            prev.style.backgroundImage = `linear-gradient(45deg, ${eb.value} 25%, transparent 25%, transparent 75%, ${eb.value} 75%), linear-gradient(45deg, ${eb.value} 25%, transparent 25%, transparent 75%, ${eb.value} 75%)`;
            prev.style.backgroundPosition = '0 0, 5.67px 5.67px';
            prev.style.backgroundSize = '11.33px 11.33px';
        });
    }

    // The three tile colors (color1, color2, borderColor) as a checked
    // #RRGGBB, upper case. What counts as a color: 6 hex digits or 3
    // (each doubled: '#FFF' and 'fff' are '#FFFFFF'; hexToRgb read the
    // short form as red), with or without the '#' - the same leniency
    // normalizeHexColor gives a bare 6-digit value, so 'abc' is '#AABBCC'
    // and a number such as 123 is '#112233'. Anything else ('', 'xyz',
    // '#12345', 'red', null, an object) falls back to the shipped literal
    // - the same check the new screen colors take, so '' never reaches
    // the server as a border.
    normalizeTileColor(value, fallback) {
        const raw = String(value == null ? '' : value).trim();
        const short = /^#?([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(raw);
        if (short) {
            return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toUpperCase();
        }
        return this.normalizeHexColor(raw, fallback);
    }

    // The six circuit colors that SHIPPED, A to F, as a fresh list. What
    // a screen that already exists fills a missing letter from
    // (normalizePowerCircuitColors): the preference is for a new screen
    // only, so changing it never repaints a circuit already drawn.
    getShippedCircuitColorList() {
        return SHIPPED_CIRCUIT_COLORS.slice();
    }

    // The preference's six circuit colors as a checked list, A to F: a
    // stored entry that is not a hex color (or a stored set that is not
    // a list at all) falls back to the shipped color in that position.
    getPreferenceCircuitColorList(prefs) {
        const p = prefs || this.getPreferences();
        const list = Array.isArray(p.powerCircuitColors) ? p.powerCircuitColors : [];
        return SHIPPED_CIRCUIT_COLORS.map((fallback, i) => this.normalizeHexColor(list[i], fallback));
    }

    getLocalPreferences() {
        let saved = {};
        try {
            saved = JSON.parse(localStorage.getItem('appPreferences') || '{}');
        } catch (e) {
            saved = {};
        }
        return saved;
    }

    // ---- The preferences cache. A redraw asks for the preferences a few
    // thousand times (every label's font, every cabinet pair's jumper
    // lengths), and building them is the shipped defaults plus the stored
    // record each time. So the built record is kept until something could
    // change it: every write of _serverPreferences (the accessor below:
    // the Preferences dialog's Save, the binder and pull sheet's
    // remembered fields, the server's preferences_updated, the guides'
    // save and restore), a show opening, and the start of every canvas
    // render (canvas.js), which also covers a record changed in place. A
    // pass that only moves the view (renderView) keeps the record, and the
    // Power plan stamp (_planStamp) holds _preferencesVersion, so a write
    // between still starts that pass afresh.
    _preferencesChanged() {
        this._preferencesVersion = (this._preferencesVersion || 0) + 1;
    }

    get _serverPreferences() {
        return this._serverPreferencesRecord;
    }

    set _serverPreferences(prefs) {
        this._serverPreferencesRecord = prefs;
        this._preferencesChanged();
    }

    // The built record, shared: read it, never change it. getPreferences
    // hands each caller its own copy of it.
    _cachedPreferences() {
        const version = this._preferencesVersion || 0;
        const cache = this._preferencesCache;
        if (cache && cache.version === version) return cache.prefs;
        const prefs = this._buildPreferences();
        this._preferencesCache = { version, prefs };
        return prefs;
    }

    getPreferences() {
        return { ...this._cachedPreferences() };
    }

    _buildPreferences() {
        const defaults = this.getPreferencesDefaults();
        // Server preferences take priority (shared across all clients),
        // fall back to localStorage for backwards compatibility
        const saved = (this._serverPreferences && Object.keys(this._serverPreferences).length > 0)
            ? this._serverPreferences
            : this.getLocalPreferences();
        const out = { ...defaults, ...saved };
        // A record saved before the horizontal jumper lengths existed
        // (2026-09-25) reads its vertical figure for them: the horizontal
        // default is "the same as vertical".
        // The meters twins the same way (a record that holds a vertical
        // meters figure and no horizontal one).
        for (const side of ['data', 'power']) {
            for (const m of ['', 'M']) {
                const v = `${side}JumpLength${m}`, h = `${side}JumpLengthH${m}`;
                if (saved && saved[h] === undefined && saved[v] !== undefined) out[h] = saved[v];
            }
        }
        // A record from before the per-connector jumper names kept one
        // powerJumpName: customized, it carries over to TRUE1 only.
        if (saved && saved.powerJumpNameTrue1 === undefined) {
            const legacy = String(saved.powerJumpName == null ? '' : saved.powerJumpName).trim();
            if (legacy && legacy !== LEGACY_POWER_JUMP_NAME) out.powerJumpNameTrue1 = legacy;
        }
        delete out.powerJumpName;
        RETIRED_PANEL_PREFERENCE_KEYS.forEach(k => { delete out[k]; });
        // A record from before the system picker (1.5) kept a voltage and
        // a phase; it reads as the system they map to.
        if (saved && saved.distroSystem === undefined
                && (saved.distroVoltage !== undefined || saved.distroPhase !== undefined)
                && typeof this.preferenceDistroSystem === 'function') {
            out.distroSystem = this.preferenceDistroSystem(saved);
        }
        // A record saved before 110V became 120V (owner, 2026-12-04: "120v
        // on all. Set 110 to 120v") reads its 110 as 120. One saved since
        // carries `powerVoltage120`, and a 110 in it is a Custom figure
        // somebody typed: it stays.
        if (saved && !saved.powerVoltage120 && Math.abs(parseFloat(saved.powerVoltage) - 110) < 1e-9) {
            out.powerVoltage = 120;
        }
        return out;
    }

    supportsFilePickerAPIs() {
        return !!window.showSaveFilePicker;
    }

    supportsDirectoryPickerAPIs() {
        return !!window.showDirectoryPicker;
    }

    getFlowPatternSvg(pattern) {
        const svgs = {
            'tl-h': '<svg width="32" height="32" viewBox="0 0 32 32"><circle cx="4" cy="4" r="3" fill="#00cc00"/><path d="M 4 4 L 28 4 L 28 16 L 4 16 L 4 28 L 22 28" stroke="#888" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><polygon points="28,28 22,24 22,32" fill="#cc0000"/></svg>',
            'tl-v': '<svg width="32" height="32" viewBox="0 0 32 32"><circle cx="4" cy="4" r="3" fill="#00cc00"/><path d="M 4 4 L 4 28 L 16 28 L 16 4 L 28 4 L 28 22" stroke="#888" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><polygon points="28,28 24,22 32,22" fill="#cc0000"/></svg>',
            'tr-h': '<svg width="32" height="32" viewBox="0 0 32 32"><circle cx="28" cy="4" r="3" fill="#00cc00"/><path d="M 28 4 L 4 4 L 4 16 L 28 16 L 28 28 L 10 28" stroke="#888" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><polygon points="4,28 10,24 10,32" fill="#cc0000"/></svg>',
            'tr-v': '<svg width="32" height="32" viewBox="0 0 32 32"><circle cx="28" cy="4" r="3" fill="#00cc00"/><path d="M 28 4 L 28 28 L 16 28 L 16 4 L 4 4 L 4 22" stroke="#888" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><polygon points="4,28 0,22 8,22" fill="#cc0000"/></svg>',
            'bl-h': '<svg width="32" height="32" viewBox="0 0 32 32"><circle cx="4" cy="28" r="3" fill="#00cc00"/><path d="M 4 28 L 28 28 L 28 16 L 4 16 L 4 4 L 22 4" stroke="#888" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><polygon points="28,4 22,0 22,8" fill="#cc0000"/></svg>',
            'bl-v': '<svg width="32" height="32" viewBox="0 0 32 32"><circle cx="4" cy="28" r="3" fill="#00cc00"/><path d="M 4 28 L 4 4 L 16 4 L 16 28 L 28 28 L 28 10" stroke="#888" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><polygon points="28,4 24,10 32,10" fill="#cc0000"/></svg>',
            'br-h': '<svg width="32" height="32" viewBox="0 0 32 32"><circle cx="28" cy="28" r="3" fill="#00cc00"/><path d="M 28 28 L 4 28 L 4 16 L 28 16 L 28 4 L 10 4" stroke="#888" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><polygon points="4,4 10,0 10,8" fill="#cc0000"/></svg>',
            'br-v': '<svg width="32" height="32" viewBox="0 0 32 32"><circle cx="28" cy="28" r="3" fill="#00cc00"/><path d="M 28 28 L 28 4 L 16 4 L 16 28 L 4 28 L 4 10" stroke="#888" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><polygon points="4,4 0,10 8,10" fill="#cc0000"/></svg>'
        };
        // The Z twins (tl-h-z ...): the snake's icon with its turns drawn as
        // diagonal returns to the start side, as on the Data Flow picker.
        const zPaths = {
            'tl-h-z': 'M 4 4 L 28 4 L 4 16 L 28 16 L 4 28 L 22 28',
            'tr-h-z': 'M 28 4 L 4 4 L 28 16 L 4 16 L 28 28 L 10 28',
            'bl-h-z': 'M 4 28 L 28 28 L 4 16 L 28 16 L 4 4 L 22 4',
            'br-h-z': 'M 28 28 L 4 28 L 28 16 L 4 16 L 28 4 L 10 4',
            'tl-v-z': 'M 4 4 L 4 28 L 16 4 L 16 28 L 28 4 L 28 22',
            'tr-v-z': 'M 28 4 L 28 28 L 16 4 L 16 28 L 4 4 L 4 22',
            'bl-v-z': 'M 4 28 L 4 4 L 16 28 L 16 4 L 28 28 L 28 10',
            'br-v-z': 'M 28 28 L 28 4 L 16 28 L 16 4 L 4 28 L 4 10'
        };
        if (zPaths[pattern]) {
            const snake = svgs[pattern.slice(0, -2)];
            return snake.replace(/ d="[^"]*"/, ` d="${zPaths[pattern]}"`);
        }
        return svgs[pattern] || svgs['tl-h'];
    }

    // `patterns`: the tiles to offer, in order. The Data pattern offers the
    // sixteen of the Data Flow picker (snakes, then their Z twins), and so
    // does Power, the Power Settings picker's sixteen (2026-11-01).
    renderPreferencePatternButtons(containerId, buttonClass, patterns = null) {
        const container = document.getElementById(containerId);
        if (!container) return;
        if (container.children.length > 0) return;
        patterns = patterns || ['tl-h', 'tl-v', 'tr-h', 'tr-v', 'bl-h', 'bl-v', 'br-h', 'br-v'];
        patterns.forEach(pattern => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `pref-flow-pattern-btn ${buttonClass}`;
            btn.setAttribute('data-pattern', pattern);
            btn.innerHTML = this.getFlowPatternSvg(pattern);
            container.appendChild(btn);
        });
    }

    // The ten tabs, in strip order. The strip remembers the last tab
    // opened within the session (not across reloads).
    _prefsTabKeys() {
        return ['wall', 'look', 'palettes', 'data', 'power', 'distros', 'binder', 'pull', 'stock', 'controls'];
    }

    showPreferencesTab(key) {
        const modal = document.getElementById('preferences-modal');
        if (!modal) return;
        const want = this._prefsTabKeys().includes(key) ? key : 'wall';
        modal.querySelectorAll('.pm-tabstrip .view-tab').forEach(t => {
            t.classList.toggle('active', t.dataset.key === want);
            t.setAttribute('aria-selected', t.dataset.key === want ? 'true' : 'false');
        });
        modal.querySelectorAll('.pm-section').forEach(s => {
            s.classList.toggle('active', s.dataset.key === want);
        });
        this._prefsTab = want;
    }

    // The Distros & multis pickers list what the app itself offers - the
    // box types the distro OUTPUTS row names, the breakouts the Power
    // panel's #power-breakout-type names - built once from the catalogs
    // in app-power, never restated here.
    _fillPreferenceCatalogs() {
        const fill = (id, list) => {
            const sel = document.getElementById(id);
            if (!sel || sel.options.length || !Array.isArray(list)) return;
            list.forEach(t => {
                const o = document.createElement('option');
                o.value = t.id;
                o.textContent = t.name;
                sel.appendChild(o);
            });
        };
        if (typeof this.getDistroOutputTypes === 'function') {
            fill('pref-multi-type', this.getDistroOutputTypes());
        }
        if (typeof this.getPowerBreakoutTypes === 'function') {
            fill('pref-breakout-type', this.getPowerBreakoutTypes());
        }
        if (typeof this.distroSystems === 'function') {
            fill('pref-distro-system', this.distroSystems());
        }
    }

    // The custom voltage box's rule - the sidebar's own (app-wiring
    // _wirePowerPanel): whole volts, 1 or more, up to the box's max
    // (1000, index.html). Returns the figure, or null when the box holds
    // none (blank, 0, a negative figure, a fraction, text, over the max).
    _preferenceCustomVoltageIn(box) {
        if (!box) return null;
        const raw = String(box.value || '').trim();
        const val = raw === '' ? NaN : Number(raw);
        const max = parseFloat(box.getAttribute('max')) || Infinity;
        return Number.isInteger(val) && val >= 1 && val <= max ? val : null;
    }

    // The voltage the Preferences dialog currently shows, AS THE FIGURE
    // SAVE STORES: the select's figure, or the custom box's when Custom is
    // picked - and when the box holds no figure by the rule above, the
    // figure in force (the last figure the box accepted, seeded from the
    // stored preference on open and from the select when a stock figure
    // is picked), else the shipped default. One reader for the breakout
    // gate and for Save (readPreferencesFromUI), so the pair the dialog
    // shows is the pair Save stores; until 2026-09-23 a blank box gated
    // as 0 V (offering L6-20) while Save fell back to 110 V and stored
    // 110 / Edison.
    _preferenceVoltageInUI() {
        const defaults = this.getPreferencesDefaults();
        const sel = document.getElementById('pref-power-voltage-select');
        const custom = document.getElementById('pref-power-voltage-custom');
        if (!sel) return defaults.powerVoltage;
        if (sel.value !== 'custom') return parseInt(sel.value, 10) || defaults.powerVoltage;
        const typed = this._preferenceCustomVoltageIn(custom);
        if (typed !== null) return typed;
        const held = this._prefsCustomVoltageInForce;
        return Number.isInteger(held) && held >= 1 ? held : defaults.powerVoltage;
    }

    // The custom box on change / blur (never per keystroke - a figure typed
    // digit by digit would re-gate at 2 V, then 20 V, snapping the breakout
    // pick away on the first key): a figure by the rule is accepted and
    // becomes the figure in force; anything else is refused and the figure
    // in force goes back in the box, the way the sidebar's box does. Then
    // the breakout select is re-gated on the figure the box ends on.
    _commitPreferenceCustomVoltage() {
        const box = document.getElementById('pref-power-voltage-custom');
        if (!box) return;
        const typed = this._preferenceCustomVoltageIn(box);
        if (typed !== null) {
            this._prefsCustomVoltageInForce = typed;
        } else {
            box.value = String(this._preferenceVoltageInUI());
        }
        this._syncPreferenceBreakoutOptions();
    }

    // The breakout preference is gated by the voltage preference beside
    // it, with the sidebar select's own rule and reasons (user ruling,
    // 2026-09-22: the default breakout is a Preferences setting - "if
    // 208 is default then True1 is default, but that should be set in
    // preferences"): Edison grayed above 120 V, the L21-30 boxes only at
    // 208 V, L6-20 and the L21-30 grayed at or below 120 V. A selection
    // the new voltage does not allow snaps to the voltage class default
    // (Edison up to 120 V, True1 above), so Save can never store a pair
    // no screen could carry - and the user's own pick (_prefsBreakoutPick:
    // the stored preference on open, then whatever they choose) is
    // remembered, so it comes back when a later voltage allows it again
    // (208 typed after a snap at 110 restores the L21-30 pick). Gated on
    // the figure Save stores (_preferenceVoltageInUI). Returns the id the
    // select ends on.
    _syncPreferenceBreakoutOptions() {
        const sel = document.getElementById('pref-breakout-type');
        if (!sel || typeof this.getPowerBreakoutTypes !== 'function'
                || typeof this._breakoutEligible !== 'function') return null;
        const v = this._preferenceVoltageInUI();
        const types = this.getPowerBreakoutTypes();
        Array.from(sel.options).forEach(opt => {
            const t = types.find(x => x.id === opt.value);
            const ok = !t || this._breakoutEligible(t, v);
            opt.disabled = !ok;
            opt.title = ok ? '' : this._breakoutIneligibleTitle(t, v);
        });
        const pick = types.find(x => x.id === this._prefsBreakoutPick);
        const cur = types.find(x => x.id === sel.value);
        if (pick && this._breakoutEligible(pick, v)) {
            sel.value = pick.id;
        } else if (!cur || !this._breakoutEligible(cur, v)) {
            sel.value = this._defaultBreakoutFor(v).id;
        }
        return sel.value;
    }

    setupPreferences() {
        this.renderPreferencePatternButtons('pref-data-flow-pattern-grid', 'pref-data-flow-pattern-btn',
            FLOW_AUTO_PATTERNS);
        this.renderPreferencePatternButtons('pref-power-flow-pattern-grid', 'pref-power-flow-pattern-btn',
            FLOW_AUTO_PATTERNS);
        this._fillPreferenceCatalogs();
        const saveBtn = document.getElementById('preferences-save');
        const cancelBtn = document.getElementById('preferences-cancel');
        const resetBtn = document.getElementById('preferences-reset');
        const modal = document.getElementById('preferences-modal');
        const modalContent = modal ? modal.querySelector('.modal-content') : null;
        const voltageSelect = document.getElementById('pref-power-voltage-select');
        const voltageCustom = document.getElementById('pref-power-voltage-custom');
        const amperageSelect = document.getElementById('pref-power-amperage-select');
        const amperageCustom = document.getElementById('pref-power-amperage-custom');
        const prefDataPatternButtons = document.querySelectorAll('.pref-data-flow-pattern-btn');
        const prefPowerPatternButtons = document.querySelectorAll('.pref-power-flow-pattern-btn');
        let prefsBackdropDown = false;

        const syncVoltageCustom = () => {
            if (!voltageSelect || !voltageCustom) return;
            if (voltageSelect.value === 'custom') {
                voltageCustom.style.display = 'inline-block';
            } else {
                voltageCustom.style.display = 'none';
                voltageCustom.value = voltageSelect.value;
                // A stock figure is the figure in force for the custom box
                // too (the box mirrors it, and holds it when Custom is
                // picked next).
                this._prefsCustomVoltageInForce = parseInt(voltageSelect.value, 10);
            }
            // The breakout preference follows the voltage preference.
            this._syncPreferenceBreakoutOptions();
        };
        if (voltageCustom) {
            // On change / blur only, never per keystroke: see
            // _commitPreferenceCustomVoltage.
            voltageCustom.addEventListener('change', () => this._commitPreferenceCustomVoltage());
        }
        const breakoutSelect = document.getElementById('pref-breakout-type');
        if (breakoutSelect) {
            // The user's own pick, remembered across voltage snaps.
            breakoutSelect.addEventListener('change', () => {
                this._prefsBreakoutPick = breakoutSelect.value;
            });
        }
        const syncAmperageCustom = () => {
            if (!amperageSelect || !amperageCustom) return;
            if (amperageSelect.value === 'custom') {
                amperageCustom.style.display = 'inline-block';
            } else {
                amperageCustom.style.display = 'none';
                amperageCustom.value = amperageSelect.value;
            }
        };

        // Quick palettes: the source dims or lights the eight pairs, and a
        // pair changed by hand means the user wants their own eight.
        const qpSource = document.getElementById('pref-quick-palette-source');
        if (qpSource) qpSource.addEventListener('change', () => this._syncQuickPalettePrefsUI());
        this._quickPalettePrefIds().flat().forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            el.addEventListener('input', () => {
                if (qpSource && qpSource.value !== 'custom') qpSource.value = 'custom';
                this._syncQuickPalettePrefsUI();
            });
        });

        // The strip: one section up at a time.
        if (modal) {
            modal.querySelectorAll('.pm-tabstrip .view-tab').forEach(t => {
                t.addEventListener('click', () => this.showPreferencesTab(t.dataset.key));
            });
        }

        if (saveBtn) {
            saveBtn.addEventListener('click', () => {
                // The unit a new show starts in, before this save: a
                // changed one is offered to the open show below.
                const prevCableUnit = typeof this.preferredCableUnit === 'function'
                    ? this.preferredCableUnit() : null;
                const prefs = this.readPreferencesFromUI();
                const controlsBefore = typeof this.controlsLogSummary === 'function'
                    ? JSON.stringify(this.controlsLogSummary()) : null;
                localStorage.setItem('appPreferences', JSON.stringify(prefs));
                // Save to server so all clients share the same preferences
                this._serverPreferences = prefs;
                fetch('/api/preferences', {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(prefs)
                });
                // the Quick Palettes may now come from the user's own eight
                if (typeof this.renderQuickPalettes === 'function') this.renderQuickPalettes();
                sendClientLog('preferences_saved', {
                    projectName: this.project ? this.project.name : null,
                    layers: this.project && this.project.layers ? this.project.layers.length : 0,
                    reset: !!this._prefsResetPending,
                    controlsChanged: controlsBefore !== null
                        && controlsBefore !== JSON.stringify(this.controlsLogSummary(prefs.controls)),
                    appliesToCurrentProject: !!(this.project && this.project.name === 'Untitled Project' && this.project.layers && this.project.layers.length === 1)
                });
                if (typeof this.controlsLogSummary === 'function') {
                    sendClientLog('controls_saved', this.controlsLogSummary(prefs.controls));
                }
                this._prefsResetPending = false;
                // Preferences are defaults for future/new projects.
                // Only apply to the current project when it is the startup default untitled project.
                this.applyPreferencesToDefaultLayerIfMatch(false);
                // The Cable stock tab's lists are the OPEN SHOW's: edited,
                // they go to the show as one undo step (app-cable-stock.js).
                if (typeof this.applyCableStockPreferences === 'function') {
                    this.applyCableStockPreferences();
                }
                this.saveClientSideProperties();
                // The keys and the 3D mouse: the menus, the tooltips and
                // the 3D hint say the new ones at once.
                if (typeof this.refreshControlLabels === 'function') this.refreshControlLabels();
                // v0.8.8.x: font change is project-wide and affects every
                // on-canvas label, repaint so the new font shows immediately.
                if (window.canvasRenderer) window.canvasRenderer.render();
                modal.style.display = 'none';
                // After the startup-show pass above, which already moved a
                // pristine show to the new unit: only a show that still
                // reads the other unit is asked (app-cable-units.js).
                if (prevCableUnit && typeof this.offerPreferredCableUnitToShow === 'function') {
                    this.offerPreferredCableUnitToShow(prevCableUnit);
                }
            });
        }
        if (cancelBtn) {
            cancelBtn.addEventListener('click', () => {
                this._prefsResetPending = false;
                modal.style.display = 'none';
            });
        }
        // Reset Defaults asks first. Yes puts every field on every tab
        // back to its shipped value - in the dialog only: Save writes them,
        // Cancel discards the reset like any other edit.
        if (resetBtn) {
            // The question is the app's own dialog (app-dialogs.js), not
            // the browser's confirm().
            resetBtn.addEventListener('click', async () => {
                const yes = await this.appConfirm(_t('Put every preference back to its default?'),
                    { id: 'preferences-reset-modal', title: _t('Reset Defaults'), okLabel: _t('Reset') });
                if (!yes) return;
                // Controls keep what the tab shows: they have their own
                // Reset all (app-controls.js).
                const defaults = { ...this.getPreferencesDefaults(),
                    controls: this._controlsDraft || this.getPreferencesDefaults().controls };
                this.fillPreferencesUI(defaults);
                this._prefsResetPending = true;
                sendClientLog('preferences_reset', {
                    projectName: this.project ? this.project.name : null,
                    layers: this.project && this.project.layers ? this.project.layers.length : 0
                });
            });
        }
        if (modal) {
            modal.addEventListener('mousedown', (e) => {
                prefsBackdropDown = (e.target === modal);
            });
            modal.addEventListener('click', (e) => {
                if (e.target === modal && prefsBackdropDown) {
                    this._prefsResetPending = false;
                    modal.style.display = 'none';
                }
                prefsBackdropDown = false;
            });
        }
        if (modalContent) {
            modalContent.addEventListener('mousedown', () => {
                prefsBackdropDown = false;
            });
            modalContent.addEventListener('click', (e) => e.stopPropagation());
        }
        if (voltageSelect) {
            voltageSelect.addEventListener('change', syncVoltageCustom);
        }
        if (amperageSelect) {
            amperageSelect.addEventListener('change', syncAmperageCustom);
        }
        prefDataPatternButtons.forEach(btn => {
            btn.addEventListener('click', () => {
                prefDataPatternButtons.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
            });
        });
        prefPowerPatternButtons.forEach(btn => {
            btn.addEventListener('click', () => {
                prefPowerPatternButtons.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
            });
        });
        if (typeof this.setupCableStockPreferences === 'function') this.setupCableStockPreferences();
        if (typeof this.setupControlsTab === 'function') this.setupControlsTab();
        syncVoltageCustom();
        syncAmperageCustom();
    }

    openPreferencesModal() {
        const prefs = this.getPreferences();
        this._prefsResetPending = false;
        this._fillPreferenceCatalogs();
        this.fillPreferencesUI(prefs);
        // The Cable stock tab: the open show's lists and the presets.
        if (typeof this.openCableStockPreferences === 'function') this.openCableStockPreferences(prefs);
        // Hydrate the Fonts picker, then pull in the machine's installed fonts
        // (refreshes the picker again when they arrive).
        this._loadSystemFonts();
        this.showPreferencesTab(this._prefsTab || 'wall');
        const modal = document.getElementById('preferences-modal');
        if (modal) modal.style.display = 'block';
    }

    // Every field on every tab from one preferences object - the stored
    // set on open, the shipped set after a Reset Defaults.
    fillPreferencesUI(prefs) {
        const setVal = (id, value) => {
            const el = document.getElementById(id);
            if (el) el.value = value == null ? '' : value;
        };
        const setChecked = (id, on) => {
            const el = document.getElementById(id);
            if (el) el.checked = !!on;
        };
        setVal('pref-raster-width', prefs.rasterWidth);
        setVal('pref-raster-height', prefs.rasterHeight);
        setVal('pref-columns', prefs.columns);
        setVal('pref-rows', prefs.rows);
        setVal('pref-weight-unit', prefs.weightUnit || 'kg');
        setVal('pref-cabinet-font-size', prefs.cabinetFontSize);
        setVal('pref-label-font-size', prefs.labelFontSize);
        setVal('pref-data-label-size', prefs.dataLabelSize);
        setVal('pref-power-label-size', prefs.powerLabelSize);
        // A color picker given a value that is not #RRGGBB shows black,
        // and a Save with no edit would then store that black. A stored
        // preference that is not a color ('#FFF', 'abcdef', '') shows the
        // shipped default instead, the same fallback a new screen takes.
        // The three tile colors expand a 3-digit '#FFF' first.
        const defaults = this.getPreferencesDefaults();
        setVal('pref-color1', this.normalizeTileColor(prefs.color1, defaults.color1));
        setVal('pref-color2', this.normalizeTileColor(prefs.color2, defaults.color2));
        setVal('pref-border-color', this.normalizeTileColor(prefs.borderColor, defaults.borderColor));
        const setColor = (id, key) => setVal(id, this.normalizeHexColor(prefs[key], defaults[key]));
        setColor('pref-screen-name-color', 'screenNameColor');
        setColor('pref-cabinet-id-color', 'cabinetIdColor');
        setColor('pref-data-line-color', 'dataLineColor');
        setColor('pref-data-arrow-color', 'dataArrowColor');
        setColor('pref-data-primary-color', 'dataPrimaryColor');
        setColor('pref-data-primary-text-color', 'dataPrimaryTextColor');
        setColor('pref-data-backup-color', 'dataBackupColor');
        setColor('pref-data-backup-text-color', 'dataBackupTextColor');
        setColor('pref-power-line-color', 'powerLineColor');
        setColor('pref-power-arrow-color', 'powerArrowColor');
        setColor('pref-power-label-bg-color', 'powerLabelBgColor');
        setColor('pref-power-label-text-color', 'powerLabelTextColor');
        const circuitColors = this.getPreferenceCircuitColorList(prefs);
        this._circuitColorPrefIds().forEach((id, i) => setVal(id, circuitColors[i]));
        setVal('pref-quick-palette-source', prefs.quickPaletteSource === 'custom' ? 'custom' : 'auto');
        const quickPalettes = normalizeQuickPalettes(prefs.quickPaletteColors);
        this._quickPalettePrefIds().forEach(([a, b], i) => {
            setVal(a, quickPalettes[i][0].toLowerCase());
            setVal(b, quickPalettes[i][1].toLowerCase());
        });
        this._syncQuickPalettePrefsUI();
        this._refreshFontPrefsUI(prefs.font || 'Arial');
        const prefDataPatternButtons = document.querySelectorAll('.pref-data-flow-pattern-btn');
        prefDataPatternButtons.forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-pattern') === (prefs.flowPattern || 'tl-h'));
        });
        const prefPowerPatternButtons = document.querySelectorAll('.pref-power-flow-pattern-btn');
        prefPowerPatternButtons.forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-pattern') === (prefs.powerFlowPattern || 'tl-h'));
        });
        setVal('pref-data-line-width', prefs.dataLineWidth);
        setVal('pref-power-line-width', prefs.powerLineWidth);
        setVal('pref-processor-type', prefs.processorType);
        setChecked('pref-low-latency', prefs.lowLatency);
        setVal('pref-bit-depth', prefs.bitDepth);
        setVal('pref-frame-rate', prefs.frameRate);
        const voltageSelect = document.getElementById('pref-power-voltage-select');
        const voltageCustom = document.getElementById('pref-power-voltage-custom');
        const amperageSelect = document.getElementById('pref-power-amperage-select');
        const amperageCustom = document.getElementById('pref-power-amperage-custom');
        if (voltageSelect) {
            const val = String(prefs.powerVoltage);
            const option = [...voltageSelect.options].find(o => o.value === val);
            voltageSelect.value = option ? val : 'custom';
        }
        if (voltageCustom) {
            voltageCustom.value = prefs.powerVoltage;
            voltageCustom.style.display = (!voltageSelect || voltageSelect.value === 'custom') ? 'inline-block' : 'none';
        }
        if (amperageSelect) {
            const val = String(prefs.powerAmperage);
            const option = [...amperageSelect.options].find(o => o.value === val);
            amperageSelect.value = option ? val : 'custom';
        }
        if (amperageCustom) {
            amperageCustom.value = prefs.powerAmperage;
            amperageCustom.style.display = (!amperageSelect || amperageSelect.value === 'custom') ? 'inline-block' : 'none';
        }
        setVal('pref-power-watts', prefs.powerWatts);
        setVal('pref-canvas-gap', prefs.canvasGap);
        // Distros & multis
        setVal('pref-distro-rating', prefs.distroRatingA);
        setVal('pref-distro-system', this.preferenceDistroSystem(prefs));
        setVal('pref-multi-type', prefs.multiType);
        setVal('pref-breakout-type', prefs.breakoutType);
        // The stored pair seeds the figure in force for the custom box and
        // the breakout pick the gate remembers (_syncPreferenceBreakoutOptions).
        const storedVolts = Number(prefs.powerVoltage);
        this._prefsCustomVoltageInForce = Number.isInteger(storedVolts) && storedVolts >= 1 ? storedVolts : null;
        this._prefsBreakoutPick = prefs.breakoutType;
        // Gray what the voltage just filled in does not allow, and snap a
        // stored pair no screen could carry to the class default.
        this._syncPreferenceBreakoutOptions();
        setChecked('pref-splitters-enabled', prefs.splittersEnabled);
        // Binder
        setVal('pref-binder-sheet', prefs.binderSheet || 'tabloid');
        setVal('pref-binder-screen-order', prefs.binderScreenOrder || 'alpha');
        setChecked('pref-binder-printer', prefs.binderPalette === 'printer');
        setChecked('pref-binder-colour', prefs.binderPalette !== 'printer');
        const maps = prefs.binderMaps === 'power' || prefs.binderMaps === 'data' ? prefs.binderMaps : 'both';
        setChecked('pref-binder-side-power', maps === 'power');
        setChecked('pref-binder-side-data', maps === 'data');
        setChecked('pref-binder-side-both', maps === 'both');
        setChecked('pref-binder-cover', prefs.binderCover !== false);
        setChecked('pref-binder-facts', prefs.binderFacts !== false);
        setChecked('pref-binder-pull', prefs.binderPull !== false);
        setChecked('pref-binder-hardware', prefs.binderHardware !== false);
        setChecked('pref-binder-simple-maps', prefs.binderSimpleMaps !== false);
        setChecked('pref-binder-wiring', prefs.binderWiring !== false);
        setChecked('pref-binder-fiber', prefs.binderFiber !== false);
        setChecked('pref-binder-rigging', prefs.binderRigging !== false);
        setChecked('pref-binder-network', prefs.binderNetwork !== false);
        setChecked('pref-binder-title-block', prefs.binderTitleBlock !== false);
        setVal('pref-binder-designer', prefs.binderDesigner);
        setVal('pref-binder-pm-name', prefs.binderPmName);
        setVal('pref-binder-pm-phone', prefs.binderPmPhone);
        setVal('pref-binder-pm-email', prefs.binderPmEmail);
        setVal('pref-binder-drafter', prefs.binderDrafter);
        // Pull sheet & cables
        setVal('pref-pull-engineer', prefs.engineerName);
        setVal('pref-pull-rev', prefs.pullRev);
        setVal('pref-cable-unit', prefs.cableUnit === 'm' ? 'm' : 'ft');
        setVal('pref-pull-power-jump-name-true1', prefs.powerJumpNameTrue1);
        setVal('pref-pull-power-jump-name-powercon', prefs.powerJumpNamePowercon);
        setVal('pref-pull-power-jump-length', prefs.powerJumpLength);
        setVal('pref-pull-power-jump-length-h', prefs.powerJumpLengthH);
        setVal('pref-pull-power-jump-length-m', prefs.powerJumpLengthM);
        setVal('pref-pull-power-jump-length-h-m', prefs.powerJumpLengthHM);
        setVal('pref-pull-data-jump-name', prefs.dataJumpName);
        setVal('pref-pull-data-jump-length', prefs.dataJumpLength);
        setVal('pref-pull-data-jump-length-h', prefs.dataJumpLengthH);
        setVal('pref-pull-data-jump-length-m', prefs.dataJumpLengthM);
        setVal('pref-pull-data-jump-length-h-m', prefs.dataJumpLengthHM);
        setVal('pref-snake-home-run-length', prefs.snakeHomeRunFt);
        setVal('pref-snake-home-run-length-m', prefs.snakeHomeRunM);
        setVal('pref-loose-port-cable-length', prefs.loosePortCableFt);
        setVal('pref-loose-port-cable-length-m', prefs.loosePortCableM);
        setVal('pref-power-cable-length', prefs.powerCableFt);
        setVal('pref-power-cable-length-m', prefs.powerCableM);
        // The two stock ladders as "3, 6, 10, 15, 25"; a stored ladder
        // that is not one shows the shipped list.
        const ladder = (list, fallback) => this.jumperStockText(this.normalizeJumperStock(list) || fallback);
        setVal('pref-jumper-stock-ft', ladder(prefs.jumperStockFt, defaults.jumperStockFt));
        setVal('pref-jumper-stock-m', ladder(prefs.jumperStockM, defaults.jumperStockM));
        // Cable stock: the preset a new show starts with ('' none). The
        // show's own lists are not preferences: Reset leaves them.
        setVal('pref-cable-stock-default', prefs.cableStockDefault || '');
        // Controls: the tab edits a copy until Save.
        if (typeof this.fillControlsTab === 'function') this.fillControlsTab(prefs.controls);
    }

    readPreferencesFromUI() {
        const defaults = this.getPreferencesDefaults();
        const readNum = (id, fallback) => {
            const el = document.getElementById(id);
            if (!el) return fallback;
            const val = parseFloat(el.value);
            return Number.isFinite(val) && val > 0 ? val : fallback;
        };
        // A length that may be left blank on purpose: blank is null.
        const readOptNum = (id, fallback) => {
            const el = document.getElementById(id);
            if (!el) return fallback;
            if (String(el.value).trim() === '') return null;
            const val = parseFloat(el.value);
            return Number.isFinite(val) && val > 0 ? val : fallback;
        };
        const readStr = (id, fallback) => {
            const el = document.getElementById(id);
            return el && el.value ? el.value : fallback;
        };
        // Free text that may be blank on purpose (a name nobody has typed).
        // Read with the dialog CLOSED (a save from elsewhere carrying the
        // set through), a field nobody filled means the stored value, not
        // a blank - the engineer typed into the export dialog survives.
        const modal = document.getElementById('preferences-modal');
        const dialogOpen = !!modal && getComputedStyle(modal).display !== 'none';
        const readText = (id, fallback) => {
            const el = document.getElementById(id);
            if (!el || !dialogOpen) return fallback;
            return String(el.value).trim();
        };
        const readBool = (id, fallback) => {
            const el = document.getElementById(id);
            return el ? !!el.checked : fallback;
        };
        // A stock ladder typed as "3, 6, 10, 15, 25": its lengths,
        // ascending; text that is not a list keeps the stored ladder.
        const readLadder = (id, storedList, fallback) => {
            const keep = this.normalizeJumperStock(storedList) || fallback.slice();
            const el = document.getElementById(id);
            if (!el || !dialogOpen) return keep;
            return this.parseJumperStockText(el.value) || keep;
        };
        // A color picker: stored the way the layer stores it, as
        // upper-case #RRGGBB (a picker hands back lower case).
        const readColor = (id, fallback) => {
            const el = document.getElementById(id);
            return el && el.value ? this.normalizeHexColor(el.value, fallback) : fallback;
        };
        const voltageSelect = document.getElementById('pref-power-voltage-select');
        const amperageSelect = document.getElementById('pref-power-amperage-select');
        const prefDataPatternActive = document.querySelector('.pref-data-flow-pattern-btn.active');
        const prefPowerPatternActive = document.querySelector('.pref-power-flow-pattern-btn.active');
        // The one reader the breakout gate uses too (_preferenceVoltageInUI):
        // the select's figure, the custom box's by the sidebar's rule, else
        // the figure in force - so what the dialog gated is what is stored.
        const voltageVal = this._preferenceVoltageInUI();
        const amperageVal = amperageSelect && amperageSelect.value !== 'custom'
            ? parseInt(amperageSelect.value, 10)
            : readNum('pref-power-amperage-custom', defaults.powerAmperage);
        const stored = this.getPreferences();
        return {
            rasterWidth: readNum('pref-raster-width', defaults.rasterWidth),
            rasterHeight: readNum('pref-raster-height', defaults.rasterHeight),
            columns: readNum('pref-columns', defaults.columns),
            rows: readNum('pref-rows', defaults.rows),
            weightUnit: readStr('pref-weight-unit', defaults.weightUnit),
            cabinetFontSize: readNum('pref-cabinet-font-size', defaults.cabinetFontSize),
            labelFontSize: readNum('pref-label-font-size', defaults.labelFontSize),
            dataLabelSize: readNum('pref-data-label-size', defaults.dataLabelSize),
            powerLabelSize: readNum('pref-power-label-size', defaults.powerLabelSize),
            color1: this.normalizeTileColor(readStr('pref-color1', defaults.color1), defaults.color1),
            color2: this.normalizeTileColor(readStr('pref-color2', defaults.color2), defaults.color2),
            borderColor: this.normalizeTileColor(readStr('pref-border-color', defaults.borderColor), defaults.borderColor),
            screenNameColor: readColor('pref-screen-name-color', defaults.screenNameColor),
            cabinetIdColor: readColor('pref-cabinet-id-color', defaults.cabinetIdColor),
            dataLineColor: readColor('pref-data-line-color', defaults.dataLineColor),
            dataArrowColor: readColor('pref-data-arrow-color', defaults.dataArrowColor),
            dataPrimaryColor: readColor('pref-data-primary-color', defaults.dataPrimaryColor),
            dataPrimaryTextColor: readColor('pref-data-primary-text-color', defaults.dataPrimaryTextColor),
            dataBackupColor: readColor('pref-data-backup-color', defaults.dataBackupColor),
            dataBackupTextColor: readColor('pref-data-backup-text-color', defaults.dataBackupTextColor),
            powerLineColor: readColor('pref-power-line-color', defaults.powerLineColor),
            powerArrowColor: readColor('pref-power-arrow-color', defaults.powerArrowColor),
            powerLabelBgColor: readColor('pref-power-label-bg-color', defaults.powerLabelBgColor),
            powerLabelTextColor: readColor('pref-power-label-text-color', defaults.powerLabelTextColor),
            powerCircuitColors: this._circuitColorPrefIds().map((id, i) => readColor(id, defaults.powerCircuitColors[i])),
            quickPaletteSource: readStr('pref-quick-palette-source', defaults.quickPaletteSource) === 'custom' ? 'custom' : 'auto',
            quickPaletteColors: this._quickPalettePrefIds().map(([a, b], i) => [
                readColor(a, defaults.quickPaletteColors[i][0]),
                readColor(b, defaults.quickPaletteColors[i][1]),
            ]),
            flowPattern: prefDataPatternActive ? (prefDataPatternActive.getAttribute('data-pattern') || defaults.flowPattern) : defaults.flowPattern,
            powerFlowPattern: prefPowerPatternActive ? (prefPowerPatternActive.getAttribute('data-pattern') || defaults.powerFlowPattern) : defaults.powerFlowPattern,
            dataLineWidth: readNum('pref-data-line-width', defaults.dataLineWidth),
            powerLineWidth: readNum('pref-power-line-width', defaults.powerLineWidth),
            processorType: readStr('pref-processor-type', defaults.processorType),
            lowLatency: readBool('pref-low-latency', defaults.lowLatency),
            bitDepth: readNum('pref-bit-depth', defaults.bitDepth),
            frameRate: readNum('pref-frame-rate', defaults.frameRate),
            powerVoltage: voltageVal,
            // saved where 110 is a typed figure, never the old list's
            // (getPreferences)
            powerVoltage120: true,
            powerAmperage: Number.isFinite(amperageVal) && amperageVal > 0 ? amperageVal : defaults.powerAmperage,
            powerWatts: readNum('pref-power-watts', defaults.powerWatts),
            canvasGap: readNum('pref-canvas-gap', defaults.canvasGap),
            font: readStr('pref-font', defaults.font),
            // Distros & multis
            distroRatingA: readNum('pref-distro-rating', defaults.distroRatingA),
            distroSystem: this.distroSystemById(readStr('pref-distro-system', defaults.distroSystem))
                ? readStr('pref-distro-system', defaults.distroSystem) : defaults.distroSystem,
            multiType: readStr('pref-multi-type', defaults.multiType),
            // Gated on the voltage read above, the way the select is: a
            // pair no screen could carry is never stored.
            breakoutType: (() => {
                const id = readStr('pref-breakout-type', defaults.breakoutType);
                const v = voltageVal;
                const t = typeof this.getPowerBreakoutTypes === 'function'
                    ? this.getPowerBreakoutTypes().find(x => x.id === id) : null;
                if (t && typeof this._breakoutEligible === 'function'
                        && !this._breakoutEligible(t, v)) {
                    return this._defaultBreakoutFor(v).id;
                }
                return id;
            })(),
            splittersEnabled: readBool('pref-splitters-enabled', defaults.splittersEnabled),
            // Binder
            binderSheet: readStr('pref-binder-sheet', defaults.binderSheet),
            binderScreenOrder: readStr('pref-binder-screen-order', defaults.binderScreenOrder),
            binderPalette: readBool('pref-binder-printer', false) ? 'printer' : 'colour',
            binderMaps: readBool('pref-binder-side-power', false) ? 'power'
                : readBool('pref-binder-side-data', false) ? 'data' : 'both',
            binderCover: readBool('pref-binder-cover', defaults.binderCover),
            binderFacts: readBool('pref-binder-facts', defaults.binderFacts),
            binderPull: readBool('pref-binder-pull', defaults.binderPull),
            binderHardware: readBool('pref-binder-hardware', defaults.binderHardware),
            binderSimpleMaps: readBool('pref-binder-simple-maps', defaults.binderSimpleMaps),
            binderWiring: readBool('pref-binder-wiring', defaults.binderWiring),
            binderFiber: readBool('pref-binder-fiber', defaults.binderFiber),
            binderRigging: readBool('pref-binder-rigging', defaults.binderRigging),
            binderNetwork: readBool('pref-binder-network', defaults.binderNetwork),
            binderTitleBlock: readBool('pref-binder-title-block', defaults.binderTitleBlock),
            binderDesigner: readText('pref-binder-designer', stored.binderDesigner != null ? stored.binderDesigner : defaults.binderDesigner),
            binderPmName: readText('pref-binder-pm-name', stored.binderPmName != null ? stored.binderPmName : defaults.binderPmName),
            binderPmPhone: readText('pref-binder-pm-phone', stored.binderPmPhone != null ? stored.binderPmPhone : defaults.binderPmPhone),
            binderPmEmail: readText('pref-binder-pm-email', stored.binderPmEmail != null ? stored.binderPmEmail : defaults.binderPmEmail),
            binderDrafter: readText('pref-binder-drafter', stored.binderDrafter != null ? stored.binderDrafter : defaults.binderDrafter),
            // The logo a show saved before 1.7.0 takes as it opens (each
            // show keeps its own since: app-binder.js
            // adoptPreferenceBinderLogo). No field sets it any more; it is
            // carried as stored, a Reset included, so no older show loses
            // its logo.
            binderLogo: typeof stored.binderLogo === 'string' ? stored.binderLogo : defaults.binderLogo,
            // Pull sheet & cables
            engineerName: readText('pref-pull-engineer', stored.engineerName != null ? stored.engineerName : defaults.engineerName),
            pullRev: readStr('pref-pull-rev', defaults.pullRev),
            powerJumpNameTrue1: readStr('pref-pull-power-jump-name-true1', defaults.powerJumpNameTrue1),
            powerJumpNamePowercon: readStr('pref-pull-power-jump-name-powercon', defaults.powerJumpNamePowercon),
            dataJumpName: readStr('pref-pull-data-jump-name', defaults.dataJumpName),
            // The unit a new show starts in (each show keeps its own).
            cableUnit: (dialogOpen ? readStr('pref-cable-unit', stored.cableUnit) : stored.cableUnit) === 'm' ? 'm' : 'ft',
            // The four jumper lengths a new screen starts with, feet and
            // meters: blank is null (no cable counted); with the dialog
            // closed, the stored figure.
            ...(() => {
                const keys = [
                    ['powerJumpLength', 'pref-pull-power-jump-length'],
                    ['powerJumpLengthH', 'pref-pull-power-jump-length-h'],
                    ['dataJumpLength', 'pref-pull-data-jump-length'],
                    ['dataJumpLengthH', 'pref-pull-data-jump-length-h'],
                    ['powerJumpLengthM', 'pref-pull-power-jump-length-m'],
                    ['powerJumpLengthHM', 'pref-pull-power-jump-length-h-m'],
                    ['dataJumpLengthM', 'pref-pull-data-jump-length-m'],
                    ['dataJumpLengthHM', 'pref-pull-data-jump-length-h-m'],
                ];
                const out = {};
                for (const [key, id] of keys) {
                    out[key] = dialogOpen ? readOptNum(id, stored[key]) : stored[key];
                }
                return out;
            })(),
            snakeHomeRunFt: dialogOpen ? readOptNum('pref-snake-home-run-length', defaults.snakeHomeRunFt)
                : (stored.snakeHomeRunFt != null ? stored.snakeHomeRunFt : defaults.snakeHomeRunFt),
            snakeHomeRunM: dialogOpen ? readOptNum('pref-snake-home-run-length-m', defaults.snakeHomeRunM)
                : (stored.snakeHomeRunM != null ? stored.snakeHomeRunM : defaults.snakeHomeRunM),
            loosePortCableFt: readNum('pref-loose-port-cable-length', defaults.loosePortCableFt),
            loosePortCableM: readNum('pref-loose-port-cable-length-m', defaults.loosePortCableM),
            powerCableFt: readNum('pref-power-cable-length', defaults.powerCableFt),
            powerCableM: readNum('pref-power-cable-length-m', defaults.powerCableM),
            // The stock ladders: a list of lengths, ascending; a field that
            // holds no list keeps the stored ladder (else the shipped one).
            jumperStockFt: readLadder('pref-jumper-stock-ft', stored.jumperStockFt, defaults.jumperStockFt),
            jumperStockM: readLadder('pref-jumper-stock-m', stored.jumperStockM, defaults.jumperStockM),
            // The preset a new show takes its cable stock from ('' none);
            // with the dialog closed, the stored one.
            cableStockDefault: (() => {
                const el = document.getElementById('pref-cable-stock-default');
                if (!el || !dialogOpen) return stored.cableStockDefault || '';
                return String(el.value || '');
            })(),
            // The Controls tab's copy while the dialog is open, else the
            // stored set, made safe to read (controls.js clone).
            controls: dialogOpen && this._controlsDraft && typeof this.readControlsTab === 'function'
                ? this.readControlsTab()
                : (window.Controls ? window.Controls.clone(stored.controls) : stored.controls),
        };
    }

    // v0.8.8.x: web-safe font stack offered in the picker, plus user-added
    // custom fonts from preferences. Any font name works as a CSS font-family.
    _webSafeFonts() {
        return ['Arial', 'Helvetica', 'Verdana', 'Tahoma', 'Trebuchet MS',
            'Georgia', 'Times New Roman', 'Courier New', 'Impact', 'Monaco',
            'system-ui'];
    }
    // Fetch the list of fonts installed on the machine running the app (once).
    // The server enumerates them; the browser can render any of them in canvas.
    _loadSystemFonts() {
        if (this._systemFontsLoaded) return Promise.resolve(this._systemFonts || []);
        if (this._systemFontsPromise) return this._systemFontsPromise;
        this._systemFontsPromise = fetch('/api/system-fonts')
            .then(r => r.json())
            .then(d => {
                this._systemFonts = Array.isArray(d.fonts) ? d.fonts : [];
                this._systemFontsLoaded = true;
                // If the Preferences modal is open, refresh the picker so the
                // installed fonts appear without the user reopening it.
                const modal = document.getElementById('preferences-modal');
                if (modal && modal.style.display !== 'none') {
                    const sel = document.getElementById('pref-font');
                    this._refreshFontPrefsUI(sel ? sel.value : undefined);
                }
                return this._systemFonts;
            })
            .catch(() => { this._systemFonts = []; this._systemFontsLoaded = true; return []; });
        return this._systemFontsPromise;
    }
    // Active canvas-text font. Reads from prefs.font (one project-wide value).
    // Every label and cable tag asks, so it reads the cached record without
    // a copy (an app whose getPreferences was replaced still reads that).
    getProjectFont() {
        const prefs = (Object.prototype.hasOwnProperty.call(this, 'getPreferences')
            ? this.getPreferences() : this._cachedPreferences()) || {};
        return prefs.font || 'Arial';
    }

    // Grouped options for the Preferences font picker: a few recommended
    // quick-picks, then every font installed on this machine.
    _fontOptionGroups() {
        const seen = new Set();
        const dedupe = (arr) => {
            const out = [];
            (arr || []).forEach(f => {
                const name = (f || '').trim();
                if (!name || seen.has(name.toLowerCase())) return;
                seen.add(name.toLowerCase()); out.push(name);
            });
            return out;
        };
        const web = dedupe(this._webSafeFonts());
        const system = dedupe(Array.isArray(this._systemFonts) ? this._systemFonts : []);
        return [
            { label: _t('Recommended'), fonts: web },
            { label: _t('Installed on this computer'), fonts: system },
        ].filter(g => g.fonts.length);
    }

    _refreshFontPrefsUI(selectedFont) {
        const sel = document.getElementById('pref-font');
        if (sel) {
            sel.innerHTML = '';
            const groups = this._fontOptionGroups();
            const opts = [];
            const want = selectedFont || sel.value || 'Arial';
            // If the saved font isn't in any group yet (e.g. installed fonts
            // still loading), surface it at the top so the value sticks.
            if (want && !groups.some(g => g.fonts.some(f => f.toLowerCase() === want.toLowerCase()))) {
                const o = document.createElement('option');
                o.value = want; o.textContent = want;
                o.style.fontFamily = `"${want}", sans-serif`;
                sel.appendChild(o); opts.push(want);
            }
            groups.forEach(g => {
                const og = document.createElement('optgroup');
                og.label = g.fonts.length > 30 ? `${g.label} (${g.fonts.length})` : g.label;
                g.fonts.forEach(name => {
                    const o = document.createElement('option');
                    o.value = name; o.textContent = name;
                    o.style.fontFamily = `"${name}", sans-serif`;
                    og.appendChild(o); opts.push(name);
                });
                sel.appendChild(og);
            });
            if (opts.some(o => o.toLowerCase() === want.toLowerCase())) sel.value = want;
        }
    }
}

for (const k of Object.getOwnPropertyNames(_Preferences.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Preferences.prototype, k));
    }
}
