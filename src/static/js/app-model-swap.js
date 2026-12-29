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
// processor of its kind; a model that may not be picked here is grayed
// with why in a few words ("NovaStar (Legacy) screens on it", "40G box,
// this card is 10G", "SL is locked. Unlock it to change it.").
//
// The boxes after a changed one follow it: they close up behind a box that
// takes fewer OPTs and make room for one that takes more, with everything
// on them, and the note says so ("P2 moved to OPT 2 with its screens.").
//
// A pick is one PUT and one undo step. The swap always goes through: the
// record keeps its id, name, screens, links, cables, pairings and IP, and
// what the new model cannot hold is unplugged - the reply's note says what
// ("Swapped SRO A to XD. Ports 11 and 12 were unplugged: SL OUTBOARD ports
// 8 and 9. Place them again."), shown long enough to read. Undo puts the
// old model and everything unplugged back.
//
// Over a limit (owner, 2026-12-02): where the new model would be past its
// canvas or a box past its link, the pick asks first, Allow or Cancel
// (_modelSwapPick).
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
        cap.textContent = _t('MODEL');
        cap.title = cvt
            ? _t('Change this box to another model. Its name, ports, links and '
              + 'cables stay; what the new model cannot take is unplugged. '
              + 'The boxes after it close up or make room.')
            : _t('Change this processor to another model. Its name, screens, '
              + 'boxes, links and IP stay; what the new model cannot take '
              + 'is unplugged.');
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
            this._modelSwapPick(select, url, id, current, {
                action: cvt ? 'Change Box Model' : 'Change Processor Model',
                item: cvt ? (cvt.displayTitle || cvt.name || cvt.deviceName)
                    : (proc.name || proc.deviceName),
                from: cvt ? cvt.deviceName : proc.deviceName,
            });
        });
        return row;
    }

    // A pick: asked about first (owner, 2026-12-02: "warn first then have
    // to click allow or cancel"). The server says what the new model would
    // be past - its canvas, a box's link - off the screens measured the
    // way a placement sends them (model_swap.over_limits). Nothing over:
    // the swap goes at once. Something over: "This model is over its
    // limits", one line per problem, Allow (the swap as always) or Cancel
    // (nothing changes, the list shows the model it has). A check that
    // cannot be read leaves the PUT to say what it always said.
    async _modelSwapPick(select, url, deviceId, current, info) {
        let over = [], said = [];
        let to = deviceId;
        try {
            const screens = typeof this._assignmentScreens === 'function'
                ? this._assignmentScreens({ limits: true }) : [];
            const r = await fetch(`${url}/check`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ deviceId, screens }),
            });
            const data = await r.json();
            if (r.ok && data) {
                if (Array.isArray(data.over)) over = data.over;
                said = _tErrors(data, 'over');
                if (data.to) to = data.to;
            }
        } catch (err) {
            sendClientLog('model_swap_check_failed', { url, error: String(err) });
        }
        if (over.length) {
            const yes = await this.appConfirm(
                `${said.join('\n')}\n\n`
                + _t('Allow to swap it anyway, or Cancel to keep the {model}.', { model: info.from }), {
                    id: 'model-swap-limits-modal',
                    title: _t('This model is over its limits'),
                    okLabel: _t('Allow'),
                    cancelLabel: _t('Cancel'),
                });
            const choice = yes ? 'allowed' : 'cancelled';
            sendClientLog('model_swap_warned', {
                item: info.item, from: info.from, to, over, choice,
            }, {
                area: 'data',
                msg: `model swap warned: ${info.item} ${info.from} to ${to}: `
                    + `${over.join(' ')}, ${choice}`,
            });
            if (!yes) {
                select.value = current;
                return;
            }
        }
        return this._processorRequest(url, 'PUT', { deviceId }, info.action);
    }

    // Grouped by maker, as every device picker is; the current model
    // selected, a grayed one reading "XD-T · Needs 2 OPTs, 1 free".
    _fillModelSelect(select, models, current) {
        select.innerHTML = '';
        const vendors = [];
        models.forEach(m => { if (!vendors.includes(m.vendor)) vendors.push(m.vendor); });
        vendors.forEach(vendor => {
            const group = document.createElement('optgroup');
            group.label = vendor || _t('Other');
            models.filter(m => m.vendor === vendor).forEach(m => {
                const opt = document.createElement('option');
                opt.value = m.id;
                const reason = _tError(m, '', 'reason');
                opt.textContent = reason ? `${m.name} · ${reason}` : m.name;
                if (reason) {
                    opt.disabled = true;
                    opt.title = _tError(m, reason, 'detail');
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
