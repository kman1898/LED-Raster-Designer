// app-fiber-cat: Cat cables and Cat snakes on the Fiber Plan tab (owner,
// 2026-12-22: "we need to be able to make cat cables/snakes on the fiber
// plan like how they are here", the Data tab).
//
// Nothing here is a model of its own. A Cat snake is a cable of
// project.fiberCables (kind 'cat-snake', app-fiber.js), a single Cat cable
// is the box's own link ({ copper, ft, name }), and both are made, patched
// and edited with the requests the Data tab sends, so the Data tab, the pull
// list and the binder read them as if they were made there.
//
//   * only a box whose catalog entry takes Cat (box.copperLinks, the XD)
//     goes on one; any other is refused in plain words (_fpCatWhy);
//   * a link takes ONE channel of a snake, whatever the toolbar's signal
//     says (_fpFor): Cat is neither Duplex nor BiDi;
//   * it runs from the output to the box in one piece: no barrel, no
//     location on the way, no fan-out, no strand to mark bad;
//   * it has no strand colors: one gray (PLAIN_COLOR), a cable with a jacket,
//     and one port dot at each end ("cat cable doesn't need fiber color
//     coding nor two port holes").
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';
import { CAT_SNAKE_CHANNELS, COPPER_LINK_KINDS, PLAIN_COLOR } from './app-fiber.js';

const CAT_KINDS = COPPER_LINK_KINDS.map(([k]) => k);

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

class _FiberCat {
    // ---- what is on Cat ------------------------------------------------------

    _fpIsSnake(cable) { return this.fiberCableIsSnake(cable); }

    // A box input on a Cat cable or on a snake's channel.
    _fpLinkCat(inp) { return !!(inp && (inp.copper || this._fpIsSnake(inp.cable))); }

    // An output on Cat: its link's, else the end it is patched to.
    _fpOutCat(o) {
        if (!o) return false;
        if (o.input && (o.input.cable || o.input.copper)) return this._fpLinkCat(o.input);
        const e = this.fiberPlanEnds().find(x => x.out === o.id);
        return !!e && this._fpIsSnake(this.getFiberCable(e.cable));
    }

    // A box with every input in use on Cat.
    _fpBoxAllCat(b) {
        const live = b.inputs.filter(i => i.from || i.cable || i.copper);
        return live.length > 0 && live.every(i => this._fpLinkCat(i));
    }

    // What the run sheet's note says of the wires it draws in gray.
    _fpGrayWords(model) {
        const cat = model.boxes.some(b => b.inputs.some(i => this._fpLinkCat(i)));
        const plain = model.cables.some(c => !this._fpIsSnake(c) && this.fiberCableIsPlain(c));
        return plain && cat ? _t('A fiber read in numbers and a Cat cable or snake are gray.')
            : plain ? _t('A fiber read in numbers is gray.') : cat ? _t('A Cat cable or snake is gray.') : '';
    }

    // The single Cat cable on a link ("box:key"), or null.
    _fpCatOn(linkId) {
        const [boxId, key] = String(linkId || '').split(':');
        const link = ((this.fiberBoxById(boxId) || {}).fiberLinks || {})[key];
        return link && link.copper ? link : null;
    }

    // A strand of a fiber, a channel of a snake.
    _fpLane(cable) { return this._fpIsSnake(cable) ? 'channel' : 'strand'; }

    // A Cat link in the side panel's rows: "Cat6A snake A · Ch 1",
    // "Cat6A 1 · 25'".
    _fpCatWords(inp) {
        if (inp.copper) return this._fpCatTagWords(inp.copper, '');
        return [inp.cable.name || this.catSnakeWord(inp.cable),
            ...((inp.link && inp.link.strands) || []).map(n => this.fiberStrandName(n, inp.cable))].join(' · ');
    }

    // ---- the one rule for a link and a cable ---------------------------------

    // The link `t` (_fpTakes) as it goes on `cable`: one channel of a snake.
    _fpFor(t, cable) {
        return this._fpIsSnake(cable) ? { ...t, width: 1, bidi: false, set: false, plain: false, cat: true } : t;
    }

