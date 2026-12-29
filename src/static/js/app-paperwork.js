// app-paperwork: View > Show Paperwork (owner, 2026-12-20: "a show paperwork
// button, in the view ... with what all the paperwork looks like ... so I
// can see everything at once").
//
// The binder's pages, painted as they will export, as a scrollable grid of
// page pictures in a panel over the app: the pages of the tab that is open
// ("This tab"), or every page of the binder in its order ("Whole binder").
// Click a page for it large; Refresh paints them again from the show as it
// stands. Export Binder saves the whole binder from here, the pages as the
// panel shows them; nothing is printed, and no browser window or tab is
// opened (exports save files directly, and the app never opens a window
// you have to close).
//
// THE PAGE ORDER (owner, 2026-12-24: "a way to edit the binder before it is
// exported ... rearrange pages ... or remove pages that I think are not
// needed"): drag a page to another place, or its X to take it out of the
// binder; a page taken out waits under Removed pages for Put back, and
// Reset page order puts every page back in its normal place. In This tab a
// page moves among that tab's pages; in Whole binder anywhere. The show
// keeps the order (app-binder.js getBinderPageEdits), every export follows
// it, and each change is one undo step. A page and the "(cont.)" pages that
// run on from it move and come out together. A drop changes no picture but
// those whose number it changed (and the CONTENTS'), painted again a moment
// later: the panel never paints every page on a drag.
//
// COMBINED PAGES (owner, 2026-12-25: several sheets on one page): a click
// picks a page, Shift or Ctrl-click picks several, and Combine puts them on
// one page (app-binder-combine.js binderCombinePages) - or says they do not
// fit at their normal size and offers Shrink to fit or Cancel. Split puts a
// combined page back to its pages. A combined page shows as one page with
// its sheets listed under it. A double-click shows a page large.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// pages painted in one pass of the set (paintBinderThumbs)
const BATCH = 6;
// a page not painted yet: white, at the page's own shape
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';
// the sheets that list the others, painted again when the order changes
const LISTS = new Set(['overview', 'contents']);
// the key that adds a page to the pick: ⌘ on a Mac, Ctrl elsewhere (index.html
// stamps the server's platform; the browser's own is the fallback)
const IS_MAC = /^darwin/i.test(String(window.LRD_PLATFORM || '')) || (!window.LRD_PLATFORM && /Mac/i.test(navigator.platform || ''));
const MOD_KEY = IS_MAC ? '\u2318' : 'Ctrl';

class _Paperwork {
    showPaperwork() {
        const modal = this._paperworkDialog();
        modal.style.display = 'flex';
        this._paperworkOpen = true;
        this._paperworkPicked = new Set();
        this._paperworkAnchor = null;
        this._paperworkSay('');
        this.seedBinderChoicesIfNew();
        this._paperworkPaint();
        return modal;
    }

    closePaperwork() {
        const modal = document.getElementById('paperwork-modal');
        if (modal) modal.style.display = 'none';
        this._paperworkOpen = false;
        clearTimeout(this._paperworkTimer);
        clearTimeout(this._paperworkFixTimer);
        this._paperworkMenuClose();
        // (a paint under way stops at its next page)
        this._paperworkSeq = (this._paperworkSeq || 0) + 1;
    }

