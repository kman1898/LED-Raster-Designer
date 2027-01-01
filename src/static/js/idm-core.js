// idm-core: the IDM Locator's rules that the computer's tab
// (app-idm-locator.js, app-idm-gamepad.js) and the phone page
// (idm-phone.js) both run, so a step, a screen or canvas jump, a module's
// name, the swap list and a locked screen read the same on every device.
// No imports and nothing of the designer: the phone page loads it with the
// renderer's geometry (canvas.js, canvas-labels.js, canvas-idm.js) and
// nothing else. `r` below is a CanvasRenderer (the designer's, or the
// phone's own, never drawn), `project` the show as the server holds it.

export const MAX_MODULES = 64;
export const DEFAULT_COLOR = '#ff1a1a';
// The field's border styles; white with shaded borders when unset.
export const FIELD_BORDERS = ['shade', 'lines', 'ticks', 'none'];
export const FIELD_DEFAULT = { color: '#ffffff', border: 'shade', moduleIds: false };
// The one color the field never takes (app.IDM_FIELD_NO_BLACK): the Black
// field color went when Swap mode came (owner, 2026-11-24), and a show
// saved with it opens on the default field.
export const FIELD_NO_BLACK = '#000000';
// Swap mode (app.sanitize_idm_swap): off, lit in white, when a show has none.
export const SWAP_DEFAULT = { on: false, color: '#ffffff' };
// The Colors (app.sanitize_idm_field): the three plain color settings,
// and how many saved mark colors a show may keep.
export const COLOUR_KEYS = ['labelColor', 'moduleEdgeColor', 'cabinetEdgeColor'];
export const PRESETS_MAX = 12;
// How the swap list counts a screen's rows (app.IDM_ROWS_FROM), and how
// many screens' picks a show keeps.
export const ROWS_FROM = ['top', 'bottom'];
export const ROWS_FROM_MAX = 2000;
export const ARROWS = {
    ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};
const DIRS = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' };

export function idmCount(value) {
    if (typeof value === 'boolean' || value === null || value === undefined) return 1;
    const n = Number(value);
    if (!Number.isFinite(n)) return 1;
    return Math.max(1, Math.min(MAX_MODULES, Math.trunc(n)));
}

// '#rrggbb' (lower case), or null when `value` is not a color.
export function idmColor(value) {
    if (typeof value !== 'string') return null;
    const text = value.trim();
    let m = /^#?([0-9a-fA-F]{6})$/.exec(text);
    if (m) return '#' + m[1].toLowerCase();
    m = /^#?([0-9a-fA-F]{3})$/.exec(text);
    if (m) return '#' + m[1].split('').map(c => c + c).join('').toLowerCase();
    return null;
}

// "col,row,mx,my" as whole numbers, or null.
export function idmKey(value) {
    const parts = String(value).split(',');
    if (parts.length !== 4) return null;
    const out = [];
    for (const part of parts) {
        const text = part.trim();
        if (!/^\d+$/.test(text)) return null;
        out.push(parseInt(text, 10));
    }
    return out.join(',');
}

// One mark held to its shape (app.sanitize_idm): style 'color' or 'x' and
// a color.
export function idmMarkOf(mark) {
    return {
        style: mark && mark.style === 'x' ? 'x' : 'color',
        color: idmColor(mark && mark.color) || DEFAULT_COLOR,
    };
}

// The shade setting: '#rrggbb', a whole percent 0..100 (half up), or null
// for Auto (app.idm_shade_level).
export function idmShadeLevel(value) {
    if (typeof value === 'number') {
        if (!Number.isFinite(value) || value < 0 || value > 100) return null;
        return Math.floor(value + 0.5);
    }
    return idmColor(value);
}

// The saved mark colors: '#rrggbb' each, no repeats, at most PRESETS_MAX;
// null when not a list (app.idm_mark_presets).
export function idmMarkPresets(value) {
    if (!Array.isArray(value)) return null;
    const out = [];
    for (const item of value) {
        const c = idmColor(item);
        if (c && !out.includes(c)) out.push(c);
        if (out.length >= PRESETS_MAX) break;
    }
    return out;
}

// The Rows from picks held to their shape (app.idm_rows_from):
// {"<screen id>": 'top' | 'bottom'}, or null when not an object.
export function idmRowsFromPicks(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const out = {};
    let n = 0;
    for (const key of Object.keys(value)) {
        const text = String(key).trim();
        if (!/^[0-9]+$/.test(text) || !ROWS_FROM.includes(value[key])) continue;
        out[String(parseInt(text, 10))] = value[key];
        if (++n >= ROWS_FROM_MAX) break;
    }
    return out;
}

// The field block held to its shape (the client's copy of
// app.sanitize_idm_field): the defaults for anything unusable, and a
// Colors key only when it holds something usable (missing = Auto).
export function idmFieldSanitize(value) {
    const v = (value && typeof value === 'object' && !Array.isArray(value)) ? value : {};
    const color = idmColor(v.color);
    const out = {
        color: (color && color !== FIELD_NO_BLACK) ? color : FIELD_DEFAULT.color,
        border: FIELD_BORDERS.includes(v.border) ? v.border : FIELD_DEFAULT.border,
        moduleIds: v.moduleIds === true,
    };
    COLOUR_KEYS.forEach(k => {
        const c = idmColor(v[k]);
        if (c) out[k] = c;
    });
    const shade = idmShadeLevel(v.shade);
    if (shade !== null) out.shade = shade;
    const presets = idmMarkPresets(v.markPresets);
    if (presets) out.markPresets = presets;
    const rows = idmRowsFromPicks(v.rowsFrom);
    if (rows && Object.keys(rows).length) out.rowsFrom = rows;
    // the Match Show Look checkbox: 'hung' (checked) or no key (the Pixel Map look)
    if (v.look === 'hung') out.look = 'hung';
    return out;
}