    // Why links `ts` cannot go on `cable`, '' where they can: a Cat snake
    // runs only to a box that takes Cat.
    _fpCatWhy(ts, cable) {
        if (!this._fpIsSnake(cable)) return '';
        const t = ts.find(x => !x.b || !x.b.box.copperLinks);
        if (!t) return '';
        const name = cable.name || _t('That Cat snake');
        return t.b ? _t('{box} takes fiber only on its links, and {name} is a Cat snake. Cat runs to an XD.', { box: t.b.title, name })
            : _t('This output feeds no box that takes Cat, and {name} is a Cat snake. Cat runs to an XD.', { name });
    }

    // The same, said. True where it was refused.
    _fpSayFiberOnly(ts, cable) {
        const why = this._fpCatWhy(ts, cable);
        if (!why) return false;
        sendClientLog('fiber_plan_cat_refused', { cable: cable.id, links: ts.map(t => t.linkId || t.outId) }, { area: 'fiber', level: 'warn', msg: lrdI18n.within('en', () => this._fpCatWhy(ts, cable)) });
        this._toast(why, true, 6000);
        return true;
    }

    _fpAllTakeCat(ts) { return ts.length > 0 && ts.every(t => t.b && t.b.box.copperLinks); }

    _fpSayChannelTaken(cable, n) {
        this._toast(_t('{channel} of {name} is in use already, and a channel carries one link.', { channel: this.fiberStrandName(n, cable), name: cable.name || _t('that Cat snake') }), true, 5000);
    }

    // A barrel joins fiber: said for a Cat snake. True where it was refused.
    _fpSayNoBarrel(cable) {
        if (!this._fpIsSnake(cable)) return false;
        this._toast(cable.name ? _t('{name} is a Cat snake. A barrel joins fiber.', { name: cable.name }) : _t('That is a Cat snake. A barrel joins fiber.'), true, 5000);
        return true;
    }

    // A link on Cat let go on a location: it has none on its way.
    _fpSayCatRuns(outId) {
        const d = this._fpState().layout.dots.get(outId);
        if (!d || !this._fpOutCat(d.out)) return false;
        const inp = d.out.input;
        const name = inp && inp.copper ? this.copperLinkName(inp.copper)
            : ((inp && inp.cable) || this.getFiberCable((this.fiberPlanEnds().find(e => e.out === outId) || {}).cable) || {}).name;
        this._toast(name ? _t('{name} runs straight to the box. A barrel at a location joins fiber.', { name }) : _t('Cat runs straight to the box. A barrel at a location joins fiber.'), true, 5000);
        return true;
    }

    // An output dragged over a snake and on to a box input: that link on a
    // channel of it, both ends.
    _fpThroughSnake(outId, via, inId) {
        const cable = via.map(v => (v.kind === 'cable' ? this.getFiberCable(v.id) : null)).find(c => this._fpIsSnake(c));
        if (via.length > 1) {
            this._toast(cable.name ? _t('{name} is a Cat snake: it runs straight from the processor to the box. Drag over the snake only.', { name: cable.name })
                : _t('That is a Cat snake: it runs straight from the processor to the box. Drag over the snake only.'), true, 6000);
            return undefined;
        }
        if (this._fpPartner(outId) !== inId) return this._fpConnect(outId, inId);
        const t = this._fpFor(this._fpTakes(inId), cable);
        if (this._fpSayFiberOnly([t], cable)) return undefined;
        const strands = this._fpStrandsFor(cable, 1, this._fpBusy(cable, [t], true), { prefer: this._fpOwnStrands(cable, t, 'end') });
        if (!strands) { this._fpSayNoRoom(cable, 1); return undefined; }
        sendClientLog('fiber_plan_cat_through', { out: outId, cable: cable.id, strands }, { area: 'fiber' });
        return this._fpPutLinks([{ t, cable, strands, link: true }], 'Patch Fiber Run');
    }

    // The line under the pointer: one wire while it is on Cat (from a snake,
    // or over one), else what its port takes.
    _fpCatDragWidth(drag, e) {
        const st = this._fpState();
        const snakeOf = (id) => this._fpIsSnake((st.layout.cdots.get(id) || {}).cable);
        if (typeof drag.from !== 'string' || drag.from.startsWith('barr:')) return;
        if (snakeOf(drag.from)) { drag.width = 1; return; }
        if (drag.from.startsWith('cab:') || !this.getFiberCables().some(c => this._fpIsSnake(c))) return;
        if (drag.own == null) drag.own = drag.width;
        const under = this._fpUnder(e);
        const bub = under && under.closest('[data-fp-kind="cable"]');
        const dot = under && under.closest('[data-fp-dot]');
        const over = bub ? this._fpIsSnake(this.getFiberCable(bub.getAttribute('data-fp-id'))) : !!dot && snakeOf(dot.getAttribute('data-fp-dot'));
        drag.width = over ? 1 : drag.own;
    }

