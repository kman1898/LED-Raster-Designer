// app-fiber-codes: the QR codes on the binder's Fiber sheets (owner,
// 2026-12-22: "Should we add a QR code to the fiber page? I mean on the
// paper work", and on the address, an IP option "on the binder export
// screen"). A tech scans the paper and is on that cable's patch list
// (fiber-phone.js) without coming to the computer first.
//
// THE EXPORT DIALOG'S PART: a checkbox, off until it is checked, that works
// only with Fiber on, and the address the codes open. The box is filled with
// this computer's address, the one the phone dialog shows (app-idm-phone.js
// _idmPhonePicked: the network picked before, else the likeliest), and typed
// over for one that is fixed on site. Only a typed one is kept with the show
// (project.binder.sheets fiberCodes, fiberCodeIp), so a show opened on
// another computer fills in that computer's own. An address that is not one,
// or that no phone could reach, is refused here, beside the box.
//
// WHAT A CODE SAYS: http://<ip>:<port>/f/<show>/<cable>, a short way to the
// phone page (routes_fiber_phone.py), so the code is coarse enough to print
// small and the address under it can be typed. Cable ids repeat between
// shows, so <show> is the show's own code (project.showCode), made on the
// server the first time codes print and kept with the show from then on:
// through a new name, a save, a restart, and undo (app-history.js). "-"
// stands in for it where the pages are only looked at and the show has none
// yet.
//
// THE DRAWING'S PART: _bfCode measures a cable's code and _bfCodeDraw draws
// it; app-binder-fiber.js finds it a place.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';
import { qrMatrix } from './qr-code.js';

const ADDRESS_KEY = 'lrdIdmPhoneAddress';   // app-idm-phone.js: the network the phones are on
const LIKE = 'like 192.168.1.20';
const $ = (id) => document.getElementById(id);

// The code in page px at 200 to the inch, its white margin not counted: 22 mm
// where there is the room, and never under 20 mm.
const CODE_SIDE = 174;
const CODE_LEAST = 158;
// The white margin round it, in modules: the standard's.
const QUIET = 4;
// The size of the address under it.
const ADDRESS = 18;

class _FiberCodes {

    // ---- the export dialog ---------------------------------------------------

