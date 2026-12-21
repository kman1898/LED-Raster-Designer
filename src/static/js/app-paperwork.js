// app-paperwork: View > Show Paperwork (owner, 2026-12-20: "a show paperwork
// button, in the view, so it opens in another window with what all the
// paperwork looks like ... so I can see everything at once").
//
// The whole binder, painted as it would print, laid out as a scrollable
// grid of page thumbnails in a window of its own that can be moved to a
// second display. Click a page for it large; Refresh paints it again from
// the show as it stands. Nothing is exported or saved: it is a look.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

class _Paperwork {
    showPaperwork() {
        // open first, inside the click, so the browser lets the window open
        const win = window.open('', 'lrd-paperwork', 'width=1500,height=950');
        if (!win) {
            if (typeof this._toast === 'function') this._toast('The browser blocked the Paperwork window. Allow pop-ups for this page and try again.', true, 6000);
            return null;
        }
        this._paperworkWin = win;
        this._paperworkPaint();
        return win;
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

    _paperworkOnTab() {
        const win = this._paperworkWin;
        if (!win || win.closed) return;
        clearTimeout(this._paperworkTimer);
        this._paperworkTimer = setTimeout(() => this._paperworkPaint(), 400);
    }

    async _paperworkPaint() {
        const win = this._paperworkWin;
        if (!win || win.closed) return;
        const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
        const name = (this.project && this.project.name) || 'Show';
        const tab = this._paperworkTab();
        const tabName = (document.querySelector(`.view-tab[data-mode="${tab}"]`) || {}).textContent || tab;
        win.document.open();
        win.document.write(`<!doctype html><title>Paperwork - ${esc(name)}</title>
<body style="margin:0;background:#1c1c1c;color:#ddd;font:14px -apple-system,Helvetica,Arial,sans-serif"><p style="padding:24px">Painting the ${esc(tabName)} paperwork...</p></body>`);
        win.document.close();
        await new Promise(r => setTimeout(r, 30));
        const pages = [];
        try {
            if (typeof this.refreshPortAssignment === 'function') { try { await this.refreshPortAssignment(); } catch (_) {} }
            if (typeof this._ensureBinderLogo === 'function') await this._ensureBinderLogo();
            const opts = { ...this.readBinderOptions(), scope: { kind: 'show' }, fiber: true };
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
                pages.push({ dataUrl: c.toDataURL('image/jpeg', 0.88), name: plan[i].title || plan[i].sheetTitle || plan[i].kind, no: i + 1 });
            }
        } catch (err) {
            sendClientLog('paperwork_failed', { error: String(err) });
            if (!win.closed) win.document.body.innerHTML = `<p style="padding:24px">The paperwork could not be painted: ${esc(err && err.message ? err.message : err)}</p>`;
            return;
        }
        if (win.closed) return;
        const cells = pages.map((p, i) => `<figure data-i="${i}"><img src="${p.dataUrl}" alt="${esc(p.name)}"><figcaption>${p.no}. ${esc(p.name)}</figcaption></figure>`).join('')
            || '<p style="padding:8px">This tab has no paperwork pages of its own.</p>';
        win.document.open();
        win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Paperwork - ${esc(name)}</title><style>
body{margin:0;background:#1c1c1c;color:#ddd;font:13px -apple-system,Helvetica,Arial,sans-serif}
header{position:sticky;top:0;z-index:2;display:flex;gap:16px;align-items:center;padding:10px 18px;background:#262626;border-bottom:1px solid #000}
header b{font-size:16px} header button{font:inherit;color:#eee;background:#3a3a3a;border:1px solid #111;border-radius:5px;padding:5px 12px;cursor:pointer}
header input{width:160px}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--w,300px),1fr));gap:18px;padding:18px}
figure{margin:0;cursor:zoom-in}
figure img{display:block;width:100%;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.6)}
figcaption{margin-top:6px;color:#bbb;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#big{position:fixed;inset:0;z-index:5;background:rgba(0,0,0,.92);display:none;overflow:auto;cursor:zoom-out}
#big img{display:block;margin:20px auto;max-width:calc(100vw - 40px);background:#fff}
</style></head><body>
<header><b>Paperwork - ${esc(name)}</b><span>${esc(tabName)}: ${pages.length} page${pages.length === 1 ? '' : 's'}</span>
<label>Size <input id="sz" type="range" min="160" max="640" value="300"></label>
<button id="re">Refresh</button></header>
<main>${cells}</main><div id="big"><img alt=""></div></body></html>`);
        win.document.close();
        const d = win.document;
        d.getElementById('sz').addEventListener('input', (e) => d.documentElement.style.setProperty('--w', `${e.target.value}px`));
        d.getElementById('re').addEventListener('click', () => this._paperworkPaint());
        const big = d.getElementById('big');
        d.querySelector('main').addEventListener('click', (e) => {
            const f = e.target.closest('figure');
            if (!f) return;
            big.querySelector('img').src = f.querySelector('img').src;
            big.style.display = 'block';
        });
        big.addEventListener('click', () => { big.style.display = 'none'; });
        d.addEventListener('keydown', (e) => { if (e.key === 'Escape') big.style.display = 'none'; });
        sendClientLog('paperwork_shown', { pages: pages.length });
    }
}

for (const k of Object.getOwnPropertyNames(_Paperwork.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Paperwork.prototype, k));
    }
}
