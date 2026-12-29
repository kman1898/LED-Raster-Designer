// app-beaches: beaches are a list the project keeps, and everything picks
// from it (2026-09-08).
//
// "beach locations need to be addable for data" / "you can either create a
// beach or you can pick one from the drop-down of one that you created
// earlier in the project" / "Replace it with the picker" (the typed Location
// fields on the distro and box gears).
//
//   project.beaches = [{ id: 'b1', name: 'SR' }, ...]   in ORDER - the
//                     pull-sheet position order and the binder's screen order
//   layer.beachId / distro.beachId / cvt.beachId - each nullable: where that
//                     thing's gear is pulled to (app-pull-list pullPositions)
//
// The SERVER owns the list (routes_project: POST /api/beaches, PUT
// /api/beaches/<id>, DELETE /api/beaches/<id>, PUT /api/beaches/order) and
// every route answers with the whole project, adopted here the way the canvas
// routes' answers are (_applyProjectUpdate) - one truth, never a patched copy.
// The load funnel turns a typed location saved in an older file into a beach
// of that name (app.py _normalize_beaches), so nothing here reads `location`.
//
// ONE picker component serves the three places a beach is chosen: the Screen
// Info panel (#layer-beach, 'Set Beach'), the distro's gear (distro-beach-<id>,
// 'Set Distro Beach') and the box's gear (processor-cvt-beach-<id>, 'Set Box
// Beach'). It is a <select> of the project's beaches in order, a blank
// "No beach" entry, and a last "+ New beach..." entry that prompts for a
// name, creates the beach and selects it - one history entry for the whole
// gesture, under the picker's own action name.
//
// The beaches are managed (renamed, reordered, removed) on a BEACHES line in
// the SCREENS panel on the right, under the canvases: it is where the project's
// other organizing things (canvases, groups) are already renamed by
// double-click and reordered by drag, so the idiom is the panel's own.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, holdDragOff, nameFieldEnter } from './helpers.js';

// The picker's "make one" entry. Never a beach id (ids are b<N>).
const NEW_BEACH = '__new_beach__';

class _Beaches {

    // ---- the list -----------------------------------------------------------

    getBeaches() {
        if (!this.project) return [];
        if (!Array.isArray(this.project.beaches)) this.project.beaches = [];
        return this.project.beaches.filter(b => b && typeof b === 'object' && b.id);
    }

    beachById(id) {
        if (id == null || id === '') return null;
        return this.getBeaches().find(b => b.id === id) || null;
    }

    // ---- the routes ---------------------------------------------------------

    // Every beach route answers with the whole project; adopt it, re-render
    // what lists beaches (the Screens panel, the Screen Info picker, the
    // tray's gear popovers), and take ONE history entry under `action` when
    // the caller asked for one (null: the caller owns the entry - the "+ New
    // beach..." gesture snapshots once, after the pick lands).
    async _beachRequest(url, method, body, action) {
        let data = null;
        try {
            const res = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
            data = await res.json();
        } catch (err) {
            sendClientLog('beach_request_failed', { url, method, error: String(err) });
            return null;
        }
        if (data && data.error) {
            if (typeof this._toast === 'function') this._toast(_tError(data), true, 6000);
            this.renderBeaches();
            return data;
        }
        if (data && data.project && typeof this._applyProjectUpdate === 'function') {
            this._applyProjectUpdate(data.project);
        }
        if (typeof this.loadLayerToInputs === 'function') {
            try { this.loadLayerToInputs(); } catch (_) { /* inputs are optional here */ }
        }
        if (typeof this.renderHardwareDock === 'function') this.renderHardwareDock();
        this._circuitTailCache = null;
        if (action) this.saveState(action);
        return data;
    }

    // The beach called `name`: the one the project already has (case-blind)
    // or a new one at the end of the list. Resolves to the beach, or null.
    async createBeach(name, action = 'Add Beach') {
        const text = String(name == null ? '' : name).trim();
        if (!text) return null;
        const data = await this._beachRequest('/api/beaches', 'POST', { name: text }, action);
        return data && data.beach ? data.beach : null;
    }

    async renameBeach(id, name, action = 'Rename Beach') {
        const text = String(name == null ? '' : name).trim();
        if (!text || !this.beachById(id)) return null;
        const data = await this._beachRequest(`/api/beaches/${id}`, 'PUT', { name: text }, action);
        return data && data.beach ? data.beach : null;
    }

