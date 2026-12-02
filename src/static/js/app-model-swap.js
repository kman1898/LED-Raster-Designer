// app-model-swap: change a processor's or a breakout box's model in place
// (owner, 2026-12-01: "we should also add the ability to change CVT or
// processor type on any hardware item", "All XD's can swap", "same with
// matching processors etc").
//
// Where it lives: a MODEL row at the top of the processor's ⚙ and of each
// box's ⚙ (app-processors.js _buildProcGearContent / _buildBoxGearContent).
// The select shows the current model. The rest are what the server says
// the record may become (GET .../model, model_swap.candidates): a box gets
// what the + Box list would offer behind its sender, a processor every
// processor of its kind; a model that may not be picked here is greyed
// with why in a few words ("NovaStar (Legacy) screens on it", "40G box,
// this card is 10G", "SL is locked. Unlock it to change it.").
//
// A pick is one PUT and one undo step. The swap always goes through: the
// record keeps its id, name, screens, links, cables, pairings and IP, and
// what the new model cannot hold is unplugged - the reply's note says what
// ("Swapped SRO A to XD. Ports 11 and 12 were unplugged: SL OUTBOARD ports
// 8 and 9. Place them again."), shown long enough to read. Undo puts the
// old model and everything unplugged back.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

class _ModelSwap {
    // The MODEL row for a processor (cvt null) or one of its boxes.
    _buildModelRow(proc, cvt) {
        const row = document.createElement('div');
        row.className = 'hw-pop-model-row';
        row.style.display = 'flex';
        row.style.alignItems = 'center';
        row.style.gap = '6px';
        row.style.margin = '0 0 8px 0';
        const cap = document.createElement('span');
        cap.className = 'hw-pop-red-cap';
        cap.textContent = 'MODEL';
        cap.title = cvt
            ? 'Change this box to another model. Its name, ports, links and '
              + 'cables stay; what the new model cannot take is unplugged.'
            : 'Change this processor to another model. Its name, screens, '
              + 'boxes, links and IP stay; what the new model cannot take '
              + 'is unplugged.';
        row.appendChild(cap);
        const select = document.createElement('select');
        select.style.flex = '1';
        select.style.minWidth = '0';
        select.dataset.lrdField = cvt
            ? `processor-cvt-model-${cvt.id}` : `processor-model-${proc.id}`;
        // The current model stands while the list loads.
        const current = cvt ? cvt.deviceId : proc.deviceId;
        const here = document.createElement('option');
        here.value = current;
        here.textContent = cvt ? cvt.deviceName : proc.deviceName;
        here.selected = true;
        select.appendChild(here);
        select.disabled = true;
        row.appendChild(select);
        const url = cvt ? `/api/processors/${proc.id}/cvts/${cvt.id}/model`
            : `/api/processors/${proc.id}/model`;
        fetch(url)
            .then(r => r.json())
            .then(data => {
                if (!data || !Array.isArray(data.models)) return;
                this._fillModelSelect(select, data.models, current);
                select.disabled = false;
                select.dataset.loaded = '1';
            })
            .catch(err => sendClientLog('model_list_failed',
                                        { url, error: String(err) }));
        select.addEventListener('change', () => {
            const id = select.value;
            if (!id || id === current) return;
            this._processorRequest(url, 'PUT', { deviceId: id },
                cvt ? 'Change Box Model' : 'Change Processor Model');
        });
        return row;
    }

    // Grouped by maker, as every device picker is; the current model
    // selected, a greyed one reading "XD-T · Needs 2 OPTs, 1 free".
    _fillModelSelect(select, models, current) {
        select.innerHTML = '';
        const vendors = [];
        models.forEach(m => { if (!vendors.includes(m.vendor)) vendors.push(m.vendor); });
        vendors.forEach(vendor => {
            const group = document.createElement('optgroup');
            group.label = vendor || 'Other';
            models.filter(m => m.vendor === vendor).forEach(m => {
                const opt = document.createElement('option');
                opt.value = m.id;
                opt.textContent = m.reason ? `${m.name} · ${m.reason}` : m.name;
                if (m.reason) {
                    opt.disabled = true;
                    opt.title = m.detail || m.reason;
                }
                if (m.id === current) opt.selected = true;
                group.appendChild(opt);
            });
            select.appendChild(group);
        });
    }
}

for (const k of Object.getOwnPropertyNames(_ModelSwap.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_ModelSwap.prototype, k));
    }
}
