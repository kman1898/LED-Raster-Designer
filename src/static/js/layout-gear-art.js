// layout-gear-art: the gear drawings for the Layout View's fiber tab. The
// front of a processor, a sending card or a fiber box, drawn on a tiny
// pixel grid from the maker's front view, with its name above and a dot for
// every fiber port on the side that faces the fiber.
//
//   * A full rack unit is 72 pixels wide and each U is 8 pixels tall; a
//     small box is 36 wide. A sending card is a 72 by 8 plate with no ears.
//   * Processors and cards sit on the left of the tab with their dots on
//     the right; fiber boxes sit on the right with their dots on the left.
//     The dots sit at the outer edge, their labels between them and the
//     drawing, so a fiber reaches a dot without crossing a word.
//   * Nine models are drawn one by one (MODEL_ART). Every other fiber
//     capable model gets a plain front in its maker's look: the right size,
//     the maker's colors and the model name on the front (owner's ruling).
//   * Each model's art is painted once per scale and kept (artCanvas), so a
//     show with dozens of boxes draws fast. Every pixel is an s by s square
//     at scale s, painted with fillRect on whole pixels, and drawn with
//     image smoothing off at whole-pixel positions, so 1x to 4x are crisp.
//
// Which ports a device has, and what each is called, follow the server's
// rules in processor_catalog.py (a test pins that the two agree):
//   * a processor or a card: one output per catalog `trunks`, titled as
//     _trunk_title titles it ("OPT 1" where the sheet prints a trunkWord,
//     else "trunk A");
//   * a box: its link keys, fiber_link_keys(trunks_in, backups documented),
//     titled as fiber_link_title titles them ("X1", "OPT 2", else "Link 1").
//
// A plain module with no DOM at import, so node can read its port rules.

export const GEAR_SCALES = [1, 2, 3, 4];
export const GEAR_DEFAULT_SCALE = 3;
export const RACK_W = 72;
export const SMALL_W = 36;
export const U_H = 8;

// The rack height in U of a processor or box drawn as a rack unit, each read
// off the maker's own sheet (page numbers are the PDF's). Where a sheet gives
// only millimeters, the height is of a 482.6 mm (19 inch) front, feet
// included: about 44 to 52 mm is 1U, 88 to 96 mm 2U. A model that is not
// listed is 1U. A box listed here is a rack unit, not a small box. A fiber
// converter mode draws at its processor's height (rackUnitsOf).
//
// The models drawn one by one (MODEL_ART) as rack units take their height
// from here too, the S8, XD, MCTRL4K and CVT4K-S at 2U like the SX40 and
// MX40 Pro. The Megapixel RS12 is 1.5U (RS12 brochure 2025 p.2:
// "1.5RU", 482.5 x 65.6 mm), which whole-U art cannot draw, so it stays a
// small box. Not found on a maker's sheet, so drawn by the default: the
// NovaStar 4K-Prime and CVT8-5G, and the Megapixel GSM4210P.
const RACK_UNITS = {
    // Brompton
    'brompton-sx40': 2, // SX40 data sheet Feb 2025 p.2: "standard 2U rack form"
    'brompton-s8': 2, // S8 data sheet Mar 2025 p.4: 482.6 x 88.9 mm
    'brompton-xd': 2, // XD data sheet Mar 2026 p.2: "rack ears for mounting in a 2U"
    'brompton-xd-t': 2, // XD-T data sheet Mar 2026 (preliminary) p.2: "2U high 19" rack unit"
    // Megapixel
    'megapixel-helios-4k': 1, // HELIOS spec sheet 2023 p.2: "1RU | 481.5 x 44.2"
    'megapixel-helios-8k': 1, // HELIOS spec sheet 2023 p.2: "1RU | 481.5 x 44.2"
    // NovaStar
    'novastar-mx40-pro': 2, // MX40 Pro spec V1.5.0 p.14: 482.6 x 94.2 mm
    'novastar-mx30': 2, // MX30 spec V1.5.0 p.12: 482.6 x 94.2 mm
    'novastar-mx20': 1, // MX20 spec V1.4.1 p.7: 482.6 x 49.9 mm
    'novastar-cx80-pro': 2, // CX80 Pro spec V1.1.2 p.8: 482.6 x 95.1 mm
    'novastar-vx400': 1, // VX400 spec V1.0.0 p.8: 483.6 x 301.2 x 50.1 mm
    'novastar-vx400-pro': 1, // VX400 Pro spec V1.0.1 p.13: 482.6 x 302.2 x 50.1 mm
    'novastar-vx600': 1, // VX600 spec V1.7.0 p.12: 483.6 x 351.2 x 50.1 mm
    'novastar-vx600-pro': 1, // VX600 Pro spec V1.0.1 p.14: 482.6 x 302.2 x 50.1 mm
    'novastar-vx1000': 1, // VX1000 spec V1.6.0 p.12: 483.6 x 351.2 x 50.1 mm
    'novastar-vx1000-pro': 1, // VX1000 Pro spec V1.0.1 p.14: 482.6 x 302.2 x 50.1 mm
    'novastar-vx2000-pro': 2, // VX2000 Pro spec V1.0.1 p.14: 482.6 x 409.0 x 94.6 mm
    'novastar-mctrl4k': 2, // MCTRL4K spec V1.2.1 p.6: front 88.1 mm
    'novastar-mctrl660-pro': 1, // MCTRL660 Pro spec V1.4.1 p.6: 482.6 x 356.0 x 50.1 mm
    'novastar-mctrl-r5': 1, // MCTRL R5 spec V1.0.5 p.6: 482.6 x 334.6 x 52.0 mm
    'novastar-novapro-uhd': 4, // NovaPro UHD spec V1.2.0 p.7: front 177.0 mm
    'novastar-novapro-uhd-jr': 3, // NovaPro UHD Jr spec V1.5.1 p.8: front 132.5 mm
    'novastar-cvt4k-s': 2, // CVT4K-S spec V1.0.6 p.5: front 89.0 mm, 19-inch rack
    'novastar-cvt4k-m': 2, // CVT4K-M spec V1.0.5 p.5: 482.6 x 377.0 x 96.0 mm, 19-inch rack
    'novastar-cvt10-pro': 2, // CVT10 Pro spec V1.1.1 p.5: front 88.1 mm
    'novastar-cvt10-pro-m': 2, // CVT10 Pro spec V1.1.1 p.5: front 88.1 mm
};