// Swap mode held to its shape (the client's copy of app.sanitize_idm_swap):
// {on, color, whole}, off and white for anything unusable. While it is on
// the wall is black and only the modules still to swap are lit, in
// `color`; with `whole` (owner, 2026-11-30) every module of every screen
// is lit in it instead, to hold a new module up against its neighbors.
// `whole` is there only when it is true, as the server keeps it.
export function idmSwapOf(value) {
    const v = (value && typeof value === 'object' && !Array.isArray(value)) ? value : {};
    const out = { on: v.on === true, color: idmColor(v.color) || SWAP_DEFAULT.color };
    if (v.whole === true) out.whole = true;
    return out;
}

// The stored highlight held to its shape: {layerId, key} or null.
export function idmHighlightOf(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const id = value.layerId;
    if (typeof id !== 'number' || !Number.isInteger(id)) return null;
    const key = typeof value.key === 'string' ? idmKey(value.key) : null;
    return key ? { layerId: id, key } : null;
}

// JSON with every object's keys in order: two copies of a block compare
// equal however the server or the socket ordered them.
export function idmCanonical(value) {
    const walk = (v) => {
        if (Array.isArray(v)) return v.map(walk);
        if (v && typeof v === 'object') {
            const out = {};
            Object.keys(v).sort().forEach(k => { out[k] = walk(v[k]); });
            return out;
        }
        return v;
    };
    return JSON.stringify(walk(value === undefined ? null : value));
}

function isScreen(layer) {
    return !!layer && (layer.type || 'screen') === 'screen';
}

function layersOf(project) {
    return (project && Array.isArray(project.layers)) ? project.layers : [];
}

export function idmMarkCount(layer) {
    const marks = layer && layer.idm && layer.idm.marks;
    return (marks && typeof marks === 'object') ? Object.keys(marks).length : 0;
}

// How many modules of a screen are on its Swapped list.
export function idmSwappedCount(layer) {
    const swapped = layer && layer.idm && layer.idm.swapped;
    return (swapped && typeof swapped === 'object' && !Array.isArray(swapped)) ? Object.keys(swapped).length : 0;
}

// The highest order number a Swapped entry keeps (app.IDM_SWAPPED_N_MAX).
export const SWAPPED_N_MAX = 2147483647;

// One Swapped entry held to its shape (app.sanitize_idm): the mark's style
// and color and its order number `n`, a whole number from 1.
export function idmSwappedOf(entry) {
    const n = entry && entry.n;
    return {
        ...idmMarkOf(entry),
        n: (typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= SWAPPED_N_MAX) ? n : 1,
    };
}

// ── where the highlight is, and where it goes ─────────────────────────────

// The canvas a screen stands on in this view ('' for a show with none).
export function idmCanvasIdOf(r, layer) {
    if (!r || !layer || typeof r._effectiveLayerCanvasId !== 'function') return '';
    return r._effectiveLayerCanvasId(layer) || '';
}

// The module a highlight names: {layer, panel, cell, key}, or null when
// its screen, cabinet or module is not there.
export function idmTargetOf(r, project, hl) {
    if (!hl || !r || !project) return null;
    const layer = layersOf(project).find(l => l && l.id === hl.layerId);
    if (!isScreen(layer)) return null;
    const parts = String(hl.key).split(',').map(n => parseInt(n, 10));
    if (parts.length !== 4 || parts.some(n => !Number.isFinite(n))) return null;
    const panel = (layer.panels || []).find(p => p && (p.col || 0) === parts[0] && (p.row || 0) === parts[1]);
    if (!panel) return null;
    const counts = r.idmCounts(layer);
    const cell = r.idmModuleCells(layer, panel, counts.x, counts.y, r._idmVisibleLookup(layer))
        .find(c => c.mx === parts[2] && c.my === parts[3]);
    if (!cell) return null;
    return { layer, panel, cell, key: hl.key };
}

