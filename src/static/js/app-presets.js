// app-presets: feature methods for LEDRasterApp (verbatim from the old
// monolithic app.js), attached to the prototype via the carrier class.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, setupColorPickerWithHex, escapeCovered } from './helpers.js';

// Library models renamed in a release, old "<manufacturer>|<model>" to new:
// a favorite saved under the old name finds the model under its new one
// (_libraryPanelFor). 1.6.0: ROE's "Graphite 2.6 (4 in 1)" is named the
// way ROE names it, "Graphite GP2.6 (4 in 1)".
const PANEL_CATALOG_RENAMES = {
    'ROE|Graphite 2.6 (4 in 1) Full Tile': 'ROE|Graphite GP2.6 (4 in 1) Full Tile',
    'ROE|Graphite 2.6 (4 in 1) Half Tile': 'ROE|Graphite GP2.6 (4 in 1) Half Tile',
};

class _Presets {
    // ── Preset CRUD (server) ──
    fetchPresetList() {
        // Returns list of names (compat).
        return fetch('/api/presets').then(r => r.json()).then(d => d.presets || []);
    }

    fetchPresetEntries() {
        // Returns list of {name, columns, rows, cabinet_width, cabinet_height, panel_width_mm, panel_height_mm}
        return fetch('/api/presets').then(r => r.json()).then(d => d.entries || []);
    }

    formatPresetSublabel(entry) {
        if (!entry) return _t('Saved preset');
        const parts = [];
        if (entry.columns != null && entry.rows != null) {
            parts.push(`${entry.columns}×${entry.rows}`);
        }
        if (entry.cabinet_width != null && entry.cabinet_height != null) {
            parts.push(`${entry.cabinet_width}×${entry.cabinet_height}px`);
        }
        if (entry.panel_width_mm != null && entry.panel_height_mm != null) {
            parts.push(`${entry.panel_width_mm}×${entry.panel_height_mm}mm`);
        }
        // a panel with no power (null, or the library's 0) shows none
        if (Number(entry.panelWatts) > 0) {
            parts.push(_t('{n}W/panel', { n: entry.panelWatts }));
        }
        return parts.length > 0 ? parts.join(' • ') : _t('Saved preset');
    }

    fetchPreset(name) {
        return fetch(`/api/presets/${encodeURIComponent(name)}`).then(r => {
            if (!r.ok) return r.json().then(e => Promise.reject(e));
            return r.json();
        });
    }