    // ---- drawing -------------------------------------------------------------

    // A word's width on the tab, in the font it is drawn in there: a
    // computer's own, wider on some than the binder's that _fpTextW measures.
    _fpTabTextW(text, size, weight = 700) {
        const stage = document.getElementById('fp-stage');
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.font = `${weight} ${size}px ${(stage && getComputedStyle(stage).fontFamily) || 'sans-serif'}`;
        return ctx.measureText(text).width;
    }

    // The room a box keeps at each side for its channel or strand numbers
    // (_fpLaneNo), so no name, route or kind runs under them.
    _fpLanePad(cable) {
        return Math.ceil(this._fpTabTextW(this._fpIsSnake(cable) ? _t('Ch {n}', { n: cable.strands || 2 }) : `${cable.strands || 2}`, 10)) + 12;
    }

    // A snake's box, wide enough for its kind and size in full between them.
    _fpSnakeW(cable, least) {
        return Math.max(least, Math.ceil(this._fpTabTextW(this.fiberCableShortKind(cable), 12)) + 2 * this._fpLanePad(cable) + 8);
    }

    // A Cat wire: a gray jacket round a dark core, so it reads as a cable of
    // its own beside a white or slate strand and a box's data line.
    _fpCatWire(d, attrs, sel, tip = '') {
        return `<path d="${d}" class="fp-wire fp-copper${sel ? ' fp-wire-sel' : ''}" ${attrs}>${tip ? `<title>${esc(tip)}</title>` : ''}</path>`
            + `<path d="${d}" class="fp-copper-core"/>`;
    }

    _fpCatTagWords(copper, none = _t('no length')) {
        const ft = this.parseCableLength(copper.ft);
        const len = Number.isFinite(ft) && ft > 0 ? this.pullLengthText(ft) : none;
        return [this.copperLinkWords(copper), len].filter(Boolean).join(' · ');
    }

    // A single Cat cable's name and length, on its wire by the output, where
    // no fiber's box stands over it.
    _fpCatTag(copper, linkId, a, sel) {
        const ft = this.parseCableLength(copper.ft);
        const over = this.copperOverText(copper);
        const warn = over || !(Number.isFinite(ft) && ft > 0);
        return `<button type="button" class="fp-cat-tag${warn ? ' fp-warn' : ''}${sel ? ' fp-sel' : ''}" data-fp-link="${esc(linkId)}"${over ? ` title="${esc(over)}"` : ''} `
            + `style="left:${a.x + 16}px;top:${a.y - 10}px">${esc(this._fpCatTagWords(copper))}</button>`;
    }

    // "Ch 1" beside each of a snake's dots, inside its box, and the strand's
    // number beside those of a fiber read in numbers.
    _fpLaneNo(cable, n, side, x, y) {
        return `<span class="fp-ch fp-ch-${side}" style="left:${side === 'l' ? x + 8 : x - 38}px;top:${y - 7}px">${this._fpIsSnake(cable) ? _h('Ch {n}', { n }) : n}</span>`;
    }

    // ---- a fiber read in numbers ---------------------------------------------
    //
    // Its strands have no colors (fiberCableIsPlain), so nothing of it is
    // drawn in one: its wires are gray round a dark core, thinner than a Cat
    // cable's, its strands go by number. Two dots, BiDi, barrels and bad
    // strands are as on any fiber.