// One step from module `t` (an idmTargetOf answer) in `dir` ('left',
// 'right', 'up', 'down' or an Arrow key name), or with `cabinet` one whole
// cabinet. The step is taken on the wall as drawn (a turned screen steps
// the way it looks), carries on across cabinet edges and onto the next
// screen in that row of the SAME canvas, and stops at the last module:
// {layerId, key}, or null when there is nowhere to go.
export function idmStepFrom(r, t, dir, cabinet = false) {
    const vec = ARROWS[DIRS[dir] || dir];
    if (!vec || !t || !r) return null;
    const canvasId = r._effectiveLayerCanvasId(t.layer);
    const all = r.idmModuleRects(l => r._effectiveLayerCanvasId(l) === canvasId);
    const cur = r.idmModuleWorldRect(t.layer, t.panel, t.cell);
    const cx = cur.x + cur.w / 2, cy = cur.y + cur.h / 2;
    const [dx, dy] = vec;
    const eps = 0.5;
    let pick = null;
    if (!cabinet) {
        let best = Infinity;
        for (const m of all) {
            if (m.layer === t.layer && m.key === t.key) continue;
            let gap;
            if (dx) {
                if (!(m.y - eps <= cy && cy < m.y + m.h - eps)) continue;
                gap = dx > 0 ? m.x - (cur.x + cur.w) : cur.x - (m.x + m.w);
            } else {
                if (!(m.x - eps <= cx && cx < m.x + m.w - eps)) continue;
                gap = dy > 0 ? m.y - (cur.y + cur.h) : cur.y - (m.y + m.h);
            }
            if (gap < -eps) continue;
            // the nearest; on a tie the current screen's own module
            const score = gap + (m.layer === t.layer ? 0 : 0.25);
            if (score < best) { best = score; pick = m; }
        }
    } else {
        // A whole cabinet on: the point one cabinet along, as the cabinet
        // stands on the wall (a quarter turn swaps its sides). A blanked
        // cabinet is stepped over; past the last one, stop.
        const swap = r._layerDrawFrame(t.layer).swap;
        const cw = Math.round(Number(t.layer.cabinet_width) || 0);
        const ch = Math.round(Number(t.layer.cabinet_height) || 0);
        const ext = dx ? (swap ? ch : cw) : (swap ? cw : ch);
        if (ext > 0 && all.length) {
            const minX = Math.min(...all.map(m => m.x)), maxX = Math.max(...all.map(m => m.x + m.w));
            const minY = Math.min(...all.map(m => m.y)), maxY = Math.max(...all.map(m => m.y + m.h));
            for (let n = 1; n <= 512 && !pick; n++) {
                const px = cx + dx * ext * n, py = cy + dy * ext * n;
                if (px < minX || px > maxX || py < minY || py > maxY) break;
                const inside = all.filter(m => px >= m.x && px < m.x + m.w && py >= m.y && py < m.y + m.h);
                pick = inside.find(m => m.layer === t.layer) || inside[inside.length - 1] || null;
            }
        }
    }
    return pick ? { layerId: pick.layer.id, key: pick.key } : null;
}

// The top-left module (as drawn) of a list of module rectangles.
function topLeft(list) {
    return list.reduce((a, m) => ((m.y < a.y - 0.5 || (Math.abs(m.y - a.y) <= 0.5 && m.x < a.x)) ? m : a));
}

// Where a highlight starts: the first module (top-left as drawn) of
// `layer`, else of the topmost-leftmost screen - kept to `canvasId` when
// one is given (null: any canvas). {layerId, key} or null.
export function idmStartModule(r, { layer = null, canvasId = null } = {}) {
    if (!r || typeof r.idmModuleRects !== 'function') return null;
    const onCanvas = (l) => canvasId === null || canvasId === undefined || idmCanvasIdOf(r, l) === canvasId;
    let mods = isScreen(layer) && onCanvas(layer) ? r.idmModuleRects(l => l === layer) : [];
    if (!mods.length) mods = r.idmModuleRects(onCanvas);
    if (!mods.length) return null;
    const first = topLeft(mods);
    const start = topLeft(mods.filter(m => m.layer === first.layer));
    return { layerId: start.layer.id, key: start.key };
}

// The first module of the next screen after the highlighted one, in the
// Screens order, round to the first after the last - only screens on
// `canvasId` when one is given. {layerId, key} or null.
export function idmNextScreenFrom(r, hl, canvasId = null) {
    if (!r || typeof r.idmModuleRects !== 'function') return null;
    const keep = (canvasId === null || canvasId === undefined) ? undefined : (l => idmCanvasIdOf(r, l) === canvasId);
    const mods = r.idmModuleRects(keep);
    if (!mods.length) return null;
    const order = [];
    mods.forEach(m => { if (!order.includes(m.layer)) order.push(m.layer); });
    const at = hl ? order.findIndex(l => l.id === hl.layerId) : -1;
    const next = order[(at + 1) % order.length];
    const first = topLeft(mods.filter(m => m.layer === next));
    return { layerId: next.id, key: first.key };
}

// The canvases that have a module to highlight, in the show's order:
// [{id, name}]. A show with no canvases is one, id ''.
export function idmCanvasList(r, project) {
    if (!r || typeof r.idmModuleRects !== 'function') return [];
    const mods = r.idmModuleRects();
    const ids = new Set(mods.map(m => idmCanvasIdOf(r, m.layer)));
    const canvases = (project && Array.isArray(project.canvases)) ? project.canvases : [];
    if (!canvases.length) return ids.size ? [{ id: '', name: (project && project.name) || _t('Canvas') }] : [];
    return canvases.filter(c => c && ids.has(c.id || '')).map(c => ({ id: c.id, name: c.name || c.id }));
}

// The canvas the controls are on: the highlight's; with none, the one
// last used here (`remembered`), else the show's active canvas, else the
// first with modules. null when no canvas has one.
export function idmActiveCanvas(r, project, hl, remembered = null) {
    const list = idmCanvasList(r, project);
    if (!list.length) return null;
    const t = idmTargetOf(r, project, hl);
    if (t) return idmCanvasIdOf(r, t.layer);
    const has = (id) => id !== null && id !== undefined && list.some(c => c.id === id);
    if (has(remembered)) return remembered;
    const active = project && project.active_canvas_id;
    if (has(active)) return active;
    return list[0].id;
}