    async removeBeach(id, action = 'Remove Beach') {
        if (!this.beachById(id)) return false;
        const data = await this._beachRequest(`/api/beaches/${id}`, 'DELETE', undefined, action);
        return !!(data && data.project);
    }

    async reorderBeaches(ids, action = 'Reorder Beaches') {
        const data = await this._beachRequest('/api/beaches/order', 'PUT', { ids }, action);
        return !!(data && data.project);
    }

    // ---- the picker ---------------------------------------------------------

    // Fill `select` with the project's beaches in order: blank first, the
    // beaches, "+ New beach..." last. `value` is the beachId to show; null or
    // an id no beach answers to shows the blank; `mixed` (a multi-selection
    // that disagrees) shows a dash and selects nothing.
    fillBeachPicker(select, value, mixed = false) {
        if (!select) return select;
        select.innerHTML = '';
        const opt = (v, text) => {
            const o = document.createElement('option');
            o.value = v;
            o.textContent = text;
            select.appendChild(o);
            return o;
        };
        opt('', mixed ? '-' : _t('No beach'));
        for (const b of this.getBeaches()) opt(b.id, b.name || b.id);
        // An action, not a value: picking it prompts for a name. Marked so
        // a sweep over the app's fields (tests/test_all_fields_sweep.py)
        // knows not to "pick" it as a beach.
        opt(NEW_BEACH, _t('+ New beach…')).dataset.lrdAction = 'new';
        const known = value != null && value !== '' && !!this.beachById(value);
        select.value = known && !mixed ? value : '';
        select.dataset.beachValue = known && !mixed ? value : '';
        return select;
    }

    // Wire a filled picker: a pick calls `onPick(beachId | null)`; the last
    // entry prompts for a name, makes the beach (no entry of its own) and
    // picks it. `onPick` owns the history entry, so a create-and-pick is one
    // undo. A canceled or blank prompt puts the select back.
    wireBeachPicker(select, onPick) {
        if (!select) return select;
        select.addEventListener('change', async () => {
            const chosen = select.value;
            if (chosen !== NEW_BEACH) {
                select.dataset.beachValue = chosen;
                onPick(chosen || null);
                return;
            }
            const name = ((await this.appPrompt(_t('New beach name:'), '', { id: 'beach-name-modal', title: _t('New beach') })) || '').trim();
            if (!name) {
                select.value = select.dataset.beachValue || '';
                return;
            }
            const beach = await this.createBeach(name, null);
            if (!beach) {
                select.value = select.dataset.beachValue || '';
                return;
            }
            // The adoption above may have rebuilt the picker's host; refresh
            // this one too in case it is still on screen.
            if (select.isConnected) this.fillBeachPicker(select, beach.id);
            onPick(beach.id);
        });
        return select;
    }

    // A ready picker for a gear popover: caption + select, the select keyed
    // `fieldKey` (data-lrd-field, the focus-preservation key every popover
    // field carries), selected on `value`.
    buildBeachPicker({ value, fieldKey, onPick, title } = {}) {
        const wrap = document.createElement('div');
        wrap.style.flex = '1';
        wrap.style.minWidth = '0';
        const cap = document.createElement('label');
        cap.style.fontSize = '10px';
        cap.style.color = 'var(--ps-dim, #c0c0c0)';
        cap.textContent = _t('Beach');
        const select = document.createElement('select');
        select.style.width = '100%';
        select.style.boxSizing = 'border-box';
        select.style.fontFamily = 'monospace';
        if (fieldKey) select.dataset.lrdField = fieldKey;
        select.title = title || _t('Where this sits: pick one of the project\'s beaches, '
            + 'or make one. Every row it produces is pulled there.');
        this.fillBeachPicker(select, value);
        this.wireBeachPicker(select, onPick || (() => {}));
        wrap.appendChild(cap);
        wrap.appendChild(select);
        return wrap;
    }

    // ---- the Screen Info picker (#layer-beach) ------------------------------

