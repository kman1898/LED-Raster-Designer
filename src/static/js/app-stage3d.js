// app-stage3d: the 3D tab. Every screen Show Look shows stands on the stage
// in three dimensions, built from its own cabinets - their physical size in
// mm, blanked cabinets left out, half cabinets at half size - with its Pixel
// Map drawing on the front and plain dark gray behind.
//
// Each screen keeps its place on the layer as `stage3d` (mm, Y up, +Z
// toward the audience; pitch / yaw / roll in degrees; the Curve's angle at
// every joint between columns - the server's app.sanitize_stage3d holds
// the shape). X, Y and Z are the middle of the screen's bottom edge (the
// owner's ruling, 2026-11-09): Y is how high the bottom edge stands, so a
// screen on the floor reads 0, and the screen turns about that point, so a
// screen on the floor stays on it. The block says so with `pivot:
// 'bottom'`; a block without it (the first 1.7.0 betas stored the screen's
// center) is read as the center and moved to the bottom middle on read
// (s3dResolve), the screen standing exactly where it stood. A screen
// without one stands where its Show Look position puts it, so older files
// open unchanged. Every edit goes through updateLayers
// like any other layer edit: it saves, reaches the other machines on the LAN
// and undoes. The camera, the units and the floor grid are the view's own
// state, saved with the project through PUT /api/project/stage3d and kept out
// of the undo history.
//
// The drawing library (three.js, MIT, static/vendor/three) is imported the
// first time the tab opens, so nothing about start-up changes for anyone who
// never opens it. Everything that edits placement works without it - the
// rotation math below is plain arithmetic - so the panel still places
// screens where WebGL is not available.
import { LEDRasterApp } from './app-core.js';
import { evaluateMathExpression, sendClientLog } from './helpers.js';

// Degrees, either way, at any curve joint: the most a curve lock bends
// (owner, 2026-11-10: "lets limit to 20"; curve-math.js
// CURVE_MAX_JOINT_DEG), so 3D and the OBJ draw what the Curve lays. A
// joint stored past it (a 1.7.0 beta allowed 180) opens held to it. A
// corner's 90 comes from riggingCorners (s3dCornerTurn) and is never held
// to this. app.py STAGE3D_JOINT_LIMIT is the same.
const JOINT_LIMIT = 20;
export const FT_MM = 304.8;
// X, Y and Z measure the middle of the bottom edge (the block's marker).
export const PIVOT = 'bottom';
const TEX_MAX = 4096;            // a screen's texture, longest side
const TEX_MIN = 1024;            // small screens are drawn up to this
// Up close, the one screen whose texture is coarser than its own pixels is
// drawn again at one texel per pixel (2026-11-09, "pixel level zoom"): at
// most this long a side and this many texels, one screen at a time, with
// no mipmaps (it is only ever seen magnified) - 128 MB of video memory at
// the most for the face and as much for its writing, on top of the
// ordinary textures.
const DETAIL_SIDE = 8192;
const DETAIL_TEXELS = 8192 * 4096;
const TEX_LOG_MS = 1000;         // stage3d_texture: one per screen a second at most
const TEX_MATCH_TOLERANCE = 24;  // a corner cabinet this far off its own color is logged
const PAINT_LOG_QUIET_MS = 500;  // render_3d_paint: the paints of half a second, one line
const PAINT_LOG_MAX_MS = 2000;   // ... and never held longer than this
const DETAIL_AT = 1.5;           // a texel this many page px wide asks for it
const DETAIL_SETTLE_MS = 250;    // after the camera stops
// The near plane follows the camera in: a thousandth of the way to what it
// looks at, never past a quarter of the way to the nearest screen, 0.05 mm
// to 20 mm (the depth buffer is logarithmic, so the far end keeps its
// precision).
const NEAR_MIN = 0.05, NEAR_MAX = 20;
const SYNC_MS = 120;             // edits settle this long before a rebuild
export const DEG = Math.PI / 180;

// The view buttons' directions, from the stage's middle toward the camera
// (_s3dPreset; the 3D PNG's preset views, app-stage3d-png.js).
export const S3D_VIEW_DIRS = {
    front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0],
    top: [0, 1, 0.0001], iso: [0.7, 0.55, 0.9],
};

// ── The placement block ─────────────────────────────────────────────────

function finite(v, fallback) {
    if (typeof v === 'boolean' || v === null || v === undefined || v === '') return fallback;
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
}

function clampJoint(v) {
    const n = finite(v, 0);
    return Math.max(-JOINT_LIMIT, Math.min(JOINT_LIMIT, n));
}

// The client's copy of app.sanitize_stage3d - the same block for the same
// input, so a restore through the server never comes back "repaired".
//
// JOINTS, CURVES AND CORNERS ARE BETWEEN COLUMNS ONLY, never between rows
// (owner, 2026-11-10: "it is allowing me to make horizontal joints which is
// not right"), and the only joint angles are the Curve's: `jointsCol`, which
// the Curve on the Header/Footer tab writes (app-curve.js). The first 1.7.0
// betas also kept a screen-wide figure for the columns and the rows
// (curveCol, curveRow) and per-joint row angles (jointsRow), typed on the 3D
// tab: they are dropped here, so such a screen opens flat between its rows.
export function s3dSanitize(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const out = {};
    ['x', 'y', 'z', 'pitch', 'yaw', 'roll'].forEach(k => { out[k] = finite(value[k], 0); });
    if (value.pivot === PIVOT) out.pivot = PIVOT;
    const raw = value.jointsCol;
    const joints = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        Object.keys(raw).forEach(idx => {
            const text = String(idx).trim();
            if (!/^\d+$/.test(text)) return;
            if (finite(raw[idx], null) === null) return;
            joints[String(parseInt(text, 10))] = clampJoint(raw[idx]);
        });
    }
    out.jointsCol = joints;
    return out;
}

// Is the screen's Curve (the Header/Footer tab's) on? Only then are its
// stored column angles its own: turned off, the Curve takes its angles
// away (app-curve.js _curveUnlay), and a first beta's 3D tab angles on a
// screen without a Curve are left out, so the screen stands flat but for
// its corners and the bends set by hand (s3dBendJoints).
export function s3dCurveOn(layer) {
    const c = layer && layer.riggingCurve;
    return !!c && typeof c === 'object' && c.on === true;
}

function mmPerPx(layer, axis) {
    const px = Number(axis === 'x' ? layer.cabinet_width : layer.cabinet_height) || 128;
    const mm = Number(axis === 'x' ? layer.panel_width_mm : layer.panel_height_mm) || 500;
    return mm / px;
}

// A duplicate or paste is nudged (dx, dy) Show Look pixels from its source;
// a source that has a 3D place hands the copy the same place, nudged the
// same distance in mm (Show Look's down is the stage's down), so the two
// never stand inside each other. Undefined when the source has none - the
// copy is then placed from its own, already nudged, Show Look position.
// `ref` is the screen whose mm per pixel sets the nudge (a group's copy
// nudges every member by the first member's, so the wall keeps its shape).
export function s3dCopyPlacement(layer, dxPx, dyPx, ref = null) {
    if (!layer || (layer.type || 'screen') !== 'screen') return undefined;
    const p = s3dResolve(layer, layer.stage3d);
    if (!p) return undefined;
    const scale = ref || layer;
    p.x = round(p.x + (Number(dxPx) || 0) * mmPerPx(scale, 'x'), 3);
    p.y = round(p.y - (Number(dyPx) || 0) * mmPerPx(scale, 'y'), 3);
    return p;
}

// The Curve's angle at column joint j. A joint between two rows never
// bends: 0, so the 3D view and the OBJ stand every row straight.
function jointAt(p, axis, j) {
    if (axis !== 'col') return 0;
    const own = p && p.jointsCol ? p.jointsCol[String(j)] : undefined;
    return finite(own, null) !== null ? clampJoint(own) : 0;
}

export function wrap180(deg) {
    let d = ((deg + 180) % 360 + 360) % 360 - 180;
    if (d <= -180) d += 360;
    return Math.abs(d) < 1e-9 ? 0 : d;
}

export const round = (v, places) => {
    const f = Math.pow(10, places);
    return Math.round(v * f) / f;
};

// ── Rotation arithmetic (Euler order Y, X, Z: yaw, then pitch, then roll -
// three.js's 'YXZ', which is how the view turns each screen) ──────────────

export function quatFromPlacement(p) {
    const x = finite(p.pitch, 0) * DEG / 2, y = finite(p.yaw, 0) * DEG / 2, z = finite(p.roll, 0) * DEG / 2;
    const c1 = Math.cos(x), c2 = Math.cos(y), c3 = Math.cos(z);
    const s1 = Math.sin(x), s2 = Math.sin(y), s3 = Math.sin(z);
    return [
        s1 * c2 * c3 + c1 * s2 * s3,
        c1 * s2 * c3 - s1 * c2 * s3,
        c1 * c2 * s3 - s1 * s2 * c3,
        c1 * c2 * c3 + s1 * s2 * s3,
    ];
}

export function quatMul(a, b) {
    const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
    return [
        ax * bw + aw * bx + ay * bz - az * by,
        ay * bw + aw * by + az * bx - ax * bz,
        az * bw + aw * bz + ax * by - ay * bx,
        aw * bw - ax * bx - ay * by - az * bz,
    ];
}

export const quatInv = (q) => [-q[0], -q[1], -q[2], q[3]];

export function quatRotate(q, v) {
    const [qx, qy, qz, qw] = q, [vx, vy, vz] = v;
    const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
    return [
        vx + qw * tx + qy * tz - qz * ty,
        vy + qw * ty + qz * tx - qx * tz,
        vz + qw * tz + qx * ty - qy * tx,
    ];
}

export function anglesFromQuat(q) {
    const [x, y, z, w] = q;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    const m11 = 1 - (yy + zz), m21 = xy + wz, m31 = xz - wy;
    const m22 = 1 - (xx + zz);
    const m13 = xz + wy, m23 = yz - wx, m33 = 1 - (xx + yy);
    const pitch = Math.asin(-Math.max(-1, Math.min(1, m23)));
    let yaw, roll;
    if (Math.abs(m23) < 0.9999999) {
        yaw = Math.atan2(m13, m33);
        roll = Math.atan2(m21, m22);
    } else {
        yaw = Math.atan2(-m31, m11);
        roll = 0;
    }
    return { pitch: pitch / DEG, yaw: yaw / DEG, roll: roll / DEG };
}

// ── Corners ──────────────────────────────────────────────────────────────

// A screen's corners (the Header/Footer tab's Corners, app-corners.js): a
// 90 degree bend between two columns or down the middle of one panel,
// Interior or Exterior (owner, 2026-11-09). EVERY CORNER IS EXACTLY 90
// DEGREES (owner, 2026-11-10); gentler bends come from the Curve. Stored
// on the layer as riggingCorners, [{ at, angle, side }]: `at` in half
// steps as the Curve's build-from point counts them (3 is the middle of
// panel 3, 3.5 the seam between panels 3 and 4), `angle` always 90 (a
// corner saved under 90 by a 1.7.0 beta opens as 90 at the same spot and
// side), `side` 'interior' (the sides fold toward the audience, like a
// concave curve) or 'exterior' (they fold away). Columns only: a corner
// never runs along a row. The hinge is the panels' front face.
//
// A CORNER'S SEAM CARRIES NO CURVE ANGLE (owner, 2026-11-09: "think of the
// 90 as the edge of a wall, so the 90 itself cannot have an angle on it,
// but the other side of the panel could"): a corner on a seam takes the
// place of whatever angle the Curve or the 3D tab gives that joint; every
// other seam keeps its own, the seams either side of a folded panel too.
// The stored angles are left as they are, so taking the corner off brings
// the joint's own angle back.
//
// THE SIDE AT THE BUILD-FROM POINT STAYS PUT (owner, 2026-11-09): the
// screen stands where it stood without its corners at the Curve's
// build-from point (s3dCornerAnchor), and the rest folds away from it. A
// corner exactly at that point folds both sides evenly.
//
// `bar` (true) marks a corner whose header or footer piece is laid, the
// "Header Bar, Corner" (rigging-math.js cornerPieces); it never changes
// the shape. A show without corners builds as it always did.
export const CORNER_ANGLE = 90;
export const CORNER_SIDES = ['interior', 'exterior'];

// The corners as they are kept: each `at` a half step from 1 (any panel
// middle or seam; the screen's own width is checked where it is built),
// every angle 90, one corner per spot (the last one kept), left to right,
// `bar` only where true. Junk is dropped.
export function s3dCleanCorners(raw) {
    const out = new Map();
    for (const c of (Array.isArray(raw) ? raw : [])) {
        if (!c || typeof c !== 'object') continue;
        const at = finite(c.at, null);
        if (at === null) continue;
        if (at < 1 || Math.abs(at * 2 - Math.round(at * 2)) > 1e-9) continue;
        const spot = Math.round(at * 2) / 2;
        const kept = { at: spot, angle: CORNER_ANGLE, side: c.side === 'exterior' ? 'exterior' : 'interior' };
        if (c.bar === true) kept.bar = true;
        out.set(spot, kept);
    }
    return [...out.values()].sort((p, q) => p.at - q.at);
}

// Where a screen's corners fold from: the Curve's build-from point when
// its Curve is on ('left', 'right', 'center', or a spot in half panels:
// 3 the middle of panel 3, 3.5 the seam between 3 and 4), else the
// middle, the Curve's own default.
export function s3dCornerAnchor(layer, cols) {
    const c = layer && layer.riggingCurve;
    if (!c || typeof c !== 'object' || c.on !== true) return 'center';
    const from = c.from;
    if (typeof from === 'number' && Number.isFinite(from) && from > 0) {
        const half = Math.round(from * 2) / 2;
        return Math.min(Math.max(half, 0.5), Math.max(1, cols) + 0.5);
    }
    return ['left', 'right', 'center'].includes(from) ? from : 'center';
}

// The seams (0-based joint index j, between columns j + 1 and j + 2) a
// corner on `layer` takes over: { j: corner }.
export function s3dCornerSeams(layer, cols) {
    const out = new Map();
    for (const c of s3dCornersOn(layer, cols)) if (!Number.isInteger(c.at)) out.set(Math.round(c.at - 1.5), c);
    return out;
}

// BENDS (owner, 2026-12-22: "i want to be able to put a degree change on a
// panel in specific spots"): the seams of a screen set to bend by hand with
// the Curve off, `riggingBends` on the layer, { "j": signed degrees }, j the
// 0-based seam between columns j + 1 and j + 2 as the Curve's joints count
// them, positive toward the audience. j one past the last such seam is the
// seam with the screen of its group on its right (app-bends.js). Flat ones,
// junk and anything past the joint limit are dropped or held.
export function s3dCleanBends(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    Object.keys(raw).forEach(k => {
        if (!/^\d+$/.test(k)) return;
        const a = finite(raw[k], null);
        if (a === null || Math.abs(a) < 1e-9) return;
        out[String(parseInt(k, 10))] = clampJoint(a);
    });
    return out;
}

// The bends a screen is built with, its own seams only: none while its Curve
// is on, whose joints rule then.
export function s3dBendJoints(layer) {
    if (!layer || !layer.riggingBends || s3dCurveOn(layer)) return {};
    const cols = Number(layer.columns) || 0;
    const own = s3dCleanBends(layer.riggingBends);
    return Object.fromEntries(Object.entries(own).filter(([j]) => Number(j) < cols - 1));
}

// The corners of `layer` that land on a screen `cols` columns wide: a
// panel middle 1..cols or a seam between two of them.
export function s3dCornersOn(layer, cols) {
    return s3dCleanCorners(layer && layer.riggingCorners)
        .filter(c => (Number.isInteger(c.at) ? c.at <= cols : c.at < cols));
}

// A corner's turn in the column chain's terms: interior positive.
export const s3dCornerTurn = (c) => (c.side === 'exterior' ? -CORNER_ANGLE : CORNER_ANGLE);

// ── Building a screen from its cabinets ──────────────────────────────────

// One chain of rigid segments (the columns across, or the rows down) that
// turns `joints[i]` degrees between segment i and i + 1, re-centered so the
// middle of its length sits at the origin heading straight along the first
// axis - a curve bends about the screen's own center and never walks off.
// Positive turns toward the second axis (the audience), so both ends of a
// positively curved screen come forward.
function s3dWalk(lengths, joints) {
    const n = lengths.length;
    const raw = [];
    const heads = [];
    let a = 0, b = 0, th = 0;
    for (let i = 0; i < n; i++) {
        raw.push([a, b]);
        heads.push(th);
        a += lengths[i] * Math.cos(th);
        b += lengths[i] * Math.sin(th);
        if (i < n - 1) th += (joints[i] || 0) * DEG;
    }
    return { raw, heads };
}

// Where a chain (its segments' `starts`, `heads` and `lengths`) is `s` mm
// along its length, and which way it heads there: { p, h }. On a joint
// the heading is halfway between the two segments' (an end takes its own
// segment's), so a fold right at `s` turns both sides evenly about it.
function s3dChainPoint(starts, heads, lengths, s) {
    const n = lengths.length;
    if (!n) return { p: [0, 0], h: 0 };
    let acc = 0;
    for (let k = 0; k < n; k++) {
        const end = acc + lengths[k];
        if (s <= end + 1e-6 || k === n - 1) {
            const t = Math.max(0, Math.min(lengths[k], s - acc));
            const p = [starts[k][0] + t * Math.cos(heads[k]), starts[k][1] + t * Math.sin(heads[k])];
            let h = heads[k];
            if (t < 1e-6 && k > 0) h = (heads[k - 1] + heads[k]) / 2;
            else if (lengths[k] - t < 1e-6 && k < n - 1) h = (heads[k] + heads[k + 1]) / 2;
            return { p, h };
        }
        acc = end;
    }
    return { p: [0, 0], h: 0 };
}

// The column chain with corners, held so the point `anchorMm` along it
// stands exactly where it stands on `ref` (the same screen's chain
// without its corners, s3dChain's frame) and heads the same way there:
// the side at the build-from point stays put and the rest folds away.
function s3dChainHeld(lengths, joints, ref, refLengths, anchorMm) {
    const { raw, heads } = s3dWalk(lengths, joints);
    const total = lengths.reduce((s, v) => s + v, 0);
    if (!lengths.length) return { starts: [], heads: [], total: 0 };
    const want = s3dChainPoint(ref.starts, ref.heads, refLengths, anchorMm);
    const have = s3dChainPoint(raw, heads, lengths, anchorMm);
    const dh = want.h - have.h;
    const c = Math.cos(dh), s = Math.sin(dh);
    const starts = raw.map(([x, y]) => {
        const dx = x - have.p[0], dy = y - have.p[1];
        return [dx * c - dy * s + want.p[0], dx * s + dy * c + want.p[1]];
    });
    return { starts, heads: heads.map(h => h + dh), total };
}

function s3dChain(lengths, joints) {
    const n = lengths.length;
    const { raw, heads } = s3dWalk(lengths, joints);
    const total = lengths.reduce((s, v) => s + v, 0);
    if (!n) return { starts: [], heads: [], total: 0 };
    const half = total / 2;
    let acc = 0, k = 0;
    for (k = 0; k < n - 1; k++) {
        if (acc + lengths[k] >= half - 1e-9) break;
        acc += lengths[k];
    }
    const t = half - acc;
    const mid = [raw[k][0] + t * Math.cos(heads[k]), raw[k][1] + t * Math.sin(heads[k])];
    let hm = heads[k];
    if (t < 1e-6 && k > 0) hm = (heads[k - 1] + heads[k]) / 2;
    else if (lengths[k] - t < 1e-6 && k < n - 1) hm = (heads[k] + heads[k + 1]) / 2;
    const c = Math.cos(-hm), s = Math.sin(-hm);
    const starts = raw.map(([x, y]) => {
        const dx = x - mid[0], dy = y - mid[1];
        return [dx * c - dy * s, dx * s + dy * c];
    });
    return { starts, heads: heads.map(h => h - hm), total };
}

