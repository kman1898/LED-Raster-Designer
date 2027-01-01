// curve-math: the curve calculator's math for the Header/Footer tab's Curve.
// A wall of flat panels joined by curve locks (the header or footer bars)
// that only lock at certain angles: given the curve asked for, it works out
// which bars go where, the angle at every join between bars, what that
// actually builds (sweep, % of a circle, radius to the front face, width,
// depth) and how far it lands off the drawn arc.
//
// Plain functions, no DOM: tests/test_curve_math.py runs this file under
// node with the curve calculator's own tests (tests/js/curve_*.test.mjs),
// and the app imports it as an ES module (app-curve.js).
//
// The house rules, from the curve calculator's owner (do not reverse them):
// - A curve is how much of a full circle the wall covers, measured on the
//   front face of the LED, entered as a % or as degrees of sweep.
// - Radius is to the front face; the locks pivot in the face plane.
// - A joint can always be left flat. A joint inside a bar cannot bend.
// - The bar sizes are stock, not an order: the calculator decides where
//   each bar goes. No per-joint angle pinning.
// - "Even" is one angle at a regular spacing. Simplest is the default.
// - Everything reported is measured off the built polygon, sweep through
//   corners only; a closest match is never presented as exact.
// - SI inside (meters, degrees); imperial only at the display (Units).
// - Bad input returns errors and a zeroed result, never NaN.

// ---- Units: the only place imperial exists ---------------------------------
/**
 * The only place imperial exists. Everything upstream is meters and degrees.
 */

const M_PER_FT = 0.3048;
const M_PER_IN = 0.0254;

/** A meter value in the user's working unit, for an editable field. */
export function toDisplay(m, system) {
  return system === 'imperial' ? m / M_PER_FT : m;
}

/** Back to meters from whatever the user typed. */
export function fromDisplay(v, system) {
  return system === 'imperial' ? v * M_PER_FT : v;
}

export const lengthUnitLabel = (system) => (system === 'imperial' ? 'ft' : 'm');

/** Feet and inches to the nearest eighth, the way a tape reads. */
export function feetInches(m) {
  if (!Number.isFinite(m)) return '';
  const sign = m < 0 ? '-' : '';
  const totalIn = Math.abs(m) / M_PER_IN;
  let ft = Math.floor(totalIn / 12);
  let inches = totalIn - ft * 12;

  let whole = Math.floor(inches);
  let eighths = Math.round((inches - whole) * 8);
  if (eighths === 8) {
    eighths = 0;
    whole += 1;
  }
  if (whole === 12) {
    whole = 0;
    ft += 1;
  }

  const g = gcd(eighths, 8);
  const frac = eighths === 0 ? '' : `${eighths / g}/${8 / g}`;
  const inchPart = (n) => `${n}${frac ? ` ${frac}` : ''}"`;

  // Under a foot, read it the way a tape does: 1/2", not 0' 0 1/2". The whole
  // inches are only dropped when there are none AND a fraction to show instead.
  if (ft === 0) return `${sign}${whole === 0 && frac ? `${frac}"` : inchPart(whole)}`;
  return `${sign}${ft}' ${inchPart(whole)}`;
}

function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

/** Primary length readout in the chosen system. */
export function formatLength(m, system) {
  if (!Number.isFinite(m)) return _t('straight');
  if (system === 'imperial') return feetInches(m);
  return `${m.toFixed(m < 10 ? 3 : 2)} m`;
}

/** The same value in the other system, for the small print beside it. */
export function formatLengthAlt(m, system) {
  if (!Number.isFinite(m)) return '';
  return system === 'imperial' ? `${m.toFixed(3)} m` : feetInches(m);
}

/**
 * Small distances, how far off an arc, how much a wall runs over. Millimeters
 * read better than "0.013 m" on a metric job; feet and inches on an imperial one.
 */
export function formatSmall(m, system) {
  if (!Number.isFinite(m)) return '';
  if (system === 'imperial') return feetInches(m);
  return Math.abs(m) < 1 ? formatMm(m) : `${m.toFixed(2)} m`;
}

export function formatMm(m) {
  if (!Number.isFinite(m)) return '';
  const mm = m * 1000;
  return `${Math.abs(mm) < 10 ? mm.toFixed(1) : mm.toFixed(0)} mm`;
}

/** Angles without trailing zeros: 5°, 7.5°, 2.39°. */
export function formatAngle(deg, places = 2) {
  if (!Number.isFinite(deg)) return '';
  const rounded = Number(deg.toFixed(places));
  return `${rounded}°`;
}

export function formatPercent(pct, places = 1) {
  if (!Number.isFinite(pct)) return '';
  return `${pct.toFixed(places)}%`;
}

/** Small distances as an editable number: millimeters, or inches on an imperial job. */
export const toSmallDisplay = (m, system) =>
  system === 'imperial' ? m / M_PER_IN : m * 1000;
export const fromSmallDisplay = (v, system) =>
  system === 'imperial' ? v * M_PER_IN : v / 1000;
export const smallUnitLabel = (system) => (system === 'imperial' ? _t('inches') : 'mm');

/**
 * The Curve's Close enough box, from its millimeters: mm to a tenth, or
 * inches. Inches within half a millimeter of a tape mark (an eighth) read
 * as the mark, so the 25 mm default reads 1, the way the warnings put it,
 * not 0.98 (QA, 2026-11-10); anything else to a hundredth.
 */
export function toleranceField(mm, system) {
  if (!Number.isFinite(mm)) return '';
  if (system !== 'imperial') return String(Math.round(mm * 10) / 10);
  const inches = mm / 25.4;
  const mark = Math.round(inches * 8) / 8;
  return String(Math.abs(mark - inches) * 25.4 <= 0.5 ? mark : Math.round(inches * 100) / 100);
}

/** A short length for a label: "0.5 m", "1 m", "1.5 m", or feet and inches. */
export function formatShortLength(m, system) {
  if (!Number.isFinite(m)) return '';
  if (system === 'imperial') return feetInches(m);
  return `${Number(m.toFixed(3))} m`;
}

// ---- Geometry: the wall built panel by panel, and measured -----------------


/**
 * Plan-view geometry.
 *
 * Everything the app reports is measured off a polyline that is actually built
 * panel by panel, rather than read out of an idealized arc formula. That matters
 * the moment the joints carry mixed detents: the shape is then a polygon that no
 * single radius describes, and only the built geometry tells the truth about
 * where the ends land.
 *
 * Frame: +x runs along the wall left to right, +y points at the audience. The
 * wall is centerd so its midpoint sits at the origin facing +y, which is how a
 * crew builds it, from the center out.
 */

export const rad = (deg) => (deg * Math.PI) / 180;
export const deg = (r) => (r * 180) / Math.PI;

/** Angle a panel of width `w` subtends on a circle of radius `R` through the joints. */
export function angleForChord(w, R) {
  if (!(R > 0) || !Number.isFinite(R)) return 0;
  const ratio = w / (2 * R);
  if (ratio >= 1) return 180; // Panel is wider than the circle: geometrically impossible.
  return 2 * deg(Math.asin(ratio));
}

/** Radius of the circle through the joints, given panel width and the angle per joint. */
export function radiusForAngle(w, angleDeg) {
  if (angleDeg <= 0) return Infinity;
  return w / (2 * Math.sin(rad(angleDeg) / 2));
}

/**
 * Radius to the front face of the panels, given the angle per joint, the
 * distance from the center to the middle of each tile, w / (2 tan(angle/2)).
 */
export function faceRadiusForAngle(w, angleDeg) {
  if (angleDeg <= 0) return Infinity;
  return w / (2 * Math.tan(rad(angleDeg) / 2));
}

/** Depth of a circular arc of radius R spanning `sweepDeg`. */
export function arcDepth(R, sweepDeg) {
  if (!Number.isFinite(R)) return 0;
  return R * (1 - Math.cos(rad(sweepDeg) / 2));
}

/** Straight-line chord of a circular arc of radius R spanning `sweepDeg`. */
export function arcChord(R, sweepDeg) {
  if (!Number.isFinite(R)) return 0;
  return 2 * R * Math.sin(rad(sweepDeg) / 2);
}

function rotate(p, a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/** Perpendicular distance from `p` to the infinite line through a and b. */
function distanceToLine(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs(dy * (p.x - a.x) - dx * (p.y - a.y)) / len;
}

/** Where `p` lands when dropped perpendicularly onto the line through a and b. */
function footOnLine(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return a;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** Center of the circle through three points, or null when they are collinear. */
function circumcenter(a, b, c) {
  const bx = b.x - a.x;
  const by = b.y - a.y;
  const cx = c.x - a.x;
  const cy = c.y - a.y;
  const d = 2 * (bx * cy - by * cx);
  if (Math.abs(d) < 1e-15) return null;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;
  return { x: a.x + (cy * b2 - by * c2) / d, y: a.y + (bx * c2 - cx * b2) / d };
}

/**
 * A dragged datum, snapped to something a crew can set out from: the middle of
 * a panel (a whole number) or a joint (a half), within the wall.
 */
export function snapDatum(position, panelCount) {
  const half = Math.round(position * 2) / 2;
  return Math.min(Math.max(half, 0.5), panelCount + 0.5);
}

/** "panel 5", or "between panels 8 and 9" for a joint. */
export function datumLabel(at) {
  if (Number.isInteger(at)) return _t('panel {n}', { n: at });
  const k = at - 0.5;
  return _t('between panels {a} and {b}', { a: k, b: k + 1 });
}

/**
 * Walk the wall panel by panel, then sit it on its datum.
 *
 * The datum is where the wall and the drawing touch: the middle for a wall built
 * center out, or the fixed end for one built from an end. It sets where the
 * wall touches the drawing, not which way the wall points (owner, 2026-12-13):
 * a wall built from an end or a dragged point is measured against the drawing
 * turned about the datum the way it fits best (turnedDeviation), so the same
 * wall reads the same from either end.
 *
 * Concave turns left (center of curvature in front of the screen, at +y);
 * convex turns right. Panel faces sit `pivotOffsetM` in front of the hinge
 * polyline along each panel's own normal, which is what opens the joint gap.
 */
export function buildCurve(input) {
  const { widths, joints, direction, pivotOffsetM, panelDepthM, wallHeightM } = input;
  const anchor = input.anchor ?? 'center';
  const n = widths.length;
  const turnSign = direction === 'concave' ? 1 : -1;

  // 1. Walk the hinge polyline, accumulating heading.
  const headings = [];
  const pts = [{ x: 0, y: 0 }];
  let h = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) h += turnSign * rad(joints[i - 1] ?? 0);
    headings.push(h);
    const prev = pts[i];
    pts.push({ x: prev.x + widths[i] * Math.cos(h), y: prev.y + widths[i] * Math.sin(h) });
  }

  // 2. Put the datum at the origin, facing +y. Center out, that is the middle
  //    joint (even panel count) or the middle of the center panel (odd); from an
  //    end, it is that end's corner and that panel's heading.
  let anchorPoint;
  let anchorHeading;
  if (typeof anchor === 'number') {
    const at = snapDatum(anchor, n);
    if (Number.isInteger(at)) {
      // The middle of a panel, square to the frame.
      anchorPoint = { x: (pts[at - 1].x + pts[at].x) / 2, y: (pts[at - 1].y + pts[at].y) / 2 };
      anchorHeading = headings[at - 1];
    } else {
      // A joint: the corner itself, split evenly between the panels either side.
      // At either end there is only one panel to take the heading from.
      const k = at - 0.5; // vertex index: joint between panels k and k+1
      anchorPoint = pts[k];
      anchorHeading =
        k === 0 ? headings[0] : k === n ? headings[n - 1] : (headings[k - 1] + headings[k]) / 2;
    }
  } else if (anchor === 'left') {
    anchorPoint = pts[0];
    anchorHeading = headings[0];
  } else if (anchor === 'right') {
    anchorPoint = pts[n];
    anchorHeading = headings[n - 1];
  } else if (n % 2 === 0) {
    anchorPoint = pts[n / 2];
    anchorHeading = (headings[n / 2 - 1] + headings[n / 2]) / 2;
  } else {
    const i = (n - 1) / 2;
    anchorPoint = { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 };
    anchorHeading = headings[i];
  }
  const spin = -anchorHeading;
  const shifted = pts.map((p) => rotate({ x: p.x - anchorPoint.x, y: p.y - anchorPoint.y }, spin));
  const finalHeadings = headings.map((a) => a + spin);

  // 3. Offset each panel face forward along its own normal. The front normal of
  //    a panel running left to right at heading a is (-sin a, cos a).
  const placements = [];
  for (let i = 0; i < n; i++) {
    const a = finalHeadings[i];
    const nx = -Math.sin(a);
    const ny = Math.cos(a);
    const face = [
      { x: shifted[i].x + pivotOffsetM * nx, y: shifted[i].y + pivotOffsetM * ny },
      { x: shifted[i + 1].x + pivotOffsetM * nx, y: shifted[i + 1].y + pivotOffsetM * ny },
];
    const rear = [
      { x: face[0].x - panelDepthM * nx, y: face[0].y - panelDepthM * ny },
      { x: face[1].x - panelDepthM * nx, y: face[1].y - panelDepthM * ny },
];
    placements.push({ index: i + 1, face, rear, heading_deg: deg(a) });
  }

  return {
    vertices: shifted,
    placements,
    measurements: measure({ vertices: shifted, placements, joints, widths, wallHeightM }),
  };
}

function measure(input) {
  const { vertices, placements, joints, widths, wallHeightM } = input;

  const facePts = placements.flatMap((p) => [p.face[0], p.face[1]]);
  const start = facePts[0];
  const end = facePts[facePts.length - 1];

  const chord = Math.hypot(end.x - start.x, end.y - start.y);
  const faceMids = placements.map((p) => ({
    x: (p.face[0].x + p.face[1].x) / 2,
    y: (p.face[0].y + p.face[1].y) / 2,
  }));

  // The deepest point is the one furthest from the chord line, which on a
  // concave wall is the middle, NOT the point furthest from the origin, since
  // the frame is centerd on the middle and it is the ends that swing out. Panel
  // midpoints are candidates too: on an odd panel count the center panel is
  // parallel to the chord, and its midpoint, not a corner, is where the depth
  // dimension belongs. Ties go to the point nearest the middle of the chord.
  const chordMid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  let depth = 0;
  let apex = chordMid;
  let apexOffset = Infinity;
  for (const p of [...facePts, ...faceMids]) {
    const d = distanceToLine(p, start, end);
    const off = Math.hypot(p.x - chordMid.x, p.y - chordMid.y);
    if (d > depth + 1e-9 || (Math.abs(d - depth) <= 1e-9 && off < apexOffset)) {
      depth = Math.max(depth, d);
      apex = p;
      apexOffset = off;
    }
  }

  const totalTurn = joints.reduce((s, a) => s + a, 0);

  // Effective radius through first / middle / last, which is exact for a true
  // arc and a fair summary of a mixed-detent polygon.
  // The wall's shape is set by its CORNERS, the ends and every joint that
  // actually bends. A vertex inside a straight run (a flat joint, or the joints
  // a wide footer holds rigid) lies on a chord, not on the curve, so a circle
  // through one of those reads the wall wrong: five 3-panel runs at 5° a joint
  // read 24.1° of sweep instead of 25°. Fit the circle through corners only.
  const corners = [0];
  joints.forEach((a, i) => {
    if (a !== 0) corners.push(i + 1);
  });
  corners.push(vertices.length - 1);

  const first = vertices[0];
  const last = vertices[vertices.length - 1];
  const span = widths.reduce((s, w) => s + w, 0);
  // A closed ring puts both ends on the same point, and a circle through
  // first / middle / last is then undefined. Detect it and read the circle off
  // corners a third of the way round instead.
  const closed = Math.hypot(last.x - first.x, last.y - first.y) < span * 1e-9 && totalTurn > 0;

  // The corner nearest the middle of the wall, by panel count.
  const mid = vertices.length / 2;
  const midCorner = corners.slice(1, -1).reduce(
    (best, c) => (Math.abs(c - mid) < Math.abs(best - mid) ? c : best),
    corners.length > 2 ? corners[1] : Math.floor(mid),
);
  const [a, b, c] = closed
    ? [first, vertices[corners[Math.floor(corners.length / 3)]], vertices[corners[Math.floor((2 * corners.length) / 3)]]]
    : [first, vertices[midCorner], last];
  const center = circumcenter(a, b, c);

  // Radius through the corners, exact for an even curve, and a fair summary of
  // a mixed one, because every point used is a real corner of the wall.
  const radiusJoints = center ? Math.hypot(a.x - center.x, a.y - center.y) : Infinity;

  // Sweep is the arc the wall's actual shape covers, from the same circle.
  // Summing the joint angles instead goes wrong as soon as the end joints are
  // left flat, a 30 % wall built from 7.5° joints read 27 % while sitting 15 mm
  // off the drawn 30 % arc.
  const sweep = closed ? 360 : center ? sweepThrough(first, vertices[midCorner], last) : 0;

  // Radius to the face: from that center to the middle of each straight run
  // between corners, averaged. For an even curve every run sits the same
  // distance out, so this is exact, one panel per run or five.
  let radiusFace = Infinity;
  if (center && corners.length > 2) {
    let total = 0;
    let runs = 0;
    for (let i = 0; i + 1 < corners.length; i++) {
      const from = placements[corners[i]].face[0];
      const to = placements[corners[i + 1] - 1].face[1];
      total += Math.hypot((from.x + to.x) / 2 - center.x, (from.y + to.y) / 2 - center.y);
      runs += 1;
    }
    radiusFace = total / runs;
  }

  // Footprint is the deck space the wall eats: width across by depth back. That
  // has to be measured square to the wall's own chord, not to whatever frame the
  // datum put it in, anchored at an end, the chord runs off at an angle and the
  // box read 6.3 m × 4.2 m for a wall 7.5 m wide and 1.2 m deep.
  const chordAngle = chord > 0 ? Math.atan2(end.y - start.y, end.x - start.x) : 0;
  const cos = Math.cos(-chordAngle);
  const sin = Math.sin(-chordAngle);
  // Loops, not Math.max(...spread): a spread of a few tens of thousands of
  // points overflows the call stack and took the whole page down.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pl of placements)
    for (const p of [...pl.face, ...pl.rear]) {
      const x = p.x * cos - p.y * sin;
      const y = p.x * sin + p.y * cos;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }

  return {
    sweep_deg: sweep,
    percent_circle: (sweep / 360) * 100,
    total_turn_deg: totalTurn,
    radius_joints_m: radiusJoints,
    radius_face_m: radiusFace,
    chord_m: chord,
    depth_m: depth,
    depth_apex: apex,
    depth_foot: footOnLine(apex, start, end),
    // Depth over width stops meaning anything once the ends curl back toward
    // each other; past a half round the UI says so instead of printing it.
    depth_ratio_pct: sweep <= 180 && chord > 0 ? (depth / chord) * 100 : 0,
    arc_length_m: span,
    footprint_w_m: maxX - minX,
    footprint_d_m: maxY - minY,
    wall_height_m: wallHeightM,
  };
}