    // Called from setupEventListeners: a pick stamps every selected screen
    // and takes one 'Set Beach' entry.
    setupBeachPicker() {
        const select = document.getElementById('layer-beach');
        if (!select || select.dataset.beachWired) return;
        select.dataset.beachWired = '1';
        this.fillBeachPicker(select, null);
        this.wireBeachPicker(select, (beachId) => this.putSelectionOnBeach(beachId));
    }

    // The one funnel a pick lands in, from the Screen Info picker or the
    // right-click menu: every selected SCREEN takes `beachId` (null: off any
    // beach; an id no beach answers to counts as null), image and text
    // layers are left alone, and the whole gesture is ONE 'Set Beach'
    // entry. The BEACHES line re-counts through renderLayers.
    putSelectionOnBeach(beachId) {
        const screens = this.getSelectedScreenLayers();
        if (!screens.length) return false;
        const id = this.beachById(beachId) ? beachId : null;
        this.applyToSelectedLayers(layer => {
            if ((layer.type || 'screen') === 'screen') layer.beachId = id;
        });
        this._circuitTailCache = null;
        this.updateLayers(screens, true, 'Set Beach');
        this.renderLayers();
        return true;
    }

    // "+ New beach…" from the menu: prompt for a name, make the beach
    // (createBeach with a null action takes no entry of its own - the same
    // shape wireBeachPicker gives the picker's last entry) and put the
    // selection on it, so the create-and-put is one undo: Ctrl+Z takes the
    // screens back off it AND takes the beach away, because the snapshot
    // before the 'Set Beach' entry is the project without that beach.
    // Resolves to the beach, or null when the prompt was canceled or
    // blank or nothing is selected.
    async putSelectionOnNewBeach() {
        if (!this.getSelectedScreenLayers().length) return null;
        const name = ((await this.appPrompt(_t('New beach name:'), '', { id: 'beach-name-modal', title: _t('New beach') })) || '').trim();
        if (!name) return null;
        const beach = await this.createBeach(name, null);
        if (!beach) return null;
        // The adoption inside createBeach replaced the layer objects;
        // putSelectionOnBeach re-reads the selection off the new ones.
        this.putSelectionOnBeach(beach.id);
        return beach;
    }

    // ---- the right-click menu (2026-09-15) ----------------------------------

    // "Put on beach", armed by showContextMenu whenever one or more SCREEN
    // layers are selected - on the canvas or on a Screens panel row - and
    // never over the hardware dock (a chip is hardware, not a screen).
    // Answers null (no item) or the submenu's content: one entry per beach
    // in the project's order, `checked` on the beach the WHOLE selection
    // already stands on (a mixed selection checks nothing), and the
    // "+ New beach…" entry. With no beaches the submenu holds only that.
    _prepareBeachMenu(x, y) {
        const under = document.elementFromPoint(x, y);
        if (under && under.closest && under.closest('#hardware-dock')) return null;
        const screens = this.getSelectedScreenLayers();
        if (!screens.length) return null;
        // where each screen IS pulled (a group member rides its group's
        // beach - screenBeachId), not only what was picked on it
        const at = (l) => (typeof this.screenBeachId === 'function' ? this.screenBeachId(l) : l.beachId) || null;
        const first = at(screens[0]);
        const same = screens.every(l => at(l) === first);
        const tip = (beach) => (screens.length !== 1
            ? _t('Put these {n} screens on {beach}. One undoable step.', { n: screens.length, beach })
            : screens[0].name ? _t('Put {name} on {beach}. One undoable step.', { name: screens[0].name, beach })
                : _t('Put this screen on {beach}. One undoable step.', { beach }));
        const entries = this.getBeaches().map(b => ({
            label: b.name || b.id,
            checked: same && first === b.id,
            title: tip(b.name || b.id),
            run: () => this.putSelectionOnBeach(b.id),
        }));
        return {
            entries,
            newBeach: {
                label: _t('+ New beach…'),
                title: _t('Make a beach and put the selection on it. One undoable step.'),
                run: () => this.putSelectionOnNewBeach(),
            },
        };
    }

