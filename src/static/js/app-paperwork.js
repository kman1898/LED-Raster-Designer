// app-paperwork: View > Show Paperwork (owner, 2026-12-20: "a show paperwork
// button, in the view ... with what all the paperwork looks like ... so I
// can see everything at once").
//
// The binder's pages for the tab that is open, painted as they will
// export, as a scrollable grid of page pictures in a panel over the app.
// Click a page for it large; Refresh paints them again from the show as it
// stands. Nothing is exported, saved or printed, and no browser window or
// tab is opened (exports save files directly, and the app never opens a
// window you have to close): it is a look.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

class _Paperwork {
    showPaperwork() {
        const modal = this._paperworkDialog();
        modal.style.display = 'flex';
        this._paperworkOpen = true;
        this._paperworkPaint();
        return modal;
    }

    closePaperwork() {
        const modal = document.getElementById('paperwork-modal');
        if (modal) modal.style.display = 'none';
        this._paperworkOpen = false;
        clearTimeout(this._paperworkTimer);
    }

    _paperworkDialog() {
        let modal = document.getElementById('paperwork-modal');
        if (modal) return modal;
        modal = document.createElement('div');
        modal.id = 'paperwork-modal';
        modal.className = 'modal paperwork-modal';
        modal.style.display = 'none';
        modal.innerHTML = `
            <div class="modal-content paperwork-dialog" role="dialog" aria-label="Show Paperwork">
                <header class="paperwork-head">
                    <b id="paperwork-title">Paperwork</b>
                    <span id="paperwork-count"></span>
                    <label class="paperwork-size">Size <input id="paperwork-size" type="range" min="160" max="640" value="300"></label>
                    <button type="button" class="btn" id="paperwork-refresh" data-tooltip="Refresh, Paint the pages again from the show as it is now.">Refresh</button>
                    <button type="button" class="btn" id="paperwork-close">Close</button>
                </header>
                <main id="paperwork-grid" class="paperwork-grid"></main>
                <div id="paperwork-big" class="paperwork-big" hidden><img alt=""></div>
            </div>`;
        document.body.appendChild(modal);
        const grid = modal.querySelector('#paperwork-grid');
        const big = modal.querySelector('#paperwork-big');
        modal.addEventListener('click', (e) => { if (e.target === modal) this.closePaperwork(); });
        modal.querySelector('#paperwork-close').addEventListener('click', () => this.closePaperwork());
        modal.querySelector('#paperwork-refresh').addEventListener('click', () => this._paperworkPaint());
        modal.querySelector('#paperwork-size').addEventListener('input', (e) => grid.style.setProperty('--pw', `${e.target.value}px`));
        grid.addEventListener('click', (e) => {
            const f = e.target.closest('figure');
            if (!f) return;
            big.querySelector('img').src = f.querySelector('img').src;
            big.hidden = false;
        });
        big.addEventListener('click', () => { big.hidden = true; });
        modal.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            if (!big.hidden) big.hidden = true; else this.closePaperwork();
        });
        return modal;
    }

    // Which sheets belong to the tab that is open: the paperwork follows the
    // tab (owner, 2026-12-20: "whatever is open with paperwork, it's only
    // going to show the paperwork from that").
    _paperworkTab() {
        const el = document.querySelector('#view-tabs .view-tab.active');
        return (el && el.dataset.mode) || 'pixel-map';
    }

    _paperworkWants(plan, tab) {
        const text = `${plan.title || ''} ${plan.sheetTitle || ''}`.toLowerCase();
        switch (tab) {
            case 'fiber-plan': return plan.kind === 'fiber';
            case 'power': return plan.kind === 'power' || (plan.kind === 'wiring' && text.includes('power'));
            case 'data-flow': return plan.kind === 'data' || (plan.kind === 'wiring' && text.includes('data'));
            case 'rigging': return plan.kind === 'rigging';
            default: return plan.kind === 'overview' || plan.kind === 'facts';
        }
    }

    // A tab switch while the panel is open paints the new tab's pages.
    _paperworkOnTab() {
        const modal = document.getElementById('paperwork-modal');
        // (closed by the app's own Esc too, which only hides it)
        if (!this._paperworkOpen || !modal || modal.style.display === 'none') { this._paperworkOpen = false; return; }
        clearTimeout(this._paperworkTimer);
        this._paperworkTimer = setTimeout(() => this._paperworkPaint(), 400);
    }

    async _paperworkPaint() {
        const modal = document.getElementById('paperwork-modal');
        if (!modal || !this._paperworkOpen) return;
        const grid = modal.querySelector('#paperwork-grid');
        const name = (this.project && this.project.name) || 'Show';
        const tab = this._paperworkTab();
        const tabName = ((document.querySelector(`.view-tab[data-mode="${tab}"]`) || {}).textContent || tab).trim();
        const seq = (this._paperworkSeq = (this._paperworkSeq || 0) + 1);
        modal.querySelector('#paperwork-title').textContent = `Paperwork · ${name}`;
        modal.querySelector('#paperwork-count').textContent = `${tabName}: painting the pages...`;
        grid.innerHTML = '';
        await new Promise(r => setTimeout(r, 30));
        const pages = [];
        try {
            if (typeof this.refreshPortAssignment === 'function') { try { await this.refreshPortAssignment(); } catch (_) {} }
            if (typeof this._ensureBinderLogo === 'function') await this._ensureBinderLogo();
            // the Fiber Plan's gear drawings, for its run sheets
            if (typeof this._fpPreloadSprites === 'function') { try { await this._fpPreloadSprites(); } catch (_) {} }
            const opts = { ...this.readBinderOptions(), scope: { kind: 'show' }, fiber: true };
            // the address its QR code carries (app-fiber-code.js)
            if (this.fiberCodePrints(opts)) await this._loadFiberCodeInfo();
            const plan = this.planBinder(opts);
            for (let i = 0; i < plan.length; i++) {
                if (!this._paperworkWants(plan[i], tab)) continue;
                const r = this.renderBinderPage(opts, i, { bitmaps: true });
                const src = r.canvas;
                const w = Math.min(1700, src.width), h = Math.round(src.height * w / src.width);
                const c = document.createElement('canvas');
                c.width = w; c.height = h;
                const cx = c.getContext('2d');
                cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
                cx.drawImage(src, 0, 0, w, h);
                pages.push({ src: c.toDataURL('image/jpeg', 0.88), name: plan[i].title || plan[i].sheetTitle || plan[i].kind, no: i + 1 });
            }
        } catch (err) {
            sendClientLog('paperwork_failed', { error: String(err) });
            if (seq === this._paperworkSeq) modal.querySelector('#paperwork-count').textContent = `The pages could not be painted: ${err && err.message ? err.message : err}`;
            return;
        }
        // a later paint (Refresh, a tab switch) has the panel now
        if (seq !== this._paperworkSeq || !this._paperworkOpen) return;
        modal.querySelector('#paperwork-count').textContent = `${tabName}: ${pages.length} page${pages.length === 1 ? '' : 's'}`;
        grid.innerHTML = pages.map(p => `<figure><img src="${p.src}" alt="${esc(p.name)}"><figcaption>${p.no}. ${esc(p.name)}</figcaption></figure>`).join('')
            || '<p class="paperwork-none">This tab has no pages of its own in the binder.</p>';
        sendClientLog('paperwork_shown', { tab, pages: pages.length });
    }
}

for (const k of Object.getOwnPropertyNames(_Paperwork.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Paperwork.prototype, k));
    }
}
