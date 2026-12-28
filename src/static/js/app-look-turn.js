// app-look-turn: a screen's Show Look rotation, and the Match Show Look checkbox
// on the Cabinet ID and IDM Locator tabs (owner, 2026-12-05: "maybe the
// pixel map is rotated but maybe the show output is not. And all cabling is
// normal"; the checkbox: "Toggle like match Show look or pixel map").
//
// A screen has two turns (canvas.js TWO TURNS): its Pixel Map rotation
// (layer.rotation, Screen Info on the Pixel Map tab, the processor's turn)
// and its Show Look rotation (layer.showRotation, how it hangs). The Show
// Look tab's Rotation (#show-rotation, under Show Offset Y) sets the second:
// 0, 90, 180 or 270, or Same as Pixel Map (null, and every older show's
// screen), which follows the Pixel Map rotation through later changes, as
// the Show Look position follows the Pixel Map position until it is set
// on its own. It edits every selected screen, one undo step; a locked
// screen keeps its turn and says why (applyToSelectedLayers).
//
// Show Look, Data, Power, Header/Footer and their exports and binder sheets
// draw a screen as it hangs; the Pixel Map and 3D its Pixel Map rotation.
// Cabinet ID and the IDM Locator draw either: their Match Show Look checkbox
// (#cabinet-match-show-look, #idm-match-show-look), off (the default) for
// the Pixel Map look, is there only while some screen's two turns differ,
// one choice per tab saved with the show and never an undo step. Checked
// lays the screens out the way Show Look does, places and turns (canvas.js
// isShowLookView). Stored as a look, 'hung' when checked and 'pixel' or
// nothing when not (project.cabinetIdLook through
// /api/project/cabinet-id-look; the IDM Locator's in its field,
// project.idmField.look, so the phone page and the swap list follow it).
// The IDM Locator's Output to Display always uses the Pixel Map look, and
// the tab says so while the checkbox is on and an output is open
// (#idm-look-note).
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

function isScreen(layer) {
    return !!layer && (layer.type || 'screen') === 'screen';
}

class _LookTurn {
    _wireLookTurn() {
        const field = document.getElementById('show-rotation');
        if (field) {
            field.addEventListener('change', () => {
                const v = field.value === '' ? null : (parseInt(field.value, 10) || 0);
                this.setShowRotation(v);
            });
        }
        // Match Show Look: checked, the Show Look's places and turns
        document.querySelectorAll('input[data-look-view]').forEach(box => {
            box.addEventListener('change', () => {
                const look = box.checked ? 'hung' : 'pixel';
                if (box.getAttribute('data-look-view') === 'idm') this.setIdmLook(look);
                else this.setCabinetIdLook(look);
            });
        });
    }

    // Every selected screen's Show Look rotation: 0/90/180/270, or null to
    // follow its Pixel Map rotation. One undo step.
    setShowRotation(value) {
        const v = (value === null || value === undefined || value === '') ? null
            : (window.CanvasRenderer ? window.CanvasRenderer.quarterTurn(value) : (Number(value) || 0));
        const screens = (typeof this.getSelectedLayers === 'function' ? this.getSelectedLayers() : []).filter(isScreen);
        if (!screens.length) return;
        this.applyToSelectedLayers(layer => {
            if (isScreen(layer)) layer.showRotation = v;
        });
        sendClientLog('show_rotation_set', {
            value: v, layers: screens.map(l => ({ id: l.id, name: l.name || '', rotation: Number(l.rotation) || 0 })),
        });
        if (window.canvasRenderer) window.canvasRenderer.render();
        // Show Offset X / Y show the turned footprint's top-left, which a
        // turn moves.
        if (typeof this.loadLayerToInputs === 'function') this.loadLayerToInputs();
        this.updateLayers(this.getSettingsLayers(), true, 'Show Look Rotation');
    }

    // The Show Look tab's Rotation field for the selection: the first
    // screen's own turn, or Same as Pixel Map (with that turn named).
    _lookTurnSyncField(layers, primary) {
        const field = document.getElementById('show-rotation');
        if (!field) return;
        const r = window.canvasRenderer;
        const screens = (layers || []).filter(isScreen);
        const first = screens[0] || (isScreen(primary) ? primary : null);
        const follow = field.querySelector('option[value=""]');
        if (follow) {
            const deg = first && r ? r.pixelMapTurnDeg(first) : 0;
            follow.textContent = _t('Same as Pixel Map ({angle})', { angle: `${deg}°` });
        }
        if (!first) return;
        const own = first.showRotation;
        field.value = (own === null || own === undefined) ? ''
            : String(window.CanvasRenderer ? window.CanvasRenderer.quarterTurn(own) : own);
    }

    // The Cabinet ID tab's checkbox: 'hung' or 'pixel', saved with the show,
    // never an undo step (onto the project and every history entry, so an
    // undo or redo never brings the other back).
    setCabinetIdLook(look) {
        const next = look === 'hung' ? 'hung' : 'pixel';
        if (!this.project) return;
        const now = this.project.cabinetIdLook === 'hung' ? 'hung' : 'pixel';
        if (now !== next) {
            this.project.cabinetIdLook = next;
            (Array.isArray(this.history) ? this.history : []).forEach(entry => {
                if (entry && entry.project && typeof entry.project === 'object') entry.project.cabinetIdLook = next;
            });
            sendClientLog('cabinet_id_look', { look: next });
            fetch('/api/project/cabinet-id-look', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ look: next }),
            }).catch(() => {});
        }
        this._lookTurnKey = null;
        if (window.canvasRenderer) window.canvasRenderer.render();
        this._lookTurnOnRender();
    }

    // The IDM Locator's checkbox, held in its field (app-idm-locator.js).
    setIdmLook(look) {
        const next = look === 'hung' ? 'hung' : 'pixel';
        if (typeof this._idmSetField === 'function') this._idmSetField({ look: next });
        this._lookTurnKey = null;
        this._lookTurnOnRender();
    }

    // After every redraw (canvas.js render): each checkbox shows only while a
    // screen's two turns differ, checked on the tab's choice. Touches the
    // page only when that changed.
    _lookTurnOnRender() {
        const r = window.canvasRenderer;
        if (!r || typeof r.anyLookTurnDiffers !== 'function') return;
        const differs = r.anyLookTurnDiffers(this.project);
        const p = this.project || {};
        const cab = p.cabinetIdLook === 'hung' ? 'hung' : 'pixel';
        const idm = (p.idmField && p.idmField.look === 'hung') ? 'hung' : 'pixel';
        // an IDM Locator output open: it stays on the Pixel Map look
        const outs = Array.isArray(this._outputDisplayWindows) ? this._outputDisplayWindows : [];
        const idmOut = outs.some(e => e && e.view === 'idm'
            && (typeof this._outputDisplayLive === 'function' ? this._outputDisplayLive(e) : true));
        const key = `${differs}|${cab}|${idm}|${idmOut}`;
        if (key === this._lookTurnKey) return;
        this._lookTurnKey = key;
        const rows = { 'cabinet-id': 'cabinet-look-row', idm: 'idm-look-row' };
        Object.values(rows).forEach(id => {
            const row = document.getElementById(id);
            if (row) row.hidden = !differs;
        });
        const note = document.getElementById('idm-look-note');
        if (note) note.hidden = !(differs && idm === 'hung' && idmOut);
        document.querySelectorAll('input[data-look-view]').forEach(box => {
            box.checked = (box.getAttribute('data-look-view') === 'idm' ? idm : cab) === 'hung';
        });
    }
}

for (const k of Object.getOwnPropertyNames(_LookTurn.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_LookTurn.prototype, k));
    }
}
