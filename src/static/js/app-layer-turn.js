// app-layer-turn: Rotation for image and text layers (owner, 2026-12-05).
// A logo or a text label turns by ANY angle about its own center, the way
// a screen turns but not held to quarter turns. The angle is the layer's
// `layerAngle`, in degrees clockwise on the page, 0 up to 360 (a typed
// -30 is 330, 400 is 40). Missing is 0, so an older show opens unturned.
//
// The fields: Rotation (deg) under the image's Opacity on the Pixel Map
// tab (#image-rotation) and under the text label's Width and Height
// (#text-layer-rotation, on every tab), each with four quick buttons
// (0, 90, 180, 270) under it. Both edit every selected image and text
// layer: typing shows the turn live, Enter or leaving the field (or a
// quick button) commits it, one undo step. A locked layer keeps its angle
// and says why (the edit funnel, applyToSelectedLayers).
//
// What draws it: canvas-images.js (_layerTurnDeg and the turn in
// renderImageLayer / renderTextLayer), so every view, export and the
// binder turn it alike; the selection outline, the hit test, the snapping
// and the marquee read the turned shape there and in canvas.js.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

const TURN_FIELDS = ['image-rotation', 'text-layer-rotation'];

// A typed angle as the layer keeps it: a tenth of a degree, 0 <= a < 360.
// null for anything that is not a number (a field emptied, or a lone "-"
// on the way to "-30").
export function normalizeLayerAngle(value) {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    if (text === '') return null;
    const n = Number(text);
    if (!Number.isFinite(n)) return null;
    let a = Math.round((((n % 360) + 360) % 360) * 10) / 10;
    if (a >= 360) a = 0;
    return a === 0 ? 0 : a;   // never -0
}

function isTurnable(layer) {
    const type = (layer && layer.type) || 'screen';
    return type === 'image' || type === 'text';
}

function angleOf(layer) {
    const a = normalizeLayerAngle(layer && layer.layerAngle);
    return a === null ? 0 : a;
}

class _LayerTurn {
    // The selected layers the Rotation fields turn.
    _layerTurnTargets() {
        const layers = typeof this.getSelectedLayers === 'function' ? this.getSelectedLayers() : [];
        return layers.filter(isTurnable);
    }

    _wireLayerTurn() {
        TURN_FIELDS.forEach(id => {
            const field = document.getElementById(id);
            if (!field) return;
            // Live: the layers turn as the angle is typed or stepped. No
            // write to the server and no undo step until the commit.
            let live = false;
            field.addEventListener('input', () => {
                const a = normalizeLayerAngle(field.value);
                if (a === null) return;
                live = true;
                this._applyLayerTurn(a, false);
            });
            const commit = () => {
                live = false;
                const a = normalizeLayerAngle(field.value);
                if (a === null) {
                    // Emptied: the field shows the angle again, nothing changes.
                    this._syncLayerTurnFields();
                    return;
                }
                this._applyLayerTurn(a, true);
            };
            field.addEventListener('change', commit);
            // A typed angle the field already showed fires no `change`, yet
            // its `input` turned the layers live: leaving the field commits
            // it all the same, so the page never holds a turn the server
            // and the history do not.
            field.addEventListener('blur', () => { if (live) commit(); });
            const quick = document.querySelector(`[data-layer-turn-for="${id}"]`);
            if (!quick) return;
            quick.querySelectorAll('[data-layer-turn]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const a = normalizeLayerAngle(btn.getAttribute('data-layer-turn'));
                    if (a !== null) this._applyLayerTurn(a, true);
                });
            });
        });
    }

    // Turn every selected image and text layer to `angle`. `commit` sends
    // them to the server and takes ONE undo step (a step that changed
    // nothing is dropped by the history itself); live, it only redraws.
    _applyLayerTurn(angle, commit) {
        const targets = this._layerTurnTargets();
        if (targets.length === 0) return;
        // The edit funnel: a locked layer is put back as it was and named
        // in the one error (locked-screen rule).
        this.applyToSelectedLayers(l => {
            if (isTurnable(l)) l.layerAngle = angle;
        }, { everyType: true });
        if (window.canvasRenderer) window.canvasRenderer.render();
        if (!commit) return;
        const turned = targets.filter(l => !(this._layerLocked && this._layerLocked(l)));
        if (turned.length) {
            this.updateLayers(turned);
            this.saveState('Rotate Layer');
            sendClientLog('layer_rotation_set', {
                angle,
                layers: turned.map(l => ({ id: l.id, type: l.type, angle: angleOf(l) })),
            });
        }
        // A committed angle is shown as kept (a typed -30 reads 330), even
        // in the field still being typed in.
        this._syncLayerTurnFields(true);
    }

    // Show the selection's angle in both fields and light the quick button
    // that matches it. A selection at different angles shows a blank field.
    // A field being typed in is left alone unless `force` (a commit).
    _syncLayerTurnFields(force = false) {
        const targets = this._layerTurnTargets();
        const angles = [...new Set(targets.map(angleOf))];
        const one = angles.length === 1 ? angles[0] : null;
        TURN_FIELDS.forEach(id => {
            const field = document.getElementById(id);
            if (!field) return;
            if (force || document.activeElement !== field) {
                field.value = one === null ? '' : String(one);
                field.placeholder = targets.length > 1 && one === null ? '-' : '';
            }
            const quick = document.querySelector(`[data-layer-turn-for="${id}"]`);
            if (!quick) return;
            quick.querySelectorAll('[data-layer-turn]').forEach(btn => {
                btn.classList.toggle('active', one !== null && Number(btn.getAttribute('data-layer-turn')) === one);
            });
        });
    }
}

for (const k of Object.getOwnPropertyNames(_LayerTurn.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_LayerTurn.prototype, k));
    }
}