    savePresetToServer(name, data) {
        return fetch(`/api/presets/${encodeURIComponent(name)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ data })
        }).then(r => r.json().then(body => r.ok ? body : Promise.reject(body)));
    }

    deletePresetOnServer(name) {
        return fetch(`/api/presets/${encodeURIComponent(name)}`, { method: 'DELETE' })
            .then(r => r.json().then(body => r.ok ? body : Promise.reject(body)));
    }

    // ── Add-Layer favorites (per-user, localStorage) ──
    // `favorites` is an array of panel snapshots ({ _mfr, name, width_mm, ... })
    // captured when the user hearted a catalog row. Snapshotting lets us
    // render favorites even before the catalog JSON has loaded.
    // `order` is an array of left-column row IDs ('__default__', 'preset:<name>',
    // 'panel:<mfr>|<name>'); items not in the array fall back to natural order.
    getAddLayerFavorites() {
        try { return JSON.parse(localStorage.getItem('addLayer.favorites') || '[]') || []; }
        catch { return []; }
    }
    setAddLayerFavorites(arr) {
        try { localStorage.setItem('addLayer.favorites', JSON.stringify(arr || [])); } catch {}
    }
    getAddLayerOrder() {
        try { return JSON.parse(localStorage.getItem('addLayer.order') || '[]') || []; }
        catch { return []; }
    }
    setAddLayerOrder(arr) {
        try { localStorage.setItem('addLayer.order', JSON.stringify(arr || [])); } catch {}
    }
    _favoriteKey(mfr, name) { return `${mfr}|${name}`; }
    // A favorite's key under the library's name today: a favorite saved
    // under a model's old name (PANEL_CATALOG_RENAMES) is the same
    // favorite as the renamed library row, so the row shows hearted and
    // hearting it never adds a second copy.
    _currentFavoriteKey(mfr, name) {
        const key = this._favoriteKey(mfr, name);
        return PANEL_CATALOG_RENAMES[key] || key;
    }
    _isCatalogFavorited(mfr, name) {
        const key = this._currentFavoriteKey(mfr, name);
        return this.getAddLayerFavorites().some(p => this._currentFavoriteKey(p._mfr, p.name) === key);
    }
    _toggleCatalogFavorite(panel) {
        const key = this._currentFavoriteKey(panel._mfr, panel.name);
        const favs = this.getAddLayerFavorites();
        const kept = favs.filter(p => this._currentFavoriteKey(p._mfr, p.name) !== key);
        if (kept.length < favs.length) {
            // every copy goes: one saved under the old name and one under
            // the new are the same favorite
            favs.splice(0, favs.length, ...kept);
        } else {
            // Snapshot only the fields we need so we don't bloat localStorage.
            favs.push({
                _mfr: panel._mfr, name: panel.name,
                width_mm: panel.width_mm, height_mm: panel.height_mm,
                pixels_w: panel.pixels_w, pixels_h: panel.pixels_h,
                weight_kg: panel.weight_kg, watts_max: panel.watts_max,
                watts_ave: panel.watts_ave,
                source: panel.source
            });
        }
        this.setAddLayerFavorites(favs);
    }

    // ── Preset Picker Modal (triggered by + Add Screen) ──
    //
    // Two modes over one modal. 'add' (the default, + Add Screen) makes a
    // new screen from the pick. 'replace' (Change cabinet…, 2026-09-16:
    // "change to a different panel type from the list") re-picks the
    // cabinet of screens that already exist: opts.layerIds name them,
    // opts.title heads the modal, the confirm button reads "Change", and
    // the pick lands through changeCabinetForLayers rather than addLayer.
    // 'startup' (1.6.0, owner 2026-11-02: "on start-up, we open up the
    // panel library and choose a panel") asks for the panel of a new
    // project's first screen: maybeOpenStartupPicker opens it on a launch
    // and on File > New, the pick replaces the startup screen with a
    // Screen1 of that panel, and Cancel leaves the project empty.
    //
    // The "nothing selected" row exists in add mode only, and only while
    // the project has a screen: it copies the last screen's panel
    // (_lastScreenPanelData). In the other modes, and with no screen to
    // copy, the confirm button waits for a pick.
    openPresetPicker(opts = {}) {
        const modal = document.getElementById('preset-picker-modal');
        const list = document.getElementById('preset-picker-list');
        if (!modal || !list) return;
        const mode = opts.mode === 'replace' || opts.mode === 'startup' ? opts.mode : 'add';
        const replace = mode === 'replace';
        this._pickerMode = mode;
        // The start page's New opens it (app-start-page.js), and its
        // Cancel goes back there (cancelPresetPicker).
        this._pickerFromStartPage = mode === 'startup' && opts.fromStartPage === true;
        this._pickerTargetIds = replace ? [...(opts.layerIds || [])] : [];
        this._setPickerChrome(mode, replace ? (opts.title || _t('Change cabinet')) : null);
        list.innerHTML = `<div style="padding: 12px; color: #888; font-size: 12px;">${_h('Loading…')}</div>`;
        // Every open starts on the whole library: the last open's search
        // and manufacturer filter would otherwise greet File > New's pick
        // with a list cut down to a panel nobody asked for this time.
        const searchEl = document.getElementById('panel-catalog-search');
        const mfrSel = document.getElementById('panel-catalog-mfr');
        if (searchEl) searchEl.value = '';
        if (mfrSel) mfrSel.value = '';
        modal.style.display = 'block';
        // Selection model: { type: 'preset'|'panel', key }; the "nothing
        // selected" row is the preset key '__default__', and with no such
        // row nothing is selected ({ type: 'none' }).
        this._pickerSelection = this._pickerHasDefaultRow()
            ? { type: 'preset', key: '__default__' } : { type: 'none' };
        this._updatePickerSummary();
        this._renderPresetPickerLeftColumn();
        // Load catalog in parallel
        this._loadPanelCatalog();
    }

    _renderPresetPickerLeftColumn() {
        const list = document.getElementById('preset-picker-list');
        if (!list) return;
        list.innerHTML = `<div style="padding: 12px; color: #888; font-size: 12px;">${_h('Loading…')}</div>`;
        this.fetchPresetEntries().then(entries => {
            list.innerHTML = '';
            // The "nothing selected" row, pinned first: the last screen's
            // panel, in add mode while there is a screen to copy.
            const last = this._pickerHasDefaultRow() ? this._lastScreenLayer() : null;
            const defaultRow = last ? {
                id: '__default__',
                kind: 'default',
                label: _t('Same as {name}', { name: last.name || _t('the last screen') }),
                sublabel: this.escapeHtml(this._lastScreenPanelText(last)),
                pickerKey: '__default__'
            } : null;
            const presetRows = entries.map(entry => ({
                id: `preset:${entry.name}`,
                kind: 'preset',
                label: entry.name,
                sublabel: this.formatPresetSublabel(entry),
                pickerKey: entry.name
            }));
            // A favorite row shows what a pick of it makes: the library's
            // model as it is now (_shownFavoritePanel), its new name and
            // figures where the library renamed or corrected it. The row
            // keeps the snapshot's key, so its order and its heart still
            // find it.
            const favs = this.getAddLayerFavorites();
            this._pickerFavsFromSnapshot = favs.length > 0 && !this._panelCatalog;
            const favRows = favs.map(p => {
                const shown = this._shownFavoritePanel(p);
                return {
                    id: `panel:${this._favoriteKey(p._mfr, p.name)}`,
                    kind: 'favorite',
                    panel: p,
                    label: this._catalogModelLabel(shown._mfr, shown),
                    sublabel: this.formatPresetSublabel({
                        cabinet_width: shown.pixels_w, cabinet_height: shown.pixels_h,
                        panel_width_mm: shown.width_mm, panel_height_mm: shown.height_mm,
                        panelWatts: shown.watts_max
                    }),
                    pickerKey: this._favoriteKey(p._mfr, p.name)
                };
            });
            // Sort by saved order; unknowns appended.
            const order = this.getAddLayerOrder();
            const orderIdx = id => {
                const i = order.indexOf(id);
                return i === -1 ? Number.MAX_SAFE_INTEGER : i;
            };
            const mixed = [...presetRows, ...favRows].sort((a, b) => orderIdx(a.id) - orderIdx(b.id));
            const rows = defaultRow ? [defaultRow, ...mixed] : mixed;
            if (rows.length === 0) {
                const empty = document.createElement('div');
                empty.style.cssText = 'padding: 12px; color: #888; font-size: 12px;';
                empty.textContent = _t('No saved presets. Pick a panel from the catalog.');
                list.appendChild(empty);
            }

            rows.forEach((row) => {
                const item = document.createElement('div');
                item.className = 'preset-picker-row';
                item.dataset.key = row.pickerKey;
                item.dataset.kind = row.kind;
                item.dataset.id = row.id;
                item.style.cssText = 'padding: 10px 12px; border-radius: 4px; cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: 8px;';
                // Default + non-default rows get drag enabled (except default, it stays pinned)
                if (row.kind !== 'default') {
                    item.draggable = true;
                    this._wirePresetRowDrag(item);
                }
                if (row.kind === 'default') item.style.background = '#2d4a7a';
                const leftCol = document.createElement('div');
                leftCol.style.cssText = 'flex: 1; min-width: 0; overflow: hidden;';
                leftCol.innerHTML = `<div style="color:#fff; font-size:13px; font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${this.escapeHtml(row.label)}</div><div style="color:#888; font-size:11px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${row.sublabel}</div>`;
                item.appendChild(leftCol);
                // Heart on favorite rows (always filled, clicking removes from favorites)
                if (row.kind === 'favorite') {
                    const heartBtn = document.createElement('button');
                    heartBtn.className = 'btn';
                    heartBtn.innerHTML = '♥';
                    heartBtn.title = _t('Remove from favorites');
                    heartBtn.style.cssText = 'background: transparent; color: #e25555; font-size: 14px; padding: 2px 8px; border: 1px solid #444;';
                    heartBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        this._toggleCatalogFavorite(row.panel);
                        this._renderPresetPickerLeftColumn();
                        this._renderPanelCatalogList();
                    });
                    item.appendChild(heartBtn);
                }
                if (row.kind === 'preset') {
                    const delBtn = document.createElement('button');
                    delBtn.className = 'btn';
                    delBtn.textContent = '🗑';
                    delBtn.title = _t('Delete preset "{name}"', { name: row.pickerKey });
                    delBtn.style.cssText = 'background: transparent; color: #c55; font-size: 14px; padding: 2px 8px; border: 1px solid #444;';
                    delBtn.addEventListener('click', async (e) => {
                        e.stopPropagation();
                        if (!(await this.appConfirm(_t('Delete preset "{name}"?', { name: row.pickerKey }),
                            { id: 'preset-delete-modal', title: _t('Delete preset'), okLabel: _t('Delete'), danger: true }))) return;
                        this.deletePresetOnServer(row.pickerKey).then(() => {
                            this._renderPresetPickerLeftColumn();
                        }).catch(err => this._toast(_t('The preset was not deleted: {why}', { why: _tError(err, _t('unknown error')) }), true, 6000));
                    });
                    item.appendChild(delBtn);
                }
                item.addEventListener('click', () => {
                    if (row.kind === 'favorite') {
                        this._pickerSelection = { type: 'panel', key: this._favoriteKey(row.panel._mfr, row.panel.name), panel: row.panel, label: row.label };
                    } else {
                        this._pickerSelection = { type: 'preset', key: row.pickerKey, label: row.label };
                    }
                    this._highlightPickerSelection();
                    this._updatePickerSummary();
                });
                list.appendChild(item);
            });
            this._highlightPickerSelection();
        });
    }

    // HTML5 drag-and-drop reorder for the left column. Default row is pinned
    // (not draggable, not a drop target). Order persists in localStorage.
    _wirePresetRowDrag(item) {
        item.addEventListener('dragstart', (e) => {
            this._dragRowId = item.dataset.id;
            item.style.opacity = '0.4';
            try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', item.dataset.id); } catch {}
        });
        item.addEventListener('dragend', () => {
            item.style.opacity = '';
            this._dragRowId = null;
            document.querySelectorAll('#preset-picker-list .preset-picker-row').forEach(el => {
                el.style.borderTop = '';
                el.style.borderBottom = '';
            });
        });
        item.addEventListener('dragover', (e) => {
            if (!this._dragRowId || this._dragRowId === item.dataset.id) return;
            if (item.dataset.kind === 'default') return;
            e.preventDefault();
            try { e.dataTransfer.dropEffect = 'move'; } catch {}
            const rect = item.getBoundingClientRect();
            const before = (e.clientY - rect.top) < rect.height / 2;
            item.style.borderTop = before ? '2px solid #4A90E2' : '';
            item.style.borderBottom = before ? '' : '2px solid #4A90E2';
        });
        item.addEventListener('dragleave', () => {
            item.style.borderTop = '';
            item.style.borderBottom = '';
        });
        item.addEventListener('drop', (e) => {
            e.preventDefault();
            const draggedId = this._dragRowId;
            const targetId = item.dataset.id;
            if (!draggedId || draggedId === targetId || item.dataset.kind === 'default') return;
            const rect = item.getBoundingClientRect();
            const dropBefore = (e.clientY - rect.top) < rect.height / 2;
            // Build new order from current DOM, excluding default and dragged.
            const ids = Array.from(document.querySelectorAll('#preset-picker-list .preset-picker-row'))
                .map(el => el.dataset.id)
                .filter(id => id && id !== '__default__' && id !== draggedId);
            const insertAt = ids.indexOf(targetId) + (dropBefore ? 0 : 1);
            ids.splice(insertAt, 0, draggedId);
            this.setAddLayerOrder(ids);
            this._renderPresetPickerLeftColumn();
        });
    }

    // ── Panel catalog source-of-truth resolution ──
    // Prefers a cached refresh from GitHub (in localStorage) over the bundled
    // file shipped with this app version. If the user hits Refresh and a
    // newer catalog is fetched, we cache it and every subsequent _loadPanelCatalog
    // call uses the cached copy automatically.
    _getCachedCatalog() {
        try {
            const raw = localStorage.getItem('panelCatalog.cached');
            if (!raw) return null;
            return JSON.parse(raw);
        } catch { return null; }
    }
    _setCachedCatalog(catalog, sha, fetchedAt) {
        try {
            localStorage.setItem('panelCatalog.cached', JSON.stringify(catalog));
            if (sha) localStorage.setItem('panelCatalog.cachedSha', sha);
            if (fetchedAt) localStorage.setItem('panelCatalog.cachedAt', fetchedAt);
        } catch {}
    }
    _getCachedCatalogSha() { return localStorage.getItem('panelCatalog.cachedSha') || ''; }
    _getCachedCatalogAt()  { return localStorage.getItem('panelCatalog.cachedAt') || ''; }

    // The catalog (static/data/panel_catalog.json) is { "<manufacturer>":
    // [model, ...] }, each model { name, width_mm, height_mm, pixels_w,
    // pixels_h, pitch_mm, weight_kg, weight_lb, watts_max, watts_ave,
    // connector, proc_type, source } and, where read off a manufacturer
    // sheet, the curve lock fields the Curve reads (app-curve.js
    // _curveBaseLocks):
    //   curve_locks         the angles the panel's curve locks set at,
    //                       signed degrees, sorted, flat included, e.g.
    //                       [-5, 0, 5]: positive bends concave (the ends
    //                       toward the audience), negative convex, each
    //                       within 20 either way (curve-math.js cleanLocks)
    //   curve_locks_source  where they were read, like `source` (optional)
    // A model without curve_locks has none, unless curve-math.js
    // OWNER_CURVE_LOCKS names it; the library's value wins once it has one.
    _ingestCatalog(catalog) {
        this._panelCatalog = catalog || {};
        this._panelCatalogFlat = [];
        Object.keys(this._panelCatalog).forEach(mfr => {
            (this._panelCatalog[mfr] || []).forEach(p => {
                this._panelCatalogFlat.push(Object.assign({ _mfr: mfr, _searchKey: (mfr + ' ' + (p.name || '')).toLowerCase() }, p));
            });
        });
        // A half tile's weight and watts read the catalog
        // (catalogHalfWeightKg, catalogHalfWattsRatio): a new catalog
        // answers afresh, and a wall already drawn with half tiles is
        // redrawn with the figures it now gives.
        this._halfWeightCache = new Map();
        this._halfWattsCache = new Map();
        const layers = (this.project && this.project.layers) || [];
        if (layers.some(l => (l.panels || []).some(q => q && q.halfTile && q.halfTile !== 'none'))) {
            if (window.canvasRenderer && typeof window.canvasRenderer.render === 'function') window.canvasRenderer.render();
            if (typeof this.renderLayers === 'function' && this._halfWeightAsked) this.renderLayers();
        }
    }

    // The catalog's data alone - no picker list drawn - for what reads it
    // outside the picker (a half tile's weight). Cached refresh first, then
    // the bundled file, the order _loadPanelCatalog takes. Resolves to the
    // catalog, or null where it cannot be had.
    _ensurePanelCatalogData() {
        if (this._panelCatalog) return Promise.resolve(this._panelCatalog);
        if (this._panelCatalogLoading) return this._panelCatalogLoading;
        const cached = this._getCachedCatalog();
        if (cached) {
            this._ingestCatalog(cached);
            return Promise.resolve(this._panelCatalog);
        }
        if (typeof fetch !== 'function') return Promise.resolve(null);
        this._panelCatalogLoading = fetch('/static/data/panel_catalog.json').then(r => r.json()).then(data => {
            if (!this._panelCatalog) this._ingestCatalog(data);
            return this._panelCatalog;
        }).catch(() => null).finally(() => { this._panelCatalogLoading = null; });
        return this._panelCatalogLoading;
    }

    // ── A half tile's weight from the panel library (owner, 2026-10-18) ──
    //
    // The library names its models; it has no series field. A model's
    // HALF-SIZE VARIANT is read off its name the way the library writes
    // them - "CB5 MKII Full Tile" / "CB5 MKII Half Tile", "NT2.9 (Full
    // Tile)" / "NT2.9 (Half Tile)", "PL3.9 Pro V2 (500x1000)" / "(500x500)",
    // "Atlas 1.6 (Full)" / "(Half)". A half MATCHES PERFECTLY only where:
    //   - it is the same manufacturer's, of the same series: the two names
    //     equal once each one's size word ("Full"/"Half", with "Tile",
    //     "Panel" or "Size") or its own "WxH" is taken out - a full model
    //     named with no size word at all ("CB5 MKII") is its whole name;
    //   - its size is exactly half the full model's on the halved axis
    //     and equal on the other, in millimeters and in pixels;
    //   - its pixel pitch is the same;
    //   - it has a weight.
    // Anything less - a near size, another series, two halves that weigh
    // differently - is no match, and the half tile keeps its 0.65.
    _catalogSizeToken(p, want) {
        const name = String((p && p.name) || '');
        const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
        const spans = [];
        const words = /\(?\b(full|half)\s*-?\s*(tile|panel|size)?\b\)?/gi;
        let m;
        while ((m = words.exec(name))) {
            if (m[1].toLowerCase() !== want) return null;
            spans.push([m.index, m.index + m[0].length]);
        }
        const dims = /\(?\b(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:mm)?\)?/gi;
        while ((m = dims.exec(name))) {
            if (num(m[1]) === num(p.width_mm) && num(m[2]) === num(p.height_mm)) spans.push([m.index, m.index + m[0].length]);
        }
        const tidy = (t) => t.replace(/\s+/g, ' ').trim().toLowerCase();
        if (!spans.length && want === 'full') return tidy(name);
        if (spans.length !== 1) return null;
        const [a, b] = spans[0];
        return tidy(name.slice(0, a) + ' ' + name.slice(b));
    }

    // The library's perfect half of full model F of manufacturer `mfr`,
    // halved along `axis` ('height' | 'width'): its weight in kg, or null.
    _catalogHalfOf(mfr, F, axis) {
        const series = this._catalogSizeToken(F, 'full');
        if (series === null) return null;
        const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
        const dims = (p) => ['width_mm', 'height_mm', 'pixels_w', 'pixels_h', 'pitch_mm'].map(k => num(p[k]));
        const [fw, fh, fpw, fph, fp] = dims(F);
        if (![fw, fh, fpw, fph, fp].every(v => v > 0)) return null;
        const weights = new Set();
        for (const H of (this._panelCatalog && this._panelCatalog[mfr]) || []) {
            if (H === F) continue;
            const [hw, hh, hpw, hph, hp] = dims(H);
            if (![hw, hh, hpw, hph, hp].every(v => v > 0) || hp !== fp) continue;
            const halved = axis === 'width'
                ? (hh === fh && hph === fph && hw * 2 === fw && hpw * 2 === fpw)
                : (hw === fw && hpw === fpw && hh * 2 === fh && hph * 2 === fph);
            if (!halved || !(num(H.weight_kg) > 0)) continue;
            if (this._catalogSizeToken(H, 'half') !== series) continue;
            weights.add(num(H.weight_kg));
        }
        return weights.size === 1 ? [...weights][0] : null;
    }

    // A screen's half tile's weight in kg from the library, or null (the
    // caller's 0.65 of the full cabinet). A screen with a saved library
    // model reads that model's half, scaled to a weight typed over the
    // library's (see below). One saved before has no model, so it is FOUND: every library model
    // whose size (mm and pixels) and weight are this screen's own cabinet's
    // - the figures a library pick writes onto it - and every one of them
    // must have a perfect half (_catalogHalfOf) of one weight; a cabinet
    // typed by hand, or one two models share with different halves, keeps
    // the 0.65. `axis` is the halved one ('height' | 'width'). Null while
    // the library is still loading - the walls redraw when it lands.
    catalogHalfWeightKg(layer, axis) {
        if (!layer || (axis !== 'height' && axis !== 'width')) return null;
        this._halfWeightAsked = true;
        if (!this._panelCatalog) {
            if (typeof this._ensurePanelCatalogData === 'function') this._ensurePanelCatalogData();
            return null;
        }
        // a panel with no weight figure has no half's weight either
        const w = this.panelWeightValue(layer);
        if (!(w > 0)) return null;
        const kg = (layer.weight_unit || 'kg') === 'lb' ? w / 2.20462 : w;
        // The screen's SAVED panel first (owner, 2026-10-22): its own
        // half, whatever other models share its figures. A weight typed
        // over the library's carries to the half (owner, 2026-10-23:
        // "Follow the typed weight"): the library's half/full ratio times
        // the screen's full weight. At the library's own weight (a pick,
        // lb to the hundredth) the half is the library's figure.
        const saved = this._catalogSavedPanel(layer);
        if (saved !== undefined) {
            if (!saved) return null;
            const half = this._catalogHalfOf(saved.mfr, saved.F, axis);
            const full = Number(saved.F.weight_kg);
            if (!(half > 0) || !(full > 0)) return null;
            return Math.abs(full - kg) <= 0.006 ? half : half / full * kg;
        }
        const key = [layer.panel_width_mm, layer.panel_height_mm, layer.cabinet_width, layer.cabinet_height,
                     kg.toFixed(4), axis].join('|');
        if (!this._halfWeightCache) this._halfWeightCache = new Map();
        if (this._halfWeightCache.has(key)) return this._halfWeightCache.get(key);
        const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
        const same = (a, b) => num(a) > 0 && num(a) === num(b);
        let answer = null;
        let found = 0;
        const halves = new Set();
        for (const mfr of Object.keys(this._panelCatalog)) {
            for (const F of this._panelCatalog[mfr] || []) {
                if (!same(F.width_mm, layer.panel_width_mm) || !same(F.height_mm, layer.panel_height_mm)
                        || !same(F.pixels_w, layer.cabinet_width) || !same(F.pixels_h, layer.cabinet_height)) continue;
                // the weight a library pick writes: kg as listed, or lb to
                // the hundredth (_panelToPresetData) - within that rounding
                if (!(num(F.weight_kg) > 0) || Math.abs(num(F.weight_kg) - kg) > 0.006) continue;
                found++;
                halves.add(this._catalogHalfOf(mfr, F, axis));
            }
        }
        if (found && halves.size === 1 && !halves.has(null)) answer = [...halves][0];
        this._halfWeightCache.set(key, answer);
        return answer;
    }

    // A library model as the picker names it: "ROE Visual Black Pearl
    // BP2V2" (the manufacturer, then the model).
    _catalogModelLabel(mfr, p) {
        return `${String(mfr || '').replace(/_/g, ' ')} ${(p && p.name) || ''}`.trim();
    }

    // ── The panel SAVED on the screen (owner, 2026-10-22: "It has to be
    // saved to the screen considering we derive the half tiles the same
    // way") ──
    //
    // A pick from the panel library writes the model onto the screen:
    //   panelModelId      "<manufacturer>|<model>", the library's own key
    //                     (the favorites' key) - null for a panel named by
    //                     hand
    //   panelModelName    its name as the show knows it, "ROE Black Pearl
    //                     BP2V2", or what somebody typed in Screen Info
    //   panelModelHalves  { height, width }: the library's matching half
    //                     along each axis by name, null where it has none
    // A hand change of the cabinet's pixels or millimeters forgets all
    // three (the figures no longer describe that panel); a weight or
    // watts edit keeps them.
    catalogModelId(mfr, p) {
        return `${String(mfr || '')}|${(p && p.name) || ''}`;
    }

    // The label a saved library id stands for ("ROE|Black Pearl BP2V2" is
    // "ROE Black Pearl BP2V2"), without the library.
    catalogModelIdLabel(id) {
        const text = String(id || '');
        const cut = text.indexOf('|');
        return cut < 0 ? '' : this._catalogModelLabel(text.slice(0, cut), { name: text.slice(cut + 1) });
    }

    // Does the screen carry a saved panel (a library model or a typed name)?
    hasSavedPanelModel(layer) {
        return !!(layer && (String(layer.panelModelId || '').trim() || String(layer.panelModelName || '').trim()));
    }

    // The screen's saved library model in the loaded library: { mfr, F };
    // null where the screen's panel is one the library does not speak for
    // (a name typed by hand); undefined where the screen saved none, or a
    // model this library no longer lists - the caller then finds it by its
    // figures, as before.
    _catalogSavedPanel(layer) {
        if (!this.hasSavedPanelModel(layer)) return undefined;
        const id = String(layer.panelModelId || '');
        if (!id) return null;
        const cut = id.indexOf('|');
        const mfr = cut < 0 ? '' : id.slice(0, cut);
        const name = cut < 0 ? '' : id.slice(cut + 1);
        const F = ((this._panelCatalog && this._panelCatalog[mfr]) || []).find(p => p && p.name === name);
        return F ? { mfr, F } : undefined;
    }

    // What a library pick saves on the screen (see above).
    catalogPanelModelFields(panel) {
        const mfr = (panel && (panel._mfr || panel.manufacturer)) || '';
        const F = mfr && this._panelCatalog
            ? ((this._panelCatalog[mfr] || []).find(p => p && p.name === panel.name) || panel) : panel;
        return {
            panelModelId: this.catalogModelId(mfr, panel),
            panelModelName: this._catalogModelLabel(mfr, panel),
            panelModelHalves: {
                height: this._panelCatalog ? this._catalogHalfName(mfr, F, 'height') : null,
                width: this._panelCatalog ? this._catalogHalfName(mfr, F, 'width') : null,
            },
        };
    }

    // The library's perfect half of full model F, halved along `axis`, by
    // name - the match _catalogHalfOf makes, a weight not needed - or null
    // where there is none, or more than one name.
    _catalogHalfName(mfr, F, axis) {
        const series = this._catalogSizeToken(F, 'full');
        if (series === null) return null;
        const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
        const dims = (p) => ['width_mm', 'height_mm', 'pixels_w', 'pixels_h', 'pitch_mm'].map(k => num(p[k]));
        const [fw, fh, fpw, fph, fp] = dims(F);
        if (![fw, fh, fpw, fph, fp].every(v => v > 0)) return null;
        const names = new Set();
        for (const H of (this._panelCatalog && this._panelCatalog[mfr]) || []) {
            if (H === F) continue;
            const [hw, hh, hpw, hph, hp] = dims(H);
            if (![hw, hh, hpw, hph, hp].every(v => v > 0) || hp !== fp) continue;
            const halved = axis === 'width'
                ? (hh === fh && hph === fph && hw * 2 === fw && hpw * 2 === fpw)
                : (hw === fw && hpw === fpw && hh * 2 === fh && hph * 2 === fph);
            if (!halved || this._catalogSizeToken(H, 'half') !== series) continue;
            names.add(this._catalogModelLabel(mfr, H));
        }
        return names.size === 1 ? [...names][0] : null;
    }

    // A screen's half tile's share of the full cabinet's WATTS from the
    // library, or null (the caller's 50%). The model is found the way
    // catalogHalfWeightKg finds it - every library model whose size (mm and
    // pixels) and weight are this screen's cabinet's - and each must have a
    // perfect half (same series, exactly half on the halved axis, the same
    // pitch) with watts listed on both, all giving one share. Null while
    // the library is still loading; the walls redraw when it lands.
    catalogHalfWattsRatio(layer, axis) {
        if (!layer || (axis !== 'height' && axis !== 'width')) return null;
        this._halfWeightAsked = true;
        if (!this._panelCatalog) {
            if (typeof this._ensurePanelCatalogData === 'function') this._ensurePanelCatalogData();
            return null;
        }
        // The screen's SAVED panel first, as the half's weight reads it.
        const saved = this._catalogSavedPanel(layer);
        if (saved !== undefined) return saved ? this._catalogHalfWattsOf(saved.mfr, saved.F, axis) : null;
        // found by its weight among others: a screen with no weight
        // figure matches no library model (none weighs 0)
        const w = this.panelWeightValue(layer);
        const kg = (layer.weight_unit || 'kg') === 'lb' ? w / 2.20462 : w;
        const key = [layer.panel_width_mm, layer.panel_height_mm, layer.cabinet_width, layer.cabinet_height,
                     kg.toFixed(4), axis].join('|');
        if (!this._halfWattsCache) this._halfWattsCache = new Map();
        if (this._halfWattsCache.has(key)) return this._halfWattsCache.get(key);
        const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
        const same = (a, b) => num(a) > 0 && num(a) === num(b);
        const dims = (p) => ['width_mm', 'height_mm', 'pixels_w', 'pixels_h', 'pitch_mm'].map(k => num(p[k]));
        const ratios = new Set();
        let found = 0, short = false;
        for (const mfr of Object.keys(this._panelCatalog)) {
            for (const F of this._panelCatalog[mfr] || []) {
                if (!same(F.width_mm, layer.panel_width_mm) || !same(F.height_mm, layer.panel_height_mm)
                        || !same(F.pixels_w, layer.cabinet_width) || !same(F.pixels_h, layer.cabinet_height)) continue;
                if (!(num(F.weight_kg) > 0) || Math.abs(num(F.weight_kg) - kg) > 0.006) continue;
                found++;
                const ratio = this._catalogHalfWattsOf(mfr, F, axis);
                if (ratio === null) { short = true; continue; }
                ratios.add(ratio);
            }
        }
        const answer = (found && !short && ratios.size === 1) ? [...ratios][0] : null;
        this._halfWattsCache.set(key, answer);
        return answer;
    }

    // Full model F's perfect half's share of its watts along `axis` (same
    // series, exactly half, the same pitch, watts on both), or null where
    // there is none or the halves disagree.
    _catalogHalfWattsOf(mfr, F, axis) {
        const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
        const dims = (p) => ['width_mm', 'height_mm', 'pixels_w', 'pixels_h', 'pitch_mm'].map(k => num(p[k]));
        const series = this._catalogSizeToken(F, 'full');
        const [fw, fh, fpw, fph, fp] = dims(F);
        if (series === null || !(num(F.watts_max) > 0) || ![fw, fh, fpw, fph, fp].every(v => v > 0)) return null;
        const mine = new Set();
        for (const H of (this._panelCatalog && this._panelCatalog[mfr]) || []) {
            if (H === F) continue;
            const [hw, hh, hpw, hph, hp] = dims(H);
            if (![hw, hh, hpw, hph, hp].every(v => v > 0) || hp !== fp) continue;
            const halved = axis === 'width'
                ? (hh === fh && hph === fph && hw * 2 === fw && hpw * 2 === fpw)
                : (hw === fw && hpw === fpw && hh * 2 === fh && hph * 2 === fph);
            if (!halved || !(num(H.watts_max) > 0)) continue;
            if (this._catalogSizeToken(H, 'half') !== series) continue;
            mine.add(num(H.watts_max) / num(F.watts_max));
        }
        return mine.size === 1 ? [...mine][0] : null;
    }

    _loadPanelCatalog() {
        const listEl = document.getElementById('panel-catalog-list');
        const mfrSel = document.getElementById('panel-catalog-mfr');
        const searchEl = document.getElementById('panel-catalog-search');
        const countEl = document.getElementById('panel-catalog-count');
        if (!listEl) return;
        listEl.innerHTML = `<div style="padding: 12px; color: #888; font-size: 12px;">${_h('Loading catalog…')}</div>`;
        const finish = () => {
            // Repopulate manufacturer dropdown when source changes (e.g. after refresh).
            if (mfrSel) {
                const cur = mfrSel.value;
                // Clear all but the "All manufacturers" option
                while (mfrSel.options.length > 1) mfrSel.remove(1);
                const mfrs = Object.keys(this._panelCatalog).sort((a, b) => a.localeCompare(b));
                mfrs.forEach(m => {
                    const opt = document.createElement('option');
                    opt.value = m;
                    opt.textContent = `${m.replace(/_/g, ' ')} (${this._panelCatalog[m].length})`;
                    mfrSel.appendChild(opt);
                });
                if (cur && Array.from(mfrSel.options).some(o => o.value === cur)) mfrSel.value = cur;
                if (!mfrSel._pickerWired) {
                    mfrSel._pickerWired = true;
                    mfrSel.addEventListener('change', () => this._renderPanelCatalogList());
                }
            }
            if (searchEl && !searchEl._pickerWired) {
                searchEl._pickerWired = true;
                let t;
                searchEl.addEventListener('input', () => {
                    clearTimeout(t);
                    t = setTimeout(() => this._renderPanelCatalogList(), 120);
                });
            }
            if (countEl) {
                const total = Object.values(this._panelCatalog).reduce((s, a) => s + a.length, 0);
                countEl.textContent = `· ${_tn('{n} panel', '{n} panels', total, { n: total.toLocaleString('en-US') })} · `
                    + _tn('{n} mfr', '{n} mfrs', Object.keys(this._panelCatalog).length);
            }
            this._renderPanelCatalogList();
            this._renderCatalogSourceTag();
            // Favorites drawn before the library landed showed their
            // snapshots: draw them again through the library, and the
            // summary of a picked one with them.
            if (this._pickerFavsFromSnapshot) this._renderPresetPickerLeftColumn();
            this._updatePickerSummary();
        };
        if (this._panelCatalog) { finish(); return; }
        // Prefer the cached refreshed catalog if present, else the bundled file.
        const cached = this._getCachedCatalog();
        if (cached) {
            this._ingestCatalog(cached);
            finish();
            return;
        }
        fetch('/static/data/panel_catalog.json').then(r => r.json()).then(data => {
            this._ingestCatalog(data);
            finish();
        }).catch(() => {
            listEl.innerHTML = `<div style="padding: 12px; color: #c55; font-size: 12px;">${_h('Failed to load panel catalog.')}</div>`;
        });
    }

    // Background check on app boot, the panel catalog's own update check.
    // New cabinets reach main as panel_catalog.json alone, never ahead in a
    // build (CI keeps dev/draft's copy equal to main's), so main's copy is
    // the newest any version can have: when it differs from what the user
    // has, it is applied straight away and a toast says so. The Refresh
    // button still pulls on demand. Offline, the current catalog stays.
    checkPanelCatalogUpdate() {
        // Resolve the user's current effective SHA (cached refresh wins over bundled).
        const cachedSha = this._getCachedCatalogSha();
        const apply = (payload) => {
            if (!payload || !payload.sha) return;
            this._latestCatalogSha = payload.sha;
            this._latestCatalogFetchedAt = payload.fetchedAt || '';
            this._latestCatalogPanelCount = payload.panelCount || 0;
            const baseline = cachedSha || (this._bundledCatalogSha || '');
            if (!baseline || payload.sha === baseline) {
                this._catalogUpdateAvailable = false;
                this._renderCatalogSourceTag();
                return;
            }
            if (payload.catalog) {
                this._setCachedCatalog(payload.catalog, payload.sha, payload.fetchedAt);
                this._ingestCatalog(payload.catalog);
                this._catalogUpdateAvailable = false;
                this._pendingCatalog = null;
                // Redraw only an open picker; a closed one draws the new
                // catalog when it next opens. Drawing ~2,700 rows into a
                // hidden list at launch was work for nobody.
                const picker = document.getElementById('preset-picker-modal');
                if (picker && picker.style.display !== 'none') this._loadPanelCatalog();
                else this._renderCatalogSourceTag();
                const count = payload.panelCount || 0;
                this._toast(_tn('Panel catalog updated, {n} panel', 'Panel catalog updated, {n} panels', count, { n: count.toLocaleString('en-US') }));
                return;
            }
            // No catalog in the answer: offer it on the badge as before.
            this._catalogUpdateAvailable = true;
            this._renderCatalogSourceTag();
        };
        // First pull bundled SHA (cheap, no network), then ask the upstream proxy.
        const infoFetch = this._bundledCatalogSha
            ? Promise.resolve({ bundledSha: this._bundledCatalogSha })
            : fetch('/api/panel-catalog/info').then(r => r.json()).then(d => {
                this._bundledCatalogSha = d.bundledSha || '';
                this._bundledCatalogPanelCount = d.panelCount || 0;
                return d;
            }).catch(() => ({}));
        infoFetch.then(() => fetch('/api/panel-catalog/refresh').then(r => r.ok ? r.json() : Promise.reject(r)))
            .then(apply)
            .catch(() => { /* offline / blocked, silently keep current */ });
    }

    // Manual user-triggered refresh from the button in the catalog header.
    refreshPanelCatalogNow(opts = {}) {
        // Re-entrancy guard: if a refresh is already in flight, return that
        // promise instead of starting a parallel one. Spam-clicking the
        // button used to stack 9 fetches behind each other and confuse the
        // UI state.
        if (this._catalogRefreshInFlight) return this._catalogRefreshInFlight;
        const btn = document.getElementById('panel-catalog-refresh-btn');
        if (btn) {
            btn.disabled = true;
            // pointer-events:none belt-and-suspenders the disabled attribute
            // (some bound listeners fire on disabled buttons in webviews).
            btn.style.pointerEvents = 'none';
            btn.style.opacity = '0.6';
            btn.textContent = _t('↻ Refreshing…');
        }
        // Hard 15s client-side timeout so a hung server can't pin the UI.
        const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        const timeoutId = setTimeout(() => { try { ctrl && ctrl.abort(); } catch {} }, 15000);
        const fetchOpts = ctrl ? { signal: ctrl.signal } : {};
        const p = fetch('/api/panel-catalog/refresh', fetchOpts)
            .then(r => r.ok ? r.json() : r.json().then(b => Promise.reject(b)).catch(() => Promise.reject({status: r.status})))
            .then(payload => {
                if (!payload || !payload.catalog) throw new Error('bad payload');
                this._setCachedCatalog(payload.catalog, payload.sha, payload.fetchedAt);
                this._latestCatalogSha = payload.sha;
                this._latestCatalogFetchedAt = payload.fetchedAt || '';
                this._catalogUpdateAvailable = false;
                this._pendingCatalog = null;
                this._ingestCatalog(payload.catalog);
                this._renderPanelCatalogList();
                this._renderCatalogSourceTag();
                if (!opts.silent) {
                    const count = payload.panelCount || 0;
                    this._toast(_tn('Catalog refreshed, {n} panel', 'Catalog refreshed, {n} panels', count, { n: count.toLocaleString('en-US') }));
                }
            })
            .catch((err) => {
                if (!opts.silent) {
                    const why = _tError(err);
                    this._toast(why ? _t('Couldn’t reach GitHub, keeping current catalog ({why})', { why })
                        : _t('Couldn’t reach GitHub, keeping current catalog'), true);
                }
            })
            .finally(() => {
                clearTimeout(timeoutId);
                this._catalogRefreshInFlight = null;
                if (btn) {
                    btn.disabled = false;
                    btn.style.pointerEvents = '';
                    btn.style.opacity = '';
                    btn.textContent = _t('↻ Refresh');
                }
            });
        this._catalogRefreshInFlight = p;
        return p;
    }

    // Renders the small "source tag" shown in the catalog column header:
    //   - "Bundled (vX.Y.Z)" or "Updated <date>"
    //   - When an update is available, the tag becomes a clickable green pill.
    _renderCatalogSourceTag() {
        const el = document.getElementById('panel-catalog-source-tag');
        if (!el) return;
        const cachedAt = this._getCachedCatalogAt();
        const updateAvail = !!this._catalogUpdateAvailable;
        if (updateAvail) {
            el.style.cssText = 'display:inline-block; cursor:pointer; padding:2px 8px; border-radius:10px; background:#1a5fb4; color:#fff; font-size:10px; font-weight:600; letter-spacing:0.3px;';
            el.textContent = `📦 ${_t('Update available · click to apply')}`;
            el.title = _t('A newer panel catalog is available from GitHub. Click to apply.');
            el.onclick = () => {
                if (this._pendingCatalog) {
                    this._setCachedCatalog(this._pendingCatalog, this._latestCatalogSha, this._latestCatalogFetchedAt);
                    this._ingestCatalog(this._pendingCatalog);
                    this._catalogUpdateAvailable = false;
                    this._pendingCatalog = null;
                    // Re-render dropdown + list with new data
                    this._loadPanelCatalog();
                    this._toast(_t('Catalog updated'));
                } else {
                    // Pending data wasn't stashed (boot check failed?), fall back to a fresh refresh
                    this.refreshPanelCatalogNow();
                }
            };
        } else {
            el.style.cssText = 'display:inline-block; padding:2px 0; color:#777; font-size:10px;';
            el.onclick = null;
            if (cachedAt) {
                const d = new Date(cachedAt);
                const when = isNaN(d) ? cachedAt : d.toLocaleDateString(lrdI18n.dateLocale());
                el.textContent = _t('Updated {date}', { date: when });
                el.title = _t('Catalog last refreshed from GitHub on {date}', { date: cachedAt });
            } else {
                el.textContent = _t('Bundled');
                el.title = _t('Using the panel catalog bundled with this app version. Click Refresh to pull updates.');
            }
        }
    }

    _toast(msg, isError, durationMs) {
        // A refusal the user reads must reach the log too: a redraw refused
        // with "already wired" left no trace in the log the owner sent
        // (2026-10-20).
        if (isError && typeof sendClientLog === 'function') {
            sendClientLog('toast_error', { message: lrdI18n.toEnglish(String(msg)).slice(0, 500) });
        }
        // Read, never pressed: the pile lies over the foot of the window,
        // and what is under it still takes the pointer (a fiber dragged over
        // there was missed, 2026-12-24).
        let host = document.getElementById('app-toast-host');
        if (!host) {
            host = document.createElement('div');
            host.id = 'app-toast-host';
            host.style.cssText = 'position:fixed; bottom:20px; left:50%; transform:translateX(-50%); z-index:11000; display:flex; flex-direction:column; gap:6px; align-items:center; pointer-events:none;';
            document.body.appendChild(host);
        }
        const t = document.createElement('div');
        t.style.cssText = `padding:10px 16px; border-radius:6px; font-size:13px; color:#fff; background:${isError ? '#a8324b' : '#2d4a7a'}; box-shadow:0 2px 12px rgba(0,0,0,0.4); opacity:0; transition:opacity 0.18s ease; max-width: 520px; text-align: center;`;
        t.textContent = msg;
        host.appendChild(t);
        requestAnimationFrame(() => { t.style.opacity = '1'; });
        const lifetime = (typeof durationMs === 'number' && durationMs > 0) ? durationMs : 2400;
        setTimeout(() => {
            t.style.opacity = '0';
            setTimeout(() => t.remove(), 220);
        }, lifetime);
        // The toast itself, for a caller that replaces its own rather than
        // stacking copies (app-port-assignment _canvasRefusalSay).
        return t;
    }

    // A panel is "verified" if its `source` flags it as cross-checked against
    // the manufacturer's published spec sheet/PDF rather than only the aggregated catalog's
    // (sometimes-outdated) internal database. Treats any source starting with
    // "official:" or containing "spec PDF" / "absen ... PDF" as verified.
    // A panel's watts as the picker shows them: the max, which every power
    // figure in the app is planned on, and the catalog's average beside it
    // for reference where the sheet gives one (owner, 2026-10-30) -
    // "340W max · 120W avg", or "340W" with no average.
    _panelWattsText(p) {
        // none for a panel with no power (null, or 0 on a few older entries)
        if (!p || !(Number(p.watts_max) > 0)) return '';
        return p.watts_ave != null ? _t('{max}W max · {avg}W avg', { max: p.watts_max, avg: p.watts_ave }) : `${p.watts_max}W`;
    }

    _isPanelVerified(p) {
        const s = (p && p.source || '').toLowerCase();
        if (!s) return false;
        // Anti-patterns: any entry whose specs were inferred rather than read
        // off a real spec sheet/PDF/website is not verified, even if the
        // source string mentions an authoritative site.
        if (/\b(est|estimated|derived|same as|inferred|approx)\b/.test(s)) return false;
        if (/\+\s*(frame|air frame|t4|ladder|windbrace|spotlight)/.test(s)) return false;
        // Trusted sources, manufacturer's own site / PDF, or a reputable
        // third-party dealer that publishes the full datasheet.
        if (s.startsWith('official:')) return true;
        if (s.startsWith('roevisual')) return true;          // roevisual.com (ROE)
        if (s.startsWith('absen ')) return true;             // absen JP / VN spec PDFs
        if (s.startsWith('ledwallcentral')) return true;     // dealer with full datasheets
        if (s.startsWith('xled.pro')) return true;           // dealer datasheet
        if (s.includes('spec pdf')) return true;
        if (s.includes('-specification.pdf')) return true;
        if (s.includes('brochure')) return true;             // any "...brochure" reference
        if (s.includes('per brochure')) return true;
        return false;
    }

    _renderPanelCatalogList() {
        const listEl = document.getElementById('panel-catalog-list');
        const mfrSel = document.getElementById('panel-catalog-mfr');
        const searchEl = document.getElementById('panel-catalog-search');
        if (!listEl || !this._panelCatalogFlat) return;
        const q = (searchEl && searchEl.value || '').trim().toLowerCase();
        const mfrFilter = mfrSel && mfrSel.value || '';
        let rows = this._panelCatalogFlat;
        if (mfrFilter) rows = rows.filter(p => p._mfr === mfrFilter);
        if (q) rows = rows.filter(p => p._searchKey.indexOf(q) !== -1);
        // Cap render to keep DOM light
        const MAX = 300;
        const total = rows.length;
        rows = rows.slice(0, MAX);
        listEl.innerHTML = '';
        if (!total) {
            listEl.innerHTML = `<div style="padding: 12px; color: #888; font-size: 12px;">${_h('No panels match.')}</div>`;
            return;
        }
        rows.forEach(p => {
            const item = document.createElement('div');
            item.className = 'panel-catalog-row';
            item.dataset.mfr = p._mfr;
            item.dataset.name = p.name || '';
            item.style.cssText = 'padding: 8px 10px; border-bottom: 1px solid #222; cursor: pointer;';
            const specs = [];
            if (p.width_mm != null && p.height_mm != null) specs.push(`${p.width_mm}×${p.height_mm}mm`);
            if (p.pixels_w != null && p.pixels_h != null) specs.push(`${p.pixels_w}×${p.pixels_h}px`);
            // none for a panel with no weight (null, or 0 on a few entries)
            if (Number(p.weight_kg) > 0) specs.push(`${p.weight_kg}kg`);
            if (Number(p.watts_max) > 0) specs.push(this._panelWattsText(p));
            // Verified ⭐: panel specs were cross-checked against the manufacturer's
            // own published spec sheet/PDF (not just the aggregated catalog).
            const verified = this._isPanelVerified(p);
            const star = verified ? `<span title="${_h('Verified against {source}', { source: p.source || '' })}" style="color:#f5c842; margin-right:4px;">⭐</span>` : '';
            const isFav = this._isCatalogFavorited(p._mfr, p.name);
            // Layout: text on the left, heart pinned on the right.
            item.style.cssText = 'padding: 8px 10px; border-bottom: 1px solid #222; cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: 8px;';
            const textCol = document.createElement('div');
            textCol.style.cssText = 'flex: 1; min-width: 0;';
            textCol.innerHTML = `<div style="color:#fff; font-size:12px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${star}<span style="color:#8ab4f8;">${this.escapeHtml(p._mfr.replace(/_/g, ' '))}</span> · ${this.escapeHtml(p.name || '')}</div><div style="color:#888; font-size:11px;">${specs.join(' · ')}</div>`;
            item.appendChild(textCol);
            const heartBtn = document.createElement('button');
            heartBtn.className = 'btn';
            heartBtn.innerHTML = isFav ? '♥' : '♡';
            heartBtn.title = isFav ? _t('Remove from favorites') : _t('Add to favorites');
            heartBtn.style.cssText = `background: transparent; color: ${isFav ? '#e25555' : '#888'}; font-size: 14px; padding: 2px 8px; border: 1px solid #333;`;
            heartBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this._toggleCatalogFavorite(p);
                this._renderPanelCatalogList();
                this._renderPresetPickerLeftColumn();
            });
            item.appendChild(heartBtn);
            item.addEventListener('click', () => {
                this._pickerSelection = { type: 'panel', key: p._mfr + '|' + p.name, panel: p, label: `${p._mfr.replace(/_/g,' ')} ${p.name}` };
                this._highlightPickerSelection();
                this._updatePickerSummary();
            });
            listEl.appendChild(item);
        });
        if (total > MAX) {
            const more = document.createElement('div');
            more.style.cssText = 'padding: 8px 10px; color: #888; font-size: 11px; text-align: center; background: #1d1d1d;';
            more.textContent = _t('Showing first {n} of {total}. Refine search or pick a manufacturer.', { n: MAX, total: total.toLocaleString('en-US') });
            listEl.appendChild(more);
        }
        this._highlightPickerSelection();
    }

    _highlightPickerSelection() {
        const sel = this._pickerSelection || {};
        document.querySelectorAll('#preset-picker-list .preset-picker-row').forEach(el => {
            const kind = el.dataset.kind;
            let match = false;
            if (kind === 'favorite') {
                match = sel.type === 'panel' && el.dataset.key === sel.key;
            } else {
                match = sel.type === 'preset' && el.dataset.key === sel.key;
            }
            el.style.background = match ? '#2d4a7a' : 'transparent';
        });
        document.querySelectorAll('#panel-catalog-list .panel-catalog-row').forEach(el => {
            const key = el.dataset.mfr + '|' + el.dataset.name;
            el.style.background = (sel.type === 'panel' && key === sel.key) ? '#2d4a7a' : 'transparent';
        });
    }

    _updatePickerSummary() {
        const summary = document.getElementById('preset-picker-summary');
        if (!summary) return;
        const sel = this._pickerSelection || {};
        summary.dataset.copies = '';
        if (sel.type === 'panel' && sel.panel) {
            // The panel a pick makes (a favorite's snapshot read through
            // the library), named and measured as the screen will be.
            const p = this._shownFavoritePanel(sel.panel);
            const parts = [];
            if (p.width_mm != null) parts.push(`${p.width_mm}×${p.height_mm}mm`);
            if (p.pixels_w != null) parts.push(`${p.pixels_w}×${p.pixels_h}px`);
            if (Number(p.weight_kg) > 0) parts.push(`${p.weight_kg}kg`);
            if (Number(p.watts_max) > 0) parts.push(this._panelWattsText(p));
            summary.textContent = _t('Panel: {name}, {figures}', { name: this._catalogModelLabel(p._mfr, p), figures: parts.join(' · ') });
        } else if (sel.type === 'preset' && sel.key && sel.key !== '__default__') {
            summary.textContent = _t('Preset: {name}', { name: sel.label || sel.key });
        } else if (sel.type === 'preset' && sel.key === '__default__' && this._lastScreenLayer()) {
            // Nothing picked: the last screen's panel, by name where it
            // has one ("Screen3's panel (ROE Black Pearl BP2V2)").
            const last = this._lastScreenLayer();
            summary.dataset.copies = 'last';
            summary.textContent = _t("Nothing selected, will use {name}'s panel ({panel}).",
                { name: last.name || _t('the last screen'), panel: this._lastScreenPanelText(last) });
        } else {
            summary.textContent = _t('Nothing selected. Pick a panel or a preset.');
        }
        // The confirm button waits for something it can make.
        const confirmBtn = document.getElementById('preset-picker-add');
        if (confirmBtn) confirmBtn.disabled = !this._pickerSelectionUsable();
    }

    // Can the confirm button act on the selection? A panel or a saved
    // preset always; the "nothing selected" row only while it is offered
    // (add mode, with a screen to copy).
    _pickerSelectionUsable() {
        const sel = this._pickerSelection || {};
        if (sel.type === 'panel') return !!sel.panel;
        if (sel.type !== 'preset' || !sel.key) return false;
        return sel.key !== '__default__' || this._pickerHasDefaultRow();
    }

    // Is the "nothing selected" row offered? Add mode only, and only with
    // a screen whose panel it would copy.
    _pickerHasDefaultRow() {
        return (this._pickerMode || 'add') === 'add' && !!this._lastScreenLayer();
    }

    // The modal's heading, its one-line brief and the confirm button, by
    // mode ('add', 'replace', 'startup'). `replaceTitle` heads replace
    // mode; the add-mode brief is the markup index.html ships, kept on the
    // element the first time through so another mode never loses it.
    _setPickerChrome(mode, replaceTitle) {
        const title = document.getElementById('preset-picker-title');
        const brief = document.getElementById('preset-picker-subtitle');
        const confirmBtn = document.getElementById('preset-picker-add');
        if (brief && brief._addModeHtml === undefined) brief._addModeHtml = brief.innerHTML;
        if (mode === 'replace') {
            if (title) title.textContent = replaceTitle || _t('Change cabinet');
            if (brief) brief.textContent = _t('Only the cabinet changes: pixels, millimeters, weight, watts. Columns, rows, position, ports and circuits stay.');
            if (confirmBtn) confirmBtn.textContent = _t('Change');
        } else if (mode === 'startup') {
            if (title) title.textContent = _t('Choose a panel');
            // From the start page, Cancel goes back to it (cancelPresetPicker).
            const cancelSays = this._pickerFromStartPage
                ? _t('Cancel goes back to the start page.') : _t('Cancel starts with no screens.');
            if (brief) brief.textContent = `${_t("Pick the panel for this project's first screen, from your presets or the panel catalog.")} ${cancelSays}`;
            if (confirmBtn) confirmBtn.textContent = _t('Use Panel');
        } else {
            if (title) title.textContent = _t('Add Screen');
            if (brief) brief.innerHTML = brief._addModeHtml;
            if (confirmBtn) confirmBtn.textContent = _t('Add Screen');
        }
    }

    // ── The last screen's panel (1.6.0) ──
    //
    // Add Screen with nothing picked makes a screen of the last screen's
    // panel: its cabinet pixels, millimeters, weight (with its unit),
    // watts and the saved panel model, the way a pick of that panel
    // would. Columns and rows come from Preferences, as for any pick.
    // "Last" is the last screen in the layer list on the active canvas
    // (where the new screen lands), else the last screen in the project.
    _lastScreenLayer() {
        const layers = ((this.project && this.project.layers) || [])
            .filter(l => l && (l.type || 'screen') === 'screen');
        if (layers.length === 0) return null;
        const active = this.project.active_canvas_id;
        const here = active ? layers.filter(l => l.canvas_id === active) : [];
        return (here.length ? here : layers)[(here.length ? here : layers).length - 1];
    }

    // The last screen's panel as addLayer's preset-shaped data; null with
    // no screen in the project.
    _lastScreenPanelData() {
        const src = this._lastScreenLayer();
        if (!src) return null;
        const prefs = this.getPreferences() || {};
        const data = {
            columns: prefs.columns,
            rows: prefs.rows,
            _presetName: `${src.name || 'last screen'}'s panel`,
        };
        ['cabinet_width', 'cabinet_height', 'panel_width_mm', 'panel_height_mm'].forEach(k => {
            if (src[k] != null && src[k] !== '') data[k] = src[k];
        });
        // The same panel's power, or none where it has none (owner,
        // 2026-11-16: "panels with no power have no power"): never the
        // Preferences' watts in its place.
        data.panelWatts = this.hasPanelPower(src) ? src.panelWatts : null;
        // and its average, or none (owner, 2026-12-01)
        data.panelWattsAvg = data.panelWatts != null && this.panelWattsAvgOf(src) > 0
            ? this.panelWattsAvgOf(src) : null;
        // and its idle watts, typed for that panel, or none (owner, 2026-12-25)
        data.panelWattsIdle = data.panelWatts != null && parseFloat(src.panelWattsIdle) > 0
            ? parseFloat(src.panelWattsIdle) : null;
        // Its weight the same way: none where it has none (owner,
        // 2026-11-16: "no weight means no weight"), never the server's
        // 20 kg or the screen beside it.
        data.panel_weight = this.hasPanelWeight(src) ? this.panelWeightValue(src) : null;
        data.weight_unit = src.weight_unit || 'kg';
        data.panelModelId = src.panelModelId || null;
        data.panelModelName = src.panelModelName || null;
        data.panelModelHalves = src.panelModelHalves && typeof src.panelModelHalves === 'object'
            ? { height: src.panelModelHalves.height || null, width: src.panelModelHalves.width || null } : null;
        return data;
    }

    // The last screen's panel in a few words: its saved name, else its
    // pixels (never a name guessed from its figures).
    _lastScreenPanelText(layer) {
        const l = layer || this._lastScreenLayer();
        if (!l) return '';
        const named = String(l.panelModelName || '').trim();
        if (named) return named;
        return `${l.cabinet_width}×${l.cabinet_height}px`;
    }

    // Change cabinet…: the picker in replace mode over these layers. Only
    // screen layers take a cabinet; an image or text layer in the list is
    // skipped, and with none left nothing opens.
    openChangeCabinet(layers) {
        const screens = (layers || []).filter(l => l && (l.type || 'screen') === 'screen');
        if (screens.length === 0) return;
        // Only locked screens: nothing could change, so the picker does not
        // open and the error says why.
        if (screens.every(l => this._layerLocked(l))) {
            this._showLockedError(screens);
            return;
        }
        const title = screens.length === 1
            ? _t('Change cabinet for {name}', { name: screens[0].name })
            : _t('Change cabinet for {n} screens', { n: screens.length });
        this.openPresetPicker({ mode: 'replace', layerIds: screens.map(l => l.id), title });
    }

    // ── The startup panel pick (1.6.0) ──
    //
    // Owner, 2026-11-02: "on start-up, we open up the panel library and
    // choose a panel from the dropdown. The name of the tile that we use
    // in each screen should be the name of the tile that is chosen by
    // default." Every launch is a fresh project (the app never reopens a
    // show at boot), and File > New makes one too; both come here once the
    // project has loaded. Opening a saved show never does: a loaded show
    // is not pristine.
    //
    // The order at launch: the first-run guide, then the What's New
    // window (it already waits for the guide, whatsnew.js whenTourClear),
    // then this picker. The guide works on a scratch show and hands the
    // pristine project back, and it closes any picker it finds open
    // (closeTransients), so the picker waits until neither is up or on its
    // way (_launchUiBusy) and opens on the project as the person left it.
    // It never opens over another dialog.
    //
    // Automated browsers (navigator.webdriver) never see it, the same rule
    // the guide and the What's New window keep, so a test boots to the
    // familiar Screen1; a test of this picker sets
    // window.__lrdStartupPicker = true before the page loads.
    //
    // Since 1.6.0 (owner, 2026-11-03) a launch opens the start page
    // instead (app-start-page.js: New project, Open file…, Recent), at the
    // same moment and over the same startup screen; its New opens this
    // picker, and the picker's Cancel goes back to it. File > New still
    // opens the picker directly. A test of the start page sets
    // window.__lrdStartPage = true; with only __lrdStartupPicker set, a
    // launch opens the picker as before.
    //
    // The start page shows on EVERY launch (QA round 3, 2026-11-03), not
    // only over the pristine startup project: a relaunch after quitting in
    // the middle of a guide puts the person's own project back (the
    // guide's stash, quickstart.js recoverStash), and that project is not
    // the pristine one when the guide was started over a show. It showed
    // no start page. Over such a project the page's X keeps it, and New
    // is File > New (startPageNew), which asks about unsaved changes. The
    // picker alone still opens only over the pristine startup project.
    //
    // A reload is not a launch (owner, 2026-11-04): a reload of the page
    // in the same browser tab comes back on the tab the person was on and
    // calls this only when the start page (or the picker) was still
    // waiting for a choice as the page went, with the reason it had then
    // (app-start-page.js resumeOrLaunch). A launch opens a new browser
    // tab and still comes here every time.
    //
    // Only the app's first page after the server starts is a launch
    // (owner, 2026-11-09: "Treated like a live service once it is already
    // running."). Another tab, browser or device joins the show as it
    // stands: 'launch' asks nothing there (app-start-page.js
    // _claimLaunchPage). File > New ('new') still opens the picker on any
    // page.
    //
    // ...except over the stand-in screen (owner, 2026-11-17): while the
    // project is still the one a launch or a File > New made, a page that
    // joins (another tab, a tablet), or any page that finds it there after
    // another page's change (_standInWatch), gets the start page too
    // ('join'), so nobody edits the stand-in into a real screen. Once a
    // real project exists a joining page asks nothing, as before.
    maybeOpenStartupPicker(reason) {
        if (reason === 'launch' && this._launchRole !== 'launch') {
            if (this._launchRole === undefined && !this._launchClaim) return false;
            if (this._launchRole !== undefined) return this.maybeOpenStartupPicker('join');
            // The server has not answered yet: ask again when it has. A
            // reload meanwhile counts it as still to come.
            this._startupWaiting = 'launch';
            const token = this._startupPickerToken = (this._startupPickerToken || 0) + 1;
            this._launchClaim.then(() => {
                if (token !== this._startupPickerToken) return;
                this._startupWaiting = null;
                this.maybeOpenStartupPicker('launch');
            });
            return true;
        }
        const join = reason === 'join';
        const startPage = (reason === 'launch' || join) && typeof this._startPageAllowed === 'function'
            && this._startPageAllowed();
        // A joining page: only a browser that shows the start page, and
        // only over the stand-in, with nothing of its own asking already.
        // A guide here or on another page holds the show meanwhile.
        if (join && (!startPage || !this._isPristineStartupProject() || this.startupQuestionOpen()
                || this._startupWaiting
                || (typeof this._guideHoldsWindow === 'function' && this._guideHoldsWindow())
                || (typeof this._guideRunningElsewhere === 'function' && this._guideRunningElsewhere()))) return false;
        // File > New made while the start page stood: the picker takes over.
        if (!startPage && typeof this.closeStartPage === 'function') this.closeStartPage();
        if (!startPage && typeof navigator !== 'undefined' && navigator.webdriver
                && window.__lrdStartupPicker !== true) return false;
        if (!startPage && !this._isPristineStartupProject()) return false;
        const token = this._startupPickerToken = (this._startupPickerToken || 0) + 1;
        // Still to show, for a reload made while it waits (app-start-page
        // _launchChoicePending).
        this._startupWaiting = reason === 'new' ? 'new' : 'launch';
        let idle = 0;
        const tick = () => {
            if (token !== this._startupPickerToken) return;
            // Busy: a guide, the What's New window or another dialog is
            // up or on its way; ask again shortly. Two quiet looks in a
            // row, so the hand-off from What's New to its Show me guide
            // is not taken for a gap.
            if (this._launchUiBusy()) idle = 0;
            else idle += 1;
            if (idle < 2) { setTimeout(tick, 300); return; }
            this._startupWaiting = null;
            const pristine = this._isPristineStartupProject();
            // the stand-in went meanwhile: a joining page has nothing to ask
            if (join && (!pristine || this.startupQuestionOpen())) return;
            if (startPage) {
                // Over the startup screen, or over whatever the launch
                // brought back (no startup screen to replace then).
                this._startupTargetId = pristine ? this.project.layers[0].id : null;
                this.openStartPage(reason);
                return;
            }
            // The project moved on meanwhile (a show opened, a screen
            // added): no picker.
            if (!pristine) return;
            this._startupTargetId = this.project.layers[0].id;
            sendClientLog('startup_picker_open', { reason: reason || null, layerId: this._startupTargetId });
            this.openPresetPicker({ mode: 'startup' });
        };
        tick();
        return true;
    }

    // The fresh project a launch or File > New makes: untouched on both
    // sides, one startup screen (see shouldApplyStartupPreferences).
    _isPristineStartupProject() {
        const p = this.project;
        if (!p || p.is_pristine !== true || p.name !== 'Untitled Project') return false;
        if (!Array.isArray(p.layers) || p.layers.length !== 1) return false;
        if ((p.layers[0].type || 'screen') !== 'screen') return false;
        return !(typeof this.startupScreenWasEdited === 'function' && this.startupScreenWasEdited());
    }

    // Is something else holding the window at launch? The guide (running,
    // or about to auto-show), the What's New window (about to decide or
    // open), or any dialog standing open.
    _launchUiBusy() {
        const q = window.QuickStart;
        if (q) {
            try {
                const st = typeof q.state === 'function' ? q.state() : null;
                if (st && (st.visible || st.running)) return true;
            } catch (_) { /* no guide state: not busy on its account */ }
            if (typeof q.autoPending === 'function' && q.autoPending()) return true;
        }
        const wn = window.WhatsNew;
        if (wn && typeof wn.autoPending === 'function' && wn.autoPending()) return true;
        const catcher = document.getElementById('qs-catch');
        if (catcher && catcher.style.display && catcher.style.display !== 'none') return true;
        return [...document.querySelectorAll('.modal')].some(m =>
            m.id !== 'preset-picker-modal' && m.style.display && m.style.display !== 'none');
    }

    // Is the startup screen the picker was opened over still the whole,
    // untouched project?
    _startupScreenStands(id) {
        return id != null && this._isPristineStartupProject() && this.project.layers[0].id === id;
    }

    // Take the startup screen out, on the server and here. Resolves true
    // when it went. The project it leaves stays pristine on the server
    // (`keep_pristine`, routes_layers delete_layer): it is still the one
    // the launch made, and a launch over it opens like any launch, with a
    // startup screen the start page's X takes out again. A reload of the
    // tab takes that startup screen out by itself and shows no start page
    // (app-start-page.js resumeOrLaunch).
    //
    // `startup=1`: only one page's take can find the stand-in (owner,
    // 2026-11-17). Two pages answering at the same moment: the server's
    // second take finds the project moved on and refuses it (409,
    // `startupTaken`), and this rejects with `startupTaken` set, nothing
    // changed here; _startupTakenElsewhere shows the first answer's project.
    _dropStartupScreen(id) {
        const settled = typeof this._layerSavesSettled === 'function'
            ? this._layerSavesSettled() : Promise.resolve();
        // The launch's question is answered first, so a page that loads
        // once the screen is gone finds the project as this page leaves it
        // (app.index adds no startup screen after that).
        const answered = typeof this._settleLaunch === 'function'
            ? this._settleLaunch('startup_screen_replaced') : Promise.resolve();
        return Promise.all([settled, answered]).then(() => fetch(`/api/layer/${id}?keep_pristine=1&startup=1`, { method: 'DELETE' })).then(res => {
            if (res.status === 409) {
                return res.json().catch(() => null).then((body) => {
                    const err = new Error(`DELETE /api/layer/${id} answered 409`);
                    err.startupTaken = !!(body && body.startupTaken === true);
                    throw err;
                });
            }
            if (!res.ok) throw new Error(`DELETE /api/layer/${id} answered ${res.status}`);
            return res.json();
        }).then((answer) => {
            this.project.layers = (this.project.layers || []).filter(l => l.id !== id);
            // This copy follows the server's flag.
            this.project.is_pristine = !!(answer && answer.is_pristine === true);
            if (this.currentLayer && this.currentLayer.id === id) this.currentLayer = null;
            if (this.selectedLayerIds) this.selectedLayerIds = new Set([...this.selectedLayerIds].filter(x => x !== id));
            return true;
        });
    }

    // A pick: the startup screen is replaced by a Screen1 of the picked
    // panel or preset (addLayer: a library panel's figures and model, or
    // the preset's whole screen), and the history starts from there, so
    // Undo never brings the placeholder back.
    _startWithPanel(data) {
        const id = this._startupTargetId;
        this._startupTargetId = null;
        if (!this._startupScreenStands(id)) {
            sendClientLog('startup_picker_stale', { action: 'pick', layerId: id == null ? null : id });
            return Promise.resolve(false);
        }
        return this._dropStartupScreen(id).then(() => this.addLayer(data)).then(() => {
            this.resetHistory('Initial State');
            const made = this.currentLayer;
            sendClientLog('startup_panel_picked', {
                preset: (data && data._presetName) || null,
                layerId: made ? made.id : null,
                panelModelName: made ? (made.panelModelName || null) : null,
            });
            return true;
        }).catch(error => {
            if (error && error.startupTaken) return this._startupTakenElsewhere('pick');
            sendClientLog('startup_panel_pick_failed', { error: String(error && error.message || error) });
            if (typeof this._toast === 'function') {
                this._toast(_t('The first screen was not made. Use Add Screen to make it.'), true);
            }
            return false;
        });
    }

    // Cancel: the startup screen goes and the project is left empty;
    // Add Screen makes the first screen when the person is ready.
    _startEmpty() {
        const id = this._startupTargetId;
        this._startupTargetId = null;
        if (!this._startupScreenStands(id)) {
            sendClientLog('startup_picker_stale', { action: 'cancel', layerId: id == null ? null : id });
            return Promise.resolve(false);
        }
        return this._dropStartupScreen(id).then(() => {
            this.currentLayer = null;
            this.selectedLayerIds = new Set();
            this.updateUI();
            if (typeof this.loadLayerToInputs === 'function') this.loadLayerToInputs();
            if (window.canvasRenderer) window.canvasRenderer.render();
            this.resetHistory('Initial State');
            sendClientLog('startup_picker_cancelled', { layerId: id });
            return true;
        }).catch(error => {
            if (error && error.startupTaken) return this._startupTakenElsewhere('cancel');
            sendClientLog('startup_picker_cancel_failed', { error: String(error && error.message || error) });
            return false;
        });
    }

    // Another page answered the start page at the same moment as this one,
    // and its answer reached the server first (_dropStartupScreen): this
    // page's pick (or X, or Cancel) is let go, nothing of it was written,
    // and the page shows the project as the server holds it, the project
    // the first answer made (owner, 2026-11-17). Never a second screen of
    // this page's pick beside it. Resolves false.
    _startupTakenElsewhere(action) {
        sendClientLog('startup_answered_elsewhere_refused', { action: action || null });
        this._startupPickerToken = (this._startupPickerToken || 0) + 1;
        this._startupWaiting = null;
        this._startupTargetId = null;
        if (typeof this.closeStartPage === 'function') this.closeStartPage();
        if (this._pickerMode === 'startup') {
            this._pickerFromStartPage = false;
            this.closePresetPicker();
        }
        if (typeof this._toast === 'function') {
            this._toast(_t('The project was just started on another device.'), false, 5000);
        }
        return fetch('/api/project').then(res => {
            const rev = Number(res.headers.get('X-Project-Rev'));
            const unsaved = res.headers.get('X-Project-Unsaved') === '1';
            return res.json().then(p => ({ p, rev, unsaved }));
        }).then(({ p, rev, unsaved }) => {
            // Taken in as another page's replace of the show (a show of its
            // own, its own history); one this page already holds, the first
            // answer's own news having landed meanwhile, is let go there.
            const mark = { reason: 'startup_taken', client: '', token: null, unsaved };
            if (Number.isFinite(rev)) mark.rev = rev;
            this._onProjectReplaced(p, mark);
            return false;
        }).catch((err) => {
            sendClientLog('startup_answered_elsewhere_reread_failed', { error: String(err && err.message || err) });
            return false;
        });
    }

    closePresetPicker() {
        const modal = document.getElementById('preset-picker-modal');
        if (modal) modal.style.display = 'none';
    }

    // Cancel and a click on the backdrop. The startup picker's Cancel
    // leaves the project empty (the owner's ruling, 2026-11-02): the
    // startup screen goes, and Add Screen makes the first one later.
    //
    // Opened from the start page's New (1.6.0), Cancel goes back to the
    // start page instead, the startup screen still standing under it.
    cancelPresetPicker() {
        const startup = this._pickerMode === 'startup';
        const back = startup && this._pickerFromStartPage === true;
        this._pickerFromStartPage = false;
        this.closePresetPicker();
        if (back && this._startupScreenStands(this._startupTargetId)) {
            sendClientLog('startup_picker_back_to_start_page', { layerId: this._startupTargetId });
            this.openStartPage('picker_cancel');
            return;
        }
        if (startup) this._startEmpty();
    }

    confirmPresetPicker() {
        // Nothing the button can make (it is disabled then): stay open.
        if (!this._pickerSelectionUsable()) return;
        const sel = this._pickerSelection;
        const replace = this._pickerMode === 'replace';
        const startup = this._pickerMode === 'startup';
        const targetIds = this._pickerTargetIds || [];
        this.closePresetPicker();
        // Where the pick lands: a new screen, the cabinet of the targets,
        // or the first screen of a new project.
        const deliver = (data) => {
            if (replace) this.changeCabinetForLayers(targetIds, data);
            else if (startup) this._startWithPanel(data);
            else this.addLayer(data);
        };
        if (sel.type === 'panel' && sel.panel) {
            // The pick reads the library as it is NOW: a favorite is a
            // snapshot taken when it was hearted, and the library may have
            // corrected the model's figures or renamed it since.
            const pick = () => deliver(this._pickedPanelPresetData(sel.panel));
            if (this._panelCatalog || typeof this._ensurePanelCatalogData !== 'function') pick();
            else this._ensurePanelCatalogData().then(pick, pick);
            return;
        }
        if (sel.type === 'preset') {
            if (sel.key === '__default__') {
                // Offered in add mode only: the last screen's panel.
                deliver(this._lastScreenPanelData());
                return;
            }
            this.fetchPreset(sel.key).then(resp => {
                const data = resp && resp.data && typeof resp.data === 'object' ? resp.data : null;
                // A preset holding no screen is a preset that did not load:
                // a screen is never made of nothing (the server's stand-in
                // panel, owner 2026-11-17).
                if (!data) return Promise.reject({ error: _t('it holds no screen') });
                // A preset saved with no weight or no watts at all (a very
                // old one, or one edited by hand) is a panel with no such
                // figure (owner, 2026-11-17): the screen it makes, or
                // changes, has none, never the server's 20 kg, the
                // Preferences' watts or the old panel's.
                if (!Object.prototype.hasOwnProperty.call(data, 'panel_weight')) data.panel_weight = null;
                if (!Object.prototype.hasOwnProperty.call(data, 'panelWatts')) data.panelWatts = null;
                // nor an average one (owner, 2026-12-01)
                if (!Object.prototype.hasOwnProperty.call(data, 'panelWattsAvg')) data.panelWattsAvg = null;
                // nor an idle one, unless the show holds one for the same panel
                if (!(Number(data.panelWattsIdle) > 0)) {
                    data.panelWattsIdle = Number(data.panelWatts) > 0 ? this._showIdleWattsFor(data) : null;
                }
                data._presetName = sel.key;
                deliver(data);
            }).catch(err => {
                this._toast(_t('The preset did not load: {why}', { why: _tError(err, _t('unknown error')) }), true, 6000);
                // Add Screen still makes a screen, of the last screen's
                // panel, and with no screen to copy the picker asks again
                // (addLayer); an existing screen is left exactly as it
                // was, and the startup picker asks again.
                if (startup) this.openPresetPicker({ mode: 'startup', fromStartPage: this._pickerFromStartPage === true });
                else if (!replace) this.addLayer();
            });
        }
    }

    // The cabinet figures in preset-shaped data - a catalog panel through
    // _panelToPresetData or a saved preset file - and nothing else. A saved preset carries the whole layer (columns,
    // rows, colors, ports, circuits); this is the allow-list that keeps
    // all of that off a Change cabinet.
    _cabinetFieldsFrom(data) {
        const out = {};
        ['cabinet_width', 'cabinet_height', 'panel_width_mm', 'panel_height_mm',
         'panel_weight', 'panelWatts', 'panelWattsAvg', 'panelWattsIdle'].forEach(k => {
            if (data[k] == null || data[k] === '') return;
            const n = Number(data[k]);
            if (Number.isFinite(n)) out[k] = n;
        });
        // A pick that says its panel has no power (a library panel with
        // none published, or a preset saved from such a screen) leaves the
        // screen with none: the old cabinet's watts never stay behind.
        // A saved preset that does not mention them at all says the same
        // (confirmPresetPicker fills in the null, owner 2026-11-17).
        if (Object.prototype.hasOwnProperty.call(data, 'panelWatts') && !(Number(data.panelWatts) > 0)) {
            out.panelWatts = null;
        }
        // The average watts the same way (owner, 2026-12-01): a pick with
        // none, or with no power at all, leaves none.
        if (!(Number(data.panelWattsAvg) > 0) || out.panelWatts === null) out.panelWattsAvg = null;
        // Idle power per panel (owner, 2026-12-25): the pick's own figure, else
        // the one this show already holds for the same panel (it is the
        // panel's), else none - never a guess.
        if (!(Number(data.panelWattsIdle) > 0)) out.panelWattsIdle = this._showIdleWattsFor(data);
        if (out.panelWatts === null) out.panelWattsIdle = null;
        // The weight the same way (owner, 2026-11-16: "no weight means no
        // weight"): a pick that says its panel has none leaves none, never
        // the old cabinet's.
        if (Object.prototype.hasOwnProperty.call(data, 'panel_weight') && data.panel_weight !== undefined
                && !(Number(data.panel_weight) > 0)) {
            out.panel_weight = null;
        }
        if (data.weight_unit) out.weight_unit = data.weight_unit;
        // The panel the pick names (a library model, or a preset saved from
        // a screen that had one) - and none for a pick that names none, so
        // the screen never keeps the old cabinet's name.
        out.panelModelId = data.panelModelId || null;
        out.panelModelName = data.panelModelName || null;
        out.panelModelHalves = data.panelModelHalves && typeof data.panelModelHalves === 'object'
            ? { height: data.panelModelHalves.height || null, width: data.panelModelHalves.width || null } : null;
        return out;
    }

    // Change cabinet…, the write. Every named screen gets ONLY the cabinet
    // figures from `data` (_cabinetFieldsFrom); columns, rows, position,
    // name, rotation, beach, group, ports, circuits, custom paths, labels
    // and colors are untouched. A grouped screen changes alone - per-
    // cabinet figures never travel between members (app-screen-groups.js
    // GROUP_SHARED_LAYER_FIELDS leaves them out, and nothing here
    // propagates). A screen sized by wall dimensions re-derives its
    // columns and rows from the new cabinet, the way a hand edit of the
    // cabinet fields does (updateLayerFromInputs -> computeTilesForWall).
    // One PUT batch and one 'Change Cabinet' history entry for the lot,
    // the shape updateLayerFromInputs gives a multi-select edit; the
    // server rebuilds the panels on the cabinet change and the echo lands
    // them, so the Screen Info panel, the totals and the canvas all follow.
    changeCabinetForLayers(layerIds, data) {
        if (!this.project || !this.project.layers || !data) return;
        let targets = (layerIds || [])
            .map(id => this.project.layers.find(l => l.id === id))
            .filter(l => l && (l.type || 'screen') === 'screen');
        if (targets.length === 0) return;
        const fields = this._cabinetFieldsFrom(data);
        const MODEL = ['panelModelId', 'panelModelName', 'panelModelHalves'];
        if (!Object.keys(fields).some(k => !MODEL.includes(k))) return;
        // A locked screen keeps its cabinet (the owner's ruling,
        // 2026-10-16): the unlocked ones change, and a locked one is named
        // only when the pick would really change it - one that already has
        // this cabinet changes nothing and says nothing.
        const differs = (a, b) => ((a && typeof a === 'object') || (b && typeof b === 'object')
            ? JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)
            : String(a ?? '') !== String(b ?? ''));
        const changes = (l) => Object.keys(fields).some(k => differs(l[k], fields[k]));
        this._showLockedError(targets.filter(l => this._layerLocked(l) && changes(l)));
        targets = targets.filter(l => !this._layerLocked(l));
        if (targets.length === 0) return;
        targets.forEach(layer => {
            Object.keys(fields).forEach(k => { layer[k] = fields[k]; });
            if (layer.sizeByDimensions) {
                const fit = this.computeTilesForWall(layer);
                if (fit.columns !== null) layer.columns = fit.columns;
                if (fit.rows !== null) layer.rows = fit.rows;
            }
            // A panel preset's curve lock positions (app-curve.js): the show
            // takes them for this panel when it has none of its own.
            if (Array.isArray(data.curveLocks) && typeof this._curveAdoptPresetLocks === 'function') {
                this._curveAdoptPresetLocks(layer, data.curveLocks);
            }
        });
        sendClientLog('change_cabinet', {
            layers: targets.map(l => ({ id: l.id, name: l.name })),
            fields,
            preset: data._presetName || null
        });
        // the browser's own copy of the startup show's screen carries the
        // weight and watts too (loadClientSideProperties): kept in step, or
        // a reload brought the old cabinet's figures back
        if (typeof this.saveClientSideProperties === 'function') this.saveClientSideProperties();
        this.updateLayers(targets);
        this.saveState('Change Cabinet');
        this.loadLayerToInputs();
        this.renderLayers();
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    // A picked panel (a library row or a favorite's snapshot) as the
    // loaded library lists it today: { ...model, _mfr }, looked up by
    // manufacturer and name, then through PANEL_CATALOG_RENAMES for a model
    // the library has renamed. Null where the library has no such model
    // (or is not loaded).
    _libraryPanelFor(panel) {
        if (!panel || !this._panelCatalog) return null;
        const find = (mfr, name) => {
            const F = (this._panelCatalog[mfr] || []).find(p => p && p.name === name);
            return F ? { ...F, _mfr: mfr } : null;
        };
        const mfr = String(panel._mfr || panel.manufacturer || '');
        const name = String(panel.name || '');
        const own = find(mfr, name);
        if (own) return own;
        const renamed = PANEL_CATALOG_RENAMES[this._favoriteKey(mfr, name)];
        if (!renamed) return null;
        const cut = renamed.indexOf('|');
        return find(renamed.slice(0, cut), renamed.slice(cut + 1));
    }

    // A panel as the picker shows it: the library's model today where it
    // has one (_libraryPanelFor, renames included), else the panel as
    // given, so a favorite's row and the summary show what a pick makes.
    _shownFavoritePanel(panel) {
        const lib = this._libraryPanelFor(panel);
        if (lib) return lib;
        return { ...(panel || {}), _mfr: String((panel && (panel._mfr || panel.manufacturer)) || '') };
    }

    // What a panel pick hands addLayer / changeCabinetForLayers: the
    // library's current figures and model where it still lists the panel;
    // otherwise the snapshot's figures under its name, with NO model id
    // and no halves, so the screen never names a library model the
    // library does not have.
    _pickedPanelPresetData(panel) {
        const lib = this._libraryPanelFor(panel);
        if (lib) return this._panelToPresetData(lib);
        const data = this._panelToPresetData(panel);
        data.panelModelId = null;
        data.panelModelHalves = null;
        return data;
    }

    // Convert a catalog panel into preset-shaped data that addLayer() consumes.
    // Grid (columns/rows) comes from Preferences; panel-specific fields override.
    _panelToPresetData(panel) {
        const prefs = this.getPreferences() || {};
        const weightUnit = prefs.weightUnit || 'kg';
        const weightKg = Number(panel.weight_kg);
        // A panel the library lists with no weight (weight_kg null, or 0
        // on a few older entries) gives the screen no weight (null): never
        // the server's 20 kg or the screen beside it (owner, 2026-11-16:
        // "no weight means no weight").
        const weight = weightKg > 0
            ? (weightUnit === 'lb' ? +(weightKg * 2.20462).toFixed(2) : weightKg)
            : null;
        const data = {
            columns: prefs.columns,
            rows: prefs.rows,
            cabinet_width: panel.pixels_w != null ? panel.pixels_w : undefined,
            cabinet_height: panel.pixels_h != null ? panel.pixels_h : undefined,
            panel_width_mm: panel.width_mm,
            panel_height_mm: panel.height_mm,
            panel_weight: weight,
            weight_unit: weightUnit,
            _presetName: `${(panel._mfr || panel.manufacturer || '').replace(/_/g, ' ')} ${panel.name}`.trim(),
            // the model itself, saved on the screen (catalogPanelModelFields)
            ...this.catalogPanelModelFields(panel)
        };
        // A panel the library lists with no power (watts_max null, or 0
        // on a few older entries) gives the screen no power: never the
        // Preferences' figure or the server's default in its place (owner,
        // 2026-11-16: "panels with no power have no power").
        data.panelWatts = Number(panel.watts_max) > 0 ? Number(panel.watts_max) : null;
        // Its average watts where the sheet gives one (watts_ave), else
        // none: the average totals and Plan circuits by average power read
        // it (owner, 2026-12-01).
        data.panelWattsAvg = data.panelWatts != null && Number(panel.watts_ave) > 0
            ? Number(panel.watts_ave) : null;
        // No library sheet gives idle watts, so a pick has none, unless this
        // show already holds one typed for the same panel (owner, 2026-12-25).
        data.panelWattsIdle = data.panelWatts != null ? this._showIdleWattsFor(data) : null;
        return data;
    }

    // ── Spec correction / new-panel submission ──
    // Opens a pre-filled GitHub issue so users can submit a PDF spec sheet,
    // a back-of-panel photo, just flag bad data, or request a brand-new
    // panel that's missing from the catalog. Zero-server: GitHub hosts the
    // upload (drag-drop into the issue comment), we read it on our normal
    // triage workflow, no API keys / S3 / email gateway needed.
    async openPanelSpecCorrection() {
        const sel = this._pickerSelection || {};
        const hasSelection = sel.type === 'panel' && sel.panel;

        // Branch: correction (existing panel) vs. new panel (missing one),
        // asked in the app's own dialog with a button for each (and Cancel).
        // If the user already selected a panel in the catalog, default to fix.
        let mode;
        if (hasSelection) {
            mode = 'fix';
        } else {
            mode = await this.appAsk({
                id: 'panel-correction-kind-modal',
                title: _t('Submit a correction'),
                message: _t('Which kind of correction?'),
                buttons: [
                    { label: _t('Fix specs on a panel'), value: 'fix', primary: true },
                    { label: _t('Add a missing panel'), value: 'add' },
                    { label: _t('Cancel'), value: null },
                ],
                cancel: null,
            });
            if (!mode) return;
        }

        let panelRef = '';
        let currentValues = '';
        if (hasSelection) {
            const p = sel.panel;
            panelRef = `${(p._mfr || p.manufacturer || '').replace(/_/g, ' ')} ${p.name}`.trim();
            const lines = [];
            if (p.width_mm != null) lines.push(`- Cabinet: ${p.width_mm} × ${p.height_mm} mm`);
            if (p.pixels_w != null) lines.push(`- Pixels: ${p.pixels_w} × ${p.pixels_h}`);
            if (p.weight_kg != null) lines.push(`- Weight: ${p.weight_kg} kg`);
            if (p.watts_max != null) lines.push(`- Max power: ${p.watts_max} W`);
            if (p.watts_ave != null) lines.push(`- Average power: ${p.watts_ave} W`);
            if (p.source) lines.push(`- Source: ${p.source}`);
            currentValues = lines.join('\n');
        } else {
            const ask = (mode === 'fix')
                ? `${_t('Which panel has bad specs? (e.g. "Absen JP8 Pro")')}\n\n${_t('Tip: select the panel in the catalog first to pre-fill this.')}`
                : _t('What panel is missing? Manufacturer + model name (e.g. "Absen NEW-X 1.5")');
            panelRef = (await this.appPrompt(ask, '', { id: 'panel-correction-name-modal', title: _t('Submit a correction') })) || '';
            if (!panelRef) return;
        }

        const notesPrompt = (mode === 'fix')
            ? [_t(`What's wrong with "{panel}"?`, { panel: panelRef }),
                _t("Describe the discrepancy. After you click OK we'll open a GitHub issue, drag any spec sheet PDF or a photo of the panel back into the comment box there to attach it.")].join('\n\n')
            : [_t('Tell us about "{panel}", paste any specs you have (cabinet mm, pixels, weight, max watts).', { panel: panelRef }),
                _t("After you click OK we'll open a GitHub issue, drag the official spec sheet PDF or a photo of the panel back into the comment box to attach it.")].join('\n\n');
        const notes = await this.appPrompt(notesPrompt, '', { id: 'panel-correction-notes-modal', title: _t('Submit a correction') });
        if (notes === null) return;  // canceled

        const versionEl = document.querySelector('h1 span');
        const appVersion = (versionEl && versionEl.textContent) || '';

        // (the issue itself is read by the people who keep the catalog, so
        // it stays in English)
        const bodyLines = (mode === 'fix') ? [
            `**Panel:** ${panelRef}`,
            '',
            '**Current catalog values:**',
            currentValues || '_(no panel selected, please paste the catalog values you saw)_',
            '',
            '**What\'s wrong:**',
            notes || '_(left blank)_',
            '',
            '**Spec sheet / photo:**',
            '⬆️ Drag a PDF or photo into this comment box to attach it.',
            '',
            '---',
            `App version: ${appVersion}`,
        ] : [
            `**Panel to add:** ${panelRef}`,
            '',
            '**Specs (best-guess from user):**',
            notes || '_(left blank)_',
            '',
            '**Spec sheet / photo:**',
            '⬆️ Drag the official spec sheet PDF or a photo of the panel back into this comment box to attach it.',
            '',
            '---',
            `App version: ${appVersion}`,
        ];
        const titlePrefix = (mode === 'fix') ? 'Spec correction' : 'Add panel';
        const label = (mode === 'fix') ? 'spec-correction' : 'add-panel';
        const params = new URLSearchParams({
            title: `${titlePrefix}: ${panelRef}`,
            labels: label,
            body: bodyLines.join('\n'),
        });
        const url = `https://github.com/kman1898/LED-Raster-Designer/issues/new?${params.toString()}`;
        // Make sure the user knows the GitHub tab is the actual submission,
        // we've had submissions get lost because the user filled out the
        // app-side prompts and assumed that was enough.
        const ok = await this.appConfirm(
            [_t('This opens GitHub in a new tab with your submission filled in.'),
             _t('You must be signed in to GitHub and click the green "Submit new issue" button there for it to reach us.'),
             _t('Continue?')].join('\n\n'),
            { id: 'panel-correction-open-modal', title: _t('Submit a correction'), okLabel: _t('Continue') }
        );
        if (!ok) return;
        window.open(url, '_blank', 'noopener');
    }

    // ── Save-as-Preset Modal ──
    openPresetSaveModal() {
        if (!this.currentLayer || (this.currentLayer.type || 'screen') !== 'screen') {
            this._toast(_t('Select a screen first to save as a preset.'), true);
            return;
        }
        const modal = document.getElementById('preset-save-modal');
        const nameInput = document.getElementById('preset-save-name');
        const warning = document.getElementById('preset-save-warning');
        const sublabel = document.getElementById('preset-save-sublabel');
        if (!modal || !nameInput) return;
        nameInput.value = this.currentLayer.name || '';
        warning.textContent = '';
        if (sublabel) sublabel.textContent = _t('Saving settings from "{name}".', { name: this.currentLayer.name || _t('current screen') });
        modal.style.display = 'block';
        // The screen's name is offered selected, so typing replaces it
        // (it appended to it, QA 1.6.0).
        setTimeout(() => { nameInput.focus(); nameInput.select(); }, 50);
        this._presetSaveExistingNames = null;
        this._renderPresetSaveExistingList([]);
        this.updatePresetSaveConfirmButton();
        this.fetchPresetList().then(list => {
            this._presetSaveExistingNames = list;
            this._renderPresetSaveExistingList(list);
            this.updatePresetSaveWarning();
            this.updatePresetSaveConfirmButton();
        });
    }

    _renderPresetSaveExistingList(names) {
        const section = document.getElementById('preset-save-existing-section');
        const list = document.getElementById('preset-save-existing-list');
        if (!section || !list) return;
        list.innerHTML = '';
        if (!Array.isArray(names) || names.length === 0) {
            section.style.display = 'none';
            return;
        }
        section.style.display = 'block';
        names.forEach(name => {
            const row = document.createElement('div');
            row.className = 'preset-save-existing-row';
            row.style.cssText = 'padding: 6px 8px; color: #ddd; font-size: 12px; cursor: pointer; border-radius: 3px;';
            row.textContent = name;
            row.title = _t('Click to overwrite "{name}"', { name });
            row.addEventListener('mouseenter', () => { row.style.background = '#2d4a7a'; });
            row.addEventListener('mouseleave', () => { row.style.background = 'transparent'; });
            row.addEventListener('click', () => {
                const nameInput = document.getElementById('preset-save-name');
                if (nameInput) {
                    nameInput.value = name;
                    nameInput.focus();
                    this.updatePresetSaveWarning();
                    this.updatePresetSaveConfirmButton();
                }
            });
            list.appendChild(row);
        });
    }

    updatePresetSaveConfirmButton() {
        const btn = document.getElementById('preset-save-confirm');
        const nameInput = document.getElementById('preset-save-name');
        if (!btn || !nameInput) return;
        const name = nameInput.value.trim();
        const existing = this._presetSaveExistingNames || [];
        if (name && existing.includes(name)) {
            btn.textContent = _t('Overwrite');
        } else {
            btn.textContent = _t('Save');
        }
    }

    closePresetSaveModal() {
        const modal = document.getElementById('preset-save-modal');
        if (modal) modal.style.display = 'none';
    }

    updatePresetSaveWarning() {
        const nameInput = document.getElementById('preset-save-name');
        const warning = document.getElementById('preset-save-warning');
        if (!nameInput || !warning) return;
        const name = nameInput.value.trim();
        if (!name) {
            warning.textContent = '';
            return;
        }
        const existing = this._presetSaveExistingNames || [];
        if (existing.includes(name)) {
            warning.textContent = `⚠ ${_t('A preset named "{name}" already exists. Saving will overwrite it.', { name })}`;
        } else {
            warning.textContent = '';
        }
    }

    async confirmPresetSave() {
        const nameInput = document.getElementById('preset-save-name');
        const warning = document.getElementById('preset-save-warning');
        if (!nameInput) return;
        const name = nameInput.value.trim();
        if (!name) {
            warning.textContent = _t('Please enter a name.');
            return;
        }
        const existing = this._presetSaveExistingNames || [];
        if (existing.includes(name)) {
            if (!(await this.appConfirm(_t('A preset named "{name}" already exists. Overwrite it?', { name }),
                { id: 'preset-overwrite-modal', title: _t('Save preset'), okLabel: _t('Overwrite') }))) return;
        }
        const data = this.serializeLayerAsPreset(this.currentLayer);
        if (!data) {
            warning.textContent = _t('No screen selected.');
            return;
        }
        this.savePresetToServer(name, data).then(() => {
            this.closePresetSaveModal();
        }).catch(err => {
            warning.textContent = _t('Failed: {why}', { why: _tError(err, _t('unknown error')) });
        });
    }

    setupPresetModals() {
        const pickerCancel = document.getElementById('preset-picker-cancel');
        const pickerAdd = document.getElementById('preset-picker-add');
        if (pickerCancel) pickerCancel.addEventListener('click', () => this.cancelPresetPicker());
        if (pickerAdd) pickerAdd.addEventListener('click', () => this.confirmPresetPicker());
        // The right-click menu's way into this modal (app-context-menu.js).
        this._wireChangeCabinetMenuItem();

        const submitLink = document.getElementById('panel-submit-correction');
        if (submitLink) submitLink.addEventListener('click', (e) => {
            e.preventDefault();
            this.openPanelSpecCorrection();
        });

        const refreshBtn = document.getElementById('panel-catalog-refresh-btn');
        if (refreshBtn) refreshBtn.addEventListener('click', () => this.refreshPanelCatalogNow());

        const saveCancel = document.getElementById('preset-save-cancel');
        const saveConfirm = document.getElementById('preset-save-confirm');
        const saveName = document.getElementById('preset-save-name');
        if (saveCancel) saveCancel.addEventListener('click', () => this.closePresetSaveModal());
        if (saveConfirm) saveConfirm.addEventListener('click', () => this.confirmPresetSave());
        if (saveName) {
            saveName.addEventListener('input', () => {
                this.updatePresetSaveWarning();
                this.updatePresetSaveConfirmButton();
            });
            saveName.addEventListener('keydown', (e) => {
                // Enter is Save here; preventDefault keeps the name box out
                // of the document's Enter-ends-the-edit rule (helpers.js
                // installEnterEndsEdit), so a refused name keeps its caret.
                if (e.key === 'Enter') { e.preventDefault(); this.confirmPresetSave(); }
                else if (e.key === 'Escape'
                        && !escapeCovered(document.getElementById('preset-save-modal'), e)) {
                    this.closePresetSaveModal();
                }
            });
        }
        // Close modals on backdrop click
        ['preset-picker-modal', 'preset-save-modal'].forEach(id => {
            const m = document.getElementById(id);
            if (m) {
                m.addEventListener('click', (e) => {
                    if (e.target !== m) return;
                    // The startup picker stays up on a stray click: only
                    // its Cancel leaves the project empty.
                    if (id === 'preset-picker-modal' && this._pickerMode === 'startup') return;
                    m.style.display = 'none';
                });
            }
        });
    }

    addImageLayer(imageData, imageWidth, imageHeight) {
        const name = this.getNextImageLayerName();
        fetch('/api/layer/add-image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name,
                imageData,
                imageWidth,
                imageHeight,
                offset_x: 0,
                offset_y: 0,
                imageScale: 1.0
            })
        })
        .then(res => res.json())
        .then(layer => {
            sendClientLog('add_image_layer', { id: layer.id, name: layer.name });
            this.initializeLayerDefaults(layer);
            if (layer.imageData) {
                const img = new Image();
                img.onload = () => {
                    if (layer._imageObj !== img) return;
                    window.canvasRenderer.render();
                };
                img.src = layer.imageData;
                layer._imageObj = img;
            }
            this.upsertProjectLayer(layer);
            // Snapshot AFTER the layer is in the project. Taken before the
            // async add (as it was), Undo-then-Redo restored a snapshot with
            // no image layer and the add was lost — the v0.10.0 Add Layer bug.
            this.saveState('Add Image Layer');
            this.selectLayer(layer);
            window.canvasRenderer.fitToView();
            window.canvasRenderer.render();
            this.saveClientSideProperties();
        });
    }

    addTextLayer() {
        const name = this.getNextTextLayerName();
        fetch('/api/layer/add-text', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, textContent: '', offset_x: 0, offset_y: 0 })
        })
        .then(res => res.json())
        .then(layer => {
            sendClientLog('add_text_layer', { id: layer.id, name: layer.name });
            this.upsertProjectLayer(layer);
            // Snapshot AFTER the layer exists (see addImageLayer).
            this.saveState('Add Text Layer');
            this.selectLayer(layer);
            window.canvasRenderer.fitToView();
            window.canvasRenderer.render();
            this.saveClientSideProperties();
        });
    }

    getNextTextLayerName() {
        const base = 'Text';
        const existing = this.project.layers
            .filter(l => (l.type || 'screen') === 'text')
            .map(l => l.name || '')
            .filter(name => name.startsWith(base));
        let maxNum = 0;
        existing.forEach(name => {
            const m = name.match(/^Text\s*(\d+)$/i);
            if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
        });
        return `Text ${maxNum + 1}`;
    }

    // Map current view mode to the per-tab text content property
    getTextContentPropForTab() {
        const viewMode = window.canvasRenderer ? window.canvasRenderer.viewMode : 'pixel-map';
        const map = {
            'pixel-map': 'textContentPixelMap',
            'cabinet-id': 'textContentCabinetId',
            'show-look': 'textContentShowLook',
            'data-flow': 'textContentDataFlow',
            'power': 'textContentPower'
        };
        return map[viewMode] || 'textContentPixelMap';
    }

    // v0.8.3: per-tab override flag prop name for the current view mode.
    getTextContentOverridePropForTab() {
        const viewMode = window.canvasRenderer ? window.canvasRenderer.viewMode : 'pixel-map';
        const map = {
            'pixel-map': 'textContentOverridePixelMap',
            'cabinet-id': 'textContentOverrideCabinetId',
            'show-look': 'textContentOverrideShowLook',
            'data-flow': 'textContentOverrideDataFlow',
            'power': 'textContentOverridePower'
        };
        return map[viewMode] || 'textContentOverridePixelMap';
    }

    // v0.8.3: resolve the text shown for `layer` on the active tab.
    // If the tab override is on, use that tab's own field; else use the
    // shared `textContent`. Falls back to any non-empty per-tab field for
    // legacy projects (pre-v0.8.3) where shared was empty but per-tab had
    // content.
    resolveTextContentForActiveTab(layer) {
        if (!layer) return '';
        const overrideProp = this.getTextContentOverridePropForTab();
        const tabProp = this.getTextContentPropForTab();
        if (layer[overrideProp]) return layer[tabProp] || '';
        if (layer.textContent) return layer.textContent;
        // Legacy fallback: a project saved before v0.8.3 might have content
        // only in the per-tab fields. Surface whatever's there so the user
        // can see and edit it.
        const legacyKeys = ['textContentPixelMap', 'textContentCabinetId',
                            'textContentShowLook', 'textContentDataFlow',
                            'textContentPower'];
        for (const k of legacyKeys) {
            if (layer[k]) return layer[k];
        }
        return '';
    }

    getTextTabLabel() {
        const viewMode = window.canvasRenderer ? window.canvasRenderer.viewMode : 'pixel-map';
        const map = {
            'pixel-map': _t('(Pixel Map)'),
            'cabinet-id': _t('(Cabinet ID)'),
            'show-look': _t('(Show Look)'),
            'data-flow': _t('(Data)'),
            'power': _t('(Power)')
        };
        return map[viewMode] || _t('(Pixel Map)');
    }

    setupTextLayerControls() {
        // Text content textarea. v0.8.3: writes to the shared `textContent`
        // field by default; if the per-tab override is on, writes to that
        // tab's own `textContent<Tab>` instead.
        const contentEl = document.getElementById('text-layer-content');
        if (contentEl) {
            contentEl.addEventListener('input', () => {
                if (!this.currentLayer || (this.currentLayer.type || 'screen') !== 'text') return;
                const overrideProp = this.getTextContentOverridePropForTab();
                const tabProp = this.getTextContentPropForTab();
                const val = contentEl.value;
                this.applyToSelectedLayers(layer => {
                    if ((layer.type || 'screen') !== 'text') return;
                    if (layer[overrideProp]) {
                        layer[tabProp] = val;
                    } else {
                        layer.textContent = val;
                    }
                });
                // Typing is a genuine continuous stream, so a burst of
                // keystrokes stays one undo step.
                this.debouncedSaveState('Update Text Label', 500, 'text:content');
                this.saveClientSideProperties();
                this.updateLayers(this.getSelectedLayers());
                window.canvasRenderer.render();
            });
        }

        // v0.8.3: per-tab content override checkbox. Toggling ON seeds the
        // per-tab field with the currently displayed (shared) text so the
        // user has something to edit instead of an empty box. Toggling OFF
        // reverts the textarea to the shared text without touching the
        // per-tab value (so re-enabling restores their previous override).
        const overrideEl = document.getElementById('text-layer-content-override');
        if (overrideEl) {
            overrideEl.addEventListener('change', () => {
                if (!this.currentLayer || (this.currentLayer.type || 'screen') !== 'text') return;
                const overrideProp = this.getTextContentOverridePropForTab();
                const tabProp = this.getTextContentPropForTab();
                const enabling = overrideEl.checked;
                this.applyToSelectedLayers(layer => {
                    if ((layer.type || 'screen') !== 'text') return;
                    layer[overrideProp] = enabling;
                    if (enabling && !layer[tabProp]) {
                        // Seed override with current shared value so user
                        // doesn't lose context when flipping the checkbox.
                        layer[tabProp] = layer.textContent || '';
                    }
                });
                this.saveState('Toggle Text Tab Override');
                this.saveClientSideProperties();
                this.updateLayers(this.getSelectedLayers());
                this.updateLayerControls();
                window.canvasRenderer.render();
            });
        }

        const fields = [
            { id: 'text-layer-font-size', prop: 'fontSize', type: 'number' },
            { id: 'text-layer-align', prop: 'textAlign', type: 'select' },
            { id: 'text-layer-width', prop: 'textWidth', type: 'number' },
            { id: 'text-layer-height', prop: 'textHeight', type: 'number' },
            { id: 'text-layer-bg-opacity', prop: 'bgOpacity', type: 'float' },
            { id: 'text-layer-padding', prop: 'textPadding', type: 'number' },
            { id: 'text-layer-show-border', prop: 'showBorder', type: 'checkbox' },
            { id: 'text-layer-show-raster-size', prop: 'showRasterSize', type: 'checkbox' },
            { id: 'text-layer-show-project-name', prop: 'showProjectName', type: 'checkbox' },
            { id: 'text-layer-show-date', prop: 'showDate', type: 'checkbox' },
            { id: 'text-layer-show-primary-ports', prop: 'showPrimaryPorts', type: 'checkbox' },
            { id: 'text-layer-show-backup-ports', prop: 'showBackupPorts', type: 'checkbox' },
            { id: 'text-layer-show-circuits', prop: 'showCircuits', type: 'checkbox' },
            { id: 'text-layer-show-single-phase', prop: 'showSinglePhase', type: 'checkbox' },
            { id: 'text-layer-show-three-phase', prop: 'showThreePhase', type: 'checkbox' },
            // Slice 10: scope dropdown for the dynamic data/power lines.
            // 'canvas' = text layer's parent canvas, 'project' = all canvases,
            // 'both' = render both lines per metric.
            { id: 'text-layer-dynamic-info-scope', prop: 'dynamicInfoScope', type: 'select' },
            { id: 'text-layer-show-pixel-map', prop: 'showOnPixelMap', type: 'checkbox' },
            { id: 'text-layer-show-cabinet-id', prop: 'showOnCabinetId', type: 'checkbox' },
            { id: 'text-layer-show-show-look', prop: 'showOnShowLook', type: 'checkbox' },
            { id: 'text-layer-show-data-flow', prop: 'showOnDataFlow', type: 'checkbox' },
            { id: 'text-layer-show-power', prop: 'showOnPower', type: 'checkbox' },
        ];
        fields.forEach(f => {
            const el = document.getElementById(f.id);
            if (!el) return;
            const event = f.type === 'checkbox' ? 'change' : (f.type === 'select' ? 'change' : 'input');
            el.addEventListener(event, () => {
                if (!this.currentLayer || (this.currentLayer.type || 'screen') !== 'text') return;
                let val;
                if (f.type === 'checkbox') val = el.checked;
                else if (f.type === 'number') val = parseInt(el.value, 10) || 0;
                else if (f.type === 'float') val = parseFloat(el.value) || 0;
                else val = el.value;
                this.applyToSelectedLayers(layer => {
                    if ((layer.type || 'screen') !== 'text') return;
                    layer[f.prop] = val;
                });
                this.debouncedSaveState('Update Text Label', 500, `text:${f.prop}`);
                this.saveClientSideProperties();
                this.updateLayers(this.getSelectedLayers());
                window.canvasRenderer.render();
            });
        });
        // Color pickers.
        //
        // These two used to have their own picker/hex wiring, which did
        // everything the field handlers above do EXCEPT call updateLayers().
        // So recoloring a text label looked right and stayed right until the
        // page reloaded: nothing ever PUT it, and the server kept the color
        // the layer was created with. Going through the shared helper fixes
        // that and gets the isFinal distinction with it - the live drag
        // re-renders, and only the commit hits the server.
        const setupTextColor = (pickerId, hexId, prop) => {
            setupColorPickerWithHex(pickerId, hexId, (val, isFinal) => {
                if (!this.currentLayer || (this.currentLayer.type || 'screen') !== 'text') return;
                this.applyToSelectedLayers(layer => {
                    if ((layer.type || 'screen') !== 'text') return;
                    layer[prop] = val;
                });
                window.canvasRenderer.render();
                if (!isFinal) return;
                this.debouncedSaveState('Update Text Color', 500, `text:${prop}`);
                this.saveClientSideProperties();
                this.updateLayers(this.getSelectedLayers());
            });
        };
        setupTextColor('text-layer-font-color', 'text-layer-font-color-hex', 'fontColor');
        setupTextColor('text-layer-bg-color', 'text-layer-bg-color-hex', 'bgColor');

        // Bold / Italic / Underline toggle buttons
        const setupStyleToggle = (btnId, prop) => {
            const btn = document.getElementById(btnId);
            if (!btn) return;
            btn.addEventListener('click', () => {
                if (!this.currentLayer || (this.currentLayer.type || 'screen') !== 'text') return;
                const newVal = !this.currentLayer[prop];
                this.applyToSelectedLayers(layer => {
                    if ((layer.type || 'screen') !== 'text') return;
                    layer[prop] = newVal;
                });
                btn.classList.toggle('active', newVal);
                this.debouncedSaveState('Update Text Style', 500, `text:${prop}`);
                this.saveClientSideProperties();
                this.updateLayers(this.getSelectedLayers());
                window.canvasRenderer.render();
            });
        };
        setupStyleToggle('text-layer-bold', 'fontBold');
        setupStyleToggle('text-layer-italic', 'fontItalic');
        setupStyleToggle('text-layer-underline', 'fontUnderline');
    }

    loadTextLayerToInputs() {
        const panel = document.getElementById('text-layer-panel');
        if (!panel) return;
        const layer = this.currentLayer;
        if (!layer || (layer.type || 'screen') !== 'text') {
            panel.style.display = 'none';
            return;
        }
        panel.style.display = 'block';
        const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
        const setChecked = (id, val) => { const el = document.getElementById(id); if (el) el.checked = val; };

        // v0.8.3: textarea reflects shared content unless this tab is
        // overridden, in which case it reflects this tab's own field.
        const overrideProp = this.getTextContentOverridePropForTab();
        const isOverride = !!layer[overrideProp];
        setVal('text-layer-content', this.resolveTextContentForActiveTab(layer));
        setChecked('text-layer-content-override', isOverride);

        // Update tab indicator: append "(override)" when active tab is on its
        // own content so it's obvious why typing only affects this tab.
        const tabIndicator = document.getElementById('text-layer-tab-indicator');
        if (tabIndicator) {
            tabIndicator.textContent = isOverride
                ? `${this.getTextTabLabel()} · ${_t('OVERRIDE')}`
                : `· ${_t('SHARED ACROSS TABS')}`;
        }

        setVal('text-layer-font-size', layer.fontSize || 24);
        setVal('text-layer-align', layer.textAlign || 'left');
        setVal('text-layer-width', layer.textWidth || 400);
        setVal('text-layer-height', layer.textHeight || 100);
        setVal('text-layer-font-color', layer.fontColor || '#ffffff');
        setVal('text-layer-font-color-hex', (layer.fontColor || '#ffffff').toUpperCase());
        setVal('text-layer-bg-color', layer.bgColor || '#000000');
        setVal('text-layer-bg-color-hex', (layer.bgColor || '#000000').toUpperCase());
        setVal('text-layer-bg-opacity', layer.bgOpacity != null ? layer.bgOpacity : 0.7);
        setVal('text-layer-padding', layer.textPadding || 12);
        setChecked('text-layer-show-border', layer.showBorder !== false);
        setChecked('text-layer-show-raster-size', !!layer.showRasterSize);
        setChecked('text-layer-show-project-name', !!layer.showProjectName);
        setChecked('text-layer-show-date', !!layer.showDate);
        setChecked('text-layer-show-pixel-map', layer.showOnPixelMap !== false);
        setChecked('text-layer-show-cabinet-id', layer.showOnCabinetId !== false);
        setChecked('text-layer-show-show-look', layer.showOnShowLook !== false);
        setChecked('text-layer-show-data-flow', layer.showOnDataFlow !== false);
        setChecked('text-layer-show-power', layer.showOnPower !== false);
        setChecked('text-layer-show-primary-ports', !!layer.showPrimaryPorts);
        setChecked('text-layer-show-backup-ports', !!layer.showBackupPorts);
        setChecked('text-layer-show-circuits', !!layer.showCircuits);
        setChecked('text-layer-show-single-phase', !!layer.showSinglePhase);
        setChecked('text-layer-show-three-phase', !!layer.showThreePhase);
        const scopeSel = document.getElementById('text-layer-dynamic-info-scope');
        if (scopeSel) scopeSel.value = layer.dynamicInfoScope || 'project';

        // Style toggle buttons
        const boldBtn = document.getElementById('text-layer-bold');
        const italicBtn = document.getElementById('text-layer-italic');
        const underlineBtn = document.getElementById('text-layer-underline');
        if (boldBtn) boldBtn.classList.toggle('active', !!layer.fontBold);
        if (italicBtn) italicBtn.classList.toggle('active', !!layer.fontItalic);
        if (underlineBtn) underlineBtn.classList.toggle('active', !!layer.fontUnderline);
        // Rotation (app-layer-turn.js).
        if (typeof this._syncLayerTurnFields === 'function') this._syncLayerTurnFields();
    }

    // Aggregate data port counts across all visible screen layers.
    // Slice 9: exclude layers whose canvas is hidden.
    // Slice 10: optional onlyCanvasId filter for per-canvas sidebar totals.
    getPortCounts(onlyCanvasId) {
        if (!this.project || !this.project.layers) return { primary: 0, backup: 0 };
        let totalPrimary = 0;
        const hiddenCanvasIds = this._hiddenCanvasIdSet();
        // v0.8.6.3: Data Flow renders at Show Look position and groups by
        // show_canvas_id, so per-canvas Data totals on that tab should
        // count by show_canvas_id || canvas_id, not by Pixel Map canvas_id.
        const isShowView = !!(window.canvasRenderer && window.canvasRenderer.isShowLookView
            && window.canvasRenderer.isShowLookView());
        const effCid = (l) => (isShowView && l.show_canvas_id) ? l.show_canvas_id : l.canvas_id;
        this.project.layers.forEach(layer => {
            if ((layer.type || 'screen') !== 'screen') return;
            if (layer.visible === false) return;  // v0.11.0: missing key means visible
            const lcid = effCid(layer);
            if (lcid && hiddenCanvasIds.has(lcid)) return;
            if (onlyCanvasId && lcid !== onlyCanvasId) return;
            const activePanels = (layer.panels || []).filter(p => !p.blank && !p.hidden);
            if (activePanels.length === 0) return;
            // v0.11.0 fix: this used to re-run calculatePortAssignments and
            // count distinct a.port, which is the AUTOMATIC map and nothing
            // else. A screen hand-wired to three ports read 3 in the sidebar,
            // 3 on its screen label and 3 in the group roll-up - and 1 here,
            // on the text layer that gets printed and handed to the crew,
            // because four cabinets fit one Brompton port.
            //
            // getLayerPortsRequired is the one implementation v0.11.0
            // collapsed the other three copies into: it prefers the drawn
            // customPortPaths over the automatic figure and returns 0 for a
            // member whose cabinets are already fed by a peer's crossing
            // port, so summing it across the project can neither miss a
            // hand-drawn port nor count one cable twice.
            //
            // v0.12 adds the second way a member reports 0: a group of
            // matching panels routes AUTOMATICALLY as one bigger screen, and
            // the group's first member carries the whole wall's figure. The
            // sum here is unchanged by that - one wall, counted once - and it
            // is the wall's real requirement rather than the sum of what its
            // sections would each have needed apart.
            totalPrimary += this.getLayerPortsRequired(layer) || 0;
        });
        // Every primary port has a backup/return port
        return { primary: totalPrimary, backup: totalPrimary };
    }

    // Aggregate power stats across all visible screen layers.
    // Slice 9: exclude layers whose canvas is hidden.
    // Slice 10: optional onlyCanvasId filter for per-canvas sidebar totals.
    //
    // v0.11.0 fix, three parts:
    //   circuits  came from a bulk division, ceil(layerWatts / circuitWatts),
    //             which ignores row/column packing entirely and can only ever
    //             UNDER-count. It now comes from the map the app actually
    //             draws, through the same getLayerCircuitsRequired the group
    //             roll-up uses, so a hand-drawn circuit map is honored too -
    //             and, since v0.12, so is a group whose members are the same
    //             panel and the same wattage, where ONE combined walk's figure
    //             is reported by the group's first member and by nobody else.
    //   voltage   mixed voltages were blended: all the watts divided by
    //             whichever voltage was seen first. There is no honest
    //             combined amps figure across two voltages, so the combined
    //             ones go null and `byVoltage` carries the real per-wall
    //             answers. Same contract as getGroupTotals.
    //   watts     panelWatts is read parseFloat(...) || 0, as every other
    //             reader in the app does (calculatePowerAssignments,
    //             getGroupTotals, updatePowerCapacityDisplay, the canvas
    //             power label). The old `|| 200` stand-in invented a wattage
    //             the user never entered.
    // ── Panels with no power (owner, 2026-11-16) ──
    //
    // "panels with no power have no power": a screen whose panel has no
    // watts (a library panel with none published, a field left empty, or
    // a 0) is planned on nothing. It draws no circuits and no amps, and
    // wherever a figure would show, the app says "No power figure"
    // instead, until watts are typed. Totals that leave such a screen out
    // name it (noPowerText), so they never pass for complete.
    hasPanelPower(layer) {
        return !!layer && parseFloat(layer.panelWatts) > 0;
    }

    // The Idle power per panel this show already holds for the panel `data`
    // names (its library model, else its panel name), or null: it is the
    // panel's figure, typed once for every screen hanging it (owner,
    // 2026-12-25). Never a guess: a panel nobody typed one for has none.
    _showIdleWattsFor(data) {
        if (!data || !this.project || !Array.isArray(this.project.layers)) return null;
        const id = String(data.panelModelId || '').trim();
        const name = String(data.panelModelName || '').trim().toLowerCase();
        if (!id && !name) return null;
        const same = this.project.layers.find(l => l && (l.type || 'screen') === 'screen'
            && parseFloat(l.panelWattsIdle) > 0
            && (id ? String(l.panelModelId || '').trim() === id
                : (!String(l.panelModelId || '').trim()
                    && String(l.panelModelName || '').trim().toLowerCase() === name)));
        return same ? parseFloat(same.panelWattsIdle) : null;
    }

    // Is the screen's panel a library model the library lists with no
    // power? Then its note can say "No published power"; a panel of the
    // user's own, or one the library has power for, says "No power figure".
    _libraryPanelHasNoPower(layer) {
        const saved = typeof this._catalogSavedPanel === 'function' ? this._catalogSavedPanel(layer) : null;
        return !!(saved && saved.F) && !(Number(saved.F.watts_max) > 0);
    }

    // "No power figure: Screen3, Screen5" for the screens `ids` names
    // (getPowerCounts / getGroupTotals wattsUnset), or '' with none; `which`
    // says whose figures they are, "No power figure (Total): Screen3".
    noPowerText(ids, which = '') {
        const list = Array.isArray(ids) ? ids : [];
        if (!list.length) return '';
        const layers = (this.project && this.project.layers) || [];
        const names = list.map(id => {
            const l = layers.find(x => String(x.id) === String(id));
            return (l && l.name) || _t('a screen');
        });
        return which ? _t('No power figure ({which}): {names}', { which, names: names.join(', ') })
            : _t('No power figure: {names}', { names: names.join(', ') });
    }

    // "No average figure: Screen3" for the screens the average totals
    // leave out (getPowerCounts avgUnset, owner 2026-12-01), or ''.
    noAveragePowerText(ids) {
        const list = Array.isArray(ids) ? ids : [];
        if (!list.length) return '';
        const layers = (this.project && this.project.layers) || [];
        const names = list.map(id => {
            const l = layers.find(x => String(x.id) === String(id));
            return (l && l.name) || _t('a screen');
        });
        return _t('No average figure: {names}', { names: names.join(', ') });
    }

    getPowerCounts(onlyCanvasId) {
        const empty = {
            circuits: 0, totalWatts: 0, singlePhaseAmps: 0, threePhaseAmps: 0,
            voltage: 0, voltages: [], voltageMismatch: false, byVoltage: [],
            wattsUnset: [], totalWattsAvg: 0, singlePhaseAmpsAvg: 0, threePhaseAmpsAvg: 0,
            avgUnset: [], avgScreens: 0, lowered: [],
        };
        if (!this.project || !this.project.layers) return empty;
        let totalCircuits = 0;
        let totalWattsAll = 0;
        // The same at AVERAGE power (owner, 2026-12-01): each screen at its
        // panel's average figure. A screen whose panel has none is left
        // out of these and named (avgUnset), never counted at max.
        let totalWattsAvg = 0;
        // how many screens have an average figure: the breakout boxes alone
        // are no average of a show
        let avgScreens = 0;
        const avgUnset = [];
        const voltages = [];
        const byVoltage = new Map();
        const wattsUnset = [];
        const lowered = [];
        const hiddenCanvasIds = this._hiddenCanvasIdSet();
        // v0.8.6.3: same Show-Look-aware grouping as getPortCounts.
        const isShowView = !!(window.canvasRenderer && window.canvasRenderer.isShowLookView
            && window.canvasRenderer.isShowLookView());
        const effCid = (l) => (isShowView && l.show_canvas_id) ? l.show_canvas_id : l.canvas_id;
        this.project.layers.forEach(layer => {
            if ((layer.type || 'screen') !== 'screen') return;
            if (layer.visible === false) return;  // v0.11.0: missing key means visible
            const lcid = effCid(layer);
            if (lcid && hiddenCanvasIds.has(lcid)) return;
            if (onlyCanvasId && lcid !== onlyCanvasId) return;
            const activePanels = (layer.panels || []).filter(p => !p.blank && !p.hidden);
            if (activePanels.length === 0) return;
            const voltage = Number(layer.powerVoltage) || 120;
            const panelWatts = parseFloat(layer.panelWatts) || 0;
            if (!(panelWatts > 0)) wattsUnset.push(layer.id);
            if (!voltages.includes(voltage)) voltages.push(voltage);
            const equivalentPanels = activePanels.reduce((sum, p) => sum + this.getPanelLoadFactor(layer, p), 0);
            // and the breakout boxes its circuits power (app-box-power.js)
            const boxWatts = typeof this.boxPowerScreenWatts === 'function' ? this.boxPowerScreenWatts(layer) : 0;
            // each panel at the screen's brightness (panelDrawWatts, owner
            // 2026-12-25), named in `lowered` when below 100%
            if (typeof this.brightnessLowered === 'function' && this.brightnessLowered(layer)) lowered.push(layer.id);
            const layerWatts = (typeof this.panelDrawWatts === 'function' ? this.panelDrawWatts(layer) : panelWatts) * equivalentPanels + boxWatts;
            totalWattsAll += layerWatts;
            // at average: the panel's average figure, the boxes at their own
            const avgWatts = typeof this.panelWattsAvgOf === 'function' ? this.panelWattsAvgOf(layer) : 0;
            const hasAvg = panelWatts > 0 && avgWatts > 0;
            if (panelWatts > 0 && !hasAvg) avgUnset.push(layer.id);
            if (hasAvg) avgScreens += 1;
            const layerWattsAvg = hasAvg ? (typeof this.panelDrawWattsAvg === 'function' ? this.panelDrawWattsAvg(layer) : avgWatts) * equivalentPanels + boxWatts : 0;
            totalWattsAvg += layerWattsAvg;
            // The circuits the app DRAWS, not a bulk division. Worked example:
            // 3 columns x 6 rows, 200 W a cabinet, 110 V x 20 A = 2200 W a
            // circuit, Organized column-first. Each column is 6 x 200 =
            // 1200 W and two columns are 2400 W > 2200, so the map is one
            // circuit per column = 3. ceil(3600 / 2200) said 2.
            const powerAssignments = this.calculatePowerAssignments(layer)
                || { circuits: [], error: null };
            const autoCircuits = (powerAssignments.circuits || []).length;
            const circuits = this.getLayerCircuitsRequired(layer, autoCircuits) || 0;
            totalCircuits += circuits;
            const bucket = byVoltage.get(voltage)
                || { voltage, watts: 0, circuits: 0, amps1ph: 0, amps3ph: 0, wattsAvg: 0 };
            bucket.watts += layerWatts;
            bucket.wattsAvg = (bucket.wattsAvg || 0) + layerWattsAvg;
            bucket.circuits += circuits;
            byVoltage.set(voltage, bucket);
        });
        // The breakout boxes fed straight off a distro (app-box-power.js)
        // are on no screen and no canvas: in the show's totals only, at
        // their circuits' voltage. Each feed is one circuit pulled, however
        // many boxes are chained on it (owner, 2026-12-15).
        if (!onlyCanvasId && typeof this.boxPowerDistroFedLoads === 'function') {
            for (const b of this.boxPowerDistroFedLoads()) {
                totalCircuits += 1;
                const v = b.volts > 0 ? b.volts : 120;
                // (a box with no figure: its circuit, and no watts)
                if (!(b.watts > 0)) {
                    if (byVoltage.has(v)) byVoltage.get(v).circuits += 1;
                    continue;
                }
                totalWattsAll += b.watts;
                totalWattsAvg += b.watts;
                if (!voltages.includes(v)) voltages.push(v);
                const bucket = byVoltage.get(v) || { voltage: v, watts: 0, circuits: 0, amps1ph: 0, amps3ph: 0, wattsAvg: 0 };
                bucket.watts += b.watts;
                bucket.wattsAvg = (bucket.wattsAvg || 0) + b.watts;
                bucket.circuits += 1;
                byVoltage.set(v, bucket);
            }
        }
        // I = P / V single phase, I = P / (V_LL x 1.73) three phase - the
        // SERVICE's line-to-line voltage (1.5, bug fix 3: 120V screens
        // ride a 208V service, 230V screens a 400V one) - and on
        // line-to-neutral circuits what each leg carries, P / (3 x V)
        // (owner, 2026-12-03, threePhaseAmpsFor).
        const amps3 = (w, v) => (typeof this.threePhaseAmpsFor === 'function'
            ? this.threePhaseAmpsFor(w, v) : w / (v * 1.73));
        byVoltage.forEach(b => {
            b.amps1ph = b.voltage > 0 ? b.watts / b.voltage : 0;
            b.amps3ph = b.voltage > 0 ? amps3(b.watts, b.voltage) : 0;
            b.wattsAvg = b.wattsAvg || 0;
            b.amps1phAvg = b.voltage > 0 ? b.wattsAvg / b.voltage : 0;
            b.amps3phAvg = b.voltage > 0 ? amps3(b.wattsAvg, b.voltage) : 0;
        });
        const voltageMismatch = voltages.length > 1;
        // No layers counted keeps a 120 V stand-in so a project with
        // nothing in it reports 0 A rather than dividing by zero.
        const voltage = voltageMismatch ? null : (voltages[0] || 120);
        const singlePhaseAmps = voltageMismatch
            ? null : (voltage > 0 ? totalWattsAll / voltage : 0);
        const threePhaseAmps = voltageMismatch
            ? null : (voltage > 0 ? amps3(totalWattsAll, voltage) : 0);
        const singlePhaseAmpsAvg = voltageMismatch
            ? null : (voltage > 0 ? totalWattsAvg / voltage : 0);
        const threePhaseAmpsAvg = voltageMismatch
            ? null : (voltage > 0 ? amps3(totalWattsAvg, voltage) : 0);
        return {
            circuits: totalCircuits,
            totalWatts: totalWattsAll,
            singlePhaseAmps,
            threePhaseAmps,
            voltage,
            voltages,
            // True when the project spans more than one voltage. The combined
            // amps are null in that case - callers must show byVoltage (or
            // per-screen figures) instead of printing a blended number that
            // belongs to neither wall.
            voltageMismatch,
            byVoltage: [...byVoltage.values()],
            // Screens whose panelWatts is unset/zero: they contribute 0 W and
            // 0 circuits, so a caller can say "not entered" rather than let a
            // confident 0 A stand for a wall nobody has costed yet.
            wattsUnset,
            // At average power (owner, 2026-12-01): the screens with an
            // average figure only, and those left out for want of one.
            totalWattsAvg,
            avgScreens,
            singlePhaseAmpsAvg,
            threePhaseAmpsAvg,
            avgUnset,
            // The screens counted below 100% brightness (owner, 2026-12-25):
            // their figures are an estimate, and the totals say so.
            lowered,
        };
    }

    getNextImageLayerName() {
        const base = 'Image';
        const existing = this.project.layers
            .filter(l => (l.type || 'screen') === 'image')
            .map(l => l.name || '')
            .filter(name => name.startsWith(base));
        let maxNum = 0;
        existing.forEach(name => {
            const m = name.match(/^Image\\s*(\\d+)$/i);
            if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
        });
        return `Image ${maxNum + 1}`;
    }

    handleImageFileSelection(e) {
        const input = e.target;
        const file = input.files && input.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const dataUrl = reader.result;
            const img = new Image();
            img.onload = () => {
                if (this.imageFileAction === 'replace' && this.currentLayer && this.currentLayer.type === 'image') {
                    if (this._lockedRefused(this.currentLayer)) return;
                    this.currentLayer.imageData = dataUrl;
                    this.currentLayer.imageWidth = img.width;
                    this.currentLayer.imageHeight = img.height;
                    this.updateLayer(true, 'Replace Image');
                    window.canvasRenderer.render();
                } else {
                    this.addImageLayer(dataUrl, img.width, img.height);
                }
            };
            img.src = dataUrl;
        };
        reader.readAsDataURL(file);
        // reset input for next time
        input.value = '';
    }
    
    // Initialize default values for a layer
    initializeLayerDefaults(layer) {
        const prefs = this.getPreferences();
        if ((layer.type || 'screen') === 'image') {
            layer.imageScale = layer.imageScale || 1.0;
            return;
        }
        if ((layer.type || 'screen') === 'text') {
            return;
        }
        // The colors are preferences (the Data and Power tabs); the
        // literal is what shipped before they were, and what a stored
        // value that is not a color falls back to.
        const color = (value, fallback) => this.normalizeHexColor(value, fallback);
        layer.arrowLineWidth = prefs.dataLineWidth;  // Default line width for data flow
        layer.arrowColor = color(prefs.dataArrowColor, '#0042AA');
        layer.dataFlowColor = color(prefs.dataLineColor, '#FFFFFF');
        layer.dataFlowLabelSize = prefs.dataLabelSize;
        layer.primaryColor = color(prefs.dataPrimaryColor, '#00FF00');
        layer.primaryTextColor = color(prefs.dataPrimaryTextColor, '#000000');
        layer.backupColor = color(prefs.dataBackupColor, '#FF0000');
        layer.backupTextColor = color(prefs.dataBackupTextColor, '#FFFFFF');
        layer.flowPattern = prefs.flowPattern;
        layer.bitDepth = prefs.bitDepth;
        layer.frameRate = prefs.frameRate;
        layer.processorType = prefs.processorType;
        layer.lowLatency = !!prefs.lowLatency;
        this.settleProcessing([layer]);
        layer.portMappingMode = 'organized';
        layer.halfFirstColumn = !!layer.halfFirstColumn;
        layer.halfLastColumn = !!layer.halfLastColumn;
        layer.halfFirstRow = !!layer.halfFirstRow;
        layer.halfLastRow = !!layer.halfLastRow;
        layer.portLabelTemplatePrimary = 'P#';
        layer.portLabelTemplateReturn = 'R#';
        layer.portLabelOverridesPrimary = {};
        layer.portLabelOverridesReturn = {};
        // v0.11.0 (step 6): still the right reset, and it is the only one that
        // can be right. A brand-new layer has no group, so it has no peer a
        // cross-member path entry could legally name; a preset that carries
        // paths overlays them AFTER this (applyPresetClientProps), already
        // filtered down to the {row, col} entries that mean "this screen".
        layer.customPortPaths = {};
        layer.customPortIndex = 1;
        // Screen name size on the other tabs follows the label font size default
        // so the screen name is the same size across all tabs.
        layer.screenNameSizeCabinet = prefs.labelFontSize || 30;
        layer.screenNameSizeDataFlow = prefs.labelFontSize || 30;
        layer.screenNameSizePower = prefs.labelFontSize || 30;
        // Cabinet ID number size default to 30
        layer.number_size = 30;
        layer.randomDataColors = false;
        // Power defaults. The voltage goes through setScreenVoltage so
        // the screen carries a breakout it allows from this moment on.
        this.setScreenVoltage(layer, prefs.powerVoltage);
        layer.powerVoltageCustom = prefs.powerVoltage;
        layer.powerAmperage = prefs.powerAmperage;
        layer.powerAmperageCustom = prefs.powerAmperage;
        layer.panelWatts = prefs.powerWatts;
        layer.panelWattsAvg = null;
        layer.powerPlanAverage = false;
        layer.powerMaximize = false;
        layer.powerOrganized = true;
        layer.powerCustomPath = false;
        layer.powerFlowPattern = prefs.powerFlowPattern || 'tl-h';
        layer.powerLineWidth = prefs.powerLineWidth;
        layer.powerLineColor = color(prefs.powerLineColor, '#FF0000');
        layer.powerArrowColor = color(prefs.powerArrowColor, '#0042AA');
        layer.powerRandomColors = false;
        layer.powerColorCodedView = false;
        layer.powerCircuitColors = this.getDefaultPowerCircuitColors();
        layer.powerLabelSize = prefs.powerLabelSize;
        layer.powerLabelBgColor = color(prefs.powerLabelBgColor, '#D95000');
        layer.powerLabelTextColor = color(prefs.powerLabelTextColor, '#000000');
        layer.powerLabelTemplate = 'S1-#';
        layer.powerLabelOverrides = {};
        layer.powerCircuitCables = {};
        // A new screen holds no jumper lengths: it reads Preferences >
        // Sheet & cables in the show's unit until somebody types one (a
        // preset carrying its own overlays them after this).
        this.clearJumperLengths(layer);
        layer.powerSocaNames = {};
        // Born keyed by the multi's stable index, so the one-time rekey never
        // runs over a screen that was already built the new way.
        layer.powerSocaKeying = 'index';
        layer.powerCustomPaths = {};   // same reason as customPortPaths above
        layer.powerCustomIndex = 1;
        layer.border_color_pixel = layer.border_color || prefs.borderColor;
        layer.border_color_cabinet = layer.border_color || prefs.borderColor;
        layer.border_color_data = layer.border_color || prefs.borderColor;
        layer.border_color_power = layer.border_color || prefs.borderColor;
        // v0.8.8.x: per-layer cabinet border width in LED pixels.
        if (layer.panel_border_width == null) layer.panel_border_width = 2;
        // v0.8.7.8: multi-color cabinet palette. 'checker' keeps the legacy
        // 2-color checkerboard (color1/color2); palette modes distribute
        // panelColors across cabinets by grid position.
        if (!layer.panelColorMode) layer.panelColorMode = 'checker';
        if (!Array.isArray(layer.panelColors)) layer.panelColors = [];

        // v0.8.7.8: standard gradient overlay. When enabled, a gradient
        // is composited on top of the checkerboard test pattern (Pixel Map /
        // Show Look / Cabinet ID) at gradientOpacity using gradientBlend.
        // Stops are { pos: 0..1, color: '#rrggbb' }.
        if (layer.gradientEnabled == null) layer.gradientEnabled = false;
        if (!layer.gradientType) layer.gradientType = 'linear';
        if (!layer.gradientScope) layer.gradientScope = 'screen';       // screen = whole screen, panel = per cabinet
        if (layer.gradientPanelAlternate == null) layer.gradientPanelAlternate = false; // mirror every other cabinet
        if (layer.gradientRadialCenterX == null) layer.gradientRadialCenterX = 0.5; // radial center, fraction of rect
        if (layer.gradientRadialCenterY == null) layer.gradientRadialCenterY = 0.5;
        if (layer.gradientRadialRadius == null) layer.gradientRadialRadius = 1;      // radial size, × base radius
        if (layer.gradientAngle == null) layer.gradientAngle = 0;       // 0 = left→right, 90 = top→bottom
        if (layer.gradientOpacity == null) layer.gradientOpacity = 0.6;
        if (!layer.gradientBlend) layer.gradientBlend = 'normal';       // normal|multiply|screen|overlay|...
        if (!Array.isArray(layer.gradientStops) || layer.gradientStops.length < 2) {
            layer.gradientStops = [
                { pos: 0, color: '#1d9e75' },
                { pos: 1, color: '#2145dc' },
            ];
        }
        // Only fall back if the server-created layer didn't already carry
        // these from the add request (e.g. from a preset or catalog panel).
        // The weight is the server's own default (create_layer); it is no
        // longer a preference (1.6.0).
        // A null weight is a panel with no weight figure (2026-11-16) and
        // stays null; only a layer that never carried the key takes 20.
        if (layer.panel_weight === undefined) layer.panel_weight = 20;
        if (layer.weight_unit == null) layer.weight_unit = prefs.weightUnit || 'kg';
    }
}

for (const k of Object.getOwnPropertyNames(_Presets.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Presets.prototype, k));
    }
}