// Boxes the maker's sheet calls half a rack wide, drawn as a small box
// whatever their maker's usual frame.
const SMALL_BOXES = new Set([
    'brompton-xd-s', // XD-S data sheet July 2025 p.2: "1U high, half rack width"
    'brompton-qd-s', // QD-S data sheet July 2025 p.2: "1U high, half rack wide"
    'brompton-card-qd-s', // the same QD-S unit, as the SQ200's card
    'novastar-cvt10', // CVT10 spec V1.3.5 p.7: "half-1U in width"
    'novastar-cvt10-m', // CVT10 spec V1.3.5 p.7: "half-1U in width"
]);

const FONT_FAMILY = '"Segoe UI", system-ui, -apple-system, Helvetica, Arial, sans-serif';

// The palette, one place. Every color a drawing uses is named here.
const C = {
    ear: '#55585f',
    earHole: '#26282c',
    earSilver: '#8f939a',
    black: '#141518',
    blackTop: '#2b2d32',
    blackBottom: '#09090b',
    nova: '#25272e',
    novaTop: '#3a3d45',
    novaBottom: '#121317',
    novaEdge: '#33363e',
    vent: '#2c2e34',
    ventNova: '#363940',
    white: '#e9eaec',
    gray: '#8d9096',
    dim: '#45484f',
    green: '#3fd35a',
    blue: '#3d8bff',
    red: '#e5484d',
    orange: '#f08a24',
    screen: '#1f4fb4',
    screenDark: '#163a86',
    screenLine: '#9cc3ff',
    knob: '#8a8d93',
    knobDark: '#4d5056',
    silver: '#cfd2d6',
    silverTop: '#eceef0',
    silverBottom: '#9fa3a9',
    silverVent: '#aaaeb4',
    glass: '#0d0e10',
    ink: '#33363c',
    faceText: '#a3a6ac',
    bromptonBlue: '#2f7de1',
};

// Port dots and the words around them.
const PORT = {
    free: '#9aa0a6',
    freeFill: '#1b1c1f',
    ring: '#ffffff',
    bad: '#e5484d',
    text: '#f2f3f5',
    muted: '#9aa0a6',
    barrel: '#e8b230',
    barrelFill: 'rgba(232, 178, 48, 0.12)',
};

// ---------------------------------------------------------------------------
// Ports: which fiber ports a device has and what each is called.