    _initFiberCodeControls() {
        const box = $('export-binder-fiberCodes');
        const ip = $('export-binder-fiberCodeIp');
        if (!box || !ip) return;
        for (const id of ['export-binder-fiber', 'export-binder-scope', 'export-binder-fiberCodes']) {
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
        const box = $('export-binder-fiberCodes');
        const ip = $('export-binder-fiberCodeIp');
        if (!box || !ip) return;
        box.checked = choices.fiberCodes === true;
        this._fiberCodeTyped = !!choices.fiberCodeIp;
        ip.value = choices.fiberCodeIp || '';
        this._fiberCodeInfo = null;
        this._fiberCodeAsk = null;
        this._syncFiberCodeControls();
    }

    // The row where the show uses fiber, its checkbox while Fiber is checked,
    // and the address with what there is to say about it while both are.
    _syncFiberCodeControls() {
        const row = $('export-binder-codes-row');
        const box = $('export-binder-fiberCodes');
        const ip = $('export-binder-fiberCodeIp');
        if (!row || !box || !ip) return;
        const uses = this.binderUsesFiber();
        row.style.display = uses ? 'flex' : 'none';
        const can = $('export-binder-fiber').checked;
        box.disabled = !can;
        $('export-binder-fiberCodes-label').classList.toggle('off', !can);
        const on = uses && can && box.checked;
        $('export-binder-codes-address').hidden = !on;
        if (!on) return;
        if (!this._fiberCodeInfo) this._loadFiberCodeInfo();
        if (!this._fiberCodeTyped) ip.value = this._fiberCodeOwnIp();
        this._sayFiberCodes();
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

    // What the dialog says: { fiberCodes, fiberCodeIp }, the address only
    // where it was typed.
    readFiberCodeOptions() {
        const box = $('export-binder-fiberCodes');
        const ip = $('export-binder-fiberCodeIp');
        return { fiberCodes: !!(box && box.checked),
                 fiberCodeIp: ip && this._fiberCodeTyped ? ip.value.trim() : '' };
    }

    // Why codes cannot open `ip`, in plain words, or ''.
    fiberCodeIpProblem(ip) {
        const t = String(ip == null ? '' : ip).trim();
        if (!t) return `Type the IP address of this computer on the show's network, ${LIKE}.`;
        if (!NetworkIp.isIPv4(t)) {
            return `"${t}" is not an IP address. Use four numbers from 0 to 255 with dots between, ${LIKE}.`;
        }
        const [a, b] = t.split('.').map(Number);
        // (the same ones routes_idm_phone.py _usable passes over)
        if (a === 0 || a === 127 || (a >= 224 && a <= 239) || a === 255 || (a === 169 && b === 254)) {
            return `A phone can't open ${t}. Use the address of this computer on the show's network, ${LIKE}.`;
        }
        return '';
    }

    // The words under the box: what is wrong with the address, else what it
    // takes to open the codes, with a button for each of this computer's
    // addresses that is not the one in the box.
    _sayFiberCodes() {
        const ip = $('export-binder-fiberCodeIp');
        const note = $('export-binder-codes-note');
        const info = this._fiberCodeInfo;
        note.textContent = '';
        note.classList.remove('bad');
        ip.removeAttribute('aria-invalid');
        if (!info && !this._fiberCodeTyped) {
            note.textContent = "Reading this computer's address...";
            return;
        }
        const value = ip.value.trim();
        const list = (info && info.addresses) || [];
        const why = this.fiberCodeIpProblem(value);
        let text = 'To scan a code, a phone must be on the same network, with this show open on this computer.';
        if (why) {
            text = why;
            if (!value && info && info.why === 'local-only') {
                text = `Phones can't reach the app: it is set to this computer only. ${why} Then set Network interface to All Interfaces in the launcher and restart the app.`;
            } else if (!value && !this._fiberCodeTyped) {
                text = `This computer has no address a phone can reach right now. ${why}`;
            }
            note.classList.add('bad');
            ip.setAttribute('aria-invalid', 'true');
        } else if (info && info.why === 'local-only') {
            text = "Phones can't reach the app yet: it is set to this computer only. Before anyone scans, set Network interface to All Interfaces in the launcher and restart the app.";
        } else if (list.length && !list.includes(value)) {
            text = `This computer is not at ${value} now. The codes open once it is.`;
        } else if (list.length > 1) {
            text = 'This computer is on more than one network. Use its address on the one the phones are on.';
        }
        note.appendChild(document.createTextNode(text));
        list.filter(a => a !== value).forEach(a => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn binder-codes-use';
            b.textContent = `Use ${a}`;
            b.setAttribute('data-tooltip', `Use ${a}, An address this computer has now.`);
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

    // Whether an export of `opts` prints codes.
    fiberCodesPrint(opts) {
        return !!opts && opts.fiberCodes === true && opts.fiber !== false && this.binderUsesFiber();
    }

    // Before the dialog closes on an export: false, with the words beside the
    // box and the cursor in it, where the address is no good.
    async fiberCodesReady() {
        await this._loadFiberCodeInfo();
        const ip = $('export-binder-fiberCodeIp');
        const why = this.fiberCodeIpProblem(ip.value);
        if (!why) return true;
        this._sayFiberCodes();
        ip.scrollIntoView({ block: 'center' });
        ip.focus();
        sendClientLog('binder_codes_address_refused', { address: ip.value, why },
            { level: 'warn', area: 'binder', msg: `Binder not exported, its QR codes have no address: ${why}` });
        return false;
    }

    // What the pages need before they print codes: the address and the
    // show's code. True when the show took its code just now.
    async prepareFiberCodes(opts) {
        await this._loadFiberCodeInfo();
        const why = this.fiberCodeIpProblem(opts.fiberCodeIp || this._fiberCodeOwnIp());
        if (why) throw new Error(`The binder was not exported: its QR codes need an address. ${why}`);
        const had = this.project.showCode;
        const res = await fetch('/api/project/show-code', { method: 'POST' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.showCode) throw new Error(data.error || 'The QR codes could not be made. Try again.');
        this.project.showCode = data.showCode;
        return had !== data.showCode;
    }

    // ---- on the sheets -------------------------------------------------------

    // What every code of the set starts with, [server, path], or null where
    // the set prints none.
    _bfCodeBase(opts) {
        if (!this.fiberCodesPrint(opts)) return null;
        const ip = opts.fiberCodeIp || this._fiberCodeOwnIp();
        if (this.fiberCodeIpProblem(ip)) return null;
        // the page came from the server the phones will ask
        const { protocol, port } = window.location;
        return [`${protocol}//${ip}${port ? `:${port}` : ''}`, `/f/${encodeURIComponent(this.project.showCode || '-')}/`];
    }

    // One cable's code in the sheet's own units, where a unit prints at
    // `scale` page px, no wider than `wide` unless it would print under
    // 20 mm: { id, url, lines, m, mod, total, size, h }.
    _bfCode(book, cable, scale, wide = Infinity) {
        const lines = [book.codes[0], `${book.codes[1]}${encodeURIComponent(cable.id)}`];
        const url = lines.join('');
        const kept = this._fiberCodeMatrix || (this._fiberCodeMatrix = new Map());
        if (!kept.has(url)) {
            if (kept.size > 200) kept.clear();
            kept.set(url, qrMatrix(url));
        }
        const m = kept.get(url);
        if (!m) return null;
        const n = m.length;
        const large = Math.max(1, scale);
        const mod = Math.max(CODE_LEAST / scale / n, Math.min(CODE_SIDE * large / scale / n, wide / (n + QUIET * 2)));
        const total = mod * (n + QUIET * 2);
        const most = Math.max(...lines.map(t => this._bfW(book, t, 100))) / 100;
        const size = Math.min(ADDRESS * large / scale, total / most);
        return { id: cable.id, url, lines, m, mod, total, size, h: total + size * 2.5 };
    }

    // The least the codes of `cables` take across, margin and all, in page px.
    _bfCodeLeast(book, cables) {
        return Math.max(0, ...cables.filter(Boolean).map(c => {
            const code = this._bfCode(book, c, 1, 0);
            return code ? code.total : 0;
        }));
    }

    // The code, its middle at `xc` and its white margin's top at `top`, the
    // address under it. Drawn as filled runs across and down, so no seam
    // shows inside a dark patch.
    _bfCodeDraw(book, code, xc, top) {
        const ctx = book.ctx;
        const { m, mod, total } = code;
        const n = m.length;
        const x0 = xc - total / 2 + QUIET * mod, y0 = top + QUIET * mod;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(xc - total / 2, top, total, total);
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
        code.lines.forEach((t, i) => this._bText(book, t, xc, top + total + code.size * (0.8 + i * 1.2),
                                                 { size: code.size, align: 'center' }));
    }
}

for (const k of Object.getOwnPropertyNames(_FiberCodes.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_FiberCodes.prototype, k));
    }
}