    // Write the submenu's rows from what _prepareBeachMenu answered: the
    // beaches as beach-<n> (checked where `checked`), a divider when there
    // are any, then "+ New beach…" as beach-new. Dispatched through
    // handleMenuAction like every hw-<n> slot.
    _fillBeachSubmenu(sub, beach) {
        if (!sub) return;
        sub.innerHTML = '';
        if (!beach) return;
        const row = (action, en) => {
            const item = document.createElement('div');
            item.className = 'menu-option' + (en.checked ? ' menu-checked' : '');
            item.dataset.action = action;
            item.textContent = en.label;
            item.title = en.title || '';
            sub.appendChild(item);
            return item;
        };
        (beach.entries || []).forEach((en, i) => row(`beach-${i}`, en));
        if ((beach.entries || []).length) {
            const div = document.createElement('div');
            div.className = 'menu-divider';
            sub.appendChild(div);
        }
        row('beach-new', beach.newBeach);
    }

    // Called from loadLayerToInputs: show the selection's beach.
    loadBeachPicker(layers) {
        const select = document.getElementById('layer-beach');
        if (!select) return;
        const list = Array.isArray(layers) ? layers : [];
        // a group member shows the beach its group is pulled to
        const at = (l) => (typeof this.screenBeachId === 'function' ? this.screenBeachId(l) : l.beachId) || null;
        const first = list.length ? at(list[0]) : null;
        const mixed = list.some(l => at(l) !== first);
        this.fillBeachPicker(select, first, mixed);
    }

    // ---- the BEACHES line in the Screens panel ------------------------------

    // One row per beach in order: a drag handle to reorder, the name
    // (double-click to rename, the panel's idiom), a count of what is pulled
    // there, and an x to remove it. "+ Add beach" prompts for a name.
    renderBeaches() {
        const host = document.getElementById('beaches-panel');
        if (!host) return;
        host.innerHTML = '';
        const beaches = this.getBeaches();
        const counts = new Map();
        const bump = (id) => { if (id) counts.set(id, (counts.get(id) || 0) + 1); };
        // a screen counts on the beach it is pulled to - a group member on
        // its group's (screenBeachId, 2026-10-01)
        for (const l of ((this.project && this.project.layers) || [])) {
            if (!l || (l.type || 'screen') !== 'screen') { bump(l && l.beachId); continue; }
            bump(typeof this.screenBeachId === 'function' ? this.screenBeachId(l) : l.beachId);
        }
        for (const d of (typeof this.getDistros === 'function' ? this.getDistros() : [])) bump(d && d.beachId);
        for (const proc of ((this.project && this.project.processors) || [])) {
            for (const slot of (proc && proc.slots) || []) {
                for (const box of (slot && slot.card && slot.card.cvts) || []) bump(box && box.beachId);
            }
        }

        const head = document.createElement('div');
        head.className = 'beaches-head';
        head.innerHTML = `<span class="beaches-title">${_h('Beaches')}</span>`
            + '<button type="button" class="btn btn-secondary beaches-add" '
            + `title="${_h('Make a beach: a position the pull sheet lists and the order the binder runs the screens in')}">${_h('+ Add beach')}</button>`;
        head.querySelector('.beaches-add').addEventListener('click', async (e) => {
            e.stopPropagation();
            const name = ((await this.appPrompt(_t('New beach name:'), '', { id: 'beach-name-modal', title: _t('New beach') })) || '').trim();
            if (name) this.createBeach(name);
        });
        host.appendChild(head);

        if (!beaches.length) {
            const empty = document.createElement('div');
            empty.className = 'beaches-empty';
            empty.textContent = _t('No beaches yet. Each screen is its own position until it is put on one.');
            host.appendChild(empty);
            return;
        }

        const list = document.createElement('div');
        list.className = 'beaches-list';
        beaches.forEach((beach, index) => {
            const row = document.createElement('div');
            row.className = 'beach-row';
            row.dataset.beachId = beach.id;
            row.draggable = true;
            const n = counts.get(beach.id) || 0;
            row.innerHTML = `
                <span class="canvas-drag-handle beach-drag-handle" title="${_h('Drag to reorder. The pull sheet and binder run in this order')}">⋮⋮</span>
                <span class="beach-order">${index + 1}</span>
                <input class="beach-name-input" type="text" value="${this._escapeAttr(beach.name || '')}" readonly title="${_h('Double-click to rename')}">
                <span class="beach-count" title="${_h('Screens, distros and boxes on this beach')}">${n ? n : ''}</span>
                <button type="button" class="layer-btn beach-remove" title="${_h('Remove this beach. Whatever is on it goes back to its own position')}">×</button>
            `;
            this._wireBeachRow(row, beach);
            list.appendChild(row);
        });
        host.appendChild(list);
    }

