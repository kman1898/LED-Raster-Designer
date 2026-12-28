// app-screen-png: Export PNG of this screen. Right-click a screen on any tab
// and save a picture of that screen alone, at its own pixel size: a screen
// of 1152 x 1536 pixels is a file of 1152 x 1536 (2026-12-23).
//
// The picture is the canvas renderer's own drawing of the tab that is open
// (Pixel Map, Cabinet ID, Show Look, Data, Power or Header/Footer; the Pixel
// Map from the tabs that draw no wall of their own), painted off screen at
// 1:1 with one screen of the show in it (canvas.js soloScreen). Every other
// screen is still planned, so its ports and circuits keep the numbers they
// have on the tab, and none of them is painted. Nothing of the show, the
// view or the undo history changes.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

// The tabs whose own drawing the file is; any other saves the Pixel Map.
const OWN_DRAWING = ['pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'power', 'rigging'];

// The room a Header/Footer picture is first drawn with round the screen, in
// pixels: over and under it a bar at its tallest (96) with its gap and two
// rows of bend angles past it, and beside it half an angle's tag. The file
// is then cut down to what was drawn (_screenPngTrim).
const BAR_ROOM = 280;
const TAG_ROOM = 180;

// Why a picture was not made, in words for the person.
// `say`: what to tell the person, in the language in force; the log's
// message is its English.
class ScreenPngError extends Error {
    constructor(say) {
        super(lrdI18n.english(say));
        this.say = say;
    }
}

class _ScreenPng {
    // The screen a right-click landed on, or null: on the canvas the screen
    // there (under any image or text on it), in the 3D view the one the
    // pointer is on, in the Screens list the row's own.
    screenUnderPointer(x, y) {
        const isScreen = (l) => (l && (l.type || 'screen') === 'screen' ? l : null);
        const byId = (id) => isScreen(((this.project && this.project.layers) || [])
            .find(l => String(l.id) === String(id)));
        const under = document.elementFromPoint(x, y);
        if (!under || !under.closest) return null;
        const row = under.closest('#layers-list .layer-item');
        if (row) return byId(row.dataset.layerId);
        const r = window.canvasRenderer;
        if (r && under === r.canvas) {
            const rect = r.canvas.getBoundingClientRect();
            const worldY = ((y - rect.top) - r.panY) / r.zoom;
            const worldX = r._unmirrorWorldX(((x - rect.left) - r.panX) / r.zoom, worldY);
            return isScreen(r.getLayerAt(worldX, worldY, true));
        }
        if (under.closest('#s3d-view') && typeof this._s3dPick === 'function') {
            const hit = this._s3dPick(x, y);
            return hit ? byId(hit.layerId) : null;
        }
        return null;
    }

    // The right-click menu's item: { layer, title }, or null where the
    // pointer is on no screen.
    _prepareScreenPngMenu(x, y) {
        const layer = this.screenUnderPointer(x, y);
        return layer ? { layer, title: this.screenPngTitle(layer) } : null;
    }

    // What the item says when hovered: the screen, and the file's size.
    screenPngTitle(layer) {
        const b = window.canvasRenderer.getLayerBounds(layer);
        const v = { name: layer.name || _t('this screen'), width: Math.round(b.width), height: Math.round(b.height) };
        return window.canvasRenderer.viewMode === 'rigging'
            ? _t('Save {name} by itself, {width} × {height} pixels, with room for its bars.', v)
            : _t('Save {name} by itself, {width} × {height} pixels.', v);
    }

    // The tab's own drawing, or the Pixel Map's.
    screenPngView() {
        const mode = window.canvasRenderer && window.canvasRenderer.viewMode;
        return OWN_DRAWING.includes(mode) ? mode : 'pixel-map';
    }

    // "<show> - <screen> - <view>.png", the way the binder of one screen is
    // named, with the view called what the Export window's names call it.
    screenPngFileName(layer, view) {
        const r = window.canvasRenderer;
        const was = r.viewMode;
        let cid;
        try { r.viewMode = view; cid = r._effectiveLayerCanvasId(layer); } finally { r.viewMode = was; }
        const canvas = ((this.project && this.project.canvases) || []).find(c => c && c.id === cid) || null;
        const suffix = this.getExportSuffixForView(view, this.savedExportSuffixes(), this.getExportViewNames(), canvas);
        const show = (this.project && this.project.name) || 'Untitled Project';
        return this.sanitizeFilename(`${show} - ${layer.name || `Screen ${layer.id}`} - ${suffix}`) + '.png';
    }

    // The menu item's click.
    async exportScreenPng(layer) {
        if (typeof this._standInHoldsFiles === 'function' && this._standInHoldsFiles('export-screen-png')) return null;
        if (!layer || (layer.type || 'screen') !== 'screen') return null;
        const view = this.screenPngView();
        const name = layer.name || _t('this screen');
        let drawn;
        try {
            drawn = this.renderScreenPng(layer, view);
        } catch (err) {
            sendClientLog('export_screen_png_failed', { layerId: layer.id, view, message: String((err && err.message) || err) },
                { area: 'export' });
            this._toast(err instanceof ScreenPngError ? err.say()
                : _t('The picture of {name} could not be made. Nothing was saved.', { name }), true, 7000);
            return null;
        }
        const filename = this.screenPngFileName(layer, view);
        const saved = await this.saveBlobWithPicker(drawn.blob, filename, 'image/png');
        if (!saved.saved && !saved.cancelled) this._toast(_t('The picture of {name} could not be saved.', { name }), true, 7000);
        sendClientLog('export_screen_png', {
            file: filename, layerId: layer.id, view, size: [drawn.width, drawn.height], screen: drawn.screen,
            bytes: drawn.blob.size, ms: drawn.ms, how: saved.how, path: saved.path, saved: saved.saved, cancelled: saved.cancelled,
        }, { area: 'export', msg: `PNG of one screen ${saved.saved ? 'saved' : 'drawn, not saved'}: ${filename}, ${drawn.width}x${drawn.height}` });
        return { ...drawn, filename, saved };
    }

    // The picture: { blob, width, height, screen: [x, y, w, h] (where the
    // screen stands in it: 0, 0 but for a Header/Footer's bars), ms }.
    // Throws a ScreenPngError with what to tell the person.
    renderScreenPng(layer, view) {
        const t0 = performance.now();
        const r = window.canvasRenderer;
        const proj = this.project;
        const name = layer.name;
        if (!(layer.panels || []).some(p => p && !p.hidden)) {
            throw new ScreenPngError(() => _t('Every cabinet of {name} is blank, so there is no picture to save.',
                { name: name || _t('this screen') }));
        }
        const canvases = Array.isArray(proj.canvases) ? proj.canvases : [];
        const FIELDS = ['canvas', 'ctx', 'exportMode', 'exportTransparentBg', 'viewMode', 'zoom', 'panX', 'panY',
            'renderStages', 'ignoreRasterBounds', 'binderNoBadge', 'boxPowerOnly', 'riggingSolo', 'soloScreen'];
        const saved = FIELDS.map(k => [k, r[k]]);
        const visible = [layer, ...canvases].map(o => [o, o.visible]);
        const active = proj.active_canvas_id;
        const force = this._nameDisplayForce;
        let out, at, w, h;
        try {
            r.viewMode = view;
            // (a hidden screen, picked in the Screens list, as it would draw)
            layer.visible = true;
            const cid = r._effectiveLayerCanvasId(layer);
            const canvas = canvases.find(c => c && c.id === cid) || null;
            if (canvas) {
                canvases.forEach(c => { c.visible = c === canvas; });
                proj.active_canvas_id = canvas.id;
            }
            // A screen in a group carries its own name, not a slice of the
            // group's headline.
            this._nameDisplayForce = { [view]: 'screens' };
            r.exportMode = true;
            r.exportTransparentBg = true;
            r.renderStages = null;
            r.ignoreRasterBounds = true;
            r.binderNoBadge = true;
            r.boxPowerOnly = new Set([layer.id]);
            r.riggingSolo = view === 'rigging';
            r.soloScreen = null;
            const b = r.getLayerBoundsInActiveView(layer);
            r.soloScreen = this._screenPngSolo(layer);

            w = Math.round(b.width);
            h = Math.round(b.height);
            const room = view === 'rigging' ? this._screenPngBarRoom(layer) : { x: 0, y: 0 };
            at = { x: room.x, y: room.y };
            out = document.createElement('canvas');
            r.canvas = out;
            r.ctx = this._screenPngContext(out, w + 2 * room.x, h + 2 * room.y, name);
            const ws = r._canvasWorkspace(canvas);
            // Seen from the back the canvas is mirrored about its own width.
            const mirror = canvas && r._isCanvasMirrored(canvas)
                ? ((r.isShowLookView() && canvas.show_raster_width) || canvas.raster_width || 0) : null;
            r.zoom = 1;
            r.panX = room.x - ws.wx - (mirror === null ? b.x : mirror - b.x - b.width);
            r.panY = room.y - ws.wy - b.y;
            r.render();
        } finally {
            saved.forEach(([k, v]) => { r[k] = v; });
            visible.forEach(([o, v]) => { o.visible = v; });
            proj.active_canvas_id = active;
            this._nameDisplayForce = force;
            // The tab as it was: its own pass sets what the mouse reads.
            r.render();
        }
        if (view === 'rigging') ({ out, at } = this._screenPngTrim(out, at, w, h, name));
        const url = out.toDataURL('image/png');
        if (!url.startsWith('data:image/png')) throw this._screenPngTooLarge(name, out.width, out.height);
        return { blob: this.dataUrlToBlob(url), width: out.width, height: out.height, screen: [at.x, at.y, w, h],
                 ms: Math.round(performance.now() - t0) };
    }

    // The renderer's soloScreen for this screen on the view it is set to:
    // its turn there, taken back out of the picture, its group's other
    // screens with where they stand once the wall is turned back with it,
    // and the corner figures it has on the tab.
    _screenPngSolo(layer) {
        const r = window.canvasRenderer;
        const turn = r._layerRotationDeg(layer);
        const peers = new Set(r._groupDrawnMembers(layer).filter(l => l !== layer));
        const offs = new Map();
        let corners = null;
        if (turn) {
            const middle = (l) => { const b = r.getLayerBoundsInActiveView(l); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
            const [cos, sin] = { 90: [0, -1], 180: [-1, 0], 270: [0, 1] }[turn];
            const c = middle(layer);
            for (const l of peers) {
                const m = middle(l), off = r.getLayerRenderOffset(l);
                const x = m.x - c.x, y = m.y - c.y;
                offs.set(l, { dx: off.dx + c.x + x * cos - y * sin - m.x, dy: off.dy + c.y + x * sin + y * cos - m.y });
            }
            corners = r._cornerReadouts(layer, r.getLayerFootprintBounds(layer), r.getLayerRenderOffset(layer)).map(k => k.text);
        }
        return { layer, turn, peers, offs, corners };
    }

    // The room on each side a Header/Footer picture is drawn with: a bar
    // that runs on past the screen's edge, over a neighbor or off a half
    // column, takes its own length more.
    _screenPngBarRoom(layer) {
        const cols = this.riggingColumns(layer);
        let past = 0;
        for (const kind of ['header', 'footer']) {
            for (const b of this.riggingSliceOf(layer, kind)) {
                const [x0, x1] = this.riggingBarSpan(cols, b.start, b.size);
                past = Math.max(past, -x0, x1 - cols.total);
            }
        }
        return { x: Math.ceil(past) + TAG_ROOM, y: BAR_ROOM };
    }

    // A canvas of w x h that holds a picture. Past its limit a browser hands
    // back no context, or one that keeps nothing it is given, so its last
    // pixel is written and read before anything is drawn.
    _screenPngContext(canvas, w, h, name) {
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { alpha: true });
        let holds = false;
        try {
            ctx.fillStyle = '#000000';
            ctx.fillRect(w - 1, h - 1, 1, 1);
            holds = ctx.getImageData(w - 1, h - 1, 1, 1).data[3] === 255;
        } catch (_) { holds = false; }
        if (!holds) throw this._screenPngTooLarge(name, w, h);
        ctx.clearRect(0, 0, w, h);
        return ctx;
    }

    _screenPngTooLarge(name, w, h) {
        return new ScreenPngError(() => _t('The picture of {name}, {width} × {height} pixels, is too large for this browser to make. Nothing was saved.',
            { name: name || _t('this screen'), width: w, height: h }));
    }

    // A Header/Footer picture cut to the screen and what stands past it: its
    // bars and its bend angles, on whichever sides they are.
    _screenPngTrim(canvas, at, w, h, name) {
        const ctx = canvas.getContext('2d');
        let x0 = at.x, y0 = at.y, x1 = at.x + w, y1 = at.y + h;
        const look = (sx, sy, sw, sh) => {
            const d = ctx.getImageData(sx, sy, sw, sh).data;
            for (let i = 3, n = 0; i < d.length; i += 4, n++) {
                if (!d[i]) continue;
                const x = sx + n % sw, y = sy + Math.floor(n / sw);
                if (x < x0) x0 = x;
                if (x >= x1) x1 = x + 1;
                if (y < y0) y0 = y;
                if (y >= y1) y1 = y + 1;
            }
        };
        look(0, 0, canvas.width, at.y);
        look(0, at.y + h, canvas.width, canvas.height - at.y - h);
        look(0, at.y, at.x, h);
        look(at.x + w, at.y, canvas.width - at.x - w, h);
        const out = document.createElement('canvas');
        this._screenPngContext(out, x1 - x0, y1 - y0, name).drawImage(canvas, -x0, -y0);
        return { out, at: { x: at.x - x0, y: at.y - y0 } };
    }
}

for (const k of Object.getOwnPropertyNames(_ScreenPng.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_ScreenPng.prototype, k));
    }
}
