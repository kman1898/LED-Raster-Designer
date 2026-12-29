// app-fiber-code: the QR code on the binder's Fiber sheets (owner,
// 2026-12-22: "Should we add a QR code to the fiber page? I mean on the
// paper work", with an IP option "on the binder export screen"; 2026-12-23:
// "We don't need multi QR codes. We just need one"). One code for the show,
// the same on every fiber drawing, strand map and run sheet, in the same
// place, so whoever holds any one page can scan it: the phone opens the list
// of the show's fibers (fiber-phone.js) and the tech taps the cable.
//
// THE EXPORT DIALOG'S PART: a checkbox, off until it is checked, that works
// only with Fiber on, and the address the code opens. The box is filled with
// this computer's address, the one the phone dialog shows (app-idm-phone.js
// _idmPhonePicked: the network picked before, else the likeliest), and typed
// over for one that is fixed on site. Only a typed one is kept with the show
// (project.binder.sheets fiberCode, fiberCodeIp), so a show opened on
// another computer fills in that computer's own. An address that is not one,
// or that no phone could reach, is refused here, beside the box.
//
// WHAT THE CODE SAYS: http://<ip>:<port>/f/<show>, a short way to the phone
// page (routes_fiber_phone.py), so the code is coarse enough to print small
// and the address by it can be typed. <show> is the show's own code
// (project.showCode), made on the server the first time the code prints and
// kept with the show from then on: through a new name, a save, a restart,
// and undo (app-history.js). By it the phone says when the paper is another
// show's. "-" stands in for it where the pages are only looked at and the
// show has none yet.
//
// ON THE SHEET the drawing stands exactly as it does without the code. With
// the title block, the code is at the foot of its Revisions box, which is
// that much shorter (app-binder.js _bTitleBlock). Without one, it is in the
// sheet's bottom right corner, and only a drawing that reaches down there
// closes up, by what the code needs (_bfCodeFoot).
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';
import { qrMatrix } from './qr-code.js';

const ADDRESS_KEY = 'lrdIdmPhoneAddress';   // app-idm-phone.js: the network the phones are on
const EXAMPLE = '192.168.1.20';
const $ = (id) => document.getElementById(id);

// The code in page px at 200 to the inch, its white margin not counted: 22 mm
// on every size of sheet, over the 20 mm it scans well from.
const CODE_SIDE = 174;
// The white margin round it, in modules: the standard's.
const QUIET = 4;
// The size of the address by it, and the room the words have across on a
// sheet with no title block.
const ADDRESS = 18;
const WORDS = 236;

class _FiberCode {

    // ---- the export dialog ---------------------------------------------------

    _initFiberCodeControls() {
        const box = $('export-binder-fiberCode');
        const ip = $('export-binder-fiberCodeIp');
        if (!box || !ip) return;
        for (const id of ['export-binder-fiber', 'export-binder-scope', 'export-binder-fiberCode']) {
            const el = $(id);
            if (el) el.addEventListener('change', () => this._syncFiberCodeControls());
        }
        ip.addEventListener('input', () => {
            this._fiberCodeTyped = true;
            this._syncFiberCodeControls();
        });
    }

    // The dialog's boxes set to the show's choices (_seedBinderChoices). The
    // address is read again each time the dialog opens: the computer may be
    // on another network by now.
    _seedFiberCodeControls(choices) {
        const box = $('export-binder-fiberCode');
        const ip = $('export-binder-fiberCodeIp');
        if (!box || !ip) return;
        box.checked = choices.fiberCode === true;
        this._fiberCodeTyped = !!choices.fiberCodeIp;
        ip.value = choices.fiberCodeIp || '';
        this._fiberCodeInfo = null;
        this._fiberCodeAsk = null;
        this._syncFiberCodeControls();
    }

