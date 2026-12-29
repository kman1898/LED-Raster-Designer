// app-idm-phone: the IDM Locator tab's way onto a phone. "Use a phone"
// opens a dialog with a QR code of the phone page's address on this
// computer's network (routes_idm_phone.py /api/idm-phone/address) and the
// address in plain text beside it. The code is drawn here (qr-code.js); no
// network service sees the address. A computer on more than one network
// lists each address, the likeliest first, and remembers the one picked
// (per viewer). A server the launcher set to this computer alone, or a
// computer on no network, gets a plain note saying what to change.
//
// The dialog serves every phone page: the fiber patch page opens it with
// its own address and title, and the fiber cable the code goes to
// (app-fiber-phone.js).
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, escapeCovered } from './helpers.js';
import { qrSvg } from './qr-code.js';

const ADDRESS_KEY = 'lrdIdmPhoneAddress';

// What the dialog opens for: the route that knows the page's address, the
// dialog's title, its line in the log and, where the code goes to one thing
// of several, `pick` - { label, tooltip, options: [{ query, text }] }, each
// option's query on the end of the address.
const idmPage = () => ({ address: '/api/idm-phone/address', title: _t('Use a phone'), log: 'idm_phone_dialog', pick: null });

class _IdmPhone {
    // Once, from _idmWire.
    _idmPhoneWire() {
        const btn = document.getElementById('idm-phone-open');
        if (!btn || btn.dataset.wired) return;
        btn.dataset.wired = '1';
        btn.addEventListener('click', () => {
            this.openIdmPhoneDialog();
            if (document.activeElement === btn) btn.blur();
        });
    }

    async openIdmPhoneDialog(page = idmPage()) {
        const modal = this._idmPhoneDialog();
        this._idmPhonePage = page;
        modal.querySelector('#idm-phone-title').textContent = page.title;
        this._idmPhoneFillTarget(modal, page.pick);
        // flex: the dialog sits in the middle of the window (style.css)
        modal.style.display = 'flex';
        const body = modal.querySelector('.idm-phone-body');
        body.setAttribute('aria-busy', 'true');
        let info = null;
        try {
            const res = await fetch(page.address, { cache: 'no-store' });
            if (res.ok) info = await res.json();
        } catch (_) { info = null; }
        // opened for another page while the address was on its way
        if (this._idmPhonePage !== page) return info;
        this._idmPhoneInfo = info;
        this._idmPhoneRender();
        body.removeAttribute('aria-busy');
        sendClientLog(page.log, {
            addresses: info ? info.addresses.length : 0, reachable: !!(info && info.reachable),
        });
        return info;
    }

    closeIdmPhoneDialog() {
        const modal = document.getElementById('idm-phone-modal');
        if (modal) modal.style.display = 'none';
    }