// The cabinets of one screen as rigid flat quads in the screen's own frame
// (mm, X right, Y up, the front facing +Z), its origin at the middle of the
// bottom edge - the point stage3d's X, Y and Z place and the screen turns
// about. Pure data: no drawing library, so the debug hook, the tests and the
// OBJ export (app-obj-export.js) read it as it is.
//
// The middle of the bottom edge is on the screen itself: the middle of the
// column chain (half its length along the cabinets, so on a curved wall the
// middle of the curve, not of the chord across it) at the foot of the row
// chain. A screen curved only across keeps it straight under its middle;
// one bent along its rows (an arch, a kick) has it at the foot of the
// bottom row, as bent. `base` is that point in the frame centered on the
// screen (the chains' own middle) - what an old block's center is moved by.
//
// Columns and rows are the panels' own slots. The column chain bends the
// screen about the upright (a curved wall), the row chain about the
// left-right line (an arch, a ceiling, a kick); a cabinet is placed on its
// row first and the result carried by its column, so a screen curved both
// ways opens small gaps at the corners rather than warping a cabinet.
//
// Corners (s3dCornersOn) bend the column chain too: one on a seam takes
// that joint's angle in place of the curve's; one down the middle of a
// panel splits that column into two halves hinged at its middle, so each
// cabinet of the column is two quads (`fold` 0 and 1), each with its own
// share of the drawing. The chain is then held at the build-from point
// (s3dCornerAnchor) where the same screen without corners stands, so that
// side stays put. `colHeads` is the heading each column starts on;
// `cornerSeams` the joints a corner took over (index -> corner).
export function s3dBuild(layer, placement) {
    const panels = Array.isArray(layer.panels) ? layer.panels : [];
    const mx = mmPerPx(layer, 'x'), my = mmPerPx(layer, 'y');
    const colSpan = new Map(), rowSpan = new Map();
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const p of panels) {
        const x = Number(p.x) || 0, y = Number(p.y) || 0;
        const w = Number(p.width) || 0, h = Number(p.height) || 0;
        bx0 = Math.min(bx0, x); by0 = Math.min(by0, y);
        bx1 = Math.max(bx1, x + w); by1 = Math.max(by1, y + h);
        const c = Number(p.col) || 0, r = Number(p.row) || 0;
        const cs = colSpan.get(c) || [Infinity, -Infinity];
        colSpan.set(c, [Math.min(cs[0], x), Math.max(cs[1], x + w)]);
        const rs = rowSpan.get(r) || [Infinity, -Infinity];
        rowSpan.set(r, [Math.min(rs[0], y), Math.max(rs[1], y + h)]);
    }
    const cols = [...colSpan.keys()].sort((a, b) => a - b);
    const rows = [...rowSpan.keys()].sort((a, b) => a - b);
    const ci = new Map(cols.map((c, i) => [c, i]));
    const ri = new Map(rows.map((r, i) => [r, i]));
    const colLen = cols.map(c => (colSpan.get(c)[1] - colSpan.get(c)[0]) * mx);
    const rowLen = rows.map(r => (rowSpan.get(r)[1] - rowSpan.get(r)[0]) * my);
    const rowJ = rows.slice(0, -1).map((_, j) => jointAt(placement, 'row', j));
    // The corners: a seam's turn in place of its joint's, a panel's own fold.
    const fold = cols.map(() => 0);
    const corners = s3dCornersOn(layer, cols.length);
    const seams = new Map();
    for (const c of corners) {
        if (Number.isInteger(c.at)) fold[c.at - 1] = s3dCornerTurn(c);
        else seams.set(Math.round(c.at - 1.5), c);
    }
    const ownJ = cols.slice(0, -1).map((_, j) => jointAt(placement, 'col', j));
    const colJ = ownJ.map((a, j) => (seams.has(j) ? s3dCornerTurn(seams.get(j)) : a));
    // The column chain's segments: a column, or the two halves of a folded one.
    const segLen = [], segJ = [], colSeg = [];
    colLen.forEach((len, i) => {
        if (i > 0) segJ.push(colJ[i - 1]);
        colSeg.push(segLen.length);
        if (fold[i]) {
            segLen.push(len / 2, len / 2);
            segJ.push(fold[i]);
        } else {
            segLen.push(len);
        }
    });
    let cc;
    if (corners.length) {
        // Held at the build-from point where the straight screen stands.
        const ref = s3dChain(colLen, ownJ);
        const anchor = s3dCornerAnchor(layer, cols.length);
        const cum = [0];
        colLen.forEach(len => cum.push(cum[cum.length - 1] + len));
        const total = cum[cum.length - 1];
        let at = total / 2;
        if (anchor === 'left') at = 0;
        else if (anchor === 'right') at = total;
        else if (typeof anchor === 'number') {
            if (Number.isInteger(anchor)) {
                const k = Math.min(cols.length, Math.max(1, anchor)) - 1;
                at = cum[k] + colLen[k] / 2;
            } else {
                at = cum[Math.min(cols.length, Math.max(0, Math.round(anchor - 0.5)))];
            }
        }
        cc = s3dChainHeld(segLen, segJ, ref, colLen, at);
    } else {
        cc = s3dChain(segLen, segJ);
    }
    const rc = s3dChain(rowLen, rowJ);
    // Where column i folds (mm across it), or null.
    const foldAt = (i) => (fold[i] ? colLen[i] / 2 : null);
    // The chain segment of column i that `u` mm across it lies on, and how
    // far along that segment.
    const segOf = (i, u) => {
        const s = colSeg[i];
        if (s === undefined) return [i, u];
        const f = foldAt(i);
        return f !== null && u > f ? [s + 1, u - f] : [s, u];
    };

    // The foot of the row chain under the middle of the column chain (which
    // the chain puts at the origin, heading straight across, its front +Z).
    let base = [0, 0, 0];
    const lastRow = rowLen.length - 1;
    if (lastRow >= 0) {
        const g = rc.heads[lastRow] || 0, q = rc.starts[lastRow] || [0, 0];
        base = [0, -(q[0] + rowLen[lastRow] * Math.cos(g)), q[1] + rowLen[lastRow] * Math.sin(g)];
    }

    // a point at `u` mm across chain column i and `w` mm down chain row k,
    // from the middle of the bottom edge
    const point = (i, uIn, k, w) => {
        const [s, u] = segOf(i, uIn);
        const h = cc.heads[s] || 0, o = cc.starts[s] || [0, 0];
        const g = rc.heads[k] || 0, q = rc.starts[k] || [0, 0];
        const down = q[0] + w * Math.cos(g);       // along the row chain's first axis (down)
        const fwd = q[1] + w * Math.sin(g);        // toward the audience
        const yy = -down;
        const dX = Math.cos(h), dZ = Math.sin(h);  // the column's across direction
        const nX = -Math.sin(h), nZ = Math.cos(h); // the column's front
        return [o[0] + u * dX + fwd * nX - base[0], yy - base[1], o[1] + u * dZ + fwd * nZ - base[2]];
    };

    const quads = [];
    for (const p of panels) {
        if (p.hidden || p.blank) continue;
        const c = Number(p.col) || 0, r = Number(p.row) || 0;
        const i = ci.get(c), k = ri.get(r);
        const x = Number(p.x) || 0, y = Number(p.y) || 0;
        const w = Number(p.width) || 0, h = Number(p.height) || 0;
        if (!(w > 0 && h > 0)) continue;
        const u0 = (x - colSpan.get(c)[0]) * mx, u1 = u0 + w * mx;
        const w0 = (y - rowSpan.get(r)[0]) * my, w1 = w0 + h * my;
        const piece = (a, b, xa, wa, half) => {
            const q = {
                row: r, col: c, ci: i, ri: k, u0: a, u1: b, w0, w1,
                tl: point(i, a, k, w0), tr: point(i, b, k, w0),
                br: point(i, b, k, w1), bl: point(i, a, k, w1),
                px: [xa, y, wa, h],
            };
            if (half !== undefined) q.fold = half;
            quads.push(q);
        };
        // A cabinet across its column's fold is two quads, hinged there.
        const f = foldAt(i);
        if (f !== null && u0 < f - 1e-6 && u1 > f + 1e-6) {
            const wa = (f - u0) / mx;
            piece(u0, f, x, wa, 0);
            piece(f, u1, x + wa, w - wa, 1);
        } else {
            piece(u0, u1, x, w);
        }
    }
    return {
        quads, point, colLen, rowLen, colJ, rowJ, base, foldAt, cornerSeams: seams,
        colHeads: colSeg.map(s => cc.heads[s] || 0), rowHeads: rc.heads,
        bounds: { x: bx0, y: by0, w: Math.max(1, bx1 - bx0), h: Math.max(1, by1 - by0) },
        widthMm: cc.total, heightMm: rc.total,
    };
}

// The middle of the bottom edge in the frame centered on the screen (see
// s3dBuild): it hangs on the screen's cabinets and its row bends only.
export function s3dBaseOffset(layer, placement) {
    return s3dBuild(layer || {}, s3dSanitize(placement) || {}).base;
}

// `block` as the placement it stands for: X, Y and Z the middle of the
// bottom edge. A block saved before the marker held the screen's center:
// the center is moved to the bottom middle by the screen's own turn, so
// every cabinet stands exactly where it stood. Null with no block.
//
// THE ONLY JOINT ANGLES ARE THE CURVE'S (owner, 2026-11-10: corners are 90
// only, gentle bends come from the Curve, curves are columns only). The
// block as read keeps `jointsCol`, the angles the Curve writes, only
// while the screen's Curve is on (s3dCurveOn): a first beta's 3D tab
// angles on a screen without a Curve read as none, so it stands flat but
// for its corners, the same on the 3D tab, in the OBJ and on the Corners
// plan. None of them could be a corner: every one was held to 15 degrees.
export function s3dResolve(layer, block) {
    const p = s3dSanitize(block);
    if (!p) return p;
    // (with the Curve off, the seams bent by hand)
    if (!s3dCurveOn(layer)) p.jointsCol = s3dBendJoints(layer);
    if (p.pivot === PIVOT) return p;
    const off = quatRotate(quatFromPlacement(p), s3dBaseOffset(layer, p));
    return { ...p, x: p.x + off[0], y: p.y + off[1], z: p.z + off[2], pivot: PIVOT };
}

// The world corners [tl, tr, br, bl] of every cabinet of `layer` placed by
// `block` (resolved as above), with the cabinet's row and column. Pure: the
// tests hold the stage's own drawing to it.
export function s3dWorldCorners(layer, block) {
    const p = s3dResolve(layer, block);
    if (!p) return [];
    const q = quatFromPlacement(p);
    const at = (c) => { const r = quatRotate(q, c); return [p.x + r[0], p.y + r[1], p.z + r[2]]; };
    return s3dBuild(layer, p).quads.map(k => ({ row: k.row, col: k.col, corners: [k.tl, k.tr, k.br, k.bl].map(at) }));
}

// The point the panel's X, Y and Z show and the screen turns about, from
// the middle of the panels' bottom edge (the stored point), in the
// screen's own frame: the bottom middle of whatever is lowest - the
// footer's foot, `footerMm` down the bottom row as it leans, when there is
// one; the panels' own edge (no offset) when there is none. The stored
// point stays the panels' edge, so a footer added or taken away leaves the
// panels where they stand and moves the zero instead.
export function s3dDatumOffset(layer, placement, footerMm) {
    if (!(footerMm > 0)) return [0, 0, 0];
    const built = s3dBuild(layer || {}, s3dSanitize(placement) || {});
    const g = built.rowHeads[built.rowLen.length - 1] || 0;
    return [0, -footerMm * Math.cos(g), footerMm * Math.sin(g)];
}

// Stored placement -> what the panel shows (the datum), and back.
export function s3dShown(layer, placement, footerMm) {
    const off = quatRotate(quatFromPlacement(placement), s3dDatumOffset(layer, placement, footerMm));
    return { ...placement, x: placement.x + off[0], y: placement.y + off[1], z: placement.z + off[2] };
}
export function s3dStoredFrom(layer, shown, footerMm) {
    const off = quatRotate(quatFromPlacement(shown), s3dDatumOffset(layer, shown, footerMm));
    return { ...shown, x: shown.x - off[0], y: shown.y - off[1], z: shown.z - off[2] };
}

// The points that hold a screen's outline, in its own frame: every
// column's two ends (and its fold) along the top and the bottom edge, and
// with a footer its foot under each bottom one. A curve and a corner bend
// between columns only, so no cabinet reaches past them.
export function s3dOutline(layer, placement, footerMm) {
    const built = s3dBuild(layer || {}, s3dSanitize(placement) || {});
    const last = built.rowLen.length - 1;
    if (last < 0) return [];
    const foot = s3dDatumOffset(layer, placement, footerMm);
    const out = [];
    built.colLen.forEach((len, i) => {
        const f = built.foldAt(i);
        (f === null ? [0, len] : [0, f, len]).forEach(u => {
            const low = built.point(i, u, last, built.rowLen[last]);
            out.push(built.point(i, u, 0, 0), low);
            if (footerMm > 0) out.push(low.map((v, k) => v + foot[k]));
        });
    });
    return out;
}

// Two turns are one when they differ by less than a ten-thousandth of a
// degree (a placement is stored to a millionth).
const SAME_TURN = 1e-4 * DEG;
function quatSame(a, b) {
    const d = quatMul(quatInv(a), b);
    return 2 * Math.hypot(d[0], d[1], d[2]) < SAME_TURN;
}