function trunkCount(device) {
    const n = Number((device || {}).trunks);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

// processor_catalog.trunks_in: how many trunks a box takes in, one unless
// the catalog says otherwise.
export function boxTrunksIn(device) {
    const n = Number((device || {}).trunksIn);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1;
}

// processor_catalog.box_backup_ports.
export function boxBackupPorts(device) {
    return [...((((device || {}).linkPorts) || {}).backup || [])];
}

// processor_catalog.fiber_link_keys.
export function fiberLinkKeys(trunks, bound) {
    const n = Number(trunks);
    const k = Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
    const keys = [];
    for (let i = 1; i <= k; i++) keys.push(`p${i}`);
    if (bound) for (let i = 1; i <= k; i++) keys.push(`b${i}`);
    return keys;
}

// processor_catalog.fiber_link_title.
export function fiberLinkTitle(key, device) {
    const k = String(key || '');
    const backup = k.startsWith('b');
    const n = Number.parseInt(k.slice(1), 10);
    if (!Number.isFinite(n) || String(n) !== k.slice(1)) return k;
    const names = ((((device || {}).linkPorts) || {})[backup ? 'backup' : 'primary']) || [];
    if (n >= 1 && n <= names.length) return names[n - 1];
    return `${backup ? 'Backup' : 'Link'} ${n}`;
}

// processor_catalog._trunk_title for a card with no unit of its own.
export function trunkTitle(device, index) {
    const word = String((device || {}).trunkWord || '').trim();
    if (word) return `${word} ${index + 1}`;
    return `trunk ${String.fromCharCode(65 + index)}`;
}

// Whether a device carries fiber: a processor or card with trunks, and
// every box.
export function isFiberCapable(device) {
    if (!device) return false;
    if (device.kind === 'cvt') return true;
    return (device.kind === 'processor' || device.kind === 'card') && trunkCount(device) > 0;
}

// The fiber-capable devices of a catalog's device list, in its order.
export function fiberDevices(devices) {
    return (devices || []).filter(isFiberCapable);
}

// Which side of the tab a device sits on: 'left' for a processor or a
// card (dots on its right), 'right' for a box (dots on its left).
export function gearSide(device) {
    return (device && device.kind === 'cvt') ? 'right' : 'left';
}

// Every fiber port on a device's face, in order: {key, title, label}.
// `title` is the app's own name for it; `label` is what sits by the dot:
// the trunk's number where the sheet prints a word (NovaStar's OPT 1 to 4
// read 1 to 4), its letter where it prints none (an SX40's A to D), and a
// box's own port name (X1, OPT 1) or the number of a neutral Link 1.
export function fiberPorts(device) {
    if (!device) return [];
    if (device.kind === 'cvt') {
        const keys = fiberLinkKeys(boxTrunksIn(device), boxBackupPorts(device).length > 0);
        return keys.map(key => {
            const title = fiberLinkTitle(key, device);
            const neutral = /^(Link|Backup) \d+$/.exec(title);
            return { key, title, label: neutral ? key.slice(1) : title };
        });
    }
    if (!isFiberCapable(device)) return [];
    const word = String(device.trunkWord || '').trim();
    const out = [];
    for (let i = 0; i < trunkCount(device); i++) {
        out.push({ key: `t${i + 1}`, title: trunkTitle(device, i),
            label: word ? String(i + 1) : String.fromCharCode(65 + i) });
    }
    return out;
}

// The model as the name line says it: the catalog's name before any
// alternate it lists after " / " ("RS12 / MSM4214X" reads "RS12").
export function modelName(device) {
    const name = String((device && (device.shortName || device.name)) || '').trim();
    return name.split(' / ')[0].trim();
}

// ---------------------------------------------------------------------------
// The pixel font for model names on a front: 3 by 5, uppercase.

const GLYPHS = {
    A: ['.X.', 'X.X', 'XXX', 'X.X', 'X.X'],
    B: ['XX.', 'X.X', 'XX.', 'X.X', 'XX.'],
    C: ['.XX', 'X..', 'X..', 'X..', '.XX'],
    D: ['XX.', 'X.X', 'X.X', 'X.X', 'XX.'],
    E: ['XXX', 'X..', 'XX.', 'X..', 'XXX'],
    F: ['XXX', 'X..', 'XX.', 'X..', 'X..'],
    G: ['.XX', 'X..', 'X.X', 'X.X', '.XX'],
    H: ['X.X', 'X.X', 'XXX', 'X.X', 'X.X'],
    I: ['XXX', '.X.', '.X.', '.X.', 'XXX'],
    J: ['..X', '..X', '..X', 'X.X', '.X.'],
    K: ['X.X', 'X.X', 'XX.', 'X.X', 'X.X'],
    L: ['X..', 'X..', 'X..', 'X..', 'XXX'],
    M: ['X...X', 'XX.XX', 'X.X.X', 'X...X', 'X...X'],
    N: ['X..X', 'XX.X', 'X.XX', 'X..X', 'X..X'],
    O: ['.X.', 'X.X', 'X.X', 'X.X', '.X.'],
    P: ['XX.', 'X.X', 'XX.', 'X..', 'X..'],
    Q: ['.X.', 'X.X', 'X.X', 'XX.', '.XX'],
    R: ['XX.', 'X.X', 'XX.', 'X.X', 'X.X'],
    S: ['.XX', 'X..', '.X.', '..X', 'XX.'],
    T: ['XXX', '.X.', '.X.', '.X.', '.X.'],
    U: ['X.X', 'X.X', 'X.X', 'X.X', 'XXX'],
    V: ['X.X', 'X.X', 'X.X', 'X.X', '.X.'],
    W: ['X...X', 'X...X', 'X.X.X', 'XX.XX', 'X...X'],
    X: ['X.X', 'X.X', '.X.', 'X.X', 'X.X'],
    Y: ['X.X', 'X.X', '.X.', '.X.', '.X.'],
    Z: ['XXX', '..X', '.X.', 'X..', 'XXX'],
    0: ['XXX', 'X.X', 'X.X', 'X.X', 'XXX'],
    1: ['.X', 'XX', '.X', '.X', '.X'],
    2: ['XX.', '..X', '.X.', 'X..', 'XXX'],
    3: ['XX.', '..X', '.X.', '..X', 'XX.'],
    4: ['X.X', 'X.X', 'XXX', '..X', '..X'],
    5: ['XXX', 'X..', 'XX.', '..X', 'XX.'],
    6: ['.XX', 'X..', 'XXX', 'X.X', 'XXX'],
    7: ['XXX', '..X', '.X.', '.X.', '.X.'],
    8: ['XXX', 'X.X', 'XXX', 'X.X', 'XXX'],
    9: ['XXX', 'X.X', 'XXX', '..X', 'XX.'],
    '-': ['..', '..', 'XX', '..', '..'],
    _: ['...', '...', '...', '...', 'XXX'],
    '+': ['...', '.X.', 'XXX', '.X.', '...'],
    '.': ['.', '.', '.', '.', 'X'],
    '/': ['..X', '..X', '.X.', 'X..', 'X..'],
    ' ': ['.', '.', '.', '.', '.'],
};

function glyph(ch) {
    return GLYPHS[ch] || GLYPHS[' '];
}

export function pixelTextWidth(text) {
    const s = String(text || '').toUpperCase();
    let w = 0;
    for (let i = 0; i < s.length; i++) w += glyph(s[i])[0].length + (i ? 1 : 0);
    return w;
}

// The model name as a front prints it, made to fit `room` pixels: the whole
// name; else its first and last words; else the first word; else the first
// word cut to fit.
export function faceText(device, room) {
    const base = modelName(device).replace(/\s*\([^)]*\)/g, '').trim().toUpperCase();
    const words = base.split(/\s+/).filter(Boolean);
    const tries = [words.join(' ')];
    if (words.length > 2) tries.push(`${words[0]} ${words[words.length - 1]}`);
    if (words.length > 1) tries.push(words[0]);
    for (const t of tries) if (pixelTextWidth(t) <= room) return t;
    let t = words[0] || '';
    while (t && pixelTextWidth(t) > room) t = t.slice(0, -1);
    return t;
}