    // The row where the show uses fiber, its checkbox while Fiber is checked,
    // and the address with what there is to say about it while both are.
    _syncFiberCodeControls() {
        const row = $('export-binder-code-row');
        const box = $('export-binder-fiberCode');
        const ip = $('export-binder-fiberCodeIp');
        if (!row || !box || !ip) return;
        const uses = this.binderUsesFiber();
        row.style.display = uses ? 'flex' : 'none';
        const can = $('export-binder-fiber').checked;
        box.disabled = !can;
        $('export-binder-fiberCode-label').classList.toggle('off', !can);
        const on = uses && can && box.checked;
        $('export-binder-code-address').hidden = !on;
        if (!on) return;
        if (!this._fiberCodeInfo) this._loadFiberCodeInfo();
        if (!this._fiberCodeTyped) ip.value = this._fiberCodeOwnIp();
        this._sayFiberCode();
    }

    // This computer's addresses (/api/fiber-phone/address), asked for once.
    _loadFiberCodeInfo() {
        if (!this._fiberCodeAsk) {
            const ask = fetch('/api/fiber-phone/address', { cache: 'no-store' })
                .then(res => (res.ok ? res.json() : null)).catch(() => null)
                .then(info => {
                    if (this._fiberCodeAsk !== ask) return;
                    this._fiberCodeInfo = info || { addresses: [], reachable: false, why: 'unread' };
                    this._syncFiberCodeControls();
                });
            this._fiberCodeAsk = ask;
        }
        return this._fiberCodeAsk;
    }

    // The address the phone dialog would show, '' with none.
    _fiberCodeOwnIp() {
        return this._idmPhonePicked(this._fiberCodeInfo) || '';
    }

    // What the dialog says: { fiberCode, fiberCodeIp }, the address only
    // where it was typed.
    readFiberCodeOptions() {
        const box = $('export-binder-fiberCode');
        const ip = $('export-binder-fiberCodeIp');
        return { fiberCode: !!(box && box.checked),
                 fiberCodeIp: ip && this._fiberCodeTyped ? ip.value.trim() : '' };
    }

    // Why the code cannot open `ip`, in plain words, or ''.
    fiberCodeIpProblem(ip) {
        const t = String(ip == null ? '' : ip).trim();
        if (!t) return _t("Type the IP address of this computer on the show's network, like {example}.", { example: EXAMPLE });
        if (!NetworkIp.isIPv4(t)) {
            return _t('"{typed}" is not an IP address. Use four numbers from 0 to 255 with dots between, like {example}.',
                { typed: t, example: EXAMPLE });
        }
        const [a, b] = t.split('.').map(Number);
        // (the same ones routes_idm_phone.py _usable passes over)
        if (a === 0 || a === 127 || (a >= 224 && a <= 239) || a === 255 || (a === 169 && b === 254)) {
            return _t("A phone can't open {address}. Use the address of this computer on the show's network, like {example}.",
                { address: t, example: EXAMPLE });
        }
        return '';
    }

