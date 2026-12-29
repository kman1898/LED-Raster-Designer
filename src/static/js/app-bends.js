// app-bends: the Bends on the Header/Footer tab, and every angle a wall
// bends at on its way to the crew: on the drawing, in the plan from above
// and in the crew line (owner, 2026-12-22: "i want to be able to put a
// degree change on a panel in specific spots ... and have it represented on
// the header/footer. same with when i do a curved wall. so the binder is
// accurate").
//
// A BEND is one seam between two columns set by hand to one of the angles
// the panel locks at (app-curve.js curveLocksOf), toward the audience
// (positive, as the Curve's joints count) or away from them. Every other
// seam stays flat. It is for the wall with no Curve: with the Curve on its
// joints rule, the ones set by hand there are the bends
// (app-curve.js setRiggingCurveJoint), and a wall's bends wait and come
// back when the Curve goes off, as bars laid by hand do.
//
// KEPT ON THE SCREEN whose seam it is, `riggingBends` { "j": degrees }
// (app-stage3d.js s3dCleanBends), j its own seam after column j + 1. The
// seam between two screens of a group standing edge to edge is a seam of
// one wall: it is kept on the screen on the left, one past its own last
// seam, and is there only while the two stand that way, as a corner on it
// is. A stacked wall bends down its whole height, so every screen a bend
// runs through keeps it. The 3D tab and Export OBJ read the same field
// (s3dBendJoints), so there is no second copy to disagree.
//
// NO BAR CROSSES A BEND: a bar holds its joints straight, so two bars meet
// there (app-rigging.js riggingRow `bends`). Setting a bend under a bar
// moves the bars: Auto's are laid again on each side from the lit sizes, and
// on a row laid by hand only the bar in the way is replaced. Sizes that
// cannot do it refuse the bend, and nothing changes.
import { LEDRasterApp } from './app-core.js';
import { escapeCovered, sendClientLog } from './helpers.js';
import { s3dCleanBends, s3dCurveOn, s3dResolve } from './app-stage3d.js';
import { formatAngle, hasLockPositions } from './curve-math.js';

const NS = 'http://www.w3.org/2000/svg';
// An angle under this is flat (the seams of a curved group are read off
// where its screens stand).
const FLAT = 0.01;
// The crew line names the seams while there are this many or fewer.
const CREW_SEAMS = 8;
const CORNER_WORDS = _tk("That seam is a corner's, and a corner takes no bend.");

// A bend's angle as the crew reads it (owner, 2026-12-25): "-5°" turns the
// pixels closer together (the two sides come toward the audience, a stored
// positive angle), "+5°" turns them farther apart (the seam comes toward
// the audience, a stored negative one). Always signed; only the shown sign
// is flipped, the stored angles and the 3D are as they were.
const bendSigned = (a) => (a > 0 ? '-' : '+') + formatAngle(Math.abs(a));
const BEND_KEY = _tk('- turns the pixels closer together; + turns them farther apart.');

// "-5°" or "+5°": the sign always shows.
const bendTag = (a) => bendSigned(a);

const bendsBothWays = (angles) => angles.some(a => a > FLAT) && angles.some(a => a < -FLAT);

// Is joint `j` of a row a corner's seam (`spots`, app-rigging.js riggingRow)?
const onCorner = (spots, j) => (spots || []).some(sp => sp.start <= j && j + 1 < sp.start + sp.size);