// ---------------------------------------------------------------------------
// Painting. A drawing is a list of 1x rectangles, [x, y, w, h, color],
// painted at any scale by multiplying every number by it.

function painter() {
    const ops = [];
    const p = {
        ops,
        rect(x, y, w, h, color) { ops.push([x, y, w, h, color]); return p; },
        px(x, y, color) { ops.push([x, y, 1, 1, color]); return p; },
        text(text, x, y, color) {
            const s = String(text || '').toUpperCase();
            let cx = x;
            for (const ch of s) {
                const g = glyph(ch);
                for (let r = 0; r < g.length; r++) {
                    for (let c = 0; c < g[r].length; c++) if (g[r][c] === 'X') ops.push([cx + c, y + r, 1, 1, color]);
                }
                cx += g[0].length + 1;
            }
            return p;
        },
    };
    return p;
}

// A rack unit's ears and body: ears 3 wide with a screw hole near each end,
// the body between them with a light top edge and a dark bottom one.
function rackShell(p, u, look) {
    const h = u * U_H;
    const ear = look.ear || C.ear;
    for (const ex of [0, RACK_W - 3]) {
        p.rect(ex, 0, 3, h, ear);
        p.px(ex + 1, 1, C.earHole).px(ex + 1, h - 2, C.earHole);
    }
    p.rect(3, 0, RACK_W - 6, h, look.body);
    p.rect(3, 0, RACK_W - 6, 1, look.top);
    p.rect(3, h - 1, RACK_W - 6, 1, look.bottom);
    return h;
}

// A small box: a tab each side, two pixels wide and a pixel short at the
// top and bottom, and the body between.
function smallShell(p, width, look) {
    p.rect(0, 1, 2, U_H - 2, look.ear || C.ear);
    p.rect(width - 2, 1, 2, U_H - 2, look.ear || C.ear);
    p.rect(2, 0, width - 4, U_H, look.body);
    p.rect(2, 0, width - 4, 1, look.top);
    p.rect(2, U_H - 1, width - 4, 1, look.bottom);
}

// A sending card's plate: a screw tab each end and the face between.
function cardShell(p, look) {
    p.rect(0, 0, 2, U_H, look.ear || C.ear);
    p.rect(RACK_W - 2, 0, 2, U_H, look.ear || C.ear);
    p.px(0, 3, C.earHole).px(RACK_W - 1, 3, C.earHole);
    p.rect(2, 0, RACK_W - 4, U_H, look.body);
    p.rect(2, 0, RACK_W - 4, 1, look.top);
    p.rect(2, U_H - 1, RACK_W - 4, 1, look.bottom);
}

function vents(p, x, y, w, rows, step, color) {
    for (let i = 0; i < rows; i++) p.rect(x, y + i * step, w, 1, color);
}

function knob(p, x, y) {
    // a 5 by 5 round knob, top-left at (x, y)
    p.rect(x + 1, y, 3, 5, C.knob).rect(x, y + 1, 5, 3, C.knob);
    p.px(x + 2, y + 2, C.knobDark);
}

const LOOK_BLACK = { body: C.black, top: C.blackTop, bottom: C.blackBottom };
const LOOK_NOVA = { body: C.nova, top: C.novaTop, bottom: C.novaBottom };
const LOOK_SILVER = { body: C.silver, top: C.silverTop, bottom: C.silverBottom, ear: C.earSilver };