/**
 * Arc, in degrees, from `a` to `c` on the circle through a, b and c, going the
 * way that passes b.
 *
 * Past a half round the chord alone is ambiguous. This used to decide it by
 * whether b sat more than R off the chord, wrong on odd panel counts, where b
 * is half a panel off the apex: three panels at 55 % read as 45 %. The circle's
 * center settles it: the arc is the long way round exactly when the center is
 * on the same side of the chord as the wall.
 */
function sweepThrough(a, b, c) {
  const bx = b.x - a.x;
  const by = b.y - a.y;
  const cx = c.x - a.x;
  const cy = c.y - a.y;
  const d = 2 * (bx * cy - by * cx);
  if (Math.abs(d) < 1e-15) return 0; // Collinear: a straight wall.
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;
  // Circle center, relative to a.
  const ox = (cy * b2 - by * c2) / d;
  const oy = (bx * c2 - cx * b2) / d;
  const R = Math.hypot(ox, oy);
  const chord = Math.hypot(cx, cy);
  const minor = 2 * deg(Math.asin(Math.min(1, chord / (2 * R))));
  const side = (px, py) => cx * py - cy * px; // sign: which side of a→c
  const centerSide = side(ox, oy);
  if (Math.abs(centerSide) < 1e-12 * chord * R) return 180;
  return Math.sign(centerSide) === Math.sign(side(bx, by)) ? 360 - minor : minor;
}

/**
 * Turn the wall level for drawing: chord horizontal, bow toward the audience.
 *
 * The datum decides how the wall is CALCULATED, anchored at an end, that end
 * sits square to the frame and the rest of the wall sweeps away from it, which
 * on screen reads as the whole wall tilted over. Rotation is rigid, so it
 * changes no distance and no deviation; it is purely how the thing is looked at.
 * The drawn arc takes the same rotation plus the turn the wall was measured at
 * (fitTurn), or the two stop lining up at the datum and the gap drawn is not
 * the gap quoted.
 */
export function levelAngle(placements) {
  if (placements.length === 0) return 0;
  const start = placements[0].face[0];
  const end = placements[placements.length - 1].face[1];
  return Math.atan2(end.y - start.y, end.x - start.x);
}

export function rotatePoints(points, angle) {
  const c = Math.cos(-angle);
  const s = Math.sin(-angle);
  return points.map((p) => ({ ...p, x: p.x * c - p.y * s, y: p.x * s + p.y * c }));
}

export function rotatePlacements(placements, angle) {
  return placements.map((p) => ({
    ...p,
    face: rotatePoints(p.face, angle),
    rear: rotatePoints(p.rear, angle),
    heading_deg: p.heading_deg - (angle * 180) / Math.PI,
  }));
}

/** Worst gap between corresponding points of two walls built the same way. */
export function maxDeviation(a, b) {
  const n = Math.min(a.length, b.length);
  let worst = 0;
  for (let i = 0; i < n; i++) worst = Math.max(worst, Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y));
  return worst;
}

/**
 * The built wall turned about its datum (the origin of both walls) to sit
 * closest to the drawing: { turn, deviation }, where `turn` is the angle,
 * in radians, the built wall turns through (counterclockwise) and
 * `deviation` its worst corner's distance from the drawing once turned.
 *
 * Owner, 2026-12-13 ("fix it"): the Build from point is where the wall
 * touches the drawing; it does not fix which way the wall points. Laid
 * square to the frame at an end, the first straight run of a wall built
 * from the left ran along the drawn arc's end tangent while the arc curved
 * away under it, and a wall right on the drawing read half a meter off.
 * Every build from an end or a dragged point is measured this way
 * (turnedDeviation). A center build is measured as it sits, square to the
 * middle, exactly as before: one that mirrors fits best that way already.
 * A wall that sits best as it is is not turned at all.
 */
export function fitTurn(vertices, wanted) {
  const base = maxDeviation(vertices, wanted);
  const n = Math.min(vertices.length, wanted.length);
  if (n < 2) return { turn: 0, deviation: base };
  const at = (a) => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const v = vertices[i];
      const d = Math.hypot(v.x * c - v.y * s - wanted[i].x, v.x * s + v.y * c - wanted[i].y);
      if (d > worst) worst = d;
    }
    return worst;
  };
  // A scan across a wide window, then the best step narrowed down. Each
  // corner's distance rises steadily either side of its own best turn, so
  // the worst of them has one low point near the best step.
  const STEP = rad(1);
  const SPAN = 30;
  let best = 0;
  let bestDev = base;
  for (let k = -SPAN; k <= SPAN; k++) {
    if (k === 0) continue;
    const d = at(k * STEP);
    if (d < bestDev) { bestDev = d; best = k * STEP; }
  }
  let lo = best - STEP;
  let hi = best + STEP;
  const g = (Math.sqrt(5) - 1) / 2;
  let a = hi - g * (hi - lo);
  let b = lo + g * (hi - lo);
  let fa = at(a);
  let fb = at(b);
  for (let i = 0; i < 60 && hi - lo > 1e-12; i++) {
    if (fa < fb) { hi = b; b = a; fb = fa; a = hi - g * (hi - lo); fa = at(a); }
    else { lo = a; a = b; fa = fb; b = lo + g * (hi - lo); fb = at(b); }
  }
  const mid = fa < fb ? a : b;
  const midDev = Math.min(fa, fb);
  if (midDev < bestDev) { bestDev = midDev; best = mid; }
  // Not worth turning for less than a hundredth of a millimeter.
  if (bestDev > base - 1e-5) return { turn: 0, deviation: base };
  return { turn: best, deviation: bestDev };
}

/** A build against the drawing from its datum: turned to fit (fitTurn), but as it sits from the center. */
export function turnedDeviation(vertices, wanted, anchor) {
  return (anchor ?? 'center') === 'center' ? { turn: 0, deviation: maxDeviation(vertices, wanted) } : fitTurn(vertices, wanted);
}

/**
 * Offset between the two panel faces meeting at a joint, meters.
 *
 * Rotating about a hinge that sits behind the face swings the front edges apart
 * on a convex bend and into each other on a concave one. Zero when the hardware
 * pivots in the plane of the face, which is why good curve locks do.
 */
export function faceGap(angleDeg, pivotOffsetM, direction) {
  const magnitude = 2 * pivotOffsetM * Math.sin(rad(angleDeg) / 2);
  return direction === 'concave' ? -magnitude : magnitude;
}

// ---- Targets: the curve asked for, as one angle per joint ------------------

/**
 * Turning a curve spec into one number: the angle a perfect arc wants at every
 * joint.
 *
 * There is no standard meaning for a "% curve" in LED, manufacturers and every
 * published calculator spec radius, sweep, chord, sagitta and cabinet-to-cabinet
 * angle instead. So rather than pick a house definition and bury it, each way of
 * saying it is a mode here, and the solver reports the curve in all of them.
 */

/** Largest sweep a wall of `count` panels can have before it closes on itself. */
const MAX_SWEEP_DEG = 360;