    _wireBeachRow(row, beach) {
        const nameInput = row.querySelector('.beach-name-input');
        const removeBtn = row.querySelector('.beach-remove');

        // The second click opens the edit as well as the dblclick: the line
        // is rebuilt when the server answers a rename, so ending one beach's
        // rename and double-clicking the next can put a new field under the
        // second click, and Firefox sends no dblclick when the two clicks
        // land on different elements. Whichever comes first opens it; the
        // other finds it open.
        //
        // The read-only name is draggable and its dragstart reaches the
        // row's, as on the canvas headers (WebKit may start no ancestor
        // drag from a press on a text field). While it is edited neither the
        // field nor the row is draggable, so a drag in the field selects
        // text instead of moving the beach (helpers.js holdDragOff).
        nameInput.draggable = true;
        let releaseDrag = null;
        const startRename = () => {
            if (!nameInput.readOnly) return;
            nameInput.readOnly = false;
            releaseDrag = holdDragOff(nameInput, row);
            nameInput.classList.add('editing');
            nameInput.focus();
            nameInput.select();
        };
        nameInput.addEventListener('click', (e) => {
            if (nameInput.readOnly && e.detail >= 2) startRename();
        });
        nameInput.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            startRename();
        });
        const endEdit = () => {
            nameInput.readOnly = true;
            nameInput.classList.remove('editing');
            if (releaseDrag) { releaseDrag(); releaseDrag = null; }
        };
        const commitName = () => {
            if (nameInput.readOnly) return;
            endEdit();
            const newName = nameInput.value.trim();
            if (newName && newName !== beach.name) {
                this.renameBeach(beach.id, newName);
            } else {
                nameInput.value = beach.name || '';
            }
        };
        nameInput.addEventListener('blur', commitName);
        // Enter commits here; the blur after it finds the edit closed.
        const endsEdit = nameFieldEnter(nameInput);
        nameInput.addEventListener('keydown', (e) => {
            if (endsEdit(e)) { e.preventDefault(); commitName(); nameInput.blur(); }
            else if (e.key === 'Escape') {
                nameInput.value = beach.name || '';
                endEdit();
                nameInput.blur();
            }
            if (!nameInput.readOnly) e.stopPropagation();
        });

        removeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.removeBeach(beach.id);
        });

        // Drag a row onto another to put it BEFORE that one (moveBeachBefore
        // with a null target puts one last).
        row.addEventListener('dragstart', (e) => {
            if (!nameInput.readOnly) { e.preventDefault(); return; }
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', `beach:${beach.id}`);
            this._dragBeachId = beach.id;
            row.classList.add('dragging');
        });
        row.addEventListener('dragend', () => {
            row.classList.remove('dragging');
            this._dragBeachId = null;
            document.querySelectorAll('.beach-row.drag-target')
                .forEach(el => el.classList.remove('drag-target'));
        });
        row.addEventListener('dragover', (e) => {
            if (!this._dragBeachId || this._dragBeachId === beach.id) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            row.classList.add('drag-target');
        });
        row.addEventListener('dragleave', (e) => {
            if (!row.contains(e.relatedTarget)) row.classList.remove('drag-target');
        });
        row.addEventListener('drop', (e) => {
            row.classList.remove('drag-target');
            const dragged = this._dragBeachId;
            if (!dragged || dragged === beach.id) return;
            e.preventDefault();
            this.moveBeachBefore(dragged, beach.id);
        });
    }

    // Reorder: `id` goes just before `targetId` (null: to the end).
    moveBeachBefore(id, targetId) {
        const ids = this.getBeaches().map(b => b.id);
        if (!ids.includes(id) || (targetId != null && !ids.includes(targetId))) return false;
        const rest = ids.filter(x => x !== id);
        const at = targetId == null ? rest.length : rest.indexOf(targetId);
        rest.splice(at, 0, id);
        if (rest.join('|') === ids.join('|')) return false;
        this.reorderBeaches(rest);
        return true;
    }
}

for (const k of Object.getOwnPropertyNames(_Beaches.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Beaches.prototype, k));
    }
}
