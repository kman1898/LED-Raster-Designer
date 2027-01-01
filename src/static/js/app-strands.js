// app-strands: the Strands window - every strand of one fiber cable, what is
// on it at each end, and the two things done to strands: swap (or move) the
// links on them, and mark one bad (owner, 2026-12-16).
//
// It opens from a link's row in a breakout box's cable sheet ("Strands",
// app-dock-cable-sheets.js) and reads the show as it stands every time the
// tray is drawn (renderHardwareDock calls strandsRefresh), so a change made
// here, undone, or made on another page shows at once.
//
//   * A ROW IS A LINK, its strands in their stored order (the first is TX at
//     the processor), or the spares between them: two by two, as they sit in
//     a duplex plug, one by one on a cable that carries a one-strand (BiDi)
//     link. A link that crosses a barrel is a row on each of its cables, the
//     leg on this one, and reads "To barrel at HL Truss" or "From barrel at
//     HL Truss" at the end that plugs into the barrel; a signal (Layout View)
//     is a row the same way, its places at its ends and "Cam 1 · SDI" for
//     what it is. The columns then read From and To: each row runs its own
//     way, from the processor or the signal's start.
//   * DRAG a link's row onto another to trade strands, or onto a spare to
//     move it. The row under the pointer lights and a label says what the
//     drop will do, or why it cannot. Esc puts it down. By keyboard the row's
//     grip does the same: Enter picks it up, the arrows choose, Enter drops.
//   * A STRAND is a button with a small arrow: a click, Enter or a right
//     click opens its menu, "Mark 3 Green bad", with where its link would go.
//   * THE STRANDS ARE THE PROCESSOR'S. An MTP can deliver them on other legs
//     (its polarity, mtp-polarity.js), so where it does the row says which
//     at the breakout: "on legs 14 Orange/Black and 13 Blue/Black".
//   * WHAT MOVED reads on the row, "was 3 Green and 4 Brown", until the next
//     change, and the server's own words for it stand under the list
//     (strandsSay). A toast each, the way other edits speak, piled up over
//     the rows while strands were being worked through.
//
// The server owns the rules (processor_catalog's bad-strand section); the
// page's copy (fiber-strands.js) only says beforehand what it will do.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, escapeCovered } from './helpers.js';
import { fiberPlugIsDuplex, fiberBadStrands, fiberGoodFree, fiberStrandPairs, badStrandMove,
    fiberLinkLegs, fiberSignalTypeName } from './fiber-strands.js';

const DRAG_START = 4;       // px a press moves before it is a drag (the tray's)
const EDGE = 36;            // px from the list's edge where a drag scrolls it
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

class _Strands {
    // ── the window ───────────────────────────────────────────────────────

    openStrands(cableId) {
        const cable = this.getFiberCable(cableId);
        if (!cable || this.fiberCableIsSnake(cable)) return;
        this._strands = { cableId, where: null, was: new Map(), drag: null, out: Promise.resolve() };
        const modal = this._strandsModal();
        modal.style.display = 'flex';
        this._strandsRender();
        this.strandsSay('');
        modal.querySelector('.strands-list').scrollTop = 0;
        modal.querySelector('.strands-dialog').focus();
        sendClientLog('fiber_strands_open', { cable: cable.name, strands: cable.strands });
    }

    closeStrands() {
        if (!this._strands) return;
        this._strandsCancelDrag();
        this._strandsCloseMenu();
        this._strands = null;
        const modal = document.getElementById('strands-modal');
        if (modal) modal.style.display = 'none';
        sendClientLog('fiber_strands_close', {});
    }