// The next canvas with modules after `canvasId`, round to the first, and
// its first module: {canvasId, layerId, key}, or null when there is no
// other canvas.
export function idmNextCanvasFrom(r, project, canvasId) {
    const list = idmCanvasList(r, project);
    if (list.length < 2 && list.some(c => c.id === canvasId)) return null;
    if (!list.length) return null;
    const at = list.findIndex(c => c.id === canvasId);
    const next = list[(at + 1) % list.length];
    const start = idmStartModule(r, { canvasId: next.id });
    return start ? { canvasId: next.id, ...start } : null;
}

// ── names ─────────────────────────────────────────────────────────────────
//
// The swap list names a module by where it is (owner, 2026-11-17): the
// cabinet's column and row within its screen, then the module's place in
// the cabinet in plain words. The Cabinet ID and Module ID follow as a
// hint, as the cabinet is called whichever side it is read from.
//
// Col numbers never flip (owner, 2026-12-02: "Col 1 is col one regardless
// of what side you are on"): Col 1 is the screen's 0,0 column, the left
// column from the front and the right column from behind, and Front or
// Back never changes a Col number. Only the module's words read from
// where the crew stands: from behind, the module that is top left from
// the front is the "Top right module", and past 3 x 3 its module col
// counts from the viewer's left too.
//
// Grouped screens that touch are one screen (owner, 2026-12-03: "if the
// group screens are touching then treat it as one screen; if they are
// not then they are treated like separate screens"). Members whose edges
// meet on Show Look (the renderer's wallPieces) count across each other:
// Col 1 is the first column at the left from the front of them all, and
// the numbers carry on, so two 10-wide screens side by side read Col 1 to
// 10 and Col 11 to 20, the way the binder's group rulers number a wall
// (the renderer's wallBands), and they share one Rows from. Rows count
// within each column's own cabinets (owner, 2026-12-10): a column 3
// cabinets tall beside members 4 tall reads Row 1 to 3, from its own top
// or bottom cabinet. A member standing apart counts from its own 0,0 with
// its own Rows from.
//
// Rows from (owner, 2026-11-24): a ground-stacked wall is counted up from
// the floor, so each screen counts its rows from the top or the bottom.
// From the bottom, row 1 is the bottom row of cabinets, and past 3 x 3 a
// module's row in its cabinet counts up too; the words ("Top left
// module") never change. Each screen keeps its pick with the show
// (project.idmField.rowsFrom); a screen nobody switched reads it from its
// Header/Footer side (idmRowsFromDefault). Touching grouped screens share
// one: the first of them (in the group's order) decides, and a pick on any
// of them is written to all (idmRowsFromPeers).

// A screen's Rows from with no pick: a footer (a ground-stacked wall)
// counts from the bottom, a header (flown) or neither from the top. A
// screen set to Footer with no bars laid yet counts from the bottom; an
// old show's screen with both counts from the top (owner, 2026-11-24).
export function idmRowsFromDefault(layer) {
    if (!layer) return 'top';
    const has = (v) => Array.isArray(v) && v.length > 0;
    const header = has(layer.riggingBars);
    const footer = has(layer.riggingFooterBars);
    if (header) return 'top';
    if (footer) return 'bottom';
    return layer.riggingSide === 'footer' ? 'bottom' : 'top';
}

// A screen's Rows from: its pick, else its default. With the renderer
// `r`, a grouped screen touching others reads the first one's (one screen,
// one Rows from; owner, 2026-12-03), so members that disagree, as in a
// show saved before, count the first one's way.
export function idmRowsFrom(project, layer, r = null) {
    const own = (l) => {
        const picks = idmRowsFromPicks(project && project.idmField && project.idmField.rowsFrom);
        const pick = picks && l ? picks[String(l.id)] : null;
        return ROWS_FROM.includes(pick) ? pick : idmRowsFromDefault(l);
    };
    if (!r || !layer) return own(layer);
    return own(idmRowsFromPeers(r, project, layer)[0]);
}

// The screens one Rows from pick is for: `layer` and the grouped screens
// touching it (groupCountedWith), in the group's order; [layer] alone when
// it touches none.
export function idmRowsFromPeers(r, project, layer) {
    const piece = groupCountedWith(r, project, layer);
    return piece.length ? piece : (layer ? [layer] : []);
}

const ACROSS = { 2: ['left', 'right'], 3: ['left', 'middle', 'right'] };
const DOWN = { 2: ['top', 'bottom'], 3: ['top', 'middle', 'bottom'] };
// Each place in words, by its row and its column (either alone where the
// cabinet is one module high or wide).
const SPOTS = {
    ' left': _tk('Left module'), ' middle': _tk('Middle module'), ' right': _tk('Right module'),
    'top ': _tk('Top module'), 'middle ': _tk('Middle module'), 'bottom ': _tk('Bottom module'),
    'top left': _tk('Top left module'), 'top middle': _tk('Top middle module'), 'top right': _tk('Top right module'),
    'middle left': _tk('Middle left module'), 'middle middle': _tk('Center module'), 'middle right': _tk('Middle right module'),
    'bottom left': _tk('Bottom left module'), 'bottom middle': _tk('Bottom middle module'), 'bottom right': _tk('Bottom right module'),
};