// The nine models drawn one by one, after the owner's mockup. A rack model
// ({rack: look}) is as tall as RACK_UNITS says: its shell is drawn here and
// paint(p, h) adds its front, laid out against the height h. A small box
// keeps its own w and h.
const MODEL_ART = {
    // Brompton SX40: 2U black, status LEDs, freeze and blackout buttons,
    // two USB.
    'brompton-sx40': {
        rack: LOOK_BLACK,
        paint(p, h) {
            p.rect(6, 3, 10, 1, C.white).rect(6, 5, 6, 1, C.gray);
            [C.green, C.green, C.green, C.blue, C.blue, C.blue].forEach((c, i) => p.px(6 + i * 2, h - 6, c));
            p.rect(20, h - 7, 3, 3, C.blue).rect(24, h - 7, 3, 3, C.red);
            p.rect(29, h - 7, 3, 1, C.gray).rect(29, h - 5, 3, 1, C.gray);
            vents(p, 36, 3, 27, (h - 4) / 2, 2, C.vent);
            p.px(65, 3, C.green);
        },
    },
    // Brompton S8: 2U, the same family look (status LEDs, freeze and
    // blackout buttons). Eight 1G Ethernet outputs and no fiber, so no dots.
    'brompton-s8': {
        rack: LOOK_BLACK,
        paint(p, h) {
            p.rect(6, 3, 9, 1, C.white).rect(6, 5, 6, 1, C.gray);
            [C.green, C.green, C.blue, C.blue].forEach((c, i) => p.px(6 + i * 2, h - 6, c));
            p.rect(16, h - 7, 3, 3, C.blue).rect(20, h - 7, 3, 3, C.red);
            vents(p, 36, 3, 27, (h - 4) / 2, 2, C.vent);
            p.px(65, 3, C.green);
        },
    },
    // NovaStar MX40 Pro: 2U, front TFT screen, knob, BACK, run LED.
    'novastar-mx40-pro': {
        rack: LOOK_NOVA,
        paint(p, h) {
            p.rect(4, 1, 1, h - 2, C.novaEdge).rect(67, 1, 1, h - 2, C.novaEdge);
            p.rect(6, 3, 15, h - 6, C.screenDark).rect(7, 4, 13, h - 8, C.screen);
            p.rect(8, 5, 5, 1, C.white).rect(8, 7, 9, 1, C.screenLine).rect(8, 9, 4, 1, C.screenLine);
            knob(p, 24, h / 2 - 2);
            p.px(32, h / 2 - 3, C.green);
            p.rect(31, h / 2 + 1, 3, 2, C.gray);
            p.rect(37, h / 2 - 2, 2, 2, C.orange).rect(39, h / 2 - 2, 10, 2, C.white);
            vents(p, 37, h - 5, 27, 2, 2, C.ventNova);
        },
    },
    // NovaStar MCTRL4K: 2U, small screen, knob, ESC, power rocker.
    'novastar-mctrl4k': {
        rack: LOOK_NOVA,
        paint(p, h) {
            p.rect(6, 3, 14, h - 6, C.screenDark).rect(7, 4, 12, h - 8, C.screen);
            p.rect(8, 5, 6, 1, C.white).rect(8, 7, 8, 1, C.screenLine);
            knob(p, 23, h / 2 - 2);
            p.rect(30, h / 2 - 1, 2, 2, C.gray);
            p.rect(34, h / 2, 3, 1, C.gray);
            p.rect(39, h / 2, 2, 1, C.orange).rect(41, h / 2, 8, 1, C.white);
            vents(p, 51, 3, 11, (h - 4) / 2, 2, C.ventNova);
            p.rect(64, 4, 3, h - 8, C.red);
        },
    },
    // Megapixel HELIOS 4K: 1U, silver body, black glass front.
    'megapixel-helios-4k': {
        rack: LOOK_SILVER,
        paint(p, h) {
            p.rect(7, 1, 33, h - 2, C.glass);
            p.rect(9, 2, 12, 1, C.white).rect(9, 4, 7, 1, C.gray);
            p.rect(25, 2, 9, h - 4, C.blue);
            p.px(37, 3, C.green);
            vents(p, 44, 2, 21, (h - 2) / 2, 2, C.silverVent);
        },
    },
    // Brompton XD: 2U, touch screen on the front, per-port LEDs.
    'brompton-xd': {
        rack: LOOK_BLACK,
        paint(p, h) {
            p.rect(6, 3, 13, h - 6, C.screenDark).rect(7, 4, 11, h - 8, C.screen);
            p.rect(8, 6, 6, 1, C.screenLine).rect(8, 8, 4, 1, C.screenLine);
            p.rect(22, 4, 9, 1, C.gray);
            for (let i = 0; i < 10; i++) p.px(22 + i * 2, h - 6, i < 8 ? C.green : C.dim);
            p.px(65, 3, C.green);
        },
    },
    // NovaStar CVT4K-S: 2U in a 19 inch rack, its optical ports on the back.
    'novastar-cvt4k-s': {
        rack: LOOK_NOVA,
        paint(p, h) {
            p.rect(6, 3, 2, 1, C.orange).rect(8, 3, 8, 1, C.white);
            p.px(6, h - 6, C.red).px(8, h - 6, C.green).px(11, h - 6, C.green).px(13, h - 6, C.green);
            vents(p, 36, 3, 27, (h - 4) / 2, 2, C.ventNova);
        },
    },
    // NovaStar CVT10-S: half a rack wide, PWR and STAT LEDs, MODE button.
    'novastar-cvt10': {
        w: SMALL_W, h: U_H,
        paint(p) {
            smallShell(p, SMALL_W, LOOK_NOVA);
            p.rect(4, 2, 2, 1, C.orange).rect(6, 2, 6, 1, C.white);
            p.px(4, 5, C.red).px(6, 5, C.green);
            p.rect(9, 4, 3, 2, C.gray).rect(14, 5, 2, 1, C.gray);
            vents(p, 19, 2, 13, 3, 2, C.ventNova);
        },
    },
    // Megapixel RS12: a small silver box with its port LEDs (1.5U on its
    // sheet, which whole-U art cannot draw).
    'megapixel-rs12': {
        w: SMALL_W, h: U_H,
        paint(p) {
            smallShell(p, SMALL_W, LOOK_SILVER);
            p.rect(4, 2, 9, 1, C.ink);
            for (let i = 0; i < 12; i++) p.px(4 + i * 2, 5, i < 9 ? C.green : C.silverVent);
        },
    },
};

// Which models are drawn one by one.
export const DRAWN_MODELS = Object.keys(MODEL_ART);

function makerLook(device) {
    const vendor = String((device && device.vendor) || '');
    // The name is printed the way a front's silkscreen reads: quiet, so
    // the drawing reads as hardware and not as a word.
    if (vendor === 'Megapixel') return { ...LOOK_SILVER, vendor, text: C.ink, vent: C.silverVent };
    if (vendor === 'Brompton') return { ...LOOK_BLACK, vendor, text: C.faceText, vent: C.vent };
    return { ...LOOK_NOVA, vendor, text: C.faceText, vent: C.ventNova };
}