    // The words under the box: what is wrong with the address, else what it
    // takes to open the code, with a button for each of this computer's
    // addresses that is not the one in the box.
    _sayFiberCode() {
        const ip = $('export-binder-fiberCodeIp');
        const note = $('export-binder-code-note');
        const info = this._fiberCodeInfo;
        note.textContent = '';
        note.classList.remove('bad');
        ip.removeAttribute('aria-invalid');
        if (!info && !this._fiberCodeTyped) {
            note.textContent = _t("Reading this computer's address...");
            return;
        }
        const value = ip.value.trim();
        const list = (info && info.addresses) || [];
        const why = this.fiberCodeIpProblem(value);
        let text = _t('To scan it, a phone must be on the same network, with this show open on this computer.');
        if (why) {
            text = why;
            if (!value && info && info.why === 'local-only') {
                text = [_t("Phones can't reach the app: it is set to this computer only."), why,
                        _t('Then set Network interface to All Interfaces in the launcher and restart the app.')].join(' ');
            } else if (!value && !this._fiberCodeTyped) {
                text = `${_t('This computer has no address a phone can reach right now.')} ${why}`;
            }
            note.classList.add('bad');
            ip.setAttribute('aria-invalid', 'true');
        } else if (info && info.why === 'local-only') {
            text = _t("Phones can't reach the app yet: it is set to this computer only. Before anyone scans, set Network interface to All Interfaces in the launcher and restart the app.");
        } else if (list.length && !list.includes(value)) {
            text = _t('This computer is not at {address} now. The code opens once it is.', { address: value });
        } else if (list.length > 1) {
            text = _t('This computer is on more than one network. Use its address on the one the phones are on.');
        }
        note.appendChild(document.createTextNode(text));
        list.filter(a => a !== value).forEach(a => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn binder-code-use';
            b.textContent = _t('Use {address}', { address: a });
            b.setAttribute('data-tooltip', _t('Use {address}, An address this computer has now.', { address: a }));
            b.addEventListener('click', () => {
                // the pick the phone dialog keeps, per viewer
                try { localStorage.setItem(ADDRESS_KEY, a); } catch (_) { /* this export only */ }
                this._fiberCodeTyped = this._fiberCodeOwnIp() !== a;
                ip.value = a;
                this._syncFiberCodeControls();
            });
            note.append(' ', b);
        });
    }

    // Whether an export of `opts` prints the code.
    fiberCodePrints(opts) {
        return !!opts && opts.fiberCode === true && opts.fiber !== false && this.binderUsesFiber();
    }

    // Before the dialog closes on an export: false, with the words beside the
    // box and the cursor in it, where the address is no good.
    async fiberCodeReady() {
        await this._loadFiberCodeInfo();
        const ip = $('export-binder-fiberCodeIp');
        const why = lrdI18n.english(() => this.fiberCodeIpProblem(ip.value));
        if (!why) return true;
        this._sayFiberCode();
        ip.scrollIntoView({ block: 'center' });
        ip.focus();
        sendClientLog('binder_code_address_refused', { address: ip.value, why },
            { level: 'warn', area: 'binder', msg: `Binder not exported, its QR code has no address: ${why}` });
        return false;
    }

    // What the pages need before they print the code: the address and the
    // show's code. True when the show took its code just now.
    async prepareFiberCode(opts) {
        await this._loadFiberCodeInfo();
        const why = this.fiberCodeIpProblem(opts.fiberCodeIp || this._fiberCodeOwnIp());
        if (why) throw new Error(`${_t('The binder was not exported: its QR code needs an address.')} ${why}`);
        const had = this.project.showCode;
        const res = await fetch('/api/project/show-code', { method: 'POST' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.showCode) throw new Error(_tError(data, _t('The QR code could not be made. Try again.')));
        this.project.showCode = data.showCode;
        return had !== data.showCode;
    }

    // ---- on the sheets -------------------------------------------------------

    // The code's address in the two lines it prints on, or null where
    // `opts` prints none.
    _bfCodeLines(opts) {
        if (!this.fiberCodePrints(opts)) return null;
        const ip = opts.fiberCodeIp || this._fiberCodeOwnIp();
        if (this.fiberCodeIpProblem(ip)) return null;
        // the page came from the server the phones will ask
        const { protocol, port } = window.location;
        return [`${protocol}//${ip}${port ? `:${port}` : ''}`, `/f/${encodeURIComponent(this.project.showCode || '-')}`];
    }

    // The set's code, { lines, url, m }, or null.
    _bfCode(opts) {
        const lines = this._bfCodeLines(opts);
        if (!lines) return null;
        const url = lines.join('');
        if (!this._fiberCodeDrawn || this._fiberCodeDrawn.url !== url) this._fiberCodeDrawn = { lines, url, m: qrMatrix(url) };
        return this._fiberCodeDrawn.m ? this._fiberCodeDrawn : null;
    }

    // Its white margin, in page px.
    _bfCodeMargin(code) {
        return CODE_SIDE / code.m.length * QUIET;
    }

    // What it takes of the title block column, down.
    _bfCodeHeight(code) {
        return Math.ceil(CODE_SIDE + this._bfCodeMargin(code) * 2) + 4;
    }

    // In the title block column: the code on the left, its words beside it.
    _bfCodeColumn(book, x, y, w) {
        const code = book.fiberCode;
        const margin = this._bfCodeMargin(code), h = this._bfCodeHeight(code);
        this._bfCodeDraw(book, code, x + 2 + margin, y + (h - CODE_SIDE) / 2);
        const left = x + 2 + margin * 2 + CODE_SIDE;
        this._bfCodeWords(book, code, left, y + h / 2, x + w - 12 - left, 'left');
    }

    // On a sheet with no title block: what it takes of the drawing area's
    // foot, 0 where the sheet has no code there, and how far in from the
    // right side it and its words reach. (Its margin right and below is the
    // sheet's own.)
    _bfCodeFoot(book) {
        const code = book.fiberCode;
        if (!code || book.geo.titleBlock) return { h: 0, w: 0 };
        const margin = this._bfCodeMargin(code);
        return { h: CODE_SIDE + margin + 6, w: CODE_SIDE + margin + WORDS + 20 };
    }

    _bfCodeCorner(book) {
        const code = book.fiberCode, da = book.geo.da;
        const x = da.x + da.w - CODE_SIDE, y = da.y + da.h - CODE_SIDE;
        this._bfCodeDraw(book, code, x, y);
        this._bfCodeWords(book, code, x - this._bfCodeMargin(code), y + CODE_SIDE / 2, WORDS, 'right');
    }

    // What the code is for and its address, from `x`, their middle at `yc`.
    _bfCodeWords(book, code, x, yc, w, align) {
        const lines = [
            ...this._bWrap(book, _t('Patch fiber by phone'), 26, 700, w, 2).map(text => ({ text, size: 26, weight: 700, h: 30 })),
            ...this._bWrap(book, _t('Scan, then pick the fiber.'), 20, 400, w, 2).map((text, i) => ({ text, size: 20, h: 24, lead: i ? 0 : 6 })),
            ...code.lines.map((text, i) => ({ text, size: ADDRESS, h: 22, lead: i ? 0 : 10 })),
        ];
        let y = yc - lines.reduce((s, l) => s + l.h + (l.lead || 0), 0) / 2;
        for (const l of lines) {
            y += l.h + (l.lead || 0);
            this._bText(book, l.text, x, y - l.h * 0.26, { size: l.size, weight: l.weight || 400, align, maxWidth: w, shrink: true });
        }
    }

    // The code itself, its first module at `x0`, `y0`. Drawn as filled runs
    // across and down, so no seam shows inside a dark patch.
    _bfCodeDraw(book, { m, url }, x0, y0) {
        const ctx = book.ctx;
        const n = m.length, mod = CODE_SIDE / n;
        ctx.fillStyle = '#000000';
        const runs = (dark, put) => {
            for (let a = 0; a < n; a++) {
                for (let b = 0; b < n;) {
                    let to = b;
                    while (to < n && dark(a, to)) to++;
                    if (to > b) put(a, b, to - b);
                    b = to + 1;
                }
            }
        };
        const alone = (y, x) => !(m[y - 1] && m[y - 1][x]) && !(m[y + 1] && m[y + 1][x]);
        runs((y, x) => m[y][x], (y, x, len) => {
            if (len > 1 || alone(y, x)) ctx.fillRect(x0 + x * mod, y0 + y * mod, len * mod, mod);
        });
        runs((x, y) => m[y][x], (x, y, len) => {
            if (len > 1) ctx.fillRect(x0 + x * mod, y0 + y * mod, mod, len * mod);
        });
        if (book.log && book.page && book.page.painting) book.log.fiberCode = { url, x: x0, y: y0, side: CODE_SIDE };
    }
}

for (const k of Object.getOwnPropertyNames(_FiberCode.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_FiberCode.prototype, k));
    }
}