// A module's place in a cabinet `across` x `down` modules, at column `ci`
// and row `ri` (0 = the top-left as the viewer sees it): "Top left module",
// "Right module", "Center module", "Whole cabinet" for a cabinet of one;
// past 3 either way, "Module row 2, col 3", its row counted up from the
// bottom when `bottom`.
export function idmModuleSpot(ci, ri, across, down, bottom = false) {
    if (across > 3 || down > 3) return _t('Module row {row}, col {col}', { row: bottom ? down - ri : ri + 1, col: ci + 1 });
    const h = across > 1 ? ACROSS[across][ci] : '';
    const v = down > 1 ? DOWN[down][ri] : '';
    return !h && !v ? _t('Whole cabinet') : _t(SPOTS[`${v} ${h}`]);
}

// The turn the IDM Locator draws every screen with, its Match Show Look checkbox:
// 'hung' (each screen's Show Look rotation, as it hangs) or 'pixel' (its
// Pixel Map rotation, the default).
export function idmLookOf(project) {
    const f = project && project.idmField;
    return (f && typeof f === 'object' && f.look === 'hung') ? 'hung' : 'pixel';
}

// How many cabinet rows a screen has (its cabinets' own grid).
function rowCountOf(layer) {
    let n = 0;
    (layer.panels || []).forEach(p => { if (p) n = Math.max(n, (p.row || 0) + 1); });
    return Math.max(n, 1);
}

// The members of `layer`'s group the swap list counts across as one
// screen: its screens shown on the same canvas whose edges meet `layer`'s
// on Show Look, directly or through other members (the renderer's
// wallPieces), `layer` among them, in the group's order; [] when it
// touches no other member (owner, 2026-12-03).
function groupCountedWith(r, project, layer) {
    if (!layer || !layer.group_id || !project) return [];
    if (!r || typeof r.wallPieces !== 'function') return [];
    const g = idmResolveGroup(project, layer.group_id);
    if (!g) return [];
    const canvas = idmCanvasIdOf(r, layer);
    const members = idmGroupMembers(project, g)
        .filter(m => isScreen(m) && m.visible !== false && idmCanvasIdOf(r, m) === canvas);
    if (members.length < 2 || !members.includes(layer)) return [];
    const piece = r.wallPieces(members, 'show-look', idmLookOf(project)).find(p => p.includes(layer)) || [];
    return piece.length > 1 ? piece : [];
}

// The cabinet grid a screen's Col and Row count on: {rows, col(panel),
// row(panel), span(panel)}, col and row from 0, span the first and last
// row of the panel's column, {first, last}. Its own grid, or, for a
// grouped screen touching others, those members as the binder's group
// rulers number them (the renderer's wallBands on Show Look, each member
// where it stands, turned the way the tab's Match Show Look checkbox draws
// it, idmLookOf), so the Col numbers carry on across them.
//
// Rows count within each column's own cabinets (owner, 2026-12-10): on a
// joined wall whose members differ in height, a column 3 cabinets tall
// reads Row 1 to 3, never 4, down from its own top cabinet or up from its
// own bottom cabinet, however tall the members beside it are.
function gridOf(r, project, layer) {
    const rows = rowCountOf(layer);
    const own = { col: p => p.col || 0, row: p => p.row || 0, span: () => ({ first: 0, last: rows - 1 }) };
    const members = groupCountedWith(r, project, layer);
    if (!members.length || !r || typeof r.wallBands !== 'function') return own;
    const xs = r.wallBands(members, 'show-look', 'x', idmLookOf(project));
    const ys = r.wallBands(members, 'show-look', 'y', idmLookOf(project));
    if (!xs.bands.length || !ys.bands.length) return own;
    // the band whose center is nearest the cabinet's own center
    const at = (w, l, p) => {
        const d = w.drawn(l, p), c = d.a + d.s / 2;
        let best = 0;
        w.bands.forEach((b, i) => { if (Math.abs(b.c - c) < Math.abs(w.bands[best].c - c)) best = i; });
        return best;
    };
    // each wall column's first and last row, over every member's shown
    // cabinets in it (the cabinets the bands are made of)
    const spans = new Map();
    members.forEach(m => (m.panels || []).forEach(p => {
        if (!p || p.hidden) return;
        const c = at(xs, m, p), y = at(ys, m, p), s = spans.get(c);
        if (!s) spans.set(c, { first: y, last: y });
        else { s.first = Math.min(s.first, y); s.last = Math.max(s.last, y); }
    }));
    const all = { first: 0, last: ys.bands.length - 1 };
    return {
        col: p => at(xs, layer, p),
        row: p => at(ys, layer, p),
        span: p => spans.get(at(xs, layer, p)) || all,
    };
}

// Where a module is, its cabinet's Col and Row on `grid` (gridOf): Col
// the same from the front and the back, rows counted from the top or
// (bottom) up from the bottom; the module's words from the front or
// (back) from behind the wall. {col, row (the cabinet's, from 1), spot,
// place: "Col 1, Row 2 · Top left module"}.
function placeOf(grid, panel, cell, cells, back, bottom = false) {
    const xs = [...new Set(cells.map(c => c.mx))].sort((a, b) => a - b);
    const ys = [...new Set(cells.map(c => c.my))].sort((a, b) => a - b);
    let ci = xs.indexOf(cell.mx);
    if (back) ci = xs.length - 1 - ci;
    const spot = idmModuleSpot(ci, ys.indexOf(cell.my), xs.length, ys.length, bottom);
    const col = grid.col(panel) + 1;
    const span = grid.span(panel);
    const row = bottom ? span.last - grid.row(panel) + 1 : grid.row(panel) - span.first + 1;
    return { col, row, spot, place: `${_t('Col {col}, Row {row}', { col, row })} · ${spot}` };
}