// The maker's mark beside the name, its top-left at (x, y):
// Brompton's blue button, NovaStar's orange and white status bar,
// Megapixel's green LED. Returns the width it took.
function makerMark(p, look, x, y) {
    if (look.vendor === 'Brompton') { p.rect(x, y, 2, 2, C.bromptonBlue); return 2; }
    if (look.vendor === 'Megapixel') { p.px(x, y, C.green); return 1; }
    p.rect(x, y, 2, 1, C.orange).rect(x + 2, y, 5, 1, C.white);
    return 7;
}

// How a device not drawn one by one is built: a rack unit, a small box or
// a card plate. A box is small unless it is Brompton's, a processor in
// fiber converter mode or listed in RACK_UNITS; SMALL_BOXES are always small.
function frameOf(device) {
    if (SMALL_BOXES.has(device.id)) return 'small';
    if (device.kind === 'card' && !device.separateUnit) return 'card';
    if (device.kind === 'cvt' && !device.converterOf && device.vendor !== 'Brompton'
        && !RACK_UNITS[device.id]) return 'small';
    return 'rack';
}

function rackUnitsOf(device) {
    const id = device.converterOf || device.id;
    return RACK_UNITS[id] || 1;
}

// A plain front in the maker's look, with the model name on it.
function genericArt(device) {
    const look = makerLook(device);
    const frame = frameOf(device);
    if (frame === 'small') {
        // The name never shrinks to fit: a box whose name is longer than a
        // small front widens to hold it.
        const t = faceText(device, 200);
        const tw = pixelTextWidth(t);
        const w = Math.max(SMALL_W, 2 * Math.ceil((tw + 8) / 2));
        // the status LED only where it clears the name
        const led = tw + 12 <= w;
        return {
            w, h: U_H,
            paint(p) {
                smallShell(p, w, look);
                p.text(t, 4, 2, look.text);
                if (led) p.px(w - 5, 2, C.green);
            },
        };
    }
    if (frame === 'card') {
        return {
            w: RACK_W, h: U_H,
            paint(p) {
                cardShell(p, look);
                // the whole name with the maker's mark and an LED where they
                // all fit, else the name alone across the plate
                const whole = faceText(device, 1000);
                const roomy = pixelTextWidth(whole) <= RACK_W - 20;
                const t = roomy ? whole : faceText(device, RACK_W - 6);
                p.text(t, roomy ? 5 : 3, 2, look.text);
                if (roomy) {
                    makerMark(p, look, RACK_W - 13, 2);
                    p.px(RACK_W - 4, 2, C.green);
                }
            },
        };
    }
    const u = rackUnitsOf(device);
    const h = u * U_H;
    return {
        w: RACK_W, h,
        paint(p) {
            rackShell(p, u, look);
            const top = u > 1 ? 3 : 2;
            const t = faceText(device, 54);
            p.text(t, 6, top, look.text);
            let x = 6 + pixelTextWidth(t) + 3;
            if (x + 7 <= 62) x += makerMark(p, look, x, top + 2) + 3;
            const rows = u > 1 ? 2 * u + 1 : 3;
            if (62 - x > 3) vents(p, x, 2, 62 - x, rows, 2, look.vent);
            p.px(65, 2, C.green);
        },
    };
}

// The art for a device: its own drawing, else the maker's look.
const specs = new Map();
function artSpec(device) {
    const key = (device && device.id) || '';
    const own = MODEL_ART[key];
    if (own && !own.rack) return own;
    if (key && specs.has(key)) return specs.get(key);
    if (own) {
        // a drawn rack model, as tall as its RACK_UNITS entry
        const u = rackUnitsOf(device);
        const spec = {
            w: RACK_W, h: u * U_H,
            paint(p) {
                rackShell(p, u, own.rack);
                own.paint(p, u * U_H);
            },
        };
        specs.set(key, spec);
        return spec;
    }
    if (key && specs.has(key)) return specs.get(key);
    const spec = genericArt(device || {});
    if (key) specs.set(key, spec);
    return spec;
}

// Whether a device has its own drawing rather than the maker's look.
export function isDrawnModel(device) {
    return !!MODEL_ART[device && device.id];
}

// The art's size in 1x pixels.
export function artSize(device) {
    const a = artSpec(device);
    return { w: a.w, h: a.h };
}

// The 1x rectangles of a device's art: [x, y, w, h, color].
export function artPixels(device) {
    const p = painter();
    artSpec(device).paint(p);
    return p.ops.filter(o => o[2] > 0 && o[3] > 0);
}

// ---------------------------------------------------------------------------
// The cache: one canvas per model and scale.

const cache = new Map();
const stats = { builds: 0, hits: 0 };

function newCanvas(w, h) {
    if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
    if (typeof document !== 'undefined') {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        return c;
    }
    return null;
}

function cleanScale(scale) {
    const s = Math.round(Number(scale) || GEAR_DEFAULT_SCALE);
    return Math.max(1, Math.min(8, s));
}

function cacheKey(device, s) {
    return `${(device && device.id) || '?'}|${s}`;
}

// A device's art at a scale, painted once and kept. Every 1x pixel is an
// s by s square on whole pixels.
export function artCanvas(device, scale) {
    const s = cleanScale(scale);
    const key = cacheKey(device, s);
    const hit = cache.get(key);
    if (hit) { stats.hits += 1; return hit; }
    const { w, h } = artSize(device);
    const canvas = newCanvas(w * s, h * s);
    if (!canvas) return null;
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    for (const [x, y, rw, rh, color] of artPixels(device)) {
        g.fillStyle = color;
        g.fillRect(x * s, y * s, rw * s, rh * s);
    }
    cache.set(key, canvas);
    stats.builds += 1;
    return canvas;
}

