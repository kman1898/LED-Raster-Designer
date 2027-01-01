// app-dock-cable-sheets: the dock's cable sheets - a multi box or a data
// device flipped into a per-tail / per-port table where cable lengths and
// connectors are typed, the per-socket per-socket checkbox marks, and the localStorage
// memory of which face a box shows. Moved verbatim out of app-dock.js and
// attached to the prototype via the carrier class.
import { LEDRasterApp } from './app-core.js';
import { escapeCovered } from './helpers.js';
import { fiberStrandName, FIBER_STRAND_SUGGESTIONS, TAC_CONNECTORS, COPPER_LINK_KINDS,
         FIBER_EXTENSION_KINDS, FIBER_EXTENSION_CONNECTORS, CAT_SNAKE_CHANNELS,
         MTP_BREAKOUT_CONNECTORS } from './app-fiber.js';
import { MTP_SEE_MAP, mtpPolarityWord } from './mtp-polarity.js';

// The sheets' own font (style.css .hw-dock-cablesheet table), and what a
// control draws beside its text, in px: a text box's rim and padding, a
// list's with its arrow, and a Snake list's, whose text runs closer to it.
const SHEET_MONO = '10.5px ui-monospace, Menlo, monospace';
const SHEET_FIELD_PX = 14;
const SHEET_LIST_PX = 30;
const SNAKE_FACE_PX = 28;

class _DockCableSheets {
    // ── the box's cable sheet ─────────────────────────────────────────────
    //
    // "we need to be able to add cables to each circuit on the distro
    // besides just soca length or l620 length etc. like say circuit 1 needs
    // a 10ft true 1 and circuit 2 needs 6ft and 3/4 need nothing and 5
    // needs 6ft and 6 needs a 10 ft. since we are going to have those pdf
    // docs we need to be able to have that info if i want to add it."
    // (user, 2026-09-06). The fact is per circuit - a length (in the show's
    // unit, feet or meters - app-cable-units.js) and a
    // connector that follows the box unless changed - stored on the holder
    // screen (powerCircuitCables, app-power.js). This is where it gets
    // typed: the box flips into a sheet, one row per tail, and Tab walks
    // the length column so six cables is one open. Which face a box shows
    // is a viewing choice, remembered per box in localStorage and never in
    // the project - the same doctrine the fold state follows.

    _cableSheetKey(distroId, n) {
        return `lrd_cable_sheet_${distroId}_${n}`;
    }

    _cableSheetOpen(distroId, n) {
        try {
            return localStorage.getItem(this._cableSheetKey(distroId, n)) === '1';
        } catch (_) {
            return false;
        }
    }

    _setCableSheetOpen(distroId, n, open) {
        try {
            if (open) localStorage.setItem(this._cableSheetKey(distroId, n), '1');
            else localStorage.removeItem(this._cableSheetKey(distroId, n));
        } catch (_) { /* no storage: the flip lasts the render */ }
    }

