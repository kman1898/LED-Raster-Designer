// app-cable-labels: sticker sheets for the show's cables (File > Cable
// Labels…), and the same labels as a spreadsheet for label software.
//
// EVERY CABLE GETS TWO LABELS, BOTH THE SAME (owner, 2026-12-28), so no one
// can put one on the wrong end. What gets them: the data cables, the snakes,
// the fiber and the power multis. No circuits, no gear, no jumpers.
//
// NOTHING IS READ TWICE. The cables, their names, screens and lengths are the
// pull list's own (app-pull-list.js pullCables, off the walk that says the
// pull sheet's rows), and what a fiber's ends plug into is what the binder's
// fiber pages draw (app-binder-fiber.js _bfdRow, _bfsEnds). This file says
// which of those go on a label:
//   data cable   its name · its screens · its length
//   snake        its name · every screen it feeds · its length
//   fiber        its name · its processor's end · its breakout's end · its
//                length
//   power multi  its name alone
// A backup cable says Backup before its length; a cable with no length typed
// has no length on it. Each kind runs in the order of its names.
// A fiber's end in one device says its ports ("USR (Trunk A, Trunk B)"); an
// end in several says the devices alone, a run of them by its ends, "XD A …
// J" (every port of every box printed too small to read). The spreadsheet has
// them all with their ports.
//
// THE SHEETS ARE LAID OUT ONCE, on the server (cable_labels.py lay_out): the
// preview here draws what it returns, and the PDF prints it. A cable left out
// takes no sticker: its labels go from the sheets to the Left out strip under
// them, dimmed, and a click there puts it back.
//
// THE LABELS ARE PAPER: what they say is in the binder's language, where the
// show names one, and the window round them in the app's. The spreadsheet's
// column headings stay English in every language: label software finds its
// fields by them.
//
// THE CHOICES are the show's (project.cableLabels = { kinds, sheet, start,
// skip }), as the binder's are: kept as a file is saved or the window closes,
// one undo step, and only where they changed. `skip` holds the cables' keys
// (their socket, snake, fiber, or distro and number), so a cable stays left
// out wherever it moves in the list.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

// The checkboxes, in the order the labels print.
const KINDS = [
    ['data', _tk('Data cable'), _tk('Data cables')],
    ['snake', _tk('Snake'), _tk('Snakes')],
    ['fiber', _tk('Fiber'), _tk('Fiber')],
    ['multi', _tk('Power multi'), _tk('Power multis')],
];
const DEFAULT_SHEET = '5160';