export function cacheStats() {
    return { builds: stats.builds, hits: stats.hits, size: cache.size };
}

export function clearCache() {
    cache.clear();
    stats.builds = 0;
    stats.hits = 0;
}

// ---------------------------------------------------------------------------
// Layout: the name above, the art, the dots and their labels.

function metrics(scale) {
    const s = cleanScale(scale);
    const nameFont = 9 + s;
    const portFont = 7 + s;
    const r = s + 2;
    return {
        s, nameFont, portFont, r,
        pitch: 2 * r + 2,
        nameH: Math.round(nameFont * 1.35),
        gap: Math.max(2, s + 1),
        pad: Math.max(3, s + 2),
    };
}

let measureCtx = null;
function textWidth(text, font, ctx) {
    const g = ctx || measureCtx || (() => {
        const c = newCanvas(4, 4);
        measureCtx = c ? c.getContext('2d') : null;
        return measureCtx;
    })();
    if (!g) return String(text).length * parseFloat(font.split('px')[0].split(' ').pop()) * 0.6;
    const was = g.font;
    g.font = font;
    const w = g.measureText(String(text)).width;
    g.font = was;
    return w;
}

function nameFont(m, weight) {
    return `${weight} ${m.nameFont}px ${FONT_FAMILY}`;
}

function portFontOf(m) {
    return `500 ${m.portFont}px ${FONT_FAMILY}`;
}

// The ports a drawing shows: the caller's list where it gives one (each
// {label, state, color}, and key or title where it has them), else every
// fiber port on the face, free.
function portsOf(device, opts) {
    const face = fiberPorts(device);
    if (!opts || !Array.isArray(opts.ports)) return face.map(p => ({ ...p, state: 'free' }));
    return opts.ports.map((p, i) => ({
        key: p.key || (face[i] && face[i].key) || `p${i + 1}`,
        title: p.title || (face[i] && face[i].title) || String(p.label || ''),
        label: p.label != null ? String(p.label) : ((face[i] && face[i].label) || ''),
        state: p.state || 'free',
        color: p.color || null,
    }));
}

// Where everything sits for one drawing at (x, y), the block's top-left.
function layout(device, opts, ctx) {
    const o = opts || {};
    const m = metrics(o.scale);
    const side = o.side || gearSide(device);
    const ports = portsOf(device, o);
    const a = artSize(device);
    const artW = a.w * m.s;
    const artH = a.h * m.s;
    const pf = portFontOf(m);
    const labelW = ports.reduce((w, p) => Math.max(w, Math.ceil(textWidth(p.label, pf, ctx))), 0);
    const column = ports.length ? (labelW ? labelW + m.pad : 0) + 2 * m.r + 1 : 0;
    const x0 = Math.round(Number(o.x) || 0);
    const y0 = Math.round(Number(o.y) || 0);
    const colH = ports.length ? ports.length * m.pitch - (m.pitch - 2 * m.r) : 0;
    const bodyH = Math.max(artH, colH);
    const artTop = y0 + m.nameH + m.gap + Math.round((bodyH - artH) / 2);
    const artX = side === 'left' ? x0 : x0 + column + (ports.length ? m.pad : 0);
    const dotsTop = y0 + m.nameH + m.gap + Math.round((bodyH - colH) / 2);
    const placed = ports.map((p, i) => {
        const cy = dotsTop + m.r + i * m.pitch;
        const cx = side === 'left'
            ? artX + artW + m.pad + (labelW ? labelW + m.pad : 0) + m.r
            : x0 + m.r;
        const labelX = side === 'left' ? artX + artW + m.pad : cx + m.r + m.pad;
        return { ...p, x: cx, y: cy, r: m.r, side: side === 'left' ? 'right' : 'left',
            ax: side === 'left' ? cx + m.r : cx - m.r, ay: cy, labelX, labelW };
    });
    const model = o.model != null ? String(o.model) : modelName(device);
    const name = String(o.name || '').trim();
    const width = artW + (ports.length ? m.pad + column : 0);
    const nameW = Math.ceil(textWidth(name ? `${name} · ${model}` : model, nameFont(m, 700), ctx));
    return {
        m, side, ports: placed, name, model,
        x: x0, y: y0,
        width: Math.max(width, side === 'left' ? nameW : width),
        height: m.nameH + m.gap + bodyH,
        art: { x: artX, y: artTop, w: artW, h: artH },
        nameX: artX,
    };
}

// The block a device takes at a scale: {width, height, art: {x, y, w, h}}
// with the art's place measured from the block's top-left. `opts` is the
// same as draw's (its ports and name change the size).
export function size(device, scale, opts) {
    const l = layout(device, { ...(opts || {}), scale, x: 0, y: 0 });
    return { width: l.width, height: l.height, art: l.art, scale: l.m.s };
}

// Where each port's dot is for a drawing at opts.x, opts.y: [{key, title,
// label, state, color, x, y, r, side, ax, ay}]. (x, y) is the dot's center;
// (ax, ay) the point on its outer edge where a fiber attaches, and side the
// way it faces ('right' for a processor, 'left' for a box).
export function portPositions(device, opts) {
    return layout(device, opts).ports.map(p => ({
        key: p.key, title: p.title, label: p.label, state: p.state, color: p.color || null,
        x: p.x, y: p.y, r: p.r, side: p.side, ax: p.ax, ay: p.ay,
    }));
}