// The bends of a wall, [{ a, p }] (degrees, and the panel each comes after),
// as an instruction to the crew: "Lock 3 joints at 5° (after panels 3, 6 and
// 9) and 1 at 2.5° (after panel 12)". `where` names the seams while there are
// few enough to read; `both` says which way each goes. '' for a flat wall.
function bendCrewLine(bends, { where = false, both = bendsBothWays(bends.map(b => b.a)) } = {}) {
    const bent = bends.filter(b => Math.abs(b.a) > FLAT);
    if (!bent.length) return '';
    const groups = new Map();
    for (const b of bent) {
        const key = `${Math.round(Math.abs(b.a) * 100)}${b.a < 0 ? 'a' : ''}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(b);
    }
    const spots = where && bent.length <= CREW_SEAMS;
    const parts = [...groups.values()]
        .sort((p, q) => q.length - p.length || Math.abs(q[0].a) - Math.abs(p[0].a))
        .map((g, i) => {
            // (the seam with the screen on its left: before its panel 1)
            const at = g.map(b => b.p).sort((x, y) => x - y).filter(p => p > 0);
            const say = [...(at.length < g.length ? [_t('before panel 1')] : []),
                         ...(at.length ? [_tn('after panel {panels}', 'after panels {panels}', at.length, { panels: _tList(at) })] : [])];
            const v = { angle: bendSigned(g[0].a), n: g.length, where: _tList(say) };
            if (i) return spots ? _t('{n} at {angle} ({where})', v) : _t('{n} at {angle}', v);
            return spots ? _tn('{n} joint at {angle} ({where})', '{n} joints at {angle} ({where})', g.length, v)
                : _tn('{n} joint at {angle}', '{n} joints at {angle}', g.length, v);
        });
    return `${_t('Lock {joints}.', { joints: _tList(parts) })} ${_t(BEND_KEY)}`;
}

// A wall walked left to right from above, in mm: `widths` of its columns,
// `turns` in degrees at each seam between them (positive toward the
// audience), `folds` in degrees down the middle of a column. Audience toward
// +y. Turned level: end to end, or with a corner, by the middle of the wall.
// { pts, at (the point each panel edge is, 0 the left end), seams: [{ x, y }],
// folds: [{ x, y }] }.
function walkWall(widths, turns, folds = {}) {
    let x = 0, y = 0, h = 0;
    const pts = [{ x, y }], at = [0], seams = [], corners = [], heads = [];
    const go = (len) => { x += len * Math.cos(h); y += len * Math.sin(h); pts.push({ x, y }); heads.push([len, h]); };
    widths.forEach((w, i) => {
        if (folds[i]) {
            go(w / 2);
            corners.push({ x, y });
            h += folds[i] * Math.PI / 180;
            go(w / 2);
        } else {
            go(w);
        }
        at.push(pts.length - 1);
        if (i < widths.length - 1) {
            seams.push({ x, y });
            h += (Number(turns[i]) || 0) * Math.PI / 180;
        }
    });
    let level = Math.atan2(y, x);
    if (Object.values(folds).some(a => a) || turns.some(a => Math.abs(a) > 45)) {
        const half = heads.reduce((t, [len]) => t + len, 0) / 2;
        let run = 0;
        for (const [len, way] of heads) { run += len; if (run >= half - 1e-6) { level = way; break; } }
    }
    const c = Math.cos(-level), s = Math.sin(-level);
    const turn = (p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c });
    return { pts: pts.map(turn), at, seams: seams.map(turn), folds: corners.map(turn) };
}

class _Bends {
    // ---- what is stored ---------------------------------------------------

    riggingBendsOf(layer) {
        return s3dCleanBends(layer && layer.riggingBends);
    }

    // The seams of a row of screens that bend, in the row's joints:
    // [{ j, angle }] left to right. None while a Curve is on it, whose joints
    // rule (`always`: whatever the Curve says), and none on a corner's seam.
    // Read by riggingRow itself, so it asks for no row of its own.
    riggingBendsAlong({ layers, offsets, panels, segs = null, spots = [] }, always = false) {
        if (!layers.some(m => m.riggingBends)) return [];
        if (!always && layers.some(s3dCurveOn)) return [];
        const out = new Map();
        layers.forEach((m, i) => {
            const last = panels[i] - 1;
            for (const [k, angle] of Object.entries(this.riggingBendsOf(m))) {
                const own = Number(k);
                const j = offsets[i] + own;
                if (own > last || onCorner(spots, j)) continue;
                // the seam at its right end: only with the next screen there
                if (own === last && (!layers.some((q, n) => n !== i && offsets[n] === offsets[i] + panels[i])
                    || (segs && !segs.some(([a, b]) => a <= j && j + 1 < b)))) continue;
                out.set(j, angle);
            }
        });
        return [...out].map(([j, angle]) => ({ j, angle })).sort((a, b) => a.j - b.j);
    }

    // The angle set by hand at every seam of a wall (app-curve.js _curveRow),
    // its screens above or below the bar row counted too.
    riggingBendList(row, always = false) {
        const width = row.width || (row.panels || []).reduce((t, n) => t + n, 0);
        const out = new Array(Math.max(0, width - 1)).fill(0);
        if (!always && this._curveAll(row).some(s3dCurveOn)) return out;
        const spots = row.spots || [];
        this.riggingBendsAlong({ layers: row.layers, offsets: row.offsets || [0], panels: row.panels, segs: row.segs || null, spots }, always)
            .forEach(b => { if (b.j < out.length) out[b.j] = b.angle; });
        (row.below || []).forEach(b => {
            for (const [k, angle] of Object.entries(this.riggingBendsOf(b.layer))) {
                const j = b.at + Number(k);
                if (Number(k) < b.panels - 1 && j < out.length && !out[j] && !onCorner(spots, j)) out[j] = angle;
            }
        });
        return out;
    }

    // `list`, an angle for every seam of the wall, written onto its screens.
    // A bend on a corner's seam (it waits while the corner is there) and one
    // on a seam no screen stands across now are kept as they are.
    _bendWrite(row, list) {
        const put = (m, at, seams) => {
            const was = this.riggingBendsOf(m);
            const next = {};
            for (const [k, a] of Object.entries(was)) {
                if (Number(k) >= seams || onCorner(row.spots, at + Number(k))) next[k] = a;
            }
            for (let k = 0; k < seams; k++) if (list[at + k]) next[String(k)] = list[at + k];
            const clean = s3dCleanBends(next);
            if (JSON.stringify(clean) !== JSON.stringify(was)) m.riggingBends = clean;
        };
        row.layers.forEach((m, i) => {
            const at = row.offsets[i];
            const joined = row.layers.some((q, n) => n !== i && row.offsets[n] === at + row.panels[i]);
            put(m, at, row.panels[i] - (joined ? 0 : 1));
        });
        (row.below || []).forEach(b => put(b.layer, b.at, b.panels - 1));
    }

    // The bends a copy of `layer` alone keeps (app-rigging.js
    // riggingCopyFields): its own, not the one on the seam with the screen
    // beside it. Null when its own field will do.
    riggingBendsAlone(layer) {
        const all = this.riggingBendsOf(layer);
        const own = Object.fromEntries(Object.entries(all).filter(([k]) => Number(k) < (Number(layer.columns) || 0) - 1));
        return Object.keys(own).length === Object.keys(all).length ? null : own;
    }

    // The Curve is going on over this wall (app-curve.js setRiggingCurveOn):
    // it stands flat again for the Curve to bend, its bends kept.
    riggingBendsWait(row) {
        if (!this.riggingBendList(row, true).some(a => a)) return;
        if (this._curveRowChains(row)) {
            const flat = row.layers.map((m, i) => new Array(Math.max(0, row.panels[i] - 1)).fill(0));
            this._curveRowPlace(row, flat, this._curveSeamTurns(row), { off: true, middle: true });
        } else {
            this._curveAll(row).forEach(m => this._curveUnlay(m));
        }
    }

    // ---- the bars --------------------------------------------------------

    // Bars a drag leaves on a wall with bends (`placed`, in the row's
    // panels): refused, said in one line, when one runs across a bend.
    riggingBendCovers(row, placed) {
        const hit = (row.bends || []).find(b => RiggingMath.barOverJoint(placed, b.j));
        if (!hit) return false;
        this._toast(_t('That bar would run across the {angle} bend after panel {panel}. Two bars have to meet there.',
            { angle: bendSigned(hit.angle), panel: hit.j + 1 }), true, 6000);
        return true;
    }

    // Why the sizes that are on cannot make way for a bend: `panels` the run
    // they cannot cover.
    riggingBendShort(sizes, panels) {
        const words = (sizes || []).map(s => RiggingMath.sizeWord(s)).map(w => (lrdI18n.lang() === 'en' ? w.toLowerCase() : w));
        const why = words.length
            ? _tn('A bar is in the way, and the sizes that are on ({sizes}) cannot cover the {n} panel beside that seam.', 'A bar is in the way, and the sizes that are on ({sizes}) cannot cover the {n} panels beside that seam.', panels, { sizes: _tList(words) })
            : _t('A bar is in the way, and no bar size is on to put in its place.');
        return `${why} ${_t('Turn on more sizes, then set the bend again. Nothing was changed.')}`;
    }

    // The bars moved for a bend, said once.
    riggingBendMoved(j) {
        this._toast(_t('The bars moved so two meet after panel {panel}.', { panel: j + 1 }), false, 4000);
    }

    // The row's bars laid again for a bend put at joint `j` (`opening`) or
    // taken off it, `bends` the wall's bends as they will be:
    // { ok, moved, why }.
    _bendLayBars(row, j, bends, opening, sizes) {
        const none = { ok: true, moved: false, why: '' };
        if (!row.placed.length && !row.pieces.length) return none;
        if (opening && !RiggingMath.barOverJoint(row.placed, j)) return none;
        const refuse = (short) => ({ ok: false, moved: false, why: this.riggingBendShort(sizes, short) });
        if (row.custom) {
            if (!opening) return none;
            const opened = RiggingMath.openJoint(row.placed, j, sizes);
            if (!opened.placed) return refuse(opened.short);
            this._riggingWriteRow(row, opened.placed);
            return { ok: true, moved: true, why: '' };
        }
        const next = { ...row, bends };
        if (!this._riggingFitRow(next, sizes)) {
            // (a bend taken off leaves the bars that were there)
            return opening ? refuse(RiggingMath.shortRun(row.width, sizes, row.spots || [], this._riggingRunSegs(next)) || row.width) : none;
        }
        return { ok: true, moved: opening, why: '' };
    }

    // ---- setting one -------------------------------------------------------

    // Why a wall cannot take a bend, or '': what keeps one Curve off it
    // (app-curve.js _curveCannot), said of a bend.
    _bendCannot(layer) {
        return this._curveCannot(layer, true);
    }

    // The angles a seam of `row` can bend at: { toward: [...], away: [...] },
    // signed, the smallest first.
    _bendChoices(row) {
        const list = this._curveRowLocks(row) || [];
        const by = (p, q) => Math.abs(p) - Math.abs(q);
        return { toward: list.filter(a => a > 0).sort(by), away: list.filter(a => a < 0).sort(by) };
    }

    // Seam `j` (0-based, across the wall `layer` is on) bent to `angle`
    // (signed degrees, 0 flat again), the bars moved out of the way. One undo
    // step. False when refused, said why, nothing changed.
    setRiggingBend(layer, j, angle) {
        const row = this._curveRow(layer);
        const a = Math.abs(Number(angle)) > 1e-9 ? Number(angle) : 0;
        const width = row ? row.width : 0;
        if (!row || !Number.isFinite(a) || !Number.isInteger(j) || j < 0 || j > width - 2) return false;
        const all = this._curveAll(row);
        const locked = all.filter(m => this._layerLocked(m));
        if (locked.length) { this._showLockedError(locked); return false; }
        const said = `after panel ${j + 1} of ${this._curveWallName(row)}`;
        const refuse = (why) => {
            sendClientLog('bend_refused', { seam: j + 1, angle: a, why },
                { area: 'rigging', level: 'warn', msg: `Bend ${said} to ${a} deg refused: ${why}` });
            this._toast(why, true, 7000);
            return false;
        };
        if (all.some(s3dCurveOn)) return refuse(_t('The Curve sets every joint of this wall. Turn it off to bend the wall by hand.'));
        const list = this.riggingBendList(row);
        const was = list[j];
        if (Math.abs(was - a) < 1e-9) return false;
        if (a) {
            if (onCorner(row.spots, j)) return refuse(_t(CORNER_WORDS));
            const cannot = this._bendCannot(layer);
            if (cannot) return refuse(_t('{name} cannot bend: {why}.', { name: this._curveWho(layer), why: cannot }));
            const { toward, away } = this._bendChoices(row);
            if (![...toward, ...away].some(x => Math.abs(x - a) < 1e-6)) {
                return refuse(_t('This panel does not lock at {angle}. Pick one of its lock positions.', { angle: bendSigned(a) }));
            }
        }
        list[j] = a;
        const primary = this._riggingPrimary(this._riggingScreens());
        const sizes = this._riggingSizesOf(all.includes(primary) ? primary : row.layers[0]);
        // (another angle at a seam that already bends moves nothing)
        const laid = a && was ? { ok: true, moved: false }
            : this._bendLayBars(row, j, list.map((x, k) => ({ j: k, angle: x })).filter(b => b.angle), !!a, sizes);
        if (!laid.ok) return refuse(laid.why);
        this._bendWrite(row, list);
        const action = !a ? 'Remove Bend' : was ? 'Change Bend' : 'Add Angle';
        // a group bends as one wall: its screens stand round the bend in 3D
        const stood = this.riggingCornerChain([layer], 'Bend');
        this.updateLayers([...new Set([...all, ...stood])], true, action);
        sendClientLog('bend_set', { seam: j + 1, angle: a, moved: laid.moved, screens: all.map(l => l.name) }, {
            area: 'rigging',
            msg: `${action} ${said}${a ? `: ${a > 0 ? '-' : '+'}${Math.abs(a)} deg (pixels ${a > 0 ? 'closer' : 'farther apart'})` : ''}${laid.moved ? ', the bars moved so two meet there' : ''}`,
        });
        if (laid.moved) this.riggingBendMoved(j);
        this.refreshRiggingPanel();
        if (window.canvasRenderer) window.canvasRenderer.render();
        return true;
    }

    // ---- every angle a wall bends at ----------------------------------------

    // Could anything on `layer`'s wall bend: the quick look before the wall
    // is worked out.
    _bendAny(layer) {
        const has = (m) => !!m.riggingBends || s3dCurveOn(m);
        return has(layer) || (typeof this.groupMembersOf === 'function' && this.groupMembersOf(layer).some(has));
    }

    // The angle at every seam of a wall as it is built, bent by hand or by
    // the Curve, signed, 0 flat and 0 on a corner's seam.
    riggingAnglesOf(row) {
        if (!this._curveAll(row).some(s3dCurveOn)) return this.riggingBendList(row);
        const out = new Array(Math.max(0, row.width - 1)).fill(0);
        if (!this.riggingCurveRowCurved(row)) return out;
        row.layers.forEach((m, i) => {
            const t = (s3dResolve(m, m.stage3d) || {}).jointsCol || {};
            for (let k = 0; k < row.panels[i] - 1; k++) out[row.offsets[i] + k] = Number(t[String(k)]) || 0;
        });
        if (row.layers.length > 1) {
            const seams = this._bendSeams(row);
            row.layers.slice(0, -1).forEach((m, i) => { out[row.offsets[i] + row.panels[i] - 1] = Math.round((seams[i] || 0) * 100) / 100; });
        }
        return out.map((a, j) => (Math.abs(a) < FLAT || onCorner(row.spots, j) ? 0 : a));
    }

    // The angles at the seams between a curved group's screens, read off
    // where they stand (app-curve.js _curveRowSeams) and kept until one
    // moves: the drawing asks on every frame.
    _bendSeams(row) {
        const key = JSON.stringify(row.layers.map(m => [m.id, m.stage3d, m.riggingCorners, m.columns, m.cabinet_width,
                                                       m.panel_width_mm, (m.panels || []).length]));
        const kept = this._bendSeamsKept || (this._bendSeamsKept = new Map());
        if (!kept.has(key)) {
            if (kept.size > 40) kept.clear();
            kept.set(key, this._curveRowSeams(row) || []);
        }
        return kept.get(key);
    }

    // The wall `layer` is on with the angle at each of its seams, where it
    // bends at all: { row, angles, both }, or null for a flat one.
    riggingBentWall(layer) {
        if (!layer || (layer.type || 'screen') !== 'screen' || !this._bendAny(layer)) return null;
        const row = this._curveRow(layer);
        if (!row) return null;
        const angles = this.riggingAnglesOf(row);
        return angles.some(a => a) ? { row, angles, both: bendsBothWays(angles) } : null;
    }

    // The tag at a seam on the drawing (canvas-rigging.js).
    riggingBendTag(angle, both) {
        return bendTag(angle, both);
    }

    // The bends a drawing of a wall shows, [{ a, p, j }]: every one, or with
    // `layer` those of one screen of it (a sheet of its own), its seams with
    // the screens beside it among them, `p` counted along that screen.
    riggingBendsShown(wall, layer = null) {
        const k = layer ? wall.row.layers.indexOf(layer) : -1;
        const from = k < 0 ? 0 : wall.row.offsets[k], n = k < 0 ? wall.row.width : wall.row.panels[k];
        return wall.angles.map((a, j) => ({ a, j, p: j + 1 - from })).filter(b => b.a && b.p >= 0 && b.p <= n);
    }

    // The crew line under a drawing of a wall, where each bend is said.
    riggingCrewLine(wall, layer = null) {
        return bendCrewLine(this.riggingBendsShown(wall, layer), { where: true, both: wall.both });
    }

    // The bent wall `layer` is on from above, as built, its corners too
    // (walkWall): { row, angles, both, pts, at, seams, corners }, `seams` the
    // ones that bend, each with its angle. Null for one with no bend.
    riggingWallPlan(layer) {
        const wall = this.riggingBentWall(layer);
        if (!wall) return null;
        const { row, angles } = wall;
        const widths = new Array(row.width).fill(0);
        row.layers.forEach((m, i) => {
            const cols = this.riggingColumns(m);
            const mm = (Number(m.panel_width_mm) || 500) / (cols.full || 1);
            cols.widths.forEach((w, k) => { widths[row.offsets[i] + k] = w * mm; });
        });
        const full = widths.find(w => w > 0) || 500;
        const turns = [...angles], folds = {};
        const seamCorners = new Set();
        for (const sp of this._curveWallOf(row.layers[0], row).spots) {
            const deg = sp.turn * 180 / Math.PI;
            if (sp.size === 1) folds[sp.start] = deg;
            else { turns[sp.start] = deg; seamCorners.add(sp.start); }
        }
        const walk = walkWall(widths.map(w => w || full), turns, folds);
        return { ...wall, pts: walk.pts, at: walk.at,
                 seams: walk.seams.map((q, j) => ({ ...q, j, angle: angles[j] })).filter(q => q.angle),
                 corners: [...walk.folds, ...walk.seams.filter((q, j) => seamCorners.has(j))] };
    }

    // ---- the Bends block ---------------------------------------------------

    _wireRiggingBends() {
        const add = document.getElementById('rigging-bend-add');
        if (!add || add.dataset.wired) return;
        add.dataset.wired = '1';
        add.addEventListener('click', () => (this._bendArm ? this.riggingBendArm(false) : this.addRiggingBend()));
        const list = document.getElementById('rigging-bend-list');
        if (list) list.addEventListener('click', (e) => {
            const btn = e.target && e.target.closest ? e.target.closest('button') : null;
            const primary = this._riggingPrimary(this._riggingScreens());
            if (!btn || !primary) return;
            if (btn.dataset.bendRemove !== undefined) this.setRiggingBend(primary, Number(btn.dataset.bendRemove), 0);
            else if (btn.dataset.bend !== undefined) {
                const r = btn.getBoundingClientRect();
                this.openRiggingBend(primary, Number(btn.dataset.bend), r.left, r.bottom - 8);
            }
        });
        const pop = document.getElementById('rigging-bend-pop');
        if (pop) pop.addEventListener('click', (e) => {
            const btn = e.target && e.target.closest ? e.target.closest('[data-bend-angle]') : null;
            const p = this._bendPop;
            if (!btn || !p) return;
            const layer = ((this.project && this.project.layers) || []).find(l => l.id === p.layerId);
            this.closeRiggingBend();
            if (!layer) return;
            const v = btn.dataset.bendAngle;
            if (p.curve) this.setRiggingCurveJoint(p.j, v === 'auto' ? null : Number(v));
            else this.setRiggingBend(layer, p.j, Number(v));
        });
    }

    // Add angle: the next click on the drawing picks the seam. A wall that can
    // take none says why at once.
    addRiggingBend() {
        const primary = this._riggingPrimary(this._riggingScreens());
        if (!primary || !this._bendReady(primary)) return false;
        this.riggingBendArm(true);
        return true;
    }

    // Can `layer`'s wall take a bend: no lock, no reason against it, and
    // lock positions to bend at (their editor opens when it has none).
    _bendReady(layer) {
        const row = this._curveRow(layer);
        if (!row) {
            this._toast(_t('{name} has a header and a footer. Pick the side to keep first.',
                { name: layer.name || _t('Screen {n}', { n: layer.id }) }), true, 6000);
            return false;
        }
        const locked = this._curveAll(row).filter(m => this._layerLocked(m));
        if (locked.length) { this._showLockedError(locked); return false; }
        const cannot = this._bendCannot(layer);
        if (cannot) {
            this._toast(_t('{name} cannot bend: {why}.', { name: this._curveWho(layer), why: cannot }), true, 7000);
            return false;
        }
        if (!hasLockPositions(this._curveRowLocks(row))) {
            this._toast(_t('This panel has no lock positions yet. Set them to bend this screen.'), true, 5000);
            this.openCurveLockEditor();
            return false;
        }
        return true;
    }

    // Waiting for the seam to be clicked, or not any more. A press anywhere
    // but the drawing, or Esc, calls it off.
    riggingBendArm(on) {
        this._bendArm = !!on;
        this._bendHover = null;
        if (this._bendArmStop) {
            window.removeEventListener('pointerdown', this._bendArmStop, true);
            window.removeEventListener('keydown', this._bendArmStop, true);
            this._bendArmStop = null;
        }
        const r = window.canvasRenderer;
        if (on) {
            this.closeRiggingBend();
            this._bendArmStop = (e) => {
                if (e.type === 'keydown') {
                    if (e.key !== 'Escape') return;
                    e.preventDefault();
                    e.stopPropagation();
                } else if ((r && e.target === r.canvas) || (e.target.closest && e.target.closest('#rigging-bend-add'))) {
                    return;
                }
                this.riggingBendArm(false);
            };
            window.addEventListener('pointerdown', this._bendArmStop, true);
            window.addEventListener('keydown', this._bendArmStop, true);
        } else if (r && r.canvas) {
            r.canvas.style.cursor = '';
        }
        this.refreshRiggingBends();
        if (r) r.render();
    }

    // The seam of `layer`'s wall nearest its own panel edge `edge` (0 its
    // left end): { layerId, key, j }, or null on a wall one panel wide.
    riggingBendAt(layer, edge) {
        const row = this._curveRow(layer);
        if (!row || row.width < 2) return null;
        const low = (row.below || []).find(b => b.layer === layer);
        const p = (low ? low.at : this.riggingOffsetIn(row, layer)) + edge;
        return { layerId: layer.id, key: row.key, j: Math.max(1, Math.min(row.width - 1, p)) - 1 };
    }

    // The seam under the mouse while Add angle waits (canvas-input.js), or
    // none: marked on the wall, and named beside the button.
    riggingBendHover(seam) {
        const was = this._bendHover;
        if ((!was && !seam) || (was && seam && was.key === seam.key && was.j === seam.j)) return;
        this._bendHover = seam;
        this.refreshRiggingBends();
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    // The angles to pick from for seam `j` of `layer`'s wall, beside a point
    // on the page. On a curved wall, the Curve's own joint.
    openRiggingBend(layer, j, clientX, clientY) {
        if (this._bendArm) this.riggingBendArm(false);
        this.closeRiggingBend();
        const row = this._curveRow(layer);
        const pop = document.getElementById('rigging-bend-pop');
        if (!row || !pop) return false;
        const ids = this._riggingWithGroups([layer]).map(l => l.id);
        if (!ids.every(id => this.selectedLayerIds && this.selectedLayerIds.has(id))) this.setSelectedLayersByIds(ids, layer.id);
        const curve = this.riggingCurveRowCurved(row);
        if (curve) {
            const locked = this._curveAll(row).filter(m => this._layerLocked(m));
            if (locked.length) { this._showLockedError(locked); return false; }
        } else if (!this._bendReady(layer)) {
            return false;
        }
        if (onCorner(row.spots, j)) {
            this._toast(_t(CORNER_WORDS), true, 5000);
            return false;
        }
        this._bendPop = { layerId: layer.id, key: row.key, j, curve };
        this._bendFillPop(pop, row, j, curve);
        pop.hidden = false;
        const w = pop.offsetWidth, h = pop.offsetHeight;
        pop.style.left = `${Math.max(6, Math.min(clientX + 12, window.innerWidth - w - 6))}px`;
        pop.style.top = `${Math.max(6, Math.min(clientY + 12, window.innerHeight - h - 6))}px`;
        this._bendPopStop = (e) => {
            if (e.type === 'keydown') {
                if (e.key !== 'Escape' || escapeCovered(pop, e)) return;
                e.preventDefault();
                e.stopPropagation();
            } else if (pop.contains(e.target)) {
                return;
            }
            this.closeRiggingBend();
        };
        window.addEventListener('pointerdown', this._bendPopStop, true);
        window.addEventListener('keydown', this._bendPopStop, true);
        if (window.canvasRenderer) window.canvasRenderer.render();
        return true;
    }

    closeRiggingBend() {
        if (this._bendPopStop) {
            window.removeEventListener('pointerdown', this._bendPopStop, true);
            window.removeEventListener('keydown', this._bendPopStop, true);
            this._bendPopStop = null;
        }
        const pop = document.getElementById('rigging-bend-pop');
        if (pop) pop.hidden = true;
        const was = this._bendPop;
        this._bendPop = null;
        if (was && window.canvasRenderer) window.canvasRenderer.render();
    }

    _bendFillPop(pop, row, j, curve) {
        pop.innerHTML = '';
        const title = document.createElement('div');
        title.className = 's3d-pop-title';
        title.textContent = _t('Between panels {a} and {b}', { a: j + 1, b: j + 2 });
        pop.appendChild(title);
        const now = this.riggingAnglesOf(row)[j] || 0;
        const auto = curve && !(String(j) in (this._curveRowSettings(row).handJoints || {}));
        const button = (value, text, on, tip) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn btn-secondary rigging-curve-btn' + (on ? ' active' : '');
            b.dataset.bendAngle = value;
            b.textContent = text;
            b.setAttribute('data-tooltip', tip);
            return b;
        };
        const angle = (a, tip, signed) => button(String(a), a ? (signed ? bendSigned(a) : formatAngle(Math.abs(a))) : _t('Flat'), !auto && Math.abs(now - a) < 1e-6, tip);
        const group = (label, buttons) => {
            if (label) {
                const q = document.createElement('div');
                q.className = 'rigging-bend-q';
                q.textContent = label;
                pop.appendChild(q);
            }
            const line = document.createElement('div');
            line.className = 'rigging-bend-angles';
            buttons.forEach(b => line.appendChild(b));
            pop.appendChild(line);
        };
        if (curve) {
            group('', [button('auto', _t('App sets it'), auto, _t('App sets it, the Curve picks the angle at this joint.')),
                       angle(0, _t('Flat, no bend at this joint.'))]);
            group(_t('Lock it at'), this._curveJointChoices(row).filter(a => a)
                .map(a => angle(a, _t('Lock this joint at {angle}. A bar in the way is replaced so two bars meet here.', { angle: formatAngle(Math.abs(a)) }))));
            return;
        }
        const { toward, away } = this._bendChoices(row);
        const tip = (a) => (a > 0
            ? _t('{angle}, the pixels turn closer together. A bar in the way is replaced so two bars meet here.', { angle: bendSigned(a) })
            : _t('{angle}, the pixels turn farther apart. A bar in the way is replaced so two bars meet here.', { angle: bendSigned(a) }));
        if (toward.length) group(_t('- Pixels closer together'), toward.map(a => angle(a, tip(a), true)));
        if (away.length) group(_t('+ Pixels farther apart'), away.map(a => angle(a, tip(a), true)));
        group('', [angle(0, _t('Flat, no bend at this seam.'))]);
    }

    refreshRiggingBends() {
        const block = document.getElementById('rigging-bends');
        const list = document.getElementById('rigging-bend-list');
        if (!block || !list) return;
        const primary = this._riggingPrimary(this._riggingScreens());
        const row = primary ? this._curveRow(primary) : null;
        const curved = !!row && this._curveAll(row).some(s3dCurveOn);
        const angles = row ? this.riggingBendList(row, true) : [];
        const count = angles.filter(a => a).length;
        // With the Curve on, only a word on the bends it keeps waiting.
        block.style.display = row && (!curved || count) ? '' : 'none';
        if (this._bendPop && (!row || this._bendPop.key !== row.key)) this.closeRiggingBend();
        if (!row) return;
        const show = (id, text) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.style.display = text ? '' : 'none';
            if (el.textContent !== text) el.textContent = text;
        };
        const add = document.getElementById('rigging-bend-add');
        if (add) {
            add.style.display = curved ? 'none' : '';
            const words = this._bendArm ? _t('Cancel') : _t('Add angle');
            if (add.textContent !== words) add.textContent = words;
        }
        show('rigging-bend-note', curved
            ? _tn('The bend you set waits while the Curve is on, and comes back when it goes off.', 'The {n} bends you set wait while the Curve is on, and come back when it goes off.', count)
            : !this._bendArm ? ''
                : this._bendHover ? _t('Between panels {a} and {b}. Click to pick its angle.', { a: this._bendHover.j + 1, b: this._bendHover.j + 2 })
                    : _t('Click the seam on the wall where it bends. Esc stops.'));
        const { toward, away } = this._bendChoices(row);
        const offered = (a) => [...toward, ...away].some(x => Math.abs(x - a) < 1e-6);
        const rows = curved ? [] : angles.map((a, j) => ({ a, j, ok: offered(a) })).filter(b => b.a);
        const sig = JSON.stringify([row.key, rows]);
        if (list.dataset.sig !== sig) {
            list.dataset.sig = sig;
            list.innerHTML = '';
            rows.forEach(({ a, j, ok }) => {
                const el = document.createElement('div');
                el.className = 'rigging-bend-row';
                const pick = document.createElement('button');
                pick.type = 'button';
                pick.className = 'btn btn-secondary rigging-bend-pick';
                pick.dataset.bend = String(j);
                pick.setAttribute('data-tooltip', _t('Change this bend, pick another angle, the other way, or flat.'));
                const where = document.createElement('span');
                where.textContent = _t('Panels {a} and {b}', { a: j + 1, b: j + 2 });
                const what = document.createElement('span');
                what.className = 'rigging-bend-what';
                what.textContent = ok ? bendSigned(a) : _t('{angle}, not a lock position', { angle: bendSigned(a) });
                pick.append(where, what);
                const off = document.createElement('button');
                off.type = 'button';
                off.className = 'btn btn-secondary rigging-bend-off';
                off.dataset.bendRemove = String(j);
                off.textContent = '×';
                off.setAttribute('aria-label', _t('Remove bend'));
                off.setAttribute('data-tooltip', _t('Remove bend, the wall goes straight here again.'));
                el.append(pick, off);
                list.appendChild(el);
            });
        }
        show('rigging-bend-head', bendCrewLine(rows.map(b => ({ a: b.a, p: b.j + 1 }))));
        // (a screen with corners shows its bends on the Corners' plan)
        const cornered = (row.spots || []).length > 0 && !this._curveMulti(row);
        this._bendDrawPlan(document.getElementById('rigging-bend-plan'), rows.length && !cornered ? this.riggingWallPlan(primary) : null);
    }

    // The wall from above, as built, the audience at the bottom: a dot at
    // each bend, red at a corner.
    _bendDrawPlan(host, plan) {
        if (!host) return;
        host.style.display = plan ? '' : 'none';
        if (!plan) { host.innerHTML = ''; host.dataset.sig = ''; return; }
        const W = Math.max(120, (host.clientWidth || 200) - 2);
        const sig = JSON.stringify([plan.pts.map(p => [Math.round(p.x), Math.round(p.y)]), plan.angles, W]);
        if (host.dataset.sig === sig) return;
        host.dataset.sig = sig;
        host.innerHTML = '';
        const xs = plan.pts.map(p => p.x), ys = plan.pts.map(p => p.y);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        const pad = 8, foot = 14;
        const w = Math.max(1, x1 - x0), d = Math.max(0, y1 - y0);
        const k = Math.min((W - 2 * pad) / w, d > 0 ? 80 / d : Infinity);
        const H = Math.round(d * k + 2 * pad + foot);
        const ox = (W - w * k) / 2 - x0 * k, oy = pad - y0 * k;
        const svg = document.createElementNS(NS, 'svg');
        Object.entries({ width: W, height: H, viewBox: `0 0 ${W} ${H}` }).forEach(([n, v]) => svg.setAttribute(n, String(v)));
        svg.style.display = 'block';
        const el = (tag, attrs, text) => {
            const e = document.createElementNS(NS, tag);
            Object.entries(attrs).forEach(([n, v]) => e.setAttribute(n, String(v)));
            if (text) e.textContent = text;
            svg.appendChild(e);
        };
        const at = (p) => [(p.x * k + ox).toFixed(1), (p.y * k + oy).toFixed(1)];
        el('polyline', { points: plan.pts.map(p => at(p).join(',')).join(' '), fill: 'none', stroke: '#ddd', 'stroke-width': 2, 'stroke-linejoin': 'round' });
        plan.seams.forEach(q => el('circle', { cx: at(q)[0], cy: at(q)[1], r: 3, fill: '#4fc3f7', 'data-bend-dot': q.j }));
        plan.corners.forEach(q => el('circle', { cx: at(q)[0], cy: at(q)[1], r: 3.5, fill: '#e22330', 'data-corner-dot': '' }));
        el('text', { x: W / 2, y: H - 3, 'text-anchor': 'middle', 'font-size': 10, fill: '#999' }, _t('Audience'));
        host.appendChild(svg);
    }
}

for (const k of Object.getOwnPropertyNames(_Bends.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Bends.prototype, k));
    }
}

// The plain functions, for the tests.
window.riggingBendMath = { bendCrewLine, bendTag, walkWall };