// A length typed in the panel, in mm, or null. A figure with its own unit
// is taken in it whatever the panel shows - 2m, 250 mm, 6'6", 6 ft 6 in, 18
// in - and a plain figure or sum (10+2.5) is in the panel's unit.
const LENGTH_UNITS = { mm: 1, cm: 10, m: 1000, ft: FT_MM, "'": FT_MM, '′': FT_MM, in: 25.4, '"': 25.4, '″': 25.4 };
const LENGTH_PART = /\s*(\d*\.?\d+)\s*(mm|cm|m|ft|in|'|′|"|″)\s*/y;
export function s3dParseLength(raw, units, evaluate = null) {
    const text = String(raw == null ? '' : raw).trim();
    if (text === '') return null;
    // 12' 6 - feet, then inches without their mark
    const ftIn = text.match(/^([-+]?)\s*(\d*\.?\d+)\s*['′]\s*(\d*\.?\d+)$/);
    if (ftIn) return (ftIn[1] === '-' ? -1 : 1) * (parseFloat(ftIn[2]) * FT_MM + parseFloat(ftIn[3]) * 25.4);
    if (/(mm|cm|m|ft|in|'|′|"|″)$/.test(text)) {
        let body = text, sign = 1;
        if (body[0] === '-' || body[0] === '+') { sign = body[0] === '-' ? -1 : 1; body = body.slice(1); }
        let at = 0, total = 0;
        while (at < body.length) {
            LENGTH_PART.lastIndex = at;
            const m = LENGTH_PART.exec(body);
            if (!m) return null;
            total += parseFloat(m[1]) * LENGTH_UNITS[m[2]];
            at = LENGTH_PART.lastIndex;
        }
        return sign * total;
    }
    const v = typeof evaluate === 'function' ? evaluate(text) : Number(text);
    if (!Number.isFinite(v)) return null;
    return v * (units === 'm' ? 1000 : FT_MM);
}

// The Header/Footer tab's bars (header above the wall, footer below it) as
// flat quads in the screen's own frame, one per panel slot they cover,
// built on the same column chain as the cabinets: a bar follows the
// screen's curve and every joint, and leans with the top (or bottom) row.
// A panel of bar is a panel of wall: bars that no longer fit the wall stop
// short of it or run past its last column at the wall's average column
// width, at their true width and never stretched, as the tab draws them;
// a gap in a custom row is a gap here too.
// `slices` (app-rigging riggingStageSlices) are the bars over THIS screen
// in its own panels: across a group's seam each member stands the part of
// a bar over itself, so the two halves meet at the seam. Without them, the
// screen's own bars end to end, as before.
// A bar stands at its real height against the panels, with no gap (the
// owner, 2026-11-09): a header 3.5 in, a footer 6 in, floor to panel, on
// every wall whatever its size.
export const HEADER_BAR_MM = 88.9;
export const FOOTER_BAR_MM = 152.4;
function s3dBarHeight(row) {
    return row === 'footer' ? FOOTER_BAR_MM : HEADER_BAR_MM;
}
function s3dOwnBars(raw) {
    let x = 0;
    return (Array.isArray(raw) ? raw : []).map(Number).filter(v => Number.isInteger(v) && v > 0)
        .map(size => { const b = { start: x, size }; x += size; return b; });
}
// How far the footer stands below the panels: 6 in when the screen has a
// footer row on the stage (its own, or its part of a group's row across
// the seam - the same rows s3dBarRows stands), else 0. A header never
// counts.
export function s3dFooterMm(layer, slices = null) {
    const rows = slices || [{ row: 'footer', bars: s3dOwnBars(layer && layer.riggingFooterBars) }];
    return rows.some(r => r && r.row === 'footer' && (r.bars || []).some(b => Number.isInteger(b.size) && b.size > 0))
        ? FOOTER_BAR_MM : 0;
}
function s3dBarRows(layer, built, slices) {
    const out = [];
    const n = built.colLen.length, last = built.rowLen.length - 1;
    if (!n || last < 0) return out;
    const avg = built.widthMm / n;
    // one whole panel, mm
    const full = Number(layer.panel_width_mm) > 0 ? Number(layer.panel_width_mm) : avg;
    const hHead = s3dBarHeight('header'), hFoot = s3dBarHeight('footer');
    const foot = built.rowLen[last];
    const at = { header: [0, -hHead, 0, hHead], footer: [last, foot, foot + hFoot, hFoot] };
    const rows = slices || [
        { row: 'header', bars: s3dOwnBars(layer.riggingBars), end: true, fits: null },
        { row: 'footer', bars: s3dOwnBars(layer.riggingFooterBars), end: true, fits: null },
    ];
    for (const sl of rows) {
        const [k, wTop, wBot, h] = at[sl.row === 'footer' ? 'footer' : 'header'];
        const bars = (sl.bars || []).filter(b => Number.isInteger(b.size) && b.size > 0);
        // The slots this screen stands: the ones a bar covers on the wall,
        // and past its last column only at the row's own end.
        // Where a group's members stand over one another, only the columns
        // where this screen is the wall's edge (`cols`, riggingStageSlices).
        const only = Array.isArray(sl.cols) ? new Set(sl.cols) : null;
        const covered = new Set();
        for (const b of bars) {
            const hi = sl.end ? b.start + b.size : Math.min(b.start + b.size, n);
            for (let s = Math.max(0, b.start); s < hi; s++) if (!only || s >= n || only.has(s)) covered.add(s);
        }
        const list = [...covered].sort((a, b) => a - b);
        if (!list.length) continue;
        const from = list[0];
        const span = list[list.length - 1] + 1 - from;
        const quads = [];
        let lengthMm = 0;
        for (const s of list) {
            // A bar is its full stock length, whole panels (owner,
            // 2026-11-10): over a half column its panel is still a whole
            // one and hangs past the wall, off the left end on the first
            // column, on along the wall elsewhere; never cut to the panels.
            // Past the last column a panel is whole too (app-rigging
            // riggingBarSpan draws the same on the Header/Footer tab).
            let i = s, ua = 0, ub = built.colLen[s];
            const narrow = (c) => built.colLen[c] < full - 1e-6;
            if (s >= n) {
                i = n - 1;
                ua = (narrow(n - 1) ? full : built.colLen[n - 1]) + (s - n) * full;
                ub = ua + full;
            } else if (narrow(s)) {
                if (s === 0) { ua = built.colLen[0] - full; ub = built.colLen[0]; }
                else ub = full;
            }
            lengthMm += ub - ua;
            // A bar over a folded panel folds with it: two quads, each with
            // its share of the slot (f0..f1) for the drawing.
            const f = built.foldAt ? built.foldAt(i) : null;
            const cuts = f !== null && ua < f - 1e-6 && ub > f + 1e-6 ? [[ua, f], [f, ub]] : [[ua, ub]];
            for (const [a, b] of cuts) {
                quads.push({
                    slot: s, f0: (a - ua) / (ub - ua), f1: (b - ua) / (ub - ua),
                    tl: built.point(i, a, k, wTop), tr: built.point(i, b, k, wTop),
                    br: built.point(i, b, k, wBot), bl: built.point(i, a, k, wBot),
                });
            }
        }
        const slots = list.length;
        const fits = sl.fits == null ? (bars.reduce((a, b) => a + b.size, 0) === n) : !!sl.fits;
        // `corners` marks each corner piece (riggingStageSlices): it is
        // drawn "Corner", and its quads already fold with the panels.
        out.push({ row: sl.row, bars: bars.map(b => b.size), starts: bars.map(b => b.start),
                   corners: bars.map(b => b.corner === true), from, span,
                   slots, wallSlots: n, fits, heightMm: h, lengthMm, quads });
    }
    return out;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

class _Stage3D {
    // ── state and the tab ────────────────────────────────────────────────

    _s3dState() {
        if (!this._s3d) {
            this._s3d = {
                active: false, loading: null, T: null, Orbit: null, failed: '',
                renderer: null, webgl: false, scene: null, root: null, gridGroup: null,
                persp: null, ortho: null, camera: null, controls: null, raycaster: null,
                entries: new Map(), corner: null, epoch: null, cam: null,
                units: 'ft', grid: true, bars: true, corners: false, timer: null, frame: 0, gridKey: '',
                wired: false, drag: null, down: null, needsFit: false, saveTimer: null,
                orthoHalf: 5000,
                // app-stage3d-nav.js and app-stage3d-handles.js: the gesture
                // under way, a camera glide, the handles and their mode.
                nav: null, glide: null, wheel: null, tool: 'move', handles: null,
                nudge: null, hover: null,
            };
        }
        return this._s3d;
    }

    // The view-tab click (app-wiring _wireViewTabs): the viewport over the
    // canvas and the camera bar in the controls strip while 3D is open.
    _s3dSetActive(on) {
        const st = this._s3dState();
        st.active = !!on;
        const container = document.getElementById('canvas-container');
        if (container) container.classList.toggle('s3d-on', st.active);
        const view = document.getElementById('s3d-view');
        const bar = document.getElementById('s3d-toolbar');
        if (view) view.hidden = !st.active;
        if (bar) bar.hidden = !st.active;
        if (!st.active) {
            // Nudges already made land; a drag under way goes back, a
            // panel field's too, and the corner picker closes.
            this._s3dNudgeCommit();
            this._s3dFieldCancel();
            if (st.keyX) this._s3dKeyTransformEnd(true);
            this._s3dPickCorner(null);
            this._s3dCancelDrag();
            this._s3dEndCameraMove(true);
            return;
        }
        this._s3dWire();
        // the first sync after this logs what the view shows (stage3d_view)
        st.whyNext = 'tab switch';
        this._s3dLoad().then(() => {
            this._s3dResize();
            this._s3dSync();
        }, () => {});
        this._s3dSchedule();
    }

    _s3dLoad() {
        const st = this._s3dState();
        if (st.loading) return st.loading;
        st.loading = Promise.all([
            import('three'),
            import('/static/vendor/three/OrbitControls.js'),
        ]).then(([T, orbit]) => {
            st.T = T;
            st.Orbit = orbit.OrbitControls;
            this._s3dBuildStage();
        }).catch((err) => {
            st.failed = _t('The 3D view could not load its drawing library. Placement can still be typed in the panel.');
            this._s3dMessage(st.failed);
            sendClientLog('stage3d_load_failed', { error: String((err && err.message) || err) });
            throw err;
        });
        return st.loading;
    }

    _s3dMessage(text) {
        const el = document.getElementById('s3d-message');
        if (!el) return;
        el.textContent = text || '';
        el.hidden = !text;
    }

    _s3dBuildStage() {
        const st = this._s3dState();
        const T = st.T;
        st.scene = new T.Scene();
        st.root = new T.Group();
        st.scene.add(st.root);
        st.scene.add(new T.AmbientLight(0xffffff, 0.8));
        const sun = new T.DirectionalLight(0xffffff, 0.7);
        sun.position.set(0.4, 1, 0.7);
        st.scene.add(sun);
        st.gridGroup = new T.Group();
        st.scene.add(st.gridGroup);
        st.persp = new T.PerspectiveCamera(45, 1, 20, 600000);
        st.ortho = new T.OrthographicCamera(-1, 1, 1, -1, 1, 1200000);
        st.camera = st.persp;
        st.persp.position.set(4000, 4000, 12000);
        st.raycaster = new T.Raycaster();
        const view = document.getElementById('s3d-view');
        try {
            st.renderer = new T.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
            st.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
            st.renderer.outputColorSpace = T.SRGBColorSpace;
            st.renderer.domElement.id = 's3d-canvas';
            if (view) view.insertBefore(st.renderer.domElement, view.firstChild);
            st.webgl = true;
            // A lost graphics context blanks the view (or, in some browsers,
            // takes the page with it): the log says when, and what the
            // stage held then. One line each way.
            const held = () => {
                const live = [...st.entries.values()];
                return { screens: live.length, textures: live.map(e => ({ id: e.id, size: e.texSize || null })) };
            };
            st.renderer.domElement.addEventListener('webglcontextlost', () => {
                sendClientLog('stage3d_context_lost', { active: !!st.active, ...held() });
            });
            st.renderer.domElement.addEventListener('webglcontextrestored', () => {
                sendClientLog('stage3d_context_restored', { active: !!st.active, ...held() });
            });
        } catch (err) {
            st.renderer = null;
            st.webgl = false;
            this._s3dMessage(_t('The 3D view needs WebGL, which this browser or its graphics driver does not provide. Placement can still be typed in the panel.'));
            sendClientLog('stage3d_no_webgl', { error: String((err && err.message) || err) });
        }
        if (st.renderer) {
            st.controls = new st.Orbit(st.camera, st.renderer.domElement);
            st.controls.enableDamping = false;
            st.controls.screenSpacePanning = true;
            // The mouse, the wheel and the trackpad are the view's own
            // (app-stage3d-nav.js): standard 3D navigation with the middle
            // button, and a left press that never moves the camera. The
            // orbit controls keep touch: one finger orbits, two pinch and pan.
            st.controls.mouseButtons = { LEFT: -1, MIDDLE: -1, RIGHT: -1 };
            st.controls.addEventListener('change', () => this._s3dRequestRender());
            st.controls.addEventListener('end', () => this._s3dSaveCameraSoon());
            this._s3dWireViewport(view);
            if (typeof ResizeObserver === 'function' && view) {
                new ResizeObserver(() => this._s3dResize()).observe(view);
            }
        }
        // Another machine's edit lands as layer_updated (app-core applies it
        // and redraws, which reaches _s3dOnRender); project_updated carries
        // the canvas and processor moves. Either way the stage rebuilds.
        if (this.socket && typeof this.socket.on === 'function') {
            this.socket.on('layer_updated', () => this._s3dSchedule());
            this.socket.on('project_updated', () => this._s3dSchedule());
        }
    }

    // canvas.js render() hands every redraw here while the 3D tab is open:
    // any edit, selection change, undo, load or LAN update ends in one, so
    // this is the one door the stage needs. Debounced.
    _s3dOnRender() {
        this._s3dSchedule();
    }

    _s3dSchedule() {
        const st = this._s3dState();
        if (!st.active || st.timer) return;
        st.timer = setTimeout(() => {
            st.timer = null;
            this._s3dSync();
        }, SYNC_MS);
    }

    // ── which screens, and where ──────────────────────────────────────────

    _s3dIsScreen(layer) {
        return !!layer && (layer.type || 'screen') === 'screen'
            && Array.isArray(layer.panels) && layer.panels.length > 0;
    }

    // A screen's Show Look rectangle in mm on the stage (Show Look's Y
    // turned over so up is up), using the screen's own mm per pixel.
    _s3dShowRect(layer, canvasById) {
        const cid = layer.show_canvas_id || layer.canvas_id || null;
        const canvas = cid ? canvasById.get(cid) : null;
        let wx = 0, wy = 0;
        if (canvas) {
            wx = canvas.show_workspace_x == null ? (Number(canvas.workspace_x) || 0) : (Number(canvas.show_workspace_x) || 0);
            wy = canvas.show_workspace_y == null ? (Number(canvas.workspace_y) || 0) : (Number(canvas.show_workspace_y) || 0);
        }
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const p of layer.panels || []) {
            const x = Number(p.x) || 0, y = Number(p.y) || 0;
            x0 = Math.min(x0, x); y0 = Math.min(y0, y);
            x1 = Math.max(x1, x + (Number(p.width) || 0)); y1 = Math.max(y1, y + (Number(p.height) || 0));
        }
        if (!Number.isFinite(x0)) { x0 = 0; y0 = 0; x1 = 0; y1 = 0; }
        const procX = Number(layer.offset_x) || 0, procY = Number(layer.offset_y) || 0;
        const showX = layer.showOffsetX != null ? Number(layer.showOffsetX) || 0 : procX;
        const showY = layer.showOffsetY != null ? Number(layer.showOffsetY) || 0 : procY;
        const mx = mmPerPx(layer, 'x'), my = mmPerPx(layer, 'y');
        const left = (wx + x0 + showX - procX) * mx;
        const top = -(wy + y0 + showY - procY) * my;
        const w = (x1 - x0) * mx, h = (y1 - y0) * my;
        return { left, top, w, h, bottom: top - h };
    }

    // The screens on the stage (Show Look's: visible screens whose Show Look
    // canvas is not hidden) and the one figure the defaults share - how far
    // up everything goes so the lowest screen's bottom edge, or its
    // footer's when it has one, is on the floor.
    _s3dLayout() {
        const p = this.project || {};
        const canvases = Array.isArray(p.canvases) ? p.canvases : [];
        const byId = new Map(canvases.filter(c => c && c.id).map(c => [c.id, c]));
        const items = [];
        let floor = Infinity;
        for (const layer of (p.layers || [])) {
            if (!this._s3dIsScreen(layer) || layer.visible === false) continue;
            const cid = layer.show_canvas_id || layer.canvas_id || null;
            const canvas = cid ? byId.get(cid) : null;
            if (canvas && canvas.visible === false) continue;
            const rect = this._s3dShowRect(layer, byId);
            floor = Math.min(floor, rect.bottom - this._s3dFooterMm(layer));
            items.push({ layer, rect });
        }
        return { items, lift: Number.isFinite(floor) ? -floor : 0, byId };
    }

    // Where `layer` stands: its own stage3d (an old center block moved to
    // the bottom middle, s3dResolve), or - with none - upright and flat at
    // its Show Look position, facing the audience, Z 0: X the middle of its
    // bottom edge, Y that edge's height (0 for the lowest screen, which
    // stands on the floor).
    _s3dPlacementOf(layer, layout) {
        const own = layer ? s3dResolve(layer, layer.stage3d) : null;
        if (own) return own;
        return this._s3dShowLookPlacement(layer, layout);
    }

    // The place Show Look gives `layer`, whatever it stores (the panel's
    // Reset position goes back to it).
    _s3dShowLookPlacement(layer, layout) {
        const lay = layout || this._s3dLayout();
        const rect = this._s3dShowRect(layer, lay.byId);
        return {
            x: round(rect.left + rect.w / 2, 3), y: round(rect.bottom + lay.lift, 3), z: 0,
            pitch: 0, yaw: 0, roll: 0, jointsCol: s3dBendJoints(layer), pivot: PIVOT,
        };
    }

    // 6 in when `layer` stands a footer on the stage, else 0 (s3dFooterMm).
    _s3dFooterMm(layer) {
        let slices = null;
        try {
            slices = typeof this.riggingStageSlices === 'function' ? this.riggingStageSlices(layer) : null;
        } catch (err) { slices = null; }
        return s3dFooterMm(layer, slices);
    }

    // The footer each placed screen of `project` (a history entry's show)
    // stands, by id: _s3dFooterMm read against that show, since a group's
    // footer row depends on its members as they stood then.
    _s3dFootersIn(project) {
        const out = new Map();
        const live = this.project;
        try {
            this.project = project;
            for (const l of (project && project.layers) || []) {
                if (this._s3dIsScreen(l) && l.stage3d) out.set(l.id, this._s3dFooterMm(l));
            }
        } finally {
            this.project = live;
        }
        return out;
    }

    // A FOOTER ADDED TO A SCREEN ALREADY PLACED IN 3D LIFTS ITS PANELS 6 in
    // (owner, 2026-11-09): the footer lands where the panels stood, and Y,
    // which reads the footer's foot, reads what it read before. Taken away,
    // the panels drop back by the same, so Y 0 is the panels' bottom again.
    // A header sits on top and moves nothing; a screen not yet placed
    // follows Show Look already. Run by updateLayers ahead of the history
    // entry: against that entry (the show before this edit), every placed
    // screen whose footer came or went while its place did not is moved,
    // along its own lean, so the point Y measures stays put. A screen whose
    // place the edit set itself is left as the edit put it, so running this
    // twice never lifts twice. Returns the screens it moved, which ride in
    // the edit's PUT and undo step.
    _s3dFollowFooters() {
        const layers = (this.project && this.project.layers) || [];
        const entry = Array.isArray(this.history) ? this.history[this.historyIndex] : null;
        const before = entry && entry.project;
        if (!before || !Array.isArray(before.layers) || !layers.some(l => l && l.stage3d)) return [];
        const was = new Map(before.layers.map(l => [l.id, l]));
        let feet = null;
        const out = [];
        for (const layer of layers) {
            if (!this._s3dIsScreen(layer) || !layer.stage3d) continue;
            const old = was.get(layer.id);
            if (!old || !old.stage3d) continue;
            const now = s3dResolve(layer, layer.stage3d);
            const prev = s3dResolve(old, old.stage3d);
            if (!now || !prev) continue;
            if (['x', 'y', 'z'].some(k => Math.abs(now[k] - prev[k]) > 1e-6)) continue;
            const footNow = this._s3dFooterMm(layer);
            if (!feet) feet = this._s3dFootersIn(before);
            const footWas = feet.get(layer.id) || 0;
            if (footNow === footWas) continue;
            const shown = s3dShown(old, prev, footWas);
            const next = s3dStoredFrom(layer, { ...now, x: shown.x, y: shown.y, z: shown.z }, footNow);
            layer.stage3d = s3dSanitize({ ...now, x: round(next.x, 3), y: round(next.y, 3), z: round(next.z, 3) });
            out.push(layer);
        }
        if (out.length) {
            sendClientLog('stage3d_footer_follow', { ids: out.map(l => l.id) });
            this._s3dSchedule();
        }
        return out;
    }

    // What the panel shows for `layer` placed at `p` (stored form): X, Y
    // and Z at the bottom middle of whatever is lowest - the footer's foot
    // when there is one (s3dDatumOffset).
    _s3dShownOf(layer, p) {
        return s3dShown(layer, p, this._s3dFooterMm(layer));
    }

    // THE GROUP'S OWN POINT (the owner, 2026-12-11: "a grouped screen
    // center point needs to be the center of it"). While `layer` moves with
    // its group, the panel's X, Y and Z are the middle of the WHOLE wall's
    // bottom edge, and a turn is about that point, the way a single
    // screen's are (footers count, so Y 0 is on the floor). It used to be
    // the picked screen's own middle, so X 0 on a two-screen wall centered
    // one half and left the wall off center.
    //
    // Worked out from where the screens stand, never stored, and the same
    // whichever of them is picked. It is measured in the wall's own frame,
    // not the stage's: a box squared to the stage round a turned wall
    // shifts as the wall turns, and the point with it.
    //   A wall that curves, or folds round a corner, as one joined piece:
    //     the middle of its length, facing the way it faces there
    //     (app-curve.js riggingWallMiddle), as on a curved screen.
    //   Any other group: it faces the way most of its screens do (the
    //     group's first on a tie, so a screen turned alone does not turn
    //     the reading), and the point is the middle of the box round them
    //     all in that frame, at its lowest edge.
    //
    // Returns { x, y, z, pitch, yaw, roll } as the panel shows them, `q`
    // the turn, `all` the screens that move, `at` their placements,
    // `members` the ids of those measured, `same` the ids of those facing
    // exactly the wall's way and `lead` the first of them. Null for a
    // screen on its own: ungrouped, or picked alone. A screen not on the
    // stage (hidden) moves along but is not measured.
    // `home`: where the point stands on Show Look, the wall flat.
    _s3dGroupFrame(layer, layout = null, home = false) {
        const peers = this._s3dMovesWith(layer);
        if (!peers.length) return null;
        const lay = layout || this._s3dLayout();
        const group = (this.project.groups || []).find(g => g && g.id === layer.group_id);
        const order = new Map(((group && group.layer_ids) || []).map((id, i) => [id, i]));
        const all = [layer, ...peers].sort((a, b) => order.get(a.id) - order.get(b.id));
        const onStage = new Set(lay.items.map(i => i.layer.id));
        const seen = all.filter(l => onStage.has(l.id));
        const members = seen.length ? seen : all;
        const at = new Map(all.map(l => [l.id, home ? { ...this._s3dShowLookPlacement(l, lay), jointsCol: {} } : this._s3dPlacementOf(l, lay)]));
        const turns = new Map(members.map(l => [l.id, quatFromPlacement(at.get(l.id))]));
        const wall = !home && typeof this.riggingWallMiddle === 'function' ? this.riggingWallMiddle(all[0]) : null;
        const facing = (turn) => members.filter(l => quatSame(turns.get(l.id), turn));
        let same = wall ? facing(wall.q) : [];
        if (!wall) {
            members.forEach(l => {
                const list = facing(turns.get(l.id));
                if (list.length > same.length) same = list;
            });
        }
        const lead = same.length ? same[0].id : null;
        const q = lead !== null ? turns.get(lead) : wall.q;
        const a = lead !== null ? at.get(lead) : anglesFromQuat(q);
        const angle = (k) => (lead !== null ? a[k] : round(wrap180(a[k]), 4));
        const o = at.get(members[0].id);
        const inv = quatInv(q);
        const local = (p) => quatRotate(inv, [p[0] - o.x, p[1] - o.y, p[2] - o.z]);
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        members.forEach(l => {
            const p = at.get(l.id), t = turns.get(l.id);
            s3dOutline(home ? { ...l, riggingCorners: [] } : l, p, this._s3dFooterMm(l)).forEach(c => {
                const r = quatRotate(t, c);
                const v = local([p.x + r[0], p.y + r[1], p.z + r[2]]);
                for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
            });
        });
        if (!lo.every(Number.isFinite)) return null;
        const mid = wall ? local(wall.p) : [(lo[0] + hi[0]) / 2, 0, (lo[2] + hi[2]) / 2];
        const r = quatRotate(q, [mid[0], lo[1], mid[2]]);
        return {
            x: round(o.x + r[0], 4), y: round(o.y + r[1], 4), z: round(o.z + r[2], 4),
            pitch: angle('pitch'), yaw: angle('yaw'), roll: angle('roll'),
            q, all, at, members: new Set(members.map(l => l.id)), same: new Set(same.map(l => l.id)), lead,
        };
    }

    // What the panel's six fields show: the group's own point and turn
    // while `layer` moves with its group, else the screen's.
    _s3dPanelShown(layer) {
        return this._s3dGroupFrame(layer) || this._s3dShownOf(layer, this._s3dPlacementOf(layer));
    }

    // An edit made in the panel's terms, planned: the point the fields show
    // goes where `shown` puts it and the wall turns about it, every screen
    // of a group carried as one piece. A screen facing the wall's way takes
    // the typed angles as they are, so 30 and back to 0 leaves no remainder.
    // Placements by id, as _s3dPlanEdit returns them; changes nothing.
    // `frame` is the group as it stood when the edit began (a drag on a
    // field keeps the one it started with).
    _s3dPlanShown(layer, shown, frame = this._s3dGroupFrame(layer)) {
        if (!frame) return this._s3dPlanEdit(layer, s3dStoredFrom(layer, shown, this._s3dFooterMm(layer)));
        const angles = ['pitch', 'yaw', 'roll'];
        const next = {};
        angles.forEach(k => { next[k] = round(wrap180(Number(shown[k]) || 0), 6); });
        const turned = angles.some(k => Math.abs(wrap180(next[k] - frame[k])) > 1e-9);
        const dq = turned ? quatMul(quatFromPlacement(next), quatInv(frame.q)) : null;
        const out = new Map();
        for (const l of frame.all) {
            const p = frame.at.get(l.id);
            const rel = [p.x - frame.x, p.y - frame.y, p.z - frame.z];
            const moved = dq ? quatRotate(dq, rel) : rel;
            const o = { ...p, x: round(shown.x + moved[0], 3), y: round(shown.y + moved[1], 3), z: round(shown.z + moved[2], 3) };
            if (dq) {
                const a = frame.same.has(l.id) ? next : anglesFromQuat(quatMul(dq, quatFromPlacement(p)));
                angles.forEach(k => { o[k] = round(wrap180(a[k]), 6); });
            }
            out.set(l.id, { layer: l, placed: s3dSanitize(o) });
        }
        return out;
    }

    // An edit made in the panel's terms, committed: that point stays where
    // the edit puts it (a turn or a curve leaves it where it was, so a
    // footer on the floor stays on the floor).
    _s3dCommitShown(layer, shown, action) {
        this._s3dCommitPlan(layer, () => this._s3dPlanShown(layer, shown), action);
    }

    // The other screens of `layer`'s group: a group stands, moves and turns
    // as one wall.
    _s3dGroupPeers(layer) {
        const p = this.project || {};
        if (!layer || layer.group_id == null) return [];
        const group = (p.groups || []).find(g => g && g.id === layer.group_id);
        const ids = new Set(group ? (group.layer_ids || []) : []);
        return (p.layers || []).filter(l => l !== layer && ids.has(l.id) && this._s3dIsScreen(l));
    }

    // 3D FOLLOWS THE LIST PICK (the owner, 2026-11-24, #125). One screen of
    // a group picked on its own in the Screens list (app-screen-groups.js
    // _listPickedMember) moves and turns on its own here too, as its X / Y
    // do on Pixel Map and Show Look: the panel's figures, a drag on the
    // stage, the handles, the arrow keys and G / R all carry that screen
    // alone, and nothing else in the group moves. Any other pick moves the
    // whole group.
    //
    // GROUP | THIS SCREEN (the owner, 2026-12-11: "a grouped screen needs
    // to be able to be adjusted in 3D by group or individual screens"). The
    // switch at the top of the panel shows that pick and makes it
    // (_s3dSetScope). On This screen a click on another screen of a group
    // in the view picks that one and the switch stays put (_s3dClick); this
    // takes the place of the click that picked the whole group again.
    //
    // A group that CURVES AS ONE WALL (app-curve.js, 2026-11-17) is the
    // exception (the owner, 2026-11-24, "refuse, say why"): its screens are
    // chained along one Curve, which the next lay would put a moved screen
    // back onto, so a screen of that wall picked in the list cannot move or
    // turn on its own. The note under the fields says so up front, and an
    // edit or a drag is refused in a red toast naming the way out
    // (_s3dCurvedPick); the screen stays where it stands.
    _s3dMovesAlone(layer) {
        const picked = typeof this._listPickedMember === 'function' ? this._listPickedMember() : null;
        return !!layer && picked === layer && !this._s3dCurvedPick(layer);
    }

    // The screens that go with `layer` when it moves or turns: the rest of
    // its group, or none when it is picked alone in the list. A screen
    // picked off a curved wall carries none either: it is refused alone
    // (_s3dHeld), and the rest of its wall stays where it stands.
    _s3dMovesWith(layer) {
        const picked = typeof this._listPickedMember === 'function' ? this._listPickedMember() : null;
        return layer && picked === layer ? [] : this._s3dGroupPeers(layer);
    }

    // The curved wall (app-curve.js _curveRow) a screen picked alone in the
    // Screens list stands on, which holds it in place; null when it is not
    // picked so, or its group does not curve as one wall.
    _s3dCurvedPick(layer) {
        const picked = typeof this._listPickedMember === 'function' ? this._listPickedMember() : null;
        if (!layer || picked !== layer || typeof this._curveRow !== 'function') return null;
        const row = this._curveRow(layer);
        if (!this._curveMulti(row) || !this.riggingCurveRowCurved(row)) return null;
        return row;
    }

    // Why a screen picked off a curved wall stays put, in plain words.
    _s3dCurvedWords(layer, row) {
        return _t('{wall} curves as one wall, so {name} cannot move or turn on its own. Turn the Curve off on the Header/Footer tab, or ungroup it, to move it alone.',
            { wall: this._curveWallName(row), name: layer.name || _t('This screen') });
    }

    // A screen a move cannot carry: a locked one, or one picked off a
    // curved wall.
    _s3dHeld(layer) {
        return this._layerLocked(layer) || !!this._s3dCurvedPick(layer);
    }

    // Says why `layers` stayed put: the locked ones in the locked error,
    // a screen picked off a curved wall in its own red toast.
    _s3dShowHeld(layers) {
        const list = (layers || []).filter(Boolean);
        const locked = list.filter(l => this._layerLocked(l));
        if (locked.length) {
            this._showLockedError(locked);
            return;
        }
        const curved = list.find(l => this._s3dCurvedPick(l));
        if (curved) {
            const words = this._s3dCurvedWords(curved, this._s3dCurvedPick(curved));
            sendClientLog('stage3d_curved_pick_refused', { id: curved.id });
            if (typeof this._toast === 'function') this._toast(words, true, 7000);
        }
    }

    // True when an edit of `layer` is refused (locked, or picked off a
    // curved wall), said in plain words.
    _s3dRefused(layer) {
        if (this._lockedRefused(layer)) return true;
        if (!this._s3dCurvedPick(layer)) return false;
        this._s3dShowHeld([layer]);
        return true;
    }

    // The switch pressed: 'one' picks the current screen alone, as a click
    // on its row in the Screens list does, 'group' lets that pick go.
    _s3dSetScope(scope) {
        const layer = this._s3dCurrentScreen();
        if (!layer || !this._s3dGroupPeers(layer).length) return;
        if (this._s3dState().nudge) this._s3dNudgeCommit();
        const one = scope === 'one';
        if (one === (this._listPickedMember() === layer)) return;
        sendClientLog('stage3d_scope', { scope: one ? 'one' : 'group', id: layer.id });
        this._listPickedLayerId = one ? layer.id : null;
        const sel = this._s3dSelectedIds();
        if (one && (sel.size !== 1 || !sel.has(layer.id))) {
            this.selectLayer(layer);
            if (typeof this.renderLayers === 'function') this.renderLayers();
        } else if (typeof this.loadLayerToInputs === 'function') {
            this.loadLayerToInputs();
        }
        if (window.canvasRenderer) window.canvasRenderer.render();
        this._s3dRefreshPanel(true);
        this._s3dSchedule();
    }

    _s3dCurrentScreen() {
        const l = this.currentLayer;
        return (l && (l.type || 'screen') === 'screen') ? l : null;
    }

    _s3dSelectedIds() {
        const ids = new Set();
        if (this.selectedLayerIds instanceof Set && this.selectedLayerIds.size) {
            this.selectedLayerIds.forEach(id => ids.add(id));
        } else if (this.currentLayer) {
            ids.add(this.currentLayer.id);
        }
        return ids;
    }

    // ── committing an edit ────────────────────────────────────────────────

    // `next` is the edited screen's new placement. Its group follows
    // rigidly: every peer is carried by the same move and turn about the
    // edited screen's bottom middle (a peer with no 3D place yet starts from its
    // Show Look one). Curves stay each screen's own. Changes nothing: the
    // placements by id, { layer, placed }, for a commit or a live preview
    // (a drag on a panel field, app-stage3d-panel.js).
    _s3dPlanEdit(layer, next, layout = null) {
        const lay = layout || this._s3dLayout();
        const prev = this._s3dPlacementOf(layer, lay);
        const placed = s3dSanitize(next);
        ['x', 'y', 'z'].forEach(k => { placed[k] = round(placed[k], 3); });
        ['pitch', 'yaw', 'roll'].forEach(k => { placed[k] = round(wrap180(placed[k]), 6); });
        const out = new Map([[layer.id, { layer, placed }]]);
        const turned = placed.pitch !== prev.pitch || placed.yaw !== prev.yaw || placed.roll !== prev.roll;
        const dq = turned ? quatMul(quatFromPlacement(placed), quatInv(quatFromPlacement(prev))) : null;
        for (const peer of this._s3dMovesWith(layer)) {
            const mp = this._s3dPlacementOf(peer, lay);
            const rel = [mp.x - prev.x, mp.y - prev.y, mp.z - prev.z];
            const moved = dq ? quatRotate(dq, rel) : rel;
            const o = { ...mp, x: round(placed.x + moved[0], 3), y: round(placed.y + moved[1], 3), z: round(placed.z + moved[2], 3) };
            if (dq) {
                const a = anglesFromQuat(quatMul(dq, quatFromPlacement(mp)));
                o.pitch = round(wrap180(a.pitch), 6);
                o.yaw = round(wrap180(a.yaw), 6);
                o.roll = round(wrap180(a.roll), 6);
            }
            out.set(peer.id, { layer: peer, placed: s3dSanitize(o) });
        }
        return out;
    }

    // An edit planned (`plan()` gives _s3dPlanEdit's or _s3dPlanShown's
    // map), saved: one updateLayers call, one undo step.
    //
    // A locked screen stays where it is, and a group with a locked member
    // counts as locked whole (app-cross-layer-paths.js _layerLocked), so
    // one check covers every peer below: the edit is refused, the screens
    // are named and the panel goes back to its figures.
    _s3dCommitPlan(layer, plan, action) {
        if (!layer) return;
        if (this._s3dRefused(layer)) {
            this._s3dRefreshPanel(true);
            return;
        }
        const changed = [];
        for (const { layer: l, placed } of plan().values()) {
            l.stage3d = placed;
            changed.push(l);
        }
        sendClientLog('stage3d_edit', { action, ids: changed.map(l => l.id), placed: layer.stage3d });
        this.updateLayers(changed, true, action);
        this._s3dSchedule();
        this._s3dRefreshPanel();
    }

    _s3dParseLength(raw) {
        return s3dParseLength(raw, this._s3dUnits(), evaluateMathExpression);
    }

    // Feet to the hundredth, meters to the mm. A hair under zero (a turn
    // rounded to the stored thousandth of a mm) reads 0, never -0.00.
    _s3dFormatLength(mm) {
        const v = Number(mm) || 0;
        const text = this._s3dUnits() === 'm' ? (v / 1000).toFixed(3) : (v / FT_MM).toFixed(2);
        return /^-0\.0+$/.test(text) ? text.slice(1) : text;
    }

    _s3dParseAngle(raw) {
        const text = String(raw == null ? '' : raw).replace(/°/g, '').trim();
        if (text === '') return null;
        const v = evaluateMathExpression(text);
        return Number.isFinite(v) ? v : null;
    }

    // Back to the Show Look place: the screen and its group lose their 3D
    // block (null, so the PUT carries the removal - the route drops the key).
    // A screen whose Curve is on keeps the Curve's angles: it stands at its
    // Show Look place, still curved; a curved group's row stands chained
    // from there, its middle where the flat row's middle stands.
    _s3dReset() {
        const layer = this._s3dCurrentScreen();
        if (!layer) return;
        if (this._s3dCurvedPick(layer)) {
            this._s3dShowHeld([layer]);
            return;
        }
        const pick = this._writableLayers([layer, ...this._s3dMovesWith(layer)]);
        const all = pick.filter(l => l.stage3d);
        const layout = this._s3dLayout();
        const back = () => all.forEach(l => {
            const own = s3dResolve(l, l.stage3d);
            l.stage3d = own && s3dCurveOn(l) && Object.keys(own.jointsCol).length
                ? { ...this._s3dShowLookPlacement(l, layout), jointsCol: own.jointsCol } : null;
        });
        // A curved group's screens stand chained again from their Show Look
        // places, still curved, and a group with a corner and no Curve
        // stands joined round the fold, its screens never placed in 3D
        // too, as a show saved before the fold joined it may have them
        // (app-curve.js riggingCurveResetRows).
        if (typeof this.riggingCurveResetRows === 'function') {
            this.riggingCurveResetRows(all, back, pick).forEach(l => { if (!all.includes(l)) all.push(l); });
        } else {
            back();
        }
        if (!all.length) return;
        this._s3dPickCorner(null);
        this.updateLayers(all, true, 'Reset 3D Placement');
        this._s3dSchedule();
        this._s3dRefreshPanel();
    }

    // ── the panel ─────────────────────────────────────────────────────────

    // The 3D panel's own length unit (ft | m beside Position): the show's
    // pick when it made one, else the show's unit (its cable unit) - a new
    // show and an old one start there. Nothing else in the show follows it.
    _s3dUnits() {
        const st = this._s3dState();
        if (st.epoch !== null && st.epoch === (this._projectEpoch || 0)) return st.units;
        return this._s3dShowUnits();
    }

    _s3dShowUnits() {
        const p = this.project || {};
        if (p.stage3dUnits === 'm' || p.stage3dUnits === 'ft') return p.stage3dUnits;
        const unit = typeof this.cableUnit === 'function' ? this.cableUnit() : p.cableUnit;
        return unit === 'm' ? 'm' : 'ft';
    }

    _s3dWire() {
        const st = this._s3dState();
        if (st.wired) return;
        st.wired = true;
        const on = (id, ev, fn) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener(ev, fn);
        };
        // The figure fields, the reset icons, the Curve link and the corner
        // picker (app-stage3d-panel.js).
        this._s3dWirePanel();
        on('s3d-reset', 'click', () => this._s3dReset());
        document.querySelectorAll('[data-s3d-units]').forEach(btn => {
            btn.addEventListener('click', () => this._s3dSetUnits(btn.dataset.s3dUnits));
        });
        document.querySelectorAll('[data-s3d-scope]').forEach(btn => {
            btn.addEventListener('click', () => this._s3dSetScope(btn.dataset.s3dScope));
        });
        on('s3d-mode-persp', 'click', () => this._s3dSetMode('perspective'));
        on('s3d-mode-ortho', 'click', () => this._s3dSetMode('ortho'));
        document.querySelectorAll('[data-s3d-view]').forEach(btn => {
            btn.addEventListener('click', () => this._s3dPreset(btn.dataset.s3dView));
        });
        on('s3d-fit', 'click', () => this._s3dFit(true, null, { animate: true }));
        on('s3d-home', 'click', () => this._s3dHome());
        on('s3d-tool-move', 'click', () => this._s3dSetTool('move'));
        on('s3d-tool-rotate', 'click', () => this._s3dSetTool('rotate'));
        on('s3d-grid', 'click', () => this._s3dSetGrid(!this._s3dState().grid));
        on('s3d-bars', 'click', () => this._s3dSetBars(!this._s3dState().bars));
        on('s3d-corners', 'click', () => this._s3dSetCorners(!this._s3dState().corners));
    }

    // Values only - the fields are never rebuilt, and the one being typed in
    // (or dragged) is left alone (`force` rewrites it too, after a value it
    // refused).
    _s3dRefreshPanel(force = false) {
        const st = this._s3dState();
        const layer = this._s3dCurrentScreen();
        const units = this._s3dUnits();
        const byId = (id) => document.getElementById(id);
        document.querySelectorAll('[data-s3d-unit]').forEach(el => { el.textContent = units; });
        document.querySelectorAll('[data-s3d-units]').forEach(el => {
            el.classList.toggle('active', el.dataset.s3dUnits === units);
        });
        const persp = byId('s3d-mode-persp'), ortho = byId('s3d-mode-ortho'), grid = byId('s3d-grid');
        const isOrtho = st.camera && st.camera === st.ortho;
        if (persp) persp.classList.toggle('active', !isOrtho);
        if (ortho) ortho.classList.toggle('active', !!isOrtho);
        if (grid) grid.classList.toggle('active', st.grid !== false);
        const bars = byId('s3d-bars');
        if (bars) bars.classList.toggle('active', st.bars !== false);
        const addCorners = byId('s3d-corners');
        if (addCorners) {
            addCorners.classList.toggle('active', st.corners === true);
            addCorners.setAttribute('aria-pressed', st.corners === true ? 'true' : 'false');
        }
        const tool = st.tool === 'rotate' ? 'rotate' : 'move';
        const move = byId('s3d-tool-move'), turn = byId('s3d-tool-rotate');
        if (move) move.classList.toggle('active', tool === 'move');
        if (turn) turn.classList.toggle('active', tool === 'rotate');
        const none = byId('s3d-none'), fields = byId('s3d-fields');
        if (none) none.hidden = !!layer;
        if (fields) fields.hidden = !layer;
        if (!layer) {
            this._s3dPickCorner(null);
            return;
        }
        const p = this._s3dPlacementOf(layer);
        // Several screens picked: the figures they share, blank where they
        // differ (app-stage3d-panel.js _s3dMultiUnits).
        const multi = this._s3dMultiUnits();
        const shown = multi ? this._s3dMultiShown(multi) : this._s3dPanelShown(layer);
        const peers = this._s3dGroupPeers(layer);
        const group = peers.length ? (this.project.groups || []).find(g => g && g.id === layer.group_id) : null;
        // Group | This screen, for a grouped screen only: the pick the
        // Screens list makes (_listPickedMember). `st.one` keeps it while
        // no grouped screen is picked, so a click on the floor or on a
        // loose screen between two screens of a group leaves it be.
        const one = !!group && this._listPickedMember() === layer;
        if (group) st.one = one;
        const scope = byId('s3d-scope');
        if (scope) scope.hidden = !group;
        document.querySelectorAll('[data-s3d-scope]').forEach(el => {
            const lit = (el.dataset.s3dScope === 'one') === one;
            el.classList.toggle('active', lit);
            el.setAttribute('aria-pressed', lit ? 'true' : 'false');
        });
        const name = byId('s3d-screen-name');
        // (the screens drawn on the stage that move: a hidden one is not counted)
        const moving = multi ? multi.reduce((n, u) => n + u.shown, 0) : 0;
        if (name) {
            const lone = multi && multi.length === 1 && multi[0].all.length === 1 ? multi[0].layer : null;
            name.textContent = multi ? (lone ? (lone.name || _t('Screen')) : _tn('{n} screens', '{n} screens', moving))
                : (group && !one ? (group.name || _t('Group')) : (layer.name || _t('Screen')));
        }
        const note = byId('s3d-group-note');
        if (note) {
            // A screen picked alone: the words Pixel Map and Show Look show
            // under their X / Y (_groupMoveOneWords), or why a screen of a
            // curved wall stays put (_s3dCurvedPick).
            const curved = group ? this._s3dCurvedPick(layer) : null;
            const alone = group && !curved && this._s3dMovesAlone(layer);
            let text = '';
            if (multi) {
                text = multi.some(u => u.all.length > 1)
                    ? _t('Each one takes the figures. A group moves whole, from the middle of its bottom edge.')
                    : _t('Each one takes the figures.');
            } else if (curved) text = this._s3dCurvedWords(layer, curved);
            else if (alone) text = `${this._groupMoveOneWords(layer)}.`;
            else if (group) text = _t('Moves the whole group, from the middle of its bottom edge.');
            note.hidden = !text;
            note.textContent = text;
            note.dataset.groupMove = multi ? 'several' : (curved ? 'held' : (alone ? 'one' : (group ? 'group' : '')));
        }
        this._s3dPanelFigures(shown, force);
        this._s3dPanelReadouts(layer, p);
    }

    _s3dGridCounts(layer) {
        const cols = new Set(), rows = new Set();
        for (const p of (layer && layer.panels) || []) {
            cols.add(Number(p.col) || 0);
            rows.add(Number(p.row) || 0);
        }
        return { cols: cols.size, rows: rows.size };
    }

    // ── the view's own state: camera, units, grid ─────────────────────────

    // A project opened, or a new one started (resetHistory bumps the epoch):
    // its saved camera, units and grid take over. Within one project the
    // view's state is this machine's - an undo that put back an older camera
    // in the project copy is quietly given the current one again.
    _s3dAdoptViewState() {
        const st = this._s3dState();
        const p = this.project || {};
        const epoch = this._projectEpoch || 0;
        if (st.epoch !== epoch) {
            st.epoch = epoch;
            st.units = this._s3dShowUnits();
            st.grid = p.stage3dGrid !== false;
            st.bars = p.stage3dBars !== false;
            st.corners = p.stage3dCorners === true;
            st.corner = null;
            st.one = false;
            st.cam = (p.stage3dCamera && Array.isArray(p.stage3dCamera.position)
                && Array.isArray(p.stage3dCamera.target)) ? JSON.parse(JSON.stringify(p.stage3dCamera)) : null;
            // Applied by the next stage sync, once the library is in.
            st.needsCam = !!st.cam;
            st.needsFit = !st.cam;
            // Another show: its screens may carry the ids of this one's, so
            // nothing drawn for the old show is kept - every mesh and
            // picture is built again from the new one.
            for (const e of st.entries.values()) { e.texKey = ''; e.geoKey = ''; e.barsKey = ''; }
            if (!st.whyNext) st.whyNext = 'project opened';
            return;
        }
        if (st.cam && JSON.stringify(p.stage3dCamera) !== JSON.stringify(st.cam)) {
            p.stage3dCamera = JSON.parse(JSON.stringify(st.cam));
        }
        if ((p.stage3dUnits === 'm' || p.stage3dUnits === 'ft') && p.stage3dUnits !== st.units) p.stage3dUnits = st.units;
        if (p.stage3dGrid !== undefined && p.stage3dGrid !== st.grid) p.stage3dGrid = st.grid;
        if (p.stage3dBars !== undefined && p.stage3dBars !== st.bars) p.stage3dBars = st.bars;
        if (p.stage3dCorners !== undefined && p.stage3dCorners !== st.corners) p.stage3dCorners = st.corners;
    }

    _s3dPutView(body) {
        return fetch('/api/project/stage3d', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        }).catch(() => {});
    }

    _s3dSetUnits(units) {
        if (units !== 'ft' && units !== 'm') return;
        const st = this._s3dState();
        this._s3dAdoptViewState();
        st.units = units;
        if (this.project) this.project.stage3dUnits = units;
        this._s3dPutView({ units });
        this._s3dRefreshPanel(true);
        st.gridKey = '';
        this._s3dSchedule();
    }

    _s3dSetGrid(on) {
        const st = this._s3dState();
        this._s3dAdoptViewState();
        st.grid = !!on;
        if (this.project) this.project.stage3dGrid = st.grid;
        this._s3dPutView({ grid: st.grid });
        st.gridKey = '';
        this._s3dRefreshPanel();
        this._s3dSchedule();
    }

    // The header and footer bars shown or hidden on the stage: view state,
    // saved with the show beside the grid switch, never an undo step.
    _s3dSetBars(on) {
        const st = this._s3dState();
        this._s3dAdoptViewState();
        st.bars = !!on;
        if (this.project) this.project.stage3dBars = st.bars;
        this._s3dPutView({ bars: st.bars });
        for (const e of st.entries.values()) if (e.barGroup) e.barGroup.visible = st.bars;
        this._s3dRefreshPanel();
        this._s3dRequestRender();
    }

    // Add corners (owner, 2026-11-18: "add a toggle that needs to be enabled
    // to allow for adding corners. That way the lines dont show up by
    // default"): off, a click on the selected screen only selects, and no
    // corner spot is marked; on, a click on a seam or a panel's middle
    // offers a corner (_s3dClick). View state saved with the show beside
    // Grid and Bars, never an undo step; a show that never turned it on
    // opens with it off.
    _s3dSetCorners(on) {
        const st = this._s3dState();
        this._s3dAdoptViewState();
        st.corners = !!on;
        if (this.project) this.project.stage3dCorners = st.corners;
        this._s3dPutView({ corners: st.corners });
        if (!st.corners) this._s3dPickCorner(null);
        sendClientLog('stage3d_corners', { on: st.corners });
        this._s3dRefreshPanel();
        if (st.root) this._s3dHighlight(this._s3dTokens());
        this._s3dRequestRender();
    }

    _s3dCameraState() {
        const st = this._s3dState();
        if (!st.camera || !st.controls) return null;
        const r = (v) => round(v, 2);
        const pos = st.camera.position, tgt = st.controls.target;
        return {
            mode: st.camera === st.ortho ? 'ortho' : 'perspective',
            position: [r(pos.x), r(pos.y), r(pos.z)],
            target: [r(tgt.x), r(tgt.y), r(tgt.z)],
            zoom: round(st.camera === st.ortho ? st.ortho.zoom : 1, 4),
        };
    }

    _s3dSaveCameraSoon() {
        const st = this._s3dState();
        if (st.saveTimer) clearTimeout(st.saveTimer);
        st.saveTimer = setTimeout(() => this._s3dSaveCamera(), 400);
    }

    _s3dSaveCamera() {
        const st = this._s3dState();
        st.saveTimer = null;
        const cam = this._s3dCameraState();
        if (!cam) return;
        st.cam = cam;
        if (this.project) this.project.stage3dCamera = JSON.parse(JSON.stringify(cam));
        this._s3dPutView({ camera: cam });
    }

    // A camera move still waiting on its timer, saved now. The guides call
    // this as a step settles, so the show a step leaves holds the camera
    // however fast the step ran (quickstart.js appSettled).
    _s3dFlushCamera() {
        const st = this._s3dState();
        // A camera still gliding to a view lands there first.
        this._s3dEndCameraMove(true);
        if (!st.saveTimer) return;
        clearTimeout(st.saveTimer);
        this._s3dSaveCamera();
    }

    // A camera move still waiting, dropped: the project it belonged to has
    // just been replaced, and it must not land on the one that came back.
    _s3dDropPendingCamera() {
        const st = this._s3dState();
        this._s3dEndCameraMove(false);
        if (st.saveTimer) clearTimeout(st.saveTimer);
        st.saveTimer = null;
    }

    _s3dApplyCamera(cam) {
        const st = this._s3dState();
        if (!st.T || !cam) return;
        this._s3dEndCameraMove(false);
        const ortho = cam.mode === 'ortho';
        const pos = cam.position, tgt = cam.target;
        st.camera = ortho ? st.ortho : st.persp;
        st.camera.position.set(pos[0], pos[1], pos[2]);
        if (st.controls) {
            st.controls.object = st.camera;
            st.controls.target.set(tgt[0], tgt[1], tgt[2]);
        }
        const dist = Math.hypot(pos[0] - tgt[0], pos[1] - tgt[1], pos[2] - tgt[2]) || 10000;
        st.orthoHalf = dist * Math.tan(st.persp.fov * DEG / 2);
        st.ortho.zoom = ortho ? (Number(cam.zoom) > 0 ? Number(cam.zoom) : 1) : 1;
        st.camera.lookAt(tgt[0], tgt[1], tgt[2]);
        this._s3dFrameCameras();
        if (st.controls) st.controls.update();
        this._s3dRefreshPanel();
        this._s3dRequestRender();
    }

    _s3dSetMode(mode) {
        const st = this._s3dState();
        if (!st.T || !st.controls) return;
        const want = mode === 'ortho' ? st.ortho : st.persp;
        if (st.camera === want) return;
        this._s3dEndCameraMove(true);
        const tgt = st.controls.target.clone();
        const from = st.camera.position.clone();
        let dir = from.clone().sub(tgt);
        let dist = dir.length() || 10000;
        if (want === st.ortho) {
            st.orthoHalf = dist * Math.tan(st.persp.fov * DEG / 2);
            st.ortho.zoom = 1;
        } else {
            dist = (st.orthoHalf / Math.tan(st.persp.fov * DEG / 2)) / (st.ortho.zoom || 1);
        }
        dir = dir.normalize().multiplyScalar(dist);
        want.position.copy(tgt).add(dir);
        want.up.copy(st.camera.up);
        st.camera = want;
        st.controls.object = want;
        want.lookAt(tgt);
        this._s3dFrameCameras();
        st.controls.update();
        this._s3dRefreshPanel();
        this._s3dRequestRender();
        this._s3dSaveCameraSoon();
    }

    // Both cameras' projections from the viewport's shape.
    _s3dFrameCameras() {
        const st = this._s3dState();
        const view = document.getElementById('s3d-view');
        const w = (view && view.clientWidth) || 800, h = (view && view.clientHeight) || 600;
        const aspect = w / Math.max(1, h);
        st.persp.aspect = aspect;
        st.persp.updateProjectionMatrix();
        const half = Math.max(100, st.orthoHalf || 5000);
        st.ortho.left = -half * aspect;
        st.ortho.right = half * aspect;
        st.ortho.top = half;
        st.ortho.bottom = -half;
        st.ortho.updateProjectionMatrix();
    }

    _s3dResize() {
        const st = this._s3dState();
        if (!st.renderer) return;
        const view = document.getElementById('s3d-view');
        if (!view || !view.clientWidth || !view.clientHeight) return;
        st.renderer.setSize(view.clientWidth, view.clientHeight, false);
        this._s3dFrameCameras();
        this._s3dRequestRender();
    }

    // Every screen's world box (or only the screens in `ids`), or a 10 m
    // stage round the origin with none.
    _s3dWorldBox(ids = null) {
        const st = this._s3dState();
        const T = st.T;
        const box = new T.Box3();
        st.root.updateMatrixWorld(true);
        for (const e of st.entries.values()) {
            if (ids && !ids.has(e.id)) continue;
            if (e.front && e.front.geometry) box.expandByObject(e.front);
        }
        if (box.isEmpty()) box.set(new T.Vector3(-5000, 0, -5000), new T.Vector3(5000, 3000, 5000));
        return box;
    }

    // Frame every screen (or only `opts.ids`), looking along `dir` (from the
    // target toward the camera) - the current direction when none is given.
    // `opts.animate` glides there (app-stage3d-nav.js _s3dCameraTo); the
    // opening fit and a restored show jump.
    _s3dFit(save = false, dir = null, opts = {}) {
        const st = this._s3dState();
        if (!st.T || !st.controls) {
            if (st.T) st.needsFit = true;
            return;
        }
        this._s3dEndCameraMove(false);
        const pose = this._s3dFitPose(dir, st.persp.aspect || 1, opts.ids || null);
        st.camera.up.set(0, 1, 0);
        this._s3dCameraTo(pose, { animate: !!opts.animate, save });
    }

    // Where _s3dFit puts the camera for a view `aspect` wide (width over
    // height): every screen (or only `ids`) in frame, looking along `dir`
    // (the current direction when none is given). The 3D PNG frames its
    // preset views with this too (app-stage3d-png.js), so a picture of the
    // Front view is the Front view.
    _s3dFitPose(dir, aspect, ids = null) {
        const st = this._s3dState();
        const T = st.T;
        const box = this._s3dWorldBox(ids);
        const centre = box.getCenter(new T.Vector3());
        const radius = Math.max(500, box.getSize(new T.Vector3()).length() / 2);
        let look = dir ? dir.clone() : st.camera.position.clone().sub(st.controls.target);
        if (look.lengthSq() < 1e-6) look = new T.Vector3(0.35, 0.3, 1);
        look.normalize();
        const fov = st.persp.fov * DEG;
        const fit = radius / Math.sin(Math.min(fov, 2 * Math.atan(Math.tan(fov / 2) * (aspect || 1))) / 2);
        return {
            target: centre.clone(),
            position: centre.clone().add(look.multiplyScalar(fit * 0.9)),
            orthoHalf: radius * 0.95, zoom: 1,
        };
    }

    _s3dPreset(name) {
        const st = this._s3dState();
        if (!st.T || !st.controls) return;
        const T = st.T;
        const d = S3D_VIEW_DIRS[name];
        if (!d) return;
        sendClientLog('stage3d_view', { view: name });
        this._s3dFit(true, new T.Vector3(d[0], d[1], d[2]), { animate: true });
    }

    // ── the stage ─────────────────────────────────────────────────────────

    _s3dTokens() {
        const cs = getComputedStyle(document.documentElement);
        const read = (name, fallback) => (cs.getPropertyValue(name) || '').trim() || fallback;
        return {
            canvas: read('--ps-canvas', '#1b1b1b'),
            accent: read('--ps-accent', '#e22330'),
            minor: read('--ps-tile', '#3c3c3c'),
            major: read('--ps-control-hi', '#545454'),
        };
    }

    _s3dSync() {
        const st = this._s3dState();
        // This sync is the one a scheduled one would make: a tab switch
        // asked for both (the library's load and the debounce) and built
        // the stage three times over.
        if (st.timer) {
            clearTimeout(st.timer);
            st.timer = null;
        }
        if (!st.active) return;
        if (!st.T) {
            this._s3dRefreshPanel();
            return;
        }
        this._s3dAdoptViewState();
        st.why = this._s3dSyncWhy();
        const layout = this._s3dLayout();
        const seen = new Set();
        for (const item of layout.items) {
            seen.add(item.layer.id);
            const had = st.entries.get(item.layer.id);
            if (had) had.paintedNow = false;
            this._s3dUpdateEntry(item.layer, this._s3dPlacementOf(item.layer, layout));
        }
        if (st.why === 'tab switch' || st.why === 'project opened') {
            // What the view shows on entering 3D or on a show opening: each
            // screen, its canvas, and whether its texture was drawn again or
            // kept.
            sendClientLog('stage3d_view', {
                screens: layout.items.map(({ layer }) => {
                    const e = st.entries.get(layer.id);
                    return { id: layer.id, name: layer.name || '', canvas: layer.canvas_id || null,
                        texture: e && e.paintedNow ? 'rebuilt' : 'reused', size: e && e.texSize ? e.texSize : null };
                }),
            });
        }
        st.why = null;
        const dropped = [...st.entries.keys()].filter(id => !seen.has(id));
        for (const id of dropped) this._s3dDropEntry(id);
        this._s3dLogSync(layout, dropped);
        if (st.corner && !st.entries.has(st.corner.layerId)) this._s3dPickCorner(null);
        const tokens = this._s3dTokens();
        if (st.renderer) st.renderer.setClearColor(tokens.canvas, 1);
        this._s3dHighlight(tokens);
        this._s3dHandlesSync();
        this._s3dGrid(tokens);
        if (st.needsCam) {
            st.needsCam = false;
            this._s3dApplyCamera(st.cam);
        }
        if (st.needsFit && st.controls) {
            st.needsFit = false;
            this._s3dFit(false, new st.T.Vector3(0.35, 0.3, 1));
        }
        this._s3dRefreshPanel();
        this._s3dRequestRender();
    }

    // What the stage holds, in the log when it changes (render_3d_sync):
    // its screens, the ones added and dropped (deleted, or hidden), how
    // many stand where Show Look puts them (no 3D place of their own yet),
    // and what the graphics card allows. Never per sync.
    _s3dLogSync(layout, dropped) {
        const st = this._s3dState();
        const ids = layout.items.map(({ layer }) => layer.id);
        let unplaced = 0;
        for (const id of ids) {
            const e = st.entries.get(id);
            if (e && !e.stored) unplaced += 1;
        }
        const was = st.syncSeen || { ids: [], unplaced: -1, names: new Map(), sig: null };
        const sig = ids.join(',') + '|' + unplaced;
        if (sig === was.sig) return;
        const names = new Map(layout.items.map(({ layer }) => [layer.id, `${layer.name || 'Screen'} (#${layer.id})`]));
        st.syncSeen = { ids, unplaced, sig, names };
        const before = new Set(was.ids);
        const added = ids.filter(id => !before.has(id));
        const layers = (this.project && this.project.layers) || [];
        const gone = (dropped && dropped.length ? dropped : was.ids.filter(id => !ids.includes(id))).map(id => {
            const live = layers.find(l => l && l.id === id);
            return { id, name: was.names.get(id) || `#${id}`, why: live ? 'hidden' : 'deleted' };
        });
        const maxTex = st.renderer && st.renderer.capabilities ? st.renderer.capabilities.maxTextureSize : null;
        const parts = [`3D: ${ids.length} screen${ids.length === 1 ? '' : 's'}`];
        if (added.length && was.sig) parts.push(`${added.length} added`);
        if (gone.length) parts.push(`${gone.length} dropped (${[...new Set(gone.map(g => g.why))].join(', ')})`);
        if (unplaced) parts.push(`${unplaced} at their Show Look place`);
        sendClientLog('render_3d_sync', {
            screens: ids.length, added: added.slice(0, 8).map(id => names.get(id)),
            dropped: gone.slice(0, 8), unplaced, webgl: !!st.renderer, maxTextureSize: maxTex,
        }, { area: '3d', msg: parts.join(', ') });
    }

    _s3dDropEntry(id) {
        const st = this._s3dState();
        const e = st.entries.get(id);
        if (!e) return;
        st.root.remove(e.obj);
        if (e.geo) e.geo.dispose();
        if (e.lineGeo) e.lineGeo.dispose();
        if (e.labelGeo) e.labelGeo.dispose();
        if (e.tex) e.tex.dispose();
        e.texAlloc = null;
        if (e.labelTex) e.labelTex.dispose();
        if (e.seam) { e.seam.geometry.dispose(); e.seam.material.dispose(); }
        this._s3dDropBars(e);
        [e.frontMat, e.backMat, e.lineMat, e.labelMat].forEach(m => { if (m) m.dispose(); });
        st.entries.delete(id);
    }

    _s3dUpdateEntry(layer, placement) {
        const st = this._s3dState();
        const T = st.T;
        let e = st.entries.get(layer.id);
        if (!e) {
            e = { id: layer.id, obj: new T.Group(), geoKey: '', texKey: '' };
            e.frontMat = new T.MeshBasicMaterial({ color: 0xffffff, side: T.FrontSide });
            e.backMat = new T.MeshLambertMaterial({ color: 0x2c2c2c, side: T.BackSide });
            e.lineMat = new T.LineBasicMaterial({ color: 0x0a0a0a, transparent: true, opacity: 0.9 });
            // The screen's writing (_s3dPaint's label pass) on a sheet of its
            // own over the seams: see _s3dBuildMesh.
            e.labelMat = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, side: T.FrontSide });
            e.obj.userData.layerId = layer.id;
            st.root.add(e.obj);
            st.entries.set(layer.id, e);
        }
        const geoKey = JSON.stringify([
            (layer.panels || []).map(p => [p.row, p.col, p.x, p.y, p.width, p.height, !!p.hidden, !!p.blank]),
            layer.panel_width_mm, layer.panel_height_mm, layer.cabinet_width, layer.cabinet_height,
            placement.jointsCol,
            s3dCleanCorners(layer.riggingCorners).map(c => [c.at, c.side]),
            // where the corners fold from (the Curve's build-from point)
            s3dCornerAnchor(layer, Number(layer.columns) || 1),
        ]);
        if (e.geoKey !== geoKey) {
            e.geoKey = geoKey;
            this._s3dBuildMesh(e, layer, placement);
        }
        // A neighbor's bar across a group's seam stands partly on this
        // screen: the slices (riggingStageSlices) carry it.
        const slices = typeof this.riggingStageSlices === 'function' ? this.riggingStageSlices(layer) : null;
        const barsKey = JSON.stringify([geoKey, slices, layer.riggingBars, layer.riggingFooterBars,
            layer.riggingColor, layer.riggingTextColor]);
        if (e.barsKey !== barsKey) {
            e.barsKey = barsKey;
            this._s3dBuildBars(e, layer, slices);
        }
        if (e.barGroup) e.barGroup.visible = st.bars !== false;
        const texKey = this._s3dTexKey(layer);
        if (e.texKey !== texKey) {
            const first = !e.texKey;
            e.texKey = texKey;
            // which of the screen's saved fields changed, for the paint's
            // line: "3D repainted ... (color1)"
            const parts = this._s3dTexParts(layer);
            e.paintReason = e.texParts
                ? Object.keys({ ...e.texParts, ...parts }).filter(k => e.texParts[k] !== parts[k]).sort()
                : ['new'];
            e.texParts = parts;
            this._s3dPaint(e, layer, first && st.why !== 'tab switch' ? 'new screen' : (st.why || 'edit'));
        }
        e.placement = placement;
        e.footerMm = this._s3dFooterMm(layer);
        e.datumOff = s3dDatumOffset(layer, placement, e.footerMm);
        e.stored = !!s3dSanitize(layer.stage3d);
        e.name = layer.name;
        if (!(st.drag && st.drag.active && st.drag.starts.has(layer.id))) {
            e.obj.position.set(placement.x, placement.y, placement.z);
            e.obj.rotation.set(placement.pitch * DEG, placement.yaw * DEG, placement.roll * DEG, 'YXZ');
        }
    }

    // One BufferGeometry per screen: a quad per cabinet with its UVs on the
    // screen's drawing, shared by the front (the drawing) and the back (dark
    // gray) meshes; the seams are line pairs a hair in front of each face.
    _s3dBuildMesh(e, layer, placement) {
        const st = this._s3dState();
        const T = st.T;
        const built = s3dBuild(layer, placement);
        e.built = built;
        const n = built.quads.length;
        const pos = new Float32Array(n * 12);
        const uv = new Float32Array(n * 8);
        const idx = new Uint32Array(n * 6);
        const lines = new Float32Array(n * 2 * 8 * 3);
        const over = new Float32Array(n * 12);
        const b = built.bounds;
        const off = 2;   // mm, seams off the faces
        const labelOff = 5;   // mm, the writing off the front face
        built.quads.forEach((q, i) => {
            const corners = [q.tl, q.tr, q.br, q.bl];
            corners.forEach((c, k) => pos.set(c, i * 12 + k * 3));
            const [x, y, w, h] = q.px;
            const u0 = (x - b.x) / b.w, u1 = (x + w - b.x) / b.w;
            const v0 = 1 - (y - b.y) / b.h, v1 = 1 - (y + h - b.y) / b.h;
            uv.set([u0, v0, u1, v0, u1, v1, u0, v1], i * 8);
            const base = i * 4;
            idx.set([base + 3, base + 2, base + 1, base + 3, base + 1, base], i * 6);
            const nrm = norm(cross(sub(q.br, q.bl), sub(q.tr, q.bl)));
            q.normal = nrm;
            corners.forEach((c, k) => over.set([c[0] + nrm[0] * labelOff, c[1] + nrm[1] * labelOff,
                c[2] + nrm[2] * labelOff], i * 12 + k * 3));
            let li = i * 48;
            for (const sign of [1, -1]) {
                const lift = (c) => [c[0] + nrm[0] * off * sign, c[1] + nrm[1] * off * sign, c[2] + nrm[2] * off * sign];
                for (let k = 0; k < 4; k++) {
                    lines.set(lift(corners[k]), li); li += 3;
                    lines.set(lift(corners[(k + 1) % 4]), li); li += 3;
                }
            }
        });
        if (e.geo) e.geo.dispose();
        if (e.lineGeo) e.lineGeo.dispose();
        if (e.labelGeo) e.labelGeo.dispose();
        e.geo = new T.BufferGeometry();
        e.geo.setAttribute('position', new T.BufferAttribute(pos, 3));
        e.geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
        e.geo.setIndex(new T.BufferAttribute(idx, 1));
        e.geo.computeBoundingBox();
        e.geo.computeBoundingSphere();
        e.lineGeo = new T.BufferGeometry();
        e.lineGeo.setAttribute('position', new T.BufferAttribute(lines, 3));
        // The screen's writing - name plate, sizes, corner readouts - on
        // the same cabinets 5 mm proud of the front: over the seam lines
        // (2 mm) and a picked corner spot's strip (4 mm), so the seams never cross
        // a label (Matt, 2026-11-09). It is depth tested, so a screen truly
        // in front of this one still hides it, writes no depth, and is
        // drawn after the seams (renderOrder); never picked.
        e.labelGeo = new T.BufferGeometry();
        e.labelGeo.setAttribute('position', new T.BufferAttribute(over, 3));
        e.labelGeo.setAttribute('uv', new T.BufferAttribute(uv, 2));
        e.labelGeo.setIndex(new T.BufferAttribute(idx, 1));
        e.labelGeo.computeBoundingSphere();
        if (!e.front) {
            e.front = new T.Mesh(e.geo, e.frontMat);
            e.back = new T.Mesh(e.geo, e.backMat);
            e.lines = new T.LineSegments(e.lineGeo, e.lineMat);
            e.labels = new T.Mesh(e.labelGeo, e.labelMat);
            e.labels.renderOrder = 2;
            e.labels.visible = !!e.labelMat.map;
            [e.front, e.back].forEach(m => { m.userData.layerId = e.id; });
            e.obj.add(e.front, e.back, e.lines, e.labels);
        } else {
            e.front.geometry = e.geo;
            e.back.geometry = e.geo;
            e.lines.geometry = e.lineGeo;
            e.labels.geometry = e.labelGeo;
        }
        e.seamKey = '';
        // for the paint's line: the cabinets as quads, the corners folded,
        // and the Curve's joints held to its limit
        let clamped = 0;
        const raw = layer.stage3d && layer.stage3d.jointsCol;
        if (raw && typeof raw === 'object') {
            Object.values(raw).forEach(v => {
                const x = Number(v);
                if (Number.isFinite(x) && Math.abs(x) > JOINT_LIMIT) clamped += 1;
            });
        }
        e.meshInfo = { quads: n, folds: s3dCornersOn(layer, built.colLen.length).length, clamped };
        e.meshNew = true;
    }

    // The screen's header and footer bars (s3dBarRows): one mesh per row,
    // its own drawing in the screen's bar and text colors with each bar's
    // size on it, the back the cabinets' dark gray. Children of the
    // screen's group, so they move, turn and curve with it; never picked,
    // so a click on a bar does not land on a cabinet or a seam.
    _s3dBuildBars(e, layer, slices) {
        const st = this._s3dState();
        const T = st.T;
        this._s3dDropBars(e);
        e.barRows = e.built ? s3dBarRows(layer, e.built, slices || null) : [];
        if (!e.barRows.length) return;
        const hex = /^#[0-9a-f]{6}$/i;
        const fill = hex.test(layer.riggingColor || '') ? layer.riggingColor : '#000000';
        const ink = hex.test(layer.riggingTextColor || '') ? layer.riggingTextColor : '#ffffff';
        e.barColors = { fill, ink };
        e.barGroup = new T.Group();
        e.barGroup.userData.bars = true;
        for (const row of e.barRows) {
            const n = row.quads.length;
            const pos = new Float32Array(n * 12), uv = new Float32Array(n * 8), idx = new Uint32Array(n * 6);
            row.quads.forEach((q, i) => {
                [q.tl, q.tr, q.br, q.bl].forEach((c, k) => pos.set(c, i * 12 + k * 3));
                const u0 = (q.slot + q.f0 - row.from) / row.span, u1 = (q.slot + q.f1 - row.from) / row.span;
                uv.set([u0, 1, u1, 1, u1, 0, u0, 0], i * 8);
                const base = i * 4;
                idx.set([base + 3, base + 2, base + 1, base + 3, base + 1, base], i * 6);
            });
            const geo = new T.BufferGeometry();
            geo.setAttribute('position', new T.BufferAttribute(pos, 3));
            geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
            geo.setIndex(new T.BufferAttribute(idx, 1));
            geo.computeBoundingSphere();
            const canvas = this._s3dPaintBars(row, fill, ink);
            const tex = new T.CanvasTexture(canvas);
            tex.colorSpace = T.SRGBColorSpace;
            if (st.renderer) tex.anisotropy = st.renderer.capabilities.getMaxAnisotropy();
            const front = new T.Mesh(geo, new T.MeshBasicMaterial({ map: tex, side: T.FrontSide }));
            const back = new T.Mesh(geo, e.backMat);
            front.userData.barRow = row.row;
            e.barGroup.add(front, back);
            row.canvas = canvas;
        }
        e.obj.add(e.barGroup);
    }

    // One row of bars drawn the way the Header/Footer tab draws it: each
    // bar filled, outlined in the text color, its size in the middle.
    // The texture spans the row's slots on this screen from its first
    // (row.from, row.span), so a bar across a seam is painted at its full
    // width and cut where this screen ends: its two halves meet.
    _s3dPaintBars(row, fill, ink) {
        const texH = 128;
        const avg = row.lengthMm / row.slots;
        const slotPx = Math.max(8, Math.min(Math.round(texH * avg / row.heightMm), Math.floor(4096 / row.span)));
        const canvas = document.createElement('canvas');
        canvas.width = slotPx * row.span;
        canvas.height = texH;
        const ctx = canvas.getContext('2d', { alpha: false });
        const line = Math.max(2, Math.round(texH * 0.04));
        for (let b = 0; b < row.bars.length; b++) {
            const span = row.bars[b];
            const x = (row.starts[b] - row.from) * slotPx;
            const w = span * slotPx;
            ctx.fillStyle = fill;
            ctx.fillRect(x, 0, w, texH);
            ctx.strokeStyle = ink;
            ctx.lineWidth = line;
            ctx.strokeRect(x + line / 2, line / 2, w - line, texH - line);
            // A corner piece says so; its fold runs down the middle of a
            // one panel piece or along the seam of a two panel one.
            const corner = !!(row.corners && row.corners[b]);
            const text = corner ? _t('Corner') : String(span);
            let fontPx = Math.max(10, Math.min(texH * 0.6, w * 0.5));
            ctx.fillStyle = ink;
            ctx.font = `bold ${fontPx}px sans-serif`;
            if (corner) {
                const fit = (w * 0.8) / Math.max(1, ctx.measureText(text).width) * fontPx;
                fontPx = Math.max(8, Math.min(texH * 0.5, fit));
                ctx.font = `bold ${fontPx}px sans-serif`;
            }
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(text, x + w / 2, texH / 2);
        }
        return canvas;
    }

    _s3dDropBars(e) {
        if (!e.barGroup) return;
        e.barGroup.children.forEach(m => {
            if (m.userData.barRow) {
                if (m.material.map) m.material.map.dispose();
                m.material.dispose();
                m.geometry.dispose();
            }
        });
        if (e.obj) e.obj.remove(e.barGroup);
        e.barGroup = null;
    }

    // What the screen's Pixel Map drawing depends on: the layer itself (not
    // its 3D block or the runtime caches), the canvas font, and the group
    // names a group's label reads.
    _s3dTexKey(layer) {
        const strip = (k, v) => ((k === 'stage3d' || k === 'locked' || (k.length > 1 && k.charAt(0) === '_')) ? undefined : v);
        let font = '';
        try { font = (this.getPreferences && this.getPreferences().font) || ''; } catch (_) { font = ''; }
        return JSON.stringify(layer, strip) + '|' + font + '|' + JSON.stringify((this.project && this.project.groups) || []);
    }

    // _s3dTexKey's parts, field by field: what changed between two keys.
    _s3dTexParts(layer) {
        const out = {};
        for (const k of Object.keys(layer || {})) {
            if (k === 'stage3d' || k === 'locked' || (k.length > 1 && k.charAt(0) === '_')) continue;
            try { out[k] = JSON.stringify(layer[k]); } catch (_) { out[k] = '?'; }
        }
        let font = '';
        try { font = (this.getPreferences && this.getPreferences().font) || ''; } catch (_) { font = ''; }
        out['(font)'] = font;
        out['(groups)'] = JSON.stringify((this.project && this.project.groups) || []);
        return out;
    }

    // The screen's front, drawn by the Pixel Map renderer itself onto a
    // canvas of its own - the binder's single-screen route (app-binder
    // _bPaintMap): the renderer pointed at an offscreen canvas in export
    // mode, every other layer and canvas switched off for the one paint,
    // the raster clip off, framed on this screen's own bounds - and every
    // value put back afterwards. The Pixel Map rotation is a processor
    // mapping, not how the wall stands, so the drawing is taken unrotated.
    // It is taken in two passes: the cabinets with every line on them onto
    // the face, and the screen's writing alone (the Screen name stage) onto
    // a transparent sheet laid over the seams (_s3dBuildMesh).
    _s3dPaint(e, layer, why = 'edit') {
        const st = this._s3dState();
        const T = st.T;
        const r = window.canvasRenderer;
        if (!r || !e.built) return;
        // the 2D view and pass the renderer was in when the paint began
        const before = { view: r.viewMode, idmPass: !!r._idmPass };
        const b = e.built.bounds;
        const side = Math.max(b.w, b.h);
        const maxTex = st.renderer ? st.renderer.capabilities.maxTextureSize : TEX_MAX;
        const cap = Math.min(TEX_MAX, maxTex);
        const baseScale = Math.min(cap / side, Math.max(1, TEX_MIN / side));
        // Up close (_s3dDetailCheck): one texel per pixel, within the caps.
        const detailScale = Math.min(1, Math.min(DETAIL_SIDE, maxTex) / side, Math.sqrt(DETAIL_TEXELS / (b.w * b.h)));
        e.baseScale = baseScale;
        e.detail = !!e.detail && detailScale > baseScale;
        const scale = e.detail ? detailScale : baseScale;
        const w = Math.max(1, Math.round(b.w * scale)), h = Math.max(1, Math.round(b.h * scale));
        if (!e.canvas) e.canvas = document.createElement('canvas');
        e.canvas.width = w;
        e.canvas.height = h;
        const ctx = e.canvas.getContext('2d', { alpha: false });
        if (!e.labelCanvas) e.labelCanvas = document.createElement('canvas');
        e.labelCanvas.width = w;
        e.labelCanvas.height = h;
        const labelCtx = e.labelCanvas.getContext('2d', { alpha: true });
        // A browser out of canvas memory hands back no 2D context: the
        // screen keeps whatever its texture held, and the log says so.
        if (!ctx || !labelCtx) {
            sendClientLog('stage3d_texture_failed', {
                id: layer.id, name: layer.name || '', canvas: layer.canvas_id || null, size: [w, h], why,
                reason: 'no 2D drawing context for the texture',
            });
            return;
        }
        const stages = (window.CanvasRenderer && window.CanvasRenderer.RENDER_STAGES) || [];
        const proj = this.project;
        const canvases = (proj && Array.isArray(proj.canvases)) ? proj.canvases : [];
        const paintT0 = performance.now();
        e.paintCount = (e.paintCount || 0) + 1;
        const saved = {
            canvas: r.canvas, ctx: r.ctx, exportMode: r.exportMode, transparent: r.exportTransparentBg,
            printer: r.printerMode, viewMode: r.viewMode, zoom: r.zoom, panX: r.panX, panY: r.panY,
            hideNames: r.hideScreenNames, ignoreRaster: r.ignoreRasterBounds, stages: r.renderStages,
            active: proj ? proj.active_canvas_id : null,
            canvasVis: canvases.map(c => [c, c.visible]),
            layerVis: (proj.layers || []).map(l => [l, l.visible]),
            hadRotation: Object.prototype.hasOwnProperty.call(layer, 'rotation'),
            rotation: layer.rotation,
        };
        try {
            r.viewMode = 'pixel-map';
            const cid = layer.canvas_id || null;
            const canvas = canvases.find(c => c && c.id === cid) || null;
            canvases.forEach(c => { c.visible = canvas ? c.id === canvas.id : true; });
            if (canvas) proj.active_canvas_id = canvas.id;
            (proj.layers || []).forEach(l => { l.visible = (l === layer); });
            layer.rotation = 0;
            const ws = r._canvasWorkspace(canvas);
            r.canvas = e.canvas;
            r.ctx = ctx;
            r.exportMode = true;
            r.exportTransparentBg = false;
            r.printerMode = false;
            r.hideScreenNames = false;
            r.ignoreRasterBounds = true;
            r.zoom = scale;
            r.panX = -(ws.wx + b.x) * scale;
            r.panY = -(ws.wy + b.y) * scale;
            if (stages.includes('Screen name')) {
                // The face is the picture: the name plate goes on its own
                // label sheet, and the canvas's dashed outline (a Pixel Map
                // guide, drawn on top of everything) is left off, so it never
                // paints a line along the panels' edges or into the 3D PNG.
                r.renderStages = new Set(stages.filter(n => n !== 'Screen name' && n !== 'Canvas outline'));
                r.render();
                r.canvas = e.labelCanvas;
                r.ctx = labelCtx;
                r.renderStages = new Set(['Screen name']);
                r.render();
            } else {
                r.render();
            }
        } catch (err) {
            sendClientLog('stage3d_paint_failed', { id: layer.id, name: layer.name || '', canvas: layer.canvas_id || null,
                size: [w, h], why, error: String((err && err.message) || err) });
        } finally {
            saved.canvasVis.forEach(([c, v]) => { c.visible = v; });
            saved.layerVis.forEach(([l, v]) => { l.visible = v; });
            if (saved.hadRotation) layer.rotation = saved.rotation;
            else delete layer.rotation;
            if (proj) proj.active_canvas_id = saved.active;
            r.canvas = saved.canvas;
            r.ctx = saved.ctx;
            r.exportMode = saved.exportMode;
            r.exportTransparentBg = saved.transparent;
            r.printerMode = saved.printer;
            r.hideScreenNames = saved.hideNames;
            r.ignoreRasterBounds = saved.ignoreRaster;
            r.renderStages = saved.stages;
            r.viewMode = saved.viewMode;
            r.zoom = saved.zoom;
            r.panX = saved.panX;
            r.panY = saved.panY;
        }
        e.paintMs = Math.round((performance.now() - paintT0) * 10) / 10;
        // A texel seen bigger than a page pixel is drawn as a crisp
        // square, the way Pixel Map shows its pixels at high zoom.
        if (!e.tex) {
            e.tex = new T.CanvasTexture(e.canvas);
            e.tex.colorSpace = T.SRGBColorSpace;
            if (st.renderer) e.tex.anisotropy = st.renderer.capabilities.getMaxAnisotropy();
            e.tex.magFilter = T.NearestFilter;
            e.frontMat.map = e.tex;
            e.frontMat.needsUpdate = true;
            // The size the graphics card gave the texture's storage, read
            // off its first upload after each allocation (three.js calls
            // onUpdate after every upload and allocates fixed storage on the
            // first one): what _s3dCheckUpload holds the picture against.
            e.tex.onUpdate = (t) => {
                if (!e.texAlloc && t.image) e.texAlloc = [t.image.width, t.image.height];
            };
        } else if (e.tex.image !== e.canvas || !e.texSize || e.texSize[0] !== w || e.texSize[1] !== h
                || e.texDetail !== !!e.detail) {
            // A new size needs new storage on the card. The canvas itself
            // already has the new size by now (it was set above), so the
            // size is compared with the one the texture was last drawn at:
            // compared with the canvas, it never differed, the card kept
            // the old storage, refused the bigger picture and went on
            // showing the old one - another show's screen with the same
            // id, or this screen before it gained columns or rows (owner,
            // 2026-11-18: a 21 x 3 wall wearing a 20 x 5 picture, so the
            // corner lines and folds missed the seams it showed). Mipmaps
            // going on or off (up close and back) change the storage's
            // levels, so they get new storage too.
            e.tex.dispose();
            e.texAlloc = null;
            e.tex.image = e.canvas;
        }
        e.tex.generateMipmaps = !e.detail;
        e.tex.minFilter = e.detail ? T.LinearFilter : T.LinearMipmapLinearFilter;
        e.tex.needsUpdate = true;
        e.texSize = [w, h];
        e.texDetail = !!e.detail;
        e.texScale = scale;
        if (!e.labelTex) {
            e.labelTex = new T.CanvasTexture(e.labelCanvas);
            e.labelTex.colorSpace = T.SRGBColorSpace;
            if (st.renderer) e.labelTex.anisotropy = st.renderer.capabilities.getMaxAnisotropy();
            e.labelMat.map = e.labelTex;
            e.labelMat.needsUpdate = true;
        } else if (!e.labelTexSize || e.labelTexSize[0] !== w || e.labelTexSize[1] !== h
                || e.labelTexDetail !== !!e.detail) {
            // a new size, or mipmaps on or off, needs new storage on the card
            e.labelTex.dispose();
            e.labelTex.image = e.labelCanvas;
        }
        e.labelTexSize = [w, h];
        e.labelTexDetail = !!e.detail;
        e.labelTex.generateMipmaps = !e.detail;
        e.labelTex.minFilter = e.detail ? T.LinearFilter : T.LinearMipmapLinearFilter;
        e.labelTex.needsUpdate = true;
        if (e.labels) e.labels.visible = true;
        e.paintedNow = true;
        // the next frame uploads it: the graphics card's answer is read then
        if (!st.uploadCheck) st.uploadCheck = new Map();
        st.uploadCheck.set(e.id, { name: layer.name || '', canvas: layer.canvas_id || null, size: [w, h], why });
        this._s3dLogTexture(e, layer, why, before);
    }

    // -- what the view draws, in the app log ----------------------------
    //
    // The owner, 2026-11-18: "We need to show all of that stuff in logs
    // because how else will we find bugs like this?" Each time a screen's
    // texture is drawn (never per frame) the log gets stage3d_texture: the
    // screen and its canvas, the view the picture was drawn in and the one
    // the 2D renderer was in, the texture's size, why it was drawn, and a
    // few colors read back from it: the average, a point in each corner
    // cabinet and the middle. When the corner cabinets are not the screen's
    // own checker or palette colors, stage3d_texture_mismatch says what
    // was expected and what was drawn. At most one of each per screen a
    // second: a burst logs its first and its last.

    // After the frame that uploaded new textures: a refusal from the
    // graphics card (too big, out of memory, a lost context) leaves a screen
    // with no picture or an old one, so it is logged with each texture's
    // size. One read of the error flag per frame that uploaded something.
    _s3dCheckUpload() {
        const st = this._s3dState();
        const sent = st.uploadCheck;
        st.uploadCheck = null;
        if (!sent || !sent.size || !st.renderer) return;
        // the storage the card holds against the picture drawn for it: a
        // picture bigger or smaller than its storage is not what is shown
        for (const [id, t] of sent) {
            const e = st.entries.get(id);
            if (!e || !e.texAlloc || !e.texSize) continue;
            if (e.texAlloc[0] !== e.texSize[0] || e.texAlloc[1] !== e.texSize[1]) {
                sendClientLog('stage3d_texture_stale', {
                    id, name: t.name, canvas: t.canvas, why: t.why, size: e.texSize.slice(), gpu: e.texAlloc.slice(),
                    level: 'warning', note: 'the graphics card holds a picture of another size',
                });
            }
        }
        let code = 0, lost = false;
        try {
            const gl = st.renderer.getContext();
            code = gl.getError();
            lost = typeof gl.isContextLost === 'function' && gl.isContextLost();
        } catch (_) { return; }
        if (!code && !lost) return;
        sendClientLog('stage3d_texture_failed', {
            reason: lost ? 'the graphics context was lost' : 'the graphics card refused the upload',
            glError: code, maxTextureSize: st.renderer.capabilities ? st.renderer.capabilities.maxTextureSize : null,
            screens: [...sent.entries()].map(([id, t]) => ({ id, ...t })),
        });
    }

    // Why the stage is being synced: a tab switch (set on entering 3D), an
    // undo or redo (the history stepped back or on), another show, or an
    // edit.
    _s3dSyncWhy() {
        const st = this._s3dState();
        const seen = st.histSeen;
        const now = { idx: this.historyIndex, len: Array.isArray(this.history) ? this.history.length : 0,
            epoch: this._projectEpoch || 0 };
        st.histSeen = now;
        let why = st.whyNext || 'edit';
        st.whyNext = null;
        if (why === 'edit' && seen) {
            if (seen.epoch !== now.epoch) why = 'project opened';
            else if (now.len === seen.len && now.idx < seen.idx) why = 'undo';
            else if (now.len === seen.len && now.idx > seen.idx) why = 'redo';
        }
        return why;
    }

    _s3dLogTexture(e, layer, why, before) {
        const now = Date.now();
        const last = e.texLog || 0;
        if (now - last >= TEX_LOG_MS) {
            e.texLog = now;
            // read back once the paint is done, off the paint's own time
            const later = typeof window.requestIdleCallback === 'function'
                ? (fn) => window.requestIdleCallback(fn, { timeout: 500 }) : (fn) => setTimeout(fn, 0);
            later(() => {
                const st = this._s3dState();
                const live = ((this.project && this.project.layers) || []).find(l => l.id === e.id);
                if (!live || st.entries.get(e.id) !== e) return;
                this._s3dTextureLogNow(e, live, why, before);
            });
            return;
        }
        // within the second: the last one of the burst, once it ends
        e.texLogPending = { why, before };
        if (e.texLogTimer) return;
        e.texLogTimer = setTimeout(() => {
            e.texLogTimer = null;
            const pending = e.texLogPending;
            e.texLogPending = null;
            const st = this._s3dState();
            const live = ((this.project && this.project.layers) || []).find(l => l.id === e.id);
            if (!pending || !live || st.entries.get(e.id) !== e) return;
            e.texLog = Date.now();
            this._s3dTextureLogNow(e, live, pending.why, pending.before);
        }, TEX_LOG_MS - (now - last));
    }

    // The colors read back from a screen's texture, and the corner cabinets
    // they were read from: the texture drawn down to 8 x 8 and the five
    // points copied beside it into one small sheet, read back once.
    // Changes nothing.
    _s3dTextureSample(e, layer) {
        const c = e.canvas;
        const b = e.built && e.built.bounds;
        if (!c || !b || !c.width || !c.height) return null;
        const sx = c.width / b.w, sy = c.height / b.h;
        const live = (layer.panels || []).filter(p => !p.hidden && !p.blank && Number(p.width) > 0 && Number(p.height) > 0);
        const pick = (fx, fy) => live.reduce((best, p) => {
            const score = fx * (Number(p.x) || 0) + fy * (Number(p.y) || 0);
            return !best || score > best.score ? { p, score } : best;
        }, null);
        // each corner cabinet, read low in its middle: clear of its number,
        // its Cabinet ID and its borders; then the middle of the picture
        const points = [];
        for (const [name, fx, fy] of [['tl', -1, -1], ['tr', 1, -1], ['bl', -1, 1], ['br', 1, 1]]) {
            const hit = pick(fx, fy);
            if (!hit) continue;
            const p = hit.p;
            points.push({ name, panel: p,
                x: ((Number(p.x) || 0) - b.x + (Number(p.width) || 0) * 0.5) * sx,
                y: ((Number(p.y) || 0) - b.y + (Number(p.height) || 0) * 0.8) * sy });
        }
        points.push({ name: 'centre', x: c.width / 2, y: c.height / 2 });
        if (!this._s3dSampleSheet) this._s3dSampleSheet = document.createElement('canvas');
        const sheet = this._s3dSampleSheet;
        sheet.width = 8 + points.length;
        sheet.height = 8;
        const ctx = sheet.getContext('2d', { willReadFrequently: true });
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(c, 0, 0, 8, 8);
        ctx.imageSmoothingEnabled = false;
        const clamp = (v, hi) => Math.max(0, Math.min(hi - 1, Math.floor(v)));
        points.forEach((pt, k) => ctx.drawImage(c, clamp(pt.x, c.width), clamp(pt.y, c.height), 1, 1, 8 + k, 0, 1, 1));
        const d = ctx.getImageData(0, 0, sheet.width, 8).data;
        const at = (x, y) => { const i = (y * sheet.width + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };
        const avg = [0, 0, 0];
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const v = at(x, y); avg[0] += v[0]; avg[1] += v[1]; avg[2] += v[2]; }
        const corners = {};
        let centre = null;
        points.forEach((pt, k) => {
            const rgb = at(8 + k, 0);
            if (pt.name === 'centre') centre = rgb;
            else corners[pt.name] = { col: pt.panel.col, row: pt.panel.row, rgb, panel: pt.panel };
        });
        return { avg: avg.map(v => Math.round(v / 64)), corners, centre };
    }

    _s3dTextureLogNow(e, layer, why, before) {
        let sample = null;
        try { sample = this._s3dTextureSample(e, layer); } catch (_) { sample = null; }
        const plainCorners = {};
        if (sample) Object.entries(sample.corners).forEach(([k, v]) => { plainCorners[k] = v.rgb; });
        const wrong = [];
        const expect = sample ? this._s3dTextureExpect(layer) : null;
        if (sample && expect) {
            for (const [k, v] of Object.entries(sample.corners)) {
                const want = expect(v.panel);
                if (!want) continue;
                const off = Math.max(...want.map((w, i) => Math.abs(w - v.rgb[i])));
                if (off > TEX_MATCH_TOLERANCE) wrong.push({ corner: k, col: v.col, row: v.row, expected: want, got: v.rgb });
            }
        }
        const RL = window.RenderLog;
        const hexOf = (rgb) => (RL ? RL.hex(rgb) : String(rgb));
        const labels = this._s3dLabelsDrawn(e);
        const reason = Array.isArray(e.paintReason) ? e.paintReason.slice(0, 8) : [];
        const skipped = layer.gradientEnabled ? 'gradient' : (layer.transparentFill ? 'see-through fill' : null);
        this._s3dPaintNote({
            id: layer.id, name: layer.name || '', size: e.texSize || null, scale: e.texScale || null,
            detail: !!e.detail, why, reason, labels, ms: e.paintMs || null, n: e.paintCount || 1,
            sample: sample ? { ...Object.fromEntries(Object.entries(plainCorners).map(([k, v]) => [k, hexOf(v)])),
                c: sample.centre ? hexOf(sample.centre) : null } : null,
            ...(skipped ? { check: `skipped (${skipped})` } : {}),
            mismatch: wrong.map(w => w.corner),
            ...(wrong.length ? { drew: hexOf(wrong[0].got), saved: hexOf(wrong[0].expected) } : {}),
            ...(e.meshNew && e.meshInfo ? { mesh: e.meshInfo } : {}),
        });
        e.paintCount = 0;
        e.meshNew = false;
        // the full read, screen by screen (render_3d_paint says it plainly)
        sendClientLog('stage3d_texture', {
            id: layer.id, name: layer.name || '', canvas: layer.canvas_id || null,
            drawnIn: 'pixel-map', viewWas: before ? before.view : null,
            idmPassWas: before ? before.idmPass : false,
            source: { from: 'Pixel Map renderer', into: 'own texture canvas', fresh: true, detail: !!e.detail },
            size: e.texSize || null, scale: e.texScale || null, why,
            // the screen's pixel bounds: the picture is drawn from them and
            // the mesh maps them onto its cabinets
            bounds: e.built ? e.built.bounds : null, gpu: e.texAlloc ? e.texAlloc.slice() : null,
            avg: sample ? sample.avg : null, corners: plainCorners, centre: sample ? sample.centre : null,
            reason, labels, ms: e.paintMs || null, mismatch: wrong.map(w => w.corner),
        }, { area: '3d', level: 'debug' });
        if (wrong.length) {
            sendClientLog('stage3d_texture_mismatch', {
                id: layer.id, name: layer.name || '', canvas: layer.canvas_id || null, why,
                mode: layer.panelColorMode || 'checker', viewWas: before ? before.view : null,
                color1: layer.color1 || null, color2: layer.color2 || null, wrong, level: 'warning',
            }, { area: '3d', level: 'warn',
                msg: `3D paint of ${layer.name || 'Screen'} (#${layer.id}) does not match its colors at `
                    + `${wrong.map(w => w.corner).join(', ')}: drew ${hexOf(wrong[0].got)}, saved ${hexOf(wrong[0].expected)}` });
        }
    }

    // Did the screen's writing sheet get anything drawn on it? Read off a
    // small copy (the browser's own downscale keeps a line of text in it),
    // never the sheet itself.
    _s3dLabelsDrawn(e) {
        const c = e.labelCanvas;
        if (!c || !c.width || !c.height) return false;
        try {
            if (!this._s3dLabelSheet) this._s3dLabelSheet = document.createElement('canvas');
            const sheet = this._s3dLabelSheet;
            sheet.width = Math.min(256, c.width);
            sheet.height = Math.min(128, c.height);
            const ctx = sheet.getContext('2d', { willReadFrequently: true });
            ctx.clearRect(0, 0, sheet.width, sheet.height);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(c, 0, 0, sheet.width, sheet.height);
            const d = ctx.getImageData(0, 0, sheet.width, sheet.height).data;
            for (let i = 3; i < d.length; i += 4) if (d[i]) return true;
            return false;
        } catch (_) {
            return null;
        }
    }

    // The paints of half a second, one line (render_3d_paint): "3D
    // repainted 3 screens (color1)", or for one screen its size and what
    // changed. A screen whose corner cabinets are not its own colors makes
    // the line a warning that says where and what was drawn.
    _s3dPaintNote(rec) {
        const st = this._s3dState();
        if (!st.paintBatch) st.paintBatch = { items: [], first: Date.now(), timer: null };
        const b = st.paintBatch;
        const i = b.items.findIndex(x => x.id === rec.id);
        if (i >= 0) {
            rec.n += b.items[i].n;
            rec.reason = [...new Set([...b.items[i].reason, ...rec.reason])].sort();
            if (!rec.mesh && b.items[i].mesh) rec.mesh = b.items[i].mesh;
            b.items[i] = rec;
        } else {
            b.items.push(rec);
        }
        clearTimeout(b.timer);
        const wait = Math.max(0, Math.min(PAINT_LOG_QUIET_MS, b.first + PAINT_LOG_MAX_MS - Date.now()));
        b.timer = setTimeout(() => this._s3dPaintFlush(), wait);
    }

    _s3dPaintFlush() {
        const st = this._s3dState();
        const b = st.paintBatch;
        st.paintBatch = null;
        if (!b || !b.items.length) return;
        clearTimeout(b.timer);
        const items = b.items;
        const reasons = [...new Set(items.flatMap(x => x.reason))].sort();
        const changed = reasons.filter(k => k !== 'new');
        const bad = items.filter(x => x.mismatch.length);
        const n = items.reduce((t, x) => t + (x.n || 1), 0);
        const label = (x) => `${x.name || 'Screen'} (#${x.id})`;
        const list = (keys) => keys.slice(0, 4).join(', ') + (keys.length > 4 ? ', ...' : '');
        let msg;
        if (bad.length) {
            const x = bad[0];
            msg = `3D paint of ${label(x)} does not match its colors at ${x.mismatch.join(', ')}: drew ${x.drew}, saved ${x.saved}`
                + (bad.length > 1 ? ` (and ${bad.length - 1} more screen${bad.length > 2 ? 's' : ''})` : '');
        } else if (items.length === 1) {
            const x = items[0];
            const own = x.reason.filter(k => k !== 'new');
            msg = `3D painted ${label(x)}${x.size ? ` ${x.size[0]}x${x.size[1]}` : ''}`
                + (own.length ? ` (${list(own)} changed)` : ` (${x.why})`);
        } else {
            msg = `3D repainted ${items.length} screens (${changed.length ? list(changed) : items[0].why})`;
        }
        sendClientLog('render_3d_paint', {
            screens: items.slice(0, 12), more: Math.max(0, items.length - 12), reasons: reasons.slice(0, 12), n,
            mismatch: bad.map(x => ({ id: x.id, at: x.mismatch })),
        }, { area: '3d', level: bad.length ? 'warn' : 'info', msg });
    }

    // What a cabinet of `layer` should read on its texture, as [r, g, b], or
    // null when there is no clear answer: a gradient over the cabinets or
    // no fill at all.
    _s3dTextureExpect(layer) {
        const r = window.canvasRenderer;
        if (!r || typeof r._panelBaseFill !== 'function') return null;
        if (layer.gradientEnabled || layer.transparentFill) return null;
        const parse = (fill) => {
            const text = String(fill || '').trim();
            let m = /^#([0-9a-f]{6})$/i.exec(text);
            if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
            m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(text);
            return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
        };
        return (panel) => {
            const was = r.printerMode;
            r.printerMode = false;
            try { return parse(r._panelBaseFill(panel, layer)); } finally { r.printerMode = was; }
        };
    }

    // ── up close ──────────────────────────────────────────────────────────

    // Page px per stage mm at `point`, as the camera draws it now.
    _s3dPagePxPerMm(point) {
        const st = this._s3dState();
        const cam = st.camera;
        const h = (st.renderer && st.renderer.domElement.clientHeight) || 600;
        if (cam.isOrthographicCamera) return h * (cam.zoom || 1) / Math.max(1e-9, cam.top - cam.bottom);
        const fwd = cam.getWorldDirection(new st.T.Vector3());
        const d = point.clone().sub(cam.position).dot(fwd);
        return d > 0 ? h / (2 * d * Math.tan(cam.fov * DEG / 2)) : 0;
    }

    // Before every frame: the near plane follows the camera in, so a screen
    // seen from a few mm is not cut away.
    _s3dFitNear() {
        const st = this._s3dState();
        const cam = st.camera;
        if (!cam || !cam.isPerspectiveCamera || !st.controls) return;
        let d = cam.position.distanceTo(st.controls.target) / 1000;
        const sphere = new st.T.Sphere();
        for (const e of st.entries.values()) {
            if (!e.geo || !e.geo.boundingSphere) continue;
            e.obj.updateMatrixWorld();
            sphere.copy(e.geo.boundingSphere).applyMatrix4(e.obj.matrixWorld);
            d = Math.min(d, Math.max(0, sphere.distanceToPoint(cam.position)) / 4);
        }
        const near = Math.max(NEAR_MIN, Math.min(NEAR_MAX, d));
        if (Math.abs(near - cam.near) > cam.near * 0.05) {
            cam.near = near;
            cam.updateProjectionMatrix();
        }
    }

    // Which screen, if any, is seen so close that its texture shows its
    // texels (one wider than DETAIL_AT page px) while it could be drawn
    // finer: the closest such screen is drawn again at one texel per pixel
    // once the camera settles, and the one drawn so before goes back to
    // its ordinary texture. One at a time, so a big show never holds more
    // than one such texture.
    _s3dDetailCheck() {
        const st = this._s3dState();
        if (!st.T || !st.camera || !st.controls) return;
        let best = null, bestRatio = DETAIL_AT;
        const box = new st.T.Box3(), near = new st.T.Vector3();
        const from = st.camera.isOrthographicCamera ? st.controls.target : st.camera.position;
        for (const e of st.entries.values()) {
            if (!e.geo || !e.geo.boundingBox || !e.built || !e.texSize) continue;
            if (!(e.baseScale < 1)) continue;
            box.copy(e.geo.boundingBox).applyMatrix4(e.obj.matrixWorld);
            box.clampPoint(from, near);
            const mmPerTexel = (e.built.bounds.w > 0 ? e.built.widthMm / e.built.bounds.w : 1) / e.baseScale;
            const ratio = mmPerTexel * this._s3dPagePxPerMm(near);
            if (ratio > bestRatio) { bestRatio = ratio; best = e; }
        }
        const want = best ? best.id : null;
        if (want === st.detailWant) return;
        st.detailWant = want;
        clearTimeout(st.detailTimer);
        st.detailTimer = setTimeout(() => this._s3dDetailApply(), DETAIL_SETTLE_MS);
    }

    _s3dDetailApply() {
        const st = this._s3dState();
        st.detailTimer = null;
        if (!st.active) return;
        const layers = (this.project && this.project.layers) || [];
        for (const e of st.entries.values()) {
            const on = e.id === st.detailWant;
            if (!!e.detail === on) continue;
            const layer = layers.find(l => l.id === e.id);
            if (!layer) continue;
            e.detail = on;
            e.paintReason = [on ? 'up close' : 'back from up close'];
            this._s3dPaint(e, layer, on ? 'up close' : 'back from up close');
            sendClientLog('stage3d_detail', { id: e.id, on: !!e.detail, tex: e.texSize });
        }
        this._s3dRequestRender();
    }

    // The screens drawn as picked: the ones that move, so on Group the whole
    // wall and on This screen the one (owner, 2026-12-11: "whole wall").
    // While Add corners is on, only the screen clicked: a corner goes on
    // that one, and the marks say which.
    _s3dLitIds() {
        const sel = this._s3dSelectedIds();
        if (this._s3dState().corners === true) return sel;
        return new Set(this._s3dMoveSet([...sel]).map(l => l.id));
    }

    // The picked screens' seams in the accent color, and the spot picked
    // for a corner (a seam or a panel's middle) as a strip down the screen.
    _s3dHighlight(tokens) {
        const st = this._s3dState();
        const T = st.T;
        const sel = this._s3dLitIds();
        const accent = new T.Color(tokens.accent);
        for (const e of st.entries.values()) {
            const on = sel.has(e.id);
            e.lineMat.color.set(on ? accent : new T.Color(0x0a0a0a));
            e.lineMat.opacity = on ? 1 : 0.9;
            // a seam with the screen beside it is marked on both
            const spot = !st.corner ? null : st.corner.layerId === e.id ? st.corner
                : (st.corner.mirror && st.corner.mirror.layerId === e.id ? st.corner.mirror : null);
            const key = spot ? `${spot.at}:${e.geoKey.length}:${tokens.accent}` : '';
            if (e.seamKey === key && (key || !e.seam)) continue;
            e.seamKey = key;
            if (e.seam) {
                e.obj.remove(e.seam);
                e.seam.geometry.dispose();
                e.seam.material.dispose();
                e.seam = null;
            }
            if (!spot || !e.built) continue;
            const strip = this._s3dSpotStrip(e.built, spot.at);
            if (!strip) continue;
            const geo = new T.BufferGeometry();
            geo.setAttribute('position', new T.BufferAttribute(strip, 3));
            e.seam = new T.Mesh(geo, new T.MeshBasicMaterial({ color: accent, side: T.DoubleSide }));
            e.obj.add(e.seam);
        }
    }

    // Where a corner spot `at` (half steps: 3 the middle of panel 3, 3.5
    // the seam between 3 and 4) lies on a built screen: the column and how
    // far across it, or null off the screen. 0.5 and the last column + 0.5
    // are its two ends, the seams it shares with a screen beside it.
    _s3dSpotColumn(built, at) {
        const n = built.colLen.length;
        if (n && at === 0.5) return { i: 0, u: 0 };
        if (n && at === n + 0.5) return { i: n - 1, u: built.colLen[n - 1] };
        if (Number.isInteger(at)) {
            if (at < 1 || at > n) return null;
            return { i: at - 1, u: built.colLen[at - 1] / 2 };
        }
        const i = Math.round(at - 0.5);
        if (i < 1 || i > n - 1) return null;
        return { i, u: 0 };
    }

    // Triangles down one corner spot, a little proud of both faces, a
    // tenth of a cabinet each side of it measured ALONG the screen: across
    // a seam or a fold the strip turns with the panels, so it lies on both
    // sides of a 90 degree corner, centered on the fold (owner, 2026-11-18:
    // "the lines for adding corners show up not centered again"). A strip
    // drawn as one straight bar left half of itself in the air past a
    // corner's fold.
    _s3dSpotStrip(built, at) {
        const where = this._s3dSpotColumn(built, at);
        if (!where) return null;
        const n = built.colLen.length;
        const nRows = built.rowLen.length;
        const cab = Math.min(...built.colLen, ...built.rowLen) || 500;
        const halfW = Math.max(30, cab * 0.1);
        // where each column starts along the screen, and every place the
        // screen can turn: the seams between columns and any column's fold
        const cum = [0];
        built.colLen.forEach(len => cum.push(cum[cum.length - 1] + len));
        const total = cum[n];
        const bends = cum.slice(1, n);
        for (let j = 0; j < n; j++) {
            const f = built.foldAt ? built.foldAt(j) : null;
            if (f !== null && f !== undefined) bends.push(cum[j] + f);
        }
        const mid = cum[where.i] + where.u;
        const from = Math.max(0, mid - halfW), to = Math.min(total, mid + halfW);
        const stops = [from, ...bends.filter(g => g > from + 1e-6 && g < to - 1e-6), to].sort((a, b) => a - b);
        // the point `g` mm along the screen, `w` mm down row k; a stop on a
        // bend is read on the side of the piece being drawn (`side` -1 the
        // piece before it, +1 the piece after), so each piece stays flat
        const at3 = (g, k, w, side) => {
            let i = 0;
            while (i < n - 1 && (g > cum[i + 1] + 1e-6 || (side > 0 && Math.abs(g - cum[i + 1]) <= 1e-6))) i += 1;
            const u = Math.max(0, Math.min(built.colLen[i], g - cum[i]));
            const f = built.foldAt ? built.foldAt(i) : null;
            // a fold: just inside the half being drawn
            const nudge = (f !== null && f !== undefined && Math.abs(u - f) <= 1e-6) ? side * 1e-6 : 0;
            return built.point(i, u + nudge, k, w);
        };
        const out = [];
        for (let k = 0; k < nRows; k++) {
            for (let s = 0; s < stops.length - 1; s++) {
                const g0 = stops[s], g1 = stops[s + 1];
                if (g1 - g0 < 1e-6) continue;
                const a0 = at3(g0, k, 0, 1), a1 = at3(g1, k, 0, -1);
                const b0 = at3(g0, k, built.rowLen[k], 1), b1 = at3(g1, k, built.rowLen[k], -1);
                const across = norm(sub(a1, a0));
                const nrm = norm(cross(sub(b0, a0), across));
                for (const lift of [4, -4]) {
                    const m = (p) => [p[0] + nrm[0] * lift, p[1] + nrm[1] * lift, p[2] + nrm[2] * lift];
                    const p1 = m(a0), p2 = m(a1), p3 = m(b1), p4 = m(b0);
                    out.push(...p1, ...p2, ...p3, ...p1, ...p3, ...p4);
                }
            }
        }
        return out.length ? new Float32Array(out) : null;
    }

    // The floor grid in the panel's units (1 ft with a line every 10, or
    // 1 m with one every 5) and the origin mark, sized to the stage.
    _s3dGrid(tokens) {
        const st = this._s3dState();
        const T = st.T;
        const units = st.units;
        const minor = units === 'm' ? 1000 : FT_MM;
        const every = units === 'm' ? 5 : 10;
        const major = minor * every;
        let reach = 10000;
        for (const e of st.entries.values()) {
            if (!e.geo || !e.geo.boundingSphere) continue;
            const c = e.obj.position;
            reach = Math.max(reach, Math.abs(c.x) + e.geo.boundingSphere.radius * 1.5, Math.abs(c.z) + e.geo.boundingSphere.radius * 1.5);
        }
        const half = Math.ceil(Math.max(reach * 1.5, 15000) / major) * major;
        const key = [st.grid, units, half, tokens.minor, tokens.major, tokens.accent].join('|');
        if (key === st.gridKey) return;
        st.gridKey = key;
        st.gridGroup.children.slice().forEach(child => {
            st.gridGroup.remove(child);
            if (child.geometry) child.geometry.dispose();
            if (child.material) child.material.dispose();
        });
        if (!st.grid) return;
        const size = half * 2;
        const fine = new T.GridHelper(size, Math.round(size / minor), tokens.minor, tokens.minor);
        fine.material.transparent = true;
        fine.material.opacity = 0.5;
        const coarse = new T.GridHelper(size, Math.round(size / major), tokens.major, tokens.major);
        coarse.position.y = 1;
        const ring = new T.Mesh(new T.RingGeometry(140, 180, 48), new T.MeshBasicMaterial({ color: new T.Color(tokens.accent), side: T.DoubleSide }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 2;
        const crossGeo = new T.BufferGeometry();
        crossGeo.setAttribute('position', new T.BufferAttribute(new Float32Array([
            -400, 2, 0, 400, 2, 0, 0, 2, -400, 0, 2, 400]), 3));
        const crossLines = new T.LineSegments(crossGeo, new T.LineBasicMaterial({ color: new T.Color(tokens.accent) }));
        st.gridGroup.add(fine, coarse, ring, crossLines);
    }

    _s3dRequestRender() {
        const st = this._s3dState();
        if (!st.renderer || !st.active || st.frame) return;
        st.frame = requestAnimationFrame(() => {
            st.frame = 0;
            if (!st.active) return;
            // The move and turn handles keep their size on the page.
            this._s3dHandlesFrame();
            this._s3dFitNear();
            this._s3dDetailCheck();
            st.renderer.render(st.scene, st.camera);
            if (st.uploadCheck) this._s3dCheckUpload();
        });
    }

    // ── picking, clicking and dragging in the viewport ────────────────────

    _s3dPick(clientX, clientY) {
        const st = this._s3dState();
        if (!st.renderer) return null;
        const rect = st.renderer.domElement.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        const ndc = new st.T.Vector2(((clientX - rect.left) / rect.width) * 2 - 1,
            -((clientY - rect.top) / rect.height) * 2 + 1);
        st.raycaster.setFromCamera(ndc, st.camera);
        const meshes = [];
        for (const e of st.entries.values()) if (e.front) meshes.push(e.front, e.back);
        const hits = st.raycaster.intersectObjects(meshes, false);
        if (!hits.length) return null;
        const hit = hits[0];
        const e = st.entries.get(hit.object.userData.layerId);
        if (!e) return null;
        return { layerId: e.id, entry: e, point: hit.point.clone(), quad: Math.floor(hit.faceIndex / 2) };
    }

    // A click on a screen selects it; with Add corners on, a click on the
    // screen already picked alone, on a seam or a panel's middle
    // (_s3dSpotAt), offers a corner there (app-stage3d-panel.js
    // _s3dPickCorner).
    _s3dClick(hit, ev) {
        const st = this._s3dState();
        const layers = (this.project && this.project.layers) || [];
        if (!hit) {
            if (st.corner) this._s3dPickCorner(null);
            // A click on empty space lets go of the selection, as in any 3D
            // view; with Shift or Ctrl / Cmd held it keeps it.
            const keep = ev && (ev.shiftKey || ev.metaKey || ev.ctrlKey);
            if (!keep && this._s3dSelectedIds().size) {
                this.setSelectedLayersByIds([], null);
                this._s3dRefreshPanel();
            }
            return;
        }
        const layer = layers.find(l => l.id === hit.layerId);
        if (!layer) return;
        const multi = ev && (ev.shiftKey || ev.metaKey || ev.ctrlKey);
        // The panel's Group | This screen switch stays where it is (the
        // owner, 2026-12-11): on This screen a grouped screen clicked here
        // is picked alone, the same group's or another's, until Group is
        // pressed. Several screens picked at once (a Shift or Ctrl click)
        // move by their groups, as everywhere.
        const cur = this._s3dCurrentScreen();
        const one = this._listPickedMember() !== null
            || (st.one === true && !(cur && this._s3dGroupPeers(cur).length));
        const sel = this._s3dSelectedIds();
        if (multi) {
            this.toggleLayerSelection(layer);
            return;
        }
        if (!sel.has(layer.id) || sel.size > 1 || !this.currentLayer || this.currentLayer.id !== layer.id) {
            this._s3dPickCorner(null);
            // Marked before selectLayer, as a click in the list is, so
            // Screen Info fills with the screen's own X / Y.
            if (one && this._s3dGroupPeers(layer).length) this._listPickedLayerId = layer.id;
            this.selectLayer(layer);
            if (typeof this.renderLayers === 'function') this.renderLayers();
            if (window.canvasRenderer) window.canvasRenderer.render();
            this._s3dRefreshPanel();
            return;
        }
        // Add corners off: the click has selected, and that is all.
        const at = st.corners ? this._s3dSpotAt(hit) : null;
        if (at !== null) this._s3dPickCorner(layer.id, at, ev ? ev.clientX : null, ev ? ev.clientY : null);
        else if (st.corner) this._s3dPickCorner(null);
    }

    // Everything a drag of `layerIds` carries: those screens and the rest of
    // each one's group.
    _s3dMoveSet(layerIds) {
        const layers = (this.project && this.project.layers) || [];
        const out = new Map();
        for (const id of layerIds) {
            const layer = layers.find(l => l.id === id);
            if (!this._s3dIsScreen(layer)) continue;
            out.set(layer.id, layer);
            this._s3dMovesWith(layer).forEach(p => out.set(p.id, p));
        }
        return [...out.values()];
    }

    _s3dCommitMove(d) {
        const [dx, dy, dz] = d.delta;
        if (!dx && !dy && !dz) return;
        const changed = [];
        for (const layer of d.movers) {
            const p = d.starts.get(layer.id);
            if (!p) continue;
            layer.stage3d = s3dSanitize({ ...p, x: round(p.x + dx, 3), y: round(p.y + dy, 3), z: round(p.z + dz, 3) });
            changed.push(layer);
        }
        if (!changed.length) return;
        sendClientLog('stage3d_drag', { ids: changed.map(l => l.id), delta: d.delta });
        this.updateLayers(changed, true, 'Move Screen (3D)');
        this._s3dSchedule();
        this._s3dRefreshPanel();
    }

    // ── read-only hook for the tests ──────────────────────────────────────

    // What the stage holds right now: each screen's cabinet count, place,
    // texture size and on-screen center. Changes nothing.
    _s3dDebug() {
        const st = this._s3dState();
        const screens = [];
        for (const e of st.entries.values()) {
            let at = null;
            if (st.renderer && st.camera && e.front) {
                const rect = st.renderer.domElement.getBoundingClientRect();
                const box = new st.T.Box3().setFromObject(e.front);
                const c = box.getCenter(new st.T.Vector3()).project(st.camera);
                at = [rect.left + (c.x + 1) / 2 * rect.width, rect.top + (1 - c.y) / 2 * rect.height];
            }
            const world = e.front ? new st.T.Box3().setFromObject(e.front) : null;
            screens.push({
                id: e.id, name: e.name, quads: e.built ? e.built.quads.length : 0,
                cols: e.built ? e.built.colLen.length : 0, rows: e.built ? e.built.rowLen.length : 0,
                widthMm: e.built ? round(e.built.widthMm, 3) : 0, heightMm: e.built ? round(e.built.heightMm, 3) : 0,
                placement: e.placement, stored: e.stored, tex: e.texSize || null, at,
                footerMm: e.footerMm || 0,
                shown: e.placement ? this._s3dShownOf(((this.project && this.project.layers) || []).find(l => l.id === e.id) || {}, e.placement) : null,
                datum: this._s3dDatumWorld(e),
                bars: (e.barRows || []).map(r => ({
                    row: r.row, bars: r.bars.slice(), starts: r.starts.slice(), slots: r.slots, wallSlots: r.wallSlots, fits: r.fits,
                    corners: (r.corners || []).slice(),
                    // each quad's slot and its bottom and top edges, in the screen's frame
                    quads: r.quads.map(q => ({ slot: q.slot, f0: q.f0, f1: q.f1,
                        tl: q.tl.map(v => round(v, 3)), tr: q.tr.map(v => round(v, 3)),
                        bl: q.bl.map(v => round(v, 3)), br: q.br.map(v => round(v, 3)) })),
                    heightMm: round(r.heightMm, 3), lengthMm: round(r.lengthMm, 3),
                    first: r.quads[0].tl.map(v => round(v, 3)), last: r.quads[r.quads.length - 1].tr.map(v => round(v, 3)),
                    tex: r.canvas ? [r.canvas.width, r.canvas.height] : null,
                    shown: !!(e.barGroup && e.barGroup.visible),
                })),
                barColors: e.barColors || null,
                world: world ? { min: world.min.toArray().map(v => round(v, 2)), max: world.max.toArray().map(v => round(v, 2)) } : null,
            });
        }
        return {
            loaded: !!st.T, webgl: st.webgl, active: st.active, failed: st.failed,
            message: (document.getElementById('s3d-message') || {}).hidden === false
                ? document.getElementById('s3d-message').textContent : '',
            units: this._s3dUnits(), grid: st.grid, bars: st.bars, corners: !!st.corners,
            corner: st.corner ? { layerId: st.corner.layerId, at: st.corner.at } : null,
            camera: this._s3dCameraState(),
            gliding: !!st.glide, wheel: st.wheel ? st.wheel.kind : null,
            tool: st.tool === 'rotate' ? 'rotate' : 'move',
            handles: this._s3dHandlesDebug(),
            gridLines: st.gridGroup ? st.gridGroup.children.length : 0,
            screens,
        };
    }

    // The point the screen turns about and the panel's X, Y and Z show, in
    // stage mm, as drawn now (its group placed, a drag under way included).
    _s3dDatumWorld(e) {
        const st = this._s3dState();
        if (!e || !e.obj || !st.T) return null;
        e.obj.updateMatrixWorld(true);
        const off = e.datumOff || [0, 0, 0];
        return new st.T.Vector3(off[0], off[1], off[2]).applyMatrix4(e.obj.matrixWorld).toArray().map(n => round(n, 4));
    }

    // Every cabinet's four corners [tl, tr, br, bl] in stage mm as the
    // stage draws them now (the screen's own mesh through its placed
    // group), with its row and column. Changes nothing.
    _s3dDebugCorners(layerId) {
        const st = this._s3dState();
        const e = st.entries.get(layerId);
        if (!e || !e.built || !e.geo) return null;
        e.obj.updateMatrixWorld(true);
        const pos = e.geo.getAttribute('position');
        const v = new st.T.Vector3();
        return e.built.quads.map((q, i) => ({
            row: q.row, col: q.col,
            corners: [0, 1, 2, 3].map(k => v.fromBufferAttribute(pos, i * 4 + k)
                .applyMatrix4(e.obj.matrixWorld).toArray().map(n => round(n, 4))),
        }));
    }

    // Where on the page one joint's seam is drawn (client px): a point on
    // the cabinet before the joint, 20 mm short of the seam and a third of
    // the way along it, so a test can click it the way a person would.
    // Changes nothing.
    _s3dDebugSeam(layerId, axis, index) {
        const st = this._s3dState();
        const e = st.entries.get(layerId);
        if (!e || !e.built || !st.renderer) return null;
        const b = e.built;
        let local;
        if (axis === 'col') {
            if (!(index >= 0 && index < b.colLen.length - 1)) return null;
            const k = Math.floor(b.rowLen.length / 2);
            local = b.point(index, b.colLen[index] - 20, k, b.rowLen[k] / 3);
        } else {
            if (!(index >= 0 && index < b.rowLen.length - 1)) return null;
            const i = Math.floor(b.colLen.length / 2);
            local = b.point(i, b.colLen[i] / 3, index, b.rowLen[index] - 20);
        }
        e.obj.updateMatrixWorld(true);
        const v = new st.T.Vector3(local[0], local[1], local[2]).applyMatrix4(e.obj.matrixWorld).project(st.camera);
        const rect = st.renderer.domElement.getBoundingClientRect();
        return [rect.left + (v.x + 1) / 2 * rect.width, rect.top + (1 - v.y) / 2 * rect.height];
    }
}

for (const k of Object.getOwnPropertyNames(_Stage3D.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Stage3D.prototype, k));
    }
}