    // A NEW DISTRO STARTS WITH EVERY SHEET DOWN AND EVERY SECTION OPEN,
    // the power side of _forgetHardwareViews. A multi's cable sheet and the
    // distro's folds are remembered under the distro's id, and distro ids
    // come back: a new one takes the next number after the highest
    // (addDistro), so removing DISTRO 2 and adding one hands "d2" out
    // again, and so do undo and every new show. So the memory goes with
    // the distro: every power render forgets the keys of distros not in
    // the project, an add forgets its new id's (`ids`), and another show
    // opening or File > New forgets them all (`all`). A reload keeps them.
    _forgetDistroViews({ all = false, ids = null } = {}) {
        const live = new Set();
        if (!all) {
            const fresh = new Set((ids || []).map(String));
            ((this.project && this.project.distros) || []).forEach(d => {
                if (d && !fresh.has(String(d.id))) live.add(String(d.id));
            });
        }
        const patterns = [
            /^lrd_cable_sheet_(.+)_\d+$/,
            /^lrd_distro_cable_list_(.+)$/,
            /^ledRasterPanelCollapsed_hwdock-distro-(.+)$/,
            /^ledRasterPanelCollapsed_hwdock-multi-(.+)-\d+$/,
            /^ledRasterPanelCollapsed_hwdock-twofer-(.+)-\d+$/,
            /^ledRasterPanelCollapsed_hwdock-drow-([^-]+)-.+$/,
        ];
        try {
            const gone = [];
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i) || '';
                for (const re of patterns) {
                    const m = re.exec(k);
                    if (m && !live.has(m[1])) { gone.push(k); break; }
                }
            }
            gone.forEach(k => localStorage.removeItem(k));
        } catch (_) { /* no storage: nothing was remembered */ }
    }

    _dockBuildCableSheetButton(d, n) {
        const open = this._cableSheetOpen(d.id, n);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'hw-dock-cablebtn' + (open ? ' hw-dock-cablebtn-on' : '');
        btn.textContent = '≡';
        btn.title = open
            ? _t('Cable sheet. Click to show the chips again.')
            : _t('Cable sheet: a length and connector per circuit, for the '
                + 'paperwork. Click to flip the chips into the sheet.');
        btn.dataset.lrdField = `power-cable-sheet-${d.id}-${n}`;
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            this._setCableSheetOpen(d.id, n, !open);
            this.renderHardwareDock();
        });
        return btn;
    }

    // ── the distro's cable list ───────────────────────────────────────────
    //
    // "the distro thing is just a window that allows the lists of all cable
    // lengths and extensions" (owner, 2026-11-24): the processor's cable
    // list (_dockBuildProcCableSheet) on the power side. A ≡ on the distro's
    // header opens ONE list under it, outside every fold: its power in, a
    // two-fer's home run, each multi's home run and its circuit cables (the
    // multi's own sheet, built by the same builder from the same rows, so
    // the two cannot drift), and each direct output's cable. A length typed
    // here is the same stored entry the multi's header, its sheet or the
    // chip types. Nothing else changes: the chips stay chips and each
    // multi's own ≡ stays as it is. Which lists are open is a viewing
    // choice, remembered per distro in localStorage and never in the
    // project, the same doctrine as the processor's list; it goes with the
    // distro (_forgetDistroViews).

    _distroListKey(distroId) {
        return `lrd_distro_cable_list_${distroId}`;
    }

    _distroListOpen(distroId) {
        try {
            return localStorage.getItem(this._distroListKey(distroId)) === '1';
        } catch (_) {
            return false;
        }
    }

    _setDistroListOpen(distroId, open) {
        try {
            if (open) localStorage.setItem(this._distroListKey(distroId), '1');
            else localStorage.removeItem(this._distroListKey(distroId));
        } catch (_) { /* no storage: the list lasts the render */ }
    }

    // The distro's ≡: the processor ≡'s look (the multi's keycap), its
    // own class so nothing reading "a multi's ≡" finds it.
    _dockBuildDistroListButton(d) {
        const open = this._distroListOpen(d.id);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'hw-dock-cablebtn hw-dock-cablebtn-distro'
            + (open ? ' hw-dock-cablebtn-on' : '');
        btn.textContent = '≡';
        btn.title = open
            ? _t('Cable list of every cable on this distro. Click to close it.')
            : _t('Cable list of every cable on this distro: power in, home runs '
                + 'and circuit cables, folded or open. Click to open it.');
        btn.setAttribute('aria-pressed', String(open));
        btn.dataset.lrdField = `power-distro-list-${d.id}`;
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            this._setDistroListOpen(d.id, !open);
            this.renderHardwareDock();
        });
        return btn;
    }

    // A rebuild that lands a beat after the write, so the Tab or the Enter
    // the change rode lands on a real element (the sheets' own rule).
    _distroListCommitted() {
        this.saveClientSideProperties();
        if (window.canvasRenderer) window.canvasRenderer.render();
        this._rebuildAfterGesture(() => this.renderHardwareDock());
    }

    // One length field of the list: the show's unit after it, the commit
    // on change (Enter releases the field, so it lands as a change too).
    _distroListLength(key, value, title, commit) {
        const td = document.createElement('td');
        const ft = document.createElement('input');
        ft.type = 'text';
        ft.inputMode = 'decimal';
        ft.className = 'hw-dock-cable-ft';
        ft.value = value == null ? '' : String(value);
        ft.dataset.lrdField = key;
        ft.title = title;
        ft.addEventListener('change', () => commit(ft.value.trim()));
        td.appendChild(ft);
        td.appendChild(document.createTextNode(` ${this.cableUnitAbbr()}`));
        return td;
    }

    // Tab and Shift+Tab walk a sheet's length column: `ft` joins `list`,
    // the fields in row order. Past either end Tab is the page's own.
    _walkLengths(ft, list) {
        ft.addEventListener('keydown', (e) => {
            if (e.key !== 'Tab') return;
            const i = list.indexOf(ft);
            const next = list[e.shiftKey ? i - 1 : i + 1];
            if (!next) return;
            e.preventDefault();
            next.focus();
            if (typeof next.select === 'function') next.select();
        });
        list.push(ft);
    }

    // One powered breakout box as a row of a cable sheet (app-box-power.js):
    // its name, where it is powered from, its cable's length and the cable.
    // `row` is one of boxPowerCircuitRows / boxPowerTailRows, `no` the
    // number in the first column ('' under a circuit's own row). It edits
    // the record the box's own gear does (setBoxPowerCable).
    _dockBoxCableRow(row, no, lengths) {
        const box = row.entry.box;
        const cable = this.boxPowerCable(box.id);
        const commit = (patch) => {
            if (this.setBoxPowerCable(box.id, patch, { afterGesture: true })) return;
            // refused, no length, or the one already stored: the field goes
            // back to the cable kept
            this._rebuildAfterGesture(() => this.renderHardwareDock());
        };
        const tr = document.createElement('tr');
        tr.className = `hw-dock-cable-box hw-dock-cable-box-in${row.depth}`;
        tr.dataset.boxId = box.id;
        const cell = (text, className) => {
            const td = document.createElement('td');
            td.className = className || '';
            td.textContent = text;
            tr.appendChild(td);
            return td;
        };
        cell(no);
        // text that stays on one line up to `ch` letters, and past that
        // folds at a space where the tray is narrow
        const fold = (text, className, ch) => {
            const td = cell('', className);
            const span = document.createElement('span');
            span.className = 'hw-dock-cable-fold';
            span.style.minWidth = `${Math.min(ch, text.length)}ch`;
            span.textContent = text;
            td.appendChild(span);
            td.title = row.title;
        };
        fold(this.boxPowerTitle(box), 'hw-dock-cable-box-name', 11);
        fold(row.where, 'hw-dock-cable-who', 13);
        const len = this._distroListLength(`box-power-ft-${box.id}`, this.boxPowerLengthValue(cable),
                                           this.boxPowerLengthTitle(cable), (val) => commit({ ft: val }));
        this._walkLengths(len.querySelector('input'), lengths);
        tr.appendChild(len);
        const options = this.boxPowerCableOptions(box, row.entry.at.kind === 'chain');
        const plug = cell('');
        const title = _t("The cable to the box's power inlet.");
        if (options.length > 1) {
            const sel = document.createElement('select');
            sel.className = 'hw-dock-cable-connector';
            sel.dataset.lrdField = `box-power-cable-${box.id}`;
            options.forEach(o => {
                const op = document.createElement('option');
                op.value = o.id;
                op.textContent = o.name;
                sel.appendChild(op);
            });
            sel.value = cable.id;
            sel.title = title;
            sel.addEventListener('change', () => commit({ cable: sel.value }));
            plug.appendChild(sel);
        } else {
            plug.textContent = cable.name;
            plug.title = title;
        }
        return tr;
    }

    // A small sheet of `cols` headings and `rows`: { cells: [text], len:
    // { key, value, title, commit }, plug } - the length follows the cells,
    // and `plug`, the connector's text, follows it on a sheet with that column.
    // A breakout box's row is { box, no } (_dockBoxCableRow).
    _distroListTable(cols, rows) {
        const lengths = [];
        const sheet = document.createElement('div');
        sheet.className = 'hw-dock-cablesheet';
        const table = document.createElement('table');
        const head = document.createElement('tr');
        cols.forEach(h => {
            const th = document.createElement('th');
            th.textContent = h;
            head.appendChild(th);
        });
        table.appendChild(head);
        rows.forEach(r => {
            if (r.box) {
                table.appendChild(this._dockBoxCableRow(r.box, r.no, lengths));
                return;
            }
            const tr = document.createElement('tr');
            r.cells.forEach(text => {
                const td = document.createElement('td');
                td.textContent = text == null ? '' : String(text);
                tr.appendChild(td);
            });
            const len = this._distroListLength(r.len.key, r.len.value, r.len.title, r.len.commit);
            this._walkLengths(len.querySelector('input'), lengths);
            tr.appendChild(len);
            if (r.plug !== undefined) {
                const td = document.createElement('td');
                td.textContent = r.plug;
                tr.appendChild(td);
            }
            table.appendChild(tr);
        });
        sheet.appendChild(table);
        return sheet;
    }

    // The list itself, from what the distro's render collected in the
    // tray's order (`parts`: _dockBuildMulti, _dockBuildDirectRow and
    // _dockBuildTwofer each note what they drew). Every data-lrd-* key in
    // it is prefixed with the distro's, so a field has ONE key on the page
    // while the multi's own sheet is open too (focus restore and the
    // guides find a field by its key).
    _dockBuildDistroList(d, parts) {
        const wrap = document.createElement('div');
        wrap.className = 'hw-dock-proc-sheet hw-dock-distro-list';
        wrap.dataset.lrdDistroList = d.id;
        const section = (heading, id, content) => {
            const sec = document.createElement('div');
            sec.className = 'hw-dock-proc-sheet-sec';
            sec.dataset.lrdDistroListSec = id;
            const head = document.createElement('div');
            head.className = 'hw-dock-proc-sheet-head';
            head.textContent = heading;
            sec.appendChild(head);
            content.forEach(c => sec.appendChild(c));
            wrap.appendChild(sec);
        };
        const unitWord = this.cableUnitWord();
        // the power in: the cable that powers the distro (app-services.js)
        if (typeof this.feederTypeOf === 'function') {
            const t = this.feederTypeOf(d);
            const src = typeof this.feederSourceText === 'function' ? this.feederSourceText(d) : null;
            section(_t('Power in'), 'power-in', [this._distroListTable([_t('cable'), _t('from'), _t('length')], [{
                cells: [t.words, src || ''],
                len: {
                    key: `distro-feeder-ft-${d.id}`,
                    value: d.feeder && d.feeder.ft != null ? d.feeder.ft : '',
                    title: _t("The power in's length in {unit}. Blank = no length.", { unit: unitWord })
                        + this.cableStockHint(d.feeder && d.feeder.ft, 'feeder'),
                    commit: (val) => {
                        if (this.setDistroFeeder(d.id, { ft: val })) this._distroListCommitted();
                        else this._rebuildAfterGesture(() => this.renderHardwareDock());
                    },
                },
            }])]);
        }
        parts.forEach(p => {
            if (p.kind === 'twofer') {
                section(_t('{name} two-fer', { name: p.name }), `twofer:${p.output}`, [this._distroListTable(
                    [_t('cable'), _t('length')], [{
                        cells: [_t('home run, {distro} to the splitter', { distro: this.distroLabel(d) })],
                        len: {
                            key: `twofer-home-run-${d.id}-${p.output}`,
                            value: p.homeRun || '',
                            title: _t('The home run from {distro} to the two-fer, one Socapex, in {unit}.',
                                      { distro: this.distroLabel(d), unit: unitWord })
                                + this.cableStockHint(p.homeRun, 'multi'),
                            commit: (val) => {
                                if (this.setTwoferHomeRun(d.id, p.output, val)) {
                                    this._distroListCommitted();
                                }
                            },
                        },
                    }])]);
            } else if (p.kind === 'multi' && !p.memberRecs.length) {
                // only breakout boxes are on it: no home run is stored
                section(`${this.distroBoxName(d, p.n)} · ${p.typeName}`, `multi:${p.n}`, [
                    this._dockBuildCableSheet(d, p.n, p.boxSize, p.byTail)]);
            } else if (p.kind === 'multi') {
                const first = p.memberRecs[0];
                const typed = (first.layer.powerSocaNames || {})[first.m.soca];
                const name = typed || (first.s && first.s.name) || this.distroBoxName(d, p.n);
                const value = (first.layer.powerSocaLengths || {})[first.m.soca]
                    || (first.s && first.s.length) || '';
                const home = this._distroListTable([_t('cable'), _t('length')], [{
                    cells: [_t('home run')],
                    len: {
                        key: `power-soca-length-${first.layer.id}-${first.m.soca}`,
                        value,
                        title: _t('The home-run length of this {type}, one run for every screen sharing it, in {unit}.',
                                  { type: p.typeName, unit: unitWord })
                            + this.cableStockHint(value, p.homeKind),
                        // every member at once, as the multi's header writes it
                        commit: (val) => {
                            const took = p.memberRecs.map(({ layer, m }) =>
                                this.setSocaLength(layer, m.soca, val, false));
                            if (took.length && took.every(t => t === false)) {
                                this._rebuildAfterGesture(() => this.renderHardwareDock());
                                return;
                            }
                            this.updateLayers(p.memberRecs.map(r => r.layer), true,
                                              'Set Multi Home Run');
                            this._distroListCommitted();
                        },
                    },
                }]);
                section(`${name} · ${p.typeName}`, `multi:${p.n}`, [
                    home, this._dockBuildCableSheet(d, p.n, p.boxSize, p.byTail)]);
            } else if (p.kind === 'direct') {
                const rows = [];
                p.perBox.forEach(({ box, holders, fed }) => {
                    holders.forEach(h => {
                        const l = (this.project.layers || []).find(x => x.id === h.layerId);
                        if (!l) return;
                        const value = (l.powerSocaLengths || {})[h.soca] || '';
                        const cable = this.directCircuitCable(l, h.circuit);
                        rows.push({
                            cells: [String(box.number), h.label, h.who],
                            len: {
                                key: `direct-length-${l.id}-${h.soca}`,
                                value,
                                title: _t('The cable from {output} to {screen}, in {unit}.',
                                          { output: this.distroBoxName(d, box.number), screen: l.name, unit: unitWord })
                                    + this.cableStockHint(value, 'direct'),
                                commit: (val) => {
                                    if (this.setSocaLength(l, h.soca, val)) this._distroListCommitted();
                                    else this._rebuildAfterGesture(() => this.renderHardwareDock());
                                },
                            },
                            plug: (cable && cable.name)
                                || this.directCableType(this.faceBoxType(d, box).cable, l),
                        });
                        this.boxPowerCircuitRows(l, h.circuit).forEach(b => rows.push({ box: b, no: '' }));
                    });
                    (fed || []).forEach(f => this.boxPowerTailRows(d, box.number, f.tail)
                        .forEach((b, i) => rows.push({
                            box: b, no: i === 0 && !holders.length ? String(box.number) : '' })));
                });
                if (rows.length) {
                    // the connector column is there where a box's cable is
                    const boxes = rows.some(r => r.box);
                    if (!boxes) rows.forEach(r => { delete r.plug; });
                    section(p.heading, `direct:${p.rowId}`, [this._distroListTable(
                        [_t('no.'), _t('circuit'), _t('screen'), _t('cable'), ...(boxes ? [_t('connector')] : [])], rows)]);
                }
            }
        });
        const ns = `distrolist-${d.id}-`;
        [wrap, ...wrap.querySelectorAll('*')].forEach(el => {
            Object.keys(el.dataset || {}).forEach(k => {
                if (/^lrd[A-Z]/.test(k) && k !== 'lrdDistroList'
                        && k !== 'lrdDistroListSec') {
                    el.dataset[k] = ns + el.dataset[k];
                }
            });
        });
        return wrap;
    }

    // EVERY DISTRO'S ≡ AT ONCE (owner, 2026-11-24: "We can do the same
    // thing on distros"): the tray header's ≡ in the Power view. It writes
    // each distro's own key (_setDistroListOpen), so a click here is
    // exactly a click on each distro's ≡ and each one agrees after. It
    // reads pressed in while every list is open, and then closes them;
    // otherwise it opens the ones still closed.
    _allDistroListsOpen() {
        const ds = this.getDistros ? this.getDistros() : [];
        return ds.length > 0 && ds.every(d => this._distroListOpen(d.id));
    }

    _setAllDistroListsOpen(open) {
        const ds = this.getDistros ? this.getDistros() : [];
        ds.forEach(d => this._setDistroListOpen(d.id, open));
        sendClientLog('distro_cable_lists_all', { open, distros: ds.map(d => d.id) });
        this.renderHardwareDock();
    }

    _renderDistroListsAllButton() {
        const btn = document.getElementById('hw-dock-distro-lists');
        if (!btn) return;
        const any = (this.getDistros ? this.getDistros() : []).length > 0;
        const open = any && this._allDistroListsOpen();
        // never hidden, so nothing on the header shifts as distros come
        // and go; with no distro it is simply off
        btn.disabled = !any;
        btn.classList.toggle('hw-dock-cablebtn-on', open);
        btn.setAttribute('aria-pressed', String(open));
        btn.setAttribute('aria-label', open
            ? _t("Close every distro's cable list")
            : _t("Open every distro's cable list"));
        btn.dataset.tooltip = !any
            ? _t("Cable lists, Opens every distro's cable list at once. Add a distro and there is one to open.")
            : open
                ? _t("Cable lists, Every distro's cable list is open. Click to close them all. Each distro's own ≡ still opens or closes one.")
                : _t("Cable lists, Open every distro's cable list at once: power in, home runs and circuit cables. "
                    + "Each distro's own ≡ still opens or closes one.");
    }

    // One box's sheet: the quick fills on top, then tail · circuit ·
    // screen · ft · connector, a free tail as a dim row with no fields,
    // each breakout box a circuit powers as a row of its own (a circuit's
    // start and ends right under it, a chain in its order; owner: "we need
    // XD box extension lengths added to power area", 2026-12-15),
    // totals under the rows (this box's pull list: count by length and
    // connector). Each commit - one length, one connector, one quick fill
    // - is ONE 'Set Circuit Cable' entry; the DOM restates a macrotask
    // later so the Tab the change rode lands on a real element
    // (_rebuildAfterGesture). The controls sit ABOVE the rows on both
    // sheets ("move snake and quick fill to the top", 2026-09-07).
    _dockBuildCableSheet(d, n, boxSize, byTail) {
        // The sheet names the unit by its type - "this Multi 208" - the way
        // the type chip does; no generic noun (2026-09-07).
        const typeName = this.distroBoxType(d, n).type.name;
        const sheet = document.createElement('div');
        sheet.className = 'hw-dock-cablesheet';
        const table = document.createElement('table');
        const thead = document.createElement('tr');
        // NO. is the circuit's number on this unit (the header names the unit).
        [_t('no.'), _t('circuit'), _t('screen'), _t('cable'), _t('connector')].forEach(h => {
            const th = document.createElement('th');
            th.textContent = h;
            thead.appendChild(th);
        });
        table.appendChild(thead);
        const layerOf = (id) => (this.project.layers || [])
            .find(l => l.id === id);
        const connectors = this.getPowerCableConnectors();
        const held = [];   // {layer, circuit, tiles} - every circuit on this box
        const ftInputs = [];
        const boxes = [];  // every powered breakout box listed, in row order
        const listBox = (row, no) => {
            boxes.push(row.entry.box.id);
            table.appendChild(this._dockBoxCableRow(row, no, ftInputs));
        };
        const commit = (layer, circuit, ft, connector) => {
            const changed = this.setCircuitCable(
                layer, circuit, { ft, connector: connector || null });
            if (!changed) {
                // A locked screen or a length that is no length refused it
                // (the setter said why), or "30m" converted to the figure
                // already stored: redraw so the row shows the cable kept.
                this._rebuildAfterGesture(() => this.renderHardwareDock());
                return;
            }
            this.saveClientSideProperties();
            if (window.canvasRenderer) window.canvasRenderer.render();
            this._rebuildAfterGesture(() => this.renderHardwareDock());
        };
        for (let t = 1; t <= boxSize; t++) {
            const holders = byTail.get(t) || [];
            // the breakout boxes fed straight off it (app-box-power.js)
            const fed = this.boxPowerTailRows(d, n, t);
            if (!holders.length && fed.length) {
                fed.forEach((row, i) => listBox(row, i === 0 ? String(t) : ''));
                continue;
            }
            if (!holders.length) {
                const tr = document.createElement('tr');
                tr.className = 'hw-dock-cable-free';
                const td0 = document.createElement('td');
                td0.textContent = String(t);
                tr.appendChild(td0);
                const td1 = document.createElement('td');
                td1.textContent = _t('free');
                td1.colSpan = 4;
                tr.appendChild(td1);
                table.appendChild(tr);
                continue;
            }
            holders.forEach((h, hi) => {
                const layer = layerOf(h.layerId);
                if (!layer) return;
                held.push({ layer, circuit: h.circuit, tiles: h.tiles });
                const stored = (layer.powerCircuitCables || {})[h.circuit]
                    || null;
                const tr = document.createElement('tr');
                const td0 = document.createElement('td');
                td0.textContent = hi === 0 ? String(t) : '';
                tr.appendChild(td0);
                const td1 = document.createElement('td');
                td1.textContent = h.label;
                tr.appendChild(td1);
                const td2 = document.createElement('td');
                td2.className = 'hw-dock-cable-who';
                td2.textContent = h.who;
                tr.appendChild(td2);

                // The length: blank is no cable. Tab walks THIS column -
                // the sheet exists so six cables is one open - and the
                // connector stays a click away for the odd one.
                const td3 = document.createElement('td');
                // Text, so a length in the other unit can be typed and
                // converted ("30m" in a feet show, readTypedLength).
                const ft = document.createElement('input');
                ft.type = 'text';
                ft.inputMode = 'decimal';
                ft.placeholder = '';
                ft.className = 'hw-dock-cable-ft';
                ft.value = stored && Number(stored.ft) > 0
                    ? String(stored.ft) : '';
                ft.dataset.lrdField = `power-cable-ft-${layer.id}-${h.circuit}`;
                // The field keeps what was typed; the tooltip says how the
                // show's cable stock writes it out (cableStockHint).
                ft.title = _t('Length in {unit}. Blank = no cable.', { unit: this.cableUnitWord() })
                    + this.cableStockHint(stored && stored.ft, 'circuit');
                td3.appendChild(ft);
                td3.appendChild(document.createTextNode(` ${this.cableUnitAbbr()}`));
                tr.appendChild(td3);

                const td4 = document.createElement('td');
                const sel = document.createElement('select');
                sel.className = 'hw-dock-cable-connector';
                sel.dataset.lrdField =
                    `power-cable-connector-${layer.id}-${h.circuit}`;
                // what a blank pick prints: the box's tail connector, or on a
                // direct output the cable outlet to panel ("Edison → TRUE1")
                let follows = this.cableConnectorName(
                    this.boxTailConnector(d, n, layer)) || '';
                const direct = typeof this.faceBox === 'function' ? this.faceBox(d, n) : null;
                if (direct && direct.kind === 'direct') follows = this.directCableType(follows, layer);
                const blank = document.createElement('option');
                blank.value = '';
                // The plug first: the select is narrow, and "follows Multi
                // 208 (TRUE1)" cut the TRUE1 off, then "TRUE1 (follows
                // Socapex 208V)" cut the box off (QA 1.6.0-beta.4). The
                // plug and "default"; the title says what it follows.
                blank.textContent = follows
                    ? _t('{connector} (default)', { connector: follows }) : _t('follows {type}', { type: typeName });
                sel.appendChild(blank);
                connectors.forEach(c => {
                    const o = document.createElement('option');
                    o.value = c.id;
                    o.textContent = c.name;
                    sel.appendChild(o);
                });
                sel.value = stored && stored.connector
                    && connectors.some(c => c.id === stored.connector)
                    ? stored.connector : '';
                sel.title = _t('The plug on this cable. Follows the {type} unless changed, so only the odd one needs picking.', { type: typeName });
                td4.appendChild(sel);
                tr.appendChild(td4);

                ft.addEventListener('change', () => {
                    commit(layer, h.circuit, ft.value.trim(), sel.value);
                });
                sel.addEventListener('change', () => {
                    commit(layer, h.circuit, ft.value.trim(), sel.value);
                });
                this._walkLengths(ft, ftInputs);
                table.appendChild(tr);
                this.boxPowerCircuitRows(layer, h.circuit).forEach(row => listBox(row, ''));
            });
            // a box and a screen on one circuit: the clash the chip shows
            fed.forEach(row => listBox(row, ''));
        }
        // This box's pull list, the way the packet's back page counts it:
        // by length and connector. A flat readout, not a control.
        const counts = new Map();
        held.forEach(({ layer, circuit }) => {
            const own = this.powerCircuitCable(layer, circuit);
            if (!own) return;
            // a circuit alone on a direct output: its cable is the output's
            // one cable, from the direct-output stock (directCircuitCable)
            const c = this.directCircuitCable(layer, circuit) || own;
            counts.set(c.text, (counts.get(c.text) || 0) + 1);
        });
        // (a box plugged straight in, its length blank, has no cable)
        boxes.forEach(id => {
            const text = this.boxPowerCableText(this.boxPowerCable(id));
            if (text) counts.set(text, (counts.get(text) || 0) + 1);
        });
        const tot = document.createElement('tr');
        tot.className = 'hw-dock-cable-total';
        const tl = document.createElement('td');
        tl.colSpan = 3;
        tl.textContent = _t('this {type}', { type: typeName });
        tot.appendChild(tl);
        const tv = document.createElement('td');
        tv.colSpan = 2;
        // (each count whole on its line: a long total folds between them)
        const list = document.createElement('div');
        list.className = 'hw-dock-cable-counts';
        [...counts.entries()].forEach(([k, v], i) => {
            if (i) list.appendChild(document.createTextNode(' · '));
            const count = document.createElement('span');
            count.textContent = `${v} × ${k}`;
            list.appendChild(count);
        });
        if (!counts.size) list.textContent = _t('no cables');
        tv.appendChild(list);
        tot.appendChild(tv);
        table.appendChild(tot);
        sheet.appendChild(table);

        // Quick fill: every held circuit on THIS box that feeds a cabinet
        // gets the one length (its connector pick untouched), or forgets
        // its cable. A circuit with no cabinet on it (a hand-drawn one
        // whose cabinets were all removed: the plan's `tiles` is 0) takes
        // no length, the way the data fill skips an empty port (owner,
        // 2026-11-16: "this also happens on power and should not fill
        // empty ones"); none still clears it. ONE entry. Above the table,
        // the data sheet's order.
        const quick = document.createElement('div');
        quick.className = 'hw-dock-cable-quick';
        const cap = document.createElement('span');
        cap.textContent = _t('Quick fill:');
        quick.appendChild(cap);
        // The one write every fill on this sheet makes - a fixed button's
        // length, the typed one's, or null to forget: every held circuit
        // (a length only where it feeds a cabinet), ONE updateLayers over
        // the layers it touched.
        const apply = (ft) => {
            const touched = new Set();
            held.forEach(({ layer, circuit, tiles }) => {
                if (ft !== null && !(tiles > 0)) return;
                const cur = (layer.powerCircuitCables || {})[circuit];
                const changed = this.setCircuitCable(layer, circuit,
                    ft === null ? null
                        : { ft, connector: cur ? cur.connector : null },
                    false);
                if (changed) touched.add(layer);
            });
            if (!touched.size) return;
            this.saveClientSideProperties();
            this.updateLayers([...touched], true, 'Set Circuit Cable');
            if (window.canvasRenderer) window.canvasRenderer.render();
            this._rebuildAfterGesture(() => this.renderHardwareDock());
        };
        const fill = (label, ft, title) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn hw-dock-btn';
            b.textContent = label;
            b.title = title;
            b.dataset.lrdField =
                `power-cable-fill-${d.id}-${n}-${ft === null ? 'none' : ft}`;
            b.addEventListener('click', (e) => {
                e.stopPropagation();
                apply(ft);
            });
            return b;
        };
        // The first fill is the Power cable preference (10' as shipped),
        // read here where the cables are made; the 6' beside it stays
        // unless the preference is 6' itself. In a meters show the same
        // two in meters: the preference (3 m as shipped) and 2 m (6' to
        // the nearest meter).
        // what every fill's title ends on
        const ending = (boxes.length ? ` ${_t('Breakout box cables are left alone.')}` : '') + ` ${_t('One undo step.')}`;
        const gets = (ft) => _t('Every circuit with panels on this {type} gets a {length} cable. Empty circuits are left alone.',
                                { type: typeName, length: this.cableLengthWords(ft) }) + ending;
        const prefFt = this.defaultPowerCableFt();
        const second = this.cableUnit() === 'm' ? 2 : 6;
        quick.appendChild(fill(_t('all {length}', { length: this.cableLengthText(prefFt) }), prefFt, gets(prefFt)));
        if (prefFt !== second) {
            quick.appendChild(fill(_t('all {length}', { length: this.cableLengthText(second) }), second, gets(second)));
        }
        quick.appendChild(fill(_t('none'), null,
            _t('Every circuit on this {type} forgets its cable.', { type: typeName }) + ending));
        // ...and a length of the user's own, after the fixed ones ("adding
        // quick fill of any length I choose would be nice for cable
        // sheets", 2026-09-24): the same write as the buttons beside it.
        this._cableQuickAny(quick, `power-cable-fill-any-${d.id}-${n}`, _t('all'),
            _t('Every circuit with panels on this {type} gets the typed length. Empty circuits are left alone.', { type: typeName })
            + ending, apply);
        sheet.insertBefore(quick, table);
        return sheet;
    }

    // A typed length beside a row's fixed fills - the number box and the
    // button that fires it (Enter in the box does the same). The box
    // takes what a row's own length field takes (in the show's unit), and
    // refuses what it refuses: blank, zero, a minus or text write nothing
    // and the box goes back to the last length it filled with (blank if
    // none) - `none` is the button for forgetting, so a refusal never
    // clears anything. The last accepted length rides in memory per box
    // so the rebuild after a fill shows it again, the length in force.
    _cableQuickAny(row, key, label, title, run) {
        const memo = this._cableQuickAnyFt || (this._cableQuickAnyFt = {});
        const box = document.createElement('input');
        box.type = 'text';
        box.inputMode = 'decimal';
        box.placeholder = this.cableUnitAbbr();
        box.className = 'hw-dock-cable-ft';
        box.value = memo[key] ? String(memo[key]) : '';
        box.dataset.lrdField = key;
        box.title = _t('A length of your own, in {unit}. Enter, or the button beside it, fills with it.', { unit: this.cableUnitWord() });
        const go = () => {
            // read the way every typed length is: "30m" in a feet show
            // fills with 98.4, said; text that is no length is refused
            const read = this.readTypedLength(box.value.trim(), 'cable');
            const ft = read.n;
            if (!read.ok || ft === null) {
                box.value = memo[key] ? String(memo[key]) : '';
                if (read.ok) this._dockSay(_t('Type a length in {unit} first.', { unit: this.cableUnitWord() }));
                return;
            }
            memo[key] = ft;
            run(ft);
        };
        box.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            e.stopPropagation();
            go();
        });
        row.appendChild(box);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn hw-dock-btn';
        b.textContent = label;
        b.title = title;
        b.dataset.lrdField = `${key}-btn`;
        b.addEventListener('click', (e) => {
            e.stopPropagation();
            go();
        });
        row.appendChild(b);
    }


    // ── data cables: the sheet, the sweep and the brackets ───────────────
    //
    // "we need to have the same option for data homeruns. we can combine
    // ports into a snake as well as adding lengths to each if not snakes."
    // (user, 2026-09-06). Of mocks/snake-mock.html the pick was "B to
    // form it and A to type it but can be made with both": the Alt-sweep
    // across port chips (the canvas 2fer's own gesture) forms a snake by
    // right-click, and the ≡ on a card's or box's header flips its chips
    // into a cable sheet that types names, home runs and the loose ports'
    // lengths - the power sheet transposed. The stores live on the
    // hardware record (app-processors.js, the data cable model); this is
    // where they are read and typed. Which face a record shows is a
    // viewing choice, remembered per record in localStorage and never in
    // the project - the fold state's doctrine.

    _dataCableSheetKey(owner) {
        return `lrd_data_cable_sheet_${owner.kind}_${owner.id}`;
    }

    _dataCableSheetOpen(owner) {
        try {
            return localStorage.getItem(this._dataCableSheetKey(owner)) === '1';
        } catch (_) {
            return false;
        }
    }

    _setDataCableSheetOpen(owner, open) {
        try {
            if (open) localStorage.setItem(this._dataCableSheetKey(owner), '1');
            else localStorage.removeItem(this._dataCableSheetKey(owner));
        } catch (_) { /* no storage: the flip lasts the render */ }
    }

    // A NEW CARD OR BOX STARTS WITH ITS SHEET DOWN AND ITS SECTION UNFOLDED
    // (owner, beta.4: a new MX 4x10G and CVT10 came up with their cable
    // sheets open "as if leftover from another system"). Both memories are
    // keyed by the record's id, and ids are not forever: every show numbers
    // its hardware from 1, and undo rewinds the counter, so an add undone
    // and made again hands out the same id. So the memory goes with the
    // record: _applyProcessorState calls this with every tree it adopts,
    // and a key whose card or box is not in that tree goes - a removed
    // record, an add undone. `all` (another show opening, File > New)
    // forgets every card's and box's; a plain page reload keeps them.
    _forgetHardwareViews(resolved, all = false) {
        const live = new Set();
        if (!all) {
            (resolved || []).forEach(p => (p.slots || []).forEach(s => {
                // the processor's own cable list (_dockBuildProcCableSheet)
                live.add(`proc:${p.id}`);
                if (!s.card) return;
                live.add(`card:${s.card.id}`);
                (s.card.cvts || []).forEach(c => live.add(`cvt:${c.id}`));
            }));
        }
        const patterns = [
            [/^lrd_data_cable_sheet_(card|cvt|proc)_(.+)$/, m => `${m[1]}:${m[2]}`],
            [/^ledRasterPanelCollapsed_hwdock-(card|box)-(.+)$/,
             m => `${m[1] === 'box' ? 'cvt' : 'card'}:${m[2]}`],
        ];
        try {
            const gone = [];
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                for (const [re, owner] of patterns) {
                    const m = re.exec(k || '');
                    if (m && !live.has(owner(m))) gone.push(k);
                }
            }
            gone.forEach(k => localStorage.removeItem(k));
        } catch (_) { /* no storage: nothing was remembered */ }
    }

    _dockBuildDataCableSheetButton(owner) {
        const open = this._dataCableSheetOpen(owner);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'hw-dock-cablebtn hw-dock-cablebtn-data'
            + (open ? ' hw-dock-cablebtn-on' : '');
        btn.textContent = '≡';
        btn.title = open
            ? _t('Cable sheet. Click to show the chips again.')
            : _t('Cable sheet: snakes and home runs per port, for the '
                + 'paperwork. Click to flip into the sheet.');
        btn.dataset.lrdField = `data-cable-sheet-${owner.id}`;
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            this._setDataCableSheetOpen(owner, !open);
            this.renderHardwareDock();
        });
        return btn;
    }

    // Check state for the sheet's "With checked" buttons - in memory, keyed
    // by owner and socket, so it rides the tray's wholesale rebuilds the
    // way the open tile does and dies with the page like every gesture.
    _cableTickKey(owner, socket) {
        return `${owner.kind}:${owner.id}:${socket}`;
    }

    _cableTicked(owner, socket) {
        return !!(this._cableTicks && this._cableTicks.has(
            this._cableTickKey(owner, socket)));
    }

    _setCableTick(owner, socket, on) {
        if (!this._cableTicks) this._cableTicks = new Set();
        const key = this._cableTickKey(owner, socket);
        if (on) this._cableTicks.add(key);
        else this._cableTicks.delete(key);
    }

    // The same checkbox, addressed as a snake member - a checkbox lives on
    // (owner, socket) and a member IS an (owner, socket), so the two are
    // the same key seen from either end.
    _cableTickedMember(member) {
        return this._cableTicked({ kind: member.kind, id: member.id },
                                 member.socket);
    }

    _setCableTickMember(member, on) {
        this._setCableTick({ kind: member.kind, id: member.id },
                           member.socket, on);
    }

    // EVERY checked socket in the tray, on every card and every box, as
    // snake members. The checkboxes already live in memory keyed by owner and
    // socket, so they survive the tray's rebuilds and cross its units -
    // which is exactly what "ports 1-4 primary is snaked and backup 1-4
    // are snaked. then i have 5 and 6 that i want to snake" needs: check
    // A-5, A-6 on one sheet and B-5, B-6 on another, press Snake on
    // either, and the four are ONE 4 channel snake. A check on a socket that has
    // since gone (a card cleared under it) is dropped here rather than
    // sent to be refused.
    _allTickedMembers() {
        const out = [];
        (this._cableTicks || new Set()).forEach(key => {
            const at = key.lastIndexOf(':');
            const socket = parseInt(key.slice(at + 1), 10);
            const [kind, id] = [key.slice(0, key.indexOf(':')),
                                key.slice(key.indexOf(':') + 1, at)];
            const owner = this._dataCableOwner(kind, id);
            if (!owner || !Number.isFinite(socket)) return;
            if (!(owner.rec.ports || []).some(p => p.number === socket)) return;
            out.push({ kind, id, socket });
        });
        return out.sort((a, b) => (a.id === b.id
            ? a.socket - b.socket : (a.id < b.id ? -1 : 1)));
    }

    _clearAllCableTicks() {
        if (this._cableTicks) this._cableTicks.clear();
    }

    // ── text that reads whole where the sheet has room ─────────────────
    //
    // "when this area is opened large why are text boxes not scaling with
    // size and being cut off?" (owner, 2026-12-23). A cut text or a text
    // box asks for a least width, the one it always had, and takes up to
    // what its whole text needs as the tray widens. The browser does the
    // sizing (style.css .hw-dock-fit, .hw-dock-roomy), so a tray dragged
    // wider or narrower needs no rebuild; what is worked out here is only
    // how long each text is.

    // How wide `text` draws on a sheet, in px: in the text boxes' and
    // lists' own font, or the sheet's (SHEET_MONO).
    _sheetTextPx(text, font = null) {
        if (!this._sheetTextCtx) {
            this._sheetTextCtx = document.createElement('canvas').getContext('2d');
            this._sheetFieldFont = '10.5px '
                + (getComputedStyle(document.documentElement).getPropertyValue('--font-ps').trim()
                    || 'sans-serif');
        }
        this._sheetTextCtx.font = font || this._sheetFieldFont;
        return Math.ceil(this._sheetTextCtx.measureText(String(text == null ? '' : text)).width);
    }

    // `el` in a box that asks for `least` and grows to `most`, its whole
    // text where `most` is left out.
    _sheetFit(el, least, most = 'max-content') {
        const box = document.createElement('span');
        box.className = 'hw-dock-fit';
        box.style.gridTemplateColumns = `minmax(${least}, ${most})`;
        box.appendChild(el);
        return box;
    }

    // A box on a fiber row (`el`: the list, the text box, or the span that
    // holds it) whose `text` is longer than the `ch` it is given takes the
    // free room of its line, up to the whole text; `extra` is what the box
    // draws beside its text. One whose text fits keeps its width.
    _sheetRoomy(el, text, ch, extra = SHEET_FIELD_PX) {
        const need = this._sheetTextPx(text) + extra;
        if (need <= this._sheetTextPx('0'.repeat(ch))) return el;
        el.classList.add('hw-dock-roomy');
        el.style.setProperty('--hw-need', `${need}px`);
        return el;
    }

    // The open data sheets' columns line up down the tray, box after box:
    // every sheet's Snake column is as wide as the longest snake picked on
    // any of them, and its PORT and SCREEN columns ask for the longest
    // text any of them holds (style.css reads the three).
    _dockLineUpSheets(body) {
        const sheets = [...body.querySelectorAll('.hw-dock-cablesheet-data')];
        for (const col of ['port', 'screen', 'snake']) {
            const px = Math.max(0, ...sheets.map(s => (s.lrdColumnNeed || {})[col] || 0));
            sheets.forEach(s => s.style.setProperty(`--hw-${col}-w`, `${Math.ceil(px)}px`));
        }
    }

    // One record's sheet: checkbox · port · screen · home run - FOUR columns
    // (sheet-fit-mock.html Option A, 2026-09-07: "cat is the only option
    // we have in the app", so the plug is a fact of the port and not
    // asked; the stores keep `connector`, the pull list reads it through
    // dataPortConnectorId, nothing here writes it). A snake is a folded
    // row (checkbox · "SNAKE A · 6 channel" · name · ft) with its members dim
    // under it carrying their extensions, a free socket dim. ABOVE the
    // rows: "With checked: Snake / Unsnake" and the quick fills - and on a
    // box, above those, its Fiber section (_dockBuildBoxFiberSection). Each
    // commit is ONE entry ('Set Port Cable' / 'Set Snake Home Run' /
    // 'Rename Snake' / 'Snake Ports' / 'Unsnake'); the DOM restates after
    // the round-trip, and Tab walks the ft column across it.
    _dockBuildDataCableSheet(owner, ports) {
        const sheet = document.createElement('div');
        sheet.className = 'hw-dock-cablesheet hw-dock-cablesheet-data';
        sheet.dataset.lrdCableSheet = `${owner.kind}:${owner.id}`;
        // what each column needs for its text to read whole, in px
        // (_dockLineUpSheets)
        const need = { port: 0, screen: 0, snake: SNAKE_FACE_PX + this._sheetTextPx(_t('None')) };
        sheet.lrdColumnNeed = need;
        const table = document.createElement('table');
        const thead = document.createElement('tr');
        ['', _t('port'), _t('screen'), _t('home run'), _t('snake')].forEach(h => {
            const th = document.createElement('th');
            th.textContent = h;
            thead.appendChild(th);
        });
        table.appendChild(thead);
        const ftInputs = [];
        const walk = (ft) => {
            ft.addEventListener('keydown', (e) => {
                if (e.key !== 'Tab') return;
                const i = ftInputs.indexOf(ft);
                const next = ftInputs[e.shiftKey ? i - 1 : i + 1];
                if (!next) return;
                e.preventDefault();
                next.focus();
                if (typeof next.select === 'function') next.select();
            });
            ftInputs.push(ft);
        };
        const after = () => {
            if (window.canvasRenderer) window.canvasRenderer.render();
        };
        const ftInput = (key, value, title) => {
            // text, so "30m" in a feet show can be typed (readTypedLength)
            const ft = document.createElement('input');
            ft.type = 'text';
            ft.inputMode = 'decimal';
            ft.placeholder = '';
            ft.className = 'hw-dock-cable-ft';
            ft.value = Number(value) > 0 ? String(value) : '';
            ft.dataset.lrdField = key;
            ft.title = title;
            return ft;
        };
        // The HOME RUN cell, the SAME three slots on every row (2026-09-09:
        // "also these columns dont line up" - the member rows' "ext" pushed
        // their inputs right of the snake rows', so the inputs and their
        // "ft" units zigzagged down the column). Fixed-width slots, because
        // each row is its own table cell and only fixed widths line up
        // across rows: [word, 30px, right-aligned] [the ft input, one
        // width for every row] ["ft"].
        const runCell = (word, ft) => {
            const td = document.createElement('td');
            const run = document.createElement('div');
            run.className = 'hw-dock-cable-run';
            const slot = document.createElement('span');
            slot.className = 'hw-dock-cable-word hw-dock-cable-dim';
            slot.textContent = word || '';
            run.appendChild(slot);
            run.appendChild(ft);
            const unit = document.createElement('span');
            unit.className = 'hw-dock-cable-unit';
            unit.textContent = this.cableUnitAbbr();
            run.appendChild(unit);
            td.appendChild(run);
            return td;
        };
        const tick = (key, on, title, onChange) => {
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.className = 'hw-dock-cable-tick';
            box.checked = on;
            box.dataset.lrdField = key;
            box.title = title;
            box.addEventListener('change', () => onChange(box.checked));
            return box;
        };
        // The SCREEN cell names the screen and nothing else - a return end
        // reads "SR - MAIN" exactly as the primary does ("it can look just
        // like the primary", 2026-09-07: "SR - MAIN p1 return, SR - MAIN p2
        // return, ..." on a backup box's snake row pushed the HOME RUN and
        // CONNECTOR cells off the sheet). The "p1 return" detail rides the
        // row's title instead, read on hover. whoOf feeds the cell, whoDetail
        // the title; a snake row dedupes both across its members.
        const whoOf = (at, n) => {
            const occ = this._portOccupants(at.cardId, n);
            if (!occ.length) return '';
            return [...new Set(occ.map(o => o.name))].join(', ');
        };
        const whoDetail = (at, n) => {
            const occ = this._portOccupants(at.cardId, n);
            if (!occ.length) return '';
            return [...new Set(occ.map(o => (o.role === 'return'
                ? _t('{screen} P{number} return', { screen: o.name, number: o.number }) : `${o.name}`)))].join(', ');
        };
        // The cell wears its full text as a title too, and a row whose
        // detail says more than its cell - a return end - carries it on
        // the row. The text sits in a block of its own inside the cell:
        // it asks the column for ~17ch at least and its whole width where
        // the sheet has the room (_sheetFit), and an ellipsis cuts it
        // between the two.
        const who = (td, tr, text, detail) => {
            td.className = 'hw-dock-cable-who';
            const span = document.createElement('span');
            span.className = 'hw-dock-cable-who-text';
            span.textContent = text;
            td.appendChild(this._sheetFit(span, `min(17ch, ${text.length}ch + 1px)`));
            need.screen = Math.max(need.screen, this._sheetTextPx(text, SHEET_MONO));
            if (detail) td.title = detail;
            if (detail && detail !== text) tr.title = detail;
        };
        const seenSnakes = new Set();
        // A snake's channel count on the sheet is the WHOLE snake (2026-09-09:
        // "Any sockets, any device"), and a sheet that can only show part
        // of one says the rest out loud: "+ 5, 6 on BOX B" under the name.
        // The number and the rows cannot disagree, because everything the
        // number counts is named on the row one way or the other.
        // A row of ANOTHER box (`sheetOwner` - a loop's far box on its
        // primary's folded sheet, _dockSheetPorts) is that box's own row:
        // its keys, its checkboxes, its stored entry. `sheetCaption` names the
        // box above its first row.
        const sheetOwner = owner;
        ports.forEach(port => {
            const owner = port.sheetOwner || sheetOwner;
            if (port.sheetCaption) {
                const cap = document.createElement('tr');
                cap.className = 'hw-dock-cable-caption';
                cap.dataset.lrdCableCaption = owner.id;
                const td = document.createElement('td');
                td.colSpan = 5;
                td.className = 'hw-dock-cable-dim';
                td.textContent = port.sheetCaption;
                cap.appendChild(td);
                table.appendChild(cap);
            }
            const n = port.number;
            const spoken = port.localNumber || n;
            // A box backing up its own outputs: the backup output's row
            // (boxSheetPorts' `cableKey`) is a cable of its own - its own
            // length, no snake, no checkbox (a snake holds the main output).
            const own = port.cableKey || null;
            const snake = own ? null : this.dataPortSnake(owner, n);
            if (snake && !seenSnakes.has(snake.id)) {
                seenSnakes.add(snake.id);
                const tr = document.createElement('tr');
                tr.className = 'hw-dock-cable-snake';
                tr.dataset.lrdSnakeRow = snake.id;
                const td0 = document.createElement('td');
                // The whole snake checks together, members on other devices
                // included: Unsnake takes the loom apart, not the half of
                // it this sheet happens to list.
                const members = (snake.members || []);
                const all = members.every(
                    m => this._cableTickedMember(m));
                td0.appendChild(tick(
                    `data-snake-tick-${owner.id}-s-${snake.id}`, all,
                    _t('Check the whole snake, wherever its sockets sit, for Unsnake above.'),
                    (on) => members.forEach(
                        m => this._setCableTickMember(m, on))));
                tr.appendChild(td0);
                const td1 = document.createElement('td');
                const line = document.createElement('div');
                line.className = 'hw-dock-cable-snake-id';
                td1.appendChild(line);
                const cap = document.createElement('span');
                cap.className = 'hw-dock-cable-snake-cap';
                cap.textContent = this.snakeTagText(snake, false);
                line.appendChild(cap);
                const name = document.createElement('input');
                name.type = 'text';
                name.className = 'hw-dock-cable-name';
                name.value = snake.name || '';
                name.placeholder = _t('name');
                // Sized to its text, the header name fields' rule: a
                // longer name grows the field ("if we pass a threshold
                // then grow like option B").
                name.size = Math.max(6, (snake.name || '').length + 1);
                name.dataset.lrdField = `data-snake-name-${owner.id}-${snake.id}`;
                name.title = _t('The snake’s name: what the packet and the tag on the map print. '
                    + 'Typed names win over the SNAKE A default.');
                name.addEventListener('change', () => {
                    this.setSnake(snake.id, { name: name.value },
                                  'Rename Snake').then(after);
                });
                // a name of any length reads whole where there is room, and
                // keeps to 20ch where there is none; names of one length
                // get one width, so SNAKE A and SNAKE I leave the columns
                // after them on one line
                const nameNeed = Math.max(this._sheetTextPx(snake.name) + SHEET_FIELD_PX,
                                          Math.ceil(name.size * 6.5) + 10);
                const nameFit = this._sheetFit(name, `min(20ch, ${nameNeed}px)`, `${nameNeed}px`);
                nameFit.classList.add('hw-dock-cable-name-fit');
                line.appendChild(nameFit);
                let portNeed = this._sheetTextPx(cap.textContent, SHEET_MONO) + 6 + nameNeed;
                // The members this sheet cannot show, said plainly and dim
                // (2026-09-09: a snake spans devices now, and the sheet it
                // is read from must still account for every way it claims).
                const away = this.snakeElsewhere(snake, owner);
                if (away.length) {
                    const rest = document.createElement('span');
                    rest.textContent = ` + ${away.map(a => a.text).join('; ')}`;
                    const also = this._sheetFit(rest, `min(22ch, ${rest.textContent.length}ch + 1px)`);
                    also.classList.add('hw-dock-cable-snake-away');
                    portNeed += 6 + this._sheetTextPx(rest.textContent, SHEET_MONO);
                    also.title = this.unitText(this.showUnitWord(), {
                        card: _tk('This snake also holds these sockets, on another card or box. Its name and home run are the same row there.'),
                        processor: _tk('This snake also holds these sockets, on another processor or box. Its name and home run are the same row there.'),
                        both: _tk('This snake also holds these sockets, on another card, processor or box. Its name and home run are the same row there.'),
                    });
                    line.appendChild(also);
                }
                need.port = Math.max(need.port, portNeed);
                tr.appendChild(td1);
                const td2 = document.createElement('td');
                // The SCREEN cell speaks for the whole snake, its members
                // elsewhere included - the loom feeds what it feeds.
                const onAll = (f) => (snake.members || []).map(m => {
                    const at = this._dataCableOwner(m.kind, m.id);
                    return at ? f(at, m.socket) : '';
                });
                const uniq = (f) => [...new Set(onAll(f)
                    .filter(Boolean))].join(', ');
                who(td2, tr, uniq(whoOf), uniq(whoDetail));
                tr.appendChild(td2);
                const ft = ftInput(`data-snake-ft-${owner.id}-${snake.id}`,
                                   snake.ft,
                                   _t('The snake’s home run in {unit}. Blank = no length.', { unit: this.cableUnitWord() })
                                   + this.cableStockHint(snake.ft, 'data'));
                ft.addEventListener('change', () => {
                    this.setSnake(snake.id, { ft: ft.value.trim() },
                                  'Set Snake Home Run').then(after);
                });
                walk(ft);
                // A snake row's word slot is EMPTY - the slot still takes
                // its 30px, so the input below it starts at the same x.
                tr.appendChild(runCell('', ft));
                // its SNAKE cell is empty: the picker is each port's own
                tr.appendChild(document.createElement('td'));
                table.appendChild(tr);
            }
            const tr = document.createElement('tr');
            const occupied = !!this._portOccupants(owner.cardId, n).length;
            if (snake) tr.className = 'hw-dock-cable-member';
            else if (!occupied) tr.className = 'hw-dock-cable-free';
            const td0 = document.createElement('td');
            if (!own) td0.appendChild(tick(
                `data-snake-tick-${owner.id}-${n}`,
                this._cableTicked(owner, n),
                snake ? _t('Check, then Unsnake above to take this port out of its snake.')
                    : _t('Check, then Snake above to form a snake of the checked ports.'),
                (on) => this._setCableTick(owner, n, on)));
            tr.appendChild(td0);
            const td1 = document.createElement('td');
            // A port-by-port backup's socket: its silkscreen, then the port
            // it backs up ("1 · backs up port 11 on CVT4K-S A-B").
            const backs = port.loopOf
                ? this._dockLoopBackedName((this._dockFindCard(owner.cardId) || {}).card, port)
                : '';
            td1.textContent = backs
                ? _t('{port} · backs up {other}', { port: spoken, other: port.label || backs })
                : (port.label ? `${spoken} · ${port.label}` : String(spoken));
            need.port = Math.max(need.port,
                this._sheetTextPx(td1.textContent, SHEET_MONO) + (snake ? 13 : 0));
            tr.appendChild(td1);
            const td2 = document.createElement('td');
            who(td2, tr, whoOf(owner, n) || (occupied ? '' : _t('free')),
                whoDetail(owner, n));
            tr.appendChild(td2);
            // The same store on both kinds of row: a loose port's entry is
            // its home run, a member's is its EXTENSION from the snake's
            // fan-out to the panel ("ext 25 ft" - the shorter cable a
            // fan-out sometimes needs, 2026-09-07); the member row stays
            // dim under its snake and still checks for Unsnake. The entry's
            // connector, if one was stored, rides the commit untouched.
            const stored = (owner.rec.portCables || {})[own || String(n)] || null;
            const ft = ftInput(`data-cable-ft-${owner.id}-${own || n}`,
                               stored && stored.ft,
                               (snake
                                   ? _t('Extension from the snake to this panel, in {unit}: the shorter cable a snake’s fan-out sometimes needs. Blank = none.',
                                        { unit: this.cableUnitWord() })
                                   : _t('This port’s own home run in {unit}. Blank = no cable.', { unit: this.cableUnitWord() }))
                               + this.cableStockHint(stored && stored.ft, 'data'));
            const commit = () => this.setPortCable(owner, own || n, {
                ft: ft.value.trim(),
                connector: (stored && stored.connector) || null,
            }).then(after);
            ft.addEventListener('change', commit);
            walk(ft);
            tr.appendChild(runCell(snake ? _t('ext') : '', ft));
            // The port's Snake picker, like a box link's TAC pick (owner,
            // 2026-12-21: "Pick a snake per port, like TAC"). A backup
            // output's own cable rides no snake, so its cell is empty.
            const pick = document.createElement('td');
            if (!own) {
                pick.appendChild(this._dockBuildSnakePicker(owner, n, snake, after));
                if (snake) need.snake = Math.max(need.snake,
                    SNAKE_FACE_PX + this._sheetTextPx(this.snakeChoiceText(snake)));
            }
            tr.appendChild(pick);
            table.appendChild(tr);
        });
        // The fills below reach EVERY row the sheet lists, another box's
        // rows (a loop's far box, a backup box) on that box's own store:
        // a folded strip and a minimized processor list the backups only
        // here (owner, 2026-11-16: "quick fill lengths doesnt work on
        // backups when using looped backup XD's and the processor is
        // minimized"). The quick fills skip a socket with nothing on it.

        // With checked: Snake / Unsnake. Quick fill: all 100' / none. On
        // TOP of the sheet, before the rows ("move snake and quick fill
        // to the top instead of the bottom", 2026-09-07).
        const quick = document.createElement('div');
        quick.className = 'hw-dock-cable-quick';
        const button = (label, key, title, run) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn hw-dock-btn';
            b.textContent = label;
            b.title = title;
            b.dataset.lrdField = key;
            b.addEventListener('click', (e) => {
                e.stopPropagation();
                run();
            });
            return b;
        };
        // A caption and its controls is one group: the row folds BETWEEN
        // the groups on a narrow sheet, never between a length box and
        // the button that fires it.
        const group = (text) => {
            const g = document.createElement('span');
            g.className = 'hw-dock-cable-quick-group';
            const cap = document.createElement('span');
            cap.textContent = text;
            g.appendChild(cap);
            quick.appendChild(g);
            return g;
        };
        const ticked = group(_t('With checked:'));
        // ONE snake of EVERY checked socket in the tray - this sheet's and
        // any other's. "Any sockets, any device" (2026-09-09): the checkboxes
        // are the gesture, and the button they are pressed on is only
        // where the hand happened to be.
        ticked.appendChild(button(_t('Snake'), `data-cable-snake-${owner.id}`,
            _t('Form one snake of every checked port, on this {unit} or box or any other. One name, one home run. One undo step.',
               { unit: this.unitWordForCard(owner.cardId) }),
            () => {
                const members = this._allTickedMembers();
                if (members.length < 1) {
                    this._dockSay(_t('Check the ports first, then Snake.'));
                    return;
                }
                const away = members.filter(
                    m => !(m.kind === owner.kind && m.id === owner.id)).length;
                // refused, the checks stay: uncheck the locked port and go on
                if (this._snakeMakeRefused(members)) return;
                this._clearAllCableTicks();
                this.snakePorts(members).then(() => {
                    if (away) {
                        this._dockSay(this.unitText(this.showUnitWord(), {
                            card: _tk('Snaked {ports} ports, {away} of them on another card or box.'),
                            processor: _tk('Snaked {ports} ports, {away} of them on another processor or box.'),
                            both: _tk('Snaked {ports} ports, {away} of them on another card, processor or box.'),
                        }, { ports: members.length, away }));
                    }
                    after();
                });
            }));
        ticked.appendChild(button(_t('Unsnake'), `data-cable-loosen-${owner.id}`,
            _t('Take every checked port out of its snake, on this {unit} or box or any other. One undo step.',
               { unit: this.unitWordForCard(owner.cardId) }),
            () => {
                const members = this._allTickedMembers().filter(m => {
                    const at = this._dataCableOwner(m.kind, m.id);
                    return at && this.dataPortSnake(at, m.socket);
                });
                if (!members.length) {
                    this._dockSay(_t('Check a port that is in a snake, then Unsnake.'));
                    return;
                }
                if (this._snakeLoosenRefused(members)) return;
                this._clearAllCableTicks();
                this.loosenPorts(members).then(after);
            }));
        // ...and a length for the checked rows only ("same with 'with
        // checked' - adding a length for all checked boxes only",
        // 2026-09-24): each checked row gets what its own field would
        // take - a loose port its home run, a snaked one its extension.
        this._cableQuickAny(ticked, `data-cable-ticked-fill-${owner.id}`, _tc('Fill', 'verb'),
            _t('Every checked port on this {unit} or box gets the typed length: a loose port as its home run, '
                + 'a snaked port as its extension. One undo step.', { unit: this.unitWordForCard(owner.cardId) }),
            (ft) => this.fillTickedPortCables(owner, ft, ports).then(after));
        const sp = document.createElement('span');
        sp.style.flex = '1';
        quick.appendChild(sp);
        const fills = group(_t('Quick fill:'));
        // The fill's length is the Loose port cable preference (100' /
        // 30 m as shipped) - read here, where the cables are made.
        const fillFt = this.defaultLoosePortCableFt();
        fills.appendChild(button(_t('all {length}', { length: this.cableLengthText(fillFt) }), `data-cable-fill-${owner.id}-${fillFt}`,
            _t('Every port here with a screen on it, backups included, gets a {length} home run. '
                + 'Empty ports and snakes are left alone. One undo step.', { length: this.cableLengthWords(fillFt) }),
            () => this.fillPortCables(owner, fillFt, ports).then(after)));
        fills.appendChild(button(_t('none'), `data-cable-fill-${owner.id}-none`,
            _t('Every port here forgets its cable, backups and empty ports '
                + 'included; snakes keep theirs. One undo step.'),
            () => this.fillPortCables(owner, null, ports).then(after)));
        // ...and a length of the user's own, the loose ports' fill with
        // the typed length ("this should just be for extensions for
        // individual ports or circuits", 2026-09-24): snakes keep theirs,
        // as the fixed buttons leave them.
        this._cableQuickAny(fills, `data-cable-fill-any-${owner.id}`, _t('all'),
            _t('Every port here with a screen on it, backups included, gets the '
                + 'typed length as its home run. Empty ports and snakes are left '
                + 'alone. One undo step.'),
            (ft) => this.fillPortCables(owner, ft, ports).then(after));
        // A box's fiber is the sheet's FIRST block, above the quick fills
        // and the ports (2026-09-25) - a fact of the box, not of a port, so
        // the fills below it never reach it.
        if (owner.kind === 'cvt') sheet.appendChild(this._dockBuildBoxFiberSection(owner));
        sheet.appendChild(quick);
        sheet.appendChild(table);
        return sheet;
    }

    // ONE PORT'S SNAKE PICKER, a box link's TAC pick for data (owner,
    // 2026-12-21: "Pick a snake per port, like TAC"; "once snake is chosen
    // you can either combine or you can start a new one"). It lists every
    // snake of the show by its name, size and units ("SNAKE D · 2 channel ·
    // CVT 3"), so two snakes that share a name are told apart, then New
    // snake and None. Picking a snake makes the port another channel of it,
    // under its one name and home run; New snake makes a snake of this
    // port alone; None takes it out of its snake. ONE undo step each.
    //
    // What the closed list shows is drawn over it in whole pieces - the
    // name, then the size, then the units - each dropped where it does not
    // fit, so a narrow sheet reads "SNAKE D" and a wide one the whole label
    // (style.css .hw-dock-snake-face). Returns the list in its box.
    _dockBuildSnakePicker(owner, socket, snake, after) {
        const sel = document.createElement('select');
        sel.className = 'hw-dock-cable-connector hw-dock-snake-select';
        sel.dataset.lrdField = `data-snake-pick-${owner.id}-${socket}`;
        sel.title = (snake ? `${this.snakeChoiceText(snake)}. ` : '')
            + _t('The snake this port rides. Pick a snake to make this port '
                + 'another channel of it, with its name and home run, or New snake '
                + 'to start one. One undo step.');
        const opt = (value, label) => {
            const o = document.createElement('option');
            o.value = value;
            o.textContent = label;
            sel.appendChild(o);
        };
        const gap = () => {
            const o = document.createElement('option');
            o.disabled = true;
            o.textContent = '──────────';
            sel.appendChild(o);
        };
        const choices = this.snakeChoices();
        choices.forEach(c => opt(c.id, c.text));
        if (choices.length) gap();
        opt('new', _t('New snake'));
        gap();
        opt('', _t('None'));
        sel.value = snake ? snake.id : '';
        const face = document.createElement('span');
        face.className = 'hw-dock-snake-face';
        face.setAttribute('aria-hidden', 'true');
        const showPicked = () => {
            const at = sel.options[sel.selectedIndex];
            const hit = choices.find(c => at && c.id === at.value);
            // the name may hold a " · " of its own: only what follows it
            // is the size and the units
            const name = hit ? (hit.snake.name || _t('snake')) : (at ? at.textContent : '');
            const rest = hit ? hit.text.slice(name.length).split(' · ').filter(Boolean) : [];
            face.replaceChildren(...[name, ...rest.map(t => ` · ${t}`)].map(t => {
                const piece = document.createElement('span');
                piece.textContent = t;
                return piece;
            }));
        };
        showPicked();
        sel.addEventListener('change', () => {
            showPicked();
            const v = sel.value;
            this.pickPortSnake(owner, socket, v).then(() => {
                after();
                // a refused or empty pick shows what is stored again
                this._rebuildAfterGesture(() => this.renderHardwareDock());
            });
        });
        const box = document.createElement('span');
        box.className = 'hw-dock-snake-pick';
        box.appendChild(sel);
        box.appendChild(face);
        return box;
    }

    // THE BOX'S FIBER SECTION - the sheet's first block, above the quick
    // fills and the ports (2026-09-25). A box's trunk links each take a
    // cable of the show's (app-fiber.js): one row per link, named by the
    // box's own port - X1, OPT 1 - then the backup inputs (X2, OPT 3-4)
    // where its processor has a backup unit, tinted - each with its cable
    // select,
    // the strands it takes as swatched chips (click one to change it), and
    // Edit for the cable's own fields. "New TAC…" asks the strand count,
    // then the length, then the ends; "New MTP…" the count and the length;
    // an opticalCON its length. An XD's link may be copper instead - the
    // kind picked in the same select, then its length, with a plain
    // warning past the kind's 10G run. The BiDi switch (one strand a link)
    // shows only where the box's vendor offers it. A LOOP's two boxes (an
    // SX40's XD A and B, a NovaStar backup box and its primary) are two
    // boxes with their own links, shown as ONE section on either box's
    // sheet - "Fiber · USR A ↔ USR B (loop)", the near box's rows first,
    // each row named by its box - and drawn once where both sheets are
    // open, on the near box's. A backup bound port by port is one group
    // with every box it loops with (fiberLoopGroup): a CVT4K-S on OPT 5-6
    // behind CVT10s on OPT 1 and 2 reads "Fiber · CVT10 A, CVT10 B ↔
    // CVT4K-S E-F (loop)", drawn on the first primary's sheet where that
    // is open. A 1.3 typed fiber stays as a read-only
    // note, with Clear,
    // until a link has a cable. Every commit is ONE request and ONE history
    // entry; the server refuses with the reason. The row's element keys are
    // the tests' and focus restore's - always the box that owns the link.
    _dockBuildBoxFiberSection(owner) {
        const box = owner.rec;
        const sec = document.createElement('div');
        sec.className = 'hw-dock-cable-fiber';
        sec.dataset.lrdFiberRow = box.id;
        const button = (label, key, title, run, into) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn hw-dock-btn';
            b.textContent = label;
            b.title = title;
            b.dataset.lrdField = key;
            b.addEventListener('click', (e) => {
                e.stopPropagation();
                run();
            });
            if (into) into.appendChild(b);
            return b;
        };
        const line = (cls) => {
            const d = document.createElement('div');
            d.className = cls;
            sec.appendChild(d);
            return d;
        };
        const text = (cls, t) => {
            const s = document.createElement('span');
            s.className = cls;
            s.textContent = t;
            return s;
        };
        const titleOf = (b) => b.displayTitle || b.name || b.deviceName;

        const pair = this.fiberLoopGroup(box);
        const head = line('hw-dock-fiber-head');
        if (pair) {
            const lead = pair.nears[0];
            head.appendChild(text('hw-dock-cable-fiber-cap',
                _t('Fiber · {boxes} ↔ {backups} (backup)', { boxes: pair.nears.map(titleOf).join(', '),
                                                             backups: pair.fars.map(titleOf).join(', ') })));
            sec.dataset.lrdFiberLoop = [...pair.nears, ...pair.fars].map(b => b.id).join(':');
            if (lead && box.id !== lead.id
                    && this._dataCableSheetOpen({ kind: 'cvt', id: lead.id })) {
                const row = line('hw-dock-fiber-bound');
                row.appendChild(text('hw-dock-fiber-bound-text',
                    _t('Set with {box} on its sheet.', { box: titleOf(lead) })));
                return sec;
            }
        } else {
            const say = { box: titleOf(box) };
            const named = box.copyRole === 'mirror' ? _t('Fiber · {box} (mirror)', say)
                : (box.duplicateOf && !box.backupOf && !this.boxLoopMixed(box) ? _t('Fiber · {box} (copy)', say)
                    : _t('Fiber · {box}', say));
            // a backup of the unit's own ports alone: which ones
            const hit = this._fiberAllBoxes().find(b => b.box.id === box.id);
            const loop = this.boxLoopText(box, hit ? hit.card.cvts : [], titleOf);
            head.appendChild(text('hw-dock-cable-fiber-cap',
                `${named}${loop ? ` (${loop})` : ''}`));
        }
        const members = pair ? [...pair.nears, ...pair.fars] : [box];
        // The fiber's mode where the boxes state one (owner, 2026-11-04):
        // "Single mode" / "Multimode" after the caption - each box's own
        // where a pair's boxes differ.
        const words = this.fiberModesText(members, titleOf);
        if (words) {
            const tag = text('hw-dock-fiber-mode', words);
            tag.dataset.lrdField = `fiber-mode-${box.id}`;
            tag.title = _t('The fiber this box takes. Single mode and multimode never share a fiber cable.');
            head.appendChild(tag);
        }
        members.forEach(m => {
            if (!m.bidiAllowed) return;
            const lab = document.createElement('label');
            lab.className = 'hw-dock-fiber-bidi';
            lab.title = _t('BiDi optics: each link takes ONE strand instead of two. Switching it re-fits this box’s links.');
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = !!m.bidi;
            cb.dataset.lrdField = `fiber-bidi-${m.id}`;
            cb.addEventListener('change', () => this.setBoxFiber(
                m, { bidi: cb.checked }, 'Set BiDi'));
            lab.appendChild(cb);
            lab.appendChild(document.createTextNode(pair ? ` BiDi ${titleOf(m)}` : ' BiDi'));
            head.appendChild(lab);
        });
        this.fiberPhoneButton(head, members);

        // The ends a TAC is offered (typing any other is fine), for the
        // New TAC step and the cable editor below.
        const ends = document.createElement('datalist');
        ends.id = `hw-fiber-connectors-${box.id}`;
        TAC_CONNECTORS.forEach(c => {
            const o = document.createElement('option');
            o.value = c;
            ends.appendChild(o);
        });
        sec.appendChild(ends);
        members.forEach(m => {
            // The 1.3 note: read-only, with Clear, until a link has a cable.
            const note = this.fiberLegacyNote(m);
            if (note && !this.fiberBoxHasLink(m)) {
                const row = line('hw-dock-fiber-legacy');
                row.appendChild(text('hw-dock-fiber-dim', `${pair ? _t('{box} note:', { box: titleOf(m) }) : _t('Note:')} `));
                row.appendChild(text('hw-dock-fiber-legacy-text', note));
                row.title = _t('What was typed on this box before fiber cables. It prints on the pull sheet until a link has a cable.');
                button(_tc('Clear', 'verb'), `fiber-note-clear-${m.id}`,
                    _t('Forget the typed note. One undo step.'),
                    () => this._processorRequest(this._fiberBoxUrl(m), 'PUT',
                        { fiberType: '', fiberFt: null }, 'Clear Fiber Note'), row);
            }
            for (const l of this.fiberBoxLinks(m)) {
                const row = line('hw-dock-fiber-link' + (l.backup ? ' hw-dock-fiber-link-backup' : ''));
                row.dataset.lrdFiberLink = `${m.id}:${l.key}`;
                row.appendChild(text('hw-dock-fiber-role', pair ? `${titleOf(m)} · ${l.title}` : l.title));
                row.appendChild(this._dockBuildFiberSelect(m, l));
                if (l.copper) {
                    row.appendChild(this._dockBuildCopperName(m, l));
                    row.appendChild(this._dockBuildCopperLength(m, l));
                    const over = this.copperOverText(l.copper);
                    if (over) row.appendChild(text('hw-dock-fiber-warn', over));
                } else if (this.fiberCableIsSnake(l.cable)) {
                    // A CAT SNAKE (owner, 2026-11-18): the link's one
                    // channel as a chip (click it to change it), Edit for
                    // the snake's own fields, and the plain warning past
                    // its kind's 10G length. No colors, no swap, no
                    // extension.
                    (l.link.strands || []).forEach((st, i) => row.appendChild(
                        this._dockBuildFiberStrandChip(m, l, st, i)));
                    button(_t('Edit'), `fiber-edit-${m.id}-${l.key}`,
                        _t('{cable}’s name, kind, channels and length.', { cable: l.cable.name }),
                        () => {
                            const open = this._fiberEdit && this._fiberEdit.boxId === m.id
                                && this._fiberEdit.key === l.key;
                            this._fiberEdit = open ? null : { boxId: m.id, key: l.key };
                            this.renderHardwareDock();
                        }, row);
                    const over = this.fiberCableOverText(l.cable);
                    if (over) row.appendChild(text('hw-dock-fiber-warn', over));
                } else if (l.cable) {
                    // This is the box's sheet, so a TAC's pair reads the way
                    // it plugs in here: the pair crosses between its ends, so
                    // the 1 Blue · 2 Orange stored (the processor's order) is
                    // 2 Orange · 1 Blue at the box - the binder's Fiber
                    // connections AT THE INPUT. An MTP (owner, 2026-11-18)
                    // reads the legs it really delivers here, by its
                    // polarity, flipped the same way unless the trunk
                    // already crossed the pair (fiberStrandsAtBox): MTP-24
                    // Type A's 1 · 2 read 14 · 13 here. Where its count and
                    // polarity have no documented map the chips stay the
                    // processor's strands and say so. An opticalCON
                    // crosses inside the cable and reads as stored. Each
                    // chip keeps its own index, so a pick still edits its
                    // own strand.
                    const stored = l.link.strands || [];
                    const order = stored.map((st, i) => [st, i]);
                    const isMtp = l.cable.kind === 'mtp';
                    const legs = isMtp ? this.fiberStrandsAtBox(stored, l.cable) : null;
                    if (l.cable.kind === 'tac' || legs) order.reverse();
                    order.forEach(([st, i]) => row.appendChild(this._dockBuildFiberStrandChip(m, l, st, i,
                        legs ? this.fiberFarStrand(st, l.cable) : null)));
                    if (isMtp) {
                        const word = this.fiberMtpPolarityWord(l.cable);
                        const tag = text('hw-dock-fiber-dim hw-dock-fiber-polarity',
                            legs || !stored.length ? word
                                : _t('{polarity} · processor legs · {note}', { polarity: word, note: _t(MTP_SEE_MAP) }));
                        tag.dataset.lrdField = `fiber-polarity-${m.id}-${l.key}`;
                        tag.title = legs || !stored.length
                            ? _t('{cable}’s polarity. The legs shown are the ones at this box, in the order they plug in here. Edit changes it.',
                                 { cable: l.cable.name })
                            : _t('{cable} has no documented map for {n} fibers in {polarity}, so the legs at this box are not printed: '
                                + 'these are the strands at the processor. Read the legs here off the cable’s own map.',
                                { cable: l.cable.name, n: l.cable.strands, polarity: word });
                        row.appendChild(tag);
                    }
                    button(_t('Edit'), `fiber-edit-${m.id}-${l.key}`,
                        isMtp ? _t('{cable}’s name, strand count, polarity, length and strand names.', { cable: l.cable.name })
                            : _t('{cable}’s name, strand count, length, ends and strand names.', { cable: l.cable.name }),
                        () => {
                            const open = this._fiberEdit && this._fiberEdit.boxId === m.id
                                && this._fiberEdit.key === l.key;
                            this._fiberEdit = open ? null : { boxId: m.id, key: l.key };
                            this.renderHardwareDock();
                        }, row);
                    // every strand of the cable, to swap links or mark one bad
                    button(_t('Strands'), `fiber-strands-${m.id}-${l.key}`,
                        _t('See every strand of {cable}: swap them, or mark one bad.', { cable: l.cable.name }),
                        () => this.openStrands(l.cable.id), row);
                    // A TAC or an MTP may need an extension to reach the
                    // box's port (owner, 2026-11-02): "+ Extension" adds
                    // one to THIS link; its line follows the row.
                    if (this.fiberCableIsStranded(l.cable) && !this.fiberLinkExtension(l)) {
                        button(_t('+ Extension'), `fiber-ext-add-${m.id}-${l.key}`,
                            _t('A fan-out or patch between {cable}’s end and {link}. One undo step.', { cable: l.cable.name, link: l.title }),
                            () => this.setFiberExtension(m, l.key, {}, 'Add Fiber Extension'), row);
                    }
                }
                // an MTP's breakout and patch cable at each end it plugs in
                // at (owner, 2026-12-24), else a TAC's own extension
                const procPatch = !l.copper && l.link ? this.fiberLinkProcessorPatch(l) : null;
                if (procPatch) sec.appendChild(this._dockBuildMtpEnd(m, l, 'processor', procPatch));
                if (l.cable && l.cable.kind === 'mtp') sec.appendChild(this._dockBuildMtpEnd(m, l, 'box', this.fiberLinkExtension(l)));
                else if (this.fiberLinkExtension(l)) sec.appendChild(this._dockBuildFiberExtension(m, l));
                const wz = this._fiberWizard;
                if (wz && wz.boxId === m.id && wz.key === l.key) {
                    sec.appendChild(this._dockBuildFiberWizard(m, l));
                }
                const ed = this._fiberEdit;
                if (l.cable && ed && ed.boxId === m.id && ed.key === l.key) {
                    sec.appendChild(this._dockBuildFiberEditor(m, l));
                }
            }
        });
        return sec;
    }

    // An MTP's END on a link's own line (owner, 2026-12-24: "MTP by itself
    // cannot patch directly into processing"): "X1 box end · MTP breakout
    // to [LC duplex] · patch cable [10] ft". The breakout's connector is
    // the MTP's own for that end - one breakout serves every link there -
    // so picking it changes it for each of them; the patch cable's length
    // is this link's. Nothing to add or remove: an MTP always has them.
    _dockBuildMtpEnd(box, l, end, patch) {
        const mtp = patch.cable || l.cable;
        const base = `${box.id}-${l.key}-${end}`;
        const line = document.createElement('div');
        line.className = 'hw-dock-fiber-ext hw-dock-fiber-mtp-end' + (l.backup ? ' hw-dock-fiber-link-backup' : '');
        line.dataset.lrdMtpEnd = `${box.id}:${l.key}:${end}`;
        const cap = document.createElement('span');
        cap.className = 'hw-dock-fiber-dim hw-dock-fiber-ext-cap';
        cap.textContent = end === 'box' ? _t('{link} box end · MTP breakout to', { link: l.title })
            : _t('{link} processor end · MTP breakout to', { link: l.title });
        line.appendChild(cap);
        const pick = document.createElement('select');
        pick.className = 'hw-dock-cable-connector hw-dock-fiber-select';
        pick.dataset.lrdField = `fiber-mtp-to-${base}`;
        pick.title = end === 'box'
            ? _t('What the MTP breakout at {cable}’s box end turns it into. '
                + 'One breakout serves every link there, so this changes it for all of them. One undo step.', { cable: mtp.name })
            : _t('What the MTP breakout at {cable}’s processor end turns it into. '
                + 'One breakout serves every link there, so this changes it for all of them. One undo step.', { cable: mtp.name });
        MTP_BREAKOUT_CONNECTORS.forEach(v => {
            const o = document.createElement('option');
            o.value = v;
            o.textContent = v;
            pick.appendChild(o);
        });
        pick.value = this.fiberMtpBreakoutTo(mtp, end);
        pick.addEventListener('change', () => this.setMtpBreakout(mtp, end, pick.value));
        line.appendChild(pick);
        const lenItem = document.createElement('span');
        lenItem.className = 'hw-dock-fiber-field hw-dock-fiber-ext-len';
        lenItem.appendChild(document.createTextNode(`${_t('patch cable')} `));
        const ft = document.createElement('input');
        ft.type = 'text';
        ft.inputMode = 'decimal';
        ft.className = 'hw-dock-cable-ft';
        ft.placeholder = this.cableUnitAbbr();
        ft.dataset.lrdField = `fiber-mtp-ft-${base}`;
        const len = this.parseCableLength(patch.ft);
        ft.value = len !== null ? String(len) : '';
        ft.title = `${end === 'box'
            ? _t("The patch cable's length from the MTP breakout to {link}, in {unit}.", { link: l.title, unit: this.cableUnitWord() })
            : _t("The patch cable's length from the MTP breakout to the processor output, in {unit}.", { unit: this.cableUnitWord() })} ${_t('Blank = plugs straight in, no cable.')}`;
        ft.addEventListener('change', () => {
            const typed = ft.value.trim();
            if (!typed) { this.setMtpPatchLength(box, l.key, end, ''); return; }
            const read = this.readTypedLength(typed, 'patch cable');
            if (!read.ok) return;
            this.setMtpPatchLength(box, l.key, end, read.n);
        });
        lenItem.appendChild(ft);
        const unit = document.createElement('span');
        unit.className = 'hw-dock-fiber-ext-unit';
        unit.textContent = this.cableUnitAbbr();
        lenItem.appendChild(unit);
        line.appendChild(lenItem);
        return line;
    }

    // A link's EXTENSION, on its own line right under the link's row
    // (owner, 2026-11-02): the cable between the TAC's or MTP's end and
    // the box's port - its kind (a fan-out or a duplex patch), the
    // connector at the trunk end (blank reads the trunk's own) and at the
    // box end, each offered from the fiber connector list or typed, and
    // its length in the show's unit. Remove takes it off in one click.
    // Each commit is one request and one history entry. Nothing here says
    // which connector the box's port takes: the user's pick is recorded.
    _dockBuildFiberExtension(box, l) {
        const ext = this.fiberLinkExtension(l);
        const ends = this.fiberExtensionEnds(ext, l.cable);
        const base = `${box.id}-${l.key}`;
        const line = document.createElement('div');
        line.className = 'hw-dock-fiber-ext' + (l.backup ? ' hw-dock-fiber-link-backup' : '');
        line.dataset.lrdFiberExt = `${box.id}:${l.key}`;
        const put = (body) => this.setFiberExtension(box, l.key, body);
        const cap = document.createElement('span');
        cap.className = 'hw-dock-fiber-dim hw-dock-fiber-ext-cap';
        const mode = this.fiberModeWord(this.fiberCableMode(l.cable));
        cap.textContent = _t('{link} extension', { link: l.title }) + (mode ? ` · ${mode}` : '');
        line.appendChild(cap);
        const kind = document.createElement('select');
        kind.className = 'hw-dock-cable-connector hw-dock-fiber-select';
        kind.dataset.lrdField = `fiber-ext-kind-${base}`;
        kind.title = _t('A fan-out (breakout harness) or a plain duplex patch.');
        FIBER_EXTENSION_KINDS.forEach(([v, t]) => {
            const o = document.createElement('option');
            o.value = v;
            o.textContent = _t(t);
            kind.appendChild(o);
        });
        kind.value = ext.kind;
        kind.addEventListener('change', () => put({ kind: kind.value }));
        line.appendChild(kind);
        // Each end reads as the dropdown it is (owner, 2026-11-18: "box
        // end needs to be a drop down visibly"): a caret like the kind's
        // select beside it, the connector list on a click, typing still
        // free (_dockConnectorCombo).
        const end = (key, value, title, write, into = line, hint = '') => {
            const { wrap, field } = this._dockConnectorCombo({
                key, value, title, write, options: FIBER_EXTENSION_CONNECTORS,
                className: 'hw-dock-fiber-text hw-dock-fiber-ext-end',
            });
            // (outside English the blank's own word asks for its room too)
            const blank = lrdI18n.lang() === 'en' ? '' : into === line ? _t('trunk end') : _t('box end');
            into.appendChild(this._sheetRoomy(wrap, value || hint || blank, 15, SHEET_FIELD_PX + 14));
            return field;
        };
        const own = this.fiberCableEndText(l.cable);
        const trunk = end(`fiber-ext-trunk-${base}`, ends.trunk,
            own ? _t('The connector at {cable}’s end. Blank reads {connector}, the trunk’s own.', { cable: l.cable.name, connector: own })
                : _t('The connector at {cable}’s end.', { cable: l.cable.name }),
            // the trunk's own connector, typed again, is stored as blank
            // so it keeps following the trunk
            (v) => put({ trunkEnd: v === own ? '' : v }), line, own);
        trunk.placeholder = own || _t('trunk end');
        // "to" folds with the box end, never left at the end of a line
        const toItem = document.createElement('span');
        toItem.className = 'hw-dock-fiber-field hw-dock-fiber-ext-to';
        toItem.appendChild(document.createTextNode(_tc('to', 'before the box end of an extension')));
        end(`fiber-ext-box-${base}`, ends.box, _t('The connector at {link}.', { link: l.title }),
            (v) => put({ boxEnd: v }), toItem).placeholder = _t('box end');
        line.appendChild(toItem);
        const ft = document.createElement('input');
        ft.type = 'text';
        ft.inputMode = 'decimal';
        ft.className = 'hw-dock-cable-ft';
        ft.placeholder = this.cableUnitAbbr();
        ft.dataset.lrdField = `fiber-ext-ft-${base}`;
        const len = this.parseCableLength(ext.ft);
        ft.value = len !== null ? String(len) : '';
        ft.title = _t("The extension's length in {unit}.", { unit: this.cableUnitWord() });
        ft.addEventListener('change', () => {
            // read the way every typed length is (readTypedLength)
            const read = this.readTypedLength(ft.value.trim(), 'extension');
            if (!read.ok) return;
            put({ ft: read.n });
        });
        // the length and its unit are one item, so a narrow tray breaks
        // the line before the box, never between the box and its "ft"
        const lenItem = document.createElement('span');
        lenItem.className = 'hw-dock-fiber-field hw-dock-fiber-ext-len';
        lenItem.appendChild(ft);
        const unit = document.createElement('span');
        unit.className = 'hw-dock-fiber-ext-unit';
        unit.textContent = this.cableUnitAbbr();
        lenItem.appendChild(unit);
        line.appendChild(lenItem);
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'btn hw-dock-btn';
        rm.textContent = _t('Remove');
        rm.title = _t('Take this extension off the link. One undo step.');
        rm.dataset.lrdField = `fiber-ext-remove-${base}`;
        rm.addEventListener('click', (e) => {
            e.stopPropagation();
            this.setFiberExtension(box, l.key, null, 'Remove Fiber Extension');
        });
        line.appendChild(rm);
        return line;
    }

    // A typed field that is also a dropdown: the text box, a caret drawn
    // like a select's, and a small list of the offered values. A browser's
    // own suggestion list (a datalist) shows nothing until it is used, and
    // on a Mac reads as a plain text box, so the list here is the app's
    // own and behaves the same in every browser:
    //   - the caret, or a click in the empty field, opens the whole list;
    //     typing opens it narrowed to what matches; Alt+Down or Down opens
    //     it from the keys, Up and Down walk it;
    //   - a pick (a click, or Enter on the lit one) sets the value and
    //     commits it - one write, one history entry - and the field lets
    //     go of the focus;
    //   - anything typed is kept: Enter, Tab or a click away commits it
    //     the way any field's change does (Enter ends the edit, the
    //     app-wide rule);
    //   - Esc closes the list and does nothing else (the field keeps what
    //     it holds, nothing behind the list hears the key); a click
    //     outside, a scroll or a resize closes it too.
    // A value equal to the last one written is never written again, so a
    // pick followed by the field's own change on blur is still one write.
    _dockConnectorCombo({ key, value, title, write, options, className }) {
        const wrap = document.createElement('span');
        wrap.className = 'hw-dock-combo';
        const f = document.createElement('input');
        f.type = 'text';
        f.className = className;
        f.dataset.lrdField = key;
        f.value = value;
        f.title = title;
        f.setAttribute('role', 'combobox');
        f.setAttribute('aria-autocomplete', 'list');
        f.setAttribute('aria-expanded', 'false');
        wrap.appendChild(f);
        const caret = document.createElement('button');
        caret.type = 'button';
        caret.className = 'hw-dock-combo-caret';
        caret.tabIndex = -1;
        caret.dataset.lrdComboCaret = key;
        caret.title = _t('Show the list');
        caret.setAttribute('aria-label', _t('Show the list'));
        wrap.appendChild(caret);

        let last = String(value || '').trim();
        const commit = (v) => {
            if (v === last) return;
            last = v;
            write(v);
        };
        f.addEventListener('change', () => commit(f.value.trim()));

        let menu = null;
        let lit = -1;
        let shown = [];
        let raf = 0;
        let at = null;     // where the field sat when the list was last placed
        const items = () => (menu ? [...menu.children] : []);
        const light = (i) => {
            lit = i;
            items().forEach((o, n) => {
                o.classList.toggle('lit', n === i);
                o.setAttribute('aria-selected', n === i ? 'true' : 'false');
            });
            const o = items()[i];
            if (o) o.scrollIntoView({ block: 'nearest' });
        };
        const place = () => {
            if (!menu) return;
            if (!wrap.isConnected) { close(); return; }
            const r = wrap.getBoundingClientRect();
            at = { top: r.top, left: r.left };
            menu.style.minWidth = `${Math.round(r.width)}px`;
            const h = menu.offsetHeight;
            const below = window.innerHeight - r.bottom;
            const top = (below < h + 4 && r.top > below) ? r.top - h - 2 : r.bottom + 2;
            const left = Math.min(r.left, window.innerWidth - menu.offsetWidth - 4);
            menu.style.top = `${Math.round(Math.max(4, top))}px`;
            menu.style.left = `${Math.round(Math.max(4, left))}px`;
        };
        const follow = () => {
            place();
            if (menu) raf = requestAnimationFrame(follow);
        };
        const onKey = (e) => {
            if (!menu || e.key !== 'Escape' || e.isComposing) return;
            if (escapeCovered(menu, e)) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            close();
        };
        const onOutside = (e) => {
            if (!menu || menu.contains(e.target) || wrap.contains(e.target)) return;
            close();
        };
        // a scroll that carries the field away closes the list; one that
        // leaves it where it was (the focus bringing it into view as the
        // list opened) does not
        const onScroll = (e) => {
            if (!menu || menu.contains(e.target) || !at) return;
            const r = wrap.getBoundingClientRect();
            if (Math.abs(r.top - at.top) > 1 || Math.abs(r.left - at.left) > 1) close();
        };
        function close() {
            if (!menu) return;
            cancelAnimationFrame(raf);
            menu.remove();
            menu = null;
            lit = -1;
            f.setAttribute('aria-expanded', 'false');
            wrap.classList.remove('open');
            window.removeEventListener('keydown', onKey, true);
            document.removeEventListener('mousedown', onOutside, true);
            document.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', close);
        }
        const pick = (v) => {
            close();
            f.value = v;
            commit(v);
            if (document.activeElement === f) f.blur();
        };
        const open = (filter) => {
            const q = String(filter || '').trim().toLowerCase();
            shown = q ? options.filter(o => o.toLowerCase().includes(q)) : options.slice();
            if (!shown.length) { close(); return; }
            if (!menu) {
                menu = document.createElement('div');
                menu.className = 'hw-dock-combo-menu';
                menu.setAttribute('role', 'listbox');
                menu.dataset.lrdComboMenu = key;
                // a press on the list keeps the focus in the field
                menu.addEventListener('mousedown', (e) => e.preventDefault());
                document.body.appendChild(menu);
                f.setAttribute('aria-expanded', 'true');
                wrap.classList.add('open');
                window.addEventListener('keydown', onKey, true);
                document.addEventListener('mousedown', onOutside, true);
                document.addEventListener('scroll', onScroll, true);
                window.addEventListener('resize', close);
                raf = requestAnimationFrame(follow);
            }
            menu.replaceChildren(...shown.map((v) => {
                const o = document.createElement('div');
                o.className = 'hw-dock-combo-option';
                o.setAttribute('role', 'option');
                o.textContent = v;
                if (v === f.value.trim()) o.classList.add('current');
                o.addEventListener('mouseenter', () => light(shown.indexOf(v)));
                o.addEventListener('click', (e) => {
                    e.stopPropagation();
                    pick(v);
                });
                return o;
            }));
            lit = -1;
            place();
        };

        caret.addEventListener('mousedown', (e) => e.preventDefault());
        caret.addEventListener('click', (e) => {
            e.stopPropagation();
            if (menu) { close(); return; }
            if (document.activeElement !== f) f.focus({ preventScroll: true });
            open('');
        });
        f.addEventListener('click', () => {
            if (!menu && !f.value.trim()) open('');
        });
        f.addEventListener('input', () => open(f.value));
        f.addEventListener('blur', () => close());
        f.addEventListener('keydown', (e) => {
            if (e.isComposing) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (!menu) {
                    open('');
                    const at = shown.indexOf(f.value.trim());
                    light(at >= 0 ? at : 0);
                    return;
                }
                const n = shown.length;
                light(e.key === 'ArrowDown' ? (lit + 1) % n : (lit <= 0 ? n - 1 : lit - 1));
            } else if (e.key === 'Enter' && menu) {
                if (lit >= 0 && shown[lit] !== undefined) {
                    // the lit option is the pick; Enter-ends-edit stands
                    // aside on a handled key, pick lets go of the focus
                    e.preventDefault();
                    pick(shown[lit]);
                } else {
                    close();
                }
            } else if (e.key === 'Tab') {
                close();
            }
        });
        return { wrap, field: f };
    }

    // A copper link's NAME, its label the way a fiber cable has one (owner,
    // 2026-11-07): "Cat6A 1" until another is typed; a blank hands the
    // link its default back. Its kind and length ride the write untouched.
    // One request, one entry.
    _dockBuildCopperName(box, l) {
        const f = document.createElement('input');
        f.type = 'text';
        f.className = 'hw-dock-fiber-text hw-dock-fiber-copper-name';
        f.dataset.lrdField = `fiber-copper-name-${box.id}-${l.key}`;
        f.value = l.copper.name || '';
        f.placeholder = l.copper.copper;
        f.title = _t("The name this {cable} run is labeled by, on the box's sheet, "
            + 'the binder and the pull sheet. Blank gives it its default name back.', { cable: l.copper.copper });
        f.addEventListener('change', () => {
            const ft = l.copper.ft;
            this.setFiberLink(box, l.key, { copper: l.copper.copper, ft: ft == null ? null : ft,
                                            name: f.value.trim() }, 'Rename Copper Link');
        });
        return this._sheetRoomy(f, f.value, 11);
    }

    // A copper link's length, in the show's unit: blank is no length. Its
    // kind and name ride the write untouched. One request, one entry.
    _dockBuildCopperLength(box, l) {
        const wrap = document.createElement('span');
        wrap.className = 'hw-dock-fiber-field';
        const f = document.createElement('input');
        f.type = 'text';
        f.inputMode = 'decimal';
        f.className = 'hw-dock-cable-ft';
        f.placeholder = this.cableUnitAbbr();
        f.dataset.lrdField = `fiber-copper-ft-${box.id}-${l.key}`;
        const ft = this.parseCableLength(l.copper.ft);
        f.value = ft !== null ? String(ft) : '';
        const max = this.copperLinkMax(l.copper.copper);
        const say = { cable: l.copper.copper, unit: this.cableUnitWord(), max: max ? this.copperLinkMaxWords(max) : '' };
        f.title = max ? _t("The {cable} run's length in {unit}. {max} is its 10G maximum.", say)
            : _t("The {cable} run's length in {unit}.", say);
        f.addEventListener('change', () => {
            // read the way every typed length is (readTypedLength): the
            // other unit converted and said, text that is no length refused
            const read = this.readTypedLength(f.value.trim(), 'cable');
            if (!read.ok) return;
            this.setFiberLink(box, l.key, { copper: l.copper.copper, ft: read.n }, 'Set Copper Length');
        });
        wrap.appendChild(f);
        wrap.appendChild(document.createTextNode(` ${this.cableUnitAbbr()}`));
        return wrap;
    }

    // One link's cable select: the show's TACs and MTPs ("TAC A · 12 ·
    // 1000' · ST"), then every opticalCON in the show with the free strands
    // this link needs - an opticalCON is shared like a TAC (owner,
    // 2026-10-08), so a QUAD made on one box is offered on the next while
    // it has strands to give; the one this link already takes is always
    // listed - the four New… entries, and None. An unset backup link lists
    // its primary link's cable first - the default the owner asked for -
    // and picking any cable takes its next free strands.
    _dockBuildFiberSelect(box, l) {
        const sel = document.createElement('select');
        sel.className = 'hw-dock-cable-connector hw-dock-fiber-select';
        sel.dataset.lrdField = `fiber-link-cable-${box.id}-${l.key}`;
        sel.title = _t('The cable this link takes. Picking one takes its next free strands; click a strand to change it.')
            + (box.copperLinks ? ` ${_t('Or run it on Cat6A, Cat6 or Cat5e, alone or on a shared Cat snake.')}` : '');
        const opt = (value, label) => {
            const o = document.createElement('option');
            o.value = value;
            o.textContent = label;
            sel.appendChild(o);
        };
        // A gap between the groups of the list - a disabled rule, so the
        // eye finds the cables, the New steps, copper and None apart.
        const gap = () => {
            const o = document.createElement('option');
            o.disabled = true;
            o.textContent = '──────────';
            sel.appendChild(o);
        };
        // An opticalCON is listed while it has the strands this link needs
        // (1 on a BiDi box, else 2) free of other links - or when this link
        // already takes it.
        const fits = (c) => {
            // a Cat snake's link takes one channel
            const need = this.fiberCableIsSnake(c) ? 1 : (box.bidi ? 1 : 2);
            if (l.link && l.link.cable === c.id) return true;
            return this.fiberSpareStrands(c, box, l.key).length >= need;
        };
        const connectors = this.getFiberCables().filter(c => !this.fiberCableIsStranded(c)
            && !this.fiberCableIsSnake(c) && fits(c));
        const stranded = this.getFiberCables().filter(c => this.fiberCableIsStranded(c));
        // the show's Cat snakes, offered only where the box takes Cat
        // cable (an XD), a full one listed and marked "full" as a TAC is
        const snakes = box.copperLinks ? this.getFiberCables().filter(c => this.fiberCableIsSnake(c)) : [];
        // A TAC or MTP with too few strands left for this link is listed
        // but cannot be picked, and says so ("· full"): a pick the server
        // would only refuse is never sent (beta.4 QA: a full TAC drew a
        // 400 and an odd toast).
        const strandedOpt = (c, label) => {
            opt(c.id, fits(c) ? label : _t('{cable} · full', { cable: label }));
            if (!fits(c)) sel.options[sel.options.length - 1].disabled = true;
        };
        // An empty backup link offers its primary's cable ON TOP, named as
        // such and set off by a gap, and the full list follows in its own
        // order - "that reads as confusing ... maybe we do this with a
        // gap" (owner, 2026-09-25), where it used to reorder the list.
        if (l.backup && !l.link) {
            const pKey = `p${l.key.slice(1)}`;
            const primary = ((box.fiberLinks || {})[pKey] || {}).cable;
            const same = primary && (stranded.find(c => c.id === primary)
                || connectors.find(c => c.id === primary) || snakes.find(c => c.id === primary));
            if (same) {
                const port = (box.linkTitles || {})[pKey];
                const name = this.fiberCableOptionText(same);
                strandedOpt(same, port ? _t('{cable} · same as {port}', { cable: name, port })
                    : _t('{cable} · same as the primary', { cable: name }));
                gap();
            }
        }
        stranded.forEach(c => strandedOpt(c, this.fiberCableOptionText(c)));
        connectors.forEach(c => opt(c.id, this.fiberCableOptionText(c)));
        if (sel.options.length) gap();
        opt('new:tac', _t('New TAC…'));
        opt('new:mtp', _t('New MTP…'));
        opt('new:opticalcon-duo', _t('New opticalCON DUO…'));
        opt('new:opticalcon-quad', _t('New opticalCON QUAD…'));
        // An XD's link may run on copper instead (its etherCON beside the
        // opticalCON DUO) - the 10G kinds, Cat6A and under.
        if (box.copperLinks) {
            gap();
            // each by its kind alone (owner, 2026-11-07: "don't need to
            // add copper")
            COPPER_LINK_KINDS.forEach(([kind]) => opt(`cu:${kind}`, kind));
            // then the Cat snakes, shared by the channel like a TAC
            // (owner, 2026-11-18), and the step that makes one
            snakes.forEach(c => strandedOpt(c, this.fiberCableOptionText(c)));
            opt('new:cat-snake', _t('New Cat snake…'));
        }
        gap();
        opt('', _t('None'));
        sel.value = l.copper ? `cu:${l.copper.copper}` : (l.link ? l.link.cable : '');
        sel.addEventListener('change', () => {
            const v = sel.value;
            if (v.startsWith('cu:')) {
                const ft = l.copper ? l.copper.ft : null;
                this.setFiberLink(box, l.key, { copper: v.slice(3), ft: ft == null ? null : ft },
                                  'Set Copper Link');
                return;
            }
            if (v.startsWith('new:')) {
                this._fiberWizard = { boxId: box.id, key: l.key, kind: v.slice(4),
                                      step: v === 'new:tac' || v === 'new:mtp' || v === 'new:cat-snake'
                                          ? 'strands' : 'ft',
                                      // a Cat snake starts as the link's own Cat kind, else Cat6A
                                      copper: l.copper ? l.copper.copper : 'Cat6A',
                                      focus: true };
                this.renderHardwareDock();
                return;
            }
            if (!v) {
                this.setFiberLink(box, l.key, { cable: null }, 'Clear Fiber Link');
                return;
            }
            this.setFiberLink(box, l.key, { cable: v }, 'Set Fiber Link');
        });
        const at = sel.options[sel.selectedIndex];
        return this._sheetRoomy(sel, at ? at.textContent : '', 26, SHEET_LIST_PX);
    }

    // Which strand pick a rebuild must draw open: the one the person is
    // standing in with no choice made yet. A rebuild nobody asked for (a
    // save's late echo, a peer's edit) put the chip back under them and the
    // pick was gone before they could use it; _preserveEditorFocus then
    // hands the focus to the pick drawn in its place. A pick already
    // answered stays out: its own save closes it.
    _fiberPickOpenKey() {
        const a = document.activeElement;
        const key = a && a.dataset ? a.dataset.lrdField : null;
        return key && key.startsWith('fiber-strand-pick-')
            && !a.dataset.lrdPicked ? key : null;
    }

    // A strand as a chip: its swatch (the tracer as a stripe) and its name -
    // or, on an MTP with a documented map, the LEG it arrives on at this
    // box (`leg`, owner 2026-11-18), the strand it is at the processor in
    // its tip. A click turns it into a pick of the cable's strands, by
    // their processor end (each with its leg here on such an MTP) - the
    // ones other links hold are listed, disabled, with who holds them.
    _dockBuildFiberStrandChip(box, l, strand, i, leg = null) {
        const cable = l.cable;
        const chip = document.createElement('button');
        chip.type = 'button';
        // a link still on a bad strand (no good one was free) says so
        const isBad = this.fiberBadStrands(l.cable).includes(Number(strand));
        chip.className = 'hw-dock-fiber-strand' + (isBad ? ' hw-dock-fiber-strand-bad' : '');
        chip.dataset.lrdField = `fiber-strand-${box.id}-${l.key}-${i}`;
        const shown = leg != null ? leg : strand;
        const snake = this.fiberCableIsSnake(cable);
        chip.title = leg != null
            ? _t('Leg {leg} at this box: strand {n} of {cable} at the processor, {polarity}. Click to change it.',
                 { leg, n: strand, cable: cable.name, polarity: mtpPolarityWord(this.fiberMtpPolarity(cable)) })
            : snake ? _t('Channel {n} of {cable}. Click to change it.', { n: strand, cable: cable.name })
                : _t('Strand {n} of {cable}. Click to change it.', { n: strand, cable: cable.name });
        // a Cat snake's channel has no color, nor has a strand read by number
        if (!this.fiberCableIsPlain(cable)) chip.appendChild(this._fiberSwatch(shown, cable));
        const chipName = document.createElement('span');
        chipName.textContent = this.fiberStrandName(shown, cable);
        chip.appendChild(chipName);
        if (isBad) {
            chip.appendChild(document.createTextNode(_tc('bad', 'strand')));
            chip.title = _t('Strand {n} of {cable} is bad. Click to pick another.', { n: strand, cable: cable.name });
        }
        const pickKey = `fiber-strand-pick-${box.id}-${l.key}-${i}`;
        const buildPick = () => {
            const users = this.fiberStrandUsers(cable.id);
            const bad = new Set(this.fiberBadStrands(cable));
            const sel = document.createElement('select');
            sel.className = 'hw-dock-cable-connector hw-dock-fiber-select';
            sel.dataset.lrdField = pickKey;
            for (const n of this.fiberStrandPositions(cable)) {
                const o = document.createElement('option');
                o.value = String(n);
                const who = users.get(n);
                const mine = who && who.box.id === box.id && who.key === l.key;
                const here = leg != null ? this.fiberFarStrand(n, cable) : null;
                const strandName = this.fiberStrandName(n, cable);
                o.textContent = (here != null ? _t('{strand}, leg {leg} here', { strand: strandName, leg: here }) : strandName) + (who && !mine
                    ? ` · ${who.box.displayTitle || who.box.deviceName} · ${this.fiberLinkTitle(who.key, who.box)}` : '')
                    + (bad.has(n) ? ` · ${_tc('bad', 'strand')}` : '');
                o.disabled = (!!who && !mine) || (bad.has(n) && !mine);
                sel.appendChild(o);
            }
            sel.value = String(strand);
            let changed = false;
            sel.addEventListener('change', () => {
                changed = true;
                sel.dataset.lrdPicked = '1';
                const strands = (l.link.strands || []).slice();
                strands[i] = parseInt(sel.value, 10);
                this.setFiberLink(box, l.key, { cable: cable.id, strands },
                    snake ? 'Set Snake Channel' : 'Set Fiber Strands');
            });
            sel.addEventListener('blur', () => { if (!changed) sel.replaceWith(chip); });
            return sel;
        };
        chip.addEventListener('click', (e) => {
            e.stopPropagation();
            const sel = buildPick();
            chip.replaceWith(sel);
            sel.focus();
        });
        return this._fiberPickOpen === pickKey ? buildPick() : chip;
    }

    _fiberSwatch(strand, cable) {
        const sw = document.createElement('span');
        sw.className = 'hw-dock-fiber-swatch';
        const { base, tracer } = this.fiberStrandSwatch(strand, cable);
        sw.style.background = tracer
            ? `linear-gradient(135deg, ${base} 0 58%, ${tracer} 58% 100%)` : base;
        return sw;
    }

    // "New TAC…" and its siblings, one step at a time under the link's row:
    // the strand count (TAC, MTP), the length, the ends (TAC). The cable is
    // made with this link on it in ONE request - one undo step - and takes
    // strands 1..n of it. Enter moves on; Cancel drops it.
    _dockBuildFiberWizard(box, l) {
        const wz = this._fiberWizard;
        const word = this.fiberKindWord(wz.kind);
        const div = document.createElement('div');
        div.className = 'hw-dock-fiber-wizard';
        div.dataset.lrdFiberWizard = `${box.id}:${l.key}`;
        const cap = document.createElement('span');
        cap.className = 'hw-dock-fiber-dim';
        div.appendChild(cap);
        const button = (label, key, title, run) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn hw-dock-btn';
            b.textContent = label;
            b.title = title;
            b.dataset.lrdField = key;
            b.addEventListener('click', (e) => {
                e.stopPropagation();
                run();
            });
            div.appendChild(b);
            return b;
        };
        const field = (type, key, value, placeholder, onEnter) => {
            const f = document.createElement('input');
            f.type = type;
            f.className = type === 'number' ? 'hw-dock-cable-ft' : 'hw-dock-fiber-text';
            if (type === 'number') { f.min = '0'; f.step = 'any'; }
            f.value = value == null ? '' : String(value);
            f.placeholder = placeholder;
            f.dataset.lrdField = key;
            f.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                e.stopPropagation();
                onEnter();
            });
            div.appendChild(f);
            if (wz.focus) {
                wz.focus = false;
                // By the next frame the tray may have been redrawn (a socket
                // echo, the column redeal) and `f` replaced, so focus the
                // field that is there then, found by its key.
                requestAnimationFrame(() => {
                    const live = document.querySelector(`[data-lrd-field="${key}"]`);
                    (live || f).focus();
                });
            }
            return f;
        };
        const step = (next) => {
            Object.assign(wz, next, { focus: true });
            this.renderHardwareDock();
        };
        const snake = wz.kind === 'cat-snake';
        const create = () => {
            const body = { kind: wz.kind, link: { boxId: box.id, key: l.key } };
            if (wz.kind === 'tac' || wz.kind === 'mtp' || snake) body.strands = wz.strands;
            if (snake) body.copper = wz.copper || 'Cat6A';
            if (wz.kind === 'mtp' && wz.polarity) body.polarity = wz.polarity;
            if (wz.ft) body.ft = wz.ft;
            if (wz.connector) body.connector = wz.connector;
            this._fiberWizard = null;
            // (the undo step's name, in English like every one)
            this.createFiberCable(body, `New ${lrdI18n.within('en', () => this.fiberKindWord(wz.kind))}`);
        };
        const base = `fiber-new-${box.id}-${l.key}`;
        if (snake && wz.step === 'strands') {
            // A CAT SNAKE (owner, 2026-11-18): its kind and its channels -
            // 2, 4, 6 or any count typed - then its length.
            cap.textContent = `${_t('New Cat snake')} ·`;
            const kind = document.createElement('select');
            kind.className = 'hw-dock-cable-connector hw-dock-fiber-select';
            kind.dataset.lrdField = `${base}-copper`;
            kind.title = _t('The snake’s Cat kind. Each has its own 10G length.');
            COPPER_LINK_KINDS.forEach(([k]) => {
                const o = document.createElement('option');
                o.value = k;
                o.textContent = k;
                kind.appendChild(o);
            });
            kind.value = wz.copper || 'Cat6A';
            kind.addEventListener('change', () => { wz.copper = kind.value; });
            div.appendChild(kind);
            div.appendChild(document.createTextNode(' channels: '));
            const take = (n) => {
                const v = parseInt(n, 10);
                if (!(Number.isFinite(v) && v >= 1 && String(v) === String(n).trim())) {
                    this._dockSay(_t('Type a whole number of channels, 1 or more.'));
                    return;
                }
                step({ strands: v, step: 'ft' });
            };
            CAT_SNAKE_CHANNELS.forEach(n => button(String(n), `${base}-strands-${n}`,
                _t('A {snake}.', { snake: this.snakeSizeText('', n) }), () => take(n)));
            const f = field('number', `${base}-strands`, wz.strands, 'n', () => take(f.value));
            f.step = '1';
            f.min = '1';
            button(_t('Next'), `${base}-strands-next`, _t('On to the length.'), () => take(f.value));
        } else if (wz.step === 'strands') {
            cap.textContent = _t('New {cable} · strands:', { cable: word });
            const take = (n) => {
                const v = parseInt(n, 10);
                if (!(Number.isFinite(v) && v >= 1 && String(v) === String(n).trim())) {
                    this._dockSay(_t('Type a whole number of strands, 1 or more.'));
                    return;
                }
                step({ strands: v, step: 'ft' });
            };
            FIBER_STRAND_SUGGESTIONS.forEach(n => button(String(n), `${base}-strands-${n}`,
                _t('A {n}-strand {cable}.', { n, cable: word }), () => take(n)));
            const f = field('number', `${base}-strands`, wz.strands, 'n', () => take(f.value));
            f.step = '1';
            f.min = '1';
            button(_t('Next'), `${base}-strands-next`, _t('On to the length.'), () => take(f.value));
        } else if (wz.step === 'ft') {
            cap.textContent = _t('New {cable} · length:', { cable: snake ? this.catSnakeWord(wz) : word });
            const go = () => {
                const read = this.readTypedLength(f.value.trim(), word);
                if (!read.ok) return;
                const v = read.n;
                if (wz.kind === 'tac') step({ ft: v, step: 'connector' });
                else { wz.ft = v; create(); }
            };
            // text, so "30m" in a feet show can be typed (readTypedLength)
            const f = field('text', `${base}-ft`, wz.ft, this.cableUnitAbbr(), go);
            f.className = 'hw-dock-cable-ft';
            f.inputMode = 'decimal';
            div.appendChild(document.createTextNode(` ${this.cableUnitAbbr()} `));
            // An MTP's polarity, on the same step as its length (owner,
            // 2026-11-18): Type A unless another is picked, so Create or
            // Enter makes a Type A as it always did.
            if (wz.kind === 'mtp') div.appendChild(this._dockBuildMtpPolarity(
                `${base}-polarity`, wz.polarity || 'A', (v) => { wz.polarity = v; }));
            button(wz.kind === 'tac' ? _t('Next') : _t('Create'), `${base}-ft-next`,
                wz.kind === 'tac' ? _t('On to the ends.')
                    : snake ? _t('Make the snake on this link.') : _t('Make the {cable} on this link.', { cable: word }), go);
        } else {
            cap.textContent = _t('New {cable} · ends:', { cable: word });
            TAC_CONNECTORS.forEach(c => button(c, `${base}-conn-${c.replace(/\s+/g, '-')}`,
                _t('{connector} on both ends. Makes the TAC on this link.', { connector: c }),
                () => { wz.connector = c; create(); }));
            const f = field('text', `${base}-conn`, wz.connector, _tc('other', 'connector'), () => {
                wz.connector = f.value.trim();
                create();
            });
            f.setAttribute('list', `hw-fiber-connectors-${box.id}`);
            button(_t('Create'), `${base}-create`, _t('Make the TAC on this link, ends as typed, or none.'), () => { wz.connector = f.value.trim(); create(); });
        }
        button(_t('Cancel'), `${base}-cancel`, _t('Make nothing.'), () => {
            this._fiberWizard = null;
            this.renderHardwareDock();
        });
        return div;
    }

    // An MTP's POLARITY picker (owner, 2026-11-18), "Polarity  Type A", on
    // the New MTP step and in the cable's editor: Type A, B or C, Type A
    // first - what Neutrik and touring stock ship as. `onPick` gets the
    // letter.
    _dockBuildMtpPolarity(key, value, onPick) {
        const lab = document.createElement('label');
        lab.className = 'hw-dock-fiber-field';
        const s = document.createElement('span');
        s.className = 'hw-dock-fiber-dim';
        s.textContent = _t('polarity');
        lab.appendChild(s);
        const sel = document.createElement('select');
        sel.className = 'hw-dock-cable-connector hw-dock-fiber-select';
        sel.dataset.lrdField = key;
        sel.title = _t('The MTP trunk’s polarity, off its label. The legs printed at the '
            + 'breakout box follow it. Most touring MTP is Type A.');
        this.fiberMtpPolarities().forEach(p => {
            const o = document.createElement('option');
            o.value = p;
            o.textContent = mtpPolarityWord(p);
            sel.appendChild(o);
        });
        sel.value = value || 'A';
        sel.addEventListener('change', () => onPick(sel.value));
        lab.appendChild(sel);
        return lab;
    }

    // One cable's own fields, under the link it was opened from. Each
    // commit is one request and one history entry.
    _dockBuildFiberEditor(box, l) {
        const cable = l.cable;
        const ed = document.createElement('div');
        ed.className = 'hw-dock-fiber-editor';
        ed.dataset.lrdFiberEditor = cable.id;
        const put = (body, action) => this.setFiberCable(cable.id, body, action);
        const field = (label, el) => {
            const lab = document.createElement('label');
            lab.className = 'hw-dock-fiber-field';
            const s = document.createElement('span');
            s.className = 'hw-dock-fiber-dim';
            s.textContent = label;
            lab.appendChild(s);
            lab.appendChild(el);
            ed.appendChild(lab);
            return el;
        };
        const input = (type, key, value, cls) => {
            const f = document.createElement('input');
            f.type = type;
            f.className = cls || (type === 'number' ? 'hw-dock-cable-ft' : 'hw-dock-fiber-text');
            f.value = value == null ? '' : String(value);
            f.dataset.lrdField = key;
            return f;
        };
        const name = field(_t('name'), this._sheetRoomy(
            input('text', `fiber-cable-name-${cable.id}`, cable.name), cable.name, 14));
        const snake = this.fiberCableIsSnake(cable);
        name.addEventListener('change', () => put({ name: name.value },
            snake ? 'Rename Cat Snake' : 'Rename Fiber Cable'));
        if (snake) {
            this._dockBuildSnakeEditor(cable, ed, field, input, put);
            return ed;
        }
        // its type (owner, 2026-12-24: TAC 6 to MTP 24 in place), the
        // patches kept on their strands (app-fiber.js fiberTypeChoices)
        const type = document.createElement('select');
        type.className = 'hw-dock-cable-connector hw-dock-fiber-select';
        type.dataset.lrdField = `fiber-cable-type-${cable.id}`;
        type.title = _t('What this fiber is. Its patches stay on the same strands.');
        this.fiberTypeChoices(cable).forEach(c => type.appendChild(new Option(c.text, c.value)));
        type.value = this.fiberTypeValue(cable);
        field(_t('type'), type).addEventListener('change', () => {
            // a refusal leaves the list on the type the fiber still has
            this.changeFiberType(cable, type.value).then(() => {
                type.value = this.fiberTypeValue(this.getFiberCable(cable.id) || cable);
            });
        });
        if (this.fiberCableIsStranded(cable)) {
            const n = field(_t('strands'), input('number', `fiber-cable-strands-${cable.id}`, cable.strands));
            n.min = '1';
            n.step = '1';
            n.addEventListener('change', () => {
                const v = parseInt(n.value, 10);
                if (!(Number.isFinite(v) && v >= 1)) {
                    n.value = String(cable.strands);
                    this._dockSay(_t('Type a whole number of strands, 1 or more.'));
                    return;
                }
                put({ strands: v }, 'Set Fiber Strand Count');
            });
        }
        const ft = field(this.cableUnitAbbr(), input('text', `fiber-cable-ft-${cable.id}`,
            Number(cable.ft) > 0 ? cable.ft : '', 'hw-dock-cable-ft'));
        ft.inputMode = 'decimal';
        ft.placeholder = '';
        ft.addEventListener('change', () => {
            // read the way every typed length is (readTypedLength)
            const read = this.readTypedLength(ft.value.trim(), 'fiber');
            if (!read.ok) return;
            put({ ft: read.n }, 'Set Fiber Length');
        });
        if (cable.kind === 'mtp') {
            // its polarity (owner, 2026-11-18): the legs the box end and
            // the binder print follow it. One request, one undo step.
            ed.appendChild(this._dockBuildMtpPolarity(`fiber-cable-polarity-${cable.id}`,
                this.fiberMtpPolarity(cable),
                (v) => put({ polarity: v }, 'Set MTP Polarity')));
        }
        if (cable.kind === 'tac') {
            const conn = field(_t('ends'), this._sheetRoomy(
                input('text', `fiber-cable-connector-${cable.id}`, cable.connector), cable.connector, 14));
            conn.placeholder = 'ST, LC, LC duplex …';
            conn.setAttribute('list', `hw-fiber-connectors-${box.id}`);
            conn.addEventListener('change', () => put({ connector: conn.value.trim() }, 'Set Fiber Ends'));
            field(_t('plugs'), this.fiberPlugsSelect(cable, `fiber-cable-plugs-${cable.id}`));
        }
        const labels = document.createElement('select');
        labels.className = 'hw-dock-cable-connector hw-dock-fiber-select';
        labels.dataset.lrdField = `fiber-cable-labels-${cable.id}`;
        [['colors', _t('colors')], ['numbers', _t('numbers')]].forEach(([v, t]) => {
            const o = document.createElement('option');
            o.value = v;
            o.textContent = t;
            labels.appendChild(o);
        });
        labels.value = cable.labels === 'numbers' ? 'numbers' : 'colors';
        field(_t('strands read'), labels).addEventListener('change',
            () => put({ labels: labels.value }, 'Set Strand Labels'));
        const sub = input('checkbox', `fiber-cable-subunits-${cable.id}`, '', 'hw-dock-fiber-check');
        sub.checked = !!cable.subunits;
        field(_t('sub-units of 12'), sub).addEventListener('change',
            () => put({ subunits: sub.checked }, 'Set Strand Labels'));
        const names = document.createElement('div');
        names.className = 'hw-dock-fiber-names';
        const plain = { ...cable, strandNames: {} };
        for (const n of this.fiberStrandPositions(cable)) {
            const cell = document.createElement('label');
            cell.className = 'hw-dock-fiber-name';
            if (!this.fiberCableIsPlain(cable)) cell.appendChild(this._fiberSwatch(n, cable));
            const f = input('text', `fiber-strand-name-${cable.id}-${n}`,
                (cable.strandNames || {})[String(n)] || '');
            f.placeholder = fiberStrandName(n, plain);
            f.title = _t("Strand {n}'s name. Blank reads {name}.", { n, name: f.placeholder });
            f.addEventListener('change', () => put(
                { strandName: { strand: n, name: f.value } }, 'Rename Strand'));
            cell.appendChild(f);
            names.appendChild(cell);
        }
        ed.appendChild(names);
        const done = document.createElement('button');
        done.type = 'button';
        done.className = 'btn hw-dock-btn';
        done.textContent = _t('Done');
        done.dataset.lrdField = `fiber-edit-done-${cable.id}`;
        done.addEventListener('click', (e) => {
            e.stopPropagation();
            this._fiberEdit = null;
            this.renderHardwareDock();
        });
        ed.appendChild(done);
        return ed;
    }

    // A Cat snake's own fields, after its name in the editor (owner,
    // 2026-11-18): its kind, its channel count and its length - each one
    // request and one history entry - then Done. No colors, ends,
    // polarity or channel names.
    _dockBuildSnakeEditor(cable, ed, field, input, put) {
        const kind = document.createElement('select');
        kind.className = 'hw-dock-cable-connector hw-dock-fiber-select';
        kind.dataset.lrdField = `fiber-cable-copper-${cable.id}`;
        COPPER_LINK_KINDS.forEach(([k]) => {
            const o = document.createElement('option');
            o.value = k;
            o.textContent = k;
            kind.appendChild(o);
        });
        kind.value = cable.copper || 'Cat6A';
        field(_t('kind'), kind).addEventListener('change', () => put({ copper: kind.value }, 'Set Cat Snake Kind'));
        const n = field(_t('channels'), input('number', `fiber-cable-strands-${cable.id}`, cable.strands));
        n.min = '1';
        n.step = '1';
        n.addEventListener('change', () => {
            const v = parseInt(n.value, 10);
            if (!(Number.isFinite(v) && v >= 1)) {
                n.value = String(cable.strands);
                this._dockSay(_t('Type a whole number of channels, 1 or more.'));
                return;
            }
            put({ strands: v }, 'Set Cat Snake Channels');
        });
        const ft = field(this.cableUnitAbbr(), input('text', `fiber-cable-ft-${cable.id}`,
            Number(cable.ft) > 0 ? cable.ft : '', 'hw-dock-cable-ft'));
        ft.inputMode = 'decimal';
        const max = this.copperLinkMax(cable.copper);
        const say = { unit: this.cableUnitWord(), max: max ? this.copperLinkMaxWords(max) : '' };
        ft.title = max ? _t("The snake's length in {unit}. {max} is its 10G maximum.", say) : _t("The snake's length in {unit}.", say);
        ft.addEventListener('change', () => {
            const read = this.readTypedLength(ft.value.trim(), 'snake');
            if (!read.ok) return;
            put({ ft: read.n }, 'Set Cat Snake Length');
        });
        const done = document.createElement('button');
        done.type = 'button';
        done.className = 'btn hw-dock-btn';
        done.textContent = _t('Done');
        done.dataset.lrdField = `fiber-edit-done-${cable.id}`;
        done.addEventListener('click', (e) => {
            e.stopPropagation();
            this._fiberEdit = null;
            this.renderHardwareDock();
        });
        ed.appendChild(done);
    }

    // "With checked: Fill" - the typed length into ONLY the checked rows of
    // this sheet, each taking what its own field takes: a loose socket's
    // entry is its home run, a snaked socket's its extension from the
    // fan-out (the same portCables store, read apart by whether the
    // socket is snaked - setPortCable's rule). A stored connector rides
    // the write untouched. A checked row of another box on this sheet (a
    // loop's far box on a folded sheet, `sheetOwner`) is written on that
    // box's own store; checks on cards or boxes this sheet does not list
    // are not its rows. ONE entry however many boxes it wrote ('Set Port
    // Cable', or 'Set Port Extension' when every checked row is a member):
    // each box is its own PUT, the last one the entry. The checkboxes are the
    // gesture and the fill consumes them, as Snake does; nothing checked
    // says so and writes nothing. A checked row is written whether or not
    // a screen is on it: the check is the pick. A locked screen's row keeps
    // its cable and its check, and the screen is named once.
    fillTickedPortCables(owner, ft, ports) {
        // a self-backing box's backup output row has no checkbox of its own
        const list = (ports || owner.rec.ports || [])
            .filter(p => !p.cableKey && this._cableTicked(p.sheetOwner || owner, p.number));
        if (!list.length) {
            this._dockSay(_t('Check the ports first, then Fill.'));
            return Promise.resolve();
        }
        const touched = new Map();
        const held = [];
        let snaked = 0;
        let wrote = 0;
        list.forEach(p => {
            const at = p.sheetOwner || owner;
            const k = `${at.kind}:${at.id}`;
            if (!touched.has(k)) {
                const stores = this._dataCableStores(at);
                touched.set(k, { owner: at, stores,
                                 before: JSON.stringify(stores.portCables) });
            }
            const cables = touched.get(k).stores.portCables;
            const key = String(p.number);
            if (this._portHeldFrom(at, p.number, held, (cables[key] || {}).ft === ft)) return;
            wrote += 1;
            const next = { ft };
            if (cables[key] && cables[key].connector) next.connector = cables[key].connector;
            cables[key] = next;
            if (this.dataPortSnake(at, p.number)) snaked += 1;
        });
        if (held.length) {
            this._snakePickRefused(held, `A fill of ${this._snakePortsWords(held)}`, 'data_port_locked_refused');
        }
        const changed = [...touched.values()]
            .filter(t => JSON.stringify(t.stores.portCables) !== t.before);
        if (!changed.length) return Promise.resolve();
        const kept = (p) => held.some(m => m.socket === p.number && m.id === (p.sheetOwner || owner).id);
        list.forEach(p => { if (!kept(p)) this._setCableTick(p.sheetOwner || owner, p.number, false); });
        const action = snaked === wrote ? 'Set Port Extension' : 'Set Port Cable';
        let chain = Promise.resolve();
        changed.forEach((t, i) => {
            chain = chain.then(() => this._dataCablePut(t.owner, t.stores,
                i === changed.length - 1 ? action : null));
        });
        return chain;
    }
}

for (const k of Object.getOwnPropertyNames(_DockCableSheets.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_DockCableSheets.prototype, k));
    }
}