// One port dot: 'free' hollow, 'used' filled in its strand color, 'bad'
// red with a cross, so a red strand in use never reads as a bad one.
export function drawPortDot(ctx, x, y, r, state, color) {
    const lw = Math.max(1.5, r * 0.34);
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r - lw / 2, 0, Math.PI * 2);
    if (state === 'used' || state === 'bad') {
        ctx.fillStyle = state === 'bad' ? PORT.bad : (color || PORT.free);
        ctx.fill();
        ctx.lineWidth = lw;
        ctx.strokeStyle = PORT.ring;
        ctx.stroke();
        if (state === 'bad') {
            const k = r * 0.38;
            ctx.beginPath();
            ctx.moveTo(x - k, y - k);
            ctx.lineTo(x + k, y + k);
            ctx.moveTo(x + k, y - k);
            ctx.lineTo(x - k, y + k);
            ctx.lineWidth = Math.max(1.25, r * 0.28);
            ctx.lineCap = 'round';
            ctx.stroke();
        }
    } else {
        ctx.fillStyle = PORT.freeFill;
        ctx.fill();
        ctx.lineWidth = lw;
        ctx.strokeStyle = PORT.free;
        ctx.stroke();
    }
    ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
    ctx.lineTo(x + w, y + h - r);
    ctx.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
    ctx.lineTo(x + r, y + h);
    ctx.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
    ctx.lineTo(x, y + r);
    ctx.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
    ctx.closePath();
}

// The barrel sign, centered on (cx, cy): a gold pill with two linked
// loops. Returns its box.
export function drawBarrel(ctx, cx, cy, scale) {
    const s = cleanScale(scale);
    const w = 16 * s;
    const h = 8 * s;
    const x = Math.round(cx - w / 2);
    const y = Math.round(cy - h / 2);
    ctx.save();
    roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, (h - 1) / 2);
    ctx.fillStyle = PORT.barrelFill;
    ctx.fill();
    ctx.lineWidth = Math.max(1, s * 0.6);
    ctx.strokeStyle = PORT.barrel;
    ctx.stroke();
    // two loops, each open toward the other, overlapping in the middle
    const lh = h * 0.42;
    const lw = w * 0.3;
    const mid = x + w / 2;
    ctx.lineWidth = Math.max(1, s * 0.55);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(mid - lw / 2, cy, lh / 2, Math.PI / 2, Math.PI * 1.5);
    ctx.lineTo(mid + lw * 0.15, cy - lh / 2);
    ctx.moveTo(mid + lw / 2, cy - lh / 2);
    ctx.arc(mid + lw / 2, cy, lh / 2, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(mid - lw * 0.15, cy + lh / 2);
    ctx.stroke();
    ctx.restore();
    return { x, y, w, h };
}

// Draw a device: the name above ("USR · SX40": the user's name in bold,
// then the model), the art, and a dot for every fiber port with its label.
// opts: {x, y, scale, name, model, ports: [{label, state, color}], side,
// colors: {text, muted}}. Returns where everything went: {x, y, width,
// height, art, ports} with ports as portPositions gives them.
export function draw(ctx, device, opts) {
    const o = opts || {};
    const l = layout(device, o, ctx);
    const { m } = l;
    const text = (o.colors && o.colors.text) || PORT.text;
    const muted = (o.colors && o.colors.muted) || PORT.muted;
    ctx.save();
    // the name line
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    const baseY = l.y + Math.round(m.nameFont * 1.02);
    let nx = l.nameX;
    if (l.name) {
        ctx.font = nameFont(m, 700);
        ctx.fillStyle = text;
        ctx.fillText(l.name, nx, baseY);
        nx += ctx.measureText(l.name).width;
        ctx.font = nameFont(m, 400);
        ctx.fillStyle = muted;
        ctx.fillText(` · ${l.model}`, nx, baseY);
    } else {
        ctx.font = nameFont(m, 700);
        ctx.fillStyle = text;
        ctx.fillText(l.model, nx, baseY);
    }
    // the art, crisp: whole pixels, no smoothing
    const art = artCanvas(device, m.s);
    if (art) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(art, l.art.x, l.art.y);
    }
    // the ports
    ctx.font = portFontOf(m);
    ctx.textBaseline = 'middle';
    for (const p of l.ports) {
        ctx.fillStyle = muted;
        if (p.side === 'right') {
            ctx.textAlign = 'right';
            ctx.fillText(p.label, p.labelX + p.labelW, p.y + 0.5);
        } else {
            ctx.textAlign = 'left';
            ctx.fillText(p.label, p.labelX, p.y + 0.5);
        }
        drawPortDot(ctx, p.x, p.y, p.r, p.state, p.color);
    }
    ctx.restore();
    return {
        x: l.x, y: l.y, width: l.width, height: l.height, art: l.art,
        ports: l.ports.map(p => ({ key: p.key, title: p.title, label: p.label, state: p.state,
            color: p.color || null, x: p.x, y: p.y, r: p.r, side: p.side, ax: p.ax, ay: p.ay })),
    };
}

export const LayoutGearArt = {
    draw, size, portPositions, fiberPorts, fiberDevices, isFiberCapable, isDrawnModel, gearSide,
    modelName, faceText, artSize, artPixels, artCanvas, drawPortDot, drawBarrel,
    cacheStats, clearCache, DRAWN_MODELS, GEAR_SCALES, GEAR_DEFAULT_SCALE,
};

export default LayoutGearArt;