// One module, as the readouts print it: its screen, Cabinet ID and Module
// ID (the Cabinet ID view's naming, canvas-idm idmModuleLabeler), the
// module's row and column inside its cabinet (from the front), and where
// it is (placeOf: Col the same from either side, counted across the
// grouped screens it touches when `project` is given; the module's words
// from the front or `back`, rows from the top or `bottom`). `ids` is
// "Cabinet A1 · Module B1", `text` "Screen · A1 · Module B1". Null when
// the module is not there.
export function idmDescribe(r, layer, key, { back = false, bottom = false, project = null } = {}) {
    if (!r || !layer) return null;
    const parts = String(key).split(',').map(n => parseInt(n, 10));
    const panel = (layer.panels || []).find(p => p && (p.col || 0) === parts[0] && (p.row || 0) === parts[1]);
    if (!panel) return null;
    const counts = r.idmCounts(layer);
    const cells = r.idmModuleCells(layer, panel, counts.x, counts.y, r._idmVisibleLookup(layer));
    const cell = cells.find(c => c.mx === parts[2] && c.my === parts[3]);
    if (!cell) return null;
    const xs = [...new Set(cells.map(c => c.mx))].sort((a, b) => a - b);
    const ys = [...new Set(cells.map(c => c.my))].sort((a, b) => a - b);
    const screen = layer.name || _t('Screen');
    const cabinet = r.cabinetIdLabeler(layer)(panel);
    const module = r.idmModuleLabeler(layer)(cell, cells);
    return {
        screen, cabinet, module,
        row: ys.indexOf(parts[3]) + 1, col: xs.indexOf(parts[2]) + 1,
        place: placeOf(gridOf(r, project, layer), panel, cell, cells, back, bottom).place,
        ids: _t('Cabinet {cabinet} · Module {module}', { cabinet, module }),
        text: `${screen} · ${cabinet} · ${_t('Module {module}', { module })}`,
    };
}

// The rows of one screen's `map` (its marks or its Swapped entries), each
// {layer, key, panel, index, mx, my, gc, gr, cabinet, module, place, ids,
// style, color, n}: `layer` the screen it is on, `mx`, `my` the module's
// column and row in its cabinet from the front, `gc`, `gr` its cabinet's
// column and row (from 0, from the top) on the grid its Col and Row count
// on (gridOf: across the grouped screens it touches), `place` where the module is (placeOf: its Col the same from
// either side and counted across the grouped screens it touches, its
// words from the front or (back) from behind the wall, its rows from the
// top or (bottom) the bottom), `ids` its Cabinet ID and Module ID, `n` a Swapped entry's
// order number.
function rowsOf(r, project, layer, map, back, bottom) {
    const grid = gridOf(r, project, layer);
    const labelOf = r.cabinetIdLabeler(layer);
    const moduleOf = r.idmModuleLabeler(layer);
    const counts = r.idmCounts(layer);
    const seen = r._idmVisibleLookup(layer);
    const byCell = new Map();
    (layer.panels || []).forEach(p => { if (p) byCell.set(`${p.col || 0},${p.row || 0}`, p); });
    const rows = [];
    Object.keys(map).forEach(key => {
        const parts = key.split(',').map(n => parseInt(n, 10));
        const panel = byCell.get(`${parts[0]},${parts[1]}`);
        if (!panel) return;
        const cells = r.idmModuleCells(layer, panel, counts.x, counts.y, seen);
        const cell = cells.find(c => c.mx === parts[2] && c.my === parts[3]);
        if (!cell) return;
        const mark = idmSwappedOf(map[key]);
        const cabinet = labelOf(panel);
        const module = moduleOf(cell, cells);
        rows.push({
            layer, key, panel, index: cells.indexOf(cell), mx: cell.mx, my: cell.my, cabinet, module,
            gc: grid.col(panel), gr: grid.row(panel),
            place: placeOf(grid, panel, cell, cells, back, bottom).place,
            ids: _t('Cabinet {cabinet} · Module {module}', { cabinet, module }),
            style: mark.style, color: mark.color, n: mark.n,
        });
    });
    return rows;
}

// The swap list's order (owner, 2026-11-30): column by column, always
// from stage right, the front's left (cabinet column 0, so 0,0 is number
// 1). Down each cabinet column from the top, or up from the bottom when
// the screen's Rows from is Bottom, then the next column. Inside a cabinet
// its modules go the same way: module columns from the front's left, each
// column down, or up from the bottom. Front or Back never changes it, and
// neither changes a Col number (owner, 2026-12-02: "Col 1 is col one
// regardless of what side you are on"): Col 1 is listed first from either
// side, on the right from behind.
//
// Grouped screens that touch list as one (owner, 2026-12-03: one heading
// per joined wall), so the order runs on the wall's own grid (gc, gr):
// Col 1 of the whole wall first, down it or up it through every screen
// stacked in it, then Col 2.
function columnOrder(bottom) {
    const down = bottom ? -1 : 1;
    return (a, b) => (a.gc - b.gc)
        || down * (a.gr - b.gr)
        || (a.mx - b.mx)
        || down * (a.my - b.my);
}