    _paperworkDialog() {
        let modal = document.getElementById('paperwork-modal');
        if (modal) return modal;
        const key = _tKeys(MOD_KEY);
        modal = document.createElement('div');
        modal.id = 'paperwork-modal';
        modal.className = 'modal paperwork-modal';
        modal.style.display = 'none';
        modal.innerHTML = `
            <div class="modal-content paperwork-dialog" role="dialog" aria-label="${_h('Show Paperwork')}">
                <header class="paperwork-head">
                    <b id="paperwork-title">${_h('Paperwork')}</b>
                    <span id="paperwork-count"></span>
                    <span class="paperwork-views" role="group" aria-label="${_h('Pages shown')}">
                        <button type="button" class="btn" id="paperwork-view-tab" aria-pressed="true" data-tooltip="${_h("This tab, The binder's pages for the tab you are on.")}">${_h('This tab')}</button>
                        <button type="button" class="btn" id="paperwork-view-all" aria-pressed="false" data-tooltip="${_h('Whole binder, Every page of the binder, in the order it exports.')}">${_h('Whole binder')}</button>
                    </span>
                    <label class="paperwork-size">${_h('Size')} <input id="paperwork-size" type="range" min="160" max="640" value="300"></label>
                    <button type="button" class="btn" id="paperwork-combine" data-tooltip="${_h('Combine, Put the pages you picked on one page. Shift or {key}-click pages to pick several.', { key })}">${_h('Combine')}</button>
                    <button type="button" class="btn" id="paperwork-split" data-tooltip="${_h('Split, Put a combined page back to its separate pages.')}">${_h('Split')}</button>
                    <button type="button" class="btn" id="paperwork-reset" data-tooltip="${_h('Reset page order, Every page back in its normal place, every removed page back in, and every combined page split.')}">${_h('Reset page order')}</button>
                    <button type="button" class="btn" id="paperwork-refresh" data-tooltip="${_h('Refresh, Paint the pages again from the show as it is now.')}">${_h('Refresh')}</button>
                    <button type="button" class="btn btn-primary" id="paperwork-export" data-tooltip="${_h('Export Binder, Save the whole binder as a PDF: every page, in this order, with your combined and removed pages.')}">${_h('Export Binder')}</button>
                    <button type="button" class="btn" id="paperwork-close">${_h('Close')}</button>
                </header>
                <p class="paperwork-hint">${_h('Drag pages to reorder. Removed pages can be put back. Shift or {key}-click pages, then Combine to put them on one page. Right-click a page for more. Double-click a page to see it large.', { key })}</p>
                <div id="paperwork-ask" class="paperwork-ask" hidden>
                    <span id="paperwork-ask-text"></span>
                    <button type="button" class="btn" id="paperwork-shrink">${_h('Shrink to fit')}</button>
                    <button type="button" class="btn" id="paperwork-ask-cancel">${_h('Cancel')}</button>
                </div>
                <p id="paperwork-note" class="paperwork-note" hidden></p>
                <main id="paperwork-grid" class="paperwork-grid"></main>
                <section id="paperwork-removed" class="paperwork-removed" hidden>
                    <b>${_h('Removed pages')}</b>
                    <div id="paperwork-removed-list" class="paperwork-removed-list"></div>
                </section>
                <div id="paperwork-big" class="paperwork-big" hidden><img alt=""></div>
            </div>`;
        document.body.appendChild(modal);
        const grid = modal.querySelector('#paperwork-grid');
        const big = modal.querySelector('#paperwork-big');
        modal.addEventListener('click', (e) => { if (e.target === modal) this.closePaperwork(); });
        modal.querySelector('#paperwork-close').addEventListener('click', () => this.closePaperwork());
        modal.querySelector('#paperwork-refresh').addEventListener('click', () => this._paperworkPaint());
        modal.querySelector('#paperwork-export').addEventListener('click', () => this._paperworkExport());
        modal.querySelector('#paperwork-reset').addEventListener('click', () => {
            if (!this.resetBinderPageOrder()) return;
            this._paperworkSay('');
            this._paperworkEdited();
        });
        for (const view of ['tab', 'all']) {
            modal.querySelector(`#paperwork-view-${view}`).addEventListener('click', () => this._paperworkView(view));
        }
        modal.querySelector('#paperwork-size').addEventListener('input', (e) => grid.style.setProperty('--pw', `${e.target.value}px`));
        grid.addEventListener('click', (e) => {
            const x = e.target.closest('.paperwork-remove');
            if (x) {
                const unit = x.closest('.paperwork-unit');
                if (unit && this.removeBinderPage(unit.dataset.unit, this._pw && this._pw.all)) {
                    this._paperworkPicked.delete(unit.dataset.unit);
                    this._paperworkEdited();
                }
                return;
            }
            const unit = e.target.closest('.paperwork-unit');
            if (unit) this._paperworkPick(unit.dataset.unit, e);
        });
        grid.addEventListener('dblclick', (e) => {
            const f = e.target.closest('figure');
            if (f && !e.target.closest('.paperwork-remove')) this._paperworkLarge(f);
        });
        // THE RIGHT-CLICK MENU, anywhere in the panel. On a page: Combine
        // (with the count), Split, See it large, Remove. A page not picked
        // is picked first; one of several picked keeps the pick. On a
        // removed page: Put back. Export Binder is on all of them.
        modal.addEventListener('contextmenu', (e) => {
            if (e.target === modal || e.target.closest('input, #paperwork-ctx')) return;
            e.preventDefault();
            if (!big.hidden) return;
            const unit = e.target.closest('#paperwork-grid .paperwork-unit');
            const gone = e.target.closest('.paperwork-gone');
            if (unit && !this._paperworkPicked.has(unit.dataset.unit)) this._paperworkPick(unit.dataset.unit, null);
            this._paperworkMenu(e.clientX, e.clientY, {
                figure: unit && (e.target.closest('figure') || unit.querySelector('figure')),
                gone: gone && gone.dataset.unit,
            });
        });
        // (a click away closes the menu alone: that click does nothing else)
        modal.addEventListener('pointerdown', (e) => {
            const m = document.getElementById('paperwork-ctx');
            if (!m || m.contains(e.target)) return;
            this._paperworkMenuClose();
            this._paperworkSwallow = true;
        }, true);
        modal.addEventListener('click', (e) => {
            if (!this._paperworkSwallow) return;
            this._paperworkSwallow = false;
            e.stopPropagation();
            e.preventDefault();
        }, true);
        modal.querySelector('#paperwork-combine').addEventListener('click', () => this._paperworkCombine(false));
        modal.querySelector('#paperwork-shrink').addEventListener('click', () => this._paperworkCombine(true));
        modal.querySelector('#paperwork-ask-cancel').addEventListener('click', () => this._paperworkSay(''));
        modal.querySelector('#paperwork-split').addEventListener('click', () => this._paperworkSplit());
        modal.querySelector('#paperwork-removed-list').addEventListener('click', (e) => {
            const b = e.target.closest('.paperwork-putback');
            const item = b && b.closest('[data-unit]');
            if (item) this._paperworkPutBack(item.dataset.unit);
        });
        this._paperworkDrags(grid);
        big.addEventListener('click', () => { big.hidden = true; });
        modal.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            // (Esc on the open menu closes the menu, not the panel)
            if (document.getElementById('paperwork-ctx')) this._paperworkMenuClose();
            else if (!big.hidden) big.hidden = true; else this.closePaperwork();
        });
        return modal;
    }

    // A page dragged onto another lands before it or after it, by the half
    // of it the pointer is over; past the last page, at the end.
    _paperworkDrags(grid) {
        const clear = () => grid.querySelectorAll('.paperwork-drop-before, .paperwork-drop-after')
            .forEach(el => el.classList.remove('paperwork-drop-before', 'paperwork-drop-after'));
        const target = (e) => {
            const drag = this._paperworkDrag;
            const units = [...grid.querySelectorAll('.paperwork-unit')];
            let el = e.target.closest && e.target.closest('.paperwork-unit');
            if (!el) {
                const last = units[units.length - 1];
                if (!last) return null;
                const r = last.getBoundingClientRect();
                if (e.clientY < r.top || (e.clientY <= r.bottom && e.clientX < r.left)) return null;
                el = last;
                return el.dataset.unit === drag ? null : { el, unit: el.dataset.unit, after: true };
            }
            if (el.dataset.unit === drag) return null;
            const r = el.getBoundingClientRect();
            return { el, unit: el.dataset.unit, after: e.clientX > r.left + r.width / 2 };
        };
        grid.addEventListener('dragstart', (e) => {
            const el = e.target.closest && e.target.closest('.paperwork-unit');
            if (!el) return;
            this._paperworkDrag = el.dataset.unit;
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', el.dataset.unit);
            el.classList.add('paperwork-dragging');
        });
        grid.addEventListener('dragend', () => {
            clear();
            grid.querySelectorAll('.paperwork-dragging').forEach(el => el.classList.remove('paperwork-dragging'));
            this._paperworkDrag = null;
        });
        grid.addEventListener('dragover', (e) => {
            if (!this._paperworkDrag) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const t = target(e);
            clear();
            if (t) t.el.classList.add(t.after ? 'paperwork-drop-after' : 'paperwork-drop-before');
        });
        grid.addEventListener('dragleave', (e) => { if (!grid.contains(e.relatedTarget)) clear(); });
        grid.addEventListener('drop', (e) => {
            const drag = this._paperworkDrag;
            if (!drag) return;
            e.preventDefault();
            const t = target(e);
            clear();
            this._paperworkDrag = null;
            if (t && this.moveBinderPage(drag, t.after ? { after: t.unit } : { before: t.unit }, this._pw && this._pw.all)) {
                this._paperworkEdited();
            }
        });
    }

    // Which sheets belong to the tab that is open: the paperwork follows the
    // tab (owner, 2026-12-20: "whatever is open with paperwork, it's only
    // going to show the paperwork from that").
    _paperworkTab() {
        const el = document.querySelector('#view-tabs .view-tab.active');
        return (el && el.dataset.mode) || 'pixel-map';
    }

    _paperworkWants(plan, tab) {
        // (a combined page is the tab's where any of its sheets is)
        if (plan.kind === 'combined' && plan.combined) return plan.combined.members.some(m => this._paperworkWants(m, tab));
        const sides = plan.sides || {};
        switch (tab) {
            case 'fiber-plan': return plan.kind === 'fiber';
            case 'power': return plan.kind === 'power' || (plan.kind === 'wiring' && !!sides.power);
            case 'data-flow': return plan.kind === 'data' || (plan.kind === 'wiring' && !!sides.data);
            case 'rigging': return plan.kind === 'rigging';
            default: return plan.kind === 'overview' || plan.kind === 'facts';
        }
    }

    // This tab or Whole binder: the pages already painted are kept.
    _paperworkView(view) {
        if (view !== 'tab' && view !== 'all') return;
        this._paperworkShows = view;
        sendClientLog('paperwork_view', { view });
        this._paperworkShowAgain();
    }

    // The grid again from the pages the panel has (a view or tab switch):
    // with an order change still to plan, that first.
    _paperworkShowAgain() {
        if (!this._pw) {
            // (a paint planning the set right now lays it out as it is)
            const modal = document.getElementById('paperwork-modal');
            if (!modal || modal.dataset.busy !== '1') this._paperworkPaint();
            return;
        }
        if (this._pwStale) { this._paperworkEdited(); return; }
        this._paperworkPaintMore(this._paperworkSeq = (this._paperworkSeq || 0) + 1);
    }

    // A tab switch while the panel is open shows the new tab's pages.
    _paperworkOnTab() {
        const modal = document.getElementById('paperwork-modal');
        // (closed by the app's own Esc too, which only hides it)
        if (!this._paperworkOpen || !modal || modal.style.display === 'none') { this._paperworkOpen = false; return; }
        if (this._paperworkShows === 'all' && this._pw) return;
        clearTimeout(this._paperworkTimer);
        // (the pages already painted are kept: the show has not changed)
        this._paperworkTimer = setTimeout(() => this._paperworkShowAgain(), 400);
    }

    // An undo or redo while the panel is open: the order as it is now.
    _paperworkAfterHistory() {
        const modal = document.getElementById('paperwork-modal');
        if (!this._paperworkOpen || !modal || modal.style.display === 'none' || !this._pw) return;
        this._paperworkEdited();
    }

    // The order as the show keeps it, worked on the pages the panel has
    // (_bPageEdit): every unit in its place, the ones taken out, and each
    // page's number.
    _paperworkOrder() {
        return this._bPageEdit(this._bEditPages(this._pw.all), this.getBinderPageEdits(), true);
    }

    // The show's combined pages as the panel's pages were planned with them
    // (a combine, a split, a reset or an undo of one changes the pages).
    _paperworkCombineSig() {
        return JSON.stringify(this.getBinderPageEdits().combined || []);
    }

    // PICKING (Combine, Split): a click picks the page alone, Ctrl (or Cmd)
    // adds it or takes it out, Shift picks every page from the last one
    // clicked to it.
    _paperworkPick(unit, e) {
        const grid = document.querySelector('#paperwork-grid');
        const order = [...grid.querySelectorAll('.paperwork-unit')].map(el => el.dataset.unit);
        const picked = this._paperworkPicked;
        if (e && e.shiftKey && this._paperworkAnchor && order.includes(this._paperworkAnchor)) {
            const a = order.indexOf(this._paperworkAnchor), b = order.indexOf(unit);
            if (!(e.ctrlKey || e.metaKey)) picked.clear();
            for (let i = Math.min(a, b); i <= Math.max(a, b); i++) picked.add(order[i]);
        } else if (e && (e.ctrlKey || e.metaKey)) {
            if (picked.has(unit)) picked.delete(unit); else picked.add(unit);
            this._paperworkAnchor = unit;
        } else {
            const only = picked.size === 1 && picked.has(unit);
            picked.clear();
            if (!only) picked.add(unit);
            this._paperworkAnchor = unit;
        }
        this._paperworkMarkPicked();
    }

    // The picked pages marked, and Combine and Split ready where they apply.
    _paperworkMarkPicked() {
        const modal = document.getElementById('paperwork-modal');
        if (!modal) return;
        const shown = new Set();
        for (const el of modal.querySelectorAll('#paperwork-grid .paperwork-unit')) {
            shown.add(el.dataset.unit);
            el.classList.toggle('paperwork-picked', this._paperworkPicked.has(el.dataset.unit));
        }
        for (const k of [...this._paperworkPicked]) if (!shown.has(k)) this._paperworkPicked.delete(k);
        // (never dead: a click where one does not apply says why)
        const why = this._paperworkWhyNot();
        for (const [id, w] of [['#paperwork-combine', why.combine], ['#paperwork-split', why.split]]) {
            const b = modal.querySelector(id);
            b.classList.toggle('paperwork-idle', !!w);
            if (w) b.title = w; else b.removeAttribute('title');
        }
    }

    // Why Combine and Split cannot act on the pages picked now: { combine,
    // split }, each a sentence, or '' where it can.
    _paperworkWhyNot() {
        const picked = [...(this._paperworkPicked || [])];
        return {
            combine: picked.length < 2
                ? _t('Pick two or more pages to combine: click a page, then Shift or {key}-click more.', { key: _tKeys(MOD_KEY) }) : '',
            split: !picked.some(k => k.startsWith('combined:')) ? _t('Pick a combined page to split it.') : '',
        };
    }

    // A Combine or Split that does nothing: said where he is looking and
    // logged with why and the pages picked.
    _paperworkRefuse(what, message, offer = false, extra = {}) {
        sendClientLog(`paperwork_${what}_refused`, { pages: [...(this._paperworkPicked || [])], message, ...extra },
                      { area: 'binder', level: 'warn', msg: `Show Paperwork: ${what === 'split' ? 'not split' : 'not combined'}: ${message}` });
        this._paperworkSay(message, offer);
        if (typeof this._toast === 'function') {
            this._toast(offer ? _t('{why} Shrink to fit, at the top of the panel, puts them on one page smaller.', { why: message }) : message, true, 8000);
        }
    }

    // A page's picture over the panel, large.
    _paperworkLarge(figure) {
        const src = figure.querySelector('img').src;
        if (src === BLANK) return;
        const big = document.getElementById('paperwork-big');
        big.querySelector('img').src = src;
        big.hidden = false;
    }

    _paperworkPutBack(unit) {
        if (this.putBackBinderPage(unit, this._pw && this._pw.all)) this._paperworkEdited();
    }

    // The picked pages out of the binder, one undo step.
    _paperworkRemovePicked() {
        if (!this.removeBinderPages([...this._paperworkPicked], this._pw && this._pw.all)) return;
        this._paperworkPicked.clear();
        this._paperworkEdited();
    }

    // EXPORT BINDER (owner, 2026-12-26: "make sure that I can export the
    // binder directly from that screen"): the whole binder as the panel
    // paints it, saved through the same Save box as every export. The panel
    // stays up, and says how it went.
    async _paperworkExport() {
        const b = document.getElementById('paperwork-export');
        if (!this._pw) { this._paperworkSay(_t('The pages are still being painted. Try again in a moment.')); return; }
        if (b.disabled || (typeof this._standInHoldsFiles === 'function' && this._standInHoldsFiles('export'))) return;
        const status = document.getElementById('status-message');
        const say = (panel, foot = panel) => { this._paperworkSay(panel); if (status) status.textContent = foot; };
        b.disabled = true;
        say(_t('Exporting the binder...'));
        // (the words are painted before the sheets take the page)
        await new Promise(r => setTimeout(r, 30));
        try {
            const r = await this.exportBinder((this.project && this.project.name) || 'Project', { opts: this._pw.opts });
            const s = r.saved;
            if (s && s.cancelled) say('', _t('Ready'));
            else if (s && !s.saved) throw new Error(_t('The binder could not be saved. Try again, or pick another folder.'));
            else {
                say(s && s.path
                    ? _tn('Binder exported: {n} page, {path}', 'Binder exported: {n} pages, {path}', r.pages, { path: s.path })
                    : _tn('Binder exported: {n} page', 'Binder exported: {n} pages', r.pages), _t('Export complete!'));
                if (status) setTimeout(() => { status.textContent = _t('Ready'); }, 3000);
            }
        } catch (error) {
            console.error('Binder export error:', error);
            sendClientLog('export_failed', { message: error.message, format: 'binder', from: 'show-paperwork' });
            say(error.message, _t('Export failed!'));
            if (typeof this._toast === 'function') this._toast(error.message, true, 6000);
        } finally {
            b.disabled = false;
        }
    }

    // The right-click menu at (x, y), in the app's context menu look.
    // `figure`: the page it is on, with Combine N pages and Split disabled
    // with the reason where they do not apply; `gone`: a removed page.
    _paperworkMenu(x, y, { figure = null, gone = null } = {}) {
        this._paperworkMenuClose();
        const modal = document.getElementById('paperwork-modal');
        if (!modal) return;
        const n = this._paperworkPicked.size;
        const why = this._paperworkWhyNot();
        const row = (act, label, w) => `<div class="menu-option${w ? ' menu-disabled' : ''}" data-pw-act="${act}"`
            + `${w ? ` aria-disabled="true" title="${esc(w)}"` : ''}>${esc(label)}${w ? `<div class="paperwork-ctx-why">${esc(w)}</div>` : ''}</div>`;
        const m = document.createElement('div');
        m.id = 'paperwork-ctx';
        m.className = 'context-menu';
        const line = '<div class="menu-divider"></div>';
        m.innerHTML = (figure ? row('combine', n >= 2 ? _t('Combine {n} pages', { n }) : _t('Combine'), why.combine) + row('split', _t('Split'), why.split)
            + line + row('large', _t('See it large')) + row('remove', n >= 2 ? _t('Remove {n} pages from the binder', { n }) : _t('Remove from the binder')) + line
            : gone ? row('putback', _t('Put back')) + line : '')
            + row('export', _t('Export Binder'));
        m.addEventListener('contextmenu', (e) => e.preventDefault());
        m.addEventListener('click', (e) => {
            const r = e.target.closest('[data-pw-act]');
            if (!r) return;
            const act = r.dataset.pwAct;
            if (r.classList.contains('menu-disabled')) {
                sendClientLog(`paperwork_${act}_refused`, { pages: [...this._paperworkPicked], message: why[act], from: 'menu' },
                              { area: 'binder', level: 'warn', msg: `Show Paperwork menu: ${act} not available: ${why[act]}` });
                return;
            }
            this._paperworkMenuClose();
            if (act === 'combine') this._paperworkCombine(false);
            else if (act === 'split') this._paperworkSplit();
            else if (act === 'large') this._paperworkLarge(figure);
            else if (act === 'remove') this._paperworkRemovePicked();
            else if (act === 'putback') this._paperworkPutBack(gone);
            else this._paperworkExport();
        });
        modal.appendChild(m);
        m.style.display = 'block';
        const w = m.offsetWidth, h = m.offsetHeight;
        m.style.left = `${Math.max(4, Math.min(x, window.innerWidth - w - 4))}px`;
        m.style.top = `${Math.max(4, Math.min(y, window.innerHeight - h - 4))}px`;
        // (Esc wherever the focus is closes the menu alone)
        this._paperworkMenuKey = (e) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopImmediatePropagation();
            this._paperworkMenuClose();
        };
        document.addEventListener('keydown', this._paperworkMenuKey, true);
        sendClientLog('paperwork_menu', { pages: [...this._paperworkPicked], combine: !why.combine, split: !why.split,
                                         on: figure ? 'page' : gone ? 'removed page' : 'panel' });
    }

    _paperworkMenuClose() {
        const m = document.getElementById('paperwork-ctx');
        if (m) m.remove();
        if (this._paperworkMenuKey) document.removeEventListener('keydown', this._paperworkMenuKey, true);
        this._paperworkMenuKey = null;
    }

    // A line over the pages: what a Combine left out, or why it could not
    // (`offer`: with Shrink to fit and Cancel). '' takes it away.
    _paperworkSay(text, offer = false) {
        const modal = document.getElementById('paperwork-modal');
        if (!modal) return;
        const ask = modal.querySelector('#paperwork-ask');
        const note = modal.querySelector('#paperwork-note');
        modal.querySelector('#paperwork-ask-text').textContent = offer ? text : '';
        ask.hidden = !offer;
        note.textContent = offer ? '' : text || '';
        note.hidden = offer || !text;
    }

    // COMBINE the picked pages; `shrink`: Shrink to fit, after the offer.
    _paperworkCombine(shrink) {
        if (!this._pw) return;
        const keys = [...this._paperworkPicked];
        // (never a silent no: what stops it is said and logged)
        const refuse = (message, offer = false) => this._paperworkRefuse('combine', message, offer, { shrink: !!shrink });
        if (keys.length < 2) { refuse(this._paperworkWhyNot().combine); return; }
        let r;
        try {
            r = this.binderCombinePages(keys, { shrink }, this._pw.all);
        } catch (err) {
            refuse(_t('The pages could not be combined: {error}', { error: err && err.message ? err.message : err }));
            return;
        }
        if (!r.ok) {
            refuse(r.message, !!r.shrinkOffer);
            return;
        }
        this._paperworkSay(r.message || '');
        this._paperworkPicked.clear();
        this._paperworkPicked.add(r.key);
        this._paperworkAnchor = r.key;
        this._paperworkEdited({ all: r.all, dry: r.dry });
        this._paperworkShowNow(r.key);
    }

    // The combined page as it will export, at once: its picture painted
    // now (not after the panel's pause), and the page scrolled into view.
    _paperworkShowNow(unit) {
        const modal = document.getElementById('paperwork-modal');
        const p = this._pw && this._pw.all.find(x => x.unit === unit);
        if (!modal || !p) return;
        try {
            const pic = this.paintBinderThumbs(this._pw.opts, this._pw.dry, [p.gen]).get(p.gen);
            if (pic) {
                this._pwPics.set(p.key, { src: pic.src, number: pic.number, view: pic.view, order: JSON.stringify(this.getBinderPageEdits()) });
                for (const img of modal.querySelectorAll(`img[data-key="${CSS.escape(p.key)}"]`)) { img.src = pic.src; img.style.aspectRatio = ''; }
            }
        } catch (err) {
            sendClientLog('paperwork_failed', { error: String(err) });
        }
        const el = modal.querySelector(`.paperwork-unit[data-unit="${CSS.escape(unit)}"]`);
        if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    }

    // SPLIT the picked combined pages.
    _paperworkSplit() {
        if (!this._pw) return;
        const keys = [...this._paperworkPicked].filter(k => k.startsWith('combined:'));
        if (!keys.length) { this._paperworkRefuse('split', this._paperworkWhyNot().split); return; }
        const r = this.splitBinderPages(keys, this._pw.all);
        if (!r.ok) { this._paperworkRefuse('split', _t('That page is not a combined page any more. Refresh to see the pages as they are.')); return; }
        this._paperworkSay('');
        this._paperworkPicked.clear();
        this._paperworkEdited({ all: r.all, dry: r.dry });
    }

    // The panel's line of words; data-painting marks the one said while the
    // pages are painted for the first time.
    _paperworkCountSay(text, painting = false) {
        const count = document.getElementById('paperwork-count');
        count.textContent = text;
        count.dataset.painting = painting ? '1' : '';
    }

    // Everything painted again from the show as it stands (open, Refresh,
    // a tab switch).
    async _paperworkPaint() {
        const modal = document.getElementById('paperwork-modal');
        if (!modal || !this._paperworkOpen) return;
        const name = (this.project && this.project.name) || _tc('Show', 'the show');
        const seq = (this._paperworkSeq = (this._paperworkSeq || 0) + 1);
        modal.querySelector('#paperwork-title').textContent = _t('Paperwork · {name}', { name });
        this._paperworkCountSay(_t('{view}: painting the pages...', { view: this._paperworkLabel() }), true);
        modal.querySelector('#paperwork-grid').innerHTML = '';
        modal.querySelector('#paperwork-removed').hidden = true;
        modal.dataset.busy = '1';
        this._pw = null;
        this._pwStale = false;
        this._pwPics = new Map();
        await new Promise(r => setTimeout(r, 30));
        try {
            if (typeof this.refreshPortAssignment === 'function') { try { await this.refreshPortAssignment(); } catch (_) {} }
            if (typeof this._ensureBinderLogo === 'function') await this._ensureBinderLogo();
            // the Fiber Plan's gear drawings, for its run sheets
            if (typeof this._fpPreloadSprites === 'function') { try { await this._fpPreloadSprites(); } catch (_) {} }
            const opts = this.binderPageOptions();
            await this._paperLanguageReady(opts);
            await this._paperFontsReady(opts);
            // the address its QR code carries (app-fiber-code.js)
            if (this.fiberCodePrints(opts)) await this._loadFiberCodeInfo();
            if (seq !== this._paperworkSeq) return;
            const combinedSig = this._paperworkCombineSig();
            const { all, dry } = this.planBinderPages(opts);
            this._pw = { opts, all, dry, combinedSig };
        } catch (err) {
            this._paperworkFailed(seq, err);
            return;
        }
        await this._paperworkPaintMore(seq);
    }

    // The tab's name, or Whole binder.
    _paperworkLabel() {
        if (this._paperworkShows === 'all') return _t('Whole binder');
        const tab = this._paperworkTab();
        return ((document.querySelector(`.view-tab[data-mode="${tab}"]`) || {}).textContent || tab).trim();
    }

    _paperworkFailed(seq, err) {
        sendClientLog('paperwork_failed', { error: String(err) });
        const modal = document.getElementById('paperwork-modal');
        if (modal && seq === this._paperworkSeq) {
            this._paperworkCountSay(_t('The pages could not be painted: {error}', { error: err && err.message ? err.message : err }));
            modal.dataset.busy = '0';
        }
    }

    // The grid laid out from the pages the panel has, then every page it
    // shows painted that has no picture yet, or one with another number.
    async _paperworkPaintMore(seq, updating = false) {
        const modal = document.getElementById('paperwork-modal');
        if (!modal || !this._pw || seq !== this._paperworkSeq) return;
        const label = this._paperworkLabel();
        const shown = this._paperworkLayout();
        const want = this._paperworkStale(shown);
        modal.dataset.busy = '1';
        if (want.length) this._paperworkCountSay(updating
            ? _t('{pages}, updating the page pictures...', { pages: shown.words }) : _t('{view}: painting the pages...', { view: label }), !updating);
        try {
            for (let i = 0; i < want.length; i += BATCH) {
                const part = want.slice(i, i + BATCH);
                const pics = this.paintBinderThumbs(this._pw.opts, this._pw.dry, part.map(p => p.gen));
                if (seq !== this._paperworkSeq) return;
                for (const p of part) {
                    const pic = pics.get(p.gen);
                    if (!pic) continue;
                    this._pwPics.set(p.key, { src: pic.src, number: pic.number, view: pic.view, order: shown.sig });
                    for (const img of modal.querySelectorAll(`img[data-key="${CSS.escape(p.key)}"]`)) {
                        img.src = pic.src;
                        img.style.aspectRatio = '';
                    }
                }
                await new Promise(r => setTimeout(r, 0));
                if (seq !== this._paperworkSeq) return;
            }
        } catch (err) {
            this._paperworkFailed(seq, err);
            return;
        }
        if (seq !== this._paperworkSeq || !this._paperworkOpen) return;
        this._paperworkCountSay(shown.words);
        modal.dataset.busy = '0';
        sendClientLog('paperwork_shown', { tab: this._paperworkTab(), view: this._paperworkShows === 'all' ? 'all' : 'tab',
                                           pages: shown.pages, removed: shown.removed, painted: want.length });
    }

    // The pages shown, in their places: a unit (a page and the pages that
    // run on from it) a block of its own, dragged and taken out as one;
    // the units taken out under Removed pages. { pages, removed, words,
    // sig, list: every page entry shown, with its number now }.
    _paperworkLayout() {
        const modal = document.getElementById('paperwork-modal');
        const grid = modal.querySelector('#paperwork-grid');
        const all = this._paperworkShows === 'all';
        const tab = this._paperworkTab();
        const label = this._paperworkLabel();
        modal.querySelector('#paperwork-view-tab').setAttribute('aria-pressed', String(!all));
        modal.querySelector('#paperwork-view-all').setAttribute('aria-pressed', String(all));
        const E = this._paperworkOrder();
        const units = new Map();
        for (const p of this._pw.all) {
            if (!units.has(p.unit)) units.set(p.unit, []);
            units.get(p.unit).push(p);
        }
        const order = E.order.filter(k => all || this._paperworkWants(units.get(k)[0], tab));
        const numbered = (p) => ({ ...p, number: (E.pages.get(p.key) || {}).number || '' });
        const shown = order.filter(k => !E.removed.has(k)).map(k => units.get(k).map(numbered));
        const gone = order.filter(k => E.removed.has(k)).map(k => units.get(k).map(numbered));
        const pic = (p) => this._pwPics.get(p.key);
        const img = (p, cls = '') => {
            const have = pic(p);
            return `<img${cls ? ` class="${cls}"` : ''} data-key="${esc(p.key)}" alt="${esc(p.title || p.sheetTitle || p.kind)}"`
                + ` src="${have ? have.src : BLANK}"${have ? '' : ` style="aspect-ratio: ${p.w} / ${p.h}"`}>`;
        };
        // (a combined page lists its sheets under its caption)
        const joinedNote = (c) => (c.shrunk ? _h('Combined: {n} pages, shrunk to fit', { n: c.members.length })
            : _h('Combined: {n} pages', { n: c.members.length }));
        const sheets = (p) => (p.kind === 'combined' && p.combined
            ? `<div class="paperwork-combined-note">${joinedNote(p.combined)}</div><ol class="paperwork-sheets">${p.combined.members.map(m => `<li>${esc(m.title || m.sheetTitle || m.kind)}</li>`).join('')}</ol>`
            : '');
        grid.innerHTML = shown.map(pages => {
            const many = pages.length > 1;
            const joined = pages[0].kind === 'combined';
            const x = many ? _h('Remove these {n} pages from the binder. They run on from each other, so they come out together.', { n: pages.length })
                : _h('Remove this page from the binder. Removed pages can be put back.');
            return `<div class="paperwork-unit${many ? ' paperwork-unit-many' : ''}${joined ? ' paperwork-unit-combined' : ''}"`
                + ` draggable="true" data-unit="${esc(pages[0].unit)}">`
                + pages.map(p => `<figure data-key="${esc(p.key)}"><div class="paperwork-sheet">${img(p)}`
                    + `<button type="button" class="paperwork-remove" aria-label="${_h('Remove page')}" data-tooltip="${x}">&times;</button></div>`
                    + `<figcaption title="${esc(p.title || p.sheetTitle || p.kind)}"><b>${esc(p.number)}</b> ${esc(p.title || p.sheetTitle || p.kind)}</figcaption>`
                    + `${sheets(p)}</figure>`).join('')
                + '</div>';
        }).join('') || (all ? `<p class="paperwork-none">${_h('Every page is removed. Put pages back below, or Reset page order.')}</p>`
            : gone.length ? `<p class="paperwork-none">${_h('Every page of this tab is removed. Put pages back below.')}</p>`
                : `<p class="paperwork-none">${_h('This tab has no pages of its own in the binder.')}</p>`);
        const box = modal.querySelector('#paperwork-removed');
        box.hidden = !gone.length;
        modal.querySelector('#paperwork-removed-list').innerHTML = gone.map(pages => {
            const p = pages[0];
            const name = p.title || p.sheetTitle || p.kind;
            return `<div class="paperwork-gone" data-unit="${esc(p.unit)}">${img(p, 'paperwork-gone-pic')}`
                + `<span title="${esc(name)}">${pages.length > 1 ? _h('{name} ({n} pages)', { name, n: pages.length }) : esc(name)}</span>`
                + `<button type="button" class="btn paperwork-putback">${_h('Put back')}</button></div>`;
        }).join('');
        const edits = this.getBinderPageEdits();
        modal.querySelector('#paperwork-reset').disabled = !this._binderHasPageEdits(edits);
        if (!this._paperworkPicked) this._paperworkPicked = new Set();
        this._paperworkMarkPicked();
        const n = shown.reduce((s, u) => s + u.length, 0);
        const r = gone.reduce((s, u) => s + u.length, 0);
        const words = r ? _tn('{view}: {n} page, {r} removed', '{view}: {n} pages, {r} removed', n, { view: label, r })
            : _tn('{view}: {n} page', '{view}: {n} pages', n, { view: label });
        return { pages: n, removed: r, words, sig: JSON.stringify(edits), list: [...shown.flat(), ...gone.map(u => u[0])] };
    }

    // The pages shown with no picture, or one painted under another number
    // than the set planned now gives it, sheet or view (or, for the sheets
    // that list the others, under another order).
    _paperworkStale(shown) {
        const now = new Map(this._pw.all.map(p => [p.key, p]));
        return shown.list.filter(p => {
            const have = this._pwPics.get(p.key);
            const d = now.get(p.key) || p;
            return !have || have.number !== d.number || have.view !== d.viewNo
                || (LISTS.has(p.kind) && have.order !== shown.sig);
        });
    }

    // After a move, a page taken out or put back, a reset or an undo: the
    // grid in the new order at once, and in a moment the set planned again
    // (a longer CONTENTS can take a sheet more) and the pictures whose
    // number changed painted again.
    // A Combine, a Split, a reset or an undo that changes the combined pages
    // changes the pages themselves: the set is planned again first (`fresh`:
    // as the change planned it, where it did).
    _paperworkEdited(fresh = null) {
        if (!this._pw) return;
        const sig = this._paperworkCombineSig();
        if (fresh || sig !== this._pw.combinedSig) {
            try {
                const { all, dry } = fresh || this.planBinderPages(this._pw.opts);
                this._pw = { ...this._pw, all, dry, combinedSig: sig };
            } catch (err) {
                this._paperworkFailed(this._paperworkSeq, err);
                return;
            }
        }
        const modal = document.getElementById('paperwork-modal');
        if (modal) this._paperworkCountSay(this._paperworkLayout().words);
        this._pwStale = true;
        const seq = (this._paperworkSeq = (this._paperworkSeq || 0) + 1);
        clearTimeout(this._paperworkFixTimer);
        if (modal) modal.dataset.busy = '1';
        this._paperworkFixTimer = setTimeout(() => {
            if (seq !== this._paperworkSeq || !this._paperworkOpen) return;
            try {
                const combinedSig = this._paperworkCombineSig();
                const { all, dry } = this.planBinderPages(this._pw.opts);
                this._pw = { ...this._pw, all, dry, combinedSig };
                this._pwStale = false;
            } catch (err) {
                this._paperworkFailed(seq, err);
                return;
            }
            this._paperworkPaintMore(seq, true);
        }, 600);
    }
}

for (const k of Object.getOwnPropertyNames(_Paperwork.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Paperwork.prototype, k));
    }
}