    _strandsModal() {
        let modal = document.getElementById('strands-modal');
        if (modal) return modal;
        modal = document.createElement('div');
        modal.id = 'strands-modal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-content strands-dialog" role="dialog" aria-labelledby="strands-title" tabindex="-1">
                <h2 class="strands-head">
                    <span id="strands-title"></span>
                    <span id="strands-facts"></span>
                    <label id="strands-plugs">${_h('Plugs')} </label>
                    <span class="strands-actions">
                        <button type="button" class="btn" id="strands-phone" title="${_h('Show a QR code. Scan it with a phone to check off each plug at either end and mark bad strands.')}">${_h('Patch on a phone')}</button>
                        <button type="button" class="btn" id="strands-close">${_h('Close')}</button>
                    </span>
                </h2>
                <p class="strands-hint" id="strands-rule"></p>
                <div class="strands-cols" aria-hidden="true">
                    <span></span><span id="strands-col"></span><span id="strands-col-near"></span><span id="strands-col-far"></span><span id="strands-col-input"></span><span></span>
                </div>
                <div class="strands-list" role="list"></div>
                <div class="strands-said" role="status" aria-live="polite"></div>
            </div>`;
        document.body.appendChild(modal);
        modal.addEventListener('mousedown', (e) => { if (e.target === modal) this.closeStrands(); });
        modal.querySelector('#strands-close').addEventListener('click', () => this.closeStrands());
        // the code for this cable, over the window
        modal.querySelector('#strands-phone').addEventListener('click', () => {
            if (this._strands) this.openFiberPhoneDialog(this._strands.cableId);
        });
        // The window's keys stay in it: an arrow here never moves a screen.
        // Undo, redo and the other Ctrl / Cmd keys still reach the app.
        modal.addEventListener('keydown', (e) => {
            if (!e.ctrlKey && !e.metaKey && e.key !== 'Escape') e.stopPropagation();
        });
        // Esc lets go of the nearest thing: the menu, the drag, the window.
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || !this._strands) return;
            const menu = document.getElementById('strands-menu');
            if (menu) this._strandsCloseMenu(true);
            else if (this._strands.drag) this._strandsCancelDrag();
            else if (this._strandsGuideOn() || escapeCovered(modal, e)) return;
            else this.closeStrands();
            e.preventDefault();
            e.stopPropagation();
        }, true);
        return modal;
    }

    // A running guide owns the Esc.
    _strandsGuideOn() {
        const guide = window.QuickStart && typeof window.QuickStart.state === 'function'
            ? window.QuickStart.state() : null;
        return !!(guide && guide.visible);
    }

    // The show changed (renderHardwareDock): draw it again. A row in hand
    // keeps the window as it is until it is let go.
    strandsRefresh() {
        const st = this._strands;
        if (!st) return;
        if (!this.getFiberCable(st.cableId)) { this.closeStrands(); return; }
        if (st.drag) { st.drag.stale = true; return; }
        // Another page's change brings the cables at once and the links with
        // the tree it fetches, which draws again: until then the two disagree
        // (a strand just marked bad with its link still on it).
        if (this.project && JSON.stringify(this.project.processors || []) !== this._processorsRaw) return;
        this._strandsRender();
    }

    // What an edit did, said under the list while the window is up. False
    // where it is not, and the edit speaks as every other does
    // (_processorRequest).
    strandsSay(text) {
        const said = this._strands && document.querySelector('#strands-modal .strands-said');
        if (!said) return false;
        said.textContent = text;
        return true;
    }

    // Single or Duplex, the TAC's own setting, here and on its Edit fields:
    // what moves when one of its strands is marked bad.
    fiberPlugsSelect(cable, field) {
        const sel = document.createElement('select');
        sel.className = 'hw-dock-cable-connector hw-dock-fiber-select';
        sel.dataset.lrdField = field;
        sel.title = _t('Single: when a strand goes bad, only that strand moves to a good one. Duplex: its pair moves to the next good pair.');
        [['single', _t('Single')], ['duplex', _t('Duplex')]].forEach(([v, t]) => sel.appendChild(new Option(t, v)));
        sel.value = fiberPlugIsDuplex(cable) ? 'duplex' : 'single';
        sel.addEventListener('change', () => this.setFiberCable(cable.id, { duplex: sel.value === 'duplex' }, 'Set Fiber Plugs').then(() => {
            // a refusal leaves the list on what the fiber still has
            sel.value = fiberPlugIsDuplex(this.getFiberCable(cable.id) || cable) ? 'duplex' : 'single';
        }));
        return sel;
    }

    // ── what it shows ────────────────────────────────────────────────────

    // A strand mid sentence: "3 Green", "strand 3" where the cable reads in
    // numbers (processor_catalog _strand_words).
    _strandWords(n, cable) {
        const name = this.fiberStrandName(n, cable);
        return /^\d+$/.test(name) ? _t('strand {n}', { n: name }) : name;
    }

    _strandsWords(strands, cable) {
        return _tList(strands.map(n => this._strandWords(n, cable)));
    }

    // A link's two ends: { processor, output, box, note, input }.
    _strandsEnds(box, key) {
        const hit = this._fiberAllBoxes().find(b => b.box.id === box.id) || {};
        const { proc, card } = hit;
        const backup = key.startsWith('b') && proc && proc.backupUnit;
        const slots = ((proc && proc.slots) || []).filter(s => s && s.card);
        const slot = slots.find(s => s.card === card);
        let output;
        if (box.linkHost) {
            output = (slot && slot.name) || '';
        } else {
            const titles = ((card && card.trunkTitles) || []).map(t => this.outputTitle(t));
            output = titles[(box.trunkIndex || 0) + Number(key.slice(1)) - 1] || this.outputTitle(box.trunkTitle);
            // in a chassis of several cards each has its own OPT 1
            if (output && slots.length > 1 && !card.unitTitle) {
                output = `${this.cardShortName(proc, card) || (slot && slot.name) || ''} ${output}`.trim();
            }
        }
        return {
            processor: backup ? backup.name : (proc ? this._bProcessorTitle(proc) : ''),
            output: cap(output),
            box: this._bBoxTitle(box),
            note: typeof this._bfBoxNote === 'function' ? this._bfBoxNote(box) : '',
            input: this.fiberLinkTitle(key, box),
        };
    }

    // Where an MTP link's strands come out at the breakout, in the order
    // they plug in there, when they are not the processor's own numbers;
    // '' where they are, and on every other cable. A trunk with no
    // documented map says so and prints none (fiberStrandsAtBox).
    _strandsLegs(strands, cable) {
        if (cable.kind !== 'mtp') return '';
        const legs = this.fiberStrandsAtBox(strands, cable);
        if (!legs) return _t('legs: see cable map');
        if (legs.every(n => strands.includes(n))) return '';
        return legs.length > 1 ? _t('on legs {strands}', { strands: this._strandsWords(legs, cable) })
            : _t('on leg {strand}', { strand: this._strandsWords(legs, cable) });
    }

    // A place a run starts, ends or crosses a barrel at, by its name: a
    // location, or a screen (screen:<layerId>). '' for none.
    _strandsPlace(place) {
        if (!place) return '';
        if (String(place).startsWith('screen:')) {
            const id = String(place).slice('screen:'.length);
            const layer = ((this.project && this.project.layers) || []).find(l => l && String(l.id) === id);
            return (layer && layer.name) || '';
        }
        const beach = typeof this.getBeaches === 'function' ? this.getBeaches().find(b => b.id === place) : null;
        return (beach && beach.name) || '';
    }

    _strandsBarrel(which, at) {
        const name = this._strandsPlace(at);
        const words = name ? { from: _tk('From barrel at {place}'), to: _tk('To barrel at {place}'), it: _tk('the barrel at {place}') }
            : { from: _tk('From barrel'), to: _tk('To barrel'), it: _tk('a barrel') };
        return _t(words[which], { place: name });
    }

    // What a run's leg on this cable reads (`who`, a fiberStrandHolders
    // entry): { near, far, input, who, swap, plain } - `near` and `far` the
    // [bold, plain] words at the leg's two ends, `who` the run mid sentence,
    // `swap` the run a drop onto it swaps with, `plain` true for a box's
    // link on this cable alone (the window's columns as they always were).
    _strandsRunWords(who) {
        const { leg, legs } = who;
        const first = leg === 0, last = leg === legs - 1;
        if (who.signal) {
            const sig = who.signal;
            const kind = fiberSignalTypeName(sig.type);
            const name = String(sig.name || '').trim();
            const runLegs = fiberLinkLegs({ legs: sig.legs });
            const gear = (spot) => [spot && spot.device, spot && spot.port].filter(Boolean).join(' · ');
            const from = sig.from || {}, to = sig.to || {};
            return {
                near: first ? [this._strandsPlace(from.place), gear(from)]
                    : [this._strandsBarrel('from', runLegs[leg - 1] && runLegs[leg - 1].at), ''],
                far: last ? [this._strandsPlace(to.place), gear(to)]
                    : [this._strandsBarrel('to', runLegs[leg] && runLegs[leg].at), ''],
                input: name ? `${name} · ${kind}` : kind,
                who: name || _t('the {kind} signal', { kind }),
                swap: name || kind,
                plain: false,
            };
        }
        if (who.barrel) {
            // a barrel's own strands of its fiber: joined there, no box
            // patched through them yet
            const bar = who.barrel;
            const words = this._strandsBarrel('it', bar.beachId);
            return {
                near: ['', ''],
                far: [this._strandsBarrel('to', bar.beachId), bar.to ? _t('no box on past it yet') : _t('nothing on past it yet')],
                input: '',
                who: words,
                swap: words,
                plain: false,
            };
        }
        const ends = this._strandsEnds(who.box, who.key);
        const runLegs = this.fiberRunLegs(who.box.fiberLinks[who.key]);
        // (its output taken off it on the Fiber Plan tab)
        const off = this.fiberOutputOff(who.box.fiberLinks[who.key]);
        const source = off ? '' : [ends.processor, ends.output].filter(Boolean).join(' ');
        return {
            near: first ? (off ? ['', _t('no output on it')] : [ends.processor, ends.output])
                : [this._strandsBarrel('from', runLegs[leg - 1] && runLegs[leg - 1].at), source],
            far: last ? [ends.box, ends.note]
                : [this._strandsBarrel('to', runLegs[leg] && runLegs[leg].at), _t('then {box}', { box: ends.box })],
            input: ends.input,
            who: `${ends.box} ${ends.input}`,
            swap: source || `${ends.box} ${ends.input}`,
            plain: legs === 1,
        };
    }

    // The window's rows, top to bottom: { id, strands, link, bad } - `link`
    // the words for the run on them (_strandsRunWords), null for spares and
    // bad strands nothing is on. Every run on the cable is one: a box's
    // link, the leg of one that crosses a barrel, a signal.
    _strandsRows(cable) {
        const users = this.fiberStrandHolders(cable.id);
        const bad = new Set(fiberBadStrands(cable));
        const partner = new Map();
        fiberStrandPairs(cable).forEach(([a, b]) => { partner.set(a, b); partner.set(b, a); });
        // a one-strand link anywhere: every spare is a place of its own
        const single = [...users.values()].some(who => who.strands.length === 1);
        const seen = new Set();
        const rows = [];
        for (const n of this.fiberStrandPositions(cable)) {
            if (seen.has(n)) continue;
            const who = users.get(n);
            const mate = partner.get(n);
            const strands = who ? who.strands
                : !single && mate && !seen.has(mate) && !users.has(mate) ? [n, mate] : [n];
            strands.forEach(s => seen.add(s));
            rows.push({
                id: !who ? `free:${n}` : who.signal ? who.signal.id : who.barrel ? `barrel:${who.barrel.id}` : `${who.box.id}:${who.key}`,
                strands, bad: strands.filter(s => bad.has(s)),
                link: who ? { ...this._strandsRunWords(who), legs: this._strandsLegs(strands, cable) } : null,
            });
        }
        return rows;
    }

    _strandsRender() {
        const st = this._strands;
        const modal = document.getElementById('strands-modal');
        const cable = st && this.getFiberCable(st.cableId);
        if (!cable || !modal) return;
        const rows = this._strandsRows(cable);
        // what moved since the last draw, kept until something else moves
        const where = new Map(rows.filter(r => r.link).map(r => [r.id, r.strands]));
        if (st.where) {
            const was = new Map([...where].filter(([id, s]) => st.where.has(id) && String(st.where.get(id)) !== String(s))
                .map(([id]) => [id, st.where.get(id)]));
            if (was.size) st.was = was;
        }
        st.where = where;
        st.rows = rows;
        // The tray draws several times an edit. A draw with nothing new
        // leaves the rows be: one rebuilt under a press loses its click.
        const now = JSON.stringify([cable, rows, [...st.was]]);
        if (now === st.drawn) return;
        st.drawn = now;
        const name = cable.name || this.fiberKindWord(cable.kind);
        const ft = this.parseCableLength(cable.ft);
        const bad = new Set(fiberBadStrands(cable));
        const used = rows.filter(r => r.link).reduce((t, r) => t + r.strands.filter(s => !bad.has(s)).length, 0);
        const spare = this.fiberSpareStrands(cable).length;
        modal.querySelector('#strands-title').textContent = _t('Strands · {name}', { name });
        modal.querySelector('#strands-facts').textContent = [
            this.fiberCableTypeText(cable),
            Number.isFinite(ft) && ft > 0 ? this.pullLengthText(ft, this.fiberStockKind(cable)) : _t('no length'),
            bad.size ? _t('{used} used, {spare} spare, {bad} bad', { used, spare, bad: bad.size })
                : _t('{used} used, {spare} spare', { used, spare }),
        ].join(' · ');
        const plugs = modal.querySelector('#strands-plugs');
        const had = plugs.contains(document.activeElement);
        plugs.hidden = cable.kind !== 'tac';
        plugs.replaceChildren(`${_t('Plugs')} `, ...(plugs.hidden ? [] : [this.fiberPlugsSelect(cable, 'strands-plugs')]));
        if (had && !plugs.hidden) plugs.querySelector('select').focus({ preventScroll: true });
        modal.querySelector('#strands-rule').textContent = fiberPlugIsDuplex(cable)
            ? _t('Drag a row onto another to swap their strands, or onto a spare to move it. Click or right-click a strand to mark it bad, and its pair moves to the next good pair.')
            : _t('Drag a row onto another to swap their strands, or onto a spare to move it. Click or right-click a strand to mark it bad, and only that strand moves to a good one.');
        modal.querySelector('#strands-col').textContent = rows.some(r => r.link && r.link.legs)
            ? _t('Strands, at the processor') : _t('Strands');
        // a leg across a barrel or a signal: each row runs its own way
        const plain = rows.every(r => !r.link || r.link.plain);
        modal.querySelector('#strands-col-near').textContent = plain ? _t('At the processor') : _t('From');
        modal.querySelector('#strands-col-far').textContent = plain ? _t('At the breakout') : _t('To');
        modal.querySelector('#strands-col-input').textContent = plain ? _t('Input') : _t('Input or signal');
        modal.querySelector('.strands-dialog').classList.toggle('strands-wide', !plain);
        const list = modal.querySelector('.strands-list');
        const top = list.scrollTop;
        const focus = list.contains(document.activeElement) && document.activeElement.dataset.lrdField;
        this._strandsCloseMenu();
        list.replaceChildren(...rows.map(r => this._strandsBuildRow(r, cable)));
        list.scrollTop = top;
        const again = focus && list.querySelector(`[data-lrd-field="${CSS.escape(focus)}"]`);
        if (again) again.focus({ preventScroll: true });
    }

    _strandsBuildRow(row, cable) {
        const el = document.createElement('div');
        el.className = 'strands-row' + (row.link ? ' strands-link' : ' strands-free') + (row.bad.length ? ' strands-bad' : '');
        el.setAttribute('role', 'listitem');
        el.dataset.strandsRow = row.id;
        el.dataset.strands = row.strands.join(',');
        const cell = (cls, strong, text) => {
            const s = document.createElement('span');
            s.className = cls;
            if (strong) {
                const b = document.createElement('b');
                b.textContent = strong;
                s.appendChild(b);
            }
            if (text) s.appendChild(document.createTextNode((strong ? ' ' : '') + text));
            el.appendChild(s);
            return s;
        };
        const grip = document.createElement(row.link ? 'button' : 'span');
        grip.className = 'strands-grip';
        if (row.link) {
            grip.type = 'button';
            grip.textContent = '≡';
            grip.dataset.lrdField = `strands-grip-${row.id}`;
            grip.title = _t('Drag to swap or move. With the keyboard: Enter, the arrows, Enter.');
            grip.setAttribute('aria-label', _t('Move {name}', { name: this._strandsLinkWords(row) }));
            grip.addEventListener('keydown', (e) => this._strandsGripKey(e, row.id));
            grip.addEventListener('blur', () => {
                const d = this._strands && this._strands.drag;
                if (d && d.byKey) this._strandsCancelDrag();
            });
        }
        el.appendChild(grip);
        const names = cell('strands-names');
        row.strands.forEach(n => names.appendChild(this._strandsBuildStrand(n, cable, row)));
        const badText = row.bad.length
            ? cap(_tn('{strands} is bad', '{strands} are bad', row.bad.length, { strands: this._strandsWords(row.bad, cable) })) : '';
        if (row.link) {
            const l = row.link;
            const near = cell('strands-cell', l.near[0], l.near[1]);
            near.title = l.near.filter(Boolean).join(' ');
            const at = cell('strands-cell', l.far[0], l.far[1]);
            at.title = [...l.far, l.legs].filter(Boolean).join(' ');
            if (l.legs) {
                const legs = document.createElement('span');
                legs.className = 'strands-legs';
                legs.textContent = l.legs;
                at.appendChild(legs);
            }
            cell('strands-input', '', l.input).title = l.input;
            const was = this._strands.was.get(row.id);
            const tag = cell('strands-tag', '', badText || (was ? _t('was {strands}', { strands: this._strandsWords(was, cable) }) : ''));
            if (!badText && was) el.classList.add('strands-moved');
            tag.title = tag.textContent;
            el.addEventListener('mousedown', (e) => this._strandsPress(e, row.id, el));
        } else {
            const good = row.strands.filter(s => !row.bad.includes(s));
            cell('strands-cell', badText, badText ? '' : _t('spare'));
            cell('strands-cell', '', badText && good.length ? cap(_t('{strand} is a spare', { strand: this._strandsWords(good, cable) })) : '');
            cell('strands-input');
            cell('strands-tag');
        }
        el.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const chip = e.target.closest('[data-strand]');
            this._strandsOpenMenu(chip ? [Number(chip.dataset.strand)] : row.strands, { x: e.clientX, y: e.clientY }, chip);
        });
        return el;
    }

    _strandsBuildStrand(n, cable, row) {
        const bad = row.bad.includes(n);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'strands-strand' + (bad ? ' bad' : '');
        b.dataset.strand = String(n);
        b.dataset.lrdField = `strand-${cable.id}-${n}`;
        b.setAttribute('aria-haspopup', 'menu');
        b.setAttribute('aria-label', bad ? _t('{strand}, bad', { strand: this._strandWords(n, cable) }) : this._strandWords(n, cable));
        b.title = bad ? _t('Bad. Click to mark it good again.') : _t('Click to mark it bad.');
        const sw = document.createElement('i');
        const { base, tracer } = this.fiberStrandSwatch(n, cable);
        sw.style.background = tracer
            ? `linear-gradient(${base} 35%, ${tracer} 35% 65%, ${base} 65%)` : base;
        const name = document.createElement('span');
        name.textContent = this.fiberStrandName(n, cable);
        if (this.fiberCableIsPlain(cable)) b.append(name);
        else b.append(sw, name);
        b.addEventListener('click', (e) => {
            e.stopPropagation();
            const r = b.getBoundingClientRect();
            this._strandsOpenMenu([n], { x: r.left, y: r.bottom + 2 }, b);
        });
        return b;
    }

    _strandsLinkWords(row) {
        return row.link.swap;
    }

    // ── a strand's menu ──────────────────────────────────────────────────

    // Where the link on strand `n` goes when it is marked bad, in words; ''
    // where nothing is on it.
    _strandsBadWords(n, cable) {
        const row = this._strands.rows.find(r => r.link && r.strands.includes(n));
        if (!row) return '';
        const others = new Set([...this.fiberStrandHolders(cable.id).keys()].filter(s => !row.strands.includes(s)));
        const to = badStrandMove(cable, row.strands, n, others);
        const who = cap(row.link.who);
        if (!to) return _t('There is no good spare, so {name} stays on it.', { name: who });
        return _t('{name} moves to {strands}.', { name: who, strands: this._strandsWords(to.filter(s => !row.strands.includes(s)), cable) });
    }

    _strandsOpenMenu(strands, at, from) {
        this._strandsCloseMenu();
        const st = this._strands;
        const cable = st && this.getFiberCable(st.cableId);
        if (!cable || st.drag) return;
        const bad = new Set(fiberBadStrands(cable));
        const menu = document.createElement('div');
        menu.id = 'strands-menu';
        menu.setAttribute('role', 'menu');
        menu._from = from || null;
        for (const n of strands) {
            const b = document.createElement('button');
            b.type = 'button';
            b.setAttribute('role', 'menuitem');
            b.dataset.lrdField = `strand-mark-${n}`;
            b.textContent = bad.has(n) ? _t('Mark {strand} good', { strand: this._strandWords(n, cable) })
                : _t('Mark {strand} bad', { strand: this._strandWords(n, cable) });
            const what = bad.has(n) ? '' : this._strandsBadWords(n, cable);
            if (what) {
                const s = document.createElement('small');
                s.textContent = what;
                b.appendChild(s);
            }
            b.addEventListener('click', () => {
                this._strandsCloseMenu(true);
                this.markStrand(st.cableId, n, !bad.has(n));
            });
            menu.appendChild(b);
        }
        document.body.appendChild(menu);
        const r = menu.getBoundingClientRect();
        menu.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - r.width - 8))}px`;
        menu.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - r.height - 8))}px`;
        menu.addEventListener('keydown', (e) => {
            const items = [...menu.querySelectorAll('button')];
            const i = items.indexOf(document.activeElement);
            if (e.key === 'ArrowDown') items[(i + 1) % items.length].focus();
            else if (e.key === 'ArrowUp') items[(i - 1 + items.length) % items.length].focus();
            else if (e.key === 'Tab') this._strandsCloseMenu(true);
            else if (e.ctrlKey || e.metaKey || e.key === 'Escape') return;
            else { e.stopPropagation(); return; }
            e.preventDefault();
            e.stopPropagation();
        });
        menu._away = (e) => { if (!menu.contains(e.target)) this._strandsCloseMenu(); };
        document.addEventListener('pointerdown', menu._away, true);
        menu.querySelector('button').focus();
    }

    _strandsCloseMenu(refocus) {
        const menu = document.getElementById('strands-menu');
        if (!menu) return;
        document.removeEventListener('pointerdown', menu._away, true);
        menu.remove();
        if (refocus && menu._from && menu._from.isConnected) menu._from.focus();
    }

    // ── the two edits ────────────────────────────────────────────────────

    markStrand(cableId, n, bad) {
        return this._strandsSend(`/api/fiber-cables/${cableId}/strands/${n}`, 'PUT', { bad },
            bad ? 'Mark Strand Bad' : 'Mark Strand Good');
    }

    swapStrands(cableId, from, to, action = 'Swap Fiber Strands') {
        return this._strandsSend(`/api/fiber-cables/${cableId}/swap`, 'POST', { from, to }, action);
    }

    // One edit at a time: a second one waits for the first to land, so it
    // reads the rows the first one left.
    _strandsSend(url, method, body, action) {
        const sent = this._processorRequest(url, method, body, action);
        if (this._strands) this._strands.out = sent;
        return sent;
    }

    // What dropping row `a` on row `b` does: { from, to, action, text }, or
    // { why } where it cannot be done. null on itself.
    strandsDropPlan(a, b, cable) {
        if (!a || !b || a.id === b.id || !a.link) return null;
        const bad = new Set(fiberBadStrands(cable));
        let to = b.strands;
        if (!b.link && a.strands.length > to.length) {
            // a pair onto one spare: the pair that spare is in
            const pair = fiberStrandPairs(cable).find(p => p.includes(to[0]));
            const free = new Set(fiberGoodFree(cable, this.fiberStrandHolders(cable.id)));
            if (bad.has(to[0])) return { why: cap(_t('{strand} is bad', { strand: this._strandWords(to[0], cable) })) };
            if (!pair || !pair.every(s => free.has(s))) return { why: _t('This link needs two spares side by side') };
            to = pair;
        } else if (!b.link && a.strands.length < to.length) {
            to = to.filter(s => !bad.has(s)).slice(0, a.strands.length);
            if (!to.length) to = b.strands.slice(0, 1);
        }
        if (a.strands.length !== to.length) return { why: _t('One strand cannot trade with a pair') };
        const stuck = to.find(s => bad.has(s));
        if (stuck !== undefined) return { why: cap(_t('{strand} is bad', { strand: this._strandWords(stuck, cable) })) };
        if (b.link && a.bad.length) return { why: cap(_t('{strands} is bad, so move this to a spare', { strands: this._strandsWords(a.bad, cable) })) };
        return b.link
            ? { from: a.strands, to, action: 'Swap Fiber Strands', text: _t('Swap with {name}', { name: this._strandsLinkWords(b) }) }
            : { from: a.strands, to, action: 'Move Fiber Strands', text: _t('Move to {strands}', { strands: this._strandsWords(to, cable) }) };
    }

    // ── the drag ─────────────────────────────────────────────────────────

    // mousedown on the row, the rest on the document, as the tray's own
    // drags are (_dockArmDrag). A press let go inside the threshold is the
    // click it looks like.
    _strandsPress(e, id, el) {
        if (e.button !== 0 || !this._strands || this._strands.drag) return;
        const x0 = e.clientX, y0 = e.clientY;
        const box = el.getBoundingClientRect();
        const drag = { id, dx: x0 - box.left, dy: y0 - box.top };
        const move = (ev) => {
            if (!drag.live) {
                if (Math.abs(ev.clientX - x0) < DRAG_START && Math.abs(ev.clientY - y0) < DRAG_START) return;
                this._strandsLift(drag);
            }
            ev.preventDefault();
            drag.at = { x: ev.clientX, y: ev.clientY };
            this._strandsHover(drag);
        };
        const up = (ev) => {
            if (!drag.live) { drag.off(); return; }
            // the release still makes a click where it began and ended on
            // the same thing: that one click is not a press on a strand
            const swallow = (ce) => { ce.stopPropagation(); ce.preventDefault(); };
            document.addEventListener('click', swallow, true);
            setTimeout(() => document.removeEventListener('click', swallow, true), 0);
            drag.at = { x: ev.clientX, y: ev.clientY };
            this._strandsHover(drag);
            this._strandsDrop();
        };
        const lost = () => { if (drag.live) this._strandsCancelDrag(); else drag.off(); };
        drag.off = () => {
            document.removeEventListener('mousemove', move);
            document.removeEventListener('mouseup', up);
            window.removeEventListener('blur', lost);
        };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', up);
        window.addEventListener('blur', lost);
    }

    _strandsRowEl(id) {
        return document.querySelector(`#strands-modal [data-strands-row="${CSS.escape(id)}"]`);
    }

    // The row comes up off the list: its copy follows the pointer and its
    // place stays, dimmed.
    _strandsLift(drag) {
        const el = this._strandsRowEl(drag.id);
        drag.live = true;
        this._strands.drag = drag;
        this._strandsCloseMenu();
        if (!el) return;
        const ghost = el.cloneNode(true);
        ghost.id = 'strands-ghost';
        ghost.setAttribute('aria-hidden', 'true');
        ghost.style.width = `${el.offsetWidth}px`;
        // the columns the window has now (wider for a cable with a signal)
        ghost.style.setProperty('--strands-cols',
            getComputedStyle(el).getPropertyValue('--strands-cols'));
        ghost.querySelectorAll('[data-lrd-field]').forEach(x => delete x.dataset.lrdField);
        drag.ghost = ghost;
        drag.pill = document.createElement('div');
        drag.pill.id = 'strands-pill';
        document.body.append(ghost, drag.pill);
        el.classList.add('strands-lifted');
        document.body.classList.add('strands-dragging');
        const list = el.parentElement;
        const scroll = () => {
            if (!drag.live) return;
            const r = list.getBoundingClientRect();
            const y = drag.at ? drag.at.y : null;
            const by = y === null ? 0 : y < r.top + EDGE ? -8 : y > r.bottom - EDGE ? 8 : 0;
            if (by) { list.scrollTop += by; this._strandsHover(drag); }
            drag.raf = requestAnimationFrame(scroll);
        };
        drag.raf = requestAnimationFrame(scroll);
    }

    _strandsHover(drag) {
        const { x, y } = drag.at;
        drag.ghost.style.transform = `translate(${x - drag.dx}px, ${y - drag.dy}px) rotate(-0.6deg)`;
        const list = document.querySelector('#strands-modal .strands-list');
        const r = list.getBoundingClientRect();
        const inside = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        const over = inside && [...list.children].find(c => {
            const q = c.getBoundingClientRect();
            return y >= q.top && y <= q.bottom;
        });
        this._strandsAim(drag, over ? over.dataset.strandsRow : null);
        drag.pill.style.transform = `translate(${Math.min(x + 14, window.innerWidth - drag.pill.offsetWidth - 8)}px, ${y + 22}px)`;
    }

    // Light row `id` (and every row a move onto it covers) and say what the
    // drop does.
    _strandsAim(drag, id) {
        const st = this._strands;
        const cable = this.getFiberCable(st.cableId);
        const row = (i) => st.rows.find(r => r.id === i);
        const plan = id ? this.strandsDropPlan(row(drag.id), row(id), cable) : null;
        drag.over = id;
        const lit = plan && plan.to ? new Set(plan.to) : null;
        for (const el of document.querySelectorAll('#strands-modal .strands-row')) {
            const hit = el.dataset.strandsRow === id || (lit && el.dataset.strandsRow !== drag.id
                && el.dataset.strands.split(',').some(s => lit.has(Number(s))));
            el.classList.toggle('strands-target', !!(hit && plan && plan.to));
            el.classList.toggle('strands-no', !!(hit && plan && plan.why));
        }
        const text = plan ? plan.text || plan.why : '';
        drag.pill.textContent = text;
        drag.pill.classList.toggle('no', !!(plan && plan.why));
        drag.pill.style.display = text ? '' : 'none';
        if (drag.byKey) this.strandsSay(text);
    }

    _strandsDrop() {
        const st = this._strands;
        const { id, over } = st.drag;
        const cableId = st.cableId;
        this._strandsCancelDrag();
        if (!over) return Promise.resolve();
        // the rows as the last edit left them
        return st.out.then(() => {
            if (this._strands !== st) return undefined;
            const cable = this.getFiberCable(cableId);
            const row = (i) => st.rows.find(r => r.id === i);
            const plan = cable && this.strandsDropPlan(row(id), row(over), cable);
            if (!plan || !plan.to) return undefined;
            // (the log is English, whatever the page is in)
            const said = lrdI18n.within('en', () => {
                const rows = this._strandsRows(cable), at = (i) => rows.find(r => r.id === i);
                return (this.strandsDropPlan(at(id), at(over), cable) || {}).text;
            });
            sendClientLog('fiber_strands_drop', { cable: cable.name, from: plan.from, to: plan.to, text: said });
            return this.swapStrands(cableId, plan.from, plan.to, plan.action);
        });
    }

    // Put the row down where it was.
    _strandsCancelDrag() {
        const drag = this._strands && this._strands.drag;
        if (!drag) return;
        drag.live = false;
        this._strands.drag = null;
        if (drag.off) drag.off();
        cancelAnimationFrame(drag.raf);
        if (drag.ghost) drag.ghost.remove();
        if (drag.pill) drag.pill.remove();
        document.body.classList.remove('strands-dragging');
        document.querySelectorAll('#strands-modal .strands-row').forEach(el =>
            el.classList.remove('strands-lifted', 'strands-target', 'strands-no'));
        if (drag.byKey) this.strandsSay('');
        if (drag.stale) this.strandsRefresh();
    }

    // The same by keyboard, from a row's grip.
    _strandsGripKey(e, id) {
        const st = this._strands;
        if (!st || e.ctrlKey || e.metaKey || e.altKey) return;
        const drag = st.drag;
        const press = e.key === 'Enter' || e.key === ' ';
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (!press && !(step && drag)) return;
        e.preventDefault();
        if (e.repeat && press) return;
        const place = (over) => {
            const el = this._strandsRowEl(over);
            el.scrollIntoView({ block: 'nearest' });
            const r = el.getBoundingClientRect();
            this._strandsAim(st.drag, over);
            st.drag.pill.style.transform = `translate(${r.left + r.width / 2}px, ${r.bottom - 6}px)`;
        };
        if (!drag) {
            const el = this._strandsRowEl(id);
            st.drag = { id, byKey: true, pill: document.createElement('div') };
            st.drag.pill.id = 'strands-pill';
            document.body.appendChild(st.drag.pill);
            el.classList.add('strands-lifted');
            this._strandsAim(st.drag, null);
            this.strandsSay(_t('Picked up. The arrows choose where, Enter drops, Esc puts it back.'));
            st.drag.pill.textContent = _t('Arrows choose where');
            st.drag.pill.style.display = '';
            const r = el.getBoundingClientRect();
            st.drag.pill.style.transform = `translate(${r.left + r.width / 2}px, ${r.bottom - 6}px)`;
            return;
        }
        if (press) { this._strandsDrop(); return; }
        const ids = st.rows.map(r => r.id);
        const now = ids.indexOf(drag.over === undefined || drag.over === null ? id : drag.over);
        const next = ids[Math.max(0, Math.min(ids.length - 1, now + step))];
        place(next);
    }
}

for (const k of Object.getOwnPropertyNames(_Strands.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Strands.prototype, k));
    }
}
