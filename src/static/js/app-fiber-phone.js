// app-fiber-phone: the way from the computer to the fiber patch page on a
// phone (routes_fiber_phone.py, fiber-phone.js). "Patch on a phone" opens the
// phone dialog (app-idm-phone.js) with a QR code that goes straight to one
// fiber cable, so whoever scans it at either end only has to say which end.
import { LEDRasterApp } from './app-core.js';

class _FiberPhone {
    // The dialog for `cables`, a cable's id or a list of them: the code goes
    // to the first, and where there are more a picker names the rest. With
    // none it opens the page at its list of fibers.
    openFiberPhoneDialog(cables = []) {
        const list = [].concat(cables).map(id => this.getFiberCable(id)).filter(Boolean);
        return this.openIdmPhoneDialog({
            address: '/api/fiber-phone/address', title: _t('Patch on a phone'), log: 'fiber_phone_dialog',
            pick: {
                label: _t('Fiber'),
                tooltip: _t('Fiber, The fiber cable the code opens. The phone can switch to any other.'),
                options: list.map(c => ({
                    query: `cable=${encodeURIComponent(c.id)}`,
                    text: c.name || this.fiberCableTypeText(c),
                })),
            },
        });
    }

    // The button, on the end of `head`, for the fiber cables `boxes` are on:
    // each link's own cable, then the ones before its barrels, from the
    // processor. None where no link is on one: copper and a Cat snake have
    // no strands to patch.
    fiberPhoneButton(head, boxes) {
        const ids = [];
        const add = (cable) => {
            if (cable && !this.fiberCableIsSnake(cable) && !ids.includes(cable.id)) ids.push(cable.id);
        };
        const index = this.fiberLegIndex();
        boxes.forEach(box => this.fiberBoxLinks(box).forEach(l => {
            add(l.cable);
            if (l.cable && l.link) {
                this.fiberRunLegs(l.link, index).slice(0, -1).reverse()
                    .forEach(leg => add(this.getFiberCable(leg.cable)));
            }
        }));
        if (!ids.length) return null;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn hw-dock-btn hw-dock-fiber-phone';
        b.textContent = _t('Patch on a phone');
        b.title = _t('Show a QR code. Scan it with a phone to check off each plug at either end and mark bad strands.');
        b.dataset.lrdField = `fiber-phone-${boxes[0].id}`;
        b.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openFiberPhoneDialog(ids);
        });
        head.appendChild(b);
        return b;
    }
}

for (const k of Object.getOwnPropertyNames(_FiberPhone.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_FiberPhone.prototype, k));
    }
}