function bisect(f, lo, hi) {
  // f must be monotonic on [lo, hi]. 60 halvings is well past double precision
  // on any angle we care about and costs nothing.
  let a = lo;
  let b = hi;
  const fa = f(a);
  const fb = f(b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (fa > 0 === fb > 0) return fa * fa < fb * fb ? a : b; // No sign change: clamp to the closer end.
  for (let i = 0; i < 60; i++) {
    const m = (a + b) / 2;
    if (f(a) > 0 === f(m) > 0) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

/**
 * The per-joint angle a true arc wants, degrees.
 *
 * A wall of n panels spans n * angle of arc: there are only n-1 joints, but the
 * arc runs half a panel past the outermost joint at each end.
 */
export function idealAngle(target, ctx) {
  const { widthM: w, count: n, maxAngleDeg, pivotOffsetM: p, direction } = ctx;
  if (n < 2 || !(w > 0)) return 0;

  const fromSweep = (sweepDeg) => Math.max(0, Math.min(MAX_SWEEP_DEG, sweepDeg)) / n;
  const v = target.value;

  switch (target.mode) {
    case 'percent_circle':
      return fromSweep(sweepForPercent(v));

    case 'sweep_deg':
      return fromSweep(v);

    case 'angle_per_joint':
      return Math.max(0, v);

    case 'percent_max_angle':
      return Math.max(0, (v / 100) * maxAngleDeg);

    case 'radius': {
      if (!(v > 0)) return 0;
      if (target.radius_ref === 'joints') return angleForChord(w, v);
      // Face radius = w / (2 tan(angle/2)) offset by the hinge depth: the face
      // sits inboard of the hinge circle on a concave bend, outboard on convex.
      const apothem = direction === 'concave' ? v + p : v - p;
      if (!(apothem > 0)) return 180;
      return 2 * (180 / Math.PI) * Math.atan(w / (2 * apothem));
    }

    case 'depth_ratio': {
      // depth/chord = tan(halfSweep/2)/2 for a circular arc, so it inverts cleanly.
      const ratio = v / 100;
      if (!(ratio > 0)) return 0;
      const halfSweep = 2 * Math.atan(2 * ratio);
      return fromSweep((2 * halfSweep * 180) / Math.PI);
    }

    case 'depth': {
      if (!(v > 0)) return 0;
      // Depth grows monotonically with the joint angle until the wall closes.
      const depthAt = (angle) =>
        arcDepth(radiusForAngle(w, angle), Math.min(MAX_SWEEP_DEG, angle * n)) - v;
      return bisect(depthAt, 1e-6, MAX_SWEEP_DEG / n);
    }

    case 'chord': {
      if (!(v > 0)) return 0;
      // Chord shrinks from n*w as the wall wraps, so the sign convention flips.
      const chordAt = (angle) =>
        v - arcChord(radiusForAngle(w, angle), Math.min(MAX_SWEEP_DEG, angle * n));
      return bisect(chordAt, 1e-6, MAX_SWEEP_DEG / n);
    }
  }
}

/** A curve percentage as degrees of sweep: 20 % of a circle is 72°. */
export function sweepForPercent(pct) {
  return (pct / 100) * 360;
}

/** Degrees of sweep as a curve percentage: 72° is 20 % of a circle. */
export function percentForSweep(deg) {
  return (deg / 360) * 100;
}

/**
 * The two ways a curve is entered. Both are the same thing, how much of a
 * circle the wall covers, said in the unit the drawing or the designer used.
 */

/** The curve as the other entry would say it, so switching never changes the wall. */
export function convertCurveEntry(value, from, to) {
  if (from === to) return value;
  return to === 'sweep_deg' ? sweepForPercent(value) : percentForSweep(value);
}

/**
 * The Curve's third way to say it (owner, 2026-11-24): the radius to the
 * front face, in meters. A wall of `panels` panels `panelWidthM` wide spans
 * `panels` times the angle at each joint (idealAngle), and the face of a
 * panel turned by that angle stands at faceRadiusForAngle from the middle:
 * the calculator's own `radius` target, read the other way. The face
 * radius a sweep in degrees gives on that wall (Infinity when straight).
 */
export function radiusForSweep(sweepDeg, panels, panelWidthM) {
  if (!(panels > 0) || !(panelWidthM > 0) || !(sweepDeg > 0)) return Infinity;
  return faceRadiusForAngle(panelWidthM, sweepDeg / panels);
}

/** The sweep in degrees a face radius in meters gives on that wall. */
export function sweepForRadius(radiusM, panels, panelWidthM) {
  if (!(panels > 0) || !(panelWidthM > 0) || !Number.isFinite(radiusM)) return 0;
  if (!(radiusM > 0)) return 180 * panels;
  return 2 * deg(Math.atan(panelWidthM / (2 * radiusM))) * panels;
}

/**
 * A Curve setting's value as degrees of sweep on a wall of `panels` panels
 * `panelWidthM` wide: `entry` 'degrees', 'percent' of a circle, or
 * 'radius' to the face in meters.
 */
export function curveSweep(entry, value, panels, panelWidthM) {
  if (entry === 'radius') return sweepForRadius(value, panels, panelWidthM);
  return entry === 'degrees' ? value : sweepForPercent(value);
}

/** The same curve said in another of the Curve's three entries, on that wall. */
export function convertCurveValue(value, from, to, panels, panelWidthM) {
  if (from === to) return value;
  const sweep = curveSweep(from, value, panels, panelWidthM);
  if (to === 'radius') return radiusForSweep(sweep, panels, panelWidthM);
  return to === 'degrees' ? sweep : percentForSweep(sweep);
}

/** Radius through the joints implied by an ideal angle, meters. */
export function targetRadius(angleDeg, widthM) {
  return radiusForAngle(widthM, angleDeg);
}

// ---- Fitting: the wanted angle onto the angles the hardware has ------------

/**
 * Fitting a wanted angle onto the angles the hardware actually has.
 *
 * A perfect arc almost never lands on a detent. With 500 mm tiles on a 12 m
 * radius the joints want 2.39°, and a footer that does 2 / 5 / 7.5 / 10 cannot
 * do that. So the angle gets dithered across the joints: run the running error
 * forward and take whichever detent keeps the accumulated heading closest to
 * the arc. That beats rounding every joint the same way, which walks the ends of
 * the wall a long way off the drawing.
 */

/**
 * Clean a user-entered detent list: positive, sorted, de-duplicated, plus 0.
 *
 * Flat is always on the list. Leaving it off once forced every joint of a 10 %
 * curve onto a 5° footer and built 100° instead of 36°, the right answer there
 * is a handful of curved joints and the rest straight.
 */
export function usableDetents(hardware, direction) {
  const limit =
    direction === 'concave' ? hardware.max_concave_deg : hardware.max_convex_deg;
  const set = new Set        ([0]);
  for (const d of hardware.detents_deg) {
    const v = Math.abs(d);
    if (!Number.isFinite(v) || v === 0) continue;
    if (limit !== null && v > limit + 1e-9) continue;
    set.add(v);
  }
  return [...set].sort((a, b) => a - b);
}

/** The biggest angle this hardware can be locked to in this direction. */
export function maxAngle(hardware, direction) {
  const usable = usableDetents(hardware, direction).filter((d) => d > 0);
  return usable.length ? usable[usable.length - 1] : 0;
}

// The angles joint `i` may take: `canCurve(i)` true (every option), false
// (flat only), or a list of its own (an angle set by hand, the only one).
function choicesAt(canCurve, options, i) {
  const c = canCurve(i);
  return Array.isArray(c) ? c : (c ? options : [0]);
}

function nearest(value, options) {
  let best = options[0] ?? 0;
  let bestErr = Math.abs(value - best);
  for (const o of options) {
    const err = Math.abs(value - o);
    if (err < bestErr - 1e-12) {
      best = o;
      bestErr = err;
    }
  }
  return best;
}

/**
 * Pick an angle for every joint, working out from the wall's datum.
 *
 * `center` mirrors about the middle, so both ends read the same on a build sheet
 * and the drift is shared between them. `left` / `right` walk from that end,
 * which is what a crew building off a fixed edge actually does.
 *
 * Both routes score candidate patterns on real distance from the drawn arc,
 * with the first panel laid square to the frame at the datum. That ranks
 * patterns well, but it is not how a build is measured: from an end or a
 * dragged point the wall is measured turned about its datum to fit the
 * drawing best (turnedDeviation, owner 2026-12-13), and buildOptions
 * measures every pattern offered that way.
 */
export function fitJoints(
  jointCount,
  idealDeg,
  detents,
  origin = 'center',
  beamWidth = DEFAULT_BEAM,
  /**
   * Which joints are free to bend. A joint in the middle of a footer is not:
   * a 1 m footer under 500 mm panels spans two of them and holds that joint
   * rigid, so the wall is really a chain of 1 m segments. A list in place
   * of true or false is the joint's own angles: one set by hand.
   */
  canCurve = () => true,
  /**
   * Keep an evenly spread pattern unless the search beats it by more than 1 %
   * of a panel width. True for the simplest and even goals; false for tightest,
   * which promises the closest wall and nothing else.
   */
  preferEven = true,
) {
  if (jointCount <= 0) return [];
  const margin = preferEven ? WORTH_IT : 1e-12;
  const options = detents.length ? detents : [0];

  if (typeof origin === 'number') {
    // A datum along the wall: work outward from it both ways. No mirroring, the
    // two sides are different lengths and the footers under them differ too.
    const at = snapDatum(origin, jointCount + 1);
    if (Number.isInteger(at)) return fitOutward(jointCount, idealDeg, options, canCurve, beamWidth, at - 1);
    const k = at - 0.5; // the datum is the corner after panel k
    if (k <= 0) return fitJoints(jointCount, idealDeg, options, 'left', beamWidth, canCurve, preferEven);
    if (k >= jointCount + 1) return fitJoints(jointCount, idealDeg, options, 'right', beamWidth, canCurve, preferEven);
    return fitAtJoint(jointCount, idealDeg, options, canCurve, beamWidth, k - 1);
  }

  if (origin === 'center') {
    // A mirrored pattern needs both joints of every pair to be free. With a
    // footer grid that does not divide evenly they are not, every third joint
    // on a 15-joint wall gives no symmetric pair at all, and demanding a mirror
    // left the whole wall flat. Fit the two halves separately in that case.
    const symmetric = Array.from({ length: jointCount }, (_, i) => i).every(
      (i) => JSON.stringify(choicesAt(canCurve, options, i)) === JSON.stringify(choicesAt(canCurve, options, jointCount - 1 - i)),
);
    if (!symmetric) return fitHalves(jointCount, idealDeg, options, canCurve, beamWidth);
    const at = (step) => choicesAt(canCurve, options, centerJointIndex(jointCount, step));
    // The rounding pass spreads curved joints evenly, which reads best; the
    // search finds the builds rounding misses by a long way. Only trade the even
    // spacing for a real gain, more than 1 % of a panel width (5 mm on 500 mm
    // tiles). A 0.9 mm win once bunched two 5° kinks side by side.
    const rounded = diffuseFromCenter(jointCount, idealDeg, at);
    const searched = searchSymmetric(jointCount, idealDeg, at, beamWidth);
    return deviationFromCenter(searched, idealDeg) < deviationFromCenter(rounded, idealDeg) - margin
      ? searched
      : rounded;
  }

  // Building from the right walks the joints in reverse, so step 0 is the last joint.
  const at = (step) => choicesAt(canCurve, options, origin === 'right' ? jointCount - 1 - step : step);
  const rounded = diffuseFromEnd(jointCount, idealDeg, at);
  const searched = searchFromEnd(jointCount, idealDeg, at, beamWidth);
  const best =
    deviationFromEnd(searched, idealDeg) < deviationFromEnd(rounded, idealDeg) - margin
      ? searched
      : rounded;
  // Joints are always numbered from the left end; building from the right just
  // reverses the order they are worked out in.
  return origin === 'right' ? [...best].reverse() : best;
}

/** Improvement, in panel widths, that justifies giving up an evenly spread pattern. */
const WORTH_IT = 0.01;

export const DEFAULT_BEAM = 200;

/**
 * Center out with a footer grid that is not symmetric: fit the right half and
 * the left half independently, both walked from the center in the frame the
 * wall is measured in. The pattern will not mirror, it cannot, but each end
 * lands as close to the drawing as its own joints allow.
 */
function fitHalves(
  jointCount,
  idealDeg,
  options,
  canCurve,
  beamWidth,
) {
  const odd = jointCount % 2 === 1;
  const mid = Math.floor(jointCount / 2);
  const outward = odd ? (jointCount - 1) / 2 : jointCount / 2;
  // Right half runs mid(+1) outward; left half runs mid-1 inward-to-outward.
  const rightIndex = (step) => (odd ? mid + step : mid + step);
  const leftIndex = (step) => (odd ? mid - step : mid - 1 - step);
  const atSide = (index) => (step) => choicesAt(canCurve, options, index(step));

  const best = { dev: Infinity, center: 0, right: [], left: []             };
  // An odd joint count has a joint ON the center line, shared by both halves.
  for (const center of odd ? choicesAt(canCurve, options, mid) : [0]) {
    const seed = startCenter(jointCount, odd ? center : null);
    const track = idealTrack(outward, idealDeg, startCenter(jointCount, odd ? idealDeg : null));
    const right = searchBest([seed], track, atSide(rightIndex), beamWidth, odd ? 1 : 0);
    const left = searchBest([seed], track, atSide(leftIndex), beamWidth, odd ? 1 : 0);
    const dev = Math.max(right.dev, left.dev);
    if (dev < best.dev) {
      best.dev = dev;
      best.center = center;
      // With a joint on the center line the seed already carries it as picks[0];
      // the outward joints are what follows.
      best.right = odd ? right.picks.slice(1) : right.picks;
      best.left = odd ? left.picks.slice(1) : left.picks;
    }
  }

  const out = new Array        (jointCount).fill(0);
  if (odd) out[mid] = best.center;
  best.right.forEach((a, i) => (out[odd ? mid + 1 + i : mid + i] = a));
  best.left.forEach((a, i) => (out[odd ? mid - 1 - i : mid - 1 - i] = a));
  return out;
}

/**
 * Fit outward from a datum joint. The joint itself can bend, and half its turn
 * falls on each side, the same as the center joint of an even panel count, but
 * anywhere along the wall. `d` is its 0-based index.
 */
function fitAtJoint(
  jointCount,
  idealDeg,
  options,
  canCurve,
  beamWidth,
  d,
) {
  const best = { dev: Infinity, center: 0, right: [], left: []             };
  const atJoint = (c) => {
    const h = (c * Math.PI) / 360;
    return { picks: [], x: Math.cos(h), y: Math.sin(h), h, dev: 0 };
  };
  const side = (count, seed, ideal, index) =>
    count > 0
      ? searchBest([seed], idealTrack(count, idealDeg, ideal), (s) => choicesAt(canCurve, options, index(s)), beamWidth, 0)
      : { ...seed, dev: Math.hypot(seed.x - ideal.x, seed.y - ideal.y) };

  for (const center of choicesAt(canCurve, options, d)) {
    const seed = atJoint(center);
    const ideal = atJoint(idealDeg);
    const right = side(jointCount - 1 - d, seed, ideal, (s) => d + 1 + s);
    const left = side(d, seed, ideal, (s) => d - 1 - s);
    const dev = Math.max(right.dev, left.dev);
    if (dev < best.dev) Object.assign(best, { dev, center, right: right.picks, left: left.picks });
  }

  const out = new Array        (jointCount).fill(0);
  out[d] = best.center;
  best.right.forEach((a, i) => (out[d + 1 + i] = a));
  best.left.forEach((a, i) => (out[d - 1 - i] = a));
  return out;
}

/** The datum is the middle of a panel: half a panel to the first vertex. */
const startPanel = () => ({ picks: [], x: 0.5, y: 0, h: 0, dev: 0 });

/**
 * Fit outward from a datum panel, each side on its own. `firstRight` is the
 * 0-based index of the first joint to the right of the datum.
 */
function fitOutward(
  jointCount,
  idealDeg,
  options,
  canCurve,
  beamWidth,
  firstRight,
) {
  const out = new Array        (jointCount).fill(0);
  const seed = startPanel();
  const side = (count, index) =>
    count > 0
      ? searchBest(
          [seed],
          idealTrack(count, idealDeg, seed),
          (step) => choicesAt(canCurve, options, index(step)),
          beamWidth,
          0,
).picks
      : [];

  side(jointCount - firstRight, (step) => firstRight + step).forEach((a, i) => (out[firstRight + i] = a));
  side(firstRight, (step) => firstRight - 1 - step).forEach((a, i) => (out[firstRight - 1 - i] = a));
  return out;
}

/** The joint a center-out `step` lands on: step 0 is the center one, then outward. */
function centerJointIndex(jointCount, step) {
  const mid = Math.floor(jointCount / 2);
  return jointCount % 2 === 1 ? mid + step : mid + step;
}

/** Options available at each step, e.g. flat only where a footer spans the joint. */

/** Round joint by joint from one end, keeping the running heading on the arc. */
function diffuseFromEnd(jointCount, idealDeg, at) {
  const out = [];
  let running = 0;
  for (let i = 1; i <= jointCount; i++) {
    const pick = nearest(idealDeg * i - running, at(i - 1)); // where a true arc has turned to by here
    out.push(pick);
    running += pick;
  }
  return out;
}

/**
 * Round joint by joint from the center outward, keeping the running HEADING
 * within half a detent step of a true arc, then mirror.
 */
function diffuseFromCenter(jointCount, idealDeg, at) {
  const out = new Array        (jointCount);
  let running = 0;
  let first = Math.floor(jointCount / 2);
  let offset = 1; // ideal turn from the center after the first outward joint, in joints
  let step = 0;

  if (jointCount % 2 === 1) {
    // Odd joint count: a joint sits on the center line and only half of its turn
    // falls on each side.
    const center = nearest(idealDeg, at(0));
    out[first] = center;
    running = center / 2;
    first += 1;
    offset = 1.5;
    step = 1;
  }

  for (let i = first, t = 0; i < jointCount; i++, t++, step++) {
    const pick = nearest(idealDeg * (t + offset) - running, at(step));
    out[i] = pick;
    out[jointCount - 1 - i] = pick;
    running += pick;
  }
  return out;
}

/**
 * A wall walked out from its datum with unit panel width. Deviation scales with
 * panel width, so the ranking of patterns does not depend on it.
 *
 * From an end: the datum corner is the origin and the first panel runs along +x.
 * Center out, even panel count (odd joints): the center joint sits at the origin
 * and half its turn falls each side. Odd panel count: the center panel straddles
 * the origin and the first outward vertex is half a panel along it.
 */

function startCenter(jointCount, center) {
  if (jointCount % 2 === 1) {
    const h = ((center ?? 0) * Math.PI) / 360;
    return { picks: [center ?? 0], x: Math.cos(h), y: Math.sin(h), h, dev: 0 };
  }
  return { picks: [], x: 0.5, y: 0, h: 0, dev: 0 };
}

const startEnd = () => ({ picks: [], x: 1, y: 0, h: 0, dev: 0 });

function step(s, angle, ideal) {
  const h = s.h + (angle * Math.PI) / 180;
  const x = s.x + Math.cos(h);
  const y = s.y + Math.sin(h);
  return { picks: [...s.picks, angle], x, y, h, dev: Math.max(s.dev, Math.hypot(x - ideal.x, y - ideal.y)) };
}

/** Where a true arc puts each vertex from the datum, in the same unit-width frame. */
function idealTrack(steps, idealDeg, from) {
  const out = [{ x: from.x, y: from.y, h: from.h }];
  let { x, y, h } = from;
  for (let i = 0; i < steps; i++) {
    h += (idealDeg * Math.PI) / 180;
    x += Math.cos(h);
    y += Math.sin(h);
    out.push({ x, y, h });
  }
  return out;
}

function walk(joints, track, from, firstJoint) {
  let s = { ...from, dev: Math.hypot(from.x - track[0].x, from.y - track[0].y) };
  for (let i = firstJoint, t = 1; i < joints.length; i++, t++) s = step(s, joints[i], track[t]);
  return s.dev;
}

/** Worst distance from the drawn arc of a full symmetric pattern, unit width. */
function deviationFromCenter(joints, idealDeg) {
  const n = joints.length;
  const odd = n % 2 === 1;
  const from = startCenter(n, odd ? joints[Math.floor(n / 2)] : null);
  const track = idealTrack(odd ? (n - 1) / 2 : n / 2, idealDeg, startCenter(n, odd ? idealDeg : null));
  return walk(joints, track, from, Math.floor(n / 2) + (odd ? 1 : 0));
}

/** The same, for a wall anchored at one end. */
function deviationFromEnd(joints, idealDeg) {
  return walk(joints, idealTrack(joints.length, idealDeg, startEnd()), startEnd(), 0);
}

function searchBest(
  seeds,
  track,
  at,
  beamWidth,
  firstStep,
) {
  let beam = seeds.map((s) => ({ ...s, dev: Math.hypot(s.x - track[0].x, s.y - track[0].y) }));
  for (let t = 1; t < track.length; t++) {
    const next = [];
    for (const s of beam) for (const a of at(firstStep + t - 1)) next.push(step(s, a, track[t]));
    const ih = track[t].h;
    next.sort((a, b) => a.dev - b.dev || Math.abs(a.h - ih) - Math.abs(b.h - ih));
    beam = next.slice(0, Math.max(1, beamWidth));
  }
  return beam[0];
}

/**
 * Beam search for the pattern closest to the drawn arc.
 *
 * Rounding each joint to keep the heading on the arc looks right joint by joint
 * but lets position error pile up along a long arm, on a 24-panel 16 % wall it
 * landed 62 mm off when 11 mm was buildable. This scores partial patterns by the
 * real measure, worst vertex distance from the arc so far, and keeps the best
 * `beamWidth` at every step, breaking ties on how far the heading has drifted.
 */
export function searchSymmetric(
  jointCount,
  idealDeg,
  at,
  beamWidth = DEFAULT_BEAM,
) {
  if (jointCount <= 0) return [];
  const odd = jointCount % 2 === 1;
  const track = idealTrack(odd ? (jointCount - 1) / 2 : jointCount / 2, idealDeg, startCenter(jointCount, odd ? idealDeg : null));
  const best = searchBest(
    (odd ? at(0) : [null]).map((c) => startCenter(jointCount, c)),
    track,
    at,
    beamWidth,
    odd ? 1 : 0,
);

  const out = new Array        (jointCount);
  const mid = Math.floor(jointCount / 2);
  if (odd) {
    out[mid] = best.picks[0];
    best.picks.slice(1).forEach((a, i) => {
      out[mid + 1 + i] = a;
      out[mid - 1 - i] = a;
    });
  } else {
    best.picks.forEach((a, i) => {
      out[mid + i] = a;
      out[mid - 1 - i] = a;
    });
  }
  return out;
}

/** The same search, for a wall anchored at one end and built along its length. */
export function searchFromEnd(
  jointCount,
  idealDeg,
  at,
  beamWidth = DEFAULT_BEAM,
) {
  if (jointCount <= 0) return [];
  return searchBest([startEnd()], idealTrack(jointCount, idealDeg, startEnd()), at, beamWidth, 0).picks;
}

/** Collapse consecutive equal angles so the build sheet reads as runs, not a list. */
export function runLength(joints) {
  const runs = [];
  for (let i = 0; i < joints.length; i++) {
    const last = runs[runs.length - 1];
    if (last && Math.abs(last.angle_deg - joints[i]) < 1e-9) {
      last.count += 1;
      last.to = i + 1;
    } else {
      runs.push({ angle_deg: joints[i], count: 1, from: i + 1, to: i + 1 });
    }
  }
  return runs;
}

// ---- Bars: where they go, and so which joints can bend ---------------------


/**
 * Where the footers fall, and therefore which joints can bend.
 *
 * A footer is a bar under (or over) one or more panels. Anything it spans is
 * rigid: a 1 m footer on 500 mm panels holds the joint between its two panels
 * straight. Only the joins BETWEEN footers can take a curve.
 *
 * Footer sizes are entered as a repeating run, "1, 1, 0.5" is the five-panel
 * group a lot of rigs are built from, and the run repeats along the wall. The
 * last footer is cut short if the wall runs out mid-run.
 */

/** How many panels a footer of this width covers. At least one. */
export function panelsUnder(footerWidthM, panelWidthM) {
  const n = Math.round(footerWidthM / panelWidthM);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/**
 * Lay the footers out along the wall.
 *
 * `runOverride` is the layout the calculator chose; without one the sizes are
 * taken in order and repeated, which is only the right answer when there is no
 * choice to make (one size that divides the wall).
 */
export function footerPlan(config, runOverride) {
  const { panel, hardware } = config;
  const source = runOverride?.length ? runOverride : hardware.footer_widths_m;
  const run = source.length ? source : [panel.width_m];
  const footers = [];
  const free = new Set        ();
  let placed = 0;
  let exact = true;

  // Guard against a run that cannot advance, which would spin forever.
  for (let i = 0; placed < panel.count && i < panel.count * 2 + 8; i++) {
    const width = run[i % run.length];
    const want = panelsUnder(width, panel.width_m);
    const panels = Math.min(want, panel.count - placed);
    if (panels < want) exact = false;
    footers.push({
      index: footers.length + 1,
      width_m: width,
      panels,
      from: placed + 1,
      to: placed + panels,
      part: panels < want,
    });
    placed += panels;
    // The joint after this footer's last panel is a footer join, unless the
    // wall ends there.
    if (placed < panel.count) free.add(placed - 1);
  }

  return {
    footers,
    free,
    maxPanels: footers.reduce((m, f) => Math.max(m, f.panels), 1),
    exact,
  };
}

/** What a layout uses, as a crew would count it: "0.5 m × 4 + 1 m × 6". */
export function describeFooters(footers, fmt) {
  const tally = new Map                ();
  for (const f of footers) tally.set(f.width_m, (tally.get(f.width_m) ?? 0) + 1);
  return [...tally.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([w, n]) => (n > 1 ? `${fmt(w)} × ${n}` : fmt(w)))
    .join(' + ');
}

/** The sizes on hand, listed: "0.5 m and 1 m". */
export function describeStock(config, fmt) {
  const sizes = [...new Set(config.hardware.footer_widths_m)].sort((a, b) => a - b).map(fmt);
  return _tList(sizes);
}

/**
 * Working out WHERE the footers go.
 *
 * The footer sizes are stock, not an order: given 0.5 m and 1 m bars, the job is
 * to decide which bar goes where so the wall lands on the curve. A 1 m footer
 * buys a rigid pair of panels; a 0.5 m footer buys a joint that can bend. Put
 * them in the wrong places and the curve either cannot be reached or wastes
 * joints where it does not need them.
 *
 * So layout and angles are searched together: walk the wall, and at every step
 * choose a footer size AND the angle of the joint after it, scoring candidates
 * on how far the panels stray from the drawn arc. Scoring runs in a left-anchored
 * frame with unit panel width; the caller re-measures the survivors on the
 * wall's own datum, turned to fit (turnedDeviation), which is why several are
 * returned rather than one.
 */

export function searchLayouts(input) {
  const { panelCount: n, panelWidthM, sizes, angles, idealDeg, beamWidth, keep } = input;
  if (n < 2) return [{ run_m: sizes.length ? [sizes[0]] : [panelWidthM], joints: [], rough_dev: 0 }];

  // One side of a screen with corners (screenCurve): `fixed` are the arms
  // of its corner bars, each its own bar at its own panels whatever the
  // stock ({ start, size } in panels from the left). The stock fills the
  // panels between them. Without them the search is the calculator's own.
  const fixed = input.fixed || [];
  const constrained = fixed.length > 0;
  const fixedAt = new Map(fixed.map((p) => [p.start, p.size]));
  const stops = [...new Set([...fixed.flatMap((p) => [p.start, p.start + p.size]), n])]
    .filter((x) => x > 0 && x <= n)
    .sort((a, b) => a - b);
  const stopAfter = (at) => stops.find((x) => x > at) ?? n;

  // Where a true arc puts each panel corner, walking from the left end.
  const track = [{ x: 0, y: 0 }];
  let th = 0;
  let tx = 0;
  let ty = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) th += (idealDeg * Math.PI) / 180;
    tx += Math.cos(th);
    ty += Math.sin(th);
    track.push({ x: tx, y: ty });
  }

  const inPanels = [...new Set(sizes.map((w) => Math.max(1, panelsUnder(w, panelWidthM))))].sort((a, b) => a - b);
  const bySize = new Map(inPanels.map((k) => [k, sizes.find((w) => panelsUnder(w, panelWidthM) === k) ]));

  // Which remainders the stock can fill exactly. Choosing footers one at a time
  // without this laid 2 + 2 on a 5-panel wall and left a single panel no bar
  // fits, when 2 + 3 covers it exactly.
  const fills = [true];
  for (let r = 1; r <= n; r++) fills[r] = inPanels.some((k) => r - k >= 0 && fills[r - k]);
  const exact = fills[n];

  // A partial build is a link to the one it grew from: `up`, the bar laid
  // last (`w` wide over `panels` panels) and the angle `a` of the joint
  // after it. The bars and joints are read back only for the builds kept, so
  // the work grows with the sizes lit and not with every bar tried.
  const rad1 = angles.map((a) => (a * Math.PI) / 180);
  const beam = Math.max(1, beamWidth);
  let live = [{ up: null, w: 0, panels: 0, a: 0, placed: 0, x: 0, y: 0, h: 0, dev: 0 }];
  const done = [];

  while (live.length) {
    const next = [];
    for (const s of live) {
      // An arm starts here: it is the only bar that can.
      const piece = fixedAt.get(s.placed);
      // Up to the next arm, or the wall's end.
      const remaining = piece || stopAfter(s.placed) - s.placed;
      // Only footers that leave a remainder the stock can still fill. When the
      // stock cannot tile the wall at all, a part footer at the end is the only
      // way out, and that is flagged downstream.
      const exactHere = constrained ? fills[remaining] : exact;
      const fits = piece ? [piece] : inPanels.filter((k) => k <= remaining && (!exactHere || fills[remaining - k]));
      const usable = fits.length ? fits : [inPanels.find((k) => k >= remaining) ?? inPanels[inPanels.length - 1]];

      // Panels under one footer are a straight run: walk them, scoring each
      // corner. The sizes go up, so each one walks on from the one before.
      let { x, y, dev } = s;
      const dx = Math.cos(s.h);
      const dy = Math.sin(s.h);
      let walked = 0;
      for (const k of usable) {
        const panels = Math.min(k, remaining);
        for (; walked < panels; walked++) {
          x += dx;
          y += dy;
          const t = track[s.placed + walked + 1];
          dev = Math.max(dev, Math.hypot(x - t.x, y - t.y));
        }
        const placed = s.placed + panels;
        const laid = { up: s, w: piece ? piece * panelWidthM : bySize.get(k), panels, placed, x, y, dev };
        if (placed >= n) done.push(laid);
        else next.push(laid);
      }
    }
    // The joint after this footer is the one that can bend: every angle
    // there scores the same so far, so the best bars are picked first and the
    // angles opened on those alone.
    next.sort((a, b) => a.dev - b.dev);
    live = [];
    for (const s of next) {
      for (let i = 0; i < angles.length && live.length < beam; i++) {
        live.push({ ...s, h: s.up.h + rad1[i], a: angles[i] });
      }
      if (live.length >= beam) break;
    }
  }

  done.sort((a, b) => a.dev - b.dev);
  return done.slice(0, Math.max(1, keep)).map((last) => {
    const chain = [];
    for (let s = last; s.up; s = s.up) chain.unshift(s);
    return {
      run_m: chain.map((s) => s.w),
      joints: chain.flatMap((s, i) => [...new Array(s.panels - 1).fill(0), ...(i < chain.length - 1 ? [s.a] : [])]).slice(0, n - 1),
      rough_dev: last.dev,
    };
  });
}

// ---- Ways to build it, and which one to use --------------------------------

/**
 * Deciding HOW to build a curve when the hardware offers more than one angle.
 *
 * Fitting against every angle at once gives the tightest match to the drawing,
 * but that is not always the best build: a curve that one angle plus some flat
 * joints can hit just as well is simpler to set and harder to get wrong. So the
 * fitter is run against every subset of the angles, and the results are ranked:
 *
 *   1. within tolerance of the drawn arc
 *   2. fewest different angles to set
 *   3. gentlest largest angle, smaller facets read as a smoother curve
 *   4. closest to the drawing
 *
 * If nothing is within tolerance, closest to the drawing wins outright.
 */

/** Two deviations closer than this are the same for ranking purposes. */
const SAME_M = 1e-6;

/**
 * An even curve, the way a crew means it: the same bend at a regular spacing , 
 * "5° after every third panel". Every straight run between bends (the end runs
 * included) is the same number of panels, and every bend is the same angle.
 * A straight wall is even too, or an 0.5 % ask forces a kink into every joint.
 *
 * It used to mean "every joint that could bend is set the same", which fell over
 * on 1 m + 0.5 m footers: the join between the two footers in each run could
 * bend, so an even wall had to bend there too, and the only even answers were
 * 45° or flat.
 */
export function isEven(joints) {
  const bends = joints.map((a, i) => (a !== 0 ? i + 1 : 0)).filter((p) => p > 0);
  if (!bends.length) return true;
  if (new Set(bends.map((p) => joints[p - 1])).size > 1) return false;
  const edges = [0, ...bends, joints.length + 1];
  const runs = edges.slice(1).map((p, i) => p - edges[i]);
  return runs.every((r) => r === runs[0]);
}

/** Panels in each straight run of an even wall, or null when it is not even. */
export function evenRun(joints) {
  if (!isEven(joints)) return null;
  const bends = joints.filter((a) => a !== 0).length;
  return (joints.length + 1) / (bends + 1);
}

export function optionId(used) {
  return used.length ? used.join('+') : 'flat';
}

/**
 * Every non-empty subset of the angles. Past eight angles (a 1°-step preset is
 * ten) that is hundreds of fits, so the search narrows to singles, pairs,
 * triples and the full set. Triples matter: on the 1°-step preset a 1/3/4° build
 * sat 15 mm off where the best pair was 46 mm.
 */
function subsets(angles) {
  if (angles.length === 0) return [[]];
  if (angles.length > 8) {
    const out = angles.map((a) => [a]);
    for (let i = 0; i < angles.length; i++)
      for (let j = i + 1; j < angles.length; j++) {
        out.push([angles[i], angles[j]]);
        for (let k = j + 1; k < angles.length; k++) out.push([angles[i], angles[j], angles[k]]);
      }
    out.push([...angles]);
    return out;
  }
  const out = [];
  for (let mask = 1; mask < 1 << angles.length; mask++)
    out.push(angles.filter((_, i) => mask & (1 << i)));
  return out;
}

export function buildOptions(input) {
  const seen = new Set        ();
  const out = [];

  for (const subset of subsets(input.angles)) {
    // Measure every candidate on its datum, turned about it to fit the drawing
    // best (turnedDeviation): the layout search scores from the left end, which ranks
    // well but is not how the wall is measured.
    const scored = input.candidates(subset).map((candidate) => {
      const built = buildCurve({ ...input.build, joints: candidate.joints });
      const used = [...new Set(candidate.joints.filter((a) => a > 0))].sort((a, b) => a - b);
      return {
        ...candidate,
        built,
        used,
        even: isEven(candidate.joints),
        deviation: turnedDeviation(built.vertices, input.wanted, input.build.anchor).deviation,
      };
    });
    if (!scored.length) continue;

    // Keep the closest build, and the closest EVEN build alongside it. They are
    // different answers to the same question: an even curve that overshoots the
    // percentage is a legitimate way to rig a wall, and collapsing to whichever
    // is nearer the drawing hid it entirely.
    const closest = scored.reduce((b, c) => (c.deviation < b.deviation ? c : b));
    const evenBest = scored.filter((c) => c.even).sort((a, b) => a.deviation - b.deviation)[0];

    for (const candidate of evenBest && evenBest !== closest ? [closest, evenBest] : [closest]) {
      const { joints, run_m, used, built, even, deviation } = candidate;
      // Offering more angles often changes nothing, the fitter never reaches for
      // the extra one. Identical walls are one option, not several.
      const key = `${joints.join(',')}|${run_m.join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const curved = joints.filter((a) => a > 0).length;
      out.push({
        id: optionId(used) + (even && evenBest === candidate && closest !== candidate ? ' even' : ''),
        run_m,
        used_angles_deg: used,
        joints,
        curved_joints: curved,
        flat_joints: joints.length - curved,
        max_angle_deg: used.length ? used[used.length - 1] : 0,
        even,
        deviation_m: deviation,
        sweep_deg: built.measurements.sweep_deg,
        percent_circle: built.measurements.percent_circle,
        within_tolerance: deviation <= input.toleranceM + SAME_M,
      });
    }
  }
  return out;
}

const byAccuracy = (a, b) =>
  Math.abs(a.deviation_m - b.deviation_m) > SAME_M
    ? a.deviation_m - b.deviation_m
    : a.used_angles_deg.length - b.used_angles_deg.length || a.max_angle_deg - b.max_angle_deg;

const bySimplicity = (a, b) =>
  a.used_angles_deg.length - b.used_angles_deg.length ||
  a.max_angle_deg - b.max_angle_deg ||
  a.deviation_m - b.deviation_m;

/**
 * Best first.
 * `simplest`: in-tolerance options by simplicity, then the rest by accuracy.
 * `tightest`: everything by accuracy, the old always-mix behavior, except that
 * a subset which happens to fit better than the full mix is allowed to win.
 */
export function rankOptions(options, goal = 'simplest') {
  if (goal === 'tightest') return [...options].sort(byAccuracy);
  if (goal === 'even') {
    // An even curve first, then whichever of those lands closest. If nothing is
    // even, fall back to accuracy rather than refusing to answer.
    const even = options.filter((o) => o.even).sort(byAccuracy);
    return [...even, ...options.filter((o) => !o.even).sort(byAccuracy)];
  }
  const ok = options.filter((o) => o.within_tolerance).sort(bySimplicity);
  const rest = options.filter((o) => !o.within_tolerance).sort(byAccuracy);
  return [...ok, ...rest];
}

export function describeAngles(o) {
  if (!o.used_angles_deg.length) return _t('no curved joints');
  const list = o.used_angles_deg.map((a) => formatAngle(a, 2)).reduce((a, b) => _t('{a} and {b}', { a, b }));
  return _tn('one angle ({list})', '{n} angles ({list})', o.used_angles_deg.length, { list });
}

export function explainChoice(
  chosen,
  ranked,
  toleranceM,
  manual,
  system,
  goal = 'simplest',
) {
  const recommended = ranked[0];
  const tol = formatSmall(toleranceM, system);
  if (manual && chosen.id !== recommended.id) {
    // Say how far off the pick itself is, a pick 22 times over tolerance used
    // to be described only by what the app would have done instead.
    const lands = formatSmall(chosen.deviation_m, system);
    const own = chosen.within_tolerance
      ? _t('Your pick lands {off} off the drawing.', { off: lands })
      : _t('Your pick lands {off} off the drawing, over your {limit} limit.', { off: lands, limit: tol });
    return `${own} ${_t('On its own the app would use {angles}, {off} off.', {
      angles: describeAngles(recommended), off: formatSmall(recommended.deviation_m, system),
    })}`;
  }

  if (!chosen.used_angles_deg.length && chosen.within_tolerance) {
    return _t('A straight wall: every joint flat.');
  }

  if (goal === 'tightest') {
    return _t('Closest fit: uses {angles} to land {off} off the drawing, the closest these angles can get.',
      { angles: describeAngles(chosen), off: formatSmall(chosen.deviation_m, system) });
  }

  if (goal === 'even') {
    const closest = [...ranked].sort(byAccuracy)[0];
    if (!chosen.even) {
      return _t('No even build is possible with these angles: none of them bends every joint the same. This is the closest instead, {off} off the drawing.',
        { off: formatSmall(chosen.deviation_m, system) });
    }
    const run = evenRun(chosen.joints);
    const built = { angle: formatAngle(chosen.max_angle_deg, 2), percent: chosen.percent_circle.toFixed(1), run };
    const spacing =
      !chosen.used_angles_deg.length || run === null
        ? _t('Same spacing: a straight wall, which builds {percent}%.', built)
        : run === 1
          ? _t('Same spacing: {angle} at every joint, which builds {percent}%.', built)
          : _t('Same spacing: a {angle} bend after every {run} panels, which builds {percent}%.', built);
    const land = { closest: formatSmall(closest.deviation_m, system), off: formatSmall(chosen.deviation_m, system) };
    return `${spacing} ${closest.id !== chosen.id
      ? _t('Leaving some joints flat would land closer to the drawing ({closest} against {off}), but the curve would not be even.', land)
      : _t('It is also the closest fit, {off} off the drawing.', land)}`;
  }

  if (!chosen.within_tolerance) {
    return _t('Nothing these angles can build gets within {limit} of the drawing, so this is the closest the hardware can get.', { limit: tol });
  }

  const closest = [...ranked].sort(byAccuracy)[0];
  const off = formatSmall(chosen.deviation_m, system);
  if (closest.id === chosen.id) {
    return _t('Uses {angles} and is the closest fit to the drawing ({off} off). Nothing simpler gets within {limit}.',
      { angles: describeAngles(chosen), off, limit: tol });
  }
  // The closer fit costs either more angles or a sharper one, say which, or a
  // one-angle pick reads as if it were passed over for another one-angle build.
  const least = formatSmall(closest.deviation_m, system);
  const cost =
    closest.used_angles_deg.length > chosen.used_angles_deg.length
      ? _t('The closest possible fit is {off} off but needs {angles}.', { off: least, angles: describeAngles(closest) })
      : _t('The closest possible fit is {off} off but needs a sharper angle ({angle}).',
        { off: least, angle: formatAngle(closest.max_angle_deg, 2) });
  return `${_t('Uses {angles} and stays within {off} of the drawing.', { angles: describeAngles(chosen), off })} ${cost}`;
}

// ---- Errors and warnings ---------------------------------------------------

/** Past this, a wall is a stadium ring, not a screen, and the page slows down. */
export const MAX_PANELS = 500;

/**
 * Two kinds of feedback, kept apart on purpose.
 *
 * `inputErrors` means the geometry could not be worked out and every number the
 * app would show is meaningless, the result comes back zeroed.
 * `warnings` means it computed fine, and the crew still needs to be told
 * something before they build it.
 */

export function inputErrors(config, system = 'metric') {
  const errors = [];
  const { panel, hardware, target } = config;

  if (!(panel.width_m > 0)) errors.push(_t('Panel width must be greater than zero.'));
  if (!(panel.height_m > 0)) errors.push(_t('Panel height must be greater than zero.'));
  if (!(panel.depth_m >= 0)) errors.push(_t('Panel depth must be 0 or more.'));
  if (!Number.isInteger(panel.count)) errors.push(_t('Panels across must be a whole number.'));
  else if (panel.count < 2) errors.push(_t('A curve needs at least 2 panels across.'));
  else if (panel.count > MAX_PANELS) errors.push(_t('Up to {n} panels across.', { n: MAX_PANELS }));
  if (!Number.isInteger(panel.rows) || panel.rows < 1)
    errors.push(_t('Panels tall must be a whole number, 1 or more.'));
  if (hardware.pivot_offset_m < 0) errors.push(_t('Hinge offset cannot be negative.'));
  if (!(config.tolerance_m >= 0)) errors.push(_t('Close enough to the drawing must be a number, 0 or more.'));

  // Footers. A footer narrower than a panel cannot hold it; one that is not a
  // whole number of panels wide would straddle a joint by a fraction, which no
  // rigging does and the math cannot represent.
  const run = hardware.footer_widths_m;
  if (!run.length) errors.push(_t('Light at least one bar size.'));
  if (run.some((w) => !(w > 0))) errors.push(_t('Bar widths must be greater than zero.'));
  else if (panel.width_m > 0) {
    for (const w of run) {
      const per = w / panel.width_m;
      if (per < 1 - 1e-9) {
        errors.push(
          _t('A bar cannot be narrower than a panel: {bar} against {panel}.', { bar: formatLength(w, system), panel: formatLength(panel.width_m, system) }),
);
        break;
      }
      if (Math.abs(per - Math.round(per)) > 1e-6) {
        errors.push(
          _t('A bar has to be a whole number of panels wide. {bar} is {n} panels.', { bar: formatLength(w, system), n: per.toFixed(2) }),
);
        break;
      }
    }
  }

  // Footer angles.
  const listed = hardware.detents_deg.filter((d) => Number.isFinite(d) && Math.abs(d) > 0);
  if (!listed.length) errors.push(_t('Add at least one angle the hardware can lock to.'));
  if (listed.some((d) => Math.abs(d) >= 90)) errors.push(_t('Lock angles must be under 90°.'));
  for (const [limit, said] of [
    [hardware.max_concave_deg, _tk('The concave limit must be a number, 0 or more.')],
    [hardware.max_convex_deg, _tk('The convex limit must be a number, 0 or more.')],
]) {
    if (limit !== null && !(limit >= 0)) errors.push(_t(said));
  }
  if (listed.length && !errors.length && !usableDetents(hardware, config.direction).some((d) => d > 0)) {
    errors.push(config.direction === 'concave'
      ? _t('No angle on your list is within the {limit} concave limit, so nothing can curve.', { limit: formatAngle(hardware.max_concave_deg ?? 0) })
      : _t('No angle on your list is within the {limit} convex limit, so nothing can curve.', { limit: formatAngle(hardware.max_convex_deg ?? 0) }));
  }

  const v = target.value;
  if (!Number.isFinite(v)) errors.push(_t('Curve target must be a number.'));
  else
    switch (target.mode) {
      case 'percent_circle':
        if (v < 0 || v > 100) errors.push(_t('Percent of a circle must be between 0 and 100.'));
        break;
      case 'sweep_deg':
        if (v < 0 || v > 360) errors.push(_t('Total sweep must be between 0° and 360°.'));
        break;
      case 'radius':
        if (!(v > 0)) errors.push(_t('Radius must be greater than zero.'));
        break;
      case 'depth_ratio':
        if (v < 0) errors.push(_t('Depth as a percent of width cannot be negative.'));
        break;
      case 'depth':
        if (v < 0) errors.push(_t('Depth cannot be negative.'));
        break;
      case 'chord':
        if (!(v > 0)) errors.push(_t('Straight-line width must be greater than zero.'));
        else if (v > panel.width_m * panel.count + 1e-9)
          errors.push(
            _t('A straight wall of {n} panels is only {width} m wide, and curving it can only make it narrower.',
              { n: panel.count, width: (panel.width_m * panel.count).toFixed(2) }),
);
        break;
      case 'angle_per_joint':
        if (v < 0 || v > 90) errors.push(_t('Angle per joint must be between 0° and 90°.'));
        break;
      case 'percent_max_angle':
        if (v < 0 || v > 100) errors.push(_t('Percent of hardware maximum must be between 0 and 100.'));
        break;
    }

  return errors;
}

/**
 * Everything here is judged against the build actually chosen, not the
 * hardware's full list, an earlier cut quoted the hardware's smallest angle
 * while the build used another, and fired "closest match" on builds that were
 * well inside tolerance while missing ones that were 50 mm out.
 */
/** "panels 2, 4 and 5", or "panels 2, 4, 5 and 8 more" once the list gets long. */
function listJoints(panels) {
  const shown = panels.slice(0, 4).map((n) => _t('panel {n}', { n }));
  const rest = panels.length - shown.length;
  return rest > 0 ? _t('{list} and {n} more', { list: shown.join(', '), n: rest }) : _tList(shown);
}

/** "second", "third", "fourth"… for how often a joint can bend. */
export function ordinal(n) {
  return (
    ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'][n] ??
    `${n}th`
);
}

/** { all: every warning, bars: the one about the bars, '' without }. */
export function warnings(ctx) {
  const out = [];
  let barsSaid = '';
  const { config, idealAngleDeg, maxHardwareAngleDeg, achieved, target, chosen, system } = ctx;
  const { panel } = config;
  const joints = chosen.joints;
  const tol = formatSmall(config.tolerance_m, system);

  // 1. Can the hardware physically get there? Said only when the build it
  //    lays really falls short: off the drawing and less curve than asked
  //    for. A build within the limit, or one that curves as far as the
  //    drawing, is not out of range, whatever one joint would want.
  const fallsShort =
    !chosen.within_tolerance && Math.abs(achieved.sweep_deg) < Math.abs(target.sweep_deg) - 1e-6;
  if (fallsShort && idealAngleDeg > maxHardwareAngleDeg + 1e-9) {
    // The chord is a whole footer, not a panel: on 1 m footers the tightest
    // radius is twice what a 500 mm panel would suggest.
    const tightest = faceRadiusForAngle(panel.width_m * ctx.plan.maxPanels, maxHardwareAngleDeg);
    const allAtMax = joints.every((a) => Math.abs(a - maxHardwareAngleDeg) < 1e-9);
    const most = formatAngle(maxHardwareAngleDeg);
    out.push([
      _t('Out of range: this curve wants {angle} per joint and the hardware tops out at {most}.', { angle: formatAngle(idealAngleDeg), most }),
      _t('The tightest radius these panels can reach is {radius} to the front face.', { radius: formatLength(tightest, system) }),
      allAtMax
        ? _t('Every joint is at {most} and the wall still falls short of the drawing.', { most })
        : _t('The wall will fall short of the drawing.'),
    ].join(' '));
  }

  // 2. Off the drawing: only when the chosen build is over the user's limit.
  //    Within the limit, the reason line under the headline already says how
  //    close it is, and a second "not exact" warning just contradicted it.
  if (!chosen.within_tolerance) {
    const closest = ctx.options.reduce((b, o) => (o.deviation_m < b.deviation_m ? o : b), chosen);
    const isClosest = closest.id === chosen.id;
    out.push([
      _t('Off the drawing: this build lands up to {off} from the drawn arc, over your {limit} limit.',
        { off: formatSmall(chosen.deviation_m, system), limit: tol }),
      _t('It builds {built} against {asked} asked for.',
        { built: formatPercent(achieved.percent_circle), asked: formatPercent(target.percent_circle) }),
      isClosest
        ? _t('This is the closest these angles can get.')
        : _t('The closest build uses {angles} and gets to {off}.',
          { angles: describeAngles(closest), off: formatSmall(closest.deviation_m, system) }),
    ].join(' '));
  }

  // 3. Footers wider than a panel: fewer joints, each doing more work.
  const { plan } = ctx;
  const fmt = (m) => formatLength(m, system);
  if (plan.maxPanels > 1) {
    const part = plan.footers.find((f) => f.part);
    barsSaid = [
      _t('Bars: {bars}, laid out in the build sheet.', { bars: describeFooters(plan.footers, fmt) }),
      _t('They span up to {most} panels, so the wall bends at {n} of its {total} joints, after {panels}.',
        { most: plan.maxPanels, n: plan.free.size, total: joints.length, panels: listJoints([...plan.free].map((i) => i + 1)) }),
      _t('The joints inside a bar stay straight, so where the wider bars go decides where the wall can bend.'),
      ...(part
        ? [_t('The wall runs out before the last bar is full: it carries {n} of its {total} panels.',
          { n: part.panels, total: panelsUnder(part.width_m, panel.width_m) })]
        : []),
    ].join(' ');
    out.push(barsSaid);
  }

  // 4. What the facets look like. Industry guidance: under 3° cabinet to
  //    cabinet reads as a curve, 3 to 6° depends on content, past 6° the faceting
  //    and off-axis color shift show.
  const curved = joints.filter((a) => a > 0);
  const sharpest = curved.length ? Math.max(...curved) : 0;
  const atSharpest = curved.filter((a) => a === sharpest).length;
  const flats = joints.length - curved.length;
  const flatNote = flats && curved.length
    ? [_t('{n} of {total} joints are flat, so the curve is carried by the kinks rather than spread evenly.', { n: flats, total: joints.length })] : [];
  const counts = { angle: formatAngle(sharpest), n: atSharpest, total: joints.length };
  if (sharpest > 6) {
    const gentler = ctx.options.find(
      (o) => o.within_tolerance && o.max_angle_deg <= 6 && o.used_angles_deg.length > 0,
);
    out.push([
      _t('The sharpest joints are {angle} ({n} of {total} joints). Past about 6° the facets and off-axis color shift are visible. This is where a flexible or purpose-curved product is normally used.', counts),
      ...flatNote,
      ...(gentler
        ? [_t('{angles} also fits within {limit} and keeps every joint at 6° or under.',
          { angles: gentler.used_angles_deg.map((a) => formatAngle(a)).join(' + '), limit: tol })]
        : []),
    ].join(' '));
  } else if (sharpest > 3) {
    out.push([
      _t('The sharpest joints are {angle} ({n} of {total} joints). Between 3° and 6° reads well on most content but can show on wide flat gradients and from steep angles.', counts),
      ...flatNote,
    ].join(' '));
  }

  // 5. Nothing curved at all, although a curve was asked for.
  if (!curved.length && target.sweep_deg > 0) {
    out.push(
      _t('Every joint is left flat: at {percent} the curve is too gentle for these angles to improve on a straight wall.', { percent: formatPercent(target.percent_circle) }),
);
  }

  // 6. Shapes that stop being walls.
  if (achieved.sweep_deg >= 359) {
    out.push(_t('The wall closes into a full ring. Check the last joint physically lands on the first panel.'));
  } else if (achieved.sweep_deg > 180) {
    out.push(
      _t('At {angle} of sweep the wall wraps past a half round: the ends face each other and the footprint, not the width, is what has to fit the venue.', { angle: formatAngle(achieved.sweep_deg, 1) }),
);
  }

  return { all: out, bars: barsSaid };
}

// ---- The solver ------------------------------------------------------------

/**
 * The only orchestrator. Everything the UI shows comes from here, so any number
 * on screen can be pinned by a test without a browser.
 *
 * Order matters: resolve the target to one ideal angle, snap that onto the
 * detents the hardware actually has, build the wall that results, and measure
 * the built wall rather than the arc that was asked for.
 */

const ZERO = {
  sweep_deg: 0,
  percent_circle: 0,
  total_turn_deg: 0,
  radius_joints_m: 0,
  radius_face_m: 0,
  chord_m: 0,
  depth_m: 0,
  depth_apex: { x: 0, y: 0 },
  depth_foot: { x: 0, y: 0 },
  depth_ratio_pct: 0,
  arc_length_m: 0,
  footprint_w_m: 0,
  footprint_d_m: 0,
  wall_height_m: 0,
};

function zeroed(config, errors) {
  return {
    config,
    errors,
    warnings: [],
    ideal_angle_deg: 0,
    target_radius_m: 0,
    target: ZERO,
    achieved: ZERO,
    joints: [],
    pattern: [],
    placements: [],
    vertices: [],
    target_vertices: [],
    max_arc_deviation_m: 0,
    uniform: true,
    footers: [],
    datum_at: 0,
    options: [],
    chosen_option_id: 'flat',
    recommended_option_id: 'flat',
    choice_reason: '',
    angle_usage: [],
    flat_joints: 0,
  };
}

/**
 * Every even wall the stock can build: a run length that divides the wall, the
 * same bend after every run, and each run tiled with footers from stock. The
 * joins between footers INSIDE a run stay flat, a 1 m and a 0.5 m footer make a
 * 3-panel run just as well as one 1.5 m bar. Rounding the wanted angle to the
 * nearest detent is what a crew does by hand; this is that, done properly.
 */
function evenBuilds(
  subset,
  panelCount,
  stockPanels,
  panelToMeters,
) {
  const out = [];
  for (let run = 1; run <= panelCount; run++) {
    if (panelCount % run !== 0) continue;
    const tiling = tile(run, stockPanels);
    if (!tiling) continue;
    const run_m = Array.from({ length: panelCount / run }, () => tiling.map(panelToMeters)).flat();
    const free = new Set        ();
    let at = 0;
    for (const k of run_m.map((m) => stockPanels.find((p) => panelToMeters(p) === m) ?? 1)) {
      at += k;
      if (at < panelCount) free.add(at - 1);
    }
    // A straight wall once (the longest run), then each angle at this spacing.
    for (const angle of run === panelCount ? [0] : subset) {
      out.push({
        joints: Array.from({ length: panelCount - 1 }, (_, i) => ((i + 1) % run === 0 ? angle : 0)),
        run_m,
        free,
      });
    }
  }
  return out;
}

/** Footer sizes, in panels, that add up to exactly `run`, fewest bars first. */
function tile(run, sizes) {
  const best = [[]];
  for (let n = 1; n <= run; n++) {
    best[n] = null;
    for (const k of sizes) {
      const rest = n - k >= 0 ? best[n - k] : null;
      if (rest && (!best[n] || rest.length + 1 < best[n] .length)) best[n] = [k, ...rest];
    }
  }
  return best[run] ?? null;
}

/**
 * A build's bars laid again over its joints (owner, 2026-11-18: "screen 1
 * will only do single headers"). Only a bend needs a join between two bars;
 * a flat joint does not, so between two bends the bars are what Auto lays
 * on a plain wall: the fewest singles, then the fewest bars. The layout
 * search walks from the left end and keeps the first of every tie, so a
 * flat stretch could come back as singles on one side of the wall and
 * doubles on the other for the same joints. The joints, and so the wall,
 * do not change.
 *
 * Every stretch lays its bars in the same order, the largest first, left
 * to right, whatever the Build from point (owner, 2026-12-13: a wall's bars
 * between two bends go in the same order the whole way across; "Can be
 * single, double, double or double double single, either one works", and
 * doubles first is how the crew says it). This supersedes the earlier
 * design, never an owner ruling, that laid the larger bars nearest the
 * Build from point so a wall built from its middle mirrored its bars about
 * it, which put two doubles back to back in the middle. A corner bar's arms
 * (`fixed`) stay their own bars, and a stretch the stock cannot make keeps
 * the bars it had. `run_m` back unchanged when nothing moves.
 */
function fewestBetweenBends(joints, run_m, stockPanels, panelWidthM, panelToMeters, fixed) {
  const sizes = run_m.map((w) => panelsUnder(w, panelWidthM));
  const n = sizes.reduce((s, k) => s + k, 0);
  if (n !== joints.length + 1 || !stockPanels.length) return run_m;
  const starts = [];
  let at = 0;
  for (const k of sizes) { starts.push(at); at += k; }
  // The edges every build must keep: each bend and each arm's two ends.
  const cuts = new Set([0, n]);
  joints.forEach((a, i) => { if (a !== 0) cuts.add(i + 1); });
  const arms = new Map((fixed || []).map((p) => [p.start, p.size]));
  arms.forEach((size, start) => { cuts.add(start); cuts.add(start + size); });
  // A bend must already sit between two bars; if not, leave the build be.
  if ([...cuts].some((c) => c > 0 && c < n && !starts.includes(c))) return run_m;
  const edges = [...cuts].sort((a, b) => a - b);
  const out = [];
  for (let e = 0; e + 1 < edges.length; e++) {
    const lo = edges[e];
    const hi = edges[e + 1];
    const had = starts.map((s, i) => [s, i]).filter(([s]) => s >= lo && s < hi).map(([, i]) => run_m[i]);
    if (arms.get(lo) === hi - lo) { out.push(...had); continue; }
    const bars = fewestBars(hi - lo, stockPanels);
    if (!bars) { out.push(...had); continue; }
    out.push(...[...bars].sort((a, b) => b - a).map(panelToMeters));
  }
  const same = out.length === run_m.length && out.every((w, i) => w === run_m[i]);
  return same ? run_m : out;
}

/** Bar sizes, in panels, making exactly `run`: the fewest singles, then the fewest bars. Null when none do. */
function fewestBars(run, stock) {
  const SINGLE = 10000;
  const cost = [0];
  const last = [0];
  for (let r = 1; r <= run; r++) {
    cost[r] = Infinity;
    for (const k of stock) {
      const c = k <= r ? cost[r - k] + (k === 1 ? SINGLE + 1 : 1) : Infinity;
      if (c < cost[r]) { cost[r] = c; last[r] = k; }
    }
  }
  if (cost[run] === Infinity) return null;
  const bars = [];
  for (let r = run; r > 0; r -= last[r]) bars.push(last[r]);
  return bars;
}

/** The datum as a position along the wall, in half-panel steps. */
function datumPosition(origin, panelCount) {
  if (typeof origin === 'number') return snapDatum(origin, panelCount);
  if (origin === 'left') return 0.5;
  if (origin === 'right') return panelCount + 0.5;
  return (panelCount + 1) / 2;
}

/** Beam width when re-fitting angles for each shortlisted layout. */
const LAYOUT_BEAM = 80;

export function solveCurve(config, system = 'metric') {
  const errors = inputErrors(config, system);
  if (errors.length) return zeroed(config, errors);

  const { panel, hardware, direction, target, build_from } = config;
  const detents = usableDetents(hardware, direction);
  const maxHardware = maxAngle(hardware, direction);
  const positiveDetents = detents.filter((d) => d > 0);

  // Footers wider than a panel hold the joints inside them rigid, so the wall
  // bends as a chain of footer-wide segments: the arc is shared out over the
  // joints BETWEEN footers, not over every joint.
  const plan = footerPlan(config);
  const ideal = idealAngle(target, {
    widthM: panel.width_m,
    count: panel.count,
    maxAngleDeg: maxHardware,
    pivotOffsetM: hardware.pivot_offset_m,
    direction,
  });
  // The drawn arc is the same circle whatever the footers: resolve it at panel
  // resolution, then give one footer joint the work of the panels it spans. A
  // segment chord cuts across the arc, and that shortfall is real and belongs in
  // the deviation figure. (Deriving the arc from a rounded segment count instead
  // compared a 20 % wall against a 17.8 % arc.)
  //
  // With a mixed run the footers do not all carry the same share, so the angle
  // quoted is what the widest footer joint has to do, the one that runs out of
  // hardware first: the widest bar in the build laid (idealPerSegment, below).

  const widths = new Array(panel.count).fill(panel.width_m);
  const jointCount = panel.count - 1;
  // Only the joins between footers can bend. When the footer sizes leave a real
  // choice about WHERE they go, that choice is part of what gets solved.
  // Stock, not an order: the same size twice is still one size.
  const sizes = hardware.footer_widths_m.length
    ? [...new Set(hardware.footer_widths_m)].sort((a, b) => a - b)
    : [panel.width_m];
  const onlySize = sizes.length === 1 ? panelsUnder(sizes[0], panel.width_m) : null;
  // One side of a screen with corners (screenCurve): its corner bars' arms
  // sit where they sit, each its own bar, and every build is searched
  // around them; any that ignores them is left out. The joint where an
  // arm meets the next bar is a bar joint like any other.
  const fixed = (config.layout_constraints && config.layout_constraints.pieces) || [];
  const layoutIsForced = !fixed.length && onlySize !== null && panel.count % onlySize === 0;
  const respects = (candidate) => {
    if (!fixed.length) return true;
    const starts = new Map();
    let at = 0;
    for (const w of candidate.run_m) {
      const k = panelsUnder(w, panel.width_m);
      starts.set(at, k);
      at += k;
    }
    return fixed.every((p) => starts.get(p.start) === p.size);
  };
  // The joints that are real seams, when the wall is worked in half panels
  // (a side ending at a fold down a panel's middle): the counts of bent
  // and flat joints and the warnings count only these.
  const seamJoints = Array.isArray(config.seam_joints) ? new Set(config.seam_joints) : null;

  // Tightest fit means the closest wall; the others will give up a few mm for
  // an evenly spread pattern.
  const preferEven = config.fit_goal !== 'tightest';
  const stockPanels = [...new Set(sizes.map((w) => panelsUnder(w, panel.width_m)))].sort((a, b) => b - a);
  const panelToMeters = (k) => sizes.find((w) => panelsUnder(w, panel.width_m) === k) ?? panel.width_m;

  // BARS LAID BY HAND (owner, 2026-11-18: "custom curve just like
  // header"): `hand_layout` { bars: [{ start, size }] in panels, the arms
  // of any corner bars among them, gaps allowed; joints: { index: degrees }
  // set by hand }. The bars are what they are: the joints are fitted to
  // them, bending only where no bar runs across, each joint set by hand
  // held to its angle. A panel under no bar is a run of its own.
  const hand = config.hand_layout && Array.isArray(config.hand_layout.bars) ? config.hand_layout : null;
  const handPins = new Map(Object.entries((hand && hand.joints) || {}).map(([k, v]) => [Number(k), Math.abs(Number(v))]));
  const handInside = (i) => !!hand && hand.bars.some((b) => b.start <= i && i + 1 < b.start + b.size);
  const handRun = (() => {
    if (!hand) return null;
    const at = new Map(hand.bars.map((b) => [b.start, b.size]));
    const run = [];
    for (let p = 0; p < panel.count;) {
      const k = at.get(p);
      run.push((k || 1) * panel.width_m);
      p += k || 1;
    }
    return run;
  })();
  // Every build's bars laid again over its joints: the fewest bars between
  // its bends, the largest first from the left in every stretch
  // (fewestBetweenBends).
  const fewest = (candidate) => {
    const run_m = fewestBetweenBends(candidate.joints, candidate.run_m, stockPanels, panel.width_m,
                                     panelToMeters, fixed);
    if (run_m === candidate.run_m) return candidate;
    return { ...candidate, run_m, free: footerPlan(config, run_m).free };
  };
  const candidates = (subset) => (hand ? [{
    joints: fitJoints(jointCount, ideal, [0, ...subset], build_from, LAYOUT_BEAM,
                      (i) => (handPins.has(i) ? [handPins.get(i)] : !handInside(i)), preferEven),
    run_m: handRun,
    free: footerPlan(config, handRun).free,
  }] : [
    ...fitted(subset).filter(respects),
    // Even walls are built directly, a regular spacing is not something the
    // fitter aims for, and the crew's "5° every third panel" should always be
    // on the table.
    ...evenBuilds(subset, panel.count, stockPanels, panelToMeters).filter(respects),
].map(fewest));

  const fitted = (subset) => {
    const angles = [0, ...subset];
    if (layoutIsForced) {
      return [
        {
          joints: fitJoints(jointCount, ideal, angles, build_from, DEFAULT_BEAM, (i) => plan.free.has(i), preferEven),
          run_m: plan.footers.map((f) => f.width_m),
          free: plan.free,
        },
];
    }
    // Shortlist layouts, then fit the angles properly for each: the layout
    // search scores from the left end, and a wall built center out wants its
    // angles worked out from the center. Layouts that free up the same joints
    // fit identically, so only one of each is worth the work.
    const seenMasks = new Set        ();
    const shortlist = [];
    for (const layout of searchLayouts({
      panelCount: panel.count,
      panelWidthM: panel.width_m,
      sizes,
      angles,
      idealDeg: ideal,
      beamWidth: 160,
      keep: 24,
      fixed,
    })) {
      const free = footerPlan(config, layout.run_m).free;
      const mask = [...free].sort((a, b) => a - b).join(',');
      if (seenMasks.has(mask)) continue;
      seenMasks.add(mask);
      shortlist.push({
        joints: fitJoints(jointCount, ideal, angles, build_from, LAYOUT_BEAM, (i) => free.has(i), preferEven),
        run_m: layout.run_m,
        free,
      });
      if (shortlist.length >= 8) break;
    }
    return shortlist;
  };

  const common = {
    widths,
    direction,
    // The wall sits on its datum, where it touches the drawing; it is
    // measured turned about it to fit the drawing best (turnedDeviation).
    anchor: build_from,
    pivotOffsetM: hardware.pivot_offset_m,
    panelDepthM: panel.depth_m,
    wallHeightM: panel.rows * panel.height_m,
  };
  const wanted = buildCurve({ ...common, joints: new Array(jointCount).fill(ideal) });

  // Try every subset of the angles, rank them, and build the winner, or the
  // user's own pick, if they made one and it still exists.
  const ranked = rankOptions(
    buildOptions({
      angles: positiveDetents,
      jointCount,
      idealDeg: ideal,
      origin: build_from,
      candidates,
      build: common,
      wanted: wanted.vertices,
      toleranceM: config.tolerance_m,
    }),
    config.fit_goal,
);
  // Nothing builds around the arms (the stock was checked first, so this is
  // a guard, not a case anyone meets).
  if (!ranked.length) return zeroed(config, [_t('These bar sizes cannot be laid around the corners. Light another size.')]);
  if (seamJoints) ranked.forEach((o) => { o.flat_joints = seamJoints.size - o.curved_joints; });
  // Every build has its own id (review, 2026-11-24: with a joint set by
  // hand, the 5 degree build took the hand joint's 2.5 too and was named
  // "2.5+5" like the build that uses both, so Ways to build it said "in
  // use" on two different builds). The first of a name, best first, keeps
  // it, so the build laid and a pick saved by that name are the same as
  // before; a later one is told apart by a number.
  const named = new Map();
  ranked.forEach((o) => {
    const n = (named.get(o.id) || 0) + 1;
    named.set(o.id, n);
    if (n > 1) o.id = `${o.id} #${n}`;
  });
  const recommended = ranked[0];
  const manualPick =
    config.pattern_choice !== 'auto' ? ranked.find((o) => o.id === config.pattern_choice) : undefined;
  const chosen = manualPick ?? recommended;
  const angles = chosen.joints;
  const chosenPlan = footerPlan(config, chosen.run_m);
  // Read off the joints of the build it lays, not off stock (QA, 2026-11-10:
  // singles laid from singles and doubles in stock read "wants 16 per
  // joint" for an 8 degree curve, and said the wall would fall short). A
  // joint between two bars wants the arc their halves span: two singles the
  // arc's own angle, a single beside a double one and a half times it, two
  // doubles twice it. The hardest joint is the one quoted (QA, the same day:
  // twelve panels of singles with two doubles read "wants 6" off the widest
  // bar, when no two doubles touch and no joint wants over 4.5).
  const barPanels = chosenPlan.footers.map((f) => f.panels);
  const idealPerSegment =
    ideal *
    (barPanels.length > 1
      ? Math.max(...barPanels.slice(1).map((k, i) => (k + barPanels[i]) / 2))
      : chosenPlan.maxPanels);
  const built = buildCurve({ ...common, joints: angles });
  const level = levelAngle(built.placements);
  // The drawing turned about the datum to the wall as it was measured
  // (turnedDeviation): the wall is drawn level as ever, and the dashed arc takes
  // the turn back, so the two meet at the datum and the gap drawn is the
  // gap quoted.
  const { turn } = turnedDeviation(built.vertices, wanted.vertices, common.anchor);
  // The depth dimension's two ends are drawing aids, so they travel with the
  // leveled view. The depth itself is a distance and does not change.
  const [apex, foot] = rotatePoints([built.measurements.depth_apex, built.measurements.depth_foot], level);
  const achieved = { ...built.measurements, depth_apex: apex, depth_foot: foot };

  const joints = angles.map((angle, i) => ({
    index: i + 1,
    angle_deg: angle,
    ideal_deg: ideal,
  }));

  const deviation = chosen.deviation_m;
  const uniform = angles.every((a) => Math.abs(a - angles[0]) < 1e-9);
  const told = warnings({
    config,
    idealAngleDeg: idealPerSegment,
    maxHardwareAngleDeg: maxHardware,
    plan: chosenPlan,
    achieved: built.measurements,
    target: wanted.measurements,
    chosen: seamJoints ? { ...chosen, joints: chosen.joints.filter((_, i) => seamJoints.has(i)) } : chosen,
    options: ranked,
    manual: Boolean(manualPick),
    system,
  });

  return {
    config,
    errors: [],
    warnings: told.all,
    bars_warning: told.bars,
    ideal_angle_deg: idealPerSegment,
    target_radius_m: radiusForAngle(panel.width_m, ideal),
    target: wanted.measurements,
    achieved,
    joints,
    pattern: runLength(angles),
    // Drawn level, whatever datum the math used: deviation was measured above,
    // and a rigid rotation cannot change it.
    placements: rotatePlacements(built.placements, level),
    vertices: rotatePoints(built.vertices, level),
    target_vertices: rotatePoints(wanted.vertices, level + turn),
    max_arc_deviation_m: deviation,
    uniform,
    footers: chosenPlan.footers,
    datum_at: datumPosition(build_from, panel.count),
    options: ranked,
    chosen_option_id: chosen.id,
    recommended_option_id: recommended.id,
    choice_reason: explainChoice(chosen, ranked, config.tolerance_m, Boolean(manualPick), system, config.fit_goal),
    angle_usage: chosen.used_angles_deg
      .map((a) => ({ angle_deg: a, count: angles.filter((x) => x === a).length }))
      .sort((a, b) => b.count - a.count),
    flat_joints: chosen.flat_joints,
  };
}

/**
 * What every angle this hardware offers would give on this wall, if all the
 * joints were set the same. The quick reference a crew actually wants: "5° gets
 * you a 5.7 m radius, is that the one?"
 *
 * Every joint equal makes this a true arc, so sweep is exact from the closed
 * form (n panels × angle) rather than measured, measuring can't see past 360°.
 */
export function detentTable(config) {
  if (inputErrors(config).length) return [];
  const { panel, hardware, direction } = config;
  const common = {
    widths: new Array(panel.count).fill(panel.width_m),
    direction,
    anchor: config.build_from,
    pivotOffsetM: hardware.pivot_offset_m,
    panelDepthM: panel.depth_m,
    wallHeightM: panel.rows * panel.height_m,
  };

  const plan = footerPlan(config);
  const bends = plan.free.size;

  return usableDetents(hardware, direction).map((angle) => {
    // Every footer joint at this angle: the wall turns once per footer join, and
    // spans one more chord than that.
    const sweep = angle * (bends + 1);
    const wraps = sweep > 360 + 1e-9 ? 'overlaps' : sweep >= 360 - 1e-9 ? 'ring' : 'no';
    const m =
      wraps === 'no'
        ? buildCurve({
            ...common,
            joints: Array.from({ length: panel.count - 1 }, (_, i) => (plan.free.has(i) ? angle : 0)),
          }).measurements
        : null;
    return {
      angle_deg: angle,
      // Mixed footers give no single chord, so read the radius off the built wall.
      radius_m: m && angle > 0 ? m.radius_face_m : faceRadiusForAngle(panel.width_m * plan.maxPanels, angle),
      sweep_deg: m ? m.sweep_deg : sweep,
      percent_circle: m ? m.percent_circle : (sweep / 360) * 100,
      chord_m: m ? m.chord_m : 0,
      depth_m: m ? m.depth_m : 0,
      wraps,
    };
  });
}

// ---- Starting values -------------------------------------------------------


/**
 * Starting values, not a vendor spec.
 *
 * 500 mm tiles and a 2.5 / 5 / 7.5 / 10 detent set are the most common rental
 * shape, but every number here is meant to be typed over, which is the whole
 * point of keeping a hardware registry out of this app.
 */
export const DEFAULT_DETENTS = [2.5, 5, 7.5, 10];

/** 25 mm, about an inch: close enough to the drawing that nobody on a deck will see it. */
export const DEFAULT_TOLERANCE_M = 0.025;

let seq = 0;
const nextId = () => `curve-${Date.now().toString(36)}-${(seq++).toString(36)}`;

export function makeCurve(name = 'Curve 1') {
  return {
    id: nextId(),
    name,
    panel: {
      width_m: 0.5,
      height_m: 1.0,
      depth_m: 0.085,
      count: 16,
      rows: 6,
    },
    hardware: {
      // One footer per panel unless the user says otherwise.
      footer_widths_m: [0.5],
      detents_deg: [...DEFAULT_DETENTS],
      max_concave_deg: null,
      max_convex_deg: null,
      pivot_offset_m: 0,
    },
    target: {
      mode: 'percent_circle',
      value: 20,
      // Always the front face: the house convention, and the only one the UI offers.
      radius_ref: 'face',
    },
    direction: 'concave',
    build_from: 'center',
    tolerance_m: DEFAULT_TOLERANCE_M,
    pattern_choice: 'auto',
    fit_goal: 'simplest',
  };
}

// ---- The Header/Footer tab's Curve ---------------------------------------
//
// A screen's Curve settings (layer.riggingCurve) and the screen they are
// laid on, turned into the calculator's own terms and back: the bar sizes
// are the tab's lit sizes in panels (the stock), the panel width is the
// screen's own, and what comes back is the bars left to right in panels
// and the angle at every joint between columns, signed the way the 3D
// stage turns them (a concave bend, ends toward the audience, is positive).
//
// A SCREEN WITH CORNERS IS CURVED SIDE BY SIDE (owner, 2026-11-10): every
// corner is 90 degrees and takes its corner bar, which splits the screen
// into sides, and the Curve's % (or degrees) applies to EACH SIDE as its
// own wall. "the corner itself is flat due to the edge the opposite side
// of the 90 is curvable" (owner, 2026-11-10): ONLY THE FOLD takes no curve
// angle. A side runs from one fold (or the screen's end) right up to the
// next, its corner bars' arms included: on a seam corner's 2 panel bar
// each arm is the panel on that side, on a mid-panel corner's 1 panel bar
// the half of the panel on that side. An arm is one bar, so the joint
// where it meets the next bar is a bar joint and takes the side's curve
// angle like any other. A side is worked out exactly as a wall of its own
// width, its arms fixed bars at its ends and the stock between them; a
// side with a half-panel arm is worked in half panels (the panel is two
// halves in line, every bar a whole number of panels, so only seams can
// bend). Ways to build it, a build picked by hand and the leftover-stock
// refusal (the panels between the arms) are each side's own.

// The most a curve lock bends at one joint, either way (owner, 2026-11-10:
// "lets limit to 20"). A lock angle past it is refused where it is typed,
// a stored one is held to it, and a curve that needs more at each joint
// is refused (solveWall). A corner's 90 is its own thing, never this.
export const CURVE_MAX_JOINT_DEG = 20;

export const CURVE_DEFAULTS = Object.freeze({
  on: false,
  entry: 'percent',      // 'percent' of a full circle, 'degrees' of sweep,
                         // or 'radius' to the front face (owner, 2026-11-24)
  value: 20,             // in the entry's unit (meters for a radius)
  bend: 'concave',       // 'concave' | 'convex'
  goal: 'simplest',      // 'simplest' | 'even' | 'tightest'
  toleranceMm: 25,       // close enough to the drawing
  angles: [2.5, 5, 7.5, 10],
  from: 'center',        // the datum: 'center' | 'left' | 'right', or a spot
                         // along the wall in half panels (8 = the middle of
                         // panel 8, 8.5 = the joint between panels 8 and 9)
  pick: null,            // a build picked by hand: { id, key } (curvePickKey)
});

const finiteOr = (v, fallback) => {
  if (typeof v === 'boolean' || v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/** A screen's Curve settings held to their shape, field by field. */
export function cleanCurve(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const pick = (v, options, fallback) => (options.includes(v) ? v : fallback);
  // a lock angle saved past the limit (a 1.7.0 beta allowed it) is held to it
  const angles = Array.isArray(src.angles)
    ? [...new Set(src.angles.map((a) => Math.min(CURVE_MAX_JOINT_DEG, Math.abs(finiteOr(a, 0)))).filter((a) => a > 0))]
      .sort((a, b) => a - b)
    : [...CURVE_DEFAULTS.angles];
  const sidePicks = Array.isArray(src.sidePicks) ? src.sidePicks.map(cleanPick) : [];
  while (sidePicks.length && !sidePicks[sidePicks.length - 1]) sidePicks.pop();
  // The joints set by hand (owner, 2026-11-18), { joint index: signed
  // degrees }, kept only when there is one.
  const hand = src.handJoints && typeof src.handJoints === 'object' && !Array.isArray(src.handJoints)
    ? Object.entries(src.handJoints)
      .filter(([k, v]) => /^\d+$/.test(k) && typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= CURVE_MAX_JOINT_DEG + 1e-9)
      .map(([k, v]) => [String(Number(k)), Math.round(v * 1000) / 1000 || 0])
    : [];
  return {
    on: src.on === true,
    entry: pick(src.entry, ['percent', 'degrees', 'radius'], CURVE_DEFAULTS.entry),
    value: Math.max(0, finiteOr(src.value, CURVE_DEFAULTS.value)),
    bend: pick(src.bend, ['concave', 'convex'], CURVE_DEFAULTS.bend),
    goal: pick(src.goal, ['simplest', 'even', 'tightest'], CURVE_DEFAULTS.goal),
    toleranceMm: Math.max(0, finiteOr(src.toleranceMm, CURVE_DEFAULTS.toleranceMm)),
    angles,
    from: typeof src.from === 'number' && Number.isFinite(src.from) && src.from > 0
      ? Math.round(src.from * 2) / 2
      : pick(src.from, ['center', 'left', 'right'], CURVE_DEFAULTS.from),
    pick: cleanPick(src.pick),
    // each side's own pick on a screen with corners, kept only when there
    // is one (a screen without corners keeps the shape it always had)
    ...(sidePicks.length ? { sidePicks } : {}),
    ...(hand.length ? { handJoints: Object.fromEntries(hand) } : {}),
  };
}

function cleanPick(p) {
  return p && typeof p === 'object' && typeof p.id === 'string' && typeof p.key === 'string'
    ? { id: p.id, key: p.key } : null;
}

/**
 * What a hand-picked build was picked against: everything the joints
 * depend on. Change any of it and the pick goes back to the app's own, as
 * in the curve calculator (where the datum does not reset it either).
 */
export function curvePickKey({ panels, panelWidthM, sizes, settings, side = null }) {
  const s = cleanCurve(settings);
  const stock = [...new Set((sizes || []).map((n) => Math.round(finiteOr(n, 0))).filter((n) => n >= 1))].sort((a, b) => a - b);
  const key = [Math.round(finiteOr(panels, 0)), finiteOr(panelWidthM, 0), stock,
    s.entry, s.value, s.bend, s.goal, s.toleranceMm, s.angles];
  // One side of a screen with corners: which side, of how many, where it
  // runs and its corner bars' arms at each end.
  if (side) key.push(['side', side.index, side.count, side.start, side.panels, side.armL, side.armR]);
  return JSON.stringify(key);
}

/**
 * The sides of a screen `count` panels wide around its corner bars
 * (`pieces`, { start, size } in panels from the left; a 1 panel bar folds
 * down its panel's middle, a 2 panel bar on the seam between its panels).
 * Each side runs from one fold, or the screen's left end, to the next, or
 * its right end, its corner bars' arms included, left to right:
 * { start, panels, armL, armR } in panels from the left (a fold down a
 * panel's middle is half way across it), `armL` and `armR` the arms at its
 * ends (1 for a 2 panel bar's, 0.5 for a 1 panel bar's, 0 at the screen's
 * end). The panels between the arms are whole. No corner bars: the whole
 * screen is one side.
 */
export function curveSides(count, pieces) {
  const n = Math.max(0, Math.round(finiteOr(count, 0)));
  const out = [];
  let from = 0;
  let armL = 0;
  for (const p of cleanPieces(n, pieces)) {
    const fold = p.start + p.size / 2;
    out.push({ start: from, panels: fold - from, armL, armR: p.size / 2 });
    from = fold;
    armL = p.size / 2;
  }
  if (n > from) out.push({ start: from, panels: n - from, armL, armR: 0 });
  return out;
}

// Corner bars that sit on the screen, 1 or 2 whole panels, none sharing a panel.
function cleanPieces(n, pieces) {
  const out = [];
  for (const raw of Array.isArray(pieces) ? pieces : []) {
    const start = raw ? finiteOr(raw.start, NaN) : NaN;
    const size = raw ? finiteOr(raw.size, NaN) : NaN;
    if (!Number.isInteger(start) || (size !== 1 && size !== 2) || start < 0 || start + size > n) continue;
    if (out.some((q) => start < q.start + q.size && q.start < start + size)) continue;
    out.push({ start, size });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** What a side is called: "left side" and "right side", or "side 2" of three. */
export function sideName(index, count) {
  if (count === 2) return index === 0 ? _t('left side') : _t('right side');
  return _t('side {n}', { n: index + 1 });
}

/** The same at the head of a line: "Left side", "Side 2". */
function sideTitle(index, count) {
  if (count === 2) return index === 0 ? _t('Left side') : _t('Right side');
  return _t('Side {n}', { n: index + 1 });
}

/**
 * How the stock covers the wall: the most panels the sizes can cover
 * exactly without passing the wall's edge. Equal to `panels` when they
 * tile it.
 */
export function stockCovers(panels, sizes) {
  const n = Math.max(0, Math.round(finiteOr(panels, 0)));
  const stock = (sizes || []).map((k) => Math.round(finiteOr(k, 0))).filter((k) => k >= 1);
  const fills = [true];
  let best = 0;
  for (let r = 1; r <= n; r++) {
    fills[r] = stock.some((k) => r - k >= 0 && fills[r - k]);
    if (fills[r]) best = r;
  }
  return best;
}

/**
 * The angle list as typed, every number in it: "2.5, 5, 7.5 10" and
 * "5 deg 10°" both read; null when there is no number at all.
 */
export function parseAngles(text) {
  const out = (String(text == null ? '' : text).match(/\d+(?:\.\d+)?|\.\d+/g) || []).map(Number);
  const list = [...new Set(out.filter((n) => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);
  return list.length ? list : null;
}

// ---- A panel's lock positions ------------------------------------------------
//
// THE CURVE LAYS ONLY THE PANEL'S LOCK POSITIONS (owner, 2026-11-10: "the
// curves allowed should only be via values that are set. like the roe
// graphite can only do +-5"). A panel's curve locks set at FIXED POSITIONS,
// a list per panel, never a range: signed degrees, positive a concave bend
// (the ends come toward the audience, the sign the 3D stage turns them by),
// negative convex. Flat is always one of them (a joint can always be left
// flat). Each is held within CURVE_MAX_JOINT_DEG either way.
//
// Where a panel's list comes from (app-curve.js curveLocksOf), first found:
// the show's own list for that panel (set by the user, saved with the show
// and in panel presets), the panel library's `curve_locks` (read off a
// manufacturer sheet), then OWNER_CURVE_LOCKS below. A panel with none
// cannot be curved until its positions are set.

/**
 * Lock positions the owner ruled firsthand, for panels the library has no
 * `curve_locks` for yet. The library's value wins once it has one.
 * ROE Graphite GP2.6 (4 in 1), full and half tile: -5, 0 and +5 only (owner,
 * 2026-11-10: "The gp 2.6 4n1 is 5 only"). The other Graphite tiles take the
 * library's list, read off ROE's own sheet.
 */
export const OWNER_CURVE_LOCKS = Object.freeze([
  Object.freeze({ mfr: 'ROE', test: (name) => /^Graphite GP2\.6 \(4 in 1\) (Full|Half) Tile\b/.test(name),
                  locks: Object.freeze([-5, 0, 5]) }),
]);

/** The owner's list for a library model (manufacturer, model name), or null. */
export function ownerCurveLocks(mfr, name) {
  const m = String(mfr == null ? '' : mfr);
  const n = String(name == null ? '' : name);
  const hit = OWNER_CURVE_LOCKS.find((o) => o.mfr === m && o.test(n));
  return hit ? [...hit.locks] : null;
}

/**
 * A list of lock positions held to its shape: finite signed degrees within
 * CURVE_MAX_JOINT_DEG either way (any past it is dropped), to a thousandth,
 * sorted, each once, flat included. Null when `raw` is not a list.
 */
export function cleanLocks(raw) {
  if (!Array.isArray(raw)) return null;
  const set = new Set([0]);
  for (const v of raw) {
    if (typeof v === 'boolean' || v === null || v === '' || Array.isArray(v)) continue;
    const n = Number(v);
    if (!Number.isFinite(n) || Math.abs(n) > CURVE_MAX_JOINT_DEG + 1e-9) continue;
    const r = Math.round(n * 1000) / 1000;
    set.add(r === 0 ? 0 : r);
  }
  return [...set].sort((a, b) => a - b);
}

/** True when a list has a position to bend to (flat alone curves nothing). */
export function hasLockPositions(list) {
  return Array.isArray(list) && list.some((a) => Number.isFinite(Number(a)) && Number(a) !== 0);
}

/** The angles a list bends to one way, as sizes: concave the positive ones, convex the negative. */
export function locksForBend(list, bend) {
  const clean = cleanLocks(list) || [];
  const want = bend === 'convex' ? clean.filter((a) => a < 0).map((a) => -a) : clean.filter((a) => a > 0);
  return [...new Set(want)].sort((a, b) => a - b);
}

/**
 * Lock positions as typed: every signed number in the text, "-5, 0, +5"
 * and "-5 5" both read. They are typed in the sign formatLock shows, and
 * come back as the stored angles: "-5" is 5. Null when there is no number
 * at all.
 */
export function parseLocks(text) {
  const src = String(text == null ? '' : text).replace(/−/g, '-');
  const out = (src.match(/[+-]?(?:\d+(?:\.\d+)?|\.\d+)/g) || []).map(Number).filter((n) => Number.isFinite(n)).map((n) => -n || 0);
  return out.length ? out : null;
}

/**
 * One position or bend as the crew reads it (owner, 2026-12-25 and, for the
 * lock positions, 2026-12-31): "-5°" turns the pixels closer together (the
 * two sides come toward the audience, a stored positive angle), "+5°" turns
 * them farther apart (the seam comes toward the audience, a stored negative
 * one), "0°" is flat. Only the shown sign is flipped; the stored angles and
 * the 3D are as they were.
 */
export function formatLock(a) {
  const n = Number(a) || 0;
  return n ? (n > 0 ? '-' : '+') + formatAngle(Math.abs(n)) : formatAngle(0);
}

/** The message a screen whose panel has no lock positions shows. */
export const NO_LOCKS_MESSAGE = _tk('This panel has no curve lock positions yet. Set them to curve this screen.');

/**
 * The calculator's answer for one screen.
 * `panels` across, `panelWidthM`, `sizes` (the lit bar sizes, in panels),
 * `settings` (cleanCurve's shape), `system` ('metric' | 'imperial'), and
 * its corner bars, `pieces` ({ start, size } in panels from the left).
 * `locks`: the panel's lock positions (signed degrees, cleanLocks), the only
 * angles the Curve lays, or null when the panel has none (refused, saying
 * so). The app always passes it; left out (undefined), the settings' own
 * `angles` are the hardware, as in the curve calculator itself.
 * { errors, warnings, result, bars: [panels...], joints: [signed degrees] }:
 * on an error, bars and joints are empty and the result is the zeroed one.
 * With corner bars the answer is each side's put together: `sides`, left
 * to right, each { name, start, panels, armL, armR, seams, out } as
 * curveSides lays them, `seams` the screen's joints (0-based) inside it and
 * `out` this same answer for that side alone (its `bars` the stock bars
 * between its arms, at `starts` panels from the side's start, its `joints`
 * one per seam in `seams`); `placed` every bar where it sits, the corner
 * bars marked, and `joints` across the whole screen, a corner's own seam
 * 0; `result` is null.
 */
export function screenCurve({ panels, panelWidthM, sizes, settings, system = 'metric', pieces, locks, hand }) {
  let s = cleanCurve(settings);
  const count = Math.round(finiteOr(panels, 0));
  if (locks !== undefined) {
    // Only the panel's positions, the ones that bend this way.
    const list = cleanLocks(locks);
    if (!hasLockPositions(list)) return { ...refused([_t(NO_LOCKS_MESSAGE)]), noLocks: true };
    const angles = locksForBend(list, s.bend);
    if (!angles.length) {
      return refused([s.bend === 'convex'
        ? _t('This panel has no convex lock positions. Pick Concave, or add convex positions with Edit.')
        : _t('This panel has no concave lock positions. Pick Convex, or add concave positions with Edit.')]);
    }
    s = { ...s, angles };
  }
  const corners = cleanPieces(count, pieces);
  const laid = handLaid(hand, count, s);
  if (laid && laid.errors.length) return refused(laid.errors);
  const handOut = (out) => (laid ? { ...out, hand: true } : out);
  if (!corners.length) {
    const pickKey = curvePickKey({ panels, panelWidthM, sizes, settings: s });
    return handOut(solveWall(count, panelWidthM, sizes, s, system, s.pick, pickKey, { panels: count }, null,
                             laid ? { bars: laid.bars, own: laid.bars, joints: laid.joints } : null));
  }
  // The hand's bars stay off the corners' panels.
  const onCorner = laid ? laid.bars.find((b) => corners.some((p) => b.start < p.start + p.size && p.start < b.start + b.size)) : null;
  if (onCorner) {
    return refused([_t("The bar over panels {a} to {b} runs onto a corner's panels. Move it off the corner, or press Auto.",
      { a: onCorner.start + 1, b: onCorner.start + onCorner.size })]);
  }
  const runs = curveSides(count, corners);
  const sides = runs.map((side, index) => {
    const name = sideName(index, runs.length);
    const pickKey = curvePickKey({ panels: side.panels, panelWidthM, sizes, settings: s,
                                   side: { index, count: runs.length, ...side } });
    const title = sideTitle(index, runs.length);
    const where = { panels: side.panels, side: runs.length === 2 ? (index === 0 ? 'left' : 'right') : index + 1 };
    // A half-panel arm: the side is worked in half panels.
    const unit = Number.isInteger(side.armL) && Number.isInteger(side.armR) ? 1 : 0.5;
    const units = Math.round(side.panels / unit);
    // The seams inside the side, as panel edges from the screen's left.
    const edges = [];
    for (let x = Math.floor(side.start) + 1; x < side.start + side.panels - 1e-9; x++) edges.push(x);
    let out;
    if (units < 2) {
      // Only an arm: no joint to bend, nothing for the stock to cover.
      out = { errors: [], warnings: [], result: null, bars: [], starts: [], joints: [], pickKey };
    } else {
      const fixed = [];
      if (side.armL) fixed.push({ start: 0, size: Math.round(side.armL / unit) });
      if (side.armR) fixed.push({ start: units - Math.round(side.armR / unit), size: Math.round(side.armR / unit) });
      const shape = {
        unit, fixed,
        inner: side.panels - side.armL - side.armR,
        seams: unit === 1 ? null : edges.map((x) => Math.round((x - side.start) / unit) - 1),
      };
      const local = { ...s, from: sideFrom(s.from, side, count, unit) };
      // The hand's bars and joints on this side, in its own steps.
      let own = null;
      if (laid) {
        const lo = side.start;
        const hi = side.start + side.panels;
        const mine = laid.bars.filter((b) => b.start >= lo - 1e-9 && b.start + b.size <= hi + 1e-9)
          .map((b) => ({ start: Math.round((b.start - lo) / unit), size: Math.round(b.size / unit) }));
        const joints = {};
        Object.entries(laid.joints).forEach(([k, a]) => {
          const e = (Number(k) + 1 - lo) / unit;
          if (Number.isInteger(e) && e >= 1 && e <= units - 1) joints[e - 1] = a;
        });
        own = { bars: [...fixed, ...mine].sort((a, b) => a.start - b.start), own: mine, joints };
      }
      out = solveWall(units, panelWidthM, sizes, local, system, (s.sidePicks || [])[index] || null, pickKey, where, shape, own);
    }
    return { name, title, ...side, seams: edges.map((x) => x - 1), out };
  });
  // An error every side has is said once; one side's says which side
  // (`namesWall`: it does already).
  const errors = [...new Set(sides.flatMap((side) => side.out.errors.map((e) => (
    side.out.namesWall || sides.every((o) => o.out.errors.includes(e)) ? e : _t('{name}: {text}', { name: side.title, text: e })))))];
  if (errors.length) {
    return { errors, warnings: [], result: null, bars: [], joints: [], placed: [], sides, pickKey: null };
  }
  const placed = corners.map((p) => ({ start: p.start, size: p.size, corner: true }));
  const joints = new Array(Math.max(0, count - 1)).fill(0);
  const warnings = [];
  let barsWarnings = [];
  for (const side of sides) {
    side.out.bars.forEach((size, i) => placed.push({ start: side.start + side.out.starts[i], size, corner: false }));
    side.seams.forEach((j, i) => { joints[j] = side.out.joints[i]; });
    const of = (w) => _t('{name}: {text}', { name: side.title, text: w });
    warnings.push(...side.out.warnings.map(of));
    barsWarnings = barsWarnings.concat((side.out.barsWarnings || []).map(of));
  }
  placed.sort((a, b) => a.start - b.start);
  return handOut({ errors: [], warnings, barsWarnings, result: null, bars: placed.map((b) => b.size), joints, placed, sides, pickKey: null,
           datum_at: datumPosition(s.from, count) });
}

// A wall's bars laid by hand and the joints set by hand, checked against
// the panel's lock positions and the bars (owner, 2026-11-18): { bars,
// joints, errors }, or null when nothing is laid by hand. `hand` is
// { bars: [{ start, size }] in panels from the left, joints: { index:
// signed degrees } }. A joint is set by hand to flat or to one of the
// panel's positions for the way the wall bends, and a bend never sits
// under a bar.
function handLaid(hand, count, s) {
  if (!hand || typeof hand !== 'object') return null;
  const bars = (Array.isArray(hand.bars) ? hand.bars : [])
    .map((b) => ({ start: Math.round(finiteOr(b && b.start, -1)), size: Math.round(finiteOr(b && b.size, 0)) }))
    .filter((b) => b.start >= 0 && b.size >= 1 && b.start + b.size <= count)
    .sort((a, b) => a.start - b.start);
  const errors = [];
  const joints = {};
  const raw = hand.joints && typeof hand.joints === 'object' ? hand.joints : {};
  Object.keys(raw).map(Number).filter((j) => Number.isInteger(j) && j >= 0 && j <= count - 2).sort((a, b) => a - b).forEach((j) => {
    const a = Number(raw[j]);
    if (!Number.isFinite(a)) return;
    const said = { panel: j + 1, angle: formatLock(a) };
    if (a !== 0) {
      const way = s.bend === 'convex' ? a < 0 : a > 0;
      if (!way || !s.angles.some((x) => Math.abs(x - Math.abs(a)) < 1e-6)) {
        errors.push(s.bend === 'convex'
          ? _t('The joint after panel {panel} is set by hand to {angle}, and this panel does not lock there for a convex curve. Pick another angle for it, or press Auto.', said)
          : _t('The joint after panel {panel} is set by hand to {angle}, and this panel does not lock there for a concave curve. Pick another angle for it, or press Auto.', said));
        return;
      }
      const over = bars.find((b) => b.start <= j && j + 1 < b.start + b.size);
      if (over) {
        errors.push(_t('The joint after panel {panel} is set by hand to {angle}, but the bar over panels {a} to {b} holds it straight. Move the bar, or set the joint flat.',
          { ...said, a: over.start + 1, b: over.start + over.size }));
        return;
      }
    }
    joints[j] = a;
  });
  return { bars, joints, errors };
}

// A screen the Curve lays nothing on, saying why.
function refused(errors) {
  return { errors, warnings: [], result: null, bars: [], starts: [], joints: [], placed: [], pickKey: null };
}

// Where a side builds from: the screen's Left, Center or Right is each
// side's own; a spot on the screen is that spot on the side it falls on
// (in the side's own steps, `unit` panels each), and every other side
// builds from its end nearest it.
function sideFrom(from, side, count, unit) {
  if (typeof from !== 'number') return from;
  const x = snapDatum(from, count) - 0.5;
  if (x <= side.start) return 'left';
  if (x >= side.start + side.panels) return 'right';
  return (x - side.start) / unit + 0.5;
}

// The two refusals that name the wall, `where`: { panels, side }, the side
// 'left', 'right' or its number, none for a wall with no corners.
function uncoveredSaid(gap, where) {
  const { panels, side } = where;
  if (!side) return _tn('These bar sizes leave {n} panel uncovered on a {panels}-panel wall. Light another size.', 'These bar sizes leave {n} panels uncovered on a {panels}-panel wall. Light another size.', gap, { panels });
  if (side === 'left') return _tn('These bar sizes leave {n} panel uncovered on the left side ({panels} panels). Light another size.', 'These bar sizes leave {n} panels uncovered on the left side ({panels} panels). Light another size.', gap, { panels });
  if (side === 'right') return _tn('These bar sizes leave {n} panel uncovered on the right side ({panels} panels). Light another size.', 'These bar sizes leave {n} panels uncovered on the right side ({panels} panels). Light another size.', gap, { panels });
  return _tn('These bar sizes leave {n} panel uncovered on side {side} ({panels} panels). Light another size.', 'These bar sizes leave {n} panels uncovered on side {side} ({panels} panels). Light another size.', gap, { panels, side });
}

function tooMuchSaid(angle, where) {
  const { panels, side } = where;
  const v = { angle, panels, side, most: CURVE_MAX_JOINT_DEG };
  if (!side) return _t('This curve needs {angle} at each joint on a {panels}-panel wall, past the {most}° a curve lock takes.', v);
  if (side === 'left') return _t('This curve needs {angle} at each joint on the left side ({panels} panels), past the {most}° a curve lock takes.', v);
  if (side === 'right') return _t('This curve needs {angle} at each joint on the right side ({panels} panels), past the {most}° a curve lock takes.', v);
  return _t('This curve needs {angle} at each joint on side {side} ({panels} panels), past the {most}° a curve lock takes.', v);
}

// One wall: `count` panels, settings `s`, a build picked by hand `pick`
// that holds while its key is `pickKey`. `where` names the wall in the
// two refusals above. One side of a screen with corners has a `shape`:
// { unit, fixed, inner, seams }, worked in steps of `unit` panels (the
// count is in those steps), its corner bars' arms `fixed` bars at its
// ends, `inner` the panels between them the stock covers, and `seams` the
// steps' joints that are real seams (null when every one is).
function solveWall(count, panelWidthM, sizes, s, system, pick, pickKey, where, shape = null, hand = null) {
  // Leftover stock is refused, never hung past the edge (owner, 2026-11-09):
  // a wall the lit sizes cannot cover exactly lays nothing. Bars laid by
  // hand (`hand`: { bars, own, joints } in steps, `bars` with the corner
  // arms, `own` without) are laid as they are.
  const lit = (sizes || []).filter((k) => Math.round(finiteOr(k, 0)) >= 1);
  const cover = shape ? shape.inner : count;
  if (!hand && (shape ? cover >= 1 : count >= 2) && lit.length) {
    const gap = cover - stockCovers(cover, lit);
    if (gap > 0) {
      return {
        errors: [uncoveredSaid(gap, where)], namesWall: true,
        warnings: [], result: null, bars: [], starts: [], joints: [], pickKey,
      };
    }
  }
  const unit = shape ? shape.unit : 1;
  // A wall of n panels spans n times the angle at each joint (idealAngle):
  // a curve past CURVE_MAX_JOINT_DEG a joint is refused, saying how much
  // curve the wall can take (owner, 2026-11-10).
  const panelsHere = count * unit;
  // (a radius is the same circle on any wall: its sweep is the arc it spans
  // across these panels)
  const sweep = s.entry === 'radius' ? sweepForRadius(finiteOr(s.value, 0), panelsHere, finiteOr(panelWidthM, 0))
    : s.entry === 'degrees' ? finiteOr(s.value, 0) : finiteOr(s.value, 0) * 3.6;
  if (panelsHere >= 2 && sweep / panelsHere > CURVE_MAX_JOINT_DEG + 1e-9) {
    const most = CURVE_MAX_JOINT_DEG * panelsHere;
    const tightest = faceRadiusForAngle(finiteOr(panelWidthM, 0), CURVE_MAX_JOINT_DEG);
    const ask = s.entry === 'radius'
      ? _t('Ask for a radius of {radius} or more.', { radius: formatLength(Math.ceil(tightest * 1000) / 1000, system) })
      : _t('Ask for {limit} or less.', { limit: s.entry === 'degrees' ? formatAngle(Math.floor(most * 10) / 10) : `${Math.floor(most / 3.6 * 10) / 10}%` });
    return {
      errors: [`${tooMuchSaid(formatAngle(sweep / panelsHere), where)} ${ask}`], namesWall: true,
      warnings: [], result: null, bars: [], starts: [], joints: [], pickKey,
    };
  }
  const panelM = finiteOr(panelWidthM, 0);
  const config = makeCurve('Screen');
  config.panel.count = count;
  config.panel.width_m = panelM * unit;
  const stock = [...new Set((sizes || []).map((n) => Math.round(finiteOr(n, 0))).filter((n) => n >= 1))].sort((a, b) => a - b);
  config.hardware.footer_widths_m = stock.map((n) => n * panelM);
  config.hardware.detents_deg = [...s.angles];
  config.target = s.entry === 'radius'
    ? { mode: 'radius', value: s.value, radius_ref: 'face' }
    : s.entry === 'degrees'
      ? { mode: 'sweep_deg', value: s.value, radius_ref: 'face' }
      : { mode: 'percent_circle', value: s.value, radius_ref: 'face' };
  config.direction = s.bend;
  config.build_from = typeof s.from === 'number' ? snapDatum(s.from, config.panel.count) : s.from;
  config.fit_goal = s.goal;
  config.tolerance_m = s.toleranceMm / 1000;
  if (shape) {
    config.layout_constraints = { pieces: shape.fixed };
    if (shape.seams) config.seam_joints = shape.seams;
  }
  if (hand) config.hand_layout = { bars: hand.bars, joints: hand.joints };
  // A build picked by hand holds while nothing the joints depend on changed.
  config.pattern_choice = pick && pick.key === pickKey ? pick.id : 'auto';
  const result = solveCurve(config, system);
  if (result.errors.length) {
    return { errors: result.errors, warnings: [], result, bars: [], starts: [], joints: [], pickKey };
  }
  // The stock bars, in panels, the arms left out (they are the corner bars).
  const arm = (f) => !!shape && shape.fixed.some((p) => p.start === f.from - 1 && p.size === f.panels);
  const stockBars = result.footers.filter((f) => !arm(f));
  const bars = hand ? hand.own.map((b) => Math.round(b.size * unit)) : stockBars.map((f) => Math.round(f.panels * unit));
  const starts = hand ? hand.own.map((b) => b.start * unit) : stockBars.map((f) => (f.from - 1) * unit);
  const sign = s.bend === 'concave' ? 1 : -1;
  const signed = result.joints.map((j) => (j.angle_deg === 0 ? 0 : sign * j.angle_deg));
  const joints = shape && shape.seams ? shape.seams.map((i) => signed[i]) : signed;
  // Worked in half panels, the bars line counts halves: the build sheet
  // strip says it in panels instead.
  const said = shape && shape.seams ? result.warnings.filter((w) => w !== result.bars_warning) : result.warnings;
  return { errors: [], warnings: said, barsWarnings: said.filter((w) => w === result.bars_warning), result, bars, starts, joints, pickKey };
}