// The screens with rows on a list, as the list heads them: grouped
// screens that touch (idmRowsFromPeers, the same screens Col and Row
// count across) under ONE heading, the group's name, with one Rows from
// (owner, 2026-12-03: "touching grouped screens list under one heading
// per joined wall"); any other screen under its own. [{layer, layers,
// name, rowsFrom, rows}] in the show's order of each heading's first
// screen with rows: `layer` the heading's first screen (its Rows from
// switch sets them all), `layers` its screens, `rows` every row of them
// (rowsOf; `has(screen)` whether it has rows, `map(screen)` the marks or
// Swapped entries they are read from).
function listHeadings(r, project, back, has, map) {
    const out = [];
    const taken = new Set();
    for (const layer of layersOf(project)) {
        if (!isScreen(layer) || taken.has(layer) || !has(layer)) continue;
        const peers = idmRowsFromPeers(r, project, layer);
        const layers = peers.length > 1 ? peers : [layer];
        layers.forEach(l => taken.add(l));
        const rowsFrom = idmRowsFrom(project, layer, r);
        const rows = [];
        layers.forEach(l => { if (has(l)) rows.push(...rowsOf(r, project, l, map(l), back, rowsFrom === 'bottom')); });
        if (!rows.length) continue;
        const g = layers.length > 1 ? idmResolveGroup(project, layer.group_id) : null;
        const name = (g && g.name) || (layers.length > 1
            ? _tList(layers.map(l => l.name || _t('Screen'))) : (layer.name || _t('Screen')));
        out.push({ layer: layers[0], layers, name, rowsFrom, rows });
    }
    return out;
}

// Every mark, heading by heading (listHeadings: a screen, or grouped
// screens that touch as one): [{layer, layers, name, rows, rowsFrom}]
// (rowsOf), each heading's rows counted as its Rows from says. The
// headings keep the show's order; each heading's rows run column by
// column from stage right across all its screens (columnOrder), so a row
// never moves when the side changes. A module checked Swapped is not here:
// it is on the Swapped list (idmSwappedGroups).
export function idmMarkGroups(r, project, { back = false } = {}) {
    if (!r || !project) return [];
    const groups = listHeadings(r, project, back, l => idmMarkCount(l) > 0, l => l.idm.marks);
    groups.forEach(g => g.rows.sort(columnOrder(g.rowsFrom === 'bottom')));
    return groups;
}

// The Swapped list (owner, 2026-11-24): every module checked Swapped,
// heading by heading as idmMarkGroups (grouped screens that touch under
// one), newest first: each heading's rows by the order they were checked,
// the heading checked last on top.
export function idmSwappedGroups(r, project, { back = false } = {}) {
    if (!r || !project) return [];
    const groups = listHeadings(r, project, back, l => idmSwappedCount(l) > 0, l => l.idm.swapped);
    groups.forEach(g => {
        g.rows.sort((a, b) => (b.n - a.n) || (a.gr - b.gr) || (a.gc - b.gc) || (a.index - b.index));
        g.newest = g.rows[0].n;
    });
    groups.sort((a, b) => b.newest - a.newest);
    return groups;
}

// ── locks ─────────────────────────────────────────────────────────────────

export function idmResolveGroup(project, group) {
    if (typeof group === 'string') {
        const groups = (project && project.groups) || [];
        return groups.find(g => g && g.id === group) || null;
    }
    return group || null;
}

export function idmGroupMembers(project, group) {
    const g = idmResolveGroup(project, group);
    if (!g || !Array.isArray(g.layer_ids)) return [];
    const byId = new Map(layersOf(project).map(l => [l.id, l]));
    const out = [];
    g.layer_ids.forEach(id => {
        const l = byId.get(id);
        if (l && !out.includes(l)) out.push(l);
    });
    return out;
}

// The screens that hold `layer` from a change: itself when locked, the
// locked members of a half-locked group it is in (the designer's
// _layerLocked and _lockedErrorNames), or [] when it is free.
export function idmLockedBy(project, layer) {
    if (!layer) return [];
    if (layer.locked) return [layer];
    if (!layer.group_id) return [];
    const g = idmResolveGroup(project, layer.group_id);
    if (!g) return [];
    const members = layersOf(project).filter(l => l && l.group_id === g.id && isScreen(l));
    const locked = members.filter(l => l.locked);
    if (!locked.length || locked.length === members.length) return [];
    return locked;
}

// "Clear all 4 marks and 2 swapped modules on 2 screens?", for `layers`.
export function idmClearQuestion(project, r, layers) {
    const swapped = layers.reduce((n, l) => n + idmSwappedCount(l), 0);
    const open = layers.reduce((n, l) => n + idmMarkCount(l), 0);
    const things = _tList([open ? _tn('{n} mark', '{n} marks', open) : '', swapped ? _tn('{n} swapped module', '{n} swapped modules', swapped) : ''].filter(Boolean));
    // the screens as the list heads them: a joined wall is one
    const walls = new Set(layers.map(l => {
        const peers = r ? idmRowsFromPeers(r, project, l) : [l];
        return (peers.length > 1 ? peers[0] : l).id;
    }));
    // "Clear all" only when there is more than one: "Clear 1 mark on 1 screen?"
    const on = { things, screens: _tn('{n} screen', '{n} screens', walls.size) };
    return open + swapped > 1 ? _t('Clear all {things} on {screens}?', on) : _t('Clear {things} on {screens}?', on);
}