    // The wires drawn, each gray one with its core over it.
    _fpPlainCores(wires) {
        return wires.map(w => {
            const d = w.includes(`stroke="${PLAIN_COLOR}"`) && w.match(/ d="([^"]+)"/);
            return d ? `${w}<path d="${d[1]}" class="fp-plain-core"/>` : w;
        });
    }

    // Colors | Numbers in a fiber's side panel, and the right-click row
    // that swaps it (owner, 2026-12-22: "we should have a way to swap on
    // fiber screen too").
    _fpLabelsRow(cable) {
        const now = cable.labels === 'numbers' ? 'numbers' : 'colors';
        const b = (v, t) => `<button type="button" class="${now === v ? 'on' : ''}" aria-pressed="${now === v}" data-fp-act="strand-labels" data-mode="${v}" data-id="${esc(cable.id)}">${t}</button>`;
        return `<div class="fp-row"><span>${_h('Strands read')}</span><span class="fp-seg fp-seg-sm">${b('colors', _h('Colors'))}${b('numbers', _h('Numbers'))}</span></div>`;
    }

    // With several fibers selected, the row is for all of them.
    _fpLabelsItem(cableId) {
        const cable = this.getFiberCable(cableId);
        const picked = this._fpPickedFibers();
        const n = picked.includes(cableId) ? picked.length : 1;
        const to = cable.labels === 'numbers' ? 'colors' : 'numbers';
        const words = to === 'colors' ? (n > 1 ? _t('Strands read in colors ({n} fibers)', { n }) : _t('Strands read in colors'))
            : n > 1 ? _t('Strands read in numbers ({n} fibers)', { n }) : _t('Strands read in numbers');
        return [`labels:${to}`, words];
    }

    // The fibers selected, no Cat snake among them.
    _fpPickedFibers() {
        const st = this._fpState();
        const ids = [...st.multi].filter(k => k.startsWith('cab:')).map(k => k.slice(4));
        if (st.selected && st.selected.kind === 'cable' && !ids.includes(st.selected.id)) ids.push(st.selected.id);
        return ids.filter(id => { const c = this.getFiberCable(id); return c && !this._fpIsSnake(c); });
    }

    // These fibers' strands read in colors or in numbers: the Data tab's
    // own setting, one undo step for all of them.
    _fpSetLabels(ids, labels) {
        const todo = ids.map(id => this.getFiberCable(id)).filter(c => c && !this._fpIsSnake(c) && (c.labels === 'numbers' ? 'numbers' : 'colors') !== labels);
        if (!todo.length) return undefined;
        sendClientLog('fiber_plan_strand_labels', { cables: todo.map(c => c.id), labels }, { area: 'fiber' });
        return this._fpGesture(null, async () => {
            for (const c of todo) await this.setFiberCable(c.id, { labels }, this._fpAct('Set Strand Labels'));
        });
    }

    // ---- the side panel --------------------------------------------------------

    // The show's single Cat cables: [{ b, i }].
    _fpCatSingles() {
        const m = this._fpState().model;
        const out = [];
        for (const b of m ? m.boxes : []) for (const i of b.inputs) if (i.copper) out.push({ b, i });
        return out;
    }

    // The show's Cat, counted: snakes and single cables.
    _fpCatCount(row) {
        const snakes = this.getFiberCables().filter(c => this._fpIsSnake(c)).length, one = this._fpCatSingles().length;
        return (snakes ? row(_t('Cat snakes'), snakes) : '') + (one ? row(_t('Cat cables'), one) : '');
    }

    _fpCatList() {
        return this._fpCatSingles().map(({ b, i }) => `<button type="button" class="fp-list-btn" data-fp-act="select-link" data-id="${esc(b.id)}:${esc(i.key)}">`
            + `<b>${esc(this.copperLinkName(i.copper))}</b> <span>${esc(_t('{cable} to {box} {link}', { cable: i.copper.copper, box: b.title, link: i.title }))}</span></button>`).join('');
    }

    _fpKindSelect(attr, id, kind) {
        return `<label>${_h('Kind')}<select ${attr}="copper" data-id="${esc(id)}">${CAT_KINDS.map(k => `<option${k === kind ? ' selected' : ''}>${k}</option>`).join('')}</select></label>`;
    }

    // A snake's fields: name, kind, channels, length; its warning past the
    // kind's 10G length under them.
    _fpSnakeEditor(cable, f, unit) {
        const over = this.fiberCableOverText(cable);
        return `<div class="fp-ced">${f('name', _h('Name'), cable.name || '', true)}${this._fpKindSelect('data-fp-cfield', cable.id, cable.copper)}`
            + f('strands', _h('Channels'), cable.strands) + f('ft', _h('Length ({unit})', { unit }), cable.ft) + `</div>`
            + (over ? `<div class="fp-warn-text">${esc(over)}</div>` : '');
    }

    // Its channels, each with the box input on it.
    _fpSnakeRows(cable, users, row) {
        const on = new Map();
        for (const u of users) for (const s of (u.i.link && u.i.link.strands) || []) on.set(Number(s), `${u.b.title} ${u.i.title}`);
        for (const e of this.fiberPlanEnds()) if (e.cable === cable.id) for (const s of e.strands) if (!on.has(Number(s))) on.set(Number(s), _t('an output, no box yet'));
        return Array.from({ length: this._fpSlots(cable) }, (_, i) => row(this.fiberStrandName(i + 1, cable),
            on.has(i + 1) ? esc(on.get(i + 1)) : `<span class="fp-muted">${_h('free')}</span>`)).join('');
    }

    // What a changed field of a snake sends, {} for nothing, null for one
    // that was refused (said).
    _fpSnakeField(cable, key, v) {
        if (this._fpRefuseLocked(this._fpBoxesOfRun(cable.id, Array.from({ length: this._fpSlots(cable) }, (_, i) => i + 1)))) return null;
        if (key === 'name') return v && v !== cable.name ? { name: v } : {};
        if (key === 'copper') return v !== cable.copper ? { copper: v } : {};
        if (key === 'strands') {
            const n = this._fpChannels(v);
            return n === null ? null : n === cable.strands ? {} : { strands: n };
        }
        const len = this.readTypedLength(v, 'Cat snake');
        if (!len.ok) return null;
        return String(len.n == null ? '' : len.n) === String(cable.ft == null ? '' : cable.ft) ? {} : { ft: len.n };
    }

    _fpChannels(text) {
        const n = Number(String(text).trim());
        if (Number.isInteger(n) && n >= 1) return n;
        this._toast(_t('Type a whole number of channels, 1 or more.'), true, 4000);
        return null;
    }

    // A link on Cat, selected: a snake's channel, or a Cat cable with its
    // fields.
    _fpCatPanel(b, i, linkId, { head, row, btn }) {
        const id = `data-id="${esc(linkId)}"`;
        const top = `<div class="fp-big">${esc(i.from ? `${i.from.proc.name} · ${i.from.out.title}` : '')}</div>`
            + `<div class="fp-muted">${_h('to {box} {link}', { box: b.title, link: i.title })}</div>`;
        if (!i.copper) {
            const over = this.fiberCableOverText(i.cable);
            return head(_t('Selected link')) + `<div class="fp-insp-body">${top}`
                + this._fpApartNotes(this._fpApart().filter(x => x.linkId === linkId))
                + row(_t('Cat snake'), `<button type="button" class="fp-link-btn" data-fp-act="select-cable" data-id="${esc(i.cable.id)}">${esc(i.cable.name || this.catSnakeWord(i.cable))}</button>`)
                + row(_t('Channel'), esc(((i.link && i.link.strands) || []).map(n => this.fiberStrandName(n, i.cable)).join(', ')))
                + (over ? `<div class="fp-warn-text">${esc(over)}</div>` : '')
                + `<div class="fp-insp-actions">${btn('add-link', _t('Change cable…'), true, id)}${btn('clear-link', _t('Unpatch channel'), false, id)}</div></div>`;
        }
        const f = (key, label, value, wide) => `<label${wide ? ' class="fp-ced-wide"' : ''}>${label}<input type="text" data-fp-catfield="${key}" ${id} value="${esc(value == null ? '' : value)}"></label>`;
        const over = this.copperOverText(i.copper), name = this.copperLinkName(i.copper);
        const ft = this.parseCableLength(i.copper.ft);
        return head(_t('Selected Cat cable')) + `<div class="fp-insp-body">${top}`
            + `<div class="fp-ced">${f('name', _h('Name'), name, true)}${this._fpKindSelect('data-fp-catfield', linkId, i.copper.copper)}`
            + f('ft', _h('Length ({unit})', { unit: this.cableUnitWord() }), i.copper.ft) + `</div>`
            + (over ? `<div class="fp-warn-text">${esc(over)}</div>` : '')
            + row(_t('Length'), Number.isFinite(ft) && ft > 0 ? esc(this.pullLengthText(ft)) : `<b class="fp-warn-text">${_h('no length')}</b>`)
            + `<div class="fp-insp-actions">${btn('add-link', _t('Change cable…'), true, id)}${btn('delete-cat', _t('Delete {name}', { name }), false, id)}</div></div>`;
    }

    // One field of a single Cat cable, saved as it changes. The kind and
    // the length go along each time, the name only when it is the field
    // changed: a default name follows its kind (the server's rule).
    _fpCatField(el) {
        const linkId = el.getAttribute('data-id'), key = el.getAttribute('data-fp-catfield');
        const now = this._fpCatOn(linkId);
        const [boxId, k] = linkId.split(':');
        if (!now) return undefined;
        const v = String(el.value || '').trim();
        const body = { copper: now.copper, ft: now.ft == null ? null : now.ft };
        if (this._fpRefuseLocked([boxId])) { this._fpRender(); return undefined; }
        if (key === 'name') {
            if (v === String(now.name || '')) return undefined;
            body.name = v;
        } else if (key === 'copper') body.copper = v;
        else {
            const len = this.readTypedLength(v, 'cable');
            if (!len.ok) { this._fpRender(); return undefined; }
            if (String(len.n == null ? '' : len.n) === String(now.ft == null ? '' : now.ft)) return undefined;
            body.ft = len.n;
        }
        sendClientLog('fiber_plan_cat_field', { link: linkId, field: key }, { area: 'fiber' });
        return this._fpGesture(null, () => this.setFiberLink(this.fiberBoxById(boxId), k, body, this._fpAct('Edit Cat Cable'))).then(() => {
            // the panel is drawn again: keep the field Tab moved to
            const at = document.activeElement && document.activeElement.getAttribute ? document.activeElement.getAttribute('data-fp-catfield') : null;
            this._fpRender();
            const f = at && document.querySelector(`#fp-inspector [data-fp-catfield="${at}"]`);
            if (f) { f.focus({ preventScroll: true }); if (f.select) f.select(); }
        });
    }

    // ---- right-click and Delete -------------------------------------------------

    // What a right-click on a Cat link offers (_fpUnpatchTarget): the box
    // input's link, or an output's end (`e`) on a snake with no box yet.
    _fpCatTarget(linkId, e) {
        const [boxId, key] = String(linkId || '').split(':');
        const b = this._fpState().model.byBox.get(boxId);
        const inp = b && b.inputs.find(i => i.key === key);
        const words = b && inp ? `${b.title} ${inp.title}` : '';
        if (inp && inp.copper) return { kind: 'cat', cat: true, linkId, label: `${words} · ${this.copperLinkName(inp.copper)}` };
        if (inp && inp.cable) return { kind: 'link', cat: true, linkId, boxId, key, cable: inp.cable.id, strands: (inp.link.strands || []).map(Number), label: `${words} · ${this._fpCatWords(inp)}` };
        if (!e) return null;
        const c = this.getFiberCable(e.cable);
        return { kind: 'end', cat: true, out: e.out, cable: e.cable, strands: e.strands.map(Number), label: `${c.name || _t('Cat snake')} · ${this.fiberStrandName(e.strands[0], c)}` };
    }

    _fpCatMenu(target) {
        if (target.kind === 'cat') return [['delcat', _t('Delete {name}', { name: this.copperLinkName(this._fpCatOn(target.linkId)) })]];
        const c = this.getFiberCable(target.cable);
        const del = [`del:${target.cable}`, c.name ? _t('Delete {name}', { name: c.name }) : _t('Delete the Cat snake')];
        const used = this._fpUsedStrands(this._fpState().model, c);
        if (target.kind === 'cable') return [...(used.size ? [['fiber', _t('Unpatch Cat snake')]] : []), del];
        return [...(target.strands.some(s => used.has(s)) ? [['run', _t('Unpatch this channel')]] : []), del];
    }

    // A single Cat cable IS its link, so it goes by Delete, never by an
    // unpatch.
    _fpDeleteCat(linkId) {
        const now = this._fpCatOn(linkId);
        const [boxId, key] = String(linkId || '').split(':');
        if (!now || this._fpRefuseLocked([boxId])) return undefined;
        const st = this._fpState();
        const name = this.copperLinkName(now);
        sendClientLog('fiber_plan_cat_delete', { link: linkId }, { area: 'fiber' });
        if (st.selected && st.selected.kind === 'link' && st.selected.id === linkId) st.selected = null;
        return this._fpGesture(null, () => this.setFiberLink(this.fiberBoxById(boxId), key, { cable: null }, this._fpAct('Delete Cat Cable')))
            .then(() => this._toast(_t('{name} deleted. Undo brings it back.', { name }), false, 4000));
    }

    // ---- the windows --------------------------------------------------------------

    // The two choices every window that puts a box on a cable adds where the
    // box takes Cat, and whether one of them is picked.
    _fpCatNewQks(group) {
        return this._fpQk(group, 'new-cat-snake', _t('+ New Cat snake'), false, _t('a channel for each link'))
            + this._fpQk(group, 'new-cat', _t('+ New Cat cable'), false, _t('one cable for one link'));
    }

    _fpCatPick(v) { return v === 'new-cat-snake' || v === 'new-cat'; }

    // Their fields: kind, channels (a snake's), name, length.
    _fpCatForm(channels = CAT_SNAKE_CHANNELS[0]) {
        const at = CAT_SNAKE_CHANNELS.includes(channels);
        return `<div class="fp-new-cat">`
            + `<div class="fp-h">${_h('Kind')}</div><div class="fp-qks">${CAT_KINDS.map((k, i) => this._fpQk('catkind', k, k, i === 0, _t('10G to {length}', { length: this.copperLinkMaxWords(this.copperLinkMax(k)) }))).join('')}</div>`
            + `<div class="fp-h fp-for-snake">${_h('Channels')}</div><div class="fp-qks fp-for-snake">${CAT_SNAKE_CHANNELS.map(n => this._fpQk('channels', n, String(n), n === channels)).join('')}`
            + `<input id="fp-cat-ch" type="text" class="fp-input fp-input-sm" inputmode="numeric" placeholder="${_h('or type')}" aria-label="${_h('Channels')}" value="${at ? '' : channels}"></div>`
            + `<div class="fp-grid3"><div><label class="fp-label" for="fp-cat-name">${_h('Name')}</label><input id="fp-cat-name" type="text" class="fp-input"></div>`
            + `<div><label class="fp-label" for="fp-cat-ft">${_h('Length ({unit})', { unit: this.cableUnitWord() })}</label><input id="fp-cat-ft" type="text" class="fp-input" inputmode="decimal"></div><div></div></div>`
            + `<div class="fp-warn-text fp-cat-over" hidden></div></div>`;
    }

    // `group` the window's choice of a cable (null: it makes a snake or a
    // cable and nothing else), `first` the one picked as it opens.
    _fpWireCat(modal, group, first) {
        let names = {}, which = first;
        const kind = () => this._fpPick(modal, 'catkind') || CAT_KINDS[0];
        const say = () => {
            const form = modal.querySelector('.fp-new-cat');
            if (!form) return;
            const list = (names.cat || {})[which === 'new-cat' ? 'cable' : 'snake'] || {};
            form.querySelector('#fp-cat-name').placeholder = list[kind()] || '';
            const over = this.copperOverText({ copper: kind(), ft: form.querySelector('#fp-cat-ft').value.trim() });
            const w = form.querySelector('.fp-cat-over');
            w.textContent = over;
            w.hidden = !over;
        };
        const sync = modal._fpCatSync = (v) => {
            which = v;
            const cat = this._fpCatPick(v) || v === 'cat-now' || this._fpIsSnake(this.getFiberCable(v));
            modal.querySelectorAll('.fp-for-fiber').forEach(n => { n.hidden = cat; });
            const form = modal.querySelector('.fp-new-cat');
            if (form) form.hidden = !this._fpCatPick(v);
            modal.querySelectorAll('.fp-for-snake').forEach(n => { n.hidden = v !== 'new-cat-snake'; });
            say();
        };
        modal.addEventListener('fp-pick', (e) => {
            if (group && e.detail.group === group) sync(e.detail.value);
            else if (e.detail.group === 'channels') modal.querySelector('#fp-cat-ch').value = '';
            else if (e.detail.group === 'catkind') say();
        });
        modal.addEventListener('input', (e) => {
            if (e.target.id === 'fp-cat-ch' && e.target.value.trim()) modal.querySelectorAll('[data-fp-q="channels"].on').forEach(n => n.classList.remove('on'));
            if (e.target.id === 'fp-cat-ft') say();
        });
        this._fpNames().then(n => { names = n; say(); });
        sync(first);
    }

    // What the fields say, as { copper, strands, name, ft }, or null where
    // one of them cannot be read (said). A name left alone is not sent: the
    // server gives the one the box showed.
    _fpReadCat(modal, snake) {
        const out = { copper: this._fpPick(modal, 'catkind') || CAT_KINDS[0] };
        if (snake) {
            const n = this._fpChannels(modal.querySelector('#fp-cat-ch').value.trim() || this._fpPick(modal, 'channels') || '');
            if (n === null) return null;
            out.strands = n;
        }
        const len = this.readTypedLength(modal.querySelector('#fp-cat-ft').value.trim(), snake ? 'Cat snake' : 'cable');
        if (!len.ok) return null;
        if (len.n != null) out.ft = len.n;
        const name = modal.querySelector('#fp-cat-name').value.trim();
        if (name) out.name = name;
        return out;
    }

    // OK in one of those windows: the snake made and the links on it, a
    // channel each, or a Cat cable for each link. True keeps it open.
    _fpMakeCat(modal, which, linkIds) {
        const snake = which === 'new-cat-snake';
        const body = this._fpReadCat(modal, snake);
        if (!body) return true;
        if (snake && body.strands < linkIds.length) {
            this._toast(_t('{n} links need {n} channels, and that snake has {has}.', { n: linkIds.length, has: body.strands }), true, 5000);
            return true;
        }
        if (this._fpRefuseLocked(linkIds.map(id => id.split(':')[0]))) return true;
        sendClientLog('fiber_plan_make_cat', { which, links: linkIds, copper: body.copper, channels: body.strands || null }, { area: 'fiber' });
        return snake ? this._fpNewFiber({ kind: 'cat-snake', ...body }, 'New Cat Snake').then(c => (c ? this._fpPatchLinks(linkIds, c.id) : null))
            : this._fpPutCat(linkIds, body);
    }

    // A Cat cable of its own on each of these links, in place of what they
    // were on.
    async _fpPutCat(linkIds, body) {
        const { name, ...same } = body;
        for (const id of linkIds) {
            const [boxId, key] = id.split(':');
            const { outId } = this._fpTakes(id);
            const ends = this.fiberPlanEnds();
            if (ends.some(e => e.out === outId)) await this._fpSaveEnds(ends.filter(e => e.out !== outId), 'Set Cat Cable');
            await this.setFiberLink(this.fiberBoxById(boxId), key, { ...same, ...(name && linkIds.length === 1 ? { name } : {}) }, this._fpAct('Set Cat Cable'));
        }
        this._fpAct('Set Cat Cable');
        this._fpRender();
    }

    // + Cat snake (the toolbar): made on nothing, to wire from its dots.
    _fpOpenNewSnake() {
        const modal = this._fpModal(_t('New Cat snake'), this._fpCatForm(), _t('Make Cat snake'), (m) => {
            const body = this._fpReadCat(m, true);
            if (!body) return true;
            sendClientLog('fiber_plan_add_snake', { copper: body.copper, channels: body.strands }, { area: 'fiber' });
            return this._fpNewFiber({ kind: 'cat-snake', ...body }, 'New Cat Snake').then((made) => {
                if (!made) return;
                const st = this._fpState();
                st.selected = { kind: 'cable', id: made.id };
                const xd = (st.model ? st.model.boxes : []).some(b => b.box.copperLinks);
                this._toast(xd ? _t('{name} added. Drag from one of its channels to an XD input, or from an output to it.', { name: made.name })
                    : _t('{name} added. It runs to an XD, and this show has none yet.', { name: made.name }), false, 5000);
            });
        }, true);
        this._fpWireCat(modal, null, 'new-cat-snake');
    }

    // Change fiber's new choices, where every box of it takes Cat.
    _fpCatChangeNew(ts) {
        return this._fpAllTakeCat(ts) ? `<div class="menu-option" data-fp-to="new-cat-snake">${_h('New Cat snake...')}</div><div class="menu-option" data-fp-to="new-cat">${_h('New Cat cable...')}</div>` : '';
    }

    _fpOpenChangeCat(ts, title, which) {
        if (this._fpRefuseLocked(ts.map(t => t.b.id))) return;
        const n = ts.length, snake = which === 'new-cat-snake';
        const words = snake ? _tn('{title}: {n} channel.', '{title}: {n} channels.', n, { title })
            : n === 1 ? _t('{title}: a Cat cable of its own.', { title }) : _t('{title}: a Cat cable for each.', { title });
        const modal = this._fpModal(snake ? _t('New Cat snake') : _t('New Cat cable'), `<p class="fp-muted">${esc(words)}</p>${this._fpCatForm(CAT_SNAKE_CHANNELS.find(k => k >= n) || n)}`,
            snake ? _t('Make Cat snake') : _t('Make Cat cable'), (m) => this._fpMakeCat(m, which, ts.map(t => t.linkId)), true);
        this._fpWireCat(modal, null, which);
    }
}

for (const k of Object.getOwnPropertyNames(_FiberCat.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_FiberCat.prototype, k));
    }
}