    _idmPhoneDialog() {
        let modal = document.getElementById('idm-phone-modal');
        if (modal) return modal;
        modal = document.createElement('div');
        modal.id = 'idm-phone-modal';
        modal.className = 'modal';
        modal.style.display = 'none';
        modal.innerHTML = `
            <div class="modal-content idm-phone-dialog" role="dialog" aria-labelledby="idm-phone-title">
                <h2 id="idm-phone-title">${_h('Use a phone')}</h2>
                <div class="idm-phone-body">
                    <div id="idm-phone-qr" class="idm-phone-qr" hidden></div>
                    <div class="idm-phone-text">
                        <div id="idm-phone-lead">${_h("Scan the code with the phone's camera, or type the address into its browser:")}</div>
                        <span id="idm-phone-url" class="idm-phone-url"></span>
                        <div id="idm-phone-target-row" class="idm-phone-pick" hidden>
                            <label for="idm-phone-target"></label>
                            <select id="idm-phone-target"></select>
                        </div>
                        <div id="idm-phone-pick" class="idm-phone-pick" hidden>
                            <label for="idm-phone-address">${_h('Network')}</label>
                            <select id="idm-phone-address" data-tooltip="${_h('Network, This computer is on more than one network. Pick the one the phones are on.')}"></select>
                        </div>
                        <div>${_h('The phone must be on the same network as this computer.')}</div>
                        <div id="idm-phone-note" class="idm-phone-note" hidden></div>
                    </div>
                </div>
                <div class="idm-phone-actions">
                    <button type="button" class="btn" id="idm-phone-copy" data-tooltip="${_h("Copy address, Copy the phone page's address, to send it to a phone.")}">${_h('Copy address')}</button>
                    <button type="button" class="btn btn-primary" id="idm-phone-close">${_h('Close')}</button>
                </div>
            </div>`;
        document.body.appendChild(modal);
        modal.addEventListener('click', (e) => {
            if (e.target === modal) this.closeIdmPhoneDialog();
        });
        modal.querySelector('#idm-phone-close').addEventListener('click', () => this.closeIdmPhoneDialog());
        modal.querySelector('#idm-phone-address').addEventListener('change', (e) => {
            try { localStorage.setItem(ADDRESS_KEY, e.target.value); } catch (_) { /* per viewer only */ }
            sendClientLog('idm_phone_address', { address: e.target.value });
            this._idmPhoneRender();
        });
        modal.querySelector('#idm-phone-target').addEventListener('change', () => this._idmPhoneRender());
        modal.querySelector('#idm-phone-copy').addEventListener('click', () => this._idmPhoneCopy());
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && modal.style.display !== 'none'
                    && !escapeCovered(modal, e)) this.closeIdmPhoneDialog();
        });
        return modal;
    }

    // What on the page the code goes to: a picker where there is more than
    // one, no row where there is one or none.
    _idmPhoneFillTarget(modal, pick) {
        const options = (pick && pick.options) || [];
        const sel = modal.querySelector('#idm-phone-target');
        sel.innerHTML = '';
        options.forEach(({ query, text }) => {
            const o = document.createElement('option');
            o.value = query;
            o.textContent = text;
            sel.appendChild(o);
        });
        sel.dataset.tooltip = pick ? pick.tooltip : '';
        modal.querySelector('label[for="idm-phone-target"]').textContent = pick ? pick.label : '';
        modal.querySelector('#idm-phone-target-row').hidden = options.length < 2;
    }

    // The address picked: the one this viewer picked before while it is
    // still one of this computer's, else the likeliest.
    _idmPhonePicked(info) {
        const list = (info && info.addresses) || [];
        let saved = null;
        try { saved = localStorage.getItem(ADDRESS_KEY); } catch (_) { saved = null; }
        return list.includes(saved) ? saved : (list[0] || null);
    }

    // The phone page's address on `ip`.
    _idmPhoneUrl(info, ip) {
        const i = info && info.addresses ? info.addresses.indexOf(ip) : -1;
        if (i < 0 || !info.urls) return '';
        const target = document.getElementById('idm-phone-target');
        const query = target ? target.value : '';
        return info.urls[i] + (query ? `?${query}` : '');
    }

    _idmPhoneRender() {
        const info = this._idmPhoneInfo;
        const qr = document.getElementById('idm-phone-qr');
        const url = document.getElementById('idm-phone-url');
        const lead = document.getElementById('idm-phone-lead');
        const pick = document.getElementById('idm-phone-pick');
        const sel = document.getElementById('idm-phone-address');
        const note = document.getElementById('idm-phone-note');
        const copy = document.getElementById('idm-phone-copy');
        if (!qr || !url) return;
        const ip = this._idmPhonePicked(info);
        const link = ip ? this._idmPhoneUrl(info, ip) : '';
        let why = '';
        if (!info) {
            why = _t('The address could not be read. Close this and try again.');
        } else if (!info.reachable && info.why === 'local-only') {
            why = _t("Phones can't reach the app yet: it is set to this computer only. In the launcher, set Network interface to All Interfaces, restart the app, then open this again.");
        } else if (!info.reachable) {
            why = _t('This computer has no network address a phone can reach. Join the network the phones are on (Wi-Fi or a cable), then open this again.');
        } else if (info.addresses.length > 1) {
            why = _t("This computer is on more than one network. If the phone can't open the page, pick another network above.");
        }
        qr.hidden = !link;
        qr.innerHTML = link ? qrSvg(link, _t('QR code for {address}', { address: link })) : '';
        qr.dataset.url = link;
        url.textContent = link;
        url.hidden = !link;
        if (lead) lead.hidden = !link;
        if (copy) copy.disabled = !link;
        const many = !!(info && info.addresses && info.addresses.length > 1);
        if (pick) pick.hidden = !many;
        if (sel) {
            const opts = many ? info.addresses : [];
            if (sel.options.length !== opts.length || opts.some((a, i) => sel.options[i].value !== a)) {
                sel.innerHTML = '';
                opts.forEach(a => {
                    const o = document.createElement('option');
                    o.value = a;
                    o.textContent = a;
                    sel.appendChild(o);
                });
            }
            if (ip && many) sel.value = ip;
        }
        if (note) {
            note.textContent = why;
            note.hidden = !why;
        }
    }

    async _idmPhoneCopy() {
        const url = document.getElementById('idm-phone-url');
        const text = url ? url.textContent : '';
        if (!text) return;
        let ok = false;
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
                ok = true;
            }
        } catch (_) { ok = false; }
        if (!ok && url) {
            // the address is selected instead, for Ctrl+C
            const range = document.createRange();
            range.selectNodeContents(url);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
        }
        this._toast(ok ? _t('Address copied.') : _t('Press Ctrl+C (Cmd+C on a Mac) to copy the address.'));
    }
}

for (const k of Object.getOwnPropertyNames(_IdmPhone.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_IdmPhone.prototype, k));
    }
}