// Clear list (owner, 2026-11-30): the swap list emptied when the job is
// done, every screen's open marks and Swapped list, on the computer and the
// phone. {free, held, swapped, open, text, locked}: `free` the screens it
// clears, `held` the ones a lock keeps as they are, `text` the confirm
// ("Clear the swap list? 3 swapped, 1 still to swap."), with what a lock
// keeps, and `locked` the locked error for when nothing is free.
// Clear all marks (the phone's Menu, owner 2026-11-30) clears the same
// screens; `allText` is its confirm in the computer's words ("Clear all 4
// marks and 2 swapped modules on 2 screens?"), with what a lock keeps.
// With the renderer `r`, grouped screens that touch count as one screen,
// as the list heads them (listHeadings, owner 2026-12-03).
export function idmClearListPlan(project, r = null) {
    const screens = layersOf(project).filter(l => isScreen(l) && idmMarkCount(l) + idmSwappedCount(l) > 0);
    const free = screens.filter(l => !idmLockedBy(project, l).length);
    const held = screens.filter(l => !free.includes(l));
    const swapped = free.reduce((n, l) => n + idmSwappedCount(l), 0);
    const open = free.reduce((n, l) => n + idmMarkCount(l), 0);
    let text = !open ? _t('Clear the swap list? {swapped} swapped.', { swapped })
        : !swapped ? _t('Clear the swap list? {open} still to swap.', { open })
            : _t('Clear the swap list? {swapped} swapped, {open} still to swap.', { swapped, open });
    let allText = idmClearQuestion(project, r, free);
    if (held.length) {
        const kept = { names: _tList([...new Set(held.map(l => l.name || _t('Screen')))]) };
        const one = held.length === 1;
        text += ` ${one ? _t('{names} is locked, so its rows stay.', kept) : _t('{names} are locked, so their rows stay.', kept)}`;
        allText += ` ${one ? _t('{names} is locked, so its marks stay.', kept) : _t('{names} are locked, so their marks stay.', kept)}`;
    }
    const by = [];
    held.forEach(l => idmLockedBy(project, l).forEach(x => { if (!by.includes(x)) by.push(x); }));
    return { free, held, swapped, open, text, allText, locked: by.length ? idmLockedMessage(by) : '' };
}

// The designer's locked error, word for word (_showLockedError).
export function idmLockedMessage(layers) {
    const names = [];
    (layers || []).forEach(l => {
        const n = (l && l.name) || _t('Screen');
        if (!names.includes(n)) names.push(n);
    });
    if (!names.length) return '';
    if (names.length === 1) return _t('{name} is locked. Unlock it to change it.', { name: names[0] });
    return _t('{names} are locked. Unlock them to change them.', { names: _tList(names) });
}

// ── edits ─────────────────────────────────────────────────────────────────

// `layer.idm` as a fresh, whole block (its own marks and Swapped entries,
// each its own copy), so an edit never writes into an object an earlier
// state still holds. `swapped` only when one is there (app.sanitize_idm).
export function idmBlockOf(r, layer) {
    const counts = r ? r.idmCounts(layer) : { x: 1, y: 1 };
    const map = (v) => ((v && typeof v === 'object' && !Array.isArray(v)) ? v : {});
    const raw = map(layer && layer.idm && layer.idm.marks);
    const marks = {};
    Object.keys(raw).forEach(k => { marks[k] = { ...raw[k] }; });
    const block = { modulesX: counts.x, modulesY: counts.y, marks };
    const rawS = map(layer && layer.idm && layer.idm.swapped);
    const keys = Object.keys(rawS);
    if (keys.length) {
        block.swapped = {};
        keys.forEach(k => { block.swapped[k] = { ...rawS[k] }; });
    }
    return block;
}

// One module of a stroke: marked in `style` and `color` ('mark') or
// cleared ('clear'). A new mark on a module on the Swapped list takes it
// off that list: the new module is bad too, and it is never on both.
export function idmApplyMark(block, key, mode, style, color) {
    if (mode === 'clear') {
        delete block.marks[key];
        return;
    }
    block.marks[key] = { style: style === 'x' ? 'x' : 'color', color: idmColor(color) || DEFAULT_COLOR };
    if (block.swapped && block.swapped[key]) {
        delete block.swapped[key];
        if (!Object.keys(block.swapped).length) delete block.swapped;
    }
}

// A module checked Swapped on the swap list (owner, 2026-11-24, after
// 2026-11-17's "count down as they are checked off"): its mark leaves the
// wall and the open list for the Swapped list, kept as it was with the
// next order number, so the count of what is left goes down and an uncheck
// can put it back. True when the block changed.
export function idmApplySwapped(block, key) {
    const mark = block.marks[key];
    if (!mark) return false;
    const swapped = block.swapped || {};
    let n = 0;
    Object.keys(swapped).forEach(k => { n = Math.max(n, idmSwappedOf(swapped[k]).n); });
    swapped[key] = { ...idmMarkOf(mark), n: Math.min(SWAPPED_N_MAX, n + 1) };
    block.swapped = swapped;
    delete block.marks[key];
    return true;
}

// A row unchecked on the Swapped list: the mark goes back on the wall and
// the row back on the open list, as it was. True when the block changed.
export function idmApplyUnswapped(block, key) {
    const entry = block.swapped && block.swapped[key];
    if (!entry) return false;
    block.marks[key] = idmMarkOf(entry);
    delete block.swapped[key];
    if (!Object.keys(block.swapped).length) delete block.swapped;
    return true;
}