function esc(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
const figure = (n) => n.toLocaleString('en-US');
const cableCount = (n) => _tn('{n} cable', '{n} cables', n, { n: figure(n) });

class _CableLabels {

    // ---- what the labels say -------------------------------------------------

    // Every cable of the show as its label, in print order: [{ key, group,
    // name, lines, ...the spreadsheet's columns }]. A line is a string, or a
    // list the sheet may cut short: { items, lead, counts }, `counts` how many
    // things each item stands for.
    cableLabelRecords() {
        const names = new Map(((this.project && this.project.layers) || [])
            .map(l => [String(l.id), String(l.name || '').trim()]));
        const drawn = this._cableLabelRuns();
        const cables = this.pullCables();
        const snakes = new Map(((this.project && this.project.snakes) || []).map(s => [s.id, s]));
        const out = [];
        for (const [group, kindWord] of KINDS) {
            const mine = cables.filter(c => c.kind === group)
                .sort((a, b) => this._pullNaturalCompare(a.name, b.name));
            for (const c of mine) {
                const screens = c.layerIds.map(id => names.get(String(id)) || '').filter(Boolean);
                const run = drawn.get(c.key) || null;
                const ext = c.key.startsWith('ext:');
                const backup = c.backup || !!(run && run.backup);
                const note = backup ? (ext ? _t('Backup extension') : _t('Backup')) : ext ? _t('Extension') : '';
                let end1 = [], end2 = screens;
                if (run || c.cable || c.link) [end1, end2] = run ? [run.end1, run.end2] : [[], []];
                else if (c.to) [end1, end2] = [[c.from], [c.to]];
                else if (c.from) end1 = [c.from];
                else if (ext) end1 = [(snakes.get(c.snake) || {}).name || _t('Snake')];
                else if (c.snake) end1 = this._cableLabelSnakeUnits(snakes.get(c.snake));
                else if (c.owner) end1 = [this._cableLabelSocket(c.owner, c.port)];
                end1 = end1.filter(Boolean);
                end2 = end2.filter(Boolean);
                const near = (run && run.say1) || { items: end1 };
                const far = (run && run.say2) || { items: end2 };
                const foot = [note, c.length].filter(Boolean).join(' · ');
                const lines = group === 'multi' ? []
                    : group === 'fiber' ? [near, { ...far, lead: end1.length ? _tc('to', 'the other end of a cable') : '' }, foot]
                        : [{ items: screens }, foot];
                out.push({
                    key: c.key, group, name: String(c.name || this.pullTypeText(c.type) || '').trim(),
                    lines: lines.filter(l => (typeof l === 'string' ? l : l.items.length)),
                    screen: screens.join(', '), length: c.length || '', type: this.pullTypeText(c.type),
                    end1: end1.join(', '), end2: end2.join(', '), kind: _t(kindWord), note,
                });
            }
        }
        return out;
    }

    // Where a data cable plugs in: "CVT4K-S A (3)", the unit and the number
    // printed at the socket.
    _cableLabelSocket(owner, socket) {
        const title = owner.kind === 'cvt' ? this.pullBoxTitle(owner.rec) : this.dataOwnerTitle(owner);
        const n = parseInt(socket, 10);
        const port = ((owner.rec || {}).ports || []).find(p => p.number === n);
        const number = (port && port.localNumber) || (Number.isFinite(n) ? n : '');
        return number ? `${title} (${number})` : title;
    }

    // The units a snake's channels come off, each once.
    _cableLabelSnakeUnits(snake) {
        const out = [];
        for (const m of (snake && snake.members) || []) {
            const owner = this._dataCableOwner(m.kind, m.id);
            const title = !owner ? '' : owner.kind === 'cvt' ? this.pullBoxTitle(owner.rec) : this.dataOwnerTitle(owner);
            if (title && !out.includes(title)) out.push(title);
        }
        return out;
    }

    // What each end of every fiber, Cat snake and Cat link plugs into, by the
    // cable's key (pullCables): { end1, end2, say1, say2, backup }, each end
    // its units with their ports in brackets, as the pull sheet writes a box:
    // "XD A (X1)"; `say1` / `say2` are the same ends as a label says them
    // (_cableLabelEnd). Two units of one name are two units here: a box reads
    // "XD A of HL CHAT", by its processor. Read off the runs the
    // binder's fiber pages draw; a fiber no run takes yet reads the places its
    // pick list row runs between.
    _cableLabelRuns() {
        const out = new Map();
        // (`id` is the unit itself, whatever its name)
        const put = (key, side, id, name, port, of = '') => {
            if (!out.has(key)) out.set(key, { end1: new Map(), end2: new Map(), backup: true });
            const end = out.get(key)[side];
            if (!name) return;
            if (!end.has(id)) end.set(id, { name, of, ports: [] });
            const ports = end.get(id).ports;
            if (port && !ports.includes(port)) ports.push(port);
        };
        const say = (key, link, k) => {
            const legs = link.legs || [];
            const ends = this._bfsEnds(link, k, 0);
            const across = (leg) => (leg.cable.name || this.fiberKindWord(leg.cable.kind));
            // (a signal is drawn under its own name; what the cable plugs into
            // is the device it comes from)
            const sig = link.signal;
            const from = sig && k === 0 && String((sig.from || {}).device || '').trim();
            const gear = (end, name) => `gear:${(end || {}).place || ''}|${name}`;
            const of = link.proc ? this._bProcessorTitle(link.proc) : '';
            if (k > 0) put(key, 'end1', `barrel:${legs[k - 1].at || ''}`, ends.unit, across(legs[k - 1]));
            else put(key, 'end1', sig ? gear(sig.from, from) : `proc:${link.proc.id}|${ends.unit}`, from || ends.unit, ends.output);
            if (k < legs.length - 1) put(key, 'end2', `barrel:${legs[k].at || ''}`, ends.boxName, across(legs[k + 1]));
            else put(key, 'end2', sig ? gear(sig.to, ends.boxName) : `box:${link.box.id}`, ends.boxName, ends.input, of);
            const spare = (link.r && link.r.backup) || (!!link.box && this._bfBoxBacksUp(link.box));
            if (!spare) out.get(key).backup = false;
        };
        const { cables, groups } = this._bfdRuns(this._bfProcessors(false));
        for (const item of [...cables, ...groups.flatMap(g => this._bfbCableItems(g))]) {
            for (const link of item.rows) {
                if (!item.cable) { say(`cu:${link.r.link.box.id}:${link.r.link.key}`, link, 0); continue; }
                (link.legs || []).forEach((leg, k) => { if (leg.cable.id === item.cable.id) say(`fib:${leg.cable.id}`, link, k); });
            }
        }
        for (const p of this._bfProcessors(true)) {
            for (const r of p.rows) say(`fib:${r.link.cable.id}`, this._bfdRow(p, r), 0);
        }
        for (const c of this.fiberPickRows().cables) {
            const key = `fib:${c.cableId}`;
            if (out.has(key) && (out.get(key).end1.size || out.get(key).end2.size)) continue;
            put(key, 'end1', c.from, c.from, '');
            put(key, 'end2', c.to, c.to, '');
            out.get(key).backup = false;
        }
        const units = (end) => {
            const list = [...end.values()];
            const same = (u) => list.filter(x => x.name === u.name).length > 1;
            return list.map(u => ({ name: same(u) && u.of ? _t('{box} of {processor}', { box: u.name, processor: u.of }) : u.name, ports: u.ports }))
                .sort((a, b) => this._pullNaturalCompare(a.name, b.name));
        };
        const text = (list) => list.map(u => (u.ports.length ? `${u.name} (${this.fiberPortRunText(u.ports)})` : u.name));
        return new Map([...out].map(([key, e]) => {
            const [one, two] = [units(e.end1), units(e.end2)];
            return [key, { end1: text(one), end2: text(two), backup: e.backup,
                           say1: this._cableLabelEnd(one), say2: this._cableLabelEnd(two) }];
        }));
    }

    // An end as its label says it: { items, counts }. One unit keeps its
    // ports, a run of them by its ends and past four the first three and how
    // many more; several units are their names alone. Units nothing tells
    // apart are counted, never said as one: "2 x SX40".
    _cableLabelEnd(units) {
        if (units.length === 1) {
            const [{ name, ports }] = units;
            const run = this.fiberPortRunText(ports);
            const parts = run === ports.join(', ') ? this._cableLabelFold(ports) : [{ text: run, count: ports.length }];
            const kept = parts.length > 4 ? parts.slice(0, 3) : parts;
            const more = parts.slice(kept.length).reduce((n, p) => n + p.count, 0);
            const said = [...kept.map(p => p.text), ...(more ? [_t('+{n} more', { n: more })] : [])].join(', ');
            return { items: [said ? `${name} (${said})` : name], counts: [1] };
        }
        const many = new Map();
        for (const u of units) many.set(u.name, (many.get(u.name) || 0) + 1);
        const parts = this._cableLabelFold([...many.keys()], (name) => many.get(name) > 1)
            .map(p => (many.get(p.text) > 1 ? { text: `${many.get(p.text)} x ${p.text}`, count: many.get(p.text) } : p));
        return { items: parts.map(p => p.text), counts: parts.map(p => p.count) };
    }

    // Names with their runs folded: [{ text, count }], in the order given. A
    // run is three or more that differ only in the number or the one capital
    // letter they end in, each one following the last: "SR IMAG 1 … 3", "XD
    // A … J", "VX A-1 … A-4". That is the pull sheet's way of writing a run
    // of multis (_pullCompressNames), used for every name here: beside the
    // "to" between a cable's ends a "1 to 3" would read as an end, and an
    // "A-J" as one box ("CVT4K-S A-B" is one). `apart` names stay as they are.
    _cableLabelFold(names, apart = () => false) {
        const groups = new Map();
        const parts = names.map((name) => {
            const part = { text: name, count: 1 };
            const m = apart(name) ? null : name.match(/^(.*?)(\d+)$/) || name.match(/^(|.*\s)([A-Z])$/);
            if (!m) return part;
            const [, head, end] = m;
            const token = head.match(/\S*$/)[0];
            const dashed = /-$/.test(token);
            // ("13x5" and "19x11" are sizes, and "01" follows "00", never "0")
            if (/\d/.test(token) && !dashed) return part;
            const digits = /\d/.test(end);
            const key = `${head}\u0000${digits ? (end.length > 1 && end[0] === '0' ? end.length : 'n') : 'A'}`;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push({ part, at: digits ? Number(end) : end.charCodeAt(0), last: dashed ? token + end : end });
            return part;
        });
        const gone = new Set();
        for (const group of groups.values()) {
            group.sort((a, b) => a.at - b.at);
            for (let i = 0, j; i < group.length; i = j) {
                for (j = i + 1; j < group.length && group[j].at === group[j - 1].at + 1;) j++;
                if (j - i < 3) continue;
                group[i].part.text = `${group[i].part.text} … ${group[j - 1].last}`;
                group[i].part.count = j - i;
                for (let k = i + 1; k < j; k++) gone.add(group[k].part);
            }
        }
        return parts.filter(p => !gone.has(p));
    }

    // The language the labels are in: the one the show's binder names, else
    // the app's own ('').
    _cableLabelLanguage() {
        return this.binderChoices().lang || '';
    }

    // ---- the choices, kept with the show --------------------------------------

    // The show's choices, whole whatever is stored.
    cableLabelChoices() {
        const s = (this.project && this.project.cableLabels) || {};
        const kinds = {};
        for (const [k] of KINDS) kinds[k] = !(s.kinds && s.kinds[k] === false);
        const start = Math.floor(Number(s.start));
        return { kinds, sheet: typeof s.sheet === 'string' && s.sheet ? s.sheet : DEFAULT_SHEET,
                 start: start > 1 ? start : 1,
                 skip: Array.isArray(s.skip) ? s.skip.filter(k => typeof k === 'string') : [] };
    }

    // The window's choices onto the show: one undo step and one save, and
    // nothing where they are as they were. True when they changed.
    _keepCableLabelChoices() {
        const w = this._cableLabels;
        if (!this.project || !w) return false;
        return this.setCableLabelChoices(w.choices);
    }

    setCableLabelChoices(choices) {
        if (JSON.stringify(choices) === JSON.stringify(this.cableLabelChoices())) return false;
        this.project.cableLabels = JSON.parse(JSON.stringify(choices));
        this.saveState('Set Cable Labels');
        // (the pull sheet's queue, which an undo or a File > Open waits for)
        this._postPullSheetState(['cableLabels']);
        return true;
    }

    // ---- the window ------------------------------------------------------------

    initCableLabels() {
        const modal = document.getElementById('cable-labels-modal');
        if (!modal || this._cableLabelsWired) return;
        this._cableLabelsWired = true;
        const at = (id) => document.getElementById(`cable-labels-${id}`);
        const set = (fn) => { if (this._cableLabels) { fn(this._cableLabels.choices); this._drawCableLabels(); } };
        at('close').addEventListener('click', () => this.closeCableLabels());
        modal.addEventListener('click', (e) => { if (e.target === modal) this.closeCableLabels(); });
        at('kinds').addEventListener('change', (e) => {
            const kind = e.target && e.target.dataset.kind;
            if (kind) set(c => { c.kinds[kind] = e.target.checked; });
        });
        at('sheet').addEventListener('change', (e) => {
            set(c => { c.sheet = e.target.value; c.start = 1; });
            this._syncCableLabelStart();
        });
        at('start').addEventListener('input', (e) => {
            const n = Math.floor(Number(e.target.value));
            if (n >= 1) set(c => { c.start = Math.min(n, this._cableLabelsPerPage()); });
        });
        at('start').addEventListener('change', () => this._syncCableLabelStart());
        at('none').addEventListener('click', () => set(c => {
            c.skip = [...new Set([...c.skip, ...this._cableLabelsShown().map(r => r.key)])];
        }));
        at('all').addEventListener('click', () => set(c => { c.skip = []; }));
        at('pdf').addEventListener('click', () => this.saveCableLabels('pdf'));
        at('csv').addEventListener('click', () => this.saveCableLabels('csv'));
        // A label leaves its cable out, or puts it back; a used spot is where
        // the labels start.
        const press = (e) => {
            const label = e.target.closest('[data-cable]');
            const spot = e.target.closest('[data-start]');
            if (label) this.toggleCableLabel(label.dataset.cable);
            else if (spot) { set(c => { c.start = Number(spot.dataset.start); }); this._syncCableLabelStart(); }
            return !!(label || spot);
        };
        const pane = at('pane');
        pane.addEventListener('click', press);
        pane.addEventListener('keydown', (e) => {
            if ((e.key === 'Enter' || e.key === ' ') && press(e)) e.preventDefault();
        });
        // Both labels of a cable light up together.
        const light = (e) => {
            const on = e.type === 'mouseover' && e.target.closest('[data-cable]');
            pane.querySelectorAll('.cl-lit').forEach(el => el.classList.remove('cl-lit'));
            if (on) pane.querySelectorAll(`[data-cable="${CSS.escape(on.dataset.cable)}"]`).forEach(el => el.classList.add('cl-lit'));
        };
        pane.addEventListener('mouseover', light);
        pane.addEventListener('mouseout', light);
        // A key pressed here is the window's: Delete, or a key of a tab,
        // never reaches the screens behind it. Escape, and the keys with
        // Ctrl or Cmd (undo among them), work as everywhere.
        modal.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' && !e.ctrlKey && !e.metaKey) e.stopPropagation();
        });
        // Undo and redo move the show under the window: it is read again.
        document.addEventListener('keydown', (e) => {
            if (!this.isCableLabelsOpen() || !(e.metaKey || e.ctrlKey) || String(e.key).toLowerCase() !== 'z') return;
            setTimeout(() => { if (this.isCableLabelsOpen()) this._readCableLabels(); }, 60);
        });
    }

    isCableLabelsOpen() {
        const modal = document.getElementById('cable-labels-modal');
        return !!modal && modal.style.display === 'block';
    }

    async openCableLabels() {
        if (typeof this._standInHoldsFiles === 'function' && this._standInHoldsFiles('cable-labels')) return;
        const modal = document.getElementById('cable-labels-modal');
        if (!modal || !this.project) return;
        this._cableLabels = null;
        document.getElementById('cable-labels-sheets').innerHTML = '';
        modal.style.display = 'block';
        modal.dataset.busy = '1';
        modal.querySelector('.modal-content').focus();
        // the ports as the screens stand now, and the sheets there are
        await this._hardwareReady();
        if (!this._cableLabelSheets) {
            this._cableLabelSheets = await fetch('/api/cable-labels/sheets')
                .then(r => (r.ok ? r.json() : null)).catch(() => null);
        }
        // (a language that could not be fetched: the labels are in English)
        await lrdI18n.ready(this._cableLabelLanguage());
        if (this.isCableLabelsOpen()) await this._readCableLabels(true);
    }

    // The show read into the window: its cables and its choices.
    _readCableLabels(opening = false) {
        const lang = this._cableLabelLanguage();
        const records = this._inPaperLanguage({ lang }, () => this.cableLabelRecords());
        const choices = this.cableLabelChoices();
        if (!(this._cableLabelSheets || []).some(s => s.id === choices.sheet)) choices.sheet = DEFAULT_SHEET;
        this._cableLabels = { records, choices, lang, layout: null };
        choices.start = Math.min(choices.start, this._cableLabelsPerPage());
        if (opening) {
            const by = {};
            for (const [k] of KINDS) by[k] = records.filter(r => r.group === k).length;
            sendClientLog('cable_labels_open', by);
        }
        const show = document.getElementById('cable-labels-show');
        if (show) show.textContent = this.project.name || _t('Untitled Project');
        document.getElementById('cable-labels-sheet').innerHTML = (this._cableLabelSheets || [])
            .map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
        this._syncCableLabelStart();
        return this._drawCableLabels();
    }

    closeCableLabels() {
        this._keepCableLabelChoices();
        const modal = document.getElementById('cable-labels-modal');
        if (modal) modal.style.display = 'none';
        this._cableLabels = null;
    }

    _cableLabelsPerPage() {
        const id = this._cableLabels && this._cableLabels.choices.sheet;
        const sheet = (this._cableLabelSheets || []).find(s => s.id === id);
        return sheet ? sheet.per_page : 1;
    }

    // The cables of the kinds checked, and those of them that print.
    _cableLabelsShown() {
        const w = this._cableLabels;
        return w ? w.records.filter(r => w.choices.kinds[r.group]) : [];
    }

    _cableLabelsPrinted() {
        const skip = new Set(this._cableLabels ? this._cableLabels.choices.skip : []);
        return this._cableLabelsShown().filter(r => !skip.has(r.key));
    }

    // A cable left out, or put back: both its labels.
    toggleCableLabel(key) {
        const w = this._cableLabels;
        if (!w || !w.records.some(r => r.key === key)) return;
        const skip = w.choices.skip;
        w.choices.skip = skip.includes(key) ? skip.filter(k => k !== key) : [...skip, key];
        this._drawCableLabels();
    }

    _syncCableLabelStart() {
        const w = this._cableLabels, el = document.getElementById('cable-labels-start');
        if (w && el) { el.value = w.choices.start; el.max = this._cableLabelsPerPage(); }
    }

    // ---- drawing it --------------------------------------------------------------

    // The controls at once, the sheets as soon as they are laid out. A newer
    // change always wins: an answer to an older one is dropped.
    async _drawCableLabels() {
        const w = this._cableLabels;
        if (!w) return;
        const at = (id) => document.getElementById(`cable-labels-${id}`);
        const shown = this._cableLabelsShown(), printed = this._cableLabelsPrinted();
        at('kinds').innerHTML = KINDS.map(([k, , words]) => {
            const n = w.records.filter(r => r.group === k).length;
            return `<label class="${n ? '' : 'cl-none'}"><input type="checkbox" data-kind="${k}" id="cable-labels-kind-${k}"`
                + `${w.choices.kinds[k] && n ? ' checked' : ''}${n ? '' : ' disabled'}><span>${esc(_t(words))}</span><b>${n}</b></label>`;
        }).join('');
        at('sheet').value = w.choices.sheet;
        at('none').disabled = !printed.length;
        at('all').disabled = printed.length === shown.length;
        at('pdf').disabled = at('csv').disabled = !printed.length;
        const ask = (w.ask || 0) + 1;
        w.ask = ask;
        const modal = document.getElementById('cable-labels-modal');
        const focused = modal.contains(document.activeElement) && document.activeElement.dataset.cable;
        modal.dataset.busy = '1';
        let laid = null;
        if (printed.length) {
            laid = await this._postCableLabels('/api/cable-labels/layout', printed)
                .then(r => (r.ok ? r.json() : null)).catch(() => null);
            if (this._cableLabels !== w || w.ask !== ask) return;
        }
        w.layout = laid;
        const empty = !w.records.length ? _t('This show has no cables to label yet. Data cables, snakes, fiber and power multis get labels once they are on the show.')
            : !shown.length ? _t('Nothing to label: check a kind of cable on the left.')
                : !printed.length ? _t('Nothing to label: every cable is left out. Click one below to put it back.')
                    : !laid ? _t('The sheets could not be drawn. Check that the app is still running, then open this window again.') : '';
        at('sheets').innerHTML = empty ? `<div class="cl-empty">${esc(empty)}</div>` : this._cableLabelSheetsHtml(laid, printed);
        const out = shown.filter(r => !printed.includes(r));
        at('out').style.display = out.length ? '' : 'none';
        at('out').innerHTML = out.length ? `<div class="cl-out-head">${esc(_tn('Left out: {n} cable. Click one to put it back.', 'Left out: {n} cables. Click one to put it back.', out.length, { n: figure(out.length) }))}</div>`
            + `<div class="cl-out-list">${out.map(r => `<button type="button" class="cl-out" data-cable="${esc(r.key)}" title="${_h('Put {cable} back', { cable: r.name })}">`
                + `<b>${esc(r.name)}</b><span>${esc([r.group === 'fiber' ? r.end2 : r.screen, r.length].filter(Boolean).join(' · '))}</span></button>`).join('')}</div>` : '';
        at('count').textContent = laid ? [cableCount(printed.length),
            _tn('{n} label', '{n} labels', printed.length * 2, { n: figure(printed.length * 2) }),
            _tn('{n} sheet', '{n} sheets', laid.pages.length, { n: figure(laid.pages.length) })].join(', ')
            : _t('No labels to print');
        const missing = (laid && laid.missing) || [];
        at('missing').style.display = missing.length ? '' : 'none';
        const names = missing.slice(0, 3).join(', ');
        at('missing').textContent = !missing.length ? '' : missing.length > 3
            ? _t('The PDF has no letters for part of {names} and {n} more: they print as ?. The spreadsheet has them in full.', { names, n: missing.length - 3 })
            : _t('The PDF has no letters for part of {names}: they print as ?. The spreadsheet has them in full.', { names });
        // (a label pressed from the keyboard keeps the keyboard, wherever it went)
        const again = focused && at('pane').querySelector(`[data-cable="${CSS.escape(focused)}"]`);
        if (again) again.focus({ preventScroll: true });
        else if (!modal.contains(document.activeElement)) modal.querySelector('.modal-content').focus({ preventScroll: true });
        modal.dataset.busy = '0';
    }

    _postCableLabels(url, records, more = {}) {
        const { choices: c, lang } = this._cableLabels;
        return fetch(url, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sheet: c.sheet, start: c.start, labels: records, ...(lang ? { lang } : {}), ...more }),
        });
    }

    // Each sheet as a picture of the page, in points: every label where it
    // prints, and the used spots ahead of the first.
    _cableLabelSheetsHtml(laid, printed) {
        const { page: [pw, ph], slots, round } = laid.sheet;
        const box = ([x, y, w, h], cls) => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${round}"/>`;
        return laid.pages.map((cells, i) => {
            const taken = new Set(cells.map(c => c.slot));
            const free = slots.map((s, n) => {
                if (taken.has(n)) return '';
                if (i || n >= laid.start - 1) return box(s, 'cl-blank');
                return `<g class="cl-used" data-start="${n + 1}" tabindex="0" role="button" aria-label="${_h('Start at label {n}', { n: n + 1 })}">`
                    + `<title>${_h('Used. Click to start here, at label {n}.', { n: n + 1 })}</title>${box(s, 'cl-box')}`
                    + `<text x="${s[0] + s[2] / 2}" y="${s[1] + s[3] / 2 + 4}" text-anchor="middle" font-size="11">${esc(_tc('used', 'a label spot'))}</text></g>`;
            }).join('');
            const labels = cells.map(c => {
                const r = printed[c.cable];
                return `<g class="cl-label" data-cable="${esc(r.key)}" tabindex="0" role="button" aria-label="${_h('Leave out {cable}', { cable: r.name })}">`
                    + `<title>${_h('Click to leave out {cable}', { cable: r.name })}</title>${box([c.x, c.y, c.width, c.height], 'cl-box')}`
                    + c.texts.map(t => `<text x="${t.x}" y="${t.y}" font-size="${t.size}"${t.bold ? ' font-weight="700"' : ''}`
                        + ` textLength="${t.width}" lengthAdjust="spacingAndGlyphs">${esc(t.text)}</text>`).join('') + '</g>';
            }).join('');
            return `<figure class="cl-sheet"><svg viewBox="0 0 ${pw} ${ph}">${free}${labels}</svg>`
                + `<figcaption>${_h('Sheet {n} of {total}', { n: i + 1, total: laid.pages.length })}</figcaption></figure>`;
        }).join('');
    }

    // ---- the two files -------------------------------------------------------------

    // Either file with the window shut (an assistant's export), by the
    // choices the show keeps.
    async exportCableLabels(format) {
        if (this.isCableLabelsOpen()) return this.saveCableLabels(format);
        const lang = this._cableLabelLanguage();
        await lrdI18n.ready(lang);
        const records = this._inPaperLanguage({ lang }, () => this.cableLabelRecords());
        this._cableLabels = { records, choices: this.cableLabelChoices(), lang, layout: null };
        try {
            if (!this._cableLabelsPrinted().length) throw new Error(_t('No labels to print'));
            return await this.saveCableLabels(format);
        } finally { this._cableLabels = null; }
    }

    // Save PDF and Save Spreadsheet: what the window shows, straight to a file.
    async saveCableLabels(format) {
        const printed = this._cableLabelsPrinted();
        if (!printed.length) return null;
        const name = this.project.name || 'Project';
        const status = document.getElementById('status-message');
        const buttons = ['pdf', 'csv'].map(f => document.getElementById(`cable-labels-${f}`));
        buttons.forEach(b => { b.disabled = true; });
        this._keepCableLabelChoices();
        sendClientLog('export_cable_labels_start', { format, cables: printed.length, sheet: this._cableLabels.choices.sheet });
        try {
            const response = await this._postCableLabels('/api/export/cable-labels', printed, { format, project_name: name });
            if (!response.ok) {
                const said = await response.json().catch(() => ({}));
                throw new Error(_tError(said, _t('The cable labels could not be made')));
            }
            const saved = await this.saveBlobWithPicker(await response.blob(), `${name}-cable-labels.${format}`,
                                                        format === 'csv' ? 'text/csv' : 'application/pdf');
            if (status && saved && saved.saved) {
                status.textContent = _t('Export complete!');
                setTimeout(() => { status.textContent = _t('Ready'); }, 3000);
            }
            return saved;
        } catch (error) {
            console.error('cable labels export error:', error);
            sendClientLog('export_failed', { message: error.message, format: `cable-labels-${format}` });
            if (status) status.textContent = _t('Export failed!');
            if (typeof this._toast === 'function') this._toast(error.message, true, 6000);
            return null;
        } finally {
            const none = !this._cableLabelsPrinted().length;
            buttons.forEach(b => { b.disabled = none; });
        }
    }
}

for (const k of Object.getOwnPropertyNames(_CableLabels.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_CableLabels.prototype, k));
    }
}
